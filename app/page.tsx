"use client";
import {useCallback,useEffect,useMemo,useState} from "react";
import DigitalGlobe from "./DigitalGlobe";
import CityClock from "./CityClock";
import {classifySaudiRelevance} from "@/lib/saudi-relevance";
type Source={id:string;name:string;website:string;domain:string;status:string;connector:string;verifiedAt:string|null;lastCheckedAt:string|null;lastError:string|null};
type Result={id:string;name:string;website:string;status:string;connector:string|null;feed:{url:string;format:string;classificationMode?:"ai"|"rules_fallback";classificationNote?:string|null;items:{title:string;description?:string;url:string;publishedAt:string|null;relevance?:{status:"include"|"review"|"exclude";score:number;reasons:string[]}}[]}|null;checkedAt:string;note:string};
export default function Home(){
 const [ready,setReady]=useState({window:false,fonts:false,sources:false,globe:false,clocks:[] as string[]});
 const loading=!(ready.window&&ready.fonts&&ready.sources&&ready.globe&&ready.clocks.length===2);
 const [sources,setSources]=useState<Source[]>([]);
 const [results,setResults]=useState<Record<string,Result>>({});
 const [busy,setBusy]=useState(false);const [clearing,setClearing]=useState(false);const [refreshing,setRefreshing]=useState(false);const [progress,setProgress]=useState(0);const [message,setMessage]=useState("");
 const loaderVisible=loading||refreshing;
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
 const clearHeadlines=async()=>{
  if(clearing||busy)return;
  setClearing(true);setMessage("");
  try{
   const response=await fetch("/api/headlines/clear",{method:"POST",signal:AbortSignal.timeout(10000)});
   const data=await response.json();
   if(!response.ok)throw new Error(data.error||"تعذر حذف الأخبار");
   setResults({});
   setMessage(`حُذفت الأخبار من السحابة: ${data.deletedState||0} حالة و${data.deletedHistory||0} سجلًا`);
  }catch{
   setMessage("تعذر حذف الأخبار من التخزين السحابي؛ لم تُحذف من الواجهة");
  }finally{
   setClearing(false);
  }
 };
 const refreshPage=async()=>{
  if(refreshing)return;
  setRefreshing(true);
  setMessage("");
  try{
   const [response]=await Promise.all([fetch("/api/sources",{cache:"no-store"}),new Promise(resolve=>setTimeout(resolve,950))]);
   if(!response.ok)throw new Error("تعذر تحديث البيانات");
   const data=await response.json();
   setSources(data.sources||[]);
   setResults(data.results||{});
  }catch{
   setMessage("تعذر تحديث البيانات؛ تحقق من الاتصال");
  }finally{
   setRefreshing(false);
  }
 };
 const classifiedHeadlines=useMemo(()=>Object.values(results).flatMap(source=>(source.feed?.items||[]).map(item=>({...item,sourceName:source.name,relevance:item.relevance||classifySaudiRelevance(item.title,item.description||"")}))).sort((a,b)=>{const da=a.publishedAt?Date.parse(a.publishedAt):0;const db=b.publishedAt?Date.parse(b.publishedAt):0;return db-da}),[results]);
 const headlines=useMemo(()=>classifiedHeadlines.filter(item=>item.relevance.status==="include"),[classifiedHeadlines]);
 const reviewHeadlines=useMemo(()=>classifiedHeadlines.filter(item=>item.relevance.status==="review"),[classifiedHeadlines]);
 async function scan(){
  if(busy)return;
  setBusy(true);setProgress(0);setMessage("جارٍ تنفيذ أمر قراءة RSS للشرق الأوسط");
  let runId="";let checkedCount=0;let collected:Result[]=[];
  try{
   const start=await fetch("/api/scan-runs",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({requestedCount:1})});
   if(!start.ok)throw new Error("تعذر إنشاء سجل الفحص");
   runId=(await start.json()).id;
   const all=sources.filter(source=>source.id==="src-155");
   if(!all.length)throw new Error("مصدر صحيفة الشرق الأوسط غير محمّل");
   for(let i=0;i<all.length;i+=6){
    const r=await fetch("/api/discover",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({ids:all.slice(i,i+6).map(s=>s.id),runId})});
    const d=await r.json();if(!r.ok)throw new Error(d.error||"فشل الفحص");
    checkedCount+=Number(d.checked)||0;collected=[...collected,...(d.results||[])];
    setResults(old=>({...old,...Object.fromEntries((d.results||[]).map((x:Result)=>[x.id,x]))}));
    setProgress(Math.round(Math.min(i+6,all.length)/Math.max(all.length,1)*100));
   }
   const usable=collected.filter(x=>x.status==="verified"&&(x.feed?.items?.length||0)>0);
   if(!usable.length)throw new Error(collected[0]?.note||"لم تُستخرج أي أخبار من موجز RSS");
   await fetch("/api/scan-runs",{method:"PATCH",headers:{"content-type":"application/json"},signal:AbortSignal.timeout(5000),body:JSON.stringify({id:runId,status:"completed",checkedCount,verifiedCount:usable.length,unresolvedCount:collected.filter(x=>x.status==="unresolved").length})}).catch(()=>null);
   const totalItems=usable.reduce((sum,x)=>sum+(x.feed?.items?.length||0),0);
   setMessage(`اكتمل الفحص: استُخرج ${totalItems} خبرًا من الشرق الأوسط`);
  }catch(error){
   if(runId)await fetch("/api/scan-runs",{method:"PATCH",headers:{"content-type":"application/json"},signal:AbortSignal.timeout(5000),body:JSON.stringify({id:runId,status:collected.some(x=>x.status==="verified"&&(x.feed?.items?.length||0)>0)?"partial":"failed",checkedCount,verifiedCount:collected.filter(x=>x.status==="verified"&&(x.feed?.items?.length||0)>0).length,unresolvedCount:collected.filter(x=>x.status==="unresolved").length,error:String(error)})}).catch(()=>{});
   setMessage(error instanceof Error?error.message:"تعذر إكمال الفحص");
  }finally{setBusy(false);setProgress(0)}
 }
 return <><div className={`entryLoader${loaderVisible?"":" is-hidden"}`} aria-hidden={!loaderVisible}><div className="entryLoaderContent"><span className="entryLoaderWord">إدراك</span><span className="entryLoaderSpinner" aria-hidden="true"/></div></div><main className={loaderVisible?"appShell appShell-loading":"appShell appShell-ready"}><header className="instrumentHeader" dir="ltr"><CityClock timeZone="America/New_York" onReady={markClockReady} /><div className="brand"><DigitalGlobe onReady={markGlobeReady} /></div><CityClock timeZone="Asia/Riyadh" onReady={markClockReady} /></header><section className="toolbar"><button onClick={scan} disabled={busy||clearing||!sources.length}>{busy?"جارٍ الفحص…":"فحص المصادر"}</button></section>{(busy||message)&&<div className="scanline">{busy&&<div className="track"><b style={{width:progress+"%"}}/></div>}<small>{message} {busy?progress+"%":""}</small></div>}<section className="displayPanel"><div className="displayTop"><div><h2>مركز الرصد</h2></div><div className="monitorActions" dir="ltr"><button type="button" className="monitorAction" onClick={clearHeadlines} disabled={clearing||busy} aria-label="حذف جميع الأخبار" title="حذف جميع الأخبار"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m4 4v7m6-7v7"/></svg></button><button type="button" className="monitorAction" onClick={refreshPage} aria-label="تحديث الموقع" title="تحديث الموقع"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.6 9A7 7 0 0 1 18 6l2 6M4 12l2 6a7 7 0 0 0 12.4-3"/></svg></button><button type="button" className="monitorAction planetAction" aria-label="الكوكب" title="الكوكب"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M3.8 9h16.4M3.8 15h16.4M12 3.5c2.4 2.3 3.6 5.1 3.6 8.5s-1.2 6.2-3.6 8.5c-2.4-2.3-3.6-5.1-3.6-8.5S9.6 5.8 12 3.5Z"/></svg></button></div></div><div className="displayBody">{headlines.length?headlines.map((item,i)=><a className="newsItem" key={item.url+"-"+i} href={item.url} target="_blank" rel="noreferrer"><span className="newsIndex">{String(i+1).padStart(2,"0")}</span><span className="newsContent"><b>{item.title}</b><small>{item.sourceName}{item.publishedAt?" · "+new Date(item.publishedAt).toLocaleString("ar-SA",{dateStyle:"medium",timeStyle:"short"}):""}</small></span><span className="newsArrow">↗</span></a>):<div className="emptyState"><div className="emptyGlyph">إ</div><strong>مساحة الرصد</strong><span>{busy?"يجري التقاط التحديثات من المصادر":"ستظهر الأخبار المستخرجة هنا تلقائيًا بعد فحص المصادر"}</span></div>}</div></section>{reviewHeadlines.length>0&&<section className="reviewPanel"><div className="reviewTop"><div><h2>مراجعة الأخبار المحتملة</h2><small>أخبار تحتاج تحققًا قبل استبعادها أو اعتمادها</small></div><span>{reviewHeadlines.length}</span></div><div className="reviewBody">{reviewHeadlines.map((item,i)=><a className="reviewItem" key={item.url+"-review-"+i} href={item.url} target="_blank" rel="noreferrer"><span className="reviewIndex">{String(i+1).padStart(2,"0")}</span><span className="newsContent"><b>{item.title}</b><small>{item.sourceName}{item.publishedAt?" · "+new Date(item.publishedAt).toLocaleString("ar-SA",{dateStyle:"medium",timeStyle:"short"}):""}</small><small className="reviewReason">{item.relevance.reasons.slice(0,3).join(" · ")}</small></span><span className="newsArrow">↗</span></a>)}</div></section>}</main></>
}
