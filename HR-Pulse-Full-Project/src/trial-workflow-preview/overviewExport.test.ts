import {describe, expect, it} from 'vitest';
import {OVERVIEW_COLUMNS, overviewLines} from './views';
import type {Trial} from './records';

/* All candidates' Print/Export (owner, 15 Dec 2026: "i need the download for all this page"). */
const row = (over: Partial<Trial>) => ({id:'t1',formNo:'TF/2026-27/237',stage:'done',result:'PASS',site:'Dudhichua OB West',name:'Uttam Pal',father:'',dob:'',mobile:'9131185486',aadhaar:'123412341234',address:'',dl:'',dlValid:'',referredBy:'IFTEKHAR MANWAY',employer:'',batch:'',createdAt:'2026-12-06T06:00:00Z',trialDate:'2026-12-06T12:19',photo:'',post:'Operator',experience:'12 YEARS',vehicles:['Dozer'],otherVehicle:'',docs:{},history:[],...over}) as unknown as Trial;

describe('All candidates export lines', () => {
  it('gives one value a column, mobile and region apart', () => {
    const [line] = overviewLines([row({})]);
    expect(Object.keys(line)).toEqual(OVERVIEW_COLUMNS.map(column=>column.key));
    expect(line).toMatchObject({formNo:'TF/2026-27/237',name:'Uttam Pal',mobile:'9131185486',site:'Dudhichua OB West',region:'NCL',post:'Operator',vehicle:'Dozer',experience:'12 YEARS',referredBy:'IFTEKHAR MANWAY',result:'PASS'});
    expect(line.trialDate).toContain('2026');
    expect(line.status).toBeTruthy();
  });
  it('never carries the Aadhaar number', () => {
    expect(JSON.stringify(overviewLines([row({})]))).not.toContain('123412341234');
  });
  it('says Trial pending before a result', () => {
    expect(overviewLines([row({result:'',stage:'trainer'} as Partial<Trial>)])[0].result).toBe('Trial pending');
  });
});

/* Owner, 15 Dec 2026: who approved, the date and time, and the time each step took, in the Excel. */
describe('All candidates export: approvals', () => {
  const approved = row({stage:'done',createdAt:'2026-12-06T04:00:00Z',outcome:{result:'PASS',at:'2026-12-06T07:30:00Z'} as Trial['outcome'],history:[
    {role:'hr',action:'Submitted Part 1',by:'site.hr',at:'2026-12-06T04:00:00Z'},
    {role:'trainer',action:'Trial result: PASS',by:'trainer.one',at:'2026-12-06T07:30:00Z'},
    {role:'pm',action:'Approved',by:'pm.sir',at:'2026-12-06T09:00:00Z'},
    {role:'ohr',action:'Approved',by:'office.hr',at:'2026-12-07T09:15:00Z'},
    {role:'rhr',action:'Approved',by:'vinod',at:'2026-12-07T10:00:00Z'},
    {role:'director',action:'Approved',by:'mohit',at:'2026-12-09T12:05:00Z',note:'Approved by OTP'},
  ]} as Partial<Trial>);
  it('names every step with who, when and the time it took', () => {
    const [line] = overviewLines([approved]);
    expect(line).toMatchObject({hrBy:'site.hr',hrOn:'06-12-2026 09:30',trainerAction:'PASS',trainerBy:'trainer.one',trainerTook:'3 h 30 m',
      pmAction:'Approved',pmBy:'pm.sir',pmOn:'06-12-2026 14:30',pmTook:'1 h 30 m',ohrTook:'1 d 15 m',rhrTook:'45 m',
      directorBy:'mohit',directorOn:'09-12-2026 17:35',directorTook:'2 d 2 h 5 m',totalTime:'3 d 8 h 5 m',waitingWith:'',waitingFor:''});
    expect(line.notes).toContain('Approved by OTP');
  });
  it('says who has it now and for how long', () => {
    const waiting = row({stage:'ohr',history:approved.history.slice(0,3)} as Partial<Trial>);
    const [line] = overviewLines([waiting], Date.parse('2026-12-06T11:00:00Z'));
    expect(line).toMatchObject({waitingWith:'Office HR',waitingFor:'2 h',ohrAction:'Pending',ohrBy:'',ohrTook:'',totalTime:''});
  });
  it('has a heading for every value', () => {
    expect(Object.keys(overviewLines([approved])[0]).sort()).toEqual(OVERVIEW_COLUMNS.map(column=>column.key).sort());
  });
});
