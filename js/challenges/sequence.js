// Renders Memory Trap and Final Chaos specs: flash a colour sequence, hide it, then
// collect the player's input. Final Chaos adds an order rule, a GO gate with decoys and
// distractions. The renderer only records presses; the validator decides correctness.
import { setInstruction } from "../ui/hud.js";

export default {
  ui: "sequence",
  render(spec, ctx) {
    const wrap = document.createElement("div");
    wrap.className = "sequence-wrap";
    const status = document.createElement("div");
    status.className = "seq-status";
    status.textContent = "GET READY…";
    const gate = document.createElement("div");
    gate.className = "seq-gate";
    gate.hidden = !spec.gate;
    gate.textContent = "WAIT";
    const pads = document.createElement("div");
    pads.className = "seq-pads";
    const dots = document.createElement("div");
    dots.className = "seq-dots";
    const length = spec.sequence.length;
    for (let i = 0; i < length; i += 1) dots.append(document.createElement("i"));
    wrap.append(status, gate, pads, dots);
    ctx.area.append(wrap);

    const entered = [];
    let firstInputMs = null;
    let open = false;
    const padEls = new Map();
    for (const color of spec.colors) {
      const pad = ctx.button(color, color.toUpperCase(), () => press(color));
      pad.classList.add("seq-pad");
      pad.dataset.color = color;
      pad.disabled = true;
      padEls.set(color, pad);
      pads.append(pad);
    }

    const setEnabled = (on) => padEls.forEach((p) => { p.disabled = !on || ctx.isLocked(); });
    const flash = (color, ms) => {
      const pad = padEls.get(color);
      pad.classList.add("lit");
      setTimeout(() => pad.classList.remove("lit"), ms);
    };

    function press(color) {
      if (!open || ctx.isLocked()) return;
      if (firstInputMs === null) firstInputMs = Math.round(ctx.elapsed());
      entered.push(color);
      dots.children[entered.length - 1]?.classList.add("on");
      flash(color, 160);
      ctx.sfx.click();
      const early = spec.gate && ctx.elapsed() < spec.gate.signalAt;
      if (early || entered.length === length) ctx.submit({ sequence: [...entered], firstInputMs });
    }

    ctx.at(spec.showAt, () => { status.textContent = "WATCH CLOSELY…"; wrap.classList.add("watching"); });
    spec.sequence.forEach((color, i) => {
      ctx.at(spec.showAt + i * spec.stepMs, () => { flash(color, Math.round(spec.stepMs * 0.72)); ctx.sfx.tick(); }, { skipIfPast: true });
    });
    ctx.at(spec.hideAt, () => {
      wrap.classList.remove("watching");
      open = true;
      setEnabled(true);
      if (spec.gate) {
        setInstruction(spec.rule.title, spec.rule.highlight);
        status.textContent = "WAIT FOR THE GREEN GO.";
        gate.textContent = "WAIT";
      } else {
        status.textContent = `${spec.rule.title} ${spec.rule.highlight}`;
        ctx.sfx.go();
      }
    });

    if (spec.gate) {
      for (const d of spec.gate.decoys) {
        ctx.at(d.at, () => { gate.dataset.color = d.color; gate.textContent = d.label; ctx.sfx.signal(); }, { skipIfPast: true });
      }
      ctx.at(spec.gate.signalAt, () => {
        gate.dataset.color = "green";
        gate.textContent = "GO";
        gate.classList.add("live");
        status.textContent = "ENTER IT NOW.";
        ctx.sfx.go();
      });
      for (const d of spec.distractions) {
        ctx.at(d.at, () => ctx.distract(d), { skipIfPast: true });
      }
    }
  }
};
