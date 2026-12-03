import {useEffect,useState} from 'react';
import {ExternalLink} from 'lucide-react';
import {api,type Lookup,type RecordRow} from './api';
import {Approvals,Overview} from './Modules';
import PulseIIPayrollPage from './PulseIIPayrollPages';
import WorkingNow from './WorkingNow';
import {missingJoiningField} from '../server/joining-required.mjs';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';

export const dashboardTabs=[
  'Management Dashboard','HR Dashboard','Department-Wise Dashboard','Employee Summary',
  'Pending Approvals','Alerts & Notifications',
] as const;
export type DashboardTab=typeof dashboardTabs[number];
/* The Payroll Dashboard is also a view of this page, and the one it opens on (owner, 3 Dec 2026: "make this double
   size big and bold and open dashboard on this default"). Only for a login that has Payroll Management. */
export const PAYROLL_DASHBOARD='Payroll Dashboard';
export type DashboardView=DashboardTab|typeof PAYROLL_DASHBOARD;

type Employee=Omit<RecordRow,'data'>&{data:Record<string,unknown>;office:Record<string,unknown>};
type EmployeePage={rows:Omit<Employee,'office'>[];total:number;pageSize:number};

function employeeDetails(employee:Employee){
  const {data,office}=employee;
  const missing:string[]=[];
  if(!String(office.UAN||office['UAN No.']||data.uan||'').trim())missing.push('UAN');
  const role=[office['Employee Category'],office['Designation *'],data.designationTitle].join(' ');
  if(/\b(driver|operator)\b/i.test(role)&&!String(office['VT Certificate No.']||data.vtc||'').trim())missing.push('VTC');
  const required=Object.keys(office).length?missingJoiningField(office,{workingHours:false}):undefined;
  if(required)missing.push(required);
  return missing;
}

function EmployeeDashboard({grant,tab}:{grant:string;tab:DashboardTab}){
  const [employees,setEmployees]=useState<Employee[]|null>(null);
  const [departments,setDepartments]=useState<Lookup[]>([]);
  const [error,setError]=useState('');
  const [refresh,setRefresh]=useState(0);
  const byDepartment=tab==='Department-Wise Dashboard';
  useEffect(()=>{
    let active=true;
    async function load(){
      try{
        const lookup=byDepartment?api<Lookup[]>(grant,'lookups').catch(()=>[]):Promise.resolve([]);
        const first=await api<EmployeePage>(grant,'records/employees?page=1');
        const rows=[...first.rows];
        const pages=Math.ceil(first.total/first.pageSize);
        for(let page=2;active&&page<=pages;page++){
          rows.push(...(await api<EmployeePage>(grant,'records/employees?page='+page)).rows);
        }
        const options=await lookup;
        if(!active)return;
        setDepartments(options.filter(row=>row.kind==='departments'));
        setEmployees([...new Map(rows.map(row=>{
          const fields=row.data.officeData??row.data.fields;
          const office=fields&&typeof fields==='object'&&!Array.isArray(fields)?fields as Record<string,unknown>:{};
          return [row.id,{...row,office}] as const;
        })).values()]);
        setError('');
      }catch(e){if(active)setError((e as Error).message);}
    }
    void load();
    return()=>{active=false;};
  },[grant,byDepartment,refresh]);

  const departmentNames=new Map(departments.map(row=>[row.id,row.name]));
  const departmentCounts=new Map<string,number>();
  const statusCounts=new Map<string,number>();
  const pending=employees?.filter(row=>['ACTIVE','APPROVED','PENDING'].includes(row.status)).map(row=>({row,fields:employeeDetails(row)})).filter(({fields})=>fields.length)||[];
  for(const employee of employees||[]){
    const department=String(employee.office['Department *']||employee.office.Department||departmentNames.get(String(employee.data.departmentId))||employee.data.department||'Unassigned');
    departmentCounts.set(department,(departmentCounts.get(department)||0)+1);
    statusCounts.set(employee.status,(statusCounts.get(employee.status)||0)+1);
  }
  const totals=byDepartment?departmentCounts:statusCounts;
  /* One-click heading sorting (owner, 30 Nov 2026, sorting audit). The counts open in name order. */
  const pendingSort=useTableSort(pending,({row,fields},key)=>key==='code'?row.code:key==='name'?row.name:fields.join(', '));
  const totalSort=useTableSort([...totals].sort(([a],[b])=>a.localeCompare(b)),([name,count],key)=>key==='count'?count:name,{key:'name',direction:'asc'});

  return <section className="data-card">
    <div className="data-heading"><div><h2>{tab==='Pending Approvals'?'Pending employee entries':tab}</h2>
      {tab==='Pending Approvals'&&<p>Review missing UAN, applicable VTC, and other required joining details.</p>}</div>
      <button type="button" onClick={()=>setRefresh(value=>value+1)}>Refresh</button>
    </div>
    {error?<p role="alert" className="error">{error}</p>:!employees?<p role="status">Loading employee records…</p>:tab==='Pending Approvals'?
      pending.length?<div className="table-scroll"><table><thead><tr><SortableHeader label="Employee code" sortKey="code" sort={pendingSort.sort} onSort={pendingSort.onSort}/><SortableHeader label="Employee" sortKey="name" sort={pendingSort.sort} onSort={pendingSort.onSort}/><SortableHeader label="Pending details" sortKey="details" sort={pendingSort.sort} onSort={pendingSort.onSort}/></tr></thead><tbody>
        {pendingSort.sorted.map(({row,fields})=><tr key={row.id}><td>{row.code}</td><td>{row.name}</td><td>{fields.join(', ')}</td></tr>)}
      </tbody></table></div>:<p>No pending employee details found.</p>:
      totals.size?<div className="table-scroll"><table><thead><tr><SortableHeader label={byDepartment?'Department':'Status'} sortKey="name" sort={totalSort.sort} onSort={totalSort.onSort}/><SortableHeader label="Employees" sortKey="count" sort={totalSort.sort} onSort={totalSort.onSort}/></tr></thead><tbody>
        {totalSort.sorted.map(([name,count])=><tr key={name}><td>{name}</td><td>{count}</td></tr>)}
      </tbody></table></div>:<p>No employee records found.</p>}
  </section>;
}

/* payrollView (owner, 3 Dec 2026): the login has Payroll Management, so the Payroll Dashboard is the first, big view
   of this page and the one it opens on. It is the same Pulse-II page as Payroll Management › Payroll Dashboard, shown
   in the same frame. onPayrollDashboard is for HR Pulse inside Pulse-II (/hr/), where that page cannot be framed:
   there the button stays a way to the Payroll Management entry (owner, 3 Dec 2026: "give this link on hr dashbaoord
   also"). The strip under the views says how many logins are signed in now, site by site (WorkingNow). */
export default function Dashboard({tab,select,grant,actor,notice,canSeeEmployees,canSeeAttendance,canApprove,onEmployees,showEmployees,payrollView=false,onPayrollDashboard}:{
  tab:DashboardView;select:(tab:DashboardView)=>void;grant:string;actor:string;notice:(message:string)=>void;
  canSeeEmployees:boolean;canSeeAttendance:boolean;canApprove:boolean;onEmployees:()=>void;showEmployees:boolean;payrollView?:boolean;onPayrollDashboard?:()=>void;
}){
  return <>
    <div className="module-tabs" role="group" aria-label="Dashboard views">
      {payrollView&&<button type="button" className={'dashboard-payroll-link'+(tab===PAYROLL_DASHBOARD?' selected':'')} aria-pressed={tab===PAYROLL_DASHBOARD} onClick={()=>select(PAYROLL_DASHBOARD)}><ExternalLink aria-hidden="true"/>{PAYROLL_DASHBOARD}</button>}
      {dashboardTabs.map(label=><button key={label} type="button" className={tab===label?'selected':''} aria-pressed={tab===label} onClick={()=>select(label)}>{label}</button>)}
      {!payrollView&&onPayrollDashboard&&<button type="button" className="dashboard-payroll-link" title="Opens the Payroll Dashboard under Payroll Management" onClick={onPayrollDashboard}><ExternalLink aria-hidden="true"/>{PAYROLL_DASHBOARD}</button>}
    </div>
    <WorkingNow grant={grant}/>
    {tab===PAYROLL_DASHBOARD&&payrollView&&<PulseIIPayrollPage name="Payroll Dashboard"/>}
    {(tab==='Management Dashboard'||tab==='HR Dashboard')&&<Overview grant={grant} report={tab==='Management Dashboard'} onEmployees={onEmployees} showEmployees={showEmployees}/>}
    {(tab==='Employee Summary'||tab==='Department-Wise Dashboard'||tab==='Pending Approvals')&&(canSeeEmployees?
      <EmployeeDashboard key={grant+tab} grant={grant} tab={tab}/>:<p>Employee record access is required for this view.</p>)}
    {tab==='Pending Approvals'&&(canApprove?<Approvals grant={grant} actor={actor} notice={notice}/>:<p>Approval Management access is required to review approvals.</p>)}
    {tab==='Alerts & Notifications'&&<section className="data-card"><h2>Alerts & Notifications</h2><p>Review employee details and approval requests that need attention.</p><button type="button" onClick={()=>select('Pending Approvals')}>Open Pending Approvals</button></section>}
  </>;
}
