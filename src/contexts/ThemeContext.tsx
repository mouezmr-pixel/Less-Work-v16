import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

export type AppTheme = 'light' | 'dark';

const THEME_STORAGE_KEY = 'dar_theme';

function detectInitialTheme(): AppTheme {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (stored === 'light' || stored === 'dark') {
        return stored;
      }
    }
    if (typeof document !== 'undefined' && document.documentElement?.dataset?.theme) {
      const attr = document.documentElement.dataset.theme;
      if (attr === 'light' || attr === 'dark') return attr;
    }
    if (typeof window !== 'undefined' && window.matchMedia) {
      if (window.matchMedia('(prefers-color-scheme: light)').matches) {
        return 'light';
      }
    }
  } catch {
    // Ignore storage/matchMedia access errors
  }
  return 'dark';
}

interface ThemeContextValue {
  theme: AppTheme;
  setTheme: (theme: AppTheme) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'dark',
  setTheme: () => {},
  toggleTheme: () => {},
});

export const ThemeProvider: React.FC<{
  children: React.ReactNode;
  defaultTheme?: AppTheme;
}> = ({ children, defaultTheme }) => {
  const [theme, setThemeState] = useState<AppTheme>(() => defaultTheme || detectInitialTheme());

  useEffect(() => {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.dataset.theme = theme;
    }
  }, [theme]);

  const setTheme = useCallback((next: AppTheme) => {
    setThemeState(next);
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.dataset.theme = next;
    }
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  }, [theme, setTheme]);

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
