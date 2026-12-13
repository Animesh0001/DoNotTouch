// Room lifecycle: create/join/rejoin/leave, host controls, ready state, disconnect
// handling, host migration and cleanup. Every mutation goes through here; clients can only
// request changes, never write room state directly.
import { randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { DEFAULT_DIFFICULTY, getDifficulty, isDifficulty } from "../../shared/difficulties.js";
import { DEFAULT_MODE, MODES } from "../../shared/modes.js";
import {
  AVATAR_COLORS, initialsOf, MAX_PLAYERS, MIN_PLAYERS, normalizeRoomCode, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, sanitizeName
} from "../../shared/protocol.js";
import { GameSession, SOLO_MODE } from "../game/GameSession.js";
import { readUnlocks, writeUnlocks } from "../security/unlock.js";

const err = (error) => ({ ok: false, error });
const cryptoRng = () => randomInt(0, 2 ** 32) / 2 ** 32;

function sameToken(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

export class RoomManager {
  /**
   * @param {object} o
   * @param {import("socket.io").Server} o.io
   * @param {ReturnType<import("../config.js").loadConfig>} o.config
   * @param {object} [o.gameOptions] passed to GameSession (timings, levels) — used by tests
   * @param {(level:string, msg:string, extra?:object) => void} [o.log]
   */
  constructor({ io, config, gameOptions = {}, log = () => {}, now = Date.now, rng = cryptoRng }) {
    this.io = io;
    this.config = config;
    this.gameOptions = gameOptions;
    this.log = log;
    this.now = now;
    this.rng = rng;
    this.rooms = new Map();
    this.membership = new Map(); // socket.id -> { code, playerId }
  }

  // ---------- helpers ----------

  generateCode() {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      let code = "";
      for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
      if (!this.rooms.has(code)) return code;
    }
    throw new Error("Could not allocate a room code");
  }

  newPlayer(name, socket, room) {
    const used = new Set([...room.players.values()].map((p) => p.color));
    const color = AVATAR_COLORS.find((c) => !used.has(c)) || AVATAR_COLORS[room.players.size % AVATAR_COLORS.length];
    return {
      id: randomBytes(6).toString("hex"),
      token: randomBytes(24).toString("hex"),
      name,
      color,
      ready: false,
      connected: true,
      socketId: socket.id,
      joinedAt: this.now(),
      removeTimer: null
    };
  }

  context(socket) {
    const m = this.membership.get(socket.id);
    if (!m) return null;
    const room = this.rooms.get(m.code);
    const player = room?.players.get(m.playerId);
    if (!room || !player || player.socketId !== socket.id) return null;
    return { room, player };
  }

  nameTaken(room, name, exceptId = null) {
    const lower = name.toLocaleLowerCase();
    return [...room.players.values()].some((p) => p.id !== exceptId && p.name.toLocaleLowerCase() === lower);
  }

  connectedPlayers(room) {
    return [...room.players.values()].filter((p) => p.connected);
  }

  attach(socket, room, player) {
    player.socketId = socket.id;
    player.connected = true;
    clearTimeout(player.removeTimer);
    player.removeTimer = null;
    this.membership.set(socket.id, { code: room.code, playerId: player.id });
    socket.join(room.code);
    clearTimeout(room.emptyTimer);
    room.emptyTimer = null;
    room.lastActivity = this.now();
  }

  emitToPlayer(room, playerId, event, data) {
    const p = room.players.get(playerId);
    if (p?.connected && p.socketId) this.io.to(p.socketId).emit(event, data);
  }

  // ---------- views ----------

  startBlocker(room) {
    if (room.status !== "lobby") return "BAD_STATE";
    const connected = this.connectedPlayers(room);
    if (connected.length < MIN_PLAYERS) return "NOT_ENOUGH_PLAYERS";
    if (connected.some((p) => p.id !== room.hostId && !p.ready)) return "NOT_READY";
    return null;
  }

  publicState(room) {
    const blocker = this.startBlocker(room);
    return {
      code: room.code,
      hostId: room.hostId,
      mode: room.mode,
      difficulty: room.difficulty,
      solo: Boolean(room.solo),
      status: room.status,
      minPlayers: MIN_PLAYERS,
      maxPlayers: MAX_PLAYERS,
      canStart: blocker === null,
      startBlocker: blocker,
      players: [...room.players.values()]
        .sort((a, b) => a.joinedAt - b.joinedAt)
        .map((p) => ({
          id: p.id,
          name: p.name,
          initials: initialsOf(p.name),
          color: p.color,
          isHost: p.id === room.hostId,
          ready: p.id === room.hostId || p.ready,
          connected: p.connected,
          inGame: Boolean(room.game?.players.has(p.id))
        })),
      lastResults: room.lastResults
    };
  }

  broadcast(room) {
    this.io.to(room.code).emit("room:state", this.publicState(room));
  }

  // ---------- room actions ----------

  create(socket, { name }) {
    const clean = sanitizeName(name);
    if (!clean) return err("INVALID_NAME");
    if (this.rooms.size >= this.config.maxRooms) return err("SERVER_BUSY");
    this.leave(socket, { silent: true });
    const code = this.generateCode();
    const room = {
      code,
      hostId: null,
      mode: DEFAULT_MODE,
      difficulty: DEFAULT_DIFFICULTY,
      solo: false,
      status: "lobby",
      players: new Map(),
      kickedTokens: new Set(),
      game: null,
      lastResults: null,
      createdAt: this.now(),
      lastActivity: this.now(),
      hostTimer: null,
      emptyTimer: null
    };
    const player = this.newPlayer(clean, socket, room);
    room.players.set(player.id, player);
    room.hostId = player.id;
    this.rooms.set(code, room);
    this.attach(socket, room, player);
    this.log("info", "room created", { code });
    this.broadcast(room);
    return { ok: true, code, playerId: player.id, token: player.token, room: this.publicState(room) };
  }

  join(socket, { code, name }) {
    const clean = sanitizeName(name);
    if (!clean) return err("INVALID_NAME");
    const roomCode = normalizeRoomCode(code);
    if (!roomCode) return err("INVALID_CODE");
    const room = this.rooms.get(roomCode);
    if (!room || room.solo) return err("ROOM_NOT_FOUND");
    if (room.status !== "lobby") return err("GAME_IN_PROGRESS");
    if (room.players.size >= MAX_PLAYERS) return err("ROOM_FULL");
    if (this.nameTaken(room, clean)) return err("NAME_TAKEN");
    this.leave(socket, { silent: true });
    const player = this.newPlayer(clean, socket, room);
    room.players.set(player.id, player);
    this.attach(socket, room, player);
    this.log("info", "player joined", { code: room.code, players: room.players.size });
    this.broadcast(room);
    return { ok: true, code: room.code, playerId: player.id, token: player.token, room: this.publicState(room) };
  }

  /** Reconnect with the secret seat token issued at create/join. Never creates a duplicate. */
  rejoin(socket, { code, token }) {
    const roomCode = normalizeRoomCode(code);
    if (!roomCode || typeof token !== "string") return err("BAD_REQUEST");
    // (Solo rooms can be rejoined with their seat token too, e.g. after a network blip.)
    const room = this.rooms.get(roomCode);
    if (!room) return err("ROOM_NOT_FOUND");
    if ([...room.kickedTokens].some((t) => sameToken(t, token))) return err("KICKED");
    const player = [...room.players.values()].find((p) => sameToken(p.token, token));
    if (!player) return err("SESSION_EXPIRED");

    // Same seat open in another tab/socket: that socket loses the seat.
    if (player.socketId && player.socketId !== socket.id) {
      const old = this.io.sockets.sockets.get(player.socketId);
      this.membership.delete(player.socketId);
      if (old) {
        old.leave(room.code);
        old.emit("room:replaced", {});
      }
    }
    const current = this.membership.get(socket.id);
    if (current && (current.code !== room.code || current.playerId !== player.id)) this.leave(socket, { silent: true });

    this.attach(socket, room, player);
    if (room.hostId === player.id) {
      clearTimeout(room.hostTimer);
      room.hostTimer = null;
    }
    this.log("info", "player rejoined", { code: room.code });
    this.broadcast(room);
    return {
      ok: true,
      code: room.code,
      playerId: player.id,
      token: player.token,
      room: this.publicState(room),
      game: room.game ? room.game.snapshot(player.id) : null
    };
  }

  leave(socket, { silent = false } = {}) {
    const m = this.membership.get(socket.id);
    if (!m) return silent ? null : err("NOT_IN_ROOM");
    this.membership.delete(socket.id);
    socket.leave(m.code);
    const room = this.rooms.get(m.code);
    if (room?.players.get(m.playerId)?.socketId === socket.id) this.removePlayer(room, m.playerId, "left");
    return { ok: true };
  }

  removePlayer(room, playerId, reason) {
    const player = room.players.get(playerId);
    if (!player) return;
    clearTimeout(player.removeTimer);
    room.players.delete(playerId);
    if (player.socketId) this.membership.delete(player.socketId);
    room.game?.removePlayer(playerId);
    this.log("info", "player removed", { code: room.code, reason });
    if (room.players.size === 0) return this.deleteRoom(room);
    if (room.hostId === playerId) this.migrateHost(room);
    this.checkEmpty(room);
    this.broadcast(room);
  }

  migrateHost(room) {
    clearTimeout(room.hostTimer);
    room.hostTimer = null;
    const candidates = [...room.players.values()].sort((a, b) => a.joinedAt - b.joinedAt);
    const next = candidates.find((p) => p.connected) || candidates[0];
    if (!next) return;
    room.hostId = next.id;
    this.log("info", "host migrated", { code: room.code });
    this.io.to(room.code).emit("room:host", { hostId: next.id, name: next.name });
  }

  deleteRoom(room, { silent = false } = {}) {
    room.game?.dispose();
    clearTimeout(room.hostTimer);
    clearTimeout(room.emptyTimer);
    for (const p of room.players.values()) {
      clearTimeout(p.removeTimer);
      if (p.socketId) this.membership.delete(p.socketId);
    }
    if (!silent) this.io.to(room.code).emit("room:closed", {});
    this.io.in(room.code).socketsLeave(room.code);
    this.rooms.delete(room.code);
    this.log("info", "room deleted", { code: room.code });
  }

  /** Starts the abandoned-room timer when nobody is connected. */
  checkEmpty(room) {
    if (this.connectedPlayers(room).length > 0 || room.emptyTimer) return;
    room.emptyTimer = setTimeout(() => {
      if (this.rooms.get(room.code) === room && this.connectedPlayers(room).length === 0) this.deleteRoom(room);
    }, this.config.emptyRoomTtlMs);
  }

  scheduleLobbyRemoval(room, player) {
    clearTimeout(player.removeTimer);
    player.removeTimer = setTimeout(() => {
      if (room.players.get(player.id) === player && !player.connected && room.status === "lobby") this.removePlayer(room, player.id, "timeout");
    }, this.config.lobbyGraceMs);
  }

  disconnect(socket) {
    const m = this.membership.get(socket.id);
    this.membership.delete(socket.id);
    if (!m) return;
    const room = this.rooms.get(m.code);
    const player = room?.players.get(m.playerId);
    if (!room || !player || player.socketId !== socket.id) return;
    player.connected = false;
    player.socketId = null;
    this.log("info", "player disconnected", { code: room.code });
    if (room.status === "lobby") this.scheduleLobbyRemoval(room, player);
    if (room.hostId === player.id) {
      clearTimeout(room.hostTimer);
      room.hostTimer = setTimeout(() => {
        const host = room.players.get(room.hostId);
        if (this.rooms.get(room.code) === room && host && !host.connected) {
          this.migrateHost(room);
          this.broadcast(room);
        }
      }, this.config.hostGraceMs);
    }
    room.game?.handleDisconnect(player.id);
    this.checkEmpty(room);
    this.broadcast(room);
  }

  setReady(socket, { ready }) {
    const ctx = this.context(socket);
    if (!ctx) return err("NOT_IN_ROOM");
    if (ctx.room.status !== "lobby") return err("BAD_STATE");
    ctx.player.ready = Boolean(ready);
    this.broadcast(ctx.room);
    return { ok: true };
  }

  setMode(socket, { mode }) {
    const ctx = this.context(socket);
    if (!ctx) return err("NOT_IN_ROOM");
    if (ctx.room.hostId !== ctx.player.id) return err("NOT_HOST");
    if (ctx.room.status !== "lobby") return err("BAD_STATE");
    if (typeof mode !== "string" || !Object.hasOwn(MODES, mode)) return err("INVALID_MODE");
    ctx.room.mode = mode;
    this.broadcast(ctx.room);
    return { ok: true };
  }

  /** Host only, lobby only: the difficulty can never change during a match. */
  setDifficulty(socket, { difficulty }) {
    const ctx = this.context(socket);
    if (!ctx) return err("NOT_IN_ROOM");
    if (ctx.room.hostId !== ctx.player.id) return err("NOT_HOST");
    if (ctx.room.status !== "lobby") return err("BAD_STATE");
    if (!isDifficulty(difficulty)) return err("INVALID_DIFFICULTY");
    ctx.room.difficulty = difficulty;
    this.broadcast(ctx.room);
    return { ok: true };
  }

  kick(socket, { playerId }) {
    const ctx = this.context(socket);
    if (!ctx) return err("NOT_IN_ROOM");
    const { room, player } = ctx;
    if (room.hostId !== player.id) return err("NOT_HOST");
    if (room.status !== "lobby") return err("BAD_STATE");
    const target = typeof playerId === "string" ? room.players.get(playerId) : null;
    if (!target || target.id === player.id) return err("INVALID_PLAYER");
    room.kickedTokens.add(target.token);
    const targetSocket = target.socketId ? this.io.sockets.sockets.get(target.socketId) : null;
    if (targetSocket) {
      targetSocket.leave(room.code);
      targetSocket.emit("room:kicked", { code: room.code });
    }
    this.removePlayer(room, target.id, "kicked");
    return { ok: true };
  }

  start(socket) {
    const ctx = this.context(socket);
    if (!ctx) return err("NOT_IN_ROOM");
    const { room, player } = ctx;
    if (room.hostId !== player.id) return err("NOT_HOST");
    const blocker = this.startBlocker(room);
    if (blocker) return err(blocker);

    const players = this.connectedPlayers(room).sort((a, b) => a.joinedAt - b.joinedAt).map((p) => ({ id: p.id, name: p.name }));
    room.status = "playing";
    room.lastResults = null;
    for (const p of room.players.values()) clearTimeout(p.removeTimer);
    this.createSession(room, players);
    this.log("info", "game started", { code: room.code, mode: room.mode, difficulty: room.difficulty, players: players.length });
    this.broadcast(room);
    room.game.start();
    return { ok: true };
  }

  createSession(room, players, { levels = null, onLevelReached = null } = {}) {
    room.game = new GameSession({
      mode: room.solo ? SOLO_MODE.id : room.mode,
      difficulty: room.difficulty,
      players,
      rng: this.rng,
      now: this.now,
      ...this.gameOptions,
      ...(levels ? { levels } : {}),
      hooks: {
        emitAll: (event, data) => this.io.to(room.code).emit(event, data),
        emitEach: (event, build) => {
          for (const p of room.players.values()) if (p.connected) this.emitToPlayer(room, p.id, event, build(p.id));
        },
        isConnected: (id) => Boolean(room.players.get(id)?.connected),
        latencyOf: (id) => {
          const p = room.players.get(id);
          const s = p?.socketId ? this.io.sockets.sockets.get(p.socketId) : null;
          return s?.data.latencyMs ?? 150;
        },
        onFinish: (summary) => this.finishGame(room, summary),
        onLevelReached
      }
    });
  }

  /**
   * Starts a single-player run on the server (the server stays the authority in solo too).
   * A full run always starts at level 1. Passing `level` replays ONE level as practice, which
   * is only allowed if the signed unlock token proves the player has reached it.
   */
  soloStart(socket, { difficulty, level, unlockToken, name }) {
    if (!isDifficulty(difficulty)) return err("INVALID_DIFFICULTY");
    if (this.rooms.size >= this.config.maxRooms) return err("SERVER_BUSY");
    const progress = readUnlocks(this.config.unlockSecret, unlockToken);
    let levels = null;
    if (level !== undefined && level !== null) {
      if (!Number.isInteger(level) || level < 1 || level > getDifficulty(difficulty).levels) return err("BAD_REQUEST");
      if (level > progress[difficulty]) return err("LEVEL_LOCKED");
      levels = [level];
    }
    this.leave(socket, { silent: true });
    const code = this.generateCode();
    const room = {
      code,
      hostId: null,
      mode: SOLO_MODE.id,
      difficulty,
      solo: true,
      practice: Boolean(levels),
      status: "playing",
      players: new Map(),
      kickedTokens: new Set(),
      game: null,
      lastResults: null,
      createdAt: this.now(),
      lastActivity: this.now(),
      hostTimer: null,
      emptyTimer: null
    };
    const player = this.newPlayer(sanitizeName(name) || "YOU", socket, room);
    room.players.set(player.id, player);
    room.hostId = player.id;
    this.rooms.set(code, room);
    this.attach(socket, room, player);
    const onLevelReached = (n) => {
      if (n <= progress[difficulty]) return;
      progress[difficulty] = n;
      this.emitToPlayer(room, player.id, "solo:unlock", { progress: { ...progress }, token: writeUnlocks(this.config.unlockSecret, progress) });
    };
    this.createSession(room, [{ id: player.id, name: player.name }], { levels, onLevelReached });
    this.log("info", "solo run started", { difficulty, practice: room.practice });
    // Start after the ack is on the wire, so the client knows its seat before game:start.
    const game = room.game;
    setImmediate(() => { if (room.game === game && game.status === "idle") game.start(); });
    return {
      ok: true,
      code,
      playerId: player.id,
      token: player.token,
      progress: { ...progress },
      unlockToken: writeUnlocks(this.config.unlockSecret, progress),
      room: this.publicState(room)
    };
  }

  finishGame(room, summary) {
    if (this.rooms.get(room.code) !== room) return;
    if (room.solo) {
      // Solo rooms exist only for one run; the result was already sent with game:over.
      room.game = null;
      this.log("info", "solo run finished", { difficulty: room.difficulty });
      this.deleteRoom(room, { silent: true });
      return;
    }
    room.lastResults = summary;
    room.status = "lobby";
    room.game = null;
    for (const p of room.players.values()) if (!p.connected) this.scheduleLobbyRemoval(room, p);
    this.log("info", "game finished", { code: room.code });
    this.broadcast(room);
  }

  answer(socket, data) {
    const ctx = this.context(socket);
    if (!ctx) return err("NOT_IN_ROOM");
    if (!ctx.room.game) return err("ROUND_CLOSED");
    if (typeof data.roundId !== "string" || data.roundId.length > 32) return err("BAD_REQUEST");
    if (!data.answer || typeof data.answer !== "object" || Array.isArray(data.answer)) return err("BAD_REQUEST");
    ctx.room.lastActivity = this.now();
    return ctx.room.game.submit(ctx.player.id, {
      roundId: data.roundId,
      answer: data.answer,
      clientElapsedMs: Number.isFinite(data.clientElapsedMs) ? data.clientElapsedMs : null
    });
  }

  stats() {
    let players = 0;
    let connected = 0;
    for (const room of this.rooms.values()) {
      players += room.players.size;
      connected += this.connectedPlayers(room).length;
    }
    return { rooms: this.rooms.size, players, connected };
  }

  shutdown() {
    for (const room of [...this.rooms.values()]) this.deleteRoom(room);
  }
}
