/* The signature and the company seal of bulk letters: uploaded once, put on many letters, so each is kept small. */
const open=(file:File)=>new Promise<string>((done,bad)=>{const r=new FileReader();r.onload=()=>done(String(r.result));r.onerror=()=>bad(new Error('The picture could not be read.'));r.readAsDataURL(file);});
const LIMIT=120_000; // characters of the picture as it is sent
export async function readPicture(file:File):Promise<string>{
 if(!/^image\/(png|jpeg)$/.test(file.type))throw new Error('Choose a PNG or JPG picture.');
 if(file.size>8_000_000)throw new Error('Choose a picture smaller than 8 MB.');
 const data=await open(file);if(data.length<=LIMIT)return data;
 const image=new Image();
 await new Promise<void>((done,bad)=>{image.onload=()=>done();image.onerror=()=>bad(new Error('The picture could not be read.'));image.src=data;});
 for(const width of [700,450,300]){ // the letter prints it far smaller than this
  const k=Math.min(1,width/image.width),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.width*k));canvas.height=Math.max(1,Math.round(image.height*k));
  const draw=canvas.getContext('2d')!;draw.drawImage(image,0,0,canvas.width,canvas.height);
  const png=canvas.toDataURL('image/png');if(png.length<=LIMIT)return png;
  if(file.type==='image/jpeg'){const jpg=canvas.toDataURL('image/jpeg',.85);if(jpg.length<=LIMIT)return jpg;}
 }
 throw new Error('This picture is too detailed. Crop it to the signature or seal alone.');
}
/** A letter with its pictures named, not carried: the server puts them back (server/letters.mjs, 'bulk'). */
export function withoutPictures<T extends Record<string,unknown>>(record:T,pictures:{signature:string;seal:string}):T{
 const light=(words:unknown)=>(['signature','seal'] as const).reduce((w,k)=>pictures[k]?w.replace(pictures[k],`hr-picture-${k}`):w,String(words??''));
 const html=record.html as {employee:string;office:string},details=record.details as Record<string,unknown>;
 return {...record,letterHtml:undefined,html:{employee:light(html.employee),office:light(html.office)},details:{...details,signatureImg:light(details.signatureImg),sealImg:light(details.sealImg)}};
}
