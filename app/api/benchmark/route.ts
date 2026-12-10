import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { cloudRequest, cloudJson } from "@/lib/cloud";
import { benchmarkSource } from "@/lib/source-benchmark";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

type Source = { id: string; name: string; website: string; domain: string; metadata?: Record<string, unknown> };
function authorized(req: Request) {
  const expected = process.env.SOURCE_BENCHMARK_TOKEN_ROTATED || "";
  const supplied = req.headers.get("x-benchmark-token") || "";
  if (!expected || !supplied || expected.length !== supplied.length) return false;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(supplied));
}
async function readSources(ids?: string[]) {
  const params = new URLSearchParams({ select: "id,name,website,domain,metadata", order: "id.asc" });
  if (ids?.length) params.set("id", "in.(" + ids.join(",") + ")");
  const response = await cloudRequest("publisher_sources?" + params.toString());
  return cloudJson<Source[]>(response);
}
async function persistResult(runId: string, item: any) {
  const row = {
    scan_run_id: runId, source_id: item.id,
    status: item.accepted ? "verified" : "unresolved",
    connector: "benchmark-v2-persist-each", feed: item,
    checked_at: item.checkedAt, note: item.note
  };
  const archive = await cloudRequest("source_benchmark_evidence?on_conflict=scan_run_id,source_id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(row)
  });
  await cloudJson<unknown>(archive);
  const saved = await cloudRequest("source_scan_results?on_conflict=scan_run_id,source_id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(row)
  });
  await cloudJson<unknown>(saved);
}
export async function POST(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  try {
    const body = await req.json();
    if (body.action === "start") {
      const sources = await readSources();
      if (sources.length !== 299) return NextResponse.json({ error: "عدد المصادر غير مطابق للتوقع", count: sources.length }, { status: 409 });
      const response = await cloudRequest("scan_runs", {
        method: "POST", headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          status: "running", requested_count: sources.length, checked_count: 0,
          verified_count: 0, unresolved_count: 0,
          metadata: { kind: "source-benchmark-v2", methods: ["rss_atom", "json_api", "sitemap_xml", "html", "category_archive"], isolated: true, persistence: "one-source-per-request" }
        })
      });
      const rows = await cloudJson<Array<{ id: string }>>(response);
      if (!rows?.[0]?.id) throw new Error("لم يُنشأ سجل الاختبار");
      return NextResponse.json({ runId: rows[0].id, total: sources.length, sources: sources.map(({ id, name }) => ({ id, name })) });
    }
    if (body.action === "batch") {
      const runId = typeof body.runId === "string" && /^[0-9a-f-]{36}$/i.test(body.runId) ? body.runId : "";
      const ids = Array.isArray(body.ids) ? body.ids.filter((x: unknown) => typeof x === "string" && /^src-\d{3}$/.test(x)).slice(0, 1) : [];
      if (!runId || ids.length !== 1) return NextResponse.json({ error: "أرسل مصدرًا واحدًا في كل طلب لضمان حفظ الدليل", }, { status: 400 });
      const sources = await readSources(ids);
      if (sources.length !== 1) return NextResponse.json({ error: "تعذر مطابقة المصدر" }, { status: 404 });
      let item: any;
      try {
        item = await benchmarkSource(sources[0]);
      } catch (error) {
        item = {
          id: sources[0].id, name: sources[0].name, website: sources[0].website,
          status: "unresolved", accepted: false, methods: [],
          bestMethod: null, uniqueArticles: 0,
          verification: { passed: false, checked: 0, valid: 0, errors: [String(error).slice(0, 300)] },
          qualityPercent: 0, checkedAt: new Date().toISOString(),
          note: "تعذر إكمال الفحص؛ حُفظت نتيجة الفشل بدل إسقاط المصدر."
        };
      }
      await persistResult(runId, item);
      const check = await cloudRequest("source_benchmark_evidence?select=source_id,status&scan_run_id=eq." + encodeURIComponent(runId));
      const savedRows = await cloudJson<Array<{source_id:string;status:string}>>(check);
      return NextResponse.json({
        checked: 1, accepted: item.accepted ? 1 : 0,
        rejected: item.accepted ? 0 : 1, saved: true,
        persistedCount: savedRows.length, result: item
      });
    }
    if (body.action === "finish") {
      const runId = typeof body.runId === "string" && /^[0-9a-f-]{36}$/i.test(body.runId) ? body.runId : "";
      if (!runId) return NextResponse.json({ error: "معرف الاختبار غير صالح" }, { status: 400 });
      const response = await cloudRequest("source_scan_results?select=source_id,status&scan_run_id=eq." + encodeURIComponent(runId));
      const rows = await cloudJson<Array<{source_id:string;status:string}>>(response);
      const unique = new Map(rows.map(row => [row.source_id, row.status]));
      const checked = unique.size;
      const accepted = [...unique.values()].filter(status => status === "verified").length;
      const complete = checked === 299;
      const saved = await cloudRequest("scan_runs?id=eq." + encodeURIComponent(runId), {
        method: "PATCH", headers: { Prefer: "return=minimal" },
        body: JSON.stringify({
          status: complete ? "completed" : "partial",
          checked_count: checked, verified_count: accepted, unresolved_count: checked - accepted,
          completed_at: complete ? new Date().toISOString() : null,
          metadata: { kind: "source-benchmark-v3", completed: complete, evidenceRows: checked, persistedBeforeFinish: true, archiveTable: "source_benchmark_evidence" }
        })
      });
      await cloudJson<unknown>(saved);
      return NextResponse.json({ ok: true, complete, checked, accepted, rejected: checked - accepted, missing: 299 - checked });
    }
    return NextResponse.json({ error: "إجراء غير معروف" }, { status: 400 });
  } catch (error) {
    return NextResponse.json({ error: "تعذر تنفيذ الاختبار", detail: String(error).slice(0, 400) }, { status: 503 });
  }
}
export async function GET(req: Request) {
  const url = new URL(req.url);
  const key = url.searchParams.get("key") || "";
  const action = url.searchParams.get("action") || "";
  const runId = url.searchParams.get("runId") || "";
  const ids = (url.searchParams.get("ids") || "").split(",").filter(Boolean);
  const body = action === "start" ? { action } :
    action === "batch" ? { action, runId, ids } :
    action === "finish" ? { action, runId } : {};
  const internalRequest = new Request(url.origin + url.pathname, {
    method: "POST",
    headers: { "content-type": "application/json", "x-benchmark-token": key },
    body: JSON.stringify(body)
  });
  return POST(internalRequest);
}
