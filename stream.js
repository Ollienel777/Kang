/* The home page as a stream that runs into the koi pond.

   Landing: sakura petals blow across as the columns slide in, and ring the water
   where they come down.

   Travelling koi: one small koi keeps pace along the top of the page as it scrolls,
   so how far across the window it is says how far along the page you are. At the
   last column it swims into the pond and becomes one of the koi there, until you
   scroll back. Like them it comes to look at a slow pointer and bolts from a fast
   one.

   The koi itself comes from pond.js and the water from water.js. Visitors who
   prefer reduced motion get neither petals nor koi. */
(() => {
  const world = document.querySelector('.world');
  if (!world || !window.koi || matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const TAU   = Math.PI * 2;
  const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;
  const lerp  = (a, b, t) => a + t * (b - a);
  const ease  = (dt, tau) => 1 - Math.exp(-dt / tau);
  const wrap  = a => a - TAU * Math.round(a / TAU);
  const ratio = () => Math.min(window.devicePixelRatio || 1, 2);

  function layer(name) {  // a canvas over the page that nothing can click
    const canvas = document.createElement('canvas');
    canvas.className = name;
    canvas.setAttribute('aria-hidden', 'true');
    document.body.append(canvas);
    return canvas;
  }

  // ── PETALS ON LANDING ──
  if (document.body.classList.contains('is-landing')) {
    const canvas = layer('landing-petals'), ctx = canvas.getContext('2d');
    const { petalArt } = window.koi;
    const w = innerWidth, h = innerHeight, dpr = ratio();
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);

    // Chosen by where it comes down, so the whole window gets its share.
    function blow(p) {
      const air = 1.3 + Math.random() * 3, wind = 170 + Math.random() * 190, fall = 40 + Math.random() * 55;
      return Object.assign(p, {
        air, wind, x: w * (.03 + Math.random() * .94) - wind * air, y: h * (.12 + Math.random() * .8) - fall * air, fall,
        z: 1, age: 0, afloat: 0, turn: Math.random() * TAU, spin: (Math.random() - .5) * 3, tumble: Math.random() * TAU,
        size: 5.5 + Math.random() * 4, art: petalArt[Math.floor(Math.random() * petalArt.length)],
      });
    }
    let petals = Array.from({ length: Math.round(clamp(w * h / 48000, 11, 34)) }, () => blow({}));
    let last = performance.now();

    requestAnimationFrame(function fly(time) {
      const dt = clamp((time - last) / 1000, 0, .05);
      last = time;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const loading = document.body.classList.contains('is-landing');
      petals = petals.filter(p => p.afloat < 2.6 || (loading && blow(p)));
      for (const p of petals) {
        p.age += dt;
        p.tumble += dt * (p.z ? 3.4 : 0);
        p.turn += p.spin * dt * (p.z ? 1 : .12);
        if (p.z) {
          p.z = Math.max(0, 1 - p.age / p.air);
          p.x += p.wind * (1 + .25 * Math.sin(p.tumble * .7)) * dt;
          p.y += (p.fall + 22 * Math.cos(p.tumble * .6)) * dt;
          if (!p.z) window.siteWater?.drop(p.x, p.y, .3);
        } else {
          p.afloat += dt;
          p.x += (6 + p.wind * .25 * Math.exp(-p.afloat / .18)) * dt;
        }
        const s = p.size * (1 + p.z * 1.5), tilt = p.z ? .35 + .65 * Math.abs(Math.cos(p.tumble)) : 1;
        const cos = Math.cos(p.turn) * dpr, sin = Math.sin(p.turn) * dpr;
        ctx.globalAlpha = .95 * clamp(p.age / .35, 0, 1) * clamp((2.6 - p.afloat) / 1.2, 0, 1);
        ctx.setTransform(cos * tilt, sin * tilt, -sin, cos, p.x * dpr, p.y * dpr);
        ctx.drawImage(p.art, -s, -s, s * 2, s * 2);
      }
      if (petals.length) requestAnimationFrame(fly); else canvas.remove();
    });
  }

  // ── THE TRAVELLING KOI ──
  const pondCanvas = document.querySelector('.col-end canvas[data-pond]');
  const pond = window.koi.ponds.get(pondCanvas);
  const { KOI, hatch, steer, swimOn, brush, dress } = window.koi;
  const small = innerWidth <= 680;
  const LEN   = small ? 62 : 86;  // body length, before the tail fin
  const LANE  = small ? 88 : 98;  // how far down the window it swims: under the nav, over the text
  const ROOM  = Math.ceil(LEN * 2.6);

  const canvas = layer('travelling-koi'), ctx = canvas.getContext('2d');
  const view = {
    x: 0, y: 0, dpr: ratio(), sx: 0, sy: 0,
    slope(x, y) {
      const water = window.siteWater;
      if (!water?.moving) { view.sx = view.sy = 0; return; }
      view.sx = water.height(x + 6, y) - water.height(x - 6, y);
      view.sy = water.height(x, y + 6) - water.height(x, y - 6);
    },
  };
  const { pose, drawKoi } = brush(ctx, view);
  canvas.width = canvas.height = ROOM * view.dpr;
  canvas.style.width = canvas.style.height = ROOM + 'px';

  const k = hatch(KOI.maruten, LEN, -LEN * .2, LANE + 16, 0);
  const pointer = { x: 0, y: 0, vx: 0, vy: 0, speed: 0, calm: 0, at: 0, inside: false, busy: false };
  let along = 0, clock = 0, last = 0, going = true, visiting = false, looking = 0;

  function readScroll() {
    const far = world.scrollWidth - world.clientWidth;
    along = far > 0 ? clamp(world.scrollLeft / far, 0, 1) : 1;
    if (visiting && along < .97) {
      pond.leave(k);
      k.interest = k.bored = 0;
      visiting = false;
      going = true;
    }
  }

  function swim(dt) {
    const head = k.node[0], mid = k.node[5];
    clock += dt;
    pointer.speed *= Math.exp(-dt / .09);
    pointer.calm = pointer.inside && pointer.speed < 330 ? pointer.calm + dt : 0;

    // Where it should be: along its lane, or into the pond at the end.
    let x = lerp(LEN * 1.5, innerWidth - LEN * .8, along), y = LANE + Math.sin(clock * .7) * 5;
    if (pond?.open && along > .985) {
      const box = pondCanvas.getBoundingClientRect();
      x = clamp(head.x, box.left + LEN * 2, box.right - LEN * 2);
      y = box.top + 190;
      if (head.x > box.left + LEN * .4 && head.y > box.top + LANE + 14 && !k.alarm) { pond.join(k); visiting = true; return; }
    }

    const px = pointer.x - head.x, py = pointer.y - head.y, reach = Math.hypot(px, py);
    if (pointer.inside && pointer.speed > 950 && k.alarm < .5
        && Math.min(reach, Math.hypot(pointer.x - mid.x, pointer.y - mid.y)) < LEN * .95) {
      // Out to whichever side of the pointer's path it is on.
      const s = Math.hypot(pointer.vx, pointer.vy) || 1, vx = pointer.vx / s, vy = pointer.vy / s;
      const side = Math.sign(vx * (mid.y - pointer.y) - vy * (mid.x - pointer.x)) || 1;
      k.fleeX = -vy * side + (Math.random() - .5) * .4;
      k.fleeY = vx * side + (Math.random() - .5) * .4;
      k.alarm = 1;
      k.bored = 4;
      going = true;
      window.siteWater?.drop(mid.x, mid.y, .5);
    }
    k.alarm = Math.max(0, k.alarm - dt / 1.1);
    k.bored = Math.max(0, k.bored - dt);

    const curious = !k.alarm && !k.bored && !pointer.busy && pointer.calm > .35 && reach < LEN * 2.8;
    looking = curious ? looking + dt : 0;
    if (looking > 9) { k.bored = 8; looking = 0; }
    if (curious) {  // hang nose-in just short of it
      const stand = 24 + LEN * .1, far = Math.max(0, reach - stand) / (reach || 1);
      x = head.x + px * far; y = head.y + py * far;
    }

    const dx = x - head.x, dy = y - head.y, dist = Math.hypot(dx, dy);
    if (going && dist < LEN * .18) going = false;
    if (!going && dist > LEN * .5) going = true;

    let pace = 0;
    if (k.alarm) {
      const angle = Math.atan2(k.fleeY, k.fleeX);
      steer(k, angle, dt, 2.4 + 9 * k.alarm, 1.4 + 13 * k.alarm, .04);
      pace = .3 + 4 * k.alarm * k.alarm * clamp(.1 + Math.cos(wrap(angle - k.heading)), .1, 1);
    } else if (going) {
      const angle = Math.atan2(dy, dx);
      pace = clamp(dist / LEN * 1.7, .25, 8);
      steer(k, angle, dt, 3.2, 2.6 + pace * .5, .14);
      pace *= clamp(.3 + Math.cos(wrap(angle - k.heading)), .16, 1);  // come round first, then go
    } else {
      // Hold still in the current, facing the pointer or the way it was going.
      const angle = curious ? Math.atan2(py, px) : (Math.cos(k.heading) < 0 ? Math.PI : 0) + Math.sin(clock * .9) * .1;
      steer(k, angle, dt, 1.6, 1.4, .3);
      head.x += dx * ease(dt, .9);
      head.y += dy * ease(dt, .9);
    }
    k.effort += ((k.alarm || pace > .6 ? 1 : .55) - k.effort) * ease(dt, .35);
    k.speed += (pace * LEN - k.speed) * ease(dt, k.alarm > .6 ? .07 : .3);
    swimOn(k, dt);
    const rate = k.speed / LEN;
    if (rate > .5) window.siteWater?.stir(head.x, head.y, 7, Math.min(rate, 2.6) * 1.6 * dt);
    if (k.skin) k.shown = Math.min(1, k.shown + dt / .9);
  }

  function draw() {
    const mid = k.node[5];
    view.x = Math.round(mid.x - ROOM / 2);
    view.y = Math.round(mid.y - ROOM / 2);
    canvas.style.transform = `translate(${view.x}px, ${view.y}px)`;
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.clearRect(0, 0, ROOM, ROOM);
    if (visiting || mid.x < -ROOM || mid.x > innerWidth + ROOM) return;
    pose(k);
    drawKoi(k);
  }

  function frame(time) {
    requestAnimationFrame(frame);
    if (visiting) { last = time; return; }
    const gap = time - last;
    if (gap < (going || k.alarm ? 12 : 30)) return;  // idling needs only half the frames
    last = time;
    if (document.querySelector('.modal.is-open')) return;
    if (!k.skin) dress(k, performance.now() + 4);
    let left = Math.min(gap, 250) / 1000;
    while (left > 0 && !visiting) { const dt = Math.min(left, 1 / 30); swim(dt); left -= dt; }
    draw();
  }

  function onMove(e) {
    if (e.pointerType === 'touch') return;
    const t = performance.now(), dt = Math.max(t - pointer.at, 1) / 1000;
    const dx = e.clientX - pointer.x, dy = e.clientY - pointer.y;
    if (pointer.inside) {
      const blend = ease(dt, .03);
      pointer.vx = lerp(pointer.vx, dx / dt, blend);
      pointer.vy = lerp(pointer.vy, dy / dt, blend);
      pointer.speed = lerp(pointer.speed, Math.hypot(dx, dy) / dt, blend);
    }
    // Someone reading, or about to click something, draws no crowd.
    pointer.busy = !!e.target.closest?.('a, button, input, p, li, h1, h2, h3, .nav, .modal');
    Object.assign(pointer, { x: e.clientX, y: e.clientY, at: t, inside: true });
  }

  function begin() {  // once the columns are in place
    readScroll();
    world.addEventListener('scroll', readScroll, { passive: true });
    new ResizeObserver(readScroll).observe(world);
    document.addEventListener('pointermove', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', () => { pointer.inside = false; });
    last = performance.now();
    requestAnimationFrame(frame);
  }
  if (document.body.classList.contains('is-content-revealed')) begin();
  else {
    new MutationObserver((_, watch) => {
      if (!document.body.classList.contains('is-content-revealed')) return;
      watch.disconnect();
      begin();
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }
})();
