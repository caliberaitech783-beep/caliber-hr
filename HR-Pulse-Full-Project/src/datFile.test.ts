import {describe,expect,it} from 'vitest';
import {batches,clockWarnings,machineNoInFileName,readDatFile} from './datFile';

const DAT=['\uFEFF        1023\t2026-11-01 20:01:37\t0\t1\t0\t0',
 '        1021\t2026-11-02 07:58:12\t1\t0\t0\t0',
 '        1021\t2026-11-02 20:04:51\t1\t1\t0\t0',
 '         77\t2026-11-03 06:01:00\t15\t4\t0\t0',
 '        1021\t2026-11-02 20:04:51\t1\t1\t0\t0',
 'garbage line',
 '        1022\t2026-02-30 08:00:00\t1\t0\t0\t0',
 '        1023\t2026-11-03 24:10:00\t1\t0\t0\t0',
 '        1024\t2026-11-03 09:00:00\t1\t2\t0\t0',
 '        1025\t2026-11-03 09:00:00\t1',
 '',
 '  A-15\t2026-11-04 08:00:00\t1\t5'].join('\r\n');

describe('reading a machine .DAT file (DAT final rules)',()=>{
 it('keeps every In (0/4) and Out (1/5) punch to the second and skips every other line with its reason',()=>{
  const file=readDatFile('3_attlog.dat',DAT);
  expect(file.machineNo).toBe('3');
  expect(file.lines).toBe(11);
  expect(file.punches).toEqual([
   {biometricId:'1023',punchedAt:'2026-11-01 20:01:37',verify:'0',punchType:'1'},
   {biometricId:'1021',punchedAt:'2026-11-02 07:58:12',verify:'1',punchType:'0'},
   {biometricId:'1021',punchedAt:'2026-11-02 20:04:51',verify:'1',punchType:'1'},
   {biometricId:'77',punchedAt:'2026-11-03 06:01:00',verify:'15',punchType:'4'},
   {biometricId:'A-15',punchedAt:'2026-11-04 08:00:00',verify:'1',punchType:'5'}]);
  expect(file.repeats).toBe(1);
  expect(file.skipped.map(s=>[s.line,s.reason])).toEqual([
   [6,'Not a punch line: machine user ID, date, time expected'],
   [7,'No such date: 2026-02-30'],
   [8,'No such time: 24:10:00'],
   [9,'Key 2 is neither In (0, 4) nor Out (1, 5)'],
   [10,'No In/Out key (4th column)']]);
  expect([file.from,file.to]).toEqual(['2026-11-01','2026-11-04']);
  expect(file.ids).toEqual(['77','1021','1023','A-15']);
  expect(file.keys).toEqual({in:2,out:3});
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
 it('warns about a date range that points to a wrong machine clock (Rule 10)',()=>{
  expect(clockWarnings('2026-11-01','2026-11-20','2026-11-29')).toEqual([]);
  expect(clockWarnings('2026-11-01','2026-12-05','2026-11-29')).toEqual(['Dates after today (up to 05-12-2026).']);
  expect(clockWarnings('2000-01-01','2000-01-05','2026-11-29')[0]).toMatch(/more than 3 months ago/);
  expect(clockWarnings('2026-08-01','2026-11-20','2026-11-29')).toContain('The file covers 112 days.');
 });
 it('splits the punches into batches',()=>{
  expect(batches([1,2,3,4,5],2)).toEqual([[1,2],[3,4],[5]]);
  expect(batches([],2)).toEqual([]);
 });
});
