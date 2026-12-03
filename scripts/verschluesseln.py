#!/usr/bin/env python3
"""Dashboard-Daten für die öffentliche Veröffentlichung verschlüsseln.

Die Klartext-JSONs bleiben lokal und werden nicht eingecheckt. Diese Datei
packt sie zusammen mit der Personenliste in einen AES-GCM-verschlüsselten Block
und schreibt data/verschluesselt.json. Das Passwort kommt aus DASHBOARD_PASSWORT
(.env.local lokal, GitHub Secret in Actions) und steht nie im Repository.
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

import namen
from kalender import dotenv_werte

ROOT = Path(__file__).resolve().parents[1]
AUSGABE = ROOT / 'data' / 'verschluesselt.json'
DATEIEN = (
    'dashboard.json', 'timetables.json', 'kalender.json', 'schulkalender.json',
    'kalender1.json', 'arbeit.json', 'mnspro.json', 'vertretungen.json'
)
ITERATIONEN = 1_000_000
FORMAT = 'familien-dashboard-v1'


def passwort_lesen() -> str:
    umgebung = dotenv_werte(ROOT / '.env.local')
    for schluessel, wert in dotenv_werte(ROOT / '.env').items():
        umgebung.setdefault(schluessel, wert)
    return (os.environ.get('DASHBOARD_PASSWORT') or umgebung.get('DASHBOARD_PASSWORT', '')).strip()


def main() -> int:
    passwort = passwort_lesen()
    if not passwort:
        print('DASHBOARD_PASSWORT fehlt – Verschlüsselung abgebrochen.', file=sys.stderr)
        return 2

    dateien: dict[str, object] = {}
    for dateiname in DATEIEN:
        pfad = ROOT / 'data' / dateiname
        try:
            dateien[dateiname] = json.loads(pfad.read_text(encoding='utf-8'))
        except (OSError, ValueError):
            dateien[dateiname] = None

    nutzlast = {
        'personen': namen.personen(),
        'quellen': namen.quellen(),
        'zuhause': namen.zuhause(),
        'wege': namen.wege(),
        'dateien': dateien
    }
    klartext = json.dumps(nutzlast, ensure_ascii=False, separators=(',', ':')).encode('utf-8')

    salt = os.urandom(16)
    iv = os.urandom(12)
    schluessel = PBKDF2HMAC(
        algorithm=hashes.SHA256(), length=32, salt=salt, iterations=ITERATIONEN
    ).derive(passwort.encode('utf-8'))
    geheimtext = AESGCM(schluessel).encrypt(iv, klartext, None)

    paket = {
        'format': FORMAT,
        'iterationen': ITERATIONEN,
        'salt': base64.b64encode(salt).decode('ascii'),
        'iv': base64.b64encode(iv).decode('ascii'),
        'daten': base64.b64encode(geheimtext).decode('ascii'),
    }
    AUSGABE.write_text(
        json.dumps(paket, ensure_ascii=False, separators=(',', ':')) + '\n',
        encoding='utf-8'
    )
    print(f'{AUSGABE.relative_to(ROOT)} geschrieben ({len(geheimtext)} Bytes verschlüsselt).')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
