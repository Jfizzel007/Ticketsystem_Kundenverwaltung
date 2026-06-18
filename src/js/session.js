// Lokaler Auth-PLATZHALTER: „angemeldet als …". Bewusst NICHT über die Store-Fassade
// — analog zu theme.js eine reine Oberflächen-/Sitzungs-Sache, kein geteilter Datensatz.
// In Phase 2 (PocketBase Auth) ersetzt der echte angemeldete Nutzer diese Auswahl;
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
