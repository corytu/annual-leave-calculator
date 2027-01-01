import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { buildBackupJson, downloadBackup } from './backup.js'
import { downloadFile } from './download.js'
import { saveSettings, saveRecords } from './storage.js'

vi.mock('./download.js', () => ({ downloadFile: vi.fn() }))

const NOW = new Date(2025, 5, 15, 12)

beforeEach(() => {
  localStorage.clear()
  downloadFile.mockClear()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('buildBackupJson', () => {
  it('exports the stored settings and records with a versioned envelope', () => {
    const settings = { onboardDate: '2024-06-15', ruleType: 'labor' }
    const records = [{ id: 'r1', startDate: '2025-06-20', days: 2 }]
    saveSettings(settings)
    saveRecords(records)
    expect(JSON.parse(buildBackupJson(NOW))).toEqual({
      app: 'annual-leave-calculator',
      schemaVersion: 1,
      exportedAt: NOW.toISOString(),
      settings,
      records,
    })
  })

  it('keeps malformed but parseable data exactly as stored', () => {
    const records = [null, { id: 'r1', startDate: '2025-06-20', days: 2 }, { days: 'x' }]
    localStorage.setItem('leaveCalculator_records', JSON.stringify(records))
    expect(JSON.parse(buildBackupJson(NOW)).records).toEqual(records)
  })

  it('keeps unparseable text verbatim instead of dropping it', () => {
    localStorage.setItem('leaveCalculator_records', '[{"id":"r1","startDa')
    expect(JSON.parse(buildBackupJson(NOW)).records).toBe('[{"id":"r1","startDa')
  })

  it('uses null for data that was never stored', () => {
    expect(JSON.parse(buildBackupJson(NOW))).toMatchObject({ settings: null, records: null })
  })

  it('throws when storage cannot be read, so callers can report it', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError')
    })
    expect(() => buildBackupJson(NOW)).toThrow('SecurityError')
  })
})

describe('downloadBackup', () => {
  it('downloads the backup under a dated .json filename', () => {
    downloadBackup(NOW)
    expect(downloadFile).toHaveBeenCalledWith(
      'annual-leave-backup-2025-06-15.json', buildBackupJson(NOW), 'application/json'
    )
  })
})
