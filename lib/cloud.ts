const base=process.env.SUPABASE_URL;
const publishableKey=process.env.SUPABASE_PUBLISHABLE_KEY;
const internalKey=process.env.SUPABASE_INTERNAL_API_KEY;

function cloudHeaders(init:RequestInit={}){
  if(!base||!publishableKey||!internalKey)throw new Error("Cloud storage is not configured.");
  const headers=new Headers(init.headers);
  headers.set("apikey",publishableKey);
  headers.set("Authorization",\`Bearer \${publishableKey}\`);
  headers.set("x-sse-internal-key",internalKey);
  return headers;
}

export function cloudReady(){return Boolean(base&&publishableKey&&internalKey);}

export async function cloudRequest(path:string,init:RequestInit={}){
  const headers=cloudHeaders(init);
  if(init.body&&!headers.has("content-type")&&typeof init.body==="string")headers.set("content-type","application/json");
  return fetch(\`\${base!.replace(/\/$/,"")}/rest/v1/\${path}\`,{...init,headers,cache:"no-store"});
}

export async function cloudStorageRequest(path:string,init:RequestInit={}){
  const headers=cloudHeaders(init);
  return fetch(\`\${base!.replace(/\/$/,"")}/storage/v1/\${path}\`,{...init,headers,cache:"no-store"});
}

export async function cloudJson<T>(response:Response):Promise<T>{
  const text=await response.text();
  if(!response.ok)throw new Error(\`Cloud request failed (\${response.status}): \${text.slice(0,500)}\`);
  return (text?JSON.parse(text):null) as T;
}
