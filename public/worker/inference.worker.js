import * as ort from 'onnxruntime-web/wasm';
import { ContractError, LIMITS, parseModelConfig, parseOutputs, validateMetadata, validateOutputMetadata } from '../lib/contract.js';
import { preprocessRgba, heatmapRgba, planResize, readImageDimensions } from '../lib/image.js';

ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = new URL('../vendor/ort/', self.location.href).href;

let session = null;
let config = null;

class TaskError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'TaskError';
    this.code = code;
  }
}

function fail(message, code = 'worker') {
  self.postMessage({ type: 'error', code, message });
}

async function loadModel(modelBuffer, configText) {
  if (!(modelBuffer instanceof ArrayBuffer)) throw new ContractError('模型数据无效');
  if (modelBuffer.byteLength > LIMITS.modelBytes) throw new ContractError('模型超过 256 MiB');
  config = parseModelConfig(configText);
  const bytes = new Uint8Array(modelBuffer);
  if (bytes.length < 8) throw new ContractError('模型文件过小或格式无效');
  session = await ort.InferenceSession.create(bytes, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all'
  });
  validateMetadata(session.inputMetadata, config);
  validateOutputMetadata(session.outputMetadata, config);
  if (!session.outputNames.includes(config.outputs.score) || !session.outputNames.includes(config.outputs.map)) {
    throw new ContractError('模型输出名称与配置不符');
  }
  self.postMessage({
    type: 'ready',
    inputName: config.input.name,
    size: [config.input.height, config.input.width],
    outputs: session.outputNames
  });
}

async function infer(imageBuffer, mimeType) {
  const startedAt = performance.now();
  if (!session || !config) throw new ContractError('模型尚未加载');
  const blob = new Blob([imageBuffer], { type: mimeType });
  const { width, height } = config.input;
  let sourceSize;
  try {
    sourceSize = readImageDimensions(imageBuffer);
  } catch {
    throw new TaskError('图片格式不支持或文件头无效，请选择 PNG、JPEG、WebP 或 GIF', 'image-decode');
  }
  if (sourceSize.width * sourceSize.height > LIMITS.sourcePixels) {
    throw new TaskError(`图片像素超过上限 ${LIMITS.sourcePixels}`, 'image-preprocess');
  }

  const resize = config.preprocessing.resize;
  let bitmap = null;
  let drawSource;
  let plan;
  if (resize.mode === 'direct') {
    try {
      bitmap = await createImageBitmap(blob, {
        resizeWidth: width,
        resizeHeight: height,
        resizeQuality: 'high'
      });
    } catch {
      throw new TaskError('图片无法解码，请选择有效图片', 'image-decode');
    }
    drawSource = bitmap;
    plan = { cropX: 0, cropY: 0, cropWidth: width, cropHeight: height };
  } else {
    try {
      plan = planResize(sourceSize.width, sourceSize.height, width, height, resize, LIMITS.preprocessPixels);
    } catch {
      throw new TaskError('图片尺寸无法应用配置的预处理，或中间图像超过像素上限', 'image-preprocess');
    }
    let source;
    try {
      source = await createImageBitmap(blob);
    } catch {
      throw new TaskError('图片无法解码，请选择有效图片', 'image-decode');
    }
    try {
      if (source.width !== sourceSize.width || source.height !== sourceSize.height) {
        throw new TaskError('图片尺寸与文件头不一致，请选择有效图片', 'image-decode');
      }
      try {
        const resized = new OffscreenCanvas(plan.resizeWidth, plan.resizeHeight);
        const resizedContext = resized.getContext('2d');
        if (!resizedContext) throw new Error('2D context unavailable');
        resizedContext.imageSmoothingEnabled = true;
        resizedContext.imageSmoothingQuality = 'high';
        resizedContext.drawImage(source, 0, 0, plan.resizeWidth, plan.resizeHeight);
        drawSource = resized;
      } catch {
        throw new TaskError('图片预处理失败，请检查图片尺寸或更换图片', 'image-preprocess');
      }
    } finally {
      source.close();
    }
  }
  try {
    let pixels;
    try {
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('2D context unavailable');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(drawSource, plan.cropX, plan.cropY, plan.cropWidth, plan.cropHeight, 0, 0, width, height);
      pixels = ctx.getImageData(0, 0, width, height).data;
    } catch {
      throw new TaskError('图片预处理失败，请检查图片尺寸或更换图片', 'image-preprocess');
    }
    const tensor = preprocessRgba(pixels, width, height, config.preprocessing.mean, config.preprocessing.std);
    const feeds = { [config.input.name]: new ort.Tensor('float32', tensor, config.input.shape) };
    const results = await session.run(feeds, [config.outputs.score, config.outputs.map]);
    const scoreTensor = results[config.outputs.score];
    const mapTensor = results[config.outputs.map];
    if (!scoreTensor || !mapTensor) throw new ContractError('模型输出缺失');
    const parsed = parseOutputs(
      { score: scoreTensor.data, map: mapTensor.data },
      { score: scoreTensor.dims, map: mapTensor.dims },
      config
    );
    const heat = heatmapRgba(parsed.map);
    self.postMessage({
      type: 'result',
      score: parsed.score,
      maxMap: parsed.maxMap,
      width: parsed.width,
      height: parsed.height,
      isAnomaly: parsed.isAnomaly,
      heat,
      elapsedMs: performance.now() - startedAt
    }, [heat.buffer]);
  } finally {
    bitmap?.close();
  }
}

self.onmessage = async (event) => {
  const { type } = event.data || {};
  try {
    if (type === 'load') {
      await loadModel(event.data.modelBuffer, event.data.configText);
    } else if (type === 'infer') {
      await infer(event.data.imageBuffer, event.data.mimeType);
    } else {
      throw new ContractError('未知 Worker 指令');
    }
  } catch (error) {
    const code = error instanceof TaskError ? error.code : type === 'load' ? 'model-load' : 'inference';
    fail(error instanceof Error ? `${error.name}: ${error.message}` : String(error), code);
  }
};