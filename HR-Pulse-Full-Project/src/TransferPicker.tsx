import {useEffect,useId,useState} from 'react';

type Props={
  label:string;
  value:string;
  options:{label:string;value:string;employeeCode?:string;chosen?:string}[];
  placeholder:string;
  disabled:boolean;
  required?:boolean;
  savedLabel?:string;
  resultLimit?:number;
  clearable?:boolean;
  /** In an approval, editing a selection must invalidate the previous employee immediately. */
  clearOnType?:boolean;
  onChange:(value:string)=>void;
};

const normalize=(text:string)=>text.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const employeeCode=(text:string)=>normalize(text).replace(/[\s/-]/g,'').replace(/^cmpl/,'cmll');
const employeeNumber=(text:string)=>employeeCode(text).match(/^(?:cmll)?(\d+)$/)?.[1].replace(/^0+(?=\d)/,'');

export default function TransferPicker({label,value,options,placeholder,disabled,required,savedLabel,resultLimit,clearable,clearOnType,onChange}:Props){
  const id=useId();
  const [query,setQuery]=useState<string|null>(null);
  const [active,setActive]=useState(-1);
  const open=query!==null&&!disabled;
  const picked=options.find(option=>option.value===value);
  // `chosen` is what the box holds once the option is picked, where that is shorter than the line in the list.
  const selected=picked?.chosen||picked?.label||savedLabel||'';
  const search=normalize(query||'');
  const terms=search.split(/\s+/);
  const exactEmployees=open&&search?options.filter(option=>{
    if(!option.employeeCode)return false;
    const code=employeeCode(option.employeeCode);
    return code===employeeCode(search)||Boolean(employeeNumber(search)&&employeeNumber(code)===employeeNumber(search));
  }):[];
  const found=exactEmployees.length?exactEmployees:open?options.filter(option=>terms.every(term=>normalize(option.label).includes(term)||Boolean(option.employeeCode&&employeeCode(option.employeeCode).includes(employeeCode(term))))):[];
  const matches=resultLimit?found.slice(0,resultLimit):found;
  const activeId=open&&matches[active]?`${id}-${active}`:undefined;
  useEffect(()=>{if(activeId)document.getElementById(activeId)?.scrollIntoView?.({block:'nearest'});},[activeId]);
  const close=()=>{setQuery(null);setActive(-1);};
  const choose=(next:string)=>{onChange(next);close();};

  return <div className={'transfer-picker'+(clearable?' transfer-picker-search':'')}>
    <input role="combobox" aria-label={label} aria-autocomplete="list" aria-expanded={open}
      aria-controls={open?id:undefined} aria-activedescendant={activeId} aria-required={required}
      required={required&&!value} ref={input=>{input?.setCustomValidity(required&&!value&&query?'Choose an option from the list.':'');}}
      autoComplete="off" disabled={disabled} placeholder={placeholder} value={query??selected}
      onFocus={()=>{if(query===null)setQuery('');}}
      onClick={()=>{if(query===null)setQuery('');}}
      onBlur={close} onChange={event=>{
        if(clearOnType&&value)onChange('');
        setQuery(event.target.value);setActive(-1);
      }}
      onKeyDown={event=>{
        if(event.key==='ArrowDown'||event.key==='ArrowUp'){
          event.preventDefault();
          if(!open){setQuery('');setActive(0);return;}
          const next=active+(event.key==='ArrowDown'?1:-1);
          setActive(Math.max(0,Math.min(matches.length-1,next)));
        }
        if(open&&event.key==='Escape'){event.preventDefault();event.stopPropagation();close();}
        if(open&&event.key==='Enter'){
          event.preventDefault();
          const match=matches[active]||(matches.length===1?matches[0]:undefined);
          if(match)choose(match.value);
        }
      }}/>
    {clearable&&value&&!disabled&&<button type="button" className="transfer-picker-clear" aria-label="Clear selection"
      onMouseDown={event=>event.preventDefault()} onClick={event=>{event.preventDefault();onChange('');close();}}>×</button>}
    {open&&<div className="transfer-picker-menu">
      <div role="listbox" aria-label={label} id={id}>
        {matches.map((option,index)=><div id={`${id}-${index}`} role="option" key={option.value}
          aria-selected={option.value===value} data-active={index===active}
          onMouseDown={event=>event.preventDefault()} onClick={event=>{event.preventDefault();choose(option.value);}}>{option.label}</div>)}
      </div>
      {!matches.length&&<div role="status">No matches</div>}
      {resultLimit&&found.length>resultLimit&&<div role="status">Showing {resultLimit} of {found.length} matches. Type to narrow your search.</div>}
    </div>}
  </div>;
}
