import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdir, open, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const root = resolve(import.meta.dirname, '..');
const fixtures = join(root, 'tests', 'fixtures');
const config = join(fixtures, 'tiny-anomaly.json');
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

async function loadModel(page, model = tinyModel) {
  await page.setInputFiles('#model-input', model);
  await page.setInputFiles('#config-input', config);
  await page.waitForFunction(() => globalThis.__IR_TEST__?.ready, null, { timeout: 30_000 });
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

  await t.test('invalid image keeps the model ready for an immediate retry', async (t) => {
    const { page, errors } = await openPage(t);
    await loadModel(page);
    await page.setInputFiles('#image-input', invalidImage);
    const message = await waitForError(page);
    assert.match(message, /decode|解码/);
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
