// Bausteine, die mehrere Ansichten brauchen: Plakat, Zeit-Knopf, Filmangaben, Merken-Knopf.
import { h, modal, closeDialogOf } from '../ui.js';
import { state, toggleWatch, isWatched, hideFilm, unhideFilm, hiddenOf, HIDE_LABEL } from '../app.js';
import { fmtDuration, fmtAge, timeOf } from '../reel.js';

export function poster(film, cls = '') {
  const initials = (film?.title || '?').replace(/^(der|die|das|the|le|la)\s+/i, '').slice(0, 2);
  return h('div', { class: 'poster ' + cls, 'aria-hidden': 'true' },
    h('span', { class: 'poster-fallback' }, initials),
    film?.poster ? h('img', { src: film.poster, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer', onerror: (e) => e.target.remove() }) : null);
}

/** «1 h 52 · ab 12 · Drama, Thriller» */
export function filmMeta(film, { genres = true } = {}) {
  const parts = [fmtDuration(film.duration), fmtAge(film.age), genres ? (film.genres || []).slice(0, 3).join(', ') : ''].filter(Boolean);
  return h('div', { class: 'film-meta' }, parts.join(' · '));
}

export const cinemaName = (id, short = true) => {
  const c = state.data.cinemas.find((x) => x.id === id);
  return c ? (short ? c.short : c.name) : id;
};

/** Zeit-Knopf → Ticket-Seite des Kinos */
export function timeChip(s, { withDay = false, withPlace = false, withHall = true } = {}) {
  const hall = hallLabel(s.hall);
  const title = [cinemaName(s.cinema, false), hall, s.lang?.label, ...(s.formats || []), s.note].filter(Boolean).join(' · ');
  return h('a', { class: 'time' + (s.lang?.de ? ' de' : s.lang?.audio ? ' ov' : ''), href: s.url, target: '_blank', rel: 'noopener', title },
    withDay ? h('span', { class: 'time-day' }, withDay) : null,
    h('strong', null, timeOf(s.start)),
    s.lang?.label ? h('span', { class: 'lang' }, s.lang.label) : null,
    ...(s.formats || []).map((f) => h('span', { class: 'fmt' }, f)),
    withPlace ? h('span', { class: 'place' }, [cinemaName(s.cinema), s.hall].filter(Boolean).join(' ')) : (withHall && s.hall && s.hall.length <= 4 && !(s.formats || []).includes(s.hall) ? h('span', { class: 'hall', 'aria-label': `Saal ${s.hall}` }, s.hall) : null));
}

/** «Saal 2», aber «IMAX» */
export const hallLabel = (hall) => (!hall ? '' : /^\d+$/.test(hall) ? `Saal ${hall}` : hall);

export function watchButton(film, { label = false } = {}) {
  const on = isWatched(film.id);
  return h('button', {
    type: 'button',
    class: (label ? 'btn small watch-btn' : 'star') + (on ? ' on' : ''),
    'aria-pressed': String(on),
    'aria-label': on ? 'Von der Merkliste nehmen' : 'Auf die Merkliste',
    title: on ? 'Von der Merkliste nehmen' : 'Auf die Merkliste',
    onclick: (e) => { e.preventDefault(); e.stopPropagation(); toggleWatch(film); },
  }, on ? '★' : '☆', label ? (on ? ' Gemerkt' : ' Merken') : null);
}

/** «⋯»: Merken, Gesehen, Interessiert mich nicht */
export function filmMenu(film) {
  return h('button', {
    type: 'button', class: 'more-btn', 'aria-label': `Optionen für ${film.title}`, title: 'Merken oder ausblenden',
    onclick: (e) => { e.preventDefault(); e.stopPropagation(); openFilmMenu(film); },
  }, '⋯');
}

export function openFilmMenu(film) {
  const on = isWatched(film.id);
  const hid = hiddenOf(film.id);
  const choose = (fn) => (e) => { closeDialogOf(e.target); fn(); };
  const content = h('div', { class: 'menu', 'data-noautofocus': '' },
    h('button', { type: 'button', class: 'menu-item', onclick: choose(() => toggleWatch(film)) }, on ? '★ Von der Merkliste nehmen' : '☆ Auf die Merkliste'),
    hid
      ? h('button', { type: 'button', class: 'menu-item', onclick: choose(() => unhideFilm(film.id)) }, `↺ Wieder anzeigen (${HIDE_LABEL[hid.reason]})`)
      : [
        h('button', { type: 'button', class: 'menu-item', onclick: choose(() => hideFilm(film, 'seen')) }, '✓ Gesehen – ausblenden'),
        h('button', { type: 'button', class: 'menu-item', onclick: choose(() => hideFilm(film, 'skip')) }, '✕ Interessiert mich nicht – ausblenden'),
      ],
    h('p', { class: 'hint' }, 'Ausgeblendete Filme findest du unter «Merkliste → Ausgeblendet» und kannst sie dort wieder anzeigen.'));
  modal(film.title, content, [{ label: 'Abbrechen', value: null }]);
}

/** Ausgeblendete Filme wieder anzeigen */
export function hiddenRow(x) {
  return h('li', { class: 'hidden-row' },
    h('div', { class: 'grow' },
      state.data.films[x.id] ? filmLink(state.data.films[x.id], h('span', { class: 'row-title' }, x.title || x.id)) : h('span', { class: 'row-title muted' }, x.title || x.id),
      state.data.films[x.id] ? null : h('span', { class: 'small muted' }, 'Läuft im Moment nicht')),
    h('button', { type: 'button', class: 'btn small', onclick: () => unhideFilm(x.id) }, 'Wieder anzeigen'));
}

export const filmLink = (film, ...children) => h('a', { class: 'film-link', href: '#film/' + encodeURIComponent(film.id) }, ...children);

export function emptyState(text, ...extra) {
  return h('div', { class: 'empty-state' }, h('p', null, text), ...extra);
}
