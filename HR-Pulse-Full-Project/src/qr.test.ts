import {it,expect} from 'vitest';
import {qrMatrix,qrPath} from './qr';
import fixtures from './qr.fixtures.json';

/** Made by the qrcode npm package 1.5.4 (byte mode, level M), versions 1 to 13, masks 0, 3 and 7. */
const rows=(m:boolean[][])=>m.map(r=>r.map(d=>d?'1':'0').join(''));

it('makes the same QR code as the qrcode package for every fixture and mask',()=>{
  for(const f of fixtures as {text:string;mask:number;version:number;rows:string[]}[]){
    const q=qrMatrix(f.text,f.mask);
    expect(q.version,f.text).toBe(f.version);
    expect(rows(q.modules),f.text+' mask '+f.mask).toEqual(f.rows);
  }
});

it('chooses a mask by penalty and draws a path with a quiet zone',()=>{
  const q=qrMatrix('Caliber payslip PSL/2026-11/CMLL00000');
  expect(q.modules.length).toBe(29);
  expect(q.mask).toBeGreaterThanOrEqual(0);
  expect(qrPath([[true,false],[false,true]])).toBe('M4 4h1v1h-1zM5 5h1v1h-1z');
  expect(()=>qrMatrix('x'.repeat(3000))).toThrow('Text too long');
});
