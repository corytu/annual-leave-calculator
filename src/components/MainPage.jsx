import { useState, useMemo, useEffect } from 'react'
import { calculateSummary, formatPeriodLabel, toISODateString, parseLocalDate, makeIsNonWorkingDay, getDefaultVisibleMonth } from '../utils/leaveCalculations.js'
import LeaveCalendar from './LeaveCalendar.jsx'
import LeaveForm from './LeaveForm.jsx'
import { useToday } from '../hooks/useToday.js'

// calendar-holiday-note text per holiday-cache status (§2.5 of the design doc).
const HOLIDAY_NOTE_TEXT = {
  available: '國定假日資料已載入，圓點已跳過所有國定休假',
  loading: '國定假日資料載入中，圓點暫時只跳過週六日',
  pending: '國定假日資料尚未公布，圓點暫時只跳過週六日',
  unavailable: '無國定假日資料來源，圓點只跳過週六日',
  error: '國定假日資料載入失敗，圓點只跳過週六日',
}

export default function MainPage({
  settings,
  records,
  holidayCache,
  ensureYear,
  onAddRecord,
  onUpdateRecord,
  onDeleteRecord,
  onGoToSettings,
}) {
  const today = useToday()
  const summary = useMemo(
    () => calculateSummary(settings, records, today),
    [settings, records, today]
  )
  const periods = summary.periods ?? []

  // Years the visible periods' calendars could ever need holiday data for.
  // Empty when `periods` is empty (e.g. onboarded but not yet past the first
  // milestone) -- coverage effects below then fetch nothing, and
  // holidayCache stays {}.
  const neededYears = useMemo(() => computeNeededYears(periods), [periods])
  const neededYearsKey = [...neededYears].sort().join(',')

  // Shared by both the calendar dot expansion and LeaveCalendar's tile
  // styling, so the two never disagree about which dates are non-working.
  const isNonWorkingDay = useMemo(() => makeIsNonWorkingDay(holidayCache), [holidayCache])

  // Which period's tab is selected, keyed by milestoneMonths (stable across
  // record edits, unlike an array index or a Date object reference).
  const [selectedMilestone, setSelectedMilestone] = useState(null)
  // Date selected by clicking the calendar (pre-fills the form)
  const [selectedDate, setSelectedDate] = useState(null)
  // Record being edited (null = add mode)
  const [editingRecord, setEditingRecord] = useState(null)
  // Month currently shown by LeaveCalendar, reported up via
  // onVisibleMonthChange -- drives which year's holiday-note status to show.
  const [visibleMonth, setVisibleMonth] = useState(null)

  // Default to the newest period on first load, without ever snapping back
  // to it afterwards once the user has picked a period themselves.
  useEffect(() => {
    if (selectedMilestone == null && periods.length > 0) {
      setSelectedMilestone(periods[periods.length - 1].milestoneMonths)
    }
  }, [periods, selectedMilestone])

  // After a resignation reset, onboardDate is cleared -- reset selection so a
  // future re-onboarding correctly re-defaults to the newest period again.
  useEffect(() => {
    if (!settings.onboardDate) {
      setSelectedMilestone(null)
      setVisibleMonth(null)
    }
  }, [settings.onboardDate])

  // Fetch holiday data for every year the visible periods could show.
  useEffect(() => {
    neededYears.forEach((year) => ensureYear(year))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- neededYearsKey is neededYears' stable identity
  }, [neededYearsKey])

  // Daily heartbeat: also re-triggers `pending`/`error` years once the frozen
  // `today` from useToday() ticks over (e.g. past midnight, or a fresh day).
  useEffect(() => {
    neededYears.forEach((year) => ensureYear(year))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only `today` should re-trigger this
  }, [today])

  // ── No leave yet / not set up ──────────────────────────────────────────────

  if (!settings.onboardDate) {
    return (
      <EmptyState
        title="尚未設定到職日"
        description="請先在設定頁填寫您的到職日與特休規則。"
        action={{ label: '前往設定', onClick: onGoToSettings }}
      />
    )
  }

  if (!summary.hasLeave) {
    return (
      <div className="space-y-4">
        <OnboardBanner settings={settings} />
        <div className="rounded-2xl border border-dashed border-input px-6 py-10 text-center">
          <p className="text-secondary text-sm">{summary.message}</p>
        </div>
      </div>
    )
  }

  const activePeriod =
    periods.find(p => p.milestoneMonths === selectedMilestone) ??
    periods[periods.length - 1]

  // Which year's holiday-cache status the note below reflects: the month
  // LeaveCalendar last reported (via onVisibleMonthChange), or -- for the one
  // render before its mount effect fires -- the same default it will report.
  const visibleYear = (
    visibleMonth ?? getDefaultVisibleMonth(activePeriod.periodStart, activePeriod.periodEnd, today)
  ).getFullYear()

  const isNewest = activePeriod.milestoneMonths === periods[periods.length - 1].milestoneMonths
  const isEarliest = activePeriod.milestoneMonths === periods[0].milestoneMonths
  const showCarryIn = settings.allowCarryover && !isEarliest
  const showSettlementOut = !isNewest

  const activePeriodRecords = records.filter(r => {
    const d = parseLocalDate(r.startDate)
    return d >= activePeriod.periodStart && d <= activePeriod.periodEnd
  })

  const holidayNoteStatus = holidayCache[visibleYear]?.status ?? 'loading'

  function handleCalendarDateClick(date) {
    setSelectedDate(toISODateString(date))
    setEditingRecord(null) // switch to add mode with this date
  }

  function handleEditRecord(record) {
    setEditingRecord(record)
    setSelectedDate(record.startDate)
  }

  function handleCancelEdit() {
    setEditingRecord(null)
    setSelectedDate(null)
  }

  function handleSelectPeriod(milestoneMonths) {
    // Re-selecting the current tab must be a no-op. Clearing editingRecord
    // here without remounting LeaveForm would leave the old values in an
    // "add" form, and submitting it would duplicate the record.
    if (milestoneMonths === activePeriod.milestoneMonths) return
    setSelectedMilestone(milestoneMonths)
    setEditingRecord(null)
    setSelectedDate(null)
    setVisibleMonth(null)
  }

  return (
    <div className="space-y-6">
      {/* ── Period picker: scopes everything below it ─────────────────── */}
      <div className="space-y-2">
        <OnboardBanner settings={settings} />
        <div data-testid="period-tabs" className="flex border-b border-line gap-1 overflow-x-auto whitespace-nowrap">
          {periods.toReversed().map(p => (
            <TabButton
              key={p.milestoneMonths}
              active={p.milestoneMonths === activePeriod.milestoneMonths}
              onClick={() => handleSelectPeriod(p.milestoneMonths)}
            >
              {formatPeriodLabel(p.periodStart, p.periodEnd)}
            </TabButton>
          ))}
        </div>
      </div>

      {/* ── Period ledger: remaining = carry-in + entitlement - taken ───── */}
      <section aria-label="本期特休" className="bg-surface rounded-2xl border border-line px-5 py-6 sm:px-8 sm:py-7">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <p data-testid="summary-remaining" className="font-display font-bold text-strong text-xl">
            剩餘{' '}
            <span className="font-black text-6xl sm:text-7xl leading-none tabular-nums tracking-tight break-all">
              {formatDays(activePeriod.remaining)}
            </span>
            {' '}天
          </p>
          <div data-testid="period-range" className="text-xs text-muted pb-1">
            本年度週年制區間：
            <span className="text-secondary font-medium tabular-nums">
              {toISODateString(activePeriod.periodStart)}
            </span>
            {' '}～{' '}
            <span className="text-secondary font-medium tabular-nums">
              {toISODateString(activePeriod.periodEnd)}
            </span>
          </div>
        </div>

        <p className="mt-4 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm text-secondary">
          {showCarryIn && (
            <LedgerTerm testId="summary-carryin" label="遞延進入本期" value={activePeriod.carryIn} />
          )}
          <LedgerTerm testId="summary-entitled" op={showCarryIn ? '＋' : null} label="當期天數" value={activePeriod.entitledDays} />
          <LedgerTerm testId="summary-taken" op="－" label="已休天數" value={activePeriod.taken} />
        </p>

        <DayStrip
          carryIn={showCarryIn ? activePeriod.carryIn : 0}
          entitled={activePeriod.entitledDays}
          taken={activePeriod.taken}
        />

        {showSettlementOut && (
          <p className="mt-5 pt-4 border-t border-line text-sm text-secondary flex flex-wrap gap-x-5 gap-y-1">
            <span>本期已結束：</span>
            <span data-testid="summary-settlement">
              期末未休結清 <span className="font-semibold text-strong tabular-nums">{formatDays(activePeriod.settlement)} 天</span>
            </span>
            <span data-testid="summary-carryout">
              遞延至下一期 <span className="font-semibold text-strong tabular-nums">{formatDays(activePeriod.carryOut)} 天</span>
            </span>
          </p>
        )}
      </section>

      <div className="grid gap-6 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] md:items-start">
        {/* ── Calendar ──────────────────────────────────────────────────── */}
        <section aria-label="月曆" className="bg-surface rounded-2xl border border-line">
          <div className="p-3 sm:p-4">
            <LeaveCalendar
              // react-calendar only reads defaultActiveStartDate at mount, so a
              // period switch needs a fresh instance to reset which month it shows.
              // The remount's own mount effect then reports its new
              // initialMonth via onVisibleMonthChange; the setVisibleMonth(null)
              // calls above are only a stopgap for the one render in between.
              key={activePeriod.milestoneMonths}
              periodStart={activePeriod.periodStart}
              periodEnd={activePeriod.periodEnd}
              today={today}
              records={activePeriodRecords}
              selectedDate={selectedDate}
              isNonWorkingDay={isNonWorkingDay}
              onDateClick={handleCalendarDateClick}
              onVisibleMonthChange={setVisibleMonth}
            />
          </div>
          <div className="px-5 py-3 border-t border-line text-xs space-y-1">
            <p className="text-secondary">點擊日期快速新增請假記錄</p>
            <p data-testid="calendar-holiday-note"
               className={holidayNoteStatus === 'error' ? 'text-xs text-danger' : 'text-xs text-muted'}>
              {HOLIDAY_NOTE_TEXT[holidayNoteStatus]}
              {holidayNoteStatus === 'error' && (
                <>
                  （<button type="button" className="underline" onClick={() => ensureYear(visibleYear)}>點此重試</button>）
                </>
              )}
            </p>
          </div>
        </section>

        {/* ── Form + list ───────────────────────────────────────────────── */}
        <section aria-label="請假記錄" className="bg-surface rounded-2xl border border-line p-4 sm:p-5">
          <LeaveForm
            key={activePeriod.milestoneMonths}
            settings={settings}
            today={today}
            periodStart={activePeriod.periodStart}
            periodEnd={activePeriod.periodEnd}
            records={activePeriodRecords}
            allRecords={records}
            selectedDate={selectedDate}
            editingRecord={editingRecord}
            onAdd={onAddRecord}
            onUpdate={onUpdateRecord}
            onDelete={onDeleteRecord}
            onEdit={handleEditRecord}
            onCancel={handleCancelEdit}
          />
        </section>
      </div>
    </div>
  )
}

/** Every calendar year that any of `periods`' start/end dates falls in. */
function computeNeededYears(periods) {
  const years = new Set()
  periods.forEach((p) => {
    years.add(p.periodStart.getFullYear())
    years.add(p.periodEnd.getFullYear())
  })
  return years
}

// ── Sub-components ───────────────────────────────────────────────────────────

function OnboardBanner({ settings }) {
  const date = settings.onboardDate
    ? parseLocalDate(settings.onboardDate).toLocaleDateString('zh-TW', {
        year: 'numeric', month: 'long', day: 'numeric',
      })
    : ''
  return (
    <div className="text-sm text-secondary">
      到職日：<span className="text-body font-medium">{date}</span>
    </div>
  )
}

/** One term of the ledger sentence; `op` stays on the same line as it. */
function LedgerTerm({ testId, op, label, value }) {
  return (
    <span className="whitespace-nowrap">
      {op && <span aria-hidden="true" className="text-muted mr-2">{op}</span>}
      <span data-testid={testId}>
        {label}{' '}
        <span className="font-semibold text-strong tabular-nums">{formatDays(value)}</span> 天
      </span>
    </span>
  )
}

// Past this many squares the strip stops being readable, and only absurd
// data (e.g. a mistyped 999999-day record) gets there; the numbers above
// still tell the whole story.
const MAX_STRIP_DAYS = 60

/**
 * One square per day available this period, carry-in days first (they're
 * used up first, see buildLedger in leaveCalculations.js). Days taken fill
 * in red from the left; days taken beyond what's available are hatched.
 * Purely visual -- the ledger sentence above carries the same numbers.
 */
function DayStrip({ carryIn, entitled, taken }) {
  const available = carryIn + entitled
  const cellCount = Math.ceil(Math.max(available, taken))
  if (!Number.isFinite(cellCount) || cellCount <= 0 || cellCount > MAX_STRIP_DAYS) return null

  const cells = Array.from({ length: cellCount }, (_, i) => {
    const capacity = Math.min(1, Math.max(0, available - i)) || 1
    // Share of this square that's used up, relative to its own width
    // (a half-day square fully taken is 100%, not 50%).
    const used = Math.min(1, Math.max(0, taken - i) / capacity)
    const kind = i >= available ? 'over' : i < carryIn ? 'carry' : 'own'
    return { i, capacity, used, kind, groupEnd: carryIn > 0 && i === Math.ceil(carryIn) - 1 }
  })
  const overdrawn = taken > available

  return (
    <div className="mt-5" aria-hidden="true">
      <div className="flex flex-wrap gap-[3px]">
        {cells.map(c => (
          <span
            key={c.i}
            className={`h-4 rounded-[3px] border-[1.5px]
              ${c.kind === 'carry' ? 'border-dashed border-input' : ''}
              ${c.kind === 'own' ? 'border-input' : ''}
              ${c.kind === 'over' ? 'border-danger day-over' : ''}
              ${c.groupEnd ? 'mr-2' : ''}`}
            style={{
              width: `${c.capacity}rem`,
              ...(c.used >= 1 && c.kind !== 'over' && { borderColor: 'var(--holiday-fill)' }),
              ...(c.used > 0 && c.kind !== 'over' && {
                background: `linear-gradient(to right, var(--holiday-fill) ${c.used * 100}%, transparent ${c.used * 100}%)`,
              }),
            }}
          />
        ))}
      </div>
      <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <LegendSwatch className="bg-holiday-fill border-holiday-fill">已休</LegendSwatch>
        <LegendSwatch className="border-input">可休</LegendSwatch>
        {carryIn > 0 && <LegendSwatch className="border-dashed border-input">由上期遞延</LegendSwatch>}
        {overdrawn && <LegendSwatch className="border-danger day-over">超出可休天數</LegendSwatch>}
      </div>
    </div>
  )
}

function LegendSwatch({ className, children }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`inline-block w-2.5 h-2.5 rounded-[2px] border-[1.5px] ${className}`} />
      {children}
    </span>
  )
}

function TabButton({ active, onClick, children }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`-mb-px px-3.5 py-2 text-sm tabular-nums border-b-2 transition-colors shrink-0
                  ${active
                    ? 'border-strong text-strong font-semibold'
                    : 'border-transparent text-secondary hover:text-strong'
                  }`}
    >
      {children}
    </button>
  )
}

function EmptyState({ title, description, action }) {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center">
      <svg className="w-12 h-12 text-input mb-4" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round"
          d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" />
      </svg>
      <h2 className="font-display font-bold text-strong text-xl mb-1.5">{title}</h2>
      <p className="text-secondary text-sm mb-5">{description}</p>
      {action && (
        <button
          onClick={action.onClick}
          className="px-4 py-2 bg-accent-fill text-on-accent text-sm font-medium rounded-md
                     hover:bg-accent-fill-hover transition-colors"
        >
          {action.label}
        </button>
      )}
    </div>
  )
}

/** Format a number: show as integer if whole, show 1–2 decimal places if fractional */
function formatDays(n) {
  if (Number.isInteger(n)) return String(n)
  return n.toFixed(2).replace(/\.?0+$/, '')
}
