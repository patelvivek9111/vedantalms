# MySl8te iPhone app

One app for students, teachers and parents. It shows the website's own screens (`frontend/src`) inside a native iPhone
shell made with [Capacitor](https://capacitorjs.com), so a change to a screen reaches both.

## How it stays out of the website's way

- Everything that is only for the app is in this folder. The website's build never reads it.
- The app replaces a few website files with its own version while it is being built. `vite.config.mjs` lists them, and
  the replacements are in `src/overrides`. Three of those website files exist only to be replaced and show nothing on the
  website: `ReportContent.tsx`, `AppSettings.tsx` and `ssoRedirect.ts`.
- Downloads, printing, new tabs and private pictures work differently in an app. `src/browserStandIns.ts` answers those
  browser calls with the iPhone's own features, so the screens don't change.
- The server part is in `routes/app.routes.js` and `services/app`.

| Where | What it does |
| --- | --- |
| `src/session.ts` | Remembers the sign-in (iPhone Keychain) and the school |
| `src/shell.ts` | Theme, staying signed in, offline and update messages |
| `src/push.ts` | Notifications |
| `ios/App/App/NativePlugin.swift` | The iPhone side of `src/native.ts` |
| `ci/tour.ts` | The test: uses the whole app as a student, a teacher and a parent |
| `ci/tourServer.mjs` | Runs that test on a simulator, or in a phone-size browser, and takes pictures |

## Work on it

You need Node 24 and `npm ci` in both `frontend` and `mobile`. No Mac is needed for the screens:

```bash
cd mobile
VITE_API_URL=http://localhost:5000 npm run dev   # http://localhost:3100, with a local server
npm run typecheck
```

Don't point it at the live server while testing. `npm run sync` builds and copies the screens into the Xcode project,
which a Mac with Xcode 26 or newer can open. A pull request that touches this folder builds the app on GitHub's Mac and attaches
pictures to the run ("iPhone app" workflow).

## Put it on real iPhones (TestFlight)

Add these under the repository's Settings, Secrets and variables, Actions. Never put them in a file here: this
repository is public.

| Secret | Where it comes from |
| --- | --- |
| `APPLE_TEAM_ID` | developer.apple.com, Account, Membership details |
| `APP_STORE_KEY` | App Store Connect, Users and Access, Integrations: the whole text of the `.p8` file |
| `APP_STORE_KEY_ID` | Next to that key |
| `APP_STORE_ISSUER_ID` | Above the list of keys |

Then add the `testflight` label to the pull request, or start the "iPhone app" workflow by hand once it is on `main`.

## Server settings

All optional. Without them the server behaves as before.

| Variable | What it does |
| --- | --- |
| `APNS_KEY`, `APNS_KEY_ID`, `APNS_TEAM_ID` | Turn on phone notifications (an Apple push key) |
| `APP_IOS_MIN_VERSION`, `APP_IOS_STORE_URL` | Ask older copies of the app to update |
