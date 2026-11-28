import {describe,expect,it} from 'vitest';
import {batches,machineNoInFileName,readDatFile} from './datFile';

const DAT=['\uFEFF        1021\t2026-11-02 07:58:12\t1\t0\t0\t0',
 '        1021\t2026-11-02 20:04:51\t1\t1\t0\t0',
 '         77\t2026-11-03 06:01:00\t15\t4\t0\t0',
 '        1021\t2026-11-02 20:04:51\t1\t1\t0\t0',
 'garbage line',
 '        1022\t2026-02-30 08:00:00\t1\t0\t0\t0',
 '        1023\t2026-11-03 24:10:00\t1\t0\t0\t0',
 '',
 '  A-15\t2026-11-04 08:00:00\t1\t5'].join('\r\n');

describe('reading a machine .DAT file',()=>{
 it('reads every punch to the second with its In/Out key, counts bad lines and keeps a repeated punch once',()=>{
  const file=readDatFile('3_attlog.dat',DAT);
  expect(file.machineNo).toBe('3');
  expect(file.lines).toBe(8);
  expect(file.punches).toEqual([
   {biometricId:'1021',punchedAt:'2026-11-02 07:58:12',verify:'1',punchType:'0'},
   {biometricId:'1021',punchedAt:'2026-11-02 20:04:51',verify:'1',punchType:'1'},
   {biometricId:'77',punchedAt:'2026-11-03 06:01:00',verify:'15',punchType:'4'},
   {biometricId:'A-15',punchedAt:'2026-11-04 08:00:00',verify:'1',punchType:'5'}]);
  expect(file.repeats).toBe(1);
  expect(file.skipped).toEqual([5,6,7]);
  expect([file.from,file.to]).toEqual(['2026-11-02','2026-11-04']);
  expect(file.ids).toEqual(['77','1021','A-15']);
  expect(file.keys).toEqual({in:2,out:2,other:0});
 });
 it('takes the machine no. only from an attlog file name',()=>{
  expect(machineNoInFileName('012_attlog (2).dat')).toBe('12');
  expect(machineNoInFileName('C:\\fakepath\\1_attlog.dat')).toBe('1');
  expect(machineNoInFileName('attlog.dat')).toBe('');
  expect(machineNoInFileName('0_attlog.dat')).toBe('');
 });
 it('says so when the file holds no punch',()=>{
  expect(()=>readDatFile('notes.dat','hello\nworld')).toThrow(/no punch found/);
 });
 it('splits the punches into batches',()=>{
  expect(batches([1,2,3,4,5],2)).toEqual([[1,2],[3,4],[5]]);
  expect(batches([],2)).toEqual([]);
 });
});
