import {NextResponse} from "next/server";
import {cloudRequest,cloudJson} from "@/lib/cloud";

export const dynamic="force-dynamic";

export async function POST(){
  try{
    const response=await cloudRequest("source_scan_state?source_id=not.is.null&select=source_id",{
      method:"DELETE",
      headers:{Prefer:"return=representation"}
    });
    const deleted=await cloudJson<{source_id:string}[]>(response);
    return NextResponse.json({ok:true,deleted:deleted?.length||0});
  }catch(error){
    return NextResponse.json({error:"تعذر حذف الأخبار من التخزين السحابي",detail:String(error)},{status:503});
  }
}
