import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { sql } from "drizzle-orm";
import { hashToken } from "@/lib/consent-form";
import { randomToken } from "@/lib/vault";

// Staff-only (middleware): fresh non-expiring PCF link for one lead, by row id or AAI code. Sends nothing.
export async function POST(req: NextRequest) {
  const b: any = await req.json().catch(() => ({}));
  const key = String(b.leadId || "").trim();
  if (!key) return NextResponse.json({ error: "Lead ID or AAI required" }, { status: 400 });
  const n = Number(key);
  const token = randomToken();
  const r: any = await db.execute(sql`INSERT INTO consent_links (lead_id, token_hash, form_version, expires_at)
    SELECT id, ${hashToken(token)}, '2026-12-v1', NOW() + INTERVAL '100 years' FROM leads WHERE id = ${Number.isFinite(n) ? n : 0} OR code = ${key} LIMIT 1 RETURNING id`);
  if (!(r.rows || r).length) return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  const base = (process.env.VAULT_URL || process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin).replace(/\/$/, "");
  return NextResponse.json({ ok: true, url: `${base}/consent/${token}` });
}
