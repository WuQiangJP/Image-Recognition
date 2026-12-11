export function fitContain(sourceWidth, sourceHeight, maxWidth, maxHeight) {
  if (![sourceWidth, sourceHeight, maxWidth, maxHeight].every((v) => Number.isFinite(v) && v > 0)) {
    throw new Error('dimensions must be positive');
  }
  const scale = Math.min(maxWidth / sourceWidth, maxHeight / sourceHeight);
  return {
    width: Math.max(1, Math.round(sourceWidth * scale)),
    height: Math.max(1, Math.round(sourceHeight * scale))
  };
}

export function preprocessRgba(rgba, width, height, mean, std) {
  if (!(rgba instanceof Uint8ClampedArray)) throw new Error('RGBA buffer required');
  if (rgba.length !== width * height * 4) throw new Error('RGBA size mismatch');
  const output = new Float32Array(3 * width * height);
  const plane = width * height;
  for (let i = 0; i < plane; i += 1) {
    for (let c = 0; c < 3; c += 1) {
      const value = rgba[i * 4 + c] / 255;
      output[c * plane + i] = (value - mean[c]) / std[c];
    }
  }
  return output;
}

export function heatmapRgba(values) {
  if (!(values instanceof Float32Array)) throw new Error('anomaly map required');
  const rgba = new Uint8ClampedArray(values.length * 4);
  let max = 0;
  for (const value of values) if (Number.isFinite(value) && value > max) max = value;
  for (let i = 0; i < values.length; i += 1) {
    const t = max > 0 ? Math.max(0, Math.min(1, values[i] / max)) : 0;
    if (t <= 0) continue;
    const r = Math.round(255 * Math.min(1, Math.max(0, 1.5 - Math.abs(4 * t - 3))));
    const g = Math.round(255 * Math.min(1, Math.max(0, 1.5 - Math.abs(4 * t - 2))));
    const b = Math.round(255 * Math.min(1, Math.max(0, 1.5 - Math.abs(4 * t - 1))));
    rgba[i * 4] = r;
    rgba[i * 4 + 1] = g;
    rgba[i * 4 + 2] = b;
    rgba[i * 4 + 3] = Math.round(255 * Math.pow(t, 0.7));
  }
  return rgba;
}