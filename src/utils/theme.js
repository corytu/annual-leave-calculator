/**
 * theme.js
 *
 * The user's light/dark preference. Stored under its own key rather than in
 * the settings object, which is locked after onboarding, wiped on
 * resignation, and remounts both pages when another tab changes it.
 *
 * index.html has a small inline script that reads the same key before first
 * paint (to avoid a flash of the wrong theme); keep the two in step.
 */

export const THEME_KEY = 'leaveCalculator_theme'

/** 'system' (no stored key) unless the user explicitly chose light or dark. */
export function loadTheme() {
  try {
    const stored = localStorage.getItem(THEME_KEY)
    return stored === 'light' || stored === 'dark' ? stored : 'system'
  } catch {
    return 'system'
  }
}

/** If storage is unavailable the choice still applies until the page closes. */
export function saveTheme(theme) {
  try {
    if (theme === 'system') localStorage.removeItem(THEME_KEY)
    else localStorage.setItem(THEME_KEY, theme)
  } catch {
    // Nothing to do: the in-memory choice still works.
  }
}

/** @returns {'light' | 'dark'} */
export function resolveTheme(theme, prefersDark) {
  if (theme === 'system') return prefersDark ? 'dark' : 'light'
  return theme
}

/** Switches the color tokens (index.css) and the browser UI color (index.html). */
export function applyTheme(resolved) {
  document.documentElement.dataset.theme = resolved
  for (const name of ['light', 'dark']) {
    document.getElementById(`theme-color-${name}`)
      ?.setAttribute('media', name === resolved ? 'all' : 'not all')
  }
}
