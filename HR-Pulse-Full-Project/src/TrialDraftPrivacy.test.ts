import {expect,it} from 'vitest';
import {listTrialDrafts,removeTrialDrafts,upsertTrialDraft} from './TrialForm';

it('keeps two logins’ trial drafts private even with identical form numbers on one browser',()=>{
 const login=(actor:string)=>sessionStorage.setItem('hrPulseSession',JSON.stringify({profile:{actor}}));
 const draft={formNo:'TF/2026-27/0012',step:1,values:{},checks:{},photo:'',savedAt:1,name:'First',site:'Sasti OB',company:'',department:'Driver'};
 try{
  login('A');
  upsertTrialDraft(draft);
  login('B');
  expect(listTrialDrafts()).toEqual([]);
  upsertTrialDraft({...draft,name:'Second'});
  expect(listTrialDrafts().map(d=>d.name)).toEqual(['Second']);
  removeTrialDrafts([draft.formNo]);
  login('A');
  expect(listTrialDrafts()).toEqual([draft]);
 }finally{
  sessionStorage.removeItem('hrPulseSession');
  localStorage.clear();
 }
});
