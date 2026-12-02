import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { sql } from "drizzle-orm";
import { hashToken } from "@/lib/consent-form";

// Adapter: Claude's Step 2 → monitoring (IDIQ) and card (Jeeves) choices on the signed PCF.
export async function POST(req: NextRequest) {
  const b: any = await req.json().catch(() => ({}));
  const token = String(b.token || "");
  const r: any = await db.execute(sql`SELECT cl.lead_id FROM consent_links cl WHERE cl.token_hash = ${hashToken(token)} ORDER BY cl.id DESC LIMIT 1`);
  const row = (r.rows || r)[0];
  if (!row) return NextResponse.json({ ok: false, error: "Invalid link" }, { status: 403 });
  const id = Number(row.lead_id);
  const signed: any = await db.execute(sql`SELECT 1 FROM consent_records WHERE lead_id = ${id} AND basis = 'Direct Opt-In' LIMIT 1`);
  if (!(signed.rows || signed).length) return NextResponse.json({ ok: false, error: "Confirm the request first" }, { status: 409 });
  for (const [scope, choice] of [["monitoring", b.monitoring], ["card_offer", b.card]] as const) {
    if (choice !== "added" && choice !== "declined") continue;
    const status = choice === "added" ? "Granted" : "Declined";
    const u: any = await db.execute(sql`UPDATE consent_records SET status = ${status}, basis = 'Direct Opt-In', captured_at = NOW() WHERE lead_id = ${id} AND scope = ${scope} RETURNING id`);
    if (!(u.rows || u).length) await db.execute(sql`INSERT INTO consent_records (lead_id, scope, status, basis, vendor_name, evidence_ref, consent_text_version, captured_at, expires_at) VALUES (${id}, ${scope}, ${status}, 'Direct Opt-In', '', '', '2026-12-v1', NOW(), NOW() + INTERVAL '100 years')`);
  }
  return NextResponse.json({ ok: true });
}
