#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Stellt das NeoWX-Archiv in /etc/weewx/weewx.conf auf Design und Deutsch ein.

  sudo python3 archiv_einstellen.py                    # Standard: /etc/weewx/weewx.conf
  sudo python3 archiv_einstellen.py --conf DATEI       # andere weewx.conf
  sudo python3 archiv_einstellen.py --nur-anzeigen     # nichts ändern, nur zeigen

Ändert nur den Abschnitt [StdReport] -> [[NeowxReport]]. Alles andere, auch die
FTP-Zugangsdaten, bleibt wie es ist. Vorher wird weewx.conf gesichert.
Wird von installieren.py automatisch aufgerufen.
"""

import argparse
import datetime
import shutil
import sys

REPORT = "NeowxReport"

# Einstellungen für [[NeowxReport]]
EINSTELLUNGEN = {
    "Extras": {
        "color": "lsv",                      # Klassen aus archiv/css/lsv-archiv.css
        "Header": {
            "show_logo": "yes",
            "custom_logo_url": "../img/lsv-logo.png",
        },
        "Appearance": {
            "mode": "dark",
        },
        # Zeitangaben von NeoWX (z. B. Zeitpunkt von Höchst- und Tiefstwert)
        "Formatting": {
            "datetime_today": "%H:%M",
            "datetime": "%d.%m. %H:%M",
            "datetime_archive": "%d.%m. %H:%M",
        },
    },
    "Units": {
        "Groups": {
            "group_pressure": "hPa",
        },
        "Labels": {
            "hPa": " hPa",
        },
        # Himmelsrichtungen auf Deutsch, letzter Eintrag = keine Richtung (windstill)
        "Ordinates": {
            "directions": ["N", "NNO", "NO", "ONO", "O", "OSO", "SO", "SSO",
                           "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW", "–"],
        },
        # fehlender Wert statt "N/A"
        "StringFormats": {
            "NONE": "–",
        },
        # Datum und Uhrzeit deutsch, ohne englische Wochentage
        "TimeFormats": {
            "hour": "%H:%M",
            "day": "%H:%M",
            "week": "%d.%m. %H:%M",
            "month": "%d.%m. %H:%M",
            "year": "%d.%m.%Y %H:%M",
            "rainyear": "%d.%m.%Y %H:%M",
            "current": "%d.%m.%Y %H:%M",
            "ephem_day": "%H:%M",
            "ephem_year": "%d.%m.%Y %H:%M",
        },
    },
}


def configobj_laden():
    try:
        import configobj
        return configobj
    except ImportError:
        pass
    # weewx 5 per pip: configobj liegt in der weewx-Umgebung
    import glob
    import os
    for pfad in glob.glob("/home/*/weewx-venv/lib/python3*/site-packages") + \
            glob.glob("/opt/weewx*/lib/python3*/site-packages"):
        if os.path.isdir(os.path.join(pfad, "configobj")) or os.path.isfile(os.path.join(pfad, "configobj.py")):
            sys.path.insert(0, pfad)
            import configobj
            return configobj
    return None


def zusammenfuehren(ziel, quelle, pfad, aenderungen):
    for schluessel, wert in quelle.items():
        p = pfad + [schluessel]
        if isinstance(wert, dict):
            if schluessel not in ziel or not isinstance(ziel[schluessel], dict):
                ziel[schluessel] = {}
            zusammenfuehren(ziel[schluessel], wert, p, aenderungen)
        else:
            alt = ziel.get(schluessel)
            if alt != wert:
                aenderungen.append((" > ".join(p), alt, wert))
                ziel[schluessel] = wert


def einstellen(conf, nur_anzeigen=False, ausgabe=print):
    co = configobj_laden()
    if co is None:
        ausgabe("  configobj nicht gefunden - weewx.conf bitte von Hand anpassen (siehe ANLEITUNG.md).")
        return False
    c = co.ConfigObj(conf, encoding="utf-8", file_error=True, interpolation=False)
    if REPORT not in c.get("StdReport", {}):
        ausgabe("  In %s gibt es keinen [[%s]] - nichts geändert." % (conf, REPORT))
        return False
    aenderungen = []
    zusammenfuehren(c["StdReport"][REPORT], EINSTELLUNGEN, [REPORT], aenderungen)
    if not aenderungen:
        ausgabe("  weewx.conf: Archiv-Einstellungen sind schon aktuell.")
        return True
    for wo, alt, neu in aenderungen:
        ausgabe("  %s: %s -> %s" % (wo, "(neu)" if alt is None else alt, neu))
    if nur_anzeigen:
        ausgabe("  (nur angezeigt, nichts geändert)")
        return True
    bak = conf + ".vor-archiv-" + datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    shutil.copy2(conf, bak)
    c.write()
    ausgabe("  weewx.conf angepasst (%d Einstellungen), Sicherung: %s" % (len(aenderungen), bak))
    return True


def main():
    ap = argparse.ArgumentParser(description="NeoWX-Archiv in weewx.conf auf Design und Deutsch einstellen")
    ap.add_argument("--conf", default="/etc/weewx/weewx.conf")
    ap.add_argument("--nur-anzeigen", action="store_true")
    args = ap.parse_args()
    print("weewx.conf: %s" % args.conf)
    if not einstellen(args.conf, args.nur_anzeigen):
        sys.exit(1)
    if not args.nur_anzeigen:
        print("\nJetzt weewx neu starten:  sudo systemctl restart weewx")


if __name__ == "__main__":
    main()
