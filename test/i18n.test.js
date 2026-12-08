import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';

let I;
beforeAll(async () => {
  await import('../public/i18n.js');
  await import('../public/locales/fr.js');
  await import('../public/locales/en.js');
  I = globalThis.I18n;
  // Fausse langue à 6 formes de pluriel (arabe), enregistrée sans toucher au code.
  I.LOCALES.ar = { name: 'العربية', dir: 'rtl', intl: 'ar' };
  I.register('ar', {
    'test.apples_zero': 'zero', 'test.apples_one': 'one', 'test.apples_two': 'two',
    'test.apples_few': 'few {n}', 'test.apples_many': 'many {n}', 'test.apples_other': 'other {n}',
  });
});
afterEach(() => { I.setLocale('fr'); vi.restoreAllMocks(); });

describe('registre', () => {
  it('fr et en livrées avec intl et dir', () => {
    expect(I.LOCALES.fr).toEqual({ name: 'Français', dir: 'ltr', intl: 'fr-FR' });
    expect(I.LOCALES.en).toEqual({ name: 'English', dir: 'ltr', intl: 'en-GB' });
  });
  it('ajouter une langue = une entrée + register', () => {
    I.LOCALES.eo = { name: 'Esperanto', dir: 'ltr', intl: 'eo' };
    I.register('eo', { 'ui.common.ok': 'Bone' });
    expect(I.t('ui.common.ok', {}, 'eo')).toBe('Bone');
    expect(I.detect(['eo-XX'])).toBe('eo');
    delete I.LOCALES.eo;
  });
  it('setLocale/getLocale, langue inconnue ignorée', () => {
    I.setLocale('en');
    expect(I.getLocale()).toBe('en');
    expect(I.t('ui.common.cancel')).toBe('Cancel');
    I.setLocale('xx');
    expect(I.getLocale()).toBe('en');
  });
  it('noms hérités d\'Object (constructor, __proto__, toString) refusés comme langues', () => {
    for (const code of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      expect(I.setLocale(code), code).toBe('fr');
      expect(I.dirOf(code)).toBe('ltr');
      expect(I.t('ui.common.cancel', null, code)).toBe('Annuler');
      expect(I.fmtNumber(1.5, undefined, code)).toBe('1,5');
    }
  });
  it('dirOf', () => {
    expect(I.dirOf('fr')).toBe('ltr');
    expect(I.dirOf('ar')).toBe('rtl');
    expect(I.dirOf('zz')).toBe('ltr');
  });
});

describe('t()', () => {
  beforeAll(() => {
    I.register('fr', { 'test.hello': 'Bonjour {name}, {name} !', 'test.notes_one': '{n} note', 'test.notes_other': '{n} notes', 'test.onlyfr': 'Seulement fr' });
    I.register('en', { 'test.hello': 'Hello {name}', 'test.notes_one': '{n} grade', 'test.notes_other': '{n} grades' });
  });
  it('interpolation (toutes occurrences, paramètre absent laissé tel quel)', () => {
    expect(I.t('test.hello', { name: 'Léa' })).toBe('Bonjour Léa, Léa !');
    expect(I.t('test.hello', {}, 'en')).toBe('Hello {name}');
  });
  it('pluriels fr (0 et 1 au singulier) et en', () => {
    expect(I.t('test.notes', { n: 0 })).toBe('0 note');
    expect(I.t('test.notes', { n: 1 })).toBe('1 note');
    expect(I.t('test.notes', { n: 2 })).toBe('2 notes');
    expect(I.t('test.notes', { n: 0 }, 'en')).toBe('0 grades');
    expect(I.t('test.notes', { n: 1 }, 'en')).toBe('1 grade');
  });
  it('pluriels à 6 formes (ar)', () => {
    const f = n => I.t('test.apples', { n }, 'ar');
    expect([f(0), f(1), f(2), f(3), f(11), f(100)]).toEqual(['zero', 'one', 'two', 'few 3', 'many 11', 'other 100']);
  });
  it('forme manquante → _other', () => {
    I.register('ar', { 'test.solo_other': 'autre {n}' });
    expect(I.t('test.solo', { n: 1 }, 'ar')).toBe('autre 1');
  });
  it('repli: langue → (en →) fr → clé, sans exception', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(I.t('test.onlyfr', {}, 'en')).toBe('Seulement fr');
    expect(I.t('test.nope', {}, 'en')).toBe('test.nope');
    expect(I.t('test.nope', { n: 2 })).toBe('test.nope');
    expect(I.t(undefined)).toBe('');
  });
});

describe('detect()', () => {
  it('meilleure correspondance, repli en (tâche 3 langues: était fr; détails dans i18n-detect.test.js)', () => {
    expect(I.detect(['en-US', 'fr'])).toBe('en');
    expect(I.detect(['zh-CN', 'EN'])).toBe('en');
    expect(I.detect(['fr-CA'])).toBe('fr');
    expect(I.detect(['ja'])).toBe('en');
    expect(I.detect([])).toBe('en');
    expect(I.detect(undefined)).toBe('en');
  });
});

describe('formats', () => {
  const d = new Date(Date.UTC(2026, 10, 20, 14, 5));
  const opts = { timeZone: 'Europe/Paris' };
  it('fmtDate par langue', () => {
    expect(I.fmtDate(d, { ...opts, day: 'numeric', month: 'long' })).toBe('20 novembre');
    expect(I.fmtDate(d.getTime(), { ...opts, day: 'numeric', month: 'long' }, 'en')).toBe('20 November');
  });
  it('fmtTime par langue', () => {
    expect(I.fmtTime(d, opts)).toBe('15:05');
    I.setLocale('en');
    expect(I.fmtTime(d, { ...opts, hour12: true })).toMatch(/^3:05\spm$/i);
  });
  it('fmtNumber par langue', () => {
    expect(I.fmtNumber(1234.5)).toMatch(/^1\s234,5$/);
    expect(I.fmtNumber(1234.5, {}, 'en')).toBe('1,234.5');
  });
  it('fmtList par langue', () => {
    expect(I.fmtList(['Léa', 'Tom', 'Zoé'])).toBe('Léa, Tom et Zoé');
    expect(I.fmtList(['Léa', 'Tom', 'Zoé'], {}, 'en')).toBe('Léa, Tom and Zoé');
  });
});

describe('checkParity', () => {
  it('détecte clé manquante, clé en trop, paramètres différents, pluriel incomplet', () => {
    const base = { a: 'x {n}', b: 'y', 'c_one': '{n} c', 'c_other': '{n} cs' };
    expect(I.checkParity(base, { a: 'X {n}', b: 'Y', 'c_one': '{n} C', 'c_other': '{n} Cs' }, 'en')).toEqual([]);
    const errs = I.checkParity(base, { a: 'X {count}', 'c_other': '{n} Cs', z: 'Z' }, 'en');
    expect(errs.some(e => e.includes('b') && /manquante/.test(e))).toBe(true);
    expect(errs.some(e => e.includes('z') && /en trop/.test(e))).toBe(true);
    expect(errs.some(e => e.includes('a') && /param/.test(e))).toBe(true);
    expect(errs.some(e => e.includes('c') && /pluriel/.test(e))).toBe(true);
  });
  it('pluriel complet exigé selon la langue cible (ar: 6 formes)', () => {
    const base = { 'k_one': '{n}', 'k_other': '{n}' };
    expect(I.checkParity(base, { 'k_one': '{n}', 'k_other': '{n}' }, 'ar').some(e => /pluriel/.test(e))).toBe(true);
  });
  it('dictionnaires livrés: en a la parité avec fr', () => {
    const fr = Object.fromEntries(Object.entries(I.dict('fr')).filter(([k]) => !k.startsWith('test.')));
    const en = Object.fromEntries(Object.entries(I.dict('en')).filter(([k]) => !k.startsWith('test.')));
    expect(Object.keys(fr).length).toBeGreaterThan(0);
    expect(I.checkParity(fr, en, 'en')).toEqual([]);
    expect(fr['ui.lang.fr']).toBe('Français');
    expect(en['ui.lang.en']).toBe('English');
  });
});
