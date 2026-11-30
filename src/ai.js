// Hybrid inference layer: one place that decides WHERE each prompt runs.
import { getGenerativeModel, InferenceMode, InferenceSource } from "firebase/ai";
import { ai, rc } from "./firebase.js";

const SYSTEM = `You are ExamBuddy, a patient tutor for Indian JEE Main/Advanced aspirants.
Explain step by step, use simple English, show formulas in plain text (e.g. v = u + a*t, x^2, sqrt(2)).
Never use LaTeX or $ signs. You may use light markdown: **bold** key terms, "- " bullet lists,
"1. " numbered steps. Put the check question on its own line starting with "Quick check:".
and end with one quick check-your-understanding question.`;

const modelCache = new Map();
function modelFor(mode) {
  const cloudModel = rc.string("cloud_model");
  const key = `${mode}|${cloudModel}`;
  if (!modelCache.has(key)) {
    modelCache.set(
      key,
      getGenerativeModel(ai, {
        mode,
        inCloudParams: { model: cloudModel, systemInstruction: SYSTEM },
        onDeviceParams: {
          createOptions: {
            initialPrompts: [{ role: "system", content: [{ type: "text", value: SYSTEM }] }],
          },
        },
      })
    );
  }
  return modelCache.get(key);
}

/** Chrome built-in AI (Prompt API) availability: available | downloadable | downloading | unavailable */
export async function onDeviceStatus() {
  if (!("LanguageModel" in self)) return "unsupported";
  try {
    return await self.LanguageModel.availability();
  } catch {
    return "unavailable";
  }
}

/** Kick off the Gemini Nano download (needs a user gesture in Chrome). */
export async function downloadOnDeviceModel(onProgress) {
  await modelFor(InferenceMode.PREFER_ON_DEVICE).initializeDeviceModel(onProgress);
}

/**
 * The routing policy — the heart of the app.
 *  - image input            -> cloud (needs a strong multimodal model)
 *  - offline                -> on-device only
 *  - private notes          -> on-device only (never leaves the laptop)
 *  - long input (> limit)   -> cloud only (Nano context is small)
 *  - everything else        -> prefer on-device, SDK falls back to cloud
 */
export function route({ text = "", hasImage = false, private: isPrivate = false }) {
  const limit = rc.number("ondevice_max_chars");
  if (!navigator.onLine) return { mode: InferenceMode.ONLY_ON_DEVICE, reason: "You're offline" };
  if (isPrivate) return { mode: InferenceMode.ONLY_ON_DEVICE, reason: "Private: stays on this device" };
  if (hasImage) return { mode: InferenceMode.ONLY_IN_CLOUD, reason: "Photo needs the cloud model" };
  if (text.length > limit)
    return { mode: InferenceMode.ONLY_IN_CLOUD, reason: `Long input (${text.length} > ${limit} chars)` };
  return { mode: InferenceMode.PREFER_ON_DEVICE, reason: "Short task: on-device first" };
}

/**
 * Stream a response. Calls onChunk(textSoFar) while streaming.
 * Returns { text, source: "on_device" | "in_cloud", reason, ms }.
 */
export async function ask(parts, opts = {}, onChunk = () => {}) {
  const text = parts.filter((p) => typeof p === "string").join("\n");
  const { mode, reason } = route({ text, hasImage: !!opts.hasImage, private: opts.private });
  const t0 = performance.now();
  const result = await modelFor(mode).generateContentStream(parts);
  let out = "";
  for await (const chunk of result.stream) {
    out += chunk.text();
    onChunk(out);
  }
  const final = await result.response;
  const source =
    final.inferenceSource ??
    (mode === InferenceMode.ONLY_IN_CLOUD ? InferenceSource.IN_CLOUD : InferenceSource.ON_DEVICE);
  return { text: out, source, reason: explain(mode, source, reason), ms: Math.round(performance.now() - t0) };
}

/** Say what actually happened, e.g. when "prefer on-device" fell back to the cloud. */
function explain(mode, source, reason) {
  if (mode === InferenceMode.PREFER_ON_DEVICE)
    return source === InferenceSource.ON_DEVICE ? "Short task: answered on your device" : "No on-device model, so it fell back to the cloud";
  return reason;
}

/** Generate a quiz as JSON. On-device uses a JSON-schema responseConstraint. */
export async function makeQuiz(topic, n = rc.number("quiz_size")) {
  const schema = {
    type: "array",
    items: {
      type: "object",
      properties: {
        q: { type: "string" },
        options: { type: "array", items: { type: "string" }, minItems: 4, maxItems: 4 },
        answer: { type: "integer", minimum: 0, maximum: 3 },
        why: { type: "string" },
      },
      required: ["q", "options", "answer", "why"],
    },
  };
  const { mode, reason } = route({ text: topic });
  const model = getGenerativeModel(ai, {
    mode,
    inCloudParams: {
      model: rc.string("cloud_model"),
      generationConfig: { responseMimeType: "application/json" },
    },
    onDeviceParams: { promptOptions: { responseConstraint: schema } },
  });
  const prompt = `Create ${n} JEE-level multiple-choice questions on: "${topic}".
Write maths in plain text (e.g. v = 3i + 4j, g = 10 m/s^2), never LaTeX or $ signs.
Return ONLY a JSON array of objects: {"q": string, "options": [4 strings], "answer": index 0-3, "why": one-line explanation}.`;
  const t0 = performance.now();
  const res = await model.generateContent(prompt);
  const raw = res.response.text();
  const json = raw.slice(raw.indexOf("["), raw.lastIndexOf("]") + 1);
  const source = res.response.inferenceSource ?? (mode === InferenceMode.ONLY_IN_CLOUD ? "in_cloud" : "on_device");
  return {
    questions: JSON.parse(json),
    source,
    reason: explain(mode, source, reason),
    ms: Math.round(performance.now() - t0),
  };
}

export async function fileToPart(file) {
  const b64 = await new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(",")[1]);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
  return { inlineData: { data: b64, mimeType: file.type } };
}
