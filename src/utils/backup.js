/**
 * backup.js
 *
 * Machine-readable JSON backup of the stored settings and records, and the
 * checks for restoring one.
 */

import { readRawAppData, sanitizeSettings, sanitizeRecords } from './storage.js'
import { toISODateString, validateRecordsChain } from './leaveCalculations.js'
import { validateSettingsInput } from './settingsValidation.js'
import { isBlocking } from './warnings.js'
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

/**
 * Read a backup file's text. Throws an Error with a user-facing message when
 * it can't be restored at all.
 *
 * Data that merely breaks today's form rules only produces `warnings`: it may
 * be a faithful backup of older data, which would otherwise be unrestorable.
 *
 * @returns {{ settings: object, records: Array, warnings: string[] }}
 */
export function parseBackupJson(text, today = new Date()) {
  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('這個檔案不是有效的備份檔')
  }
  if (data?.app !== BACKUP_APP_ID) throw new Error('這個檔案不是有效的備份檔')
  if (data.schemaVersion !== BACKUP_SCHEMA_VERSION) throw new Error('不支援這個備份檔的版本')

  const settings = sanitizeSettings(data.settings)
  if (!settings?.onboardDate) throw new Error('備份檔中沒有可用的到職日與特休規則設定')
  // null means no record had ever been saved; anything else must be a list.
  const result = sanitizeRecords(data.records === null ? [] : data.records)
  if (!result) throw new Error('備份檔中的休假記錄無法讀取')
  const { records, skipped } = result

  const warnings = []
  if (skipped > 0) warnings.push(`另有 ${skipped} 筆記錄無法讀取，將會略過`)
  const settingsInvalid = validateSettingsInput({
    ...settings,
    growthPerYear: settings.customGrowth.perYear,
    growthCap: settings.customGrowth.cap,
  }).some(w => isBlocking(w.tier))
  if (settingsInvalid) {
    warnings.push('特休規則含有不符合目前輸入限制的內容，計算結果可能不正確')
  } else if (!validateRecordsChain(settings, records, today).valid) {
    warnings.push('休假天數超過可用額度')
  }
  return { settings, records, warnings }
}
