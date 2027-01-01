import { readFile } from 'node:fs/promises'
import { test, expect } from '@playwright/test'
import { freezeTime, mockHolidayCdn, seedAppStorage } from './helpers.js'

const SETTINGS = { onboardDate: '2024-06-15' }
const VALID_RECORD = { id: 'r1', startDate: '2025-06-20', days: 2 }

const stored = (page, key) => page.evaluate((k) => localStorage.getItem(`leaveCalculator_${k}`), key)

async function downloadBackup(page) {
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: '下載備份' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('annual-leave-backup-2025-06-15.json')
  const path = await download.path()
  return { path, backup: JSON.parse(await readFile(path, 'utf8')) }
}

test.beforeEach(async ({ page }) => {
  await freezeTime(page)
  await mockHolidayCdn(page)
})

test.describe('渲染錯誤', () => {
  // Bad stored data is caught at load time, so stand in for an unknown bug by
  // making the period ledger's records.reduce() throw while the flag is set.
  const setBroken = (page, broken) => page.evaluate((b) => { window.breakLedger = b }, broken)

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.breakLedger = true
      const original = Array.prototype.reduce
      Array.prototype.reduce = function (...args) {
        if (window.breakLedger && this[0]?.startDate) throw new Error('simulated render bug')
        return original.apply(this, args)
      }
    })
    await seedAppStorage(page, { settings: SETTINGS, records: [VALID_RECORD] })
    await page.goto('/')
    await expect(page.getByRole('alert')).toContainText('特休計算機無法顯示')
  })

  test('重試不會清除資料', async ({ page }) => {
    await page.getByRole('button', { name: '重試' }).click()
    await expect(page.getByRole('alert')).toContainText('特休計算機無法顯示')

    await setBroken(page, false)
    await page.getByRole('button', { name: '重試' }).click()
    await expect(page.getByTestId('summary-taken')).toContainText('2')
  })

  test('取消保留資料，確認後只清除設定與休假記錄', async ({ page }) => {
    const clear = page.getByRole('button', { name: '清除設定與休假記錄' })
    await page.evaluate(() => localStorage.setItem('leaveCalculator_theme', 'dark'))
    page.once('dialog', dialog => dialog.dismiss())
    await clear.click()
    await expect(clear).toBeVisible()
    expect(JSON.parse(await stored(page, 'records'))).toEqual([VALID_RECORD])
    expect(JSON.parse(await stored(page, 'settings'))).toEqual(SETTINGS)

    page.once('dialog', dialog => dialog.accept())
    await clear.click()
    await expect(page.getByRole('heading', { name: '尚未設定到職日' })).toBeVisible()
    expect(await stored(page, 'settings')).toBeNull()
    expect(await stored(page, 'records')).toBeNull()
    expect(await stored(page, 'theme')).toBe('dark')
  })

  test('下載的備份在清除後可從設定頁還原', async ({ page }) => {
    const { path, backup } = await downloadBackup(page)
    expect(backup).toMatchObject({ schemaVersion: 1, settings: SETTINGS, records: [VALID_RECORD] })
    await expect(page.getByRole('alert')).toBeVisible()

    await setBroken(page, false)
    page.once('dialog', dialog => dialog.accept())
    await page.getByRole('button', { name: '清除設定與休假記錄' }).click()
    await page.getByRole('button', { name: '前往設定' }).click()
    await page.locator('input[type="file"]').setInputFiles(path)
    await page.getByRole('button', { name: '確定還原' }).click()
    await expect(page.getByTestId('summary-taken')).toContainText('2')
  })
})

test.describe('本機資料無法讀取', () => {
  test('部分記錄損毀：可下載原始資料，略過後保留有效記錄', async ({ page }) => {
    const records = [null, VALID_RECORD, { id: 'r2', days: 1 }]
    await seedAppStorage(page, { settings: SETTINGS, records })
    await page.goto('/')
    await expect(page.getByRole('alert')).toContainText('有 2 筆休假記錄無法讀取')
    await expect(page.getByRole('alert')).toContainText('其餘 1 筆休假記錄會保留')

    expect((await downloadBackup(page)).backup.records).toEqual(records)

    const proceed = page.getByRole('button', { name: '略過無法讀取的資料並繼續' })
    page.once('dialog', dialog => dialog.dismiss())
    await proceed.click()
    await expect(proceed).toBeVisible()
    expect(JSON.parse(await stored(page, 'records'))).toEqual(records)

    page.once('dialog', dialog => dialog.accept())
    await proceed.click()
    await expect(page.getByTestId('summary-taken')).toContainText('2')
    expect(JSON.parse(await stored(page, 'records'))).toEqual([VALID_RECORD])
  })

  test('設定損毀：重新設定到職日後，原有記錄仍在', async ({ page }) => {
    await seedAppStorage(page, { settings: 'broken', records: [VALID_RECORD] })
    await page.goto('/')
    await expect(page.getByRole('alert')).toContainText('設定無法讀取')
    page.once('dialog', dialog => dialog.accept())
    await page.getByRole('button', { name: '略過無法讀取的資料並繼續' }).click()

    await page.getByRole('button', { name: '前往設定' }).click()
    await page.locator('input[type="date"]').fill('2024-06-15')
    await page.getByRole('button', { name: '儲存設定' }).click()
    await expect(page.getByTestId('summary-taken')).toContainText('2')
  })

  test('休假記錄不是清單時顯示復原畫面，而不是渲染錯誤', async ({ page }) => {
    await seedAppStorage(page, { settings: SETTINGS, records: {} })
    await page.goto('/')
    await expect(page.getByRole('alert')).toContainText('部分本機資料無法讀取')
    await expect(page.getByRole('alert')).toContainText('休假記錄無法讀取')
  })
})
