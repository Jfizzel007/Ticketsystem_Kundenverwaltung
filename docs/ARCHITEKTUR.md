# Architektur

## Aufbau

```
src/
  index.html            Gerüst: Seitenleiste, Ansichten, Dialoge
  css/styles.css        Farbthemen, Layouts, Bausteine
  fonts/                Schriften, lokal eingebunden
  js/
    app.js              Tickets, Board, Backlog, Dashboard, Kalender, Schnellsuche
    kunden.js           Kundenakte, Kundenübersicht, Heute, Termine
    schema.js           Status, Prioritäten, Typen, Felder eines Tickets
    kundeschema.js      dasselbe für Kunden
    ticketfilter.js     Filtern und Sortieren (ohne Oberfläche)
    reports.js          Kennzahlen (ohne Oberfläche)
    session.js          Einstellungen pro Browser: Person, Ansichten, Hintergrund
    theme.js            Farbthema und Layout
    store/
      index.js          Vertrag: die einzige Tür zu den Daten
      localStore.js     Umsetzung im localStorage
      demoData.js       Beispieldaten
serve.py, serve.ps1     kleiner lokaler Webserver
tests/                  schnelle Tests und Durchlauf im Browser
```

## Entscheidungen

**Eine Tür zu den Daten.** `app.js` und `kunden.js` importieren nur `store/index.js`. Dort steht der
Vertrag: `listTickets`, `saveTicket`, `moveTicket` und so weiter, fast alle asynchron. Genau deshalb
könnte ein Server die lokale Speicherung ersetzen, ohne dass die Oberfläche es merkt.

**Status, Farben und Felder an einer Stelle.** Board-Spalten, Auswahllisten und Farben kommen aus
`schema.js`. Eine neue Spalte ist dort eine Zeile.

**Statuswechsel werden mitgeschrieben.** `moveTicket` hält jeden Wechsel mit Zeitpunkt fest. Aus
diesem Verlauf berechnet `reports.js` Durchlaufzeit, Verweildauer und den Restverlauf des Sprints.

**Rechnen getrennt vom Zeichnen.** `ticketfilter.js` und `reports.js` kennen keine Oberfläche und
lassen sich darum direkt in Node testen.

**Kein Build-Schritt.** Der Browser lädt die Module so, wie sie im Repo liegen. Dafür braucht es einen
kleinen lokalen Webserver, weil Browser Module nicht per Doppelklick aus einer Datei laden.

## Sicherheit

- Der lokale Webserver hört nur auf `127.0.0.1`. Andere Geräte im Netzwerk erreichen ihn nicht.
- Eingaben werden vor der Anzeige maskiert. Fotos und Anhänge aus einem Backup werden nur als
  Datei-Daten übernommen, nicht als HTML. Ein Test spielt dafür ein präpariertes Backup ein.
- Die App ruft keine fremden Adressen auf.
- Daten im Browser sind nicht verschlüsselt. Für echte Kundendaten im Team bräuchte es einen Server
  mit Anmeldung und Rechten.

## Bekannte Schwächen

- `app.js` ist mit rund 2700 Zeilen zu groß. Board, Ticket-Dialog und Verwaltung wären gute eigene
  Module.
- Fotos liegen als Text im localStorage. IndexedDB wäre dafür der bessere Ort.
- Zwei offene Tabs aktualisieren sich nicht gegenseitig. Beim selben Ticket gewinnt der zuletzt
  gespeicherte Stand.
