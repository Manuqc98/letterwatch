import { View } from 'react-native';
import { Button, Icon, Text, useTheme } from 'react-native-paper';
import { Spacing } from '../constants/theme';
import { useLanguage } from '../context/LanguageContext';

interface Props {
  icon?: string;
  title?: string;
  body?: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({
  icon = 'movie-open-outline',
  title,
  body,
  actionLabel,
  onAction,
}: Props) {
  const theme = useTheme();
  const { t } = useLanguage();
  const resolvedTitle = title ?? t.ready.defaultEmptyTitle;
  const resolvedBody = body ?? t.ready.defaultEmptyBody;

  return (
    <View style={{ alignItems: 'center', padding: Spacing.xl, gap: Spacing.sm }}>
      <Icon source={icon} size={64} color={theme.colors.onSurfaceVariant} />
      <Text variant="titleMedium" style={{ marginTop: Spacing.sm, textAlign: 'center' }}>
        {resolvedTitle}
      </Text>
      <Text
        variant="bodyMedium"
        style={{ color: theme.colors.onSurfaceVariant, textAlign: 'center' }}
      >
        {resolvedBody}
      </Text>
      {actionLabel && onAction && (
        <Button mode="contained-tonal" onPress={onAction} style={{ marginTop: Spacing.sm }}>
          {actionLabel}
        </Button>
      )}
    </View>
  );
}
