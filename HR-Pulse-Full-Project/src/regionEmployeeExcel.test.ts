// @vitest-environment node
import { Workbook } from 'exceljs';
import { expect, it } from 'vitest';
import { regionEmployeeExcel } from './regionEmployeeExcel';

it('writes a styled Excel report and preserves identifier and contact text', async () => {
  const columns = [
    { header: 'Employee ID', width: 18 },
    { header: 'Name', width: 27 },
    { header: 'Contact', width: 19 },
  ];
  const blob = await regionEmployeeExcel(columns, [
    ['000012', 'Sample Employee', '0012345678'],
    ['000013', '=1+1', ''],
  ]);
  expect(blob.type).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');

  const workbook = new Workbook();
  await workbook.xlsx.load(await blob.arrayBuffer());
  const sheet = workbook.getWorksheet('Employee Master Report')!;
  expect(sheet.getRow(1).values).toEqual([undefined, 'Serial No', 'EMPLOYEE ID', 'NAME', 'CONTACT']);
  expect(sheet.getCell('A2').value).toBe(1);
  expect(sheet.getCell('A3').value).toBe(2);
  expect(sheet.getCell('B2').value).toBe('000012');
  expect(sheet.getCell('D2').value).toBe('0012345678');
  expect(sheet.getCell('C3').value).toBe('=1+1');
  expect(sheet.getCell('D3').text).toBe('');
  expect(sheet.getCell('A1').font.bold).toBe(true);
  expect(sheet.getCell('A1').font.color).toMatchObject({ argb: 'FFFFFFFF' });
  expect(sheet.getCell('A1').fill).toMatchObject({ fgColor: { argb: 'FF522E90' } });
  expect(sheet.getCell('B3').fill).toMatchObject({ fgColor: { argb: 'FFF6F5F9' } });
  expect(sheet.getCell('B2').border).toMatchObject({ left: { style: 'thin' }, bottom: { style: 'thin' } });
  expect(sheet.getColumn(3).width).toBeGreaterThan(27); // stretched to the page width
  expect(sheet.getCell('A1').font.size).toBe(15);
  expect(sheet.views[0]).toMatchObject({ state: 'frozen', xSplit: 1, ySplit: 1 });
  // Filter buttons on the headings, A3 landscape with every column on one page width.
  expect(sheet.autoFilter).toBe('A1:D3');
  expect(sheet.pageSetup).toMatchObject({paperSize:8,orientation:'landscape',fitToWidth:1,fitToHeight:0});
});

it('creates the separate Bank Details Excel form with its own table',async()=>{
  const blob=await regionEmployeeExcel([{header:'Employee ID',width:18},{header:'Name',width:28},{header:'Account No',width:22}],[['CMLL123','Test Employee','00123']],'Bank Details');
  const workbook=new Workbook();await workbook.xlsx.load(await blob.arrayBuffer());
  const sheet=workbook.getWorksheet('Bank Details')!;
  expect(sheet.getRow(1).values).toEqual([undefined,'Serial No','EMPLOYEE ID','NAME','ACCOUNT NO']);
  expect(sheet.getCell('D2').value).toBe('00123');
  expect(sheet.autoFilter).toBe('A1:D2');
});
