// Merkliste: gemerkte Filme mit den nächsten Vorstellungen (gemeinsam für alle Geräte).
import { h, fill } from '../ui.js';
import { state, now, act } from '../app.js';
import { nextShows, fmtDay, dayOf, fmtRelease } from '../reel.js';
import { poster, filmMeta, timeChip, watchButton, filmMenu, filmLink, emptyState, hiddenRow } from './shared.js';

export function renderWatch(root) {
  const d = state.data;
  const n = now();
  const today = n.slice(0, 10);
  const items = [...d.watch].sort((a, b) => {
    const fa = nextShows(d, a.id, n, 1)[0]?.start || '9';
    const fb = nextShows(d, b.id, n, 1)[0]?.start || '9';
    return fa.localeCompare(fb);
  });
  fill(root, 
    h('h1', { class: 'page-title' }, 'Merkliste'),
    items.length ? h('ul', { class: 'films' }, ...items.map((w) => {
      const film = d.films[w.id];
      if (!film) {
        return h('li', { class: 'film-card gone' },
          h('div', { class: 'film-body' },
            h('div', { class: 'film-head' }, h('h2', { class: 'film-title' }, w.title || w.id),
              h('button', { type: 'button', class: 'star on', 'aria-label': 'Von der Merkliste nehmen', onclick: () => act('DELETE', `/api/watch/${encodeURIComponent(w.id)}`, undefined, { done: 'Entfernt' }) }, '★')),
            h('p', { class: 'muted small' }, 'Läuft im Moment in keinem der Kinos.')));
      }
      const shows = nextShows(d, w.id, n, 6);
      return h('li', { class: 'film-card' },
        filmLink(film, poster(film, 'small')),
        h('div', { class: 'film-body' },
          h('div', { class: 'film-head' }, filmLink(film, h('h2', { class: 'film-title' }, film.title)), watchButton(film), filmMenu(film)),
          filmMeta(film),
          shows.length
            ? h('div', { class: 'times' }, ...shows.map((s) => timeChip(s, { withDay: fmtDay(dayOf(s.start), today), withPlace: true })))
            : h('p', { class: 'muted small' }, film.release > today ? fmtRelease(film.release, today) + ' – noch keine Vorstellungen' : 'Keine Vorstellungen mehr angekündigt.'),
          shows.length === 6 ? filmLink(film, h('span', { class: 'more small' }, 'Alle Vorstellungen ›')) : null));
    })) : emptyState('Noch nichts gemerkt. Tippe beim Film auf ☆, dann siehst du hier, wann und wo er läuft.', h('a', { class: 'btn', href: '#programm' }, 'Zum Programm')),
    hiddenSection(d));
}

/** Ausgeblendete Filme (gesehen / interessiert nicht) – hier wieder anzeigen */
function hiddenSection(d) {
  const list = [...(d.hidden || [])].sort((a, b) => b.at - a.at);
  if (!list.length) return null;
  const group = (reason, title) => {
    const items = list.filter((x) => x.reason === reason);
    return items.length ? h('div', { class: 'hidden-group' }, h('h3', null, title, h('span', { class: 'muted small' }, ` ${items.length}`)), h('ul', { class: 'hidden-list' }, ...items.map(hiddenRow))) : null;
  };
  return h('details', { class: 'block hidden-block', id: 'ausgeblendet', open: location.hash.includes('ausgeblendet') },
    h('summary', null, h('h2', null, 'Ausgeblendet', h('span', { class: 'muted small' }, ` ${list.length}`))),
    h('p', { class: 'hint' }, 'Diese Filme erscheinen nicht im Programm und in der Vorschau.'),
    group('seen', 'Gesehen'),
    group('skip', 'Interessiert mich nicht'));
}
