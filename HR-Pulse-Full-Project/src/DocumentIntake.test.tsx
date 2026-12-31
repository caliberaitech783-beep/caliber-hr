import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {readFileSync} from 'node:fs';
import EmployeeView,{type ViewBlock} from './EmployeeView';
import {KIND_OF,kindFor,picturesPdf,placed,readPages,type Page} from './documentPages';
import {planDetails,type FormView} from './documentDetails';
import {EMPLOYEE_DOCUMENT_NAMES} from './employeeUpdateSections';
import {api} from './api';
// The kinds the server keeps, read by the test only.
// @ts-expect-error a server file without types
import {CHECKLIST_OF} from '../server/person-scans.mjs';

/* Owner, 31 Dec 2026: "scan multiple documents … saved as per the documents name … for single person"; "Fill blank boxes too …
   bank stays typed by HR"; docs/Document-Scanner-Preview.html, "Build step 1". Every person and number is made up. */
vi.mock('./api',()=>({api:vi.fn(),savedSession:()=>({grant:'g'})}));
vi.mock('./joiningDrafts',()=>({getEmployeeDocument:async()=>undefined}));
const pile={pages:[] as {blob:Blob;picture:boolean}[],fail:''};
vi.mock('./documentPages',async original=>({...await original<typeof import('./documentPages')>(),
  pagesOf:async()=>{if(pile.fail)throw Error(pile.fail);return pile.pages;},
  documentFile:async(title:string,pages:unknown[])=>({name:title+(pages.length>2?'.pdf':'.jpg'),blob:new Blob(['x'])})}));

const said=(document:string,more={})=>({document,sure:true,side:'',holder:'',other:false,details:{},...more});
const AADHAAR='Aadhaar (masked display)',BANK='Bank proof / cancelled cheque';
const answers=[
  said(AADHAAR,{side:'front',details:{dob:'1988-06-14',uid:'234567890124'}}),said(AADHAAR,{side:'back',details:{address:'S/O: Mohan Sahu, Ward 4, Sample Village 486001',relationName:'Mohan Sahu'}}),
  said('PAN',{side:'front',details:{pan:'ABCPX1234K'}}),said('Driving licence',{side:'front',details:{licenceNumber:'MP66 20210012345',validUptoTR:'2029-08-09'}}),
  said(BANK),said('Unknown',{sure:false}),said('PAN',{other:true,holder:'SURESH PATEL',details:{pan:'AAAPX1111B'}}),said('Blank page'),
];
const record:FormView={line:3,form:null,today:'2026-12-31',values:{fatherName:'',dob:'1986-06-14',aadhaar:'',address:'Ward 4',pin:'',pan:'',accountNo:''},draft:{caste:'OBC'},draftVersion:2,draftReasons:{},waiting:null,licence:{dlNo:'',dlTillLabel:''}};
const blocks:ViewBlock[]=[{name:'Bank Details',items:[{key:'b',label:'Bank Name',value:''}]},{name:'Document Checklist',items:[{key:'d1',label:AADHAAR,value:''},{key:'d2',label:BANK,value:'old.jpg'}]}];
const person={id:'l1',name:'RAMESH KUMAR SAHU',employeeId:'CMLL90011',site:'Majri OB',status:'ACTIVE'};
const posts:{path:string;body:any}[]=[];
let view:FormView,refuse:(path:string,body:any)=>unknown;
function serve(mayAdd=true){
  let read=0;
  vi.mocked(api).mockImplementation(async(_grant,path,method,body)=>{
    const text=String(path);
    if(method==='POST')posts.push({path:text,body});
    if(method==='POST'){const said=refuse(text,body);if(said!==undefined)return said as never;}
    if(text==='documents/read'){const list=(body as {pages:unknown[]}).pages.map(()=>answers[read++]);return {pages:list} as never;}
    if(text==='person-form'&&(body as {action:string}).action==='check')return {duplicates:{}} as never;
    if(text==='person-form')return {draft:true,version:3} as never;
    if(text==='licence-updates')return {saved:true,first:true} as never;
    if(text==='person-scans')return {missing:[]} as never;
    if(text.startsWith('person-form?'))return view as never;
    if(text.endsWith('/scans'))return {documents:[],mayAdd} as never;
    return {name:person.name,sources:[]} as never;
  });
}
const closed=vi.fn();
async function open(who=person){
  render(<EmployeeView employee={who} blocks={blocks} tone="green" grant="g" onClose={closed} onAssets={()=>{}}/>);
  fireEvent.click(screen.getByRole('button',{name:/Document Checklist/}));
}
async function upload(){
  await open();
  fireEvent.click(await screen.findByRole('button',{name:'Scan or upload documents'}));
  fireEvent.change(screen.getByLabelText('Documents to upload'),{target:{files:[new File(['x'],'pile.pdf',{type:'application/pdf'})]}});
  await screen.findByRole('heading',{name:'Check before saving'});
}
const choose=(page:number,name:string)=>fireEvent.change(screen.getByLabelText(`Document name of page ${page}`),{target:{value:name}});
const saveAll=()=>screen.getByRole('button',{name:/^Save all/}) as HTMLButtonElement;
beforeEach(()=>{vi.mocked(api).mockReset();posts.length=0;closed.mockReset();pile.fail='';pile.pages=answers.map(()=>({blob:new Blob(['p']),picture:false}));view=structuredClone(record);refuse=()=>undefined;URL.createObjectURL=vi.fn(()=>'blob:p');URL.revokeObjectURL=vi.fn();serve();});
afterEach(cleanup);

it('every name of the checklist has the kind the server keeps it under',()=>{
  expect(Object.keys(KIND_OF).sort()).toEqual([...EMPLOYEE_DOCUMENT_NAMES].sort());
  for(const [name,kind] of Object.entries(KIND_OF))expect((CHECKLIST_OF as Record<string,string>)[kind]).toBe(name);
  expect(kindFor('Driving licence',[{side:'front'}])).toBe('DL_FRONT');expect(kindFor('Driving licence',[{side:'back'}])).toBe('DL_BACK');
  expect(kindFor('Driving licence',[{side:'both'}])).toBe('DL_COMPLETE');expect(kindFor('Driving licence',[{side:'front'},{side:'back'}])).toBe('DL_COMPLETE');
});

it('the pile is sorted, two pages wait for HR, and each document is saved once under its name',async()=>{
  await upload();
  expect(saveAll().disabled).toBe(true);
  expect(within(screen.getByRole('group',{name:'Another name on the paper'})).getByText('SURESH PATEL')).toBeTruthy();
  expect(within(screen.getByRole('group',{name:AADHAAR})).getAllByRole('img').length).toBe(2);
  expect(screen.getByRole('group',{name:BANK}).textContent).toContain('this will replace it');
  expect(screen.getByRole('group',{name:'Left out'})).toBeTruthy();
  choose(6,'Medical fitness certificate');expect(saveAll().disabled).toBe(true);
  choose(7,'Leave out');expect(saveAll().disabled).toBe(false);
  fireEvent.click(saveAll());
  await screen.findByRole('heading',{name:'Details read from the papers'});
  const kept=posts.filter(post=>post.path==='person-scans').map(post=>[post.body.kind,post.body.checklist,post.body.file.name]);
  expect(kept).toEqual([['AADHAAR',true,'Aadhaar - CMLL90011.jpg'],['PAN',true,'PAN - CMLL90011.jpg'],['PASSBOOK',true,'Bank proof - CMLL90011.jpg'],['MEDICAL',true,'Medical fitness certificate - CMLL90011.jpg'],['DL_FRONT',true,'Driving licence - CMLL90011.jpg']]);
  // The reader was asked four pages at a time, with the page before.
  expect(posts.filter(post=>post.path==='documents/read').map(post=>[post.body.pages.length,post.body.previous])).toEqual([[4,''],[4,'Driving licence']]);
});

it('blank boxes go into the shared draft, a different one waits for HR, the licence is a first entry, bank is never filled',async()=>{
  await upload();choose(6,'Leave out');choose(7,'Leave out');fireEvent.click(saveAll());
  await screen.findByRole('heading',{name:'Details read from the papers'});
  const save=screen.getByRole('button',{name:'Save these details'}) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  expect(screen.getByText(/Bank details are not filled/)).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Use 14-06-1988'));fireEvent.click(screen.getByLabelText('Keep Ward 4'));
  fireEvent.click(screen.getByLabelText('Fill PIN code'));
  expect(save.disabled).toBe(false);fireEvent.click(save);
  await screen.findByText(/4 details put in the draft/);
  const draft=posts.find(post=>post.path==='person-form'&&post.body.action==='draft')!.body;
  expect(draft).toMatchObject({person:'l1',line:3,form:null,request:null,draftVersion:2});
  expect(draft.fields).toEqual({caste:'OBC',fatherName:'Mohan Sahu',dob:'1988-06-14',aadhaar:'234567890124',pan:'ABCPX1234K'});
  expect(posts.find(post=>post.path==='licence-updates')!.body).toEqual({action:'keep',person:'l1',dlNo:'MP66 20210012345',dlTill:'2029-08-09'});
  expect(screen.getByRole('status').textContent).toContain('Driving licence saved (first entry)');
});

it('a document that is refused stays with its reason; the others are saved and not sent again',async()=>{
  refuse=(path,body)=>{if(path==='person-scans'&&body.kind==='PAN')throw Error('The connection was lost.');};
  await upload();choose(6,'Leave out');choose(7,'Leave out');fireEvent.click(saveAll());
  await waitFor(()=>expect(screen.getByRole('group',{name:'PAN'}).textContent).toContain('Not saved: The connection was lost.'));
  expect(screen.queryByRole('group',{name:AADHAAR})).toBeNull();
  refuse=()=>undefined;posts.length=0;fireEvent.click(saveAll());
  await screen.findByRole('heading',{name:'Details read from the papers'});
  expect(posts.filter(post=>post.path==='person-scans').map(post=>post.body.kind)).toEqual(['PAN']);
});

it('pages that could not be read are named by HR, or read again on asking',async()=>{
  refuse=path=>{if(path==='documents/read')throw Error('Gemini quota is temporarily unavailable.');};
  await upload();
  const group=screen.getByRole('group',{name:'Not recognised'});
  expect(within(group).getAllByRole('img').length).toBe(8);expect(group.textContent).toContain('Gemini quota');
  refuse=()=>undefined;
  fireEvent.click(within(group).getByRole('button',{name:'read them again'}));
  await screen.findByRole('group',{name:AADHAAR});
});

it('another login changed the draft meanwhile: nothing is written over, the record is read again',async()=>{
  refuse=(path,body)=>path==='person-form'&&body.action==='draft'?{conflict:{message:'HR Two saved a draft of this employee.'}}:undefined;
  view.values={...view.values,dob:'',address:''};
  await upload();choose(6,'Leave out');choose(7,'Leave out');fireEvent.click(saveAll());
  fireEvent.click(await screen.findByRole('button',{name:'Save these details'}));
  await screen.findByText(/HR Two saved a draft of this employee\..*read again/);
  expect(posts.some(post=>post.path==='licence-updates')).toBe(false);
});

it('leaving with pages not saved asks once; a file that cannot be opened says why',async()=>{
  await upload();
  fireEvent.click(screen.getByRole('button',{name:'Close details'}));
  expect(closed).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Stay here'}));expect(screen.getByRole('heading',{name:'Check before saving'})).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:/Bank Details/}));fireEvent.click(screen.getByRole('button',{name:'Leave without saving'}));
  expect(screen.getByRole('region',{name:'Bank Details'})).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Close details'}));expect(closed).toHaveBeenCalledTimes(1);
  cleanup();pile.fail='pile.pdf has a password. Remove the password and choose it again.';
  await open();fireEvent.click(await screen.findByRole('button',{name:'Scan or upload documents'}));
  fireEvent.change(screen.getByLabelText('Documents to upload'),{target:{files:[new File(['x'],'pile.pdf')]}});
  expect((await screen.findByRole('alert')).textContent).toContain('has a password');
});

it('no upload for a login that only reads, nor for an employee who has left',async()=>{
  serve(false);await open();await screen.findByText('1 of 16 filled');expect(screen.queryByRole('button',{name:'Scan or upload documents'})).toBeNull();
  cleanup();serve();await open({...person,status:'LEFT'});await waitFor(()=>expect(vi.mocked(api).mock.calls.some(call=>String(call[1]).endsWith('/scans'))).toBe(true));
  expect(screen.queryByRole('button',{name:'Scan or upload documents'})).toBeNull();
});

const page=(name:string,details:Page['details']):Page=>({id:1,blob:new Blob(),url:'',picture:false,name,side:'',holder:'',other:false,same:false,details,guess:'',turn:0,unread:''});
it('the details: two different cards are never mixed, a wrong number is not filled, a licence on record needs Update licence',()=>{
  const two=planDetails([page(AADHAAR,{uid:'234567890124'}),page(AADHAAR,{uid:'345678901234',relationName:'Someone'})],record);
  expect(two.rows).toEqual([]);expect(two.notes[0]).toContain('two different cards');
  expect(planDetails([page(AADHAAR,{uid:'234567890125'})],record).rows[0]).toMatchObject({field:'aadhaar',state:'wrong'});
  expect(planDetails([page('PAN',{pan:'ABCPX1234K'})],{...record,values:{pan:'abcpx1234k'}}).rows[0].state).toBe('same');
  const dl=page('Driving licence',{licenceNumber:'MP66 1',validUptoNT:'2030-01-01'});
  expect(planDetails([dl],{...record,licence:{dlNo:'MP66 1',dlTillLabel:'01-01-2025'}}).licence?.state).toBe('update');
  expect(planDetails([dl],{...record,licence:{dlNo:'MP66 1',dlTillLabel:'01-01-2030'}}).licence?.state).toBe('same');
  expect(planDetails([dl],{...record,licence:{dlNo:'XX',dlTillLabel:''}}).licence?.state).toBe('update');
  expect(planDetails([page('Driving licence',{licenceNumber:'MP66 1',validUptoNT:'2020-01-01'})],record).licence?.why).toContain('expired');
  expect(planDetails([dl],{...record,licence:null})).toMatchObject({licence:null});
});

it('an unsure page keeps its name only as a hint, and a photo is taken from a picture file only',()=>{
  const blank=page('',{});
  expect(placed(blank,said('PAN',{sure:false}))).toMatchObject({name:'',guess:'PAN'});
  expect(placed(blank,said('Candidate photo'))).toMatchObject({name:'',guess:'Candidate photo'});
  expect(placed({...blank,picture:true},said('Candidate photo')).name).toBe('Candidate photo');
});

it('after two groups that fail nothing more is asked of the reader',async()=>{
  refuse=()=>{throw Error('down');};
  const out=await readPages('g','A B',Array.from({length:20},(_,id)=>({...page('',{}),id,blob:new Blob(['p'])})),()=>{});
  expect(posts.length).toBe(2);expect(out.length).toBe(20);expect(out.every(one=>one.unread==='down')).toBe(true);
});

it('a document of many pages is a PDF that opens with all its pages',async()=>{
  const jpeg=Uint8Array.from(atob('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z'),c=>c.charCodeAt(0));
  const file=picturesPdf([1,2,3].map(()=>({bytes:jpeg,width:100,height:50})));
  const bytes=await new Promise<Uint8Array>(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(new Uint8Array(reader.result as ArrayBuffer));reader.readAsArrayBuffer(file);});
  const pdfjs=await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf=await pdfjs.getDocument({data:bytes,stopAtErrors:true}).promise;
  expect(pdf.numPages).toBe(3);expect((await pdf.getPage(3)).getViewport({scale:1}).width).toBe(842);
});

it('the bank account is never asked of the reader',()=>{
  const reader=readFileSync('server/document-reader.mjs','utf8');
  expect(reader).toContain('Never return a bank account number or IFSC');
});
