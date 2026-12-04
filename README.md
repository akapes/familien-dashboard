# Familien-Dashboard

Mobile-first Progressive Web App für einen privaten Familienplan mit Stundenplan, Kalendern, PDF-Notizen und Vertretungen. Die Anwendung besteht nur aus HTML, CSS und JavaScript und kann direkt auf GitHub Pages bereitgestellt werden.

Die Termine können für die Veröffentlichung **verschlüsselt** werden. Dann liegen im Repository nur noch verschlüsselte Daten; ohne Passwort ist kein Termin sichtbar.

## Lokal testen

Wegen des Ladens lokaler Dateien muss die Seite über einen Webserver geöffnet werden:

```bash
python3 scripts/server.py
```

Danach `http://127.0.0.1:8000` im Browser öffnen. Ein einfaches `python3 -m http.server 8000` funktioniert ebenfalls, dann bleiben die automatischen Importe aber aus.

Soll das Dashboard im eigenen WLAN erreichbar sein, den Server so starten:

```bash
python3 scripts/server.py --host 0.0.0.0
```

Danach `http://<IP-Adresse-des-Geräts>:8000` öffnen. Ohne `--host` bleibt der Server nur auf dem Gerät selbst erreichbar.

Wenn ein Gerät mit einer Port-Angabe nicht klar kommt, Port 80 verwenden:

```bash
python3 scripts/server.py --host 0.0.0.0 --port 80
```

### Automatische Aktualisierung

Solange `scripts/server.py` läuft, passiert folgendes:

- **Kalender:** Alle konfigurierten Quellen werden zur vollen Stunde importiert. Beim Start der Ansicht werden sie zusätzlich angestoßen, falls der letzte Import älter als 55 Minuten ist.
- **Vertretungs-PDFs:** Alle 30 Minuten wird geprüft, ob ein Plan für heute oder morgen fehlt. Wochenendtage werden übersprungen – am Freitagabend wird gar nicht und am Sonntagabend der Plan für Montag geholt.
- **MNSpro:** Der Refresh-Token wird automatisch gegen ein neues Access-Token getauscht und der rotierte Token zurück in `.env.local` geschrieben.

## Konfiguration

Namen und Quell-Zuordnungen stehen **nicht im Quelltext**, sondern in lokalen Dateien:

```text
konfiguration/personen.json
konfiguration/quellen/familie.json
konfiguration/quellen/schule.json
konfiguration/quellen/kalender1.json
konfiguration/quellen/arbeit.json
konfiguration/quellen/mnspro.json
konfiguration/quellen/vertretungen.json
```

`personen.json` enthält die Namen, Farben und Aliase. Optional stehen dort auch die gemeinsame `zuhause`-Adresse und die Fahrraddauer je Schulziel. Weg-Termine werden für Personen mit einer `kind`-Rolle erzeugt, sobald der erste Termin des Tages außer Haus stattfindet; nach dem letzten Termin entsteht analog der Rückweg. Ausgefallene oder nicht beanspruchte Randstunden verschieben beide Fahrten:

```json
{
  "zuhause": { "adresse": "Musterstraße 1, 12345 Berlin" },
  "wege": { "schule": 30, "mnspro": 16 }
}
```

Die Schlüssel `schule` und `mnspro` entsprechen den Schulorten, die bereits für die Stundenpläne hinterlegt sind. Die Minuten sind Tür-zu-Tür-Werte: inklusive Rad anschließen, Fußweg, Ampeln, Kinder-Tempo und etwas Puffer. Fehlt ein Wert, gelten 20 Minuten.

Jede Datei unter `quellen/` enthält die Person, der diese Quelle zugeordnet wird. Diese Dateien sind in `.gitignore` aufgeführt und werden nicht veröffentlicht.

Die geheimen Zugangsdaten stehen in `.env.local` (siehe `.env.example`): Kalender-Links, MNSpro-Token und `DASHBOARD_PASSWORT`.

## Verschlüsselung

`scripts/verschluesseln.py` packt alle lokalen JSON-Dateien zusammen mit der Personenliste und verschlüsselt sie mit AES-GCM. Das Passwort kommt aus `DASHBOARD_PASSWORT`; es steht nie im Repository.

```bash
pip install cryptography
python3 scripts/verschluesseln.py
```

Ergebnis ist `data/verschluesselt.json`. Nur diese Datei wird veröffentlicht; die Klartext-JSONs bleiben lokal. Die App fragt beim Start nach dem Passwort und entschlüsselt die Daten im Browser. Ohne Passwort erscheinen keine Termine.

Der Schlüssel wird mit **1.000.000 PBKDF2-Runden** aus dem Passwort abgeleitet. Nach einer Fehleingabe wartet die Abfrage kurz, nach drei Fehlversuchen erscheint ein Sperrbildschirm mit 15 Sekunden Wartezeit. Erst über die Schaltfläche **„Hauptseite öffnen“** gelangt man zurück zur Passworteingabe.

## GitHub Actions

Der Workflow `.github/workflows/aktualisieren.yml` läuft alle 15 Minuten:

1. Geheimnisse aus Repository-Secrets in `.env.local` und `konfiguration/` schreiben
2. `scripts/entschluesseln.py` stellt die letzte veröffentlichte Fassung wieder her – so bleiben Termine erhalten, wenn ein Import scheitert
3. Kalender, MNSpro und Vertretungsplan importieren
4. `scripts/verschluesseln.py` ausführen
5. nur `data/verschluesselt.json` committen

Wichtig: Der MNSpro-Refresh-Token stammt aus einer SPA-Anmeldung und hat eine **feste Laufzeit von einer Stunde**. Er wird beim Einlösen nicht verlängert. Deshalb setzt der Workflow die Secrets `MNSPRO_BENUTZER` und `MNSPRO_PASSWORT` ein und holt sich damit bei Bedarf selbst einen neuen Token. Ein manuelles Kopieren des Tokens ist dann nicht mehr nötig. Ist für das Schulkonto eine zweistufige Bestätigung aktiv, funktioniert die automatische Anmeldung nicht – dann bleibt nur der manuelle Token. `GH_PAT` erlaubt dem Workflow außerdem, ein von der API geliefertes neues Token zurückzuschreiben.

Eine ausführliche Schritt-für-Schritt-Anleitung steht in [`GITHUB-EINRICHTUNG.md`](GITHUB-EINRICHTUNG.md).

## Ansichten

- **Heute / Morgen:** Zeitachse mit allen Terminen des Tages.
- **Woche:** sieben Tageskarten nebeneinander.
- **Personen:** eine Spalte pro Person – ideal im Querformat oder auf großen Bildschirmen.
- **Filter:** Personen ein-/ausblenden oder solo schalten; „Alle“ setzt zurück.
- **Farben:** jede Person hat eine eigene Farbe; gemeinsame Termine zeigen mehrere Farben.
- **PDF-Notizen und Vertretungen:** Änderungen und Entfälle werden farbig markiert.
- **Offline:** nach dem ersten Laden funktioniert die App ohne Verbindung.

## Datenquellen

- Familienkalender und weitere ICS-Kalender
- Schulkalender aus itslearning
- MNSpro-Stundenplan mit automatischem Token-Tausch
- Schulischer Vertretungsplan als PDF
- Wöchentlich wiederkehrende Stundenpläne in `data/timetables.json`

## Hinweise

- `.env.local`, `konfiguration/` und `downloads/` niemals hochladen.
- Wenn der MNSpro-Token später manuell erneuert wird, muss auch das GitHub-Secret `MNSPRO_REFRESH_TOKEN` aktualisiert werden.
- Der Button **„Aktualisieren"** löst nur mit dem lokalen Server einen Import aus. Auf GitHub Pages lädt er die veröffentlichten Daten neu; die Aktualisierung selbst läuft über Actions.
