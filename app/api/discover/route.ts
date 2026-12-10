import {NextResponse} from "next/server";
import {timingSafeEqual} from "node:crypto";
import {cloudRequest,cloudJson} from "@/lib/cloud";
import {classifySaudiRelevance} from "@/lib/saudi-relevance";

export const runtime="nodejs";
export const maxDuration=60;
export const dynamic="force-dynamic";

type Source={id:string;name:string;website:string;metadata?:{feed_url?:string;feed_format?:string;feed_scope?:string;extract_method?:string;extract_endpoint?:string;extract_format?:string}};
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
 if(json)return (json.items||[]).slice(0,500).map((x:any)=>({
  title:String(x.title||"").trim(),description:String(x.summary||x.content_text||x.content_html||"").replace(/<[^>]*>/g," ").slice(0,5000),url:normalizeArticleUrl(String(x.url||x.external_url||""),feedUrl),
  publishedAt:x.date_published||x.date_modified||null
 })).filter((x:FeedItem)=>x.title&&x.url);
 const blocks=[...body.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<[\/](?:item|entry)\s*>/gi)].map(m=>m[2]);
 return blocks.slice(0,500).map(block=>{
  let url=tag(block,["link","guid"]);
  const atom=block.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*\/?\s*>/i);
  if(atom)url=atom[1];
  return {title:tag(block,["title"]),description:tag(block,["description","summary","content:encoded","content"]).slice(0,5000),url:normalizeArticleUrl(url,feedUrl),publishedAt:tag(block,["pubDate","published","updated","dc:date"])||null};
 }).filter(x=>x.title&&x.url);
}

function htmlAttr(tag:string,name:string){
 const m=tag.match(new RegExp("\\b"+name+"\\s*=\\s*(['\"])(.*?)\\1","i"));
 return m?.[2]||"";
}
function htmlTitle(html:string){
 const metas=[...html.matchAll(/<meta\b[^>]*>/gi)].map(m=>m[0]);
 for(const meta of metas){
  const key=(htmlAttr(meta,"property")||htmlAttr(meta,"name")).toLowerCase();
  if(["og:title","twitter:title","headline"].includes(key)){
   const value=decode(htmlAttr(meta,"content"));
   if(value.length>5)return value.slice(0,300);
  }
 }
 const h1=html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
 if(h1&&decode(h1[1]).length>5)return decode(h1[1]).slice(0,300);
 const title=html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
 return title?decode(title[1]).slice(0,300):"";
}
function htmlPublished(html:string){
 const metas=[...html.matchAll(/<meta\b[^>]*>/gi)].map(m=>m[0]);
 for(const meta of metas){
  const key=(htmlAttr(meta,"property")||htmlAttr(meta,"name")||htmlAttr(meta,"itemprop")).toLowerCase();
  const value=htmlAttr(meta,"content");
  if(/published_time|datepublished|pubdate/.test(key)&&value&&!Number.isNaN(Date.parse(value)))return new Date(value).toISOString();
 }
 const time=html.match(/<time\b[^>]*datetime=["']([^"']+)["']/i);
 return time&&!Number.isNaN(Date.parse(time[1]))?new Date(time[1]).toISOString():null;
}
function isArticleUrl(url:string){
 try{
  const path=new URL(url).pathname.toLowerCase();
  if(path.split("/").filter(Boolean).length<2||/\.(jpg|jpeg|png|gif|webp|pdf|xml|css|js)$/i.test(path))return false;
  if(/\/(category|categories|tag|tags|author|authors|topic|topics|collection|collections|archive|archives|subscribe|subscription|search|about|contact|privacy|terms)(\/|$)/i.test(path))return false;
  return true;
 }catch{return false;}
}
function articleSignal(html:string){
 const metas=[...html.matchAll(/<meta\b[^>]*>/gi)].map(m=>m[0]);
 const metaArticle=metas.some(meta=>{
  const key=(htmlAttr(meta,"property")||htmlAttr(meta,"name")||htmlAttr(meta,"itemprop")).toLowerCase();
  const value=htmlAttr(meta,"content").toLowerCase();
  return (key==="og:type"&&/article|news/.test(value))||key==="article:published_time"||key==="datepublished";
 });
 const jsonLd=[...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)]
  .some(m=>/"@type"\s*:\s*"(?:NewsArticle|Article|ReportageNewsArticle|AnalysisNewsArticle|OpinionNewsArticle)"/i.test(m[1])&&/"datePublished"\s*:/i.test(m[1]));
 const articleTime=/<article\b/i.test(html)&&/<time\b[^>]*datetime=/i.test(html);
 return metaArticle||jsonLd||articleTime;
}
function articleLinks(html:string,origin:string):FeedItem[]{
 const out:FeedItem[]=[];
 for(const m of html.matchAll(/<a\b[^>]*href\s*=\s*(['"])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi)){
  const url=safe(m[2],origin),title=decode(m[3]).slice(0,300);
  if(url&&title.length>=12&&isArticleUrl(url))out.push({title,description:"",url,publishedAt:null});
 }
 const seen=new Set<string>();
 return out.filter(x=>!seen.has(x.url)&&Boolean(seen.add(x.url)));
}
async function getSourcePage(url:string,origin:string){
 const target=safe(url,origin);
 if(!target)throw new Error("رابط الاستخراج خارج نطاق الناشر");
 const response=await fetch(target,{
  headers:{accept:"text/html,application/xhtml+xml,application/rss+xml,application/atom+xml,application/json,application/xml,text/xml;q=0.9,*/*;q=0.7", "user-agent":"Mozilla/5.0 (compatible; SaudiSourceEngine/1.0)"},
  redirect:"follow",cache:"no-store",signal:AbortSignal.timeout(12000)
 });
 if(!samePublisher(new URL(response.url||target).hostname,new URL(origin).hostname))throw new Error("تحويل إلى نطاق خارجي");
 const text=await response.text();
 if(!response.ok)throw new Error("HTTP "+response.status+" عند قراءة "+target);
 return {url:response.url||target,text:text.slice(0,2000000),contentType:response.headers.get("content-type")||""};
}
async function verifyExtracted(items:FeedItem[],origin:string){
 const candidates=items.filter(x=>x.title&&x.url&&safe(x.url,origin)&&isArticleUrl(x.url)).slice(0,8);
 const pages=await Promise.all(candidates.slice(0,5).map(async item=>{
  try{return {item,page:await getSourcePage(item.url,origin)}}catch{return null}
 }));
 const verified:FeedItem[]=pages.filter((x):x is NonNullable<typeof x>=>Boolean(x)).filter(x=>/html|xhtml/i.test(x.page.contentType)&&articleSignal(x.page.text)).map(x=>{
  const title=htmlTitle(x.page.text);
  return title?{...x.item,title,publishedAt:x.item.publishedAt||htmlPublished(x.page.text)}:null;
 }).filter((x):x is FeedItem=>Boolean(x)).slice(0,8);
 if(verified.length<2)throw new Error("لم يجتز رابطان لمقالين التحقق الحي من صفحات الناشر");
 return verified;
}
async function readConfiguredSource(source:Source){
 const origin=source.website;
 const method=String(source.metadata?.extract_method||"");
 const endpoint=String(source.metadata?.extract_endpoint||source.metadata?.feed_url||"").replace(/&amp;/g,"&");
 if(!endpoint)throw new Error("لم يُحدد مسار استخراج لهذا المصدر");
 if(method==="RSS / Atom"||method==="RSS"){
  const candidates=source.id==="src-156"?[endpoint,"https://www.asharqbusiness.com/rss.xml"]:[endpoint];
  let parsed:FeedItem[]=[];
  let actualUrl="";
  let lastError="";
  for(const candidate of [...new Set(candidates)]){
   try{
    const page=await getSourcePage(candidate,origin);
    const isXml=/<(?:rss|feed|rdf:RDF)(?:\s|>)/i.test(page.text);
    const isJson=(()=>{try{const j=JSON.parse(page.text);return j.version?.includes("jsonfeed")||Array.isArray(j.items)}catch{return false}})();
    if(!isXml&&!isJson)throw new Error("الاستجابة ليست RSS/Atom/JSON Feed");
    const items=parseFeed(page.text,page.url).filter(x=>safe(x.url,origin));
    if(items.length>=2){parsed=items;actualUrl=page.url;break;}
   }catch(error){lastError=String(error);}
  }
  if(!parsed.length)throw new Error(lastError||"تعذر قراءة RSS/Atom");
  const items=await verifyExtracted(parsed,origin);
  return {url:actualUrl,httpStatus:200,contentType:"feed",format:"xml",responseChars:0,responseTruncated:false,items};
 }
 if(method==="JSON / API"){
  const page=await getSourcePage(endpoint,origin);
  let data:any;
  try{data=JSON.parse(page.text)}catch{throw new Error("استجابة JSON غير صالحة")}
  let items:FeedItem[]=[];
  if(Array.isArray(data.items))items=parseFeed(page.text,page.url);
  else if(Array.isArray(data)){
   items=data.map((x:any)=>({title:decode(String(typeof x.title==="string"?x.title:x.title?.rendered||"")),description:"",url:safe(String(x.link||x.url||""),origin)||"",publishedAt:x.date||x.date_gmt||null})).filter((x:FeedItem)=>x.title&&x.url);
  }else if(Array.isArray(data.data)){
   items=data.data.map((x:any)=>({title:decode(String(x.attributes?.title||x.title||"")),description:"",url:safe(String(x.attributes?.path?.alias||x.attributes?.url||x.url||""),origin)||"",publishedAt:x.attributes?.created||null})).filter((x:FeedItem)=>x.title&&x.url);
  }
  if(items.length<2)throw new Error("واجهة JSON لم تُرجع خبرين");
  return {url:page.url,httpStatus:200,contentType:page.contentType,format:"json",responseChars:page.text.length,responseTruncated:false,items:await verifyExtracted(items,origin)};
 }
 if(method==="Sitemap XML"){
  const first=await getSourcePage(endpoint,origin);
  const readEntries=(xml:string)=>[...xml.matchAll(/<url\\b[^>]*>([\\s\\S]*?)<\\/url>/gi)].map(m=>{
   const loc=m[1].match(/<loc>\\s*([\\s\\S]*?)\\s*<\\/loc>/i)?.[1]||"";
   const modified=m[1].match(/<(?:lastmod|news:publication_date)>\\s*([\\s\\S]*?)\\s*<\\/(?:lastmod|news:publication_date)>/i)?.[1]||"";
   return {url:safe(decode(loc),origin),modified:Date.parse(decode(modified))||0};
  }).filter((x):x is {url:string;modified:number}=>Boolean(x.url));
  let entries=readEntries(first.text);
  if(/<sitemapindex/i.test(first.text)){
   const nestedUrls=[...first.text.matchAll(/<loc>\\s*([\\s\\S]*?)\\s*<\\/loc>/gi)].map(m=>safe(decode(m[1]),origin)).filter((x):x is string=>Boolean(x));
   const nested=await Promise.all(nestedUrls.slice(0,8).map(async url=>{try{return readEntries((await getSourcePage(url,origin)).text)}catch{return [];}}));
   entries=nested.flat();
  }
  const urls=[...new Map(entries.filter(x=>isArticleUrl(x.url)).map(x=>[x.url,x])).values()]
   .sort((a,b)=>b.modified-a.modified||b.url.localeCompare(a.url)).slice(0,12).map(x=>x.url);
  const pages=await Promise.all(urls.slice(0,8).map(async url=>{try{return await getSourcePage(url,origin)}catch{return null}}));
  const items=pages.filter((x):x is NonNullable<typeof x>=>Boolean(x)).filter(x=>articleSignal(x.text)).map(x=>({title:htmlTitle(x.text),description:"",url:x.url,publishedAt:htmlPublished(x.text)})).filter(x=>x.title)
   .sort((a,b)=>Date.parse(b.publishedAt||"")-Date.parse(a.publishedAt||""));
  if(items.length<2)throw new Error("خريطة الموقع لم تُنتج رابطين لمقالين صالحين");
  return {url:first.url,httpStatus:200,contentType:first.contentType,format:"xml",responseChars:first.text.length,responseTruncated:false,items:items.slice(0,8)};
 }
 if(method==="HTML parsing"||method==="Category / Archive"){
  const page=await getSourcePage(endpoint,origin);
  let items:FeedItem[]=[];
  if(articleSignal(page.text)&&htmlTitle(page.text)){
   items.push({title:htmlTitle(page.text),description:"",url:page.url,publishedAt:htmlPublished(page.text)});
  }
  items.push(...articleLinks(page.text,origin));
  if(method==="Category / Archive"&&items.length<2){
   const home=await getSourcePage(source.website,origin);
   items.push(...articleLinks(home.text,origin));
  }
  const unique=items.filter((x,i,a)=>a.findIndex(y=>y.url===x.url)===i);
  const verified=await verifyExtracted(unique,origin);
  return {url:page.url,httpStatus:200,contentType:page.contentType,format:method==="HTML parsing"?"html":"category",responseChars:page.text.length,responseTruncated:false,items:verified};
 }
 throw new Error("طريقة الاستخراج غير مدعومة: "+method);
}

// Every source is activated only after its own benchmark result is stored in publisher_sources metadata.
const COMMANDS:Record<string,(source:Source)=>Promise<any>>={};
const readCommand=(source:Source)=>readConfiguredSource(source);

export async function POST(req:Request){
 try{
  const body=await req.json();
  const ids=Array.isArray(body.ids)?body.ids.slice(0,6).filter((id:any)=>typeof id==="string"&&/^src-\d{3}$/.test(id)):[];
  const runId=typeof body.runId==="string"&&/^[0-9a-f-]{36}$/i.test(body.runId)?body.runId:null;
  if(!ids.length||!runId)return NextResponse.json({error:"لا يوجد أمر فحص معرّف لهذا المصدر."},{status:400});
  const query=new URLSearchParams({select:"id,name,website,metadata",id:"in.("+ids.join(",")+")"});
  const sourceResponse=await cloudRequest("publisher_sources?"+query.toString());
  const sources=await cloudJson<Source[]>(sourceResponse);
  const results=await Promise.all(sources.map(async(source)=>{
   try{
    const feed=await readCommand(source);
    const enrichedFeed={...feed,classificationMode:"title-keyword-dictionary",classificationNote:"التصنيف يعتمد حصريًا على عنوان الخبر ومطابقته لقاموس الكلمات.",items:feed.items.map((item:any)=>({...item,relevance:classifySaudiRelevance(item.title)}))};
    return {id:source.id,name:source.name,website:source.website,status:"verified",connector:feed.format,feed:enrichedFeed,checkedAt:new Date().toISOString(),note:"تم جلب الأخبار وتصنيفها محليًا."};
   }catch(error){
    return {id:source.id,name:source.name,website:source.website,status:"unresolved",connector:null,feed:null,checkedAt:new Date().toISOString(),note:String(error)};
   }
  }));
  const resultRows=results.map(result=>({scan_run_id:runId,source_id:result.id,status:result.status,connector:result.connector,feed:result.feed,checked_at:result.checkedAt,note:result.note}));
  const stateRows=results.map(result=>({source_id:result.id,status:result.status,connector:result.connector,feed:result.feed,checked_at:result.checkedAt,note:result.note}));
  const [savedResults,savedState]=await Promise.all([
   cloudRequest("source_scan_results?on_conflict=scan_run_id,source_id",{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify(resultRows)}),
   cloudRequest("source_scan_state?on_conflict=source_id",{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify(stateRows)})
  ]);
  await Promise.all([cloudJson<unknown>(savedResults),cloudJson<unknown>(savedState)]);
  return NextResponse.json({checked:results.length,results});
 }catch(error){
  return NextResponse.json({error:"تعذر حفظ نتائج الفحص السحابي",detail:String(error)},{status:503});
 }
}

export async function GET(req:Request){
 const url=new URL(req.url);
 const expected=process.env.SOURCE_BENCHMARK_TOKEN_ROTATED||"";
 const supplied=url.searchParams.get("key")||"";
 if(!expected||!supplied||expected.length!==supplied.length||!timingSafeEqual(Buffer.from(expected),Buffer.from(supplied))){
  return NextResponse.json({error:"غير مصرح"},{status:401});
 }
 const ids=(url.searchParams.get("ids")||"").split(",").filter(x=>/^src-\d{3}$/.test(x)).slice(0,6);
 const runId=url.searchParams.get("runId")||"";
 if(!ids.length||!/^[0-9a-f-]{36}$/i.test(runId))return NextResponse.json({error:"طلب اختبار غير صالح"},{status:400});
 return POST(new Request(url.origin+url.pathname,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({ids,runId})}));
}
