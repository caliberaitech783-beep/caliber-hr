/* The older pages shown in a frame (public/attendance-module.html, employee-vtc-form.html, vtc-batch-module.html) have no
 * Excel writer of their own: they ask the workspace around them, so their files look like every other Excel of HR. */
export type FrameExcel={name:string;title:string;lines?:string[];columns:string[];rows:unknown[][]};
declare global {interface Window {hrExcel?: (file:FrameExcel)=>Promise<void>}}
export function offerExcelToFrames() {
  window.hrExcel=async ({name,title,lines,columns,rows})=>{
    const {gridBuffer,saveExcel}=await import('./excelFiles');
    // Arrays of a frame are of another window: copied before use.
    saveExcel(name,await gridBuffer(Array.from(columns,String),Array.from(rows,row=>Array.from(row)),{title,lines:lines?Array.from(lines,String):[]}));
  };
}
