import { View } from 'react-native';
import { Text, useTheme } from 'react-native-paper';
import { useLanguage } from '../../src/context/LanguageContext';
import { useWatchlist, fmtDay, NewsMovie } from '../../src/context/WatchlistContext';
import { MovieGrid } from '../../src/components/MovieGrid';
import { NoticeCard } from '../../src/components/NoticeCard';
import { EmptyState } from '../../src/components/EmptyState';
import { ProgressCard } from '../../src/components/ProgressCard';
import { ScanFab } from '../../src/components/ScanFab';
import { Spacing } from '../../src/constants/theme';

export default function News() {
  const theme = useTheme();
  const { language, t } = useLanguage();
  const { newsMovies, jwAvailable, jwStale, jwFetchFailed, isLoading } = useWatchlist();

  const listHeader = (
    <View style={{ gap: Spacing.sm, marginBottom: Spacing.md }}>
      <Text variant="bodyMedium" style={{ marginTop: Spacing.sm, color: theme.colors.onSurfaceVariant }}>
        {t.news.header}
      </Text>
      {jwStale && (
        <NoticeCard
          icon="cloud-alert"
          text={t.news.staleNotice}
          tone="secondary"
        />
      )}
      <ProgressCard />
    </View>
  );

  const listEmpty = isLoading ? null : !jwAvailable ? (
    <EmptyState
      icon="bell-outline"
      title={t.news.noDataTitle}
      body={jwFetchFailed ? t.news.noDataFailedBody : t.news.noDataInitialBody}
    />
  ) : (
    <EmptyState
      icon="bell-outline"
      title={t.news.emptyTitle}
      body={t.news.emptyBody}
    />
  );

  return (
    <View style={{ flex: 1 }}>
      <MovieGrid<NewsMovie>
        movies={newsMovies}
        listHeader={listHeader}
        listEmpty={listEmpty}
        getSubtitle={(movie) => ({
          text: t.news.sinceDate(fmtDay(movie.availableFrom, language)),
          tone: 'primary',
        })}
      />
      <ScanFab />
    </View>
  );
}
