import fs from 'node:fs';
import { test, expect, settings, newFamily, settle, instrument, task, DAY } from './helpers.js';
import { contrastAudit, inputsAudit, SIMS } from './audits.js';

// Tâche 6 i18n: garde-fou final. Navigateur `en-GB`, famille créée en anglais, données anglaises: TOUS les écrans parent
// et enfant (traversée de theme-screens.spec.js), formulaires et fenêtres ouverts, alert/confirm/prompt, attributs
// aria-label/title/placeholder/alt, valeurs des champs, options des listes et <title>: aucun texte français (accents, mots courants).
// Hors détection: le nom natif « Français » du sélecteur de langue (voulu). Rejoue aussi, en anglais clair et sombre,
// l'audit de contraste (theme-screens) et celui des champs de saisie (inputs-overflow); captures à 375 px dans
// docs/ux-screenshots/en-<écran>-<light|dark>.png (ignorées par git).
//
// Tâche 4 (niveaux et langues): le même parcours est rejoué en espagnol et en allemand (navigateur es-ES / de-DE, famille
// créée dans la langue, données dans la langue), à 375 et 320 px, clair et sombre. Détection de reliquats pour es/de:
// accents propres au français, mots français et anglais courants qui n'existent ni en espagnol ni en allemand (les mots
// communs aux deux langues — « no », « la », « gold », « level », « name », « total »… — sont volontairement hors liste);
// plus un audit de débordement (texte coupé dans un bouton/onglet/pastille, défilement horizontal de la page).
// Captures dans docs/i18n-screenshots/<langue>-<largeur>-<écran>-<clair|sombre>.png (ignorées par git).
const OUT = 'docs/ux-screenshots';
const OUT_I18N = 'docs/i18n-screenshots';
const FR_CHARS = /[àâçéèêëîïôûùüÿœæ]/i;
const FR_WORDS = /\b(le|la|les|des|du|une|et|est|pour|avec|dans|sur|pas|sans|par|vous|ton|ta|tes|mes|ou|aucun|aucune|enfant|enfants|quête|quêtes|tâche|tâches|boutique|niveau|niv|famille|prénom|connexion|connecter|déconnexion|mot de passe|valider|refuser|annuler|modifier|enregistrer|ajouter|assigner|supprimer|retirer|inviter|nouveau|nouvel|nouvelle|modèle|modèles|rappel|rappels|heure|tous|toutes|moyenne|matière|matières|prix|réservé|acheter|achats|proposé|soumise|refusées|approuvées|requis|lun|mer|jeu|ven|sam|dim|quotidienne|hebdomadaire|mensuelle|statistiques|récompenses|appréciations?|bien|tres|très|assez|nom|défaut|semaine|mois|jour|jours|aujourd|hier|chargement|indisponibles?|apparence|couleur|thème|clair|langue|sécurité|compte|propriétaire|invité|gérer|enregistré|erreur|cahier|tb|ab)\b/i;

// es/de: (« des » est exclu: génitif allemand) ni accents propres au français (é est aussi espagnol, ü allemand), ni mots français/anglais absents de ces langues
const FR_CHARS_ES_DE = /[àâçèêëîïôûùÿœæ]/i;
const FR_EN_WORDS_ES_DE = /\b(les|une|est|pour|avec|dans|vous|ton|tes|aucun|aucune|enfants?|quêtes?|tâches?|boutique|niveau|famille|valider|refuser|annuler|modifier|enregistrer|ajouter|supprimer|nouveau|nouvelle|rappels?|heure|très|assez|défaut|semaine|mois|jours?|couleur|thème|langue|sécurité|compte|propriétaire|invité|the|and|your|you|with|not|this|that|are|was|have|from|please|delete|cancel|save|add|new|child|children|quests?|grades?|settings|required|invalid|loading|reminders?|events|pending|approve|approved|reject|rejected|penalt(?:y|ies)|subject|average|family|frequency|weekly|monthly|search|edit|next|locked|sign|log ?in|log ?out|password|to review|to do|done)\b/i;
// it/pt (« password » est aussi italien, hors liste): leurs accents (à è ì ò ù, â ê ô ç ã õ) sont aussi français: détection par mots seulement (français et anglais absents de ces langues)
const FR_CHARS_IT_PT = /(?!)/;
const FR_EN_WORDS_IT_PT = /\b(les|une|est|pour|avec|dans|vous|ton|tes|aucun|aucune|enfants?|quêtes?|tâches?|boutique|niveau|famille|valider|refuser|annuler|modifier|enregistrer|ajouter|supprimer|nouveau|nouvelle|rappels?|heure|très|assez|défaut|semaine|mois|jours?|couleur|thème|langue|sécurité|compte|propriétaire|invité|the|and|your|you|with|not|this|that|are|was|have|from|please|delete|cancel|save|add|new|child|children|quests?|grades?|settings|required|invalid|loading|reminders?|events|pending|approve|approved|reject|rejected|penalt(?:y|ies)|subject|average|family|frequency|weekly|monthly|search|edit|next|locked|log ?in|log ?out|to review|to do|done)\b/i;
// ar (tâche 6): toute lettre latine est un reliquat, hors sigle XP, marque, données saisies par le test (prénoms
// Emma/Lucas — en capitales par CSS —, nom « Parent », famille Fam…, adresses e-mail, saisies « abc »/« zzz », détail
// « network » du toast simulé, identifiants de démonstration) et noms natifs des langues
const LATIN_AR = /[A-Za-zÀ-ÖØ-öø-ÿ]/;
const NONE = /(?!)/;
const AR_OK = /\S+@\S+|\bXP\b|DailyKids( Quest)?( IV)?|\b(Emma|Lucas|Parent|abc|zzz|network|demo)\b|\bFam\d+x\d+\b/gi;
const frenchIn = (page, [chars_, words_, strip_] = [FR_CHARS.source, FR_WORDS.source]) => page.evaluate(([c, w, st]) => {
  const chars = new RegExp(c, 'i'), words = new RegExp(w, 'i'), strip = st ? new RegExp(st, 'gi') : null;
  const texts = [document.title, ...document.body.innerText.split('\n')];
  for (const el of document.querySelectorAll('[aria-label], [title], [placeholder], [alt]')) {
    if (!el.getClientRects().length) continue;
    for (const a of ['aria-label', 'title', 'placeholder', 'alt']) if (el.getAttribute(a)) texts.push(el.getAttribute(a));
  }
  for (const o of document.querySelectorAll('select option')) texts.push(o.textContent);
  // valeurs des champs (pré-remplis par l'app: barème par défaut…; les contenus saisis du test sont anglais)
  for (const el of document.querySelectorAll('input:not([type=password]):not([type=hidden]):not([type=radio]):not([type=checkbox]), textarea')) if (el.getClientRects().length) texts.push(el.value);
  for (const s of document.querySelectorAll('svg title, svg text')) texts.push(s.textContent);
  const natives = [...Object.values(I18n.LOCALES).map(l => l.name), 'DailyKids Quest IV'];   // noms natifs des langues et marque
  return texts.map(s => s.trim()).filter(s => s && !natives.includes(s)).filter(s => { const v = strip ? s.replace(strip, '') : s; return chars.test(v) || words.test(v); });
}, [chars_, words_, strip_]);
const frenchText = s => FR_CHARS.test(s) || FR_WORDS.test(s);

// débordements: texte coupé dans un contrôle (bouton, onglet, pastille…) ou page plus large que l'écran
const overflowIn = (page, screen) => page.evaluate(screen => {
  const out = [];
  if (document.documentElement.scrollWidth > innerWidth + 1) out.push(`${screen}: la page défile horizontalement (${document.documentElement.scrollWidth} > ${innerWidth})`);
  for (const el of document.querySelectorAll('button, .tag, .tab, nav span, .kicker, label, .btn, summary, option')) {
    if (el.closest('.sr-only')) continue;   // texte réservé aux lecteurs d'écran: coupé exprès
    if (!el.checkVisibility() || !el.getClientRects().length) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'inline') continue;
    const clipped = el.scrollWidth > el.clientWidth + 1 && cs.overflowX !== 'visible';
    const ellipsis = cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1;
    const escapes = el.getBoundingClientRect().right > innerWidth + 1 || el.getBoundingClientRect().left < -1;
    if (clipped || ellipsis || escapes) out.push(`${screen}: ${el.tagName.toLowerCase()}[${(el.dataset.action || el.className || '').toString().slice(0, 30)}] « ${el.textContent.trim().slice(0, 40)} »`);
  }
  return out;
}, screen);

// Données saisies par chaque langue (contenus de l'utilisateur: ils ne doivent pas être pris pour des reliquats).
const DATA = {
  en: { locale: 'en-GB', q: ['Tidy your room', 'Read for 20 minutes', 'Lay the table', 'Swimming', 'Pack your school bag', 'Bake a cake', 'Clean the garage', 'Water the plants'], bin: 'Take out the bins', search: 'clean',
    motif: 'Rude words', brush: 'Brush your teeth', event: 'Holidays', rw: ['Pizza', 'Bike', 'Console', 'Cinema'], pq: 'Wash the car', pr: 'Swimming pool', px: 'Trampoline',
    subj: ['Maths', 'English', 'History', 'Science'], g3: 'B', gradeKid: 'Science' },
  it: { locale: 'it-IT', q: ['Riordinare la camera', 'Leggere per 20 minuti', 'Apparecchiare la tavola', 'Nuoto', 'Preparare lo zaino', 'Fare una torta', 'Pulire il garage', 'Annaffiare le piante'], bin: 'Portare fuori la spazzatura', search: 'pulire',
    motif: 'Parolacce', brush: 'Lavarsi i denti', event: 'Vacanze', rw: ['Pizza', 'Bici', 'Console', 'Cinema'], pq: 'Lavare la macchina', pr: 'Andare in piscina', px: 'Trampolino',
    subj: ['Matematica', 'Inglese', 'Storia', 'Scienze'], g3: 'B', gradeKid: 'Scienze' },
  pt: { locale: 'pt-PT', q: ['Arrumar o quarto', 'Ler durante 20 minutos', 'Pôr a mesa', 'Natação', 'Preparar a mochila', 'Fazer um bolo', 'Limpar a garagem', 'Regar as plantas'], bin: 'Levar o lixo', search: 'limpar',
    motif: 'Palavrões', brush: 'Lavar os dentes', event: 'Férias', rw: ['Pizza', 'Bicicleta', 'Consola', 'Cinema'], pq: 'Lavar o carro', pr: 'Ir à piscina', px: 'Trampolim',
    subj: ['Matemática', 'Inglês', 'História', 'Ciências'], g3: 'B', gradeKid: 'Ciências' },
  es: { locale: 'es-ES', q: ['Ordenar tu cuarto', 'Leer 20 minutos', 'Poner la mesa', 'Natación', 'Preparar la mochila', 'Hacer un pastel', 'Limpiar el garaje', 'Regar las plantas'], bin: 'Sacar la basura', search: 'limpiar',
    motif: 'Palabrotas', brush: 'Lavarse los dientes', event: 'Vacaciones', rw: ['Pizza', 'Bici', 'Consola', 'Cine'], pq: 'Lavar el coche', pr: 'Ir a la piscina', px: 'Trampolín',
    subj: ['Matemáticas', 'Inglés', 'Historia', 'Ciencias'], g3: 'B', gradeKid: 'Ciencias' },
  ar: { locale: 'ar-EG', q: ['ترتيب غرفتك', 'القراءة 20 دقيقة', 'تجهيز المائدة', 'السباحة', 'تحضير الحقيبة المدرسية', 'خَبز كعكة', 'تنظيف المرأب', 'سقي النباتات'], bin: 'إخراج القمامة', search: 'تنظيف',
    motif: 'كلمات نابية', brush: 'تنظيف الأسنان', event: 'العطلة', rw: ['بيتزا', 'دراجة', 'جهاز ألعاب', 'سينما'], pq: 'غسل السيارة', pr: 'المسبح', px: 'ترامبولين',
    subj: ['الرياضيات', 'الإنجليزية', 'التاريخ', 'العلوم'], g3: 'جيد', gradeKid: 'العلوم' },
  de: { locale: 'de-DE', q: ['Zimmer aufräumen', '20 Minuten lesen', 'Tisch decken', 'Schwimmen', 'Schulranzen packen', 'Kuchen backen', 'Garage aufräumen', 'Pflanzen gießen'], bin: 'Müll rausbringen', search: 'garage',
    motif: 'Schimpfwörter', brush: 'Zähne putzen', event: 'Ferien', rw: ['Pizza', 'Fahrrad', 'Konsole', 'Kino'], pq: 'Auto waschen', pr: 'Schwimmbad', px: 'Trampolin',
    subj: ['Mathe', 'Englisch', 'Geschichte', 'Naturkunde'], g3: 'G', gradeKid: 'Naturkunde' },
};

const T0 = Date.now();
const fixture = D => fam => {
  const [emma, lucas] = fam.children;
  emma.xp = 130; emma.gold = 100;
  emma.tasks = [
    task(D.q[0], 10, 5),
    task(D.q[1], 15, 5, { done: true }),
    task(D.q[2], 5, 2, { done: true, completedAt: T0 - 60 * 1000 }),
    task(D.q[3], 20, 10, { frequency: 'weekly' }),
    task(D.q[4], 5, 2, { frequency: 'weekly' }),
    task(D.q[5], 10, 5, { frequency: 'monthly' }),
    task(D.q[6], 30, 15, { frequency: 'unique' }),
    task(D.q[7], 5, 1),
  ];
  emma.sanctions = [{ motif: D.motif, gold: 5, date: T0 - DAY }];
  lucas.tasks = [task(D.brush, 5, 1, { done: true, completedAt: T0 - 2 * DAY })];
  fam.taskRequests = [{ child: 'Emma', taskIndex: 1, taskName: D.q[1], xp: 15, gold: 5, status: 'pending', submittedAt: T0 }];
  fam.questList = [{ id: 'q1', icon: '⭐', name: D.bin, xp: 5, gold: 1, frequency: 'daily' }];
  fam.reminders = [{ id: 'rem1', childId: emma.id, questName: D.q[0], days: [0, 2, 4], time: '17:30', enabled: true }];
  const day = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
  fam.events = [{ id: 'ev1', name: D.event, start: day, end: day, xpMult: 2, goldMult: 1.5, childIds: [] }];
  fam.rewards = [
    { id: 'r1', icon: '🍕', name: D.rw[0], cost: 10, lvl: 1 },
    { id: 'r2', icon: '🚲', name: D.rw[1], cost: 500, lvl: 1 },
    { id: 'r3', icon: '🎮', name: D.rw[2], cost: 50, lvl: 9 },
    { id: 'r4', icon: '🎬', name: D.rw[3], cost: 30, lvl: 1, childIds: [emma.id], prices: { [emma.id]: 25 } },
  ];
  fam.requests = [
    { child: 'Emma', name: D.rw[3], cost: 25, icon: '🎬', status: 'pending', submittedAt: T0 },
    { child: 'Emma', name: D.rw[0], cost: 10, icon: '🍕', status: 'approved', purchaseDate: T0 - DAY },
    { child: 'Emma', name: D.rw[1], cost: 500, icon: '🚲', status: 'refused', submittedAt: T0 - 2 * DAY },
  ];
  fam.sanctionsList = [{ name: D.motif, gold: 5 }];
  fam.proposals = [
    { id: 'pq', child: 'Emma', name: D.pq, type: 'quest', status: 'pending' },
    { id: 'pr', child: 'Emma', name: D.pr, cost: 60, type: 'reward', status: 'pending' },
    { id: 'px', child: 'Emma', name: D.px, cost: 900, type: 'reward', status: 'refused' },
  ];
  fam.gradeRequests = [
    { id: 'e1', child: 'Emma', subject: D.subj[0], grade: '15,5', gold: 10, status: 'approved', submittedAt: T0 - 3 * DAY, approvedAt: T0 - 3 * DAY },
    { id: 'e2', child: 'Emma', subject: D.subj[0], grade: '17', gold: 10, status: 'approved', submittedAt: T0 - DAY, approvedAt: T0 - DAY },
    { id: 'e3', child: 'Emma', subject: D.subj[1], grade: D.g3, gold: 5, status: 'approved', submittedAt: T0 - 2 * DAY, approvedAt: T0 - 2 * DAY },
    { id: 'p1', child: 'Emma', subject: D.subj[2], grade: '12', gold: 20, status: 'pending', submittedAt: T0 },
    { id: 'x1', child: 'Emma', subject: D.subj[3], grade: '8', gold: 50, status: 'refused', submittedAt: T0 - DAY },
  ];
};

const nav = async (p, id) => { await p.locator(`nav button[data-tab="${id}"]`).click(); await settle(p); };
const qsec = async (p, id) => { await nav(p, 'taches'); await p.locator(`[data-action="quest-section"][data-section="${id}"]`).click(); await settle(p); };
const sect = async (p, id) => { await settings(p); await p.locator(`[data-action="settings-open"][data-section="${id}"]`).click(); await settle(p); };
const T = (p, key) => p.evaluate(k => t(k), key);
const NAMES = { en: 'en', es: 'es', de: 'de' };

// (langue, largeur): en 375 px seulement; es et de aussi à 320 px
const RUNS = [['en', 375], ['es', 375], ['es', 320], ['de', 375], ['de', 320], ['it', 375], ['it', 320], ['pt', 375], ['pt', 320], ['ar', 375], ['ar', 320]];
const DETECT = { es: [FR_CHARS_ES_DE, FR_EN_WORDS_ES_DE], de: [FR_CHARS_ES_DE, FR_EN_WORDS_ES_DE], it: [FR_CHARS_IT_PT, FR_EN_WORDS_IT_PT], pt: [FR_CHARS_IT_PT, FR_EN_WORDS_IT_PT], ar: [LATIN_AR, NONE, AR_OK] };
for (const [lang, width] of RUNS) for (const [label, scheme] of [['light', 'light'], ['dark', 'dark']]) {
  test(`${DATA[lang].locale} ${label}: aucun reliquat d'une autre langue, contraste, champs et textes contenus sur tous les écrans (${width} px)`, async ({ browser, request }) => {
    test.setTimeout(300000);
    const D = DATA[lang], isEn = lang === 'en', dir = isEn ? OUT : OUT_I18N, prefix = isEn ? 'en' : `${lang}-${width}`;
    fs.mkdirSync(dir, { recursive: true });
    const detect = isEn ? p => frenchIn(p) : p => frenchIn(p, DETECT[lang].map(r => r.source));
    const foreign = isEn ? frenchText : s => { const [c, w, st] = DETECT[lang], v = st ? s.replace(st, '') : s; return c.test(v) || w.test(v); };
    const opts = { baseURL: 'http://localhost:3100', viewport: { width, height: width === 320 ? 640 : 812 }, colorScheme: scheme, locale: D.locale, hasTouch: true };
    const leaks = [], contrast = [], overflow = [], clipped = [], dialogs = [], errors = [];
    const open = async () => {
      const ctx = await browser.newContext(opts);
      const p = await ctx.newPage();
      p.setDefaultTimeout(15000);
      p.on('pageerror', e => errors.push(e.message));
      p.on('dialog', d => { dialogs.push(d.message()); d.dismiss(); });
      await p.addInitScript(() => addEventListener('DOMContentLoaded', () => {
        const s = document.createElement('style');
        s.textContent = '*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important}';
        document.head.append(s);
      }));
      await instrument(p);
      return { ctx, p };
    };
    const check = async (p, screen, { at, only } = {}) => {
      await settle(p);
      expect(await p.evaluate(() => [document.documentElement.lang, document.documentElement.dataset.mode])).toEqual([lang, scheme]);
      leaks.push(...(await detect(p)).map(s => `${screen}: ${s}`));
      clipped.push(...await overflowIn(p, screen));
      contrast.push(...await contrastAudit(p, screen, only));
      if (at) await p.locator(at).first().evaluate(el => { el.scrollIntoView({ block: 'start' }); scrollBy(0, -90); });
      else await p.evaluate(() => scrollTo(0, 0));
      await p.screenshot({ path: `${dir}/${prefix}-${screen}-${label}.png` });
      if (only) return;
      for (const sim of Object.keys(SIMS)) overflow.push(...await inputsAudit(p, screen, sim));
      await p.evaluate(() => document.getElementById('ios-sim')?.remove());
    };
    const f = await newFamily(request, fixture(D), { lang });

    // connexion / inscription / mot de passe oublié / connexion enfant
    const { ctx: pctx, p: page } = await open();
    await page.goto('/');
    await check(page, 'login');
    await page.locator('#au-email').fill(f.email);
    await page.locator('#au-pass').fill('wrong');
    await page.getByRole('button', { name: await T(page, 'ui.auth.login') }).click();
    await check(page, 'login-error');
    await page.locator('[data-action="auth-toggle"]').click();
    await check(page, 'signup');
    await page.locator('[data-action="auth-toggle"]').click();
    await page.locator('[data-action="show-reset-password"]').click();
    await check(page, 'forgot-password');
    await page.locator('#reset-email').fill(f.email);
    await page.locator('[data-action="reset-password-step1"]').click();
    await expect(page.locator('#reset-code')).toBeVisible();
    await check(page, 'forgot-password-code');
    await page.goto('/');
    await page.getByRole('button', { name: await T(page, 'ui.auth.childTab') }).first().click();
    await check(page, 'child-login');

    // parent: tous les onglets, formulaires et éditeurs ouverts
    await page.goto('/');
    await page.locator('#au-email').fill(f.email);
    await page.locator('#au-pass').fill(f.password);
    await page.getByRole('button', { name: await T(page, 'ui.auth.login') }).click();
    await expect(page.locator('.topbar')).toContainText('Fam');
    await nav(page, 'taches');
    await check(page, 'parent-quests-folded', { at: '#quest-groups' });      // « Done » folded (parent default)
    await page.locator('#quest-search').fill(D.search);                       // active search (8+ quests)
    await check(page, 'parent-quests-search', { at: '.quest-search' });
    await page.locator('#quest-search').fill('zzz');
    await check(page, 'parent-quests-search-empty', { at: '.quest-search' });
    await page.locator('[data-action="quest-search-clear"]').click();
    for (const h of await page.locator('#main .quest-group-head[aria-expanded="false"]').all()) await h.click();   // sections dépliées
    await page.locator('[data-action="quest-add-toggle"]').click();
    await check(page, 'parent-quests');
    await page.locator('#quest-add-form [data-action="add-task"]').click();
    await qsec(page, 'reminders');
    await check(page, 'parent-quests-reminder', { at: '#rem-time' });
    await page.locator('[data-action="add-reminder"]').click();
    await qsec(page, 'events');
    await page.locator('[data-action="edit-event"]').first().click();
    await check(page, 'parent-quests-event', { at: '#ev-name' });
    await qsec(page, 'templates');
    await check(page, 'parent-quests-templates', { at: '#qd-name' });
    await qsec(page, 'quests');
    await page.locator('[data-action="remind-task"]').first().click();
    await expect(page.locator('#flash')).toBeVisible();
    await check(page, 'parent-quests-flash', { only: '#flash' });
    await nav(page, 'inbox');
    await page.locator('#grade-note-p1').fill('abc');
    await page.locator('[data-action="approve-grade"]').click();
    await settle(page);
    await check(page, 'parent-inbox');
    await check(page, 'parent-inbox-proposals', { at: '.quest-xp-0' });
    await page.locator('.inbox-chip', { hasText: 'Lucas' }).click();   // filtre sur un enfant: état vide
    await check(page, 'parent-inbox-filtered');
    await page.locator('.inbox-chip', { hasText: 'Emma' }).click();
    await check(page, 'parent-inbox-emma');
    await page.locator('.inbox-chip').first().click();
    await nav(page, 'stats');                                  // historique des notes: Statistiques > Notes
    await page.locator('.grade-approved [data-action="edit-grade"]').first().click();
    await page.locator('details.grade-refused').evaluate(d => { d.open = true; });
    await check(page, 'parent-grades', { at: '#grade-history' });
    await check(page, 'parent-grades-editor', { at: '.grade-approved .input' });
    await nav(page, 'sanctions');
    await check(page, 'parent-shop');
    await page.locator('.reward-row details').evaluateAll(ds => ds.forEach(d => { d.open = true; }));
    await check(page, 'parent-shop-items', { at: '#new-reward-name' });
    await check(page, 'parent-shop-history', { at: '.purchase-history' });
    await page.locator('[data-action="add-reward"]').click();
    await page.locator('[data-action="add-sanction-def"]').click();
    await nav(page, 'stats');
    await expect(page.locator('#chart-tasks-per-day svg')).toBeVisible();
    await check(page, 'parent-stats');
    await check(page, 'parent-stats-charts', { at: '#chart-top-tasks' });
    for (const id of ['grades', 'rewards', 'sanctions']) {
      await page.locator(`[data-xs-tab="${id}"]`).click();
      await settle(page);
      await expect(page.locator('#xs-stats .xs-boxes')).toBeVisible();
      await check(page, `parent-stats-${id}`, { at: '#xs-stats' });
    }
    await sect(page, 'children');
    await page.locator('[data-action="ap-child"]').first().click();
    await check(page, 'parent-children');
    await page.locator('[data-action="add-child"]').click();
    await page.locator('[data-action="del-child"]').first().click();
    await page.locator('[data-action="reset-child-pin"]').first().click();
    await settings(page);
    await check(page, 'parent-settings');
    await sect(page, 'appearance');
    await check(page, 'parent-family-appearance', { at: '#ap-self' });
    await sect(page, 'notifications');
    await check(page, 'parent-settings-notifications');
    await sect(page, 'scale');
    await check(page, 'parent-family-ratings', { at: '[data-action="reset-scale"]' });
    await sect(page, 'levels');
    await check(page, 'parent-levels');
    await sect(page, 'account');
    await check(page, 'parent-family-security', { at: '#change-password-new' });
    await sect(page, 'family');
    await check(page, 'parent-family');
    await page.locator('[data-action="add-family"]').click();
    await page.locator('#invite-email').fill('grandma@example.com');
    await page.locator('[data-action="invite-adult"]').click();
    await settle(page);
    await page.locator('[data-action="remove-adult"]').first().click();
    await check(page, 'parent-family-adults', { at: '#invite-email' });

    // vue enfant sur l'appareil du parent: verrou, saisie du PIN, puis déverrouillage parent
    await page.locator('#role-seg label', { hasText: await T(page, 'ui.role.child') }).click();
    await check(page, 'child-lock');
    await page.getByRole('button', { name: await T(page, 'ui.lock.enter') }).click();
    await expect(page.locator('#pin-input-1')).toBeVisible();
    await check(page, 'pin');
    await page.reload();
    await expect(page.locator('#pu-pass')).toBeVisible();
    await check(page, 'unlock');
    await pctx.close();

    // création du PIN (enfant sans code)
    const g = await newFamily(request, fam => { fam.children[0].pin = null; }, { lang });
    const { ctx: gctx, p: p2 } = await open();
    await p2.goto('/');
    await p2.locator('#au-email').fill(g.email);
    await p2.locator('#au-pass').fill(g.password);
    await p2.getByRole('button', { name: await T(p2, 'ui.auth.login') }).click();
    await expect(p2.locator('.topbar')).toContainText('Fam');
    await nav(p2, 'inbox');                                  // nothing to review: empty state
    await check(p2, 'parent-inbox-empty');
    await p2.locator('#role-seg label', { hasText: await T(p2, 'ui.role.child') }).click();
    await p2.getByRole('button', { name: await T(p2, 'ui.lock.create') }).click();
    await expect(p2.locator('#pin-input-2')).toBeVisible();
    await check(p2, 'create-pin');
    await gctx.close();

    // enfant
    const { ctx: kctx, p: kid } = await open();
    await kid.goto('/');
    await kid.getByRole('button', { name: await T(kid, 'ui.auth.childTab') }).first().click();
    await kid.locator('#ec-famname').fill(f.familyName);
    await kid.locator('#ec-name').fill('Emma');
    await kid.locator('#ec-pin').fill('1234');
    await kid.getByRole('button', { name: await T(kid, 'ui.auth.login') }).click();
    await expect(kid.locator('#main')).toContainText('Emma');
    await kid.locator('[data-action="ap-toggle"]').click();
    await check(kid, 'child-quests');
    await check(kid, 'child-appearance', { at: '#ap-self' });
    await kid.locator('[data-action="toggle-task"]').first().click();      // ticked quest: confirmation + « Done »
    await expect(kid.locator('#flash')).toBeVisible();
    await check(kid, 'child-quest-ticked', { at: '.quest-group[data-freq="done"]' });
    await nav(kid, 'notes');
    await kid.locator('#grade-subject').fill(D.gradeKid);
    await kid.locator('#grade-value').fill('abc');
    await kid.locator('[data-action="submit-grade"]').click();
    await expect(kid.locator('#grade-error')).toBeVisible();
    await check(kid, 'child-grades');
    await check(kid, 'child-grades-form', { at: '#grade-error' });
    await nav(kid, 'recompenses');
    await check(kid, 'child-shop');
    await check(kid, 'child-shop-purchases', { at: '#proposal-name' });
    await kid.getByRole('button', { name: await T(kid, 'ui.shop.send') }).click();
    await nav(kid, 'accueil');
    await kid.getByRole('button', { name: await T(kid, 'ui.home.propose') }).click();
    await kid.locator('[data-action="toggle-task"]').first().click();
    await settle(kid);
    await kid.evaluate(() => { flash(t('ui.task.reminderSent', { name: 'Emma' })); toast(true, 'network'); celebrate(esc(t('ui.celebrate.level', { level: 3 }))); });
    await check(kid, 'popups', { only: '#flash, #toast, .lvlup-badge' });
    await kctx.close();

    expect(errors, 'erreurs JavaScript').toEqual([]);
    expect(dialogs.length, 'fenêtres déclenchées').toBeGreaterThanOrEqual(8);
    expect(dialogs.filter(foreign), 'alert/confirm/prompt dans une autre langue').toEqual([]);
    expect(leaks, `texte d'une autre langue en ${lang} ${label}`).toEqual([]);
    expect(contrast, `textes illisibles en ${lang} ${label}`).toEqual([]);
    expect(clipped, `textes coupés ou hors écran en ${lang} ${width} px ${label}`).toEqual([]);
    expect(overflow, `champs qui débordent en ${lang} ${label}`).toEqual([]);
  });
}
