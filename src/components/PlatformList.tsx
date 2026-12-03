import { List, Surface, Switch, useTheme } from 'react-native-paper';
import { getPlatformsForRegion, PLATFORMS, PlatformKey } from '../constants/platforms';
import { DEFAULT_REGION, type RegionCode } from '../constants/regions';
import { Radius } from '../constants/theme';

interface Props {
  platforms: Record<PlatformKey, boolean>;
  region?: RegionCode;
  onToggle: (key: PlatformKey) => void;
}

// Grupo redondeado estilo Google 2025. La fila entera hace toggle
// (el Switch solo mide ~32dp; el List.Item garantiza el touch target).
export function PlatformList({ platforms, region = DEFAULT_REGION, onToggle }: Props) {
  const theme = useTheme();
  const availableKeys = getPlatformsForRegion(region);
  return (
    <Surface
      mode="flat"
      style={{
        borderRadius: Radius.xl,
        overflow: 'hidden',
        backgroundColor: theme.colors.elevation.level1,
      }}
    >
      {availableKeys.map((key) => (
        <List.Item
          key={key}
          title={PLATFORMS[key].name}
          onPress={() => onToggle(key)}
          right={() => <Switch value={platforms[key]} onValueChange={() => onToggle(key)} />}
        />
      ))}
    </Surface>
  );
}
