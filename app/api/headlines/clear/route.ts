import {NextResponse} from "next/server";
import {cloudRequest,cloudJson} from "@/lib/cloud";

export const dynamic="force-dynamic";

export async function POST(){
  try{
    const [stateResponse,historyResponse]=await Promise.all([
      cloudRequest("source_scan_state?source_id=not.is.null&select=source_id",{
        method:"DELETE",
        headers:{Prefer:"return=representation"}
      }),
      cloudRequest("source_scan_results?source_id=not.is.null&select=source_id",{
        method:"DELETE",
        headers:{Prefer:"return=representation"}
      })
    ]);
    const [stateRows,historyRows]=await Promise.all([
      cloudJson<{source_id:string}[]>(stateResponse),
      cloudJson<{source_id:string}[]>(historyResponse)
    ]);
    return NextResponse.json({
      ok:true,
      deletedState:stateRows?.length||0,
      deletedHistory:historyRows?.length||0
    });
  }catch(error){
    return NextResponse.json({error:"تعذر حذف الأخبار من التخزين السحابي",detail:String(error)},{status:503});
  }
}
