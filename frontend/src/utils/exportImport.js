// Browser CSV & JSON export and CSV import utilities for CodeRoom

function escapeCsvCell(val) {
  if (val === null || val === undefined) return '';
  let str = String(val);
  // Names come from students; a leading = + - @ would run as a formula when opened in Excel.
  if (typeof val === 'string' && /^[=+\-@\t\r]/.test(str)) str = `'${str}`;
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportToCsv(filename, rows = [], columns = null) {
  if (!rows || rows.length === 0) {
    downloadBlob(filename.endsWith('.csv') ? filename : `${filename}.csv`, 'text/csv;charset=utf-8;', '');
    return;
  }

  const cols = columns
    ? columns.map((c) => (typeof c === 'string' ? { key: c, label: c } : { key: c.key, label: c.label || c.key }))
    : Object.keys(rows[0] || {}).map((k) => ({ key: k, label: k }));

  const headerLine = cols.map((c) => escapeCsvCell(c.label)).join(',');
  const dataLines = rows.map((row) => cols.map((c) => escapeCsvCell(row[c.key])).join(','));

  const csvContent = [headerLine, ...dataLines].join('\r\n');
  downloadBlob(filename.endsWith('.csv') ? filename : `${filename}.csv`, 'text/csv;charset=utf-8;', csvContent);
}

export function exportToJson(filename, data) {
  const jsonContent = JSON.stringify(data, null, 2);
  downloadBlob(filename.endsWith('.json') ? filename : `${filename}.json`, 'application/json;charset=utf-8;', jsonContent);
}

function downloadBlob(filename, mimeType, content) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// Parses RFC 4180 compliant CSV text into an array of objects based on header keys
export function parseCsvText(csvText) {
  if (!csvText || !csvText.trim()) return [];

  const text = csvText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rows = [];
  let currentRow = [];
  let currentVal = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const nextChar = text[i + 1];

    if (inQuotes) {
      if (char === '"') {
        if (nextChar === '"') {
          currentVal += '"';
          i++; // skip escaped quote
        } else {
          inQuotes = false;
        }
      } else {
        currentVal += char;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
      } else if (char === ',') {
        currentRow.push(currentVal.trim());
        currentVal = '';
      } else if (char === '\n') {
        currentRow.push(currentVal.trim());
        currentVal = '';
        if (currentRow.some((c) => c !== '')) {
          rows.push(currentRow);
        }
        currentRow = [];
      } else {
        currentVal += char;
      }
    }
  }

  if (currentVal || currentRow.length > 0) {
    currentRow.push(currentVal.trim());
    if (currentRow.some((c) => c !== '')) {
      rows.push(currentRow);
    }
  }

  if (rows.length < 2) return [];

  const headers = rows[0].map((h) => h.toLowerCase().replace(/[\s-]+/g, '_'));
  const results = [];

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c];
      obj[key] = row[c] !== undefined ? row[c] : '';
    }
    results.push(obj);
  }

  return results;
}

// Reads a CSV roster file and returns the same row-object shape as parseCsvText.
export async function parseCsvFile(file) {
  return parseCsvText(await file.text());
}

// Required columns every roster row needs before it is sent to the server. Returns a list of problems, if any.
export function validateRosterRows(rows, { requireSection = false, requireStudentNumber = true } = {}) {
  const problems = [];
  if (!rows.length) {
    problems.push('The file needs a header row and at least one student.');
    return problems;
  }
  const required = ['first_name', 'last_name', 'email'];
  if (requireStudentNumber) required.push('student_number');
  if (requireSection) required.push('section_id');
  const sample = rows[0];
  const missingColumns = required.filter((col) => !(col in sample));
  if (missingColumns.length) {
    problems.push(`Missing column(s): ${missingColumns.join(', ')}.`);
  }
  return problems;
}
