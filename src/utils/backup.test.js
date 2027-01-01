import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { buildBackupJson, downloadBackup, parseBackupJson } from './backup.js'
import { downloadFile } from './download.js'
import { loadAppData, saveSettings, saveRecords } from './storage.js'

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

describe('parseBackupJson', () => {
  const SETTINGS = { onboardDate: '2024-06-15', ruleType: 'labor' }
  const RECORD = { id: 'r1', startDate: '2025-06-20', days: 2 }
  const backup = (overrides = {}) => JSON.stringify({
    app: 'annual-leave-calculator', schemaVersion: 1, exportedAt: NOW.toISOString(),
    settings: SETTINGS, records: [RECORD], ...overrides,
  })

  it('round-trips an exported backup', () => {
    saveSettings({
      onboardDate: '2022-03-10', ruleType: 'custom', allowCarryover: true,
      customRules: [{ id: 'a', months: 6, days: 3 }], customGrowth: { perYear: 1, cap: 30 },
    })
    saveRecords([{ id: 'r1', startDate: '2024-01-08', days: 1.25 }])
    const { settings, records } = loadAppData()
    expect(parseBackupJson(buildBackupJson(NOW), NOW)).toEqual({ settings, records, warnings: [] })
  })

  it('accepts a backup made before any record was saved', () => {
    expect(parseBackupJson(backup({ records: null }), NOW).records).toEqual([])
  })

  it.each([
    ['not JSON', 'hello', '不是有效的備份檔'],
    ['JSON null', 'null', '不是有效的備份檔'],
    ['some other JSON file', '{"name":"x"}', '不是有效的備份檔'],
    ['a newer version', backup({ schemaVersion: 2 }), '版本'],
    ['unreadable settings', backup({ settings: '{broken' }), '到職日'],
    ['no onboard date', backup({ settings: {} }), '到職日'],
    ['records that are not a list', backup({ records: {} }), '休假記錄無法讀取'],
    ['missing records', backup({ records: undefined }), '休假記錄無法讀取'],
  ])('rejects %s', (_, text, message) => {
    expect(() => parseBackupJson(text, NOW)).toThrow(message)
  })

  it('skips unreadable records with a warning', () => {
    const result = parseBackupJson(backup({ records: [null, RECORD] }), NOW)
    expect(result.records).toEqual([RECORD])
    expect(result.warnings).toEqual(['另有 1 筆記錄無法讀取，將會略過'])
  })

  it('warns about, but still accepts, legacy rules the form would reject', () => {
    const settings = { ...SETTINGS, ruleType: 'custom', customRules: [{ id: 'a', months: 6, days: 1e23 }] }
    const result = parseBackupJson(backup({ settings }), NOW)
    expect(result.settings.customRules).toEqual(settings.customRules)
    expect(result.warnings).toHaveLength(1)
    expect(result.warnings[0]).toContain('特休規則')
  })

  it('warns about records that exceed the entitlement', () => {
    const result = parseBackupJson(backup({ records: [{ ...RECORD, days: 50 }] }), NOW)
    expect(result.warnings).toEqual(['休假天數超過可用額度'])
  })
})
