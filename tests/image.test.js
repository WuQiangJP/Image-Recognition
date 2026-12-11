import test from 'node:test';
import assert from 'node:assert/strict';
import { fitContain, planResize, preprocessRgba, heatmapRgba, readImageDimensions } from '../public/lib/image.js';

function pngHeader(width, height) {
  const bytes = new Uint8Array(24);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  bytes.set([73, 72, 68, 82], 12);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  return bytes;
}

test('readImageDimensions reads PNG, GIF, JPEG and WebP headers', () => {
  assert.deepEqual(readImageDimensions(pngHeader(900, 600)), { width: 900, height: 600 });

  const gif = new Uint8Array([71, 73, 70, 56, 57, 97, 44, 1, 2, 0]);
  assert.deepEqual(readImageDimensions(gif), { width: 300, height: 2 });

  const jpeg = new Uint8Array([255, 216, 255, 192, 0, 17, 8, 1, 44, 2, 128, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 217]);
  assert.deepEqual(readImageDimensions(jpeg), { width: 640, height: 300 });

  const webp = new Uint8Array(30);
  webp.set([82, 73, 70, 70], 0);
  webp.set([87, 69, 66, 80], 8);
  webp.set([86, 80, 56, 88], 12);
  webp.set([10, 0, 0, 0], 16);
  webp.set([0, 0, 0, 0, 0x83, 0x03, 0x00, 0x57, 0x02, 0x00], 20);
  assert.deepEqual(readImageDimensions(webp), { width: 900, height: 600 });
});

test('readImageDimensions applies EXIF orientation to JPEG dimensions', () => {
  const exif = Buffer.alloc(32);
  exif.write('Exif\0\0', 0, 'ascii');
  exif.write('II', 6, 'ascii');
  exif.writeUInt16LE(42, 8);
  exif.writeUInt32LE(8, 10);
  exif.writeUInt16LE(1, 14);
  exif.writeUInt16LE(0x0112, 16);
  exif.writeUInt16LE(3, 18);
  exif.writeUInt32LE(1, 20);
  exif.writeUInt16LE(6, 24);
  const jpeg = Buffer.concat([
    Buffer.from([255, 216, 255, 225, 0, 34]),
    exif,
    Buffer.from([255, 192, 0, 17, 8, 1, 44, 2, 128, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 217])
  ]);
  assert.deepEqual(readImageDimensions(jpeg), { width: 300, height: 640 });
});

test('readImageDimensions rejects unsupported or truncated headers', () => {
  assert.throws(() => readImageDimensions(new Uint8Array([1, 2, 3])), /format|header|格式|文件头/);
  const badPng = pngHeader(10, 10);
  badPng[0] = 0;
  assert.throws(() => readImageDimensions(badPng), /format|header|格式|文件头/);
  assert.throws(() => readImageDimensions(pngHeader(10, 10).slice(0, 20)), /truncated|header|截断|文件头/);
});

test('fitContain preserves aspect ratio and bounds', () => {
  assert.deepEqual(fitContain(400, 200, 100, 100), { width: 100, height: 50 });
  assert.deepEqual(fitContain(200, 400, 100, 100), { width: 50, height: 100 });
});

test('planResize maps direct preprocessing to the model input size', () => {
  assert.deepEqual(planResize(900, 600, 224, 224, { mode: 'direct' }), {
    resizeWidth: 224,
    resizeHeight: 224,
    cropX: 0,
    cropY: 0,
    cropWidth: 224,
    cropHeight: 224
  });
});

test('planResize preserves aspect ratio before center cropping', () => {
  assert.deepEqual(planResize(900, 900, 224, 224, { mode: 'short-side-center-crop', shortSide: 256 }), {
    resizeWidth: 256,
    resizeHeight: 256,
    cropX: 16,
    cropY: 16,
    cropWidth: 224,
    cropHeight: 224
  });
  assert.deepEqual(planResize(900, 600, 224, 224, { mode: 'short-side-center-crop', shortSide: 256 }), {
    resizeWidth: 384,
    resizeHeight: 256,
    cropX: 80,
    cropY: 16,
    cropWidth: 224,
    cropHeight: 224
  });
  assert.deepEqual(planResize(900, 600, 224, 224, { mode: 'short-side-center-crop', shortSide: 255 }), {
    resizeWidth: 383,
    resizeHeight: 255,
    cropX: 80,
    cropY: 16,
    cropWidth: 224,
    cropHeight: 224
  });
});

test('planResize rejects invalid dimensions and oversized intermediates', () => {
  assert.throws(() => planResize(0, 10, 8, 8, { mode: 'direct' }), /positive|尺寸/);
  assert.throws(() => planResize(10, 10, 8, 8, { mode: 'unknown' }), /resize|预处理/);
  assert.throws(() => planResize(10, 10, 8, 8, { mode: 'short-side-center-crop', shortSide: 7 }), /cover|覆盖|尺寸/);
  assert.throws(() => planResize(900, 600, 224, 224, { mode: 'short-side-center-crop', shortSide: 256 }, 1000), /pixel|像素|上限/);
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