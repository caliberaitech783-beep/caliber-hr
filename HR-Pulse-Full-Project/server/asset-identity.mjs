/* Employee Master › Assets: the employee asset form (owner, 17 Dec 2026: "create a asset form for employee which will
   help me identify it in details", then, after the clickable preview docs/Employee-Asset-Form-Preview.html, "replace the
   asset tab in employee master with this and make smart search and smart print and all other options").

   What identifies one asset (serial, service tag, IMEI, MAC address, computer name, SIM) is kept on the asset itself
   (data.ident), so it stays with the asset from holder to holder. The condition, accessories, photos and the
   employee's check are kept with each handover. Shared by the server and the screen: one set of rules. */

const KINDS=new Set(['text','imei','mac','mobile','iccid','host','yesno']);
const f=(key,label,{req=false,kind='text',unique=false,where='',ph=''}={})=>({key,label,req,kind,unique,where,ph});

/** The identification of each asset type, found by the category's name (Asset Management's categories). */
export const PROFILES={
 Laptop:{fields:[f('make','Make',{req:true,ph:'Dell',where:'Brand on the lid'}),f('model','Model',{req:true,ph:'Latitude 5440',where:'Sticker under the laptop'}),
   f('serviceTag','Service tag / product no.',{unique:true,where:'Dell: service tag; HP: product no.; Lenovo: MTM'}),
   f('computerName','Computer name',{req:true,kind:'host',unique:true,where:'Settings › System › About (Device name)'}),
   f('wifiMac','Wi‑Fi MAC address',{req:true,kind:'mac',unique:true,where:'Run getmac /v, or Settings › Network'}),
   f('lanMac','LAN MAC address',{kind:'mac',unique:true,where:'Run getmac /v'}),f('processor','Processor',{ph:'Intel Core i5‑1335U'}),
   f('ram','RAM',{ph:'16 GB'}),f('storage','Storage',{ph:'512 GB SSD'}),f('os','Operating system',{ph:'Windows 11 Pro'}),
   f('licensed','Windows licensed',{kind:'yesno',where:'Settings › Activation'}),f('colour','Colour',{ph:'Grey'})],
  accessories:[['Charger (adapter)',true,true],['Laptop bag',true],['Mouse',true],['Keyboard'],['Headset'],['Docking station',false,true],['External monitor',false,true]],
  photos:2,photoLabels:['Front (lid)','Serial sticker','Screen on','Charger']},
 Desktop:{fields:[f('make','Make',{req:true,ph:'HP'}),f('model','Model',{req:true,ph:'ProDesk 400 G9'}),
   f('computerName','Computer name',{req:true,kind:'host',unique:true,where:'Settings › System › About'}),
   f('lanMac','LAN MAC address',{req:true,kind:'mac',unique:true,where:'Run getmac /v'}),f('monitor','Monitor make / model',{ph:'HP P22 G5'}),
   f('monitorSerial','Monitor serial',{unique:true,where:'Sticker on the back of the monitor'}),f('processor','Processor',{ph:'Intel Core i5‑12500'}),
   f('ram','RAM',{ph:'8 GB'}),f('storage','Storage',{ph:'512 GB SSD'}),f('os','Operating system',{ph:'Windows 11 Pro'}),
   f('licensed','Windows licensed',{kind:'yesno',where:'Settings › Activation'}),f('upsSerial','UPS serial',{unique:true}),f('keptAt','Kept at',{ph:'Site office, HR room'})],
  accessories:[['Keyboard',true],['Mouse',true],['Monitor',true,true],['UPS',false,true],['Webcam'],['Speaker']],
  photos:0,photoLabels:['CPU and monitor','Serial sticker','Monitor serial','Desk set‑up']},
 Mobile:{fields:[f('make','Make',{req:true,ph:'Samsung'}),f('model','Model',{req:true,ph:'Galaxy A35'}),
   f('imei1','IMEI 1',{req:true,kind:'imei',unique:true,where:'Dial *#06#, or the box'}),f('imei2','IMEI 2',{kind:'imei',unique:true,where:'Dial *#06# (two‑SIM phones)'}),
   f('mobileNo','Mobile number on it',{kind:'mobile',where:'Company SIM given with it'}),f('memory','RAM / storage',{ph:'8 GB / 128 GB'}),f('colour','Colour',{ph:'Navy'}),
   f('screenLock','Screen lock set',{kind:'yesno'}),f('account','Signed in with',{ph:'Company e‑mail',where:'Google / Samsung account (never the password)'})],
  accessories:[['Charger',true],['Cable',true],['Back cover',true],['Screen guard',true],['Earphones'],['Box']],
  photos:2,photoLabels:['Front','Back','IMEI screen (*#06#)','Box label']},
 Tablet:{fields:[f('make','Make',{req:true,ph:'Lenovo'}),f('model','Model',{req:true,ph:'Tab M10'}),f('imei1','IMEI (SIM models)',{kind:'imei',unique:true,where:'Dial *#06#'}),
   f('wifiMac','Wi‑Fi MAC address',{kind:'mac',unique:true,where:'Settings › About › Status'}),f('colour','Colour',{ph:'Grey'})],
  accessories:[['Charger',true],['Cover',true],['Stylus']],photos:0,photoLabels:['Front','Back','Serial']},
 SIM:{fields:[f('operator','Operator',{req:true,ph:'Jio'}),f('mobileNo','Mobile number',{req:true,kind:'mobile',unique:true}),
   f('iccid','SIM number (ICCID)',{req:true,kind:'iccid',unique:true,where:'Printed on the SIM card, 19–20 figures'}),
   f('plan','Plan',{ph:'₹299 / month, company paid'}),f('inPhone','Put in phone',{where:'Asset tag of the phone it is in'})],
  accessories:[['SIM holder card']],photos:0,photoLabels:['SIM card']},
 Monitor:{fields:[f('make','Make',{req:true,ph:'HP'}),f('model','Model',{req:true,ph:'P22 G5'}),f('size','Size',{ph:'22 inch'}),f('connectedTo','Used with',{where:'Asset tag of the desktop or laptop'})],
  accessories:[['Power cable',true],['HDMI / VGA cable',true],['Stand']],photos:0,photoLabels:['Front','Serial sticker']},
 Other:{fields:[f('make','Make'),f('model','Model'),f('marks','Identifying marks',{where:'Colour, sticker, engraving'})],
  accessories:[['Charger / cable'],['Case']],photos:0,photoLabels:['The item','Serial / label']}};
const ALIAS={sim:'SIM','sim card':'SIM',tab:'Tablet',tablet:'Tablet',phone:'Mobile',mobile:'Mobile',laptop:'Laptop',desktop:'Desktop',monitor:'Monitor'};
/** The profile of a category name; any other category is "Other". */
export function profileOf(category){
 const name=String(category||'').trim(),key=PROFILES[name]?name:ALIAS[name.toLowerCase()]||'Other';
 const p=PROFILES[key];
 return {key,fields:p.fields,accessories:p.accessories.map(([name,on=false,serial=false])=>({name,on,serial})),photos:p.photos,photoLabels:p.photoLabels};
}
export const PURPOSES=['Daily work','Site use (shared)','Replacement of a faulty one','Temporary (project)'];
export const MAX_PHOTOS=4,MAX_ACCESSORIES=15;
/** A photo is kept up to 1 MB (the screen makes it smaller first); a signed copy up to 3 MB. */
export const PHOTO_BYTES=1_000_000,SIGNED_BYTES=3_000_000;

const plain=v=>String(v??'').trim();
const compact=v=>plain(v).replace(/[\s:.-]/g,'').toUpperCase();
export function luhn(digits){let t=0;for(let i=0;i<digits.length;i++){let d=+digits[digits.length-1-i];if(i%2){d*=2;if(d>9)d-=9;}t+=d;}return t%10===0;}
/** What is wrong with a value of a kind, or '' when it is right (or blank). */
export function valueError(kind,value){
 const v=plain(value),c=compact(value);if(!v)return '';
 if(v.length>200)return 'Too long';
 if(kind==='imei')return !/^\d{15}$/.test(c)?'An IMEI has 15 figures':luhn(c)?'':'Not a real IMEI: check the figures';
 if(kind==='mac')return /^([0-9A-F]{2}[:-]){5}[0-9A-F]{2}$/i.test(v)||/^[0-9A-F]{12}$/i.test(v)?'':'Write it as 3C:22:FB:9A:41:07';
 if(kind==='mobile')return /^(\+?91)?[6-9]\d{9}$/.test(c)?'':'A 10‑figure mobile number';
 if(kind==='iccid')return /^\d{19,20}$/.test(c)?'':'An ICCID has 19 or 20 figures';
 if(kind==='host')return /^[A-Z0-9][A-Z0-9-]{1,14}$/i.test(v)?'':'3–15 letters, figures or -';
 if(kind==='yesno')return ['Yes','No'].includes(v)?'':'Yes or No';
 return '';
}
/** How a value is kept: MAC as 3C:22:FB:9A:41:07, IMEI / ICCID / mobile as figures only, a name in capitals. */
export function tidy(kind,value){
 const v=plain(value),c=compact(value);if(!v)return '';
 if(kind==='mac')return c.match(/.{2}/g).join(':');
 if(['imei','iccid'].includes(kind))return c;
 if(kind==='mobile')return c.slice(-10);
 if(kind==='host')return v.toUpperCase();
 return v.slice(0,200);
}
/** The key a unique value is compared by, across every asset of the register. */
export const identKey=(kind,value)=>{const c=compact(value);return c?`${kind==='text'?'ID':kind.toUpperCase()}:${kind==='mobile'?c.slice(-10):c}`:'';};

/** Reads the identification typed for a category: tidy values, the unique keys, and what is missing or wrong. */
export function readIdent(category,input={},{required=true}={}){
 const p=profileOf(category),ident={},keys=[],errors=[],missing=[];
 for(const field of p.fields){
  if(!KINDS.has(field.kind))continue;
  const raw=input?.[field.key],error=valueError(field.kind,raw);
  if(error){errors.push(`${field.label}: ${error}`);continue;}
  const v=tidy(field.kind,raw);
  if(!v){if(field.req&&required)missing.push(field.label);continue;}
  ident[field.key]=v;if(field.unique)keys.push(identKey(field.kind,v));
 }
 return {profile:p,ident,keys,errors,missing};
}
/** The accessories given: the names ticked, each with its serial when it has one. */
export function readAccessories(list){
 if(list==null)return [];if(!Array.isArray(list)||list.length>MAX_ACCESSORIES)throw new Error(`At most ${MAX_ACCESSORIES} accessories`);
 const out=[],seen=new Set();
 for(const a of list){const name=plain(a?.name).slice(0,80);if(!name)continue;if(seen.has(name.toLowerCase()))continue;seen.add(name.toLowerCase());out.push({name,serial:plain(a?.serial).slice(0,120)});}
 return out;
}
/** A JPEG, PNG or (signed copy) PDF, read from its first bytes, never from the name. */
export function fileType(bytes,{pdf=false}={}){
 if(bytes.length>3&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff)return 'image/jpeg';
 if(bytes.length>8&&bytes[0]===0x89&&bytes[1]===0x50&&bytes[2]===0x4e&&bytes[3]===0x47)return 'image/png';
 if(pdf&&bytes.length>4&&bytes.subarray(0,5).toString('latin1')==='%PDF-')return 'application/pdf';
 return '';
}
/** Every value of an asset that a search can find it by, in capitals with spaces, colons and dashes left out. */
export function searchText(parts){return parts.flat().map(v=>String(v??'')).join(' ').toUpperCase().replace(/[^A-Z0-9]/g,'');}
