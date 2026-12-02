// Non-fuite des clés côté client: toute clé `ui.*`/`api.*` citée dans public/index.html (t('…'), data-i18n="…",
// tableaux de clés) existe en fr ET en en, et les dictionnaires sont à parité.
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';

const HTML = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
let I;
beforeAll(async () => {
  await import('../public/i18n.js');
  await import('../public/locales/fr.js');
  await import('../public/locales/en.js');
  I = globalThis.I18n;
});

const used = [...new Set([...HTML.matchAll(/['"]((?:ui|api)\.[A-Za-z0-9_.]+)['"]/g)].map(m => m[1]))];
const has = (d, k) => k in d || `${k}_other` in d;

describe('clés utilisées par index.html', () => {
  it('le scan trouve les clés (garde-fou du scan)', () => {
    expect(used.length).toBeGreaterThan(100);
    expect(used).toContain('ui.auth.login');
    expect(used).toContain('ui.topbar.logout');   // data-i18n
  });
  it('chaque clé existe en fr et en en', () => {
    expect(used.filter(k => !has(I.dict('fr'), k))).toEqual([]);
    expect(used.filter(k => !has(I.dict('en'), k))).toEqual([]);
  });
  it('aucune clé dynamique (concaténation) dans t()', () => {
    expect([...HTML.matchAll(/\bt\(\s*['"][\w.]*['"]\s*\+/g)].map(m => m[0])).toEqual([]);
  });
  it('parité fr/en', () => {
    expect(I.checkParity(I.dict('fr'), I.dict('en'), 'en')).toEqual([]);
  });
});
