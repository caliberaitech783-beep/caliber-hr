import {describe,expect,it} from 'vitest';
import {followCaliberOneTab,ONE_ORIGIN,ONE_TAB_MESSAGE,ONE_TAB_QUESTION} from './caliberOneTab';

// A page inside a frame: the browser says "visible" whatever the window around it shows.
function framedPage(){
  const state={page:'visible',asked:[] as unknown[]};
  class Doc extends EventTarget{get visibilityState(){return state.page;}get hidden(){return state.page==='hidden';}}
  const parent={postMessage:(message:unknown,origin:string)=>state.asked.push({message,origin})};
  const win:any=new EventTarget();Object.assign(win,{parent,Event});
  const tell=(open:boolean,origin=ONE_ORIGIN,source:unknown=parent)=>{const event:any=new Event('message');Object.assign(event,{data:{type:ONE_TAB_MESSAGE,open},origin,source});win.dispatchEvent(event);};
  return {win,doc:new Doc() as any,state,tell};
}

describe('a tab of Caliber One',()=>{
  it('counts as a hidden page while it is not the open tab, and as visible again when opened',()=>{
    const {win,doc,state,tell}=framedPage();let events=0;doc.addEventListener('visibilitychange',()=>events++);
    followCaliberOneTab({win,doc});
    expect(state.asked).toEqual([{message:{type:ONE_TAB_QUESTION},origin:ONE_ORIGIN}]);
    expect(doc.visibilityState).toBe('visible');
    tell(false);expect(doc.visibilityState).toBe('hidden');expect(doc.hidden).toBe(true);expect(events).toBe(1);
    tell(true);expect(doc.visibilityState).toBe('visible');expect(doc.hidden).toBe(false);expect(events).toBe(2);
  });
  it('believes only Caliber One, and stays hidden when the window itself is hidden',()=>{
    const {win,doc,state,tell}=framedPage();followCaliberOneTab({win,doc});
    tell(false,'https://example.com');expect(doc.visibilityState).toBe('visible');
    tell(false,ONE_ORIGIN,{});expect(doc.visibilityState).toBe('visible');
    state.page='hidden';tell(true);expect(doc.hidden).toBe(true);
  });
  it('leaves a page alone that is not inside another window',()=>{
    const win:any=new EventTarget();win.parent=win;
    expect(followCaliberOneTab({win,doc:new EventTarget() as any})).toBeNull();
  });
});
