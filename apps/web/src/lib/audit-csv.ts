import {
  AUDIT_MAX_OFFSET,
  listAuditLog,
  type AuditFilters,
  type AuditLogItem,
} from './admin-overview-api';
import { auditCategory, auditExactTime, CATEGORY_LABELS, entryTitle } from './audit-format';

const PAGE = 50; // the largest page of the API
export const CSV_MAX_ROWS = 1000;

const COLUMNS: [string, (entry: AuditLogItem) => string | null | undefined][] = [
  ['Time (IST)', (entry) => auditExactTime(entry.created_at)],
  ['Time (UTC)', (entry) => entry.created_at],
  ['Event ID', (entry) => entry.id],
  ['Event', entryTitle],
  ['Action', (entry) => entry.action],
  ['Category', (entry) => CATEGORY_LABELS[auditCategory(entry)]],
  ['Actor role', (entry) => entry.actor?.role ?? 'system'],
  ['Actor ID', (entry) => entry.actor?.id],
  ['Target type', (entry) => entry.target_type],
  ['Target ID', (entry) => entry.target_id],
];

/**
 * One quoted cell. A spreadsheet runs a cell that starts with `= + - @`, also after white space,
 * as a formula. A leading apostrophe makes it plain text.
 */
export function csvCell(value: string | null | undefined): string {
  const text = value ?? '';
  // `trimStart` also removes a tab, a line break and a byte order mark before the sign.
  const formula = /^[=+\-@\uff1d\uff0b\uff0d\uff20]/.test(text.trimStart());
  const safe = formula || /^[\t\r\n]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

/**
 * IDs, roles and codes only. A file leaves the console, so names, email addresses, phone numbers,
 * free-text reasons and snapshots stay out of it.
 */
export function auditCsv(entries: AuditLogItem[]): string {
  const rows = [
    COLUMNS.map(([name]) => name),
    ...entries.map((entry) => COLUMNS.map(([, read]) => read(entry))),
  ];
  return `\ufeff${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/** The newest entries that match, at most `CSV_MAX_ROWS`. */
export async function collectAuditEntries(filters: AuditFilters, signal?: AbortSignal) {
  // An entry written meanwhile moves the pages by one, so an entry can arrive twice. The next page
  // then fills the gap, and only a full file can leave matching entries out.
  const entries = new Map<string, AuditLogItem>();
  let total = 0;
  for (let offset = 0; entries.size < CSV_MAX_ROWS && offset <= AUDIT_MAX_OFFSET; offset += PAGE) {
    const page = await listAuditLog(filters, offset, signal, PAGE);
    total = page.total;
    for (const entry of page.items) entries.set(entry.id, entry);
    if (page.items.length < PAGE) break;
  }
  const rows = [...entries.values()].slice(0, CSV_MAX_ROWS);
  return { entries: rows, truncated: rows.length === CSV_MAX_ROWS && total > CSV_MAX_ROWS };
}

export function downloadCsv(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // Safari still reads the address after the click.
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
