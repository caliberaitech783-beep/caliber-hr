import MessMaster from './MessMaster';
import SalaryHeadMaster from './SalaryHeadMaster';
import AttendancePolicySettings from './AttendancePolicy';

/* Other Masters (owner, 2 Dec 2026: "create import export tab with smart filter in it..... create a main tab before
   administrator setting as -- other masters and make the mess inside it"). A main menu just before Administration &
   Settings, for logins with Master Configuration (the Mess Master routes check it). Mess Master moved here from Master
   Configuration. Import / Export holds Mess Master's export (Smart Print filters, Download Excel) and import (Import
   Excel with the filter preview). A new master of this group is added to `otherMastersMenus`. */
// Salary Head Master (owner, 2 Dec 2026): the salary heads and their site-wise HPC values (SalaryHeadMaster.tsx).
export const otherMastersMenus=['Mess Master','Salary Head Master','HR Policy Master','Import / Export'] as const;
export type OtherMastersMenu=typeof otherMastersMenus[number];

export default function OtherMasters({grant,menu,onMenu}:{grant:string;menu:OtherMastersMenu;onMenu:(menu:OtherMastersMenu)=>void}){
 return <section className="master-configuration" aria-label="Other Masters">
  <div className="module-tabs" aria-label="Other masters menus">
   {otherMastersMenus.map(item=><button type="button" key={item} className={menu===item?'selected':''} aria-pressed={menu===item} onClick={()=>onMenu(item)}>{item}</button>)}
  </div>
  {menu==='Import / Export'?<MessMaster key="transfer" grant={grant} view="transfer"/>:menu==='Salary Head Master'?<SalaryHeadMaster grant={grant}/>:menu==='HR Policy Master'?<AttendancePolicySettings grant={grant}/>:<MessMaster key="master" grant={grant}/>}
 </section>;
}
