/* A thin sheet of water over the whole site. The pointer leaves a wake in it, and a
   click or tap leaves rings. It is the same wave simulation as the koi pond's
   surface (pond.js), only fainter, so the page reads as one stretch of water that
   ends in the pond.

   Nothing runs until the pointer moves, only the disturbed part of the surface is
   worked out, and it all stops once the water is still. The ponds have water of
   their own, so this one keeps out of them, and it rests while a modal is open.
   Ripples belong to the page, so they scroll with it.

   Other scripts reach the water through window.siteWater, in window coordinates:
   the ThirdFirst map (terrain.js) bends to it, and the travelling koi and the
   landing petals (stream.js) stir it, and the photos bend under it (warp.js). Visitors who prefer reduced motion get no water. A slow machine gets
   coarser water, then photos that hold still, and if that is still too much, none. */
(() => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const STEP   = 1 / 60;  // seconds per step of the water
  const SPEED  = 118;     // px a second, as in the pond
  const STILL  = .0025;   // a height too small to see
  const LIGHT  = 118;     // the brightest a crest gets, of 255
  const SHADE  = 70;      // the darkest a trough gets, seen over photos
  const MOON   = 236 << 16 | 228 << 8 | 226;  // moonlight, as the pixel bytes run: blue, green, red
  const BUDGET = 5;       // ms a frame, on average over TRIAL frames, before cutting back
  const BENDS  = 3;       // ms more while the photos bend too
  const TRIAL  = 90;

  const scroller = document.querySelector('.world');  // the home page scrolls sideways in here
  // Ponds go dark towards their text, and this water fades in as they do: from and to
  // are px above the bottom edge. A pond under several columns goes dark at a height of
  // its own in each.
  const taken = [...document.querySelectorAll('canvas[data-pond]')].flatMap(canvas =>
    canvas.dataset.pondHosts ? [...document.querySelectorAll(canvas.dataset.pondHosts)] : [canvas]).map(el => ({ el, from: 0, to: 0 }));
  function measureFades() {
    for (const c of taken) {
      const label = c.el.querySelector('.section-label'), css = getComputedStyle(label || c.el);
      if (label) {
        c.from = c.el.getBoundingClientRect().bottom - label.getBoundingClientRect().top + parseFloat(css.getPropertyValue('--fade-above'));
        c.to   = c.from - parseFloat(css.getPropertyValue('--fade'));
      } else {
        c.from = parseFloat(css.getPropertyValue('--dark-from')) || 0;
      }
    }
  }
  const canvas   = document.createElement('canvas');
  canvas.className = 'water';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.append(canvas);
  // One canvas pixel per cell of water; the browser smooths it up to size.
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  let cell = 5, cols = 0, rows = 0, now = null, before = null, spare = null, image = null, pixels = null;
  let box = null;               // the disturbed part, in cells
  let atX = 0, atY = 0;         // how far the page has scrolled, in whole cells...
  let offX = 0, offY = 0;       // ...and the canvas's position for the remainder, in px
  let raf = 0, last = 0, debt = 0, spent = 0, frames = 0, coarse = 1, drops = [];
  const pointer = { x: 0, y: 0, cx: 0, cy: 0, known: false };

  function resize() {
    cell = Math.min(10, Math.max(4, Math.sqrt(innerWidth * innerHeight / 40000))) * coarse;
    cols = Math.ceil(innerWidth / cell) + 3;   // a spare cell on each side
    rows = Math.ceil(innerHeight / cell) + 3;
    canvas.width = cols; canvas.height = rows;
    canvas.style.width = cols * cell + 'px';
    canvas.style.height = rows * cell + 'px';
    now    = new Float32Array(cols * rows);
    before = new Float32Array(cols * rows);
    spare  = new Float32Array(cols * rows);
    image  = ctx.createImageData(cols, rows);
    pixels = new Uint32Array(image.data.buffer);
    box = null;
    drops = [];
    pointer.known = false;
    measureFades();
  }

  // ── Keeping the ripples on the page as it scrolls ──
  let px = 0, py = 0, placed = '';
  function readScroll() {  // on scroll only: asking every frame makes the browser lay the page out again
    px = scroller ? scroller.scrollLeft : scrollX;
    py = scroller ? 0 : scrollY;
    if (raf) follow();
  }
  function follow() {
    const nx = Math.round(px / cell), ny = Math.round(py / cell);
    if (nx !== atX || ny !== atY) shift(nx - atX, ny - atY);
    atX = nx; atY = ny;
    offX = nx * cell - px - cell;
    offY = ny * cell - py - cell;
    const place = `translate(${offX}px, ${offY}px)`;
    if (place !== placed) canvas.style.transform = placed = place;
  }
  function shift(dx, dy) {
    if (!box) return;
    const move = field => {
      spare.fill(0);
      const from = Math.max(0, dx), to = Math.min(cols, cols + dx);
      for (let j = Math.max(0, -dy); j < Math.min(rows, rows - dy) && from < to; j++) {
        const row = (j + dy) * cols;
        spare.set(field.subarray(row + from, row + to), j * cols + from - dx);
      }
      const old = field;
      field = spare; spare = old;
      return field;
    };
    now = move(now);
    before = move(before);
    for (const d of drops) { d.i -= dx; d.j -= dy; }
    touch(box.l - dx, box.t - dy, box.r - dx, box.b - dy, true);
  }

  // ── The water ──
  function touch(l, t, r, b, fresh) {  // add to the disturbed part, or start it over
    if (box && !fresh) { l = Math.min(l, box.l); t = Math.min(t, box.t); r = Math.max(r, box.r); b = Math.max(b, box.b); }
    l = Math.max(1, l); t = Math.max(1, t); r = Math.min(cols - 2, r); b = Math.min(rows - 2, b);
    box = l <= r && t <= b ? { l, t, r, b } : null;
  }
  function poke(ci, cj, radius, amount) {
    const r = radius / cell, reach = Math.ceil(r * 2.4);
    const l = Math.max(1, Math.floor(ci - reach)), right = Math.min(cols - 2, Math.ceil(ci + reach));
    const t = Math.max(1, Math.floor(cj - reach)), b = Math.min(rows - 2, Math.ceil(cj + reach));
    if (l > right || t > b) return;
    for (let j = t; j <= b; j++) {
      for (let i = l; i <= right; i++) now[j * cols + i] += amount * Math.exp(-((i - ci) ** 2 + (j - cj) ** 2) / (r * r));
    }
    touch(l - 1, t - 1, right + 1, b + 1);
  }

  function step() {
    for (let n = drops.length - 1; n >= 0; n--) {  // something landing bobs, which makes several rings
      const d = drops[n];
      d.age += STEP;
      poke(d.i, d.j, 8, d.strength * Math.cos(d.age * 19) * Math.exp(-d.age / .2));
      if (d.age > .8) drops.splice(n, 1);
    }
    if (!box) return;
    touch(box.l - 1, box.t - 1, box.r + 1, box.b + 1);
    const c = Math.min(SPEED * STEP / cell, .68), side = c * c * 4 / 6, corner = c * c / 6, self = 1 - c * c * 20 / 6;
    const a = now, z = before, w = cols;  // locals: the inner loop is the whole cost
    for (let j = box.t; j <= box.b; j++) {
      for (let k = j * w + box.l, end = j * w + box.r; k <= end; k++) {
        const v = a[k];
        z[k] = (v * self + (v - z[k]) * .982
          + side * (a[k - 1] + a[k + 1] + a[k - w] + a[k + w])
          + corner * (a[k - w - 1] + a[k - w + 1] + a[k + w - 1] + a[k + w + 1])) * .996;
      }
    }
    // Waves leave through the edges instead of bouncing back.
    const m = (c - 1) / (c + 1);
    for (let i = 0; i < cols; i++) {
      const b = (rows - 1) * cols + i;
      before[i] = now[i + cols] + m * (before[i + cols] - now[i]);
      before[b] = now[b - cols] + m * (before[b - cols] - now[b]);
    }
    for (let j = 0; j < rows; j++) {
      const l = j * cols, r = l + cols - 1;
      before[l] = now[l + 1] + m * (before[l + 1] - now[l]);
      before[r] = now[r - 1] + m * (before[r - 1] - now[r]);
    }
    [now, before] = [before, now];
  }

  function draw() {
    ctx.clearRect(0, 0, cols, rows);
    if (!box) return;
    const out = pixels, a = now, w = cols, { l, t, r, b } = box;
    let l2 = cols, t2 = rows, r2 = 0, b2 = 0;
    for (let j = t; j <= b; j++) {
      for (let i = l; i <= r; i++) {
        const k = j * w + i, v = a[k];
        if (v > STILL || v < -STILL) {
          if (i < l2) l2 = i;
          if (i > r2) r2 = i;
          if (j < t2) t2 = j;
          if (j > b2) b2 = j;
        }
        const s = (a[k - 1] - a[k + 1]) * .62 + (a[k + w] - a[k - w]) * .78;  // lit from the upper right
        if (s > .003) {
          const lit = Math.min(1, (s - .003) * 1.7);
          out[k] = MOON | (LIGHT * lit * (.55 + .45 * lit)) << 24;
        } else {
          out[k] = Math.min(SHADE, -s * 110) << 24;
        }
      }
    }
    ctx.putImageData(image, 0, 0, l, t, r - l + 1, b - t + 1);
    ctx.globalCompositeOperation = 'destination-out';
    for (const c of taken) {
      const q = c.el.getBoundingClientRect();
      if (!q.width || q.right < 0 || q.left > innerWidth || q.bottom < 0 || q.top > innerHeight) continue;
      const y = v => (v - offY) / cell;
      ctx.fillStyle = '#000';
      if (c.from) {
        ctx.fillStyle = ctx.createLinearGradient(0, y(q.bottom - c.from), 0, y(q.bottom - c.to));
        ctx.fillStyle.addColorStop(0, '#000');
        ctx.fillStyle.addColorStop(1, 'transparent');
      }
      ctx.fillRect((q.left - offX) / cell, y(q.top), q.width / cell, q.height / cell);
    }
    ctx.globalCompositeOperation = 'source-over';
    lens?.({ now, cols, rows, cell, offX, offY, box });
    if (l2 > r2) box = null; else touch(l2 - 2, t2 - 2, r2 + 2, b2 + 2, true);
  }

  // ── Running only while the water moves ──
  const blocked = () => document.hidden || document.querySelector('.modal.is-open');
  function wake() {
    if (raf) return;
    last = performance.now();
    debt = 0;
    raf = requestAnimationFrame(frame);
  }
  function rest() {
    cancelAnimationFrame(raf);
    raf = 0;
    now.fill(0);
    before.fill(0);
    box = null;
    drops = [];
    pointer.known = false;
    ctx.clearRect(0, 0, cols, rows);
    lens?.(null);
  }
  function frame(time) {
    if (blocked() || (!box && !drops.length)) { rest(); return; }
    raf = requestAnimationFrame(frame);
    const gap = time - last;
    if (gap < 12) return;  // no need to outrun 60fps on a fast display
    last = time;
    const began = performance.now();
    debt = Math.min(debt + gap / 1000, STEP * 2);  // never catch up more: on a slow machine that snowballs
    while (debt >= STEP) { step(); debt -= STEP; }
    draw();
    const budget = lens ? BUDGET + BENDS : BUDGET;
    spent += Math.min(performance.now() - began, budget * 3);  // so that one hitch is not taken for a slow machine
    if (++frames < TRIAL && !(frames > 12 && spent / frames > budget * 2)) return;  // sooner if it is hopeless
    if (spent / frames > budget) {
      rest();
      // Cut back a step at a time: first the water is coarser, then the photos hold
      // still, and finally there is no water.
      if (coarse === 1) { coarse = 1.5; resize(); }
      else if (lens) lens = null;
      else { quit(); return; }
    }
    spent = frames = 0;
  }

  // ── Pointer ──
  const isTaken = (x, y) => taken.some(c => {
    const q = c.el.getBoundingClientRect();
    return x >= q.left && x <= q.right && y >= q.top && y <= q.bottom - c.from;
  });
  function onMove(e) {
    if (e.pointerType === 'touch') return;  // a finger scrolling is not a cursor
    if (blocked()) { pointer.known = false; return; }
    follow();
    const x = e.clientX - offX + atX * cell, y = e.clientY - offY + atY * cell;  // on the page, not the window
    if (pointer.known && !isTaken(e.clientX, e.clientY)) {
      const dx = x - pointer.x, dy = y - pointer.y;
      // Scrolling under a still pointer, or dragging the page along, stirs nothing.
      const dist = Math.min(Math.hypot(dx, dy), Math.hypot(e.clientX - pointer.cx, e.clientY - pointer.cy));
      if (dist > 0) {
        const steps = Math.min(60, Math.ceil(dist / cell / 1.5)), push = Math.min(.09 + dist * .006, .2);
        const i = pointer.x / cell - atX - .5, j = pointer.y / cell - atY - .5;
        for (let n = 1; n <= steps; n++) poke(i + dx * n / steps / cell, j + dy * n / steps / cell, 6.5, push);
        wake();
      }
    }
    Object.assign(pointer, { x, y, cx: e.clientX, cy: e.clientY, known: true });
  }
  function drop(x, y, strength) {
    if (gone || blocked() || isTaken(x, y)) return;
    follow();
    drops.push({ i: (x - offX) / cell - .5, j: (y - offY) / cell - .5, strength, age: 0 });
    wake();
  }
  function onClick(e) {
    if (e.detail) drop(e.clientX, e.clientY, .95);  // detail 0: pressed with the keyboard
  }
  const onLeave = () => { pointer.known = false; };
  let gone = false;
  let lens = null;  // called with the water after each frame, and with null once it is still
  function quit() {
    gone = true;
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('click', onClick);
    (scroller || window).removeEventListener('scroll', readScroll);
    removeEventListener('resize', resize);
    canvas.remove();
  }

  window.siteWater = {
    drop,
    set lens(show) { lens = show; },
    get moving() { return !!box; },
    reaches(r) {  // whether any ripple is inside this rectangle
      return !!box && (box.r + 1) * cell + offX > r.left && box.l * cell + offX < r.right
        && (box.b + 1) * cell + offY > r.top && box.t * cell + offY < r.bottom;
    },
    stir(x, y, radius, amount) {
      if (gone || blocked() || isTaken(x, y)) return;
      follow();
      poke((x - offX) / cell - .5, (y - offY) / cell - .5, radius, amount);
      wake();
    },
    height(x, y) {
      const i = (x - offX) / cell - .5, j = (y - offY) / cell - .5, i0 = Math.floor(i), j0 = Math.floor(j);
      if (i0 < 0 || j0 < 0 || i0 > cols - 2 || j0 > rows - 2) return 0;
      const k = j0 * cols + i0, u = i - i0, v = j - j0;
      return (now[k] * (1 - u) + now[k + 1] * u) * (1 - v) + (now[k + cols] * (1 - u) + now[k + cols + 1] * u) * v;
    },
  };

  resize();
  readScroll();
  (scroller || window).addEventListener('scroll', readScroll, { passive: true });
  document.addEventListener('pointermove', onMove, { passive: true });
  document.addEventListener('click', onClick);
  document.documentElement.addEventListener('pointerleave', onLeave);
  addEventListener('resize', resize);
  document.fonts?.ready.then(measureFades);
})();
