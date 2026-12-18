// Renders "wait for the signal" specs: one button that changes at scheduled times.
export default {
  ui: "signal",
  render(spec, ctx) {
    const btn = ctx.button(spec.initial.color, spec.initial.label, () => ctx.submit({ press: true }));
    btn.classList.add("signal-button");
    btn.dataset.id = "signal";
    ctx.area.append(btn);
    for (const phase of spec.phases) {
      ctx.at(phase.at, () => {
        ctx.recolor(btn, phase.color);
        btn.textContent = phase.label;
        btn.classList.remove("flip");
        void btn.offsetWidth;
        btn.classList.add("flip");
        ctx.sfx.signal();
      });
    }
  }
};
