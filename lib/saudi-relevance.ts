const TERMS = [
  "المملكة العربية السعودية","السعودية","السعودي","السعودية","saudi arabia","saudi",
  "صندوق الاستثمارات العامة","pif","ارامكو","أرامكو","سابك","sabic","نيوم","neom",
  "القدية","qiddiya","البحر الأحمر الدولية","red sea global","روشن","roshan",
  "الدرعية","diriyah","المربع الجديد","new murabba","شركة سير","ceer",
  "هيوماين","humain","stc","الاتصالات السعودية","معادن","maaden","أكوا باور","acwa power",
  "وزارة الاستثمار","وزارة الطاقة السعودية","وزارة المالية السعودية","البنك المركزي السعودي",
  "رؤية 2030","رؤية المملكة 2030","برنامج التحول الوطني","مجلس الشؤون الاقتصادية والتنمية",
  "الرياض","جدة","مكة المكرمة","المدينة المنورة","الدمام","الخبر","نيوم","تبوك",
  "العلا","ينبع","جازان","أبها","حائل","الطائف","الجبيل","رابغ","الخرج",
  "riyadh","jeddah","mecca","makkah","medina","dammam","khobar","tabuk","alula"
];

function normalize(value: string) {
 return value.toLocaleLowerCase("ar")
  .normalize("NFKC")
  .replace(/[\u064B-\u065F\u0670\u0640]/g,"")
  .replace(/[أإآ]/g,"ا")
  .replace(/ى/g,"ي")
  .replace(/[ًٌٍَُِّْ]/g,"")
  .replace(/[^\p{L}\p{N}]+/gu," ")
  .trim();
}

const NORMALIZED_TERMS = TERMS.map(normalize).filter(Boolean);

export function isSaudiRelated(title: string, description = ""): boolean {
 const text = normalize(title + " " + description);
 if (!text) return false;
 return NORMALIZED_TERMS.some(term => text.includes(term));
}
