/* Appearance settings shared by the launcher and both GUIs: content mode (light / dark / system), chrome theme,
 * accent colour and density. Saved per browser; applied as data-attributes and CSS variables on <html>.
 * Load this file in <head> right after base.css so the page does not flash in the default theme.
 */
(function () {
  'use strict';
  var KEY = 'desk.theme', root = document.documentElement;
  var Desk = (window.Desk = window.Desk || {});
  var DEFAULT = { mode: 'light', chrome: 'slate', accent: '#2f8f6f', density: 'comfortable' };
  var CHROMES = [ // [id, label, banner, navigator, raised]
    ['slate', 'Slate', '#1b2733', '#24333f', '#2f4050'],
    ['midnight', 'Midnight', '#111a33', '#18244a', '#24335f'],
    ['forest', 'Forest', '#14291f', '#1b382b', '#26503d'],
    ['plum', 'Plum', '#2a1830', '#382142', '#4c2e59'],
    ['graphite', 'Graphite', '#1c1c1f', '#28282c', '#3a3a40'],
    ['petrol', 'Petrol', '#0d2b33', '#123a45', '#1a505e']
  ];
  var ACCENTS = [['#2f8f6f', 'Green'], ['#1f6fb8', 'Blue'], ['#0e8a8f', 'Teal'], ['#7a4fd0', 'Violet'], ['#c2417b', 'Magenta'], ['#d9541e', 'Orange'], ['#b98900', 'Amber'], ['#c2372b', 'Red']];
  var mem = null;

  function read() {
    var raw = mem;
    try { raw = localStorage.getItem(KEY) || mem; } catch (e) { /* storage blocked */ }
    var t = {}; try { t = JSON.parse(raw) || {}; } catch (e) { t = {}; }
    return { mode: t.mode || DEFAULT.mode, chrome: t.chrome || DEFAULT.chrome, accent: /^#[0-9a-f]{6}$/i.test(t.accent || '') ? t.accent : DEFAULT.accent, density: t.density || DEFAULT.density };
  }
  function luminance(hex) {
    var c = [1, 3, 5].map(function (i) { var v = parseInt(hex.substr(i, 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function apply(t) {
    var dark = t.mode === 'dark' || (t.mode === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    root.setAttribute('data-mode', dark ? 'dark' : 'light');
    root.setAttribute('data-density', t.density);
    var c = CHROMES.filter(function (x) { return x[0] === t.chrome; })[0] || CHROMES[0];
    root.style.setProperty('--chrome', c[2]); root.style.setProperty('--chrome-2', c[3]); root.style.setProperty('--chrome-3', c[4]);
    root.style.setProperty('--accent', t.accent);
    root.style.setProperty('--on-accent', luminance(t.accent) > 0.42 ? '#1d2a33' : '#ffffff');
  }
  function save(t, silent) {
    mem = JSON.stringify(t);
    try { localStorage.setItem(KEY, mem); } catch (e) { /* memory only */ }
    apply(t);
    if (!silent) broadcast(t);
    if (panel) fill();
  }
  // Frames inside the launcher cannot always share storage: pass the theme along by postMessage.
  function broadcast(t) {
    var msg = { desk: 'theme', theme: t };
    try { if (!window.DESK_ROOT && window.parent !== window) window.parent.postMessage(msg, '*'); } catch (e) { /* not embedded */ }
    Array.prototype.forEach.call(document.querySelectorAll('iframe'), function (f) { try { f.contentWindow.postMessage(msg, '*'); } catch (e) { /* frame gone */ } });
  }
  window.addEventListener('message', function (e) {
    var m = e.data; if (!m || typeof m !== 'object') return;
    if (m.desk === 'theme' && m.theme) {
      save(m.theme, true);
      // the launcher passes a change from one frame on to the other
      Array.prototype.forEach.call(document.querySelectorAll('iframe'), function (f) { if (f.contentWindow !== e.source) { try { f.contentWindow.postMessage(m, '*'); } catch (err) { /* frame gone */ } } });
    } else if (m.desk === 'hello' && window.DESK_ROOT && e.source) { try { e.source.postMessage({ desk: 'theme', theme: read() }, '*'); } catch (err) { /* frame gone */ } }
  });
  window.addEventListener('storage', function (e) { if (e.key === KEY) { apply(read()); if (panel) fill(); } });
  if (window.matchMedia) { try { window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () { apply(read()); }); } catch (e) { /* old browser */ } }

  /* ---------- settings panel ---------- */
  var panel = null;
  function seg(name, opts, value) {
    return '<div class="ap-seg" role="group">' + opts.map(function (o) {
      return '<button type="button" data-ap="' + name + '" data-v="' + o[0] + '" aria-pressed="' + (o[0] === value) + '">' + o[1] + '</button>';
    }).join('') + '</div>';
  }
  function fill() {
    var t = read();
    panel.querySelector('.ap-body').innerHTML =
      '<div class="ap-group"><div class="ap-label">Mode</div>' + seg('mode', [['light', 'Light'], ['dark', 'Dark'], ['system', 'Match system']], t.mode) + '</div>' +
      '<div class="ap-group"><div class="ap-label">Navigation theme</div><div class="ap-chromes">' + CHROMES.map(function (c) {
        return '<button type="button" class="ap-chrome" data-ap="chrome" data-v="' + c[0] + '" aria-pressed="' + (c[0] === t.chrome) + '"><span style="background:' + c[2] + '"><i style="background:' + c[3] + '"></i></span>' + c[1] + '</button>';
      }).join('') + '</div></div>' +
      '<div class="ap-group"><div class="ap-label">Accent colour</div><div class="ap-swatches">' + ACCENTS.map(function (a) {
        return '<button type="button" class="ap-swatch" data-ap="accent" data-v="' + a[0] + '" aria-pressed="' + (a[0].toLowerCase() === t.accent.toLowerCase()) + '" title="' + a[1] + '" aria-label="' + a[1] + '" style="background:' + a[0] + '"></button>';
      }).join('') + '<label class="ap-custom" title="Pick any colour"><input type="color" id="ap-color" value="' + t.accent + '"><span>Custom</span></label></div>' +
      '<div class="ap-hint">Used for primary buttons, the active module and selected items.</div></div>' +
      '<div class="ap-group"><div class="ap-label">Density</div>' + seg('density', [['comfortable', 'Comfortable'], ['compact', 'Compact']], t.density) + '</div>' +
      '<div class="ap-group"><div class="ap-label">Preview</div><div class="ap-preview"><button type="button" class="btn primary">Primary action</button> <button type="button" class="btn">Secondary</button> <a href="#" onclick="return false">Reference link</a> <span class="badge ok">In time</span> <span class="badge warn">At risk</span></div></div>';
  }
  function open() {
    if (panel) { close(); return; }
    panel = document.createElement('div');
    panel.className = 'ap-back';
    panel.innerHTML = '<aside class="ap" role="dialog" aria-label="Appearance"><div class="ap-head"><h2>Appearance</h2><span class="spacer"></span><button type="button" class="btn sm" data-ap="reset">Reset</button><button type="button" class="btn sm" data-ap="close" aria-label="Close">Close</button></div><div class="ap-body"></div><div class="ap-foot">Saved in this browser. Each person chooses their own look.</div></aside>';
    panel.addEventListener('click', function (e) {
      e.stopPropagation();
      if (e.target === panel) return close();
      var b = e.target.closest('[data-ap]'); if (!b) return;
      var k = b.getAttribute('data-ap'), t = read();
      if (k === 'close') return close();
      if (k === 'reset') return save({ mode: DEFAULT.mode, chrome: DEFAULT.chrome, accent: DEFAULT.accent, density: DEFAULT.density });
      t[k] = b.getAttribute('data-v'); save(t);
    });
    panel.addEventListener('input', function (e) { if (e.target.id === 'ap-color') { var t = read(); t.accent = e.target.value; mem = JSON.stringify(t); try { localStorage.setItem(KEY, mem); } catch (err) { /* memory only */ } apply(t); broadcast(t); } });
    panel.addEventListener('change', function (e) { if (e.target.id === 'ap-color') fill(); });
    document.addEventListener('keydown', esc, true);
    document.body.appendChild(panel); fill();
    panel.querySelector('[data-ap="close"]').focus();
  }
  function esc(e) { if (e.key === 'Escape' && panel) { e.stopPropagation(); close(); } }
  function close() { document.removeEventListener('keydown', esc, true); if (panel) panel.remove(); panel = null; }
  // Any element with data-appearance opens the panel.
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-appearance]'); if (b) { e.preventDefault(); open(); } });

  Desk.theme = { get: read, set: function (t) { var cur = read(), k; for (k in t) cur[k] = t[k]; save(cur); }, open: open, CHROMES: CHROMES, ACCENTS: ACCENTS };
  apply(read());
})();
