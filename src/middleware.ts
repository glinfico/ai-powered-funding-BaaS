import { NextRequest, NextResponse } from "next/server";
import { verifySession, GATE_COOKIE } from "@/lib/gate";

// ONE code base, TWO zones (owner rule — see docs/SYSTEM.md):
//   SITE_ZONE=ccd  The CCD: a wall. Admin screens and admin addresses only; no portal or public page exists here.
//   SITE_ZONE=ccv  The CCV (Vault): gates, private portals, markets, PCF, intake; no admin screen or admin address exists here.
//   (unset)        Both zones on one address, as before the split.
const ZONE = (process.env.SITE_ZONE || "").toLowerCase();
const VAULT_URL = (process.env.VAULT_URL || "").replace(/\/$/, "");

// Public: health, sign-in, public consent e-form, Twilio webhook, PayPal webhook
// (the PayPal webhook verifies every event's signature with PayPal before acting;
// the engine cycle requires CRON_SECRET).
const PUBLIC_API = ["/api/health", "/api/consent/form", "/api/consent/webhook", "/api/gate", "/api/paypal/webhook", "/api/engines/cycle", "/api/intake"];

const CCD_PAGES = ["/crm", "/lab", "/dropbox"]; // admin screens — CCD only
const VAULT_PAGES = ["/ppg", "/invest", "/consent"]; // outside doors — CCV only
const VAULT_ONLY_API = ["/api/ppg", "/api/intake", "/api/consent/form"]; // outside doors — CCV only
const VAULT_API = ["/api/health", "/api/gate", "/api/ppg", "/api/intake", "/api/consent/form", "/api/consent/webhook", "/api/paypal/webhook"]; // all the CCV answers
const under = (path: string, list: string[]) => list.some(p => path === p || path.startsWith(p + "/"));
const notHere = () => new NextResponse("Not found", { status: 404 });

export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;

  // The wall: a path that belongs to the other zone does not exist on this address.
  if (ZONE === "ccd") {
    if (path === "/consent/preview") return NextResponse.next(); // sample form shown inside AI Comms; it cannot sign anything
    if (under(path, VAULT_PAGES) || under(path, VAULT_ONLY_API)) return notHere();
  }
  if (ZONE === "ccv") {
    if (under(path, CCD_PAGES)) return notHere();
    if (path.startsWith("/api/") && !under(path, VAULT_API)) return notHere();
  }

  const s = await verifySession(req.cookies.get(GATE_COOKIE)?.value);

  if (path.startsWith("/api/")) {
    if (PUBLIC_API.some(p => path === p || path.startsWith(p + "/"))) return NextResponse.next();
    if (!s.ok) return NextResponse.json({ error: "Staff sign-in required (PPG).", gate: "/gate" }, { status: 401 });
    if (path.startsWith("/api/ppg")) return NextResponse.next(); // any signed-in user: own portal data
    if (s.role !== "admin") return NextResponse.json({ error: "Admin role required — request access via LAE." }, { status: 403 });
    return NextResponse.next();
  }

  if (under(path, CCD_PAGES)) {
    if (!s.ok) return redirect(req, "/gate", path);
    if (s.role !== "admin") {
      // Portal users never see the CCD. On the CCD address they are sent to the Vault.
      if (ZONE === "ccd") return VAULT_URL ? NextResponse.redirect(VAULT_URL + "/ppg") : notHere();
      return redirect(req, "/ppg", path);
    }
    return NextResponse.next();
  }
  if (path.startsWith("/ppg")) {
    if (!s.ok) return redirect(req, "/gate", path);
    return NextResponse.next();
  }
  return NextResponse.next();
}

function redirect(req: NextRequest, to: string, next: string) {
  const url = req.nextUrl.clone();
  url.pathname = to;
  url.searchParams.set("next", next);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/crm/:path*", "/lab/:path*", "/dropbox/:path*", "/ppg/:path*", "/invest/:path*", "/consent/:path*", "/api/:path*"],
};
