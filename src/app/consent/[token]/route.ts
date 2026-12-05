import { NextRequest } from "next/server";
import { db } from "@/db";
import { sql } from "drizzle-orm";
import { hashToken } from "@/lib/consent-form";
import { PCF_HTML } from "@/lib/pcfHtml";

export const dynamic = "force-dynamic";
// Claude's PCF (design/glinfico-consent-flow.html), served on the secure single-code link.
const CONFIG = {
  endpoint: "/api/consent/form",
  wordingVersion: "2026-12-v1",
  withdrawUrl: "https://fod.glinfico.com/legal",
  termsUrl: "https://fod.glinfico.com/terms",
  privacyUrl: "https://fod.glinfico.com/privacy",
  esignUrl: "https://fod.glinfico.com/legal",
  nextUrl: process.env.FINGOAL_CONNECT_URL || "https://fod.glinfico.com",
  monitoring: { provider: "IDIQ", price: "31.49" },
  card: { issuer: "Jeeves", disclosure: "" },
  onConfirmed: null,
};
const safe = (s: string) => s.replace(/</g, "\\u003c");
const page = (title: string, msg: string, status: number) => new Response(
  `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>GLINFICO</title><body style="font-family:-apple-system,sans-serif;background:#faf9f5;display:grid;place-items:center;min-height:100vh;margin:0"><div style="max-width:380px;padding:28px;background:#fff;border-radius:20px;text-align:center"><b>GLINFICO</b><h2>${title}</h2><p style="color:#555">${msg}</p></div></body>`,
  { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });

export async function GET(_req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  let fn = "[First name]", src = "your bank", d = "";
  if (token !== "preview") {
    const r: any = await db.execute(sql`SELECT l.first_name, l.source, cl.used_at, cl.created_at FROM consent_links cl JOIN leads l ON l.id = cl.lead_id WHERE cl.token_hash = ${hashToken(token)} ORDER BY cl.id DESC LIMIT 1`);
    const row = (r.rows || r)[0];
    if (!row) return page("This link isn\u2019t valid", "Please use the most recent link we sent you, or contact GLINFICO.", 404);
    if (row.used_at) return page("You\u2019re already confirmed", "Thank you \u2014 your funding request is moving forward.<br><br><a href='/consent/withdraw?t=" + encodeURIComponent(token) + "' style='color:#555'>Withdraw my authorization</a>", 200);
    fn = row.first_name && row.first_name !== "Unknown" ? row.first_name : "there";
    src = /pfe|fei|submit/i.test(String(row.source || "")) ? "GLINFICO" : "your bank";
    d = new Date(row.created_at).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  }
  const qs = new URLSearchParams({ lead: "pcf", t: token, fn, src, d }).toString();
  const html = PCF_HTML.replace("__PCF_CONFIG__", safe(JSON.stringify({ ...CONFIG, withdrawUrl: token === "preview" ? CONFIG.withdrawUrl : "/consent/withdraw?t=" + encodeURIComponent(token), ...(_req.nextUrl.searchParams.get("from") === "ppg" ? { nextUrl: process.env.FINGOAL_CONNECT_URL || "/ppg" } : {}) }))).replace("__PCF_QS__", safe(JSON.stringify(qs)));
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}
