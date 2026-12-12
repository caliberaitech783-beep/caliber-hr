import {afterEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import DatMachineMaster,{importState,type MasterMachine} from './DatMachineMaster';
import {downloadExcel} from './excelFiles';

vi.mock('./excelFiles',()=>({downloadExcel:vi.fn()}));
afterEach(()=>vi.unstubAllGlobals());
const grant='a'.repeat(43);
const machine=(extra:Partial<MasterMachine>):MasterMachine=>({key:'s1:1',site:'Majri OC',machineNo:1,name:'Main gate',location:'Entry gate',serialNo:'SN1',model:'K40',active:true,punches:120,firstPunch:'2026-11-01 06:00',
 lastPunch:'2099-01-01 18:00',lastFile:'1_attlog.dat',lastBy:'stupal',lastAt:'2026-12-11T10:00:00Z',...extra});

function server(){
 const calls:{url:string;body?:Record<string,unknown>}[]=[];
 const list=[machine({}),machine({key:'s1:2',machineNo:2,name:'Camp',location:'',serialNo:'',model:'',punches:0,firstPunch:'',lastPunch:'',lastFile:'',lastBy:'',lastAt:null}),
  machine({key:'s2:433',site:'Gauri Pauni OC',machineNo:433,name:'Gate A',active:false,punches:40,lastPunch:'2026-10-14 18:00'})];
 vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
  const body=init?.body?JSON.parse(String(init.body)):undefined;calls.push({url,body});
  if(url.includes('/lookups'))return Response.json([{id:'s1',kind:'sites',code:'MJ',name:'Majri OC'},{id:'s2',kind:'sites',code:'GP',name:'Gauri Pauni OC'}]);
  if(url.endsWith('dat/machine-master/update'))return Response.json({...list[0],...body});
  if(url.endsWith('dat/machine-master/delete'))return Response.json({key:body!.key});
  if(url.includes('dat/machine-master')&&init?.method==='POST'){
   if(body!.machineNo===1)return Response.json({error:'Machine no. 1 is already in Machine Master for Majri OC. Edit that line instead.'},{status:409});
   return Response.json({key:'s1:'+body!.machineNo,...body});
  }
  if(url.includes('dat/machine-master'))return Response.json({site:'',machines:url.includes('site=Majri')?list.slice(0,2):list});
  return Response.json({});
 }));
 return calls;
}

it('says where each machine\'s import stands',()=>{
 const m={active:true,punches:10,lastPunch:'2026-12-05 18:00'};
 expect(importState(m,'2026-12-12').label).toBe('Up to date');       // 7 days old: still in time
 expect(importState(m,'2026-12-13').label).toBe('Import due');       // more than 7 days
 expect(importState({...m,punches:0,lastPunch:''},'2026-12-12').label).toBe('Never imported');
 expect(importState({...m,active:false},'2026-12-13').label).toBe('Inactive');
});

it('lists every machine with its site, status and import, filters them and exports what is shown',async()=>{
 const calls=server();
 render(<DatMachineMaster grant={grant} onImport={()=>{}}/>);
 const table=await screen.findByRole('table',{name:'Machine Master'});
 expect(within(table).getAllByRole('row').length).toBe(4);
 expect(within(table).getByText('Never imported')).toBeTruthy();
 const totals=screen.getByLabelText('Machine Master totals');
 expect(within(totals).getByText('Import due / never imported').nextElementSibling!.textContent).toBe('1');
 expect(within(totals).getByText('Punches held').nextElementSibling!.textContent).toBe('160');
 // An Inactive machine takes no file; every saved machine has Delete, including machines with punches or files.
 expect(screen.queryByRole('button',{name:'Import .DAT of machine no. 433 of Gauri Pauni OC'})).toBeNull();
 expect(screen.getByRole('button',{name:'Delete machine no. 1 of Majri OC'})).toBeTruthy();
 expect(screen.getByRole('button',{name:'Delete machine no. 2 of Majri OC'})).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Delete machine no. 1 of Majri OC'}));
 expect(within(screen.getByRole('dialog',{name:'Delete machine no. 1?'})).getByText(/existing punches and imported-file history stay unchanged/)).toBeTruthy();
 fireEvent.click(within(screen.getByRole('dialog')).getByRole('button',{name:'Cancel'}));
 fireEvent.change(screen.getByLabelText('Status'),{target:{value:'Inactive'}});
 expect(within(screen.getByRole('table',{name:'Machine Master'})).getAllByRole('row').length).toBe(2);
 fireEvent.click(screen.getByRole('button',{name:/Export Excel/}));
 expect(vi.mocked(downloadExcel).mock.calls.at(-1)![2]).toMatchObject([{Site:'Gauri Pauni OC','Machine no.':433,Status:'Inactive','Punches held':40,'Imported up to':'14-10-2026',Import:'Inactive'}]);
 fireEvent.change(screen.getByLabelText('Status'),{target:{value:''}});
 fireEvent.change(screen.getByLabelText('Site'),{target:{value:'Majri OC'}});
 await waitFor(()=>expect(calls.some(c=>c.url.includes('dat/machine-master?site=Majri+OC'))).toBe(true));
 await waitFor(()=>expect(within(screen.getByRole('table',{name:'Machine Master'})).getAllByRole('row').length).toBe(3));
});

it('adds a machine, shows the server\'s refusal, edits one with the site and machine no. fixed, and sends Import .DAT to its machine',async()=>{
 const calls=server(),onImport=vi.fn();
 render(<DatMachineMaster grant={grant} onImport={onImport}/>);
 await screen.findByRole('table',{name:'Machine Master'});
 fireEvent.click(screen.getByRole('button',{name:/Add machine/}));
 const dialog=screen.getByRole('dialog',{name:'Add machine'}),add=within(dialog).getByRole('button',{name:'Add machine'}) as HTMLButtonElement;
 expect(add.disabled).toBe(true);
 fireEvent.change(within(dialog).getByLabelText('Site'),{target:{value:'Majri OC'}});
 fireEvent.change(within(dialog).getByLabelText('Machine no. (Device ID)'),{target:{value:'1'}});
 fireEvent.change(within(dialog).getByLabelText('Machine name'),{target:{value:'Workshop'}});
 fireEvent.click(add);
 expect((await within(dialog).findByRole('alert')).textContent).toContain('already in Machine Master');
 fireEvent.change(within(dialog).getByLabelText('Machine no. (Device ID)'),{target:{value:'7x'}});
 fireEvent.change(within(dialog).getByLabelText('Location'),{target:{value:'Shed'}});
 fireEvent.click(add);
 expect(await screen.findByText('Machine no. 7 · Workshop of Majri OC added to Machine Master.')).toBeTruthy();
 expect(calls.filter(c=>c.url.endsWith('dat/machine-master')&&c.body).at(-1)!.body).toEqual({site:'Majri OC',machineNo:7,name:'Workshop',location:'Shed',serialNo:'',model:'',active:true});
 fireEvent.click(await screen.findByRole('button',{name:'Edit machine no. 1 of Majri OC'}));
 const edit=screen.getByRole('dialog',{name:'Edit machine no. 1 · Majri OC'});
 expect((within(edit).getByLabelText('Site') as HTMLSelectElement).disabled).toBe(true);
 expect((within(edit).getByLabelText('Machine no. (Device ID)') as HTMLInputElement).disabled).toBe(true);
 fireEvent.change(within(edit).getByLabelText('Status'),{target:{value:'Inactive'}});
 fireEvent.click(within(edit).getByRole('button',{name:'Save machine'}));
 await waitFor(()=>expect(calls.find(c=>c.url.endsWith('machine-master/update'))?.body).toEqual({key:'s1:1',name:'Main gate',location:'Entry gate',serialNo:'SN1',model:'K40',active:false}));
 fireEvent.click(await screen.findByRole('button',{name:'Import .DAT of machine no. 2 of Majri OC'}));
 expect(onImport).toHaveBeenCalledWith('Majri OC',2);
 fireEvent.click(screen.getByRole('button',{name:'Delete machine no. 2 of Majri OC'}));
 fireEvent.click(within(screen.getByRole('dialog',{name:'Delete machine no. 2?'})).getByRole('button',{name:'Delete machine'}));
 await waitFor(()=>expect(calls.find(c=>c.url.endsWith('machine-master/delete'))?.body).toEqual({key:'s1:2'}));
});
