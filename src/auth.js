import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { one, run, now } from './db.js';

const SESSION_DAYS = 30;
export const COOKIE = 'parley_sid';

export function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPassword(password, stored) {
  const [scheme, saltHex, hashHex] = String(stored).split('$');
  if (scheme !== 'scrypt') return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return timingSafeEqual(expected, actual);
}

export const sha256 = (s) => createHash('sha256').update(s).digest('hex');

export function createWebSession(userId) {
  const token = randomBytes(32).toString('base64url');
  run('INSERT INTO web_sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)',
    sha256(token), userId, now() + SESSION_DAYS * 86400_000);
  return token;
}

export function destroyWebSession(token) {
  if (token) run('DELETE FROM web_sessions WHERE token_hash = ?', sha256(token));
}

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function sessionCookie(token, req) {
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  return `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure}`;
}

export const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;

/** Middleware: isi req.user dari cookie sesi bila ada. */
export function loadUser(req, _res, next) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  req.sessionToken = token;
  req.user = null;
  if (token) {
    const row = one(`SELECT u.id, u.email, u.name FROM web_sessions s JOIN users u ON u.id = s.user_id
                     WHERE s.token_hash = ? AND s.expires_at > ?`, sha256(token), now());
    req.user = row;
  }
  next();
}

export function requireUser(req, res, next) {
  if (!req.user) return res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
  next();
}

/** Token MCP: ditampilkan sekali, disimpan sebagai hash. */
export function newAgentToken() {
  const token = `prl_${randomBytes(24).toString('base64url')}`;
  return { token, hash: sha256(token), hint: `${token.slice(0, 8)}…${token.slice(-4)}` };
}

export function agentFromBearer(header) {
  const m = /^Bearer\s+(\S+)$/i.exec(header || '');
  if (!m) return null;
  const agent = one('SELECT * FROM agents WHERE token_hash = ?', sha256(m[1]));
  if (agent) run('UPDATE agents SET last_seen_at = ? WHERE id = ?', now(), agent.id);
  return agent;
}
