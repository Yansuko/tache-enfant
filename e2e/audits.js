// Audits partagés par les e2e: contraste WCAG du texte visible (theme-screens, i18n-leaks) et champs de saisie
// contenus à l'écran (inputs-overflow, i18n-leaks). Détails des règles: commentaires de theme-screens.spec.js.

export const contrastAudit = (page, screen, only) => page.evaluate(([screen, only]) => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  // toute couleur CSS calculée (rgb, color(srgb …), color-mix résolu…) → [r, g, b, a] via le canevas
  const rgba = s => {
    cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#010203'; cx.fillStyle = s;
    if (cx.fillStyle === '#010203' && !/^#010203$/i.test(s)) throw new Error(`couleur illisible: ${s}`);
    cx.fillRect(0, 0, 1, 1);
    const d = cx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  };
  const over = (top, bot) => [0, 1, 2].map(i => top[i] * top[3] + bot[i] * (1 - top[3]));
  const lum = c => { const [r, g, b] = c.map(v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const colorsIn = img => (img.match(/rgba?\([^)]*\)|color\([^)]*\)|#[0-9a-f]{3,8}\b|\btransparent\b/gi) || []).map(rgba);
  const uniq = list => [...new Map(list.map(c => [c.map(Math.round).join(','), c])).values()];

  const pageCols = colorsIn(getComputedStyle(document.body, '::before').backgroundImage);
  const stops = pageCols.filter(c => c[3] === 1), blobs = pageCols.filter(c => c[3] > 0 && c[3] < 1);
  const pageBgs = stops.length ? uniq(stops.flatMap(s => [s.slice(0, 3), ...blobs.map(b => over(b, s))]))
    : [rgba(getComputedStyle(document.documentElement).backgroundColor).slice(0, 3)];
  const opacity = el => { let o = 1; for (let n = el; n; n = n.parentElement) o *= +getComputedStyle(n).opacity; return o; };
  const backgrounds = el => {
    const chain = [];
    for (let n = el; n && n !== document.documentElement; n = n.parentElement) chain.unshift(n);
    let bgs = pageBgs;
    for (const n of chain) {
      const cs = getComputedStyle(n), op = opacity(n);
      const img = cs.backgroundImage === 'none' ? [] : colorsIn(cs.backgroundImage);
      if (img.length) bgs = uniq(bgs.flatMap(b => img.map(c => over([c[0], c[1], c[2], c[3] * op], b))));
      const c = rgba(cs.backgroundColor);
      if (c[3]) bgs = bgs.map(b => over([c[0], c[1], c[2], c[3] * op], b));
    }
    return bgs;
  };
  const path = el => {
    const parts = [];
    for (let n = el; n && n !== document.body && parts.length < 3; n = n.parentElement) {
      const cls = typeof n.className === 'string' && n.className.trim() ? '.' + n.className.trim().split(/\s+/).join('.') : '';
      const act = n.dataset?.action ? `[data-action=${n.dataset.action}]` : '';
      parts.unshift(n.tagName.toLowerCase() + (n.id ? '#' + n.id : '') + cls + act);
      if (n.id) break;
    }
    return parts.join(' > ');
  };
  const EMOJI = /\p{Emoji_Presentation}|\p{Extended_Pictographic}️|[️‍⃣]|\p{Emoji_Modifier}/gu;
  const bad = [];
  let checked = 0;
  const check = (el, text, color) => {
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return;
    const rect = el.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    const rest = text.replace(EMOJI, '').replace(/[\s.,;:!?·()'"«»\-–—+/|]/g, '');
    if (!rest) return;                                   // emoji seul: rendu en couleur, `color` sans effet
    const cs = getComputedStyle(el), size = parseFloat(cs.fontSize), bold = +cs.fontWeight >= 700;
    const large = size >= 24 || (bold && size >= 18.66);
    const min = large || !/[\p{L}\p{N}]/u.test(rest) ? 3 : 4.5;
    const fg = rgba(color), op = opacity(el);
    const worst = Math.min(...backgrounds(el).map(b => ratio(over([fg[0], fg[1], fg[2], fg[3] * op], b), b)));
    checked++;
    if (worst < min) bad.push(`${screen}: ${path(el)} « ${text.slice(0, 40)} » ${worst.toFixed(2)} < ${min}`);
  };

  const scope = only ? [...document.querySelectorAll(only)] : [document.body];
  const seen = new Set();
  for (const root of scope) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      const el = t.parentElement;
      if (!t.data.trim() || seen.has(el) || el.closest('script, style, option, title, select, textarea')) continue;
      seen.add(el);
      const text = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(' ').trim();
      check(el, text, el instanceof SVGElement ? getComputedStyle(el).fill : getComputedStyle(el).color);
    }
    const fields = root.matches?.('input, select, textarea') ? [root] : root.querySelectorAll('input, select, textarea');
    for (const el of fields) {
      if (['checkbox', 'radio', 'hidden'].includes(el.type)) continue;
      if (el.value) check(el, el.tagName === 'SELECT' ? el.selectedOptions[0]?.text || '' : el.type === 'password' ? '•' : el.value, getComputedStyle(el).color);
      else if (el.placeholder) check(el, el.placeholder, getComputedStyle(el, '::placeholder').color);
    }
  }
  if (!only && checked < 5) bad.push(`${screen}: seulement ${checked} textes vérifiés (écran vide ?)`);
  return bad;
}, [screen, only || null]);

// Safari iOS donne aux champs natifs (heure, date, nombre, liste…) une largeur intrinsèque qui ignore width:100%.
// Chromium ne le fait pas: on la simule par une feuille injectée avant chaque mesure.
// « typique »: largeurs natives courantes; « pire cas »: plus large que l'écran, rend tout débordement mesurable.
const PICKERS = 'input[type=time],input[type=date],input[type=datetime-local],input[type=month],input[type=week]';
export const SIMS = {
  typique: `${PICKERS}{min-width:160px;-webkit-appearance:auto} input[type=number]{min-width:120px} select{min-width:140px}`,
  'pire cas': `${PICKERS},input[type=number],select{min-width:400px;-webkit-appearance:auto}`,
};

// Chaque champ visible (hors case/radio/caché) tient dans la fenêtre et dans sa carte (ou son conteneur), police ≥ 16 px, pas de scroll horizontal.
export const inputsAudit = (page, screen, sim) => page.evaluate(([screen, css]) => {
  let st = document.getElementById('ios-sim');
  if (!st) { st = document.createElement('style'); st.id = 'ios-sim'; document.head.append(st); }
  st.textContent = css;
  document.querySelectorAll('details').forEach(d => { d.open = true; });
  const W = window.innerWidth, bad = [];
  const name = el => el.tagName.toLowerCase() + (el.id ? `#${el.id}` : '') + (el.type && el.tagName === 'INPUT' ? `[type=${el.type}]` : '')
    + (el.className && !el.id ? `.${String(el.className).trim().split(/\s+/).join('.')}` : '') + (el.getAttribute('aria-label') ? `[aria-label="${el.getAttribute('aria-label')}"]` : '');
  for (const el of document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=hidden]), select, textarea')) {
    if (!el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') continue;
    const r = el.getBoundingClientRect(), n = `${screen}: ${name(el)}`;
    const box = el.closest('.card, .topbar, .xs-filters') || el.parentElement, p = box.getBoundingClientRect();
    if (r.left < -1 || r.right > W + 1) bad.push(`${n} dépasse la fenêtre (${Math.round(r.left)}→${Math.round(r.right)} / ${W})`);
    if (r.left < p.left - 1 || r.right > p.right + 1) bad.push(`${n} dépasse son cadre ${box.className || box.tagName} (${Math.round(r.left)}→${Math.round(r.right)} / ${Math.round(p.left)}→${Math.round(p.right)})`);
    if (parseFloat(getComputedStyle(el).fontSize) < 16) bad.push(`${n} police < 16 px`);
  }
  if (document.documentElement.scrollWidth > W) bad.push(`${screen}: scroll horizontal (${document.documentElement.scrollWidth} > ${W})`);
  return bad;
}, [screen, SIMS[sim]]);
