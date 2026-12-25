import { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Button, HelperText, List, Surface, Text, TextInput, useTheme } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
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

type KeyErrorType = TmdbKeyCheckError | 'EMPTY';

export default function Onboarding() {
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const showSnackbar = useSnackbar();
  const { language, setLanguage, t } = useLanguage();
  const [username, setUsername] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [region, setRegion] = useState<RegionCode>(DEFAULT_REGION);
  const [regionTouched, setRegionTouched] = useState(false);
  const [platforms, setPlatforms] = useState<Record<PlatformKey, boolean>>(DEFAULT_PLATFORMS);
  const [userError, setUserError] = useState(false);
  const [keyError, setKeyError] = useState<KeyErrorType | null>(null);
  const [platformError, setPlatformError] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [langDialogVisible, setLangDialogVisible] = useState(false);
  const [regionDialogVisible, setRegionDialogVisible] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  // Posición (dentro del scroll) de cada sección, para llevar al usuario
  // al campo con error en vez de a un offset fijo.
  const sectionY = useRef({ user: 0, key: 0 });

  // Precarga lo que ya hubiera guardado (p. ej. un usuario de una versión
  // sin clave de TMDB): incluidas sus plataformas y región, para no pisarlas
  // con los defaults al guardar. Solo rellena lo que el usuario aún no ha tocado.
  useEffect(() => {
    async function loadExisting() {
      try {
        const [storedUser, storedKey, storedPlatforms, storedRegion] = await Promise.all([
          StorageService.getUsername(),
          StorageService.getTmdbApiKey(),
          StorageService.getPlatforms(),
          StorageService.getRegion(),
        ]);
        if (storedUser) setUsername((prev) => prev || storedUser);
        if (storedKey) setApiKey((prev) => prev || storedKey);
        if (storedPlatforms) {
          setPlatforms((prev) => (prev === DEFAULT_PLATFORMS ? storedPlatforms : prev));
        }
        if (storedRegion && !regionTouched) setRegion(storedRegion);
      } catch (e) {
        logError('Error loading saved data:', e);
      }
    }
    loadExisting();
  }, [regionTouched]);

  const scrollToSection = (section: 'user' | 'key') => {
    // El paddingTop del contenido incluye el inset superior: se descuenta
    // para que el título de la sección no quede bajo la status bar.
    const y = Math.max(0, sectionY.current[section] - insets.top - Spacing.sm);
    scrollRef.current?.scrollTo({ y, animated: true });
  };

  const togglePlatform = (key: PlatformKey) => {
    setPlatformError(false);
    setPlatforms((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSelectLanguage = (next: LanguageCode) => {
    setLangDialogVisible(false);
    setLanguage(next).catch((e) => logError('Error saving language:', e));
  };

  const handleSelectRegion = (next: RegionCode) => {
    setRegionTouched(true);
    setRegion(next);
    setPlatformError(false);
    setRegionDialogVisible(false);
  };

  const keyErrorMsg =
    keyError === 'EMPTY'
      ? t.tmdbErrors.emptyOnboarding
      : keyError === 'V4_TOKEN'
        ? t.tmdbErrors.v4Token
        : keyError === 'INVALID_KEY'
          ? t.tmdbErrors.invalidKey
          : keyError === 'NETWORK'
            ? t.tmdbErrors.network
            : null;

  const handleSave = async () => {
    const trimmedUser = username.trim();
    const trimmedKey = apiKey.trim();
    const userInvalid = !isValidLetterboxdUsername(trimmedUser);
    const keyMissing = !trimmedKey;
    const platformMissing = !hasActivePlatformInRegion(platforms, region);

    if (userInvalid) setUserError(true);
    if (keyMissing) setKeyError('EMPTY');
    if (platformMissing) setPlatformError(true);

    if (userInvalid || keyMissing || platformMissing) {
      // Al primer campo con error. El de plataformas vive junto al botón:
      // si es el único, ya está a la vista y no se mueve el scroll.
      if (userInvalid) scrollToSection('user');
      else if (keyMissing) scrollToSection('key');
      return;
    }

    setIsValidating(true);
    setKeyError(null);
    try {
      const keyProblem = await TMDBService.checkKey(trimmedKey);
      if (keyProblem) {
        setKeyError(keyProblem);
        scrollToSection('key');
        return;
      }

      try {
        await StorageService.saveSetup(trimmedUser, trimmedKey, platforms, region);
      } catch (e) {
        logError('Error saving setup:', e);
        showSnackbar(t.onboarding.saveError);
        return;
      }

      setApiKey('');
      router.replace('/');
    } finally {
      setIsValidating(false);
    }
  };

  return (
    <ScrollView
      ref={scrollRef}
      style={{ flex: 1 }}
      keyboardShouldPersistTaps="handled"
      // iOS: amplía el rango de scroll cuando el teclado está abierto
      // (en Android lo resuelve el softwareKeyboardLayoutMode=resize por defecto)
      automaticallyAdjustKeyboardInsets
      contentContainerStyle={{
        padding: Spacing.lg,
        paddingTop: insets.top + Spacing.md,
        paddingBottom: insets.bottom + Spacing.xl,
        gap: Spacing.sm,
      }}
    >
      <View style={{ alignItems: 'flex-end' }}>
        <Button
          mode="contained-tonal"
          icon="translate"
          compact
          onPress={() => setLangDialogVisible(true)}
          style={{ borderRadius: Radius.xl }}
        >
          {`${LANGUAGE_META[language].flag} ${t.languageNames[language]}`}
        </Button>
      </View>

      <Text variant="displaySmall" style={{ marginTop: Spacing.xs }}>
        {t.onboarding.title}
      </Text>
      <Text
        variant="bodyLarge"
        style={{ color: theme.colors.onSurfaceVariant, marginBottom: Spacing.md }}
      >
        {t.onboarding.subtitle}
      </Text>

      <Text
        variant="titleMedium"
        style={{ marginTop: Spacing.xs }}
        onLayout={(e) => {
          sectionY.current.user = e.nativeEvent.layout.y;
        }}
      >
        {t.onboarding.stepUser}
      </Text>
      <TextInput
        mode="outlined"
        label={t.onboarding.usernameLabel}
        placeholder={t.onboarding.usernamePlaceholder}
        value={username}
        onChangeText={(text) => {
          setUserError(false);
          setUsername(text);
        }}
        autoCapitalize="none"
        autoCorrect={false}
        error={userError}
        left={<TextInput.Icon icon="account" />}
        outlineStyle={{ borderRadius: Radius.md }}
      />
      <HelperText type="error" visible={userError}>
        {t.onboarding.usernameError}
      </HelperText>

      <Text
        variant="titleMedium"
        style={{ marginTop: Spacing.sm }}
        onLayout={(e) => {
          sectionY.current.key = e.nativeEvent.layout.y;
        }}
      >
        {t.onboarding.stepKey}
      </Text>
      <ApiKeyInput
        label={t.onboarding.keyLabel}
        placeholder={t.onboarding.keyPlaceholder}
        value={apiKey}
        onChangeText={(text) => {
          setKeyError(null);
          setApiKey(text);
        }}
        errorMsg={keyErrorMsg}
        hint={t.onboarding.keyHint}
        linkLabel={t.onboarding.keyLink}
      />

      <Text variant="titleMedium" style={{ marginTop: Spacing.md }}>
        {t.onboarding.stepRegion}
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
          title={`${REGION_FLAGS[region]}  ${t.regions[region]} (${region})`}
          description={t.onboarding.regionDescription}
          left={(props) => <List.Icon {...props} icon="earth" />}
          right={(props) => <List.Icon {...props} icon="chevron-right" />}
          onPress={() => setRegionDialogVisible(true)}
        />
      </Surface>

      <Text variant="titleMedium" style={{ marginTop: Spacing.md }}>
        {t.onboarding.stepPlatforms}
      </Text>
      <PlatformList platforms={platforms} region={region} onToggle={togglePlatform} />
      <HelperText type="error" visible={platformError}>
        {t.onboarding.platformError}
      </HelperText>

      <Button
        mode="contained"
        icon="arrow-right"
        loading={isValidating}
        disabled={isValidating}
        onPress={handleSave}
        contentStyle={{ height: 56, flexDirection: 'row-reverse' }}
        labelStyle={{ fontSize: 16 }}
        style={{ borderRadius: Radius.xl, marginTop: Spacing.md }}
      >
        {isValidating ? t.onboarding.validating : t.onboarding.start}
      </Button>

      <LanguagePickerDialog
        visible={langDialogVisible}
        selected={language}
        onSelect={handleSelectLanguage}
        onDismiss={() => setLangDialogVisible(false)}
      />

      <RegionPickerDialog
        visible={regionDialogVisible}
        selected={region}
        onSelect={handleSelectRegion}
        onDismiss={() => setRegionDialogVisible(false)}
      />
    </ScrollView>
  );
}
