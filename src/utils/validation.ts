import axios from 'axios';

// Usuarios de Letterboxd: letras ASCII, dígitos, guiones bajos o guiones.
// Bloquea traversal (".", ".."), barras, query strings, espacios y caracteres de control.
const LETTERBOXD_USERNAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}$/;

// Slugs de fichas de Letterboxd (ej. "kill-bill-vol-1").
// Bloquea path traversal (".."), barras, esquemas y caracteres de control en deep links.
const LETTERBOXD_SLUG_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,199}$/;

// Ruta de póster devuelta por TMDB (ej. "/abc123.jpg").
const TMDB_POSTER_PATH_RE = /^\/[a-zA-Z0-9_.-]{1,128}$/;

// URL completa de póster alojado en el CDN oficial de TMDB.
const TMDB_POSTER_URL_RE = /^https:\/\/image\.tmdb\.org\/t\/p\/[a-zA-Z0-9_]+\/[a-zA-Z0-9_.-]{1,128}$/;

// Prefijo de fecha ISO YYYY-MM-DD.
const ISO_DATE_PREFIX_RE = /^\d{4}-\d{2}-\d{2}/;

// Clave API v3 de TMDB: imprimible sin espacios ni caracteres de control ni
// separadores de URL; longitud razonable.
const TMDB_API_KEY_FORMAT_RE = /^[a-zA-Z0-9_-]{16,128}$/;

export function isValidLetterboxdUsername(value: unknown): value is string {
  return typeof value === 'string' && LETTERBOXD_USERNAME_RE.test(value);
}

export function isValidFilmSlug(value: unknown): value is string {
  return typeof value === 'string' && LETTERBOXD_SLUG_RE.test(value);
}

export function isSafeTmdbPosterPath(value: unknown): value is string {
  return typeof value === 'string' && TMDB_POSTER_PATH_RE.test(value) && !value.includes('..');
}

export function isSafeTmdbPosterUrl(value: unknown): value is string {
  return typeof value === 'string' && TMDB_POSTER_URL_RE.test(value) && !value.includes('..');
}

export function isIsoDatePrefix(value: unknown): value is string {
  return typeof value === 'string' && ISO_DATE_PREFIX_RE.test(value);
}

export function isValidTmdbApiKeyFormat(value: unknown): value is string {
  return typeof value === 'string' && TMDB_API_KEY_FORMAT_RE.test(value);
}

export function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

// Espera cancelable por AbortSignal: al abortar limpia el timer al instante
// para evitar timers colgados en memoria (p. ej. tras Retry-After).
export function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new axios.CanceledError('Aborted'));
  }
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new axios.CanceledError('Aborted'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
