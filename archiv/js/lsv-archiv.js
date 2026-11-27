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
  var Original = window.ApexCharts;
  if (Original) {
    var LsvCharts = function (el, opt) {
      if (el && opt && !opt.colors && FARBEN[el.id]) {
        opt.colors = FARBEN[el.id];
      }
      return new Original(el, opt);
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
})();
