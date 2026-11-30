# ExamBuddy Hybrid

**Live demo: https://exambuddy-hybrid.web.app**. Open it in desktop Chrome to get on-device Gemini Nano.

**A JEE study companion that runs AI on your laptop when it can and in the cloud when it must.** Built with **Firebase AI Logic hybrid inference** (Gemini Nano in Chrome + Gemini in the cloud) for #BuildHybridAI.

## The problem

Millions of JEE aspirants study on patchy mobile data, in hostels, on trains and late at night. Cloud-only AI tutors stop working when the connection drops, cost money per question and send every doubt and personal note to a server.

## The hybrid answer

| Task | Where it runs | Why |
|---|---|---|
| Explain a concept, short doubts | ⚡ **On-device first** (Gemini Nano), cloud fallback | Instant, free, works offline |
| Quiz me (5 MCQs, JSON) | ⚡ On-device first, using a JSON-schema `responseConstraint` | Unlimited practice at zero cost |
| Summarise short notes | ⚡ On-device first | Private and fast |
| Summarise a long chapter | ☁️ **Cloud only** | Nano's context window is small |
| Solve from a photo | ☁️ Cloud only | Needs a strong multimodal model |
| Anything marked "Keep private" | 🔒 **On-device only** | Notes never leave the device |
| Anything while offline | ⚡ On-device only | Keeps studying with no network |

Every answer shows a badge saying **where it ran** and **why** (`response.inferenceSource` + our routing reason).

The routing policy is in [`src/ai.js`](src/ai.js) (`route()`). Its thresholds come from **Remote Config**, so they can be tuned without redeploying.

## Firebase products used

- **Firebase AI Logic**: `getGenerativeModel(ai, { mode: InferenceMode.* , inCloudParams, onDeviceParams })`, streaming, `initializeDeviceModel()` for the Nano download, `inferenceSource`
- **App Check** (reCAPTCHA Enterprise; debug tokens in dev): required by AI Logic
- **Authentication** (anonymous, so there's no sign-up friction for students)
- **Cloud Firestore** with a persistent offline cache: study history saves offline and syncs later
- **Remote Config**: `ondevice_max_chars`, `cloud_model`, `quiz_size`
- **Hosting**

## Run it locally

1. **Firebase project.** Create one at <https://console.firebase.google.com>, then:
   - **AI Logic** → Get started → choose the *Gemini Developer API*
   - **Authentication** → enable the *Anonymous* provider
   - **Firestore** → create a database
   - **App Check** → register the web app with *reCAPTCHA Enterprise* and copy the site key
   - Add a **Web app** and copy its config
2. **Config.** Copy `.env.example` to `.env.local` and fill it in. Copy `.firebaserc.example` to `.firebaserc` and set your project ID.
3. **Install and run:**
   ```bash
   npm install
   npm run dev
   ```
4. **App Check debug token.** On first run the browser console prints an App Check debug token. Add it in the Firebase console under App Check → Apps → ⋮ → *Manage debug tokens*.
5. **Gemini Nano in Chrome.** Use desktop Chrome on supported hardware. Open `chrome://on-device-internals` to check model status. If the Prompt API isn't on by default in your Chrome version, enable `chrome://flags/#prompt-api-for-gemini-nano` and `chrome://flags/#optimization-guide-on-device-model`, then restart Chrome. Use the in-app **Download Nano** button to fetch the model.
6. **Optional Remote Config parameters:** `ondevice_max_chars` (number), `cloud_model` (string), `quiz_size` (number). The app's built-in defaults are used if you don't set them.

## Deploy

The app deploys to its **own Hosting site** (target `exambuddy`), so it can share a Firebase project with other apps without overwriting them.

```bash
npx firebase-tools login
npm run deploy        # builds, then deploys ONLY hosting:exambuddy
```

The `exambuddy` target maps to a Hosting site ID in `.firebaserc` → `targets` (here, a dedicated `exambuddy-hybrid` site). Create your own with `npx firebase-tools hosting:sites:create <site-id>` and update that mapping.

Firestore rules are **not** deployed automatically. Merge the block from [`firestore.rules`](firestore.rules) into your project's existing rules in the console.

> For a judging build that uses an App Check debug token, set `VITE_APPCHECK_DEBUG=true` and `VITE_APPCHECK_DEBUG_TOKEN`. Anyone who opens the site can read that token, so revoke it after judging.

## Demo checklist (≤ 3 min)

1. Explain a physics concept → **⚡ On-device** badge, instant.
2. Turn on airplane mode → generate a quiz → still works on-device.
3. Paste a long chapter → **☁️ Cloud** badge with the reason "Long input".
4. Photo of a textbook problem → cloud solves it step by step.
5. Tick "Keep private" → stays on-device. Show the history syncing once you're back online.

## License

[Apache 2.0](LICENSE)
