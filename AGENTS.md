This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Approved project scope

- Android only: deliver a locally built standalone APK. Do not build iOS, use Expo Go, or send builds to EAS.
- Use `npm run apk` on this Windows PC. Output: `artifacts/pdf-reader.apk`. Local testing builds use the template debug signing key.
- Preserve continuous manhwa reading, adjustable width, per-document/per-page side margins and restoration within a long page.
- Reader source is in `viewer/`; regenerate HTML with `npm run build:viewer`. Do not edit generated HTML.
- Latest user validation preference: run TypeScript, lint and local APK compilation only. Do not run unit or emulator scenario tests unless the user requests them. Report device coverage honestly.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building locally

Use `npm run apk`. Keep native configuration in `app.json` or config plugins, since `android/` is generated and ignored by Git. The user explicitly requested local Android APK builds only; EAS and iOS are outside scope.
Docs: https://docs.expo.dev/guides/local-app-development/

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md
