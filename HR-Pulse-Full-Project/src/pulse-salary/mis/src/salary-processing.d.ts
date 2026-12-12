import type {ComponentType,ReactNode} from 'react';
export type PulseColumn<T=any>={key:string;label:string;value:(row:T)=>unknown;render?:(row:T)=>ReactNode};
export type PulseReportProps<T=any>={title:string;description?:string;rows?:T[];columns?:PulseColumn<T>[];rowKey?:(row:T)=>string;rowClassName?:(row:T)=>string;onRowClick?:((row:T)=>void)|null;isTotalRow?:(row:T)=>boolean;emptyMessage?:string;dataReady?:boolean;reportKey?:string;category?:string;recordDateFilter?:unknown;children?:ReactNode};
declare const SalaryProcessing:ComponentType<{session:{token:string};ReportSection:ComponentType<PulseReportProps>}>;
export default SalaryProcessing;
