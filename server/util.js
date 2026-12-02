// Hilfen für die Datenquellen: Abruf mit Zeitlimit und Pause, HTML-Text, Zürcher Ortszeit.
import fs from 'node:fs';
import path from 'node:path';

export const UA = 'Reel/1.0 (private Kinoprogramm-App; +https://github.com/chfelser-hash/reel)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Längere Pause für Anbieter, die nur Seiten (keine Schnittstelle) haben
export const HOST_DELAY = { 'search.ch': 2000 };

/**
 * Abruf-Funktion für die Quellen: ehrliche Kennung, Zeitlimit und eine kurze Pause zwischen zwei Anfragen
 * an denselben Anbieter (rücksichtsvoll abfragen – einmal pro Nacht, eine Anfrage nach der anderen).
 */
export function createGetter({ delayMs = 400, timeoutMs = 20000, fetchImpl = globalThis.fetch } = {}) {
  const last = new Map();
  return async function get(url, { method = 'GET', body, headers = {}, as = 'json' } = {}) {
    const host = new URL(url).host;
    const wait = (last.get(host) || 0) + Math.max(delayMs, HOST_DELAY[host] || 0) - Date.now();
    if (wait > 0) await sleep(wait);
    last.set(host, Date.now());
    let res;
    try {
      res = await fetchImpl(url, {
        method,
        body,
        headers: {
          'User-Agent': UA,
          Accept: as === 'json' ? 'application/json, text/plain, */*' : 'text/html,application/xhtml+xml,*/*',
          'Accept-Language': 'de-CH,de;q=0.9',
          ...headers,
        },
        signal: AbortSignal.timeout(timeoutMs),
        redirect: 'follow',
      });
    } catch (e) {
      throw new Error(`${host} nicht erreichbar (${e.name === 'TimeoutError' ? 'Zeitüberschreitung' : e.cause?.code || e.message})`);
    }
    if (!res.ok) throw new Error(`${host} antwortet mit Fehler ${res.status}${res.status === 403 ? ' (Zugriff gesperrt)' : ''}`);
    const text = await res.text();
    if (as === 'text') return text;
    try { return JSON.parse(text); } catch { throw new Error(`${host} liefert keine gültigen Daten`); }
  };
}

/**
 * Abruf aus Testdateien statt aus dem Internet (für die automatischen Tests).
 * dir/index.json ordnet Adressen («GET url» bzw. «POST url») Dateien zu. {{D0}} … {{D20}} steht für heute + n Tage,
 * damit die Testdaten nie veralten. Eine Datei «!fehler» simuliert einen Ausfall. index.json wird bei jedem Abruf
 * neu gelesen – Tests können eine Quelle also während des Laufs ausfallen lassen.
 */
export function createFixtureGetter(dir) {
  const fill = (s) => s.replace(/\{\{D(\d+)\}\}/g, (_, n) => addDays(zurichNow().date, Number(n)));
  return async function get(url, { method = 'GET', as = 'json' } = {}) {
    const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
    const entry = Object.entries(index).find(([k]) => fill(k) === `${method} ${url}`);
    if (!entry) throw new Error(`${new URL(url).host} antwortet mit Fehler 404`);
    if (entry[1].startsWith('!')) throw new Error(`${new URL(url).host} ${entry[1].slice(1)}`);
    const text = fill(fs.readFileSync(path.join(dir, entry[1]), 'utf8'));
    return as === 'text' ? text : JSON.parse(text);
  };
}

// ---------- HTML ----------
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', laquo: '«', raquo: '»', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', bdquo: '„', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç' };
export const decode = (s) => String(s ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') {
    const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
  }
  return ENT[e] ?? ENT[e.toLowerCase()] ?? m;
});
/** HTML → reiner Text (Zeilenumbrüche bleiben bei <br> und Absätzen) */
export const htmlText = (html) => decode(String(html ?? '')
  .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, ''))
  .replace(/<\/?[a-z][^>]*>/gi, '').replace(/​/g, '').replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{2,}/g, '\n').trim();

// ---------- Zeit (immer Zürcher Ortszeit, egal wo der Server läuft) ----------
const FMT = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** {date: 'YYYY-MM-DD', time: 'HH:MM', stamp: 'YYYY-MM-DDTHH:MM'} in Zürich */
export function zurichNow(ms = Date.now()) {
  const p = Object.fromEntries(FMT.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const date = `${p.year}-${p.month}-${p.day}`;
  const time = `${p.hour}:${p.minute}`;
  return { date, time, stamp: `${date}T${time}` };
}
/** Zeitpunkt mit Zeitzone (oder schon lokal) → 'YYYY-MM-DDTHH:MM' Zürcher Zeit */
export function toLocal(value) {
  const s = String(value || '').trim();
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) return s.slice(0, 10) + 'T' + s.slice(11, 16);
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? zurichNow(ms).stamp : null;
}
export function addDays(iso, n) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const MONTHS = { januar: 1, februar: 2, märz: 3, maerz: 3, april: 4, mai: 5, juni: 6, juli: 7, august: 8, september: 9, oktober: 10, november: 11, dezember: 12 };
/** «19. November 2026» / «19.11.2026» / ISO → 'YYYY-MM-DD' */
export function parseDate(s) {
  const t = String(s || '').trim().toLowerCase();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = t.match(/(\d{1,2})\.\s*([a-zäöü]+)\s+(\d{4})/);
  if (m && MONTHS[m[2]]) return `${m[3]}-${String(MONTHS[m[2]]).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}
export const int = (v) => {
  const n = parseInt(String(v ?? '').replace(/[^\d]/g, ''), 10);
  return Number.isFinite(n) && n > 0 ? n : null;
};
