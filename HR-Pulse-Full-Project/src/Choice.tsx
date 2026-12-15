import {useState} from 'react';

/* A dropdown that ends with "Other (type it)", which opens a box to type a value the list does not hold (owner, 15 Dec
   2026: "i need drop down where ever it is needed and possible"). Used by Recruitment Management and the Talent Pool. */
export const OTHER='Other (type it)';
export function Choice({value,options,onChange,label,required=false,maxLength=120,placeholder,names,type}:{value:string;options:string[];onChange:(value:string)=>void;label:string;required?:boolean;maxLength?:number;placeholder?:string;names?:Record<string,string>;type?:'text'|'number'}){
 const[typing,setTyping]=useState(()=>value!==''&&!options.includes(value));
 const other=typing||(value!==''&&!options.includes(value));
 return <><select aria-label={label} value={other?OTHER:value} required={required&&!other} onChange={e=>{const v=e.target.value;if(v===OTHER){setTyping(true);onChange('');}else{setTyping(false);onChange(v);}}}>
   <option value="">Choose…</option>{options.map(o=><option key={o} value={o}>{names?.[o]??o}</option>)}<option value={OTHER}>{OTHER}</option></select>
  {other&&<input aria-label={`${label} (typed)`} type={type||'text'} value={value} onChange={e=>onChange(e.target.value)} maxLength={maxLength} placeholder={placeholder} required={required} autoFocus/>}</>;
}
