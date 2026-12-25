import { useEffect, useRef, useState } from 'react';
import { ScrollView } from 'react-native';
import {
  Button,
  Dialog,
  Divider,
  HelperText,
  List,
  Portal,
  Surface,
  Text,
  TextInput,
  useTheme,
} from 'react-native-paper';
import { useRouter } from 'expo-router';
import { StorageService } from '../src/services/storage';
import { TMDBService, type TmdbKeyCheckError } from '../src/services/tmdb';
import {
  DEFAULT_PLATFORMS,
  hasActivePlatformInRegion,
  PlatformKey,
} from '../src/constants/platforms';
import { DEFAULT_REGION, REGION_FLAGS, type RegionCode } from '../src/constants/regions';
import { Radius, Spacing } from '../src/constants/theme';
import { PlatformList } from '../src/components/PlatformList';
import { ApiKeyInput } from '../src/components/ApiKeyInput';
import { LanguagePickerDialog } from '../src/components/LanguagePickerDialog';
import { RegionPickerDialog } from '../src/components/RegionPickerDialog';
import { useSnackbar } from '../src/components/SnackbarProvider';
import { useLanguage } from '../src/context/LanguageContext';
import { LANGUAGE_META, type LanguageCode } from '../src/i18n/types';
import { logError } from '../src/utils/safeLog';
import { isValidLetterboxdUsername } from '../src/utils/validation';

type KeyErrorType = TmdbKeyCheckError | 'EMPTY' | 'SAVE_FAILED';

function maskApiKey(key: string | null): string | null {
  if (!key) return null;
  if (key.length <= 8) return '••••••••';
  return `••••••••••••${key.slice(-4)}`;
}

export default function Settings() {
  const router = useRouter();
  const theme = useTheme();
  const showSnackbar = useSnackbar();
  const { language, setLanguage, t } = useLanguage();
  const tRef = useRef(t);
  tRef.current = t;
  const [username, setUsername] = useState('');
  // Solo se guarda la vista enmascarada en estado React, nunca la clave en claro.
  const [maskedApiKey, setMaskedApiKey] = useState<string | null>(null);
  const [region, setRegion] = useState<RegionCode>(DEFAULT_REGION);
  const [platforms, setPlatforms] = useState<Record<PlatformKey, boolean>>(DEFAULT_PLATFORMS);
  // Hasta cargar, username/maskedApiKey/region valen defaults y las comparaciones de "no ha
  // cambiado" de los diálogos no son fiables: las filas no se pueden tocar.
  const [loaded, setLoaded] = useState(false);

  // Diálogo de edición de usuario
  const [editUserVisible, setEditUserVisible] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [userError, setUserError] = useState(false);
  const [isSavingUser, setIsSavingUser] = useState(false);

  // Diálogo de edición de API Key
  const [editKeyVisible, setEditKeyVisible] = useState(false);
  const [newKey, setNewKey] = useState('');
  const [keyError, setKeyError] = useState<KeyErrorType | null>(null);
  const [isValidatingKey, setIsValidatingKey] = useState(false);

  // Diálogos de idioma y región
  const [languageDialogVisible, setLanguageDialogVisible] = useState(false);
  const [regionDialogVisible, setRegionDialogVisible] = useState(false);

  // Diálogo de borrar todo
  const [confirmLogoutVisible, setConfirmLogoutVisible] = useState(false);

  useEffect(() => {
    async function loadData() {
      try {
        const [storedUser, storedPlatforms, storedKey, storedRegion] = await Promise.all([
          StorageService.getUsername(),
          StorageService.getPlatforms(),
          StorageService.getTmdbApiKey(),
          StorageService.getRegion(),
        ]);
        if (storedUser) setUsername(storedUser);
        if (storedPlatforms) setPlatforms(storedPlatforms);
        setMaskedApiKey(maskApiKey(storedKey));
        setRegion(storedRegion);
        setLoaded(true);
      } catch (e) {
        logError('Error loading settings:', e);
        showSnackbar(tRef.current.settings.loadError);
      }
    }
    loadData();
  }, [showSnackbar]);

  // Autoguardado: cada toggle persiste al instante. El invariante del
  // onboarding (al menos una plataforma activa en la región actual) se
  // mantiene bloqueando el apagado de la última.
  const togglePlatform = (key: PlatformKey) => {
    // Antes de cargar, `platforms` son los defaults: guardarlos pisaría la
    // selección real del usuario.
    if (!loaded) return;
    const next = { ...platforms, [key]: !platforms[key] };
    if (!hasActivePlatformInRegion(next, region)) {
      showSnackbar(t.settings.platformsKeepOne);
      return;
    }
    setPlatforms(next);
    StorageService.setPlatforms(next).catch((e) => {
      logError('Error saving platforms:', e);
      showSnackbar(t.settings.platformsSaveError);
    });
  };

  const handleSelectLanguage = (next: LanguageCode) => {
    setLanguageDialogVisible(false);
    if (next === language) return;
    setLanguage(next).catch((e) => {
      logError('Error saving language:', e);
      showSnackbar(t.settings.platformsSaveError);
    });
  };

  const handleSelectRegion = async (next: RegionCode) => {
    setRegionDialogVisible(false);
    if (!loaded || next === region) return;
    try {
      await StorageService.setRegion(next);
      StorageService.invalidateScans();
      setRegion(next);
      const countryName = t.regions[next];
      const hasPlatform = hasActivePlatformInRegion(platforms, next);
      showSnackbar(
        hasPlatform
          ? t.settings.regionUpdated(countryName)
          : t.settings.regionUpdatedNeedPlatform(countryName)
      );
    } catch (e) {
      logError('Error saving region:', e);
      showSnackbar(t.settings.platformsSaveError);
    }
  };

  const handleOpenEditUser = () => {
    setNewUsername(username);
    setUserError(false);
    setEditUserVisible(true);
  };

  const handleSaveUser = async () => {
    if (isSavingUser) return;
    const trimmed = newUsername.trim();
    if (!isValidLetterboxdUsername(trimmed)) {
      setUserError(true);
      return;
    }

    // Si no ha cambiado el usuario, se cierra sin invalidar el escaneo en curso
    if (trimmed === username) {
      setEditUserVisible(false);
      return;
    }

    setIsSavingUser(true);
    try {
      await StorageService.setUsername(trimmed);
      // La caché no se borra: es del usuario anterior y el feed ya la ignora
      // (volver a él la recupera). Basta con cortar el escaneo en curso.
      StorageService.invalidateScans();
      setUsername(trimmed);
      setEditUserVisible(false);
      showSnackbar(t.settings.editUserSaved);
    } catch (e) {
      logError('Error saving user:', e);
      showSnackbar(t.settings.editUserSaveError);
    } finally {
      setIsSavingUser(false);
    }
  };

  const handleOpenEditKey = () => {
    setNewKey('');
    setKeyError(null);
    setEditKeyVisible(true);
  };

  const handleCloseEditKey = () => {
    if (isValidatingKey) return;
    setEditKeyVisible(false);
    setNewKey('');
    setKeyError(null);
  };

  const keyErrorMsg =
    keyError === 'EMPTY'
      ? t.tmdbErrors.empty
      : keyError === 'V4_TOKEN'
        ? t.tmdbErrors.v4Token
        : keyError === 'INVALID_KEY'
          ? t.tmdbErrors.invalidKey
          : keyError === 'NETWORK'
            ? t.tmdbErrors.network
            : keyError === 'SAVE_FAILED'
              ? t.settings.editKeySaveError
              : null;

  const handleSaveKey = async () => {
    const trimmed = newKey.trim();
    if (!trimmed) {
      setKeyError('EMPTY');
      return;
    }

    setIsValidatingKey(true);
    setKeyError(null);
    try {
      const currentKey = await StorageService.getTmdbApiKey().catch(() => null);
      if (trimmed === currentKey) {
        setEditKeyVisible(false);
        setNewKey('');
        return;
      }

      const keyProblem = await TMDBService.checkKey(trimmed);
      if (keyProblem) {
        setKeyError(keyProblem);
        return;
      }

      try {
        await StorageService.setTmdbApiKey(trimmed);
      } catch (e) {
        logError('Error saving TMDB key:', e);
        setKeyError('SAVE_FAILED');
        return;
      }
      setMaskedApiKey(maskApiKey(trimmed));
      setEditKeyVisible(false);
      setNewKey('');
      showSnackbar(t.settings.editKeySaved);
    } finally {
      setIsValidatingKey(false);
    }
  };

  const handleLogout = async () => {
    try {
      await StorageService.clearAll();
    } catch (e) {
      logError('Error clearing data:', e);
      showSnackbar(t.settings.resetError);
      return;
    }
    setUsername('');
    setMaskedApiKey(null);
    setNewKey('');
    // dismissAll vacía el stack hasta la raíz antes de reemplazarla:
    // así el back de Android no puede volver a una pantalla con datos borrados.
    router.dismissAll();
    router.replace('/onboarding');
  };

  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ padding: Spacing.md, paddingBottom: Spacing.xl * 2, gap: Spacing.sm }}
    >
      <Text variant="titleMedium" style={{ marginTop: Spacing.sm }}>
        {t.settings.accountSection}
      </Text>
      <Surface
        mode="flat"
        style={{
          borderRadius: Radius.xl,
          overflow: 'hidden',
          backgroundColor: theme.colors.elevation.level1,
        }}
      >
        <List.Item
          title={loaded ? username || t.common.unconfiguredUser : t.common.loading}
          description={t.settings.userDescription}
          left={(props) => <List.Icon {...props} icon="account-circle-outline" />}
          right={(props) => <List.Icon {...props} icon="pencil-outline" />}
          onPress={handleOpenEditUser}
          disabled={!loaded}
        />
        <Divider />
        <List.Item
          title={loaded ? maskedApiKey ?? t.common.notConfigured : t.common.loading}
          description={t.settings.keyDescription}
          left={(props) => <List.Icon {...props} icon="key-variant" />}
          right={(props) => <List.Icon {...props} icon="pencil-outline" />}
          onPress={handleOpenEditKey}
          disabled={!loaded}
        />
      </Surface>

      <Text variant="titleMedium" style={{ marginTop: Spacing.md }}>
        {t.settings.preferencesSection}
      </Text>
      <Surface
        mode="flat"
        style={{
          borderRadius: Radius.xl,
          overflow: 'hidden',
          backgroundColor: theme.colors.elevation.level1,
        }}
      >
        <List.Item
          title={`${LANGUAGE_META[language].flag}  ${t.languageNames[language]}`}
          description={t.settings.languageDescription}
          left={(props) => <List.Icon {...props} icon="translate" />}
          right={(props) => <List.Icon {...props} icon="chevron-right" />}
          onPress={() => setLanguageDialogVisible(true)}
        />
        <Divider />
        <List.Item
          title={
            loaded
              ? `${REGION_FLAGS[region]}  ${t.regions[region]} (${region})`
              : t.common.loading
          }
          description={t.settings.regionDescription}
          left={(props) => <List.Icon {...props} icon="earth" />}
          right={(props) => <List.Icon {...props} icon="chevron-right" />}
          onPress={() => setRegionDialogVisible(true)}
          disabled={!loaded}
        />
      </Surface>

      <Text variant="titleMedium" style={{ marginTop: Spacing.md }}>
        {t.settings.platformsSection}
      </Text>
      <PlatformList platforms={platforms} region={region} onToggle={togglePlatform} />
      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginLeft: Spacing.xs }}>
        {t.settings.platformsAutoSave}
      </Text>

      <Button
        mode="contained-tonal"
        icon="trash-can-outline"
        buttonColor={theme.colors.errorContainer}
        textColor={theme.colors.onErrorContainer}
        onPress={() => setConfirmLogoutVisible(true)}
        contentStyle={{ height: 48 }}
        style={{ borderRadius: Radius.xl, marginTop: Spacing.xl }}
      >
        {t.settings.resetButton}
      </Button>

      {/* DIÁLOGOS DE EDICIÓN CON CONFIRMACIÓN INTEGRADA */}
      <Portal>
        {/* 1. Diálogo de modificación de usuario */}
        <Dialog visible={editUserVisible} onDismiss={() => !isSavingUser && setEditUserVisible(false)}>
          <Dialog.Icon icon="account-edit-outline" />
          <Dialog.Title style={{ textAlign: 'center' }}>{t.settings.editUserTitle}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginBottom: Spacing.md }}>
              {t.settings.editUserWarning}
            </Text>
            <TextInput
              mode="outlined"
              label={t.settings.editUserLabel}
              value={newUsername}
              onChangeText={(text) => {
                setUserError(false);
                setNewUsername(text);
              }}
              autoCapitalize="none"
              autoCorrect={false}
              error={userError}
              outlineStyle={{ borderRadius: Radius.md }}
            />
            {userError && (
              <HelperText type="error" visible={userError}>
                {t.settings.editUserInvalid}
              </HelperText>
            )}
          </Dialog.Content>
          <Dialog.Actions>
            <Button disabled={isSavingUser} onPress={() => setEditUserVisible(false)}>
              {t.common.cancel}
            </Button>
            <Button loading={isSavingUser} disabled={isSavingUser} onPress={handleSaveUser}>
              {t.common.save}
            </Button>
          </Dialog.Actions>
        </Dialog>

        {/* 2. Diálogo de modificación de API Key */}
        <Dialog visible={editKeyVisible} onDismiss={handleCloseEditKey}>
          <Dialog.Icon icon="key-alert-outline" />
          <Dialog.Title style={{ textAlign: 'center' }}>{t.settings.editKeyTitle}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginBottom: Spacing.md }}>
              {t.settings.editKeyInfo}
            </Text>
            <ApiKeyInput
              label={t.settings.editKeyLabel}
              placeholder={t.settings.editKeyPlaceholder}
              value={newKey}
              onChangeText={(text) => {
                setKeyError(null);
                setNewKey(text);
              }}
              errorMsg={keyErrorMsg}
              hint={t.settings.editKeyHint}
              linkLabel={t.settings.editKeyLink}
            />
          </Dialog.Content>
          <Dialog.Actions>
            <Button disabled={isValidatingKey} onPress={handleCloseEditKey}>
              {t.common.cancel}
            </Button>
            <Button loading={isValidatingKey} disabled={isValidatingKey} onPress={handleSaveKey}>
              {t.settings.editKeySaveAction}
            </Button>
          </Dialog.Actions>
        </Dialog>

        {/* 3. Diálogo de Borrar Todo */}
        <Dialog visible={confirmLogoutVisible} onDismiss={() => setConfirmLogoutVisible(false)}>
          <Dialog.Icon icon="alert-outline" />
          <Dialog.Title style={{ textAlign: 'center' }}>{t.settings.resetDialogTitle}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">{t.settings.resetDialogBody}</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setConfirmLogoutVisible(false)}>{t.common.cancel}</Button>
            <Button
              textColor={theme.colors.error}
              onPress={() => {
                setConfirmLogoutVisible(false);
                handleLogout();
              }}
            >
              {t.settings.resetDialogConfirm}
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>

      <LanguagePickerDialog
        visible={languageDialogVisible}
        selected={language}
        onSelect={handleSelectLanguage}
        onDismiss={() => setLanguageDialogVisible(false)}
      />

      <RegionPickerDialog
        visible={regionDialogVisible}
        selected={region}
        note={t.settings.regionDialogNote}
        onSelect={handleSelectRegion}
        onDismiss={() => setRegionDialogVisible(false)}
      />
    </ScrollView>
  );
}
