import {useEffect, useState} from 'react';
import {createPortal} from 'react-dom';
import SmartPrintToolbar from './SmartPrintToolbar';
import {headingText, listKey, type SpColumn, type SpRow} from './smartPrintModel';

/* Print/Export on every form (owner, 21 Dec 2026: print buttons on "forms and edit tables, such as access rights").
 * Each form gets the shared buttons just above it: what it holds at that moment prints as Section, Detail, Entry.
 * Not for a filter, a search or a sign-in, nor for a form with its own print, which says data-smart-print="manual".
 * Passwords, OTPs and files are never read. A table inside a form is a list and prints with its own buttons. */

const FORM_ANCHOR = 'form-print-anchor';
const BLOCKS = 'form,.la-form,.tm-form,.shift-fields,.record-form,.policy-form';
const FIELDS = 'input,select,textarea';
const NEVER = new Set(['hidden','password','file','submit','button','reset','image','search']);
const SECRET = /\b(otp|password|passcode|one[- ]time)\b/i;
const SKIP = 'table,.smart-print-table,.smart-print-anchor,[data-smart-print-skip],[hidden]';
type Field = HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement;
const clean = (text: string|null|undefined) => (text||'').replace(/\s+/g,' ').trim();

function words(element: Element) {
  const copy=element.cloneNode(true) as Element;
  copy.querySelectorAll('select,input,textarea,button,svg,[role=status],[role=alert]').forEach(node=>node.remove());
  return clean(copy.textContent).replace(/\s*[*:]+$/,'');
}
function labelOf(field: Field) {
  const own=field.closest('label')||(field.id?field.ownerDocument.querySelector(`label[for="${CSS.escape(field.id)}"]`):null);
  return (own&&words(own))||clean(field.getAttribute('aria-label'))||clean(field.getAttribute('placeholder'))||clean(field.name);
}
function fieldsOf(form: Element) {
  return [...form.querySelectorAll<Field>(FIELDS)].filter(field=>!NEVER.has(field.type)&&field.autocomplete!=='one-time-code'
    &&!(field.closest(SKIP)&&form.contains(field.closest(SKIP)))&&!SECRET.test(`${labelOf(field)} ${field.name}`));
}
/** The dates people read on the screen, not the 2026-12-21 a date box keeps. */
function valueOf(field: Field) {
  if(field instanceof HTMLSelectElement)return [...field.selectedOptions].filter(option=>option.value!=='').map(option=>clean(option.textContent)).join(', ');
  const value=field instanceof HTMLTextAreaElement?field.value.trim():clean(field.value);
  if(field.type==='date'){const date=/^(\d{4})-(\d\d)-(\d\d)$/.exec(value);if(date)return `${date[3]}-${date[2]}-${date[1]}`;}
  return value;
}
/** A form that gets the buttons: two or more details to fill, and not a filter, a search or a sign-in. */
export function wantsFormPrint(form: Element) {
  if(form.closest('[data-smart-print="off"],[data-smart-print="manual"],.smart-print-table,.smart-print-anchor,table,[hidden]'))return false;
  if(form.parentElement?.closest('form'))return false;
  if(form.tagName!=='FORM'&&(form.querySelector('form')||form.parentElement?.closest(BLOCKS)))return false;
  if(form.getAttribute('role')==='search'||form.querySelector('[data-smart-search],input[type=password]'))return false;
  const name=typeof form.className==='string'?form.className:'';
  if(/filter|search|login|verify|pick\b/i.test(name)&&!/machine-form/.test(name))return false;
  if(/^(find|search|choose)\b/i.test(form.getAttribute('aria-label')||''))return false;
  return fieldsOf(form).length>=2;
}
export function readForm(form: Element): {columns: SpColumn[]; rows: SpRow[]} {
  const headings=[...form.querySelectorAll('h2,h3,h4,h5,legend')].filter(heading=>!heading.closest(SKIP)||!form.contains(heading.closest(SKIP)));
  const sectionOf=(field: Element)=>{
    const before=headings.filter(heading=>heading.compareDocumentPosition(field)&Node.DOCUMENT_POSITION_FOLLOWING&&(heading.tagName!=='LEGEND'||heading.parentElement?.contains(field)));
    return before.length?headingText(before[before.length-1]):'';
  };
  const rows: SpRow[]=[],choices=new Map<Element,SpRow>();
  for(const field of fieldsOf(form)){
    const section=sectionOf(field),label=labelOf(field);
    if(field.type==='checkbox'||field.type==='radio'){
      // Ticks that belong together (Documents seen: Aadhaar, PAN) are one line with the ones that are ticked.
      const group=field.closest('fieldset,[role=group],[role=radiogroup]'),on=(field as HTMLInputElement).checked;
      const together=group&&group!==form&&form.contains(group)&&[...group.querySelectorAll<HTMLInputElement>('input')].filter(input=>input.type===field.type).length>1
        &&[...group.querySelectorAll(FIELDS)].every(input=>(input as Field).type===field.type)?group:null;
      if(together){
        let row=choices.get(together);
        if(!row){const legend=together.querySelector('legend');row={section:legend?'':section,field:legend?headingText(legend):clean(together.getAttribute('aria-label'))||section||'Choice',value:''};choices.set(together,row);rows.push(row);}
        if(on)row.value=[row.value,label].filter(Boolean).join(', ');
      }else if(field.type==='checkbox')rows.push({section,field:label,value:on?'Yes':'No'});
      else if(on)rows.push({section,field:section||'Choice',value:label});
      continue;
    }
    rows.push({section,field:label,value:valueOf(field)});
  }
  const columns: SpColumn[]=[{key:'field',label:'Detail'},{key:'value',label:'Entry'}];
  return {columns:rows.some(row=>row.section)?[{key:'section',label:'Section'},...columns]:columns,rows};
}
export function formTitle(form: Element, fallback: string) {
  const dialog=form.closest('[role="dialog"]'),inside=form.querySelector('h1,h2,h3');
  const above=dialog&&[...dialog.querySelectorAll('h1,h2,h3')].filter(heading=>!form.contains(heading)&&heading.compareDocumentPosition(form)&Node.DOCUMENT_POSITION_FOLLOWING);
  if(above?.length)return headingText(above[above.length-1])||fallback;
  const label=clean(form.getAttribute('aria-label'));
  if(label)return label;
  if(inside)return headingText(inside)||fallback;
  const beside=[...(form.parentElement?.children||[])].filter(node=>/^H[1-4]$/.test(node.tagName)&&node.compareDocumentPosition(form)&Node.DOCUMENT_POSITION_FOLLOWING);
  return (beside.length&&headingText(beside[beside.length-1]))||clean(dialog?.getAttribute('aria-label'))||fallback;
}
type Entry = {id: number; form: Element; anchor: HTMLElement; title: string; columns: SpColumn[]};

export default function FormPrint({pageName}: {pageName: string}) {
  const [entries,setEntries]=useState<Entry[]>([]);
  useEffect(()=>{
    const known=new Map<Element,Entry>();
    let frame=0,ids=0;
    const scan=()=>{
      frame=0;let changed=false;
      const forms=new Set([...document.querySelectorAll(BLOCKS)].filter(wantsFormPrint));
      for(const [form,entry] of known)if(!forms.has(form)||!form.isConnected||!entry.anchor.isConnected){entry.anchor.remove();known.delete(form);changed=true;}
      for(const form of forms){
        const title=formTitle(form,pageName),columns=readForm(form).columns,old=known.get(form);
        if(old&&old.title===title&&old.columns.length===columns.length)continue;
        let anchor=old?.anchor;
        if(!anchor){
          if(!form.parentElement)continue;
          anchor=document.createElement('div');anchor.className=`smart-print-anchor ${FORM_ANCHOR}`;
          form.parentElement.insertBefore(anchor,form);
        }
        known.set(form,{id:old?.id||++ids,form,anchor,title,columns});changed=true;
      }
      if(changed)setEntries([...known.values()]);
    };
    const observer=new MutationObserver(records=>{
      if(records.every(({target,addedNodes,removedNodes})=>(target as Element).closest?.('.smart-print-anchor,.smart-print-table,.sp-menu-popover')
        ||[...addedNodes,...removedNodes].every(node=>node instanceof HTMLElement&&node.matches('.smart-print-anchor,.sp-menu-popover'))))return;
      if(!frame)frame=requestAnimationFrame(scan);
    });
    observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden']});
    scan();
    return ()=>{observer.disconnect();if(frame)cancelAnimationFrame(frame);for(const entry of known.values())entry.anchor.remove();known.clear();};
  },[pageName]);
  return <>{entries.map(entry=>createPortal(<SmartPrintToolbar title={entry.title} subtitle={entry.title===pageName?'':pageName}
    list={listKey(`form ${entry.title}`,entry.columns)} columns={entry.columns} read={()=>readForm(entry.form)}
    note="Prints what the form holds now, saved or not."/>,entry.anchor,String(entry.id)))}</>;
}
