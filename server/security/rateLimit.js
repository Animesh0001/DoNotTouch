// Token-bucket rate limiting for socket events and per-IP actions.

export class TokenBucket {
  constructor({ capacity, refillPerSecond, now = Date.now }) {
    this.capacity = capacity;
    this.refillPerMs = refillPerSecond / 1000;
    this.tokens = capacity;
    this.now = now;
    this.updated = now();
  }

  take(cost = 1) {
    const t = this.now();
    this.tokens = Math.min(this.capacity, this.tokens + (t - this.updated) * this.refillPerMs);
    this.updated = t;
    if (this.tokens < cost) return false;
    this.tokens -= cost;
    return true;
  }
}

/** Keyed buckets (e.g. per IP) that forget idle keys so memory stays bounded. */
export class KeyedLimiter {
  constructor({ capacity, refillPerSecond, now = Date.now, idleMs = 10 * 60_000 }) {
    this.options = { capacity, refillPerSecond, now };
    this.idleMs = idleMs;
    this.buckets = new Map();
    this.now = now;
  }

  take(key, cost = 1) {
    let entry = this.buckets.get(key);
    if (!entry) {
      entry = { bucket: new TokenBucket(this.options), seen: 0 };
      this.buckets.set(key, entry);
    }
    entry.seen = this.now();
    if (this.buckets.size > 5000) this.sweep();
    return entry.bucket.take(cost);
  }

  sweep() {
    const cutoff = this.now() - this.idleMs;
    for (const [key, entry] of this.buckets) if (entry.seen < cutoff) this.buckets.delete(key);
  }
}

/** Counts concurrent connections per key. */
export class ConnectionCounter {
  constructor(max) {
    this.max = max;
    this.counts = new Map();
  }

  acquire(key) {
    const n = this.counts.get(key) || 0;
    if (n >= this.max) return false;
    this.counts.set(key, n + 1);
    return true;
  }

  release(key) {
    const n = (this.counts.get(key) || 1) - 1;
    if (n <= 0) this.counts.delete(key);
    else this.counts.set(key, n);
  }
}
