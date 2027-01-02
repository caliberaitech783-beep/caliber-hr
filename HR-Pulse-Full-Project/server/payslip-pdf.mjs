/**
 * The payslip as an A4 PDF, locked by a password (the employee's PAN), for Telegram and download.
 * Dependency-free: Helvetica (WinAnsi, so "Rs." for the rupee sign and English labels only), Caliber colours, the
 * attendance strip and the verification QR as vector boxes. The lock is the PDF Standard security handler, revision 3,
 * RC4 128-bit, which every PDF reader opens; the owner password is random, so nobody can lift the lock.
 * server/payslip-pdf.test.mjs checks the layout text and the lock.
 */
import {createHash,randomBytes} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {qrMatrix} from './qr.mjs';
import {amount as money,monthName,rupeesInWords,slipQrText} from './payslip-text.mjs';

const W=595.28,H=841.89,M=36,CW=W-2*M;
const C={purple:[0.322,0.18,0.565],deep:[0.231,0.122,0.42],magenta:[0.698,0.227,0.498],green:[0.184,0.49,0.196],tint:[0.957,0.933,0.98],line:[0.894,0.851,0.937],
  grey:[0.47,0.44,0.5],text:[0.11,0.106,0.133],white:[1,1,1]};
const TONE={p:[[0.882,0.961,0.933],[0.031,0.314,0.255]],hd:[[0.98,0.933,0.855],[0.388,0.22,0.024]],leave:[[0.902,0.945,0.984],[0.047,0.267,0.486]],
  off:[[0.945,0.937,0.91],[0.267,0.267,0.255]],a:[[0.988,0.922,0.922],[0.475,0.122,0.122]],check:[[0.933,0.929,0.996],[0.235,0.204,0.537]],none:[[1,1,1],[0.6,0.58,0.64]]};
const CODE_TONE={P:'p','P*':'p',HD:'hd',PL:'leave',L:'a',CO:'leave',OD:'leave',VTC:'off',PH:'off',WO:'off',A:'a',MP:'a'};
const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
const dmy=d=>/^\d{4}-\d{2}-\d{2}$/.test(d||'')?d.slice(8)+'-'+d.slice(5,7)+'-'+d.slice(0,4):(d||'');

/** WinAnsi text: the rupee sign becomes "Rs.", dashes and arrows plain ASCII, anything else outside Latin-1 "?". */
const ascii=s=>String(s??'').replace(/₹/g,'Rs. ').replace(/[–—]/g,'-').replace(/›/g,'>').replace(/[’‘]/g,"'").replace(/[“”]/g,'"').replace(/[^\x20-\xff]/g,'?');
const esc=s=>ascii(s).replace(/\\/g,'\\\\').replace(/\(/g,'\\(').replace(/\)/g,'\\)');
/** Helvetica advance widths (per 1000) of the common characters, for right-aligned amounts. */
function textWidth(s,size,bold){
  let w=0;
  for(const ch of ascii(s)){
    if(/[0-9]/.test(ch))w+=556;else if(ch===' '||ch===','||ch==='.'||ch==='/'||ch==='|')w+=278;else if(ch==='-')w+=333;
    else if(/[A-Z]/.test(ch))w+=bold?722:667;else if(/[mw]/.test(ch))w+=833;else if(/[ijlft]/.test(ch))w+=250;else w+=bold?590:530;
  }
  return w*size/1000;
}

/** Draws the page; returns the content stream. */
export function payslipContent(slip){
  const ops=[];
  const rgb=(c,stroke=false)=>c.map(v=>v.toFixed(3)).join(' ')+(stroke?' RG':' rg');
  const box=(x,y,w,h,fill,stroke)=>{if(fill)ops.push(rgb(fill));if(stroke)ops.push(rgb(stroke,true),'0.6 w');ops.push(`${x.toFixed(2)} ${(H-y-h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re ${fill&&stroke?'B':fill?'f':'S'}`);};
  const hline=(x,y,w,c=C.line,t=0.6)=>ops.push(rgb(c,true),`${t} w`,`${x.toFixed(2)} ${(H-y).toFixed(2)} m ${(x+w).toFixed(2)} ${(H-y).toFixed(2)} l S`);
  const text=(x,y,s,size=9,{bold=false,color=C.text,align='left'}={})=>{
    const tx=align==='right'?x-textWidth(s,size,bold):align==='center'?x-textWidth(s,size,bold)/2:x;
    ops.push(rgb(color),`BT /${bold?'F2':'F1'} ${size} Tf ${tx.toFixed(2)} ${(H-y).toFixed(2)} Td (${esc(s)}) Tj ET`);
  };
  const e=slip.employee,st=slip.statutory||{},att=slip.attendance,er=slip.employer,ytd=slip.ytd;
  let y=M;
  text(M,y+22,'CALIBER',26,{bold:true,color:C.purple});
  text(M+2,y+33,'Unearthing Possibilities',7.5,{color:C.green});
  text(M,y+46,'Caliber Mining & Logistics Ltd.',9.5,{bold:true,color:C.deep});
  text(W-M,y+20,'PAYSLIP',16,{bold:true,color:C.purple,align:'right'});
  text(W-M,y+33,monthName(slip.month),9,{color:C.green,align:'right'});
  y+=58;
  box(M,y,CW*0.55,4,C.purple);box(M+CW*0.55,y,CW*0.3,4,C.magenta);box(M+CW*0.85,y,CW*0.15,4,C.green);
  y+=16;
  const col=CW/3,cell=(i,label,value,sub)=>{const x=M+(i%3)*col,yy=y+Math.floor(i/3)*34;text(x,yy+8,label,7,{color:C.purple});text(x,yy+20,value||'-',9.5);if(sub)text(x,yy+30,sub,7,{color:C.grey});};
  cell(0,'Employee',e.name,e.code);
  cell(1,'Designation',e.designation,[e.department,e.site].filter(Boolean).join(' - '));
  cell(2,'Date of joining',dmy(st.joiningDate),'Pay period '+monthName(slip.month));
  cell(3,'UAN / PF No.',st.uan,st.pfNo||'PF No. not recorded');
  cell(4,'PAN / ESIC No.',st.pan,st.esicNo||'ESIC No. not recorded');
  cell(5,'Bank',[st.bank,st.account].filter(Boolean).join(' - '),st.ifsc?'IFSC '+st.ifsc:'');
  y+=72;hline(M,y,CW);y+=10;
  const chips=[['Month days',slip.days],['Paid days',slip.paidDays],['LOP',Math.max(0,slip.days-slip.paidDays)],['PH / WO',att?att.counts.ph+att.counts.wo:'-'],...(slip.hours?[['OT hours',slip.hours]]:[])];
  const cw=(CW-4*6)/5;
  chips.forEach(([label,value],i)=>{const x=M+i*(cw+6);box(x,y,cw,30,C.tint);text(x+7,y+10,label,7,{color:C.purple});text(x+7,y+24,String(value),12,{bold:true,color:C.deep});});
  y+=40;
  if(att){
    text(M,y+6,'Attendance (from the Final Report)',7,{color:C.purple});y+=11;
    const per=Math.ceil(att.days.length/2),bw=(CW-(per-1)*2)/per;
    att.days.forEach((d,i)=>{
      const x=M+(i%per)*(bw+2),yy=y+Math.floor(i/per)*24,[fill,ink]=TONE[d.code?CODE_TONE[d.code]||'check':'none'];
      box(x,yy,bw,22,fill,d.code?null:C.line);
      text(x+bw/2,yy+9,String(Number(d.date.slice(8))),6.5,{color:ink,align:'center'});text(x+bw/2,yy+18,d.code||'-',6.5,{bold:true,color:ink,align:'center'});
    });
    y+=50;
    const legend=[['present','P present'],['half','HD half day'],['leave','PL / CO paid leave'],['unpaidLeave','L leave not paid'],['vtc','VTC training (not paid)'],['ph','PH holiday'],['wo','WO weekly off'],['absent','A absent'],['check','DO / HM to check'],['notLocked','Not locked']]
      .filter(([k])=>att.counts[k]).map(([k,l])=>l+' '+att.counts[k]).join('   ');
    text(M,y+6,legend,7,{color:C.grey});
    const absent=att.days.filter(d=>d.code==='A'||d.code==='MP').map(d=>Number(d.date.slice(8)));
    if(absent.length)text(W-M,y+6,'Absent on '+absent.join(', ')+' '+monthName(slip.month),7,{color:TONE.a[1],align:'right'});
    y+=12;
  }
  hline(M,y,CW);y+=8;
  const half=(CW-24)/2,rows=(x,top,title,list,total,rate)=>{
    let yy=top;text(x,yy+8,title,7,{color:C.purple});if(rate)text(x+half-70,yy+8,'Rate',7,{color:C.purple,align:'right'});text(x+half,yy+8,'Amount',7,{color:C.purple,align:'right'});yy+=12;
    for(const [label,value,r] of list){text(x,yy+9,label,8.5);if(rate)text(x+half-70,yy+9,r??'-',7,{color:C.grey,align:'right'});text(x+half,yy+9,money(value),8.5,{align:'right'});yy+=13;}
    hline(x,yy+2,half,C.purple);text(x,yy+13,total[0],8.5,{bold:true,color:C.deep});text(x+half,yy+13,money(total[1]),8.5,{bold:true,color:C.deep,align:'right'});
    return yy+18;
  };
  const rates=slip.rates||{};
  // Salary Head Master lines (head_<CODE>) follow the fixed ones, by their names.
  // OT is not calculated for now: an Overtime line of 0 (slips finalized before) is not printed; a paid one stays.
  const withHeads=(list,amounts)=>[...list.filter(([k])=>k in amounts&&(k!=='overtime'||amounts[k]>0)),...Object.keys(amounts).filter(k=>k.startsWith('head_'))
    .map(k=>[k,slip.salaryHeads?.lines?.find(l=>'head_'+l.code===k)?.name||k.slice(5)])];
  // LPC (lpc-rule.mjs): Basic is the EARNED BASIC, LPC days × wage rate; the rest is Performance incentive.
  const lpc=slip.lpc;
  const EARN=withHeads([['basic',lpc?'Earned basic (LPC)':'Basic'],['performanceIncentive','Performance incentive'],['hra','HRA'],['fixedAllowance','Other fixed'],['allowance','Additional'],['overtime','Overtime'],['bonus','Bonus'],['incentive','Incentive'],['paidTraining','Paid training'],['incrementArrear','Increment arrear'],['otherAllowance','B-Other allowance'],['otherIncome','Other income'],['arrear','Arrear'],['exGratia','Ex-gratia']],slip.earnings);
  const DED=withHeads([['pf','Employee PF'],['esic','Employee ESIC'],['pt','Professional tax'],['tds','TDS'],['deduction','Other deduction'],['salaryAdvance','Salary advance'],['loanRecovery','Loan / advance'],['mess','Food (mess)']],slip.deductions);
  const left=rows(M,y,'Earnings',EARN.map(([k,l])=>[l,slip.earnings[k],lpc&&k==='basic'?lpc.lpcDays+' d x '+Number(lpc.rate).toLocaleString('en-IN'):lpc&&k==='performanceIncentive'?'-':k in rates?Number(rates[k]).toLocaleString('en-IN'):k==='overtime'&&slip.hours?slip.hours+' h':k==='paidTraining'&&slip.paidTraining?.days?slip.paidTraining.days+' d':'-']),['Gross',slip.gross],true);
  const right=rows(M+half+24,y,'Deductions',DED.map(([k,l])=>[l,slip.deductions[k]]),['Total',slip.withheld],false);
  y=Math.max(left,right)+6;
  box(M,y,CW,46,C.tint);box(M,y,CW,2,C.purple);
  text(M+10,y+13,'Net pay',7.5,{color:C.purple});text(M+10,y+31,'Rs. '+money(slip.net),18,{bold:true,color:C.purple});
  text(M+10,y+41,rupeesInWords(slip.net),7,{color:C.green});
  y+=56;
  if(er||ytd){
    const top=y;let l=top,r=top;
    if(er)l=rows(M,top,'Employer cost (CTC)',[['Gross',slip.gross],['Employer PF',er.pf],...(er.esic?[['Employer ESIC 3.25%',er.esic]]:[]),['Gratuity 4.81%',er.gratuity]],['Monthly CTC',er.ctc],false);
    if(ytd)r=rows(M+half+24,top,`Year to date (${MONTHS[Number(ytd.from.slice(5))-1].slice(0,3)} ${ytd.from.slice(0,4)} - ${MONTHS[Number(ytd.to.slice(5))-1].slice(0,3)} ${ytd.to.slice(0,4)})`,
      [['Gross',ytd.gross],['PF',ytd.pf],...(ytd.esic?[['ESIC',ytd.esic]]:[]),['Professional tax',ytd.pt],['TDS',ytd.tds]],['Net pay',ytd.net],false);
    y=Math.max(l,r)+4;
  }
  hline(M,y,CW);y+=10;
  const qrSize=86;
  if(slip.verifyCode&&slip.ref){
    const {modules}=qrMatrix(slipQrText(slip)),n=modules.length+8,u=qrSize/n,x0=W-M-qrSize;
    box(x0,y,qrSize,qrSize,C.white,C.line);ops.push(rgb(C.deep));
    modules.forEach((row,j)=>row.forEach((dark,i)=>{if(dark)ops.push(`${(x0+(i+4)*u).toFixed(2)} ${(H-y-(j+5)*u).toFixed(2)} ${u.toFixed(3)} ${u.toFixed(3)} re`);}));
    ops.push('f');
    text(x0+qrSize/2,y+qrSize+9,'Scan to verify',7,{color:C.purple,align:'center'});
  }
  // A payslip read from the Pulse-II salary sheet (sheet-payslips.mjs) names the sheet, and says when it is not approved.
  const sheet=slip.sheet;
  const foot=['Computer-generated payslip; no signature required.','Ref '+(slip.ref||'')+(slip.issuedAt?' - Issued '+new Date(slip.issuedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):'')];
  if(slip.verifyCode)foot.push('Verification code '+slip.verifyCode.slice(0,5)+'-'+slip.verifyCode.slice(5)+'. Caliber HR confirms it under Payroll > Verify a payslip.');
  if(sheet)foot.push(`From salary sheet ${sheet.calcNo} of Salary Processing (${sheet.stage}).`);
  if(sheet&&!sheet.approved)foot.push('PROVISIONAL: the salary sheet is not approved by the Directors yet, so these figures can change.');
  if(slip.signature)foot.push('Digitally signed by Caliber HR (HR Pulse) - signature '+slip.signature.slice(0,16).toUpperCase());
  foot.push('This PDF opens with the employee\'s PAN number (capital letters).');
  foot.forEach((s,i)=>{const signed=s.startsWith('Digitally signed');text(M,y+12+i*11,s,7,{color:signed?C.green:C.grey,bold:signed});});
  return ops.join('\n');
}

/* ---- PDF Standard security handler, revision 3 (RC4 128-bit) ---- */
const PAD=Buffer.from('28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A','hex');
const md5=(...parts)=>createHash('md5').update(Buffer.concat(parts)).digest();
function rc4(key,data){
  const s=Array.from({length:256},(_,i)=>i);
  for(let i=0,j=0;i<256;i++){j=(j+s[i]+key[i%key.length])&255;[s[i],s[j]]=[s[j],s[i]];}
  const out=Buffer.alloc(data.length);
  for(let k=0,i=0,j=0;k<data.length;k++){i=(i+1)&255;j=(j+s[i])&255;[s[i],s[j]]=[s[j],s[i]];out[k]=data[k]^s[(s[i]+s[j])&255];}
  return out;
}
const padded=pw=>Buffer.concat([Buffer.from(String(pw),'latin1'),PAD]).subarray(0,32);
const rc4Rounds=(key,data)=>{let out=rc4(key,data);for(let i=1;i<=19;i++)out=rc4(Buffer.from(key.map(b=>b^i)),out);return out;};
/** O, U and the file key for a user password; P = -4 (print and copy allowed once opened). */
export function pdfLock(userPassword,ownerPassword,id,P=-4){
  let ok=md5(padded(ownerPassword));for(let i=0;i<50;i++)ok=md5(ok);
  const O=rc4Rounds(ok,padded(userPassword));
  const p=Buffer.alloc(4);p.writeInt32LE(P);
  let key=md5(padded(userPassword),O,p,id);for(let i=0;i<50;i++)key=md5(key.subarray(0,16));key=key.subarray(0,16);
  const U=Buffer.concat([rc4Rounds(key,md5(PAD,id)),Buffer.alloc(16)]);
  return {O,U,P,key};
}
const objectKey=(key,num)=>md5(key,Buffer.from([num&255,(num>>8)&255,(num>>16)&255,0,0])).subarray(0,16);
export const encryptStream=(key,num,data)=>rc4(objectKey(key,num),data);

/** The payslip PDF. password: the employee's PAN (the PDF opens only with it). Without a password it is not locked (tests). */
export function payslipPdf(slip,{password}={}){
  const content=deflateSync(Buffer.from(payslipContent(slip),'latin1'));
  const id=randomBytes(16);
  const lock=password?pdfLock(String(password).toUpperCase(),randomBytes(16).toString('hex'),id):null;
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>`,
    null,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  ];
  const chunks=[Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n','latin1')],offsets=[];
  let at=chunks[0].length;
  const push=b=>{chunks.push(b);at+=b.length;};
  objects.forEach((o,i)=>{
    offsets.push(at);
    if(o!==null){push(Buffer.from(`${i+1} 0 obj\n${o}\nendobj\n`,'latin1'));return;}
    const data=lock?encryptStream(lock.key,i+1,content):content;
    push(Buffer.from(`${i+1} 0 obj\n<< /Length ${data.length} /Filter /FlateDecode >>\nstream\n`,'latin1'));push(data);push(Buffer.from('\nendstream\nendobj\n','latin1'));
  });
  let encrypt='';
  if(lock){
    offsets.push(at);
    const n=objects.length+1;
    push(Buffer.from(`${n} 0 obj\n<< /Filter /Standard /V 2 /R 3 /Length 128 /O <${lock.O.toString('hex')}> /U <${lock.U.toString('hex')}> /P ${lock.P} >>\nendobj\n`,'latin1'));
    encrypt=` /Encrypt ${n} 0 R`;
  }
  const xref=at,count=offsets.length+1;
  push(Buffer.from(`xref\n0 ${count}\n0000000000 65535 f \n${offsets.map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')}trailer\n<< /Size ${count} /Root 1 0 R${encrypt} /ID [<${id.toString('hex')}> <${id.toString('hex')}>] >>\nstartxref\n${xref}\n%%EOF\n`,'latin1'));
  return Buffer.concat(chunks);
}
