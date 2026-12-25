# Arquitectura del Sistema - LetterWatch

## 1. Propósito del Proyecto
**LetterWatch** es una aplicación móvil (Android / iOS) desarrollada con React Native y Expo que soluciona el problema de disponibilidad de streaming para los usuarios de [Letterboxd](https://letterboxd.com). La app extrae la Watchlist pública de un usuario mediante web scraping, cruza cada título con la API de **The Movie Database (TMDB)** y la API GraphQL de **JustWatch**, y presenta de forma instantánea qué películas de su lista están incluidas ("Flatrate") en los servicios de suscripción que el usuario tiene activos en la región europea seleccionada (21 países soportados, con España `ES` por defecto), además de avisar sobre novedades recientes y títulos que abandonarán los catálogos próximamente. La interfaz está disponible en 5 idiomas: español, inglés, francés, alemán y ruso.

---

## 2. Stack Tecnológico y Dependencias Clave

* **Framework y Runtime:**
  * **React 19** (`react@^19.1.0`, `react-dom@^19.1.0`)
  * **React Native** (`react-native@^0.81.5`)
  * **Expo SDK 54** (`expo@^54.0.0`) con TypeScript (`typescript@~5.9.2`)
  * **Expo Router v6** (`expo-router@~6.0.24`, sistema de rutas basado en archivos)
* **Diseño e Interfaz (UI/UX):**
  * **React Native Paper v5** (`react-native-paper@^5.15.3`, componentes Material Design 3)
  * **Material Color Utilities** (`@material/material-color-utilities@^0.3.0`, generación de paletas tonales M3 a partir de un color semilla)
  * **Expo Image** (`expo-image@~3.0.11`, renderizado y caché eficiente de pósters y logos)
  * **Expo Vector Icons** (`@expo/vector-icons@^15.1.1`, glifos Material Community Icons)
  * **React Native Safe Area Context & Screens** (`react-native-safe-area-context`, `react-native-screens`)
* **Red, Datos y Scraping:**
  * **Axios** (`axios@^1.22.0`, cliente HTTP para llamadas a Letterboxd, TMDB y JustWatch con timeout, límite de tamaño/redirecciones y `AbortSignal`)
  * **Parser HTML ligero propio** en `src/services/letterboxd.ts` (extracción directa por atributos sin construir DOM completo)
* **Almacenamiento Local y Seguridad:**
  * **Expo SecureStore** (`expo-secure-store@~15.0.8`, cifrado nativo en Android Keystore / iOS Keychain con `WHEN_UNLOCKED_THIS_DEVICE_ONLY` para la API Key de TMDB, con migración automática desde AsyncStorage)
  * **AsyncStorage** (`@react-native-async-storage/async-storage@2.2.0`, persistencia de usuario, preferencias de idioma/región/plataformas y caché validada de películas)
  * **Hardening nativo Android** (`app.json`): `allowBackup: false` y bloqueo explícito de permisos no necesarios (`READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, `SYSTEM_ALERT_WINDOW`, `VIBRATE`)
* **Build y Distribución:**
  * **GitHub Actions (Gradle):** [.github/workflows/build-android.yml](file:///home/manuqc98/reposPersonales/letterwatch/.github/workflows/build-android.yml) compila y publica automáticamente el APK de Android (`LetterWatch-<tag>.apk`) como artefacto y en GitHub Releases cuando se sube un tag `v*` sobre `main`.
  * **Expo Application Services (EAS Build)** (`eas.json`) y scripts locales `android:release` / `android:install` en `package.json`.

---

## 3. Mapa y Responsabilidades de Directorios

```
letterwatch/
├── app/                        # Capa de Navegación y Pantallas (Expo Router)
│   ├── _layout.tsx             # Stack raíz: Temas (Paper + Nav), Snackbar global y rutas
│   ├── onboarding.tsx          # Pantalla de bienvenida: usuario, API Key de TMDB y plataformas
│   ├── settings.tsx            # Pantalla modal de ajustes (usuario, API Key, autoguardado, reset)
│   └── (tabs)/                 # Grupo de pestañas principales (custodiadas por Auth Guard)
│       ├── _layout.tsx         # Layout de Tabs Material 3 + Guard de Onboarding + Header
│       ├── index.tsx           # Tab 1: "Ready to watch" (disponibles en plataformas)
│       ├── news.tsx            # Tab 2: "News" (incorporaciones en los últimos 14 días)
│       └── watchout.tsx        # Tab 3: "WatchOut" (salidas en los próximos 30 días)
├── src/
│   ├── components/             # Componentes visuales reutilizables
│   │   ├── ApiKeyInput.tsx     # Campo de API Key de TMDB (onboarding y Ajustes) con enlace a TMDB
│   │   ├── EmptyState.tsx      # Estado vacío para listas sin resultados o errores suaves
│   │   ├── FeedControls.tsx    # Barra de chips rápidos para ordenación y filtros combinables
│   │   ├── LanguagePickerDialog.tsx # Selector modal de idioma (ES, EN, FR, DE, RU)
│   │   ├── MovieGrid.tsx       # Cuadrícula responsive de 3 columnas para pósters
│   │   ├── MoviePosterCard.tsx # Tarjeta accesible memoizada de película con nota, logos y enlace
│   │   ├── NoticeCard.tsx      # Banner informativo tonal estilo Material 3
│   │   ├── NumericFilterSlider.tsx # Filtro ≤/≥ con barra nativa (duración, época, nota)
│   │   ├── PlatformList.tsx    # Lista agrupada con switches filtrada por la región activa
│   │   ├── ProgressCard.tsx    # Barra de progreso suscrita a ScanProgressContext
│   │   ├── RegionPickerDialog.tsx # Selector modal de región europea (21 países)
│   │   ├── ScanFab.tsx         # Floating Action Button flotante para refrescar catálogo
│   │   └── SnackbarProvider.tsx# Contexto y host global para avisos tipo toast
│   ├── constants/              # Constantes de configuración, catálogo y diseño
│   │   ├── genres.ts           # Diccionario oficial de géneros TMDB en 5 idiomas (es/en/fr/de/ru)
│   │   ├── platforms.ts        # Catálogo europeo de plataformas, IDs TMDB, packages JW y regiones
│   │   ├── regions.ts          # 21 países europeos soportados (ISO 3166-1 alpha-2 + banderas)
│   │   └── theme.ts            # Semilla naranja (#FF8000), paletas M3 light/dark y tokens
│   ├── context/
│   │   ├── LanguageContext.tsx # Estado global de idioma, diccionarios y persistencia
│   │   └── WatchlistContext.tsx# Estado global + ScanProgressContext: pipeline, región, pool TMDB, caché y cruce
│   ├── i18n/                   # Sistema de internacionalización tipado (es, en, fr, de, ru)
│   │   ├── format.ts           # Formateo localizado (fechas, decimales, duración, detección de locale)
│   │   ├── translations.ts     # Diccionarios completos con pluralización en los 5 idiomas
│   │   └── types.ts            # Tipos de idioma, metadatos (locale, TMDB/JW) e interfaz del diccionario
│   ├── services/               # Integraciones externas y almacenamiento
│   │   ├── justwatch.ts        # Cliente GraphQL de JustWatch (incremental en News + Leaving)
│   │   ├── letterboxd.ts       # Scraper HTML ligero de Letterboxd (streaming por página, timeout, retry)
│   │   ├── storage.ts          # Abstracción SecureStore (API Key cifrada) + AsyncStorage (caché validada, epoch)
│   │   └── tmdb.ts             # Cliente REST TMDB: w342, fallback ±1 año, errores sanitizados sin fugas de clave
│   └── utils/
│       ├── movieFilters.ts     # Lógica pura de filtrado combinable, ordenación y formateo del feed
│       ├── safeLog.ts          # Sanitización de errores/URLs sensibles y logging exclusivo de __DEV__
│       └── validation.ts       # Validación de usuarios, slugs, URLs de TMDB, fechas ISO y sleep cancelable
├── AGENTS.md                   # Reglas e instrucciones para agentes de IA
├── app.json                    # Manifiesto de configuración de la app de Expo
├── eas.json                    # Configuración de compilaciones EAS (preview, production)
└── package.json                # Dependencias y scripts de ejecución
```

---

## 4. Puntos de Entrada y Flujo Estructural

1. **Punto de Entrada Primario ([app/_layout.tsx](file:///home/manuqc98/reposPersonales/letterwatch/app/_layout.tsx)):**
   - Detecta el esquema de color del sistema (`useColorScheme`).
   - Envuelve la aplicación en `PaperProvider` (tema Material 3) y `ThemeProvider` (`@react-navigation/native`).
   - Monta el `SnackbarProvider` global.
   - Declara la pila (`Stack`) nativa donde `(tabs)` es la ruta principal, y `onboarding` y `settings` se apilan por encima sin barra de navegación inferior.

2. **Control de Acceso y Tabs ([app/(tabs)/_layout.tsx](file:///home/manuqc98/reposPersonales/letterwatch/app/(tabs)/_layout.tsx)):**
   - Instancia el `WatchlistProvider`, que comparte la lógica entre las tres pestañas.
   - Actúa como guardia de navegación: si falta el usuario, las plataformas o la API Key de TMDB, redirige inmediatamente a `/onboarding`.
   - Renderiza la barra inferior de navegación `BottomNavigation.Bar` de React Native Paper conectada al router.

3. **Capa de Estado Centralizada ([src/context/WatchlistContext.tsx](file:///home/manuqc98/reposPersonales/letterwatch/src/context/WatchlistContext.tsx)):**
   - Gestiona el ciclo de vida del escaneo, la carga de datos desde `AsyncStorage`, y calcula de forma reactiva en memoria las colecciones `readyMovies`, `newsMovies` y `leavingMovies`.
