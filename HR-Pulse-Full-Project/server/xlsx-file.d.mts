export type XlsxColumn = string | {label: string; width?: number};
export type XlsxLine = {text: string; kind: 'company'|'title'|'line'};
export type XlsxSheet = {
  /** A line over the headings, one label for each group of columns; the headings are then the next line. */
  bands?: readonly {label: string; span: number}[];
  /** The headings stay on one line: each column is at least as wide as its heading. */
  plainHead?: boolean;
  name: string; columns: readonly XlsxColumn[]; rows: readonly (readonly unknown[])[]; top?: XlsxLine[]; foot?: string[][]; totals?: number; report?: boolean; page?: string; wide?: 'one'; repeat?: number[]};
export const XLSX_TYPE: string;
export const HR_PURPLE: string;
export function xlsxText(value: unknown): string;
export function cellName(column: number, row: number): string;
export function xlsxNumber(value: unknown): number|null;
export function isSerialLabel(label: unknown): boolean;
export function numericColumn(label: unknown, values: readonly unknown[]): boolean;
export function columnWidth(label: unknown, values: readonly unknown[]): number;
export function xlsxFile(input: {title?: string; accent?: string; sheets: readonly XlsxSheet[]}): Promise<Uint8Array<ArrayBuffer>>;
export function reportTop(title: string, lines?: string[], company?: string): XlsxLine[];
export function statusTone(value: unknown): 'good'|'wait'|'bad'|'';
/** Packs bytes ('deflate' for a PDF stream); null when the browser cannot. */
export function deflate(data: Uint8Array, format?: 'deflate'|'deflate-raw'): Promise<Uint8Array|null>;
