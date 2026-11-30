// Firebase bootstrap: App, App Check, Auth, Firestore (offline cache), Remote Config, AI Logic.
import { initializeApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import { getAuth, signInAnonymously, onAuthStateChanged } from "firebase/auth";
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from "firebase/firestore";
import {
  getRemoteConfig,
  fetchAndActivate,
  getValue,
} from "firebase/remote-config";
import { getAI, GoogleAIBackend } from "firebase/ai";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export const app = initializeApp(firebaseConfig);

// --- App Check (required by Firebase AI Logic) ---
// In dev, the SDK prints a debug token in the console; register it in
// Firebase console > App Check > Apps > Manage debug tokens.
if (import.meta.env.DEV || import.meta.env.VITE_APPCHECK_DEBUG === "true") {
  self.FIREBASE_APPCHECK_DEBUG_TOKEN =
    import.meta.env.VITE_APPCHECK_DEBUG_TOKEN || true;
}
export const appCheck = initializeAppCheck(app, {
  provider: new ReCaptchaEnterpriseProvider(import.meta.env.VITE_RECAPTCHA_SITE_KEY),
  isTokenAutoRefreshEnabled: true,
});

// --- Auth (anonymous: zero-friction for students; upgradeable later) ---
export const auth = getAuth(app);
export function ensureSignedIn() {
  return new Promise((resolve) => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (user) {
        unsub();
        resolve(user);
      } else {
        try {
          await signInAnonymously(auth);
        } catch (e) {
          // Offline on first visit: app still works, history just won't sync.
          console.warn("Anonymous sign-in failed (offline?)", e);
          unsub();
          resolve(null);
        }
      }
    });
  });
}

// --- Firestore with persistent offline cache ---
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});

// --- Remote Config: tune hybrid routing without redeploying ---
export const remoteConfig = getRemoteConfig(app);
remoteConfig.settings.minimumFetchIntervalMillis = import.meta.env.DEV ? 10_000 : 3_600_000;
remoteConfig.defaultConfig = {
  // Inputs longer than this go straight to the cloud (Nano has a small context window).
  ondevice_max_chars: 6000,
  // Cloud model used when we fall back / route to cloud.
  cloud_model: "gemini-3.5-flash-lite",
  // Number of quiz questions to generate.
  quiz_size: 5,
  // Where quizzes run when online: "cloud_first" (accurate answer keys) or "device_first".
  // Gemini Nano writes good explanations but can get MCQ answer keys wrong.
  quiz_routing: "cloud_first",
  // Quizzes use the cloud model with thinking on: without it, flash-lite got most JEE
  // answer keys wrong in testing. (gemini-3.5-flash returned "high demand" 500s.)
  quiz_model: "gemini-3.5-flash-lite",
};
export async function loadRemoteConfig() {
  try {
    await fetchAndActivate(remoteConfig);
  } catch (e) {
    console.warn("Remote Config fetch failed, using defaults/cached", e);
  }
}
export const rc = {
  number: (k) => getValue(remoteConfig, k).asNumber(),
  string: (k) => getValue(remoteConfig, k).asString(),
};

// --- Firebase AI Logic ---
export const ai = getAI(app, { backend: new GoogleAIBackend() });
