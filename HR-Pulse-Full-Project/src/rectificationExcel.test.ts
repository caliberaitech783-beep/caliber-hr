import {expect,it} from 'vitest';
import {parseRectificationRows} from './rectificationExcel';

it('reads the exported rectification columns and keeps Excel row numbers',()=>{
 expect(parseRectificationRows([
  ['Employee ID','Name','Designation','Date','Bio Att','Rectified','Rectification Reason','Manual Att','Remark'],
  ['CMLL1','A','Helper','05-11-2026','MP','P','Out punch missed','P','Missing punch'],
  ['CMLL2','B','Clerk','2026-11-06','HD','','','P','Half day'],
 ])).toEqual([
  {row:2,employeeId:'CMLL1',date:'2026-11-05',bio:'MP',rectified:'P',reason:'Out punch missed'},
  {row:3,employeeId:'CMLL2',date:'2026-11-06',bio:'HD',rectified:'',reason:''},
 ]);
});

it('rejects a workbook that is not the exported rectification format',()=>{
 expect(()=>parseRectificationRows([['Employee ID','Date','Bio Att']])).toThrow(/Rectified, Rectification Reason/);
});
