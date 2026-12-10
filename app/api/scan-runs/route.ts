import {NextResponse} from "next/server";
import {cloudRequest,cloudJson} from "@/lib/cloud";

export const dynamic="force-dynamic";

export async function POST(req:Request){
  try{
    const body=await req.json();
    const requestedCount=Math.max(0,Math.min(299,Number(body.requestedCount)||0));
    const response=await cloudRequest("scan_runs",{method:"POST",headers:{Prefer:"return=representation"},body:JSON.stringify([{requested_count:requestedCount}])});
    const rows=await cloudJson<Array<{id:string;started_at:string}>>(response);
    if(!rows?.[0]?.id)throw new Error("Cloud did not return a scan run id.");
    return NextResponse.json({id:rows[0].id,startedAt:rows[0].started_at});
  }catch(error){
    return NextResponse.json({error:"تعذر بدء سجل الفحص السحابي",detail:String(error)},{status:503});
  }
}

export async function PATCH(req:Request){
  try{
    const body=await req.json();
    if(typeof body.id!=="string"||!/^[0-9a-f-]{36}$/i.test(body.id))return NextResponse.json({error:"Invalid scan run id."},{status:400});
    const patch={
      status:["completed","partial","failed"].includes(body.status)?body.status:"partial",
      completed_at:new Date().toISOString(),
      checked_count:Math.max(0,Number(body.checkedCount)||0),
      verified_count:Math.max(0,Number(body.verifiedCount)||0),
      unresolved_count:Math.max(0,Number(body.unresolvedCount)||0),
      error:typeof body.error==="string"?body.error.slice(0,500):null
    };
    const response=await cloudRequest(`scan_runs?id=eq.${body.id}`,{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify(patch)});
    await cloudJson<unknown>(response);
    return NextResponse.json({saved:true});
  }catch(error){
    return NextResponse.json({error:"تعذر تحديث سجل الفحص السحابي",detail:String(error)},{status:503});
  }
}
