// Vorschau: neu im Kino (Start in den letzten 7 Tagen) und demnächst (Start nach heute).
import { h, fill } from '../ui.js';
import { state, now } from '../app.js';
import { previewLists, fmtRelease, fmtDay, dayOf } from '../reel.js';
import { poster, filmMeta, watchButton, filmMenu, filmLink, emptyState } from './shared.js';

export function renderPreview(root) {
  const today = now().slice(0, 10);
  const { neu, bald, firstShow } = previewLists(state.data, today);
  fill(root, 
    h('h1', { class: 'page-title' }, 'Vorschau'),
    h('section', { class: 'block' },
      h('h2', null, 'Neu im Kino'),
      neu.length ? grid(neu, today, firstShow) : h('p', { class: 'muted' }, 'Diese Woche keine neuen Filme.')),
    h('section', { class: 'block' },
      h('h2', null, 'Demnächst'),
      bald.length ? grid(bald, today, firstShow) : emptyState('Noch keine Filme angekündigt.')));
}

function grid(films, today, firstShow) {
  return h('ul', { class: 'preview-grid' }, ...films.map((f) => {
    const first = firstShow.get(f.id);
    const pre = first && dayOf(first) < f.release ? `Vorpremiere ${fmtDay(dayOf(first), today)}` : null;
    return h('li', { class: 'preview-card' },
      filmLink(f, poster(f, 'medium')),
      h('div', { class: 'preview-body' },
        h('div', { class: 'film-head' }, filmLink(f, h('h3', { class: 'film-title' }, f.title)), watchButton(f), filmMenu(f)),
        h('div', { class: 'release' }, fmtRelease(f.release, today)),
        pre ? h('div', { class: 'tag' }, pre) : null,
        filmMeta(f)));
  }));
}
