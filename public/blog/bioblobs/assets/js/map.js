/* Section 3: the interactive t-SNE map of blob embeddings.
   Points are drawn on a canvas. The boxes, rings and lines come from figure_map.py as a transparent image
   on top, shown while the map is at its full extent. Data: assets/data/map.js (window.BB_MAP) and, per
   protein, assets/data/af/<id>.json (loaded on click). */
(function () {
  const M = window.BB_MAP;
  if (!M || !document.getElementById('w-map')) return;
  const h = BB.h;
  const N = M.x.length;
  const GREY = 'rgba(207,204,196,0.6)', INK = '#191919';
  const boxOfCode = new Map(M.boxes.map((b, i) => [b.code, i]));
  const THREE = { A: 'ALA', R: 'ARG', N: 'ASN', D: 'ASP', C: 'CYS', Q: 'GLN', E: 'GLU', G: 'GLY', H: 'HIS', I: 'ILE', L: 'LEU', K: 'LYS', M: 'MET', F: 'PHE', P: 'PRO', S: 'SER', T: 'THR', W: 'TRP', Y: 'TYR', V: 'VAL' };

  const SHORT = { '2.7.11': 'Kinases', '3.1.3': 'Phosphatases', '3.1.1': 'Ester hydrolases', '3.6.4': 'Helicases', '2.3.2': 'E3 ligases', '2.1.1': 'Methyltransferases' };
  const f = BB.frame('w-map');
  const st = { cls: -1, hover: null, pinned: null, sel: null, k: 1, tx: 0, ty: 0 };

  // ---- controls: highlight one class, zoom
  const chips = BB.seg([{ value: -1, label: 'All six classes' }].concat(M.boxes.map((b, i) => ({
    value: i, label: `<span class="swatch" style="background:${b.color};margin-right:5px"></span>${SHORT[b.cls] || b.name}` }))), -1, (v) => { st.cls = v; draw(); });
  const zin = h('button', { class: 'btn', type: 'button', text: '+', 'aria-label': 'Zoom in' });
  const zout = h('button', { class: 'btn', type: 'button', text: '−', 'aria-label': 'Zoom out' });
  const zreset = h('button', { class: 'btn', type: 'button', text: 'Full map' });
  f.controls.append(chips);

  // ---- stage: canvas under the overlay image
  const canvas = h('canvas', { class: 'map-canvas' });
  const overlay = h('img', { class: 'map-overlay', src: 'assets/img/map_overlay.png', alt: '' });
  const stage = h('div', { class: 'map-stage', role: 'img', 'aria-label': 't-SNE map of blob embeddings with six class-specific codes' }, [canvas, overlay, h('span', { class: 'map-zoom' }, [zin, zout, zreset])]);
  stage.style.aspectRatio = `${M.W} / ${M.H}`;
  const info = h('div', { class: 'map-info' });
  const viewerEl = h('div', { class: 'viewer' });
  f.body.append(stage, h('div', { class: 'w-grid map-detail' }, [info, h('div', {}, [viewerEl])]));
  const viewer = new BB.Viewer(viewerEl);
  let active = false;

  // ---- geometry: figure inches (y up) -> canvas pixels, with zoom k and pan tx, ty
  let cw = 0, ch = 0, px = 1;
  const sx = (x) => x * px * st.k + st.tx;
  const sy = (y) => (M.H - y) * px * st.k + st.ty;
  const inv = (X, Y) => [((X - st.tx) / st.k) / px, M.H - ((Y - st.ty) / st.k) / px];
  const full = () => st.k === 1 && st.tx === 0 && st.ty === 0;

  // spatial index in inches, for hover
  const CELL = 0.05, grid = new Map();
  for (let i = 0; i < N; i++) {
    const key = Math.floor(M.x[i] / CELL) * 4096 + Math.floor(M.y[i] / CELL);
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(i);
  }
  function nearest(X, Y, maxPx) {
    const [x, y] = inv(X, Y), rad = maxPx / (px * st.k);
    let best = null, bd = rad * rad;
    for (let gx = Math.floor((x - rad) / CELL); gx <= Math.floor((x + rad) / CELL); gx++) {
      for (let gy = Math.floor((y - rad) / CELL); gy <= Math.floor((y + rad) / CELL); gy++) {
        for (const i of grid.get(gx * 4096 + gy) || []) {
          const d = (M.x[i] - x) ** 2 + (M.y[i] - y) ** 2;
          if (d < bd) { bd = d; best = i; }
        }
      }
    }
    return best;
  }
  function boxAt(X, Y) {
    if (!full()) return null;
    const [x, y] = inv(X, Y);
    for (let b = 0; b < M.boxes.length; b++) {
      const r = M.boxes[b].rect, g = M.boxes[b].ring;
      if ((x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3]) || Math.hypot(x - g[0], y - g[1]) <= g[2]) return b;
    }
    return null;
  }

  // ---- drawing
  const isMotif = (i) => {
    const b = boxOfCode.get(M.code[i]);
    return b != null && (st.cls < 0 || b === st.cls);
  };
  function dot(ctx, i, r) { ctx.moveTo(sx(M.x[i]) + r, sy(M.y[i])); ctx.arc(sx(M.x[i]), sy(M.y[i]), r, 0, 2 * Math.PI); }
  function draw() {
    const dpr = window.devicePixelRatio || 1;
    cw = stage.clientWidth; ch = cw * M.H / M.W; px = cw / M.W;
    if (canvas.width !== Math.round(cw * dpr)) { canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr); }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    const f0 = cw / 948 * Math.sqrt(st.k);                     // sizes match the static figure at full width
    const code = st.hover != null ? M.boxes[st.hover].code : st.pinned != null ? M.boxes[st.pinned].code : null;
    ctx.globalAlpha = code != null ? 0.3 : 1;
    // grey: everything not coloured
    ctx.fillStyle = GREY; ctx.beginPath();
    for (let i = 0; i < N; i++) if (M.cls[i] < 0 || (st.cls >= 0 && M.cls[i] !== st.cls)) dot(ctx, i, 1.0 * f0);
    ctx.fill();
    // the six classes
    M.boxes.forEach((b, c) => {
      if (st.cls >= 0 && c !== st.cls) return;
      ctx.fillStyle = b.color; ctx.globalAlpha = (code != null ? 0.3 : 1) * 0.6; ctx.beginPath();
      for (let i = 0; i < N; i++) if (M.cls[i] === c) dot(ctx, i, 1.5 * f0);
      ctx.fill();
    });
    // blobs with a class-specific code, outlined
    const outlined = (want, r) => {
      M.boxes.forEach((b) => {
        ctx.fillStyle = b.color; ctx.strokeStyle = INK; ctx.lineWidth = 0.45 * f0; ctx.beginPath();
        for (let i = 0; i < N; i++) if (M.code[i] === b.code && want(i)) dot(ctx, i, r);
        ctx.fill(); ctx.stroke();
      });
    };
    ctx.globalAlpha = code != null ? 0.3 : 0.95;
    outlined(isMotif, 2.6 * f0);
    if (code != null) { ctx.globalAlpha = 1; outlined((i) => M.code[i] === code, 3.4 * f0); }
    // the selected blob
    if (st.sel != null) {
      ctx.globalAlpha = 1; ctx.strokeStyle = INK; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(sx(M.x[st.sel]), sy(M.y[st.sel]), 7, 0, 2 * Math.PI); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    overlay.style.opacity = full() ? 1 : 0;
    zreset.disabled = full();
  }
  const redraw = BB.raf(draw);
  window.addEventListener('resize', redraw);

  // ---- blob text
  const P = (i) => M.proteins[M.prot[i]];
  const blobRes = (i) => [...P(i).blobs[M.blob[i]]].sort((a, b) => a - b);
  const label = (p, r) => p.seq[r] + (r + 1);
  function context(p, res) {                                  // blob residues in bold capitals, neighbours lower case
    const set = new Set(res), segs = [];
    for (const r of res) {
      const lo = Math.max(0, r - 3), hi = Math.min(p.seq.length - 1, r + 3);
      if (segs.length && lo <= segs[segs.length - 1][1] + 1) segs[segs.length - 1][1] = Math.max(segs[segs.length - 1][1], hi);
      else segs.push([lo, hi]);
    }
    return segs.map(([lo, hi]) => {
      let s = '';
      for (let r = lo; r <= hi; r++) s += set.has(r) ? `<b>${p.seq[r]}</b>` : p.seq[r].toLowerCase();
      return s;
    }).join('<span class="gap">…</span>');
  }
  const className = (ec) => { const b = M.boxes.find((x) => x.cls === ec); return b ? `${b.name} (EC ${ec})` : `EC ${ec}`; };
  function codeNote(i) {
    const b = boxOfCode.get(M.code[i]);
    return b == null ? `code ${M.code[i]}` : `code ${M.code[i]} (${SHORT[M.boxes[b].cls].toLowerCase()})`;
  }

  // ---- tooltip, hover and click
  function showTip(i, ev) {
    const p = P(i), res = blobRes(i);
    BB.tip.show(`<b>${p.id}</b> · ${className(p.ec)}<br>${codeNote(i)}<br>` +
      (res.length ? `${res.map((r) => label(p, r)).join(', ')}<br><span class="mono">${context(p, res)}</span>` : 'no residue with membership ≥ 0.5'), ev);
  }
  let drag = null;
  const local = (ev) => { const b = stage.getBoundingClientRect(); return [ev.clientX - b.left, ev.clientY - b.top]; };
  stage.addEventListener('pointerdown', (ev) => { if (ev.target.closest('button')) return; drag = { x: ev.clientX, y: ev.clientY, tx: st.tx, ty: st.ty, moved: false }; stage.setPointerCapture(ev.pointerId); });
  stage.addEventListener('pointermove', (ev) => {
    if (drag) {
      const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
      if (drag.moved && st.k > 1) { st.tx = drag.tx + dx; st.ty = drag.ty + dy; clampPan(); redraw(); BB.tip.hide(); return; }
    }
    const [X, Y] = local(ev);
    const b = boxAt(X, Y);
    if (b !== st.hover) { st.hover = b; redraw(); }
    if (b != null) { stage.style.cursor = 'pointer'; BB.tip.show(`<b>${M.boxes[b].name}</b><br>blobs with code ${M.boxes[b].code} are outlined`, ev); return; }
    const i = nearest(X, Y, 7);
    stage.style.cursor = i != null ? 'pointer' : st.k > 1 ? 'grab' : 'default';
    if (i != null) showTip(i, ev); else BB.tip.hide();
  });
  stage.addEventListener('pointerleave', () => { if (st.hover != null) { st.hover = null; redraw(); } BB.tip.hide(); });
  stage.addEventListener('pointerup', (ev) => {
    if (ev.target.closest('button')) return;
    const moved = drag && drag.moved;
    drag = null;
    if (moved) return;
    const [X, Y] = local(ev);
    const b = boxAt(X, Y);
    if (b != null) { st.pinned = st.pinned === b ? null : b; select(M.boxes[b].example); return; }
    const i = nearest(X, Y, 7);
    if (i != null) select(i);
    else if (st.pinned != null) { st.pinned = null; redraw(); }      // a click on empty space clears the highlight
  });

  // ---- zoom
  function clampPan() {
    st.tx = Math.min(0, Math.max(cw - cw * st.k, st.tx));
    st.ty = Math.min(0, Math.max(ch - ch * st.k, st.ty));
  }
  function zoomAt(factor, X, Y) {
    const k = Math.min(12, Math.max(1, st.k * factor));
    st.tx = X - (X - st.tx) * (k / st.k); st.ty = Y - (Y - st.ty) * (k / st.k); st.k = k;
    if (k === 1) { st.tx = 0; st.ty = 0; }
    clampPan(); redraw();
  }
  zin.addEventListener('click', () => zoomAt(1.6, cw / 2, ch / 2));
  zout.addEventListener('click', () => zoomAt(1 / 1.6, cw / 2, ch / 2));
  zreset.addEventListener('click', () => { st.k = 1; st.tx = 0; st.ty = 0; redraw(); });
  stage.addEventListener('wheel', (ev) => {                  // only with ctrl or cmd, so the page still scrolls
    if (!(ev.ctrlKey || ev.metaKey)) return;
    ev.preventDefault();
    const [X, Y] = local(ev);
    zoomAt(Math.exp(-ev.deltaY * 0.002), X, Y);
  }, { passive: false });

  // ---- the selected blob: text and 3D
  const cache = new Map();
  function toEnzyme(p, s) {
    const n = p.seq.length, lines = [], ca = [];
    let serial = 1;
    const atom = (name, resi, xyz) => {
      const nm = name.length < 4 ? ' ' + name.padEnd(3) : name;
      lines.push(`ATOM  ${String(serial++).padStart(5)} ${nm} ${THREE[p.seq[resi]] || 'UNK'} A${String(resi + 1).padStart(4)}    ` +
        xyz.map((v) => (v / 10).toFixed(3).padStart(8)).join('') + `  1.00  0.00          ${name[0].padStart(2)}`);
    };
    const names = ['N', 'CA', 'C', 'O'];
    for (let r = 0; r < n; r++) {
      for (let a = 0; a < 4; a++) atom(names[a], r, s.bb.slice((r * 4 + a) * 3, (r * 4 + a) * 3 + 3));
      ca.push(s.bb.slice((r * 4 + 1) * 3, (r * 4 + 1) * 3 + 3).map((v) => v / 10));
      for (const sc of s.sc[r] || []) atom(sc[0], r, sc.slice(1));
    }
    return { id: p.id, seq: p.seq, pdb: lines.join('\n') + '\nEND\n', ca, resnums: Array.from({ length: n }, (_, r) => r + 1) };
  }
  function colourOf(i) {
    const b = boxOfCode.get(M.code[i]);
    return b != null ? M.boxes[b].color : M.cls[i] >= 0 ? M.boxes[M.cls[i]].color : '#257de0';
  }
  function select(i) {
    st.sel = i; redraw();
    const p = P(i), res = blobRes(i);
    BB.clear(info);
    info.append(
      h('div', { class: 'map-title', html: `<a href="https://www.uniprot.org/uniprotkb/${p.id}/entry">${p.id}</a> · ${className(p.ec)}` }),
      h('p', { class: 'readout', html: `${codeNote(i)[0].toUpperCase() + codeNote(i).slice(1)}` + (res.length ? ` · <b>${res.map((r) => label(p, r)).join(', ')}</b>` : '') }),
      h('p', { class: 'mono map-seq', html: res.length ? context(p, res) : '' }),
    );
    if (!p.s) {
      info.append(h('p', { class: 'readout muted', text: 'No 3D model for this protein.' }));
      return;
    }
    showStructure(i);
  }
  async function showStructure(i) {
    if (!active) return;
    const p = P(i);
    try {
      if (!cache.has(p.id)) {
        const r = await fetch(`assets/data/af/${p.id}.json`);
        cache.set(p.id, toEnzyme(p, await r.json()));
      }
    } catch (err) { return; }
    if (st.sel !== i) return;
    const e = cache.get(p.id), res = blobRes(i), col = colourOf(i);
    viewer.load(e);
    viewer.paint({ colors: new Map(res.map((r) => [r, col])), sticks: new Set(res), labels: res, focus: res, focusPad: 14, focusKey: `${p.id}:${M.blob[i]}` });
  }

  const start = M.boxes.find((b) => b.cls === '2.7.11');
  draw();
  select(start ? start.example : 0);
  BB.whenVisible(f.fig, () => { active = true; draw(); if (st.sel != null) showStructure(st.sel); });
})();
