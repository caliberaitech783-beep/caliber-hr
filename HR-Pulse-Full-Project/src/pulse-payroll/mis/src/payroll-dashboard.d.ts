import type {ComponentType} from 'react';
import type {PulseReportProps} from '../../../pulse-salary/mis/src/salary-processing';
declare const PayrollDashboard:ComponentType<{session:{token:string};fetcher?:(url:string,options?:RequestInit)=>Promise<Response>;ReportSection:ComponentType<PulseReportProps>;initialSr?:number;today?:string}>;
export default PayrollDashboard;
