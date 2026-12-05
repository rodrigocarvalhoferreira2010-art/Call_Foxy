import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { SUPPORTED_LANGUAGES, translate, type TranslationKey } from '../i18n/translations';
import { isValidLanguageCode, type LanguageCode } from '../utils/validation';

const LANG_STORAGE_KEY = 'callfoxy_lang';

function detectInitialLanguage(): LanguageCode {
  try {
    const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
    if (isValidLanguageCode(saved)) return saved;
  } catch {
    // ignore storage failures
  }
  if (typeof navigator !== 'undefined') {
    const navLang = (navigator.language || '').toLowerCase();
    if (navLang.startsWith('pt')) return 'pt-BR';
    if (navLang.startsWith('fr')) return 'fr';
  }
  return 'en';
}

interface LanguageContextValue {
  language: LanguageCode;
  setLanguage: (lang: LanguageCode) => void;
  syncLanguageFromProfile: (lang?: LanguageCode) => void;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
  languages: typeof SUPPORTED_LANGUAGES;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<LanguageCode>(() => detectInitialLanguage());

  useEffect(() => {
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, language);
    } catch {
      // ignore
    }
    if (typeof document !== 'undefined') {
      document.documentElement.lang = language;
    }
  }, [language]);

  const setLanguage = useCallback((lang: LanguageCode) => {
    if (isValidLanguageCode(lang)) {
      setLanguageState(lang);
    }
  }, []);

  const syncLanguageFromProfile = useCallback((lang?: LanguageCode) => {
    if (isValidLanguageCode(lang)) {
      setLanguageState((prev) => (prev === lang ? prev : lang));
    }
  }, []);

  const t = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) => translate(language, key, vars),
    [language]
  );

  return (
    <LanguageContext.Provider
      value={{
        language,
        setLanguage,
        syncLanguageFromProfile,
        t,
        languages: SUPPORTED_LANGUAGES,
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error('useLanguage must be used inside LanguageProvider');
  return ctx;
}
