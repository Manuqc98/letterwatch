import { memo } from 'react';
import { View } from 'react-native';
import { Icon, Text, TouchableRipple, useTheme } from 'react-native-paper';
import { Image } from 'expo-image';
import { openURL } from 'expo-linking';
import type { VisibleMovie } from '../context/WatchlistContext';
import { useLanguage } from '../context/LanguageContext';
import { PLATFORMS, TMDB_LOGO_BASE } from '../constants/platforms';
import { Radius } from '../constants/theme';
import { formatDecimal } from '../i18n/format';
import { logError } from '../utils/safeLog';
import { isSafeTmdbPosterUrl, isValidFilmSlug } from '../utils/validation';

// Abre la ficha de la película: la app de Letterboxd si está instalada
// (esquema letterboxd://), y si el sistema lo rechaza, la web.
async function openInLetterboxd(slug: string) {
  if (!isValidFilmSlug(slug)) return;
  const safeSlug = encodeURIComponent(slug);
  try {
    await openURL(`letterboxd://film/${safeSlug}`);
  } catch {
    try {
      await openURL(`https://letterboxd.com/film/${safeSlug}/`);
    } catch (e) {
      logError('Could not open Letterboxd:', e);
    }
  }
}

export type SubtitleTone = 'primary' | 'error' | 'muted';

// Props primitivas (no un objeto subtitle): así memo() puede saltarse las
// tarjetas que no cambian cuando el grid se re-renderiza al buscar o filtrar.
interface Props {
  movie: VisibleMovie;
  width: number;
  // News: "desde 12/09" (primary) · WatchOut: "hasta 20/09" (error) · Ready: duración/año (muted)
  subtitleText?: string;
  subtitleTone?: SubtitleTone;
  badge?: string;
}

const MAX_LOGOS = 3;

export const MoviePosterCard = memo(function MoviePosterCard({
  movie,
  width,
  subtitleText,
  subtitleTone = 'primary',
  badge,
}: Props) {
  const theme = useTheme();
  const { language, t } = useLanguage();
  const logos = movie.matched.slice(0, MAX_LOGOS);
  const extra = movie.matched.length - logos.length;
  const formattedRating = movie.voteAverage != null ? formatDecimal(movie.voteAverage, language) : null;

  // Una sola parada de TalkBack por tarjeta, con todo el contexto.
  const a11yLabel = [
    `${movie.title}${movie.year ? `, ${movie.year}` : ''}`,
    formattedRating != null ? t.card.ratingA11y(formattedRating) : null,
    movie.matched.length > 0
      ? t.card.onPlatformsA11y(movie.matched.map((k) => PLATFORMS[k].name).join(', '))
      : null,
    subtitleText ?? null,
    badge ?? null,
  ]
    .filter(Boolean)
    .join('. ');

  return (
    <TouchableRipple
      onPress={() => openInLetterboxd(movie.id)}
      borderless
      style={{ width, borderRadius: Radius.sm }}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      accessibilityHint={t.card.openHint}
    >
      <View>
      <View>
        <Image
          source={isSafeTmdbPosterUrl(movie.posterUrl) ? movie.posterUrl : undefined}
          style={{
            width,
            height: Math.round(width * 1.5),
            borderRadius: Radius.sm,
            backgroundColor: theme.colors.surfaceVariant,
          }}
          contentFit="cover"
          transition={200}
        />
        {badge && (
          <Text
            variant="labelSmall"
            numberOfLines={1}
            style={{
              position: 'absolute',
              top: 6,
              left: 6,
              maxWidth: width - 12,
              backgroundColor: theme.colors.error,
              color: theme.colors.onError,
              borderRadius: 6,
              paddingHorizontal: 6,
              paddingVertical: 2,
              overflow: 'hidden',
            }}
          >
            {badge}
          </Text>
        )}
      </View>

      <Text variant="labelMedium" numberOfLines={1} maxFontSizeMultiplier={1.5} style={{ marginTop: 6 }}>
        {movie.title}
      </Text>
      {subtitleText && (
        <Text
          variant="labelSmall"
          numberOfLines={1}
          maxFontSizeMultiplier={1.5}
          style={{
            color:
              subtitleTone === 'error'
                ? theme.colors.error
                : subtitleTone === 'muted'
                  ? theme.colors.onSurfaceVariant
                  : theme.colors.primary,
          }}
        >
          {subtitleText}
        </Text>
      )}

      {/* Los textos de esta fila limitan el fontScale y encogen antes que
          desbordar los ~104dp de tarjeta con fuentes de accesibilidad. */}
      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 2, minHeight: 18 }}>
        {formattedRating != null && (
          <>
            <Icon source="star" size={12} color={theme.colors.primary} />
            <Text
              variant="labelSmall"
              numberOfLines={1}
              maxFontSizeMultiplier={1.5}
              style={{ color: theme.colors.onSurfaceVariant, marginLeft: 2, flexShrink: 1 }}
            >
              {formattedRating}
            </Text>
          </>
        )}
        <View style={{ flex: 1 }} />
        {logos.map((key) => (
          <Image
            key={key}
            source={`${TMDB_LOGO_BASE}${PLATFORMS[key].logoPath}`}
            style={{ width: 18, height: 18, borderRadius: 4, marginLeft: 3 }}
          />
        ))}
        {extra > 0 && (
          <Text
            variant="labelSmall"
            numberOfLines={1}
            maxFontSizeMultiplier={1.5}
            style={{ color: theme.colors.onSurfaceVariant, marginLeft: 3 }}
          >
            +{extra}
          </Text>
        )}
      </View>
      </View>
    </TouchableRipple>
  );
});
