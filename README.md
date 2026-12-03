# LetterWatch (Letterboxd Upgrade) 🍿

**English** | [Español](README.es.md)

[![CI](https://github.com/Manuqc98/letterwatch/actions/workflows/ci.yml/badge.svg)](https://github.com/Manuqc98/letterwatch/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**LetterWatch** is a mobile app that solves a very common problem for **Letterboxd** users: a huge Watchlist and no idea which streaming service includes each film.

## 📸 Screenshots

| Feed (Ready to watch) | Settings (Language, region & platforms) |
| :---: | :---: |
| <img src="docs/screenshots/feed.jpg" width="260" alt="Feed: movie posters available on your streaming services with sorting and filters" /> | <img src="docs/screenshots/settings.jpg" width="260" alt="Settings: Letterboxd account, TMDB key, language, European region and streaming platforms" /> |

## 💡 The problem

Letterboxd users add hundreds of films to their Watchlist. But when the evening comes and they want to watch something, Letterboxd's filter by streaming service doesn't work reliably, and some of the results are rentals.

## 🎯 The solution at a glance (what the app does)

LetterWatch automates the process:

1. **Letterboxd connection:** the app scrapes the public Watchlist of the given user (Letterboxd has no open public API).
2. **Data cross-referencing (TMDB & JustWatch):** for each film in the Watchlist, it queries the _The Movie Database (TMDB)_ API and JustWatch to find which services offer it in the selected European region (21 countries supported, Spain `ES` by default), plus recent arrivals and upcoming departures.
3. **Smart filtering:** it stores **all** the "flatrate" services for each film (included in the subscription, not rentals), and filters the list at render time by the services the user says they have. That is why changing services in Settings takes effect instantly, without re-scanning.
4. **Local storage (cache):** results are saved on the phone (`AsyncStorage`), so the user doesn't wait for the whole list to be processed every time the app opens; when the data is older than 7 days, the app suggests refreshing it. Scanning is also incremental: films already matched on TMDB are not looked up again.
5. **Multi-language UI:** available in Spanish, English, French, German and Russian.

## 📱 User flow

- **First run (onboarding):** the user enters their Letterboxd username and switches on the services they pay for (e.g. Netflix, Movistar Plus+, HBO Max…).
- **Main screen (feed):** a grid with the posters of the films the user can watch today, the logos of the service(s) that have them, and quick genre filter chips (Comedy, Action, Romance…, combinable). Tapping a poster opens the film in the Letterboxd app (or on the web if it isn't installed).
- **Refresh:** catalogs change, so the user can tap a button to re-scan the list and update the data.
- **Settings:** if the user cancels Netflix and subscribes to Filmin, they can change it in Settings: each switch is saved automatically and the filter applies immediately.

## 📺 Supported services & regions

Supports **21 European countries** (`ES`, `GB`, `FR`, `DE`, `IT`, `PT`, `NL`, `BE`, `AT`, `CH`, `IE`, `SE`, `NO`, `DK`, `FI`, `PL`, `CZ`, `GR`, `RO`, `HU`, `RU`) and major pan-European & local platforms including Netflix, Amazon Prime Video, Disney+, HBO Max, Apple TV, Paramount+, SkyShowtime, MUBI, Movistar Plus+, Filmin, Canal+, NOW, Sky Go, WOW, BBC iPlayer, ITVX, Channel 4, Okko, Amediateka and YouTube. Adding more is trivial in `src/constants/platforms.ts`.

## 🛠️ Tech stack

- **Frontend:** React Native + Expo SDK 54 (Expo Router).
- **UI:** `react-native-paper` (Material 3) with a light/dark theme generated from a seed color (`@material/material-color-utilities`, Letterboxd orange seed in `src/constants/theme.ts`).
- **Scraping:** `axios` (HTTP requests) + custom lightweight HTML parser (`src/services/letterboxd.ts`).
- **External APIs:** TMDB API (The Movie Database) & JustWatch GraphQL.
- **Storage:** `@react-native-async-storage/async-storage`.
- **Icon:** _movie-check_ glyph from [Material Design Icons](https://pictogrammers.com/library/mdi/) (Apache 2.0).
- **CI / Releases:** GitHub Actions runs TypeScript & ESLint checks ([`ci.yml`](.github/workflows/ci.yml)) and builds downloadable Android APKs with Gradle on every `v*` tag pushed to `main` ([`build-android.yml`](.github/workflows/build-android.yml)).

## 🚀 Running it

1. Install the dependencies:
   ```bash
   npm install
   ```
2. (Optional) Get a free TMDB API key (https://www.themoviedb.org/settings/api) and create a `.env` file at the root so you don't have to paste it into the onboarding while developing:
   ```
   EXPO_PUBLIC_TMDB_API_KEY=your_api_key_here
   ```
   This fallback is only used in development builds (`__DEV__`); in an APK each user enters their own key during onboarding.
3. Start the project and open it with Expo Go (or an emulator):
   ```bash
   npx expo start
   ```

> **Note:** the app must be tested on a device or emulator. In the browser (`expo start --web`) Letterboxd scraping fails because of CORS.

To run the same checks as CI:

```bash
npx tsc --noEmit
npx expo lint
```

## 📲 Install as an app (Android, no PC)

With **EAS Build** (free) an APK is built in the cloud and installs like any other app:

1. Create a free account at https://expo.dev and log in:
   ```bash
   npx eas-cli login
   ```
2. Start the build (the first time it asks whether to create the project and generates the keystore: accept the defaults):
   ```bash
   npx eas-cli build --platform android --profile preview
   ```
   Don't register `EXPO_PUBLIC_TMDB_API_KEY` as an EAS environment variable: the key would be bundled into the APK you share. Each user enters their own during onboarding (and can change it in Settings).
3. When it finishes (~10–20 min in the free queue), open the build link on your phone, download the APK and install it (Android will ask you to allow "install unknown apps").

Every future code change means repeating step 2 and installing the new APK.

## ⚠️ Known limitations

- Scraping depends on Letterboxd's HTML: if their markup changes, the selectors in `src/services/letterboxd.ts` must be updated.
- At most 10 pages of the watchlist are analyzed (280 films). If your list is longer, the app warns you that it was truncated.
- The streaming region selector currently covers 21 European countries (regions outside Europe are not included yet).
- Each user uses their own TMDB API key, stored locally on the device. The one in `.env` (prefix `EXPO_PUBLIC_`) is bundled if it is defined at build time: use it only for development and never commit your `.env` to any repository (it is already in `.gitignore`).

## License

[MIT](LICENSE) © 2026 Manuel Queiro
