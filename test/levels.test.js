import { describe, it, expect, beforeAll } from 'vitest';

let L;
beforeAll(async () => {
  await import('../public/levels.js');
  L = globalThis.Levels;
});

describe('Levels.levelOf / progress', () => {
  it('[100] = comportement actuel floor(xp/100)+1', () => {
    for (const xp of [0, 1, 99, 100, 101, 230, 999, 1000, 12345]) expect(L.levelOf(xp, [100])).toBe(Math.floor(xp / 100) + 1);
    expect(L.progress(230, [100])).toEqual({ level: 3, into: 30, need: 100, pct: 30 });
  });

  it('limites exactes des seuils', () => {
    const c = [50, 100, 200];
    expect(L.levelOf(49, c)).toBe(1);
    expect(L.levelOf(50, c)).toBe(2);
    expect(L.levelOf(149, c)).toBe(2);
    expect(L.levelOf(150, c)).toBe(3);
    expect(L.levelOf(349, c)).toBe(3);
    expect(L.levelOf(350, c)).toBe(4);
  });

  it('au-delà de la dernière entrée, le dernier coût se répète', () => {
    const c = [50, 100, 200];
    expect(L.levelOf(550, c)).toBe(5);
    expect(L.levelOf(350 + 200 * 10, c)).toBe(14);
    expect(L.progress(600, c)).toEqual({ level: 5, into: 50, need: 200, pct: 25 });
  });

  it('XP négative, NaN, absente → niveau 1', () => {
    for (const xp of [-5, NaN, undefined, null, 'abc', -Infinity]) {
      expect(L.levelOf(xp, [100])).toBe(1);
      expect(L.progress(xp, [100])).toEqual({ level: 1, into: 0, need: 100, pct: 0 });
    }
  });

  it('tableau invalide → 100 par niveau', () => {
    for (const c of [null, undefined, [], [0], [-1], ['a'], [1.5], 'x']) expect(L.levelOf(250, c)).toBe(3);
  });

  it('redescente: un tableau plus cher fait baisser le niveau sans perte d\'XP', () => {
    expect(L.levelOf(500, [100])).toBe(6);
    expect(L.levelOf(500, [300])).toBe(2);
  });

  it('XP très grande: calcul direct (pas de boucle par niveau)', () => {
    expect(L.levelOf(1e12, [1])).toBe(1e12 + 1);
  });
});

describe('Levels.costsFor', () => {
  it('enfant > défaut famille > 100', () => {
    expect(L.costsFor({ levelCosts: [10] }, [20])).toEqual([10]);
    expect(L.costsFor({}, [20])).toEqual([20]);
    expect(L.costsFor({}, undefined)).toEqual([100]);
    expect(L.costsFor(null, null)).toEqual([100]);
    expect(L.costsFor({ levelCosts: [0] }, [20])).toEqual([20]);   // invalide ignoré
  });
});

describe('Levels.thresholds', () => {
  it('XP cumulée pour atteindre les niveaux 2..n+1, dernier coût répété', () => {
    expect(L.thresholds([50, 100], 4)).toEqual([50, 150, 250, 350]);
    expect(L.thresholds([50, 100])).toEqual([50, 150]);
  });
});

describe('Levels.generate', () => {
  it('départ + augmentation', () => {
    expect(L.generate({ start: 100, step: 50, count: 4 })).toEqual([100, 150, 200, 250]);
    expect(L.generate({ start: 100, step: 0, count: 2 })).toEqual([100, 100]);
  });
  it('bornes: entiers 1–100 000, 1–99 entrées', () => {
    expect(L.generate({ start: 99999, step: 5, count: 3 })).toEqual([99999, 100000, 100000]);
    expect(L.generate({ start: 0, step: -10, count: 2 })).toEqual([1, 1]);
    expect(L.generate({ start: 10.6, step: 1, count: 200 })).toHaveLength(99);
    expect(L.generate({ start: 10, step: 1, count: 0 })).toHaveLength(1);
    expect(L.validate(L.generate({ start: 'x', step: 'y', count: 'z' }))).toEqual([]);
  });
});

describe('Levels.validate', () => {
  it('valide', () => {
    expect(L.validate([1])).toEqual([]);
    expect(L.validate([100000, 5])).toEqual([]);
    expect(L.validate(Array(99).fill(10))).toEqual([]);
  });
  it('invalide: liste', () => {
    for (const c of [null, undefined, 'x', {}, [], Array(100).fill(10)]) expect(L.validate(c).length).toBeGreaterThan(0);
  });
  it('invalide: valeurs, avec index', () => {
    const e = L.validate([10, 0, 1.5, 100001, '5', -1, NaN]);
    expect(e.map(x => x.index)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

describe('Levels.fromCumulative', () => {
  it('défaut admin (i+1)*100 → 100 par niveau', () => {
    const levels = Array.from({ length: 50 }, (_, i) => ({ level: i + 1, xpRequired: (i + 1) * 100 }));
    const c = L.fromCumulative(levels);
    expect(c).toEqual(Array(50).fill(100));
    expect(L.levelOf(230, c)).toBe(3);
  });
  it('différences', () => {
    expect(L.fromCumulative([{ level: 1, xpRequired: 50 }, { level: 2, xpRequired: 150 }, { level: 3, xpRequired: 400 }])).toEqual([50, 100, 250]);
  });
  it('entrées invalides ou non croissantes ignorées', () => {
    expect(L.fromCumulative([{ xpRequired: 50 }, null, { xpRequired: 'x' }, { xpRequired: 40 }, { xpRequired: 50 }, { xpRequired: 80.5 }, { xpRequired: 200 }])).toEqual([50, 150]);
    expect(L.fromCumulative([{ xpRequired: 100 }, { xpRequired: 300000 }, { xpRequired: 300 }])).toEqual([100, 200]);   // saut > 100 000 ignoré
  });
  it('rien d\'utilisable → null', () => {
    for (const v of [null, undefined, 'x', [], [{ xpRequired: 0 }], [{}]]) expect(L.fromCumulative(v)).toBeNull();
  });
  it('résultat toujours valide (au plus 99 entrées)', () => {
    const levels = Array.from({ length: 150 }, (_, i) => ({ level: i + 1, xpRequired: (i + 1) * 10 }));
    expect(L.validate(L.fromCumulative(levels))).toEqual([]);
  });
});

describe('Levels.levelUpBonus / goldFor (or au passage de niveau)', () => {
  it('par défaut 50 par niveau franchi', () => {
    expect(L.levelUpBonus(1, 2)).toBe(50);
    expect(L.levelUpBonus(3, 5)).toBe(100);
    expect(L.levelUpBonus(1, 2, 200)).toBe(200);
  });
  it('pas de bonus si le niveau baisse ou reste égal', () => {
    expect(L.levelUpBonus(4, 4, 100)).toBe(0);
    expect(L.levelUpBonus(5, 2, 100)).toBe(0);
  });
  it('plafond: au plus 5 niveaux récompensés', () => {
    expect(L.MAX_REWARDED_LEVELS).toBe(5);
    expect(L.levelUpBonus(1, 6, 200)).toBe(1000);
    expect(L.levelUpBonus(1, 11, 200)).toBe(1000);
    expect(L.levelUpBonus(1, 1e12, 1000)).toBe(5000);
    expect(L.levelUpBonus(1, Infinity)).toBe(250);
  });
  it('perLevel 0: aucun bonus', () => { expect(L.levelUpBonus(1, 6, 0)).toBe(0); });
  it('valeurs invalides: défaut ou 0 sûr', () => {
    for (const v of [NaN, '200', null, undefined, {}, Infinity]) expect(L.levelUpBonus(1, 2, v)).toBe(50);
    expect(L.levelUpBonus(1, 2, -10)).toBe(0);
    expect(L.levelUpBonus(1, 2, 5000)).toBe(1000);
    expect(L.levelUpBonus(1, 2, 12.7)).toBe(12);
    for (const [a, b] of [[NaN, 3], [1, NaN], ['a', 'b'], [undefined, undefined], [-Infinity, Infinity]]) {
      expect(L.levelUpBonus(a, b, 100)).toBe(a === -Infinity ? 500 : 0);
    }
  });
  it('goldFor: réglage de l\'enfant valide, sinon 50', () => {
    expect(L.goldFor({ levelGold: 200 })).toBe(200);
    expect(L.goldFor({ levelGold: 0 })).toBe(0);
    for (const c of [{}, null, { levelGold: -1 }, { levelGold: 1001 }, { levelGold: 1.5 }, { levelGold: '20' }]) expect(L.goldFor(c)).toBe(50);
    expect(L.validGold(1000)).toBe(true);
    expect(L.validGold(1001)).toBe(false);
  });
});
