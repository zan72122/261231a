/**
 * js/textures.js
 * 実行時プロシージャルPBRテクスチャ生成モジュール（全10種素材 + 接触AO・水染み + PMREM環境マップ）
 * 外部画像不使用・Float32Array周期ノイズ基底＋Uint16Array固定小数点LUT＋整数Math.imul＋ImageData再利用により
 * 全テクスチャ（1024×1024×3種 + 512×512×7種 + デカール2種）の初期生成合計 200ms 以内を余裕で達成する。
 */

const LUT_SIZE = 256;
const LUT_MASK = 255;

const CLAMP_LUT = new Uint8Array(1024);
const GRAY_PACK_U32 = new Uint32Array(1024);
for (let i = 0; i < 1024; i++) {
  const v = i - 256;
  const b = v < 0 ? 0 : v > 255 ? 255 : v;
  CLAMP_LUT[i] = b;
  GRAY_PACK_U32[i] = (0xff000000 | (b << 16) | (b << 8) | b) >>> 0;
}

const SIN_Q8 = new Uint16Array(1024);
const CATHEDRAL_Q8 = new Uint16Array(1024);
for (let i = 0; i < 1024; i++) {
  const s = 0.5 + 0.5 * Math.sin((i / 1024) * Math.PI * 2.0);
  SIN_Q8[i] = (s * 256.0 + 0.5) | 0;
  CATHEDRAL_Q8[i] = (Math.pow(s, 0.72) * 256.0 + 0.5) | 0;
}

// 半径二乗 r2 in [0..0.5] から直接 sqrt(r2) を引く高速平方根LUT (2048分割)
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

// モジュール読み込み時に一度だけ軽量LUTを初期化（初回テクスチャ生成時のスパイクをゼロ化）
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
for (let y = 0; y < LUT_SIZE; y++) {
  const tv = y / LUT_SIZE;
  const rOff = y << 8;
  for (let x = 0; x < LUT_SIZE; x++) {
    const tu = x / LUT_SIZE;
    const vs = sampleSmooth256(_rawB, tu * 8.0, tv * 65.0);
    OAK_VESSEL_Q8[rOff + x] = vs < 0.27 ? (((0.27 - vs) * (1.0 / 0.27)) * 256.0) | 0 : 0;
    OAK_RAY_Q8[rOff + x] = (sampleSmooth256(_rawC, tu * 24.0, tv * 35.0) * 256.0) | 0;
  }
}

function hashCell(cx, cy, seed = 17) {
  let h = Math.imul(cx + 131, 374761393) ^ Math.imul(cy + 257, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

function finalizeCanvasTexture(THREE, canvas, repeatX, repeatY, isColorMap) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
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

// 解像度別ワークImageDataキャッシュ（putImageDataはキャンバスへ同期コピーするため安全に再利用できGC負荷を激減させる）
const _scratchPool = new Map();

function getScratchBuffers(ctxSample, width, height, withEmissive) {
  const key = `${width}x${height}`;
  let entry = _scratchPool.get(key);
  if (!entry) {
    const imgMap = ctxSample.createImageData(width, height);
    const imgBump = ctxSample.createImageData(width, height);
    const imgRough = ctxSample.createImageData(width, height);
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
  if (withEmissive && !entry.imgEmissive) {
    entry.imgEmissive = ctxSample.createImageData(width, height);
    entry.u32E = new Uint32Array(entry.imgEmissive.data.buffer);
  }
  return entry;
}

function makeCanvasBuffers(width, height, withEmissive = false) {
  const cMap = document.createElement('canvas');
  const cBump = document.createElement('canvas');
  const cRough = document.createElement('canvas');
  cMap.width = cBump.width = cRough.width = width;
  cMap.height = cBump.height = cRough.height = height;

  const ctxM = cMap.getContext('2d');
  const ctxB = cBump.getContext('2d');
  const ctxR = cRough.getContext('2d');
  const scratch = getScratchBuffers(ctxM, width, height, withEmissive);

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

  if (withEmissive) {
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
 * 1. 石畳と鍛冶場の煤土・油染み地面（1024×1024, repeat(3, 3)）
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
      stR[k] = (53.0 + 19.0 * mix + sv) | 0;
      stG[k] = (57.0 + 7.0 * mix + sv * 0.8) | 0;
      stB[k] = (64.0 - 7.0 * mix + sv * 0.9) | 0;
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

    let warpX = 0;
    let gy16 = 0;
    let nx = 0;
    for (let x = 0; x < width; x++, p++) {
      if ((x & 1) === 0) {
        warpX = (fbmA[rowWarpA | ((x >> 1) & 255)] - 128) * 26;
        if ((x & 3) === 0) {
          nx = (x >> 2) & 255;
          const warpY = (fbmB[rowWarpB | ((nx + 71) & 255)] - 128) * 26;
          gy16 = ((v16 + warpY) & 65535) * 9;
        }
      }
      const cellY = gy16 >> 16;
      const fy16 = gy16 & 65535;
      const dyEdge = fy16 < 32768 ? fy16 : 65536 - fy16;

      const gx16 = ((x * stepX + warpX + (cellY & 1) * stagger16) & 65535) * 9;
      const cellX = gx16 >> 16;
      const fx16 = gx16 & 65535;
      const dxEdge = fx16 < 32768 ? fx16 : 65536 - fx16;
      const edge16 = dxEdge < dyEdge ? dxEdge : dyEdge;

      const microQ8 = fbmB[rowMicro | (x & 255)];
      const joint16 = 4718 + ((microQ8 - 128) << 3);

      if (edge16 < joint16) {
        const dirtQ8 = 141 + ((microQ8 * 115) >> 8);
        u32M[p] = (0xff000000 | (((22 * dirtQ8) >> 8) << 16) | (((23 * dirtQ8) >> 8) << 8) | ((25 * dirtQ8) >> 8)) >>> 0;
        u32B[p] = grayLut[274 + ((microQ8 * 34) >> 8)];
        u32R[p] = grayLut[491 + ((microQ8 * 17) >> 8)];
      } else {
        const span = edge16 - joint16;
        const domeQ8 = span < 12190 ? (span * 21) >> 10 : 256;
        const oilQ8 = fbmA[rowOil | ((nx + 37) & 255)];
        const oilWetQ8 = oilQ8 > 146 ? (oilQ8 < 210 ? (oilQ8 - 146) << 2 : 256) : 0;
        const shadeQ8 = ((((195 + ((microQ8 * 92) >> 8)) * (200 + ((domeQ8 * 66) >> 8))) >> 8) * (256 - ((oilWetQ8 * 87) >> 8))) >> 8;

        const sk = cellY * 9 + cellX;
        const cr = (stR[sk] * shadeQ8) >> 8;
        const cg = (stG[sk] * shadeQ8) >> 8;
        const cb = (stB[sk] * shadeQ8) >> 8;
        u32M[p] = (0xff000000 | (cb << 16) | (cg << 8) | cr) >>> 0;
        u32B[p] = grayLut[344 + ((domeQ8 * 118 + (microQ8 - 128) * 46) >> 8)];
        const dryR = 182 + ((microQ8 * 44) >> 8);
        const wetR = 86 + ((microQ8 * 36) >> 8);
        u32R[p] = grayLut[256 + dryR + (((wetR - dryR) * oilWetQ8) >> 8)];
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
 * 2. 古材ダークオーク木目（1024×1024, repeat(1, 1)）
 */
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

  const knots = [
    { ku: 0.21, kv: 0.31, rOuter2: 0.048 * 0.048 * 10.0, invR2: 1.0 / (0.048 * 0.048), str: 810 },
    { ku: 0.59, kv: 0.72, rOuter2: 0.056 * 0.056 * 10.0, invR2: 1.0 / (0.056 * 0.056), str: 930 },
    { ku: 0.84, kv: 0.23, rOuter2: 0.040 * 0.040 * 10.0, invR2: 1.0 / (0.040 * 0.040), str: 720 }
  ];

  const invW = 1.0 / width;
  const invH = 1.0 / height;
  const archPhase = new Int32Array(width);
  for (let x = 0; x < width; x++) {
    const u = x * invW;
    archPhase[x] = ((Math.sin(u * Math.PI * 2.0) * 0.65 + Math.cos(u * Math.PI * 4.0 + 0.7) * 0.22) * 1024.0 + 65536.0) | 0;
  }

  let p = 0;
  for (let y = 0; y < height; y++) {
    const v = y * invH;
    const baseVPhase = (v * 7680.0) | 0;
    const rowFiber = (((y << 2) & 255) << 8);
    const rowWarp = (((y >> 1) & 255) << 8);
    const rowWear = ((((y >> 2) + 37) & 255) << 8);

    const activeKnots = [];
    for (let k = 0; k < 3; k++) {
      let dv = v - knots[k].kv;
      if (dv > 0.5) dv -= 1.0;
      else if (dv < -0.5) dv += 1.0;
      const dv2s = dv * dv * 1.65;
      if (dv2s < knots[k].rOuter2) {
        const dxMax = Math.sqrt((knots[k].rOuter2 - dv2s) / 0.42);
        activeKnots.push({
          kn: knots[k],
          dv2s,
          sign: dv >= 0 ? 1 : -1,
          xMin: ((knots[k].ku - dxMax) * width) | 0,
          xMax: ((knots[k].ku + dxMax) * width) | 0
        });
      }
    }
    const akLen = activeKnots.length;

    if (akLen === 0) {
      // 節のない行は完全分岐ゼロ高速パス
      for (let x = 0; x < width; x++, p++) {
        const xQuarter = x >> 2;
        const warpQ8 = fbmA[rowWarp | (xQuarter & 255)];
        const cathQ8 = cathLut[(baseVPhase + archPhase[x] + ((warpQ8 * 1894) >> 8)) & 1023];

        const fIdx = rowFiber | ((x << 2) & 255);
        const poreQ8 = vesselLut[fIdx];
        const rayQ8 = rayLut[fIdx];
        const wearQ8 = fbmB[rowWear | ((xQuarter + 83) & 255)];

        const mixQ8 = (((cathQ8 * 189 + rayQ8 * 67) >> 8) * (256 - ((poreQ8 * 184) >> 8))) >> 8;
        const sheenQ8 = 225 + ((wearQ8 * 66) >> 8);
        const cr = ((52 + (mixQ8 >> 2)) * sheenQ8) >> 8;
        const cg = ((32 + ((44 * mixQ8) >> 8)) * sheenQ8) >> 8;
        const cb = ((18 + ((27 * mixQ8) >> 8)) * sheenQ8) >> 8;
        u32M[p] = (0xff000000 | (cb << 16) | (cg << 8) | cr) >>> 0;

        let poreLateQ8 = (poreQ8 * 218 + (256 - cathQ8) * 108) >> 8;
        if (poreLateQ8 > 256) poreLateQ8 = 256;
        u32B[p] = grayLut[408 - ((poreQ8 * 92 - (cathQ8 - 128) * 44 - (rayQ8 - 128) * 24) >> 8)];
        u32R[p] = grayLut[374 + ((poreLateQ8 * 110 - wearQ8 * 14) >> 8)];
      }
    } else {
      for (let x = 0; x < width; x++, p++) {
        let knotPhaseShift = 0;
        let knotCoreQ8 = 0;
        let knotRingQ8 = 0;

        for (let k = 0; k < akLen; k++) {
          const ak = activeKnots[k];
          if (x >= ak.xMin && x <= ak.xMax) {
            const kn = ak.kn;
            const du = x * invW - kn.ku;
            const d2 = du * du * 0.42 + ak.dv2s;
            if (d2 < kn.rOuter2) {
              const norm2 = d2 * kn.invR2;
              const tFall = 1.0 - norm2 * 0.1;
              knotPhaseShift += (ak.sign * tFall * tFall * tFall * kn.str) | 0;
              if (norm2 < 1.0) {
                const distNorm = Math.sqrt(norm2);
                const kt = ((1.0 - distNorm) * 256.0) | 0;
                if (kt > knotCoreQ8) knotCoreQ8 = kt;
                knotRingQ8 = SIN_Q8[((distNorm * 3584.0) | 0) & 1023];
              }
            }
          }
        }

        const xQuarter = x >> 2;
        const warpQ8 = fbmA[rowWarp | (xQuarter & 255)];
        const cathQ8 = cathLut[(baseVPhase + knotPhaseShift + archPhase[x] + ((warpQ8 * 1894) >> 8)) & 1023];

        const fIdx = rowFiber | ((x << 2) & 255);
        const poreQ8 = vesselLut[fIdx];
        const rayQ8 = rayLut[fIdx];
        const wearQ8 = fbmB[rowWear | ((xQuarter + 83) & 255)];

        let mixQ8 = (((cathQ8 * 189 + rayQ8 * 67) >> 8) * (256 - ((poreQ8 * 184) >> 8))) >> 8;
        if (knotCoreQ8 > 0) {
          const kToneQ8 = 41 + ((knotRingQ8 * 61) >> 8);
          const kWeight = (knotCoreQ8 * 210) >> 8;
          mixQ8 = (mixQ8 * (256 - kWeight) + kToneQ8 * kWeight) >> 8;
        }

        const sheenQ8 = 225 + ((wearQ8 * 66) >> 8);
        const cr = ((52 + (mixQ8 >> 2)) * sheenQ8) >> 8;
        const cg = ((32 + ((44 * mixQ8) >> 8)) * sheenQ8) >> 8;
        const cb = ((18 + ((27 * mixQ8) >> 8)) * sheenQ8) >> 8;
        u32M[p] = (0xff000000 | (cb << 16) | (cg << 8) | cr) >>> 0;

        let poreLateQ8 = (poreQ8 * 218 + (256 - cathQ8) * 108 + knotCoreQ8 * 90) >> 8;
        if (poreLateQ8 > 256) poreLateQ8 = 256;
        u32B[p] = grayLut[408 - ((poreQ8 * 92 - (cathQ8 - 128) * 44 - (rayQ8 - 128) * 24 + (knotCoreQ8 << 5)) >> 8)];
        u32R[p] = grayLut[374 + ((poreLateQ8 * 110 - wearQ8 * 14) >> 8)];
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
 * 3. 耐火レンガ・古窯石積み（1024×1024, cols=8, rows=16＝128個固有レンガ, repeat(1, 1)）
 */
export function generateKilnBrickTextures(THREE, width = 1024, height = 1024) {
  const buf = makeCanvasBuffers(width, height);
  const u32M = buf.u32M;
  const u32B = buf.u32B;
  const u32R = buf.u32R;
  const fbmA = FBM_A_Q8;
  const fbmB = FBM_B_Q8;
  const clampLut = CLAMP_LUT;
  const grayLut = GRAY_PACK_U32;

  const bR = new Int32Array(128);
  const bG = new Int32Array(128);
  const bB = new Int32Array(128);
  const bRough = new Int32Array(128);
  const rowStag16 = new Int32Array(16);

  for (let r = 0; r < 16; r++) {
    rowStag16[r] = (((r & 1) * 0.5 + (hashCell(r, 3, 71) - 0.5) * 0.08 + 8) * 65536.0) | 0;
    for (let c = 0; c < 8; c++) {
      const hType = hashCell(c, r, 19);
      const shade = 0.82 + hashCell(c, r, 61) * 0.34;
      const k = (r << 3) | c;
      if (hType < 0.15) {
        bR[k] = (43.0 * shade) | 0;
        bG[k] = (29.0 * shade) | 0;
        bB[k] = (25.0 * shade) | 0;
        bRough[k] = 158;
      } else if (hType < 0.60) {
        bR[k] = (108.0 * shade) | 0;
        bG[k] = (56.0 * shade) | 0;
        bB[k] = (40.0 * shade) | 0;
        bRough[k] = 192;
      } else if (hType < 0.85) {
        bR[k] = (120.0 * shade) | 0;
        bG[k] = (74.0 * shade) | 0;
        bB[k] = (51.0 * shade) | 0;
        bRough[k] = 192;
      } else {
        bR[k] = (71.0 * shade) | 0;
        bG[k] = (60.0 * shade) | 0;
        bB[k] = (56.0 * shade) | 0;
        bRough[k] = 192;
      }
    }
  }

  const stepCol16 = ((8 * 65536) / width) | 0;
  const stepRow16 = ((16 * 65536) / height) | 0;

  let p = 0;
  for (let y = 0; y < height; y++) {
    const gy16 = y * stepRow16;
    const row = (gy16 >> 16) & 15;
    const fy16 = gy16 & 65535;
    const dy16 = fy16 < 32768 ? fy16 : 65536 - fy16;
    const stag16 = rowStag16[row];
    const rowBase = row << 3;
    const eyQ8 = dy16 < 10240 ? (dy16 * 25) >> 10 : 256;

    const rowGrit = ((y & 255) << 8);
    const rowJoint = ((((y >> 1) + 53) & 255) << 8);
    const rowDrip = ((((y >> 3) + 27) & 255) << 8);
    const rowEfflo = ((((y >> 2) + 131) & 255) << 8);
    const rowChip = ((((y << 1) + 73) & 255) << 8);

    let cachedJThreshY16 = 0;
    let cachedJThreshX16 = 0;
    let cachedSootQ8 = 256;
    let cachedEffloN = 0;
    for (let x = 0; x < width; x++, p++) {
      if ((x & 1) === 0) {
        const xHalf = x >> 1;
        const jWaveQ8 = fbmA[rowJoint | ((xHalf + 19) & 255)];
        cachedJThreshY16 = 2949 + jWaveQ8 * 11;
        cachedJThreshX16 = (cachedJThreshY16 * 141) >> 8;
        const dripQ8 = fbmA[rowDrip | ((xHalf + 15) & 255)];
        cachedSootQ8 = dripQ8 > 138 ? 256 - (dripQ8 < 252 ? dripQ8 - 138 : 118) : 256;
        if ((x & 3) === 0) {
          cachedEffloN = fbmA[rowEfflo | (((x >> 2) + 211) & 255)];
        }
      }
      const gx16 = x * stepCol16 + stag16;
      const col = (gx16 >> 16) & 7;
      const fx16 = gx16 & 65535;
      const dx16 = fx16 < 32768 ? fx16 : 65536 - fx16;

      const gritQ8 = fbmB[rowGrit | (x & 255)];
      const jThreshY16 = cachedJThreshY16;
      const jThreshX16 = cachedJThreshX16;
      const sootQ8 = cachedSootQ8;
      const effloN = cachedEffloN;
      const effloQ8 = effloN > 184 ? (((effloN - 184) * gritQ8) >> 7) : 0;

      if (dx16 < jThreshX16 || dy16 < jThreshY16) {
        const mQ8 = ((148 + ((gritQ8 * 123) >> 8)) * sootQ8) >> 8;
        const cr = clampLut[((56 * mQ8 + effloQ8 * 105) >> 8) + 256];
        const cg = clampLut[((52 * mQ8 + effloQ8 * 102) >> 8) + 256];
        const cb = clampLut[((48 * mQ8 + effloQ8 * 96) >> 8) + 256];
        u32M[p] = (0xff000000 | (cb << 16) | (cg << 8) | cr) >>> 0;
        u32B[p] = grayLut[288 + ((gritQ8 * 38) >> 8)];
        u32R[p] = grayLut[492 + (gritQ8 >> 4)];
      } else {
        const cSum16 = ((dx16 * 410) >> 8) + dy16;
        let chipped = false;
        if (cSum16 < 19200) {
          const proxQ8 = ((19200 - cSum16) * 14) >> 10;
          const chipQ8 = fbmB[rowChip | (((x << 1) + 41) & 255)];
          chipped = ((proxQ8 * chipQ8) >> 8) > 112;
        }

        const exQ8 = dx16 < 7168 ? (dx16 * 9) >> 8 : 256;
        const bevQ8 = exQ8 < eyQ8 ? exQ8 : eyQ8;

        let surfQ8 = ((((195 + ((gritQ8 * 107) >> 8)) * (210 + ((bevQ8 * 51) >> 8))) >> 8) * sootQ8) >> 8;
        if (chipped) surfQ8 = (surfQ8 * 184) >> 8;

        const bk = rowBase | col;
        const cr = clampLut[((bR[bk] * surfQ8 + effloQ8 * 88) >> 8) + 256];
        const cg = clampLut[((bG[bk] * surfQ8 + effloQ8 * 85) >> 8) + 256];
        const cb = clampLut[((bB[bk] * surfQ8 + effloQ8 * 80) >> 8) + 256];
        u32M[p] = (0xff000000 | (cb << 16) | (cg << 8) | cr) >>> 0;
        const baseBump = chipped ? 320 : 380 + ((bevQ8 * 38) >> 8);
        u32B[p] = grayLut[baseBump + (((gritQ8 - 128) * 86) >> 8)];
        u32R[p] = grayLut[256 + bRough[bk] + ((gritQ8 * 48) >> 8) + (chipped ? 22 : 0)];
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

      u32M[p] = (0xff000000 | ((89 + ((51 * mixQ8) >> 8)) << 16) | ((78 + ((47 * mixQ8) >> 8)) << 8) | (70 + ((45 * mixQ8) >> 8))) >>> 0;
      u32B[p] = GRAY_PACK_U32[360 + ((peenQ8 * 82 + (micQ8 - 128) * 34) >> 8)];
      let rough = 112 + (((256 - mixQ8) * 54 + (256 - peenQ8) * 22) >> 8);
      if (rough < 112) rough = 112;
      else if (rough > 188) rough = 188;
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
 * 5. 【新設】砂型鋳鉄専用プロシージャルテクスチャ（512×512）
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

      u32M[p] = (0xff000000 | ((40 + ((26 * mixQ8) >> 8)) << 16) | ((34 + ((24 * mixQ8) >> 8)) << 8) | (30 + ((22 * mixQ8) >> 8))) >>> 0;
      u32B[p] = GRAY_PACK_U32[392 + (((sandQ8 - 128) * 110 - pinQ8 * 88) >> 8)];
      let rough = 168 + (((256 - mixQ8) * 44 + pinQ8 * 16) >> 8);
      if (rough < 168) rough = 168;
      else if (rough > 228) rough = 228;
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
 * 6. 【新設】旋削・研磨鋼専用プロシージャルテクスチャ（512×512）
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

      u32M[p] = (0xff000000 | ((230 + ((25 * mixQ8) >> 8)) << 16) | ((217 + ((29 * mixQ8) >> 8)) << 8) | (208 + (mixQ8 >> 3))) >>> 0;
      u32B[p] = GRAY_PACK_U32[372 + (grooveQ8 >> 3)];
      let rough = 22 + (((256 - grooveQ8) * 30 + (256 - sheenQ8) * 12) >> 8);
      if (rough < 22) rough = 22;
      else if (rough > 64) rough = 64;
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

      const cr = CLAMP_LUT[366 + ((113 * polQ8) >> 8) - (verd >> 1)];
      const cg = CLAMP_LUT[339 + ((94 * polQ8 + verd * 180) >> 8)];
      const cb = CLAMP_LUT[294 + ((53 * polQ8) >> 8) + (verd >> 1)];
      u32M[p] = (0xff000000 | (cb << 16) | (cg << 8) | cr) >>> 0;
      u32B[p] = GRAY_PACK_U32[360 + ((grooveQ8 * 58 - patQ8 * 34) >> 8)];
      u32R[p] = GRAY_PACK_U32[304 + ((patQ8 * 117) >> 8)];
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
 * 8. 厚手帆布・工具敷き布用プロシージャルテクスチャ（512×512）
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
      const stainQ8 = oilQ8 > 148 ? (oilQ8 < 212 ? (oilQ8 - 148) << 2 : 256) : 0;
      const shadeQ8 = ((184 + ((weaveQ8 * 92) >> 8)) * (256 - ((stainQ8 * 112) >> 8))) >> 8;

      u32M[p] = (0xff000000 | (((67 * shadeQ8) >> 8) << 16) | (((74 * shadeQ8) >> 8) << 8) | ((61 * shadeQ8) >> 8)) >>> 0;
      u32B[p] = GRAY_PACK_U32[328 + ((weaveQ8 * 136) >> 8)];
      u32R[p] = GRAY_PACK_U32[494 - ((stainQ8 * 83 + weaveQ8 * 6) >> 8)];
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

      u32M[p] = (0xff000000 | ((43 + ((39 * waveQ8) >> 8)) << 16) | ((34 + ((33 * waveQ8) >> 8)) << 8) | (16 + ((20 * waveQ8) >> 8))) >>> 0;
      u32B[p] = GRAY_PACK_U32[352 + ((waveQ8 * 124) >> 8)];
      let rough = 10 + ((256 - waveQ8) >> 4);
      if (rough < 10) rough = 10;
      else if (rough > 26) rough = 26;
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
      u32M[p] = (0xff000000 | ((16 + ash) << 16) | ((17 + ash) << 8) | (20 + ash)) >>> 0;
      u32B[p] = GRAY_PACK_U32[328 + ((n1Q8 * 145 - fissQ8 * 68) >> 8)];
      u32R[p] = GRAY_PACK_U32[498 - ((glowQ8 * 34) >> 8)];

      if (glowQ8 <= 0) {
        u32E[p] = 0xff000000;
      } else if (glowQ8 < 92) {
        const er = (glowQ8 * 306) >> 8;
        const eg = (glowQ8 * 39) >> 8;
        const eb = (glowQ8 * 8) >> 8;
        u32E[p] = (0xff000000 | (eb << 16) | (eg << 8) | er) >>> 0;
      } else if (glowQ8 < 189) {
        const dg = glowQ8 - 92;
        const er = CLAMP_LUT[366 + ((dg * 382) >> 8)];
        const eg = CLAMP_LUT[270 + ((dg * 221) >> 8)];
        const eb = CLAMP_LUT[259 + ((dg * 34) >> 8)];
        u32E[p] = (0xff000000 | (eb << 16) | (eg << 8) | er) >>> 0;
      } else {
        const dg = glowQ8 - 189;
        const eg = CLAMP_LUT[354 + ((dg * 565) >> 8)];
        const eb = CLAMP_LUT[272 + ((dg * 718) >> 8)];
        u32E[p] = (0xff000000 | (eb << 16) | (eg << 8) | 255) >>> 0;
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
  grad.addColorStop(0.0, 'rgba(4, 5, 8, 0.88)');
  grad.addColorStop(0.45, 'rgba(5, 6, 10, 0.52)');
  grad.addColorStop(0.78, 'rgba(6, 8, 12, 0.18)');
  grad.addColorStop(1.0, 'rgba(6, 8, 12, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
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
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * 金属鏡面反射用のプロシージャル工房環境マップ生成（PMREMGenerator）
 */
export function generateWorkshopEnvironmentMap(THREE, renderer) {
  if (!THREE.PMREMGenerator) return null;
  const prevTarget = renderer.getRenderTarget();
  const pmrem = new THREE.PMREMGenerator(renderer);
  if (pmrem.compileEquirectangularShader) {
    pmrem.compileEquirectangularShader();
  }

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x080c14);

  const skyPanel = new THREE.Mesh(
    new THREE.SphereGeometry(12, 24, 16),
    new THREE.MeshBasicMaterial({ color: 0x162236, side: THREE.BackSide })
  );
  envScene.add(skyPanel);

  const windowLightMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(5.2, 3.2),
    new THREE.MeshBasicMaterial({ color: 0xeaf4ff, side: THREE.DoubleSide })
  );
  windowLightMesh.position.set(3.2, 4.9, -6.2);
  windowLightMesh.lookAt(0, 0, 0);
  envScene.add(windowLightMesh);

  const windowCoreMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(3.1, 1.8),
    new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })
  );
  windowCoreMesh.position.set(3.15, 4.88, -6.12);
  windowCoreMesh.lookAt(0, 0, 0);
  envScene.add(windowCoreMesh);

  const frontCoolStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(3.6, 1.1),
    new THREE.MeshBasicMaterial({ color: 0xc8dcff, side: THREE.DoubleSide })
  );
  frontCoolStrip.position.set(2.4, 5.4, 4.6);
  frontCoolStrip.lookAt(0, 0, 0);
  envScene.add(frontCoolStrip);

  const forgeGlowMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(3.0, 2.2),
    new THREE.MeshBasicMaterial({ color: 0xff6818, side: THREE.DoubleSide })
  );
  forgeGlowMesh.position.set(-5.2, 1.35, -2.0);
  forgeGlowMesh.lookAt(0, 0, 0);
  envScene.add(forgeGlowMesh);

  const floorBounce = new THREE.Mesh(
    new THREE.CircleGeometry(10, 24),
    new THREE.MeshBasicMaterial({ color: 0x0b0908, side: THREE.DoubleSide })
  );
  floorBounce.rotation.x = -Math.PI * 0.5;
  floorBounce.position.y = -3.0;
  envScene.add(floorBounce);

  const rt = pmrem.fromScene(envScene, 0.03);
  pmrem.dispose();
  renderer.setRenderTarget(prevTarget);
  return rt.texture;
}
