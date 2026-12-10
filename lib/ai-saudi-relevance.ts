import {classifySaudiRelevance, type SaudiRelevance} from "@/lib/saudi-relevance";

type NewsItem={title:string;description?:string;url?:string};
type Decision={index:number;related:boolean;reason:string};

function fallback(items:NewsItem[]):SaudiRelevance[]{
 return items.map(item=>classifySaudiRelevance(item.title,item.description||""));
}

async function classifyBatch(items:NewsItem[],apiKey:string,model:string):Promise<SaudiRelevance[]>{
 const payload=items.map((item,index)=>({index,title:item.title.slice(0,500),description:(item.description||"").slice(0,2500)}));
 const response=await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",{
  method:"POST",
  headers:{"x-goog-api-key":apiKey,"content-type":"application/json"},
  signal:AbortSignal.timeout(45000),
  body:JSON.stringify({
   generationConfig:{temperature:0,responseMimeType:"application/json"},
   contents:[{role:"user",parts:[{text:"أنت مصنف تحريري متخصص في تحديد ما إذا كان الخبر مرتبطًا بالسعودية. اقرأ العنوان والملخص معًا وافهم الموضوع والسياق، ولا تعتمد على مجرد وجود كلمة مفتاحية. أجب بصيغة JSON فقط بالشكل {\\"decisions\\":[{\\"index\\":0,\\"related\\":true,\\"reason\\":\\"سبب موجز بالعربية\\"}]}. related=true إذا كان موضوع الخبر عن السعودية أو جهة/شركة/مشروع/شخصية/مدينة سعودية، أو يتناول حدثًا خارج المملكة له أثر مباشر وجوهري على السعودية أو مصالحها. يشمل ذلك الشركات السعودية وأنشطتها الدولية والاستثمارات السعودية والرياضة السعودية والمواطنين والجهات السعودية. related=false إذا كان ذكر السعودية أو مدينة أو جهة سعودية عابرًا ولا يمثل موضوع الخبر ولا أثرًا جوهريًا عليه. عند الشك الحقيقي بسبب نقص المعلومات اختر true لتقليل تفويت الأخبار السعودية. لا تعتبر مجرد ذكر مدينة عالمية أو اسم مشابه دليلًا على الصلة بالسعودية. يجب أن تعيد قرارًا واحدًا لكل index دون إسقاط أي عنصر.\\n\\nصنّف الأخبار التالية. حافظ على أرقام index كما هي، وأعد جميع القرارات.\\n"+JSON.stringify(payload)}]}]})
 });
 if(!response.ok){const detail=await response.text();throw new Error("Gemini classification HTTP "+response.status+": "+detail.slice(0,300));}
 const data=await response.json();
 const raw=data.candidates?.[0]?.content?.parts?.map((part:any)=>part.text||"").join("");
 if(typeof raw!=="string")throw new Error("AI classification returned no content");
 const parsed=JSON.parse(raw) as {decisions?:Decision[]};
 if(!Array.isArray(parsed.decisions))throw new Error("AI classification response has no decisions");
 const byIndex=new Map<number,Decision>();
 for(const decision of parsed.decisions){
  if(Number.isInteger(decision.index)&&decision.index>=0&&decision.index<items.length&&typeof decision.related==="boolean")byIndex.set(decision.index,decision);
 }
 if(byIndex.size!==items.length)throw new Error("AI classification returned incomplete decisions");
 return items.map((_,index)=>{
  const decision=byIndex.get(index)!;
  return {status:decision.related?"include":"exclude",score:decision.related?10:0,reasons:[String(decision.reason||"تصنيف دلالي آلي").slice(0,240)]};
 });
}

export async function classifySaudiNews(items:NewsItem[]):Promise<{items:SaudiRelevance[];mode:"ai"|"rules_fallback";note:string|null}>{
 const apiKey=process.env.GEMINI_API_KEY;
 if(!apiKey)return {items:fallback(items),mode:"rules_fallback",note:"GEMINI_API_KEY غير مضبوط؛ استُخدم الفلتر المحلي مؤقتًا."};
 const model="gemini-2.5-flash";
 try{
  const batches:NewsItem[][]=[];
  for(let offset=0;offset<items.length;offset+=40)batches.push(items.slice(offset,offset+40));
  const decisions:SaudiRelevance[]=[];
  for(let offset=0;offset<batches.length;offset+=3){
   const group=await Promise.all(batches.slice(offset,offset+3).map(batch=>classifyBatch(batch,apiKey,model)));
   decisions.push(...group.flat());
  }
  return {items:decisions,mode:"ai",note:null};
 }catch(error){
  return {items:fallback(items),mode:"rules_fallback",note:"تعذر تشغيل التصنيف الدلالي؛ استُخدم الفلتر المحلي مؤقتًا: "+String(error).slice(0,180)};
 }
}
