import { test, expect } from '@playwright/test'
import { freezeTime, seedAppStorage, mockHolidayCdn } from './helpers.js'

const THEME_KEY = 'leaveCalculator_theme'
const PAGE_COLOR = { light: 'rgb(238, 240, 242)', dark: 'rgb(20, 23, 27)' }
const META_COLOR = { light: '#eef0f2', dark: '#14171b' }

const BASE_SETTINGS = {
  onboardDate: '2024-06-15',
  ruleType: 'labor',
  customRules: [],
  allowCarryover: false,
}

const settingsTab = (page) => page.getByRole('button', { name: '設定', exact: true })
const option = (page, name) => page.getByRole('radio', { name })
// The radio itself is visually hidden; click its label like a user would.
const choose = (page, name) => page.getByRole('group', { name: '外觀' }).getByText(name).click()
const storedTheme = (page) => page.evaluate((key) => window.localStorage.getItem(key), THEME_KEY)

async function expectTheme(page, theme) {
  await expect(page.locator('body')).toHaveCSS('background-color', PAGE_COLOR[theme])
  await expect(page.locator('html')).toHaveCSS('color-scheme', theme)
  // The color the browser would actually use: the first meta whose media matches.
  await expect.poll(() => page.evaluate(() =>
    [...document.querySelectorAll('meta[name="theme-color"]')]
      .find((m) => window.matchMedia(m.media).matches)?.content
  )).toBe(META_COLOR[theme])
}

test.describe('外觀設定', () => {
  test.beforeEach(async ({ page }) => {
    await freezeTime(page)
    await mockHolidayCdn(page)
  })

  test('預設跟隨系統，系統切換時即時更新', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.goto('/')
    await expectTheme(page, 'dark')

    await page.emulateMedia({ colorScheme: 'light' })
    await expectTheme(page, 'light')

    await settingsTab(page).click()
    await expect(option(page, '跟隨系統')).toBeChecked()
  })

  for (const { os, name, theme } of [
    { os: 'light', name: '深色', theme: 'dark' },
    { os: 'dark', name: '淺色', theme: 'light' },
  ]) {
    test(`系統為 ${os} 時選擇${name}，立即套用且重新整理後保留；可改回跟隨系統`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: os })
      await page.goto('/')
      await settingsTab(page).click()
      await choose(page, name)
      await expectTheme(page, theme)

      await page.reload()
      await expectTheme(page, theme)
      await settingsTab(page).click()
      await expect(option(page, name)).toBeChecked()

      await choose(page, '跟隨系統')
      await expectTheme(page, os)
      expect(await storedTheme(page)).toBeNull()
    })
  }

  test('主程式載入前就已套用儲存的外觀，避免閃爍', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' })
    await page.goto('/')
    await settingsTab(page).click()
    await choose(page, '深色')

    // Without the bundle only the inline script in index.html can do this.
    await page.route('**/assets/*.js', (route) => route.abort())
    await page.reload()
    await expect(page.locator('#root')).toBeEmpty()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  })

  test('另一分頁變更外觀會同步，且不會清掉填到一半的表單', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' })
    await page.goto('/')
    await settingsTab(page).click()
    await page.locator('input[type="date"]').fill('2024-06-15')

    const other = await page.context().newPage()
    await freezeTime(other)
    await mockHolidayCdn(other)
    await other.goto('/')
    await settingsTab(other).click()
    await choose(other, '深色')

    await expectTheme(page, 'dark')
    await expect(option(page, '深色')).toBeChecked()
    await expect(page.locator('input[type="date"]')).toHaveValue('2024-06-15')
  })

  test('設定鎖定後仍可用鍵盤切換；離職重來保留外觀，清除所有本機資料則重設', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' })
    await seedAppStorage(page, { settings: BASE_SETTINGS })
    await page.goto('/')
    await settingsTab(page).click()
    await expect(page.locator('input[type="date"]')).toBeDisabled()

    await option(page, '跟隨系統').focus()
    await page.keyboard.press('ArrowRight')
    await expect(option(page, '淺色')).toBeChecked()
    await page.keyboard.press('ArrowRight')
    await expect(option(page, '深色')).toBeChecked()
    await expectTheme(page, 'dark')

    await page.getByRole('button', { name: '離職重來' }).click()
    await page.getByRole('button', { name: '確定', exact: true }).click()
    await page.getByRole('button', { name: '確定清空' }).click()
    await expect(page.getByRole('heading', { name: '尚未設定到職日' })).toBeVisible()
    await expectTheme(page, 'dark')

    // Clear the holiday cache too, so the saved theme is the only data left.
    await settingsTab(page).click()
    await page.getByRole('button', { name: '清除國定假日快取' }).click()
    await page.getByRole('button', { name: '確定清空' }).click()
    await page.getByRole('button', { name: '清除所有本機資料' }).click()
    await page.getByRole('button', { name: '確定清空' }).click()
    await expectTheme(page, 'light')
    expect(await storedTheme(page)).toBeNull()

    await settingsTab(page).click()
    await expect(option(page, '跟隨系統')).toBeChecked()
    await expect(page.getByRole('button', { name: '清除所有本機資料' })).toBeDisabled()
  })
})
