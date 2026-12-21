import { test, expect } from '@playwright/test'
import { freezeTime, seedAppStorage, zhDayLabel, mockHolidayCdn } from './helpers.js'

// onboard 2024-06-15 + frozen "today" 2025-06-15 -> exactly 12 completed
// months -> current period is 2025-06-15 ~ 2026-06-14, entitled 7 days.
const BASE_SETTINGS = {
  onboardDate: '2024-06-15',
  ruleType: 'labor',
  customRules: [],
  allowCarryover: false,
}

test.describe('月曆互動與請假記錄 CRUD', () => {
  test.beforeEach(async ({ page }) => {
    await freezeTime(page)
    await mockHolidayCdn(page)
    await seedAppStorage(page, { settings: BASE_SETTINGS, records: [] })
    await page.goto('/')
  })

  test('月曆顯示週首標題列（7 欄）且區間外日期不可點擊', async ({ page }) => {
    const weekdays = page.locator('.react-calendar__month-view__weekdays__weekday')
    await expect(weekdays).toHaveCount(7)

    // June 1st 2025 is before the period start (2025-06-15) and should be
    // rendered disabled / out-of-period. Targeted by its accessible name
    // (confirmed via a real Playwright snapshot: react-calendar gives each
    // day tile an aria-label of the full "YYYY年M月D日" date), not by
    // guessing at visible text formatting.
    const juneFirst = page.getByRole('button', { name: zhDayLabel({ year: 2025, month: 6, day: 1 }), exact: true })
    await expect(juneFirst).toHaveClass(/react-calendar__tile--out-of-period/)
    await expect(juneFirst).toHaveCSS('cursor', 'not-allowed')
    await expect(juneFirst).toHaveCSS('pointer-events', 'auto')

    await expect(page.locator('.react-calendar__navigation__prev-button')).toHaveCSS('cursor', 'not-allowed')
    // reverse assertion: the next button is still enabled at this point
    await expect(page.locator('.react-calendar__navigation__next-button')).toHaveCSS('cursor', 'pointer')
  })

  test('點擊月曆日期會帶入表單的開始日期', async ({ page }) => {
    const day20 = page.getByRole('button', { name: zhDayLabel({ year: 2025, month: 6, day: 20 }), exact: true })
    await day20.click()

    await expect(page.locator('input[type="date"]')).toHaveValue('2025-06-20')
  })

  test('新增請假記錄後：清單出現、月曆紅色標記出現、已休天數更新', async ({ page }) => {
    // Fill the date directly rather than clicking the calendar tile here --
    // clicking the tile itself is already covered end to end by the
    // dedicated test above, so this one can focus purely on the CRUD +
    // summary-update behaviour without depending on the calendar too.
    await page.locator('input[type="date"]').fill('2025-06-20')
    await page.getByRole('button', { name: '2天', exact: true }).click()
    await page.getByRole('button', { name: '新增', exact: true }).click()

    await expect(page.getByText('2025-06-20')).toBeVisible()
    await expect(page.getByTestId('summary-taken')).toContainText('2')

    // The calendar tile for the 20th should now show the leave dot.
    const tile20 = page.getByRole('button', { name: zhDayLabel({ year: 2025, month: 6, day: 20 }) + ' 已登記請假', exact: true })
    await expect(tile20.locator('.leave-dot')).toBeVisible()
  })

  test('多天請假記錄跨越週末時：週末不標圓點，週末後的工作日仍標圓點', async ({ page }) => {
    // 2025-06-20 is a Friday. 3 days -> Fri(20), skip Sat(21)/Sun(22), Mon(23), Tue(24).
    await page.locator('input[type="date"]').fill('2025-06-20')
    await page.locator('input[type="number"]').first().fill('3')
    await page.getByRole('button', { name: '新增', exact: true }).click()

    await expect(page.getByText('2025-06-20')).toBeVisible()

    const tile20 = page.getByRole('button', { name: zhDayLabel({ year: 2025, month: 6, day: 20 }) + ' 已登記請假', exact: true })
    const tile21 = page.getByRole('button', { name: zhDayLabel({ year: 2025, month: 6, day: 21 }), exact: true })
    const tile22 = page.getByRole('button', { name: zhDayLabel({ year: 2025, month: 6, day: 22 }), exact: true })
    const tile23 = page.getByRole('button', { name: zhDayLabel({ year: 2025, month: 6, day: 23 }) + ' 已登記請假', exact: true })
    const tile24 = page.getByRole('button', { name: zhDayLabel({ year: 2025, month: 6, day: 24 }) + ' 已登記請假', exact: true })
    // The day right after the last leave day must stay untagged too, so a
    // boundary bug (tagging one day too many) would be caught here.
    const tile25 = page.getByRole('button', { name: zhDayLabel({ year: 2025, month: 6, day: 25 }), exact: true })

    await expect(tile20.locator('.leave-dot')).toBeVisible()
    await expect(tile20.locator('.leave-dot')).toHaveAttribute('aria-hidden', 'true')
    // Assert these plain-named tiles exist, not just that ".leave-dot" is
    // absent -- a mislabeled tile would make the locator itself match
    // nothing, letting the dot-count assertion pass vacuously.
    await expect(tile21).toBeVisible()
    await expect(tile21.locator('.leave-dot')).toHaveCount(0)
    await expect(tile22).toBeVisible()
    await expect(tile22.locator('.leave-dot')).toHaveCount(0)
    await expect(tile23.locator('.leave-dot')).toBeVisible()
    await expect(tile23.locator('.leave-dot')).toHaveAttribute('aria-hidden', 'true')
    await expect(tile24.locator('.leave-dot')).toBeVisible()
    await expect(tile24.locator('.leave-dot')).toHaveAttribute('aria-hidden', 'true')
    await expect(tile25).toBeVisible()
  })

  test('編輯既有記錄：帶入原值、修改後清單與首頁同步更新', async ({ page }) => {
    await seedAppStorage(page, {
      settings: BASE_SETTINGS,
      records: [{ id: 'r1', startDate: '2025-06-20', days: 2 }],
    })
    await page.reload()

    await page.getByRole('button', { name: '編輯' }).click()
    await expect(page.locator('input[type="date"]')).toHaveValue('2025-06-20')
    await expect(page.locator('input[type="number"]').first()).toHaveValue('2')

    await page.locator('input[type="number"]').first().fill('3')
    await page.getByRole('button', { name: '儲存變更' }).click()

    await expect(page.getByTestId('record-days')).toContainText('3 天')
    await expect(page.getByTestId('summary-taken')).toContainText('3')
  })

  test('刪除記錄：清單移除、月曆紅色標記消失、天數回復', async ({ page }) => {
    await seedAppStorage(page, {
      settings: BASE_SETTINGS,
      records: [{ id: 'r1', startDate: '2025-06-20', days: 2 }],
    })
    await page.reload()

    const tile20 = page.getByRole('button', { name: zhDayLabel({ year: 2025, month: 6, day: 20 }) + ' 已登記請假', exact: true })
    await expect(tile20).toBeVisible()

    await page.getByRole('button', { name: '刪除' }).click()

    await expect(page.getByText('本週年度尚無請假記錄')).toBeVisible()
    await expect(page.getByTestId('summary-taken')).toContainText('0')
    await expect(page.getByRole('button', { name: /已登記請假/ })).toHaveCount(0)
    await expect(page.getByRole('button', { name: zhDayLabel({ year: 2025, month: 6, day: 20 }), exact: true })).toBeVisible()
  })

  test('日期超出當前週期範圍時顯示錯誤，不允許送出', async ({ page }) => {
    // 2025-06-01 is before periodStart (2025-06-15).
    const dateInput = page.locator('input[type="date"]')
    await dateInput.fill('2025-06-01')
    await dateInput.blur()

    await expect(page.getByText('日期必須在本週年度範圍內', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '新增', exact: true })).toBeDisabled()
    await expect(page.getByText('本週年度尚無請假記錄')).toBeVisible()
  })

  test('天數超出本期額度上限時顯示錯誤，不允許送出', async ({ page }) => {
    // Current period entitlement is 7 days (12mo milestone); allowCarryover is
    // false, so the overspend guard is exactly the period's own entitlement.
    await page.locator('input[type="date"]').fill('2025-06-20')
    const daysInput = page.locator('input[type="number"]').first()
    await daysInput.fill('11')
    await daysInput.blur()

    await expect(page.getByText('這筆請假超支可用額度上限，請確認天數是否正確', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '新增', exact: true })).toBeDisabled()
    await expect(page.getByText('本週年度尚無請假記錄')).toBeVisible()
  })

  test('天數輸入合法值但未 blur，仍可直接點新增送出（disabled 不看 touched，只看實際是否阻擋，B1）', async ({ page }) => {
    await page.locator('input[type="date"]').fill('2025-06-20')
    await page.locator('input[type="number"]').first().fill('2')
    // Deliberately no blur on the days input before clicking submit.
    await page.getByRole('button', { name: '新增', exact: true }).click()

    await expect(page.getByText('2025-06-20')).toBeVisible()
    await expect(page.getByTestId('summary-taken')).toContainText('2')
  })

  test('初次進入表單時無警示文字，但新增按鈕已是 disabled（尚未輸入必填欄位）', async ({ page }) => {
    await expect(page.getByRole('button', { name: '新增', exact: true })).toBeDisabled()
    await expect(page.getByText('請選擇請假開始日期')).toHaveCount(0)
    await expect(page.getByText('請輸入天數')).toHaveCount(0)
  })

  test('日期欄位留空但已 blur 過時，顯示「請選擇請假開始日期」', async ({ page }) => {
    const dateInput = page.locator('input[type="date"]')
    await dateInput.focus()
    await dateInput.blur()

    await expect(page.getByText('請選擇請假開始日期', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '新增', exact: true })).toBeDisabled()
  })

  test('天數非 0.25 倍數時顯示錯誤', async ({ page }) => {
    await page.locator('input[type="date"]').fill('2025-06-20')
    const daysInput = page.locator('input[type="number"]').first()
    await daysInput.fill('1.1')
    await daysInput.blur()

    await expect(page.getByText('天數最小單位為 0.25（2 小時）', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '新增', exact: true })).toBeDisabled()
  })

  test('只透過點月曆選日期就能觸發超支警示（W16：任一相關欄位 touched 即可，回歸測試）', async ({ page }) => {
    // Seed a record that uses up the entire period's 7-day entitlement, so
    // any newly selected date with the default days value (1) is guaranteed
    // to overspend. 2025-06-16(Mon) + 7 weekday-only days occupies
    // 16,17,18,19,20,23,24 -- 2025-06-30 stays free of it.
    await seedAppStorage(page, {
      settings: BASE_SETTINGS,
      records: [{ id: 'r1', startDate: '2025-06-16', days: 7 }],
    })
    await page.reload()

    // Deliberately never touch the date/days inputs directly -- only the
    // calendar tile is clicked, so `days` is never touched either.
    const day30 = page.getByRole('button', { name: zhDayLabel({ year: 2025, month: 6, day: 30 }), exact: true })
    await day30.click()

    await expect(page.getByText('這筆請假超支可用額度上限，請確認天數是否正確', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '新增', exact: true })).toBeDisabled()
  })

  test('刪除既有記錄後，超支警示自動解除（不需要重新操作表單欄位，驗證 useMemo 依賴 allRecords）', async ({ page }) => {
    await seedAppStorage(page, {
      settings: BASE_SETTINGS,
      records: [{ id: 'r1', startDate: '2025-06-16', days: 5 }],
    })
    await page.reload()

    const day30 = page.getByRole('button', { name: zhDayLabel({ year: 2025, month: 6, day: 30 }), exact: true })
    await day30.click()
    const daysInput = page.locator('input[type="number"]').first()
    await daysInput.fill('3')
    await daysInput.blur()

    await expect(page.getByText('這筆請假超支可用額度上限，請確認天數是否正確', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '新增', exact: true })).toBeDisabled()

    await page.getByRole('button', { name: '刪除' }).click()

    await expect(page.getByText('這筆請假超支可用額度上限，請確認天數是否正確')).toHaveCount(0)
    await expect(page.getByRole('button', { name: '新增', exact: true })).toBeEnabled()
  })

  test('天數輸入框：清空欄位不會被強制填回 0，且沒有 max 屬性 (#30)', async ({ page }) => {
    const daysInput = page.locator('input[type="number"]').first()
    await daysInput.fill('3')
    await daysInput.fill('')

    await expect(daysInput).toHaveValue('')
    // No max attribute on purpose: the real per-record ceiling is dynamic
    // (carry-in + this period's entitlement + the next period's advance),
    // not a fixed number (#30).
    await expect(daysInput).not.toHaveAttribute('max')
  })

  test('天數輸入框：可以逐字元打出完整的小數（不會在打出小數點時被吃掉）', async ({ page }) => {
    const daysInput = page.locator('input[type="number"]').first()
    await daysInput.fill('')
    await daysInput.pressSequentially('4.75')

    await expect(daysInput).toHaveValue('4.75')
  })

  test('超過 30 天的請假可以新增 (#30)', async ({ page }) => {
    // Override the default beforeEach seeding with an onboard date old
    // enough for entitlement to have plateaued at 30 days/period with
    // carryover enabled, so a single record can legitimately exceed 30 days.
    // asOf (frozen "today" 2025-06-15) falls in milestone 300's period
    // (2025-01-01 ~ 2025-12-31), entitled 30 days.
    await seedAppStorage(page, {
      settings: { ...BASE_SETTINGS, onboardDate: '2000-01-01', allowCarryover: true },
      records: [],
    })
    await page.reload()

    await page.locator('input[type="date"]').fill('2025-06-01')
    await page.locator('input[type="number"]').first().fill('45')
    await page.getByRole('button', { name: '新增', exact: true }).click()

    await expect(page.getByText('2025-06-01')).toBeVisible()
    await expect(page.getByTestId('summary-taken')).toContainText('45')
  })

  test('月曆說明反映國定假日資料狀態', async ({ page }) => {
    // Only match the keyword, not the full sentence, so a copy tweak doesn't
    // break this test. mockHolidayCdn's default handler 404s every year, so
    // this reads whichever of pending/unavailable the note lands on.
    await expect(page.getByTestId('calendar-holiday-note')).toContainText('國定假日')
  })
})

test.describe('壞資料健壯性 (#29)', () => {
  test('請假天數為荒謬大值的記錄不會讓月曆凍結，摘要如實顯示超支', async ({ page }) => {
    await freezeTime(page)
    await mockHolidayCdn(page)
    await seedAppStorage(page, {
      settings: BASE_SETTINGS,
      records: [{ id: 'r1', startDate: '2025-06-20', days: 1e6 }],
    })
    await page.goto('/')

    // If MAX_LEAVE_RECORD_DATES did not bound the expansion loop, the
    // calendar's render would hang and this assertion would time out.
    await expect(page.getByTestId('summary-entitled')).toBeVisible()
    // getLeaveTakenInPeriod sums the raw days directly, so the summary
    // still reports the full (absurd) overspend -- only calendar dots are
    // bounded, not the reported total (7-day entitlement - 1,000,000 taken).
    await expect(page.getByTestId('summary-remaining')).toContainText('-999993')
    // The clamp only bounds how many dates get dotted, not whether dotting
    // still works at all -- confirm the record's first day (2025-06-20, a
    // Friday) is actually marked, not just that render didn't hang.
    const tile20 = page.getByRole('button', { name: zhDayLabel({ year: 2025, month: 6, day: 20 }) + ' 已登記請假', exact: true })
    await expect(tile20.locator('.leave-dot')).toBeVisible()
  })
})

test.describe('資料持久化', () => {
  test('新增記錄並重新整理頁面後，資料仍然存在', async ({ page }) => {
    await freezeTime(page)
    await mockHolidayCdn(page)
    // Only seed settings here (not records): this init script re-fires on
    // page.reload() below, and we specifically want the record we add via
    // the UI to survive that reload untouched. See the warning in
    // seedAppStorage's doc comment.
    await seedAppStorage(page, { settings: BASE_SETTINGS })
    await page.goto('/')

    await page.locator('input[type="date"]').fill('2025-06-20')
    await page.getByRole('button', { name: '1天', exact: true }).click()
    await page.getByRole('button', { name: '新增', exact: true }).click()
    await expect(page.getByText('2025-06-20')).toBeVisible()

    await page.reload()

    await expect(page.getByText('2025-06-20')).toBeVisible()
    await expect(page.getByTestId('summary-taken')).toContainText('1')
  })
})
