/**
 * backup.js
 *
 * Machine-readable JSON backup of the stored settings and records.
 */

import { readRawAppData } from './storage.js'
import { toISODateString } from './leaveCalculations.js'
import { downloadFile } from './download.js'

export const BACKUP_APP_ID = 'annual-leave-calculator'
export const BACKUP_SCHEMA_VERSION = 1

// Keep unparseable text verbatim: the user may still be able to repair it.
function parseOrKeepRaw(raw) {
  if (raw === null) return null
  try {
    return JSON.parse(raw)
  } catch {
    return raw
  }
}

/**
 * Deliberately reads storage directly instead of going through loadSettings/
 * loadRecords or any calculation, so it still works on the corrupt data that
 * made the app crash. Throws if storage itself can't be read.
 */
export function buildBackupJson(now = new Date()) {
  const raw = readRawAppData()
  return JSON.stringify({
    app: BACKUP_APP_ID,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    settings: parseOrKeepRaw(raw.settings),
    records: parseOrKeepRaw(raw.records),
  }, null, 2)
}

/** Downloads the stored data as a JSON backup. Throws if storage can't be read. */
export function downloadBackup(now = new Date()) {
  downloadFile(
    `annual-leave-backup-${toISODateString(now)}.json`,
    buildBackupJson(now),
    'application/json'
  )
}
