// Small random helpers shared by the browser (solo) and the server (multiplayer).
// Every helper takes an `rng` function returning a float in [0, 1), so the server can
// inject a crypto-backed source and tests can inject a deterministic one.

export const defaultRng = () => Math.random();

export function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

export function pick(rng, items) {
  return items[Math.floor(rng() * items.length)];
}

// Unbiased Fisher–Yates shuffle (the original game used a biased sort-based shuffle).
export function shuffle(rng, items) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const ID_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
export function randomId(rng, length = 8) {
  let id = "";
  for (let i = 0; i < length; i += 1) id += ID_ALPHABET[Math.floor(rng() * ID_ALPHABET.length)];
  return id;
}

// Deterministic PRNG (mulberry32) for seeded, reproducible visuals such as chaos modifiers.
export function seededRng(seed) {
  let a = (Number(seed) >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
