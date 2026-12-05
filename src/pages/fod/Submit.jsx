import { LENDERS } from "@/config/network";
import { CCD_V2_URL } from "@/components/CcdV2Redirect";
import { useState } from "react";
import FodNav from "@/components/public/FodNav";
import FodFooter from "@/components/public/FodFooter";
import Starfield from "@/components/public/Starfield";
import { Upload, User } from "lucide-react";
import * as XLSX from "xlsx";

const loanTypes = ["Business Loan", "Equipment Financing", "Commercial Real Estate", "SBA Loan", "Line of Credit", "Invoice Factoring", "Merchant Cash Advance", "M&A Deal", "Bridge Loan", "Other"];

const EMPTY_FORM = { first_name: "", last_name: "", email: "", phone: "", company: "", loan_type: "", loan_amount: "", annual_revenue: "", years_in_business: "", notes: "", purchase_price: "", ebitda: "", seller_financing: "", buyer_equity: "", industry: "" };
const MA_FIELDS = [["purchase_price", "Purchase Price ($)", "2500000"], ["ebitda", "EBITDA or SDE ($/yr)", "600000"], ["seller_financing", "Seller Financing ($)", "250000"], ["buyer_equity", "Buyer Equity ($)", "250000"]];

// REI Deal Analyzer hand-off: read the numbers the Analyzer saved (valid for 6 hours) and prefill the form.
function readAnalysis() {
  try {
    const raw = sessionStorage.getItem("glinfico_rei_analysis");
    const a = raw ? JSON.parse(raw) : null;
    return a && Date.now() - (a.savedAt || 0) < 6 * 3600 * 1000 ? a : null;
  } catch { return null; }
}
function formFromAnalysis(a) {
  if (!a) return EMPTY_FORM;
  const usd = (v) => (Number(v) > 0 ? "$" + Math.round(Number(v)).toLocaleString() : "n/a");
  const loan = Number(a.ltv) > 0 && Number(a.purchasePrice) > 0 ? Math.round((Number(a.ltv) / 100) * Number(a.purchasePrice)) : 0;
  const parts = ["purchase " + usd(a.purchasePrice), "rehab " + usd(a.rehabCost), "after-repair value " + usd(a.arv)];
  if (a.ltv) parts.push("LTV " + a.ltv + "%");
  if (a.ltc) parts.push("LTC " + a.ltc + "%");
  if (a.dscr) parts.push("DSCR " + a.dscr);
  if (a.grade) parts.push("grade " + a.grade);
  return { ...EMPTY_FORM, loan_type: "Bridge Loan", loan_amount: loan ? String(loan) : "", notes: "From the REI Deal Analyzer: " + parts.join(", ") + "." };
}

export default function FodSubmit() {
  const [mode, setMode] = useState(() => (readAnalysis() ? "individual" : null)); // null | "individual" | "bulk"
  const [form, setForm] = useState(() => formFromAnalysis(readAnalysis()));
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [csvFile, setCsvFile] = useState(null);
  const [bulkLoading, setBulkLoading] = useState(false);
  const [bulkResult, setBulkResult] = useState(null);
  const [bulkProgress, setBulkProgress] = useState({ completed: 0, total: 0 });

  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }));

  const handleIndividual = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const isMca = form.loan_type === "Merchant Cash Advance";
      // Real-estate deals go to the GLINFICO Control Center (CCD-V2) intake → 4 engines.
      // If CCD-V2 can't be reached, fall through to the existing backend so no deal is lost.
      let analysis = null;
      try {
        const raw = sessionStorage.getItem("glinfico_rei_analysis");
        const a = raw ? JSON.parse(raw) : null;
        if (a && Date.now() - (a.savedAt || 0) < 6 * 3600 * 1000) analysis = a;
      } catch { /* ignore */ }
      const isRealEstate = /real estate|property|rental|flip|bridge|cre/i.test(form.loan_type) || !!analysis;
      const isMA = form.loan_type === "M&A Deal";
      if (!isMca && (isRealEstate || isMA)) {
        try {
          const r = await fetch(`${CCD_V2_URL}/api/intake/deal`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...form, analysis, website: form.website || "" }),
          });
          const j = await r.json().catch(() => ({}));
          if (r.ok && j.ok) {
            try { sessionStorage.removeItem("glinfico_rei_analysis"); } catch { /* ignore */ }
            setSubmitted(true);
            return;
          }
          if (r.status >= 400 && r.status < 500) throw new Error(j.error || "Please check the form and try again.");
        } catch (err) {
          if (err instanceof Error && !/fetch|network|load/i.test(err.message)) throw err; // validation errors shown to user
          // network/server problem → fall back to the existing backend below
        }
      }
      const response = await fetch(isMca ? "/api/mca/submit" : "/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(isMca ? {
          merchantInfo: {
            first_name: form.first_name.trim(),
            last_name: form.last_name.trim(),
            email: form.email.trim(),
            phone: form.phone.trim(),
            company: form.company.trim(),
            annual_revenue: Number(form.annual_revenue) || 0,
            years_in_business: Number(form.years_in_business) || 0,
            notes: form.notes.trim(),
            industry: form.industry || "",
          },
          requestedAmount: Number(form.loan_amount) || 0,
        } : {
          ...form,
          loan_amount: Number(form.loan_amount) || 0,
          annual_revenue: Number(form.annual_revenue) || 0,
          years_in_business: Number(form.years_in_business) || 0,
          loan_type: form.loan_type.toLowerCase().replace(/&/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""),
          source: "website",
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) {
        throw new Error(result.error || result.details || "The server could not submit this deal.");
      }
      setSubmitted(true);
    } catch (err) {
      window.alert("Deal submission failed: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleBulkUpload = async (e) => {
    e.preventDefault();
    if (!csvFile) return;
    setBulkLoading(true);
    setBulkResult(null);
    setBulkProgress({ completed: 0, total: 0 });
    try {
      const workbook = XLSX.read(await csvFile.arrayBuffer(), { type: "array" });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(firstSheet, { defval: "", raw: false });
      const normalizeHeader = (value) => String(value).trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
      const leads = rows.map((row) => {
        const obj = {};
        Object.entries(row).forEach(([key, value]) => { obj[normalizeHeader(key)] = value; });
        return {
          first_name: obj.first_name || obj.firstname || obj.first || "",
          last_name: obj.last_name || obj.lastname || obj.last || "",
          email: obj.email || "",
          phone: obj.phone || obj.phone_number || "",
          company: obj.company || obj.business_name || obj.company_name || "",
          industry: obj.industry || "",
          state: obj.state || "",
          loan_type: String(obj.loan_type || "other").toLowerCase().replace(/&/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""),
          loan_amount: Number(String(obj.loan_amount || obj.amount || 0).replace(/[$,]/g, "")) || 0,
          annual_revenue: Number(String(obj.annual_revenue || obj.revenue || 0).replace(/[$,]/g, "")) || 0,
          years_in_business: Number(obj.years_in_business || obj.years || 0) || 0,
          notes: obj.notes || obj.description || "",
        };
      }).filter((lead) => lead.first_name || lead.email || lead.company);

      if (!leads.length) throw new Error("No usable lead rows were found. Check that the first row contains column headers.");
      if (leads.length > 1000) throw new Error("Please upload no more than 1,000 leads per batch.");
      setBulkProgress({ completed: 0, total: leads.length });

      const failures = [];
      let nextIndex = 0;
      const worker = async () => {
        while (nextIndex < leads.length) {
          const index = nextIndex++;
          const lead = leads[index];
          try {
            const response = await fetch("/api/leads", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(lead),
            });
            const result = await response.json().catch(() => ({}));
            if (!response.ok || !result.success) {
              throw new Error(result.error || result.details || "Server rejected this lead.");
            }
          } catch (err) {
            failures.push({ row: index + 2, error: err.message });
          } finally {
            setBulkProgress((current) => ({ ...current, completed: current.completed + 1 }));
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(5, leads.length) }, () => worker()));
      setBulkResult({ success: failures.length === 0, count: leads.length - failures.length, attempted: leads.length, failures });
    } catch (err) {
      setBulkResult({ success: false, error: err.message, count: 0, attempted: 0, failures: [] });
    } finally {
      setBulkLoading(false);
    }
  };

  if (submitted) {
    return (
      <div className="min-h-screen bg-[#0a0a12] text-white flex flex-col">
        <FodNav />
        <div className="flex-1 flex items-center justify-center px-4 pt-20">
          <div className="text-center max-w-md">
            <div className="w-20 h-20 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center mx-auto mb-6 text-4xl">✅</div>
            <h2 className="text-3xl font-extrabold mb-3">Deal Submitted!</h2>
            <p className="text-slate-400 text-lg mb-6">Our team will review your deal and match you with the best lenders within 24 hours.</p>
            <button onClick={() => { setSubmitted(false); setMode(null); setForm(EMPTY_FORM); }}
              className="px-6 py-2.5 rounded-xl border border-white/20 text-white hover:border-amber-400/50 hover:text-amber-400 text-sm font-medium transition-all">
              Submit Another Deal
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (bulkResult?.success) {
    return (
      <div className="min-h-screen bg-[#0a0a12] text-white flex flex-col">
        <FodNav />
        <div className="flex-1 flex items-center justify-center px-4 pt-20">
          <div className="text-center max-w-md">
            <div className="w-20 h-20 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center mx-auto mb-6 text-4xl">✅</div>
            <h2 className="text-3xl font-extrabold mb-3">{bulkResult.count} of {bulkResult.attempted} Leads Imported</h2>
            <p className="text-slate-400 text-lg mb-6">Each accepted lead was sent through the native submission API and funding-match workflow.</p>
            <button onClick={() => { setBulkResult(null); setMode(null); setCsvFile(null); }}
              className="px-6 py-2.5 rounded-xl border border-white/20 text-white hover:border-amber-400/50 hover:text-amber-400 text-sm font-medium transition-all">
              Upload More
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0a0a12] text-white">
      <FodNav />

      <section className="relative pt-32 pb-12 px-4 text-center overflow-hidden">
        <Starfield />
        <div className="relative z-10 max-w-3xl mx-auto">
          <h1 className="text-5xl font-extrabold mb-4">Submit a <span className="text-amber-400">Deal</span></h1>
          <p className="text-slate-300 text-lg">Get matched with {LENDERS} lenders in minutes.</p>
        </div>
      </section>

      {/* Mode selector */}
      {!mode && (
        <section className="max-w-2xl mx-auto px-4 sm:px-6 pb-32">
          <div className="grid sm:grid-cols-2 gap-6">
            <button onClick={() => setMode("individual")}
              className="bg-[#0f0f1e] border border-white/10 hover:border-amber-500/50 rounded-2xl p-10 flex flex-col items-center gap-4 transition-all group">
              <div className="w-16 h-16 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center group-hover:border-amber-500/60 transition-all">
                <User className="w-7 h-7 text-amber-400" />
              </div>
              <div className="text-center">
                <p className="text-white font-bold text-lg mb-1">Individual Submission</p>
                <p className="text-slate-400 text-sm">Submit a single deal with full details</p>
              </div>
            </button>
            <button onClick={() => setMode("bulk")}
              className="bg-[#0f0f1e] border border-white/10 hover:border-amber-500/50 rounded-2xl p-10 flex flex-col items-center gap-4 transition-all group">
              <div className="w-16 h-16 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center group-hover:border-amber-500/60 transition-all">
                <Upload className="w-7 h-7 text-amber-400" />
              </div>
              <div className="text-center">
                <p className="text-white font-bold text-lg mb-1">Bulk Lead Upload</p>
                <p className="text-slate-400 text-sm">Upload a CSV, Excel sheet, or Google Sheet export</p>
              </div>
            </button>
          </div>
        </section>
      )}

      {/* Individual Form */}
      {mode === "individual" && (
        <section className="max-w-2xl mx-auto px-4 sm:px-6 pb-24">
          <button onClick={() => setMode(null)} className="text-slate-400 hover:text-white text-sm mb-6 flex items-center gap-1 transition-colors">
            ← Back
          </button>
          <form onSubmit={handleIndividual} className="bg-[#0f0f1e] border border-white/10 rounded-2xl p-8 space-y-5">
            <div className="grid sm:grid-cols-2 gap-4">
              {[["first_name", "First Name", "John"], ["last_name", "Last Name", "Smith"]].map(([k, label, ph]) => (
                <div key={k}>
                  <label className="text-slate-400 text-xs uppercase tracking-wider mb-1 block">{label}</label>
                  <input required value={form[k]} onChange={set(k)} className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/50 text-sm" placeholder={ph} />
                </div>
              ))}
            </div>
            {[["email", "Email", "you@company.com", "email"], ["phone", "Phone", "555-000-0000", "tel"], ["company", "Company / Business Name", "ACME Corp", "text"]].map(([k, label, ph, type]) => (
              <div key={k}>
                <label className="text-slate-400 text-xs uppercase tracking-wider mb-1 block">{label}</label>
                <input type={type} value={form[k]} onChange={set(k)} className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/50 text-sm" placeholder={ph} />
              </div>
            ))}
            <div>
              <label className="text-slate-400 text-xs uppercase tracking-wider mb-1 block">Loan Type</label>
              <select required value={form.loan_type} onChange={set("loan_type")} className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-amber-500/50 text-sm">
                <option value="">Select loan type...</option>
                {loanTypes.map(t => <option key={t} value={t} className="bg-[#0f0f1e]">{t}</option>)}
              </select>
            </div>
            <div className="grid sm:grid-cols-3 gap-4">
              {[["loan_amount", "Loan Amount ($)", "500000"], ["annual_revenue", "Annual Revenue ($)", "1000000"], ["years_in_business", "Years in Business", "5"]].map(([k, label, ph]) => (
                <div key={k}>
                  <label className="text-slate-400 text-xs uppercase tracking-wider mb-1 block">{label}</label>
                  <input type="number" value={form[k]} onChange={set(k)} className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/50 text-sm" placeholder={ph} />
                </div>
              ))}
            </div>
            {form.loan_type === "M&A Deal" && (
              <div className="grid sm:grid-cols-2 gap-4">
                {MA_FIELDS.map(([k, label, ph]) => (
                  <div key={k}>
                    <label className="text-slate-400 text-xs uppercase tracking-wider mb-1 block">{label}</label>
                    <input type="number" value={form[k]} onChange={set(k)} className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/50 text-sm" placeholder={ph} />
                  </div>
                ))}
                <div className="sm:col-span-2">
                  <label className="text-slate-400 text-xs uppercase tracking-wider mb-1 block">Industry</label>
                  <input value={form.industry} onChange={set("industry")} className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/50 text-sm" placeholder="e.g. HVAC services" />
                </div>
              </div>
            )}
            <div>
              <label className="text-slate-400 text-xs uppercase tracking-wider mb-1 block">Additional Notes</label>
              <textarea rows={3} value={form.notes} onChange={set("notes")} className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/50 text-sm resize-none" placeholder="Any additional details about your funding needs..." />
            </div>
            <button type="submit" disabled={loading} className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-black font-bold transition-all">
              {loading ? "Submitting..." : "Submit Deal →"}
            </button>
          </form>
        </section>
      )}

      {/* Bulk Upload Form */}
      {mode === "bulk" && (
        <section className="max-w-2xl mx-auto px-4 sm:px-6 pb-24">
          <button onClick={() => setMode(null)} className="text-slate-400 hover:text-white text-sm mb-6 flex items-center gap-1 transition-colors">
            ← Back
          </button>
          <form onSubmit={handleBulkUpload} className="bg-[#0f0f1e] border border-white/10 rounded-2xl p-8 space-y-6">
            <div>
              <h3 className="text-white font-bold text-lg mb-1">Bulk Lead Import</h3>
              <p className="text-slate-400 text-sm">Upload a CSV or Excel export. Columns recognized: <span className="text-amber-400">first_name, last_name, email, phone, company, loan_type, loan_amount, annual_revenue, years_in_business, notes</span></p>
            </div>

            <div className="border-2 border-dashed border-white/10 hover:border-amber-500/30 rounded-xl p-10 text-center transition-all cursor-pointer relative"
              onClick={() => document.getElementById('csv-upload').click()}>
              <Upload className="w-10 h-10 text-amber-400/60 mx-auto mb-3" />
              {csvFile ? (
                <div>
                  <p className="text-white font-medium">{csvFile.name}</p>
                  <p className="text-slate-400 text-sm mt-1">{(csvFile.size / 1024).toFixed(1)} KB</p>
                </div>
              ) : (
                <div>
                  <p className="text-white font-medium">Click to upload file</p>
                  <p className="text-slate-400 text-sm mt-1">CSV, XLS, or XLSX · Export Google Sheets as CSV</p>
                </div>
              )}
              <input id="csv-upload" type="file" accept=".csv,.xls,.xlsx" className="hidden"
                onChange={e => setCsvFile(e.target.files[0])} />
            </div>

            {bulkResult?.success === false && (
              <div className="text-red-400 text-sm space-y-1">
                {bulkResult.error && <p>Error: {bulkResult.error}</p>}
                {bulkResult.attempted > 0 && <p>Imported {bulkResult.count} of {bulkResult.attempted} rows. Failed rows: {bulkResult.failures?.map((item) => item.row).join(", ") || "none reported"}.</p>}
                {bulkResult.failures?.slice(0, 5).map((item) => <p key={item.row}>Row {item.row}: {item.error}</p>)}
              </div>
            )}
            {bulkLoading && bulkProgress.total > 0 && (
              <p className="text-amber-300 text-sm">Processed {bulkProgress.completed} of {bulkProgress.total} rows. Keep this page open until processing finishes.</p>
            )}

            <button type="submit" disabled={!csvFile || bulkLoading}
              className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-black font-bold transition-all">
              {bulkLoading ? `Processing ${bulkProgress.completed}/${bulkProgress.total || "…" }...` : "Import Leads →"}
            </button>
          </form>
        </section>
      )}

      <FodFooter />
    </div>
  );
}