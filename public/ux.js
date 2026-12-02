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
  function inboxGroups(s, child = '') {
    return INBOX.map(([type, key, ok]) => ({
      type,
      items: (Array.isArray(s?.[key]) ? s[key] : [])
        .map((item, i) => ({ item, i }))
        .filter(({ item }) => item && item.status === 'pending' && ok(item) && (!child || item.child === child))
        .sort((a, b) => (when(a.item) - when(b.item)) || 0),
    }));
  }
  const pendingCount = s => inboxGroups(s).reduce((n, g) => n + g.items.length, 0);

  g.Ux = { migrateTab, pendingCount, inboxGroups };
})(globalThis);
