import { Component } from 'react'
import { clearAll } from '../utils/storage.js'
import { downloadBackup } from '../utils/backup.js'

export default class ErrorBoundary extends Component {
  state = { hasError: false, clearFailed: false, backupFailed: false }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  retry = () => {
    // Remount App so its state initializers read the latest local data.
    this.setState({ hasError: false, clearFailed: false, backupFailed: false })
  }

  backup = () => {
    try {
      downloadBackup()
      this.setState({ backupFailed: false })
    } catch {
      this.setState({ backupFailed: true })
    }
  }

  clearData = () => {
    if (!window.confirm('確定要清除本機的特休設定與所有休假記錄嗎？此操作無法復原。')) return
    try {
      clearAll()
    } catch {
      this.setState({ clearFailed: true })
      return
    }
    this.retry()
  }

  render() {
    if (!this.state.hasError) return this.props.children

    return (
      <main className="max-w-lg mx-auto mt-16 px-5 py-6 bg-surface rounded-2xl border border-line space-y-5">
        <div role="alert" className="space-y-2">
          <h1 className="font-display font-bold text-strong text-lg">特休計算機無法顯示</h1>
          <p className="text-sm text-body">
            請先重試，這不會清除資料。可能是剛才的變更無法儲存，或本機資料損毀。清除前請先下載備份。
          </p>
          {this.state.backupFailed && (
            <p className="text-sm text-danger">無法讀取本機資料，請檢查瀏覽器的儲存權限。</p>
          )}
          {this.state.clearFailed && (
            <p className="text-sm text-danger">無法清除本機資料，請檢查瀏覽器的儲存權限。</p>
          )}
        </div>
        <div className="flex flex-wrap gap-3">
          <button
            onClick={this.retry}
            className="px-4 py-2 bg-accent-fill text-on-accent text-sm font-medium rounded-md hover:bg-accent-fill-hover"
          >
            重試
          </button>
          <button
            onClick={this.backup}
            className="px-4 py-2 text-accent text-sm font-medium rounded-md border border-accent-soft hover:bg-accent-subtle"
          >
            下載備份
          </button>
          <button
            onClick={this.clearData}
            className="px-4 py-2 text-danger text-sm font-medium rounded-md border border-danger-border hover:bg-danger-subtle"
          >
            清除設定與休假記錄
          </button>
        </div>
      </main>
    )
  }
}
