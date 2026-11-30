# ExamBuddy Hybrid: 3-minute demo video script

About 430 spoken words, roughly 2:50 at a calm pace. Read it out loud once with a timer before recording.

**Before you record**
- Desktop Chrome, https://exambuddy-hybrid.web.app, zoom 110–125%, other tabs closed.
- Ask one throwaway question first so Gemini Nano is warmed up (the first answer is slow).
- Have ready: a long chapter to paste (use **Load sample notes** a few times, or paste 2–3 NCERT pages), a photo of a textbook problem, and the Wi-Fi toggle in reach.
- Cut long waits in editing: for a 20–40 s on-device answer, show the first few seconds of streaming, then jump to the finished answer.
- Record at 1080p (OBS, or Win+Alt+R with the Xbox Game Bar). Upload to YouTube as **Public** and turn on English captions.

---

## 1. The problem (0:00–0:20)
**Screen:** app home page.

> "Over a million students prepare for JEE every year, many of them in hostels and small towns with patchy internet. Cloud-only AI tutors stop working the moment the signal drops, cost money on every question, and send every doubt to a server. I built ExamBuddy Hybrid to fix that."

## 2. What it is (0:20–0:35)
**Screen:** slowly hover over the sidebar: Explain, Quiz, Summarise, Photo Solve, History.

> "It's a JEE study companion for Physics, Chemistry and Maths. You can ask doubts, take quizzes, summarise chapters and solve problems from a photo. It's built on Firebase AI Logic's hybrid inference, so every request runs on-device with Gemini Nano when it can, and in the cloud when it must."

## 3. On-device (0:35–1:00)
**Screen:** point at "Gemini Nano (On-device)" in the AI Engine panel → type a Physics doubt → the hint says "⚡ Runs on your device" → Explain → zoom in on the **⚡ On-device** badge.

> "Gemini Nano is running right here in Chrome. Before I even send, the hint tells me where this will run: on my device. I ask a doubt… and the answer comes from the model on my laptop. Look at the badge: on-device. No server, no cost, and private."

## 4. Offline (1:00–1:20)
**Screen:** turn Wi-Fi **off** → status changes to Offline → **type** another doubt (don't use the mic) → ⚡ badge with "You're offline".

> "Now I turn the Wi-Fi off. The app notices and keeps everything on-device. Another doubt, still answered. A student on a train can keep studying."

## 5. Cloud when it must (1:20–1:55)
**Screen:** Wi-Fi **on** → Summarise → paste the long chapter (the meter goes past the limit, the hint turns ☁️) → run → ☁️ badge with "Long input". Then Quiz → hint says "Quizzes need reliable answer keys" → answer one question.

> "Back online. A full chapter is too big for Nano's context window, so the router sends it to Gemini in the cloud, and the badge says why. Quizzes are a special case. When I tested Nano, some of its answer keys were wrong, so online quizzes go to the cloud with reasoning turned on. In my checks that got every key right. Each task goes to the model that does it reliably."

## 6. Under the hood: tech stack (1:55–2:35)
**Screen:** VS Code with `src/ai.js` showing the `route()` function → quick cuts of the Firebase console: AI Logic, App Check, Remote Config, Firestore.

> "Under the hood, one routing function picks the Firebase AI Logic inference mode for every request: prefer on-device, only on-device when offline or private, or the cloud for long chapters, photos and quizzes. I read inferenceSource on every response, so the badge always shows where it really ran. App Check with reCAPTCHA Enterprise protects the AI endpoint. Anonymous Auth means no sign-up wall. Firestore with an offline cache saves your history, and Remote Config lets me tune the routing without a new release. It's all hosted on Firebase Hosting, written in plain JavaScript with Vite."

## 7. Privacy and history (2:35–2:50)
**Screen:** tick **Keep private** (the hint changes to on-device) → History tab with ⚡ and ☁️ entries.

> "Tick 'Keep private' and a request can never leave the device. And everything you study is saved, even offline, and syncs when you're back."

## 8. Close (2:50–3:00)
**Screen:** home page, or the thumbnail with the live URL and GitHub link.

> "ExamBuddy Hybrid: on-device when it can, cloud when it must. Try it at exambuddy-hybrid.web.app. The code is open source on GitHub."

---

### Judging criteria → where the video covers them
| Criterion | Section |
|---|---|
| Technological implementation (hybrid inference) | 3, 4, 5, 6 |
| Design (complete product) | 2, 7, plus the polished UI throughout |
| Potential impact (real problem, real audience) | 1, 4 |
| Quality of the idea (non-obvious use) | 5 (the quiz-routing finding), 7 (private mode) |
