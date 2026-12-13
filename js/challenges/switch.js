// Renders the attention-switch challenge: items appear one at a time inside a coloured
// frame; the frame colour picks the yes/no question. Answers are collected locally and sent
// together; the server decides correctness.
const FRAMES = new Set(["red", "blue", "yellow", "green"]);

export default {
  ui: "switch",
  render(spec, ctx) {
    const wrap = document.createElement("div");
    wrap.className = "switch-wrap";

    const legend = document.createElement("div");
    legend.className = "switch-legend";
    for (const r of spec.rules) {
      const chip = document.createElement("span");
      chip.className = `switch-rule frame-${FRAMES.has(r.frame) ? r.frame : "red"}`;
      const swatch = document.createElement("i");
      const label = document.createElement("b");
      label.textContent = `${r.frame.toUpperCase()} FRAME → ${r.label}`;
      chip.append(swatch, label);
      legend.append(chip);
    }

    const frame = document.createElement("div");
    frame.className = "switch-frame";
    frame.setAttribute("aria-live", "polite");
    const value = document.createElement("strong");
    value.className = "switch-value";
    const question = document.createElement("span");
    question.className = "switch-question";
    frame.append(question, value);

    const dots = document.createElement("div");
    dots.className = "seq-dots";
    spec.items.forEach(() => dots.append(document.createElement("i")));

    const answers = document.createElement("div");
    answers.className = "switch-answers";
    const yes = ctx.button("green", "YES", () => answer(true));
    const no = ctx.button("red", "NO", () => answer(false));
    yes.dataset.answer = "yes";
    no.dataset.answer = "no";
    answers.append(yes, no);

    wrap.append(legend, frame, dots, answers);
    ctx.area.append(wrap);

    const given = [];
    const rulesByFrame = new Map(spec.rules.map((r) => [r.frame, r.label]));

    function show(i) {
      const item = spec.items[i];
      frame.className = `switch-frame frame-${FRAMES.has(item.frame) ? item.frame : "red"}`;
      value.textContent = item.value;
      question.textContent = rulesByFrame.get(item.frame) || "";
      frame.classList.remove("pop");
      void frame.offsetWidth;
      frame.classList.add("pop");
      frame.dataset.index = String(i);
    }

    function answer(v) {
      if (ctx.isLocked() || given.length >= spec.items.length) return;
      given.push(v);
      dots.children[given.length - 1]?.classList.add("on");
      ctx.sfx.click();
      if (given.length === spec.items.length) ctx.submit({ answers: [...given] });
      else show(given.length);
    }

    show(0);
  }
};
