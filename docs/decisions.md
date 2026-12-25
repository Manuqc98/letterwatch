# Registro de Decisiones de Arquitectura (ADR) - LetterWatch

Este documento registra las decisiones técnicas clave tomadas durante el desarrollo de **LetterWatch**, su contexto, justificación y alternativas descartadas.

---

### ADR-001: Scraping en Cliente con Axios y Parser Ligero en lugar de Backend Intermediario
* **Estado:** Aceptado (actualizado: sustituido Cheerio por parser ligero propio)
* **Contexto:** Letterboxd no dispone de una API pública abierta para usuarios de nivel estándar ni permite autenticación OAuth directa para extraer watchlists de terceros. Se requería una forma rápida de obtener las películas de la lista sin bloquear el hilo JS de Hermes en móvil.
* **Decisión:** Implementar el scraping directamente en el cliente nativo mediante [axios](https://axios-http.com/) y un parser ligero por atributos (`data-item-slug` / `data-item-name`) en `src/services/letterboxd.ts`, evitando construir un DOM completo con Cheerio (~50x más rápido y menor tamaño de bundle).
* **Alternativas descartadas:**
  * *Crear un servidor backend (Node.js / Python / Go / Supabase)*: Añadiría costes de servidor, mantenimiento de infraestructura, gestión de tráfico y posibles bloqueos masivos por IP compartida en Letterboxd. Al hacerlo en cliente, cada usuario realiza peticiones con su propia conexión de datos/Wi-Fi.
  * *Mantener Cheerio*: Construía el DOM entero de 10 páginas HTML (~1,5 MB) en JS móvil para leer únicamente 2 atributos por película.
* **Consecuencias:** No funciona en entorno web (`expo start --web`) por restricciones CORS del navegador, pero funciona con gran velocidad en compilaciones móviles Android e iOS.

---

### ADR-002: TMDB como Fuente Primaria de Disponibilidad y Metadatos
* **Estado:** Aceptado
* **Contexto:** Se requiere conocer qué plataformas de streaming tienen incluida cada película en España (`ES`), además de obtener el póster oficial, año, géneros y nota del público.
* **Decisión:** Emplear la API pública de **The Movie Database (TMDB)** (`/movie/{id}?append_to_response=watch/providers`).
* **Justificación:** TMDB integra directamente los datos sindicados de JustWatch para streaming internacional, ofrece una API REST documentada, notas de usuarios, pósters en diversas resoluciones y soporte para agrupar llamadas con `append_to_response`.
* **Consecuencias:** Requiere una clave de API gratuita de TMDB (v3). Desde ADR-008 la introduce cada usuario en el onboarding; `EXPO_PUBLIC_TMDB_API_KEY` queda solo como atajo en builds de desarrollo.

---

### ADR-003: Uso de la API GraphQL no oficial de JustWatch para Novedades y Salidas
* **Estado:** Aceptado
* **Contexto:** La API pública de TMDB solo indica disponibilidad actual (sí/no), pero **no** expone las fechas en las que una película llega a una plataforma o la fecha exacta en la que dejará de estar disponible.
* **Decisión:** Consultar en paralelo el endpoint GraphQL de JustWatch (`https://apis.justwatch.com/graphql`) para alimentar las pantallas "News" (últimos 14 días) y "WatchOut" (próximos 30 días).
* **Justificación:** Permite ofrecer funcionalidades de alto valor añadido (alertas de "se va pronto" y novedades recientes) sin obligar al usuario a pagar suscripciones premium ni levantar servidores propios.
* **Consecuencias:** La integración debe ser ultra-defensiva: timeout corto (8s) y arquitectura tolerante a fallos para que cualquier cambio o caída en JustWatch nunca comprometa la pestaña principal `Ready to watch`.

---

### ADR-004: Caché Local en AsyncStorage con Render Progresivo
* **Estado:** Aceptado
* **Contexto:** Escanear hasta 280 películas contra Letterboxd y TMDB toma tiempo. Si el usuario tuviera que esperar un escaneo completo cada vez que abre la app, la experiencia sería inusable.
* **Decisión:**
  1. Almacenar el resultado en `@react-native-async-storage/async-storage`.
  2. Implementar **búsqueda incremental**: el `tmdbId` de una película se reutiliza y no se vuelve a buscar en TMDB en escaneos futuros.
  3. **Renderizado progresivo**: la interfaz se llena inmediatamente con las películas que ya estaban en caché y se va actualizando en lotes de 20 (`BATCH_SIZE`) a medida que se completan las consultas.
* **Alternativas descartadas:**
  * *SQLite local (`expo-sqlite`)*: Descartado temporalmente por simplicidad de implementación y suficiente rendimiento con el volumen actual de datos (< 300 elementos).

---

### ADR-005: Desacoplamiento de la Selección de Plataformas del Proceso de Escaneo
* **Estado:** Aceptado
* **Contexto:** En aplicaciones similares, cambiar las plataformas contratadas obliga a re-escanear o re-consultar la API.
* **Decisión:** En la caché local se persisten **todos** los proveedores flatrate que tiene la película en España. El filtrado contra las plataformas activadas por el usuario se evalúa dinámicamente en memoria mediante selectores `useMemo` (`matchPlatforms`).
* **Justificación:** Cuando el usuario cambia sus plataformas en Ajustes (o selecciona géneros en el feed), el catálogo se actualiza a 60 FPS de forma instantánea sin peticiones de red ni latencias.

---

### ADR-006: Expo Router con Guardia de Autenticación en Layout
* **Estado:** Aceptado
* **Contexto:** La app requiere onboarding inicial (introducir usuario y plataformas) y no debe permitir el acceso a las pantallas principales si faltan estos datos.
* **Decisión:**
  * Colocar el guard en `app/(tabs)/_layout.tsx` mediante comprobación de `configured` y `<Redirect href="/onboarding" />`.
  * Mantener `onboarding` y `settings` en el `Stack` raíz, fuera de `(tabs)`.
* **Justificación:** Permite que las pantallas de ajustes y bienvenida se apilen por encima de la barra de navegación inferior (`BottomNavigation`), aprovechando el comportamiento nativo del botón atrás de Android y gestos de iOS.

---

### ADR-007: Material Design 3 con Semilla Tonal Naranja Letterboxd
* **Estado:** Aceptado
* **Contexto:** Se buscaba una identidad visual limpia, moderna y con soporte consistente para modo claro y oscuro.
* **Decisión:**
  * Emplear `react-native-paper` con especificación Material Design 3.
  * Usar `@material/material-color-utilities` para generar automáticamente la paleta tonal light/dark completa partiendo del color corporativo naranja de Letterboxd (`#FF8000`).
* **Justificación:** Coherencia cromática con la marca de Letterboxd, adaptación automática al tema del sistema operativo y cumplimiento estricto de contrastes de accesibilidad WCAG.

---

### ADR-008: Configuración Dinámica de Usuario y API Key con Confirmación Previa
* **Estado:** Aceptado
* **Contexto:** Para distribuir la app como APK independiente a terceros sin requerir una cuenta centralizada ni compartir una API Key de desarrollo de TMDB, cada usuario debe poder introducir su propia clave de TMDB y su usuario de Letterboxd, pudiendo modificarlos en cualquier momento desde Ajustes.
* **Decisión:**
  * Solicitar y validar la clave de TMDB en tiempo real contra `/authentication` en el Onboarding y en Ajustes.
  * Almacenar la clave de forma privada y local en `@letterwatch_tmdb_api_key`. `StorageService` es su única dueña (con espejo en memoria) y `TMDBService` la lee de ahí en cada petición.
  * Exigir confirmación mediante un pop-up modal antes de permitir editar el usuario de Letterboxd (advirtiendo de que el feed se vaciará hasta actualizar) o la clave de TMDB.
* **Justificación:** Garantiza autonomía completa para cualquier usuario que instale el APK, previene modificaciones accidentales de credenciales y asegura que no se mezclen datos cacheados entre usuarios distintos.

---

### ADR-009: Internacionalización Tipada Sin Dependencias y Soporte Multi-Región Europeo
* **Estado:** Aceptado
* **Contexto:** Se requería soportar 5 idiomas (`es`, `en`, `fr`, `de`, `ru`) con garantía estricta de que no se cuelen textos de otro idioma, y permitir cambiar la región de disponibilidad de TMDB y JustWatch entre los principales países de Europa.
* **Decisión:**
  * Implementar un sistema i18n propio y fuertemente tipado (`src/i18n/types.ts`, `translations.ts`, `format.ts` y `LanguageContext.tsx`) sin dependencias nativas adicionales, cubriendo toda la UI, pluralización (incluidas las 3 formas eslavas en ruso), géneros TMDB, nombres de países y formateo de fechas/números/duraciones.
  * Parametrizar la región (`RegionCode`, 21 países europeos) en `StorageService`, `TMDBService`, `JustWatchService`, `CachedData` y `PLATFORMS` (incorporando los `provider_id` y `jwPackages` específicos por país, como `9`/`amp` para Amazon Prime Video en `GB`/`DE`/`AT`).
* **Justificación:** TypeScript garantiza paridad completa de claves en compilación, elimina riesgos de enlaces nativos en Expo SDK 54, mantiene la app ligera y permite cambiar de país manteniendo el escaneo incremental rápido (reutilizando `tmdbId` y metadatos locales).

---

### ADR-010: Hardening de Seguridad (SecureStore, Sanitización de Logs, Validación y Permisos Mínimos)
* **Estado:** Aceptado
* **Contexto:** Una auditoría de seguridad identificó varios puntos de fuga y superficie de ataque: almacenamiento en texto plano de la API Key de TMDB en `AsyncStorage`, `android:allowBackup="true"` y permisos Android excesivos (`READ/WRITE_EXTERNAL_STORAGE`, `SYSTEM_ALERT_WINDOW`, `VIBRATE`) en prebuild, posible volcado de `config.params.api_key` en `console.error` mediante objetos `AxiosError`, falta de validación en usuarios/slugs/URLs de pósters/caché, esperas `Retry-After` sin cota ni cancelación, `RangeError` en entidades HTML fuera de rango, y permisos excesivos (`contents: write`) en el job de compilación de GitHub Actions.
* **Decisión:**
  * Migrar la API Key de TMDB a `expo-secure-store` (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`) con migración automática y borrado del valor heredado en `AsyncStorage`, manteniendo solo la vista enmascarada en el estado React de Ajustes.
  * Configurar `android.allowBackup: false` y `android.blockedPermissions` en `app.json` siguiendo el principio de mínimo privilegio.
  * Centralizar el logging en `src/utils/safeLog.ts` (activo solo en `__DEV__` con redacción de credenciales) y sanear todo error saliente de `src/services/tmdb.ts` para impedir fugas de `api_key`.
  * Validar entradas externas y cachés en `src/utils/validation.ts` (usuarios, slugs de deep links, rutas/URLs de pósters TMDB, fechas ISO, IDs enteros positivos, límites de tamaño/redirecciones y `Retry-After` acotado/cancelable).
  * Separar en `.github/workflows/build-android.yml` el job de compilación (`contents: read`) del job de publicación de release (`contents: write`).
* **Justificación:** Reduce drásticamente el riesgo de extracción de credenciales en reposo o por logs, previene inyecciones de rutas/deep links y DoS por respuestas malformadas, y aplica mínimo privilegio en Android y CI sin romper compatibilidad con usuarios existentes.
