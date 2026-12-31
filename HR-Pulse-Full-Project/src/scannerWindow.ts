/* Scan from the scanner (owner, 31 Dec 2026: "build step 2 Scan button"): the window of Caliber HR Scanner, the small
   program on the HR computer (integrations/hr-scanner), and the pages it hands over.

   A window, not a request from this page: HR Pulse also runs inside Caliber One and Pulse-II, where a browser keeps a framed
   page away from the computer's own programs. The window belongs to 127.0.0.1:4176; only messages from that address, from
   the window opened here and with this scan's own number are taken. */
import {inPulseII} from './hr-paths';

export const SCANNER='http://127.0.0.1:4176';
// Always from HR Pulse's own site: Pulse-II is not known to hand out the program.
export const SCANNER_PROGRAM=(inPulseII?'https://hrpulse.cmll.in':'')+'/downloads/Caliber-HR-Scanner.exe';
const MAX_PAGE=15_000_000,MAX_SCAN=40;
export type ScannerEvent={type:'ready'}|{type:'scanning';pages:number}|{type:'receiving';page:number;total:number}|{type:'done';files:File[]}|{type:'closed'}|{type:'missing'}|{type:'blocked'};
type Message={type?:string;nonce?:string;pages?:number;index?:number;total?:number;bytes?:unknown};
const jpeg=(bytes:Uint8Array)=>bytes.length>3&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff;

/** Opens the scanner's window for one employee. waitMs: how long the program may take to show itself. Returns "stop". */
export function openScanner(name:string,tell:(event:ScannerEvent)=>void,waitMs=8000){
  const nonce=crypto.randomUUID(),files:File[]=[];let over=false,met=false;
  const popup=window.open(SCANNER+'/#'+new URLSearchParams({nonce,origin:location.origin,name}),'caliber-hr-scanner-'+nonce,'popup,width=700,height=640');
  if(!popup){tell({type:'blocked'});return()=>{};}
  const end=(event?:ScannerEvent)=>{if(over)return;over=true;clearInterval(watch);clearTimeout(late);window.removeEventListener('message',hear);if(event)tell(event);};
  const close=()=>{try{popup.close();}catch{/* closed already */}};
  const hear=(event:MessageEvent<Message>)=>{
    if(event.origin!==SCANNER||event.source!==popup||event.data?.nonce!==nonce)return;
    const data=event.data;
    if(data.type==='hr-scanner-hello'){met=true;clearTimeout(late);tell({type:'ready'});}
    else if(data.type==='hr-scanner-progress')tell({type:'scanning',pages:Number(data.pages)||0});
    else if(data.type==='hr-scanner-page'){
      const index=Number(data.index),bytes=data.bytes instanceof ArrayBuffer?new Uint8Array(data.bytes):null;
      if(!bytes||bytes.length>MAX_PAGE||!jpeg(bytes)||!Number.isInteger(index)||index<1||index>MAX_SCAN)return;
      files[index-1]=new File([bytes as BlobPart],`scan-${index}.jpg`,{type:'image/jpeg'});
      tell({type:'receiving',page:index,total:Number(data.total)||index});
      popup.postMessage({type:'hr-scanner-ack',nonce,index},SCANNER);
    }
    else if(data.type==='hr-scanner-done'){
      const total=Number(data.total),got=files.filter(Boolean);
      if(!got.length||got.length!==total)return;
      end({type:'done',files:got});
    }
  };
  // The window of a computer without the program only shows the browser's own error, so silence means it is not there.
  const late=setTimeout(()=>{if(!met){close();end({type:'missing'});}},waitMs);
  const watch=setInterval(()=>{if(popup.closed)end({type:'closed'});},500);
  window.addEventListener('message',hear);
  return()=>{end();close();};
}
