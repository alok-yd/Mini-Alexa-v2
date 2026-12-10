# Mini Alexa v2 — Gemini Powered Voice Assistant

A full source rebuild of the browser-based Mini Alexa application. It preserves the voice-first, avatar-led interface and adds a secure server-side Gemini integration.

## Features

- **Gemini Neural:** real-time, bidirectional voice conversations using Gemini Live API.
- **Browser Core:** speech recognition and browser text-to-speech with selectable installed voices and adjustable speed.
- **Text input:** send typed messages through the secure Gemini chat function.
- **Camera vision:** optional camera preview; frames are sampled and sent to Gemini Live while the Live session is connected.
- **Custom avatar:** upload a portrait and an optional pre-recorded talking video. The video is played while Gemini is speaking; this is playback-based lip-sync, not generated mouth animation. Gemini 3.8 Live has a separate Live Avatar synthesis capability, but customized reference-image avatars are access-restricted and require a separate supported configuration.
- **Voice controls:** choose from 30 Gemini prebuilt voices or installed browser voices, select speech language, change speech speed, and enable/disable the avatar.
- **Assistant tools:** YouTube search links, safe HTTP/HTTPS links, and local reminders. Tool results are returned with explicit success/error states and URL navigation is user-confirmed.
- **Persistence:** settings use LocalStorage; uploaded image/video files and reminder records use browser storage.
- **Responsive dark UI:** designed around the reference screenshots.

## Requirements

- Node.js 22.12 or newer.
- A Gemini API key from Google AI Studio.
- A Netlify account for deployed server functions. Microphone and camera require localhost or HTTPS.

## Run locally

```bash
npm install
cp .env.example .env
# Add your NEW Gemini key to .env as GEMINI_API_KEY=...
npm run dev
```

`npm run dev` launches Netlify Dev, which serves Vite and the serverless functions together. Do not put the Gemini key in a `VITE_` variable. Do not commit `.env`.

If Netlify Dev is unavailable, run the frontend only with `npm run dev:vite`; AI requests will not work until the `/api/live-token` and `/api/chat` functions are available.

## Deploy to Netlify

1. Push this repository to GitHub and import it into Netlify.
2. Netlify build settings are defined in `netlify.toml` (`npm run build`, publish `dist`, functions in `netlify/functions`).
3. In Netlify **Site configuration → Environment variables**, add:
   - `GEMINI_API_KEY` — your newly generated key (server-side only)
   - `GEMINI_LIVE_MODEL` — optional; defaults to `gemini-3.8-live`
   - `GEMINI_CHAT_MODEL` — optional; defaults to `gemini-3.8-flash`
4. Trigger a new deploy after adding or changing environment variables.
5. Open the HTTPS site and allow microphone/camera permissions when prompted.

## Security notes

- The previous production bundle supplied for the rebuild contained a hard-coded Gemini API key. Treat it as compromised: revoke it in Google AI Studio / Google Cloud and create a replacement before deploying this version. The build uses the current `@google/genai` SDK 3.x line and Gemini 3.8 Live by default; confirm model access, region and quota in your Google project.
- The new frontend never receives the permanent API key. `/api/live-token` uses it server-side to mint a single-use, short-lived Live API token. The microphone permission prompt is completed before the token is minted so the short new-session window is not consumed while waiting for permission.
- Do not commit `.env`, API keys, tokens, user uploads, or `.netlify` state.
- The functions are public demo endpoints. For a public multi-user deployment, add user authentication and server-side per-user/IP quotas or a rate-limiting layer before opening the service broadly. A public API endpoint with a server-side key can still incur usage costs.

## Browser behavior and limitations

- Gemini Neural uses a short-lived token to establish a direct browser-to-Gemini Live WebSocket. Live model availability, account tier, regional access, quotas, and billing are controlled by Google.
- Browser Core relies on the Web Speech APIs. Speech recognition is best supported in Chromium-based browsers; other browsers may require Gemini Neural or typed input.
- Camera input is sent only when the camera is enabled and Gemini Neural is connected. Turn the camera off to stop capture.
- Custom portraits and videos are stored locally in IndexedDB and are not uploaded to our backend. Clearing browser site data removes them.
- Local reminders are stored on the device and fire while the app page is open. If the browser or device is fully closed, the browser may suspend timers; reliable closed-app push reminders require a separate push service and subscription backend.
- Uploaded video is an optional prerecorded animation. This version does not synthesize new lip movements from generated audio.

## Commands

```bash
npm run dev        # Netlify Dev + Vite + local functions
npm run dev:vite   # Frontend only
npm run typecheck  # TypeScript checks
npm run build      # Type-check and production build
npm run preview    # Preview the production build
```

## Main structure

```text
src/
  App.tsx                 Main interface, settings, camera, reminders
  services/geminiLive.ts  Gemini Live audio/video and assistant tools
  services/browserCore.ts Browser SpeechRecognition + SpeechSynthesis
  lib/storage.ts          Local settings, IndexedDB avatar media, reminders
  lib/reminders.ts        Local reminder scheduler
  styles.css              Responsive assistant and settings UI
netlify/functions/
  live-token.mts          Secure short-lived Gemini Live token endpoint
  chat.mts                Secure text-chat endpoint
public/
  audio-processor.js      AudioWorklet microphone processor
```

## First deploy checklist

- [ ] Revoke the key present in the old compiled bundle.
- [ ] Create a new Gemini API key.
- [ ] Add the new key to Netlify Functions environment variables.
- [ ] Confirm the selected Live and chat models are enabled for the Google project.
- [ ] Test microphone permission and an end-to-end voice turn.
- [ ] Test camera permission and camera-off cleanup.
- [ ] Test portrait/video uploads, clear, and restore-default actions.
- [ ] Test Browser Core in Chrome or Edge.
- [ ] Test a YouTube search, URL link, and reminder.
- [ ] Review Google API usage and configure quotas/limits.
