/* Minimal dependency-free PDF writer (Helvetica, A4 landscape) for the vehicle-trial batch sheet.
   Enough for headings, text lines and a simple ruled table with automatic page breaks. */
import {inflateSync, deflateSync} from 'node:zlib';

const W=841.89,H=595.28,M=36;
const esc=s=>String(s??'').replace(/[^\x20-\x7e]/g,c=>({'–':'-','—':'-','’':"'",'‘':"'",'“':'"','”':'"','₹':'Rs.','·':'-'}[c]||'?')).replace(/\\/g,'\\\\').replace(/\(/g,'\\(').replace(/\)/g,'\\)');
const width=(s,size)=>String(s??'').length*size*0.52;   /* average Helvetica glyph width */
function fit(s,size,max){s=String(s??'');if(width(s,size)<=max)return s;while(s.length>1&&width(s+'…',size)>max)s=s.slice(0,-1);return s+'…';}

/* A PNG for a PDF image: 8-bit RGB or RGBA, not interlaced (the logos in assets/). Returns the RGB pixels and, for RGBA,
   the alpha channel, each deflated for a FlateDecode stream; the alpha becomes the image's soft mask (transparency). */
export function readPng(buffer){
 const png=Buffer.from(buffer);
 if(png.length<33||png.readUInt32BE(0)!==0x89504e47||png.readUInt32BE(4)!==0x0d0a1a0a)throw new Error('Not a PNG image');
 let at=8,header=null;const data=[];
 while(at+8<=png.length){const length=png.readUInt32BE(at),type=png.toString('latin1',at+4,at+8),body=png.subarray(at+8,at+8+length);
  if(type==='IHDR')header={width:body.readUInt32BE(0),height:body.readUInt32BE(4),depth:body[8],colour:body[9],interlace:body[12]};
  else if(type==='IDAT')data.push(body);else if(type==='IEND')break;
  at+=12+length;}
 if(!header||header.depth!==8||![2,6].includes(header.colour)||header.interlace)throw new Error('Only 8-bit RGB / RGBA PNG images without interlace are supported');
 const {width:w,height:h}=header,bpp=header.colour===6?4:3,stride=w*bpp,raw=inflateSync(Buffer.concat(data)),pixels=Buffer.alloc(stride*h);
 for(let row=0;row<h;row++){
  const filter=raw[row*(stride+1)],line=raw.subarray(row*(stride+1)+1,(row+1)*(stride+1)),out=row*stride,prev=row?out-stride:-1;
  for(let i=0;i<stride;i++){
   const a=i>=bpp?pixels[out+i-bpp]:0,b=prev>=0?pixels[prev+i]:0,c=i>=bpp&&prev>=0?pixels[prev+i-bpp]:0;
   let v=line[i];
   if(filter===1)v+=a;else if(filter===2)v+=b;else if(filter===3)v+=(a+b)>>1;
   else if(filter===4){const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);v+=pa<=pb&&pa<=pc?a:pb<=pc?b:c;}
   else if(filter!==0)throw new Error('Bad PNG filter');
   pixels[out+i]=v&255;}}
 const rgb=Buffer.alloc(w*h*3),alpha=bpp===4?Buffer.alloc(w*h):null;
 for(let p=0;p<w*h;p++){pixels.copy(rgb,p*3,p*bpp,p*bpp+3);if(alpha)alpha[p]=pixels[p*bpp+3];}
 return {width:w,height:h,rgb:deflateSync(rgb),alpha:alpha&&deflateSync(alpha)};
}

/* sections: several tables, each starting on a new page (one payslip per employee); without it, the one table given.
   logos: [{png, height}] drawn side by side at the top right of every page (the company logo on payslips).
   letterhead: [{text, bold}] lines under the logos, in one block that ends at the right margin (company name and address). */
export function buildPdf({title='',subtitle=[],columns=[],rows=[],footer='',sections=null,logos=[],letterhead=[]}){
 const images=logos.map((l,i)=>({...readPng(l.png),name:'Im'+(i+1),h:l.height||30}));
 const pages=[];let ops=[],y=H-M;
 const text=(x,yy,s,size=9,bold=false)=>{ops.push(`BT /${bold?'F2':'F1'} ${size} Tf ${x.toFixed(1)} ${yy.toFixed(1)} Td (${esc(s)}) Tj ET`);};
 const line=(x1,y1,x2,y2)=>{ops.push(`${x1.toFixed(1)} ${y1.toFixed(1)} m ${x2.toFixed(1)} ${y2.toFixed(1)} l S`);};
 const drawLogos=()=>{let x=W-M;for(const im of [...images].reverse()){const w=im.width*im.h/im.height;x-=w;
  ops.push(`q ${w.toFixed(2)} 0 0 ${im.h.toFixed(2)} ${x.toFixed(2)} ${(H-M-im.h+6).toFixed(2)} cm /${im.name} Do Q`);x-=8;}};
 const LH=8.5,headTop=H-M+6-Math.max(0,...images.map(im=>im.h))-4;
 /* The block starts where its longest line (Helvetica width, estimated a little wide) still ends inside the margin. */
 const headLeft=W-M-Math.max(0,...letterhead.map(l=>String(l.text).length*(l.bold?8:7)*0.55));
 const drawLetterhead=()=>letterhead.forEach((l,i)=>text(headLeft,headTop-8-i*LH,l.text,l.bold?8:7,Boolean(l.bold)));
 const headBottom=headTop-8-(letterhead.length-1)*LH-6;
 const rowH=16;
 const flush=()=>{if(footer)text(M,M-14,footer,7);text(W-M-60,M-14,`Page ${pages.length+1}`,7);pages.push(ops.join('\n'));ops=[];y=H-M;};
 for(const section of sections||[{title,subtitle,columns,rows}]){
  const total=section.columns.reduce((a,c)=>a+c.width,0),scale=(W-2*M)/total,cols=section.columns.map(c=>({...c,width:c.width*scale}));
  const header=()=>{drawLogos();drawLetterhead();text(M,y-14,section.title,14,true);y-=22;for(const s of section.subtitle||[]){text(M,y-10,s,9);y-=13;}y-=6;
   /* The logos are taller than the title block: start the table below them. */
   if(images.length)y=Math.min(y,H-M-Math.max(...images.map(im=>im.h))-2);
   if(letterhead.length)y=Math.min(y,headBottom);
   let x=M;line(M,y,W-M,y);for(const c of cols){text(x+3,y-11,c.label,8,true);x+=c.width;}y-=rowH;line(M,y,W-M,y);};
  header();
  for(const r of section.rows){if(y-rowH<M+10){flush();header();}let x=M;for(let i=0;i<cols.length;i++){text(x+3,y-11,fit(r[i],8,cols[i].width-6),8);x+=cols[i].width;}y-=rowH;line(M,y,W-M,y);}
  if(!section.rows.length){text(M,y-12,'No rows',9);}
  flush();
 }
 const objects=[];const add=s=>{objects.push(s);return objects.length;};
 const stream=(dict,data)=>`<< ${dict} /Length ${data.length} >>\nstream\n${data.toString('latin1')}\nendstream`;
 const f1=add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'),f2=add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
 const xobjects=images.map(im=>{
  const mask=im.alpha?add(stream(`/Type /XObject /Subtype /Image /Width ${im.width} /Height ${im.height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode`,im.alpha)):0;
  return `/${im.name} ${add(stream(`/Type /XObject /Subtype /Image /Width ${im.width} /Height ${im.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode${mask?` /SMask ${mask} 0 R`:''}`,im.rgb))} 0 R`;});
 const resources=`/Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >>${xobjects.length?` /XObject << ${xobjects.join(' ')} >>`:''}`;
 const pagesId=objects.length+1+pages.length*2;const pageIds=[];
 for(const content of pages){const data=Buffer.from(content,'latin1');const c=add(`<< /Length ${data.length} >>\nstream\n${content}\nendstream`);const p=add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${W} ${H}] /Contents ${c} 0 R /Resources << ${resources} >> >>`);pageIds.push(p);}
 const pg=add(`<< /Type /Pages /Kids [${pageIds.map(i=>i+' 0 R').join(' ')}] /Count ${pageIds.length} >>`);if(pg!==pagesId)throw new Error('pdf object numbering');
 const cat=add(`<< /Type /Catalog /Pages ${pg} 0 R >>`);
 let out='%PDF-1.4\n';const offsets=[];
 objects.forEach((o,i)=>{offsets.push(Buffer.byteLength(out,'latin1'));out+=`${i+1} 0 obj\n${o}\nendobj\n`;});
 const xref=Buffer.byteLength(out,'latin1');
 out+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n${offsets.map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')}trailer\n<< /Size ${objects.length+1} /Root ${cat} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
 return Buffer.from(out,'latin1');
}
