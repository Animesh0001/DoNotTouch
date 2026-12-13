// Authoritative match engine for solo and multiplayer. Owns the clock, the difficulty
// (lives, time limit, level set), challenge generation, answer keys, validation, scoring,
// lives, eliminations and the match memory used by cross-round challenges. Clients only
// receive public challenge specs and send raw answers; every result is computed here.
import { DEFAULT_DIFFICULTY, getDifficulty } from "../../shared/difficulties.js";
import { buildRound, getLevel, levelCount, levelMeta, maxSurvivalRounds, overtimeLevels } from "../../shared/levels.js";
import { MODES } from "../../shared/modes.js";
import { MODIFIERS, modifiedDeadline, pickModifier } from "../../shared/modifiers.js";
import { pick, randInt, randomId } from "../../shared/rng.js";
import { pointsFor } from "../../shared/scoring.js";
import { rankPlayers } from "./ranking.js";

export const DEFAULT_TIMINGS = {
  countdownMs: 3200, // 3-2-1 before the first round
  introMs: 1900, // level transition card
  introLongMs: 3800, // transition card that also explains a new mechanic
  chaosIntroMs: 3000, // minimum card time in Chaos so players can read their modifier
  revealMs: 3000, // results between rounds
  latencyGraceMs: 350 // answers sent before the deadline may arrive this much later
};

// Solo runs use classic rules for a single player; not offered as a multiplayer mode.
export const SOLO_MODE = Object.freeze({ id: "solo", name: "SOLO", short: "SOLO", elimination: false, modifiers: false, overtime: false });

const err = (error) => ({ ok: false, error });

export class GameSession {
  /**
   * @param {object} o
   * @param {string} o.mode           classic | survival | chaos | solo
   * @param {string} [o.difficulty]   easy | avg | mentalist
   * @param {{id:string,name:string}[]} o.players
   * @param {() => number} o.rng
   * @param {() => number} [o.now]
   * @param {Partial<typeof DEFAULT_TIMINGS>} [o.timings]
   * @param {number[]} [o.levels]     level numbers to play (defaults to the whole set)
   * @param {object} o.hooks          emitAll(event,data), emitEach(event, playerId => data),
   *                                  isConnected(id), latencyOf(id), onFinish(summary),
   *                                  onLevelReached?(levelNumber)
   */
  constructor({ mode, difficulty = DEFAULT_DIFFICULTY, players, rng, now = Date.now, timings = {}, levels = null, hooks }) {
    if (mode === SOLO_MODE.id) this.mode = SOLO_MODE;
    else if (MODES[mode]) this.mode = MODES[mode];
    else throw new Error(`Unknown mode ${mode}`);
    this.difficulty = getDifficulty(difficulty);
    this.rng = rng;
    this.now = now;
    this.timings = { ...DEFAULT_TIMINGS, ...timings };
    const count = levelCount(this.difficulty.id);
    const plan = (levels || []).filter((n) => Number.isInteger(n) && n >= 1 && n <= count);
    this.levelPlan = plan.length ? plan : Array.from({ length: count }, (_, i) => i + 1);
    this.hooks = hooks;
    this.players = new Map(players.map((p) => [p.id, {
      id: p.id, name: p.name, score: 0, lives: this.difficulty.lives, alive: true, left: false,
      correct: 0, mistakes: 0, eliminatedRound: null, bestReactionMs: null, lastModifier: null
    }]));
    this.status = "idle";
    this.roundIndex = -1;
    this.round = null;
    this.lastReveal = null;
    this.seenIntros = new Set();
    this.memory = {}; // facts from earlier rounds (e.g. the Mentalist vault code)
    this.timers = new Set();
    this.startsAt = null;
    this.summary = null;
  }

  // ---------- lifecycle ----------

  difficultyInfo() {
    const d = this.difficulty;
    return { id: d.id, name: d.name, short: d.short, lives: d.lives, seconds: d.seconds, levels: d.levels };
  }

  start() {
    this.status = "countdown";
    this.startsAt = this.now() + this.timings.countdownMs;
    this.hooks.emitAll("game:start", {
      mode: this.mode.id,
      difficulty: this.difficultyInfo(),
      startsAt: this.startsAt,
      totalRounds: this.totalRounds(),
      plan: this.planInfo(),
      players: this.scoreboard()
    });
    this.schedule(() => this.nextRound(), this.timings.countdownMs);
  }

  dispose() {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    this.status = this.status === "finished" ? "finished" : "aborted";
  }

  schedule(fn, ms) {
    const t = setTimeout(() => {
      this.timers.delete(t);
      fn();
    }, Math.max(0, ms));
    this.timers.add(t);
    return t;
  }

  /** Total rounds, or null when open-ended (Last One Standing overtime). */
  totalRounds() {
    return this.mode.overtime ? null : this.levelPlan.length;
  }

  /** Planned level numbers and names, for the client's progress bar. */
  planInfo() {
    return this.levelPlan.map((n) => ({ number: n, name: getLevel(this.difficulty.id, n).text.type }));
  }

  levelFor(index) {
    if (index < this.levelPlan.length) return { number: this.levelPlan[index], ramp: 0, overtime: false };
    // Overtime: the difficulty's hardest levels, getting a little harder every 3 rounds.
    const over = index - this.levelPlan.length;
    return { number: pick(this.rng, overtimeLevels(this.difficulty.id)), ramp: 1 + Math.floor(over / 3), overtime: true };
  }

  alivePlayers() {
    return [...this.players.values()].filter((p) => p.alive && !p.left);
  }

  isOver() {
    const alive = this.alivePlayers().length;
    if (alive === 0) return true;
    if (this.mode.elimination) return alive <= 1 || this.roundIndex + 1 >= maxSurvivalRounds(this.difficulty.id);
    return this.roundIndex + 1 >= this.levelPlan.length;
  }

  // ---------- rounds ----------

  nextRound() {
    if (this.status === "finished" || this.status === "aborted") return;
    if (this.roundIndex >= 0 && this.isOver()) return this.finish();
    this.roundIndex += 1;
    const { number, ramp, overtime } = this.levelFor(this.roundIndex);
    const level = getLevel(this.difficulty.id, number);
    const generated = buildRound(level, { rng: this.rng, ramp, memory: this.memory });
    if (generated.remember) Object.assign(this.memory, generated.remember);
    const intro = level.intro && !this.seenIntros.has(level.id) ? level.intro : null;
    if (intro) this.seenIntros.add(level.id);
    let introMs = intro ? this.timings.introLongMs : this.timings.introMs;
    if (this.mode.modifiers) introMs = Math.max(introMs, this.timings.chaosIntroMs);
    const startsAt = this.now() + introMs;

    const participants = new Map();
    for (const p of this.alivePlayers()) {
      const modifier = this.mode.modifiers ? pickModifier(this.rng, p.lastModifier) : null;
      p.lastModifier = modifier;
      participants.set(p.id, {
        modifier,
        seed: randInt(this.rng, 1, 2 ** 31 - 1),
        deadline: modifiedDeadline({ modifierId: modifier, startsAt, durationMs: generated.durationMs, minWindowMs: generated.minWindowMs })
      });
    }
    const baseDeadline = startsAt + generated.durationMs;
    const lastDeadline = Math.max(baseDeadline, ...[...participants.values()].map((x) => x.deadline));
    this.round = {
      id: randomId(this.rng, 12),
      index: this.roundIndex,
      level,
      meta: { ...levelMeta(level), overtime, ramp },
      intro,
      generated,
      startsAt,
      baseDeadline,
      participants,
      results: new Map(),
      closed: false,
      closeTimer: null
    };
    this.status = "round";
    if (!overtime) this.hooks.onLevelReached?.(number);
    this.hooks.emitEach("game:round", (playerId) => this.roundPayload(playerId));
    this.round.closeTimer = this.schedule(() => this.closeRound(), lastDeadline + this.timings.latencyGraceMs - this.now());
  }

  roundPayload(playerId) {
    const r = this.round;
    if (!r) return null;
    const participant = r.participants.get(playerId);
    return {
      roundId: r.id,
      index: r.index,
      totalRounds: this.totalRounds(),
      difficulty: this.difficulty.id,
      level: { ...r.meta, intro: r.intro },
      spec: r.generated.spec,
      startsAt: r.startsAt,
      answerAt: r.startsAt + r.generated.minWindowMs,
      timeLimitMs: r.generated.durationMs,
      deadline: participant ? participant.deadline : r.baseDeadline,
      modifier: participant?.modifier ? { ...MODIFIERS[participant.modifier], seed: participant.seed } : null,
      spectating: !participant,
      serverNow: this.now()
    };
  }

  /**
   * Validates and records one answer. Returns the ack sent back to that player only.
   * @param {string} playerId
   * @param {{roundId:string, answer:object, clientElapsedMs:number}} data
   */
  submit(playerId, data, receivedAt = this.now()) {
    const r = this.round;
    if (this.status !== "round" || !r || r.closed || data.roundId !== r.id) return err("ROUND_CLOSED");
    const participant = r.participants.get(playerId);
    if (!participant) return err("ELIMINATED");
    if (r.results.has(playerId)) return err("DUPLICATE");
    if (receivedAt < r.startsAt) return err("NOT_STARTED");
    if (receivedAt > participant.deadline + this.timings.latencyGraceMs) return err("LATE");

    const elapsedMs = receivedAt - r.startsAt;
    const clientElapsedMs = Number.isFinite(data.clientElapsedMs) ? data.clientElapsedMs : null;
    const { challenge, key, spec } = r.generated;
    const v = challenge.validate({ key, spec, submission: data.answer, elapsedMs, clientElapsedMs, latencyMs: this.hooks.latencyOf(playerId) });
    if (!v.valid) return err("INVALID_ANSWER");

    const remainingMs = Math.max(0, participant.deadline - Math.min(receivedAt, participant.deadline));
    const points = pointsFor({ correct: v.correct, base: this.difficulty.points, remainingMs, bonus: v.bonus });
    r.results.set(playerId, { correct: v.correct, reason: v.reason, points, timedOut: false, reactionMs: v.reactionMs ?? null });
    this.hooks.emitAll("game:submitted", { roundId: r.id, playerId });
    if (this.everyoneAnswered()) this.schedule(() => this.closeRound(), 0);
    return { ok: true, correct: v.correct, reason: v.reason, points };
  }

  everyoneAnswered() {
    const r = this.round;
    if (!r || r.closed) return false;
    let connected = 0;
    for (const id of r.participants.keys()) {
      const p = this.players.get(id);
      if (!p || p.left || !this.hooks.isConnected(id)) continue;
      connected += 1;
      if (!r.results.has(id)) return false;
    }
    return connected > 0;
  }

  closeRound() {
    const r = this.round;
    if (!r || r.closed) return;
    r.closed = true;
    if (r.closeTimer) {
      clearTimeout(r.closeTimer);
      this.timers.delete(r.closeTimer);
    }
    const { challenge, key, spec } = r.generated;
    for (const id of r.participants.keys()) {
      if (r.results.has(id)) continue;
      const t = challenge.timeout({ key, spec });
      r.results.set(id, { correct: t.correct, reason: t.reason, points: pointsFor({ correct: t.correct, base: this.difficulty.points, remainingMs: 0 }), timedOut: true, reactionMs: null });
    }

    const eliminated = [];
    const lifeLost = [];
    for (const [id, res] of r.results) {
      const p = this.players.get(id);
      if (!p || p.left) continue;
      if (res.correct) {
        p.score += res.points;
        p.correct += 1;
        if (Number.isFinite(res.reactionMs)) p.bestReactionMs = p.bestReactionMs == null ? res.reactionMs : Math.min(p.bestReactionMs, res.reactionMs);
      } else {
        p.lives = Math.max(0, p.lives - 1);
        p.mistakes += 1;
        lifeLost.push(p.id);
        if (p.lives === 0 && p.alive) {
          p.alive = false;
          p.eliminatedRound = r.index;
          eliminated.push({ id: p.id, name: p.name });
        }
      }
    }

    this.status = "reveal";
    const results = {};
    for (const [id, res] of r.results) results[id] = { correct: res.correct, reason: res.reason, points: res.points, timedOut: res.timedOut };
    const over = this.isOver();
    this.lastReveal = {
      roundId: r.id,
      index: r.index,
      level: { ...r.meta, intro: null },
      solution: challenge.solution({ key, spec }),
      results,
      lifeLost,
      eliminated,
      knockout: this.mode.elimination ? "ELIMINATED" : "KNOCKED OUT",
      players: this.scoreboard(),
      final: over,
      nextAt: this.now() + this.timings.revealMs
    };
    this.hooks.emitAll("game:reveal", this.lastReveal);
    if (over) this.schedule(() => this.finish(), this.timings.revealMs);
    else this.schedule(() => this.nextRound(), this.timings.revealMs);
  }

  finish() {
    if (this.status === "finished") return;
    this.status = "finished";
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    const { rankings, winnerIds } = rankPlayers(this.mode.id, this.players.values());
    const completed = this.alivePlayers().length > 0 && this.roundIndex + 1 >= this.levelPlan.length;
    this.summary = {
      mode: this.mode.id,
      difficulty: this.difficultyInfo(),
      rounds: this.roundIndex + 1,
      totalLevels: this.levelPlan.length,
      completed,
      rankings,
      winnerIds,
      finishedAt: this.now()
    };
    this.hooks.emitAll("game:over", this.summary);
    this.hooks.onFinish?.(this.summary);
  }

  // ---------- membership ----------

  /** Called when a player's socket drops. They keep their place and can reconnect. */
  handleDisconnect() {
    if (this.status === "round" && this.everyoneAnswered()) this.schedule(() => this.closeRound(), 0);
  }

  /** Called when a player leaves the room for good mid-match (forfeit). */
  removePlayer(playerId) {
    const p = this.players.get(playerId);
    if (!p || p.left) return;
    p.left = true;
    if (p.alive) {
      p.alive = false;
      p.eliminatedRound = Math.max(0, this.roundIndex);
    }
    this.round?.participants.delete(playerId);
    if (this.status === "round" && (this.everyoneAnswered() || this.alivePlayers().length === 0)) this.schedule(() => this.closeRound(), 0);
    else if (this.status === "reveal" && this.isOver()) this.schedule(() => this.finish(), this.timings.revealMs);
  }

  // ---------- views ----------

  scoreboard() {
    const r = this.round && !this.round.closed ? this.round : null;
    return [...this.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
      score: p.score,
      lives: p.lives,
      maxLives: this.difficulty.lives,
      alive: p.alive,
      left: p.left,
      correct: p.correct,
      mistakes: p.mistakes,
      answered: r ? r.results.has(p.id) : false,
      modifier: r?.participants.get(p.id)?.modifier ?? null
    }));
  }

  /** Everything a (re)connecting player needs to rebuild their screen. */
  snapshot(playerId) {
    const r = this.round;
    const mine = r?.results.get(playerId);
    return {
      mode: this.mode.id,
      difficulty: this.difficultyInfo(),
      status: this.status,
      startsAt: this.startsAt,
      totalRounds: this.totalRounds(),
      plan: this.planInfo(),
      players: this.scoreboard(),
      round: this.status === "round" && r && !r.closed ? this.roundPayload(playerId) : null,
      yourResult: this.status === "round" && mine ? { correct: mine.correct, reason: mine.reason, points: mine.points } : null,
      reveal: this.status === "reveal" ? this.lastReveal : null,
      summary: this.status === "finished" ? this.summary : null,
      serverNow: this.now()
    };
  }
}
