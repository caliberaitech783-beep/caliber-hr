/* Serial No. 1 of HR Analytics, "Driver Master Details" (owner, 21 Dec 2026). Two reports, opened by a click:
   A  Employees and where their data came from: every active person of the Employee Master, counted once. A person with a
      joining form of HR Pulse is "Joined from software" (also when an Excel line holds the same number); everybody else
      is "Imported from Excel". So total − software = Excel, at every site and category.
   B  Employees left and added, one month against the month before, from the saved salary sheets of Pulse-II.
      Paid = on the month's saved sheet with paid days or an amount to pay. Paid before and not now:
        left    the Employee Master says so
        leave   approved leave touches the month
        check   neither is recorded (HR has to say which; it is never guessed)
      Paid now and not before: added. On another site's sheet now: moved, never left.
      before − left − leave − check − moved out + added + moved in = after.
      Until a site has saved every sheet of the month that it had saved for the month before, it is "waiting": left and
      added are then the leaving and joining dates of the Employee Master, and after, leave and check are not shown.
   The salary sheets are read only for a login with Payroll Management; no amount ever leaves this file.
   Both answers are small counted lines (site × category); the page adds them up and draws them (src/DriverMaster.tsx). */
import {employeeNumber,groupOf,isoDate,monthOf,monthsBack,nextMonth} from './dashboard-data.mjs';
import {siteDisplayName} from './site-names.mjs';
import {SITE_NAMES} from './mis-site-move.mjs';

export const DRIVER_REPORTS=['driver-master','left-added'];
const FIRST_MONTH='2026-12',SCHEMES=['HPC','FIX'],SHEET_KEEP_MS=5*60_000,AT_ONCE=4;

const WHAT={before:'Paid',after:'Paid',left:'Employees left',leave:'On leave, not paid',check:'Not paid, to be checked',added:'Employees added',movedIn:'Came from another site',movedOut:'Went to another site'};
const WORDS={OB:'OB',IT:'IT',HR:'HR',EHS:'EHS'};

/** One designation written in several ways is one category: TIPPER DRIVER = Tipper Driver = DRIVER (TIPPER). */
export function categoryOf(person){
  let words=String(person.designation||person.category||'').toUpperCase().replace(/[._\-/]+/g,' ').replace(/\s+/g,' ').trim();
  if(!words)return 'Not set';
  const turned=words.match(/^(DRIVER|OPERATOR|HELPER)\s*\(\s*(.+?)\s*\)$/)||words.match(/^(DRIVER|OPERATOR|HELPER) ([A-Z0-9 ]+)$/);
  if(turned)words=turned[2]+' '+turned[1];
  return words.replace(/[A-Z0-9]+/g,word=>WORDS[word]||(word.length<=3&&!/[AEIOUY]/.test(word)?word:word[0]+word.slice(1).toLowerCase())).slice(0,100);
}
const paid=line=>Number(line?.payableDays)>0||Number(line?.toPay??line?.net)>0;
const placeOf=site=>siteDisplayName(site?.name||'Unassigned',site?.code||'');

export function createDriverMaster({now=()=>Date.now(),salarySheet,fail,answer,showDay,monthWords,log=console.error}){
  const places=ctx=>{const names=new Map(ctx.base.sites.map(site=>[site.id,placeOf(site)]));return person=>names.get(person.siteId)||person.site||'Unassigned';};
  const sourceOf=person=>person.joinedId||person.source==='joining'?'software':'excel';

  function master(ctx){
    const place=places(ctx),cells=new Map();
    for(const person of ctx.active){
      const site=place(person),category=categoryOf(person),key=site+'|'+person.group+'|'+category;
      if(!cells.has(key))cells.set(key,{site,group:person.group,category,software:0,excel:0});
      cells.get(key)[sourceOf(person)]++;
    }
    return {cells:[...cells.values()]};
  }

  /** The people paid at a site for a month: number → {name, designation}; which sheets are saved; null when not read. */
  const kept=new Map();
  // Kept five minutes for everybody, and never shown older: a sheet saved a moment ago is what this report is opened for.
  const sheetsOf=(site,month)=>{
    const key=site+'|'+month,have=kept.get(key);
    if(have&&now()-have.at<SHEET_KEEP_MS)return have.value;
    const value=readSheets(site,month);kept.set(key,{at:now(),value});
    value.catch(()=>{if(kept.get(key)?.value===value)kept.delete(key);});
    return value;
  };
  async function readSheets(site,month){
    const people=new Map(),saved=[];
    for(const scheme of SCHEMES){
      const sheet=await salarySheet(site,month,scheme);
      if(!sheet?.run)continue;
      saved.push(scheme);
      for(const line of Array.isArray(sheet.lines)?sheet.lines:[]){
        const code=String(line.employeeId||line.number||'').trim(),number=employeeNumber(line.number||line.employeeId)||code;
        if(number&&paid(line))people.set(number,{code,name:String(line.name||'').trim(),designation:String(line.designation||'').trim()});
      }
    }
    return {people,saved};
  }

  /** Every person who counts in report B, each with the site, the category and what happened. */
  async function movements(ctx,month){
    const before=monthsBack(month,2)[0],place=places(ctx),mines=Object.values(SITE_NAMES);
    const own=[...new Set(ctx.sites.map(placeOf))],payroll=(ctx.profile?.permissions?.hrDesktopAccess||[]).includes('Payroll Management');
    // Every mine is read, not only the login's own: a person now paid at another site has moved, and is not "left".
    const read=new Map(),jobs=payroll?mines.flatMap(site=>[[site,before],[site,month]]):[];
    await Promise.all(Array.from({length:AT_ONCE},async()=>{for(let job=jobs.shift();job;job=jobs.shift()){
      const [site,one]=job;
      try{read.set(site+'|'+one,await sheetsOf(site,one));}catch(error){read.set(site+'|'+one,null);log('Driver Master salary sheet not read: '+site+' '+one+': '+(error?.message||error));}
    }}));
    const byNumber=new Map();
    for(const person of ctx.base.people){const key=person.number||person.code;if(key&&(!byNumber.has(key)||(byNumber.get(key).gone&&!person.gone)))byNumber.set(key,person);}
    const paidAt=one=>{const map=new Map();for(const site of mines)for(const number of read.get(site+'|'+one)?.people.keys()||[])map.set(number,[...(map.get(number)||[]),site]);return map;};
    const was=paidAt(before),paidNow=paidAt(month);
    const sites=own.map(site=>{
      const old=read.get(site+'|'+before),fresh=read.get(site+'|'+month),mine=mines.includes(site);
      const unread=payroll&&mine&&(old===null||fresh===null),compared=Boolean(old?.saved.length&&fresh&&old.saved.every(scheme=>fresh.saved.includes(scheme)));
      return {site,state:!payroll?'noAccess':unread?'unread':!mine?'none':compared?'ready':'waiting',before:Boolean(old?.saved.length)};
    });
    const state=new Map(sites.map(one=>[one.site,one.state])),out=[];
    const put=(what,site,number,line,person,detail='')=>{const who=person||{designation:line?.designation||'',category:''};
      out.push({what,site,code:person?.code||line?.code||number,name:person?.name||line?.name||'',designation:person?.designation||line?.designation||'',group:person?.group||groupOf(who),category:categoryOf(who),id:person?.id||'',detail});};
    // Approved leave that touches the month, by person.
    const requests=await ctx.requests(),from=month+'-01',until=nextMonth(month)+'-01',onLeave=new Map();
    for(const row of requests.leave||[]){
      const start=isoDate(row.fromDate),end=isoDate(row.toDate)||start,person=ctx.base.byId.get(String(row.employeeId||''));
      if(row.status==='APPROVED'&&person&&start&&start<until&&end>=from)onLeave.set(person,`Leave ${showDay(start)} to ${showDay(end)}`);
    }
    for(const site of own){
      const ready=state.get(site)==='ready',old=read.get(site+'|'+before),fresh=read.get(site+'|'+month);
      for(const [number,line] of old?.people||[]){
        const person=byNumber.get(number);put('before',site,number,line,person);
        if(!ready||fresh.people.has(number))continue;
        const elsewhere=(paidNow.get(number)||[]).filter(one=>one!==site),current=person&&place(person);
        if(elsewhere.length)put('movedOut',site,number,line,person,'Paid at '+elsewhere.join(', '));
        else if(person?.gone)put('left',site,number,line,person,person.left?'Left '+showDay(person.left):'Marked Left, no leaving date');
        else if(person&&onLeave.has(person))put('leave',site,number,line,person,onLeave.get(person));
        else put('check',site,number,line,person,!person?'Not on the Employee Master':current!==site?`Employee Master shows ${current}`:'No leave and no leaving is recorded');
      }
      if(ready)for(const [number,line] of fresh.people){
        const person=byNumber.get(number);put('after',site,number,line,person);
        if(old.people.has(number))continue;
        const elsewhere=(was.get(number)||[]).filter(one=>one!==site);
        if(elsewhere.length)put('movedIn',site,number,line,person,'Was paid at '+elsewhere.join(', '));
        else put('added',site,number,line,person,person?.joined?'Joined '+showDay(person.joined):'No joining date');
      }
    }
    for(const person of ctx.people){
      const site=place(person);if(state.get(site)==='ready')continue;
      if(monthOf(person.joined)===month)put('added',site,person.number,null,person,'Joined '+showDay(person.joined));
      if(person.gone&&monthOf(person.left)===month)put('left',site,person.number,null,person,'Left '+showDay(person.left));
    }
    return {before,sites,people:out,payroll};
  }

  const monthAsked=(ctx,value)=>{const current=monthOf(ctx.today),last=current<FIRST_MONTH?FIRST_MONTH:current;return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value||''))&&value>=FIRST_MONTH&&value<=last?value:last;};
  async function change(ctx,asked){
    const month=monthAsked(ctx,asked),got=await movements(ctx,month),cells=new Map();
    for(const one of got.people){
      const key=one.site+'|'+one.group+'|'+one.category;
      if(!cells.has(key))cells.set(key,{site:one.site,group:one.group,category:one.category,...Object.fromEntries(Object.keys(WHAT).map(what=>[what,0]))});
      cells.get(key)[one.what]++;
    }
    const months=[];for(let one=FIRST_MONTH;one<=monthAsked(ctx,'');one=nextMonth(one))months.unshift({key:one,label:`${monthWords(monthsBack(one,2)[0])} to ${monthWords(one)}`});
    return {month,months,beforeLabel:monthWords(got.before),afterLabel:monthWords(month),payroll:got.payroll,sites:got.sites,cells:[...cells.values()]};
  }

  const report=(ctx,tab,params)=>tab==='driver-master'?master(ctx):change(ctx,params.get('month'));

  /** The names behind one figure: {k:'driverMaster',from} or {k:'leftAdded',what,of}, with place, category, group, drivers. */
  async function list(ctx,spec){
    if(spec.k!=='driverMaster'&&spec.k!=='leftAdded')return null;
    const fits=one=>(!spec.place||one.site===spec.place)&&(!spec.category||one.category===spec.category)&&(!spec.group||one.group===spec.group)&&(!spec.drivers||(spec.drivers==='yes')===(one.group==='Drivers'));
    const named=[spec.place,spec.category||spec.group||(spec.drivers==='yes'?'Drivers':spec.drivers==='no'?'Not drivers':'')].filter(Boolean).map(part=>' · '+part).join('');
    const order=(a,b)=>a.site.localeCompare(b.site)||a.name.localeCompare(b.name);
    if(spec.k==='driverMaster'){
      const place=places(ctx);
      const rows=ctx.active.map(person=>({code:person.code,name:person.name,site:place(person),designation:person.designation,joined:showDay(person.joined),from:sourceOf(person)==='software'?'Software':'Excel',group:person.group,category:categoryOf(person),open:{k:'person',id:person.id}}))
        .filter(row=>fits(row)&&(!spec.from||row.from.toLowerCase()===spec.from)).sort(order);
      return answer((spec.from==='software'?'Joined from software':spec.from==='excel'?'Imported from Excel':'Active employees')+named,[['code','Employee code'],['name','Name'],['site','Site'],['designation','Designation'],['joined','Joined'],['from','Data came from']],rows.map(({group:_g,category:_c,...row})=>row));
    }
    if(!WHAT[spec.what])fail('This list is not known.');
    const month=monthAsked(ctx,spec.of),got=await movements(ctx,month),label=spec.what==='before'?`Paid, ${monthWords(got.before)}`:spec.what==='after'?`Paid, ${monthWords(month)}`:`${WHAT[spec.what]}, ${monthWords(month)}`;
    return answer(label+named,[['code','Employee code'],['name','Name'],['site','Site'],['designation','Designation'],['detail','Detail']],
      got.people.filter(one=>one.what===spec.what&&fits(one)).sort(order).map(({code,name,site,designation,detail,id})=>({code,name,site,designation,detail,...(id?{open:{k:'person',id}}:{})})));
  }
  return {report,list};
}

