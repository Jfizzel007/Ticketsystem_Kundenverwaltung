// Lokaler Auth-PLATZHALTER: „angemeldet als …". Bewusst NICHT über die Store-Fassade
// — analog zu theme.js eine reine Oberflächen-/Sitzungs-Sache, kein geteilter Datensatz.
// Mit einem Backend würde der echte angemeldete Nutzer diese Auswahl ersetzen;
// die ID hier ist eine personen-id (siehe localStore: personen = Vorstufe zu Accounts).

const CURRENT_USER_KEY = 'werkbank_current_user';

export function getCurrentUserId() {
  try { return localStorage.getItem(CURRENT_USER_KEY) || ''; } catch { return ''; }
}

export function setCurrentUserId(id) {
  try {
    if (id) localStorage.setItem(CURRENT_USER_KEY, id);
    else localStorage.removeItem(CURRENT_USER_KEY);
  } catch { /* localStorage nicht verfügbar → Sitzung ohne Persistenz */ }
}

// Board-Hintergrund (reine UI-Präferenz, eigener Key wie theme.js).
const BOARD_BG_KEY = 'werkbank_board_bg';
export function getBoardBg() {
  try { return localStorage.getItem(BOARD_BG_KEY) || ''; } catch { return ''; }
}
export function setBoardBg(v) {
  try {
    if (v) localStorage.setItem(BOARD_BG_KEY, v);
    else localStorage.removeItem(BOARD_BG_KEY);
  } catch { /* ohne Persistenz */ }
}

// Tickets-Layout: 'cards' (Karten) oder 'list' (kompakte, gruppierte Liste). UI-Präferenz.
const TICKET_LAYOUT_KEY = 'werkbank_ticket_layout';
export function getTicketLayout() {
  try { return localStorage.getItem(TICKET_LAYOUT_KEY) === 'list' ? 'list' : 'cards'; } catch { return 'cards'; }
}
export function setTicketLayout(v) {
  try { localStorage.setItem(TICKET_LAYOUT_KEY, v === 'list' ? 'list' : 'cards'); } catch { /* ohne Persistenz */ }
}

// Backup-Erinnerung: wann wurde zuletzt gesichert / heute schon erinnert?
const LAST_BACKUP_KEY = 'werkbank_last_backup';
export function getLastBackup() { try { return localStorage.getItem(LAST_BACKUP_KEY) || ''; } catch { return ''; } }
export function setLastBackup(iso) { try { localStorage.setItem(LAST_BACKUP_KEY, iso); } catch { /* ohne Persistenz */ } }
const BACKUP_HINT_KEY = 'werkbank_backup_hint_day';
export function getBackupHintDay() { try { return localStorage.getItem(BACKUP_HINT_KEY) || ''; } catch { return ''; } }
export function setBackupHintDay(d) { try { localStorage.setItem(BACKUP_HINT_KEY, d); } catch { /* ohne Persistenz */ } }

// Gespeicherte Filter-/Such-Ansichten (Liste [{name, filter}]). UI-Präferenz, eigener Key.
const VIEWS_KEY = 'werkbank_views';
export function getViews() {
  try { const v = JSON.parse(localStorage.getItem(VIEWS_KEY)); return Array.isArray(v) ? v : []; }
  catch { return []; }
}
export function setViews(list) {
  try { localStorage.setItem(VIEWS_KEY, JSON.stringify(Array.isArray(list) ? list : [])); }
  catch { /* ohne Persistenz */ }
}
// Wurden je Ansichten gespeichert? Unterscheidet „noch nie" von „alle gelöscht".
export function hasViews() {
  try { return localStorage.getItem(VIEWS_KEY) !== null; } catch { return true; }
}

// Hinweisleiste „Beispieldaten" weggeklickt?
const DEMO_BAR_KEY = 'werkbank_demo_bar_closed';
export function isDemoBarClosed() { try { return localStorage.getItem(DEMO_BAR_KEY) === '1'; } catch { return false; } }
export function setDemoBarClosed(zu) {
  try { if (zu) localStorage.setItem(DEMO_BAR_KEY, '1'); else localStorage.removeItem(DEMO_BAR_KEY); }
  catch { /* ohne Persistenz */ }
}
