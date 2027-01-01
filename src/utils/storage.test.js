import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  loadAppData,
  saveAppData,
  sanitizeSettings,
  sanitizeRecords,
  saveSettings,
  saveRecords,
  clearAll,
  hasAnyAppData,
  affectedAppData,
  DEFAULT_SETTINGS,
} from './storage.js'

const loadSettings = () => loadAppData().settings
const loadRecords = () => loadAppData().records

// jsdom provides a working localStorage; just make sure each test starts clean.
beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('loadSettings', () => {
  it('returns DEFAULT_SETTINGS when nothing is stored', () => {
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS)
  })

  it('merges stored data with defaults when some fields are missing', () => {
    localStorage.setItem('leaveCalculator_settings', JSON.stringify({ onboardDate: '2024-01-01' }))
    const result = loadSettings()
    expect(result.onboardDate).toBe('2024-01-01')
    expect(result.ruleType).toBe(DEFAULT_SETTINGS.ruleType)
    expect(result.allowCarryover).toBe(DEFAULT_SETTINGS.allowCarryover)
  })

  it('falls back to defaults when stored JSON is corrupted', () => {
    localStorage.setItem('leaveCalculator_settings', '{not valid json')
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS)
  })

  it('backfills a missing customGrowth field from settings saved before this feature existed', () => {
    localStorage.setItem('leaveCalculator_settings', JSON.stringify({ onboardDate: '2024-01-01' }))
    expect(loadSettings().customGrowth).toEqual({ perYear: 0, cap: 0 })
  })

  it('deep-merges a partial customGrowth object instead of overwriting it wholesale', () => {
    localStorage.setItem('leaveCalculator_settings', JSON.stringify({ customGrowth: { perYear: 1 } }))
    expect(loadSettings().customGrowth).toEqual({ perYear: 1, cap: 0 })
  })
})

describe('saveSettings -> loadSettings round trip', () => {
  it('persists and reloads settings correctly', () => {
    const settings = {
      onboardDate: '2022-03-10',
      ruleType: 'custom',
      customRules: [{ id: 'a', months: 6, days: 3 }],
      allowCarryover: true,
      customGrowth: { perYear: 0, cap: 0 },
    }
    saveSettings(settings)
    expect(loadSettings()).toEqual(settings)
  })

  it('persists and reloads a fully-specified customGrowth', () => {
    const settings = {
      onboardDate: '2022-03-10',
      ruleType: 'custom',
      customRules: [{ id: 'a', months: 6, days: 3 }],
      allowCarryover: true,
      customGrowth: { perYear: 2, cap: 25 },
    }
    saveSettings(settings)
    expect(loadSettings()).toEqual(settings)
  })
})

describe('loadRecords', () => {
  it('returns an empty array when nothing is stored', () => {
    expect(loadRecords()).toEqual([])
  })

  it('falls back to an empty array when stored JSON is corrupted', () => {
    localStorage.setItem('leaveCalculator_records', 'not json at all')
    expect(loadRecords()).toEqual([])
  })
})

describe('saveRecords -> loadRecords round trip', () => {
  it('persists and reloads records correctly', () => {
    const records = [
      { id: '1', startDate: '2024-01-08', days: 1 },
      { id: '2', startDate: '2024-02-01', days: 0.25 },
    ]
    saveRecords(records)
    expect(loadRecords()).toEqual(records)
  })
})

describe('hasAnyAppData', () => {
  it('returns false when nothing is stored', () => {
    expect(hasAnyAppData()).toBe(false)
  })

  it('returns true when settings alone are stored', () => {
    saveSettings(DEFAULT_SETTINGS)
    expect(hasAnyAppData()).toBe(true)
  })

  it('returns true when records alone are stored', () => {
    saveRecords([])
    expect(hasAnyAppData()).toBe(true)
  })

  it('returns true when both settings and records are stored', () => {
    saveSettings(DEFAULT_SETTINGS)
    saveRecords([{ id: '1', startDate: '2024-01-08', days: 1 }])
    expect(hasAnyAppData()).toBe(true)
  })

  it('returns false again after clearAll', () => {
    saveSettings(DEFAULT_SETTINGS)
    saveRecords([])
    clearAll()
    expect(hasAnyAppData()).toBe(false)
  })

  it('returns false when localStorage access itself throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError')
    })
    expect(hasAnyAppData()).toBe(false)
  })
})

describe('clearAll', () => {
  it('removes both keys so loadSettings/loadRecords fall back to defaults', () => {
    saveSettings({
      onboardDate: '2022-03-10',
      ruleType: 'custom',
      customRules: [{ id: 'a', months: 6, days: 3 }],
      allowCarryover: true,
    })
    saveRecords([{ id: '1', startDate: '2024-01-08', days: 1 }])

    clearAll()

    expect(localStorage.getItem('leaveCalculator_settings')).toBeNull()
    expect(localStorage.getItem('leaveCalculator_records')).toBeNull()
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS)
    expect(loadRecords()).toEqual([])
  })
})

describe('affectedAppData', () => {
  it('flags only settings for the settings key', () => {
    expect(affectedAppData('leaveCalculator_settings')).toEqual({ settings: true, records: false })
  })

  it('flags only records for the records key', () => {
    expect(affectedAppData('leaveCalculator_records')).toEqual({ settings: false, records: true })
  })

  it('flags both when another tab cleared the whole storage (key === null)', () => {
    expect(affectedAppData(null)).toEqual({ settings: true, records: true })
  })

  it('ignores holiday-cache keys so they never reset the other tab', () => {
    expect(affectedAppData('leaveCalculator_holidayCache_2025')).toEqual({ settings: false, records: false })
  })

  it('ignores the theme key so switching theme never resets the other tab', () => {
    expect(affectedAppData('leaveCalculator_theme')).toEqual({ settings: false, records: false })
  })

  it('ignores unrelated keys', () => {
    expect(affectedAppData('unrelated')).toEqual({ settings: false, records: false })
  })

  it('recognises every key that saveSettings/saveRecords actually write', () => {
    // Guards against renaming a storage key without updating the sync check.
    saveSettings(DEFAULT_SETTINGS)
    saveRecords([])
    const writtenKeys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
    expect(writtenKeys).toHaveLength(2)
    for (const key of writtenKeys) {
      const affected = affectedAppData(key)
      expect(affected.settings || affected.records).toBe(true)
    }
  })
})

describe('sanitizeSettings', () => {
  it.each([null, undefined, 'text', 3, [], { onboardDate: 20240101 }, { onboardDate: '2024-02-30' },
    { onboardDate: '2024/01/01' }, { ruleType: 'other' }, { customRules: {} }, { customRules: [null] },
  ])('rejects unusable settings: %j', (value) => {
    expect(sanitizeSettings(value)).toBeNull()
  })

  it('keeps legacy settings that today\'s form would reject (#21, #45)', () => {
    const rules = [{ id: 'a', months: 6, days: 1e23 }, { id: 'b', months: 12 }]
    const result = sanitizeSettings({ onboardDate: '2020-01-01', ruleType: 'custom', customRules: rules })
    expect(result.customRules).toEqual(rules)
    expect(sanitizeSettings({ ruleType: 'custom', customRules: [] })).not.toBeNull()
  })

  it('fills in null fields with defaults', () => {
    expect(sanitizeSettings({ onboardDate: null, customRules: null, customGrowth: null })).toEqual(DEFAULT_SETTINGS)
  })
})

describe('sanitizeRecords', () => {
  const valid = { id: 'r1', startDate: '2025-06-20', days: 2 }

  it.each([null, undefined, {}, 'text'])('returns null when not a list: %j', (value) => {
    expect(sanitizeRecords(value)).toBeNull()
  })

  it('keeps valid records and counts the unusable ones', () => {
    const bad = [
      null, 'x', [], {}, { id: 'a', days: 1 }, { id: 'b', startDate: '2025-02-30', days: 1 },
      { id: 'c', startDate: '2025-06-20', days: '2' }, { id: 'd', startDate: '2025-06-20', days: 0 },
      { id: 'e', startDate: '2025-06-20', days: null },
    ]
    expect(sanitizeRecords([...bad, valid])).toEqual({ records: [valid], skipped: bad.length })
  })

  it('keeps legacy day counts beyond what the form accepts today', () => {
    const records = [{ ...valid, days: 1e6 }, { ...valid, id: 'r2', days: 0.3 }]
    expect(sanitizeRecords(records)).toEqual({ records, skipped: 0 })
  })

  it('replaces missing and duplicate ids so each record can be edited on its own', () => {
    const { records, skipped } = sanitizeRecords([valid, valid, { startDate: '2025-06-21', days: 1 }])
    expect(skipped).toBe(0)
    expect(records[0].id).toBe('r1')
    expect(new Set(records.map(r => r.id)).size).toBe(3)
    expect(records.every(r => typeof r.id === 'string' && r.id)).toBe(true)
  })
})

describe('loadAppData', () => {
  it('reports no issues for empty or valid storage', () => {
    expect(loadAppData()).toEqual({ settings: DEFAULT_SETTINGS, records: [], issues: null })
    saveRecords([{ id: 'r1', startDate: '2025-06-20', days: 2 }])
    expect(loadAppData().issues).toBeNull()
  })

  it('reports what was left out without touching storage', () => {
    const raw = JSON.stringify([null, { id: 'r1', startDate: '2025-06-20', days: 2 }])
    localStorage.setItem('leaveCalculator_settings', '{broken')
    localStorage.setItem('leaveCalculator_records', raw)
    const { records, issues } = loadAppData()
    expect(records).toHaveLength(1)
    expect(issues).toEqual({ settingsUnreadable: true, recordsUnreadable: false, skippedRecords: 1 })
    expect(localStorage.getItem('leaveCalculator_settings')).toBe('{broken')
    expect(localStorage.getItem('leaveCalculator_records')).toBe(raw)
  })

  it('reports records that are not a list', () => {
    localStorage.setItem('leaveCalculator_records', '{}')
    expect(loadAppData().issues).toEqual({ settingsUnreadable: false, recordsUnreadable: true, skippedRecords: 0 })
  })

  it('starts empty without issues when storage itself is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('SecurityError') })
    expect(loadAppData()).toEqual({ settings: DEFAULT_SETTINGS, records: [], issues: null })
  })
})

describe('saveAppData', () => {
  const settings = { ...DEFAULT_SETTINGS, onboardDate: '2024-01-01' }
  const records = [{ id: 'r1', startDate: '2025-06-20', days: 2 }]

  function failWritesOnce(key) {
    const original = Storage.prototype.setItem
    let failed = false
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (k, v) {
      if (k === key && !failed) {
        failed = true
        throw new Error('QuotaExceededError')
      }
      original.call(this, k, v)
    })
  }

  it('saves both', () => {
    saveAppData(settings, records)
    expect(loadAppData()).toEqual({ settings, records, issues: null })
  })

  it('restores the previous data when the second write fails', () => {
    saveAppData(settings, records)
    failWritesOnce('leaveCalculator_records')
    expect(() => saveAppData({ ...settings, onboardDate: '2020-01-01' }, [])).toThrow('QuotaExceededError')
    expect(loadAppData()).toEqual({ settings, records, issues: null })
  })

  it('leaves storage empty when a write fails and there was no previous data', () => {
    failWritesOnce('leaveCalculator_records')
    expect(() => saveAppData(settings, records)).toThrow('QuotaExceededError')
    expect(hasAnyAppData()).toBe(false)
  })
})
