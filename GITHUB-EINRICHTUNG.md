# Dashboard auf GitHub einrichten

Hier ist alles in kleinen Schritten. Du brauchst kein Profi zu sein.

## Kurz gesagt

- **GitHub Actions** holt alle 15 Minuten neue Daten und verschlüsselt sie.
- **GitHub Pages** zeigt die verschlüsselte Datei. Ohne Passwort sind keine Termine sichtbar.
- Namen, Kalender-Links und Tokens stehen **nicht** im Repository, sondern in Secrets.
- Alles ist kostenlos. Es werden keine Zahlungsdaten benötigt.

## Wichtige Entscheidung

Bei einem kostenlosen GitHub-Konto gibt es zwei Möglichkeiten:

| Variante | Sichtbarkeit | Voraussetzung |
| --- | --- | --- |
| **Öffentliches Repository + Verschlüsselung** (empfohlen) | Jeder sieht die Oberfläche, aber nur mit Passwort die Termine | keine |
| Privates Repository | Alles bleibt privat | GitHub Pages geht nur mit Pro/Team; Anzeige dann über Handy/Laptop |

Wir machen die erste Variante. Das Passwort schützt die Daten – nicht den Quelltext.

## 1. Repository anlegen

1. Gehe auf <https://github.com/new>.
2. Name: zum Beispiel `familien-dashboard`.
3. **Public** wählen (die Daten sind verschlüsselt).
4. Kein Häkchen bei „README“, „.gitignore“ oder „Lizenz“ – wir haben die Dateien schon.
5. Repository erstellen.

## 2. Dateien hochladen

Ich habe dir ein sauberes Paket erstellt:

`/tmp/opencode/familien-dashboard-pages.zip`

Darin sind alle Dateien, aber **keine** `.env.local`, keine `konfiguration/` und keine Klartext-JSONs.

1. ZIP entpacken.
2. Im neuen Repository auf **„Add file“ → „Upload files“** klicken.
3. Alle entpackten Dateien und Ordner hochziehen (auch den versteckten Ordner `.github`).
4. Mit **„Commit changes“** abschließen.

## 3. GitHub Pages einschalten

1. Im Repository auf **Settings** → **Pages** gehen.
2. Bei „Build and deployment“: **Deploy from a branch** wählen.
3. Branch: `main`, Ordner: `/ (root)`.
4. Speichern.

Danach ist die Adresse ungefähr:

`https://<DEINNAME>.github.io/familien-dashboard/`

## 4. Secrets eintragen

Im Repository: **Settings → Secrets and variables → Actions → New repository secret**.

Die Werte stehen lokal in `.env.local` und in `konfiguration/GITHUB_SECRET_WERTE.md`.

| Secret | Woher |
| --- | --- |
| `KALENDER_ICS_URL` | `.env.local` |
| `SCHULKALENDER_ICS_URL` | `.env.local` |
| `PERSON1_KALENDER_ICS_URL` | `.env.local` |
| `ARBEIT_KALENDER_ICS_URL` | `.env.local` |
| `MNSPRO_REFRESH_TOKEN` | `.env.local` – nur als erster Versuch; läuft nach einer Stunde ab |
| `MNSPRO_TENANT_ID` | `.env.local` |
| `MNSPRO_ORGANIZATION_ID` | `.env.local` |
| `MNSPRO_USER_ID` | `.env.local` |
| `MNSPRO_SCHULJAHR` | `.env.local` |
| `MNSPRO_BENUTZER` | E-Mail-Adresse des Schulkonto – nur lokal eintragen |
| `MNSPRO_PASSWORT` | Passwort des Schulkontos – **nie anderswo eintragen** |
| `DASHBOARD_PASSWORT` | `.env.local` – Passwort für die Verschlüsselung |
| `PERSONEN_JSON` | `konfiguration/GITHUB_SECRET_WERTE.md` |
| `QUELLEN_JSON` | `konfiguration/GITHUB_SECRET_WERTE.md` |

## 5. MNSpro automatisch aktualisieren

Der MNSpro-Refresh-Token hat eine feste Laufzeit von einer Stunde und wird **nicht** verlängert. Damit du ihn nicht stündlich neu kopieren musst, meldet sich der Workflow bei Bedarf über das normale Anmeldeformular der MNSpro-Web-App im Browser an. Dafür braucht er zwei weitere Secrets:

1. Im Repository auf **Settings → Secrets and variables → Actions → New repository secret** klicken.
2. Name `MNSPRO_BENUTZER`, Wert: die E-Mail-Adresse des Schulkontos. Der Wert steht nur lokal und kommt nicht in diese Anleitung.
3. Erneut **New repository secret** klicken.
4. Name `MNSPRO_PASSWORT`, Wert: das zugehörige Passwort.
5. Danach unter **Actions → Dashboard aktualisieren → Run workflow** einen Lauf starten.

Das Passwort wird nur in GitHub Secrets gespeichert und nie in eine Datei des Repositories geschrieben. Microsoft erlaubt die direkte Passwort-Anmeldung an der Schnittstelle nicht; der Workflow benutzt deshalb die gleiche Anmeldung wie die Web-App. Falls für das Schulkonto eine zweistufige Bestätigung aktiv ist, meldet der Lauf das klar – dann bleibt nur der manuelle Token.

Falls die API doch einen neuen Refresh-Token liefert, kann der Workflow ihn zurückspeichern. Dafür braucht er ein Extra-Secret:

1. GitHub oben rechts auf dein Profilbild → **Settings** → **Developer settings** → **Personal access tokens** → **Fine-grained tokens**.
2. **Generate new token** klicken.
3. Name: `Dashboard Token Rotation`.
4. Repository-Zugriff: nur dieses Repository auswählen.
5. Bei „Repository permissions“ → **Secrets**: **Read and write**.
6. Token erzeugen und kopieren.
7. Im Repository erneut bei **Settings → Secrets → Actions → New repository secret** eintragen:
   - Name: `GH_PAT`
   - Wert: der kopierte Token

Ohne `GH_PAT` funktioniert der Import weiterhin, ein neu gelieferter Token kann aber nicht zurückgespeichert werden. Mit `MNSPRO_BENUTZER` und `MNSPRO_PASSWORT` holt sich der Workflow bei Bedarf trotzdem automatisch einen neuen Token.

## 6. Testen

1. Im Repository auf den Reiter **Actions** klicken.
2. Links **„Dashboard aktualisieren“** auswählen.
3. Rechts auf **„Run workflow“** → **Run workflow**.
4. Nach ein paar Minuten sollte `data/verschluesselt.json` aktualisiert sein.
5. Die Pages-Adresse öffnen und das Passwort eingeben.

Der automatische Lauf startet danach alle 15 Minuten von selbst. GitHub kann ihn geringfügig verzögern – das ist normal.

### Ausgebliebene Läufe erkennen

- Oben auf dem Dashboard steht **„🕒 Zuletzt aktualisiert"** mit Uhrzeit. Bleibt ein Lauf aus, wird daraus **„⚠️ Aktualisierung ausgeblieben"** (nach 90 Minuten ohne neue Daten).
- Einzelne Quellen melden sich direkt in der Zeile darunter, zum Beispiel `⚠️ Kalender Arbeit unvollständig (konnte nicht geladen werden)`.
- In GitHub unter **Actions → Dashboard aktualisieren** siehst du jeden Lauf. Für eine E-Mail bei Fehlern in GitHub unter **Settings → Notifications → Actions** die Benachrichtigung für fehlgeschlagene Workflow-Läufe einschalten.

Mit dem Schalter **„Nach Personen“** kannst du jede der drei Ansichten zusätzlich nach Personen ordnen:

- **Heute + Nach Personen:** nur die Termine von heute, nebeneinander nach Personen.
- **Morgen + Nach Personen:** nur die Termine von morgen.
- **Woche + Nach Personen:** erst Montag, dann Dienstag usw. – innerhalb jedes Tages stehen die Personen nebeneinander. So werden niemals Termine verschiedener Tage in einer Zeile vermischt.

Im Querformat erscheint für jeden Tag eine gemeinsame Zeitleiste. Dadurch siehst du zum Beispiel sofort, dass ein Termin um 8:15 Uhr weiter unten beginnt als einer um 8:00 Uhr. Ganztägige Termine stehen in einer eigenen Zeile „Ganztag“ und machen die anderen Termine nicht schmal.

Die Terminkarten sind immer so breit wie ihre Spalte. Startzeit steht in Zeile 1, Endzeit in Zeile 2. Der Bindestrich liegt genau dazwischen (auf halber Zeilenhöhe) und ist über den beiden Zeiten zentriert. Überschneiden sich Termine zeitlich, werden sie übereinandergelegt und jeweils nur bis zum Beginn des nächsten Termins gezeigt. Ein Tippen auf eine Karte zeigt sie vollständig mit allen Details; sie bleibt offen, bis du eine andere Karte oder daneben tippst.

Oben in der Oberfläche stehen zwei Statusmeldungen: **„✅ MNSpro (Name) erreichbar“** oder **„⚠️ MNSpro (Name) funktioniert nicht …“** sowie **„✅ Kalender aktuell“** oder **„⚠️ Kalender nicht vollständig …“**. Kalender werden mit Person und Zweck benannt, zum Beispiel „Kalender <Person>“ oder „Kalender <Person> <Zweck>“. Bei einem Fehler heißt es kurz: „⚠️ Kalender <Person> <Zweck> unvollständig (konnte nicht geladen werden)“. So siehst du sofort, wenn ein Import fehlgeschlagen ist. Die Meldung verschwindet erst, wenn wieder ein erfolgreicher Import veröffentlicht wurde.

## 7. Passwort auf Geräten

Standardmäßig wird das Passwort nicht dauerhaft gespeichert. Nach jedem Neuladen der Seite musst du es eingeben. Innerhalb einer geöffneten Seite bleibt es im Arbeitsspeicher.

Die Entschlüsselung braucht 1.000.000 PBKDF2-Runden. Nach einer Fehleingabe wartet die Abfrage kurz; nach drei Fehlversuchen erscheint für 15 Sekunden ein Sperrbildschirm. Danach kommst du über **„Hauptseite öffnen“** zurück zur Passworteingabe.

Optional kannst du **„Passwort auf diesem Gerät merken“** aktivieren. Dann speichert der Browser das Passwort in seinem eigenen Passwortmanager und füllt es beim nächsten Besuch automatisch aus. Das funktioniert nur auf HTTPS-Seiten oder auf `localhost`/`127.0.0.1`. Zum Entfernen das gespeicherte Passwort im Browser-Passwortmanager löschen.

## Wichtig

- `.env.local`, `konfiguration/` und `downloads/` niemals hochladen.
- Falls du den MNSpro-Token doch einmal manuell erneuerst, musst du auch das GitHub-Secret `MNSPRO_REFRESH_TOKEN` aktualisieren. Mit `MNSPRO_BENUTZER` und `MNSPRO_PASSWORT` ist das nicht mehr nötig.
- Wenn du das Passwort änderst, muss sowohl `DASHBOARD_PASSWORT` in GitHub als auch die lokale Datei angepasst werden. Danach einmal `scripts/verschluesseln.py` lokal ausführen.
- Der Button **„Aktualisieren"** in der App startet auf GitHub Pages **keinen** Import – dafür fehlt ein Server. Er lädt aber die gerade veröffentlichte Datendatei neu. Neue Termine entstehen nur durch die automatischen Actions-Läufe.
