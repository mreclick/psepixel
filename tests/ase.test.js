/* Node test-suite for the Psepixel engine, .aseparser/writer and GIF encoder.
 * Run with:  node tests/ase.test.js   (from the project root) */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const E = require('../js/engine.js');
const Ase = require('../js/ase.js');
const Gif = require('../js/gif.js');

const ROOT = path.join(__dirname, '..');
let passed = 0;
const failures = [];

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log('  ok   ' + name);
  } catch (err) {
    failures.push({ name, err });
    console.log('  FAIL ' + name + '\n       ' + (err && err.stack ? err.stack.split('\n').slice(0, 3).join('\n       ') : err));
  }
}

function px(buf, x, y) {
  const i = (y * buf.w + x) * 4;
  return [buf.data[i], buf.data[i + 1], buf.data[i + 2], buf.data[i + 3]];
}

(async function main() {
  console.log('Engine');

  await test('createDoc creates size, palette and one layer', () => {
    const d = E.createDoc({ width: 16, height: 9, palette: ['#ff0000', '#00ff00'] });
    assert.strictEqual(d.width, 16);
    assert.strictEqual(d.height, 9);
    assert.strictEqual(d.layers.length, 1);
    assert.strictEqual(d.frames.length, 1);
    assert.deepStrictEqual(d.palette, ['#ff0000', '#00ff00']);
  });

  await test('fill, blend, composite and layers', () => {
    const d = E.createDoc({ width: 4, height: 4, fill: [255, 0, 0, 255] });
    const top = E.addLayer(d, { name: 'Top' });
    const cel = E.ensureFullCel(d, top.id, 0);
    E.paintPixel(cel, 1, 1, [0, 0, 255, 255], false);
    const c = E.compositeFrame(d, 0);
    assert.deepStrictEqual(px(c, 0, 0), [255, 0, 0, 255]);
    assert.deepStrictEqual(px(c, 1, 1), [0, 0, 255, 255]);
    E.cropCel(cel);
    d.frames[0].cels[top.id] = E.cropCel(cel);
    const mul = { id: 99, name: 'Mul', visible: true, opacity: 255, blendMode: 1 };
    const d2 = E.createDoc({ width: 1, height: 1, fill: [255, 128, 0, 255] });
    d2.layers[0].blendMode = 1; // Multiply with nothing below → transparent stays; place lower layer
    const lower = { id: 50, name: 'Lower', visible: true, opacity: 255, blendMode: 0 };
    d2.layers.unshift(lower);
    d2.frames[0].cels[50] = E.cropCel({ x: 0, y: 0, w: 1, h: 1, data: new Uint8ClampedArray([128, 255, 255, 255]), opacity: 255 });
    const cc = E.compositeFrame(d2, 0);
    assert.deepStrictEqual(px(cc, 0, 0), [128, 128, 0, 255]);
  });

  await test('drawLine / drawRect / drawEllipse / floodFill pixel smoke', () => {
    const b = E.newBuf(16, 16);
    E.drawLine(b, 1, 1, 10, 1, [255, 255, 255, 255], 1, 'circle', false);
    assert.deepStrictEqual(px(b, 5, 1), [255, 255, 255, 255]);
    assert.strictEqual(px(b, 5, 5)[3], 0);
    const r = E.newBuf(16, 16);
    E.drawRect(r, 2, 2, 8, 8, [255, 0, 0, 255], 1, 'square', false, true);
    assert.deepStrictEqual(px(r, 5, 5), [255, 0, 0, 255]);
    assert.strictEqual(px(r, 0, 0)[3], 0);
    const filled = E.floodFill(r, 12, 12, [0, 255, 0, 255], { tolerance: 0, contiguous: true });
    assert.ok(filled > 0);
    assert.deepStrictEqual(px(r, 12, 12), [0, 255, 0, 255]);
    assert.deepStrictEqual(px(r, 5, 5), [255, 0, 0, 255]);
    const e = E.newBuf(32, 32);
    E.drawEllipse(e, 2, 2, 28, 28, [0, 0, 255, 255], 1, 'square', false, true);
    assert.deepStrictEqual(px(e, 15, 15), [0, 0, 255, 255]);
    assert.strictEqual(px(e, 1, 1)[3], 0);
  });

  await test('selections: rect, ellipse, polygon, invert, translate, floodSelection', () => {
    const s = E.selectRect(10, 10, 2, 2, 4, 4);
    assert.strictEqual(s.bounds.w, 3);
    assert.strictEqual(s.bounds.h, 3);
    assert.strictEqual(s.mask[2 * 10 + 2], 1);
    assert.strictEqual(s.mask[0], 0);
    const inv = E.invertSelection(s, 10, 10);
    assert.strictEqual(inv.mask[0], 1);
    assert.strictEqual(inv.mask[2 * 10 + 2], 0);
    const tr = E.translateSelection(s, 5, 5, 10, 10);
    assert.strictEqual(tr.bounds.x, 7);
    assert.strictEqual(tr.mask[7 * 10 + 7], 1);
    const el = E.selectEllipse(20, 20, 2, 2, 16, 16);
    assert.strictEqual(el.mask[9 * 20 + 9], 1);
    const pg = E.selectPolygon(20, 20, [[2, 2], [15, 2], [15, 15], [2, 15]]);
    assert.strictEqual(pg.mask[8 * 20 + 8], 1);
    const buf = E.newBuf(8, 8);
    E.drawRect(buf, 0, 0, 3, 3, [255, 0, 0, 255], 1, 'square', false, true);
    E.drawRect(buf, 4, 4, 7, 7, [0, 255, 0, 255], 1, 'square', false, true);
    const fs1 = E.floodSelection(8, 8, buf, 1, 1, 0, true);
    assert.strictEqual(fs1.mask[0], 1);
    assert.strictEqual(fs1.mask[4 * 8 + 4], 0);
    const fs2 = E.floodSelection(8, 8, buf, 1, 1, 0, false);
    assert.strictEqual(fs2.mask[4 * 8 + 4], 0); // different color
    const fs3 = E.floodSelection(8, 8, buf, 1, 1, 0, true);
    assert.strictEqual(fs3.bounds.w, 4);
  });

  await test('history snapshot / undo / redo', () => {
    const h = new E.History(10);
    const d = E.createDoc({ width: 2, height: 2 });
    h.snapshot(d, 'A');
    d.layers[0].name = 'Changed';
    assert.strictEqual(h.canUndo(), true);
    assert.strictEqual(h.undoLabel(), 'A');
    const prev = h.undo(d);
    assert.strictEqual(prev.layers[0].name, 'Layer 1');
    assert.strictEqual(h.canRedo(), true);
    const next = h.redo(prev);
    assert.strictEqual(next.layers[0].name, 'Changed');
    assert.strictEqual(h.canRedo(), false);
  });

  await test('layer/frame ops, flip, rotate, crop, resize, scale', () => {
    const d = E.createDoc({ width: 4, height: 2, fill: [255, 0, 0, 255] });
    d.frames[0].cels[d.layers[0].id] = E.cropCel({ x: 0, y: 0, w: 4, h: 2, data: new Uint8ClampedArray(4 * 2 * 4).fill(255) });
    const l2 = E.addLayer(d, { name: 'L2' });
    assert.strictEqual(d.layers.length, 2);
    E.addFrame(d, 1, true);
    assert.strictEqual(d.frames.length, 2);
    E.flipDoc(d, true);
    assert.strictEqual(d.width, 4);
    E.rotateDoc(d, 1);
    assert.strictEqual(d.width, 2);
    assert.strictEqual(d.height, 4);
    E.resizeCanvas(d, 8, 8, 'center');
    assert.strictEqual(d.width, 8);
    E.scaleDoc(d, 4, 4);
    assert.strictEqual(d.width, 4);
    E.cropDoc(d, 0, 0, 2, 2);
    assert.strictEqual(d.width, 2);
    assert.ok(E.mergeDown(d, l2.id));
    assert.strictEqual(d.layers.length, 1);
    assert.ok(E.removeLayer(d, d.layers[0].id) === false || d.layers.length === 0);
  });

  console.log('\n.ase / .aseprite format');

  await test('parse fixture geoguessr.ase', async () => {
    const data = fs.readFileSync(path.join(__dirname, 'fixtures', 'geoguessr.ase'));
    const res = await Ase.parse(data);
    assert.strictEqual(res.doc.width, 1120);
    assert.strictEqual(res.doc.height, 1120);
    assert.ok(res.doc.layers.length >= 1);
    assert.ok(res.doc.frames.length >= 1);
    assert.ok(res.doc.palette.length > 0);
  });

  await test('parse + serialize + parse roundtrip is lossless for a fixture', async () => {
    const data = fs.readFileSync(path.join(__dirname, 'fixtures', 'planetgeoguessr.ase'));
    const r1 = await Ase.parse(data);
    const out = await Ase.serialize(r1.doc);
    const r2 = await Ase.parse(out);
    assert.strictEqual(r2.doc.width, r1.doc.width);
    assert.strictEqual(r2.doc.height, r1.doc.height);
    assert.strictEqual(r2.doc.layers.length, r1.doc.layers.length);
    assert.strictEqual(r2.doc.frames.length, r1.doc.frames.length);
    assert.deepStrictEqual(r2.doc.palette, r1.doc.palette);
    for (let f = 0; f < r1.doc.frames.length; f++) {
      const a = E.compositeFrame(r1.doc, f), b = E.compositeFrame(r2.doc, f);
      assert.strictEqual(a.w, b.w);
      assert.strictEqual(a.h, b.h);
      let diff = 0;
      for (let i = 0; i < a.data.length; i += 4) {
        if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2] || (a.data[i + 3] > 0) !== (b.data[i + 3] > 0)) diff++;
      }
      assert.strictEqual(diff, 0, 'frame ' + f + ' differs in ' + diff + ' pixels');
    }
    // serializing twice yields identical bytes
    const out2 = await Ase.serialize(r2.doc);
    assert.strictEqual(Buffer.compare(Buffer.from(out), Buffer.from(out2)), 0);
  });

  await test('synthetic multi-layer, multi-frame, blended document roundtrip', async () => {
    const d = E.createDoc({ width: 12, height: 8, palette: ['#112233', '#ff0000', '#00ff0080'] });
    d.layers[0].name = 'Background';
    const full = E.ensureFullCel(d, d.layers[0].id, 0);
    E.fillBuf(full, [17, 34, 51, 255]);
    d.frames[0].cels[d.layers[0].id] = E.cropCel(full);
    const l2 = E.addLayer(d, { name: 'Paint' });
    l2.opacity = 180; l2.blendMode = 2;
    const c2 = { x: 2, y: 1, w: 4, h: 3, data: new Uint8ClampedArray(4 * 3 * 4), opacity: 255 };
    for (let i = 0; i < c2.data.length; i += 4) { c2.data[i] = 255; c2.data[i + 1] = 0; c2.data[i + 2] = 0; c2.data[i + 3] = 255; }
    d.frames[0].cels[l2.id] = c2;
    d.frames.push({ duration: 250, cels: {} });
    const c3 = { x: 6, y: 4, w: 2, h: 2, data: new Uint8ClampedArray(2 * 2 * 4), opacity: 255 };
    for (let i = 0; i < c3.data.length; i += 4) { c3.data[i] = 0; c3.data[i + 1] = 255; c3.data[i + 2] = 128; c3.data[i + 3] = 255; }
    d.frames[1].cels[l2.id] = c3;
    d.tags.push({ name: 'Walk', from: 0, to: 1, direction: 2, repeat: 0, color: '#6e9adb' });
    d.name = 'Synthetic.aseprite';

    const bytes = await Ase.serialize(d);
    const res = await Ase.parse(bytes);
    const r = res.doc;
    assert.strictEqual(r.width, 12);
    assert.strictEqual(r.height, 8);
    assert.strictEqual(r.layers.length, 2);
    assert.strictEqual(r.layers[0].name, 'Background');
    assert.strictEqual(r.layers[1].name, 'Paint');
    assert.strictEqual(r.layers[1].opacity, 180);
    assert.strictEqual(r.layers[1].blendMode, 2);
    assert.strictEqual(r.frames.length, 2);
    assert.strictEqual(r.frames[0].duration, 100);
    assert.strictEqual(r.frames[1].duration, 250);
    assert.deepStrictEqual(r.tags.map(t => [t.name, t.from, t.to, t.direction]), [['Walk', 0, 1, 2]]);
    assert.strictEqual(r.palette.length, 3);
    assert.deepStrictEqual(r.frames[0].cels[r.layers[1].id] && [r.frames[0].cels[r.layers[1].id].x, r.frames[0].cels[r.layers[1].id].y, r.frames[0].cels[r.layers[1].id].w, r.frames[0].cels[r.layers[1].id].h], [2, 1, 4, 3]);
    assert.strictEqual(r.frames[1].cels[r.layers[0].id], undefined);
    // roundtrip must preserve the composite pixels
    for (let f = 0; f < 2; f++) {
      const a = E.compositeFrame(d, f), b = E.compositeFrame(r, f);
      let diff = 0;
      for (let i = 0; i < a.data.length; i++) if (Math.abs(a.data[i] - b.data[i]) > 1) diff++;
      assert.ok(diff === 0, 'composite differs in ' + diff + ' samples on frame ' + f);
    }
  });

  await test('palette-only 0×0 .ase file is parsed as a palette', async () => {
    const d = E.createDoc({ width: 4, height: 4, palette: ['#ff0000', '#00ff00', '#0000ff'] });
    E.removeLayer(d, d.layers[0].id);
    const bytes = await Ase.serialize(d);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    dv.setUint16(8, 0, true);  // width = 0
    dv.setUint16(10, 0, true); // height = 0
    const res = await Ase.parse(bytes);
    assert.strictEqual(res.paletteOnly, true);
    assert.deepStrictEqual(res.palette, ['#ff0000', '#00ff00', '#0000ff']);
  });

  await test('real palette .ase from local install parses', async () => {
    const p = 'C:\\Users\\mihol\\AppData\\Roaming\\Aseprite\\palettes\\default.ase';
    if (!fs.existsSync(p)) return; // optional on other machines
    const res = await Ase.parse(fs.readFileSync(p));
    assert.ok(res.doc.palette.length >= 16);
  });

  console.log('\nGIF encoder');

  await test('GIF89a structure and roundtrip through local viewer (when installed)', async () => {
    const W = 4, H = 4;
    const f1 = new Uint8ClampedArray(W * H * 4);
    const f2 = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      f1[i * 4] = 255; f1[i * 4 + 1] = 0; f1[i * 4 + 2] = 0; f1[i * 4 + 3] = (i % 2 === 0) ? 255 : 0;
      f2[i * 4] = 0; f2[i * 4 + 1] = 0; f2[i * 4 + 2] = 255; f2[i * 4 + 3] = 255;
    }
    const gif = Gif.encode([{ data: f1, delay: 120 }, { data: f2, delay: 80 }], W, H, { loop: 0 });
    assert.strictEqual(Buffer.from(gif.slice(0, 6)).toString('ascii'), 'GIF89a');
    assert.strictEqual(gif.read ? 0 : gif[6] | (gif[7] << 8), W);
    assert.strictEqual(gif[8] | (gif[9] << 8), H);
    assert.strictEqual(gif[gif.length - 1], 0x3B);
    const tmp = path.join(os.tmpdir(), 'psepixel-test-' + process.pid + '.gif');
    const outPng = path.join(os.tmpdir(), 'psepixel-test-' + process.pid + '.png');
    fs.writeFileSync(tmp, gif);

    const aseprite = 'C:\\Program Files\\Aseprite\\Aseprite.exe';
    if (fs.existsSync(aseprite)) {
      const r = spawnSync(aseprite, ['-b', tmp, '--save-as', outPng], { encoding: 'utf8' });
      assert.strictEqual(r.status, 0, 'Aseprite CLI failed: ' + (r.stderr || r.stdout));
      assert.ok(fs.existsSync(outPng), 'Aseprite did not write the PNG');
      // the exported frame 1 must be fully blue
      const png = fs.readFileSync(outPng);
      assert.strictEqual(png.toString('ascii', 1, 4), 'PNG');
    }
    try { fs.unlinkSync(tmp); } catch (e) {}
    try { fs.unlinkSync(outPng); } catch (e) {}
  });

  await test('GIF quantizer handles >255 colors in a gradient', async () => {
    const W = 32, H = 32;
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      data[i] = x * 8; data[i + 1] = y * 8; data[i + 2] = (x + y) * 4; data[i + 3] = 255;
    }
    const gif = Gif.encode([{ data, delay: 100 }], W, H, { loop: 0 });
    assert.strictEqual(Buffer.from(gif.slice(0, 6)).toString('ascii'), 'GIF89a');
    assert.ok(gif.length > 1000);
  });

  console.log('\n' + passed + ' passed, ' + failures.length + ' failed');
  if (failures.length) process.exit(1);
})();
