#!/usr/bin/env python3
"""Zuletzt veröffentlichte Daten lokal wiederherstellen.

In GitHub Actions liegen die Klartext-JSONs nicht im Repository. Dieser Schritt
liest sie aus `data/verschluesselt.json` zurück, damit ein fehlgeschlagener
Import die bisherigen Termine behalten kann. Die Dateien bleiben lokal und
werden nicht eingecheckt.
"""

from __future__ import annotations

import base64
import json
import os
import sys
from pathlib import Path

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

from kalender import dotenv_werte

ROOT = Path(__file__).resolve().parents[1]
DATEIEN = (
    'dashboard.json', 'timetables.json', 'kalender.json', 'schulkalender.json',
    'kalender1.json', 'arbeit.json', 'mnspro.json', 'vertretungen.json'
)


def passwort_lesen() -> str:
    umgebung = dotenv_werte(ROOT / '.env.local')
    for schluessel, wert in dotenv_werte(ROOT / '.env').items():
        umgebung.setdefault(schluessel, wert)
    return (os.environ.get('DASHBOARD_PASSWORT') or umgebung.get('DASHBOARD_PASSWORT', '')).strip()


def main() -> int:
    passwort = passwort_lesen()
    if not passwort:
        print('DASHBOARD_PASSWORT fehlt – Wiederherstellung übersprungen.', file=sys.stderr)
        return 2
    paket = json.loads((ROOT / 'data' / 'verschluesselt.json').read_text(encoding='utf-8'))
    if paket.get('format') != 'familien-dashboard-v1':
        raise ValueError('Unbekanntes Verschlüsselungsformat.')
    schluessel = PBKDF2HMAC(
        algorithm=hashes.SHA256(), length=32,
        salt=base64.b64decode(paket['salt']), iterations=int(paket['iterationen'])
    ).derive(passwort.encode('utf-8'))
    nutzlast = json.loads(AESGCM(schluessel).decrypt(
        base64.b64decode(paket['iv']), base64.b64decode(paket['daten']), None
    ))
    wiederhergestellt = 0
    for name, inhalt in (nutzlast.get('dateien') or {}).items():
        if name in DATEIEN and inhalt is not None:
            (ROOT / 'data' / name).write_text(
                json.dumps(inhalt, ensure_ascii=False, indent=2) + '\n', encoding='utf-8'
            )
            wiederhergestellt += 1
    print(f'{wiederhergestellt} Datendateien aus der veröffentlichten Fassung wiederhergestellt.')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
