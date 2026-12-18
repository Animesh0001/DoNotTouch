// Generic renderer for "pick one option" challenges (logic, patterns, memory, observation,
// stroop…). Shows timed stages of display tokens, a prompt, then the options. Options stay
// hidden until the question is asked (spec.askAt), so memorise phases can't be skipped.
import { renderToken } from "./tokens.js";

const COLORS = new Set(["red", "blue", "green", "yellow"]);

export default {
  ui: "question",
  render(spec, ctx) {
    const wrap = document.createElement("div");
    wrap.className = "question-wrap";
    const stage = document.createElement("div");
    stage.className = "q-stage";
    stage.setAttribute("aria-live", "polite");
    const prompt = document.createElement("div");
    prompt.className = "q-prompt";
    const options = document.createElement("div");
    options.className = `q-options style-${spec.optionStyle === "tiles" ? "tiles" : "buttons"}`;
    options.dataset.count = String(spec.options.length);
    wrap.append(stage, prompt, options);
    ctx.area.append(wrap);

    const askAt = spec.askAt || 0;
    const buttons = spec.options.map((o) => {
      const color = COLORS.has(o.color) ? o.color : "neutral";
      const b = ctx.button(color, o.label || "", () => ctx.submit({ choice: o.id }));
      b.classList.add("q-option");
      if (o.token) {
        b.textContent = "";
        b.append(renderToken(o.token));
        b.setAttribute("aria-label", b.firstChild.getAttribute("aria-label") || b.textContent || "option");
      }
      b.dataset.id = o.id;
      options.append(b);
      return b;
    });

    const setOpen = (open) => {
      options.classList.toggle("waiting", !open);
      buttons.forEach((b) => { b.disabled = !open || ctx.isLocked(); });
    };

    // Stages appear and disappear on the shared round clock.
    for (const s of spec.stages || []) {
      const node = renderToken(s.token);
      node.classList.add("q-stage-item");
      const visibleNow = () => s.until === null || s.until === undefined || ctx.elapsed() < s.until;
      ctx.at(s.at, () => { if (visibleNow()) { stage.append(node); if (s.at > 0) ctx.sfx.tick(); } });
      if (s.until !== null && s.until !== undefined) ctx.at(s.until, () => node.remove());
    }

    if (askAt > 0) {
      prompt.textContent = spec.watch || "WATCH CLOSELY…";
      prompt.classList.add("watch");
      setOpen(false);
      ctx.at(askAt, () => {
        prompt.textContent = spec.prompt;
        prompt.classList.remove("watch");
        setOpen(true);
        ctx.sfx.go();
      });
    } else {
      prompt.textContent = spec.prompt;
      setOpen(true);
    }
  }
};
