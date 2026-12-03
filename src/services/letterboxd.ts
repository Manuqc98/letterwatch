import axios from 'axios';

export interface WatchlistMovie {
  id: string; // slug de Letterboxd (p.ej. "kill-bill-vol-1")
  title: string;
  year?: string;
}

export interface WatchlistResult {
  movies: WatchlistMovie[];
  truncated: boolean; // la watchlist tiene más páginas de las que se analizan
}

export interface FetchWatchlistOptions {
  signal?: AbortSignal;
  // Se dispara en cuanto llega cada página (en orden) para solapar TMDB con
  // la descarga de las páginas restantes de Letterboxd.
  onPage?: (pageMovies: WatchlistMovie[], meta: { page: number; totalPages: number }) => void;
}

export type LetterboxdErrorCode = 'USER_NOT_FOUND' | 'NETWORK';

export class LetterboxdError extends Error {
  code: LetterboxdErrorCode;
  username?: string;
  page?: number;
  constructor(
    code: LetterboxdErrorCode,
    message: string,
    meta?: { username?: string; page?: number }
  ) {
    super(message);
    this.code = code;
    this.username = meta?.username;
    this.page = meta?.page;
  }
}

// Letterboxd muestra 28 películas por página → tope de 280.
const MAX_PAGES = 10;
// Páginas descargadas a la vez (tras la primera).
const PAGE_CONCURRENCY = 6;
// OkHttp en Android no pone timeout por defecto: sin esto una conexión colgada
// dejaría el escaneo bloqueado indefinidamente.
const TIMEOUT_MS = 12000;

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
  nbsp: ' ',
};

function decodeHtmlEntities(str: string): string {
  if (!str.includes('&')) return str;
  return str.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    const lower = entity.toLowerCase();
    if (lower in NAMED_ENTITIES) return NAMED_ENTITIES[lower];
    if (lower.startsWith('#x')) {
      const code = parseInt(lower.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    if (lower.startsWith('#')) {
      const code = parseInt(lower.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return match;
  });
}

// El nombre viene como "Título (Año)"; el año puede faltar.
function parseItemName(rawName: string): { title: string; year?: string } {
  const match = rawName.match(/^(.*?)(?:\s+\((\d{4})\))?$/);
  if (!match) return { title: rawName };
  return { title: match[1], year: match[2] || undefined };
}

function readAttr(tag: string, name: string): string | null {
  const re = new RegExp(`\\b${name}="([^"]*)"`, 'i');
  const m = tag.match(re);
  return m ? decodeHtmlEntities(m[1]) : null;
}

// Parser ligero sin DOM completo (Cheerio tardaba cientos de ms/página en Hermes):
// extrae solo los bloques div.react-component con data-item-slug + data-item-name.
export function parseMoviesHtml(html: string): WatchlistMovie[] {
  const movies: WatchlistMovie[] = [];
  const seen = new Set<string>();
  const divRe = /<div\b[^>]*\bdata-item-slug="[^"]+"[^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = divRe.exec(html)) !== null) {
    const tag = match[0];
    if (!/\bclass="[^"]*\breact-component\b/i.test(tag)) continue;
    const slug = readAttr(tag, 'data-item-slug');
    const rawName = readAttr(tag, 'data-item-name');
    if (slug && rawName && !seen.has(slug)) {
      seen.add(slug);
      const { title, year } = parseItemName(rawName);
      movies.push({ id: slug, title, year });
    }
  }
  return movies;
}

// Total de páginas según los números de la paginación ("… 23" incluido).
export function parseTotalPagesHtml(html: string): number {
  let total = 1;
  const liRe = /<li\b[^>]*\bclass="[^"]*\bpaginate-page\b[^"]*"[^>]*>([\s\S]*?)<\/li>/gi;
  let match: RegExpExecArray | null;
  while ((match = liRe.exec(html)) !== null) {
    const text = match[1].replace(/<[^>]+>/g, '').trim();
    const n = parseInt(text, 10);
    if (!Number.isNaN(n) && n > total) total = n;
  }
  return total;
}

export function parseHasNextHtml(html: string): boolean {
  return /<a\b[^>]*\bclass="[^"]*\bnext\b[^"]*"[^>]*>/i.test(html);
}

function isAbortError(error: unknown): boolean {
  return axios.isCancel(error) || (error instanceof Error && error.name === 'CanceledError');
}

async function fetchPageHtml(
  username: string,
  page: number,
  signal?: AbortSignal
): Promise<string> {
  const url = `https://letterboxd.com/${encodeURIComponent(username)}/watchlist/page/${page}/`;
  const request = () =>
    axios.get<string>(url, {
      headers: { 'User-Agent': USER_AGENT },
      timeout: TIMEOUT_MS,
      signal,
    });

  try {
    const response = await request();
    return response.data;
  } catch (error) {
    if (isAbortError(error)) throw error;
    if (axios.isAxiosError(error) && error.response?.status === 404) {
      throw new LetterboxdError(
        'USER_NOT_FOUND',
        `Letterboxd user "${username}" not found.`,
        { username }
      );
    }
    // Reintento único ante rate-limit (429) o timeout puntual.
    const retryable =
      axios.isAxiosError(error) &&
      (error.response?.status === 429 || error.code === 'ECONNABORTED');
    if (retryable && !signal?.aborted) {
      const retryAfter = Number(error.response?.headers?.['retry-after']);
      const waitMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1000;
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      if (signal?.aborted) throw new axios.CanceledError('Aborted');
      try {
        const response = await request();
        return response.data;
      } catch (retryError) {
        if (isAbortError(retryError)) throw retryError;
      }
    }
    throw new LetterboxdError('NETWORK', `Could not read watchlist page ${page}.`, { page });
  }
}

export const LetterboxdService = {
  async fetchWatchlist(
    username: string,
    options?: FetchWatchlistOptions
  ): Promise<WatchlistResult> {
    const { signal, onPage } = options ?? {};
    const firstHtml = await fetchPageHtml(username, 1, signal);
    const firstMovies = parseMoviesHtml(firstHtml);
    if (firstMovies.length === 0) {
      return { movies: [], truncated: false }; // watchlist vacía o privada
    }

    const totalPages = parseTotalPagesHtml(firstHtml);
    const hasNext = parseHasNextHtml(firstHtml);
    const cappedTotal = Math.min(totalPages, MAX_PAGES);
    const movies: WatchlistMovie[] = [...firstMovies];

    onPage?.(firstMovies, { page: 1, totalPages: cappedTotal });

    if (totalPages === 1 && hasNext) {
      // Paginación sin números de página (markup inesperado): recorrido
      // secuencial clásico como red de seguridad.
      let page = 2;
      let more = true;
      while (more && page <= MAX_PAGES) {
        const html = await fetchPageHtml(username, page, signal);
        const pageMovies = parseMoviesHtml(html);
        if (pageMovies.length === 0) break;
        movies.push(...pageMovies);
        onPage?.(pageMovies, { page, totalPages: page });
        more = parseHasNextHtml(html);
        page++;
      }
      return { movies, truncated: more && page > MAX_PAGES };
    }

    // Resto de páginas en paralelo (lotes), entregadas en orden de página.
    for (let start = 2; start <= cappedTotal; start += PAGE_CONCURRENCY) {
      const pages: number[] = [];
      for (let p = start; p < start + PAGE_CONCURRENCY && p <= cappedTotal; p++) {
        pages.push(p);
      }
      const htmls = await Promise.all(pages.map((p) => fetchPageHtml(username, p, signal)));
      for (let idx = 0; idx < htmls.length; idx++) {
        const pageMovies = parseMoviesHtml(htmls[idx]);
        movies.push(...pageMovies);
        onPage?.(pageMovies, { page: pages[idx], totalPages: cappedTotal });
      }
    }

    return { movies, truncated: totalPages > MAX_PAGES };
  },
};
