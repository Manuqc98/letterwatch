import axios from 'axios';
import type { RegionCode } from '../constants/regions';
import { LANGUAGE_META } from '../i18n/types';
import { logError, toSanitizedError } from '../utils/safeLog';
import {
  isPositiveSafeInteger,
  isSafeTmdbPosterPath,
  isValidTmdbApiKeyFormat,
  sleepWithAbort,
} from '../utils/validation';
import { StorageService } from './storage';

const BASE_ORIGIN = 'https://api.themoviedb.org';
const BASE_URL = `${BASE_ORIGIN}/3`;
// w342 cubre con holgura tarjetas de ~105-120dp en pantallas 3x y ahorra ~50%
// de ancho de banda y RAM de decodificación respecto a w500.
const POSTER_BASE_URL = 'https://image.tmdb.org/t/p/w342';
// Sin timeout, una conexión colgada no resuelve nunca (OkHttp de RN no
// pone ninguno) y el escaneo se queda bloqueado. Al vencer cuenta como un
// fallo más: la película conserva su dato anterior.
const TIMEOUT_MS = 10000;
const VALIDATE_TIMEOUT_MS = 6000;
const MAX_RETRY_AFTER_MS = 10000;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_VALIDATE_RESPONSE_BYTES = 64 * 1024;

// Errores que invalidan el escaneo entero, no solo una película: el llamante
// los distingue de un fallo puntual de red sin conocer los códigos HTTP.
export type TmdbErrorCode = 'INVALID_KEY' | 'NOT_CONFIGURED';
export type TmdbKeyCheckError = 'V4_TOKEN' | 'INVALID_KEY' | 'NETWORK';

export class TmdbError extends Error {
  code: TmdbErrorCode;
  constructor(code: TmdbErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

// Error interno para propagar Retry-After acotado sin filtrar el AxiosError
// (que contiene config.params.api_key).
class TmdbRateLimitError extends Error {
  retryAfterMs: number;
  constructor(retryAfterMs: number) {
    super('TMDB rate limit exceeded.');
    this.retryAfterMs = retryAfterMs;
  }
}

function assertTmdbOrigin(response: { request?: { responseURL?: unknown } }): void {
  const responseURL = response.request?.responseURL;
  if (typeof responseURL === 'string' && responseURL.length > 0 && !responseURL.startsWith(`${BASE_ORIGIN}/`)) {
    throw new Error('Unexpected redirect from TMDB endpoint.');
  }
}

function parseRetryAfterMs(headerValue: unknown, fallbackMs: number): number {
  const seconds = Number(headerValue);
  if (!Number.isFinite(seconds) || seconds <= 0) return fallbackMs;
  return Math.min(Math.round(seconds * 1000), MAX_RETRY_AFTER_MS);
}

// La clave vive solo en StorageService (cifrada en SecureStore + espejo en memoria):
// leerla en cada petición sigue cualquier cambio hecho en Ajustes sin sincronizar nada.
async function requireApiKey(): Promise<string> {
  const key = await StorageService.getTmdbApiKey();
  if (!key) throw new TmdbError('NOT_CONFIGURED', 'TMDB API key not configured.');
  return key;
}

async function resolveTmdbLanguage(explicit?: string): Promise<string> {
  if (explicit) return explicit;
  const lang = await StorageService.getEffectiveLanguage();
  return LANGUAGE_META[lang].tmdbLanguage;
}

// Nunca deja escapar un AxiosError crudo fuera de este módulo: los objetos
// AxiosError incluyen config.params.api_key y podrían filtrarse en logs.
async function tmdbGet(url: string, params: Record<string, unknown>, signal?: AbortSignal) {
  try {
    const response = await axios.get(url, {
      params,
      timeout: TIMEOUT_MS,
      signal,
      maxRedirects: 0,
      maxContentLength: MAX_RESPONSE_BYTES,
      maxBodyLength: MAX_RESPONSE_BYTES,
    });
    assertTmdbOrigin(response);
    return response;
  } catch (error) {
    if (axios.isCancel(error) || signal?.aborted) {
      throw new axios.CanceledError('Aborted');
    }
    if (axios.isAxiosError(error)) {
      if (error.response?.status === 401) {
        throw new TmdbError('INVALID_KEY', 'TMDB rejected the API key.');
      }
      if (error.response?.status === 429) {
        throw new TmdbRateLimitError(parseRetryAfterMs(error.response.headers?.['retry-after'], 1100));
      }
    }
    throw toSanitizedError(error, 'TMDB request failed');
  }
}

// 401 = clave rechazada; cualquier otro error = la clave no se pudo comprobar.
async function isValidKey(apiKey: string): Promise<boolean> {
  try {
    const response = await axios.get(`${BASE_URL}/authentication`, {
      params: { api_key: apiKey },
      timeout: VALIDATE_TIMEOUT_MS,
      maxRedirects: 0,
      maxContentLength: MAX_VALIDATE_RESPONSE_BYTES,
      maxBodyLength: MAX_VALIDATE_RESPONSE_BYTES,
    });
    assertTmdbOrigin(response);
    return response.data?.success === true;
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 401) {
      return false;
    }
    throw toSanitizedError(error, 'TMDB authentication check failed');
  }
}

interface TmdbProvider {
  provider_id: number;
  provider_name?: string;
  logo_path?: string;
}

interface TmdbSearchResult {
  id: number;
  release_date?: string;
}

export interface MovieStatus {
  flatrateProviderIds: number[]; // todos los providers flatrate de la región consultada
  voteAverage: number | null; // nota del público TMDB (null si no hay votos)
  posterUrl: string | null;
  genreIds: number[]; // géneros TMDB (ver constants/genres.ts)
  runtime: number | null; // duración en minutos (null si TMDB devuelve 0 o falta)
}

// Reintento único ante rate-limit (429), respetando Retry-After acotado y cancelable.
// Vive en el servicio: si el 2º intento también falla, el error se propaga
// (ya sanitizado, sin api_key) y el llamante conserva el dato anterior de esa película.
async function getWithRetry(url: string, params: Record<string, unknown>, signal?: AbortSignal) {
  try {
    return await tmdbGet(url, params, signal);
  } catch (error) {
    if (axios.isCancel(error) || signal?.aborted) throw error;
    if (error instanceof TmdbRateLimitError) {
      await sleepWithAbort(error.retryAfterMs, signal);
      return tmdbGet(url, params, signal);
    }
    throw error;
  }
}

// Los errores de red/API se propagan al llamante: un fallo de TMDB no es lo
// mismo que "película no encontrada" o "sin plataformas", y no debe cachearse
// como tal. Una clave rechazada o ausente llega como TmdbError.
export const TMDBService = {
  // Comprobación de la clave (ya recortada) para onboarding y Ajustes.
  // Devuelve el código de error para que la UI lo traduzca, o null si es válida.
  async checkKey(apiKey: string): Promise<TmdbKeyCheckError | null> {
    // La página de API de TMDB muestra antes el "API Read Access Token" (v4,
    // un JWT) que la "API Key" (v3) que usa la app: es el error más común.
    if (apiKey.startsWith('eyJ') && apiKey.split('.').length === 3) {
      return 'V4_TOKEN';
    }
    // Evita enviar claves con caracteres de control, espacios o longitudes inválidas.
    if (!isValidTmdbApiKeyFormat(apiKey)) {
      return 'INVALID_KEY';
    }
    try {
      const valid = await isValidKey(apiKey);
      return valid ? null : 'INVALID_KEY';
    } catch (e) {
      logError('Error validating TMDB key:', e);
      return 'NETWORK';
    }
  },

  // Resuelve título (+año) → id de TMDB. Solo hace falta para películas
  // nuevas: el id se cachea para siempre. Si con año exacto no hay resultado
  // (p. ej. año de festival en Letterboxd vs estreno comercial en TMDB),
  // reintenta sin año aceptando coincidencia a ±1 año.
  async searchMovie(
    title: string,
    year?: string,
    signal?: AbortSignal,
    tmdbLanguage?: string
  ): Promise<number | null> {
    const [apiKey, language] = await Promise.all([
      requireApiKey(),
      resolveTmdbLanguage(tmdbLanguage),
    ]);
    const response = await getWithRetry(
      `${BASE_URL}/search/movie`,
      {
        api_key: apiKey,
        query: title,
        language,
        ...(year ? { year } : {}),
      },
      signal
    );

    const exactId = response.data?.results?.[0]?.id;
    if (isPositiveSafeInteger(exactId)) return exactId;
    if (!year) return null;

    const targetYear = parseInt(year, 10);
    if (Number.isNaN(targetYear)) return null;

    const fallback = await getWithRetry(
      `${BASE_URL}/search/movie`,
      {
        api_key: apiKey,
        query: title,
        language,
      },
      signal
    );
    const results: TmdbSearchResult[] = Array.isArray(fallback.data?.results)
      ? fallback.data.results
      : [];
    const fuzzy = results.find((r) => {
      if (!isPositiveSafeInteger(r?.id)) return false;
      const y = typeof r.release_date === 'string' ? parseInt(r.release_date.slice(0, 4), 10) : NaN;
      return !Number.isNaN(y) && Math.abs(y - targetYear) <= 1;
    });
    return fuzzy && isPositiveSafeInteger(fuzzy.id) ? fuzzy.id : null;
  },

  // Estado completo en UNA petición: providers flatrate de la región elegida,
  // nota, póster, géneros y duración (append_to_response combina detalles+providers).
  async getMovieStatus(
    tmdbId: number,
    region: RegionCode,
    signal?: AbortSignal,
    tmdbLanguage?: string
  ): Promise<MovieStatus> {
    if (!isPositiveSafeInteger(tmdbId)) {
      throw new Error('Invalid TMDB movie ID.');
    }
    const [apiKey, language] = await Promise.all([
      requireApiKey(),
      resolveTmdbLanguage(tmdbLanguage),
    ]);
    const response = await getWithRetry(
      `${BASE_URL}/movie/${tmdbId}`,
      {
        api_key: apiKey,
        language,
        append_to_response: 'watch/providers',
      },
      signal
    );

    const data = response.data ?? {};
    const rawFlatrate: unknown[] = Array.isArray(data['watch/providers']?.results?.[region]?.flatrate)
      ? data['watch/providers'].results[region].flatrate
      : [];
    const flatrateProviderIds = rawFlatrate
      .map((provider) => (provider as TmdbProvider)?.provider_id)
      .filter((id): id is number => isPositiveSafeInteger(id));

    const hasVotes =
      typeof data.vote_average === 'number' &&
      Number.isFinite(data.vote_average) &&
      typeof data.vote_count === 'number' &&
      data.vote_count > 0;
    const runtime =
      typeof data.runtime === 'number' && Number.isFinite(data.runtime) && data.runtime > 0
        ? data.runtime
        : null;
    const posterUrl = isSafeTmdbPosterPath(data.poster_path)
      ? `${POSTER_BASE_URL}${data.poster_path}`
      : null;
    const genreIds = Array.isArray(data.genres)
      ? data.genres
          .map((genre: { id?: unknown }) => genre?.id)
          .filter((id: unknown): id is number => isPositiveSafeInteger(id))
      : [];

    return {
      flatrateProviderIds,
      voteAverage: hasVotes ? data.vote_average : null,
      posterUrl,
      genreIds,
      runtime,
    };
  },

  // Variante ligera (~1 KB) para películas cuyos metadatos (póster, géneros,
  // duración, nota) se refrescaron recientemente: consulta solo disponibilidad
  // en la región seleccionada.
  async getWatchProviders(
    tmdbId: number,
    region: RegionCode,
    signal?: AbortSignal
  ): Promise<number[]> {
    if (!isPositiveSafeInteger(tmdbId)) {
      throw new Error('Invalid TMDB movie ID.');
    }
    const response = await getWithRetry(
      `${BASE_URL}/movie/${tmdbId}/watch/providers`,
      {
        api_key: await requireApiKey(),
      },
      signal
    );

    const rawFlatrate: unknown[] = Array.isArray(response.data?.results?.[region]?.flatrate)
      ? response.data.results[region].flatrate
      : [];
    return rawFlatrate
      .map((provider) => (provider as TmdbProvider)?.provider_id)
      .filter((id): id is number => isPositiveSafeInteger(id));
  },
};
