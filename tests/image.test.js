import test from 'node:test';
import assert from 'node:assert/strict';
import { fitContain, preprocessRgba, heatmapRgba } from '../public/lib/image.js';

test('fitContain preserves aspect ratio and bounds', () => {
  assert.deepEqual(fitContain(400, 200, 100, 100), { width: 100, height: 50 });
  assert.deepEqual(fitContain(200, 400, 100, 100), { width: 50, height: 100 });
});

test('fitContain handles invalid dimensions', () => {
  assert.throws(() => fitContain(0, 100, 100, 100), /positive/);
});

test('preprocessRgba normalizes NCHW RGB', () => {
  const rgba = Uint8ClampedArray.from([255, 128, 0, 255]);
  const out = preprocessRgba(rgba, 1, 1, [0, 0, 0], [1, 1, 1]);
  assert.equal(out.length, 3);
  assert.equal(out[0], 1);
  assert.ok(Math.abs(out[1] - 128 / 255) < 1e-6);
  assert.equal(out[2], 0);
});

test('preprocessRgba applies channel mean and standard deviation', () => {
  const out = preprocessRgba(Uint8ClampedArray.from([255, 255, 255, 255]), 1, 1, [1, 1, 1], [2, 2, 2]);
  assert.equal(out[0], 0);
});

test('heatmapRgba writes a full RGBA buffer and clamps values', () => {
  const rgba = heatmapRgba(Float32Array.from([-1, 0, 0.5, 2]));
  assert.equal(rgba.length, 16);
  assert.deepEqual(Array.from(rgba.slice(0, 4)), [0, 0, 0, 0]);
  assert.equal(rgba[15], 255);
});

test('heatmapRgba marks high values stronger than low values', () => {
  const rgba = heatmapRgba(Float32Array.from([0.01, 1]));
  assert.ok(rgba[3] < rgba[7]);
});