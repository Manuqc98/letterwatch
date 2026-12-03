import { ScrollView } from 'react-native';
import { Button, Dialog, List, Portal, RadioButton, Text, useTheme } from 'react-native-paper';
import { REGION_FLAGS, type RegionCode } from '../constants/regions';
import { Spacing } from '../constants/theme';
import { useLanguage } from '../context/LanguageContext';
import { getSortedRegions } from '../i18n/format';

interface Props {
  visible: boolean;
  selected: RegionCode;
  note?: string;
  onSelect: (region: RegionCode) => void;
  onDismiss: () => void;
}

export function RegionPickerDialog({ visible, selected, note, onSelect, onDismiss }: Props) {
  const theme = useTheme();
  const { language, t } = useLanguage();
  const regions = getSortedRegions(language);

  return (
    <Portal>
      <Dialog visible={visible} onDismiss={onDismiss} style={{ maxHeight: '80%' }}>
        <Dialog.Icon icon="earth" />
        <Dialog.Title style={{ textAlign: 'center' }}>{t.settings.regionDialogTitle}</Dialog.Title>
        {note && (
          <Dialog.Content style={{ paddingBottom: Spacing.sm }}>
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {note}
            </Text>
          </Dialog.Content>
        )}
        <Dialog.ScrollArea style={{ paddingHorizontal: 0 }}>
          <ScrollView>
            {regions.map((code) => (
              <List.Item
                key={code}
                title={`${REGION_FLAGS[code]}  ${t.regions[code]}`}
                description={code}
                onPress={() => onSelect(code)}
                right={() => (
                  <RadioButton
                    value={code}
                    status={selected === code ? 'checked' : 'unchecked'}
                    onPress={() => onSelect(code)}
                  />
                )}
              />
            ))}
          </ScrollView>
        </Dialog.ScrollArea>
        <Dialog.Actions>
          <Button onPress={onDismiss}>{t.common.cancel}</Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}
