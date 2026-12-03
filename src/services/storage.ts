import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_PLATFORMS, PlatformKey } from '../constants/platforms';
import { DEFAULT_REGION, isValidRegion, RegionCode } from '../constants/regions';
import { detectDeviceLanguage } from '../i18n/format';
import { isValidLanguage, LanguageCode } from '../i18n/types';
import { WatchlistMovie } from './letterboxd';
import { JustWatchEntry } from './justwatch';

const USERNAME_KEY = '@letterwatch_username';
const PLATFORMS_KEY = '@letterwatch_platforms';
const CACHE_KEY = '@letterwatch_cache';
const TMDB_API_KEY_STORAGE = '@letterwatch_tmdb_api_key';
const REGION_KEY = '@letterwatch_region';
const LANGUAGE_KEY = '@letterwatch_language';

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
async function readJson(key: string): Promise<any | null> {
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
// petición y no debe ir a disco cada vez. Solo lo actualizan los métodos de
// este servicio que escriben la clave, así que no puede desincronizarse del
// disco. undefined = aún no leída (o una escritura falló y hay que releer).
let tmdbKeyMirror: string | null | undefined;

// Espejo en memoria de la caché de películas: evita releer y parsear ~100 KB
// de JSON cada vez que el usuario vuelve de Ajustes sin cambios.
let cacheMirror: CachedData | null | undefined;

// Espejos en memoria de región e idioma.
let regionMirror: RegionCode | undefined;
let languageMirror: LanguageCode | null | undefined;

// Escribe en disco y actualiza el espejo solo si la escritura fue bien.
async function writeTmdbKey(write: Promise<void>, next: string | null): Promise<void> {
  try {
    await write;
    tmdbKeyMirror = next;
  } catch (e) {
    tmdbKeyMirror = undefined;
    throw e;
  }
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
    // Merge con los defaults por si se añaden plataformas nuevas a la app
    // después de que el usuario guardara su selección.
    return { ...DEFAULT_PLATFORMS, ...parsed };
  },
  async setPlatforms(platforms: Record<PlatformKey, boolean>): Promise<void> {
    return AsyncStorage.setItem(PLATFORMS_KEY, JSON.stringify(platforms));
  },
  async getCache(): Promise<CachedData | null> {
    if (cacheMirror !== undefined) return cacheMirror;
    const parsed = await readJson(CACHE_KEY);
    if (!parsed) {
      cacheMirror = null;
      return null;
    }
    // Descarta cachés con formato antiguo o incompleto.
    const valid =
      typeof parsed.username === 'string' &&
      typeof parsed.timestamp === 'number' &&
      Array.isArray(parsed.movies) &&
      parsed.movies.every((m: CachedMovie) => Array.isArray(m?.flatrateProviderIds));
    if (!valid) {
      await AsyncStorage.removeItem(CACHE_KEY);
      cacheMirror = null;
      return null;
    }
    const normalized: CachedData = {
      ...parsed,
      // Retrocompatibilidad: las cachés previas a multi-región eran de ES.
      region: isValidRegion(parsed.region) ? parsed.region : DEFAULT_REGION,
      truncated: parsed.truncated === true,
      // Normalización retrocompatible: un campo JW raro nunca tira la caché.
      news: Array.isArray(parsed.news) ? parsed.news : null,
      leaving: Array.isArray(parsed.leaving) ? parsed.leaving : null,
      jwTimestamp: typeof parsed.jwTimestamp === 'number' ? parsed.jwTimestamp : null,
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
      const stored = await AsyncStorage.getItem(TMDB_API_KEY_STORAGE);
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
  // Las claves llegan ya recortadas desde los formularios.
  async setTmdbApiKey(apiKey: string): Promise<void> {
    return writeTmdbKey(AsyncStorage.setItem(TMDB_API_KEY_STORAGE, apiKey), apiKey);
  },
  // Guarda la configuración del onboarding en una sola escritura: un fallo
  // a medias no deja un usuario sin clave (o al revés) en disco.
  async saveSetup(
    username: string,
    apiKey: string,
    platforms: Record<PlatformKey, boolean>,
    region: RegionCode = DEFAULT_REGION
  ): Promise<void> {
    try {
      await writeTmdbKey(
        AsyncStorage.multiSet([
          [USERNAME_KEY, username],
          [TMDB_API_KEY_STORAGE, apiKey],
          [PLATFORMS_KEY, JSON.stringify(platforms)],
          [REGION_KEY, region],
        ]),
        apiKey
      );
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
        AsyncStorage.multiRemove([
          USERNAME_KEY,
          PLATFORMS_KEY,
          CACHE_KEY,
          TMDB_API_KEY_STORAGE,
          REGION_KEY,
        ]),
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
