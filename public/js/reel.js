// Reel – reine Hilfsfunktionen ohne DOM (laufen im Browser und in den Tests): Datum, Filter, Gruppieren.

export const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const WD_LONG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const MON = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

export function addDays(iso, n) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const dow = (iso) => new Date(iso + 'T12:00:00Z').getUTCDay();
const dm = (iso) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}.`;

/** «Heute», «Morgen», «Mi 2.12.» */
export function fmtDay(iso, today) {
  if (iso === today) return 'Heute';
  if (iso === addDays(today, 1)) return 'Morgen';
  return `${WD[dow(iso)]} ${dm(iso)}`;
}
/** «Mittwoch, 2. Dezember» (mit Jahr, wenn nicht dieses Jahr) */
export function fmtDateLong(iso, today = iso) {
  const y = iso.slice(0, 4) !== today.slice(0, 4) ? ' ' + iso.slice(0, 4) : '';
  return `${WD_LONG[dow(iso)]}, ${Number(iso.slice(8, 10))}. ${MON[Number(iso.slice(5, 7)) - 1]}${y}`;
}
/** «ab Do 10.12.» bzw. «seit Do 26.11.» */
export function fmtRelease(iso, today) {
  return `${iso > today ? 'ab' : 'seit'} ${WD[dow(iso)]} ${dm(iso)}`;
}
export const fmtDuration = (min) => (min ? (min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}` : `${min} min`) : '');
export const fmtAge = (age) => (age === '' || age == null ? '' : age === '0' ? 'ohne Altersgrenze' : `ab ${age}`);
export const timeOf = (start) => start.slice(11, 16);
export const dayOf = (start) => start.slice(0, 10);

/** Gerätezeit als 'YYYY-MM-DDTHH:MM' */
export function localStamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

// ---------- Filter ----------
// Standard: Originalversion – keine Synchronfassungen
export const DEFAULT_FILTERS = { cinemas: [], lang: 'ov', from: 0, formats: [], genre: '', q: '', days: 7 };
/** Zeitraum ab heute für «Alle» und die Tagesleiste (0 = alles) – kein Filter im engeren Sinn, zählt nicht im Badge */
export const RANGES = [
  { value: 7, label: '1 Woche', long: 'nächste Woche' },
  { value: 14, label: '2 Wochen', long: 'nächste 2 Wochen' },
  { value: 30, label: '1 Monat', long: 'nächster Monat' },
  { value: 0, label: 'Alles', long: 'alles' },
];
/** Erster Tag ausserhalb des Zeitraums (oder null = unbegrenzt) */
export const rangeEnd = (today, days) => (days ? addDays(today, days) : null);
export const LANGS = [
  { value: 'all', label: 'Alle' },
  { value: 'de', label: 'Deutsch' },
  { value: 'ov', label: 'Originalversion' }, // ohne Synchronfassungen (deutsche Filme auf Deutsch zählen als Original)
];
export const FROM = [
  { value: 0, label: 'Alle Zeiten' },
  { value: 17, label: 'ab 17 Uhr' },
  { value: 19, label: 'ab 19 Uhr' },
  { value: 21, label: 'ab 21 Uhr' },
];
export const FORMATS = ['3D', 'IMAX', '4DX'];

export function cleanFilters(f) {
  const d = { ...DEFAULT_FILTERS };
  if (!f || typeof f !== 'object') return d;
  if (Array.isArray(f.cinemas)) d.cinemas = f.cinemas.filter((x) => typeof x === 'string');
  if (LANGS.some((l) => l.value === f.lang)) d.lang = f.lang;
  if (FROM.some((x) => x.value === Number(f.from))) d.from = Number(f.from);
  if (Array.isArray(f.formats)) d.formats = f.formats.filter((x) => FORMATS.includes(x));
  if (typeof f.genre === 'string') d.genre = f.genre;
  if (typeof f.q === 'string') d.q = f.q.slice(0, 80);
  if (RANGES.some((x) => x.value === Number(f.days))) d.days = Number(f.days);
  return d;
}

/** Wie viele Filter weichen vom Standard ab (Suche zählt nicht) */
export const activeFilterCount = (f) => (f.cinemas.length ? 1 : 0) + (f.lang !== 'all' ? 1 : 0) + (f.from ? 1 : 0) + (f.formats.length ? 1 : 0) + (f.genre ? 1 : 0);

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function matchFilm(film, f) {
  if (!film) return false;
  if (f.genre && !(film.genres || []).includes(f.genre)) return false;
  if (f.q) {
    const q = norm(f.q).trim();
    const hay = norm([film.title, film.originalTitle, film.director, film.cast].filter(Boolean).join(' '));
    if (q && !q.split(/\s+/).every((w) => hay.includes(w))) return false;
  }
  return true;
}

/** Synchronfassung? Deutsche Tonspur bei einem Film, der im Original nicht deutsch ist (unbekannt zählt als synchron) */
export const isDubbed = (show, film) => !!show.lang?.de && film?.origDe !== true;

export function matchShow(show, f, film) {
  if (f.cinemas.length && !f.cinemas.includes(show.cinema)) return false;
  if (f.lang === 'de' && !show.lang?.de) return false;
  if (f.lang === 'ov' && (!show.lang?.audio || isDubbed(show, film))) return false;
  if (f.from && Number(timeOf(show.start).slice(0, 2)) < f.from) return false;
  if (f.formats.length && !f.formats.some((x) => (show.formats || []).includes(x))) return false;
  return true;
}

/** Vorstellungen eines Tages nach Filter; heute ohne die schon begonnenen (bis 10 Minuten nach Beginn sichtbar) */
/** Ausgeblendete Filme (gesehen / interessiert nicht) */
export const hiddenIds = (data) => new Set((data.hidden || []).map((x) => x.id));

export function showsOfDay(data, f, day, now = localStamp()) {
  const cutoff = shiftMinutes(now, -10);
  const hid = hiddenIds(data);
  return data.shows.filter((s) => !hid.has(s.film) && dayOf(s.start) === day && s.start >= cutoff && matchShow(s, f, data.films[s.film]) && matchFilm(data.films[s.film], f));
}

export function shiftMinutes(stamp, min) {
  const d = new Date(stamp.slice(0, 16) + ':00Z');
  d.setUTCMinutes(d.getUTCMinutes() + min);
  return d.toISOString().slice(0, 16);
}

/** Tage mit (gefilterten) Vorstellungen ab heute: [{date, count}] */
export function daysWithShows(data, f, now = localStamp(), max = 31) {
  const today = now.slice(0, 10);
  const cutoff = shiftMinutes(now, -10);
  const end = rangeEnd(today, f.days);
  const counts = new Map();
  const hid = hiddenIds(data);
  for (const s of data.shows) {
    const d = dayOf(s.start);
    if (hid.has(s.film) || d < today || (end && d >= end) || s.start < cutoff || !matchShow(s, f, data.films[s.film]) || !matchFilm(data.films[s.film], f)) continue;
    counts.set(d, (counts.get(d) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(0, max).map(([date, count]) => ({ date, count }));
}

const collator = new Intl.Collator('de-CH', { sensitivity: 'base', numeric: true });
const cinemaOrder = (cinemas) => new Map(cinemas.map((c, i) => [c.id, i]));

/** Nach Film gruppiert: [{film, shows, byCinema: [{cinema, shows}]}], Filme alphabetisch */
export function groupByFilm(shows, data) {
  const order = cinemaOrder(data.cinemas);
  const map = new Map();
  for (const s of shows) {
    if (!map.has(s.film)) map.set(s.film, []);
    map.get(s.film).push(s);
  }
  return [...map.entries()].map(([id, list]) => {
    const by = new Map();
    for (const s of list) {
      if (!by.has(s.cinema)) by.set(s.cinema, []);
      by.get(s.cinema).push(s);
    }
    const byCinema = [...by.entries()].sort((a, b) => (order.get(a[0]) ?? 99) - (order.get(b[0]) ?? 99)).map(([cinema, l]) => ({ cinema, shows: l }));
    return { film: data.films[id], shows: list, byCinema };
  }).filter((g) => g.film).sort((a, b) => collator.compare(a.film.title, b.film.title));
}

/** Alle Genres im Programm (für den Filter) */
export function genresOf(data) {
  const used = new Set(data.shows.map((s) => s.film));
  const set = new Set();
  for (const [id, f] of Object.entries(data.films)) if (used.has(id)) (f.genres || []).forEach((g) => set.add(g));
  return [...set].sort(collator.compare);
}

/** Vorschau: neu im Kino (Start in den letzten 7 Tagen) und demnächst (Start nach heute) */
export function previewLists(data, today) {
  const firstShow = new Map();
  const hid = hiddenIds(data);
  for (const s of data.shows) if (!firstShow.has(s.film) || s.start < firstShow.get(s.film)) firstShow.set(s.film, s.start);
  const neu = [];
  const bald = [];
  for (const f of Object.values(data.films)) {
    if (!f.release || hid.has(f.id)) continue;
    if (f.release > today) bald.push(f);
    else if (f.release >= addDays(today, -6) && firstShow.has(f.id)) neu.push(f);
  }
  const byDate = (a, b) => a.release.localeCompare(b.release) || collator.compare(a.title, b.title);
  return { neu: neu.sort((a, b) => -byDate(a, b)), bald: bald.sort(byDate), firstShow };
}

/** Nächste Vorstellungen eines Films (ohne Filter) */
export function nextShows(data, filmId, now = localStamp(), limit = Infinity) {
  const cutoff = shiftMinutes(now, -10);
  return data.shows.filter((s) => s.film === filmId && s.start >= cutoff).slice(0, limit);
}

/** Saal-Bezeichnung für die Anzeige: «Pathé 9», «Cinedome IMAX», «Kellerkino» */
export function placeLabel(show, cinemas) {
  const c = cinemas.find((x) => x.id === show.cinema);
  return [c?.short || show.cinema, show.hall].filter(Boolean).join(' ');
}

/**
 * Alle Filme mit (gefilterten) Vorstellungen ab jetzt: [{film, shows, first, last, cinemas}]
 * sort: 'titel' (alphabetisch) oder 'naechste' (nächste Vorstellung zuerst)
 */
export function allFilms(data, f, now = localStamp(), sort = 'titel') {
  const cutoff = shiftMinutes(now, -10);
  const end = rangeEnd(now.slice(0, 10), f.days);
  const map = new Map();
  const hid = hiddenIds(data);
  for (const s of data.shows) {
    const film = data.films[s.film];
    if (hid.has(s.film) || s.start < cutoff || (end && dayOf(s.start) >= end) || !film || !matchShow(s, f, film) || !matchFilm(film, f)) continue;
    if (!map.has(s.film)) map.set(s.film, []);
    map.get(s.film).push(s);
  }
  const order = cinemaOrder(data.cinemas);
  const list = [...map.entries()].map(([id, shows]) => ({
    film: data.films[id],
    shows,
    first: shows[0].start,
    last: shows[shows.length - 1].start,
    cinemas: [...new Set(shows.map((s) => s.cinema))].sort((a, b) => (order.get(a) ?? 99) - (order.get(b) ?? 99)),
  }));
  return list.sort(sort === 'naechste'
    ? (a, b) => a.first.localeCompare(b.first) || collator.compare(a.film.title, b.film.title)
    : (a, b) => collator.compare(a.film.title, b.film.title));
}
