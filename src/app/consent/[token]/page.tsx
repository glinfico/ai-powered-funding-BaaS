"use client";
import { use, useEffect, useState } from "react";
import { ShieldCheck, Check, Landmark, BellRing, CreditCard } from "lucide-react";

// Legal links — replace with your final URLs (counsel-approved).
const LEGAL = { terms: "https://fod.glinfico.com/terms", privacy: "https://fod.glinfico.com/privacy", esign: "https://fod.glinfico.com/e-sign" };
const AUTHS = [
  "Securely connect to my business bank account(s) through our data provider to review my account and transaction data.",
  "Obtain my credit information through a soft inquiry, which will not affect my credit score.",
  "Share my application and this information with lenders, brokers and investors in GLINFICO\u2019s network to find funding offers for me.",
  "Contact me about this request by phone, text and email.",
];
const CORE = ["credit_pull", "banking_search", "communications"];
const MONITORING = { id: "m3149", price: "$31.49/mo", note: "Includes AI-powered credit repair \u00b7 buy down to a lower plan or cancel anytime" };

export default function ConsentPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [state, setState] = useState<any>(null);
  const [error, setError] = useState("");
  const [step, setStep] = useState<1 | 2>(1);
  const [monitoring, setMonitoring] = useState<boolean | null>(null);
  const [card, setCard] = useState<boolean | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<any>(null);
  const lid = typeof window !== "undefined" ? Number(new URLSearchParams(window.location.search).get("lid") || 0) : 0;

  useEffect(() => {
    fetch(`/api/consent/form?token=${token}&lid=${lid}`, { cache: "no-store" })
      .then(r => r.json())
      .then(j => { if (!j.valid) setError(j.error || "This link is not valid or has expired."); else setState(j); })
      .catch(() => setError("We couldn\u2019t load your request. Please try again."));
  }, [token, lid]);

  const lead = state?.lead || {};
  const first = lead.firstName && lead.firstName !== "Unknown" ? lead.firstName : "there";
  const source = lead.source || lead.vendorName || "your bank";
  const date = lead.createdAt ? new Date(lead.createdAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "";
  const sectionIds: string[] = (state?.form?.sections || []).map((s: any) => s.id);

  async function finish() {
    setSubmitting(true); setError("");
    const scopes: Record<string, boolean> = {};
    sectionIds.forEach(id => { scopes[id] = CORE.includes(id) || (id === "monitoring" && monitoring === true) || (id === "card_offer" && card === true); });
    const signature = `${lead.firstName || ""} ${lead.lastName || ""}`.replace(/Unknown/g, "").trim() || "One-tap confirmation";
    try {
      const r = await fetch("/api/consent/form", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, lid, scopes, signature, monitoringPlan: monitoring ? { id: MONITORING.id, price: MONITORING.price } : null }) });
      const j = await r.json();
      if (j.ok) setDone(j); else setError(j.error || "Something went wrong. Please try again.");
    } catch { setError("Connection lost. Please try again."); }
    setSubmitting(false);
  }

  const btn = "w-full bg-stone-900 hover:bg-stone-800 text-white font-semibold text-[15px] py-4 rounded-2xl disabled:opacity-60";
  const opt = (on: boolean) => `w-full text-left border-2 rounded-xl px-4 py-3 ${on ? "border-emerald-600 bg-emerald-50/50" : "border-stone-200"}`;
  return (
    <main className="min-h-screen bg-[#faf9f5] flex items-center justify-center px-4 py-8" style={{ fontFamily: "Inter, -apple-system, BlinkMacSystemFont, sans-serif" }}>
      <div className="w-full max-w-md bg-white rounded-3xl border border-stone-200 shadow-sm p-6 sm:p-8">
        <div className="flex items-center justify-between mb-7">
          <span className="font-black tracking-tight text-lg text-stone-900">GLINFICO</span>
          <span className="text-[11px] font-semibold text-stone-500 bg-stone-100 rounded-full px-3 py-1">{done ? "Complete" : `Step ${step} of 2`}</span>
        </div>

        {error && !state && <p className="text-sm text-red-700 bg-red-50 rounded-xl p-4">{error}</p>}
        {!state && !error && <p className="text-sm text-stone-500">Loading your request…</p>}

        {state && !done && step === 1 && (
          <>
            <h1 className="text-2xl font-bold leading-tight text-stone-900">We&rsquo;ve received your funding request</h1>
            <p className="mt-3 text-[15px] leading-relaxed text-stone-600">Thanks, {first}. Your request for business funding from {source}{date ? ` on ${date}` : ""} is ready for review. Please confirm below to continue.</p>
            <p className="mt-6 text-[11px] font-bold tracking-wider text-stone-500">BY TAPPING CONFIRM, I AUTHORIZE GLINFICO TO:</p>
            <ul className="mt-3 space-y-3">
              {AUTHS.map(a => (
                <li key={a} className="flex gap-3 text-[14px] leading-snug text-stone-700">
                  <span className="mt-0.5 w-5 h-5 shrink-0 rounded-full bg-emerald-100 grid place-items-center"><Check className="w-3.5 h-3.5 text-emerald-700" /></span><span>{a}</span>
                </li>
              ))}
            </ul>
            <button onClick={() => setStep(2)} className={`mt-7 ${btn}`}>Confirm &amp; Continue</button>
            <p className="mt-4 text-[12px] text-stone-500 text-center">You can withdraw this authorization at any time by replying STOP or contacting GLINFICO.</p>
          </>
        )}

        {state && !done && step === 2 && (
          <>
            <h1 className="text-2xl font-bold leading-tight text-stone-900">Your funding extras</h1>
            <p className="mt-3 text-[15px] leading-relaxed text-stone-600">Choose the options included with your GLINFICO funding.</p>

            <div className="mt-6 flex items-center gap-2 font-semibold text-[15px] text-stone-900"><BellRing className="w-5 h-5 text-stone-700" />24/7 credit monitoring + AI-powered credit repair</div>
            <p className="text-[12px] text-stone-500 mt-1">Optional. You can buy down to a lower plan or cancel anytime.</p>
            <div className="mt-3 space-y-2">
              <button onClick={() => setMonitoring(true)} className={opt(monitoring === true)}>
                <span className="font-semibold text-stone-900">Add · {MONITORING.price}</span><span className="block text-[12px] text-emerald-700 font-semibold">{MONITORING.note}</span>
              </button>
              <button onClick={() => setMonitoring(false)} className={opt(monitoring === false)}><span className="font-semibold text-stone-700">No thanks</span></button>
            </div>

            <div className="mt-6 flex items-center gap-2 font-semibold text-[15px] text-stone-900"><CreditCard className="w-5 h-5 text-stone-700" />Corporate / business spending card</div>
            <p className="text-[12px] text-emerald-700 font-semibold mt-1">No fee</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button onClick={() => setCard(true)} className={opt(card === true)}><span className="font-semibold text-stone-900">Yes, send offer</span></button>
              <button onClick={() => setCard(false)} className={opt(card === false)}><span className="font-semibold text-stone-700">No thanks</span></button>
            </div>

            {error && <p className="mt-4 text-sm text-red-700">{error}</p>}
            <button onClick={finish} disabled={submitting || monitoring === null || card === null} className={`mt-6 ${btn}`}>{submitting ? "Saving…" : "Finish"}</button>
            <button onClick={() => setStep(1)} className="mt-3 w-full text-[13px] text-stone-500 hover:underline">Back</button>
          </>
        )}

        {done && (
          <div className="text-center">
            <div className="mx-auto w-12 h-12 rounded-full bg-emerald-100 grid place-items-center"><ShieldCheck className="w-6 h-6 text-emerald-700" /></div>
            <h1 className="mt-4 text-2xl font-bold text-stone-900">You&rsquo;re confirmed</h1>
            <p className="mt-2 text-[15px] text-stone-600">Last step: securely connect your business bank account so we can find your best funding offers.</p>
            {done.fingoalConnectUrl
              ? <a href={done.fingoalConnectUrl} className={`mt-6 inline-flex items-center justify-center gap-2 ${btn}`}><Landmark className="w-5 h-5" />Connect your business bank account</a>
              : <p className="mt-6 text-sm text-stone-500">We&rsquo;ll send you the secure bank-connection link shortly.</p>}
          </div>
        )}

        <div className="mt-8 pt-5 border-t border-stone-100 text-center text-[12px] text-stone-500">
          <a href={LEGAL.terms} className="hover:underline">Terms</a> · <a href={LEGAL.privacy} className="hover:underline">Privacy Policy</a> · <a href={LEGAL.esign} className="hover:underline">E-Sign Consent</a>
        </div>
      </div>
    </main>
  );
}
