type Match = { phrase: string; weight: number; group: string };

const SAUDI_TITLE_KEYWORDS = [
  // المملكة ومؤسساتها
  "المملكة العربية السعودية","السعودية","السعودي","السعودية","saudi arabia","saudi",
  "رؤية 2030","رؤية المملكة 2030","رؤية السعودية 2030","صندوق الاستثمارات العامة","public investment fund","pif",
  "وزارة الاستثمار","وزارة الطاقة السعودية","وزارة المالية السعودية","وزارة السياحة","وزارة الثقافة","وزارة الصناعة والثروة المعدنية",
  "وزارة النقل والخدمات اللوجستية","وزارة الاتصالات وتقنية المعلومات","وزارة الرياضة","وزارة البيئة والمياه والزراعة",
  "البنك المركزي السعودي","ساما","sama","مجلس الشؤون الاقتصادية والتنمية","مجلس الوزراء السعودي","هيئة السوق المالية","تداول السعودية",
  "الهيئة الملكية","الهيئة العامة للترفيه","الهيئة العامة للمنشآت الصغيرة والمتوسطة","منشآت","مدن","هيئة كفاءة الإنفاق",
  // المناطق الإدارية الثلاث عشرة
  "منطقة الرياض","الرياض","منطقة مكة المكرمة","مكة المكرمة","مكة","منطقة المدينة المنورة","المدينة المنورة","المدينة",
  "منطقة القصيم","القصيم","منطقة المنطقة الشرقية","المنطقة الشرقية","الشرقية","منطقة عسير","عسير",
  "منطقة تبوك","تبوك","منطقة حائل","حائل","منطقة الحدود الشمالية","الحدود الشمالية","منطقة جازان","جازان",
  "منطقة نجران","نجران","منطقة الباحة","الباحة","منطقة الجوف","الجوف",
  "riyadh region","makkah region","madinah region","al madinah","qassim","eastern province","asir","tabuk region",
  "hail region","northern borders","jazan region","najran region","al baha","al jouf",
  // المدن والمحافظات والمواقع السعودية
  "الدرعية","diriyah","جدة","jeddah","الدمام","dammam","الخبر","khobar","الظهران","dhahran","الأحساء","الاحساء","al ahsa",
  "الهفوف","المبرز","القطيف","qatif","الجبيل","jubail","رأس الخير","ras al khair","الخفجي","حفر الباطن","حفرالباطن",
  "بريدة","buraydah","عنيزة","unaizah","الرس","المذنب","أبها","abha","خميس مشيط","khamis mushait","بيشة","محايل عسير",
  "الطائف","taif","القنفذة","رابغ","rabigh","الليث","ينبع","yanbu","العلا","العُلا","alula","أملج","ضباء","الوجه",
  "جازان","صبيا","أبو عريش","صامطة","فرسان","نجران","شرورة","سكاكا","القريات","دومة الجندل","عرعر","رفحاء","طريف",
  "حائل","بقعاء","الباحة","بلجرشي","المندق","المخواة","الخرج","الدوادمي","المجمعة","شقراء","القويعية","وادي الدواسر",
  "الزلفي","الأفلاج","رماح","ثادق","حوطة بني تميم","سدير","نيوم","neom","مشروع البحر الأحمر","البحر الأحمر",
  "red sea project","أمالا","امالا","amaala","تروجينا","trojena","سندالة","sindalah","ذا لاين","the line",
  "أوكساغون","oxagon","قمم السودة","السودة","soudah","وسط جدة","جدة المركزية","جدة التاريخية","جدة داون تاون",
  "بوابة الدرعية","الدرعية التاريخية","المربع الجديد","new murabba","حديقة الملك سلمان","king salman park",
  "المسار الرياضي","sports boulevard","القدية","qiddiya","مدينة القدية","مدينة الملك عبدالله الاقتصادية",
  "مدينة الملك سلمان للطاقة","سبارك","spark","مدينة الأمير محمد بن سلمان غير الربحية","مسك",
  // الشركات والمشروعات والوجهات السعودية
  "أرامكو","ارامكو","aramco","سابك","sabic","روشن","roshan","البحر الأحمر الدولية","red sea global",
  "شركة الدرعية","diriyah company","شركة القدية للاستثمار","qiddiya investment company","شركة نيوم","neom company",
  "المربع الجديد","new murabba","سير","ceer","هيوماين","humain","stc","الاتصالات السعودية","زين السعودية",
  "موبايلي","معادن","maaden","أكوا باور","acwa power","البحري","السعودية للكهرباء","الشركة السعودية للكهرباء",
  "الخطوط السعودية","saudia","طيران الرياض","riyadh air","طيران ناس","flynas","البنك الأهلي السعودي",
  "مصرف الراجحي","بنك الرياض","بنك البلاد","ساب","الأول","السعودي الفرنسي","المراعي","نادك","جاهز","jahez",
  "علم","elm","solutions by stc","السعودية للاستثمار الجريء","منشآت","كافد","king abdullah financial district",
  "مركز الملك عبدالله المالي","واجهة روشن","روشن سدرة","روشن الرياض","مشروع المكعب","the cube",
  "مشروع المربع الجديد","مشروع المسار الرياضي","مشروع حديقة الملك سلمان","مشروع بوابة الدرعية",
  "مشروع وسط جدة","مشروع رؤى المدينة","رؤى المدينة","وجهة مسار","مسار مكة","قطار الرياض","riyadh metro",
  "قطار الحرمين","الحرمين السريع","مترو جدة","مترو الرياض","مطار الملك سلمان الدولي","مطار البحر الأحمر الدولي",
  "مطار الملك عبدالعزيز","مطار الملك خالد","ميناء الملك عبدالله","ميناء جدة الإسلامي","ميناء نيوم"
];

const BODY_SIGNALS: Match[] = [
  ...["المملكة العربية السعودية","السعودية","السعودي","saudi arabia","saudi"].map(phrase=>({phrase,weight:3,group:"country"})),
  ...["صندوق الاستثمارات العامة","public investment fund","pif","وزارة الاستثمار","وزارة الطاقة السعودية","وزارة المالية السعودية","البنك المركزي السعودي","sama","رؤية 2030","رؤية المملكة 2030","برنامج التحول الوطني","مجلس الشؤون الاقتصادية والتنمية"].map(phrase=>({phrase,weight:5,group:"state"})),
  ...["أرامكو","ارامكو","aramco","سابك","sabic","نيوم","neom","القدية","qiddiya","البحر الأحمر الدولية","red sea global","روشن","roshan","الدرعية","diriyah","المربع الجديد","new murabba","شركة سير","ceer","هيوماين","humain","الاتصالات السعودية","stc","معادن","maaden","أكوا باور","acwa power"].map(phrase=>({phrase,weight:4,group:"saudi-entity"})),
  ...["الرياض","riyadh","جدة","jeddah","مكة المكرمة","makkah","المدينة المنورة","medina","الدمام","dammam","الخبر","khobar","تبوك","tabuk","العلا","alula","ينبع","yanbu","جازان","jazan","أبها","abha","حائل","hail","الطائف","taif","الجبيل","jubail","رابغ","rabigh","الخرج","alkharj"].map(phrase=>({phrase,weight:1,group:"place"}))
];

function normalize(value: string) {
  return value.toLocaleLowerCase("ar").normalize("NFKC")
    .replace(/[\\u064B-\\u065F\\u0670\\u0640]/g,"").replace(/[أإآ]/g,"ا")
    .replace(/ى/g,"ي").replace(/ة/g,"ه").replace(/[^\\p{L}\\p{N}]+/gu," ")
    .trim().replace(/\\s+/g," ");
}

function hasPhrase(text: string, phrase: string) {
  const needle=normalize(phrase);
  return Boolean(needle)&&(" "+text+" ").includes(" "+needle+" ");
}

export type SaudiRelevance={status:"include"|"review"|"exclude";score:number;reasons:string[]};

export function classifySaudiRelevance(title:string,description=""):SaudiRelevance {
  const t=normalize(title),b=normalize(description);
  if(!t&&!b)return {status:"review",score:0,reasons:["لا يتوفر عنوان أو ملخص كافٍ للتصنيف"]};

  // أي كلمة/عبارة سعودية معروفة في العنوان تكفي لقبول الخبر مباشرة.
  const titleHits=SAUDI_TITLE_KEYWORDS.filter(phrase=>hasPhrase(t,phrase));
  if(titleHits.length) {
    return {status:"include",score:Math.max(6,titleHits.length*3),
      reasons:titleHits.slice(0,8).map(phrase=>"العنوان يتضمن موقعًا أو جهة أو مشروعًا سعوديًا: "+phrase)};
  }

  const bh=BODY_SIGNALS.filter(x=>hasPhrase(b,x.phrase));
  const score=bh.reduce((s,x)=>s+x.weight,0);
  const reasons=bh.map(x=>"الملخص: "+x.phrase);
  const bodyGroups=new Set(bh.filter(x=>x.group!=="place").map(x=>x.group));
  if(score>=8&&bodyGroups.size>=2)return {status:"include",score,reasons};
  if(score>0||!b)return {status:"review",score,reasons:reasons.length?reasons:["إشارة غير كافية للحسم؛ يلزم التحقق"]};
  return {status:"exclude",score,reasons:["لم تظهر إشارات سعودية في العنوان أو الملخص"]};
}

export function isSaudiRelated(title:string,description=""):boolean {
  return classifySaudiRelevance(title,description).status==="include";
}
