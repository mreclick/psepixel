/* Pseprite — core engine (document model, blending, painting tools, history).
 * Pure JavaScript, no DOM. Works in the browser (window.Engine) and in Node (module.exports). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Engine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ------------------------------------------------------------------ *
   *  Colors
   * ------------------------------------------------------------------ */

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function clamp255(v) { return v < 0 ? 0 : v > 255 ? 255 : Math.round(v); }

  function hexToRgba(hex) {
    if (Array.isArray(hex)) return hex.slice(0, 4);
    let h = String(hex || '').trim().replace(/^#/, '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    if (h.length === 6) h += 'ff';
    if (h.length !== 8 || /[^0-9a-f]/i.test(h)) return [0, 0, 0, 255];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), parseInt(h.slice(6, 8), 16)];
  }

  function rgbaToHex(r, g, b, a) {
    if (Array.isArray(r)) { a = r[3]; g = r[1]; b = r[2]; r = r[0]; }
    if (a == null) a = 255;
    const p = (v) => clamp255(v).toString(16).padStart(2, '0');
    return '#' + p(r) + p(g) + p(b) + (a >= 255 ? '' : p(a));
  }

  function cssColor(rgba) {
    const a = rgba[3] == null ? 255 : rgba[3];
    return 'rgba(' + rgba[0] + ',' + rgba[1] + ',' + rgba[2] + ',' + (Math.round(a / 255 * 1000) / 1000) + ')';
  }

  /* ------------------------------------------------------------------ *
   *  Blend modes (W3C compositing formulas for common pixel-art modes)
   * ------------------------------------------------------------------ */

  const BLEND_MODES = [
    'Normal', 'Multiply', 'Screen', 'Overlay', 'Darken', 'Lighten',
    'Color Dodge', 'Color Burn', 'Hard Light', 'Soft Light', 'Difference', 'Exclusion',
    'Hue', 'Saturation', 'Color', 'Luminosity', 'Addition', 'Subtract', 'Divide'
  ];

  function sepBlend(mode, cb, cs) {
    switch (mode) {
      case 1: return cb * cs;
      case 2: return cb + cs - cb * cs;
      case 3: return cb <= 0.5 ? 2 * cb * cs : 1 - 2 * (1 - cb) * (1 - cs);
      case 4: return Math.min(cb, cs);
      case 5: return Math.max(cb, cs);
      case 6: return cb === 0 ? 0 : cs >= 1 ? 1 : Math.min(1, cb / (1 - cs));
      case 7: return cb >= 1 ? 1 : cs <= 0 ? 0 : 1 - Math.min(1, (1 - cb) / cs);
      case 8: return cs <= 0.5 ? 2 * cb * cs : 1 - 2 * (1 - cb) * (1 - cs);
      case 9: {
        if (cs <= 0.5) return cb - (1 - 2 * cs) * cb * (1 - cb);
        const d = cb <= 0.25 ? ((16 * cb - 12) * cb + 4) * cb : Math.sqrt(cb);
        return cb + (2 * cs - 1) * (d - cb);
      }
      case 10: return Math.abs(cb - cs);
      case 11: return cb + cs - 2 * cb * cs;
      case 16: return Math.min(1, cb + cs);
      case 17: return Math.max(0, cb - cs);
      case 18: return cs <= 0 ? 0 : Math.min(1, cb / cs);
    }
    return cs;
  }

  function lum(c) { return 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]; }
  function clipColor(c) {
    const l = lum(c);
    const n = Math.min(c[0], c[1], c[2]);
    const x = Math.max(c[0], c[1], c[2]);
    if (n < 0) { const d = l - n; c[0] = l + (c[0] - l) * l / d; c[1] = l + (c[1] - l) * l / d; c[2] = l + (c[2] - l) * l / d; }
    if (x > 1) { const d = x - l; c[0] = l + (c[0] - l) * (1 - l) / d; c[1] = l + (c[1] - l) * (1 - l) / d; c[2] = l + (c[2] - l) * (1 - l) / d; }
    return c;
  }
  function setLum(c, l) { const d = l - lum(c); return clipColor([c[0] + d, c[1] + d, c[2] + d]); }
  function sat(c) { return Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]); }
  function setSat(c, s) {
    const idx = [0, 1, 2].sort((a, b) => c[a] - c[b]);
    const out = [0, 0, 0];
    const mn = idx[0], md = idx[1], mx = idx[2];
    if (c[mx] > c[mn]) {
      out[md] = ((c[md] - c[mn]) * s) / (c[mx] - c[mn]);
      out[mx] = s;
    }
    out[mn] = 0;
    return out;
  }
  function nonSepBlend(mode, cb, cs) {
    switch (mode) {
      case 12: return setLum(setSat(cs, sat(cb)), lum(cb));
      case 13: return setLum(setSat(cb, sat(cs)), lum(cb));
      case 14: return setLum(cs, lum(cb));
      case 15: return setLum(cb, lum(cs));
    }
    return cs;
  }
  function isNonSep(mode) { return mode >= 12 && mode <= 15; }

  /* ------------------------------------------------------------------ *
   *  Buffers & cels
   *  A buffer is {w, h, data:Uint8ClampedArray(RGBA)}.
   *  A cel is   {x, y, w, h, data, opacity?} positioned in sprite coordinates.
   * ------------------------------------------------------------------ */

  function newBuf(w, h) { return { w: w, h: h, data: new Uint8ClampedArray(w * h * 4) }; }
  function cloneBuf(b) { return { w: b.w, h: b.h, data: new Uint8ClampedArray(b.data) }; }
  function cloneCel(c) { return c ? { x: c.x, y: c.y, w: c.w, h: c.h, data: new Uint8ClampedArray(c.data), opacity: c.opacity == null ? 255 : c.opacity } : null; }

  function fillBuf(b, rgba) {
    if (typeof rgba === 'string' || Array.isArray(rgba)) rgba = hexToRgba(rgba);
    const d = b.data;
    for (let i = 0; i < d.length; i += 4) { d[i] = rgba[0]; d[i + 1] = rgba[1]; d[i + 2] = rgba[2]; d[i + 3] = rgba[3]; }
    return b;
  }

  /** Composites one cel into `buf` (sprite sized buffer) with opacity 0..255 and blend mode. */
  function renderCel(buf, cel, opacity, blendMode) {
    if (!cel) return;
    if (opacity == null) opacity = 255;
    opacity *= (cel.opacity == null ? 255 : cel.opacity) / 255;
    const op = opacity / 255;
    if (op <= 0) return;
    blendMode = blendMode | 0;
    const bw = buf.w, bh = buf.h, dst = buf.data, src = cel.data, sw = cel.w, sh = cel.h;
    const x0 = Math.max(0, cel.x), y0 = Math.max(0, cel.y);
    const x1 = Math.min(bw, cel.x + sw), y1 = Math.min(bh, cel.y + sh);
    if (x0 >= x1 || y0 >= y1) return;
    const normal = blendMode === 0;

    for (let y = y0; y < y1; y++) {
      let si = ((y - cel.y) * sw + (x0 - cel.x)) * 4;
      let di = (y * bw + x0) * 4;
      for (let x = x0; x < x1; x++, si += 4, di += 4) {
        const sa8 = src[si + 3];
        if (sa8 === 0) continue;
        const sa = sa8 * op / 255;
        const da = dst[di + 3] / 255;

        if (normal) {
          if (sa >= 0.9999) {
            dst[di] = src[si]; dst[di + 1] = src[si + 1]; dst[di + 2] = src[si + 2]; dst[di + 3] = 255;
          } else if (da === 0) {
            dst[di] = src[si]; dst[di + 1] = src[si + 1]; dst[di + 2] = src[si + 2]; dst[di + 3] = Math.round(sa * 255);
          } else {
            const wb = da * (1 - sa), ao = sa + wb;
            dst[di] = (src[si] * sa + dst[di] * wb) / ao;
            dst[di + 1] = (src[si + 1] * sa + dst[di + 1] * wb) / ao;
            dst[di + 2] = (src[si + 2] * sa + dst[di + 2] * wb) / ao;
            dst[di + 3] = Math.round(ao * 255);
          }
          continue;
        }

        const sc = [src[si] / 255, src[si + 1] / 255, src[si + 2] / 255];
        if (da === 0) {
          dst[di] = src[si]; dst[di + 1] = src[si + 1]; dst[di + 2] = src[si + 2]; dst[di + 3] = Math.round(sa * 255);
          continue;
        }
        const bc = [dst[di] / 255, dst[di + 1] / 255, dst[di + 2] / 255];
        let bl;
        if (isNonSep(blendMode)) bl = nonSepBlend(blendMode, bc, sc);
        else bl = [sepBlend(blendMode, bc[0], sc[0]), sepBlend(blendMode, bc[1], sc[1]), sepBlend(blendMode, bc[2], sc[2])];
        const ao = sa + da * (1 - sa);
        const k = sa * (1 - da), m = sa * da, n = (1 - sa) * da;
        dst[di] = clamp255(((k * sc[0] + m * bl[0] + n * bc[0]) / ao) * 255);
        dst[di + 1] = clamp255(((k * sc[1] + m * bl[1] + n * bc[1]) / ao) * 255);
        dst[di + 2] = clamp255(((k * sc[2] + m * bl[2] + n * bc[2]) / ao) * 255);
        dst[di + 3] = Math.round(ao * 255);
      }
    }
  }

  /** Composites all visible layers of a frame. */
  function compositeFrame(doc, frameIndex, opts) {
    opts = opts || {};
    const out = newBuf(doc.width, doc.height);
    const frame = doc.frames[clamp(frameIndex | 0, 0, doc.frames.length - 1)];
    if (!frame) return out;
    for (const layer of doc.layers) {
      if (!opts.ignoreVisibility && !layer.visible) continue;
      const cel = frame.cels[layer.id];
      if (!cel) continue;
      renderCel(out, cel, layer.opacity == null ? 255 : layer.opacity, layer.blendMode || 0);
    }
    return out;
  }

  /* ------------------------------------------------------------------ *
   *  Low level pixel painting
   * ------------------------------------------------------------------ */

  /** Source-over paint of one pixel into a buffer. `erase` clears the pixel instead. */
  function paintPixel(buf, x, y, rgba, erase) {
    if (x < 0 || y < 0 || x >= buf.w || y >= buf.h) return;
    const i = (y * buf.w + x) * 4, d = buf.data;
    if (erase) { d[i] = 0; d[i + 1] = 0; d[i + 2] = 0; d[i + 3] = 0; return; }
    const sa = rgba[3] / 255;
    if (sa <= 0) return;
    if (sa >= 1) { d[i] = rgba[0]; d[i + 1] = rgba[1]; d[i + 2] = rgba[2]; d[i + 3] = 255; return; }
    const da = d[i + 3] / 255;
    if (da <= 0) { d[i] = rgba[0]; d[i + 1] = rgba[1]; d[i + 2] = rgba[2]; d[i + 3] = rgba[3]; return; }
    const wb = da * (1 - sa), ao = sa + wb;
    d[i] = (rgba[0] * sa + d[i] * wb) / ao;
    d[i + 1] = (rgba[1] * sa + d[i + 1] * wb) / ao;
    d[i + 2] = (rgba[2] * sa + d[i + 2] * wb) / ao;
    d[i + 3] = Math.round(ao * 255);
  }

  /** Copies a cel onto a full-canvas buffer (normal source-over, no blending of dst with extra alpha). */
  function blitCel(dst, cel, dx, dy, opacity) {
    if (!cel) return;
    dx = dx || 0; dy = dy || 0;
    const op = (opacity == null ? 255 : opacity) / 255;
    const tmp = { x: cel.x + dx, y: cel.y + dy, w: cel.w, h: cel.h, data: cel.data, opacity: Math.round(op * 255) };
    renderCel(dst, tmp, 255, 0);
  }

  /* ------------------------------------------------------------------ *
   *  Brushes & shape rasterizers
   * ------------------------------------------------------------------ */

  const brushCache = new Map();
  function brushOffsets(size, shape) {
    size = clamp(Math.round(size || 1), 1, 128);
    shape = shape === 'square' ? 'square' : 'circle';
    const key = size + ':' + shape;
    let offs = brushCache.get(key);
    if (offs) return offs;
    offs = [];
    if (shape === 'square' || size === 1) {
      const start = -Math.floor((size - 1) / 2);
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) offs.push([start + x, start + y]);
    } else {
      const c = size >> 1;
      const r = size % 2 ? c + 0.25 : size / 2;
      for (let y = -c; y < size - c; y++) {
        for (let x = -c; x < size - c; x++) {
          const dx = size % 2 ? x : x + 0.5, dy = size % 2 ? y : y + 0.5;
          if (dx * dx + dy * dy <= r * r) offs.push([x, y]);
        }
      }
    }
    brushCache.set(key, offs);
    return offs;
  }

  function stamp(buf, cx, cy, rgba, size, shape, erase) {
    if (!size || size <= 1) { paintPixel(buf, cx, cy, rgba, erase); return; }
    const offs = brushOffsets(size, shape);
    for (let i = 0; i < offs.length; i++) paintPixel(buf, cx + offs[i][0], cy + offs[i][1], rgba, erase);
  }

  function linePixels(x0, y0, x1, y1) {
    const pts = [];
    const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
    const dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      pts.push([x0, y0]);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
    return pts;
  }

  function drawLine(buf, x0, y0, x1, y1, rgba, size, shape, erase) {
    const pts = linePixels(x0, y0, x1, y1);
    for (let i = 0; i < pts.length; i++) stamp(buf, pts[i][0], pts[i][1], rgba, size, shape, erase);
  }

  /** Returns list of pixels [x,y,...] covering a rectangle outline or fill. */
  function rectPixels(x0, y0, x1, y1, fill) {
    if (x0 > x1) { const t = x0; x0 = x1; x1 = t; }
    if (y0 > y1) { const t = y0; y0 = y1; y1 = t; }
    const out = [];
    if (fill) {
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push([x, y]);
    } else if (x0 === x1 || y0 === y1) {
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push([x, y]);
    } else {
      for (let x = x0; x <= x1; x++) { out.push([x, y0]); out.push([x, y1]); }
      for (let y = y0 + 1; y < y1; y++) { out.push([x0, y]); out.push([x1, y]); }
    }
    return out;
  }

  function drawRect(buf, x0, y0, x1, y1, rgba, size, shape, erase, fill) {
    const pts = rectPixels(x0, y0, x1, y1, fill);
    for (let i = 0; i < pts.length; i++) stamp(buf, pts[i][0], pts[i][1], rgba, size, shape, erase);
  }

  /** Ellipse inscribed in the rectangle (x0,y0)-(x1,y1) inclusive, pixel-art rasterization. */
  function ellipsePixels(x0, y0, x1, y1, fill) {
    if (x0 > x1) { const t = x0; x0 = x1; x1 = t; }
    if (y0 > y1) { const t = y0; y0 = y1; y1 = t; }
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    if (w <= 2 || h <= 2) return rectPixels(x0, y0, x1, y1, fill);
    const cx = (x0 + x1 + 1) / 2, cy = (y0 + y1 + 1) / 2;
    const rx = w / 2, ry = h / 2;
    const inside = new Uint8Array(w * h);
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const nx = (x0 + i + 0.5 - cx) / rx, ny = (y0 + j + 0.5 - cy) / ry;
        if (nx * nx + ny * ny <= 1.0000001) inside[j * w + i] = 1;
      }
    }
    const out = [];
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        if (!inside[j * w + i]) continue;
        if (fill) { out.push([x0 + i, y0 + j]); continue; }
        const edge = i === 0 || j === 0 || i === w - 1 || j === h - 1 ||
          !inside[j * w + i - 1] || !inside[j * w + i + 1] || !inside[(j - 1) * w + i] || !inside[(j + 1) * w + i];
        if (edge) out.push([x0 + i, y0 + j]);
      }
    }
    return out;
  }

  function drawEllipse(buf, x0, y0, x1, y1, rgba, size, shape, erase, fill) {
    const pts = ellipsePixels(x0, y0, x1, y1, fill);
    for (let i = 0; i < pts.length; i++) stamp(buf, pts[i][0], pts[i][1], rgba, size, shape, erase);
  }

  /** Flood fill (or global color replace when contiguous === false). */
  function floodFill(buf, sx, sy, rgba, opts) {
    opts = opts || {};
    const W = buf.w, H = buf.h, d = buf.data;
    if (sx < 0 || sy < 0 || sx >= W || sy >= H) return 0;
    const tol = clamp(opts.tolerance == null ? 0 : opts.tolerance, 0, 255);
    const contiguous = opts.contiguous !== false;
    const si = (sy * W + sx) * 4;
    const sa = d[si + 3];
    const sr = sa === 0 ? 0 : d[si] * sa / 255, sg = sa === 0 ? 0 : d[si + 1] * sa / 255, sb = sa === 0 ? 0 : d[si + 2] * sa / 255;

    function matches(i) {
      const a = d[i + 3];
      if (tol === 0) return d[i] === d[si] && d[i + 1] === d[si + 1] && d[i + 2] === d[si + 2] && a === sa;
      const ar = a === 0 ? 0 : d[i] * a / 255, ag = a === 0 ? 0 : d[i + 1] * a / 255, ab = a === 0 ? 0 : d[i + 2] * a / 255;
      return Math.abs(ar - sr) <= tol && Math.abs(ag - sg) <= tol && Math.abs(ab - sb) <= tol && Math.abs(a - sa) <= tol;
    }

    let count = 0;
    if (!contiguous) {
      for (let i = 0; i < d.length; i += 4) {
        if (matches(i)) { paintPixel(buf, (i / 4) % W, Math.floor((i / 4) / W), rgba, false); count++; }
      }
      return count;
    }

    // Fast transparent-fill special case: tolerance 0 on fully transparent seed -> no recursion issues anyway.
    const visited = new Uint8Array(W * H);
    const stack = [sx, sy];
    while (stack.length) {
      const y = stack.pop(), x = stack.pop();
      let lx = x, rx = x;
      const row = y * W;
      while (lx > 0 && !visited[row + lx - 1] && matches((row + lx - 1) * 4)) lx--;
      while (rx < W - 1 && !visited[row + rx + 1] && matches((row + rx + 1) * 4)) rx++;
      for (let px = lx; px <= rx; px++) {
        if (visited[row + px]) continue;
        visited[row + px] = 1;
        paintPixel(buf, px, y, rgba, false);
        count++;
        if (y > 0 && !visited[row - W + px] && matches(((y - 1) * W + px) * 4)) stack.push(px, y - 1);
        if (y < H - 1 && !visited[row + W + px] && matches(((y + 1) * W + px) * 4)) stack.push(px, y + 1);
      }
    }
    return count;
  }

  function clearRect(buf, x, y, w, h) {
    const x0 = Math.max(0, x), y0 = Math.max(0, y);
    const x1 = Math.min(buf.w, x + w), y1 = Math.min(buf.h, y + h);
    for (let yy = y0; yy < y1; yy++) {
      const i0 = (yy * buf.w + x0) * 4, i1 = (yy * buf.w + x1) * 4;
      buf.data.fill(0, i0, i1);
    }
  }

  /* ------------------------------------------------------------------ *
   *  Documents
   * ------------------------------------------------------------------ */

  function createDoc(opts) {
    opts = opts || {};
    const width = clamp(Math.round(opts.width || 64), 1, 4096);
    const height = clamp(Math.round(opts.height || 64), 1, 4096);
    const doc = {
      name: opts.name || 'Sprite',
      width: width,
      height: height,
      fps: 10,
      layers: [],
      frames: [{ duration: 100, cels: {} }],
      palette: (opts.palette || []).slice(),
      paletteName: opts.paletteName || '',
      tags: [],
      nextLayerId: 1
    };
    const layer = { id: doc.nextLayerId++, name: opts.layerName || 'Layer 1', visible: true, opacity: 255, blendMode: 0 };
    doc.layers.push(layer);
    if (opts.fill) {
      const cel = { x: 0, y: 0, w: width, h: height, data: new Uint8ClampedArray(width * height * 4), opacity: 255 };
      fillBuf(cel, opts.fill);
      doc.frames[0].cels[layer.id] = cropCel(cel);
    }
    return doc;
  }

  function cloneDoc(doc) {
    return {
      name: doc.name,
      width: doc.width,
      height: doc.height,
      fps: doc.fps,
      layers: doc.layers.map(l => ({ id: l.id, name: l.name, visible: l.visible, opacity: l.opacity, blendMode: l.blendMode || 0 })),
      frames: doc.frames.map(f => {
        const cels = {};
        for (const k in f.cels) if (f.cels[k]) cels[k] = cloneCel(f.cels[k]);
        return { duration: f.duration, cels: cels };
      }),
      palette: doc.palette.slice(),
      paletteName: doc.paletteName || '',
      tags: (doc.tags || []).map(t => Object.assign({}, t)),
      nextLayerId: doc.nextLayerId
    };
  }

  function docBytes(doc) {
    let n = 0;
    for (const f of doc.frames) for (const k in f.cels) if (f.cels[k]) n += f.cels[k].data.byteLength;
    return n;
  }

  function layerIndex(doc, layerId) {
    for (let i = 0; i < doc.layers.length; i++) if (doc.layers[i].id === layerId) return i;
    return -1;
  }
  function getLayer(doc, layerId) { const i = layerIndex(doc, layerId); return i < 0 ? null : doc.layers[i]; }

  function getCel(doc, layerId, frameIndex) {
    const f = doc.frames[frameIndex];
    return (f && f.cels[layerId]) || null;
  }

  /** Expands the cel of (layerId, frameIndex) to a full-canvas buffer so tools can draw freely. */
  function ensureFullCel(doc, layerId, frameIndex, create) {
    const frame = doc.frames[frameIndex];
    if (!frame) return null;
    let cel = frame.cels[layerId];
    const W = doc.width, H = doc.height;
    if (!cel) {
      if (create === false) return null;
      cel = { x: 0, y: 0, w: W, h: H, data: new Uint8ClampedArray(W * H * 4), opacity: 255 };
      frame.cels[layerId] = cel;
      return cel;
    }
    if (cel.x === 0 && cel.y === 0 && cel.w === W && cel.h === H) return cel;
    const full = { x: 0, y: 0, w: W, h: H, data: new Uint8ClampedArray(W * H * 4), opacity: cel.opacity == null ? 255 : cel.opacity };
    renderCel(full, { x: cel.x, y: cel.y, w: cel.w, h: cel.h, data: cel.data }, 255, 0);
    frame.cels[layerId] = full;
    return full;
  }

  /** Crops a full-canvas cel to the bounding box of its non-transparent pixels. Returns null when empty. */
  function cropCel(cel) {
    if (!cel) return null;
    const w = cel.w, h = cel.h, d = cel.data;
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) {
      const row = y * w * 4;
      for (let x = 0; x < w; x++) {
        if (d[row + x * 4 + 3] !== 0) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) return null;
    if (minX === 0 && minY === 0 && maxX === w - 1 && maxY === h - 1) {
      return { x: cel.x, y: cel.y, w: w, h: h, data: d, opacity: cel.opacity == null ? 255 : cel.opacity };
    }
    const nw = maxX - minX + 1, nh = maxY - minY + 1;
    const nd = new Uint8ClampedArray(nw * nh * 4);
    for (let y = 0; y < nh; y++) {
      const src = ((y + minY) * w + minX) * 4;
      nd.set(d.subarray(src, src + nw * 4), y * nw * 4);
    }
    return { x: cel.x + minX, y: cel.y + minY, w: nw, h: nh, data: nd, opacity: cel.opacity == null ? 255 : cel.opacity };
  }

  /* ------------------------------------------------------------------ *
   *  Layer / frame operations
   * ------------------------------------------------------------------ */

  function addLayer(doc, opts) {
    opts = opts || {};
    const layer = {
      id: doc.nextLayerId++,
      name: opts.name || uniqueLayerName(doc, 'Layer'),
      visible: true, opacity: 255, blendMode: 0
    };
    let idx = doc.layers.length;
    if (opts.afterId != null) {
      const i = layerIndex(doc, opts.afterId);
      if (i >= 0) idx = i + 1;
    }
    if (opts.atBottom) idx = 0;
    doc.layers.splice(idx, 0, layer);
    return layer;
  }

  function uniqueLayerName(doc, base) {
    let n = doc.layers.length + 1;
    const names = new Set(doc.layers.map(l => l.name));
    while (names.has(base + ' ' + n)) n++;
    return base + ' ' + n;
  }

  function removeLayer(doc, layerId) {
    const i = layerIndex(doc, layerId);
    if (i < 0) return false;
    doc.layers.splice(i, 1);
    for (const f of doc.frames) delete f.cels[layerId];
    return true;
  }

  function moveLayer(doc, layerId, dir) {
    const i = layerIndex(doc, layerId);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= doc.layers.length) return false;
    const t = doc.layers[i]; doc.layers[i] = doc.layers[j]; doc.layers[j] = t;
    return true;
  }

  function duplicateLayer(doc, layerId) {
    const i = layerIndex(doc, layerId);
    if (i < 0) return null;
    const src = doc.layers[i];
    const copy = { id: doc.nextLayerId++, name: src.name + ' copy', visible: src.visible, opacity: src.opacity, blendMode: src.blendMode || 0 };
    doc.layers.splice(i + 1, 0, copy);
    for (const f of doc.frames) if (f.cels[src.id]) f.cels[copy.id] = cloneCel(f.cels[src.id]);
    return copy;
  }

  /** Merges layer `layerId` into the layer directly below it. The upper layer is removed. */
  function mergeDown(doc, layerId) {
    const i = layerIndex(doc, layerId);
    if (i <= 0) return false;
    const upper = doc.layers[i], below = doc.layers[i - 1];
    for (const frame of doc.frames) {
      const uc = frame.cels[upper.id], bc = frame.cels[below.id];
      const buf = newBuf(doc.width, doc.height);
      if (bc) renderCel(buf, { x: bc.x, y: bc.y, w: bc.w, h: bc.h, data: bc.data }, below.opacity, below.blendMode || 0);
      if (uc) renderCel(buf, { x: uc.x, y: uc.y, w: uc.w, h: uc.h, data: uc.data }, upper.opacity, upper.blendMode || 0);
      const cropped = cropCel({ x: 0, y: 0, w: doc.width, h: doc.height, data: buf.data, opacity: 255 });
      if (cropped) frame.cels[below.id] = cropped; else delete frame.cels[below.id];
      delete frame.cels[upper.id];
    }
    below.opacity = 255;
    below.blendMode = 0;
    below.visible = below.visible || upper.visible;
    doc.layers.splice(i, 1);
    return true;
  }

  function addFrame(doc, index, duplicate) {
    const at = clamp(index == null ? doc.frames.length : index, 0, doc.frames.length);
    const prev = doc.frames[Math.max(0, at - 1)];
    const frame = { duration: prev ? prev.duration : 100, cels: {} };
    if (duplicate && prev) {
      for (const k in prev.cels) if (prev.cels[k]) frame.cels[k] = cloneCel(prev.cels[k]);
    }
    doc.frames.splice(at, 0, frame);
    return at;
  }

  function removeFrame(doc, index) {
    if (doc.frames.length <= 1 || index < 0 || index >= doc.frames.length) return false;
    doc.frames.splice(index, 1);
    return true;
  }

  function moveFrame(doc, index, dir) {
    const j = index + dir;
    if (index < 0 || index >= doc.frames.length || j < 0 || j >= doc.frames.length) return false;
    const t = doc.frames[index]; doc.frames[index] = doc.frames[j]; doc.frames[j] = t;
    return true;
  }

  /* ------------------------------------------------------------------ *
   *  Sprite transforms
   * ------------------------------------------------------------------ */

  /** Flips every cel horizontally (or vertically) inside the sprite bounds. */
  function flipDoc(doc, horizontal) {
    const W = doc.width, H = doc.height;
    for (const frame of doc.frames) {
      for (const k in frame.cels) {
        const cel = frame.cels[k];
        if (!cel) continue;
        const full = newBuf(W, H);
        renderCel(full, cel, 255, 0);
        const out = newBuf(W, H);
        const sd = full.data, dd = out.data;
        for (let y = 0; y < H; y++) {
          for (let x = 0; x < W; x++) {
            const sx = horizontal ? W - 1 - x : x, sy = horizontal ? y : H - 1 - y;
            const si = (sy * W + sx) * 4, di = (y * W + x) * 4;
            dd[di] = sd[si]; dd[di + 1] = sd[si + 1]; dd[di + 2] = sd[si + 2]; dd[di + 3] = sd[si + 3];
          }
        }
        const c = cropCel({ x: 0, y: 0, w: W, h: H, data: out.data, opacity: cel.opacity == null ? 255 : cel.opacity });
        if (c) frame.cels[k] = c; else delete frame.cels[k];
      }
    }
  }

  const ANCHORS = ['top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right'];
  function anchorOffset(anchor, oldW, oldH, newW, newH) {
    const a = anchor || 'center';
    const col = a.includes('left') ? 0 : a.includes('right') ? 2 : 1;
    const row = a.includes('top') ? 0 : a.includes('bottom') ? 2 : 1;
    const dx = col === 0 ? 0 : col === 2 ? newW - oldW : Math.round((newW - oldW) / 2);
    const dy = row === 0 ? 0 : row === 2 ? newH - oldH : Math.round((newH - oldH) / 2);
    return [dx, dy];
  }

  /** Changes only the canvas size (no scaling). Content is positioned by `anchor`. */
  function resizeCanvas(doc, newW, newH, anchor) {
    newW = clamp(Math.round(newW), 1, 4096); newH = clamp(Math.round(newH), 1, 4096);
    const oldW = doc.width, oldH = doc.height;
    const off = anchorOffset(anchor, oldW, oldH, newW, newH);
    const dx = off[0], dy = off[1];
    for (const frame of doc.frames) {
      for (const k in frame.cels) {
        const cel = frame.cels[k];
        if (!cel) continue;
        const out = newBuf(newW, newH);
        const sd = cel.data, dd = out.data, cw = cel.w, ch = cel.h;
        for (let y = 0; y < ch; y++) {
          const ty = cel.y + y + dy;
          if (ty < 0 || ty >= newH) continue;
          for (let x = 0; x < cw; x++) {
            const tx = cel.x + x + dx;
            if (tx < 0 || tx >= newW) continue;
            const si = (y * cw + x) * 4, di = (ty * newW + tx) * 4;
            dd[di] = sd[si]; dd[di + 1] = sd[si + 1]; dd[di + 2] = sd[si + 2]; dd[di + 3] = sd[si + 3];
          }
        }
        const c = cropCel({ x: 0, y: 0, w: newW, h: newH, data: out.data, opacity: cel.opacity == null ? 255 : cel.opacity });
        if (c) frame.cels[k] = c; else delete frame.cels[k];
      }
    }
    doc.width = newW; doc.height = newH;
  }

  /** Rescale every cel to a new sprite size (mode: 'nearest' default or 'bilinear'). */
  function scaleDoc(doc, newW, newH, mode) {
    newW = clamp(Math.round(newW), 1, 4096); newH = clamp(Math.round(newH), 1, 4096);
    const oldW = doc.width, oldH = doc.height;
    const smooth = mode === 'bilinear';
    for (const frame of doc.frames) {
      for (const k in frame.cels) {
        const cel = frame.cels[k];
        if (!cel) continue;
        const full = newBuf(oldW, oldH);
        renderCel(full, cel, 255, 0);
        const out = newBuf(newW, newH);
        if (!smooth) {
          for (let y = 0; y < newH; y++) {
            const sy = Math.min(oldH - 1, Math.floor(y * oldH / newH));
            for (let x = 0; x < newW; x++) {
              const sx = Math.min(oldW - 1, Math.floor(x * oldW / newW));
              const si = (sy * oldW + sx) * 4, di = (y * newW + x) * 4;
              out.data[di] = full.data[si]; out.data[di + 1] = full.data[si + 1];
              out.data[di + 2] = full.data[si + 2]; out.data[di + 3] = full.data[si + 3];
            }
          }
        } else {
          const src = full.data, dst = out.data;
          for (let y = 0; y < newH; y++) {
            const fy = (y + 0.5) * oldH / newH - 0.5;
            const y0 = Math.floor(fy), ty = fy - y0;
            for (let x = 0; x < newW; x++) {
              const fx = (x + 0.5) * oldW / newW - 0.5;
              const x0 = Math.floor(fx), tx = fx - x0;
              let ar = 0, ag = 0, ab = 0, aa = 0;
              for (let j = 0; j < 2; j++) {
                const sy = Math.max(0, Math.min(oldH - 1, y0 + j));
                const wy = j === 0 ? 1 - ty : ty;
                if (wy === 0) continue;
                for (let i = 0; i < 2; i++) {
                  const sx = Math.max(0, Math.min(oldW - 1, x0 + i));
                  const wx = i === 0 ? 1 - tx : tx;
                  const wgt = wx * wy;
                  if (wgt === 0) continue;
                  const si = (sy * oldW + sx) * 4;
                  const a = src[si + 3] / 255;
                  ar += src[si] * a * wgt; ag += src[si + 1] * a * wgt; ab += src[si + 2] * a * wgt; aa += a * wgt;
                }
              }
              const di = (y * newW + x) * 4;
              if (aa > 0) {
                dst[di] = Math.round(ar / aa); dst[di + 1] = Math.round(ag / aa);
                dst[di + 2] = Math.round(ab / aa); dst[di + 3] = Math.round(aa * 255);
              }
            }
          }
        }
        const c = cropCel({ x: 0, y: 0, w: newW, h: newH, data: out.data, opacity: cel.opacity == null ? 255 : cel.opacity });
        if (c) frame.cels[k] = c; else delete frame.cels[k];
      }
    }
    doc.width = newW; doc.height = newH;
  }

  /** Rotates the whole sprite by 90° clockwise (dir = 1) or counter-clockwise (dir = -1). */
  function rotateDoc(doc, dir) {
    const W = doc.width, H = doc.height;
    const nW = H, nH = W;
    for (const frame of doc.frames) {
      for (const k in frame.cels) {
        const cel = frame.cels[k];
        if (!cel) continue;
        const full = newBuf(W, H);
        renderCel(full, cel, 255, 0);
        const out = newBuf(nW, nH);
        for (let y = 0; y < H; y++) {
          for (let x = 0; x < W; x++) {
            // dir=1 (CW): source (x,y) -> dest (H-1-y, x); dir=-1 (CCW): -> dest (y, W-1-x)
            const nx = dir > 0 ? H - 1 - y : y;
            const ny = dir > 0 ? x : W - 1 - x;
            const si = (y * W + x) * 4, di = (ny * nW + nx) * 4;
            out.data[di] = full.data[si]; out.data[di + 1] = full.data[si + 1];
            out.data[di + 2] = full.data[si + 2]; out.data[di + 3] = full.data[si + 3];
          }
        }
        const c = cropCel({ x: 0, y: 0, w: nW, h: nH, data: out.data, opacity: cel.opacity == null ? 255 : cel.opacity });
        if (c) frame.cels[k] = c; else delete frame.cels[k];
      }
    }
    doc.width = nW; doc.height = nH;
  }

  /** Crops the sprite to the rectangle (x,y,w,h) in sprite coordinates. */
  function cropDoc(doc, x, y, w, h) {
    x = Math.max(0, Math.round(x)); y = Math.max(0, Math.round(y));
    w = Math.min(doc.width - x, Math.round(w)); h = Math.min(doc.height - y, Math.round(h));
    if (w <= 0 || h <= 0) return false;
    for (const frame of doc.frames) {
      for (const k in frame.cels) {
        const cel = frame.cels[k];
        if (!cel) continue;
        const out = newBuf(w, h);
        const sd = cel.data, dd = out.data, cw = cel.w, ch = cel.h;
        for (let yy = 0; yy < ch; yy++) {
          const ty = cel.y + yy - y;
          if (ty < 0 || ty >= h) continue;
          for (let xx = 0; xx < cw; xx++) {
            const tx = cel.x + xx - x;
            if (tx < 0 || tx >= w) continue;
            const si = (yy * cw + xx) * 4, di = (ty * w + tx) * 4;
            dd[di] = sd[si]; dd[di + 1] = sd[si + 1]; dd[di + 2] = sd[si + 2]; dd[di + 3] = sd[si + 3];
          }
        }
        const c = cropCel({ x: 0, y: 0, w: w, h: h, data: out.data, opacity: cel.opacity == null ? 255 : cel.opacity });
        if (c) frame.cels[k] = c; else delete frame.cels[k];
      }
    }
    doc.width = w; doc.height = h;
    return true;
  }

  /* ------------------------------------------------------------------ *
   *  Selections (bit masks)
   *  A selection is {mask: Uint8Array(w*h), bounds: {x,y,w,h}}.
   * ------------------------------------------------------------------ */

  function maskBounds(W, H, mask) {
    let minX = W, minY = H, maxX = -1, maxY = -1;
    for (let y = 0; y < H; y++) {
      const row = y * W;
      for (let x = 0; x < W; x++) {
        if (mask[row + x]) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) return null;
    return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  }

  function makeSelection(W, H, mask) {
    const bounds = maskBounds(W, H, mask);
    return bounds ? { mask: mask, bounds: bounds } : null;
  }

  function selectRect(W, H, x0, y0, x1, y1) {
    if (x0 > x1) { const t = x0; x0 = x1; x1 = t; }
    if (y0 > y1) { const t = y0; y0 = y1; y1 = t; }
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(W - 1, x1); y1 = Math.min(H - 1, y1);
    if (x0 > x1 || y0 > y1) return null;
    const mask = new Uint8Array(W * H);
    for (let y = y0; y <= y1; y++) mask.fill(1, y * W + x0, y * W + x1 + 1);
    return makeSelection(W, H, mask);
  }

  function selectEllipse(W, H, x0, y0, x1, y1) {
    if (x0 > x1) { const t = x0; x0 = x1; x1 = t; }
    if (y0 > y1) { const t = y0; y0 = y1; y1 = t; }
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(W - 1, x1); y1 = Math.min(H - 1, y1);
    if (x0 > x1 || y0 > y1) return null;
    const mask = new Uint8Array(W * H);
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    const cx = (x0 + x1 + 1) / 2, cy = (y0 + y1 + 1) / 2, rx = w / 2, ry = h / 2;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const nx = (x + 0.5 - cx) / rx, ny = (y + 0.5 - cy) / ry;
        if (nx * nx + ny * ny <= 1.0000001) mask[y * W + x] = 1;
      }
    }
    return makeSelection(W, H, mask);
  }

  /** Even-odd polygon fill. points: [[x,y], ...] in continuous pixel coordinates (pixel centers at +0.5). */
  function selectPolygon(W, H, points) {
    if (!points || points.length < 3) return null;
    let minY = H, maxY = 0;
    for (const p of points) { if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1]; }
    const y0 = Math.max(0, Math.floor(minY)), y1 = Math.min(H - 1, Math.ceil(maxY));
    const mask = new Uint8Array(W * H);
    const n = points.length;
    const xs = [];
    for (let y = y0; y <= y1; y++) {
      const cy = y + 0.5;
      xs.length = 0;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const xi = points[i][0] + 0.5, yi = points[i][1] + 0.5;
        const xj = points[j][0] + 0.5, yj = points[j][1] + 0.5;
        if ((yi > cy) !== (yj > cy)) {
          xs.push(xi + (cy - yi) * (xj - xi) / (yj - yi));
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        let sx = Math.ceil(xs[k] - 0.5), ex = Math.floor(xs[k + 1] - 0.5);
        if (sx < 0) sx = 0; if (ex > W - 1) ex = W - 1;
        for (let x = sx; x <= ex; x++) mask[y * W + x] = 1;
      }
    }
    return makeSelection(W, H, mask);
  }

  function invertSelection(sel, W, H) {
    const mask = new Uint8Array(W * H);
    for (let i = 0; i < mask.length; i++) mask[i] = sel && sel.mask[i] ? 0 : 1;
    return makeSelection(W, H, mask);
  }

  function translateSelection(sel, dx, dy, W, H) {
    if (!sel) return null;
    const mask = new Uint8Array(W * H);
    const b = sel.bounds;
    for (let y = b.y; y < b.y + b.h; y++) {
      for (let x = b.x; x < b.x + b.w; x++) {
        if (!sel.mask[y * W + x]) continue;
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < W && ny < H) mask[ny * W + nx] = 1;
      }
    }
    return makeSelection(W, H, mask);
  }

  /** Magic-wand style selection: all pixels (4-connected or global) within `tolerance` of the seed color. */
  function floodSelection(W, H, buf, sx, sy, tolerance, contiguous) {
    if (sx < 0 || sy < 0 || sx >= W || sy >= H) return null;
    const d = buf.data, tol = clamp(tolerance == null ? 0 : tolerance, 0, 255);
    const si = (sy * W + sx) * 4;
    const sa = d[si + 3];
    const sr = sa === 0 ? 0 : d[si] * sa / 255, sg = sa === 0 ? 0 : d[si + 1] * sa / 255, sb = sa === 0 ? 0 : d[si + 2] * sa / 255;
    function matches(i) {
      const a = d[i + 3];
      if (tol === 0) return d[i] === d[si] && d[i + 1] === d[si + 1] && d[i + 2] === d[si + 2] && a === sa;
      const ar = a === 0 ? 0 : d[i] * a / 255, ag = a === 0 ? 0 : d[i + 1] * a / 255, ab = a === 0 ? 0 : d[i + 2] * a / 255;
      return Math.abs(ar - sr) <= tol && Math.abs(ag - sg) <= tol && Math.abs(ab - sb) <= tol && Math.abs(a - sa) <= tol;
    }
    const mask = new Uint8Array(W * H);
    if (contiguous === false) {
      for (let i = 0; i < d.length; i += 4) if (matches(i)) mask[i / 4] = 1;
    } else {
      const stack = [sx, sy];
      while (stack.length) {
        const y = stack.pop(), x = stack.pop();
        const row = y * W;
        let lx = x, rx = x;
        while (lx > 0 && !mask[row + lx - 1] && matches((row + lx - 1) * 4)) lx--;
        while (rx < W - 1 && !mask[row + rx + 1] && matches((row + rx + 1) * 4)) rx++;
        for (let px = lx; px <= rx; px++) {
          if (mask[row + px]) continue;
          mask[row + px] = 1;
          if (y > 0 && !mask[row - W + px] && matches(((y - 1) * W + px) * 4)) stack.push(px, y - 1);
          if (y < H - 1 && !mask[row + W + px] && matches(((y + 1) * W + px) * 4)) stack.push(px, y + 1);
        }
      }
    }
    return makeSelection(W, H, mask);
  }

  /* ------------------------------------------------------------------ *
   *  History (undo / redo) — snapshot based
   * ------------------------------------------------------------------ */

  function History(limit) {
    this.limit = limit || 80;
    this.maxBytes = 384 * 1024 * 1024;
    this.undoStack = [];
    this.redoStack = [];
  }
  History.prototype._trim = function () {
    while (this.undoStack.length > this.limit) this.undoStack.shift();
    let total = 0;
    for (const e of this.undoStack) total += e.bytes;
    while (this.undoStack.length > 1 && total > this.maxBytes) total -= this.undoStack.shift().bytes;
  };
  /** Call BEFORE mutating doc. */
  History.prototype.snapshot = function (doc, label) {
    this.undoStack.push({ label: label || 'Change', doc: cloneDoc(doc), bytes: docBytes(doc) });
    this.redoStack.length = 0;
    this._trim();
  };
  History.prototype.canUndo = function () { return this.undoStack.length > 0; };
  History.prototype.canRedo = function () { return this.redoStack.length > 0; };
  History.prototype.undoLabel = function () { return this.canUndo() ? this.undoStack[this.undoStack.length - 1].label : ''; };
  History.prototype.redoLabel = function () { return this.canRedo() ? this.redoStack[this.redoStack.length - 1].label : ''; };
  /** Pass the current doc; returns the previous doc (or null). */
  History.prototype.undo = function (doc) {
    if (!this.undoStack.length) return null;
    const e = this.undoStack.pop();
    this.redoStack.push({ label: e.label, doc: cloneDoc(doc), bytes: docBytes(doc) });
    return e.doc;
  };
  History.prototype.redo = function (doc) {
    if (!this.redoStack.length) return null;
    const e = this.redoStack.pop();
    this.undoStack.push({ label: e.label, doc: cloneDoc(doc), bytes: docBytes(doc) });
    return e.doc;
  };
  History.prototype.clear = function () { this.undoStack.length = 0; this.redoStack.length = 0; };

  return {
    // colors
    hexToRgba: hexToRgba, rgbaToHex: rgbaToHex, cssColor: cssColor, clamp255: clamp255,
    // blending
    BLEND_MODES: BLEND_MODES, sepBlend: sepBlend, nonSepBlend: nonSepBlend, isNonSep: isNonSep,
    // buffers
    newBuf: newBuf, cloneBuf: cloneBuf, cloneCel: cloneCel, fillBuf: fillBuf, renderCel: renderCel, compositeFrame: compositeFrame,
    // paint
    paintPixel: paintPixel, blitCel: blitCel, brushOffsets: brushOffsets, stamp: stamp,
    linePixels: linePixels, drawLine: drawLine, rectPixels: rectPixels, drawRect: drawRect,
    ellipsePixels: ellipsePixels, drawEllipse: drawEllipse, floodFill: floodFill, clearRect: clearRect,
    // document
    createDoc: createDoc, cloneDoc: cloneDoc, docBytes: docBytes, layerIndex: layerIndex, getLayer: getLayer,
    getCel: getCel, ensureFullCel: ensureFullCel, cropCel: cropCel,
    addLayer: addLayer, removeLayer: removeLayer, moveLayer: moveLayer, duplicateLayer: duplicateLayer, mergeDown: mergeDown,
    addFrame: addFrame, removeFrame: removeFrame, moveFrame: moveFrame,
    flipDoc: flipDoc, resizeCanvas: resizeCanvas, scaleDoc: scaleDoc, ANCHORS: ANCHORS,
    rotateDoc: rotateDoc, cropDoc: cropDoc,
    // selections
    maskBounds: maskBounds, makeSelection: makeSelection, selectRect: selectRect, selectEllipse: selectEllipse,
    selectPolygon: selectPolygon, invertSelection: invertSelection, translateSelection: translateSelection,
    floodSelection: floodSelection,
    // history
    History: History
  };
});
