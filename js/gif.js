/* Psepixel — animated GIF encoder (GIF89a).
 * - exact palette when the animation uses <= 255 colors, median-cut quantization otherwise
 * - 1-bit transparency, per-frame delays, infinite looping
 * No dependencies. Browser: window.GifEncoder; Node: module.exports. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GifEncoder = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ------------------------- median-cut quantizer ------------------------- */

  function quantize(hist, maxColors) {
    // hist: Map<rgbInt, count>
    const entries = [];
    for (const [rgb, count] of hist) entries.push({ rgb, count, r: (rgb >> 16) & 255, g: (rgb >> 8) & 255, b: rgb & 255 });
    if (entries.length <= maxColors) return entries.map(e => [e.r, e.g, e.b]);

    function makeBox(list) {
      let rmin = 255, rmax = 0, gmin = 255, gmax = 0, bmin = 255, bmax = 0, count = 0;
      for (const c of list) {
        if (c.r < rmin) rmin = c.r; if (c.r > rmax) rmax = c.r;
        if (c.g < gmin) gmin = c.g; if (c.g > gmax) gmax = c.g;
        if (c.b < bmin) bmin = c.b; if (c.b > bmax) bmax = c.b;
        count += c.count;
      }
      const dr = rmax - rmin, dg = gmax - gmin, db = bmax - bmin;
      const range = Math.max(dr, dg, db);
      return { list, count, range, axis: dr >= dg && dr >= db ? 'r' : dg >= db ? 'g' : 'b' };
    }

    let boxes = [makeBox(entries)];
    while (boxes.length < maxColors) {
      // pick box with largest (range * sqrt(count)) among splittable boxes
      let best = -1, bestScore = -1;
      for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i];
        if (b.range === 0 || b.list.length < 2) continue;
        const score = b.range * Math.sqrt(b.count);
        if (score > bestScore) { bestScore = score; best = i; }
      }
      if (best < 0) break;
      const box = boxes[best];
      const axis = box.axis;
      const sorted = box.list.slice().sort((a, b) => a[axis] - b[axis]);
      // split at the median pixel count, keeping at least one color per side
      let acc = 0, cut = 0;
      const half = box.count / 2;
      for (let i = 0; i < sorted.length - 1; i++) {
        acc += sorted[i].count;
        cut = i + 1;
        if (acc >= half) break;
      }
      if (cut <= 0) cut = 1; if (cut >= sorted.length) cut = sorted.length - 1;
      boxes.splice(best, 1, makeBox(sorted.slice(0, cut)), makeBox(sorted.slice(cut)));
    }
    return boxes.map(b => {
      let r = 0, g = 0, bl = 0, n = 0;
      for (const c of b.list) { r += c.r * c.count; g += c.g * c.count; bl += c.b * c.count; n += c.count; }
      return [Math.round(r / n), Math.round(g / n), Math.round(bl / n)];
    });
  }

  /* ------------------------------- LZW ------------------------------- */

  function lzwEncode(indices, minCodeSize) {
    const clearCode = 1 << minCodeSize, eoiCode = clearCode + 1;
    const out = [];
    let bitBuf = 0, bitCount = 0;
    function emit(code, size) {
      bitBuf |= code << bitCount;
      bitCount += size;
      while (bitCount >= 8) { out.push(bitBuf & 255); bitBuf >>>= 8; bitCount -= 8; }
    }
    let codeSize = minCodeSize + 1;
    let nextCode = eoiCode + 1;
    let dict = new Map();
    emit(clearCode, codeSize);
    if (!indices.length) { emit(eoiCode, codeSize); }
    else {
      let prefix = indices[0];
      for (let i = 1; i < indices.length; i++) {
        const k = indices[i];
        const key = (prefix << 8) | k;
        const found = dict.get(key);
        if (found !== undefined) { prefix = found; continue; }
        emit(prefix, codeSize);
        if (nextCode < 4096) {
          dict.set(key, nextCode++);
          if (nextCode === (1 << codeSize) && codeSize < 12) codeSize++;
        } else {
          emit(clearCode, codeSize);
          dict = new Map();
          nextCode = eoiCode + 1;
          codeSize = minCodeSize + 1;
        }
        prefix = k;
      }
      emit(prefix, codeSize);
      emit(eoiCode, codeSize);
    }
    if (bitCount > 0) out.push(bitBuf & 255);
    return out;
  }

  function subBlocks(bytes) {
    const out = [];
    for (let i = 0; i < bytes.length; i += 255) {
      const n = Math.min(255, bytes.length - i);
      out.push(n);
      for (let j = 0; j < n; j++) out.push(bytes[i + j]);
    }
    out.push(0);
    return out;
  }

  /* ------------------------------ encoder ------------------------------ */

  /**
   * @param {Array<{data: Uint8ClampedArray, delay: number}>} frames RGBA pixels of equal size, delay in ms
   * @param {number} width
   * @param {number} height
   * @param {{loop?: number, maxColors?: number}} [opts] loop count (0 = forever)
   * @returns {Uint8Array} GIF89a file bytes
   */
  function encode(frames, width, height, opts) {
    opts = opts || {};
    const W = width, H = height, npix = W * H;
    const loop = opts.loop == null ? 0 : opts.loop;
    let hasTransparency = false;
    const hist = new Map();
    for (const f of frames) {
      const d = f.data;
      for (let i = 0; i < npix; i++) {
        const a = d[i * 4 + 3];
        if (a < 128) { hasTransparency = true; continue; }
        const rgb = (d[i * 4] << 16) | (d[i * 4 + 1] << 8) | d[i * 4 + 2];
        hist.set(rgb, (hist.get(rgb) || 0) + 1);
      }
    }
    const maxColors = Math.min(opts.maxColors || 255, 255);
    const palette = hist.size ? quantize(hist, maxColors) : [];
    if (!palette.length) palette.push([0, 0, 0]);
    const exact = palette.length >= hist.size;
    const transIndex = hasTransparency ? palette.length : -1;
    const tableSize = 256;

    // exact color -> index lookup
    const exactMap = new Map();
    if (exact) {
      // Rebuild histogram order-consistent mapping: match palette entries to source colors.
      const remaining = new Map(hist); // rgb -> count
      for (let pi = 0; pi < palette.length; pi++) {
        const [r, g, b] = palette[pi];
        const rgb = (r << 16) | (g << 8) | b;
        if (remaining.has(rgb)) { exactMap.set(rgb, pi); remaining.delete(rgb); }
      }
      // Fallback for any collision of averaged identical colors: nearest search (cached)
    }
    const nearestCache = new Map();
    function nearest(rgb) {
      let idx = nearestCache.get(rgb);
      if (idx !== undefined) return idx;
      const r = (rgb >> 16) & 255, g = (rgb >> 8) & 255, b = rgb & 255;
      let best = 0, bestD = Infinity;
      for (let i = 0; i < palette.length; i++) {
        const p = palette[i];
        const dr = p[0] - r, dg = p[1] - g, db = p[2] - b;
        const d = dr * dr * 3 + dg * dg * 4 + db * db * 2;
        if (d < bestD) { bestD = d; best = i; if (d === 0) break; }
      }
      nearestCache.set(rgb, best);
      return best;
    }

    // header + logical screen descriptor
    const out = [];
    function push(s) { for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i)); }
    function u16(v) { out.push(v & 255, (v >> 8) & 255); }
    push('GIF89a');
    u16(W); u16(H);
    out.push(0xF7, 0, 0); // global color table, 256 entries, 8-bit color resolution
    for (let i = 0; i < tableSize; i++) {
      const c = palette[i] || [0, 0, 0];
      out.push(c[0], c[1], c[2]);
    }
    if (loop >= 0) {
      out.push(0x21, 0xFF, 0x0B); push('NETSCAPE2.0');
      out.push(0x03, 0x01); u16(loop); out.push(0x00);
    }

    const indices = new Uint8Array(npix);
    for (const f of frames) {
      const d = f.data;
      for (let i = 0; i < npix; i++) {
        if (d[i * 4 + 3] < 128) { indices[i] = transIndex >= 0 ? transIndex : 0; continue; }
        const rgb = (d[i * 4] << 16) | (d[i * 4 + 1] << 8) | d[i * 4 + 2];
        let pi = exact ? exactMap.get(rgb) : undefined;
        if (pi === undefined) pi = nearest(rgb);
        indices[i] = pi;
      }
      const delay = Math.max(2, Math.round((f.delay == null ? 100 : f.delay) / 10));
      // Graphic control extension
      out.push(0x21, 0xF9, 0x04);
      out.push(0x08 | (hasTransparency ? 0x01 : 0)); // disposal = restore to background, transparency flag
      u16(delay);
      out.push(hasTransparency ? transIndex : 0, 0x00);
      // Image descriptor
      out.push(0x2C);
      u16(0); u16(0); u16(W); u16(H);
      out.push(0x00);
      // LZW image data
      out.push(8);
      const lzw = lzwEncode(indices, 8);
      const blocks = subBlocks(lzw);
      for (let i = 0; i < blocks.length; i++) out.push(blocks[i]);
    }
    out.push(0x3B);
    return new Uint8Array(out);
  }

  return { encode, lzwEncode, quantize };
});
