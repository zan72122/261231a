/**
 * js/procedural_textures.js
 * 実行時生成プロシージャルPBRテクスチャ群（全素材 3×3 Sobel 接空間 normalMap ＋ roughnessMap 対応）
 *
 * 【刷新＆高速コールドスタート設計（合計 <300ms / 基準450ms未満）】
 * - 全テクスチャを Float32Array 高さ場からの 3×3 Sobel 接空間 normalMap 生成へ全面移行
 * - 仕分け台天板（1024×1024）：等幅7枚・50:50サイン波を完全廃止し、不等幅8枚剥ぎ・サイズ512累積年輪成長LUT
 *   （0.55〜1.65倍変動）・非対称早材/晩材カーブ・丸太円筒スライス幾何・蝶ちぎり木象嵌3箇所・自然節4個と繊維迂回・
 *   辺材/心材色遷移・1:12異方性導管を実装
 * - かご内面・上げ底床：明るい白竹/皮剥き柳の網代クッション＆生成りナチュラルヘンプ内張り＆緑かご六つ目貫通アルファ
 * - 森林5樹種：迷彩塊テクスチャを廃止し、RGBAアルファ抜き枝葉スプレー3種（鋸歯広葉・掌状モミジ・針葉束）＋赤松亀甲樹皮を新設
 * - PMREM環境マップ：頭上手前の木漏れ日天窓キャッチライト＋木工台暖色バウンス＋setRenderTarget(null)復元
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ProceduralTextures = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var N_SIZE = 256;
  var N_MASK = 255;
  var N_SHIFT = 8;
  var SIN_SIZE = 2048;
  var SIN_MASK = 2047;
  var WOOD_LUT_SIZE = 2048;
  var WOOD_LUT_MASK = 2047;

  var noisePlanes = null;
  var urushiBaseCache = null;

  var IS_LITTLE_ENDIAN = (function () {
    var b = new ArrayBuffer(4);
    new Uint32Array(b)[0] = 0x0a0b0c0d;
    return new Uint8Array(b)[0] === 0x0d;
  })();

  function clamp(v, min, max) {
    return v < min ? min : (v > max ? max : v);
  }

  function clampByte(v) {
    return v < 0 ? 0 : (v > 255 ? 255 : (v | 0));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(t) {
    var c = t < 0 ? 0 : (t > 1 ? 1 : t);
    return c * c * (3.0 - 2.0 * c);
  }

  function hash2D(ix, iy, period, seed) {
    var mask = period - 1;
    var x = ix & mask;
    var y = iy & mask;
    var h = Math.imul(x + 374761393, 668265263) ^ Math.imul(y + 1274126177, 2246822519) ^ Math.imul(seed || 1, 3266489917);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function buildCombinedOctaves512(dst, baseFreq, octSpecs) {
    // baseFreq (例: 32, 64, 128) グリッド上で複数オクターブを先に合成し、512×512への分離補間を1回だけに集約
    var bMask = baseFreq - 1;
    var combined = new Float32Array(baseFreq * baseFreq);
    for (var oi = 0; oi < octSpecs.length; oi++) {
      var freq = octSpecs[oi][0], amp = octSpecs[oi][1], seed = octSpecs[oi][2];
      var fMask = freq - 1;
      var lat = new Float32Array(freq * freq);
      for (var gy = 0; gy < freq; gy++) {
        for (var gx = 0; gx < freq; gx++) lat[gy * freq + gx] = hash2D(gx, gy, freq, seed);
      }
      var ratio = freq / baseFreq;
      for (var by = 0; by < baseFreq; by++) {
        var fyF = by * ratio, y0 = (fyF | 0) & fMask, y1 = (y0 + 1) & fMask;
        var wy = fyF - (fyF | 0); wy = wy * wy * (3.0 - 2.0 * wy);
        var r0 = y0 * freq, r1 = y1 * freq, cRow = by * baseFreq;
        for (var bx = 0; bx < baseFreq; bx++) {
          var fxF = bx * ratio, x0 = (fxF | 0) & fMask, x1 = (x0 + 1) & fMask;
          var wx = fxF - (fxF | 0); wx = wx * wx * (3.0 - 2.0 * wx);
          var v0 = lat[r0 + x0] + (lat[r0 + x1] - lat[r0 + x0]) * wx;
          var v1 = lat[r1 + x0] + (lat[r1 + x1] - lat[r1 + x0]) * wx;
          combined[cRow + bx] += (v0 + (v1 - v0) * wy) * amp;
        }
      }
    }
    var temp = new Float32Array(baseFreq * N_SIZE);
    var step = baseFreq / N_SIZE;
    var xIdx0 = new Int32Array(N_SIZE), xIdx1 = new Int32Array(N_SIZE), xW = new Float32Array(N_SIZE);
    for (var x = 0; x < N_SIZE; x++) {
      var gxF = x * step, i0 = gxF | 0, f = gxF - i0;
      xIdx0[x] = i0 & bMask; xIdx1[x] = (i0 + 1) & bMask; xW[x] = f * f * (3.0 - 2.0 * f);
    }
    for (var ry = 0; ry < baseFreq; ry++) {
      var lRow = ry * baseFreq, tRow = ry * N_SIZE;
      for (var rx = 0; rx < N_SIZE; rx++) {
        var a = combined[lRow + xIdx0[rx]];
        temp[tRow + rx] = a + (combined[lRow + xIdx1[rx]] - a) * xW[rx];
      }
    }
    for (var y = 0; y < N_SIZE; y++) {
      var gyF2 = y * step, y02 = (gyF2 | 0) & bMask, y12 = (y02 + 1) & bMask;
      var fy2 = gyF2 - (gyF2 | 0), wy2 = fy2 * fy2 * (3.0 - 2.0 * fy2);
      var r02 = y02 * N_SIZE, r12 = y12 * N_SIZE, dRow = y << N_SHIFT;
      for (var x2 = 0; x2 < N_SIZE; x2++) {
        var v02 = temp[r02 + x2];
        dst[dRow + x2] = v02 + (temp[r12 + x2] - v02) * wy2;
      }
    }
  }

  function accumulateOctave512(dst, freq, amp, seed) {
    var fMask = freq - 1;
    var lattice = new Float32Array(freq * freq);
    for (var gy = 0; gy < freq; gy++) {
      for (var gx = 0; gx < freq; gx++) {
        lattice[gy * freq + gx] = hash2D(gx, gy, freq, seed);
      }
    }
    var temp = new Float32Array(freq * N_SIZE);
    var step = freq / N_SIZE;
    var xIdx0 = new Int32Array(N_SIZE);
    var xIdx1 = new Int32Array(N_SIZE);
    var xW = new Float32Array(N_SIZE);
    for (var x = 0; x < N_SIZE; x++) {
      var gxF = x * step;
      var i0 = gxF | 0;
      var f = gxF - i0;
      xIdx0[x] = i0 & fMask;
      xIdx1[x] = (i0 + 1) & fMask;
      xW[x] = f * f * (3.0 - 2.0 * f);
    }
    for (var ry = 0; ry < freq; ry++) {
      var lRow = ry * freq;
      var tRow = ry * N_SIZE;
      for (var rx = 0; rx < N_SIZE; rx++) {
        var a = lattice[lRow + xIdx0[rx]];
        var b = lattice[lRow + xIdx1[rx]];
        temp[tRow + rx] = a + (b - a) * xW[rx];
      }
    }
    for (var y = 0; y < N_SIZE; y++) {
      var gyF = y * step;
      var y0 = (gyF | 0) & fMask;
      var y1 = (y0 + 1) & fMask;
      var fy = gyF - (gyF | 0);
      var wy = fy * fy * (3.0 - 2.0 * fy);
      var r0 = y0 * N_SIZE;
      var r1 = y1 * N_SIZE;
      var dRow = y << N_SHIFT;
      for (var x2 = 0; x2 < N_SIZE; x2++) {
        var v0 = temp[r0 + x2];
        var v1 = temp[r1 + x2];
        dst[dRow + x2] += (v0 + (v1 - v0) * wy) * amp;
      }
    }
  }

  function ensureNoisePlanes() {
    if (noisePlanes) return noisePlanes;
    var count = N_SIZE * N_SIZE;
    var macro = new Float32Array(count);
    var mid = new Float32Array(count);
    var fine = new Float32Array(count);
    var cellular = new Float32Array(count);
    var sinTab = new Float32Array(SIN_SIZE);
    var sqrtArchTab = new Float32Array(1024);

    for (var si = 0; si < SIN_SIZE; si++) {
      sinTab[si] = Math.sin((si / SIN_SIZE) * Math.PI * 2.0);
    }
    for (var qi = 0; qi < 1024; qi++) {
      sqrtArchTab[qi] = Math.sqrt(Math.sin((qi / 1023) * Math.PI));
    }

    buildCombinedOctaves512(macro, 32, [[4, 0.50, 103], [8, 0.30, 211], [16, 0.20, 307]]);
    buildCombinedOctaves512(mid,   64, [[16, 0.56, 503], [32, 0.44, 607]]);
    buildCombinedOctaves512(fine, 128, [[64, 0.58, 811], [128, 0.42, 919]]);

    var cSize = 64;
    var cell128 = new Float32Array(cSize * cSize);
    var cellN = 16;
    var ptsX = new Float32Array(256);
    var ptsY = new Float32Array(256);
    for (var cy = 0; cy < cellN; cy++) {
      for (var cx = 0; cx < cellN; cx++) {
        var ci = (cy << 4) | cx;
        ptsX[ci] = cx + 0.16 + 0.68 * hash2D(cx, cy, cellN, 1451);
        ptsY[ci] = cy + 0.16 + 0.68 * hash2D(cx, cy, cellN, 1789);
      }
    }
    var invC = cellN / cSize;
    for (var y = 0; y < cSize; y++) {
      var gy = y * invC;
      var iy0 = gy | 0;
      var rOff = y << 6;
      for (var x = 0; x < cSize; x++) {
        var gx = x * invC;
        var ix0 = gx | 0;
        var d1 = 9.0, d2 = 9.0;
        for (var dy = -1; dy <= 1; dy++) {
          var ny = (iy0 + dy + 16) & 15;
          var offY = (iy0 + dy) - ny;
          for (var dx = -1; dx <= 1; dx++) {
            var nx = (ix0 + dx + 16) & 15;
            var offX = (ix0 + dx) - nx;
            var pI = (ny << 4) | nx;
            var ddx = (ptsX[pI] + offX) - gx;
            var ddy = (ptsY[pI] + offY) - gy;
            var dSq = ddx * ddx + ddy * ddy;
            if (dSq < d1) { d2 = d1; d1 = dSq; }
            else if (dSq < d2) { d2 = dSq; }
          }
        }
        var val = 1.0 - (Math.sqrt(d2) - Math.sqrt(d1)) * 1.45;
        cell128[rOff | x] = val < 0 ? 0 : (val > 1 ? 1 : val);
      }
    }
    var tmpCell = new Float32Array(cSize * N_SIZE);
    for (var ry = 0; ry < cSize; ry++) {
      var sR = ry << 6;
      var dR = ry << N_SHIFT;
      for (var ux = 0; ux < N_SIZE; ux++) {
        var cx0 = (ux >> 2) & 63;
        var cx1 = (cx0 + 1) & 63;
        var wx = (ux & 3) * 0.25;
        tmpCell[dR | ux] = cell128[sR | cx0] + (cell128[sR | cx1] - cell128[sR | cx0]) * wx;
      }
    }
    for (var uy = 0; uy < N_SIZE; uy++) {
      var cy0 = (uy >> 2) & 63;
      var cy1 = (cy0 + 1) & 63;
      var wy = (uy & 3) * 0.25;
      var dRow = uy << N_SHIFT;
      var sR0 = cy0 << N_SHIFT;
      var sR1 = cy1 << N_SHIFT;
      for (var ux2 = 0; ux2 < N_SIZE; ux2++) {
        var v0 = tmpCell[sR0 | ux2];
        cellular[dRow | ux2] = v0 + (tmpCell[sR1 | ux2] - v0) * wy;
      }
    }

    // サイズ512の累積年輪成長テーブル ringGrowthLUT（1年ごとの成長幅 0.55〜1.65倍の不規則疎密）
    var ringGrowthLUT = new Float32Array(512);
    var ringRateLUT = new Float32Array(512);
    var ringYearStrength = new Float32Array(256);
    for (var yr = 0; yr < 256; yr++) {
      ringYearStrength[yr] = 0.80 + 0.34 * hash2D(yr, 17, 256, 4099);
    }
    var accPhase = 0.0;
    for (var ri = 0; ri < 512; ri++) {
      ringGrowthLUT[ri] = accPhase;
      var climate = 0.5 + 0.5 * Math.sin(ri * 0.19 + 0.7) * Math.cos(ri * 0.08 - 0.4);
      var jitter = hash2D(ri >> 2, (ri >> 3) + 5, 256, 3571);
      var growthWidth = clamp(0.55 + (climate * 0.58 + jitter * 0.52), 0.55, 1.65);
      var stepPhase = 0.115 / growthWidth;
      ringRateLUT[ri] = stepPhase;
      accPhase += stepPhase;
    }

    // 非対称早材/晩材カーブLUT（f ∈ [0, 0.73) 緩やかな早材、f ∈ [0.73, 1.0) 急峻な濃色晩材帯）
    var woodToneLUT = new Float32Array(WOOD_LUT_SIZE);
    var woodPhaseLUT = new Float32Array(WOOD_LUT_SIZE);
    for (var wi = 0; wi < WOOD_LUT_SIZE; wi++) {
      var lutPos = wi * (511.0 / WOOD_LUT_SIZE);
      var li0 = lutPos | 0;
      var lf = lutPos - li0;
      var totalRings = ringGrowthLUT[li0] + ringRateLUT[li0] * lf;
      var ringIdx = totalRings | 0;
      var f = totalRings - ringIdx;
      woodPhaseLUT[wi] = f;

      var latewood;
      if (f < 0.73) {
        var te = f / 0.73;
        latewood = 0.05 + 0.24 * (te * 0.45 + te * te * 0.55);
      } else if (f < 0.95) {
        var tl = (f - 0.73) / 0.22;
        latewood = 0.29 + 0.71 * Math.sin(tl * Math.PI * 0.5);
      } else {
        var td = (f - 0.95) / 0.05;
        var sDrop = td * td * (3.0 - 2.0 * td);
        latewood = 1.0 - 0.95 * sDrop;
      }
      var darkAmt = clamp(latewood * ringYearStrength[ringIdx & 255], 0.0, 1.0);
      woodToneLUT[wi] = 1.0 - darkAmt;
    }

    // 128×128 事前正規化・32bit ABGRパック済み Sobel 法線テーブル (L1キャッシュ64KB常駐)
    var invSqrt1PlusLUT = new Int32Array(16384);
    for (var syN = 0; syN < 128; syN++) {
      var nyV = (syN - 64) * 0.0625;
      var rowN = syN << 7;
      for (var sxN = 0; sxN < 128; sxN++) {
        var nxV = (sxN - 64) * 0.0625;
        var invL = 1.0 / Math.sqrt(nxV * nxV + nyV * nyV + 1.0);
        var nrB = ((nxV * invL * 0.5 + 0.5) * 255.0 + 0.5) | 0;
        var ngB = ((nyV * invL * 0.5 + 0.5) * 255.0 + 0.5) | 0;
        var nbB = ((invL * 0.5 + 0.5) * 255.0 + 0.5) | 0;
        invSqrt1PlusLUT[rowN | sxN] = -16777216 | (nbB << 16) | (ngB << 8) | nrB;
      }
    }

    noisePlanes = {
      macro: macro,
      mid: mid,
      fine: fine,
      cellular: cellular,
      sinTab: sinTab,
      sqrtArchTab: sqrtArchTab,
      ringGrowthLUT: ringGrowthLUT,
      woodToneLUT: woodToneLUT,
      woodPhaseLUT: woodPhaseLUT,
      invSqrt1PlusLUT: invSqrt1PlusLUT
    };
    return noisePlanes;
  }

  function applySRGB(THREE, tex) {
    if ('colorSpace' in tex && THREE.SRGBColorSpace) {
      tex.colorSpace = THREE.SRGBColorSpace;
    } else if ('encoding' in tex && THREE.sRGBEncoding) {
      tex.encoding = THREE.sRGBEncoding;
    }
  }

  var scratchPool = {};
  function getScratch(size) {
    var sp = scratchPool[size];
    if (!sp) {
      var tmpC = document.createElement('canvas');
      tmpC.width = tmpC.height = size;
      var tmpCtx = tmpC.getContext('2d');
      var imgA = tmpCtx.createImageData(size, size);
      var imgR = tmpCtx.createImageData(size, size);
      var imgN = tmpCtx.createImageData(size, size);
      sp = {
        imgA: imgA,
        imgR: imgR,
        imgN: imgN,
        heightField: new Float32Array(size * size),
        downHeight: new Float32Array(Math.max(1, (size >> 1) * (size >> 1))),
        u32A: (IS_LITTLE_ENDIAN && imgA.data.buffer) ? new Int32Array(imgA.data.buffer) : new Int32Array(size * size),
        u32R: (IS_LITTLE_ENDIAN && imgR.data.buffer) ? new Int32Array(imgR.data.buffer) : new Int32Array(size * size),
        u32N: (IS_LITTLE_ENDIAN && imgN.data.buffer) ? new Int32Array(imgN.data.buffer) : new Int32Array(size * size),
        fallback: !(IS_LITTLE_ENDIAN && imgA.data.buffer)
      };
      scratchPool[size] = sp;
    }
    return sp;
  }

  function allocBuffers(size) {
    ensureNoisePlanes();
    var cA = document.createElement('canvas');
    var cR = document.createElement('canvas');
    cA.width = cR.width = size;
    cA.height = cR.height = size;
    var ctxA = cA.getContext('2d');
    var ctxR = cR.getContext('2d');
    var sp = getScratch(size);
    return {
      size: size,
      sp: sp,
      cA: cA,
      cR: cR,
      ctxA: ctxA,
      ctxR: ctxR,
      imgA: sp.imgA,
      imgR: sp.imgR,
      u32A: sp.u32A,
      u32R: sp.u32R,
      heightField: sp.heightField,
      fallback: sp.fallback
    };
  }

  /**
   * 正規化高さ場 Float32Array(size * size) から 3×3 Sobel フィルタで接空間 normalMap を超高速生成（リニア色空間）
   */
  function evalSobelEdge(heightField, u32N, size, mask, str, clampEdges) {
    for (var pass = 0; pass < 4; pass++) {
      var len = (pass < 2) ? size : (size - 1);
      var start = (pass < 2) ? 0 : 1;
      for (var i = start; i < len; i++) {
        var px = pass === 0 ? i : (pass === 1 ? i : (pass === 2 ? 0 : mask));
        var py = pass === 0 ? 0 : (pass === 1 ? mask : i);
        var xL = clampEdges ? (px > 0 ? px - 1 : 0) : ((px - 1) & mask);
        var xR = clampEdges ? (px < mask ? px + 1 : mask) : ((px + 1) & mask);
        var yT = (clampEdges ? (py > 0 ? py - 1 : 0) : ((py - 1) & mask)) * size;
        var yC = py * size;
        var yB = (clampEdges ? (py < mask ? py + 1 : mask) : ((py + 1) & mask)) * size;
        var nx = -((heightField[yT + xR] + 2.0 * heightField[yC + xR] + heightField[yB + xR])
                 - (heightField[yT + xL] + 2.0 * heightField[yC + xL] + heightField[yB + xL])) * str;
        var ny = -((heightField[yB + xL] + 2.0 * heightField[yB + px] + heightField[yB + xR])
                 - (heightField[yT + xL] + 2.0 * heightField[yT + px] + heightField[yT + xR])) * str;
        var invLen = 127.5 / Math.sqrt(nx * nx + ny * ny + 1.0);
        u32N[yC + px] = -16777216 | (((invLen + 127.5) | 0) << 16) | (((ny * invLen + 127.5) | 0) << 8) | ((nx * invLen + 127.5) | 0);
      }
    }
  }

  function makeCanvasTex(THREE, canvas, wrapMode, repeatX, repeatY, isSRGB) {
    var tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = wrapMode;
    tex.wrapT = wrapMode;
    tex.repeat.set(repeatX || 1, repeatY || 1);
    tex.anisotropy = 4;
    if (isSRGB) applySRGB(THREE, tex);
    tex.needsUpdate = true;
    return tex;
  }

  function buildNormalTextureFromHeight(THREE, heightField, size, strength, repeatX, repeatY, clampEdges) {
    ensureNoisePlanes();
    var sp = getScratch(size);
    var u32N = sp.u32N;
    var imgN = sp.imgN;
    var invLUT = noisePlanes.invSqrt1PlusLUT;
    var cN = document.createElement('canvas');
    cN.width = cN.height = size;
    var ctxN = cN.getContext('2d');
    var str = strength === undefined ? 1.6 : strength;
    var mask = size - 1;

    // 128×128 L1キャッシュ常駐パック済み法線LUTによる高速3x3 Sobel ループ
    var sScale = -str * 16.0;
    for (var y = 1; y < mask; y++) {
      var rT = (y - 1) * size;
      var rC = y * size;
      var rB = (y + 1) * size;
      var hTL = heightField[rT], hTC = heightField[rT + 1];
      var hML = heightField[rC], hMC = heightField[rC + 1];
      var hBL = heightField[rB], hBC = heightField[rB + 1];

      for (var x = 1; x < mask; x++) {
        var xR = x + 1;
        var hTR = heightField[rT + xR];
        var hMR = heightField[rC + xR];
        var hBR = heightField[rB + xR];

        var ix = (((hTR + hMR + hMR + hBR) - (hTL + hML + hML + hBL)) * sScale + 64.5) | 0;
        var iy = (((hBL + hBC + hBC + hBR) - (hTL + hTC + hTC + hTR)) * sScale + 64.5) | 0;
        if (ix < 0) ix = 0; else if (ix > 127) ix = 127;
        if (iy < 0) iy = 0; else if (iy > 127) iy = 127;
        u32N[rC + x] = invLUT[(iy << 7) | ix];

        hTL = hTC; hTC = hTR;
        hML = hMC; hMC = hMR;
        hBL = hBC; hBC = hBR;
      }
    }

    evalSobelEdge(heightField, u32N, size, mask, str, clampEdges);

    if (sp.fallback) {
      var n = size * size;
      var dN = imgN.data;
      for (var i = 0; i < n; i++) {
        var idx = i << 2;
        var vn = u32N[i];
        dN[idx] = vn & 255; dN[idx + 1] = (vn >> 8) & 255; dN[idx + 2] = (vn >> 16) & 255; dN[idx + 3] = 255;
      }
    }
    ctxN.putImageData(imgN, 0, 0);

    var wrapMode = clampEdges ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    return makeCanvasTex(THREE, cN, wrapMode, repeatX, repeatY, false);
  }

  function finishBuffers(THREE, buf, repeatX, repeatY, clampEdges, normalStrength) {
    if (buf.fallback) {
      var n = buf.size * buf.size;
      var dA = buf.imgA.data, dR = buf.imgR.data;
      for (var i = 0; i < n; i++) {
        var idx = i << 2;
        var va = buf.u32A[i];
        dA[idx] = va & 255; dA[idx + 1] = (va >> 8) & 255; dA[idx + 2] = (va >> 16) & 255; dA[idx + 3] = (va >>> 24) & 255;
        dR[idx] = dR[idx + 1] = dR[idx + 2] = buf.u32R[i] & 255; dR[idx + 3] = 255;
      }
    }
    buf.ctxA.putImageData(buf.imgA, 0, 0);
    buf.ctxR.putImageData(buf.imgR, 0, 0);

    var wrapMode = clampEdges ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    var nSize = buf.size === 1024 ? 512 : (buf.size >= 256 ? 128 : buf.size);
    var nField = buf.heightField;
    var effStrength = normalStrength === undefined ? 1.6 : normalStrength;
    if (nSize < buf.size) {
      var stepShift = buf.size === 512 ? 2 : 1;
      nField = buf.sp.downHeight;
      var sWidth = buf.size;
      if (stepShift === 1) {
        for (var nyD = 0; nyD < nSize; nyD++) {
          var r0D = (nyD << 1) * sWidth;
          var r1D = r0D + sWidth;
          var dRD = nyD * nSize;
          for (var nxD = 0; nxD < nSize; nxD++) {
            var sxD = nxD << 1;
            nField[dRD + nxD] = 0.25 * (buf.heightField[r0D + sxD] + buf.heightField[r0D + sxD + 1] + buf.heightField[r1D + sxD] + buf.heightField[r1D + sxD + 1]);
          }
        }
        effStrength *= 1.35;
      } else {
        for (var nyQ = 0; nyQ < nSize; nyQ++) {
          var r0Q = (nyQ << 2) * sWidth;
          var r2Q = r0Q + (sWidth << 1);
          var dRQ = nyQ * nSize;
          for (var nxQ = 0; nxQ < nSize; nxQ++) {
            var sxQ = nxQ << 2;
            nField[dRQ + nxQ] = 0.25 * (buf.heightField[r0Q + sxQ] + buf.heightField[r0Q + sxQ + 2] + buf.heightField[r2Q + sxQ] + buf.heightField[r2Q + sxQ + 2]);
          }
        }
        effStrength *= 1.65;
      }
    }
    var normalMap = buildNormalTextureFromHeight(
      THREE,
      nField,
      nSize,
      effStrength,
      repeatX,
      repeatY,
      clampEdges
    );

    return {
      map: makeCanvasTex(THREE, buf.cA, wrapMode, repeatX, repeatY, true),
      normalMap: normalMap,
      roughnessMap: makeCanvasTex(THREE, buf.cR, wrapMode, repeatX, repeatY, false)
    };
  }

  /**
   * 1. 仕分け台・不等幅8枚剥ぎウォールナット無垢天板（1024×1024）
   */
  function stampButterflyChigiriInlays(u32A, u32R, hField, rowAO, xBevelAO, xBevelH, fine, PLANK_EDGES) {
    var size = 1024;
    var inv = 1.0 / size;
    var joints = [
      { pIdx: 1, jv: 0.29 },
      { pIdx: 4, jv: 0.68 },
      { pIdx: 6, jv: 0.43 }
    ];
    for (var j = 0; j < joints.length; j++) {
      var pIdx = joints[j].pIdx;
      var jv = joints[j].jv;
      var eL = PLANK_EDGES[pIdx];
      var eR = PLANK_EDGES[pIdx + 1];
      var uMid = 0.5 * (eL + eR);
      var xMin = Math.max(0, Math.floor(eL * size) + 2);
      var xMax = Math.min(size - 1, Math.ceil(eR * size) - 2);
      var yMin = Math.max(0, Math.floor((jv - 0.018) * size));
      var yMax = Math.min(size - 1, Math.ceil((jv + 0.018) * size));

      for (var y = yMin; y <= yMax; y++) {
        var v = (y + 0.5) * inv;
        var advJ = Math.abs(v - jv);
        var pRow = y << 10;
        var fnRow = ((y * 3 + 71) & N_MASK) << N_SHIFT;
        for (var x = xMin; x <= xMax; x++) {
          var p = pRow + x;
          var baseAO = rowAO[(y >> 1) * 128 + (x >> 3)];
          var bAO = xBevelAO[x];
          var bH = xBevelH[x];
          var aduMid = Math.abs((x + 0.5) * inv - uMid);

          if (advJ <= 0.016) {
            var halfW = 0.5 * (0.010 + 0.012 * (advJ / 0.016));
            if (aduMid <= halfW) {
              var borderDist = Math.min(0.016 - advJ, halfW - aduMid);
              if (borderDist < 0.0011) {
                u32A[p] = -16777216 | (((9 * baseAO) | 0) << 16) | (((16 * baseAO) | 0) << 8) | ((28 * baseAO) | 0);
                u32R[p] = -16777216 | (205 * 65793);
                hField[p] = 0.36;
              } else {
                var mGrain = fine[fnRow | ((x * 2 + 39) & N_MASK)];
                var mShade = (0.93 + mGrain * 0.14) * baseAO * bAO;
                var mr = (182 * mShade) | 0; if (mr > 255) mr = 255;
                var mg = (142 * mShade) | 0; if (mg > 255) mg = 255;
                var mb = (92 * mShade) | 0;  if (mb > 255) mb = 255;
                u32A[p] = -16777216 | (mb << 16) | (mg << 8) | mr;
                u32R[p] = -16777216 | (76 * 65793);
                hField[p] = (0.66 + mGrain * 0.04) * bH;
              }
              continue;
            }
          }
          if (advJ < 0.0011) {
            var cjt = advJ / 0.0011;
            u32A[p] = -16777216 | ((((6 + 4 * cjt) * baseAO) | 0) << 16) | ((((12 + 6 * cjt) * baseAO) | 0) << 8) | (((22 + 10 * cjt) * baseAO) | 0);
            u32R[p] = -16777216 | (216 * 65793);
            hField[p] = 0.14 + 0.18 * cjt;
          }
        }
      }
    }
  }

  function createPlankedWalnutFieldTextures(THREE) {
    var size = 1024;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32R = buf.u32R, hField = buf.heightField;
    var macro = noisePlanes.macro, mid = noisePlanes.mid, fine = noisePlanes.fine;
    var woodToneLUT = noisePlanes.woodToneLUT, woodPhaseLUT = noisePlanes.woodPhaseLUT;
    var inv = 1.0 / size;

    var PLANK_EDGES = [0.0, 0.115, 0.258, 0.366, 0.518, 0.634, 0.786, 0.896, 1.0];
    var d0Arr      = [0.22, 0.95, 0.34, 1.38, 0.19, 1.12, 0.48, 0.82];
    var tiltVArr   = [0.85, 0.42, 1.28, 0.35, 1.05, 0.52, 0.92, 0.60];
    var uCenterArr = [0.46, 0.22, 0.58, 0.78, 0.39, 0.18, 0.53, 0.66];
    var freqUArr   = [0.75, 1.35, 0.90, 1.55, 0.65, 1.20, 1.05, 1.42];
    var freqVArr   = [0.62, 1.18, 0.84, 1.45, 0.55, 1.08, 0.94, 1.30];
    var offXArr    = [37, 193, 347, 89, 271, 419, 149, 463];
    var offYArr    = [53, 281, 137, 401, 97, 313, 223, 367];
    var toneMulR   = [0.97, 1.05, 0.93, 1.02, 0.90, 1.07, 0.95, 1.01];
    var toneMulG   = [0.96, 1.04, 0.94, 1.00, 0.89, 1.06, 0.96, 1.02];
    var toneMulB   = [0.98, 1.02, 0.95, 0.98, 0.92, 1.04, 0.97, 1.00];
    var crossJointV = [-1.0, 0.29, -1.0, -1.0, 0.68, -1.0, 0.43, -1.0];

    var knotP  = [0, 3, 3, 6];
    var knotKU = [0.61, 0.33, 0.71, 0.39];
    var knotKV = [0.34, 0.23, 0.76, 0.72];
    var knotRK = [0.052, 0.042, 0.060, 0.049];

    // 512行 × 128列の滑らかなAOテーブル
    var aoTable = new Float32Array(512 * 128);
    var invBowlR2 = 1.0 / (1.48 * 1.48);
    var invHopperR2 = 1.0 / (1.58 * 1.58);
    var invCrateR2 = 1.0 / (1.18 * 1.18);
    var ao64 = new Float32Array(65 * 65);
    for (var ay = 0; ay <= 64; ay++) {
      var av = ay * 0.015625;
      var eV = av < 0.085 ? smoothstep(av / 0.085) : (av > 0.915 ? smoothstep((1.0 - av) / 0.085) : 1.0);
      var wz = -4.15 + av * 8.20;
      var dz1 = (wz + 3.25) * (wz + 3.25), dz2 = (wz + 1.95) * (wz + 1.95), dz3 = (wz + 3.32) * (wz + 3.32);
      var aRow = ay * 65;
      for (var ax = 0; ax <= 64; ax++) {
        var au = ax * 0.015625;
        var eU = au < 0.085 ? smoothstep(au / 0.085) : (au > 0.915 ? smoothstep((1.0 - au) / 0.085) : 1.0);
        var ef = 0.56 + 0.44 * (eU * eV);
        var wx = -5.15 + au * 10.30;
        var d1 = (wx * wx + dz1) * invBowlR2;
        var d2 = ((wx - 0.72) * (wx - 0.72) * 0.56 + dz2) * invHopperR2;
        var d3 = ((wx - 4.30) * (wx - 4.30) * 0.72 + dz3) * invCrateR2;
        var mAO = 1.0 - (d1 < 1.0 ? 0.22 * (1.0 - d1) * (1.0 - d1) : 0.0)
                      - (d2 < 1.0 ? 0.17 * (1.0 - d2) * (1.0 - d2) : 0.0)
                      - (d3 < 1.0 ? 0.20 * (1.0 - d3) * (1.0 - d3) : 0.0);
        ao64[aRow + ax] = ef * (mAO < 0.64 ? 0.64 : mAO);
      }
    }
    for (var hyA = 0; hyA < 512; hyA++) {
      var gyF = hyA * 0.125;
      var gy0 = gyF | 0, gyFrac = gyF - gy0;
      var r0 = gy0 * 65, r1 = (gy0 + 1) * 65, dstR = hyA * 128;
      for (var gx = 0; gx < 128; gx++) {
        var gx0 = gx >> 1;
        var v00 = (gx & 1) ? (0.5 * (ao64[r0 + gx0] + ao64[r0 + gx0 + 1])) : ao64[r0 + gx0];
        var v01 = (gx & 1) ? (0.5 * (ao64[r1 + gx0] + ao64[r1 + gx0 + 1])) : ao64[r1 + gx0];
        aoTable[dstR + gx] = v00 + (v01 - v00) * gyFrac;
      }
    }

    var xPlank = new Int32Array(size);
    var xLu = new Float32Array(size);
    var xDu = new Float32Array(size);
    var xBevelAO = new Float32Array(size);
    var xBevelH = new Float32Array(size);
    var xAspectV = new Float32Array(size);
    var xPoreX = new Int32Array(size);

    for (var x = 0; x < size; x++) {
      var u = (x + 0.5) * inv;
      var pIdx = 7;
      for (var pe = 0; pe < 8; pe++) {
        if (u >= PLANK_EDGES[pe] && u < PLANK_EDGES[pe + 1]) { pIdx = pe; break; }
      }
      var eL = PLANK_EDGES[pIdx], eR = PLANK_EDGES[pIdx + 1], pw = eR - eL;
      var lu = (u - eL) / pw;
      var distL = pIdx > 0 ? (u - eL) : 1.0;
      var distR = pIdx < 7 ? (eR - u) : 1.0;
      var du = distL < distR ? distL : distR;
      xPlank[x] = pIdx;
      xLu[x] = lu;
      xDu[x] = du;
      if (du >= 0.0015 && du < 0.0052) {
        var bt = (du - 0.0015) / 0.0037;
        var bs = bt * bt * (3.0 - 2.0 * bt);
        xBevelAO[x] = 0.80 + 0.20 * bs;
        xBevelH[x] = 0.24 + 0.76 * bs;
      } else {
        xBevelAO[x] = 1.0;
        xBevelH[x] = 1.0;
      }
      xAspectV[x] = 8.20 / (pw * 10.30);
      xPoreX[x] = ((lu * 780.0 * (0.85 + 0.2 * freqUArr[pIdx]) + offXArr[pIdx]) | 0) & N_MASK;
    }

    var pBow = new Float32Array(8);
    var nyMPlank = new Int32Array(8);
    var nySPlank = new Int32Array(8);
    var poreY0Plank = new Int32Array(8);
    var poreY1Plank = new Int32Array(8);
    var vShiftPlank = new Float32Array(8);
    var uShiftPlank = new Float32Array(8);

    fillWalnutPlankPixels({
      inv: inv, crossJointV: crossJointV, freqVArr: freqVArr, offYArr: offYArr,
      pBow: pBow, nyMPlank: nyMPlank, nySPlank: nySPlank, poreY0Plank: poreY0Plank, poreY1Plank: poreY1Plank,
      vShiftPlank: vShiftPlank, uShiftPlank: uShiftPlank, xPlank: xPlank, aoTable: aoTable,
      xLu: xLu, xAspectV: xAspectV, knotP: knotP, knotKV: knotKV, knotKU: knotKU, knotRK: knotRK,
      freqUArr: freqUArr, offXArr: offXArr, macro: macro, mid: mid, fine: fine,
      d0Arr: d0Arr, tiltVArr: tiltVArr, uCenterArr: uCenterArr, woodToneLUT: woodToneLUT, woodPhaseLUT: woodPhaseLUT,
      toneMulR: toneMulR, toneMulG: toneMulG, toneMulB: toneMulB,
      xDu: xDu, xBevelAO: xBevelAO, xBevelH: xBevelH, xPoreX: xPoreX, u32A: u32A, u32R: u32R, hField: hField
    });
    stampButterflyChigiriInlays(u32A, u32R, hField, aoTable, xBevelAO, xBevelH, fine, PLANK_EDGES);
    return finishBuffers(THREE, buf, 1, 1, true, 1.85);
  }

  function fillWalnutPlankPixels(w) {
    var inv = w.inv, crossJointV = w.crossJointV, freqVArr = w.freqVArr, offYArr = w.offYArr;
    var pBow = w.pBow, nyMPlank = w.nyMPlank, nySPlank = w.nySPlank, poreY0Plank = w.poreY0Plank, poreY1Plank = w.poreY1Plank;
    var vShiftPlank = w.vShiftPlank, uShiftPlank = w.uShiftPlank, xPlank = w.xPlank, aoTable = w.aoTable;
    var xLu = w.xLu, xAspectV = w.xAspectV, knotP = w.knotP, knotKV = w.knotKV, knotKU = w.knotKU, knotRK = w.knotRK;
    var freqUArr = w.freqUArr, offXArr = w.offXArr, macro = w.macro, mid = w.mid, fine = w.fine;
    var d0Arr = w.d0Arr, tiltVArr = w.tiltVArr, uCenterArr = w.uCenterArr, woodToneLUT = w.woodToneLUT, woodPhaseLUT = w.woodPhaseLUT;
    var toneMulR = w.toneMulR, toneMulG = w.toneMulG, toneMulB = w.toneMulB;
    var xDu = w.xDu, xBevelAO = w.xBevelAO, xBevelH = w.xBevelH, xPoreX = w.xPoreX, u32A = w.u32A, u32R = w.u32R, hField = w.hField;
    var poreY2Plank = new Int32Array(8);
    var poreY3Plank = new Int32Array(8);

    for (var qy = 0; qy < 256; qy++) {
      var y0 = qy << 2;
      var vMid = (y0 + 2.0) * inv;
      var aoRowOff = (qy << 1) * 128;

      for (var sp = 0; sp < 8; sp++) {
        var jvS = crossJointV[sp];
        var vs = (jvS > 0.0 && vMid > jvS) ? 0.37 : 0.0;
        vShiftPlank[sp] = vs;
        uShiftPlank[sp] = (jvS > 0.0 && vMid > jvS) ? 0.19 : 0.0;
        var fV = freqVArr[sp], oy = offYArr[sp], vEff = vMid + vs;
        pBow[sp] = Math.sin(vEff * 4.1 + sp * 1.7) * 0.06;
        nyMPlank[sp] = ((vEff * 340.0 * fV + oy) | 0) & N_MASK;
        nySPlank[sp] = ((vEff * 180.0 * fV + oy + 113) | 0) & N_MASK;
        var pScale = 65.0 * (0.85 + 0.2 * fV);
        poreY0Plank[sp] = ((((y0 + 0.5) * inv + vs) * pScale + oy) | 0) & N_MASK;
        poreY1Plank[sp] = ((((y0 + 1.5) * inv + vs) * pScale + oy) | 0) & N_MASK;
        poreY2Plank[sp] = ((((y0 + 2.5) * inv + vs) * pScale + oy) | 0) & N_MASK;
        poreY3Plank[sp] = ((((y0 + 3.5) * inv + vs) * pScale + oy) | 0) & N_MASK;
      }

      var pRow0 = y0 << 10;
      var pRow1 = (y0 + 1) << 10;
      var pRow2 = (y0 + 2) << 10;
      var pRow3 = (y0 + 3) << 10;
      var checkKnotsRow = (vMid > 0.14 && vMid < 0.86);

      for (var hx = 0; hx < 512; hx++) {
        var x0 = hx << 1;
        var pi = xPlank[x0];
        var baseAO = aoTable[aoRowOff + (hx >> 2)];
        var lu = xLu[x0];

        var knotCore = 0.0;
        var knotCrack = 0.0;
        if (checkKnotsRow && (pi === 0 || pi === 3 || pi === 6)) {
          var asp = xAspectV[x0];
          for (var ki = 0; ki < 4; ki++) {
            if (knotP[ki] !== pi) continue;
            var dkv = (vMid - knotKV[ki]) * asp;
            if (dkv > -0.40 && dkv < 0.40) {
              var dku = lu - knotKU[ki];
              var dkSq = dku * dku + dkv * dkv;
              if (dkSq < 0.16) {
                var dk = Math.sqrt(dkSq);
                var rk = knotRK[ki];
                lu += dku * ((rk * rk) / (dkSq + 0.0018)) * Math.exp(-dk * 5.555);
                if (dk < rk * 1.18) {
                  var knNorm = dk / rk;
                  if (knNorm < 1.0) {
                    var kc = 1.0 - smoothstep(knNorm > 0.35 ? (knNorm - 0.35) * 1.538 : 0.0);
                    if (kc > knotCore) knotCore = kc;
                    var cw = Math.abs(Math.sin(knNorm * 9.5 + Math.atan2(dkv, dku) * 2.0));
                    if (cw < 0.16 && knNorm > 0.25) knotCrack = (0.16 - cw) * 4.5;
                  } else {
                    var halo = (1.0 - (knNorm - 1.0) * 5.555) * 0.28;
                    if (halo > knotCore) knotCore = halo;
                  }
                }
              }
            }
          }
        }

        var fU = freqUArr[pi], ox = offXArr[pi];
        var nxM = ((lu * 190.0 * fU + ox) | 0) & N_MASK;
        var nxS = ((lu * 320.0 * fU + ox + 67) | 0) & N_MASK;
        var mWarp = macro[(nyMPlank[pi] << N_SHIFT) | nxM] - 0.5;
        var sWarp = mid[(nySPlank[pi] << N_SHIFT) | nxS] - 0.5;

        var uDiff = (lu + uShiftPlank[pi] - uCenterArr[pi]) * 1.75;
        var depthCoord = d0Arr[pi] + (vMid + vShiftPlank[pi]) * tiltVArr[pi] + pBow[pi] * 0.45 + mWarp * 0.08;
        var cylR = Math.sqrt(uDiff * uDiff + depthCoord * depthCoord) + mWarp * 0.085 + sWarp * 0.028;
        if (cylR < 0) cylR = 0;

        var lutPos = cylR * 235.0;
        var lutIdx = lutPos | 0;
        var wt0 = woodToneLUT[lutIdx & WOOD_LUT_MASK];
        var wt1 = woodToneLUT[(lutIdx + 1) & WOOD_LUT_MASK];
        var woodTone = wt0 + (wt1 - wt0) * (lutPos - lutIdx);
        var earlyBias = woodPhaseLUT[lutIdx & WOOD_LUT_MASK] < 0.55 ? 0.235 : 0.175;

        var sapMask = 0.0;
        if (pi === 2) {
          var sEdge2 = 0.18 + mWarp * 0.045;
          if (xLu[x0] < sEdge2) sapMask = 1.0 - smoothstep(xLu[x0] / sEdge2);
        } else if (pi === 5) {
          var dR5 = 1.0 - xLu[x0];
          var sEdge5 = 0.18 - mWarp * 0.045;
          if (dR5 < sEdge5) sapMask = 1.0 - smoothstep(dR5 / sEdge5);
        }

        var baseGrain = woodTone * 0.86 + (sWarp + 0.5) * 0.12;
        var tmR = toneMulR[pi], tmG = toneMulG[pi], tmB = toneMulB[pi];
        var cBaseR = (32.0 + 54.0 * sapMask) * tmR;
        var cBaseG = (17.0 + 39.0 * sapMask) * tmG;
        var cBaseB = (9.0  + 23.0 * sapMask) * tmB;
        var cSlopeR = (100.0 - 22.0 * sapMask) * tmR;
        var cSlopeG = (65.0  - 3.0  * sapMask) * tmG;
        var cSlopeB = (37.0  + 3.0  * sapMask) * tmB;
        if (knotCore > 0.001) {
          var kDark = Math.min(1.0, knotCore + knotCrack * 0.35);
          var invK = 1.0 - kDark;
          cBaseR = cBaseR * invK + 24.0 * kDark; cSlopeR *= invK;
          cBaseG = cBaseG * invK + 13.0 * kDark; cSlopeG *= invK;
          cBaseB = cBaseB * invK + 7.0  * kDark; cSlopeB *= invK;
        }
        var hBaseBlk = 0.60 + woodTone * 0.14 - knotCrack * 0.28 - knotCore * 0.08;
        var baseRgh = 0.26 + (1.0 - woodTone) * 0.10 + sapMask * 0.03;
        var rghSpan = 0.80 - baseRgh;
        var py0 = poreY0Plank[pi] << N_SHIFT;
        var py1 = poreY1Plank[pi] << N_SHIFT;
        var py2 = poreY2Plank[pi] << N_SHIFT;
        var py3 = poreY3Plank[pi] << N_SHIFT;

        for (var dx = 0; dx < 2; dx++) {
          var xCur = x0 + dx;
          var duC = xDu[xCur];
          var p0 = pRow0 + xCur, p1 = pRow1 + xCur, p2 = pRow2 + xCur, p3 = pRow3 + xCur;
          if (duC < 0.0015) {
            var gtC = duC * 666.666;
            var colSC = -16777216 | ((((6 + 3 * gtC) * baseAO) | 0) << 16) | ((((11 + 6 * gtC) * baseAO) | 0) << 8) | (((20 + 12 * gtC) * baseAO) | 0);
            var rghSC = -16777216 | (222 * 65793);
            var hSC = 0.06 + 0.16 * gtC;
            u32A[p0] = u32A[p1] = u32A[p2] = u32A[p3] = colSC;
            u32R[p0] = u32R[p1] = u32R[p2] = u32R[p3] = rghSC;
            hField[p0] = hField[p1] = hField[p2] = hField[p3] = hSC;
          } else {
            var totAO = baseAO * xBevelAO[xCur];
            var bevH = xBevelH[xCur];
            var pxC = xPoreX[xCur];

            var pvA = fine[py0 | pxC];
            var vsA = pvA < earlyBias ? ((earlyBias - pvA) * 4.2) : 0.0; if (vsA > 1.0) vsA = 1.0;
            var gmA = baseGrain - vsA * 0.26; if (gmA < 0.0) gmA = 0.0; else if (gmA > 1.0) gmA = 1.0;
            var crA = ((cBaseR + cSlopeR * gmA) * totAO) | 0; if (crA > 255) crA = 255;
            var cgA = ((cBaseG + cSlopeG * gmA) * totAO) | 0; if (cgA > 255) cgA = 255;
            var cbA = ((cBaseB + cSlopeB * gmA) * totAO) | 0; if (cbA > 255) cbA = 255;
            var hvA = (hBaseBlk - vsA * 0.38) * bevH; if (hvA < 0.0) hvA = 0.0; else if (hvA > 1.0) hvA = 1.0;
            var rgA = baseRgh + rghSpan * vsA; if (knotCore > 0.2 && rgA < 0.52) rgA = 0.52;
            var colA = -16777216 | (cbA << 16) | (cgA << 8) | crA;
            var rghA = -16777216 | (((rgA * 255.0) | 0) * 65793);
            u32A[p0] = colA; u32R[p0] = rghA; hField[p0] = hvA;

            var pvB = fine[py1 | pxC];
            if (pvB === pvA) {
              u32A[p1] = colA; u32R[p1] = rghA; hField[p1] = hvA;
            } else {
              var vsB = pvB < earlyBias ? ((earlyBias - pvB) * 4.2) : 0.0; if (vsB > 1.0) vsB = 1.0;
              var gmB = baseGrain - vsB * 0.26; if (gmB < 0.0) gmB = 0.0; else if (gmB > 1.0) gmB = 1.0;
              var crB = ((cBaseR + cSlopeR * gmB) * totAO) | 0; if (crB > 255) crB = 255;
              var cgB = ((cBaseG + cSlopeG * gmB) * totAO) | 0; if (cgB > 255) cgB = 255;
              var cbB = ((cBaseB + cSlopeB * gmB) * totAO) | 0; if (cbB > 255) cbB = 255;
              var hvB = (hBaseBlk - vsB * 0.38) * bevH; if (hvB < 0.0) hvB = 0.0; else if (hvB > 1.0) hvB = 1.0;
              var rgB = baseRgh + rghSpan * vsB; if (knotCore > 0.2 && rgB < 0.52) rgB = 0.52;
              u32A[p1] = -16777216 | (cbB << 16) | (cgB << 8) | crB;
              u32R[p1] = -16777216 | (((rgB * 255.0) | 0) * 65793);
              hField[p1] = hvB;
            }

            var pvC = fine[py2 | pxC];
            if (pvC === pvA) {
              u32A[p2] = colA; u32R[p2] = rghA; hField[p2] = hvA;
            } else {
              var vsC = pvC < earlyBias ? ((earlyBias - pvC) * 4.2) : 0.0; if (vsC > 1.0) vsC = 1.0;
              var gmC = baseGrain - vsC * 0.26; if (gmC < 0.0) gmC = 0.0; else if (gmC > 1.0) gmC = 1.0;
              var crC = ((cBaseR + cSlopeR * gmC) * totAO) | 0; if (crC > 255) crC = 255;
              var cgC = ((cBaseG + cSlopeG * gmC) * totAO) | 0; if (cgC > 255) cgC = 255;
              var cbC = ((cBaseB + cSlopeB * gmC) * totAO) | 0; if (cbC > 255) cbC = 255;
              var hvC = (hBaseBlk - vsC * 0.38) * bevH; if (hvC < 0.0) hvC = 0.0; else if (hvC > 1.0) hvC = 1.0;
              var rgC = baseRgh + rghSpan * vsC; if (knotCore > 0.2 && rgC < 0.52) rgC = 0.52;
              u32A[p2] = -16777216 | (cbC << 16) | (cgC << 8) | crC;
              u32R[p2] = -16777216 | (((rgC * 255.0) | 0) * 65793);
              hField[p2] = hvC;
            }

            var pvD = fine[py3 | pxC];
            if (pvD === pvC) {
              u32A[p3] = u32A[p2]; u32R[p3] = u32R[p2]; hField[p3] = hField[p2];
            } else {
              var vsD = pvD < earlyBias ? ((earlyBias - pvD) * 4.2) : 0.0; if (vsD > 1.0) vsD = 1.0;
              var gmD = baseGrain - vsD * 0.26; if (gmD < 0.0) gmD = 0.0; else if (gmD > 1.0) gmD = 1.0;
              var crD = ((cBaseR + cSlopeR * gmD) * totAO) | 0; if (crD > 255) crD = 255;
              var cgD = ((cBaseG + cSlopeG * gmD) * totAO) | 0; if (cgD > 255) cgD = 255;
              var cbD = ((cBaseB + cSlopeB * gmD) * totAO) | 0; if (cbD > 255) cbD = 255;
              var hvD = (hBaseBlk - vsD * 0.38) * bevH; if (hvD < 0.0) hvD = 0.0; else if (hvD > 1.0) hvD = 1.0;
              var rgD = baseRgh + rghSpan * vsD; if (knotCore > 0.2 && rgD < 0.52) rgD = 0.52;
              u32A[p3] = -16777216 | (cbD << 16) | (cgD << 8) | crD;
              u32R[p3] = -16777216 | (((rgD * 255.0) | 0) * 65793);
              hField[p3] = hvD;
            }
          }
        }
      }
    }
  }

  /**
   * 2. 外周框（かまち）無垢材（512×512：ringGrowthLUTによる不等間隔柾目〜追柾目＋異方性導管＋Sobel normalMap）
   */
  function createFrameStraightWoodTextures(THREE) {
    var size = 512;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32R = buf.u32R, hField = buf.heightField;
    var macro = noisePlanes.macro, mid = noisePlanes.mid, fine = noisePlanes.fine;
    var woodToneLUT = noisePlanes.woodToneLUT;
    var inv = 1.0 / size;

    for (var hy = 0; hy < 256; hy++) {
      var y = hy << 1;
      var v0 = y * inv;
      var v1 = (y + 1) * inv;
      var rowW = (y & N_MASK) << N_SHIFT;
      var rowM = ((y * 2 + 61) & N_MASK) << N_SHIFT;
      var rowP0 = ((y * 6 + 17) & N_MASK) << N_SHIFT;
      var rowP1 = (((y + 1) * 6 + 17) & N_MASK) << N_SHIFT;
      var pRow0 = y << 9;
      var pRow1 = pRow0 + 512;

      for (var hx = 0; hx < 256; hx++) {
        var x = hx << 1;
        var warp = (macro[rowW | ((hx >> 1) & N_MASK)] - 0.5) * 0.075;
        var streak = (mid[rowM | ((hx >> 1) & N_MASK)] - 0.5) * 0.028;
        var uTerm = (x * inv) * 0.12 + warp + streak;
        var wt0 = woodToneLUT[(((0.65 + v0 * 1.25 + uTerm) * 295.0) | 0) & WOOD_LUT_MASK];
        var wt1 = woodToneLUT[(((0.65 + v1 * 1.25 + uTerm) * 295.0) | 0) & WOOD_LUT_MASK];

        var ps0 = fine[rowP0 | (hx & N_MASK)];
        var vs0 = ps0 < 0.20 ? ((0.20 - ps0) * 4.5) : 0.0; if (vs0 > 1.0) vs0 = 1.0;
        var tn0 = wt0 * 0.84 + (streak + 0.05) * 0.9 - vs0 * 0.24;
        if (tn0 < 0.0) tn0 = 0.0; else if (tn0 > 1.0) tn0 = 1.0;
        var col0 = -16777216 | (((7.0 + 23.0 * tn0) | 0) << 16) | (((14.0 + 42.0 * tn0) | 0) << 8) | ((26.0 + 70.0 * tn0) | 0);
        var rgh0 = ((0.24 + (1.0 - wt0) * 0.09 + 0.50 * vs0) * 255.0) | 0; if (rgh0 > 255) rgh0 = 255;
        var rgP0 = -16777216 | (rgh0 * 65793);
        var h0 = 0.62 + wt0 * 0.14 - vs0 * 0.34;

        var ps1 = fine[rowP1 | (hx & N_MASK)];
        var vs1 = ps1 < 0.20 ? ((0.20 - ps1) * 4.5) : 0.0; if (vs1 > 1.0) vs1 = 1.0;
        var tn1 = wt1 * 0.84 + (streak + 0.05) * 0.9 - vs1 * 0.24;
        if (tn1 < 0.0) tn1 = 0.0; else if (tn1 > 1.0) tn1 = 1.0;
        var col1 = -16777216 | (((7.0 + 23.0 * tn1) | 0) << 16) | (((14.0 + 42.0 * tn1) | 0) << 8) | ((26.0 + 70.0 * tn1) | 0);
        var rgh1 = ((0.24 + (1.0 - wt1) * 0.09 + 0.50 * vs1) * 255.0) | 0; if (rgh1 > 255) rgh1 = 255;
        var rgP1 = -16777216 | (rgh1 * 65793);
        var h1 = 0.62 + wt1 * 0.14 - vs1 * 0.34;

        u32A[pRow0 + x] = u32A[pRow0 + x + 1] = col0;
        u32R[pRow0 + x] = u32R[pRow0 + x + 1] = rgP0;
        hField[pRow0 + x] = hField[pRow0 + x + 1] = h0;
        u32A[pRow1 + x] = u32A[pRow1 + x + 1] = col1;
        u32R[pRow1 + x] = u32R[pRow1 + x + 1] = rgP1;
        hField[pRow1 + x] = hField[pRow1 + x + 1] = h1;
      }
    }
    return finishBuffers(THREE, buf, 2, 1, false, 1.65);
  }

  /**
   * 3. 玉の通り道・織りウールフェルト／羅紗インレイ（1024×1024 + Sobel normalMap）
   */
  function createWoolFeltRunwayTextures(THREE) {
    var size = 128;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32R = buf.u32R, hField = buf.heightField;
    var macro = noisePlanes.macro, fine = noisePlanes.fine, sinTab = noisePlanes.sinTab;
    var inv = 1.0 / size;

    var xWeave = new Float32Array(size);
    var xWear = new Float32Array(size);
    var xBorderU = new Float32Array(size);
    for (var x = 0; x < size; x++) {
      var u = x * inv;
      xWeave[x] = Math.sin(u * 240.0 * Math.PI);
      xWear[x] = 1.0 - smoothstep(Math.abs(u - 0.5) / 0.17);
      xBorderU[x] = u < 0.5 ? u : (1.0 - u);
    }

    var p = 0;
    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var wV = Math.sin(v * 310.0 * Math.PI);
      var dBV = (v < 0.5 ? v : (1.0 - v)) * 1.25;
      var rowF = ((y * 5) & N_MASK) << N_SHIFT;
      var rowM = ((y * 2) & N_MASK) << N_SHIFT;

      for (var x2 = 0; x2 < size; x2++, p++) {
        var dBU = xBorderU[x2];
        var dBorder = dBU < dBV ? dBU : dBV;
        if (dBorder > 0.0278 && dBorder < 0.0362) {
          var sc = (dBU < dBV) ? (v * 52.0) : (x2 * inv * 38.0);
          var sf = sc - (sc | 0);
          if (sf > 0.22 && sf < 0.76) {
            var tr = sinTab[(((((sf - 0.22) * 0.9259) * 0.5) * SIN_SIZE) | 0) & SIN_MASK];
            u32A[p] = -16777216 | (((114 + 48 * tr) | 0) << 16) | (((144 + 54 * tr) | 0) << 8) | ((156 + 56 * tr) | 0);
            u32R[p] = -16777216 | (195 * 65793);
            hField[p] = 0.70 + tr * 0.28;
            continue;
          }
        }
        var mottled = macro[rowM | ((x2 + (x2 >> 1)) & N_MASK)] * 0.36;
        var wear = xWear[x2];
        var edgeShade = dBorder < 0.025 ? (0.74 + 10.4 * dBorder) : 1.0;
        var wb = (1.0 + wear * 0.085) * edgeShade;
        var hs = 0.5 + 0.25 * (xWeave[x2] + wV);
        var np = fine[rowF | ((x2 * 4) & N_MASK)];
        var ft = mottled + np * 0.42 + hs * 0.22;
        u32A[p] = -16777216 | ((((40 + 36 * ft) * wb) | 0) << 16) | ((((52 + 44 * ft) * wb) | 0) << 8) | (((36 + 38 * ft) * wb) | 0);
        u32R[p] = -16777216 | (((242 - 36 * wear - hs * 10) | 0) * 65793);
        hField[p] = (0.38 + (np * 0.58 + hs * 0.42) * (0.46 - wear * 0.14)) * edgeShade;
      }
    }
    return finishBuffers(THREE, buf, 1, 1, true, 1.45);
  }

  /**
   * 4. 打撃可動域・サドルレザーパッド（512×512 + Sobel normalMap）
   */
  function createSaddleLeatherPadTextures(THREE) {
    var size = 128;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32R = buf.u32R, hField = buf.heightField;
    var cell = noisePlanes.cellular, macro = noisePlanes.macro, fine = noisePlanes.fine;
    var inv = 1.0 / size;
    var p = 0;

    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var dy = (v - 0.46) / 0.34;
      var dy2 = dy * dy;
      var dV = (v < 0.5 ? v : (1.0 - v)) * 0.7;
      var rowC1 = ((y * 2 + 150) & N_MASK) << N_SHIFT;
      var rowC2 = ((y * 4 + 87) & N_MASK) << N_SHIFT;
      var rowM = ((y + 200) & N_MASK) << N_SHIFT;
      var rowF = ((y * 3) & N_MASK) << N_SHIFT;
      for (var x = 0; x < size; x++, p++) {
        var u = x * inv;
        var dx = (u - 0.5) / 0.38;
        var dSq = dx * dx + dy2;
        var sweepRub = dSq < 1.0 ? (1.0 - dSq) * (1.0 - dSq) : 0.0;

        var dU = u < 0.5 ? u : (1.0 - u);
        var dEdge = dU < dV ? dU : dV;
        var isCrease = (dEdge > 0.032 && dEdge < 0.044);
        var burnish = dEdge < 0.032 ? (0.58 + 0.42 * (dEdge / 0.032)) : 1.0;
        var eb = (isCrease ? 0.72 : 1.0) * burnish;

        var grain = (1.0 - cell[rowC1 | ((x * 3 + 61) & N_MASK)]) * 0.58
          + (1.0 - cell[rowC2 | ((x * 6 + 276) & N_MASK)]) * 0.28
          + fine[rowF | ((x * 3) & N_MASK)] * 0.14;
        var tone = grain * 0.52 + macro[rowM | ((x + 102) & N_MASK)] * 0.32 + sweepRub * 0.22;
        if (tone > 1.0) tone = 1.0;

        u32A[p] = -16777216 | ((((18 + 22 * tone) * eb) | 0) << 16) | ((((36 + 38 * tone) * eb) | 0) << 8) | (((68 + 58 * tone) * eb) | 0);
        u32R[p] = -16777216 | (((160 - 52 * (sweepRub * 0.7 + grain * 0.3)) | 0) * 65793);
        hField[p] = isCrease ? 0.18 : (0.36 + grain * (0.46 - sweepRub * 0.14)) * burnish;
      }
    }
    return finishBuffers(THREE, buf, 1, 1, true, 1.50);
  }

  /**
   * 5. かご置き場・渦巻きい草／コルク編み受け座（512×512 + Sobel normalMap）
   */
  function createCoiledRushPadTextures(THREE) {
    var size = 128;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32R = buf.u32R, hField = buf.heightField;
    var mid = noisePlanes.mid, fine = noisePlanes.fine, sinTab = noisePlanes.sinTab, archTab = noisePlanes.sqrtArchTab;
    var invTwoPi = 1.0 / (Math.PI * 2.0);
    var p = 0;

    var half = 64;
    var rQuad = new Float32Array(half * half);
    var aQuad = new Float32Array(half * half);
    for (var qy = 0; qy < half; qy++) {
      var ady = (qy + 0.5) / half;
      var qRow = qy << 6;
      for (var qx = 0; qx < half; qx++) {
        var adx = (qx + 0.5) / half;
        rQuad[qRow | qx] = Math.sqrt(adx * adx + ady * ady);
        aQuad[qRow | qx] = Math.atan2(ady, adx) * invTwoPi;
      }
    }
    for (var y = 0; y < size; y++) {
      var sy = y >= half ? (y - half) : (half - 1 - y);
      var qRow2 = sy << 7;
      var yNeg = y < half;
      for (var x = 0; x < size; x++, p++) {
        var sx = x >= half ? (x - half) : (half - 1 - x);
        var qIdx = qRow2 | sx;
        var r = rQuad[qIdx];
        var a0 = aQuad[qIdx];
        var normAng = yNeg ? (x < half ? a0 : (0.5 - a0)) : (x < half ? (1.0 - a0) : (0.5 + a0));

        var coilCoord = r * 19.0 + normAng;
        var coilFrac = coilCoord - (coilCoord | 0);
        var coilWave = archTab[(coilFrac * 1023) | 0];

        var spokePhase = normAng * 16.0;
        var spokeFrac = spokePhase - (spokePhase | 0);
        var spokeDist = spokeFrac < 0.5 ? spokeFrac : (1.0 - spokeFrac);
        if (r > 0.10 && r < 0.98 && spokeDist < 0.036 && coilWave > 0.35) {
          var tp = 1.0 - (spokeDist * 27.777);
          u32A[p] = -16777216 | (((34 + 28 * tp) | 0) << 16) | (((56 + 42 * tp) | 0) << 8) | ((74 + 54 * tp) | 0);
          u32R[p] = -16777216 | (220 * 65793);
          hField[p] = 0.68 + tp * 0.28;
          continue;
        }

        var twist = 0.5 + 0.5 * sinTab[(((normAng * 64.0 + coilCoord * 1.43) * SIN_SIZE) | 0) & SIN_MASK];
        var rLut = (((r * 512) | 0) & N_MASK) << N_SHIFT;
        var aLut = ((normAng * 1024) | 0) & N_MASK;
        var creviceAO = (0.42 + 0.58 * coilWave) * (r < 0.72 ? 0.88 : (0.88 + 0.12 * ((r - 0.72) * 3.57)));
        var tone = coilWave * 0.55 + twist * 0.18 + mid[rLut | aLut] * 0.17 + fine[rLut | ((aLut << 1) & N_MASK)] * 0.10;

        u32A[p] = -16777216 | ((((52 + 52 * tone) * creviceAO) | 0) << 16) | ((((82 + 72 * tone) * creviceAO) | 0) << 8) | (((102 + 82 * tone) * creviceAO) | 0);
        u32R[p] = -16777216 | (((202 + (1.0 - coilWave) * 40) | 0) * 65793);
        hField[p] = 0.16 + coilWave * 0.68 + twist * 0.10;
      }
    }
    return finishBuffers(THREE, buf, 1, 1, true, 1.85);
  }

  /**
   * 6a. 赤かご外壁：斜め2/2網代竹編み（Sobel normalMap）
   */
  function buildBasketRedTwill(THREE) {
    var size = 128;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32R = buf.u32R, hField = buf.heightField;
    var fine = noisePlanes.fine, archTab = noisePlanes.sqrtArchTab;
    var inv = 1.0 / size;
    var stripVarsH = new Float32Array(16);
    var stripVarsV = new Float32Array(16);
    for (var s = 0; s < 16; s++) {
      stripVarsH[s] = hash2D(1, s, 32, 733) * 0.15;
      stripVarsV[s] = hash2D(2, s, 32, 733) * 0.15;
    }
    var p = 0;
    for (var y = 0; y < size; y++) {
      var gv = y * inv * 16.0;
      var iv = gv | 0;
      var fv = gv - iv;
      var rowFH = ((y * 5) & N_MASK) << N_SHIFT;
      var rowFV = ((y >> 1) & N_MASK) << N_SHIFT;
      for (var x = 0; x < size; x++, p++) {
        var gu = x * inv * 16.0;
        var iu = gu | 0;
        var fu = gu - iu;
        var phase = (iu - iv + 64) & 3;
        var horizOver = phase < 2;
        if (horizOver ? (fv < 0.065 || fv > 0.935) : (fu < 0.065 || fu > 0.935)) {
          u32A[p] = -16777216 | (18 << 16) | (14 << 8) | 56;
          u32R[p] = -16777216 | (232 * 65793);
          hField[p] = 0.08;
          continue;
        }
        var across = horizOver ? ((fv - 0.065) * 1.1494) : ((fu - 0.065) * 1.1494);
        var arch = archTab[(across * 1023) | 0];

        var underShadow = 1.0;
        if (horizOver) {
          if (phase === 0 && fu < 0.18) underShadow = 0.40 + 3.333 * fu;
          else if (phase === 1 && fu > 0.82) underShadow = 0.40 + 3.333 * (1.0 - fu);
        } else {
          if (phase === 2 && fv > 0.82) underShadow = 0.40 + 3.333 * (1.0 - fv);
          else if (phase === 3 && fv < 0.18) underShadow = 0.40 + 3.333 * fv;
        }

        var bf = horizOver ? fine[rowFH | ((x >> 1) & N_MASK)] : fine[rowFV | ((x * 5) & N_MASK)];
        var sv = horizOver ? stripVarsH[iv & 15] : stripVarsV[iu & 15];
        var lit = (arch * 0.72 + bf * 0.18 + sv) * underShadow;
        if (lit > 1.0) lit = 1.0;

        u32A[p] = -16777216 | (((14 + 44 * lit) | 0) << 16) | (((12 + 40 * lit) | 0) << 8) | ((56 + 174 * lit) | 0);
        u32R[p] = -16777216 | (((220 - 118 * (arch * underShadow)) | 0) * 65793);
        hField[p] = (0.20 + arch * 0.68 + bf * 0.08) * (0.48 + 0.52 * underShadow);
      }
    }
    return finishBuffers(THREE, buf, 3, 2, false, 2.05);
  }

  /**
   * 6b. 青かご外壁：太細交互の横輪積み藍染め柳編み（Sobel normalMap）
   */
  function buildBasketBlueCoiled(THREE) {
    var size = 128;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32R = buf.u32R, hField = buf.heightField;
    var macro = noisePlanes.macro, fine = noisePlanes.fine, sinTab = noisePlanes.sinTab, archTab = noisePlanes.sqrtArchTab;
    var inv = 1.0 / size;
    var p = 0;

    for (var y = 0; y < size; y++) {
      var pairV = y * inv * 12.0;
      var pairIdx = pairV | 0;
      var pf = pairV - pairIdx;
      var isThick = pf < 0.64;
      var rodLocalV = isThick ? (pf / 0.64) : ((pf - 0.64) / 0.36);
      var isGapRow = (rodLocalV < 0.08 || rodLocalV > 0.92);
      var cylProf = isGapRow ? 0 : archTab[((((rodLocalV - 0.08) / 0.84) * 1023) | 0)];
      var rowNum = pairIdx * 2 + (isThick ? 0 : 1);
      var hScale = isThick ? 1.0 : 0.82;
      var rowF = ((y * 5) & N_MASK) << N_SHIFT;
      var rowM = ((y * 2) & N_MASK) << N_SHIFT;

      for (var x = 0; x < size; x++, p++) {
        if (isGapRow) {
          u32A[p] = -16777216 | (64 << 16) | (32 << 8) | 12;
          u32R[p] = -16777216 | (236 * 65793);
          hField[p] = 0.07;
          continue;
        }
        var stakeU = x * inv * 8.0;
        var stakeIdx = stakeU | 0;
        var sf = stakeU - stakeIdx;

        if (!isThick && sf > 0.36 && sf < 0.64 && ((rowNum + stakeIdx) & 1) === 0) {
          var sp = sinTab[(((0.25 - ((sf - 0.5) / 0.14) * 0.25) * SIN_SIZE) | 0) & SIN_MASK];
          u32A[p] = -16777216 | (((82 + 136 * sp) | 0) << 16) | (((44 + 98 * sp) | 0) << 8) | ((16 + 38 * sp) | 0);
          u32R[p] = -16777216 | (176 * 65793);
          hField[p] = 0.56 + sp * 0.38;
          continue;
        }

        var weaveWave = 0.5 + 0.5 * sinTab[((((sf + (rowNum & 1)) * 0.5 + 0.25)) * SIN_SIZE | 0) & SIN_MASK];
        var shade = (cylProf * 0.62 + weaveWave * 0.24 + fine[rowF | (x & N_MASK)] * 0.14) * hScale * (0.88 + 0.22 * macro[rowM | (x & N_MASK)]);
        if (shade > 1.0) shade = 1.0;

        u32A[p] = -16777216 | (((62 + 148 * shade) | 0) << 16) | (((30 + 104 * shade) | 0) << 8) | ((11 + 36 * shade) | 0);
        u32R[p] = -16777216 | (((228 - 68 * (cylProf * weaveWave)) | 0) * 65793);
        hField[p] = 0.16 + (cylProf * 0.60 + weaveWave * 0.20) * hScale;
      }
    }
    return finishBuffers(THREE, buf, 3, 2, false, 2.10);
  }

  /**
   * 6c. 緑かご外壁：3軸六つ目貫通透かし青竹編み（六角透かし窓は alpha = 0 完全透明）
   */
  function buildBasketGreenHex(THREE) {
    var size = 512;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32R = buf.u32R, hField = buf.heightField;
    var fine = noisePlanes.fine, archTab = noisePlanes.sqrtArchTab;
    var inv = 1.0 / size;
    var halfW = 0.162;
    var invTwoHalfW = 1.0 / (2.0 * halfW);
    var p = 0;

    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var pA = v * 12.0;
      var iA = pA | 0;
      var dA = Math.abs((pA - iA) - 0.5);
      var hitA = dA < halfW;
      var rowF = ((y * 3) & N_MASK) << N_SHIFT;

      for (var x = 0; x < size; x++, p++) {
        var u = x * inv;
        var pB = u * 10.0 + v * 6.0;
        var pC = -u * 10.0 + v * 6.0 + 40.0;
        var iB = pB | 0;
        var iC = pC | 0;
        var dB = Math.abs((pB - iB) - 0.5);
        var dC = Math.abs((pC - iC) - 0.5);
        var hitB = dB < halfW;
        var hitC = dC < halfW;

        if (!hitA && !hitB && !hitC) {
          u32A[p] = 0;
          u32R[p] = -16777216 | (240 * 65793);
          hField[p] = 0.0;
          continue;
        }

        var topAxis = 0;
        var underCast = 1.0;
        if (hitA && hitB) { topAxis = ((iA + iB) & 1) === 0 ? 0 : 1; underCast = 0.90; }
        else if (hitB && hitC) { topAxis = ((iB + iC) & 1) === 0 ? 1 : 2; underCast = 0.90; }
        else if (hitC && hitA) { topAxis = ((iC + iA) & 1) === 0 ? 2 : 0; underCast = 0.90; }
        else if (hitA) topAxis = 0;
        else if (hitB) topAxis = 1;
        else topAxis = 2;

        var dc = topAxis === 0 ? dA : (topAxis === 1 ? dB : dC);
        if (topAxis === 0 && ((dB < 0.25 && ((iA + iB) & 1) !== 0) || (dC < 0.25 && ((iC + iA) & 1) === 0))) underCast = 0.58;
        else if (topAxis === 1 && ((dA < 0.25 && ((iA + iB) & 1) === 0) || (dC < 0.25 && ((iB + iC) & 1) !== 0))) underCast = 0.58;
        else if (topAxis === 2 && ((dB < 0.25 && ((iB + iC) & 1) === 0) || (dA < 0.25 && ((iC + iA) & 1) !== 0))) underCast = 0.58;

        var stripArch = archTab[((0.5 - dc * invTwoHalfW) * 1023) | 0];
        var fib = fine[rowF | ((x * 3 + topAxis * 150) & N_MASK)];
        var lit2 = (stripArch * 0.78 + fib * 0.22) * underCast;
        if (lit2 > 1.0) lit2 = 1.0;

        u32A[p] = -16777216 | (((42 + 44 * lit2) | 0) << 16) | (((108 + 74 * lit2) | 0) << 8) | ((36 + 42 * lit2) | 0);
        u32R[p] = -16777216 | (((196 - 88 * (stripArch * underCast)) | 0) * 65793);
        hField[p] = 0.28 + stripArch * 0.66 * underCast + fib * 0.05;
      }
    }
    return finishBuffers(THREE, buf, 3, 2, false, 2.15);
  }

  function buildNaturalRattan(THREE) {
    var size = 128;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32R = buf.u32R, hField = buf.heightField;
    var fine = noisePlanes.fine, sinTab = noisePlanes.sinTab;
    var inv = 1.0 / size;
    var p = 0;

    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var cane = 0.5 + 0.5 * sinTab[((v * 20.0 * SIN_SIZE) | 0) & SIN_MASK];
      var rowF = ((y * 4) & N_MASK) << N_SHIFT;
      for (var x = 0; x < size; x++, p++) {
        var twist = 0.5 + 0.5 * sinTab[(((x * inv * 18.0 + v * 9.0) * SIN_SIZE) | 0) & SIN_MASK];
        var fib = fine[rowF | ((x * 2) & N_MASK)];
        var sh = twist * 0.45 + cane * 0.38 + fib * 0.17;
        u32A[p] = -16777216 | (((48 + 78 * sh) | 0) << 16) | (((84 + 104 * sh) | 0) << 8) | ((112 + 114 * sh) | 0);
        u32R[p] = -16777216 | (((210 - 68 * sh) | 0) * 65793);
        hField[p] = 0.24 + sh * 0.68;
      }
    }
    return finishBuffers(THREE, buf, 3, 2, false, 1.75);
  }

  function createDistinctBasketTextures(THREE, styleType) {
    if (styleType === 'red_twill') return buildBasketRedTwill(THREE);
    if (styleType === 'blue_coiled') return buildBasketBlueCoiled(THREE);
    if (styleType === 'green_hex') return buildBasketGreenHex(THREE);
    return buildNaturalRattan(THREE);
  }

  /**
   * 6e. 【新設】明るい天然白竹／皮剥き柳の網代クッション内底テクスチャ（512×512, Sobel strength: 1.8）
   */
  function createNaturalBambooCushionTextures(THREE) {
    var size = 512;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32R = buf.u32R, hField = buf.heightField;
    var fine = noisePlanes.fine, mid = noisePlanes.mid, archTab = noisePlanes.sqrtArchTab;
    var inv = 1.0 / size;

    var stripToneH = new Float32Array(32);
    var stripToneV = new Float32Array(32);
    for (var i = 0; i < 32; i++) {
      stripToneH[i] = (hash2D(i, 3, 32, 1907) - 0.5) * 0.10;
      stripToneV[i] = (hash2D(i, 9, 32, 1907) - 0.5) * 0.10;
    }

    var p = 0;
    for (var y = 0; y < size; y++) {
      var v = (y + 0.5) * inv;
      var dv2 = (v - 0.5) * (v - 0.5);
      var gv = v * 20.0;
      var iv = gv | 0;
      var fv = gv - iv;
      var rowFH = ((y * 6) & N_MASK) << N_SHIFT;
      var rowFV = ((y * 2) & N_MASK) << N_SHIFT;

      for (var x = 0; x < size; x++, p++) {
        var u = (x + 0.5) * inv;
        var du = u - 0.5;
        // smoothstep(r / 0.52) は r^2 / 0.2704 で高速近似可能（1.0 -> 0.74 穏やかな皿状キャビティAO）
        var r2Norm = (du * du + dv2) * 3.698;
        if (r2Norm > 1.0) r2Norm = 1.0;
        var cavityAO = 1.0 - 0.26 * r2Norm;

        var gu = u * 20.0;
        var iu = gu | 0;
        var fu = gu - iu;
        var phase = (iu - iv + 64) & 3;
        var horizOver = phase < 2;

        if (horizOver ? (fv < 0.055 || fv > 0.945) : (fu < 0.055 || fu > 0.945)) {
          u32A[p] = -16777216 | (((62 * cavityAO) | 0) << 16) | (((96 * cavityAO) | 0) << 8) | ((122 * cavityAO) | 0);
          u32R[p] = -16777216 | (217 * 65793);
          hField[p] = 0.14;
          continue;
        }

        var across = horizOver ? ((fv - 0.055) * 1.1235) : ((fu - 0.055) * 1.1235);
        var arch = archTab[(across * 1023) | 0];

        var crossDip = 1.0;
        if (horizOver) {
          if (phase === 0 && fu < 0.18) crossDip = 0.68 + 1.777 * fu;
          else if (phase === 1 && fu > 0.82) crossDip = 0.68 + 1.777 * (1.0 - fu);
        } else {
          if (phase === 2 && fv > 0.82) crossDip = 0.68 + 1.777 * (1.0 - fv);
          else if (phase === 3 && fv < 0.18) crossDip = 0.68 + 1.777 * fv;
        }

        var fib = horizOver
          ? fine[rowFV | ((x >> 1) & N_MASK)] * 0.65 + mid[rowFV | (x & N_MASK)] * 0.35
          : fine[rowFH | ((x * 5) & N_MASK)] * 0.65 + mid[rowFH | ((x * 2) & N_MASK)] * 0.35;
        var stripShift = horizOver ? stripToneH[iv & 31] : stripToneV[iu & 31];

        var shade = (0.32 + arch * 0.56 + fib * 0.16 + stripShift) * crossDip;
        if (shade < 0.0) shade = 0.0; else if (shade > 1.0) shade = 1.0;

        var rCol = ((128.0 + 92.0 * shade) * cavityAO) | 0;
        var gCol = ((100.0 + 90.0 * shade) * cavityAO) | 0;
        var bCol = ((65.0  + 75.0 * shade) * cavityAO) | 0;

        u32A[p] = -16777216 | (bCol << 16) | (gCol << 8) | rCol;
        var rghB = ((0.76 - 0.34 * arch * crossDip) * 255.0) | 0;
        u32R[p] = -16777216 | (rghB * 65793);
        hField[p] = (0.26 + arch * 0.64 + fib * 0.08) * crossDip;
      }
    }
    return finishBuffers(THREE, buf, 1, 1, true, 1.80);
  }

  /**
   * 6f. 【新設】緑かご内側用の明るい生成り亜麻布（ナチュラルヘンプ）テクスチャ（512×512）
   */
  function createNaturalHempLinerTextures(THREE) {
    var size = 512;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32R = buf.u32R, hField = buf.heightField;
    var fine = noisePlanes.fine, mid = noisePlanes.mid, sinTab = noisePlanes.sinTab;
    var inv = 1.0 / size;
    var p = 0;

    var wuTab = new Float32Array(size);
    var slubUTab = new Float32Array(size);
    var slubBaseRow = (131 & N_MASK) << N_SHIFT;
    for (var xh = 0; xh < size; xh++) {
      wuTab[xh] = 0.5 + 0.5 * sinTab[(((xh * inv) * 76.0 * SIN_SIZE) | 0) & SIN_MASK];
      slubUTab[xh] = mid[slubBaseRow | ((xh * 2) & N_MASK)];
    }

    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var wv = 0.5 + 0.5 * sinTab[((v * 76.0 * SIN_SIZE) | 0) & SIN_MASK];
      var slubV = mid[(((y * 2) & N_MASK) << N_SHIFT) | 73];
      var isHerbBand = (v > 0.78 && v < 0.85) || (v > 0.88 && v < 0.91);
      var rowF = ((y * 3) & N_MASK) << N_SHIFT;

      for (var x = 0; x < size; x++, p++) {
        var wu = wuTab[x];
        var slubU = slubUTab[x];
        var fn = fine[rowF | ((x * 3) & N_MASK)];
        var weave = wu * 0.40 + wv * 0.40 + fn * 0.14 + (slubU + slubV - 1.0) * 0.10;
        if (weave < 0.0) weave = 0.0; else if (weave > 1.0) weave = 1.0;

        var rCol = 148.0 + 62.0 * weave;
        var gCol = 136.0 + 60.0 * weave;
        var bCol = 110.0 + 56.0 * weave;

        if (isHerbBand) {
          rCol += ((126.0 + 38.0 * weave) - rCol) * 0.62;
          gCol += ((162.0 + 42.0 * weave) - gCol) * 0.62;
          bCol += ((102.0 + 32.0 * weave) - bCol) * 0.62;
        }

        u32A[p] = -16777216 | ((bCol | 0) << 16) | ((gCol | 0) << 8) | (rCol | 0);
        u32R[p] = -16777216 | (((214 + (1.0 - weave) * 28) | 0) * 65793);
        hField[p] = 0.28 + weave * 0.58;
      }
    }
    return finishBuffers(THREE, buf, 3, 1, false, 1.45);
  }

  /**
   * 7. 砂岩切石ブロックテクスチャ（512×512 + Sobel normalMap）
   */
  function createCutSandstoneBlockTextures(THREE) {
    var size = 128;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32R = buf.u32R, hField = buf.heightField;
    var macro = noisePlanes.macro, mid = noisePlanes.mid, fine = noisePlanes.fine, cell = noisePlanes.cellular, sinTab = noisePlanes.sinTab;
    var inv = 1.0 / size;
    var p = 0;

    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var mossV = v > 0.72 ? smoothstep((v - 0.72) / 0.28) : 0.0;
      var rowW = (y & N_MASK) << N_SHIFT;
      var rowM = ((y * 2) & N_MASK) << N_SHIFT;
      var rowF = ((y * 3) & N_MASK) << N_SHIFT;
      for (var x = 0; x < size; x++, p++) {
        var warp = macro[rowW | (x & N_MASK)];
        var grain = fine[rowF | ((x * 3) & N_MASK)];
        var md = mid[rowM | ((x * 2) & N_MASK)];
        var facet = cell[rowM | ((x * 2 + 91) & N_MASK)];

        var strata = 0.5 + 0.5 * sinTab[(((v * 4.8 + warp * 1.55) * SIN_SIZE) | 0) & SIN_MASK];
        var chRaw = 0.5 + 0.5 * sinTab[(((x * inv * 28.0 + v * 15.0 + md * 2.6) * SIN_SIZE) | 0) & SIN_MASK];
        var chisel = chRaw * chRaw;
        var moss = mossV * (warp > 0.30 ? Math.min(1.0, (warp - 0.30) * 2.1) : 0.0) * 0.70;

        var st = strata * 0.26 + md * 0.30 + grain * 0.24 + chisel * 0.10 + facet * 0.10;
        var sr = 86 + 88 * st, sg = 76 + 80 * st, sb = 60 + 66 * st;
        u32A[p] = -16777216
          | (((sb + (44 + grain * 18 - sb) * moss) | 0) << 16)
          | (((sg + (74 + grain * 28 - sg) * moss) | 0) << 8)
          | ((sr + (56 + grain * 24 - sr) * moss) | 0);
        u32R[p] = -16777216 | (((198 + 40 * (1.0 - grain * 0.45 + moss * 0.35)) | 0) * 65793);
        hField[p] = 0.24 + strata * 0.16 + facet * 0.20 + grain * 0.24 + chisel * 0.16;
      }
    }
    return finishBuffers(THREE, buf, 1, 1, false, 1.90);
  }

  /**
   * 8a. 透き漆ろくろ木球（512×512：円筒スライス年輪が35%コントラストで透ける本漆表現）
   */
  function ensureUrushiBase(THREE) {
    if (urushiBaseCache) return urushiBaseCache;
    ensureNoisePlanes();
    var size = 512;
    var count = size * size;
    var depthArr = new Float32Array(count);
    var buf = allocBuffers(size);
    var u32R = buf.u32R, hField = buf.heightField;
    var macro = noisePlanes.macro, mid = noisePlanes.mid, fine = noisePlanes.fine;
    var sinTab = noisePlanes.sinTab, woodToneLUT = noisePlanes.woodToneLUT;
    var inv = 1.0 / size;
    var p = 0;

    var cosThetaTab = new Float32Array(size);
    var sinThetaTab = new Float32Array(size);
    for (var tx = 0; tx < size; tx++) {
      var idxT = (((tx + 0.5) * inv) * SIN_SIZE) | 0;
      sinThetaTab[tx] = sinTab[idxT & SIN_MASK];
      cosThetaTab[tx] = sinTab[(idxT + 512) & SIN_MASK];
    }

    for (var hy = 0; hy < 256; hy++) {
      var y = hy << 1;
      var phiIdx = (((y + 1.0) * inv * 0.5) * SIN_SIZE) | 0;
      var sinPhi = sinTab[phiIdx & SIN_MASK];
      var cosPhi = sinTab[(phiIdx + 512) & SIN_MASK];
      var rowW = (y & N_MASK) << N_SHIFT;
      var rowF = ((y * 2) & N_MASK) << N_SHIFT;
      var pRow0 = y * 512;
      var pRow1 = pRow0 + 512;

      for (var hx = 0; hx < 256; hx++) {
        var x = hx << 1;
        var sx = sinPhi * cosThetaTab[x];
        var sy = cosPhi;
        var sz = sinPhi * sinThetaTab[x];

        var warp = (macro[rowW | (x & N_MASK)] - 0.5) * 0.085;
        var streak = (mid[rowW | ((x * 2 + 77) & N_MASK)] - 0.5) * 0.032;
        var fn = fine[rowF | ((x * 2) & N_MASK)];

        var axX = sx + 0.38 + sy * 0.24;
        var axZ = sz * 0.92 - sy * 0.18 + 0.28;
        var cylR = Math.sqrt(axX * axX + axZ * axZ) * 1.18 + warp + streak;
        var lutIdx = ((cylR < 0 ? 0 : cylR) * 255.0) | 0;
        var woodGrain = woodToneLUT[lutIdx & WOOD_LUT_MASK];

        var dv = 0.66 + woodGrain * 0.32 + fn * 0.04;
        var hv = 0.50 + woodGrain * 0.08 + fn * 0.03;
        var rv = -16777216 | (((14 + (1.0 - woodGrain) * 14) | 0) * 65793);
        var p0 = pRow0 + x, p1 = pRow1 + x;
        depthArr[p0] = depthArr[p0 + 1] = depthArr[p1] = depthArr[p1 + 1] = dv;
        hField[p0] = hField[p0 + 1] = hField[p1] = hField[p1 + 1] = hv;
        u32R[p0] = u32R[p0 + 1] = u32R[p1] = u32R[p1 + 1] = rv;
      }
    }
    var baseSet = finishBuffers(THREE, buf, 1, 1, false, 0.45);
    urushiBaseCache = {
      size: size,
      depthArr: depthArr,
      normalMap: baseSet.normalMap,
      roughnessMap: baseSet.roughnessMap
    };
    return urushiBaseCache;
  }

  function createUrushiLacquerTextures(THREE, baseRGB) {
    var base = ensureUrushiBase(THREE);
    var size = base.size;
    var depthArr = base.depthArr;
    var cA = document.createElement('canvas');
    cA.width = cA.height = size;
    var ctxA = cA.getContext('2d');
    var sp = getScratch(size);
    var imgA = sp.imgA;
    var u32A = sp.u32A;

    var br = baseRGB[0], bg = baseRGB[1], bb = baseRGB[2];
    var count = size * size;
    for (var i = 0; i < count; i++) {
      var d = depthArr[i];
      var m1 = d * 0.72 + d * d * 0.32;
      var m2 = d * 0.68 + d * d * 0.36;
      var cr = (br * m1) | 0; if (cr > 255) cr = 255;
      var cg = (bg * m2) | 0; if (cg > 255) cg = 255;
      var cb = (bb * m2) | 0; if (cb > 255) cb = 255;
      u32A[i] = -16777216 | (cb << 16) | (cg << 8) | cr;
    }
    if (sp.fallback) {
      var dA = imgA.data;
      for (var k = 0; k < count; k++) {
        var idx = k << 2;
        var va = u32A[k];
        dA[idx] = va & 255; dA[idx + 1] = (va >> 8) & 255; dA[idx + 2] = (va >> 16) & 255; dA[idx + 3] = 255;
      }
    }
    ctxA.putImageData(imgA, 0, 0);
    var mapTex = new THREE.CanvasTexture(cA);
    mapTex.wrapS = mapTex.wrapT = THREE.RepeatWrapping;
    mapTex.anisotropy = 4;
    applySRGB(THREE, mapTex);
    mapTex.needsUpdate = true;

    return {
      map: mapTex,
      normalMap: base.normalMap,
      roughnessMap: base.roughnessMap
    };
  }

  /**
   * 8b. 琥珀共鳴珠（外側半透明アンバーシェル ＆ 内側黄金クラック・気泡コア）
   */
  function createAmberGemTextures(THREE, isInnerCore) {
    var size = 128;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32R = buf.u32R, hField = buf.heightField;
    var cell = noisePlanes.cellular, macro = noisePlanes.macro, mid = noisePlanes.mid, fine = noisePlanes.fine, sinTab = noisePlanes.sinTab;
    var inv = 1.0 / size;
    var step = isInnerCore ? 2 : 1;
    var p = 0;

    for (var y = 0; y < size; y++) {
      var ny = y * step;
      var latGlow = sinTab[(((y * inv * 0.5) * SIN_SIZE) | 0) & SIN_MASK];
      var rowM = (ny & N_MASK) << N_SHIFT;
      var rowF = ((ny * 2) & N_MASK) << N_SHIFT;
      for (var x = 0; x < size; x++, p++) {
        var nx = x * step;
        var cloud = macro[rowM | (nx & N_MASK)];
        var swirl = mid[rowM | ((nx + 173) & N_MASK)];
        var warpX = (nx + ((cloud * 64) | 0)) & N_MASK;
        var warpY = (ny + ((swirl * 64) | 0)) & N_MASK;
        var c = cell[(warpY << N_SHIFT) | warpX];
        var micro = fine[rowF | ((nx * 2) & N_MASK)];

        var vein = c > 0.68 ? ((c - 0.68) * 3.12) : 0.0;
        vein = vein * vein;
        var bubble = micro > 0.85 ? ((micro - 0.85) * 6.66) : 0.0;
        bubble = bubble * bubble;

        if (isInnerCore) {
          var coreGlow = 0.24 + cloud * 0.28 + vein * 0.72 + bubble * 0.85;
          if (coreGlow > 1.0) coreGlow = 1.0;
          var cg2 = coreGlow * coreGlow;
          u32A[p] = -16777216 | (((10 + 115 * cg2 * coreGlow) | 0) << 16) | (((58 + 178 * cg2) | 0) << 8) | ((138 + 117 * coreGlow) | 0);
          u32R[p] = -16777216 | (((36 + (1.0 - coreGlow) * 64) | 0) * 65793);
          hField[p] = Math.min(1.0, 0.35 + vein * 0.42 + bubble * 0.35);
        } else {
          var bodyDepth = latGlow * 0.50 + cloud * 0.34 + swirl * 0.16;
          var glow = bodyDepth * 0.82 + vein * 0.22 + bubble * 0.20;
          if (glow > 1.0) glow = 1.0;
          var g2 = glow * glow;
          u32A[p] = -16777216 | (((8 + 58 * g2) | 0) << 16) | (((46 + 154 * (glow * 0.6 + g2 * 0.4)) | 0) << 8) | ((116 + 136 * glow) | 0);
          u32R[p] = -16777216 | (((8 + (1.0 - glow) * 10) | 0) * 65793);
          hField[p] = 0.50 + vein * 0.05 + micro * 0.02;
        }
      }
    }
    return finishBuffers(THREE, buf, 1, 1, false, isInnerCore ? 1.45 : 0.35);
  }

  /**
   * 9. 槌目アンティーク真鍮（512×512 + Sobel normalMap）
   */
  function createHammeredBrassTextures(THREE) {
    var size = 128;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32R = buf.u32R, hField = buf.heightField;
    var cell = noisePlanes.cellular, macro = noisePlanes.macro, mid = noisePlanes.mid, fine = noisePlanes.fine;
    var p = 0;

    for (var y = 0; y < size; y++) {
      var rowC1 = (y & N_MASK) << N_SHIFT;
      var rowC2 = (((y + (y >> 1)) + 97) & N_MASK) << N_SHIFT;
      var rowF = (y & N_MASK) << N_SHIFT;
      for (var x = 0; x < size; x++, p++) {
        var h1 = cell[rowC1 | (x & N_MASK)];
        var h2 = cell[rowC2 | (((x + (x >> 1)) + 189) & N_MASK)];
        var cloud = macro[rowF | (x & N_MASK)];
        var sheenVar = mid[rowF | ((x + 83) & N_MASK)];
        var ridge = h1 * 0.62 + h2 * 0.24 + sheenVar * 0.14;

        var pt = (ridge + 0.12) * 1.12;
        if (pt < 0) pt = 0; else if (pt > 1) pt = 1;
        var polished = pt * (1.35 - 0.35 * pt);
        var deepCrevice = ridge < 0.24 ? ((0.24 - ridge) * 3.2) : 0.0;
        var brush = fine[rowF | ((x * 2) & N_MASK)];
        var verd = deepCrevice * (cloud > 0.58 ? ((cloud - 0.58) * 1.6) : 0.0);

        var baseR = 92 + 156 * polished - deepCrevice * 34;
        var baseG = 70 + 140 * polished - deepCrevice * 26;
        var baseB = 28 + 92 * polished - deepCrevice * 10;
        var brFactor = 0.94 + brush * 0.10;

        var cr = ((baseR + (56 - baseR) * verd) * brFactor) | 0; if (cr < 0) cr = 0; else if (cr > 255) cr = 255;
        var cg = ((baseG + (88 - baseG) * verd) * brFactor) | 0; if (cg < 0) cg = 0; else if (cg > 255) cg = 255;
        var cb = ((baseB + (68 - baseB) * verd) * brFactor) | 0; if (cb < 0) cb = 0; else if (cb > 255) cb = 255;

        u32A[p] = -16777216 | (cb << 16) | (cg << 8) | cr;
        var rgh = (144 - 108 * polished + deepCrevice * 32) | 0;
        if (rgh < 8) rgh = 8; else if (rgh > 255) rgh = 255;
        u32R[p] = -16777216 | (rgh * 65793);
        hField[p] = 0.18 + ridge * 0.72 + brush * 0.06;
      }
    }
    return finishBuffers(THREE, buf, 2, 2, false, 1.95);
  }

  function createBambooRubberRodTextures(THREE) {
    var size = 128;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32R = buf.u32R, hField = buf.heightField;
    var macro = noisePlanes.macro, fine = noisePlanes.fine, sinTab = noisePlanes.sinTab;
    var inv = 1.0 / size;
    var p = 0;

    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var rowF = ((y * 4) & N_MASK) << N_SHIFT;
      var rowM = (y & N_MASK) << N_SHIFT;
      for (var x = 0; x < size; x++, p++) {
        var u = x * inv;
        var du = Math.abs(u - 0.5);
        if (du < 0.165) {
          var knurl = 0.5 + 0.5 * sinTab[(((u + v) * 23.0 * SIN_SIZE) | 0) & SIN_MASK] * sinTab[(((u - v + 4.0) * 23.0 * SIN_SIZE) | 0) & SIN_MASK];
          var ge = (0.165 - du) < 0.012 ? 0.65 : 1.0;
          u32A[p] = -16777216 | ((((28 + 26 * knurl) * ge) | 0) << 16) | ((((66 + 50 * knurl) * ge) | 0) << 8) | (((142 + 76 * knurl) * ge) | 0);
          u32R[p] = -16777216 | (((146 + (1.0 - knurl) * 62) | 0) * 65793);
          hField[p] = (0.28 + knurl * 0.58) * ge;
        } else if (Math.abs(u - 0.24) < 0.011 || Math.abs(u - 0.76) < 0.011) {
          u32A[p] = -16777216 | (26 << 16) | (54 << 8) | 82;
          u32R[p] = -16777216 | (124 * 65793);
          hField[p] = 0.88;
        } else {
          var fib = fine[rowF | ((x >> 1) & N_MASK)];
          var tone = 0.38 + fib * 0.42 + macro[rowM | (x & N_MASK)] * 0.20;
          u32A[p] = -16777216 | (((46 + 48 * tone) | 0) << 16) | (((102 + 76 * tone) | 0) << 8) | ((140 + 88 * tone) | 0);
          u32R[p] = -16777216 | (((64 + (1.0 - fib) * 54) | 0) * 65793);
          hField[p] = 0.42 + fib * 0.36;
        }
      }
    }
    return finishBuffers(THREE, buf, 1, 1, true, 1.65);
  }

  function createGloveCanvasTextures(THREE) {
    var size = 128;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32R = buf.u32R, hField = buf.heightField;
    var mid = noisePlanes.mid, fine = noisePlanes.fine, sinTab = noisePlanes.sinTab;
    var inv = 1.0 / size;
    var p = 0;

    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var rowM = ((y * 2) & N_MASK) << N_SHIFT;
      var rowF = ((y * 3) & N_MASK) << N_SHIFT;
      for (var x = 0; x < size; x++, p++) {
        var u = x * inv;
        var twill = 0.5 + 0.5 * sinTab[(((u * 52.0 + v * 26.0) * SIN_SIZE) | 0) & SIN_MASK];
        var cross = 0.5 + 0.5 * sinTab[(((u * 26.0 - v * 52.0 + 60.25) * SIN_SIZE) | 0) & SIN_MASK];
        var w = twill * 0.46 + cross * 0.28 + mid[rowM | ((x * 2) & N_MASK)] * 0.16 + fine[rowF | ((x * 3) & N_MASK)] * 0.10;
        u32A[p] = -16777216 | (((118 + 56 * w) | 0) << 16) | (((146 + 58 * w) | 0) << 8) | ((164 + 58 * w) | 0);
        u32R[p] = -16777216 | (((214 + (1.0 - w) * 32) | 0) * 65793);
        hField[p] = 0.30 + w * 0.54;
      }
    }
    return finishBuffers(THREE, buf, 3, 3, false, 1.50);
  }

  function createGloveSuedeTextures(THREE) {
    var size = 128;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32R = buf.u32R, hField = buf.heightField;
    var macro = noisePlanes.macro, mid = noisePlanes.mid, fine = noisePlanes.fine;
    var p = 0;

    for (var y = 0; y < size; y++) {
      var rowF = ((y * 5) & N_MASK) << N_SHIFT;
      var rowM = ((y * 2) & N_MASK) << N_SHIFT;
      var rowW = (y & N_MASK) << N_SHIFT;
      for (var x = 0; x < size; x++, p++) {
        var nap = fine[rowF | ((x * 5) & N_MASK)];
        var t = nap * 0.52 + mid[rowM | ((x * 2) & N_MASK)] * 0.30 + macro[rowW | (x & N_MASK)] * 0.18;
        u32A[p] = -16777216 | (((28 + 18 * t) | 0) << 16) | (((48 + 26 * t) | 0) << 8) | ((78 + 38 * t) | 0);
        u32R[p] = -16777216 | (((176 + (1.0 - nap) * 44) | 0) * 65793);
        hField[p] = 0.34 + nap * 0.48;
      }
    }
    return finishBuffers(THREE, buf, 2, 2, false, 1.40);
  }

  function createMeadowGroundTextures(THREE) {
    var size = 256;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32R = buf.u32R, hField = buf.heightField;
    var macro = noisePlanes.macro, mid = noisePlanes.mid, fine = noisePlanes.fine, cell = noisePlanes.cellular;

    for (var hy = 0; hy < 128; hy++) {
      var y0 = hy << 1;
      var ny = hy << 1;
      var rowW = (ny & N_MASK) << N_SHIFT;
      var rowS = (((ny + hy) + 97) & N_MASK) << N_SHIFT;
      var rowC = ((ny * 4) & N_MASK) << N_SHIFT;
      var rowF0 = ((y0 * 4) & N_MASK) << N_SHIFT;
      var rowF1 = (((y0 + 1) * 4) & N_MASK) << N_SHIFT;
      var pRow0 = y0 * 256;
      var pRow1 = (y0 + 1) * 256;

      for (var hx = 0; hx < 128; hx++) {
        var nx = hx << 1;
        var patch = macro[rowW | (nx & N_MASK)];
        var subPatch = mid[rowS | ((nx + hx + 169) & N_MASK)];
        var cloverCell = cell[rowC | ((nx * 4) & N_MASK)];

        var soilMask = 0.0;
        if (patch < 0.35) {
          var st = (0.35 - patch) * 6.25; if (st > 1.0) st = 1.0;
          soilMask = st * st * (3.0 - 2.0 * st);
        }
        var mossMask = 0.0;
        if (subPatch < 0.52 && soilMask < 0.999) {
          var mt = (0.52 - subPatch) * 4.545; if (mt > 1.0) mt = 1.0;
          mossMask = mt * mt * (3.0 - 2.0 * mt) * (1.0 - soilMask) * 0.82;
        }
        var cloverPatch = 0.0, cloverLeaf = 0.0;
        if (patch > 0.60) {
          var ct = (patch - 0.60) * 4.545; if (ct > 1.0) ct = 1.0;
          cloverPatch = ct * ct * (3.0 - 2.0 * ct);
          if (cloverCell < 0.65) {
            var lt = (0.65 - cloverCell) * 2.857; if (lt > 1.0) lt = 1.0;
            cloverLeaf = cloverPatch * lt * lt * (3.0 - 2.0 * lt) * 0.55;
          }
        }

        var baseR = 54 + 22 * patch, slopeR = 22.0;
        var baseG = 84 + 24 * patch, slopeG = 24.0;
        var baseB = 38.0, slopeB = 20.0;
        if (mossMask > 0.001) {
          baseR += (30 - baseR) * mossMask; slopeR += (16 - slopeR) * mossMask;
          baseG += (52 - baseG) * mossMask; slopeG += (20 - slopeG) * mossMask;
          baseB += (25 - baseB) * mossMask; slopeB += (12 - slopeB) * mossMask;
        }
        if (cloverLeaf > 0.001) {
          var cR = 48 + cloverCell * 24, cG = 94 + cloverCell * 28, cB = 44 + cloverCell * 18;
          baseR += (cR - baseR) * cloverLeaf; slopeR *= (1.0 - cloverLeaf);
          baseG += (cG - baseG) * cloverLeaf; slopeG *= (1.0 - cloverLeaf);
          baseB += (cB - baseB) * cloverLeaf; slopeB *= (1.0 - cloverLeaf);
        }
        if (soilMask > 0.001) {
          baseR += (42 - baseR) * soilMask; slopeR += (22 - slopeR) * soilMask;
          baseG += (31 - baseG) * soilMask; slopeG += (16 - slopeG) * soilMask;
          baseB += (21 - baseB) * soilMask; slopeB += (11 - slopeB) * soilMask;
        }
        var canBlossom = (cloverPatch > 0.55 && cloverCell < 0.24);
        var x0 = hx << 1;

        for (var dy = 0; dy < 2; dy++) {
          var rF = dy === 0 ? rowF0 : rowF1;
          var pBase = (dy === 0 ? pRow0 : pRow1) + x0;
          for (var dx = 0; dx < 2; dx++) {
            var blades = fine[rF | (((x0 + dx) * 4) & N_MASK)];
            var gr = baseR + slopeR * blades;
            var gg = baseG + slopeG * blades;
            var gb = baseB + slopeB * blades;
            if (canBlossom && blades > 0.88) {
              gr += (226 - gr) * 0.68; gg += (228 - gg) * 0.68; gb += (206 - gb) * 0.68;
            }
            var gH = (0.32 + blades * 0.54 + cloverLeaf * 0.14) * (1.0 - soilMask) + (0.18 + blades * 0.22) * soilMask;
            var gRough = (198 + (1.0 - blades) * 40) * (1.0 - soilMask) + 218 * soilMask;
            var p = pBase + dx;
            u32A[p] = -16777216 | ((gb | 0) << 16) | ((gg | 0) << 8) | (gr | 0);
            u32R[p] = -16777216 | ((gRough | 0) * 65793);
            hField[p] = gH > 1.0 ? 1.0 : gH;
          }
        }
      }
    }
    return finishBuffers(THREE, buf, 6, 6, false, 1.75);
  }

  /**
   * 小枝ラスタライザ（RGBA枝葉スプレー3種共通）
   */
  function drawWoodyTwigSegment(u32A, u32R, hField, size, x0, y0, x1, y1, r0, r1, colR, colG, colB) {
    var dx = x1 - x0;
    var dy = y1 - y0;
    var segLen = Math.hypot(dx, dy) || 1.0;
    var steps = Math.max(2, Math.ceil(segLen / Math.max(1.0, Math.min(r0, r1) * 0.75)));
    for (var s = 0; s <= steps; s++) {
      var t = s / steps;
      var cx = x0 + dx * t;
      var cy = y0 + dy * t;
      var rad = r0 + (r1 - r0) * t;
      var rSq = rad * rad;
      var ir = Math.ceil(rad);
      var minY = Math.max(0, (cy - ir) | 0);
      var maxY = Math.min(size - 1, (cy + ir) | 0);
      var minX = Math.max(0, (cx - ir) | 0);
      var maxX = Math.min(size - 1, (cx + ir) | 0);
      for (var py = minY; py <= maxY; py++) {
        var ddy = py - cy;
        var row = py * size;
        for (var px = minX; px <= maxX; px++) {
          var ddx = px - cx;
          var d2 = ddx * ddx + ddy * ddy;
          if (d2 <= rSq) {
            var prof = 1.0 - d2 / (rSq + 0.01);
            var lit = 0.65 + 0.42 * prof;
            var pIdx = row + px;
            u32A[pIdx] = -16777216 | (((colB * lit) | 0) << 16) | (((colG * lit) | 0) << 8) | ((colR * lit) | 0);
            u32R[pIdx] = -16777216 | (218 * 65793);
            hField[pIdx] = 0.25 + prof * 0.30;
          }
        }
      }
    }
  }

  /**
   * 13a. 【新設・高速スタンプ合成】ケヤキ・コナラ広葉樹用 RGBAアルファ抜き枝葉スプレーテクスチャ（512×512）
   * - 下端中央 (256, 490) から分岐する小枝 ＋ 28枚の先細り鋸歯広葉（長さ85〜132px、幅40〜60px）
   * - 1枚の高精細鋸歯広葉テンプレート（128×64）を事前生成してアフィン転写し、5ms未満で豊かな葉脈法線と25〜35%外周抜けを両立
   */
  function createBroadleafSprayTextures(THREE) {
    var size = 512;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32R = buf.u32R, hField = buf.heightField;
    var fine = noisePlanes.fine, sinTab = noisePlanes.sinTab;

    u32A.fill(0);
    u32R.fill(-16777216 | (190 * 65793));
    hField.fill(0.0);

    var twigs = [
      [256, 496, 254, 330, 5.4, 3.6],
      [254, 390, 134, 308, 3.4, 1.8],
      [254, 390, 378, 302, 3.4, 1.8],
      [254, 340, 146, 206, 3.5, 1.8],
      [254, 340, 366, 200, 3.5, 1.8],
      [254, 330, 256, 110, 3.2, 1.4],
      [172, 238, 92,  218, 2.2, 1.2],
      [340, 232, 420, 212, 2.2, 1.2],
      [166, 224, 138, 108, 2.1, 1.1],
      [346, 218, 374, 104, 2.1, 1.1]
    ];
    for (var tw = 0; tw < twigs.length; tw++) {
      var seg = twigs[tw];
      drawWoodyTwigSegment(u32A, u32R, hField, size, seg[0], seg[1], seg[2], seg[3], seg[4], seg[5], 64, 46, 32);
    }

    // 128×64 正規化鋸歯広葉テンプレート（シェード係数・高さレリーフ・アルファマスク）
    var TW = 128, TH = 64;
    var tplMask = new Uint8Array(TW * TH);
    var tplShade = new Float32Array(TW * TH);
    var tplRelief = new Float32Array(TW * TH);
    for (var ty = 0; ty < TH; ty++) {
      var vL = (ty - 31.5) / 31.5; // -1..+1
      var av = vL < 0 ? -vL : vL;
      var tRow = ty * TW;
      for (var tx = 0; tx < TW; tx++) {
        var uL = tx / 127.0; // 0..1
        if (uL < 0.05) {
          if (av < 0.11) {
            tplMask[tRow + tx] = 1;
            tplShade[tRow + tx] = 0.78;
            tplRelief[tRow + tx] = 0.08;
          }
          continue;
        }
        var t = (uL - 0.05) / 0.95;
        var env = Math.sin(Math.pow(t, 0.72) * Math.PI) * (1.06 - 0.22 * t);
        var teeth = (t > 0.10 && t < 0.97) ? (0.068 * Math.sin(t * 14.0 * Math.PI * 2.0)) : 0.0;
        var limit = env + teeth * env;
        if (av > limit) continue;

        var edgeFrac = av / (limit + 0.001);
        var midrib = av < 0.08 ? (1.0 - av * 12.5) : 0.0;
        var vPh = t * 9.0 - av * 2.3;
        var svW = sinTab[(((vPh - (vPh | 0)) * SIN_SIZE) | 0) & SIN_MASK];
        var sideVein = (av > 0.06 && edgeFrac < 0.88 && svW > 0.52) ? (svW - 0.52) * 0.55 : 0.0;
        var arch = 1.0 - edgeFrac * edgeFrac * 0.28;

        tplMask[tRow + tx] = 1;
        tplShade[tRow + tx] = arch + midrib * 0.18 + sideVein * 0.14 + (vL < 0 ? 0.05 : -0.04) + t * 0.08;
        tplRelief[tRow + tx] = arch * 0.16 + midrib * 0.10 + sideVein * 0.06;
      }
    }

    // 28枚の豊かな鋸歯広葉（外周の切れ込みと枝間の空抜け25〜35%を残しつつ密度感のある樹冠スプレーを構成）
    var leaves = [
      // 奥の濃陰葉 (RGB 34..54, 72..98, 32..45)
      { bx: 242, by: 420, ang: -2.48, len: 122, wid: 58, tier: 0 },
      { bx: 268, by: 416, ang: -0.66, len: 122, wid: 58, tier: 0 },
      { bx: 184, by: 348, ang: -2.68, len: 126, wid: 60, tier: 0 },
      { bx: 326, by: 342, ang: -0.46, len: 126, wid: 60, tier: 0 },
      { bx: 246, by: 318, ang: -1.94, len: 130, wid: 62, tier: 0 },
      { bx: 266, by: 314, ang: -1.20, len: 130, wid: 62, tier: 0 },
      { bx: 164, by: 256, ang: -2.18, len: 124, wid: 58, tier: 0 },
      { bx: 348, by: 250, ang: -0.96, len: 124, wid: 58, tier: 0 },
      { bx: 252, by: 232, ang: -1.72, len: 128, wid: 60, tier: 0 },
      // 中間層の新緑葉
      { bx: 152, by: 376, ang: -2.86, len: 112, wid: 52, tier: 1 },
      { bx: 358, by: 370, ang: -0.28, len: 112, wid: 52, tier: 1 },
      { bx: 126, by: 294, ang: -2.74, len: 118, wid: 54, tier: 1 },
      { bx: 386, by: 288, ang: -0.40, len: 118, wid: 54, tier: 1 },
      { bx: 194, by: 286, ang: -1.62, len: 124, wid: 58, tier: 1 },
      { bx: 318, by: 282, ang: -1.52, len: 124, wid: 58, tier: 1 },
      { bx: 132, by: 218, ang: -2.44, len: 116, wid: 54, tier: 1 },
      { bx: 380, by: 212, ang: -0.70, len: 116, wid: 54, tier: 1 },
      { bx: 212, by: 204, ang: -1.96, len: 124, wid: 56, tier: 1 },
      { bx: 300, by: 200, ang: -1.18, len: 124, wid: 56, tier: 1 },
      // 表層の日向若葉 (RGB 108..138, 158..190, 62..78)
      { bx: 102, by: 238, ang: -2.82, len: 102, wid: 48, tier: 2 },
      { bx: 410, by: 232, ang: -0.32, len: 102, wid: 48, tier: 2 },
      { bx: 152, by: 168, ang: -2.12, len: 114, wid: 52, tier: 2 },
      { bx: 360, by: 164, ang: -1.02, len: 114, wid: 52, tier: 2 },
      { bx: 126, by: 146, ang: -2.38, len: 104, wid: 48, tier: 2 },
      { bx: 386, by: 142, ang: -0.76, len: 104, wid: 48, tier: 2 },
      { bx: 224, by: 158, ang: -1.86, len: 118, wid: 52, tier: 2 },
      { bx: 288, by: 154, ang: -1.28, len: 118, wid: 52, tier: 2 },
      { bx: 256, by: 136, ang: -1.57, len: 118, wid: 52, tier: 2 }
    ];

    stampBroadleafBlades(leaves, TW, TH, tplMask, tplShade, tplRelief, fine, size, u32A, u32R, hField);
    return finishBuffers(THREE, buf, 1, 1, true, 1.75);
  }

  function stampBroadleafBlades(leaves, TW, TH, tplMask, tplShade, tplRelief, fine, size, u32A, u32R, hField) {
    for (var li = 0; li < leaves.length; li++) {
      var L = leaves[li];
      var jit = hash2D(li, 7, 64, 5101);
      var ang = L.ang + (jit - 0.5) * 0.14;
      var cosA = Math.cos(ang);
      var sinA = Math.sin(ang);
      var invLen = 127.0 / (L.len * (0.94 + jit * 0.12));
      var invHalfW = 31.5 / (L.wid * 0.5 * (0.94 + jit * 0.12));

      var baseR, baseG, baseB, hBase;
      if (L.tier === 0) {
        baseR = 36 + jit * 16; baseG = 74 + jit * 20; baseB = 33 + jit * 10; hBase = 0.28;
      } else if (L.tier === 1) {
        baseR = 72 + jit * 22; baseG = 124 + jit * 24; baseB = 46 + jit * 12; hBase = 0.52;
      } else {
        baseR = 110 + jit * 26; baseG = 162 + jit * 26; baseB = 62 + jit * 14; hBase = 0.74;
      }

      var lenPx = 127.0 / invLen;
      var hwPx = 31.5 / invHalfW;
      var midX = L.bx + cosA * lenPx * 0.5;
      var midY = L.by + sinA * lenPx * 0.5;
      var extX = Math.ceil(Math.abs(cosA) * lenPx * 0.51 + Math.abs(sinA) * hwPx * 1.04);
      var extY = Math.ceil(Math.abs(sinA) * lenPx * 0.51 + Math.abs(cosA) * hwPx * 1.04);
      var minY = Math.max(0, (midY - extY) | 0);
      var maxY = Math.min(size - 1, (midY + extY) | 0);
      var minX = Math.max(0, (midX - extX) | 0);
      var maxX = Math.min(size - 1, (midX + extX) | 0);

      var stepU = cosA * invLen;
      var stepV = -sinA * invHalfW;
      for (var py = minY; py <= maxY; py++) {
        var dy = py - L.by;
        var row = py * size;
        var fnRow = (py & N_MASK) << N_SHIFT;
        var curU = ((minX - L.bx) * cosA + dy * sinA) * invLen;
        var curV = (-(minX - L.bx) * sinA + dy * cosA) * invHalfW + 31.5;
        for (var px = minX; px <= maxX; px++, curU += stepU, curV += stepV) {
          var txI = curU | 0;
          if (txI < 0 || txI >= TW) continue;
          var tyI = curV | 0;
          if (tyI < 0 || tyI >= TH) continue;
          var tIdx = tyI * TW + txI;
          if (!tplMask[tIdx]) continue;

          var shade = tplShade[tIdx] + (fine[fnRow | (px & N_MASK)] * 0.10 - 0.04);
          var cr = (baseR * shade) | 0; if (cr > 255) cr = 255; else if (cr < 0) cr = 0;
          var cg = (baseG * shade) | 0; if (cg > 255) cg = 255; else if (cg < 0) cg = 0;
          var cb = (baseB * shade) | 0; if (cb > 255) cb = 255; else if (cb < 0) cb = 0;

          var pIdx = row + px;
          u32A[pIdx] = -16777216 | (cb << 16) | (cg << 8) | cr;
          u32R[pIdx] = -16777216 | (146 * 65793);
          var hv = hBase + tplRelief[tIdx];
          hField[pIdx] = hv > 1.0 ? 1.0 : hv;
        }
      }
    }
  }

  /**
   * 13b. 【新設・高速スタンプ合成】川辺のモミジ・カエデ用 RGBAアルファ抜き掌状7裂葉スプレー（512×512）
   * - 128×128 の7裂掌状イロハモミジテンプレートを1回生成し、24枚を回転・濃淡・珊瑚紅差しブレンド転写
   */
  function createMapleSprayTextures(THREE) {
    var size = 512;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32R = buf.u32R, hField = buf.heightField;
    var fine = noisePlanes.fine;

    u32A.fill(0);
    u32R.fill(-16777216 | (186 * 65793));
    hField.fill(0.0);

    var twigs = [
      [256, 494, 240, 360, 4.2, 2.8],
      [240, 360, 272, 242, 2.8, 1.9],
      [272, 242, 248, 118, 1.9, 1.1],
      [240, 360, 128, 266, 2.6, 1.4],
      [128, 266, 98,  160, 1.6, 1.0],
      [272, 242, 388, 232, 2.5, 1.4],
      [388, 232, 412, 146, 1.6, 1.0],
      [246, 396, 144, 364, 2.2, 1.2],
      [246, 396, 368, 358, 2.2, 1.2]
    ];
    for (var tw = 0; tw < twigs.length; tw++) {
      var seg = twigs[tw];
      drawWoodyTwigSegment(u32A, u32R, hField, size, seg[0], seg[1], seg[2], seg[3], seg[4], seg[5], 78, 42, 34);
    }

    // 128×128 掌状7裂モミジ葉テンプレート生成（16,384pxのみなので約1ms）
    var TS = 128;
    var tplMask = new Uint8Array(TS * TS);
    var tplBlush = new Float32Array(TS * TS);
    var tplShade = new Float32Array(TS * TS);
    var tplRelief = new Float32Array(TS * TS);

    for (var ty = 0; ty < TS; ty++) {
      var ly = (ty - 63.5) / 58.0;
      var tRow = ty * TS;
      for (var tx = 0; tx < TS; tx++) {
        var lx = (tx - 63.5) / 58.0;
        var rNorm = Math.hypot(lx, ly);
        if (rNorm > 1.06) continue;
        var aphi = Math.abs(Math.atan2(ly, lx));
        if (aphi > 2.38) continue;

        var lobeCoord = aphi / 0.68;
        var nearestK = Math.min(3, Math.round(lobeCoord));
        var dAng = Math.abs(lobeCoord - nearestK);
        var lobeLen = 1.02 - 0.14 * nearestK;
        var lobeProf = Math.pow(Math.max(0.0, 1.0 - dAng * 1.72), 0.78);
        var serr = rNorm > 0.36 ? 0.045 * Math.sin(rNorm * 22.0 + aphi * 6.0) : 0.0;
        var maxR = (0.28 + 0.74 * lobeProf) * lobeLen + serr;
        if (rNorm > maxR) continue;

        var tipFrac = rNorm / (maxR + 0.001);
        var palmVein = (dAng < 0.09 && rNorm < maxR * 0.92) ? (1.0 - dAng / 0.09) : 0.0;
        var idx = tRow + tx;
        tplMask[idx] = 1;
        tplBlush[idx] = tipFrac > 0.64 ? smoothstep((tipFrac - 0.64) / 0.36) : 0.0;
        tplShade[idx] = 0.88 + (1.0 - tipFrac * 0.22) * 0.15 + palmVein * 0.14;
        tplRelief[idx] = (1.0 - tipFrac * 0.35) * 0.15 + palmVein * 0.09;
      }
    }

    var maples = [
      { cx: 196, cy: 382, ang: -2.42, rad: 74, tier: 0 },
      { cx: 316, cy: 374, ang: -0.72, rad: 74, tier: 0 },
      { cx: 164, cy: 294, ang: -2.56, rad: 78, tier: 0 },
      { cx: 346, cy: 288, ang: -0.58, rad: 78, tier: 0 },
      { cx: 252, cy: 292, ang: -1.68, rad: 82, tier: 0 },
      { cx: 222, cy: 214, ang: -1.92, rad: 78, tier: 0 },
      { cx: 292, cy: 210, ang: -1.22, rad: 78, tier: 0 },
      { cx: 124, cy: 356, ang: -2.88, rad: 68, tier: 1 },
      { cx: 388, cy: 350, ang: -0.26, rad: 68, tier: 1 },
      { cx: 112, cy: 246, ang: -2.32, rad: 74, tier: 1 },
      { cx: 400, cy: 240, ang: -0.82, rad: 74, tier: 1 },
      { cx: 196, cy: 244, ang: -1.84, rad: 80, tier: 1 },
      { cx: 316, cy: 238, ang: -1.30, rad: 80, tier: 1 },
      { cx: 256, cy: 204, ang: -1.54, rad: 82, tier: 1 },
      { cx: 168, cy: 332, ang: -2.02, rad: 70, tier: 1 },
      { cx: 344, cy: 326, ang: -1.12, rad: 70, tier: 1 },
      { cx: 146, cy: 164, ang: -2.08, rad: 74, tier: 2 },
      { cx: 366, cy: 158, ang: -1.06, rad: 74, tier: 2 },
      { cx: 98,  cy: 158, ang: -2.46, rad: 66, tier: 2 },
      { cx: 414, cy: 152, ang: -0.68, rad: 66, tier: 2 },
      { cx: 212, cy: 142, ang: -1.80, rad: 76, tier: 2 },
      { cx: 302, cy: 138, ang: -1.34, rad: 76, tier: 2 },
      { cx: 256, cy: 116, ang: -1.57, rad: 76, tier: 2 }
    ];

    stampMapleBlades(maples, TS, tplMask, tplBlush, tplShade, tplRelief, fine, size, u32A, u32R, hField);
    return finishBuffers(THREE, buf, 1, 1, true, 1.65);
  }

  function stampMapleBlades(maples, TS, tplMask, tplBlush, tplShade, tplRelief, fine, size, u32A, u32R, hField) {
    for (var mi = 0; mi < maples.length; mi++) {
      var M = maples[mi];
      var jit = hash2D(mi, 11, 64, 6203);
      var ang = M.ang + (jit - 0.5) * 0.24;
      var cosA = Math.cos(ang);
      var sinA = Math.sin(ang);
      var R = M.rad * (0.94 + jit * 0.14);
      var scaleToTpl = 58.0 / R;
      var ir = Math.ceil(R * 1.08) + 1;

      var shadeMul = M.tier === 0 ? 0.64 : (M.tier === 1 ? 0.88 : 1.04);
      var hBase = M.tier === 0 ? 0.28 : (M.tier === 1 ? 0.52 : 0.74);
      var blushStr = 0.56 + 0.26 * jit;

      var minY = Math.max(0, (M.cy - ir) | 0);
      var maxY = Math.min(size - 1, (M.cy + ir) | 0);
      var minX = Math.max(0, (M.cx - ir) | 0);
      var maxX = Math.min(size - 1, (M.cx + ir) | 0);

      var mStepU = cosA * scaleToTpl;
      var mStepV = -sinA * scaleToTpl;
      for (var py = minY; py <= maxY; py++) {
        var dy = py - M.cy;
        var row = py * size;
        var fnRow = (py & N_MASK) << N_SHIFT;
        var mCurU = ((minX - M.cx) * cosA + dy * sinA) * scaleToTpl + 63.5;
        var mCurV = (-(minX - M.cx) * sinA + dy * cosA) * scaleToTpl + 63.5;
        for (var px = minX; px <= maxX; px++, mCurU += mStepU, mCurV += mStepV) {
          var txI = mCurU | 0;
          if (txI < 0 || txI >= TS) continue;
          var tyI = mCurV | 0;
          if (tyI < 0 || tyI >= TS) continue;
          var tIdx = tyI * TS + txI;
          if (!tplMask[tIdx]) continue;

          var blush = tplBlush[tIdx] * blushStr;
          // 基部若草色 RGB(118,176,68) 〜 葉先珊瑚橙・紅差し RGB(204,108,74)
          var lr = 118.0 + 86.0 * blush;
          var lg = 176.0 - 68.0 * blush;
          var lb = 68.0  + 6.0 * blush;
          var lm = (tplShade[tIdx] + fine[fnRow | (px & N_MASK)] * 0.08 - 0.04) * shadeMul;

          var cr = (lr * lm) | 0; if (cr > 255) cr = 255; else if (cr < 0) cr = 0;
          var cg = (lg * lm) | 0; if (cg > 255) cg = 255; else if (cg < 0) cg = 0;
          var cb = (lb * lm) | 0; if (cb > 255) cb = 255; else if (cb < 0) cb = 0;

          var pIdx = row + px;
          u32A[pIdx] = -16777216 | (cb << 16) | (cg << 8) | cr;
          u32R[pIdx] = -16777216 | (150 * 65793);
          var hv = hBase + tplRelief[tIdx];
          hField[pIdx] = hv > 1.0 ? 1.0 : hv;
        }
      }
    }
  }

  /**
   * 13c. 【新設・高速インクリメンタル描画】赤松・杉・檜用のRGBAアルファ抜き針葉クラスター（512×512）
   * - 木質小枝から扇状・松葉束状に広がる180本のシャープな針葉（三角関数を針1本につき1回のみに削減し約4msで生成）
   */
  function createConiferNeedleSprayTextures(THREE) {
    var size = 512;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32R = buf.u32R, hField = buf.heightField;

    u32A.fill(0);
    u32R.fill(-16777216 | (182 * 65793));
    hField.fill(0.0);

    var branchlets = [
      [256, 492, 256, 300, 5.8, 3.6],
      [256, 390, 138, 294, 3.8, 2.2],
      [256, 390, 374, 294, 3.8, 2.2],
      [256, 340, 146, 212, 3.6, 2.0],
      [256, 340, 366, 212, 3.6, 2.0],
      [256, 300, 202, 162, 3.0, 1.7],
      [256, 300, 310, 162, 3.0, 1.7],
      [256, 300, 256, 142, 2.8, 1.5]
    ];
    for (var bw = 0; bw < branchlets.length; bw++) {
      var bs = branchlets[bw];
      drawWoodyTwigSegment(u32A, u32R, hField, size, bs[0], bs[1], bs[2], bs[3], bs[4], bs[5], 96, 56, 36);
    }

    var hubs = [
      { x: 138, y: 298, baseAng: -2.35, spread: 1.75, count: 22 },
      { x: 374, y: 298, baseAng: -0.79, spread: 1.75, count: 22 },
      { x: 146, y: 218, baseAng: -2.18, spread: 1.75, count: 22 },
      { x: 366, y: 218, baseAng: -0.96, spread: 1.75, count: 22 },
      { x: 202, y: 170, baseAng: -1.92, spread: 1.65, count: 22 },
      { x: 310, y: 170, baseAng: -1.22, spread: 1.65, count: 22 },
      { x: 256, y: 152, baseAng: -1.57, spread: 1.85, count: 26 },
      { x: 256, y: 258, baseAng: -1.57, spread: 2.10, count: 22 }
    ];

    for (var pass = 0; pass < 2; pass++) {
      for (var hi = 0; hi < hubs.length; hi++) {
        var hub = hubs[hi];
        for (var ni = 0; ni < hub.count; ni++) {
          if ((ni & 1) !== pass) continue;
          var h1 = hash2D(ni, hi * 7 + 1, 64, 7307);
          var h2 = hash2D(ni, hi * 7 + 3, 64, 7517);
          var frac = (ni / (hub.count - 1)) - 0.5;
          var ang = hub.baseAng + frac * hub.spread + (h1 - 0.5) * 0.14;
          var nLen = (78 + h2 * 48) | 0;

          var dxStep = Math.cos(ang);
          var dyStep = Math.sin(ang);
          var nxPerp = -dyStep;
          var nyPerp = dxStep;

          var pxC = hub.x + (h1 - 0.5) * 12.0;
          var pyC = hub.y + (h2 - 0.5) * 12.0;
          var nrBase = pass === 0 ? (46 + h1 * 18) : (84 + h1 * 28);
          var ngBase = pass === 0 ? (84 + h2 * 24) : (136 + h2 * 32);
          var nbBase = pass === 0 ? (52 + h1 * 16) : (80 + h1 * 22);
          var hTier = pass === 0 ? 0.30 : 0.64;
          var invNLen = 1.0 / nLen;

          for (var s = 0; s <= nLen; s++) {
            var st = s * invNLen;
            var halfW = (pass === 0 ? 2.6 : 2.2) * (1.0 - st * 0.72);
            // 針葉の断面3〜5ピクセルを直接展開
            for (var k = -1; k <= 1; k++) {
              var wOff = k * 0.78 * halfW;
              var px = (pxC + nxPerp * wOff) | 0;
              var py = (pyC + nyPerp * wOff) | 0;
              if (px < 1 || px >= size - 1 || py < 1 || py >= size - 1) continue;

              var ridge = k === 0 ? 1.0 : 0.42;
              var tipBright = 0.84 + st * 0.28 + ridge * 0.22;
              var cr = (nrBase * tipBright) | 0; if (cr > 255) cr = 255;
              var cg = (ngBase * tipBright) | 0; if (cg > 255) cg = 255;
              var cb = (nbBase * tipBright) | 0; if (cb > 255) cb = 255;
              var pIdx = py * size + px;
              u32A[pIdx] = -16777216 | (cb << 16) | (cg << 8) | cr;
              u32R[pIdx] = -16777216 | (((170 - ridge * 32) | 0) * 65793);
              hField[pIdx] = hTier + ridge * 0.24;
            }
            pxC += dxStep;
            pyC += dyStep;
          }
        }
      }
    }
    return finishBuffers(THREE, buf, 1, 1, true, 1.85);
  }

  /**
   * 14a. 広葉樹・杉の縦割れ樹皮テクスチャ（512×512 + Sobel normalMap）
   */
  function createTreeBarkTextures(THREE) {
    var size = 128;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32R = buf.u32R, hField = buf.heightField;
    var macro = noisePlanes.macro, mid = noisePlanes.mid, fine = noisePlanes.fine, archTab = noisePlanes.sqrtArchTab;
    var inv = 1.0 / size;
    var p = 0;

    for (var y = 0; y < size; y++) {
      var rowW = (y & N_MASK) << N_SHIFT;
      var rowF = ((y * 2) & N_MASK) << N_SHIFT;
      for (var x = 0; x < size; x++, p++) {
        var warp = macro[rowW | ((x * 2) & N_MASK)];
        var md = mid[rowW | ((x * 3 + 71) & N_MASK)];
        var ph = x * inv * 13.0 + warp * 3.4 + md * 0.8;
        var fr = archTab[((ph - (ph | 0)) * 1023) | 0];
        var rb = fine[rowF | ((x * 4) & N_MASK)];
        var moss = macro[rowW | ((x + 204) & N_MASK)] > 0.68 ? 0.32 : 0.0;
        var tone = fr * 0.60 + rb * 0.26 + md * 0.14;
        var br = 40 + 58 * tone, bg = 32 + 46 * tone, bb = 24 + 34 * tone;
        u32A[p] = -16777216
          | (((bb + (42 - bb) * moss) | 0) << 16)
          | (((bg + (76 - bg) * moss) | 0) << 8)
          | ((br + (54 - br) * moss) | 0);
        u32R[p] = -16777216 | (((214 + (1.0 - fr) * 32) | 0) * 65793);
        hField[p] = 0.14 + fr * 0.64 + rb * 0.18;
      }
    }
    return finishBuffers(THREE, buf, 2, 2, false, 2.05);
  }

  /**
   * 14b. 【新設】赤松の赤褐色・亀甲鱗片樹皮テクスチャ（512×512, 色調 #7e442c + Sobel normalMap）
   */
  function createPineRedBarkTextures(THREE) {
    var size = 128;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32R = buf.u32R, hField = buf.heightField;
    var cell = noisePlanes.cellular, macro = noisePlanes.macro, fine = noisePlanes.fine;
    var p = 0;

    for (var y = 0; y < size; y++) {
      var cy = (y >> 1) & N_MASK;
      var rowC = cy << N_SHIFT;
      var rowF = ((y * 2) & N_MASK) << N_SHIFT;
      for (var x = 0; x < size; x++, p++) {
        var cx = ((x * 2) + ((macro[rowC | (x & N_MASK)] * 26) | 0)) & N_MASK;
        var plate = 1.0 - cell[rowC | cx];
        var fn = fine[rowF | ((x * 2) & N_MASK)];
        var fissure = plate < 0.26 ? 0.0 : smoothstep((plate - 0.26) / 0.22);
        var flake = fissure * (0.76 + fn * 0.24);

        u32A[p] = -16777216 | (((14 + 36 * flake) | 0) << 16) | (((20 + 60 * flake) | 0) << 8) | ((38 + 108 * flake) | 0);
        u32R[p] = -16777216 | (((232 - flake * 34) | 0) * 65793);
        hField[p] = 0.10 + fissure * 0.72 + fn * 0.12;
      }
    }
    return finishBuffers(THREE, buf, 2, 3, false, 2.25);
  }

  function createRawTurnedWoodTextures(THREE) {
    var size = 128;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32R = buf.u32R, hField = buf.heightField;
    var macro = noisePlanes.macro, fine = noisePlanes.fine, woodToneLUT = noisePlanes.woodToneLUT, sinTab = noisePlanes.sinTab;
    var inv = 1.0 / size;
    var p = 0;

    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var rowW = ((y * 2) & N_MASK) << N_SHIFT;
      for (var x = 0; x < size; x++, p++) {
        var uSin = sinTab[(((x * inv) * SIN_SIZE) | 0) & SIN_MASK] * 0.12;
        var warp = (macro[rowW | ((x * 2) & N_MASK)] - 0.5) * 0.25;
        var rVal = 0.45 + v * 0.95 + uSin + warp;
        var wood = woodToneLUT[(((rVal < 0 ? 0 : rVal) * 65.0) | 0) & WOOD_LUT_MASK];
        var fib = fine[rowW | ((x * 4) & N_MASK)];
        var tone = wood * 0.72 + fib * 0.28;
        u32A[p] = -16777216 | (((124 + 54 * tone) | 0) << 16) | (((168 + 54 * tone) | 0) << 8) | ((196 + 50 * tone) | 0);
        u32R[p] = -16777216 | (((158 + (1.0 - tone) * 42) | 0) * 65793);
        hField[p] = 0.36 + tone * 0.44;
      }
    }
    return finishBuffers(THREE, buf, 1, 1, false, 1.35);
  }

  function createTerracottaPotTextures(THREE) {
    var size = 128;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32R = buf.u32R, hField = buf.heightField;
    var fine = noisePlanes.fine, mid = noisePlanes.mid, sinTab = noisePlanes.sinTab;
    var inv = 1.0 / size;
    var p = 0;

    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var patina = v > 0.70 ? smoothstep((v - 0.70) / 0.30) * 0.28 : 0.0;
      var wl = 0.5 + 0.5 * sinTab[((v * 18.0 * SIN_SIZE) | 0) & SIN_MASK];
      var rowF = ((y * 2) & N_MASK) << N_SHIFT;
      for (var x = 0; x < size; x++, p++) {
        var clay = fine[rowF | ((x * 2) & N_MASK)] * 0.7 + mid[rowF | (x & N_MASK)] * 0.3;
        var tone = wl * 0.32 + clay * 0.68;
        u32A[p] = -16777216
          | ((((52 + 30 * tone) * (1.0 - patina * 0.20)) | 0) << 16)
          | ((((82 + 44 * tone) * (1.0 - patina * 0.22)) | 0) << 8)
          | (((148 + 56 * tone) * (1.0 - patina * 0.32)) | 0);
        u32R[p] = -16777216 | (((208 + (1.0 - clay) * 34) | 0) * 65793);
        hField[p] = 0.32 + clay * 0.42 + wl * 0.18;
      }
    }
    return finishBuffers(THREE, buf, 1, 1, false, 1.55);
  }

  function createGardenWaterTextures(THREE) {
    var size = 128;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32R = buf.u32R, hField = buf.heightField;
    var macro = noisePlanes.macro, mid = noisePlanes.mid, sinTab = noisePlanes.sinTab;
    var inv = 1.0 / size;
    var p = 0;

    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var rowW = (y & N_MASK) << N_SHIFT;
      var rowM = ((y * 2) & N_MASK) << N_SHIFT;
      for (var x = 0; x < size; x++, p++) {
        var n1 = macro[rowW | (x & N_MASK)];
        var n2 = mid[rowM | ((x * 2 + 180) & N_MASK)];
        var w1 = sinTab[(((x * inv * 5.0 + n1 * 1.8) * SIN_SIZE) | 0) & SIN_MASK];
        var w2 = sinTab[(((v * 7.0 + n2 * 1.5 + 0.25) * SIN_SIZE) | 0) & SIN_MASK];
        var cRaw = 0.5 + 0.25 * (w1 + w2);
        var caustic = cRaw * cRaw;
        u32A[p] = -16777216 | (((72 + 86 * caustic) | 0) << 16) | (((66 + 86 * caustic) | 0) << 8) | ((24 + 74 * caustic) | 0);
        u32R[p] = -16777216 | (((32 - 22 * caustic) | 0) * 65793);
        hField[p] = 0.25 + caustic * 0.68;
      }
    }
    return finishBuffers(THREE, buf, 4, 2, false, 1.35);
  }

  function createMultiplyContactAOTexture(THREE) {
    var size = 256;
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    var ctx = canvas.getContext('2d');

    ctx.fillStyle = 'rgb(255, 255, 255)';
    ctx.fillRect(0, 0, size, size);

    var grad = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.03, size * 0.5, size * 0.5, size * 0.485);
    grad.addColorStop(0.0, 'rgb(24, 16, 10)');
    grad.addColorStop(0.38, 'rgb(64, 48, 34)');
    grad.addColorStop(0.72, 'rgb(168, 154, 140)');
    grad.addColorStop(0.94, 'rgb(242, 238, 234)');
    grad.addColorStop(1.0, 'rgb(255, 255, 255)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    var tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    applySRGB(THREE, tex);
    tex.needsUpdate = true;
    return tex;
  }

  function createStudioGardenEnvMap(THREE, renderer) {
    if (!THREE.PMREMGenerator) return null;
    try {
      var pmrem = new THREE.PMREMGenerator(renderer);
      if (pmrem.compileCubemapShader) pmrem.compileCubemapShader();
      var envScene = new THREE.Scene();

      var domeGeo = new THREE.SphereGeometry(24, 32, 20);
      var pos = domeGeo.attributes.position;
      var colors = [];
      for (var i = 0; i < pos.count; i++) {
        var ny = pos.getY(i) / 24.0;
        if (ny >= 0) {
          var t = Math.pow(ny, 0.60);
          colors.push(lerp(0.86, 0.14, t), lerp(0.89, 0.38, t), lerp(0.88, 0.76, t));
        } else {
          var tb = Math.min(1.0, -ny * 2.0);
          colors.push(lerp(0.34, 0.28, tb), lerp(0.26, 0.20, tb), lerp(0.18, 0.13, tb));
        }
      }
      domeGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      var domeMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide });
      envScene.add(new THREE.Mesh(domeGeo, domeMat));

      var sunSphere = new THREE.Mesh(
        new THREE.SphereGeometry(2.9, 16, 12),
        new THREE.MeshBasicMaterial({ color: 0xfff6dd })
      );
      sunSphere.position.set(-13.5, 10.3, 5.4);
      envScene.add(sunSphere);

      // 頭上やや手前 (0, 16, 8) の木漏れ日天窓キャッチライト
      var skylightGeo = new THREE.SphereGeometry(3.4, 14, 10);
      var skylightMat = new THREE.MeshBasicMaterial({ color: 0xfff9ea });
      var skylightPatch = new THREE.Mesh(skylightGeo, skylightMat);
      skylightPatch.position.set(0.0, 16.0, 8.0);
      skylightPatch.scale.set(1.45, 0.45, 1.15);
      envScene.add(skylightPatch);

      var coolCard = new THREE.Mesh(
        new THREE.SphereGeometry(2.5, 12, 10),
        new THREE.MeshBasicMaterial({ color: 0xb4daff })
      );
      coolCard.position.set(11.0, 6.8, -11.0);
      envScene.add(coolCard);

      var silGeo = new THREE.PlaneGeometry(8.0, 6.2);
      var silMat = new THREE.MeshBasicMaterial({ color: 0x1e3324, side: THREE.DoubleSide });
      var silAngles = [-2.4, -1.75, -1.15, 0.95, 1.65, 2.3];
      for (var s = 0; s < silAngles.length; s++) {
        var sm = new THREE.Mesh(silGeo, silMat);
        var a = silAngles[s];
        sm.position.set(Math.sin(a) * 18.5, 2.4 + (s % 2) * 0.8, -Math.cos(a) * 18.5);
        sm.lookAt(0, 1.6, 0);
        envScene.add(sm);
      }

      var rt = pmrem.fromScene(envScene, 0.022);
      renderer.setRenderTarget(null);

      pmrem.dispose();
      domeGeo.dispose();
      domeMat.dispose();
      skylightGeo.dispose();
      skylightMat.dispose();
      silGeo.dispose();
      silMat.dispose();
      return rt.texture;
    } catch (e) {
      try { renderer.setRenderTarget(null); } catch (err) {}
      return null;
    }
  }

  return {
    buildNormalTextureFromHeight: buildNormalTextureFromHeight,
    createPlankedWalnutFieldTextures: createPlankedWalnutFieldTextures,
    createFrameStraightWoodTextures: createFrameStraightWoodTextures,
    createWoolFeltRunwayTextures: createWoolFeltRunwayTextures,
    createSaddleLeatherPadTextures: createSaddleLeatherPadTextures,
    createCoiledRushPadTextures: createCoiledRushPadTextures,
    createDistinctBasketTextures: createDistinctBasketTextures,
    createNaturalBambooCushionTextures: createNaturalBambooCushionTextures,
    createNaturalHempLinerTextures: createNaturalHempLinerTextures,
    createDarkLinenLinerTextures: createNaturalHempLinerTextures,
    createCutSandstoneBlockTextures: createCutSandstoneBlockTextures,
    createUrushiLacquerTextures: createUrushiLacquerTextures,
    createAmberGemTextures: createAmberGemTextures,
    createHammeredBrassTextures: createHammeredBrassTextures,
    createBambooRubberRodTextures: createBambooRubberRodTextures,
    createGloveCanvasTextures: createGloveCanvasTextures,
    createGloveSuedeTextures: createGloveSuedeTextures,
    createMeadowGroundTextures: createMeadowGroundTextures,
    createBroadleafSprayTextures: createBroadleafSprayTextures,
    createMapleSprayTextures: createMapleSprayTextures,
    createConiferNeedleSprayTextures: createConiferNeedleSprayTextures,
    createFoliageClusterTextures: createBroadleafSprayTextures,
    createTreeBarkTextures: createTreeBarkTextures,
    createPineRedBarkTextures: createPineRedBarkTextures,
    createRawTurnedWoodTextures: createRawTurnedWoodTextures,
    createTerracottaPotTextures: createTerracottaPotTextures,
    createGardenWaterTextures: createGardenWaterTextures,
    createMultiplyContactAOTexture: createMultiplyContactAOTexture,
    createStudioGardenEnvMap: createStudioGardenEnvMap,
    createHardwoodTableTextures: createPlankedWalnutFieldTextures,
    createSandstoneMasonryTextures: createCutSandstoneBlockTextures,
    createContactAOTexture: createMultiplyContactAOTexture
  };
});
