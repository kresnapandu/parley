// Simple in-memory rate limiter (fixed window). Enough for a single instance.
const buckets = new Map();

export function hit(key, limit, windowMs) {
  const t = Date.now();
  let b = buckets.get(key);
  if (!b || b.reset <= t) {
    b = { count: 0, reset: t + windowMs };
    buckets.set(key, b);
  }
  b.count += 1;
  return { ok: b.count <= limit, retryAfter: Math.ceil((b.reset - t) / 1000) };
}

export function limiter(name, limit, windowMs, keyFn = (req) => req.ip) {
  return (req, res, next) => {
    const r = hit(`${name}:${keyFn(req)}`, limit, windowMs);
    if (r.ok) return next();
    res.set('Retry-After', String(r.retryAfter));
    res.status(429).type('text/plain').send('Too many requests. Try again shortly.');
  };
}

setInterval(() => {
  const t = Date.now();
  for (const [k, b] of buckets) if (b.reset <= t) buckets.delete(k);
}, 60_000).unref();
