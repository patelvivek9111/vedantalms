// exceljs reads .xlsx files through unzipper (streaming reader) and JSZip (load). The unzipper version
// is pinned by an override for CVE-2026-59972, so check both read paths still work on a file we write.
const { PassThrough } = require('stream');
const ExcelJS = require('exceljs');

async function buildWorkbook() {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'MySl8te';
  const meta = wb.addWorksheet('Metadata');
  meta.addRow(['Course', 'Biology 101']);
  const ws = wb.addWorksheet('Gradebook', { views: [{ state: 'frozen', xSplit: 2, ySplit: 1 }] });
  ws.addRow(['Student', 'Email', 'Essay', 'Quiz', 'Overall %']);
  ws.addRow(['Ana Ruiz', 'ana@example.com', 9, 18, 90.5]);
  ws.addRow(['Ben Ode', 'ben@example.com', null, 12, 41.25]);
  ws.getCell('C2').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC6EFCE' } };
  return wb.xlsx.writeBuffer();
}

describe('spreadsheet round trip', () => {
  test('the streaming reader (unzipper) reads back every sheet and cell', async () => {
    const buffer = await buildWorkbook();
    const input = new PassThrough();
    input.end(Buffer.from(buffer));
    const reader = new ExcelJS.stream.xlsx.WorkbookReader(input, { worksheets: 'emit', sharedStrings: 'cache' });
    const sheets = {};
    for await (const sheet of reader) {
      const rows = [];
      for await (const row of sheet) rows.push(row.values.slice(1));
      sheets[sheet.name || `sheet${sheet.id}`] = rows;
    }
    const all = Object.values(sheets);
    expect(all).toHaveLength(2);
    const grid = all.find((rows) => rows[0][0] === 'Student');
    expect(grid[0]).toEqual(['Student', 'Email', 'Essay', 'Quiz', 'Overall %']);
    expect(grid[1]).toEqual(['Ana Ruiz', 'ana@example.com', 9, 18, 90.5]);
    expect(grid[2][0]).toBe('Ben Ode');
    expect(grid[2][4]).toBe(41.25);
  });

  test('the in-memory reader reads back sheets, values and fills', async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await buildWorkbook());
    expect(wb.worksheets.map((s) => s.name)).toEqual(['Metadata', 'Gradebook']);
    const ws = wb.getWorksheet('Gradebook');
    expect(ws.getCell('A2').value).toBe('Ana Ruiz');
    expect(ws.getCell('E3').value).toBe(41.25);
    expect(ws.getCell('C2').fill.fgColor.argb).toBe('FFC6EFCE');
  });

  test('unzipper is the patched release', () => {
    expect(require('unzipper/package.json').version).toBe('0.12.5');
  });
});
