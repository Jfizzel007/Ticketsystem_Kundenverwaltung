// Mini-Test-Helfer (keine Abhängigkeiten). Jede Test-Datei baut eine suite() und gibt
// am Ende suite().result() zurück; tests/run.mjs aggregiert alles.

export function suite() {
  let pass = 0, fail = 0;
  const fails = [];
  return {
    ok(label, cond) { if (cond) pass++; else { fail++; fails.push(label); } },
    eq(label, a, b) {
      const c = JSON.stringify(a) === JSON.stringify(b);
      if (c) pass++; else { fail++; fails.push(`${label}  →  ${JSON.stringify(a)} !== ${JSON.stringify(b)}`); }
    },
    async throws(label, fn) {
      let threw = false;
      try { await fn(); } catch { threw = true; }
      if (threw) pass++; else { fail++; fails.push(`${label}  (erwartete Exception, kam keine)`); }
    },
    async noThrow(label, fn) {
      try { await fn(); pass++; } catch (e) { fail++; fails.push(`${label}  (unerwartete Exception: ${e && e.message})`); }
    },
    result() { return { pass, fail, fails }; },
  };
}

// Setzt einen In-Memory-localStorage-Shim (für die Store-Tests unter Node).
export function installLocalStorage() {
  const m = new Map();
  globalThis.localStorage = {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
    clear: () => m.clear(),
  };
  return m;
}
