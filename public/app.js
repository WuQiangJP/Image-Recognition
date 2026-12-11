import { LIMITS, parseModelConfig } from './lib/contract.js';

const $ = (id) => document.getElementById(id);
const modelInput = $('model-input');
const configInput = $('config-input');
const imageInput = $('image-input');
const imageDrop = $('image-drop');
const modelStatus = $('model-status');
const inferStatus = $('infer-status');
const errorBox = $('error');
const progress = $('progress');
const results = $('results');
const canvas = $('result-canvas');
const ctx = canvas.getContext('2d');

let worker = null;
let config = null;
let ready = false;
let busy = false;
let loading = false;
let loadGeneration = 0;
let timeoutId = null;
let currentModelName = '';
let currentImageFile = null;

function syncInputs() {
  modelInput.disabled = loading || busy;
  configInput.disabled = loading || busy;
  imageInput.disabled = busy || !ready;
  imageDrop.dataset.disabled = String(busy || !ready);
}

function setStatus(element, text, state) {
  element.textContent = text;
  element.dataset.state = state;
}

function showError(message, { fatal = true } = {}) {
  errorBox.textContent = message;
  errorBox.hidden = false;
  if (fatal) setStatus(inferStatus, '检测失败', 'error');
  results.hidden = true;
}

function clearError() {
  errorBox.hidden = true;
  errorBox.textContent = '';
}

function setBusy(value, label = '处理中') {
  busy = value;
  progress.hidden = !busy;
  syncInputs();
  if (busy) setStatus(inferStatus, label, 'working');
}

function setLoading(value) {
  loading = value;
  syncInputs();
}

function stopWorker() {
  if (worker) worker.terminate();
  worker = null;
  ready = false;
  currentImageFile = null;
  if (timeoutId) clearTimeout(timeoutId);
  timeoutId = null;
}

function armTimeout(ms, message) {
  if (timeoutId) clearTimeout(timeoutId);
  timeoutId = setTimeout(() => {
    timeoutId = null;
    stopWorker();
    setLoading(false);
    setBusy(false);
    showError(message);
    setStatus(modelStatus, '需重新加载模型', 'error');
  }, ms);
}

function ensureWorker() {
  if (worker) return worker;
  const instance = new Worker('./assets/inference.worker.js', { type: 'module' });
  worker = instance;
  instance.addEventListener('message', async (event) => {
    if (worker !== instance) return;
    const data = event.data || {};
    if (data.type === 'ready') {
      if (timeoutId) clearTimeout(timeoutId);
      timeoutId = null;
      ready = true;
      setLoading(false);
      setStatus(modelStatus, '模型已就绪', 'ready');
      setStatus(inferStatus, '等待图片', 'idle');
    } else if (data.type === 'result') {
      if (timeoutId) clearTimeout(timeoutId);
      timeoutId = null;
      try {
        if (!currentImageFile) throw new Error('待检图片状态已失效');
        await renderResult(currentImageFile, data);
        results.hidden = false;
        setStatus(inferStatus, '检测完成', 'ready');
      } catch (error) {
        showError(`结果绘制失败：${error instanceof Error ? error.message : String(error)}`);
      } finally {
        setBusy(false);
      }
    } else if (data.type === 'error') {
      if (timeoutId) clearTimeout(timeoutId);
      timeoutId = null;
      const imageProcessingFailed = data.code === 'image-decode' || data.code === 'image-preprocess';
      if (!imageProcessingFailed) {
        ready = false;
        setStatus(modelStatus, '模型不可用', 'error');
      }
      setLoading(false);
      setBusy(false);
      showError(`无法处理：${data.message}`);
    }
  });
  instance.addEventListener('error', (event) => {
    if (worker !== instance) return;
    stopWorker();
    setLoading(false);
    setBusy(false);
    setStatus(modelStatus, '运行时失败', 'error');
    showError(`推理运行时失败：${event.message || '无法加载本地运行时'}`);
  });
  return instance;
}

async function readFile(file, limit, label) {
  if (file.size > limit) throw new Error(`${label}超过 ${Math.round(limit / 1024 / 1024)} MiB`);
  const buffer = await file.arrayBuffer();
  if (buffer.byteLength > limit) throw new Error(`${label}超过大小限制`);
  return buffer;
}

async function loadSelection() {
  const modelFile = modelInput.files[0];
  const configFile = configInput.files[0];
  const generation = ++loadGeneration;
  stopWorker();
  results.hidden = true;
  clearError();
  if (!modelFile || !configFile) {
    config = null;
    currentModelName = '';
    setLoading(false);
    syncInputs();
    setStatus(modelStatus, '等待模型和配置', 'idle');
    setStatus(inferStatus, '等待模型', 'idle');
    return;
  }
  setLoading(true);
  setStatus(modelStatus, '正在加载模型', 'working');
  setStatus(inferStatus, '等待模型', 'idle');
  try {
    if (!modelFile.name.toLowerCase().endsWith('.onnx')) throw new Error('模型文件必须是 .onnx');
    if (!configFile.name.toLowerCase().endsWith('.json')) throw new Error('配置必须是 .json');
    if (configFile.size > LIMITS.configBytes) throw new Error('配置超过 64 KiB');
    const configText = await configFile.text();
    if (generation !== loadGeneration) return;
    const parsedConfig = parseModelConfig(configText);
    const modelBuffer = await readFile(modelFile, LIMITS.modelBytes, '模型');
    if (generation !== loadGeneration) return;
    config = parsedConfig;
    currentModelName = modelFile.name;
    const instance = ensureWorker();
    armTimeout(120_000, '模型加载超时，请检查模型大小与浏览器性能');
    instance.postMessage({ type: 'load', modelBuffer, configText }, [modelBuffer]);
    $('threshold').textContent = Number(config.threshold).toFixed(4);
  } catch (error) {
    if (generation !== loadGeneration) return;
    stopWorker();
    setLoading(false);
    setStatus(modelStatus, '加载失败', 'error');
    showError(error instanceof Error ? error.message : String(error));
  }
}

async function runInference(file) {
  if (!ready || !config || !worker) return;
  const generation = loadGeneration;
  const instance = worker;
  clearError();
  results.hidden = true;
  setBusy(true, '正在推理');
  try {
    if (file.size > LIMITS.imageBytes) throw new Error('图片超过 20 MiB');
    const buffer = await readFile(file, LIMITS.imageBytes, '图片');
    if (generation !== loadGeneration || worker !== instance || !ready) {
      setBusy(false);
      return;
    }
    currentImageFile = file;
    armTimeout(180_000, '推理超时，已终止当前任务；模型需要重新加载');
    instance.postMessage({
      type: 'infer',
      imageBuffer: buffer,
      mimeType: file.type || 'application/octet-stream'
    }, [buffer]);
  } catch (error) {
    if (generation !== loadGeneration) return;
    setBusy(false);
    showError(error instanceof Error ? error.message : String(error));
  }
}

async function renderResult(file, data) {
  const bitmap = await createImageBitmap(file);
  try {
    const width = Math.min(900, bitmap.width);
    const height = Math.max(1, Math.round(bitmap.height * (width / bitmap.width)));
    canvas.width = width;
    canvas.height = height;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    const heat = new OffscreenCanvas(data.width, data.height);
    const hctx = heat.getContext('2d');
    hctx.putImageData(new ImageData(data.heat, data.width, data.height), 0, 0);
    ctx.save();
    ctx.globalAlpha = 0.66;
    ctx.drawImage(heat, 0, 0, width, height);
    ctx.restore();
    $('score').textContent = Number(data.score).toFixed(4);
    $('map-max').textContent = Number(data.maxMap).toFixed(4);
    $('elapsed').textContent = `${Math.round(data.elapsedMs)} ms`;
    const verdict = $('verdict');
    verdict.textContent = data.isAnomaly ? '异常' : '正常';
    verdict.dataset.state = data.isAnomaly ? 'anomaly' : 'normal';
  } finally {
    bitmap.close();
  }
}

modelInput.addEventListener('change', () => {
  $('model-name').textContent = modelInput.files[0]?.name || '未选择文件';
  loadSelection();
});
configInput.addEventListener('change', () => {
  $('config-name').textContent = configInput.files[0]?.name || '未选择文件';
  loadSelection();
});
imageInput.addEventListener('change', () => {
  const file = imageInput.files[0];
  if (file) runInference(file);
});

window.addEventListener('beforeunload', () => stopWorker());

Object.defineProperty(globalThis, '__IR_TEST__', {
  value: Object.freeze({
    get ready() { return ready; },
    get modelName() { return currentModelName; }
  })
});