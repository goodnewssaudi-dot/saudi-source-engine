import {NextResponse} from "next/server";
import {cloudRequest,cloudJson} from "@/lib/cloud";
import {classifySaudiRelevance} from "@/lib/saudi-relevance";
import {extractConfiguredSource} from "@/lib/source-benchmark";

export const runtime="nodejs";
export const maxDuration=60;
export const dynamic="force-dynamic";

type Source={id:string;name:string;website:string;domain:string;metadata?:Record<string,unknown>&{feed_url?:string;feed_format?:string;feed_scope?:string;extract_method?:string;extract_endpoint?:string;benchmark_run_id?:string;production_enabled?:boolean}};
type FeedItem={title:string;description:string;url:string;publishedAt:string|null};

const samePublisher=(host:string,originHost:string)=>{
 const base=(h:string)=>h.toLowerCase().replace(/^www\./,"");
 const a=base(host),b=base(originHost);
 return a===b||a.endsWith("."+b)||b.endsWith("."+a);
};
const safe=(url:string,origin:string)=>{
 try{
  const u=new URL(url,origin);
  return u.protocol==="https:"&&samePublisher(u.hostname,new URL(origin).hostname)?u.toString():null;
 }catch{return null;}
};
const decode=(s:string)=>s
 .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,"$1")
 .replace(/<[^>]*>/g," ")
 .replace(/&amp;/g,"&").replace(/&quot;/g,'"').replace(/&#39;/g,"'")
 .replace(/&lt;/g,"<").replace(/&gt;/g,">")
 .replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n))).trim();
const tag=(block:string,names:string[])=>{
 for(const n of names){
  const re=new RegExp("<"+n+"(?:\\s[^>]*)?>([\\s\\S]*?)</"+n+"\\s*>","i");
  const m=block.match(re);if(m)return decode(m[1]);
 }
 return "";
};
function normalizeArticleUrl(raw:string,feedUrl:string):string{
 try{
  const value=raw.trim();if(!value)return "";
  const url=new URL(value,feedUrl);
  if(url.protocol!=="http:"&&url.protocol!=="https:")return "";
  if(url.protocol==="http:")url.protocol="https:";
  return url.toString();
 }catch{return "";}
}
function parseFeed(body:string,feedUrl:string):FeedItem[]{
 const json=(()=>{try{const j=JSON.parse(body);return j.version?.includes("jsonfeed")||Array.isArray(j.items)?j:null}catch{return null}})();
 if(json)return (json.items||[]).map((x:any)=>({
  title:String(x.title||"").trim(),description:String(x.summary||x.content_text||x.content_html||"").replace(/<[^>]*>/g," "),url:normalizeArticleUrl(String(x.url||x.external_url||""),feedUrl),
  publishedAt:x.date_published||x.date_modified||null
 })).filter((x:FeedItem)=>x.title&&x.url);
 const blocks=[...body.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<[\/](?:item|entry)\s*>/gi)].map(m=>m[2]);
 return blocks.map(block=>{
  let url=tag(block,["link","guid"]);
  const atom=block.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*\/?\s*>/i);
  if(atom)url=atom[1];
  return {title:tag(block,["title"]),description:tag(block,["description","summary","content:encoded","content"]),url:normalizeArticleUrl(url,feedUrl),publishedAt:tag(block,["pubDate","published","updated","dc:date"])||null};
 }).filter(x=>x.title&&x.url);
}

async function readConfiguredRss(source:Source){
 const origin=source.website;
 const configuredFeed=source.metadata?.feed_url;
 if(!configuredFeed)throw new Error("لم يُحدد رابط RSS لهذا المصدر");
 const feedUrl=safe(configuredFeed.replace(/^http:/i,"https:"),origin);
 if(!feedUrl)throw new Error("رابط RSS غير صالح أو خارج نطاق الناشر");
 const candidates=source.id==="src-156"?[feedUrl,"https://www.asharqbusiness.com/rss.xml"]:[feedUrl];
 let response:Response|null=null;
 let lastStatus=0;
 for(const candidate of [...new Set(candidates)]){
  const candidateUrl=safe(candidate,origin);
  if(!candidateUrl)continue;
  const current=await fetch(candidateUrl,{
   headers:source.id==="src-156"
    ?{accept:"application/rss+xml, application/atom+xml, application/feed+json, application/json, text/xml;q=0.9, */*;q=0.8","user-agent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36","accept-language":"ar,en-US;q=0.9,en;q=0.8","referer":"https://asharqbusiness.com/"}
    :{accept:"application/rss+xml, application/atom+xml, application/feed+json, application/json","user-agent":"SaudiSourceEngine/0.1"},
   redirect:"follow",signal:AbortSignal.timeout(10000),cache:"no-store"
  });
  if(current.ok){response=current;break;}
  lastStatus=current.status;
 }
 if(!response)throw new Error("RSS HTTP "+(lastStatus||"unavailable")+" after feed endpoint retries");
 const seen=new Set<string>();
 const items:FeedItem[]=[];
 let current:Response|null=response;
 let firstStatus=response.status;
 let firstContentType=response.headers.get("content-type")||"";
 let firstUrl=response.url||feedUrl;
 let responseChars=0;
 while(current){
  const currentUrl=current.url||feedUrl;
  if(seen.has(currentUrl))break;
  seen.add(currentUrl);
  const body=await current.text();
  responseChars+=body.length;
  const isXml=/<(?:rss|feed|rdf:RDF)(?:\\s|>)/i.test(body);
  const json=(()=>{try{const j=JSON.parse(body);return j.version?.includes("jsonfeed")||Array.isArray(j.items)}catch{return false}})();
  if(!isXml&&!json)break;
  items.push(...parseFeed(body,currentUrl));
  const linkHeader=current.headers.get("link")||"";
  const headerNext=linkHeader.match(/<([^>]+)>;\\s*rel=(?:next|"next")/i)?.[1];
  const bodyNext=body.match(/<(?:atom:)?link\\b[^>]*rel=["']next["'][^>]*href=["']([^"']+)["'][^>]*>/i)?.[1]
    || body.match(/<(?:atom:)?link\\b[^>]*href=["']([^"']+)["'][^>]*rel=["']next["'][^>]*>/i)?.[1];
  const next=safe(headerNext||bodyNext||"",currentUrl);
  if(!next||seen.has(next))break;
  current=await fetch(next,{
   headers:source.id==="src-156"
    ?{accept:"application/rss+xml, application/atom+xml, application/feed+json, application/json, text/xml;q=0.9, */*;q=0.8","user-agent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36","accept-language":"ar,en-US;q=0.9,en;q=0.8","referer":"https://asharqbusiness.com/"}
    :{accept:"application/rss+xml, application/atom+xml, application/feed+json, application/json","user-agent":"SaudiSourceEngine/0.1"},
   redirect:"follow",signal:AbortSignal.timeout(10000),cache:"no-store"
  });
  if(!current.ok)break;
 }
 const unique=new Map<string,FeedItem>();
 for(const item of items)if(item.url&&!unique.has(item.url))unique.set(item.url,item);
 return {url:firstUrl,httpStatus:firstStatus,contentType:firstContentType,format:firstContentType.toLowerCase().includes("json")?"json":"xml",responseChars,responseTruncated:false,items:[...unique.values()]};
}

const BENCHMARK_ROLLOUT_RUN = "058185ef-6bb7-4feb-abf2-7f4b862529e1";
const canScanSource = (source: Source) =>
 source.id === "src-156" ||
 (source.metadata?.production_enabled === true && source.metadata?.benchmark_run_id === BENCHMARK_ROLLOUT_RUN);

async function createSourceResult(source: Source) {
  try {
    const feed = source.id === "src-156" ? await readConfiguredRss(source) : await extractConfiguredSource(source);
    const enrichedFeed = {
      ...feed,
      classificationMode: "title-keyword-dictionary",
      classificationNote: "التصنيف يعتمد حصريًا على عنوان الخبر ومطابقته لقاموس الكلمات.",
      items: feed.items.map((item: any) => ({ ...item, relevance: classifySaudiRelevance(item.title) }))
    };
    return { id: source.id, name: source.name, website: source.website, status: "verified", connector: feed.format, feed: enrichedFeed, checkedAt: new Date().toISOString(), note: "تم جلب الأخبار وتصنيفها محليًا." };
  } catch (error) {
    return { id: source.id, name: source.name, website: source.website, status: "unresolved", connector: null, feed: null, checkedAt: new Date().toISOString(), note: String(error) };
  }
}
async function persistResults(results: Awaited<ReturnType<typeof createSourceResult>>[], runId: string) {
  const resultRows = results.map(result => ({ scan_run_id: runId, source_id: result.id, status: result.status, connector: result.connector, feed: result.feed, checked_at: result.checkedAt, note: result.note }));
  const stateRows = results.map(result => ({ source_id: result.id, status: result.status, connector: result.connector, feed: result.feed, checked_at: result.checkedAt, note: result.note }));
  const [savedResults, savedState] = await Promise.all([
    cloudRequest("source_scan_results?on_conflict=scan_run_id,source_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(resultRows) }),
    cloudRequest("source_scan_state?on_conflict=source_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(stateRows) })
  ]);
  await Promise.all([cloudJson<unknown>(savedResults), cloudJson<unknown>(savedState)]);
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const ids = Array.isArray(body.ids) ? body.ids.slice(0, 12).filter((id: any) => typeof id === "string" && /^src-\d{3}$/.test(id)) : [];
    const runId = typeof body.runId === "string" && /^[0-9a-f-]{36}$/i.test(body.runId) ? body.runId : null;
    if (!ids.length || !runId) return NextResponse.json({ error: "لا يوجد أمر فحص معرّف لهذا المصدر." }, { status: 400 });

    const query = new URLSearchParams({ select: "id,name,website,domain,metadata", id: "in.(" + ids.join(",") + ")" });
    const sourceResponse = await cloudRequest("publisher_sources?" + query.toString());
    const sources = (await cloudJson<Source[]>(sourceResponse)).filter(canScanSource);
    if (!sources.length) return NextResponse.json({ error: "هذا المصدر ليس ضمن قائمة المصادر المعتمدة للتشغيل." }, { status: 403 });

    if (body.stream === true) {
      const encoder = new TextEncoder();
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          void (async () => {
            const results = await Promise.all(sources.map(async source => {
              const result = await createSourceResult(source);
              controller.enqueue(encoder.encode(JSON.stringify({ type: "source", result }) + "\n"));
              return result;
            }));
            await persistResults(results, runId);
            controller.enqueue(encoder.encode(JSON.stringify({ type: "complete", checked: results.length }) + "\n"));
            controller.close();
          })().catch(error => {
            try {
              controller.enqueue(encoder.encode(JSON.stringify({ type: "error", error: "تعذر حفظ نتائج الفحص السحابي", detail: String(error) }) + "\n"));
              controller.close();
            } catch {}
          });
        }
      });
      return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" } });
    }

    const results = await Promise.all(sources.map(createSourceResult));
    await persistResults(results, runId);
    return NextResponse.json({ checked: results.length, results });
  } catch (error) {
    return NextResponse.json({ error: "تعذر حفظ نتائج الفحص السحابي", detail: String(error) }, { status: 503 });
  }
}
