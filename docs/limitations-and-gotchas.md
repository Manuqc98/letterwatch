# Limitaciones Conocidas, Gotchas y Deuda Técnica - LetterWatch

Este documento reúne las restricciones de diseño, comportamientos no evidentes, dependencias frágiles y advertencias críticas que cualquier desarrollador o agente de IA debe conocer antes de realizar cambios en el código.

---

## 1. Cosas a las que no se llega (Limitaciones Funcionales)

1. **Scraping sin API Oficial de Letterboxd:**
   * Letterboxd no cuenta con una API pública abierta para desarrolladores individuales. La extracción se realiza mediante scraping HTML del DOM público (`https://letterboxd.com/{user}/watchlist/page/{n}/`).
   * **Tope de 280 películas:** Se analizan como máximo 10 páginas (28 páginas por película = 280 títulos). Si el usuario tiene una watchlist superior, la aplicación procesa únicamente las primeras 280 y muestra un aviso visual de lista truncada (`truncated: true`).
   * **Listas privadas:** No se puede acceder a watchlists privadas o cuentas protegidas.
2. **Región configurable entre 21 países de Europa:**
   * La disponibilidad de TMDB (`watch/providers`) y JustWatch soporta los 21 principales países europeos (`ES`, `GB`, `FR`, `DE`, `IT`, `PT`, `NL`, `BE`, `AT`, `CH`, `IE`, `SE`, `NO`, `DK`, `FI`, `PL`, `CZ`, `GR`, `RO`, `HU`, `RU`), con España (`ES`) como valor por defecto para retrocompatibilidad. Regiones fuera de Europa (p. ej. `US`, `LATAM`) no están incluidas en el selector actual.
   * **Gotcha multi-región en proveedores:** Algunos servicios cambian de `provider_id` en TMDB y de `shortName` en JustWatch según el país (p. ej. Amazon Prime Video es `119`/`prv` en `ES`/`FR`/`IT` pero `9`/`amp` en `GB`/`DE`/`AT`). `src/constants/platforms.ts` agrupa todos los IDs equivalentes y filtra las plataformas visibles según la región activa.
   * **Caché ligada a usuario y región:** `CachedData` persiste `region`. Si el usuario cambia de país en Ajustes, la vista se vacía hasta pulsar *Actualizar* (para no mostrar disponibilidad del país anterior), pero durante el siguiente escaneo se reutilizan los `tmdbId` y metadatos frescos en disco del mismo usuario para consultar únicamente `/watch/providers` (~1 KB) de la nueva región.
3. **Incompatibilidad con Web (`expo start --web`):**
   * Las peticiones HTTP realizadas directamente desde el navegador web hacia `letterboxd.com` son bloqueadas por políticas de **CORS**. La aplicación está concebida exclusivamente para entornos nativos móviles (Android / iOS con Expo Go o compilación nativa EAS).
4. **Exclusivo para Películas:**
   * No existe soporte para series de televisión o documentales por episodios. Los filtros de JustWatch y TMDB descartan explícitamente formatos distintos de largometraje (`MOVIE`).

---

## 2. Gotchas y Supuestos Técnicos (Comportamientos no evidentes)

### A. API GraphQL no oficial de JustWatch
* La aplicación consulta el endpoint privado de JustWatch (`https://apis.justwatch.com/graphql`) sin autenticación.
* **Gotcha:** Este endpoint puede cambiar de esquema o aplicar protecciones sin previo aviso.
* **Mitigación en código:** Se aplica un timeout estricto de 8 segundos (`TIMEOUT_MS = 8000`) y degradación tolerante a fallos: si JustWatch falla, las pestañas `News` y `WatchOut` muestran datos cacheados o un estado vacío con advertencia, **sin impedir jamás que la pestaña principal `Ready to watch` funcione con normalidad**.
* **Gotcha de IDs de series:** JustWatch a veces clasifica contenido mixto o envía IDs con sintaxis `12345:2` (id:temporada). [src/services/justwatch.ts](file:///home/manuqc98/reposPersonales/letterwatch/src/services/justwatch.ts) descarta explícitamente cualquier identificador que contenga `:` o que no sea un entero positivo.

### B. Desfase de Zona Horaria en Fechas Date-Only
* Las fechas retornadas por JustWatch (`availableFromTime`, `availableTo`) vienen en formato ISO parcial o fecha pura `YYYY-MM-DD`.
* **Gotcha:** Parsear cadenas `YYYY-MM-DD` mediante `new Date(str)` en husos horarios occidentales interpreta la fecha como medianoche UTC, provocando que en husos locales negativos o positivos la fecha cambie de día (p. ej. mostrar 11 de septiembre en lugar de 12).
* **Solución:** Se implementó [fmtDay](file:///home/manuqc98/reposPersonales/letterwatch/src/context/WatchlistContext.tsx#L36-L39) que realiza manipulación directa de cadenas (`iso.slice(0, 10).split('-')`) evitando cualquier conversión por el motor de fecha de JavaScript.

### C. Condición de Carrera en Borrado de Datos (`cacheEpoch`)
* **Gotcha:** Un escaneo de watchlist puede tardar varios segundos. Si el usuario pulsa *"Borrar todos los datos y reiniciar"* o cambia de usuario en Ajustes mientras un escaneo está en curso, la promesa de red podría resolver segundos más tarde y sobreescribir el almacenamiento con los datos del usuario anterior.
* **Solución:** [StorageService](file:///home/manuqc98/reposPersonales/letterwatch/src/services/storage.ts) implementa un contador en memoria `cacheEpoch` que incrementan `clearAll()` y `invalidateScans()` (cambio de usuario). Al iniciar el escaneo se guarda el epoch; si varía (se comprueba tras cada lote y al final), los datos se descartan sin guardarse en `AsyncStorage`.
* **Gotcha adicional:** Al volver de Ajustes con un escaneo en marcha, el focus de `(tabs)` no recarga la caché (el escaneo "es dueño" del estado). Por eso el escaneo invalidado no se limita a no persistir: resincroniza la vista con lo que haya en disco (`resyncFromStorage`), o seguiría mostrando la watchlist del usuario anterior.

### D. Rate Limiting de TMDB (HTTP 429)
* TMDB permite aproximadamente 40-50 peticiones por segundo. Con lotes de 20 películas simultáneas se mantiene un margen seguro, pero pueden producirse picos.
* **Solución:** [src/services/tmdb.ts](file:///home/manuqc98/reposPersonales/letterwatch/src/services/tmdb.ts#L23-L35) intercepta errores `429`, lee el encabezado `retry-after` y espera el tiempo correspondiente antes de reintentar la llamada. Si la llamada reintentada fallara, la película conserva sus datos previos en lugar de marcarse como "no disponible".
* **Gotcha de timeouts:** El cliente HTTP de React Native en Android (OkHttp) no aplica timeout por defecto: sin el `TIMEOUT_MS` de `getWithRetry`, una conexión medio caída dejaría un lote (y el escaneo entero, con el FAB bloqueado) esperando para siempre.

### E. Clave TMDB Parametrizable por Usuario y Almacenamiento Cifrado
* Anteriormente la clave iba fija en `EXPO_PUBLIC_TMDB_API_KEY` y luego en texto plano en `AsyncStorage`. Actualmente cada usuario introduce y valida su propia clave gratuita desde el Onboarding y desde Ajustes, y se almacena cifrada en **`expo-secure-store`** (`letterwatch_tmdb_api_key`, Android Keystore / iOS Keychain con `WHEN_UNLOCKED_THIS_DEVICE_ONLY`). Si existía una clave previa en `AsyncStorage` (`@letterwatch_tmdb_api_key`), `StorageService.getTmdbApiKey()` la migra automáticamente a `SecureStore` y elimina la copia en texto plano.
* Si el dispositivo no tiene clave guardada, `StorageService.getTmdbApiKey()` usa `EXPO_PUBLIC_TMDB_API_KEY` como fallback **solo en builds de desarrollo (`__DEV__`)**. En un APK distribuido la clave del desarrollador nunca se precarga en el onboarding ni sobrevive a "Borrar todo". Aun así, cualquier `EXPO_PUBLIC_*` definida al compilar se empaqueta en el bundle: no la registres como variable de entorno de EAS.
* `TMDBService` no guarda la clave: la pide a `StorageService.getTmdbApiKey()` en cada petición y sanitiza cualquier error HTTP antes de relanzarlo o registrarlo (`src/utils/safeLog.ts`), evitando que objetos `AxiosError` con `config.params.api_key` lleguen a logs o trazas.
* **Gotcha:** La página de API de TMDB muestra a la vez la "API Key" (v3, 32 caracteres hex) y el "API Read Access Token" (v4, un JWT largo que empieza por `eyJ`). La app solo admite la v3; `TMDBService.checkKey` detecta el token v4 y rechaza formatos con caracteres inválidos antes de hacer la petición.

### F. Firma de Release APK en GitHub Actions
* El workflow `.github/workflows/build-android.yml` ejecuta `expo prebuild --clean`, que genera `android/app/build.gradle` con `signingConfigs.debug` para el build `release` por defecto. Para distribución pública segura conviene configurar un keystore privado de producción (almacenado en GitHub Actions Secrets o EAS Credentials) para evitar que terceros puedan firmar actualizaciones compatibles con el `debug.keystore` público de Android.

---

## 3. Deuda Técnica

1. **Fragilidad de Selectores HTML en Letterboxd:**
   * El scraper ligero depende de que Letterboxd mantenga `div.react-component` con los atributos `data-item-slug` y `data-item-name` (y la clase `paginate-page`). Si Letterboxd rediseña su frontend o implementa un challenge anti-bot (Cloudflare Turnstile), el servicio dejará de extraer datos.
2. **Caché en JSON monobloque:**
   * Toda la lista de películas cacheadas se almacena serializada en una única entrada de `AsyncStorage` (`@letterwatch_cache`, con espejo en memoria `cacheMirror`). Para 280 películas el tamaño es pequeño (< 100 KB), pero un modelo relacional (SQLite con `expo-sqlite`) sería más robusto si el volumen aumentara.

---

## 4. Advertencias Críticas para Agentes de IA

> [!IMPORTANT]
> **Expo SDK 54**: Este proyecto utiliza Expo SDK 54 con React 19. Consulta siempre la documentación oficial versionada en https://docs.expo.dev/versions/v54.0.0/. No utilices APIs obsoletas de versiones anteriores.

> [!WARNING]
> **No mover el filtrado de plataformas al escaneo:**
> La app guarda **todos** los proveedores flatrate de cada película en la caché local. El filtrado contra `userPlatforms` se realiza **estrictamente en memoria al renderizar** (mediante selectores en `WatchlistContext.tsx`). Esto permite que cuando el usuario activa o desactiva Netflix o HBO en Ajustes, el cambio sea instantáneo sin volver a consultar TMDB ni re-escanear.

> [!CAUTION]
> **No modificar el cálculo de ancho en `MovieGrid.tsx`:**
> Las tarjetas en `MovieGrid` usan un ancho explícito en píxeles (`cardWidth = Math.floor(...)`). **No** reemplaces esto por `flex: 1` en las columnas, ya que provocaría que la última fila (cuando tiene 1 o 2 películas) se ensanche horizontalmente deformando la relación de aspecto del póster.
