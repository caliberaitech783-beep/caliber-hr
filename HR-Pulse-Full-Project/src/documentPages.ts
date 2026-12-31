/* Document Checklist › Upload documents (DocumentIntake.tsx): the pages of the files chosen, what the reader says of
   them, and the file each document is kept as. Rules of 31 Dec 2026, docs/Document-Scanner-Preview.html. */
import {api} from './api';
import {jpegFile} from './bulkDocuments';

export const LEAVE_OUT='Leave out';
export const MAX_PAGES=40;
const PAGES_PER_CALL=4,PAGE_BYTES=700_000,FILE_BYTES=1_900_000;
export type PageDetails={name?:string;dob?:string;uid?:string;address?:string;relationName?:string;pan?:string;licenceNumber?:string;issueDate?:string;validUptoTR?:string;validUptoNT?:string};
/** name: the checklist's name it is saved under, LEAVE_OUT, or '' while nobody has said. */
export type Page={id:number;blob:Blob;url:string;/** it came as a JPG or PNG, so it may be the photo */picture:boolean;name:string;side:string;holder:string;other:boolean;same:boolean;details:PageDetails;/** what an unsure page looks like */guess:string;turn:number;unread:string};

/* The checklist's name → the kind it is kept as (server/person-scans.mjs CHECKLIST_OF; the test compares the two). */
export const KIND_OF:Record<string,string>={'Aadhaar (masked display)':'AADHAAR','Driving licence':'DL_COMPLETE','Bank proof / cancelled cheque':'PASSBOOK','Candidate photo':'PHOTO',PAN:'PAN',
  'Education certificates':'EDUCATION','Previous employment / experience proof':'EMPLOYMENT','UAN / PF details':'UAN_PF','ESIC details':'ESIC','VTC certificate':'VTC','Medical fitness certificate':'MEDICAL',
  'Driving licence check consent':'DL_CONSENT','Operator competency certificate':'COMPETENCY','Address proof':'ADDRESS','Police verification':'POLICE','Self declaration form':'SELF_DECLARATION'};
/** One side of a licence alone is kept as that side, so the form still asks for the other. */
export const kindFor=(name:string,pages:Pick<Page,'side'>[])=>name==='Driving licence'&&pages.length===1&&pages[0].side!=='both'?(pages[0].side==='back'?'DL_BACK':'DL_FRONT'):KIND_OF[name];

const toJpeg=(canvas:HTMLCanvasElement,quality:number)=>new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('The page could not be prepared.')),'image/jpeg',quality));
/** A page as a JPEG small enough to read and keep; turned when HR turned it. */
async function drawn(source:CanvasImageSource,width:number,height:number,turn=0){
  const side=turn%180!==0;
  for(let longest=2000;;longest*=.8){
    const scale=Math.min(1,longest/Math.max(width,height)),canvas=document.createElement('canvas'),context=canvas.getContext('2d');
    if(!context)throw Error('The page could not be prepared.');
    const w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
    canvas.width=side?h:w;canvas.height=side?w:h;
    context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);
    context.translate(canvas.width/2,canvas.height/2);context.rotate(turn*Math.PI/180);context.drawImage(source,-w/2,-h/2,w,h);
    for(const quality of [.85,.7]){const blob=await toJpeg(canvas,quality);if(blob.size<=PAGE_BYTES||longest<900)return blob;}
  }
}
const isPdf=(file:File)=>file.type==='application/pdf'||/\.pdf$/i.test(file.name);

async function pdfBlobs(file:File,room:number){
  const pdfjs=await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc=(await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  let pdf;
  try{pdf=await pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer())}).promise;}
  catch(error){throw Error((error as Error)?.name==='PasswordException'?`${file.name} has a password. Remove the password and choose it again.`:`${file.name} could not be opened. Choose a PDF that is not damaged.`);}
  try{
    if(pdf.numPages>room)throw Error(`${file.name} has ${pdf.numPages} pages. At most ${MAX_PAGES} pages are taken at a time: split it and upload it in parts.`);
    const out:Blob[]=[];
    for(let number=1;number<=pdf.numPages;number++){
      const page=await pdf.getPage(number),size=page.getViewport({scale:1}),viewport=page.getViewport({scale:Math.min(4,2000/Math.max(size.width,size.height))}),canvas=document.createElement('canvas');
      canvas.width=Math.round(viewport.width);canvas.height=Math.round(viewport.height);
      // Print intent renders without animation frames, which pause while the tab is in the background.
      await page.render({canvas,viewport,intent:'print'}).promise;
      out.push(await drawn(canvas,canvas.width,canvas.height));
    }
    return out;
  }finally{await pdf.destroy();}
}
/** Every page of the files, in order; room: how many more pages may be taken. */
export async function pagesOf(files:File[],room=MAX_PAGES){
  const out:{blob:Blob;picture:boolean}[]=[];
  for(const file of files){
    if(isPdf(file))out.push(...(await pdfBlobs(file,room-out.length)).map(blob=>({blob,picture:false})));
    else{
      let bitmap:ImageBitmap;
      try{bitmap=await createImageBitmap(file);}catch{throw Error(`${file.name} could not be opened. Choose a PDF, JPG or PNG.`);}
      try{out.push({blob:await drawn(bitmap,bitmap.width,bitmap.height),picture:true});}finally{bitmap.close();}
    }
    if(out.length>room)throw Error(`At most ${MAX_PAGES} pages are taken at a time.`);
  }
  return out;
}

export const base64=(blob:Blob)=>new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]||'');reader.onerror=()=>reject(Error('The page could not be read.'));reader.readAsDataURL(blob);});
type Said={document:string;sure:boolean;side:string;holder:string;other:boolean;details:PageDetails};
/** What the reader's word makes of a page. An unsure page keeps no name: HR gives it. */
export function placed(page:Page,said:Said):Page{
  const next={...page,side:said.side,holder:said.holder,other:said.other,details:said.details||{},unread:'',guess:'',name:''};
  if(said.document==='Blank page')return {...next,name:LEAVE_OUT};
  if(!KIND_OF[said.document])return next;
  if(!said.sure||said.document==='Candidate photo'&&!page.picture)return {...next,guess:said.document};
  return {...next,name:said.document};
}
/** The pages read, a few at a time and in order. A group that could not be read stays for HR to name; after two such
    groups nothing more is asked. */
export async function readPages(grant:string,name:string,pages:Page[],progress:(done:number)=>void):Promise<Page[]>{
  const out:Page[]=[];let previous='',failed=0,why='';
  for(let at=0;at<pages.length;at+=PAGES_PER_CALL){
    const group=pages.slice(at,at+PAGES_PER_CALL);
    progress(at);
    if(failed<2)try{
      const answer=await api<{pages:Said[]}>(grant,'documents/read','POST',{name,previous,pages:await Promise.all(group.map(async page=>({mime:'image/jpeg',content:await base64(page.blob)})))},90_000);
      if(!Array.isArray(answer?.pages)||answer.pages.length!==group.length)throw Error('The reader gave no answer for these pages.');
      out.push(...group.map((page,index)=>placed(page,answer.pages[index])));
      previous=answer.pages[group.length-1].document;
      continue;
    }catch(error){failed++;why=(error as Error).message;}
    previous='';
    out.push(...group.map(page=>({...page,unread:why})));
  }
  return out;
}

/** A PDF of the pages, each a JPEG on a page of its own size. */
export function picturesPdf(pictures:{bytes:Uint8Array;width:number;height:number}[]){
  const parts:BlobPart[]=[],offsets:number[]=[],encode=(text:string)=>new TextEncoder().encode(text);let size=0;
  const put=(data:string|Uint8Array)=>{const bytes=typeof data==='string'?encode(data):data;parts.push(bytes as BlobPart);size+=bytes.length;};
  const object=(id:number,body:()=>void)=>{offsets[id]=size;put(`${id} 0 obj\n`);body();put('\nendobj\n');};
  put('%PDF-1.4\n');
  object(1,()=>put('<</Type/Catalog/Pages 2 0 R>>'));
  object(2,()=>put(`<</Type/Pages/Count ${pictures.length}/Kids[${pictures.map((_,index)=>`${3+index*3} 0 R`).join(' ')}]>>`));
  pictures.forEach(({bytes,width,height},index)=>{
    const id=3+index*3,scale=842/Math.max(width,height),w=(width*scale).toFixed(2),h=(height*scale).toFixed(2),draw=`q ${w} 0 0 ${h} 0 0 cm /I Do Q`;
    object(id,()=>put(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${w} ${h}]/Resources<</XObject<</I ${id+1} 0 R>>>>/Contents ${id+2} 0 R>>`));
    object(id+1,()=>{put(`<</Type/XObject/Subtype/Image/Width ${width}/Height ${height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${bytes.length}>>stream\n`);put(bytes);put('\nendstream');});
    object(id+2,()=>put(`<</Length ${draw.length}>>stream\n${draw}\nendstream`));
  });
  const start=size,count=3+pictures.length*3;
  put(`xref\n0 ${count}\n0000000000 65535 f \n${offsets.slice(1).map(offset=>String(offset).padStart(10,'0')+' 00000 n \n').join('')}trailer<</Size ${count}/Root 1 0 R>>\nstartxref\n${start}\n%%EOF`);
  return new Blob(parts,{type:'application/pdf'});
}
/** One document of its pages: one or two pages as one picture (front above back), more as a PDF. */
export async function documentFile(title:string,pages:Page[]):Promise<{name:string;blob:Blob}>{
  const blobs=await Promise.all(pages.map(async page=>{
    if(!page.turn)return page.blob;
    const bitmap=await createImageBitmap(page.blob);
    try{return await drawn(bitmap,bitmap.width,bitmap.height,page.turn);}finally{bitmap.close();}
  }));
  if(blobs.length===1)return {name:title+'.jpg',blob:blobs[0]};
  if(blobs.length===2)return {name:title+'.jpg',blob:await jpegFile(blobs,title+'.jpg',FILE_BYTES)};
  const most=Math.floor(FILE_BYTES/blobs.length)-600,pictures=[];
  for(const blob of blobs){
    const small=blob.size<=most?blob:await jpegFile([blob],'page.jpg',most),bitmap=await createImageBitmap(small);
    pictures.push({bytes:new Uint8Array(await small.arrayBuffer()),width:bitmap.width,height:bitmap.height});bitmap.close();
  }
  return {name:title+'.pdf',blob:picturesPdf(pictures)};
}
