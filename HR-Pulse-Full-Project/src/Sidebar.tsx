import {Fragment,type ReactNode,type RefObject} from 'react';
import {ChevronDown,PanelLeftClose,PanelLeftOpen,Pin,PinOff,Search,type LucideIcon} from 'lucide-react';
import Logo from './Logo';
import {attendanceGroup} from './AttendanceManagement';

/* The side menu (owner, 12 Dec 2026: "i also want to rebuild this", preview approved the same day).
   - The menus are sorted under small group names (People, Time and pay, Approvals, Setup, Reports); the order and the
     group of each menu come from Workspace (navItems, navGroups).
   - Hide sidebar and Auto-hide are two small buttons beside the logo instead of two wide ones that were cut off.
   - Every sub menu is the same indented list. Corporate / HO and OB / COAL stay side by side on top of the Employee
     Management list, and Attendance Management keeps its groups as a second level.
   - Hidden, the menu is a strip of icons; with Auto-hide on it goes away fully and comes back from the left edge of the
     screen (Workspace's menu-edge), then leaves again when the pointer leaves it.
   What a login may see, the search, Ctrl+K and what each button opens are unchanged. */
const EMPLOYEE_GROUPS=['Corporate / HO','OB / COAL'];
const submenuId=(name:string)=>`submenu-${name.replaceAll(' ','-')}`;

type Props={
  menus:readonly (readonly [string,LucideIcon])[];
  page:string;
  /** The group name a menu is listed under; '' for a menu with no group name above it. */
  groupOf:(name:string)=>string;
  childrenFor:(name:string)=>string[];
  /** The open sub menu of a menu. */
  selectedFor:(name:string)=>string;
  menuLabel:(name:string)=>string;
  submenuLabel:(parent:string,name:string)=>string;
  employeeGroup:string;
  expandedMenu:string;setExpandedMenu:(name:string)=>void;
  expandedAttendanceGroup:string;setExpandedAttendanceGroup:(group:string)=>void;
  collapsed:boolean;setCollapsed:(value:boolean)=>void;
  autoHide:boolean;setAutoHide:(value:boolean)=>void;
  navQuery:string;setNavQuery:(value:string)=>void;
  navSearch:RefObject<HTMLInputElement|null>;
  searchAttention:boolean;focusMenuSearch:()=>void;
  navigate:(name:string)=>void;
  openSubmenu:(name:string,item:string)=>void;
  children?:ReactNode;
};

export default function Sidebar({menus,page,groupOf,childrenFor,selectedFor,menuLabel,submenuLabel,employeeGroup,expandedMenu,setExpandedMenu,expandedAttendanceGroup,setExpandedAttendanceGroup,collapsed,setCollapsed,autoHide,setAutoHide,navQuery,setNavQuery,navSearch,searchAttention,focusMenuSearch,navigate,openSubmenu,children}:Props){
  const query=navQuery.trim().toLowerCase();
  const matches=(name:string,item:string)=>!query||submenuLabel(name,item).toLowerCase().includes(query)||menuLabel(name).toLowerCase().includes(query);
  const visibleMenus=menus.filter(([name])=>!query||menuLabel(name).toLowerCase().includes(query)||childrenFor(name).some(item=>submenuLabel(name,item).toLowerCase().includes(query)));
  /* Auto-hide: the menu leaves when the pointer leaves it, unless the person is typing in its search box. */
  const leave=()=>{if(autoHide&&!collapsed&&document.activeElement!==navSearch.current)setCollapsed(true);};
  return <aside onMouseLeave={leave}>
    <div className="side-head">
      <Logo/>
      <button type="button" role="switch" className={'side-icon-button'+(autoHide?' on':'')} aria-checked={autoHide} aria-label={`Auto-hide ${autoHide?'On':'Off'}`} title={`Auto-hide: ${autoHide?'On':'Off'}`} onClick={()=>{const next=!autoHide;if(next)setCollapsed(true);setAutoHide(next);}}>{autoHide?<PinOff/>:<Pin/>}</button>
      <button type="button" className="side-icon-button" aria-label={collapsed?'Show sidebar':'Hide sidebar'} title={collapsed?'Show sidebar':'Hide sidebar'} onClick={()=>setCollapsed(!collapsed)}>{collapsed?<PanelLeftOpen/>:<PanelLeftClose/>}</button>
    </div>
    <div className="sidebar-tools" aria-label="Sidebar controls">
      <label className={'sidebar-search'+(searchAttention?' attention':'')} title={collapsed?'Smart search':undefined} onClick={()=>{if(collapsed)focusMenuSearch();}}><Search/><input ref={navSearch} value={navQuery} onChange={event=>setNavQuery(event.target.value)} placeholder="Smart search…" aria-label="Smart search navigation"/><kbd>Ctrl K</kbd></label>
    </div>
    <nav>
      {visibleMenus.map(([name,Icon],index)=>{
        const group=groupOf(name),firstOfGroup=Boolean(group)&&(index===0||groupOf(visibleMenus[index-1][0])!==group);
        const items=childrenFor(name),selected=selectedFor(name),open=items.length>0&&(expandedMenu===name||Boolean(query));
        const shown=items.filter(item=>matches(name,item));
        const leaf=(item:string,pressed=page===name&&selected===item)=><button key={item} type="button" className={pressed?'selected':''} aria-pressed={pressed} onClick={()=>openSubmenu(name,item)}>{submenuLabel(name,item)}</button>;
        const pair=name==='Employee Master'?shown.filter(item=>EMPLOYEE_GROUPS.includes(item)):[];
        return <Fragment key={name}>
          {firstOfGroup&&<p className="nav-section">{group}</p>}
          <div className="nav-entry">
            <button type="button" className={'nav-main'+(page===name?' active':'')} title={menuLabel(name)} aria-expanded={items.length?open:undefined} aria-controls={items.length?submenuId(name):undefined} onClick={()=>{if(items.length){setExpandedMenu(expandedMenu===name?'':name);setCollapsed(false);}navigate(name);}}><Icon/><span>{menuLabel(name)}</span>{items.length>0&&<ChevronDown className={'chev '+(open?'expanded':'')}/>}</button>
            {open&&<div id={submenuId(name)} className="side-sub" aria-label={`${menuLabel(name)} submenus`}>
              {name==='Attendance Management'
                ?[...new Set(shown.map(attendanceGroup))].map(groupName=>{
                  const groupItems=shown.filter(item=>attendanceGroup(item)===groupName),groupOpen=Boolean(query)||expandedAttendanceGroup===groupName;
                  return <Fragment key={groupName}>
                    <button type="button" className={'side-sub-group'+(attendanceGroup(selected)===groupName?' current':'')} aria-expanded={groupOpen} onClick={()=>setExpandedAttendanceGroup(groupOpen&&!query?'':groupName)}><span>{groupName}</span><ChevronDown className={'chev '+(groupOpen?'expanded':'')}/></button>
                    {groupOpen&&<div className="side-sub" aria-label={`${groupName} options`}>{groupItems.map(item=>leaf(item))}</div>}
                  </Fragment>;
                })
                :<>
                  {pair.length>0&&<div className="side-seg">{pair.map(item=>leaf(item,page===name&&employeeGroup===item))}</div>}
                  {shown.filter(item=>!pair.includes(item)).map(item=>leaf(item))}
                </>}
            </div>}
          </div>
        </Fragment>;
      })}
      {query&&!visibleMenus.length&&<p className="sidebar-no-results">No matching menu</p>}
    </nav>
    {children}
  </aside>;
}
