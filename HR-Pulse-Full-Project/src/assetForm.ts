/* Employee Master › Assets: the pieces of the employee asset form shared by its screens (owner, 17 Dec 2026). */
import {PHOTO_BYTES} from '../server/asset-identity.mjs';
import type {SpColumn,SpRow} from './smartPrint/smartPrintModel';
import type {HeldAsset} from './EmployeeMasterAssets';

export type Handover={id:string;on:string;by:string;purpose:string;condition:string;marks:string;accessories:{name:string;serial:string}[];
  photos:{id:string;label:string;name:string;size:number}[];checked:boolean;checkedBy?:string;checkedOn?:string;fromJoining?:boolean;signed:{id:string;name:string;at:string;by:string}|null};
export type HistoryLine={action:string;by:string;at:string;to:{code?:string;name?:string}|null;from:{code?:string;name?:string}|null;notes:string;
  condition:string;missing:string[];recovery:number|null;photos:number};

const readDataUrl=(blob:Blob)=>new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result));r.onerror=()=>reject(new Error('The file could not be read'));r.readAsDataURL(blob);});
/** A file as base64 (what the server takes), with a data address to show it. */
export async function fileData(blob:Blob){const url=await readDataUrl(blob);return {data:url.slice(url.indexOf(',')+1),preview:url,size:blob.size};}

/** A photo made smaller (1280 px, JPEG) before it is sent, so four of them fit one save. A browser that cannot draw it
    sends the picture as it is, when it is 1 MB or less. */
export async function shrinkPhoto(file:File,max=1280){
  if(!/^image\/(jpeg|png)$/.test(file.type))throw new Error('Only a JPEG or PNG picture');
  try{
    const bitmap=await createImageBitmap(file),scale=Math.min(1,max/Math.max(bitmap.width,bitmap.height));
    const canvas=document.createElement('canvas');canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
    const ctx=canvas.getContext('2d');if(!ctx)throw new Error('no canvas');ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',.82));if(!blob)throw new Error('no blob');
    if(blob.size>PHOTO_BYTES)throw new Error('The photo is still over 1 MB after making it smaller');
    return {...await fileData(blob),name:file.name.replace(/\.\w+$/,'')+'.jpg'};
  }catch(error){
    if((error as Error).message.startsWith('The photo'))throw error;
    if(file.size>PHOTO_BYTES)throw new Error('The photo is over 1 MB; take it again at a lower size');
    return {...await fileData(file),name:file.name};
  }
}
/** A part of a text marked where the search (letters and figures only) is found in it. */
export function findIn(text:string,q:string):[string,string,string]|null{
  if(q.length<3)return null;
  const raw=String(text??''),keep:number[]=[];let clean='';
  for(let i=0;i<raw.length;i++){const c=raw[i].toUpperCase();if(/[A-Z0-9]/.test(c)){clean+=c;keep.push(i);}}
  const at=clean.indexOf(q);if(at<0)return null;
  const start=keep[at],end=keep[at+q.length-1]+1;return [raw.slice(0,start),raw.slice(start,end),raw.slice(end)];
}
export const searchKey=(value:string)=>value.toUpperCase().replace(/[^A-Z0-9]/g,'');
export const indiaNow=()=>new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date()).replace(/\//g,'-');
export const when=(iso:string)=>iso?new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(iso)):'';

/* One line per asset for Smart Print, Excel and PDF of Employee Master › Assets and of Identify an asset. */
const rupees=(n:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(n||0);
const day=(v:string)=>/^\d{4}-\d{2}-\d{2}/.test(v||'')?`${v.slice(8,10)}-${v.slice(5,7)}-${v.slice(0,4)}`:'';
export const ASSET_COLUMNS:SpColumn[]=[['employeeId','Employee ID'],['name','Name'],['site','Site / Office'],['type','Asset type'],['tag','Asset tag'],
  ['assetName','Asset name'],['makeModel','Make / model'],['serial','Serial no.'],['serviceTag','Service tag'],['computerName','Computer name'],['mac','MAC address'],
  ['imei1','IMEI 1'],['imei2','IMEI 2'],['mobileNo','Mobile no.'],['iccid','SIM (ICCID)'],['accessories','Accessories'],['condition','Condition'],['marks','Marks at handover'],
  ['photos','Photos'],['signed','Signed sheet'],['purpose','Purpose'],['issuedOn','Issued on'],['issuedBy','Issued by'],['expectedReturn','Expected return'],['status','Status']].map(([key,label])=>({key,label}));
export function assetRows(assets:HeldAsset[]):SpRow[]{
  return assets.map(a=>{const i=a.ident||{},h=a.handover;return {employeeId:a.holder?.code||a.number,name:a.holder?.name||'',site:a.holder?.site||'',type:a.category,tag:a.tag,assetName:a.name,
    makeModel:a.makeModel,serial:a.serial,serviceTag:i.serviceTag||'',computerName:i.computerName||'',mac:[i.wifiMac,i.lanMac].filter(Boolean).join(' / '),
    imei1:i.imei1||'',imei2:i.imei2||'',mobileNo:i.mobileNo||'',iccid:i.iccid||'',accessories:(h?.accessories||[]).map(x=>x.name+(x.serial?` (SN ${x.serial})`:'')).join(', '),
    condition:h?.condition||a.condition,marks:h?.marks||'',photos:h?String(h.photos.length):'',signed:h?(h.signed?'Uploaded':'Pending'):'',purpose:h?.purpose||'',
    issuedOn:day(a.issuedOn),issuedBy:a.issuedBy,expectedReturn:day(a.expectedReturn),
    status:a.lost?`Lost (recovery ${rupees(a.recoveryAmount||0)})`:a.status==='Assigned'||!a.status?'With the employee':a.status};});
}
