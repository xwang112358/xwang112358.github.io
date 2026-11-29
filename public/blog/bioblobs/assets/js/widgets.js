/* The six widgets of the BioBlobs blog. Data: window.BB_DATA (see build/make_data.py). */
(function () {
  'use strict';
  const BB = window.BB, D = BB.data, h = BB.h, s = BB.s;
  const K = D.model.K, THRESH = 0.5;
  const fmt = (v, d) => Number(v).toFixed(d == null ? 2 : d);
  const pct = (v) => (v * 100 < 10 ? (v * 100).toFixed(1) : Math.round(v * 100)) + '%';
  const sigmoid = (x) => 1 / (1 + Math.exp(-x));

  /* Residues with membership >= 0.5 in each blob of a K x N matrix. */
  const hardBlobs = (M) => M.map((row) => row.reduce((acc, v, i) => (v >= THRESH ? (acc.push(i), acc) : acc), []));
  /* Colors and sticks for a structure, given blobs to show. */
  function structureSpec(e, M, show) {
    const colors = new Map(), sticks = new Set();
    const base = BB.css('--structure');
    for (let i = 0; i < e.n_res; i++) {
      let best = -1, bestV = 0;
      for (let k = 0; k < M.length; k++) if (show(k) && M[k][i] > bestV) { bestV = M[k][i]; best = k; }
      if (best < 0 || bestV < 0.05) continue;
      colors.set(i, bestV >= THRESH ? BB.blobHex(best) : BB.mix(base, BB.blobHex(best), bestV));
      if (bestV >= THRESH) sticks.add(i);
    }
    for (const i of e.catalytic) {
      sticks.add(i);
      if (!colors.has(i)) colors.set(i, BB.css('--text-muted'));
    }
    return { colors, sticks, labels: e.catalytic };
  }
  const legendKey = (cls, style, text) => h('span', { class: 'key' }, [h('span', { class: cls, style }), h('span', { html: text })]);

  /* =============================== 1. dilution =============================== */
  (function dilution() {
    const f = BB.frame('w-dilution');
    f.controls.remove();
    const e = BB.enzyme(D.order[0]);
    const site = new Set(e.catalytic);
    const share = site.size / e.n_res;

    const viewerEl = h('div', { class: 'viewer' });
    const tiles = h('div', { class: 'tiles' }, [
      h('div', { class: 'tile' }, [h('div', { class: 'v', text: `${site.size} of ${e.n_res}` }), h('div', { class: 'l', text: 'catalytic residues' })]),
      h('div', { class: 'tile' }, [h('div', { class: 'v', text: pct(share) }), h('div', { class: 'l', text: 'their share of the averaged embedding' })]),
    ]);
    const strip = h('div', { class: 'residue-strip large' });
    for (let i = 0; i < e.n_res; i++) strip.append(h('i', { class: site.has(i) ? 'site' : null, 'data-i': i }));
    strip.addEventListener('mousemove', (evt) => {
      const i = evt.target.dataset && evt.target.dataset.i;
      if (i == null) { BB.tip.hide(); return; }
      BB.tip.show(`<b>${BB.resLabel(e, +i)}</b><br>${site.has(+i) ? 'catalytic residue' : 'other residue'}`, evt);
    });
    strip.addEventListener('mouseleave', BB.tip.hide);
    const legend = h('div', { class: 'legend' }, [
      legendKey('swatch', 'background:var(--series-2)', 'catalytic residue'),
      legendKey('swatch', 'background:var(--neutral-mark)', 'other residue'),
    ]);
    const readout = h('p', { class: 'readout', html:
      `<b>${e.name}</b> (PDB ${e.pdb_id.toUpperCase()})` });
    f.body.append(h('div', { class: 'w-grid' }, [
      h('div', {}, [viewerEl]),
      h('div', {}, [tiles, strip, legend, readout]),
    ]));

    const viewer = new BB.Viewer(viewerEl);
    let active = false;
    function paintViewer() {
      if (!active) return;
      const color = BB.css('--series-2');
      viewer.load(e);
      viewer.paint({
        colors: new Map(e.catalytic.map((i) => [i, color])), sticks: site,
        spheres: e.catalytic.map((i) => ({ index: i, color, radius: 1.5 })),
      });
    }
    BB.onTheme(paintViewer);
    BB.whenVisible(f.fig, () => { active = true; paintViewer(); });
  })();

  /* =============================== 2.1 seeds =============================== */
  (function seeds() {
    // one figure with two steps: seed selection (here) and blob expansion (the next widget)
    const f = BB.frame('w-partition');
    f.controls.append(BB.enzymeSelect());
    f.body.remove();
    const sub = (title) => {
      const controls = h('div', { class: 'w-controls' }), body = h('div', { class: 'w-body' });
      f.fig.append(h('div', { class: 'w-sub' }, [h('div', { class: 'w-subtitle', html: title }), controls, body]));
      return { fig: f.fig, controls, body };
    };
    const step1 = sub('Step 1 · Seed selection, one seed at a time');
    BB.partition = { fig: f.fig, step2: sub('Step 2 · Blob expansion around one seed'), onPick: null };
    const st = { e: BB.enzyme(BB.state.enzyme), step: 0, tau: D.model.tau[1] };   // the released model's final temperature
    const next = h('button', { class: 'btn primary', type: 'button', text: 'Pick next seed' });
    const reset = h('button', { class: 'btn', type: 'button', text: 'Reset' });
    step1.controls.append(next, reset);
    const chartBox = h('div');
    const viewerEl = h('div', { class: 'viewer' });
    const readout = h('p', { class: 'readout' });
    const legend = h('div', { class: 'legend' }, [
      legendKey('swatch', 'background:var(--series-1);border-radius:50%', 'picked seed'),
      legendKey('swatch', 'background:var(--neutral-mark)', 'not picked'),
    ]);
    step1.body.append(h('div', { class: 'w-grid wide-left' }, [h('div', {}, [chartBox, legend, readout]), h('div', {}, [viewerEl])]));
    const viewer = new BB.Viewer(viewerEl);
    let active = false;

    const order = () => st.e.released.seeds;
    function drawChart() {
      const e = st.e, n = e.n_res, scores = e.released.seed_scores;
      const W = 560, H = 312, L = 44, R = 8, top = 46, hA = 96, gap = 44, hB = 96;
      const x = (i) => L + ((i + 0.5) / n) * (W - L - R), bw = Math.max(1, (W - L - R) / n - 0.4);
      BB.clear(chartBox);
      const svg = s('svg', { class: 'chart', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Seed scores and softmax weights along the sequence' }, chartBox);
      const lo = Math.min(...scores), hi = Math.max(...scores);
      const picked = new Map(order().slice(0, st.step).map((r, k) => [r, k]));
      // softmax over the residues still available
      let z = 0; const w = new Array(n).fill(0);
      for (let i = 0; i < n; i++) if (!picked.has(i)) { w[i] = Math.exp((scores[i] - hi) / st.tau); z += w[i]; }
      for (let i = 0; i < n; i++) w[i] /= z;
      const baseA = top + hA, baseB = top + hA + gap + hB;
      s('text', { x: L, y: 12, class: 'strong', text: 'Seed score of every residue' }, svg);
      s('text', { x: L, y: baseA + 36, class: 'strong', text: st.step < K ? `Softmax weights for pick ${st.step + 1}` : 'All eight seeds are picked' }, svg);
      s('line', { x1: L, x2: W - R, y1: baseA, y2: baseA, class: 'axis' }, svg);
      s('line', { x1: L, x2: W - R, y1: baseB, y2: baseB, class: 'axis' }, svg);
      s('text', { x: L - 6, y: top + 4, 'text-anchor': 'end', text: fmt(hi, 1) }, svg);
      s('text', { x: L - 6, y: baseA, 'text-anchor': 'end', text: fmt(lo, 1) }, svg);
      s('text', { x: L - 6, y: baseB - hB + 4, 'text-anchor': 'end', text: '1' }, svg);
      s('text', { x: L - 6, y: baseB, 'text-anchor': 'end', text: '0' }, svg);
      for (let t = 50; t < n; t += 50) s('text', { x: x(t - 1), y: baseB + 14, 'text-anchor': 'middle', text: String(e.resnums[t - 1]) }, svg);
      s('text', { x: W - R, y: baseB + 28, 'text-anchor': 'end', text: 'residue number' }, svg);
      for (let i = 0; i < n; i++) {
        const k = picked.get(i);
        const hgt = 2 + ((scores[i] - lo) / (hi - lo || 1)) * (hA - 2);
        s('rect', { x: x(i) - bw / 2, y: baseA - hgt, width: k == null ? bw : Math.max(bw, 2.4), height: hgt, style: `fill:${k == null ? 'var(--neutral-mark)' : BB.blobVar(k)}` }, svg);
        if (st.step < K && w[i] > 0.002) {
          const hb = Math.max(1.5, w[i] * hB);
          s('rect', { x: x(i) - Math.max(bw, 2.4) / 2, y: baseB - hb, width: Math.max(bw, 2.4), height: hb, rx: 1, style: `fill:${BB.blobVar(st.step)}` }, svg);
        }
      }
      // numbered markers, pushed apart when seeds sit next to each other
      const marks = [...picked].map(([r, k]) => ({ r, k, mx: x(r) })).sort((p, q) => p.mx - q.mx);
      for (let j = 1; j < marks.length; j++) if (marks[j].mx - marks[j - 1].mx < 15) marks[j].mx = marks[j - 1].mx + 15;
      const over = marks.length ? marks[marks.length - 1].mx - (W - R - 7) : 0;
      if (over > 0) marks.forEach((m) => { m.mx -= over; });
      for (const m of marks) {
        const barTop = baseA - (2 + ((scores[m.r] - lo) / (hi - lo || 1)) * (hA - 2));
        s('polyline', { points: `${x(m.r)},${barTop} ${x(m.r)},${Math.min(barTop, top + 3)} ${m.mx},${top - 1.5}`,
          style: `fill:none;stroke:${BB.blobVar(m.k)};stroke-width:1;stroke-linejoin:round` }, svg);
        s('circle', { cx: m.mx, cy: top - 8, r: 6.5, style: `fill:${BB.blobVar(m.k)}` }, svg);
        s('text', { x: m.mx, y: top - 4.6, 'text-anchor': 'middle', style: 'fill:#fff;font-size:9.5px;font-weight:700', text: String(m.k + 1) }, svg);
      }
      let lastLabel = -100;
      for (const i of e.catalytic) {
        s('line', { x1: x(i), x2: x(i), y1: baseA + 2, y2: baseA + 8, style: 'stroke:var(--catalytic);stroke-width:1.5' }, svg);
        if (x(i) - lastLabel > 32) { s('text', { x: x(i), y: baseA + 18, 'text-anchor': 'middle', style: 'font-size:9.5px;fill:var(--text-primary)', text: BB.resLabel(e, i) }, svg); lastLabel = x(i); }
      }
      // hover layer
      const hover = s('rect', { x: L, y: top - 14, width: W - L - R, height: baseB - top + 14, fill: 'transparent' }, svg);
      const cross = s('line', { y1: top, y2: baseB, style: 'stroke:var(--text-muted);stroke-width:1;visibility:hidden' }, svg);
      hover.addEventListener('mousemove', (ev) => {
        const box = svg.getBoundingClientRect();
        const px = ((ev.clientX - box.left) / box.width) * W;
        const i = Math.max(0, Math.min(n - 1, Math.floor(((px - L) / (W - L - R)) * n)));
        cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.style.visibility = 'visible';
        const k = picked.get(i);
        BB.tip.show(`<b>${BB.resLabel(e, i)}</b>${e.catalytic.includes(i) ? ' · catalytic' : ''}<br>seed score ${fmt(scores[i])}` +
          (k != null ? `<br>seed ${k + 1}` : st.step < K ? `<br>weight for pick ${st.step + 1}: ${fmt(w[i], 3)}` : ''), ev);
      });
      hover.addEventListener('mouseleave', () => { cross.style.visibility = 'hidden'; BB.tip.hide(); });

      if (st.step === 0) {
        readout.innerHTML = 'No seed picked yet.';
      } else {
        const r = order()[st.step - 1];
        const near = Math.min(...e.catalytic.map((c) => BB.dist(e, r, c)));
        const hits = order().slice(0, st.step).filter((q) => e.catalytic.includes(q)).length;
        readout.innerHTML = `<b>Seed ${st.step}: ${BB.resLabel(e, r)}</b>, ` +
          (e.catalytic.includes(r) ? 'catalytic.' : `${fmt(near, 1)} Å from a catalytic residue.`) + ` Catalytic seeds so far: ${hits} of ${st.step}.`;
      }
      next.disabled = st.step >= K;
    }
    function drawViewer() {
      if (!active) return;
      viewer.load(st.e);
      const colors = new Map(), sticks = new Set(st.e.catalytic);
      for (const i of st.e.catalytic) colors.set(i, BB.css('--text-muted'));
      const spheres = order().slice(0, st.step).map((r, k) => ({ index: r, color: BB.blobHex(k), radius: 1.5 }));
      viewer.paint({ colors, sticks, spheres, labels: st.e.catalytic });
    }
    const drawAll = () => { drawChart(); drawViewer(); };
    next.addEventListener('click', () => { if (st.step < K) { st.step++; drawAll(); if (BB.partition.onPick) BB.partition.onPick(st.step - 1); } });
    reset.addEventListener('click', () => { st.step = 0; drawAll(); });
    BB.onEnzyme((e) => { st.e = e; st.step = 0; drawAll(); });
    BB.onTheme(drawViewer);
    drawChart();
    BB.whenVisible(f.fig, () => { active = true; drawViewer(); });
  })();

  /* =============================== 2.2 expansion =============================== */
  (function expand() {
    const f = BB.partition.step2;
    const M0 = D.model;
    const st = { e: BB.enzyme(BB.state.enzyme), k: 0, r: M0.radius, lam: M0.proximity_bias, tau: M0.tau[1] };
    const seedSeg = BB.seg(Array.from({ length: K }, (_, k) => ({ value: k, label: `<span class="swatch" style="background:${BB.blobVar(k)};margin-right:5px"></span>${k + 1}` })), st.k, (v) => { st.k = v; draw(true); });
    const fixed = (label, value) => h('span', { class: 'ctl fixed' }, [h('span', { html: label }), h('b', { text: value })]);
    f.controls.append(h('label', { class: 'ctl' }, [h('span', { text: 'Seed' }), seedSeg]),
      fixed('Radius <i>r</i>', `${st.r} Å`), fixed('Proximity weight λ<sub>ρ</sub>', fmt(st.lam)), fixed('Temperature τ<sub>mem</sub>', fmt(st.tau)));
    const tiles = h('div', { class: 'tiles' });
    const chartBox = h('div');
    const viewerEl = h('div', { class: 'viewer' });
    const candKey = legendKey('swatch', 'background:var(--series-1);border-radius:50%', 'inside the radius');
    const legend = h('div', { class: 'legend' }, [
      candKey,
      legendKey('swatch', 'background:var(--neutral-mark);border-radius:50%', 'outside the radius'),
      legendKey('swatch ring', '', 'catalytic residue'),
    ]);
    f.body.append(tiles, h('div', { class: 'w-grid' }, [h('div', {}, [chartBox, legend]), h('div', {}, [viewerEl])]));
    const viewer = new BB.Viewer(viewerEl);
    let active = false;

    function compute() {
      const e = st.e, seed = e.released.seeds[st.k], a = e.released.attention[st.k];
      const rows = [];
      for (let i = 0; i < e.n_res; i++) {
        const d = BB.dist(e, seed, i), cand = d <= st.r || i === seed;
        const rho = Math.max(0, 1 - d / st.r);
        const m = i === seed ? 1 : cand ? sigmoid((a[i] + st.lam * rho) / st.tau) : 0;
        rows.push({ i, d, cand, rho, a: a[i], m });
      }
      return { seed, rows };
    }
    const paintViewer = BB.raf(() => {
      if (!active) return;
      viewer.load(st.e);
      const { seed, rows } = compute();
      const base = BB.css('--structure'), col = BB.blobHex(st.k);
      const colors = new Map(), sticks = new Set();
      for (const r of rows) {
        if (r.cand && r.m >= 0.05) colors.set(r.i, BB.mix(base, col, r.m));
        if (r.m >= THRESH) sticks.add(r.i);
      }
      for (const i of st.e.catalytic) { sticks.add(i); if (!colors.has(i)) colors.set(i, BB.css('--text-muted')); }
      viewer.paint({ colors, sticks, labels: st.e.catalytic, spheres: [{ index: seed, color: col, radius: 1.5 }],
        shell: { index: seed, radius: st.r, color: col }, focus: rows.filter((r) => r.d <= 16).map((r) => r.i), focusKey: st.e.id + ':' + st.k });
    });
    function draw() {
      const e = st.e, { seed, rows } = compute();
      const cands = rows.filter((r) => r.cand), kept = cands.filter((r) => r.m >= THRESH);
      BB.clear(tiles);
      candKey.firstChild.style.background = BB.blobVar(st.k);
      const tile = (v, l) => h('div', { class: 'tile' }, [h('div', { class: 'v', text: v }), h('div', { class: 'l', html: l })]);
      tiles.append(tile(BB.resLabel(e, seed), `seed ${st.k + 1}` + (e.catalytic.includes(seed) ? ', catalytic' : '')),
        tile(String(cands.length), 'candidates'), tile(String(kept.length), 'membership ≥ 0.5'));
      // scatter: distance from the seed against membership
      const W = 480, H = 336, L = 42, R = 12, T = 30, B = 40, xMax = 24;
      const X = (d) => L + (Math.min(d, xMax) / xMax) * (W - L - R), Y = (m) => T + (1 - m) * (H - T - B);
      BB.clear(chartBox);
      const svg = s('svg', { class: 'chart', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Membership against distance from the seed' }, chartBox);
      for (const m of [0, 0.5, 1]) {
        s('line', { x1: L, x2: W - R, y1: Y(m), y2: Y(m), class: m === 0 ? 'axis' : 'gridline', 'stroke-dasharray': m === 0.5 ? '4 4' : null }, svg);
        s('text', { x: L - 6, y: Y(m) + 4, 'text-anchor': 'end', text: String(m) }, svg);
      }
      for (let d = 0; d <= xMax; d += 4) s('text', { x: X(d), y: H - B + 16, 'text-anchor': 'middle', text: String(d) }, svg);
      s('text', { x: (L + W - R) / 2, y: H - 6, 'text-anchor': 'middle', text: 'distance from the seed (Å)' }, svg);
      s('text', { x: 4, y: 12, class: 'strong', text: 'Membership in the blob' }, svg);
      s('rect', { x: X(0), y: T, width: X(st.r) - X(0), height: H - T - B, style: `fill:${BB.blobVar(st.k)};opacity:0.07` }, svg);
      s('line', { x1: X(st.r), x2: X(st.r), y1: T, y2: H - B, style: `stroke:${BB.blobVar(st.k)};stroke-width:2` }, svg);
      s('text', { x: X(st.r) + (st.r > 18 ? -5 : 5), y: T + 11, 'text-anchor': st.r > 18 ? 'end' : 'start', class: 'strong', text: `r = ${st.r} Å` }, svg);
      const show = rows.filter((r) => r.d <= xMax).sort((p, q) => p.cand - q.cand);
      for (const r of show) {
        const cat = e.catalytic.includes(r.i);
        const c = s('circle', { cx: X(r.d), cy: Y(r.m), r: r.cand ? 4.5 : 3, style: `fill:${r.cand ? BB.blobVar(st.k) : 'var(--neutral-mark)'};fill-opacity:${r.cand ? 0.85 : 0.7};stroke:${cat ? 'var(--catalytic)' : 'var(--surface-1)'};stroke-width:${cat ? 2 : 1}` }, svg);
        if (cat) s('text', { x: X(r.d) + 7, y: Y(r.m) - 6, class: 'strong', style: 'font-size:10.5px', text: BB.resLabel(e, r.i) }, svg);
        const hit = s('circle', { cx: X(r.d), cy: Y(r.m), r: 9, fill: 'transparent' }, svg);
        hit.addEventListener('mousemove', (ev) => BB.tip.show(`<b>${BB.resLabel(e, r.i)}</b>${cat ? ' · catalytic' : ''}${r.i === seed ? ' · the seed' : ''}<br>` +
          `distance ${fmt(r.d, 1)} Å<br>attention score ${fmt(r.a)}<br>proximity bias ${fmt(r.rho)}<br>membership ${r.cand ? fmt(r.m) : '0 (outside the radius)'}`, ev));
        hit.addEventListener('mouseleave', BB.tip.hide);
        void c;
      }
      paintViewer();
    }
    BB.onEnzyme((e) => { st.e = e; st.k = 0; seedSeg.set(0); draw(); });
    BB.partition.onPick = (k) => { st.k = k; seedSeg.set(k); draw(); };   // follow the seed just picked in step 1
    BB.onTheme(paintViewer);
    draw();
    BB.whenVisible(f.fig, () => { active = true; paintViewer(); });
  })();

  /* =============================== 2.4 MIL =============================== */
  (function mil() {
    const f = BB.frame('w-mil');
    const st = { e: BB.enzyme(BB.state.enzyme), pinned: null, hover: null };
    const showAll = h('button', { class: 'btn', type: 'button', text: 'Show all blobs' });
    f.controls.append(BB.enzymeSelect(), showAll);
    const list = h('div');
    const viewerEl = h('div', { class: 'viewer' });
    const readout = h('p', { class: 'readout' });
    f.body.append(h('div', { class: 'w-grid' }, [h('div', {}, [list, readout]), h('div', {}, [viewerEl])]));
    const viewer = new BB.Viewer(viewerEl);
    let active = false;

    function paintViewer() {
      if (!active) return;
      viewer.load(st.e);
      const cur = st.hover != null ? st.hover : st.pinned;
      const spec = structureSpec(st.e, st.e.released.M, (k) => cur == null || k === cur);
      if (cur != null) { spec.focus = hardBlobs(st.e.released.M)[cur]; spec.focusPad = 14; spec.focusKey = st.e.id + ':' + cur; } else { viewer.focusKey = null; }
      viewer.paint(spec);
      if (cur == null) viewer.reset();
    }
    function draw() {
      const e = st.e, alpha = e.released.alpha, blobs = hardBlobs(e.released.M);
      const order = alpha.map((a, k) => k).sort((p, q) => alpha[q] - alpha[p]);
      const scale = Math.max(0.25, Math.max(...alpha) * 1.08);
      BB.clear(list);
      order.forEach((k, rank) => {
        const cats = blobs[k].filter((i) => e.catalytic.includes(i));
        const row = h('button', { class: 'blob-row', type: 'button', 'aria-pressed': String(st.pinned === k) }, [
          h('span', { class: 'name' }, [h('span', { class: 'swatch', style: `background:${BB.blobVar(k)}` }), h('span', { text: 'Blob ' + (rank + 1) })]),
          h('span', { class: 'track' }, [
            h('span', { class: 'bar', style: `width:${(alpha[k] / scale) * 100}%;background:${BB.blobVar(k)}` }),
            h('span', { style: `position:absolute;top:-3px;bottom:-3px;left:${(1 / K / scale) * 100}%;border-left:1.5px dashed var(--text-muted)` }),
          ]),
          h('span', { class: 'val', text: fmt(alpha[k]) }),
          h('span', { class: 'sub', html: `${blobs[k].length} residue${blobs[k].length === 1 ? '' : 's'}` + (cats.length ? ` · <b>${cats.map((i) => BB.resLabel(e, i)).join(', ')}</b>` : '') }),
        ]);
        row.addEventListener('click', () => { st.pinned = st.pinned === k ? null : k; draw(); paintViewer(); });
        row.addEventListener('mouseenter', () => { st.hover = k; paintViewer(); });
        row.addEventListener('mouseleave', () => { st.hover = null; paintViewer(); });
        list.append(row);
      });
      const all = new Set(blobs.flat());
      const hit = e.catalytic.filter((i) => all.has(i)).length;
      readout.innerHTML = `Bold: catalytic residues. The blobs cover <b>${all.size} of ${e.n_res}</b> residues and <b>${hit} of ${e.catalytic.length}</b> catalytic residues.`;
    }
    showAll.addEventListener('click', () => { st.pinned = null; draw(); paintViewer(); });
    BB.onEnzyme((e) => { st.e = e; st.pinned = null; st.hover = null; draw(); paintViewer(); });
    BB.onTheme(paintViewer);
    draw();
    BB.whenVisible(f.fig, () => { active = true; paintViewer(); });
  })();

  /* =============================== 2.5 membership matrix =============================== */
  (function training() {
    const f = BB.frame('w-training');
    const stages = D.epochs.map(String);
    const stageName = (ep) => (ep === '0' ? 'Before training' : 'Epoch ' + ep);
    const st = { e: BB.enzyme(BB.state.enzyme), stage: stages[stages.length - 1], compact: true, timer: null };
    const stageSeg = BB.seg(stages.map((ep) => ({ value: ep, label: stageName(ep) })), st.stage, (v) => { stop(); st.stage = v; draw(); });
    stageSeg.title = '“Before training” is the same model with random initial weights. Rows are ordered by seed score at each stage, so a row need not be the same blob from one stage to the next.';
    const play = h('button', { class: 'btn primary', type: 'button', text: 'Play' });
    const viewSeg = BB.seg([{ value: true, label: 'Residues near a seed' }, { value: false, label: 'All residues' }], st.compact, (v) => { st.compact = v; draw(); });
    f.controls.append(BB.enzymeSelect(), stageSeg, play, h('label', { class: 'ctl' }, [h('span', { text: 'Columns' }), viewSeg]));
    const tiles = h('div', { class: 'tiles' });
    const viewerEl = h('div', { class: 'viewer' });
    const logBox = h('div');
    const matrixBox = h('div', { class: 'scroll-x' });
    const legend = h('div', { class: 'legend' }, [
      h('span', { class: 'key' }, [h('span', { text: 'membership 0' }), h('span', { style: 'width:90px;height:10px;border-radius:3px;display:inline-block;background:linear-gradient(90deg, transparent, var(--series-1))' }), h('span', { text: '1' })]),
      legendKey('swatch', 'background:var(--text-primary);border-radius:50%;width:7px;height:7px', 'seed'),
      legendKey('swatch', 'background:var(--catalytic);width:3px;height:11px;border-radius:1px', 'catalytic residue'),
    ]);
    f.body.append(tiles, h('div', { class: 'w-grid' }, [h('div', {}, [viewerEl]), logBox]), h('div', { style: 'margin-top:14px' }, [matrixBox, legend]));
    const viewer = new BB.Viewer(viewerEl);
    let active = false;

    function stop() { if (st.timer) { clearInterval(st.timer); st.timer = null; play.textContent = 'Play'; } }
    play.addEventListener('click', () => {
      if (st.timer) { stop(); return; }
      play.textContent = 'Pause';
      let i = stages.indexOf(st.stage);
      if (i === stages.length - 1) i = -1;
      const tick = () => { i = (i + 1) % stages.length; st.stage = stages[i]; stageSeg.set(st.stage); draw(); if (i === stages.length - 1) stop(); };
      tick();
      if (st.timer === null && i < stages.length - 1) st.timer = setInterval(tick, 1600);
    });

    function stats(e, snap) {
      const R = D.model.radius, M = snap.M;
      const sizes = M.map((row) => row.filter((v) => v >= THRESH).length);
      const hs = M.map((row, k) => {
        let n = 0; const vals = [];
        for (let i = 0; i < e.n_res; i++) if (BB.dist(e, snap.seeds[k], i) <= R) { n++; vals.push(row[i]); }
        return BB.hoyer(vals, n);
      });
      const inBlob = new Set(hardBlobs(M).flat());
      return { size: sizes.reduce((a, b) => a + b, 0) / M.length, hs: hs.reduce((a, b) => a + b, 0) / M.length,
        kept: inBlob.size, hit: e.catalytic.filter((i) => inBlob.has(i)).length };
    }
    function paintViewer() {
      if (!active) return;
      viewer.load(st.e);
      viewer.paint(structureSpec(st.e, st.e.training[st.stage].M, () => true));
    }
    function drawLog() {
      const log = D.log, ep = +st.stage;
      const panels = [
        { key: 'hoyer', title: 'Hoyer-Square value on training batches', max: 1, ticks: [0, 0.5, 1], d: 2 },
        { key: 'val_macro_f1', title: 'Validation macro-F1', max: 0.4, ticks: [0, 0.2, 0.4], d: 3 },
      ];
      const W = 440, PH = 132, L = 34, R = 12, T = 24, B = 10, H = panels.length * PH + 30, eMax = log[log.length - 1].epoch;
      BB.clear(logBox);
      const svg = s('svg', { class: 'chart', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Hoyer-Square value and validation macro-F1 over training' }, logBox);
      const X = (e) => L + (e / eMax) * (W - L - R);
      panels.forEach((p, pi) => {
        const y0 = pi * PH, Y = (v) => y0 + T + (1 - v / p.max) * (PH - T - B);
        s('text', { x: L, y: y0 + 13, class: 'strong', text: p.title }, svg);
        for (const t of p.ticks) {
          s('line', { x1: L, x2: W - R, y1: Y(t), y2: Y(t), class: t ? 'gridline' : 'axis' }, svg);
          s('text', { x: L - 6, y: Y(t) + 4, 'text-anchor': 'end', text: String(t) }, svg);
        }
        const pts = log.filter((r) => r[p.key] != null);
        s('polyline', { points: pts.map((r) => `${X(r.epoch)},${Y(Math.min(r[p.key], p.max))}`).join(' '), fill: 'none', style: 'stroke:var(--series-1);stroke-width:2' }, svg);
        for (const c of D.epochs) {
          const row = log.find((r) => r.epoch === c);
          const on = c === ep;
          s('line', { x1: X(c), x2: X(c), y1: y0 + T, y2: y0 + PH - B, style: `stroke:${on ? 'var(--text-primary)' : 'var(--neutral-mark)'};stroke-width:${on ? 1.5 : 1};stroke-dasharray:${on ? 'none' : '3 3'}` }, svg);
          if (row && row[p.key] != null) {
            s('circle', { cx: X(c), cy: Y(Math.min(row[p.key], p.max)), r: on ? 5 : 3.5, style: `fill:${on ? 'var(--text-primary)' : 'var(--series-1)'};stroke:var(--surface-1);stroke-width:2` }, svg);
            if (on) s('text', { x: X(c) + (c > eMax * 0.8 ? -8 : 8), y: Y(Math.min(row[p.key], p.max)) - 8, 'text-anchor': c > eMax * 0.8 ? 'end' : 'start', class: 'strong', text: fmt(row[p.key], p.d) }, svg);
          }
        }
        const hit = s('rect', { x: L, y: y0 + T, width: W - L - R, height: PH - T - B, fill: 'transparent' }, svg);
        hit.addEventListener('mousemove', (ev) => {
          const box = svg.getBoundingClientRect();
          const e2 = Math.max(1, Math.min(eMax, Math.round((((ev.clientX - box.left) / box.width) * W - L) / (W - L - R) * eMax)));
          const row = log.find((r) => r.epoch === e2);
          if (row) BB.tip.show(`<b>Epoch ${e2}</b><br>Hoyer-Square value ${fmt(row.hoyer)}<br>validation macro-F1 ${row.val_macro_f1 == null ? 'not logged' : fmt(row.val_macro_f1, 3)}`, ev);
        });
        hit.addEventListener('mouseleave', BB.tip.hide);
      });
      for (const c of [0, 25, 50, 75, 100]) s('text', { x: X(c), y: H - 16, 'text-anchor': 'middle', text: String(c) }, svg);
      s('text', { x: (L + W - R) / 2, y: H - 2, 'text-anchor': 'middle', text: 'training epoch' }, svg);
    }
    function drawMatrix() {
      const e = st.e, snap = e.training[st.stage], M = snap.M;
      let cols;
      if (st.compact) {
        const keep = new Set(e.catalytic);
        for (const ep of stages) for (const row of e.training[ep].M) row.forEach((v, i) => { if (v >= 0.02) keep.add(i); });
        cols = [...keep].sort((a, b) => a - b);
      } else cols = Array.from({ length: e.n_res }, (_, i) => i);
      const L = 64, R = 8, T = 30, rowH = 20, B = st.compact ? 18 : 26;
      const W = 940, cw = (W - L - R) / cols.length, H = T + K * rowH + B;
      BB.clear(matrixBox);
      const svg = s('svg', { class: 'chart', viewBox: `0 0 ${W} ${H}`, style: 'min-width:640px', role: 'img', 'aria-label': 'Membership matrix: blobs by residues' }, matrixBox);
      const colOf = new Map(cols.map((r, c) => [r, c]));
      const X = (c) => L + c * cw;
      for (let k = 0; k < K; k++) {
        const y = T + k * rowH;
        s('rect', { x: L, y: y + 1, width: W - L - R, height: rowH - 2, style: 'fill:var(--surface-2)' }, svg);
        s('rect', { x: 4, y: y + 5, width: 10, height: 10, rx: 3, style: `fill:${BB.blobVar(k)}` }, svg);
        s('text', { x: 19, y: y + 14, text: 'Blob ' + (k + 1) }, svg);
        for (let c = 0; c < cols.length; c++) {
          const v = M[k][cols[c]];
          if (v >= 0.02) s('rect', { x: X(c), y: y + 1, width: Math.max(cw - (cw > 3 ? 0.6 : 0), 0.8), height: rowH - 2, style: `fill:${BB.blobVar(k)};fill-opacity:${Math.max(v, 0.1)}` }, svg);
        }
        const sc = colOf.get(snap.seeds[k]);
        if (sc != null) s('circle', { cx: X(sc) + cw / 2, cy: y + rowH / 2, r: Math.min(3.2, Math.max(1.8, cw / 2.2)), style: 'fill:var(--text-primary);stroke:var(--surface-1);stroke-width:1' }, svg);
      }
      let lastLabel = -100;
      for (const i of e.catalytic) {
        const c = colOf.get(i); if (c == null) continue;
        const cx = X(c) + cw / 2;
        s('rect', { x: cx - 1.2, y: T - 9, width: 2.4, height: 8, style: 'fill:var(--catalytic)' }, svg);
        if (cx - lastLabel > 34) { s('text', { x: cx, y: T - 13, 'text-anchor': 'middle', style: 'font-size:10.5px;fill:var(--text-primary)', text: BB.resLabel(e, i) }, svg); lastLabel = cx; }
      }
      if (!st.compact) {
        for (let t = 50; t <= e.n_res; t += 50) s('text', { x: X(t - 1) + cw / 2, y: H - 12, 'text-anchor': 'middle', text: String(e.resnums[t - 1]) }, svg);
        s('text', { x: W - R, y: H - 1, 'text-anchor': 'end', text: 'residue number' }, svg);
      }
      const cross = s('rect', { y: T, width: Math.max(cw, 1.5), height: K * rowH, style: 'fill:none;stroke:var(--text-primary);stroke-width:1;visibility:hidden' }, svg);
      const hover = s('rect', { x: L, y: T - 10, width: W - L - R, height: K * rowH + 10, fill: 'transparent' }, svg);
      hover.addEventListener('mousemove', (ev) => {
        const box = svg.getBoundingClientRect();
        const px = ((ev.clientX - box.left) / box.width) * W;
        const c = Math.max(0, Math.min(cols.length - 1, Math.floor((px - L) / cw))), i = cols[c];
        cross.setAttribute('x', X(c)); cross.style.visibility = 'visible';
        const parts = [];
        for (let k = 0; k < K; k++) if (M[k][i] >= 0.02) parts.push(`blob ${k + 1}: ${fmt(M[k][i])}${snap.seeds[k] === i ? ' (seed)' : ''}`);
        BB.tip.show(`<b>${BB.resLabel(e, i)}</b>${e.catalytic.includes(i) ? ' · catalytic' : ''}<br>${parts.length ? parts.join('<br>') : 'in no blob at this stage'}`, ev);
      });
      hover.addEventListener('mouseleave', () => { cross.style.visibility = 'hidden'; BB.tip.hide(); });
      if (st.compact) s('text', { x: W - R, y: H - 4, 'text-anchor': 'end', style: 'font-size:10.5px', text: `${cols.length} of ${e.n_res} residues shown` }, svg);
    }
    function draw() {
      const e = st.e, snap = e.training[st.stage], z = stats(e, snap);
      BB.clear(tiles);
      const tile = (v, l) => h('div', { class: 'tile' }, [h('div', { class: 'v', text: v }), h('div', { class: 'l', html: l })]);
      tiles.append(tile(stageName(st.stage), 'stage'), tile(fmt(z.size, 1), 'residues per blob'),
        tile(`${z.hit} of ${e.catalytic.length}`, 'catalytic residues in a blob'));
      drawLog(); drawMatrix(); paintViewer();
    }
    BB.onEnzyme((e) => { stop(); st.e = e; draw(); });
    BB.onTheme(paintViewer);
    draw();
    BB.whenVisible(f.fig, () => { active = true; paintViewer(); });
  })();
})();
