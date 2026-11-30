// Einrichten (erstes Konto, mit Code aus dem NAS-Protokoll), Anmelden und Einladung annehmen.
import { h, fill } from '../ui.js';
import { api, start } from '../app.js';

const field = (label, attrs, hint) => h('label', { class: 'field' },
  h('span', { class: 'field-label' }, label),
  h('input', attrs),
  hint ? h('span', { class: 'hint' }, hint) : null);

function page(root, title, intro, form) {
  document.getElementById('tabbar').replaceChildren();
  fill(document.getElementById('topbar'), h('span', { class: 'brand' }, h('img', { class: 'logo', src: '/icons/icon.svg', alt: '' }), h('span', null, 'Reel')));
  document.body.dataset.route = 'auth';
  root.dataset.view = 'auth';
  fill(root, h('section', { class: 'auth' }, h('h1', null, title), intro ? h('p', { class: 'auth-intro' }, intro) : null, form));
  form.querySelector('input')?.focus();
}

/** Formular mit Fehleranzeige; submit(values) → Promise */
function authForm(fields, button, submit) {
  const err = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const btn = h('button', { type: 'submit', class: 'btn primary wide' }, button);
  const form = h('form', {
    class: 'setup auth-form',
    onsubmit: async (e) => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(form));
      err.hidden = true;
      if ('password2' in v && v.password !== v.password2) { err.textContent = 'Die beiden Passwörter sind nicht gleich.'; err.hidden = false; return; }
      btn.disabled = true;
      try { await submit(v); } catch (ex) { err.textContent = ex.message; err.hidden = false; } finally { btn.disabled = false; }
    },
  }, ...fields, err, btn);
  return form;
}

const pw = (name = 'password', label = 'Passwort', auto = 'new-password') => field(label, { name, type: 'password', required: true, minlength: name === 'password' && auto === 'current-password' ? null : 8, autocomplete: auto },
  auto === 'new-password' && name === 'password' ? 'Mindestens 8 Zeichen.' : null);

export function renderSetup(root, status) {
  page(root, 'Reel einrichten',
    'Du legst jetzt das erste Konto an – es wird Admin. Den Einrichtungscode findest du im Protokoll der NAS: sudo docker logs reel',
    authForm([
      field('Einrichtungscode', { name: 'code', required: true, autocomplete: 'off', autocapitalize: 'characters', placeholder: 'XXXX-XXXX' }),
      field('Dein Name', { name: 'name', required: true, autocomplete: 'username', maxlength: 30 }),
      pw(), pw('password2', 'Passwort wiederholen'),
      status.hasLegacy ? h('p', { class: 'hint' }, 'Deine bisherige Merkliste und die ausgeblendeten Filme werden in dieses Konto übernommen.') : null,
    ].filter(Boolean), 'Einrichten', async (v) => {
      await api('POST', '/api/setup', { code: v.code, name: v.name, password: v.password });
      location.hash = '#programm';
      await start();
    }));
}

export function renderLogin(root) {
  page(root, 'Anmelden', 'Reel ist privat. Ein Konto bekommst du per Einladungslink.',
    authForm([
      field('Name', { name: 'name', required: true, autocomplete: 'username' }),
      pw('password', 'Passwort', 'current-password'),
    ], 'Anmelden', async (v) => {
      await api('POST', '/api/login', v);
      if (location.hash.startsWith('#einladung')) location.hash = '#programm';
      await start();
    }));
}

export async function renderInvite(root, token) {
  let inv;
  try {
    inv = await api('GET', `/api/invite/${encodeURIComponent(token)}`);
  } catch (e) {
    page(root, 'Einladung', e.message, h('div', null, h('a', { class: 'btn', href: '#programm' }, 'Zur Anmeldung')));
    return;
  }
  const reset = inv.kind === 'reset';
  page(root, reset ? 'Neues Passwort' : 'Willkommen bei Reel',
    reset ? `Setze ein neues Passwort für «${inv.name}». Danach bist du auf deinen anderen Geräten abgemeldet.` : 'Du wurdest zu Reel eingeladen – dem Kinoprogramm der Stadt Bern. Wähle deinen Namen und ein Passwort.',
    authForm([
      reset ? null : field('Dein Name', { name: 'name', required: true, autocomplete: 'username', maxlength: 30 }, 'So siehst du dich in Reel, und damit meldest du dich an.'),
      pw(), pw('password2', 'Passwort wiederholen'),
    ].filter(Boolean), reset ? 'Passwort setzen' : 'Konto anlegen', async (v) => {
      await api('POST', `/api/invite/${encodeURIComponent(token)}`, { name: v.name, password: v.password });
      location.hash = '#programm';
      await start();
    }));
}
