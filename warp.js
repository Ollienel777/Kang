/* Photos seen through the water. Where the site's water (water.js) is disturbed, the
   column photos and the hero slides under it are redrawn bent by its slope, the way
   ripples bend whatever lies below them. The text stays put, so it can still be read.

   Each photo gets a clear canvas over it, under its fade. One shared WebGL canvas
   draws the bent photo from two textures, the photo as it is laid out and the slope
   of the water, and the result is copied across. Only the disturbed part is drawn,
   and nothing at all while the water is still. Starting WebGL can hold the page up
   for a moment, so that waits until the landing is over and the page is idle.
   Without WebGL the photos just stay as they are. */
(() => {
  if (!window.siteWater) return;
  const idle = window.requestIdleCallback || (f => setTimeout(f, 200));
  if (document.body.classList.contains('is-content-revealed')) idle(setUp);
  else {
    new MutationObserver((_, watch) => {
      if (!document.body.classList.contains('is-content-revealed')) return;
      watch.disconnect();
      idle(setUp);
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }

  function setUp() {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl', { antialias: false, depth: false });
    if (!gl) return;

    const BEND  = 46;   // px a photo shifts for a slope of 1
    const STEEP = .8;   // the steepest slope kept
    const RES   = Math.min(window.devicePixelRatio || 1, 1.5);

    const shader = (type, source) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, source);
      gl.compileShader(s);
      return s;
    };
    const program = gl.createProgram();
    gl.attachShader(program, shader(gl.VERTEX_SHADER, `
      attribute vec2 corner;
      uniform vec2 size;
      varying vec2 at;  // px from the photo's top left corner
      void main() {
        at = corner * size;
        gl_Position = vec4(corner.x * 2. - 1., 1. - corner.y * 2., 0., 1.);
      }`));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, `
      precision highp float;
      varying vec2 at;
      uniform vec2 size, origin, cells;
      uniform float zoom, cell, bend;
      uniform sampler2D photo, water;

      // The water is one texel per cell, a few px wide. Plain interpolation between
      // them would crease the photo, so this is a cubic one, out of four samples.
      vec2 slope(vec2 p) {
        p = p - .5;
        vec2 f = fract(p), i = p - f;
        vec2 w0 = (1. - f) * (1. - f) * (1. - f) / 6., w3 = f * f * f / 6.;
        vec2 w1 = 2. / 3. - f * f * (2. - f) / 2.;
        vec2 s0 = w0 + w1, s1 = 1. - s0;
        vec2 a = (i + w1 / s0 - .5) / cells, b = (i + 1.5 + w3 / s1) / cells;
        vec4 v = mix(mix(texture2D(water, b), texture2D(water, vec2(a.x, b.y)), s0.x),
                     mix(texture2D(water, vec2(b.x, a.y)), texture2D(water, a), s0.x), s0.y);
        return (v.rg * 255. - 128.) / 127.;
      }
      void main() {
        vec2 s = slope((origin + at * zoom) / cell);
        vec3 c = texture2D(photo, (at + s * bend) / size).rgb;
        float shown = smoothstep(.006, .03, length(s));  // where the water is flat the photo itself shows
        gl_FragColor = vec4(c * shown, shown);
      }`));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(program, 'corner');
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.SCISSOR_TEST);
    const uniform = Object.fromEntries(['size', 'origin', 'cells', 'zoom', 'cell', 'bend', 'photo', 'water'].map(n => [n, gl.getUniformLocation(program, n)]));
    gl.uniform1i(uniform.photo, 0);
    gl.uniform1i(uniform.water, 1);
    gl.uniform1f(uniform.bend, BEND * STEEP);

    function texture() {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, wrap, gl.CLAMP_TO_EDGE);
      for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, filter, gl.LINEAR);
      return t;
    }
    gl.activeTexture(gl.TEXTURE1);
    texture();  // the water's: always the one bound to unit 1

    // ── The photos ──
    const panes = [...document.querySelectorAll('.hero-slide, .col-bg--photo')].map(el => {
      const canvas = document.createElement('canvas');
      canvas.className = 'warp';
      canvas.setAttribute('aria-hidden', 'true');
      return { el, canvas, ctx: canvas.getContext('2d'), photo: null, shows: '', w: 0, h: 0, drawn: null };
    });

    // Lay the photo out as the page does (cover, at its background-position) and hand
    // it to WebGL. Returns false until that has been done for the photo now showing.
    function ready(pane) {
      const { el } = pane, w = el.clientWidth, h = el.clientHeight, css = getComputedStyle(el);
      const shows = css.backgroundImage;
      if (pane.shows === shows && pane.w === w && pane.h === h) return !!pane.photo;
      const url = shows.match(/url\((["']?)(.+?)\1\)/)?.[2];  // a file name can hold brackets too
      if (!url || w < 40) return false;
      Object.assign(pane, { shows, w, h });
      if (pane.photo) { gl.deleteTexture(pane.photo); pane.photo = null; }
      const [x, y] = css.backgroundPosition.split(' ').map(v => parseFloat(v) / 100);
      const W = Math.round(w * RES), H = Math.round(h * RES), img = new Image();
      img.src = url;
      img.decode().then(() => {
        // Cropping and scaling happen off the main thread, and the result uploads at once.
        const scale = Math.max(W / img.naturalWidth, H / img.naturalHeight), sw = W / scale, sh = H / scale;
        return createImageBitmap(img, (img.naturalWidth - sw) * x, (img.naturalHeight - sh) * y, sw, sh,
          { resizeWidth: W, resizeHeight: H, resizeQuality: 'high' });
      }).then(bitmap => {
        if (pane.shows === shows && pane.w === w && pane.h === h) {  // or it has changed again
          pane.canvas.width = W;
          pane.canvas.height = H;
          pane.drawn = null;
          gl.activeTexture(gl.TEXTURE0);
          pane.photo = texture();
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, bitmap);
          if (!pane.canvas.isConnected) el.append(pane.canvas);
        }
        bitmap.close();
      }).catch(() => {});
      return false;
    }

    function wipe(pane) {
      if (!pane.drawn) return;
      pane.ctx.clearRect(...pane.drawn);
      pane.drawn = null;
    }

    // ── Every frame of water ──
    let slopes = new Uint8Array(0);
    function send({ now, cols, rows, box }) {
      if (slopes.length !== cols * rows * 4) slopes = new Uint8Array(cols * rows * 4);
      slopes.fill(128);
      const most = 127 / STEEP;
      for (let j = box.t; j <= box.b; j++) {
        for (let i = box.l, k = j * cols + i; i <= box.r; i++, k++) {
          const x = (now[k + 1] - now[k - 1]) * most, y = (now[k + cols] - now[k - cols]) * most;
          slopes[k * 4]     = 128.5 + (x > 127 ? 127 : x < -127 ? -127 : x);
          slopes[k * 4 + 1] = 128.5 + (y > 127 ? 127 : y < -127 ? -127 : y);
        }
      }
      gl.activeTexture(gl.TEXTURE1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, slopes);
    }

    function show(water) {
      if (!water?.box) { panes.forEach(wipe); return; }
      const { cell, offX, offY, cols, rows, box } = water;
      const l = Math.max(0, offX + box.l * cell), r = Math.min(innerWidth, offX + (box.r + 1) * cell);
      const t = Math.max(0, offY + box.t * cell), b = Math.min(innerHeight, offY + (box.b + 1) * cell);
      let sent = false;
      for (const pane of panes) {
        const q = pane.el.getBoundingClientRect();
        const hit = q.width && q.right > l && q.left < r && q.bottom > t && q.top < b;
        if (!hit || getComputedStyle(pane.el).opacity < .02 || !ready(pane)) { wipe(pane); continue; }
        if (!sent) { send(water); sent = true; }

        // The hero slides drift and grow, so a px on the photo is not always a px on screen.
        const zoom = q.width / pane.w, k = RES / zoom, W = pane.canvas.width, H = pane.canvas.height;
        const x0 = Math.max(0, Math.floor((l - q.left) * k)), x1 = Math.min(W, Math.ceil((r - q.left) * k));
        const y0 = Math.max(0, Math.floor((t - q.top) * k)), y1 = Math.min(H, Math.ceil((b - q.top) * k));
        if (x1 <= x0 || y1 <= y0) { wipe(pane); continue; }
        if (canvas.width < W || canvas.height < H) {
          canvas.width = Math.max(canvas.width, W);
          canvas.height = Math.max(canvas.height, H);
        }
        // The photo fills the bottom left of the shared canvas, as WebGL counts it.
        const up = canvas.height - H;
        gl.viewport(0, 0, W, H);
        gl.scissor(x0, H - y1, x1 - x0, y1 - y0);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, pane.photo);
        gl.uniform2f(uniform.size, pane.w, pane.h);
        gl.uniform2f(uniform.origin, q.left - offX, q.top - offY);
        gl.uniform2f(uniform.cells, cols, rows);
        gl.uniform1f(uniform.zoom, zoom);
        gl.uniform1f(uniform.cell, cell);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        wipe(pane);
        pane.drawn = [x0, y0, x1 - x0, y1 - y0];
        pane.ctx.drawImage(canvas, x0, up + y0, x1 - x0, y1 - y0, ...pane.drawn);
      }
    }

    window.siteWater.lens = show;
    canvas.addEventListener('webglcontextlost', () => { window.siteWater.lens = null; panes.forEach(wipe); });
  }
})();
