# Niveaux par enfant, nouvelles langues, langue du système — Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Spec: `docs/superpowers/specs/2026-12-07-levels-languages-design.md` (lis-la en entier).

**Goal:** niveaux réglables par enfant (effectifs dans l'application), langues es/ar/de/it/pt, langue du système par défaut (Automatique).
**Architecture:** `public/levels.js` (pur) + action `setLevelCosts` + rubrique Réglages « Niveaux »; registre `I18n.LOCALES` étendu + dictionnaires `public/locales/*.js`; langue `auto` avec `detectedLanguage` serveur.
**Tech Stack:** vanilla JS PWA, Express/SQLite, vitest (`CI=1 npx vitest run`), Playwright (`CHROMIUM_PATH=/home/yansu/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome npm run test:e2e`).

## Global Constraints
- TDD strict (RED constaté puis GREEN, sorties reportées). Branche `feat/levels-langs`; commits locaux, JAMAIS de push; ne pas toucher `data/dailykids.db` ni au conteneur podman `dailykids` (8123); ne pas commiter `test-results/`, `docs/*-screenshots/`.
- Trailer de commit EXACT: `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Aucun test existant ne change d'attendu (adapter seulement un sélecteur/navigation si l'UI les déplace). Textes fr existants inchangés.
- i18n: tout nouveau texte via `t('ui.…')`; chaque clé ajoutée en fr ET en (et dans les langues déjà présentes) avec parité stricte (`I18n.checkParity`); `esc()` après interpolation; RTL: propriétés logiques; thèmes: variables CSS, contraste AA; 320/375 px sans débordement; champs ≥ 16 px.
- Données existantes: aucune migration destructive; l'XP reste le total cumulé; le défaut sans configuration = 100 XP par niveau (comportement actuel).
- Fin de tâche: vitest complet ET e2e complète verts.

---
### Task 1: `Levels` + serveur
**Files:** Create `public/levels.js`, `test/levels.test.js`, `test/level-costs.test.js`; Modify `src/core.mjs`, `public/index.html` (balise script seulement).
- [ ] Tests RED (voir « Tests » de la spec) puis implémenter `Levels`, `setLevelCosts`, conservation par `saveFamily` (modèle `appearance`/`language` commit 3ddc601, `setProfile`), `levelCosts`/`levelDefault` dans `me`/familles; commit `feat(levels): tableau de niveaux par enfant (module et serveur)`.

### Task 2: client — niveaux effectifs + rubrique « Niveaux »
**Files:** Modify `public/index.html`, `public/styles.css`, `public/locales/fr.js`, `en.js`; Create `e2e/levels.spec.js`.
- [ ] Remplacer `level()`/`LVL_XP` partout par `Levels` (enfant concerné); rubrique « Niveaux » dans Réglages (UI de la spec); tests e2e RED→GREEN (génération, édition libre, retour au défaut, effet sur niveau/barre/célébration/déverrouillage d'un article, synchro entre deux appareils, 320/375 px, fr/en, clair/sombre); commit `feat(levels): niveaux effectifs et rubrique Réglages Niveaux`.

### Task 3: infrastructure des langues (registre, détection, Automatique)
**Files:** Modify `public/i18n.js`, `public/index.html`, `public/styles.css`, `public/sw.js`, `src/core.mjs`, `public/locales/*.js`; Create `test/i18n-detect.test.js`, `e2e/i18n-auto.spec.js`.
- [ ] Ajouter au registre es/ar/de/it/pt (dictionnaires ENCORE vides: repli fr→en puis clé; ajoute le repli en dans `t()` pour les langues sans clé: langue → fr? NON: ordre de repli = langue → en → fr → clé), `detect` ordonné + régional + repli en, `language: 'auto'` + `detectedLanguage` serveur + destinataires push/e-mail (spec § 3), option « Automatique » (`ui.lang.auto`) en tête du sélecteur et par défaut des nouveaux profils, `languagechange`, police arabe de repli (`:lang(ar)`), `dir` depuis le registre. Tests RED→GREEN; commit `feat(i18n): langues du système, option Automatique et registre étendu`.

### Task 4: traductions espagnol et allemand
**Files:** Create `public/locales/es.js`, `public/locales/de.js`; Modify `public/index.html` (balises script), `public/sw.js`/`src/core.mjs` (chargement des locales), tests i18n.
- [ ] Traduire TOUTES les clés de `fr.js`/`en.js` (ui, api, push, mail, seed) en es puis de: naturel et concis, vocabulaire cohérent (quête, XP, or, niveau, boutique…), pluriels `_one/_other`, paramètres intacts, parité (`I18n.checkParity`), pas de texte français/anglais résiduel; tests: parité, anti-fuite par langue (étendre `e2e/i18n-leaks.spec.js`/`test/i18n-leaks.test.js` à une liste de langues), contraste/débordement dans chaque langue; captures (ignorées) REGARDÉES; commit `feat(i18n): espagnol et allemand`.

### Task 5: traductions italien et portugais
Même méthode que la tâche 4 pour `it.js` et `pt.js` (pt-PT par défaut, formulations neutres compréhensibles au Brésil); commit `feat(i18n): italien et portugais`.

### Task 6: arabe (RTL)
**Files:** Create `public/locales/ar.js`; Modify styles/polices, tests.
- [ ] Traduire toutes les clés en arabe standard moderne, pluriels à 6 formes pour les clés `_one/_other` concernées (`_zero/_one/_two/_few/_many/_other`), nombres en chiffres latins; vérifier le rendu RTL RÉEL sur tous les écrans (captures 375 px clair/sombre, regardées): sens des flèches, barres de progression, onglets, pastilles, swipe, formulaires, texte bidirectionnel (noms latins dans une phrase arabe via `dir="auto"`/`<bdi>` pour valeurs interpolées), police arabe, débordement; corriger tout défaut de mise en page; tests (parité, anti-fuite, débordement, RTL, swipe); commit `feat(i18n): arabe (droite à gauche)`.

### Task 7: finitions et audits transverses
- [ ] Audits dans les 7 langues sur tous les écrans (anti-fuite, contraste, débordement); notes README sur la relecture des traductions par des locuteurs; captures; `.gitignore` des captures; commit `feat(i18n): audits des 7 langues et finitions`.
