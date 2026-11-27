#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Installiert den weewx-Skin "lsv-flugplatz" (Flugplatz Vilsbiburg, EDMP).

  sudo python3 installieren.py                 # Standard: /etc/weewx/skins
  sudo python3 installieren.py --skins DIR     # anderes Skin-Verzeichnis

Was passiert:
  1. Der Ordner lsv-flugplatz (neben diesem Skript) wird nach SKINS/lsv-flugplatz kopiert.
     Eine vorhandene Version wird vorher nach lsv-flugplatz.bak-<Datum> gesichert.
  2. LSV-Logo und Adler werden von lsv-vilsbiburg.de geladen; daraus entstehen
     das Logo für die Kopfzeile und die App-Symbole (benötigt Pillow).
  3. Im NeoWX-Skin (Archiv/Statistik) führen "Aktuell" und das Logo danach
     zurück zur neuen Startseite.
  4. Das Archiv (NeoWX) bekommt das Design der Startseite: archiv/css und archiv/js
     werden in den NeoWX-Skin kopiert und in head.inc bzw. js.inc eingebunden.
  5. In weewx.conf wird der [[NeowxReport]] auf Design und Deutsch eingestellt
     (archiv_einstellen.py, mit Sicherung; abschalten mit --ohne-conf).
Läuft mit Python 3.5 und neuer.
"""

import argparse
import datetime
import io
import os
import shutil
import sys
import urllib.request

LOGO_URLS = [
    "https://lsv-vilsbiburg.de/wp-content/uploads/Logo_LSV-Vilsbiburg_2019_weiss.png",
    "https://lsv-vilsbiburg.de/wp-content/uploads/Logo_LSV-Vilsbiburg_2019_weiss-2048x581.png",
]
ADLER_URLS = [
    "https://lsv-vilsbiburg.de/wp-content/uploads/2021/01/cropped-Nur_Adler-1.png",
    "https://lsv-vilsbiburg.de/wp-content/uploads/2021/01/cropped-Nur_Adler-1-270x270.png",
]
BLAU = (0x48, 0x6d, 0x97)
ICONS = [16, 32, 48, 180, 192, 512]


def log(text):
    print("  " + text)


def kopiere_baum(quelle, ziel):
    for wurzel, _ordner, dateien in os.walk(quelle):
        zo = os.path.join(ziel, os.path.relpath(wurzel, quelle))
        if not os.path.isdir(zo):
            os.makedirs(zo)
        for d in dateien:
            shutil.copy2(os.path.join(wurzel, d), os.path.join(zo, d))


def laden(urls):
    for url in urls:
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 weewx-lsv"})
            with urllib.request.urlopen(req, timeout=20) as r:
                return r.read(), url
        except Exception as e:  # noqa
            log("nicht erreichbar: %s (%s)" % (url, e))
    return None, None


def bilder(ziel_img):
    if not os.path.isdir(ziel_img):
        os.makedirs(ziel_img)
    try:
        from PIL import Image
    except ImportError:
        log("WARNUNG: Pillow fehlt (sudo apt install python3-pil) - Logo/App-Symbole übersprungen.")
        log("Die Seite lädt das Logo dann direkt von lsv-vilsbiburg.de.")
        return

    daten, url = laden(LOGO_URLS)
    if daten:
        logo = Image.open(io.BytesIO(daten)).convert("RGBA")
        hoehe = 120
        breite = int(round(logo.size[0] * hoehe / float(logo.size[1])))
        logo.resize((breite, hoehe), Image.LANCZOS).save(os.path.join(ziel_img, "lsv-logo.png"), optimize=True)
        log("Logo gespeichert (%s)" % url)

    daten, url = laden(ADLER_URLS)
    if not daten:
        log("WARNUNG: Adler nicht geladen - keine App-Symbole erzeugt.")
        return
    adler = Image.open(io.BytesIO(daten)).convert("RGBA")
    alpha = adler.split()[-1]
    bbox = alpha.point(lambda a: 255 if a > 16 else 0).getbbox()
    if bbox:
        adler = adler.crop(bbox)
    log("Adler geladen (%s, %dx%d)" % (url, adler.size[0], adler.size[1]))

    # heller Adler -> blauer Hintergrund, sonst weiß
    klein = adler.copy()
    klein.thumbnail((64, 64))
    px = klein.tobytes()
    summe = n = 0
    for i in range(0, len(px), 4):
        if px[i + 3] > 128:
            summe += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]
            n += 1
    bg = BLAU if (n and summe / n > 150) else (255, 255, 255)

    def icon(g, anteil):
        f = Image.new("RGB", (g, g), bg)
        z = max(1, int(round(g * anteil)))
        fak = z / float(max(adler.size))
        a = adler.resize((max(1, int(round(adler.size[0] * fak))), max(1, int(round(adler.size[1] * fak)))), Image.LANCZOS)
        f.paste(a, ((g - a.size[0]) // 2, (g - a.size[1]) // 2), a)
        return f

    for g in ICONS:
        icon(g, 0.92 if g <= 48 else 0.70).save(os.path.join(ziel_img, "icon-%d.png" % g), optimize=True)
    icon(48, 0.92).save(os.path.join(ziel_img, "icon-16.ico"), sizes=[(16, 16), (32, 32), (48, 48)])
    log("App-Symbole erzeugt (%d Größen + favicon)" % len(ICONS))


NAVI_START = "/* LSV-NAVI START */"
NAVI_ENDE = "/* LSV-NAVI ENDE */"
NAVI_JS = NAVI_START + """
// Archiv-Seiten (NeoWX): "Aktuell" und Logo fuehren zur neuen Flugplatz-Startseite
(function () {
    var links = document.querySelectorAll('a[href="index.html"]');
    for (var i = 0; i < links.length; i++) links[i].setAttribute('href', '../');
})();
""" + NAVI_ENDE + "\n"


def neowx_verlinken(neowx):
    pfad = os.path.join(neowx, "js", "app.js")
    if not os.path.isfile(pfad):
        log("NeoWX-Skin nicht gefunden (%s) - Rücklink übersprungen." % pfad)
        return
    import re
    with open(pfad, encoding="utf-8") as f:
        js = f.read()
    shutil.copy2(pfad, pfad + ".bak-lsv")
    js = re.sub(re.escape(NAVI_START) + r".*?" + re.escape(NAVI_ENDE) + r"\n?", "", js, flags=re.S).rstrip() + "\n\n"
    with open(pfad, "w", encoding="utf-8") as f:
        f.write(js + NAVI_JS)
    log("NeoWX-Archiv: 'Aktuell' und Logo führen jetzt zur neuen Startseite.")


ARCHIV_START = "## LSV-ARCHIV START"
ARCHIV_ENDE = "## LSV-ARCHIV ENDE"


def einfuegen(pfad, zeile, nach=None):
    """Fügt zeile (zwischen den Markern) in eine NeoWX-Vorlage ein.

    nach: Text, hinter dessen Zeile eingefügt wird; None = ans Ende.
    Vorherige Einfügungen werden ersetzt, das Original einmalig gesichert.
    """
    import re
    with open(pfad, encoding="utf-8") as f:
        text = f.read()
    if not os.path.isfile(pfad + ".bak-lsv"):
        shutil.copy2(pfad, pfad + ".bak-lsv")
    text = re.sub(r"\n?" + re.escape(ARCHIV_START) + r".*?" + re.escape(ARCHIV_ENDE) + r"\n?", "\n", text, flags=re.S)
    block = "%s\n%s\n%s\n" % (ARCHIV_START, zeile, ARCHIV_ENDE)
    pos = text.find(nach) if nach else -1
    if pos >= 0:
        ende = text.find("\n", pos)
        ende = len(text) if ende < 0 else ende + 1
        text = text[:ende] + block + text[ende:]
    else:
        text = text.rstrip("\n") + "\n" + block
    with open(pfad, "w", encoding="utf-8") as f:
        f.write(text)


def neowx_gestalten(neowx, hier):
    """Archiv im Design der Startseite: eigenes CSS und Diagrammfarben."""
    quelle = os.path.join(hier, "archiv")
    head = os.path.join(neowx, "head.inc")
    jsinc = os.path.join(neowx, "js.inc")
    if not (os.path.isfile(head) and os.path.isfile(jsinc)):
        log("NeoWX-Vorlagen nicht gefunden (%s) - Archiv-Design übersprungen." % neowx)
        return
    if not os.path.isdir(quelle):
        log("Ordner archiv fehlt neben diesem Skript - Archiv-Design übersprungen.")
        return
    kopiere_baum(quelle, neowx)
    einfuegen(head, '<link rel="stylesheet" href="css/lsv-archiv.css">', nach="css/style.min.css")
    einfuegen(jsinc, '<script type="text/javascript" src="js/lsv-archiv.js"></script>')
    log("NeoWX-Archiv: Design 'Nachtblau' eingebunden (css/lsv-archiv.css, js/lsv-archiv.js).")


def main():
    ap = argparse.ArgumentParser(description="Installiert den Skin lsv-flugplatz")
    ap.add_argument("--skins", default="/etc/weewx/skins", help="weewx-Skin-Verzeichnis (Standard: /etc/weewx/skins)")
    ap.add_argument("--neowx", default=None, help="NeoWX-Skin für das Archiv (Standard: SKINS/neowx-material)")
    ap.add_argument("--conf", default="/etc/weewx/weewx.conf", help="weewx.conf (Standard: /etc/weewx/weewx.conf)")
    ap.add_argument("--ohne-conf", action="store_true", help="weewx.conf nicht anpassen")
    args = ap.parse_args()

    hier = os.path.dirname(os.path.abspath(__file__))
    quelle = os.path.join(hier, "lsv-flugplatz")
    if not os.path.isfile(os.path.join(quelle, "skin.conf")):
        sys.exit("FEHLER: Ordner lsv-flugplatz nicht neben diesem Skript gefunden.")
    if not os.path.isdir(args.skins):
        sys.exit("FEHLER: Skin-Verzeichnis %s gibt es nicht. Mit --skins angeben." % args.skins)

    ziel = os.path.join(args.skins, "lsv-flugplatz")
    print("Installiere nach %s" % ziel)
    if os.path.isdir(ziel):
        bak = ziel + ".bak-" + datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
        shutil.move(ziel, bak)
        log("Vorherige Version gesichert: %s" % bak)
    kopiere_baum(quelle, ziel)
    log("Skin-Dateien kopiert.")

    print("Logo und App-Symbole ...")
    bilder(os.path.join(ziel, "img"))

    print("Archiv (NeoWX) ...")
    neowx = args.neowx or os.path.join(args.skins, "neowx-material")
    neowx_verlinken(neowx)
    neowx_gestalten(neowx, hier)

    if not args.ohne_conf:
        print("weewx.conf (Archiv: Design und Deutsch) ...")
        if os.path.isfile(args.conf):
            sys.path.insert(0, hier)
            import archiv_einstellen
            archiv_einstellen.einstellen(args.conf, ausgabe=log)
        else:
            log("%s nicht gefunden - übersprungen." % args.conf)

    print("\nFertig. Nächste Schritte (siehe ANLEITUNG.md):")
    print("  1. sudo systemctl restart weewx")
    print("  2. sudo -u weewx weectl report run   (sofort erzeugen und per FTP hochladen)")
    print("  3. Seite im Browser mit Strg+F5 neu laden")


if __name__ == "__main__":
    main()
