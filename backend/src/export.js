import ExcelJS from 'exceljs';

function csvEscape(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

const COLUMNS = [
  { key: 'order_id', header: 'Order ID', width: 10 },
  { key: 'table_label', header: 'Table', width: 10 },
  { key: 'session_id', header: 'Session ID', width: 12 },
  { key: 'station_group', header: 'Station', width: 14 },
  { key: 'chef_name', header: 'Assigned Chef', width: 18 },
  { key: 'status', header: 'Status', width: 12 },
  { key: 'items_summary', header: 'Items', width: 38 },
  { key: 'order_total', header: 'Order Total (INR)', width: 16 },
  { key: 'time_quote', header: 'Quote (min)', width: 12 },
  { key: 'actual_minutes', header: 'Actual (min)', width: 12 },
  { key: 'payment_mode', header: 'Payment Mode', width: 14 },
  { key: 'payment_status', header: 'Payment Status', width: 14 },
  { key: 'created_at', header: 'Created At', width: 22 },
  { key: 'started_at', header: 'Started At', width: 22 },
  { key: 'ready_at', header: 'Ready At', width: 22 },
  { key: 'reject_reason', header: 'Reject Reason', width: 24 },
];

export function buildOrdersCsv(rows) {
  const headerLine = COLUMNS.map((c) => csvEscape(c.header)).join(',');
  const lines = rows.map((row) => COLUMNS.map((c) => csvEscape(row[c.key])).join(','));
  return [headerLine, ...lines].join('\r\n');
}

export async function buildOrdersXlsxBuffer(rows) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Hotel Table Manager';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Orders');
  sheet.columns = COLUMNS.map((c) => ({ header: c.header, key: c.key, width: c.width }));
  sheet.getRow(1).font = { bold: true };
  for (const row of rows) {
    sheet.addRow(row);
  }
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: COLUMNS.length },
  };

  return workbook.xlsx.writeBuffer();
}
