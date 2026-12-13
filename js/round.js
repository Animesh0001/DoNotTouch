// Runs one round on screen: renders the challenge spec, drives the synchronised timer,
// applies the player's Chaos modifier visuals and forwards the raw answer to whoever
// judges it (always the server). It never decides correctness.
import { FAKE_ORDERS } from "../shared/modifiers.js";
import { seededRng } from "../shared/rng.js";
import { getRenderer } from "./challenges/index.js";
import { sfx } from "./sfx.js";
import * as hud from "./ui/hud.js";

const COLOR_CLASSES = ["red", "blue", "green", "yellow"];

/**
 * @param {object} o
 * @param {{roundId:string, spec:object, startsAt:number, deadline:number, answerAt?:number, modifier?:object|null}} o.round
 *        startsAt / answerAt / deadline are on the `clock` timeline (server time).
 * @param {() => number} o.clock
 * @param {boolean} [o.interactive]
 * @param {(answer:object, clientElapsedMs:number) => Promise<object|null>|object|null} o.onSubmit
 *        Resolves with { correct, reason, points } to show, or null to show nothing yet.
 * @param {() => void} [o.onExpire]  called once when the local timer hits zero unanswered
 */
export function runRound({ round, clock, interactive = true, onSubmit, onExpire }) {
  const area = document.getElementById("actionArea");
  const timers = new Set();
  const { spec, modifier } = round;
  let locked = !interactive;
  let destroyed = false;
  let lastTickSecond = null;
  const totalMs = Math.max(1, round.deadline - round.startsAt);
  // Before this moment the player may be memorising something: chaos visuals wait for it.
  const openMs = Math.max(0, Number.isFinite(round.answerAt) ? round.answerAt - round.startsAt : 0);
  const elapsed = () => clock() - round.startsAt;

  area.textContent = "";
  area.className = "action-area";
  hud.setText(spec.text);
  hud.clearStamp();
  hud.feedback(interactive ? "WAITING FOR YOUR MOVE…" : "SPECTATING THIS ROUND…");
  hud.setModifierTag(modifier || null);

  const later = (fn, ms) => {
    const t = setTimeout(() => {
      timers.delete(t);
      if (!destroyed) fn();
    }, Math.max(0, ms));
    timers.add(t);
    return t;
  };

  function disableAll() {
    area.querySelectorAll("button").forEach((b) => { b.disabled = true; });
  }

  const ctx = {
    area,
    spec,
    interactive,
    sfx,
    elapsed,
    isLocked: () => locked,
    /** Run fn at `ms` after the round start. Past moments run immediately unless skipIfPast. */
    at(ms, fn, { skipIfPast = false } = {}) {
      const delay = ms - elapsed();
      if (delay <= 0) {
        if (!skipIfPast || delay > -120) fn();
        return;
      }
      later(fn, delay);
    },
    button(color, label, handler) {
      const el = document.createElement("button");
      el.type = "button";
      el.className = `game-action ${color}`;
      el.textContent = label;
      el.disabled = locked;
      el.addEventListener("click", () => { if (!locked) handler(); });
      return el;
    },
    recolor(el, color) {
      el.classList.remove(...COLOR_CLASSES);
      el.classList.add(color);
    },
    distract(d) {
      const layer = hud.chaosLayer();
      if (d.kind === "shake") {
        hud.panel().classList.remove("shake");
        void hud.panel().offsetWidth;
        hud.panel().classList.add("shake");
      } else if (d.kind === "flash") {
        const f = document.createElement("div");
        f.className = "chaos-flash";
        layer.append(f);
        later(() => f.remove(), 450);
      } else if (d.kind === "shout") {
        const s = document.createElement("div");
        s.className = "chaos-shout";
        s.textContent = d.text;
        layer.append(s);
        later(() => s.remove(), 1100);
      }
    },
    submit(answer) {
      if (locked || destroyed) return false;
      locked = true;
      disableAll();
      sfx.click();
      hud.feedback("LOCKED IN…", "pending");
      const clientElapsedMs = Math.max(0, Math.round(elapsed()));
      Promise.resolve(onSubmit(answer, clientElapsedMs))
        .then((result) => { if (result && !destroyed) showResult(result); })
        .catch(() => { if (!destroyed) hud.feedback("COULDN'T REACH THE SERVER. WAITING…", "bad"); });
      return true;
    }
  };

  // ---------- chaos modifier visuals (presentation only) ----------
  if (modifier) {
    const rng = seededRng(modifier.seed);
    if (modifier.id === "mirror") area.classList.add("mod-mirror");
    if (modifier.id === "static") {
      hud.panel().classList.add("mod-static");
      const noise = document.createElement("div");
      noise.className = "chaos-static";
      hud.chaosLayer().append(noise);
      const glitchEvery = 900 + Math.floor(rng() * 700);
      for (let t = Math.max(600, openMs + 300); t < totalMs; t += glitchEvery) ctx.at(t, () => ctx.distract({ kind: rng() < 0.5 ? "shake" : "flash" }), { skipIfPast: true });
    }
    if (modifier.id === "fake") {
      const earliest = Math.max(Math.round(totalMs * 0.12), openMs + 200);
      const latest = totalMs - 2200;
      const at = Math.round(earliest + rng() * Math.max(0, Math.min(totalMs * 0.4, latest - earliest)));
      const text = FAKE_ORDERS[Math.floor(rng() * FAKE_ORDERS.length)];
      if (at <= latest) ctx.at(at, () => {
        const banner = document.createElement("div");
        banner.className = "chaos-order";
        const tag = document.createElement("small");
        tag.textContent = "⚠ INCOMING ORDER";
        const b = document.createElement("b");
        b.textContent = text;
        banner.append(tag, b);
        hud.chaosLayer().append(banner);
        sfx.signal();
        later(() => banner.remove(), 1700);
      }, { skipIfPast: true });
    }
  }

  // ---------- render ----------
  if (spec.banner) {
    // Information to carry into a later round (e.g. the Mentalist vault code).
    const banner = document.createElement("div");
    banner.className = "memory-banner";
    const label = document.createElement("small");
    label.textContent = spec.banner.label;
    const value = document.createElement("b");
    value.textContent = spec.banner.value;
    const note = document.createElement("span");
    note.textContent = spec.banner.note;
    banner.append(label, value, note);
    area.append(banner);
  }
  const renderer = getRenderer(spec.ui);
  const teardown = renderer.render(spec, ctx);

  // ---------- synchronised timer ----------
  function tick() {
    const remaining = round.deadline - clock();
    hud.paintTimer(remaining, totalMs);
    if (!locked && remaining > 0 && remaining <= 3000) {
      const sec = Math.ceil(remaining / 1000);
      if (sec !== lastTickSecond) {
        lastTickSecond = sec;
        sfx.tick();
      }
    }
    if (remaining <= 0) {
      clearInterval(interval);
      if (!locked) {
        locked = true;
        disableAll();
        onExpire?.();
      }
    }
  }
  const interval = setInterval(tick, 100);
  tick();

  function showResult({ correct, reason, points = 0, timedOut = false }) {
    locked = true;
    disableAll();
    if (correct) {
      hud.feedback(points ? `${reason} +${points} POINTS` : reason, "good");
      hud.stamp(points ? `+${points}` : "CLEARED", "good");
      sfx.correct();
    } else {
      hud.feedback(timedOut && !reason ? "TIME'S UP." : reason, "bad");
      hud.stamp("−1 LIFE", "bad");
      hud.loseLifeFlash();
      sfx.wrong();
    }
  }

  return {
    showResult,
    lock() {
      locked = true;
      disableAll();
      clearInterval(interval);
    },
    destroy() {
      destroyed = true;
      clearInterval(interval);
      for (const t of timers) clearTimeout(t);
      timers.clear();
      if (typeof teardown === "function") teardown();
      area.classList.remove("mod-mirror");
      hud.panel().classList.remove("mod-static", "shake");
      hud.chaosLayer().textContent = "";
    }
  };
}
