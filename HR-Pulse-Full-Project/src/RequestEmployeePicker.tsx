import type {Lookup} from './api';
import TransferPicker from './TransferPicker';

type Props={
  label:string;reference?:string;value:string;siteId:string;lookups:Lookup[];
  disabled:boolean;required?:boolean;savedName?:string;
  /** The box holds the Employee ID alone once a person is picked (Leave Allocation, owner 24 Dec 2026); the list still shows ID · name. */
  codeOnly?:boolean;
  onChange:(employee:Lookup|undefined)=>void;
};

export default function RequestEmployeePicker({label,reference,value,siteId,lookups,disabled,required,savedName,codeOnly,onChange}:Props){
  const employees=lookups.filter(employee=>employee.kind===reference&&(!siteId||!employee.site_id||employee.site_id===siteId));
  const saved=lookups.find(employee=>employee.id===value);
  return <TransferPicker label={label} value={value} disabled={disabled} required={required}
    placeholder="Search Employee ID or name" resultLimit={30} clearable
    savedLabel={value?(saved?(codeOnly?saved.code:`${saved.code} · ${saved.name}`):!codeOnly&&savedName||'Saved employee'):''}
    options={employees.map(employee=>({value:employee.id,label:`${employee.code} · ${employee.name}`,employeeCode:employee.code,...(codeOnly?{chosen:employee.code}:{})}))}
    onChange={id=>onChange(employees.find(employee=>employee.id===id))}/>;
}
