/* LSV Flugplatz – Wetterseite EDMP
 * Liest data.json (aktuelle Werte) und series.json (24 h) und rechnet daraus
 * Windkomponenten, Dichtehöhe, Wolkenbasis und Sonnenzeiten. Aktualisiert sich selbst jede Minute.
 */
(function () {
  'use strict';

  var BLAU = '#486d97';
  var WURZEL = document.documentElement;
  // dunkle Diagramme bei Dunkelmodus des Geräts oder bei dunklem Seitenthema
  var DUNKEL = (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ||
    WURZEL.classList.contains('thema-nacht') || WURZEL.classList.contains('thema-glas');
  // Farbe der Windrose (per CSS-Variable --rose änderbar)
  var LINIE = DUNKEL ? '#8db6e6' : BLAU;   // Diagrammfarbe, auf dunklem Grund heller
  var ROSE = (getComputedStyle(WURZEL).getPropertyValue('--rose') || '').trim() || BLAU;
  var NS = 'http://www.w3.org/2000/svg';
  var charts = {};
  var stand = null;      // Zeitpunkt der Daten (ms)
  var staleMin = 15;
  var letzteSerienZeit = null;
  var serien = null;

  // ------------------------------------------------------------ Hilfen
  function $(id) { return document.getElementById(id); }
  function ok(v) { return v !== null && v !== undefined && !isNaN(v); }
  function zahl(v, d) {
    if (!ok(v)) return '–';
    return Number(v).toLocaleString('de-DE', {minimumFractionDigits: d || 0, maximumFractionDigits: d || 0, useGrouping: false});
  }
  function runden(v, schritt) { return Math.round(v / schritt) * schritt; }
  function grad(v) { return ok(v) ? ('00' + Math.round(((v % 360) + 360) % 360 || 360)).slice(-3) + '°' : '–'; }
  function uhr(d) { return d ? d.toLocaleTimeString('de-DE', {hour: '2-digit', minute: '2-digit'}) : '–'; }
  var RICHTUNGEN = ['N', 'NNO', 'NO', 'ONO', 'O', 'OSO', 'SO', 'SSO', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  function himmel(d) { return RICHTUNGEN[Math.round(((d % 360) + 360) % 360 / 22.5) % 16]; }
  function el(name, attrs, parent) {
    var e = document.createElementNS(NS, name);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function svgText(parent, x, y, inhalt, attrs) {
    var a = {x: x, y: y, 'text-anchor': 'middle', 'dominant-baseline': 'central', fill: '#fff'};
    for (var k in (attrs || {})) a[k] = attrs[k];
    var t = el('text', a, parent);
    t.textContent = inhalt;
    return t;
  }
  function holen(url) {
    return fetch(url + '?t=' + Date.now(), {cache: 'no-store'}).then(function (r) {
      if (!r.ok) throw new Error(url + ': HTTP ' + r.status);
      return r.json();
    });
  }
  // weewx-Serie -> [[ms, wert], ...]; verträgt Zeilen- und Spaltenformat
  function reihe(x) {
    var out = [];
    if (Array.isArray(x)) {
      x.forEach(function (r) {
        if (Array.isArray(r) && r.length >= 2) out.push([r[0], r[r.length - 1]]);
      });
    } else if (x && x.start && x.data) {
      x.start.forEach(function (t, i) { out.push([t, x.data[i]]); });
    }
    return out.map(function (p) { return [p[0] < 1e12 ? p[0] * 1000 : p[0], ok(p[1]) ? Number(p[1]) : null]; });
  }
  function letzte(r, minuten, bisMs) {
    var ab = bisMs - minuten * 60000;
    return r.filter(function (p) { return p[0] > ab && ok(p[1]); });
  }

  // ------------------------------------------------------------ Fliegerische Rechnungen
  // Windkomponenten bezogen auf einen Bahnkurs; seite > 0 = Wind von rechts
  function komponenten(richtung, v, kurs) {
    var d = (richtung - kurs) * Math.PI / 180;
    return {gegen: v * Math.cos(d), seite: v * Math.sin(d)};
  }
  // Druckhöhe in ft aus Stationsdruck (QFE) – ISA-Standardatmosphäre
  function druckhoehe(qfe, qnh, elev) {
    if (ok(qfe)) return 145366.45 * (1 - Math.pow(qfe / 1013.25, 0.190284));
    if (ok(qnh)) return elev + (1013.25 - qnh) * 27;
    return null;
  }
  // Dichtehöhe in ft (Näherung: 118,8 ft je °C Abweichung von ISA)
  function dichtehoehe(pa, t) {
    if (!ok(pa) || !ok(t)) return null;
    var isa = 15 - 0.0019812 * pa;
    return pa + 118.8 * (t - isa);
  }
  // Richtungsbereich einer Liste von Windrichtungen (kleinster Bogen)
  function richtungsBereich(werte) {
    if (werte.length < 2) return null;
    var a = werte.map(function (w) { return ((w % 360) + 360) % 360; }).sort(function (x, y) { return x - y; });
    var luecke = 0, idx = 0;
    for (var i = 0; i < a.length; i++) {
      var n = (i + 1) % a.length;
      var g = (a[n] - a[i] + 360) % 360;
      if (n === 0) g = a[0] + 360 - a[i];
      if (g > luecke) { luecke = g; idx = i; }
    }
    var von = a[(idx + 1) % a.length], bis = a[idx];
    return {von: von, bis: bis, spanne: 360 - luecke};
  }

  // ------------------------------------------------------------ Sonne (NOAA-Näherung)
  function sonnenzeit(datum, lat, lon, zenit, aufgang) {
    var rad = Math.PI / 180;
    var y = datum.getFullYear(), m = datum.getMonth(), d = datum.getDate();
    var N = Math.round((Date.UTC(y, m, d) - Date.UTC(y, 0, 0)) / 864e5);
    var lngH = lon / 15;
    var t = N + ((aufgang ? 6 : 18) - lngH) / 24;
    var M = 0.9856 * t - 3.289;
    var L = M + 1.916 * Math.sin(M * rad) + 0.020 * Math.sin(2 * M * rad) + 282.634;
    L = ((L % 360) + 360) % 360;
    var RA = Math.atan(0.91764 * Math.tan(L * rad)) / rad;
    RA = ((RA % 360) + 360) % 360;
    RA = (RA + Math.floor(L / 90) * 90 - Math.floor(RA / 90) * 90) / 15;
    var sinDec = 0.39782 * Math.sin(L * rad);
    var cosDec = Math.cos(Math.asin(sinDec));
    var cosH = (Math.cos(zenit * rad) - sinDec * Math.sin(lat * rad)) / (cosDec * Math.cos(lat * rad));
    if (cosH > 1 || cosH < -1) return null;
    var H = (aufgang ? 360 - Math.acos(cosH) / rad : Math.acos(cosH) / rad) / 15;
    var T = H + RA - 0.06571 * t - 6.622;
    var UT = ((T - lngH) % 24 + 24) % 24;
    return new Date(Date.UTC(y, m, d) + UT * 3600000);
  }

  // ------------------------------------------------------------ Windrose mit Landebahn
  function windrose(cfg, richtung, v, boe) {
    var svg = el('svg', {viewBox: '-150 -150 300 300', role: 'img',
      'aria-label': 'Windrose mit Landebahn ' + cfg.runway_1 + '/' + cfg.runway_2});
    el('circle', {cx: 0, cy: 0, r: 148, fill: ROSE}, svg);
    for (var a = 0; a < 360; a += 5) {
      var lang = a % 30 === 0 ? 14 : (a % 10 === 0 ? 9 : 5);
      el('line', {x1: 0, y1: -142, x2: 0, y2: -142 + lang, stroke: '#fff',
        'stroke-width': a % 30 === 0 ? 1.6 : 1, opacity: a % 30 === 0 ? 0.9 : 0.5,
        transform: 'rotate(' + a + ')'}, svg);
    }
    var marken = {0: 'N', 30: '3', 60: '6', 90: 'O', 120: '12', 150: '15', 180: 'S',
      210: '21', 240: '24', 270: 'W', 300: '30', 330: '33'};
    Object.keys(marken).forEach(function (g) {
      var gr = el('g', {transform: 'rotate(' + g + ')'}, svg);
      var gross = /[NOSW]/.test(marken[g]);
      svgText(gr, 0, -112, marken[g], {'font-size': gross ? 22 : 17, opacity: gross ? 0.95 : 0.75});
    });
    // Bahn
    var kurs = Number(cfg.runway_heading);
    var bahn = el('g', {transform: 'rotate(' + kurs + ')'}, svg);
    el('rect', {x: -11, y: -96, width: 22, height: 192, fill: '#111', stroke: '#fff', 'stroke-width': 1.2}, bahn);
    for (var s = -7.5; s <= 7.5; s += 3) {
      el('rect', {x: s - 0.9, y: 84, width: 1.8, height: 9, fill: '#fff'}, bahn);
      el('rect', {x: s - 0.9, y: -93, width: 1.8, height: 9, fill: '#fff'}, bahn);
    }
    el('line', {x1: 0, y1: -58, x2: 0, y2: 58, stroke: '#fff', 'stroke-width': 1.6, 'stroke-dasharray': '8 6'}, bahn);
    svgText(bahn, 0, 71, String(Number(cfg.runway_1)), {'font-size': 12, 'font-weight': 'bold'});
    svgText(el('g', {transform: 'rotate(180)'}, bahn), 0, 71, String(Number(cfg.runway_2)),
      {'font-size': 12, 'font-weight': 'bold'});
    // Wind
    if (ok(richtung) && ok(v) && v >= 1) {
      var w = el('g', {transform: 'rotate(' + richtung + ')'}, svg);
      el('line', {x1: 0, y1: -138, x2: 0, y2: 132, stroke: '#fff', 'stroke-width': 1.2, opacity: 0.85}, w);
      el('circle', {cx: 0, cy: 132, r: 4.5, fill: 'none', stroke: '#fff', 'stroke-width': 1.2}, w);
      el('path', {d: 'M0,-92 L-13,-114 L-5,-114 L-5,-140 L5,-140 L5,-114 L13,-114 Z', fill: '#fff',
        stroke: ROSE, 'stroke-width': 1}, w);
    } else {
      svgText(svg, 0, 0, 'Windstill', {'font-size': 18, fill: '#fff', 'paint-order': 'stroke',
        stroke: ROSE, 'stroke-width': 6});
    }
    return svg;
  }


  // ------------------------------------------------------------ Kacheln
  function kachel(name, wert, einheit, zusatz, stufe) {
    return '<div class="kachel' + (stufe ? ' ' + stufe : '') + '"><div class="k-name">' + name + '</div>' +
      '<div class="k-wert">' + wert + (einheit ? '<small>' + einheit + '</small>' : '') + '</div>' +
      '<div class="k-zusatz">' + (zusatz || '&nbsp;') + '</div></div>';
  }

  // ------------------------------------------------------------ Darstellung
  function zeichneAktuell(d) {
    var cfg = d.config || {};
    var c = d.current || {}, day = d.day || {};
    var elev = Number(cfg.elevation_ft) || 0;
    staleMin = Number(cfg.stale_minutes) || 15;
    stand = d.time * 1000;

    $('icao').textContent = cfg.icao || 'EDMP';
    $('platzname').textContent = cfg.name || '';
    $('funk').textContent = [cfg.radio, 'RWY ' + cfg.runway_1 + '/' + cfg.runway_2 + (cfg.runway_info ? ' · ' + cfg.runway_info : ''),
      zahl(elev) + ' ft MSL'].filter(Boolean).join(' · ');

    // ---- Wind
    var ser = serien || {};
    var dirR = reihe(ser.windDir), spdR = reihe(ser.windSpeed), gustR = reihe(ser.windGust);
    var still = !ok(c.windSpeed) || c.windSpeed < 1;
    var rose = $('rose');
    rose.innerHTML = '';
    rose.appendChild(windrose(cfg, c.windDir, c.windSpeed, c.windGust));

    if (still) {
      $('wind-gross').innerHTML = 'Windstill';
    } else {
      $('wind-gross').innerHTML = grad(c.windDir) + ' <small>' + himmel(c.windDir) + '</small> ' + zahl(c.windSpeed) + '<small>kt</small>';
    }
    $('wind-boe').textContent = ok(c.windGust) && c.windGust >= 1 ? 'Böen ' + zahl(c.windGust) + ' kt' : 'keine Böen';

    var kurs = Number(cfg.runway_heading);
    var bb = $('bahn-box');
    if (!still && ok(c.windDir)) {
      var idx = komponenten(c.windDir, c.windSpeed, kurs).gegen >= 0 ? 0 : 1;
      var bkurs = kurs + idx * 180;
      var k = komponenten(c.windDir, c.windSpeed, bkurs);
      var kb = ok(c.windGust) && c.windGust > c.windSpeed ? komponenten(c.windDir, c.windGust, bkurs) : null;
      var name = idx === 0 ? cfg.runway_1 : cfg.runway_2;
      var gegenTitel = k.gegen >= -0.5 ? 'Gegenwind' : 'Rückenwind';
      bb.innerHTML =
        '<div class="rwy" title="Empfohlene Pistenrichtung" aria-label="Empfohlene Pistenrichtung ' + name + '">' + name + '</div>' +
        '<div class="k-titel">' + gegenTitel + '</div>' +
        '<div class="k-titel">Seitenwind ' + (k.seite >= 0 ? 'von rechts' : 'von links') + '</div>' +
        '<div class="k-wert">' + zahl(Math.abs(k.gegen)) + ' kt' + (kb ? ' <small>Böen ' + zahl(Math.abs(kb.gegen)) + '</small>' : '') + '</div>' +
        '<div class="k-wert">' + zahl(Math.abs(k.seite)) + ' kt' + (kb ? ' <small>Böen ' + zahl(Math.abs(kb.seite)) + '</small>' : '') + '</div>';
      bb.hidden = false;
    } else {
      bb.innerHTML = '<div class="rwy still" title="Windstill – beide Richtungen möglich">' + cfg.runway_1 + '/' + cfg.runway_2 + '</div><div class="k-titel">Wind</div><div></div><div class="k-wert">still</div><div></div>';
    }

    var zeilen = [];
    var bis = stand;
    var dir1h = letzte(dirR, 60, bis + 1);
    var spd1h = letzte(spdR, 60, bis + 1);
    var gust1h = letzte(gustR, 60, bis + 1);
    if (spd1h.length) {
      var mittel = spd1h.reduce(function (a, p) { return a + p[1]; }, 0) / spd1h.length;
      zeilen.push(['Mittel letzte Stunde', zahl(mittel) + ' kt']);
    }
    if (dir1h.length >= 3 && spd1h.length) {
      var aktiv = dir1h.filter(function (p) {
        var s = spd1h.filter(function (q) { return q[0] === p[0]; })[0];
        return s && s[1] >= 1;
      }).map(function (p) { return p[1]; });
      var b = richtungsBereich(aktiv);
      if (b) zeilen.push(['Richtung letzte Stunde', b.spanne < 10 ? grad(b.von) : grad(b.von) + ' – ' + grad(b.bis)]);
    }
    if (gust1h.length) {
      zeilen.push(['Max. Böe letzte Stunde', zahl(Math.max.apply(null, gust1h.map(function (p) { return p[1]; }))) + ' kt']);
    }
    if (ok(day.windGust_max)) zeilen.push(['Max. Böe heute', zahl(day.windGust_max) + ' kt' + (day.windGust_max_time ? ' (' + day.windGust_max_time + ')' : '')]);
    $('wind-liste').innerHTML = zeilen.map(function (z) { return '<dt>' + z[0] + '</dt><dd>' + z[1] + '</dd>'; }).join('');

    // ---- Temperatur
    var spread = ok(c.outTemp) && ok(c.dewpoint) ? c.outTemp - c.dewpoint : null;
    $('temp-gross').innerHTML = zahl(c.outTemp, 1) + '<small>°C</small>';
    $('temp-minmax').innerHTML = 'Heute ' + '↓ ' + zahl(day.outTemp_min, 1) + ' °C' + (day.outTemp_min_time ? ' (' + day.outTemp_min_time + ')' : '') +
      ' &nbsp; ↑ ' + zahl(day.outTemp_max, 1) + ' °C' + (day.outTemp_max_time ? ' (' + day.outTemp_max_time + ')' : '');
    var tz = [
      ['Taupunkt', zahl(c.dewpoint, 1) + ' °C'],
      ['Spread', zahl(spread, 1) + ' °C'],
      ['Rel. Feuchte', zahl(c.outHumidity) + ' %']
    ];
    $('temp-liste').innerHTML = tz.map(function (z) { return '<dt>' + z[0] + '</dt><dd>' + z[1] + '</dd>'; }).join('');
    var th = $('temp-hinweis');
    if (ok(spread) && spread <= 2) {
      th.textContent = 'Geringer Spread (' + zahl(spread, 1) + ' °C): Nebel, Dunst oder tiefe Bewölkung möglich.';
      th.hidden = false;
    } else {
      th.hidden = true;
    }

    // ---- Kacheln
    var qnh = ok(c.altimeter) ? c.altimeter : c.barometer;
    var qnhR = reihe(ser.altimeter).filter(function (p) { return ok(p[1]); });
    if (!qnhR.length) qnhR = reihe(ser.barometer).filter(function (p) { return ok(p[1]); });
    var tendenz = null;
    if (qnhR.length && ok(qnh)) {
      var vor3h = qnhR.filter(function (p) { return p[0] <= stand - 3 * 3600000 + 5 * 60000; });
      if (vor3h.length && stand - vor3h[vor3h.length - 1][0] < 4 * 3600000) tendenz = qnh - vor3h[vor3h.length - 1][1];
    }
    var pfeil = !ok(tendenz) ? '' : (tendenz > 0.5 ? '↗' : (tendenz < -0.5 ? '↘' : '→'));
    var pa = druckhoehe(c.pressure, qnh, elev);
    var da = dichtehoehe(pa, c.outTemp);
    // weewx liefert die Basis bereits in ft MSL; Rückfall: 1000 ft je 2,44 °C Spread (4,4 °F)
    var basisMsl = ok(c.cloudbase) ? c.cloudbase : (ok(spread) ? elev + spread * 409 : null);
    var basisAgl = ok(basisMsl) ? Math.max(0, basisMsl - elev) : null;

    var heute = new Date(stand);
    var lat = Number(cfg.latitude), lon = Number(cfg.longitude);
    var sa = sonnenzeit(heute, lat, lon, 90.833, true), su = sonnenzeit(heute, lat, lon, 90.833, false);
    var da1 = sonnenzeit(heute, lat, lon, 96, true), da2 = sonnenzeit(heute, lat, lon, 96, false);

    var daStufe = ok(da) ? (da - elev > 3000 ? 'warn' : (da - elev > 1500 ? 'achtung' : '')) : '';
    var html = '';
    html += kachel('QNH', ok(qnh) ? zahl(Math.floor(qnh)) : '–', 'hPa',
      ok(qnh) ? zahl(qnh, 1) + ' hPa' + (ok(tendenz) ? ' · 3 h ' + pfeil + ' ' + (tendenz > 0 ? '+' : '') + zahl(tendenz, 1) : '') : '');
    html += kachel('QFE (Platzhöhe)', ok(c.pressure) ? zahl(Math.floor(c.pressure)) : '–', 'hPa',
      ok(c.pressure) ? zahl(c.pressure, 1) + ' hPa' : 'kein Stationsdruck');
    html += kachel('Dichtehöhe', ok(da) ? zahl(runden(da, 50)) : '–', 'ft',
      ok(da) ? (da - elev >= 0 ? '+' : '−') + zahl(Math.abs(runden(da - elev, 50))) + ' ft ggü. Platzhöhe' : '', daStufe);
    html += kachel('Wolkenbasis (Schätzung)', ok(basisMsl) ? zahl(runden(basisMsl, 100)) : '–', 'ft MSL',
      ok(basisAgl) ? zahl(runden(basisAgl, 100)) + ' ft AGL' + (ok(spread) && spread < 1 ? ' · Nebelgefahr' : '') : '',
      ok(basisAgl) && basisAgl < 1500 ? (basisAgl < 1000 ? 'warn' : 'achtung') : '');
    html += kachel('Sonne', uhr(sa) + ' – ' + uhr(su), '', 'Auf- und Untergang');
    html += kachel('Bürgerliche Dämmerung', uhr(da1) + ' – ' + uhr(da2), '', 'Beginn morgens – Ende abends');
    $('kacheln').innerHTML = html;

    // ---- Fuß
    var links = [];
    if (cfg.archive_url) links.push('<a href="' + cfg.archive_url + '">Ausführliche Statistik &amp; Archiv</a>');
    if (cfg.club_url) links.push('<a href="' + cfg.club_url + '">lsv-vilsbiburg.de</a>');
    $('fuss-links').innerHTML = links.join('');

    zeigeStand();
  }

  function zeigeStand() {
    if (!stand) return;
    var min = Math.round((Date.now() - stand) / 60000);
    var alter = min < 1 ? 'gerade eben' : (min < 120 ? 'vor ' + min + ' min' : 'vor ' + Math.round(min / 60) + ' h');
    $('stand').innerHTML = 'Stand ' + uhr(new Date(stand)) + ' Uhr<span class="alter">' + alter + '</span>';
    var w = $('warnung');
    if (min > staleMin) {
      w.textContent = 'Achtung: Die Daten sind veraltet (Stand ' + new Date(stand).toLocaleString('de-DE',
        {day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'}) + ' Uhr). Die Wetterstation liefert derzeit keine aktuellen Werte.';
      w.hidden = false;
    } else if (w.dataset.fehler !== '1') {
      w.hidden = true;
    }
  }

  // ------------------------------------------------------------ Diagramme
  function basisOptionen(hoehe) {
    return {
      chart: {height: hoehe || 260, type: 'line', toolbar: {show: false}, zoom: {enabled: false},
        animations: {enabled: false}, background: 'transparent', fontFamily: 'inherit'},
      theme: {mode: DUNKEL ? 'dark' : 'light'},
      stroke: {width: 2, curve: 'smooth'},
      dataLabels: {enabled: false},
      markers: {size: 0},
      grid: {borderColor: DUNKEL ? 'rgba(255,255,255,0.12)' : '#e3e8ee', strokeDashArray: 3},
      legend: {position: 'top', horizontalAlign: 'left'},
      xaxis: {type: 'datetime', labels: {datetimeUTC: false, format: 'HH:mm'}, tooltip: {enabled: false}},
      tooltip: {x: {format: 'dd.MM. HH:mm'}, shared: true}
    };
  }
  function diagramm(id, opt) {
    var box = $(id);
    if (charts[id]) { charts[id].destroy(); delete charts[id]; }
    box.innerHTML = '';
    var hatDaten = opt.series.some(function (s) { return s.data.some(function (p) { return ok(p[1]); }); });
    if (!hatDaten) { box.innerHTML = '<div class="leer">Keine Daten</div>'; return; }
    if (typeof ApexCharts === 'undefined') { box.innerHTML = '<div class="leer">Diagramm-Bibliothek fehlt</div>'; return; }
    charts[id] = new ApexCharts(box, opt);
    charts[id].render();
  }
  function zeichneDiagramme(cfg) {
    var ser = serien || {};
    var elev = Number(cfg.elevation_ft) || 0;

    var o = basisOptionen(300);
    o.chart.type = 'area';
    o.series = [
      {name: 'Wind (Mittel)', data: reihe(ser.windSpeed)},
      {name: 'Böen', data: reihe(ser.windGust)}
    ];
    o.colors = [LINIE, '#f0954a'];
    o.stroke = {width: [2.5, 1.5], curve: 'smooth'};
    o.fill = {type: ['gradient', 'solid'], opacity: [1, 0], gradient: {shadeIntensity: 0, opacityFrom: 0.35, opacityTo: 0.03}};
    o.yaxis = {min: 0, forceNiceScale: true, title: {text: 'kt'}, labels: {formatter: function (v) { return zahl(v); }}};
    o.tooltip = {shared: true, x: {format: 'dd.MM. HH:mm'}, y: {formatter: function (v) { return zahl(v) + ' kt'; }}};
    diagramm('chart-wind', o);

    o = basisOptionen();
    o.series = [{name: 'Temperatur', data: reihe(ser.outTemp)}, {name: 'Taupunkt', data: reihe(ser.dewpoint)}];
    o.colors = [DUNKEL ? '#ff8a80' : '#d9534f', DUNKEL ? '#6fd3a8' : '#3aa17e'];
    o.yaxis = {forceNiceScale: true, labels: {formatter: function (v) { return zahl(v, 0) + ' °C'; }}};
    o.tooltip.y = {formatter: function (v) { return zahl(v, 1) + ' °C'; }};
    diagramm('chart-temp', o);

    o = basisOptionen();
    var q = reihe(ser.altimeter);
    if (!q.some(function (p) { return ok(p[1]); })) q = reihe(ser.barometer);
    o.series = [{name: 'QNH', data: q}];
    o.colors = [LINIE];
    o.yaxis = {forceNiceScale: true, decimalsInFloat: 0, labels: {formatter: function (v) { return zahl(v, 0) + ' hPa'; }}};
    o.tooltip.y = {formatter: function (v) { return zahl(v, 1) + ' hPa'; }};
    diagramm('chart-qnh', o);

    o = basisOptionen(240);
    o.chart.type = 'area';
    var cb = reihe(ser.cloudbase);
    o.series = [{name: 'Wolkenbasis', data: cb}];
    o.colors = [DUNKEL ? '#8db6e6' : '#5f8bbd'];
    o.stroke = {width: 2, curve: 'straight'};
    o.fill = {type: 'gradient', gradient: {opacityFrom: 0.4, opacityTo: 0.05}};
    var cbMax = Math.max.apply(null, cb.map(function (p) { return ok(p[1]) ? p[1] : 0; }).concat([elev + 1000]));
    var yMin = Math.floor(elev / 500) * 500, yMax = Math.ceil((cbMax + 300) / 500) * 500;
    var schritt = (yMax - yMin) / 500 <= 8 ? 500 : 1000;
    yMax = yMin + Math.ceil((yMax - yMin) / schritt) * schritt;
    o.yaxis = {min: yMin, max: yMax, tickAmount: (yMax - yMin) / schritt,
      labels: {formatter: function (v) { return zahl(runden(v, 100)) + ' ft'; }}};
    o.annotations = {yaxis: [{y: elev, borderColor: DUNKEL ? '#c3ccd6' : '#66717d', strokeDashArray: 4,
      label: {text: 'Platzhöhe ' + zahl(elev) + ' ft', position: 'left', textAnchor: 'start', offsetX: 6,
        style: {background: 'transparent', color: DUNKEL ? '#c3ccd6' : '#66717d', fontSize: '11px'}, borderWidth: 0}}]};
    o.tooltip.y = {formatter: function (v) { return zahl(runden(v, 10)) + ' ft MSL · ' + zahl(runden(Math.max(0, v - elev), 10)) + ' ft AGL'; }};
    diagramm('chart-basis', o);

  }

  // ------------------------------------------------------------ Laden
  var letzteDaten = null;
  function fehler(text) {
    var w = $('warnung');
    w.textContent = text;
    w.dataset.fehler = '1';
    w.hidden = false;
  }
  function laden() {
    return holen('data.json').then(function (d) {
      $('warnung').dataset.fehler = '0';
      var neu = !letzteDaten || letzteDaten.time !== d.time;
      letzteDaten = d;
      if (!neu && serien) { zeigeStand(); return; }
      return holen('series.json').then(function (s) { serien = s; }, function () { serien = serien || {}; })
        .then(function () {
          zeichneAktuell(d);
          zeichneDiagramme(d.config || {});
        });
    }).catch(function (e) {
      if (window.console) console.error(e);
      fehler('Die Wetterdaten konnten nicht geladen werden. Bitte später erneut versuchen.');
    });
  }

  laden();
  setInterval(laden, 60000);
  setInterval(zeigeStand, 30000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) laden(); });
})();
