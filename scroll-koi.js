/* A koi in the right margin of a long pop-up, as far down it as you have scrolled.

   It swims to keep up, hangs in the current when you stop, and turns back when you
   go back a good way. scrollKoi(modal) gives a pop-up its koi; the resume asks for
   one as it loads (resume-include.js). It takes no clicks, runs only while the
   pop-up is open and long enough to scroll, and stays away for visitors who prefer
   reduced motion. The koi itself comes from pond.js. */
(() => {
  if (!window.koi || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const { KOI, hatch, steer, swimOn, brush, dress } = window.koi;

  const LEN   = 50;  // body length, before the tail fin
  const ROOM  = 150;
  const DOWN  = Math.PI / 2;
  const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;
  const ease  = (dt, tau) => 1 - Math.exp(-dt / tau);

  window.scrollKoi = modal => {
    const box = modal.querySelector('.modal-box');
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
    const view = { x: 0, y: 0, dpr: Math.min(window.devicePixelRatio || 1, 2), sx: 0, sy: 0, slope() {} };
    const { pose, drawKoi } = brush(ctx, view);
    canvas.className = 'scroll-koi';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.width = canvas.height = ROOM * view.dpr;
    canvas.style.width = canvas.style.height = ROOM + 'px';
    modal.append(canvas);

    let k = null, raf = 0, last = 0, clock = 0, going = false;
    let lane = 0, top = 0, bottom = 0, far = 0;

    function measure() {  // by offsets, which the opening animation does not move
      far = box.scrollHeight - box.clientHeight;
      lane = box.offsetLeft + box.offsetWidth - parseFloat(getComputedStyle(box).paddingRight) / 2;
      top = box.offsetTop + 122;  // clear of the close button
      bottom = box.offsetTop + box.offsetHeight - 26;
    }

    function swim(dt) {
      const head = k.node[0];
      clock += dt;
      const y = top + (bottom - top) * clamp(box.scrollTop / far, 0, 1), dy = y - head.y, dist = Math.abs(dy);
      if (going ? dist < LEN * .15 : dist > LEN * .4) going = !going;
      let pace = 0;
      if (going && (dy > 0 || dist > LEN * 1.6 || Math.sin(k.heading) < 0)) {
        const angle = dy > 0 ? DOWN : -DOWN;
        steer(k, angle, dt, 3.4, 6, .1);
        pace = clamp(dist / LEN * 2.4, .4, 11) * clamp(.2 + Math.cos(angle - k.heading), .1, 1);
      } else {
        // Hold still, facing what comes next. A short way back it just drifts.
        steer(k, DOWN + Math.sin(clock * .9) * .07, dt, 1.8, 2.6, .25);
        head.y += dy * ease(dt, .5);
      }
      head.x += (lane + Math.sin(clock * .6) * 1.5 - head.x) * ease(dt, .3);
      k.effort += ((pace > .6 ? 1 : .55) - k.effort) * ease(dt, .3);
      k.speed += (pace * LEN - k.speed) * ease(dt, .2);
      swimOn(k, dt);
      if (k.skin) k.shown = Math.min(1, k.shown + dt / .7);
    }

    function draw() {
      const mid = k.node[5];
      view.x = Math.round(mid.x - ROOM / 2);
      view.y = Math.round(mid.y - ROOM / 2);
      canvas.style.transform = `translate(${view.x}px, ${view.y}px)`;
      ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
      ctx.clearRect(0, 0, ROOM, ROOM);
      pose(k);
      drawKoi(k);
    }

    function frame(time) {
      raf = requestAnimationFrame(frame);
      const gap = time - last;
      if (gap < (going ? 12 : 30)) return;  // hanging still needs only half the frames
      last = time;
      if (!k.skin) dress(k, performance.now() + 4);
      for (let left = Math.min(gap, 250) / 1000; left > 0; left -= 1 / 30) swim(Math.min(left, 1 / 30));
      draw();
    }

    function update() {
      const open = modal.classList.contains('is-open') && !document.hidden;
      if (open) measure();
      const wanted = open && far > 40;
      canvas.hidden = !wanted;
      if (wanted && !raf) {
        const y = top + (bottom - top) * clamp(box.scrollTop / far, 0, 1);
        k = hatch(KOI.maruten, LEN, lane, y, DOWN);
        k.speed = 0;
        going = false;
        last = performance.now();
        raf = requestAnimationFrame(frame);
      } else if (!wanted && raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    }
    new MutationObserver(update).observe(modal, { attributes: true, attributeFilter: ['class'] });
    new ResizeObserver(update).observe(box);
    document.addEventListener('visibilitychange', update);
  };
})();
