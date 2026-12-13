// Film: Plakat, Angaben, Inhalt, Trailer und alle Vorstellungen in allen Kinos (ohne Filter).
import { h, fill } from '../ui.js';
import { state, routeArg, now, hideFilm, unhideFilm, hiddenOf, HIDE_LABEL } from '../app.js';
import { nextShows, fmtDateLong, fmtRelease, dayOf } from '../reel.js';
import { poster, filmMeta, timeChip, watchButton, cinemaName, emptyState } from './shared.js';

const SOURCE_NAMES = { pathe: 'Pathé', cinedome: 'blue Cinema', quinnie: 'Quinnie', rex: 'Rex', searchch: 'search.ch', outnow: 'OutNow' };

export function renderFilm(root) {
  const d = state.data;
  const id = routeArg();
  const film = d.films[id];
  const back = h('button', { type: 'button', class: 'btn ghost small back', onclick: () => (history.length > 1 ? history.back() : (location.hash = '#programm')) }, '‹ Zurück');
  if (!film) {
    const w = d.watch.find((x) => x.id === id);
    fill(root, back, emptyState(w ? `«${w.title}» läuft im Moment in keinem der Kinos.` : 'Diesen Film gibt es im aktuellen Programm nicht (mehr).'));
    return;
  }
  const n = now();
  const today = n.slice(0, 10);
  const shows = nextShows(d, id, n);
  const byDay = new Map();
  for (const s of shows) {
    const day = dayOf(s.start);
    if (!byDay.has(day)) byDay.set(day, new Map());
    const m = byDay.get(day);
    if (!m.has(s.cinema)) m.set(s.cinema, []);
    m.get(s.cinema).push(s);
  }
  const order = new Map(d.cinemas.map((c, i) => [c.id, i]));
  const facts = [
    film.originalTitle ? ['Originaltitel', film.originalTitle] : null,
    film.director ? ['Regie', film.director] : null,
    film.cast ? ['Mit', film.cast] : null,
    film.country || film.year ? ['Land, Jahr', [film.country, film.year].filter(Boolean).join(', ')] : null,
    film.release ? ['Kinostart', fmtDateLong(film.release, today)] : null,
  ].filter(Boolean);

  fill(root, 
    back,
    h('article', { class: 'film-detail' },
      h('div', { class: 'detail-top' },
        poster(film, 'large'),
        h('div', { class: 'detail-head' },
          h('h1', null, film.title),
          filmMeta(film),
          film.release && film.release > today ? h('p', { class: 'release' }, fmtRelease(film.release, today)) : null,
          hiddenOf(film.id) ? h('div', { class: 'hidden-note' }, `Ausgeblendet: ${HIDE_LABEL[hiddenOf(film.id).reason]}`, ' ',
            h('button', { type: 'button', class: 'btn small', onclick: () => unhideFilm(film.id) }, 'Wieder anzeigen')) : null,
          h('div', { class: 'detail-actions' },
            watchButton(film, { label: true }),
            hiddenOf(film.id) ? null : h('button', { type: 'button', class: 'btn small', onclick: () => hideFilm(film, 'seen') }, '✓ Gesehen'),
            hiddenOf(film.id) ? null : h('button', { type: 'button', class: 'btn small ghost', onclick: () => hideFilm(film, 'skip') }, '✕ Kein Interesse'),
            film.trailer ? h('a', { class: 'btn small', href: film.trailer, target: '_blank', rel: 'noopener' }, '▶ Trailer') : null))),
      film.synopsis ? h('p', { class: 'synopsis' }, film.synopsis) : null,
      facts.length ? h('dl', { class: 'facts' }, ...facts.flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)])) : null,
      h('h2', { class: 'section-title' }, 'Vorstellungen'),
      shows.length
        ? h('div', { class: 'detail-days' }, ...[...byDay.entries()].map(([day, m]) => h('section', { class: 'detail-day' },
          h('h3', null, fmtDateLong(day, today)),
          ...[...m.entries()].sort((a, b) => (order.get(a[0]) ?? 99) - (order.get(b[0]) ?? 99)).map(([c, list]) => h('div', { class: 'cinema-row' },
            h('span', { class: 'cinema-name' }, cinemaName(c)),
            h('div', { class: 'times' }, ...list.map((s) => timeChip(s))))))))
        : h('p', { class: 'muted' }, film.release > today ? 'Noch keine Vorstellungen angekündigt.' : 'Keine weiteren Vorstellungen.'),
      Object.keys(film.links || {}).length ? h('p', { class: 'sources-links small' }, 'Mehr dazu: ',
        ...Object.entries(film.links).flatMap(([s, url], i) => [i ? ' · ' : null, h('a', { href: url, target: '_blank', rel: 'noopener' }, SOURCE_NAMES[s] || s)])) : null));
}
