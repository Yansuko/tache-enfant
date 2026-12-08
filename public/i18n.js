// Traductions: registre des langues, t() (interpolation + pluriels Intl), formats Intl, parité des dictionnaires.
// Script classique: expose globalThis.I18n (navigateur, service worker, Node). Ajouter une langue = une entrée dans
// LOCALES + public/locales/<code>.js qui appelle I18n.register(code, dict).
(function (g) {
  const LOCALES = {
    fr: { name: 'Français', dir: 'ltr', intl: 'fr-FR' },
    en: { name: 'English', dir: 'ltr', intl: 'en-GB' },
    es: { name: 'Español', dir: 'ltr', intl: 'es-ES' },
    ar: { name: 'العربية', dir: 'rtl', intl: 'ar-u-nu-latn' },   // chiffres latins
    de: { name: 'Deutsch', dir: 'ltr', intl: 'de-DE' },
    it: { name: 'Italiano', dir: 'ltr', intl: 'it-IT' },
    pt: { name: 'Português', dir: 'ltr', intl: 'pt-PT' },
  };
  const DEFAULT = 'fr';
  const FORMS = ['zero', 'one', 'two', 'few', 'many', 'other'];
  const dicts = {};
  const warned = new Set();
  let current = DEFAULT;

  const known = code => typeof code === 'string' && Object.hasOwn(LOCALES, code);   // pas constructor, __proto__…
  const intlOf = code => (known(code) ? LOCALES[code] : LOCALES[DEFAULT]).intl;
  const pick = lang => (known(lang) ? lang : current);
  const register = (code, dict) => { dicts[code] = Object.assign(dicts[code] || {}, dict); };
  const dict = code => dicts[code] || {};
  const setLocale = code => { if (known(code)) current = code; return current; };
  const getLocale = () => current;
  const dirOf = code => (known(code) && LOCALES[code].dir) || 'ltr';
  const categories = code => new Intl.PluralRules(intlOf(code)).resolvedOptions().pluralCategories;

  // plural: langue dont la règle de pluriel s'applique (celle demandée, même quand on lit le dictionnaire de repli)
  function lookup(code, key, params, plural = code) {
    const d = dicts[code];
    if (!d) return undefined;
    if (params && typeof params.n === 'number') {
      const form = new Intl.PluralRules(intlOf(plural)).select(params.n);
      const v = d[`${key}_${form}`] ?? d[`${key}_other`];
      if (v !== undefined) return v;
    }
    return d[key];
  }

  function t(key, params, lang) {
    if (key == null) return '';
    const code = pick(lang);
    let s = lookup(code, key, params) ?? lookup('en', key, params, code) ?? lookup(DEFAULT, key, params, code);   // langue → en → fr
    if (s === undefined) {
      const prod = typeof process !== 'undefined' && process.env && process.env.NODE_ENV === 'production';
      if (!prod && !warned.has(code + key)) { warned.add(code + key); console.warn(`[i18n] clé absente (${code}): ${key}`); }
      return String(key);
    }
    // droite-à-gauche: chaque valeur textuelle (nom, quête…) est isolée (FSI…PDI, l'équivalent texte de <bdi>) pour
    // qu'un nom latin ne réordonne pas la phrase arabe; les nombres restent nus (« 1/3 » garde son ordre).
    const iso = dirOf(code) === 'rtl' ? v => (typeof v === 'string' && /\p{L}/u.test(v) ? `\u2068${v}\u2069` : String(v)) : String;
    return params ? s.replace(/\{(\w+)\}/g, (m, p) => (p in params ? iso(params[p]) : m)) : s;
  }
  // séparateur d'énumération (« a, b » / « أ، ب »)
  const sep = lang => (dirOf(pick(lang)) === 'rtl' ? '، ' : ', ');

  // Code reçu (« pt-BR », « ar-EG ») → langue du registre (correspondance exacte, puis langue de base), sinon undefined.
  function match(l) {
    const low = String(l).toLowerCase(), codes = Object.keys(LOCALES);
    return codes.find(c => c.toLowerCase() === low) ?? codes.find(c => c.toLowerCase() === low.split(/[-_]/)[0]);
  }
  // navigator.languages → première langue gérée, dans l'ordre de préférence; aucune → anglais.
  const detect = languages => (languages || []).map(match).find(Boolean) ?? 'en';

  const fmtDate = (d, opts, lang) => new Intl.DateTimeFormat(intlOf(pick(lang)), opts || { dateStyle: 'medium' }).format(new Date(d));
  const fmtTime = (d, opts, lang) => new Intl.DateTimeFormat(intlOf(pick(lang)), { hour: 'numeric', minute: '2-digit', ...opts }).format(new Date(d));
  const fmtNumber = (n, opts, lang) => new Intl.NumberFormat(intlOf(pick(lang)), opts).format(n);
  const fmtList = (items, opts, lang) => new Intl.ListFormat(intlOf(pick(lang)), { type: 'conjunction', ...opts }).format(items);

  // Compare un dictionnaire à la référence: mêmes clés (pluriels regroupés par clé de base), mêmes {paramètres},
  // et toutes les formes de pluriel exigées par la langue `code`. Renvoie la liste des erreurs (vide = parité).
  function checkParity(base, other, code) {
    const group = d => {
      const out = {};
      for (const [k, v] of Object.entries(d)) {
        const m = k.match(new RegExp(`^(.*)_(${FORMS.join('|')})$`));
        const id = m ? m[1] : k;
        (out[id] ||= { forms: new Set(), params: new Set(), plural: !!m });
        if (m) out[id].forms.add(m[2]);
        for (const p of String(v).matchAll(/\{(\w+)\}/g)) out[id].params.add(p[1]);
      }
      return out;
    };
    const a = group(base), b = group(other), errors = [];
    const needed = categories(code);
    for (const id of Object.keys(a)) {
      if (!b[id]) { errors.push(`${id}: clé manquante`); continue; }
      const pa = [...a[id].params].sort().join(','), pb = [...b[id].params].sort().join(',');
      if (pa !== pb) errors.push(`${id}: paramètres différents ({${pa}} ≠ {${pb}})`);
      if (a[id].plural) {
        const miss = needed.filter(f => !b[id].forms.has(f));
        if (miss.length) errors.push(`${id}: pluriel incomplet (manque ${miss.join(', ')})`);
      }
    }
    for (const id of Object.keys(b)) if (!a[id]) errors.push(`${id}: clé en trop`);
    return errors;
  }

  g.I18n = { LOCALES, known, match, register, dict, t, sep, setLocale, getLocale, dirOf, detect, fmtDate, fmtTime, fmtNumber, fmtList, checkParity };
})(globalThis);
