import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { sql } from "drizzle-orm";
import { verifySession, GATE_COOKIE } from "@/lib/gate";
import { hashToken, FORM_VERSION } from "@/lib/consent-form";
import { randomToken } from "@/lib/vault";

export const dynamic = "force-dynamic";
// The signed-in borrower's own PCF: status (GET) and a fresh secure link to sign it inside the platform (POST).
async function mine(req: NextRequest) {
  const s = await verifySession(req.cookies.get(GATE_COOKIE)?.value);
  if (!s.ok || !s.email || s.role !== "borrower") return { ok: s.ok, lead: null as any };
  const r: any = await db.execute(sql`SELECT id, code FROM leads WHERE lower(email) = ${s.email.toLowerCase()} ORDER BY id DESC LIMIT 1`);
  return { ok: true, lead: (r.rows || r)[0] || null };
}

export async function GET(req: NextRequest) {
  const m = await mine(req);
  if (!m.ok) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  if (!m.lead) return NextResponse.json({ lead: false });
  const c: any = await db.execute(sql`SELECT status, captured_at FROM consent_records WHERE lead_id = ${m.lead.id} AND basis = 'Direct Opt-In' AND scope IN ('credit_pull', 'banking_search') ORDER BY id DESC LIMIT 1`);
  const row = (c.rows || c)[0];
  return NextResponse.json({ lead: true, aai: m.lead.code || "", signed: Boolean(row) && row.status === "Granted", withdrawn: Boolean(row) && row.status === "Revoked" });
}

export async function POST(req: NextRequest) {
  const m = await mine(req);
  if (!m.ok) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  if (!m.lead) return NextResponse.json({ error: "No application found for this account" }, { status: 404 });
  const token = randomToken();
  await db.execute(sql`INSERT INTO consent_links (lead_id, token_hash, form_version, expires_at) VALUES (${m.lead.id}, ${hashToken(token)}, ${FORM_VERSION}, NOW() + INTERVAL '100 years')`);
  return NextResponse.json({ ok: true, url: `/consent/${token}?from=ppg` });
}
