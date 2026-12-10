import {NextResponse} from "next/server";
import {cloudRequest,cloudJson} from "@/lib/cloud";

export const dynamic="force-dynamic";

type SourceRow={id:string;name:string;website:string;domain:string;status:string;connector:string;verified_at:string|null;last_checked_at:string|null;last_error:string|null;metadata:Record<string,unknown>|null};
type StateRow={source_id:string;status:string;connector:string|null;feed:any;checked_at:string;note:string|null};

export async function GET(){
  try{
    const [sourceResponse,stateResponse]=await Promise.all([
      cloudRequest("publisher_sources?select=id,name,website,domain,status,connector,verified_at,last_checked_at,last_error,metadata&order=id.asc"),
      cloudRequest("source_scan_state?select=source_id,status,connector,feed,checked_at,note")
    ]);
    const [sourceRows,stateRows]=await Promise.all([
      cloudJson<SourceRow[]>(sourceResponse),cloudJson<StateRow[]>(stateResponse)
    ]);
    const sourceById=new Map(sourceRows.map(source=>[source.id,source]));
    const results=Object.fromEntries(stateRows.map(state=>{
      const source=sourceById.get(state.source_id);
      return [state.source_id,{
        id:state.source_id,name:source?.name||state.source_id,website:source?.website||"",
        status:state.status,connector:state.connector,feed:state.feed,
        checkedAt:state.checked_at,note:state.note
      }];
    }));
    const rolloutRunId="058185ef-6bb7-4feb-abf2-7f4b862529e1";
    const sources=sourceRows.map(({metadata,...source})=>({...source,
      verifiedAt:source.verified_at,lastCheckedAt:source.last_checked_at,lastError:source.last_error,
      rolloutEnabled:metadata?.production_enabled===true&&metadata?.benchmark_run_id===rolloutRunId
    }));
    return NextResponse.json({target:sources.length,count:sources.length,sources,results});
  }catch(error){
    return NextResponse.json({error:"تعذر الاتصال بالتخزين السحابي",detail:String(error)},{status:503});
  }
}
