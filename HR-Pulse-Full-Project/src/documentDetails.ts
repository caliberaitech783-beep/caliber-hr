/* The details read from the papers against what is on record (owner, 31 Dec 2026: "Fill blank boxes too: fills blank
   Aadhaar, PAN and licence details with the usual OTPs; bank stays typed by HR"; docs/Document-Scanner-Preview.html).
   - A blank box is ticked to be filled; the same value needs nothing; a different one is HR's to choose.
   - A value that cannot be right (the Aadhaar check digit, an age under 18) is shown and never filled.
   - The employee's name and the bank details are never here. */
import {fieldProblem,placeholder} from '../server/person-form-fields.mjs';
import {aadhaarCard,licenceTill} from './PersonScans';
import type {Page,PageDetails} from './documentPages';

/** What this screen uses of GET person-form. */
export type FormView={line:number|null;form:number|null;values:Record<string,string>;today:string;draft?:Record<string,string>|null;draftVersion?:number|null;draftReasons?:Record<string,string>;staleDraft?:boolean;draftBy?:string;
  waiting?:{requestedBy:string;at:string}|null;licence?:{dlNo:string;dlTillLabel:string}|null};
export type DetailRow={field:string;label:string;from:string;now:string;got:string;state:'same'|'fill'|'differ'|'wrong';why?:string};
export type LicencePlan={state:'same'|'fill'|'update';dlNo:string;dlTill:string;now:string;why?:string};
export type DetailPlan={rows:DetailRow[];licence:LicencePlan|null;notes:string[]};

const AADHAAR='Aadhaar (masked display)',LICENCE='Driving licence';
const LABELS:Record<string,string>={fatherName:'Father\'s name',dob:'Date of birth',aadhaar:'Aadhaar number',address:'Village / Address',pin:'PIN code',pan:'PAN'};
const squash=(value:string)=>value.toLowerCase().replace(/[^a-z0-9]/g,'');
export const dayWords=(iso:string)=>/^\d{4}-\d{2}-\d{2}$/.test(iso)?`${iso.slice(8)}-${iso.slice(5,7)}-${iso.slice(0,4)}`:iso;
/** The first value of each detail over the pages of one document. */
const merged=(pages:Page[])=>{const out:PageDetails={};for(const page of pages)for(const [key,value] of Object.entries(page.details) as [keyof PageDetails,string][])if(value&&!out[key])out[key]=value;return out;};
const differ=(pages:Page[],key:keyof PageDetails)=>new Set(pages.map(page=>squash(page.details[key]||'')).filter(Boolean)).size>1;

/** pages: the pages saved, each under the name HR left it. */
export function planDetails(pages:Page[],form:FormView):DetailPlan{
  const rows:DetailRow[]=[],notes:string[]=[],of=(name:string)=>pages.filter(page=>page.name===name);
  const typed={...form.values,...(form.draft||{})};
  const add=(field:string,got:string,from:string)=>{
    if(!got)return;
    const now=placeholder(typed[field])?'':String(typed[field]).trim(),same=now&&squash(now)===squash(got),why=same?'':fieldProblem(field,got,form.today);
    rows.push({field,label:LABELS[field],from,now,got,state:same?'same':why?'wrong':now?'differ':'fill',...(why?{why}:{})});
  };
  const cards=of(AADHAAR);
  if(differ(cards,'uid')||differ(cards,'dob'))notes.push('The Aadhaar pages show two different cards, so no detail was read from them. Check whose cards they are.');
  else{
    const card=merged(cards),read=aadhaarCard({name:'',gender:'',dob:card.dob||'',uid:card.uid||'',address:card.address||'',relationName:card.relationName||''});
    for(const field of ['fatherName','dob','aadhaar','address','pin'])add(field,read[field],'Aadhaar');
    if(cards.length&&!card.uid)notes.push('No full Aadhaar number could be read (it is masked or not clear). Type it in the employee form.');
  }
  const pans=of('PAN');
  if(differ(pans,'pan'))notes.push('The PAN pages show two different numbers, so none was read. Check whose cards they are.');
  else add('pan',merged(pans).pan||'','PAN');

  let licence:LicencePlan|null=null;
  const dl=merged(of(LICENCE)),dlNo=(dl.licenceNumber||'').toUpperCase().slice(0,25);
  if(differ(of(LICENCE),'licenceNumber'))notes.push('The driving licence pages show two different numbers, so none was read. Check whose licences they are.');
  else if(dlNo){
    const dlTill=licenceTill({name:'',dob:'',licenceNumber:dlNo,classDetails:[],issueDate:'',validUptoTR:dl.validUptoTR||'',validUptoNT:dl.validUptoNT||'',validUpto:[]}),held=form.licence;
    if(!held)notes.push('Driving licence details are kept for drivers and operators only. The picture is saved; no detail was filled.');
    else{
      const sameNo=squash(held.dlNo)===squash(dlNo),now=[held.dlNo,held.dlTillLabel&&'valid upto '+held.dlTillLabel].filter(Boolean).join(', ');
      if(sameNo&&held.dlTillLabel&&(!dlTill||held.dlTillLabel===dayWords(dlTill)))licence={state:'same',dlNo,dlTill,now};
      else if(held.dlTillLabel||held.dlNo&&!sameNo)licence={state:'update',dlNo,dlTill,now,why:'A licence is on record already. Changing it needs the RHR\'s OTP.'};
      else if(!dlTill)licence={state:'update',dlNo,dlTill,now,why:'The validity could not be read. Type it.'};
      else if(dlTill<form.today)licence={state:'update',dlNo,dlTill,now,why:'This licence has expired. Enter the renewed one.'};
      else licence={state:'fill',dlNo,dlTill,now};
    }
  }
  return {rows,licence,notes};
}
