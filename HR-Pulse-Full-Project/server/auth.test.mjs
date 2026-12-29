import test from 'node:test';
import assert from 'node:assert/strict';
import {createAuthenticator,FRESH_MS,GRACE_MS} from './auth.mjs';

const grant = 'a'.repeat(43), other = 'b'.repeat(43);
const accepted = () => Response.json({profile:{login:'Apurva',permissions:{application:'HR',hrDesktopAccess:['Employee Master']}}});
function setup(answers) {
  let clock = 1_000_000, calls = 0;
  const auth = createAuthenticator({now:()=>clock,wait:async()=>{},fetch:async()=>{calls++;const next=answers.shift();if(next instanceof Error)throw next;return typeof next==='function'?next():next;}});
  return {auth,calls:()=>calls,later:ms=>{clock+=ms;}};
}

test('a grant that is not 43 characters is refused without asking Pulse', async()=>{
  const {auth,calls} = setup([]);
  assert.equal(await auth('short'),null);
  assert.equal(calls(),0);
});

test('a login Pulse accepted is trusted for a minute, then asked again', async()=>{
  const {auth,calls,later} = setup([accepted,accepted]);
  assert.equal((await auth(grant)).actor,'apurva');
  later(FRESH_MS-1);
  assert.equal((await auth(grant)).actor,'apurva');
  assert.equal(calls(),1);
  later(2);
  await auth(grant);
  assert.equal(calls(),2);
});

test('one missed answer is asked again once; requests at the same moment share one ask', async()=>{
  const {auth,calls} = setup([new Error('reset'),accepted]);
  const [one,two] = await Promise.all([auth(grant),auth(grant)]);
  assert.equal(one.actor,'apurva');
  assert.equal(two.actor,'apurva');
  assert.equal(calls(),2);
  // Each request has its own copy.
  const menus = [...one.permissions.hrDesktopAccess];
  one.permissions.hrDesktopAccess.push('Changed by a request');
  assert.deepEqual((await auth(grant)).permissions.hrDesktopAccess,menus);
});

test('Pulse down: a login accepted within 10 minutes is let in; older or unknown logins see the message', async()=>{
  const down = () => new Response('',{status:502});
  const {auth,later} = setup([accepted,down,down,down,down,down,down]);
  await auth(grant);
  later(GRACE_MS-1);
  assert.equal((await auth(grant)).actor,'apurva');
  await assert.rejects(auth(other),/temporarily unavailable/);
  later(2);
  await assert.rejects(auth(grant),/temporarily unavailable/);
});

test('a login Pulse refuses is refused at once and forgotten, even while Pulse is then down', async()=>{
  const {auth,later} = setup([accepted,new Response('',{status:401}),new Error('down'),new Error('down')]);
  await auth(grant);
  later(FRESH_MS);
  assert.equal(await auth(grant),null);
  await assert.rejects(auth(grant),/temporarily unavailable/);
});

test('a login outside HR is refused', async()=>{
  const {auth} = setup([()=>Response.json({profile:{login:'x',permissions:{application:'MIS'}}})]);
  assert.equal(await auth(grant),null);
});

test('only 401 and 403 from Pulse end a sign-in; a busy or failing Pulse never signs anybody out', async()=>{
  for (const status of [400,404,408,425,429]) {
    const busy = () => new Response('{}',{status});
    const {auth,later} = setup([accepted,busy,busy,busy,busy,busy,busy,accepted]);
    await auth(grant);
    later(FRESH_MS);
    assert.equal((await auth(grant))?.actor,'apurva',`HTTP ${status}`);
    await assert.rejects(auth(other),error=>error.status===503,`HTTP ${status}, a login not known here`);
    later(GRACE_MS);
    await assert.rejects(auth(grant),error=>error.status===503,`HTTP ${status}, after 10 minutes`);
    assert.equal((await auth(grant)).actor,'apurva');
  }
  for (const status of [401,403]) {
    const {auth,later} = setup([accepted,new Response('{}',{status})]);
    await auth(grant);
    later(FRESH_MS);
    assert.equal(await auth(grant),null,`HTTP ${status}`);
  }
});
