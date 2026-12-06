import {expect,it} from 'vitest';
import {loanSheetLines,monthHeading,monthText} from './loanExcel';

// The loan report's layout (owner, 1 Dec 2026): month columns as date cells, two total columns between them, a TOTAL line.
const HEAD=['SR NO','Employee Name','Emp ID','COMPANY','SALARY SITE','Location Name','STATUS','Loan Sanction Date','Loan Type Name','Loan Sanction Amount','No Of Installment',
 'AMOUNT PER MONTH','DEDUCTION START DATE','2026-09-01','2026-10-01','JAN-2025 TO MARCH 2025','2026-11-01','Dec-26','TOTAL RECOVERY','BALANCE AMT','REMARK'];

it('reads month headings and leaves every other heading alone',()=>{
 expect(['2025-01-01','Jan-25','Jan 2025',"Jan'25",'JAN-2025 TO MARCH 2025','TOTAL RECOVERY','Remark'].map(monthHeading)).toEqual(['2025-01','2025-01','2025-01','2025-01','','','']);
 expect([monthText('2026-11'),monthText('')]).toEqual(['Nov 2026','—']);
});

it('reads the loan report: headings, month-wise deductions, and skips the TOTAL line',()=>{
 const lines=loanSheetLines([HEAD,
  [1,'TEST PERSON - CMPL101','CMPL101','CMLL','OFFICE STAFF','CHANDRAPUR','ACTIVE','2026-08-20','SALARY ADVANCE',30000,6,5000,'2026-09-30',5000,5000,10000,0,'',10000,20000,'PENDING'],
  [2,'OTHER - CMPL102','CMPL102','KSR','MUNGOLI','','INACTIVE','2026-11-17','SALARY ADVANCE',20000,4,5000,'',0,0,0,0,0,0,20000,'PENDING'],
  ['','','','','','','','','TOTAL',50000,10,10000,'',5000,5000,10000,0,0,10000,40000,'']]);
 expect(lines).toHaveLength(2);
 expect(lines[0]).toMatchObject({line:2,employeeId:'CMPL101',employeeName:'TEST PERSON - CMPL101',type:'SALARY ADVANCE',sanctionDate:'2026-08-20',amount:'30000',
  instalments:'6',emi:'5000',startMonth:'2026-09-30',sheetStatus:'ACTIVE',months:{'2026-09':'5000','2026-10':'5000'}});
 // A total column between the months is not a month, and REMARK is not the line's remarks.
 expect(lines[0].remarks).toBe('');
 expect(lines[1]).toMatchObject({employeeId:'CMPL102',sheetStatus:'INACTIVE',months:{}});
});

it('the template and the old tracker have no month columns',()=>{
 const [line]=loanSheetLines([['Emp/Ref','Name','Type','Amount','Instalment','Total instalments','Deducted amount','Instalments deducted','Next due'],
  ['CMLL101','RAVI','Loan','120000','10000','12','50000','5','2026-12']]);
 expect(line).toMatchObject({employeeId:'CMLL101',emi:'10000',instalments:'12',recovered:'50000',instalmentsRecovered:'5',nextDue:'2026-12'});
 expect(line.months).toBeUndefined();
 expect(()=>loanSheetLines([['Name','Amount']])).toThrow(/no Employee ID heading/);
});
