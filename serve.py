#!/usr/bin/env python3
# Lokaler Starter MIT No-Cache-Headern.
#
# Warum: Der Browser cached ES-Module (js/*.js) teils aggressiv. Nach einem Update
# kann es dann "halb alte / halb neue" Dateien mischen -> Import-/Init-Fehler, im
# schlimmsten Fall "nichts mehr anklickbar". Dieser Server schickt bei JEDER Antwort
# Cache-Control: no-store -> der Browser holt immer die aktuelle Version.
#
# Start: Doppelklick auf "Ticketsystem starten.bat"  ODER  python serve.py [port]
# (Standard-Port 8000; das Konsolenfenster offen lassen.)
#
# Threading-Server (nicht TCPServer): Edge/Chrome oeffnen beim Start Leerlauf-
# Verbindungen (Preconnect) ohne Anfrage. Ein Server mit nur einem Thread haengt
# dahinter fest und beantwortet KEINE weiteren Anfragen -> Seite laedt nie.
#
# Nur 127.0.0.1: Die App ist damit ausschliesslich auf diesem Rechner erreichbar,
# nicht fuer andere Geraete im Netzwerk.

import http.server
import socketserver
import os
import sys
import threading
import webbrowser
import functools

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "src")


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def log_message(self, fmt, *args):
        sys.stdout.write("  " + (fmt % args) + "\n")


def main():
    if not os.path.isdir(ROOT):
        print("FEHLER: src-Ordner nicht gefunden: %s" % ROOT)
        sys.exit(1)
    handler = functools.partial(NoCacheHandler, directory=ROOT)
    # Unter Windows wuerde allow_reuse_address einen schon belegten Port stillschweigend
    # doppelt vergeben -> dort aus, damit die Meldung "Port belegt" wirklich kommt.
    socketserver.ThreadingTCPServer.allow_reuse_address = os.name != "nt"
    socketserver.ThreadingTCPServer.daemon_threads = True
    try:
        httpd = socketserver.ThreadingTCPServer(("127.0.0.1", PORT), handler)
    except OSError as e:
        print("FEHLER: Port %d belegt? (%s)  -> anderen Port: python serve.py 8010" % (PORT, e))
        sys.exit(1)
    url = "http://localhost:%d/" % PORT
    print("")
    print("  Starte Ticketsystem (No-Cache) ... bitte dieses Fenster offen lassen.")
    print("  -> %s" % url)
    print("  (Beenden mit Strg+C)")
    print("")
    threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n  Beendet.")
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
