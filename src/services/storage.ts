import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { DEFAULT_PLATFORMS, PlatformKey } from '../constants/platforms';
import { DEFAULT_REGION, isValidRegion, RegionCode } from '../constants/regions';
import { detectDeviceLanguage } from '../i18n/format';
import { isValidLanguage, LanguageCode } from '../i18n/types';
import { logError } from '../utils/safeLog';
import {
  isIsoDatePrefix,
  isPositiveSafeInteger,
  isSafeTmdbPosterUrl,
  isValidFilmSlug,
} from '../utils/validation';
import { WatchlistMovie } from './letterboxd';
import { JustWatchEntry } from './justwatch';

const USERNAME_KEY = '@letterwatch_username';
const PLATFORMS_KEY = '@letterwatch_platforms';
const CACHE_KEY = '@letterwatch_cache';
// Clave heredada en AsyncStorage (texto plano): solo se usa para migrarla
// automáticamente a SecureStore y eliminar el resto antiguo.
const LEGACY_TMDB_API_KEY_STORAGE = '@letterwatch_tmdb_api_key';
// SecureStore solo permite alfanuméricos, '.', '-' y '_' (sin '@').
const SECURE_TMDB_API_KEY = 'letterwatch_tmdb_api_key';
const REGION_KEY = '@letterwatch_region';
const LANGUAGE_KEY = '@letterwatch_language';

const SECURE_STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  // En iOS la clave solo es accesible con el dispositivo desbloqueado y nunca
  // se migra a otros dispositivos ni a copias de seguridad en iCloud.
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

// A partir de esta edad los datos se consideran desactualizados y la UI
// sugiere refrescar. No se borran: sirven para el refresh incremental
// (el tmdbId de una película no cambia nunca).
export const STALE_AFTER_DAYS = 7;

export interface CachedMovie extends WatchlistMovie {
  tmdbId: number | null; // null = no encontrada en TMDB
  posterUrl: string | null;
  flatrateProviderIds: number[]; // todos los providers flatrate de la región cacheada
  // Nota del público en TMDB; puede faltar (undefined) en cachés antiguas.
  voteAverage?: number | null;
  // Géneros TMDB; puede faltar (undefined) en cachés antiguas.
  genreIds?: number[];
  // Duración en minutos de TMDB; puede faltar (undefined) en cachés antiguas.
  runtime?: number | null;
  // Timestamp del último refresco completo de metadatos (nota, póster, géneros,
  // duración). Permite consultar solo /watch/providers mientras siga vigente.
  metaUpdatedAt?: number;
}

export interface CachedData {
  username: string; // a quién pertenece la watchlist cacheada
  region: RegionCode; // región de TMDB/JustWatch a la que corresponde la disponibilidad
  movies: CachedMovie[];
  timestamp: number;
  truncated: boolean;
  // Datos de JustWatch para News/WatchOut. null = aún no obtenidos
  // (cachés antiguas o fallo de la fuente); nunca invalidan la caché.
  news?: JustWatchEntry[] | null;
  leaving?: JustWatchEntry[] | null;
  // Timestamp del último refresco de JustWatch (para TTL y fetch incremental).
  jwTimestamp?: number | null;
}

// JSON.parse defensivo: un valor corrupto en disco (escritura interrumpida,
// formato antiguo) se borra y se trata como "no hay dato", nunca crashea.
async function readJson(key: string): Promise<unknown | null> {
  const data = await AsyncStorage.getItem(key);
  if (!data) return null;
  try {
    return JSON.parse(data);
  } catch {
    await AsyncStorage.removeItem(key);
    return null;
  }
}

// Época de la caché: clearAll e invalidateScans la incrementan y notifican a
// los listeners activos (p. ej. AbortController del escaneo en curso) para
// cortar al instante las peticiones HTTP en vuelo.
let cacheEpoch = 0;
const invalidationListeners = new Set<() => void>();

function bumpEpoch() {
  cacheEpoch++;
  for (const listener of invalidationListeners) {
    listener();
  }
}

// Espejo en memoria de la clave de TMDB: el escaneo la consulta en cada
// petición y no debe ir a disco/Keystore cada vez. Solo lo actualizan los
// métodos de este servicio que escriben la clave, así que no puede
// desincronizarse del almacenamiento. undefined = aún no leída (o escritura fallida).
let tmdbKeyMirror: string | null | undefined;

// Espejo en memoria de la caché de películas: evita releer y parsear ~100 KB
// de JSON cada vez que el usuario vuelve de Ajustes sin cambios.
let cacheMirror: CachedData | null | undefined;

// Espejos en memoria de región e idioma.
let regionMirror: RegionCode | undefined;
let languageMirror: LanguageCode | null | undefined;

// Disponibilidad de SecureStore (true en Android/iOS nativo, false en web).
let secureStoreAvailablePromise: Promise<boolean> | null = null;
function isSecureStoreAvailable(): Promise<boolean> {
  if (!secureStoreAvailablePromise) {
    secureStoreAvailablePromise = SecureStore.isAvailableAsync().catch(() => false);
  }
  return secureStoreAvailablePromise;
}

async function readStoredTmdbKey(): Promise<string | null> {
  if (!(await isSecureStoreAvailable())) {
    const fallback = await AsyncStorage.getItem(LEGACY_TMDB_API_KEY_STORAGE);
    return fallback?.trim() || null;
  }

  let secureValue: string | null = null;
  try {
    secureValue = await SecureStore.getItemAsync(SECURE_TMDB_API_KEY, SECURE_STORE_OPTIONS);
  } catch (e) {
    // Si Android Keystore invalida la clave tras un cambio de sistema o backup
    // corrupto, borramos la entrada ilegible para evitar un bucle de fallos.
    logError('SecureStore read failed; clearing unreadable entry:', e);
    await SecureStore.deleteItemAsync(SECURE_TMDB_API_KEY, SECURE_STORE_OPTIONS).catch(() => {});
  }

  if (secureValue) {
    // Limpieza defensiva por si quedase una copia heredada en texto plano.
    AsyncStorage.removeItem(LEGACY_TMDB_API_KEY_STORAGE).catch(() => {});
    return secureValue;
  }

  // Migración transparente desde versiones anteriores (AsyncStorage → SecureStore).
  const legacy = await AsyncStorage.getItem(LEGACY_TMDB_API_KEY_STORAGE);
  const trimmedLegacy = legacy?.trim() || null;
  if (!trimmedLegacy) return null;

  try {
    await SecureStore.setItemAsync(SECURE_TMDB_API_KEY, trimmedLegacy, SECURE_STORE_OPTIONS);
    await AsyncStorage.removeItem(LEGACY_TMDB_API_KEY_STORAGE).catch(() => {});
  } catch (e) {
    logError('Could not migrate TMDB key to SecureStore:', e);
  }
  return trimmedLegacy;
}

async function persistTmdbKey(apiKey: string): Promise<void> {
  if (await isSecureStoreAvailable()) {
    await SecureStore.setItemAsync(SECURE_TMDB_API_KEY, apiKey, SECURE_STORE_OPTIONS);
    await AsyncStorage.removeItem(LEGACY_TMDB_API_KEY_STORAGE).catch(() => {});
    return;
  }
  await AsyncStorage.setItem(LEGACY_TMDB_API_KEY_STORAGE, apiKey);
}

async function removeStoredTmdbKey(): Promise<void> {
  if (await isSecureStoreAvailable()) {
    await SecureStore.deleteItemAsync(SECURE_TMDB_API_KEY, SECURE_STORE_OPTIONS);
  }
  await AsyncStorage.removeItem(LEGACY_TMDB_API_KEY_STORAGE);
}

// Escribe en almacenamiento y actualiza el espejo solo si la escritura fue bien.
async function writeTmdbKey(write: Promise<void>, next: string | null): Promise<void> {
  try {
    await write;
    tmdbKeyMirror = next;
  } catch (e) {
    tmdbKeyMirror = undefined;
    throw e;
  }
}

function sanitizeCachedMovie(raw: unknown): CachedMovie | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const m = raw as Record<string, unknown>;
  if (!isValidFilmSlug(m.id) || typeof m.title !== 'string' || m.title.length === 0) return null;
  if (m.year !== undefined && typeof m.year !== 'string') return null;
  if (m.tmdbId !== null && !isPositiveSafeInteger(m.tmdbId)) return null;
  if (!Array.isArray(m.flatrateProviderIds)) return null;

  const flatrateProviderIds = m.flatrateProviderIds.filter(
    (id): id is number => isPositiveSafeInteger(id)
  );
  const posterUrl = isSafeTmdbPosterUrl(m.posterUrl) ? m.posterUrl : null;
  const voteAverage =
    m.voteAverage === undefined
      ? undefined
      : typeof m.voteAverage === 'number' && Number.isFinite(m.voteAverage)
        ? m.voteAverage
        : null;
  const genreIds =
    m.genreIds === undefined
      ? undefined
      : Array.isArray(m.genreIds)
        ? m.genreIds.filter((id): id is number => isPositiveSafeInteger(id))
        : undefined;
  const runtime =
    m.runtime === undefined
      ? undefined
      : typeof m.runtime === 'number' && Number.isFinite(m.runtime) && m.runtime > 0
        ? m.runtime
        : null;
  const metaUpdatedAt =
    typeof m.metaUpdatedAt === 'number' && Number.isFinite(m.metaUpdatedAt)
      ? m.metaUpdatedAt
      : undefined;

  return {
    id: m.id,
    title: m.title,
    ...(m.year !== undefined ? { year: m.year } : {}),
    tmdbId: m.tmdbId,
    posterUrl,
    flatrateProviderIds,
    ...(voteAverage !== undefined ? { voteAverage } : {}),
    ...(genreIds !== undefined ? { genreIds } : {}),
    ...(runtime !== undefined ? { runtime } : {}),
    ...(metaUpdatedAt !== undefined ? { metaUpdatedAt } : {}),
  };
}

function sanitizeJustWatchEntries(raw: unknown): JustWatchEntry[] | null {
  if (!Array.isArray(raw)) return null;
  const valid: JustWatchEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const entry = item as Record<string, unknown>;
    if (
      isPositiveSafeInteger(entry.tmdbId) &&
      isPositiveSafeInteger(entry.providerId) &&
      isIsoDatePrefix(entry.date)
    ) {
      valid.push({
        tmdbId: entry.tmdbId,
        providerId: entry.providerId,
        date: entry.date,
      });
    }
  }
  return valid;
}

export const StorageService = {
  getCacheEpoch(): number {
    return cacheEpoch;
  },
  onScanInvalidated(listener: () => void): () => void {
    invalidationListeners.add(listener);
    return () => {
      invalidationListeners.delete(listener);
    };
  },
  async getUsername(): Promise<string | null> {
    return AsyncStorage.getItem(USERNAME_KEY);
  },
  async setUsername(username: string): Promise<void> {
    return AsyncStorage.setItem(USERNAME_KEY, username);
  },
  async getRegion(): Promise<RegionCode> {
    if (regionMirror !== undefined) return regionMirror;
    const stored = await AsyncStorage.getItem(REGION_KEY);
    const resolved = isValidRegion(stored) ? stored : DEFAULT_REGION;
    if (regionMirror === undefined) regionMirror = resolved;
    return regionMirror;
  },
  async setRegion(region: RegionCode): Promise<void> {
    try {
      await AsyncStorage.setItem(REGION_KEY, region);
      regionMirror = region;
    } catch (e) {
      regionMirror = undefined;
      throw e;
    }
  },
  async getLanguage(): Promise<LanguageCode | null> {
    if (languageMirror !== undefined) return languageMirror;
    const stored = await AsyncStorage.getItem(LANGUAGE_KEY);
    const resolved = isValidLanguage(stored) ? stored : null;
    if (languageMirror === undefined) languageMirror = resolved;
    return languageMirror;
  },
  async getEffectiveLanguage(): Promise<LanguageCode> {
    const stored = await this.getLanguage();
    return stored ?? detectDeviceLanguage();
  },
  async setLanguage(language: LanguageCode): Promise<void> {
    try {
      await AsyncStorage.setItem(LANGUAGE_KEY, language);
      languageMirror = language;
    } catch (e) {
      languageMirror = undefined;
      throw e;
    }
  },
  async getPlatforms(): Promise<Record<PlatformKey, boolean> | null> {
    const parsed = await readJson(PLATFORMS_KEY);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    // Copia estricta por lista blanca de claves conocidas: evita prototype
    // pollution, claves arbitrarias o valores no booleanos desde almacenamiento.
    const sanitized = { ...DEFAULT_PLATFORMS };
    for (const key of Object.keys(DEFAULT_PLATFORMS) as PlatformKey[]) {
      if (Object.prototype.hasOwnProperty.call(record, key) && typeof record[key] === 'boolean') {
        sanitized[key] = record[key];
      }
    }
    return sanitized;
  },
  async setPlatforms(platforms: Record<PlatformKey, boolean>): Promise<void> {
    return AsyncStorage.setItem(PLATFORMS_KEY, JSON.stringify(platforms));
  },
  async getCache(): Promise<CachedData | null> {
    if (cacheMirror !== undefined) return cacheMirror;
    const raw = await readJson(CACHE_KEY);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      cacheMirror = null;
      return null;
    }
    const parsed = raw as Record<string, unknown>;
    // Descarta cachés con formato antiguo o incompleto.
    const validHeader =
      typeof parsed.username === 'string' &&
      parsed.username.length > 0 &&
      typeof parsed.timestamp === 'number' &&
      Number.isFinite(parsed.timestamp) &&
      Array.isArray(parsed.movies);
    if (!validHeader) {
      await AsyncStorage.removeItem(CACHE_KEY);
      cacheMirror = null;
      return null;
    }

    const rawMovies = parsed.movies as unknown[];
    const movies: CachedMovie[] = [];
    for (const item of rawMovies) {
      const sanitized = sanitizeCachedMovie(item);
      if (!sanitized) {
        await AsyncStorage.removeItem(CACHE_KEY);
        cacheMirror = null;
        return null;
      }
      movies.push(sanitized);
    }

    const normalized: CachedData = {
      username: parsed.username as string,
      // Retrocompatibilidad: las cachés previas a multi-región eran de ES.
      region: isValidRegion(parsed.region) ? parsed.region : DEFAULT_REGION,
      movies,
      timestamp: parsed.timestamp as number,
      truncated: parsed.truncated === true,
      // Normalización retrocompatible y validada: un campo JW raro nunca tira la caché.
      news: sanitizeJustWatchEntries(parsed.news),
      leaving: sanitizeJustWatchEntries(parsed.leaving),
      jwTimestamp:
        typeof parsed.jwTimestamp === 'number' && Number.isFinite(parsed.jwTimestamp)
          ? parsed.jwTimestamp
          : null,
    };
    cacheMirror = normalized;
    return normalized;
  },
  async setCache(
    username: string,
    region: RegionCode,
    movies: CachedMovie[],
    truncated: boolean,
    news: JustWatchEntry[] | null,
    leaving: JustWatchEntry[] | null,
    jwTimestamp: number | null = null
  ): Promise<void> {
    const data: CachedData = {
      username,
      region,
      movies,
      truncated,
      news,
      leaving,
      jwTimestamp,
      timestamp: Date.now(),
    };
    try {
      await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(data));
      cacheMirror = data;
    } catch (e) {
      cacheMirror = undefined;
      throw e;
    }
  },
  // Cambio de usuario o región: invalida el escaneo en curso (y aborta sus peticiones)
  // sin borrar la caché, que ya se ignora si cambia usuario o región.
  invalidateScans(): void {
    bumpEpoch();
  },
  async getTmdbApiKey(): Promise<string | null> {
    if (tmdbKeyMirror === undefined) {
      const stored = await readStoredTmdbKey();
      // Una escritura terminada mientras se leía manda sobre esta lectura.
      if (tmdbKeyMirror === undefined) tmdbKeyMirror = stored || null;
    }
    if (tmdbKeyMirror) return tmdbKeyMirror;
    // Fallback a la clave del .env SOLO en desarrollo: en un build
    // distribuido la clave del desarrollador no debe precargarse en el
    // onboarding ni sobrevivir a "Borrar todo".
    if (!__DEV__) return null;
    const envKey = process.env.EXPO_PUBLIC_TMDB_API_KEY?.trim();
    return envKey || null;
  },
  // Las claves llegan ya recortadas desde los formularios y se cifran en SecureStore.
  async setTmdbApiKey(apiKey: string): Promise<void> {
    return writeTmdbKey(persistTmdbKey(apiKey), apiKey);
  },
  // Guarda la configuración del onboarding manteniendo consistencia entre
  // SecureStore (API Key cifrada) y AsyncStorage (preferencias): si falla el
  // guardado de preferencias, revierte la escritura de la clave.
  async saveSetup(
    username: string,
    apiKey: string,
    platforms: Record<PlatformKey, boolean>,
    region: RegionCode = DEFAULT_REGION
  ): Promise<void> {
    const previousKey = tmdbKeyMirror;
    try {
      await writeTmdbKey(persistTmdbKey(apiKey), apiKey);
      try {
        await AsyncStorage.multiSet([
          [USERNAME_KEY, username],
          [PLATFORMS_KEY, JSON.stringify(platforms)],
          [REGION_KEY, region],
        ]);
      } catch (e) {
        // Revertir SecureStore si falló el guardado de preferencias para no
        // dejar estado a medias.
        if (previousKey) {
          await writeTmdbKey(persistTmdbKey(previousKey), previousKey).catch(() => {});
        } else {
          await writeTmdbKey(removeStoredTmdbKey(), null).catch(() => {});
        }
        throw e;
      }
      regionMirror = region;
    } catch (e) {
      regionMirror = undefined;
      throw e;
    }
  },
  // Mantiene el idioma elegido por el usuario tras reiniciar los datos.
  async clearAll(): Promise<void> {
    bumpEpoch();
    try {
      await writeTmdbKey(
        Promise.all([
          removeStoredTmdbKey(),
          AsyncStorage.multiRemove([
            USERNAME_KEY,
            PLATFORMS_KEY,
            CACHE_KEY,
            LEGACY_TMDB_API_KEY_STORAGE,
            REGION_KEY,
          ]),
        ]).then(() => undefined),
        null
      );
      cacheMirror = null;
      regionMirror = DEFAULT_REGION;
    } catch (e) {
      cacheMirror = undefined;
      regionMirror = undefined;
      throw e;
    }
  },
};
