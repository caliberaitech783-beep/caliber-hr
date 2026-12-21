import {savedSession} from '../api';
import {layoutKey, normalizeSettings, withoutSerial, type SpColumn, type SpSettings} from './smartPrintModel';

/* The filters, columns and sort a list is set to (Actions › Filter / Columns / Sort) are kept per login and per list
 * in this browser, so the list on screen, Smart Print, PDF and Excel all use the same ones until Reset table. */

export const SETTINGS_EVENT = 'hr-smart-print-settings';
const memory = new Map<string,string>();

export function smartPrintAccount() {
  const session=savedSession() as {profile?: {login?: string; username?: string; name?: string}}|null;
  return {
    id:session?.profile?.login||session?.profile?.username||session?.profile?.name||'',
    name:session?.profile?.name||session?.profile?.username||session?.profile?.login||'',
  };
}
const currentKey = (list: string) => `${layoutKey(smartPrintAccount().id||'guest',list)}:current`;
export const layoutsKey = (list: string) => {const id=smartPrintAccount().id;return id?layoutKey(id,list):'';};

function raw(list: string) {
  const key=currentKey(list);
  try{const value=localStorage.getItem(key);if(value!==null)return value;}catch{/* private mode */}
  return memory.get(key)??null;
}
/** The list's current settings, or null when it has none (everything shown, as on the screen). */
export function readCurrent(list: string, columns: readonly SpColumn[]): SpSettings|null {
  const value=raw(list);
  if(!value)return null;
  try{
    const saved=JSON.parse(value) as Partial<SpSettings>;
    // Kept from before A3 and Big became the start (21 Dec 2026): the page was the old automatic A4, not a choice.
    return normalizeSettings(saved&&saved.v!==2?{...saved,page:undefined,font:'big',...(Array.isArray(saved.columns)&&saved.serial!==false?{columns:saved.columns.filter(key=>withoutSerial(columns).some(column=>column.key===key))}:{})}:saved,columns);
  }catch{return null;}
}
export function writeCurrent(list: string, settings: SpSettings|null) {
  const key=currentKey(list),value=settings?JSON.stringify(settings):null;
  if(value===raw(list))return;
  if(value===null)memory.delete(key);else memory.set(key,value);
  try{if(value===null)localStorage.removeItem(key);else localStorage.setItem(key,value);}catch{/* private mode: kept for this visit */}
  window.dispatchEvent(new CustomEvent(SETTINGS_EVENT,{detail:list}));
}
