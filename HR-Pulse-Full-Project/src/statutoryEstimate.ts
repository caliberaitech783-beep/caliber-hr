import {CFG,annTax,epf,pt,ptKey} from './salaryCalc';

/* Estimated employee PF / ESIC / PT / TDS from the Salary Scheme master, for HR to review before saving.
   Used by PF / ESIC / PT / TDS (one employee) and by Finalize payslips (every employee of an approved muster).
   TDS projects eleven more months at the full monthly salary. */
export type StatutoryAmounts={pf:number;esic:number;pt:number;tds:number};
type Summary={gross:number;earnings:Record<string,number>};
export function estimateStatutory(summary:Summary,structure:Record<string,number>,month:string,state:string,scheme:'STD'|'STDW'):StatutoryAmounts{
  const monthlySalary=Object.values(structure).reduce((sum,value)=>sum+value,0);
  const projectedTaxable=summary.gross+monthlySalary*11-CFG.std;
  return {
    pf:epf(summary.earnings.basic),
    esic:structure.basic<=CFG.esicLimit?Math.ceil(summary.earnings.basic*CFG.esicRate):0,
    pt:pt(summary.gross,ptKey(state,scheme),Number(month.slice(5))),
    tds:Math.round(annTax(Math.max(0,projectedTaxable))/12)
  };
}
