# Flujos de Ejecución y Datos - LetterWatch

Este documento detalla los flujos de ejecución críticos de la aplicación, el ciclo de vida de los datos, la interacción entre servicios externos y los mecanismos de sincronización en memoria.

---

## 1. Flujo de Arranque y Control de Acceso (Guarded Navigation)

Cuando el usuario inicia la aplicación:
1. [app/_layout.tsx](file:///home/manuqc98/reposPersonales/letterwatch/app/_layout.tsx) inicializa el tema M3, el `ThemeProvider` de React Navigation y el `SnackbarProvider`.
2. Se monta la ruta raíz `(tabs)`, ejecutando [app/(tabs)/_layout.tsx](file:///home/manuqc98/reposPersonales/letterwatch/app/(tabs)/_layout.tsx).
3. `GuardedTabs` evalúa el valor `configured` provisto por [WatchlistContext.tsx](file:///home/manuqc98/reposPersonales/letterwatch/src/context/WatchlistContext.tsx):
   * `configured === null`: Se muestra un `ActivityIndicator` a pantalla completa mientras se leen `@letterwatch_username`, `@letterwatch_platforms` (AsyncStorage) y la API Key de TMDB cifrada en `SecureStore` (con migración automática desde `@letterwatch_tmdb_api_key` en AsyncStorage) mediante [StorageService](file:///home/manuqc98/reposPersonales/letterwatch/src/services/storage.ts).
   * `configured === false`: No hay usuario, plataformas o clave de TMDB guardadas. Se dispara `<Redirect href="/onboarding" />`.
   * `configured === true`: El usuario y servicios están configurados. Se renderiza el `Tabs` con las tres vistas principales (`news`, `watchout`, `index`).

```mermaid
flowchart TD
    Start([Inicio de App]) --> LoadStorage[StorageService: Leer Usuario, Plataformas y TMDB Key]
    LoadStorage --> CheckConfig{¿Configurado?}
    CheckConfig -- No (falta algún dato) --> OnboardingRoute[Redirigir a /onboarding]
    CheckConfig -- Sí --> LoadCache[Cargar Caché AsyncStorage]
    LoadCache --> RenderTabs[Renderizar Tabs: Ready, News, WatchOut]
    OnboardingRoute --> SaveOnboarding[Guardar Usuario, TMDB Key y Plataformas]
    SaveOnboarding --> ReplaceRoot[router.replace('/')]
    ReplaceRoot --> RenderTabs
```

---

## 2. Flujo de Sincronización y Escaneo Incremental

El escaneo de disponibilidad se dispara cuando el usuario presiona el botón flotante `ScanFab` o durante el primer escaneo tras el onboarding. Se ejecuta en la función `refresh()` de [WatchlistContext.tsx](file:///home/manuqc98/reposPersonales/letterwatch/src/context/WatchlistContext.tsx).

### Fases del Escaneo:

1. **Comprobación de API Key:**
   * Lee la clave con `StorageService.getTmdbApiKey()` (espejo en memoria; solo cae al `.env` en builds `__DEV__`). Si no hay clave, lanza `TmdbError('NOT_CONFIGURED')`: diálogo con acceso a Ajustes y aborta.
   * Si TMDB responde `401` durante el escaneo (`TMDBService` lo convierte en `TmdbError('INVALID_KEY')`), se aborta entero (no se persiste nada), la vista se resincroniza con lo persistido y se muestra el diálogo "API Key no válida" con acceso a Ajustes. Si la clave se cambió en Ajustes durante el escaneo, ese `401` es de la anterior y no se muestra.
2. **Lanzamiento Asíncrono de JustWatch (con TTL de 6 h e incremental):**
   * Si la caché de JustWatch tiene menos de 6 horas (`jwTimestamp`), se reutiliza directamente sin consultas de red. En caso contrario, `getNewOnPlatforms` (pidiendo solo los días desde el último fetch + 2 de margen, con concurrencia acotada a 5) y `getLeavingSoon` se lanzan en paralelo al escaneo principal.
3. **Scraping Ligero de Letterboxd en Streaming ([LetterboxdService](../src/services/letterboxd.ts)):**
   * Descarga la página 1 con Axios (`timeout: 12s`, `AbortSignal` y reintento único ante `429`/timeout).
   * Extrae `data-item-slug`, `data-item-name` y paginación mediante parser ligero sin DOM (~50x más rápido que Cheerio en Hermes).
   * Descarga las páginas restantes en lotes paralelos de 6 (`PAGE_CONCURRENCY = 6`, tope 10 páginas / 280 títulos) entregando cada página por callback `onPage` en cuanto llega.
4. **Pipeline y Pool Continuo contra TMDB ([TMDBService](../src/services/tmdb.ts)):**
   * En cuanto llega la página 1 de Letterboxd, un **pool continuo de 24 workers** (`TMDB_CONCURRENCY = 24`) empieza a procesar la cola sin barreras por lote.
   * **Búsqueda Incremental con Fallback ±1 año:** Si ya tiene `tmdbId`, se salta `/search/movie`. Si es nueva y no coincide por año exacto (p. ej. estreno en festival vs comercial), reintenta sin año aceptando coincidencia a `±1 año`.
   * **Llamada Ligera vs Completa:** Si los metadatos (`posterUrl` en `w342`, `genreIds`, `runtime`, `voteAverage`) tienen menos de 14 días (`metaUpdatedAt`), consulta únicamente `/movie/{id}/watch/providers` (~1 KB). En caso contrario o para títulos nuevos, consulta `/movie/{id}?append_to_response=watch/providers`.
   * **Actualizaciones Throttled y Progreso Separado:** El grid se refresca de forma progresiva cada ~400 ms y el progreso vive en `ScanProgressContext` (solo re-renderiza `ProgressCard`, nunca las cuadrículas).
   * **Control de Rate Limit y Cancelación:** Reintenta una vez ante HTTP 429 respetando `Retry-After` y respeta `timeout: 10s`. Un `AbortController` suscrito a `StorageService.onScanInvalidated()` aborta al instante todas las peticiones en vuelo si el usuario cambia de cuenta o borra datos.
5. **Resolución de JustWatch y Protección de Epoch:**
   * Nada más terminar TMDB, se actualiza de inmediato el feed `Ready to watch` en memoria. Si JustWatch aún no ha resuelto, se espera su resolución antes de persistir el bloque final en `AsyncStorage` (actualizando también el espejo `cacheMirror`).
   * Se valida `username` y `cacheEpoch` antes de escribir en disco o mostrar diálogos de error.

```mermaid
sequenceDiagram
    autonumber
    actor User as Usuario
    participant Context as WatchlistContext
    participant LB as LetterboxdService
    participant JW as JustWatchService
    participant TMDB as TMDBService
    participant Storage as StorageService

    User->>Context: Pulsa ScanFab (Actualizar)
    Context->>JW: Inicia getNewOnPlatforms() + getLeavingSoon() [Paralelo]
    Context->>LB: fetchWatchlist(username)
    LB-->>Context: Retorna Watchlist (títulos + años, hasta 280)
    
    loop Procesamiento por lotes (20 películas/lote)
        Context->>TMDB: searchMovie (solo si no tenía tmdbId previo)
        TMDB-->>Context: tmdbId
        Context->>TMDB: getMovieStatus (providers ES, rating, póster, géneros)
        TMDB-->>Context: MovieStatus
        Context->>Context: Actualiza interim state & progreso UI
    end

    JW-->>Context: Resultados Novedades y Salidas
    Context->>Storage: getCacheEpoch() (validar no logout)
    Context->>Storage: setCache(username, movies, truncated, news, leaving)
    Context-->>User: Escaneo completado (UI actualizada)
```

---

## 3. Flujo de Filtrado Reactivo en Memoria

Para garantizar una experiencia fluida sin latencia de red, **el filtrado por plataformas y géneros nunca requiere re-escanear**. Se realiza de forma reactiva en memoria utilizando `useMemo` en el contexto y en las pantallas.

### A. Pantalla "Ready to watch" ([app/(tabs)/index.tsx](file:///home/manuqc98/reposPersonales/letterwatch/app/(tabs)/index.tsx))
1. Recibe `allMovies` y las plataformas activas `userPlatforms`.
2. Calcula `readyMovies` verificando si `movie.flatrateProviderIds` coincide con los IDs de TMDB de las plataformas que el usuario tiene habilitadas (`matchPlatforms`).
3. Mediante [movieFilters.ts](../src/utils/movieFilters.ts) y [FeedControls.tsx](../src/components/FeedControls.tsx), el usuario puede combinar en memoria (sin persistencia de sesión):
   * **Búsqueda por título o año** (insensible a tildes y mayúsculas, en un `Searchbar` fuera del `FlatList` para evitar pérdida de foco). El texto vive en su propio estado y el grid filtra con `useDeferredValue`, sobre títulos normalizados una sola vez por lista (`buildSearchIndex`).
   * **Ordenación configurable con dirección invertible (`↑ / ↓`)**: Nota (por defecto descendente), Duración (por defecto ascendente) y Año de estreno (por defecto descendente). Los títulos sin el dato por el que se ordena quedan siempre al final.
   * **Filtros combinables desplegables (`AND` entre categorías)**:
     * **Género**: desplegable inline multi-selección (`OR`) ordenado por frecuencia, intersecado con lo disponible para evitar filtros fantasma.
     * **Duración, Época y Nota**: desplegable inline con botones `≤` / `≥` (inclusivos) y una barra nativa ([NumericFilterSlider](../src/components/NumericFilterSlider.tsx), `@react-native-community/slider`) entre el mínimo y el máximo de la lista disponible (duración, año o nota a 1 decimal). El filtro se aplica al soltar la barra, o al momento si se ajusta con lector de pantalla.
   * **Pipeline:** se ordena una vez (`sortMovies`, memo sobre `readyMovies` + orden) y después se filtra (`filterMovies`, conserva el orden): buscar o filtrar no reordena. `readyMovies` llega sin ordenar del contexto. `MoviePosterCard` va con `React.memo` y props primitivas para no redibujar las tarjetas que no cambian.
4. Al ordenar o filtrar por duración o año, [MoviePosterCard](../src/components/MoviePosterCard.tsx) muestra el dato correspondiente como subtítulo discreto en cada tarjeta. Si una caché antigua carece de `genreIds` o `runtime` necesarios para la vista actual, se muestra un aviso `NoticeCard` invitando a actualizar.

### B. Pantalla "News" ([app/(tabs)/news.tsx](file:///home/manuqc98/reposPersonales/letterwatch/app/(tabs)/news.tsx))
1. Lee `jwNews` (novedades recolectadas desde JustWatch).
2. Filtra dinámicamente con una ventana móvil: solo se muestran entradas cuya fecha esté dentro de los últimos 14 días respecto a la fecha actual (`Date.now()`), garantizando que la caché vieja descarte elementos vencidos sin necesidad de re-escanear.
3. Cruza por `tmdbId` con las películas de la watchlist del usuario.
4. Muestra la fecha de disponibilidad formateada (`desde DD/MM`) y un badge en la pestaña si hay novedades.

### C. Pantalla "WatchOut" ([app/(tabs)/watchout.tsx](file:///home/manuqc98/reposPersonales/letterwatch/app/(tabs)/watchout.tsx))
1. Lee `jwLeaving` (salidas próximas desde JustWatch).
2. Filtra con una ventana móvil entre el día de hoy y los próximos 30 días (`LEAVING_WINDOW_DAYS`).
3. Cruza por `tmdbId` y verifica si la película está en las plataformas activas del usuario.
4. Si la película solo está en una de las plataformas que el usuario posee, le añade el badge **"Solo aquí"** (`singlePlatform: true`) para alertar de que no tendrá otra vía para verla una vez expire.
5. Ordena por fecha de salida más inminente.

---

## 4. Flujo de Apertura de Ficha (Deep Linking)

Implementado en [src/components/MoviePosterCard.tsx](file:///home/manuqc98/reposPersonales/letterwatch/src/components/MoviePosterCard.tsx):
* Al pulsar sobre una tarjeta de película en cualquiera de las tres cuadrículas:
  1. Valida el `slug` con `isValidFilmSlug` (defensa en profundidad frente a inyección de rutas o caché alterada) y lo codifica con `encodeURIComponent`.
  2. Intenta abrir el esquema nativo de la app de Letterboxd: `letterboxd://film/${safeSlug}` mediante `expo-linking`.
  3. Si la app nativa no está instalada o el sistema rechaza el esquema, se captura la excepción e intenta abrir en el navegador web la URL pública `https://letterboxd.com/film/${safeSlug}/`.

---

## 5. Flujo de Ajustes y Gestión de Credenciales

Implementado en [app/settings.tsx](file:///home/manuqc98/reposPersonales/letterwatch/app/settings.tsx):
* **Modificación de Usuario de Letterboxd con Advertencia:**
  1. El usuario pulsa sobre la fila de su cuenta.
  2. Se abre un diálogo modal que incluye la advertencia de que cambiar de usuario invalidará la caché previa y el campo para introducir el nuevo usuario.
  3. Si el usuario no ha cambiado, se cierra sin tocar la caché. Si cambia, actualiza `@letterwatch_username`, ejecuta `StorageService.invalidateScans()` (corta el escaneo en curso; la caché no se borra porque el feed ya ignora la de otro usuario) y notifica con un `Snackbar`.
* **Modificación de API Key de TMDB con Validación:**
  1. El usuario pulsa sobre la clave de TMDB (mostrada enmascarada).
  2. Se abre el diálogo modal con aviso informativo, campo para pegar la nueva clave (con ver/ocultar) y enlace directo a `themoviedb.org`.
  3. Al pulsar *"Validar y Guardar"*, se comprueba la clave con `TMDBService.checkKey(...)` (compartido con el onboarding): si tiene forma de "API Read Access Token" (v4, JWT `eyJ…`) avisa de que hay que copiar la "API Key" (v3); si no, la valida en vivo contra `/authentication`. Si es válida, se persiste con `StorageService.setTmdbApiKey(...)`, que actualiza también el espejo en memoria del que leen las peticiones del escaneo. Si hay un fallo de red o timeout, avisa de comprobar la conexión sin tachar la clave de inválida.
  4. Las filas de usuario y clave están deshabilitadas (y muestran "Cargando…") hasta leer el almacenamiento: así los diálogos nunca comparan contra valores vacíos.
* **Selección de Idioma y Región ([app/settings.tsx](file:///home/manuqc98/reposPersonales/letterwatch/app/settings.tsx) y [app/onboarding.tsx](file:///home/manuqc98/reposPersonales/letterwatch/app/onboarding.tsx)):**
  * **Idioma (`@letterwatch_language`):** Disponible en `es`, `en`, `fr`, `de` y `ru` (con detección inicial del idioma del dispositivo). Cambiarlo en `LanguageContext` actualiza instantáneamente toda la interfaz, formatos de fecha/número/duración, géneros y el parámetro `language` enviado a TMDB/JustWatch.
  * **Región (`@letterwatch_region`):** Permite elegir entre 21 países europeos (`ES` por defecto). Al cambiar de región se ejecuta `StorageService.invalidateScans()`, la lista de plataformas se adapta al país elegido y la caché de la región previa deja de mostrarse hasta pulsar *Actualizar* (reutilizando los `tmdbId` y metadatos locales del mismo usuario para agilizar la consulta de `/watch/providers`).
* **Autoguardado de Plataformas:** Cada conmutación de switch guarda inmediatamente la nueva configuración en `AsyncStorage` mediante `StorageService.setPlatforms`. No existe botón "Guardar".
* **Invariante Mínimo:** Se valida que el usuario no pueda desactivar la última plataforma activa disponible en la región seleccionada (muestra un aviso en `SnackbarProvider`).
* **Borrado de Datos y Reset Completo:**
  * Al confirmar el diálogo "Borrar todo", ejecuta `StorageService.clearAll()` (limpia usuario, plataformas, región, caché y API key, manteniendo el idioma elegido por el usuario). Solo si el borrado tiene éxito se anula la clave en memoria y se navega; si falla, avisa con un `Snackbar` y se queda en Ajustes.
  * Incrementa internamente `cacheEpoch`, invalidando cualquier proceso de escaneo asíncrono que estuviese en curso.
  * Ejecuta `router.dismissAll()` y `router.replace('/onboarding')` para vaciar el historial de navegación e impedir volver atrás a vistas con datos eliminados.
