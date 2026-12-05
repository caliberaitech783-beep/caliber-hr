export type UpdateField='name'|'department'|'designation'|'category'|'reportingTo'|'contact'|'email'|'workingHours'|'aFormNo'|'accommodation'|'messPlan'|'weeklyOff'|'joiningDate'|'salaryScheme'|'skill'|'monthlyGrossSalary'|'fixedSalary';
export type UpdateSection=''|'salary';
export const UPDATE_FIELDS:readonly (readonly [UpdateField,string])[];
export const SALARY_UPDATE_FIELDS:readonly (readonly [UpdateField,string])[];
export function sectionFields(section?:UpdateSection):readonly (readonly [UpdateField,string])[];
export type EmployeeMasterUpdateEntry={sheet:string;row:number;employeeId:string;site:string;values:Partial<Record<UpdateField,string>>};
export type EmployeeMasterUpdateProblem={sheet:string;row:number;employeeId:string;name:string;reason:string};
export function readEmployeeMasterUpdateSheets(sheets:{name:string;rows:unknown[][];rawRows?:unknown[][]}[],section?:UpdateSection):{entries:EmployeeMasterUpdateEntry[];problems:EmployeeMasterUpdateProblem[];sheets:{sheet:string;rows:number;read:number;used:string[];ignored:string[];note?:string}[]};
