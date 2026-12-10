"use client";
import {memo,useCallback,useDeferredValue,useEffect,useMemo,useRef,useState} from "react";
import DigitalGlobe from "./DigitalGlobe";
import CityClock from "./CityClock";
import {classifySaudiRelevance} from "@/lib/saudi-relevance";
type Source={id:string;name:string;website:string;domain:string;status:string;connector:string;verifiedAt:string|null;lastCheckedAt:string|null;lastError:string|null;rolloutEnabled?:boolean};
type Result={id:string;name:string;website:string;status:string;connector:string|null;feed:{url:string;format:string;classificationMode?:"rules";classificationNote?:string|null;items:{title:string;description?:string;url:string;publishedAt:string|null;relevance?:{status:"include"|"exclude";matchedKeywords:string[]}}[]}|null;checkedAt:string;note:string};

type Headline={title:string;url:string;publishedAt:string|null;sourceName:string;relevance:{status:"include"|"exclude";matchedKeywords:string[]}};
const ROW_HEIGHT=110;
const NewsList=memo(function NewsList({items,busy}:{items:Headline[];busy:boolean}){
 const viewportRef=useRef<HTMLDivElement>(null);
 const [scrollTop,setScrollTop]=useState(0);
 const [viewportHeight,setViewportHeight]=useState(600);
 useEffect(()=>{
  const element=viewportRef.current;if(!element)return;
  const measure=()=>setViewportHeight(element.clientHeight);
  const onScroll=()=>setScrollTop(element.scrollTop);
  measure();
  element.addEventListener("scroll",onScroll,{passive:true});
  const observer=new ResizeObserver(measure);observer.observe(element);
  return()=>{element.removeEventListener("scroll",onScroll);observer.disconnect()};
 },[]);
 useEffect(()=>{if(!items.length&&viewportRef.current){viewportRef.current.scrollTop=0;setScrollTop(0)}},[items.length]);
 const first=Math.max(0,Math.floor(scrollTop/ROW_HEIGHT)-5);
 const last=Math.min(items.length,Math.ceil((scrollTop+viewportHeight)/ROW_HEIGHT)+5);
 const visible=items.slice(first,last);
 return <div className="displayBody virtualDisplayBody" ref={viewportRef}>
  {items.length?<div className="virtualNewsSpace" style={{height:items.length*ROW_HEIGHT}}>
   {visible.map((item,index)=><a className="newsItem" style={{position:"absolute",top:(first+index)*ROW_HEIGHT,left:0,right:0,height:ROW_HEIGHT}} key={item.url+"-"+(first+index)} href={item.url} target="_blank" rel="noreferrer">
    <span className="newsIndex">{String(first+index+1).padStart(2,"0")}</span>
    <span className="newsContent"><b>{item.title}</b><small>{item.sourceName}{item.publishedAt?" · "+new Date(item.publishedAt).toLocaleString("ar-SA",{dateStyle:"medium",timeStyle:"short"}):""}</small></span>
    <span className="newsArrow">↗</span>
   </a>)}
  </div>:<div className="emptyState"><div className="emptyGlyph">إ</div><strong>مساحة الرصد</strong><span>{busy?"يجري التقاط التحديثات من المصادر":"ستظهر الأخبار المستخرجة هنا تلقائيًا بعد فحص المصادر"}</span></div>}
 </div>;
});

export default function Home(){
 const progressNumberRef=useRef<HTMLElement>(null);const progressTrackRef=useRef<HTMLSpanElement>(null);
 const [ready,setReady]=useState({window:false,fonts:false,sources:false,globe:false,clocks:[] as string[]});
 const loading=!(ready.window&&ready.fonts&&ready.sources&&ready.globe&&ready.clocks.length===2);
 const [sources,setSources]=useState<Source[]>([]);
 const [results,setResults]=useState<Record<string,Result>>({});
 const [busy,setBusy]=useState(false);const [clearing,setClearing]=useState(false);const [refreshing,setRefreshing]=useState(false);const [progress,setProgress]=useState(0);const [scanCompleted,setScanCompleted]=useState(0);const [scanTotal,setScanTotal]=useState(0);const [scanDetail,setScanDetail]=useState("");const [scanQueue,setScanQueue]=useState<{id:string;name:string;status:"active"|"done"|"failed"}[]>([]);const [message,setMessage]=useState("");
 useEffect(()=>{
  const number=progressNumberRef.current;const track=progressTrackRef.current;
  if(!number||!track)return;
  let frame=0;let started=0;
  const from=Number(number.dataset.value||0);const to=progress;
  const duration=Math.max(650,Math.min(1100,Math.abs(to-from)*90));
  const animate=(time:number)=>{
   if(!started)started=time;
   const t=Math.min(1,(time-started)/duration);
   const eased=t<0.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;
   const value=from+(to-from)*eased;
   number.textContent=value.toFixed(1);
   number.dataset.value=String(value);
   track.style.transform="scaleX("+value/100+")";
   if(t<1)frame=requestAnimationFrame(animate);
   else number.dataset.value=String(to);
  };
  frame=requestAnimationFrame(animate);
  return()=>cancelAnimationFrame(frame);
 },[progress]);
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
 const deferredResults=useDeferredValue(results);
 const classifiedHeadlines=useMemo(()=>Object.values(deferredResults).flatMap(source=>(source.feed?.items||[]).map(item=>({...item,sourceName:source.name,relevance:item.relevance||classifySaudiRelevance(item.title)}))).sort((a,b)=>{const da=a.publishedAt?Date.parse(a.publishedAt):0;const db=b.publishedAt?Date.parse(b.publishedAt):0;return db-da}),[deferredResults]);
 const headlines=useMemo(()=>classifiedHeadlines.filter(item=>item.relevance.status==="include"),[classifiedHeadlines]);
 async function scan(){
  if(busy)return;
  const all=sources.filter(source=>source.rolloutEnabled||source.id==="src-156");
  if(!all.length){setMessage("المصادر المحددة غير محمّلة");return}
  setBusy(true);setProgress(0);setScanCompleted(0);setScanTotal(all.length);setScanQueue([]);setScanDetail("تهيئة محرك الرصد");setMessage("جارٍ بدء الفحص");
  let runId="";let checkedCount=0;let collected:Result[]=[];let completedSources=0;
  try{
   const startResponse=await fetch("/api/scan-runs",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({requestedCount:all.length})});
   if(!startResponse.ok)throw new Error("تعذر إنشاء سجل الفحص");
   runId=(await startResponse.json()).id;
   const batchSize=12;
   for(let i=0;i<all.length;i+=batchSize){
    const batch=all.slice(i,i+batchSize);
    setScanQueue(batch.map(source=>({id:source.id,name:source.name,status:"active" as const})));
    setScanDetail("جارٍ استخراج الأخبار من " + batch.length + " مصادر بالتوازي");
    setMessage("الدفعة " + (Math.floor(i/batchSize)+1) + " من " + Math.ceil(all.length/batchSize));
    const response=await fetch("/api/discover",{method:"POST",headers:{"content-type":"application/json"},signal:AbortSignal.timeout(55000),body:JSON.stringify({ids:batch.map(source=>source.id),runId,stream:true})});
    if(!response.ok){
      const failure=await response.json().catch(()=>({}));
      throw new Error(failure.error||"تعذر تشغيل دفعة المصادر");
    }
    if(!response.body)throw new Error("المتصفح لم يفتح قناة تقدم الفحص");
    const reader=response.body.getReader();
    const decoder=new TextDecoder();
    let buffer="";
    let batchResults:Result[]=[];
    let persisted=false;
    const consumeLine=(line:string)=>{
      if(!line.trim())return;
      const event=JSON.parse(line);
      if(event.type==="source"){
        const result=event.result as Result;
        batchResults.push(result);
        collected.push(result);
        completedSources++;
        setScanCompleted(completedSources);
        setProgress(completedSources/all.length*100);
        setScanQueue(old=>old.map(entry=>entry.id===result.id?{...entry,status:result.status==="verified"?"done":"failed"}:entry));
        setScanDetail(result.name + (result.status==="verified"?" — اكتمل الاستخراج":" — تعذّر الاستخراج"));
        setMessage("اكتمل " + completedSources.toLocaleString("en-US") + " من " + all.length.toLocaleString("en-US") + " مصدر");
      }else if(event.type==="complete"){
        checkedCount+=Number(event.checked)||batch.length;
        persisted=true;
      }else if(event.type==="error"){
        throw new Error(event.error||"تعذر حفظ نتائج الدفعة");
      }
    };
    while(true){
      const chunk=await reader.read();
      buffer+=decoder.decode(chunk.value||new Uint8Array(),{stream:!chunk.done});
      const lines=buffer.split("\n");
      buffer=lines.pop()||"";
      for(const line of lines)consumeLine(line);
      if(chunk.done)break;
    }
    if(buffer.trim())consumeLine(buffer);
    if(!persisted)throw new Error("انتهى اتصال الدفعة قبل تأكيد حفظ نتائجها");
    setResults(old=>({...old,...Object.fromEntries(batchResults.map(result=>[result.id,result]))}));
    const failed=batchResults.filter(result=>result.status!=="verified").length;
    setScanDetail(failed?"انتهت الدفعة؛ تعذّر التحقق من "+failed+" مصادر":"اكتملت الدفعة بنجاح");
   }
   const usable=collected.filter(result=>result.status==="verified"&&(result.feed?.items?.length||0)>0);
   await fetch("/api/scan-runs",{method:"PATCH",headers:{"content-type":"application/json"},signal:AbortSignal.timeout(5000),body:JSON.stringify({id:runId,status:usable.length?"completed":"failed",checkedCount,verifiedCount:usable.length,unresolvedCount:collected.filter(result=>result.status==="unresolved").length})}).catch(()=>null);
   const totalItems=usable.reduce((sum,result)=>sum+(result.feed?.items?.length||0),0);
   setProgress(100);setScanCompleted(all.length);setScanDetail("اكتمل فحص جميع المصادر");
   setMessage("اكتمل الفحص: استُخرج "+totalItems.toLocaleString("en-US")+" خبرًا من "+usable.length+" مصادر");
  }catch(error){
   if(collected.length)setResults(old=>({...old,...Object.fromEntries(collected.map(result=>[result.id,result]))}));
   if(runId)await fetch("/api/scan-runs",{method:"PATCH",headers:{"content-type":"application/json"},signal:AbortSignal.timeout(5000),body:JSON.stringify({id:runId,status:collected.some(result=>result.status==="verified"&&(result.feed?.items?.length||0)>0)?"partial":"failed",checkedCount,verifiedCount:collected.filter(result=>result.status==="verified"&&(result.feed?.items?.length||0)>0).length,unresolvedCount:collected.filter(result=>result.status==="unresolved").length,error:String(error)})}).catch(()=>{});
   setScanDetail("توقف الفحص قبل اكتمال جميع المصادر");
   setMessage(error instanceof Error?error.message:"تعذر إكمال الفحص");
  }finally{setBusy(false)}
 }
 return <><div className={`entryLoader${loaderVisible?"":" is-hidden"}`} aria-hidden={!loaderVisible}><div className="entryLoaderContent"><span className="entryLoaderWord">إدراك</span><span className="entryLoaderSpinner" aria-hidden="true"/></div></div><main className={loaderVisible?"appShell appShell-loading":"appShell appShell-ready"}><header className="instrumentHeader" dir="ltr"><CityClock timeZone="America/New_York" onReady={markClockReady} /><div className="brand"><DigitalGlobe onReady={markGlobeReady} /></div><CityClock timeZone="Asia/Riyadh" onReady={markClockReady} /></header><section className="toolbar"><button onClick={scan} disabled={busy||clearing||!sources.length}>{busy?"جارٍ الفحص…":"فحص المصادر"}</button></section>{(busy||message)&&<section className={`scanConsole${busy?" is-running":""}`} aria-live="polite"><div className="scanConsoleHead"><div className="scanConsoleTitle"><span className="scanPulse"/><div><strong>{busy?"جاري تنفيذ الرصد":progress===100?"اكتمل الرصد":"حالة الرصد"}</strong><small>{scanDetail||message}</small></div></div><div className="scanPercent"><strong ref={progressNumberRef} data-value="0">{progress.toFixed(1)}</strong><span>%</span></div></div><div className="scanTrack" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><span ref={progressTrackRef} style={{transform:"scaleX(0)"}}/></div><div className="scanConsoleMeta"><span>{message}</span><span>{scanCompleted.toLocaleString("en-US")} / {scanTotal.toLocaleString("en-US")} مصدر</span></div>{busy&&scanQueue.length>0&&<div className="scanQueue"><div className="scanQueueHeading">الدفعة الحالية <span>{scanQueue.length} مصادر</span></div><div className="scanQueueList">{scanQueue.map(source=><div className={`scanQueueItem ${source.status}`} key={source.id}><span className="queueStatus">{source.status==="active"?"":source.status==="done"?"✓":"!"}</span><span>{source.name}</span><small>{source.status==="active"?"جارٍ الفحص":source.status==="done"?"تم التحقق":"تعذّر التحقق"}</small></div>)}</div></div>}</section>}<section className="displayPanel"><div className="displayTop"><div><h2>مركز الرصد</h2></div><div className="monitorActions" dir="ltr"><button type="button" className="monitorAction" onClick={clearHeadlines} disabled={clearing||busy} aria-label="حذف جميع الأخبار" title="حذف جميع الأخبار"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m4 4v7m6-7v7"/></svg></button><button type="button" className="monitorAction" onClick={refreshPage} aria-label="تحديث الموقع" title="تحديث الموقع"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.6 9A7 7 0 0 1 18 6l2 6M4 12l2 6a7 7 0 0 0 12.4-3"/></svg></button><button type="button" className="monitorAction planetAction" aria-label="الكوكب" title="الكوكب"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M3.8 9h16.4M3.8 15h16.4M12 3.5c2.4 2.3 3.6 5.1 3.6 8.5s-1.2 6.2-3.6 8.5c-2.4-2.3-3.6-5.1-3.6-8.5S9.6 5.8 12 3.5Z"/></svg></button></div></div><NewsList items={headlines} busy={busy}/></div></section></main></>
}
