import {WORKING_HOURS_FIELD} from '../server/working-hours.mjs';

export const SALARY_FIELD_NAMES=['Salary Type','Salary Structure /Scheme','Skill Category','Govt Wage Rate (per day)',
 'Gross Salary (for 26 days)','Monthly Gross Salary','Site / Project','Accommodation Category','Mess Deduction','Mess Plan',
 'Special Approval (food)','PT State'] as const;

export const EMPLOYEE_DOCUMENT_NAMES=['Candidate photo','Aadhaar (masked display)','Police verification','Self declaration form','PAN',
 'Education certificates','Previous employment / experience proof','Bank proof / cancelled cheque','UAN / PF details','ESIC details',
 'VTC certificate','Medical fitness certificate','Driving licence','Driving licence check consent','Operator competency certificate','Address proof'] as const;

export function makeEmployeeUpdateSections(documentNames:readonly string[]=EMPLOYEE_DOCUMENT_NAMES){return [
 {name:'Joining & Personal Details',columns:['Employee Code','Joining Category *','A-Form No.','Leave Available','Full Name as per Aadhar','Full Name *','Marital Status','Father / Spouse Name *','Date of Birth','Gender','Caste/category','Identification mark','BLOOD GROUP','Mobile *','Alternate Mobile','Candidate E-mail *','Aadhaar No. *','PAN No.','UAN','ESIC Applicable','Present Address','Reference Type','Reference Name','Permanent Address','Emergency Contact Name','Emergency Contact Number']},
 {name:'Job & Posting Details',columns:['Employee Code','Site *','Department *','Sub-department *','Designation *','Grade','Employee Category','Reporting To','Joining Date *','Shift *',WORKING_HOURS_FIELD,'Resident','Employment Type','Probation Period','Confirmation Status','Trial Form No.','Trial Result','Cost Centre / Project Code']},
 {name:'Salary Details',columns:['Employee Code',...SALARY_FIELD_NAMES]},
 {name:'Bank Details',columns:['Employee Code','Bank Name','Bank Account No','New Account No','IFSC Code','Branch Name','Payment Mode']},
 {name:'Educational Details',columns:['Employee Code','Qualification','Board / University','Institute / College','Year of Passing','Percentage / CGPA']},
 {name:'Family Details',columns:['Employee Code','Marital Status','Family Member Name','Relationship','Aadhaar Number','Family Date of Birth','Contact No.','Occupation','Dependent? (Y/N)']},
 {name:'Previous Work Experience',columns:['Employee Code','Employer Name','Previous Designation','From Date','To Date','Last Drawn Salary','Reason for Leaving']},
 {name:'Document Checklist',columns:['Employee Code',...documentNames]},
];}

export const employeeUpdateSections=makeEmployeeUpdateSections();
