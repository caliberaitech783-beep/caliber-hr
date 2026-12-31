/* The window of Caliber HR Scanner. It answers only the HR Pulse page that opened it: every message is addressed to one of
   these addresses, so the browser gives it to nobody else. The test scanner may answer a page on this computer only. */
'use strict';
const meta=name=>document.querySelector(`meta[name="scanner-${name}"]`).content,$=id=>document.getElementById(id);
const KEY=meta('key'),VERSION=meta('version'),DEMO=meta('demo')==='1';
const ALLOWED=['https://hrpulse.cmll.in','https://pulse-ll.cmll.in'];
const asked=new URLSearchParams(location.hash.slice(1)),nonce=asked.get('nonce')||'',home=asked.get('origin')||'',opener_=window.opener;
const known=DEMO?/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(home):ALLOWED.includes(home);
const post=(type,more={},move=[])=>opener_.postMessage({type:'hr-scanner-'+type,nonce,...more},home,move);
const wait=ms=>new Promise(done=>setTimeout(done,ms));
let busy=false,held=0,sent=false;
function say(words,bad=false){$('say').textContent=words;$('say').className=bad?'bad':'';}
function controls(){for(const id of ['device','sides','colour','look'])$(id).disabled=busy;$('scan').disabled=busy||!$('device').value;$('send').hidden=!held;$('send').disabled=busy;$('send').textContent=`Send ${held} page${held===1?'':'s'} to HR Pulse`;$('scan').textContent=held?'Scan more':'Start scan';}
async function api(path,body){
  let answer;try{answer=await fetch('/api/'+path,{method:body?'POST':'GET',headers:{'X-Caliber-HR-Scanner':KEY,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});}
  catch{throw Error('Caliber HR Scanner stopped. Close this window and press Scan again in HR Pulse.');}
  if(answer.headers.get('Content-Type')==='image/jpeg')return answer.arrayBuffer();
  const data=await answer.json();if(!answer.ok)throw Error(data.error);return data;
}
async function look(){
  busy=true;controls();say('Looking for the scanner…');
  try{
    const {devices,error}=await api('devices'),last=localStorage.getItem('scanner'),now=$('device').value;
    // The document scanners first; an office copier is listed after them.
    devices.sort((a,b)=>/ADS-|DR-C/i.test(b.name)-/ADS-|DR-C/i.test(a.name));
    $('device').replaceChildren(...devices.map(one=>{const option=document.createElement('option');option.value=one.id;option.textContent=one.name;return option;}));
    const pick=[now,last].find(id=>devices.some(one=>one.id===id));if(pick)$('device').value=pick;
    if(error||!devices.length)say(error||'No scanner found. Switch it on, check its USB cable and its Windows driver, then press Look again.',true);
    else say('Scanner ready. Put the papers in and press Start scan.');
  }catch(error){say(error.message,true);}
  finally{busy=false;controls();}
}
async function scan(){
  busy=true;controls();
  try{
    localStorage.setItem('scanner',$('device').value);
    const before=held;let job;
    await api('scan',{device:$('device').value,both:$('sides').value==='both',colour:$('colour').value==='colour'});
    do{await wait(400);job=await api('job');say(`Scanning… ${job.pages} page${job.pages===1?'':'s'}. Keep this window open.`);post('progress',{pages:job.pages});}while(job.running);
    held=job.pages;
    if(job.error)say(held?`${job.error} ${held} page${held===1?' is':'s are'} here already: scan the rest, or send these.`:job.error,true);
    else if(held===before)say('No page was scanned. Check the papers and try again.',true);
    // A glass takes one page at a time; a note must be read first. Else the pile goes at once.
    else if(job.flatbed||job.note)say(`${job.note||'One page scanned.'} Scan more, or send the ${held} page${held===1?'':'s'}.`,Boolean(job.note));
    else{await send();return;}
  }catch(error){say(error.message,true);}
  finally{busy=false;controls();}
}
/** One page after the other, each confirmed by HR Pulse. */
function give(index,bytes){return new Promise((done,refuse)=>{
  const hear=event=>{if(event.source!==opener_||event.origin!==home||event.data?.type!=='hr-scanner-ack'||event.data.nonce!==nonce||event.data.index!==index)return;end();done();};
  const timer=setTimeout(()=>{end();refuse(Error('HR Pulse did not answer. Keep its page open and press Send again.'));},30000);
  const end=()=>{clearTimeout(timer);window.removeEventListener('message',hear);};
  window.addEventListener('message',hear);post('page',{index,total:held,bytes},[bytes]);
});}
async function send(){
  busy=true;controls();
  try{
    for(let index=1;index<=held;index++){say(`Sending page ${index} of ${held} to HR Pulse…`);await give(index,await api('page/'+index));}
    sent=true;post('done',{total:held});await api('clear',{});window.close();say('Sent. You can close this window.');held=0;
  }catch(error){say(error.message,true);}
  finally{busy=false;controls();}
}
if(!known||!opener_||!/^[a-f0-9-]{36}$/i.test(nonce)){say('Open this window with "Scan from the scanner" in HR Pulse.',true);for(const id of ['look','device','sides','colour'])$(id).disabled=true;$('cancel').hidden=true;}
else{
  $('who').textContent=asked.get('name')||'one employee';if(DEMO)document.title='TEST scanner';
  $('look').onclick=()=>void look();$('scan').onclick=()=>void scan();$('send').onclick=()=>void send();$('cancel').onclick=()=>window.close();
  window.addEventListener('pagehide',()=>{if(!sent){try{fetch('/api/clear',{method:'POST',headers:{'X-Caliber-HR-Scanner':KEY},body:'{}',keepalive:true});}catch{/* forgotten after 15 minutes */}}});
  post('hello',{version:VERSION});
  void api('clear',{}).catch(()=>{}).then(look);
}
