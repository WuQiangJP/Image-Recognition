import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdir, open, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import { chromium } from 'playwright';

const root = resolve(import.meta.dirname, '..');
const fixtures = join(root, 'tests', 'fixtures');
const config = join(fixtures, 'tiny-anomaly.json');
const shortSideConfig = join(fixtures, 'tiny-anomaly-short-side.json');
const tinyModel = join(fixtures, 'tiny-anomaly.onnx');
const probeImage = join(fixtures, 'probe.png');
const invalidImage = join(fixtures, 'invalid.png');
const tempDir = join(root, '.tmp', `browser-test-${process.pid}`);

let browser;
let server;
let baseURL;

async function freePort() {
  const socket = createServer();
  await new Promise((resolveListen, reject) => {
    socket.once('error', reject);
    socket.listen(0, '127.0.0.1', resolveListen);
  });
  const port = socket.address().port;
  await new Promise((resolveClose) => socket.close(resolveClose));
  return port;
}

async function waitForServer(url) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // Server is still starting.
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
  throw new Error(`server did not become ready: ${url}`);
}

before(async () => {
  await mkdir(tempDir, { recursive: true });
  const port = await freePort();
  baseURL = `http://127.0.0.1:${port}/`;
  server = spawn(process.execPath, ['scripts/serve.mjs'], {
    cwd: root,
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  await waitForServer(baseURL);
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
  if (server && server.exitCode === null && server.signalCode === null) {
    const exited = new Promise((resolveExit) => server.once('exit', resolveExit));
    server.kill('SIGTERM');
    await Promise.race([exited, new Promise((resolveTimeout) => setTimeout(resolveTimeout, 2_000))]);
  }
  await rm(tempDir, { recursive: true, force: true });
});

async function openPage(t, { viewport } = {}) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  const requests = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.context().on('request', (request) => requests.push(request.url()));
  t.after(async () => page.close());
  await page.goto(baseURL, { waitUntil: 'networkidle' });
  return { page, errors, requests };
}

async function loadModel(page, model = tinyModel, configPath = config) {
  await page.setInputFiles('#model-input', model);
  await page.setInputFiles('#config-input', configPath);
  await page.waitForFunction(() => globalThis.__IR_TEST__?.ready, null, { timeout: 30_000 });
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const name = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, checksum]);
}

function makeBorderPng() {
  const width = 16;
  const height = 16;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < width; x += 1) {
      const offset = row + 1 + x * 4;
      const center = x >= 4 && x < 12 && y >= 4 && y < 12;
      raw[offset] = center ? 255 : 0;
      raw[offset + 1] = center ? 255 : 0;
      raw[offset + 2] = center ? 255 : 0;
      raw[offset + 3] = 255;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function makeSolidPng(width, height) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < width; x += 1) raw[row + 1 + x * 4 + 3] = 255;
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function makeDimensionOnlyPng(width, height) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(Buffer.alloc(5))),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

async function createSparseFile(path, size) {
  const handle = await open(path, 'w');
  try {
    await handle.truncate(size);
  } finally {
    await handle.close();
  }
}

async function waitForError(page) {
  await page.waitForFunction(() => !document.getElementById('error').hidden, null, { timeout: 30_000 });
  return page.locator('#error').textContent();
}

async function infer(page, image = probeImage) {
  await page.setInputFiles('#image-input', image);
  await page.waitForFunction(() => !document.getElementById('results').hidden, null, { timeout: 30_000 });
}

test('browser integration regressions', { timeout: 180_000 }, async (t) => {
  await t.test('normal local inference stays same-origin and storage-free', async (t) => {
    const { page, errors, requests } = await openPage(t);
    await loadModel(page);
    await infer(page);
    assert.equal(await page.locator('#model-status').textContent(), '模型已就绪');
    assert.equal(await page.locator('#infer-status').textContent(), '检测完成');
    assert.notEqual(await page.locator('#score').textContent(), '--');
    assert.notEqual(await page.locator('#map-max').textContent(), '--');
    assert.deepEqual(errors, []);
    assert.ok(requests.every((url) => url.startsWith(baseURL)));
    const storage = await page.evaluate(async () => ({
      cookie: document.cookie,
      local: localStorage.length,
      session: sessionStorage.length,
      databases: await indexedDB.databases(),
      caches: await caches.keys(),
      serviceWorker: Boolean(await navigator.serviceWorker?.getRegistration())
    }));
    assert.deepEqual(storage, {
      cookie: '',
      local: 0,
      session: 0,
      databases: [],
      caches: [],
      serviceWorker: false
    });
  });

  await t.test('short-side-center-crop preprocessing changes the tensor before inference', async (t) => {
    const { page, errors } = await openPage(t);
    const image = { name: 'border.png', mimeType: 'image/png', buffer: makeBorderPng() };
    await loadModel(page);
    await infer(page, image);
    const directScore = Number(await page.locator('#score').textContent());

    await loadModel(page, tinyModel, shortSideConfig);
    await infer(page, image);
    const croppedScore = Number(await page.locator('#score').textContent());
    assert.ok(croppedScore > directScore + 0.1, `expected ${croppedScore} > ${directScore} + 0.1`);
    assert.ok(croppedScore > 0.3, `expected center crop score ${croppedScore} > 0.3`);
    assert.deepEqual(errors, []);
  });

  await t.test('oversized source dimensions are rejected before decode and keep the model ready', async (t) => {
    const { page, errors } = await openPage(t);
    const image = { name: 'huge-dimensions.png', mimeType: 'image/png', buffer: makeDimensionOnlyPng(10_000, 10_000) };
    await loadModel(page, tinyModel, shortSideConfig);
    await page.setInputFiles('#image-input', image);
    const message = await waitForError(page);
    assert.match(message, /像素|pixel/);
    assert.equal(await page.evaluate(() => globalThis.__IR_TEST__.ready), true);
    await infer(page, { name: 'border.png', mimeType: 'image/png', buffer: makeBorderPng() });
    assert.equal(await page.locator('#infer-status').textContent(), '检测完成');
    assert.deepEqual(errors, []);
  });

  await t.test('preprocessing budget failure keeps the model ready for an immediate retry', async (t) => {
    const { page, errors } = await openPage(t);
    const image = { name: 'tall.png', mimeType: 'image/png', buffer: makeSolidPng(1, 100_000) };
    await loadModel(page, tinyModel, shortSideConfig);
    await page.setInputFiles('#image-input', image);
    const message = await waitForError(page);
    assert.match(message, /预处理|像素|pixel/);
    assert.equal(await page.evaluate(() => globalThis.__IR_TEST__.ready), true);
    assert.equal(await page.locator('#model-status').textContent(), '模型已就绪');
    await infer(page, { name: 'border.png', mimeType: 'image/png', buffer: makeBorderPng() });
    assert.equal(await page.locator('#infer-status').textContent(), '检测完成');
    assert.deepEqual(errors, []);
  });

  await t.test('invalid image keeps the model ready for an immediate retry', async (t) => {
    const { page, errors } = await openPage(t);
    await loadModel(page);
    await page.setInputFiles('#image-input', invalidImage);
    const message = await waitForError(page);
    assert.match(message, /decode|解码|格式|文件头/);
    assert.equal(await page.evaluate(() => globalThis.__IR_TEST__.ready), true);
    assert.equal(await page.locator('#model-status').textContent(), '模型已就绪');
    assert.equal(await page.locator('#image-input').isEnabled(), true);
    await infer(page);
    assert.equal(await page.locator('#infer-status').textContent(), '检测完成');
    assert.deepEqual(errors, []);
  });

  const rejectedModels = [
    ['extra-input.onnx', /一个输入/],
    ['huge-map-tile.onnx', /热图.*上限/],
    ['huge-extra.onnx', /输出.*上限/],
    ['dynamic-input.onnx', /静态/],
    ['oversized-score.onnx', /score|分数/],
    ['external.onnx', /external data|外部/]
  ];
  for (const [file, pattern] of rejectedModels) {
    await t.test(`rejects ${file}`, async (t) => {
      const { page, errors } = await openPage(t);
      await page.setInputFiles('#model-input', join(fixtures, 'adversarial', file));
      await page.setInputFiles('#config-input', config);
      const message = await waitForError(page);
      assert.match(message, pattern);
      assert.equal(await page.evaluate(() => globalThis.__IR_TEST__.ready), false);
      assert.deepEqual(errors, []);
    });
  }

  await t.test('accepts a model with a small extra output', async (t) => {
    const { page, errors } = await openPage(t);
    await loadModel(page, join(fixtures, 'adversarial', 'extra-output.onnx'));
    await infer(page);
    assert.equal(await page.locator('#infer-status').textContent(), '检测完成');
    assert.deepEqual(errors, []);
  });

  await t.test('rejects oversized model and image files before decoding', async (t) => {
    const { page } = await openPage(t);
    const hugeModel = join(tempDir, 'too-big.onnx');
    const hugeImage = join(tempDir, 'too-big.png');
    await createSparseFile(hugeModel, 256 * 1024 * 1024 + 1);
    await createSparseFile(hugeImage, 20 * 1024 * 1024 + 1);

    await page.setInputFiles('#model-input', hugeModel);
    await page.setInputFiles('#config-input', config);
    assert.match(await waitForError(page), /模型超过 256 MiB/);

    await loadModel(page);
    await page.setInputFiles('#image-input', hugeImage);
    assert.match(await waitForError(page), /图片超过 20 MiB/);
    assert.equal(await page.evaluate(() => globalThis.__IR_TEST__.ready), true);
  });

  await t.test('mobile layout has no horizontal overflow', async (t) => {
    const { page } = await openPage(t, { viewport: { width: 390, height: 844 } });
    await loadModel(page);
    await infer(page);
    const widths = await page.evaluate(() => ({
      client: document.documentElement.clientWidth,
      scroll: document.documentElement.scrollWidth,
      body: document.body.scrollWidth
    }));
    assert.equal(widths.client, 390);
    assert.ok(widths.scroll <= widths.client);
    assert.ok(widths.body <= widths.client);
  });
});
