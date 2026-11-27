# Neuer weewx-Skin „lsv-flugplatz“ für EDMP

Eine übersichtliche Startseite mit den Werten für den Flugbetrieb:

* **Wind & Landebahn:** Windrose mit der Bahn 03/21, Empfehlung der günstigeren Bahn, Gegen- und Seitenwind (auch für die Böen), Richtungsbereich der letzten Stunde und maximale Böen.
* **Temperatur:** Temperatur, Taupunkt, Spread (mit Nebelhinweis), Feuchte und Tageswerte.
* **Fliegerische Werte:** QNH mit 3-h-Tendenz, QFE, Dichtehöhe, Wolkenbasis (ft MSL, zusätzlich ft AGL), Sonne und bürgerliche Dämmerung.
* **Verläufe der letzten 24 h:** Wind & Böen, Temperatur/Taupunkt, QNH und Wolkenbasis in ft MSL mit eingezeichneter Platzhöhe.
* **Weiteres:** Die Seite aktualisiert sich jede Minute selbst und warnt rot, wenn die Daten veraltet sind. Sie ist im Design „Nachtblau“ gehalten und lässt sich als App auf das Handy legen.

Die bisherige NeoWX-Seite bleibt als **ausführliche Statistik unter `/archiv/`** erhalten (Gestern, Woche, Monat, Jahr, Archiv) und ist unten auf der Startseite verlinkt.
In den Archivseiten führen „Aktuell“ und das Logo zurück zur neuen Startseite. Das Archiv bekommt außerdem das Design der Startseite: Nachtblau, LSV-Logo, gleiche Karten und Diagrammfarben. Beides richtet der Installer ein.

## Installation auf dem Raspberry

1. Entpacke das ZIP auf dem Raspberry, z. B. nach `/etc/weewx/lsv-anpassung/`, und wechsle in den Ordner `lsv-flugplatz-skin`.
2. Installiere den Skin. Der Installer stellt dabei auch die Rücklinks und das Design im NeoWX-Archiv ein:
   ```bash
   sudo python3 installieren.py
   ```
3. Übernimm die angepasste `weewx.conf`, vorher wird gesichert:
   ```bash
   sudo cp /etc/weewx/weewx.conf /etc/weewx/weewx.conf.bak
   sudo cp weewx.conf /etc/weewx/weewx.conf
   ```
   **Wichtig:** Die mitgelieferte `weewx.conf` enthält keine FTP-Zugangsdaten. Trage danach unter `[[FTP]]` `user`, `password` und `server` aus der Sicherung `/etc/weewx/weewx.conf.bak` ein:
   ```bash
   sudo grep -A12 "\[\[FTP\]\]" /etc/weewx/weewx.conf.bak | grep -E "user|password|server"
   sudo nano /etc/weewx/weewx.conf
   ```
   Die Änderungen gegenüber deiner Datei:
   * **Alle 2 Minuten** ein neuer Datensatz (`archive_interval = 120`, `record_generation = software`). Nach jedem Datensatz erzeugt weewx die Seite neu und lädt sie per FTP hoch.
   * `[[SeasonsReport]]` abgeschaltet (wurde nie hochgeladen)
   * NeoWX-Statistik nur alle 10 Minuten neu (`report_timing`), das entlastet Raspberry und FTP
   * Neuer Report `[[LSVFlugplatz]]` → `/var/www/html/weewx/lsv`
   * `[[NeowxReport]]` → `/var/www/html/weewx/lsv/archiv`, Einheit Fuß als „ft MSL“, Design `color = lsv` und `mode = dark`, LSV-Logo, Fußzeile mit Vereinsname und Links
   * `[[FTP]]` lädt jetzt `/var/www/html/weewx/lsv` hoch, also neue Seite plus Archiv
4. Starte neu, erzeuge die Seite und lade sie hoch:
   ```bash
   sudo systemctl restart weewx
   sudo -u weewx weectl report run
   ```
5. Rufe die Seite auf und drücke einmal **Strg+F5**.

## Wenn sich die Seite nicht aktualisiert

Die Webseite holt sich selbst jede Minute die neuesten Daten. Ändert sich „Stand …“ oben rechts nicht, liefert der Raspberry keine neuen Daten oder lädt sie nicht hoch. Das zeigen diese Befehle:

```bash
# 1. Läuft weewx?
systemctl status weewx --no-pager | head -5

# 2. Wann wurde data.json zuletzt erzeugt? (sollte höchstens 2 min alt sein)
ls -l --time-style=+%H:%M /var/www/html/weewx/lsv/data.json; date +%H:%M

# 3. Fehler bei Reports oder FTP?
sudo journalctl -u weewx --since "15 min ago" --no-pager | grep -i -E "error|fail|ftp|cheetah|traceback|generated"
```

* **Zu 1, weewx läuft nicht:** `sudo systemctl restart weewx` ausführen und Punkt 3 ansehen.
* **Zu 2, Datei älter als ein paar Minuten:** weewx erzeugt keine Datensätze. Meist kommen dann keine Daten von der Station. Prüfe in der WS-View-App der Ecowitt-Station unter „Customized“, dass Server-IP und Port 8000 stimmen und das Intervall höchstens 60 s beträgt.
* **Zu 3, Fehler:** Schick mir die Zeilen.

## Prüfen, falls etwas fehlt

```bash
ls -la /var/www/html/weewx/lsv/                      # index.html, data.json, series.json, css, js, img
python3 -m json.tool /var/www/html/weewx/lsv/data.json   > /dev/null && echo data.json ok
python3 -m json.tool /var/www/html/weewx/lsv/series.json > /dev/null && echo series.json ok
sudo journalctl -u weewx --since "10 min ago" | grep -i -E "error|cheetah|lsv"
```

Falls `data.json` oder `series.json` fehlt oder fehlerhaft ist, schick mir die Ausgabe der letzten Zeile. Die Seite zeigt dann statt der Diagramme „Keine Daten“, der Rest funktioniert weiter.

## Anpassen

Alles Flugplatzspezifische steht oben in `/etc/weewx/skins/lsv-flugplatz/skin.conf` unter `[Extras]`: Platzhöhe, Koordinaten, Funkfrequenz, Bahnkurs (`runway_heading = 27`), Bahnbezeichnungen, Warnzeit für veraltete Daten und Links. Nach Änderungen weewx neu starten.

## Design wechseln

Das Aussehen steht in `/etc/weewx/skins/lsv-flugplatz/index.html` in der ersten Zeile: `<html lang="de" class="thema-nacht">`.
Möglich sind `thema-nacht` (dunkelblaue Karten), `thema-hell` (getönte, helle Karten) und `thema-glas` (durchscheinend). Ohne Angabe sind die Karten weiß.
Danach weewx neu starten.

## Design des Archivs

Das Archiv (NeoWX) nutzt zwei Dateien aus dem Ordner `archiv/` dieses Pakets. Der Installer kopiert sie nach `/etc/weewx/skins/neowx-material/` und bindet sie mit je einer Zeile in `head.inc` und `js.inc` ein. Die Zeilen stehen zwischen `## LSV-ARCHIV START` und `## LSV-ARCHIV ENDE`, die Originale liegen als `*.bak-lsv` daneben.

* `css/lsv-archiv.css`: Farben, Karten, Kopf- und Fußzeile, Tabellen
* `js/lsv-archiv.js`: Diagrammfarben (Temperatur rot, Taupunkt grün, Wind blau, Böen orange) und Vollbild

**Vollbild:** Jedes Diagramm hat oben rechts einen Knopf ⛶. Ein Klick zeigt das Diagramm bildschirmfüllend, zurück geht es mit dem Knopf, mit Esc oder am Handy mit der Zurück-Taste. Android dreht dabei ins Querformat, auf dem iPhone erscheint der Hinweis „Handy quer halten“.

Auf breiten Bildschirmen stehen die Werte oben in 4 Spalten, die Diagramme darunter in 2 bzw. 3 Spalten. Die Karte „Windrichtung“ ist doppelt hoch.

Die passenden Einstellungen in der `weewx.conf` setzt der Installer selbst (Skript `archiv_einstellen.py`, ändert nur den `[[NeowxReport]]`, die FTP-Daten bleiben unberührt, vorher wird gesichert):

* Design: `color = lsv`, `mode = dark`, LSV-Logo
* Deutsch: Himmelsrichtungen (NO, SO …), „–“ statt „N/A“, Datum als `27.11. 08:15` statt `Tue 24 06:22`, hPa statt mbar

Nur anzeigen, was geändert würde: `sudo python3 archiv_einstellen.py --nur-anzeigen`. Ganz auslassen: `sudo python3 installieren.py --ohne-conf`.
Nach einem Update von NeoWX den Installer einfach noch einmal ausführen. Er lässt sich beliebig oft starten.

Wichtig: NeoWX kopiert CSS und JS nur beim Start von weewx. Nach Änderungen also `sudo systemctl restart weewx` und im Browser **Strg+F5**.

Zurück zum alten Aussehen:
```bash
cd /etc/weewx/skins/neowx-material
sudo cp head.inc.bak-lsv head.inc && sudo cp js.inc.bak-lsv js.inc
```
und in der `weewx.conf` beim `[[NeowxReport]]` die Zeilen `color = lsv` und `mode = dark` entfernen.

## Hinweise

* Die alten Seiten im Hauptverzeichnis des Webservers (`week.html`, `month.html` …) werden nicht mehr aktualisiert. Du kannst sie per FTP-Programm löschen. Die aktuelle Statistik liegt jetzt unter `/archiv/`.
* Der Report `[[SeasonsReport]]` ist aktiv, wird aber nirgends hochgeladen. Wenn du ihn nicht brauchst, setz dort `enable = false`. Das entlastet den Raspberry.
* Dichtehöhe und Wolkenbasis sind Näherungen aus Bodenwerten. Die Seite weist im Fuß darauf hin.
