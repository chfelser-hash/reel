// Pathé über search.ch (SOURCES_OFF=pathe): Programm des Westside ist da, mit Quellenangabe statt «Nicht in Reel».
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startServer } from './helpers.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
let srv, browser, page;
const errors = [];

before(async () => {
  process.env.TEST_SOURCES_OFF = 'pathe';
  srv = await startServer();
  browser = await chromium.launch();
  page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'de-CH', timezoneId: 'Europe/Zurich' });
  await page.route(/example\.org/, (r) => r.abort());
  page.on('pageerror', (e) => errors.push(String(e)));
});
after(async () => {
  delete process.env.TEST_SOURCES_OFF;
  await browser?.close();
  await srv?.stop();
});

test('Pathé via search.ch: Vorstellungen, Quellenangabe, Link beim Film', { timeout: 60000 }, async () => {
  const api = await srv.setupAdmin();
  await srv.fetchProgram(api);
  const d = (await api('GET', '/api/data')).data;
  assert.ok(d.shows.some((s) => s.source === 'searchch' && s.cinema === 'pathe'));
  assert.ok(d.cinemas.some((c) => c.id === 'pathe'));
  assert.equal(d.sources.find((s) => s.id === 'searchch').credit.label, 'Pathé-Programm via search.ch');

  await page.goto(srv.base + '/');
  await page.fill('input[name=name]', 'Admin');
  await page.fill('input[name=password]', 'geheim-123');
  await page.click('button:has-text("Anmelden")');
  await page.waitForSelector('.elsewhere');
  const text = await page.textContent('.elsewhere');
  assert.match(text, /Pathé-Programm via search\.ch/);
  assert.doesNotMatch(text, /Nicht in Reel/);
  assert.doesNotMatch(text, /^0|null/);
  await page.goto(srv.base + '/#film/wie-verhext');
  await page.waitForSelector('.sources-links');
  assert.match(await page.textContent('.sources-links'), /search\.ch/);
  assert.deepEqual(errors, []);
});
