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
