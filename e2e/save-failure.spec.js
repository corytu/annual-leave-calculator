import { test, expect } from '@playwright/test'
import { freezeTime, mockHolidayCdn, seedAppStorage } from './helpers.js'

const SETTINGS = { onboardDate: '2024-06-15', ruleType: 'labor', customRules: [], allowCarryover: false }
const RECORDS = [{ id: 'r1', startDate: '2025-06-20', days: 2 }]

const setStorageFull = (page, full) => page.evaluate((isFull) => {
  window.originalSetItem ??= Storage.prototype.setItem
  Storage.prototype.setItem = isFull
    ? () => { throw new DOMException('full', 'QuotaExceededError') }
    : window.originalSetItem
}, full)
const storedRecords = (page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('leaveCalculator_records')))

test.describe('儲存失敗', () => {
  test.beforeEach(async ({ page }) => {
    await freezeTime(page)
    await mockHolidayCdn(page)
  })

  test('新增失敗時保留輸入內容與原有記錄，恢復後可直接重試', async ({ page }) => {
    await seedAppStorage(page, { settings: SETTINGS, records: RECORDS })
    await page.goto('/')
    await setStorageFull(page, true)

    await page.locator('input[type="date"]').fill('2025-07-01')
    await page.getByRole('button', { name: '3天', exact: true }).click()
    await page.getByRole('button', { name: '新增', exact: true }).click()

    await expect(page.getByRole('alert')).toContainText('儲存失敗，這次變更未儲存')
    await expect(page.getByTestId('summary-taken')).toContainText('2')
    await expect(page.locator('input[type="date"]')).toHaveValue('2025-07-01')
    await expect(page.locator('input[type="number"]')).toHaveValue('3')
    expect(await storedRecords(page)).toEqual(RECORDS)

    await setStorageFull(page, false)
    await page.getByRole('button', { name: '新增', exact: true }).click()
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(page.getByTestId('summary-taken')).toContainText('5')
    await expect(page.locator('input[type="date"]')).toHaveValue('')
  })

  test('儲存設定失敗時停留在設定頁並保留輸入內容', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: '前往設定' }).click()
    await setStorageFull(page, true)
    await page.locator('input[type="date"]').fill('2024-06-15')
    await page.getByRole('button', { name: '儲存設定' }).click()

    await expect(page.getByRole('alert')).toContainText('儲存失敗')
    await expect(page.locator('input[type="date"]')).toHaveValue('2024-06-15')
    await expect(page.locator('input[type="date"]')).toBeEnabled()
  })
})
