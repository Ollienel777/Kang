/* Contour terrain for the ThirdFirst column and modal, after the topographic
   map on thirdfirst.com. A slowly drifting noise field is traced into contour
   lines; every fifth line is an index contour, drawn heavier, as on a real topo
   map. Moving the pointer over the column or the card raises a soft hill the
   contours flow around, which settles once the pointer rests. The column's map
   runs only while it can be seen, and the modal's only while it is open, so at
   most one is ever drawing. Visitors who prefer reduced motion get a still frame
   in both. */
(() => {
  const canvases = document.querySelectorAll('canvas[data-terrain]');
  if (!canvases.length) return;

  // ── Improved Perlin noise in (x, y, time), with a fixed seed so the terrain
  //    looks the same on every visit ──
  const P = new Uint8Array(512);
  {
    const p = Array.from({ length: 256 }, (_, i) => i);
    let seed = 20270104;
    for (let i = 255; i > 0; i--) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const j = seed % (i + 1);
      [p[i], p[j]] = [p[j], p[i]];
    }
    for (let i = 0; i < 512; i++) P[i] = p[i & 255];
  }
  const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
  const lerp = (a, b, t) => a + t * (b - a);
  function grad(h, x, y, z) {
    const u = h < 8 ? x : y;
    const v = h < 4 ? y : (h === 12 || h === 14 ? x : z);
    return ((h & 1) ? -u : u) + ((h & 2) ? -v : v);
  }
  function noise(x, y, z) {
    const fx = Math.floor(x), fy = Math.floor(y), fz = Math.floor(z);
    const X = fx & 255, Y = fy & 255, Z = fz & 255;
    x -= fx; y -= fy; z -= fz;
    const u = fade(x), v = fade(y), w = fade(z);
    const A = P[X] + Y, AA = P[A] + Z, AB = P[A + 1] + Z;
    const B = P[X + 1] + Y, BA = P[B] + Z, BB = P[B + 1] + Z;
    return lerp(
      lerp(lerp(grad(P[AA] & 15, x, y, z),         grad(P[BA] & 15, x - 1, y, z),         u),
           lerp(grad(P[AB] & 15, x, y - 1, z),     grad(P[BB] & 15, x - 1, y - 1, z),     u), v),
      lerp(lerp(grad(P[AA + 1] & 15, x, y, z - 1), grad(P[BA + 1] & 15, x - 1, y, z - 1), u),
           lerp(grad(P[AB + 1] & 15, x, y - 1, z - 1), grad(P[BB + 1] & 15, x - 1, y - 1, z - 1), u), v),
      w);
  }

  const INTERVAL    = 0.072;  // height between contour lines
  const INDEX_EVERY = 5;      // every fifth contour is an index line
  const DRIFT       = 2.4e-5; // noise time units per millisecond
  const FRAME_MS    = 30;     // about 30fps is plenty for a slow drift
  // The pointer hill is a Gaussian, `width` in px. The modal's would span the
  // whole column and read as a general swell, so the column gets a narrower,
  // steeper one that still shows as rings around the pointer.
  const HILL_MODAL  = { width: 160, height: 0.36 };
  const HILL_COLUMN = { width: 92,  height: 0.6 };
  // How far the site's water (water.js) lifts the column's map as it passes, so a
  // wake reads as contour lines too.
  const RIPPLE      = 0.26;
  const HILL_LINGER = 1200;   // ms the hill holds after the pointer stops
  const HILL_EASE   = 450;    // ms time constant for the hill rising and settling

  // Marching squares. Corners: a top-left, b top-right, c bottom-right, d
  // bottom-left; bits a=8 b=4 c=2 d=1 are set where the corner is above the
  // level. Edges: 0 top, 1 right, 2 bottom, 3 left. The two saddles (5, 10)
  // are resolved by the cell's centre value at draw time.
  const SEGMENTS = [
    [], [[3, 2]], [[2, 1]], [[3, 1]], [[0, 1]], null, [[0, 2]], [[3, 0]],
    [[3, 0]], [[0, 2]], null, [[0, 1]], [[3, 1]], [[1, 2]], [[3, 2]], [],
  ];

  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  function terrain(canvas) {
    const ctx   = canvas.getContext('2d');
    const col   = canvas.closest('.col');
    const modal = canvas.closest('.modal');
    // What the pointer moves over. In a column the canvas sits in .col-bg, under
    // the text, where no pointer event lands, so the whole column listens.
    const host  = col || canvas.parentElement;
    const hill  = col ? HILL_COLUMN : HILL_MODAL;
    const hill2 = 2 * hill.width * hill.width;
    const peakEl = host.querySelector('[data-terrain-peak]');
    const pointer = { x: 0, y: 0, strength: 0, movedAt: -Infinity };
    let w = 0, h = 0, cell = 10, cols = 0, rows = 0, field = new Float32Array(0);
    let peak = null, lineColor = '', indexColor = '';
    let raf = 0, lastFrame = 0;
    let clock = 0;  // ms of drift so far; stands still while paused, so resuming never jumps

    function resize() {
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      if (!w || !h) return false;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width  = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cell = w < 700 ? 8 : 10;
      cols = Math.ceil(w / cell) + 1;
      rows = Math.ceil(h / cell) + 1;
      field = new Float32Array(cols * rows);

      const css = getComputedStyle(canvas);
      lineColor  = css.getPropertyValue('--tf-line').trim();
      indexColor = css.getPropertyValue('--tf-index').trim();

      // A permanent summit under the pin, so its rings stay centred on it.
      if (peakEl) {
        const c = canvas.getBoundingClientRect();
        const p = peakEl.getBoundingClientRect();
        const r = Math.min(Math.max(Math.min(w, h) * 0.16, 50), 120);
        peak = { x: p.left + p.width / 2 - c.left, y: p.top + p.height / 2 - c.top, r2: 2 * r * r };
      }
      return true;
    }

    function draw() {
      const t = clock * DRIFT + 7.3;
      const scale = 1 / Math.max(320, 0.34 * Math.min(w, 1600));
      const at = col && window.siteWater?.moving && canvas.getBoundingClientRect();
      const water = at && window.siteWater.reaches(at) ? window.siteWater : null;

      for (let j = 0; j < rows; j++) {
        const y = j * cell;
        for (let i = 0; i < cols; i++) {
          const x = i * cell;
          let v = noise(x * scale, y * scale, t)
                + 0.45 * noise(x * scale * 2.2 + 11.7, y * scale * 2.2 + 5.3, t * 1.5 + 3.1);
          if (peak) {
            const dx = x - peak.x, dy = y - peak.y;
            const g = Math.exp(-(dx * dx + dy * dy) / peak.r2);
            v = v * (1 - 0.8 * g) + g;
          }
          if (pointer.strength > 0.002) {
            const dx = x - pointer.x, dy = y - pointer.y;
            v += hill.height * pointer.strength * Math.exp(-(dx * dx + dy * dy) / hill2);
          }
          if (water) v += RIPPLE * water.height(at.left + x, at.top + y);
          field[j * cols + i] = v;
        }
      }

      const lines = new Path2D(), index = new Path2D();
      for (let j = 0; j < rows - 1; j++) {
        const y0 = j * cell;
        for (let i = 0; i < cols - 1; i++) {
          const x0 = i * cell;
          const k = j * cols + i;
          const a = field[k], b = field[k + 1], c = field[k + cols + 1], d = field[k + cols];
          const lo = Math.ceil(Math.min(a, b, c, d) / INTERVAL);
          const hi = Math.floor(Math.max(a, b, c, d) / INTERVAL);
          for (let n = lo; n <= hi; n++) {
            const level = n * INTERVAL;
            const bits = (a > level ? 8 : 0) | (b > level ? 4 : 0) | (c > level ? 2 : 0) | (d > level ? 1 : 0);
            let segs = SEGMENTS[bits];
            if (!segs) {
              const centreAbove = (a + b + c + d) / 4 > level;
              segs = (bits === 5) === centreAbove ? [[3, 0], [1, 2]] : [[0, 1], [2, 3]];
            }
            if (!segs.length) continue;
            const path = ((n % INDEX_EVERY) + INDEX_EVERY) % INDEX_EVERY === 0 ? index : lines;
            for (const [e1, e2] of segs) {
              edgePoint(e1, level, a, b, c, d, x0, y0); path.moveTo(px, py);
              edgePoint(e2, level, a, b, c, d, x0, y0); path.lineTo(px, py);
            }
          }
        }
      }

      ctx.clearRect(0, 0, w, h);
      ctx.lineCap = 'round';
      ctx.lineWidth = 0.9;
      ctx.strokeStyle = lineColor;
      ctx.stroke(lines);
      ctx.lineWidth = 1.25;
      ctx.strokeStyle = indexColor;
      ctx.stroke(index);
    }

    // Where the contour at `level` crosses edge e of the cell at (x0, y0);
    // written to px, py so the inner loop allocates nothing.
    let px = 0, py = 0;
    function edgePoint(e, level, a, b, c, d, x0, y0) {
      if (e === 0)      { px = x0 + cell * (level - a) / (b - a); py = y0; }
      else if (e === 1) { px = x0 + cell; py = y0 + cell * (level - b) / (c - b); }
      else if (e === 2) { px = x0 + cell * (level - d) / (c - d); py = y0 + cell; }
      else              { px = x0; py = y0 + cell * (level - a) / (d - a); }
    }

    function frame(now) {
      raf = requestAnimationFrame(frame);
      if (now - lastFrame < FRAME_MS) return;
      // By elapsed time, not per frame, so a slow machine gets the same motion.
      // Capped, so coming back to a hidden tab carries on from where it was.
      const dt = Math.min(now - lastFrame, 250);
      lastFrame = now;
      clock += dt;
      const target = now - pointer.movedAt < HILL_LINGER ? 1 : 0;
      pointer.strength += (target - pointer.strength) * (1 - Math.exp(-dt / HILL_EASE));
      if (w && h) draw();
    }

    function onPointer(e) {
      if (e.pointerType === 'touch') return;  // a finger scrolling the text is not a cursor
      const r = canvas.getBoundingClientRect();
      pointer.x = e.clientX - r.left;
      pointer.y = e.clientY - r.top;
      pointer.movedAt = performance.now();
    }

    function play() {
      if (raf) return;
      lastFrame = performance.now();
      raf = requestAnimationFrame(frame);
    }

    function pause() {
      cancelAnimationFrame(raf);
      raf = 0;
    }

    // Draws the first frame, and a fresh one whenever the size changes, playing
    // or not. A canvas inside a modal has no size until the modal opens.
    new ResizeObserver(() => { if (resize()) draw(); }).observe(canvas);
    if (reduceMotion) return;

    host.addEventListener('pointermove', onPointer, { passive: true });

    if (modal) {
      // Watch the class, the same way the carousels do.
      new MutationObserver(() => {
        if (modal.classList.contains('is-open')) { play(); return; }
        pause();
        pointer.strength = 0;  // the next opening starts without a hill
        pointer.movedAt = -Infinity;
      }).observe(modal, { attributes: true, attributeFilter: ['class'] });
    } else {
      let onScreen = false;
      const update = () => {
        const covered = document.querySelector('.modal.is-open');
        if (onScreen && !covered && !host.classList.contains('is-filtered')) play();
        else pause();
      };
      new IntersectionObserver(entries => {
        onScreen = entries[entries.length - 1].isIntersecting;
        update();
      }).observe(host);
      // Filtering the column out and opening any modal are both class changes.
      // Watched from the body because the resume modal is added after load.
      new MutationObserver(update)
        .observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
    }
  }

  canvases.forEach(terrain);
})();
