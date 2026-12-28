import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { THEME_KEY, loadTheme, saveTheme, resolveTheme, applyTheme } from './theme.js'

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
  document.head.innerHTML = ''
  delete document.documentElement.dataset.theme
})

describe('loadTheme / saveTheme', () => {
  it('defaults to system when nothing is stored', () => {
    expect(loadTheme()).toBe('system')
  })

  it.each(['light', 'dark'])('round-trips %s', (theme) => {
    saveTheme(theme)
    expect(loadTheme()).toBe(theme)
  })

  it('removes the key when going back to system', () => {
    saveTheme('dark')
    saveTheme('system')
    expect(localStorage.getItem(THEME_KEY)).toBeNull()
  })

  it('treats an unknown stored value as system', () => {
    localStorage.setItem(THEME_KEY, 'sepia')
    expect(loadTheme()).toBe('system')
  })

  it('does not throw when localStorage access itself throws', () => {
    const fail = () => { throw new Error('SecurityError') }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(fail)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(fail)
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(fail)
    expect(loadTheme()).toBe('system')
    expect(() => saveTheme('dark')).not.toThrow()
    expect(() => saveTheme('system')).not.toThrow()
  })
})

describe('resolveTheme', () => {
  it('follows the OS for system', () => {
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
  })

  it('ignores the OS for an explicit choice', () => {
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
  })
})

describe('applyTheme', () => {
  it('sets data-theme and enables only the matching theme-color meta', () => {
    document.head.innerHTML =
      '<meta id="theme-color-light" name="theme-color"><meta id="theme-color-dark" name="theme-color">'
    const media = (name) => document.getElementById(`theme-color-${name}`).getAttribute('media')

    applyTheme('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect([media('light'), media('dark')]).toEqual(['not all', 'all'])

    applyTheme('light')
    expect(document.documentElement.dataset.theme).toBe('light')
    expect([media('light'), media('dark')]).toEqual(['all', 'not all'])
  })

  it('works without the theme-color metas', () => {
    expect(() => applyTheme('dark')).not.toThrow()
  })
})
