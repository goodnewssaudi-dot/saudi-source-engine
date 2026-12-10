import {NextResponse} from "next/server";
import {cloudRequest,cloudJson} from "@/lib/cloud";

export const dynamic="force-dynamic";

type StateRow={source_id:string;feed:any};
type ResultRow={source_id:string;scan_run_id:string;feed:any};

function clearFeed(feed:any){
  if(!feed||typeof feed!=="object"||Array.isArray(feed))return null;
  return {...feed,items:[]};
}

export async function DELETE(){
  try{
    const [stateResponse,resultsResponse]=await Promise.all([
      cloudRequest("source_scan_state?select=source_id,feed"),
      cloudRequest("source_scan_results?select=source_id,scan_run_id,feed")
    ]);
    const [states,results]=await Promise.all([
      cloudJson<StateRow[]>(stateResponse),
      cloudJson<ResultRow[]>(resultsResponse)
    ]);

    const stateWrites=states.filter(row=>Array.isArray(row.feed?.items)&&row.feed.items.length>0);
    const resultWrites=results.filter(row=>Array.isArray(row.feed?.items)&&row.feed.items.length>0);

    const writes=[
      ...stateWrites.map(async row=>{
        const query=new URLSearchParams({source_id:"eq."+row.source_id});
        const response=await cloudRequest("source_scan_state?"+query.toString(),{
          method:"PATCH",
          headers:{Prefer:"return=minimal"},
          body:JSON.stringify({feed:clearFeed(row.feed)})
        });
        await cloudJson<unknown>(response);
      }),
      ...resultWrites.map(async row=>{
        const query=new URLSearchParams({
          source_id:"eq."+row.source_id,
          scan_run_id:"eq."+row.scan_run_id
        });
        const response=await cloudRequest("source_scan_results?"+query.toString(),{
          method:"PATCH",
          headers:{Prefer:"return=minimal"},
          body:JSON.stringify({feed:clearFeed(row.feed)})
        });
        await cloudJson<unknown>(response);
      })
    ];

    await Promise.all(writes);
    return NextResponse.json({
      deleted:true,
      stateRows:stateWrites.length,
      historyRows:resultWrites.length
    });
  }catch(error){
    return NextResponse.json({
      error:"تعذر حذف الأخبار من التخزين السحابي",
      detail:String(error)
    },{status:503});
  }
}
