# Ticketsystem mit Kundenverwaltung

[![Tests](https://github.com/Jfizzel007/Ticketsystem_Kundenverwaltung/actions/workflows/tests.yml/badge.svg)](https://github.com/Jfizzel007/Ticketsystem_Kundenverwaltung/actions/workflows/tests.yml)

Tickets, Kanban-Board, Sprints und Kundenakte in einer Oberfläche. Läuft komplett im Browser,
ohne Installation, ohne Konto und ohne Server.

Entstanden ist es als privates Projekt aus einer einfachen Frage: Wie viel Ticketsystem bekommt man
hin, wenn man auf Frameworks, Datenbank und Build-Schritt verzichtet?

![Dashboard mit Kennzahlen, Board, Heute-Liste, Kundenstatus und Kalender](docs/bilder/dashboard.png)

## Ausprobieren

1. Oben rechts auf **Code → Download ZIP** klicken und entpacken (oder das Repo klonen).
2. Starten:
   - **Windows:** Doppelklick auf `Ticketsystem starten.bat`
   - **Mac / Linux:** `python3 serve.py`
3. Der Browser öffnet `http://localhost:8000`. Das Konsolenfenster dabei offen lassen.

Beim ersten Start sind **Beispieldaten** geladen: 3 Projekte, 38 Tickets, 8 Kunden, 8 Personen,
3 Teams und 5 Sprints. Alles ist frei erfunden, und die Termine richten sich nach dem heutigen Tag.

Im Hinweisbalken oben zeigen zwei Knöpfe, was man alles eintragen kann:

| Knopf | Zeigt |
|---|---|
| **Ticket mit allen Feldern** | ein Ticket, in dem jedes Feld ausgefüllt ist, samt Checkliste, Fotos, Dateien, Abhängigkeiten, Zeitbuchungen und Kommentaren |
| **Kunde mit allen Feldern** | eine Kundenakte mit Gesprächsverlauf, Fragen und Antworten, Aufgaben und verknüpften Tickets |

**Leer starten** räumt alles weg für eigene Daten, **Demo laden** in der Seitenleiste holt die
Beispiele zurück. Beides lässt sich direkt danach rückgängig machen.

## Was es kann

**Tickets**
- Board mit Ziehen und Ablegen, Limits je Spalte, Zeilen nach Person, Kunde oder Projekt
- Backlog und Sprints, wiederkehrende Tickets, Vorlagen, Abhängigkeiten
- Kommentare und Beschreibung mit Formatierung, Zeitbuchung gegen Schätzung, Fotos und Dateien
- Filter, gespeicherte Ansichten, Mehrfachbearbeitung, Schnellsuche mit <kbd>Strg</kbd>+<kbd>K</kbd>

**Kunden**
- Kundenakte mit Gesprächsverlauf, Aufgaben, Terminen und Ampel für den Zustand
- Tickets direkt aus dem Kundengespräch anlegen und an ein Team weitergeben
- „Heute" sammelt, was ansteht: Termine, überfällige Aufgaben, offene Fragen

**Auswertung und Daten**
- Durchlaufzeit, Bearbeitungszeit, Verweildauer je Status, Restverlauf des Sprints, Aufwand je Kunde
- Backup und Wiederherstellung als JSON-Datei, Tickets als CSV für Excel
- 10 Farbthemen und 5 Layouts, auch am Handy bedienbar

| Board im Layout „Dark Pro" | Ticket |
|---|---|
| ![Kanban-Board in dunklem Layout](docs/bilder/dunkel.png) | ![Ticket mit ausgefüllten Feldern](docs/bilder/ticket.png) |

| Kundenakte | Auswertung |
|---|---|
| ![Kundenakte mit Gesprächsverlauf und Stammdaten](docs/bilder/kunde.png) | ![Auswertung mit Durchlaufzeiten](docs/bilder/auswertung.png) |

## Technik

HTML, CSS und JavaScript ohne Framework und ohne Build-Schritt. Einzige Bibliothek ist
[SortableJS](https://github.com/SortableJS/Sortable) für das Ziehen der Karten. Schriften liegen im
Repo, die App lädt nichts aus dem Internet nach.

Die Oberfläche spricht nie direkt mit dem Speicher, sondern nur mit einer Zwischenschicht
(`src/js/store/index.js`). Ein Server mit Datenbank ließe sich dort einsetzen, ohne die Oberfläche
umzubauen. Mehr dazu in [docs/ARCHITEKTUR.md](docs/ARCHITEKTUR.md).

## Tests

```
node tests/run.mjs
```

159 schnelle Prüfungen für Speicher, Filter, Auswertung und Beispieldaten. Sie laufen auch bei jedem
Push. Dazu kommt ein Durchlauf mit 57 Schritten, der die App in einem echten Browser durchklickt:
siehe [tests/README.md](tests/README.md).

## Grenzen

- **Für eine Person an einem Rechner.** Die Daten liegen im Browser. Es gibt keinen Abgleich zwischen
  Geräten und keine Anmeldung; „Angemeldet als" wechselt nur die Sicht und ist kein Zugriffsschutz.
- **Platz im Browser ist begrenzt**, meist auf etwa 5 MB. Viele Fotos füllen ihn schnell. Die App
  warnt, wenn nichts mehr gespeichert werden kann.
- **Backup nicht vergessen:** Wer die Browserdaten löscht, löscht auch die Tickets.

## Wie es entstanden ist

Von Mai bis Juli 2026 in der Freizeit, gebaut mit [Claude Code](https://claude.com/claude-code) als
Programmierpartner. Idee, Anforderungen, Entscheidungen und Abnahme kamen von mir, der Code entstand
im Wechselspiel. Der Verlauf zeigt die einzelnen Schritte. Für die Veröffentlichung habe ich interne
Notizen entfernt, die Beispieldaten neu erstellt und mehrere Fehler behoben.

Lizenzen der enthaltenen Bibliothek und Schriften: [LICENSES.md](LICENSES.md)
