import RecoveryScreen from './RecoveryScreen.jsx'

/**
 * Shown instead of the app when part of the stored data is unusable, so that
 * the user decides what happens to it before any save can overwrite it.
 */
export default function DataIssueScreen({ issues, validRecordCount, onContinue, onCleared }) {
  const { settingsUnreadable, recordsUnreadable, skippedRecords } = issues
  const recordsLabel = recordsUnreadable ? '休假記錄' : skippedRecords > 0 ? `${skippedRecords} 筆記錄` : null
  const lost = [settingsUnreadable && '設定', recordsLabel].filter(Boolean).join('與')

  function handleContinue() {
    if (!window.confirm(`無法讀取的${lost}將永久移除。請確認已下載備份，是否繼續？`)) return
    onContinue()
  }

  return (
    <RecoveryScreen
      title="部分本機資料無法讀取"
      primaryLabel="略過無法讀取的資料並繼續"
      onPrimary={handleContinue}
      onCleared={onCleared}
    >
      <ul className="list-disc list-inside">
        {settingsUnreadable && <li>設定無法讀取，繼續後需重新設定到職日與特休規則。</li>}
        {recordsUnreadable && <li>休假記錄無法讀取。</li>}
        {skippedRecords > 0 && <li>有 {skippedRecords} 筆休假記錄無法讀取。</li>}
        {validRecordCount > 0 && <li>其餘 {validRecordCount} 筆休假記錄會保留。</li>}
      </ul>
      <p>資料尚未變更。請先下載備份，再選擇如何處理。</p>
    </RecoveryScreen>
  )
}
