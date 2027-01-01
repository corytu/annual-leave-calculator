import { test, expect } from '@playwright/test'
import { freezeTime, mockHolidayCdn, seedAppStorage } from './helpers.js'

const SETTINGS = { onboardDate: '2024-06-15', ruleType: 'labor', customRules: [], allowCarryover: false }

const backupFile = (overrides = {}) => ({
  name: 'backup.json',
  mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify({
    app: 'annual-leave-calculator',
    schemaVersion: 1,
    exportedAt: '2025-06-01T00:00:00.000Z',
    settings: { ...SETTINGS, onboardDate: '2023-06-15' },
    records: [{ id: 'b1', startDate: '2025-06-18', days: 3 }],
    ...overrides,
  })),
})
const openSettings = (page) => page.getByRole('button', { name: '設定', exact: true }).click()
const readStorage = (page) => page.evaluate(() => ({
  settings: localStorage.getItem('leaveCalculator_settings'),
  records: localStorage.getItem('leaveCalculator_records'),
}))

test.describe('匯出／還原備份', () => {
  test.beforeEach(async ({ page }) => {
    await freezeTime(page)
    await mockHolidayCdn(page)
  })

  test('匯出後清除所有資料，再還原會得到相同結果', async ({ page }) => {
    await page.goto('/')
    await openSettings(page)
    await expect(page.getByRole('button', { name: '匯出備份' })).toBeDisabled()
    await page.locator('input[type="date"]').fill('2024-06-15')
    await page.getByRole('button', { name: '儲存設定' }).click()
    await page.locator('input[type="date"]').fill('2025-06-20')
    await page.getByRole('button', { name: '2天', exact: true }).click()
    await page.getByRole('button', { name: '新增', exact: true }).click()
    await expect(page.getByTestId('summary-taken')).toContainText('2')
    const before = await readStorage(page)

    await openSettings(page)
    await page.getByRole('button', { name: '清除所有本機資料' }).click()
    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: '匯出備份' }).last().click() // the one in the dialog
    const path = await (await downloadPromise).path()
    await page.getByRole('button', { name: '確定清空' }).click()
    await expect(page.getByRole('heading', { name: '尚未設定到職日' })).toBeVisible()

    await openSettings(page)
    await page.locator('input[type="file"]').setInputFiles(path)
    await expect(page.getByText('到職日 2024-06-15，將還原 1 筆休假記錄')).toBeVisible()
    await expect(page.getByText('將取代目前的設定')).toHaveCount(0)
    await page.getByRole('button', { name: '確定還原' }).click()

    await expect(page.getByTestId('summary-taken')).toContainText('2')
    const after = await readStorage(page)
    expect(JSON.parse(after.settings)).toEqual(JSON.parse(before.settings))
    expect(JSON.parse(after.records)).toEqual(JSON.parse(before.records))
  })

  test('已有資料時，取消不變更，確認後取代並同步到其他分頁', async ({ page }) => {
    await seedAppStorage(page, { settings: SETTINGS, records: [{ id: 'r1', startDate: '2025-06-20', days: 1 }] })
    await page.goto('/')
    const other = await page.context().newPage()
    await freezeTime(other)
    await mockHolidayCdn(other)
    await other.goto('/')
    const before = await readStorage(page)

    await openSettings(page)
    await page.locator('input[type="file"]').setInputFiles(backupFile())
    await expect(page.getByText('將取代目前的設定與所有休假記錄')).toBeVisible()
    await page.getByRole('button', { name: '取消' }).click()
    await expect(page.getByRole('button', { name: '確定還原' })).toHaveCount(0)
    expect(await readStorage(page)).toEqual(before)

    await page.locator('input[type="file"]').setInputFiles(backupFile()) // same file again
    await page.getByRole('button', { name: '確定還原' }).click()
    for (const tab of [page, other]) {
      await expect(tab.getByTestId('summary-taken')).toContainText('3')
      await expect(tab.getByText('2025-06-18')).toBeVisible()
      await expect(tab.getByText('2025-06-20')).toHaveCount(0)
    }
  })

  test('無效檔案顯示錯誤，可疑內容顯示提醒，皆不變更現有資料', async ({ page }) => {
    await seedAppStorage(page, { settings: SETTINGS, records: [] })
    await page.goto('/')
    const before = await readStorage(page)
    await openSettings(page)
    const input = page.locator('input[type="file"]')

    await input.setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('nope') })
    await expect(page.getByRole('alert')).toContainText('不是有效的備份檔')
    await input.setInputFiles(backupFile({ schemaVersion: 99 }))
    await expect(page.getByRole('alert')).toContainText('不支援這個備份檔的版本')

    await input.setInputFiles(backupFile({ records: [null, { id: 'b1', startDate: '2025-06-18', days: 50 }] }))
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(page.getByText('另有 1 筆記錄無法讀取，將會略過')).toBeVisible()
    await expect(page.getByText('休假天數超過可用額度')).toBeVisible()
    expect(await readStorage(page)).toEqual(before)
  })

  test('還原時儲存失敗，保留原有資料並顯示訊息', async ({ page }) => {
    await seedAppStorage(page, { settings: SETTINGS, records: [] })
    await page.goto('/')
    const before = await readStorage(page)
    await openSettings(page)
    await page.evaluate(() => {
      const original = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, value) {
        if (key === 'leaveCalculator_records') throw new DOMException('full', 'QuotaExceededError')
        original.call(this, key, value)
      }
    })
    await page.locator('input[type="file"]').setInputFiles(backupFile())
    await page.getByRole('button', { name: '確定還原' }).click()
    await expect(page.getByRole('alert')).toContainText('儲存失敗')
    expect(await readStorage(page)).toEqual(before)
  })

  test('可只用鍵盤開啟檔案選擇並完成還原', async ({ page }) => {
    // Registered up front: Playwright turns on chooser interception
    // asynchronously, and a key press right after would outrun it.
    const chooserPromise = page.waitForEvent('filechooser')
    await page.goto('/')
    await openSettings(page)
    await page.getByRole('radio', { name: '跟隨系統' }).focus()
    await page.keyboard.press('Tab') // 匯出備份 is disabled, so focus skips it
    await expect(page.getByRole('button', { name: '還原備份' })).toBeFocused()
    await page.keyboard.press('Enter')
    await (await chooserPromise).setFiles(backupFile())
    await expect(page.getByRole('button', { name: '取消' }).last()).toBeFocused()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('summary-taken')).toContainText('3')
  })
})
