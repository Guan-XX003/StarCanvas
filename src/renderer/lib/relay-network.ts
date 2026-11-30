import {normalizeRelayBase} from './relay-catalog';

export function relayFetchFor(config?:{url?:string;key?:string},protocol?:{authType?:string}){
  if(!config)return (input:RequestInfo|URL,init?:RequestInit)=>globalThis.fetch(input,init);
  const origin=new URL(config.url||'').origin;
  return (input:RequestInfo|URL,init?:RequestInit)=>{
    const target=new URL(typeof input==='object'&&'url' in input?input.url:String(input));
    if(target.origin!==origin||target.username||target.password)throw Error('RELAY_UNSAFE_ENDPOINT');
    const headers=new Headers(init?.headers);
    const auth=protocol?.authType;
    if(auth==='api-key'||auth==='x-api-key'){
      for(const name of ['authorization','api-key','x-api-key','x-goog-api-key'])headers.delete(name);
      if(!config.key)throw Error('RELAY_INVALID_CONNECTION');
      headers.set(auth,config.key);
    }
    return globalThis.fetch(input,{...init,headers,redirect:'error',credentials:'omit',starcanvasStrictRelay:true} as RequestInit);
  };
}

/** Existing desktop transport with no redirect, cookies or retry fallback. */
export async function readRelayCatalogPage(url:string,auth:'bearer'|'x-api-key',key:string,signal?:AbortSignal){
  if(!normalizeRelayBase(new URL(url).origin)||!key.trim()||/[\r\n\0]/.test(key))throw Error('RELAY_INVALID_CONNECTION');
  const desktop=window.wanjuanDesktop;
  if(typeof desktop?.proxyFetch!=='function'||typeof desktop.abortProxyFetch!=='function')throw Error('RELAY_DESKTOP_REQUIRED');
  const requestId='relay-catalog-'+crypto.randomUUID(),abort=()=>{void desktop.abortProxyFetch(requestId).catch(()=>{});};
  signal?.throwIfAborted();
  signal?.addEventListener('abort',abort,{once:true});
  try{
    const result=await desktop.proxyFetch({requestId,url,method:'GET',headers:auth==='bearer'?{Authorization:'Bearer '+key}:{'x-api-key':key},strictRelay:true,requestTimeout:20000});
    signal?.throwIfAborted();
    const status=result.status;
    if(status<200||status>=300)return {status};
    const text=new TextDecoder().decode(Uint8Array.from(atob(result.bodyBase64||''),x=>x.charCodeAt(0)));
    let body:unknown;try{body=JSON.parse(text);}catch{throw Error('RELAY_CATALOG_INVALID');}
    return {status,body};
  }finally{signal?.removeEventListener('abort',abort);}
}
