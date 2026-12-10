import {NextResponse} from "next/server";
import {cloudStorageRequest} from "@/lib/cloud";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const allowedBuckets=new Set(["site-assets","scan-archives","source-evidence"]);
function safePath(value:string){
 const path=value.trim().replace(/^\/+/,"");
 if(!path||path.length>900||path.split("/").some(part=>!part||part==="."||part===".."||! /^[\p{L}\p{N}._ -]+$/u.test(part)))return null;
 return path;
}
function encodedPath(path:string){return path.split("/").map(encodeURIComponent).join("/");}
function storageError(message:string,status=400){return NextResponse.json({error:message},{status});}
function storageAdminAllowed(req:Request){
 const expected=process.env.SUPABASE_INTERNAL_API_KEY;
 return Boolean(expected&&req.headers.get("x-sse-admin-key")===expected);
}
function unauthorized(){return NextResponse.json({error:"Storage administration is not authorized."},{status:401});}

export async function GET(req:Request){
 if(!storageAdminAllowed(req))return unauthorized();
 try{
  const url=new URL(req.url);const bucket=url.searchParams.get("bucket")||"site-assets";
  if(!allowedBuckets.has(bucket))return storageError("Unknown storage bucket.");
  const requestedPath=url.searchParams.get("path");
  if(requestedPath){
   const path=safePath(requestedPath);if(!path)return storageError("A valid file path is required.");
   const download=await cloudStorageRequest(`object/authenticated/${bucket}/${encodedPath(path)}`);
   if(!download.ok){const detail=await download.text();return NextResponse.json({error:"Cloud download failed",detail:detail.slice(0,500)},{status:download.status});}
   const headers=new Headers();headers.set("content-type",download.headers.get("content-type")||"application/octet-stream");headers.set("cache-control","private, no-store");headers.set("content-disposition",`attachment; filename*=UTF-8''${encodeURIComponent(path.split("/").pop()||"file")}`);
   return new Response(download.body,{status:200,headers});
  }
  const prefix=url.searchParams.get("prefix")||"";
  const response=await cloudStorageRequest(`object/list/${bucket}`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({prefix,limit:100,offset:0,sortBy:{column:"name",order:"asc"}})});
  const text=await response.text();
  if(!response.ok)return NextResponse.json({error:"Cloud file listing failed",detail:text.slice(0,500)},{status:response.status});
  return NextResponse.json({bucket,files:text?JSON.parse(text):[]});
 }catch(error){return NextResponse.json({error:"تعذر استعراض الملفات السحابية",detail:String(error)},{status:503});}
}

export async function POST(req:Request){
 if(!storageAdminAllowed(req))return unauthorized();
 try{
  const form=await req.formData();const file=form.get("file");const bucket=String(form.get("bucket")||"site-assets");const path=safePath(String(form.get("path")||""));
  if(!allowedBuckets.has(bucket))return storageError("Unknown storage bucket.");
  if(!(file instanceof File))return storageError("A file is required.");
  if(!path)return storageError("A valid file path is required.");
  if(file.size>50*1024*1024)return storageError("File exceeds the 50 MB upload limit.",413);
  const response=await cloudStorageRequest(`object/${bucket}/${encodedPath(path)}`,{method:"POST",headers:{"content-type":file.type||"application/octet-stream","x-upsert":"false"},body:await file.arrayBuffer()});
  const text=await response.text();
  if(!response.ok)return NextResponse.json({error:"Cloud upload failed",detail:text.slice(0,500)},{status:response.status});
  return NextResponse.json({bucket,path,uploaded:true});
 }catch(error){return NextResponse.json({error:"تعذر رفع الملف إلى التخزين السحابي",detail:String(error)},{status:503});}
}

export async function DELETE(req:Request){
 if(!storageAdminAllowed(req))return unauthorized();
 try{
  const body=await req.json();const bucket=String(body.bucket||"site-assets");const path=safePath(String(body.path||""));
  if(!allowedBuckets.has(bucket))return storageError("Unknown storage bucket.");
  if(!path)return storageError("A valid file path is required.");
  const response=await cloudStorageRequest(`object/${bucket}`,{method:"DELETE",headers:{"content-type":"application/json"},body:JSON.stringify({prefixes:[path]})});
  const text=await response.text();
  if(!response.ok)return NextResponse.json({error:"Cloud deletion failed",detail:text.slice(0,500)},{status:response.status});
  return NextResponse.json({bucket,path,deleted:true});
 }catch(error){return NextResponse.json({error:"تعذر حذف الملف السحابي",detail:String(error)},{status:503});}
}
