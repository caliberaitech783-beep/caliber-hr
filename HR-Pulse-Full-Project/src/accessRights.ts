/* User Access (owner, 18 Dec 2026; server/user-access.mjs): what the signed-in login may open. A login the server does
   not govern (userAccess null: a Director, a PM or employee login, or an HR login nobody has set yet) is as before. */
import {CATALOG,FIXED,KEYS,keyOf,keysOfMenu,meets,pulseMenus,type AccessCells,type AccessNeed} from '../server/user-access-catalog.mjs';
import type {Profile} from './api';

export type OwnAccess={role:string;cells:AccessCells;waiting?:boolean}|null;
export type AccessView={governed:boolean;waiting:boolean;pulse:string[];can:(key:string,need?:AccessNeed)=>boolean;level:(key:string)=>number;
  menuOpen:(menu:string)=>boolean;subOpen:(menu:string,sub:string)=>boolean};
const known=new Set(KEYS);
export function accessOf(profile:Profile):AccessView{
  const own=(profile as Profile&{userAccess?:OwnAccess}).userAccess||null;
  if(!own)return {governed:false,waiting:false,pulse:[],can:()=>true,level:()=>2,menuOpen:()=>true,subOpen:()=>true};
  const cells=own.cells||{};
  const free=(key:string)=>!!FIXED[key]||!known.has(key);
  return {governed:true,waiting:own.waiting===true,pulse:pulseMenus(cells),
    can:(key,need='view')=>free(key)||meets(cells[key],need),
    level:key=>free(key)?2:cells[key]?.lv||0,
    menuOpen:menu=>{const keys=keysOfMenu(menu);return !keys.length||keys.some(key=>!FIXED[key]&&cells[key]?.lv>0);},
    subOpen:(menu,sub)=>{const key=keyOf(menu,sub);return free(key)||cells[key]?.lv>0;}};
}
/* Print / Export of the page on screen (Smart Print's toolbar asks): off when the login's line has no Print / Export. */
let exportOn=true;
export const setExportAllowed=(value:boolean)=>{exportOn=value;};
export const exportAllowed=()=>exportOn;
export {CATALOG,keyOf};
