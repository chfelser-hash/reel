// Konten und Anmeldung: Passwörter nur als scrypt-Hash, Sitzungen als zufälliges Token im Cookie (auf dem Server
// nur der SHA-256-Hash), Einladungen als Link, Bremse gegen Durchprobieren von Passwörtern.
import crypto from 'node:crypto';

export const SESSION_DAYS = 180;
export const INVITE_DAYS = 7;
export const COOKIE = 'reel_session';

const KEYLEN = 64;
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export const token = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
export const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
export const newId = () => crypto.randomBytes(6).toString('hex');

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, KEYLEN, SCRYPT).toString('hex');
  return { hash, salt };
}
export function checkPassword(password, user) {
  if (!user) {
    hashPassword(password); // gleich viel Zeit, ob es das Konto gibt oder nicht
    return false;
  }
  const { hash } = hashPassword(password, user.salt);
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(user.hash, 'hex'));
}

/** Einrichtungscode: gut lesbar, ohne verwechselbare Zeichen (0/O, 1/I/l) */
export function setupCode() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const b = crypto.randomBytes(8);
  return [...b].map((x) => abc[x % abc.length]).join('').replace(/^(.{4})/, '$1-');
}
export const sameCode = (a, b) => {
  const n = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const x = Buffer.from(n(a)), y = Buffer.from(n(b));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
};

/** Name und Passwort prüfen */
export function cleanName(v) {
  const name = String(v ?? '').trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 30) throw Object.assign(new Error('Name: 2 bis 30 Zeichen'), { status: 400 });
  if (/[<>]/.test(name)) throw Object.assign(new Error('Name enthält ungültige Zeichen'), { status: 400 });
  return name;
}
export const nameKey = (n) => String(n || '').trim().toLowerCase().normalize('NFC');
export function cleanPassword(v) {
  const pw = String(v ?? '');
  if (pw.length < 8) throw Object.assign(new Error('Passwort: mindestens 8 Zeichen'), { status: 400 });
  if (pw.length > 200) throw Object.assign(new Error('Passwort zu lang'), { status: 400 });
  return pw;
}

/** Cookies lesen */
export function readCookie(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

/** Läuft die Anfrage über https (Cloudflare / Reverse-Proxy)? Dann bekommt das Cookie «Secure». */
export const isHttps = (req) => req.headers['x-forwarded-proto'] === 'https' || /"scheme":"https"/.test(String(req.headers['cf-visitor'] || ''));

export function sessionCookie(req, value, maxAgeDays = SESSION_DAYS) {
  return `${COOKIE}=${value ? encodeURIComponent(value) : ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${value ? maxAgeDays * 86400 : 0}${isHttps(req) ? '; Secure' : ''}`;
}

/** Wer fragt? Über Cloudflare die echte Adresse, sonst die direkte Verbindung */
export const clientIp = (req) => String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '').replace(/^::ffff:/, '');

/**
 * Bremse gegen Durchprobieren: höchstens `max` Fehlversuche pro Schlüssel (Adresse bzw. Name) in `windowMs`.
 */
export function createLimiter({ max = 10, windowMs = 15 * 60e3 } = {}) {
  const hits = new Map();
  const prune = (now) => { for (const [k, v] of hits) if (v.until < now) hits.delete(k); };
  return {
    check(...keys) {
      const now = Date.now();
      prune(now);
      for (const k of keys) {
        const v = hits.get(k);
        if (v && v.count >= max) {
          const min = Math.ceil((v.until - now) / 60e3);
          throw Object.assign(new Error(`Zu viele Fehlversuche – bitte in ${min} Minute${min === 1 ? '' : 'n'} nochmals versuchen`), { status: 429 });
        }
      }
    },
    fail(...keys) {
      const now = Date.now();
      for (const k of keys) {
        const v = hits.get(k);
        if (v && v.until > now) v.count++;
        else hits.set(k, { count: 1, until: now + windowMs });
      }
    },
    reset(...keys) { keys.forEach((k) => hits.delete(k)); },
  };
}
