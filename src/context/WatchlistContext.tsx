import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import axios from 'axios';
import { Button, Dialog, Portal, Text } from 'react-native-paper';
import { useFocusEffect, useRouter } from 'expo-router';
import { StorageService, CachedData, CachedMovie, STALE_AFTER_DAYS } from '../services/storage';
import { LetterboxdService, LetterboxdError, WatchlistMovie } from '../services/letterboxd';
import { TMDBService, TmdbError } from '../services/tmdb';
import { JustWatchService, JustWatchEntry } from '../services/justwatch';
import { PlatformKey, DEFAULT_PLATFORMS, matchPlatforms } from '../constants/platforms';
import { DEFAULT_REGION, type RegionCode } from '../constants/regions';
import { formatDayMonth } from '../i18n/format';
import { DEFAULT_LANGUAGE, type LanguageCode } from '../i18n/types';
import { logError } from '../utils/safeLog';
import { useLanguage } from './LanguageContext';

export type VisibleMovie = CachedMovie & { matched: PlatformKey[] };
export type NewsMovie = VisibleMovie & { availableFrom: string; newOn: PlatformKey[] };
export type LeavingMovie = VisibleMovie & { availableTo: string; singlePlatform: boolean };

export type DialogState = {
  icon: string;
  title: string;
  message: string;
  actions?: { label: string; onPress?: () => void }[];
} | null;

// Pool continuo de workers contra TMDB (admite ~50 req/s; con 24 workers
// continuos no hay barreras por lote y el retry de 429 cubre posibles picos).
const TMDB_CONCURRENCY = 24;
// Los metadatos estáticos (póster, géneros, duración, nota) se refrescan al
// completo cada 14 días; entre medias basta /watch/providers (~1 KB).
const META_REFRESH_MS = 14 * 24 * 60 * 60 * 1000;
// JustWatch se reutiliza sin volver a consultar si se actualizó hace < 6 h.
const JW_TTL_MS = 6 * 60 * 60 * 1000;
const PROGRESS_THROTTLE_MS = 120;
const GRID_FLUSH_THROTTLE_MS = 400;

export function fmtDay(iso: string, language: LanguageCode = DEFAULT_LANGUAGE): string {
  return formatDayMonth(iso, language);
}

function isoDayFromMs(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function ratingKey(movie: CachedMovie): number {
  return movie.voteAverage != null ? Math.round(movie.voteAverage * 10) : -1;
}

// Orden de Ready: nota (a 1 decimal, como se muestra) desc → año reciente → alfabético.
function compareByRating(a: CachedMovie, b: CachedMovie, language: LanguageCode): number {
  const ratingA = ratingKey(a);
  const ratingB = ratingKey(b);
  if (ratingA !== ratingB) return ratingB - ratingA;
  const yearA = a.year ? parseInt(a.year, 10) : 0;
  const yearB = b.year ? parseInt(b.year, 10) : 0;
  if (yearA !== yearB) return yearB - yearA;
  return a.title.localeCompare(b.title, language);
}

function hasFreshMetadata(movie: CachedMovie | undefined, tmdbId: number, now: number): boolean {
  if (!movie || movie.tmdbId !== tmdbId) return false;
  if (movie.genreIds === undefined || movie.runtime === undefined || movie.voteAverage === undefined) {
    return false;
  }
  // Migra progresivamente pósters antiguos de w500 a w342 en el siguiente escaneo.
  if (movie.posterUrl?.includes('/t/p/w500/')) return false;
  return movie.metaUpdatedAt != null && now - movie.metaUpdatedAt < META_REFRESH_MS;
}

function isAbortError(error: unknown): boolean {
  return axios.isCancel(error) || (error instanceof Error && error.name === 'CanceledError');
}

interface ScanProgressValue {
  isLoading: boolean;
  progress: number | null;
  progressMsg: string;
}

interface WatchlistContextValue {
  configured: boolean | null;
  region: RegionCode;
  userPlatforms: Record<PlatformKey, boolean>;
  allMovies: CachedMovie[];
  readyMovies: VisibleMovie[];
  newsMovies: NewsMovie[];
  leavingMovies: LeavingMovie[];
  lastUpdated: number | null;
  truncated: boolean;
  isStale: boolean;
  isLoading: boolean;
  jwAvailable: boolean; // hay datos JW (frescos o cacheados)
  jwStale: boolean; // el último refresh no pudo actualizar JW
  jwFetchFailed: boolean; // la última consulta a JW falló (haya caché o no)
  refresh: () => Promise<void>;
  showDialog: (dialog: NonNullable<DialogState>) => void;
}

const WatchlistContext = createContext<WatchlistContextValue | null>(null);
const ScanProgressContext = createContext<ScanProgressValue | null>(null);

export function useWatchlist(): WatchlistContextValue {
  const value = useContext(WatchlistContext);
  if (!value) throw new Error('useWatchlist must be used inside WatchlistProvider');
  return value;
}

// Contexto separado para la barra de progreso: sus actualizaciones frecuentes
// no re-renderizan las 3 cuadrículas de películas.
export function useScanProgress(): ScanProgressValue {
  const value = useContext(ScanProgressContext);
  if (!value) throw new Error('useScanProgress must be used inside WatchlistProvider');
  return value;
}

export function WatchlistProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { language, meta, t } = useLanguage();
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [region, setRegion] = useState<RegionCode>(DEFAULT_REGION);
  const [userPlatforms, setUserPlatforms] = useState<Record<PlatformKey, boolean>>(DEFAULT_PLATFORMS);
  const [allMovies, setAllMovies] = useState<CachedMovie[]>([]);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [progressMsg, setProgressMsg] = useState('');
  const [progress, setProgress] = useState<number | null>(null); // null = indeterminado
  const [jwNews, setJwNews] = useState<JustWatchEntry[] | null>(null);
  const [jwLeaving, setJwLeaving] = useState<JustWatchEntry[] | null>(null);
  const [jwTimestamp, setJwTimestamp] = useState<number | null>(null);
  const [jwFetchFailed, setJwFetchFailed] = useState(false);
  const [dialog, setDialog] = useState<DialogState>(null);

  // El Dialog sigue montado ~220ms durante su animación de cierre: se
  // renderiza el último contenido no nulo para que no parpadee al fallback.
  const lastDialogRef = useRef<NonNullable<DialogState> | null>(null);
  if (dialog) lastDialogRef.current = dialog;
  const dialogContent = dialog ?? lastDialogRef.current;

  // Refs para mantener `refresh` estable y evitar recargas redundantes en focus.
  const isRefreshingRef = useRef(false);
  const allMoviesRef = useRef(allMovies);
  allMoviesRef.current = allMovies;
  const jwNewsRef = useRef(jwNews);
  jwNewsRef.current = jwNews;
  const jwLeavingRef = useRef(jwLeaving);
  jwLeavingRef.current = jwLeaving;
  const jwTimestampRef = useRef(jwTimestamp);
  jwTimestampRef.current = jwTimestamp;
  const tRef = useRef(t);
  tRef.current = t;
  const metaRef = useRef(meta);
  metaRef.current = meta;

  const lastAppliedRef = useRef<{
    username: string | null;
    region: RegionCode;
    cacheTimestamp: number | null;
    platformsKey: string;
  }>({ username: null, region: DEFAULT_REGION, cacheTimestamp: null, platformsKey: '' });

  // Vuelca la caché en el estado. Una caché de otro usuario o de otra región
  // no vale: se deja la vista vacía hasta que el usuario pulse Actualizar.
  const applyCache = useCallback(
    (cache: CachedData | null, username: string | null, activeRegion: RegionCode) => {
      if (cache && cache.username === username && cache.region === activeRegion) {
        setAllMovies(cache.movies);
        setLastUpdated(cache.timestamp);
        setTruncated(cache.truncated);
        setJwNews(cache.news ?? null);
        setJwLeaving(cache.leaving ?? null);
        setJwTimestamp(cache.jwTimestamp ?? null);
        lastAppliedRef.current.username = username;
        lastAppliedRef.current.region = activeRegion;
        lastAppliedRef.current.cacheTimestamp = cache.timestamp;
      } else {
        setAllMovies([]);
        setLastUpdated(null);
        setTruncated(false);
        setJwNews(null);
        setJwLeaving(null);
        setJwTimestamp(null);
        lastAppliedRef.current.username = username;
        lastAppliedRef.current.region = activeRegion;
        lastAppliedRef.current.cacheTimestamp = null;
      }
    },
    []
  );

  // Este provider vive en el layout de (tabs): el focus se liga al route
  // "(tabs)" del Stack raíz, así que cambiar de tab NO recarga, pero volver
  // de Ajustes o del onboarding SÍ — saltando setState si no cambió nada.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        try {
          const [username, platforms, apiKey, storedRegion, cache] = await Promise.all([
            StorageService.getUsername(),
            StorageService.getPlatforms(),
            StorageService.getTmdbApiKey(),
            StorageService.getRegion(),
            StorageService.getCache(),
          ]);
          if (!active) return;

          if (!username || !platforms || !apiKey) {
            setConfigured(false);
            return;
          }
          setConfigured(true);
          setRegion(storedRegion);

          const platformsKey = JSON.stringify(platforms);
          if (platformsKey !== lastAppliedRef.current.platformsKey) {
            lastAppliedRef.current.platformsKey = platformsKey;
            setUserPlatforms(platforms);
          }

          // Con un escaneo en marcha no se pisa la lista con la caché vieja:
          // el propio escaneo actualizará el estado al terminar.
          if (isRefreshingRef.current) return;

          const effectiveTimestamp =
            cache && cache.username === username && cache.region === storedRegion
              ? cache.timestamp
              : null;
          if (
            username !== lastAppliedRef.current.username ||
            storedRegion !== lastAppliedRef.current.region ||
            effectiveTimestamp !== lastAppliedRef.current.cacheTimestamp
          ) {
            applyCache(cache, username, storedRegion);
          }
        } catch (e) {
          logError('Error loading saved data:', e);
          // Un fallo transitorio de lectura no expulsa al onboarding a un
          // usuario ya configurado: solo se resuelve a false el primer load.
          if (active) setConfigured((prev) => prev ?? false);
        }
      })();
      return () => {
        active = false;
      };
    }, [applyCache])
  );

  // Un escaneo invalidado (logout, "Borrar todo", cambio de usuario o región
  // en Ajustes) no persiste nada, y además deja la vista como esté en disco.
  const resyncFromStorage = useCallback(async () => {
    const [username, storedRegion, cache] = await Promise.all([
      StorageService.getUsername(),
      StorageService.getRegion(),
      StorageService.getCache(),
    ]);
    setRegion(storedRegion);
    applyCache(cache, username, storedRegion);
  }, [applyCache]);

  const refresh = useCallback(async () => {
    if (isRefreshingRef.current) return;

    setIsLoading(true);
    isRefreshingRef.current = true;
    setProgress(null);
    setProgressMsg(tRef.current.scan.fetchingWatchlist);

    const epochAtStart = StorageService.getCacheEpoch();
    const invalidated = () => StorageService.getCacheEpoch() !== epochAtStart;
    const abortController = new AbortController();
    const unsubscribeInvalidation = StorageService.onScanInvalidated(() => {
      abortController.abort();
    });

    let keyAtStart: string | null = null;
    try {
      keyAtStart = await StorageService.getTmdbApiKey();
      if (!keyAtStart) throw new TmdbError('NOT_CONFIGURED', 'TMDB API key not configured.');
      const [username, activeRegion, diskCache] = await Promise.all([
        StorageService.getUsername(),
        StorageService.getRegion(),
        StorageService.getCache(),
      ]);
      if (!username) return;
      setRegion(activeRegion);

      const scanStartMs = Date.now();
      const sameUserAndRegion =
        diskCache?.username === username && diskCache.region === activeRegion;
      const tmdbLanguage = metaRef.current.tmdbLanguage;
      const jwLanguage = metaRef.current.jwLanguage;

      const prevJwNews = sameUserAndRegion ? jwNewsRef.current : null;
      const prevJwLeaving = sameUserAndRegion ? jwLeavingRef.current : null;
      const prevJwTs = sameUserAndRegion ? jwTimestampRef.current : null;

      // Si JustWatch se refrescó hace menos de 6h para la MISMA región y tenemos
      // ambas listas, reutilizamos caché para ahorrar peticiones GraphQL.
      const jwIsFresh =
        sameUserAndRegion &&
        prevJwTs != null &&
        scanStartMs - prevJwTs < JW_TTL_MS &&
        prevJwNews !== null &&
        prevJwLeaving !== null;

      let jwSettled = jwIsFresh;
      const jwNewsPromise = jwIsFresh
        ? Promise.resolve<JustWatchEntry[] | null>(prevJwNews)
        : JustWatchService.getNewOnPlatforms({
            region: activeRegion,
            language: jwLanguage,
            sinceMs: prevJwTs,
            existing: prevJwNews,
            signal: abortController.signal,
          }).catch((e) => {
            if (!isAbortError(e)) logError('JustWatch news unavailable:', e);
            return null;
          });
      const jwLeavingPromise = jwIsFresh
        ? Promise.resolve<JustWatchEntry[] | null>(prevJwLeaving)
        : JustWatchService.getLeavingSoon({
            region: activeRegion,
            language: jwLanguage,
            signal: abortController.signal,
          }).catch((e) => {
            if (!isAbortError(e)) logError('JustWatch leaving unavailable:', e);
            return null;
          });
      const jwAllPromise = Promise.all([jwNewsPromise, jwLeavingPromise]).then((res) => {
        jwSettled = true;
        return res;
      });

      // Si el usuario cambió solo de región, reutilizamos tmdbId y metadatos
      // (póster, géneros, duración, nota) de la caché en disco del mismo usuario
      // para consultar únicamente /watch/providers (~1 KB) de la nueva región.
      const seedMovies =
        allMoviesRef.current.length > 0
          ? allMoviesRef.current
          : diskCache?.username === username
            ? diskCache.movies
            : [];
      const previousById = new Map(seedMovies.map((m) => [m.id, m]));
      const interim = new Map<string, CachedMovie>();
      const orderedWatchlist: WatchlistMovie[] = [];
      const queue: WatchlistMovie[] = [];
      let queueIndex = 0;
      let lbDone = false;
      let lbError: unknown = null;
      let wasTruncated = false;
      let tmdbFatalError: TmdbError | null = null;
      let failedCount = 0;
      let completedCount = 0;
      let estimatedTotal = 0;
      let lastProgressFlush = 0;
      let lastGridFlush = 0;

      const waiters: (() => void)[] = [];
      const wakeWorkers = () => {
        while (waiters.length > 0) {
          waiters.pop()?.();
        }
      };
      const waitForWork = () =>
        new Promise<void>((resolve) => {
          waiters.push(resolve);
        });

      const orderedInterim = () =>
        orderedWatchlist
          .map((m) => interim.get(m.id))
          .filter((m): m is CachedMovie => m !== undefined);

      const maybeFlushProgress = (force = false) => {
        const now = Date.now();
        if (!force && now - lastProgressFlush < PROGRESS_THROTTLE_MS) return;
        lastProgressFlush = now;
        const denom = Math.max(orderedWatchlist.length, estimatedTotal, 1);
        setProgress(Math.min(completedCount / denom, 1));
        setProgressMsg(tRef.current.scan.checkingAvailability(completedCount, denom));
      };

      const maybeFlushGrid = (force = false) => {
        const now = Date.now();
        if (!force && now - lastGridFlush < GRID_FLUSH_THROTTLE_MS) return;
        lastGridFlush = now;
        setAllMovies(orderedInterim());
      };

      const letterboxdTask = LetterboxdService.fetchWatchlist(username, {
        signal: abortController.signal,
        onPage: (pageMovies, metaPage) => {
          for (const m of pageMovies) {
            orderedWatchlist.push(m);
            queue.push(m);
            // Solo precargamos en la vista las películas previas si son de la misma región.
            if (sameUserAndRegion) {
              const prev = previousById.get(m.id);
              if (prev) interim.set(m.id, prev);
            }
          }
          estimatedTotal = Math.max(orderedWatchlist.length, metaPage.totalPages * 28);
          maybeFlushGrid(metaPage.page === 1);
          maybeFlushProgress(metaPage.page === 1);
          wakeWorkers();
        },
      })
        .then((res) => {
          wasTruncated = res.truncated;
          estimatedTotal = orderedWatchlist.length;
        })
        .catch((err) => {
          lbError = err;
          abortController.abort();
        })
        .finally(() => {
          lbDone = true;
          wakeWorkers();
        });

      const worker = async () => {
        while (true) {
          if (abortController.signal.aborted || tmdbFatalError || invalidated()) return;
          if (queueIndex >= queue.length) {
            if (lbDone) return;
            await waitForWork();
            continue;
          }
          const movie = queue[queueIndex++];
          const prev = previousById.get(movie.id);
          try {
            const tmdbId =
              prev && prev.tmdbId !== null
                ? prev.tmdbId
                : await TMDBService.searchMovie(
                    movie.title,
                    movie.year,
                    abortController.signal,
                    tmdbLanguage
                  );

            if (tmdbId === null) {
              interim.set(movie.id, {
                ...movie,
                tmdbId: null,
                posterUrl: null,
                flatrateProviderIds: [],
                voteAverage: null,
                genreIds: [],
                runtime: null,
                metaUpdatedAt: scanStartMs,
              });
            } else if (hasFreshMetadata(prev, tmdbId, scanStartMs)) {
              const flatrateProviderIds = await TMDBService.getWatchProviders(
                tmdbId,
                activeRegion,
                abortController.signal
              );
              interim.set(movie.id, {
                ...prev!,
                title: movie.title,
                year: movie.year,
                flatrateProviderIds,
              });
            } else {
              const status = await TMDBService.getMovieStatus(
                tmdbId,
                activeRegion,
                abortController.signal,
                tmdbLanguage
              );
              interim.set(movie.id, {
                ...movie,
                tmdbId,
                posterUrl: status.posterUrl,
                flatrateProviderIds: status.flatrateProviderIds,
                voteAverage: status.voteAverage,
                genreIds: status.genreIds,
                runtime: status.runtime,
                metaUpdatedAt: scanStartMs,
              });
            }
          } catch (err) {
            if (err instanceof TmdbError) {
              tmdbFatalError = err;
              abortController.abort();
              return;
            }
            if (isAbortError(err) || abortController.signal.aborted) return;
            failedCount++;
            if (sameUserAndRegion && prev) interim.set(movie.id, prev);
          }

          completedCount++;
          maybeFlushProgress();
          maybeFlushGrid();
        }
      };

      await Promise.all([
        letterboxdTask,
        ...Array.from({ length: TMDB_CONCURRENCY }, worker),
      ]);

      if (tmdbFatalError) throw tmdbFatalError;
      if (lbError) {
        if (isAbortError(lbError) && invalidated()) {
          await resyncFromStorage();
          return;
        }
        throw lbError;
      }

      if (invalidated()) {
        await resyncFromStorage();
        return;
      }

      if (orderedWatchlist.length === 0) {
        setDialog({
          icon: 'movie-off-outline',
          title: tRef.current.scan.emptyWatchlistTitle,
          message: tRef.current.scan.emptyWatchlistBody,
        });
        return;
      }

      const results = orderedInterim();
      const finishedAt = Date.now();

      // Actualiza Ready to watch en cuanto termina TMDB (sin esperar a JustWatch).
      const [currentUsernamePreJw, currentRegionPreJw] = await Promise.all([
        StorageService.getUsername(),
        StorageService.getRegion(),
      ]);
      if (currentUsernamePreJw !== username || currentRegionPreJw !== activeRegion || invalidated()) {
        await resyncFromStorage();
        return;
      }

      setAllMovies(results);
      setTruncated(wasTruncated);
      setLastUpdated(finishedAt);
      lastAppliedRef.current.username = username;
      lastAppliedRef.current.region = activeRegion;
      lastAppliedRef.current.cacheTimestamp = finishedAt;

      if (!jwSettled) {
        setProgress(null);
        setProgressMsg(tRef.current.scan.updatingNews);
      }

      const [newsResult, leavingResult] = await jwAllPromise;
      const newsFinal = newsResult ?? prevJwNews;
      const leavingFinal = leavingResult ?? prevJwLeaving;
      const jwFailed = !jwIsFresh && (newsResult === null || leavingResult === null);
      const nextJwTimestamp = jwIsFresh
        ? prevJwTs
        : !jwFailed
          ? Date.now()
          : prevJwTs;

      // Comprobación final antes de persistir en disco.
      const [currentUsername, currentRegion] = await Promise.all([
        StorageService.getUsername(),
        StorageService.getRegion(),
      ]);
      if (currentUsername !== username || currentRegion !== activeRegion || invalidated()) {
        await resyncFromStorage();
        return;
      }

      setJwNews(newsFinal);
      setJwLeaving(leavingFinal);
      setJwTimestamp(nextJwTimestamp);
      setJwFetchFailed(jwFailed);
      await StorageService.setCache(
        username,
        activeRegion,
        results,
        wasTruncated,
        newsFinal,
        leavingFinal,
        nextJwTimestamp
      );
      const latestCache = await StorageService.getCache();
      lastAppliedRef.current.cacheTimestamp = latestCache?.timestamp ?? finishedAt;

      if (failedCount > 0) {
        setDialog({
          icon: 'cloud-alert',
          title: tRef.current.scan.incompleteTitle,
          message: tRef.current.scan.incompleteBody(failedCount),
        });
      }
    } catch (error) {
      // Abortado a mitad (p. ej. un 401): la vista vuelve a lo persistido
      // en vez de quedarse con la lista intermedia del escaneo.
      await resyncFromStorage().catch((e) => logError('Error resyncing view:', e));
      // Los errores de un escaneo invalidado son del usuario/región anterior.
      if (invalidated() || isAbortError(error)) return;
      const dict = tRef.current;
      if (error instanceof LetterboxdError && error.code === 'USER_NOT_FOUND') {
        setDialog({
          icon: 'account-question-outline',
          title: dict.scan.userNotFoundTitle,
          message: dict.scan.userNotFoundBody(error.username ?? ''),
          actions: [
            { label: dict.common.close },
            // navigate (no push): si Ajustes ya está abierto, no lo duplica.
            { label: dict.common.goToSettings, onPress: () => router.navigate('/settings') },
          ],
        });
      } else if (error instanceof LetterboxdError) {
        setDialog({
          icon: 'wifi-off',
          title: dict.scan.letterboxdNetworkTitle,
          message: dict.scan.letterboxdNetworkBody(error.page),
        });
      } else if (error instanceof TmdbError && error.code === 'INVALID_KEY') {
        if ((await StorageService.getTmdbApiKey()) !== keyAtStart) return;
        setDialog({
          icon: 'key-remove',
          title: dict.scan.invalidKeyTitle,
          message: dict.scan.invalidKeyBody,
          actions: [
            { label: dict.common.close },
            { label: dict.common.goToSettings, onPress: () => router.navigate('/settings') },
          ],
        });
      } else if (error instanceof TmdbError) {
        setDialog({
          icon: 'key-alert-outline',
          title: dict.scan.missingKeyTitle,
          message: dict.scan.missingKeyBody,
          actions: [
            { label: dict.common.close },
            { label: dict.common.goToSettings, onPress: () => router.navigate('/settings') },
          ],
        });
      } else {
        logError('Unexpected error during scan:', error);
        setDialog({
          icon: 'alert-circle-outline',
          title: dict.scan.unexpectedErrorTitle,
          message: dict.scan.unexpectedErrorBody,
        });
      }
    } finally {
      unsubscribeInvalidation();
      setProgressMsg('');
      setProgress(null);
      setIsLoading(false);
      isRefreshingRef.current = false;
    }
  }, [resyncFromStorage, router]);

  // El filtrado por plataformas se hace en los selectores, no al escanear:
  // cambiar los switches en Ajustes surte efecto sin re-escanear nada.
  const readyMovies = useMemo<VisibleMovie[]>(
    () =>
      allMovies
        .map((movie) => ({
          ...movie,
          matched: matchPlatforms(movie.flatrateProviderIds, userPlatforms, region),
        }))
        .filter((movie) => movie.matched.length > 0)
        .sort((a, b) => compareByRating(a, b, language)),
    [allMovies, userPlatforms, region, language]
  );

  const moviesByTmdbId = useMemo(
    () => new Map(allMovies.filter((m) => m.tmdbId !== null).map((m) => [m.tmdbId as number, m])),
    [allMovies]
  );

  const newsMovies = useMemo<NewsMovie[]>(() => {
    if (!jwNews) return [];
    // Re-aplicar la ventana con la fecha de HOY: los datos vienen de caché
    // y pueden tener días; lo que ya no es reciente deja de ser novedad.
    const cutoff = isoDayFromMs(Date.now() - 14 * 24 * 60 * 60 * 1000);
    const grouped = new Map<number, { platforms: Set<PlatformKey>; providerIds: number[]; date: string }>();
    for (const entry of jwNews) {
      if (entry.date.slice(0, 10) < cutoff) continue;
      const movie = moviesByTmdbId.get(entry.tmdbId);
      if (!movie) continue;
      const keys = matchPlatforms([entry.providerId], userPlatforms, region);
      if (keys.length === 0) continue;
      const group = grouped.get(entry.tmdbId) ?? { platforms: new Set<PlatformKey>(), providerIds: [], date: entry.date };
      keys.forEach((k) => group.platforms.add(k));
      group.providerIds.push(entry.providerId);
      if (entry.date > group.date) group.date = entry.date;
      grouped.set(entry.tmdbId, group);
    }
    return [...grouped.entries()]
      .map(([tmdbId, group]) => {
        const movie = moviesByTmdbId.get(tmdbId)!;
        // Unión TMDB ∪ JW: TMDB va días por detrás de las novedades.
        const matched = matchPlatforms(
          [...movie.flatrateProviderIds, ...group.providerIds],
          userPlatforms,
          region
        );
        return { ...movie, matched, newOn: [...group.platforms], availableFrom: group.date };
      })
      .sort(
        (a, b) =>
          b.availableFrom.localeCompare(a.availableFrom) || compareByRating(a, b, language)
      );
  }, [jwNews, moviesByTmdbId, userPlatforms, region, language]);

  const leavingMovies = useMemo<LeavingMovie[]>(() => {
    if (!jwLeaving) return [];
    // Re-aplicar la ventana con la fecha de HOY: fuera lo ya salido (caché
    // con días) y lo que quede más allá del horizonte de "pronto".
    const today = isoDayFromMs(Date.now());
    const horizon = isoDayFromMs(Date.now() + 30 * 24 * 60 * 60 * 1000);
    const grouped = new Map<number, { providerIds: number[]; date: string }>();
    for (const entry of jwLeaving) {
      const day = entry.date.slice(0, 10);
      if (day < today || day > horizon) continue;
      const movie = moviesByTmdbId.get(entry.tmdbId);
      if (!movie) continue;
      const keys = matchPlatforms([entry.providerId], userPlatforms, region);
      if (keys.length === 0) continue;
      const group = grouped.get(entry.tmdbId) ?? { providerIds: [], date: entry.date };
      group.providerIds.push(entry.providerId);
      if (entry.date < group.date) group.date = entry.date; // salida más próxima
      grouped.set(entry.tmdbId, group);
    }
    return [...grouped.entries()]
      .map(([tmdbId, group]) => {
        const movie = moviesByTmdbId.get(tmdbId)!;
        const matched = matchPlatforms(
          [...movie.flatrateProviderIds, ...group.providerIds],
          userPlatforms,
          region
        );
        return { ...movie, matched, availableTo: group.date, singlePlatform: matched.length === 1 };
      })
      .sort(
        (a, b) =>
          a.availableTo.localeCompare(b.availableTo) || compareByRating(a, b, language)
      );
  }, [jwLeaving, moviesByTmdbId, userPlatforms, region, language]);

  const isStale =
    lastUpdated !== null && (Date.now() - lastUpdated) / (1000 * 60 * 60 * 24) > STALE_AFTER_DAYS;
  const jwAvailable = jwNews !== null || jwLeaving !== null;
  const jwStale = jwAvailable && jwFetchFailed;

  const progressValue = useMemo<ScanProgressValue>(
    () => ({ isLoading, progress, progressMsg }),
    [isLoading, progress, progressMsg]
  );

  const value = useMemo<WatchlistContextValue>(
    () => ({
      configured,
      region,
      userPlatforms,
      allMovies,
      readyMovies,
      newsMovies,
      leavingMovies,
      lastUpdated,
      truncated,
      isStale,
      isLoading,
      jwAvailable,
      jwStale,
      jwFetchFailed,
      refresh,
      showDialog: setDialog,
    }),
    [
      configured,
      region,
      userPlatforms,
      allMovies,
      readyMovies,
      newsMovies,
      leavingMovies,
      lastUpdated,
      truncated,
      isStale,
      isLoading,
      jwAvailable,
      jwStale,
      jwFetchFailed,
      refresh,
    ]
  );

  return (
    <WatchlistContext.Provider value={value}>
      <ScanProgressContext.Provider value={progressValue}>
        {children}
      </ScanProgressContext.Provider>
      <Portal>
        <Dialog visible={!!dialog} onDismiss={() => setDialog(null)}>
          <Dialog.Icon icon={dialogContent?.icon ?? 'alert-circle-outline'} />
          <Dialog.Title style={{ textAlign: 'center' }}>{dialogContent?.title}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">{dialogContent?.message}</Text>
          </Dialog.Content>
          <Dialog.Actions>
            {(dialogContent?.actions ?? [{ label: t.common.understood }]).map((action) => (
              <Button
                key={action.label}
                onPress={() => {
                  setDialog(null);
                  action.onPress?.();
                }}
              >
                {action.label}
              </Button>
            ))}
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </WatchlistContext.Provider>
  );
}
