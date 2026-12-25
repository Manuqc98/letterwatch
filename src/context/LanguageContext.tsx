import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { detectDeviceLanguage } from '../i18n/format';
import { TRANSLATIONS } from '../i18n/translations';
import {
  LANGUAGE_META,
  type LanguageCode,
  type LanguageMeta,
  type TranslationDictionary,
} from '../i18n/types';
import { StorageService } from '../services/storage';
import { logError } from '../utils/safeLog';

interface LanguageContextValue {
  language: LanguageCode;
  meta: LanguageMeta;
  t: TranslationDictionary;
  setLanguage: (next: LanguageCode) => Promise<void>;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function useLanguage(): LanguageContextValue {
  const value = useContext(LanguageContext);
  if (!value) throw new Error('useLanguage must be used inside LanguageProvider');
  return value;
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<LanguageCode>(() => detectDeviceLanguage());

  useEffect(() => {
    let active = true;
    StorageService.getLanguage()
      .then((stored) => {
        if (active && stored) setLanguageState(stored);
      })
      .catch((e) => logError('Error loading language:', e));
    return () => {
      active = false;
    };
  }, []);

  const setLanguage = useCallback(async (next: LanguageCode) => {
    setLanguageState(next);
    await StorageService.setLanguage(next);
  }, []);

  const value = useMemo<LanguageContextValue>(
    () => ({
      language,
      meta: LANGUAGE_META[language],
      t: TRANSLATIONS[language],
      setLanguage,
    }),
    [language, setLanguage]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}
