# LetterWatch (Letterboxd Upgrade) 🍿

[English](README.md) | **Español**

[![CI](https://github.com/Manuqc98/letterwatch/actions/workflows/ci.yml/badge.svg)](https://github.com/Manuqc98/letterwatch/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**LetterWatch** es una aplicación móvil que resuelve un problema muy común para los usuarios de **Letterboxd**: tener una Watchlist enorme y no saber en qué plataforma de streaming vienen incluidas cada película.

## 📸 Capturas

| Feed (Disponibles) | Ajustes (Idioma, región y plataformas) |
| :---: | :---: |
| <img src="docs/screenshots/feed.jpg" width="260" alt="Feed: pósters de películas disponibles en tus plataformas con ordenación y filtros" /> | <img src="docs/screenshots/settings.jpg" width="260" alt="Ajustes: cuenta de Letterboxd, clave API de TMDB, idioma, región europea y plataformas" /> |

## 💡 El Problema

Los usuarios de Letterboxd añaden cientos de películas a su "Watchlist" (Lista de seguimiento). Sin embargo, cuando llega la noche y quieren ver algo, el filtrado que te ofrece letterboxd por plataforma no funciona correctamente y en ocasiones son de alquiler.

## 🎯 La Solución a Alto Nivel (Qué hace la App)

LetterWatch automatiza este proceso:

1. **Conexión con Letterboxd:** La app hace "scraping" de la Watchlist pública del usuario introducido (Letterboxd no tiene API pública abierta).
2. **Cruce de Datos (TMDB y JustWatch):** Por cada película de la lista, se consulta la API de _The Movie Database (TMDB)_ y JustWatch para saber en qué plataformas está disponible en la región europea seleccionada (21 países soportados, España `ES` por defecto), además de novedades recientes y salidas próximas.
3. **Filtrado Inteligente:** Se guardan **todas** las plataformas "Flatrate" (incluidas gratis con la suscripción, sin alquilar) de cada película, y la app filtra al pintar la lista según las plataformas que el usuario ha marcado que posee. Por eso cambiar de plataformas en Ajustes surte efecto al instante, sin re-escanear.
4. **Almacenamiento Local (Caché):** Los resultados se guardan en la memoria del teléfono (`AsyncStorage`). El usuario no espera a que se procese toda la lista cada vez que abre la app; cuando los datos tienen más de 7 días, la app sugiere actualizar. Además, el escaneo es incremental: las películas ya identificadas en TMDB no se vuelven a buscar.
5. **Interfaz multi-idioma:** Disponible en español, inglés, francés, alemán y ruso.

## 📱 Flujo del Usuario

- **Primera vez (Onboarding):** El usuario introduce su nombre de usuario de Letterboxd y activa los "switches" de las plataformas que paga (Ej: Netflix, Movistar Plus+, HBO Max...).
- **Pantalla Principal (Feed):** El usuario ve una cuadrícula con los pósters de las películas que sí puede ver hoy mismo, con los logos de la(s) plataforma(s) donde están, y unos chips de filtro rápido por género (Comedia, Acción, Romance...; combinables). Tocar un póster abre la ficha de la película en la app de Letterboxd (o en la web si no está instalada).
- **Actualización:** Como el catálogo cambia, el usuario puede pulsar un botón para volver a escanear su lista y actualizar los datos.
- **Ajustes:** Si el usuario se da de baja de Netflix y se suscribe a Filmin, puede cambiarlo en los ajustes: cada switch se guarda automáticamente y el filtro se aplica al momento.

## 📺 Plataformas y regiones soportadas

Soporta **21 países europeos** (`ES`, `GB`, `FR`, `DE`, `IT`, `PT`, `NL`, `BE`, `AT`, `CH`, `IE`, `SE`, `NO`, `DK`, `FI`, `PL`, `CZ`, `GR`, `RO`, `HU`, `RU`) y las principales plataformas paneuropeas y locales: Netflix, Amazon Prime Video, Disney+, HBO Max, Apple TV, Paramount+, SkyShowtime, MUBI, Movistar Plus+, Filmin, Canal+, NOW, Sky Go, WOW, BBC iPlayer, ITVX, Channel 4, Okko, Amediateka y YouTube. Añadir más es trivial en `src/constants/platforms.ts`.

## 🛠️ Stack Tecnológico

- **Frontend:** React Native + Expo SDK 54 (Expo Router).
- **UI:** `react-native-paper` (Material 3) con tema light/dark generado desde un color semilla (`@material/material-color-utilities`, semilla naranja Letterboxd en `src/constants/theme.ts`).
- **Scraping:** `axios` (peticiones HTTP) + parser HTML ligero propio (`src/services/letterboxd.ts`).
- **APIs Externas:** TMDB API (The Movie Database) y JustWatch GraphQL.
- **Almacenamiento:** `@react-native-async-storage/async-storage`.
- **Icono:** glifo _movie-check_ de [Material Design Icons](https://pictogrammers.com/library/mdi/) (Apache 2.0).
- **CI / Releases:** GitHub Actions comprueba tipos de TypeScript y ESLint ([`ci.yml`](.github/workflows/ci.yml)) y compila APKs descargables con Gradle automáticamente con cada tag `v*` sobre `main` ([`build-android.yml`](.github/workflows/build-android.yml)).

## 🚀 Cómo ejecutar

1. Instala las dependencias:
   ```bash
   npm install
   ```
2. (Opcional) Consigue una API key gratuita de TMDB (https://www.themoviedb.org/settings/api) y crea un fichero `.env` en la raíz para no tener que pegarla en el onboarding mientras desarrollas:
   ```
   EXPO_PUBLIC_TMDB_API_KEY=tu_api_key_aqui
   ```
   Este fallback solo se usa en builds de desarrollo (`__DEV__`); en un APK cada usuario introduce su propia clave en el onboarding.
3. Arranca el proyecto y ábrelo con Expo Go (o un emulador):
   ```bash
   npx expo start
   ```

> **Nota:** la app debe probarse en dispositivo o emulador. En el navegador (`expo start --web`) el scraping de Letterboxd falla por CORS.

Para lanzar las mismas comprobaciones que la CI:

```bash
npx tsc --noEmit
npx expo lint
```

## 📲 Instalar como app (Android, sin PC)

Con **EAS Build** (gratis) se compila en la nube un APK que se instala como una app normal:

1. Crea una cuenta gratis en https://expo.dev e inicia sesión:
   ```bash
   npx eas-cli login
   ```
2. Lanza el build (la primera vez pregunta si crear el proyecto y genera el keystore: acepta los valores por defecto):
   ```bash
   npx eas-cli build --platform android --profile preview
   ```
   No registres `EXPO_PUBLIC_TMDB_API_KEY` como variable de entorno de EAS: la clave quedaría empaquetada en el APK que repartes. Cada usuario introduce la suya en el onboarding (y puede cambiarla en Ajustes).
3. Cuando termine (~10-20 min en la cola gratuita), abre el enlace del build desde el móvil, descarga el APK e instálalo (Android pedirá permitir "instalar apps desconocidas").

Cada cambio futuro en el código requiere repetir el paso 2 e instalar el APK nuevo.

## ⚠️ Limitaciones conocidas

- El scraping depende del HTML de Letterboxd: si cambian su markup, hay que actualizar los selectores en `src/services/letterboxd.ts`.
- Se analizan como máximo 10 páginas de la watchlist (280 películas). Si tu lista es mayor, la app te avisa de que está truncada.
- El selector de región cubre actualmente 21 países europeos (regiones fuera de Europa aún no están incluidas).
- Cada usuario usa su propia API key de TMDB, guardada en local en el dispositivo. La del `.env` (prefijo `EXPO_PUBLIC_`) se empaqueta en el bundle si está definida al compilar: úsala solo en desarrollo y no subas tu `.env` a ningún repositorio (ya está en `.gitignore`).

## Licencia

[MIT](LICENSE) © 2026 Manuel Queiro
