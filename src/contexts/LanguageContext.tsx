import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { AppLanguage, TranslationDictionary, formatTemplate } from '../i18n/types.ts';
import { ar } from '../i18n/ar.ts';
import { fr } from '../i18n/fr.ts';

const LANG_STORAGE_KEY = 'dar_lang';

function readStoredLanguage(): AppLanguage {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const val = window.localStorage.getItem(LANG_STORAGE_KEY);
      if (val === 'ar' || val === 'fr') return val;
    }
  } catch {
    // Ignore storage access errors
  }
  return 'ar';
}

export interface LanguageContextValue {
  lang: AppLanguage;
  setLang: (lang: AppLanguage) => void;
  dir: 'rtl' | 'ltr';
  isRTL: boolean;
  t: TranslationDictionary;
  tr: (template: string, vars?: Record<string, string | number | undefined | null>) => string;
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: 'ar',
  setLang: () => {},
  dir: 'rtl',
  isRTL: true,
  t: ar,
  tr: formatTemplate,
});

export const LanguageProvider: React.FC<{
  children: React.ReactNode;
  defaultLang?: AppLanguage;
}> = ({ children, defaultLang }) => {
  const [lang, setLangState] = useState<AppLanguage>(() => defaultLang || readStoredLanguage());

  const dir: 'rtl' | 'ltr' = lang === 'ar' ? 'rtl' : 'ltr';
  const isRTL = lang === 'ar';
  const t = lang === 'fr' ? fr : ar;

  useEffect(() => {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = lang;
      document.documentElement.dir = dir;
    }
    if (typeof document !== 'undefined') {
      document.title = t.brand.appTitle;
    }
  }, [lang, dir, t.brand.appTitle]);

  const setLang = useCallback((next: AppLanguage) => {
    setLangState(next);
    const nextDir = next === 'ar' ? 'rtl' : 'ltr';
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = next;
      document.documentElement.dir = nextDir;
    }
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(LANG_STORAGE_KEY, next);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  return (
    <LanguageContext.Provider value={{ lang, setLang, dir, isRTL, t, tr: formatTemplate }}>
      {children}
    </LanguageContext.Provider>
  );
};

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}
