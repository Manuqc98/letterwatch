import { REGIONS, REGION_FLAGS, type RegionCode } from '../constants/regions';
import { TRANSLATIONS } from './translations';
import {
  DEFAULT_LANGUAGE,
  isValidLanguage,
  LANGUAGE_META,
  type LanguageCode,
} from './types';

export function detectDeviceLanguage(): LanguageCode {
  try {
    const locale = Intl.DateTimeFormat().resolvedOptions().locale;
    if (locale) {
      const base = locale.split(/[-_]/)[0]?.toLowerCase();
      if (isValidLanguage(base)) return base;
    }
  } catch {
    // Fallback al idioma por defecto si Intl no devuelve locale
  }
  return DEFAULT_LANGUAGE;
}

export function formatLocalizedDate(timestamp: number, language: LanguageCode): string {
  return new Date(timestamp).toLocaleDateString(LANGUAGE_META[language].locale);
}

// Formatea "YYYY-MM-DD..." como "DD/MM" o "DD.MM" sin pasar por Date: las fechas
// date-only de JW parseadas como UTC cambiarían de día según el huso.
export function formatDayMonth(iso: string, language: LanguageCode): string {
  const [, month, day] = iso.slice(0, 10).split('-');
  const sep = LANGUAGE_META[language].dateSeparator;
  return `${day}${sep}${month}`;
}

export function formatDecimal(value: number, language: LanguageCode): string {
  const fixed = value.toFixed(1);
  return LANGUAGE_META[language].decimalSeparator === ',' ? fixed.replace('.', ',') : fixed;
}

export function formatRuntimeLocalized(minutes: number, language: LanguageCode): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;

  switch (language) {
    case 'ru':
      if (minutes < 60) return `${minutes} мин`;
      return m === 0 ? `${h} ч` : `${h} ч ${m} мин`;
    case 'de':
      if (minutes < 60) return `${minutes} Min.`;
      return m === 0 ? `${h} Std.` : `${h} Std. ${m} Min.`;
    case 'fr':
      if (minutes < 60) return `${minutes} min`;
      return m === 0 ? `${h} h` : `${h} h ${m}`;
    case 'en':
    case 'es':
    default:
      if (minutes < 60) return `${minutes} min`;
      return m === 0 ? `${h}h` : `${h}h ${m}m`;
  }
}

export function formatRegionLabel(region: RegionCode, language: LanguageCode): string {
  return `${REGION_FLAGS[region]} ${TRANSLATIONS[language].regions[region]}`;
}

export function getSortedRegions(language: LanguageCode): RegionCode[] {
  const names = TRANSLATIONS[language].regions;
  return [...REGIONS].sort((a, b) => names[a].localeCompare(names[b], language));
}
