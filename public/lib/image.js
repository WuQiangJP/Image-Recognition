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

export function readImageDimensions(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (offset, length) => String.fromCharCode(...bytes.subarray(offset, offset + length));
  const valid = (width, height) => {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
      throw new Error('invalid image header dimensions');
    }
    return { width, height };
  };

  if (bytes.length >= 24 && bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71 &&
      bytes[4] === 13 && bytes[5] === 10 && bytes[6] === 26 && bytes[7] === 10 && ascii(12, 4) === 'IHDR') {
    return valid(view.getUint32(16), view.getUint32(20));
  }
  if (bytes.length >= 10 && (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a')) {
    return valid(view.getUint16(6, true), view.getUint16(8, true));
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    let orientation = 1;
    while (offset < bytes.length) {
      while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
      if (offset >= bytes.length) break;
      const marker = bytes[offset++];
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (offset + 2 > bytes.length) break;
      const length = view.getUint16(offset);
      if (length < 2 || offset + length > bytes.length) break;
      const data = offset + 2;
      const end = offset + length;
      if (marker === 0xe1 && data + 6 <= end && ascii(data, 4) === 'Exif' && bytes[data + 4] === 0 && bytes[data + 5] === 0) {
        const tiff = data + 6;
        if (tiff + 8 <= end) {
          const little = bytes[tiff] === 0x49 && bytes[tiff + 1] === 0x49;
          const big = bytes[tiff] === 0x4d && bytes[tiff + 1] === 0x4d;
          const u16 = (at) => view.getUint16(at, little);
          const u32 = (at) => view.getUint32(at, little);
          if ((little || big) && u16(tiff + 2) === 42) {
            const ifd = tiff + u32(tiff + 4);
            if (ifd + 2 <= end) {
              const count = u16(ifd);
              for (let i = 0; i < count; i += 1) {
                const entry = ifd + 2 + i * 12;
                if (entry + 12 > end) break;
                if (u16(entry) === 0x0112 && u16(entry + 2) === 3 && u32(entry + 4) >= 1) {
                  orientation = u16(entry + 8);
                  break;
                }
              }
            }
          }
        }
      }
      if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) ||
          (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
        if (data + 5 > bytes.length) break;
        const width = view.getUint16(data + 3);
        const height = view.getUint16(data + 1);
        return orientation >= 5 && orientation <= 8 ? valid(height, width) : valid(width, height);
      }
      offset += length;
    }
    throw new Error('JPEG header is truncated or has no size marker');
  }
  if (bytes.length >= 16 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') {
    let offset = 12;
    while (offset + 8 <= bytes.length) {
      const type = ascii(offset, 4);
      const size = view.getUint32(offset + 4, true);
      const data = offset + 8;
      if (data + size > bytes.length) break;
      if (type === 'VP8X' && size >= 10) {
        return valid(1 + bytes[data + 4] + (bytes[data + 5] << 8) + (bytes[data + 6] << 16),
          1 + bytes[data + 7] + (bytes[data + 8] << 8) + (bytes[data + 9] << 16));
      }
      if (type === 'VP8L' && size >= 5 && bytes[data] === 0x2f) {
        const packed = view.getUint32(data + 1, true);
        return valid((packed & 0x3fff) + 1, ((packed >>> 14) & 0x3fff) + 1);
      }
      if (type === 'VP8 ' && size >= 10 && bytes[data + 3] === 0x9d && bytes[data + 4] === 0x01 && bytes[data + 5] === 0x2a) {
        return valid(view.getUint16(data + 6, true) & 0x3fff, view.getUint16(data + 8, true) & 0x3fff);
      }
      offset = data + size + (size % 2);
    }
    throw new Error('WebP header is truncated or unsupported');
  }
  throw new Error('unsupported image format or invalid header');
}

export function planResize(sourceWidth, sourceHeight, targetWidth, targetHeight, resize, maxPixels = Infinity) {
  if (![sourceWidth, sourceHeight, targetWidth, targetHeight].every((v) => Number.isFinite(v) && v > 0)) {
    throw new Error('dimensions must be positive');
  }
  if (!resize || typeof resize !== 'object') throw new Error('invalid resize preprocessing');
  if (resize.mode === 'direct') {
    return {
      resizeWidth: targetWidth,
      resizeHeight: targetHeight,
      cropX: 0,
      cropY: 0,
      cropWidth: targetWidth,
      cropHeight: targetHeight
    };
  }
  if (resize.mode !== 'short-side-center-crop') throw new Error('unsupported resize preprocessing');
  if (!Number.isInteger(resize.shortSide) || resize.shortSide < Math.max(targetWidth, targetHeight)) {
    throw new Error('shortSide must cover the model input size');
  }
  const scale = resize.shortSide / Math.min(sourceWidth, sourceHeight);
  const resizeWidth = Math.max(1, Math.round(sourceWidth * scale));
  const resizeHeight = Math.max(1, Math.round(sourceHeight * scale));
  if (resizeWidth * resizeHeight > maxPixels) throw new Error('preprocess pixel budget exceeded');
  if (resizeWidth < targetWidth || resizeHeight < targetHeight) {
    throw new Error('resized image cannot cover the model input size');
  }
  return {
    resizeWidth,
    resizeHeight,
    cropX: Math.round((resizeWidth - targetWidth) / 2),
    cropY: Math.round((resizeHeight - targetHeight) / 2),
    cropWidth: targetWidth,
    cropHeight: targetHeight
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