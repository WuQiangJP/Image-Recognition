import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseModelConfig,
  validateMetadata,
  validateOutputMetadata,
  parseOutputs,
  ContractError
} from '../public/lib/contract.js';

const base = {
  format: 'image-recognition-anomaly',
  version: 1,
  input: { name: 'image', shape: [1, 3, 8, 8] },
  preprocessing: {
    mean: [0.485, 0.456, 0.406],
    std: [0.229, 0.224, 0.225]
  },
  outputs: { score: 'anomaly_score', map: 'anomaly_map' },
  threshold: 0.3
};

test('parseModelConfig accepts a valid static RGB contract', () => {
  const cfg = parseModelConfig(JSON.stringify(base));
  assert.equal(cfg.input.height, 8);
  assert.equal(cfg.input.width, 8);
  assert.equal(cfg.threshold, 0.3);
});

test('parseModelConfig defaults to direct resize when resize is omitted', () => {
  const cfg = parseModelConfig(JSON.stringify(base));
  assert.deepEqual(cfg.preprocessing.resize, { mode: 'direct' });
});

test('parseModelConfig accepts short-side-center-crop preprocessing', () => {
  const cfg = parseModelConfig(JSON.stringify({
    ...base,
    preprocessing: {
      ...base.preprocessing,
      resize: { mode: 'short-side-center-crop', shortSide: 16 }
    }
  }));
  assert.deepEqual(cfg.preprocessing.resize, { mode: 'short-side-center-crop', shortSide: 16 });
});

test('parseModelConfig rejects invalid resize preprocessing', () => {
  const invalidResizeValues = [
    { mode: 'unknown' },
    { mode: 'short-side-center-crop' },
    { mode: 'short-side-center-crop', shortSide: 0 },
    { mode: 'short-side-center-crop', shortSide: 7 },
    { mode: 'short-side-center-crop', shortSide: 16_385 }
  ];
  for (const resize of invalidResizeValues) {
    assert.throws(() => parseModelConfig(JSON.stringify({
      ...base,
      preprocessing: { ...base.preprocessing, resize }
    })), /resize|预处理|shortSide|短边/);
  }
});

test('parseModelConfig rejects an unsupported format', () => {
  assert.throws(() => parseModelConfig(JSON.stringify({ ...base, format: 'other' })), ContractError);
});

test('parseModelConfig rejects a non-finite threshold', () => {
  assert.throws(() => parseModelConfig(JSON.stringify({ ...base, threshold: 'NaN' })), /threshold/);
});

test('parseModelConfig rejects dynamic input dimensions', () => {
  assert.throws(() => parseModelConfig(JSON.stringify({ ...base, input: { ...base.input, shape: [1, 3, 'height', 'width'] } })), /static|静态/);
});

test('parseModelConfig rejects an input larger than the tensor budget', () => {
  assert.throws(
    () => parseModelConfig(JSON.stringify({ ...base, input: { ...base.input, shape: [1, 3, 2048, 2049] } })),
    /像素|尺寸/
  );
});

test('validateMetadata checks the real input name, dtype and static shape', () => {
  const cfg = parseModelConfig(JSON.stringify(base));
  validateMetadata([{ name: 'image', isTensor: true, type: 'float32', shape: [1, 3, 8, 8] }], cfg);
  assert.throws(
    () => validateMetadata([{ name: 'pixel_values', isTensor: true, type: 'float32', shape: [1, 3, 8, 8] }], cfg),
    /输入名称/
  );
  assert.throws(
    () => validateMetadata([{ name: 'image', isTensor: true, type: 'float64', shape: [1, 3, 8, 8] }], cfg),
    /float32/
  );
  assert.throws(
    () => validateMetadata([{ name: 'image', isTensor: true, type: 'float32', shape: ['batch', 3, 'height', 'width'] }], cfg),
    /静态/
  );
  assert.throws(
    () => validateMetadata([{ name: 'image', isTensor: true, type: 'float32', shape: [1, 3, 8, 7] }], cfg),
    /形状/
  );
  assert.throws(
    () => validateMetadata([
      { name: 'image', isTensor: true, type: 'float32', shape: [1, 3, 8, 8] },
      { name: 'extra', isTensor: true, type: 'float32', shape: [1, 3, 8, 8] }
    ], cfg),
    /单输入|一个输入|多个输入/
  );
  assert.throws(
    () => validateMetadata([], cfg),
    /单输入|一个输入|多个输入/
  );
});

test('validateOutputMetadata requires exact score and map ranks', () => {
  const cfg = parseModelConfig(JSON.stringify(base));
  validateOutputMetadata([
    { name: 'anomaly_score', isTensor: true, type: 'float32', shape: [1] },
    { name: 'anomaly_map', isTensor: true, type: 'float32', shape: [1, 1, 8, 8] }
  ], cfg);
  assert.throws(() => validateOutputMetadata([
    { name: 'anomaly_score', isTensor: true, type: 'float32', shape: [4] },
    { name: 'anomaly_map', isTensor: true, type: 'float32', shape: [1, 1, 8, 8] }
  ], cfg), /score|分数/);
  assert.throws(() => validateOutputMetadata([
    { name: 'anomaly_score', isTensor: true, type: 'float32', shape: [1] },
    { name: 'anomaly_map', isTensor: true, type: 'float32', shape: [1, 2, 8, 8] }
  ], cfg), /map|热图/);
});

test('validateOutputMetadata caps configured map and total output elements', () => {
  const cfg = parseModelConfig(JSON.stringify(base));
  assert.throws(() => validateOutputMetadata([
    { name: 'anomaly_score', isTensor: true, type: 'float32', shape: [1] },
    { name: 'anomaly_map', isTensor: true, type: 'float32', shape: [1, 1, 4096, 4096] }
  ], cfg), /热图.*上限|输出.*上限/);
  assert.throws(() => validateOutputMetadata([
    { name: 'anomaly_score', isTensor: true, type: 'float32', shape: [1] },
    { name: 'anomaly_map', isTensor: true, type: 'float32', shape: [1, 1, 8, 8] },
    { name: 'unused_big_output', isTensor: true, type: 'float32', shape: [1, 1, 4096, 4096] }
  ], cfg), /输出.*上限|元素/);
});

test('validateOutputMetadata rejects non-static or non-numeric extra outputs', () => {
  const cfg = parseModelConfig(JSON.stringify(base));
  assert.throws(() => validateOutputMetadata([
    { name: 'anomaly_score', isTensor: true, type: 'float32', shape: [1] },
    { name: 'anomaly_map', isTensor: true, type: 'float32', shape: [1, 1, 8, 8] },
    { name: 'pred_label', isTensor: true, type: 'int64', shape: ['N'] }
  ], cfg), /静态|形状/);
  assert.throws(() => validateOutputMetadata([
    { name: 'anomaly_score', isTensor: true, type: 'float32', shape: [1] },
    { name: 'anomaly_map', isTensor: true, type: 'float32', shape: [1, 1, 8, 8] },
    { name: 'labels', isTensor: true, type: 'string', shape: [1] }
  ], cfg), /数值|类型/);
});

test('validateOutputMetadata accepts small static extra outputs within budget', () => {
  const cfg = parseModelConfig(JSON.stringify(base));
  validateOutputMetadata([
    { name: 'anomaly_score', isTensor: true, type: 'float32', shape: [1] },
    { name: 'anomaly_map', isTensor: true, type: 'float32', shape: [1, 1, 8, 8] },
    { name: 'pred_label', isTensor: true, type: 'int64', shape: [1] }
  ], cfg);
});

test('validateOutputMetadata accepts a full-size map plus score within budget', () => {
  const cfg = parseModelConfig(JSON.stringify(base));
  validateOutputMetadata([
    { name: 'anomaly_score', isTensor: true, type: 'float32', shape: [1] },
    { name: 'anomaly_map', isTensor: true, type: 'float32', shape: [1, 1, 2048, 2048] }
  ], cfg);
});

test('parseOutputs rejects score tensors with extra values', () => {
  const cfg = parseModelConfig(JSON.stringify(base));
  assert.throws(
    () => parseOutputs(
      { score: Float32Array.from([0.1, 0.9]), map: new Float32Array(4) },
      { score: [2], map: [1, 1, 2, 2] },
      cfg
    ),
    /score|分数/
  );
});

test('parseOutputs rejects invalid map ranks', () => {
  const cfg = parseModelConfig(JSON.stringify(base));
  assert.throws(
    () => parseOutputs(
      { score: Float32Array.from([0.1]), map: new Float32Array(4) },
      { score: [1], map: [2, 2] },
      cfg
    ),
    /热图|维度/
  );
});

test('parseOutputs flattens score and map and applies the threshold', () => {
  const cfg = parseModelConfig(JSON.stringify(base));
  const map = Float32Array.from([0, 0.1, 0.2, 0.4]);
  const result = parseOutputs(
    { score: Float32Array.from([0.35]), map },
    { score: [1], map: [1, 1, 2, 2] },
    cfg
  );
  assert.equal(result.score, new Float32Array([0.35])[0]);
  assert.equal(result.width, 2);
  assert.equal(result.height, 2);
  assert.equal(result.isAnomaly, true);
  assert.equal(result.maxMap, new Float32Array([0.4])[0]);
});

test('parseOutputs carries the anomaly map into the result', () => {
  const cfg = parseModelConfig(JSON.stringify(base));
  const map = Float32Array.from([0, 0.1, 0.2, 0.4]);
  const result = parseOutputs(
    { score: Float32Array.from([0.1]), map },
    { score: [1, 1], map: [1, 2, 2] },
    cfg
  );
  assert.equal(result.map, map);
  assert.equal(result.width, 2);
});

test('parseOutputs rejects non-finite scores', () => {
  const cfg = parseModelConfig(JSON.stringify(base));
  assert.throws(() => parseOutputs(
    { score: Float32Array.from([NaN]), map: new Float32Array(4) },
    { score: [1], map: [1, 1, 2, 2] },
    cfg
  ), /NaN/);
});

test('parseOutputs rejects a flattened map size mismatch', () => {
  const cfg = parseModelConfig(JSON.stringify(base));
  assert.throws(() => parseOutputs(
    { score: Float32Array.from([0.1]), map: new Float32Array(3) },
    { score: [1], map: [1, 1, 2, 2] },
    cfg
  ), /元素数/);
});