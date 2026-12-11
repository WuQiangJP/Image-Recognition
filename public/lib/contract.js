export class ContractError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ContractError';
  }
}

const FORMAT = 'image-recognition-anomaly';
const LIMITS = {
  configBytes: 64 * 1024,
  modelBytes: 256 * 1024 * 1024,
  imageBytes: 20 * 1024 * 1024,
  inputPixels: 4_194_304,
  sourcePixels: 16_777_216,
  preprocessPixels: 16_777_216,
  preprocessShortSide: 16_384,
  mapElements: 4_194_304,
  outputElements: 16_777_216
};
const NUMERIC_OUTPUT_TYPES = new Set([
  'float16', 'float32', 'float64',
  'int8', 'uint8', 'int16', 'uint16', 'int32', 'uint32', 'int64', 'uint64',
  'bool'
]);

function finiteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

export function parseModelConfig(text) {
  if (typeof text !== 'string') throw new ContractError('配置必须是文本');
  if (new TextEncoder().encode(text).length > LIMITS.configBytes) throw new ContractError('配置文件超过 64 KiB');
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ContractError('配置文件不是有效 JSON');
  }
  if (!data || data.format !== FORMAT || data.version !== 1) {
    throw new ContractError('不支持的模型配置格式或版本');
  }
  if (!Array.isArray(data.input?.shape) || data.input.shape.length !== 4) {
    throw new ContractError('input.shape 必须是四维数组');
  }
  const [batch, channels, height, width] = data.input.shape;
  if (batch !== 1 || channels !== 3) throw new ContractError('仅支持 NCHW 的 1x3 输入');
  if (!Number.isInteger(height) || !Number.isInteger(width) || height <= 0 || width <= 0) {
    throw new ContractError('输入高度和宽度必须是静态正整数');
  }
  if (height * width > LIMITS.inputPixels) {
    throw new ContractError(`输入像素超过上限 ${LIMITS.inputPixels}`);
  }
  if (typeof data.input?.name !== 'string' || !data.input.name) throw new ContractError('input.name 缺失');
  const mean = data.preprocessing?.mean;
  const std = data.preprocessing?.std;
  if (!Array.isArray(mean) || mean.length !== 3 || !mean.every(finiteNumber)) throw new ContractError('preprocessing.mean 无效');
  if (!Array.isArray(std) || std.length !== 3 || !std.every((v) => finiteNumber(v) && v !== 0)) throw new ContractError('preprocessing.std 无效');
  const resize = data.preprocessing?.resize ?? { mode: 'direct' };
  if (!resize || typeof resize !== 'object' || Array.isArray(resize)) throw new ContractError('preprocessing.resize 无效');
  if (resize.mode === 'direct') {
    if (Object.hasOwn(resize, 'shortSide')) throw new ContractError('direct 预处理不允许 shortSide');
  } else if (resize.mode === 'short-side-center-crop') {
    if (!Number.isInteger(resize.shortSide) || resize.shortSide < Math.max(height, width)) {
      throw new ContractError('short-side-center-crop 的 shortSide 必须覆盖模型输入尺寸');
    }
    if (resize.shortSide > LIMITS.preprocessShortSide) {
      throw new ContractError(`预处理短边超过上限 ${LIMITS.preprocessShortSide}`);
    }
  } else {
    throw new ContractError('不支持的 preprocessing.resize.mode');
  }
  if (typeof data.outputs?.score !== 'string' || !data.outputs.score) throw new ContractError('outputs.score 缺失');
  if (typeof data.outputs?.map !== 'string' || !data.outputs.map) throw new ContractError('outputs.map 缺失');
  if (!finiteNumber(data.threshold)) throw new ContractError('threshold 必须是有限数值');
  return {
    input: { name: data.input.name, height, width, shape: [1, 3, height, width] },
    preprocessing: {
      mean: [...mean],
      std: [...std],
      resize: resize.mode === 'direct' ? { mode: 'direct' } : { mode: 'short-side-center-crop', shortSide: resize.shortSide }
    },
    outputs: { score: data.outputs.score, map: data.outputs.map },
    threshold: data.threshold
  };
}

function isStaticPositiveShape(shape, expectedLength) {
  return Array.isArray(shape)
    && shape.length === expectedLength
    && shape.every((dimension) => Number.isSafeInteger(dimension) && dimension > 0);
}

function tensorElementCount(shape) {
  let count = 1;
  for (const dimension of shape) {
    count *= dimension;
    if (!Number.isSafeInteger(count)) return null;
  }
  return count;
}

export function validateMetadata(inputMetadata, config) {
  if (!Array.isArray(inputMetadata) || inputMetadata.length !== 1) {
    throw new ContractError('模型必须只有一个输入');
  }
  const sessionInput = inputMetadata[0];
  if (sessionInput.name !== config.input.name) throw new ContractError('模型输入名称与配置不符');
  if (sessionInput.isTensor !== true) throw new ContractError('模型输入必须是张量');
  if (sessionInput.type !== 'float32') throw new ContractError('模型输入类型必须是 float32');
  const dims = sessionInput.shape;
  if (!isStaticPositiveShape(dims, 4)) throw new ContractError('模型输入形状必须是静态四维');
  if (dims.some((dimension, index) => dimension !== config.input.shape[index])) {
    throw new ContractError(`模型输入形状 ${dims.join('x')} 与配置 ${config.input.shape.join('x')} 不符`);
  }
}

export function validateOutputMetadata(outputMetadata, config) {
  if (!Array.isArray(outputMetadata)) throw new ContractError('模型输出元数据无效');
  const score = outputMetadata.find((item) => item.name === config.outputs.score);
  if (!score) throw new ContractError('模型缺少配置的 score 输出');
  if (score.isTensor !== true || score.type !== 'float32') {
    throw new ContractError('score 输出必须是 float32 张量');
  }
  if (!Array.isArray(score.shape) || !(
    (score.shape.length === 1 && score.shape[0] === 1)
    || (score.shape.length === 2 && score.shape[0] === 1 && score.shape[1] === 1)
  )) {
    throw new ContractError('score 输出形状必须是 [1] 或 [1,1]');
  }

  const map = outputMetadata?.find((item) => item.name === config.outputs.map);
  if (!map) throw new ContractError('模型缺少配置的 map 输出');
  if (map.isTensor !== true || map.type !== 'float32') {
    throw new ContractError('map 输出必须是 float32 张量');
  }
  const mapDims = map.shape;
  const validMapShape = isStaticPositiveShape(mapDims, 3) && mapDims[0] === 1
    || isStaticPositiveShape(mapDims, 4) && mapDims[0] === 1 && mapDims[1] === 1;
  if (!validMapShape) throw new ContractError('map 输出形状必须是 [1,1,H,W] 或 [1,H,W]');
  const mapElements = tensorElementCount(mapDims);
  if (mapElements === null || mapElements > LIMITS.mapElements) {
    throw new ContractError(`异常热图元素数超过上限 ${LIMITS.mapElements}`);
  }

  let totalElements = 0;
  for (const output of outputMetadata) {
    if (output.isTensor !== true) throw new ContractError(`输出 ${output.name} 必须是张量`);
    if (!Array.isArray(output.shape) || !output.shape.every((dimension) => Number.isSafeInteger(dimension) && dimension > 0)) {
      throw new ContractError(`输出 ${output.name} 形状必须是静态正维`);
    }
    if (!NUMERIC_OUTPUT_TYPES.has(output.type)) {
      throw new ContractError(`输出 ${output.name} 必须是数值张量`);
    }
    const elements = tensorElementCount(output.shape);
    if (elements === null || totalElements + elements > LIMITS.outputElements) {
      throw new ContractError(`模型输出总元素数超过上限 ${LIMITS.outputElements}`);
    }
    totalElements += elements;
  }
}

export function parseOutputs(outputs, dimensions, config) {
  const score = outputs?.score;
  const scoreDims = dimensions?.score;
  if (!(score instanceof Float32Array)) throw new ContractError('异常分数类型无效');
  const validScoreShape = Array.isArray(scoreDims)
    && ((scoreDims.length === 1 && scoreDims[0] === 1)
      || (scoreDims.length === 2 && scoreDims[0] === 1 && scoreDims[1] === 1));
  if (!validScoreShape) throw new ContractError('异常分数形状必须是 [1] 或 [1,1]');
  if (score.length !== 1) throw new ContractError('异常分数元素数必须为 1');
  const scoreValue = Number(score[0]);
  if (!Number.isFinite(scoreValue)) throw new ContractError('异常分数包含 NaN 或 Infinity');

  const map = outputs?.map;
  if (!(map instanceof Float32Array)) throw new ContractError('异常热图类型无效');
  const mapDims = dimensions?.map;
  const validMapShape = isStaticPositiveShape(mapDims, 3) && mapDims[0] === 1
    || isStaticPositiveShape(mapDims, 4) && mapDims[0] === 1 && mapDims[1] === 1;
  if (!validMapShape) throw new ContractError('异常热图维度必须是 [1,1,H,W] 或 [1,H,W]');
  const height = mapDims[mapDims.length - 2];
  const width = mapDims[mapDims.length - 1];
  if (map.length !== tensorElementCount(mapDims)) throw new ContractError('异常热图元素数与尺寸不符');
  let maxMap = -Infinity;
  for (const value of map) {
    if (!Number.isFinite(value)) throw new ContractError('异常热图包含 NaN 或 Infinity');
    if (value > maxMap) maxMap = value;
  }
  return {
    score: scoreValue,
    maxMap,
    width,
    height,
    map,
    isAnomaly: scoreValue >= config.threshold
  };
}

export { LIMITS };