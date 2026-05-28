// localStorage-Implementierung des Store-Vertrags (Phase 1).
// Alle Methoden sind async, damit der spätere Supabase-Umstieg app.js nicht berührt.
// Daten liegen als ein JSON-Objekt { kunden: Kunde[] } unter EINEM Key.

const STORE_KEY = 'werkbank_v2';

function read() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY));
    if (raw && Array.isArray(raw.kunden)) return raw;
  } catch {
    // defekter/fehlender Inhalt -> leerer Stand
  }
  return { kunden: [] };
}

function write(data) {
  localStorage.setItem(STORE_KEY, JSON.stringify(data));
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function nextNr(kunden) {
  const max = kunden.reduce((m, k) => Math.max(m, parseInt(k.nr) || 0), 0);
  return max + 1;
}

export async function listKunden() {
  return read().kunden;
}

export async function getKunde(id) {
  return read().kunden.find(k => k.id === id) || null;
}

// Anlegen ODER aktualisieren — die id entscheidet.
export async function saveKunde(kunde) {
  const data = read();
  if (kunde.id) {
    const i = data.kunden.findIndex(k => k.id === kunde.id);
    if (i === -1) throw new Error(`Kunde ${kunde.id} nicht gefunden.`);
    data.kunden[i] = kunde;
  } else {
    // NR automatisch hochzählen, aber eine bereits gesetzte NR respektieren (überschreibbar).
    const nr = (kunde.nr === '' || kunde.nr == null) ? String(nextNr(data.kunden)) : kunde.nr;
    kunde = { ...kunde, id: uid(), nr };
    data.kunden.push(kunde);
  }
  write(data);
  return kunde;
}

export async function deleteKunde(id) {
  const data = read();
  data.kunden = data.kunden.filter(k => k.id !== id);
  write(data);
}

export async function exportAll() {
  return read();
}

export async function importAll(data) {
  if (!data || !Array.isArray(data.kunden)) {
    throw new Error('Ungültiges Backup: { kunden: [...] } erwartet.');
  }
  write({ kunden: data.kunden });
}
