import { InferenceMode } from "firebase/ai";
import { ensureSignedIn, loadRemoteConfig, rc } from "./firebase.js";
import { ask, makeQuiz, onDeviceStatus, downloadOnDeviceModel, fileToPart, route } from "./ai.js";
import { saveEntry, watchHistory } from "./history.js";
import { renderMarkdown, escapeHtml } from "./render.js";

const $ = (id) => document.getElementById(id);
let nanoStatus = "unknown";
let subject = "Physics";
let lastAnswer = "";
let allHistory = [];
let historyFilter = "all";
let toastTimer = null;

const SUBJECT_PLACEHOLDERS = {
  Physics: "Ask your Physics doubt...",
  Chemistry: "Ask your Chemistry doubt...",
  Mathematics: "Ask your Maths doubt...",
};

const SAMPLE_NOTES = `First Law of Thermodynamics: dQ = dU + dW.
Internal energy U is a state function and for an ideal gas depends only on temperature: dU = n * Cv * dT.
Work done by a gas: W = integral(P dV).
Isothermal process (T constant): dU = 0, Q = W = nRT * ln(V2 / V1).
Adiabatic process (Q = 0): P * V^gamma = constant, W = (P1*V1 - P2*V2) / (gamma - 1).
Isobaric process (P constant): W = P * (V2 - V1) = nR * dT, Q = n * Cp * dT.
Isochoric process (V constant): W = 0, Q = dU = n * Cv * dT.
Mayer's relation: Cp - Cv = R, and gamma = Cp / Cv.`;

// ---------- Toast ----------
function showToast(msg) {
  const el = $("toast");
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 2600);
}

// ---------- Engine Status ----------
function updateTopStatus() {
  const pill = $("top-status-pill");
  const text = $("top-status-text");
  if (!pill || !text) return;
  const nanoReady = nanoStatus === "available";
  if (!navigator.onLine) {
    pill.classList.remove("cloud-mode");
    text.textContent = nanoReady ? "Offline · On-device" : "Offline Mode";
  } else if (nanoReady) {
    pill.classList.remove("cloud-mode");
    text.textContent = "Runs Offline";
  } else {
    pill.classList.add("cloud-mode");
    text.textContent = "Hybrid Cloud";
  }
}

function renderNet() {
  const online = navigator.onLine;
  $("net").textContent = online ? "Gemini (Cloud)" : "Offline (Cloud paused)";
  $("net-dot").className = "dot " + (online ? "cloud" : "warn");
  updateTopStatus();
  refreshHints();
}
addEventListener("online", renderNet);
addEventListener("offline", renderNet);

async function renderNano() {
  nanoStatus = await onDeviceStatus();
  const labels = {
    available: ["Gemini Nano (On-device)", "ok", "Gemini Nano is ready on this device."],
    downloadable: ["Gemini Nano (Download)", "warn", "Gemini Nano can be downloaded for offline use."],
    downloading: ["Downloading Nano…", "warn", "Gemini Nano is currently downloading…"],
    unavailable: ["Gemini Nano (Unavailable)", "", "On-device model is unavailable in this session."],
    unsupported: ["Gemini Nano (Cloud fallback)", "", "This browser doesn't expose Chrome Built-in AI yet; cloud fallback is active."],
  };
  const [text, cls, detail] = labels[nanoStatus] ?? [nanoStatus, "", nanoStatus];
  $("nano").textContent = text;
  $("nano-dot").className = "dot " + cls;
  $("dl").hidden = nanoStatus !== "downloadable";
  if ($("modal-nano-status")) $("modal-nano-status").textContent = detail;
  updateTopStatus();
  refreshHints();
}

$("dl").onclick = async () => {
  $("dl").disabled = true;
  try {
    await downloadOnDeviceModel((p) => {
      const pct = Math.round(p * 100);
      $("nano").textContent = `Downloading Nano… ${pct}%`;
    });
    showToast("Gemini Nano downloaded and ready!");
  } catch (e) {
    showToast("Download failed — check Chrome flags.");
    console.error(e);
  } finally {
    $("dl").disabled = false;
    renderNano();
  }
};

// ---------- Live "where will this run?" hint ----------
function predict(opts) {
  const { mode, reason } = route(opts);
  const nanoReady = nanoStatus === "available";
  if (mode === InferenceMode.ONLY_IN_CLOUD || mode === InferenceMode.PREFER_IN_CLOUD)
    return { where: "cloud", text: `☁️ Cloud · ${reason}` };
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
  if (!el) return;
  const { where, text } = predict(opts);
  el.className = "route-hint " + where;
  el.textContent = text;
}

function refreshHints() {
  setHint("explain", { text: $("explain-in").value, private: $("explain-private").checked });
  setHint("quiz", { text: $("quiz-in").value, task: "quiz" });
  setHint("summarize", { text: $("sum-in").value, private: $("sum-private").checked });
  setHint("photo", { hasImage: true });
}
["explain-in", "quiz-in", "sum-in"].forEach((id) => $(id).addEventListener("input", refreshHints));
["explain-private", "sum-private"].forEach((id) => $(id).addEventListener("change", refreshHints));

// ---------- Navigation ----------
const TAB_ORDER = ["explain", "quiz", "summarize", "photo", "history"];
function showTab(name) {
  document.querySelectorAll(".nav button").forEach((x) => {
    const active = x.dataset.tab === name;
    x.classList.toggle("active", active);
    x.setAttribute("aria-selected", String(active));
  });
  document.querySelectorAll(".panel").forEach((p) => (p.hidden = p.id !== "tab-" + name));
  document.querySelector(".stage")?.classList.toggle("dim-art", name !== "explain");
  $("output").hidden = true;
  document.querySelector(".foot").before($("output"));
  scrollTo({ top: 0, behavior: "smooth" });
}
document.querySelectorAll(".nav button").forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));
$("brand-home")?.addEventListener("click", () => showTab("explain"));
$("brand-home")?.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    showTab("explain");
  }
});

// Keyboard shortcuts: Alt + 1..5 to switch tabs
addEventListener("keydown", (e) => {
  if (e.altKey && !e.ctrlKey && !e.metaKey) {
    const idx = Number(e.key) - 1;
    if (idx >= 0 && idx < TAB_ORDER.length) {
      e.preventDefault();
      showTab(TAB_ORDER[idx]);
    }
  }
  if (e.key === "Escape") {
    closeAllPopovers();
    closeSettings();
  }
});

// ---------- Subject Segmented Control ----------
function setSubject(val) {
  subject = val;
  document.querySelectorAll("#subject button").forEach((x) => {
    x.classList.toggle("on", x.dataset.v === val);
  });
  $("explain-in").placeholder = SUBJECT_PLACEHOLDERS[val] ?? "Ask your doubt...";
}
document.querySelectorAll("#subject button").forEach((b) => {
  b.onclick = () => setSubject(b.dataset.v);
});

// ---------- Example Chips & Popular Doubt Cards ----------
document.querySelectorAll(".chips").forEach((group) => {
  group.querySelectorAll("button").forEach((b) => {
    b.onclick = () => {
      const input = $(group.dataset.target);
      const prompt = b.dataset.prompt || b.textContent.trim();
      if (b.dataset.subject) setSubject(b.dataset.subject);
      input.value = prompt;
      input.focus();
      refreshHints();
      const comp = input.closest(".composer");
      if (comp) {
        comp.classList.remove("pulse-fill");
        void comp.offsetWidth;
        comp.classList.add("pulse-fill");
      }
    };
  });
});

// Feature pills interactive tips
document.querySelectorAll(".f-pill").forEach((pill) => {
  pill.onclick = () => {
    if (pill.dataset.tip) showToast(pill.dataset.tip);
  };
});

// Ctrl/Cmd + Enter submits
[
  ["explain-in", "explain-go"],
  ["sum-in", "sum-go"],
].forEach(([inp, btn]) => {
  $(inp).addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) $(btn).click();
  });
});
$("quiz-in").addEventListener("keydown", (e) => e.key === "Enter" && $("quiz-go").click());

// ---------- Cursor-tracking Spotlight on Glow Cards ----------
document.querySelectorAll(".glow-card").forEach((card) => {
  card.addEventListener("pointermove", (e) => {
    const r = card.getBoundingClientRect();
    card.style.setProperty("--mx", `${e.clientX - r.left}px`);
    card.style.setProperty("--my", `${e.clientY - r.top}px`);
  });
});

// ---------- Composer Quick Tools (Photo Shortcut & Voice Input) ----------
$("explain-img-btn")?.addEventListener("click", () => {
  showTab("photo");
  showToast("Drop or paste a textbook photo to solve it!");
});

const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
let isRecording = false;

$("explain-mic-btn")?.addEventListener("click", () => {
  if (!SpeechRec) {
    showToast("Voice input isn't supported in this browser.");
    return;
  }
  const btn = $("explain-mic-btn");
  if (isRecording && recognition) {
    recognition.stop();
    return;
  }
  recognition = new SpeechRec();
  recognition.lang = "en-IN";
  recognition.interimResults = true;
  recognition.continuous = false;

  const base = $("explain-in").value.trim();
  recognition.onstart = () => {
    isRecording = true;
    btn.classList.add("recording");
    showToast("Listening… speak your JEE doubt");
  };
  recognition.onresult = (event) => {
    let transcript = "";
    for (let i = 0; i < event.results.length; i++) {
      transcript += event.results[i][0].transcript;
    }
    $("explain-in").value = base ? `${base} ${transcript}` : transcript;
    refreshHints();
  };
  recognition.onerror = () => {
    showToast("Couldn't hear that — check microphone permissions.");
  };
  recognition.onend = () => {
    isRecording = false;
    btn.classList.remove("recording");
    $("explain-in").focus();
  };
  recognition.start();
});

// ---------- Popovers & Settings Modal ----------
function closeAllPopovers() {
  ["notif-popover", "profile-popover"].forEach((id) => {
    const el = $(id);
    if (el) el.hidden = true;
  });
  ["notif-btn", "profile-btn"].forEach((id) => {
    $(id)?.setAttribute("aria-expanded", "false");
  });
}

function togglePopover(btnId, popId) {
  const pop = $(popId);
  const btn = $(btnId);
  if (!pop || !btn) return;
  const willOpen = pop.hidden;
  closeAllPopovers();
  pop.hidden = !willOpen;
  btn.setAttribute("aria-expanded", String(willOpen));
}

$("notif-btn")?.addEventListener("click", (e) => {
  e.stopPropagation();
  togglePopover("notif-btn", "notif-popover");
});
$("profile-btn")?.addEventListener("click", (e) => {
  e.stopPropagation();
  togglePopover("profile-btn", "profile-popover");
});
$("notif-clear")?.addEventListener("click", () => {
  if ($("notif-dot")) $("notif-dot").hidden = true;
  closeAllPopovers();
  showToast("All caught up!");
});
document.querySelectorAll("[data-go-tab]").forEach((btn) => {
  btn.addEventListener("click", () => {
    closeAllPopovers();
    showTab(btn.dataset.goTab);
  });
});

document.addEventListener("click", (e) => {
  if (!e.target.closest(".popover-anchor")) closeAllPopovers();
});

function openSettings() {
  closeAllPopovers();
  $("settings-modal").hidden = false;
}
function closeSettings() {
  $("settings-modal").hidden = true;
}

$("settings-open")?.addEventListener("click", openSettings);
$("profile-open-settings")?.addEventListener("click", openSettings);
$("top-status-pill")?.addEventListener("click", openSettings);
$("settings-close")?.addEventListener("click", closeSettings);
$("settings-modal")?.addEventListener("click", (e) => {
  if (e.target === $("settings-modal")) closeSettings();
});
$("modal-nano-refresh")?.addEventListener("click", async () => {
  await renderNano();
  showToast("AI engine status refreshed");
});

// Persist preferences
function loadPrefs() {
  const priv = localStorage.getItem("eb_pref_private") === "1";
  const motion = localStorage.getItem("eb_pref_motion") === "1";
  if ($("pref-private")) $("pref-private").checked = priv;
  if (priv) {
    $("explain-private").checked = true;
    $("sum-private").checked = true;
  }
  if ($("pref-motion")) $("pref-motion").checked = motion;
  document.body.classList.toggle("reduce-motion", motion);
}
$("pref-private")?.addEventListener("change", (e) => {
  const on = e.target.checked;
  localStorage.setItem("eb_pref_private", on ? "1" : "0");
  $("explain-private").checked = on;
  $("sum-private").checked = on;
  refreshHints();
  showToast(on ? "Private on-device mode enabled by default" : "Hybrid auto-routing restored");
});
$("pref-motion")?.addEventListener("change", (e) => {
  const on = e.target.checked;
  localStorage.setItem("eb_pref_motion", on ? "1" : "0");
  document.body.classList.toggle("reduce-motion", on);
});

// ---------- Answer Card ----------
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
    showToast("Copied answer to clipboard");
  } catch {
    showToast("Couldn't access clipboard");
  }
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
$("sum-sample-btn")?.addEventListener("click", () => {
  $("sum-in").value = SAMPLE_NOTES;
  updateMeter();
  refreshHints();
  $("sum-in").focus();
  showToast("Loaded JEE Thermodynamics sample notes");
});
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
  if ($("photo-clear")) $("photo-clear").hidden = false;
}
function clearPhoto() {
  $("photo-in").value = "";
  $("photo-preview").src = "";
  $("photo-preview").hidden = true;
  $("drop-empty").hidden = false;
  $("photo-go").disabled = true;
  if ($("photo-clear")) $("photo-clear").hidden = true;
}
$("photo-in").onchange = () => setPhoto($("photo-in").files[0]);
$("photo-clear")?.addEventListener("click", clearPhoto);

const drop = $("drop");
["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => (e.preventDefault(), drop.classList.add("over"))));
["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove("over")));
drop.addEventListener("drop", (e) => {
  e.preventDefault();
  setPhoto(e.dataTransfer.files[0]);
});
addEventListener("paste", (e) => {
  if ($("tab-photo").hidden) return;
  const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith("image/"));
  if (item) {
    setPhoto(item.getAsFile());
    showToast("Pasted photo from clipboard");
  }
});
$("photo-go").onclick = async () => {
  const f = $("photo-in").files[0];
  if (!f) return;
  run(
    "photo",
    f.name,
    ["Solve this JEE problem step by step and state the final answer clearly.", await fileToPart(f)],
    { hasImage: true },
    $("photo-go")
  );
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
      b.type = "button";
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
          const msg =
            score === questions.length
              ? "Perfect score! 🎯"
              : score >= questions.length / 2
                ? "Nice work, keep going 💪"
                : "Review the reasons above and try again 📘";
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
  $("quiz-progress").before($("output"));
  showPending($("quiz-go"));
  try {
    const { questions, checkAnswers, ...meta } = await makeQuiz(topic);
    showResult(meta);
    $("answer").innerHTML =
      `<p><strong>${questions.length} questions</strong> on ${escapeHtml(topic)}. Pick an option to check your answer.</p>` +
      (checkAnswers
        ? `<p class="check">⚠️ <strong>Made offline by Gemini Nano.</strong> On-device answer keys can occasionally be wrong, so double-check any that look off. Regenerate when you're back online for cloud-checked answers.</p>`
        : "");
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
      $("answer").innerHTML =
        `<p><strong>${escapeHtml(it.prompt)}</strong></p>` +
        qs
          .map(
            (q, i) =>
              `<p><strong>${i + 1}. ${escapeHtml(q.q)}</strong><br>✅ ${escapeHtml(q.options[q.answer])}<br><span class="muted">${escapeHtml(q.why)}</span></p>`
          )
          .join("");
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

function paintHistoryList() {
  const ul = $("history-list");
  ul.innerHTML = "";
  const filtered = historyFilter === "all" ? allHistory : allHistory.filter((i) => i.kind === historyFilter);
  if (!filtered.length) {
    ul.innerHTML =
      allHistory.length === 0
        ? '<li class="empty">Nothing here yet. Ask a doubt or take a quiz and it will show up here, even offline.</li>'
        : `<li class="empty">No ${escapeHtml(KIND[historyFilter] ?? historyFilter)} items in your history yet.</li>`;
    return;
  }
  for (const it of filtered) {
    const li = document.createElement("li");
    const onDevice = it.source === "on_device";
    li.innerHTML = `<button type="button"><span class="h-icon ${onDevice ? "device" : "cloud"}">${onDevice ? "⚡" : "☁️"}</span>
      <span class="h-body"><span class="h-title"></span><span class="h-meta"></span></span></button>`;
    li.querySelector(".h-title").textContent = it.prompt;
    li.querySelector(".h-meta").textContent = `${KIND[it.kind] ?? it.kind} · ${onDevice ? "on-device" : "cloud"} · ${ago(it.createdAt)}`;
    li.querySelector("button").onclick = () => openEntry(it);
    ul.append(li);
  }
}

document.querySelectorAll("#history-filters button").forEach((btn) => {
  btn.onclick = () => {
    historyFilter = btn.dataset.filter;
    document.querySelectorAll("#history-filters button").forEach((b) => b.classList.toggle("on", b === btn));
    paintHistoryList();
  };
});

function renderHistory(items) {
  allHistory = items;
  paintHistoryList();
  const dev = items.filter((i) => i.source === "on_device").length;
  const cloud = items.length - dev;
  $("tally-device").textContent = dev;
  $("tally-cloud").textContent = cloud;
  if ($("stat-total")) $("stat-total").textContent = items.length;
  if ($("stat-local-pct")) {
    $("stat-local-pct").textContent = items.length ? `${Math.round((dev / items.length) * 100)}%` : "100%";
  }
}

// ---------- Boot ----------
(async () => {
  loadPrefs();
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
