// Helpers purs de l'interface (UX v2). Script classique: expose globalThis.Ux.
(function (g) {
  // ancien id d'onglet (session, lien ?tab=, raccourci du manifest) → onglet actuel du rôle; inconnu → onglet d'accueil
  const TABS = {
    parent: { inbox: 'inbox', taches: 'taches', sanctions: 'sanctions', stats: 'stats', reglages: 'reglages',
      grades: 'inbox', enfants: 'reglages', famille: 'reglages', quetes: 'taches', boutique: 'sanctions' },
    enfant: { accueil: 'accueil', notes: 'notes', recompenses: 'recompenses',
      quetes: 'accueil', taches: 'accueil', grades: 'notes', boutique: 'recompenses', sanctions: 'recompenses' },
  };
  const HOME = { parent: 'taches', enfant: 'accueil' };
  function migrateTab(id, role) {
    const r = role === 'parent' ? 'parent' : 'enfant';
    return typeof id === 'string' && Object.hasOwn(TABS[r], id) ? TABS[r][id] : HOME[r];
  }

  // file « À valider »: éléments en attente par type, plus ancien d'abord; i = index dans la file d'origine (data-i des actions)
  const INBOX = [
    ['tasks', 'taskRequests', () => true],
    ['grades', 'gradeRequests', () => true],
    ['purchases', 'requests', () => true],
    ['questProposals', 'proposals', x => x.type === 'quest'],
    ['rewardProposals', 'proposals', x => x.type !== 'quest'],
  ];
  // date d'envoi; une demande d'achat la porte dans son id (req_<ms>_…); inconnue: après les datées, ordre d'arrivée
  const when = x => x.submittedAt ?? x.proposedAt ?? (+(/^req_(\d+)_/.exec(x.id) || [])[1] || Infinity);
  // un élément d'un enfant qui n'existe plus (supprimé) n'est plus actionnable: écarté de la liste et de la pastille
  function inboxGroups(s, child = '') {
    const kids = Array.isArray(s?.children) ? new Set(s.children.map(c => c?.name)) : null;
    return INBOX.map(([type, key, ok]) => ({
      type,
      items: (Array.isArray(s?.[key]) ? s[key] : [])
        .map((item, i) => ({ item, i }))
        .filter(({ item }) => item && item.status === 'pending' && ok(item) && (!kids || kids.has(item.child)) && (!child || item.child === child))
        .sort((a, b) => (when(a.item) - when(b.item)) || 0),
    }));
  }
  const pendingCount = s => inboxGroups(s).reduce((n, g) => n + g.items.length, 0);

  // quêtes par fréquence (fréquence absente ou inconnue = quotidienne, comme Rollover); terminées à part.
  // items = { task, i } avec i = index dans la liste d'origine (data-i des actions)
  const FREQS = ['daily', 'weekly', 'monthly', 'unique'];
  function groupByFrequency(tasks) {
    const list = (Array.isArray(tasks) ? tasks : []).map((task, i) => ({ task, i })).filter(x => x.task);
    const freqOf = x => FREQS.includes(x.task.frequency) ? x.task.frequency : 'daily';
    return {
      groups: FREQS.map(freq => {
        const all = list.filter(x => freqOf(x) === freq);
        return { freq, items: all.filter(x => !x.task.done), doneCount: all.filter(x => x.task.done).length, total: all.length };
      }),
      done: list.filter(x => x.task.done),
    };
  }
  // recherche par nom, insensible à la casse et aux accents; renvoie les mêmes objets
  const fold = s => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
  function filterQuests(tasks, query) {
    const q = fold(query), list = (Array.isArray(tasks) ? tasks : []).filter(Boolean);
    return q ? list.filter(x => fold(x.name).includes(q)) : list;
  }

  // valeur JSON lue dans localStorage: un objet simple, sinon null (valeur corrompue ou d'un autre type: true, 5, "x", [..])
  function parseObject(raw) {
    try { const v = JSON.parse(raw); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; }
  }

  g.Ux = { migrateTab, pendingCount, inboxGroups, groupByFrequency, filterQuests, parseObject };
})(globalThis);
