import { db } from "@/db";
import { sql } from "drizzle-orm";
import { hashToken, FORM_VERSION } from "@/lib/consent-form";
import { randomToken } from "@/lib/vault";
import { REMINDER_MAX, REMINDER_EVERY_HOURS, REMINDER_SLOW_DAYS, REMINDER_SLOW_MAX, reminderSms, reminderEmail } from "@/lib/pcfContent";

// Fully automatic PCF follow-up — no staff step (owner rule: the volume is too large for manual work).
//   - Links never expire.
//   - Delivered but unsigned: a reminder every 72h, 3 times.
//   - Still unsigned: one reminder every 30 days, 3 times.
//   - Then the follow-up closes itself. The link still works if the borrower comes back.
//   - Never messages anyone who replied STOP. Runs only when a real channel (Twilio / SendGrid) is connected.
const rows = (r: any) => (r.rows || r) as any[];
const TOTAL = REMINDER_MAX + REMINDER_SLOW_MAX;

async function sendSms(to: string, body: string) {
  const sid = process.env.TWILIO_ACCOUNT_SID, tk = process.env.TWILIO_AUTH_TOKEN, from = process.env.TWILIO_PHONE_NUMBER;
  if (!sid || !tk || !from || !to) return null;
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: "POST",
    headers: { Authorization: "Basic " + Buffer.from(`${sid}:${tk}`).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ From: from, To: to, Body: body }),
  });
  const j: any = await r.json().catch(() => ({}));
  return r.ok ? { status: "sent", ref: String(j.sid || "") } : { status: "failed", ref: "" };
}

async function sendEmail(to: string, full: string) {
  const key = process.env.SENDGRID_API_KEY, from = process.env.SENDGRID_FROM;
  if (!key || !from || !to || !to.includes("@")) return null;
  const [first, ...rest] = full.split("\n");
  const r = await fetch("https://api.sendgrid.com/v3/mail/send", {
    method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ personalizations: [{ to: [{ email: to }] }], from: { email: from }, subject: first.replace(/^Subject:\s*/, ""), content: [{ type: "text/plain", value: rest.join("\n").trim() }] }),
  });
  return r.ok ? { status: "sent", ref: r.headers.get("x-message-id") || "sendgrid" } : { status: "failed", ref: "" };
}

async function logMsg(leadId: number, channel: string, template: string, body: string, status: string, ref = "") {
  await db.execute(sql`INSERT INTO messages (lead_id, channel, template, body, status, provider_ref) VALUES (${leadId}, ${channel}, ${template}, ${body}, ${status}, ${ref})`);
}

export async function runConsentReminders(limit = 200) {
  const canSms = !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_PHONE_NUMBER);
  const canEmail = !!(process.env.SENDGRID_API_KEY && process.env.SENDGRID_FROM);
  if (!canSms && !canEmail) return { ok: true, skipped: "no delivery channel connected yet" };
  const base = (process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/$/, "");
  if (!base) return { ok: false, skipped: "NEXT_PUBLIC_APP_URL not set" };
  const due = rows(await db.execute(sql`
    WITH sent AS (SELECT lead_id, max(created_at) AS last_at FROM messages
                  WHERE template IN ('consent_request', 'consent_reminder') AND status = 'sent' GROUP BY lead_id),
         rounds AS (SELECT lead_id, count(*)::int AS n FROM messages WHERE template = 'consent_reminder_round' GROUP BY lead_id)
    SELECT s.lead_id AS id, COALESCE(r.n, 0) AS n, l.first_name AS "firstName", l.email, l.phone
    FROM sent s JOIN leads l ON l.id = s.lead_id LEFT JOIN rounds r ON r.lead_id = s.lead_id
    WHERE s.last_at < NOW() - ((CASE WHEN COALESCE(r.n, 0) < ${REMINDER_MAX}::int THEN ${REMINDER_EVERY_HOURS}::int ELSE ${REMINDER_SLOW_DAYS}::int * 24 END) * INTERVAL '1 hour')
      AND NOT EXISTS (SELECT 1 FROM messages f WHERE f.lead_id = s.lead_id AND f.template IN ('consent_closed', 'consent_needs_staff'))
      AND NOT EXISTS (SELECT 1 FROM consent_records c WHERE c.lead_id = s.lead_id AND c.basis = 'Direct Opt-In')
      AND NOT EXISTS (SELECT 1 FROM consent_records c WHERE c.lead_id = s.lead_id AND c.scope = 'communications' AND c.status = 'Revoked')
      AND NOT (EXISTS (SELECT 1 FROM messages o WHERE o.lead_id = s.lead_id AND o.template = 'opt_out_ack')
               AND NOT EXISTS (SELECT 1 FROM consent_records c WHERE c.lead_id = s.lead_id AND c.scope = 'communications' AND c.status = 'Granted'))
    ORDER BY s.last_at LIMIT ${limit}`));
  let reminded = 0, closed = 0, failed = 0;
  for (const l of due) {
    if (Number(l.n) >= TOTAL) {
      await logMsg(l.id, "system", "consent_closed", `No signed PCF after ${TOTAL} reminders — follow-up closed automatically. The link still works if the borrower returns.`, "closed");
      closed++; continue;
    }
    const token = randomToken();
    await db.execute(sql`INSERT INTO consent_links (lead_id, token_hash, form_version, expires_at) VALUES (${l.id}, ${hashToken(token)}, ${FORM_VERSION}, NOW() + INTERVAL '100 years')`);
    const url = `${base}/consent/${token}`;
    const first = l.firstName && l.firstName !== "Unknown" ? l.firstName : "there";
    const smsText = reminderSms(first, url), emailText = reminderEmail(first, url);
    const s = canSms ? await sendSms(l.phone, smsText) : null;
    const e = canEmail ? await sendEmail(l.email, emailText) : null;
    if (s) await logMsg(l.id, "sms", "consent_reminder", smsText, s.status, s.ref);
    if (e) await logMsg(l.id, "email", "consent_reminder", emailText, e.status, e.ref);
    if (s?.status === "sent" || e?.status === "sent") {
      await logMsg(l.id, "system", "consent_reminder_round", `Reminder ${Number(l.n) + 1} of ${TOTAL}`, "sent");
      reminded++;
    } else failed++;
  }
  return { ok: true, due: due.length, reminded, closed, failed };
}
