// Niveaux: tableau de COÛTS (XP pour passer du niveau n à n+1), au-delà de la dernière entrée le dernier coût se répète.
// L'XP reste le total cumulé. Script classique: expose globalThis.Levels (navigateur et serveur).
(function (g) {
  const MAX_COST = 100000, MAX_LEN = 99, DEFAULT = [100];
  const okCost = v => Number.isInteger(v) && v >= 1 && v <= MAX_COST;

  // Erreurs: [{ code: 'list' }] (pas un tableau de 1–99 entrées) ou [{ code: 'value', index }] par entrée invalide.
  function validate(costs) {
    if (!Array.isArray(costs) || costs.length < 1 || costs.length > MAX_LEN) return [{ code: 'list' }];
    return costs.flatMap((v, index) => (okCost(v) ? [] : [{ code: 'value', index }]));
  }
  const usable = c => validate(c).length === 0;
  const costsFor = (child, familyDefault) =>
    usable(child?.levelCosts) ? child.levelCosts : usable(familyDefault) ? familyDefault : DEFAULT;

  function progress(xp, costs) {
    const c = usable(costs) ? costs : DEFAULT;
    let rest = Number(xp);
    if (!Number.isFinite(rest) || rest < 0) rest = 0;
    let i = 0;
    while (i < c.length - 1 && rest >= c[i]) rest -= c[i++];
    if (i === c.length - 1) {   // dernier coût répété: calcul direct
      const k = Math.floor(rest / c[i]);
      i += k; rest -= k * c[c.length - 1];
    }
    const need = c[Math.min(i, c.length - 1)];
    return { level: i + 1, into: rest, need, pct: rest / need * 100 };
  }
  const levelOf = (xp, costs) => progress(xp, costs).level;

  // XP totale pour atteindre les niveaux 2..n+1
  function thresholds(costs, n) {
    const c = usable(costs) ? costs : DEFAULT;
    let sum = 0;
    return Array.from({ length: n ?? c.length }, (_, i) => (sum += c[Math.min(i, c.length - 1)]));
  }

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.round(Number(v) || 0)));
  const generate = ({ start, step, count } = {}) =>
    Array.from({ length: clamp(count, 1, MAX_LEN) }, (_, i) => clamp((Number(start) || 0) + i * (Number(step) || 0), 1, MAX_COST));

  // Tableau cumulatif de la page admin ([{level, xpRequired}]) → coûts par différences; entrées invalides,
  // non croissantes ou avec un écart > 100 000 ignorées; null si rien d'utilisable.
  function fromCumulative(levels) {
    if (!Array.isArray(levels)) return null;
    const out = [];
    let prev = 0;
    for (const l of levels) {
      const x = l?.xpRequired;
      if (out.length >= MAX_LEN || !Number.isInteger(x) || !okCost(x - prev)) continue;
      out.push(x - prev);
      prev = x;
    }
    return out.length ? out : null;
  }

  // Or au passage de niveau: levelGold par enfant (0–1000, défaut 50), au plus MAX_REWARDED_LEVELS niveaux par gain d'XP
  const MAX_REWARDED_LEVELS = 5, DEFAULT_GOLD = 50, MAX_GOLD = 1000;
  const validGold = v => Number.isInteger(v) && v >= 0 && v <= MAX_GOLD;
  const goldFor = child => (validGold(child?.levelGold) ? child.levelGold : DEFAULT_GOLD);
  function levelUpBonus(oldLevel, newLevel, perLevel = DEFAULT_GOLD) {
    const per = typeof perLevel === 'number' && Number.isFinite(perLevel) ? Math.min(MAX_GOLD, Math.max(0, Math.floor(perLevel))) : DEFAULT_GOLD;
    const n = Math.min(MAX_REWARDED_LEVELS, Math.floor(newLevel - oldLevel));
    return n > 0 ? n * per : 0;   // NaN > 0 est faux
  }

  g.Levels = { MAX_REWARDED_LEVELS, levelUpBonus, goldFor, validGold, costsFor, levelOf, progress, thresholds, generate, validate, fromCumulative };
})(globalThis);
