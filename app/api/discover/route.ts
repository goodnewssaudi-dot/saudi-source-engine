import {NextResponse} from "next/server";
import {cloudRequest,cloudJson} from "@/lib/cloud";

export const runtime="nodejs";
export const maxDuration=60;
export const dynamic="force-dynamic";
type Source={id:string;name:string;website:string;metadata?:{feed_url?:string;feed_format?:string;feed_scope?:string}};
const samePublisher=(host:string,originHost:string)=>{const base=(h:string)=>h.toLowerCase().replace(/^www\./,"");const a=base(host),b=base(originHost);return a===b||a.endsWith("."+b)||b.endsWith("."+a)};
const safe=(url:string,origin:string)=>{try{const u=new URL(url,origin);return u.protocol==="https:"&&samePublisher(u.hostname,new URL(origin).hostname)?u.toString():null}catch{return null}};
async function request(url:string,origin:string){
 let current=safe(url,origin);if(!current)return null;
 for(let hop=0;hop<4;hop++){const res=await fetch(current,{headers:{accept:"application/rss+xml, application/atom+xml, application/feed+json, application/json, text/html;q=0.8","user-agent":"SaudiSourceEngine/0.1 (+publisher feed discovery)"},redirect:"manual",signal:AbortSignal.timeout(7000),cache:"no-store"});if([301,302,303,307,308].includes(res.status)){const loc=res.headers.get("location");if(!loc)return null;const next=safe(new URL(loc,current).toString(),origin);if(!next)return null;current=next;continue;}return res;}return null;
}
const decode=(s:string)=>s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,"$1").replace(/<[^>]*>/g," ").replace(/&amp;/g,"&").replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n))).trim();
const tag=(block:string,names:string[])=>{for(const n of names){const re=new RegExp("<"+n+"(?:\\s[^>]*)?>([\\s\\S]*?)</"+n+"\\s*>","i");const m=block.match(re);if(m)return decode(m[1]);}return "";};
function extract(body:string){
 const json=(()=>{try{const j=JSON.parse(body);return j.version?.includes("jsonfeed")||Array.isArray(j.items)?j:null}catch{return null}})();
 if(json)return (json.items||[]).slice(0,8).map((x:any)=>({title:String(x.title||"").trim(),url:String(x.url||x.external_url||""),publishedAt:x.date_published||x.date_modified||null})).filter((x:any)=>x.title&&x.url.startsWith("https://"));
 const blocks=[...body.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map(m=>m[2]);
 return blocks.slice(0,8).map(block=>{let url=tag(block,["link","guid"]);const atom=block.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*\/?\s*>/i);if(atom)url=atom[1];return {title:tag(block,["title"]),url:url.trim(),publishedAt:tag(block,["pubDate","published","updated","dc:date"])||null};}).filter(x=>x.title&&x.url.startsWith("https://"));
}
async function probe(url:string,origin:string){
 const safeUrl=safe(url,origin);if(!safeUrl)return null;
 try{const res=await request(safeUrl,origin);if(!res)return null;if(!res.ok)return null;const type=res.headers.get("content-type")||"";const body=(await res.text()).slice(0,300000);const xml=/<(?:rss|feed|rdf:RDF)(?:\s|>)/i.test(body);const json=(()=>{try{const j=JSON.parse(body);return j.version?.includes("jsonfeed")||Array.isArray(j.items)}catch{return false}})();if(!xml&&!json)return null;return {url:safeUrl,httpStatus:res.status,contentType:type,format:json?"json":"xml",items:extract(body)};}catch{return null}
}
export async function POST(req:Request){
 try{
  const body=await req.json();
  const ids=Array.isArray(body.ids)?body.ids.slice(0,6).filter((id:any)=>typeof id==="string"&&/^src-\d{3}$/.test(id)):[];
  const runId=typeof body.runId==="string"&&/^[0-9a-f-]{36}$/i.test(body.runId)?body.runId:null;
  if(!ids.length||!runId)return NextResponse.json({error:"Send up to six source ids and a valid scan run id."},{status:400});
  const query=new URLSearchParams({select:"id,name,website,metadata",id:`in.(${ids.join(",")})`});
  const sourceResponse=await cloudRequest(`publisher_sources?${query.toString()}`);
  const sources=await cloudJson<Source[]>(sourceResponse);
  const results=await Promise.all(sources.map(async(source)=>{
   const origin=source.website;let discovered:any=null;
   const configuredFeed=typeof source.metadata?.feed_url==="string"?source.metadata.feed_url:null;
   if(configuredFeed)discovered=await probe(configuredFeed.replace(/^http:/i,"https:"),origin);
   try{if(!discovered){const home=await request(origin,origin);if(home?.ok){const html=(await home.text()).slice(0,300000);const links=[...html.matchAll(/<link\b[^>]*>/gi)].map(m=>m[0]);for(const linkTag of links){if(!/alternate/i.test(linkTag)||!/(rss|atom|json)/i.test(linkTag))continue;const href=linkTag.match(/href\s*=\s*["']([^"']+)["']/i)?.[1];if(!href)continue;discovered=await probe(href,origin);if(discovered)break;}}}}catch{}
   if(!discovered){for(const path of ["/feed","/feed/","/rss","/rss.xml","/feed.xml","/atom.xml","/index.xml"]){discovered=await probe(new URL(path,origin).toString(),origin);if(discovered)break;}}
   return {id:source.id,name:source.name,website:source.website,status:discovered?"verified":"unresolved",connector:discovered?.format||null,feed:discovered,checkedAt:new Date().toISOString(),note:discovered?"Publisher feed responded and entries were parsed.":"No public RSS/Atom/JSON feed discovered in this pass."};
  }));
  const resultRows=results.map(result=>({scan_run_id:runId,source_id:result.id,status:result.status,connector:result.connector,feed:result.feed,checked_at:result.checkedAt,note:result.note}));
  const stateRows=results.map(result=>({source_id:result.id,status:result.status,connector:result.connector,feed:result.feed,checked_at:result.checkedAt,note:result.note}));
  const [savedResults,savedState]=await Promise.all([
   cloudRequest("source_scan_results?on_conflict=scan_run_id,source_id",{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify(resultRows)}),
   cloudRequest("source_scan_state?on_conflict=source_id",{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify(stateRows)})
  ]);
  await Promise.all([cloudJson<unknown>(savedResults),cloudJson<unknown>(savedState)]);
  return NextResponse.json({checked:results.length,results});
 }catch(error){return NextResponse.json({error:"تعذر حفظ نتائج الفحص سحابيًا",detail:String(error)},{status:503});}
}
