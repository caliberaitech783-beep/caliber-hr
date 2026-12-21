/* HR Analytics › Attendance › Biometric status (owner, 21 Dec 2026: "i also want to see in dashboard that how much is the
   biometric files imported and locked and also rectified and imported"; shown docs/Biometric-Status-Preview.html with six
   questions and a suggested answer each, "Yes, build it"). How far each site has got with the month's biometric
   attendance, in the order the work is done: 1 .DAT file imported, 2 manual sheet uploaded, 3 rectified (P*), 4 locked.
   Step 1 is the sites, Step 2 the days of a site, Step 3 one day. It reads site and day lines only (dashboard-data.mjs,
   loadBiometricStatus), never the punches, and changes nothing.
   - A day counts as imported for a machine once a file holds that date and reaches past it: the file's last punch is
     on a later date, or the file was imported on a later date. The date a file was imported on is never whole.
   - A site's day is imported when every working machine (Machine Master: Active, not deleted) has such a file.
   - Days are counted from the 1st of the month up to yesterday; a past month counts all its days.
   - Kind of work cannot split a machine file, so these figures are the same for every kind. */
import {istDay,addDays,nextMonth} from './dashboard-data.mjs';

const ISO_DAY=/^\d{4}-\d{2}-\d{2}$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const importedOn=file=>file.imported_at?istDay(new Date(file.imported_at).getTime()):'';
/** Whether this file brings the whole of `day` in. */
export const holdsDay=(file,day)=>Boolean(file.from_day&&file.to_day&&file.from_day<=day&&file.to_day>=day&&(file.to_day>day||importedOn(file)>day));
/** The dates counted for a month: the 1st up to yesterday, or the whole of a past month. */
export function countedDays(month,today){
  const days=[],last=addDays(nextMonth(month)+'-01',-1),until=addDays(today,-1)<last?addDays(today,-1):last;
  for(let day=month+'-01';day<=until;day=addDays(day,1))days.push(day);
  return days;
}

/** Every site of the login with its days. `data` is loadBiometricStatus's reading, `machines` the Machine Master. */
export function biometricStatus({data,machines,finalDays=[],sites,month,today}){
  const days=countedDays(month,today),by=(rows,key)=>{const map=new Map();for(const row of rows||[]){const k=key(row);if(!map.has(k))map.set(k,[]);map.get(k).push(row);}return map;};
  const filesOf=by(data.files,file=>file.machine_key),one=rows=>new Map((rows||[]).map(row=>[row.site_id+'|'+row.day,row]));
  const manual=one(data.manual),changed=one(data.changed),waiting=one(data.waiting),locks=one(data.locks),finals=one(finalDays);
  const out=[];
  for(const site of sites){
    const mine=(machines||[]).filter(machine=>machine.site_id===site.id&&machine.active!==false);
    const files=(data.files||[]).filter(file=>file.site_id===site.id);
    const touched=key=>days.some(day=>key.has(site.id+'|'+day));
    if(!mine.length&&!files.length&&!touched(locks)&&!touched(manual))continue;
    const lines=days.map(day=>{
      const key=site.id+'|'+day;
      const perMachine=mine.map(machine=>({machine,file:(filesOf.get(machine.machine_key)||[]).find(file=>holdsDay(file,day))||null}));
      const have=perMachine.filter(row=>row.file).length,lock=locks.get(key)||null,sheet=manual.get(key)||null,fixed=changed.get(key)||null,wait=waiting.get(key)||null;
      let status,tone;
      if(lock){status='Locked';tone='good';}
      else if(mine.length&&!have){status='No file imported';tone='bad';}
      else if(have<mine.length){status=`File missing: ${mine.length-have} machine${mine.length-have===1?'':'s'}`;tone='bad';}
      else if(!sheet){status='Manual sheet missing';tone='warn';}
      else if(wait){status='Waiting for Directors\' OTP';tone='warn';}
      else{status='Ready to lock';tone='info';}
      return {day,perMachine,have,need:mine.length,sheet,fixed,wait,lock,people:finals.get(key)?.n||0,status,tone};
    });
    const count=pick=>lines.filter(pick).length,add=pick=>lines.reduce((total,line)=>total+(pick(line)||0),0);
    out.push({id:site.id,name:site.name,machines:mine,files,lines,imported:count(line=>line.need>0&&line.have===line.need),manual:count(line=>line.sheet),rectified:add(line=>line.fixed?.n),
      rectifiedDays:count(line=>line.fixed),waiting:add(line=>line.wait?.n),locked:count(line=>line.lock),lockedTo:lines.filter(line=>line.lock).map(line=>line.day).pop()||''});
  }
  return {days,sites:out};
}

export function createBiometricStatus({fail,answer,showDay,showTime,sum,monthWords}){
  const must=rows=>{if(!rows)fail('This list could not be read just now. Try again in a minute.',503);return rows;};
  const who=(by,at)=>[by,showTime(at)].filter(Boolean).join(' · ');
  const machineName=machine=>`Machine ${machine.machine_no}${machine.name?' · '+machine.name:''}`;
  /** The reading for the login's sites, or null when a part of it could not be read. */
  async function read(ctx){
    const [data,attendance]=await Promise.all([ctx.biometric(),ctx.attendance()]);
    if(!data.files||!data.manual||!data.changed||!data.waiting||!data.locks||!attendance.machines)return null;
    return biometricStatus({data,machines:attendance.machines,finalDays:attendance.finalDays||[],sites:ctx.sites,month:ctx.month,today:ctx.today});
  }
  const period=(days,month)=>days.length?`${Number(days[0].slice(8))} to ${Number(days[days.length-1].slice(8))} ${monthWords(month)}`:monthWords(month);

  /** The block on the Attendance tab: the five figures and Step 1, one line a site. */
  async function section(ctx){
    const title=`Biometric status · ${monthWords(ctx.month)}`,got=await read(ctx);
    if(!got)return {type:'missing',title,text:'This part could not be read just now. Press Refresh in a minute.'};
    const {days,sites}=got,whole=sites.length*days.length,all=pick=>sum(sites,pick);
    const rows=(days.length?sites:[]).map(site=>{const open=days.length-site.locked,days2={k:'bioDays',site:site.id};
      return {site:site.name,machines:site.machines.length,files:site.files.length,imported:`${site.imported} / ${days.length}`,manual:`${site.manual} / ${days.length}`,rectified:site.rectified,waiting:site.waiting,
        locked:`${site.locked} / ${days.length}`,lockedTo:showDay(site.lockedTo),status:open?`${open} day${open===1?'':'s'} not locked`:'All locked',tone:!open?'good':open>5?'bad':'warn',list:days2,
        lists:{machines:{k:'machines',site:site.id},files:{k:'bioFiles',site:site.id},imported:days2,manual:days2,rectified:{k:'corrections',site:site.id},waiting:days2,locked:days2,lockedTo:days2,status:days2}};});
    return {type:'biostatus',title,period:period(days,ctx.month),
      items:[
        {label:'.DAT files imported',value:all(site=>site.files.length),note:`files that hold dates of ${monthWords(ctx.month)}`,list:{k:'bioFiles'}},
        {label:'Site-days imported',value:`${all(site=>site.imported)} / ${whole}`,note:'a file from every working machine',tone:all(site=>site.imported)<whole?'warn':'good',list:{k:'bioGaps',f:'file'}},
        {label:'Manual attendance uploaded',value:`${all(site=>site.manual)} / ${whole}`,note:'site-days the manual sheet covers',tone:all(site=>site.manual)<whole?'warn':'good',list:{k:'bioGaps',f:'manual'}},
        {label:'Rectified (P*)',value:all(site=>site.rectified),note:`on ${all(site=>site.rectifiedDays)} site-days · ${all(site=>site.waiting)} waiting for OTP`,list:{k:'corrections'}},
        {label:'Site-days locked',value:`${all(site=>site.locked)} / ${whole}`,note:`${whole-all(site=>site.locked)} still open`,tone:all(site=>site.locked)<whole?'warn':'good',list:{k:'bioGaps',f:'open'}}],
      columns:[['site','Site'],['machines','Machines',1],['files','Files imported',1],['imported','1 · Days imported',1],['manual','2 · Manual sheet',1],['rectified','3 · Rectified (P*)',1],['waiting','Waiting OTP',1],
        ['locked','4 · Days locked',1],['lockedTo','Locked up to'],['status','Status']].map(([key,label,num])=>({key,label,num:Boolean(num)})),
      rows,toneKey:'status',
      total:rows.length>1?{site:`All ${rows.length} sites`,machines:all(site=>site.machines.length),files:all(site=>site.files.length),imported:`${all(site=>site.imported)} / ${whole}`,manual:`${all(site=>site.manual)} / ${whole}`,
        rectified:all(site=>site.rectified),waiting:all(site=>site.waiting),locked:`${all(site=>site.locked)} / ${whole}`,lockedTo:'',status:''}:null,
      totalLists:{machines:{k:'machines'},files:{k:'bioFiles'},imported:{k:'bioGaps',f:'file'},manual:{k:'bioGaps',f:'manual'},rectified:{k:'corrections'},locked:{k:'bioGaps',f:'open'}},
      empty:days.length?'No biometric machine is in the Machine Master for your sites.':'The month has only begun: days are counted up to yesterday.',
      note:'A day is imported once a .DAT file from every working machine holds it. Rectified is the days changed to P* with the Directors\' OTP. These figures are the same for every kind of work.'};
  }

  /** The Overview's line: how many sites still have days of the month to lock. */
  async function alert(ctx){
    const got=await read(ctx).catch(()=>null);if(!got||!got.days.length)return null;
    const behind=got.sites.filter(site=>site.locked<got.days.length),open=sum(behind,site=>got.days.length-site.locked);
    if(!behind.length)return null;
    return {tone:open>behind.length*5?'bad':'warn',text:behind.length===1?`${behind[0].name} has biometric days of ${monthWords(ctx.month)} not locked yet`:`${behind.length} sites have biometric days of ${monthWords(ctx.month)} not locked yet`,
      sub:'Attendance tab › Biometric status',n:open,unit:open===1?'day':'days',list:{k:'bioGaps',f:'open'}};
  }

  /** One day of one site: its files, manual sheet, P* changes and lock. */
  async function dayCard(ctx,spec){
    if(!UUID.test(spec.site||'')||!ISO_DAY.test(spec.day||''))fail('This list is not known.');
    const got=await read(ctx);if(!got)must(null);
    const site=got.sites.find(one=>one.id===spec.site),line=site?.lines.find(one=>one.day===spec.day);
    if(!line)fail('This day is not among the days counted for this site.',404);
    const changes=must(await ctx.read('p* changes of a day',`SELECT biometric_id,remark,edited_by,edited_at FROM hr_dat_corrections WHERE site_id=$1::uuid AND day=$2::date ORDER BY biometric_id LIMIT 2000`,[spec.site,spec.day]));
    const cols=list=>list.map(([key,label,num])=>({key,label,num:Boolean(num)}));
    const sections=[
      {title:'.DAT files that hold this date',toneKey:'file',columns:cols([['machine','Machine'],['file','File'],['dates','Dates in the file'],['lines','Lines',1],['added','Punches added',1],['by','Imported by'],['at','Imported on']]),
        empty:'No working machine is in the Machine Master for this site.',
        rows:line.perMachine.map(({machine,file})=>file?{machine:machineName(machine),file:file.file_name,dates:`${showDay(file.from_day)} to ${showDay(file.to_day)}`,lines:file.file_lines,added:file.added,by:file.imported_by,at:showTime(file.imported_at)}
          :{machine:machineName(machine),file:'No file holds this date',tone:'bad',dates:'',lines:'',added:'',by:'',at:''})},
      {title:'Manual attendance sheet',items:line.sheet?[{label:'Uploaded',value:'Yes',tone:'good'},{label:'By',value:line.sheet.by||''},{label:'On',value:showTime(line.sheet.at)},{label:'File',value:line.sheet.file||''},{label:'People on the sheet',value:line.sheet.n}]
        :[{label:'Uploaded',value:'Not uploaded for this date',tone:'bad'}]},
      {title:'Rectified to P* (Directors\' OTP)',columns:cols([['id','Biometric ID'],['remark','Remark'],['by','OTP entered by'],['at','On']]),empty:'No change on this date.',
        note:line.wait?`${line.wait.n} change${line.wait.n===1?' is':'s are'} waiting for the Directors' OTP, asked by ${line.wait.by||'Office HR'}.`:'',
        rows:changes.map(row=>({id:row.biometric_id,remark:row.remark,by:row.edited_by,at:showTime(row.edited_at)}))},
      {title:'Lock',items:line.lock?[{label:'Locked',value:'Yes',tone:'good'},{label:'By',value:line.lock.locked_by||''},{label:'On',value:showTime(line.lock.locked_at)},{label:'People on the final list',value:line.people}]:[{label:'Locked',value:'Not locked yet',tone:'warn'}]}];
    const name=`${site.name} · ${showDay(spec.day)}`;
    return {title:name,columns:[],rows:[],total:0,detail:{name,sub:'Biometric status',chips:[{text:line.status,tone:line.tone}],sections,links:line.lock?[{label:'Final marks of this day',open:{k:'dayMarks',site:spec.site,day:spec.day}}]:[]}};
  }

  /** The lists behind the figures: a site's days, the files, and the site-days still to do. */
  async function lists(ctx,spec){
    if(!['bioDays','bioFiles','bioGaps'].includes(spec.k))return null;
    if(spec.site&&!UUID.test(spec.site))fail('This list is not known.');
    const got=await read(ctx);if(!got)must(null);
    const words=monthWords(ctx.month);
    if(spec.k==='bioDays'){
      const site=got.sites.find(one=>one.id===spec.site);
      if(!spec.site)fail('This list is not known.');
      return answer(`Biometric status, days of ${words}`,[['day','Date'],['file','1 · .DAT file imported'],['manual','2 · Manual sheet'],['rectified','3 · Rectified'],['locked','4 · Locked'],['status','Status']],(site?.lines||[]).map(line=>{
        const first=line.perMachine.map(row=>row.file).filter(Boolean).sort((a,b)=>String(a.imported_at).localeCompare(String(b.imported_at))).pop();
        return {day:showDay(line.day),
          file:!line.need?'No machine':line.have?`${line.have} of ${line.need} machine${line.need===1?'':'s'}`:'No file',fileMark:!line.need?'o':line.have===line.need?'y':line.have?'w':'x',fileBy:first?who(first.imported_by,first.imported_at):'',
          manual:line.sheet?'Uploaded':'Not uploaded',manualMark:line.sheet?'y':'x',manualBy:line.sheet?who(line.sheet.by,line.sheet.at):'',
          rectified:line.wait?`${line.wait.n} waiting for OTP`:line.fixed?`${line.fixed.n} changed to P*`:line.sheet?'None needed':'—',rectifiedMark:line.wait?'w':line.fixed?'y':'o',rectifiedBy:line.fixed?who(line.fixed.by,line.fixed.at):'',
          locked:line.lock?'Locked':'Not locked',lockedMark:line.lock?'y':'o',lockedBy:line.lock?who(line.lock.locked_by,line.lock.locked_at):'',
          status:line.status,tone:line.tone,open:{k:'bioDay',site:spec.site,day:line.day}};}),'A click on a date opens its files and changes.');
    }
    const sites=got.sites.filter(site=>!spec.site||site.id===spec.site);
    if(spec.k==='bioFiles')return answer(`.DAT files that hold dates of ${words}`,[['site','Site'],['machine','Machine'],['file','File'],['dates','Dates in the file'],['lines','Lines',1],['added','Punches added',1],['by','Imported by'],['at','Imported on']],
      sites.flatMap(site=>site.files.map(file=>({site:site.name,machine:(machine=>machine?machineName(machine):'Machine not in the Machine Master')(site.machines.find(one=>one.machine_key===file.machine_key)),file:file.file_name,
        dates:`${showDay(file.from_day)} to ${showDay(file.to_day)}`,lines:file.file_lines,added:file.added,by:file.imported_by,at:showTime(file.imported_at),siteId:site.id}))).reverse());
    const GAPS={file:['not imported from every machine',line=>line.need>0&&line.have<line.need&&!line.lock],manual:['with no manual sheet',line=>!line.sheet&&!line.lock],open:['not locked',line=>!line.lock]};
    const gap=GAPS[spec.f];if(!gap)fail('This list is not known.');
    return answer(`Site-days of ${words} ${gap[0]}`,[['site','Site'],['day','Date'],['status','Status']],sites.flatMap(site=>site.lines.filter(gap[1]).map(line=>({site:site.name,day:showDay(line.day),status:line.status,siteId:site.id,open:{k:'bioDay',site:site.id,day:line.day}}))),
      'A click on a site name opens that date. A locked day is never listed here.');
  }
  return {section,alert,dayCard,lists};
}
