// Reine Such-/Filterlogik der Ticket-Liste — bewusst OHNE DOM-Bezug, damit sie
// unabhängig (Node) testbar ist und app.js sie nur noch rendert.

// Anzeige-Schlüssel eines Tickets, z. B. „WEB-12" (Projekt-key + laufende nr).
export function ticketKey(t, projMap) {
  const p = projMap[t.projekt_id];
  return `${p ? p.key : '?'}-${t.nr}`;
}

// Filtert Tickets nach { q, status, zust, label }. Leere Filterwerte = „alle".
// Suche (q) ist case-insensitiv über key-nr, Titel, Beschreibung, Zuständig, Labels.
export function filterTickets(tickets, projMap, f = {}) {
  const q = (f.q || '').trim().toLowerCase();
  return tickets.filter(t => {
    if (f.status && t.status !== f.status) return false;
    if (f.zust && t.zustaendig !== f.zust) return false;
    if (f.label && !(t.labels || []).includes(f.label)) return false;
    if (q) {
      const hay = [
        ticketKey(t, projMap), t.titel, t.beschreibung, t.zustaendig, ...(t.labels || []),
      ].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

// Stabile Sortierung nach key-nr (Projekt-key, dann nr numerisch: WEB-2 vor WEB-10).
export function sortByKey(tickets, projMap) {
  return [...tickets].sort((a, b) =>
    ticketKey(a, projMap).localeCompare(ticketKey(b, projMap), undefined, { numeric: true }));
}
