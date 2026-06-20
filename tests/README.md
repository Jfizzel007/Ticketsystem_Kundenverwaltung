# Tests — automatischer Audit/Bug-Tester

Ziel: **vor jedem Push** schnell prüfen, dass nichts kaputt ist — und mit jedem neuen Feature
mitwachsen, damit Updates (auch später online) möglichst bugfrei sind.

Zwei Ebenen:

## 1. Schnelle Logik-/Store-Tests (Node, ~1 s, kein Browser)
Testen die Datenschicht (`store/localStore.js`) und die DOM-freien Module
(`ticketfilter.js`, `reports.js`) — jede Funktion + bekannte Edge-Cases.

```
node tests/run.mjs
```
Exit-Code 0 = grün, 1 = mind. ein Fehler. Aktueller Umfang: Store + Logik (77+ Checks).

Dateien:
- `tests/_assert.mjs` — Mini-Assertions + localStorage-Shim.
- `tests/store.test.mjs` — alle Store-Funktionen (CRUD aller Sammlungen, moveTicket/Transition-Log,
  Wiederkehr-Spawn, Import/Export/Merge, Null-/Korrupt-Robustheit …).
- `tests/logic.test.mjs` — Filter (inkl. Fälligkeit/Sprint), Sortierung, Reports (Lead/Cycle/Verweildauer).
- `tests/run.mjs` — Runner (aggregiert alle Suites).

## 2. End-to-End (echter Browser, Headless Edge)
Klickt echte UI-Flows durch: Kunde anlegen → Gespräch/To-do → Schnell-Ticket → Routing an
Abteilung → rollenabhängige Maske (Melder reduziert / Team voll) → Board-Verschiebung (Bereich) →
Filter/Ansicht → Bulk-Edit → Command-Palette → Kalender → wiederkehrendes Ticket → Aufräumen.

```
powershell -ExecutionPolicy Bypass -File tests\e2e\run-e2e.ps1
```
Voraussetzungen: Microsoft Edge + Python (für den lokalen Testserver). Der Lauf erzeugt temporär
`src/_e2e.html` (gitignored), startet einen Server an der Repo-Wurzel, lädt den Treiber headless,
parst das Ergebnis und räumt auf. Exit-Code 0 = grün.

Dateien:
- `tests/e2e/driver.js` — die Testschritte (laufen im Browser nach `app.js`).
- `tests/e2e/gen-drive.mjs` — baut `src/_e2e.html` (index.html + Treiber).
- `tests/e2e/run-e2e.ps1` — Orchestrierung (Server + Edge + Auswertung + Cleanup).

## So wächst der Tester mit (WICHTIG)
Bei **jedem neuen Feature**:
1. **Store/Logik:** im passenden Abschnitt von `store.test.mjs` bzw. `logic.test.mjs` neue
   `t.ok(...)`/`t.eq(...)`/`t.throws(...)`-Checks ergänzen (neues Feld, neue Funktion, neue Edge-Cases).
2. **E2E:** in `tests/e2e/driver.js` einen neuen `await step('feature_xy', async () => { … assert(...) })`
   hinzufügen, der den UI-Flow durchklickt.
3. Beide grün → committen/pushen. Bei Rot: Ursache fixen, nicht den Test abschwächen.

Konvention: Tests sind die Verifikations-Grundlage des Projekts (vgl. `CLAUDE.md` „Gate"). Kein
kaputter Stand wird committet.
