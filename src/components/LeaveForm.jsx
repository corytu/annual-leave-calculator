import { useState, useEffect, useMemo } from 'react'
import { toISODateString } from '../utils/leaveCalculations.js'
import { computeLeaveFormWarnings } from '../utils/leaveFormValidation.js'
import { isBlocking, isWarningVisible } from '../utils/warnings.js'
import FieldWarnings from './FieldWarnings.jsx'

const DAY_STEPS = [0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]

export default function LeaveForm({
  settings,
  today,
  periodStart,
  periodEnd,
  records,
  allRecords,
  selectedDate,
  editingRecord,
  onAdd,
  onUpdate,
  onDelete,
  onEdit,
  onCancel,
}) {
  const [startDate, setStartDate] = useState('')
  const [days,      setDays]      = useState(1)
  const [touched,   setTouched]   = useState({})

  // Sync form when a calendar date is clicked or an edit is initiated
  useEffect(() => {
    if (editingRecord) {
      setStartDate(editingRecord.startDate)
      setDays(editingRecord.days)
      setTouched({ startDate: true, days: true })
    } else if (selectedDate) {
      setStartDate(selectedDate)
      setDays(1)
      setTouched(t => ({ ...t, startDate: true }))
    }
  }, [editingRecord, selectedDate])

  const isEditing = Boolean(editingRecord)

  const fieldWarnings = useMemo(
    () => computeLeaveFormWarnings({ startDate, days, periodStart, periodEnd, allRecords, editingRecord, settings, today }),
    [startDate, days, periodStart, periodEnd, allRecords, editingRecord, settings, today]
  )

  const startDateWarnings = fieldWarnings.filter(w =>
    w.scope === 'field' && w.field === 'startDate' && isWarningVisible(w, touched))
  const daysWarnings = fieldWarnings.filter(w =>
    w.scope === 'field' && w.field === 'days' && isWarningVisible(w, touched))
  const formWarnings = fieldWarnings.filter(w =>
    w.scope === 'form' && isWarningVisible(w, touched))

  function handleSubmit() {
    if (fieldWarnings.some(w => isBlocking(w.tier))) return // 純防禦，不依賴它當安全網
    const parsedDays = parseFloat(days)
    const saved = isEditing
      ? onUpdate(editingRecord.id, { startDate, days: parsedDays })
      : onAdd({ startDate, days: parsedDays })
    if (saved) resetForm() // otherwise keep the input so the user can retry
  }

  function resetForm() {
    setStartDate('')
    setDays(1)
    setTouched({})
    onCancel()
  }

  const periodStartISO = toISODateString(periodStart)
  const periodEndISO   = toISODateString(periodEnd)

  return (
    <div className="space-y-6">
      {/* ── Form ──────────────────────────────────────────────────────── */}
      <div className={`space-y-3 ${isEditing ? '-mx-3 -mt-3 p-3 rounded-xl bg-accent-subtle' : ''}`}>
        <h3 className="font-display font-bold text-strong text-base">
          {isEditing ? '編輯請假記錄' : '新增請假記錄'}
        </h3>

        <div className="grid grid-cols-2 gap-3">
          {/* Start date */}
          <div>
            <label className="block text-xs font-medium text-secondary mb-1">開始日期</label>
            <input
              type="date"
              value={startDate}
              min={periodStartISO}
              max={periodEndISO}
              onChange={e => setStartDate(e.target.value)}
              onBlur={() => setTouched(t => ({ ...t, startDate: true }))}
              className="w-full rounded-md border border-input px-2.5 py-1.5 text-sm text-strong tabular-nums
                         focus:outline-invisible focus:ring-2 focus:ring-focus focus:border-focus"
            />
            <FieldWarnings warnings={startDateWarnings} />
          </div>

          {/* Days */}
          <div>
            <label className="block text-xs font-medium text-secondary mb-1">天數</label>
            <div className="flex gap-1.5">
              {/* No `max` on purpose: the real per-record ceiling is dynamic
                  (carry-in + this period's entitlement + the next period's
                  advance) and is enforced by validateRecordsChain via
                  computeLeaveFormWarnings. A fixed max here would only
                  mislead (#30). */}
              <input
                type="number"
                min={0.25}
                step={0.25}
                value={days}
                onChange={e => setDays(e.target.value)}
                onBlur={() => setTouched(t => ({ ...t, days: true }))}
                className="w-full rounded-md border border-input px-2.5 py-1.5 text-sm text-strong tabular-nums
                           focus:outline-invisible focus:ring-2 focus:ring-focus focus:border-focus"
              />
            </div>
            {/* Quick-pick chips */}
            <div className="flex flex-wrap gap-1 mt-1.5">
              {[0.25, 0.5, 1, 2, 3].map(n => (
                <button
                  key={n}
                  onClick={() => { setDays(n); setTouched(t => ({ ...t, days: true })) }}
                  aria-pressed={Number(days) === n}
                  className={`text-xs px-2 py-0.5 rounded-full border tabular-nums transition-colors
                              ${Number(days) === n
                                ? 'bg-accent-muted border-accent-border text-accent font-medium'
                                : 'bg-surface border-line text-secondary hover:border-input hover:text-strong'
                              }`}
                >
                  {n}天
                </button>
              ))}
            </div>
            <FieldWarnings warnings={daysWarnings} />
          </div>
        </div>

        <FieldWarnings warnings={formWarnings} />

        <div className="flex gap-2 pt-1">
          <button
            onClick={handleSubmit}
            disabled={fieldWarnings.some(w => isBlocking(w.tier))}
            className="px-5 py-2 bg-accent-fill text-on-accent text-sm font-medium rounded-md
                       hover:bg-accent-fill-hover transition-colors
                       disabled:opacity-40 disabled:hover:bg-accent-fill"
          >
            {isEditing ? '儲存變更' : '新增'}
          </button>
          {isEditing && (
            <button
              onClick={resetForm}
              className="px-4 py-2 text-secondary text-sm font-medium rounded-md hover:bg-surface-muted
                         hover:text-strong transition-colors"
            >
              取消
            </button>
          )}
        </div>
      </div>

      {/* ── Records list ──────────────────────────────────────────────── */}
      <div>
        <div className="flex items-baseline justify-between gap-3 pb-2 border-b border-line">
          <h3 className="font-display font-bold text-strong text-base">本期請假記錄</h3>
          {records.length > 0 && (
            <p className="text-xs text-secondary">
              共 {records.length} 筆，合計{' '}
              <span className="font-semibold text-strong tabular-nums">
                {records.reduce((s, r) => s + r.days, 0)} 天
              </span>
            </p>
          )}
        </div>
        {records.length === 0 ? (
          <p className="text-sm text-muted py-6 text-center">
            本週年度尚無請假記錄
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {records
              .toSorted((a, b) => a.startDate.localeCompare(b.startDate))
              .map(record => (
                <RecordRow
                  key={record.id}
                  record={record}
                  isEditing={editingRecord?.id === record.id}
                  onEdit={() => onEdit(record)}
                  onDelete={() => onDelete(record.id)}
                />
              ))
            }
          </ul>
        )}
      </div>
    </div>
  )
}

function RecordRow({ record, isEditing, onEdit, onDelete }) {
  return (
    <li className={`flex items-center justify-between gap-3 px-2 py-2 text-sm
                    ${isEditing ? 'bg-accent-subtle' : ''}`}>
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="w-2 h-2 rounded-[2px] bg-holiday-fill" />
        <span className="text-strong font-medium tabular-nums">{record.startDate}</span>
        <span data-testid="record-days" className="text-secondary tabular-nums">
          {record.days} 天
        </span>
      </div>
      <div className="flex gap-0.5">
        <button
          onClick={onEdit}
          className="p-1.5 text-muted hover:text-accent hover:bg-surface-muted rounded-md transition-colors"
          aria-label="編輯"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round"
              d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931z" />
          </svg>
        </button>
        <button
          onClick={onDelete}
          className="p-1.5 text-muted hover:text-danger hover:bg-danger-subtle rounded-md transition-colors"
          aria-label="刪除"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round"
              d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
          </svg>
        </button>
      </div>
    </li>
  )
}
