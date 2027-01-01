import { readFile } from 'node:fs/promises'
import { test, expect } from '@playwright/test'
import { freezeTime, mockHolidayCdn, seedAppStorage } from './helpers.js'

test.beforeEach(async ({ page }) => {
  await freezeTime(page)
  await mockHolidayCdn(page)
  await seedAppStorage(page, {
    settings: { onboardDate: '2024-06-15' },
    records: {}, // Valid JSON, but the period ledger needs an array.
  })
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('特休計算機無法顯示')
})

test('重試會讀取修復後的記錄，不會清除設定', async ({ page }) => {
  await page.evaluate(() => {
    localStorage.setItem('leaveCalculator_records', JSON.stringify([
      { id: 'r1', startDate: '2025-06-20', days: 2 },
    ]))
  })
  await page.getByRole('button', { name: '重試' }).click()
  await expect(page.getByTestId('summary-taken')).toContainText('2')
})

test('取消保留資料，確認後只清除設定與休假記錄', async ({ page }) => {
  const clear = page.getByRole('button', { name: '清除設定與休假記錄' })
  await page.evaluate(() => localStorage.setItem('leaveCalculator_theme', 'dark'))
  page.once('dialog', dialog => dialog.dismiss())
  await clear.click()
  await expect(clear).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('leaveCalculator_records'))).toBe('{}')
  expect(await page.evaluate(() => localStorage.getItem('leaveCalculator_settings'))).toContain('2024-06-15')

  page.once('dialog', dialog => dialog.accept())
  await clear.click()
  await expect(page.getByRole('heading', { name: '尚未設定到職日' })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('leaveCalculator_settings'))).toBeNull()
  expect(await page.evaluate(() => localStorage.getItem('leaveCalculator_records'))).toBeNull()
  expect(await page.evaluate(() => localStorage.getItem('leaveCalculator_theme'))).toBe('dark')
})

test('資料損毀時仍可下載備份，內容與儲存的資料一致', async ({ page }) => {
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: '下載備份' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('annual-leave-backup-2025-06-15.json')
  expect(JSON.parse(await readFile(await download.path(), 'utf8'))).toMatchObject({
    app: 'annual-leave-calculator',
    schemaVersion: 1,
    settings: { onboardDate: '2024-06-15' },
    records: {},
  })
  // Downloading changes nothing: still on the recovery screen with data intact.
  await expect(page.getByRole('alert')).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('leaveCalculator_records'))).toBe('{}')
})
