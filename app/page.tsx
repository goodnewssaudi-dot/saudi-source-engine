"use client";
import {useCallback,useEffect,useMemo,useState} from "react";
import DigitalGlobe from "./DigitalGlobe";
import CityClock from "./CityClock";
type Source={id:string;name:string;website:string;domain:string;status:string;connector:string;verifiedAt:string|null;lastCheckedAt:string|null;lastError:string|null};
type Result={id:string;name:string;website:string;status:string;connector:string|null;feed:{url:string;format:string;items:{title:string;url:string;publishedAt:string|null}[]}|null;checkedAt:string;note:string};
export default function Home(){
 const [ready,setReady]=useState({window:false,fonts:false,sources:false,globe:false,clocks:[] as string[]});
 const loading=!(ready.window&&ready.fonts&&ready.sources&&ready.globe&&ready.clocks.length===2);
 const [sources,setSources]=useState<Source[]>([]);
 const [results,setResults]=useState<Record<string,Result>>({});
 const [busy,setBusy]=useState(false);const [progress,setProgress]=useState(0);const [message,setMessage]=useState("");
 useEffect(()=>{
  let active=true;
  const markWindowReady=()=>{if(active)setReady(old=>({...old,window:true}))};
  if(document.readyState==="complete")markWindowReady();else window.addEventListener("load",markWindowReady,{once:true});
  Promise.resolve(document.fonts?.ready).then(()=>{if(active)setReady(old=>({...old,fonts:true}))});
  fetch("/api/sources").then(r=>{if(!r.ok)throw new Error("sources");return r.json()}).then(d=>{if(active){setSources(d.sources||[]);setResults(d.results||{})}}).catch(()=>{if(active)setMessage("تعذر تحميل البيانات السحابية")}).finally(()=>{if(active)setReady(old=>({...old,sources:true}))});
  return ()=>{active=false;window.removeEventListener("load",markWindowReady)};
 },[]);
 const markGlobeReady=useCallback(()=>setReady(old=>({...old,globe:true})),[]);
 const markClockReady=useCallback((zone:string)=>setReady(old=>old.clocks.includes(zone)?old:{...old,clocks:[...old.clocks,zone]}),[]);
 const verified=Object.values(results).filter(x=>x.status==="verified").length;
 const headlines=useMemo(()=>Object.values(results).flatMap(source=>(source.feed?.items||[]).map(item=>({...item,sourceName:source.name}))).sort((a,b)=>{const da=a.publishedAt?Date.parse(a.publishedAt):0;const db=b.publishedAt?Date.parse(b.publishedAt):0;return db-da}).slice(0,80),[results]);
 async function scan(){
  if(busy)return;
  setBusy(true);setProgress(0);setMessage("جارٍ الفحص");
  let runId="";let checkedCount=0;let collected:Result[]=[];
  try{
   const start=await fetch("/api/scan-runs",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({requestedCount:sources.length})});
   if(!start.ok)throw new Error("تعذر إنشاء سجل الفحص");
   runId=(await start.json()).id;
   const all=[...sources];
   for(let i=0;i<all.length;i+=6){
    const r=await fetch("/api/discover",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({ids:all.slice(i,i+6).map(s=>s.id),runId})});
    const d=await r.json();if(!r.ok)throw new Error(d.error||"فشل الفحص");
    checkedCount+=Number(d.checked)||0;collected=[...collected,...(d.results||[])];
    setResults(old=>({...old,...Object.fromEntries((d.results||[]).map((x:Result)=>[x.id,x]))}));
    setProgress(Math.round(Math.min(i+6,all.length)/Math.max(all.length,1)*100));
   }
   await fetch("/api/scan-runs",{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({id:runId,status:"completed",checkedCount,verifiedCount:collected.filter(x=>x.status==="verified").length,unresolvedCount:collected.filter(x=>x.status==="unresolved").length})});
   setMessage("اكتمل الفحص");
  }catch(error){
   if(runId)await fetch("/api/scan-runs",{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({id:runId,status:checkedCount?"partial":"failed",checkedCount,verifiedCount:collected.filter(x=>x.status==="verified").length,unresolvedCount:collected.filter(x=>x.status==="unresolved").length,error:String(error)})}).catch(()=>{});
   setMessage(checkedCount?"اكتمل جزء من الفحص":"تعذر إكمال الفحص");
  }finally{setBusy(false)}
 }
 return <><div className={\`entryLoader\${loading?"":" is-hidden"}\`} aria-hidden={!loading}><div className="entryLoaderContent"><span className="entryLoaderWord">إدراك</span><span className="entryLoaderSpinner" aria-hidden="true"/></div></div><main className={loading?"appShell appShell-loading":"appShell appShell-ready"}><header className="instrumentHeader" dir="ltr"><CityClock timeZone="America/New_York" onReady={markClockReady} /><div className="brand"><DigitalGlobe onReady={markGlobeReady} /></div><CityClock timeZone="Asia/Riyadh" onReady={markClockReady} /></header><section className="toolbar"><button onClick={scan} disabled={busy||!sources.length}>{busy?"جارٍ الفحص…":"فحص المصادر"}</button></section>{(busy||progress>0||message)&&<div className="scanline"><div className="track"><b style={{width:progress+"%"}}/></div><small>{message} {progress?progress+"%":""}</small></div>}<section className="displayPanel"><div className="displayTop"><div><h2>مركز الرصد</h2></div><div className="liveMark"><i/>{headlines.length} خبر</div></div><div className="displayBody">{headlines.length?headlines.map((item,i)=><a className="newsItem" key={item.url+"-"+i} href={item.url} target="_blank" rel="noreferrer"><span className="newsIndex">{String(i+1).padStart(2,"0")}</span><span className="newsContent"><b>{item.title}</b><small>{item.sourceName}{item.publishedAt?" · "+new Date(item.publishedAt).toLocaleString("ar-SA",{dateStyle:"medium",timeStyle:"short"}):""}</small></span><span className="newsArrow">↗</span></a>):<div className="emptyState"><div className="emptyGlyph">إ</div><strong>مساحة الرصد</strong><span>{busy?"يجري التقاط التحديثات من المصادر":"ستظهر الأخبار المستخرجة هنا تلقائيًا بعد فحص المصادر"}</span></div>}</div></section></main></>
}
