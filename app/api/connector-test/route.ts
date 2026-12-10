import {NextResponse} from "next/server";
import {cloudRequest,cloudJson} from "@/lib/cloud";
import {extractConfiguredSource} from "@/lib/source-benchmark";

export const runtime="nodejs";
export const maxDuration=60;
export const dynamic="force-dynamic";

type Source={id:string;name:string;website:string;domain:string;metadata?:Record<string,unknown>&{production_enabled?:boolean;benchmark_run_id?:string}};

export async function GET(req:Request){
  if(process.env.VERCEL_ENV!=="preview")return NextResponse.json({error:"Not found"},{status:404});
  try{
    const id=new URL(req.url).searchParams.get("id")||"";
    if(!/^src-\d{3}$/.test(id))return NextResponse.json({error:"Invalid source id"},{status:400});
    const query=new URLSearchParams({select:"id,name,website,domain,metadata",id:"eq."+id});
    const response=await cloudRequest("publisher_sources?"+query.toString());
    const rows=await cloudJson<Source[]>(response);
    const source=rows[0];
    if(!source||source.metadata?.production_enabled!==true||source.metadata?.benchmark_run_id!=="058185ef-6bb7-4feb-abf2-7f4b862529e1"){
      return NextResponse.json({error:"Source is not benchmark-approved"},{status:403});
    }
    const result=await extractConfiguredSource(source);
    return NextResponse.json({id,method:result.method,format:result.format,verification:result.verification,items:result.items});
  }catch(error){
    return NextResponse.json({error:String(error)},{status:502});
  }
}
