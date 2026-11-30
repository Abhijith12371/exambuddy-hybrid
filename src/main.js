import { ensureSignedIn, loadRemoteConfig } from "./firebase.js";
import { ask, makeQuiz, onDeviceStatus, downloadOnDeviceModel, fileToPart } from "./ai.js";
import { saveEntry, watchHistory } from "./history.js";

const $ = (id) => document.getElementById(id);

// ---------- status chips ----------
function renderNet() {
  $("net").textContent = navigator.onLine ? "Online" : "Offline";
  $("net").className = "chip " + (navigator.onLine ? "ok" : "warn");
}
addEventListener("online", renderNet);
addEventListener("offline", renderNet);

async function renderNano() {
  const s = await onDeviceStatus();
  const labels = {
    available: ["Gemini Nano ready", "ok"],
    downloadable: ["Nano not downloaded", "warn"],
    downloading: ["Nano downloading…", "warn"],
    unavailable: ["No on-device model: using cloud", "muted"],
    unsupported: ["Browser has no built-in AI: using cloud", "muted"],
  };
  const [text, cls] = labels[s] ?? [s, "muted"];
  $("nano").textContent = text;
  $("nano").className = "chip " + cls;
  $("dl").hidden = s !== "downloadable";
}
$("dl").onclick = async () => {
  $("dl").disabled = true;
  await downloadOnDeviceModel((p) => ($("nano").textContent = `Downloading Nano ${Math.round(p * 100)}%`));
  renderNano();
};

// ---------- tabs ----------
document.querySelectorAll(".tabs button").forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll(".tabs button").forEach((x) => x.classList.toggle("active", x === b));
    document.querySelectorAll(".panel").forEach((p) => (p.hidden = p.id !== "tab-" + b.dataset.tab));
    $("output").hidden = true;
  };
});

// ---------- output ----------
function showPending(reason) {
  $("output").hidden = false;
  $("badge").className = "badge";
  $("badge").textContent = "Thinking…";
  $("why").textContent = reason ?? "";
  $("answer").textContent = "";
}
function showResult({ source, reason, ms }) {
  const onDevice = source === "on_device";
  $("badge").className = "badge " + (onDevice ? "device" : "cloud");
  $("badge").textContent = (onDevice ? "⚡ On-device" : "☁️ Cloud") + ` · ${(ms / 1000).toFixed(1)}s`;
  $("why").textContent = reason;
}
function showError(e) {
  $("badge").className = "badge err";
  $("badge").textContent = "Error";
  $("answer").textContent =
    !navigator.onLine
      ? "You're offline and no on-device model is available. Download Gemini Nano while online to study offline."
      : String(e?.message ?? e);
  console.error(e);
}

async function run(kind, parts, opts, button) {
  button.disabled = true;
  showPending();
  try {
    const res = await ask(parts, opts, (t) => ($("answer").textContent = t));
    showResult(res);
    saveEntry({ kind, prompt: parts.filter((p) => typeof p === "string").join(" "), answer: res.text, source: res.source });
  } catch (e) {
    showError(e);
  } finally {
    button.disabled = false;
  }
}

// ---------- Explain ----------
$("explain-go").onclick = () => {
  const q = $("explain-in").value.trim();
  if (!q) return;
  run("explain", [`Subject: ${$("subject").value}\nQuestion: ${q}`], { private: $("explain-private").checked }, $("explain-go"));
};

// ---------- Summarise ----------
$("sum-in").oninput = () => ($("sum-count").textContent = `${$("sum-in").value.length} chars`);
$("sum-go").onclick = () => {
  const t = $("sum-in").value.trim();
  if (!t) return;
  run(
    "summary",
    [`Summarise these JEE notes into crisp revision bullets, then list every key formula and one common mistake to avoid.\n\n${t}`],
    { private: $("sum-private").checked },
    $("sum-go")
  );
};

// ---------- Photo ----------
$("photo-in").onchange = () => {
  const f = $("photo-in").files[0];
  if (!f) return;
  $("photo-preview").src = URL.createObjectURL(f);
  $("photo-preview").hidden = false;
};
$("photo-go").onclick = async () => {
  const f = $("photo-in").files[0];
  if (!f) return;
  run("photo", ["Solve this JEE problem step by step and state the final answer clearly.", await fileToPart(f)], { hasImage: true }, $("photo-go"));
};

// ---------- Quiz ----------
$("quiz-go").onclick = async () => {
  const topic = $("quiz-in").value.trim();
  if (!topic) return;
  $("quiz-go").disabled = true;
  $("quiz-box").innerHTML = "";
  showPending();
  try {
    const { questions, ...meta } = await makeQuiz(topic);
    showResult(meta);
    $("answer").textContent = `${questions.length} questions on ${topic}`;
    let score = 0;
    questions.forEach((item, i) => {
      const card = document.createElement("div");
      card.className = "q";
      card.innerHTML = `<p><b>Q${i + 1}.</b> </p><div class="opts"></div><p class="why" hidden></p>`;
      card.querySelector("p").append(item.q);
      item.options.forEach((opt, j) => {
        const b = document.createElement("button");
        b.textContent = opt;
        b.onclick = () => {
          card.querySelectorAll(".opts button").forEach((x, k) => {
            x.disabled = true;
            if (k === item.answer) x.classList.add("right");
          });
          if (j === item.answer) score++;
          else b.classList.add("wrong");
          const why = card.querySelector(".why");
          why.textContent = item.why;
          why.hidden = false;
          $("answer").textContent = `Score: ${score}/${questions.length}`;
        };
        card.querySelector(".opts").append(b);
      });
      $("quiz-box").append(card);
    });
    saveEntry({ kind: "quiz", prompt: topic, answer: JSON.stringify(questions), source: meta.source });
  } catch (e) {
    showError(e);
  } finally {
    $("quiz-go").disabled = false;
  }
};

// ---------- History ----------
function renderHistory(items) {
  const ul = $("history-list");
  ul.innerHTML = items.length ? "" : "<li class='hint'>Nothing yet. Your sessions appear here, even offline.</li>";
  for (const it of items) {
    const li = document.createElement("li");
    const tag = document.createElement("span");
    tag.className = "badge " + (it.source === "on_device" ? "device" : "cloud");
    tag.textContent = it.source === "on_device" ? "⚡" : "☁️";
    const text = document.createElement("span");
    text.textContent = `${it.kind}: ${it.prompt}`;
    li.append(tag, text);
    ul.append(li);
  }
}

// ---------- boot ----------
(async () => {
  renderNet();
  await loadRemoteConfig();
  renderNano();
  const user = await ensureSignedIn();
  if (user) watchHistory(renderHistory);
})();
