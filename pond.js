/* Koi pond at night, seen from above. A canvas marked data-pond="tancho kohaku ..."
   gets one koi per name (see KOI below), some sakura petals, and a real water
   surface: a small wave simulation that the pointer, the petals and the koi all
   disturb, and that bends whatever lies under it.

   The koi notice the pointer. Rest it on the water or move it slowly and they come
   nose-in to look; sweep it past them and they bolt. A click or tap scatters a
   little food.

   Text inside the enclosing [data-pond-host] is kept clear: koi steer around it,
   unless there is food beyond it, and any part of one that does cross goes dark. A pond that lies under whole
   columns (data-pond-hosts selects them) has too little water left for that, so
   there the koi swim behind the text, dimmed only where words are over them. A pond only runs while it is on
   screen, the tab is visible and no modal is open, or only the one it is in. In a
   pond with data-pond-lure, resting on anything that selects brings the koi over to
   point at the link in it. Visitors who prefer reduced
   motion get one composed still frame. A koi from elsewhere can join a pond and
   leave it again through window.koi (see stream.js). Colours and sizes come from CSS custom
   properties. */
(() => {
  const canvases = document.querySelectorAll('canvas[data-pond]');
  if (!canvases.length) return;

  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const TAU   = Math.PI * 2;
  const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;
  const lerp  = (a, b, t) => a + t * (b - a);
  const smooth = (lo, hi, v) => { const t = clamp((v - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t); };
  const ease  = (dt, tau) => 1 - Math.exp(-dt / tau);  // share of the way to a target after dt
  const wrap  = a => a - TAU * Math.round(a / TAU);    // an angle as -PI..PI

  // Seeded, so the pond opens on the same composition on every visit.
  function rng(seed) {
    return () => {
      seed = (seed + 0x6D2B79F5) >>> 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ── KOI ──
  // Each variety is a base colour and a list of patches in body space: u runs from
  // the nose (0) to the root of the tail (1), v from one flank (-1) to the other (1).
  // A patch is [colour, u, v, length, width]. Later patches paint over earlier ones.
  const KOI = {
    tancho:  { size: 1.06, base: 'white', seed: 3,  patches: [
      ['red', .125, 0, .068, .50]] },
    kohaku:  { size: 1.14, base: 'white', seed: 11, patches: [
      ['red', .15, .06, .095, .74], ['red', .43, -.2, .145, 1.05], ['red', .73, .22, .1, .95], ['red', .98, 0, .06, 1]] },
    sanke:   { size: 1.0,  base: 'white', seed: 23, patches: [
      ['red', .13, -.05, .08, .7], ['red', .38, .28, .11, .85], ['red', .64, -.12, .14, .95],
      ['black', .34, -.5, .05, .3], ['black', .5, .35, .055, .34], ['black', .71, -.3, .045, .3], ['black', .85, .25, .04, .3]] },
    showa:   { size: 1.08, base: 'black', seed: 37, patches: [
      ['white', .3, .55, .1, .6], ['white', .58, -.5, .13, .62], ['white', .86, .1, .06, .8],
      ['red', .14, .08, .085, .66], ['red', .46, .1, .13, .72], ['red', .76, .05, .07, .6]] },
    utsuri:  { size: .94,  base: 'black', seed: 53, patches: [
      ['white', .1, -.35, .09, .6], ['white', .34, .35, .12, .66], ['white', .6, -.38, .13, .7], ['white', .88, .2, .08, .8]] },
    benigoi: { size: .9,   base: 'red',   seed: 71, patches: [] },
    maruten: { size: .84,  base: 'white', seed: 97, patches: [
      ['red', .12, 0, .06, .46], ['red', .5, .15, .17, 1.05], ['red', .84, -.1, .06, .85]] },
  };
  const PIGMENT = { white: [246, 241, 233], red: [205, 42, 52], black: [27, 27, 32] };

  // Half the body's width along its length, as a share of body length.
  const WIDTHS = [[0, .058], [.06, .073], [.13, .089], [.22, .104], [.34, .113], [.48, .107],
                  [.62, .087], [.76, .06], [.88, .037], [1, .027]];
  const MAX_HALF = .113;
  function halfWidth(u) {
    let i = 1;
    while (i < WIDTHS.length - 1 && WIDTHS[i][0] < u) i++;
    const [u0, w0] = WIDTHS[i - 1], [u1, w1] = WIDTHS[i];
    const t = clamp((u - u0) / (u1 - u0), 0, 1);
    const w = lerp(w0, w1, t * t * (3 - 2 * t));
    if (u >= .07) return w;
    const n = 1 - Math.max(u, 0) / .07;  // round off the snout
    return w * Math.sqrt(Math.max(0, 1 - n * n));
  }

  // Value noise, for ragged patch edges.
  function hash(a, b, seed) {
    let h = Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(seed, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function noise(x, y, seed) {
    const ix = Math.floor(x), iy = Math.floor(y);
    const u = smooth(0, 1, x - ix), v = smooth(0, 1, y - iy);
    return lerp(lerp(hash(ix, iy, seed), hash(ix + 1, iy, seed), u),
                lerp(hash(ix, iy + 1, seed), hash(ix + 1, iy + 1, seed), u), v);
  }

  // A koi's skin is painted once, straight, at double size, then laid along the
  // bending spine in slices. That is what makes scales and markings affordable.
  // Painting is done a few columns at a time: skinPainter returns a function that
  // works until the given moment and returns the skin once it is finished.
  const SKIN_RES = 2;
  const SKIN_PAD = 5;  // room in front of the snout for the barbels
  function skinPainter(koi, len) {
    const c = document.createElement('canvas');
    const midY = Math.ceil(len * MAX_HALF + 4);
    c.width  = Math.ceil((len + SKIN_PAD) * SKIN_RES);
    c.height = midY * 2 * SKIN_RES;
    const g = c.getContext('2d');
    const img = g.createImageData(c.width, c.height);
    const scale = len * .026, girth = MAX_HALF * len, data = img.data;
    const base = PIGMENT[koi.base];
    const patches = koi.patches.map(([colour, u, v, ru, rv]) => ({ ink: colour === 'black' ? 1 : 0, rgb: PIGMENT[colour], u, v, ru, rv }));

    function column(px) {
      const u = ((px + .5) / SKIN_RES - SKIN_PAD) / len;
      if (u <= 0 || u >= 1) return;
      // The skin ends in a rounded tongue laid over the root of the tail fin.
      const half = halfWidth(u) * len * Math.sqrt(1 - clamp((u - .93) / .07, 0, 1) ** 2);
      const row = Math.floor(u * len / (scale * .82)), fx = u * len / (scale * .82) - row;
      const scaly = smooth(.2, .27, u), wet = 26 * smooth(.03, .2, u) * (1 - smooth(.6, 1, u));
      const from = Math.max(0, Math.floor((midY - half) * SKIN_RES) - 1);
      const to   = Math.min(c.height, Math.ceil((midY + half) * SKIN_RES) + 1);
      for (let py = from; py < to; py++) {
        const y = (py + .5) / SKIN_RES - midY;
        const cover = clamp((half - Math.abs(y)) * SKIN_RES + .5, 0, 1);
        if (!cover) continue;
        const v = clamp(y / half, -1, 1), q = y / girth;

        let r = base[0], gr = base[1], b = base[2], ink = koi.base === 'black' ? 1 : 0, ragged = 9;
        for (let n = 0; n < patches.length; n++) {
          const p = patches[n], du = (u - p.u) / p.ru, dq = (q - p.v) / p.rv;
          const d = Math.sqrt(du * du + dq * dq);
          if (d > 1.6) continue;
          if (ragged === 9) {  // the same for every patch here, and only worked out near one
            ragged = (noise(u * 17, q * 3.2, koi.seed) - .5) * .62 + (noise(u * 44, q * 8, koi.seed + 1) - .5) * .22;
          }
          // On real koi a patch ends sharply towards the tail and softly towards the head.
          const soft = u < p.u ? .16 : .06;
          const m = 1 - smooth(1 - soft, 1 + soft, d + ragged);
          r = lerp(r, p.rgb[0], m); gr = lerp(gr, p.rgb[1], m); b = lerp(b, p.rgb[2], m);
          ink = lerp(ink, p.ink, m);
        }

        const round = Math.sqrt(1 - v * v);
        let light = .44 + .6 * Math.pow(round, .7);
        if (scaly) {
          // Overlapping scales, each darker at its trailing edge.
          const across = y / scale + (row & 1) * .5, fy = (across - Math.round(across)) * 1.7;
          light *= 1 - .15 * smooth(.5, 1.05, Math.sqrt(fx * fx + fy * fy)) * scaly * (.35 + .65 * round);
        }
        // Wet back, and a rim so black skin still reads against black water.
        const sheen = wet * Math.exp(-14.8 * v * v);
        const rim = ink * 34 * Math.pow(1 - round, 1.4);

        const k = (py * c.width + px) * 4;
        data[k]     = r  * light + sheen + rim;
        data[k + 1] = gr * light + sheen + rim;
        data[k + 2] = b  * light + sheen + rim;
        data[k + 3] = 255 * cover;
      }
    }

    let next = 0;
    return until => {
      while (next < c.width) {
        column(next++);
        if (performance.now() > until) return null;
      }
      g.putImageData(img, 0, 0);
      paintHead(g, koi, len, midY);
      const root = (midY * SKIN_RES * c.width + Math.round((len * .97 + SKIN_PAD) * SKIN_RES)) * 4;
      return { image: c, midY, rootTint: Array.from(data.slice(root, root + 3)).join(', ') };
    };
  }

  // Gill covers, barbels, nostrils, eyes and the dorsal fin, drawn over the paint.
  function paintHead(g, koi, len, midY) {
    g.setTransform(SKIN_RES, 0, 0, SKIN_RES, SKIN_PAD * SKIN_RES, midY * SKIN_RES);
    g.scale(len, len);
    const darkHead = koi.base === 'black';
    for (const side of [-1, 1]) {
      g.strokeStyle = 'rgba(20, 8, 10, .3)';  // gill cover
      g.lineWidth = .007;
      g.beginPath();
      g.moveTo(.178, side * .034);
      g.quadraticCurveTo(.222, side * .058, .205, side * .096);
      g.stroke();
      g.strokeStyle = darkHead ? 'rgba(190, 184, 180, .5)' : 'rgba(246, 236, 226, .75)';  // barbel
      g.lineWidth = .006;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(.012, side * .03);
      g.quadraticCurveTo(-.006, side * .044, -.012, side * .058);
      g.stroke();
      g.fillStyle = 'rgba(20, 8, 10, .45)';  // nostril
      g.beginPath(); g.ellipse(.044, side * .026, .006, .004, 0, 0, TAU); g.fill();
      g.fillStyle = darkHead ? '#5a5558' : '#d8cfc6';  // eye, set out on the cheek
      g.beginPath(); g.ellipse(.088, side * .075, .0145, .0105, side * .25, 0, TAU); g.fill();
      g.fillStyle = '#08080a';
      g.beginPath(); g.ellipse(.087, side * .0775, .0105, .0085, side * .25, 0, TAU); g.fill();
      g.fillStyle = 'rgba(255, 255, 255, .85)';
      g.beginPath(); g.arc(.083, side * .0755, .0025, 0, TAU); g.fill();
    }
    // The dorsal fin, edge-on from above.
    g.fillStyle = koi.base === 'red' ? 'rgba(236, 120, 118, .55)' : darkHead ? 'rgba(200, 196, 194, .4)' : 'rgba(255, 252, 247, .6)';
    g.beginPath();
    g.moveTo(.36, 0);
    g.quadraticCurveTo(.46, -.017, .7, -.003);
    g.quadraticCurveTo(.46, .013, .36, 0);
    g.fill();
    g.strokeStyle = 'rgba(20, 8, 10, .28)';
    g.lineWidth = .005;
    g.beginPath(); g.moveTo(.36, .004); g.quadraticCurveTo(.48, .018, .7, .001); g.stroke();
  }

  const FIN_TINT = { white: '250, 244, 236', red: '222, 92, 92', black: '176, 172, 174' };

  // One paired fin, unit length along +x from its root, leading edge at -y.
  function finPath(g) {
    g.beginPath();
    g.moveTo(0, -.05);
    g.bezierCurveTo(.25, -.24, .66, -.36, .93, -.27);
    g.bezierCurveTo(1.06, -.2, 1.0, .06, .84, .2);
    g.bezierCurveTo(.62, .36, .28, .3, 0, .09);
    g.closePath();
  }
  function paintFin(koi, len) {
    const L = len * .25, c = document.createElement('canvas');
    c.width = Math.ceil((L * 1.1 + 2) * SKIN_RES);
    c.height = Math.ceil((L * .8 + 2) * SKIN_RES);
    const g = c.getContext('2d');
    g.setTransform(L * SKIN_RES, 0, 0, L * SKIN_RES, SKIN_RES, c.height / 2);
    const tint = FIN_TINT[koi.base];
    const fill = g.createRadialGradient(0, 0, 0, 0, 0, 1.05);
    fill.addColorStop(0, `rgba(${tint}, .85)`);
    fill.addColorStop(.45, `rgba(${tint}, .5)`);
    fill.addColorStop(1, `rgba(${tint}, .2)`);
    finPath(g);
    g.fillStyle = fill;
    g.fill();
    g.save();
    g.clip();
    g.strokeStyle = `rgba(${tint}, .5)`;
    g.lineWidth = .016;
    for (let i = 0; i <= 9; i++) {  // rays
      const a = lerp(-.34, .36, i / 9);
      g.beginPath();
      g.moveTo(0, .02 + a * .12);
      g.quadraticCurveTo(.5, a * .85, 1.05, a * 1.25);
      g.stroke();
    }
    g.restore();
    finPath(g);
    g.strokeStyle = `rgba(${tint}, .55)`;
    g.lineWidth = .014;
    g.stroke();
    return { image: c, scale: 1 / SKIN_RES, rootX: 1, rootY: c.height / 2 / SKIN_RES };
  }

  // Skins are kept, one per variety and size. Dresses koi k if there is time before
  // `until`; otherwise the work picks up where it left off on the next call.
  const wardrobe = new Map();
  function dress(k, until) {
    const key = k.variety.seed + ':' + k.len;
    if (!wardrobe.has(key)) wardrobe.set(key, { paint: skinPainter(k.variety, k.len), skin: null, fin: null });
    const kit = wardrobe.get(key);
    if (!kit.skin) {
      kit.skin = kit.paint(until);
      if (!kit.skin) return;
      kit.fin = paintFin(k.variety, k.len);
    }
    k.skin = kit.skin;
    k.fin  = kit.fin;
  }

  // ── PETALS ──
  function paintPetal(tone) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    g.setTransform(28, 0, 0, 28, 32, 32);
    const fill = g.createLinearGradient(0, 1, 0, -1);
    fill.addColorStop(0, tone[1]);
    fill.addColorStop(.55, tone[0]);
    fill.addColorStop(1, '#fdf3f1');
    g.beginPath();  // a cherry petal: a narrow base and a notched tip
    g.moveTo(0, .98);
    g.bezierCurveTo(-.5, .62, -.86, -.1, -.5, -.74);
    g.quadraticCurveTo(-.32, -.98, -.13, -.93);
    g.lineTo(0, -.68);
    g.lineTo(.13, -.93);
    g.quadraticCurveTo(.32, -.98, .5, -.74);
    g.bezierCurveTo(.86, -.1, .5, .62, 0, .98);
    g.fillStyle = fill;
    g.fill();
    g.strokeStyle = 'rgba(191, 44, 58, .22)';
    g.lineWidth = .04;
    g.beginPath();
    g.moveTo(0, .9); g.quadraticCurveTo(.05, .1, 0, -.6);
    g.moveTo(0, .8); g.quadraticCurveTo(-.3, .2, -.3, -.5);
    g.moveTo(0, .8); g.quadraticCurveTo(.3, .2, .3, -.5);
    g.stroke();
    return c;
  }
  const petalArt = [['#f3cdd1', '#d9808b'], ['#f8dfe0', '#e3a0a8'], ['#eab4bb', '#c95f6d']].map(paintPetal);

  // ── MOTION ──
  const SAMPLES     = 40;     // points along the drawn spine, tail fin included
  const REACH       = 1.3;    // the spine runs this many body lengths, nose to tail tip
  const BODY        = Math.round((SAMPLES - 1) / REACH);  // samples up to the root of the tail
  const GIRTH       = Float32Array.from({ length: BODY + 1 }, (_, i) => halfWidth(i / BODY));
  const NODES       = 14;     // points that actually follow the head
  const CRUISE      = .3;     // body lengths a second
  const WAVE_STEP   = 1 / 60; // seconds per step of the water
  const WAVE_SPEED  = 118;    // px a second
  const FAST        = 950;    // px a second: a pointer this quick is a threat
  const SLOW        = 330;    // px a second: slower than this is interesting
  const FOOD_LIFE   = 16;     // seconds before uneaten food sinks
  const VEIL        = .8;     // how far the pond dims behind text that koi may pass under,
  const VEIL_FINE   = .95;    // behind small print,
  const VEIL_BIG    = .5;     // and behind titles, which need it least
  // Calm water still catches the light: four long, low swells, [x, y] radians a px
  // and radians a second. Where their crests meet there is a brief, narrow glint.
  const SWELL = [[.02, .105, .9], [-.025, .088, .7], [.007, .064, .55], [-.011, .137, 1.2]];

  // A new koi of this variety, lying straight behind its nose at (x, y).
  function hatch(variety, len, x, y, heading, curl = 0) {
    return {
      variety, len, heading, turn: 0, speed: len * CRUISE, phase: 0,
      node: Array.from({ length: NODES }, (_, n) => {
        const back = n * len * REACH / (NODES - 1), bend = heading - back / len * curl;
        return { x: x - Math.cos(bend) * back, y: y - Math.sin(bend) * back };
      }),
      depth: 0, deep: 0, dim: [0, 0, 0, 0], effort: 1, effortAt: 0, fold: 0,
      bold: 1, interest: 0, bored: 0,
      alarm: 0, fleeX: 0, fleeY: 0, goal: null, goalAt: 0, after: null, trying: 0, lost: null, shown: 0, skin: null, fin: null,
      px: new Float32Array(SAMPLES), py: new Float32Array(SAMPLES),
      nx: new Float32Array(SAMPLES), ny: new Float32Array(SAMPLES),
    };
  }

  // Turn towards an angle, `keen` radians a second for each radian off course.
  function steer(k, angle, dt, keen, agility, nimble) {
    const want = clamp(wrap(angle - k.heading) * keen, -agility, agility);
    k.turn += (want - k.turn) * ease(dt, nimble);
    k.heading += k.turn * dt;
  }

  // Swim at the speed set, beating the tail and folding the fins to suit, and tow
  // the body behind the head: each point follows the one in front, within the bend
  // a spine allows.
  function swimOn(k, dt) {
    const { node, len } = k, head = node[0], rate = k.speed / len;
    k.phase += dt * TAU * (.42 + 1.5 * rate) * (.55 + .45 * k.effort);
    k.fold += (clamp((rate - .45) / .9, 0, 1) - k.fold) * ease(dt, .18);
    head.x += Math.cos(k.heading) * k.speed * dt;
    head.y += Math.sin(k.heading) * k.speed * dt;
    const seg = len * REACH / (NODES - 1), bend = .15 + .1 * k.alarm;
    let prev = k.heading + Math.PI;
    for (let n = 1; n < NODES; n++) {
      const a = node[n - 1], b = node[n];
      let ang = Math.atan2(b.y - a.y, b.x - a.x);
      ang = prev + clamp(wrap(ang - prev), -bend, bend);
      b.x = a.x + Math.cos(ang) * seg;
      b.y = a.y + Math.sin(ang) * seg;
      prev = ang;
    }
  }

  // Draws koi on a canvas. `view` says where the canvas is: its top left corner
  // (x, y) in the koi's own coordinates, its dpr, and slope(x, y), which writes the
  // slope of the water there to view.sx and view.sy.
  function brush(ctx, view) {
    // The drawn spine: the chain smoothed, plus the swimming wave that grows
    // towards the tail, then bent by whatever the surface is doing above it.
    function pose(k) {
      const { node, len, px, py, nx, ny } = k;
      const rate = k.speed / len;
      const amp = len * (.018 + .042 * Math.min(1, rate / 1.1)) * (.3 + .7 * k.effort);
      for (let i = 0; i < SAMPLES; i++) {
        const s = i / (SAMPLES - 1), f = s * (NODES - 1), n = Math.min(NODES - 2, Math.floor(f)), t = f - n;
        const p0 = node[Math.max(0, n - 1)], p1 = node[n], p2 = node[n + 1], p3 = node[Math.min(NODES - 1, n + 2)];
        const t2 = t * t, t3 = t2 * t;
        const x = .5 * (2 * p1.x + (p2.x - p0.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (3 * p1.x - p0.x - 3 * p2.x + p3.x) * t3);
        const y = .5 * (2 * p1.y + (p2.y - p0.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (3 * p1.y - p0.y - 3 * p2.y + p3.y) * t3);
        const tx = p2.x - p1.x, ty = p2.y - p1.y, tl = Math.hypot(tx, ty) || 1;
        const u = s * REACH;
        const sway = amp * (.1 + .9 * Math.pow(u, 1.7)) * Math.sin(k.phase - u * TAU / 1.12);
        view.slope(x, y);
        px[i] = x - view.x - ty / tl * sway - clamp(view.sx * 7, -4, 4);
        py[i] = y - view.y + tx / tl * sway - clamp(view.sy * 7, -4, 4);
      }
      for (let i = 0; i < SAMPLES; i++) {
        const a = Math.max(0, i - 1), b = Math.min(SAMPLES - 1, i + 1);
        const tx = px[b] - px[a], ty = py[b] - py[a], tl = Math.hypot(tx, ty) || 1;
        nx[i] = -ty / tl; ny[i] = tx / tl;
      }
    }

    // A point u body lengths back from the nose and `off` to the side; into ox, oy.
    let ox = 0, oy = 0;
    function at(k, u, off) {
      const f = clamp(u / REACH, 0, 1) * (SAMPLES - 1), i = Math.min(SAMPLES - 2, Math.floor(f)), t = f - i;
      ox = lerp(k.px[i], k.px[i + 1], t) + lerp(k.nx[i], k.nx[i + 1], t) * off;
      oy = lerp(k.py[i], k.py[i + 1], t) + lerp(k.ny[i], k.ny[i + 1], t) * off;
    }

    function outline(k, dx, dy, grow) {
      ctx.beginPath();
      for (let i = 0; i <= BODY; i++) {
        const hw = GIRTH[i] * k.len * grow;
        ctx.lineTo(k.px[i] + k.nx[i] * hw + dx, k.py[i] + k.ny[i] * hw + dy);
      }
      for (let i = BODY; i >= 0; i--) {
        const hw = GIRTH[i] * k.len * grow;
        ctx.lineTo(k.px[i] - k.nx[i] * hw + dx, k.py[i] - k.ny[i] * hw + dy);
      }
      ctx.closePath();
    }

    function drawTail(k) {
      const L = k.len, tint = FIN_TINT[k.variety.base];
      // The blade opens as it sweeps and narrows as it turns edge-on.
      const spread = L * (.082 + .03 * Math.sin(k.phase * .5 + 1) * k.effort) * (1 - .35 * k.fold);
      at(k, .94, 0); const x0 = ox, y0 = oy;
      at(k, REACH, 0);
      const fill = ctx.createLinearGradient(x0, y0, ox, oy);
      fill.addColorStop(0, `rgb(${k.skin.rootTint})`);  // the fin takes over the body's colour, then clears
      fill.addColorStop(.16, `rgba(${k.skin.rootTint}, .95)`);
      fill.addColorStop(.42, `rgba(${tint}, .55)`);
      fill.addColorStop(1, `rgba(${tint}, .16)`);
      ctx.fillStyle = fill;
      const to = (u1, o1, u2, o2) => { at(k, u1, o1); const cx = ox, cy = oy; at(k, u2, o2); ctx.quadraticCurveTo(cx, cy, ox, oy); };
      const root = L * .025;
      ctx.beginPath();
      at(k, .92, root); ctx.moveTo(ox, oy);
      to(1.09, spread * .72, REACH, spread * 1.12);
      to(1.2, spread * .62, 1.155, 0);
      to(1.2, -spread * .62, REACH, -spread * 1.12);
      to(1.09, -spread * .72, .92, -root);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = `rgba(${tint}, .3)`;
      ctx.lineWidth = Math.max(.6, L * .0045);
      ctx.beginPath();
      for (const side of [-1, 1]) {
        for (let r = 0; r < 5; r++) {
          const o = (r + .5) / 5;
          at(k, .99, side * root * o); ctx.moveTo(ox, oy);
          to(1.09, side * spread * .6 * o, lerp(1.14, 1.265, Math.pow(o, 1.4)), side * spread * .96 * o);
        }
      }
      ctx.stroke();
    }

    function drawFin(k, u, side, scale, spread) {
      const dpr = view.dpr;
      const i = Math.round(u / REACH * (SAMPLES - 1));
      const hw = halfWidth(u) * k.len * .8 * side;
      const x = k.px[i] + k.nx[i] * hw, y = k.py[i] + k.ny[i] * hw;
      const a = Math.atan2(-k.nx[i], k.ny[i]) + side * spread;  // swept back, then opened out
      const cos = Math.cos(a) * scale * dpr, sin = Math.sin(a) * scale * dpr;
      ctx.setTransform(cos, sin, sin * side, -cos * side, x * dpr, y * dpr);
      const f = k.fin;
      ctx.drawImage(f.image, -f.rootX, -f.rootY, f.image.width * f.scale, f.image.height * f.scale);
    }

    function drawKoi(k) {
      if (!k.skin) return;
      const { len, px, py, nx, ny } = k, dpr = view.dpr;
      const show = smooth(0, 1, k.shown);
      ctx.globalAlpha = show;

      // Shadow, so one koi passing over another reads as above it.
      ctx.fillStyle = 'rgba(0, 0, 0, .21)';
      for (const grow of [1.18, .86]) { outline(k, -len * .04, len * .085, grow); ctx.fill(); }

      const clear = n => show * (1 - .9 * k.dim[n]);  // the fins are thin, so they just fade
      ctx.globalAlpha = clear(3);
      drawTail(k);
      const scull = Math.sin(k.phase * .5) * .16 * (1 - k.fold);
      const flare = lerp(1.02, .34, k.fold);
      for (const side of [-1, 1]) {
        const lean = clamp(k.turn * side * .16, -.3, .3);
        ctx.globalAlpha = clear(0);
        drawFin(k, .235, side, 1, flare + scull * side + lean);
        ctx.globalAlpha = clear(1);
        drawFin(k, .56, side, .56, lerp(.72, .3, k.fold) - scull * side * .6);
      }

      // The skin, slice by slice, tail first.
      ctx.globalAlpha = show;
      const slice = len / BODY;
      for (let i = BODY - 1; i >= 0; i--) {
        const dx = px[i + 1] - px[i], dy = py[i + 1] - py[i], stretch = Math.hypot(dx, dy) / slice;
        const ux = dx / slice, uy = dy / slice;
        ctx.setTransform(ux * dpr, uy * dpr, nx[i] * dpr, ny[i] * dpr, px[i] * dpr, py[i] * dpr);
        // Overlap the next slice by as much as this bend would open a gap on its outside.
        const bend = Math.abs(nx[i] * ny[i + 1] - ny[i] * nx[i + 1]);
        const from = i ? i * slice : -SKIN_PAD;
        const wide = (i + 1) * slice - from + (.8 + bend * GIRTH[i] * len) / (stretch || 1);
        const s0 = (from + SKIN_PAD) * SKIN_RES;
        const sw = Math.min(wide * SKIN_RES, k.skin.image.width - s0);
        ctx.drawImage(k.skin.image, s0, 0, sw, k.skin.image.height, from - i * slice, -k.skin.midY, sw / SKIN_RES, k.skin.midY * 2);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Water between us and a deeper koi.
      if (Math.max(...k.dim) > .01) {
        const murk = ctx.createLinearGradient(px[0], py[0], px[BODY], py[BODY]);
        [0, .4, .8, 1].forEach((u, n) => murk.addColorStop(u, `rgba(9, 9, 11, ${k.dim[n].toFixed(3)})`));
        ctx.fillStyle = murk;
        outline(k, 0, 0, 1.05);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    return { pose, drawKoi };
  }

  const ponds = new Map();  // by canvas, for a koi from outside to join and leave

  function pond(canvas, index) {
    const ctx  = canvas.getContext('2d');
    const cast = canvas.dataset.pond.trim().split(/\s+/).map(name => KOI[name]).filter(Boolean);
    const hosts = canvas.dataset.pondHosts
      ? [...document.querySelectorAll(canvas.dataset.pondHosts)]
      : [canvas.closest('[data-pond-host]')].filter(Boolean);
    const through = !!canvas.dataset.pondHosts;  // whether koi may swim behind the text
    const view = { x: 0, y: 0, dpr: 1, sx: 0, sy: 0, slope };
    const { pose, drawKoi } = brush(ctx, view);
    const pointer = { x: 0, y: 0, cx: 0, cy: 0, vx: 0, vy: 0, speed: 0, calm: 0, at: 0, inside: false, reading: false };
    const pressed = { x: 0, y: 0 };
    const room = canvas.closest('.modal');  // the pop-up this pond is in, if any
    let lure = null;                        // where the link being pointed at ends

    let w = 0, h = 0, dpr = 1, size = 150;
    let quiet = [], veils = [], shade = null, open = null;
    let koi = [], petals = [], food = [], drops = [];
    let raf = 0, last = 0, clock = 0, waveDebt = 0, rand = null;

    // ── Water: a height field, stepped with the wave equation ──
    let cell = 4, cols = 0, rows = 0, now = null, before = null;
    let surface = null, surfaceCtx = null, surfaceImg = null, pixels = null, light = null, swell = [], glints = null, tick = 0;

    function buildWater(css) {
      cell = clamp(Math.sqrt(w * h / 30000), 4, 6);
      cols = Math.ceil(w / cell) + 1;
      rows = Math.ceil(h / cell) + 1;
      now    = new Float32Array(cols * rows);
      before = new Float32Array(cols * rows);
      surface = document.createElement('canvas');
      surface.width = cols; surface.height = rows;
      // Kept in main memory: it is rewritten every frame, and that halves the frame cost.
      surfaceCtx = surface.getContext('2d', { willReadFrequently: true });
      surfaceImg = surfaceCtx.createImageData(cols, rows);
      pixels = new Uint32Array(surfaceImg.data.buffer);
      glints = new Uint8Array(cols * rows);

      // Each swell splits into a part per row, fixed, and a part per column, moving.
      swell = SWELL.map(([kx, ky, rate]) => ({
        kx: kx * cell, rate, colCos: new Float32Array(cols), colSin: new Float32Array(cols),
        rowCos: Float32Array.from({ length: rows }, (_, j) => Math.cos(j * cell * ky)),
        rowSin: Float32Array.from({ length: rows }, (_, j) => Math.sin(j * cell * ky)),
      }));

      // Ripples catch the moon, and near the lantern glow they catch red instead.
      const read = (name, fallback) => { const v = parseFloat(css.getPropertyValue(name)); return Number.isNaN(v) ? fallback : v; };
      const gx = read('--glow-x', 0) * w, gy = read('--glow-y', 0) * h, gr = read('--glow-r', 0);
      light = new Uint8ClampedArray(cols * rows * 4);
      for (let j = 0, k = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++, k += 4) {
          const t = gr ? 1 - smooth(gr * .25, gr, Math.hypot(i * cell - gx, j * cell - gy)) : 0;
          light[k]     = lerp(226, 238, t);
          light[k + 1] = lerp(228, 84, t);
          light[k + 2] = lerp(236, 92, t);
          light[k + 3] = 255 * (1 - .75 * inQuiet(i * cell, j * cell));  // hushed behind text
        }
      }
    }

    function poke(x, y, radius, amount) {  // push the surface at a point
      const r = radius / cell, ci = x / cell, cj = y / cell, reach = Math.ceil(r * 2.4);
      for (let j = Math.max(1, Math.floor(cj - reach)); j <= Math.min(rows - 2, cj + reach); j++) {
        for (let i = Math.max(1, Math.floor(ci - reach)); i <= Math.min(cols - 2, ci + reach); i++) {
          const d2 = ((i - ci) ** 2 + (j - cj) ** 2) / (r * r);
          now[j * cols + i] += amount * Math.exp(-d2);
        }
      }
    }

    // Something landing bobs for a moment, which is what makes several rings.
    function drop(x, y, strength) { drops.push({ x, y, strength, age: 0 }); }

    function stepWater() {
      for (let i = drops.length - 1; i >= 0; i--) {
        const d = drops[i];
        d.age += WAVE_STEP;
        poke(d.x, d.y, 8, d.strength * Math.cos(d.age * 19) * Math.exp(-d.age / .2));
        if (d.age > .8) drops.splice(i, 1);
      }
      const c  = Math.min(WAVE_SPEED * WAVE_STEP / cell, .68), c2 = c * c;
      for (let j = 1; j < rows - 1; j++) {
        for (let k = j * cols + 1, end = k + cols - 2; k < end; k++) {
          const v = now[k];
          // The nine-point Laplacian: with only four neighbours, rings come out square.
          const spread = (4 * (now[k - 1] + now[k + 1] + now[k - cols] + now[k + cols])
            + now[k - cols - 1] + now[k - cols + 1] + now[k + cols - 1] + now[k + cols + 1] - 20 * v) / 6;
          before[k] = (v + (v - before[k]) * .986 + c2 * spread) * .9985;
        }
      }
      // Let waves leave through the edges instead of bouncing back.
      const m = (c - 1) / (c + 1);
      for (let i = 0; i < cols; i++) {
        const t = i, b = (rows - 1) * cols + i;
        before[t] = now[t + cols] + m * (before[t + cols] - now[t]);
        before[b] = now[b - cols] + m * (before[b - cols] - now[b]);
      }
      for (let j = 0; j < rows; j++) {
        const l = j * cols, r = l + cols - 1;
        before[l] = now[l + 1] + m * (before[l + 1] - now[l]);
        before[r] = now[r - 1] + m * (before[r - 1] - now[r]);
      }
      [now, before] = [before, now];
    }

    // Slope of the surface at a point, written to view.sx, view.sy.
    function slope(x, y) {
      const i = Math.round(x / cell), j = Math.round(y / cell);
      if (i < 1 || j < 1 || i > cols - 2 || j > rows - 2) { view.sx = view.sy = 0; return; }
      const k = j * cols + i;
      view.sx = now[k + 1] - now[k - 1];
      view.sy = now[k + cols] - now[k - cols];
    }

    function moveSwell() {
      for (const n of swell) {
        for (let i = 0; i < cols; i++) {
          n.colCos[i] = Math.cos(i * n.kx - clock * n.rate);
          n.colSin[i] = Math.sin(i * n.kx - clock * n.rate);
        }
      }
      const [a, b, c, d] = swell;
      const ac = a.colCos, as = a.colSin, bc = b.colCos, bs = b.colSin;
      const cc = c.colCos, cs = c.colSin, dc = d.colCos, ds = d.colSin;
      for (let j = 0, k = 0; j < rows; j++) {
        const ax = a.rowCos[j], ay = a.rowSin[j], bx = b.rowCos[j], by = b.rowSin[j];
        const cx = c.rowCos[j], cy = c.rowSin[j], dx = d.rowCos[j], dy = d.rowSin[j];
        for (let i = 0; i < cols; i++, k++) {
          const crest = ac[i] * ax - as[i] * ay + bc[i] * bx - bs[i] * by
                      + cc[i] * cx - cs[i] * cy + dc[i] * dx - ds[i] * dy;
          glints[k] = crest > 1.3 ? (crest - 1.3) * 13 : 0;
        }
      }
    }

    function drawSurface() {
      if (tick++ % 2 === 0) moveSwell();  // slow enough to need only every other frame
      const px = surfaceImg.data;
      for (let j = 1; j < rows - 1; j++) {
        for (let i = 1; i < cols - 1; i++) {
          const k = j * cols + i, o = k * 4;
          // Lit from the upper right.
          const s = (now[k + 1] - now[k - 1]) * -.62 + (now[k + cols] - now[k - cols]) * .78;
          const glint = glints[k];
          if (s > .003 || glint) {
            const a = s < .003 ? 0 : Math.min(1, (s - .003) * 1.7);
            px[o] = light[o]; px[o + 1] = light[o + 1]; px[o + 2] = light[o + 2];
            px[o + 3] = (200 * a * (.55 + .45 * a) + glint) * light[o + 3] / 255;
          } else {
            px[o] = px[o + 1] = px[o + 2] = 0;
            px[o + 3] = Math.min(120, -s * 190);
          }
        }
      }
      // The outermost cells have no slope of their own, so they copy their neighbours.
      for (let i = 0; i < cols; i++) { pixels[i] = pixels[i + cols]; pixels[(rows - 1) * cols + i] = pixels[(rows - 2) * cols + i]; }
      for (let k = 0; k < rows * cols; k += cols) { pixels[k] = pixels[k + 1]; pixels[k + cols - 1] = pixels[k + cols - 2]; }
      surfaceCtx.putImageData(surfaceImg, 0, 0);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(surface, -cell / 2, -cell / 2, cols * cell, rows * cell);
      ctx.imageSmoothingQuality = 'low';
    }

    // ── Layout ──
    // The box each host's text actually fills, and the open water around them.
    function measureQuiet(css) {
      // Strips along the top and bottom can be kept clear as well: the nav floats
      // over one, and the water fades out through the other.
      const top = parseFloat(css.getPropertyValue('--clear-top')) || 0;
      const end = h - (parseFloat(css.getPropertyValue('--clear-bottom')) || 0);
      quiet = [];
      if (top) quiet.push({ l: -1e4, t: -1e4, r: 1e4, b: top });
      if (end < h) quiet.push({ l: -1e4, t: end, r: 1e4, b: 1e4 });
      open = { x: 0, y: top, w, h: end - top };
      veils = [];
      shade = null;
      const box = canvas.getBoundingClientRect();
      const lines = hosts.filter(host => host.offsetWidth > 1 && !host.classList.contains('is-filtered'))
        .flatMap(host => textBoxes(host, box));
      if (through) { veils = lines; shade = drawShade(); return; }
      if (!lines.length) return;

      const pad = 34;
      const text = {
        l: Math.min(...lines.map(q => q.l)) - pad, t: Math.min(...lines.map(q => q.t)) - pad,
        r: Math.max(...lines.map(q => q.r)) + pad, b: Math.max(...lines.map(q => q.b)) + pad, words: true,
      };
      // A gap too narrow to swim through belongs to the text.
      if (text.l < size * .6) text.l = -1e4;
      if (text.t - top < size * .6) text.t = -1e4;
      if (w - text.r < size * .6) text.r = 1e4;
      if (end - text.b < size * .6) text.b = 1e4;
      quiet.push(text);
      const sides = [
        { x: 0, y: top, w, h: text.t - top }, { x: 0, y: text.b, w, h: end - text.b },
        { x: 0, y: top, w: text.l, h: end - top }, { x: text.r, y: top, w: w - text.r, h: end - top },
      ].filter(s => s.w > 0 && s.h > 0);
      if (sides.length) open = sides.reduce((a, s) => s.w * s.h > a.w * a.h ? s : a);
    }
    // The box of each run of text in a host, from the canvas's top left corner.
    function textBoxes(host, box) {
      const range = document.createRange(), boxes = [];
      const walk = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        if (!walk.currentNode.data.trim()) continue;
        range.selectNodeContents(walk.currentNode);
        const size = parseFloat(getComputedStyle(walk.currentNode.parentElement).fontSize);
        const veil = size < 12 ? VEIL_FINE : size > 28 ? VEIL_BIG : VEIL;
        for (const c of range.getClientRects()) {
          boxes.push({ l: c.left - box.left, t: c.top - box.top, r: c.right - box.left, b: c.bottom - box.top, veil });
        }
      }
      return boxes;
    }
    // How deep inside the text a point is: 0 outside, 1 well within.
    function inBox(q, x, y) { return smooth(-14, 26, Math.min(x - q.l, q.r - x, y - q.t, q.b - y)); }
    function inQuiet(x, y) {
      let deep = 0;
      for (const q of quiet) deep = Math.max(deep, inBox(q, x, y));
      return deep;
    }
    // How much the pond dims at a point for text the koi may pass behind.
    function behind(x, y) {
      let deep = 0;
      for (const q of veils) deep = Math.max(deep, q.veil * smooth(-30, 2, Math.min(x - q.l, q.r - x, y - q.t, q.b - y)));
      return deep;
    }
    // All of that as a picture, to take out of each frame: the words stay readable
    // whatever passes, and a koi dims only where they are.
    function drawShade() {
      const step = 4, c = document.createElement('canvas'), g = c.getContext('2d');
      c.width = Math.ceil(w / step); c.height = Math.ceil(h / step);
      const img = g.createImageData(c.width, c.height);
      for (let j = 0, n = 3; j < c.height; j++) {
        for (let i = 0; i < c.width; i++, n += 4) img.data[n] = 255 * behind((i + .5) * step, (j + .5) * step);
      }
      g.putImageData(img, 0, 0);
      return { art: c, w: c.width * step, h: c.height * step };
    }

    function resize() {
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      if (!w || !h) return false;
      dpr = view.dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width  = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const css = getComputedStyle(canvas);
      size = parseFloat(css.getPropertyValue('--koi-size')) || 150;
      measureQuiet(css);
      buildWater(css);
      const crowd = Math.min(cast.length, parseInt(css.getPropertyValue('--koi-max'), 10) || cast.length);
      const own = koi.filter(k => !k.guest);
      if (reduceMotion || own.length !== crowd || own[0]?.size !== size) stock(crowd, parseInt(css.getPropertyValue('--petals'), 10) || 0);
      return true;
    }

    // ── Stocking the pond ──
    // Everyone starts on one loose, clockwise circle in the open water.
    function stock(crowd, petalCount) {
      rand = rng(20270104 + index * 977);
      clock = waveDebt = tick = 0;
      food = [];
      drops = [];
      const guests = koi.filter(k => k.guest);
      koi = cast.slice(0, crowd).map((variety, i) => {
        const len = size * variety.size;
        const a = i / crowd * TAU + .5 + (rand() - .5) * .5;
        const ring = .5 + .3 * rand() + (i % 2) * .22;
        const x = open.x + open.w * (.5 + Math.cos(a) * .42 * ring);
        const y = open.y + open.h * (.5 + Math.sin(a) * .46 * ring);
        const heading = Math.atan2(Math.cos(a) * open.h, -Math.sin(a) * open.w) + (rand() - .5) * .4;
        const k = hatch(variety, len, x, y, heading, .5);
        return Object.assign(k, {
          size, phase: rand() * TAU, depth: i / Math.max(1, crowd - 1), effortAt: rand() * TAU,
          bold: .35 + .65 * rand(), bored: rand() * 2,
        });
      });
      koi.unshift(...guests);
      petals = Array.from({ length: petalCount }, () => {
        const p = {};
        settle(p, 0);
        return p;
      });
    }

    function settle(p, height) {  // put a petal in the pond, or above it to fall
      Object.assign(p, {
        x: rand() * w, y: rand() * h, vx: 0, vy: 0, z: height, turn: rand() * TAU,
        spin: (rand() - .5) * .5, tumble: rand() * TAU, size: 5.5 + rand() * 3.5, art: petalArt[Math.floor(rand() * petalArt.length)],
      });
    }

    // Somewhere to swim to: mostly open water, roughly ahead, away from the others.
    function pickGoal(k) {
      let best = null, bestScore = -Infinity;
      const head = k.node[0];
      for (let i = 0; i < 9; i++) {
        const area = rand() < .8 ? open : { x: 0, y: 0, w, h };
        const x = area.x + area.w * (rand() * 1.2 - .1), y = area.y + area.h * (rand() * 1.2 - .1);
        if (inQuiet(x, y)) continue;
        const dx = x - head.x, dy = y - head.y, dist = Math.hypot(dx, dy);
        let score = Math.cos(wrap(Math.atan2(dy, dx) - k.heading)) + Math.min(dist / k.len, 2) * .6 - .5 * behind(x, y);
        for (const o of koi) if (o !== k) {
          // Not where another is, nor where it is going.
          const at = Math.hypot(o.node[4].x - x, o.node[4].y - y), to = o.goal ? Math.hypot(o.goal.x - x, o.goal.y - y) : Infinity;
          score -= 1.1 * Math.max(0, 1 - Math.min(at, to) / (k.len * 1.7));
        }
        if (score > bestScore) { bestScore = score; best = { x, y }; }
      }
      k.goal = best || { x: open.x + open.w / 2, y: open.y + open.h / 2 };
      k.goalAt = clock + 5 + rand() * 6;
    }

    // Food too far off for anyone to notice is found in time, by whoever is nearest,
    // so it draws one koi across the pond and not all of them.
    function nearest(k, f, d) {
      return koi.every(o => o === k || o.lost === f || Math.hypot(f.x - o.node[0].x, f.y - o.node[0].y) >= d);
    }

    // ── Swimming ──
    function swim(k, dt) {
      const head = k.node[0], len = k.len;
      const px = pointer.x - head.x, py = pointer.y - head.y, reach = Math.hypot(px, py);

      // A fast pointer near any part of the body is a fright.
      if (pointer.inside && pointer.speed > FAST && !lure) {
        const mid = k.node[5], near = Math.min(reach, Math.hypot(pointer.x - mid.x, pointer.y - mid.y));
        if (near < len * .95 && k.alarm < .5) {
          // Out to whichever side of the pointer's path it is on, so a sweep parts them.
          const s = Math.hypot(pointer.vx, pointer.vy) || 1, vx = pointer.vx / s, vy = pointer.vy / s;
          const awayX = mid.x - pointer.x, awayY = mid.y - pointer.y, a = Math.hypot(awayX, awayY) || 1;
          const side = Math.sign(vx * awayY - vy * awayX) || 1;
          k.fleeX = -vy * side + awayX / a * .5 + (rand() - .5) * .4;
          k.fleeY = vx * side + awayY / a * .5 + (rand() - .5) * .4;
          k.alarm = 1;
          k.interest = 0;
          k.bored = 2.5 + rand() * 2.5;
          k.goal = null;
          drop(k.node[9].x, k.node[9].y, .5);
        }
      }
      k.alarm = Math.max(0, k.alarm - dt / 1.4);
      k.bored = Math.max(0, k.bored - dt);

      // A slow or resting one is worth a look, for a while.
      const curious = pointer.inside && !pointer.reading && pointer.calm > .25 + (1 - k.bold) * 1.1
        && !k.bored && !k.alarm && reach < len * (1.6 + 2 * k.bold);
      if (curious) {
        k.interest += dt;
        if (k.interest > 11 + 8 * k.bold) { k.interest = 0; k.bored = 5 + rand() * 4; }
      } else if (!pointer.inside) {
        k.interest = 0;
      }

      let bite = null, biteAt = Infinity;
      for (const f of food) {
        if (f.age < 0 || f === k.lost) continue;
        const d = Math.hypot(f.x - head.x, f.y - head.y);
        if (d < biteAt && (d < len * 3.4 || (d < len * (3.4 + f.age * 1.2) && nearest(k, f, d)))) { biteAt = d; bite = f; }
      }

      let dx, dy, pace = len * CRUISE, agility = 1.15, nimble = .28, settle = .55;
      if (k.alarm) {
        dx = k.fleeX; dy = k.fleeY;
        // Whip round first, then go.
        const facing = Math.cos(wrap(Math.atan2(dy, dx) - k.heading));
        pace *= 1 + 13 * k.alarm * k.alarm * clamp(.1 + facing, .1, 1);
        agility = 1.4 + 13 * k.alarm; nimble = .04;
      } else if (bite) {
        dx = bite.x - head.x; dy = bite.y - head.y;
        pace *= biteAt < len * .5 ? 1.5 : 2.7; agility = 3; nimble = .16;
        // At that speed a koi cannot turn tightly enough for food beside it, and would
        // circle it for good. So close by it brakes and comes round first...
        if (biteAt < len * 1.1) {
          const facing = Math.cos(wrap(Math.atan2(dy, dx) - k.heading));
          pace *= clamp(.2 + facing, .1, 1); agility = 5; nimble = .11; settle = .16;
          // ...then sucks it in from just in front of its mouth...
          if (biteAt < len * .2 && facing > .3) {
            const pull = ease(dt, .12);
            bite.x -= dx * pull; bite.y -= dy * pull;
          }
          // ...and one it still cannot get to, it leaves.
          k.trying = k.after === bite ? k.trying + dt : 0;
          k.after = bite;
          if (k.trying > 4) k.lost = bite;
        }
        if (biteAt < len * .07) {
          food.splice(food.indexOf(bite), 1);
          drop(bite.x, bite.y, .34);
        }
      } else if (lure) {
        // Come round to face the words, then hang there as if pointing at them.
        dx = lure.x - head.x; dy = lure.y - head.y;
        const far = Math.hypot(dx, dy);
        settle = .16;
        if (far < len * .75) {
          head.x += dx * ease(dt, .3); head.y += dy * ease(dt, .3);
          dx = -1; dy = 0;
          pace = 0; agility = 4.5; nimble = .13;
        } else {
          pace = len * clamp(far / len * 2.4, .6, 5) * clamp(.3 + Math.cos(wrap(Math.atan2(dy, dx) - k.heading)), .16, 1);
          agility = 5; nimble = .1;
        }
      } else if (curious) {
        // Hang nose-in just short of the pointer, the way koi gather at a hand.
        const stand = 20 + len * .1;
        dx = px; dy = py;
        pace *= clamp((reach - stand) / (len * .8), .14, 1.35); agility = 1.9; nimble = .22;
        if (reach < stand && reach > 1) {
          const back = (stand - reach) * ease(dt, .5);
          head.x -= px / reach * back; head.y -= py / reach * back;
        }
      } else {
        if (!k.goal || clock > k.goalAt || Math.hypot(k.goal.x - head.x, k.goal.y - head.y) < len * .45) pickGoal(k);
        dx = k.goal.x - head.x; dy = k.goal.y - head.y;
      }
      const d = Math.hypot(dx, dy) || 1;
      dx /= d; dy /= d;

      // Give the others room.
      for (const o of koi) {
        if (o === k) continue;
        for (const n of [0, 4, 8]) {
          const ox = head.x - o.node[n].x, oy = head.y - o.node[n].y, od = Math.hypot(ox, oy) || 1;
          const push = 1 - od / (len * .56);
          if (push > 0) { dx += ox / od * push * 1.9; dy += oy / od * push * 1.9; }
        }
      }
      // Stay out from under the text, by the nearest way out. But it can wall off part
      // of the pond, so a koi may cross beneath it for food, and to get back after.
      const inOpen = p => p.x > open.x && p.x < open.x + open.w && p.y > open.y && p.y < open.y + open.h;
      const crossing = !k.alarm && (bite || (k.goal && inOpen(k.goal) && !inOpen(head)));
      const ax = head.x + Math.cos(k.heading) * len * .3, ay = head.y + Math.sin(k.heading) * len * .3;
      for (const q of quiet) {
        if (crossing && q.words) continue;
        const deep = Math.max(inBox(q, ax, ay), inBox(q, head.x, head.y));
        if (!deep) continue;
        const out = [
          [head.x - q.l, -1, 0], [q.r - head.x, 1, 0], [head.y - q.t, 0, -1], [q.b - head.y, 0, 1],
        ].reduce((a, b) => b[0] < a[0] ? b : a);
        dx += out[1] * deep * 3.2; dy += out[2] * deep * 3.2;
      }
      // Bodies may slip past the edge of the view, but not leave for good.
      const m = len * .35;
      if (head.x < -m) dx += 2.5; else if (head.x > w + m) dx -= 2.5;
      if (head.y < -m) dy += 2.5; else if (head.y > h + m) dy -= 2.5;

      steer(k, Math.atan2(dy, dx), dt, 2.4 + 9 * k.alarm, agility, nimble);

      // Koi beat a few times, then coast.
      k.effortAt += dt * (.75 + .3 * k.bold);
      const beat = k.alarm || bite ? 1 : smooth(-.5, .45, Math.sin(k.effortAt) + .4 * Math.sin(k.effortAt * 2.3));
      k.effort += (beat - k.effort) * ease(dt, .35);
      const goalSpeed = pace * (.72 + .5 * k.effort) * (1 - .3 * Math.min(1, Math.abs(k.turn) / 3));
      k.speed += (goalSpeed - k.speed) * ease(dt, k.alarm > .6 ? .07 : settle);
      const rate = k.speed / len;
      swimOn(k, dt);

      // Quick fish leave a wake. Slow ones now and then just touch the surface.
      if (rate > .5) poke(head.x, head.y, 7, Math.min(rate, 2.2) * 1.6 * dt);
      else if (rand() < dt * .07) drop(head.x + Math.cos(k.heading) * len * .08, head.y + Math.sin(k.heading) * len * .08, .2);
      // Koi rise when something interests them. Whatever part is under text goes dark
      // at once, by position, or a bolting koi would outrun it.
      k.deep += ((curious || bite ? .12 : 1) * k.depth * .42 - k.deep) * ease(dt, .3);
      for (let n = 0; n < 4; n++) k.dim[n] = Math.max(k.deep, inQuiet(k.node[n * 4].x, k.node[n * 4].y) * .94);
      if (k.skin) k.shown = Math.min(1, k.shown + dt / .9);
    }

    // ── Petals and food ──
    function drift(p, dt) {
      if (p.z > 0) {  // still falling
        p.z = Math.max(0, p.z - dt * .24);
        p.tumble += dt * 2.6;
        p.x += (14 + Math.sin(p.tumble * .8) * 26) * dt;
        p.y += (10 + Math.cos(p.tumble * .6) * 14) * dt;
        p.turn += p.spin * 3 * dt;
        if (!p.z) drop(p.x, p.y, .3);
        return;
      }
      slope(p.x, p.y);
      p.vx += (5 - p.vx) * ease(dt, 2.2) - view.sx * 260 * dt;
      p.vy += (3 - p.vy) * ease(dt, 2.2) - view.sy * 260 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.turn += (p.spin * .35 + (p.vx - 5) * .012) * dt;
      if (p.x > w + 16 || p.y > h + 16 || p.x < -16 || p.y < -16) settle(p, 1);
    }

    function drawPetal(p) {
      const s = p.size * (1 + p.z * 1.5), tilt = p.z ? .35 + .65 * Math.abs(Math.cos(p.tumble)) : 1;
      const cos = Math.cos(p.turn), sin = Math.sin(p.turn);
      ctx.globalAlpha = (p.z ? 1 - smooth(.8, 1, p.z) : 1) * .92 * (1 - inQuiet(p.x, p.y));
      ctx.setTransform(cos * tilt * dpr, sin * tilt * dpr, -sin * dpr, cos * dpr, p.x * dpr, p.y * dpr);
      ctx.drawImage(p.art, -s, -s, s * 2, s * 2);
      ctx.globalAlpha = 1;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function feed(x, y) {
      drop(x, y, 1.15);
      if (inQuiet(x, y) > .5) return;  // a ripple is enough on top of text
      for (let i = 0; i < 4; i++) {
        const a = rand() * TAU, r = i ? 9 + rand() * 20 : 0;
        food.push({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, age: -i * .07, size: 2.1 + rand() * .9 });
      }
      if (food.length > 16) food.splice(0, food.length - 16);  // the oldest has had its chance
      // Word gets round: even a bored koi will come for food.
      koi.forEach(k => { k.goalAt = 0; });
    }

    function drawFood(f) {
      if (f.age < 0) return;
      const sink = smooth(FOOD_LIFE - 3, FOOD_LIFE, f.age);
      ctx.globalAlpha = 1 - sink;
      ctx.fillStyle = '#e9c9a4';
      ctx.beginPath(); ctx.arc(f.x, f.y, f.size * (1 - .4 * sink), 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
    }

    // ── The loop ──
    function advance(dt) {
      clock += dt;
      pointer.speed *= Math.exp(-dt / .09);
      pointer.calm = pointer.inside && pointer.speed < SLOW ? pointer.calm + dt : 0;
      for (const k of koi) swim(k, dt);
      for (const p of petals) drift(p, dt);
      for (let i = food.length - 1; i >= 0; i--) {
        const f = food[i];
        f.age += dt;
        slope(f.x, f.y);
        f.x -= view.sx * 40 * dt; f.y -= view.sy * 40 * dt;
        if (f.age > FOOD_LIFE) food.splice(i, 1);
      }
      waveDebt += dt;
      while (waveDebt >= WAVE_STEP) { stepWater(); waveDebt -= WAVE_STEP; }
    }

    function draw() {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      for (const f of food) drawFood(f);
      for (let i = koi.length - 1; i >= 0; i--) { pose(koi[i]); drawKoi(koi[i]); }
      drawSurface();
      for (const p of petals) drawPetal(p);
      if (shade) {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.drawImage(shade.art, 0, 0, shade.w, shade.h);
        ctx.globalCompositeOperation = 'source-over';
      }
    }

    function frame(time) {
      raf = requestAnimationFrame(frame);
      const gap = time - last;
      if (gap < 12) return;  // no need to outrun 60fps on a fast display
      last = time;
      const bare = koi.find(k => !k.skin);  // a little each frame, so opening never stutters
      if (bare) dress(bare, performance.now() + 5);
      // By elapsed time, in small steps, so a slow machine gets the same motion.
      let left = Math.min(gap, 250) / 1000;
      while (left > 0) { const dt = Math.min(left, 1 / 30); advance(dt); left -= dt; }
      draw();
    }

    function still() {
      for (const k of koi) dress(k, Infinity);
      for (let i = 0; i < 90; i++) {
        if (i === 40) drop(open.x + open.w * .56, open.y + open.h * .55, 1.1);
        advance(1 / 30);
      }
      draw();
    }

    // ── Pointer ──
    function onMove(e) {
      if (e.pointerType === 'touch') return;  // a finger scrolling is not a cursor
      const box = canvas.getBoundingClientRect(), t = performance.now();
      const x = e.clientX - box.left, y = e.clientY - box.top;
      const inside = x >= 0 && y >= 0 && x <= w && y <= h;
      if (inside && pointer.inside) {
        const dt = Math.max(t - pointer.at, 1) / 1000;
        const dx = x - pointer.x, dy = y - pointer.y;
        // The page can scroll under a pointer, or be dragged along with it. Neither
        // stirs the water, so take the smaller of the two distances.
        const dist = Math.min(Math.hypot(dx, dy), Math.hypot(e.clientX - pointer.cx, e.clientY - pointer.cy));
        if (dist > 0) {
          const blend = 1 - Math.exp(-dt / .03);
          pointer.vx = lerp(pointer.vx, dx / dt, blend);
          pointer.vy = lerp(pointer.vy, dy / dt, blend);
          pointer.speed = lerp(pointer.speed, dist / dt, blend);
          const steps = Math.ceil(dist / cell / 1.5), push = Math.min(.09 + dist * .006, .2);
          for (let i = 1; i <= Math.min(steps, 60); i++) poke(pointer.x + dx * i / steps, pointer.y + dy * i / steps, 6.5, push);
        }
      } else {
        pointer.speed = 0;
      }
      // A pointer on the text is someone reading, so it draws no crowd.
      Object.assign(pointer, { x, y, cx: e.clientX, cy: e.clientY, at: t, inside, reading: inQuiet(x, y) > .5 || behind(x, y) > .4 });
    }
    function onLeave() { pointer.inside = false; }
    function onDown(e) { pressed.x = e.clientX; pressed.y = e.clientY; }
    function onClick(e) {
      if (e.target.closest('a, button, input, video, .nav') || e.target.closest('.modal') !== room) return;
      if (Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) > 6) return;  // a drag or a text selection
      const box = canvas.getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top;
      if (x >= 0 && y >= 0 && x <= w && y <= h) feed(x, y);
    }

    if (canvas.dataset.pondLure && !reduceMotion) {
      const call = e => {
        const link = e.target.closest?.(canvas.dataset.pondLure)?.querySelector('a');
        if (!link) { lure = null; return; }
        const range = document.createRange(), box = canvas.getBoundingClientRect();
        range.selectNodeContents(link);
        const words = range.getBoundingClientRect();
        lure = { x: words.right - box.left + 36, y: (words.top + words.bottom) / 2 - box.top };
      };
      room.addEventListener('pointerover', call);
      room.addEventListener('focusin', call);
      room.addEventListener('pointerleave', () => { lure = null; });
      room.addEventListener('focusout', () => { lure = null; });
    }

    // ── Running only when it can be seen ──
    let onScreen = false;
    const canRun = () => onScreen && !document.hidden && document.querySelector('.modal.is-open') === room;

    function start() {
      if (raf || !resize()) return;
      if (reduceMotion) { still(); return; }
      document.addEventListener('pointermove', onMove, { passive: true });
      document.addEventListener('pointerdown', onDown, { passive: true });
      document.addEventListener('click', onClick);
      document.documentElement.addEventListener('pointerleave', onLeave);
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
    function stop() {
      lure = null;
      cancelAnimationFrame(raf);
      raf = 0;
      pointer.inside = false;
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('click', onClick);
      document.documentElement.removeEventListener('pointerleave', onLeave);
    }
    const update = () => { if (canRun()) start(); else stop(); };

    // A visiting koi keeps its place in the window as it changes hands.
    const move = (k, sign) => {
      const box = canvas.getBoundingClientRect();
      for (const n of k.node) { n.x += sign * box.left; n.y += sign * box.top; }
    };
    ponds.set(canvas, {
      get open() { return !!raf; },
      ring(x, y) {  // a ripple, at a point in the window
        const box = canvas.getBoundingClientRect();
        if (raf) drop(x - box.left, y - box.top, 1.15);
      },
      join(k) { move(k, -1); k.guest = true; k.goal = null; koi.unshift(k); },
      leave(k) { move(k, 1); koi.splice(koi.indexOf(k), 1); },
    });

    new IntersectionObserver(entries => {
      onScreen = entries[entries.length - 1].isIntersecting;
      update();
    }).observe(canvas);
    document.addEventListener('visibilitychange', update);
    // On body, not on each modal: the resume modal is only added after load.
    new MutationObserver(changes => {
      if (changes.some(c => c.target.classList.contains('modal'))) update();
    }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
    new ResizeObserver(() => {
      if (!onScreen || (canvas.clientWidth === w && canvas.clientHeight === h) || !resize()) return;
      if (reduceMotion) still(); else draw();
    }).observe(canvas);
    document.fonts?.ready.then(() => { if (raf) resize(); else if (reduceMotion && onScreen) start(); });  // the text has moved
  }

  canvases.forEach(pond);

  // For the koi that travel elsewhere (stream.js, scroll-koi.js).
  window.koi = { KOI, hatch, steer, swimOn, brush, dress, petalArt, ponds };
})();
