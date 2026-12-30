import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {Drill} from './Dashboard';
import {aadhaarFill,isoDay,licenceTill} from './PersonScans';
import {readGeminiAadhaar,readGeminiDrivingLicence} from './geminiOcr';

/* The Aadhaar card scan and the driving licence scan on the employee form (owner, 29 Dec 2026): mandatory, the joining
   form's own scan boxes, drawn through the real panel. The reader is a stand-in; the person is made up. */
vi.mock('./api',async original=>({...await original<typeof import('./api')>(),savedSession:()=>({grant:'a'.repeat(43)})}));
vi.mock('./geminiOcr',()=>({prepareImage:vi.fn(async(file:File)=>file),readGeminiAadhaar:vi.fn(),readGeminiDrivingLicence:vi.fn()}));
beforeEach(()=>{URL.createObjectURL=vi.fn(()=>'blob:scan');URL.revokeObjectURL=vi.fn();});
afterEach(()=>{vi.unstubAllGlobals();vi.mocked(readGeminiAadhaar).mockReset();vi.mocked(readGeminiDrivingLicence).mockReset();});
const grant='a'.repeat(43);
const MANDATORY=['fatherName','dob','aadhaar','address','pin','uan'];
const entry=(name:string)=>({source:'UPLOAD',name,by:'HR One',at:'2026-12-29T06:00:00.000Z'});
function server({driver=true,values={}}:{driver?:boolean;values?:Record<string,string>}={}){
  const calls:{url:string;method:string;body?:Record<string,unknown>}[]=[],have=new Set<string>();
  const scans=()=>{const aadhaar=have.has('AADHAAR')?entry('aadhaar.jpg'):null,licence=driver?{complete:have.has('DL_COMPLETE')?entry('combined.jpg'):null,front:have.has('DL_FRONT')?entry('front.jpg'):null,back:have.has('DL_BACK')?entry('back.jpg'):null,joining:false}:null,bank=have.has('PASSBOOK')?entry('passbook.jpg'):null,photo=have.has('PHOTO')?entry('face.jpg'):null;
    return {person:'p1',aadhaar,licence,bank,photo,missing:[...(aadhaar?[]:['Aadhaar card scan']),...(licence&&!licence.complete&&!(licence.front&&licence.back)?['Driving licence scan']:[]),...(bank?[]:['Bank passbook scan']),...(photo?[]:['Candidate photo'])]};};
  vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
    const body=init?.body?JSON.parse(String(init.body)):undefined,method=init?.method||'GET';calls.push({url,method,body});
    if(url.includes('dashboard/list'))return Response.json({title:'SAMPLE DRIVER',columns:[],rows:[],total:0,detail:{name:'SAMPLE DRIVER',sub:'CMLL90011 · TIPPER DRIVER · Dhoptala OC',chips:[],sections:[],form:'p1'}});
    if(url.includes('person-scans')&&url.includes('file=PHOTO'))return Response.json({mime:'image/jpeg',name:'face.jpg',data:'/9j/4AEC'});
    if(url.includes('person-scans')){if(method==='POST')have.add(String(body?.kind));return Response.json(scans());}
    if(url.includes('person-form')&&url.includes('status=1'))return Response.json({status:'Working',absent:0,lastPresent:'2026-12-28',note:''});
    if(url.includes('person-form')&&method==='GET')return Response.json({mandatory:MANDATORY,lists:{},person:{id:'p1',code:'CMLL90011',name:'SAMPLE DRIVER',site:'Dhoptala OB 2nd',gone:false,source:'Excel import in HR'},
      values:{designation:'TIPPER DRIVER',...values},line:3,form:null,referenceTypes:[],workingHours:[],today:'2026-12-29',rhr:['Virat Singh'],waiting:null,...(driver?{licence:{dlNo:'',dlTillLabel:'',expired:false}}:{})});
    if(url.includes('licence-updates')&&method==='GET')return Response.json({person:{id:'p1',code:'CMLL90011',name:'SAMPLE DRIVER',site:'Dhoptala OB 2nd',designation:'TIPPER DRIVER',dlNo:'',dlTill:'',dlTillLabel:''},rhr:['Virat Singh'],pending:null,minutes:15,today:'2026-12-29',firstEntry:true});
    return Response.json({});
  }));
  return calls;
}
const panel=()=>render(<div className="dash"><Drill grant={grant} first={{k:'person',id:'p1'}} from="Overview" month="" site="" close={()=>{}}/></div>);
const picture=(name:string)=>new File([new Uint8Array([0xff,0xd8,0xff,0xe0,1,2])],name,{type:'image/jpeg'});
const card={name:'SAMPLE DRIVER',dob:'12/06/1990',gender:'Male',uid:'2345 6784 0014',address:'Ward 4, Sample village, Dist. Chandrapur, Maharashtra 442401',relationName:'SAMPLE FATHER'};

it('what the card gives the form: blank boxes are filled, a box that differs is only shown, a masked number is not taken',()=>{
  expect(isoDay('12/06/1990')).toBe('1990-06-12');expect(isoDay('1990-06-12')).toBe('1990-06-12');expect(isoDay('June 1990')).toBe('');
  const out=aadhaarFill(card,{fatherName:'',dob:'1990-06-12',aadhaar:'234567840005',address:'',pin:''});
  expect(out.fill).toEqual({fatherName:'SAMPLE FATHER',address:'Ward 4, Sample village, Dist. Chandrapur, Maharashtra 442401',pin:'442401'});
  expect(out.differ).toEqual([{field:'aadhaar',label:'Aadhaar number',card:'234567840014',now:'234567840005'}]);
  expect(out.read).toEqual(['Father\'s name','Date of birth','Aadhaar number','Village / Address','PIN code']);
  expect(aadhaarFill({...card,uid:'XXXX XXXX 4821',address:''},{}).fill).toEqual({fatherName:'SAMPLE FATHER',dob:'1990-06-12'});
  // The licence's validity: the transport date first, then the non-transport, then the last date read.
  const licence={name:'',dob:'',licenceNumber:'MH34 20190001234',classDetails:[],issueDate:'',validUptoTR:'14-08-2029',validUptoNT:'14-08-2039',validUpto:['14-08-2039']};
  expect(licenceTill(licence)).toBe('2029-08-14');expect(licenceTill({...licence,validUptoTR:''})).toBe('2039-08-14');expect(licenceTill({...licence,validUptoTR:'',validUptoNT:'',validUpto:[]})).toBe('');
});

it('the three scans are mandatory for a driver: listed first, counted, and both actions require them',async()=>{
  server();panel();
  const form=await screen.findByRole('region',{name:'Employee form'}),box=await within(form).findByRole('group',{name:'Scan documents'});
  await within(box).findByText(/Missing: upload the Aadhaar card/);
  expect(within(box).getByText(/Missing: upload the front and back of the driving licence/)).toBeTruthy();
  expect(within(box).getByText(/Missing: upload the first page of the bank passbook, or a cancelled cheque/)).toBeTruthy();
  // 6 boxes + Employee ID and Name + the licence's two + the four scans (the candidate photo with them) = 14; only ID and Name are on record.
  const need=within(form).getByRole('group',{name:'Mandatory boxes'});
  await waitFor(()=>expect(need.textContent).toContain('Mandatory filled 2 / 14'));expect(need.textContent).toMatch(/Still missing.*Aadhaar card scan.*Driving licence scan.*Bank passbook scan.*Candidate photo.*Father's name/);
  fireEvent.change(within(form).getByLabelText(/^UAN/),{target:{value:'100200300400'}});
  expect((within(form).getByRole('button',{name:'Send OTP to RHR'}) as HTMLButtonElement).disabled).toBe(true);
  expect((within(form).getByRole('button',{name:'Keep in waiting list'}) as HTMLButtonElement).disabled).toBe(true);
  expect(within(form).getByText('Waiting list and OTP require the Aadhaar card scan, Driving licence scan, Bank passbook scan and Candidate photo.')).toBeTruthy();
});

it('other staff are asked the Aadhaar and the bank passbook scan, no licence; each upload is kept at once, and Send OTP opens once both are on record',async()=>{
  const calls=server({driver:false,values:{aadhaar:'234567840005'}});vi.mocked(readGeminiAadhaar).mockResolvedValue(card);panel();
  const form=await screen.findByRole('region',{name:'Employee form'}),box=await within(form).findByRole('group',{name:'Scan documents'});
  await within(box).findByText(/Missing: upload the Aadhaar card/);
  expect(within(box).queryByRole('region',{name:'Driving licence scan'})).toBeNull();
  fireEvent.change(within(box).getByLabelText('Choose Aadhaar Card files'),{target:{files:[picture('aadhaar.jpg')]}});
  fireEvent.click(within(box).getByText('Save as complete Aadhaar'));
  await within(box).findByText(/On record: aadhaar\.jpg · uploaded by HR One on 29-12-2026/);
  const kept=calls.find(call=>call.url.includes('person-scans')&&call.method==='POST')!;
  expect(kept.body).toMatchObject({person:'p1',kind:'AADHAAR',file:{name:'aadhaar.jpg'}});expect(String((kept.body!.file as {data:string}).data).length).toBeGreaterThan(4);
  // The blank boxes are filled from the card; the Aadhaar number on the form differs and is left for HR to choose.
  await waitFor(()=>expect((within(form).getByLabelText(/^Father's name/) as HTMLInputElement).value).toBe('SAMPLE FATHER'));
  expect((within(form).getByLabelText(/^Date of birth/) as HTMLInputElement).value).toBe('1990-06-12');
  expect((within(form).getByLabelText(/^PIN code/) as HTMLInputElement).value).toBe('442401');
  expect((within(form).getByLabelText(/^Aadhaar number/) as HTMLInputElement).value).toBe('234567840005');
  fireEvent.click(within(within(box).getByRole('list',{name:'The card and the form differ'})).getByRole('button',{name:'Use the card\'s value'}));
  expect((within(form).getByLabelText(/^Aadhaar number/) as HTMLInputElement).value).toBe('234567840014');
  expect(within(form).getByRole('group',{name:'Mandatory boxes'}).textContent).not.toContain('Aadhaar card scan');
  // 29 Dec 2026: the bank passbook scan is still missing, so Send OTP still waits; it is only kept, no reader is asked.
  expect((within(form).getByRole('button',{name:'Send OTP to RHR'}) as HTMLButtonElement).disabled).toBe(true);
  expect(within(form).getByText('Waiting list and OTP require the Bank passbook scan and Candidate photo.')).toBeTruthy();
  const bank=within(box).getByRole('region',{name:'Bank passbook scan'});
  expect(within(bank).getByRole('button',{name:'Upload Bank Passbook'})).toBeTruthy();
  fireEvent.change(within(bank).getByLabelText('Bank passbook file'),{target:{files:[picture('passbook.jpg')]}});
  await within(bank).findByText(/On record: passbook\.jpg · uploaded by HR One on 29-12-2026/);
  expect(calls.filter(call=>call.url.includes('person-scans')&&call.method==='POST').map(call=>call.body!.kind)).toEqual(['AADHAAR','PASSBOOK']);
  expect(vi.mocked(readGeminiAadhaar)).toHaveBeenCalledTimes(1);
  expect(within(bank).getByRole('button',{name:'Scan again'})).toBeTruthy();expect(within(bank).getByRole('button',{name:'View'})).toBeTruthy();
  await waitFor(()=>expect(within(form).getByRole('group',{name:'Mandatory boxes'}).textContent).not.toContain('Bank passbook scan'));
  // The candidate photo is mandatory too (29 Dec 2026): Send OTP opens only once it is on record as well.
  expect((within(form).getByRole('button',{name:'Send OTP to RHR'}) as HTMLButtonElement).disabled).toBe(true);
  expect(within(form).getByText('Waiting list and OTP require the Candidate photo.')).toBeTruthy();
  fireEvent.change(within(box).getByLabelText('Candidate photo file'),{target:{files:[picture('face.jpg')]}});
  await waitFor(()=>expect(within(form).getByRole('group',{name:'Mandatory boxes'}).textContent).not.toContain('Candidate photo'));
  for(const name of ['Send OTP to RHR','Keep in waiting list'])expect((within(form).getByRole('button',{name}) as HTMLButtonElement).disabled).toBe(true);
});

it('the licence scan keeps front and back, changes nothing by itself, and hands the number and validity to Update licence',async()=>{
  const calls=server();panel();
  vi.mocked(readGeminiDrivingLicence).mockResolvedValue({name:'SAMPLE DRIVER',dob:'',licenceNumber:'mh34 20190001234',classDetails:[{code:'TRANS',issuedBy:'',dateOfIssue:'',vehicleCategory:'',badgeNumber:'',badgeIssuedDate:'',badgeIssuedBy:''}],issueDate:'',validUptoTR:'14-08-2029',validUptoNT:'',validUpto:['14-08-2029']});
  const form=await screen.findByRole('region',{name:'Employee form'}),box=await within(form).findByRole('region',{name:'Driving licence scan'});
  const picker=within(box).getByLabelText('Choose Driving Licence files');
  expect(picker).toHaveAttribute('multiple');
  const front=picture('front.jpg'),back=picture('back.jpg');
  fireEvent.change(picker,{target:{files:[back,front]}});
  fireEvent.click(within(box).getByText('Swap sides'));
  expect(readGeminiDrivingLicence).not.toHaveBeenCalled();
  fireEvent.click(within(box).getByText('Save both sides'));
  await within(box).findByText(/On record\. Front: front\.jpg/);
  expect(calls.filter(call=>call.url.includes('person-scans')&&call.method==='POST').map(call=>call.body!.kind)).toEqual(['DL_FRONT','DL_BACK']);
  await within(box).findByText(/Nothing is changed by the scan/);
  expect(calls.filter(c=>c.url.includes('person-scans')&&c.method==='POST').map(c=>(c.body!.file as {name:string}).name)).toEqual(['front.jpg','back.jpg']);
  expect(calls.some(call=>call.url.includes('licence-updates')&&call.method==='POST')).toBe(false);
  fireEvent.click(within(box).getByRole('button',{name:'Use in Update licence'}));
  const update=await screen.findByRole('region',{name:'Update licence'});
  await waitFor(()=>expect((within(update).getByLabelText('New DL number') as HTMLInputElement).value).toBe('MH34 20190001234'));
  expect((within(update).getByLabelText('New DL valid upto') as HTMLInputElement).value).toBe('2029-08-14');
});

/* 29 Dec 2026: "also add upload candidate photo also at side of bank passbook scan"; then "yes make candidate photo mandatory":
   starred, counted and listed with the other scans, and Send OTP waits for it while Keep in waiting list does not. */
it('the candidate photo sits after the bank passbook: mandatory, a picture only, kept at once and shown, and it is counted and listed until it is on record',async()=>{
  const calls=server({driver:false});panel();
  const form=await screen.findByRole('region',{name:'Employee form'}),box=await within(form).findByRole('group',{name:'Scan documents'});
  const tile=await within(box).findByRole('region',{name:'Candidate photo'});
  const tiles=[...box.querySelectorAll('section.dash-scan')].map(one=>one.getAttribute('aria-label'));
  expect(tiles.indexOf('Candidate photo')).toBe(tiles.indexOf('Bank passbook scan')+1);
  expect(tile.querySelector('b.req')).toBeTruthy();expect(tile.className).toContain('miss');expect(tile.textContent).toContain('Missing: upload the photo of the employee. Send OTP waits for it.');
  const need=within(form).getByRole('group',{name:'Mandatory boxes'});
  await waitFor(()=>expect(within(need).getByRole('button',{name:'Candidate photo'})).toBeTruthy());
  const count=()=>need.textContent!.match(/Mandatory filled (\d+) \/ (\d+)/)!.slice(1).map(Number),[filled,total]=count();
  // Three scans are asked of other staff: the Aadhaar card, the bank passbook and the photo.
  expect(total).toBe(MANDATORY.length+2+3);
  const input=within(tile).getByLabelText('Candidate photo file') as HTMLInputElement;
  expect(input.accept).not.toContain('pdf');
  fireEvent.change(input,{target:{files:[picture('face.jpg')]}});
  await within(tile).findByText(/On record: face\.jpg · uploaded by HR One/);
  expect(calls.find(call=>call.method==='POST'&&call.body?.kind==='PHOTO')!.body).toMatchObject({person:'p1',kind:'PHOTO',file:{name:'face.jpg'}});
  // The picture on record is shown in the tile, and the photo leaves the missing list.
  await waitFor(()=>expect(within(tile).getByAltText('Photo of SAMPLE DRIVER')).toBeTruthy());
  expect(within(tile).getByRole('button',{name:'Change photo'})).toBeTruthy();expect(within(tile).getByRole('button',{name:'View'})).toBeTruthy();
  expect(count()).toEqual([filled+1,total]);expect(within(need).queryByRole('button',{name:'Candidate photo'})).toBeNull();
});
it('saves both Aadhaar photos as one scan and never sends an incomplete licence',async()=>{
  const calls=server();panel();
  const box=await screen.findByRole('region',{name:'Aadhaar card scan'});
  const front=picture('front.jpg'),back=picture('back.jpg');
  const bitmap={width:10,height:10,close:vi.fn()};
  vi.stubGlobal('createImageBitmap',vi.fn(async()=>bitmap));
  const drawImage=vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({fillRect:vi.fn(),drawImage} as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype,'toBlob').mockImplementation(done=>done(front));
  try{
    const picker=within(box).getByLabelText('Choose Aadhaar Card files');
    expect(picker).toHaveAttribute('multiple');
    fireEvent.change(picker,{target:{files:[front,back]}});
    fireEvent.click(within(box).getByText('Save both sides'));
    await within(box).findByText(/On record: aadhaar/);
    expect(drawImage).toHaveBeenCalledTimes(2);
    expect(readGeminiAadhaar).toHaveBeenCalledWith(expect.objectContaining({name:'aadhaar-front-and-back.jpg'}),grant);
    const licence=screen.getByRole('region',{name:'Driving licence scan'});
    fireEvent.change(within(licence).getByLabelText('Capture Driving Licence'),{target:{files:[front]}});
    expect(within(licence).queryByText('Save both sides')).toBeNull();
    expect(calls.filter(c=>c.method==='POST').map(c=>c.body?.kind)).toEqual(['AADHAAR']);
  }finally{vi.restoreAllMocks();}
});

it('saves a combined driving licence once and reads that single file without another upload',async()=>{
  const calls=server();panel();
  const box=within(await screen.findByRole('region',{name:'Driving licence scan'}));
  const file=picture('combined.jpg');
  fireEvent.change(box.getByLabelText('Choose Driving Licence files'),{target:{files:[file]}});
  fireEvent.click(box.getByText('Save as complete driving licence'));
  await box.findByText(/On record: combined.jpg/);
  expect(box.getByRole('button',{name:'View licence'})).toBeVisible();
  expect(calls.filter(c=>c.method==='POST'&&c.url.includes('person-scans')).map(c=>c.body?.kind)).toEqual(['DL_COMPLETE']);
  expect(readGeminiDrivingLicence).toHaveBeenCalledWith([file],grant);
});
