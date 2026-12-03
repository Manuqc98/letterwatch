import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import { View } from 'react-native';
import { IconButton, Searchbar, Text, useTheme } from 'react-native-paper';
import { useRouter } from 'expo-router';
import { useLanguage } from '../../src/context/LanguageContext';
import { useWatchlist, type VisibleMovie } from '../../src/context/WatchlistContext';
import { STALE_AFTER_DAYS } from '../../src/services/storage';
import { MovieGrid } from '../../src/components/MovieGrid';
import { FeedControls } from '../../src/components/FeedControls';
import { NoticeCard } from '../../src/components/NoticeCard';
import { EmptyState } from '../../src/components/EmptyState';
import { ProgressCard } from '../../src/components/ProgressCard';
import { ScanFab } from '../../src/components/ScanFab';
import { Spacing } from '../../src/constants/theme';
import { formatLocalizedDate, formatRegionLabel } from '../../src/i18n/format';
import {
  buildSearchIndex,
  countActiveFilters,
  createEmptyFilters,
  DEFAULT_SORT,
  extractAvailableOptions,
  filterMovies,
  formatRuntime,
  MovieFilterState,
  NumericFilter,
  NumericFilterKey,
  sanitizeFilters,
  SORT_OPTIONS,
  SortField,
  SortState,
  sortMovies,
} from '../../src/utils/movieFilters';

function toggleInSet<T>(set: Set<T>, value: T): Set<T> {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

export default function ReadyToWatch() {
  const theme = useTheme();
  const router = useRouter();
  const { language, t } = useLanguage();
  const { readyMovies, allMovies, region, lastUpdated, truncated, isStale, isLoading } =
    useWatchlist();
  // Filtros y ordenación rápidos de sesión (no se persisten).
  const [filters, setFilters] = useState<MovieFilterState>(createEmptyFilters);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortState>(DEFAULT_SORT);
  const [searchOpen, setSearchOpen] = useState(false);
  // El Searchbar usa `query` al instante; el grid filtra con la versión
  // diferida, en un render de baja prioridad que no frena el teclado.
  const deferredQuery = useDeferredValue(query);

  const options = useMemo(
    () => extractAvailableOptions(readyMovies, language),
    [readyMovies, language]
  );
  const searchIndex = useMemo(() => buildSearchIndex(readyMovies), [readyMovies]);

  // Interseca selecciones con lo disponible para evitar filtros fantasma tras re-escanear.
  const activeFilters = useMemo(() => sanitizeFilters(filters, options), [filters, options]);
  const activeFilterCount = countActiveFilters(activeFilters, query);

  // Primero se ordena y después se filtra (el filtro conserva el orden):
  // teclear en el buscador o tocar un filtro no reordena la lista.
  const sortedMovies = useMemo(
    () => sortMovies(readyMovies, sort, language),
    [readyMovies, sort, language]
  );
  const displayedMovies = useMemo(
    () => filterMovies(sortedMovies, activeFilters, deferredQuery, searchIndex),
    [sortedMovies, activeFilters, deferredQuery, searchIndex]
  );

  // Películas de caché antigua sin género o duración cuando se usan en el filtro/orden actual.
  const legacyMissing = useMemo(() => {
    const needGenre = activeFilters.genres.size > 0 && options.missingGenresCount > 0;
    const needRuntime =
      (sort.field === 'runtime' || activeFilters.runtime !== null) && options.missingRuntimeCount > 0;
    if (!needGenre && !needRuntime) return null;

    const label =
      needGenre && needRuntime
        ? t.ready.legacyMissingBoth
        : needGenre
          ? t.ready.legacyMissingGenre
          : t.ready.legacyMissingRuntime;
    const count = readyMovies.filter(
      (m) => (needGenre && m.genreIds === undefined) || (needRuntime && m.runtime === undefined)
    ).length;

    return { count, label };
  }, [activeFilters, sort.field, options, readyMovies, t]);

  const handleSelectSort = useCallback((field: SortField) => {
    setSort((prev) => {
      if (prev.field === field) {
        return { field, direction: prev.direction === 'asc' ? 'desc' : 'asc' };
      }
      const defaultDir = SORT_OPTIONS.find((o) => o.field === field)?.defaultDir ?? 'desc';
      return { field, direction: defaultDir };
    });
  }, []);

  const handleToggleGenre = useCallback((id: number) => {
    setFilters((prev) => ({ ...prev, genres: toggleInSet(prev.genres, id) }));
  }, []);

  const handleClearGenres = useCallback(() => {
    setFilters((prev) => ({ ...prev, genres: new Set() }));
  }, []);

  const handleChangeNumeric = useCallback((key: NumericFilterKey, value: NumericFilter | null) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
  }, []);

  const handleClearAllFilters = useCallback(() => {
    setFilters(createEmptyFilters());
    setQuery('');
    setSearchOpen(false);
  }, []);

  // Cerrar la búsqueda la vacía: un texto oculto seguiría filtrando.
  const handleToggleSearch = useCallback(() => {
    if (searchOpen) setQuery('');
    setSearchOpen(!searchOpen);
  }, [searchOpen]);

  const showRuntimeHint = sort.field === 'runtime' || activeFilters.runtime !== null;
  const showYearHint = sort.field === 'year' || activeFilters.year !== null;

  const getSubtitle = useMemo(() => {
    if (!showRuntimeHint && !showYearHint) return undefined;
    return (movie: VisibleMovie) => {
      const parts: string[] = [];
      if (showYearHint && movie.year) parts.push(movie.year);
      if (showRuntimeHint && movie.runtime != null) {
        parts.push(formatRuntime(movie.runtime, language));
      }
      return parts.length > 0 ? { text: parts.join(' · '), tone: 'muted' as const } : undefined;
    };
  }, [showRuntimeHint, showYearHint, language]);

  const showSearchBar = searchOpen && readyMovies.length > 0;
  const regionLabel = formatRegionLabel(region, language);

  const listHeader = (
    <View style={{ gap: Spacing.sm, marginBottom: Spacing.md }}>
      <View
        style={{
          marginTop: Spacing.sm,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: Spacing.sm,
        }}
      >
        <View style={{ flex: 1 }}>
          {lastUpdated ? (
            <>
              <Text variant="headlineSmall">{t.ready.availableCount(displayedMovies.length)}</Text>
              <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                {t.ready.outOfTotal(
                  allMovies.length,
                  formatLocalizedDate(lastUpdated, language),
                  regionLabel
                )}
              </Text>
            </>
          ) : isLoading ? (
            <>
              <Text variant="headlineSmall">{t.ready.scanningTitle}</Text>
              <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                {t.ready.scanningSubtitle}
              </Text>
            </>
          ) : (
            <>
              <Text variant="headlineSmall">{t.ready.noDataTitle}</Text>
              <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                {t.ready.noDataSubtitle} · {regionLabel}
              </Text>
            </>
          )}
        </View>

        {readyMovies.length > 0 && (
          <IconButton
            icon={showSearchBar ? 'close' : 'magnify'}
            mode="contained-tonal"
            selected={showSearchBar}
            accessibilityLabel={showSearchBar ? t.ready.closeSearchA11y : t.ready.openSearchA11y}
            onPress={handleToggleSearch}
            style={{ width: 44, height: 44, margin: 0 }}
          />
        )}
      </View>

      {readyMovies.length > 0 && (
        <FeedControls
          options={options}
          filters={activeFilters}
          activeFilterCount={activeFilterCount}
          sort={sort}
          onSelectSort={handleSelectSort}
          onToggleGenre={handleToggleGenre}
          onClearGenres={handleClearGenres}
          onChangeNumeric={handleChangeNumeric}
          onClearAllFilters={handleClearAllFilters}
        />
      )}

      {legacyMissing && (
        <NoticeCard
          icon="update"
          text={t.ready.legacyMissingNotice(legacyMissing.count, legacyMissing.label)}
          tone="secondary"
        />
      )}
      {truncated && (
        <NoticeCard
          icon="content-cut"
          text={t.ready.truncatedNotice(allMovies.length)}
          tone="secondary"
        />
      )}
      {isStale && !isLoading && (
        <NoticeCard
          icon="clock-alert-outline"
          text={t.ready.staleNotice(STALE_AFTER_DAYS)}
          tone="tertiary"
        />
      )}
      <ProgressCard />
    </View>
  );

  const listEmpty = !isLoading && lastUpdated ? (
    activeFilterCount > 0 && readyMovies.length > 0 ? (
      <EmptyState
        icon="filter-off-outline"
        title={t.ready.noFilterResultsTitle}
        body={t.ready.noFilterResultsBody}
        actionLabel={t.ready.clearFiltersAction}
        onAction={handleClearAllFilters}
      />
    ) : (
      <EmptyState
        actionLabel={t.ready.reviewPlatformsAction}
        onAction={() => router.push('/settings')}
      />
    )
  ) : null;

  return (
    <View style={{ flex: 1 }}>
      {/* Fuera del ListHeaderComponent para que el teclado no pierda el foco al filtrar. */}
      {showSearchBar && (
        <View style={{ paddingHorizontal: Spacing.md, paddingTop: Spacing.sm, paddingBottom: Spacing.xs }}>
          <Searchbar
            placeholder={t.ready.searchPlaceholder}
            value={query}
            onChangeText={setQuery}
            autoFocus
            style={{ backgroundColor: theme.colors.elevation.level2 }}
          />
        </View>
      )}
      <MovieGrid
        movies={displayedMovies}
        listHeader={listHeader}
        listEmpty={listEmpty}
        getSubtitle={getSubtitle}
      />
      <ScanFab />
    </View>
  );
}
