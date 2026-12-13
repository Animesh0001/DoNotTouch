// In-page test bot (injected by tests/e2e/run.mjs). It plays from what is on screen only,
// like a human would: it never sees answer keys. window.__bot.mistakes = ["LEVEL NAME"]
// makes it deliberately answer those levels wrong.
(() => {
  const bot = { enabled: false, mistakes: [], log: [], errors: [], feedback: [] };
  window.__bot = bot;
  window.addEventListener("error", (e) => bot.errors.push(String(e.message)));
  window.addEventListener("unhandledrejection", (e) => bot.errors.push(String(e.reason)));

  const COLORS = ["red", "blue", "green", "yellow"];
  const colorOf = (el) => COLORS.find((c) => el.classList.contains(c));
  const visible = (el) => el && !el.closest("[hidden]");
  let roundKey = null;
  let memo = null;

  function click(el) {
    if (el && !el.disabled) el.click();
  }

  function text(id) {
    return (document.getElementById(id)?.textContent || "").trim();
  }

  function instructionText() {
    return (document.getElementById("instruction")?.innerText || "").replace(/\s+/g, " ").trim().toUpperCase();
  }

  function reverseAnswer(buttons) {
    const instr = instructionText();
    const named = COLORS.find((c) => instr.includes(c.toUpperCase()));
    const literalIsNamed = /^PRESS |IS THE SAFE ONE|^DO NOT AVOID|^NEVER IGNORE|^DON'T NOT PRESS/.test(instr);
    const pressNamed = !literalIsNamed;
    return buttons.find((b) => (colorOf(b) === named) === pressNamed);
  }

  let lastFeedback = "";
  function tick() {
    if (!bot.enabled) return;
    const fb = text("feedback");
    if (fb && !/WAITING|LOCKED IN|GET READY/.test(fb)) lastFeedback = fb;
    const game = document.getElementById("gameScreen");
    if (!game.classList.contains("active")) return;
    if (!document.getElementById("levelOverlay").hidden) return;
    const area = document.getElementById("actionArea");
    const type = text("roundType").replace("ROUND TYPE / ", "");
    const key = `${type}|${text("roundNumber")}|${text("levelProgressText")}`;
    if (key !== roundKey) {
      if (roundKey) bot.feedback.push(`${roundKey} => ${lastFeedback}`);
      roundKey = key;
      memo = { seq: [], lit: new Set(), done: false, rule: null };
    }
    if (memo.done) return;
    const wrong = bot.mistakes.includes(type);
    const buttons = [...area.querySelectorAll("button.game-action")];
    const enabled = buttons.filter((b) => !b.disabled);

    // Memory recording must happen even while pads are disabled.
    if (type === "MEMORY TRAP" || type === "FINAL CHAOS") {
      const wrap = area.querySelector(".sequence-wrap");
      if (!wrap) return;
      const pads = [...wrap.querySelectorAll(".seq-pad")];
      if (wrap.classList.contains("watching")) {
        for (const p of pads) {
          const c = colorOf(p);
          const lit = p.classList.contains("lit");
          if (lit && !memo.lit.has(c)) memo.seq.push(c);
          if (lit) memo.lit.add(c); else memo.lit.delete(c);
        }
        return;
      }
      if (!pads.some((p) => !p.disabled)) return;
      let order = [...memo.seq];
      if (type === "FINAL CHAOS") {
        const gate = wrap.querySelector(".seq-gate");
        if (!(gate.dataset.color === "green" && gate.textContent === "GO")) return;
        const rule = instructionText();
        const forwards = /IN ORDER|DON'T REVERSE|NOT BACKWARDS|FIRST TO LAST|SAME ORDER/.test(rule);
        if (!forwards) order.reverse();
      }
      if (wrong) order = [order[1], order[0], ...order.slice(2)];
      if (wrong && order[0] === order[1]) order[0] = COLORS.find((c) => c !== order[0]);
      memo.done = true;
      bot.log.push([type, order.join(",")]);
      order.forEach((c, i) => setTimeout(() => click(pads.find((p) => colorOf(p) === c)), 60 * (i + 1)));
      return;
    }
    if (!enabled.length) return;

    let target = null;
    const highlight = (document.querySelector("#instruction span")?.textContent || "").toUpperCase();
    const title = instructionText();
    switch (type) {
      case "FORBIDDEN BUTTON":
        target = enabled.find((b) => (colorOf(b) === "red") === wrong);
        break;
      case "COLOR CONFUSION": {
        const named = COLORS.find((c) => highlight.includes(c.toUpperCase()));
        const avoid = /DON'T|ANYTHING BUT/.test(title);
        target = enabled.find((b) => ((colorOf(b) === named) !== avoid) !== wrong);
        break;
      }
      case "REFLEX CHECK":
        target = enabled.find((b) => (b.textContent === "PRESS NOW") !== wrong);
        break;
      case "MIND TRICK":
        target = enabled.find((b) => (b.textContent.toLowerCase() !== colorOf(b)) !== wrong);
        break;
      case "PATIENCE TEST":
      case "LIGHTNING REFLEX": {
        const b = enabled[0];
        const live = /^(GO!|NOW!)$/.test(b.textContent) && !(type === "PATIENCE TEST" && highlight.includes("WAIT") && b.textContent === "GO!");
        if (wrong || live) target = b;
        break;
      }
      case "RESTRAINT TEST":
        if (wrong) target = enabled[0];
        else return;
        break;
      case "REVERSE PSYCHOLOGY": {
        const right = reverseAnswer(enabled);
        target = wrong ? enabled.find((b) => b !== right) : right;
        break;
      }
      case "FAKE ALERT": {
        const tiles = enabled.filter((b) => b.classList.contains("alert-tile"));
        const genuine = tiles.find((b) => colorOf(b) === "red" && b.textContent === "ALERT");
        target = wrong ? tiles.find((b) => b !== genuine) : genuine;
        break;
      }
      default:
        return;
    }
    if (target && visible(target)) {
      memo.done = true;
      bot.log.push([type, target.textContent]);
      click(target);
    }
  }

  setInterval(tick, 25);
})();
