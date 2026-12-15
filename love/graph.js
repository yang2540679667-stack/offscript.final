'use strict';
/* graph.js — Memory Network visualization with two switchable styles.
   'frost'  — frosted-glass discs, spark bursts, ambient dust, film grain
   'bubble' — glowing orbs (glow intensity + disc area encode memory depth),
              rising bubble particles, ambient micro-bubbles
   Canvas 2D only; no DOM dependencies beyond the target <canvas>. */

const Graph = (() => {
  const TAU = Math.PI * 2;
  const KEY = 'tide-gmode';
  const CFG = {
    pulseGap: 2400,   // ms between particle pulses per node (fuzzy nodes pulse sooner)
    partLife: 1500,   // particle lifetime (ms)
    dustN: 140,       // ambient motes across the canvas
    blurR: 2,         // frosted-glass gaussian radius (px) — unified blur for the frosted-glass / silk layer
    nodeBlurMin: 0.8, // a node with memory weight = 1 stays nearly fully sharp
    nodeBlurMax: 10,  // a node with memory weight = 0 sinks into the deepest fog
    // node rim noise (record: hand-drawn irregular circle used 0.14 outer rim / 0.09 inner ring / 0.12 soft glow)
    nodeWobble: 0,    // 0 = perfect circle (current experiment), 0.14 = hand-drawn mineral rim
    coreWobble: 0     // inner (deep-memory) ring noise (originally 0.09)
  };

  let canvas, ctx, mainCtx, W = 0, H = 0, raf = 0, last = 0;
  let RDPR = 1;   // render DPR: lower it as the canvas grows (see resize) — key to fullscreen smoothness
  // offscreen world buffer: the scene renders here first, then the main canvas
  // composites it back through a single gaussian pass (the frosted pane)
  let worldBuf = null, worldCtx = null;
  // per-node scratch: each memory is drawn here alone, then composited back
  // through its own gaussian pass (blur radius driven by memory weight)
  let nodeBuf = null, nodeCtx = null;
  let mode = localStorage.getItem(KEY) === 'bubble' ? 'bubble' : 'frost';
  // memory layer: surface vs deep (engine decides who sinks)
  let layer = localStorage.getItem('tide-glayer') === 'deep' ? 'deep' : 'surface';
  let hint = '';
  let nodes = [], parts = [], dust = [];
  let getMems = () => [], onSelect = null;
  let drag = null, moved = false, hoverId = null;
  let panDrag = null;                                  // blank-space pan: {sx,sy,px,py}
  let shakeId = null, shakeUntil = 0;
  let grain = null, frost = null;
  // immersive fullscreen flag: index.html notifies via setGmax on toggleGmax.
  // In fullscreen, render resolution is relaxed, frosted blur is thinned, and
  // per-node blur is lightened (see resize / drawNodeBlurred)
  let gmax = false;
  function setGmax(on) {
    gmax = !!on;
    if (canvas) resize();          // rebuild canvas resolution for the new state immediately
  }
  // live mic feed for the spectrum background (null = idle noise mode)
  let audioAn = null, audioBuf = null, barH = [];
  // piano tap: real spectrum from the synthesized notes (piano.js analyser)
  let pianoBuf = null;
  // camera: world coords = canvas px at zoom 1; screen = world*zoom + pan
  let zoom = 1, panX = 0, panY = 0;
  const ZOOM_MIN = 0.5, ZOOM_MAX = 2.6;
  // 2.5D camera: nodes live in world (x, y, z); perspective scales towards
  // the screen centre. z=0 plane reproduces the old camera EXACTLY, so every
  // existing behaviour keeps working; z>0 = deeper (smaller, blurrier).
  const FOV = 340, Z_RANGE = 90;
  function project(x, y, z) {
    const s = FOV / (FOV + z);
    const cx = (W / 2 - panX) / zoom, cy = (H / 2 - panY) / zoom;  // world point at screen centre
    return {
      x: W / 2 + (x - cx) * s * zoom,
      y: H / 2 + (y - cy) * s * zoom,
      s: s * zoom                              // total scale: widths/sizes multiply this
    };
  }
  // fit the whole network into the canvas. The panel can be 360px wide or
  // 1600px wide; without this the layout simply spills past the edges and
  // every node on the rim gets cut in half by the canvas border.
  function fitToView(pad) {
    if (!nodes.length) return;
    const m = pad == null ? 26 : pad;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    nodes.forEach(n => {
      x0 = Math.min(x0, n.x); x1 = Math.max(x1, n.x);
      y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y);
    });
    const bw = Math.max(60, x1 - x0), bh = Math.max(60, y1 - y0);
    const z = Math.min((W - m * 2) / bw, (H - m * 2) / bh, 1.3);
    zoom = Math.max(0.55, z);
    panX = W / 2 - ((x0 + x1) / 2) * zoom;
    panY = H / 2 - ((y0 + y1) / 2) * zoom;
    camAnim = null;
  }

  // click-to-focus tween: eases zoom+pan towards a node-centred camera
  // easeOutCubic — snaps away fast, then glides to a stop (like a camera settling)
  let camAnim = null;
  // neighbourhood spotlight: currently selected node — its 1-hop neighbourhood stays lit,
  // everything else sinks into the fog (null = no spotlight)
  let spotId = null;
  // echo ripple: click ripples — a wavefront races outward along the silk and
  // physically nudges each 1-hop neighbour as it passes through
  let ripples = [];
  // tide drift: surface memories drifting below the tide line sink and fade
  const SINK_TH = 0.20, SINK_MAX = 26;   // sinks once memory weight drops below 20%; max depth 26 world px
  // canvas ink palette — swapped when the UI theme changes (Graph.setTheme).
  // The deep layer (the "inner world") inverts it: white paper, dark ink.
  let basePAL = { spark:'#94ced9', dust:'#347992', soft:'148,206,217', main:'160,214,224', border:'170,220,228', label:'164,216,224' };
  let PAL = Object.assign({}, basePAL);
  const invTri = s => s.split(',').map(v => 255 - (+v | 0)).join(',');
  const invHex = c => {
    const n = parseInt(c.slice(1), 16);
    const r = 255 - (n >> 16 & 255), g = 255 - (n >> 8 & 255), b = 255 - (n & 255);
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  };
  function applyPal() {
    if (layer !== 'deep') { PAL = Object.assign({}, basePAL); return; }
    PAL = {
      spark: invHex(basePAL.spark), dust: invHex(basePAL.dust), soft: invTri(basePAL.soft),
      main: invTri(basePAL.main), border: invTri(basePAL.border), label: invTri(basePAL.label)
    };
    if (ctx) buildFrost();   // frost specks must flip to dark on the white paper
  }
  function setTheme(g) { if (g) { Object.assign(basePAL, g); applyPal(); } }

  // node-body ink: white on the dark surface, near-black on the deep paper
  const inkHex = () => layer === 'deep' ? '#161616' : '#ffffff';
  const inkTri = () => layer === 'deep' ? '22,22,22' : '255,255,255';

  /* ================= setup ================= */

  function init(cv, memGetter, selectCb) {
    canvas = cv; ctx = cv.getContext('2d'); mainCtx = ctx;
    getMems = memGetter; onSelect = selectCb;
    last = performance.now();
    resize();
    window.addEventListener('resize', resize);
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointerleave', () => { hoverId = null; canvas.style.cursor = 'grab'; });
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('dblclick', () => fitToView());
    raf = requestAnimationFrame(loop);
  }

  function setMode(m) {
    mode = m === 'bubble' ? 'bubble' : 'frost';
    localStorage.setItem(KEY, mode);
    parts = []; // clear particles so the new style starts clean
  }
  const getMode = () => mode;

  // master blur switch (for testing): when off, the frosted gaussian and per-node
  // clarity are both zeroed, so the network's raw geometry / palette can be
  // inspected without changing any data logic.
  // Persisted to localStorage, same convention as mode/layer.
  const BKEY = 'tide-gblur';
  let blurOn = localStorage.getItem(BKEY) !== 'off';   // on by default (no record on first run)
  function setBlur(on) {
    blurOn = !!on;
    localStorage.setItem(BKEY, blurOn ? 'on' : 'off');
  }
  const getBlur = () => blurOn;

  function setLayer(l) {
    layer = l === 'deep' ? 'deep' : 'surface';
    localStorage.setItem('tide-glayer', layer);
    applyPal();       // deep layer flips the whole ink palette (white paper)
    parts = []; // the other layer's particles would look wrong here
  }
  const getLayer = () => layer;
  const setHint = txt => { hint = txt || ''; };

  // nodes of the active layer only — the deep flag lives on each memory
  function layerMems() {
    const all = getMems();
    return layer === 'deep' ? all.filter(m => m.deep) : all.filter(m => !m.deep);
  }

  function resize() {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    W = rect.width; H = rect.height;
    // device-pixel width cap: at small card size (~360px) it equals the raw DPR,
    // unaffected; in immersive fullscreen (~1900px CSS) the old 0.84 cap made
    // every node soft — now fullscreen relaxes the cap to 2400 device px wide,
    // restoring native 1.0 sharpness on ordinary DPR=1 screens; the per-frame
    // gaussian is thinned accordingly (see render), performance stays acceptable
    const raw = devicePixelRatio || 1;
    RDPR = gmax
      ? Math.min(raw, Math.max(1, 2400 / Math.max(1, W)))
      : Math.min(raw, Math.max(0.75, 1600 / Math.max(1, W)));
    canvas.width = Math.max(1, Math.round(W * RDPR));
    canvas.height = Math.max(1, Math.round(H * RDPR));
    ctx.setTransform(RDPR, 0, 0, RDPR, 0, 0);
    buildGrain(); buildFrost(); seedDust();
    // world buffer follows the same capped resolution — it is only ever
    // seen through a 2px gaussian, crispness there is wasted pixels
    worldBuf = document.createElement('canvas');
    worldBuf.width = Math.max(1, Math.round(W * RDPR));
    worldBuf.height = Math.max(1, Math.round(H * RDPR));
    worldCtx = worldBuf.getContext('2d');
    worldCtx.setTransform(RDPR, 0, 0, RDPR, 0, 0);
    if (nodes.length) fitToView();
  }

  /* ================= textures ================= */

  // Static film grain, rebuilt only on resize (never flickers)
  function buildGrain() {
    grain = document.createElement('canvas');
    grain.width = Math.max(1, Math.ceil(W));
    grain.height = Math.max(1, Math.ceil(H));
    const g = grain.getContext('2d');
    const img = g.createImageData(grain.width, grain.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const v = 210 + Math.random() * 45;
      d[i] = v; d[i + 1] = v; d[i + 2] = v - 6;
      d[i + 3] = Math.random() * 44;                 // denser, coarser grain
    }
    g.putImageData(img, 0, 0);
  }

  // Frosted-glass texture: fine specks tiled as a pattern
  // (white specks on the dark surface, dark specks on the deep white paper)
  function buildFrost() {
    const c = document.createElement('canvas');
    c.width = c.height = 48;
    const g = c.getContext('2d');
    const ink = layer === 'deep' ? '30,30,30' : '255,255,255';
    for (let i = 0; i < 700; i++) {
      g.fillStyle = 'rgba(' + ink + ',' + (0.10 + Math.random() * 0.45).toFixed(3) + ')';
      g.fillRect(Math.random() * 48, Math.random() * 48, 1, 1);
    }
    frost = ctx.createPattern(c, 'repeat');
  }

  // Rim stroke with noisy line thickness — the edge weight wanders around the
  // circumference like an uneven mineral rim. Samples rimR so the stroke sits
  // exactly on the fill edge; `dashy` emulates dashes via skipped segments.
  function strokeNoisyRim(cx, cy, r, seed, amp, width, color, dashy) {
    const S = 44;
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    let px = null, py = null;
    for (let k = 0; k <= S; k++) {
      const a = (k % S) / S * TAU;
      const rr = rimR(r, seed, amp, a);
      const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
      if (px !== null && !(dashy && h1(seed + k * 9.7) < 0.38)) {
        const wn = 0.5 + h1(seed + k * 5.9) * 0.85 + h1(seed + k * 11.3) * 0.45;
        ctx.lineWidth = Math.max(0.35, width * wn);
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(x, y);
        ctx.stroke();
      }
      px = x; py = y;
    }
  }

  // Chordal strands sweeping the disc interior — the matted fibre body
  function bodyStrands(cx, cy, r, seed, ink, a) {
    ctx.lineWidth = 0.5;
    for (let k = 0; k < 6; k++) {
      const a0 = h1(seed + k * 17.3) * TAU;
      const a1 = a0 + Math.PI + (h1(seed + k * 11.9) - 0.5) * 1.4;
      const bow = (h1(seed + k * 7.7) - 0.5) * r * 0.9;
      const x0 = cx + Math.cos(a0) * r * 0.92, y0 = cy + Math.sin(a0) * r * 0.92;
      const x1 = cx + Math.cos(a1) * r * 0.92, y1 = cy + Math.sin(a1) * r * 0.92;
      const mx = (x0 + x1) / 2 + Math.cos(a0 + Math.PI / 2) * bow;
      const my = (y0 + y1) / 2 + Math.sin(a0 + Math.PI / 2) * bow;
      ctx.strokeStyle = 'rgba(' + ink + ',' + (a * (0.4 + h1(seed + k * 3.7) * 0.6)).toFixed(3) + ')';
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(mx, my, x1, y1);
      ctx.stroke();
    }
  }

  /* ================= particles ================= */

  // Ambient motes across the whole canvas (dust in frost mode, micro-bubbles in bubble mode)
  function seedDust() {
    dust = Array.from({ length: CFG.dustN }, () => ({
      x: Math.random() * W, y: Math.random() * H,
      vx: (Math.random() - 0.5) * 0.10, vy: (Math.random() - 0.5) * 0.08,
      sz: 0.5 + Math.random() * 1.5, ph: Math.random() * TAU,
      tint: Math.random() < 0.22
    }));
  }

  // Frost mode: sparks fly outward from the node rim and fade away
  function emitSparks(n, w, color, boost) {
    const k = 6 + Math.round(Math.random() * 6 + (1 - w) * 9 + (boost || 0) * 14);
    for (let i = 0; i < k; i++) {
      const a = Math.random() * TAU;
      const sp = (0.02 + Math.random() * 0.08) * (1 + (1 - w) * 2.2);
      parts.push({
        kind: 'spark',
        x: n.x + Math.cos(a) * n.r, y: n.y + Math.sin(a) * n.r,
        z: n.z || 0,                                // 2.5D: sparks live at their node's depth
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 0.008,
        age: 0, ttl: CFG.partLife * (0.6 + Math.random() * 0.8),
        sz: 0.6 + Math.random() * 1.7, drift: (Math.random() - 0.5) * 0.03,
        tint: Math.random() < 0.3 ? color : PAL.spark
      });
    }
  }

  // Bubble mode: sound-wave emission — bubbles leave the rim in ALL directions
  // and drift slowly outward along their ray, like a pulse rippling through water.
  // Flicker is a shared VHS carrier (all bubbles pulse together, drawn noisily).
  function emitBubbles(n, w, boost) {
    // emission scales with the node's AREA (r²): big vivid memories breathe
    // out more, larger bubbles; faint small ones just barely shimmer
    const areaK = (n.r * n.r) / 289;                // 1.0 at mid-size node (r≈17)
    const k = Math.max(2, Math.round(3 * areaK * (0.7 + Math.random() * 0.6) + (boost || 0) * 6));
    for (let i = 0; i < k; i++) {
      const a = Math.random() * TAU;
      parts.push({
        kind: 'bubble',
        x: n.x + Math.cos(a) * n.r, y: n.y + Math.sin(a) * n.r,
        z: n.z || 0,                                  // 2.5D: bubbles live at their node's depth
        a,                                            // travel direction = sound ray
        sp: (0.008 + Math.random() * 0.014) * (1 + (1 - w) * 1.4), // slow propagation
        r: (0.9 + Math.random() * 1.5) * (0.6 + 0.4 * areaK) + w * 1.1,
        seed: Math.random() * 1000,                   // wobbly blob outline seed
        age: 0, ttl: CFG.partLife * (0.5 + Math.random() * 0.6)
      });
    }
  }

  // echo ripple: a click sends a wavefront racing through the web (world space).
  // Every 1-hop neighbour gets an outward shove the instant the wave passes
  // it — the ripple literally moves the memory web, not just paints on it.
  const RIPPLE_WAVE = 0.22;                        // wavefront speed (px/ms)
  function drawRipples(memMap, now) {
    for (let i = ripples.length - 1; i >= 0; i--) {
      const rp = ripples[i];
      const age = now - rp.t0;
      const srcM = memMap.get(rp.src);
      const src = nodes.find(n => n.id === rp.src);
      if (age > rp.dur || !src || !srcM) { ripples.splice(i, 1); continue; }
      const links = new Set(srcM.links || []);
      nodes.forEach(n => {
        if (n.id === rp.src || rp.kicked.has(n.id) || !links.has(n.id)) return;
        const d = Math.hypot(n.x - rp.x, n.y - rp.y, n.z - rp.z);   // 3D wavefront
        if (age * RIPPLE_WAVE >= d) {
          rp.kicked.add(n.id);
          const dd = d || 1;
          n.vx += (n.x - rp.x) / dd * 1.2;
          n.vy += (n.y - rp.y) / dd * 1.2;
          n.vz += (n.z - rp.z) / dd * 1.2 * 0.6;   // echo shakes depth too
        }
      });
      // two lagged rings, fading as they run out of sea (projected to screen)
      const pc = project(rp.x, rp.y, rp.z);
      const u = age / rp.dur;
      [0, 0.16].forEach(off => {
        const uu = Math.max(0, u - off);
        const a = Math.max(0, (1 - uu) * (0.5 - off));
        ctx.beginPath();
        ctx.arc(pc.x, pc.y, uu * rp.dur * RIPPLE_WAVE * pc.s, 0, TAU);
        ctx.strokeStyle = 'rgba(' + PAL.main + ',' + a.toFixed(3) + ')';
        ctx.lineWidth = 1;
        ctx.stroke();
      });
    }
  }

  function updateParticles(dt, now) {
    for (let i = parts.length - 1; i >= 0; i--) {
      const s = parts[i];
      s.age += dt;
      if (s.age >= s.ttl) { parts.splice(i, 1); continue; }
      if (s.kind === 'spark') {
        s.vx *= 0.985;
        s.vy = s.vy * 0.985 - 0.0006 * dt;
        s.x += s.vx * dt + s.drift * dt;
        s.y += s.vy * dt;
      } else {
        // sound-wave propagation: drift outward along the ray with a slow
        // lateral sway, instead of fizzing upward
        s.x += Math.cos(s.a) * s.sp * dt + Math.sin(s.age / 260 + s.seed) * 0.012 * dt;
        s.y += Math.sin(s.a) * s.sp * dt + Math.cos(s.age / 310 + s.seed * 1.7) * 0.012 * dt;
        s.sp *= 1.0004;                              // barely accelerates
      }
    }
    // ambient motes: drift-and-wrap in frost mode, rise in bubble mode
    dust.forEach(d => {
      if (mode === 'bubble') {
        d.y -= (0.010 + d.sz * 0.007) * dt;
        d.x += Math.sin((d.y + d.ph * 100) / 55) * 0.02 * dt;
      } else {
        d.x += d.vx * dt; d.y += d.vy * dt;
      }
      if (d.x < -4) d.x = W + 4; else if (d.x > W + 4) d.x = -4;
      if (d.y < -4) d.y = H + 4; else if (d.y > H + 4) d.y = -4;
    });
    // schedule pulses: the hazier the memory, the sooner it releases particles
    nodes.forEach(n => {
      if (now < n.next) return;
      const m = layerMems().find(x => x.id === n.id);
      const w = m && !m.lost ? m.weight : 0.5;
      if (m && !m.lost) {
        if (mode === 'frost') emitSparks(n, w, inkHex());
        else emitBubbles(n, w);
      }
      n.next = now + CFG.pulseGap * (0.4 + w) * (0.7 + Math.random() * 0.6);
    });
  }

  /* ================= simulation ================= */

  function sync() {
    const mems = layerMems().slice(0, 30);
    const ids = new Set(mems.map(m => m.id));
    const before = nodes.length;
    nodes = nodes.filter(n => ids.has(n.id));
    let grew = false;
    mems.forEach((m, i) => {
      if (nodes.find(n => n.id === m.id)) return;
      grew = true;
      const a = (i / Math.max(1, mems.length)) * TAU;
      nodes.push({
        id: m.id,
        x: W / 2 + Math.cos(a) * (70 + Math.random() * 90),
        y: H / 2 + Math.sin(a) * (60 + Math.random() * 80),
        z: (Math.random() - 0.5) * Z_RANGE * 2,     // 2.5D depth: random initial depth
        vx: 0, vy: 0, vz: 0, r: 10, next: 0,
        deep: !!m.deep,                         // settled deep-memory node
        seed: Math.random() * 1000              // stable noise seed for wobbly rim
      });
    });
    // refit the camera only when nodes are actually added/removed. This used
    // to call fitToView unconditionally every frame, overwriting zoom/pan each
    // frame (zooming and the click-to-focus tween camAnim could not survive
    // a single frame).
    if (grew || nodes.length !== before) fitToView();
  }

  function step() {
    // radius mirrors drawNode (frost 10+w*11 / bubble 11+w*12). Keeping n.r
    // in sync matters twice: the border clamp reserves the true drawn size,
    // and the pairwise force can finally use the area asymmetry it was
    // written for (a vivid memory shoves harder than a faint one).
    const wById = new Map(getMems().map(m => [m.id, m.weight]));
    nodes.forEach(n => {
      const w = wById.get(n.id);
      if (w != null) n.r = mode === 'frost' ? 10 + w * 11 : 11 + w * 12;
    });
    // pairwise repulsion (3D distance, but z pushes at 0.6× — keep the web
    // mostly planar, depth is a seasoning, not a second stage)
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i], b = nodes[j];
      let dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
      const d2 = dx * dx + dy * dy + dz * dz || 1;
      if (d2 < 64000) {
        const f = 4500 / d2, d = Math.sqrt(d2);
        dx /= d; dy /= d; dz /= d;
        // each node's push scales with its own AREA (r², mid-size ≈ 1.0):
        // big vivid memories shove harder and barely budge, small faint
        // ones yield — the pair splits the force unevenly
        const ka = (a.r * a.r) / 289, kb = (b.r * b.r) / 289;
        a.vx += dx * f * kb; a.vy += dy * f * kb; a.vz += dz * f * kb * 0.6;
        b.vx -= dx * f * ka; b.vy -= dy * f * ka; b.vz -= dz * f * ka * 0.6;
      }
    }
    // link springs (3D, z at 0.6×)
    getMems().forEach(m => (m.links || []).forEach(lid => {
      const a = nodes.find(n => n.id === m.id), b = nodes.find(n => n.id === lid);
      if (!a || !b) return;
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      const d = Math.hypot(dx, dy, dz) || 1;
      const f = (d - 160) * 0.004;
      a.vx += dx / d * f; a.vy += dy / d * f; a.vz += dz / d * f * 0.6;
      b.vx -= dx / d * f; b.vy -= dy / d * f; b.vz -= dz / d * f * 0.6;
    }));
    // center gravity (xy) + weak z centre-line, damping, bounds
    nodes.forEach(n => {
      n.vx += (W / 2 - n.x) * 0.0014;
      n.vy += (H / 2 - n.y) * 0.0014;
      n.vz += (0 - n.z) * 0.0016;                // gently herd depth back to mid-plane
      if (drag && drag.id === n.id) { n.x = drag.x; n.y = drag.y; n.vx = n.vy = n.vz = 0; return; }
      n.vx *= 0.86; n.vy *= 0.86; n.vz *= 0.86;
      n.x = Math.max(n.r + 10, Math.min(W - n.r - 10, n.x + n.vx));
      n.y = Math.max(n.r + 10, Math.min(H - n.r - 10, n.y + n.vy));
      n.z = Math.max(-Z_RANGE, Math.min(Z_RANGE, n.z + n.vz));
    });
  }

  /* ================= render ================= */

  function hexA(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' +
      Math.max(0, Math.min(1, a)).toFixed(3) + ')';
  }

  /* ================= organic noise ================= */

  // deterministic hash → [0,1): stable per seed, so noise doesn't flicker per frame
  function h1(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
  function strSeed(s) { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h % 9973; }

  // irregular closed rim: radius modulated by stable low-freq seeded noise —
  // hand-drawn circle instead of a compass circle
  function wobblePath(cx, cy, r, seed, amp) {
    const N = 20;
    ctx.beginPath();
    for (let k = 0; k <= N; k++) {
      const i = k % N;
      const a = i / N * TAU;
      const n = ((h1(seed + i * 7.31) - 0.5) * 2 + (h1(seed + i * 3.17 + 41) - 0.5)) * amp;
      const rr = Math.max(2, r * (1 + n));
      const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
      if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  // actual rim radius at a given angle — interpolates the very same noise that
  // wobblePath uses, so silk anchors land exactly on the hand-drawn edge
  function rimR(r, seed, amp, ang) {
    const N = 20;
    const u = (((ang / TAU) % 1) + 1) % 1 * N;
    const i = Math.floor(u) % N, f = u - Math.floor(u), j = (i + 1) % N;
    const ni = ((h1(seed + i * 7.31) - 0.5) * 2 + (h1(seed + i * 3.17 + 41) - 0.5)) * amp;
    const nj = ((h1(seed + j * 7.31) - 0.5) * 2 + (h1(seed + j * 3.17 + 41) - 0.5)) * amp;
    return Math.max(2, r * (1 + ni + (nj - ni) * f));
  }

  // Hairline corner marks
  function frame() {
    const pad = 7, L = 13;
    ctx.strokeStyle = 'rgba(' + PAL.main + ',.16)';
    ctx.lineWidth = 0.8;
    [[pad, pad, 1, 1], [W - pad, pad, -1, 1], [pad, H - pad, 1, -1], [W - pad, H - pad, -1, -1]]
      .forEach(([x, y, sx, sy]) => {
        ctx.beginPath();
        ctx.moveTo(x, y + sy * L); ctx.lineTo(x, y); ctx.lineTo(x + sx * L, y);
        ctx.stroke();
      });
  }

  // Spider-silk edges: several hairline strands per link. Rim anchors fan out
  // symmetrically at BOTH ends; a shared spine pinches the bundle tight mid-span.
  // Undulation is smooth and low-frequency (hand-spun, not zig-zag), finished
  // with a sparse grain pass so the silk keeps a fibrous, matte roughness.
  function edges(mems, memMap, now, nb, sinkDy) {
    const seen = new Set();                          // links are stored both ways
    mems.forEach(m => (m.links || []).forEach(lid => {
      const a = nodes.find(n => n.id === m.id), b = nodes.find(n => n.id === lid);
      if (!a || !b) return;
      const pairKey = m.id < lid ? m.id + '|' + lid : lid + '|' + m.id;
      if (seen.has(pairKey)) return;                 // draw each pair exactly once
      seen.add(pairKey);
      const bm = memMap.get(lid);
      const s = Math.min(m.weight, bm ? bm.weight : 0.3);
      const hot = hoverId === m.id || hoverId === lid;
      // neighbourhood spotlight: silk outside the lit neighbourhood drops to a whisper;
      // silk inside glows a touch brighter
      const lit = !nb || (nb.has(m.id) && nb.has(lid));
      // 2.5D: both endpoints project through their own depth; the silk is
      // drawn in screen space between the projected anchors
      const da = (sinkDy && sinkDy.get(m.id)) || 0;
      const db = (sinkDy && sinkDy.get(lid)) || 0;
      const pa = project(a.x, a.y + da, a.z);
      const pb = project(b.x, b.y + db, b.z);
      const sc = (pa.s + pb.s) / 2;                  // mid-span scale for widths
      const dx = pb.x - pa.x, dy = pb.y - pa.y, d = Math.hypot(dx, dy) || 1;
      const nx = -dy / d, ny = dx / d;               // unit perpendicular (sag direction)
      const sag = Math.min(d * 0.10, 22 * sc);
      // strand count scales continuously with link tightness (2 strands at
      // barely-linked, up to 8 for inseparable memories); width stays constant
      const K = Math.max(2, Math.round(2 + s * 6));
      const baseA = Math.atan2(dy, dx);
      const baseB = baseA + Math.PI;
      const fan = 0.85;                              // rim fan half-angle ≈ ±25°
      const wamp = CFG.nodeWobble;                   // matches node rim amp
      const fa = rimR(a.r * pa.s, a.seed, wamp, baseA);
      const fb = rimR(b.r * pb.s, b.seed, wamp, baseB);
      // silk opacity mirrors the node rim (frost 0.24+s*0.55, bubble 0.12+s*0.68)
      // unlit silk floor 0.42 (originally 0.16): keeps the "focus" hierarchy
      // without reading as if the link has vanished at a glance
      const alpha = Math.min(0.95,
        (mode === 'bubble' ? 0.12 + s * 0.68 : 0.24 + s * 0.55) * (lit ? 1.25 : 0.42));
      // tide: both endpoints ride their sink offset, so silk follows the tide
      ctx.strokeStyle = 'rgba(' + PAL.main + ',' + alpha.toFixed(3) + ')';
      ctx.lineWidth = (hot ? 0.9 : 0.45) * sc;
      const wobAmp = Math.min(3.0, d * 0.028);       // gentler, smoother undulation
      const S = 32;                                  // finer polyline resolution
      // spine = centre-line of the bundle; strands are pinched onto it mid-span
      const sax = pa.x + Math.cos(baseA) * fa, say = pa.y + Math.sin(baseA) * fa;
      const sbx = pb.x + Math.cos(baseB) * fb, sby = pb.y + Math.sin(baseB) * fb;
      const smx = (sax + sbx) / 2 + nx * sag * 1.2;
      const smy = (say + sby) / 2 + ny * sag * 1.2;
      for (let j = 0; j < K; j++) {
        const eseed = strSeed(pairKey) * 31 + j * 137;
        // ragged fan: each strand gets its own angular bias, drifting slowly
        const t = (j / (K - 1) - 0.5) * fan +
          (h1(eseed + 3.1) - 0.5) * 0.30 +
          Math.sin(now / 1900 + eseed * 0.7) * 0.06;
        // each strand anchors on the node's true wobbly edge at its own angle
        const ra = rimR(a.r * pa.s, a.seed, wamp, baseA + t);
        const rb = rimR(b.r * pb.s, b.seed, wamp, baseB + t);
        const ax = pa.x + Math.cos(baseA + t) * ra + (h1(eseed + 11.7) - 0.5) * 1.5 * sc;
        const ay = pa.y + Math.sin(baseA + t) * ra + (h1(eseed + 23.3) - 0.5) * 1.5 * sc;
        const bx = pb.x + Math.cos(baseB + t) * rb + (h1(eseed + 37.9) - 0.5) * 1.5 * sc;
        const by = pb.y + Math.sin(baseB + t) * rb + (h1(eseed + 53.1) - 0.5) * 1.5 * sc;
        const mx = (ax + bx) / 2 + nx * sag;
        const my = (ay + by) / 2 + ny * sag;
        // smooth two-octave undulation: continuous sine waves instead of
        // per-vertex hash → soft curves, no sawtooth zig-zag
        const p1 = h1(eseed + 1.3) * TAU, p2 = h1(eseed + 7.9) * TAU;
        const f1 = 1.1 + h1(eseed + 4.4) * 1.3, f2 = 3.0 + h1(eseed + 9.2) * 2.0;
        const sway = Math.sin(now / 2200 + eseed * 0.7) * 0.16;
        const px_ = [], py_ = [];
        ctx.beginPath();
        for (let q = 0; q <= S; q++) {
          const u = q / S, om = 1 - u;
          let px = om * om * ax + 2 * om * u * mx + u * u * bx;
          let py = om * om * ay + 2 * om * u * my + u * u * by;
          // pinch: pull the strand onto the spine in the middle (1 at rims, 0.12 mid)
          const sxq = om * om * sax + 2 * om * u * smx + u * u * sbx;
          const syq = om * om * say + 2 * om * u * smy + u * u * sby;
          const pinch = 1 - 0.88 * Math.sin(u * Math.PI);
          px = sxq + (px - sxq) * pinch;
          py = syq + (py - syq) * pinch;
          if (q > 0 && q < S) {
            const taper = Math.pow(Math.sin(u * Math.PI), 0.65);
            const und = Math.sin(u * Math.PI * f1 + p1) * 0.60 +
              Math.sin(u * Math.PI * f2 + p2) * 0.20 +
              (h1(eseed + q * 5.7) - 0.5) * 0.14 +   // whisper of fibrous jitter
              sway;
            px += nx * und * taper * wobAmp;
            py += ny * und * taper * wobAmp;
          }
          px_.push(px); py_.push(py);
          if (q === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.stroke();
        // grain pass: sparse specks riding the strand → matte fibrous texture
        if (!hot) {
          ctx.fillStyle = 'rgba(' + PAL.main + ',' + (alpha * 0.75).toFixed(3) + ')';
          for (let q = 2; q < S - 1; q += 2) {
            if (h1(eseed + q * 11.3) > 0.45) continue;
            ctx.fillRect(
              px_[q] + (h1(eseed + q * 3.9) - 0.5) * 1.5,
              py_[q] + (h1(eseed + q * 7.1) - 0.5) * 1.5, 0.7, 0.7);
          }
        }
      }
    }));
  }

  function drawLabel(cx, cy, r, m, w, hot, sc) {
    sc = sc || 1;
    if (!hot && !(w >= 0.62 && nodes.length <= 18)) return;
    // nodes use only the short title (a long body would be chopped mid-sentence;
    // the title is the memory's "name")
    const name = m.title || m.content;
    const txt = name.length > 13 ? name.slice(0, 13) + '…' : name;
    ctx.font = (12 * Math.max(0.7, sc)).toFixed(1) + 'px Helvetica,Arial,"PingFang SC","Microsoft YaHei","Segoe UI",sans-serif';
    ctx.textAlign = 'center';
    const tw = ctx.measureText(txt).width;
    ctx.fillStyle = layer === 'deep' ? 'rgba(252,252,250,.6)' : 'rgba(8,10,10,.5)';
    ctx.fillRect(cx - tw / 2 - 3 * sc, cy + r + 8 * sc, tw + 6 * sc, 14 * sc);
    // text stroke: labels float above the fish-school / silk, with a backing
    // ring in the inverse of the text colour keeping glyph edges sharp on any
    // background (part of the fullscreen sharpness boost)
    const fs = 12 * Math.max(0.7, sc);
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(2, fs * 0.3);
    ctx.strokeStyle = layer === 'deep' ? 'rgba(250,248,244,.8)' : 'rgba(10,12,12,.8)';
    ctx.strokeText(txt, cx, cy + r + 18.5 * sc);
    ctx.fillStyle = 'rgba(' + PAL.label + ',' + (hot ? 0.9 : 0.35 + w * 0.4).toFixed(3) + ')';
    ctx.fillText(txt, cx, cy + r + 18.5 * sc);
  }

  // Frost style: bare frosted-glass disc — no halo, no fog ring
  function drawFrostNode(n, m, now, i) {
    const w = m.weight;
    const wob = (n.id === shakeId && now < shakeUntil)
      ? { x: (Math.random() - 0.5) * 6, y: (Math.random() - 0.5) * 6 } : { x: 0, y: 0 };
    const cx = n.x + wob.x, cy = n.y + wob.y;
    const r = n.r = 10 + w * 11;
    const color = inkHex();     // surface: white ink on dark; deep: black ink on paper
    const hot = hoverId === n.id;
    const breathe = 0.5 + 0.5 * Math.sin(now / 1800 + i * 1.3);

    // inner stepped glow only — the outermost halo is gone (frosted blur
    // already softens everything; extra halo made nodes float)
    [[r * 1.5, 0.032 + w * 0.032], [r * 1.22, 0.055 + w * 0.055]]
      .forEach(([rr, a]) => {
        ctx.fillStyle = hexA(color, a);
        wobblePath(cx, cy, rr, n.seed, CFG.nodeWobble * 0.85); ctx.fill();
      });

    // glass disc interior: tint + frost texture + matted asbestos strands
    ctx.save();
    wobblePath(cx, cy, r, n.seed, CFG.nodeWobble); ctx.clip();   // rough, mineral edge
    ctx.fillStyle = hexA(color, 0.07 + w * 0.30);
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    if (frost) {
      ctx.globalAlpha = 0.62 + w * 0.33;
      ctx.fillStyle = frost;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
      ctx.globalAlpha = 1;
    }
    bodyStrands(cx, cy, r, n.seed, inkTri(), 0.10 + w * 0.10);
    ctx.restore();

    // hairline border — noisy stroke width on the mineral rim (dashes become
    // sparse skipped segments when fuzzy)
    const bcol = w < 0.3
      ? 'rgba(' + PAL.main + ',' + (0.20 + breathe * 0.10).toFixed(3) + ')'
      : 'rgba(' + PAL.border + ',' + (0.24 + w * 0.55).toFixed(3) + ')';
    strokeNoisyRim(cx, cy, r, n.seed, CFG.nodeWobble, hot ? 1.3 : 0.9, bcol, w < 0.3);

    // deep-memory core: a settled inner ring marks sunk memories
    if (n.deep) {
      wobblePath(cx, cy, r * 0.55, n.seed + 3.7, CFG.coreWobble);
      ctx.strokeStyle = 'rgba(' + PAL.main + ',' + (0.30 + w * 0.40).toFixed(3) + ')';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }

    // clarity arc: a fine gauge tick showing remaining clarity
    ctx.beginPath();
    ctx.arc(cx, cy, r + 4, -Math.PI / 2, -Math.PI / 2 + w * TAU);
    ctx.strokeStyle = 'rgba(' + PAL.main + ',' + (0.10 + w * 0.30).toFixed(3) + ')';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Bubble style: glowing orb — glow intensity + disc area encode memory depth
  function drawBubbleNode(n, m, now, i) {
    const w = m.weight;
    const wob = (n.id === shakeId && now < shakeUntil)
      ? { x: (Math.random() - 0.5) * 5, y: (Math.random() - 0.5) * 5 } : { x: 0, y: 0 };
    const cx = n.x + wob.x, cy = n.y + wob.y;
    const r = n.r = 11 + w * 12;                   // area carries the depth cue
    const color = inkHex();     // surface: white ink on dark; deep: black ink on paper
    const hot = hoverId === n.id;
    const breathe = 0.5 + 0.5 * Math.sin(now / 1600 + i * 1.1);

    // inner stepped halo only — outermost layer removed (blur does the softening)
    const haloA = (0.09 + w * 0.14) * (0.8 + breathe * 0.2);
    [[r * 1.28, haloA * 0.55], [r * 1.1, haloA * 0.85]]
      .forEach(([rr, a]) => {
        ctx.fillStyle = hexA(color, a);
        wobblePath(cx, cy, rr, n.seed, CFG.nodeWobble * 0.85); ctx.fill();
      });

    // body: flat translucent fill, vivid memories sit denser — mineral rim
    ctx.fillStyle = hexA(color, 0.14 + w * 0.60);
    wobblePath(cx, cy, r, n.seed, CFG.nodeWobble); ctx.fill();

    // speckled grain inside the disc: matte film-noise + matted fibres
    if (frost) {
      ctx.save();
      wobblePath(cx, cy, r, n.seed, CFG.nodeWobble); ctx.clip();
      ctx.globalAlpha = 0.62 + w * 0.33;
      ctx.fillStyle = frost;
      ctx.fillRect(cx - r - 2, cy - r - 2, r * 2 + 4, r * 2 + 4);
      ctx.globalAlpha = 1;
      bodyStrands(cx, cy, r, n.seed, inkTri(), 0.08 + w * 0.08);
      ctx.restore();
    }

    // white-hot core: two stepped discs keep it soft without a gradient
    if (w > 0.3) {
      const ca = (w - 0.3) * 0.85 * (0.7 + breathe * 0.3);
      ctx.beginPath(); ctx.arc(cx, cy, r * (0.20 + w * 0.14), 0, TAU);
      ctx.fillStyle = hexA(inkHex(), ca * 0.45);
      ctx.fill();
      ctx.beginPath(); ctx.arc(cx, cy, r * (0.10 + w * 0.08), 0, TAU);
      ctx.fillStyle = hexA(inkHex(), ca);
      ctx.fill();
    }

    // rim: thin irregular ring with noisy stroke width — dim memories are
    // barely held together
    strokeNoisyRim(cx, cy, r, n.seed, CFG.nodeWobble, hot ? 1.4 : 0.9, hexA(color, 0.12 + w * 0.68), false);

    // deep-memory core: a settled inner ring marks sunk memories
    if (n.deep) {
      wobblePath(cx, cy, r * 0.55, n.seed + 3.7, CFG.coreWobble);
      ctx.strokeStyle = hexA(inkHex(), 0.30 + w * 0.40);
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
  }

  function drawDust(now) {
    dust.forEach(d => {
      const base = 0.05 + 0.16 * (0.5 + 0.5 * Math.sin(now / 2000 + d.ph));
      if (mode === 'bubble') {
        // depth cue: bubbles grow and brighten from top to bottom
        const depth = d.y / H;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.sz * (0.5 + depth), 0, TAU);
        ctx.fillStyle = 'rgba(' + inkTri() + ',' + Math.min(0.30, base * (0.4 + depth * 1.4)).toFixed(3) + ')';
        ctx.fill();
      } else {
        ctx.fillStyle = hexA(d.tint ? PAL.dust : PAL.spark, base);
        ctx.fillRect(d.x, d.y, d.sz, d.sz);
      }
    });
  }

  function drawParts(now) {
    parts.forEach(s => {
      const p = project(s.x, s.y, s.z || 0);
      const a = Math.min(1, s.age / 260) * (1 - s.age / s.ttl);
      if (s.kind === 'spark') {
        ctx.fillStyle = hexA(s.tint, Math.min(0.85, a * a * 0.9));
        const sz = Math.max(0.4, s.sz * p.s);
        ctx.fillRect(p.x, p.y, sz, sz);
      } else {
        // VHS-noise bubble: one shared carrier drives every bubble in sync —
        // irregular (frequency drifts) but collective, with synced tape dropouts
        const fl = 0.5 + 0.5 * Math.sin(now * 0.0045 + Math.sin(now / 4300) * 2.1);
        const gate = h1(Math.floor(now / 110) * 13.7);              // ~110ms slices
        const alpha = a * (0.22 + 0.78 * fl) * (gate < 0.14 ? 0.12 : 1);
        wobblePath(p.x, p.y, s.r * p.s, s.seed, 0.24);  // noisy blob, not a compass circle
        ctx.fillStyle = 'rgba(' + inkTri() + ',' + Math.min(0.75, alpha).toFixed(3) + ')';
        ctx.fill();
      }
    });
  }

  // Voice-spectrum background: a field of thin bars along the bottom edge.
  // Three sources, by priority: ① real mic (setAudioAnalyser), ② the piano
  // synth tap — while a note rings, bars ride its true frequency spectrum,
  // ③ quiet idle — low-amplitude slow breathing, no nervous jitter.
  function setAudioAnalyser(an) {
    audioAn = an || null;
    audioBuf = an ? new Uint8Array(an.frequencyBinCount) : null;
    barH = [];
  }

  function drawVoiceBars(now) {
    const step = 11, bw = 6;             // bar pitch / width
    const n = Math.ceil(W / step);
    const maxH = H * 0.22;
    // ① mic takes priority
    const mic = !!(audioAn && audioBuf);
    if (mic) audioAn.getByteFrequencyData(audioBuf);
    // ② piano tap: while a note has energy, drive bars from the real spectrum
    let piano = null;
    if (!mic && typeof Piano !== 'undefined' && Piano.getAnalyser) {
      const pAn = Piano.getAnalyser();
      if (pAn) {
        if (!pianoBuf || pianoBuf.length !== pAn.frequencyBinCount)
          pianoBuf = new Uint8Array(pAn.frequencyBinCount);
        pAn.getByteFrequencyData(pianoBuf);
        let sum = 0;
        for (let k = 0; k < pianoBuf.length; k++) sum += pianoBuf[k];
        if (sum / pianoBuf.length > 3) piano = pAn;   // don't false-trigger on silence
      }
    }
    const buf = mic ? audioBuf : pianoBuf;
    const active = mic || !!piano;
    if (barH.length !== n) barH = new Array(n).fill(0.2);
    ctx.fillStyle = 'rgba(' + PAL.main + ',' + (active ? 0.12 : 0.06) + ')';
    for (let i = 0; i < n; i++) {
      // envelope: taller mid-canvas, quieter at the edges
      const env = 0.55 + 0.45 * Math.sin((i / n) * Math.PI);
      if (active) {
        // real audio: sample the spectrum (skip near-DC bins, compress tail);
        // attack rises quickly, decay lingers like a VU meter
        const bin = Math.min(buf.length - 1,
          2 + Math.round(Math.pow(i / n, 1.5) * (buf.length - 4)));
        const target = Math.pow(buf[bin] / 255, 1.4) * (0.15 + 0.85 * env);
        barH[i] += (target - barH[i]) * (target > barH[i] ? 0.55 : 0.10);
      } else {
        // quiet idle: small amplitude, slow breathing only — the bars rest
        // until a memory is touched (lerped so live→idle lands softly)
        const rest = (0.05 + 0.13 * (0.5 + 0.5 * (
          Math.sin(now / 1500 + i * 0.55) * 0.55 +   // slow breathing
          Math.sin(now / 620 - i * 0.9) * 0.18       // gentle drift
        ))) * env;
        barH[i] += (rest - barH[i]) * 0.06;
      }
      const bh = Math.max(3, barH[i] * maxH);
      ctx.fillRect(i * step + 2, H - bh, bw, bh);
    }
  }

  // ---- per-node depth-of-field ----
  // One shared scratch canvas, sized per node: clear → draw the node at the
  // current zoom/pan → composite back through a single gaussian whose radius
  // is interpolated from the memory's weight. margin covers halo + label +
  // blur bleed so the fade never clips at the scratch edge.
  function nodeScratch(half) {
    const dpr = RDPR;   // same render resolution as the main canvas, so the offscreen blur benefits in fullscreen too
    const need = Math.ceil(half * 2 * dpr);
    if (!nodeBuf) { nodeBuf = document.createElement('canvas'); nodeCtx = nodeBuf.getContext('2d'); }
    if (nodeBuf.width !== need || nodeBuf.height !== need) {
      nodeBuf.width = need; nodeBuf.height = need;
    }
    nodeCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return need;
  }

  function drawNodeBlurred(drawNode, n, m, now, i, dim, dy, p) {
    dim = dim == null ? 1 : dim;
    dy = dy || 0;
    p = p || project(n.x, n.y + dy, n.z);
    const w = m.weight;
    // memory weight → clarity: weight 1 → nodeBlurMin (nearly sharp), weight 0 → nodeBlurMax;
    // (1-w)^1.35 stretches the low-memory end so high-weight ranges don't blur together.
    // In fullscreen the blurriest end is lightened by 45%: the fade metaphor
    // remains (low weight is still blurrier) without sinking into unreadable fog
    const bMax = gmax ? CFG.nodeBlurMax * 0.55 : CFG.nodeBlurMax;
    let blur = ((CFG.nodeBlurMin + (bMax - CFG.nodeBlurMin) * Math.pow(1 - w, 1.35))
      * (hoverId === n.id ? 0.35 : 1)              // hover = pulled up to your eyes for focus
      * (dim < 1 ? 1.6 : 1)) + (dim < 1 ? 5 : 0)   // nodes outside the spotlight sink into deeper fog
      + Math.max(0, n.z) * 0.018;                  // 2.5D: distant nodes are inherently blurrier (depth cue)
    if (!blurOn) blur = 0;                         // test switch: render all nodes unblurred as-is
    const r = mode === 'frost' ? 10 + w * 11 : 11 + w * 12;   // mirrors drawNode
    const margin = blur * 2.5 + 3;
    const half = (r + 14) * p.s + margin;       // halo + blur bleed (label moved to top layer)
    const need = nodeScratch(half);
    const dpr = RDPR;
    nodeCtx.clearRect(0, 0, need / dpr, need / dpr);
    // the drawNode family all draw through the module-level ctx — it must be
    // pointed at the scratch first, otherwise nodes would paint bare onto the
    // main canvas (no camera transform, no blur)
    const worldCtxSave = ctx;
    ctx = nodeCtx;
    nodeCtx.save();
    nodeCtx.translate(half, half);              // node centre → scratch centre
    nodeCtx.scale(p.s, p.s);                    // 2.5D: per-node projected scale
    nodeCtx.translate(-n.x, -(n.y + dy));       // tide sink offset
    drawNode(n, m, now, i);
    nodeCtx.restore();
    ctx = worldCtxSave;
    ctx.save();
    ctx.globalAlpha = dim;                      // spotlight / tide opacity
    if (ctx.filter !== undefined) ctx.filter = 'blur(' + blur.toFixed(2) + 'px)';
    ctx.drawImage(nodeBuf, 0, 0, need, need,
      p.x - half, p.y - half, half * 2, half * 2);
    ctx.restore();
  }

  function render(now) {
    // click-to-focus tween: ease the camera towards the focused node
    if (camAnim) {
      const t = Math.min(1, (now - camAnim.t0) / camAnim.dur);
      const s = 1 - Math.pow(1 - t, 3);  // easeOutCubic: fast start, gentle landing
      zoom = camAnim.z0 + (camAnim.z1 - camAnim.z0) * s;
      panX = camAnim.p0x + (camAnim.p1x - camAnim.p0x) * s;
      panY = camAnim.p0y + (camAnim.p1y - camAnim.p0y) * s;
      if (t >= 1) camAnim = null;
    }
    const mems = layerMems();
    // 1) the whole scene renders into the offscreen world buffer — every draw
    //    helper uses the module-level `ctx`, so just point it at the buffer
    ctx = worldCtx;
    ctx.clearRect(0, 0, W, H);
    const memMap = new Map(mems.map(m => [m.id, m]));
    // neighbourhood spotlight: selected node + 1-hop links stay lit, the rest dims;
    // the spotlight dies with its node (deleted / sunk to the deep layer)
    if (spotId && !memMap.has(spotId)) spotId = null;
    const nb = new Set();
    if (spotId) {
      nb.add(spotId);
      (memMap.get(spotId).links || []).forEach(l => { if (memMap.has(l)) nb.add(l); });
    }
    // tide drift: surface memories below the tide line sink (with a slow bob);
    // deep-layer memories never sink — they already live underwater
    const sinkDy = new Map();
    if (layer === 'surface') mems.forEach(m => {
      if (m.lost) return;
      const s = Math.max(0, (SINK_TH - m.weight) / SINK_TH);
      if (s > 0) sinkDy.set(m.id,
        s * SINK_MAX + Math.sin(now / 1300 + strSeed(m.id)) * 2.4 * s);
    });
    frame();
    drawVoiceBars(now);                  // faint spectrum wall behind everything
    drawDust(now);                       // atmosphere stays screen-fixed
    // 2.5D: edges, particles and ripples project each point individually —
    // no uniform transform, depth bends the scale per node
    edges(mems, memMap, now, nb, sinkDy);
    drawParts(now);
    drawRipples(memMap, now);

    // 2) the frosted pane: ONE clean gaussian pass of the scene — no ghosting,
    //    no misregistration, just true blur (readable through the glass)
    ctx = mainCtx;
    ctx.clearRect(0, 0, W, H);
    // deep layer (the "inner world"): white paper under the glass — the surface keeps the dark page bg
    if (layer === 'deep') {
      ctx.fillStyle = '#f4f3ef';
      ctx.fillRect(0, 0, W, H);
    }
    if (ctx.filter !== undefined) {
      ctx.save();
      // frosted blur: thinned to 55% (1.1px) in fullscreen so silk and node
      // rims stand out; the frost also obeys the blur master switch
      const fogR = gmax ? CFG.blurR * 0.55 : CFG.blurR;
      ctx.filter = blurOn ? 'blur(' + fogR.toFixed(2) + 'px)' : 'none';
      ctx.drawImage(worldBuf, 0, 0, W, H);
      ctx.filter = 'none';
      ctx.restore();
    } else {
      ctx.drawImage(worldBuf, 0, 0, W, H);   // no filter support: sharp fallback
    }
    // vignette: the pane thickens toward the edges
    const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.36, W / 2, H / 2, Math.hypot(W, H) / 2);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, layer === 'deep' ? 'rgba(96,90,80,0.10)' : 'rgba(0,0,0,0.12)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);

    // 3) node pass: each memory surfaces above the fog through its OWN blur —
    //    higher memory weight (weight ↑) means less blur, nearing full clarity;
    //    hover snaps it into focus instantly
    const drawNode = mode === 'frost' ? drawFrostNode : drawBubbleNode;
    nodes.forEach((n, i) => {
      const m = memMap.get(n.id); if (!m) return;
      const dy = sinkDy.get(n.id) || 0;
      const p = project(n.x, n.y + dy, n.z);
      // lit nodes ride the tide down but stay readable; unlit ones fog out
      const dim = (spotId && !nb.has(n.id)) ? 0.4 : 1 - dy / SINK_MAX * 0.5;
      drawNodeBlurred(drawNode, n, m, now, i, dim, dy, p);
    });

    // 4) label pass: text lives on the TOP layer — sharp, untouched by any
    //    blur, drawn after everything else (screen space, per-node projected)
    nodes.forEach(n => {
      const m = memMap.get(n.id);
      if (!m) return;
      if (spotId && !nb.has(n.id) && hoverId !== n.id) return;   // no labels outside the spotlight
      const p = project(n.x, n.y + (sinkDy.get(n.id) || 0), n.z);
      drawLabel(p.x, p.y, n.r * p.s, m, m.weight, hoverId === n.id, p.s);
    });

    // empty-layer hint (the deep layer starts empty)
    if (!nodes.length && hint) {
      ctx.fillStyle = 'rgba(' + PAL.label + ',0.4)';
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(hint, W / 2, H * 0.42);
    }
    // film grain belongs to the frosted world only
    // in fullscreen, grain is halved — grain noise over labels is another
    // accomplice of the "unreadable" look
    if (mode === 'frost' && grain) {
      ctx.globalAlpha = gmax ? 0.4 : 0.8;
      ctx.drawImage(grain, 0, 0, W, H);
      ctx.globalAlpha = 1;
    }
  }

  function loop(now) {
    const dt = Math.min(50, now - last);
    last = now;
    sync(); step(); updateParticles(dt, now); render(now);
    raf = requestAnimationFrame(loop);
  }

  /* ================= pointer interaction ================= */

  // 2.5D hit test: nodes are compared in SCREEN space at their projected
  // position — depth-correct picking for free
  function hit(sx, sy) {
    let best = null, bd = 1e9;
    nodes.forEach(n => {
      const p = project(n.x, n.y, n.z);
      const d = Math.hypot(sx - p.x, sy - p.y);
      if (d < n.r * p.s + 8 && d < bd) { bd = d; best = n; }
    });
    return best;
  }
  // screen → world at a given depth plane (used while dragging that node)
  function posZ(e, z) {
    const r = canvas.getBoundingClientRect();
    const s = (FOV / (FOV + z)) * zoom;
    const cx = (W / 2 - panX) / zoom, cy = (H / 2 - panY) / zoom;
    return {
      x: cx + (e.clientX - r.left - W / 2) / s,
      y: cy + (e.clientY - r.top - H / 2) / s
    };
  }
  // wheel zoom anchored at the cursor: the point under the pointer stays put
  function onWheel(e) {
    e.preventDefault();
    camAnim = null;                                    // wheel cancels the glide
    const r = canvas.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    const factor = Math.exp(-e.deltaY * 0.0015);      // smooth, trackpad-friendly
    const nz = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, zoom * factor));
    if (nz === zoom) return;
    panX = mx - (mx - panX) * (nz / zoom);
    panY = my - (my - panY) * (nz / zoom);
    zoom = nz;
  }
  // click-to-focus: glide the camera so the clicked node sits centre-screen,
  // zooming in noticeably (min 1.8×). If already zoomed past that, keep the
  // current zoom and just recentre. pan formula centres the node regardless
  // of its 2.5D depth z (the perspective term cancels at screen centre).
  // wheel/pointerdown cancels the glide — user takes over instantly.
  function focusNode(n) {
    const nz = Math.min(ZOOM_MAX, Math.max(zoom, 1.8));
    camAnim = {
      t0: performance.now(), dur: 850,
      z0: zoom, p0x: panX, p0y: panY,
      z1: nz,
      p1x: W / 2 - n.x * nz, p1y: H / 2 - n.y * nz
    };
  }

  function onDown(e) {
    camAnim = null;                                    // manual control takes over
    const r = canvas.getBoundingClientRect();
    const sx = e.clientX - r.left, sy = e.clientY - r.top;
    const n = hit(sx, sy);
    moved = false;
    if (n) {
      const p = posZ(e, n.z);                          // drag in the node's own depth plane
      drag = { id: n.id, x: p.x, y: p.y, z: n.z };
    } else {
      // blank space: pan the camera (screen-space delta, independent of zoom)
      panDrag = { sx, sy, px: panX, py: panY };
      canvas.style.cursor = 'grabbing';
    }
    canvas.setPointerCapture(e.pointerId);
  }
  function onMove(e) {
    const r = canvas.getBoundingClientRect();
    if (panDrag) {
      const dx = e.clientX - r.left - panDrag.sx, dy = e.clientY - r.top - panDrag.sy;
      if (Math.hypot(dx, dy) > 3) moved = true;
      panX = panDrag.px + dx;
      panY = panDrag.py + dy;
      return;
    }
    if (drag) {
      const p = posZ(e, drag.z);
      if (Math.hypot(p.x - drag.x, p.y - drag.y) > 3) moved = true;
      drag.x = p.x; drag.y = p.y;
      return;
    }
    const h = hit(e.clientX - r.left, e.clientY - r.top);
    hoverId = h ? h.id : null;
    canvas.style.cursor = h ? 'pointer' : 'grab';
  }
  function onUp(e) {
    const r = canvas.getBoundingClientRect();
    if (panDrag) {
      // a clean blank click (no pan) still closes any open popover
      // and lifts the spotlight back to the whole web
      if (!moved && onSelect) { spotId = null; onSelect(null, e.clientX, e.clientY); }
      panDrag = null;
    } else if (drag && !moved && onSelect) {
      const n = hit(e.clientX - r.left, e.clientY - r.top);
      if (n) {
        focusNode(n);
        // neighbourhood spotlight + echo ripple both trigger on a clean node click
        spotId = n.id;
        ripples.push({ src: n.id, x: n.x, y: n.y, z: n.z, t0: performance.now(), dur: 1400, kicked: new Set() });
        // random piano note: deep-memory nodes (n.deep) use the low-octave pool —
        // the deeper the memory, the deeper the tone.
        // try/catch fallback: audio failure (no device / blocked by browser)
        // must never break the click chain
        if (typeof Piano !== 'undefined') {
          try { Piano.play(n.deep); } catch (err) { console.warn('[Piano] 播放失败：', err); }
        }
        onSelect(n.id, e.clientX, e.clientY);
      }
    }
    drag = null;
    if (canvas.style.cursor === 'grabbing') canvas.style.cursor = 'grab';
  }

  function shake(id) {
    shakeId = id;
    shakeUntil = performance.now() + 1400;
    const n = nodes.find(v => v.id === id);
    if (!n) return;
    const color = inkHex();
    (mode === 'frost' ? emitSparks : emitBubbles)(n, 0.15, color, 1); // explosive pulse on shake
  }

  return { init, shake, sync, setMode, getMode, setLayer, getLayer, setHint, setTheme, setAudioAnalyser, setBlur, getBlur, setGmax };
})();
