export const departmentStructure:Record<string,{subdepartments:string[];designations:string[]}>= {
 Production:{subdepartments:['Operations','Plant Operations','Output Monitoring'],designations:['Manager','Engineer','Supervisor','Executive']},
 Maintenance:{subdepartments:['Preventive Maintenance','Breakdown Maintenance'],designations:['Manager','Engineer','Supervisor','Technician','HELPER']},
 HSD:{subdepartments:['Fuel Management','Fuel Dispensing','Fuel Reconciliation'],designations:['Manager','Fuel Supervisor','Fuel Operator','Fuel Attendant','HELPER']},
 Procurement:{subdepartments:['Purchase','Vendor Management','Material Sourcing'],designations:['Manager','Officer','Executive']},
 'Human Resources':{subdepartments:['Recruitment','Payroll','HR Operations','Training'],designations:['Manager','Executive','Officer','Recruiter']},
 Administration:{subdepartments:['Office Administration','Facilities','Housekeeping'],designations:['Manager','Officer','Executive','Office Assistant']},
 EHS:{subdepartments:['Environment','Health','Safety','Statutory Compliance'],designations:['EHS Manager','Safety Officer','Safety Supervisor','Environmental Officer']},
 Mechanical:{subdepartments:['Mechanical Workshop','Equipment Maintenance'],designations:['Manager','Engineer','Fitter','Mechanic','HELPER']},
 Logistics:{subdepartments:['Transportation','Fleet Operations','Dispatch'],designations:['Manager','Transport Officer','Fleet Supervisor','Dispatcher']},
 Billing:{subdepartments:['Client Billing','Vendor Billing','Invoice Processing'],designations:['Manager','Executive','Officer']},
 Management:{subdepartments:['Operations Management','Site Management','Corporate Management'],designations:['CMD','Managing Director','General Manager','Deputy General Manager','VP(MINING)','Site In-Charge','Company secretary','INTERN']},
 Accounts:{subdepartments:['Accounts Payable','Accounts Receivable','Bookkeeping'],designations:['CA','Manager','Accountant','Executive']},
 'Information Technology':{subdepartments:['IT Support','Software','Network Administration'],designations:['Manager','System Administrator','Executive','Support Engineer']},
 'Mining (Coal)':{subdepartments:['Mine Operations','Overburden','Coal Production','Mine Planning'],designations:['Manager','Engineer','Mining Sirdar','Overman','Mine Supervisor']},
 'RTO & Insurance':{subdepartments:['Vehicle Registration','Permit','Insurance Claims'],designations:['RTO Executive','Insurance Executive','Compliance Officer']},
 Banking:{subdepartments:['Salary Accounts','Bank Reconciliation','CSP Coordination'],designations:['Coordinator','Executive','Bank Reconciliation Executive']},
 Finance:{subdepartments:['Budgeting','Financial Planning','Treasury'],designations:['Manager','Executive','Financial Analyst']},
 Store:{subdepartments:['Inventory','Material Receipt','Material Issue'],designations:['Manager','Officer','Storekeeper','Inventory Executive','HELPER']},
 Electrical:{subdepartments:['Electrical Maintenance','Power Systems','Equipment Electricals'],designations:['Manager','Engineer','Electrician','Supervisor']},
 Tender:{subdepartments:['Tender Preparation','Bid Management','Contract Documentation'],designations:['Manager','Executive','Bid Coordinator','Contract Executive']},
 Driver:{subdepartments:['Heavy Vehicles','Light Vehicles','Passenger Transport','Service Vehicles'],designations:['Volvo Driver','Eicher Driver','LMV Driver','Tipper Driver','Service Van Driver','Bus Driver','Water tanker driver']},
 Operator:{subdepartments:['Heavy Earth Moving Machinery (HEMM)','Drilling','Loading & Hauling'],designations:['Loader Operator','Dumper Operator','Grader Operator','Drill Operator','Excavator Operator']},
 'MAINTENANCE HEMM':{subdepartments:['General'],designations:['HELPER']},
 'MAINTENANCE TIPPER':{subdepartments:['General'],designations:['HELPER']},
};

export function joiningDesignations(department: string): string[] {
 return department ? departmentStructure[department]?.designations || [] : [...new Set(Object.values(departmentStructure).flatMap(value => value.designations))];
}

/* Owner, 6 Dec 2026: HELPER is shared by Maintenance, HSD, Mechanical, Store, Maintenance HEMM and Maintenance Tipper
   in both employee groups. HEMM and Tipper share their existing General sub-department.
   OB / COAL department master (owner, 4 Dec 2026, "DEPARTMENT MASTER.xlsx": "we are adding new data", "do not change
   anything old / existing"). Its remaining additions are for OB / COAL only. Names are kept
   as the Excel writes them. The Excel has no sub-departments, so a department that is new here gets the one
   sub-department "General"; a department that already exists keeps its own sub-departments and designations and only
   gains the designations it did not have.
   Owner, 4 Dec 2026: "Don't do duplicate entries". A department of the Excel that is an old department under a shorter
   name (obCoalSameDepartment) is that old department: no second ADMIN beside Administration. */
export const OB_COAL_GENERAL_SUBDEPARTMENT = 'General';
export const obCoalDepartmentMaster: Record<string, string[]> = {
 ACCOUNTS: ['ACCOUNTANT'],
 ADMIN: ['CAMP SUPERVISOR', 'MESS INCHARGE', 'MESS SUPERVISOR', 'CAMP HELPER', 'LAUNDRYMAN', 'OFFICE EXECUTIVE'],
 DRIVER: ['BUS DRIVER', 'LMV DRIVER', 'DIESEL TANKER DRIVER', 'SERVICE VAN DRIVER', 'WATER TANKER DRIVER', 'SHIFT VAN DRIVER', 'TIPPER DRIVER'],
 'Drill Department': ['Drill Helper', 'Drill Mechanic', 'Drill Supervisor'],
 ELECTRICIAN: ['AUTO ELECTRICIAN', 'ASST. ELECTRICIAN', 'AC ELECTRICIAN', 'SENIOR HELPER', 'ELECTRICIAN HELPER'],
 HR: ['MANAGER', 'ASST. EXECUTIVE', 'DATA ENTRY OPERATOR', 'EXECUTIVE', 'SR. EXECUTIVE', 'SR. MANAGER', 'ASST MANAGER'],
 HSD: ['DATA ENTRY OPERATOR', 'DIESEL HELPER', 'DIESEL SUPERVISOR', 'HSD SUPERVISOR', 'SITE INCHARGE'],
 MAINTENANCE: ['DATA ENTRY OPERATOR', 'MIS EXECUTIVE', 'WELDER', 'WELDING HELPER', 'LATHE OPERATOR'],
 'MAINTENANCE HEMM': ['ASST MECHANIC DOZER', 'ASST MECHANIC PC', 'DATA ENTRY OPERATOR', 'DOZER HELPER', 'DRILL HELPER', 'DRILL MECHANIC', 'DRILL SUPERVISOR', 'HEMM SUPERVISOR', 'MAINTENANCE MANAGER', 'MECHANIC DOZER', 'MECHANIC PC', 'PC HELPER', 'SR HELPER DOZER', 'SR. MECHANIC PC', 'SR. PC HELPER'],
 'MAINTENANCE TIPPER': ['CLS MECHANIC', 'ASST MECHANIC PATTA', 'ASST MECHANIC TIPPER', 'ASST TYRE FITTER', 'ASST. MECHANIC', 'CLS HELPER', 'DATA ENTRY OPERATOR', 'DENTER', 'LMV MECHANIC', 'MAINTENANCE INCHARGE', 'MAINTENANCE MANAGER', 'MAINTENANCE SUPERVISOR', 'MECHANIC', 'MECHANIC TIPPER', 'PATTA MECHANIC', 'SR. HELPER', 'SR. MECHANIC', 'TIPPER HELPER', 'TYRE FITTER', 'TYRE HELPER', 'TYRE SUPERVISOR', 'WASHING HELPER', 'TYRE INCHARGE', 'WASHING SUPERVISOR'],
 MANWAY: ['TIME KEEPER', 'MANWAY INCHARGE', 'MANWAY SUPERVISOR', 'EXECUTIVE'],
 MIS: ['ASST. EXECUTIVE', 'MIS EXECUTIVE', 'MIS MANAGER', 'DATA ENTRY OPERATOR'],
 OPERATOR: ['DOZER OPERATOR', 'DRILL OPERATOR', 'EXCAVATOR OPERATOR', 'GRADER OPERATOR', 'HYDRA OPERATOR', 'LOADER OPERATOR'],
 PRODUCTION: ['BLASTING HELPER', 'BLASTING SUPERVISOR', 'DRIVER TRAINER', 'DUMP SUPERVISOR', 'JHANDIMAN', 'PRODUCTION MANAGER', 'PRODUCTION INCHARGE', 'SENIOR SURVEYOR', 'SURVEYOR', 'SHIFT INCHARGE', 'SITE SUPERVISOR', 'SURVEY HELPER'],
 'PROJECT HEAD': ['PROJECT MANAGER'],
 STORE: ['DATA ENTRY OPERATOR', 'ASSISTANT EXECUTIVE', 'STORE EXECUTIVE', 'STORE HELPER', 'STORE INCHARGE', 'STORE MANAGER', 'STORE SUPERVISOR'],
};

export const obCoalSameDepartment: Record<string, string> = {ADMIN: 'Administration', HR: 'Human Resources', ELECTRICIAN: 'Electrical'};

/* "Asst. Tyre Fitter" = "ASST TYRE FITTER" = "asst  tyre fitter": one name, so nothing is listed twice. */
const sameName = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export type EmployeeGroup = 'Corporate / HO' | 'OB / COAL';
type DepartmentStructure = typeof departmentStructure;

function buildObCoalStructure(): DepartmentStructure {
 const result: DepartmentStructure = Object.fromEntries(Object.entries(departmentStructure).map(([name, value]) => [name, {subdepartments: [...value.subdepartments], designations: [...value.designations]}]));
 for (const [name, added] of Object.entries(obCoalDepartmentMaster)) {
  const known = obCoalSameDepartment[name] || name, existing = Object.keys(result).find(key => sameName(key) === sameName(known));
  const entry = existing ? result[existing] : (result[name] = {subdepartments: [OB_COAL_GENERAL_SUBDEPARTMENT], designations: []});
  for (const designation of added) if (!entry.designations.some(value => sameName(value) === sameName(designation))) entry.designations.push(designation);
 }
 return result;
}
const obCoalStructure = buildObCoalStructure();
const corporateDepartmentStructure: DepartmentStructure = {
 ...departmentStructure,
 Commercial: {subdepartments: [OB_COAL_GENERAL_SUBDEPARTMENT], designations: ['Executive']},
};

/** Shared departments, including HELPER in six departments; OB / COAL also includes its department master additions. */
export function departmentStructureFor(group?: EmployeeGroup): DepartmentStructure {
 return group === 'OB / COAL' ? obCoalStructure : group === 'Corporate / HO' ? corporateDepartmentStructure : departmentStructure;
}
