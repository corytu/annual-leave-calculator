import { useState, useCallback, useEffect } from 'react'
import { v4 as uuidv4 } from 'uuid'
import MainPage from './components/MainPage.jsx'
import Settings from './components/Settings.jsx'
import DataIssueScreen from './components/DataIssueScreen.jsx'
import { loadAppData, saveAppData, saveSettings, saveRecords, clearAll, affectedAppData, DEFAULT_SETTINGS } from './utils/storage.js'
import { useHolidayCache } from './hooks/useHolidayCache.js'
import { useTheme } from './hooks/useTheme.js'

export default function App() {
  const [page, setPage] = useState('main')
  const [{ settings, records, issues }, setAppData] = useState(loadAppData)
  const { cache: holidayCache, ensureYear, clearCache } = useHolidayCache()
  const { theme, setTheme } = useTheme()

  // ── Cross-tab sync ──────────────────────────────────────────────────────────

  // Bumped whenever another tab changes settings/records; used as the `key`
  // of both pages below so they remount from the freshly loaded data.
  const [syncVersion, setSyncVersion] = useState(0)

  // Another tab saved/cleared app data: reload it instead of letting this
  // tab's stale snapshot overwrite it on the next save. The `storage` event
  // only fires in *other* tabs, so this tab's own saves never trigger it.
  // Holiday-cache writes are ignored (affectedAppData returns all false), so
  // another tab merely downloading holiday data never resets this tab's forms.
  useEffect(() => {
    function handleStorage(e) {
      const affected = affectedAppData(e.key)
      if (!affected.settings && !affected.records) return
      setAppData(loadAppData())
      setSyncVersion(v => v + 1)
    }
    window.addEventListener('storage', handleStorage)
    return () => window.removeEventListener('storage', handleStorage)
  }, [])

  // ── Saving ──────────────────────────────────────────────────────────────────

  const [saveFailed, setSaveFailed] = useState(false)

  // Storage can refuse a write (full or blocked). Every handler below saves
  // first and only updates state if that worked, so the screen never shows a
  // change that would be gone after a reload. Returns whether it was saved.
  // Never call this inside a state updater: React would rethrow the error
  // while rendering and take down the whole app.
  const trySave = useCallback((write) => {
    try {
      write()
    } catch {
      setSaveFailed(true)
      return false
    }
    setSaveFailed(false)
    return true
  }, [])

  // ── Settings ────────────────────────────────────────────────────────────────

  const handleSaveSettings = useCallback((newSettings) => {
    if (!trySave(() => saveSettings(newSettings))) return
    setAppData(prev => ({ ...prev, settings: newSettings }))
    setPage('main')
  }, [trySave])

  // ── Records ─────────────────────────────────────────────────────────────────

  // Each returns whether the change was saved.
  const commitRecords = useCallback((next) => {
    if (!trySave(() => saveRecords(next))) return false
    setAppData(prev => ({ ...prev, records: next }))
    return true
  }, [trySave])

  const handleAddRecord = useCallback((record) => {
    const newRecord = { id: uuidv4(), ...record }
    return commitRecords(
      [...records, newRecord].sort((a, b) => a.startDate.localeCompare(b.startDate))
    )
  }, [records, commitRecords])

  const handleUpdateRecord = useCallback((id, updates) => {
    return commitRecords(
      records
        .map(r => r.id === id ? { ...r, ...updates } : r)
        .sort((a, b) => a.startDate.localeCompare(b.startDate))
    )
  }, [records, commitRecords])

  const handleDeleteRecord = useCallback((id) => {
    return commitRecords(records.filter(r => r.id !== id))
  }, [records, commitRecords])

  // ── Resignation reset ──────────────────────────────────────────────────────

  const handleResign = useCallback(() => {
    clearAll()
    // Deliberately no saveSettings/saveRecords call here (unlike every handler
    // above) -- the point is for both localStorage keys to stay removed.
    // Doesn't touch the holiday cache: its storage keys use a different
    // prefix and a resignation reset has nothing to do with holiday data.
    setAppData({ settings: { ...DEFAULT_SETTINGS, customRules: [] }, records: [], issues: null })
    setPage('main')
  }, [])

  // ── Settings page "清除所有本機資料" ────────────────────────────────────────

  const handleClearAllData = useCallback(() => {
    clearAll()
    clearCache()
    setTheme('system')
    setAppData({ settings: { ...DEFAULT_SETTINGS, customRules: [] }, records: [], issues: null })
    setPage('main')
  }, [clearCache, setTheme])

  // ── Restore from a backup file ──────────────────────────────────────────────

  const handleRestore = useCallback((backup) => {
    if (!trySave(() => saveAppData(backup.settings, backup.records))) return
    setAppData({ settings: backup.settings, records: backup.records, issues: null })
    setSyncVersion(v => v + 1)
    setPage('main')
  }, [trySave])

  // ── Render ──────────────────────────────────────────────────────────────────

  if (issues) {
    return (
      <DataIssueScreen
        issues={issues}
        validRecordCount={records.length}
        onContinue={() => {
          saveAppData(settings, records)
          setAppData({ settings, records, issues: null })
        }}
        onCleared={() => setAppData(loadAppData())}
      />
    )
  }

  return (
    <div className="min-h-screen bg-page flex flex-col">
      {/* Top navigation */}
      <header className="bg-page/90 backdrop-blur-sm border-b border-line sticky top-0 z-10">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            {/* Same emoji as public/favicon.svg */}
            <span aria-hidden="true" className="text-2xl leading-none">🌴</span>
            <span className="font-display font-black text-strong text-lg tracking-wide">
              特休計算機
            </span>
          </div>
          <nav className="flex gap-1">
            <NavButton
              active={page === 'main'}
              onClick={() => setPage('main')}
            >
              首頁
            </NavButton>
            <NavButton
              active={page === 'settings'}
              onClick={() => setPage('settings')}
            >
              設定
            </NavButton>
          </nav>
        </div>
        {/* Inside the sticky header so it is visible wherever the user scrolled. */}
        {saveFailed && (
          <div role="alert" className="bg-danger-subtle border-t border-danger-border">
            <div className="max-w-5xl mx-auto px-4 sm:px-6 py-2 flex items-center justify-between gap-3 text-sm text-danger">
              <p>儲存失敗，這次變更未儲存。請檢查瀏覽器的儲存空間與權限後再試一次。</p>
              <button
                onClick={() => setSaveFailed(false)}
                className="shrink-0 px-2 py-1 font-medium rounded-md hover:underline"
              >
                關閉
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Page content */}
      <main className="flex-1 max-w-5xl mx-auto w-full px-4 sm:px-6 py-6 sm:py-8">
        {/* key={syncVersion}: remount after another tab changes data.
            Settings only seeds its form state from `settings` at mount, so
            without a remount it would show this tab's stale, now-locked form.
            MainPage/LeaveForm could be mid-edit on a record another tab just
            deleted; merely clearing editingRecord would leave its values in
            an "add" form (see handleSelectPeriod in MainPage.jsx), so a
            remount -- like reloading the page -- is the consistent fix. */}
        {page === 'main' ? (
          <MainPage
            key={syncVersion}
            settings={settings}
            records={records}
            holidayCache={holidayCache}
            ensureYear={ensureYear}
            onAddRecord={handleAddRecord}
            onUpdateRecord={handleUpdateRecord}
            onDeleteRecord={handleDeleteRecord}
            onGoToSettings={() => setPage('settings')}
          />
        ) : (
          <Settings
            key={syncVersion}
            settings={settings}
            records={records}
            holidayCache={holidayCache}
            theme={theme}
            onThemeChange={setTheme}
            onSave={handleSaveSettings}
            onCancel={() => setPage('main')}
            onResign={handleResign}
            onRestore={handleRestore}
            onClearHolidayCache={clearCache}
            onClearAllData={handleClearAllData}
          />
        )}
      </main>

      <Footer />
    </div>
  )
}

function NavButton({ active, onClick, children }) {
  return (
    <button
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`px-3 py-1.5 rounded-md text-sm transition-colors ${
        active
          ? 'text-strong font-semibold underline decoration-2 decoration-accent underline-offset-[6px]'
          : 'text-secondary hover:text-strong hover:bg-surface-muted'
      }`}
    >
      {children}
    </button>
  )
}

function FooterLink({ href, children }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="underline hover:text-secondary"
    >
      {children}
    </a>
  )
}

function Footer() {
  const buildDate = import.meta.env.VITE_BUILD_DATE || null

  return (
    <footer className="border-t border-line mt-10">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 text-xs leading-relaxed text-muted space-y-1">
        {buildDate && (
          <p>最後更新：{buildDate}</p>
        )}
        <p>
          本網頁依據最後更新日當時最新的中華民國勞動基準法設計，若與現行法規有任何落差，請以最新相關法規為準。
        </p>
        <p>
          本網站以 MIT 授權，原始碼請見{' '}
          <FooterLink href="https://github.com/corytu/annual-leave-calculator">GitHub</FooterLink>
        </p>
        <p>
          國定假日資料：行政院人事行政總處
          <FooterLink href="https://data.gov.tw/dataset/14718">「中華民國政府行政機關辦公日曆表」</FooterLink>
          ，經{' '}
          <FooterLink href="https://github.com/ruyut/TaiwanCalendar">ruyut/TaiwanCalendar</FooterLink>
          {' '}整理（
          <FooterLink href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</FooterLink>
          ）
        </p>
        <p>
          <FooterLink href={`${import.meta.env.BASE_URL}third-party-licenses.md`}>第三方套件授權</FooterLink>
        </p>
      </div>
    </footer>
  )
}
