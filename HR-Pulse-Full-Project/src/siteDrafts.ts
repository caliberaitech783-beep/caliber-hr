import {api} from './api';
import type {JoiningDraft} from './joiningDrafts';

export type DraftRef={id:string;version:number};
export type DraftLine=DraftRef&{location:string;name:string;createdBy:string;updatedBy:string;updatedAt:string};
export type Register={drafts:DraftLine[];submitted:(DraftLine&{code:string;status:string})[];edit:boolean};
export const attribution=(d:DraftLine)=>'Created by '+d.createdBy+' · Last updated by '+d.updatedBy+' · '+new Date(d.updatedAt).toLocaleString();
type Kind='trial'|'joining';
export function register(grant:string,kind:Kind,site=''){
 return api<Register>(grant,'site-drafts/'+kind+'?site='+encodeURIComponent(site));
}
// Preserve the original bytes and file names across browsers, including scanned IDs.
export async function pack(value:unknown):Promise<unknown>{
 if(value instanceof File){
  const data=await new Promise<string>((resolve,reject)=>{
   const reader=new FileReader();
   reader.onload=()=>resolve(String(reader.result).split(',')[1]);
   reader.onerror=()=>reject(new Error('Could not read '+value.name));
   reader.readAsDataURL(value);
  });
  return {__draftFile:data,name:value.name,type:value.type};
 }
 if(Array.isArray(value))return Promise.all(value.map(pack));
 if(value&&typeof value==='object')return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([k,v])=>[k,await pack(v)])));
 return value;
}
export function unpack(value:unknown):unknown{
 if(Array.isArray(value))return value.map(unpack);
 if(value&&typeof value==='object'){
  if('__draftFile' in value&&typeof value.__draftFile==='string'&&'name' in value&&'type' in value)
   return new File([Uint8Array.from(atob(value.__draftFile),c=>c.charCodeAt(0))],String(value.name),{type:String(value.type)});
  return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,unpack(v)]));
 }
 return value;
}
export async function readDraft<T>(grant:string,kind:Kind,id:string){
 const row=await api<DraftRef&{payload:unknown}>(grant,'site-drafts/'+kind+'?id='+encodeURIComponent(id),'GET',undefined,90000);
 return {ref:{id:row.id,version:row.version},data:unpack(row.payload) as T};
}
export async function writeDraft(grant:string,kind:Kind,site:string,ref:DraftRef,data:unknown):Promise<DraftRef>{
 const {id,version}=await api<DraftRef>(grant,'site-drafts/'+kind,'POST',{id:ref.id,version:ref.version,site,payload:await pack(data)},90000);
 if(id!==ref.id||version!==ref.version+1)throw Error('Site draft save was not confirmed. Refresh the register before continuing.');
 return {id,version};
}
export function joiningSite(d:JoiningDraft){
 const defaults=d.defaults as JoiningDraft['defaults']&{region?:string};
 return defaults.site||(['CORPORATE','HO'].includes(defaults.joiningCategory)?defaults.region:'')||'';
}
export async function shareJoining(grant:string,d:JoiningDraft){
 const ref=await writeDraft(grant,'joining',joiningSite(d),{id:d.id,version:d.version||0},d);
 return {...d,version:ref.version};
}
