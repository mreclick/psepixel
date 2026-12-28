/* Pseprite — independently written .ase / .aseprite reader & writer.
 * Implements the publicly documented .aseprite / .ase file format specification:
 *   - RGBA (32bpp), Grayscale (16bpp) and Indexed (8bpp) cels
 *   - raw, linked and zlib-compressed cels
 *   - layer chunks (name, visibility, opacity, blend mode), palette chunks
 *     (new + both old formats), tags chunk, frame durations
 *   - tilemap layers/cels, slices and user data are skipped (not supported by the editor)
 * Uses standard CompressionStream/DecompressionStream('deflate'|'inflate') — available in
 * modern browsers and Node 18+. Works in browser (window.AseFormat) and Node (module.exports). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AseFormat = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAGIC = 0xA5E0;
  const FRAME_MAGIC = 0xF1FA;
  const CHUNK = {
    OLD_PALETTE_4: 0x0004,
    OLD_PALETTE_11: 0x0011,
    LAYER: 0x2004,
    CEL: 0x2005,
    CEL_EXTRA: 0x2006,
    COLOR_PROFILE: 0x2007,
    EXTERNAL_FILES: 0x2008,
    MASK: 0x2016,
    PATH: 0x2017,
    TAGS: 0x2018,
    PALETTE: 0x2019,
    USER_DATA: 0x2020,
    SLICE: 0x2022,
    TILESET: 0x2023
  };
  const BLEND_MODES = ['Normal', 'Multiply', 'Screen', 'Overlay', 'Darken', 'Lighten', 'Color Dodge', 'Color Burn',
    'Hard Light', 'Soft Light', 'Difference', 'Exclusion', 'Hue', 'Saturation', 'Color', 'Luminosity', 'Addition', 'Subtract', 'Divide'];

  const td = new TextDecoder('utf-8');
  const te = new TextEncoder();

  /* ----------------------------- streams ----------------------------- */

  async function streamThrough(bytes, transform) {
    if (typeof CompressionStream === 'undefined' || typeof DecompressionStream === 'undefined') {
      throw new Error('This browser does not support CompressionStream/DecompressionStream (needs Chrome 80+, Firefox 113+, Safari 16.4+)');
    }
    const stream = new Blob([bytes]).stream().pipeThrough(transform);
    const ab = await new Response(stream).arrayBuffer();
    return new Uint8Array(ab);
  }
  function inflate(bytes) { return streamThrough(bytes, new DecompressionStream('deflate')); }
  function deflate(bytes) { return streamThrough(bytes, new CompressionStream('deflate')); }

  /* ----------------------------- helpers ----------------------------- */

  function Writer() { this.buf = new Uint8Array(1024); this.len = 0; this.dv = new DataView(this.buf.buffer); }
  Writer.prototype._need = function (n) {
    if (this.len + n <= this.buf.length) return;
    let cap = this.buf.length * 2;
    while (cap < this.len + n) cap *= 2;
    const nb = new Uint8Array(cap);
    nb.set(this.buf.subarray(0, this.len));
    this.buf = nb; this.dv = new DataView(nb.buffer);
  };
  Writer.prototype.u8 = function (v) { this._need(1); this.buf[this.len++] = v & 255; };
  Writer.prototype.u16 = function (v) { this._need(2); this.dv.setUint16(this.len, v & 0xFFFF, true); this.len += 2; };
  Writer.prototype.i16 = function (v) { this._need(2); this.dv.setInt16(this.len, v, true); this.len += 2; };
  Writer.prototype.u32 = function (v) { this._need(4); this.dv.setUint32(this.len, v >>> 0, true); this.len += 4; };
  Writer.prototype.bytes = function (arr) { this._need(arr.length); this.buf.set(arr, this.len); this.len += arr.length; };
  Writer.prototype.zeros = function (n) { this._need(n); this.buf.fill(0, this.len, this.len + n); this.len += n; };
  Writer.prototype.string = function (s) {
    const b = te.encode(String(s == null ? '' : s));
    this.u16(b.length); this.bytes(b);
  };
  Writer.prototype.patchU32 = function (pos, v) { this.dv.setUint32(pos, v >>> 0, true); };
  Writer.prototype.result = function () { return this.buf.slice(0, this.len); };

  function readString(dv, u8, state, end) {
    if (state.pos + 2 > end) return '';
    const len = dv.getUint16(state.pos, true); state.pos += 2;
    if (state.pos + len > end) { state.pos = end; return ''; }
    const s = td.decode(u8.subarray(state.pos, state.pos + len));
    state.pos += len;
    return s;
  }

  function bytesToHex(r, g, b, a) {
    const p = (v) => (v & 255).toString(16).padStart(2, '0');
    return '#' + p(r) + p(g) + p(b) + ((a == null || a >= 255) ? '' : p(a));
  }

  /* ----------------------------- parser ----------------------------- */

  /**
   * Parses an .ase/.aseprite file.
   * @param {ArrayBuffer|Uint8Array} input
   * @returns {Promise<{doc: object, warnings: string[]}>} doc is compatible with Engine's document model.
   */
  async function parse(input) {
    const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    if (u8.length < 128) throw new Error('File is too small to be a valid sprite file');
    if (dv.getUint16(4, true) !== MAGIC) throw new Error('Not a valid .aseprite/.ase file (bad magic number)');

    const fileSize = dv.getUint32(0, true);
    const frameCount = dv.getUint16(6, true);
    const width = dv.getUint16(8, true);
    const height = dv.getUint16(10, true);
    const colorDepth = dv.getUint16(12, true);
    const headerFlags = dv.getUint32(14, true);
    const speed = dv.getUint16(18, true);
    const transparentIndex = u8[28];
    // Palette-only .ase files have a 0×0 canvas.
    const paletteOnly = !width || !height;
    if (![8, 16, 32].includes(colorDepth)) throw new Error('Unsupported color depth: ' + colorDepth);
    const bpp = colorDepth / 8;

    const warnings = [];
    const doc = {
      name: 'Sprite', width, height, fps: 10,
      layers: [], frames: [], palette: [], paletteName: '', tags: [], nextLayerId: 1
    };
    let nextId = 1;
    const layerMap = [];        // layer chunk index -> layer object (null for groups)
    const rawFrames = [];       // raw cels per frame
    let newPalette = null;      // [{r,g,b,a}]
    let oldPalette = null;
    let oldPalette63 = null;
    let seenNewPalette = false;
    let pos = 128;

    for (let fi = 0; fi < frameCount; fi++) {
      if (pos + 16 > u8.length) { warnings.push('Unexpected end of file at frame ' + fi); break; }
      const frameStart = pos;
      const frameBytes = dv.getUint32(pos, true);
      const fmagic = dv.getUint16(pos + 4, true);
      const oldChunks = dv.getUint16(pos + 6, true);
      let duration = dv.getUint16(pos + 8, true);
      const newChunks = dv.getUint32(pos + 12, true);
      if (fmagic !== FRAME_MAGIC) throw new Error('Invalid frame magic at frame ' + fi);
      if (!duration) duration = speed || 100;
      const frameEnd = Math.min(u8.length, frameStart + (frameBytes || (u8.length - frameStart)));
      pos += 16;
      const rawCels = [];
      const unlimited = oldChunks === 0xFFFF;
      const chunkCount = newChunks || oldChunks;
      let ci = 0;
      while (pos + 6 <= frameEnd && (unlimited || ci < chunkCount)) {
        const chunkSize = dv.getUint32(pos, true);
        const chunkType = dv.getUint16(pos + 4, true);
        const dataStart = pos + 6;
        let chunkEnd = pos + chunkSize;
        if (chunkSize < 6 || chunkEnd > u8.length) { warnings.push('Bad chunk size at frame ' + fi); break; }
        ci++;
        const st = { pos: dataStart };

        switch (chunkType) {
          case CHUNK.LAYER: {
            const flags = dv.getUint16(st.pos, true); st.pos += 2;
            const type = dv.getUint16(st.pos, true); st.pos += 2;
            st.pos += 2; // child level
            st.pos += 4; // default width/height
            const blendMode = dv.getUint16(st.pos, true); st.pos += 2;
            const opacity = u8[st.pos]; st.pos += 1;
            st.pos += 3;
            const name = readString(dv, u8, st, chunkEnd);
            const isGroup = type === 1, isTilemap = type === 2;
            let layer = null;
            if (isGroup) {
              layerMap.push(null);
            } else {
              layer = {
                id: nextId++, name: name || ('Layer ' + (doc.layers.length + 1)),
                visible: !!(flags & 1), opacity: opacity, blendMode: blendMode,
                isBackground: !!(flags & 8), isTilemap: isTilemap
              };
              doc.layers.push(layer);
              layerMap.push(layer);
              if (isTilemap) warnings.push('Tilemap layer "' + layer.name + '" is shown as an empty layer (tilemaps are not supported)');
            }
            break;
          }
          case CHUNK.CEL: {
            const layerIndex = dv.getUint16(st.pos, true); st.pos += 2;
            const x = dv.getInt16(st.pos, true); st.pos += 2;
            const y = dv.getInt16(st.pos, true); st.pos += 2;
            const opacity = u8[st.pos]; st.pos += 1;
            const celType = dv.getUint16(st.pos, true); st.pos += 2;
            const zIndex = dv.getInt16(st.pos, true); st.pos += 2;
            st.pos += 5;
            const layer = layerMap[layerIndex];
            if (celType === 1) {
              const linkedFrame = dv.getUint16(st.pos, true);
              if (layer) rawCels.push({ layerId: layer.id, opacity, celType: 1, linkedFrame });
            } else if (celType === 0 || celType === 2) {
              const w = dv.getUint16(st.pos, true); st.pos += 2;
              const h = dv.getUint16(st.pos, true); st.pos += 2;
              let data;
              if (celType === 0) {
                data = u8.subarray(st.pos, st.pos + w * h * bpp);
              } else {
                data = await inflate(u8.subarray(st.pos, chunkEnd));
              }
              if (layer && !layer.isTilemap) {
                rawCels.push({ layerId: layer.id, x, y, w, h, opacity, celType: 2, zIndex, compressed: data });
              }
            } else if (celType === 3) {
              // tilemap cel — unsupported, ignored
            } else {
              warnings.push('Unknown cel type ' + celType + ' skipped');
            }
            break;
          }
          case CHUNK.PALETTE: {
            let newSize = dv.getUint32(st.pos, true); st.pos += 4;
            const first = dv.getUint32(st.pos, true); st.pos += 4;
            const last = dv.getUint32(st.pos, true); st.pos += 4;
            st.pos += 8;
            if (!newPalette || newPalette.length < newSize) {
              const np = newPalette ? newPalette.slice() : [];
              while (np.length < Math.max(newSize, last + 1)) np.push({ r: 0, g: 0, b: 0, a: 255 });
              newPalette = np;
            }
            for (let i = first; i <= last && st.pos + 6 <= chunkEnd; i++) {
              const eflags = dv.getUint16(st.pos, true); st.pos += 2;
              const r = u8[st.pos], g = u8[st.pos + 1], b = u8[st.pos + 2], a = u8[st.pos + 3];
              st.pos += 4;
              if (eflags & 1) readString(dv, u8, st, chunkEnd);
              if (i < newPalette.length) newPalette[i] = { r, g, b, a };
            }
            seenNewPalette = true;
            break;
          }
          case CHUNK.OLD_PALETTE_4:
          case CHUNK.OLD_PALETTE_11: {
            const packets = dv.getUint16(st.pos, true); st.pos += 2;
            const scale = chunkType === CHUNK.OLD_PALETTE_11 ? 255 / 63 : 1;
            const pal = [];
            let idx = 0;
            for (let p = 0; p < packets && st.pos + 2 <= chunkEnd; p++) {
              const skip = u8[st.pos]; const count = u8[st.pos + 1] || 256; st.pos += 2;
              idx += skip;
              for (let k = 0; k < count && st.pos + 3 <= chunkEnd; k++, idx++) {
                pal[idx] = { r: Math.round(u8[st.pos] * scale), g: Math.round(u8[st.pos + 1] * scale), b: Math.round(u8[st.pos + 2] * scale), a: 255 };
                st.pos += 3;
              }
            }
            if (chunkType === CHUNK.OLD_PALETTE_4) oldPalette = pal; else oldPalette63 = pal;
            break;
          }
          case CHUNK.TAGS: {
            const count = dv.getUint16(st.pos, true); st.pos += 2;
            st.pos += 8;
            for (let t = 0; t < count && st.pos + 17 <= chunkEnd; t++) {
              const from = dv.getUint16(st.pos, true); st.pos += 2;
              const to = dv.getUint16(st.pos, true); st.pos += 2;
              const dir = u8[st.pos]; st.pos += 1;
              const repeat = dv.getUint16(st.pos, true); st.pos += 2;
              st.pos += 6;
              const r = u8[st.pos], g = u8[st.pos + 1], b = u8[st.pos + 2];
              st.pos += 4;
              const name = readString(dv, u8, st, chunkEnd);
              doc.tags.push({ name: name || ('Tag ' + (t + 1)), from: from, to: to, direction: dir, repeat: repeat, color: bytesToHex(r, g, b, 255) });
            }
            break;
          }
          default:
            // CEL_EXTRA, COLOR_PROFILE, EXTERNAL_FILES, MASK, PATH, USER_DATA, SLICE, TILESET, unknown: skipped safely
            break;
        }
        if (chunkEnd <= pos) break;
        pos = chunkEnd;
      }
      rawFrames.push({ duration, rawCels });
      pos = Math.max(pos, frameEnd);
    }

    // Palette
    if (seenNewPalette && newPalette) {
      doc.palette = newPalette.map(c => bytesToHex(c.r, c.g, c.b, c.a));
    } else if (oldPalette && oldPalette.length) {
      doc.palette = oldPalette.map(c => bytesToHex(c.r, c.g, c.b, c.a));
    } else if (oldPalette63 && oldPalette63.length) {
      doc.palette = oldPalette63.map(c => bytesToHex(c.r, c.g, c.b, c.a));
    }
    if (!doc.palette.length) doc.palette = [];

    // Frames + cels
    doc.frames = rawFrames.map(rf => ({ duration: rf.duration, cels: {} }));
    const pendingLinked = [];
    for (let fi = 0; fi < rawFrames.length; fi++) {
      for (const rc of rawFrames[fi].rawCels) {
        if (rc.celType === 1) { pendingLinked.push({ fi, rc }); continue; }
        const cel = convertCel(rc, colorDepth, doc.palette, transparentIndex, layerMap, doc.layers);
        if (cel) doc.frames[fi].cels[rc.layerId] = cel;
      }
    }
    // resolve linked cels (a few passes for chains)
    for (let pass = 0; pass < 4 && pendingLinked.length; pass++) {
      for (let i = pendingLinked.length - 1; i >= 0; i--) {
        const { fi, rc } = pendingLinked[i];
        const srcFrame = doc.frames[rc.linkedFrame];
        const src = srcFrame && srcFrame.cels[rc.layerId];
        if (src) {
          doc.frames[fi].cels[rc.layerId] = { x: src.x, y: src.y, w: src.w, h: src.h, data: new Uint8ClampedArray(src.data), opacity: rc.opacity == null ? src.opacity : rc.opacity };
          pendingLinked.splice(i, 1);
        }
      }
    }
    if (pendingLinked.length) warnings.push(pendingLinked.length + ' linked cels could not be resolved');

    if (paletteOnly) {
      return { doc: doc, warnings: warnings, paletteOnly: true, palette: doc.palette.slice() };
    }

    const finalFrameCount = doc.frames.length;
    if (!finalFrameCount) { doc.frames = [{ duration: speed || 100, cels: {} }]; }
    let d0 = doc.frames[0].duration || speed || 100;
    doc.fps = Math.max(1, Math.round(1000 / (d0 || 100))) || 10;
    doc.nextLayerId = nextId;
    if (!doc.layers.length) {
      doc.layers.push({ id: doc.nextLayerId++, name: 'Layer 1', visible: true, opacity: 255, blendMode: 0 });
    }
    if (headerFlags & 1) { /* opacity valid — already read */ }
    if (fileSize && Math.abs(fileSize - u8.length) > 0) { /* some files have trailing data; ignore */ }
    return { doc, warnings };
  }

  function convertCel(rc, colorDepth, palette, transparentIndex, layerMap, layers) {
    const w = rc.w, h = rc.h;
    if (!w || !h) return null;
    const raw = rc.compressed;
    const data = new Uint8ClampedArray(w * h * 4);
    const layer = layers.find(l => l.id === rc.layerId);
    if (colorDepth === 32) {
      if (raw.length < w * h * 4) return null;
      data.set(raw.subarray(0, w * h * 4));
    } else if (colorDepth === 16) {
      for (let i = 0, n = w * h; i < n; i++) {
        const v = raw[i * 2], a = raw[i * 2 + 1];
        data[i * 4] = v; data[i * 4 + 1] = v; data[i * 4 + 2] = v; data[i * 4 + 3] = a;
      }
    } else if (colorDepth === 8) {
      for (let i = 0, n = w * h; i < n; i++) {
        const idx = raw[i];
        const transparent = idx === transparentIndex && !(layer && layer.isBackground);
        if (transparent) continue;
        const c = hexToRgb(palette[idx] || '#000000');
        data[i * 4] = c[0]; data[i * 4 + 1] = c[1]; data[i * 4 + 2] = c[2]; data[i * 4 + 3] = c[3];
      }
    }
    return { x: rc.x, y: rc.y, w, h, data, opacity: rc.opacity == null ? 255 : rc.opacity };
  }

  function hexToRgb(hex) {
    let h = String(hex).replace('#', '');
    if (h.length === 6) h += 'ff';
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), parseInt(h.slice(6, 8), 16)];
  }

  /* ----------------------------- writer ----------------------------- */

  function layerChunk(layer) {
    const w = new Writer();
    let flags = 1 | 2; // visible + editable
    if (layer.isBackground) flags |= 8;
    w.u16(flags);
    w.u16(0);          // normal (image) layer
    w.u16(0);          // child level
    w.u16(0); w.u16(0); // default width/height
    w.u16(layer.blendMode || 0);
    w.u8(layer.opacity == null ? 255 : layer.opacity);
    w.zeros(3);
    w.string(layer.name || 'Layer');
    return w.result();
  }

  async function celChunk(layerIndex, cel) {
    const w = new Writer();
    w.u16(layerIndex);
    w.i16(cel.x); w.i16(cel.y);
    w.u8(cel.opacity == null ? 255 : cel.opacity);
    w.u16(2); // compressed image
    w.i16(0); // z-index
    w.zeros(5);
    w.u16(cel.w); w.u16(cel.h);
    const compressed = await deflate(new Uint8Array(cel.data.buffer, cel.data.byteOffset, cel.w * cel.h * 4));
    w.bytes(compressed);
    return w.result();
  }

  function paletteChunk(palette) {
    const w = new Writer();
    w.u32(palette.length); w.u32(0); w.u32(Math.max(0, palette.length - 1));
    w.zeros(8);
    for (const hex of palette) {
      const c = hexToRgb(hex);
      w.u16(0); w.u8(c[0]); w.u8(c[1]); w.u8(c[2]); w.u8(c[3]);
    }
    return w.result();
  }

  function tagsChunk(tags) {
    const w = new Writer();
    w.u16(tags.length);
    w.zeros(8);
    for (const t of tags) {
      w.u16(t.from || 0); w.u16(t.to || 0);
      w.u8(t.direction || 0);
      w.u16(t.repeat || 0);
      w.zeros(6);
      const c = hexToRgb(t.color || '#000000');
      w.u8(c[0]); w.u8(c[1]); w.u8(c[2]);
      w.u8(0);
      w.string(t.name || 'Tag');
    }
    return w.result();
  }

  function chunkBytes(type, data) {
    const out = new Uint8Array(6 + data.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, 6 + data.length, true);
    dv.setUint16(4, type, true);
    out.set(data, 6);
    return out;
  }

  /**
   * Serializes an Engine document into .aseprite bytes.
   * @param {object} doc
   * @returns {Promise<Uint8Array>}
   */
  async function serialize(doc) {
    const W = doc.width, H = doc.height;
    const layerChunks = doc.layers.map(l => chunkBytes(CHUNK.LAYER, layerChunk(l)));
    const extraChunks = [];
    if (doc.palette && doc.palette.length) extraChunks.push(chunkBytes(CHUNK.PALETTE, paletteChunk(doc.palette)));
    if (doc.tags && doc.tags.length) extraChunks.push(chunkBytes(CHUNK.TAGS, tagsChunk(doc.tags)));

    const frames = [];
    let totalSize = 128;
    for (let fi = 0; fi < doc.frames.length; fi++) {
      const frame = doc.frames[fi];
      const chunks = [];
      if (fi === 0) { for (const c of layerChunks) chunks.push(c); for (const c of extraChunks) chunks.push(c); }
      for (let li = 0; li < doc.layers.length; li++) {
        const cel = frame.cels[doc.layers[li].id];
        if (!cel) continue;
        chunks.push(chunkBytes(CHUNK.CEL, await celChunk(li, cel)));
      }
      let payload = 0;
      for (const c of chunks) payload += c.length;
      const frameBytes = 16 + payload;
      const fw = new Writer();
      fw.u32(frameBytes);
      fw.u16(FRAME_MAGIC);
      fw.u16(chunks.length > 0xFFFF ? 0xFFFF : chunks.length);
      fw.u16(Math.max(0, Math.min(0xFFFF, Math.round(frame.duration || 100))));
      fw.zeros(2);
      fw.u32(chunks.length);
      for (const c of chunks) fw.bytes(c);
      frames.push(fw.result());
      totalSize += frameBytes;
    }

    const hw = new Writer();
    hw.u32(totalSize);
    hw.u16(MAGIC);
    hw.u16(doc.frames.length);
    hw.u16(W); hw.u16(H);
    hw.u16(32);              // RGBA
    hw.u32(1);               // flags: layer opacity is valid
    hw.u16(Math.max(0, Math.min(0xFFFF, Math.round(doc.frames[0].duration || 100)))); // deprecated speed
    hw.u32(0); hw.u32(0);
    hw.u8(0);                // transparent palette index
    hw.zeros(3);
    hw.u16(doc.palette ? doc.palette.length : 0);
    hw.u8(1); hw.u8(1);      // pixel ratio 1:1
    hw.i16(0); hw.i16(0);
    hw.u16(16); hw.u16(16);  // default grid 16x16
    hw.zeros(84);

    const out = new Uint8Array(totalSize);
    out.set(hw.result(), 0);
    let off = 128;
    for (const f of frames) { out.set(f, off); off += f.length; }
    return out;
  }

  return {
    MAGIC, FRAME_MAGIC, CHUNK, BLEND_MODES,
    parse, serialize, inflate, deflate
  };
});
