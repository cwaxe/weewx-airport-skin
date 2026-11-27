/* LSV Flugplatz – Diagrammfarben für das NeoWX-Archiv (/archiv/)
 *
 * Wird vom Installer nach skins/neowx-material/js/ kopiert und am Ende von
 * js.inc eingebunden, also nach der globalen ApexCharts-Einstellung von NeoWX
 * und vor dem Zeichnen der Diagramme.
 * Farben wie auf der Startseite (Design "Nachtblau").
 */
(function () {
  'use strict';
  var BLAU = '#8db6e6', ORANGE = '#f0954a', ROT = '#ff8a80', GRUEN = '#6fd3a8';

  // Farben je Diagramm (id des Diagramm-Elements in NeoWX)
  var FARBEN = {
    outTempchart:     [ROT, GRUEN, BLAU],      // Temperatur, Taupunkt
    windchillchart:   [BLAU, ROT, ORANGE],
    windSpeedchart:   [BLAU, ORANGE],          // Wind, Böen
    windvecchart:     [BLAU],
    cloudbasechart:   ['#5f8bbd'],
    barometerchart:   [BLAU],
    outHumiditychart: [GRUEN],
    rainchart:        ['#5fa8e6']
  };

  // Gemeinsame Einstellungen (ergänzt window.Apex aus js.inc)
  var A = window.Apex = window.Apex || {};
  A.theme = A.theme || {};
  A.theme.mode = 'dark';
  A.colors = [BLAU, ORANGE, GRUEN, ROT, '#d3b8f0'];
  A.chart = A.chart || {};
  A.chart.background = 'transparent';
  A.chart.foreColor = '#b6c7da';
  A.chart.fontFamily = '"Segoe UI", system-ui, -apple-system, Roboto, Arial, sans-serif';
  A.grid = {borderColor: 'rgba(255,255,255,0.12)', strokeDashArray: 3};
  A.tooltip = {theme: 'dark'};

  // Farben je Diagramm setzen, ohne die NeoWX-Vorlagen zu ändern
  // und jedes Diagramm merken (für die Vollbild-Ansicht)
  var diagramme = {};
  var Original = window.ApexCharts;
  if (Original) {
    var LsvCharts = function (el, opt) {
      if (el && opt && !opt.colors && FARBEN[el.id]) {
        opt.colors = FARBEN[el.id];
      }
      var diagramm = new Original(el, opt);
      if (el && el.id) diagramme[el.id] = diagramm;
      return diagramm;
    };
    LsvCharts.prototype = Original.prototype;
    if (Object.setPrototypeOf) Object.setPrototypeOf(LsvCharts, Original);  // ApexCharts.exec usw.
    window.ApexCharts = LsvCharts;
  }

  // Logo: Ohne Pillow erzeugt der Installer kein lsv-logo.png, dann das Logo der Vereinsseite
  var logo = document.querySelector('header .navbar-brand img');
  if (logo) {
    var ersatz = function () {
      logo.onerror = null;
      logo.src = 'https://lsv-vilsbiburg.de/wp-content/uploads/Logo_LSV-Vilsbiburg_2019_weiss.png';
    };
    if (logo.complete && !logo.naturalWidth) ersatz(); else logo.onerror = ersatz;
  }

  // ---------- Vollbild für jedes Diagramm --------------------------------
  // Knopf oben rechts in jeder Diagramm-Karte. Schließen mit Knopf, Esc
  // oder der Zurück-Taste (Handy).

  var SYMBOL_AN = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" ' +
    'd="M4 4h6v2H6v4H4V4zm10 0h6v6h-2V6h-4V4zM4 14h2v4h4v2H4v-6zm14 0h2v6h-6v-2h4v-4z"/></svg>';
  var SYMBOL_AUS = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" ' +
    'd="M8 4h2v6H4V8h4V4zm6 0h2v4h4v2h-6V4zM4 14h6v6H8v-4H4v-2zm10 0h6v2h-4v4h-2v-6z"/></svg>';

  var offen = null;  // {karte, knopf, id, hoehe}

  function hoeheSetzen(h) {
    var d = offen && diagramme[offen.id];
    if (d && d.updateOptions) d.updateOptions({chart: {height: h}}, false, false);
  }

  function vollbildHoehe() {
    if (!offen) return;
    var el = document.getElementById(offen.id);
    if (!el) return;
    var oben = el.getBoundingClientRect().top - offen.karte.getBoundingClientRect().top;
    hoeheSetzen(Math.max(260, Math.round(offen.karte.clientHeight - oben - 24)));
  }

  function schliessen(ausVerlauf) {
    if (!offen) return;
    var o = offen;
    o.karte.classList.remove('lsv-vollbild');
    document.body.classList.remove('lsv-vollbild-offen');
    o.knopf.innerHTML = SYMBOL_AN;
    o.knopf.title = 'Vollbild';
    hoeheSetzen(o.hoehe);
    offen = null;
    if (screen.orientation && screen.orientation.unlock) {
      try { screen.orientation.unlock(); } catch (e) { /* egal */ }
    }
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(function () {});
    }
    if (!ausVerlauf && history.state && history.state.lsvVollbild) history.back();
  }

  function oeffnen(karte, knopf, id) {
    if (offen) schliessen();
    var d = diagramme[id];
    var hoehe = (d && d.w && d.w.config && d.w.config.chart && d.w.config.chart.height) || 300;
    offen = {karte: karte, knopf: knopf, id: id, hoehe: hoehe};
    karte.classList.add('lsv-vollbild');
    document.body.classList.add('lsv-vollbild-offen');
    knopf.innerHTML = SYMBOL_AUS;
    knopf.title = 'Vollbild beenden (Esc)';
    // Zurück-Taste am Handy schließt das Vollbild statt die Seite zu verlassen
    try { history.pushState({lsvVollbild: true}, ''); } catch (e) { /* egal */ }
    // Echtes Vollbild, wo der Browser es erlaubt (nicht auf dem iPhone)
    if (karte.requestFullscreen) {
      karte.requestFullscreen().then(function () {
        // Android: im Vollbild ins Querformat drehen
        if (screen.orientation && screen.orientation.lock && window.innerHeight > window.innerWidth) {
          screen.orientation.lock('landscape').catch(function () {});
        }
      }).catch(function () {});
    }
    requestAnimationFrame(vollbildHoehe);
  }

  function knoepfeEinbauen() {
    var karten = document.querySelectorAll('main .card');
    for (var i = 0; i < karten.length; i++) {
      var karte = karten[i];
      var diagramm = karte.querySelector('div[id$="chart"]');
      if (!diagramm || karte.querySelector('.lsv-vollbild-knopf')) continue;
      var knopf = document.createElement('button');
      knopf.type = 'button';
      knopf.className = 'lsv-vollbild-knopf';
      knopf.title = 'Vollbild';
      knopf.setAttribute('aria-label', 'Diagramm als Vollbild anzeigen');
      knopf.innerHTML = SYMBOL_AN;
      knopf.addEventListener('click', (function (k, b, id) {
        return function () { if (offen && offen.karte === k) schliessen(); else oeffnen(k, b, id); };
      })(karte, knopf, diagramm.id));
      karte.appendChild(knopf);
    }
  }

  document.addEventListener('keydown', function (e) {
    if (offen && (e.key === 'Escape' || e.key === 'Esc')) schliessen();
  });
  document.addEventListener('fullscreenchange', function () {
    if (offen && !document.fullscreenElement) schliessen();
    else requestAnimationFrame(vollbildHoehe);
  });
  window.addEventListener('resize', function () { if (offen) requestAnimationFrame(vollbildHoehe); });
  window.addEventListener('popstate', function () { if (offen) schliessen(true); });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', knoepfeEinbauen);
  } else {
    knoepfeEinbauen();
  }
})();
