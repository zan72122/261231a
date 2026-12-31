/**
 * js/textures.js
 * 実行時プロシージャルPBRテクスチャ生成モジュール（全15種マップセット + 接触AO・入隅AO・水染み・宵煙 + PMREM環境マップ）
 * - roughness * roughnessMap 二重乗算による濡れ光りを完全解消し、物理素材別の実効ラフネス帯へ厳密分離
 * - 全テクスチャに異方性フィルタリング（anisotropy = 8）を設定
 * - Float32Array周期ノイズ基底＋Uint16Array固定小数点LUT＋整数Math.imul＋ImageData再利用により初期生成合計 250ms 以内を達成
 */

const LUT_SIZE = 256;
const LUT_MASK = 255;

const CLAMP_LUT = new Uint8Array(1024);
const GRAY_PACK_U32 = new Uint32Array(1024);
for (let i = 0; i < 1024; i++) {
  const v = i - 256;
  const b = v < 0 ? 0 : v > 255 ? 255 : v;
  CLAMP_LUT[i] = b;
  GRAY_PACK_U32[i] = (-16777216 | (b << 16) | (b << 8) | b);
}

const SIN_Q8 = new Uint16Array(1024);
const CATHEDRAL_Q8 = new Uint16Array(1024);
for (let i = 0; i < 1024; i++) {
  const s = 0.5 + 0.5 * Math.sin((i / 1024) * Math.PI * 2.0);
  SIN_Q8[i] = (s * 256.0 + 0.5) | 0;
  CATHEDRAL_Q8[i] = (Math.pow(s, 0.72) * 256.0 + 0.5) | 0;
}

const SQRT_HALF_LUT = new Float32Array(2049);
for (let i = 0; i <= 2048; i++) {
  SQRT_HALF_LUT[i] = Math.sqrt((i / 2048) * 0.5);
}

function createRawNoiseTable(seed) {
  const table = new Float32Array(LUT_SIZE * LUT_SIZE);
  for (let y = 0; y < LUT_SIZE; y++) {
    const rowOff = y << 8;
    const hy = Math.imul(y + 91, 668265263) ^ Math.imul(seed, 1274126177);
    for (let x = 0; x < LUT_SIZE; x++) {
      let h = Math.imul(x + 37, 374761393) ^ hy;
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      h = h ^ (h >>> 16);
      table[rowOff + x] = (h >>> 0) / 4294967295;
    }
  }
  return table;
}

function sampleSmooth256(table, fx, fy) {
  const px = fx + 65536.0;
  const py = fy + 65536.0;
  const ix = px | 0;
  const iy = py | 0;
  const tx = px - ix;
  const ty = py - iy;
  const sx = tx * tx * (3.0 - 2.0 * tx);
  const sy = ty * ty * (3.0 - 2.0 * ty);

  const x0 = ix & LUT_MASK;
  const x1 = (ix + 1) & LUT_MASK;
  const y0 = (iy & LUT_MASK) << 8;
  const y1 = ((iy + 1) & LUT_MASK) << 8;

  const n00 = table[y0 + x0];
  const n10 = table[y0 + x1];
  const n01 = table[y1 + x0];
  const n11 = table[y1 + x1];

  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function createFbmQ8_256(rawA, rawB, basePeriods = 8) {
  const lut = new Uint16Array(LUT_SIZE * LUT_SIZE);
  const scale = basePeriods / LUT_SIZE;
  for (let y = 0; y < LUT_SIZE; y++) {
    const fy = y * scale;
    const rowOff = y << 8;
    for (let x = 0; x < LUT_SIZE; x++) {
      const fx = x * scale;
      const o1 = sampleSmooth256(rawA, fx, fy);
      const o2 = sampleSmooth256(rawB, fx * 2.0 + 11.3, fy * 2.0 + 7.7);
      const o3 = sampleSmooth256(rawA, fx * 4.0 + 23.1, fy * 4.0 + 19.5);
      lut[rowOff + x] = (((o1 * 0.5 + o2 * 0.25 + o3 * 0.125) * (1.0 / 0.875)) * 256.0 + 0.5) | 0;
    }
  }
  return lut;
}

const _rawA = createRawNoiseTable(101);
const _rawB = createRawNoiseTable(313);
const _rawC = createRawNoiseTable(739);

const FBM_A_Q8 = createFbmQ8_256(_rawA, _rawB, 6);
const FBM_B_Q8 = createFbmQ8_256(_rawB, _rawC, 16);
const SAND_Q8 = createFbmQ8_256(_rawA, _rawC, 64);

const NOISE_C_Q8 = new Uint16Array(LUT_SIZE * LUT_SIZE);
for (let i = 0; i < _rawC.length; i++) {
  NOISE_C_Q8[i] = (_rawC[i] * 256.0) | 0;
}

const OAK_VESSEL_Q8 = new Uint16Array(LUT_SIZE * LUT_SIZE);
const OAK_RAY_Q8 = new Uint16Array(LUT_SIZE * LUT_SIZE);
const OAK_PACKED_Q8 = new Uint32Array(LUT_SIZE * LUT_SIZE);
for (let y = 0; y < LUT_SIZE; y++) {
  const tv = y / LUT_SIZE;
  const rOff = y << 8;
  for (let x = 0; x < LUT_SIZE; x++) {
    const tu = x / LUT_SIZE;
    const vs = sampleSmooth256(_rawB, tu * 8.0, tv * 65.0);
    const vQ8 = vs < 0.27 ? (((0.27 - vs) * (1.0 / 0.27)) * 256.0) | 0 : 0;
    const rQ8 = (sampleSmooth256(_rawC, tu * 24.0, tv * 35.0) * 256.0) | 0;
    OAK_VESSEL_Q8[rOff + x] = vQ8;
    OAK_RAY_Q8[rOff + x] = rQ8;
    OAK_PACKED_Q8[rOff + x] = (vQ8 << 16) | rQ8;
  }
}

function hashCell(cx, cy, seed = 17) {
  let h = Math.imul(cx + 131, 374761393) ^ Math.imul(cy + 257, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

function finalizeCanvasTexture(THREE, canvas, repeatX, repeatY, isColorMap, maxAniso = 8, clampEdge = false) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAniso;
  if (isColorMap) {
    if ('SRGBColorSpace' in THREE && 'colorSpace' in tex) {
      tex.colorSpace = THREE.SRGBColorSpace;
    } else if ('sRGBEncoding' in THREE) {
      tex.encoding = THREE.sRGBEncoding;
    }
  }
  tex.needsUpdate = true;
  return tex;
}

const _scratchPool = new Map();

function createFastImageData(ctxSample, width, height) {
  if (typeof ImageData === 'function') {
    return new ImageData(width, height);
  }
  return ctxSample.createImageData(width, height);
}

function prewarmScratchResolution(width, height, withExtra) {
  if (typeof ImageData !== 'function') return;
  const key = `${width}x${height}`;
  if (_scratchPool.has(key)) return;
  const imgMap = new ImageData(width, height);
  const imgBump = new ImageData(width, height);
  const imgRough = new ImageData(width, height);
  const imgEmissive = withExtra ? new ImageData(width, height) : null;
  imgMap.data[0] = 255;
  for (let i = 0; i < imgMap.data.length; i += 4096) {
    imgMap.data[i] = 0;
    imgBump.data[i] = 0;
    imgRough.data[i] = 0;
    if (imgEmissive) imgEmissive.data[i] = 0;
  }
  _scratchPool.set(key, {
    imgMap,
    imgBump,
    imgRough,
    u32M: new Uint32Array(imgMap.data.buffer),
    u32B: new Uint32Array(imgBump.data.buffer),
    u32R: new Uint32Array(imgRough.data.buffer),
    imgEmissive,
    u32E: imgEmissive ? new Uint32Array(imgEmissive.data.buffer) : null
  });
}

prewarmScratchResolution(1024, 1024, false);
prewarmScratchResolution(512, 512, true);
prewarmScratchResolution(256, 256, false);

function getScratchBuffers(ctxSample, width, height, withExtra) {
  const key = `${width}x${height}`;
  let entry = _scratchPool.get(key);
  if (!entry) {
    const imgMap = createFastImageData(ctxSample, width, height);
    const imgBump = createFastImageData(ctxSample, width, height);
    const imgRough = createFastImageData(ctxSample, width, height);
    entry = {
      imgMap,
      imgBump,
      imgRough,
      u32M: new Uint32Array(imgMap.data.buffer),
      u32B: new Uint32Array(imgBump.data.buffer),
      u32R: new Uint32Array(imgRough.data.buffer),
      imgEmissive: null,
      u32E: null
    };
    _scratchPool.set(key, entry);
  }
  if (withExtra && !entry.imgEmissive) {
    entry.imgEmissive = createFastImageData(ctxSample, width, height);
    entry.u32E = new Uint32Array(entry.imgEmissive.data.buffer);
  }
  return entry;
}

function makeCanvasBuffers(width, height, withExtra = false) {
  const cMap = document.createElement('canvas');
  const cBump = document.createElement('canvas');
  const cRough = document.createElement('canvas');
  cMap.width = cBump.width = cRough.width = width;
  cMap.height = cBump.height = cRough.height = height;

  const ctxM = cMap.getContext('2d');
  const ctxB = cBump.getContext('2d');
  const ctxR = cRough.getContext('2d');
  const scratch = getScratchBuffers(ctxM, width, height, withExtra);

  const result = {
    cMap,
    cBump,
    cRough,
    ctxM,
    ctxB,
    ctxR,
    imgMap: scratch.imgMap,
    imgBump: scratch.imgBump,
    imgRough: scratch.imgRough,
    u32M: scratch.u32M,
    u32B: scratch.u32B,
    u32R: scratch.u32R
  };

  if (withExtra) {
    const cEmissive = document.createElement('canvas');
    cEmissive.width = width;
    cEmissive.height = height;
    result.cEmissive = cEmissive;
    result.ctxE = cEmissive.getContext('2d');
    result.imgEmissive = scratch.imgEmissive;
    result.u32E = scratch.u32E;
  }
  return result;
}

function commitImageData(buffers) {
  buffers.ctxM.putImageData(buffers.imgMap, 0, 0);
  buffers.ctxB.putImageData(buffers.imgBump, 0, 0);
  buffers.ctxR.putImageData(buffers.imgRough, 0, 0);
  if (buffers.cEmissive) {
    buffers.ctxE.putImageData(buffers.imgEmissive, 0, 0);
  }
}

/**
 * 1. 石畳と鍛冶場の乾いた煤土床（1024×1024, repeat(3, 3)）
 * roughnessMap: 目地 240..254 / 石 204..236 / 8%未満の小さな古い染みのみ 162..182
 */
export function generateCobbleSoilGroundTextures(THREE, width = 1024, height = 1024) {
  const buf = makeCanvasBuffers(width, height);
  const u32M = buf.u32M;
  const u32B = buf.u32B;
  const u32R = buf.u32R;
  const fbmA = FBM_A_Q8;
  const fbmB = FBM_B_Q8;
  const grayLut = GRAY_PACK_U32;

  const stR = new Int32Array(81);
  const stG = new Int32Array(81);
  const stB = new Int32Array(81);
  for (let cy = 0; cy < 9; cy++) {
    for (let cx = 0; cx < 9; cx++) {
      const mix = hashCell(cx, cy, 41);
      const sv = (hashCell(cx, cy, 97) - 0.5) * 10.0;
      const k = cy * 9 + cx;
      stR[k] = (49.0 + 16.0 * mix + sv) | 0;
      stG[k] = (54.0 + 12.0 * mix + sv * 0.9) | 0;
      stB[k] = (62.0 + 8.0 * mix + sv * 0.95) | 0;
    }
  }

  const stepX = (65536 / width) | 0;
  const stepY = (65536 / height) | 0;
  const stagger16 = (32768 / 9) | 0;

  let p = 0;
  for (let y = 0; y < height; y++) {
    const v16 = y * stepY;
    const ny = (y >> 2) & 255;
    const rowWarpA = (((y >> 1) & 255) << 8);
    const rowWarpB = (((ny + 143) & 255) << 8);
    const rowMicro = ((y & 255) << 8);
    const rowOil = (((ny + 91) & 255) << 8);

    for (let x = 0; x < width; x++, p++) {
      const nx = (x >> 2) & 255;
      const warpX = (fbmA[rowWarpA | ((x >> 1) & 255)] - 128) * 26;
      const warpY = (fbmB[rowWarpB | ((nx + 71) & 255)] - 128) * 26;
      const gy16 = ((v16 + warpY) & 65535) * 9;
      const cellY = gy16 >> 16;
      const fy16 = gy16 & 65535;
      const dyEdge = fy16 < 32768 ? fy16 : 65536 - fy16;

      const gx16 = ((x * stepX + warpX + (cellY & 1) * stagger16) & 65535) * 9;
      const fx16 = gx16 & 65535;
      const dxEdge = fx16 < 32768 ? fx16 : 65536 - fx16;
      const edge16 = dxEdge < dyEdge ? dxEdge : dyEdge;

      const microQ8 = fbmB[rowMicro | (x & 255)];
      const joint16 = 4718 + ((microQ8 - 128) << 3);

      if (edge16 < joint16) {
        const dirtQ8 = 136 + ((microQ8 * 108) >> 8);
        u32M[p] = -16777216 | (((24 * dirtQ8) >> 8) << 16) | (((22 * dirtQ8) >> 8) << 8) | ((21 * dirtQ8) >> 8);
        u32B[p] = grayLut[274 + ((microQ8 * 34) >> 8)];
        u32R[p] = grayLut[496 + ((microQ8 * 14) >> 8)];
      } else {
        const oilQ8 = fbmA[rowOil | ((nx + 37) & 255)];
        const oilStainQ8 = oilQ8 > 214 ? (oilQ8 < 246 ? (oilQ8 - 214) << 3 : 256) : 0;
        const oilDimQ8 = 256 - ((oilStainQ8 * 58) >> 8);
        const span = edge16 - joint16;
        const domeQ8 = span < 12190 ? (span * 21) >> 10 : 256;
        const shadeQ8 = ((((195 + ((microQ8 * 88) >> 8)) * (202 + ((domeQ8 * 62) >> 8))) >> 8) * oilDimQ8) >> 8;

        const sk = cellY * 9 + (gx16 >> 16);
        u32M[p] = -16777216 | (((stB[sk] * shadeQ8) >> 8) << 16) | (((stG[sk] * shadeQ8) >> 8) << 8) | ((stR[sk] * shadeQ8) >> 8);
        u32B[p] = grayLut[344 + ((domeQ8 * 114 + (microQ8 - 128) * 44) >> 8)];
        const dryR = 204 + (microQ8 >> 3);
        const rOut = oilStainQ8 === 0 ? dryR : dryR + ((((162 + ((microQ8 * 20) >> 8)) - dryR) * oilStainQ8) >> 8);
        u32R[p] = grayLut[256 + rOut];
      }
    }
  }

  commitImageData(buf);
  return {
    map: finalizeCanvasTexture(THREE, buf.cMap, 3, 3, true),
    bumpMap: finalizeCanvasTexture(THREE, buf.cBump, 3, 3, false),
    roughnessMap: finalizeCanvasTexture(THREE, buf.cRough, 3, 3, false)
  };
}

/**
 * 2. 無塗装古材ダークオーク木目（1024×1024, repeat(1, 1)）
 * roughnessMap: 早材でもバイト値194以上（早材 194..218 / 導管・晩材 228..248）で濡れニス感を完全排除
 */
const OAK_KNOT_SHIFT_256 = new Int16Array(65536);
const OAK_KNOT_CORE_256 = new Uint16Array(65536);
const OAK_KNOT_RING_256 = new Uint16Array(65536);
{
  const knots = [
    { ku: 0.21, kv: 0.31, rOuter2: 0.048 * 0.048 * 10.0, invR2: 1.0 / (0.048 * 0.048), str: 810 },
    { ku: 0.59, kv: 0.72, rOuter2: 0.056 * 0.056 * 10.0, invR2: 1.0 / (0.056 * 0.056), str: 930 },
    { ku: 0.84, kv: 0.23, rOuter2: 0.040 * 0.040 * 10.0, invR2: 1.0 / (0.040 * 0.040), str: 720 }
  ];
  const inv256 = 1.0 / 256.0;
  for (let y = 0; y < 256; y++) {
    const v = (y + 0.5) * inv256;
    const rOff = y << 8;
    for (let k = 0; k < 3; k++) {
      const kn = knots[k];
      let dv = v - kn.kv;
      if (dv > 0.5) dv -= 1.0;
      else if (dv < -0.5) dv += 1.0;
      const dv2s = dv * dv * 1.65;
      if (dv2s < kn.rOuter2) {
        const sign = dv >= 0 ? 1 : -1;
        const dxMax = Math.sqrt((kn.rOuter2 - dv2s) / 0.42);
        const x0 = Math.max(0, ((kn.ku - dxMax) * 256) | 0);
        const x1 = Math.min(255, ((kn.ku + dxMax) * 256) | 0);
        for (let x = x0; x <= x1; x++) {
          const du = (x + 0.5) * inv256 - kn.ku;
          const d2 = du * du * 0.42 + dv2s;
          if (d2 < kn.rOuter2) {
            const idx = rOff | x;
            const norm2 = d2 * kn.invR2;
            const tFall = 1.0 - norm2 * 0.1;
            OAK_KNOT_SHIFT_256[idx] += (sign * tFall * tFall * tFall * kn.str) | 0;
            if (norm2 < 1.0) {
              const distNorm = SQRT_HALF_LUT[(norm2 * 1024.0) | 0] * 1.41421356;
              const kt = ((1.0 - distNorm) * 256.0) | 0;
              if (kt > OAK_KNOT_CORE_256[idx]) {
                OAK_KNOT_CORE_256[idx] = kt;
                OAK_KNOT_RING_256[idx] = SIN_Q8[((distNorm * 3584.0) | 0) & 1023];
              }
            }
          }
        }
      }
    }
  }
}

function buildOakArchLut(width) {
  const archPhase = new Int32Array(width);
  for (let x = 0; x < width; x++) {
    const u = x / width;
    archPhase[x] = ((Math.sin(u * Math.PI * 2.0) * 0.65 + Math.cos(u * Math.PI * 4.0 + 0.7) * 0.22) * 1024.0 + 65536.0) | 0;
  }
  return archPhase;
}

export function generateOakWoodTextures(THREE, width = 1024, height = 1024) {
  const buf = makeCanvasBuffers(width, height);
  const u32M = buf.u32M;
  const u32B = buf.u32B;
  const u32R = buf.u32R;
  const fbmA = FBM_A_Q8;
  const fbmB = FBM_B_Q8;
  const vesselLut = OAK_VESSEL_Q8;
  const rayLut = OAK_RAY_Q8;
  const cathLut = CATHEDRAL_Q8;
  const grayLut = GRAY_PACK_U32;
  const kShiftLut = OAK_KNOT_SHIFT_256;
  const kCoreLut = OAK_KNOT_CORE_256;
  const kRingLut = OAK_KNOT_RING_256;
  const archPhase = buildOakArchLut(width);

  let p = 0;
  for (let y = 0; y < height; y++) {
    const baseVPhase = ((y * 7680) / height) | 0;
    const rowFiber = (((y << 2) & 255) << 8);
    const rowWarp = (((y >> 1) & 255) << 8);
    const rowWear = ((((y >> 2) + 37) & 255) << 8);
    const rowKnot = (((y >> 2) & 255) << 8);

    for (let x = 0; x < width; x++, p++) {
      const xq = (x >> 2) & 255;
      const kIdx = rowKnot | xq;
      const warpShift = baseVPhase + ((fbmA[rowWarp | xq] * 1894) >> 8) + kShiftLut[kIdx];
      const wearQ8 = fbmB[rowWear | ((xq + 83) & 255)];
      const sheenQ8 = 225 + ((wearQ8 * 62) >> 8);

      const cathQ8 = cathLut[(warpShift + archPhase[x]) & 1023];
      const fibIdx = rowFiber | ((x << 2) & 255);
      const poreQ8 = vesselLut[fibIdx];
      const rayQ8 = rayLut[fibIdx];
      let mixQ8 = (((cathQ8 * 189 + rayQ8 * 67) >> 8) * (256 - ((poreQ8 * 184) >> 8))) >> 8;

      const kCore = kCoreLut[kIdx];
      if (kCore > 0) {
        const kToneQ8 = 41 + ((kRingLut[kIdx] * 61) >> 8);
        const kWeight = (kCore * 210) >> 8;
        mixQ8 = (mixQ8 * (256 - kWeight) + kToneQ8 * kWeight) >> 8;
      }

      const cr = ((50 + (mixQ8 >> 2)) * sheenQ8) >> 8;
      const cg = ((33 + ((43 * mixQ8) >> 8)) * sheenQ8) >> 8;
      const cb = ((20 + ((28 * mixQ8) >> 8)) * sheenQ8) >> 8;
      u32M[p] = -16777216 | (cb << 16) | (cg << 8) | cr;

      let poreLateQ8 = (poreQ8 * 218 + (256 - cathQ8) * 116 + kCore * 90) >> 8;
      if (poreLateQ8 > 256) poreLateQ8 = 256;
      u32B[p] = grayLut[408 - ((poreQ8 * 92 - (cathQ8 - 128) * 44 - (rayQ8 - 128) * 24 + (kCore << 5)) >> 8)];

      let rByte = 196 - (wearQ8 >> 5) + ((poreLateQ8 * 48) >> 8);
      if (rByte < 194) rByte = 194;
      else if (rByte > 248) rByte = 248;
      u32R[p] = grayLut[256 + rByte];
    }
  }

  commitImageData(buf);
  return {
    map: finalizeCanvasTexture(THREE, buf.cMap, 1, 1, true),
    bumpMap: finalizeCanvasTexture(THREE, buf.cBump, 1, 1, false),
    roughnessMap: finalizeCanvasTexture(THREE, buf.cRough, 1, 1, false)
  };
}

/**
 * 3. イングリッシュボンド耐火レンガ（1024×1024, 16段：偶数段9列±6%幅ジッター／奇数段12列小口混在, repeat(1, 1)）
 * roughnessMap: 208..248（焼締クリンカー粒のみ 184..212）
 */
function buildKilnBrickCourseLut(width) {
  const MAX_COLS = 16;
  const bR = new Int32Array(16 * MAX_COLS);
  const bG = new Int32Array(16 * MAX_COLS);
  const bB = new Int32Array(16 * MAX_COLS);
  const bRough = new Int32Array(16 * MAX_COLS);
  const rowColIdxLut = new Uint8Array(16 * width);
  const rowDx16Lut = new Uint16Array(16 * width);

  for (let r = 0; r < 16; r++) {
    const isStretcher = (r & 1) === 0;
    const numCols = isStretcher ? 9 : 12;
    const weights = new Float64Array(numCols);
    let sumW = 0.0;
    for (let c = 0; c < numCols; c++) {
      const jit = (hashCell(c, r, 31) - 0.5) * 0.12;
      weights[c] = 1.0 + jit;
      sumW += weights[c];

      const hType = hashCell(c, r, 19);
      const shade = 0.80 + hashCell(c, r, 61) * 0.34;
      const k = (r << 4) | c;
      if (hType < 0.16) {
        bR[k] = (46.0 * shade) | 0;
        bG[k] = (33.0 * shade) | 0;
        bB[k] = (30.0 * shade) | 0;
        bRough[k] = 184;
      } else if (hType < 0.58) {
        bR[k] = (98.0 * shade) | 0;
        bG[k] = (54.0 * shade) | 0;
        bB[k] = (40.0 * shade) | 0;
        bRough[k] = 208;
      } else if (hType < 0.84) {
        bR[k] = (112.0 * shade) | 0;
        bG[k] = (73.0 * shade) | 0;
        bB[k] = (52.0 * shade) | 0;
        bRough[k] = 214;
      } else {
        bR[k] = (68.0 * shade) | 0;
        bG[k] = (60.0 * shade) | 0;
        bB[k] = (57.0 * shade) | 0;
        bRough[k] = 216;
      }
    }

    const bounds16 = new Int32Array(numCols + 1);
    let accW = 0.0;
    for (let c = 0; c < numCols; c++) {
      bounds16[c] = ((accW / sumW) * 65536.0) | 0;
      accW += weights[c];
    }
    bounds16[numCols] = 65536;

    const offPx = (((isStretcher ? 0.0 : 0.5 / 9.0) + (hashCell(r, 7, 71) - 0.5) * 0.025 + 1.0) * width) | 0;
    const step16 = (65536 / width) | 0;
    let curCol = 0;
    for (let xi = 0; xi < width; xi++) {
      const u16 = xi * step16 + (step16 >> 1);
      while (curCol < numCols - 1 && u16 >= bounds16[curCol + 1]) curCol++;
      const dLeft = u16 - bounds16[curCol];
      const dRight = bounds16[curCol + 1] - u16;
      const phys = (dLeft < dRight ? dLeft : dRight) * 9;
      const xDest = (xi - offPx + (width << 2)) & (width - 1);
      rowColIdxLut[r * width + xDest] = curCol;
      rowDx16Lut[r * width + xDest] = phys > 32768 ? 32768 : phys;
    }
  }
  return { bR, bG, bB, bRough, rowColIdxLut, rowDx16Lut };
}

export function generateKilnBrickTextures(THREE, width = 1024, height = 1024) {
  const buf = makeCanvasBuffers(width, height);
  const u32M = buf.u32M;
  const u32B = buf.u32B;
  const u32R = buf.u32R;
  const fbmA = FBM_A_Q8;
  const fbmB = FBM_B_Q8;
  const clampLut = CLAMP_LUT;
  const grayLut = GRAY_PACK_U32;

  const lut = buildKilnBrickCourseLut(width);
  const bR = lut.bR;
  const bG = lut.bG;
  const bB = lut.bB;
  const bRough = lut.bRough;
  const rowColIdxLut = lut.rowColIdxLut;
  const rowDx16Lut = lut.rowDx16Lut;
  const stepRow16 = ((16 * 65536) / height) | 0;

  let p = 0;
  for (let y = 0; y < height; y++) {
    const gy16 = y * stepRow16;
    const row = (gy16 >> 16) & 15;
    const fy16 = gy16 & 65535;
    const dy16 = fy16 < 32768 ? fy16 : 65536 - fy16;
    const rowBase = row << 4;
    const rowLutOff = row * width;
    const eyQ8 = dy16 < 10240 ? (dy16 * 25) >> 10 : 256;

    const rowGrit = ((y & 255) << 8);
    const rowJoint = ((((y >> 1) + 53) & 255) << 8);
    const rowDrip = ((((y >> 3) + 27) & 255) << 8);
    const rowEfflo = ((((y >> 2) + 131) & 255) << 8);
    const rowChip = ((((y << 1) + 73) & 255) << 8);

    for (let x = 0; x < width; x++, p++) {
      const hx = (x >> 1) & 255;
      const jWave = fbmA[rowJoint | hx];
      const jThreshY16 = 2950 + jWave * 11;
      const dx16 = rowDx16Lut[rowLutOff + x];
      const gritQ8 = fbmB[rowGrit | (x & 255)];
      const dripQ8 = fbmA[rowDrip | hx];
      const sootQ8 = dripQ8 > 138 ? (dripQ8 < 252 ? 394 - dripQ8 : 138) : 256;
      const eN = fbmA[rowEfflo | ((x >> 2) & 255)];
      const effloQ8 = eN > 192 ? (((eN - 192) * gritQ8) >> 7) : 0;
      const jThreshX16 = (jThreshY16 * 136) >> 8;

      if (dx16 < jThreshX16 || dy16 < jThreshY16) {
        const mQ8 = ((142 + ((gritQ8 * 118) >> 8)) * sootQ8) >> 8;
        const cr = clampLut[((52 * mQ8 + effloQ8 * 95) >> 8) + 256];
        const cg = clampLut[((50 * mQ8 + effloQ8 * 94) >> 8) + 256];
        const cb = clampLut[((48 * mQ8 + effloQ8 * 90) >> 8) + 256];
        u32M[p] = -16777216 | (cb << 16) | (cg << 8) | cr;
        u32B[p] = grayLut[286 + ((gritQ8 * 38) >> 8)];
        u32R[p] = grayLut[492 + (gritQ8 >> 4)];
      } else {
        const cProx = 18800 - (((dx16 * 410) >> 8) + dy16);
        const chipped = cProx > 0 && (((cProx * 14) >> 10) * fbmB[rowChip | (((x << 1) + 41) & 255)]) > 29184;
        const exQ8 = dx16 < 7168 ? (dx16 * 9) >> 8 : 256;
        const bevQ8 = exQ8 < eyQ8 ? exQ8 : eyQ8;
        let surfQ8 = ((((194 + ((gritQ8 * 105) >> 8)) * (210 + ((bevQ8 * 50) >> 8))) >> 8) * sootQ8) >> 8;
        if (chipped) surfQ8 = (surfQ8 * 184) >> 8;

        const bk = rowBase | rowColIdxLut[rowLutOff + x];
        const eAdd = effloQ8 * 80;
        const cr = clampLut[((bR[bk] * surfQ8 + eAdd) >> 8) + 256];
        const cg = clampLut[((bG[bk] * surfQ8 + eAdd) >> 8) + 256];
        const cb = clampLut[((bB[bk] * surfQ8 + eAdd) >> 8) + 256];
        u32M[p] = -16777216 | (cb << 16) | (cg << 8) | cr;
        const baseBump = chipped ? 320 : 380 + ((bevQ8 * 38) >> 8);
        u32B[p] = grayLut[baseBump + (((gritQ8 - 128) * 86) >> 8)];

        let rVal = bRough[bk] + ((gritQ8 * 30) >> 8) + (chipped ? 12 : 0);
        if (rVal > 248) rVal = 248;
        u32R[p] = grayLut[256 + rVal];
      }
    }
  }

  commitImageData(buf);
  return {
    map: finalizeCanvasTexture(THREE, buf.cMap, 1, 1, true),
    bumpMap: finalizeCanvasTexture(THREE, buf.cBump, 1, 1, false),
    roughnessMap: finalizeCanvasTexture(THREE, buf.cRough, 1, 1, false)
  };
}

/**
 * 4. 黒皮鋼・鍛造鉄専用プロシージャルテクスチャ（512×512）
 * roughnessMap: 124..174（実効 roughness 0.49..0.68）
 */
export function generateForgedSteelTextures(THREE, width = 512, height = 512) {
  const buf = makeCanvasBuffers(width, height);
  const u32M = buf.u32M;
  const u32B = buf.u32B;
  const u32R = buf.u32R;

  let p = 0;
  for (let y = 0; y < height; y++) {
    const rowA = (((y >> 1) & 255) << 8);
    const rowB = (((y + 43) & 255) << 8);
    const rowC = ((y & 255) << 8);
    for (let x = 0; x < width; x++, p++) {
      const oxQ8 = FBM_A_Q8[rowA | ((x >> 1) & 255)];
      const peenQ8 = FBM_B_Q8[rowB | ((x + 17) & 255)];
      const micQ8 = NOISE_C_Q8[rowC | (x & 255)];

      let mixQ8 = (oxQ8 * 159 + peenQ8 * 97 + (micQ8 - 128) * 41) >> 8;
      if (mixQ8 < 0) mixQ8 = 0;
      else if (mixQ8 > 256) mixQ8 = 256;

      u32M[p] = (-16777216 | ((88 + ((48 * mixQ8) >> 8)) << 16) | ((75 + ((44 * mixQ8) >> 8)) << 8) | (66 + ((41 * mixQ8) >> 8)));
      u32B[p] = GRAY_PACK_U32[360 + ((peenQ8 * 82 + (micQ8 - 128) * 34) >> 8)];
      let rough = 124 + (((256 - mixQ8) * 36 + (256 - peenQ8) * 14) >> 8);
      if (rough < 124) rough = 124;
      else if (rough > 174) rough = 174;
      u32R[p] = GRAY_PACK_U32[rough + 256];
    }
  }

  commitImageData(buf);
  return {
    map: finalizeCanvasTexture(THREE, buf.cMap, 1, 1, true),
    bumpMap: finalizeCanvasTexture(THREE, buf.cBump, 1, 1, false),
    roughnessMap: finalizeCanvasTexture(THREE, buf.cRough, 1, 1, false)
  };
}

/**
 * 5. 砂型鋳鉄専用プロシージャルテクスチャ（512×512, repeat(2, 2)）
 * roughnessMap: 168..218（実効 roughness 0.66..0.85）
 */
export function generateSandCastIronTextures(THREE, width = 512, height = 512) {
  const buf = makeCanvasBuffers(width, height);
  const u32M = buf.u32M;
  const u32B = buf.u32B;
  const u32R = buf.u32R;

  let p = 0;
  for (let y = 0; y < height; y++) {
    const rowS = ((y & 255) << 8);
    const rowA = (((y >> 1) & 255) << 8);
    const rowC = (((y + 19) & 255) << 8);
    for (let x = 0; x < width; x++, p++) {
      const sandQ8 = SAND_Q8[rowS | (x & 255)];
      const macQ8 = FBM_A_Q8[rowA | ((x >> 1) & 255)];
      const o3 = NOISE_C_Q8[rowC | ((x + 53) & 255)];
      const pinQ8 = o3 < 46 ? ((46 - o3) * 1425) >> 8 : 0;

      let mixQ8 = (sandQ8 * 174 + macQ8 * 82 - pinQ8 * 90) >> 8;
      if (mixQ8 < 0) mixQ8 = 0;
      else if (mixQ8 > 256) mixQ8 = 256;

      u32M[p] = (-16777216 | ((44 + ((28 * mixQ8) >> 8)) << 16) | ((38 + ((25 * mixQ8) >> 8)) << 8) | (34 + ((23 * mixQ8) >> 8)));
      u32B[p] = GRAY_PACK_U32[392 + (((sandQ8 - 128) * 110 - pinQ8 * 88) >> 8)];
      let rough = 168 + (((256 - mixQ8) * 38 + pinQ8 * 12) >> 8);
      if (rough < 168) rough = 168;
      else if (rough > 218) rough = 218;
      u32R[p] = GRAY_PACK_U32[rough + 256];
    }
  }

  commitImageData(buf);
  return {
    map: finalizeCanvasTexture(THREE, buf.cMap, 2, 2, true),
    bumpMap: finalizeCanvasTexture(THREE, buf.cBump, 2, 2, false),
    roughnessMap: finalizeCanvasTexture(THREE, buf.cRough, 2, 2, false)
  };
}

/**
 * 6. 旋削・研磨鋼専用プロシージャルテクスチャ（512×512）
 * roughnessMap: 正規化ツールマーク 175..238（平均 0.81、material.roughness と乗算して潰れない設計）
 */
export function generateTurnedSteelTextures(THREE, width = 512, height = 512) {
  const buf = makeCanvasBuffers(width, height);
  const u32M = buf.u32M;
  const u32B = buf.u32B;
  const u32R = buf.u32R;

  const invH = 1.0 / height;
  let p = 0;
  for (let y = 0; y < height; y++) {
    const v = y * invH;
    const feedMark = 0.5 + 0.5 * Math.sin(v * Math.PI * 190.0);
    const subMark = 0.5 + 0.5 * Math.sin(v * Math.PI * 420.0 + 0.9);
    const baseGrooveQ8 = ((feedMark * 0.52 + subMark * 0.23) * 256.0) | 0;
    const rowSheen = (((y >> 1) & 255) << 8);
    const rowStreak = ((y & 255) << 8);

    for (let x = 0; x < width; x++, p++) {
      const streakQ8 = FBM_B_Q8[rowStreak | ((x >> 4) & 255)];
      const sheenQ8 = FBM_A_Q8[rowSheen | ((x >> 1) & 255)];
      const grooveQ8 = baseGrooveQ8 + (streakQ8 >> 2);
      let mixQ8 = (grooveQ8 * 184 + sheenQ8 * 72) >> 8;
      if (mixQ8 > 256) mixQ8 = 256;

      u32M[p] = (-16777216 | ((232 + ((23 * mixQ8) >> 8)) << 16) | ((222 + ((26 * mixQ8) >> 8)) << 8) | (214 + ((28 * mixQ8) >> 8)));
      u32B[p] = GRAY_PACK_U32[372 + (grooveQ8 >> 3)];
      let rough = 175 + (((256 - grooveQ8) * 45 + (256 - sheenQ8) * 18) >> 8);
      if (rough < 175) rough = 175;
      else if (rough > 238) rough = 238;
      u32R[p] = GRAY_PACK_U32[rough + 256];
    }
  }

  commitImageData(buf);
  return {
    map: finalizeCanvasTexture(THREE, buf.cMap, 1, 1, true),
    bumpMap: finalizeCanvasTexture(THREE, buf.cBump, 1, 1, false),
    roughnessMap: finalizeCanvasTexture(THREE, buf.cRough, 1, 1, false)
  };
}

/**
 * 7. 削り出し真鍮用プロシージャルテクスチャ（512×512）
 * roughnessMap: 研磨山 64 .. 酸化緑青谷 162（実効 roughness 0.25..0.64）
 */
export function generateMachinedBrassTextures(THREE, width = 512, height = 512) {
  const buf = makeCanvasBuffers(width, height);
  const u32M = buf.u32M;
  const u32B = buf.u32B;
  const u32R = buf.u32R;

  const invW = 1.0 / width;
  const invH = 1.0 / height;
  const dx2Idx = new Int32Array(width);
  for (let x = 0; x < width; x++) {
    const dx = x * invW - 0.5;
    dx2Idx[x] = (dx * dx * 4096.0) | 0;
  }
  const radToLut = (270.0 / (Math.PI * 2.0)) * 1024.0;

  let p = 0;
  for (let y = 0; y < height; y++) {
    const dy = y * invH - 0.5;
    const dy2Idx = (dy * dy * 4096.0) | 0;
    const rowL = ((y & 255) << 8);
    for (let x = 0; x < width; x++, p++) {
      const lx = x & 255;
      const rad = SQRT_HALF_LUT[dx2Idx[x] + dy2Idx];
      const jitQ8 = FBM_A_Q8[rowL | lx];
      const grooveQ8 = SIN_Q8[((rad * radToLut + ((jitQ8 * 326) >> 8)) | 0) & 1023];
      const patNoiseQ8 = FBM_B_Q8[rowL | lx];

      let patQ8 = ((patNoiseQ8 * 184 + (256 - grooveQ8) * 92) >> 8) - 36;
      if (patQ8 < 0) patQ8 = 0;
      else if (patQ8 > 256) patQ8 = 256;
      const polQ8 = 256 - patQ8;
      const verd = patQ8 > 174 ? ((patQ8 - 174) * 36) >> 8 : 0;

      const cr = CLAMP_LUT[368 + ((115 * polQ8) >> 8) - (verd >> 1)];
      const cg = CLAMP_LUT[340 + ((95 * polQ8 + verd * 180) >> 8)];
      const cb = CLAMP_LUT[292 + ((50 * polQ8) >> 8) + (verd >> 1)];
      u32M[p] = (-16777216 | (cb << 16) | (cg << 8) | cr);
      u32B[p] = GRAY_PACK_U32[360 + ((grooveQ8 * 58 - patQ8 * 34) >> 8)];
      let rByte = 64 + ((patQ8 * 98) >> 8);
      if (rByte < 64) rByte = 64;
      else if (rByte > 162) rByte = 162;
      u32R[p] = GRAY_PACK_U32[256 + rByte];
    }
  }

  commitImageData(buf);
  return {
    map: finalizeCanvasTexture(THREE, buf.cMap, 1, 1, true),
    bumpMap: finalizeCanvasTexture(THREE, buf.cBump, 1, 1, false),
    roughnessMap: finalizeCanvasTexture(THREE, buf.cRough, 1, 1, false)
  };
}

/**
 * 8. 厚手オリーブ帆布・工具敷き布用プロシージャルテクスチャ（512×512, repeat(2, 2)）
 * roughnessMap: 225..252（染み部 196）→ 実効 roughness 0.77..0.99
 */
export function generateWovenCanvasClothTextures(THREE, width = 512, height = 512) {
  const buf = makeCanvasBuffers(width, height);
  const u32M = buf.u32M;
  const u32B = buf.u32B;
  const u32R = buf.u32R;

  const invW = 1.0 / width;
  const invH = 1.0 / height;
  const warpQ8 = new Uint16Array(width);
  const cellXArr = new Uint8Array(width);
  for (let x = 0; x < width; x++) {
    const u = x * invW;
    warpQ8[x] = (((0.5 + 0.5 * Math.sin(u * Math.PI * 144.0)) * 0.82 + 0.18) * 256.0) | 0;
    cellXArr[x] = (u * 72.0) & 1;
  }

  let p = 0;
  for (let y = 0; y < height; y++) {
    const v = y * invH;
    const weftQ8 = (((0.5 + 0.5 * Math.sin(v * Math.PI * 144.0)) * 0.82 + 0.18) * 256.0) | 0;
    const cellYBit = (v * 72.0) & 1;
    const rowOil = ((((y >> 1) + 61) & 255) << 8);
    const rowC = ((y & 255) << 8);

    for (let x = 0; x < width; x++, p++) {
      const fuzzQ8 = NOISE_C_Q8[rowC | (x & 255)];
      const baseWQ8 = (cellXArr[x] ^ cellYBit) === 0 ? warpQ8[x] : weftQ8;
      const weaveQ8 = (baseWQ8 * (230 + ((fuzzQ8 * 51) >> 8))) >> 8;

      const oilQ8 = FBM_A_Q8[rowOil | (((x >> 1) + 23) & 255)];
      const stainQ8 = oilQ8 > 168 ? (oilQ8 < 228 ? ((oilQ8 - 168) * 17) >> 2 : 256) : 0;
      const shadeQ8 = ((180 + ((weaveQ8 * 92) >> 8)) * (256 - ((stainQ8 * 96) >> 8))) >> 8;

      u32M[p] = (-16777216 | (((62 * shadeQ8) >> 8) << 16) | (((72 * shadeQ8) >> 8) << 8) | ((58 * shadeQ8) >> 8));
      u32B[p] = GRAY_PACK_U32[328 + ((weaveQ8 * 136) >> 8)];
      let rByte = 250 - ((stainQ8 * 44 + weaveQ8 * 18) >> 8);
      if (rByte < 196) rByte = 196;
      else if (rByte > 252) rByte = 252;
      u32R[p] = GRAY_PACK_U32[256 + rByte];
    }
  }

  commitImageData(buf);
  return {
    map: finalizeCanvasTexture(THREE, buf.cMap, 2, 2, true),
    bumpMap: finalizeCanvasTexture(THREE, buf.cBump, 2, 2, false),
    roughnessMap: finalizeCanvasTexture(THREE, buf.cRough, 2, 2, false)
  };
}

/**
 * 9. 焼き入れ冷却水桶の水面テクスチャ（512×512）
 * roughnessMap: 14..28（実効 roughness 0.05..0.11）
 */
export function generateQuenchWaterTextures(THREE, width = 512, height = 512) {
  const buf = makeCanvasBuffers(width, height);
  const u32M = buf.u32M;
  const u32B = buf.u32B;
  const u32R = buf.u32R;

  const invW = 1.0 / width;
  const invH = 1.0 / height;
  const dx2Idx = new Int32Array(width);
  for (let x = 0; x < width; x++) {
    const dx = x * invW - 0.5;
    dx2Idx[x] = (dx * dx * 4096.0) | 0;
  }
  const distToLut = (56.0 / (Math.PI * 2.0)) * 1024.0;

  let p = 0;
  for (let y = 0; y < height; y++) {
    const dy = y * invH - 0.5;
    const dy2Idx = (dy * dy * 4096.0) | 0;
    const rowL = ((y & 255) << 8);
    for (let x = 0; x < width; x++, p++) {
      const dist = SQRT_HALF_LUT[dx2Idx[x] + dy2Idx];
      const ringQ8 = SIN_Q8[((dist * distToLut) | 0) & 1023];
      const crossQ8 = FBM_B_Q8[rowL | (x & 255)];
      const waveQ8 = (ringQ8 * 138 + crossQ8 * 118) >> 8;

      u32M[p] = (-16777216 | ((52 + ((40 * waveQ8) >> 8)) << 16) | ((40 + ((34 * waveQ8) >> 8)) << 8) | (18 + ((20 * waveQ8) >> 8)));
      u32B[p] = GRAY_PACK_U32[352 + ((waveQ8 * 124) >> 8)];
      let rough = 14 + (((256 - waveQ8) * 14) >> 8);
      if (rough < 14) rough = 14;
      else if (rough > 28) rough = 28;
      u32R[p] = GRAY_PACK_U32[rough + 256];
    }
  }

  commitImageData(buf);
  return {
    map: finalizeCanvasTexture(THREE, buf.cMap, 1, 1, true),
    bumpMap: finalizeCanvasTexture(THREE, buf.cBump, 1, 1, false),
    roughnessMap: finalizeCanvasTexture(THREE, buf.cRough, 1, 1, false)
  };
}

/**
 * 10. 鍛冶炉の熾火コークス（512×512, 広ダイナミックレンジ白熱 emissiveMap）
 */
export function generateGlowingEmberTextures(THREE, width = 512, height = 512) {
  const buf = makeCanvasBuffers(width, height, true);
  const u32M = buf.u32M;
  const u32B = buf.u32B;
  const u32R = buf.u32R;
  const u32E = buf.u32E;

  let p = 0;
  for (let y = 0; y < height; y++) {
    const rowA = ((y & 255) << 8);
    const rowB = (((y + 157) & 255) << 8);
    for (let x = 0; x < width; x++, p++) {
      const n1Q8 = FBM_A_Q8[rowA | (x & 255)];
      const n2Q8 = FBM_B_Q8[rowB | ((x + 89) & 255)];
      const fineQ8 = NOISE_C_Q8[rowA | (x & 255)];

      const diff = n1Q8 > 128 ? n1Q8 - 128 : 128 - n1Q8;
      const fissQ8 = diff < 40 ? ((40 - diff) * 1638) >> 8 : 0;
      const hotQ8 = n2Q8 > 148 ? ((n2Q8 - 148) * 600) >> 8 : 0;
      const fissCurveQ8 = (fissQ8 * (200 + ((56 * fissQ8) >> 8))) >> 8;
      const rawGlowQ8 = ((fissCurveQ8 * (184 + ((158 * n2Q8) >> 8))) >> 8) + ((hotQ8 * 166) >> 8);

      let glowQ8 = 0;
      if (rawGlowQ8 > 36) {
        glowQ8 = ((rawGlowQ8 - 36) * 312) >> 8;
        if (glowQ8 > 256) glowQ8 = 256;
      }

      const ash = ((256 - glowQ8) * fineQ8 * 14) >> 16;
      u32M[p] = (-16777216 | ((16 + ash) << 16) | ((17 + ash) << 8) | (20 + ash));
      u32B[p] = GRAY_PACK_U32[328 + ((n1Q8 * 145 - fissQ8 * 68) >> 8)];
      u32R[p] = GRAY_PACK_U32[498 - ((glowQ8 * 34) >> 8)];

      if (glowQ8 <= 0) {
        u32E[p] = 0xff000000;
      } else if (glowQ8 < 92) {
        const er = (glowQ8 * 306) >> 8;
        const eg = (glowQ8 * 39) >> 8;
        const eb = (glowQ8 * 8) >> 8;
        u32E[p] = (-16777216 | (eb << 16) | (eg << 8) | er);
      } else if (glowQ8 < 189) {
        const dg = glowQ8 - 92;
        const er = CLAMP_LUT[366 + ((dg * 382) >> 8)];
        const eg = CLAMP_LUT[270 + ((dg * 221) >> 8)];
        const eb = CLAMP_LUT[259 + ((dg * 34) >> 8)];
        u32E[p] = (-16777216 | (eb << 16) | (eg << 8) | er);
      } else {
        const dg = glowQ8 - 189;
        const eg = CLAMP_LUT[354 + ((dg * 565) >> 8)];
        const eb = CLAMP_LUT[272 + ((dg * 718) >> 8)];
        u32E[p] = (-16777216 | (eb << 16) | (eg << 8) | 255);
      }
    }
  }

  commitImageData(buf);
  return {
    map: finalizeCanvasTexture(THREE, buf.cMap, 1, 1, true),
    bumpMap: finalizeCanvasTexture(THREE, buf.cBump, 1, 1, false),
    roughnessMap: finalizeCanvasTexture(THREE, buf.cRough, 1, 1, false),
    emissiveMap: finalizeCanvasTexture(THREE, buf.cEmissive, 1, 1, true)
  };
}

/**
 * 11.【新設】古漆喰・石灰モルタル壁プロシージャルテクスチャ（1024×1024, repeat(2, 2)）
 * 冷灰青〜スレート灰 (#464c56 .. #676c74)、扇状コテ跡うねり＋砂粒マイクロノイズ＋微細ヘアクラック、roughnessMap 224..252
 */
export function generateAgedLimePlasterTextures(THREE, width = 1024, height = 1024) {
  const buf = makeCanvasBuffers(width, height);
  const u32M = buf.u32M;
  const u32B = buf.u32B;
  const u32R = buf.u32R;
  const fbmA = FBM_A_Q8;
  const fbmB = FBM_B_Q8;
  const sand = SAND_Q8;
  const sinLut = SIN_Q8;
  const grayLut = GRAY_PACK_U32;
  const clampLut = CLAMP_LUT;

  let p = 0;
  for (let y = 0; y < height; y++) {
    const rowMacro = (((y >> 2) & 255) << 8);
    const rowMed = (((y >> 1) & 255) << 8);
    const rowSand = ((y & 255) << 8);
    const rowCrack = ((((y >> 1) + 113) & 255) << 8);
    const trowelBaseY = (y * 5) & 1023;

    for (let x = 0; x < width; x++, p++) {
      const macQ8 = fbmA[rowMacro | ((x >> 2) & 255)];
      const medQ8 = fbmB[rowMed | ((x >> 1) & 255)];
      const gritQ8 = sand[rowSand | (x & 255)];

      // 扇状の左官コテ跡うねり
      const arcPhase = (trowelBaseY + ((x * 3) >> 1) + ((macQ8 * 410) >> 8) + ((medQ8 * 140) >> 8)) & 1023;
      const trowelQ8 = sinLut[arcPhase];

      // 微細なヘアクラック暗線（局所的のみに絞る）
      const crkSample = fbmB[rowCrack | (((x >> 1) + 59) & 255)];
      const crkDiff = crkSample > 128 ? crkSample - 128 : 128 - crkSample;
      const crackQ8 = crkDiff < 3 && macQ8 > 148 ? (3 - crkDiff) * 56 : 0;

      // クールスレート灰〜冷灰漆喰トーン（茶色一辺倒を脱却する #464d57〜#686e76）
      const toneQ8 = (macQ8 * 124 + medQ8 * 68 + trowelQ8 * 38 + gritQ8 * 26) >> 8;
      const warmPatch = macQ8 > 150 ? (macQ8 - 150) >> 3 : 0;

      const cr = clampLut[256 + 68 + ((32 * toneQ8) >> 8) + warmPatch - (crackQ8 >> 2)];
      const cg = clampLut[256 + 73 + ((33 * toneQ8) >> 8) + (warmPatch >> 1) - (crackQ8 >> 2)];
      const cb = clampLut[256 + 81 + ((33 * toneQ8) >> 8) - (crackQ8 >> 2)];
      u32M[p] = (-16777216 | (cb << 16) | (cg << 8) | cr);

      const bumpVal = 374 + ((trowelQ8 * 42 + gritQ8 * 38 - crackQ8 * 64) >> 8);
      u32B[p] = grayLut[bumpVal];

      let rByte = 224 + ((gritQ8 * 18 + (256 - trowelQ8) * 10) >> 8);
      if (rByte < 224) rByte = 224;
      else if (rByte > 252) rByte = 252;
      u32R[p] = grayLut[256 + rByte];
    }
  }

  commitImageData(buf);
  return {
    map: finalizeCanvasTexture(THREE, buf.cMap, 2, 2, true),
    bumpMap: finalizeCanvasTexture(THREE, buf.cBump, 2, 2, false),
    roughnessMap: finalizeCanvasTexture(THREE, buf.cRough, 2, 2, false)
  };
}

/**
 * 12.【新設】乱石積み・切石腰壁（ダド）プロシージャルテクスチャ（1024×1024, repeat(2, 1)）
 * 段高の異なる4段コース×各段5〜7個の不揃い切石、玄武岩灰 #3b4048 〜 砂岩灰褐 #56524c、roughnessMap 212..250
 */
function buildAshlarCourseLut(width) {
  const courseBoundsY = [0.0, 0.285, 0.515, 0.785, 1.0];
  const courseCols = [5, 7, 6, 5];
  const MAX_S_COLS = 8;

  const stR = new Int32Array(4 * MAX_S_COLS);
  const stG = new Int32Array(4 * MAX_S_COLS);
  const stB = new Int32Array(4 * MAX_S_COLS);
  const stRough = new Int32Array(4 * MAX_S_COLS);

  const colIdxLut = new Uint8Array(4 * width);
  const dx16Lut = new Uint16Array(4 * width);

  for (let r = 0; r < 4; r++) {
    const nCols = courseCols[r];
    const wArr = new Float64Array(nCols);
    let sumW = 0.0;
    for (let c = 0; c < nCols; c++) {
      wArr[c] = 0.72 + hashCell(c, r, 107) * 0.56;
      sumW += wArr[c];
      const mix = hashCell(c, r, 149);
      const val = 0.88 + hashCell(c, r, 181) * 0.24;
      const k = (r << 3) | c;
      stR[k] = ((57.0 + mix * 27.0) * val) | 0;
      stG[k] = ((62.0 + mix * 18.0) * val) | 0;
      stB[k] = ((71.0 + mix * 4.0) * val) | 0;
      stRough[k] = (212 + hashCell(c, r, 211) * 20) | 0;
    }

    const bnds16 = new Int32Array(nCols + 1);
    let acc = 0.0;
    for (let c = 0; c < nCols; c++) {
      bnds16[c] = ((acc / sumW) * 65536.0) | 0;
      acc += wArr[c];
    }
    bnds16[nCols] = 65536;
    const offPx = ((r * 0.29 + hashCell(r, 9, 227) * 0.14 + 1.0) * width) | 0;
    const step16 = (65536 / width) | 0;
    let cc = 0;
    for (let xi = 0; xi < width; xi++) {
      const u16 = xi * step16 + (step16 >> 1);
      while (cc < nCols - 1 && u16 >= bnds16[cc + 1]) cc++;
      const dL = u16 - bnds16[cc];
      const dR = bnds16[cc + 1] - u16;
      const phys = (dL < dR ? dL : dR) * 6;
      const xDest = (xi - offPx + (width << 2)) & (width - 1);
      colIdxLut[r * width + xDest] = cc;
      dx16Lut[r * width + xDest] = phys > 32768 ? 32768 : phys;
    }
  }

  const V_LUT_LEN = 4096;
  const vRowLut = new Uint8Array(V_LUT_LEN);
  const vDy16Lut = new Uint16Array(V_LUT_LEN);
  for (let vi = 0; vi < V_LUT_LEN; vi++) {
    const vf = (vi + 0.5) / V_LUT_LEN;
    let rr = 0;
    while (rr < 3 && vf >= courseBoundsY[rr + 1]) rr++;
    const cs = courseBoundsY[rr + 1] - courseBoundsY[rr];
    const lv = (vf - courseBoundsY[rr]) / cs;
    const deV = lv < 0.5 ? lv : 1.0 - lv;
    vRowLut[vi] = rr;
    vDy16Lut[vi] = Math.min(32768, (deV * (cs * 4.0) * 65536.0) | 0);
  }
  return { stR, stG, stB, stRough, colIdxLut, dx16Lut, vRowLut, vDy16Lut };
}

export function generateAshlarRubbleStoneTextures(THREE, width = 1024, height = 1024) {
  const buf = makeCanvasBuffers(width, height);
  const u32M = buf.u32M;
  const u32B = buf.u32B;
  const u32R = buf.u32R;
  const fbmA = FBM_A_Q8;
  const fbmB = FBM_B_Q8;
  const sand = SAND_Q8;
  const grayLut = GRAY_PACK_U32;
  const clampLut = CLAMP_LUT;

  const lut = buildAshlarCourseLut(width);
  const stR = lut.stR;
  const stG = lut.stG;
  const stB = lut.stB;
  const stRough = lut.stRough;
  const colIdxLut = lut.colIdxLut;
  const dx16Lut = lut.dx16Lut;
  const vRowLut = lut.vRowLut;
  const vDy16Lut = lut.vDy16Lut;
  const vStep = (4096 / height) | 0;
  const wMask = width - 1;

  let p = 0;
  for (let y = 0; y < height; y++) {
    const vBaseIdx = y * vStep;
    const rowWarp = (((y >> 1) & 255) << 8);
    const rowGrit = ((y & 255) << 8);
    const rowMacro = (((y >> 2) & 255) << 8);

    for (let x = 0; x < width; x++, p++) {
      const xHalf = (x >> 1) & 255;
      const warpQ8 = fbmA[rowWarp | xHalf];
      const gritQ8 = sand[rowGrit | (x & 255)];
      const chisQ8 = fbmB[rowMacro | xHalf];

      const vIdx = (vBaseIdx + ((warpQ8 - 128) >> 1)) & 4095;
      const r = vRowLut[vIdx];
      const dy16 = vDy16Lut[vIdx];
      const wx = (x + ((warpQ8 - 128) >> 4) + width) & wMask;
      const rOff = r * width + wx;
      const dx16 = dx16Lut[rOff];
      const edge16 = dx16 < dy16 ? dx16 : dy16;
      const joint16 = 2500 + ((chisQ8 - 128) << 3);

      if (edge16 < joint16) {
        const mShade = 152 + ((gritQ8 * 96) >> 8);
        u32M[p] = -16777216 | (((50 * mShade) >> 8) << 16) | (((46 * mShade) >> 8) << 8) | ((44 * mShade) >> 8);
        u32B[p] = grayLut[276 + ((gritQ8 * 34) >> 8)];
        u32R[p] = grayLut[496 + (gritQ8 >> 5)];
      } else {
        const span = edge16 - joint16;
        const bevelQ8 = span < 6400 ? (span * 10) >> 8 : 256;
        const surfQ8 = ((196 + ((chisQ8 * 48 + gritQ8 * 36) >> 8)) * (198 + ((bevelQ8 * 58) >> 8))) >> 8;
        const sk = (r << 3) | colIdxLut[rOff];
        const cr = clampLut[256 + ((stR[sk] * surfQ8) >> 8)];
        const cg = clampLut[256 + ((stG[sk] * surfQ8) >> 8)];
        const cb = clampLut[256 + ((stB[sk] * surfQ8) >> 8)];
        u32M[p] = -16777216 | (cb << 16) | (cg << 8) | cr;
        u32B[p] = grayLut[346 + ((bevelQ8 * 72 + (chisQ8 - 128) * 48 + (gritQ8 - 128) * 34) >> 8)];

        let rByte = stRough[sk] + ((gritQ8 * 18) >> 8);
        if (rByte < 212) rByte = 212;
        else if (rByte > 250) rByte = 250;
        u32R[p] = grayLut[256 + rByte];
      }
    }
  }

  commitImageData(buf);
  return {
    map: finalizeCanvasTexture(THREE, buf.cMap, 2, 1, true),
    bumpMap: finalizeCanvasTexture(THREE, buf.cBump, 2, 1, false),
    roughnessMap: finalizeCanvasTexture(THREE, buf.cRough, 2, 1, false)
  };
}

/**
 * 13.【新設】経年オイルドレザー（ふいご・鍛冶エプロン・防振革パッド：512×512, repeat(1, 1)）
 * 焦茶〜赤茶 (#2b1a12 .. #4e3121)、シボ凹凸バンプと折り山擦れ明度ムラ、roughnessMap 135..214
 */
export function generateAgedLeatherTextures(THREE, width = 512, height = 512) {
  const buf = makeCanvasBuffers(width, height);
  const u32M = buf.u32M;
  const u32B = buf.u32B;
  const u32R = buf.u32R;
  const fbmA = FBM_A_Q8;
  const fbmB = FBM_B_Q8;
  const sand = SAND_Q8;
  const grayLut = GRAY_PACK_U32;
  const clampLut = CLAMP_LUT;

  let p = 0;
  for (let y = 0; y < height; y++) {
    const rowPebA = (((y << 1) & 255) << 8);
    const rowPebB = ((((y << 1) + 73) & 255) << 8);
    const rowCrease = (((y >> 1) & 255) << 8);
    const rowWear = ((((y >> 1) + 129) & 255) << 8);

    for (let x = 0; x < width; x++, p++) {
      // 高周波セル風シボ（稜線折り返しノイズ合成）
      const s1 = sand[rowPebA | ((x << 1) & 255)];
      const s2 = sand[rowPebB | (((x << 1) + 97) & 255)];
      const d1 = s1 > 128 ? s1 - 128 : 128 - s1;
      const d2 = s2 > 128 ? s2 - 128 : 128 - s2;
      const pebbleQ8 = 256 - ((d1 + d2) << 1); // シボ膨らみ中央で高く、シボ溝で低い (0..256)
      const grainCell = pebbleQ8 < 0 ? 0 : pebbleQ8;

      const creaseN = fbmB[rowCrease | ((x >> 1) & 255)];
      const wearQ8 = fbmA[rowWear | ((x >> 1) & 255)];
      const ridgeQ8 = (wearQ8 * 165 + creaseN * 91) >> 8;

      const cr = clampLut[256 + 43 + ((35 * ridgeQ8 + 10 * grainCell) >> 8)];
      const cg = clampLut[256 + 26 + ((23 * ridgeQ8 + 6 * grainCell) >> 8)];
      const cb = clampLut[256 + 18 + ((15 * ridgeQ8 + 4 * grainCell) >> 8)];
      u32M[p] = (-16777216 | (cb << 16) | (cg << 8) | cr);

      u32B[p] = grayLut[345 + ((grainCell * 78 + (creaseN - 128) * 42) >> 8)];

      // 折り山 135（鈍い革艶）.. シボ谷 214（マット）
      let rByte = 214 - ((ridgeQ8 * 52 + grainCell * 27) >> 8);
      if (rByte < 135) rByte = 135;
      else if (rByte > 214) rByte = 214;
      u32R[p] = grayLut[256 + rByte];
    }
  }

  commitImageData(buf);
  return {
    map: finalizeCanvasTexture(THREE, buf.cMap, 1, 1, true),
    bumpMap: finalizeCanvasTexture(THREE, buf.cBump, 1, 1, false),
    roughnessMap: finalizeCanvasTexture(THREE, buf.cRough, 1, 1, false)
  };
}

/**
 * 14.【新設】煤と結露のにじみを持つ曇り窓ガラス（512×512, ClampToEdge）
 * 中央ほど透明で滑らか (alpha 62, roughness 32)、窓桟四辺ほど煤と結露水滴で曇る (alpha 184, roughness 192)
 */
function buildWindowEdgeLuts(width, height) {
  const duLut = new Uint16Array(width);
  for (let x = 0; x < width; x++) {
    const u = (x + 0.5) / width;
    const du = u < 0.5 ? u : 1.0 - u;
    const v = ((du / 0.34) * 256.0) | 0;
    duLut[x] = v > 256 ? 256 : v;
  }
  const dvLut = new Uint16Array(height);
  const dewLut = new Uint16Array(height);
  for (let y = 0; y < height; y++) {
    const vf = (y + 0.5) / height;
    const dv = vf < 0.5 ? vf : 1.0 - vf;
    const v = ((dv / 0.34) * 256.0) | 0;
    dvLut[y] = v > 256 ? 256 : v;
    dewLut[y] = y > height * 0.72 ? (((y - height * 0.72) / (height * 0.28)) * 72.0) | 0 : 0;
  }
  return { duLut, dvLut, dewLut };
}

export function generateSootyWindowGlassTextures(THREE, width = 512, height = 512) {
  const buf = makeCanvasBuffers(width, height, true);
  const u32M = buf.u32M;
  const u32B = buf.u32B;
  const u32R = buf.u32R;
  const u32A = buf.u32E;
  const fbmA = FBM_A_Q8;
  const fbmB = FBM_B_Q8;
  const sand = SAND_Q8;
  const grayLut = GRAY_PACK_U32;
  const clampLut = CLAMP_LUT;
  const { duLut, dvLut, dewLut } = buildWindowEdgeLuts(width, height);

  let p = 0;
  for (let y = 0; y < height; y++) {
    const dvQ8 = dvLut[y];
    const dewQ8 = dewLut[y];
    const rowA = (((y >> 1) & 255) << 8);
    const rowS = ((y & 255) << 8);

    for (let x = 0; x < width; x++, p++) {
      const duQ8 = duLut[x];
      const invEdge = 256 - (duQ8 < dvQ8 ? duQ8 : dvQ8);
      const nAQ8 = fbmA[rowA | ((x >> 1) & 255)];
      const nBQ8 = fbmB[rowA | ((x + 41) & 255)];
      const dropQ8 = sand[rowS | (x & 255)];

      const sqQ8 = (invEdge * invEdge) >> 8;
      let grimeQ8 = ((sqQ8 * (184 + ((nAQ8 * 140) >> 8))) >> 8) + ((dewQ8 * nBQ8) >> 8);
      if (grimeQ8 > 256) grimeQ8 = 256;
      const dewDrop = dropQ8 > 186 ? (((dropQ8 - 186) * grimeQ8) >> 8) : 0;

      const cr = clampLut[256 + 78 - ((grimeQ8 * 30) >> 8) + (dewDrop >> 1)];
      const cg = clampLut[256 + 96 - ((grimeQ8 * 34) >> 8) + (dewDrop >> 1)];
      const cb = clampLut[256 + 118 - ((grimeQ8 * 40) >> 8) + (dewDrop >> 1)];
      u32M[p] = -16777216 | (cb << 16) | (cg << 8) | cr;
      u32B[p] = grayLut[384 + (dewDrop >> 1) + ((grimeQ8 * 18) >> 8)];

      let rByte = 32 + ((grimeQ8 * 160) >> 8);
      if (rByte < 32) rByte = 32;
      else if (rByte > 192) rByte = 192;
      u32R[p] = grayLut[256 + rByte];

      let aByte = 62 + ((grimeQ8 * 122) >> 8) + (dewDrop >> 2);
      if (aByte < 62) aByte = 62;
      else if (aByte > 184) aByte = 184;
      u32A[p] = grayLut[256 + aByte];
    }
  }

  commitImageData(buf);
  return {
    map: finalizeCanvasTexture(THREE, buf.cMap, 1, 1, true, 8, true),
    bumpMap: finalizeCanvasTexture(THREE, buf.cBump, 1, 1, false, 8, true),
    roughnessMap: finalizeCanvasTexture(THREE, buf.cRough, 1, 1, false, 8, true),
    alphaMap: finalizeCanvasTexture(THREE, buf.cEmissive, 1, 1, false, 8, true)
  };
}

/**
 * 接地部の接触影（AOデカール）用プロシージャル放射減衰テクスチャ（256×256）
 */
export function generateContactShadowAOTexture(THREE, size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    size * 0.04,
    size * 0.5,
    size * 0.5,
    size * 0.5
  );
  grad.addColorStop(0.0, 'rgba(4, 5, 8, 0.90)');
  grad.addColorStop(0.45, 'rgba(5, 6, 10, 0.54)');
  grad.addColorStop(0.78, 'rgba(6, 8, 12, 0.18)');
  grad.addColorStop(1.0, 'rgba(6, 8, 12, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  return finalizeCanvasTexture(THREE, canvas, 1, 1, false, 4, true);
}

/**
 * 建築入隅AOストリップ用 片側濃黒アルファ減衰グラデーションテクスチャ（128×64）
 * v = 0 (入隅接合線) で濃黒 → v = 1 (壁・床側) で透明へ滑らかに減衰
 */
export function generateCornerAOStripTexture(THREE, width = 128, height = 64) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(width, height);
  const u32 = new Uint32Array(img.data.buffer);

  let p = 0;
  for (let y = 0; y < height; y++) {
    // Canvas y=0 が UV v=1 (外側透明)、y=height-1 が UV v=0 (入隅濃黒)
    const t = y / Math.max(1, height - 1);
    const baseFalloff = Math.pow(t, 2.15);
    for (let x = 0; x < width; x++, p++) {
      const n = FBM_A_Q8[((y & 255) << 8) | ((x * 2) & 255)] * (1.0 / 256.0);
      const alpha = Math.max(0.0, Math.min(1.0, baseFalloff * (0.86 + n * 0.24)));
      const aByte = (alpha * 242.0) | 0;
      u32[p] = ((aByte << 24) | (8 << 16) | (6 << 8) | 4) >>> 0;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 水桶周囲の石畳に広がる不規則な濡れ水染みデカールテクスチャ（256×256）
 */
export function generateWaterStainDecalTexture(THREE, size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const u32 = new Uint32Array(img.data.buffer);
  const inv = 1.0 / size;

  let p = 0;
  for (let y = 0; y < size; y++) {
    const dy = (y * inv - 0.5) * 2.0;
    const rowA = (((y + 77) & 255) << 8);
    for (let x = 0; x < size; x++, p++) {
      const dx = (x * inv - 0.5) * 2.0;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const n = FBM_A_Q8[rowA | ((x + 31) & 255)] * (1.0 / 256.0);
      const warpedR = dist + (n - 0.5) * 0.36;
      const alpha =
        warpedR < 0.52 ? 0.78 : warpedR < 0.96 ? (1.0 - (warpedR - 0.52) / 0.44) * 0.78 : 0.0;
      const aByte = CLAMP_LUT[((alpha * 255.0) | 0) + 256];
      u32[p] = ((aByte << 24) | (18 << 16) | (13 << 8) | 8) >>> 0;
    }
  }
  ctx.putImageData(img, 0, 0);
  return finalizeCanvasTexture(THREE, canvas, 1, 1, false, 4, true);
}

/**
 * 窓外の煙突宵煙・外灯ハロー用 ソフトプルームテクスチャ（128×128）
 */
export function generateSoftSmokePlumeTexture(THREE, size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const u32 = new Uint32Array(img.data.buffer);
  const inv = 1.0 / size;

  let p = 0;
  for (let y = 0; y < size; y++) {
    const v = y * inv; // 0(top) .. 1(bottom chimney mouth)
    const widthSpread = 0.24 + (1.0 - v) * 0.58;
    const vFade = Math.sin(v * Math.PI);
    const rowN = (((y * 2) & 255) << 8);
    for (let x = 0; x < size; x++, p++) {
      const u = x * inv - 0.5 + Math.sin(v * 5.0) * 0.08 * (1.0 - v);
      const radial = Math.max(0.0, 1.0 - Math.abs(u) / (widthSpread * 0.5));
      const n = FBM_A_Q8[rowN | ((x * 2) & 255)] * (1.0 / 256.0);
      const a = Math.max(0.0, Math.min(1.0, radial * radial * vFade * (0.55 + n * 0.55)));
      const aByte = (a * 145.0) | 0;
      u32[p] = ((aByte << 24) | (168 << 16) | (152 << 8) | 142) >>> 0;
    }
  }
  ctx.putImageData(img, 0, 0);
  return finalizeCanvasTexture(THREE, canvas, 1, 1, false, 2, true);
}

/**
 * 金属鏡面反射用のプロシージャル工房環境マップ生成（PMREMGenerator）
 * - 手前上空の frontCoolStrip を削除し非金属上面の白被りグレアを根絶
 * - skyPanel = 0x0d1522、floorBounce = 0x060504 に引き締め、金属ねじ山に鋭い窓方向ハイライトを走らせる
 */
export function generateWorkshopEnvironmentMap(THREE, renderer) {
  if (!THREE.PMREMGenerator) return null;
  const prevTarget = renderer.getRenderTarget();
  const pmrem = new THREE.PMREMGenerator(renderer);
  if (pmrem.compileEquirectangularShader) {
    pmrem.compileEquirectangularShader();
  }

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x060a12);

  const skyPanel = new THREE.Mesh(
    new THREE.SphereGeometry(12, 24, 16),
    new THREE.MeshBasicMaterial({ color: 0x0d1522, side: THREE.BackSide })
  );
  envScene.add(skyPanel);

  const windowLightMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(4.8, 3.0),
    new THREE.MeshBasicMaterial({ color: 0xdcecff, side: THREE.DoubleSide })
  );
  windowLightMesh.position.set(2.8, 4.5, -6.4);
  windowLightMesh.lookAt(0, 0, 0);
  envScene.add(windowLightMesh);

  const windowCoreMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 1.6),
    new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })
  );
  windowCoreMesh.position.set(2.75, 4.48, -6.32);
  windowCoreMesh.lookAt(0, 0, 0);
  envScene.add(windowCoreMesh);

  // 旋盤作業灯方向の小さな暖色ポイント反射アクセント
  const taskWarmAccent = new THREE.Mesh(
    new THREE.PlaneGeometry(1.1, 0.9),
    new THREE.MeshBasicMaterial({ color: 0xffdca8, side: THREE.DoubleSide })
  );
  taskWarmAccent.position.set(4.2, 3.8, 1.6);
  taskWarmAccent.lookAt(0, 0, 0);
  envScene.add(taskWarmAccent);

  const forgeGlowMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2.8, 2.0),
    new THREE.MeshBasicMaterial({ color: 0xff6214, side: THREE.DoubleSide })
  );
  forgeGlowMesh.position.set(-5.2, 1.35, -2.0);
  forgeGlowMesh.lookAt(0, 0, 0);
  envScene.add(forgeGlowMesh);

  const floorBounce = new THREE.Mesh(
    new THREE.CircleGeometry(10, 24),
    new THREE.MeshBasicMaterial({ color: 0x060504, side: THREE.DoubleSide })
  );
  floorBounce.rotation.x = -Math.PI * 0.5;
  floorBounce.position.y = -3.0;
  envScene.add(floorBounce);

  const rt = pmrem.fromScene(envScene, 0.03);
  pmrem.dispose();
  renderer.setRenderTarget(prevTarget);
  return rt.texture;
}
