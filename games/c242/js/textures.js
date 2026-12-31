/**
 * textures.js
 * 実行時プロシージャルPBRテクスチャ生成モジュール（外部画像・文字記号・室内外流用ゼロ）
 *
 * - LUT_SIZE = 512 + ピクセル等倍 hash2D 微細グレイン重畳 + anisotropy = 8
 * - Int32Array パック書き込み・低周波ワープ補間＋等倍ピクセル微細繊維合成により合計 250ms 以内で高速生成
 * - ノート紙面(1024×1024)・紙束72層断面(512×512)・板目カセドラル木目3種(1024×1024)・
 *   多層ラッカー塗装軸・削り杉木肌・サテン黒鉛・サブサーフェス透け消しゴム・3色幾何学厚紙スリーブ・
 *   肉厚透明ガラス・窓ガラス・素焼き鉢・屋外専用(樹皮/複葉/自然庭石/レンガ小道)・立体雲西日空ドーム・
 *   2段減衰接触影AO(round/rect/capsule) をプロシージャル生成する。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.EnpitsuTextures = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var LUT_SIZE = 512;
  var LUT_MASK = 511;
  var SIN_MASK = 1023;
  var fbmLut = null;
  var grainLut = null;
  var hashByteLut = null;
  var powArchLut = null;
  var sinLut = null;

  function hash2D(ix, iy, seed) {
    var h = Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263) ^ Math.imul(seed | 0, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) * 2.3283064365386963e-10;
  }

  function smoothNoisePeriodicPow2(x, y, periodMask, seed) {
    var xi = x | 0;
    var yi = y | 0;
    var xf = x - xi;
    var yf = y - yi;
    var u = xf * xf * (3.0 - 2.0 * xf);
    var v = yf * yf * (3.0 - 2.0 * yf);
    var x0 = xi & periodMask;
    var y0 = yi & periodMask;
    var x1 = (x0 + 1) & periodMask;
    var y1 = (y0 + 1) & periodMask;
    var n00 = hash2D(x0, y0, seed);
    var n10 = hash2D(x1, y0, seed);
    var n01 = hash2D(x0, y1, seed);
    var n11 = hash2D(x1, y1, seed);
    var nx0 = n00 + (n10 - n00) * u;
    var nx1 = n01 + (n11 - n01) * u;
    return nx0 + (nx1 - nx0) * v;
  }

  function ensureLuts() {
    if (fbmLut) return;
    fbmLut = new Float32Array(LUT_SIZE * LUT_SIZE);
    grainLut = new Float32Array(LUT_SIZE * LUT_SIZE);
    hashByteLut = new Int16Array(LUT_SIZE * LUT_SIZE);
    powArchLut = new Float32Array(256);
    sinLut = new Float32Array(1024);

    for (var i = 0; i < 256; i++) {
      powArchLut[i] = Math.pow(i / 255.0, 0.62);
    }
    for (var s = 0; s < 1024; s++) {
      sinLut[s] = Math.sin((s / 1024.0) * 6.283185307179586);
    }

    var inv = 1.0 / LUT_SIZE;
    for (var y = 0; y < LUT_SIZE; y++) {
      var v = y * inv;
      var rowOff = y << 9;
      for (var x = 0; x < LUT_SIZE; x++) {
        var u = x * inv;
        var idx = rowOff + x;
        fbmLut[idx] =
          0.500 * smoothNoisePeriodicPow2(u * 4.0, v * 4.0, 3, 101) +
          0.250 * smoothNoisePeriodicPow2(u * 8.0, v * 8.0, 7, 138) +
          0.125 * smoothNoisePeriodicPow2(u * 16.0, v * 16.0, 15, 175) +
          0.075 * smoothNoisePeriodicPow2(u * 32.0, v * 32.0, 31, 212) +
          0.050 * smoothNoisePeriodicPow2(u * 64.0, v * 64.0, 63, 249);
        var hRaw = hash2D(x, y, 911);
        grainLut[idx] = 0.56 * hRaw + 0.44 * smoothNoisePeriodicPow2(u * 128.0, v * 128.0, 127, 733);
        hashByteLut[idx] = ((hRaw - 0.5) * 256.0) | 0;
      }
    }
  }

  function sampleFbm(u, v) {
    var fx = u * 512.0;
    var fy = v * 512.0;
    var ix = fx | 0;
    var iy = fy | 0;
    var tx = fx - ix;
    var ty = fy - iy;
    var x0 = ix & 511;
    var y0 = iy & 511;
    var x1 = (x0 + 1) & 511;
    var y1 = (y0 + 1) & 511;
    var r0 = y0 << 9;
    var r1 = y1 << 9;
    var a = fbmLut[r0 + x0];
    var b = fbmLut[r0 + x1];
    var c = fbmLut[r1 + x0];
    var d = fbmLut[r1 + x1];
    return (a + (b - a) * tx) * (1.0 - ty) + (c + (d - c) * tx) * ty;
  }

  function packRgb(r, g, b) {
    var ri = r < 0 ? 0 : (r > 255 ? 255 : (r | 0));
    var gi = g < 0 ? 0 : (g > 255 ? 255 : (g | 0));
    var bi = b < 0 ? 0 : (b > 255 ? 255 : (b | 0));
    return 0xff000000 | (bi << 16) | (gi << 8) | ri;
  }

  function packGray(v) {
    var vi = v < 0 ? 0 : (v > 255 ? 255 : (v | 0));
    return 0xff000000 | (vi * 0x010101);
  }

  function allocSurface(w, h) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    var ctx = c.getContext('2d');
    var img = ctx.createImageData(w, h);
    var i32 = new Int32Array(img.data.buffer);
    return { canvas: c, ctx: ctx, img: img, i32: i32 };
  }

  function commitSurface(THREE, surf, isColor, repeatX, repeatY, clampEdge) {
    surf.ctx.putImageData(surf.img, 0, 0);
    var tex = new THREE.CanvasTexture(surf.canvas);
    tex.wrapS = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.wrapT = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.repeat.set(repeatX || 1, repeatY || 1);
    tex.anisotropy = 8;
    if (isColor) {
      if ('colorSpace' in tex && THREE.SRGBColorSpace) {
        tex.colorSpace = THREE.SRGBColorSpace;
      } else if ('encoding' in tex && THREE.sRGBEncoding) {
        tex.encoding = THREE.sRGBEncoding;
      }
    }
    tex.needsUpdate = true;
    return tex;
  }

  // -------------------------------------------------------------------------
  // 1. 教室の石・テラゾー床タイル (1024×1024, 室内床専用)
  // -------------------------------------------------------------------------
  function generateFloorStoneTextures(THREE) {
    ensureLuts();
    var w = 1024, h = 1024;
    var sM = allocSurface(w, h), sB = allocSurface(w, h), sR = allocSurface(w, h);
    var dM = sM.i32, dB = sB.i32, dR = sR.i32;
    var p = 0;
    for (var y = 0; y < h; y++) {
      var ty = y & 255;
      var mortarY = (ty < 6 || ty > 249);
      var gyRow = (y & 511) << 9;
      var f1Row = (y >> 1) << 9;
      var f2Row = ((y * 5) & 511) << 9;
      var hyRow = ((y * 3 + 71) & 511) << 9;
      for (var x = 0; x < w; x++, p++) {
        var tx = x & 255;
        var xm = x & 511;
        var gr = grainLut[gyRow + xm] + hashByteLut[hyRow + ((x * 7 + 19) & 511)] * 0.0012;
        if (mortarY || tx < 6 || tx > 249) {
          var mg = gr * 15;
          dM[p] = packRgb(58 + mg, 53 + mg, 48 + mg);
          dB[p] = packGray(42 + gr * 22);
          dR[p] = packGray(238);
        } else {
          var f1 = fbmLut[f1Row + (x >> 1)];
          var f2 = fbmLut[f2Row + ((x * 5) & 511)];
          var chip = f2 > 0.65 ? 24 : (f2 < 0.31 ? -20 : 0);
          var gOff = (gr - 0.5) * 16;
          dM[p] = packRgb(114 + f1 * 32 + chip + gOff, 105 + f1 * 28 + chip * 0.86 + gOff, 93 + f1 * 24 + chip * 0.72 + gOff);
          dB[p] = packGray(148 + f2 * 52 + gr * 26);
          dR[p] = packGray(152 + (1.0 - f1) * 52);
        }
      }
    }
    return {
      map: commitSurface(THREE, sM, true, 5, 5, false),
      bumpMap: commitSurface(THREE, sB, false, 5, 5, false),
      roughnessMap: commitSurface(THREE, sR, false, 5, 5, false)
    };
  }

  // -------------------------------------------------------------------------
  // 2. 学校机の無垢板木目：板目カセドラル・アーチ年輪＋導管微細孔＋小節 (1024×1024, 3色調一括生成)
  // -------------------------------------------------------------------------
  function generateDeskWoodPlankSet(THREE) {
    ensureLuts();
    var w = 1024, h = 1024;
    var sM0 = allocSurface(w, h), sM1 = allocSurface(w, h), sM2 = allocSurface(w, h);
    var sB = allocSurface(w, h), sR = allocSurface(w, h);
    var dM0 = sM0.i32, dM1 = sM1.i32, dM2 = sM2.i32, dB = sB.i32, dR = sR.i32;

    // 低周波楕円距離＋ワープ＋小節迂回を 257×257 グリッドで事前計算し4px補間（sqrtを1/16に削減）
    var gSize = 257;
    var rGrid = new Float32Array(gSize * gSize);
    var kGrid = new Float32Array(gSize * gSize);
    var cx = 0.52, cy = 0.48, kx = 0.27, ky = 0.68;
    for (var gy = 0; gy < gSize; gy++) {
      var gv = gy / 256.0;
      var dv = (gv - cy) * 1.35;
      var dvSq = dv * dv;
      var kdy = (gv - ky) * 2.35;
      var kdySq = kdy * kdy;
      var gOff = gy * gSize;
      for (var gx = 0; gx < gSize; gx++) {
        var gu = gx / 256.0;
        var warp = sampleFbm(gu * 1.35, gv * 2.4) - 0.5;
        var kdx = (gu - kx) * 1.45;
        var kDistSq = kdx * kdx + kdySq;
        var knotDeflect = 0.0034 / (kDistSq + 0.012);
        var du = (gu - cx) * 0.42;
        rGrid[gOff + gx] = Math.sqrt(du * du + dvSq) + warp * 0.28 + knotDeflect;
        kGrid[gOff + gx] = kDistSq < 0.0065 ? (1.0 - kDistSq * 153.8) * 0.58 : 0.0;
      }
    }

    var p = 0;
    for (var y = 0; y < h; y++) {
      var gy0 = y >> 2;
      var ty = (y & 3) * 0.25;
      var rRow0 = gy0 * gSize;
      var rRow1 = rRow0 + gSize;
      var cellLen = 10 + ((hashByteLut[y & 511] + 128) >> 5);
      var gyRow = (y & 511) << 9;
      var fineRow = ((y * 11) & 511) << 9;
      var poreRow = ((y * 17 + 43) & 511) << 9;

      for (var gx2 = 0; gx2 < 256; gx2++) {
        var rL = rGrid[rRow0 + gx2] + (rGrid[rRow1 + gx2] - rGrid[rRow0 + gx2]) * ty;
        var rR = rGrid[rRow0 + gx2 + 1] + (rGrid[rRow1 + gx2 + 1] - rGrid[rRow0 + gx2 + 1]) * ty;
        var dr = (rR - rL) * 0.25;
        var kL = kGrid[rRow0 + gx2] + (kGrid[rRow1 + gx2] - kGrid[rRow0 + gx2]) * ty;
        var xBase = gx2 << 2;

        for (var sub = 0; sub < 4; sub++, p++) {
          var x = xBase + sub;
          var r = rL + dr * sub;
          var fine = fbmLut[fineRow + ((x * 3) & 511)];
          var ringRaw = 0.5 + 0.5 * sinLut[((r * 15872.0) | 0) & SIN_MASK];
          var ring = powArchLut[(ringRaw * 255.0) | 0];
          var lateBand = ringRaw < 0.22 ? (0.22 - ringRaw) * 2.1 : 0.0;

          var segX = (x / cellLen) | 0;
          var remX = x - segX * cellLen;
          var isPore = (remX > 1 && remX < cellLen - 1) && (hashByteLut[poreRow + (segX & 511)] > 106);

          var gr = (grainLut[gyRow + (x & 511)] - 0.5) + hashByteLut[gyRow + ((x * 5 + 9) & 511)] * 0.0015;
          var t = ring * 0.78 + fine * 0.17 + gr * 0.07 - lateBand * 0.34;
          if (t < 0.0) t = 0.0; else if (t > 1.0) t = 1.0;

          var kShade = 1.0 - kL;
          var cr = (54.0 + 94.0 * t) * kShade;
          var cg = (28.0 + 60.0 * t) * kShade;
          var cb = (13.0 + 29.0 * t) * kShade;

          if (isPore) {
            cr -= 28.0; cg -= 22.0; cb -= 16.0;
            dB[p] = packGray(45);
            dR[p] = packGray(232);
          } else {
            dB[p] = packGray(132 + t * 58 + (fine - 0.5) * 26 - kL * 60);
            dR[p] = packGray(166 + (1.0 - t) * 56 + lateBand * 24);
          }

          dM0[p] = packRgb(cr, cg, cb);
          dM1[p] = packRgb(cr * 0.89, cg * 0.88, cb * 0.89);
          dM2[p] = packRgb(cr * 1.09, cg * 1.06, cb * 1.01);
        }
      }
    }

    var bumpTex = commitSurface(THREE, sB, false, 1, 1, false);
    var roughTex = commitSurface(THREE, sR, false, 1, 1, false);
    return [
      { map: commitSurface(THREE, sM0, true, 1, 1, false), bumpMap: bumpTex, roughnessMap: roughTex },
      { map: commitSurface(THREE, sM1, true, 1, 1, false), bumpMap: bumpTex, roughnessMap: roughTex },
      { map: commitSurface(THREE, sM2, true, 1, 1, false), bumpMap: bumpTex, roughnessMap: roughTex }
    ];
  }

  function generateWoodGrainTextures(THREE) {
    return generateDeskWoodPlankSet(THREE)[0];
  }

  // -------------------------------------------------------------------------
  // 3. ノート紙面 (1024×1024): アイボリー RGB(234,226,209)・繊維±19・20本罫線＋上端赤茶二重線
  // -------------------------------------------------------------------------
  function generateNotebookPaperTextures(THREE) {
    ensureLuts();
    var w = 1024, h = 1024;
    var sM = allocSurface(w, h), sB = allocSurface(w, h), sR = allocSurface(w, h);
    var dM = sM.i32, dB = sB.i32, dR = sR.i32;
    var inv = 1.0 / 1024.0;
    var ruleStep = (0.920 - 0.125) / 19.0;

    // X方向の経年減光 LUT を事前計算
    var xAgeLut = new Float32Array(1024);
    for (var xi = 0; xi < 1024; xi++) {
      var ux = xi * inv;
      var dxE = Math.abs(ux - 0.5) * 2.0;
      var sp = ux < 0.5 ? ux : (1.0 - ux);
      xAgeLut[xi] = dxE * dxE * 0.045 + (sp < 0.14 ? (1.0 - sp * 7.14) * 0.055 : 0.0);
    }

    var p = 0;
    for (var y = 0; y < h; y++) {
      var v = y * inv;
      var dyE = Math.abs(v - 0.5) * 2.0;
      var dyShade = dyE * dyE * 0.035;

      var dH1 = Math.abs(v - 0.0825) * 1024.0;
      var dH2 = Math.abs(v - 0.0875) * 1024.0;
      var headerDist = dH1 < dH2 ? dH1 : dH2;
      var isHeaderRow = headerDist < 1.15;

      var isRuleRow = false;
      var rulePxDist = 99.0;
      if (v >= 0.115 && v <= 0.930) {
        var nearest = Math.round((v - 0.125) / ruleStep);
        if (nearest >= 0 && nearest < 20) {
          rulePxDist = Math.abs(v - (0.125 + nearest * ruleStep)) * 1024.0;
          isRuleRow = rulePxDist <= 1.15;
        }
      }

      var fRow = ((y * 11) & 511) << 9;
      var hRow1 = ((y * 3 + 17) & 511) << 9;
      var hRow2 = (y & 511) << 9;

      for (var x = 0; x < w; x++, p++) {
        var longFiber = fbmLut[fRow + ((x * 9) & 511)] - 0.5;
        var dirA = hashByteLut[hRow1 + (((x * 3 + y) >> 2) & 511)];
        var dirB = hashByteLut[hRow2 + (((x - y * 2) >> 2) & 511)];
        var micro = hashByteLut[hRow2 + ((x * 7 + 31) & 511)];

        var fiberDelta = longFiber * 24.0 + (dirA + dirB) * 0.058 + micro * 0.052;
        if (fiberDelta > 19.5) fiberDelta = 19.5;
        else if (fiberDelta < -19.5) fiberDelta = -19.5;

        var cShade = xAgeLut[x] + dyShade;
        if (cShade > 0.12) cShade = 0.12;
        var ageMul = 1.0 - cShade;

        var r = (234.0 + fiberDelta) * ageMul;
        var g = (226.0 + fiberDelta * 0.96) * ageMul;
        var b = (209.0 + fiberDelta * 0.90) * ageMul;

        if (x > 36 && x < 988) {
          if (isHeaderRow) {
            var hSkip = 0.72 + 0.28 * (longFiber + 0.5) - (micro > 82 ? 0.22 : 0.0);
            var hCov = (1.0 - headerDist * 0.39) * hSkip;
            r = r * (1.0 - hCov) + 186.0 * hCov;
            g = g * (1.0 - hCov) + 128.0 * hCov;
            b = b * (1.0 - hCov) + 118.0 * hCov;
          } else if (isRuleRow) {
            var inkSkip = 0.76 + 0.24 * (longFiber + 0.5) - (micro > 76 ? 0.25 : 0.0);
            var cov = (1.0 - rulePxDist * 0.33) * inkSkip;
            r = r * (1.0 - cov) + 142.0 * cov;
            g = g * (1.0 - cov) + 166.0 * cov;
            b = b * (1.0 - cov) + 186.0 * cov;
          }
        }

        dM[p] = packRgb(r, g, b);
        dB[p] = packGray(128 + fiberDelta * 2.4);
        dR[p] = packGray(228 + (0.5 - longFiber) * 22 + micro * 0.12);
      }
    }
    return {
      map: commitSurface(THREE, sM, true, 1, 1, true),
      bumpMap: commitSurface(THREE, sB, false, 1, 1, true),
      roughnessMap: commitSurface(THREE, sR, false, 1, 1, true)
    };
  }

  // -------------------------------------------------------------------------
  // 4. 【新規】ノート紙束の側面積層断面：v方向に72層ストライプ (512×512)
  // -------------------------------------------------------------------------
  function generateNotebookPageEdgeTextures(THREE) {
    ensureLuts();
    var w = 512, h = 512;
    var sM = allocSurface(w, h), sB = allocSurface(w, h), sR = allocSurface(w, h);
    var dM = sM.i32, dB = sB.i32, dR = sR.i32;
    var inv = 1.0 / 512.0;
    var p = 0;
    for (var y = 0; y < h; y++) {
      var v72 = y * inv * 72.0;
      var gyRow = y << 9;
      var jRow = ((y * 10) & 511) << 9;
      for (var x = 0; x < w; x++, p++) {
        var jitter = (fbmLut[jRow + ((x * 3) & 511)] - 0.5) * 0.42;
        var wave = 0.5 + 0.5 * sinLut[(((v72 + jitter) * 1024.0) | 0) & SIN_MASK];
        var gr = grainLut[gyRow + x] - 0.5;
        var t = wave * 0.82 + 0.18 + gr * 0.16;
        if (t < 0.0) t = 0.0; else if (t > 1.0) t = 1.0;
        dM[p] = packRgb(162 + 64 * t, 150 + 67 * t, 132 + 66 * t);
        dB[p] = packGray(72 + t * 145);
        dR[p] = packGray(226 + (1.0 - t) * 24);
      }
    }
    return {
      map: commitSurface(THREE, sM, true, 2, 1, false),
      bumpMap: commitSurface(THREE, sB, false, 2, 1, false),
      roughnessMap: commitSurface(THREE, sR, false, 2, 1, false)
    };
  }

  // -------------------------------------------------------------------------
  // 5. 鉛筆の厚塗りラッカー塗装軸＋文字なし幾何学装飾帯＋下端白プライマー層 (512×512)
  // -------------------------------------------------------------------------
  function generateBothPencilLacquerTextures(THREE) {
    ensureLuts();
    var w = 512, h = 512;
    var sMP = allocSurface(w, h), sMF = allocSurface(w, h);
    var sB = allocSurface(w, h), sR = allocSurface(w, h);
    var dMP = sMP.i32, dMF = sMF.i32, dB = sB.i32, dR = sR.i32;
    var inv = 1.0 / 512.0;
    var p = 0;

    for (var y = 0; y < h; y++) {
      var v = y * inv;
      var fRow = ((y * 14) & 511) << 9;
      var hRow = y << 9;
      for (var x = 0; x < w; x++, p++) {
        var orangePeel = fbmLut[fRow + ((x * 7) & 511)] - 0.5;
        var micro = hashByteLut[hRow + x] * 0.0039;
        var mottle = orangePeel * 9.0 + micro * 3.0;
        var shim = 0.94 + 0.11 * sinLut[(x * 12) & SIN_MASK] + micro * 0.04;

        var pr = 15 + mottle, pg = 86 + mottle, pb = 54 + mottle;
        var fr = 172 + mottle, fg = 32 + mottle, fb = 28 + mottle;
        var rough = 212 + orangePeel * 38 + micro * 14;
        var bump = 128 + orangePeel * 26;

        if (v > 0.986) {
          var pMix = Math.min(1.0, (v - 0.986) * 200.0);
          var wr = 238 + micro * 6, wg = 233 + micro * 6, wb = 220 + micro * 6;
          pr = pr * (1.0 - pMix) + wr * pMix;
          pg = pg * (1.0 - pMix) + wg * pMix;
          pb = pb * (1.0 - pMix) + wb * pMix;
          fr = fr * (1.0 - pMix) + wr * pMix;
          fg = fg * (1.0 - pMix) + wg * pMix;
          fb = fb * (1.0 - pMix) + wb * pMix;
          rough = 242;
          bump = 112;
        } else {
          if ((v >= 0.055 && v < 0.073) || (v >= 0.122 && v < 0.140)) {
            pr = 214 * shim; pg = 176 * shim; pb = 84 * shim;
            rough = 152; bump = 142;
          } else if (v >= 0.073 && v < 0.122) {
            pr = 236 + mottle * 0.6; pg = 228 + mottle * 0.6; pb = 206 + mottle * 0.6;
          }
          if ((v >= 0.042 && v < 0.058) || (v >= 0.106 && v < 0.122)) {
            fr = 210 * shim; fg = 214 * shim; fb = 220 * shim;
          } else if (v >= 0.058 && v < 0.106) {
            fr = 28 + mottle * 0.5; fg = 24 + mottle * 0.5; fb = 24 + mottle * 0.5;
          }
        }

        dMP[p] = packRgb(pr, pg, pb);
        dMF[p] = packRgb(fr, fg, fb);
        dB[p] = packGray(bump);
        dR[p] = packGray(rough);
      }
    }

    var bTex = commitSurface(THREE, sB, false, 1, 1, true);
    var rTex = commitSurface(THREE, sR, false, 1, 1, true);
    return {
      player: { map: commitSurface(THREE, sMP, true, 1, 1, true), bumpMap: bTex, roughnessMap: rTex },
      foe: { map: commitSurface(THREE, sMF, true, 1, 1, true), bumpMap: bTex, roughnessMap: rTex }
    };
  }

  function generatePencilLacquerTextures(THREE, isPlayer) {
    var both = generateBothPencilLacquerTextures(THREE);
    return isPlayer ? both.player : both.foe;
  }

  // -------------------------------------------------------------------------
  // 6. 鉛筆の削り杉木肌 (512×512)
  // -------------------------------------------------------------------------
  function generateCedarConeTextures(THREE) {
    ensureLuts();
    var w = 512, h = 512;
    var sM = allocSurface(w, h), sB = allocSurface(w, h), sR = allocSurface(w, h);
    var dM = sM.i32, dB = sB.i32, dR = sR.i32;
    var inv = 1.0 / 512.0;
    var p = 0;
    for (var y = 0; y < h; y++) {
      var v = y * inv;
      var gyRow = y << 9;
      var fRow = ((y * 3) & 511) << 9;
      for (var x = 0; x < w; x++, p++) {
        var u = x * inv;
        var axial = fbmLut[fRow + ((x * 28) & 511)];
        var ring = 0.5 + 0.5 * sinLut[(((u * 12.0 + fbmLut[gyRow + x] * 1.6) * 1024.0) | 0) & SIN_MASK];
        var blade = 0.5 + 0.5 * sinLut[(((v * 56.0 + axial * 1.4) * 1024.0) | 0) & SIN_MASK];
        var gr = grainLut[gyRow + x] - 0.5;
        var t = ring * 0.48 + axial * 0.38 + blade * 0.14 + gr * 0.08;
        if (t < 0.0) t = 0.0; else if (t > 1.0) t = 1.0;
        dM[p] = packRgb(186 + 42 * t, 134 + 50 * t, 90 + 48 * t);
        dB[p] = packGray(96 + axial * 76 + blade * 36 + gr * 24);
        dR[p] = packGray(214 + (1.0 - axial) * 32);
      }
    }
    return {
      map: commitSurface(THREE, sM, true, 1, 1, false),
      bumpMap: commitSurface(THREE, sB, false, 1, 1, false),
      roughnessMap: commitSurface(THREE, sR, false, 1, 1, false)
    };
  }

  // -------------------------------------------------------------------------
  // 7. 黒鉛芯と筆跡3種一括生成（自機・相手・黒塗り, 512×512）
  // -------------------------------------------------------------------------
  function generateAllGraphiteSets(THREE) {
    ensureLuts();
    var w = 512, h = 512;
    var sMP = allocSurface(w, h), sMF = allocSurface(w, h), sMB = allocSurface(w, h);
    var sB = allocSurface(w, h), sR = allocSurface(w, h), sMt = allocSurface(w, h);
    var dMP = sMP.i32, dMF = sMF.i32, dMB = sMB.i32, dB = sB.i32, dR = sR.i32, dMt = sMt.i32;
    var inv = 1.0 / 512.0;
    var p = 0;

    for (var y = 0; y < h; y++) {
      var v = y * inv;
      var gyRow = y << 9;
      var tRow = ((y * 16) & 511) << 9;
      for (var x = 0; x < w; x++, p++) {
        var u = x * inv;
        var tooth = fbmLut[tRow + ((x * 16) & 511)];
        var stroke = 0.5 + 0.5 * sinLut[(((u * 20.0 + v * 7.5 + tooth * 2.1) * 1024.0) | 0) & SIN_MASK];
        var gr = grainLut[gyRow + x];
        var sheen = stroke * 0.58 + tooth * 0.42;

        var peek = (tooth < 0.25 && gr < 0.34) ? 0.28 : 0.0;
        var peekBlk = (tooth < 0.14 && gr < 0.34) ? 0.13 : 0.0;
        var keep = 1.0 - peek;
        var keepB = 1.0 - peekBlk;
        var shAdd = sheen * 34.0;

        dMP[p] = packRgb((34 + shAdd) * keep + 228 * peek, (42 + shAdd) * keep + 220 * peek, (52 + shAdd) * keep + 204 * peek);
        dMF[p] = packRgb((78 + shAdd) * keep + 228 * peek, (32 + shAdd) * keep + 220 * peek, (34 + shAdd) * keep + 204 * peek);
        dMB[p] = packRgb((20 + shAdd) * keepB + 228 * peekBlk, (22 + shAdd) * keepB + 220 * peekBlk, (26 + shAdd) * keepB + 204 * peekBlk);
        dB[p] = packGray(96 + sheen * 116 + (gr - 0.5) * 26);
        dR[p] = packGray((155 + (1.0 - sheen) * 75) * keep + 245 * peek);
        dMt[p] = packGray((205 + sheen * 50) * keep);
      }
    }

    var bTex = commitSurface(THREE, sB, false, 2, 2, false);
    var rTex = commitSurface(THREE, sR, false, 2, 2, false);
    var mTex = commitSurface(THREE, sMt, false, 2, 2, false);
    return {
      player: { map: commitSurface(THREE, sMP, true, 2, 2, false), bumpMap: bTex, roughnessMap: rTex, metalnessMap: mTex },
      foe: { map: commitSurface(THREE, sMF, true, 2, 2, false), bumpMap: bTex, roughnessMap: rTex, metalnessMap: mTex },
      blackout: { map: commitSurface(THREE, sMB, true, 2, 2, false), bumpMap: bTex, roughnessMap: rTex, metalnessMap: mTex }
    };
  }

  function generateGraphiteLeadTextures(THREE) {
    return generateAllGraphiteSets(THREE).player;
  }

  // -------------------------------------------------------------------------
  // 8. プラスチック消しゴム3種＋サブサーフェス透けemissiveMap一括生成 (512×512)
  // -------------------------------------------------------------------------
  function generateAllRubberSets(THREE) {
    ensureLuts();
    var w = 512, h = 512;
    var sME = allocSurface(w, h), sMC = allocSurface(w, h), sMP = allocSurface(w, h);
    var sB = allocSurface(w, h), sR = allocSurface(w, h), sEm = allocSurface(256, 256);
    var dME = sME.i32, dMC = sMC.i32, dMP = sMP.i32, dB = sB.i32, dR = sR.i32;
    var inv = 1.0 / 512.0;
    var p = 0;

    for (var y = 0; y < h; y++) {
      var v = y * inv;
      var tipZone = v > 0.68 ? (v - 0.68) * 3.125 : 0.0;
      var tipSq = tipZone * tipZone;
      var gyRow = y << 9;
      var fRow = ((y * 9) & 511) << 9;
      for (var x = 0; x < w; x++, p++) {
        var pore = grainLut[gyRow + x];
        var f1 = fbmLut[fRow + ((x * 9) & 511)];
        var smudge = tipSq * (0.34 + 0.28 * f1);
        if (smudge > 0.78) smudge = 0.78;
        var smCrumb = smudge * 0.45;
        var delta = -(pore - 0.5) * 14.0 + (f1 - 0.5) * 8.0;

        var er = 230 + delta, eg = 222 + delta, eb = 206 + delta;
        dME[p] = packRgb(er * (1.0 - smudge) + 115 * smudge, eg * (1.0 - smudge) + 114 * smudge, eb * (1.0 - smudge) + 116 * smudge);
        dMC[p] = packRgb(er * (1.0 - smCrumb) + 122 * smCrumb, eg * (1.0 - smCrumb) + 120 * smCrumb, eb * (1.0 - smCrumb) + 122 * smCrumb);
        dMP[p] = packRgb((216 + delta) * (1.0 - smudge) + 118 * smudge, (132 + delta) * (1.0 - smudge) + 106 * smudge, (128 + delta) * (1.0 - smudge) + 108 * smudge);
        dB[p] = packGray(124 + f1 * 48 - (pore > 0.80 ? 38 : 0) - tipZone * 18);
        dR[p] = packGray(196 + pore * 36 + smudge * 22);
      }
    }

    var dEm = sEm.i32;
    var pe = 0;
    for (var ey = 0; ey < 256; ey++) {
      var ny = (ey / 255.0) * 2.0 - 1.0;
      for (var ex = 0; ex < 256; ex++, pe++) {
        var nx = (ex / 255.0) * 2.0 - 1.0;
        var edge = Math.abs(nx) > Math.abs(ny) ? Math.abs(nx) : Math.abs(ny);
        var rad = Math.sqrt(nx * nx + ny * ny);
        var mix = edge * 0.55 + (rad > 1.0 ? 1.0 : rad) * 0.45;
        var val = (0.22 + 0.78 * (mix * mix)) * 255.0;
        dEm[pe] = packRgb(val, val * 0.88, val * 0.68);
      }
    }

    var bTex = commitSurface(THREE, sB, false, 1, 1, true);
    var rTex = commitSurface(THREE, sR, false, 1, 1, true);
    var emTex = commitSurface(THREE, sEm, true, 1, 1, true);
    return {
      eraser: { map: commitSurface(THREE, sME, true, 1, 1, true), bumpMap: bTex, roughnessMap: rTex },
      crumb: { map: commitSurface(THREE, sMC, true, 1, 1, true), bumpMap: bTex, roughnessMap: rTex },
      pinkCap: { map: commitSurface(THREE, sMP, true, 1, 1, true), bumpMap: bTex, roughnessMap: rTex },
      sssTex: emTex
    };
  }

  function generateVulcanizedRubberTextures(THREE) {
    return generateAllRubberSets(THREE).eraser;
  }

  // -------------------------------------------------------------------------
  // 9. 消しゴムのコート厚紙スリーブ2種一括生成 (512×512)
  // -------------------------------------------------------------------------
  function generateBothEraserSleeveSets(THREE) {
    ensureLuts();
    var w = 512, h = 512;
    var sMP = allocSurface(w, h), sMF = allocSurface(w, h);
    var sB = allocSurface(w, h), sR = allocSurface(w, h);
    var dMP = sMP.i32, dMF = sMF.i32, dB = sB.i32, dR = sR.i32;
    var inv = 1.0 / 512.0;
    var p = 0;

    for (var y = 0; y < h; y++) {
      var v = y * inv;
      var borderBand = (v < 0.045 || v > 0.955);
      var rimWear = v > 0.91 ? (v - 0.91) * 35.0 : 0.0;
      var fRow = ((y * 16) & 511) << 9;
      var hRow = y << 9;
      for (var x = 0; x < w; x++, p++) {
        var su = (x & 255) / 256.0;
        var paperFiber = (fbmLut[fRow + ((x * 16) & 511)] - 0.5) * 8.0 + hashByteLut[hRow + x] * 0.02;
        var pr, pg, pb, fr, fg, fb;
        if (borderBand || (su >= 0.27 && su < 0.38) || (su > 0.62 && su <= 0.73)) {
          pr = fr = 238; pg = fg = 236; pb = fb = 228;
        } else if (su < 0.27 || su > 0.73) {
          pr = 22; pg = 88; pb = 168;
          fr = 164; fg = 34; fb = 34;
        } else {
          pr = fr = 24; pg = fg = 26; pb = fb = 30;
        }
        var dlt = paperFiber - rimWear;
        dMP[p] = packRgb(pr + dlt, pg + dlt, pb + dlt);
        dMF[p] = packRgb(fr + dlt, fg + dlt, fb + dlt);
        dB[p] = packGray(128 + paperFiber * 2.2);
        dR[p] = packGray(198 + paperFiber * 2.5);
      }
    }
    var bTex = commitSurface(THREE, sB, false, 1, 1, true);
    var rTex = commitSurface(THREE, sR, false, 1, 1, true);
    return {
      player: { map: commitSurface(THREE, sMP, true, 1, 1, true), bumpMap: bTex, roughnessMap: rTex },
      foe: { map: commitSurface(THREE, sMF, true, 1, 1, true), bumpMap: bTex, roughnessMap: rTex }
    };
  }

  function generateEraserCardboardSleeveTextures(THREE, isPlayer) {
    var b = generateBothEraserSleeveSets(THREE);
    return isPlayer ? b.player : b.foe;
  }

  // -------------------------------------------------------------------------
  // 10. 織り布4種一括生成 (512×512)
  // -------------------------------------------------------------------------
  function generateAllClothSets(THREE) {
    ensureLuts();
    var w = 512, h = 512;
    var sCov = allocSurface(w, h), sPou = allocSurface(w, h), sLin = allocSurface(w, h), sCur = allocSurface(w, h);
    var sB = allocSurface(w, h), sR = allocSurface(w, h);
    var dCov = sCov.i32, dPou = sPou.i32, dLin = sLin.i32, dCur = sCur.i32, dB = sB.i32, dR = sR.i32;
    var p = 0;

    for (var y = 0; y < h; y++) {
      var weft = 0.5 + 0.5 * sinLut[(y * 176) & SIN_MASK];
      var cellY = (y * 88) >> 9;
      var gyRow = y << 9;
      var fRow = ((y * 6) & 511) << 9;
      for (var x = 0; x < w; x++, p++) {
        var warp = 0.5 + 0.5 * sinLut[(x * 176) & SIN_MASK];
        var checker = ((cellY + ((x * 88) >> 9)) & 1) ? warp : weft;
        var f = fbmLut[fRow + ((x * 6) & 511)];
        var gr = (grainLut[gyRow + x] - 0.5) * 9.0;
        var shade = 0.74 + checker * 0.32 + (f - 0.5) * 0.16;

        dCov[p] = packRgb(26 * shade + gr, 68 * shade + gr, 74 * shade + gr);
        dPou[p] = packRgb(36 * shade + gr, 56 * shade + gr, 96 * shade + gr);
        dLin[p] = packRgb(16 * shade + gr * 0.5, 22 * shade + gr * 0.5, 40 * shade + gr * 0.5);
        dCur[p] = packRgb(228 * shade * 0.96 + gr, 218 * shade * 0.96 + gr, 198 * shade * 0.96 + gr);
        dB[p] = packGray(94 + checker * 116 + gr * 2.0);
        dR[p] = packGray(216 - checker * 24);
      }
    }

    var bTex2 = commitSurface(THREE, sB, false, 2, 2, false);
    var rTex2 = commitSurface(THREE, sR, false, 2, 2, false);
    return {
      cover: { map: commitSurface(THREE, sCov, true, 2, 2, false), bumpMap: bTex2, roughnessMap: rTex2 },
      pouch: { map: commitSurface(THREE, sPou, true, 2, 2, false), bumpMap: bTex2, roughnessMap: rTex2 },
      lining: { map: commitSurface(THREE, sLin, true, 3, 3, false), bumpMap: bTex2, roughnessMap: rTex2 },
      curtain: { map: commitSurface(THREE, sCur, true, 3, 3, false), bumpMap: bTex2, roughnessMap: rTex2 }
    };
  }

  function generateWovenClothTextures(THREE) {
    return generateAllClothSets(THREE).cover;
  }

  // -------------------------------------------------------------------------
  // 11. ヘアライン金属2種一括生成 (512×512)
  // -------------------------------------------------------------------------
  function generateBothMetalSets(THREE) {
    ensureLuts();
    var w = 512, h = 512;
    var sMS = allocSurface(w, h), sMB = allocSurface(w, h);
    var sB = allocSurface(w, h), sR = allocSurface(w, h), sMt = allocSurface(w, h);
    var dMS = sMS.i32, dMB = sMB.i32, dB = sB.i32, dR = sR.i32, dMt = sMt.i32;
    var p = 0;

    for (var y = 0; y < h; y++) {
      var sRow = ((y * 32) & 511) << 9;
      var pRow = ((y * 5 + 100) & 511) << 9;
      for (var x = 0; x < w; x++, p++) {
        var streak = fbmLut[sRow + ((x * 2) & 511)];
        var fine = 0.5 + 0.5 * sinLut[(y * 220 + ((streak * 380) | 0)) & SIN_MASK];
        var patina = fbmLut[pRow + ((x * 5 + 250) & 511)];
        var lum = 0.80 + streak * 0.20 + fine * 0.11 - (patina > 0.70 ? 0.12 : 0.0);

        dMS[p] = packRgb(216 * lum, 220 * lum, 226 * lum);
        dMB[p] = packRgb(218 * lum, 180 * lum, 104 * lum);
        dB[p] = packGray(118 + fine * 64 + streak * 28);
        dR[p] = packGray(148 + (1.0 - fine) * 58 + (patina > 0.70 ? 38 : 0));
        dMt[p] = packGray(patina > 0.74 ? 215 : 248);
      }
    }
    var bTex = commitSurface(THREE, sB, false, 1, 1, false);
    var rTex = commitSurface(THREE, sR, false, 1, 1, false);
    var mTex = commitSurface(THREE, sMt, false, 1, 1, false);
    return {
      silver: { map: commitSurface(THREE, sMS, true, 1, 1, false), bumpMap: bTex, roughnessMap: rTex, metalnessMap: mTex },
      brass: { map: commitSurface(THREE, sMB, true, 1, 1, false), bumpMap: bTex, roughnessMap: rTex, metalnessMap: mTex }
    };
  }

  function generateBrushedMetalTextures(THREE) {
    return generateBothMetalSets(THREE).silver;
  }

  // -------------------------------------------------------------------------
  // 12. 水面・窓ガラス・素焼き鉢・木製定規
  // -------------------------------------------------------------------------
  function generateWaterRippleTextures(THREE) {
    ensureLuts();
    var w = 512, h = 512;
    var sM = allocSurface(w, h), sB = allocSurface(w, h), sR = allocSurface(w, h);
    var dM = sM.i32, dB = sB.i32, dR = sR.i32;
    var inv = 1.0 / 512.0;
    var p = 0;
    for (var y = 0; y < h; y++) {
      var v = y * inv;
      var dy = v - 0.5;
      var fRow = ((y * 5) & 511) << 9;
      for (var x = 0; x < w; x++, p++) {
        var u = x * inv;
        var dx = u - 0.5;
        var dist = Math.sqrt(dx * dx + dy * dy);
        var turb = fbmLut[fRow + ((x * 5) & 511)];
        var ring1 = sinLut[(((dist * 22.0 - turb * 2.2) * 1024.0) | 0) & SIN_MASK];
        var ring2 = sinLut[((((u - 0.34) * 6.0 + (v - 0.60) * 5.5 + turb * 1.4) * 1024.0) | 0) & SIN_MASK];
        var wave = 0.5 + 0.30 * ring1 + 0.20 * ring2;
        dM[p] = packRgb(68 + wave * 46 + turb * 18, 148 + wave * 54 + turb * 22, 162 + wave * 56 + turb * 20);
        dB[p] = packGray(92 + wave * 132);
        dR[p] = packGray(140 + (1.0 - wave) * 45);
      }
    }
    return {
      map: commitSurface(THREE, sM, true, 1, 1, false),
      bumpMap: commitSurface(THREE, sB, false, 1, 1, false),
      roughnessMap: commitSurface(THREE, sR, false, 1, 1, false)
    };
  }

  function generateWindowGlassTextures(THREE) {
    ensureLuts();
    var w = 512, h = 512;
    var sM = allocSurface(w, h), sB = allocSurface(w, h), sR = allocSurface(w, h);
    var dM = sM.i32, dB = sB.i32, dR = sR.i32;
    var inv = 1.0 / 512.0;
    var p = 0;
    for (var y = 0; y < h; y++) {
      var cy = Math.abs(y * inv - 0.5) * 2.0;
      var cySq = cy * cy * 0.55;
      for (var x = 0; x < w; x++, p++) {
        var cx = Math.abs(x * inv - 0.5) * 2.0;
        var diag = fbmLut[(((y * 3 - x) & 511) << 9) + ((x * 7 + y * 4) & 511)];
        var dust = cx * cx * 0.55 + cySq - 0.42;
        if (dust < 0.0) dust = 0.0;
        dM[p] = packRgb(228 + diag * 14 + dust * 12, 240 + diag * 10 + dust * 8, 248 + diag * 7);
        dB[p] = packGray(126 + diag * 12);
        dR[p] = packGray(90 + diag * 55 + dust * 165);
      }
    }
    return {
      map: commitSurface(THREE, sM, true, 1, 1, true),
      bumpMap: commitSurface(THREE, sB, false, 1, 1, true),
      roughnessMap: commitSurface(THREE, sR, false, 1, 1, true)
    };
  }

  function generateCeramicPotTextures(THREE) {
    ensureLuts();
    var w = 512, h = 512;
    var sM = allocSurface(w, h), sB = allocSurface(w, h), sR = allocSurface(w, h);
    var dM = sM.i32, dB = sB.i32, dR = sR.i32;
    var inv = 1.0 / 512.0;
    var p = 0;
    for (var y = 0; y < h; y++) {
      var v = y * inv;
      var rib = 0.5 + 0.5 * sinLut[(y * 52) & SIN_MASK];
      var edgeZone = (v < 0.24 ? (0.24 - v) * 2.4 : 0.0) + (v > 0.72 ? (v - 0.72) * 2.2 : 0.0);
      var gyRow = y << 9;
      var f1Row = y << 9;
      var f2Row = (((y * 2) + 137) & 511) << 9;
      for (var x = 0; x < w; x++, p++) {
        var f1 = fbmLut[f1Row + x];
        var f2 = fbmLut[f2Row + (((x * 3) + 211) & 511)];
        var gr = grainLut[gyRow + x] - 0.5;
        var calc = (f1 * 0.7 + f2 * 0.5 + edgeZone * 0.55 - 0.68) * 1.45;
        if (calc < 0.0) calc = 0.0; else if (calc > 0.62) calc = 0.62;
        var br = 168 + (f1 - 0.5) * 26 + rib * 8 + gr * 14;
        var bg = 92 + (f1 - 0.5) * 16 + rib * 5 + gr * 10;
        var bb = 62 + (f1 - 0.5) * 12 + rib * 4 + gr * 8;
        dM[p] = packRgb(br * (1.0 - calc) + 224 * calc, bg * (1.0 - calc) + 216 * calc, bb * (1.0 - calc) + 202 * calc);
        dB[p] = packGray(112 + rib * 42 + f2 * 48 + gr * 34);
        dR[p] = packGray(222 + calc * 24 + gr * 14);
      }
    }
    return {
      map: commitSurface(THREE, sM, true, 1, 1, false),
      bumpMap: commitSurface(THREE, sB, false, 1, 1, false),
      roughnessMap: commitSurface(THREE, sR, false, 1, 1, false)
    };
  }

  function generateWoodenRulerTextures(THREE) {
    ensureLuts();
    var w = 512, h = 128;
    var sM = allocSurface(w, h), sB = allocSurface(w, h), sR = allocSurface(w, h);
    var dM = sM.i32, dB = sB.i32, dR = sR.i32;
    var p = 0;
    for (var y = 0; y < h; y++) {
      var v = y / 128.0;
      var fRow = ((y * 12) & 511) << 9;
      for (var x = 0; x < w; x++, p++) {
        var u = x / 512.0;
        var fiber = fbmLut[fRow + ((x * 4) & 511)];
        var r = 208 + (fiber - 0.5) * 26;
        var g = 166 + (fiber - 0.5) * 22;
        var b = 108 + (fiber - 0.5) * 16;
        var bump = 136 + fiber * 28;
        if (u > 0.04 && u < 0.96) {
          var tickPos = (u - 0.04) / 0.92 * 60.0;
          var nearest = Math.round(tickPos);
          var tickLen = (nearest % 10 === 0) ? 0.30 : ((nearest % 5 === 0) ? 0.21 : 0.13);
          if (Math.abs(tickPos - nearest) < 0.13 && v < tickLen) {
            r = 74; g = 52; b = 34; bump = 64;
          }
        }
        dM[p] = packRgb(r, g, b);
        dB[p] = packGray(bump);
        dR[p] = packGray(178);
      }
    }
    return {
      map: commitSurface(THREE, sM, true, 1, 1, true),
      bumpMap: commitSurface(THREE, sB, false, 1, 1, true),
      roughnessMap: commitSurface(THREE, sR, false, 1, 1, true)
    };
  }

  // -------------------------------------------------------------------------
  // 13. レンガ2種(室内腰壁/屋外小道)一括 ＆ 漆喰袖壁 (512×512)
  // -------------------------------------------------------------------------
  function generateBothBrickSets(THREE) {
    ensureLuts();
    var w = 512, h = 512;
    var sMW = allocSurface(w, h), sMP = allocSurface(w, h);
    var sB = allocSurface(w, h), sR = allocSurface(w, h);
    var dMW = sMW.i32, dMP = sMP.i32, dB = sB.i32, dR = sR.i32;
    var p = 0;

    for (var y = 0; y < h; y++) {
      var rowIdx = y >> 6;
      var ry = y & 63;
      var xShift = (rowIdx & 1) ? 64 : 0;
      var mortarY = (ry < 5 || ry > 59);
      var gyRow = y << 9;
      var fRow = ((y * 6) & 511) << 9;
      for (var x = 0; x < w; x++, p++) {
        var xs = x + xShift;
        var cx = xs & 127;
        var gr = grainLut[gyRow + x];
        var noise = fbmLut[fRow + ((x * 6) & 511)];
        if (mortarY || cx < 5 || cx > 122) {
          var mg = (gr - 0.5) * 22;
          dMW[p] = packRgb(142 + mg, 132 + mg, 116 + mg);
          dMP[p] = packRgb(156 + mg, 146 + mg, 128 + mg);
          dB[p] = packGray(52 + gr * 30);
          dR[p] = packGray(238);
        } else {
          var colIdx = (xs >> 7) & 7;
          var bHash = hashByteLut[(rowIdx << 9) + (colIdx * 37)] * 0.0039;
          var nz = (noise - 0.5) * 32 + (gr - 0.5) * 14;
          dMW[p] = packRgb(138 + bHash * 28 + nz, 72 + bHash * 16 + nz * 0.65, 52 + bHash * 12 + nz * 0.55);
          dMP[p] = packRgb(152 + bHash * 26 + nz, 92 + bHash * 16 + nz * 0.65, 68 + bHash * 12 + nz * 0.55);
          dB[p] = packGray(152 + noise * 56 + gr * 30);
          dR[p] = packGray(196 + (1.0 - noise) * 38);
        }
      }
    }
    var bW = commitSurface(THREE, sB, false, 4, 2, false);
    var rW = commitSurface(THREE, sR, false, 4, 2, false);
    var bP = bW.clone(); bP.repeat.set(10, 2); bP.needsUpdate = true;
    var rP = rW.clone(); rP.repeat.set(10, 2); rP.needsUpdate = true;
    return {
      wall: { map: commitSurface(THREE, sMW, true, 4, 2, false), bumpMap: bW, roughnessMap: rW },
      walkway: { map: commitSurface(THREE, sMP, true, 10, 2, false), bumpMap: bP, roughnessMap: rP }
    };
  }

  function generateBrickWallTextures(THREE) {
    return generateBothBrickSets(THREE).wall;
  }

  function generatePlasterWallTextures(THREE) {
    ensureLuts();
    var w = 512, h = 512;
    var sM = allocSurface(w, h), sB = allocSurface(w, h), sR = allocSurface(w, h);
    var dM = sM.i32, dB = sB.i32, dR = sR.i32;
    var p = 0;
    for (var y = 0; y < h; y++) {
      var gyRow = y << 9;
      var tRow = ((y * 5) & 511) << 9;
      var fRow = ((y * 16 + 70) & 511) << 9;
      for (var x = 0; x < w; x++, p++) {
        var trowel = fbmLut[tRow + ((x * 5) & 511)];
        var fine = fbmLut[fRow + ((x * 16 + 50) & 511)];
        var gr = (grainLut[gyRow + x] - 0.5) * 9.0;
        var d = (trowel - 0.5) * 18 + (fine - 0.5) * 10 + gr;
        dM[p] = packRgb(208 + d, 198 + d * 0.94, 180 + d * 0.86);
        dB[p] = packGray(118 + trowel * 42 + fine * 32 + gr);
        dR[p] = packGray(224 + (1.0 - trowel) * 22);
      }
    }
    return {
      map: commitSurface(THREE, sM, true, 2, 2, false),
      bumpMap: commitSurface(THREE, sB, false, 2, 2, false),
      roughnessMap: commitSurface(THREE, sR, false, 2, 2, false)
    };
  }

  // -------------------------------------------------------------------------
  // 14. 屋外専用4素材：芝土・樹皮・複葉クラスター・自然庭石 (各 512×512)
  // -------------------------------------------------------------------------
  function generateGrassFoliageTextures(THREE) {
    ensureLuts();
    var w = 512, h = 512;
    var sM = allocSurface(w, h), sB = allocSurface(w, h), sR = allocSurface(w, h);
    var dM = sM.i32, dB = sB.i32, dR = sR.i32;
    var p = 0;
    for (var y = 0; y < h; y++) {
      var gyRow = y << 9;
      var f1Row = ((y * 4) & 511) << 9;
      var f2Row = ((y * 16 + 50) & 511) << 9;
      for (var x = 0; x < w; x++, p++) {
        var f1 = fbmLut[f1Row + ((x * 4) & 511)];
        var f2 = fbmLut[f2Row + ((x * 16 + 180) & 511)];
        var blade = grainLut[gyRow + x];
        var soilMix = f1 < 0.30 ? (0.30 - f1) * 2.1 : 0.0;
        var gr = 48 + f2 * 46 + blade * 20;
        var gg = 92 + f2 * 60 + blade * 24;
        var gb = 34 + f2 * 24 + blade * 12;
        dM[p] = packRgb(gr * (1.0 - soilMix) + (92 + blade * 22) * soilMix, gg * (1.0 - soilMix) + (68 + blade * 16) * soilMix, gb * (1.0 - soilMix) + (44 + blade * 12) * soilMix);
        dB[p] = packGray(96 + f2 * 96 + blade * 46);
        dR[p] = packGray(192 + soilMix * 46);
      }
    }
    return {
      map: commitSurface(THREE, sM, true, 6, 4, false),
      bumpMap: commitSurface(THREE, sB, false, 6, 4, false),
      roughnessMap: commitSurface(THREE, sR, false, 6, 4, false)
    };
  }

  function generateTreeBarkTextures(THREE) {
    ensureLuts();
    var w = 512, h = 512;
    var sM = allocSurface(w, h), sB = allocSurface(w, h), sR = allocSurface(w, h);
    var dM = sM.i32, dB = sB.i32, dR = sR.i32;
    var inv = 1.0 / 512.0;
    var p = 0;
    for (var y = 0; y < h; y++) {
      var gyRow = y << 9;
      var wRow = ((y * 3) & 511) << 9;
      var pRow = ((y * 9) & 511) << 9;
      var mRow = ((y * 7 + 310) & 511) << 9;
      for (var x = 0; x < w; x++, p++) {
        var u = x * inv;
        var warp = fbmLut[wRow + ((x * 4) & 511)] * 0.16;
        var furrow = Math.abs(sinLut[(((u + warp) * 7168.0) | 0) & SIN_MASK]);
        var ridge = powArchLut[(furrow * 255.0) | 0];
        var plate = fbmLut[pRow + ((x * 22) & 511)];
        var gr = grainLut[gyRow + x] - 0.5;
        var t = ridge * 0.72 + plate * 0.28 + gr * 0.08;
        if (t < 0.0) t = 0.0; else if (t > 1.0) t = 1.0;

        var r = 42 + 62 * t, g = 32 + 52 * t, b = 24 + 42 * t;
        var moss = fbmLut[mRow + ((x * 7 + 190) & 511)];
        if (moss > 0.66 && ridge > 0.35) {
          var mMix = Math.min(0.75, (moss - 0.66) * 3.2);
          r = r * (1.0 - mMix) + 88 * mMix;
          g = g * (1.0 - mMix) + 112 * mMix;
          b = b * (1.0 - mMix) + 74 * mMix;
        }
        dM[p] = packRgb(r, g, b);
        dB[p] = packGray(40 + ridge * 175 + plate * 32);
        dR[p] = packGray(228 + (1.0 - ridge) * 24);
      }
    }
    return {
      map: commitSurface(THREE, sM, true, 2, 2, false),
      bumpMap: commitSurface(THREE, sB, false, 2, 2, false),
      roughnessMap: commitSurface(THREE, sR, false, 2, 2, false)
    };
  }

  function generateBothFoliageLeafSets(THREE) {
    ensureLuts();
    var w = 512, h = 512;
    var sM0 = allocSurface(w, h), sM1 = allocSurface(w, h);
    var sB = allocSurface(w, h), sR = allocSurface(w, h);
    var dM0 = sM0.i32, dM1 = sM1.i32, dB = sB.i32, dR = sR.i32;
    var inv = 1.0 / 512.0;

    // セルごとのランダム位置・回転角テーブル(32×32)を事前計算し、格子模様を完全に排除した自然複葉クラスターを生成
    var jxLut = new Float32Array(1024), jyLut = new Float32Array(1024);
    var caLut = new Float32Array(1024), saLut = new Float32Array(1024);
    for (var k = 0; k < 1024; k++) {
      jxLut[k] = (hash2D(k & 31, k >> 5, 2503) - 0.5) * 0.62;
      jyLut[k] = (hash2D(k & 31, k >> 5, 2551) - 0.5) * 0.62;
      var ang = hash2D(k & 31, k >> 5, 2593) * 6.2831853;
      caLut[k] = Math.cos(ang);
      saLut[k] = Math.sin(ang);
    }

    var p = 0;
    for (var y = 0; y < h; y++) {
      var v = y * inv;
      var gyRow = y << 9;
      var f1Row = y << 9;
      var f2Row = (((y * 3) + 113) & 511) << 9;

      for (var x = 0; x < w; x++, p++) {
        var u = x * inv;
        var warpU = (fbmLut[f1Row + x] - 0.5) * 0.18;
        var warpV = (fbmLut[f2Row + (((x * 3) + 79) & 511)] - 0.5) * 0.18;

        var bestH = 0.0;
        var vein = 0.0;
        for (var layer = 0; layer < 3; layer++) {
          var freq = layer === 0 ? 8.0 : (layer === 1 ? 12.0 : 16.0);
          var gu = (u + warpU + layer * 0.37) * freq;
          var gv = (v + warpV + layer * 0.29) * freq;
          var ci = gu | 0;
          var cj = gv | 0;
          var key = (((cj + layer * 11) & 31) << 5) | ((ci + layer * 7) & 31);
          var fu = gu - ci - 0.5 + jxLut[key];
          var fv = gv - cj - 0.5 + jyLut[key];
          var ca = caLut[key], sa = saLut[key];
          var lu = (fu * ca + fv * sa) * 1.25;
          var lv = (-fu * sa + fv * ca) * 2.05;
          var d2 = lu * lu + lv * lv;
          if (d2 < 0.62) {
            var hVal = (0.62 - d2) * 1.62;
            if (hVal > bestH) {
              bestH = hVal;
              vein = (Math.abs(lv) < 0.10 && Math.abs(lu) < 0.55) ? 0.16 : 0.0;
            }
          }
        }

        var macro = fbmLut[f1Row + x];
        var meso = fbmLut[f2Row + (((x * 3) + 79) & 511)];
        var gr = grainLut[gyRow + x] - 0.5;
        var t = bestH * 0.54 + macro * 0.28 + meso * 0.18 + vein + gr * 0.07;
        if (t < 0.0) t = 0.0; else if (t > 1.0) t = 1.0;

        var lr = 26 + 62 * t, lg = 58 + 80 * t, lb = 24 + 24 * t;
        dM0[p] = packRgb(lr, lg, lb);
        dM1[p] = packRgb(lr * 1.52, lg * 1.48, lb * 1.45);
        dB[p] = packGray(56 + bestH * 155 + vein * 140);
        dR[p] = packGray(178 + (1.0 - t) * 58);
      }
    }
    var bTex = commitSurface(THREE, sB, false, 2, 2, false);
    var rTex = commitSurface(THREE, sR, false, 2, 2, false);
    return {
      standard: { map: commitSurface(THREE, sM0, true, 2, 2, false), bumpMap: bTex, roughnessMap: rTex },
      instanced: { map: commitSurface(THREE, sM1, true, 2, 2, false), bumpMap: bTex, roughnessMap: rTex }
    };
  }

  function generateFoliageLeafTextures(THREE) {
    return generateBothFoliageLeafSets(THREE).standard;
  }

  function generateGardenRockTextures(THREE) {
    ensureLuts();
    var w = 512, h = 512;
    var sM = allocSurface(w, h), sB = allocSurface(w, h), sR = allocSurface(w, h);
    var dM = sM.i32, dB = sB.i32, dR = sR.i32;
    var inv = 1.0 / 512.0;
    var p = 0;
    for (var y = 0; y < h; y++) {
      var v = y * inv;
      var soilBase = v > 0.58 ? (v - 0.58) * 2.38 : 0.0;
      var m1Row = y << 9;
      var m2Row = (((y * 3) + 120) & 511) << 9;
      var hRow = (y >> 1) << 9;
      for (var x = 0; x < w; x++, p++) {
        var macro = fbmLut[m1Row + x];
        var meso = fbmLut[m2Row + (((x * 3) + 80) & 511)];
        var cry = hashByteLut[hRow + (x >> 1)];
        var spec = cry > 86 ? 18 : (cry < -86 ? -20 : 0);

        var r = 96 + macro * 36 + meso * 14 + spec;
        var g = 98 + macro * 34 + meso * 12 + spec;
        var b = 94 + macro * 30 + meso * 12 + spec * 0.9;

        var damp = soilBase * (0.65 + macro * 0.6);
        if (damp > 0.75) damp = 0.75;
        if (damp > 0.0) {
          r = r * (1.0 - damp) + 58 * damp;
          g = g * (1.0 - damp) + 48 * damp;
          b = b * (1.0 - damp) + 36 * damp;
        }
        if (macro > 0.58 && v > 0.42) {
          var moss = Math.min(0.48, (macro - 0.58) * 2.2);
          r = r * (1.0 - moss) + 64 * moss;
          g = g * (1.0 - moss) + 92 * moss;
          b = b * (1.0 - moss) + 48 * moss;
        }
        dM[p] = packRgb(r, g, b);
        dB[p] = packGray(92 + meso * 96 + spec * 1.6);
        dR[p] = packGray(212 + damp * 28 - (cry > 98 ? 24 : 0));
      }
    }
    return {
      map: commitSurface(THREE, sM, true, 1, 1, false),
      bumpMap: commitSurface(THREE, sB, false, 1, 1, false),
      roughnessMap: commitSurface(THREE, sR, false, 1, 1, false)
    };
  }

  // -------------------------------------------------------------------------
  // 15. 立体雲と西日ハローのある放課後の空ドーム (1024×512)
  // -------------------------------------------------------------------------
  function generateSkyGradientTexture(THREE) {
    ensureLuts();
    var w = 1024, h = 512;
    var surf = allocSurface(w, h);
    var d = surf.i32;
    var sunU = 0.28;
    var sunV = 0.43;

    // 雲密度と雲陰影を 257×129 で評価し滑らかに双線形補間（ブロックノイズゼロ＋16倍高速）
    var cw = 257, ch = 129;
    var cAlphaGrid = new Float32Array(cw * ch);
    var cLitGrid = new Float32Array(cw * ch);
    for (var cy = 0; cy < ch; cy++) {
      var cvNorm = cy / 128.0;
      if (cvNorm > 0.11 && cvNorm < 0.54) {
        var bandMask = sinLut[(((cvNorm - 0.11) / 0.43 * 512.0) | 0) & SIN_MASK];
        var vn = (cvNorm - 0.11) / 0.43;
        var cv = (cvNorm - 0.09) * 4.5 * (1.0 + vn * vn * 2.5);
        var thresh = 0.51 - bandMask * 0.07;
        var dvC = (cvNorm - sunV) * 1.15;
        var rowC = cy * cw;
        for (var cx = 0; cx < cw; cx++) {
          var cuNorm = (cx % 256) / 256.0;
          var duC = cuNorm - sunU;
          if (duC > 0.5) duC -= 1.0; else if (duC < -0.5) duC += 1.0;
          var cu = cuNorm * 3.0;
          var cBase = sampleFbm(cu, cv);
          var cDet = sampleFbm(cu * 2.7 + 0.33, cv * 2.4 + 0.19);
          var dens = cBase * 0.68 + cDet * 0.32;
          if (dens > thresh) {
            var ca = (dens - thresh) * 3.4 * bandMask;
            if (ca > 0.92) ca = 0.92;
            cAlphaGrid[rowC + cx] = ca;
            var cAbv = sampleFbm(cu - duC * 0.06, cv - 0.06);
            var sunD2C = duC * duC * 2.2 + dvC * dvC;
            var lit = 0.52 + (cBase - cAbv) * 3.1 + 0.34 / (1.0 + sunD2C * 14.0);
            if (lit < 0.0) lit = 0.0; else if (lit > 1.0) lit = 1.0;
            cLitGrid[rowC + cx] = lit;
          }
        }
      }
    }

    var p = 0;
    for (var y = 0; y < h; y++) {
      var v = y / 511.0;
      var skyR, skyG, skyB;
      if (v < 0.26) {
        var t0 = v / 0.26;
        skyR = 27 + 50 * t0; skyG = 59 + 71 * t0; skyB = 102 + 82 * t0;
      } else if (v < 0.47) {
        var t1 = (v - 0.26) / 0.21;
        skyR = 77 + 119 * t1; skyG = 130 + 34 * t1; skyB = 184 - 32 * t1;
      } else if (v < 0.56) {
        var t2 = (v - 0.47) / 0.09;
        skyR = 196 + 30 * t2; skyG = 164 - 4 * t2; skyB = 152 - 54 * t2;
      } else {
        var t3 = Math.min(1.0, (v - 0.56) * 4.0);
        skyR = 226 - 114 * t3; skyG = 160 - 68 * t3; skyB = 98 - 24 * t3;
      }

      var dv = (v - sunV) * 1.15;
      var dvSq = dv * dv;
      var cy0 = y >> 2;
      var ty = (y & 3) * 0.25;
      var cRow0 = cy0 * cw;
      var cRow1 = cRow0 + cw;

      for (var gx = 0; gx < 256; gx++) {
        var aL = cAlphaGrid[cRow0 + gx] + (cAlphaGrid[cRow1 + gx] - cAlphaGrid[cRow0 + gx]) * ty;
        var aR = cAlphaGrid[cRow0 + gx + 1] + (cAlphaGrid[cRow1 + gx + 1] - cAlphaGrid[cRow0 + gx + 1]) * ty;
        var da = (aR - aL) * 0.25;
        var lL = cLitGrid[cRow0 + gx] + (cLitGrid[cRow1 + gx] - cLitGrid[cRow0 + gx]) * ty;
        var lR = cLitGrid[cRow0 + gx + 1] + (cLitGrid[cRow1 + gx + 1] - cLitGrid[cRow0 + gx + 1]) * ty;
        var dl = (lR - lL) * 0.25;
        var xBase = gx << 2;

        for (var sub = 0; sub < 4; sub++, p++) {
          var u = (xBase + sub) * 0.0009765625;
          var du = u - sunU;
          if (du > 0.5) du -= 1.0; else if (du < -0.5) du += 1.0;
          var sunD2 = du * du * 2.2 + dvSq;
          var halo = 0.65 / (1.0 + sunD2 * 26.0) + 0.45 / (1.0 + sunD2 * 180.0);
          var r = skyR + halo * 94.0;
          var g = skyG + halo * 68.0;
          var b = skyB + halo * 28.0;

          var cAlpha = aL + da * sub;
          if (cAlpha > 0.002) {
            var lit = lL + dl * sub;
            r = r * (1.0 - cAlpha) + (94 + 161 * lit) * cAlpha;
            g = g * (1.0 - cAlpha) + (104 + 126 * lit) * cAlpha;
            b = b * (1.0 - cAlpha) + (130 + 64 * lit) * cAlpha;
          }
          d[p] = packRgb(r, g, b);
        }
      }
    }
    return commitSurface(THREE, surf, true, 1, 1, false);
  }

  // -------------------------------------------------------------------------
  // 16. 接触影（Contact AO）2段減衰テクスチャ（'rect' / 'round' / 'capsule'）
  // -------------------------------------------------------------------------
  function generateContactAOTexture(THREE, shapeType, innerRatioX, innerRatioZ) {
    var size = 256;
    var surf = allocSurface(size, size);
    var d = surf.i32;
    var irx = typeof innerRatioX === 'number' ? innerRatioX : (shapeType === 'rect' ? 0.82 : (shapeType === 'capsule' ? 0.36 : 0.52));
    var irz = typeof innerRatioZ === 'number' ? innerRatioZ : (shapeType === 'rect' ? 0.82 : (shapeType === 'capsule' ? 0.80 : 0.52));
    var denomX = Math.max(0.01, 1.0 - irx);
    var denomZ = Math.max(0.01, 1.0 - irz);
    var capScaleY = 1.0 / Math.max(0.05, 1.0 - irz);
    var invMax = 2.0 / 255.0;
    var p = 0;

    for (var y = 0; y < size; y++) {
      var ny = y * invMax - 1.0;
      for (var x = 0; x < size; x++, p++) {
        var nx = x * invMax - 1.0;
        var q;
        if (shapeType === 'rect') {
          var qx = Math.max(0.0, Math.abs(nx) - irx) / denomX;
          var qz = Math.max(0.0, Math.abs(ny) - irz) / denomZ;
          q = Math.min(1.0, Math.sqrt(qx * qx + qz * qz));
        } else if (shapeType === 'capsule') {
          var clampedY = ny < -irz ? -irz : (ny > irz ? irz : ny);
          var dyCap = (ny - clampedY) * capScaleY;
          var rCap = Math.sqrt(nx * nx + dyCap * dyCap);
          q = Math.min(1.0, Math.max(0.0, rCap - irx) / denomX);
        } else {
          var r = Math.sqrt(nx * nx + ny * ny);
          q = Math.min(1.0, Math.max(0.0, r - irx) / denomX);
        }
        var omt = 1.0 - q;
        var alpha = omt * Math.sqrt(omt) * (0.85 + 0.15 * omt);
        var aByte = (alpha * 228.0) | 0;
        if (aByte > 255) aByte = 255;
        d[p] = (aByte << 24) | (6 << 16) | (10 << 8) | 16;
      }
    }
    surf.ctx.putImageData(surf.img, 0, 0);
    var tex = new THREE.CanvasTexture(surf.canvas);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  // -------------------------------------------------------------------------
  // 全マテリアルセット一括生成（250ms以内・室内外異種流用ゼロ）
  // -------------------------------------------------------------------------
  function createAllMaterialSets(THREE) {
    var floorMaps = generateFloorStoneTextures(THREE);
    var plankMapSets = generateDeskWoodPlankSet(THREE);
    var deskWoodPlanks = plankMapSets.map(function (pm) {
      return new THREE.MeshStandardMaterial({
        map: pm.map,
        bumpMap: pm.bumpMap,
        bumpScale: 0.024,
        roughnessMap: pm.roughnessMap,
        roughness: 0.44,
        metalness: 0.02,
        envMapIntensity: 0.72
      });
    });

    var paperMaps = generateNotebookPaperTextures(THREE);
    var pageEdgeMaps = generateNotebookPageEdgeTextures(THREE);
    var cedarMaps = generateCedarConeTextures(THREE);
    var lacquerSets = generateBothPencilLacquerTextures(THREE);
    var graphiteSets = generateAllGraphiteSets(THREE);
    var rubberSets = generateAllRubberSets(THREE);
    var sleeveSets = generateBothEraserSleeveSets(THREE);
    var clothSets = generateAllClothSets(THREE);
    var metalSets = generateBothMetalSets(THREE);

    var waterMaps = generateWaterRippleTextures(THREE);
    var windowGlassMaps = generateWindowGlassTextures(THREE);
    var ceramicPotMaps = generateCeramicPotTextures(THREE);
    var rulerMaps = generateWoodenRulerTextures(THREE);

    var brickSets = generateBothBrickSets(THREE);
    var plasterMaps = generatePlasterWallTextures(THREE);
    var grassMaps = generateGrassFoliageTextures(THREE);
    var treeBarkMaps = generateTreeBarkTextures(THREE);
    var foliageSets = generateBothFoliageLeafSets(THREE);
    var gardenRockMaps = generateGardenRockTextures(THREE);

    var aoRoundTex = generateContactAOTexture(THREE, 'round', 0.52, 0.52);
    var aoRectTex = generateContactAOTexture(THREE, 'rect', 0.82, 0.82);
    var aoCapsuleTex = generateContactAOTexture(THREE, 'capsule', 0.36, 0.80);
    var skyTex = generateSkyGradientTexture(THREE);

    var coloredHexes = [0x2454A4, 0xE29C24, 0xC8382B, 0x3C8846, 0x6E4998, 0xB67C32, 0x3B92B8];
    var coloredPencilMaterials = coloredHexes.map(function (hex) {
      return new THREE.MeshStandardMaterial({
        color: hex,
        bumpMap: lacquerSets.player.bumpMap,
        bumpScale: 0.004,
        roughnessMap: lacquerSets.player.roughnessMap,
        roughness: 0.22,
        metalness: 0.04,
        envMapIntensity: 1.15
      });
    });

    var materials = {
      floorStone: new THREE.MeshStandardMaterial({
        map: floorMaps.map, bumpMap: floorMaps.bumpMap, bumpScale: 0.028,
        roughnessMap: floorMaps.roughnessMap, roughness: 0.78, metalness: 0.04, envMapIntensity: 0.38
      }),
      deskWood: deskWoodPlanks[0],
      deskWoodPlanks: deskWoodPlanks,
      deskGrooveDark: new THREE.MeshStandardMaterial({
        map: plankMapSets[1].map, color: 0x382012, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.12
      }),
      cedarCone: new THREE.MeshStandardMaterial({
        map: cedarMaps.map, bumpMap: cedarMaps.bumpMap, bumpScale: 0.032,
        roughnessMap: cedarMaps.roughnessMap, roughness: 0.86, metalness: 0.0, envMapIntensity: 0.20
      }),
      playerPencilBody: new THREE.MeshStandardMaterial({
        map: lacquerSets.player.map, bumpMap: lacquerSets.player.bumpMap, bumpScale: 0.004,
        roughnessMap: lacquerSets.player.roughnessMap, roughness: 0.19, metalness: 0.04, envMapIntensity: 1.20
      }),
      playerCrownIvory: new THREE.MeshStandardMaterial({
        color: 0xECE4CE, bumpMap: lacquerSets.player.bumpMap, bumpScale: 0.003,
        roughnessMap: lacquerSets.player.roughnessMap, roughness: 0.18, metalness: 0.04, envMapIntensity: 1.18
      }),
      foePencilBody: new THREE.MeshStandardMaterial({
        map: lacquerSets.foe.map, bumpMap: lacquerSets.foe.bumpMap, bumpScale: 0.004,
        roughnessMap: lacquerSets.foe.roughnessMap, roughness: 0.19, metalness: 0.04, envMapIntensity: 1.20
      }),
      notebookPaper: new THREE.MeshStandardMaterial({
        map: paperMaps.map, bumpMap: paperMaps.bumpMap, bumpScale: 0.030,
        roughnessMap: paperMaps.roughnessMap, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.22
      }),
      notebookPageEdge: new THREE.MeshStandardMaterial({
        map: pageEdgeMaps.map, bumpMap: pageEdgeMaps.bumpMap, bumpScale: 0.038,
        roughnessMap: pageEdgeMaps.roughnessMap, roughness: 0.94, metalness: 0.0, envMapIntensity: 0.20
      }),
      brickWall: new THREE.MeshStandardMaterial({
        map: brickSets.wall.map, bumpMap: brickSets.wall.bumpMap, bumpScale: 0.055,
        roughnessMap: brickSets.wall.roughnessMap, roughness: 0.86, metalness: 0.02, envMapIntensity: 0.22
      }),
      plasterWall: new THREE.MeshStandardMaterial({
        map: plasterMaps.map, bumpMap: plasterMaps.bumpMap, bumpScale: 0.022,
        roughnessMap: plasterMaps.roughnessMap, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.20
      }),
      walkwayBrick: new THREE.MeshStandardMaterial({
        map: brickSets.walkway.map, bumpMap: brickSets.walkway.bumpMap, bumpScale: 0.050,
        roughnessMap: brickSets.walkway.roughnessMap, roughness: 0.86, metalness: 0.02, envMapIntensity: 0.24
      }),
      courtyardGrass: new THREE.MeshStandardMaterial({
        map: grassMaps.map, bumpMap: grassMaps.bumpMap, bumpScale: 0.075,
        roughnessMap: grassMaps.roughnessMap, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.24
      }),
      treeBark: new THREE.MeshStandardMaterial({
        map: treeBarkMaps.map, bumpMap: treeBarkMaps.bumpMap, bumpScale: 0.085,
        roughnessMap: treeBarkMaps.roughnessMap, roughness: 0.93, metalness: 0.0, envMapIntensity: 0.18
      }),
      foliageLeaf: new THREE.MeshStandardMaterial({
        map: foliageSets.standard.map, bumpMap: foliageSets.standard.bumpMap, bumpScale: 0.065,
        roughnessMap: foliageSets.standard.roughnessMap, roughness: 0.58, metalness: 0.0, envMapIntensity: 0.45,
        side: THREE.DoubleSide
      }),
      foliageLeafInstBase: new THREE.MeshStandardMaterial({
        map: foliageSets.instanced.map, bumpMap: foliageSets.instanced.bumpMap, bumpScale: 0.065,
        roughnessMap: foliageSets.instanced.roughnessMap, roughness: 0.58, metalness: 0.0, envMapIntensity: 0.45
      }),
      gardenRock: new THREE.MeshStandardMaterial({
        map: gardenRockMaps.map, bumpMap: gardenRockMaps.bumpMap, bumpScale: 0.060,
        roughnessMap: gardenRockMaps.roughnessMap, roughness: 0.86, metalness: 0.02, envMapIntensity: 0.24
      }),
      notebookCoverCloth: new THREE.MeshStandardMaterial({
        map: clothSets.cover.map, bumpMap: clothSets.cover.bumpMap, bumpScale: 0.024,
        roughnessMap: clothSets.cover.roughnessMap, roughness: 0.84, metalness: 0.02, envMapIntensity: 0.28
      }),
      penPouchCloth: new THREE.MeshStandardMaterial({
        map: clothSets.pouch.map, bumpMap: clothSets.pouch.bumpMap, bumpScale: 0.030,
        roughnessMap: clothSets.pouch.roughnessMap, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.24
      }),
      pouchLiningCloth: new THREE.MeshStandardMaterial({
        map: clothSets.lining.map, bumpMap: clothSets.lining.bumpMap, bumpScale: 0.020,
        roughnessMap: clothSets.lining.roughnessMap, roughness: 0.94, metalness: 0.0, envMapIntensity: 0.08,
        side: THREE.DoubleSide
      }),
      curtainFabric: new THREE.MeshStandardMaterial({
        map: clothSets.curtain.map, bumpMap: clothSets.curtain.bumpMap, bumpScale: 0.022,
        roughnessMap: clothSets.curtain.roughnessMap, roughness: 0.86, metalness: 0.0,
        emissive: new THREE.Color(0xFFE3B8), emissiveIntensity: 0.12,
        envMapIntensity: 0.24, side: THREE.DoubleSide
      }),
      playerEraserSleeve: new THREE.MeshStandardMaterial({
        map: sleeveSets.player.map, bumpMap: sleeveSets.player.bumpMap, bumpScale: 0.010,
        roughnessMap: sleeveSets.player.roughnessMap, roughness: 0.42, metalness: 0.02, envMapIntensity: 0.55
      }),
      foeEraserSleeve: new THREE.MeshStandardMaterial({
        map: sleeveSets.foe.map, bumpMap: sleeveSets.foe.bumpMap, bumpScale: 0.010,
        roughnessMap: sleeveSets.foe.roughnessMap, roughness: 0.42, metalness: 0.02, envMapIntensity: 0.55
      }),
      spiralSilverMetal: new THREE.MeshStandardMaterial({
        map: metalSets.silver.map, bumpMap: metalSets.silver.bumpMap, bumpScale: 0.008,
        roughnessMap: metalSets.silver.roughnessMap, metalnessMap: metalSets.silver.metalnessMap,
        roughness: 0.22, metalness: 0.92, envMapIntensity: 1.35
      }),
      ferruleBrassMetal: new THREE.MeshStandardMaterial({
        map: metalSets.brass.map, bumpMap: metalSets.brass.bumpMap, bumpScale: 0.010,
        roughnessMap: metalSets.brass.roughnessMap, metalnessMap: metalSets.brass.metalnessMap,
        roughness: 0.22, metalness: 0.90, envMapIntensity: 1.35
      }),
      rinseGlassCup: new THREE.MeshStandardMaterial({
        color: 0xDCF0F7, bumpMap: windowGlassMaps.bumpMap, bumpScale: 0.004,
        roughnessMap: windowGlassMaps.roughnessMap,
        transparent: true, opacity: 0.32, roughness: 0.06, metalness: 0.08,
        envMapIntensity: 1.65, depthWrite: false, side: THREE.DoubleSide
      }),
      rinseWater: new THREE.MeshStandardMaterial({
        map: waterMaps.map, bumpMap: waterMaps.bumpMap, bumpScale: 0.028,
        roughnessMap: waterMaps.roughnessMap, roughness: 0.05, metalness: 0.08,
        envMapIntensity: 1.50, transparent: true, opacity: 0.78
      }),
      windowGlass: new THREE.MeshStandardMaterial({
        map: windowGlassMaps.map, roughnessMap: windowGlassMaps.roughnessMap,
        color: 0xE6F2FA, transparent: true, opacity: 0.13, roughness: 0.07, metalness: 0.10,
        envMapIntensity: 1.45, depthWrite: false
      }),
      ceramicPot: new THREE.MeshStandardMaterial({
        map: ceramicPotMaps.map, bumpMap: ceramicPotMaps.bumpMap, bumpScale: 0.040,
        roughnessMap: ceramicPotMaps.roughnessMap, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.22
      }),
      rulerWood: new THREE.MeshStandardMaterial({
        map: rulerMaps.map, bumpMap: rulerMaps.bumpMap, bumpScale: 0.016,
        roughnessMap: rulerMaps.roughnessMap, roughness: 0.52, metalness: 0.02, envMapIntensity: 0.50
      }),
      coloredPencilMaterials: coloredPencilMaterials,
      eraserRubber: new THREE.MeshStandardMaterial({
        map: rubberSets.eraser.map, bumpMap: rubberSets.eraser.bumpMap, bumpScale: 0.022,
        roughnessMap: rubberSets.eraser.roughnessMap, roughness: 0.68, metalness: 0.0,
        emissive: new THREE.Color(0xFFE0B2), emissiveMap: rubberSets.sssTex, emissiveIntensity: 0.13,
        envMapIntensity: 0.28
      }),
      eraserCrumbRubber: new THREE.MeshStandardMaterial({
        map: rubberSets.crumb.map, bumpMap: rubberSets.crumb.bumpMap, bumpScale: 0.024,
        roughnessMap: rubberSets.crumb.roughnessMap, roughness: 0.70, metalness: 0.0,
        emissive: new THREE.Color(0xFFE0B2), emissiveMap: rubberSets.sssTex, emissiveIntensity: 0.09,
        envMapIntensity: 0.25
      }),
      pinkCapRubber: new THREE.MeshStandardMaterial({
        map: rubberSets.pinkCap.map, bumpMap: rubberSets.pinkCap.bumpMap, bumpScale: 0.022,
        roughnessMap: rubberSets.pinkCap.roughnessMap, roughness: 0.74, metalness: 0.0,
        emissive: new THREE.Color(0xFFCCBC), emissiveMap: rubberSets.sssTex, emissiveIntensity: 0.08,
        envMapIntensity: 0.24
      }),
      playerGraphite: new THREE.MeshStandardMaterial({
        map: graphiteSets.player.map, bumpMap: graphiteSets.player.bumpMap, bumpScale: 0.026,
        roughnessMap: graphiteSets.player.roughnessMap, metalnessMap: graphiteSets.player.metalnessMap,
        roughness: 0.28, metalness: 0.46, envMapIntensity: 1.05
      }),
      foeGraphite: new THREE.MeshStandardMaterial({
        map: graphiteSets.foe.map, bumpMap: graphiteSets.foe.bumpMap, bumpScale: 0.026,
        roughnessMap: graphiteSets.foe.roughnessMap, metalnessMap: graphiteSets.foe.metalnessMap,
        roughness: 0.28, metalness: 0.46, envMapIntensity: 1.05
      }),
      blackoutGraphite: new THREE.MeshStandardMaterial({
        map: graphiteSets.blackout.map, bumpMap: graphiteSets.blackout.bumpMap, bumpScale: 0.028,
        roughnessMap: graphiteSets.blackout.roughnessMap, metalnessMap: graphiteSets.blackout.metalnessMap,
        roughness: 0.22, metalness: 0.58, envMapIntensity: 1.15
      }),
      distantBuildingWall: new THREE.MeshStandardMaterial({
        map: plasterMaps.map, color: 0x9E968C, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.18
      }),
      distantBuildingRoof: new THREE.MeshStandardMaterial({
        map: gardenRockMaps.map, color: 0x566070, roughness: 0.76, metalness: 0.06, envMapIntensity: 0.25
      }),
      distantHillRidge: new THREE.MeshStandardMaterial({
        map: foliageSets.standard.map, color: 0x5E7A64, roughness: 0.90, metalness: 0.0, envMapIntensity: 0.16
      }),
      skyDome: new THREE.MeshBasicMaterial({
        map: skyTex, side: THREE.BackSide, fog: false
      }),
      contactAORound: new THREE.MeshBasicMaterial({
        map: aoRoundTex, transparent: true, depthWrite: false, opacity: 0.82,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, toneMapped: false
      }),
      contactAORect: new THREE.MeshBasicMaterial({
        map: aoRectTex, transparent: true, depthWrite: false, opacity: 0.86,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, toneMapped: false
      }),
      contactAOCapsule: new THREE.MeshBasicMaterial({
        map: aoCapsuleTex, transparent: true, depthWrite: false, opacity: 0.84,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, toneMapped: false
      })
    };

    return {
      materials: materials,
      waterMaps: waterMaps
    };
  }

  return {
    generateFloorStoneTextures: generateFloorStoneTextures,
    generateWoodGrainTextures: generateWoodGrainTextures,
    generateNotebookPaperTextures: generateNotebookPaperTextures,
    generateNotebookPageEdgeTextures: generateNotebookPageEdgeTextures,
    generatePencilLacquerTextures: generatePencilLacquerTextures,
    generateCedarConeTextures: generateCedarConeTextures,
    generateBrickWallTextures: generateBrickWallTextures,
    generateGrassFoliageTextures: generateGrassFoliageTextures,
    generateTreeBarkTextures: generateTreeBarkTextures,
    generateFoliageLeafTextures: generateFoliageLeafTextures,
    generateGardenRockTextures: generateGardenRockTextures,
    generateWovenClothTextures: generateWovenClothTextures,
    generateBrushedMetalTextures: generateBrushedMetalTextures,
    generateWaterRippleTextures: generateWaterRippleTextures,
    generateWindowGlassTextures: generateWindowGlassTextures,
    generateCeramicPotTextures: generateCeramicPotTextures,
    generateVulcanizedRubberTextures: generateVulcanizedRubberTextures,
    generateEraserCardboardSleeveTextures: generateEraserCardboardSleeveTextures,
    generateGraphiteLeadTextures: generateGraphiteLeadTextures,
    generateSkyGradientTexture: generateSkyGradientTexture,
    generateContactAOTexture: generateContactAOTexture,
    createAllMaterialSets: createAllMaterialSets
  };
});
