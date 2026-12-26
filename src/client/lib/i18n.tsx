import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { TranslationKey } from './locales/en';

export type { TranslationKey };
export type Locale = 'en' | 'ko';
export type TranslationDictionary = Record<string, string>;
export type TranslationParams = Record<string, string | number>;

export const LOCALE_STORAGE_KEY = 'value-prism-locale';

const dictionaryCache: Partial<Record<Locale, TranslationDictionary>> = {};
const inflightLoads: Partial<Record<Locale, Promise<TranslationDictionary>>> = {};

export function resolveInitialLocale(): Locale {
  try {
    return localStorage.getItem(LOCALE_STORAGE_KEY) === 'ko' ? 'ko' : 'en';
  } catch {
    return 'en';
  }
}

export function getCachedLocaleDictionary(locale: Locale): TranslationDictionary | undefined {
  return dictionaryCache[locale];
}

export function setLocaleDictionary(locale: Locale, dictionary: TranslationDictionary): void {
  dictionaryCache[locale] = dictionary;
}

export function clearLocaleDictionaryCache(): void {
  delete dictionaryCache.en;
  delete dictionaryCache.ko;
  delete inflightLoads.en;
  delete inflightLoads.ko;
}

export function isTranslationKey(key: string): key is TranslationKey {
  const dict = getCachedLocaleDictionary('en') ?? getCachedLocaleDictionary('ko');
  return Boolean(dict && Object.prototype.hasOwnProperty.call(dict, key));
}

export function loadLocaleDictionary(locale: Locale): Promise<TranslationDictionary> {
  const cached = dictionaryCache[locale];
  if (cached) {
    return Promise.resolve(cached);
  }

  const inflight = inflightLoads[locale];
  if (inflight) {
    return inflight;
  }

  const loader =
    locale === 'ko'
      ? import('./locales/ko').then((m) => m.default)
      : import('./locales/en').then((m) => m.default);

  const promise = loader
    .then((dict) => {
      dictionaryCache[locale] = dict;
      return dict;
    })
    .finally(() => {
      delete inflightLoads[locale];
    });

  inflightLoads[locale] = promise;
  return promise;
}

export function formatTranslation(template: string, params?: TranslationParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, token: string) =>
    Object.prototype.hasOwnProperty.call(params, token) ? String(params[token]) : match,
  );
}

interface I18nContextValue {
  locale: Locale;
  toggleLocale: () => void;
  t: (key: TranslationKey, params?: TranslationParams) => string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'en',
  toggleLocale: () => {},
  t: (key) => key,
});

function persistLocale(locale: Locale): void {
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // ignore storage errors (private mode / SSR)
  }
}

export function I18nProvider({
  children,
  initialLocale,
  dictionary,
}: {
  children: ReactNode;
  initialLocale?: Locale;
  dictionary?: TranslationDictionary;
}) {
  const [locale, setLocale] = useState<Locale>(() => initialLocale ?? resolveInitialLocale());
  const [loadedDictionary, setLoadedDictionary] = useState<TranslationDictionary | undefined>(
    () => dictionary ?? getCachedLocaleDictionary(initialLocale ?? resolveInitialLocale()),
  );

  const targetLocaleRef = useRef<Locale>(locale);
  const requestSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(() => {
    if (dictionary || getCachedLocaleDictionary(locale)) return;

    let cancelled = false;
    void loadLocaleDictionary(locale)
      .then((dict) => {
        if (!cancelled && mountedRef.current && targetLocaleRef.current === locale) {
          setLoadedDictionary(dict);
        }
      })
      .catch(() => {
        // Keep fallback behavior if dynamic locale chunk fails to load.
      });

    return () => {
      cancelled = true;
    };
  }, [locale, dictionary]);

  const toggleLocale = useCallback(() => {
    const next: Locale = targetLocaleRef.current === 'en' ? 'ko' : 'en';
    targetLocaleRef.current = next;
    const requestId = ++requestSeqRef.current;

    const cached = getCachedLocaleDictionary(next);
    if (cached) {
      persistLocale(next);
      setLocale(next);
      setLoadedDictionary(cached);
      return;
    }

    void loadLocaleDictionary(next)
      .then((dict) => {
        if (!mountedRef.current || requestId !== requestSeqRef.current) return;
        persistLocale(next);
        setLocale(next);
        setLoadedDictionary(dict);
      })
      .catch(() => {
        if (!mountedRef.current || requestId !== requestSeqRef.current) return;
        targetLocaleRef.current = locale;
      });
  }, [locale]);

  const activeDictionary = dictionary ?? getCachedLocaleDictionary(locale) ?? loadedDictionary;

  const t = useCallback(
    (key: TranslationKey, params?: TranslationParams) =>
      formatTranslation(activeDictionary?.[key] ?? getCachedLocaleDictionary('en')?.[key] ?? key, params),
    [activeDictionary],
  );

  const value = useMemo(() => ({ locale, toggleLocale, t }), [locale, toggleLocale, t]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}
