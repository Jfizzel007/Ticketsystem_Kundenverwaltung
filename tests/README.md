# Tests

## Schnelle Tests (Node, rund 1 Sekunde)

```
node tests/run.mjs
```

Prüfen die Teile ohne Oberfläche. Keine Installation nötig, Node 18 oder neuer genügt.
Ende mit Code 0 heißt: alles grün.

| Datei | Prüft |
|---|---|
| `store.test.mjs` | Speichern, Löschen, Statuswechsel, Wiederkehr, Backup einlesen, kaputte Daten |
| `logic.test.mjs` | Filter, Sortierung, Kennzahlen |
| `demo.test.mjs` | Beispieldaten: jedes Feld ausgefüllt, alle Verweise gültig, nichts Echtes darin |

## Durchlauf im Browser (Windows, unter 1 Minute)

```
powershell -ExecutionPolicy Bypass -File tests\e2e\run-e2e.ps1
```

Startet Microsoft Edge unsichtbar und klickt 57 Schritte durch: Kunde anlegen, Gespräch notieren,
Ticket daraus machen, an ein Team geben, auf dem Board verschieben, filtern, Backup einlesen und
mehr. Braucht Edge, Node und Python. Offene Edge-Fenster bleiben unberührt.

| Datei | Aufgabe |
|---|---|
| `e2e/driver.js` | die Schritte; läuft in der Seite nach `app.js` |
| `e2e/gen-drive.mjs` | baut die Testseite `src/_e2e.html` |
| `e2e/run-e2e.ps1` | startet Server und Edge, wertet aus, räumt auf |

Das Protokoll liegt danach in `tests/e2e/last-run.log`.

## Neue Funktion, neuer Test

Logik gehört in `store.test.mjs` oder `logic.test.mjs`, ein Bedienablauf als neuer `step(...)` in
`e2e/driver.js`. Wird ein Test rot, wird die Ursache behoben und nicht der Test abgeschwächt.
