// Punches fetched from eSSL by themselves (essl-punches.mjs): what the program posts is read, and the key is checked.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {esslPunches,esslKeyCode,createEsslPunches,ESSL_PUNCHES_FROM,MAX_ESSL_PUNCHES} from './essl-punches.mjs';

const at=new Date('2026-12-22T06:00:00Z'); // 11:30 in India
const one=(extra={})=>({serial:'JNP2242101100',userId:'738',at:'2026-12-22 08:04:11',direction:'in',...extra});

test('eSSL\'s word for the key becomes the .DAT code', () => {
  assert.equal(esslKeyCode('in'),'0');assert.equal(esslKeyCode(' OUT '),'1');assert.equal(esslKeyCode(0),'0');assert.equal(esslKeyCode('5'),'5');
  assert.equal(esslKeyCode(''),'');assert.equal(esslKeyCode('break'),'');assert.equal(esslKeyCode(null),'');
});

test('a readable punch is kept to the second, with the serial no. in small letters', () => {
  const read=esslPunches({punches:[one(),one({at:'2026-12-21T20:01:09.000',direction:'out',verify:'1'})]},at);
  assert.deepEqual(read.punches,[{serial:'jnp2242101100',biometricId:'738',punchedAt:'2026-12-22 08:04:11',verify:'',punchType:'0'},
    {serial:'jnp2242101100',biometricId:'738',punchedAt:'2026-12-21 20:01:09',verify:'1',punchType:'1'}]);
  assert.deepEqual(read.skipped,{});assert.equal(read.received,2);
});

test('a punch that cannot be kept is counted with its reason and never stops the others', () => {
  const read=esslPunches({punches:[one(),one({direction:''}),one({userId:''}),one({serial:'bad serial!'}),one({at:'22/12/2026 08:00'}),
    one({at:'2026-11-30 23:59:59'}),one({at:'2026-12-23 09:00:00'}),one()]},at);
  assert.equal(read.punches.length,1,'the same punch twice in a post is one');
  assert.deepEqual(read.skipped,{'no In / Out key':1,'no machine user ID':1,'no machine serial no.':1,'time not readable':1,['before '+ESSL_PUNCHES_FROM]:1,'time is after now':1});
});

test('a post that is not a list of punches, or is too long, is refused whole', () => {
  assert.ok(esslPunches({},at).error);
  assert.ok(esslPunches({punches:Array.from({length:MAX_ESSL_PUNCHES+1},()=>one())},at).error);
  assert.equal(esslPunches({punches:[]},at).error,undefined);
});

test('the post needs the eSSL key: 503 while it is not set, 401 when it differs', async () => {
  const pool={query:async()=>{throw new Error('the database must not be reached');},connect:async()=>{throw new Error('the database must not be reached');}};
  await assert.rejects(createEsslPunches(pool,{esslKey:()=>''}).esslPunchFeed('x',{punches:[]}),{status:503});
  await assert.rejects(createEsslPunches(pool,{esslKey:()=>'k'.repeat(40)}).esslPunchFeed('wrong',{punches:[]}),{status:401});
  await assert.rejects(createEsslPunches(pool,{esslKey:()=>'k'.repeat(40)}).esslPunchFeed(undefined,{punches:[]}),{status:401});
});
