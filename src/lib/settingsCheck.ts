import { db } from "@/db";
import { sql } from "drizzle-orm";

// Names only — values never leave the server.
const CRITICAL = ["DATABASE_URL", "CONSENT_SIGNING_SECRET", "DATA_ENCRYPTION_KEY", "CRON_SECRET", "GATE_SECRET", "INTAKE_ALLOWED_ORIGINS", "NEXT_PUBLIC_APP_URL", "STAFF_EMAIL", "STAFF_PASSWORD", "SUPABASE_URL", "SUPABASE_ANON_KEY", "MAIN_SUPABASE_SERVICE_KEY"];
const PROVIDERS: Record<string, string[]> = {
  IDIQ: ["IDIQ_API_KEY", "IDIQ_API_URL", "IDIQ_PARTNER_ID"],
  FinGoal: ["FINGOAL_API_KEY", "FINGOAL_API_URL", "FINGOAL_CONNECT_URL"],
  SendGrid: ["SENDGRID_API_KEY", "SENDGRID_FROM"],
  Twilio: ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_PHONE_NUMBER"],
  PayPal: ["PAYPAL_CLIENT_ID", "PAYPAL_CLIENT_SECRET", "PAYPAL_WEBHOOK_ID"],
};

export function checkSettings() {
  const missing = CRITICAL.filter((k) => !process.env[k]);
  const waiting = Object.entries(PROVIDERS).filter(([, ks]) => ks.some((k) => !process.env[k])).map(([n]) => n);
  return { ok: missing.length === 0, missing, waiting };
}

// Runs in the engine cycle. At most one alert per day; emails the owner once SendGrid is connected.
export async function dailySettingsAlert() {
  const s = checkSettings();
  if (s.ok) return { ok: true };
  const recent: any = await db.execute(sql`SELECT 1 FROM integration_events WHERE type = 'settings.missing' AND created_at > NOW() - INTERVAL '24 hours' LIMIT 1`);
  if ((recent.rows || recent).length) return { ok: false, missing: s.missing, alerted: "already today" };
  await db.execute(sql`INSERT INTO integration_events (type, provider, status, count, payload) VALUES ('settings.missing', 'Engine', 'alert', ${s.missing.length}, ${JSON.stringify({ missing: s.missing })})`);
  const key = process.env.SENDGRID_API_KEY, from = process.env.SENDGRID_FROM, to = process.env.STAFF_EMAIL;
  if (key && from && to) {
    await fetch("https://api.sendgrid.com/v3/mail/send", {
      method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ personalizations: [{ to: [{ email: to }] }], from: { email: from }, subject: "GLINFICO: required settings are missing", content: [{ type: "text/plain", value: `These required settings are missing on the Control Center: ${s.missing.join(", ")}.\nAdd them in Doppler (admin-glinfico, prd) and redeploy.` }] }),
    }).catch(() => {});
    return { ok: false, missing: s.missing, alerted: "email" };
  }
  return { ok: false, missing: s.missing, alerted: "dashboard only" };
}
