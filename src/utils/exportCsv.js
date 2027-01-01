/**
 * exportCsv.js
 *
 * Builds a plain-text CSV backup of a user's settings/records/settlement for
 * download before a resignation reset. A report for people to
 * read, not to be re-imported -- backup.js has the restorable JSON backup.
 */

import { downloadFile } from './download.js'

export function buildBackupCsv(settings, records, summary) {
  // Rule rows and the growth settings below export the raw stored values.
  // settlementDays is the one derived value here -- it comes from
  // calculateSummary's result, which clamps entitledDays to
  // MAX_ANNUAL_LEAVE_DAYS. Settings saved before #45 may therefore show e.g.
  // a raw 1e23-day rule next to a settlement figure capped at 365. That is
  // intentional: a backup should reflect the raw data, while the settlement
  // amount reflects what the app would actually pay out.
  const settlementDays = summary.hasLeave
    ? summary.periods[summary.periods.length - 1].remaining
    : 0;

  const lines = [];
  lines.push(`到職日,${settings.onboardDate}`);
  lines.push(`特休規則,${settings.ruleType === 'custom' ? '公司自訂' : '勞基法'}`);
  lines.push(`允許遞延,${settings.allowCarryover ? '是' : '否'}`);
  if (settings.ruleType === 'custom') {
    for (const rule of settings.customRules) {
      lines.push(`${rule.months},${rule.days}`);
    }
    const { perYear, cap } = settings.customGrowth ?? { perYear: 0, cap: 0 };
    lines.push(`之後每年加,${perYear}`);
    if (perYear > 0) {
      lines.push(`天數上限,${cap}`);
    }
  }
  lines.push('');
  lines.push('請假記錄');
  lines.push('開始日期,天數');
  const sortedRecords = records.toSorted((a, b) => a.startDate.localeCompare(b.startDate));
  for (const r of sortedRecords) {
    lines.push(`${r.startDate},${r.days}`);
  }
  lines.push('');
  lines.push('離職結清');
  lines.push(`應結清工資天數,${settlementDays}`);

  return lines.join('\n');
}

/** Triggers a browser download of `csvContent` as `filename`. */
export function downloadCsv(filename, csvContent) {
  // The BOM makes Excel read the file as UTF-8.
  downloadFile(filename, '\uFEFF' + csvContent, 'text/csv;charset=utf-8;');
}
