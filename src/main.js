import { InferenceMode } from "firebase/ai";
import { ensureSignedIn, loadRemoteConfig } from "./firebase.js";
import { ask, makeQuiz, onDeviceStatus, downloadOnDeviceModel, fileToPart, route } from "./ai.js";
import { saveEntry, watchHistory } from "./history.js";
import { renderMarkdown, escapeHtml } from "./render.js";
import { rc } from "./firebase.js";

const $ = (id) => document.getElementById(id);
let nanoStatus = "unknown";
let subject = "Physics";
let lastAnswer = "";

// ---------- engine status ----------
function renderNet() {
  $("net").textContent = navigator.onLine ? "Online" : "Offline: on-device only";
  $("net-dot").className = "dot " + (navigator.onLine ? "cloud" : "warn");
  refreshHints();
}
addEventListener("online", renderNet);
addEventListener("offline", renderNet);

async function renderNano() {
  nanoStatus = await onDeviceStatus();
  const labels = {
    available: ["Gemini Nano ready", "ok"],
    downloadable: ["Gemini Nano not downloaded", "warn"],
    downloading: ["Gemini Nano downloading…", "warn"],
    unavailable: ["No on-device model", ""],
    unsupported: ["No built-in AI in this browser", ""],
  };
  const [text, cls] = labels[nanoStatus] ?? [nanoStatus, ""];
  $("nano").textContent = text;
  $("nano-dot").className = "dot " + cls;
  $("dl").hidden = nanoStatus !== "downloadable";
  refreshHints();
}
$("dl").onclick = async () => {
  $("dl").disabled = true;
  try {
    await downloadOnDeviceModel((p) => ($("nano").textContent = `Downloading Gemini Nano… ${Math.round(p * 100)}%`));
  } finally {
    $("dl").disabled = false;
    renderNano();
  }
};

// ---------- live "where will this run?" hint ----------
function predict(opts) {
  const { mode, reason } = route(opts);
  const nanoReady = nanoStatus === "available";
  if (mode === InferenceMode.ONLY_IN_CLOUD) return { where: "cloud", text: `☁️ Cloud · ${reason}` };
  if (mode === InferenceMode.ONLY_ON_DEVICE)
    return nanoReady
      ? { where: "device", text: `⚡ On-device · ${reason}` }
      : { where: "cloud", text: `⚠️ Needs Gemini Nano · ${reason}` };
  return nanoReady
    ? { where: "device", text: "⚡ Runs on your device" }
    : { where: "cloud", text: "☁️ Cloud (no on-device model here)" };
}
function setHint(name, opts) {
  const el = document.querySelector(`.route-hint[data-for="${name}"]`);
  const { where, text } = predict(opts);
  el.className = "route-hint " + where;
  el.textContent = text;
}
function refreshHints() {
  setHint("explain", { text: $("explain-in").value, private: $("explain-private").checked });
  setHint("quiz", { text: $("quiz-in").value });
  setHint("summarize", { text: $("sum-in").value, private: $("sum-private").checked });
  setHint("photo", { hasImage: true });
}
["explain-in", "quiz-in", "sum-in"].forEach((id) => $(id).addEventListener("input", refreshHints));
["explain-private", "sum-private"].forEach((id) => $(id).addEventListener("change", refreshHints));

// ---------- navigation ----------
function showTab(name) {
  document.querySelectorAll(".nav button").forEach((x) => x.classList.toggle("active", x.dataset.tab === name));
  document.querySelectorAll(".panel").forEach((p) => (p.hidden = p.id !== "tab-" + name));
  $("output").hidden = true;
  document.querySelector(".foot").before($("output")); // back to its default spot
  scrollTo({ top: 0 });
}
document.querySelectorAll(".nav button").forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));

// subject segmented control
document.querySelectorAll("#subject button").forEach((b) => {
  b.onclick = () => {
    subject = b.dataset.v;
    document.querySelectorAll("#subject button").forEach((x) => x.classList.toggle("on", x === b));
  };
});

// example chips fill the input
document.querySelectorAll(".chips").forEach((group) => {
  group.querySelectorAll("button").forEach((b) => {
    b.onclick = () => {
      const input = $(group.dataset.target);
      input.value = b.textContent;
      input.focus();
      refreshHints();
    };
  });
});

// Ctrl/Cmd + Enter submits
[["explain-in", "explain-go"], ["sum-in", "sum-go"]].forEach(([inp, btn]) => {
  $(inp).addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) $(btn).click();
  });
});
$("quiz-in").addEventListener("keydown", (e) => e.key === "Enter" && $("quiz-go").click());

// ---------- answer card ----------
function showPending(btn) {
  btn.classList.add("loading");
  btn.disabled = true;
  $("output").hidden = false;
  $("badge").className = "badge thinking";
  $("badge").textContent = "Thinking";
  $("why").textContent = "";
  $("answer").innerHTML = '<span class="caret"></span>';
  $("output").scrollIntoView({ behavior: "smooth", block: "nearest" });
}
function streamTo(text) {
  $("answer").innerHTML = renderMarkdown(text) + '<span class="caret"></span>';
}
function showResult({ source, reason, ms }, text) {
  const onDevice = source === "on_device";
  $("badge").className = "badge " + (onDevice ? "device" : "cloud");
  $("badge").textContent = `${onDevice ? "⚡ On-device" : "☁️ Cloud"} · ${(ms / 1000).toFixed(1)}s`;
  $("why").textContent = reason;
  if (text !== undefined) {
    $("answer").innerHTML = renderMarkdown(text);
    lastAnswer = text;
  }
}
function showError(e) {
  $("badge").className = "badge err";
  $("badge").textContent = "Couldn't answer";
  const msg = !navigator.onLine
    ? "You're offline and Gemini Nano isn't available on this device. Download it while online to keep studying offline."
    : String(e?.message ?? e);
  $("answer").innerHTML = `<p class="error">${escapeHtml(msg)}</p>`;
  console.error(e);
}
function done(btn) {
  btn.classList.remove("loading");
  btn.disabled = false;
}
$("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(lastAnswer || $("answer").innerText);
    $("copy").title = "Copied!";
  } catch {}
};

async function run(kind, label, parts, opts, btn) {
  showPending(btn);
  try {
    const res = await ask(parts, opts, streamTo);
    showResult(res, res.text);
    saveEntry({ kind, prompt: label, answer: res.text, source: res.source });
  } catch (e) {
    showError(e);
  } finally {
    done(btn);
  }
}

// ---------- Explain ----------
$("explain-go").onclick = () => {
  const q = $("explain-in").value.trim();
  if (!q) return $("explain-in").focus();
  run("explain", q, [`Subject: ${subject}\nQuestion: ${q}`], { private: $("explain-private").checked }, $("explain-go"));
};

// ---------- Summarise ----------
function updateMeter() {
  const n = $("sum-in").value.length;
  const limit = rc.number("ondevice_max_chars");
  $("sum-count").textContent = `${n.toLocaleString()} / ${limit.toLocaleString()} chars on-device`;
  $("sum-meter").style.width = Math.min(100, (n / limit) * 100) + "%";
  $("sum-meter").classList.toggle("over", n > limit);
}
$("sum-in").addEventListener("input", updateMeter);
$("sum-go").onclick = () => {
  const t = $("sum-in").value.trim();
  if (!t) return $("sum-in").focus();
  run(
    "summary",
    t.slice(0, 80),
    [`Summarise these JEE notes into crisp revision bullets, then list every key formula, then one common mistake to avoid.\n\n${t}`],
    { private: $("sum-private").checked },
    $("sum-go")
  );
};

// ---------- Photo ----------
function setPhoto(file) {
  if (!file || !file.type.startsWith("image/")) return;
  const dt = new DataTransfer();
  dt.items.add(file);
  $("photo-in").files = dt.files;
  $("photo-preview").src = URL.createObjectURL(file);
  $("photo-preview").hidden = false;
  $("drop-empty").hidden = true;
  $("photo-go").disabled = false;
}
$("photo-in").onchange = () => setPhoto($("photo-in").files[0]);
const drop = $("drop");
["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => (e.preventDefault(), drop.classList.add("over"))));
["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove("over")));
drop.addEventListener("drop", (e) => {
  e.preventDefault();
  setPhoto(e.dataTransfer.files[0]);
});
$("photo-go").onclick = async () => {
  const f = $("photo-in").files[0];
  if (!f) return;
  run("photo", f.name, ["Solve this JEE problem step by step and state the final answer clearly.", await fileToPart(f)], { hasImage: true }, $("photo-go"));
};

// ---------- Quiz ----------
const LETTERS = "ABCD";
function renderQuiz(questions, box, interactive = true) {
  box.innerHTML = "";
  let answered = 0;
  let score = 0;
  const progress = $("quiz-progress");
  progress.hidden = !interactive;
  progress.firstElementChild.style.width = "0%";

  questions.forEach((item, i) => {
    const card = document.createElement("div");
    card.className = "q";
    card.style.animationDelay = `${i * 40}ms`;
    card.innerHTML = `<p class="q-title"><span class="q-num">${i + 1}</span><span></span></p><div class="opts"></div><p class="why" hidden></p>`;
    card.querySelector(".q-title span:last-child").textContent = item.q;
    const opts = card.querySelector(".opts");

    const reveal = (picked) => {
      opts.querySelectorAll("button").forEach((x, k) => {
        x.disabled = true;
        if (k === item.answer) x.classList.add("right");
        else if (k === picked) x.classList.add("wrong");
      });
      const why = card.querySelector(".why");
      why.textContent = item.why;
      why.hidden = false;
    };

    item.options.forEach((opt, j) => {
      const b = document.createElement("button");
      b.innerHTML = `<span class="opt-letter">${LETTERS[j]}</span><span></span>`;
      b.lastChild.textContent = opt;
      b.onclick = () => {
        reveal(j);
        answered++;
        if (j === item.answer) score++;
        progress.firstElementChild.style.width = (answered / questions.length) * 100 + "%";
        if (answered === questions.length) {
          const s = document.createElement("div");
          s.className = "score";
          const msg = score === questions.length ? "Perfect score! 🎯" : score >= questions.length / 2 ? "Nice work, keep going 💪" : "Review the reasons above and try again 📘";
          s.innerHTML = `<span>${msg}</span><b>${score}/${questions.length}</b>`;
          box.append(s);
          s.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      };
      opts.append(b);
    });
    box.append(card);
    if (!interactive) reveal(-1);
  });
}

$("quiz-go").onclick = async () => {
  const topic = $("quiz-in").value.trim();
  if (!topic) return $("quiz-in").focus();
  $("quiz-box").innerHTML = "";
  $("quiz-progress").before($("output")); // status card sits above the questions
  showPending($("quiz-go"));
  try {
    const { questions, ...meta } = await makeQuiz(topic);
    showResult(meta);
    $("answer").innerHTML = `<p><strong>${questions.length} questions</strong> on ${escapeHtml(topic)}. Pick an option to check your answer.</p>`;
    renderQuiz(questions, $("quiz-box"));
    saveEntry({ kind: "quiz", prompt: topic, answer: JSON.stringify(questions), source: meta.source });
  } catch (e) {
    showError(e);
  } finally {
    done($("quiz-go"));
  }
};

// ---------- History ----------
const KIND = { explain: "Explain", quiz: "Quiz", summary: "Summary", photo: "Photo" };
function ago(ts) {
  const d = ts?.toDate?.();
  if (!d) return "just now";
  const s = (Date.now() - d) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return d.toLocaleDateString();
}
function openEntry(it) {
  $("output").hidden = false;
  const onDevice = it.source === "on_device";
  $("badge").className = "badge " + (onDevice ? "device" : "cloud");
  $("badge").textContent = onDevice ? "⚡ On-device" : "☁️ Cloud";
  $("why").textContent = `${KIND[it.kind] ?? it.kind} · ${ago(it.createdAt)}`;
  if (it.kind === "quiz") {
    try {
      const qs = JSON.parse(it.answer);
      $("answer").innerHTML = `<p><strong>${escapeHtml(it.prompt)}</strong></p>` +
        qs.map((q, i) => `<p><strong>${i + 1}. ${escapeHtml(q.q)}</strong><br>✅ ${escapeHtml(q.options[q.answer])}<br><span class="muted">${escapeHtml(q.why)}</span></p>`).join("");
      lastAnswer = $("answer").innerText;
    } catch {
      $("answer").textContent = it.answer;
    }
  } else {
    $("answer").innerHTML = renderMarkdown(it.answer);
    lastAnswer = it.answer;
  }
  $("output").scrollIntoView({ behavior: "smooth", block: "start" });
}
function renderHistory(items) {
  const ul = $("history-list");
  ul.innerHTML = "";
  if (!items.length) {
    ul.innerHTML = '<li class="empty">Nothing here yet. Ask a doubt or take a quiz and it will show up here, even offline.</li>';
  }
  for (const it of items) {
    const li = document.createElement("li");
    const onDevice = it.source === "on_device";
    li.innerHTML = `<button><span class="h-icon ${onDevice ? "device" : "cloud"}">${onDevice ? "⚡" : "☁️"}</span>
      <span class="h-body"><span class="h-title"></span><span class="h-meta"></span></span></button>`;
    li.querySelector(".h-title").textContent = it.prompt;
    li.querySelector(".h-meta").textContent = `${KIND[it.kind] ?? it.kind} · ${onDevice ? "on-device" : "cloud"} · ${ago(it.createdAt)}`;
    li.querySelector("button").onclick = () => openEntry(it);
    ul.append(li);
  }
  // tally: how much ran locally
  const dev = items.filter((i) => i.source === "on_device").length;
  $("tally-device").textContent = dev;
  $("tally-cloud").textContent = items.length - dev;
  $("tally").hidden = items.length === 0;
}

// ---------- boot ----------
(async () => {
  renderNet();
  refreshHints();
  updateMeter();
  await loadRemoteConfig();
  updateMeter();
  await renderNano();
  const user = await ensureSignedIn();
  if (user) watchHistory(renderHistory);
  else renderHistory([]);
})();
