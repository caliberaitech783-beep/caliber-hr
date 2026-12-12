import {afterEach,describe,expect,it,vi} from 'vitest';
import {fetchTrialFiles,sendResults} from './telegramSend';
import {detailView} from './views';
import type {Trial} from './records';

afterEach(()=>{sessionStorage.clear();vi.restoreAllMocks();});
const signIn=()=>sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'a'.repeat(43)}));
const row={id:'r1',formNo:'TF/1',name:'Asha',history:[],docs:{},vehicles:['Excavator'],stage:'pm',result:'PASS',site:'Sasti OB',dlValid:'',aadhaar:'',createdAt:'',trialDate:'',father:'',dob:'',mobile:'',address:'',dl:'',experience:'',employer:'',referredBy:'',post:'Driver',otherVehicle:'',batch:''} as unknown as Trial;

describe('Driver Trainer files',()=>{
  it('reads only the trial result and driving video from the saved form',async()=>{
    signIn();
    const fetch=vi.spyOn(window,'fetch').mockResolvedValue(Response.json({data:{attachments:[
      {name:'result.pdf',mime:'application/pdf',kind:'trialResult',data:'Yw=='},{name:'card.jpg',mime:'image/jpeg',kind:'aadhaar',data:'Yw=='},
      {name:'drive.webm',mime:'video/webm',kind:'drivingVideo',data:'Yw=='}]}}));
    expect((await fetchTrialFiles('TF/1')).map(file=>file.name)).toEqual(['result.pdf','drive.webm']);
    expect(String(fetch.mock.calls[0][0])).toMatch(/\/telegram\/trial-form$/);
  });
  it('leaves a place for them in the trial form window',()=>{
    expect(detailView(row,'pm')).toContain('id="mServerFiles"');
  });
  it('refuses a result file over 4 MB instead of dropping it',async()=>{
    signIn();
    const fetch=vi.spyOn(window,'fetch');
    const large=new File([new Uint8Array(4*1024*1024+1)],'scan.pdf',{type:'application/pdf'});
    await expect(sendResults([row],new Map([['r1',large]]),new Map(),'Trainer',{company:'CMLL',site:'Sasti OB',region:'WCL',group:'OB / COAL',department:'Driver'})).rejects.toThrow('scan.pdf is larger than 4 MB');
    expect(fetch).not.toHaveBeenCalled();
  });
});
