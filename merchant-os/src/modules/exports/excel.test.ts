import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { createWorkbook, safeExcelValue } from './excel';

describe('Excel exports', () => {
  it.each(['=1+1', '+SUM(A1:A2)', '-cmd', '@link'])('neutralizes formula-like text: %s', value => {
    expect(safeExcelValue(value)).toBe(`'${value}`);
  });

  it('keeps ordinary values and numeric negatives intact', () => {
    expect(safeExcelValue('WASLA')).toBe('WASLA');
    expect(safeExcelValue(-15)).toBe(-15);
  });

  it('creates an xlsx zip buffer', async () => {
    const buffer = await createWorkbook({ title: 'اختبار', merchantName: 'وصلة', columns: [{ header: 'الاسم', key: 'name' }], rows: [{ name: 'متجر' }] });
    expect(Buffer.from(buffer).subarray(0, 2).toString()).toBe('PK');
  });

  it('reads exported Arabic and numeric values with the patched archive reader', async () => {
    const buffer = await createWorkbook({
      title: 'طلبات', merchantName: 'وصلة',
      columns: [{ header: 'العميل', key: 'name' }, { header: 'الإجمالي', key: 'total' }],
      rows: [{ name: 'متجر تجريبي', total: 79.5 }, { name: '=1+1', total: -15 }],
    });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);
    const sheet = workbook.getWorksheet('طلبات')!;
    expect(sheet.getCell('A2').value).toBe('متجر تجريبي');
    expect(sheet.getCell('B2').value).toBe(79.5);
    expect(sheet.getCell('A3').value).toBe("'=1+1");
    expect(sheet.getCell('B3').value).toBe(-15);
  });
});
