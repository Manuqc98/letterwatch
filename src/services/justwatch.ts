import axios from 'axios';
import { getJwPackagesForRegion } from '../constants/platforms';
import { DEFAULT_REGION, type RegionCode } from '../constants/regions';
import { isIsoDatePrefix, isPositiveSafeInteger } from '../utils/validation';

// API GraphQL NO OFICIAL de JustWatch (la misma que usa su web, sin auth).
// Puede cambiar o romperse sin aviso: el llamante debe capturar errores y
// degradar (News/WatchOut muestran datos cacheados o un aviso; Ready no
// depende de este servicio en absoluto).
export interface JustWatchEntry {
  tmdbId: number; // entero validado (sin sufijo ":temporada")
  providerId: number; // packageId de JW == provider id de TMDB
  date: string; // ISO: availableFromTime (NEW) | availableTo (LEAVING_SOON)
}

export interface NewOnPlatformsOptions {
  region?: RegionCode;
  language?: string;
  // Si ya tenemos caché reciente de novedades, solo se consultan los días
  // transcurridos (+ margen de solape) en lugar de los 14 días completos.
  sinceMs?: number | null;
  existing?: JustWatchEntry[] | null;
  signal?: AbortSignal;
}

export interface LeavingSoonOptions {
  region?: RegionCode;
  language?: string;
  signal?: AbortSignal;
}

const ENDPOINT_ORIGIN = 'https://apis.justwatch.com';
const ENDPOINT = `${ENDPOINT_ORIGIN}/graphql`;
const TIMEOUT_MS = 8000; // JW nunca debe bloquear un escaneo
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
const MAX_REQUEST_BYTES = 64 * 1024;
const PAGE_SIZE = 100;
const MAX_LEAVING_PAGES = 8; // tope duro ~800 títulos
const NEW_LOOKBACK_DAYS = 14;
const MAX_NEW_PAGES_PER_DAY = 3; // hay días con >100 novedades (verificado)
const DAY_CONCURRENCY = 5; // evita ráfagas de 14 peticiones simultáneas a JW
// Las listas de JW traen fechas fuera de rango (novedades re-listadas con
// availableFromTime antiguo, salidas hasta un año vista): se recortan a
// ventanas que respondan a "recién añadida" y "se va pronto".
const LEAVING_WINDOW_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

const NEW_TITLES_QUERY = `
query GetNewTitles($country: Country!, $language: Language!, $date: Date!, $first: Int!, $after: String, $pageType: NewPageType!, $filter: TitleFilter) {
  newTitles(country: $country, date: $date, first: $first, after: $after, pageType: $pageType, filter: $filter) {
    pageInfo { hasNextPage endCursor }
    edges {
      newOffer(platform: WEB) {
        package { packageId }
        availableTo
        availableFromTime
      }
      node {
        content(country: $country, language: $language) {
          externalIds { tmdbId }
        }
      }
    }
  }
}`;

interface PageResult {
  entries: { tmdbId: number; providerId: number; availableTo: string | null; availableFrom: string | null }[];
  hasNextPage: boolean;
  endCursor: string | null;
}

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

async function queryPage(
  region: RegionCode,
  language: string,
  pageType: 'NEW' | 'LEAVING_SOON',
  date: string,
  after?: string,
  signal?: AbortSignal
): Promise<PageResult> {
  const packages = getJwPackagesForRegion(region);
  const response = await axios.post(
    ENDPOINT,
    {
      query: NEW_TITLES_QUERY,
      variables: {
        country: region,
        language,
        date,
        first: PAGE_SIZE,
        after: after ?? null,
        pageType,
        filter: { packages, objectTypes: ['MOVIE'] },
      },
    },
    {
      timeout: TIMEOUT_MS,
      signal,
      headers: { 'Content-Type': 'application/json' },
      maxRedirects: 0,
      maxContentLength: MAX_RESPONSE_BYTES,
      maxBodyLength: MAX_REQUEST_BYTES,
    }
  );

  const responseURL = response.request?.responseURL;
  if (
    typeof responseURL === 'string' &&
    responseURL.length > 0 &&
    !responseURL.startsWith(`${ENDPOINT_ORIGIN}/`)
  ) {
    throw new Error('JustWatch GraphQL: unexpected redirect');
  }

  const data = response.data?.data?.newTitles;
  if (!data || typeof data !== 'object') {
    throw new Error('JustWatch GraphQL: empty response');
  }

  const entries: PageResult['entries'] = [];
  const edges = Array.isArray(data.edges) ? data.edges : [];
  for (const edge of edges) {
    const offer = edge?.newOffer;
    const rawTmdbId = edge?.node?.content?.externalIds?.tmdbId;
    // Cinturón y tirantes además de objectTypes MOVIE: las series llegan
    // con tmdbId "12345:2" (id:temporada) → descartar.
    if (!offer || rawTmdbId == null || String(rawTmdbId).includes(':')) continue;
    const tmdbId = Number(rawTmdbId);
    const providerId = offer.package?.packageId;
    if (!isPositiveSafeInteger(tmdbId) || !isPositiveSafeInteger(providerId)) continue;
    entries.push({
      tmdbId,
      providerId,
      availableTo: isIsoDatePrefix(offer.availableTo) ? offer.availableTo : null,
      availableFrom: isIsoDatePrefix(offer.availableFromTime) ? offer.availableFromTime : null,
    });
  }

  return {
    entries,
    hasNextPage: data.pageInfo?.hasNextPage === true,
    endCursor: typeof data.pageInfo?.endCursor === 'string' ? data.pageInfo.endCursor : null,
  };
}

export const JustWatchService = {
  // La lista NEW está anclada al parámetro date: consulta en incremental los
  // días desde el último fetch (+ 2 de solape) si ya hay caché, o los últimos
  // NEW_LOOKBACK_DAYS días completos, con concurrencia acotada.
  async getNewOnPlatforms(options?: NewOnPlatformsOptions): Promise<JustWatchEntry[]> {
    const {
      region = DEFAULT_REGION,
      language = 'en',
      sinceMs,
      existing,
      signal,
    } = options ?? {};
    const today = new Date();

    let daysToFetch = NEW_LOOKBACK_DAYS;
    if (existing && sinceMs != null) {
      const elapsedDays = Math.ceil(Math.max(0, today.getTime() - sinceMs) / DAY_MS);
      // 2 días de margen para cubrir retrasos de indexación en JustWatch.
      daysToFetch = Math.min(NEW_LOOKBACK_DAYS, Math.max(2, elapsedDays + 2));
    }

    const dates: string[] = [];
    for (let i = 0; i < daysToFetch; i++) {
      dates.push(isoDay(new Date(today.getTime() - i * DAY_MS)));
    }

    const fetchDay = async (date: string) => {
      const entries: PageResult['entries'] = [];
      let after: string | undefined;
      for (let page = 0; page < MAX_NEW_PAGES_PER_DAY; page++) {
        if (signal?.aborted) throw new axios.CanceledError('Aborted');
        const result = await queryPage(region, language, 'NEW', date, after, signal);
        entries.push(...result.entries);
        if (!result.hasNextPage || !result.endCursor) break;
        after = result.endCursor;
      }
      return entries;
    };

    // Pool acotado de días en paralelo (DAY_CONCURRENCY).
    const pages: PageResult['entries'][] = [];
    let cursor = 0;
    const worker = async () => {
      while (cursor < dates.length) {
        if (signal?.aborted) return;
        const date = dates[cursor++];
        try {
          pages.push(await fetchDay(date));
        } catch (err) {
          if (axios.isCancel(err) || signal?.aborted) return;
          // Días individuales caídos se toleran; si fallan todos, se lanza abajo.
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(DAY_CONCURRENCY, dates.length) }, worker));

    if (signal?.aborted) throw new axios.CanceledError('Aborted');
    if (pages.length === 0) {
      throw new Error('JustWatch: all new-arrivals queries failed');
    }

    // Solo cuenta como novedad lo llegado dentro de la ventana (JW re-lista
    // a veces títulos con availableFromTime de hace meses).
    const cutoff = isoDay(new Date(today.getTime() - NEW_LOOKBACK_DAYS * DAY_MS));

    // Dedupe por película+plataforma conservando la fecha más reciente
    // (fusionando con la caché previa cuando el fetch fue incremental).
    const byKey = new Map<string, JustWatchEntry>();
    if (existing && daysToFetch < NEW_LOOKBACK_DAYS) {
      for (const prev of existing) {
        if (!isIsoDatePrefix(prev.date) || prev.date.slice(0, 10) < cutoff) continue;
        byKey.set(`${prev.tmdbId}:${prev.providerId}`, prev);
      }
    }
    for (const page of pages) {
      for (const e of page) {
        const date = e.availableFrom;
        if (!date || date.slice(0, 10) < cutoff) continue;
        const key = `${e.tmdbId}:${e.providerId}`;
        const prev = byKey.get(key);
        if (!prev || date > prev.date) {
          byKey.set(key, { tmdbId: e.tmdbId, providerId: e.providerId, date });
        }
      }
    }
    return [...byKey.values()];
  },

  // LEAVING_SOON es una lista completa hacia delante (~600 títulos para
  // nuestras plataformas, sin orden garantizado por availableTo): se pagina
  // por cursor con un tope duro.
  async getLeavingSoon(options?: LeavingSoonOptions): Promise<JustWatchEntry[]> {
    const { region = DEFAULT_REGION, language = 'en', signal } = options ?? {};
    const now = new Date();
    const today = isoDay(now);
    // "Se va pronto" = dentro de la ventana; la lista de JW llega a un año vista.
    const horizon = isoDay(new Date(now.getTime() + LEAVING_WINDOW_DAYS * DAY_MS));
    const byKey = new Map<string, JustWatchEntry>();
    let after: string | undefined;

    for (let page = 0; page < MAX_LEAVING_PAGES; page++) {
      if (signal?.aborted) throw new axios.CanceledError('Aborted');
      const result = await queryPage(region, language, 'LEAVING_SOON', today, after, signal);
      for (const e of result.entries) {
        const date = e.availableTo;
        if (!date || date > horizon) continue;
        const key = `${e.tmdbId}:${e.providerId}`;
        const prev = byKey.get(key);
        // Se conserva la fecha de salida más próxima.
        if (!prev || date < prev.date) {
          byKey.set(key, { tmdbId: e.tmdbId, providerId: e.providerId, date });
        }
      }
      if (!result.hasNextPage || !result.endCursor) break;
      after = result.endCursor;
    }
    return [...byKey.values()];
  },
};
