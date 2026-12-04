import { NextResponse } from "next/server";
import { db } from "@/db";
import { sql } from "drizzle-orm";
import { checkSettings } from "@/lib/settingsCheck";

export const dynamic = "force-dynamic";
// Staff-only (middleware). PCF counts + settings check for the dashboard.
export async function GET() {
  const r: any = await db.execute(sql`
    WITH s AS (SELECT DISTINCT lead_id FROM messages WHERE template = 'consent_request' AND status = 'sent' AND lead_id IS NOT NULL),
         g AS (SELECT DISTINCT lead_id FROM consent_records WHERE basis = 'Direct Opt-In' AND status = 'Granted' AND scope IN ('credit_pull', 'banking_search')),
         c AS (SELECT DISTINCT lead_id FROM messages WHERE template = 'consent_closed' AND lead_id IS NOT NULL),
         o AS (SELECT lead_id FROM consent_records WHERE scope = 'communications' AND status = 'Revoked'
               UNION SELECT lead_id FROM messages WHERE template IN ('opt_out_ack', 'consent_withdrawn') AND lead_id IS NOT NULL)
    SELECT (SELECT count(*) FROM leads)::int AS leads,
           (SELECT count(*) FROM s)::int AS sent,
           (SELECT count(*) FROM g)::int AS signed,
           (SELECT count(*) FROM s WHERE lead_id NOT IN (SELECT lead_id FROM g) AND lead_id NOT IN (SELECT lead_id FROM c) AND lead_id NOT IN (SELECT lead_id FROM o))::int AS waiting,
           (SELECT count(*) FROM c)::int AS closed,
           (SELECT count(*) FROM o)::int AS stopped,
           (SELECT count(DISTINCT lead_id) FROM consent_records WHERE basis = 'Direct Opt-In' AND status = 'Granted' AND scope = 'monitoring')::int AS monitoring,
           (SELECT count(DISTINCT lead_id) FROM consent_records WHERE basis = 'Direct Opt-In' AND status = 'Granted' AND scope = 'card_offer')::int AS card`);
  const p = (r.rows || r)[0] || {};
  return NextResponse.json({ pcf: { ...p, notSent: Math.max(0, Number(p.leads || 0) - Number(p.sent || 0)) }, settings: checkSettings() });
}
