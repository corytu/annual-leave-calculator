import { useCallback, useEffect, useLayoutEffect, useState } from 'react'
import { THEME_KEY, loadTheme, saveTheme, resolveTheme, applyTheme } from '../utils/theme.js'

const DARK_QUERY = '(prefers-color-scheme: dark)'

/**
 * Owns the theme preference: applies it to the page, follows OS changes
 * while it is 'system', and picks up changes made in other tabs. Separate
 * from App.jsx's storage listener so a theme change never remounts forms.
 */
export function useTheme() {
  const [theme, setThemeState] = useState(() => loadTheme())

  useLayoutEffect(() => {
    const query = window.matchMedia(DARK_QUERY)
    const apply = () => applyTheme(resolveTheme(theme, query.matches))
    apply()
    query.addEventListener('change', apply)
    return () => query.removeEventListener('change', apply)
  }, [theme])

  useEffect(() => {
    function handleStorage(e) {
      // key === null: another tab called localStorage.clear().
      if (e.key === THEME_KEY || e.key === null) setThemeState(loadTheme())
    }
    window.addEventListener('storage', handleStorage)
    return () => window.removeEventListener('storage', handleStorage)
  }, [])

  const setTheme = useCallback((next) => {
    saveTheme(next)
    setThemeState(next)
  }, [])

  return { theme, setTheme }
}
