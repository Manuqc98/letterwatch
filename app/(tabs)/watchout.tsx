import { View } from 'react-native';
import { Text, useTheme } from 'react-native-paper';
import { useLanguage } from '../../src/context/LanguageContext';
import { useWatchlist, fmtDay, LeavingMovie } from '../../src/context/WatchlistContext';
import { MovieGrid } from '../../src/components/MovieGrid';
import { NoticeCard } from '../../src/components/NoticeCard';
import { EmptyState } from '../../src/components/EmptyState';
import { ProgressCard } from '../../src/components/ProgressCard';
import { ScanFab } from '../../src/components/ScanFab';
import { Spacing } from '../../src/constants/theme';

export default function WatchOut() {
  const theme = useTheme();
  const { language, t } = useLanguage();
  const { leavingMovies, jwAvailable, jwStale, jwFetchFailed, isLoading } = useWatchlist();

  const listHeader = (
    <View style={{ gap: Spacing.sm, marginBottom: Spacing.md }}>
      <Text variant="bodyMedium" style={{ marginTop: Spacing.sm, color: theme.colors.onSurfaceVariant }}>
        {t.watchout.header}
      </Text>
      {jwStale && (
        <NoticeCard
          icon="cloud-alert"
          text={t.watchout.staleNotice}
          tone="secondary"
        />
      )}
      <ProgressCard />
    </View>
  );

  const listEmpty = isLoading ? null : !jwAvailable ? (
    <EmptyState
      icon="clock-alert-outline"
      title={t.watchout.noDataTitle}
      body={jwFetchFailed ? t.watchout.noDataFailedBody : t.watchout.noDataInitialBody}
    />
  ) : (
    <EmptyState
      icon="clock-check-outline"
      title={t.watchout.emptyTitle}
      body={t.watchout.emptyBody}
    />
  );

  return (
    <View style={{ flex: 1 }}>
      <MovieGrid<LeavingMovie>
        movies={leavingMovies}
        listHeader={listHeader}
        listEmpty={listEmpty}
        getSubtitle={(movie) => ({
          text: t.watchout.untilDate(fmtDay(movie.availableTo, language)),
          tone: 'error',
        })}
        // Etiqueta corta para caber en tarjetas de ~104dp sin truncarse
        getBadge={(movie) => (movie.singlePlatform ? t.watchout.onlyHereBadge : undefined)}
      />
      <ScanFab />
    </View>
  );
}
