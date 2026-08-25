/**
 * Light / dark / system theme selection.
 *
 * Dark mode is a *selected* palette, not an inverted one — the stylesheet
 * declares its own validated dark steps. This hook only decides which of the
 * three states is active by stamping `data-theme` on <html>, which the
 * stylesheet's two dark scopes are written to respect (the media query covers
 * the OS setting; the attribute scope lets an explicit choice win either way).
 */

import { useCallback, useEffect, useState } from 'react';

export type ThemeChoice = 'system' | 'light' | 'dark';

const ORDER: ThemeChoice[] = ['system', 'light', 'dark'];

export const THEME_LABEL: Record<ThemeChoice, string> = {
  system: 'Theme: system',
  light: 'Theme: light',
  dark: 'Theme: dark',
};

export function useTheme(): { theme: ThemeChoice; cycle(): void } {
  const [theme, setTheme] = useState<ThemeChoice>('system');

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'system') {
      delete root.dataset.theme;
    } else {
      root.dataset.theme = theme;
    }
  }, [theme]);

  const cycle = useCallback(() => {
    setTheme((current) => {
      const next = ORDER[(ORDER.indexOf(current) + 1) % ORDER.length];
      return next ?? 'system';
    });
  }, []);

  return { theme, cycle };
}
