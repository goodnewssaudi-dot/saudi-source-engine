import {NextResponse} from "next/server";
import registry from "@/data/sources.json";

export const runtime="nodejs";
export const maxDuration=60;

type Source={id:string;name:string;website:string;domain:string};
const safe=(url:string,origin:string)=>{try{const u=new URL(url,origin);return u.protocol==="https:"&&u.hostname===new URL(origin).hostname?u.toString():null}catch{return null}};
const parseFeed=(body:string,kind:string)=>{
 const xml=/<(?:rss|feed|rdf:RDF)(?:\s|>)/i.test(body);
 const json=(()=>{try{const j=JSON.parse(body);return j.version?.includes("jsonfeed")||Array.isArray(j.items)}catch{return false}})();
 return xml?{format:"xml",items:(body.match(/<(?:item|entry)\b/gi)||[]).length}:json?{format:"json",items:(JSON.parse(body).items||[]).length}:null;
};
async function probe(url:string,origin:string){
 const safeUrl=safe(url,origin);if(!safeUrl)return null;
 try{
  const res=await fetch(safeUrl,{headers:{accept:"application/rss+xml, application/atom+xml, application/feed+json, application/json, text/html;q=0.8","user-agent":"SaudiSourceEngine/0.1 (+publisher feed discovery)"},redirect:"manual",signal:AbortSignal.timeout(7000),cache:"no-store"});
  if(!res.ok)return null;
  const type=res.headers.get("content-type")||"";
  const body=(await res.text()).slice(0,120000);
  const parsed=parseFeed(body,type);
  return parsed?{url:safeUrl,httpStatus:res.status,contentType:type,...parsed}:null;
 }catch{return null}
}
export async function POST(req:Request){
 try{
  const body=await req.json();const ids=Array.isArray(body.ids)?body.ids.slice(0,6):[];
  if(!ids.length)return NextResponse.json({error:"Send up to six source ids."},{status:400});
  const sources=(registry.sources as Source[]).filter(s=>ids.includes(s.id));
  const results=[];
  for(const source of sources){
   const origin=source.website;
   let discovered=null;
   try{
    const home=await fetch(origin,{headers:{accept:"text/html,application/xhtml+xml","user-agent":"SaudiSourceEngine/0.1 (+publisher feed discovery)"},redirect:"manual",signal:AbortSignal.timeout(7000),cache:"no-store"});
    if(home.ok){
     const html=(await home.text()).slice(0,300000);
     const links=[...html.matchAll(/<link\b[^>]*>/gi)].map(m=>m[0]);
     for(const tag of links){
      if(!/alternate/i.test(tag)||!/(rss|atom|json)/i.test(tag))continue;
      const href=tag.match(/href\s*=\s*["']([^"']+)["']/i)?.[1];if(!href)continue;
      discovered=await probe(href,origin);if(discovered)break;
     }
    }
   }catch{}
   if(!discovered){
    for(const path of ["/feed","/feed/","/rss","/rss.xml","/feed.xml","/atom.xml","/index.xml"]){
     discovered=await probe(new URL(path,origin).toString(),origin);if(discovered)break;
    }
   }
   results.push({id:source.id,name:source.name,website:source.website,status:discovered?"verified":"unresolved",connector:discovered?.format||null,feed:discovered||null,checkedAt:new Date().toISOString(),note:discovered?"Feed endpoint responded and parsed.":"No public RSS/Atom/JSON feed discovered in this pass."});
  }
  return NextResponse.json({checked:results.length,results});
 }catch(e){return NextResponse.json({error:"Invalid scan request",detail:String(e)},{status:400})}
}
