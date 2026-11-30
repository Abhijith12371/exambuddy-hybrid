// Tiny, safe markdown renderer for model output (escape first, then format).
// Supports: headings, bullet/numbered lists, **bold**, *italic*, `code`, paragraphs.

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);

const inline = (s) =>
  escapeHtml(s)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    // *word* italics only when the asterisks hug words and sit between spaces/punctuation,
    // so maths like "m * g" or "a*t" is left alone.
    .replace(/(^|[\s(])\*([A-Za-z][^*\s]*(?: [^*\s]+){0,5})\*(?=[\s.,;:!?)]|$)/g, "$1<em>$2</em>");

const CHECK = /^(quick check|check your understanding|check-your-understanding|try this)/i;

export function renderMarkdown(md) {
  const lines = String(md).replace(/\r/g, "").split("\n");
  let html = "";
  let list = null;
  let para = [];

  const flushPara = () => {
    if (!para.length) return;
    const plain = para[0].replace(/\*\*/g, "");
    html += `<p${CHECK.test(plain) ? ' class="check"' : ""}>${para.map(inline).join("<br>")}</p>`;
    para = [];
  };
  const closeList = () => {
    if (list) html += `</${list}>`;
    list = null;
  };

  for (const raw of lines) {
    const line = raw.trim();
    let m;
    if (!line) {
      flushPara();
      closeList();
    } else if ((m = line.match(/^#{1,6}\s+(.*)/))) {
      flushPara(); closeList();
      html += `<h3>${inline(m[1])}</h3>`;
    } else if ((m = line.match(/^[-*•]\s+(.*)/))) {
      flushPara();
      if (list !== "ul") { closeList(); html += "<ul>"; list = "ul"; }
      html += `<li>${inline(m[1])}</li>`;
    } else if ((m = line.match(/^(\d+)[.)]\s+(.*)/))) {
      flushPara();
      // keep the model's own numbering even when bullets split the list
      if (list !== "ol") { closeList(); html += `<ol start="${m[1]}">`; list = "ol"; }
      html += `<li>${inline(m[2])}</li>`;
    } else {
      closeList();
      para.push(line);
    }
  }
  flushPara();
  closeList();
  return html;
}
