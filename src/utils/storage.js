/**
 * storage.js
 *
 * Typed localStorage helpers for the leave calculator.
 * All data lives under prefixed keys to avoid collisions.
 */

import { v4 as uuidv4 } from 'uuid';
import { parseLocalDate, toISODateString } from './leaveCalculations.js';

const KEYS = {
  settings: 'leaveCalculator_settings',
  records:  'leaveCalculator_records',
};

// ─── Default values ───────────────────────────────────────────────────────────

export const DEFAULT_SETTINGS = {
  /** ISO date string, e.g. '2023-07-01' */
  onboardDate: '',
  /** 'labor' | 'custom' */
  ruleType: 'labor',
  /**
   * Custom rules – only used when ruleType === 'custom'.
   * Each entry: { id, months, days }
   * months: tenure threshold in months (integer)
   * days:   entitled leave days (can be decimal)
   */
  customRules: [],
  /** Whether unused leave from the previous period carries over */
  allowCarryover: false,
  /**
   * Growth applied per year past the last custom threshold – only used when
   * ruleType === 'custom'. { perYear: 0, cap: 0 } means "no further growth".
   */
  customGrowth: { perYear: 0, cap: 0 },
};

// ─── Structure checks ─────────────────────────────────────────────────────────

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Whether `value` is a 'YYYY-MM-DD' string naming a date that exists. */
function isISODate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    toISODateString(parseLocalDate(value)) === value;
}

// ─── Settings ─────────────────────────────────────────────────────────────────

/**
 * Check the structure of stored (or imported) settings and fill in defaults.
 * Returns null when they can't be used at all.
 *
 * Structure only, on purpose: settings saved before today's form limits
 * existed (#21, #45) are still loaded, and the calculations cope with them.
 */
export function sanitizeSettings(value) {
  if (!isPlainObject(value)) return null;
  const onboardDate = value.onboardDate || '';
  const ruleType = value.ruleType ?? DEFAULT_SETTINGS.ruleType;
  const customRules = value.customRules ?? [];
  if (onboardDate !== '' && !isISODate(onboardDate)) return null;
  if (ruleType !== 'labor' && ruleType !== 'custom') return null;
  if (!Array.isArray(customRules) || !customRules.every(isPlainObject)) return null;
  return {
    ...DEFAULT_SETTINGS,
    ...value,
    onboardDate,
    ruleType,
    customRules,
    allowCarryover: Boolean(value.allowCarryover),
    // A shallow spread would let a partial (or absent) stored customGrowth
    // wholesale-overwrite the default, dropping whichever key it omits.
    customGrowth: {
      ...DEFAULT_SETTINGS.customGrowth,
      ...(isPlainObject(value.customGrowth) ? value.customGrowth : {}),
    },
  };
}

export function saveSettings(settings) {
  localStorage.setItem(KEYS.settings, JSON.stringify(settings));
}

// ─── Leave records ────────────────────────────────────────────────────────────

/**
 * A leave record:
 * {
 *   id:        string  (uuid)
 *   startDate: string  (YYYY-MM-DD)
 *   days:      number  (multiple of 0.25)
 * }
 */
/**
 * Keep the structurally valid records and count the rest. Missing or
 * duplicate ids are replaced, since editing and deleting go by id.
 * Returns null when `value` isn't a list at all.
 */
export function sanitizeRecords(value) {
  if (!Array.isArray(value)) return null;
  const seenIds = new Set();
  const records = [];
  for (const r of value) {
    if (!isPlainObject(r) || !isISODate(r.startDate) || !Number.isFinite(r.days) || r.days <= 0) continue;
    const id = typeof r.id === 'string' && r.id !== '' && !seenIds.has(r.id) ? r.id : uuidv4();
    seenIds.add(id);
    records.push({ ...r, id });
  }
  return { records, skipped: value.length - records.length };
}

export function saveRecords(records) {
  localStorage.setItem(KEYS.records, JSON.stringify(records));
}

// ─── Raw access ───────────────────────────────────────────────────────────────

/** Stored text exactly as-is (null when absent). Throws if storage is blocked. */
export function readRawAppData() {
  return {
    settings: localStorage.getItem(KEYS.settings),
    records:  localStorage.getItem(KEYS.records),
  };
}

// ─── Loading and saving everything ────────────────────────────────────────────

function parseJson(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined; // not valid JSON, so neither sanitizer accepts it
  }
}

/**
 * Load settings and records, leaving out whatever can't be used.
 *
 * `issues` is null when nothing was left out. Otherwise the caller must ask
 * the user before saving anything: the unusable data is still in storage at
 * this point, and the next save would silently overwrite it.
 *
 * @returns {{
 *   settings: object,
 *   records: Array,
 *   issues: null | { settingsUnreadable: boolean, recordsUnreadable: boolean, skippedRecords: number },
 * }}
 */
export function loadAppData() {
  let raw;
  try {
    raw = readRawAppData();
  } catch {
    raw = { settings: null, records: null }; // storage blocked: start empty
  }
  const settings = raw.settings === null ? { ...DEFAULT_SETTINGS } : sanitizeSettings(parseJson(raw.settings));
  const records = raw.records === null ? { records: [], skipped: 0 } : sanitizeRecords(parseJson(raw.records));
  const hasIssues = settings === null || records === null || records.skipped > 0;
  return {
    settings: settings ?? { ...DEFAULT_SETTINGS },
    records: records?.records ?? [],
    issues: hasIssues
      ? {
          settingsUnreadable: settings === null,
          recordsUnreadable: records === null,
          skippedRecords: records?.skipped ?? 0,
        }
      : null,
  };
}

/**
 * Replace both settings and records. If a write fails, the previous
 * data is kept and the error rethrown, so the two never end up from different sources.
 */
export function saveAppData(settings, records) {
  const previousSettings = readRawAppData().settings;
  saveSettings(settings);
  try {
    saveRecords(records);
  } catch (error) {
    // A failed setItem leaves the old records in place, so only the settings
    // need to go back (and they fit before, next to those same records).
    if (previousSettings === null) localStorage.removeItem(KEYS.settings);
    else localStorage.setItem(KEYS.settings, previousSettings);
    throw error;
  }
}

// ─── Reset ────────────────────────────────────────────────────────────────────

/** Removes both settings and records from localStorage entirely (resignation reset). */
export function clearAll() {
  localStorage.removeItem(KEYS.settings);
  localStorage.removeItem(KEYS.records);
}

/**
 * Which app-data slices a cross-tab `storage` event for `key` may have
 * changed. `key === null` means another tab called localStorage.clear().
 * Holiday-cache keys are deliberately not app data here (see App.jsx).
 */
export function affectedAppData(key) {
  return {
    settings: key === null || key === KEYS.settings,
    records:  key === null || key === KEYS.records,
  };
}

/**
 * Whether the user has ever saved settings or records. Only true once
 * `saveSettings`/`saveRecords` has actually run (e.g. via the Settings page
 * save button) -- mounting the app never writes DEFAULT_SETTINGS back to
 * storage, so a first-time visitor who hasn't saved anything yet is `false`.
 */
export function hasAnyAppData() {
  try {
    return localStorage.getItem(KEYS.settings) !== null || localStorage.getItem(KEYS.records) !== null;
  } catch {
    return false;
  }
}
