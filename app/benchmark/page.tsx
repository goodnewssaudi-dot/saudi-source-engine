"use client";
import { useEffect, useMemo, useState } from "react";

type Source = { id: string; name: string };
type Row = { id: string; name: string; accepted: boolean; bestMethod: string; qualityPercent: number; uniqueArticles: number; methods: { method: string; ok: boolean; count: number; error?: string }[] };
export default function BenchmarkPage() {
  const [token, setToken] = useState("");
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [checked, setChecked] = useState(0);
  const [accepted, setAccepted] = useState(0);
  const [current, setCurrent] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState("");
  const [runId, setRunId] = useState("");
  const [done, setDone] = useState(false);
  const summary = useMemo(() => ({
    passed: rows.filter(x => x.accepted).length,
    failed: rows.filter(x => !x.accepted).length
  }), [rows]);
  useEffect(() => {
    const hash = window.location.hash;
    if (hash.startsWith("#key=")) {
      let accessKey = "";
      try { accessKey = decodeURIComponent(hash.slice(5)); } catch { accessKey = ""; }
      window.history.replaceState(null, "", window.location.pathname);
      if (accessKey.length >= 20) { setToken(accessKey); void start(accessKey); }
    }
  }, []);
  async function start(accessKey = token) {
    if (running || accessKey.length < 20) return;
    setRunning(true); setError(""); setRows([]); setChecked(0); setAccepted(0); setProgress(0); setDone(false);
    try {
      const headers = { "content-type": "application/json", "x-benchmark-token": accessKey };
      const startResponse = await fetch("/api/benchmark", { method: "POST", headers, body: JSON.stringify({ action: "start" }) });
      const startData = await startResponse.json();
      if (!startResponse.ok) throw new Error(startData.error || "تعذر بدء الاختبار");
      setRunId(startData.runId);
      const sources = startData.sources as Source[];
      if (sources.length !== 299) throw new Error("قائمة المصادر لا تحتوي على 299 مصدرًا");
      let complete = 0, pass = 0;
      for (let i = 0; i < sources.length; i += 1) {
        const batch = [sources[i]];
        setCurrent(batch.map(x => x.name).join("، "));
        const response = await fetch("/api/benchmark", { method: "POST", headers, body: JSON.stringify({ action: "batch", runId: startData.runId, ids: batch.map(x => x.id) }) });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "تعذرت معالجة الدفعة " + (Math.floor(i / 4) + 1));
        complete += data.checked;
        pass += data.accepted;
        if (!data.result) throw new Error("لم تُرجع واجهة الاختبار نتيجة المصدر");
        setRows(old => [...old, data.result]);
        setChecked(complete); setAccepted(pass); setProgress(Math.round(complete / sources.length * 100));
      }
      const finishResponse = await fetch("/api/benchmark", { method: "POST", headers, body: JSON.stringify({ action: "finish", runId: startData.runId, checked: complete, accepted: pass }) });
      if (!finishResponse.ok) throw new Error("اكتمل الاستخراج لكن تعذر إغلاق سجل الاختبار");
      setCurrent("اكتمل فحص المصادر الـ299");
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "حدث خطأ غير متوقع");
      setCurrent("توقف الاختبار؛ النتائج السابقة محفوظة");
    } finally { setRunning(false); }
  }
  return <main style={{ maxWidth: 900, margin: "40px auto", padding: "0 20px", color: "#eee", fontFamily: "Arial,sans-serif", direction: "rtl" }}>
    <h1 style={{ fontSize: 27, marginBottom: 8 }}>اختبار المصادر الشامل</h1>
    <p style={{ color: "#aaa", lineHeight: 1.8 }}>تدقيق مستقل لـ299 مصدرًا عبر RSS/Atom وJSON/API وSitemap XML وHTML وصفحات الأقسام والأرشيف. لا يغيّر مصادر الإنتاج أو الأخبار أو حالة الرصد اليومية.</p>
    <label style={{ display: "block", margin: "24px 0 8px" }}>رمز تشغيل الاختبار</label>
    <input value={token} onChange={e => setToken(e.target.value)} type="password" autoComplete="off" placeholder="أدخل رمز التشغيل" disabled={running} style={{ width: "100%", boxSizing: "border-box", padding: 13, borderRadius: 9, border: "1px solid #555", background: "#171717", color: "#fff" }} />
    <button onClick={() => start()} disabled={running || token.length < 20} style={{ width: "100%", marginTop: 12, padding: 15, border: 0, borderRadius: 9, background: running ? "#555" : "#c9a65c", color: "#111", fontWeight: 700, fontSize: 16 }}>
      {running ? "جارٍ اختبار المصادر…" : done ? "إعادة الاختبار الكامل" : "بدء الاختبار الشامل — 299 مصدرًا"}
    </button>
    {(running || checked > 0) && <section style={{ marginTop: 24, padding: 18, border: "1px solid #333", borderRadius: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between" }}><b>{progress}%</b><span>{checked} / 299</span></div>
      <div style={{ height: 7, background: "#333", borderRadius: 20, marginTop: 12, overflow: "hidden" }}><div style={{ width: progress + "%", height: "100%", background: "#c9a65c", transition: "width .3s" }} /></div>
      <p style={{ color: "#aaa", marginBottom: 0 }}>{current}</p>
      <div style={{ display: "flex", gap: 24, marginTop: 14 }}><span>اجتاز: {accepted}</span><span>لم يجتز: {Math.max(0, checked - accepted)}</span></div>
    </section>}
    {error && <p style={{ color: "#ff8d8d", marginTop: 18 }}>{error}</p>}
    {done && <h2 style={{ marginTop: 24 }}>اكتمل الاختبار: {summary.passed} مصدرًا اجتاز و{summary.failed} لم يجتز.</h2>}
    {rows.length > 0 && <section style={{ marginTop: 22 }}>
      <h2 style={{ fontSize: 19 }}>النتائج التفصيلية</h2>
      <div style={{ display: "grid", gap: 8 }}>
        {rows.map(row => <article key={row.id} style={{ padding: 13, border: "1px solid #333", borderRadius: 9, background: "#151515" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}><b>{row.name}</b><span style={{ color: row.accepted ? "#83d6a1" : "#e2a0a0" }}>{row.accepted ? "اجتاز" : "لم يجتز"}</span></div>
          <small style={{ color: "#aaa" }}>{row.id} · {row.uniqueArticles} خبرًا فريدًا · جودة التحقق {row.qualityPercent}% · أفضل طريقة: {row.bestMethod}</small>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>{row.methods.map(m => <span key={m.method} style={{ fontSize: 11, color: m.ok ? "#83d6a1" : "#aaa" }}>{m.method}: {m.count}</span>)}</div>
        </article>)}
      </div>
    </section>}
    <p style={{ color: "#888", fontSize: 12, lineHeight: 1.7, marginTop: 24 }}>شرط الاجتياز: استخراج عينتين إخباريتين على الأقل من إحدى الطرق، والتحقق من فتح العينتين على نطاق الناشر نفسه، مع سلامة 100% من عينات التحقق. الطرق الخمس تُختبر جميعها؛ لا يُشترط أن يوفر الناشر كل نوع من الواجهات.</p>
  </main>;
}
