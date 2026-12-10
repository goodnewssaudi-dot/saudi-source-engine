import {NextResponse} from "next/server";
import {cloudRequest,cloudJson} from "@/lib/cloud";
export const dynamic="force-dynamic";
export async function GET(){
 try{
  const response=await cloudRequest("publisher_sources?select=id");
  const rows=await cloudJson<Array<{id:string}>>(response);
  return NextResponse.json({service:"saudi-source-engine",status:"healthy",cloud:"connected",targetSources:rows.length,timestamp:new Date().toISOString()});
 }catch(error){
  return NextResponse.json({service:"saudi-source-engine",status:"degraded",cloud:"unavailable",error:String(error),timestamp:new Date().toISOString()},{status:503});
 }
}