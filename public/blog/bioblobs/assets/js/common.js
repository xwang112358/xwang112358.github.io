/* Shared helpers for the BioBlobs blog widgets. No dependencies except 3Dmol for the viewers. */
(function () {
  'use strict';
  const BB = (window.BB = {});
  const DATA = window.BB_DATA;
  const SVG_NS = 'http://www.w3.org/2000/svg';

  /* ---------- DOM ---------- */
  BB.h = function (tag, attrs, children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) el.setAttribute(k, v);
    }
    for (const c of [].concat(children || [])) if (c) el.append(c);
    return el;
  };
  BB.s = function (tag, attrs, parent) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'text') el.textContent = v;
      else if (k === 'style') el.style.cssText = v;
      else if (v != null) el.setAttribute(k, v);
    }
    if (parent) parent.append(el);
    return el;
  };
  BB.clear = function (el) { while (el.firstChild) el.firstChild.remove(); };

  /* A figure's frame: title bar, then its caption, then the controls row and the body. */
  BB.frame = function (id, opts) {
    const fig = document.getElementById(id);
    const caption = fig.querySelector('figcaption');
    const head = BB.h('div', { class: 'w-head' }, [BB.h('div', { class: 'w-title', text: fig.dataset.title })]);
    if (opts && opts.tag) head.append(BB.h('span', { class: 'w-tag', text: opts.tag }));
    const controls = BB.h('div', { class: 'w-controls' });
    const body = BB.h('div', { class: 'w-body' });
    fig.insertBefore(head, caption);
    fig.append(controls, body);
    return { fig, head, controls, body };
  };

  BB.slider = function (label, min, max, step, value, format, oninput) {
    const out = BB.h('output', { text: format(value) });
    const input = BB.h('input', { type: 'range', min, max, step, value, 'aria-label': label });
    input.addEventListener('input', () => { out.textContent = format(+input.value); oninput(+input.value); });
    const el = BB.h('label', { class: 'ctl' }, [BB.h('span', { html: label }), input, out]);
    el.set = (v) => { input.value = v; out.textContent = format(+v); };
    return el;
  };

  BB.seg = function (items, value, onchange) {
    const el = BB.h('div', { class: 'seg', role: 'group' });
    const buttons = items.map((it) => {
      const b = BB.h('button', { type: 'button', html: it.label, 'aria-pressed': String(it.value === value) });
      b.addEventListener('click', () => { el.set(it.value); onchange(it.value); });
      el.append(b);
      return b;
    });
    el.set = (v) => buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(items[i].value === v)));
    return el;
  };

  /* ---------- tooltip ---------- */
  const tipEl = document.getElementById('tooltip');
  BB.tip = {
    show(html, evt) {
      tipEl.innerHTML = html;
      tipEl.classList.add('on');
      const pad = 12, w = tipEl.offsetWidth, hgt = tipEl.offsetHeight;
      let x = evt.clientX + pad, y = evt.clientY + pad;
      if (x + w > window.innerWidth - 4) x = evt.clientX - w - pad;
      if (y + hgt > window.innerHeight - 4) y = evt.clientY - hgt - pad;
      tipEl.style.left = Math.max(4, x) + 'px';
      tipEl.style.top = Math.max(4, y) + 'px';
    },
    hide() { tipEl.classList.remove('on'); },
  };

  /* ---------- colors and theme ---------- */
  BB.css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  BB.blobVar = (k) => `var(--series-${(k % 8) + 1})`;
  BB.blobHex = (k) => BB.css(`--series-${(k % 8) + 1}`);
  const toRgb = (hex) => { const n = parseInt(hex.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  BB.mix = function (a, b, t) {
    const A = toRgb(a), B = toRgb(b);
    const c = A.map((v, i) => Math.round(v + (B[i] - v) * Math.max(0, Math.min(1, t))));
    return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
  };
  const themeListeners = [];
  BB.onTheme = (fn) => themeListeners.push(fn);
  const fireTheme = () => themeListeners.forEach((fn) => fn());
  const toggle = document.getElementById('theme-toggle');
  const isDark = () => {
    const forced = document.documentElement.dataset.theme;
    return forced ? forced === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
  };
  const syncToggle = () => toggle.setAttribute('aria-pressed', String(isDark()));
  toggle.addEventListener('click', () => {
    const next = isDark() ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch (e) { /* storage blocked: the choice lasts for this page only */ }
    syncToggle(); fireTheme();
  });
  syncToggle();
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { syncToggle(); fireTheme(); });

  /* ---------- enzymes ---------- */
  BB.data = DATA;
  BB.enzyme = (id) => DATA.enzymes[id];
  BB.resLabel = (e, i) => e.seq[i] + e.resnums[i];
  BB.dist = (e, i, j) => Math.hypot(e.ca[i][0] - e.ca[j][0], e.ca[i][1] - e.ca[j][1], e.ca[i][2] - e.ca[j][2]);
  BB.shortName = (e) => e.name.replace(/\s*\(.*\)\s*$/, '');
  const enzymeListeners = [];
  const selects = [];
  BB.state = { enzyme: DATA.order[0] };
  BB.onEnzyme = (fn) => enzymeListeners.push(fn);
  BB.setEnzyme = function (id) {
    BB.state.enzyme = id;
    selects.forEach((s) => { s.value = id; });
    enzymeListeners.forEach((fn) => fn(BB.enzyme(id)));
  };
  BB.enzymeSelect = function () {
    const sel = BB.h('select', { 'aria-label': 'Example enzyme' });
    for (const id of DATA.order) {
      const e = DATA.enzymes[id];
      sel.append(BB.h('option', { value: id, text: `${BB.shortName(e)} (${e.pdb_id.toUpperCase()}, ${e.n_res} residues)` }));
    }
    sel.value = BB.state.enzyme;
    sel.addEventListener('change', () => BB.setEnzyme(sel.value));
    selects.push(sel);
    return BB.h('label', { class: 'ctl' }, [BB.h('span', { text: 'Enzyme' }), sel]);
  };

  /* Hoyer-Square value of one membership vector over its n candidates. */
  BB.hoyer = function (values, n) {
    let l1 = 0, l2 = 0;
    for (const v of values) { l1 += v; l2 += v * v; }
    return l2 > 0 ? (l1 * l1) / l2 / n : 1;
  };

  /* ---------- lazy start ---------- */
  BB.whenVisible = function (el, fn) {
    if (!('IntersectionObserver' in window)) { fn(); return; }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((en) => en.isIntersecting)) { io.disconnect(); fn(); }
    }, { rootMargin: '300px' });
    io.observe(el);
  };
  BB.raf = function (fn) {
    let queued = false;
    return function () {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; fn(); });
    };
  };

  /* ---------- 3D structure viewer ---------- */
  BB.Viewer = class {
    constructor(el) {
      this.el = el;
      this.v = null;
      this.enzyme = null;
      this.last = null;
      this.ok = Boolean(window.$3Dmol);
      if (!this.ok) el.append(BB.h('div', { class: 'viewer-note', text: 'The 3D viewer could not start in this browser.' }));
      BB.onTheme(() => { if (this.v && this.last) this.paint(this.last); });
      window.addEventListener('resize', () => { if (this.v) { this.v.resize(); this.v.render(); } });
    }
    load(enzyme) {
      if (!this.ok) return;
      try {
        if (!this.v) this.v = $3Dmol.createViewer(this.el, { backgroundColor: BB.css('--surface-1'), antialias: true });
      } catch (err) {
        this.ok = false;
        this.el.append(BB.h('div', { class: 'viewer-note', text: 'The 3D viewer needs WebGL, which this browser does not provide.' }));
        return;
      }
      if (this.enzyme === enzyme) return;
      this.enzyme = enzyme;
      this.index = new Map(enzyme.resnums.map((r, i) => [r, i]));
      this.v.clear();
      this.v.addModel(enzyme.pdb, 'pdb');
      this.v.zoomTo();
    }
    /* spec: {colors: Map(index -> hex), sticks: Set(index), spheres: [{index, color, radius}],
              labels: [index], shell: {index, radius, color}, focus: [index]} */
    paint(spec) {
      if (!this.ok || !this.v) return;
      this.last = spec;
      const e = this.enzyme, v = this.v, base = BB.css('--structure');
      const colors = spec.colors || new Map();
      const idx = (atom) => this.index.get(atom.resi);
      const colorOf = (atom) => colors.get(idx(atom)) || base;
      v.setBackgroundColor(BB.css('--surface-1'));
      v.removeAllShapes();
      v.removeAllLabels();
      v.setStyle({}, { cartoon: { colorfunc: colorOf, opacity: 1 } });
      const sticks = spec.sticks || new Set();
      if (sticks.size) {
        v.addStyle({ predicate: (atom) => sticks.has(idx(atom)) }, { stick: { colorfunc: colorOf, radius: 0.22 } });
      }
      for (const s of spec.spheres || []) {
        const c = e.ca[s.index];
        v.addSphere({ center: { x: c[0], y: c[1], z: c[2] }, radius: s.radius || 1.3, color: s.color });
      }
      if (spec.shell) {
        const c = e.ca[spec.shell.index];
        const center = { x: c[0], y: c[1], z: c[2] };
        // a translucent fill plus a wireframe outline, so the radius stays visible against the cartoon
        v.addSphere({ center, radius: spec.shell.radius, color: spec.shell.color, opacity: 0.3 });
        v.addSphere({ center, radius: spec.shell.radius, color: spec.shell.color, wireframe: true, linewidth: 1, opacity: 0.55 });
      }
      for (const i of spec.labels || []) {
        const c = e.ca[i];
        v.addLabel(BB.resLabel(e, i), {
          position: { x: c[0], y: c[1], z: c[2] }, fontSize: 11, inFront: true,
          fontColor: BB.css('--surface-1'), backgroundColor: BB.css('--text-primary'), backgroundOpacity: 0.82,
        });
      }
      if (spec.focus && spec.focus.length && spec.focusKey !== this.focusKey) {
        this.focusKey = spec.focusKey;
        // focusPad (Å) widens the view to the residues around the focus, so the zoom keeps some context
        let focus = spec.focus;
        if (spec.focusPad) {
          const pts = spec.focus.map((i) => e.ca[i]).filter((c) => c && c.every(Number.isFinite));
          const near = (c) => c && pts.some((q) => (c[0] - q[0]) ** 2 + (c[1] - q[1]) ** 2 + (c[2] - q[2]) ** 2 <= spec.focusPad ** 2);
          focus = e.ca.map((c, i) => (near(c) ? i : -1)).filter((i) => i >= 0);
        }
        v.zoomTo({ resi: focus.map((i) => e.resnums[i]) }, 400);
      }
      v.render();
    }
    reset() { if (this.v) { this.focusKey = null; this.v.zoomTo(); this.v.render(); } }
  };
})();
