// Legt fest, welcher Store aktiv ist. Phase 1: 'local' (localStorage).
// Phase 2 (später): 'pocketbase' (SQLite+Auth+REST, on-prem) hinter derselben Fassade.
export const STORE = 'local';
