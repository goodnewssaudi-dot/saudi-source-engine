import { NextResponse } from "next/server";
import { cloudRequest, cloudJson } from "@/lib/cloud";
import { classifySaudiRelevance } from "@/lib/saudi-relevance";
import { extractSourceFeed } from "@/lib/source-adapters";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

type Source = {
  id: string; name: string; website: string; domain: string;
  status: string; connector: string; metadata?: Record<string, unknown>;
};
type FeedItem = { title: string; description: string; url: string; publishedAt: string | null };
const ALLOWED = new Set(["rss", "json", "sitemap", "html", "category"]);

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const ids = Array.isArray(body.ids)
      ? [...new Set(body.ids.filter((id: unknown) => typeof id === "string" && /^src-\d{3}$/.test(id)))].slice(0, 6)
      : [];
    const runId = typeof body.runId === "string" && /^[0-9a-f-]{36}$/i.test(body.runId) ? body.runId : null;
    if (!ids.length || !runId) return NextResponse.json({ error: "لا يوجد مصدر معتمد أو سجل فحص صالح." }, { status: 400 });

    const query = new URLSearchParams({ select: "id,name,website,domain,status,connector,metadata", id: "in.(" + ids.join(",") + ")" });
    const sourceResponse = await cloudRequest("publisher_sources?" + query.toString());
    const sources = await cloudJson<Source[]>(sourceResponse);
    if (sources.length !== ids.length) return NextResponse.json({ error: "تعذر مطابقة جميع المصادر المطلوبة." }, { status: 404 });
    const rejected = sources.find(source => source.status !== "verified" || !ALLOWED.has(source.connector));
    if (rejected) return NextResponse.json({ error: "المصدر غير معتمد للتشغيل: " + rejected.name }, { status: 403 });

    const results = await Promise.all(sources.map(async source => {
      try {
        const feed = await extractSourceFeed(source);
        const items = (feed.items as FeedItem[]).map(item => ({
          ...item,
          relevance: classifySaudiRelevance(item.title)
        }));
        const enrichedFeed = {
          ...feed,
          classificationMode: "title-keyword-dictionary",
          classificationNote: "التصنيف يعتمد حصريًا على عنوان الخبر ومطابقته لقاموس الكلمات.",
          items
        };
        return {
          id: source.id, name: source.name, website: source.website,
          status: "verified", connector: source.connector, feed: enrichedFeed,
          checkedAt: new Date().toISOString(), note: "تم استخراج الأخبار بالطريقة المجتازة للاختبار وتصنيف العناوين محليًا."
        };
      } catch (error) {
        return {
          id: source.id, name: source.name, website: source.website,
          status: "unresolved", connector: source.connector, feed: null,
          checkedAt: new Date().toISOString(), note: String(error).slice(0, 500)
        };
      }
    }));

    const resultRows = results.map(result => ({
      scan_run_id: runId, source_id: result.id, status: result.status,
      connector: result.connector, feed: result.feed, checked_at: result.checkedAt, note: result.note
    }));
    const stateRows = results.map(result => ({
      source_id: result.id, status: result.status, connector: result.connector,
      feed: result.feed, checked_at: result.checkedAt, note: result.note
    }));
    const [savedResults, savedState] = await Promise.all([
      cloudRequest("source_scan_results?on_conflict=scan_run_id,source_id", {
        method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(resultRows)
      }),
      cloudRequest("source_scan_state?on_conflict=source_id", {
        method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(stateRows)
      })
    ]);
    await Promise.all([cloudJson<unknown>(savedResults), cloudJson<unknown>(savedState)]);
    return NextResponse.json({ checked: results.length, results });
  } catch (error) {
    return NextResponse.json({ error: "تعذر حفظ نتائج الفحص السحابي", detail: String(error).slice(0, 500) }, { status: 503 });
  }
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const expected = process.env.SOURCE_INTEGRATION_TEST_TOKEN || "";
  const supplied = url.searchParams.get("key") || "";
  if (!expected || !supplied || expected.length !== supplied.length) {
    return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  }
  const { timingSafeEqual } = await import("node:crypto");
  if (!timingSafeEqual(Buffer.from(expected), Buffer.from(supplied))) {
    return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  }
  const ids = (url.searchParams.get("ids") || "").split(",").filter(Boolean);
  const runId = url.searchParams.get("runId") || "";
  const internal = new Request(url.origin + url.pathname, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ids, runId })
  });
  return POST(internal);
}
