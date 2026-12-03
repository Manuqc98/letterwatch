import { Button, Dialog, List, Portal, RadioButton } from 'react-native-paper';
import { useLanguage } from '../context/LanguageContext';
import { LANGUAGE_META, LANGUAGES, type LanguageCode } from '../i18n/types';

interface Props {
  visible: boolean;
  selected: LanguageCode;
  onSelect: (language: LanguageCode) => void;
  onDismiss: () => void;
}

export function LanguagePickerDialog({ visible, selected, onSelect, onDismiss }: Props) {
  const { t } = useLanguage();

  return (
    <Portal>
      <Dialog visible={visible} onDismiss={onDismiss}>
        <Dialog.Icon icon="translate" />
        <Dialog.Title style={{ textAlign: 'center' }}>{t.settings.languageDialogTitle}</Dialog.Title>
        <Dialog.Content style={{ paddingHorizontal: 0 }}>
          {LANGUAGES.map((code) => (
            <List.Item
              key={code}
              title={`${LANGUAGE_META[code].flag}  ${t.languageNames[code]}`}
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
        </Dialog.Content>
        <Dialog.Actions>
          <Button onPress={onDismiss}>{t.common.cancel}</Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}
