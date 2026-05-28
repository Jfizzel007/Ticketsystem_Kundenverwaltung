// localStorage-Implementierung des Store-Vertrags (Phase 1).
// Alle Methoden sind async (Promises), damit der Supabase-Umstieg app.js nicht berührt.
// Vollständige Umsetzung folgt in Phase 1.2.

export async function listKunden() {
  return [];
}

export async function getKunde(id) {
  return null;
}

export async function saveKunde(kunde) {
  return kunde;
}

export async function deleteKunde(id) {
  return;
}

export async function exportAll() {
  return { kunden: [] };
}

export async function importAll(data) {
  return;
}
