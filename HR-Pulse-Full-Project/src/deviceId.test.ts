import {describe,expect,it} from 'vitest';
import {deviceId} from './deviceId';

// One computer and one mobile for each login (30 Dec 2026): HR Pulse's sign-in form names the browser's device.
const store=(saved:Record<string,string>={})=>({getItem:(key:string)=>saved[key]??null,setItem:(key:string,value:string)=>{saved[key]=value;},saved});
const jar=(cookie='')=>({cookie});

describe('deviceId',()=>{
 it('uses the ID Pulse left for the browser on cmll.in',()=>{
  const kept=store({hrPulseDeviceId:'HR-OLDOLDOLDOLDOLD1'}),cookies=jar('theme=night; caliber_device=BDMS-ABCDEF0123456789; other=1');
  expect(deviceId(cookies,kept,{hostname:'hrpulse.cmll.in'})).toBe('BDMS-ABCDEF0123456789');
  expect(cookies.cookie).toBe('theme=night; caliber_device=BDMS-ABCDEF0123456789; other=1');
 });
 it('makes one when there is none, keeps it, and shares it on a cmll.in address only',()=>{
  const kept=store(),cookies=jar();
  const id=deviceId(cookies,kept,{hostname:'hrpulse.cmll.in'});
  expect(id).toMatch(/^HR-[0-9A-F]{16}$/);
  expect(kept.saved.hrPulseDeviceId).toBe(id);
  expect(cookies.cookie).toBe(`caliber_device=${id}; Domain=.cmll.in; Path=/; Max-Age=31536000; Secure; SameSite=Lax`);
  expect(deviceId(jar(),kept,{hostname:'pulse-ll.cmll.in'})).toBe(id);
  const local=jar();
  expect(deviceId(local,kept,{hostname:'localhost'})).toBe(id);
  expect(local.cookie).toBe('');
  const lookalike=jar();
  deviceId(lookalike,kept,{hostname:'evilcmll.in'});
  expect(lookalike.cookie).toBe('');
 });
 it('does not take a malformed cookie or saved value',()=>{
  const kept=store({hrPulseDeviceId:'bad id'});
  const id=deviceId(jar('caliber_device=%E0%A4%A; x=1'),kept,{hostname:'hrpulse.cmll.in'});
  expect(id).toMatch(/^HR-[0-9A-F]{16}$/);
  expect(deviceId(jar('caliber_device=short'),store({hrPulseDeviceId:id}),{hostname:'hrpulse.cmll.in'})).toBe(id);
 });
 it('is blank when the browser keeps nothing, so the sign-in still goes through',()=>{
  const refused={getItem:()=>{throw new Error('blocked');},setItem:()=>{}};
  expect(deviceId(jar(),refused,{hostname:'hrpulse.cmll.in'})).toBe('');
 });
});
