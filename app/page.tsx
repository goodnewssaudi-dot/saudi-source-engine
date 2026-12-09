"use client";
import {useCallback,useEffect,useMemo,useState} from "react";
import DigitalGlobe from "./DigitalGlobe";
import CityClock from "./CityClock";
type Source={id:string;name:string;website:string;domain:string;status:string;connector:string};
type Result={id:string;name:string;website:string;status:string;connector:string|null;feed:{url:string;format:string;items:{title:string;url:string;publishedAt:string|null}[]}|null;checkedAt:string;note:string};
export default function Home(){
 const [ready,setReady]=useState({window:false,fonts:false,sources:false,globe:false,clocks:[] as string[]});const loading=!(ready.window&&ready.fonts&&ready.sources&&ready.globe&&ready.clocks.length===2);const [sources,setSources]=useState<Source[]>([]);const [results,setResults]=useState<Record<string,Result>>({});const [busy,setBusy]=useState(false);const [progress,setProgress]=useState(0);const [message,setMessage]=useState("");
 useEffect(()=>{
  let active=true;
  try{const saved=localStorage.getItem("sse-results");if(saved)setResults(JSON.parse(saved))}catch{}
  const markWindowReady=()=>{if(active)setReady(old=>({...old,window:true}))};
  if(document.readyState==="complete")markWindowReady();
  else window.addEventListener("load",markWindowReady,{once:true});
  Promise.resolve(document.fonts?.ready).then(()=>{if(active)setReady(old=>({...old,fonts:true}))});
  fetch("/api/sources").then(r=>{if(!r.ok)throw new Error("sources");return r.json()}).then(d=>{if(active)setSources(d.sources||[])}).catch(()=>{if(active)setMessage("تعذر تحميل قائمة المصادر")}).finally(()=>{if(active)setReady(old=>({...old,sources:true}))});
  return ()=>{active=false;window.removeEventListener("load",markWindowReady)};
 },[]);
 const markGlobeReady=useCallback(()=>setReady(old=>({...old,globe:true})),[]);
 const markClockReady=useCallback((zone:string)=>setReady(old=>old.clocks.includes(zone)?old:{...old,clocks:[...old.clocks,zone]}),[]);
 const verified=Object.values(results).filter(x=>x.status==="verified").length;
 const headlines=useMemo(()=>Object.values(results).flatMap(source=>(source.feed?.items||[]).map(item=>({...item,sourceName:source.name}))).sort((a,b)=>{const da=a.publishedAt?Date.parse(a.publishedAt):0;const db=b.publishedAt?Date.parse(b.publishedAt):0;return db-da}).slice(0,80),[results]);
 async function scan(){if(busy)return;setBusy(true);setProgress(0);setMessage("جارٍ الفحص");const all=[...sources];for(let i=0;i<all.length;i+=6){try{const r=await fetch("/api/discover",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({ids:all.slice(i,i+6).map(s=>s.id)})});const d=await r.json();if(!r.ok)throw new Error(d.error||"فشل الفحص");setResults(old=>{const next={...old};for(const x of d.results||[])next[x.id]=x;localStorage.setItem("sse-results",JSON.stringify(next));return next})}catch{setMessage("تعثر الفحص");break}setProgress(Math.round(Math.min(i+6,all.length)/all.length*100))}setBusy(false);setMessage("اكتمل الفحص");}
 return <><div className={`entryLoader${loading?"":" is-hidden"}`} aria-hidden={!loading}><div className="entryLoaderContent"><span className="entryLoaderWord">إدراك</span><span className="entryLoaderSpinner" aria-hidden="true"/></div></div><main className={loading?"appShell appShell-loading":"appShell appShell-ready"}><header className="instrumentHeader" dir="ltr"><CityClock timeZone="America/New_York" onReady={markClockReady} /><div className="brand"><DigitalGlobe onReady={markGlobeReady} /></div><CityClock timeZone="Asia/Riyadh" onReady={markClockReady} /></header><section className="toolbar"><button onClick={scan} disabled={busy||!sources.length}>{busy?"جارٍ الفحص…":"فحص المصادر"}</button></section>{(busy||progress>0||message)&&<div className="scanline"><div className="track"><b style={{width:progress+"%"}}/></div><small>{message} {progress?progress+"%":""}</small></div>}<section className="displayPanel"><div className="displayTop"><div><h2>مركز الرصد</h2></div><div className="liveMark"><i/>{headlines.length} خبر</div></div><div className="displayBody">{headlines.length?headlines.map((item,i)=><a className="newsItem" key={item.url+"-"+i} href={item.url} target="_blank" rel="noreferrer"><span className="newsIndex">{String(i+1).padStart(2,"0")}</span><span className="newsContent"><b>{item.title}</b><small>{item.sourceName}{item.publishedAt?" · "+new Date(item.publishedAt).toLocaleString("ar-SA",{dateStyle:"medium",timeStyle:"short"}):""}</small></span><span className="newsArrow">↗</span></a>):<div className="emptyState"><div className="emptyGlyph">إ</div><strong>مساحة الرصد</strong><span>{busy?"يجري التقاط التحديثات من المصادر":"ستظهر الأخبار المستخرجة هنا تلقائيًا بعد فحص المصادر"}</span></div>}</div></section></main></>
}
