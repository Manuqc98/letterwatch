import type { RegionCode } from '../constants/regions';

export const LANGUAGES = ['es', 'en', 'fr', 'de', 'ru'] as const;

export type LanguageCode = (typeof LANGUAGES)[number];

export const DEFAULT_LANGUAGE: LanguageCode = 'es';

export interface LanguageMeta {
  code: LanguageCode;
  flag: string;
  nativeName: string;
  locale: string;
  tmdbLanguage: string;
  jwLanguage: string;
  decimalSeparator: '.' | ',';
  dateSeparator: '/' | '.';
}

export const LANGUAGE_META: Record<LanguageCode, LanguageMeta> = {
  es: {
    code: 'es',
    flag: '🇪🇸',
    nativeName: 'Español',
    locale: 'es-ES',
    tmdbLanguage: 'es-ES',
    jwLanguage: 'es',
    decimalSeparator: ',',
    dateSeparator: '/',
  },
  en: {
    code: 'en',
    flag: '🇬🇧',
    nativeName: 'English',
    locale: 'en-GB',
    tmdbLanguage: 'en-US',
    jwLanguage: 'en',
    decimalSeparator: '.',
    dateSeparator: '/',
  },
  fr: {
    code: 'fr',
    flag: '🇫🇷',
    nativeName: 'Français',
    locale: 'fr-FR',
    tmdbLanguage: 'fr-FR',
    jwLanguage: 'fr',
    decimalSeparator: ',',
    dateSeparator: '/',
  },
  de: {
    code: 'de',
    flag: '🇩🇪',
    nativeName: 'Deutsch',
    locale: 'de-DE',
    tmdbLanguage: 'de-DE',
    jwLanguage: 'de',
    decimalSeparator: ',',
    dateSeparator: '.',
  },
  ru: {
    code: 'ru',
    flag: '🇷🇺',
    nativeName: 'Русский',
    locale: 'ru-RU',
    tmdbLanguage: 'ru-RU',
    jwLanguage: 'ru',
    decimalSeparator: ',',
    dateSeparator: '.',
  },
};

const LANGUAGE_SET = new Set<string>(LANGUAGES);

export function isValidLanguage(value: unknown): value is LanguageCode {
  return typeof value === 'string' && LANGUAGE_SET.has(value);
}

export interface TranslationDictionary {
  nav: {
    welcome: string;
    settings: string;
    tabs: {
      news: string;
      watchout: string;
      ready: string;
    };
  };
  common: {
    refresh: string;
    cancel: string;
    save: string;
    close: string;
    understood: string;
    goToSettings: string;
    loading: string;
    notConfigured: string;
    unconfiguredUser: string;
  };
  languageNames: Record<LanguageCode, string>;
  regions: Record<RegionCode, string>;
  tmdbErrors: {
    v4Token: string;
    invalidKey: string;
    network: string;
    empty: string;
    emptyOnboarding: string;
  };
  onboarding: {
    title: string;
    subtitle: string;
    languageLabel: string;
    stepUser: string;
    usernameLabel: string;
    usernamePlaceholder: string;
    usernameError: string;
    stepKey: string;
    keyLabel: string;
    keyPlaceholder: string;
    keyHint: string;
    keyLink: string;
    stepRegion: string;
    regionDescription: string;
    stepPlatforms: string;
    platformError: string;
    validating: string;
    start: string;
    saveError: string;
  };
  settings: {
    accountSection: string;
    userDescription: string;
    keyDescription: string;
    preferencesSection: string;
    languageDescription: string;
    languageDialogTitle: string;
    regionDescription: string;
    regionDialogTitle: string;
    regionDialogNote: string;
    regionUpdated: (countryName: string) => string;
    regionUpdatedNeedPlatform: (countryName: string) => string;
    platformsSection: string;
    platformsAutoSave: string;
    platformsKeepOne: string;
    platformsSaveError: string;
    loadError: string;
    resetButton: string;
    editUserTitle: string;
    editUserWarning: string;
    editUserLabel: string;
    editUserInvalid: string;
    editUserSaved: string;
    editUserSaveError: string;
    editKeyTitle: string;
    editKeyInfo: string;
    editKeyLabel: string;
    editKeyPlaceholder: string;
    editKeyHint: string;
    editKeyLink: string;
    editKeySaveAction: string;
    editKeySaved: string;
    editKeySaveError: string;
    resetDialogTitle: string;
    resetDialogBody: string;
    resetDialogConfirm: string;
    resetError: string;
  };
  ready: {
    availableCount: (count: number) => string;
    outOfTotal: (total: number, dateStr: string, regionLabel: string) => string;
    scanningTitle: string;
    scanningSubtitle: string;
    noDataTitle: string;
    noDataSubtitle: string;
    closeSearchA11y: string;
    openSearchA11y: string;
    searchPlaceholder: string;
    legacyMissingBoth: string;
    legacyMissingGenre: string;
    legacyMissingRuntime: string;
    legacyMissingNotice: (count: number, label: string) => string;
    truncatedNotice: (count: number) => string;
    staleNotice: (days: number) => string;
    noFilterResultsTitle: string;
    noFilterResultsBody: string;
    clearFiltersAction: string;
    reviewPlatformsAction: string;
    defaultEmptyTitle: string;
    defaultEmptyBody: string;
  };
  news: {
    header: string;
    staleNotice: string;
    noDataTitle: string;
    noDataFailedBody: string;
    noDataInitialBody: string;
    emptyTitle: string;
    emptyBody: string;
    sinceDate: (dayStr: string) => string;
  };
  watchout: {
    header: string;
    staleNotice: string;
    noDataTitle: string;
    noDataFailedBody: string;
    noDataInitialBody: string;
    emptyTitle: string;
    emptyBody: string;
    untilDate: (dayStr: string) => string;
    onlyHereBadge: string;
  };
  filters: {
    sort: {
      rating: string;
      runtime: string;
      year: string;
    };
    asc: string;
    desc: string;
    sortedByA11y: (label: string, dir: string) => string;
    sortByA11y: (label: string) => string;
    genre: string;
    genresCount: (count: number) => string;
    genresEmpty: string;
    runtime: string;
    runtimeEmpty: string;
    year: string;
    yearEmpty: string;
    rating: string;
    ratingPrefix: string;
    ratingEmpty: string;
    clearCount: (count: number) => string;
    slider: {
      atMost: string;
      atLeast: string;
      lteA11y: string;
      gteA11y: string;
      slidePrompt: string;
      noFilter: string;
    };
  };
  card: {
    ratingA11y: (formatted: string) => string;
    onPlatformsA11y: (names: string) => string;
    openHint: string;
  };
  scan: {
    fetchingWatchlist: string;
    checkingAvailability: (done: number, total: number) => string;
    updatingNews: string;
    emptyWatchlistTitle: string;
    emptyWatchlistBody: string;
    incompleteTitle: string;
    incompleteBody: (count: number) => string;
    userNotFoundTitle: string;
    userNotFoundBody: (username: string) => string;
    letterboxdNetworkTitle: string;
    letterboxdNetworkBody: (page?: number) => string;
    invalidKeyTitle: string;
    invalidKeyBody: string;
    missingKeyTitle: string;
    missingKeyBody: string;
    unexpectedErrorTitle: string;
    unexpectedErrorBody: string;
  };
}
