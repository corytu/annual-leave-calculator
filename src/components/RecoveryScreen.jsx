import { useState } from 'react'
import { clearAll } from '../utils/storage.js'
import { downloadBackup } from '../utils/backup.js'

/**
 * Full-page fallback for when the app can't be shown as usual. Always offers
 * a backup download and a confirmed reset next to the caller's own way out.
 *
 * `onPrimary` may throw to report that storage couldn't be written.
 */
export default function RecoveryScreen({ title, children, primaryLabel, onPrimary, onCleared }) {
  const [error, setError] = useState(null)

  function attempt(action, failureMessage) {
    setError(null)
    try {
      action()
      return true
    } catch {
      setError(failureMessage)
      return false
    }
  }

  function handleClear() {
    if (!window.confirm('確定要清除本機的特休設定與所有休假記錄嗎？此操作無法復原。')) return
    if (attempt(clearAll, '無法清除本機資料，請檢查瀏覽器的儲存權限。')) onCleared()
  }

  return (
    <main className="max-w-lg mx-4 sm:mx-auto mt-16 px-5 py-6 bg-surface rounded-2xl border border-line space-y-5">
      <div role="alert" className="space-y-2">
        <h1 className="font-display font-bold text-strong text-lg">{title}</h1>
        <div className="text-sm text-body space-y-2">{children}</div>
        {error && <p className="text-sm text-danger">{error}</p>}
      </div>
      <div className="flex flex-wrap gap-3">
        <button
          onClick={() => attempt(onPrimary, '無法儲存變更，請檢查瀏覽器的儲存空間與權限。')}
          className="px-4 py-2 bg-accent-fill text-on-accent text-sm font-medium rounded-md hover:bg-accent-fill-hover"
        >
          {primaryLabel}
        </button>
        <button
          onClick={() => attempt(downloadBackup, '無法讀取本機資料，請檢查瀏覽器的儲存權限。')}
          className="px-4 py-2 text-accent text-sm font-medium rounded-md border border-accent-soft hover:bg-accent-subtle"
        >
          下載備份
        </button>
        <button
          onClick={handleClear}
          className="px-4 py-2 text-danger text-sm font-medium rounded-md border border-danger-border hover:bg-danger-subtle"
        >
          清除設定與休假記錄
        </button>
      </div>
    </main>
  )
}
