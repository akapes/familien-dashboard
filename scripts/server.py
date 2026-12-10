#!/usr/bin/env python3
"""Lokaler Server für das Familien-Dashboard mit automatischen Aktualisierungen.

Dient statische Dateien wie http.server aus und bietet zusätzlich:

  POST /api/refresh-kalender   alle ICS-Imports und MNSpro starten (höchstens stündlich)
  POST /api/refresh-pdf        fehlende Vertretungs-PDFs suchen
  GET  /api/status             letzte Importläufe

Ein Hintergrund-Thread führt alle konfigurierten Kalender jede Stunde sowie die PDF-Suche
alle 30 Minuten aus. Auf GitHub Pages sind diese Endpunkte nicht verfügbar;
die App ignoriert das und zeigt die zuletzt veröffentlichten Daten.
"""

from __future__ import annotations

import argparse
import datetime as dt
import html
import http.server
import json
import namen
import os
import subprocess
import threading
import time
import urllib.parse
from pathlib import Path

import kalender

ROOT = Path(__file__).resolve().parents[1]
PORT = 8000
KALENDER_ABSTAND = 55 * 60
MNSPRO_ABSTAND = 55 * 60

# Status-Schlüssel → Kalenderquelle und Kommandozeile für kalender.py
KALENDER_LAEUFE = {
    'kalender': ('familie', []),
    'schulkalender': ('schule', ['--kalender', 'schule']),
    'kalender1': ('p1', ['--kalender', 'p1']),
    'arbeit': ('arbeit', ['--kalender', 'arbeit']),
}

STATUS: dict[str, dict] = {}
SPERREN = {
    'kalender': threading.Lock(),
    'schulkalender': threading.Lock(),
    'kalender1': threading.Lock(),
    'arbeit': threading.Lock(),
    'mnspro': threading.Lock(),
    'pdf': threading.Lock(),
}
# Immer nur eine Verschlüsselung gleichzeitig – sonst könnten zwei Läufe
# dieselbe data/verschluesselt.json halbfertig überschreiben.
VERSCHLUESSELN_SPERRE = threading.Lock()


def jetzt_iso() -> str:
    return dt.datetime.now().astimezone().replace(microsecond=0).isoformat()


def lauf_skript(name: str, argumente: list[str], mindestabstand: int = 0,
                erzwingen: bool = False, schluessel: str | None = None) -> dict:
    """Ein Import-Skript ausführen, aber Doppelläufe und zu schnelle Rufe vermeiden."""
    schluessel = schluessel or name
    if schluessel not in SPERREN:
        schluessel = 'pdf' if name == 'vertretungsplan.py' else 'kalender'
    sperre = SPERREN[schluessel]
    if not sperre.acquire(blocking=False):
        return {'skript': name, 'status': 'läuft bereits'}

    try:
        letzter = STATUS.get(schluessel, {})
        if (not erzwingen and mindestabstand and letzter.get('erfolg') and
                time.time() - letzter.get('zeitpunkt', 0) < mindestabstand):
            return {
                'skript': name,
                'status': 'übersprungen',
                'letzterLauf': letzter.get('zeit'),
            }

        befehl = ['python3', str(ROOT / 'scripts' / name), *argumente]
        try:
            ergebnis = subprocess.run(
                befehl,
                cwd=ROOT,
                capture_output=True,
                text=True,
                timeout=300,
                check=False,
            )
            ausgabe = (ergebnis.stdout + ergebnis.stderr).strip()[-3000:]
            erfolg = ergebnis.returncode == 0
        except subprocess.TimeoutExpired as fehler:
            ausgabe = f'Zeitüberschreitung: {fehler}'
            erfolg = False

        STATUS[schluessel] = {
            'skript': name,
            'status': 'fertig',
            'zeit': jetzt_iso(),
            'zeitpunkt': time.time(),
            'erfolg': erfolg,
            'ausgabe': ausgabe,
        }
        print(f'[{jetzt_iso()}] {schluessel}: {"OK" if erfolg else "FEHLER"}')
        if ausgabe:
            print(ausgabe)
        return STATUS[schluessel]
    finally:
        sperre.release()


def daten_verschluesseln() -> dict:
    """Nach einem Import die verschlüsselte Datei für die Oberfläche erneuern."""
    with VERSCHLUESSELN_SPERRE:
        try:
            ergebnis = subprocess.run(
                ['node', str(ROOT / 'scripts' / 'verschluesseln-node.js')],
                cwd=ROOT, capture_output=True, text=True, timeout=120, check=False,
            )
            erfolg = ergebnis.returncode == 0
            ausgabe = (ergebnis.stdout + ergebnis.stderr).strip()[-1000:]
        except (OSError, subprocess.TimeoutExpired) as fehler:
            erfolg = False
            ausgabe = f'Verschlüsselung nicht möglich: {fehler}'
    print(f'[{jetzt_iso()}] verschluesseln: {"OK" if erfolg else "FEHLER"}')
    if ausgabe:
        print(ausgabe)
    return {'status': 'fertig', 'erfolg': erfolg, 'ausgabe': ausgabe}


def aktive_kalender() -> dict[str, list[str]]:
    """Nur Kalender mit hinterlegter ICS-Adresse importieren."""
    umgebung = kalender.dotenv_werte(ROOT / '.env.local')
    for schluessel, wert in kalender.dotenv_werte(ROOT / '.env').items():
        umgebung.setdefault(schluessel, wert)
    aktiv: dict[str, list[str]] = {}
    for schluessel, (quelle, argumente) in KALENDER_LAEUFE.items():
        env_name = kalender.QUELLEN[quelle]['env']
        if os.environ.get(env_name) or umgebung.get(env_name):
            aktiv[schluessel] = argumente
    return aktiv


def mnspro_aktiv() -> bool:
    """Nur importieren, wenn ein Token in .env.local oder der Umgebung liegt."""
    umgebung = kalender.dotenv_werte(ROOT / '.env.local')
    for schluessel, wert in kalender.dotenv_werte(ROOT / '.env').items():
        umgebung.setdefault(schluessel, wert)
    return bool(
        os.environ.get('MNSPRO_REFRESH_TOKEN') or umgebung.get('MNSPRO_REFRESH_TOKEN') or
        os.environ.get('MNSPRO_ACCESS_TOKEN') or umgebung.get('MNSPRO_ACCESS_TOKEN')
    )


def pdf_argumente(erzwingen: bool = False) -> list[str]:
    """Ab 18 Uhr gilt die Abendregel; ein manueller Klick umgeht die Kurzpause."""
    argumente = ['--auto']
    if dt.datetime.now().astimezone().hour >= 18:
        argumente.append('--abend')
    if erzwingen:
        argumente.append('--force')
    return argumente


def naechster_zeitpunkt(minuten: int) -> float:
    """Nächste volle Stunde bzw. nächste halbe Stunde als Unix-Zeit."""
    jetzt = dt.datetime.now().astimezone()
    if minuten == 60:
        basis = jetzt.replace(minute=0, second=0, microsecond=0) + dt.timedelta(hours=1)
    else:
        minute = 0 if jetzt.minute < 30 else 30
        basis = jetzt.replace(minute=minute, second=0, microsecond=0) + dt.timedelta(minutes=30)
    return basis.timestamp()


def planer() -> None:
    kalender_naechst = naechster_zeitpunkt(60)
    pdf_naechst = naechster_zeitpunkt(30)
    while True:
        jetzt = time.time()
        if jetzt >= kalender_naechst:
            for schluessel, argumente in aktive_kalender().items():
                lauf_skript('kalender.py', argumente, mindestabstand=KALENDER_ABSTAND,
                            schluessel=schluessel)
            if mnspro_aktiv():
                lauf_skript('mnspro.py', [], mindestabstand=MNSPRO_ABSTAND,
                            schluessel='mnspro')
            kalender_naechst = naechster_zeitpunkt(60)
        if jetzt >= pdf_naechst:
            lauf_skript('vertretungsplan.py', pdf_argumente(), schluessel='pdf')
            pdf_naechst = naechster_zeitpunkt(30)
        time.sleep(20)


TV_DATEIEN = (
    'kalender.json', 'schulkalender.json', 'kalender1.json', 'arbeit.json',
    'mnspro.json', 'vertretungen.json'
)
TV_FARBEN = {eintrag['name']: eintrag['farbe'] for eintrag in namen.personen()}
TV_FARBEN['Alle'] = '#cbd5e1'
WOCHENTAGE = ('Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So')
WOCHENTAGE_LANG = (
    'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag',
    'Freitag', 'Samstag', 'Sonntag'
)


def lade_tv_json(dateiname: str) -> dict:
    try:
        return json.loads((ROOT / 'data' / dateiname).read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return {}


def tv_eintraege() -> list[dict]:
    """Termine für heute und morgen, inklusive wiederkehrender Stundenpläne."""
    heute = dt.date.today()
    tage = (heute, heute + dt.timedelta(days=1))
    datumswerte = {tag.isoformat() for tag in tage}
    eintraege: list[dict] = []

    for dateiname in TV_DATEIEN:
        for eintrag in lade_tv_json(dateiname).get('entries', []):
            if eintrag.get('date') in datumswerte:
                eintraege.append(dict(eintrag))

    vorhanden = {
        (e.get('date'), e.get('person'), e.get('startTime')) for e in eintraege
    }
    stundenplan = lade_tv_json('timetables.json')
    for tag in tage:
        wochentag = WOCHENTAGE[tag.weekday()]
        for eintrag in stundenplan.get('entries', []):
            if wochentag not in eintrag.get('wochentage', []):
                continue
            schluessel = (tag.isoformat(), eintrag.get('person'), eintrag.get('startTime'))
            if schluessel in vorhanden:
                continue
            kopie = dict(eintrag)
            kopie['date'] = tag.isoformat()
            kopie.setdefault('source', 'timetable')
            eintraege.append(kopie)

    eintraege.sort(key=lambda e: (
        e.get('date', ''), e.get('startTime', '') or '99:99', e.get('person', '')
    ))
    return eintraege


def tv_seite() -> str:
    """Komplett fertiges HTML ohne JavaScript für sehr alte Browser."""
    eintraege = tv_eintraege()
    heute = dt.date.today()
    tage = (heute, heute + dt.timedelta(days=1))
    stand = dt.datetime.now().strftime('%d.%m.%Y %H:%M')

    abschnitte = []
    for tag in tage:
        datumsstring = tag.isoformat()
        titel = 'Heute' if tag == heute else 'Morgen'
        schoener_datum = f'{WOCHENTAGE_LANG[tag.weekday()]}, {tag.strftime("%d.%m.%Y")}'
        zeilen = [e for e in eintraege if e.get('date') == datumsstring]

        if not zeilen:
            abschnitte.append(
                f'<h2>{titel} – {html.escape(schoener_datum)}</h2>'
                '<p>Keine Einträge.</p>'
            )
            continue

        abschnitte.append(f'<h2>{titel} – {html.escape(schoener_datum)}</h2>')
        abschnitte.append('<table>')
        for eintrag in zeilen:
            person = eintrag.get('person') or (eintrag.get('personen') or ['Alle'])[0]
            farbe = TV_FARBEN.get(person, '#cbd5e1')
            zeit = html.escape(str(eintrag.get('startTime', '')))
            titel_text = html.escape(str(eintrag.get('title', '')))
            details = html.escape(str(eintrag.get('details') or eintrag.get('hinweis') or ''))
            entfallen = bool(eintrag.get('istEntfallen')) or any(
                wechsel.get('entfaellt') for wechsel in eintrag.get('changes', [])
            )
            if entfallen:
                titel_text = f'<span class="entfallen">{titel_text} (entfällt)</span>'
            zusatz = f'<br><span class="hinweis">{details}</span>' if details else ''
            abschnitte.append(
                '<tr>'
                f'<td class="zeit">{zeit}</td>'
                f'<td class="person">{html.escape(str(person))}</td>'
                f'<td class="eintrag" style="border-left-color:{farbe}">'
                f'{titel_text}{zusatz}</td>'
                '</tr>'
            )
        abschnitte.append('</table>')

    return '\n'.join([
        '<!DOCTYPE html>',
        '<html lang="de"><head><meta charset="utf-8">',
        '<title>Familien-Dashboard – TV-Ansicht</title>',
        '<style>',
        'body { font-family: Arial, sans-serif; font-size: 16px; color: #1f2937; margin: 12px; }',
        'h1 { font-size: 22px; margin: 0 0 4px 0; }',
        'h2 { font-size: 18px; margin: 18px 0 6px 0; }',
        'p { margin: 6px 0; }',
        'table { width: 100%; border-collapse: collapse; }',
        'td { border-bottom: 1px solid #dddddd; padding: 6px 4px; vertical-align: top; }',
        '.zeit { width: 65px; font-weight: bold; }',
        '.person { width: 110px; }',
        '.eintrag { border-left: 5px solid #cbd5e1; padding-left: 7px; }',
        '.hinweis { color: #666666; font-size: 13px; }',
        '.entfallen { color: #b91c1c; text-decoration: line-through; }',
        'a { color: #2563eb; }',
        '</style></head><body>',
        '<h1>Familien-Dashboard</h1>',
        f'<p class="hinweis">Einfache Ansicht für ältere Browser · Stand: {html.escape(stand)}</p>',
        *abschnitte,
        '<p class="hinweis"><a href="/">Zur vollständigen App</a></p>',
        '</body></html>'
    ])


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def json_antwort(self, daten: dict, status: int = 200) -> None:
        body = json.dumps(daten, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def html_antwort(self, text: str) -> None:
        body = text.encode('utf-8')
        self.send_response(200)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self) -> None:
        pfad = self.path.split('?', 1)[0]
        erzwingen = 'force=1' in self.path
        if pfad == '/api/refresh-kalender':
            ergebnisse = {
                schluessel: lauf_skript(
                    'kalender.py', argumente, mindestabstand=KALENDER_ABSTAND,
                    erzwingen=erzwingen, schluessel=schluessel
                )
                for schluessel, argumente in aktive_kalender().items()
            }
            ergebnisse['verschluesseln'] = daten_verschluesseln()
            self.json_antwort(ergebnisse)
        elif pfad == '/api/refresh-mnspro':
            ergebnisse = {}
            if mnspro_aktiv():
                ergebnisse['mnspro'] = lauf_skript(
                    'mnspro.py', [], mindestabstand=MNSPRO_ABSTAND,
                    erzwingen=erzwingen, schluessel='mnspro'
                )
            else:
                ergebnisse['mnspro'] = {'status': 'uebersprungen', 'grund': 'nicht aktiv'}
            ergebnisse['verschluesseln'] = daten_verschluesseln()
            self.json_antwort(ergebnisse)
        elif pfad == '/api/refresh-pdf':
            ergebnisse = {'pdf': lauf_skript(
                'vertretungsplan.py', pdf_argumente(erzwingen), erzwingen=erzwingen,
                schluessel='pdf'
            )}
            ergebnisse['verschluesseln'] = daten_verschluesseln()
            self.json_antwort(ergebnisse)
        else:
            self.json_antwort({'fehler': 'Unbekannter Endpunkt'}, 404)

    def send_head(self):
        """Versteckte Dateien wie .env.local nie ausliefern."""
        pfad = urllib.parse.urlparse(self.path).path
        if any(teil.startswith('.') for teil in pfad.split('/')):
            self.send_error(404, 'Nicht gefunden')
            return None
        return super().send_head()

    def do_GET(self) -> None:
        pfad = self.path.split('?', 1)[0]
        if pfad == '/api/status':
            self.json_antwort(STATUS)
            return
        if pfad in ('/tv', '/tv/'):
            self.html_antwort(tv_seite())
            return
        super().do_GET()


def main() -> None:
    parser = argparse.ArgumentParser(description='Familien-Dashboard lokal bereitstellen')
    parser.add_argument(
        '--host', default='127.0.0.1',
        help='Bindungsadresse; 0.0.0.0 macht die Seite im WLAN erreichbar (Standard: nur lokal)'
    )
    parser.add_argument(
        '--port', type=int, default=PORT,
        help=f'Port (Standard: {PORT}); zum Beispiel 80 für eine kurze Adresse ohne Port'
    )
    argumente = parser.parse_args()
    server = http.server.ThreadingHTTPServer((argumente.host, argumente.port), Handler)
    threading.Thread(target=planer, daemon=True, name='auto-sync').start()
    print(f'Familien-Dashboard: http://127.0.0.1:{argumente.port}')
    if argumente.host == '0.0.0.0':
        print('Im WLAN zusätzlich erreichbar über die IP-Adresse dieses Geräts.')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == '__main__':
    main()
