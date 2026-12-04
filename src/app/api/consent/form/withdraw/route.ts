import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { sql } from "drizzle-orm";
import { hashToken, FORM_VERSION } from "@/lib/consent-form";
import { sealEnvelope } from "@/lib/consentEnvelope";

// Borrower withdraws authorization (one tap, no staff): revokes the signed permissions, stops all outreach,
// and stops the consent-gated steps (credit check, bank data, document packets).
export async function POST(req: NextRequest) {
  const b: any = await req.json().catch(() => ({}));
  const token = String(b.token || "");
  if (token.length < 20) return NextResponse.json({ ok: false, error: "Invalid link" }, { status: 403 });
  const r: any = await db.execute(sql`SELECT lead_id FROM consent_links WHERE token_hash = ${hashToken(token)} ORDER BY id DESC LIMIT 1`);
  const row = (r.rows || r)[0];
  if (!row) return NextResponse.json({ ok: false, error: "Invalid link" }, { status: 403 });
  const id = Number(row.lead_id);
  await db.execute(sql`UPDATE consent_records SET status = 'Revoked', revoked_at = NOW() WHERE lead_id = ${id} AND basis = 'Direct Opt-In' AND status <> 'Revoked'`);
  const u: any = await db.execute(sql`UPDATE consent_records SET status = 'Revoked', revoked_at = NOW() WHERE lead_id = ${id} AND scope = 'communications' RETURNING id`);
  if (!(u.rows || u).length) await db.execute(sql`INSERT INTO consent_records (lead_id, scope, status, basis, vendor_name, evidence_ref, consent_text_version, captured_at, revoked_at) VALUES (${id}, 'communications', 'Revoked', 'Direct Opt-In', '', '', ${FORM_VERSION}, NOW(), NOW())`);
  const done: any = await db.execute(sql`SELECT 1 FROM messages WHERE lead_id = ${id} AND template = 'consent_withdrawn' LIMIT 1`);
  if (!(done.rows || done).length) {
    await db.execute(sql`INSERT INTO messages (lead_id, channel, template, body, status, provider_ref) VALUES (${id}, 'system', 'consent_withdrawn', 'Authorization withdrawn by the borrower through the withdraw link. Outreach and consent-based data use stopped automatically.', 'recorded', '')`);
    await db.execute(sql`INSERT INTO integration_events (type, provider, status, count, payload) VALUES ('consent.withdrawn', 'Engine', 'delivered', 1, ${JSON.stringify({ leadId: id })})`);
    try { await sealEnvelope(id, "consent_withdrawn", { leadId: id, at: new Date().toISOString(), ip: (req.headers.get("x-forwarded-for") || "").split(",")[0].trim(), userAgent: req.headers.get("user-agent") || "" }); } catch {}
  }
  return NextResponse.json({ ok: true });
}
