// Bank accounts of an employee: the rules that need no database (bank-accounts.mjs, employee-master-register.mjs). Numbers are made up.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cleanAccount,maskAccount,monthLabel,nextMonth,periodsWithMonths,accountAt} from './bank-accounts.mjs';
import {bankLockProblem,bankLocks,BANK_LOCK} from './employee-master-register.mjs';
import {routeNeed} from './user-access-catalog.mjs';

test('an account is kept clean: bank name, 9 to 18 digits, an IFSC with its zero, a branch',()=>{
  assert.deepEqual(cleanAccount({bankName:'  Punjab   National Bank ',accountNo:'6051 2340 098',ifsc:'punb0413000',branch:' Singrauli '}),
    {bankName:'Punjab National Bank',accountNo:'60512340098',ifsc:'PUNB0413000',branch:'Singrauli'});
  assert.throws(()=>cleanAccount({bankName:'PN',accountNo:'60512340098',ifsc:'PUNB0413000',branch:'S1'}),/bank name/);
  assert.throws(()=>cleanAccount({bankName:'PNB',accountNo:'12345678',ifsc:'PUNB0413000',branch:'S1'}),/9 to 18 digits/);
  assert.throws(()=>cleanAccount({bankName:'PNB',accountNo:'60512340098',ifsc:'PUNB1413000',branch:'S1'}),/IFSC/);
  assert.throws(()=>cleanAccount({bankName:'PNB',accountNo:'60512340098',ifsc:'PUNB0413000',branch:''}),/branch/);
});

test('Telegram and the audit name an account by its last 4 digits; months are said in words',()=>{
  assert.equal(maskAccount('6051 2340 098'),'••••0098');assert.equal(maskAccount(''),'(blank)');
  assert.equal(monthLabel('2026-12'),'Dec 2026');assert.equal(monthLabel(''),'');
  assert.equal(nextMonth('2026-12'),'2027-01');assert.equal(nextMonth('2026-11'),'2026-12');
});

test('a bank on record is locked: a box that holds a value is not changed, a blank one is filled, no account on record locks nothing',()=>{
  const onRecord={bankName:'State Bank of India',ifscCode:'SBIN0003360',accountNo:'39996200001',branch:''};
  assert.equal(bankLockProblem(onRecord,{accountNo:'60512340098'}),BANK_LOCK);
  assert.equal(bankLockProblem(onRecord,{bankName:'PNB'}),BANK_LOCK);
  assert.equal(bankLockProblem(onRecord,{ifscCode:''}),BANK_LOCK,'emptying it is a change too');
  assert.equal(bankLockProblem(onRecord,{branch:'Chainpur'}),'','a blank box is filled');
  assert.equal(bankLockProblem(onRecord,{bankName:'state bank  of india',accountNo:'39996200001'}),'','sent back as saved');
  assert.equal(bankLockProblem(onRecord,{designation:'X'}),'');
  assert.equal(bankLockProblem({bankName:'SBI',accountNo:''},{bankName:'PNB',accountNo:'60512340098'}),'','no account on record: a first entry');
  assert.deepEqual(Object.keys(bankLocks(onRecord)),['bankName','ifscCode','accountNo']);
  assert.deepEqual(bankLocks({bankName:'SBI'}),{});
});

test('the salary of a month goes to the account of the last period that counts from that month or before',()=>{
  const monthOf=at=>at.slice(0,7);
  const periods=periodsWithMonths([{account_id:'a',from_month:'',set_at:'2026-12-01'},{account_id:'b',from_month:'2026-12',set_at:'2026-12-30'},{account_id:'c',from_month:'',set_at:'2027-03-04'}],monthOf);
  assert.deepEqual(periods.map(p=>p.effective),['0000-00','2026-12','2027-03']);
  assert.equal(accountAt(periods,'2026-08'),'a');assert.equal(accountAt(periods,'2026-11'),'a');
  assert.equal(accountAt(periods,'2026-12'),'b');assert.equal(accountAt(periods,'2027-02'),'b');assert.equal(accountAt(periods,'2027-03'),'c');
  assert.equal(accountAt([],'2026-12'),null);
});

test('User Access: the bank accounts need Edit on Employee Master, also to read them',()=>{
  assert.deepEqual(routeNeed('GET','/api/bank-accounts',{}),routeNeed('POST','/api/person-form',{}));
});
