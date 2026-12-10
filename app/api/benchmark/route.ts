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
export async function POST(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  try {
    const body = await req.json();
    if (body.action === "start") {
      const sources = await readSources();
      if (sources.length !== 299) return NextResponse.json({ error: "عدد المصادر غير مطابق للتوقع", count: sources.length }, { status: 409 });
      const response = await cloudRequest("scan_runs", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          status: "running", requested_count: sources.length, checked_count: 0,
          verified_count: 0, unresolved_count: 0,
          metadata: { kind: "source-benchmark-v1", methods: ["rss_atom", "json_api", "sitemap_xml", "html", "category_archive"], isolated: true }
        })
      });
      const rows = await cloudJson<Array<{ id: string }>>(response);
      if (!rows?.[0]?.id) throw new Error("لم يُنشأ سجل الاختبار");
      return NextResponse.json({ runId: rows[0].id, total: sources.length, sources: sources.map(({ id, name }) => ({ id, name })) });
    }
    if (body.action === "batch") {
      const runId = typeof body.runId === "string" && /^[0-9a-f-]{36}$/i.test(body.runId) ? body.runId : "";
      const ids = Array.isArray(body.ids) ? body.ids.filter((x: unknown) => typeof x === "string" && /^src-\d{3}$/.test(x)).slice(0, 4) : [];
      if (!runId || !ids.length) return NextResponse.json({ error: "دفعة غير صالحة" }, { status: 400 });
      const sources = await readSources(ids);
      if (sources.length !== ids.length) return NextResponse.json({ error: "تعذر مطابقة جميع المصادر" }, { status: 404 });
      const results = await Promise.all(sources.map(source => benchmarkSource(source)));
      const rows = results.map(item => ({
        scan_run_id: runId, source_id: item.id, status: item.accepted ? "verified" : "unresolved",
        connector: "benchmark-v1", feed: item, checked_at: item.checkedAt, note: item.note
      }));
      const saved = await cloudRequest("source_scan_results?on_conflict=scan_run_id,source_id", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify(rows)
      });
      await cloudJson<unknown>(saved);
      return NextResponse.json({
        checked: results.length, accepted: results.filter(x => x.accepted).length,
        rejected: results.filter(x => !x.accepted).length, results
      });
    }
    if (body.action === "finish") {
      const runId = typeof body.runId === "string" && /^[0-9a-f-]{36}$/i.test(body.runId) ? body.runId : "";
      const checked = Number(body.checked) || 0, accepted = Number(body.accepted) || 0;
      if (!runId || checked < 0 || checked > 299 || accepted < 0 || accepted > checked) return NextResponse.json({ error: "ملخص غير صالح" }, { status: 400 });
      const response = await cloudRequest("scan_runs?id=eq." + encodeURIComponent(runId), {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({
          status: checked === 299 ? "completed" : "partial",
          checked_count: checked, verified_count: accepted, unresolved_count: checked - accepted,
          completed_at: new Date().toISOString(),
          metadata: { kind: "source-benchmark-v1", completed: checked === 299 }
        })
      });
      await cloudJson<unknown>(response);
      return NextResponse.json({ ok: true, checked, accepted, rejected: checked - accepted });
    }
    return NextResponse.json({ error: "إجراء غير معروف" }, { status: 400 });
  } catch (error) {
    return NextResponse.json({ error: "تعذر تنفيذ دفعة الاختبار", detail: String(error).slice(0, 400) }, { status: 503 });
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
    action === "finish" ? { action, runId, checked: Number(url.searchParams.get("checked")), accepted: Number(url.searchParams.get("accepted")) } : {};
  const internalRequest = new Request(url.origin + url.pathname, {
    method: "POST",
    headers: { "content-type": "application/json", "x-benchmark-token": key },
    body: JSON.stringify(body)
  });
  return POST(internalRequest);
}
