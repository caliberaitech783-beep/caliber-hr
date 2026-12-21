import {XLSX_TYPE, xlsxFile} from '../server/xlsx-file.mjs';

/** Employee Master's and Bank Details' Excel. The headings stay on line 1: Import Excel reads the file back. */
export const EMPLOYEE_MASTER_EXCEL_ACCENT = '#522E90';
export async function regionEmployeeExcel(
  columns: readonly { header: string; width: number }[],
  values: string[][],
  title = 'Employee Master Report',
) {
  const data = await xlsxFile({title, accent: EMPLOYEE_MASTER_EXCEL_ACCENT, sheets: [{
    name: title,
    columns: [{label: 'Serial No', width: 11}, ...columns.map(({header, width}) => ({label: header.toUpperCase(), width}))],
    rows: values.map((row, index) => [index + 1, ...row]),
  }]});
  return new Blob([data], {type: XLSX_TYPE});
}
