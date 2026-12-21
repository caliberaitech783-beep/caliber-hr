import {listReport, printHtml} from './smartPrint/smartPrintModel';
/** The print preview of a master's list, in a window of its own: the same page as Smart Print. */
export function assetPrintHtml(title:string,columns:{key:string;label:string}[],rows:Record<string,unknown>[]){
 const page=printHtml(listReport({title,labels:columns.map(column=>column.label),rows:rows.map(row=>columns.map(column=>row[column.key]??'—'))}));
 return page.replace('</style>','button{margin:12px;padding:10px 18px;font:600 15px Arial;color:#fff;background:#6a2db8;border:0;border-radius:8px}@media print{button{display:none}}</style>')
  .replace('<body>','<body><button onclick="window.print()">Print / Save as PDF</button>');
}
