type Match = { phrase: string; weight: number; group: string };
const TITLE_STRONG: Match[] = [
 ...["المملكة العربية السعودية","السعودية","السعودي","saudi arabia","saudi"].map(phrase=>({phrase,weight:7,group:"country"})),
 ...["رؤية 2030","رؤية المملكة 2030","صندوق الاستثمارات العامة","public investment fund","pif","وزارة الاستثمار","وزارة الطاقة السعودية","وزارة المالية السعودية","البنك المركزي السعودي","sama","مجلس الشؤون الاقتصادية والتنمية"].map(phrase=>({phrase,weight:7,group:"state"})),
 ...["أرامكو","ارامكو","aramco","سابك","sabic","نيوم","neom","القدية","qiddiya","البحر الأحمر الدولية","red sea global","روشن","roshan","الدرعية","diriyah","المربع الجديد","new murabba","سير","ceer","هيوماين","humain","stc","الاتصالات السعودية","معادن","maaden","أكوا باور","acwa power"].map(phrase=>({phrase,weight:6,group:"saudi-entity"})),
 ...["الرياض","riyadh","جدة","jeddah","مكة المكرمة","makkah","المدينة المنورة","medina","الدمام","dammam","الخبر","khobar","تبوك","tabuk","العلا","alula","ينبع","yanbu","جازان","jazan","أبها","abha","حائل","hail","الطائف","taif","الجبيل","jubail","رابغ","rabigh","الخرج","alkharj"].map(phrase=>({phrase,weight:2,group:"place"}))
];
const BODY_SIGNALS: Match[] = [
 ...["المملكة العربية السعودية","السعودية","السعودي","saudi arabia","saudi"].map(phrase=>({phrase,weight:3,group:"country"})),
 ...["صندوق الاستثمارات العامة","public investment fund","pif","وزارة الاستثمار","وزارة الطاقة السعودية","وزارة المالية السعودية","البنك المركزي السعودي","sama","رؤية 2030","رؤية المملكة 2030","برنامج التحول الوطني","مجلس الشؤون الاقتصادية والتنمية"].map(phrase=>({phrase,weight:5,group:"state"})),
 ...["أرامكو","ارامكو","aramco","سابك","sabic","نيوم","neom","القدية","qiddiya","البحر الأحمر الدولية","red sea global","روشن","roshan","الدرعية","diriyah","المربع الجديد","new murabba","شركة سير","ceer","هيوماين","humain","الاتصالات السعودية","stc","معادن","maaden","أكوا باور","acwa power"].map(phrase=>({phrase,weight:4,group:"saudi-entity"})),
 ...["الرياض","riyadh","جدة","jeddah","مكة المكرمة","makkah","المدينة المنورة","medina","الدمام","dammam","الخبر","khobar","تبوك","tabuk","العلا","alula","ينبع","yanbu","جازان","jazan","أبها","abha","حائل","hail","الطائف","taif","الجبيل","jubail","رابغ","rabigh","الخرج","alkharj"].map(phrase=>({phrase,weight:1,group:"place"}))
];
function normalize(value: string) {
 return value.toLocaleLowerCase("ar").normalize("NFKC")
  .replace(/[\u064B-\u065F\u0670\u0640]/g,"").replace(/[أإآ]/g,"ا")
  .replace(/ى/g,"ي").replace(/ة/g,"ه").replace(/[^\p{L}\p{N}]+/gu," ")
  .trim().replace(/\s+/g," ");
}
function hasPhrase(text: string, phrase: string) {
 const needle=normalize(phrase);
 return Boolean(needle)&&(" "+text+" ").includes(" "+needle+" ");
}
export type SaudiRelevance={status:"include"|"review"|"exclude";score:number;reasons:string[]};
export function classifySaudiRelevance(title:string,description=""):SaudiRelevance {
 const t=normalize(title),b=normalize(description);
 if(!t&&!b)return {status:"review",score:0,reasons:["لا يتوفر عنوان أو ملخص كافٍ للتصنيف"]};
 const th=TITLE_STRONG.filter(x=>hasPhrase(t,x.phrase));
 const bh=BODY_SIGNALS.filter(x=>hasPhrase(b,x.phrase));
 const score=th.reduce((s,x)=>s+x.weight,0)+bh.reduce((s,x)=>s+x.weight,0);
 const reasons=[...th.map(x=>"العنوان: "+x.phrase),...bh.map(x=>"الملخص: "+x.phrase)];
 const strongTitle=th.some(x=>x.weight>=6&&x.group!=="place");
 const bodyGroups=new Set(bh.filter(x=>x.group!=="place").map(x=>x.group));
 if(strongTitle||(score>=8&&bodyGroups.size>=2))return {status:"include",score,reasons};
 if(score>0||!b)return {status:"review",score,reasons:reasons.length?reasons:["إشارة غير كافية للحسم؛ يلزم التحقق"]};
 return {status:"exclude",score,reasons:["لم تظهر إشارات سعودية في العنوان أو الملخص"]};
}
export function isSaudiRelated(title:string,description=""):boolean {
 return classifySaudiRelevance(title,description).status==="include";
}
