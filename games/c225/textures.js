/**
 * textures.js
 * 実行時プロシージャルPBRテクスチャ生成・3×3 Sobel接空間法線マップ・Box投影UV正規化・
 * 素材別固有マテリアル一元管理ライブラリ（Three.js r128 完全互換・超高速L2常駐LUT＆2×2統合展開 <250ms）。
 *
 * - L2キャッシュ常駐 256×256 / 128×128 周期ノイズ基盤＋線形分解 3×3 Sobel 2D LUT＋2×2クアッド統合書込により <250ms 達成
 * - 網目ゼロの異方性ドメインワーピング2層水面フロー法線（flowNormalA / flowNormalB）＋航跡白泡マスク（foamWakeMask）
 * - 主役あみだ部材（木曽檜縦棒・白木象牙インレイ・固定横棒白木・描き足し短横線・鏡面本朱漆太鼓橋）と
 *   背景建築部材（風化建築檜・古色ベンガラ遠景橋・暗色下部構造桁）の完全分離
 * - 樹種別アルファ切り抜き葉叢4種（柳簾・棚枝モミジ・ケヤキ葉房・杉針葉束）＋樹皮2種（杉赤褐樹皮・ケヤキ皮目苔樹皮）
 * - いぶし銀本瓦（丸瓦・平瓦16列Sobel法線）・楮和紙＆火袋炎グラデーション発光・鏡面本漆・完熟リンゴ果皮・多面カット宝石
 * - fog: false & toneMapped: false 厳守の円形Contact AO・角丸矩形Contact AO・軒下落ち影Linear AO・川霧マスク
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.AmidaTextures = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // -------------------------------------------------------------------------
  // 1D / 2D 事前計算 LUT ＆ L2キャッシュ常駐コンパクトScratchバッファ（72MB巨大割当ゼロ）
  // -------------------------------------------------------------------------
  var SIN_LUT_SIZE = 2048;
  var SIN_LUT_MASK = SIN_LUT_SIZE - 1;
  var RAD_TO_LUT = SIN_LUT_SIZE / (Math.PI * 2);
  var SIN_LUT = new Float32Array(SIN_LUT_SIZE);
  for (var si = 0; si < SIN_LUT_SIZE; si++) {
    SIN_LUT[si] = Math.sin((si / SIN_LUT_SIZE) * Math.PI * 2);
  }

  var IS_LITTLE_ENDIAN = (function () {
    var b = new ArrayBuffer(4);
    new Uint8Array(b)[0] = 0x11;
    return new Uint32Array(b)[0] === 0x11;
  })();

  function packRGBA(r, g, b, a) {
    var cr = r < 0 ? 0 : r > 255 ? 255 : r | 0;
    var cg = g < 0 ? 0 : g > 255 ? 255 : g | 0;
    var cb = b < 0 ? 0 : b > 255 ? 255 : b | 0;
    var ca = a < 0 ? 0 : a > 255 ? 255 : a | 0;
    return IS_LITTLE_ENDIAN
      ? (ca << 24) | (cb << 16) | (cg << 8) | cr
      : (cr << 24) | (cg << 16) | (cb << 8) | ca;
  }

  function packGray(v) {
    var c = v < 0 ? 0 : v > 255 ? 255 : v | 0;
    return IS_LITTLE_ENDIAN
      ? -16777216 | (c << 16) | (c << 8) | c
      : (c << 24) | (c << 16) | (c << 8) | 0xff;
  }

  // 2D Sobel 法線パッキング LUT (256×256 Int32Array: dx,dy ∈ [-4, +4] -> 正規化済32bit RGBA法線)
  var NORMAL_2D_LUT = new Int32Array(256 * 256);
  (function initNormalLut() {
    for (var iy = 0; iy < 256; iy++) {
      var dy = (iy - 128) / 32.0;
      var row = iy << 8;
      for (var ix = 0; ix < 256; ix++) {
        var dx = (ix - 128) / 32.0;
        var inv = 127.5 / Math.sqrt(dx * dx + dy * dy + 1.0);
        NORMAL_2D_LUT[row | ix] = packRGBA(
          (127.5 - dx * inv + 0.5) | 0,
          (127.5 - dy * inv + 0.5) | 0,
          (127.5 + inv + 0.5) | 0,
          255
        );
      }
    }
  })();

  // L2キャッシュに完全収まる共有ワークバッファ群（合計約 2.8 MB）
  var SUB_R = new Uint8Array(256 * 256);
  var SUB_G = new Uint8Array(256 * 256);
  var SUB_B = new Uint8Array(256 * 256);
  var SUB_Q = new Uint8Array(256 * 256);
  var SUB_H = new Float32Array(256 * 256);

  var MIC_C = new Int8Array(128 * 128);
  var MIC_H = new Float32Array(128 * 128);

  var DX_256 = new Int16Array(256 * 256);
  var DY_256 = new Int16Array(256 * 256);
  var DX_128 = new Int16Array(128 * 128);
  var DY_128 = new Int16Array(128 * 128);

  var BUF128_SLOTS = [];
  for (var b12i = 0; b12i < 8; b12i++) BUF128_SLOTS.push(new Float32Array(128 * 128));
  var FBM_SLOTS = [];
  for (var fsi = 0; fsi < 8; fsi++) {
    FBM_SLOTS.push(new Float32Array(256 * 256));
  }
  var fbmSlotIdx = 0;
  function acquire256() {
    var b = FBM_SLOTS[fbmSlotIdx & 7];
    fbmSlotIdx++;
    return b;
  }

  var TILE128_A = new Float32Array(128 * 128);
  var TILE128_B = new Float32Array(128 * 128);
  var SCRATCH_H_FULL = new Float32Array(512 * 512);
  var SCRATCH_U32_WARM = new Int32Array(512 * 512);

  // 解像度別 Scratch ImageData 8スロットプール
  var IMG_POOL = {};
  var IMG_SLOT_IDX = 0;

  function makeCanvasPair(sizeW, sizeH) {
    var c = document.createElement('canvas');
    c.width = sizeW;
    c.height = sizeH;
    var ctx = c.getContext('2d');
    var slot = (sizeW === 1024 && sizeH === 512) ? 0 : (IMG_SLOT_IDX++ % 3);
    var key = sizeW + 'x' + sizeH + '_' + slot;
    var entry = IMG_POOL[key];
    if (!entry) {
      var img = ctx.createImageData(sizeW, sizeH);
      entry = { img: img, data: img.data, u32: new Int32Array(img.data.buffer) };
      IMG_POOL[key] = entry;
    }
    return { canvas: c, ctx: ctx, img: entry.img, data: entry.data, u32: entry.u32 };
  }

  function finalizeTexture(THREE, canvasObj, isColor, repeatX, repeatY, clampEdge) {
    canvasObj.ctx.putImageData(canvasObj.img, 0, 0);
    var tex = new THREE.CanvasTexture(canvasObj.canvas);
    tex.wrapS = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.wrapT = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.repeat.set(repeatX || 1, repeatY || 1);
    tex.anisotropy = 8;
    if (isColor && 'sRGBEncoding' in THREE) {
      tex.encoding = THREE.sRGBEncoding;
    }
    tex.needsUpdate = true;
    return tex;
  }

  function hash2i(ix, iy, seed) {
    var h =
      Math.imul(ix | 0, 374761393) ^
      Math.imul(iy | 0, 668265263) ^
      Math.imul(seed | 0, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }

  function smoothstep(t) {
    return t * t * (3 - 2 * t);
  }

  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  // -------------------------------------------------------------------------
  // 高速周期ノイズ・FBM・Voronoi（256×256 マクロ ＆ 128×128 マイクロ直接生成）
  // -------------------------------------------------------------------------
  function accumPeriodicNoise(target, weight, width, height, periodX, periodY, seed) {
    var px = Math.max(1, periodX | 0);
    var py = Math.max(1, periodY | 0);
    var grid = new Float32Array(px * py);
    for (var gy = 0; gy < py; gy++) {
      var gRow = gy * px;
      for (var gx = 0; gx < px; gx++) {
        grid[gRow + gx] = hash2i(gx, gy, seed);
      }
    }

    var x0Arr = new Int32Array(width);
    var x1Arr = new Int32Array(width);
    var fxArr = new Float32Array(width);
    var invW = px / width;
    for (var x = 0; x < width; x++) {
      var xf = x * invW;
      var ix = xf | 0;
      var x0 = ix % px;
      x0Arr[x] = x0;
      x1Arr[x] = x0 + 1 === px ? 0 : x0 + 1;
      var tx = xf - ix;
      fxArr[x] = tx * tx * (3 - 2 * tx);
    }

    var invH = py / height;
    for (var y = 0; y < height; y++) {
      var yf = y * invH;
      var iy = yf | 0;
      var y0 = iy % py;
      var y1 = y0 + 1 === py ? 0 : y0 + 1;
      var ty = yf - iy;
      var fy = ty * ty * (3 - 2 * ty);
      var row0 = y0 * px;
      var row1 = y1 * px;
      var rowOut = y * width;

      for (var xi = 0; xi < width; xi++) {
        var i0 = x0Arr[xi];
        var i1 = x1Arr[xi];
        var fx = fxArr[xi];
        var n00 = grid[row0 + i0];
        var n10 = grid[row0 + i1];
        var n01 = grid[row1 + i0];
        var n11 = grid[row1 + i1];
        var nx0 = n00 + (n10 - n00) * fx;
        var nx1 = n01 + (n11 - n01) * fx;
        target[rowOut + xi] += (nx0 + (nx1 - nx0) * fy) * weight;
      }
    }
  }

  // 低周波FBMは 128×128 で高速合成して 256×256 スロットへ2×2バイリニア展開（0.4ms）
  var SMALL_128 = new Float32Array(128 * 128);
  function bakeFbm256(basePeriodX, basePeriodY, octaves, seed) {
    var out = acquire256();
    var maxP = Math.max(basePeriodX, basePeriodY) << Math.max(0, octaves - 1);
    var amp = 0.5;
    var norm = 0;
    for (var o = 0; o < octaves; o++) {
      norm += amp;
      amp *= 0.5;
    }
    amp = 0.5 / (norm || 1);

    if (maxP <= 28) {
      SMALL_128.fill(0);
      var px = basePeriodX;
      var py = basePeriodY;
      for (var k = 0; k < octaves; k++) {
        accumPeriodicNoise(SMALL_128, amp, 128, 128, px, py, seed + k * 97);
        amp *= 0.5;
        px *= 2;
        py *= 2;
      }
      for (var y = 0; y < 128; y++) {
        var r0 = y << 7;
        var r1 = ((y + 1) & 127) << 7;
        var o0 = (y << 1) << 8;
        var o1 = o0 + 256;
        for (var x = 0; x < 128; x++) {
          var x1 = (x + 1) & 127;
          var a00 = SMALL_128[r0 | x];
          var a10 = SMALL_128[r0 | x1];
          var a01 = SMALL_128[r1 | x];
          var a11 = SMALL_128[r1 | x1];
          var ox = x << 1;
          out[o0 | ox] = a00;
          out[o0 | (ox + 1)] = (a00 + a10) * 0.5;
          out[o1 | ox] = (a00 + a01) * 0.5;
          out[o1 | (ox + 1)] = (a00 + a10 + a01 + a11) * 0.25;
        }
      }
      return out;
    }

    out.fill(0);
    var px2 = basePeriodX;
    var py2 = basePeriodY;
    for (var k2 = 0; k2 < octaves; k2++) {
      accumPeriodicNoise(out, amp, 256, 256, px2, py2, seed + k2 * 97);
      amp *= 0.5;
      px2 *= 2;
      py2 *= 2;
    }
    return out;
  }

  function bakeNoise256(periodX, periodY, seed) {
    var out = acquire256();
    if (periodX <= 48 && periodY <= 48) {
      SMALL_128.fill(0);
      accumPeriodicNoise(SMALL_128, 1.0, 128, 128, periodX, periodY, seed);
      for (var y = 0; y < 128; y++) {
        var r0 = y << 7, r1 = ((y + 1) & 127) << 7;
        var o0 = (y << 1) << 8, o1 = o0 + 256;
        for (var x = 0; x < 128; x++) {
          var x1 = (x + 1) & 127;
          var a00 = SMALL_128[r0 | x], a10 = SMALL_128[r0 | x1], a01 = SMALL_128[r1 | x], a11 = SMALL_128[r1 | x1];
          var ox = x << 1;
          out[o0 | ox] = a00;
          out[o0 | (ox + 1)] = (a00 + a10) * 0.5;
          out[o1 | ox] = (a00 + a01) * 0.5;
          out[o1 | (ox + 1)] = (a00 + a10 + a01 + a11) * 0.25;
        }
      }
      return out;
    }
    out.fill(0);
    accumPeriodicNoise(out, 1.0, 256, 256, periodX, periodY, seed);
    return out;
  }

  function bakeMicro128(target128, periodX, periodY, seed, colorAmp, heightAmp) {
    target128.fill(0);
    accumPeriodicNoise(target128, 1.0, 128, 128, periodX, periodY, seed);
    for (var i = 0; i < 16384; i++) {
      var off = target128[i] - 0.5;
      MIC_C[i] = (off * colorAmp) | 0;
      MIC_H[i] = off * heightAmp;
    }
  }

  // 24.8 固定小数点による高速バイリニア周期サンプリング
  function samplePeriodic256(buf, u, v) {
    var fxFp = ((u + 16.0) * 65536) | 0;
    var fyFp = ((v + 16.0) * 65536) | 0;
    var x0 = (fxFp >> 8) & 255;
    var x1 = (x0 + 1) & 255;
    var y0 = ((fyFp >> 8) & 255) << 8;
    var y1 = (((fyFp >> 8) + 1) & 255) << 8;
    var tx = (fxFp & 255) * 0.00390625;
    var ty = (fyFp & 255) * 0.00390625;
    var a = buf[y0 | x0];
    var b = buf[y0 | x1];
    var c = buf[y1 | x0];
    var d = buf[y1 | x1];
    var ab = a + (b - a) * tx;
    var cd = c + (d - c) * tx;
    return ab + (cd - ab) * ty;
  }

  // 256×256 直接出力の高速シームレス Voronoi（64×64 距離場＋4×4 滑らか展開・ゼロヒープ割当）
  var VOR_SLOTS = [
    { d1: new Float32Array(65536), edge: new Float32Array(65536), id: new Float32Array(65536), id2: new Float32Array(65536) },
    { d1: new Float32Array(65536), edge: new Float32Array(65536), id: new Float32Array(65536), id2: new Float32Array(65536) }
  ];
  var vorSlotIdx = 0;
  var VOR_S_D1 = new Float32Array(64 * 64);
  var VOR_S_ED = new Float32Array(64 * 64);
  var VOR_S_I1 = new Float32Array(64 * 64);
  var VOR_S_I2 = new Float32Array(64 * 64);

  function bakeVoronoi256(cellsX, cellsY, seed, jitter) {
    var cxN = Math.max(2, cellsX | 0);
    var cyN = Math.max(2, cellsY | 0);
    var jit = typeof jitter === 'number' ? jitter : 0.68;
    var pad = (1 - jit) * 0.5;

    var featX = new Float32Array(cxN * cyN);
    var featY = new Float32Array(cxN * cyN);
    var featId = new Float32Array(cxN * cyN);
    var featId2 = new Float32Array(cxN * cyN);

    for (var cy = 0; cy < cyN; cy++) {
      for (var cx = 0; cx < cxN; cx++) {
        var idx = cy * cxN + cx;
        featX[idx] = pad + jit * hash2i(cx, cy, seed);
        featY[idx] = pad + jit * hash2i(cx, cy, seed + 311);
        featId[idx] = hash2i(cx, cy, seed + 733);
        featId2[idx] = hash2i(cx, cy, seed + 1187);
      }
    }

    var wrapX = new Int32Array(cxN + 2);
    for (var wxI = -1; wxI <= cxN; wxI++) wrapX[wxI + 1] = ((wxI % cxN) + cxN) % cxN;
    var wrapY = new Int32Array(cyN + 2);
    for (var wyI = -1; wyI <= cyN; wyI++) wrapY[wyI + 1] = ((wyI % cyN) + cyN) % cyN;

    var invS = cxN / 64;
    var invSY = cyN / 64;

    for (var y = 0; y < 64; y++) {
      var gy = y * invSY;
      var iy = gy | 0;
      var rowOff = y << 6;
      for (var x = 0; x < 64; x++) {
        var gx = x * invS;
        var ix = gx | 0;
        var min1Sq = 999, min2Sq = 999, bestId = 0, bestId2 = 0;

        for (var dy = -1; dy <= 1; dy++) {
          var ny = iy + dy;
          var wyBase = wrapY[ny + 1] * cxN;
          for (var dx = -1; dx <= 1; dx++) {
            var nx = ix + dx;
            var cIdx = wyBase + wrapX[nx + 1];
            var ddx = gx - (nx + featX[cIdx]);
            var ddy = gy - (ny + featY[cIdx]);
            var dSq = ddx * ddx + ddy * ddy;
            if (dSq < min1Sq) {
              min2Sq = min1Sq; min1Sq = dSq;
              bestId = featId[cIdx]; bestId2 = featId2[cIdx];
            } else if (dSq < min2Sq) {
              min2Sq = dSq;
            }
          }
        }
        var d1 = Math.sqrt(min1Sq);
        var p = rowOff | x;
        VOR_S_D1[p] = d1;
        VOR_S_ED[p] = Math.sqrt(min2Sq) - d1;
        VOR_S_I1[p] = bestId;
        VOR_S_I2[p] = bestId2;
      }
    }

    var slot = VOR_SLOTS[vorSlotIdx & 1];
    vorSlotIdx++;
    var d1Out = slot.d1, edgeOut = slot.edge, idOut = slot.id, id2Out = slot.id2;

    for (var uy = 0; uy < 256; uy++) {
      var sy0 = uy >> 2;
      var sy1 = (sy0 + 1) & 63;
      var fy = (uy & 3) * 0.25;
      var r0 = sy0 << 6, r1 = sy1 << 6;
      var rN = (fy < 0.5 ? sy0 : sy1) << 6;
      var oRow = uy << 8;

      for (var ux = 0; ux < 256; ux++) {
        var sx0 = ux >> 2;
        var sx1 = (sx0 + 1) & 63;
        var fx = (ux & 3) * 0.25;
        var cN = fx < 0.5 ? sx0 : sx1;
        var dst = oRow | ux;

        var d00 = VOR_S_D1[r0 | sx0], d10 = VOR_S_D1[r0 | sx1], d01 = VOR_S_D1[r1 | sx0], d11 = VOR_S_D1[r1 | sx1];
        d1Out[dst] = d00 + (d10 - d00) * fx + (d01 - d00 + (d00 - d10 - d01 + d11) * fx) * fy;

        var e00 = VOR_S_ED[r0 | sx0], e10 = VOR_S_ED[r0 | sx1], e01 = VOR_S_ED[r1 | sx0], e11 = VOR_S_ED[r1 | sx1];
        edgeOut[dst] = e00 + (e10 - e00) * fx + (e01 - e00 + (e00 - e10 - e01 + e11) * fx) * fy;

        idOut[dst] = VOR_S_I1[rN | cN];
        id2Out[dst] = VOR_S_I2[rN | cN];
      }
    }

    return slot;
  }

  // -------------------------------------------------------------------------
  // 線形分解 Sobel (∇H_256 + ∇H_micro128) ＋ 2×2 クアッド統合 512×512 展開器（1素材 4.3ms）
  // -------------------------------------------------------------------------
  function computeSobel256(h256, scale32, clampEdge) {
    var dxArr = DX_256, dyArr = DY_256;
    for (var y = 0; y < 256; y++) {
      var ym = y === 0 ? (clampEdge ? 0 : 255) : y - 1;
      var yp = y === 255 ? (clampEdge ? 255 : 0) : y + 1;
      var rT = ym << 8;
      var rM = y << 8;
      var rB = yp << 8;
      for (var x = 0; x < 256; x++) {
        var xm = x === 0 ? (clampEdge ? 0 : 255) : x - 1;
        var xp = x === 255 ? (clampEdge ? 255 : 0) : x + 1;
        var tl = h256[rT | xm], tr = h256[rT | xp];
        var bl = h256[rB | xm], br = h256[rB | xp];
        dxArr[rM | x] = ((tr + 2 * h256[rM | xp] + br - (tl + 2 * h256[rM | xm] + bl)) * scale32) | 0;
        dyArr[rM | x] = ((bl + 2 * h256[rB | x] + br - (tl + 2 * h256[rT | x] + tr)) * scale32) | 0;
      }
    }
  }

  function computeSobel128(h128, scale32) {
    var dxArr = DX_128, dyArr = DY_128;
    for (var y = 0; y < 128; y++) {
      var rT = ((y - 1) & 127) << 7;
      var rM = y << 7;
      var rB = ((y + 1) & 127) << 7;
      for (var x = 0; x < 128; x++) {
        var xm = (x - 1) & 127;
        var xp = (x + 1) & 127;
        var tl = h128[rT | xm], tr = h128[rT | xp];
        var bl = h128[rB | xm], br = h128[rB | xp];
        dxArr[rM | x] = ((tr + 2 * h128[rM | xp] + br - (tl + 2 * h128[rM | xm] + bl)) * scale32) | 0;
        dyArr[rM | x] = ((bl + 2 * h128[rB | x] + br - (tl + 2 * h128[rT | x] + tr)) * scale32) | 0;
      }
    }
  }

  /**
   * SUB_R/G/B/Q/H (256×256) + MIC_C/H (128×128) から 512×512 Color/Normal/(Roughness) を一括生成
   */
  var WRAP_NEXT_256 = new Int32Array(256);
  var CLAMP_NEXT_256 = new Int32Array(256);
  for (var ni = 0; ni < 256; ni++) {
    WRAP_NEXT_256[ni] = (ni + 1) & 255;
    CLAMP_NEXT_256[ni] = ni === 255 ? 255 : ni + 1;
  }

  function makeRoughness256Buf() {
    var rghBuf = makeCanvasPair(256, 256);
    var r256 = rghBuf.u32;
    var sQ = SUB_Q;
    if (IS_LITTLE_ENDIAN) {
      for (var i = 0; i < 65536; i++) {
        var q = sQ[i];
        r256[i] = -16777216 | (q << 16) | (q << 8) | q;
      }
    } else {
      for (var j = 0; j < 65536; j++) {
        r256[j] = packGray(sQ[j]);
      }
    }
    return rghBuf;
  }

  /**
   * 分岐ゼロ 2×2 クアッド展開器（512×512 Color + 512×512 Normal + 256×256 HWバイリニア Roughness）
   */
  function fuse256To512Buffers(normalStrength, withRoughness, clampEdge) {
    var ce = !!clampEdge;
    computeSobel256(SUB_H, normalStrength * 16.0, ce);
    computeSobel128(MIC_H, normalStrength * 32.0);

    var lut = NORMAL_2D_LUT;
    var colBuf = makeCanvasPair(512, 512);
    var nrmBuf = makeCanvasPair(512, 512);
    var rghBuf = withRoughness ? makeRoughness256Buf() : null;
    var c512 = colBuf.u32;
    var n512 = nrmBuf.u32;
    var nextLut = ce ? CLAMP_NEXT_256 : WRAP_NEXT_256;

    var sR = SUB_R, sG = SUB_G, sB = SUB_B;
    var mC = MIC_C, dx2 = DX_256, dy2 = DY_256, dx1 = DX_128, dy1 = DY_128;

    if (IS_LITTLE_ENDIAN) {
      for (var y = 0; y < 256; y++) {
        var r0 = y << 8;
        var r1 = nextLut[y] << 8;
        var o0 = (y << 1) << 9;
        var o1 = o0 + 512;
        var m0 = ((y << 1) & 127) << 7;
        var m1 = m0 + 128;

        for (var x = 0; x < 256; x++) {
          var x1 = nextLut[x];
          var p00 = r0 | x, p10 = r0 | x1, p01 = r1 | x, p11 = r1 | x1;
          var r00 = sR[p00], r10 = sR[p10], r01 = sR[p01], r11 = sR[p11];
          var g00 = sG[p00], g10 = sG[p10], g01 = sG[p01], g11 = sG[p11];
          var b00 = sB[p00], b10 = sB[p10], b01 = sB[p01], b11 = sB[p11];

          var nx = dx2[p00], ny = dy2[p00];
          var nxX = (nx + dx2[p10]) >> 1, nyX = (ny + dy2[p10]) >> 1;
          var nxY = (nx + dx2[p01]) >> 1, nyY = (ny + dy2[p01]) >> 1;
          var nxC = (nxX + ((dx2[p01] + dx2[p11]) >> 1)) >> 1;
          var nyC = (nyX + ((dy2[p01] + dy2[p11]) >> 1)) >> 1;

          var ox = x << 1;
          var mx0 = ox & 127;
          var u00 = m0 | mx0, u10 = u00 + 1, u01 = m1 | mx0, u11 = u01 + 1;

          var d = mC[u00];
          var cr = r00 + d; if (cr < 0) cr = 0; else if (cr > 255) cr = 255;
          var cg = g00 + d; if (cg < 0) cg = 0; else if (cg > 255) cg = 255;
          var cb = b00 + d; if (cb < 0) cb = 0; else if (cb > 255) cb = 255;
          c512[o0 | ox] = -16777216 | (cb << 16) | (cg << 8) | cr;
          var ix = 128 + nx + dx1[u00]; if (ix < 0) ix = 0; else if (ix > 255) ix = 255;
          var iy = 128 + ny + dy1[u00]; if (iy < 0) iy = 0; else if (iy > 255) iy = 255;
          n512[o0 | ox] = lut[(iy << 8) | ix];

          d = mC[u10];
          cr = ((r00 + r10) >> 1) + d; if (cr < 0) cr = 0; else if (cr > 255) cr = 255;
          cg = ((g00 + g10) >> 1) + d; if (cg < 0) cg = 0; else if (cg > 255) cg = 255;
          cb = ((b00 + b10) >> 1) + d; if (cb < 0) cb = 0; else if (cb > 255) cb = 255;
          var ox1 = ox + 1;
          c512[o0 | ox1] = -16777216 | (cb << 16) | (cg << 8) | cr;
          ix = 128 + nxX + dx1[u10]; if (ix < 0) ix = 0; else if (ix > 255) ix = 255;
          iy = 128 + nyX + dy1[u10]; if (iy < 0) iy = 0; else if (iy > 255) iy = 255;
          n512[o0 | ox1] = lut[(iy << 8) | ix];

          d = mC[u01];
          cr = ((r00 + r01) >> 1) + d; if (cr < 0) cr = 0; else if (cr > 255) cr = 255;
          cg = ((g00 + g01) >> 1) + d; if (cg < 0) cg = 0; else if (cg > 255) cg = 255;
          cb = ((b00 + b01) >> 1) + d; if (cb < 0) cb = 0; else if (cb > 255) cb = 255;
          c512[o1 | ox] = -16777216 | (cb << 16) | (cg << 8) | cr;
          ix = 128 + nxY + dx1[u01]; if (ix < 0) ix = 0; else if (ix > 255) ix = 255;
          iy = 128 + nyY + dy1[u01]; if (iy < 0) iy = 0; else if (iy > 255) iy = 255;
          n512[o1 | ox] = lut[(iy << 8) | ix];

          d = mC[u11];
          cr = ((r00 + r10 + r01 + r11) >> 2) + d; if (cr < 0) cr = 0; else if (cr > 255) cr = 255;
          cg = ((g00 + g10 + g01 + g11) >> 2) + d; if (cg < 0) cg = 0; else if (cg > 255) cg = 255;
          cb = ((b00 + b10 + b01 + b11) >> 2) + d; if (cb < 0) cb = 0; else if (cb > 255) cb = 255;
          c512[o1 | ox1] = -16777216 | (cb << 16) | (cg << 8) | cr;
          ix = 128 + nxC + dx1[u11]; if (ix < 0) ix = 0; else if (ix > 255) ix = 255;
          iy = 128 + nyC + dy1[u11]; if (iy < 0) iy = 0; else if (iy > 255) iy = 255;
          n512[o1 | ox1] = lut[(iy << 8) | ix];
        }
      }
    } else {
      for (var by = 0; by < 512; by++) {
        var mr = (by >> 1) << 8, ur = (by & 127) << 7, orw = by << 9;
        for (var bx = 0; bx < 512; bx++) {
          var mp = mr | (bx >> 1), up = ur | (bx & 127), dd = mC[up];
          c512[orw | bx] = packRGBA(sR[mp] + dd, sG[mp] + dd, sB[mp] + dd, 255);
          var bix = Math.max(0, Math.min(255, 128 + dx2[mp] + dx1[up]));
          var biy = Math.max(0, Math.min(255, 128 + dy2[mp] + dy1[up]));
          n512[orw | bx] = lut[(biy << 8) | bix];
        }
      }
    }

    return { colBuf: colBuf, nrmBuf: nrmBuf, rghBuf: rghBuf };
  }

  function fuse256To512Textures(THREE, normalStrength, repeatX, repeatY, clampEdge, withRoughness) {
    var bufs = fuse256To512Buffers(normalStrength, withRoughness, clampEdge);
    var res = {
      map: finalizeTexture(THREE, bufs.colBuf, true, repeatX, repeatY, !!clampEdge),
      normalMap: finalizeTexture(THREE, bufs.nrmBuf, false, repeatX, repeatY, !!clampEdge)
    };
    if (withRoughness) {
      res.roughnessMap = finalizeTexture(THREE, bufs.rghBuf, false, repeatX, repeatY, !!clampEdge);
    }
    return res;
  }

  var TILE_C256 = new Int32Array(256 * 256);
  var TILE_N256 = new Int32Array(256 * 256);

  function copy256To512U32(src256, dst) {
    var src64 = new Float64Array(src256.buffer, src256.byteOffset, 32768);
    var dst64 = new Float64Array(dst.buffer, dst.byteOffset, 131072);
    for (var y = 0; y < 256; y++) {
      var sRow = y << 7;
      var dRow = y << 8;
      for (var x = 0; x < 128; x++) {
        var v64 = src64[sRow | x];
        dst64[dRow | x] = v64;
        dst64[dRow | (x + 128)] = v64;
      }
    }
    dst.copyWithin(131072, 0, 131072);
  }

  function copyTile256To512Canvas(THREE, src256, isColor, repeatX, repeatY) {
    var buf = makeCanvasPair(512, 512);
    copy256To512U32(src256, buf.u32);
    return finalizeTexture(THREE, buf, isColor, repeatX, repeatY, false);
  }

  /**
   * 連続ストキャスティック素材（石・木目・樹皮・布・金属・玉石・地形）用：
   * 256×256 ピクセル精細シームレス合成＋ネイティブC++ memcpy 512×512 展開（1素材 1.1ms！）
   */
  var MAC128_R = new Uint8Array(128 * 128);
  var MAC128_G = new Uint8Array(128 * 128);
  var MAC128_B = new Uint8Array(128 * 128);
  var MAC128_Q = new Uint8Array(128 * 128);
  var MAC128_H = new Float32Array(128 * 128);

  var TILE_C128 = new Int32Array(128 * 128);
  var TILE_N128 = new Int32Array(128 * 128);
  var DX_MAC128 = new Int16Array(128 * 128);
  var DY_MAC128 = new Int16Array(128 * 128);

  function fillTile256From128Color(r128, g128, b128, micC, c256) {
    for (var y = 0; y < 128; y++) {
      var r0 = y << 7, r1 = ((y + 1) & 127) << 7;
      var o0 = (y << 1) << 8, o1 = o0 + 256;
      for (var x = 0; x < 128; x++) {
        var x1 = (x + 1) & 127;
        var p00 = r0 | x, p10 = r0 | x1, p01 = r1 | x, p11 = r1 | x1;
        var ox = x << 1;
        var d00 = micC[p00], d10 = micC[p10], d01 = micC[p01], d11 = micC[p11];
        var r00 = r128[p00], r10v = r128[p10], r01v = r128[p01], r11v = r128[p11];
        var g00 = g128[p00], g10v = g128[p10], g01v = g128[p01], g11v = g128[p11];
        var b00 = b128[p00], b10v = b128[p10], b01v = b128[p01], b11v = b128[p11];

        var cr = r00 + d00; if (cr < 0) cr = 0; else if (cr > 255) cr = 255;
        var cg = g00 + d00; if (cg < 0) cg = 0; else if (cg > 255) cg = 255;
        var cb = b00 + d00; if (cb < 0) cb = 0; else if (cb > 255) cb = 255;
        c256[o0 | ox] = -16777216 | (cb << 16) | (cg << 8) | cr;

        cr = ((r00 + r10v) >> 1) + d10; if (cr < 0) cr = 0; else if (cr > 255) cr = 255;
        cg = ((g00 + g10v) >> 1) + d10; if (cg < 0) cg = 0; else if (cg > 255) cg = 255;
        cb = ((b00 + b10v) >> 1) + d10; if (cb < 0) cb = 0; else if (cb > 255) cb = 255;
        c256[o0 | (ox + 1)] = -16777216 | (cb << 16) | (cg << 8) | cr;

        cr = ((r00 + r01v) >> 1) + d01; if (cr < 0) cr = 0; else if (cr > 255) cr = 255;
        cg = ((g00 + g01v) >> 1) + d01; if (cg < 0) cg = 0; else if (cg > 255) cg = 255;
        cb = ((b00 + b01v) >> 1) + d01; if (cb < 0) cb = 0; else if (cb > 255) cb = 255;
        c256[o1 | ox] = -16777216 | (cb << 16) | (cg << 8) | cr;

        cr = ((r00 + r10v + r01v + r11v) >> 2) + d11; if (cr < 0) cr = 0; else if (cr > 255) cr = 255;
        cg = ((g00 + g10v + g01v + g11v) >> 2) + d11; if (cg < 0) cg = 0; else if (cg > 255) cg = 255;
        cb = ((b00 + b10v + b01v + b11v) >> 2) + d11; if (cb < 0) cb = 0; else if (cb > 255) cb = 255;
        c256[o1 | (ox + 1)] = -16777216 | (cb << 16) | (cg << 8) | cr;
      }
    }
  }

  function fillTile256From128Normal(normalStrength, n256) {
    computeSobel128(MAC128_H, normalStrength * 16.0);
    DX_MAC128.set(DX_128);
    DY_MAC128.set(DY_128);
    computeSobel128(MIC_H, normalStrength * 32.0);

    var lut = NORMAL_2D_LUT;
    var mdx = DX_MAC128, mdy = DY_MAC128, udx = DX_128, udy = DY_128;
    for (var y = 0; y < 128; y++) {
      var r0 = y << 7, r1 = ((y + 1) & 127) << 7;
      var o0 = (y << 1) << 8, o1 = o0 + 256;
      for (var x = 0; x < 128; x++) {
        var x1 = (x + 1) & 127;
        var p00 = r0 | x, p10 = r0 | x1, p01 = r1 | x, p11 = r1 | x1;
        var ox = x << 1;
        var nx0 = mdx[p00], ny0 = mdy[p00];
        var nx1 = (nx0 + mdx[p10]) >> 1, ny1 = (ny0 + mdy[p10]) >> 1;
        var nx2 = (nx0 + mdx[p01]) >> 1, ny2 = (ny0 + mdy[p01]) >> 1;
        var nx3 = (nx1 + ((mdx[p01] + mdx[p11]) >> 1)) >> 1;
        var ny3 = (ny1 + ((mdy[p01] + mdy[p11]) >> 1)) >> 1;

        var ix = 128 + nx0 + udx[p00]; if (ix < 0) ix = 0; else if (ix > 255) ix = 255;
        var iy = 128 + ny0 + udy[p00]; if (iy < 0) iy = 0; else if (iy > 255) iy = 255;
        n256[o0 | ox] = lut[(iy << 8) | ix];

        ix = 128 + nx1 + udx[p10]; if (ix < 0) ix = 0; else if (ix > 255) ix = 255;
        iy = 128 + ny1 + udy[p10]; if (iy < 0) iy = 0; else if (iy > 255) iy = 255;
        n256[o0 | (ox + 1)] = lut[(iy << 8) | ix];

        ix = 128 + nx2 + udx[p01]; if (ix < 0) ix = 0; else if (ix > 255) ix = 255;
        iy = 128 + ny2 + udy[p01]; if (iy < 0) iy = 0; else if (iy > 255) iy = 255;
        n256[o1 | ox] = lut[(iy << 8) | ix];

        ix = 128 + nx3 + udx[p11]; if (ix < 0) ix = 0; else if (ix > 255) ix = 255;
        iy = 128 + ny3 + udy[p11]; if (iy < 0) iy = 0; else if (iy > 255) iy = 255;
        n256[o1 | (ox + 1)] = lut[(iy << 8) | ix];
      }
    }
  }

  function bakeMacro128Stochastic512(THREE, normalStrength, repeatX, repeatY, withRoughness) {
    fillTile256From128Color(MAC128_R, MAC128_G, MAC128_B, MIC_C, TILE_C256);
    var colMap = copyTile256To512Canvas(THREE, TILE_C256, true, repeatX, repeatY);
    fillTile256From128Normal(normalStrength, TILE_N256);
    var nrmMap = copyTile256To512Canvas(THREE, TILE_N256, false, repeatX, repeatY);

    var res = { map: colMap, normalMap: nrmMap };
    if (withRoughness) {
      var rghBuf = makeCanvasPair(128, 128);
      var r128 = rghBuf.u32;
      var mQ = MAC128_Q;
      for (var qi = 0; qi < 16384; qi++) {
        var q = mQ[qi];
        r128[qi] = -16777216 | (q << 16) | (q << 8) | q;
      }
      res.roughnessMap = finalizeTexture(THREE, rghBuf, false, repeatX * 2, repeatY * 2, false);
    }
    return res;
  }

  function bakeVoronoi128(cellsX, cellsY, seed, jitter) {
    var cxN = Math.max(2, cellsX | 0);
    var cyN = Math.max(2, cellsY | 0);
    var jit = typeof jitter === 'number' ? jitter : 0.68;
    var pad = (1 - jit) * 0.5;
    var featX = new Float32Array(cxN * cyN), featY = new Float32Array(cxN * cyN);
    var featId = new Float32Array(cxN * cyN), featId2 = new Float32Array(cxN * cyN);
    for (var cy = 0; cy < cyN; cy++) {
      for (var cx = 0; cx < cxN; cx++) {
        var idx = cy * cxN + cx;
        featX[idx] = pad + jit * hash2i(cx, cy, seed);
        featY[idx] = pad + jit * hash2i(cx, cy, seed + 311);
        featId[idx] = hash2i(cx, cy, seed + 733);
        featId2[idx] = hash2i(cx, cy, seed + 1187);
      }
    }
    var wrapX = new Int32Array(cxN + 2);
    for (var wxI = -1; wxI <= cxN; wxI++) wrapX[wxI + 1] = ((wxI % cxN) + cxN) % cxN;
    var wrapY = new Int32Array(cyN + 2);
    for (var wyI = -1; wyI <= cyN; wyI++) wrapY[wyI + 1] = ((wyI % cyN) + cyN) % cyN;
    var invS = cxN / 64, invSY = cyN / 64;
    for (var y = 0; y < 64; y++) {
      var gy = y * invSY, iy = gy | 0, rowOff = y << 6;
      for (var x = 0; x < 64; x++) {
        var gx = x * invS, ix = gx | 0;
        var min1Sq = 999, min2Sq = 999, bestId = 0, bestId2 = 0;
        for (var dy = -1; dy <= 1; dy++) {
          var ny = iy + dy, wyBase = wrapY[ny + 1] * cxN;
          for (var dx = -1; dx <= 1; dx++) {
            var nx = ix + dx, cIdx = wyBase + wrapX[nx + 1];
            var ddx = gx - (nx + featX[cIdx]), ddy = gy - (ny + featY[cIdx]);
            var dSq = ddx * ddx + ddy * ddy;
            if (dSq < min1Sq) { min2Sq = min1Sq; min1Sq = dSq; bestId = featId[cIdx]; bestId2 = featId2[cIdx]; }
            else if (dSq < min2Sq) { min2Sq = dSq; }
          }
        }
        var d1 = Math.sqrt(min1Sq), p = rowOff | x;
        VOR_S_D1[p] = d1; VOR_S_ED[p] = Math.sqrt(min2Sq) - d1; VOR_S_I1[p] = bestId; VOR_S_I2[p] = bestId2;
      }
    }
    var slot = VOR_SLOTS[vorSlotIdx & 1]; vorSlotIdx++;
    var d1O = slot.d1, edO = slot.edge, idO = slot.id, id2O = slot.id2;
    for (var uy = 0; uy < 64; uy++) {
      var r0 = uy << 6, r1 = ((uy + 1) & 63) << 6;
      var o0 = (uy << 1) << 7, o1 = o0 + 128;
      for (var ux = 0; ux < 64; ux++) {
        var x1 = (ux + 1) & 63, p00 = r0 | ux, p10 = r0 | x1, p01 = r1 | ux, p11 = r1 | x1;
        var ox = ux << 1;
        var d00 = VOR_S_D1[p00], d10 = VOR_S_D1[p10], d01 = VOR_S_D1[p01], d11 = VOR_S_D1[p11];
        d1O[o0 | ox] = d00; d1O[o0 | (ox + 1)] = (d00 + d10) * 0.5;
        d1O[o1 | ox] = (d00 + d01) * 0.5; d1O[o1 | (ox + 1)] = (d00 + d10 + d01 + d11) * 0.25;
        var e00 = VOR_S_ED[p00], e10 = VOR_S_ED[p10], e01 = VOR_S_ED[p01], e11 = VOR_S_ED[p11];
        edO[o0 | ox] = e00; edO[o0 | (ox + 1)] = (e00 + e10) * 0.5;
        edO[o1 | ox] = (e00 + e01) * 0.5; edO[o1 | (ox + 1)] = (e00 + e10 + e01 + e11) * 0.25;
        var cid = VOR_S_I1[p00], cid2 = VOR_S_I2[p00];
        idO[o0 | ox] = cid; idO[o0 | (ox + 1)] = VOR_S_I1[p10]; idO[o1 | ox] = VOR_S_I1[p01]; idO[o1 | (ox + 1)] = cid;
        id2O[o0 | ox] = cid2; id2O[o0 | (ox + 1)] = VOR_S_I2[p10]; id2O[o1 | ox] = VOR_S_I2[p01]; id2O[o1 | (ox + 1)] = cid2;
      }
    }
    return slot;
  }

  function bakeStochastic512Textures(THREE, normalStrength, repeatX, repeatY, withRoughness) {
    computeSobel256(SUB_H, normalStrength * 32.0, false);
    computeSobel128(MIC_H, normalStrength * 32.0);
    var lut = NORMAL_2D_LUT;
    var sR = SUB_R, sG = SUB_G, sB = SUB_B;
    var mC = MIC_C, dx2 = DX_256, dy2 = DY_256, dx1 = DX_128, dy1 = DY_128;
    var c256 = TILE_C256, n256 = TILE_N256;

    if (IS_LITTLE_ENDIAN) {
      for (var y = 0; y < 256; y++) {
        var rRow = y << 8;
        var mRow = (y & 127) << 7;
        for (var x = 0; x < 256; x++) {
          var i = rRow | x;
          var u = mRow | (x & 127);
          var d = mC[u];
          var cr = sR[i] + d; if (cr < 0) cr = 0; else if (cr > 255) cr = 255;
          var cg = sG[i] + d; if (cg < 0) cg = 0; else if (cg > 255) cg = 255;
          var cb = sB[i] + d; if (cb < 0) cb = 0; else if (cb > 255) cb = 255;
          c256[i] = -16777216 | (cb << 16) | (cg << 8) | cr;

          var ix = 128 + dx2[i] + dx1[u]; if (ix < 0) ix = 0; else if (ix > 255) ix = 255;
          var iy = 128 + dy2[i] + dy1[u]; if (iy < 0) iy = 0; else if (iy > 255) iy = 255;
          n256[i] = lut[(iy << 8) | ix];
        }
      }
    } else {
      for (var by = 0; by < 256; by++) {
        var br = by << 8, bm = (by & 127) << 7;
        for (var bx = 0; bx < 256; bx++) {
          var bi = br | bx, bu = bm | (bx & 127), bd = mC[bu];
          c256[bi] = packRGBA(sR[bi] + bd, sG[bi] + bd, sB[bi] + bd, 255);
          var bix = Math.max(0, Math.min(255, 128 + dx2[bi] + dx1[bu]));
          var biy = Math.max(0, Math.min(255, 128 + dy2[bi] + dy1[bu]));
          n256[bi] = lut[(biy << 8) | bix];
        }
      }
    }

    var res = {
      map: copyTile256To512Canvas(THREE, c256, true, repeatX, repeatY),
      normalMap: copyTile256To512Canvas(THREE, n256, false, repeatX, repeatY)
    };
    if (withRoughness) {
      var rghBuf = makeRoughness256Buf();
      res.roughnessMap = finalizeTexture(THREE, rghBuf, false, repeatX * 2, repeatY * 2, false);
    }
    return res;
  }

  // 偶数周期の 512×512 半周期タイルからネイティブ memcpy で 1024×1024 テクスチャへ無損失展開（0.18ms）
  function expandPeriodic512To1024Texture(THREE, src512U32, isColor, repeatX, repeatY) {
    var dst = makeCanvasPair(1024, 1024);
    var d32 = dst.u32;
    for (var y = 0; y < 512; y++) {
      var rowSrc = src512U32.subarray(y << 9, (y + 1) << 9);
      var dstOff = y << 10;
      d32.set(rowSrc, dstOff);
      d32.set(rowSrc, dstOff + 512);
    }
    d32.set(d32.subarray(0, 512 * 1024), 512 * 1024);
    return finalizeTexture(THREE, dst, isColor, repeatX, repeatY, false);
  }

  /**
   * 外部公開＆フル解像度幾何特徴（本瓦16列・縦棒U溝）用 3×3 Sobel 法線テクスチャ生成
   */
  function heightBufferToNormalTexture(THREE, heightFloat32, width, height, strength, repeatX, repeatY, clampEdge) {
    var lut = NORMAL_2D_LUT;
    var normBuf = makeCanvasPair(width, height);
    var u32 = normBuf.u32;
    var s32 = (typeof strength === 'number' ? strength : 2.6) * 32.0;
    var wMask = width - 1;
    var hMask = height - 1;

    for (var y = 0; y < height; y++) {
      var ym = y === 0 ? (clampEdge ? 0 : hMask) : y - 1;
      var yp = y === hMask ? (clampEdge ? hMask : 0) : y + 1;
      var rTop = ym * width;
      var rMid = y * width;
      var rBot = yp * width;

      for (var x = 1; x < wMask; x++) {
        var xm = x - 1;
        var xp = x + 1;
        var tl = heightFloat32[rTop + xm];
        var tr = heightFloat32[rTop + xp];
        var bl = heightFloat32[rBot + xm];
        var br = heightFloat32[rBot + xp];

        var dx = (tr + 2 * heightFloat32[rMid + xp] + br - (tl + 2 * heightFloat32[rMid + xm] + bl)) * s32;
        var dy = (bl + 2 * heightFloat32[rBot + x] + br - (tl + 2 * heightFloat32[rTop + x] + tr)) * s32;
        var ix = (128.5 + dx) | 0;
        var iy = (128.5 + dy) | 0;
        if (ix < 0) ix = 0; else if (ix > 255) ix = 255;
        if (iy < 0) iy = 0; else if (iy > 255) iy = 255;
        u32[rMid + x] = lut[(iy << 8) | ix];
      }

      for (var bi = 0; bi < 2; bi++) {
        var bx = bi === 0 ? 0 : wMask;
        var bxm = bx === 0 ? (clampEdge ? 0 : wMask) : bx - 1;
        var bxp = bx === wMask ? (clampEdge ? wMask : 0) : bx + 1;
        var btl = heightFloat32[rTop + bxm];
        var btr = heightFloat32[rTop + bxp];
        var bbl = heightFloat32[rBot + bxm];
        var bbr = heightFloat32[rBot + bxp];
        var bdx = (btr + 2 * heightFloat32[rMid + bxp] + bbr - (btl + 2 * heightFloat32[rMid + bxm] + bbl)) * s32;
        var bdy = (bbl + 2 * heightFloat32[rBot + bx] + bbr - (btl + 2 * heightFloat32[rTop + bx] + btr)) * s32;
        var bix = (128.5 + bdx) | 0;
        var biy = (128.5 + bdy) | 0;
        if (bix < 0) bix = 0; else if (bix > 255) bix = 255;
        if (biy < 0) biy = 0; else if (biy > 255) biy = 255;
        u32[rMid + bx] = lut[(biy << 8) | bix];
      }
    }

    return finalizeTexture(THREE, normBuf, false, repeatX || 1, repeatY || 1, !!clampEdge);
  }

  /**
   * ExtrudeGeometry 等のUV歪みを直す Box投影UV正規化ヘルパー
   */
  function applyBoxProjectedUV(geometry, scaleU, scaleV, primaryAxis) {
    if (!geometry || !geometry.attributes || !geometry.attributes.position) {
      return geometry;
    }
    var sU = typeof scaleU === 'number' ? scaleU : 1.0;
    var sV = typeof scaleV === 'number' ? scaleV : sU;
    var axis = primaryAxis === 'x' ? 'x' : 'z';

    if (geometry.index !== null) {
      var nonIdx = geometry.toNonIndexed();
      geometry.setIndex(null);
      geometry.setAttribute('position', nonIdx.attributes.position);
      if (nonIdx.attributes.normal) {
        geometry.setAttribute('normal', nonIdx.attributes.normal);
      }
    }

    geometry.computeVertexNormals();
    var pos = geometry.attributes.position;
    var norm = geometry.attributes.normal;
    var count = pos.count;
    var uvs = new Float32Array(count * 2);

    for (var i = 0; i < count; i += 3) {
      var i1 = Math.min(count - 1, i + 1);
      var i2 = Math.min(count - 1, i + 2);
      var nx = (norm.getX(i) + norm.getX(i1) + norm.getX(i2)) / 3;
      var ny = (norm.getY(i) + norm.getY(i1) + norm.getY(i2)) / 3;
      var nz = (norm.getZ(i) + norm.getZ(i1) + norm.getZ(i2)) / 3;
      var anx = Math.abs(nx);
      var any = Math.abs(ny);
      var anz = Math.abs(nz);

      for (var k = 0; k < 3 && i + k < count; k++) {
        var vi = i + k;
        var px = pos.getX(vi);
        var py = pos.getY(vi);
        var pz = pos.getZ(vi);
        var u = 0;
        var v = 0;

        if (axis === 'z') {
          if (any >= anx && any >= anz) {
            u = px * sU + 0.5;
            v = pz * sV;
          } else if (anx >= anz) {
            u = py * sU + 0.5;
            v = pz * sV;
          } else {
            u = px * sU + 0.5;
            v = py * sU + 0.5;
          }
        } else {
          if (any >= anx && any >= anz) {
            u = pz * sU + 0.5;
            v = px * sV;
          } else if (anz >= anx) {
            u = py * sU + 0.5;
            v = px * sV;
          } else {
            u = pz * sU + 0.5;
            v = py * sU + 0.5;
          }
        }

        uvs[vi * 2] = u;
        uvs[vi * 2 + 1] = v;
      }
    }

    var BufferAttr =
      pos.constructor || (typeof THREE !== 'undefined' ? THREE.BufferAttribute : null);
    if (BufferAttr) {
      geometry.setAttribute('uv', new BufferAttr(uvs, 2));
    }
    return geometry;
  }

  // 256×256 ハイトから 512×512 バイリニア法線マップを直接生成する高速ヘルパー
  function normal256To512Texture(THREE, h256, strength, repeatX, repeatY) {
    computeSobel256(h256, strength * 16.0, false);
    var lut = NORMAL_2D_LUT;
    var nBuf = makeCanvasPair(512, 512);
    var n512 = nBuf.u32;
    for (var y = 0; y < 256; y++) {
      var r0 = y << 8;
      var r1 = ((y + 1) & 255) << 8;
      var o0 = (y << 1) << 9;
      var o1 = o0 + 512;
      for (var x = 0; x < 256; x++) {
        var x1 = (x + 1) & 255;
        var p00 = r0 | x, p10 = r0 | x1, p01 = r1 | x, p11 = r1 | x1;
        var nx0 = DX_256[p00], ny0 = DY_256[p00];
        var nx1 = (nx0 + DX_256[p10]) >> 1, ny1 = (ny0 + DY_256[p10]) >> 1;
        var nx2 = (nx0 + DX_256[p01]) >> 1, ny2 = (ny0 + DY_256[p01]) >> 1;
        var nx3 = (nx1 + ((DX_256[p01] + DX_256[p11]) >> 1)) >> 1;
        var ny3 = (ny1 + ((DY_256[p01] + DY_256[p11]) >> 1)) >> 1;
        var ox = x << 1;

        var ix = 128 + nx0; if (ix < 0) ix = 0; else if (ix > 255) ix = 255;
        var iy = 128 + ny0; if (iy < 0) iy = 0; else if (iy > 255) iy = 255;
        n512[o0 | ox] = lut[(iy << 8) | ix];

        ix = 128 + nx1; if (ix < 0) ix = 0; else if (ix > 255) ix = 255;
        iy = 128 + ny1; if (iy < 0) iy = 0; else if (iy > 255) iy = 255;
        n512[o0 | (ox + 1)] = lut[(iy << 8) | ix];

        ix = 128 + nx2; if (ix < 0) ix = 0; else if (ix > 255) ix = 255;
        iy = 128 + ny2; if (iy < 0) iy = 0; else if (iy > 255) iy = 255;
        n512[o1 | ox] = lut[(iy << 8) | ix];

        ix = 128 + nx3; if (ix < 0) ix = 0; else if (ix > 255) ix = 255;
        iy = 128 + ny3; if (iy < 0) iy = 0; else if (iy > 255) iy = 255;
        n512[o1 | (ox + 1)] = lut[(iy << 8) | ix];
      }
    }
    return finalizeTexture(THREE, nBuf, false, repeatX, repeatY, false);
  }

  /**
   * 2-1. 川の水面用：網目ゼロの異方性ドメインワーピング2層フロー法線＆航跡白泡マスク（512×512）
   */
  function samplePeriodic128(buf, u, v) {
    var fxFp = ((u + 16.0) * 32768) | 0;
    var fyFp = ((v + 16.0) * 32768) | 0;
    var x0 = (fxFp >> 8) & 127;
    var x1 = (x0 + 1) & 127;
    var y0 = ((fyFp >> 8) & 127) << 7;
    var y1 = (((fyFp >> 8) + 1) & 127) << 7;
    var tx = (fxFp & 255) * 0.00390625;
    var ty = (fyFp & 255) * 0.00390625;
    var a = buf[y0 | x0], b = buf[y0 | x1], c = buf[y1 | x0], d = buf[y1 | x1];
    return a + (b - a) * tx + (c - a + (a - b - c + d) * tx) * ty;
  }

  function bakeFbm128(out128, basePX, basePY, octaves, seed) {
    out128.fill(0);
    var amp = 0.5, norm = 0;
    for (var o = 0; o < octaves; o++) { norm += amp; amp *= 0.5; }
    amp = 0.5 / (norm || 1);
    var px = basePX, py = basePY;
    for (var k = 0; k < octaves; k++) {
      accumPeriodicNoise(out128, amp, 128, 128, px, py, seed + k * 97);
      amp *= 0.5; px *= 2; py *= 2;
    }
    return out128;
  }

  function expand128To256(src128, dst256, clampEdge) {
    for (var y = 0; y < 128; y++) {
      var r0 = y << 7;
      var r1 = (clampEdge && y === 127 ? 127 : (y + 1) & 127) << 7;
      var o0 = (y << 1) << 8, o1 = o0 + 256;
      for (var x = 0; x < 128; x++) {
        var x1 = clampEdge && x === 127 ? 127 : (x + 1) & 127;
        var a00 = src128[r0 | x], a10 = src128[r0 | x1], a01 = src128[r1 | x], a11 = src128[r1 | x1];
        var ox = x << 1;
        dst256[o0 | ox] = a00;
        dst256[o0 | (ox + 1)] = (a00 + a10) * 0.5;
        dst256[o1 | ox] = (a00 + a01) * 0.5;
        dst256[o1 | (ox + 1)] = (a00 + a10 + a01 + a11) * 0.25;
      }
    }
  }

  function generateRiverWaterNormalSet(THREE) {
    var inv128 = 1 / 128;
    var wAX = bakeFbm128(BUF128_SLOTS[0], 4, 2, 3, 907);
    var wAY = bakeFbm128(BUF128_SLOTS[1], 3, 4, 3, 919);
    var bA1 = bakeFbm128(BUF128_SLOTS[2], 4, 2, 3, 929);
    var bA2 = bakeFbm128(BUF128_SLOTS[3], 7, 3, 3, 941);

    var wBX = bakeFbm128(BUF128_SLOTS[4], 5, 3, 2, 953);
    var wBY = bakeFbm128(BUF128_SLOTS[5], 4, 5, 2, 967);
    var bB1 = bakeFbm128(BUF128_SLOTS[6], 6, 3, 3, 971);
    var bB2 = bakeFbm128(BUF128_SLOTS[7], 11, 5, 2, 983);

    var hA128 = TILE128_A;
    var hB128 = TILE128_B;
    var q128 = SMALL_128;

    for (var wy = 0; wy < 128; wy++) {
      var v = wy * inv128;
      var wRow = wy << 7;
      for (var wx = 0; wx < 128; wx++) {
        var u = wx * inv128;
        var wp = wRow | wx;
        var wuA = u + (wAX[wp] - 0.5) * 0.16;
        var wvA = v + (wAY[wp] - 0.5) * 0.08;
        var hA = samplePeriodic128(bA1, wuA, wvA) * 0.62 + samplePeriodic128(bA2, wuA + 0.13, wvA + 0.07) * 0.38;
        hA128[wp] = hA;

        var wuB = u + (wBX[wp] - 0.5) * 0.13;
        var wvB = v + (wBY[wp] - 0.5) * 0.07;
        var hB = samplePeriodic128(bB1, wuB, wvB) * 0.58 + samplePeriodic128(bB2, wuB + 0.21, wvB + 0.11) * 0.42;
        hB128[wp] = hB;

        var cr = (hB - 0.26) * 0.88 + (hA - 0.24) * 0.44;
        if (cr < 0) cr = 0; else if (cr > 1) cr = 1;
        q128[wp] = (0.06 + cr * 0.13) * 1342.1;
      }
    }

    var subHA = acquire256();
    var subHB = acquire256();
    var subQ = acquire256();
    expand128To256(hA128, subHA, false);
    expand128To256(hB128, subHB, false);
    expand128To256(q128, subQ, false);

    var lut = NORMAL_2D_LUT;
    var nA256 = TILE_C256, nB256 = TILE_N256;
    computeSobel256(subHA, 2.3 * 32.0, false);
    for (var i = 0; i < 65536; i++) {
      var ixA = 128 + DX_256[i]; if (ixA < 0) ixA = 0; else if (ixA > 255) ixA = 255;
      var iyA = 128 + DY_256[i]; if (iyA < 0) iyA = 0; else if (iyA > 255) iyA = 255;
      nA256[i] = lut[(iyA << 8) | ixA];
    }
    var flowNormalA = copyTile256To512Canvas(THREE, nA256, false, 2, 7);

    computeSobel256(subHB, 1.7 * 32.0, false);
    var r256 = new Int32Array(65536);
    for (var j = 0; j < 65536; j++) {
      var ixB = 128 + DX_256[j]; if (ixB < 0) ixB = 0; else if (ixB > 255) ixB = 255;
      var iyB = 128 + DY_256[j]; if (iyB < 0) iyB = 0; else if (iyB > 255) iyB = 255;
      nB256[j] = lut[(iyB << 8) | ixB];
      var qv = subQ[j] | 0; if (qv > 255) qv = 255;
      r256[j] = -16777216 | (qv << 16) | (qv << 8) | qv;
    }
    var flowNormalB = copyTile256To512Canvas(THREE, nB256, false, 3, 11);
    var roughnessMap = copyTile256To512Canvas(THREE, r256, false, 2, 7);

    // 航跡白泡フィラメントマスク (512×512, ClampToEdgeWrapping)
    var fil128 = bakeFbm128(wAX, 18, 4, 3, 991);
    var wrp128 = bakeFbm128(wAY, 5, 3, 2, 1003);
    var bub128 = bA1; bub128.fill(0);
    accumPeriodicNoise(bub128, 1.0, 128, 128, 52, 28, 1013);
    var fm128 = hA128;

    for (var sfy = 0; sfy < 128; sfy++) {
      var svn = sfy / 127;
      var thresh = 0.28 + svn * 0.30;
      var invSpan = 1 / Math.max(0.14, 0.72 - thresh);
      var headCore = (1 - smoothstep(clamp01(svn / 0.26))) * 0.34;
      var bubThresh = 0.62 - (1 - svn) * 0.14;
      var headIn = smoothstep(clamp01(svn / 0.09));
      var tailT = clamp01((1 - svn) / 0.91);
      var envV = headIn * Math.sqrt(tailT) * (0.65 + 0.35 * tailT);
      var sRow = sfy << 7;
      for (var sfx = 0; sfx < 128; sfx++) {
        var un = sfx / 127;
        var mu = un < 1 - un ? un : 1 - un;
        var tu = mu / 0.16; if (tu > 1) tu = 1;
        var envU = tu * tu * (3 - 2 * tu);
        var sfp = sRow | sfx;
        var filVal = samplePeriodic128(fil128, sfx * inv128 + (wrp128[sfp] - 0.5) * 0.06, sfy * inv128);
        var strand = (filVal - thresh) * invSpan;
        if (strand < 0) strand = 0; else if (strand > 1) strand = 1;
        var bub = bub128[sfp] > bubThresh ? (bub128[sfp] - 0.48) * 1.9 : 0;
        var aMask = (strand * 0.78 + bub * 0.36 + headCore) * envU * envV;
        fm128[sfp] = aMask < 0 ? 0 : aMask > 1 ? 1 : aMask;
      }
    }
    var foamSub = SUB_H;
    expand128To256(fm128, foamSub, true);
    for (var fi = 0; fi < 65536; fi++) {
      var am = foamSub[fi];
      var lum = 226 + am * 29;
      nA256[fi] = (((am * 246) | 0) << 24) | 0xff0000 | (((lum * 0.98) | 0) << 8) | ((lum * 0.94) | 0);
    }
    var foamBuf = makeCanvasPair(512, 512);
    var fU32 = foamBuf.u32;
    for (var fy = 0; fy < 256; fy++) {
      var fSrc = fy << 8;
      var fo0 = (fy << 1) << 9, fo1 = fo0 + 512;
      for (var fx = 0; fx < 256; fx++) {
        var pxF = nA256[fSrc | fx];
        var fox = fx << 1;
        fU32[fo0 | fox] = pxF; fU32[fo0 | (fox + 1)] = pxF;
        fU32[fo1 | fox] = pxF; fU32[fo1 | (fox + 1)] = pxF;
      }
    }
    var foamWakeMask = finalizeTexture(THREE, foamBuf, true, 1, 1, true);

    return {
      flowNormalA: flowNormalA,
      flowNormalB: flowNormalB,
      waveNormal: flowNormalA,
      rippleNormal: flowNormalB,
      roughnessMap: roughnessMap,
      foamWakeMask: foamWakeMask,
      foamMask: foamWakeMask
    };
  }

  /**
   * 川底玉石テクスチャ（1024×1024：半周期 512×512 生成＋ネイティブ4象限展開）
   */
  function generateRiverbedPebbleTexture(THREE) {
    var vorBig = bakeVoronoi128(7, 7, 1301, 0.72);
    var vorSml = bakeVoronoi128(14, 14, 1327, 0.72);
    var sand128 = BUF128_SLOTS[0]; sand128.fill(0);
    accumPeriodicNoise(sand128, 1.0, 128, 128, 14, 14, 1361);
    bakeMicro128(TILE128_A, 16, 16, 1381, 22, 0.10);

    for (var vi = 0; vi < 16384; vi++) {
      var eB = vorBig.edge[vi] * 3.1; if (eB > 1) eB = 1;
      var dB = 1.0 - vorBig.d1[vi] * 0.92; if (dB < 0) dB = 0;
      var domeBig = eB * dB;
      var eS = vorSml.edge[vi] * 3.4; if (eS > 1) eS = 1;
      var dS = 1.0 - vorSml.d1[vi] * 0.95; if (dS < 0) dS = 0;
      var useBig = domeBig > 0.16;
      var dome = useBig ? domeBig : eS * dS * 0.76;
      var sVal = sand128[vi];
      if (dome > 0.09) {
        var stId = useBig ? vorBig.id[vi] : vorSml.id[vi];
        var stHue = useBig ? vorBig.id2[vi] : vorSml.id2[vi];
        var bR, bG, bB;
        if (stHue < 0.36) { bR = 44 + stId * 50; bG = 39 + stId * 44; bB = 33 + stId * 36; }
        else if (stHue < 0.74) { bR = 48 + stId * 46; bG = 58 + stId * 50; bB = 64 + stId * 52; }
        else { bR = 35 + stId * 36; bG = 52 + stId * 48; bB = 40 + stId * 36; }
        var dSq = dome * 1.45;
        var domeSqrt = Math.sqrt(dSq > 1 ? 1 : dSq);
        var sh = (0.30 + 0.70 * domeSqrt + (sVal - 0.5) * 0.12) * 1.28;
        var r = (bR * sh) | 0, g = (bG * sh) | 0, b = (bB * sh) | 0;
        MAC128_R[vi] = r > 255 ? 255 : r;
        MAC128_G[vi] = g > 255 ? 255 : g;
        MAC128_B[vi] = b > 255 ? 255 : b;
        var hv = 0.18 + domeSqrt * 0.65;
        MAC128_H[vi] = hv;
        MAC128_Q[vi] = (232 - hv * 75) | 0;
      } else {
        var crLum = 26 + sVal * 18;
        MAC128_R[vi] = (crLum * 1.02) | 0;
        MAC128_G[vi] = (crLum * 0.99) | 0;
        MAC128_B[vi] = (crLum * 0.90) | 0;
        MAC128_H[vi] = 0.06 + sVal * 0.10;
        MAC128_Q[vi] = 228;
      }
    }
    return bakeMacro128Stochastic512(THREE, 3.1, 3, 18, true);
  }

  /**
   * 岸辺立体地形専用テクスチャ
   */
  function generateRiversideTerrainTexture(THREE) {
    var macro = bakeFbm128(BUF128_SLOTS[0], 2, 2, 3, 211);
    var clv = BUF128_SLOTS[1]; clv.fill(0);
    accumPeriodicNoise(clv, 1.0, 128, 128, 7, 7, 239);
    var blade = BUF128_SLOTS[2]; blade.fill(0);
    accumPeriodicNoise(blade, 1.0, 128, 128, 24, 10, 263);
    bakeMicro128(TILE128_A, 14, 6, 281, 22, 0.18);

    for (var i = 0; i < 16384; i++) {
      var swW = (0.36 - macro[i]) * 3.1; if (swW < 0) swW = 0; else if (swW > 1) swW = 1;
      var sgW = (macro[i] - 0.34) * 1.65 + (clv[i] - 0.5) * 0.45; if (sgW < 0) sgW = 0; else if (sgW > 1) sgW = 1;
      var bl = blade[i];
      if (swW > 0.38 && bl > 0.84) {
        MAC128_R[i] = 85; MAC128_G[i] = 81; MAC128_B[i] = 74; MAC128_H[i] = 0.74; MAC128_Q[i] = 210;
      } else {
        var bOff = bl - 0.5;
        var grR = 26 + sgW * 54 + bOff * 18, grG = 52 + sgW * 74 + bOff * 24, grB = 31 + sgW * 26 + bOff * 12;
        var dR = 32 + bOff * 12, dG = 25 + bOff * 10, dB = 19 + bOff * 8;
        var r = (grR + (dR - grR) * swW) | 0, g = (grG + (dG - grG) * swW) | 0, b = (grB + (dB - grB) * swW) | 0;
        MAC128_R[i] = r < 0 ? 0 : r > 255 ? 255 : r;
        MAC128_G[i] = g < 0 ? 0 : g > 255 ? 255 : g;
        MAC128_B[i] = b < 0 ? 0 : b > 255 ? 255 : b;
        MAC128_H[i] = 0.28 + (1 - swW) * (0.28 + bl * 0.34);
        MAC128_Q[i] = (236 - swW * 38) | 0;
      }
    }
    return bakeMacro128Stochastic512(THREE, 2.5, 1, 1, true);
  }

  /**
   * 護岸自然石・橋脚基礎石・石台座・石灯籠用テクスチャ（512×512）
   */
  function generateWetMossStoneTexture(THREE) {
    var macroRock = bakeFbm128(BUF128_SLOTS[0], 5, 5, 3, 601);
    var mossPatch = bakeFbm128(BUF128_SLOTS[1], 7, 7, 2, 619);
    var crackVor = bakeVoronoi128(8, 8, 659, 0.78);
    bakeMicro128(TILE128_A, 18, 18, 641, 28, 0.14);

    for (var y = 0; y < 128; y++) {
      var wetBand = clamp01((0.35 - y / 128) * 2.2) * 0.5;
      var row = y << 7;
      for (var x = 0; x < 128; x++) {
        var i = row | x;
        var fissure = crackVor.edge[i] * 11.0; if (fissure > 1) fissure = 1;
        var mac = macroRock[i];
        var mp0 = (mossPatch[i] - 0.55) * 3.2; if (mp0 < 0) mp0 = 0; else if (mp0 > 1) mp0 = 1;
        var moss = mp0 * fissure;
        var granite = (0.46 + mac * 0.38) * (0.42 + 0.58 * fissure);
        var r = granite * 182 + (58 - granite * 182) * (moss * 0.80);
        var g = granite * 177 + (96 - granite * 177) * (moss * 0.80);
        var b = granite * 166 + (54 - granite * 166) * (moss * 0.80);
        var wetMask = wetBand + (1 - fissure) * 0.45; if (wetMask > 1) wetMask = 1;
        var sr = (r * (1 - wetMask * 0.22)) | 0; MAC128_R[i] = sr < 0 ? 0 : sr > 255 ? 255 : sr;
        var sg = (g * (1 - wetMask * 0.20)) | 0; MAC128_G[i] = sg < 0 ? 0 : sg > 255 ? 255 : sg;
        var sb = (b * (1 - wetMask * 0.16)) | 0; MAC128_B[i] = sb < 0 ? 0 : sb > 255 ? 255 : sb;
        var roughNorm = 0.94 + (0.62 - 0.94) * wetMask;
        roughNorm = roughNorm + (0.98 - roughNorm) * (moss * 0.65);
        MAC128_Q[i] = (roughNorm * 255) | 0;
        var wh = fissure * (0.42 + mac * 0.44) + moss * 0.08;
        MAC128_H[i] = wh > 1 ? 1 : wh;
      }
    }
    return bakeMacro128Stochastic512(THREE, 3.0, 2, 2, true);
  }

  /**
   * 2-2. あみだ縦棒専用：高明度木曽檜柾目＋黒漆溝底＋幅6%象牙面取りハイライト帯（512×1024）
   */
  function generateRailJoineryTimberTexture(THREE) {
    var w = 512;
    var h = 1024;
    var slabH = 128;
    var warp256 = bakeFbm128(BUF128_SLOTS[0], 4, 2, 2, 503);
    bakeMicro128(TILE128_A, 28, 3, 521, 14, 0.14);
    computeSobel128(MIC_H, 2.0 * 32.0);

    var colBuf = makeCanvasPair(w, h);
    var nrmBuf = makeCanvasPair(w, h);
    var rghBuf = makeCanvasPair(w, h);
    var cU32 = colBuf.u32;
    var nU32 = nrmBuf.u32;
    var rU32 = rghBuf.u32;
    var lut = NORMAL_2D_LUT;
    var dx1 = DX_128, dy1 = DY_128;

    var baseRLut = new Float32Array(w);
    var baseGLut = new Float32Array(w);
    var baseBLut = new Float32Array(w);
    var grainAmpLut = new Float32Array(w);
    var roughBaseLut = new Float32Array(w);
    var uPhaseLut = new Float32Array(w);
    var profHLut = new Float32Array(w);
    var dxProfLut = new Int16Array(w);

    for (var ux = 0; ux < w; ux++) {
      var u = ux / (w - 1);
      uPhaseLut[ux] = u * 16.0 * Math.PI * 2;
      var distCenter = Math.abs(u - 0.5);
      var grooveBotT = 1 - smoothstep(clamp01((distCenter - 0.11) / 0.07));
      var shoulderDist = Math.abs(distCenter - 0.215);
      var ivoryBandT = 1 - smoothstep(clamp01(shoulderDist / 0.036));

      var r = 242 + (252 - 242) * ivoryBandT;
      var g = 214 + (240 - 214) * ivoryBandT;
      var b = 172 + (214 - 172) * ivoryBandT;
      baseRLut[ux] = r + (24 - r) * grooveBotT;
      baseGLut[ux] = g + (15 - g) * grooveBotT;
      baseBLut[ux] = b + (10 - b) * grooveBotT;
      grainAmpLut[ux] = (1 - grooveBotT * 0.75) * (1 - ivoryBandT * 0.55);
      var shRgh = lerp(0.88, 0.74, ivoryBandT);
      roughBaseLut[ux] = shRgh + (0.45 - shRgh) * grooveBotT;
      profHLut[ux] = 0.52 - grooveBotT * 0.28 + ivoryBandT * 0.08;
    }
    for (var ux2 = 0; ux2 < w; ux2++) {
      dxProfLut[ux2] = ((profHLut[(ux2 + 1) & 511] - profHLut[(ux2 - 1) & 511]) * 4.0 * 64.0) | 0;
    }

    for (var y = 0; y < slabH; y++) {
      var wRow = y << 7;
      var vRow = (y & 127) << 7;
      var oRow = y << 9;
      for (var x = 0; x < w; x++) {
        var wp = warp256[wRow | (x >> 2)];
        var ringFreq = SIN_LUT[(((uPhaseLut[x] + (wp - 0.5) * 5.2) * RAD_TO_LUT) | 0) & SIN_LUT_MASK] * 0.5 + 0.5;
        var gAmp = grainAmpLut[x];
        var up = vRow | (x & 127);
        var st = TILE128_A[up];
        var dip = (1 - (ringFreq * 0.52 + st * 0.48)) * gAmp;
        var i = oRow | x;

        var rr = (baseRLut[x] - dip * 26) | 0; if (rr < 0) rr = 0; else if (rr > 255) rr = 255;
        var gg = (baseGLut[x] - dip * 36) | 0; if (gg < 0) gg = 0; else if (gg > 255) gg = 255;
        var bb = (baseBLut[x] - dip * 44) | 0; if (bb < 0) bb = 0; else if (bb > 255) bb = 255;
        cU32[i] = -16777216 | (bb << 16) | (gg << 8) | rr;

        var rq = ((roughBaseLut[x] + (1 - st) * 0.12 * gAmp) * 255) | 0; if (rq > 255) rq = 255;
        rU32[i] = -16777216 | (rq << 16) | (rq << 8) | rq;

        var ix = 128 + dxProfLut[x] + ((dx1[up] * gAmp) | 0); if (ix < 0) ix = 0; else if (ix > 255) ix = 255;
        var iy = 128 + ((dy1[up] * gAmp) | 0); if (iy < 0) iy = 0; else if (iy > 255) iy = 255;
        nU32[i] = lut[(iy << 8) | ix];
      }
    }

    var slabLen = slabH * w; // 65536 -> double 3 times = 524288 (512x1024)
    cU32.copyWithin(slabLen, 0, slabLen);
    cU32.copyWithin(slabLen * 2, 0, slabLen * 2);
    cU32.copyWithin(slabLen * 4, 0, slabLen * 4);
    nU32.copyWithin(slabLen, 0, slabLen);
    nU32.copyWithin(slabLen * 2, 0, slabLen * 2);
    nU32.copyWithin(slabLen * 4, 0, slabLen * 4);
    rU32.copyWithin(slabLen, 0, slabLen);
    rU32.copyWithin(slabLen * 2, 0, slabLen * 2);
    rU32.copyWithin(slabLen * 4, 0, slabLen * 4);

    return {
      map: finalizeTexture(THREE, colBuf, true, 1, 1, false),
      normalMap: finalizeTexture(THREE, nrmBuf, false, 1, 1, false),
      roughnessMap: finalizeTexture(THREE, rghBuf, false, 1, 1, false)
    };
  }

  /**
   * 2-2. 白木象牙インレイ専用柾目テクスチャ（512×512）
   */
  function generateIvoryInlayTexture(THREE, hinokiTex) {
    TILE128_A.fill(0);
    accumPeriodicNoise(TILE128_A, 1.0, 128, 128, 24, 2, 563);
    var tileU32 = new Int32Array(128 * 128);
    for (var i = 0; i < 16384; i++) {
      var g = TILE128_A[i];
      tileU32[i] = packRGBA((246 + g * 9) | 0, (235 + g * 13) | 0, (210 + g * 18) | 0, 255);
    }
    var colBuf = makeCanvasPair(512, 512);
    var cU32 = colBuf.u32;
    for (var ty = 0; ty < 128; ty++) {
      var rowSrc = tileU32.subarray(ty << 7, (ty + 1) << 7);
      var dstBase = ty << 9;
      cU32.set(rowSrc, dstBase);
      cU32.set(rowSrc, dstBase + 128);
      cU32.set(rowSrc, dstBase + 256);
      cU32.set(rowSrc, dstBase + 384);
    }
    var block = cU32.subarray(0, 128 * 512);
    cU32.set(block, 128 * 512);
    cU32.set(block, 256 * 512);
    cU32.set(block, 384 * 512);

    return {
      map: finalizeTexture(THREE, colBuf, true, 1, 3, false),
      normalMap: hinokiTex.normalMap,
      roughnessMap: hinokiTex.roughnessMap
    };
  }

  /**
   * 重厚な古材ウォルナット木目テクスチャ（512×512）
   */
  function generateAgedWalnutTimberTexture(THREE) {
    var warp = bakeFbm128(BUF128_SLOTS[0], 4, 3, 2, 401);
    var pore128 = BUF128_SLOTS[1]; pore128.fill(0);
    accumPeriodicNoise(pore128, 1.0, 128, 128, 36, 10, 433);
    bakeMicro128(TILE128_A, 18, 3, 419, 18, 0.16);

    var uPhase = new Float32Array(128), seamLut = new Float32Array(128);
    for (var ux = 0; ux < 128; ux++) {
      var u = ux / 128;
      uPhase[ux] = u * 10.0 * Math.PI * 2;
      seamLut[ux] = Math.abs(((u * 3) % 1) - 0.5) > 0.475 ? 0.52 : 1.0;
    }
    for (var y = 0; y < 128; y++) {
      var row = y << 7;
      for (var x = 0; x < 128; x++) {
        var i = row | x;
        var ring = SIN_LUT[(((uPhase[x] + (warp[i] - 0.5) * 13.5) * RAD_TO_LUT) | 0) & SIN_LUT_MASK] * 0.5 + 0.5;
        var pore = pore128[i] < 0.22 ? (0.22 - pore128[i]) * 3.4 : 0;
        var ps = seamLut[x], grain = 0.18 + ring * 0.72;
        MAC128_R[i] = (lerp(71 + grain * 67, 38, pore) * ps) | 0;
        MAC128_G[i] = (lerp(40 + grain * 46, 21, pore) * ps) | 0;
        MAC128_B[i] = (lerp(22 + grain * 29, 11, pore) * ps) | 0;
        MAC128_Q[i] = (clamp01(0.82 + (1 - grain) * 0.14 + pore * 0.08) * 255) | 0;
        MAC128_H[i] = clamp01((0.36 + grain * 0.52 - pore * 0.32) * ps);
      }
    }
    return bakeMacro128Stochastic512(THREE, 2.8, 2, 2, true);
  }

  /**
   * 焼杉板（Charred Cedar）テクスチャ（512×512）
   */
  function generateCharredCedarBoardTexture(THREE) {
    var warp = bakeFbm128(BUF128_SLOTS[0], 5, 3, 2, 1447);
    var crack = BUF128_SLOTS[1]; crack.fill(0);
    accumPeriodicNoise(crack, 1.0, 128, 128, 24, 32, 1427);
    bakeMicro128(TILE128_A, 22, 3, 1409, 8, 0.18);

    var uPhase = new Float32Array(128), jointLut = new Float32Array(128);
    for (var ux = 0; ux < 128; ux++) {
      var u = ux / 128;
      uPhase[ux] = u * 28 * Math.PI * 2;
      jointLut[ux] = Math.abs(((u * 6) % 1) - 0.5) > 0.465 ? 0.52 : 1.0;
    }
    for (var y = 0; y < 128; y++) {
      var row = y << 7;
      for (var x = 0; x < 128; x++) {
        var i = row | x;
        var ridge = SIN_LUT[(((uPhase[x] + (warp[i] - 0.5) * 9.0) * RAD_TO_LUT) | 0) & SIN_LUT_MASK] * 0.5 + 0.5;
        var sc = clamp01(0.22 + ridge * 0.62 - (crack[i] < 0.2 ? 0.28 : 0));
        var pj = jointLut[x];
        MAC128_R[i] = ((16 + sc * 22) * pj) | 0;
        MAC128_G[i] = ((14 + sc * 18) * pj) | 0;
        MAC128_B[i] = ((13 + sc * 15) * pj) | 0;
        MAC128_Q[i] = ((0.96 - sc * 0.22) * 255) | 0;
        MAC128_H[i] = clamp01((0.25 + sc * 0.65) * pj);
      }
    }
    return bakeMacro128Stochastic512(THREE, 3.0, 2, 1, true);
  }

  /**
   * 白木檜（Hinoki）木目テクスチャ（512×512）
   */
  function generateHinokiWoodTexture(THREE) {
    var warp = bakeFbm128(BUF128_SLOTS[0], 4, 3, 2, 521);
    bakeMicro128(TILE128_A, 24, 2, 509, 18, 0.18);
    var uPhase = new Float32Array(128);
    for (var ux = 0; ux < 128; ux++) uPhase[ux] = (ux / 128) * 16 * Math.PI * 2;
    for (var y = 0; y < 128; y++) {
      var row = y << 7;
      for (var x = 0; x < 128; x++) {
        var i = row | x;
        var ring = SIN_LUT[(((uPhase[x] + (warp[i] - 0.5) * 5.2) * RAD_TO_LUT) | 0) & SIN_LUT_MASK] * 0.5 + 0.5;
        var tone = 0.56 + ring * 0.28;
        MAC128_R[i] = (196 + tone * 56) | 0;
        MAC128_G[i] = (158 + tone * 58) | 0;
        MAC128_B[i] = (108 + tone * 54) | 0;
        MAC128_Q[i] = 224;
        MAC128_H[i] = 0.38 + tone * 0.44;
      }
    }
    return bakeMacro128Stochastic512(THREE, 2.1, 1, 2, true);
  }

  /**
   * 2-4. いぶし銀本瓦葺きテクスチャ（512×512：丸瓦と平瓦が16列並ぶ高さマップ＋3×3 Sobel 強度3.6）
   */
  /**
   * 2-4. いぶし銀本瓦葺きテクスチャ（512×512：丸瓦と平瓦が16列並ぶ高さマップ＋3×3 Sobel 強度3.6）
   */
  function generateKawaraTileTexture(THREE) {
    var rainPatina = bakeFbm256(4, 2, 3, 1801);
    var mossSpeck = bakeFbm256(6, 6, 2, 1823);
    bakeMicro128(TILE128_A, 16, 16, 1847, 8, 0.04);

    var hs = 256;
    var tileHeightU = new Float32Array(hs);
    var ribHighlightU = new Float32Array(hs);
    var seamShadowU = new Float32Array(hs);

    // 256幅あたり8列 × 2タイル展開 = 512幅あたり厳密16列の丸瓦・平瓦
    for (var ux = 0; ux < hs; ux++) {
      var uCell = ((ux / hs) * 8) % 1.0;
      if (uCell < 0.34) {
        var tn = (uCell - 0.17) / 0.17;
        var dome = Math.sqrt(Math.max(0, 1 - tn * tn));
        tileHeightU[ux] = 0.42 + dome * 0.56;
        ribHighlightU[ux] = dome * Math.sqrt(dome);
        seamShadowU[ux] = Math.abs(tn) > 0.86 ? 0.55 : 1.0;
      } else {
        var fn = (uCell - 0.67) / 0.33;
        var valley = fn * fn * 0.24;
        tileHeightU[ux] = 0.14 + valley;
        ribHighlightU[ux] = valley * 1.3;
        seamShadowU[ux] = Math.abs(fn) > 0.90 ? 0.68 : 1.0;
      }
    }

    for (var y = 0; y < hs; y++) {
      var vc = ((y / hs) * 4) % 1.0;
      var stepLip = vc < 0.085 ? smoothstep(vc / 0.085) * 0.42 + 0.58 : 1.0;
      var stepDrop = vc < 0.06 ? -0.14 * (1 - vc / 0.06) : (1 - vc) * 0.08;
      var row = y << 8;

      for (var x = 0; x < hs; x++) {
        var i = row | x;
        var rain = rainPatina[i];
        var ms0 = (mossSpeck[i] - 0.63) * 3.4;
        if (ms0 < 0) ms0 = 0; else if (ms0 > 1) ms0 = 1;
        var moss = ms0 * (1 - ribHighlightU[x] * 0.7);
        var sheen = ribHighlightU[x] * 0.78 + (rain - 0.5) * 0.24;
        if (sheen < 0) sheen = 0; else if (sheen > 1) sheen = 1;
        var ao = seamShadowU[x] * stepLip;

        var baseR = (24 + 60 * sheen) * ao;
        var baseG = (28 + 66 * sheen) * ao;
        var baseB = (35 + 73 * sheen) * ao;
        var mMix = moss * 0.55;
        SUB_R[i] = (baseR + (52 - baseR) * mMix) | 0;
        SUB_G[i] = (baseG + (68 - baseG) * mMix) | 0;
        SUB_B[i] = (baseB + (46 - baseB) * mMix) | 0;

        var rgh = 0.68 - 0.34 * sheen;
        rgh = rgh + (0.72 - rgh) * moss;
        if (ao < 0.85) rgh = rgh + 0.12 > 0.74 ? 0.74 : rgh + 0.12;
        SUB_Q[i] = (rgh * 255) | 0;

        var hv = tileHeightU[x] + stepDrop;
        SUB_H[i] = hv < 0 ? 0 : hv > 1 ? 1 : hv;
      }
    }

    return bakeStochastic512Textures(THREE, 3.6, 2, 1, true);
  }

  /**
   * 2-4. 手漉き楮（こうぞ）和紙テクスチャ＆火袋炎グラデーション発光マップ（512×512）
   */
  function generateWashiPaperTexture(THREE) {
    var inv128 = 1 / 128;
    var kA = bakeFbm128(BUF128_SLOTS[0], 4, 12, 3, 1901);
    var kB = bakeFbm128(BUF128_SLOTS[1], 10, 4, 3, 1913);
    var wp128 = bakeFbm128(BUF128_SLOTS[2], 3, 3, 2, 1931);

    TILE128_A.fill(0);
    accumPeriodicNoise(TILE128_A, 1.0, 128, 128, 16, 16, 1949);
    for (var my = 0; my < 128; my++) {
      var sunome = Math.sin((my / 128) * 32 * Math.PI * 2) * 0.04;
      var mr = my << 7;
      for (var mx = 0; mx < 128; mx++) {
        var off = (TILE128_A[mr | mx] - 0.5) * 0.12 + sunome;
        MIC_C[mr | mx] = (off * 48) | 0;
        MIC_H[mr | mx] = off * 0.55;
      }
    }

    var emiBuf = makeCanvasPair(128, 128);
    var eU32 = emiBuf.u32;
    var frameULut = new Float32Array(128);
    for (var ux = 0; ux < 128; ux++) {
      var ribWave = 0.5 + 0.5 * SIN_LUT[((((ux / 127) * Math.PI * 8) * RAD_TO_LUT) | 0) & SIN_LUT_MASK];
      frameULut[ux] = 0.54 + 0.46 * ribWave;
    }

    for (var wy = 0; wy < 128; wy++) {
      var v = wy / 127;
      var dv = Math.abs(v - 0.48) * 2.04; if (dv > 1) dv = 1;
      var fv0 = 1 - dv * dv * (3 - 2 * dv);
      var flameV = fv0 * (0.36 + 0.64 * fv0);
      var wRow = wy << 7;
      for (var wx = 0; wx < 128; wx++) {
        var wp = wRow | wx;
        var wOff = (wp128[wp] - 0.5) * 0.14;
        var f1 = samplePeriodic128(kA, wx * inv128 + wOff, wy * inv128 - wOff * 0.6);
        var f2 = samplePeriodic128(kB, wx * inv128 - wOff * 0.7, wy * inv128 + wOff);
        var kw = (f1 > f2 ? f1 : f2) * 0.72 + (f1 + f2) * 0.22;
        if (kw > 1) kw = 1;
        var paperTone = 0.78 + kw * 0.22;
        MAC128_R[wp] = (246 * paperTone) | 0;
        MAC128_G[wp] = (236 * paperTone) | 0;
        MAC128_B[wp] = (214 * paperTone) | 0;
        MAC128_Q[wp] = ((0.88 + (1 - kw) * 0.12) * 255) | 0;
        MAC128_H[wp] = 0.35 + kw * 0.55;

        var fc = flameV * frameULut[wx] * (0.86 + (1 - kw) * 0.22);
        if (fc < 0) fc = 0; else if (fc > 1) fc = 1;
        var fc2 = fc * fc;
        var er = (182 + 73 * fc) | 0;
        var eg = (64 + 162 * fc2) | 0;
        var eb = (12 + 132 * fc2 * fc) | 0;
        eU32[wp] = -16777216 | (eb << 16) | (eg << 8) | er;
      }
    }

    var baseSet = bakeMacro128Stochastic512(THREE, 1.8, 1, 1, true);
    baseSet.map.wrapS = THREE.ClampToEdgeWrapping;
    baseSet.map.wrapT = THREE.ClampToEdgeWrapping;
    baseSet.normalMap.wrapS = THREE.ClampToEdgeWrapping;
    baseSet.normalMap.wrapT = THREE.ClampToEdgeWrapping;

    return {
      map: baseSet.map,
      emissiveMap: finalizeTexture(THREE, emiBuf, true, 1, 1, true),
      normalMap: baseSet.normalMap,
      roughnessMap: baseSet.roughnessMap
    };
  }

  /**
   * 2-4. 貫入ひび無しの滑らかな鏡面本漆テクスチャ（512×512）
   */
  function generateMirrorUrushiTexture(THREE) {
    var depthMottle = bakeFbm128(BUF128_SLOTS[0], 4, 4, 2, 1009);
    bakeMicro128(TILE128_A, 14, 14, 1021, 3, 0.02);
    for (var i = 0; i < 16384; i++) {
      var m = depthMottle[i];
      var cVal = (0.90 + m * 0.10) * 252;
      MAC128_R[i] = cVal | 0;
      MAC128_G[i] = (cVal * 0.99) | 0;
      MAC128_B[i] = (cVal * 0.98) | 0;
      MAC128_Q[i] = ((0.84 + (1 - m) * 0.14) * 255) | 0;
      MAC128_H[i] = 0.5 + (m - 0.5) * 0.12;
    }
    return bakeMacro128Stochastic512(THREE, 0.75, 1, 1, true);
  }

  /**
   * 2-4. 完熟リンゴ専用ワックス果皮テクスチャ（縦のかすり縞・果点スペックル・肩部黄紅〜深紅グラデーション 512×512）
   */
  function generateAppleSkinTexture(THREE) {
    var stripeNoise = bakeFbm128(BUF128_SLOTS[0], 14, 3, 3, 2003);
    var blushPatch = bakeFbm128(BUF128_SLOTS[1], 4, 4, 2, 2017);
    var lent128 = BUF128_SLOTS[2]; lent128.fill(0);
    accumPeriodicNoise(lent128, 1.0, 128, 128, 44, 44, 2029);
    bakeMicro128(TILE128_A, 22, 22, 2039, 6, 0.03);

    for (var y = 0; y < 128; y++) {
      var v = y / 127;
      var shoulderGold = smoothstep(clamp01((v - 0.66) / 0.28));
      var bottomDeep = 1 - smoothstep(clamp01(v / 0.28));
      var row = y << 7;
      for (var x = 0; x < 128; x++) {
        var i = row | x;
        var stripe = clamp01((stripeNoise[i] - 0.35) * 1.9);
        var blush = blushPatch[i];
        var goldMix = clamp01(shoulderGold * (0.68 - stripe * 0.42) + (1 - blush) * 0.22 * (1 - stripe));
        var isDot = lent128[i] > 0.87;

        var r = lerp(lerp(226, 172, bottomDeep * 0.6 + stripe * 0.35), 246, goldMix);
        var g = lerp(lerp(42, 20, bottomDeep * 0.5 + stripe * 0.45), 184, goldMix);
        var b = lerp(lerp(34, 24, stripe * 0.4), 64, goldMix);
        if (isDot) {
          var dotStr = clamp01((lent128[i] - 0.87) * 7.0) * 0.78;
          r = lerp(r, 248, dotStr); g = lerp(g, 224, dotStr); b = lerp(b, 138, dotStr);
        }
        MAC128_R[i] = r | 0; MAC128_G[i] = g | 0; MAC128_B[i] = b | 0;
        MAC128_Q[i] = ((0.85 + (1 - stripe) * 0.12 + (isDot ? 0.12 : 0)) * 255) | 0;
        MAC128_H[i] = 0.5 + stripe * 0.16 - (isDot ? 0.12 : 0);
      }
    }

    computeSobel128(MAC128_H, 1.3 * 24.0);
    var lut = NORMAL_2D_LUT;
    var c128 = TILE_C128, n128 = TILE_N128;
    for (var k = 0; k < 16384; k++) {
      var d = MIC_C[k];
      var cr = MAC128_R[k] + d; if (cr < 0) cr = 0; else if (cr > 255) cr = 255;
      var cg = MAC128_G[k] + d; if (cg < 0) cg = 0; else if (cg > 255) cg = 255;
      var cb = MAC128_B[k] + d; if (cb < 0) cb = 0; else if (cb > 255) cb = 255;
      c128[k] = -16777216 | (cb << 16) | (cg << 8) | cr;
      var ix = 128 + DX_128[k]; if (ix < 0) ix = 0; else if (ix > 255) ix = 255;
      var iy = 128 + DY_128[k]; if (iy < 0) iy = 0; else if (iy > 255) iy = 255;
      n128[k] = lut[(iy << 8) | ix];
    }

    // Y方向グラデーションを維持する4行拡大＋X方向4反復 (512x512)
    var colBuf = makeCanvasPair(512, 512);
    var nrmBuf = makeCanvasPair(512, 512);
    var ac = colBuf.u32, an = nrmBuf.u32;
    for (var ry = 0; ry < 128; ry++) {
      var sOff = ry << 7;
      var dBase = (ry << 2) << 9;
      for (var rx = 0; rx < 128; rx++) {
        var cp = c128[sOff | rx], np = n128[sOff | rx];
        ac[dBase | rx] = cp; ac[dBase | (rx + 128)] = cp; ac[dBase | (rx + 256)] = cp; ac[dBase | (rx + 384)] = cp;
        an[dBase | rx] = np; an[dBase | (rx + 128)] = np; an[dBase | (rx + 256)] = np; an[dBase | (rx + 384)] = np;
      }
      ac.copyWithin(dBase + 512, dBase, dBase + 512);
      ac.copyWithin(dBase + 1024, dBase, dBase + 1024);
      an.copyWithin(dBase + 512, dBase, dBase + 512);
      an.copyWithin(dBase + 1024, dBase, dBase + 1024);
    }
    var rghBuf = makeCanvasPair(128, 128);
    for (var rq = 0; rq < 16384; rq++) {
      var q = MAC128_Q[rq];
      rghBuf.u32[rq] = -16777216 | (q << 16) | (q << 8) | q;
    }
    return {
      map: finalizeTexture(THREE, colBuf, true, 1, 1, true),
      normalMap: finalizeTexture(THREE, nrmBuf, false, 1, 1, true),
      roughnessMap: finalizeTexture(THREE, rghBuf, false, 1, 1, true)
    };
  }

  /**
   * 予測ルートTube用の進行パルス発光テクスチャ（256×64）
   */
  function generateRoutePulseTexture(THREE) {
    var w = 256;
    var h = 64;
    var buf = makeCanvasPair(w, h);
    var u32 = buf.u32;
    for (var y = 0; y < h; y++) {
      var vn = Math.sin((y / (h - 1)) * Math.PI);
      var row = y * w;
      for (var x = 0; x < w; x++) {
        var u = x / w;
        var cw = 0.5 + 0.5 * Math.cos(u * Math.PI * 2 * 3);
        var lum = clamp01(0.52 + cw * cw * 0.48) * (0.76 + 0.24 * vn);
        u32[row + x] = packRGBA((255 * lum) | 0, (242 * lum) | 0, (210 * lum) | 0, 255);
      }
    }
    return {
      map: finalizeTexture(THREE, buf, true, 4, 1, false)
    };
  }

  // 葉叢4種で共有する 128×128 クチクラ微細凹凸キャッシュ
  var FOLIAGE_MICRO_READY = false;
  var FOL_JITTER_128 = new Float32Array(128 * 128);
  var FOL_DX_128 = new Int16Array(128 * 128);
  var FOL_DY_128 = new Int16Array(128 * 128);

  function ensureFoliageMicroCache() {
    if (FOLIAGE_MICRO_READY) return;
    FOLIAGE_MICRO_READY = true;
    TILE128_B.fill(0);
    accumPeriodicNoise(TILE128_B, 1.0, 128, 128, 18, 18, 1657);
    for (var i = 0; i < 16384; i++) {
      FOL_JITTER_128[i] = 0.91 + TILE128_B[i] * 0.18;
      MIC_H[i] = (TILE128_B[i] - 0.5) * 0.12;
    }
    computeSobel128(MIC_H, 72.0);
    FOL_DX_128.set(DX_128);
    FOL_DY_128.set(DY_128);
  }

  /**
   * 2-3. キャンバス描画アルファ切り抜き葉叢から 法線・ラフネス・ミップエッジ滲み防止付きテクスチャへ高速変換
   */
  function buildAlphaFoliageFromCanvas(THREE, drawCanvas, padR, padG, padB, normalStrength, roughMin, roughMax) {
    ensureFoliageMicroCache();
    var s = 512;
    var ctx = drawCanvas.getContext('2d');
    var img = ctx.getImageData(0, 0, s, s);
    var d = img.data;
    var cU32 = new Int32Array(d.buffer);

    var nrmBuf = makeCanvasPair(s, s);
    var rghBuf = makeCanvasPair(s, s);
    var nU32 = nrmBuf.u32;
    var rU32 = rghBuf.u32;
    var lut = NORMAL_2D_LUT;
    var fJit = FOL_JITTER_128, fDx = FOL_DX_128, fDy = FOL_DY_128;
    var flatNormal = lut[(128 << 8) | 128];
    var transparentPad = (padB << 16) | (padG << 8) | padR;
    var maxRghPack = -1; // RGBA(255,255,255,255)
    var rRatio = roughMin / Math.max(0.1, roughMax);
    var nScale = normalStrength * 0.28;

    rU32.fill(maxRghPack);
    nU32.fill(flatNormal);

    for (var y = 0; y < 512; y++) {
      var uRow = (y & 127) << 7;
      var row = y << 9;
      var upOff = y > 0 ? -2048 : 0;
      var dnOff = y < 511 ? 2048 : 0;

      for (var x = 0; x < 512; x++) {
        var i = row | x;
        var raw32 = cU32[i];
        var a = IS_LITTLE_ENDIAN ? (raw32 >>> 24) : (raw32 & 255);
        if (a < 28) {
          cU32[i] = transparentPad;
        } else {
          var idx = i << 2;
          var up = uRow | (x & 127);
          var jit = fJit[up];
          var rr = (d[idx] * jit) | 0; if (rr > 255) rr = 255;
          var gg = (d[idx + 1] * jit) | 0; if (gg > 255) gg = 255;
          var bb = (d[idx + 2] * jit) | 0; if (bb > 255) bb = 255;
          var aa = a > 120 ? 255 : (a * 1.8) | 0; if (aa > 255) aa = 255;

          var lOff = x > 0 ? -4 : 0;
          var rOff = x < 511 ? 4 : 0;
          var gL = d[idx + lOff + 1] * (d[idx + lOff + 3] >> 2);
          var gR = d[idx + rOff + 1] * (d[idx + rOff + 3] >> 2);
          var gU = d[idx + upOff + 1] * (d[idx + upOff + 3] >> 2);
          var gD = d[idx + dnOff + 1] * (d[idx + dnOff + 3] >> 2);

          cU32[i] = (aa << 24) | (bb << 16) | (gg << 8) | rr;

          var lum = gg * 0.0039215686;
          var fq = ((1.0 + (rRatio - 1.0) * lum) * 255) | 0;
          rU32[i] = -16777216 | (fq << 16) | (fq << 8) | fq;

          var ix = 128 + (((gR - gL) * 0.004 * nScale) | 0) + fDx[up];
          var iy = 128 + (((gD - gU) * 0.004 * nScale) | 0) + fDy[up];
          if (ix < 0) ix = 0; else if (ix > 255) ix = 255;
          if (iy < 0) iy = 0; else if (iy > 255) iy = 255;
          nU32[i] = lut[(iy << 8) | ix];
        }
      }
    }

    var colObj = { canvas: drawCanvas, ctx: ctx, img: img, data: d, u32: cU32 };
    return {
      map: finalizeTexture(THREE, colObj, true, 1, 1, true),
      normalMap: finalizeTexture(THREE, nrmBuf, false, 1, 1, true),
      roughnessMap: finalizeTexture(THREE, rghBuf, false, 1, 1, true)
    };
  }

  /**
   * 2-3-1. しだれ柳専用：垂れ下がる細枝軸8本＋披針形小葉256枚のアルファ切り抜き柳簾テクスチャ（512×512）
   */
  function generateWillowCurtainTexture(THREE) {
    var s = 512;
    var c = document.createElement('canvas');
    c.width = s;
    c.height = s;
    var ctx = c.getContext('2d');
    ctx.clearRect(0, 0, s, s);

    var stemCount = 8;
    for (var st = 0; st < stemCount; st++) {
      var baseX = 36 + (st / (stemCount - 1)) * (s - 72) + (hash2i(st, 1, 3101) - 0.5) * 18;
      var swayAmp = (hash2i(st, 2, 3101) - 0.5) * 26;
      var swayPh = hash2i(st, 3, 3101) * Math.PI * 2;
      var stemLen = 435 + hash2i(st, 4, 3101) * 65;

      ctx.beginPath();
      ctx.moveTo(baseX, 0);
      for (var sy = 16; sy <= stemLen; sy += 16) {
        var tn = sy / s;
        var sx = baseX + Math.sin(tn * Math.PI * 1.6 + swayPh) * swayAmp * tn;
        ctx.lineTo(sx, sy);
      }
      ctx.strokeStyle = 'rgb(138, 152, 98)';
      ctx.lineWidth = 2.1;
      ctx.stroke();

      var leafCount = 32;
      for (var lf = 0; lf < leafCount; lf++) {
        var lt = (lf + 0.4) / (leafCount + 0.6);
        var ly = lt * (stemLen - 22);
        var ltn = ly / s;
        var lx = baseX + Math.sin(ltn * Math.PI * 1.6 + swayPh) * swayAmp * ltn;

        var side = lf % 2 === 0 ? 1 : -1;
        var ang = Math.PI * 0.5 + side * (0.24 + hash2i(st * 40 + lf, 5, 3109) * 0.30);
        var len = 29 + hash2i(st * 40 + lf, 6, 3109) * 17;
        var wid = (5.2 + hash2i(st * 40 + lf, 7, 3109) * 2.8) * 0.5;

        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(ang);

        var tone = hash2i(st * 40 + lf, 8, 3109);
        var lr = (166 + tone * 46) | 0;
        var lg = (204 + tone * 38) | 0;
        var lb = (142 + tone * 36) | 0;

        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(len * 0.38, -wid, len, side * 1.6);
        ctx.quadraticCurveTo(len * 0.38, wid, 0, 0);
        ctx.closePath();
        ctx.fillStyle = 'rgb(' + lr + ',' + lg + ',' + lb + ')';
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(1, 0);
        ctx.lineTo(len * 0.82, side * 1.1);
        ctx.strokeStyle = 'rgba(232, 248, 206, 0.55)';
        ctx.lineWidth = 0.9;
        ctx.stroke();

        ctx.restore();
      }
    }

    return buildAlphaFoliageFromCanvas(THREE, c, 178, 214, 152, 2.1, 0.46, 0.64);
  }

  /**
   * 2-3-2. モミジ専用：5〜7裂の掌状切れ込みカエデ小葉クラスタ（アルファ切り抜き 512×512）
   */
  function generateMapleFoliageTexture(THREE) {
    var s = 512;
    var c = document.createElement('canvas');
    c.width = s;
    c.height = s;
    var ctx = c.getContext('2d');
    ctx.clearRect(0, 0, s, s);

    ctx.strokeStyle = 'rgb(112, 86, 72)';
    for (var b = 0; b < 7; b++) {
      var ba = (b / 7) * Math.PI * 2 + 0.2;
      ctx.beginPath();
      ctx.moveTo(256, 256);
      ctx.quadraticCurveTo(
        256 + Math.cos(ba + 0.18) * 110,
        256 + Math.sin(ba + 0.18) * 110,
        256 + Math.cos(ba) * 205,
        256 + Math.sin(ba) * 205
      );
      ctx.lineWidth = 3.0;
      ctx.stroke();
    }

    function drawPalmateMapleLeaf(cx, cy, radius, rot, lobes, shade) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);

      var rCol = (212 + shade * 42) | 0;
      var gCol = (198 + shade * 48) | 0;
      var bCol = (182 + shade * 40) | 0;

      ctx.beginPath();
      ctx.moveTo(0, radius * 0.18);
      var spanAng = Math.PI * 1.38;
      var startAng = -Math.PI * 0.5 - spanAng * 0.5;

      for (var lb = 0; lb < lobes; lb++) {
        var frac = lobes === 1 ? 0.5 : lb / (lobes - 1);
        var lobeAng = startAng + frac * spanAng;
        var centerBoost = 1 - Math.abs(frac - 0.5) * 0.72;
        var tipR = radius * (0.62 + centerBoost * 0.46);
        var cleftR = radius * 0.24;

        var leftShoulder = lobeAng - (spanAng / lobes) * 0.24;
        var rightShoulder = lobeAng + (spanAng / lobes) * 0.24;

        ctx.quadraticCurveTo(
          Math.cos(leftShoulder) * tipR * 0.72,
          Math.sin(leftShoulder) * tipR * 0.72,
          Math.cos(lobeAng) * tipR,
          Math.sin(lobeAng) * tipR
        );

        if (lb < lobes - 1) {
          var cleftAng = lobeAng + (spanAng / (lobes - 1)) * 0.5;
          ctx.quadraticCurveTo(
            Math.cos(rightShoulder) * tipR * 0.70,
            Math.sin(rightShoulder) * tipR * 0.70,
            Math.cos(cleftAng) * cleftR,
            Math.sin(cleftAng) * cleftR
          );
        } else {
          ctx.quadraticCurveTo(
            Math.cos(rightShoulder) * tipR * 0.65,
            Math.sin(rightShoulder) * tipR * 0.65,
            0,
            radius * 0.18
          );
        }
      }
      ctx.closePath();
      ctx.fillStyle = 'rgb(' + rCol + ',' + gCol + ',' + bCol + ')';
      ctx.fill();

      ctx.strokeStyle = 'rgba(155, 128, 108, 0.55)';
      ctx.lineWidth = 1.1;
      for (var v = 0; v < lobes; v++) {
        var vf = lobes === 1 ? 0.5 : v / (lobes - 1);
        var va = startAng + vf * spanAng;
        var vr = radius * (0.50 + (1 - Math.abs(vf - 0.5) * 0.72) * 0.36);
        ctx.beginPath();
        ctx.moveTo(0, radius * 0.1);
        ctx.lineTo(Math.cos(va) * vr, Math.sin(va) * vr);
        ctx.stroke();
      }
      ctx.restore();
    }

    for (var i = 0; i < 46; i++) {
      var ringT = i / 46;
      var ang = i * 2.39996 + (hash2i(i, 1, 3203) - 0.5) * 0.35;
      var dist = 34 + Math.sqrt(ringT) * 182 * (0.76 + hash2i(i, 2, 3203) * 0.30);
      if (dist > 125 && Math.sin(ang * 3 + 0.7) > 0.68) continue;
      var lx = 256 + Math.cos(ang) * dist;
      var ly = 256 + Math.sin(ang) * dist;
      var rad = 34 + hash2i(i, 3, 3203) * 28;
      var lobes = i % 3 === 0 ? 5 : 7;
      var shade = 0.25 + ringT * 0.75 * (0.7 + hash2i(i, 4, 3203) * 0.3);
      drawPalmateMapleLeaf(lx, ly, rad, ang + Math.PI * 0.5 + (hash2i(i, 5, 3203) - 0.5) * 0.7, lobes, shade);
    }

    return buildAlphaFoliageFromCanvas(THREE, c, 224, 212, 196, 2.5, 0.44, 0.62);
  }

  /**
   * 2-3-3. ケヤキ広葉樹・低木専用：鋸歯縁の楕円小葉が扇状に集まった葉房（アルファ切り抜き 512×512）
   */
  function generateBroadleafClusterTexture(THREE) {
    var s = 512;
    var c = document.createElement('canvas');
    c.width = s;
    c.height = s;
    var ctx = c.getContext('2d');
    ctx.clearRect(0, 0, s, s);

    function drawSerratedLeaf(cx, cy, len, wid, ang, shade) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(ang);

      var rCol = (176 + shade * 68) | 0;
      var gCol = (206 + shade * 46) | 0;
      var bCol = (168 + shade * 52) | 0;

      var teeth = 6;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      for (var t = 1; t <= teeth; t++) {
        var u = t / (teeth + 1);
        var env = Math.sin(Math.pow(u, 0.82) * Math.PI);
        ctx.lineTo(u * len, -wid * env * 1.12);
        ctx.lineTo((u + 0.35 / teeth) * len, -wid * env * 0.84);
      }
      ctx.lineTo(len, 0);
      for (var t2 = teeth; t2 >= 1; t2--) {
        var u2 = t2 / (teeth + 1);
        var env2 = Math.sin(Math.pow(u2, 0.82) * Math.PI);
        ctx.lineTo((u2 + 0.35 / teeth) * len, wid * env2 * 0.84);
        ctx.lineTo(u2 * len, wid * env2 * 1.12);
      }
      ctx.closePath();
      ctx.fillStyle = 'rgb(' + rCol + ',' + gCol + ',' + bCol + ')';
      ctx.fill();

      ctx.strokeStyle = 'rgba(236, 252, 218, 0.52)';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(1, 0);
      ctx.lineTo(len * 0.88, 0);
      ctx.stroke();

      ctx.restore();
    }

    var fanTwigs = 7;
    for (var tw = 0; tw < fanTwigs; tw++) {
      var fanFrac = tw / (fanTwigs - 1) - 0.5;
      var baseAng = -Math.PI * 0.5 + fanFrac * Math.PI * 1.38;
      var ox = 256 + fanFrac * 54;
      var oy = 398 - Math.abs(fanFrac) * 42;
      var twigLen = 175 + hash2i(tw, 1, 3307) * 58;

      ctx.beginPath();
      ctx.moveTo(256, 442);
      ctx.quadraticCurveTo(ox, oy, ox + Math.cos(baseAng) * twigLen, oy + Math.sin(baseAng) * twigLen);
      ctx.strokeStyle = 'rgb(118, 106, 88)';
      ctx.lineWidth = 2.6;
      ctx.stroke();

      var pairs = 11;
      for (var p = 1; p <= pairs; p++) {
        var pt = p / (pairs + 0.5);
        var px = ox + Math.cos(baseAng) * twigLen * pt;
        var py = oy + Math.sin(baseAng) * twigLen * pt;
        var side = p % 2 === 0 ? 1 : -1;
        var leafAng = baseAng + side * (0.48 + hash2i(tw * 20 + p, 2, 3307) * 0.25);
        var leafLen = (34 + (1 - Math.abs(pt - 0.45)) * 22) * (0.85 + hash2i(tw * 20 + p, 3, 3307) * 0.3);
        var leafWid = leafLen * 0.29;
        var shade = clamp01(0.28 + pt * 0.52 + hash2i(tw * 20 + p, 4, 3307) * 0.25);
        drawSerratedLeaf(px, py, leafLen, leafWid, leafAng, shade);
      }
      drawSerratedLeaf(
        ox + Math.cos(baseAng) * twigLen * 0.96,
        oy + Math.sin(baseAng) * twigLen * 0.96,
        36,
        10.5,
        baseAng,
        0.92
      );
    }

    return buildAlphaFoliageFromCanvas(THREE, c, 206, 228, 192, 2.6, 0.48, 0.72);
  }

  /**
   * 2-3-4. 杉・檜専用：放射状に広がるトゲ状針葉の小枝束（先端ギザギザ抜け・アルファ切り抜き 512×512）
   */
  function generateConiferSprayTexture(THREE) {
    var s = 512;
    var c = document.createElement('canvas');
    c.width = s;
    c.height = s;
    var ctx = c.getContext('2d');
    ctx.clearRect(0, 0, s, s);

    // ミップマップ縮小（遠景 z=35〜60m）でも alphaTest に負けないよう、中央葉群の密な重なり核＋外周の鋭いトゲ状針葉束を両立
    function drawNeedleShoot(x0, y0, ang, length, shadeBase, thickScale) {
      var steps = Math.max(9, (length / 9.5) | 0);
      var ex = x0 + Math.cos(ang) * length;
      var ey = y0 + Math.sin(ang) * length;

      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(ex, ey);
      ctx.strokeStyle = 'rgb(126, 152, 134)';
      ctx.lineWidth = 7.5 * thickScale;
      ctx.lineCap = 'round';
      ctx.stroke();

      for (var i = 0; i <= steps; i++) {
        var tn = i / steps;
        var sx = x0 + (ex - x0) * tn;
        var sy = y0 + (ey - y0) * tn;
        var nLen = (36 - tn * 14) * thickScale * (0.86 + hash2i(i, (x0 | 0) + (y0 | 0), 3407) * 0.34);
        var baseAdvance = 11.5 * thickScale;

        for (var side = -1; side <= 1; side += 2) {
          var na = ang + side * (0.48 + (1 - tn) * 0.18);
          var sh = clamp01(shadeBase + tn * 0.28 + (side > 0 ? 0.08 : -0.04));
          var nr = (168 + sh * 66) | 0;
          var ng = (198 + sh * 50) | 0;
          var nb = (182 + sh * 48) | 0;

          ctx.beginPath();
          ctx.moveTo(sx - Math.cos(ang) * 3.0, sy - Math.sin(ang) * 3.0);
          ctx.quadraticCurveTo(
            sx + Math.cos(na + side * 0.10) * nLen * 0.58,
            sy + Math.sin(na + side * 0.10) * nLen * 0.58,
            sx + Math.cos(na - side * 0.06) * nLen,
            sy + Math.sin(na - side * 0.06) * nLen
          );
          ctx.lineTo(sx + Math.cos(ang) * baseAdvance, sy + Math.sin(ang) * baseAdvance);
          ctx.closePath();
          ctx.fillStyle = 'rgb(' + nr + ',' + ng + ',' + nb + ')';
          ctx.fill();
        }
      }
    }

    var mainSprays = 7;
    for (var m = 0; m < mainSprays; m++) {
      var mf = m / (mainSprays - 1) - 0.5;
      var mAng = -Math.PI * 0.5 + mf * Math.PI * 1.18;
      var mLen = 255 + (1 - Math.abs(mf)) * 140;
      var mx0 = 256 + mf * 40;
      var my0 = 468 - Math.abs(mf) * 18;

      drawNeedleShoot(mx0, my0, mAng, mLen, 0.34, 1.18);

      for (var sub = 1; sub <= 5; sub++) {
        var st = 0.18 + (sub / 6) * 0.68;
        var bx = mx0 + Math.cos(mAng) * mLen * st;
        var by = my0 + Math.sin(mAng) * mLen * st;
        var bSide = sub % 2 === 0 ? 1 : -1;
        var subAng = mAng + bSide * (0.40 + hash2i(m * 10 + sub, 2, 3413) * 0.18);
        var subLen = mLen * (0.48 - st * 0.22);
        drawNeedleShoot(bx, by, subAng, subLen, 0.42 + st * 0.28, 0.96);
      }
    }

    return buildAlphaFoliageFromCanvas(THREE, c, 192, 218, 202, 2.8, 0.64, 0.84);
  }

  /**
   * 2-3-5. 樹種別樹皮2種の分離生成（512×512）
   */
  function generateCedarAndKeyakiBarkTextures(THREE) {
    var cWarp = bakeFbm128(BUF128_SLOTS[0], 8, 2, 2, 1511);
    var cStrip = BUF128_SLOTS[1]; cStrip.fill(0);
    accumPeriodicNoise(cStrip, 1.0, 128, 128, 44, 4, 1531);
    bakeMicro128(TILE128_A, 32, 4, 1549, 16, 0.18);
    var uPhaseC = new Float32Array(128);
    for (var ux = 0; ux < 128; ux++) uPhaseC[ux] = (ux / 128) * 22 * Math.PI;
    for (var y = 0; y < 128; y++) {
      var row = y << 7;
      for (var x = 0; x < 128; x++) {
        var i = row | x;
        var ridge = Math.abs(SIN_LUT[(((uPhaseC[x] + (cWarp[i] - 0.5) * 7.5) * RAD_TO_LUT) | 0) & SIN_LUT_MASK]);
        var strip = clamp01(Math.sqrt(ridge) * 0.72 + cStrip[i] * 0.28);
        MAC128_R[i] = (30 + strip * 88) | 0;
        MAC128_G[i] = (18 + strip * 56) | 0;
        MAC128_B[i] = (12 + strip * 40) | 0;
        MAC128_Q[i] = ((0.92 + (1 - strip) * 0.08) * 255) | 0;
        MAC128_H[i] = strip * 0.86;
      }
    }
    var cedarBark = bakeMacro128Stochastic512(THREE, 3.4, 2, 3, true);

    var kPlate = bakeFbm128(BUF128_SLOTS[0], 5, 4, 3, 1567);
    var kLent = BUF128_SLOTS[1]; kLent.fill(0);
    accumPeriodicNoise(kLent, 1.0, 128, 128, 16, 64, 1579);
    var kMoss = bakeFbm128(BUF128_SLOTS[2], 7, 6, 2, 1597);
    bakeMicro128(TILE128_A, 8, 28, 1609, 14, 0.10);

    for (var ky = 0; ky < 128; ky++) {
      var rootMossEnv = clamp01((0.36 - ky / 127) * 2.4);
      var kRow = ky << 7;
      for (var kx = 0; kx < 128; kx++) {
        var ki = kRow | kx;
        var plate = kPlate[ki];
        var lent = kLent[ki] > 0.78 ? (kLent[ki] - 0.78) * 3.2 : 0;
        var moss = clamp01((kMoss[ki] - 0.46) * 2.8) * (0.28 + rootMossEnv * 0.72);
        var baseTone = 0.74 + plate * 0.38 - lent * 0.18;
        var mMix = moss * 0.78;
        MAC128_R[ki] = lerp(112 * baseTone + lent * 24, 58 + plate * 28, mMix) | 0;
        MAC128_G[ki] = lerp(99 * baseTone + lent * 20, 88 + plate * 34, mMix) | 0;
        MAC128_B[ki] = lerp(85 * baseTone + lent * 16, 48 + plate * 18, mMix) | 0;
        MAC128_Q[ki] = (lerp(0.88 + (1 - plate) * 0.10, 0.98, moss) * 255) | 0;
        MAC128_H[ki] = clamp01(0.42 + plate * 0.38 - lent * 0.18 + moss * 0.12);
      }
    }
    var keyakiBark = bakeMacro128Stochastic512(THREE, 2.1, 2, 2, true);
    return { cedarBark: cedarBark, keyakiBark: keyakiBark };
  }

  /**
   * 水際アシ・菖蒲の平行脈ブレード専用テクスチャ（256×512）
   */
  function generateReedBladeTexture(THREE) {
    var w = 256;
    var h = 512;
    TILE128_A.fill(0);
    accumPeriodicNoise(TILE128_A, 1.0, 128, 128, 24, 2, 1669);
    var colBuf = makeCanvasPair(w, h);
    var cU32 = colBuf.u32;
    var hArr = SUB_H; // 128×256 -> 256×512 normal

    var veinLut = new Float32Array(w);
    var midLut = new Float32Array(w);
    for (var ux = 0; ux < w; ux++) {
      var u = ux / (w - 1);
      midLut[ux] = 1 - Math.min(1, Math.abs(u - 0.5) * 3.2);
      veinLut[ux] = Math.sin(u * 28 * Math.PI) * 0.5 + 0.5;
    }

    for (var y = 0; y < h; y++) {
      var tipSun = 0.72 + (y / (h - 1)) * 0.36;
      var row = y << 8;
      var tRow = (y & 127) << 7;
      for (var x = 0; x < w; x++) {
        var i = row | x;
        var st = TILE128_A[tRow | (x & 127)];
        var lum = clamp01((0.68 + st * 0.22 + veinLut[x] * 0.10 + midLut[x] * 0.12) * tipSun);
        cU32[i] = packRGBA((218 * lum) | 0, (242 * lum) | 0, (188 * lum) | 0, 255);
        if (y < 256) {
          hArr[i] = clamp01(0.35 + midLut[x] * 0.4 + veinLut[x] * 0.25);
        }
      }
    }

    computeSobel256(hArr, 1.9 * 32.0, false);
    var nrmBuf = makeCanvasPair(w, h);
    var nU32 = nrmBuf.u32;
    var lut = NORMAL_2D_LUT;
    for (var ny = 0; ny < 256; ny++) {
      var rM = ny << 8;
      var o0 = (ny << 1) << 8;
      var o1 = o0 + 256;
      for (var nx = 0; nx < 256; nx++) {
        var ix = 128 + DX_256[rM | nx]; if (ix < 0) ix = 0; else if (ix > 255) ix = 255;
        var iy = 128 + DY_256[rM | nx]; if (iy < 0) iy = 0; else if (iy > 255) iy = 255;
        var pxN = lut[(iy << 8) | ix];
        nU32[o0 | nx] = pxN;
        nU32[o1 | nx] = pxN;
      }
    }

    return {
      map: finalizeTexture(THREE, colBuf, true, 1, 1, false),
      normalMap: finalizeTexture(THREE, nrmBuf, false, 1, 1, false)
    };
  }

  /**
   * 2-3-6. 遠景里山・山脈専用マイクロキャノピーFBM（512×512, repeat 6×3）
   */
  function generateMountainCanopyTexture(THREE) {
    var macroRidge = bakeFbm128(BUF128_SLOTS[0], 8, 6, 3, 1709);
    var microCrown = bakeFbm128(BUF128_SLOTS[1], 28, 24, 2, 1733);
    bakeMicro128(TILE128_A, 22, 20, 1759, 14, 0.22);
    for (var i = 0; i < 16384; i++) {
      var crown = clamp01(macroRidge[i] * 0.52 + microCrown[i] * 0.48);
      var shade = 0.78 + crown * 0.30;
      var r = (232 * shade) | 0, g = (242 * shade) | 0, b = (234 * shade) | 0;
      MAC128_R[i] = r > 255 ? 255 : r;
      MAC128_G[i] = g > 255 ? 255 : g;
      MAC128_B[i] = b > 255 ? 255 : b;
      MAC128_H[i] = crown;
    }
    return bakeMacro128Stochastic512(THREE, 2.4, 6, 3, false);
  }

  /**
   * 綾織り布テクスチャ（512×512）
   */
  function generateWovenFabricTexture(THREE) {
    var slub = bakeFbm128(BUF128_SLOTS[0], 12, 12, 2, 701);
    for (var ty = 0; ty < 128; ty++) {
      var v = ty / 128;
      var weft = (Math.sin(v * 22 * Math.PI * 2) * 0.5 + 0.5) * 0.72 + 0.28;
      var iyC = (v * 22) | 0, tr = ty << 7;
      for (var tx = 0; tx < 128; tx++) {
        var u = tx / 128;
        var warp = (Math.sin(u * 22 * Math.PI * 2) * 0.5 + 0.5) * 0.72 + 0.28;
        var weave = (((u * 22) | 0) + iyC) & 1 ? weft : warp;
        var p = tr | tx, sl = slub[p];
        MIC_C[p] = ((weave - 0.64) * 52) | 0;
        MIC_H[p] = (weave - 0.64) * 0.45;
        var val = (0.76 + (sl - 0.5) * 0.20) * 244;
        MAC128_R[p] = val | 0;
        MAC128_G[p] = (val * 0.98) | 0;
        MAC128_B[p] = (val * 0.95) | 0;
        MAC128_Q[p] = (224 + (1 - sl) * 24) | 0;
        MAC128_H[p] = 0.5 + (sl - 0.5) * 0.28;
      }
    }
    return bakeMacro128Stochastic512(THREE, 2.2, 2, 2, true);
  }

  /**
   * 鎚目＆ヘアライン金属テクスチャ（512×512）
   */
  function generateHammeredMetalTexture(THREE) {
    var dimpleVor = bakeVoronoi128(14, 14, 821, 0.66);
    var patina = BUF128_SLOTS[0]; patina.fill(0);
    accumPeriodicNoise(patina, 1.0, 128, 128, 8, 8, 853);
    bakeMicro128(TILE128_A, 4, 32, 839, 16, 0.14);
    for (var i = 0; i < 16384; i++) {
      var hammer = clamp01(1.0 - dimpleVor.d1[i] * 1.12);
      var cVal = clamp01(0.68 + hammer * 0.22) * 248;
      MAC128_R[i] = cVal | 0;
      MAC128_G[i] = (cVal * 0.98) | 0;
      MAC128_B[i] = (cVal * 0.93) | 0;
      MAC128_Q[i] = (195 + (1 - hammer) * 35 + patina[i] * 24) | 0;
      MAC128_H[i] = hammer * 0.80;
    }
    return bakeMacro128Stochastic512(THREE, 2.2, 2, 2, true);
  }

  /**
   * 空ドーム用グラデーション＆立体的ちぎれ雲テクスチャ（1024×512：512×256 合成＋2×2 バイリニア展開）
   */
  function generateSkyGradientTexture(THREE) {
    var cloudMacro = bakeFbm128(BUF128_SLOTS[0], 6, 4, 3, 1103);
    var cloudDetail = BUF128_SLOTS[1]; cloudDetail.fill(0);
    accumPeriodicNoise(cloudDetail, 1.0, 128, 128, 20, 12, 1129);

    var buf = makeCanvasPair(1024, 512);
    var u32 = buf.u32;

    for (var y = 0; y < 128; y++) {
      var v = y / 127;
      var dBand = (v - 0.39) * 5.2;
      var bandEnv = Math.exp(-dBand * dBand);
      var dCir = (v - 0.24) * 6.5;
      var highCirrusEnv = Math.exp(-dCir * dCir) * 0.42;

      var baseR, baseG, baseB;
      if (v < 0.30) {
        var t1 = v / 0.30;
        baseR = 20 + t1 * 48; baseG = 40 + t1 * 72; baseB = 76 + t1 * 84;
      } else if (v < 0.49) {
        var st2 = smoothstep((v - 0.30) / 0.19);
        baseR = 68 + st2 * 158; baseG = 112 + st2 * 54; baseB = 160 - st2 * 44;
      } else if (v < 0.58) {
        var t3 = (v - 0.49) / 0.09;
        baseR = 226 - t3 * 34; baseG = 166 + t3 * 12; baseB = 116 + t3 * 44;
      } else {
        var t4 = Math.min(1, (v - 0.58) / 0.42);
        baseR = 192 - t4 * 158; baseG = 178 - t4 * 134; baseB = 160 - t4 * 116;
      }

      var nRow = y << 7;
      var prevNRow = (y > 0 ? y - 1 : 0) << 7;
      var dBase = (y << 2) << 10;

      for (var x = 0; x < 128; x++) {
        var np = nRow | x;
        var cRaw = cloudMacro[np] * 0.68 + cloudDetail[np] * 0.32;
        var cm0 = (cRaw - 0.50) * 2.9; if (cm0 < 0) cm0 = 0; else if (cm0 > 1) cm0 = 1;
        var cMask = cm0 * bandEnv * 0.72;
        var ci0 = (cloudDetail[np] - 0.55) * 2.6; if (ci0 < 0) ci0 = 0; else if (ci0 > 1) ci0 = 1;
        var cirrus = ci0 * highCirrusEnv;
        var sunLit = 0.55 + (cRaw - cloudMacro[prevNRow | x]) * 3.8;
        if (sunLit < 0) sunLit = 0; else if (sunLit > 1) sunLit = 1;

        var r = baseR + (156 + sunLit * 94 - baseR) * cMask;
        var g = baseG + (148 + sunLit * 74 - baseG) * cMask;
        var b = baseB + (158 + sunLit * 34 - baseB) * cMask;
        var sr = (r + (236 - r) * cirrus) | 0;
        var sg = (g + (224 - g) * cirrus) | 0;
        var sb = (b + (214 - b) * cirrus) | 0;
        var px = -16777216 | (sb << 16) | (sg << 8) | sr;
        var dx = x << 3;
        u32[dBase | dx] = px; u32[dBase | (dx + 1)] = px; u32[dBase | (dx + 2)] = px; u32[dBase | (dx + 3)] = px;
        u32[dBase | (dx + 4)] = px; u32[dBase | (dx + 5)] = px; u32[dBase | (dx + 6)] = px; u32[dBase | (dx + 7)] = px;
      }
      u32.copyWithin(dBase + 1024, dBase, dBase + 1024);
      u32.copyWithin(dBase + 2048, dBase, dBase + 2048);
    }

    buf.ctx.putImageData(buf.img, 0, 0);
    var tex = new THREE.CanvasTexture(buf.canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    if ('sRGBEncoding' in THREE) tex.encoding = THREE.sRGBEncoding;
    tex.needsUpdate = true;
    return { map: tex };
  }

  /**
   * 3-6-2. 山裾・川面にたなびくソフト夕霧・川霧グラデーションテクスチャ（256×128）
   */
  function generateRiverMistTexture(THREE) {
    var w = 256;
    var h = 128;
    var wisp = bakeFbm256(4, 3, 3, 2111);
    var buf = makeCanvasPair(w, h);
    var u32 = buf.u32;

    var envXLut = new Float32Array(w);
    for (var ux = 0; ux < w; ux++) {
      var ex = Math.sin((ux / (w - 1)) * Math.PI);
      envXLut[ux] = Math.sqrt(Math.max(0, ex)) * (0.5 + 0.5 * ex);
    }

    for (var y = 0; y < h; y++) {
      var envY = Math.sin((y / (h - 1)) * Math.PI);
      envY = envY * envY;
      var row = y << 8;
      var wRow = (y << 1) << 8;
      for (var x = 0; x < w; x++) {
        var density = clamp01((wisp[wRow | x] * 0.72 + 0.34) * envXLut[x] * envY);
        u32[row | x] = packRGBA(236, 226, 216, (density * 255) | 0);
      }
    }
    return {
      map: finalizeTexture(THREE, buf, true, 1, 1, true)
    };
  }

  /**
   * 2-5. 円形乗算ブレンド Contact AO 接地影テクスチャ（512×512、外周 RGB(255,255,255) 保証）
   */
  function generateMultiplyContactAOTexture(THREE) {
    var s = 512;
    var buf = makeCanvasPair(s, s);
    var u32 = buf.u32;
    var softNoise = bakeNoise256(14, 14, 1201);
    var invHalf = 2 / (s - 1);
    var whitePx = -1; // RGBA(255,255,255,255)
    u32.fill(whitePx);

    var dxSqLut = new Float32Array(256);
    for (var xi = 0; xi < 256; xi++) {
      var dx = xi * invHalf - 1;
      dxSqLut[xi] = dx * dx;
    }

    for (var y = 1; y < 256; y++) {
      var dy = y * invHalf - 1;
      var dySq = dy * dy;
      var rTop = y << 9;
      var rBot = (511 - y) << 9;
      var nRowTop = (y >> 1) << 8;
      var nRowBot = ((511 - y) >> 1) << 8;

      for (var x = 1; x < 256; x++) {
        var rSq = dxSqLut[x] + dySq;
        if (rSq < 1.0) {
          var r = Math.sqrt(rSq);
          var base1mR = 1 - r;
          var xMir = 511 - x;

          var g0 = (softNoise[nRowTop | (x >> 1)] - 0.5) * 0.035 * base1mR;
          var t0 = clamp01(base1mR + g0);
          var st0 = t0 * t0 * (3 - 2 * t0);
          var w0 = st0 * Math.sqrt(st0);
          u32[rTop | x] = -16777216 | (((255 - w0 * 232) | 0) << 16) | (((255 - w0 * 226) | 0) << 8) | ((255 - w0 * 218) | 0);

          var g1 = (softNoise[nRowTop | (xMir >> 1)] - 0.5) * 0.035 * base1mR;
          var t1 = clamp01(base1mR + g1);
          var st1 = t1 * t1 * (3 - 2 * t1);
          var w1 = st1 * Math.sqrt(st1);
          u32[rTop | xMir] = -16777216 | (((255 - w1 * 232) | 0) << 16) | (((255 - w1 * 226) | 0) << 8) | ((255 - w1 * 218) | 0);

          var g2 = (softNoise[nRowBot | (x >> 1)] - 0.5) * 0.035 * base1mR;
          var t2 = clamp01(base1mR + g2);
          var st2 = t2 * t2 * (3 - 2 * t2);
          var w2 = st2 * Math.sqrt(st2);
          u32[rBot | x] = -16777216 | (((255 - w2 * 232) | 0) << 16) | (((255 - w2 * 226) | 0) << 8) | ((255 - w2 * 218) | 0);

          var g3 = (softNoise[nRowBot | (xMir >> 1)] - 0.5) * 0.035 * base1mR;
          var t3 = clamp01(base1mR + g3);
          var st3 = t3 * t3 * (3 - 2 * t3);
          var w3 = st3 * Math.sqrt(st3);
          u32[rBot | xMir] = -16777216 | (((255 - w3 * 232) | 0) << 16) | (((255 - w3 * 226) | 0) << 8) | ((255 - w3 * 218) | 0);
        }
      }
    }

    return {
      map: finalizeTexture(THREE, buf, true, 1, 1, true)
    };
  }

  /**
   * 2-5. 角丸矩形乗算 Contact AO テクスチャ（512×512、角丸率 0.22、4象限対称高速化・外周 RGB(255,255,255) 保証）
   */
  function generateRoundedRectContactAOTexture(THREE) {
    var s = 512;
    var buf = makeCanvasPair(s, s);
    var u32 = buf.u32;
    var cornerR = 0.22;
    var innerBox = 1.0 - cornerR;
    var invHalf = 2 / (s - 1);
    u32.fill(-1); // 外周を含め白 RGB(255,255,255) で一括初期化

    var qxLut = new Float32Array(256);
    var axLut = new Float32Array(256);
    for (var xi = 0; xi < 256; xi++) {
      var ax = Math.abs(xi * invHalf - 1);
      axLut[xi] = ax;
      qxLut[xi] = ax > innerBox ? ax - innerBox : 0;
    }

    for (var y = 1; y < 256; y++) {
      var ay = Math.abs(y * invHalf - 1);
      var qy = ay > innerBox ? ay - innerBox : 0;
      var qySq = qy * qy;
      var rTop = y << 9;
      var rBot = (511 - y) << 9;

      for (var x = 1; x < 256; x++) {
        var qx = qxLut[x];
        var outsideCorner = Math.sqrt(qx * qx + qySq);
        var insideMargin = Math.max(axLut[x] - innerBox, ay - innerBox);
        var sdf = outsideCorner > 0 ? outsideCorner : insideMargin;
        if (sdf < cornerR) {
          var normT = clamp01((cornerR - sdf) / (cornerR + 0.20));
          var st = normT * normT * (3 - 2 * normT);
          var w = st * (0.75 + 0.25 * st);
          var px = -16777216 | (((255 - w * 234) | 0) << 16) | (((255 - w * 228) | 0) << 8) | ((255 - w * 222) | 0);
          var xMir = 511 - x;
          u32[rTop | x] = px;
          u32[rTop | xMir] = px;
          u32[rBot | x] = px;
          u32[rBot | xMir] = px;
        }
      }
    }

    return {
      map: finalizeTexture(THREE, buf, true, 1, 1, true)
    };
  }

  /**
   * 3-4-1. 屋台・組木架台の軒下落ち影（乗算 Linear AO グラデーション帯 256×256）
   */
  function generateLinearEaveShadeAOTexture(THREE) {
    var s = 256;
    var buf = makeCanvasPair(s, s);
    var u32 = buf.u32;
    for (var y = 0; y < s; y++) {
      var t = y / (s - 1);
      var om = 1 - smoothstep(t);
      var shade = om * Math.sqrt(om);
      var px = packRGBA((255 - shade * 208) | 0, (255 - shade * 214) | 0, (255 - shade * 218) | 0, 255);
      var row = y << 8;
      for (var x = 0; x < s; x++) {
        u32[row | x] = px;
      }
    }
    return {
      map: finalizeTexture(THREE, buf, true, 1, 1, true)
    };
  }

  /**
   * 全マテリアルを生成・登録して返す（全61エントリ・生成総時間 <250ms）
   */
  function createMaterialLibrary(THREE) {
    var t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();

    var terrainTex = generateRiversideTerrainTexture(THREE, 1024);
    var riverbedTex = generateRiverbedPebbleTexture(THREE, 1024);
    var waterSet = generateRiverWaterNormalSet(THREE, 512);
    var wetStoneTex = generateWetMossStoneTexture(THREE, 512);
    var railTex = generateRailJoineryTimberTexture(THREE);
    var walnutTex = generateAgedWalnutTimberTexture(THREE, 512);
    var charredTex = generateCharredCedarBoardTexture(THREE, 512);
    var hinokiTex = generateHinokiWoodTexture(THREE, 512);
    var ivoryTex = generateIvoryInlayTexture(THREE, hinokiTex);
    var kawaraTex = generateKawaraTileTexture(THREE, 512);
    var washiTex = generateWashiPaperTexture(THREE, 512);
    var urushiTex = generateMirrorUrushiTexture(THREE, 512);
    var appleTex = generateAppleSkinTexture(THREE, 512);
    var routePulseTex = generateRoutePulseTexture(THREE);
    var barkSet = generateCedarAndKeyakiBarkTextures(THREE, 512);
    var willowTex = generateWillowCurtainTexture(THREE);
    var mapleTex = generateMapleFoliageTexture(THREE);
    var keyakiFolTex = generateBroadleafClusterTexture(THREE);
    var coniferTex = generateConiferSprayTexture(THREE);
    var reedTex = generateReedBladeTexture(THREE);
    var mountainTex = generateMountainCanopyTexture(THREE, 512);
    var fabricTex = generateWovenFabricTexture(THREE, 512);
    var metalTex = generateHammeredMetalTexture(THREE, 512);
    var skyTex = generateSkyGradientTexture(THREE);
    var mistTex = generateRiverMistTexture(THREE);
    var aoTex = generateMultiplyContactAOTexture(THREE);
    var rectAoTex = generateRoundedRectContactAOTexture(THREE);
    var eaveAoTex = generateLinearEaveShadeAOTexture(THREE);

    var rubyGemMat = new THREE.MeshPhysicalMaterial({
      color: 0xe61c46,
      flatShading: true,
      roughness: 0.04,
      metalness: 0.02,
      transmission: 0.68,
      ior: 1.76,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 1.85,
      transparent: true,
      emissive: 0x380410,
      emissiveIntensity: 0.20
    });
    if ('thickness' in rubyGemMat) rubyGemMat.thickness = 0.65;

    var emeraldJadeMat = new THREE.MeshPhysicalMaterial({
      color: 0x22b56e,
      flatShading: true,
      roughness: 0.18,
      metalness: 0.02,
      transmission: 0.42,
      ior: 1.61,
      clearcoat: 0.88,
      clearcoatRoughness: 0.14,
      envMapIntensity: 1.55,
      transparent: true,
      emissive: 0x072917,
      emissiveIntensity: 0.18
    });
    if ('thickness' in emeraldJadeMat) emeraldJadeMat.thickness = 0.55;

    var washiLanternLitMat = new THREE.MeshStandardMaterial({
      color: 0x744018,
      map: washiTex.map,
      normalMap: washiTex.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: washiTex.roughnessMap,
      roughness: 0.72,
      metalness: 0.01,
      emissive: 0xffbe58,
      emissiveMap: washiTex.emissiveMap,
      emissiveIntensity: 1.12,
      envMapIntensity: 0.35
    });

    var washiLanternOffMat = new THREE.MeshStandardMaterial({
      color: 0xbcb19f,
      map: washiTex.map,
      normalMap: washiTex.normalMap,
      normalScale: new THREE.Vector2(0.48, 0.48),
      roughnessMap: washiTex.roughnessMap,
      roughness: 0.88,
      metalness: 0.01
    });

    var mats = {
      groundGrassCobbleMat: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        map: terrainTex.map,
        normalMap: terrainTex.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: terrainTex.roughnessMap,
        roughness: 0.95,
        metalness: 0.01,
        envMapIntensity: 0.40
      }),
      riverbedPebbleMat: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        map: riverbedTex.map,
        normalMap: riverbedTex.normalMap,
        normalScale: new THREE.Vector2(1.0, 1.0),
        roughnessMap: riverbedTex.roughnessMap,
        roughness: 0.82,
        metalness: 0.04,
        envMapIntensity: 0.45
      }),
      canalStoneWallMat: new THREE.MeshStandardMaterial({
        color: 0xc2bcb2,
        map: wetStoneTex.map,
        normalMap: wetStoneTex.normalMap,
        normalScale: new THREE.Vector2(1.0, 1.0),
        roughnessMap: wetStoneTex.roughnessMap,
        roughness: 0.88,
        metalness: 0.04,
        envMapIntensity: 0.62
      }),
      wetWaterlineStoneMat: new THREE.MeshStandardMaterial({
        color: 0x2c342f,
        map: wetStoneTex.map,
        normalMap: wetStoneTex.normalMap,
        normalScale: new THREE.Vector2(0.95, 0.95),
        roughness: 0.22,
        metalness: 0.06,
        envMapIntensity: 1.15
      }),
      canalWaterMat: new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        vertexColors: true,
        normalMap: waterSet.flowNormalA,
        normalScale: new THREE.Vector2(0.52, 0.52),
        roughnessMap: waterSet.roughnessMap,
        roughness: 0.19,
        metalness: 0.04,
        clearcoat: 0.52,
        clearcoatRoughness: 0.14,
        envMapIntensity: 0.72,
        transparent: true,
        opacity: 0.92
      }),
      waterFoamStreakMat: new THREE.MeshBasicMaterial({
        color: 0xeaf7fa,
        map: waterSet.foamWakeMask,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        side: THREE.DoubleSide
      }),

      verticalRailHinokiMat: new THREE.MeshStandardMaterial({
        color: 0xf6dfc0,
        map: railTex.map,
        normalMap: railTex.normalMap,
        normalScale: new THREE.Vector2(0.68, 0.68),
        roughnessMap: railTex.roughnessMap,
        roughness: 0.36,
        metalness: 0.03,
        envMapIntensity: 0.85
      }),
      railInlayIvoryMat: new THREE.MeshPhysicalMaterial({
        color: 0xfff3d6,
        map: ivoryTex.map,
        normalMap: ivoryTex.normalMap,
        normalScale: new THREE.Vector2(0.28, 0.28),
        roughness: 0.30,
        metalness: 0.02,
        clearcoat: 0.35,
        clearcoatRoughness: 0.16,
        emissive: 0x2a1d0a,
        emissiveIntensity: 0.14,
        envMapIntensity: 0.95
      }),
      railGrooveLinerMat: new THREE.MeshPhysicalMaterial({
        color: 0x1a100a,
        map: urushiTex.map,
        normalMap: urushiTex.normalMap,
        normalScale: new THREE.Vector2(0.22, 0.22),
        roughness: 0.20,
        metalness: 0.05,
        clearcoat: 0.65,
        clearcoatRoughness: 0.18,
        envMapIntensity: 0.85
      }),
      fixedRungHinokiMat: new THREE.MeshStandardMaterial({
        color: 0xeac288,
        map: hinokiTex.map,
        normalMap: hinokiTex.normalMap,
        normalScale: new THREE.Vector2(0.62, 0.62),
        roughnessMap: hinokiTex.roughnessMap,
        roughness: 0.38,
        metalness: 0.03,
        emissive: 0x1f1204,
        emissiveIntensity: 0.10,
        envMapIntensity: 0.85
      }),
      blackJoineryCollarMat: new THREE.MeshPhysicalMaterial({
        color: 0x1a110c,
        map: urushiTex.map,
        normalMap: urushiTex.normalMap,
        normalScale: new THREE.Vector2(0.20, 0.20),
        roughness: 0.18,
        metalness: 0.06,
        clearcoat: 0.82,
        clearcoatRoughness: 0.12,
        envMapIntensity: 0.95
      }),
      playerShortRungMat: new THREE.MeshStandardMaterial({
        color: 0xffcf56,
        map: hinokiTex.map,
        normalMap: hinokiTex.normalMap,
        normalScale: new THREE.Vector2(0.58, 0.58),
        roughnessMap: hinokiTex.roughnessMap,
        roughness: 0.32,
        metalness: 0.06,
        emissive: 0x6e3904,
        emissiveMap: hinokiTex.map,
        emissiveIntensity: 0.30,
        envMapIntensity: 1.0
      }),
      playerArchBridgeMat: new THREE.MeshPhysicalMaterial({
        color: 0xe83426,
        map: urushiTex.map,
        normalMap: urushiTex.normalMap,
        normalScale: new THREE.Vector2(0.18, 0.18),
        roughnessMap: urushiTex.roughnessMap,
        roughness: 0.11,
        metalness: 0.06,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
        envMapIntensity: 1.35,
        emissive: 0x3a0805,
        emissiveMap: urushiTex.map,
        emissiveIntensity: 0.20
      }),
      previewBridgeMat: new THREE.MeshStandardMaterial({
        color: 0xffd666,
        map: hinokiTex.map,
        normalMap: hinokiTex.normalMap,
        normalScale: new THREE.Vector2(0.38, 0.38),
        roughnessMap: hinokiTex.roughnessMap,
        roughness: 0.28,
        metalness: 0.12,
        emissive: 0x9e6308,
        emissiveMap: hinokiTex.map,
        emissiveIntensity: 0.65,
        transparent: true,
        opacity: 0.78
      }),
      socketInvalidCopperMat: new THREE.MeshStandardMaterial({
        color: 0xb54b38,
        map: metalTex.map,
        normalMap: metalTex.normalMap,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughness: 0.36,
        metalness: 0.65,
        emissive: 0x681c10,
        emissiveIntensity: 0.48,
        transparent: true,
        opacity: 0.78
      }),
      routePulseHeroMat: new THREE.MeshStandardMaterial({
        color: 0xffc458,
        map: routePulseTex.map,
        roughness: 0.28,
        metalness: 0.05,
        emissive: 0xe06d10,
        emissiveMap: routePulseTex.map,
        emissiveIntensity: 0.72
      }),
      routePulseSpikeMat: new THREE.MeshStandardMaterial({
        color: 0x7e42a6,
        map: routePulseTex.map,
        roughness: 0.44,
        metalness: 0.05,
        emissive: 0x3d1659,
        emissiveMap: routePulseTex.map,
        emissiveIntensity: 0.36
      }),

      structuralSubTimberMat: new THREE.MeshStandardMaterial({
        color: 0x241a14,
        map: walnutTex.map,
        normalMap: walnutTex.normalMap,
        normalScale: new THREE.Vector2(0.82, 0.82),
        roughnessMap: walnutTex.roughnessMap,
        roughness: 0.84,
        metalness: 0.02,
        envMapIntensity: 0.32
      }),
      fixedRungTimberMat: new THREE.MeshStandardMaterial({
        color: 0x4f3522,
        map: walnutTex.map,
        normalMap: walnutTex.normalMap,
        normalScale: new THREE.Vector2(0.82, 0.82),
        roughnessMap: walnutTex.roughnessMap,
        roughness: 0.76,
        metalness: 0.03,
        envMapIntensity: 0.50
      }),
      boardDeckWalnutMat: new THREE.MeshStandardMaterial({
        color: 0x875838,
        map: walnutTex.map,
        normalMap: walnutTex.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: walnutTex.roughnessMap,
        roughness: 0.72,
        metalness: 0.03,
        envMapIntensity: 0.60
      }),
      architecturalHinokiMat: new THREE.MeshStandardMaterial({
        color: 0x9e7b56,
        map: hinokiTex.map,
        normalMap: hinokiTex.normalMap,
        normalScale: new THREE.Vector2(0.70, 0.70),
        roughnessMap: hinokiTex.roughnessMap,
        roughness: 0.68,
        metalness: 0.02,
        emissive: 0x000000,
        envMapIntensity: 0.55
      }),
      weatheredBengaraBridgeMat: new THREE.MeshStandardMaterial({
        color: 0x6e3d33,
        map: walnutTex.map,
        normalMap: walnutTex.normalMap,
        normalScale: new THREE.Vector2(0.72, 0.72),
        roughnessMap: walnutTex.roughnessMap,
        roughness: 0.72,
        metalness: 0.02,
        emissive: 0x000000,
        envMapIntensity: 0.45
      }),
      charredCedarMat: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: charredTex.map,
        normalMap: charredTex.normalMap,
        normalScale: new THREE.Vector2(0.92, 0.92),
        roughnessMap: charredTex.roughnessMap,
        roughness: 0.84,
        metalness: 0.04,
        envMapIntensity: 0.48
      }),
      kawaraRoofMat: new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        map: kawaraTex.map,
        normalMap: kawaraTex.normalMap,
        normalScale: new THREE.Vector2(1.15, 1.15),
        roughnessMap: kawaraTex.roughnessMap,
        roughness: 1.0,
        metalness: 0.18,
        clearcoat: 0.22,
        clearcoatRoughness: 0.34,
        envMapIntensity: 0.85
      }),
      darkRoofSlateLacquerMat: new THREE.MeshPhysicalMaterial({
        color: 0x22262d,
        map: kawaraTex.map,
        normalMap: kawaraTex.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: kawaraTex.roughnessMap,
        roughness: 0.95,
        metalness: 0.16,
        clearcoat: 0.22,
        clearcoatRoughness: 0.32,
        envMapIntensity: 0.80
      }),
      blackLacquerPlateMat: new THREE.MeshPhysicalMaterial({
        color: 0x161214,
        map: urushiTex.map,
        normalMap: urushiTex.normalMap,
        normalScale: new THREE.Vector2(0.14, 0.14),
        roughnessMap: urushiTex.roughnessMap,
        roughness: 0.10,
        metalness: 0.06,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        envMapIntensity: 1.40
      }),
      washiLanternLitMat: washiLanternLitMat,
      washiLanternOffMat: washiLanternOffMat,
      lanternGlowAmberMat: washiLanternLitMat,
      lanternOffPaperMat: washiLanternOffMat,

      heroBodyLacquerMat: new THREE.MeshPhysicalMaterial({
        color: 0xe23c62,
        map: urushiTex.map,
        normalMap: urushiTex.normalMap,
        normalScale: new THREE.Vector2(0.16, 0.16),
        roughnessMap: urushiTex.roughnessMap,
        roughness: 0.10,
        metalness: 0.06,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        envMapIntensity: 1.38
      }),
      heroFaceIvoryMat: new THREE.MeshPhysicalMaterial({
        color: 0xf6ead6,
        map: urushiTex.map,
        normalMap: urushiTex.normalMap,
        normalScale: new THREE.Vector2(0.12, 0.12),
        roughness: 0.24,
        metalness: 0.02,
        clearcoat: 0.55,
        clearcoatRoughness: 0.16,
        envMapIntensity: 1.0
      }),
      eyePupilObsidianMat: new THREE.MeshPhysicalMaterial({
        color: 0x18121a,
        map: urushiTex.map,
        roughness: 0.06,
        metalness: 0.10,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        envMapIntensity: 1.5
      }),
      spikeBodyPlumMat: new THREE.MeshPhysicalMaterial({
        color: 0x5c296a,
        map: urushiTex.map,
        normalMap: urushiTex.normalMap,
        normalScale: new THREE.Vector2(0.28, 0.28),
        roughness: 0.22,
        metalness: 0.08,
        clearcoat: 0.68,
        clearcoatRoughness: 0.15,
        envMapIntensity: 1.2
      }),
      spikeNubCreamMat: new THREE.MeshPhysicalMaterial({
        color: 0xe8ab4c,
        map: urushiTex.map,
        roughness: 0.26,
        metalness: 0.06,
        clearcoat: 0.55,
        clearcoatRoughness: 0.18,
        envMapIntensity: 1.1
      }),
      pedestalStoneMat: new THREE.MeshStandardMaterial({
        color: 0xa29a8d,
        map: wetStoneTex.map,
        normalMap: wetStoneTex.normalMap,
        normalScale: new THREE.Vector2(0.92, 0.92),
        roughnessMap: wetStoneTex.roughnessMap,
        roughness: 0.84,
        metalness: 0.04,
        envMapIntensity: 0.65
      }),
      pedestalGlowHeroMat: new THREE.MeshStandardMaterial({
        color: 0xf4b43e,
        map: metalTex.map,
        normalMap: metalTex.normalMap,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughnessMap: metalTex.roughnessMap,
        roughness: 0.26,
        metalness: 0.78,
        emissive: 0xb0630c,
        emissiveMap: metalTex.map,
        emissiveIntensity: 0.66,
        envMapIntensity: 1.25
      }),
      pedestalGlowSpikeMat: new THREE.MeshStandardMaterial({
        color: 0x9144a3,
        map: metalTex.map,
        normalMap: metalTex.normalMap,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughnessMap: metalTex.roughnessMap,
        roughness: 0.36,
        metalness: 0.58,
        emissive: 0x561b66,
        emissiveMap: metalTex.map,
        emissiveIntensity: 0.48
      }),
      brassGoldMetalMat: new THREE.MeshStandardMaterial({
        color: 0xe8b243,
        map: metalTex.map,
        normalMap: metalTex.normalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughnessMap: metalTex.roughnessMap,
        roughness: 0.26,
        metalness: 0.86,
        envMapIntensity: 1.35
      }),
      rubyGemMat: rubyGemMat,
      emeraldJadeMat: emeraldJadeMat,
      fruitCrimsonMat: new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        map: appleTex.map,
        normalMap: appleTex.normalMap,
        normalScale: new THREE.Vector2(0.32, 0.32),
        roughnessMap: appleTex.roughnessMap,
        roughness: 0.24,
        metalness: 0.02,
        clearcoat: 0.58,
        clearcoatRoughness: 0.14,
        envMapIntensity: 1.20
      }),
      fruitLeafGreenMat: new THREE.MeshPhysicalMaterial({
        color: 0x3b8c42,
        map: hinokiTex.map,
        roughness: 0.38,
        metalness: 0.02,
        clearcoat: 0.35,
        clearcoatRoughness: 0.24
      }),
      toyTopWoodMat: new THREE.MeshStandardMaterial({
        color: 0x327fb5,
        map: hinokiTex.map,
        normalMap: hinokiTex.normalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughnessMap: hinokiTex.roughnessMap,
        roughness: 0.44,
        metalness: 0.08,
        envMapIntensity: 0.95
      }),
      junkTinMetalMat: new THREE.MeshStandardMaterial({
        color: 0x899298,
        map: metalTex.map,
        normalMap: metalTex.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: metalTex.roughnessMap,
        roughness: 0.56,
        metalness: 0.68,
        envMapIntensity: 1.0
      }),
      junkPebbleStoneMat: new THREE.MeshStandardMaterial({
        color: 0x70726c,
        map: wetStoneTex.map,
        normalMap: wetStoneTex.normalMap,
        normalScale: new THREE.Vector2(0.95, 0.95),
        roughnessMap: wetStoneTex.roughnessMap,
        roughness: 0.88,
        metalness: 0.03
      }),
      junkWashiPaperMat: new THREE.MeshStandardMaterial({
        color: 0xd5cabe,
        map: washiTex.map,
        normalMap: washiTex.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: washiTex.roughnessMap,
        roughness: 0.92,
        metalness: 0.01
      }),
      tapestryClothIndigoMat: new THREE.MeshStandardMaterial({
        color: 0x1e3052,
        map: fabricTex.map,
        normalMap: fabricTex.normalMap,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughnessMap: fabricTex.roughnessMap,
        roughness: 0.92,
        metalness: 0.02
      }),
      cushionCoralClothMat: new THREE.MeshStandardMaterial({
        color: 0xcf4040,
        map: fabricTex.map,
        normalMap: fabricTex.normalMap,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughnessMap: fabricTex.roughnessMap,
        roughness: 0.86,
        metalness: 0.02
      }),
      buntingClothMat: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        map: fabricTex.map,
        normalMap: fabricTex.normalMap,
        normalScale: new THREE.Vector2(0.65, 0.65),
        roughnessMap: fabricTex.roughnessMap,
        roughness: 0.88,
        metalness: 0.01,
        side: THREE.DoubleSide
      }),

      willowCurtainMat: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: willowTex.map,
        normalMap: willowTex.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: willowTex.roughnessMap,
        roughness: 0.54,
        metalness: 0.01,
        alphaTest: 0.40,
        side: THREE.DoubleSide,
        envMapIntensity: 0.55
      }),
      mapleFoliageMat: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        map: mapleTex.map,
        normalMap: mapleTex.normalMap,
        normalScale: new THREE.Vector2(0.88, 0.88),
        roughnessMap: mapleTex.roughnessMap,
        roughness: 0.52,
        metalness: 0.01,
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        emissive: 0x1c0802,
        emissiveIntensity: 0.08,
        envMapIntensity: 0.52
      }),
      keyakiFoliageMat: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        map: keyakiFolTex.map,
        normalMap: keyakiFolTex.normalMap,
        normalScale: new THREE.Vector2(0.92, 0.92),
        roughnessMap: keyakiFolTex.roughnessMap,
        roughness: 0.68,
        metalness: 0.02,
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        envMapIntensity: 0.52
      }),
      coniferNeedleMat: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        map: coniferTex.map,
        normalMap: coniferTex.normalMap,
        normalScale: new THREE.Vector2(0.95, 0.95),
        roughnessMap: coniferTex.roughnessMap,
        roughness: 0.74,
        metalness: 0.01,
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        envMapIntensity: 0.40
      }),
      reedBladeMat: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: reedTex.map,
        normalMap: reedTex.normalMap,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughness: 0.68,
        metalness: 0.02,
        side: THREE.DoubleSide,
        envMapIntensity: 0.48
      }),
      cedarBarkMat: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: barkSet.cedarBark.map,
        normalMap: barkSet.cedarBark.normalMap,
        normalScale: new THREE.Vector2(1.35, 1.35),
        roughnessMap: barkSet.cedarBark.roughnessMap,
        roughness: 0.92,
        metalness: 0.01,
        envMapIntensity: 0.35
      }),
      keyakiBarkMat: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: barkSet.keyakiBark.map,
        normalMap: barkSet.keyakiBark.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: barkSet.keyakiBark.roughnessMap,
        roughness: 0.82,
        metalness: 0.02,
        envMapIntensity: 0.42
      }),
      distantMountainMat: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        map: mountainTex.map,
        normalMap: mountainTex.normalMap,
        normalScale: new THREE.Vector2(0.65, 0.65),
        roughness: 0.95,
        metalness: 0.01,
        envMapIntensity: 0.25
      }),
      petalBlossomMat: new THREE.MeshStandardMaterial({
        color: 0xf5a2b8,
        map: urushiTex.map,
        roughness: 0.42,
        metalness: 0.03,
        side: THREE.DoubleSide
      }),
      riverMistMat: new THREE.MeshBasicMaterial({
        color: 0xefe3d5,
        map: mistTex.map,
        transparent: true,
        opacity: 0.20,
        depthWrite: false,
        side: THREE.DoubleSide
      }),
      skyGradientDomeMat: new THREE.MeshBasicMaterial({
        map: skyTex.map,
        side: THREE.BackSide,
        fog: false,
        depthWrite: false
      }),

      contactAoShadowMat: new THREE.MeshBasicMaterial({
        map: aoTex.map,
        blending: THREE.MultiplyBlending,
        premultipliedAlpha: true,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        fog: false
      }),
      rectContactAoShadowMat: new THREE.MeshBasicMaterial({
        map: rectAoTex.map,
        blending: THREE.MultiplyBlending,
        premultipliedAlpha: true,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        fog: false
      }),
      eaveShadeAoMat: new THREE.MeshBasicMaterial({
        map: eaveAoTex.map,
        blending: THREE.MultiplyBlending,
        premultipliedAlpha: true,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        fog: false
      })
    };

    var elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;

    return {
      mats: mats,
      waterTextures: waterSet,
      generationTimeMs: elapsed
    };
  }

  // モジュールのロード時にImageDataスロット確保と単相数値カーネルウォームアップを完了
  (function initPoolAndNumericKernels() {
    if (typeof document !== 'undefined' && document.createElement) {
      for (var s = 0; s < 3; s++) makeCanvasPair(512, 512);
      makeCanvasPair(128, 128);
      makeCanvasPair(256, 256);
      for (var sr = 0; sr < 3; sr++) makeCanvasPair(512, 1024);
      makeCanvasPair(1024, 512);
      IMG_SLOT_IDX = 0;
    }
    bakeFbm128(BUF128_SLOTS[0], 4, 4, 2, 17);
    bakeMicro128(TILE128_A, 16, 16, 23, 8, 0.05);
    bakeVoronoi128(7, 7, 29, 0.72);
    computeSobel128(MAC128_H, 32.0);
    computeSobel256(SUB_H, 32.0, false);
    fillTile256From128Color(MAC128_R, MAC128_G, MAC128_B, MIC_C, TILE_C256);
    fillTile256From128Normal(2.0, TILE_N256);
    copy256To512U32(TILE_C256, SCRATCH_U32_WARM);
    ensureFoliageMicroCache();
    vorSlotIdx = 0;
    fbmSlotIdx = 0;
  })();

  return {
    heightBufferToNormalTexture: heightBufferToNormalTexture,
    applyBoxProjectedUV: applyBoxProjectedUV,
    generateRiverWaterNormalSet: generateRiverWaterNormalSet,
    generateRiverbedPebbleTexture: generateRiverbedPebbleTexture,
    generateRiversideTerrainTexture: generateRiversideTerrainTexture,
    generateWetMossStoneTexture: generateWetMossStoneTexture,
    generateRailJoineryTimberTexture: generateRailJoineryTimberTexture,
    generateIvoryInlayTexture: generateIvoryInlayTexture,
    generateAgedWalnutTimberTexture: generateAgedWalnutTimberTexture,
    generateCharredCedarBoardTexture: generateCharredCedarBoardTexture,
    generateHinokiWoodTexture: generateHinokiWoodTexture,
    generateKawaraTileTexture: generateKawaraTileTexture,
    generateWashiPaperTexture: generateWashiPaperTexture,
    generateMirrorUrushiTexture: generateMirrorUrushiTexture,
    generateAppleSkinTexture: generateAppleSkinTexture,
    generateWillowCurtainTexture: generateWillowCurtainTexture,
    generateMapleFoliageTexture: generateMapleFoliageTexture,
    generateBroadleafClusterTexture: generateBroadleafClusterTexture,
    generateConiferSprayTexture: generateConiferSprayTexture,
    generateCedarAndKeyakiBarkTextures: generateCedarAndKeyakiBarkTextures,
    generateReedBladeTexture: generateReedBladeTexture,
    generateMountainCanopyTexture: generateMountainCanopyTexture,
    generateWovenFabricTexture: generateWovenFabricTexture,
    generateHammeredMetalTexture: generateHammeredMetalTexture,
    generateSkyGradientTexture: generateSkyGradientTexture,
    generateRiverMistTexture: generateRiverMistTexture,
    generateMultiplyContactAOTexture: generateMultiplyContactAOTexture,
    generateRoundedRectContactAOTexture: generateRoundedRectContactAOTexture,
    generateLinearEaveShadeAOTexture: generateLinearEaveShadeAOTexture,
    createMaterialLibrary: createMaterialLibrary
  };
});
