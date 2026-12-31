import {afterEach,beforeEach,expect,it,vi} from 'vitest';
// @ts-expect-error no node types here
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {SCANNER,openScanner,type ScannerEvent} from './scannerWindow';
import DocumentIntake from './DocumentIntake';
import {api} from './api';

/* Owner, 31 Dec 2026: "build step 2 Scan button". The scanner itself is stood in for; the program is integrations/hr-scanner. */
vi.mock('./api',()=>({api:vi.fn(),savedSession:()=>({grant:'g'})}));
const taken=vi.fn();
vi.mock('./documentPages',async original=>({...await original<typeof import('./documentPages')>(),pagesOf:async(files:File[])=>{taken(files.map(file=>file.name));return files.map(()=>({blob:new Blob(['p']),picture:true}));}}));

const JPEG=()=>new Uint8Array([0xff,0xd8,0xff,0xe0]).buffer;
let popup:{closed:boolean;close:()=>void;postMessage:ReturnType<typeof vi.fn>},address='';
const nonce=()=>new URLSearchParams(address.split('#')[1]).get('nonce');
const say=(data:object,from:Partial<MessageEventInit>={})=>window.dispatchEvent(new MessageEvent('message',{data:{nonce:nonce(),...data},origin:SCANNER,source:popup as unknown as Window,...from}));
beforeEach(()=>{popup={closed:false,close(){this.closed=true;},postMessage:vi.fn()};vi.spyOn(window,'open').mockImplementation(url=>{address=String(url);return popup as unknown as Window;});URL.createObjectURL=vi.fn(()=>'blob:p');URL.revokeObjectURL=vi.fn();taken.mockReset();});
afterEach(()=>{cleanup();vi.useRealTimers();vi.restoreAllMocks();});

it('the pages come only from the scanner\'s own window, address and number, and each is confirmed',()=>{
  const heard:ScannerEvent[]=[];openScanner('RAMESH SAHU',event=>heard.push(event));
  expect(address.startsWith('http://127.0.0.1:4176/#')).toBe(true);
  expect(new URLSearchParams(address.split('#')[1]).get('origin')).toBe(location.origin);
  const page={type:'hr-scanner-page',index:1,total:1,bytes:JPEG()};
  say(page,{origin:'https://evil.test'});say(page,{source:window});say({...page,nonce:'other'});
  say({...page,bytes:new Uint8Array([1,2,3,4]).buffer});say({...page,index:41});
  expect(heard).toEqual([]);expect(popup.postMessage).not.toHaveBeenCalled();
  say({type:'hr-scanner-hello'});say(page);
  expect(popup.postMessage).toHaveBeenCalledWith({type:'hr-scanner-ack',nonce:nonce(),index:1},SCANNER);
  // "done" counts only when every page is here.
  say({type:'hr-scanner-done',total:2});expect(heard.some(event=>event.type==='done')).toBe(false);
  say({...page,index:2,total:2});say({type:'hr-scanner-done',total:2});
  expect((heard.at(-1) as {files:File[]}).files.map(file=>file.name)).toEqual(['scan-1.jpg','scan-2.jpg']);
});

it('no program, a closed window and a stopped pop-up are told apart',()=>{
  vi.useFakeTimers();const heard:string[]=[],tell=(event:ScannerEvent)=>heard.push(event.type);
  openScanner('A',tell);vi.advanceTimersByTime(8100);expect(heard).toEqual(['missing']);expect(popup.closed).toBe(true);
  heard.length=0;popup.closed=false;openScanner('A',tell);say({type:'hr-scanner-hello'});vi.advanceTimersByTime(60_000);expect(heard).toEqual(['ready']);
  popup.closed=true;vi.advanceTimersByTime(600);expect(heard).toEqual(['ready','closed']);
  vi.mocked(window.open).mockReturnValue(null);heard.length=0;openScanner('A',tell);expect(heard).toEqual(['blocked']);
});

const intake=()=>render(<DocumentIntake grant="g" person={{id:'l1',name:'RAMESH SAHU',employeeId:'CMLL90011'}} held={[]} onClose={()=>{}} onDirty={()=>{}} onSaved={()=>{}} onDone={()=>{}}/>);
it('Scan button: the scanned pages go through the same reading and check as a file',async()=>{
  vi.mocked(api).mockImplementation(async(_grant,_path,_method,body)=>({pages:(body as {pages:unknown[]}).pages.map(()=>({document:'PAN',sure:true,side:'',holder:'',other:false,details:{}}))}) as never);
  intake();fireEvent.click(screen.getByRole('button',{name:'Scan from the scanner'}));
  say({type:'hr-scanner-hello'});expect((await screen.findByRole('status')).textContent).toContain('press Start scan');
  say({type:'hr-scanner-page',index:1,total:1,bytes:JPEG()});say({type:'hr-scanner-done',total:1});
  await screen.findByRole('heading',{name:'Check before saving'});
  expect(taken).toHaveBeenCalledWith(['scan-1.jpg']);
  // A scanned page is never offered as the candidate photo.
  expect([...screen.getByLabelText<HTMLSelectElement>('Document name of page 1').options].map(one=>one.text)).not.toContain('Candidate photo');
  expect(screen.getByRole('button',{name:'Scan more'})).toBeTruthy();
});

it('a computer without the program is shown how to install it, and files still work',async()=>{
  intake();vi.useFakeTimers();fireEvent.click(screen.getByRole('button',{name:'Scan from the scanner'}));
  vi.advanceTimersByTime(8100);vi.useRealTimers();
  await waitFor(()=>expect(screen.getByRole('alert').textContent).toContain('not running on this computer'));
  expect(screen.getByRole('link',{name:'Download Caliber HR Scanner'}).getAttribute('href')).toBe('/downloads/Caliber-HR-Scanner.exe');
  expect(screen.getByRole('button',{name:'Choose files'})).toBeTruthy();
});

it('the program offered for download is the one built from the sources here; its window answers the live addresses only',()=>{
  const folder='integrations/hr-scanner/',sum=(data:string,as='utf8')=>createHash('sha256').update(data,as).digest('hex'),built=JSON.parse(readFileSync(folder+'build.json','utf8'));
  const text=['CaliberHrScanner.cs','scanner.html','scanner.js'].map(name=>readFileSync(folder+name,'utf8').replace(/\r/g,'')).join('');
  expect(built.source,'run integrations/hr-scanner/build.ps1').toBe(sum(text));
  expect(built.exe).toBe(sum(readFileSync('public/downloads/Caliber-HR-Scanner.exe','latin1' as 'utf8'),'latin1'));
  expect(text).toContain("const ALLOWED=['https://hrpulse.cmll.in','https://pulse-ll.cmll.in'];");
  expect(text).not.toMatch(/postMessage\([^)]*'\*'/);
  // The MIS scanner program keeps its own port.
  expect(text).toContain('Port = 4176');
});
