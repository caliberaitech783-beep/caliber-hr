import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createLetters} from './letters.mjs';
import {replyDue, overdue, inYear, tally, yearBefore, isDay, safeHtml, isImage} from './letter-rules.mjs';
import {routeNeed} from './user-access-catalog.mjs';

test('the reply is due after the days given, past a Sunday and a holiday', () => {
  assert.equal(replyDue({type: 'SCN', date: '2026-12-29', replyWithin: 2}), '2026-12-31');
  assert.equal(replyDue({type: 'SCN', date: '2027-01-02', replyWithin: 1}), '2027-01-04'); // Sunday
  assert.equal(replyDue({type: 'ABS', date: '2027-01-23', replyWithin: 3}), '2027-01-27'); // 26 January
  assert.equal(replyDue({type: 'WRN', date: '2026-12-29', replyWithin: 2}), '');
  const open = {type: 'SCN', date: '2026-12-29', replyWithin: 2, status: 'ISSUED', replyStatus: ''};
  assert.equal(overdue(open, '2026-12-31'), false);
  assert.equal(overdue(open, '2027-01-01'), true);
  assert.equal(overdue({...open, status: 'WITHDRAWN'}, '2027-01-01'), false);
  assert.equal(overdue({...open, replyStatus: 'No reply received'}, '2027-01-01'), false);
});
test('a withdrawn letter is not counted; 12 months end on the day', () => {
  assert.deepEqual(tally([{type: 'WRN', status: 'ISSUED'}, {type: 'WRN', status: 'ISSUED'}, {type: 'WRN', status: 'WITHDRAWN'}, {type: 'SCN', status: 'DRAFT'}]), {WRN: 2});
  assert.equal(yearBefore('2028-02-29'), '2027-02-28');
  assert.equal(inYear({status: 'ISSUED', date: '2026-01-02'}, '2027-01-02'), true);
  assert.equal(inYear({status: 'ISSUED', date: '2026-01-01'}, '2027-01-02'), false);
  assert.equal(isDay('2026-02-30'), false);
});
test('a letter can hold no script, whatever way it is written', () => {
  for (const good of ['<div class="to">A &amp; B<br><b>x</b></div>', '<p style="text-align:left">a < b</p>'.replace(' < ', ' &lt; '), '<span spellcheck="false">x</span>', '<img class="c" src="data:image/png;base64,AAAA" alt="">', '']) assert.equal(safeHtml(good), true, good);
  for (const bad of ['<script>x</script>', '<img src=x onerror=alert(1)>', '<img src="https://a.b/c.png">', '<div onclick="x">a</div>', '<a href="javascript:x">a</a>', '<div class="a"onclick="x">', '<svg/onload=x>', '<iframe>', '<div style="background:url(x)">', '<div style="background:u&#114;l(x)">',
    '<div title="<img src=x onerror=y>">', '<!--><img src=x onerror=y>-->', 'a < b', '<div', '<img src="data:image/svg+xml;base64,AAAA">', '<style>x</style>', '<div\u0000>']) assert.equal(safeHtml(bad), false, bad);
  assert.equal(isImage('data:image/png;base64,AA=='), true);
  assert.equal(isImage('data:image/png;base64,AA=="><script>'), false);
});
test('only a login with the page, never an employee or a PM', async () => {
  const service = createLetters({query() { throw Error('must not query'); }, connect() { throw Error('must not connect'); }});
  for (const permissions of [{hrDesktopAccess: ['Payroll Management']}, {hrDesktopAccess: ['Leave / OD / Gatepass']}, {hrDesktopAccess: ['Employee Master'], role: 'PM'}]) {
    const profile = {actor: 'x', permissions, role: permissions.role, assignedRole: permissions.role};
    await assert.rejects(service.letters(profile, new URLSearchParams()), e => e.status === 403);
    await assert.rejects(service.letterAction(profile, {action: 'issue'}), e => e.status === 403);
    await assert.rejects(service.letterCheck(profile, {ids: ['1']}), e => e.status === 403);
  }
});
test('User Access governs it: reading and the bulk check need View, a save needs Edit', () => {
  const view = routeNeed('GET', '/api/hr-letters'), check = routeNeed('POST', '/api/hr-letters/check'), save = routeNeed('POST', '/api/hr-letters');
  assert.ok(view && check && save);
  assert.deepEqual(check, view);
  assert.notDeepEqual(save, view);
});
