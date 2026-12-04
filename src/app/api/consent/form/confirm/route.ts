import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { sql } from "drizzle-orm";
import { hashToken } from "@/lib/consent-form";

// Adapter: Claude's "Confirm & Continue" → existing signing step (/api/consent/form: sealed, encrypted, Direct Opt-In).
export async function POST(req: NextRequest) {
  const b: any = await req.json().catch(() => ({}));
  const token = String(b.token || "");
  if (!token || token === "preview") return NextResponse.json({ ok: false, error: "Preview only" }, { status: 403 });
  const r: any = await db.execute(sql`SELECT cl.lead_id, l.first_name, l.last_name FROM consent_links cl JOIN leads l ON l.id = cl.lead_id WHERE cl.token_hash = ${hashToken(token)} ORDER BY cl.id DESC LIMIT 1`);
  const row = (r.rows || r)[0];
  if (!row) return NextResponse.json({ ok: false, error: "Invalid link" }, { status: 403 });
  const signature = `${row.first_name || ""} ${row.last_name || ""}`.replace(/Unknown/g, "").trim() || "One-tap confirmation";
  const scopes = { credit_pull: true, banking_search: true, communications: true, share_network: true, monitoring: false, card_offer: false };
  const res = await fetch(new URL("/api/consent/form", req.url), {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": req.headers.get("x-forwarded-for") || "", "user-agent": req.headers.get("user-agent") || "" },
    body: JSON.stringify({ token, lid: 0, scopes, signature }),
  });
  const j: any = await res.json().catch(() => ({}));
  if (res.ok && j.ok) return NextResponse.json({ ok: true, consent_id: j.envelope || j.evidence || "" });
  if (/already/i.test(String(j.error || ""))) return NextResponse.json({ ok: true, consent_id: "existing" });
  return NextResponse.json({ ok: false, error: j.error || "Could not save" }, { status: res.status || 500 });
}
