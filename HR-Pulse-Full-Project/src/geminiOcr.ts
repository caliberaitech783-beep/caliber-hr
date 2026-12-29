import {API,clearSession} from './api';
export type AadhaarDetails={name:string;dob:string;gender:string;uid:string;address:string;relationName:string};
export type DrivingLicenceClass={code:string;issuedBy:string;dateOfIssue:string;vehicleCategory:string;badgeNumber:string;badgeIssuedDate:string;badgeIssuedBy:string};
export type DrivingLicenceDetails={name:string;dob:string;licenceNumber:string;classDetails:DrivingLicenceClass[];issueDate:string;validUptoTR:string;validUptoNT:string;validUpto:string[]};
/** The picture as the reader takes it: a PDF as it is (up to 1.3 MB), an image as a JPEG of 1.3 MB at most. Also what the employee form keeps (PersonScans.tsx). */
export async function prepareImage(file:File):Promise<Blob>{
 if(file.type==='application/pdf'||/\.pdf$/i.test(file.name)){
  if(file.size>1_300_000)throw new Error('Use an Aadhaar PDF smaller than 1.3 MB, or upload clear JPG/PNG images of its pages.');
  return new Blob([file],{type:'application/pdf'});
 }
 if(file.size>20_000_000)throw new Error('Use an Aadhaar image smaller than 20 MB.');
 const bitmap=await createImageBitmap(file);
 try{
  const canvas=document.createElement('canvas'),context=canvas.getContext('2d');
  if(!context)throw new Error('Could not prepare this image. Please use a JPG or PNG.');
  for(const maxSide of [2200,1800,1400]){
   const scale=Math.min(1,maxSide/Math.max(bitmap.width,bitmap.height));canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
   context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(bitmap,0,0,canvas.width,canvas.height);
   const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error('Could not prepare image')),'image/jpeg',.9));
   if(blob.size<=1_300_000)return blob;
  }
  throw new Error('This image is too large to scan. Please crop to the Aadhaar card and retry.');
 }finally{bitmap.close();}
}
export async function readGeminiAadhaar(file:File,grant:string):Promise<AadhaarDetails>{
 const image=await prepareImage(file),content=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(new Error('Could not read image'));reader.readAsDataURL(image);});
 let response:Response;
 try{response=await fetch(API+'/api/aadhaar/scan',{method:'POST',headers:{Authorization:'Bearer '+grant,'Content-Type':'application/json'},body:JSON.stringify({mime:image.type,content}),signal:AbortSignal.timeout(60000)});}catch{throw new Error('The scan could not finish. Check your connection and retry. (GEMINI_CONNECTION)');}
 const result=await response.json();
 if(!response.ok){if(response.status===401){clearSession();window.dispatchEvent(new Event('hr-session-expired'));}throw new Error(result.error||'The Aadhaar scan failed. Please retry.');}
 if(!result.details||['name','dob','gender','uid','address','relationName'].some(key=>typeof result.details[key]!=='string'))throw new Error('The reader returned an invalid result. Please retry.');
 return result.details;
}
export async function readGeminiDrivingLicence(files:[File] | [File,File],grant:string):Promise<DrivingLicenceDetails>{
 const images=await Promise.all(files.map(async file=>{const image=await prepareImage(file),content=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(new Error('Could not read image'));reader.readAsDataURL(image);});return {mime:image.type,content};}));
 let response:Response;try{response=await fetch(API+'/api/aadhaar/scan',{method:'POST',headers:{Authorization:'Bearer '+grant,'Content-Type':'application/json'},body:JSON.stringify({document:'drivingLicence',complete:files.length===1,images}),signal:AbortSignal.timeout(60000)});}catch{throw new Error('The driving licence scan could not finish. Check your connection and retry.');}
 const result=await response.json();if(!response.ok)throw new Error(result.error||'The driving licence scan failed. Please retry.');
 const details=result.details;if(!details||typeof details.name!=='string'||typeof details.dob!=='string'||typeof details.licenceNumber!=='string'||!Array.isArray(details.classDetails)||typeof details.issueDate!=='string'||!Array.isArray(details.validUpto))throw new Error('The reader returned an invalid driving licence result. Please retry.');
 // An older server sends only an unlabelled list. Its order does not say which date is TR or NT, so leave both blank for HR to type.
 const label=(value:unknown)=>typeof value==='string'?value:'';
 return {...details,validUptoTR:label(details.validUptoTR),validUptoNT:label(details.validUptoNT)};
}
