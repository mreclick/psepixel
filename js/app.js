/* Psepixel — browser pixel-art editor (UI controller, canvas rendering, tools, timeline, dialogs).
 * Depends on: palettes.js (window.PALETTES), engine.js (Engine), ase.js (AseFormat), gif.js (GifEncoder).
 * Classic script (no ES modules) so the app also works when index.html is opened via file://. */
(function () {
  'use strict';

  const E = window.Engine, Ase = window.AseFormat, GifEncoder = window.GifEncoder;
  const $ = function (id) { return document.getElementById(id); };
  const clamp = function (v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; };
  const esc = function (s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  };

  /* ================================================================== *
   *  Constants: original pixel icon atlas (assets/skin/icons.png), tools
   * ================================================================== */

  const SKIN = {
    // cursors (16x16)
    cursor_crosshair: [96, 32, 16, 16], cursor_forbidden: [80, 32, 16, 16], cursor_hand: [80, 48, 16, 16],
    cursor_move: [80, 80, 16, 16], cursor_eyedropper: [80, 224, 16, 16], cursor_magnifier: [80, 240, 16, 16],
    // tools (16x16)
    tool_rectangular_marquee: [144, 0, 16, 16], tool_elliptical_marquee: [160, 0, 16, 16], tool_lasso: [176, 0, 16, 16],
    tool_contour: [192, 0, 16, 16], tool_magic_wand: [208, 0, 16, 16], tool_pencil: [144, 16, 16, 16], tool_spray: [160, 16, 16, 16],
    tool_eraser: [144, 32, 16, 16], tool_eyedropper: [160, 32, 16, 16], tool_hand: [176, 32, 16, 16],
    tool_move: [192, 32, 16, 16], tool_zoom: [208, 32, 16, 16], tool_paint_bucket: [144, 48, 16, 16],
    tool_gradient: [160, 48, 16, 16], tool_line: [144, 64, 16, 16], tool_rectangle: [144, 80, 16, 16],
    tool_ellipse: [176, 80, 16, 16], tool_rectangle_filled: [160, 80, 16, 16], tool_ellipse_filled: [192, 80, 16, 16],
    tool_blur: [160, 112, 16, 16], tool_jumble: [176, 112, 16, 16],
    tool_text: [144, 112, 16, 16],
    // timeline
    ani_first: [144, 192, 5, 5], ani_previous: [152, 192, 5, 5], ani_play: [160, 192, 5, 5], ani_stop: [168, 192, 5, 5],
    ani_next: [176, 192, 5, 5], ani_last: [184, 192, 5, 5],
    timeline_open_eye_normal: [240, 12, 12, 12], timeline_closed_eye_normal: [240, 24, 12, 12],
    timeline_onionskin: [264, 36, 12, 12], timeline_onionskin_active: [264, 48, 12, 12],
    timeline_continuous_normal: [276, 36, 12, 12], timeline_continuous_active: [288, 36, 12, 12],
    timeline_discontinuous_normal: [276, 48, 12, 12]
  };

  function skinCss(el, name, scale) {
    const s = SKIN[name];
    if (!s) return;
    const k = scale || 1;
    el.style.backgroundImage = 'url(assets/skin/icons.png)';
    el.style.backgroundRepeat = 'no-repeat';
    el.style.backgroundSize = (304 * k) + 'px ' + (304 * k) + 'px';
    el.style.backgroundPosition = (-s[0] * k) + 'px ' + (-s[1] * k) + 'px';
  }
  function skinIconEl(name, scale, extraClass) {
    const s = SKIN[name] || [0, 0, 16, 16];
    const k = scale || 1;
    const span = document.createElement('span');
    span.className = 'skin-ico' + (extraClass ? ' ' + extraClass : '');
    skinCss(span, name, k);
    span.style.width = (s[2] * k) + 'px';
    span.style.height = (s[3] * k) + 'px';
    span.style.display = 'inline-block';
    span.style.flex = 'none';
    return span;
  }

  const TOOLS = {
    rectangular_marquee: { name: 'Rectangular Marquee', key: 'm', icon: 'tool_rectangular_marquee', hint: 'Drag to select a rectangular area. Shift adds, Ctrl subtracts.' },
    elliptical_marquee: { name: 'Elliptical Marquee', key: '', icon: 'tool_elliptical_marquee', hint: 'Drag to select an elliptical area. Shift adds, Ctrl subtracts.' },
    lasso: { name: 'Lasso', key: 'q', icon: 'tool_lasso', hint: 'Draw a freehand selection outline. Shift adds, Ctrl subtracts.' },
    contour: { name: 'Contour', key: '', icon: 'tool_contour', hint: 'Freehand mode: drag to select a contour. Triangle mode: click 3 points to select a triangle.' },
    magic_wand: { name: 'Magic Wand', key: 'w', icon: 'tool_magic_wand', hint: 'Click to select a connected area of similar color. Shift adds, Ctrl subtracts.' },
    move: { name: 'Move', key: 'v', icon: 'tool_move', hint: 'Drag to move the selected pixels or the whole active layer.' },
    eyedropper: { name: 'Eyedropper', key: 'i', icon: 'tool_eyedropper', hint: 'Pick a color from the sprite: left click = foreground, right click = background.' },
    zoom: { name: 'Zoom', key: 'z', icon: 'tool_zoom', hint: 'Click to zoom in, right click (or Alt+click) to zoom out.' },
    hand: { name: 'Hand', key: 'h', icon: 'tool_hand', hint: 'Drag to pan the view. Hold Space to pan with any tool.' },
    pencil: { name: 'Pencil', key: 'b', icon: 'tool_pencil', hint: 'Left click: foreground color, right click: background color. Hold Alt to pick a color.' },
    spray: { name: 'Spray', key: 'r', icon: 'tool_spray', hint: 'Spray foreground pixels while dragging.' },
    eraser: { name: 'Eraser', key: 'e', icon: 'tool_eraser', hint: 'Erase pixels on the active layer.' },
    paint_bucket: { name: 'Paint Bucket', key: 'g', icon: 'tool_paint_bucket', hint: 'Fill a connected area with the foreground color.' },
    gradient: { name: 'Gradient', key: 'd', icon: 'tool_gradient', hint: 'Drag to paint a gradient from foreground to background color.' },
    line: { name: 'Line', key: 'l', icon: 'tool_line', hint: 'Drag to draw a line. Hold Shift to snap to 45° angles.' },
    rectangle: { name: 'Rectangle', key: 'u', icon: 'tool_rectangle', hint: 'Drag to draw a rectangle. Hold Shift for a square.' },
    rectangle_filled: { name: 'Filled Rectangle', key: '', icon: 'tool_rectangle_filled', hint: 'Drag to draw a filled rectangle. Hold Shift for a square.' },
    ellipse: { name: 'Ellipse', key: 'o', icon: 'tool_ellipse', hint: 'Drag to draw an ellipse. Hold Shift for a circle.' },
    ellipse_filled: { name: 'Filled Ellipse', key: '', icon: 'tool_ellipse_filled', hint: 'Drag to draw a filled ellipse. Hold Shift for a circle.' },
    blur: { name: 'Blur', key: '', icon: 'tool_blur', hint: 'Drag to blur pixels on the active layer.' },
    jumble: { name: 'Jumble', key: '', icon: 'tool_jumble', hint: 'Drag to randomly shuffle pixels inside the brush.' }
  };

  // Compact toolbar: one button per tool group; extra tools open in a flyout to the left.
  const TOOL_GROUPS = [
    { name: 'selection', tools: ['rectangular_marquee', 'elliptical_marquee', 'lasso', 'contour', 'magic_wand'] },
    { name: 'move', tools: ['move', 'hand'] },
    { name: 'pick', tools: ['eyedropper', 'zoom'] },
    { name: 'pencil', tools: ['pencil', 'spray'] },
    { name: 'eraser', tools: ['eraser'] },
    { name: 'fill', tools: ['paint_bucket', 'gradient'] },
    { name: 'line', tools: ['line'] },
    { name: 'shapes', tools: ['rectangle', 'rectangle_filled', 'ellipse', 'ellipse_filled'] },
    { name: 'effects', tools: ['blur', 'jumble'] }
  ];
  const groupCurrent = {};
  TOOL_GROUPS.forEach(function (g) { groupCurrent[g.name] = g.tools[0]; });
  function groupOfTool(id) {
    for (let i = 0; i < TOOL_GROUPS.length; i++) {
      if (TOOL_GROUPS[i].tools.indexOf(id) >= 0) return TOOL_GROUPS[i];
    }
    return null;
  }
  const TOOL_KEYS = {};
  for (const id in TOOLS) if (TOOLS[id].key) TOOL_KEYS[TOOLS[id].key] = id;

  const ZOOM_STEPS = [0.125, 0.25, 0.33, 0.5, 0.67, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 48, 64];

  const IMAGE_EXTS = ['png', 'gif', 'jpg', 'jpeg', 'webp', 'bmp'];
  const ANIM_MS = 90;

  /* ================================================================== *
   *  State
   * ================================================================== */

  let doc = null;
  const openTabs = [];   // { id, doc, history, cam, frame, layerId, dirty, selection }
  let activeTab = -1;    // -1 = Home tab
  const state = {
    history: new E.History(60),
    tool: 'pencil',
    fg: [26, 29, 36, 255],
    bg: [255, 255, 255, 255],
    activeSlot: 'fg',
    brush: { size: 1, shape: 'circle' },
    pixelPerfect: true,
    opts: { bucketTolerance: 32, bucketContiguous: true, shapeFill: false, gradientType: 'linear', wandTolerance: 32, wandContiguous: true, sprayIntensity: 10, contourMode: 'freehand' },
    selection: null,
    contour: null,
    layerId: 1,
    frame: 0,
    cam: { zoom: 8, ox: 0, oy: 0 },
    onion: false, grid: false, gridW: 16, gridH: 16, gridColor: '#ffffff', gridAlpha: 0.22, loop: true, timelineVisible: true,
    confirmCloseTabs: true, showTabClose: true, theme: 'grey',
    dockW: 220, timelineH: 176,
    panels: { colorbar: true, palette: true, color: true, preview: true },
    panelHeights: {},
    playing: false, playFrame: 0, playAcc: 0, playLast: 0, playRaf: 0,
    dirty: false,
    hover: { x: -1, y: -1, inside: false },
    stroke: null, previewBuf: null,
    clipboard: null,
    auth: { user: null },
    ants: 0, antsTimer: 0,
    needsFit: true,
    viewW: 0, viewH: 0
  };

  const SETTINGS_KEY = 'psepixel.settings.v1';
  function loadSettings() {
    try {
      const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
      if (!s) return;
      if (s.gridW >= 1 && s.gridW <= 512) state.gridW = Math.round(s.gridW);
      if (s.gridH >= 1 && s.gridH <= 512) state.gridH = Math.round(s.gridH);
      if (typeof s.grid === 'boolean') state.grid = s.grid;
      if (typeof s.gridColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(s.gridColor)) state.gridColor = s.gridColor;
      if (typeof s.gridAlpha === 'number' && s.gridAlpha >= 0.05 && s.gridAlpha <= 1) state.gridAlpha = s.gridAlpha;
      if (typeof s.confirmCloseTabs === 'boolean') state.confirmCloseTabs = s.confirmCloseTabs;
      if (typeof s.showTabClose === 'boolean') state.showTabClose = s.showTabClose;
      if (typeof s.pixelPerfect === 'boolean') state.pixelPerfect = s.pixelPerfect;
      if (typeof s.theme === 'string' && ['grey', 'light', 'cream', 'creamLight', 'teal', 'tealLight'].indexOf(s.theme) >= 0) state.theme = s.theme;
      if (s.dockW >= 160 && s.dockW <= 480) state.dockW = Math.round(s.dockW);
      if (s.timelineH >= 90 && s.timelineH <= 520) state.timelineH = Math.round(s.timelineH);
      if (s.panels && typeof s.panels === 'object') {
        Object.keys(state.panels).forEach(function (k) {
          if (typeof s.panels[k] === 'boolean') state.panels[k] = s.panels[k];
        });
      }
      if (s.panelHeights && typeof s.panelHeights === 'object') {
        Object.keys(state.panels).forEach(function (k) {
          const h = s.panelHeights[k];
          if (h >= 36 && h <= 460) state.panelHeights[k] = Math.round(h);
        });
      }
    } catch (e) {}
  }
  function saveSettings() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify({
        gridW: state.gridW, gridH: state.gridH, grid: state.grid,
        gridColor: state.gridColor, gridAlpha: state.gridAlpha,
        confirmCloseTabs: state.confirmCloseTabs, showTabClose: state.showTabClose,
        pixelPerfect: state.pixelPerfect, theme: state.theme, dockW: state.dockW, timelineH: state.timelineH,
        panels: state.panels, panelHeights: state.panelHeights
      }));
    } catch (e) {}
  }

  let cacheVersion = 1;
  const compCache = new Map();

  // Offscreen canvases
  const spriteCanvas = document.createElement('canvas');
  const overlayCanvas = document.createElement('canvas');
  const onionCanvas = document.createElement('canvas');
  const tmpCanvas = document.createElement('canvas');
  const THEMES = {
    grey: { name: 'Dark (default)', canvasBg: '#262626', checker: ['#4a4a4a', '#3a3a3a'] },
    light: { name: 'Light (default)', canvasBg: '#dddddd', checker: ['#f4f4f4', '#d8d8d8'] },
    cream: { name: 'Dark Cream', canvasBg: '#1b1713', checker: ['#3c342b', '#2c2620'] },
    creamLight: { name: 'Light Cream', canvasBg: '#f1e7d8', checker: ['#fffaf2', '#e7dac7'] },
    teal: { name: 'Dark Teal', canvasBg: '#111a24', checker: ['#273a4c', '#1c2b3a'] },
    tealLight: { name: 'Light Teal', canvasBg: '#e6f2f1', checker: ['#f8fdfc', '#d7ebea'] }
  };
  function currentTheme() { return THEMES[state.theme] || THEMES.grey; }
  function makeCheckerPattern(a, b) {
    const c = document.createElement('canvas');
    c.width = 16; c.height = 16;
    const x = c.getContext('2d');
    x.fillStyle = a; x.fillRect(0, 0, 16, 16);
    x.fillStyle = b; x.fillRect(0, 0, 8, 8); x.fillRect(8, 8, 8, 8);
    return c;
  }
  let checkerPattern = makeCheckerPattern('#4a4a4a', '#3a3a3a');
  function applyTheme() {
    const t = currentTheme();
    document.documentElement.setAttribute('data-theme', state.theme);
    checkerPattern = makeCheckerPattern(t.checker[0], t.checker[1]);
    if (doc) requestRender();
  }
  function setTheme(id) {
    if (!THEMES[id]) return;
    state.theme = id;
    applyTheme();
    saveSettings();
    refreshMenus();
    toast('Theme: ' + THEMES[id].name);
  }

  let view, ctx;

  /* ================================================================== *
   *  Small utilities
   * ================================================================== */

  function toast(msg, type) {
    const host = $('toasts');
    const el = document.createElement('div');
    el.className = 'toast' + (type ? ' ' + type : '');
    el.textContent = msg;
    host.appendChild(el);
    setTimeout(function () { el.classList.add('out'); setTimeout(function () { el.remove(); }, 300); }, 2600);
  }

  function stripExt(name) {
    return String(name || '').replace(/\.(aseprite|ase|png|gif|jpe?g|webp|bmp)$/i, '');
  }
  function ensureExt(name, ext) {
    name = String(name || 'Sprite');
    return name.toLowerCase().endsWith(ext) ? name : name + ext;
  }
  function baseName() { return stripExt(doc.name) || 'sprite'; }
  function hexNoAlpha(hex) {
    const c = E.hexToRgba(hex);
    return E.rgbaToHex(c[0], c[1], c[2], c[3]);
  }
  function rgbKey(rgba) { return (rgba[0] << 16) | (rgba[1] << 8) | rgba[2]; }

  function download(filename, data, mime) {
    const blob = data instanceof Blob ? data : new Blob([data], { type: mime || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.style.display = 'none';
    document.body.appendChild(a); a.click();
    setTimeout(function () { a.remove(); URL.revokeObjectURL(url); }, 800);
  }

  function u8ToB64(u8) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < u8.length; i += chunk) {
      bin += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function b64ToU8(b64) {
    const bin = atob(b64);
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return u8;
  }

  function activeLayer() {
    return E.getLayer(doc, state.layerId) || doc.layers[doc.layers.length - 1] || null;
  }

  function requireLayer() {
    const layer = activeLayer();
    if (!layer) { toast('No active layer', 'error'); return null; }
    if (!layer.visible) { toast('The active layer is hidden — enable it in the Timeline', 'error'); return null; }
    return layer;
  }

  function markDirty() {
    state.dirty = true;
    updateTitle();
    scheduleAutosave();
  }

  /* ================================================================== *
   *  Modal dialogs & context menus
   * ================================================================== */

  const modalStack = [];

  function openModal(opts) {
    if (state.stroke) {
      const pid = state.stroke.pointerId;
      try { if (view && pid != null && view.hasPointerCapture && view.hasPointerCapture(pid)) view.releasePointerCapture(pid); } catch (e) {}
      try { cancelStroke(); } catch (e) {}
    }
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    const modal = document.createElement('div');
    modal.className = 'modal';
    if (opts.width) modal.style.width = opts.width + 'px';
    modal.innerHTML = '<div class="modal-head"><span>' + esc(opts.title || '') + '</span><button class="modal-close" title="Close">✕</button></div><div class="modal-body"></div><div class="modal-foot"></div>';
    const bodyEl = modal.querySelector('.modal-body');
    if (typeof opts.body === 'string') bodyEl.innerHTML = opts.body;
    else if (opts.body) bodyEl.appendChild(opts.body);
    const foot = modal.querySelector('.modal-foot');
    let closed = false;
    function close() {
      if (closed) return;
      closed = true;
      overlay.remove();
      const i = modalStack.indexOf(entry);
      if (i >= 0) modalStack.splice(i, 1);
    }
    const entry = {
      overlay: overlay, modal: modal, body: bodyEl, close: close,
      setButtons: function (buttons) {
        foot.innerHTML = '';
        (buttons || []).forEach(function (b) {
          const btn = document.createElement('button');
          btn.className = 'btn' + (b.primary ? ' primary' : '') + (b.danger ? ' danger' : '');
          btn.textContent = b.label;
          if (b.id) btn.id = b.id;
          btn.addEventListener('click', function () {
            if (b.onClick) {
              const r = b.onClick(close, entry);
              if (r === false || b.keepOpen) return;
            }
            close();
          });
          foot.appendChild(btn);
        });
      }
    };
    entry.setButtons(opts.buttons || [{ label: 'Close', primary: true }]);
    modal.querySelector('.modal-close').addEventListener('click', close);
    overlay.addEventListener('mousedown', function (e) { if (e.target === overlay) close(); });
    overlay.appendChild(modal);
    $('modal-root').appendChild(overlay);
    modalStack.push(entry);
    if (opts.onOpen) opts.onOpen(entry);
    const first = modal.querySelector('input:not([type=hidden]):not([type=checkbox]):not([type=range]), select');
    if (first) { first.focus(); if (first.select) first.select(); }
    return entry;
  }

  function promptModal(title, label, value, onOk) {
    const form = document.createElement('div');
    form.innerHTML = '<div class="form-grid"><label>' + esc(label) + '</label><input type="text" id="pm-input"></div>';
    const input = form.querySelector('#pm-input');
    input.value = value;
    const m = openModal({
      title: title, body: form,
      buttons: [
        { label: 'Cancel' },
        { label: 'OK', primary: true, onClick: function () { onOk(input.value); } }
      ],
      onOpen: function (entry) {
        input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { onOk(input.value); entry.close(); } });
      }
    });
    return m;
  }

  function closeCtxMenu() { const m = $('ctx-menu'); m.hidden = true; m.innerHTML = ''; }
  function showCtxMenu(x, y, items) {
    const menu = $('ctx-menu');
    menu.innerHTML = '';
    items.forEach(function (it) {
      if (it.sep) { const s = document.createElement('div'); s.className = 'sep'; menu.appendChild(s); return; }
      const b = document.createElement('button');
      b.className = 'mi';
      if (it.disabled) b.disabled = true;
      b.innerHTML = '<span>' + (it.checked ? '<span class="chk">✓</span>' : '') + esc(it.label) + '</span>' + (it.shortcut ? '<kbd>' + esc(it.shortcut) + '</kbd>' : '');
      b.addEventListener('click', function () { closeCtxMenu(); if (it.action) it.action(); });
      menu.appendChild(b);
    });
    menu.style.left = '0px'; menu.style.top = '0px';
    menu.hidden = false;
    const w = menu.offsetWidth, h = menu.offsetHeight;
    menu.style.left = Math.max(2, Math.min(window.innerWidth - w - 2, x)) + 'px';
    menu.style.top = Math.max(2, Math.min(window.innerHeight - h - 2, y)) + 'px';
  }

  /* ================================================================== *
   *  Account (GitHub sign-in placeholder — enabled when published)
   * ================================================================== */

  const GH_TOKEN_KEY = 'psepixel.gh.token';
  const GH_STATE_KEY = 'psepixel.gh.state';
  const GH_GIST_DESC = 'Psepixel sprites';

  function ghConfig() { return window.PSEPIXEL_CONFIG || {}; }

  const Auth = {
    token: null,
    isLoggedIn: function () { return !!(state.auth && state.auth.user); },
    updateUI: function () {
      const btn = $('btn-login'), label = $('btn-login-label'), note = $('status-auth');
      if (btn) {
        if (Auth.isLoggedIn()) {
          btn.classList.add('signed-in');
          if (label) label.textContent = state.auth.user.login + ' (Sign out)';
          if (note) note.textContent = 'Signed in as ' + state.auth.user.login;
        } else {
          btn.classList.remove('signed-in');
          if (label) label.textContent = 'Sign in with GitHub';
          if (note) note.textContent = 'Guest · sign in to save to your account';
        }
      }
      updateHomeAuthUI();
    },
    api: async function (path, opts) {
      opts = opts || {};
      const headers = Object.assign({
        'Accept': 'application/vnd.github+json',
        'Authorization': 'Bearer ' + (Auth.token || '')
      }, opts.body != null ? { 'Content-Type': 'application/json' } : {}, opts.headers || {});
      const res = await fetch('https://api.github.com' + path, {
        method: opts.method || 'GET',
        headers: headers,
        body: opts.body
      });
      if (res.status === 204) return null;
      const data = await res.json().catch(function () { return null; });
      if (!res.ok) {
        const msg = data && data.message ? data.message : ('GitHub API error ' + res.status);
        throw new Error(msg);
      }
      return data;
    },
    login: function () {
      const cfg = ghConfig();
      if (!cfg.githubClientId || !cfg.oauthProxyUrl) {
        openModal({
          title: 'Sign in with GitHub',
          width: 460,
          body: '<p><b>GitHub sign-in is not configured yet.</b></p>' +
            '<p>To enable it, create a GitHub OAuth App, deploy a small OAuth proxy that exchanges the code for ' +
            'a token, and fill in <code>js/config.js</code> (<code>githubClientId</code> and <code>oauthProxyUrl</code>). ' +
            'Step-by-step instructions are in the README section <b>GitHub sign-in</b>.</p>' +
            '<p>Meanwhile you can work in <b>guest mode</b> — use <code>File → Save Sprite File</code> ' +
            'to keep a copy as a file on your computer.</p>',
          buttons: [{ label: 'OK', primary: true }]
        });
        return;
      }
      const nonce = Math.random().toString(36).slice(2) + Date.now().toString(36);
      try { sessionStorage.setItem(GH_STATE_KEY, nonce); } catch (e) {}
      const redirect = location.origin + location.pathname;
      const url = 'https://github.com/login/oauth/authorize' +
        '?client_id=' + encodeURIComponent(cfg.githubClientId) +
        '&redirect_uri=' + encodeURIComponent(redirect) +
        '&scope=' + encodeURIComponent('gist read:user') +
        '&state=' + encodeURIComponent(nonce);
      location.href = url;
    },
    handleRedirect: async function () {
      const params = new URLSearchParams(location.search);
      const code = params.get('code'), st = params.get('state');
      const oauthErr = params.get('error'), oauthDesc = params.get('error_description');
      const clean = function () {
        try {
          params.delete('code'); params.delete('state');
          params.delete('error'); params.delete('error_description');
          const q = params.toString();
          history.replaceState(null, '', location.pathname + (q ? '?' + q : '') + location.hash);
        } catch (e) {}
      };
      const showError = function (msg) {
        const text = String(msg || 'Unknown error');
        let hint = '<p>Check that the Cloudflare OAuth worker is reachable, then try signing in again.</p>';
        if (/redirect_uri|callback|bad_verification_code/i.test(text)) {
          hint = '<p>In <a href="https://github.com/settings/developers" target="_blank" rel="noopener">GitHub → Settings → Developer settings → OAuth Apps</a> set both <b>Homepage URL</b> and <b>Authorization callback URL</b> to exactly:<br><code>https://mreclick.github.io/psepixel/</code></p>';
        }
        openModal({
          title: 'GitHub sign-in failed',
          width: 540,
          body: '<p><b>' + esc(text) + '</b></p>' + hint +
            '<p>You can still use guest mode and save sprites as files.</p>',
          buttons: [{ label: 'OK', primary: true }]
        });
      };
      if (oauthErr) {
        clean();
        showError(oauthDesc || oauthErr);
        return;
      }
      if (!code) return;
      let saved = null;
      try { saved = sessionStorage.getItem(GH_STATE_KEY); sessionStorage.removeItem(GH_STATE_KEY); } catch (e) {}
      if (saved && st && saved !== st) {
        clean();
        showError('GitHub sign-in failed: state mismatch. Close this tab and try signing in again.');
        return;
      }
      const cfg = ghConfig();
      if (!cfg.oauthProxyUrl) { clean(); showError('OAuth worker URL is not configured in js/config.js'); return; }
      try {
        const res = await fetch(cfg.oauthProxyUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: code, redirect_uri: location.origin + location.pathname })
        });
        const data = await res.json();
        if (!res.ok || !data.access_token) throw new Error((data && (data.error_description || data.error)) || 'No access token returned');
        Auth.token = data.access_token;
        try { localStorage.setItem(GH_TOKEN_KEY, Auth.token); } catch (e) {}
        const user = await Auth.api('/user');
        state.auth.user = user;
        clean();
        Auth.updateUI();
        refreshHomeSaved();
        toast('Signed in as ' + user.login, 'ok');
      } catch (err) {
        clean();
        showError(err && err.message ? err.message : err);
      }
    },
    init: async function () {
      try { Auth.token = localStorage.getItem(GH_TOKEN_KEY) || null; } catch (e) {}
      if (Auth.token) {
        try {
          const user = await Auth.api('/user');
          state.auth.user = user;
        } catch (err) {
          Auth.token = null;
          try { localStorage.removeItem(GH_TOKEN_KEY); } catch (e) {}
        }
      }
      Auth.updateUI();
      await Auth.handleRedirect();
      if (Auth.isLoggedIn()) refreshHomeSaved();
    },
    logout: function () {
      state.auth.user = null;
      Auth.token = null;
      try { localStorage.removeItem(GH_TOKEN_KEY); } catch (e) {}
      Auth.updateUI();
      if (doc) refreshMenus();
      toast('Signed out');
    },
    saveToAccount: async function () {
      if (!Auth.isLoggedIn()) { Auth.login(); return; }
      if (!doc) return;
      try {
        toast('Saving to GitHub…');
        const bytes = await Ase.serialize(doc);
        const b64 = u8ToB64(bytes);
        const list = await Auth.api('/gists?per_page=100');
        const gist = (list || []).find(function (g) { return g.description === GH_GIST_DESC; });
        let data = {};
        if (gist) {
          const full = await Auth.api('/gists/' + gist.id);
          const f = full && full.files ? full.files['psepixel-sprites.json'] : null;
          if (f && !f.truncated && f.content) { try { data = JSON.parse(f.content) || {}; } catch (e) { data = {}; } }
          else if (f && f.truncated && f.raw_url) {
            const raw = await fetch(f.raw_url, { headers: { 'Authorization': 'Bearer ' + Auth.token } });
            if (raw.ok) { try { data = JSON.parse(await raw.text()) || {}; } catch (e) { data = {}; } }
          }
        }
        data[doc.name] = b64;
        const body = JSON.stringify({
          description: GH_GIST_DESC, public: false,
          files: { 'psepixel-sprites.json': { content: JSON.stringify(data) } }
        });
        if (gist) {
          await Auth.api('/gists/' + gist.id, { method: 'PATCH', body: JSON.stringify({ files: { 'psepixel-sprites.json': { content: JSON.stringify(data) } } }) });
        } else {
          await Auth.api('/gists', { method: 'POST', body: body });
        }
        const tab = openTabs.find(function (t) { return t.doc === doc; });
        if (tab) tab.dirty = false;
        state.dirty = false;
        updateTitle();
        refreshMenus();
        renderTabs();
        toast('Saved "' + doc.name + '" to your GitHub account', 'ok');
        refreshHomeSaved();
      } catch (err) {
        toast('Could not save to GitHub: ' + (err && err.message ? err.message : err), 'error');
      }
    }
  };

  async function loadAccountSprites() {
    const list = await Auth.api('/gists?per_page=100');
    const gist = (list || []).find(function (g) { return g.description === GH_GIST_DESC; });
    if (!gist) return {};
    const full = await Auth.api('/gists/' + gist.id);
    const f = full && full.files ? full.files['psepixel-sprites.json'] : null;
    if (!f) return {};
    if (!f.truncated && f.content) return JSON.parse(f.content) || {};
    if (f.raw_url) {
      const raw = await fetch(f.raw_url, { headers: { 'Authorization': 'Bearer ' + Auth.token } });
      if (raw.ok) return JSON.parse(await raw.text()) || {};
    }
    return {};
  }

  async function refreshHomeSaved() {
    const guest = $('home-guest'), acc = $('home-account'), listEl = $('home-saved-list');
    if (!guest || !acc) return;
    const logged = Auth.isLoggedIn();
    guest.hidden = logged;
    acc.hidden = !logged;
    if (!logged) return;
    const nameEl = $('home-account-name');
    if (nameEl) nameEl.textContent = 'Signed in as ' + state.auth.user.login;
    if (!listEl) return;
    listEl.innerHTML = '<div class="home-note">Loading saved sprites…</div>';
    try {
      const data = await loadAccountSprites();
      const names = Object.keys(data);
      if (!names.length) {
        listEl.innerHTML = '<div class="home-note">No saved sprites yet. Open or create a sprite and use <b>File → Save to Account</b>.</div>';
        return;
      }
      listEl.innerHTML = '';
      names.forEach(function (name) {
        const b = document.createElement('button');
        b.className = 'home-saved-item';
        b.textContent = name;
        b.addEventListener('click', async function () {
          try {
            const bytes = b64ToU8(data[name]);
            const res = await Ase.parse(bytes.buffer);
            if (res.doc && res.doc.width && res.doc.height) {
              res.doc.name = name;
              setDoc(res.doc, null);
              toast('Opened ' + name + ' from GitHub', 'ok');
            } else toast('Saved item has no sprite', 'error');
          } catch (err) { toast('Could not open saved sprite: ' + (err && err.message ? err.message : err), 'error'); }
        });
        listEl.appendChild(b);
      });
    } catch (err) {
      listEl.innerHTML = '<div class="home-note">Could not load saved sprites: ' + esc(err && err.message ? err.message : String(err)) + '</div>';
    }
  }

  function updateHomeAuthUI() {
    const guest = $('home-guest'), acc = $('home-account');
    if (!guest || !acc) return;
    const logged = Auth.isLoggedIn();
    guest.hidden = logged;
    acc.hidden = !logged;
    if (logged) {
      const nameEl = $('home-account-name');
      if (nameEl) nameEl.textContent = 'Signed in as ' + state.auth.user.login;
    }
  }

  /* ================================================================== *
   *  Document title, caches and screen rendering
   * ================================================================== */

  function updateTitle() {
    if (!doc) {
      document.title = 'Psepixel';
      return;
    }
    const name = doc.name || 'Sprite';
    document.title = (state.dirty ? '• ' : '') + name + ' — Psepixel';
    const active = document.querySelector('#tabs .doc-tab.active');
    if (active) {
      const n = active.querySelector('.tab-name');
      if (n) n.textContent = name;
      const mod = active.querySelector('.tab-mod');
      if (mod) mod.classList.toggle('visible', !!state.dirty);
    }
  }

  function invalidate() {
    cacheVersion++;
    compCache.clear();
  }

  function getComposite(frameIndex) {
    const fi = clamp(frameIndex | 0, 0, doc.frames.length - 1);
    const e = compCache.get(fi);
    if (e && e.version === cacheVersion) return e.buf;
    const buf = E.compositeFrame(doc, fi);
    compCache.set(fi, { version: cacheVersion, buf: buf });
    return buf;
  }

  function displayFrame() {
    return state.playing ? state.playFrame : state.frame;
  }

  let renderQueued = false;
  function requestRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(function () { renderQueued = false; renderNow(); });
  }

  function putBuf(canvas, buf) {
    if (canvas.width !== buf.w || canvas.height !== buf.h) { canvas.width = buf.w; canvas.height = buf.h; }
    const c = canvas.getContext('2d');
    c.putImageData(new ImageData(new Uint8ClampedArray(buf.data), buf.w, buf.h), 0, 0);
  }

  function drawSelectionPath(c, sel, z, ox, oy) {
    const W = doc.width, mask = sel.mask, b = sel.bounds;
    c.beginPath();
    for (let y = b.y; y < b.y + b.h; y++) {
      for (let x = b.x; x < b.x + b.w; x++) {
        const i = y * W + x;
        if (!mask[i]) continue;
        const sx = ox + x * z, sy = oy + y * z;
        if (y === 0 || !mask[i - W]) { c.moveTo(sx, sy); c.lineTo(sx + z, sy); }
        if (y === W * 0 + doc.height - 1 || !mask[i + W]) { c.moveTo(sx, sy + z); c.lineTo(sx + z, sy + z); }
        if (x === 0 || !mask[i - 1]) { c.moveTo(sx, sy); c.lineTo(sx, sy + z); }
        if (x === W - 1 || !mask[i + 1]) { c.moveTo(sx + z, sy); c.lineTo(sx + z, sy + z); }
      }
    }
    c.stroke();
  }

  function brushFootprintBounds() {
    const offs = E.brushOffsets(state.brush.size, state.brush.shape);
    let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
    for (let i = 0; i < offs.length; i++) {
      if (offs[i][0] < minX) minX = offs[i][0];
      if (offs[i][0] > maxX) maxX = offs[i][0];
      if (offs[i][1] < minY) minY = offs[i][1];
      if (offs[i][1] > maxY) maxY = offs[i][1];
    }
    return { minX: minX, minY: minY, maxX: maxX, maxY: maxY };
  }

  function renderNow() {
    if (!view || !ctx || !doc) return;
    const dpr = window.devicePixelRatio || 1;
    const vw = state.viewW, vh = state.viewH;
    if (!vw || !vh) return;
    if (view.width !== Math.round(vw * dpr) || view.height !== Math.round(vh * dpr)) {
      view.width = Math.round(vw * dpr); view.height = Math.round(vh * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = currentTheme().canvasBg;
    ctx.fillRect(0, 0, vw, vh);

    const W = doc.width, H = doc.height;
    const z = state.cam.zoom;
    const ox = Math.round(state.cam.ox), oy = Math.round(state.cam.oy);
    const sw = Math.max(1, Math.round(W * z)), sh = Math.max(1, Math.round(H * z));
    const df = displayFrame();

    // workspace "window" border around the sprite + soft shadow
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(ox + 3, oy + 3, sw, sh);

    // checkerboard (transparent background) — fixed to the screen, does not scale or pan
    ctx.save();
    ctx.beginPath(); ctx.rect(ox, oy, sw, sh); ctx.clip();
    ctx.fillStyle = ctx.createPattern(checkerPattern, 'repeat');
    ctx.fillRect(ox, oy, sw, sh);
    ctx.restore();

    // onion skin (ghost frames)
    if (state.onion && !state.playing) {
      ctx.save();
      ctx.beginPath(); ctx.rect(ox - 2, oy - 2, sw + 4, sh + 4); ctx.clip();
      const ghosts = [[df - 2, 0.16], [df + 2, 0.16], [df - 1, 0.34], [df + 1, 0.34]];
      for (let i = 0; i < ghosts.length; i++) {
        const fi = ghosts[i][0];
        if (fi < 0 || fi >= doc.frames.length) continue;
        putBuf(onionCanvas, getComposite(fi));
        ctx.globalAlpha = ghosts[i][1];
        ctx.drawImage(onionCanvas, ox, oy, sw, sh);
      }
      ctx.restore();
      ctx.globalAlpha = 1;
    }

    // current frame
    putBuf(spriteCanvas, getComposite(df));
    ctx.drawImage(spriteCanvas, ox, oy, sw, sh);

    // preview overlay of a shape tool in progress
    if (state.previewBuf) {
      putBuf(overlayCanvas, state.previewBuf);
      ctx.drawImage(overlayCanvas, ox, oy, sw, sh);
    }

    // grid
    if (state.grid) {
      const gw = Math.max(1, Math.round(state.gridW || 16)), gh = Math.max(1, Math.round(state.gridH || 16));
      ctx.save();
      ctx.beginPath(); ctx.rect(ox, oy, sw, sh); ctx.clip();
      const gc = E.hexToRgba(state.gridColor || '#ffffff');
      ctx.strokeStyle = 'rgba(' + gc[0] + ',' + gc[1] + ',' + gc[2] + ',' + (state.gridAlpha == null ? 0.22 : state.gridAlpha) + ')';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let gx = gw; gx < W; gx += gw) { const px = Math.round(ox + gx * z) + 0.5; ctx.moveTo(px, oy); ctx.lineTo(px, oy + sh); }
      for (let gy = gh; gy < H; gy += gh) { const py = Math.round(oy + gy * z) + 0.5; ctx.moveTo(ox, py); ctx.lineTo(ox + sw, py); }
      ctx.stroke();
      ctx.restore();
    }

    // selection (marching ants drawn as boundary edges of the selection mask)
    if (state.selection) {
      ctx.save();
      ctx.beginPath(); ctx.rect(ox, oy, sw, sh); ctx.clip();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(0,0,0,0.9)';
      ctx.setLineDash([]);
      drawSelectionPath(ctx, state.selection, z, ox, oy);
      ctx.strokeStyle = '#ffffff';
      ctx.setLineDash([4, 4]);
      ctx.lineDashOffset = -state.ants;
      drawSelectionPath(ctx, state.selection, z, ox, oy);
      ctx.restore();
    }

    // contour triangle preview (pending click points)
    if (state.contour && state.contour.pts && state.contour.pts.length) {
      const pts = state.contour.pts;
      ctx.save();
      ctx.beginPath(); ctx.rect(ox, oy, sw, sh); ctx.clip();
      const scr = pts.map(function (p) { return [Math.round(ox + (p[0] + 0.5) * z), Math.round(oy + (p[1] + 0.5) * z)]; });
      if (state.hover.inside && pts.length < 3) scr.push([Math.round(ox + (state.hover.x + 0.5) * z), Math.round(oy + (state.hover.y + 0.5) * z)]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.setLineDash([]);
      ctx.beginPath();
      for (let i = 0; i < scr.length - 1; i++) { ctx.moveTo(scr[i][0], scr[i][1]); ctx.lineTo(scr[i + 1][0], scr[i + 1][1]); }
      if (scr.length > 2) { ctx.moveTo(scr[scr.length - 1][0], scr[scr.length - 1][1]); ctx.lineTo(scr[0][0], scr[0][1]); }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.setLineDash([4, 4]);
      ctx.lineDashOffset = -state.ants;
      ctx.beginPath();
      for (let i = 0; i < scr.length - 1; i++) { ctx.moveTo(scr[i][0], scr[i][1]); ctx.lineTo(scr[i + 1][0], scr[i + 1][1]); }
      if (scr.length > 2) { ctx.moveTo(scr[scr.length - 1][0], scr[scr.length - 1][1]); ctx.lineTo(scr[0][0], scr[0][1]); }
      ctx.stroke();
      ctx.setLineDash([]);
      pts.forEach(function (p) {
        const sx = Math.round(ox + (p[0] + 0.5) * z), sy = Math.round(oy + (p[1] + 0.5) * z);
        ctx.fillStyle = '#e1b85f'; ctx.fillRect(sx - 3, sy - 3, 6, 6);
        ctx.strokeStyle = '#000000'; ctx.strokeRect(sx - 3.5, sy - 3.5, 7, 7);
      });
      ctx.restore();
    }

    // sprite border
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1;
    ctx.strokeRect(ox - 0.5, oy - 0.5, sw + 1, sh + 1);

    // brush cursor outline
    const toolDef = TOOLS[state.tool];
    const brushish = ['pencil', 'eraser', 'spray', 'blur', 'jumble'].indexOf(state.tool) >= 0;
    if (brushish && state.hover.inside && !state.stroke && !keys.has(' ') && state.tool !== 'hand') {
      const bb = brushFootprintBounds();
      const bx = ox + (state.hover.x + bb.minX) * z, by = oy + (state.hover.y + bb.minY) * z;
      const bw = (bb.maxX - bb.minX + 1) * z, bh = (bb.maxY - bb.minY + 1) * z;
      ctx.save();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeRect(Math.round(bx) - 0.5, Math.round(by) - 0.5, Math.round(bw) + 1, Math.round(bh) + 1);
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.strokeRect(Math.round(bx) + 0.5, Math.round(by) + 0.5, Math.max(0, Math.round(bw) - 1), Math.max(0, Math.round(bh) - 1));
      ctx.restore();
    }

    drawPreviewPanel(df);
  }

  function drawPreviewPanel(df) {
    const canvas = $('preview-canvas');
    if (!canvas) return;
    const pctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const cw = 232, ch = 64;
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
      canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
    }
    pctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    pctx.imageSmoothingEnabled = false;
    pctx.fillStyle = currentTheme().canvasBg;
    pctx.fillRect(0, 0, cw, ch);
    if (!doc) return;
    const W = doc.width, H = doc.height;
    let k = Math.min((cw - 12) / W, (ch - 12) / H);
    if (k >= 1) k = Math.max(1, Math.floor(k)); else k = Math.max(0.05, k);
    const dw = W * k, dh = H * k, dx = Math.round((cw - dw) / 2), dy = Math.round((ch - dh) / 2);
    pctx.save();
    pctx.beginPath(); pctx.rect(dx, dy, dw, dh); pctx.clip();
    pctx.fillStyle = pctx.createPattern(checkerPattern, 'repeat');
    pctx.fillRect(dx, dy, dw, dh);
    pctx.restore();
    putBuf(tmpCanvas, getComposite(df));
    pctx.drawImage(tmpCanvas, dx, dy, dw, dh);
    pctx.strokeStyle = '#000'; pctx.lineWidth = 1;
    pctx.strokeRect(dx - 0.5, dy - 0.5, dw + 1, dh + 1);
  }

  function startAnts() {
    if (state.antsTimer) return;
    state.antsTimer = setInterval(function () {
      if (!state.selection) return;
      state.ants = (state.ants + 1) % 8;
      requestRender();
    }, ANIM_MS);
  }

  /* ================================================================== *
   *  Camera: fit, zoom, pan
   * ================================================================== */

  function fitView() {
    if (!doc || !state.viewW || !state.viewH) return;
    const W = doc.width, H = doc.height;
    const pad = 40;
    const availW = Math.max(32, state.viewW - pad), availH = Math.max(32, state.viewH - pad);
    let z;
    if (W <= availW && H <= availH) z = Math.max(1, Math.floor(Math.min(availW / W, availH / H)));
    else z = Math.max(0.125, Math.min(availW / W, availH / H));
    if (z > 64) z = 64;
    state.cam.zoom = z;
    state.cam.ox = Math.round((state.viewW - W * z) / 2);
    state.cam.oy = Math.round((state.viewH - H * z) / 2);
    updateStatus();
    requestRender();
  }

  function zoomAt(px, py, newZoom) {
    newZoom = clamp(newZoom, 0.125, 64);
    const c = state.cam;
    const sx = (px - c.ox) / c.zoom, sy = (py - c.oy) / c.zoom;
    c.zoom = newZoom;
    c.ox = px - sx * newZoom;
    c.oy = py - sy * newZoom;
    updateStatus();
    requestRender();
  }

  function zoomStep(dir) {
    const z = state.cam.zoom;
    let next = z;
    if (dir > 0) { for (let i = 0; i < ZOOM_STEPS.length; i++) if (ZOOM_STEPS[i] > z + 1e-6) { next = ZOOM_STEPS[i]; break; } }
    else { for (let i = ZOOM_STEPS.length - 1; i >= 0; i--) if (ZOOM_STEPS[i] < z - 1e-6) { next = ZOOM_STEPS[i]; break; } }
    if (next === z) next = clamp(dir > 0 ? z * 1.5 : z / 1.5, 0.125, 64);
    zoomAt(state.viewW / 2, state.viewH / 2, next);
  }

  function zoom100() {
    zoomAt(state.viewW / 2, state.viewH / 2, 1);
    state.cam.ox = Math.round((state.viewW - doc.width) / 2);
    state.cam.oy = Math.round((state.viewH - doc.height) / 2);
    updateStatus(); requestRender();
  }

  /* ================================================================== *
   *  Cursors (theme cursors rendered as CSS cursors)
   * ================================================================== */

  const cursorCache = {};
  const CURSOR_DEFS = {
    crosshair: ['cursor_crosshair', 7, 7],
    hand: ['cursor_hand', 5, 3],
    move: ['cursor_move', 1, 1],
    eyedropper: ['cursor_eyedropper', 1, 15],
    zoom: ['cursor_magnifier', 5, 5]
  };
  function makeCursorCss(defName) {
    if (cursorCache[defName]) return cursorCache[defName];
    const def = CURSOR_DEFS[defName] || CURSOR_DEFS.crosshair;
    const s = SKIN[def[0]];
    const sheet = new Image();
    sheet.src = 'assets/skin/icons.png';
    cursorCache[defName] = 'url(assets/skin/icons.png) ' + (-s[0] * 2 + def[1] * 2) + ' ' + (-s[1] * 2 + def[2] * 2) + ', ' + (defName === 'hand' ? 'grab' : defName === 'move' ? 'move' : 'crosshair');
    return cursorCache[defName];
  }

  function refreshCursor() {
    if (!view) return;
    let c = 'crosshair';
    if (state.stroke && state.stroke.type === 'pan') c = 'grabbing';
    else if (keys.has(' ')) c = 'grab';
    else if (state.tool === 'hand') c = 'grab';
    else if (state.tool === 'move') c = 'move';
    else if (state.tool === 'eyedropper') c = 'copy';
    else if (state.tool === 'zoom') c = 'zoom-in';
    else if (['paint_bucket', 'gradient', 'line', 'rectangle', 'ellipse', 'rectangular_marquee', 'elliptical_marquee', 'lasso', 'magic_wand'].indexOf(state.tool) >= 0) c = 'crosshair';
    view.style.cursor = c;
  }

  /* ================================================================== *
   *  Viewport helpers & pointer input
   * ================================================================== */

  const keys = new Set();

  function viewportPos(ev) {
    const r = view.getBoundingClientRect();
    return { px: ev.clientX - r.left, py: ev.clientY - r.top };
  }
  function toSprite(px, py) {
    return { x: Math.floor((px - state.cam.ox) / state.cam.zoom), y: Math.floor((py - state.cam.oy) / state.cam.zoom) };
  }
  function inBounds(x, y) { return x >= 0 && y >= 0 && x < doc.width && y < doc.height; }
  function intersectBounds(b, W, H) {
    const x0 = Math.max(0, b.x), y0 = Math.max(0, b.y);
    const x1 = Math.min(W, b.x + b.w), y1 = Math.min(H, b.y + b.h);
    return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
  }

  function pickColor(x, y, target) {
    if (!inBounds(x, y)) return;
    const buf = getComposite(displayFrame());
    const i = (y * buf.w + x) * 4;
    setColor(target, [buf.data[i], buf.data[i + 1], buf.data[i + 2], buf.data[i + 3]]);
  }

  function afterEdit() {
    updateTimelineThumbs();
    updateStatus();
    requestRender();
  }

  function finishFullCel(full, layerId, frameIndex) {
    const cropped = E.cropCel(full);
    if (cropped) doc.frames[frameIndex].cels[layerId] = cropped;
    else delete doc.frames[frameIndex].cels[layerId];
  }

  /* ---------------------------- Freehand tools ---------------------------- */

  function sprayAt(cel, cx, cy, color, size, intensity) {
    const r = Math.max(1, size / 2 + 0.5);
    const count = clamp(Math.round(intensity * (1 + size / 8)), 1, 200);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * r;
      E.paintPixel(cel, Math.round(cx + Math.cos(a) * d), Math.round(cy + Math.sin(a) * d), color, false);
    }
  }

  function blurAt(cel, cx, cy, size) {
    const W = cel.w, H = cel.h, d = cel.data;
    const r = Math.max(1, Math.floor(size / 2));
    const x0 = Math.max(0, cx - r), x1 = Math.min(W - 1, cx + r);
    const y0 = Math.max(0, cy - r), y1 = Math.min(H - 1, cy + r);
    const bx0 = Math.max(0, x0 - 1), by0 = Math.max(0, y0 - 1);
    const bx1 = Math.min(W - 1, x1 + 1), by1 = Math.min(H - 1, y1 + 1);
    const bw = bx1 - bx0 + 1, bh = by1 - by0 + 1;
    const snap = new Uint8ClampedArray(bw * bh * 4);
    for (let y = 0; y < bh; y++) {
      const src = ((by0 + y) * W + bx0) * 4;
      snap.set(d.subarray(src, src + bw * 4), y * bw * 4);
    }
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        let sr = 0, sg = 0, sb = 0, sa = 0;
        for (let oy = -1; oy <= 1; oy++) {
          const ny = clamp(y + oy, 0, H - 1);
          for (let ox = -1; ox <= 1; ox++) {
            const nx = clamp(x + ox, 0, W - 1);
            const si = ((ny - by0) * bw + (nx - bx0)) * 4;
            const a = snap[si + 3] / 255;
            sr += snap[si] * a; sg += snap[si + 1] * a; sb += snap[si + 2] * a; sa += a;
          }
        }
        const di = (y * W + x) * 4;
        const aa = sa / 9;
        if (aa > 0.001) { d[di] = sr / sa; d[di + 1] = sg / sa; d[di + 2] = sb / sa; d[di + 3] = aa * 255; }
        else { d[di] = 0; d[di + 1] = 0; d[di + 2] = 0; d[di + 3] = 0; }
      }
    }
  }

  function jumbleAt(cel, cx, cy, size) {
    const W = cel.w, H = cel.h, d = cel.data;
    const r = Math.max(1, Math.floor(size / 2));
    const x0 = Math.max(0, cx - r), x1 = Math.min(W - 1, cx + r);
    const y0 = Math.max(0, cy - r), y1 = Math.min(H - 1, cy + r);
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    if (w < 2 && h < 2) return;
    const cells = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = (y * W + x) * 4;
      cells.push([d[i], d[i + 1], d[i + 2], d[i + 3]]);
    }
    for (let i = cells.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = cells[i]; cells[i] = cells[j]; cells[j] = t;
    }
    let k = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = (y * W + x) * 4, c = cells[k++];
      d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = c[3];
    }
  }

  function selectionContains(x, y) {
    return !!(state.selection && x >= 0 && y >= 0 && x < doc.width && y < doc.height &&
      state.selection.mask[y * doc.width + x]);
  }

  function restoreMaskedRegion(s, x0, y0, x1, y1) {
    if (!s.selMask || !s.base) return;
    const W = s.cel.w, H = s.cel.h, d = s.cel.data, base = s.base, mask = s.selMask;
    const r = Math.ceil(state.brush.size / 2) + 3;
    const ax = Math.max(0, Math.floor(Math.min(x0, x1) - r));
    const ay = Math.max(0, Math.floor(Math.min(y0, y1) - r));
    const bx = Math.min(W - 1, Math.ceil(Math.max(x0, x1) + r));
    const by = Math.min(H - 1, Math.ceil(Math.max(y0, y1) + r));
    for (let y = ay; y <= by; y++) {
      const row = y * W;
      for (let x = ax; x <= bx; x++) {
        const gi = row + x;
        if (!mask[gi]) continue;
        const o = gi * 4;
        d[o] = base[o]; d[o + 1] = base[o + 1]; d[o + 2] = base[o + 2]; d[o + 3] = base[o + 3];
      }
    }
  }

  function beginFreehand(tool, sp, color) {
    const layer = requireLayer();
    if (!layer) return null;
    const label = tool === 'spray' ? 'Spray' : tool === 'eraser' ? 'Eraser' : tool === 'blur' ? 'Blur' : tool === 'jumble' ? 'Jumble' : 'Pencil';
    state.history.snapshot(doc, label);
    const cel = E.ensureFullCel(doc, layer.id, state.frame);
    const sel = state.selection;
    const s = {
      type: 'freehand', tool: tool, color: color, cel: cel, layerId: layer.id, frame: state.frame,
      lastX: sp.x, lastY: sp.y, moved: false, pp: null, base: null, selMask: null
    };
    if (tool === 'pencil' && state.pixelPerfect && state.brush.size === 1 && state.brush.shape === 'circle') {
      s.pp = [];
      s.base = new Uint8ClampedArray(cel.data);
    }
    if (sel) {
      s.selMask = sel.mask;
      if (!s.base) s.base = new Uint8ClampedArray(cel.data);
    }
    freehandPoint(s, sp.x, sp.y, true);
    restoreMaskedRegion(s, sp.x, sp.y, sp.x, sp.y);
    return s;
  }

  function freehandPoint(s, x, y, first) {
    const cel = s.cel, size = state.brush.size, shape = state.brush.shape;
    if (s.tool === 'pencil' && s.pp) {
      const d = cel.data, W = cel.w;
      if (s.pp.length === 0) {
        E.paintPixel(cel, x, y, s.color, false);
        s.pp.push([x, y]); s.moved = true; return;
      }
      const last = s.pp[s.pp.length - 1];
      if (last[0] === x && last[1] === y) return;
      const adx = Math.abs(x - last[0]), ady = Math.abs(y - last[1]);
      if (adx > 1 || ady > 1) {
        const pts = E.linePixels(last[0], last[1], x, y);
        for (let i = 1; i < pts.length; i++) E.paintPixel(cel, pts[i][0], pts[i][1], s.color, false);
        s.pp = [[x, y]]; s.moved = true; return;
      }
      if (s.pp.length >= 2) {
        const prev = s.pp[s.pp.length - 2];
        if (Math.abs(x - prev[0]) === 1 && Math.abs(y - prev[1]) === 1) {
          // remove the L-shaped corner pixel to keep the stroke pixel-perfect
          if (last[0] >= 0 && last[1] >= 0 && last[0] < W && last[1] < cel.h) {
            const li = (last[1] * W + last[0]) * 4;
            d[li] = s.base[li]; d[li + 1] = s.base[li + 1]; d[li + 2] = s.base[li + 2]; d[li + 3] = s.base[li + 3];
          }
          s.pp.pop();
        }
      }
      E.paintPixel(cel, x, y, s.color, false);
      s.pp.push([x, y]);
      if (s.pp.length > 3) s.pp.shift();
      s.moved = true;
      return;
    }
    if (s.tool === 'pencil') {
      if (first) E.stamp(cel, x, y, s.color, size, shape, false);
      else E.drawLine(cel, s.lastX, s.lastY, x, y, s.color, size, shape, false);
    } else if (s.tool === 'eraser') {
      if (first) E.stamp(cel, x, y, null, size, shape, true);
      else E.drawLine(cel, s.lastX, s.lastY, x, y, null, size, shape, true);
    } else if (s.tool === 'spray') {
      if (first) sprayAt(cel, x, y, s.color, size, state.opts.sprayIntensity);
      else {
        const pts = E.linePixels(s.lastX, s.lastY, x, y);
        for (let i = 1; i < pts.length; i++) sprayAt(cel, pts[i][0], pts[i][1], s.color, size, state.opts.sprayIntensity);
      }
    } else if (s.tool === 'blur') {
      const pts = E.linePixels(s.lastX, s.lastY, x, y);
      for (let i = first ? 0 : 1; i < pts.length; i++) blurAt(cel, pts[i][0], pts[i][1], size);
    } else if (s.tool === 'jumble') {
      const pts = E.linePixels(s.lastX, s.lastY, x, y);
      for (let i = first ? 0 : 1; i < pts.length; i++) jumbleAt(cel, pts[i][0], pts[i][1], size);
    }
    s.lastX = x; s.lastY = y; s.moved = true;
  }

  function freehandMoveTo(s, x, y) {
    if (x === s.lastX && y === s.lastY && s.tool !== 'pencil') return;
    if (s.tool === 'pencil' && s.pp && s.pp.length) {
      const l = s.pp[s.pp.length - 1];
      if (l[0] === x && l[1] === y) return;
    }
    const px = (s.pp && s.pp.length) ? s.pp[s.pp.length - 1][0] : s.lastX;
    const py = (s.pp && s.pp.length) ? s.pp[s.pp.length - 1][1] : s.lastY;
    freehandPoint(s, x, y, false);
    if (!(s.tool === 'pencil' && s.pp)) { s.lastX = x; s.lastY = y; }
    restoreMaskedRegion(s, px, py, x, y);
  }

  /* ------------------------------ Shape tools ------------------------------ */

  function beginShape(tool, sp, color) {
    const layer = requireLayer();
    if (!layer) return null;
    const labels = { line: 'Line', rectangle: 'Rectangle', rectangle_filled: 'Filled Rectangle', ellipse: 'Ellipse', ellipse_filled: 'Filled Ellipse' };
    state.history.snapshot(doc, labels[tool] || 'Shape');
    const cel = E.ensureFullCel(doc, layer.id, state.frame);
    const s = {
      type: 'shape', tool: tool, color: color, cel: cel, layerId: layer.id, frame: state.frame,
      startX: sp.x, startY: sp.y, curX: sp.x, curY: sp.y, shift: false,
      preview: E.newBuf(doc.width, doc.height)
    };
    state.previewBuf = s.preview;
    rebuildShapePreview(s);
    return s;
  }

  function rebuildShapePreview(s) {
    const pv = s.preview;
    pv.data.fill(0);
    let ex = s.curX, ey = s.curY;
    const dx = ex - s.startX, dy = ey - s.startY;
    const isRect = s.tool === 'rectangle' || s.tool === 'rectangle_filled';
    const isEllipse = s.tool === 'ellipse' || s.tool === 'ellipse_filled';
    if (s.tool === 'line' && s.shift) {
      const adx = Math.abs(dx), ady = Math.abs(dy);
      if (adx > ady * 2) ey = s.startY;
      else if (ady > adx * 2) ex = s.startX;
      else { const m = Math.round((adx + ady) / 2); ex = s.startX + (dx < 0 ? -m : m); ey = s.startY + (dy < 0 ? -m : m); }
    } else if ((isRect || isEllipse) && s.shift) {
      const m = Math.max(Math.abs(dx), Math.abs(dy));
      ex = s.startX + (dx < 0 ? -m : m); ey = s.startY + (dy < 0 ? -m : m);
    }
    const size = state.brush.size, shape = state.brush.shape;
    const fill = (s.tool === 'rectangle_filled' || s.tool === 'ellipse_filled') ? true : state.opts.shapeFill;
    if (s.tool === 'line') E.drawLine(pv, s.startX, s.startY, ex, ey, s.color, size, shape, false);
    else if (isRect) E.drawRect(pv, s.startX, s.startY, ex, ey, s.color, size, shape, false, fill);
    else E.drawEllipse(pv, s.startX, s.startY, ex, ey, s.color, size, shape, false, fill);
    const sel = state.selection;
    if (sel) {
      const mask = sel.mask, d = pv.data;
      for (let i = 0; i < mask.length; i++) {
        if (!mask[i]) continue;
        const o = i * 4;
        d[o] = 0; d[o + 1] = 0; d[o + 2] = 0; d[o + 3] = 0;
      }
    }
  }

  function beginGradient(sp, color) {
    const layer = requireLayer();
    if (!layer) return null;
    state.history.snapshot(doc, 'Gradient');
    const cel = E.ensureFullCel(doc, layer.id, state.frame);
    return {
      type: 'gradient', cel: cel, layerId: layer.id, frame: state.frame, color: color,
      base: new Uint8ClampedArray(cel.data), startX: sp.x, startY: sp.y, curX: sp.x, curY: sp.y
    };
  }

  function updateGradient(s, x, y, shift) {
    s.curX = x; s.curY = y;
    let dx = x - s.startX, dy = y - s.startY;
    if (shift) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
    const len2 = dx * dx + dy * dy;
    const c1 = s.color, c2 = state.bg;
    const W = s.cel.w, H = s.cel.h;
    s.cel.data.set(s.base);
    const radial = state.opts.gradientType === 'radial';
    const maxR = Math.sqrt(len2) || 1;
    const selMask = state.selection ? state.selection.mask : null;
    for (let py = 0; py < H; py++) {
      for (let px = 0; px < W; px++) {
        if (selMask && selMask[py * W + px]) continue;
        const vx = px - s.startX, vy = py - s.startY;
        let t;
        if (len2 === 0) t = 0;
        else if (radial) t = Math.sqrt(vx * vx + vy * vy) / maxR;
        else t = (vx * dx + vy * dy) / len2;
        t = clamp(t, 0, 1);
        E.paintPixel(s.cel, px, py, [
          c1[0] + (c2[0] - c1[0]) * t, c1[1] + (c2[1] - c1[1]) * t,
          c1[2] + (c2[2] - c1[2]) * t, c1[3] + (c2[3] - c1[3]) * t
        ], false);
      }
    }
  }

  /* ------------------------------ Paint bucket ------------------------------ */

  function doBucket(sp, color) {
    const layer = requireLayer();
    if (!layer) return;
    state.history.snapshot(doc, 'Paint Bucket');
    const full = E.ensureFullCel(doc, layer.id, state.frame);
    const sel = state.selection;
    const before = sel ? new Uint8ClampedArray(full.data) : null;
    const count = E.floodFill(full, sp.x, sp.y, color, { tolerance: state.opts.bucketTolerance, contiguous: state.opts.bucketContiguous });
    if (before) {
      const mask = sel.mask;
      for (let i = 0; i < mask.length; i++) {
        if (!mask[i]) continue;
        const o = i * 4;
        full.data[o] = before[o]; full.data[o + 1] = before[o + 1]; full.data[o + 2] = before[o + 2]; full.data[o + 3] = before[o + 3];
      }
    }
    if (!count) { state.history.undoStack.pop(); return; }
    finishFullCel(full, layer.id, state.frame);
    invalidate(); markDirty(); afterEdit();
  }

  /* ------------------------------ Selection tools ------------------------------ */

  function selMode(ev) {
    if (ev.shiftKey) return 'add';
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return 'sub';
    return 'replace';
  }
  function combineSelection(base, add, mode) {
    if (mode === 'replace') return add || null;
    if (!base) return mode === 'add' ? (add || null) : null;
    const W = doc.width, H = doc.height;
    const mask = new Uint8Array(W * H);
    for (let i = 0; i < mask.length; i++) {
      const b = base.mask[i] ? 1 : 0;
      const a = add && add.mask[i] ? 1 : 0;
      mask[i] = mode === 'add' ? (b | a) : (b & (1 - a));
    }
    return E.makeSelection(W, H, mask);
  }

  function beginMarquee(tool, sp, ev) {
    return {
      type: tool === 'rectangular_marquee' ? 'select-rect' : 'select-ellipse',
      startX: clamp(sp.x, 0, doc.width - 1), startY: clamp(sp.y, 0, doc.height - 1),
      curX: sp.x, curY: sp.y, mode: selMode(ev), base: state.selection, moved: false
    };
  }
  function updateMarquee(s, sp) {
    if (sp.x !== s.startX || sp.y !== s.startY) s.moved = true;
    s.curX = sp.x; s.curY = sp.y;
    const shape = s.type === 'select-rect'
      ? E.selectRect(doc.width, doc.height, s.startX, s.startY, sp.x, sp.y)
      : E.selectEllipse(doc.width, doc.height, s.startX, s.startY, sp.x, sp.y);
    state.selection = combineSelection(s.base, shape, s.mode);
    requestRender();
  }

  function beginLasso(sp, ev) {
    const x = clamp(sp.x, 0, doc.width - 1), y = clamp(sp.y, 0, doc.height - 1);
    return { type: 'lasso', pts: [[x, y]], mode: selMode(ev), base: state.selection, moved: false };
  }
  function addLassoPoint(s, sp) {
    const x = clamp(sp.x, 0, doc.width - 1), y = clamp(sp.y, 0, doc.height - 1);
    const last = s.pts[s.pts.length - 1];
    if (last[0] === x && last[1] === y) return;
    const dx = x - last[0], dy = y - last[1];
    const steps = Math.max(Math.abs(dx), Math.abs(dy));
    for (let i = 1; i <= steps; i++) s.pts.push([Math.round(last[0] + dx * i / steps), Math.round(last[1] + dy * i / steps)]);
    s.moved = true;
    if (s.pts.length >= 3) {
      const poly = E.selectPolygon(doc.width, doc.height, s.pts);
      state.selection = combineSelection(s.base, poly, s.mode);
      requestRender();
    }
  }

  function beginContourFree(sp, ev) {
    const x = clamp(sp.x, 0, doc.width - 1), y = clamp(sp.y, 0, doc.height - 1);
    return { type: 'contour-free', pts: [[x, y]], mode: selMode(ev), base: state.selection, moved: false };
  }

  function contourClick(sp, ev) {
    if (ev.button === 2) { state.contour = null; requestRender(); return; }
    const x = clamp(sp.x, 0, doc.width - 1), y = clamp(sp.y, 0, doc.height - 1);
    if (!state.contour) state.contour = { pts: [], mode: selMode(ev), base: state.selection };
    const c = state.contour;
    const last = c.pts[c.pts.length - 1];
    if (last && last[0] === x && last[1] === y) return;
    c.pts.push([x, y]);
    if (c.pts.length >= 3) {
      const poly = E.selectPolygon(doc.width, doc.height, c.pts.slice(0, 3));
      state.selection = combineSelection(c.base, poly, c.mode);
      state.contour = null;
      refreshMenus();
      updateStatus();
    }
    requestRender();
  }

  function doMagicWand(sp, ev) {
    if (!inBounds(sp.x, sp.y)) return;
    const layer = requireLayer();
    if (!layer) return;
    const W = doc.width, H = doc.height;
    const buf = E.newBuf(W, H);
    const cel = E.getCel(doc, layer.id, state.frame);
    if (cel) E.renderCel(buf, { x: cel.x, y: cel.y, w: cel.w, h: cel.h, data: cel.data }, 255, 0);
    const sel = E.floodSelection(W, H, buf, sp.x, sp.y, state.opts.wandTolerance, state.opts.wandContiguous);
    state.selection = combineSelection(state.selection, sel, selMode(ev));
    requestRender();
    updateStatus();
  }

  /* ------------------------------ Move tool ------------------------------ */

  function extractFloating(full, bounds, mask) {
    const W = full.w;
    const floating = E.newBuf(bounds.w, bounds.h);
    for (let y = 0; y < bounds.h; y++) {
      for (let x = 0; x < bounds.w; x++) {
        const gi = (bounds.y + y) * W + (bounds.x + x);
        if (mask && !mask[gi]) continue;
        const si = gi * 4, di = (y * bounds.w + x) * 4;
        floating.data[di] = full.data[si]; floating.data[di + 1] = full.data[si + 1];
        floating.data[di + 2] = full.data[si + 2]; floating.data[di + 3] = full.data[si + 3];
        full.data[si] = 0; full.data[si + 1] = 0; full.data[si + 2] = 0; full.data[si + 3] = 0;
      }
    }
    return floating;
  }

  function blitFloating(full, s, dx, dy) {
    const fw = s.bounds.w, fh = s.bounds.h, fd = s.floating.data;
    for (let y = 0; y < fh; y++) {
      for (let x = 0; x < fw; x++) {
        const si = (y * fw + x) * 4;
        const a = fd[si + 3];
        if (!a) continue;
        E.paintPixel(full, s.bounds.x + x + dx, s.bounds.y + y + dy, [fd[si], fd[si + 1], fd[si + 2], a], false);
      }
    }
  }

  function beginMove(sp) {
    const layer = requireLayer();
    if (!layer) return null;
    const W = doc.width, H = doc.height;
    const existing = E.getCel(doc, layer.id, state.frame);
    if (!existing && !state.selection) return null;
    state.history.snapshot(doc, 'Move');
    const full = E.ensureFullCel(doc, layer.id, state.frame);
    const sel = state.selection;
    const bounds = sel ? intersectBounds(sel.bounds, W, H) : { x: 0, y: 0, w: W, h: H };
    if (bounds.w <= 0 || bounds.h <= 0) { state.history.undoStack.pop(); return null; }
    const floating = extractFloating(full, bounds, sel ? sel.mask : null);
    return {
      type: 'move', full: full, baseData: new Uint8ClampedArray(full.data), floating: floating,
      bounds: bounds, origSelection: sel, startX: sp.x, startY: sp.y, dx: 0, dy: 0, moved: false,
      layerId: layer.id, frame: state.frame
    };
  }

  function updateMove(s, sp, shift) {
    let dx = sp.x - s.startX, dy = sp.y - s.startY;
    if (shift) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
    if (dx === s.dx && dy === s.dy && s.rendered) return;
    s.dx = dx; s.dy = dy; s.rendered = true;
    if (dx !== 0 || dy !== 0) s.moved = true;
    s.full.data.set(s.baseData);
    blitFloating(s.full, s, dx, dy);
    if (s.origSelection) state.selection = E.translateSelection(s.origSelection, dx, dy, doc.width, doc.height);
    invalidate();
    requestRender();
  }

  function nudgeActive(dx, dy) {
    const layer = requireLayer();
    if (!layer) return;
    const W = doc.width, H = doc.height;
    const existing = E.getCel(doc, layer.id, state.frame);
    if (!existing) return;
    state.history.snapshot(doc, 'Move');
    const full = E.ensureFullCel(doc, layer.id, state.frame);
    const sel = state.selection;
    const bounds = sel ? intersectBounds(sel.bounds, W, H) : { x: 0, y: 0, w: W, h: H };
    if (bounds.w <= 0 || bounds.h <= 0) { state.history.undoStack.pop(); return; }
    const floating = extractFloating(full, bounds, sel ? sel.mask : null);
    blitFloating(full, { bounds: bounds, floating: floating }, dx, dy);
    if (sel) state.selection = E.translateSelection(sel, dx, dy, W, H);
    finishFullCel(full, layer.id, state.frame);
    invalidate(); markDirty(); afterEdit();
  }

  /* ------------------------------ Clipboard ------------------------------ */

  function copySelection(silent) {
    const buf = getComposite(state.frame);
    const sel = state.selection;
    let out;
    if (sel) {
      const b = intersectBounds(sel.bounds, doc.width, doc.height);
      if (b.w <= 0 || b.h <= 0) return null;
      out = { w: b.w, h: b.h, data: new Uint8ClampedArray(b.w * b.h * 4) };
      for (let y = 0; y < b.h; y++) {
        for (let x = 0; x < b.w; x++) {
          const gi = (b.y + y) * doc.width + (b.x + x);
          if (!sel.mask[gi]) continue;
          const si = gi * 4, di = (y * b.w + x) * 4;
          out.data[di] = buf.data[si]; out.data[di + 1] = buf.data[si + 1];
          out.data[di + 2] = buf.data[si + 2]; out.data[di + 3] = buf.data[si + 3];
        }
      }
    } else {
      out = { w: buf.w, h: buf.h, data: new Uint8ClampedArray(buf.data) };
    }
    state.clipboard = out;
    try {
      if (navigator.clipboard && window.ClipboardItem) {
        const c = document.createElement('canvas'); c.width = out.w; c.height = out.h;
        c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(out.data), out.w, out.h), 0, 0);
        c.toBlob(function (blob) {
          if (blob && navigator.clipboard.write) navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]).catch(function () {});
        });
      }
    } catch (e) { /* system clipboard is optional */ }
    if (!silent) toast('Copied ' + out.w + '×' + out.h + ' px', 'ok');
    return out;
  }

  function pasteClipboard(cb) {
    const layer = requireLayer();
    if (!layer || !cb) return;
    state.history.snapshot(doc, 'Paste');
    const W = doc.width, H = doc.height;
    const full = E.ensureFullCel(doc, layer.id, state.frame);
    let px = state.selection ? state.selection.bounds.x : Math.round((W - cb.w) / 2);
    let py = state.selection ? state.selection.bounds.y : Math.round((H - cb.h) / 2);
    px = Math.round(px); py = Math.round(py);
    for (let y = 0; y < cb.h; y++) {
      for (let x = 0; x < cb.w; x++) {
        const si = (y * cb.w + x) * 4, a = cb.data[si + 3];
        if (!a) continue;
        E.paintPixel(full, px + x, py + y, [cb.data[si], cb.data[si + 1], cb.data[si + 2], a], false);
      }
    }
    finishFullCel(full, layer.id, state.frame);
    state.selection = E.selectRect(W, H, px, py, px + cb.w - 1, py + cb.h - 1);
    invalidate(); markDirty(); afterEdit();
    toast('Pasted', 'ok');
  }

  function pasteAction() {
    if (state.clipboard) { pasteClipboard(state.clipboard); return; }
    if (navigator.clipboard && navigator.clipboard.read) {
      navigator.clipboard.read().then(function (items) {
        for (const item of items) {
          const type = item.types.find(function (t) { return t.indexOf('image/') === 0; });
          if (!type) continue;
          return item.getType(type).then(createImageBitmap).then(function (bmp) {
            const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
            const cc = c.getContext('2d'); cc.drawImage(bmp, 0, 0);
            const id = cc.getImageData(0, 0, bmp.width, bmp.height);
            pasteClipboard({ w: id.width, h: id.height, data: new Uint8ClampedArray(id.data.buffer) });
            return true;
          });
        }
        toast('Clipboard has no image', 'error');
      }).catch(function () { toast('Clipboard is empty — press Ctrl+C first', 'error'); });
    } else toast('Clipboard is empty — press Ctrl+C first', 'error');
  }

  function clearSelectionContent() {
    const layer = requireLayer();
    if (!layer) return;
    const existing = E.getCel(doc, layer.id, state.frame);
    if (!existing) return;
    state.history.snapshot(doc, 'Clear');
    const full = E.ensureFullCel(doc, layer.id, state.frame);
    const sel = state.selection;
    if (sel) {
      for (let i = 0; i < sel.mask.length; i++) {
        if (!sel.mask[i]) continue;
        const o = i * 4;
        full.data[o] = 0; full.data[o + 1] = 0; full.data[o + 2] = 0; full.data[o + 3] = 0;
      }
    } else full.data.fill(0);
    finishFullCel(full, layer.id, state.frame);
    invalidate(); markDirty(); afterEdit();
  }

  function cutAction() {
    const cb = copySelection(true);
    if (cb) { clearSelectionContent(); toast('Cut ' + cb.w + '×' + cb.h + ' px', 'ok'); }
  }

  /* ------------------------------ Pointer handlers ------------------------------ */

  function startPan(ev, p) {
    state.stroke = { type: 'pan', startPx: p.px, startPy: p.py, ox: state.cam.ox, oy: state.cam.oy, pointerId: ev.pointerId };
    try { view.setPointerCapture(ev.pointerId); } catch (e) {}
    refreshCursor();
    requestRender();
  }

  function onPointerDown(ev) {
    if (!doc) return;
    closeCtxMenu();
    try { view.focus({ preventScroll: true }); } catch (e) {}
    const p = viewportPos(ev);
    const sp = toSprite(p.px, p.py);
    state.hover = { x: sp.x, y: sp.y, inside: inBounds(sp.x, sp.y) };
    if (state.playing) stopPlayback();

    if (ev.button === 1 || keys.has(' ') || state.tool === 'hand') {
      ev.preventDefault();
      startPan(ev, p);
      return;
    }
    const btn = ev.button;
    if (btn !== 0 && btn !== 2) return;
    const isRight = btn === 2;

    if (state.tool === 'zoom') {
      ev.preventDefault();
      const factor = (isRight || ev.altKey) ? 1 / 1.5 : 1.5;
      zoomAt(p.px, p.py, state.cam.zoom * factor);
      return;
    }
    if (state.tool === 'eyedropper' || ev.altKey) {
      ev.preventDefault();
      pickColor(sp.x, sp.y, isRight ? 'bg' : 'fg');
      return;
    }
    if (!inBounds(sp.x, sp.y)) return;
    ev.preventDefault();

    const color = isRight ? state.bg : state.fg;
    let s = null;
    const moveInsideTools = ['pencil', 'eraser', 'spray', 'blur', 'jumble', 'paint_bucket', 'gradient', 'line', 'rectangle', 'rectangle_filled', 'ellipse', 'ellipse_filled'];
    if (selectionContains(sp.x, sp.y) && moveInsideTools.indexOf(state.tool) >= 0) {
      const ms = beginMove(sp);
      if (ms) {
        state.stroke = ms;
        try { view.setPointerCapture(ev.pointerId); } catch (e) {}
        refreshCursor();
        requestRender();
        return;
      }
    }
    switch (state.tool) {
      case 'pencil': case 'eraser': case 'spray': case 'blur': case 'jumble':
        s = beginFreehand(state.tool, sp, color); break;
      case 'paint_bucket':
        doBucket(sp, color); break;
      case 'gradient':
        s = beginGradient(sp, color); updateGradient(s, sp.x, sp.y, ev.shiftKey); invalidate(); break;
      case 'line': case 'rectangle': case 'rectangle_filled': case 'ellipse': case 'ellipse_filled':
        s = beginShape(state.tool, sp, color); break;
      case 'rectangular_marquee': case 'elliptical_marquee':
        s = beginMarquee(state.tool, sp, ev); break;
      case 'lasso':
        s = beginLasso(sp, ev); break;
      case 'contour':
        if (state.opts.contourMode === 'triangle') { contourClick(sp, ev); return; }
        s = beginContourFree(sp, ev); break;
      case 'magic_wand':
        doMagicWand(sp, ev); break;
      case 'move':
        s = beginMove(sp); break;
      default: return;
    }
    if (s) {
      state.stroke = s;
      try { view.setPointerCapture(ev.pointerId); } catch (e) {}
      refreshCursor();
    }
    requestRender();
  }

  function onPointerMove(ev) {
    if (!doc) return;
    const p = viewportPos(ev);
    const sp = toSprite(p.px, p.py);
    state.hover = { x: sp.x, y: sp.y, inside: inBounds(sp.x, sp.y) };
    const s = state.stroke;
    if (!s) { updateStatus(); requestRender(); return; }
    switch (s.type) {
      case 'pan':
        state.cam.ox = s.ox + (p.px - s.startPx);
        state.cam.oy = s.oy + (p.py - s.startPy);
        requestRender();
        break;
      case 'freehand': {
        const list = ev.getCoalescedEvents ? ev.getCoalescedEvents() : null;
        if (list && list.length > 1) {
          for (let i = 0; i < list.length; i++) {
            const q = viewportPos(list[i]); const qp = toSprite(q.px, q.py);
            freehandMoveTo(s, qp.x, qp.y);
          }
        } else freehandMoveTo(s, sp.x, sp.y);
        invalidate(); requestRender();
        break;
      }
      case 'shape':
        s.curX = sp.x; s.curY = sp.y; s.shift = ev.shiftKey;
        rebuildShapePreview(s); requestRender();
        break;
      case 'gradient':
        updateGradient(s, sp.x, sp.y, ev.shiftKey); invalidate(); requestRender();
        break;
      case 'select-rect': case 'select-ellipse':
        updateMarquee(s, sp); break;
      case 'lasso': case 'contour-free':
        addLassoPoint(s, sp); break;
      case 'move':
        updateMove(s, sp, ev.shiftKey); break;
    }
    if (state.contour) requestRender();
    updateStatus();
  }

  function onPointerUp(ev) {
    const s = state.stroke;
    if (!s) return;
    state.stroke = null;
    try { view.releasePointerCapture(ev.pointerId); } catch (e) {}
    invalidate();
    switch (s.type) {
      case 'freehand':
      case 'gradient':
        finishFullCel(s.cel, s.layerId, s.frame);
        markDirty();
        afterEdit();
        break;
      case 'shape': {
        const pvCel = { x: 0, y: 0, w: doc.width, h: doc.height, data: s.preview.data };
        E.renderCel(s.cel, pvCel, 255, 0);
        state.previewBuf = null;
        finishFullCel(s.cel, s.layerId, s.frame);
        invalidate(); markDirty(); afterEdit();
        break;
      }
      case 'select-rect': case 'select-ellipse': case 'lasso': case 'contour-free': {
        if (!s.moved && s.mode === 'replace') state.selection = null;
        requestRender(); updateStatus();
        break;
      }
      case 'move': {
        if (!s.moved) {
          s.full.data.set(s.baseData);
          blitFloating(s.full, s, 0, 0);
          if (state.history.undoStack.length && state.history.undoStack[state.history.undoStack.length - 1].label === 'Move') state.history.undoStack.pop();
        }
        finishFullCel(s.full, s.layerId, s.frame);
        invalidate();
        if (s.moved) markDirty();
        afterEdit();
        break;
      }
      default: break;
    }
    refreshCursor();
    requestRender();
  }

  function onWheel(ev) {
    if (!doc) return;
    ev.preventDefault();
    const p = viewportPos(ev);
    const factor = ev.deltaY < 0 ? 1.2 : 1 / 1.2;
    zoomAt(p.px, p.py, state.cam.zoom * factor);
  }

  function bindViewport() {
    view = $('view');
    ctx = view.getContext('2d');
    view.addEventListener('pointerdown', onPointerDown);
    view.addEventListener('pointermove', onPointerMove);
    view.addEventListener('pointerup', onPointerUp);
    view.addEventListener('pointercancel', onPointerUp);
    view.addEventListener('pointerleave', function () {
      if (!state.stroke) { state.hover.inside = false; updateStatus(); requestRender(); }
    });
    view.addEventListener('wheel', onWheel, { passive: false });
    view.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });
    view.addEventListener('auxclick', function (ev) { ev.preventDefault(); });
    // Fallback if pointerup happens outside the canvas without pointer capture:
    window.addEventListener('pointerup', function (ev) { if (state.stroke && ev.target !== view) onPointerUp(ev); });
    window.addEventListener('pointercancel', function (ev) { if (state.stroke) onPointerUp(ev); });
  }

  /* ================================================================== *
   *  Color UI, palettes, toolbar, context bar, status bar
   * ================================================================== */

  function setColor(slot, rgba) {
    rgba = [
      clamp(Math.round(rgba[0] || 0), 0, 255), clamp(Math.round(rgba[1] || 0), 0, 255),
      clamp(Math.round(rgba[2] || 0), 0, 255), clamp(Math.round(rgba[3] == null ? 255 : rgba[3]), 0, 255)
    ];
    if (slot === 'bg') { state.bg = rgba; }
    else { state.fg = rgba; state.activeSlot = 'fg'; }
    syncColorUI();
  }

  function swapColors() {
    const t = state.fg; state.fg = state.bg; state.bg = t;
    syncColorUI();
  }

  function activeColor() { return state.activeSlot === 'bg' ? state.bg : state.fg; }

  function syncColorUI() {
    if (!doc) return;
    const fg = state.fg, bg = state.bg, act = activeColor();
    const sf = $('swatch-fg'), sb = $('swatch-bg');
    sf.style.setProperty('--sw', E.cssColor(fg));
    sb.style.setProperty('--sw', E.cssColor(bg));
    sf.classList.toggle('active', state.activeSlot === 'fg');
    sb.classList.toggle('active', state.activeSlot === 'bg');
    $('color-hex').value = E.rgbaToHex(act);
    $('color-native').value = E.rgbaToHex(act[0], act[1], act[2], 255).slice(0, 7);
    $('color-alpha').value = act[3];
    $('color-alpha-val').textContent = act[3];
    const key = rgbKey(state.fg);
    document.querySelectorAll('#palette-grid .pal-item, #cb-strip .cb-item').forEach(function (el) {
      const i = +el.dataset.index;
      const c = doc.palette[i] ? E.hexToRgba(doc.palette[i]) : null;
      el.classList.toggle('selected', !!c && rgbKey(c) === key);
    });
  }

  function paletteDisplayName(id) {
    if (!id) return '';
    if (id === 'custom') return 'custom';
    const p = window.PALETTES.find(function (x) { return x.id === id; });
    return p ? p.name : id;
  }

  function renderPaletteSelect() {
    const sel = $('palette-select');
    sel.innerHTML = '';
    const groups = new Map();
    window.PALETTES.forEach(function (p) {
      if (!groups.has(p.group)) groups.set(p.group, []);
      groups.get(p.group).push(p);
    });
    groups.forEach(function (list, gname) {
      const og = document.createElement('optgroup');
      og.label = gname;
      list.forEach(function (p) {
        const o = document.createElement('option');
        o.value = p.id; o.textContent = p.name + ' (' + p.colors.length + ')';
        og.appendChild(o);
      });
      sel.appendChild(og);
    });
    const custom = document.createElement('option');
    custom.value = '__custom__'; custom.textContent = 'Custom / imported (' + (doc.palette ? doc.palette.length : 0) + ')';
    sel.appendChild(custom);
    const known = doc.paletteName && window.PALETTES.some(function (p) { return p.id === doc.paletteName; });
    sel.value = known ? doc.paletteName : '__custom__';
  }

  function renderPalette() {
    if (!doc) return;
    const grid = $('palette-grid'), strip = $('cb-strip');
    grid.innerHTML = ''; strip.innerHTML = '';
    const pal = doc.palette || [];
    $('palette-name').textContent = doc.paletteName ? '(' + paletteDisplayName(doc.paletteName) + ')' : '';
    if (!pal.length) {
      const d = document.createElement('div');
      d.className = 'pal-empty'; d.textContent = 'Empty palette — press ＋ to add the foreground color';
      grid.appendChild(d);
    }
    pal.forEach(function (hex, i) {
      const rgb = E.hexToRgba(hex);
      const col = 'rgb(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ')';
      const g = document.createElement('button');
      g.className = 'pal-item'; g.dataset.index = i; g.style.background = col;
      g.title = (i + 1) + ': ' + hexNoAlpha(hex) + '  (click: foreground, right click: background)';
      grid.appendChild(g);
      const s = document.createElement('button');
      s.className = 'cb-item'; s.dataset.index = i; s.style.background = col;
      s.title = (i + 1) + ': ' + hexNoAlpha(hex);
      strip.appendChild(s);
    });
    syncColorUI();
  }

  function applyPalette(colors, name, label, silent) {
    if (!silent) state.history.snapshot(doc, label || 'Change Palette');
    doc.palette = colors.slice();
    doc.paletteName = name || 'custom';
    renderPaletteSelect();
    renderPalette();
    if (!silent) markDirty();
  }

  function paletteFromSprite() {
    const counts = new Map();
    for (const frame of doc.frames) {
      for (const k in frame.cels) {
        const cel = frame.cels[k];
        if (!cel) continue;
        const d = cel.data;
        for (let i = 0; i < d.length; i += 4) {
          const a = d[i + 3];
          if (!a) continue;
          const hex = a >= 255 ? E.rgbaToHex(d[i], d[i + 1], d[i + 2], 255) : E.rgbaToHex(d[i], d[i + 1], d[i + 2], a);
          counts.set(hex, (counts.get(hex) || 0) + 1);
        }
      }
    }
    let list = Array.from(counts.entries()).sort(function (a, b) { return b[1] - a[1]; }).map(function (e) { return e[0]; });
    if (!list.length) { toast('The sprite is empty — nothing to build a palette from', 'error'); return; }
    if (list.length > 256) { toast('More than 256 colors found — kept the 256 most used', 'error'); list = list.slice(0, 256); }
    applyPalette(list, 'custom', 'Palette from Sprite');
    toast('Palette from sprite: ' + list.length + ' colors', 'ok');
  }

  function addPaletteColor() {
    const hex = E.rgbaToHex(state.fg);
    if (doc.palette.some(function (c) { return hexNoAlpha(c).toLowerCase() === hexNoAlpha(hex).toLowerCase(); })) {
      toast('This color is already in the palette'); return;
    }
    state.history.snapshot(doc, 'Add Color');
    doc.palette.push(hex);
    doc.paletteName = 'custom';
    renderPaletteSelect(); renderPalette(); markDirty();
  }

  function parsePaletteText(text, filename) {
    const name = stripExt(filename || 'Palette').replace(/[-_]+/g, ' ').trim() || 'Palette';
    const base = stripExt(filename || '').toLowerCase();
    let colors = [];
    // GIMP palette
    if (/GIMP Palette/i.test(text) || /^Name:/mi.test(text)) {
      let pname = name;
      text.split(/\r?\n/).forEach(function (line) {
        line = line.trim();
        if (!line || line[0] === '#') return;
        const nm = line.match(/^Name:\s*(.+)$/i);
        if (nm) { pname = nm[1].trim(); return; }
        if (/^(GIMP Palette|Columns:)/i.test(line)) return;
        const m = line.match(/^(\d+)\s+(\d+)\s+(\d+)/);
        if (m) colors.push(E.rgbaToHex(clamp(+m[1], 0, 255), clamp(+m[2], 0, 255), clamp(+m[3], 0, 255), 255));
      });
      return { name: pname, colors: colors };
    }
    // HEX list
    text.split(/\r?\n/).forEach(function (line) {
      line = line.trim().replace(/^#/, '').replace(/^0x/i, '');
      const m = line.match(/^([0-9a-fA-F]{6})([0-9a-fA-F]{2})?/);
      if (m) colors.push('#' + m[1].toLowerCase() + (m[2] ? m[2].toLowerCase() : ''));
    });
    return { name: base ? name : 'Palette', colors: colors };
  }

  function initColorUI() {
    $('swatch-fg').addEventListener('click', function () { state.activeSlot = 'fg'; syncColorUI(); });
    $('swatch-bg').addEventListener('click', function () { state.activeSlot = 'bg'; syncColorUI(); });
    $('btn-swap').addEventListener('click', swapColors);
    $('color-hex').addEventListener('change', function () {
      const v = this.value.trim();
      if (!/^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(v)) { syncColorUI(); toast('Hex color must look like #ff8800 or #ff8800cc', 'error'); return; }
      setColor(state.activeSlot, E.hexToRgba(v));
    });
    $('color-hex').addEventListener('keydown', function (e) { if (e.key === 'Enter') this.blur(); });
    $('color-native').addEventListener('input', function () {
      const c = E.hexToRgba(this.value);
      setColor(state.activeSlot, [c[0], c[1], c[2], activeColor()[3]]);
    });
    $('color-alpha').addEventListener('input', function () {
      const c = activeColor().slice();
      const a = clamp(+this.value || 0, 0, 255);
      setColor(state.activeSlot, [c[0], c[1], c[2], a]);
    });

    const pickFrom = function (ev, slot) {
      const el = ev.target.closest('[data-index]');
      if (!el) return;
      const hex = doc.palette[+el.dataset.index];
      if (hex) setColor(slot, E.hexToRgba(hex));
    };
    $('palette-grid').addEventListener('click', function (ev) { pickFrom(ev, 'fg'); });
    $('palette-grid').addEventListener('contextmenu', function (ev) { ev.preventDefault(); pickFrom(ev, 'bg'); });
    $('cb-strip').addEventListener('click', function (ev) { pickFrom(ev, 'fg'); });
    $('cb-strip').addEventListener('contextmenu', function (ev) { ev.preventDefault(); pickFrom(ev, 'bg'); });
    $('cb-left').addEventListener('click', function () { $('cb-strip').scrollLeft -= 90; });
    $('cb-right').addEventListener('click', function () { $('cb-strip').scrollLeft += 90; });
    $('palette-select').addEventListener('change', function () {
      const p = window.PALETTES.find(function (x) { return x.id === this.value; }, this);
      if (!p) { renderPaletteSelect(); return; }
      applyPalette(p.colors, p.id, 'Change Palette');
      toast('Palette: ' + p.name + ' (' + p.colors.length + ' colors)', 'ok');
    });
    $('btn-palette-add').addEventListener('click', addPaletteColor);
    $('btn-palette-import').addEventListener('click', function () { $('file-palette').click(); });
  }

  /* ------------------------------ Toolbar & context bar ------------------------------ */

  function applyToolBtnIcon(btn, toolId) {
    const t = TOOLS[toolId];
    if (!t) return;
    const ico = btn.querySelector('.tool-ico');
    const s = SKIN[t.icon];
    if (ico && s) ico.style.backgroundPosition = (-s[0]) + 'px ' + (-s[1]) + 'px';
    btn.title = t.name + (t.key ? ' (' + t.key.toUpperCase() + ')' : '') +
      (btn.dataset.multi === '1' ? ' — click for more tools' : '');
  }

  function closeToolFlyout() {
    const f = $('tool-flyout');
    if (f) f.remove();
    document.querySelectorAll('.tool-group-btn.open').forEach(function (b) { b.classList.remove('open'); });
  }

  function showToolFlyout(group, btn) {
    const existing = $('tool-flyout');
    if (existing) {
      if (existing.dataset.group === group.name) { closeToolFlyout(); return; }
      closeToolFlyout();
    }
    const fly = document.createElement('div');
    fly.id = 'tool-flyout';
    fly.className = 'tool-flyout';
    fly.dataset.group = group.name;
    group.tools.forEach(function (id) {
      const t = TOOLS[id];
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'tool-flyout-item' + (state.tool === id ? ' active' : '');
      const ico = document.createElement('span');
      ico.className = 'tool-ico';
      const s = SKIN[t.icon];
      if (s) ico.style.backgroundPosition = (-s[0]) + 'px ' + (-s[1]) + 'px';
      const label = document.createElement('span');
      label.textContent = t.name + (t.key ? '  (' + t.key.toUpperCase() + ')' : '');
      item.appendChild(ico);
      item.appendChild(label);
      item.addEventListener('click', function (ev) {
        ev.stopPropagation();
        groupCurrent[group.name] = id;
        closeToolFlyout();
        setTool(id);
      });
      fly.appendChild(item);
    });
    document.body.appendChild(fly);
    const br = btn.getBoundingClientRect();
    fly.style.visibility = 'hidden';
    fly.style.left = '0px'; fly.style.top = '0px';
    const fw = fly.offsetWidth, fh = fly.offsetHeight;
    fly.style.left = Math.max(4, br.left - fw - 4) + 'px';
    fly.style.top = Math.min(Math.max(4, br.top), window.innerHeight - fh - 4) + 'px';
    fly.style.visibility = 'visible';
    btn.classList.add('open');
  }

  function initToolbar() {
    const tb = $('toolbar');
    tb.innerHTML = '';
    TOOL_GROUPS.forEach(function (group) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tool-btn tool-group-btn';
      b.dataset.group = group.name;
      b.dataset.multi = group.tools.length > 1 ? '1' : '0';
      const ico = document.createElement('span');
      ico.className = 'tool-ico';
      b.appendChild(ico);
      if (group.tools.length > 1) {
        const tri = document.createElement('span');
        tri.className = 'tool-tri';
        b.appendChild(tri);
      }
      applyToolBtnIcon(b, groupCurrent[group.name]);
      b.addEventListener('click', function (ev) {
        ev.stopPropagation();
        if (group.tools.length === 1) { groupCurrent[group.name] = group.tools[0]; setTool(group.tools[0]); return; }
        const f = $('tool-flyout');
        if (f && f.dataset.group === group.name) { closeToolFlyout(); return; }
        showToolFlyout(group, b);
      });
      b.addEventListener('contextmenu', function (ev) {
        ev.preventDefault();
        if (group.tools.length === 1) { groupCurrent[group.name] = group.tools[0]; setTool(group.tools[0]); }
        else showToolFlyout(group, b);
      });
      tb.appendChild(b);
    });
    document.addEventListener('mousedown', function (ev) {
      if (ev.target && ev.target.closest && (ev.target.closest('#tool-flyout') || ev.target.closest('.tool-group-btn'))) return;
      closeToolFlyout();
    });
    window.addEventListener('resize', closeToolFlyout);
    syncToolButtons();
  }

  function syncToolButtons() {
    const g = groupOfTool(state.tool);
    if (g) groupCurrent[g.name] = state.tool;
    document.querySelectorAll('.tool-btn').forEach(function (b) {
      const group = TOOL_GROUPS.find(function (x) { return x.name === b.dataset.group; });
      if (!group) return;
      applyToolBtnIcon(b, groupCurrent[group.name]);
      b.classList.toggle('active', group.tools.indexOf(state.tool) >= 0);
    });
    const fly = $('tool-flyout');
    if (fly) {
      const group = TOOL_GROUPS.find(function (x) { return x.name === fly.dataset.group; });
      if (group) {
        fly.querySelectorAll('.tool-flyout-item').forEach(function (item, idx) {
          item.classList.toggle('active', group.tools[idx] === state.tool);
        });
      }
    }
  }
  function setTool(id) {
    if (!TOOLS[id] || state.stroke) return;
    state.tool = id;
    if (state.contour) state.contour = null;
    syncToolButtons();
    renderContextBar();
    updateStatus();
    refreshCursor();
    requestRender();
  }

  function renderContextBar() {
    const bar = $('contextbar');
    if (!bar || !doc) return;
    const t = TOOLS[state.tool] || TOOLS.pencil;
    const tool = state.tool;
    const brushTools = ['pencil', 'eraser', 'spray', 'line', 'rectangle', 'rectangle_filled', 'ellipse', 'ellipse_filled'];
    const sizeOnly = ['blur', 'jumble'];
    const o = state.opts;
    let html = '<span class="cb-tool"><span class="ico"></span>' + esc(t.name) + '</span>';
    if (brushTools.indexOf(tool) >= 0 || sizeOnly.indexOf(tool) >= 0) {
      html += '<label>Size <input type="number" id="opt-size" min="1" max="64" value="' + state.brush.size + '"></label>';
      if (brushTools.indexOf(tool) >= 0) {
        html += '<label>Brush <select id="opt-shape"><option value="circle"' + (state.brush.shape === 'circle' ? ' selected' : '') + '>Circle</option><option value="square"' + (state.brush.shape === 'square' ? ' selected' : '') + '>Square</option></select></label>';
      }
    }
    if (tool === 'pencil') html += '<label class="chk-label"><input type="checkbox" id="opt-pp"' + (state.pixelPerfect ? ' checked' : '') + '> Pixel-perfect</label>';
    if (tool === 'spray') html += '<label>Intensity <input type="number" id="opt-spray" min="1" max="100" value="' + o.sprayIntensity + '"></label>';
    if (tool === 'paint_bucket' || tool === 'magic_wand') {
      const tol = tool === 'paint_bucket' ? o.bucketTolerance : o.wandTolerance;
      const cont = tool === 'paint_bucket' ? o.bucketContiguous : o.wandContiguous;
      html += '<label>Tolerance <input type="range" id="opt-tol-range" min="0" max="255" value="' + tol + '"><input type="number" id="opt-tol" min="0" max="255" value="' + tol + '"></label>';
      html += '<label class="chk-label"><input type="checkbox" id="opt-cont"' + (cont ? ' checked' : '') + '> Contiguous</label>';
    }
    if (tool === 'gradient') {
      html += '<label>Type <select id="opt-grad"><option value="linear"' + (o.gradientType === 'linear' ? ' selected' : '') + '>Linear</option><option value="radial"' + (o.gradientType === 'radial' ? ' selected' : '') + '>Radial</option></select></label>';
    }
    if (tool === 'rectangle' || tool === 'ellipse') {
      html += '<label class="chk-label"><input type="checkbox" id="opt-fill"' + (o.shapeFill ? ' checked' : '') + '> Fill</label>';
    }
    if (tool === 'contour') {
      const cm = o.contourMode || 'freehand';
      html += '<label>Mode <select id="opt-contour"><option value="freehand"' + (cm === 'freehand' ? ' selected' : '') + '>Freehand</option><option value="triangle"' + (cm === 'triangle' ? ' selected' : '') + '>Triangle (3 points)</option></select></label>';
    }
    html += '<span class="opt-sep"></span><span class="opt-hint">' + esc(t.hint) + '</span>';
    html += '<span class="opt-right">Zoom <b id="cb-zoom">' + Math.round(state.cam.zoom * 100) + '%</b> · Frame <b id="cb-frame">' + (displayFrame() + 1) + '/' + doc.frames.length + '</b></span>';
    bar.innerHTML = html;
    const ico = bar.querySelector('.cb-tool .ico');
    if (ico) skinCss(ico, t.icon, 1);

    const on = function (id, evName, fn) { const el = $(id); if (el) el.addEventListener(evName, fn); };
    on('opt-size', 'change', function () {
      state.brush.size = clamp(Math.round(+this.value || 1), 1, 64);
      this.value = state.brush.size; state.brush.shape = state.brush.shape;
      requestRender();
    });
    on('opt-shape', 'change', function () { state.brush.shape = this.value; requestRender(); });
    on('opt-pp', 'change', function () { state.pixelPerfect = this.checked; });
    on('opt-spray', 'change', function () { o.sprayIntensity = clamp(Math.round(+this.value || 10), 1, 100); this.value = o.sprayIntensity; });
    on('opt-tol-range', 'input', function () {
      if (tool === 'paint_bucket') o.bucketTolerance = +this.value; else o.wandTolerance = +this.value;
      $('opt-tol').value = this.value;
    });
    on('opt-tol', 'change', function () {
      const v = clamp(Math.round(+this.value || 0), 0, 255); this.value = v;
      if (tool === 'paint_bucket') o.bucketTolerance = v; else o.wandTolerance = v;
      $('opt-tol-range').value = v;
    });
    on('opt-cont', 'change', function () {
      if (tool === 'paint_bucket') o.bucketContiguous = this.checked; else o.wandContiguous = this.checked;
    });
    on('opt-grad', 'change', function () { o.gradientType = this.value; });
    on('opt-fill', 'change', function () { o.shapeFill = this.checked; });
    on('opt-contour', 'change', function () { o.contourMode = this.value; state.contour = null; updateStatus(); requestRender(); });
  }

  function updateStatus() {
    if (!doc) return;
    const t = TOOLS[state.tool] || TOOLS.pencil;
    const df = displayFrame();
    const hint = $('status-hint');
    if (hint) hint.textContent = t.name + ' — ' + t.hint;
    const coords = $('status-coords');
    if (coords) coords.textContent = state.hover.inside ? ('X: ' + state.hover.x + ' Y: ' + state.hover.y) : '—';
    const size = $('status-size'); if (size) size.textContent = doc.width + '×' + doc.height;
    const zoom = $('status-zoom'); if (zoom) zoom.textContent = Math.round(state.cam.zoom * 100) + '%';
    const fr = $('status-frame'); if (fr) fr.textContent = 'Frame ' + (df + 1) + '/' + doc.frames.length + ' · ' + doc.layers.length + (doc.layers.length === 1 ? ' layer' : ' layers');
    const cz = $('cb-zoom'); if (cz) cz.textContent = Math.round(state.cam.zoom * 100) + '%';
    const cf = $('cb-frame'); if (cf) cf.textContent = (df + 1) + '/' + doc.frames.length;
  }

  /* ================================================================== *
   *  Undo / redo, layer & frame operations, document refresh
   * ================================================================== */

  function ensureActiveLayer() {
    if (!doc) return null;
    if (!doc.layers.length) {
      const l = { id: doc.nextLayerId++, name: 'Layer 1', visible: true, opacity: 255, blendMode: 0 };
      doc.layers.push(l);
    }
    let layer = E.getLayer(doc, state.layerId);
    if (!layer) {
      layer = doc.layers[doc.layers.length - 1];
      state.layerId = layer.id;
    }
    return layer;
  }

  function clampStateFrame() {
    if (!doc) return;
    if (state.frame < 0) state.frame = 0;
    if (state.frame >= doc.frames.length) state.frame = doc.frames.length - 1;
  }

  function refreshAll() {
    if (!doc) return;
    ensureActiveLayer();
    clampStateFrame();
    cacheVersion++;
    compCache.clear();
    updateTitle();
    renderPaletteSelect();
    renderPalette();
    renderTimeline();
    renderContextBar();
    updateStatus();
    refreshMenus();
    Auth.updateUI();
    requestRender();
    scheduleAutosave();
  }

  function undo() {
    if (!doc || state.stroke) return;
    if (state.playing) stopPlayback();
    const label = state.history.undoLabel();
    const prev = state.history.undo(doc);
    if (!prev) return;
    const oldW = doc.width, oldH = doc.height;
    doc = prev;
    state.selection = null;
    state.previewBuf = null;
    refreshAll();
    markDirty();
    if (doc.width !== oldW || doc.height !== oldH) fitView();
    toast('Undo: ' + label);
  }

  function redo() {
    if (!doc || state.stroke) return;
    if (state.playing) stopPlayback();
    const label = state.history.redoLabel();
    const next = state.history.redo(doc);
    if (!next) return;
    const oldW = doc.width, oldH = doc.height;
    doc = next;
    state.selection = null;
    state.previewBuf = null;
    refreshAll();
    markDirty();
    if (doc.width !== oldW || doc.height !== oldH) fitView();
    toast('Redo: ' + label);
  }

  function markChanged() {
    invalidate();
    markDirty();
    refreshAll();
  }

  /* ------------------------------ Layers ------------------------------ */

  function layerNew() {
    if (!doc) return;
    state.history.snapshot(doc, 'New Layer');
    const layer = E.addLayer(doc, { afterId: state.layerId });
    state.layerId = layer.id;
    markChanged();
    toast('New layer: ' + layer.name, 'ok');
  }

  function layerDuplicate() {
    if (!doc) return;
    const layer = ensureActiveLayer();
    state.history.snapshot(doc, 'Duplicate Layer');
    const copy = E.duplicateLayer(doc, layer.id);
    if (copy) state.layerId = copy.id;
    markChanged();
  }

  function layerDelete() {
    if (!doc) return;
    if (doc.layers.length <= 1) { toast('A sprite must have at least one layer', 'error'); return; }
    const layer = ensureActiveLayer();
    state.history.snapshot(doc, 'Delete Layer');
    const idx = E.layerIndex(doc, layer.id);
    E.removeLayer(doc, layer.id);
    const rest = doc.layers;
    state.layerId = rest[Math.min(idx, rest.length - 1)].id;
    markChanged();
  }

  function layerMergeDown() {
    if (!doc) return;
    const layer = ensureActiveLayer();
    const idx = E.layerIndex(doc, layer.id);
    if (idx <= 0) { toast('There is no layer below to merge into', 'error'); return; }
    state.history.snapshot(doc, 'Merge Down');
    E.mergeDown(doc, layer.id);
    state.layerId = doc.layers[idx - 1].id;
    markChanged();
    toast('Merged down', 'ok');
  }

  function layerMove(dir) {
    if (!doc) return;
    const layer = ensureActiveLayer();
    const idx = E.layerIndex(doc, layer.id);
    const target = idx + dir;
    if (target < 0 || target >= doc.layers.length) return;
    state.history.snapshot(doc, dir > 0 ? 'Move Layer Up' : 'Move Layer Down');
    E.moveLayer(doc, layer.id, dir);
    markChanged();
  }

  function toggleLayerVisible(layerId) {
    if (!doc) return;
    const layer = E.getLayer(doc, layerId);
    if (!layer) return;
    state.history.snapshot(doc, 'Toggle Layer Visibility');
    layer.visible = !layer.visible;
    markChanged();
  }

  function layerRename() {
    if (!doc) return;
    const layer = ensureActiveLayer();
    promptModal('Rename Layer', 'Layer name', layer.name, function (value) {
      const name = String(value || '').trim();
      if (!name) return;
      state.history.snapshot(doc, 'Rename Layer');
      layer.name = name;
      markChanged();
    });
  }

  function layerProperties() {
    if (!doc) return;
    const layer = ensureActiveLayer();
    const form = document.createElement('div');
    let blendOpts = '';
    E.BLEND_MODES.forEach(function (m, i) {
      blendOpts += '<option value="' + i + '"' + ((layer.blendMode || 0) === i ? ' selected' : '') + '>' + esc(m) + '</option>';
    });
    form.innerHTML =
      '<div class="form-grid">' +
      '<label>Name</label><input type="text" id="lp-name" maxlength="120">' +
      '<label>Blend mode</label><select id="lp-blend">' + blendOpts + '</select>' +
      '<label>Opacity</label><div class="form-row-inline"><input type="range" id="lp-opacity" min="0" max="255" value="' + (layer.opacity == null ? 255 : layer.opacity) + '" style="flex:1"><span id="lp-opacity-val" class="num">' + (layer.opacity == null ? 255 : layer.opacity) + '</span></div>' +
      '</div>' +
      '<div class="form-note"><label class="chk-inline"><input type="checkbox" id="lp-visible"' + (layer.visible ? ' checked' : '') + '> Visible</label></div>';
    const dlg = openModal({
      title: 'Layer Properties', body: form, width: 390,
      buttons: [
        { label: 'Cancel' },
        {
          label: 'OK', primary: true, onClick: function () {
            const name = form.querySelector('#lp-name').value.trim() || layer.name;
            const blend = clamp(+form.querySelector('#lp-blend').value || 0, 0, E.BLEND_MODES.length - 1);
            const opacity = clamp(Math.round(+form.querySelector('#lp-opacity').value), 0, 255);
            const visible = form.querySelector('#lp-visible').checked;
            state.history.snapshot(doc, 'Layer Properties');
            layer.name = name; layer.blendMode = blend; layer.opacity = opacity; layer.visible = visible;
            markChanged();
          }
        }
      ],
      onOpen: function () {
        const nameInput = form.querySelector('#lp-name');
        nameInput.value = layer.name;
        nameInput.select();
        const range = form.querySelector('#lp-opacity');
        range.addEventListener('input', function () { form.querySelector('#lp-opacity-val').textContent = range.value; });
        nameInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') { const b = dlg.modal.querySelector('.btn.primary'); if (b) b.click(); } });
      }
    });
  }

  /* ------------------------------ Frames ------------------------------ */

  function frameNew(duplicate) {
    if (!doc) return;
    state.history.snapshot(doc, duplicate ? 'New Frame' : 'New Empty Frame');
    const at = E.addFrame(doc, state.frame + 1, !!duplicate);
    state.frame = at;
    state.previewBuf = null;
    markChanged();
    var sc = $('tl-frames-scroll');
    if (sc) sc.scrollLeft = Math.max(0, at * 38 - 76);
  }

  function frameDelete() {
    if (!doc) return;
    if (doc.frames.length <= 1) { toast('A sprite must have at least one frame', 'error'); return; }
    state.history.snapshot(doc, 'Delete Frame');
    E.removeFrame(doc, state.frame);
    if (state.frame >= doc.frames.length) state.frame = doc.frames.length - 1;
    markChanged();
  }

  function frameMove(dir) {
    if (!doc) return;
    const target = state.frame + dir;
    if (target < 0 || target >= doc.frames.length) return;
    state.history.snapshot(doc, dir < 0 ? 'Move Frame Left' : 'Move Frame Right');
    E.moveFrame(doc, state.frame, dir);
    state.frame = target;
    markChanged();
  }

  function frameProperties() {
    if (!doc) return;
    const f = doc.frames[state.frame];
    const form = document.createElement('div');
    form.innerHTML =
      '<div class="form-grid">' +
      '<label>Frame</label><span>Frame ' + (state.frame + 1) + ' of ' + doc.frames.length + '</span>' +
      '<label>Duration (ms)</label><input type="number" id="fp-duration" min="1" max="65535" value="' + (f.duration || 100) + '">' +
      '</div>' +
      '<div class="form-note">Frame duration is used by the animation playback and animated GIF / sprite sheet export.</div>';
    const dlg = openModal({
      title: 'Frame Properties', body: form, width: 340,
      buttons: [
        { label: 'Cancel' },
        {
          label: 'OK', primary: true, onClick: function () {
            const d = clamp(Math.round(+form.querySelector('#fp-duration').value || 100), 1, 65535);
            if (d !== f.duration) {
              state.history.snapshot(doc, 'Frame Duration');
              f.duration = d;
              markChanged();
            }
          }
        }
      ],
      onOpen: function () {
        const input = form.querySelector('#fp-duration');
        input.focus(); input.select();
        input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { const b = dlg.modal.querySelector('.btn.primary'); if (b) b.click(); } });
      }
    });
  }

  /* ================================================================== *
   *  Timeline
   * ================================================================== */

  function layerFlagText(layer) {
    const parts = [];
    if ((layer.opacity == null ? 255 : layer.opacity) < 255) parts.push(Math.round(layer.opacity / 255 * 100) + '%');
    if ((layer.blendMode || 0) !== 0) {
      const m = E.BLEND_MODES[layer.blendMode] || '';
      parts.push(m.split(' ').map(function (w) { return w[0]; }).join(''));
    }
    return parts.join(' ');
  }

  function drawCelThumb(canvas, cel) {
    const tc = canvas.getContext('2d');
    const S = 22;
    tc.imageSmoothingEnabled = false;
    tc.fillStyle = '#24262b';
    tc.fillRect(0, 0, S, S);
    if (!cel) return;
    const tmp = document.createElement('canvas');
    tmp.width = cel.w; tmp.height = cel.h;
    const t = tmp.getContext('2d');
    let src = cel.data;
    if (src.length !== cel.w * cel.h * 4) return;
    t.putImageData(new ImageData(new Uint8ClampedArray(src), cel.w, cel.h), 0, 0);
    const k = Math.min((S - 2) / cel.w, (S - 2) / cel.h);
    const dw = Math.max(1, Math.round(cel.w * k)), dh = Math.max(1, Math.round(cel.h * k));
    tc.drawImage(tmp, Math.floor((S - dw) / 2), Math.floor((S - dh) / 2), dw, dh);
  }

  function updatePlayheadUI() {
    const df = displayFrame();
    const heads = document.querySelectorAll('#tl-frames-inner .tl-frame-head');
    for (let i = 0; i < heads.length; i++) {
      heads[i].classList.toggle('playing', state.playing && i === df);
      if (!state.playing) heads[i].classList.toggle('active', i === state.frame);
    }
  }

  function renderTimeline() {
    if (!doc) return;
    const layersEl = $('tl-layers');
    const inner = $('tl-frames-inner');
    const tagsEl = $('tl-tags');
    if (!layersEl || !inner || !tagsEl) return;
    const W = 38, ROW = 26;
    const nFrames = doc.frames.length;
    layersEl.innerHTML = '';
    inner.innerHTML = '';
    tagsEl.innerHTML = '';

    // frame headers + tag strip
    const tagsInner = document.createElement('div');
    tagsInner.className = 'tl-tag-inner';
    tagsInner.style.width = (nFrames * W + 64) + 'px';
    (doc.tags || []).forEach(function (tag) {
      const strip = document.createElement('div');
      strip.className = 'tl-tag-strip';
      const from = clamp(tag.from || 0, 0, nFrames - 1);
      const to = clamp(tag.to == null ? from : tag.to, from, nFrames - 1);
      strip.style.left = (from * W + 2) + 'px';
      strip.style.width = Math.max(12, (to - from + 1) * W - 4) + 'px';
      strip.style.background = tag.color || '#6e9adb';
      strip.textContent = tag.name || '';
      strip.title = (tag.name || 'Tag') + ' — frames ' + (from + 1) + '–' + (to + 1);
      strip.addEventListener('click', function () { goFrame(from); });
      tagsInner.appendChild(strip);
    });
    tagsEl.appendChild(tagsInner);

    const headRow = document.createElement('div');
    headRow.className = 'tl-head-row';
    doc.frames.forEach(function (f, fi) {
      const h = document.createElement('div');
      h.className = 'tl-frame-head' + (fi === state.frame ? ' active' : '') + (state.playing && fi === displayFrame() ? ' playing' : '');
      h.textContent = String(fi + 1);
      h.title = 'Frame ' + (fi + 1) + ' — ' + (f.duration || 100) + ' ms';
      h.addEventListener('click', function () { goFrame(fi); });
      headRow.appendChild(h);
    });
    inner.appendChild(headRow);

    // top-most layer first
    const ordered = doc.layers.slice().reverse();
    ordered.forEach(function (layer) {
      const active = layer.id === state.layerId;
      const row = document.createElement('div');
      row.className = 'tl-layer-row' + (active ? ' active' : '') + (layer.visible ? '' : ' hidden-layer');
      row.dataset.layerId = layer.id;

      const eye = document.createElement('span');
      eye.className = 'tl-eye';
      eye.title = layer.visible ? 'Hide layer' : 'Show layer';
      skinCss(eye, layer.visible ? 'timeline_open_eye_normal' : 'timeline_closed_eye_normal', 1);
      eye.addEventListener('click', function (ev) { ev.stopPropagation(); toggleLayerVisible(layer.id); });
      row.appendChild(eye);

      const nm = document.createElement('span');
      nm.className = 'tl-layer-name';
      nm.textContent = layer.name;
      row.appendChild(nm);

      const flag = document.createElement('span');
      flag.className = 'tl-layer-flag';
      flag.textContent = layerFlagText(layer);
      row.appendChild(flag);

      row.addEventListener('click', function () { selectLayer(layer.id); });
      row.addEventListener('dblclick', function () { selectLayer(layer.id); layerProperties(); });
      row.addEventListener('contextmenu', function (ev) { ev.preventDefault(); selectLayer(layer.id); timelineContextMenu(ev, layer.id, state.frame); });
      layersEl.appendChild(row);

      const celRow = document.createElement('div');
      celRow.className = 'tl-cel-row';
      doc.frames.forEach(function (f, fi) {
        const cel = f.cels[layer.id] || null;
        const cell = document.createElement('div');
        cell.className = 'tl-cel' + (active ? ' active-layer' : '') + (fi === state.frame && active ? ' active' : '') + (cel ? '' : ' empty');
        cell.title = layer.name + ' · frame ' + (fi + 1) + (cel ? (' · ' + cel.w + '×' + cel.h + ' at ' + cel.x + ',' + cel.y) : ' · empty');
        if (cel) {
          const cv = document.createElement('canvas');
          cv.width = 22; cv.height = 22;
          drawCelThumb(cv, cel);
          cell.appendChild(cv);
        } else {
          const key = document.createElement('span');
          key.className = 'key';
          cell.appendChild(key);
        }
        cell.addEventListener('click', function () { selectCel(layer.id, fi); });
        cell.addEventListener('contextmenu', function (ev) { ev.preventDefault(); selectCel(layer.id, fi); timelineContextMenu(ev, layer.id, fi); });
        celRow.appendChild(cell);
      });
      inner.appendChild(celRow);
    });

    syncTimelineScroll();
    updatePlayheadUI();
  }

  // Called after every edit — the thumbnails and cel grid need to reflect the new pixels/cels.
  function updateTimelineThumbs() {
    if (!doc) return;
    if (state.playing) return;
    renderTimeline();
  }

  function syncTimelineScroll() {
    const sc = $('tl-frames-scroll'), layersEl = $('tl-layers'), tagsEl = $('tl-tags');
    if (!sc || !layersEl) return;
    layersEl.scrollTop = sc.scrollTop;
    const ti = tagsEl ? tagsEl.querySelector('.tl-tag-inner') : null;
    if (ti) ti.style.transform = 'translateX(' + (-sc.scrollLeft) + 'px)';
  }

  function selectLayer(layerId) {
    if (!doc) return;
    if (state.playing) stopPlayback();
    if (!E.getLayer(doc, layerId)) return;
    state.layerId = layerId;
    renderTimeline();
    updateStatus();
    refreshMenus();
  }

  function selectCel(layerId, fi) {
    if (!doc) return;
    if (state.playing) stopPlayback();
    if (!E.getLayer(doc, layerId)) return;
    state.layerId = layerId;
    state.frame = clamp(fi, 0, doc.frames.length - 1);
    state.previewBuf = null;
    renderTimeline();
    updateStatus();
    refreshMenus();
    requestRender();
  }

  function goFrame(i) {
    if (!doc) return;
    if (state.playing) stopPlayback();
    state.frame = clamp(i, 0, doc.frames.length - 1);
    state.previewBuf = null;
    renderTimeline();
    updateStatus();
    refreshMenus();
    requestRender();
  }

  function timelineContextMenu(ev, layerId, fi) {
    showCtxMenu(ev.clientX, ev.clientY, [
      { label: 'New Empty Frame', shortcut: 'Alt+N', action: function () { frameNew(false); } },
      { label: 'New Frame (Copy)', shortcut: 'Ctrl+Alt+N', action: function () { frameNew(true); } },
      { label: 'Frame Properties…', action: frameProperties },
      { sep: true },
      { label: 'Duplicate Layer', action: layerDuplicate },
      { label: 'Layer Properties…', action: layerProperties },
      { label: 'Delete Layer', action: layerDelete }
    ]);
  }

  /* ------------------------------ Playback ------------------------------ */

  function updateTimelineButtons() {
    const play = $('btn-play'), onion = $('btn-onion'), loop = $('btn-loop');
    if (play) { centerSkin(play, state.playing ? 'ani_stop' : 'ani_play', 14, 2); play.title = state.playing ? 'Stop animation (Enter)' : 'Play animation (Enter)'; }
    if (onion) {
      centerSkin(onion, state.onion ? 'timeline_onionskin_active' : 'timeline_onionskin', 14, 1);
      onion.classList.toggle('active', !!state.onion);
      onion.title = 'Onion skin';
    }
    if (loop) {
      centerSkin(loop, state.loop ? 'timeline_continuous_active' : 'timeline_continuous_normal', 14, 1);
      loop.classList.toggle('active', !!state.loop);
      loop.title = 'Loop playback';
    }
  }

  function centerSkin(el, name, box, scale) {
    const s = SKIN[name];
    if (!s) return;
    const k = scale || 1;
    el.style.width = box + 'px';
    el.style.height = box + 'px';
    el.style.backgroundImage = 'url(assets/skin/icons.png)';
    el.style.backgroundRepeat = 'no-repeat';
    el.style.backgroundSize = (304 * k) + 'px ' + (304 * k) + 'px';
    el.style.backgroundPosition = (-(s[0] * k - (box - s[2] * k) / 2)) + 'px ' + (-(s[1] * k - (box - s[3] * k) / 2)) + 'px';
  }

  function startPlayback() {
    if (!doc || state.playing) return;
    if (doc.frames.length < 2) { toast('Add more frames to play an animation'); return; }
    state.playing = true;
    state.playFrame = clamp(state.frame, 0, doc.frames.length - 1);
    state.playAcc = 0;
    state.playLast = 0;
    state.previewBuf = null;
    updateTimelineButtons();
    updatePlayheadUI();
    refreshMenus();
    requestRender();
    state.playRaf = requestAnimationFrame(playTick);
  }

  function playTick(now) {
    if (!state.playing) return;
    if (!state.playLast) state.playLast = now;
    let dt = now - state.playLast;
    state.playLast = now;
    if (dt > 300) dt = 300;
    state.playAcc += dt;
    let guard = 0;
    let changed = false;
    while (guard++ < 64) {
      const dur = Math.max(1, doc.frames[state.playFrame].duration || 100);
      if (state.playAcc < dur) break;
      state.playAcc -= dur;
      let nf = state.playFrame + 1;
      if (nf >= doc.frames.length) {
        if (!state.loop) {
          state.playAcc = 0;
          state.frame = doc.frames.length - 1;
          stopPlayback();
          return;
        }
        nf = 0;
      }
      state.playFrame = nf;
      changed = true;
    }
    if (changed) { updatePlayheadUI(); updateStatus(); }
    requestRender();
    state.playRaf = requestAnimationFrame(playTick);
  }

  function stopPlayback() {
    if (!state.playing) return;
    state.playing = false;
    if (state.playRaf) cancelAnimationFrame(state.playRaf);
    state.playRaf = 0;
    state.frame = clamp(state.playFrame, 0, doc.frames.length - 1);
    updateTimelineButtons();
    renderTimeline();
    updateStatus();
    refreshMenus();
    requestRender();
  }

  function togglePlayback() {
    if (state.playing) stopPlayback(); else startPlayback();
  }

  function toggleOnion() {
    state.onion = !state.onion;
    updateTimelineButtons();
    refreshMenus();
    requestRender();
    toast('Onion skin ' + (state.onion ? 'on' : 'off'));
  }

  function toggleGrid() {
    state.grid = !state.grid;
    saveSettings();
    refreshMenus();
    requestRender();
    toast('Grid ' + (state.grid ? 'on (' + state.gridW + '×' + state.gridH + ')' : 'off'));
  }

  const DOCK_PANELS = { colorbar: 'colorbar-panel', palette: 'palette-panel', color: 'color-panel', preview: 'preview-panel' };

  function applyDockSize() {
    document.documentElement.style.setProperty('--dock-w', (state.dockW || 220) + 'px');
    document.documentElement.style.setProperty('--timeline-h', (state.timelineH || 176) + 'px');
    Object.keys(DOCK_PANELS).forEach(function (k) {
      const el = $(DOCK_PANELS[k]); if (!el) return;
      const h = state.panelHeights && state.panelHeights[k];
      el.style.height = h ? (h + 'px') : '';
    });
  }

  function applyPanelVisibility() {
    Object.keys(DOCK_PANELS).forEach(function (k) {
      const el = $(DOCK_PANELS[k]); if (!el) return;
      el.hidden = state.panels[k] === false;
    });
    const tl = $('timeline'); if (tl) tl.classList.toggle('hidden', !state.timelineVisible);
  }

  function togglePanel(key) {
    if (!(key in DOCK_PANELS)) return;
    state.panels[key] = state.panels[key] === false;
    applyPanelVisibility();
    saveSettings();
    refreshMenus();
    if (doc) { measureViewport(); requestRender(); }
  }

  function bindDockUI() {
    document.querySelectorAll('.dock-close[data-panel]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        const id = btn.dataset.panel;
        Object.keys(DOCK_PANELS).forEach(function (k) { if (DOCK_PANELS[k] === id) togglePanel(k); });
      });
    });
    const hideTl = $('btn-hide-timeline');
    if (hideTl) hideTl.addEventListener('click', function () {
      state.timelineVisible = false;
      applyPanelVisibility(); saveSettings(); refreshMenus();
      setTimeout(function () { if (doc) { measureViewport(); fitView(); } }, 0);
    });
    const dr = $('dock-resizer');
    if (dr) dr.addEventListener('pointerdown', function (ev) {
      ev.preventDefault();
      const startX = ev.clientX, startW = state.dockW || 220;
      const move = function (e) {
        state.dockW = clamp(Math.round(startW + (e.clientX - startX)), 160, 480);
        applyDockSize(); measureViewport(); requestRender();
      };
      const up = function () {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        saveSettings();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
    document.querySelectorAll('.dock-panel').forEach(function (panel) {
      const rz = panel.querySelector('.panel-resizer'); if (!rz) return;
      let key = null;
      Object.keys(DOCK_PANELS).forEach(function (k) { if (DOCK_PANELS[k] === panel.id) key = k; });
      rz.addEventListener('pointerdown', function (ev) {
        ev.preventDefault();
        const startY = ev.clientY, startH = panel.getBoundingClientRect().height;
        const move = function (e) {
          const h = clamp(Math.round(startH + (e.clientY - startY)), 36, 460);
          panel.style.height = h + 'px';
          if (key) state.panelHeights[key] = h;
        };
        const up = function () {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          saveSettings();
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      });
    });
    const tr = $('timeline-resizer');
    if (tr) tr.addEventListener('pointerdown', function (ev) {
      ev.preventDefault();
      const startY = ev.clientY, startH = state.timelineH || 176;
      const move = function (e) {
        state.timelineH = clamp(Math.round(startH + (startY - e.clientY)), 90, 520);
        applyDockSize(); if (doc) { measureViewport(); requestRender(); }
      };
      const up = function () {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        saveSettings();
        if (doc) fitView();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
  }

  function toggleTimeline() {
    state.timelineVisible = !state.timelineVisible;
    applyPanelVisibility();
    saveSettings();
    refreshMenus();
    // give the layout a moment to settle, then re-fit the sprite in the new viewport
    setTimeout(function () { if (doc) { measureViewport(); fitView(); } }, 0);
  }

  function initTimeline() {
    const controls = $('tl-controls');
    controls.querySelectorAll('.skin-ico[data-sprite]').forEach(function (el) {
      const s = SKIN[el.dataset.sprite];
      if (!s) return;
      centerSkin(el, el.dataset.sprite, 14, el.dataset.sprite.indexOf('ani_') === 0 ? 2 : 1);
    });
    $('btn-first').addEventListener('click', function () { goFrame(0); });
    $('btn-prev').addEventListener('click', function () { goFrame(state.frame - 1); });
    $('btn-next').addEventListener('click', function () { goFrame(state.frame + 1); });
    $('btn-last').addEventListener('click', function () { if (doc) goFrame(doc.frames.length - 1); });
    $('btn-play').addEventListener('click', togglePlayback);
    $('btn-onion').addEventListener('click', toggleOnion);
    $('btn-loop').addEventListener('click', function () {
      state.loop = !state.loop;
      updateTimelineButtons();
      toast('Loop playback ' + (state.loop ? 'on' : 'off'));
    });
    $('tl-frames-scroll').addEventListener('scroll', syncTimelineScroll);
    $('tl-layers').addEventListener('wheel', function (ev) {
      // let the mouse wheel over the layer list scroll the frame grid vertically
      const sc = $('tl-frames-scroll');
      if (sc) { sc.scrollTop += ev.deltaY; ev.preventDefault(); }
    }, { passive: false });
    updateTimelineButtons();
  }

  /* ================================================================== *
   *  Menu bar, action dispatch and menu state
   * ================================================================== */

  function setMenuLabel(action, label, checked, disabled) {
    document.querySelectorAll('.mi[data-action="' + action + '"]').forEach(function (el) {
      if (!el.dataset.label) {
        const sp = el.querySelector('span');
        el.dataset.label = sp ? sp.textContent : '';
      }
      const sp = el.querySelector('span');
      if (sp) sp.innerHTML = (checked ? '<span class="chk">✓</span>' : '') + esc(label == null ? el.dataset.label : label);
      el.disabled = !!disabled;
    });
  }

  function refreshMenus() {
    Object.keys(THEMES).forEach(function (id) {
      setMenuLabel('theme-' + id, THEMES[id].name, state.theme === id, false);
    });
    if (!doc) return;
    const layer = ensureActiveLayer();
    const li = E.layerIndex(doc, layer.id);
    const nL = doc.layers.length, nF = doc.frames.length;
    const undoLabel = state.history.undoLabel(), redoLabel = state.history.redoLabel();
    setMenuLabel('undo', undoLabel ? 'Undo ' + undoLabel : 'Undo', false, !undoLabel);
    setMenuLabel('redo', redoLabel ? 'Redo ' + redoLabel : 'Redo', false, !redoLabel);
    setMenuLabel('crop-selection', null, false, !state.selection);
    setMenuLabel('deselect', null, false, !state.selection);
    setMenuLabel('layer-delete', null, false, nL <= 1);
    setMenuLabel('layer-merge', null, false, li <= 0);
    setMenuLabel('layer-down', null, false, li <= 0);
    setMenuLabel('layer-up', null, false, li < 0 || li >= nL - 1);
    setMenuLabel('frame-delete', null, false, nF <= 1);
    setMenuLabel('frame-left', null, false, state.frame <= 0);
    setMenuLabel('frame-right', null, false, state.frame >= nF - 1);
    setMenuLabel('play', state.playing ? 'Stop Animation' : 'Play Animation', state.playing, false);
    setMenuLabel('toggle-onion', null, state.onion, false);
    setMenuLabel('toggle-grid', 'Grid (' + state.gridW + '×' + state.gridH + ')', state.grid, false);
    setMenuLabel('toggle-timeline', null, state.timelineVisible, false);
    setMenuLabel('toggle-panel-colorbar', null, state.panels.colorbar !== false, false);
    setMenuLabel('toggle-panel-palette', null, state.panels.palette !== false, false);
    setMenuLabel('toggle-panel-color', null, state.panels.color !== false, false);
    setMenuLabel('toggle-panel-preview', null, state.panels.preview !== false, false);
  }

  function initMenus() {
    const menus = Array.prototype.slice.call(document.querySelectorAll('#menus .menu'));
    let openMenu = null;
    function closeAll() {
      menus.forEach(function (m) { m.classList.remove('open'); });
      openMenu = null;
    }
    menus.forEach(function (m) {
      const title = m.querySelector('.menu-title');
      title.addEventListener('click', function (ev) {
        ev.stopPropagation();
        if (m.classList.contains('open')) { closeAll(); return; }
        closeAll();
        m.classList.add('open');
        openMenu = m;
        refreshMenus();
      });
      m.addEventListener('mouseenter', function () {
        if (openMenu && openMenu !== m) { closeAll(); m.classList.add('open'); openMenu = m; refreshMenus(); }
      });
    });
    document.querySelectorAll('.mi[data-action]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        const action = btn.dataset.action;
        closeAll();
        closeCtxMenu();
        runAction(action);
      });
    });
    document.addEventListener('mousedown', function (ev) {
      if (openMenu && !ev.target.closest('#menus')) closeAll();
      if (!ev.target.closest('#ctx-menu')) closeCtxMenu();
    });
    window.addEventListener('blur', closeAll);
  }

  function runAction(action) {
    const panelToggle = action.indexOf('toggle-panel-') === 0;
    const themeAction = action.indexOf('theme-') === 0;
    if (!doc && action !== 'new' && action !== 'open' && action !== 'shortcuts' && action !== 'about' && action !== 'login' && action !== 'save-account' && action !== 'settings' && action !== 'grid-settings' && !panelToggle && !themeAction) return;
    if (themeAction) { setTheme(action.slice(6)); return; }
    switch (action) {
      case 'new': newSpriteDialog(); break;
      case 'open': $('file-open').click(); break;
      case 'save-ase': exportAse(); break;
      case 'save-as': saveAsDialog(); break;
      case 'save-local': saveDocLocally(); break;
      case 'settings': settingsDialog('general'); break;
      case 'grid-settings': settingsDialog('grid'); break;
      case 'toggle-panel-colorbar': togglePanel('colorbar'); break;
      case 'toggle-panel-palette': togglePanel('palette'); break;
      case 'toggle-panel-color': togglePanel('color'); break;
      case 'toggle-panel-preview': togglePanel('preview'); break;
      case 'export-png': exportPng(); break;
      case 'export-sheet': exportSheetDialog(); break;
      case 'export-gif': exportGif(); break;
      case 'import-palette': $('file-palette').click(); break;
      case 'save-account': Auth.saveToAccount(); break;
      case 'login': if (Auth.isLoggedIn()) Auth.logout(); else Auth.login(); break;
      case 'undo': undo(); break;
      case 'redo': redo(); break;
      case 'cut': cutAction(); break;
      case 'copy': copySelection(false); break;
      case 'paste': pasteAction(); break;
      case 'clear': clearSelectionContent(); break;
      case 'select-all': selectAll(); break;
      case 'deselect': deselect(); break;
      case 'invert-selection': invertSelection(); break;
      case 'sprite-size': spriteSizeDialog(); break;
      case 'canvas-size': canvasSizeDialog(); break;
      case 'crop-selection': cropToSelection(); break;
      case 'flip-h': transformDoc('Flip Horizontal', function (d) { E.flipDoc(d, true); }, false); break;
      case 'flip-v': transformDoc('Flip Vertical', function (d) { E.flipDoc(d, false); }, false); break;
      case 'rotate-cw': transformDoc('Rotate 90° CW', function (d) { E.rotateDoc(d, 1); }, true); break;
      case 'rotate-ccw': transformDoc('Rotate 90° CCW', function (d) { E.rotateDoc(d, -1); }, true); break;
      case 'rotate-180': transformDoc('Rotate 180°', function (d) { E.rotateDoc(d, 1); E.rotateDoc(d, 1); }, false); break;
      case 'palette-from-sprite': paletteFromSprite(); break;
      case 'layer-new': layerNew(); break;
      case 'layer-duplicate': layerDuplicate(); break;
      case 'layer-delete': layerDelete(); break;
      case 'layer-merge': layerMergeDown(); break;
      case 'layer-up': layerMove(1); break;
      case 'layer-down': layerMove(-1); break;
      case 'layer-visible': toggleLayerVisible(ensureActiveLayer().id); break;
      case 'layer-rename': layerRename(); break;
      case 'layer-properties': layerProperties(); break;
      case 'frame-new': frameNew(false); break;
      case 'frame-dup': frameNew(true); break;
      case 'frame-delete': frameDelete(); break;
      case 'frame-left': frameMove(-1); break;
      case 'frame-right': frameMove(1); break;
      case 'play': togglePlayback(); break;
      case 'toggle-onion': toggleOnion(); break;
      case 'frame-properties': frameProperties(); break;
      case 'zoom-in': zoomStep(1); break;
      case 'zoom-out': zoomStep(-1); break;
      case 'zoom-100': zoom100(); break;
      case 'zoom-fit': fitView(); break;
      case 'toggle-grid': toggleGrid(); break;
      case 'toggle-timeline': toggleTimeline(); break;
      case 'shortcuts': shortcutsDialog(); break;
      case 'about': aboutDialog(); break;
      default: break;
    }
  }

  /* ------------------------------ Selection actions ------------------------------ */

  function selectAll() {
    if (!doc) return;
    state.selection = E.makeSelection(doc.width, doc.height, (function () { const m = new Uint8Array(doc.width * doc.height); m.fill(1); return m; })());
    requestRender(); updateStatus(); refreshMenus();
  }
  function deselect() {
    if (!doc || !state.selection) return;
    state.selection = null;
    requestRender(); updateStatus(); refreshMenus();
  }
  function invertSelection() {
    if (!doc) return;
    if (!state.selection) {
      const m = new Uint8Array(doc.width * doc.height);
      if (m.length) m.fill(1);
      state.selection = E.makeSelection(doc.width, doc.height, m);
    } else {
      state.selection = E.invertSelection(state.selection, doc.width, doc.height);
    }
    requestRender(); updateStatus(); refreshMenus();
  }

  function cropToSelection() {
    if (!doc) return;
    if (!state.selection) { toast('Select an area first', 'error'); return; }
    const b = intersectBounds(state.selection.bounds, doc.width, doc.height);
    if (b.w <= 0 || b.h <= 0) { toast('The selection is empty', 'error'); return; }
    state.history.snapshot(doc, 'Crop to Selection');
    E.cropDoc(doc, b.x, b.y, b.w, b.h);
    state.selection = null;
    invalidate();
    markDirty();
    refreshAll();
    fitView();
    toast('Cropped to ' + b.w + '×' + b.h, 'ok');
  }

  function transformDoc(label, fn, fit) {
    if (!doc) return;
    state.history.snapshot(doc, label);
    fn(doc);
    state.selection = null;
    state.previewBuf = null;
    invalidate();
    markDirty();
    refreshAll();
    if (fit) fitView(); else requestRender();
    toast(label, 'ok');
  }

  /* ================================================================== *
   *  Dialog helpers, New Sprite and sprite property dialogs
   * ================================================================== */

  function defaultPalette() {
    const list = window.PALETTES || [];
    return list.find(function (p) { return p.id === 'db32'; }) || list[0] || { id: 'custom', name: 'Custom', colors: [] };
  }

  function paletteOptionsHtml(selectedId) {
    const groups = new Map();
    (window.PALETTES || []).forEach(function (p) {
      if (!groups.has(p.group)) groups.set(p.group, []);
      groups.get(p.group).push(p);
    });
    let html = '';
    groups.forEach(function (list, gname) {
      html += '<optgroup label="' + esc(gname) + '">';
      list.forEach(function (p) {
        html += '<option value="' + esc(p.id) + '"' + (p.id === selectedId ? ' selected' : '') + '>' + esc(p.name) + ' (' + p.colors.length + ')</option>';
      });
      html += '</optgroup>';
    });
    return html;
  }

  function confirmDiscard() {
    if (!state.dirty) return true;
    return window.confirm('This sprite has unsaved changes.\n\nPsepixel does not keep files between page reloads in guest mode, so unsaved changes will be lost. Continue?');
  }

  function bindEnterToPrimary(entry, form) {
    form.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' && ev.target && ev.target.tagName === 'INPUT') {
        const b = entry.modal.querySelector('.btn.primary');
        if (b) { ev.preventDefault(); b.click(); }
      }
    });
  }

  function newSpriteDialog() {
    const form = document.createElement('div');
    form.innerHTML =
      '<div class="form-grid">' +
      '<label>Width (px)</label><input type="number" id="ns-w" min="1" max="4096" step="1" value="200">' +
      '<label>Height (px)</label><input type="number" id="ns-h" min="1" max="4096" step="1" value="100">' +
      '<label>Background</label><select id="ns-bg">' +
      '<option value="transparent">Transparent</option><option value="white">White</option><option value="black">Black</option><option value="fg">Foreground color</option>' +
      '</select>' +
      '<label>Palette</label><select id="ns-pal">' + paletteOptionsHtml('db32') + '</select>' +
      '</div>' +
      '<div class="form-note">Sizes from 1 to 4096 px. You can change the sprite size, palette and background color later from the Sprite menu.</div>';
    const entry = openModal({
      title: 'New Sprite', body: form, width: 370,
      buttons: [
        { label: 'Cancel' },
        {
          label: 'OK', primary: true, onClick: function () {
            const w = Math.round(+form.querySelector('#ns-w').value);
            const h = Math.round(+form.querySelector('#ns-h').value);
            if (!(w >= 1 && w <= 4096 && h >= 1 && h <= 4096)) { toast('Width and height must be between 1 and 4096 px', 'error'); return false; }
            const bg = form.querySelector('#ns-bg').value;
            let fill = null;
            if (bg === 'white') fill = [255, 255, 255, 255];
            else if (bg === 'black') fill = [0, 0, 0, 255];
            else if (bg === 'fg') fill = state.fg.slice();
            const pid = form.querySelector('#ns-pal').value;
            const pal = (window.PALETTES || []).find(function (p) { return p.id === pid; }) || defaultPalette();
            const nd = E.createDoc({ width: w, height: h, fill: fill, palette: pal.colors, paletteName: pal.id, name: 'Sprite' });
            setDoc(nd, null);
            if (fill) { /* filled background is already part of the first cel */ }
            toast('New ' + w + '×' + h + ' sprite', 'ok');
          }
        }
      ],
      onOpen: function (e) {
        bindEnterToPrimary(e, form);
        const w = form.querySelector('#ns-w'); w.focus(); w.select();
      }
    });
    return entry;
  }

  function settingsDialog(initialTab) {
    const tab = initialTab || 'general';
    const form = document.createElement('div');
    const themeOptions = Object.keys(THEMES).map(function (id) {
      return '<option value="' + id + '"' + (state.theme === id ? ' selected' : '') + '>' + esc(THEMES[id].name) + '</option>';
    }).join('');
    form.innerHTML =
      '<div class="settings-tabs">' +
        '<button type="button" data-tab="general">General</button>' +
        '<button type="button" data-tab="grid">Grid</button>' +
        '<button type="button" data-tab="tabs">Tabs</button>' +
      '</div>' +
      '<div class="settings-panel" data-panel="general">' +
        '<div class="form-grid"><label>Theme</label><select id="set-theme">' + themeOptions + '</select></div>' +
        '<label class="settings-check"><input type="checkbox" id="set-pp"' + (state.pixelPerfect ? ' checked' : '') + '> Pixel-perfect pencil strokes</label>' +
        '<div class="form-note">General editor preferences. Themes can also be switched from View → Theme.</div>' +
      '</div>' +
      '<div class="settings-panel" data-panel="grid">' +
        '<div class="form-grid">' +
          '<label>Grid width (px)</label><input type="number" id="set-gw" min="1" max="512" step="1" value="' + state.gridW + '">' +
          '<label>Grid height (px)</label><input type="number" id="set-gh" min="1" max="512" step="1" value="' + state.gridH + '">' +
          '<label>Grid color</label><input type="color" id="set-grid-color" value="' + (state.gridColor || '#ffffff') + '">' +
          '<label>Grid opacity</label><input type="range" id="set-grid-alpha" min="5" max="100" step="1" value="' + Math.round((state.gridAlpha == null ? 0.22 : state.gridAlpha) * 100) + '">' +
        '</div>' +
        '<label class="settings-check"><input type="checkbox" id="set-grid-show"' + (state.grid ? ' checked' : '') + '> Show grid</label>' +
        '<div class="form-note">Grid cell size, color and opacity used by View → Grid (Ctrl+\').</div>' +
      '</div>' +
      '<div class="settings-panel" data-panel="tabs">' +
        '<label class="settings-check"><input type="checkbox" id="set-confirm-close"' + (state.confirmCloseTabs !== false ? ' checked' : '') + '> Confirm closing tabs with unsaved changes</label>' +
        '<label class="settings-check"><input type="checkbox" id="set-show-close"' + (state.showTabClose !== false ? ' checked' : '') + '> Show close button on tabs</label>' +
        '<div class="form-note">Tab bar preferences.</div>' +
      '</div>';
    function activate(name) {
      form.querySelectorAll('.settings-tabs button').forEach(function (b) { b.classList.toggle('active', b.dataset.tab === name); });
      form.querySelectorAll('.settings-panel').forEach(function (p) { p.classList.toggle('active', p.dataset.panel === name); });
    }
    const entry = openModal({
      title: 'Settings', body: form, width: 430,
      buttons: [
        { label: 'Cancel' },
        { label: 'OK', primary: true, onClick: function () {
          const gw = Math.round(+form.querySelector('#set-gw').value || 0);
          const gh = Math.round(+form.querySelector('#set-gh').value || 0);
          if (!(gw >= 1 && gw <= 512 && gh >= 1 && gh <= 512)) { toast('Grid size must be between 1 and 512 px', 'error'); return false; }
          state.gridW = gw; state.gridH = gh;
          state.grid = form.querySelector('#set-grid-show').checked;
          state.gridColor = form.querySelector('#set-grid-color').value || '#ffffff';
          state.gridAlpha = clamp((+form.querySelector('#set-grid-alpha').value || 22) / 100, 0.05, 1);
          state.confirmCloseTabs = form.querySelector('#set-confirm-close').checked;
          state.showTabClose = form.querySelector('#set-show-close').checked;
          state.pixelPerfect = form.querySelector('#set-pp').checked;
          const nextTheme = form.querySelector('#set-theme').value;
          if (THEMES[nextTheme]) state.theme = nextTheme;
          applyTheme();
          saveSettings();
          renderTabs();
          refreshMenus();
          requestRender();
          if (doc) { renderContextBar(); updateStatus(); }
          toast('Settings saved', 'ok');
        }}
      ],
      onOpen: function () {
        form.querySelectorAll('.settings-tabs button').forEach(function (b) {
          b.addEventListener('click', function () { activate(b.dataset.tab); });
        });
        activate(tab);
      }
    });
    return entry;
  }

  function gifBytesForDoc() {
    const frames = [];
    for (let i = 0; i < doc.frames.length; i++) {
      frames.push({ data: getComposite(i).data, delay: doc.frames[i].duration || 100 });
    }
    return GifEncoder.encode(frames, doc.width, doc.height, { loop: 0, maxColors: 255 });
  }

  async function saveAsDialog() {
    if (!doc) return;
    const base = stripExt(doc.name) || 'Sprite';
    if (window.showSaveFilePicker) {
      let handle = null;
      try {
        handle = await window.showSaveFilePicker({
          suggestedName: base + '.png',
          types: [
            { description: 'PNG image', accept: { 'image/png': ['.png'] } },
            { description: 'Animated GIF', accept: { 'image/gif': ['.gif'] } },
            { description: 'Sprite file', accept: { 'application/octet-stream': ['.aseprite'] } }
          ]
        });
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        console.warn('Save As picker failed, falling back', err);
      }
      if (handle) {
        try {
          const name = handle.name || (base + '.png');
          const ext = name.indexOf('.') >= 0 ? name.split('.').pop().toLowerCase() : 'png';
          let data;
          if (ext === 'gif') data = gifBytesForDoc();
          else if (ext === 'aseprite' || ext === 'ase') {
            data = await Ase.serialize(doc);
            state.dirty = false; updateTitle(); refreshMenus();
          } else {
            const c = bufToCanvas(getComposite(state.frame));
            data = await canvasToBlob(c);
          }
          const writable = await handle.createWritable();
          await writable.write(data);
          await writable.close();
          toast('Saved ' + name, 'ok');
        } catch (err) {
          console.error(err);
          toast('Could not save file: ' + (err && err.message ? err.message : err), 'error');
        }
        return;
      }
    }
    const form = document.createElement('div');
    form.innerHTML =
      '<div class="form-grid"><label>Format</label><select id="sa-fmt">' +
      '<option value="png">PNG image</option><option value="gif">Animated GIF</option><option value="aseprite">Sprite file</option>' +
      '</select></div>' +
      '<div class="form-note">This browser cannot open the system Save dialog, so the file will be downloaded to your Downloads folder.</div>';
    openModal({
      title: 'Save As', body: form, width: 380,
      buttons: [
        { label: 'Cancel' },
        { label: 'Save', primary: true, onClick: function () {
          const fmt = form.querySelector('#sa-fmt').value;
          if (fmt === 'gif') {
            try { download(base + '.gif', gifBytesForDoc(), 'image/gif'); toast('Saved ' + base + '.gif', 'ok'); }
            catch (err) { toast('GIF save failed: ' + (err && err.message ? err.message : err), 'error'); }
          } else if (fmt === 'aseprite') exportAse();
          else exportPng();
        }}
      ]
    });
  }

  function spriteSizeDialog() {
    if (!doc) return;
    const oldW = doc.width, oldH = doc.height;
    const form = document.createElement('div');
    form.innerHTML =
      '<div class="form-grid">' +
      '<label>Width (px)</label><input type="number" id="ss-w" min="1" max="4096" step="1" value="' + oldW + '">' +
      '<label>Height (px)</label><input type="number" id="ss-h" min="1" max="4096" step="1" value="' + oldH + '">' +
      '<label>Width (%)</label><input type="number" id="ss-wp" min="0.1" max="6400" step="1" value="100">' +
      '<label>Height (%)</label><input type="number" id="ss-hp" min="0.1" max="6400" step="1" value="100">' +
      '<label>Resize mode</label><select id="ss-mode"><option value="nearest">Nearest neighbor (crisp pixels)</option><option value="bilinear">Bilinear (smooth)</option></select>' +
      '<label></label><label class="chk-inline"><input type="checkbox" id="ss-lock" checked> Lock aspect ratio</label>' +
      '</div>' +
      '<div class="form-note">Scales the whole sprite (all layers and frames). Current size: ' + oldW + '×' + oldH + ' px.</div>';
    const entry = openModal({
      title: 'Sprite Size', body: form, width: 400,
      buttons: [
        { label: 'Cancel' },
        {
          label: 'OK', primary: true, onClick: function () {
            const w = Math.round(+form.querySelector('#ss-w').value);
            const h = Math.round(+form.querySelector('#ss-h').value);
            const mode = form.querySelector('#ss-mode').value;
            if (!(w >= 1 && w <= 4096 && h >= 1 && h <= 4096)) { toast('Width and height must be between 1 and 4096 px', 'error'); return false; }
            if (w === oldW && h === oldH) return;
            state.history.snapshot(doc, 'Sprite Size');
            E.scaleDoc(doc, w, h, mode);
            state.selection = null;
            invalidate(); markDirty(); refreshAll();
            fitView();
            toast('Sprite size: ' + w + '×' + h, 'ok');
          }
        }
      ],
      onOpen: function (e) {
        bindEnterToPrimary(e, form);
        const wIn = form.querySelector('#ss-w'), hIn = form.querySelector('#ss-h');
        const wpIn = form.querySelector('#ss-wp'), hpIn = form.querySelector('#ss-hp');
        const lock = form.querySelector('#ss-lock');
        let syncing = false;
        function percent(v, old) { return Math.round((v / old) * 10000) / 100; }
        function fromPx(changed) {
          if (syncing) return;
          syncing = true;
          let w = clamp(Math.round(+wIn.value || 1), 1, 4096);
          let h = clamp(Math.round(+hIn.value || 1), 1, 4096);
          if (lock.checked) {
            if (changed === 'h') w = clamp(Math.max(1, Math.round(h * oldW / oldH)), 1, 4096);
            else h = clamp(Math.max(1, Math.round(w * oldH / oldW)), 1, 4096);
          }
          wIn.value = w; hIn.value = h;
          wpIn.value = percent(w, oldW); hpIn.value = percent(h, oldH);
          syncing = false;
        }
        function fromPct(changed) {
          if (syncing) return;
          syncing = true;
          let pw = clamp(+wpIn.value || 100, 0.1, 6400);
          let ph = clamp(+hpIn.value || 100, 0.1, 6400);
          if (lock.checked) {
            if (changed === 'h') pw = ph; else ph = pw;
            wpIn.value = pw; hpIn.value = ph;
          }
          wIn.value = clamp(Math.max(1, Math.round(oldW * pw / 100)), 1, 4096);
          hIn.value = clamp(Math.max(1, Math.round(oldH * ph / 100)), 1, 4096);
          syncing = false;
        }
        wIn.addEventListener('input', function () { fromPx('w'); });
        hIn.addEventListener('input', function () { fromPx('h'); });
        wpIn.addEventListener('input', function () { fromPct('w'); });
        hpIn.addEventListener('input', function () { fromPct('h'); });
        wIn.focus(); wIn.select();
      }
    });
    return entry;
  }

  function canvasSizeDialog() {
    if (!doc) return;
    const oldW = doc.width, oldH = doc.height;
    const arrows = ['↖', '↑', '↗', '←', '●', '→', '↙', '↓', '↘'];
    let anchor = 'center';
    let gridHtml = '<div class="anchor-grid" id="cs-anchors">';
    E.ANCHORS.forEach(function (a, i) {
      gridHtml += '<button type="button" class="anchor-btn' + (a === anchor ? ' active' : '') + '" data-anchor="' + a + '" title="' + a.replace(/-/g, ' ') + '">' + arrows[i] + '</button>';
    });
    gridHtml += '</div>';
    const form = document.createElement('div');
    form.innerHTML =
      '<div class="form-grid">' +
      '<label>Width (px)</label><input type="number" id="cs-w" min="1" max="4096" step="1" value="' + oldW + '">' +
      '<label>Height (px)</label><input type="number" id="cs-h" min="1" max="4096" step="1" value="' + oldH + '">' +
      '<label>Anchor</label>' + gridHtml +
      '</div>' +
      '<div class="form-note">Changes the canvas size without scaling the pixels. The anchor decides where the existing image stays. Current size: ' + oldW + '×' + oldH + ' px.</div>';
    const entry = openModal({
      title: 'Canvas Size', body: form, width: 360,
      buttons: [
        { label: 'Cancel' },
        {
          label: 'OK', primary: true, onClick: function () {
            const w = Math.round(+form.querySelector('#cs-w').value);
            const h = Math.round(+form.querySelector('#cs-h').value);
            if (!(w >= 1 && w <= 4096 && h >= 1 && h <= 4096)) { toast('Width and height must be between 1 and 4096 px', 'error'); return false; }
            if (w === oldW && h === oldH) return;
            state.history.snapshot(doc, 'Canvas Size');
            E.resizeCanvas(doc, w, h, anchor);
            state.selection = null;
            invalidate(); markDirty(); refreshAll();
            fitView();
            toast('Canvas size: ' + w + '×' + h, 'ok');
          }
        }
      ],
      onOpen: function (e) {
        bindEnterToPrimary(e, form);
        form.querySelector('#cs-anchors').addEventListener('click', function (ev) {
          const b = ev.target.closest('.anchor-btn');
          if (!b) return;
          anchor = b.dataset.anchor;
          form.querySelectorAll('.anchor-btn').forEach(function (x) { x.classList.toggle('active', x === b); });
        });
        const wIn = form.querySelector('#cs-w'); wIn.focus(); wIn.select();
      }
    });
    return entry;
  }

  /* ================================================================== *
   *  Help dialogs
   * ================================================================== */

  function shortcutsDialog() {
    const rows = function (list) {
      return list.map(function (r) { return '<tr><td>' + esc(r[0]) + '</td><td>' + esc(r[1]) + '</td></tr>'; }).join('');
    };
    const body =
      '<div class="keys-cols">' +
      '<div>' +
      '<h4>File &amp; Edit</h4><table class="keys-table"><tbody>' +
      rows([
        ['Ctrl+N', 'New Sprite'], ['Ctrl+O', 'Open File'], ['Ctrl+S', 'Save Sprite File'],
        ['Ctrl+Shift+E', 'Export PNG'], ['Ctrl+Z', 'Undo'], ['Ctrl+Y / Ctrl+Shift+Z', 'Redo'],
        ['Ctrl+X / C / V', 'Cut / Copy / Paste'], ['Delete', 'Clear selection or layer'],
        ['Ctrl+A', 'Select All'], ['Ctrl+D / Esc', 'Deselect'], ['Ctrl+Shift+I', 'Invert Selection'],
        ['Arrows', 'Nudge pixels / selection by 1 px (Shift: 8 px)']
      ]) +
      '</tbody></table>' +
      '<h4>Tools</h4><table class="keys-table"><tbody>' +
      rows([
        ['B', 'Pencil'], ['E', 'Eraser'], ['G', 'Paint Bucket'], ['I', 'Eyedropper'],
        ['R', 'Spray'], ['D', 'Gradient'], ['L', 'Line'], ['U', 'Rectangle'], ['O', 'Ellipse'],
        ['M', 'Rectangular Marquee'], ['Q', 'Lasso'], ['W', 'Magic Wand'], ['V', 'Move'],
        ['Z', 'Zoom'], ['H', 'Hand'], ['X', 'Swap FG / BG colors'], ['[ / ]', 'Decrease / increase brush size']
      ]) +
      '</tbody></table>' +
      '</div>' +
      '<div>' +
      '<h4>Mouse</h4><table class="keys-table"><tbody>' +
      rows([
        ['Left click', 'Draw with foreground color / pick color target'],
        ['Right click', 'Draw with background color (view tools: zoom out)'],
        ['Middle drag', 'Pan the canvas'], ['Space + drag', 'Pan the canvas'],
        ['Alt + click', 'Pick a color with any paint tool'],
        ['Wheel', 'Zoom at the mouse cursor'],
        ['Shift + drag', 'Square / circle shapes, 45° lines, straight move, add to selection'],
        ['Ctrl + drag', 'Subtract from selection (marquee / lasso / wand)']
      ]) +
      '</tbody></table>' +
      '<h4>Animation &amp; View</h4><table class="keys-table"><tbody>' +
      rows([
        ['Enter', 'Play / Stop animation'], ['Comma / Period', 'Previous / next frame'],
        ['Ctrl+Numpad + / -', 'Zoom in / out'], ['+ / -', 'Zoom in / out'],
        ['Ctrl+0', 'Fit to window'], ['Ctrl+1', 'Zoom 100%'],
        ['Tab', 'Show / hide Timeline'], ['Ctrl+\'', 'Show / hide 16×16 grid'], ['F1', 'This shortcut list']
      ]) +
      '</tbody></table>' +
      '</div>' +
      '</div>';
    openModal({
      title: 'Keyboard Shortcuts', body: body, width: 680,
      buttons: [{ label: 'Close', primary: true }]
    });
  }

  function aboutDialog() {
    const body =
      '<p><b>Psepixel</b> is an independently written pixel-art editor that runs entirely in your browser — no installation, no external libraries and no network requests.</p>' +
      '<p>It opens, edits and saves images — PNG, GIF, JPG, WebP, BMP and more — and can also open and save layered sprite files. It keeps layers, frames, palettes and blend modes, and exports PNG, sprite sheets (PNG + JSON) and animated GIFs.</p>' +
      '<p>All application code is written from scratch in JavaScript: the drawing engine, the file-format reader/writer and the interface. The bundled dark theme skin is used under CC-BY-4.0 and the community palettes keep their authors\' credits — see the README for details.</p>' +
      '<p><b>Saving:</b> use <code>File → Save Sprite File</code> (Ctrl+S) to keep a copy as a file, and sign in with GitHub to save sprites to your account.</p>' +
      '<p class="dim">Psepixel is an independent, self-written project.</p>';
    openModal({
      title: 'About Psepixel', body: body, width: 520,
      buttons: [{ label: 'OK', primary: true }]
    });
  }

  /* ================================================================== *
   *  Sprite sheet export dialog
   * ================================================================== */

  function exportSheetDialog() {
    if (!doc) return;
    const n = doc.frames.length;
    const defCols = Math.max(1, Math.ceil(Math.sqrt(n)));
    const form = document.createElement('div');
    form.innerHTML =
      '<div class="form-grid">' +
      '<label>Layout</label><select id="es-layout">' +
      '<option value="horizontal">Horizontal Strip</option>' +
      '<option value="vertical">Vertical Strip</option>' +
      '<option value="rows" selected>By Rows</option>' +
      '</select>' +
      '<label>Columns</label><input type="number" id="es-cols" min="1" max="' + n + '" step="1" value="' + defCols + '">' +
      '<label>Inner padding (px)</label><input type="number" id="es-pad" min="0" max="64" step="1" value="0">' +
      '<label>Border (px)</label><input type="number" id="es-border" min="0" max="64" step="1" value="0">' +
      '</div>' +
      '<div class="form-note">Exports ' + n + ' frame' + (n === 1 ? '' : 's') + ' at ' + doc.width + '×' + doc.height + ' px each. ' +
      'The PNG sheet and a JSON atlas (frames, durations, tags, layers) are downloaded.</div>';
    const entry = openModal({
      title: 'Export Sprite Sheet', body: form, width: 390,
      buttons: [
        { label: 'Cancel' },
        {
          label: 'Export', primary: true, onClick: function () {
            const layout = form.querySelector('#es-layout').value;
            const columns = Math.round(+form.querySelector('#es-cols').value || 1);
            const padding = clamp(Math.round(+form.querySelector('#es-pad').value || 0), 0, 64);
            const border = clamp(Math.round(+form.querySelector('#es-border').value || 0), 0, 64);
            exportSheet({ layout: layout, columns: columns, padding: padding, border: border });
          }
        }
      ],
      onOpen: function (e) {
        bindEnterToPrimary(e, form);
        const layout = form.querySelector('#es-layout'), cols = form.querySelector('#es-cols');
        function sync() {
          cols.disabled = layout.value !== 'rows';
          if (layout.value === 'horizontal') cols.value = n;
          else if (layout.value === 'vertical') cols.value = 1;
          else if (+cols.value < 1 || +cols.value > n) cols.value = defCols;
        }
        layout.addEventListener('change', sync);
        sync();
        cols.focus(); cols.select();
      }
    });
    return entry;
  }

  /* ================================================================== *
   *  Documents: create, open, import, export
   * ================================================================== */

  /* ---------------------- Tabs (Home + one tab per sprite) ---------------------- */

  function tabId() { return 't' + Math.random().toString(36).slice(2, 9); }

  function normalizeDoc(d, filename) {
    if (filename != null) d.name = stripExt(filename) || 'Sprite';
    d.name = stripExt(d.name) || 'Sprite';
    if (!d.palette || !d.palette.length) {
      const p = defaultPalette();
      d.palette = p.colors.slice();
      d.paletteName = p.id;
    }
    if (!d.paletteName) d.paletteName = 'custom';
    if (!d.tags) d.tags = [];
    if (!d.layers.length) {
      d.layers.push({ id: d.nextLayerId++, name: 'Layer 1', visible: true, opacity: 255, blendMode: 0 });
    }
    return d;
  }

  function makeTab(d, opts) {
    opts = opts || {};
    return {
      id: tabId(),
      doc: d,
      history: new E.History(60),
      cam: { zoom: 8, ox: 0, oy: 0 },
      frame: 0,
      layerId: d.layers[d.layers.length - 1].id,
      dirty: !!opts.dirty,
      selection: null
    };
  }

  function snapshotActiveTab() {
    if (activeTab < 0 || !openTabs[activeTab] || !doc) return;
    const t = openTabs[activeTab];
    t.doc = doc;
    t.history = state.history;
    t.cam = state.cam;
    t.frame = state.frame;
    t.layerId = state.layerId;
    t.dirty = state.dirty;
    t.selection = state.selection;
  }

  function applyLayoutMode() {
    if (typeof closeToolFlyout === 'function') closeToolFlyout();
    const home = activeTab < 0 || !doc;
    const app = $('app');
    if (app) app.classList.toggle('home-active', home);
    const hs = $('home-screen');
    if (hs) hs.hidden = !home;
    const vp = $('viewport');
    if (vp) vp.style.display = home ? 'none' : '';
    if (home) {
      updateStatusForHome();
    }
  }

  function updateStatusForHome() {
    const hint = $('status-hint');
    if (hint) hint.textContent = 'Psepixel — open a file or create a new sprite';
    const coords = $('status-coords'); if (coords) coords.textContent = '—';
    const size = $('status-size'); if (size) size.textContent = '';
    const zoom = $('status-zoom'); if (zoom) zoom.textContent = '';
    const fr = $('status-frame'); if (fr) fr.textContent = '';
  }

  function renderTabs() {
    const host = $('tabs');
    if (!host) return;
    host.innerHTML = '';
    const home = document.createElement('div');
    home.className = 'tab home-tab' + (activeTab < 0 ? ' active' : '');
    home.title = 'Home';
    home.innerHTML = '<span class="tab-name">Home</span>';
    home.addEventListener('click', function () { activateTab(-1); });
    host.appendChild(home);
    openTabs.forEach(function (t, i) {
      const el = document.createElement('div');
      el.className = 'tab doc-tab' + (i === activeTab ? ' active' : '');
      el.title = t.doc.name || 'Sprite';
      const showClose = state.showTabClose !== false;
      el.innerHTML = '<img src="assets/icon16.png" width="10" height="10" alt="" class="tab-icon">' +
        '<span class="tab-name"></span>' +
        '<span class="tab-mod' + (t.dirty ? ' visible' : '') + '" title="Unsaved changes">•</span>' +
        (showClose ? '<button class="tab-close" title="Close tab">✕</button>' : '');
      el.querySelector('.tab-name').textContent = t.doc.name || 'Sprite';
      el.addEventListener('click', function (ev) {
        if (ev.target && ev.target.closest && ev.target.closest('.tab-close')) return;
        activateTab(i);
      });
      if (showClose) {
        el.querySelector('.tab-close').addEventListener('click', function (ev) {
          ev.stopPropagation();
          closeTab(i);
        });
      }
      host.appendChild(el);
    });
    const fill = document.createElement('div');
    fill.className = 'tabs-filler';
    host.appendChild(fill);
    const add = document.createElement('button');
    add.className = 'tab-add';
    add.title = 'New sprite (Ctrl+N)';
    add.textContent = '+';
    add.addEventListener('click', function () { newSpriteDialog(); });
    host.appendChild(add);
  }

  function loadTabIntoState(idx) {
    const t = openTabs[idx];
    activeTab = idx;
    doc = t.doc;
    state.history = t.history;
    state.cam = t.cam;
    state.frame = t.frame;
    state.layerId = t.layerId;
    state.dirty = t.dirty;
    state.selection = t.selection || null;
    state.contour = null;
    state.previewBuf = null;
    state.stroke = null;
  }

  function activateTab(idx) {
    if (idx === activeTab && ((idx < 0) === (activeTab < 0))) { renderTabs(); return; }
    snapshotActiveTab();
    if (state.playing) stopPlayback();
    if (idx < 0) {
      activeTab = -1;
      doc = null;
      state.history = new E.History(60);
      state.selection = null;
      state.previewBuf = null;
      state.stroke = null;
      state.dirty = false;
      applyLayoutMode();
      renderTabs();
      updateTitle();
      updateAuthUIOnly();
      renderHome();
      syncHomeUI();
      scheduleAutosave();
      return;
    }
    idx = clamp(idx, 0, openTabs.length - 1);
    loadTabIntoState(idx);
    applyLayoutMode();
    renderTabs();
    refreshAll();
    updateTimelineButtons();
    measureViewport();
    requestRender();
    updateTitle();
    scheduleAutosave();
  }

  function closeTab(idx) {
    const t = openTabs[idx];
    if (!t) return;
    if (state.stroke && idx === activeTab) { toast('Finish the current stroke before closing the tab'); return; }
    const dirty = idx === activeTab ? state.dirty : t.dirty;
    if (dirty && state.confirmCloseTabs !== false) {
      const targetDoc = idx === activeTab ? doc : t.doc;
      openModal({
        title: 'Close Sprite',
        width: 460,
        body: '<p>The sprite <b>' + esc(t.doc.name || 'Sprite') + '</b> has unsaved changes.</p>' +
          '<p>Do you want to save it in this browser before closing? You can also close without saving — its changes will be lost.</p>',
        buttons: [
          { label: 'Cancel' },
          { label: 'Save Locally', primary: true, onClick: function (close) {
              saveToBrowser(targetDoc, function () { close(); closeTabForce(idx); });
              return false;
            } },
          { label: 'Close Tab', danger: true, onClick: function () { closeTabForce(idx); } }
        ]
      });
      return;
    }
    closeTabForce(idx);
  }

  function closeTabForce(idx) {
    const t = openTabs[idx];
    if (!t) return;
    if (state.stroke && idx === activeTab) cancelStroke();
    openTabs.splice(idx, 1);
    if (activeTab === idx) {
      if (openTabs.length) {
        const next = Math.min(idx, openTabs.length - 1);
        activeTab = -1;
        loadTabIntoState(next);
        applyLayoutMode();
        renderTabs();
        refreshAll();
        updateTimelineButtons();
        measureViewport();
        requestRender();
        updateTitle();
      } else {
        activeTab = -1;
        doc = null;
        applyLayoutMode();
        renderTabs();
        updateTitle();
        renderHome();
      }
    } else {
      if (activeTab > idx) activeTab--;
      snapshotActiveTab();
      renderTabs();
    }
    scheduleAutosave();
  }

  /* Tabs are session-only: a fresh visit always starts on a clean Home tab. */
  function scheduleAutosave() { /* intentionally disabled */ }

  function updateAuthUIOnly() {
    if (typeof Auth !== 'undefined' && Auth.updateUI) Auth.updateUI();
  }

  const LOCAL_SPRITES_KEY = 'psepixel.localSprites.v1';

  function readLocalSprites() {
    try { return JSON.parse(localStorage.getItem(LOCAL_SPRITES_KEY) || '{}') || {}; } catch (e) { return {}; }
  }

  function writeLocalSprites(map) {
    localStorage.setItem(LOCAL_SPRITES_KEY, JSON.stringify(map));
  }

  async function saveToBrowser(targetDoc, cb) {
    if (!targetDoc) { if (cb) cb(); return; }
    try {
      const bytes = await Ase.serialize(targetDoc);
      const map = readLocalSprites();
      const name = targetDoc.name || 'Sprite';
      map[name] = u8ToB64(bytes);
      writeLocalSprites(map);
      const tab = openTabs.find(function (t) { return t.doc === targetDoc; });
      if (tab) tab.dirty = false;
      if (targetDoc === doc) {
        state.dirty = false;
        updateTitle();
        refreshMenus();
      }
      renderTabs();
      toast('Saved "' + name + '" in this browser', 'ok');
      refreshHomeLocal();
      if (cb) cb();
    } catch (err) {
      console.error(err);
      toast('Could not save locally: ' + (err && err.message ? err.message : err), 'error');
    }
  }

  async function saveDocLocally() {
    if (!doc) return;
    await saveToBrowser(doc);
  }

  function refreshHomeLocal() {
    const listEl = $('home-local-list');
    if (!listEl) return;
    const map = readLocalSprites();
    const names = Object.keys(map).sort(function (a, b) { return a.localeCompare(b); });
    if (!names.length) {
      listEl.innerHTML = '<div class="home-note">No sprites saved in this browser yet. Use <b>File → Save Locally</b> (or Save Locally when closing a tab).</div>';
      return;
    }
    listEl.innerHTML = '';
    names.forEach(function (name) {
      const row = document.createElement('div');
      row.className = 'home-saved-row';
      const b = document.createElement('button');
      b.className = 'home-saved-item';
      b.textContent = name;
      b.addEventListener('click', async function () {
        try {
          const bytes = b64ToU8(map[name]);
          const res = await Ase.parse(bytes.buffer);
          if (res.doc && res.doc.width && res.doc.height) {
            res.doc.name = name;
            setDoc(res.doc, null);
            toast('Opened ' + name + ' from this browser', 'ok');
          } else toast('Saved item has no sprite', 'error');
        } catch (err) { toast('Could not open saved sprite: ' + (err && err.message ? err.message : err), 'error'); }
      });
      const del = document.createElement('button');
      del.className = 'home-local-del';
      del.title = 'Delete from browser';
      del.textContent = '✕';
      del.addEventListener('click', function (ev) {
        ev.stopPropagation();
        const m = readLocalSprites();
        delete m[name];
        try { writeLocalSprites(m); } catch (e) {}
        refreshHomeLocal();
      });
      row.appendChild(b);
      row.appendChild(del);
      listEl.appendChild(row);
    });
  }

  function renderHome() {
    if (activeTab >= 0 && doc) return;
    syncHomeUI();
    refreshHomeLocal();
    if (Auth.isLoggedIn()) refreshHomeSaved();
  }

  function syncHomeUI() {
    updateHomeAuthUI();
  }

  /* Opens a document in a NEW tab (previous tabs stay open). */
  function setDoc(newDoc, filename) {
    if (!newDoc || !newDoc.width || !newDoc.height) return false;
    if (state.playing) stopPlayback();
    normalizeDoc(newDoc, filename);
    const tab = makeTab(newDoc);
    openTabs.push(tab);
    loadTabIntoState(openTabs.length - 1);
    state.selection = null;
    state.frame = 0;
    state.dirty = false;
    state.history.clear();
    applyLayoutMode();
    renderTabs();
    refreshAll();
    updateTimelineButtons();
    measureViewport();
    fitView();
    updateTitle();
    scheduleAutosave();
    return true;
  }

  function stripExtName(name) { return stripExt(name); }

  function fileExt(name) {
    const m = /\.([a-z0-9]+)$/i.exec(String(name || ''));
    return m ? m[1].toLowerCase() : '';
  }

  function decodeImageFile(file) {
    return new Promise(function (resolve, reject) {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = function () {
        const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
        if (!w || !h) { URL.revokeObjectURL(url); reject(new Error('The image is empty')); return; }
        if (w > 4096 || h > 4096) { URL.revokeObjectURL(url); reject(new Error('The image is larger than 4096 px')); return; }
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const x = c.getContext('2d', { willReadFrequently: true });
        x.imageSmoothingEnabled = false;
        x.clearRect(0, 0, w, h);
        x.drawImage(img, 0, 0);
        let id;
        try { id = x.getImageData(0, 0, w, h); } catch (e) { URL.revokeObjectURL(url); reject(e); return; }
        URL.revokeObjectURL(url);
        resolve({ w: w, h: h, data: new Uint8ClampedArray(id.data.buffer) });
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('The image could not be decoded')); };
      img.src = url;
    });
  }

  async function importPaletteFile(file) {
    if (!doc) return;
    try {
      const ext = fileExt(file.name);
      let pal = null, pname = stripExt(file.name) || 'Palette';
      if (ext === 'ase' || ext === 'aseprite') {
        const res = await Ase.parse(await file.arrayBuffer());
        if (res.paletteOnly && res.palette && res.palette.length) pal = res.palette;
        else if (res.doc && (res.doc.width === 0 || res.doc.height === 0) && res.doc.palette && res.doc.palette.length) pal = res.doc.palette;
        else if (res.doc && res.doc.palette && res.doc.palette.length) pal = res.doc.palette;
        if (!pal || !pal.length) throw new Error('No palette was found in this file');
      } else {
        const parsed = parsePaletteText(await file.text(), file.name);
        pal = parsed.colors;
        pname = parsed.name;
      }
      if (!pal.length) throw new Error('No colors were found in this file');
      if (pal.length > 256) pal = pal.slice(0, 256);
      applyPalette(pal, 'custom', 'Import Palette');
      toast('Imported palette "' + pname + '" (' + pal.length + ' colors)', 'ok');
    } catch (err) {
      console.error(err);
      toast('Could not import palette: ' + (err && err.message ? err.message : err), 'error');
    }
  }

  async function openFileObject(file) {
    if (!file) return;
    const ext = fileExt(file.name);
    try {
      if (ext === 'ase' || ext === 'aseprite') {
        const res = await Ase.parse(await file.arrayBuffer());
        if (res.paletteOnly || !res.doc.width || !res.doc.height) {
          if (res.palette && res.palette.length) {
            if (!doc) return;
            applyPalette(res.palette, 'custom', 'Import Palette');
            toast('"' + file.name + '" is a palette — loaded ' + res.palette.length + ' colors', 'ok');
          } else {
            toast('This file has no sprite and no palette', 'error');
          }
          return;
        }
        res.doc.name = stripExtName(file.name) || 'Sprite';
        setDoc(res.doc, null);
        toast('Opened ' + file.name + (res.warnings.length ? ' — ' + res.warnings[0] : ''), res.warnings.length ? '' : 'ok');
        return;
      }
      if (IMAGE_EXTS.indexOf(ext) >= 0) {
        const img = await decodeImageFile(file);
        const pal = defaultPalette();
        const nd = E.createDoc({
          width: img.w, height: img.h, name: stripExtName(file.name) || 'Sprite',
          palette: pal.colors, paletteName: pal.id, layerName: 'Layer 1'
        });
        const cropped = E.cropCel({ x: 0, y: 0, w: img.w, h: img.h, data: img.data, opacity: 255 });
        if (cropped) nd.frames[0].cels[nd.layers[0].id] = cropped;
        setDoc(nd, null);
        toast('Opened ' + file.name + ' as ' + img.w + '×' + img.h, 'ok');
        return;
      }
      if (ext === 'gpl' || ext === 'hex' || ext === 'txt') {
        await importPaletteFile(file);
        return;
      }
      toast('Unsupported file type' + (ext ? ': .' + ext : ''), 'error');
    } catch (err) {
      console.error(err);
      toast('Could not open ' + file.name + ': ' + (err && err.message ? err.message : err), 'error');
    }
  }

  function bufToCanvas(buf) {
    const c = document.createElement('canvas');
    c.width = buf.w; c.height = buf.h;
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(buf.data), buf.w, buf.h), 0, 0);
    return c;
  }

  function canvasToBlob(canvas) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (blob) {
        if (blob) resolve(blob); else reject(new Error('The browser could not encode the image'));
      }, 'image/png');
    });
  }

  async function exportAse() {
    if (!doc) return;
    try {
      const bytes = await Ase.serialize(doc);
      const name = ensureExt(stripExt(doc.name) || 'Sprite', '.aseprite');
      download(name, bytes, 'application/octet-stream');
      state.dirty = false;
      updateTitle();
      refreshMenus();
      toast('Saved ' + (stripExt(doc.name) || 'Sprite'), 'ok');
    } catch (err) {
      console.error(err);
      toast('Could not save sprite file: ' + (err && err.message ? err.message : err), 'error');
    }
  }

  async function exportPng() {
    if (!doc) return;
    try {
      const c = bufToCanvas(getComposite(state.frame));
      const blob = await canvasToBlob(c);
      const name = (stripExt(doc.name) || 'Sprite') + '.png';
      download(name, blob, 'image/png');
      toast('Exported ' + name + ' (' + doc.width + '×' + doc.height + ', frame ' + (state.frame + 1) + ')', 'ok');
    } catch (err) {
      console.error(err);
      toast('PNG export failed: ' + (err && err.message ? err.message : err), 'error');
    }
  }

  function exportGif() {
    if (!doc) return;
    if (doc.frames.length < 2) { toast('Add more frames to export an animated GIF', 'error'); return; }
    try {
      const frames = [];
      for (let i = 0; i < doc.frames.length; i++) {
        frames.push({ data: getComposite(i).data, delay: doc.frames[i].duration || 100 });
      }
      const bytes = GifEncoder.encode(frames, doc.width, doc.height, { loop: 0, maxColors: 255 });
      const name = (stripExt(doc.name) || 'Sprite') + '.gif';
      download(name, bytes, 'image/gif');
      toast('Exported ' + name + ' (' + frames.length + ' frames, ' + doc.width + '×' + doc.height + ')', 'ok');
    } catch (err) {
      console.error(err);
      toast('GIF export failed: ' + (err && err.message ? err.message : err), 'error');
    }
  }

  async function exportSheet(opts) {
    if (!doc) return;
    try {
      const W = doc.width, H = doc.height, n = doc.frames.length;
      let cols;
      if (opts.layout === 'horizontal') cols = n;
      else if (opts.layout === 'vertical') cols = 1;
      else cols = clamp(Math.round(opts.columns) || Math.ceil(Math.sqrt(n)), 1, n);
      const rows = Math.ceil(n / cols), pad = opts.padding || 0, border = opts.border || 0;
      const sheetW = border * 2 + cols * W + (cols - 1) * pad;
      const sheetH = border * 2 + rows * H + (rows - 1) * pad;
      if (sheetW > 16384 || sheetH > 16384) { toast('The resulting sheet would be larger than 16384 px — reduce padding or size', 'error'); return; }
      const c = document.createElement('canvas');
      c.width = sheetW; c.height = sheetH;
      const x = c.getContext('2d');
      x.imageSmoothingEnabled = false;
      x.clearRect(0, 0, sheetW, sheetH);
      const base = stripExt(doc.name) || 'Sprite';
      const metaFrames = [];
      for (let i = 0; i < n; i++) {
        const col = i % cols, row = Math.floor(i / cols);
        const fx = border + col * (W + pad), fy = border + row * (H + pad);
        x.drawImage(bufToCanvas(getComposite(i)), fx, fy);
        metaFrames.push({
          filename: base + ' ' + i + '.aseprite',
          frame: { x: fx, y: fy, w: W, h: H },
          rotated: false, trimmed: false,
          spriteSourceSize: { x: 0, y: 0, w: W, h: H },
          sourceSize: { w: W, h: H },
          duration: doc.frames[i].duration || 100
        });
      }
      const dirs = ['forward', 'reverse', 'pingpong', 'pingpong_reverse'];
      const json = {
        frames: metaFrames,
        meta: {
          app: 'Psepixel', version: '1.3.0', image: base + '.png', format: 'RGBA8888',
          size: { w: sheetW, h: sheetH }, scale: '1',
          frameTags: (doc.tags || []).map(function (t) {
            return { name: t.name, from: t.from, to: t.to, direction: dirs[t.direction] || 'forward' };
          }),
          layers: doc.layers.slice().reverse().map(function (l) {
            return { name: l.name, opacity: l.opacity == null ? 255 : l.opacity, blendMode: E.BLEND_MODES[l.blendMode || 0] || 'Normal' };
          }),
          slices: []
        }
      };
      const blob = await canvasToBlob(c);
      download(base + '.png', blob, 'image/png');
      setTimeout(function () { download(base + '.json', JSON.stringify(json, null, 2), 'application/json'); }, 200);
      toast('Exported sprite sheet: ' + sheetW + '×' + sheetH + ' px, ' + n + ' frame' + (n === 1 ? '' : 's'), 'ok');
    } catch (err) {
      console.error(err);
      toast('Sprite sheet export failed: ' + (err && err.message ? err.message : err), 'error');
    }
  }

  /* ================================================================== *
   *  Cancel an in-progress stroke (Escape)
   * ================================================================== */

  function cancelStroke() {
    const s = state.stroke;
    if (!s) return;
    state.stroke = null;
    try { view.releasePointerCapture && view.releasePointerCapture(1); } catch (e) { /* ignore */ }
    if (s.type === 'pan') { requestRender(); refreshCursor(); return; }
    if (s.type === 'select-rect' || s.type === 'select-ellipse' || s.type === 'lasso') {
      state.selection = s.base || null;
      requestRender(); updateStatus(); refreshMenus(); refreshCursor();
      return;
    }
    if (s.type === 'move') {
      state.selection = s.origSelection || null;
    }
    state.previewBuf = null;
    const prev = state.history.undoStack.pop();
    if (prev) {
      doc = prev.doc;
      state.selection = state.selection && s.type !== 'move' ? state.selection : (s.type === 'move' ? (s.origSelection || null) : state.selection);
      refreshAll();
    } else {
      requestRender();
    }
    refreshCursor();
  }

  function setBrushSize(n) {
    state.brush.size = clamp(Math.round(n), 1, 64);
    const el = $('opt-size');
    if (el) el.value = state.brush.size;
    requestRender();
  }

  /* ================================================================== *
   *  Keyboard & mouse shortcuts
   * ================================================================== */

  function isTypingTarget(t) {
    if (!t) return false;
    const tag = t.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
  }

  function eventKey(ev) {
    const code = ev.code || '';
    if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
    if (/^Digit[0-9]$/.test(code)) return code.slice(5);
    if (/^Numpad[0-9]$/.test(code)) return code.slice(6);
    const map = {
      'Minus': '-', 'Equal': '=', 'BracketLeft': '[', 'BracketRight': ']',
      'Comma': ',', 'Period': '.', 'Slash': '/', 'Backslash': '\\', 'Semicolon': ';', 'Quote': "'",
      'NumpadAdd': '+', 'NumpadSubtract': '-', 'NumpadMultiply': '*', 'NumpadDivide': '/', 'NumpadDecimal': '.',
      'Space': ' ', 'Enter': 'enter', 'NumpadEnter': 'enter', 'Escape': 'Escape', 'Tab': 'Tab',
      'Delete': 'delete', 'Backspace': 'backspace',
      'ArrowLeft': 'arrowleft', 'ArrowRight': 'arrowright', 'ArrowUp': 'arrowup', 'ArrowDown': 'arrowdown',
      'F1': 'F1'
    };
    if (map[code]) return map[code];
    const key = ev.key || '';
    return key.length === 1 ? key.toLowerCase() : key;
  }

  function onKeyDown(ev) {
    if (modalStack.length) {
      if (ev.key === 'Escape') { ev.preventDefault(); modalStack[modalStack.length - 1].close(); }
      return;
    }
    const lower = eventKey(ev);
    if (!doc) {
      const ctrlKey = ev.ctrlKey || ev.metaKey;
      if (ctrlKey && lower === 'n') { ev.preventDefault(); newSpriteDialog(); return; }
      if (ctrlKey && lower === 'o') { ev.preventDefault(); if ($('file-open')) $('file-open').click(); return; }
      if (lower === 'F1') { ev.preventDefault(); shortcutsDialog(); return; }
      return;
    }
    if (isTypingTarget(ev.target)) return;
    const ctrl = ev.ctrlKey || ev.metaKey, shift = ev.shiftKey, alt = ev.altKey;

    if (lower === ' ') {
      if (!keys.has(' ')) { keys.add(' '); refreshCursor(); requestRender(); }
      ev.preventDefault();
      return;
    }
    if (lower === 'Escape') {
      ev.preventDefault();
      if (state.contour) { state.contour = null; requestRender(); return; }
      if (state.stroke) cancelStroke();
      else if (state.selection) deselect();
      return;
    }
    if (lower === 'F1') { ev.preventDefault(); shortcutsDialog(); return; }
    if (lower === 'Tab') { ev.preventDefault(); toggleTimeline(); return; }

    if (ctrl) {
      if (alt && lower === 'n') { ev.preventDefault(); frameNew(true); return; }
      switch (lower) {
        case 'z': ev.preventDefault(); if (shift) redo(); else undo(); return;
        case 'y': ev.preventDefault(); redo(); return;
        case 'c': ev.preventDefault(); copySelection(false); return;
        case 'x': ev.preventDefault(); cutAction(); return;
        case 'v': ev.preventDefault(); pasteAction(); return;
        case 'a': ev.preventDefault(); selectAll(); return;
        case 'd': ev.preventDefault(); deselect(); return;
        case 'i': if (shift) { ev.preventDefault(); invertSelection(); } return;
        case 'n': ev.preventDefault(); if (shift) layerNew(); else newSpriteDialog(); return;
        case 'o': ev.preventDefault(); if ($('file-open')) $('file-open').click(); return;
        case 's': ev.preventDefault(); if (shift) saveAsDialog(); else exportAse(); return;
        case ',': ev.preventDefault(); settingsDialog('general'); return;
        case 'e': if (shift) { ev.preventDefault(); exportPng(); } return;
        case '0': ev.preventDefault(); fitView(); return;
        case '1': ev.preventDefault(); zoom100(); return;
        case "'": ev.preventDefault(); toggleGrid(); return;
        case '=': case '+': ev.preventDefault(); zoomStep(1); return;
        case '-': case '_': ev.preventDefault(); zoomStep(-1); return;
        default: return;
      }
    }
    if (alt) {
      if (lower === 'n') { ev.preventDefault(); frameNew(false); }
      return;
    }
    if (shift && lower === 'n') { ev.preventDefault(); layerNew(); return; }

    const toolKey = TOOL_KEYS[lower];
    if (toolKey && !shift) { ev.preventDefault(); setTool(toolKey); return; }
    switch (lower) {
      case 'x': if (!shift) { ev.preventDefault(); swapColors(); } return;
      case '[': ev.preventDefault(); setBrushSize(state.brush.size - 1); return;
      case ']': ev.preventDefault(); setBrushSize(state.brush.size + 1); return;
      case 'enter': ev.preventDefault(); togglePlayback(); return;
      case ',': ev.preventDefault(); goFrame(state.frame - 1); return;
      case '.': ev.preventDefault(); goFrame(state.frame + 1); return;
      case 'delete': case 'backspace': ev.preventDefault(); clearSelectionContent(); return;
      case 'arrowleft': ev.preventDefault(); nudgeActive(-(shift ? 8 : 1), 0); return;
      case 'arrowright': ev.preventDefault(); nudgeActive(shift ? 8 : 1, 0); return;
      case 'arrowup': ev.preventDefault(); nudgeActive(0, -(shift ? 8 : 1)); return;
      case 'arrowdown': ev.preventDefault(); nudgeActive(0, shift ? 8 : 1); return;
      case '+': case '=': ev.preventDefault(); zoomStep(1); return;
      case '-': case '_': ev.preventDefault(); zoomStep(-1); return;
      default: break;
    }
  }

  function onKeyUp(ev) {
    if (ev.key === ' ') {
      keys.delete(' ');
      refreshCursor();
      requestRender();
    }
  }

  function bindKeyboard() {
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', function () { keys.clear(); refreshCursor(); });
  }

  /* ================================================================== *
   *  File inputs, drag & drop, viewport size, startup
   * ================================================================== */

  function bindFileUI() {
    $('file-open').addEventListener('change', function () {
      const f = this.files && this.files[0];
      this.value = '';
      if (f) openFileObject(f);
    });
    $('file-palette').addEventListener('change', function () {
      const f = this.files && this.files[0];
      this.value = '';
      if (f) importPaletteFile(f);
    });
    let dragDepth = 0;
    function hasFiles(ev) {
      if (!ev.dataTransfer) return false;
      const types = ev.dataTransfer.types;
      if (!types) return false;
      for (let i = 0; i < types.length; i++) if (types[i] === 'Files') return true;
      return false;
    }
    window.addEventListener('dragenter', function (ev) {
      if (!hasFiles(ev)) return;
      ev.preventDefault();
      dragDepth++;
      $('drop-overlay').hidden = false;
    });
    window.addEventListener('dragover', function (ev) {
      if (!hasFiles(ev)) return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = 'copy';
    });
    window.addEventListener('dragleave', function (ev) {
      if (!hasFiles(ev)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) $('drop-overlay').hidden = true;
    });
    window.addEventListener('drop', function (ev) {
      if (!hasFiles(ev)) return;
      ev.preventDefault();
      dragDepth = 0;
      $('drop-overlay').hidden = true;
      const files = ev.dataTransfer.files;
      if (files && files.length) openFileObject(files[0]);
    });
    window.addEventListener('beforeunload', function (ev) {
      const anyDirty = (doc && state.dirty) || openTabs.some(function (t) { return t.dirty; });
      if (anyDirty) {
        const msg = 'You have unsaved sprite changes. Leave the site?';
        ev.preventDefault();
        ev.returnValue = msg;
        return msg;
      }
    });
  }

  function measureViewport() {
    const r = $('viewport').getBoundingClientRect();
    state.viewW = Math.max(1, Math.floor(r.width));
    state.viewH = Math.max(1, Math.floor(r.height));
  }

  function bindResize() {
    const vp = $('viewport');
    if (window.ResizeObserver) {
      const ro = new ResizeObserver(function () {
        const oldW = state.viewW, oldH = state.viewH;
        measureViewport();
        if (doc && (!oldW || !oldH)) fitView();
        else requestRender();
      });
      ro.observe(vp);
    }
    window.addEventListener('resize', function () {
      measureViewport();
      requestRender();
    });
  }

  async function init() {
    loadSettings();
    applyTheme();
    bindViewport();
    initColorUI();
    initToolbar();
    initMenus();
    initTimeline();
    bindDockUI();
    applyDockSize();
    applyPanelVisibility();
    bindFileUI();
    bindKeyboard();
    bindResize();
    $('btn-login').addEventListener('click', function () {
      if (Auth.isLoggedIn()) Auth.logout(); else Auth.login();
    });
    if ($('home-new')) $('home-new').addEventListener('click', function () { newSpriteDialog(); });
    if ($('home-open')) $('home-open').addEventListener('click', function () { $('file-open').click(); });
    if ($('home-signin')) $('home-signin').addEventListener('click', function () { Auth.login(); });
    // Keep keyboard shortcuts working after clicking toolbar/menu buttons:
    // do not leave focus on buttons (Space / Enter / letter keys are editor shortcuts).
    document.addEventListener('click', function (ev) {
      const b = ev.target && ev.target.closest ? ev.target.closest('button') : null;
      if (b) b.blur();
    });

    state.fg = [26, 29, 36, 255];
    state.bg = [255, 255, 255, 255];
    state.activeSlot = 'fg';

    try { localStorage.removeItem('psepixel.session.v1'); } catch (e) {}
    activeTab = -1;
    doc = null;
    openTabs.length = 0;
    state.history = new E.History(60);
    applyLayoutMode();
    renderTabs();
    updateTitle();
    renderHome();
    setInterval(function () {
      if (!state.selection) return;
      state.ants = (state.ants + 1) % 8;
      requestRender();
    }, ANIM_MS);
    updateTimelineButtons();
    updateAuthUIOnly();
    Auth.init();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

