## Inspiration

Over a million students sit JEE Main every year, and many of them prepare in hostels, small towns and on trains, where mobile data drops out and every rupee counts. Cloud-only AI tutors fail them right when they're studying: no signal means no answer, every question costs money, and every doubt and personal note goes to a server.

On-device models change that. A short doubt like *"why is work done by a conservative force path-independent?"* doesn't need a datacenter. A 20-page chapter or a photo of a tough problem does. I wanted a tutor that knows the difference.

## What it does

**ExamBuddy Hybrid** is a study companion for JEE Physics, Chemistry and Maths:

- **Explain:** ask any doubt and get a step-by-step answer that ends with a "Quick check" question.
- **Quiz me:** five JEE-style MCQs on any topic, with instant scoring, a progress bar and a one-line reason for every answer.
- **Summarise chapter:** paste notes and get revision bullets, every key formula and one common mistake to avoid.
- **Solve from photo:** snap a textbook problem and get a worked solution.
- **History:** every session is saved, works offline, and syncs when you're back online.

The hybrid part is **visible, not hidden**:

- A live hint under each input says *where the request will run* before you send it, and it changes as you type or toggle "Keep private".
- Every answer carries a badge, **⚡ On-device** or **☁️ Cloud**, with the reason and the response time.
- The sidebar keeps a running tally of on-device vs cloud answers.

## How it decides where to run

One routing function, `route()` in `src/ai.js`, picks the Firebase AI Logic `InferenceMode` for every request:

| Situation | Mode | Why |
|---|---|---|
| Student is offline | `ONLY_ON_DEVICE` | Keep studying with no network |
| "Keep private" is on | `ONLY_ON_DEVICE` | Personal notes never leave the device |
| Photo of a problem | `ONLY_IN_CLOUD` | Needs a strong multimodal model |
| Long chapter (over the limit) | `ONLY_IN_CLOUD` | Gemini Nano's context window is small |
| Quiz, while online | `PREFER_IN_CLOUD` + thinking | Answer keys must be right (see Challenges) |
| Everything else | `PREFER_ON_DEVICE` | Instant and free locally, with automatic cloud fallback |

The length limit, the cloud models, quiz routing and quiz size come from **Remote Config**, so the on-device/cloud split can be tuned for real usage without shipping a new build.

## How I built it

- **Firebase AI Logic hybrid inference** (`firebase/ai`): `getGenerativeModel(ai, { mode, inCloudParams, onDeviceParams })` with the mode chosen per request; streaming with `generateContentStream`; `response.inferenceSource` to show where each answer *actually* ran; `initializeDeviceModel()` behind a "Download Gemini Nano" button. The cloud side is `gemini-3.5-flash-lite` on the Gemini Developer API.
- **Same structured output on both paths:** quizzes use a JSON-schema `responseConstraint` on-device and `responseMimeType: "application/json"` with `thinkingConfig` in the cloud, so one quiz UI works wherever the model ran. Every question is validated (four distinct options, a valid key) and its options are shuffled.
- **App Check** with reCAPTCHA Enterprise protects the AI endpoint (debug tokens only in local development).
- **Anonymous Authentication:** no sign-up wall for a student who just wants an answer.
- **Cloud Firestore** with a persistent offline cache for study history, locked down with security rules so each student can only read their own entries.
- **Remote Config** for the routing thresholds, and **Firebase Hosting** for the live app.
- Vanilla JavaScript and Vite, with a small, safe Markdown renderer for answers. Built with Claude Code as my coding agent.

## Challenges I ran into

- **The on-device model gave wrong answer keys.** I checked every generated quiz by hand. Gemini Nano wrote great short explanations, but its MCQs had wrong keys (it said a projectile's time of flight was 4 s when 2u·sin θ/g gives 2 s), duplicate options, and questions with missing data. Cloud flash-lite without reasoning got 4 of 5 projectile keys wrong too. So quizzes now **prefer the cloud with thinking turned on**, which went 10/10 on the two quizzes I checked. Offline, Nano still makes quizzes, with a clear "double-check these answers" warning. Hybrid isn't just about where it's cheaper to run: each task goes to the model that does it *reliably*.
- **Two models, one experience.** Gemini Nano and cloud Gemini format answers differently. The cloud model liked LaTeX, which showed up as raw `$\vec{v}$` symbols. I tightened the system prompt to plain-text maths with light Markdown, wrote a renderer that formats bold, lists and steps without breaking maths like `m * g`, and used schema-constrained JSON so quizzes look identical on both paths.
- **Being honest about fallback.** "Prefer on-device" can quietly fall back to the cloud. I read `inferenceSource` on every response, so the badge and its reason always report what really happened, not what was planned.
- **Where to run is a product decision.** I made the rules explicit and visible (live hint, badge, reason) instead of a black box.
- **Offline-first data.** Firestore writes don't resolve until they sync, so history is saved fire-and-forget and served straight from the local cache.

## Accomplishments I'm proud of

- A complete, deployed product with real routing and real Firebase security (App Check and Firestore rules), not just a demo.
- A "Keep private" switch that guarantees a request never leaves the device.
- Studying keeps working with Wi-Fi off.

## What I learned

- Hybrid inference changes product design: for every feature you start asking, *does this really need the cloud?*
- Small on-device models are great for short, frequent tasks like explanations, while long context, images and multi-step numericals with exact answer keys are where the cloud earns its cost.
- Test model output against ground truth. Answers that read well aren't necessarily correct, and for exam prep, a wrong answer key does real harm.
- Making the system's decisions visible builds trust, especially for students who worry about privacy.

## What's next

- **Android** with Gemini Nano through the same Firebase AI Logic SDK, since most JEE aspirants study on phones.
- Spaced-repetition flashcards generated on-device from your own notes.
- Hindi and regional-language explanations.
- A weak-topic tracker built from quiz history.
