import { useState, useEffect, useMemo, useRef } from 'react'
import { v4 as uuidv4 } from 'uuid'
import { checkLaborLawCompliance, getLaborLawDays, calculateSummary, toISODateString, MAX_MILESTONE_MONTHS, MAX_ANNUAL_LEAVE_DAYS } from '../utils/leaveCalculations.js'
import { buildBackupCsv, downloadCsv } from '../utils/exportCsv.js'
import { downloadBackup, parseBackupJson } from '../utils/backup.js'
import { DEFAULT_SETTINGS, hasAnyAppData } from '../utils/storage.js'
import { validateSettingsInput, getCustomCapMin } from '../utils/settingsValidation.js'
import { isBlocking, isWarningVisible, dedupeBy } from '../utils/warnings.js'
import FieldWarnings from './FieldWarnings.jsx'

// Default custom rules pre-populated with labor law as a starting point
const DEFAULT_CUSTOM_RULES = [
  { id: uuidv4(), months: 6,   days: 3  },
  { id: uuidv4(), months: 12,  days: 7  },
  { id: uuidv4(), months: 24,  days: 10 },
  { id: uuidv4(), months: 36,  days: 14 },
  { id: uuidv4(), months: 60,  days: 15 },
  { id: uuidv4(), months: 120, days: 16 },
]

// Default growth prefilled for a new user setting up custom rules for the
// first time. Existing data (loaded via storage.js) instead backfills to
// {perYear: 0, cap: 0} ("no further growth") so it never silently changes
// an existing user's days -- see isLocked below.
const DEFAULT_CUSTOM_GROWTH = { perYear: 1, cap: 30 }

export default function Settings({
  settings, records, holidayCache, theme, onThemeChange, onSave, onCancel, onResign, onRestore,
  onClearHolidayCache, onClearAllData,
}) {
  const isLocked = Boolean(settings.onboardDate)

  const [onboardDate,    setOnboardDate]    = useState(settings.onboardDate    || '')
  const [ruleType,       setRuleType]       = useState(settings.ruleType       || 'labor')
  const [customRules,    setCustomRules]    = useState(
    settings.customRules?.length > 0
      ? settings.customRules.map(r => ({ ...r, id: r.id || uuidv4() }))
      : DEFAULT_CUSTOM_RULES
  )
  const [allowCarryover, setAllowCarryover] = useState(settings.allowCarryover ?? false)
  // isLocked distinguishes "existing data" (backfilled to {0, 0} by
  // storage.js, must not be silently overridden) from "new user filling this
  // in for the first time" (prefilled with a sensible default).
  const [growthPerYear,  setGrowthPerYear]  = useState(
    String(isLocked ? (settings.customGrowth?.perYear ?? 0) : DEFAULT_CUSTOM_GROWTH.perYear)
  )
  const [growthCap,      setGrowthCap]      = useState(
    String(isLocked ? (settings.customGrowth?.cap ?? 0) : DEFAULT_CUSTOM_GROWTH.cap)
  )

  // Compliance warnings derived from current custom rules
  const [warnings, setWarnings] = useState([])

  const [touched, setTouched] = useState({})

  // 'confirm' -> first "are you sure" dialog, 'settlement' -> shows the payout figure
  const [resignStep, setResignStep] = useState(null)

  // null -> no dialog, 'clearHoliday' / 'clearAll' -> matching confirm dialog
  const [dataActionStep, setDataActionStep] = useState(null)

  // A parsed backup file waiting for confirmation, or null
  const [pendingBackup, setPendingBackup] = useState(null)
  const [backupError, setBackupError] = useState(null)
  const backupFileRef = useRef(null)

  useEffect(() => {
    if (ruleType === 'custom') {
      setWarnings(checkLaborLawCompliance(
        customRules.map(r => ({ ...r, months: Number(r.months), days: Number(r.days) })),
        { perYear: Number(growthPerYear), cap: Number(growthCap) }
      ))
    } else {
      setWarnings([])
    }
  }, [ruleType, customRules, growthPerYear, growthCap])

  const fieldWarnings = useMemo(
    () => validateSettingsInput({ onboardDate, ruleType, customRules, growthPerYear, growthCap }),
    [onboardDate, ruleType, customRules, growthPerYear, growthCap]
  )

  const onboardDateWarnings = fieldWarnings.filter(w =>
    w.scope === 'field' && w.field === 'onboardDate' && isWarningVisible(w, touched))
  const rowMonthsWarnings = rule => fieldWarnings.filter(w =>
    w.scope === 'row' && w.rowId === rule.id && w.field === 'months' && isWarningVisible(w, touched))
  const rowDaysWarnings = rule => fieldWarnings.filter(w =>
    w.scope === 'row' && w.rowId === rule.id && w.field === 'days' && isWarningVisible(w, touched))
  const formWarnings = fieldWarnings.filter(w => w.scope === 'form' && isWarningVisible(w, touched))
  const dedupedFormWarnings = dedupeBy(formWarnings, w => w.dedupeKey ?? w.id)
  const growthPerYearWarnings = fieldWarnings.filter(w =>
    w.scope === 'field' && w.field === 'growthPerYear' && isWarningVisible(w, touched))
  const growthCapWarnings = fieldWarnings.filter(w =>
    w.scope === 'field' && w.field === 'growthCap' && isWarningVisible(w, touched))

  // ── Custom rules helpers ─────────────────────────────────────────────────

  function addCustomRule() {
    const sorted = customRules.toSorted((a, b) => a.months - b.months)
    const lastMonths = sorted.length > 0 ? Number(sorted[sorted.length - 1].months) || 0 : 0
    const newId = uuidv4()
    setCustomRules(prev => [
      ...prev,
      { id: newId, months: lastMonths + 12, days: 15 },
    ])
    // Structurally-added row is treated like backfilling an existing record
    // (maintainer decision c, see the implementation plan §2/§11): its
    // values are auto-marked touched so an out-of-range months (e.g. past
    // MAX_MILESTONE_MONTHS) is immediately visible, unlike a blank field the
    // user hasn't gotten to yet.
    setTouched(t => ({ ...t, [`${newId}:months`]: true, [`${newId}:days`]: true }))
  }

  function updateCustomRule(id, field, value) {
    setCustomRules(prev =>
      prev.map(r => r.id === id ? { ...r, [field]: value } : r)
    )
  }

  function removeCustomRule(id) {
    setCustomRules(prev => prev.filter(r => r.id !== id))
  }

  // ── Save ─────────────────────────────────────────────────────────────────

  function handleSave() {
    if (fieldWarnings.some(w => isBlocking(w.tier))) return // 純防禦，不依賴它當安全網

    const normalizedRules = customRules.map(r => ({
      ...r,
      months: Number(r.months),
      days: Number(r.days),
    }))
    const growthPerYearNum = Number(growthPerYear)
    const growthCapNum = Number(growthCap)

    onSave({
      onboardDate,
      ruleType,
      customRules: ruleType === 'custom'
        ? normalizedRules.toSorted((a, b) => a.months - b.months)
        : DEFAULT_SETTINGS.customRules,
      allowCarryover,
      customGrowth: ruleType === 'custom'
        ? { perYear: growthPerYearNum, cap: growthPerYearNum > 0 ? growthCapNum : 0 }
        : DEFAULT_SETTINGS.customGrowth,
    })
  }

  // ── Resignation reset ────────────────────────────────────────────────────

  const resignSummary = calculateSummary(settings, records, new Date())
  const settlementDays = resignSummary.hasLeave
    ? resignSummary.periods[resignSummary.periods.length - 1].remaining
    : 0

  function handleExportCsv() {
    downloadCsv(
      `annual-leave-backup-${toISODateString(new Date())}.csv`,
      buildBackupCsv(settings, records, resignSummary)
    )
  }

  function handleConfirmResign() {
    onResign()
    setResignStep(null)
  }

  // ── Holiday cache / local data management ───────────────────────────────

  // Deliberately not "only localStorage-persisted (available/unavailable)
  // entries count" -- the concept plan promises the clear button works while
  // a year is still `pending`, and only available/unavailable ever get
  // persisted (§2.4), so that stricter definition would leave the button
  // disabled exactly when a user would want to use it. Any entry at all
  // (regardless of status) counts as "there's something to clear". Computed
  // inline on every render, so it re-evaluates immediately after a clear.
  const hasHolidayCache = Object.keys(holidayCache).length > 0
  const canClearHolidayCacheOnly = hasHolidayCache
  const hasAppData = hasAnyAppData()
  const canClearAllData = hasAppData || hasHolidayCache || theme !== 'system'

  function handleExportBackup() {
    setBackupError(null)
    try {
      downloadBackup()
    } catch {
      setBackupError('無法讀取本機資料，請檢查瀏覽器的儲存權限')
    }
  }

  async function handleBackupFile(e) {
    const file = e.target.files[0]
    e.target.value = '' // so picking the same file again still fires onChange
    if (!file) return
    setBackupError(null)
    let text
    try {
      text = await file.text()
    } catch {
      setBackupError('無法讀取這個檔案')
      return
    }
    try {
      setPendingBackup(parseBackupJson(text))
    } catch (error) {
      setBackupError(error.message)
    }
  }

  function handleConfirmRestore() {
    setPendingBackup(null)
    onRestore(pendingBackup)
  }

  function handleClearHolidayCache() {
    onClearHolidayCache()
    setDataActionStep(null)
  }

  function handleClearAllData() {
    onClearAllData()
    setDataActionStep(null)
  }

  const sortedRules = customRules.toSorted((a, b) => a.months - b.months)

  // Mirrors normalizeCustomThresholds' filter (that helper stays private to
  // leaveCalculations.js) so the growth row's threshold always matches the
  // one getMilestones()/getDaysForMilestone() actually use -- not just
  // "whatever the last row happens to contain", which could be a mid-edit
  // value (e.g. months cleared to 0) or one beyond the sanity ceiling.
  const validThresholds = customRules
    .map(r => Number(r.months))
    .filter(m => Number.isInteger(m) && m >= 1 && m <= MAX_MILESTONE_MONTHS)
  const lastValidThreshold = validThresholds.length > 0 ? Math.max(...validThresholds) : null

  const capMin = getCustomCapMin(customRules)

  return (
    <div className="max-w-3xl space-y-8">
      <div>
        <h1 className="font-display font-black text-strong text-3xl">設定</h1>
        <p className="text-sm text-secondary mt-1.5">設定到職日與特休規則</p>
      </div>

      {/* ── 到職日 ──────────────────────────────────────────────────────── */}
      <Section title="到職日">
        <div>
          <label className="block text-sm font-medium text-body mb-1">
            到職日期
          </label>
          <input
            type="date"
            value={onboardDate}
            disabled={isLocked}
            onChange={e => setOnboardDate(e.target.value)}
            onBlur={() => setTouched(t => ({ ...t, onboardDate: true }))}
            className="block w-full sm:w-48 rounded-md border border-input px-3 py-2 text-sm
                       focus:outline-invisible focus:ring-2 focus:ring-focus focus:border-focus
                       disabled:bg-surface-muted disabled:text-secondary"
          />
          <p className="text-xs text-muted mt-1">
            特休年資的計算起點
          </p>
          <FieldWarnings warnings={onboardDateWarnings} />
        </div>
      </Section>

      {/* ── 特休規則 ─────────────────────────────────────────────────────── */}
      <Section title="特休規則">
        <div className="space-y-4">
          {/* Rule type selector */}
          <div className="flex flex-col sm:flex-row gap-3">
            <RuleTypeCard
              selected={ruleType === 'labor'}
              disabled={isLocked}
              onClick={() => setRuleType('labor')}
              title="按勞基法第38條"
              description="依法定最低標準自動套用，含6個月、1年、2年等各階段。"
            />
            <RuleTypeCard
              selected={ruleType === 'custom'}
              disabled={isLocked}
              onClick={() => setRuleType('custom')}
              title="公司另有規定"
              description="自訂各年資門檻的特休天數。"
            />
          </div>

          {/* Labor law preview */}
          {ruleType === 'labor' && (
            <div className="rounded-lg border border-line overflow-hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-surface-subtle">
                    <th className="text-left px-4 py-2 text-secondary font-medium">年資門檻</th>
                    <th className="text-right px-4 py-2 text-secondary font-medium">天數</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {[
                    { label: '滿 6 月未滿 12 月',   months: 6   },
                    { label: '滿 12 月未滿 24 月',  months: 12  },
                    { label: '滿 24 月未滿 36 月',  months: 24  },
                    { label: '滿 36 月未滿 60 月',  months: 36  },
                    { label: '滿 60 月未滿 120 月', months: 60  },
                    { label: '滿 120 月以上',        months: 120 },
                  ].map(row => (
                    <tr key={row.months}>
                      <td className="px-4 py-2 text-body">{row.label}</td>
                      <td className="px-4 py-2 text-right text-body">
                        {row.months >= 120
                          ? '每年加 1 天，上限 30 天'
                          : `${getLaborLawDays(row.months)} 天`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Custom rules editor */}
          {ruleType === 'custom' && (
            <div className="space-y-3">
              {/* Compliance warnings */}
              {warnings.length > 0 && (
                <div role="note" className="rounded-lg bg-warning border border-warning-border px-4 py-3 text-sm text-warning-strong">
                  <p className="font-semibold mb-1">⚠ 以下年資區間的天數低於勞基法最低標準</p>
                  <ul className="list-disc list-inside space-y-0.5">
                    {warnings.map(w => {
                      const rangeLabel = w.untilMonths != null
                        ? `滿 ${w.fromMonths} 個月至未滿 ${w.untilMonths} 個月`
                        : `滿 ${w.fromMonths} 個月起`
                      const customRange = w.customDaysMin === w.customDaysMax
                        ? `${w.customDaysMin}`
                        : `${w.customDaysMin}～${w.customDaysMax}`
                      const legalRange = w.legalDaysMin === w.legalDaysMax
                        ? `${w.legalDaysMin}`
                        : `${w.legalDaysMin}～${w.legalDaysMax}`
                      return (
                        <li key={w.fromMonths}>
                          {rangeLabel}：您的規則 {customRange} 天，勞基法最低 {legalRange} 天
                        </li>
                      )
                    })}
                  </ul>
                  <p className="mt-1 text-xs text-warning-text">
                    {isLocked ? '如需調整請使用「離職重來」重新設定。' : '仍可儲存，但請確認是否符合規定。'}
                  </p>
                </div>
              )}

              {dedupedFormWarnings.length > 0 && (
                <div data-testid="settings-form-warnings">
                  <FieldWarnings warnings={dedupedFormWarnings} />
                </div>
              )}

              {/* Rules table */}
              <div className="rounded-lg border border-line overflow-hidden">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-surface-subtle">
                      <th className="text-left px-3 py-2 text-secondary font-medium">滿幾個月後</th>
                      <th className="text-left px-3 py-2 text-secondary font-medium">每年可休天數</th>
                      <th className="px-3 py-2"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {sortedRules.map(rule => (
                      <tr key={rule.id} data-testid="custom-rule-row">
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min={1}
                              max={MAX_MILESTONE_MONTHS}
                              step={1}
                              value={rule.months}
                              disabled={isLocked}
                              onChange={e =>
                                updateCustomRule(rule.id, 'months', e.target.value)
                              }
                              onBlur={() => setTouched(t => ({ ...t, [`${rule.id}:months`]: true }))}
                              className="w-20 rounded-md border border-input px-2 py-1 text-sm tabular-nums
                                         focus:outline-invisible focus:ring-2 focus:ring-focus focus:border-focus
                                         disabled:bg-surface-muted disabled:text-secondary"
                            />
                            <span className="text-secondary text-xs">個月</span>
                          </div>
                          <FieldWarnings warnings={rowMonthsWarnings(rule)} />
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min={0.25}
                              max={MAX_ANNUAL_LEAVE_DAYS}
                              step={0.25}
                              value={rule.days}
                              disabled={isLocked}
                              onChange={e =>
                                updateCustomRule(rule.id, 'days', e.target.value)
                              }
                              onBlur={() => setTouched(t => ({ ...t, [`${rule.id}:days`]: true }))}
                              className="w-20 rounded-md border border-input px-2 py-1 text-sm tabular-nums
                                         focus:outline-invisible focus:ring-2 focus:ring-focus focus:border-focus
                                         disabled:bg-surface-muted disabled:text-secondary"
                            />
                            <span className="text-secondary text-xs">天</span>
                          </div>
                          <FieldWarnings warnings={rowDaysWarnings(rule)} />
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            onClick={() => removeCustomRule(rule.id)}
                            disabled={isLocked || customRules.length <= 1}
                            title={customRules.length <= 1 ? '至少需保留一條規則' : undefined}
                            className="text-muted hover:text-danger transition-colors
                                       disabled:opacity-40 disabled:hover:text-muted"
                            aria-label="刪除此規則"
                          >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                            </svg>
                          </button>
                        </td>
                      </tr>
                    ))}
                    {/* Growth row: fixed at the bottom, no delete affordance. */}
                    <tr data-testid="custom-growth-row">
                      <td className="px-3 py-2 text-secondary whitespace-nowrap">
                        {lastValidThreshold !== null ? `滿 ${lastValidThreshold + 12} 個月起` : '—'}
                      </td>
                      <td className="px-3 py-2" colSpan={2}>
                        <div className="flex items-center gap-1.5 flex-wrap text-xs text-secondary">
                          <span>每年加</span>
                          <input
                            type="number"
                            min={0}
                            max={MAX_ANNUAL_LEAVE_DAYS}
                            step={0.25}
                            value={growthPerYear}
                            disabled={isLocked}
                            aria-label="每年增加天數"
                            onChange={e => setGrowthPerYear(e.target.value)}
                            onBlur={() => setTouched(t => ({ ...t, growthPerYear: true }))}
                            className="w-16 rounded-md border border-input px-2 py-1 text-sm tabular-nums
                                       focus:outline-invisible focus:ring-2 focus:ring-focus focus:border-focus
                                       disabled:bg-surface-muted disabled:text-secondary"
                          />
                          <span>天，上限</span>
                          <input
                            type="number"
                            min={capMin}
                            max={MAX_ANNUAL_LEAVE_DAYS}
                            step={0.25}
                            value={growthCap}
                            disabled={isLocked || (growthPerYear !== '' && Number(growthPerYear) === 0)}
                            aria-label="天數上限"
                            onChange={e => setGrowthCap(e.target.value)}
                            onBlur={() => setTouched(t => ({ ...t, growthCap: true }))}
                            className="w-16 rounded-md border border-input px-2 py-1 text-sm tabular-nums
                                       focus:outline-invisible focus:ring-2 focus:ring-focus focus:border-focus
                                       disabled:bg-surface-muted disabled:text-secondary"
                          />
                          <span>天</span>
                        </div>
                        <FieldWarnings warnings={growthPerYearWarnings} />
                        <FieldWarnings warnings={growthCapWarnings} />
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <button
                onClick={addCustomRule}
                disabled={isLocked}
                className="flex items-center gap-1.5 px-2 py-1 -mx-2 rounded-md text-sm text-accent hover:text-accent-hover
                           hover:bg-accent-subtle font-medium transition-colors
                           disabled:opacity-40 disabled:hover:text-accent"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                </svg>
                新增規則
              </button>
            </div>
          )}
        </div>
      </Section>

      {/* ── 遞延 ────────────────────────────────────────────────────────── */}
      <Section title="假期遞延">
        <div className="flex items-start gap-3">
          <label className="relative mt-0.5 inline-flex shrink-0 cursor-pointer items-center">
            <input
              type="checkbox"
              role="switch"
              checked={allowCarryover}
              disabled={isLocked}
              onChange={() => setAllowCarryover(v => !v)}
              className="peer sr-only"
            />
            {/* 軌道 */}
            <span
              className="h-6 w-10 rounded-full bg-toggle-off transition-colors
                        peer-checked:bg-toggle-on
                        peer-focus-visible:ring-2 peer-focus-visible:ring-focus
                        peer-focus-visible:ring-offset-1 peer-focus-visible:ring-offset-surface
                        peer-disabled:opacity-50"
            />
            {/* 圓點 */}
            <span
              className="absolute left-1 top-1 h-4 w-4 rounded-full bg-knob shadow-sm
                        transition-transform peer-checked:translate-x-4"
            />
          </label>
          <div>
            <p className="text-sm font-medium text-body">允許遞延</p>
            <p className="text-xs text-secondary mt-0.5">
              若雇主允許，可將上一個週年度未休完的假期帶入本年度使用。
            </p>
          </div>
        </div>
      </Section>

      {/* ── 外觀 ────────────────────────────────────────────────────────── */}
      {/* Applies immediately and is never locked, unlike the sections above. */}
      <Section title="外觀">
        <ThemePicker value={theme} onChange={onThemeChange} />
        <p className="text-xs text-muted mt-2">
          選擇後立即套用，只影響這個瀏覽器
        </p>
      </Section>

      {/* ── 本機資料管理 ─────────────────────────────────────────────────── */}
      <Section title="本機資料管理">
        <div className="flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            onClick={handleExportBackup}
            disabled={!hasAppData}
            className="px-4 py-2 text-secondary text-sm font-medium rounded-md border border-input
                       hover:bg-surface-muted focus:outline-invisible focus:ring-2 focus:ring-input
                       focus:ring-offset-1 focus:ring-offset-surface transition-colors
                       disabled:opacity-40 disabled:hover:bg-transparent"
          >
            匯出備份
          </button>
          <button
            type="button"
            onClick={() => backupFileRef.current.click()}
            className="px-4 py-2 text-secondary text-sm font-medium rounded-md border border-input
                       hover:bg-surface-muted focus:outline-invisible focus:ring-2 focus:ring-input
                       focus:ring-offset-1 focus:ring-offset-surface transition-colors
                       disabled:opacity-40 disabled:hover:bg-transparent"
          >
            還原備份
          </button>
          <input
            ref={backupFileRef}
            type="file"
            accept=".json,application/json"
            onChange={handleBackupFile}
            className="hidden"
          />
        </div>
        {backupError && <p role="alert" className="text-xs text-danger mt-2">{backupError}</p>}
        <p className="text-xs text-muted mt-2 mb-5">
          備份檔包含到職日、特休規則與休假記錄，可在其他瀏覽器或裝置上還原
        </p>
        <div className="flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            onClick={() => setDataActionStep('clearHoliday')}
            disabled={!canClearHolidayCacheOnly}
            className="px-4 py-2 text-secondary text-sm font-medium rounded-md border border-input
                       hover:bg-surface-muted focus:outline-invisible focus:ring-2 focus:ring-input
                       focus:ring-offset-1 focus:ring-offset-surface transition-colors
                       disabled:opacity-40 disabled:hover:bg-transparent"
          >
            清除國定假日快取
          </button>
          <button
            type="button"
            onClick={() => setDataActionStep('clearAll')}
            disabled={!canClearAllData}
            className="px-4 py-2 text-danger text-sm font-medium rounded-md border border-danger-border
                       hover:bg-danger-subtle focus:outline-invisible focus:ring-2 focus:ring-danger
                       focus:ring-offset-1 focus:ring-offset-surface transition-colors
                       disabled:opacity-40 disabled:hover:bg-transparent"
          >
            清除所有本機資料
          </button>
        </div>
      </Section>

      {/* ── Action buttons ───────────────────────────────────────────────── */}
      <div className="flex gap-3 pt-2">
        {!isLocked && (
          <>
            <button
              onClick={handleSave}
              disabled={fieldWarnings.some(w => isBlocking(w.tier))}
              className="px-5 py-2 bg-accent-fill text-on-accent text-sm font-medium rounded-md
                         hover:bg-accent-fill-hover focus:outline-invisible focus:ring-2 focus:ring-focus
                         focus:ring-offset-1 focus:ring-offset-surface transition-colors
                         disabled:opacity-40 disabled:hover:bg-accent-fill"
            >
              儲存設定
            </button>
            <button
              onClick={onCancel}
              className="px-5 py-2 text-secondary text-sm font-medium rounded-md
                         hover:bg-surface-muted focus:outline-invisible focus:ring-2 focus:ring-input
                         focus:ring-offset-1 focus:ring-offset-surface transition-colors"
            >
              取消
            </button>
          </>
        )}
        <button
          onClick={() => setResignStep('confirm')}
          disabled={!isLocked}
          className="px-5 py-2 text-danger text-sm font-medium rounded-md border border-danger-border
                     hover:bg-danger-subtle focus:outline-invisible focus:ring-2 focus:ring-danger
                     focus:ring-offset-1 focus:ring-offset-surface transition-colors
                     disabled:opacity-40 disabled:hover:bg-transparent"
        >
          離職重來
        </button>
      </div>

      {/* ── 離職重來 modals ──────────────────────────────────────────────── */}
      {resignStep === 'confirm' && (
        <Modal>
          <p className="text-sm text-body">
            離職將清除現有到職日設定與休假記錄，是否確定執行？
          </p>
          <div className="flex justify-end gap-3">
            <button
              onClick={() => setResignStep(null)}
              className="px-4 py-2 text-secondary text-sm font-medium rounded-md hover:bg-surface-muted transition-colors"
            >
              取消
            </button>
            <button
              onClick={() => setResignStep('settlement')}
              className="px-4 py-2 bg-danger-fill text-on-danger text-sm font-medium rounded-md hover:bg-danger-fill-hover transition-colors"
            >
              確定
            </button>
          </div>
        </Modal>
      )}

      {resignStep === 'settlement' && (
        <Modal>
          <p className="text-sm text-body">
            應結清工資天數：<span className="font-semibold">{settlementDays}</span> 天
          </p>
          <p className="text-xs text-muted">
            （不含瀏覽器暫存的國定假日資料；如需一併清除請至設定頁「清除所有本機資料」）
          </p>
          <div className="flex flex-wrap justify-end gap-3">
            <button
              onClick={handleExportCsv}
              className="px-4 py-2 text-accent text-sm font-medium rounded-md border border-accent-soft
                         hover:bg-accent-subtle transition-colors"
            >
              匯出 CSV 備份
            </button>
            <button
              onClick={() => setResignStep(null)}
              className="px-4 py-2 text-secondary text-sm font-medium rounded-md hover:bg-surface-muted transition-colors"
            >
              取消
            </button>
            <button
              onClick={handleConfirmResign}
              className="px-4 py-2 bg-danger-fill text-on-danger text-sm font-medium rounded-md hover:bg-danger-fill-hover transition-colors"
            >
              確定清空
            </button>
          </div>
        </Modal>
      )}

      {/* ── 本機資料管理 modals ──────────────────────────────────────────── */}
      {dataActionStep === 'clearHoliday' && (
        <Modal>
          <p className="text-sm text-body">
            將清除國定假日快取，未來使用時將觸發重新下載
          </p>
          <div className="flex justify-end gap-3">
            <button
              onClick={() => setDataActionStep(null)}
              className="px-4 py-2 text-secondary text-sm font-medium rounded-md hover:bg-surface-muted transition-colors"
            >
              取消
            </button>
            <button
              onClick={handleClearHolidayCache}
              className="px-4 py-2 bg-danger-fill text-on-danger text-sm font-medium rounded-md hover:bg-danger-fill-hover transition-colors"
            >
              確定清空
            </button>
          </div>
        </Modal>
      )}

      {dataActionStep === 'clearAll' && (
        <Modal>
          <p className="text-sm text-body">
            將清空所有資料，請自行備份重要資訊
          </p>
          <div className="flex flex-wrap justify-end gap-3">
            {hasAppData && <ExportBackupButton onClick={handleExportBackup}>匯出備份</ExportBackupButton>}
            <button
              onClick={() => setDataActionStep(null)}
              className="px-4 py-2 text-secondary text-sm font-medium rounded-md hover:bg-surface-muted transition-colors"
            >
              取消
            </button>
            <button
              onClick={handleClearAllData}
              className="px-4 py-2 bg-danger-fill text-on-danger text-sm font-medium rounded-md hover:bg-danger-fill-hover transition-colors"
            >
              確定清空
            </button>
          </div>
        </Modal>
      )}

      {pendingBackup && (
        <Modal>
          <div className="text-sm text-body space-y-2">
            <p className="font-semibold text-strong">還原這份備份？</p>
            <p>
              到職日 {pendingBackup.settings.onboardDate}，將還原 {pendingBackup.records.length} 筆休假記錄
            </p>
            {pendingBackup.warnings.length > 0 && (
              <ul className="list-disc list-inside text-warning-text">
                {pendingBackup.warnings.map(w => <li key={w}>{w}</li>)}
              </ul>
            )}
            {hasAppData && <p>將取代目前的設定與所有休假記錄，此操作無法復原。</p>}
          </div>
          <div className="flex flex-wrap justify-end gap-3">
            {hasAppData && (
              <ExportBackupButton onClick={handleExportBackup}>先匯出目前資料</ExportBackupButton>
            )}
            {/* Focused so keyboard users land in the dialog, on the safe choice. */}
            <button
              autoFocus
              onClick={() => setPendingBackup(null)}
              className="px-4 py-2 text-secondary text-sm font-medium rounded-md hover:bg-surface-muted transition-colors"
            >
              取消
            </button>
            <button
              onClick={handleConfirmRestore}
              className={`px-4 py-2 text-sm font-medium rounded-md transition-colors ${
                hasAppData
                  ? 'bg-danger-fill text-on-danger hover:bg-danger-fill-hover'
                  : 'bg-accent-fill text-on-accent hover:bg-accent-fill-hover'
              }`}
            >
              確定還原
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}

function ExportBackupButton({ onClick, children }) {
  return (
    <button
      onClick={onClick}
      className="px-4 py-2 text-accent text-sm font-medium rounded-md border border-accent-soft
                 hover:bg-accent-subtle transition-colors"
    >
      {children}
    </button>
  )
}

function Section({ title, children }) {
  return (
    <section>
      <h2 className="font-display font-bold text-strong text-lg mb-2.5">{title}</h2>
      <div className="bg-surface rounded-2xl border border-line px-5 py-5">{children}</div>
    </section>
  )
}

function RuleTypeCard({ selected, disabled, onClick, title, description }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-pressed={selected}
      className={`flex-1 text-left rounded-xl border-2 px-4 py-3 transition-colors
                  ${selected
                    ? 'border-accent-border bg-accent-subtle'
                    : 'border-line bg-surface hover:border-input'
                  }
                  ${disabled && !selected ? 'opacity-50 hover:border-line' : ''}`}
    >
      <div className="flex items-center gap-2 mb-1">
        <span className={`w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center
                          ${selected ? 'border-accent-border' : 'border-input'}`}>
          {selected && <span className="w-2 h-2 rounded-full bg-accent-border" />}
        </span>
        <span className={`text-sm font-semibold ${selected ? 'text-accent' : 'text-strong'}`}>
          {title}
        </span>
      </div>
      <p className="text-xs text-secondary pl-6">{description}</p>
    </button>
  )
}

const THEME_OPTIONS = [
  { value: 'system', label: '跟隨系統' },
  { value: 'light',  label: '淺色' },
  { value: 'dark',   label: '深色' },
]

function ThemePicker({ value, onChange }) {
  return (
    <fieldset>
      <legend className="sr-only">外觀</legend>
      <div className="flex sm:inline-flex rounded-md border border-input divide-x divide-line">
        {THEME_OPTIONS.map(option => (
          <label key={option.value} className="group relative flex-1 sm:flex-none cursor-pointer">
            <input
              type="radio"
              name="theme"
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="peer sr-only"
            />
            <span
              className={`flex min-h-10 items-center justify-center px-5 text-sm font-medium whitespace-nowrap
                          transition-colors group-first:rounded-l-[5px] group-last:rounded-r-[5px]
                          peer-focus-visible:ring-2 peer-focus-visible:ring-focus
                          peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-surface
                          ${value === option.value
                            ? 'bg-accent-fill text-on-accent'
                            : 'text-secondary hover:bg-surface-muted'
                          }`}
            >
              {option.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function Modal({ children }) {
  return (
    <div className="fixed inset-0 bg-backdrop flex items-center justify-center z-50 px-4">
      <div className="bg-surface rounded-2xl border border-line shadow-xl max-w-sm w-full p-6 space-y-4">
        {children}
      </div>
    </div>
  )
}
