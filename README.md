# Mini Alexa v4.0 — Gemini-Powered AI Action Assistant

A voice-first AI assistant with a unified Gemini function-calling engine, a permission-gated Chrome/Edge companion, an optional Windows Tauri desktop companion, an in-app YouTube player and a PostgreSQL-backed Productivity Hub. The v4.0 upgrade makes typed chat and voice use the same action contract.

## Features

- **Gemini Neural:** real-time, bidirectional voice conversations using Gemini Live API.
- **Browser Core:** speech recognition and browser text-to-speech with selectable installed voices and adjustable speed.
- **Text input:** send typed messages through the secure Gemini chat function even when the real-time microphone session is disconnected. Gemini can request registered actions and the browser reports their actual execution result.
- **Camera vision:** optional camera preview; frames are sampled and sent to Gemini Live while the Live session is connected.
- **Custom avatar:** upload a portrait and an optional pre-recorded talking video. The video is played while Gemini is speaking; this is playback-based lip-sync, not generated mouth animation. Gemini 3.8 Live has a separate Live Avatar synthesis capability, but customized reference-image avatars are access-restricted and require a separate supported configuration.
- **Voice controls:** choose from 30 Gemini prebuilt voices or installed browser voices, select speech language, change speech speed, and enable/disable the avatar.
- **Unified AI Action Engine:** typed Gemini Chat, Browser Core and Gemini Live share a validated action contract for safe website links, YouTube search/playback, media controls, reminders, tasks, notes, approved memories, Google Calendar/Gmail actions and browser/desktop actions. Chat function calls are validated on the server and revalidated in the browser before execution.
- **Browser Companion:** an optional Chrome/Edge Manifest V3 extension can list/switch tabs, read visible page text, scroll, find text, and perform confirmed click or non-password field-fill actions on the one site you authorize.
- **Windows Desktop Companion:** an optional Tauri 2 app pairs with the extension using a random local token, then exposes an allowlist of desktop apps (Notepad, Calculator, Chrome, Edge, VS Code) and workspace-only file/folder opening. Launch/open actions require browser confirmation.
- **Productivity Hub:** an optional PostgreSQL-backed workspace provides tasks, notes, reminders, user-approved memory, saved workflow plans, Google Calendar event management and Gmail draft/send. Gemini can list/create tasks, save notes and explicitly approved memories, recall those saved memories, read/create calendar events, and create/send Gmail drafts. Calendar changes, memory saves and Gmail sends require browser confirmation. A private bearer token is required; Google tokens are encrypted server-side.
- **YouTube player:** searches embeddable videos through the server-side YouTube Data API, loads selected videos in an in-app privacy-enhanced player, and supports play, pause, resume, stop, next, mute, unmute, and volume commands. If the optional YouTube key is absent, Mini Alexa gives you a direct YouTube search link.
- **Action reporting:** Mini Alexa reports whether an action was completed, prepared as a link, or blocked by missing configuration. It does not claim a desktop app was opened or a song was playing when that has not been verified.
- **Website shortcuts:** direct commands for YouTube, YouTube Music, Google, Gmail, GitHub, ChatGPT, Spotify, Wikipedia, LinkedIn, and Instagram.
- **Assistant tools:** browser and desktop actions are allowlisted, validated and revalidated by the client. Page click/fill, calendar event creation, memory saving, Gmail send, and local desktop launches/opening use explicit confirmation. Tool results use success/error states and the assistant does not infer that unsupported work was completed.
- **Persistence:** Firebase Firestore stores per-account profiles, assistant settings and recent conversation history; Firebase Storage stores private avatar files. Workspace tasks, notes, reminders, memories and workflow definitions remain in PostgreSQL.
- **Responsive dark UI:** designed around the reference screenshots.

## Requirements

- Node.js 22.12 or newer.
- A Gemini API key from Google AI Studio. An optional YouTube Data API v3 key enables in-app video search and playback.
- A Render or Netlify account for deployed Gemini routes. **Render is required** for PostgreSQL productivity storage, Google OAuth and the background push worker in this version. Microphone and camera require localhost or HTTPS.

## Run locally

```bash
npm install
cp .env.example .env
# Add your NEW Gemini key to .env as GEMINI_API_KEY=...
npm run dev
```

`npm run dev` launches Netlify Dev, which serves Vite and the Netlify functions together. Do not put the Gemini key in a `VITE_` variable. Do not commit `.env`.

If Netlify Dev is unavailable, run the frontend only with `npm run dev:vite`; AI requests will not work until the `/api/live-token` and `/api/chat` routes are available.

To test the production Node server locally, run:

```bash
npm run build
npm start
```

The production server uses `PORT` (default `10000`) and binds to `0.0.0.0`, just as it does on Render.

The Netlify functions support Gemini Live token minting, Gemini typed chat and YouTube search. The PostgreSQL private API, Google OAuth callback and reminder push worker are implemented in the Render Node server only; deploy to Render to use those features.

## Deploy to Render

This repository includes a Render Blueprint at `render.yaml` and a production Node server at `server.mjs`. Render runs the React build and starts the same-origin server that serves the frontend and both Gemini API routes.

### Recommended: deploy with the Blueprint

1. Open the [Render Dashboard](https://dashboard.render.com/) and choose **New → Blueprint**.
2. Connect the GitHub repository `alok-yd/Mini-Alexa-v2` and select the `main` branch.
3. Render reads `render.yaml` and configures a Node web service. During initial setup, enter your new `GEMINI_API_KEY` when prompted.
4. Create the Blueprint and wait for the first deploy to finish.
5. Open the generated HTTPS `onrender.com` URL and allow microphone/camera permissions.

### Or configure a Web Service manually

| Setting | Value |
|---|---|
| Repository | `alok-yd/Mini-Alexa-v2` |
| Branch | `main` |
| Runtime | Node |
| Build command | `npm install && npm run build` |
| Start command | `npm start` |
| Health check path | `/health` |

Add these server-side environment variables in **Render → your service → Environment**:

| Key | Value |
|---|---|
| `GEMINI_API_KEY` | Your newly generated Gemini API key |
| `GEMINI_LIVE_MODEL` | `gemini-3.8-live` |
| `GEMINI_CHAT_MODEL` | `gemini-3.8-flash` |
| `GEMINI_LIVE_FALLBACK_MODELS` | `gemini-3.1-flash-live-preview` |
| `GEMINI_CHAT_FALLBACK_MODELS` | `gemini-3.6-flash,gemini-3.5-flash` |

For private Productivity Hub storage, create a PostgreSQL database and add `DATABASE_URL`, plus a random `MINI_ALEXA_ACCESS_TOKEN` of at least 32 characters. Set `PG_SSL=true` when required by your database provider. Enter that token in the Workspace panel. Numbered SQL migrations are applied automatically on the first authorized private API request. The private API is currently a single-owner bearer-token gate, not a multi-user account system.

For scheduled browser push reminders, generate VAPID keys with `npx web-push generate-vapid-keys`, then set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` in Render. In the Workspace panel → Reminders, select **Enable push notifications** and grant browser permission. The server polls due reminders every 15 seconds while the Render process is running. A sleeping/suspended host cannot deliver in the background, so choose an always-on service plan for time-critical notifications. Expired push subscriptions are cleaned up automatically.

For Google Calendar and Gmail, create a Google Cloud **OAuth 2.0 Web application** client, enable the Google Calendar API and Gmail API, and register this exact redirect URI: `https://YOUR-RENDER-DOMAIN/api/google/callback`. Configure `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI` in Render. Also configure `OAUTH_TOKEN_ENCRYPTION_KEY` as a base64-encoded 32-byte key. Generate one with `openssl rand -base64 32`. The app requests OpenID/email profile, Calendar events, Gmail compose and Gmail send scopes. Users still have to consent on Google's OAuth screen. OAuth refresh tokens are encrypted with AES-256-GCM and stored in PostgreSQL. Verify your OAuth consent screen, test users and API enablement before connecting.

For in-app YouTube search and playback, also add **`YOUTUBE_API_KEY`** in Render → your service → Environment. Create the key in Google Cloud, enable **YouTube Data API v3**, and keep the key server-side. This variable is optional; without it, YouTube commands return a direct YouTube search link instead of playable in-app results.

Never add the Gemini key as a `VITE_` variable. The browser receives only a single-use, short-lived Gemini Live token from `/api/live-token`; the permanent key stays in the server environment. `YOUTUBE_API_KEY` is also used only on the server and is never sent to the browser. After changing environment variables, redeploy/restart the service if Render does not do so automatically.

### Automatic model selection and fallback

Mini Alexa tries the preferred Live model `gemini-3.8-live` first, then `gemini-3.1-flash-live-preview` if Google reports that the preferred model is missing, unsupported, or unavailable for your project. For text chat it tries `gemini-3.8-flash`, followed by `gemini-3.6-flash` and `gemini-3.5-flash`. These fallback lists can be overridden with the environment variables above (comma-separated model IDs).

Fallback is intentionally limited to model-availability errors. Invalid API keys, disabled APIs, permission problems unrelated to a model, and quota/rate-limit errors are reported instead of triggering pointless retries. Successful API responses include the model actually selected and a `fallbackUsed` flag.

The Live token endpoint and browser connection explicitly use the SDK's `v1alpha` Live/ephemeral-token path. This is required because `@google/genai` 3.x defaults to the stable `v1` API, while its Live/ephemeral-token SDK flow uses the alpha API version. See [Google's SDK API-version notes](https://github.com/googleapis/js-genai/blob/main/CHANGELOG.md) and [Live SDK implementation](https://github.com/googleapis/js-genai/blob/main/src/live.ts).

The server exposes `GET /health` for Render health checks and serves the frontend plus `POST /api/live-token`, `POST /api/chat`, `GET /api/youtube/search?q=...`, and token-gated `/api/private/*` productivity endpoints. It reads Render's `PORT` environment variable and listens on `0.0.0.0`. See the [Render Web Services documentation](https://render.com/docs/web-services) and [Blueprint specification](https://render.com/docs/blueprint-spec).

## Deploy to Netlify

1. Push this repository to GitHub and import it into Netlify.
2. Netlify build settings are defined in `netlify.toml` (`npm run build`, publish `dist`, functions in `netlify/functions`).
3. In Netlify **Site configuration → Environment variables**, add:
   - `GEMINI_API_KEY` — your newly generated key (server-side only)
   - `GEMINI_LIVE_MODEL` — optional; defaults to `gemini-3.8-live`
   - `GEMINI_CHAT_MODEL` — optional; defaults to `gemini-3.8-flash`
   - `YOUTUBE_API_KEY` — optional; enable YouTube Data API v3 in Google Cloud and add the key server-side to enable in-app search/playback
4. Trigger a new deploy after adding or changing environment variables.
5. Open the HTTPS site and allow microphone/camera permissions when prompted.

## Firebase account, database and file storage

Mini Alexa now uses the supplied Firebase project `ai-assistant-d799e` for account sign-in and per-user cloud data.

- **Firebase Authentication:** email/password registration and sign-in, Google sign-in, password reset and account sign-out.
- **Cloud Firestore:** user profile, assistant settings and the latest conversation messages are stored under `users/{uid}`. Every user document path is scoped to the authenticated Firebase UID.
- **Cloud Storage:** avatar portraits and lip-sync videos are uploaded under `users/{uid}/avatars/`. The app downloads these files using the authenticated Firebase SDK; it does not make a public bucket or store avatar blobs in Firestore.
- **Migration:** on first sign-in, existing local avatar files are uploaded to that user's Firebase Storage folder and the assistant settings are copied to Firestore.
- **Security:** `firestore.rules` and `storage.rules` restrict profile, message, settings and avatar access to the signed-in owner. Deploy these rules before enabling production sign-in.

### Enable Firebase services

1. Open the [Firebase Console](https://console.firebase.google.com/project/ai-assistant-d799e/overview) and select project `ai-assistant-d799e`.
2. In **Authentication → Sign-in method**, enable **Email/Password** and **Google**.
3. In **Firestore Database**, create the database in the production mode / locked configuration. The app's rules are in `firestore.rules`.
4. In **Storage**, initialize the default bucket shown in the Firebase project settings. The app's rules are in `storage.rules`.
5. Add your deployed site domains under **Authentication → Settings → Authorized domains**. Include localhost for local development.
6. Install dependencies and deploy the rules from the repository root:
   ```bash
   npm install
   npx firebase-tools deploy --only firestore:rules,storage
   ```
   The repository's `.firebaserc` selects `ai-assistant-d799e`. Sign in to the Firebase CLI first with `npx firebase-tools login`.

The Firebase web configuration in `src/firebase/firebase.ts` contains public client identifiers and may be overridden with the `VITE_FIREBASE_*` variables in `.env`. A Firebase web API key is not an authorization boundary: Firestore and Storage security rules enforce access. Do not put service-account credentials or Admin SDK private keys in the browser or GitHub.

**Existing backend note:** PostgreSQL remains the persistence layer for the current Workspace tasks/notes/reminders/workflows and Google OAuth tokens; those server-side features have not been migrated to Firestore. Firebase currently owns account identity, profile/settings, conversation history and avatar media.

## Security notes

- The previous production bundle supplied for the rebuild contained a hard-coded Gemini API key. Treat it as compromised: revoke it in Google AI Studio / Google Cloud and create a replacement before deploying this version. The build uses the current `@google/genai` SDK 3.x line and Gemini 3.8 Live by default; confirm model access, region and quota in your Google project.
- The new frontend never receives the permanent API key. `/api/live-token` uses it server-side to mint a single-use, short-lived Live API token. The microphone permission prompt is completed before the token is minted so the short new-session window is not consumed while waiting for permission.
- Do not commit `.env`, API keys, tokens, user uploads, or `.netlify` state.
- The Gemini endpoints are public demo endpoints. The YouTube search route has a small per-process IP rate limit, but this is not a substitute for durable abuse protection. Before sharing the service broadly, add user authentication and server-side per-user/IP quotas or a distributed rate-limiting layer. A public API endpoint with a server-side key can still incur usage costs.

## Browser behavior and limitations

- Gemini Neural uses a short-lived token to establish a direct browser-to-Gemini Live WebSocket. Live model availability, account tier, regional access, quotas, and billing are controlled by Google.
- Browser Core relies on the Web Speech APIs. Speech recognition is best supported in Chromium-based browsers; other browsers may require Gemini Neural or typed input. Browser Core uses a deterministic action router for common commands and sends unrecognized prompts to Gemini chat.
- Camera input is sent only when the camera is enabled and Gemini Neural is connected. Turn the camera off to stop capture.
- Custom portraits and videos are stored locally in IndexedDB and are not uploaded to our backend. Clearing browser site data removes them.
- Without private storage, local reminders are stored on the device and fire while the app page is open. With private storage connected, assistant-created reminders are stored in PostgreSQL. Background browser push requires VAPID keys, a browser subscription, notification permission and an always-on Render process.
- Workflow definitions can be saved, validated, previewed and run sequentially with dependencies, read-only retry policies, per-step results, user cancellation between steps and persistent execution history. Scheduled workflow triggers, parallel execution and autonomous AI-generated saved workflows are not included yet.
- Autonomous workflow execution, Windows volume/dark-mode control, screenshot capture and arbitrary file/process access are not included. The Tauri companion is a starter Windows build that must be compiled and paired locally. Google Calendar/Gmail require your OAuth credentials and consent; push notifications require VAPID keys and an always-on Render process for dependable timing.
- Uploaded video is an optional prerecorded animation. This version does not synthesize new lip movements from generated audio.

## Commands

```bash
npm run dev        # Netlify Dev + Vite + local functions
npm run dev:vite   # Frontend only
npm run typecheck  # TypeScript checks
npm test            # Node unit tests
npm run build      # Type-check and production build
npm start          # Production Node server (run after npm run build)
npm run preview    # Preview the production build
```

## Main structure

```text
src/
  App.tsx                 Main interface, settings, camera, reminders
  services/geminiLive.ts  Gemini Live audio/video and assistant tools
  services/browserCore.ts Browser SpeechRecognition + SpeechSynthesis
  services/commandRouter.ts Natural-language action routing
  components/YouTubePanel.tsx YouTube search results and embedded player
  components/ProductivityPanel.tsx Tasks, notes, reminders, approved memory and workflows
  services/actionExecutor.ts Shared safe browser action executor
  services/privateApi.ts Token-gated productivity API client
  lib/storage.ts          Local settings, IndexedDB avatar media, reminders
  lib/reminders.ts        Local reminder scheduler
  styles.css              Responsive assistant and settings UI
netlify/functions/
  live-token.mts          Netlify Gemini Live token endpoint
  chat.mts                Netlify Gemini text-chat endpoint
  youtube-search.mts      Netlify YouTube Data API search endpoint
server.mjs                Render/Node production server and API routes
server/privateApi.mjs     Token-gated PostgreSQL productivity APIs
server/database.mjs       PostgreSQL connection and migrations
server/migrations/        PostgreSQL schema migrations
server/googleWorkspace.mjs Google OAuth, Calendar and Gmail services
shared/actionRegistry.mjs Shared model/server/browser action contract
extension/chrome/         Optional Chrome/Edge browser companion
desktop/windows-tauri/     Optional Tauri Windows desktop companion
render.yaml               Render Blueprint configuration
public/
  audio-processor.js      AudioWorklet microphone processor
```

## First deploy checklist

- [ ] Revoke the key present in the old compiled bundle.
- [ ] Create a new Gemini API key.
- [ ] Add the key to the selected backend's server-side environment variables (Render or Netlify).
- [ ] Confirm the selected Live and chat models are enabled for the Google project.
- [ ] Test microphone permission and an end-to-end voice turn.
- [ ] Test camera permission and camera-off cleanup.
- [ ] Test portrait/video uploads, clear, and restore-default actions.
- [ ] Test Browser Core in Chrome or Edge.
- [ ] Test a YouTube search, URL link, and reminder.
- [ ] Configure PostgreSQL, `MINI_ALEXA_ACCESS_TOKEN` and test task/note persistence.
- [ ] Configure Google OAuth and verify Calendar/Gmail operations with a test account.
- [ ] Configure VAPID keys and test browser push notifications.
- [ ] Build and pair the Windows Tauri companion; test app launch and workspace opening.
- [ ] Review Google API usage and configure quotas/limits.

## Saved workflow step format

Create workflows in Workspace → Workflows as a JSON array. Each action is validated against the shared action registry when the workflow is saved and previewed.

```json
[
  {
    "id": "step-1",
    "action": "list_tasks",
    "args": {}
  },
  {
    "id": "step-2",
    "action": "create_task",
    "args": {
      "title": "Revise operating systems",
      "priority": "high"
    },
    "depends_on": ["step-1"]
  }
]
```

Supported steps include the registered task/note/memory tools, reminders, YouTube/media, authorized browser operations, Calendar/Gmail, and paired desktop actions. Use `retries` (0–2) only for read-only actions; use `continue_on_error: true` to allow independent later steps to proceed after a failure. Dependencies must refer to earlier steps. The browser tab must remain open while the client-side workflow runs. Each workflow requires a top-level user confirmation and sensitive actions may show their own confirmation as well.
