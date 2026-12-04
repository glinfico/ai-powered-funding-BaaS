import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";
// One-tap withdraw page (no staff). The link carries the borrower's own secure code: /consent/withdraw?t=<code>
export async function GET(req: NextRequest) {
  const t = String(req.nextUrl.searchParams.get("t") || "");
  const code = JSON.stringify(t).replace(/</g, "\\u003c");
  const html = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>GLINFICO</title>
<body style="font-family:-apple-system,BlinkMacSystemFont,sans-serif;background:#faf9f5;display:grid;place-items:center;min-height:100vh;margin:0">
<div style="max-width:380px;padding:28px;background:#fff;border-radius:20px;text-align:center">
<b>GLINFICO</b><h2>Withdraw your authorization</h2>
<p id="m" style="color:#555">GLINFICO will stop using your bank and credit information for this request, stop preparing your documents, and stop contacting you about it.</p>
<button id="b" style="width:100%;padding:14px;border:0;border-radius:14px;background:#1c1917;color:#fff;font-weight:600;font-size:15px">Withdraw authorization</button>
</div>
<script>
var t = ${code};
document.getElementById("b").onclick = function () {
  var b = this, m = document.getElementById("m"); b.disabled = true;
  fetch("/api/consent/form/withdraw", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: t }) })
    .then(function (r) { return r.json(); })
    .then(function (j) {
      if (j.ok) { m.textContent = "Your authorization has been withdrawn. You will not be contacted about this request again."; b.style.display = "none"; }
      else { m.textContent = "This link is not valid. Please use the link from your most recent message."; b.disabled = false; }
    })
    .catch(function () { m.textContent = "Connection problem. Please try again."; b.disabled = false; });
};
</script></body>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}
