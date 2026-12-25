export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text = String(value).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  // Chống CSV Formula Injection khi mở bằng Excel
  if (/^[=+\-@]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/**
 * Tạo nội dung CSV có UTF-8 BOM (\uFEFF) và xuống dòng CRLF
 * để Microsoft Excel hiển thị chuẩn tiếng Việt có dấu.
 */
export function buildCsvWithBom(
  headers: string[],
  rows: Array<Array<unknown>>,
): string {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
