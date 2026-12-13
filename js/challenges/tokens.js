// Turns display tokens from challenge specs (see shared/challenges/kit.js) into DOM nodes.
// Every string goes through textContent.

const COLORS = new Set(["red", "blue", "green", "yellow", "purple"]);
const SHAPES = new Set(["circle", "square", "triangle", "diamond", "star"]);
const SHAPE_LABEL = { circle: "circle", square: "square", triangle: "triangle", diamond: "diamond", star: "star" };

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

const safeColor = (c) => (COLORS.has(c) ? c : "neutral");

export function renderToken(token) {
  if (!token || typeof token !== "object") return el("span");
  switch (token.t) {
    case "shape": {
      const shape = SHAPES.has(token.shape) ? token.shape : "circle";
      const color = safeColor(token.color);
      const node = el("span", `tok tok-shape shape-${shape} ink-${color}`);
      node.append(el("i", "tok-shape-fill"));
      if (token.n !== undefined) node.append(el("b", "tok-shape-n", token.n));
      node.setAttribute("role", "img");
      node.setAttribute("aria-label", `${color} ${SHAPE_LABEL[shape]}${token.n !== undefined ? ` ${token.n}` : ""}`);
      return node;
    }
    case "word":
      return el("span", `tok tok-word ink-${safeColor(token.ink)}`, token.text);
    case "glyph":
      return el("span", "tok tok-glyph", token.text);
    case "num":
      return el("span", "tok tok-num", token.n);
    case "text":
      return el("div", `tok tok-text${token.tone ? ` tone-${String(token.tone).replace(/[^a-z]/g, "")}` : ""}`, token.text);
    case "q":
      return el("span", "tok tok-q", "?");
    case "row": {
      const node = el("div", "tok tok-row");
      for (const item of token.items || []) node.append(renderToken(item));
      return node;
    }
    case "grid": {
      const node = el("div", "tok tok-grid");
      node.style.setProperty("--cols", String(Math.max(1, Math.min(6, Number(token.cols) || 3))));
      for (const item of token.items || []) node.append(renderToken(item));
      return node;
    }
    case "rules": {
      const node = el("div", "tok tok-rules");
      const subject = el("div", "tok-rules-subject");
      subject.append(el("span", "tok-rules-label", "THE TILE"), renderToken(token.subject));
      const list = el("ol", "tok-rules-list");
      for (const line of token.lines || []) list.append(el("li", "", line));
      node.append(subject, list);
      return node;
    }
    default:
      return el("span");
  }
}
