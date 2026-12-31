/**
 * textures.js
 * 実行時プロシージャルPBRテクスチャ生成モジュール（外部画像・文字記号・室内外流用ゼロ）
 *
 * - 3×3 Sobel 接空間法線マップ生成 (256×256 事前パック正規化LUT + Scratch ImageData プールにより超高速生成)
 * - 学校机の無垢板5枚独立木目 (1024×512 × 5枚, 板目/追柾/柾目・非対称早晩材・接線異方性導管・重複ゼロ節3箇所・虎斑・手前摩耗艶)
 * - 屋外樹木・低木用 RGBA アルファ抜き複葉枝スプリグ2種 (512×512, 空抜け率約36%, 葉先シルエット抜き, フリンジ防止RGBブリード)
 * - 屋外3D草穂タフト (256×256 RGBA)、湿潤培養土、犬走り玉砂利、木漏れ日ロングシャドウ、ガラス筆洗コースティクス
 * - 全接触影AO (round/rect/capsule/dapple) に fog:false, toneMapped:false を徹底し遠景白濁を完全根絶
 * - Int32Array パック書き込み・Scratch ImageData 再利用・事前計算LUTにより全テクスチャ合計 350ms 以内で高速生成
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
  var SIN_MASK = 1023;
  var fbmLut = null;
  var poreLut = null;
  var grainLut = null;
  var hashByteLut = null;
  var powArchLut = null;
  var sinLut = null;
  var sobelPackLut = null; // 256×256 Int32Array: (gyIdx << 8) | gxIdx -> packed normal RGB

  // 解像度別 Scratch ImageData プール & 高さバッファプール（GCスパイク完全排除）
  var scratchImgPool = Object.create(null);
  var heightBufPool = Object.create(null);
  var plankWorkGrids = null;

  function getScratchSlot(w, h, slotIdx) {
    var key = w + 'x' + h + '_' + (slotIdx || 0);
    var entry = scratchImgPool[key];
    if (!entry) {
      var tmpCanvas = document.createElement('canvas');
      tmpCanvas.width = w;
      tmpCanvas.height = h;
      var tmpCtx = tmpCanvas.getContext('2d');
      var img = tmpCtx.createImageData(w, h);
      entry = { img: img, i32: new Int32Array(img.data.buffer) };
      scratchImgPool[key] = entry;
    }
    return entry;
  }

  function getHeightBuf(w, h) {
    var key = w + 'x' + h;
    var buf = heightBufPool[key];
    if (!buf) {
      buf = new Uint8Array(w * h);
      heightBufPool[key] = buf;
    }
    return buf;
  }

  function allocSurface(w, h, slotIdx) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    var ctx = c.getContext('2d');
    var slot = getScratchSlot(w, h, slotIdx || 0);
    return { canvas: c, ctx: ctx, img: slot.img, i32: slot.i32 };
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

  function hash2D(ix, iy, seed) {
    var h = Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263) ^ Math.imul(seed | 0, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) * 2.3283064365386963e-10;
  }

  function valNoise2D(x, y, seed) {
    var xi = Math.floor(x) | 0;
    var yi = Math.floor(y) | 0;
    var xf = x - xi;
    var yf = y - yi;
    var u = xf * xf * (3.0 - 2.0 * xf);
    var v = yf * yf * (3.0 - 2.0 * yf);
    var n00 = hash2D(xi, yi, seed);
    var n10 = hash2D(xi + 1, yi, seed);
    var n01 = hash2D(xi, yi + 1, seed);
    var n11 = hash2D(xi + 1, yi + 1, seed);
    var nx0 = n00 + (n10 - n00) * u;
    var nx1 = n01 + (n11 - n01) * u;
    return nx0 + (nx1 - nx0) * v;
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
    poreLut = new Float32Array(LUT_SIZE * LUT_SIZE);
    grainLut = new Float32Array(LUT_SIZE * LUT_SIZE);
    hashByteLut = new Int16Array(LUT_SIZE * LUT_SIZE);
    powArchLut = new Float32Array(256);
    sinLut = new Float32Array(1024);
    sobelPackLut = new Int32Array(256 * 256);

    for (var i = 0; i < 256; i++) {
      powArchLut[i] = Math.pow(i / 255.0, 0.55);
    }
    for (var s = 0; s < 1024; s++) {
      sinLut[s] = Math.sin((s / 1024.0) * 6.283185307179586);
    }

    // Sobel勾配 (-3.0 .. +3.0) を 0..255 に量子化した 256×256 法線ベクトル一発パックLUT (sqrt完全ゼロ化)
    for (var sy = 0; sy < 256; sy++) {
      var gy = (sy - 128) * (3.0 / 128.0);
      var rowS = sy << 8;
      for (var sx = 0; sx < 256; sx++) {
        var gx = (sx - 128) * (3.0 / 128.0);
        var invL = 127.5 / Math.sqrt(gx * gx + gy * gy + 1.0);
        var nr = (-gx * invL + 127.5) | 0;
        var ng = ( gy * invL + 127.5) | 0;
        var nb = (     invL + 127.5) | 0;
        sobelPackLut[rowS + sx] = 0xff000000 | (nb << 16) | (ng << 8) | nr;
      }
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
        poreLut[idx] =
          0.64 * smoothNoisePeriodicPow2(u * 64.0, v * 128.0, 127, 521) +
          0.36 * smoothNoisePeriodicPow2(u * 128.0, v * 256.0, 255, 677);
        var hRaw = hash2D(x, y, 911);
        grainLut[idx] = 0.56 * hRaw + 0.44 * smoothNoisePeriodicPow2(u * 128.0, v * 128.0, 127, 733);
        hashByteLut[idx] = ((hRaw - 0.5) * 256.0) | 0;
      }
    }
  }

  function sampleFbm(u, v) {
    var fx = u * 512.0 + 65536.0;
    var fy = v * 512.0 + 65536.0;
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

  function packRgba(r, g, b, a) {
    var ri = r < 0 ? 0 : (r > 255 ? 255 : (r | 0));
    var gi = g < 0 ? 0 : (g > 255 ? 255 : (g | 0));
    var bi = b < 0 ? 0 : (b > 255 ? 255 : (b | 0));
    var ai = a < 0 ? 0 : (a > 255 ? 255 : (a | 0));
    return ((ai & 255) << 24) | (bi << 16) | (gi << 8) | ri;
  }

  function packGray(v) {
    var vi = v < 0 ? 0 : (v > 255 ? 255 : (v | 0));
    return 0xff000000 | (vi * 0x010101);
  }

  // -------------------------------------------------------------------------
  // A. 3×3 Sobel 接空間法線マップ超高速生成ヘルパー (sobelPackLut によりピクセル毎 sqrt ゼロ)
  // -------------------------------------------------------------------------
  function buildNormalMapFromHeight(THREE, heightBuf, w, h, strength, repeatX, repeatY, clampEdge) {
    ensureLuts();
    var surf = allocSurface(w, h, 3);
    var dst = surf.i32;
    var lut = sobelPackLut;
    var isFloat = (heightBuf instanceof Float32Array);
    // gx = rawDiff * (strength / 255.0) を lut index = 128 + gx * (128 / 3.0) に変換する単一係数
    var qScale = (isFloat ? 1.0 : 0.00392156862745098) * (strength || 2.0) * 42.6666667;
    var wm1 = w - 1;
    var hm1 = h - 1;

    for (var y = 1; y < hm1; y++) {
      var rPrev = (y - 1) * w;
      var rCurr = y * w;
      var rNext = (y + 1) * w;
      for (var x = 1; x < wm1; x++) {
        var iPrev = rPrev + x;
        var iCurr = rCurr + x;
        var iNext = rNext + x;
        var tl = heightBuf[iPrev - 1], tc = heightBuf[iPrev], tr = heightBuf[iPrev + 1];
        var ml = heightBuf[iCurr - 1],                        mr = heightBuf[iCurr + 1];
        var bl = heightBuf[iNext - 1], bc = heightBuf[iNext], br = heightBuf[iNext + 1];

        var ix = (((tr + mr + mr + br) - (tl + ml + ml + bl)) * qScale + 128.5) | 0;
        var iy = (((bl + bc + bc + br) - (tl + tc + tc + tr)) * qScale + 128.5) | 0;
        if (ix < 0) ix = 0; else if (ix > 255) ix = 255;
        if (iy < 0) iy = 0; else if (iy > 255) iy = 255;
        dst[iCurr] = lut[(iy << 8) | ix];
      }
    }

    var botDst = hm1 * w, botSrc = (hm1 - 1) * w;
    for (var bx = 1; bx < wm1; bx++) {
      dst[bx] = dst[w + bx];
      dst[botDst + bx] = dst[botSrc + bx];
    }
    for (var by = 0; by < h; by++) {
      var row = by * w;
      dst[row] = dst[row + 1];
      dst[row + wm1] = dst[row + wm1 - 1];
    }

    return commitSurface(THREE, surf, false, repeatX, repeatY, clampEdge);
  }

  // -------------------------------------------------------------------------
  // 1. 教室の石・テラゾー床タイル (512×512, 室内床専用 + Sobel法線)
  // -------------------------------------------------------------------------
  function generateFloorStoneTextures(THREE) {
    ensureLuts();
    var w = 512, h = 512;
    var sM = allocSurface(w, h, 0), sR = allocSurface(w, h, 1);
    var hBuf = getHeightBuf(w, h);
    var dM = sM.i32, dR = sR.i32;
    var p = 0;
    for (var y = 0; y < h; y++) {
      var ty = y & 127;
      var mortarY = (ty < 3 || ty > 124);
      var gyRow = y << 9;
      var f1Row = y << 9;
      var f2Row = ((y * 5) & 511) << 9;
      var hyRow = ((y * 3 + 71) & 511) << 9;
      for (var x = 0; x < w; x++, p++) {
        var tx = x & 127;
        var gr = grainLut[gyRow + x] + hashByteLut[hyRow + ((x * 7 + 19) & 511)] * 0.0012;
        if (mortarY || tx < 3 || tx > 124) {
          var mg = gr * 15;
          dM[p] = packRgb(52 + mg, 47 + mg, 42 + mg);
          hBuf[p] = (40 + gr * 22) | 0;
          dR[p] = packGray(238);
        } else {
          var f1 = fbmLut[f1Row + x];
          var f2 = fbmLut[f2Row + ((x * 5) & 511)];
          var chip = f2 > 0.65 ? 24 : (f2 < 0.31 ? -20 : 0);
          var gOff = (gr - 0.5) * 16;
          dM[p] = packRgb(112 + f1 * 32 + chip + gOff, 103 + f1 * 28 + chip * 0.86 + gOff, 91 + f1 * 24 + chip * 0.72 + gOff);
          var hv = (148 + f2 * 52 + gr * 26) | 0;
          hBuf[p] = hv < 0 ? 0 : (hv > 255 ? 255 : hv);
          dR[p] = packGray(150 + (1.0 - f1) * 52);
        }
      }
    }
    return {
      map: commitSurface(THREE, sM, true, 5, 5, false),
      normalMap: buildNormalMapFromHeight(THREE, hBuf, w, h, 2.2, 5, 5, false),
      roughnessMap: commitSurface(THREE, sR, false, 5, 5, false)
    };
  }

  // -------------------------------------------------------------------------
  // 2. 学校机の無垢板5枚独立木目 (1024×512 × 5枚, ClampToEdgeWrapping)
  // -------------------------------------------------------------------------
  function getPlankWorkGrids(size) {
    if (!plankWorkGrids) {
      plankWorkGrids = {
        ring: new Float32Array(size),
        knotShade: new Float32Array(size),
        knotRim: new Float32Array(size),
        ray: new Float32Array(size),
        fiberShift: new Float32Array(size),
        sapGrad: new Float32Array(size),
        wear: new Float32Array(size),
        smudge: new Float32Array(size)
      };
    }
    return plankWorkGrids;
  }

  function generateSingleDeskPlankMaps(THREE, spec) {
    ensureLuts();
    var w = 1024, h = 512;
    var sM = allocSurface(w, h, 0), sR = allocSurface(w, h, 1);
    var hBuf = getHeightBuf(w, h);
    var dM = sM.i32, dR = sR.i32;

    var gw = 257, gh = 129;
    var wg = getPlankWorkGrids(gw * gh);
    var ringGrid = wg.ring;
    var knotShadeGrid = wg.knotShade;
    var knotRimGrid = wg.knotRim;
    var rayGrid = wg.ray;
    var fiberShiftGrid = wg.fiberShift;
    var sapGradGrid = wg.sapGrad;
    var wearGrid = wg.wear;
    var smudgeGrid = wg.smudge;

    var seed = spec.seed;
    var offU = spec.offU, offV = spec.offV;
    var hasKnot = spec.hasKnot;

    for (var gy = 0; gy < gh; gy++) {
      var v = gy * 0.0078125;
      var gRow = gy * gw;
      for (var gx = 0; gx < gw; gx++) {
        var u = gx * 0.00390625;
        var idx = gRow + gx;

        var w1 = sampleFbm(u * 1.37 + offU, v * 0.79 + offV) - 0.5;
        var w2 = sampleFbm(u * 2.71 + offU * 1.7 + w1 * 0.21, v * 1.53 + offV * 1.3 - w1 * 0.16) - 0.5;
        var warp = w1 * 0.68 + w2 * 0.32;

        var kDeflect = 0.0, kCore = 0.0, kRim = 0.0, kFiberBend = 0.0;
        if (hasKnot) {
          var kdx = (u - spec.kx) * 1.65;
          var kdy = (v - spec.ky) * 1.05;
          var kDistSq = kdx * kdx + kdy * kdy;
          var krSq = spec.kr * spec.kr;
          kDeflect = (krSq * 1.85) / (kDistSq + krSq * 1.45);
          kFiberBend = (kdy / (kDistSq + krSq * 1.8)) * krSq * 18.0;
          if (kDistSq < krSq * 1.35) {
            var kn = Math.sqrt(kDistSq / krSq);
            if (kn < 1.0) {
              var swirl = 0.5 + 0.5 * Math.sin(kn * 18.0 + w2 * 4.0);
              kCore = (1.0 - kn * kn * 0.75) * (0.58 + 0.18 * swirl);
              if (spec.isDead && kn > 0.72) {
                kRim = Math.sin(((kn - 0.72) / 0.28) * 3.14159) * 0.88;
              }
            }
          }
        }

        var du = (u - spec.cx) * spec.anisoU;
        var dv = (v - spec.cy) * spec.anisoV;
        var r = Math.sqrt(du * du + dv * dv) + (u - 0.5) * spec.taperU + warp * spec.warpAmp + kDeflect;

        var rc = r * spec.rings;
        rc += spec.modAmp * Math.sin(rc * 1.17 + spec.modPhase) +
              (spec.modAmp * 0.55) * Math.cos(rc * 2.43 - spec.modPhase * 0.7);
        if (spec.extraSinAmp) {
          rc += spec.extraSinAmp * spec.rings * Math.sin(r * 19.0 + 0.4);
        }

        ringGrid[idx] = rc;
        knotShadeGrid[idx] = kCore;
        knotRimGrid[idx] = kRim;
        fiberShiftGrid[idx] = warp * 18.0 + kFiberBend;

        if (spec.rayStrength > 0.0) {
          var rn1 = valNoise2D(u * 13.4 + w1 * 2.4, v * 2.9 - u * 1.7 + offV * 5.0, seed + 41);
          var rn2 = valNoise2D(u * 27.3 - w2 * 1.8, v * 5.4 + u * 2.1, seed + 83);
          var rayRaw = rn1 * 0.65 + rn2 * 0.35;
          rayGrid[idx] = rayRaw > 0.63 ? Math.min(1.0, (rayRaw - 0.63) * 3.1) * spec.rayStrength : 0.0;
        } else {
          rayGrid[idx] = 0.0;
        }

        var sap = sampleFbm(u * 0.62 + offU * 0.5, v * 0.48 + offV * 0.5);
        sapGradGrid[idx] = Math.max(0.0, Math.min(1.0, sap * 0.7 + (1.0 - Math.abs(v - spec.sapCenterV)) * 0.35 - 0.15));

        var wear = 0.0;
        if (spec.wearAmount > 0.0) {
          var wx = (u - spec.wearU) * 2.38;
          var wy = (v - spec.wearV) * 2.08;
          var wd = wx * wx + wy * wy;
          if (wd < 1.3) wear = Math.max(0.0, 1.0 - wd * 0.77) * spec.wearAmount;
        }
        wearGrid[idx] = wear;

        var sm = 0.0;
        if (spec.smudgeU >= 0.0) {
          var sdx = (u - spec.smudgeU) * 5.5;
          var sdy = (v - spec.smudgeV) * 18.0 + w2 * 1.2;
          var sd2 = sdx * sdx + sdy * sdy;
          if (sd2 < 1.0) sm = (1.0 - sd2) * 0.16;
        }
        smudgeGrid[idx] = sm;
      }
    }

    var baseRDark = spec.darkRgb[0], baseGDark = spec.darkRgb[1], baseBDark = spec.darkRgb[2];
    var spanR = spec.lightRgb[0] - baseRDark;
    var spanG = spec.lightRgb[1] - baseGDark;
    var spanB = spec.lightRgb[2] - baseBDark;
    var seedOffX = (seed * 37) & 511;
    var seedOffY = (seed * 73) & 511;
    var poreShiftX = (seed % 97) * 5.13 + 32768.0;
    var poreShiftY = (seed % 89) * 3.71 + 32768.0;
    var pLut = poreLut;
    var hbLut = hashByteLut;
    var paLut = powArchLut;

    var p = 0;
    for (var y = 0; y < h; y++) {
      var gy0 = y >> 2;
      var ty = (y & 3) * 0.25;
      var r0 = gy0 * gw;
      var r1 = r0 + gw;
      var hRow = ((y + seedOffY) & 511) << 9;

      for (var gx2 = 0; gx2 < 256; gx2++) {
        var i00 = r0 + gx2, i10 = i00 + 1, i01 = r1 + gx2, i11 = i01 + 1;

        var rcL = ringGrid[i00] + (ringGrid[i01] - ringGrid[i00]) * ty;
        var dRc = (ringGrid[i10] + (ringGrid[i11] - ringGrid[i10]) * ty - rcL) * 0.25;

        var ksL = knotShadeGrid[i00] + (knotShadeGrid[i01] - knotShadeGrid[i00]) * ty;
        var dKs = (knotShadeGrid[i10] + (knotShadeGrid[i11] - knotShadeGrid[i10]) * ty - ksL) * 0.25;

        var krL = knotRimGrid[i00] + (knotRimGrid[i01] - knotRimGrid[i00]) * ty;
        var dKr = (knotRimGrid[i10] + (knotRimGrid[i11] - knotRimGrid[i10]) * ty - krL) * 0.25;

        var ryL = rayGrid[i00] + (rayGrid[i01] - rayGrid[i00]) * ty;
        var dRy = (rayGrid[i10] + (rayGrid[i11] - rayGrid[i10]) * ty - ryL) * 0.25;

        var fsL = fiberShiftGrid[i00] + (fiberShiftGrid[i01] - fiberShiftGrid[i00]) * ty;
        var dFs = (fiberShiftGrid[i10] + (fiberShiftGrid[i11] - fiberShiftGrid[i10]) * ty - fsL) * 0.25;

        var sapShift = ((sapGradGrid[i00] + (sapGradGrid[i01] - sapGradGrid[i00]) * ty) - 0.45) * 15.0;
        var wrL = wearGrid[i00] + (wearGrid[i01] - wearGrid[i00]) * ty;
        var smL = smudgeGrid[i00] + (smudgeGrid[i01] - smudgeGrid[i00]) * ty;

        var xBase = gx2 << 2;

        for (var sub = 0; sub < 4; sub++, p++) {
          var x = xBase + sub;
          var rcVal = rcL + dRc * sub;
          var kCoreVal = ksL + dKs * sub;
          var kRimVal = krL + dKr * sub;
          var rayVal = ryL + dRy * sub;
          var fShift = fsL + dFs * sub;

          var microHash = hbLut[hRow + ((x + seedOffX) & 511)] * 0.00390625;
          var fyIdx = (((y + fShift) * 1.63 + poreShiftY) | 0) & 511;
          var fxIdx = ((x * 0.147 + fShift * 0.31 + poreShiftX) | 0) & 511;
          var fineStreak = pLut[(fyIdx << 9) | fxIdx] - 0.5;

          var rcJittered = rcVal + fineStreak * 0.072 + 1024.0;
          var ringPhase = rcJittered - (rcJittered | 0);

          var arch = paLut[(ringPhase * 255.0) | 0];
          var lateSharp = ringPhase > 0.85 ? ((ringPhase - 0.85) * 6.6667) : (ringPhase < 0.045 ? ((0.045 - ringPhase) * 14.44) : 0.0);
          var woodT = arch * (1.0 - lateSharp * 0.78) + fineStreak * 0.16 + microHash * 0.05;
          if (woodT < 0.0) woodT = 0.0; else if (woodT > 1.0) woodT = 1.0;

          // 年輪早材帯 (ringPhase < 0.34) の接線方向異方性導管（曲線座標2点補間で高速・非格子化）
          var poreDepth = 0.0;
          if (ringPhase < 0.35 && kCoreVal < 0.25) {
            var earlyWeight = ringPhase < 0.24 ? 1.0 : ((0.35 - ringPhase) * 9.09);
            var pxF = x * 0.215 + fShift * 0.42 + poreShiftX;
            var pyF = rcVal * 98.0 + (y + fShift) * 1.18 + poreShiftY;
            var pix = pxF | 0, piy = pyF | 0;
            var pty = pyF - piy;
            var pr0 = (piy & 511) << 9, pr1 = ((piy + 1) & 511) << 9;
            var px0 = pix & 511;
            var pComb = pLut[pr0 + px0] * (1.0 - pty) + pLut[pr1 + px0] * pty;
            var pThresh = 0.715 - earlyWeight * 0.095;
            if (pComb > pThresh) {
              poreDepth = (pComb - pThresh) * 6.8 * earlyWeight;
              if (poreDepth > 1.0) poreDepth = 1.0;
            }
          }

          var cr = baseRDark + spanR * woodT + sapShift * 1.15 + rayVal * 28.0;
          var cg = baseGDark + spanG * woodT + sapShift * 0.72 + rayVal * 19.0;
          var cb = baseBDark + spanB * woodT + sapShift * 0.36 + rayVal * 9.0;

          if (lateSharp > 0.0) {
            var ls = lateSharp * 0.55;
            var oml = 1.0 - ls;
            cr = cr * oml + 42.0 * ls;
            cg = cg * oml + 21.0 * ls;
            cb = cb * oml + 9.0 * ls;
          }
          if (kCoreVal > 0.0) {
            var km = 1.0 - kCoreVal * 0.72;
            cr *= km; cg *= km * 0.94; cb *= km * 0.88;
          }
          if (kRimVal > 0.0) {
            var omk = 1.0 - kRimVal;
            cr = cr * omk + 24.0 * kRimVal;
            cg = cg * omk + 12.0 * kRimVal;
            cb = cb * omk + 6.0 * kRimVal;
          }
          if (smL > 0.0) {
            var oms = 1.0 - smL;
            cr = cr * oms + 48.0 * smL;
            cg = cg * oms + 50.0 * smL;
            cb = cb * oms + 54.0 * smL;
          }

          var hVal = 136.0 + woodT * 42.0 + lateSharp * 14.0 + fineStreak * 20.0 - kCoreVal * 46.0 - kRimVal * 72.0;
          var rVal = 117.0 - wrL * 38.0 + (1.0 - woodT) * 18.0 - rayVal * 16.0 + (kRimVal > 0.1 ? 88.0 * kRimVal : 0.0);

          if (poreDepth > 0.0) {
            cr -= 26.0 * poreDepth;
            cg -= 20.0 * poreDepth;
            cb -= 13.0 * poreDepth;
            hVal -= 86.0 * poreDepth;
            rVal = rVal * (1.0 - poreDepth) + 224.0 * poreDepth;
          }

          dM[p] = packRgb(cr, cg, cb);
          var hi = hVal | 0;
          hBuf[p] = hi < 0 ? 0 : (hi > 255 ? 255 : hi);
          var ri = rVal | 0;
          if (ri < 0) ri = 0; else if (ri > 255) ri = 255;
          dR[p] = 0xff000000 | (ri * 0x010101);
        }
      }
    }

    return {
      map: commitSurface(THREE, sM, true, 1, 1, true),
      normalMap: buildNormalMapFromHeight(THREE, hBuf, w, h, 2.2, 1, 1, true),
      roughnessMap: commitSurface(THREE, sR, false, 1, 1, true)
    };
  }

  function generateDeskWoodPlankSet(THREE) {
    var plankSpecs = [
      {
        seed: 1103, cx: 0.34, cy: -0.28, anisoU: 0.34, anisoV: 0.96, taperU: 0.10,
        rings: 9.5, warpAmp: 0.19, modAmp: 0.28, modPhase: 0.6, extraSinAmp: 0.0,
        hasKnot: true, kx: 0.76, ky: 0.62, kr: 0.036, isDead: false,
        rayStrength: 0.05, offU: 0.13, offV: 0.27, sapCenterV: 0.25,
        darkRgb: [74, 39, 18], lightRgb: [152, 98, 51],
        wearAmount: 0.18, wearU: 0.52, wearV: 0.75, smudgeU: -1, smudgeV: -1
      },
      {
        seed: 2207, cx: -0.85, cy: 1.45, anisoU: 0.31, anisoV: 0.92, taperU: 0.06,
        rings: 13.0, warpAmp: 0.14, modAmp: 0.22, modPhase: 1.9, extraSinAmp: 0.0,
        hasKnot: false, kx: 0, ky: 0, kr: 0.01, isDead: false,
        rayStrength: 0.26, offU: 1.41, offV: 0.83, sapCenterV: 0.60,
        darkRgb: [70, 36, 16], lightRgb: [146, 93, 47],
        wearAmount: 0.24, wearU: 0.48, wearV: 0.65, smudgeU: -1, smudgeV: -1
      },
      {
        seed: 3319, cx: 0.61, cy: 1.22, anisoU: 0.36, anisoV: 0.95, taperU: -0.11,
        rings: 8.2, warpAmp: 0.21, modAmp: 0.31, modPhase: 3.1, extraSinAmp: 0.0,
        hasKnot: true, kx: 0.19, ky: 0.38, kr: 0.052, isDead: false,
        rayStrength: 0.06, offU: 2.67, offV: 1.54, sapCenterV: 0.45,
        darkRgb: [77, 41, 19], lightRgb: [156, 101, 53],
        wearAmount: 0.45, wearU: 0.56, wearV: 0.62, smudgeU: 0.83, smudgeV: 0.54
      },
      {
        seed: 4441, cx: 1.42, cy: -1.15, anisoU: 0.25, anisoV: 1.05, taperU: -0.07,
        rings: 15.5, warpAmp: 0.13, modAmp: 0.24, modPhase: 4.4, extraSinAmp: 0.045,
        hasKnot: false, kx: 0, ky: 0, kr: 0.01, isDead: false,
        rayStrength: 0.17, offU: 3.89, offV: 2.31, sapCenterV: 0.72,
        darkRgb: [72, 38, 17], lightRgb: [149, 96, 49],
        wearAmount: 0.72, wearU: 0.55, wearV: 0.68, smudgeU: 0.76, smudgeV: 0.42
      },
      {
        seed: 5563, cx: 0.44, cy: 0.18, anisoU: 0.19, anisoV: 1.16, taperU: 0.13,
        rings: 10.4, warpAmp: 0.18, modAmp: 0.27, modPhase: 5.2, extraSinAmp: 0.0,
        hasKnot: true, kx: 0.84, ky: 0.44, kr: 0.032, isDead: true,
        rayStrength: 0.07, offU: 5.17, offV: 3.09, sapCenterV: 0.35,
        darkRgb: [75, 40, 19], lightRgb: [154, 99, 52],
        wearAmount: 1.0, wearU: 0.54, wearV: 0.76, smudgeU: 0.66, smudgeV: 0.64
      }
    ];

    var sets = [];
    for (var i = 0; i < 5; i++) {
      sets.push(generateSingleDeskPlankMaps(THREE, plankSpecs[i]));
    }
    return sets;
  }

  function generateWoodGrainTextures(THREE) {
    return generateDeskWoodPlankSet(THREE)[0];
  }

  // -------------------------------------------------------------------------
  // 3. ノート紙面 (1024×1024) + Sobel法線
  // -------------------------------------------------------------------------
  function generateNotebookPaperTextures(THREE) {
    ensureLuts();
    var w = 1024, h = 1024;
    var sM = allocSurface(w, h, 0), sR = allocSurface(w, h, 1);
    var hBuf = getHeightBuf(w, h);
    var dM = sM.i32, dR = sR.i32;
    var inv = 1.0 / 1024.0;
    var ruleStep = (0.920 - 0.125) / 19.0;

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
        var hv = (128 + fiberDelta * 2.4) | 0;
        hBuf[p] = hv < 0 ? 0 : (hv > 255 ? 255 : hv);
        var rv = (228 + (0.5 - longFiber) * 22 + micro * 0.12) | 0;
        if (rv < 0) rv = 0; else if (rv > 255) rv = 255;
        dR[p] = 0xff000000 | (rv * 0x010101);
      }
    }
    return {
      map: commitSurface(THREE, sM, true, 1, 1, true),
      normalMap: buildNormalMapFromHeight(THREE, hBuf, w, h, 1.4, 1, 1, true),
      roughnessMap: commitSurface(THREE, sR, false, 1, 1, true)
    };
  }

  // -------------------------------------------------------------------------
  // 4. ノート紙束の側面積層断面：v方向に72層ストライプ (512×512) + Sobel法線
  // -------------------------------------------------------------------------
  function generateNotebookPageEdgeTextures(THREE) {
    ensureLuts();
    var w = 512, h = 512;
    var sM = allocSurface(w, h, 0), sR = allocSurface(w, h, 1);
    var hBuf = getHeightBuf(w, h);
    var dM = sM.i32, dR = sR.i32;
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
        var hv = (72 + t * 145) | 0;
        hBuf[p] = hv < 0 ? 0 : (hv > 255 ? 255 : hv);
        dR[p] = packGray(226 + (1.0 - t) * 24);
      }
    }
    return {
      map: commitSurface(THREE, sM, true, 2, 1, false),
      normalMap: buildNormalMapFromHeight(THREE, hBuf, w, h, 2.4, 2, 1, false),
      roughnessMap: commitSurface(THREE, sR, false, 2, 1, false)
    };
  }

  // -------------------------------------------------------------------------
  // 5. 鉛筆の厚塗りラッカー塗装軸 (512×512)
  // -------------------------------------------------------------------------
  function generateBothPencilLacquerTextures(THREE) {
    ensureLuts();
    var w = 512, h = 512;
    var sMP = allocSurface(w, h, 0), sMF = allocSurface(w, h, 1);
    var sB = allocSurface(w, h, 2), sR = allocSurface(w, h, 3);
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
    var sM = allocSurface(w, h, 0), sB = allocSurface(w, h, 1), sR = allocSurface(w, h, 2);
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
  // 7. 黒鉛芯と筆跡3種一括生成 (512×512)
  // -------------------------------------------------------------------------
  function generateAllGraphiteSets(THREE) {
    ensureLuts();
    var w = 512, h = 512;
    var sMP = allocSurface(w, h, 0), sMF = allocSurface(w, h, 1), sMB = allocSurface(w, h, 2);
    var sB = allocSurface(w, h, 3), sR = allocSurface(w, h, 4), sMt = allocSurface(w, h, 5);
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

        dMP[p] = packRgb((30 + shAdd) * keep + 228 * peek, (38 + shAdd) * keep + 220 * peek, (48 + shAdd) * keep + 204 * peek);
        dMF[p] = packRgb((86 + shAdd) * keep + 228 * peek, (28 + shAdd) * keep + 220 * peek, (30 + shAdd) * keep + 204 * peek);
        dMB[p] = packRgb((18 + shAdd) * keepB + 228 * peekBlk, (20 + shAdd) * keepB + 220 * peekBlk, (24 + shAdd) * keepB + 204 * peekBlk);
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
    var sME = allocSurface(w, h, 0), sMC = allocSurface(w, h, 1), sMP = allocSurface(w, h, 2);
    var sB = allocSurface(w, h, 3), sR = allocSurface(w, h, 4), sEm = allocSurface(256, 256, 0);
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
    var sMP = allocSurface(w, h, 0), sMF = allocSurface(w, h, 1);
    var sB = allocSurface(w, h, 2), sR = allocSurface(w, h, 3);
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
  // 10. 織り布4種一括生成 (512×512) + Sobel法線マップ
  // -------------------------------------------------------------------------
  function generateAllClothSets(THREE) {
    ensureLuts();
    var w = 512, h = 512;
    var sCov = allocSurface(w, h, 0), sPou = allocSurface(w, h, 1), sLin = allocSurface(w, h, 2), sCur = allocSurface(w, h, 4);
    var sR = allocSurface(w, h, 5);
    var hBuf = getHeightBuf(w, h);
    var dCov = sCov.i32, dPou = sPou.i32, dLin = sLin.i32, dCur = sCur.i32, dR = sR.i32;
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

        dCov[p] = packRgb(24 * shade + gr, 66 * shade + gr, 72 * shade + gr);
        dPou[p] = packRgb(34 * shade + gr, 54 * shade + gr, 94 * shade + gr);
        dLin[p] = packRgb(13 * shade + gr * 0.4, 18 * shade + gr * 0.4, 34 * shade + gr * 0.4);
        dCur[p] = packRgb(228 * shade * 0.96 + gr, 218 * shade * 0.96 + gr, 198 * shade * 0.96 + gr);
        var hv = (94 + checker * 116 + gr * 2.0) | 0;
        hBuf[p] = hv < 0 ? 0 : (hv > 255 ? 255 : hv);
        dR[p] = packGray(216 - checker * 24);
      }
    }

    var nTex2 = buildNormalMapFromHeight(THREE, hBuf, w, h, 1.8, 2, 2, false);
    var rTex2 = commitSurface(THREE, sR, false, 2, 2, false);
    var nTex3 = nTex2.clone(); nTex3.repeat.set(3, 3); nTex3.needsUpdate = true;
    var rTex3 = rTex2.clone(); rTex3.repeat.set(3, 3); rTex3.needsUpdate = true;
    return {
      cover: { map: commitSurface(THREE, sCov, true, 2, 2, false), normalMap: nTex2, roughnessMap: rTex2 },
      pouch: { map: commitSurface(THREE, sPou, true, 2, 2, false), normalMap: nTex2, roughnessMap: rTex2 },
      lining: { map: commitSurface(THREE, sLin, true, 3, 3, false), normalMap: nTex3, roughnessMap: rTex3 },
      curtain: { map: commitSurface(THREE, sCur, true, 3, 3, false), normalMap: nTex3, roughnessMap: rTex3 }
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
    var sMS = allocSurface(w, h, 0), sMB = allocSurface(w, h, 1);
    var sB = allocSurface(w, h, 2), sR = allocSurface(w, h, 3), sMt = allocSurface(w, h, 4);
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
  // 12. 水面・窓ガラス・素焼き鉢・木製定規・湿潤培養土・玉砂利・ガラスコースティクス
  // -------------------------------------------------------------------------
  function generateWaterRippleTextures(THREE) {
    ensureLuts();
    var w = 512, h = 512;
    var sM = allocSurface(w, h, 0), sB = allocSurface(w, h, 1), sR = allocSurface(w, h, 2);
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
    var sM = allocSurface(w, h, 0), sB = allocSurface(w, h, 1), sR = allocSurface(w, h, 2);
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
    var sM = allocSurface(w, h, 0), sR = allocSurface(w, h, 1);
    var hBuf = getHeightBuf(w, h);
    var dM = sM.i32, dR = sR.i32;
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
        var hv = (112 + rib * 42 + f2 * 48 + gr * 34) | 0;
        hBuf[p] = hv < 0 ? 0 : (hv > 255 ? 255 : hv);
        dR[p] = packGray(222 + calc * 24 + gr * 14);
      }
    }
    return {
      map: commitSurface(THREE, sM, true, 1, 1, false),
      normalMap: buildNormalMapFromHeight(THREE, hBuf, w, h, 2.2, 1, 1, false),
      roughnessMap: commitSurface(THREE, sR, false, 1, 1, false)
    };
  }

  function generateWoodenRulerTextures(THREE) {
    ensureLuts();
    var w = 512, h = 128;
    var sM = allocSurface(w, h, 0), sB = allocSurface(w, h, 1), sR = allocSurface(w, h, 2);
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

  function generatePottingSoilTextures(THREE) {
    ensureLuts();
    var w = 256, h = 256;
    var sM = allocSurface(w, h, 0), sR = allocSurface(w, h, 1);
    var hBuf = getHeightBuf(w, h);
    var dM = sM.i32, dR = sR.i32;
    var p = 0;
    for (var y = 0; y < h; y++) {
      var v = y / 256.0;
      for (var x = 0; x < w; x++, p++) {
        var u = x / 256.0;
        var w1 = sampleFbm(u * 1.7 + 0.21, v * 1.7 + 0.47) - 0.5;
        var macro = sampleFbm(u * 3.1 + w1 * 0.25, v * 3.1 - w1 * 0.22);
        var crumb = sampleFbm(u * 7.3 - w1 * 0.18 + 0.37, v * 7.1 + w1 * 0.19 + 0.13);
        var fine = hash2D(x >> 1, y >> 1, 4391);
        var micro = hash2D(x, y, 4423) - 0.5;
        var akadama = (crumb > 0.54 && fine > 0.36) ? Math.min(1.0, (crumb - 0.54) * 2.8 * fine) : 0.0;
        var perlite = (fine > 0.968 && micro > 0.15) ? 0.65 : 0.0;

        var r = 34 + macro * 18 + micro * 13;
        var g = 24 + macro * 13 + micro * 10;
        var b = 17 + macro * 10 + micro * 8;
        if (akadama > 0.0) {
          r = r * (1.0 - akadama) + 76 * akadama;
          g = g * (1.0 - akadama) + 50 * akadama;
          b = b * (1.0 - akadama) + 31 * akadama;
        }
        if (perlite > 0.0) {
          r = r * (1.0 - perlite) + 154 * perlite;
          g = g * (1.0 - perlite) + 146 * perlite;
          b = b * (1.0 - perlite) + 132 * perlite;
        }
        dM[p] = packRgb(r, g, b);
        var hv = (70 + crumb * 108 + fine * 44 + micro * 32 + perlite * 36) | 0;
        hBuf[p] = hv < 0 ? 0 : (hv > 255 ? 255 : hv);
        dR[p] = packGray(232 + (1.0 - macro) * 20);
      }
    }
    return {
      map: commitSurface(THREE, sM, true, 2, 2, false),
      normalMap: buildNormalMapFromHeight(THREE, hBuf, w, h, 2.6, 2, 2, false),
      roughnessMap: commitSurface(THREE, sR, false, 2, 2, false)
    };
  }

  function generatePebbleGravelTextures(THREE) {
    ensureLuts();
    var w = 256, h = 256;
    var sM = allocSurface(w, h, 0), sR = allocSurface(w, h, 1);
    var hBuf = getHeightBuf(w, h);
    var dM = sM.i32, dR = sR.i32;

    var jx = new Float32Array(256), jy = new Float32Array(256), tone = new Float32Array(256);
    for (var k = 0; k < 256; k++) {
      jx[k] = 0.22 + hash2D(k & 15, k >> 4, 6101) * 0.56;
      jy[k] = 0.22 + hash2D(k & 15, k >> 4, 6133) * 0.56;
      tone[k] = hash2D(k & 15, k >> 4, 6173);
    }

    var p = 0;
    for (var y = 0; y < h; y++) {
      var gv = (y / 256.0) * 16.0;
      var cj = gv | 0;
      var gyRow = (y << 1) << 9;
      for (var x = 0; x < w; x++, p++) {
        var gu = (x / 256.0) * 16.0;
        var ci = gu | 0;
        var bestD2 = 9.0, secondD2 = 9.0, bestT = 0.5;
        for (var oy = -1; oy <= 1; oy++) {
          var nj = (cj + oy) & 15;
          for (var ox = -1; ox <= 1; ox++) {
            var ni = (ci + ox) & 15;
            var key = (nj << 4) | ni;
            var dx = (ci + ox + jx[key]) - gu;
            var dy = (cj + oy + jy[key]) - gv;
            var d2 = dx * dx + dy * dy;
            if (d2 < bestD2) {
              secondD2 = bestD2; bestD2 = d2; bestT = tone[key];
            } else if (d2 < secondD2) {
              secondD2 = d2;
            }
          }
        }
        var gap = Math.sqrt(secondD2) - Math.sqrt(bestD2);
        var dome = Math.max(0.0, Math.min(1.0, gap * 2.8)) * Math.max(0.2, 1.0 - bestD2 * 1.4);
        var gr = (grainLut[gyRow + (x << 1)] - 0.5) * 16.0;
        var base = 76 + bestT * 58;
        var warm = (bestT > 0.65) ? 12 : 0;
        var mul = 0.42 + 0.64 * dome;

        dM[p] = packRgb((base + warm + gr) * mul, (base + warm * 0.6 + gr) * mul, (base - warm * 0.3 + gr) * mul);
        var hv = (38 + dome * 188 + gr) | 0;
        hBuf[p] = hv < 0 ? 0 : (hv > 255 ? 255 : hv);
        dR[p] = packGray(232 - dome * 46);
      }
    }
    return {
      map: commitSurface(THREE, sM, true, 14, 2, false),
      normalMap: buildNormalMapFromHeight(THREE, hBuf, w, h, 2.8, 14, 2, false),
      roughnessMap: commitSurface(THREE, sR, false, 14, 2, false)
    };
  }

  function generateGlassCausticTexture(THREE) {
    ensureLuts();
    var size = 256;
    var surf = allocSurface(size, size, 0);
    var d = surf.i32;
    var p = 0;
    for (var y = 0; y < size; y++) {
      var ny = (y / 255.0) * 2.0 - 1.0;
      for (var x = 0; x < size; x++, p++) {
        var nx = (x / 255.0) * 2.0 - 1.0;
        var r = Math.sqrt(nx * nx * 0.85 + ny * ny * 1.25);
        if (r >= 0.98) {
          d[p] = 0;
          continue;
        }
        var cDx = nx - 0.18;
        var cR = Math.sqrt(cDx * cDx * 0.9 + ny * ny * 1.15);
        var crescent = Math.exp(-Math.pow((cR - 0.52) / 0.13, 2)) * Math.max(0.0, 0.55 + nx * 0.85);
        var innerCusp = Math.exp(-Math.pow((nx + 0.08 - ny * ny * 0.65) / 0.16, 2)) * Math.exp(-ny * ny * 3.2) * 0.72;
        var ripple = 0.78 + 0.22 * sinLut[(((nx * 5.0 + ny * 4.0) * 512.0) | 0) & SIN_MASK];
        var env = Math.max(0.0, 1.0 - r * r);
        var inten = Math.min(1.0, (crescent * 0.95 + innerCusp * 0.8 + env * 0.18) * ripple * env * 1.45);
        d[p] = packRgba(255, 224 + inten * 24, 152 + inten * 46, (inten * 245.0) | 0);
      }
    }
    return commitSurface(THREE, surf, true, 1, 1, true);
  }

  // -------------------------------------------------------------------------
  // 13. レンガ2種(室内腰壁/屋外小道)一括 ＆ 漆喰袖壁 (512×512) + Sobel法線
  // -------------------------------------------------------------------------
  function generateBothBrickSets(THREE) {
    ensureLuts();
    var w = 512, h = 512;
    var sMW = allocSurface(w, h, 0), sMP = allocSurface(w, h, 1);
    var sR = allocSurface(w, h, 2);
    var hBuf = getHeightBuf(w, h);
    var dMW = sMW.i32, dMP = sMP.i32, dR = sR.i32;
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
          dMW[p] = packRgb(138 + mg, 128 + mg, 112 + mg);
          dMP[p] = packRgb(152 + mg, 142 + mg, 124 + mg);
          var hm = (50 + gr * 30) | 0;
          hBuf[p] = hm < 0 ? 0 : (hm > 255 ? 255 : hm);
          dR[p] = packGray(238);
        } else {
          var colIdx = (xs >> 7) & 7;
          var bHash = hashByteLut[(rowIdx << 9) + (colIdx * 37)] * 0.0039;
          var nz = (noise - 0.5) * 32 + (gr - 0.5) * 14;
          dMW[p] = packRgb(138 + bHash * 28 + nz, 72 + bHash * 16 + nz * 0.65, 52 + bHash * 12 + nz * 0.55);
          dMP[p] = packRgb(154 + bHash * 28 + nz, 90 + bHash * 16 + nz * 0.65, 66 + bHash * 12 + nz * 0.55);
          var hb = (154 + noise * 56 + gr * 30) | 0;
          hBuf[p] = hb < 0 ? 0 : (hb > 255 ? 255 : hb);
          dR[p] = packGray(196 + (1.0 - noise) * 38);
        }
      }
    }
    var nW = buildNormalMapFromHeight(THREE, hBuf, w, h, 2.8, 4, 2, false);
    var rW = commitSurface(THREE, sR, false, 4, 2, false);
    var nP = nW.clone(); nP.repeat.set(10, 2); nP.needsUpdate = true;
    var rP = rW.clone(); rP.repeat.set(10, 2); rP.needsUpdate = true;
    return {
      wall: { map: commitSurface(THREE, sMW, true, 4, 2, false), normalMap: nW, roughnessMap: rW },
      walkway: { map: commitSurface(THREE, sMP, true, 10, 2, false), normalMap: nP, roughnessMap: rP }
    };
  }

  function generateBrickWallTextures(THREE) {
    return generateBothBrickSets(THREE).wall;
  }

  function generatePlasterWallTextures(THREE) {
    ensureLuts();
    var w = 512, h = 512;
    var sM = allocSurface(w, h, 0), sB = allocSurface(w, h, 1), sR = allocSurface(w, h, 2);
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
  // 14. 屋外専用素材：芝土・樹皮・RGBAアルファ抜き複葉枝スプリグ2種(空抜け36%)・3D草穂タフト・自然庭石
  // -------------------------------------------------------------------------
  function generateGrassFoliageTextures(THREE) {
    ensureLuts();
    var w = 512, h = 512;
    var sM = allocSurface(w, h, 0), sR = allocSurface(w, h, 1);
    var hBuf = getHeightBuf(w, h);
    var dM = sM.i32, dR = sR.i32;
    var p = 0;
    for (var y = 0; y < h; y++) {
      var gyRow = y << 9;
      var f1Row = ((y * 3) & 511) << 9;
      var f2Row = ((y * 13 + 50) & 511) << 9;
      for (var x = 0; x < w; x++, p++) {
        var f1 = fbmLut[f1Row + ((x * 3) & 511)];
        var f2 = fbmLut[f2Row + ((x * 13 + 180) & 511)];
        var blade = grainLut[gyRow + x];
        var soilMix = f1 < 0.28 ? (0.28 - f1) * 2.0 : 0.0;
        var gr = 44 + f2 * 48 + blade * 20;
        var gg = 86 + f2 * 62 + blade * 24;
        var gb = 32 + f2 * 24 + blade * 12;
        dM[p] = packRgb(
          gr * (1.0 - soilMix) + (86 + blade * 20) * soilMix,
          gg * (1.0 - soilMix) + (64 + blade * 15) * soilMix,
          gb * (1.0 - soilMix) + (42 + blade * 11) * soilMix
        );
        var hv = (92 + f2 * 96 + blade * 52) | 0;
        hBuf[p] = hv < 0 ? 0 : (hv > 255 ? 255 : hv);
        dR[p] = packGray(192 + soilMix * 46);
      }
    }
    return {
      map: commitSurface(THREE, sM, true, 7, 5, false),
      normalMap: buildNormalMapFromHeight(THREE, hBuf, w, h, 2.2, 7, 5, false),
      roughnessMap: commitSurface(THREE, sR, false, 7, 5, false)
    };
  }

  function generateTreeBarkTextures(THREE) {
    ensureLuts();
    var w = 512, h = 512;
    var sM = allocSurface(w, h, 0), sR = allocSurface(w, h, 1);
    var hBuf = getHeightBuf(w, h);
    var dM = sM.i32, dR = sR.i32;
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

        var r = 38 + 64 * t, g = 29 + 52 * t, b = 22 + 40 * t;
        var moss = fbmLut[mRow + ((x * 7 + 190) & 511)];
        if (moss > 0.66 && ridge > 0.35) {
          var mMix = Math.min(0.75, (moss - 0.66) * 3.2);
          r = r * (1.0 - mMix) + 84 * mMix;
          g = g * (1.0 - mMix) + 108 * mMix;
          b = b * (1.0 - mMix) + 70 * mMix;
        }
        dM[p] = packRgb(r, g, b);
        var hv = (34 + ridge * 182 + plate * 34) | 0;
        hBuf[p] = hv < 0 ? 0 : (hv > 255 ? 255 : hv);
        dR[p] = packGray(228 + (1.0 - ridge) * 24);
      }
    }
    return {
      map: commitSurface(THREE, sM, true, 2, 2, false),
      normalMap: buildNormalMapFromHeight(THREE, hBuf, w, h, 3.4, 2, 2, false),
      roughnessMap: commitSurface(THREE, sR, false, 2, 2, false)
    };
  }

  function generateAlphaFoliageBoughTextures(THREE) {
    ensureLuts();
    var w = 512, h = 512;

    var leafEnvLut = new Float32Array(256);
    var leafDomeLut = new Float32Array(256);
    var midribLut = new Float32Array(256);
    for (var k = 0; k < 256; k++) {
      var tk = k / 255.0;
      leafEnvLut[k] = Math.sin(Math.pow(tk, 0.66) * 3.14159265) * (1.0 - 0.16 * tk * tk);
      leafDomeLut[k] = Math.sqrt(Math.max(0.0, 1.0 - tk * tk * 0.82));
      midribLut[k] = Math.exp(-tk * tk * 18.0);
    }

    // 3つの独立した小枝房（左枝・中上冠枝・右枝）に分かれ、内部にも明確な木漏れ日空抜け窓を持つ24枚複葉スプレー（空抜け率約36〜39%）
    var leafSpecs = [
      // 根元の小葉2枚
      [246, 474, -2.55, 138, 74], [266, 474, -0.59, 138, 74],
      // ① 左分岐スプリグ（中央との間に空抜けギャップを残す）
      [196, 416, -2.84, 152, 82], [182, 396, -2.18, 156, 84],
      [138, 366, -2.72, 142, 78], [134, 344, -1.94, 154, 84],
      [104, 294, -2.28, 136, 74], [144, 286, -1.52, 146, 78],
      // ② 右分岐スプリグ（中央との間に空抜けギャップを残す）
      [316, 412, -0.30, 152, 82], [330, 392, -0.96, 156, 84],
      [374, 362, -0.42, 142, 78], [378, 340, -1.20, 154, 84],
      [408, 290, -0.86, 136, 74], [368, 282, -1.62, 146, 78],
      // ③ 左上小枝スプリグ（中段に木漏れ日窓を空けて上部に展開）
      [188, 214, -2.46, 152, 82], [166, 186, -1.92, 154, 82], [206, 174, -1.48, 148, 78],
      // ④ 右上小枝スプリグ
      [324, 210, -0.68, 152, 82], [346, 182, -1.22, 154, 82], [306, 170, -1.66, 148, 78],
      // ⑤ 中央主枝のまばらなアクセント葉（懐の太枝と青空が透けるよう間隔を空ける）
      [246, 366, -2.02, 136, 74], [266, 336, -1.12, 136, 74],
      [244, 156, -1.78, 142, 78], [268, 154, -1.36, 142, 78]
    ];

    function buildSingleBoughVariant(isShadeVariant, seedBase) {
      var sM = allocSurface(w, h, 0);
      var sR = allocSurface(w, h, 1);
      var hBuf = getHeightBuf(w, h);
      var dM = sM.i32;
      var dR = sR.i32;

      dM.fill(packRgba(34, 66, 28, 0));
      dR.fill(packGray(148));
      hBuf.fill(60);

      var twigs = [
        [256, 488, 253, 296, 255, 82, 4.0, 1.4],
        [255, 442, 166, 344, 78, 224, 3.2, 1.3],
        [256, 432, 346, 336, 434, 218, 3.2, 1.3],
        [253, 304, 174, 200, 110, 96, 2.5, 1.1],
        [255, 294, 338, 194, 402, 94, 2.5, 1.1]
      ];

      for (var tw = 0; tw < twigs.length; tw++) {
        var tg = twigs[tw];
        for (var st = 0; st <= 72; st++) {
          var tt = st / 72.0;
          var omt = 1.0 - tt;
          var bx = omt * omt * tg[0] + 2.0 * omt * tt * tg[2] + tt * tt * tg[4];
          var by = omt * omt * tg[1] + 2.0 * omt * tt * tg[3] + tt * tt * tg[5];
          var rad = tg[6] + (tg[7] - tg[6]) * tt;
          var radSq = rad * rad;
          var rCeil = (rad + 1.5) | 0;
          var ix0 = Math.max(5, (bx - rCeil) | 0), ix1 = Math.min(w - 6, (bx + rCeil) | 0);
          var iy0 = Math.max(5, (by - rCeil) | 0), iy1 = Math.min(h - 6, (by + rCeil) | 0);
          for (var py = iy0; py <= iy1; py++) {
            var dy = py - by;
            var dy2 = dy * dy;
            var rowOff = py << 9;
            for (var px = ix0; px <= ix1; px++) {
              var dx = px - bx;
              var d2 = dx * dx + dy2;
              if (d2 <= radSq) {
                var cyl = 1.0 - d2 / radSq;
                var idx = rowOff + px;
                dM[idx] = packRgba(46 + cyl * 34, 31 + cyl * 24, 20 + cyl * 15, 255);
                var ht = (115 + cyl * 75) | 0;
                if (ht > hBuf[idx]) hBuf[idx] = ht;
                dR[idx] = packGray(218);
              }
            }
          }
        }
      }

      for (var li = 0; li < leafSpecs.length; li++) {
        var ls = leafSpecs[li];
        var jAng = (hash2D(li, 3, seedBase) - 0.5) * 0.14;
        var jScale = 1.18 + hash2D(li, 7, seedBase) * 0.12;
        var bx0 = ls[0] + (hash2D(li, 11, seedBase) - 0.5) * 8.0;
        var by0 = ls[1] + (hash2D(li, 13, seedBase) - 0.5) * 8.0;
        var ang = ls[2] + jAng;
        var len = ls[3] * jScale;
        var wid = ls[4] * jScale * 0.5;

        var ca = Math.cos(ang), sa = Math.sin(ang);
        var rawTipX = bx0 + ca * len, rawTipY = by0 + sa * len;
        if (rawTipX < 14 || rawTipX > 497 || rawTipY < 14 || rawTipY > 497) {
          var sLim = 1.0;
          if (ca < -0.01) sLim = Math.min(sLim, (bx0 - 14) / (-ca * len));
          if (ca > 0.01)  sLim = Math.min(sLim, (497 - bx0) / (ca * len));
          if (sa < -0.01) sLim = Math.min(sLim, (by0 - 14) / (-sa * len));
          if (sa > 0.01)  sLim = Math.min(sLim, (497 - by0) / (sa * len));
          len *= Math.max(0.55, sLim);
        }
        var tipX = bx0 + ca * len, tipY = by0 + sa * len;
        var pad = wid + 3.0;
        var minX = Math.max(6, (Math.min(bx0, tipX) - pad) | 0);
        var maxX = Math.min(w - 7, (Math.max(bx0, tipX) + pad + 1) | 0);
        var minY = Math.max(6, (Math.min(by0, tipY) - pad) | 0);
        var maxY = Math.min(h - 7, (Math.max(by0, tipY) + pad + 1) | 0);

        var hTone = hash2D(li, 19, seedBase);
        var hAmber = hash2D(li, 29, seedBase);
        var baseR, baseG, baseB;
        if (!isShadeVariant) {
          baseR = 36 + hTone * 76 + (hAmber > 0.74 ? 44 : 0);
          baseG = 78 + hTone * 84 + (hAmber > 0.74 ? 14 : 0);
          baseB = 26 + hTone * 26;
        } else {
          baseR = 28 + hTone * 58 + (hAmber > 0.68 ? 58 : 0);
          baseG = 62 + hTone * 64 + (hAmber > 0.68 ? 24 : 0);
          baseB = 25 + hTone * 24;
        }

        var invLen = 1.0 / len;
        var invWid = 1.0 / Math.max(1.0, wid);
        var liShift = (li % 5) * 7;

        for (var py2 = minY; py2 <= maxY; py2++) {
          var dy2 = py2 - by0;
          var rowOff2 = py2 << 9;
          for (var px2 = minX; px2 <= maxX; px2++) {
            var dx2 = px2 - bx0;
            var uL = (dx2 * ca + dy2 * sa) * invLen;
            if (uL < 0.0 || uL >= 1.0) continue;
            var vPx = -dx2 * sa + dy2 * ca;
            var absV = vPx < 0 ? -vPx : vPx;
            if (absV > wid * 1.06) continue;

            var tIdx = (uL * 255.0) | 0;
            var serration = sinLut[((tIdx * 34 + li * 87) & SIN_MASK)] * 0.044;
            var halfW = wid * (leafEnvLut[tIdx] + serration);
            if (absV > halfW || halfW < 0.5) continue;

            var normV = absV / halfW;
            var bladeDome = leafDomeLut[(normV * 255.0) | 0];
            var midrib = midribLut[(absV * invWid * 255.0) | 0] * (1.0 - uL * 0.45);

            var latPhase = uL * 8.5 - normV * 1.45 + 4.0;
            var latFrac = latPhase - (latPhase | 0);
            var latDist = latFrac > 0.5 ? (1.0 - latFrac) : latFrac;
            var latVein = (latDist < 0.13 && normV > 0.08 && normV < 0.92) ? ((0.13 - latDist) * 5.0) : 0.0;
            var veinSum = midrib * 0.85 + latVein * 0.52;
            if (veinSum > 1.0) veinSum = 1.0;

            var gr = hashByteLut[rowOff2 + px2] * 0.045;
            var tipWarm = uL * uL * 18.0;

            var lr = baseR * (0.76 + 0.34 * bladeDome) + veinSum * 26.0 + tipWarm + gr;
            var lg = baseG * (0.78 + 0.32 * bladeDome) + veinSum * 30.0 + tipWarm * 0.75 + gr;
            var lb = baseB * (0.80 + 0.26 * bladeDome) + veinSum * 10.0 + gr * 0.5;

            var idx2 = rowOff2 + px2;
            dM[idx2] = packRgba(lr, lg, lb, 255);
            var hLeaf = (96 + bladeDome * 78 + midrib * 48 + latVein * 32 - normV * 14 + liShift) | 0;
            hBuf[idx2] = hLeaf < 0 ? 0 : (hLeaf > 255 ? 255 : hLeaf);
            dR[idx2] = packGray(112 + (1.0 - bladeDome) * 44 + veinSum * 52);
          }
        }
      }

      for (var by2 = 1; by2 < h - 1; by2++) {
        var rOff = by2 << 9;
        for (var bx2 = 1; bx2 < w - 1; bx2++) {
          var cIdx = rOff + bx2;
          if ((dM[cIdx] >>> 24) === 0) {
            var nCol = 0;
            if ((dM[cIdx - 1] >>> 24) === 255) nCol = dM[cIdx - 1];
            else if ((dM[cIdx + 1] >>> 24) === 255) nCol = dM[cIdx + 1];
            else if ((dM[cIdx - w] >>> 24) === 255) nCol = dM[cIdx - w];
            else if ((dM[cIdx + w] >>> 24) === 255) nCol = dM[cIdx + w];
            if (nCol !== 0) dM[cIdx] = nCol & 0x00ffffff;
          }
        }
      }

      return {
        map: commitSurface(THREE, sM, true, 1, 1, true),
        normalMap: buildNormalMapFromHeight(THREE, hBuf, w, h, 2.0, 1, 1, true),
        roughnessMap: commitSurface(THREE, sR, false, 1, 1, true)
      };
    }

    return {
      sun: buildSingleBoughVariant(false, 7103),
      shade: buildSingleBoughVariant(true, 8317)
    };
  }

  function generateGrassTuftAlphaTexture(THREE) {
    ensureLuts();
    var w = 256, h = 256;
    var sM = allocSurface(w, h, 0);
    var hBuf = getHeightBuf(w, h);
    var dM = sM.i32;

    dM.fill(packRgba(34, 58, 24, 0));
    hBuf.fill(64);

    var bladeCount = 14;
    for (var b = 0; b < bladeCount; b++) {
      var frac = b / (bladeCount - 1);
      var spread = (frac - 0.5) * 2.0;
      var x0 = 128 + spread * 46.0 + (hash2D(b, 1, 9203) - 0.5) * 10.0;
      var y0 = 251;
      var hBlade = 152 + hash2D(b, 2, 9203) * 76.0;
      var bend = spread * (42.0 + hash2D(b, 3, 9203) * 34.0) + (hash2D(b, 4, 9203) - 0.5) * 18.0;
      var cx = x0 + bend * 0.36;
      var cy = y0 - hBlade * 0.58;
      var x1 = x0 + bend;
      var y1 = Math.max(10, y0 - hBlade);
      var baseHalfW = 5.6 + hash2D(b, 5, 9203) * 2.4;
      var hueShift = hash2D(b, 6, 9203);

      var steps = 84;
      for (var s = 0; s <= steps; s++) {
        var t = s / steps;
        var omt = 1.0 - t;
        var bx = omt * omt * x0 + 2.0 * omt * t * cx + t * t * x1;
        var by = omt * omt * y0 + 2.0 * omt * t * cy + t * t * y1;
        var hw = baseHalfW * (1.0 - t * 0.88);
        var hwSq = hw * hw;
        var rCeil = (hw + 1.5) | 0;
        var ix0 = Math.max(3, (bx - rCeil) | 0), ix1 = Math.min(w - 4, (bx + rCeil) | 0);
        var iy0 = Math.max(3, (by - rCeil) | 0), iy1 = Math.min(h - 4, (by + rCeil) | 0);

        var cr = 29 + 95 * t + hueShift * 18.0;
        var cg = 51 + 112 * t + hueShift * 14.0;
        var cb = 22 + 40 * t;

        for (var py = iy0; py <= iy1; py++) {
          var dy = py - by;
          var dy2 = dy * dy;
          var rowOff = py << 8;
          for (var px = ix0; px <= ix1; px++) {
            var dx = px - bx;
            var d2 = dx * dx + dy2;
            if (d2 <= hwSq) {
              var ridge = 1.0 - d2 / Math.max(0.2, hwSq);
              var idx = rowOff + px;
              dM[idx] = packRgba(cr * (0.82 + 0.28 * ridge), cg * (0.82 + 0.28 * ridge), cb * (0.82 + 0.24 * ridge), 255);
              var hb = (96 + ridge * 115) | 0;
              if (hb > hBuf[idx]) hBuf[idx] = hb;
            }
          }
        }
      }
    }

    return {
      map: commitSurface(THREE, sM, true, 1, 1, true),
      normalMap: buildNormalMapFromHeight(THREE, hBuf, w, h, 1.8, 1, 1, true)
    };
  }

  function generateBothFoliageLeafSets(THREE) {
    ensureLuts();
    var w = 512, h = 512;
    var sM0 = allocSurface(w, h, 0), sR = allocSurface(w, h, 1);
    var hBuf = getHeightBuf(w, h);
    var dM0 = sM0.i32, dR = sR.i32;
    var inv = 1.0 / 512.0;
    var p = 0;

    for (var y = 0; y < h; y++) {
      var v = y * inv;
      var gyRow = y << 9;
      var f1Row = y << 9;
      var f2Row = (((y * 3) + 113) & 511) << 9;
      for (var x = 0; x < w; x++, p++) {
        var u = x * inv;
        var du = Math.abs(u - 0.5);
        var midrib = du < 0.08 ? (1.0 - du * 12.5) : 0.0;
        var lat = sinLut[(((v * 14.0 - du * 9.0) * 512.0) | 0) & SIN_MASK];
        var vein = midrib * 0.65 + (lat > 0.82 ? (lat - 0.82) * 2.2 : 0.0);
        var macro = fbmLut[f1Row + x];
        var meso = fbmLut[f2Row + (((x * 3) + 79) & 511)];
        var gr = grainLut[gyRow + x] - 0.5;
        var t = macro * 0.48 + meso * 0.26 + vein * 0.26 + gr * 0.07;
        if (t < 0.0) t = 0.0; else if (t > 1.0) t = 1.0;

        dM0[p] = packRgb(34 + 62 * t, 74 + 78 * t, 28 + 26 * t);
        var hv = (92 + t * 96 + vein * 58) | 0;
        hBuf[p] = hv < 0 ? 0 : (hv > 255 ? 255 : hv);
        dR[p] = packGray(148 + (1.0 - t) * 58);
      }
    }
    var nTex = buildNormalMapFromHeight(THREE, hBuf, w, h, 2.0, 1, 1, false);
    var rTex = commitSurface(THREE, sR, false, 1, 1, false);
    var mTex = commitSurface(THREE, sM0, true, 1, 1, false);
    return {
      standard: { map: mTex, normalMap: nTex, roughnessMap: rTex },
      instanced: { map: mTex, normalMap: nTex, roughnessMap: rTex }
    };
  }

  function generateFoliageLeafTextures(THREE) {
    return generateBothFoliageLeafSets(THREE).standard;
  }

  function generateGardenRockTextures(THREE) {
    ensureLuts();
    var w = 512, h = 512;
    var sM = allocSurface(w, h, 0), sR = allocSurface(w, h, 1);
    var hBuf = getHeightBuf(w, h);
    var dM = sM.i32, dR = sR.i32;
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
        var hv = (92 + meso * 96 + spec * 1.6) | 0;
        hBuf[p] = hv < 0 ? 0 : (hv > 255 ? 255 : hv);
        dR[p] = packGray(212 + damp * 28 - (cry > 98 ? 24 : 0));
      }
    }
    return {
      map: commitSurface(THREE, sM, true, 1, 1, false),
      normalMap: buildNormalMapFromHeight(THREE, hBuf, w, h, 2.8, 1, 1, false),
      roughnessMap: commitSurface(THREE, sR, false, 1, 1, false)
    };
  }

  // -------------------------------------------------------------------------
  // 15. 立体雲と西日ハローのある放課後の空ドーム (1024×512)
  // -------------------------------------------------------------------------
  function generateSkyGradientTexture(THREE) {
    ensureLuts();
    var w = 1024, h = 512;
    var surf = allocSurface(w, h, 0);
    var d = surf.i32;
    var sunU = 0.28;
    var sunV = 0.43;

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
        skyR = 25 + 50 * t0; skyG = 57 + 71 * t0; skyB = 102 + 82 * t0;
      } else if (v < 0.47) {
        var t1 = (v - 0.26) / 0.21;
        skyR = 75 + 121 * t1; skyG = 128 + 36 * t1; skyB = 184 - 32 * t1;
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
  // 16. 接触影（Contact AO）2段減衰テクスチャ ＆ 中庭西日木漏れ日ロングシャドウ
  // -------------------------------------------------------------------------
  function generateContactAOTexture(THREE, shapeType, innerRatioX, innerRatioZ) {
    var size = 256;
    var surf = allocSurface(size, size, 0);
    var d = surf.i32;
    var irx = typeof innerRatioX === 'number' ? innerRatioX : (shapeType === 'rect' ? 0.82 : (shapeType === 'capsule' ? 0.36 : 0.52));
    var irz = typeof innerRatioZ === 'number' ? innerRatioZ : (shapeType === 'rect' ? 0.82 : (shapeType === 'capsule' ? 0.80 : 0.52));
    var denomX = Math.max(0.01, 1.0 - irx);
    var capScaleY = 1.0 / Math.max(0.05, 1.0 - irz);
    var denomZ = Math.max(0.01, 1.0 - irz);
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

  function generateTreeDappleShadowTexture(THREE) {
    ensureLuts();
    var size = 256;
    var surf = allocSurface(size, size, 0);
    var d = surf.i32;
    var p = 0;
    for (var y = 0; y < size; y++) {
      var v = y / 255.0;
      var ny = v * 2.0 - 1.0;
      for (var x = 0; x < size; x++, p++) {
        var u = x / 255.0;
        var nx = u * 2.0 - 1.0;
        var crownSpread = v < 0.65 ? (1.0 - Math.pow((0.35 - v) * 1.5, 2) * 0.6) : (0.38 + (1.0 - v) * 1.6);
        var rx = nx / Math.max(0.22, crownSpread);
        var rad = Math.sqrt(rx * rx + ny * ny);
        if (rad >= 1.0) {
          d[p] = 0;
          continue;
        }
        var f1 = sampleFbm(u * 2.4 + 0.17, v * 2.1 + 0.31);
        var f2 = sampleFbm(u * 5.3 + 0.61, v * 4.7 + 0.19);
        var dapple = f1 * 0.55 + f2 * 0.45;
        var trunkBand = (v > 0.55 && Math.abs(nx) < 0.18) ? (1.0 - Math.abs(nx) / 0.18) * 0.85 : 0.0;
        var canopyMask = (dapple > 0.42) ? Math.min(1.0, (dapple - 0.36) * 2.3) : 0.12;
        var falloff = (1.0 - rad) * Math.sqrt(1.0 - rad);
        var alpha = Math.min(1.0, Math.max(trunkBand * falloff, canopyMask * falloff * (0.48 + 0.52 * (1.0 - v * 0.35))));
        d[p] = packRgba(12, 18, 10, (alpha * 215.0) | 0);
      }
    }
    return commitSurface(THREE, surf, false, 1, 1, true);
  }

  // -------------------------------------------------------------------------
  // 全マテリアルセット一括生成（350ms以内・室内外異種流用ゼロ）
  // -------------------------------------------------------------------------
  function createAllMaterialSets(THREE) {
    var floorMaps = generateFloorStoneTextures(THREE);
    var plankMapSets = generateDeskWoodPlankSet(THREE);
    var deskWoodPlanks = plankMapSets.map(function (pm) {
      return new THREE.MeshStandardMaterial({
        map: pm.map,
        normalMap: pm.normalMap,
        normalScale: new THREE.Vector2(0.42, 0.42),
        roughnessMap: pm.roughnessMap,
        roughness: 0.52,
        metalness: 0.02,
        envMapIntensity: 0.78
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
    var pottingSoilMaps = generatePottingSoilTextures(THREE);
    var pebbleGravelMaps = generatePebbleGravelTextures(THREE);
    var glassCausticTex = generateGlassCausticTexture(THREE);

    var brickSets = generateBothBrickSets(THREE);
    var plasterMaps = generatePlasterWallTextures(THREE);
    var grassMaps = generateGrassFoliageTextures(THREE);
    var treeBarkMaps = generateTreeBarkTextures(THREE);
    var foliageSets = generateBothFoliageLeafSets(THREE);
    var alphaBoughSets = generateAlphaFoliageBoughTextures(THREE);
    var grassTuftSets = generateGrassTuftAlphaTexture(THREE);
    var gardenRockMaps = generateGardenRockTextures(THREE);

    var aoRoundTex = generateContactAOTexture(THREE, 'round', 0.52, 0.52);
    var aoRectTex = generateContactAOTexture(THREE, 'rect', 0.82, 0.82);
    var aoCapsuleTex = generateContactAOTexture(THREE, 'capsule', 0.36, 0.80);
    var dappleShadowTex = generateTreeDappleShadowTexture(THREE);
    var skyTex = generateSkyGradientTexture(THREE);

    var coloredHexes = [0x2454A4, 0xE29C24, 0xC8382B, 0x3C8846, 0x6E4998, 0xB67C32, 0x3B92B8];
    var coloredPencilMaterials = coloredHexes.map(function (hex) {
      return new THREE.MeshStandardMaterial({
        color: hex,
        bumpMap: lacquerSets.player.bumpMap,
        bumpScale: 0.004,
        roughnessMap: lacquerSets.player.roughnessMap,
        roughness: 0.20,
        metalness: 0.04,
        envMapIntensity: 1.15
      });
    });
    var coloredWaxLeadMaterials = coloredHexes.map(function (hex) {
      return new THREE.MeshStandardMaterial({
        color: hex,
        bumpMap: graphiteSets.player.bumpMap,
        bumpScale: 0.010,
        roughness: 0.56,
        metalness: 0.0,
        envMapIntensity: 0.30
      });
    });

    var materials = {
      floorStone: new THREE.MeshStandardMaterial({
        map: floorMaps.map, normalMap: floorMaps.normalMap, normalScale: new THREE.Vector2(0.45, 0.45),
        roughnessMap: floorMaps.roughnessMap, roughness: 0.78, metalness: 0.04, envMapIntensity: 0.38
      }),
      deskWood: deskWoodPlanks[0],
      deskWoodPlanks: deskWoodPlanks,
      deskGrooveDark: new THREE.MeshStandardMaterial({
        map: plankMapSets[0].map, normalMap: plankMapSets[0].normalMap, normalScale: new THREE.Vector2(0.35, 0.35),
        color: 0x3B2213, roughness: 0.72, metalness: 0.0, envMapIntensity: 0.24
      }),
      deskUnderDark: new THREE.MeshStandardMaterial({
        map: plankMapSets[1].map, normalMap: plankMapSets[1].normalMap, normalScale: new THREE.Vector2(0.35, 0.35),
        color: 0x5E3E26, roughness: 0.68, metalness: 0.0, envMapIntensity: 0.22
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
        map: paperMaps.map, normalMap: paperMaps.normalMap, normalScale: new THREE.Vector2(0.24, 0.24),
        roughnessMap: paperMaps.roughnessMap, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.22
      }),
      notebookPageEdge: new THREE.MeshStandardMaterial({
        map: pageEdgeMaps.map, normalMap: pageEdgeMaps.normalMap, normalScale: new THREE.Vector2(0.45, 0.45),
        roughnessMap: pageEdgeMaps.roughnessMap, roughness: 0.94, metalness: 0.0, envMapIntensity: 0.20
      }),
      brickWall: new THREE.MeshStandardMaterial({
        map: brickSets.wall.map, normalMap: brickSets.wall.normalMap, normalScale: new THREE.Vector2(0.55, 0.55),
        roughnessMap: brickSets.wall.roughnessMap, roughness: 0.86, metalness: 0.02, envMapIntensity: 0.22
      }),
      plasterWall: new THREE.MeshStandardMaterial({
        map: plasterMaps.map, bumpMap: plasterMaps.bumpMap, bumpScale: 0.022,
        roughnessMap: plasterMaps.roughnessMap, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.20
      }),
      walkwayBrick: new THREE.MeshStandardMaterial({
        map: brickSets.walkway.map, normalMap: brickSets.walkway.normalMap, normalScale: new THREE.Vector2(0.55, 0.55),
        roughnessMap: brickSets.walkway.roughnessMap, roughness: 0.86, metalness: 0.02, envMapIntensity: 0.24
      }),
      courtyardGrass: new THREE.MeshStandardMaterial({
        map: grassMaps.map, normalMap: grassMaps.normalMap, normalScale: new THREE.Vector2(0.50, 0.50),
        roughnessMap: grassMaps.roughnessMap, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.24
      }),
      pottingSoil: new THREE.MeshStandardMaterial({
        map: pottingSoilMaps.map, normalMap: pottingSoilMaps.normalMap, normalScale: new THREE.Vector2(0.48, 0.48),
        roughnessMap: pottingSoilMaps.roughnessMap, roughness: 0.95, metalness: 0.0, envMapIntensity: 0.14
      }),
      pebbleGravel: new THREE.MeshStandardMaterial({
        map: pebbleGravelMaps.map, normalMap: pebbleGravelMaps.normalMap, normalScale: new THREE.Vector2(0.62, 0.62),
        roughnessMap: pebbleGravelMaps.roughnessMap, roughness: 0.84, metalness: 0.02, envMapIntensity: 0.22
      }),
      treeBark: new THREE.MeshStandardMaterial({
        map: treeBarkMaps.map, normalMap: treeBarkMaps.normalMap, normalScale: new THREE.Vector2(0.75, 0.75),
        roughnessMap: treeBarkMaps.roughnessMap, roughness: 0.93, metalness: 0.0, envMapIntensity: 0.18
      }),
      foliageLeaf: new THREE.MeshStandardMaterial({
        map: foliageSets.standard.map, normalMap: foliageSets.standard.normalMap, normalScale: new THREE.Vector2(0.38, 0.38),
        roughnessMap: foliageSets.standard.roughnessMap, roughness: 0.52, metalness: 0.0, envMapIntensity: 0.45,
        side: THREE.DoubleSide
      }),
      foliageLeafInstBase: new THREE.MeshStandardMaterial({
        map: foliageSets.instanced.map, normalMap: foliageSets.instanced.normalMap, normalScale: new THREE.Vector2(0.38, 0.38),
        roughnessMap: foliageSets.instanced.roughnessMap, roughness: 0.54, metalness: 0.0, envMapIntensity: 0.45
      }),
      foliageBoughSun: new THREE.MeshStandardMaterial({
        map: alphaBoughSets.sun.map, normalMap: alphaBoughSets.sun.normalMap, normalScale: new THREE.Vector2(0.38, 0.38),
        roughnessMap: alphaBoughSets.sun.roughnessMap, roughness: 0.52, metalness: 0.0, envMapIntensity: 0.48,
        alphaTest: 0.44, transparent: false, side: THREE.DoubleSide
      }),
      foliageBoughShade: new THREE.MeshStandardMaterial({
        map: alphaBoughSets.shade.map, normalMap: alphaBoughSets.shade.normalMap, normalScale: new THREE.Vector2(0.38, 0.38),
        roughnessMap: alphaBoughSets.shade.roughnessMap, roughness: 0.56, metalness: 0.0, envMapIntensity: 0.40,
        alphaTest: 0.44, transparent: false, side: THREE.DoubleSide
      }),
      grassTuftAlpha: new THREE.MeshStandardMaterial({
        map: grassTuftSets.map, normalMap: grassTuftSets.normalMap, normalScale: new THREE.Vector2(0.32, 0.32),
        roughness: 0.68, metalness: 0.0, envMapIntensity: 0.34,
        alphaTest: 0.42, transparent: false, side: THREE.DoubleSide
      }),
      gardenRock: new THREE.MeshStandardMaterial({
        map: gardenRockMaps.map, normalMap: gardenRockMaps.normalMap, normalScale: new THREE.Vector2(0.55, 0.55),
        roughnessMap: gardenRockMaps.roughnessMap, roughness: 0.86, metalness: 0.02, envMapIntensity: 0.24
      }),
      notebookCoverCloth: new THREE.MeshStandardMaterial({
        map: clothSets.cover.map, normalMap: clothSets.cover.normalMap, normalScale: new THREE.Vector2(0.32, 0.32),
        roughnessMap: clothSets.cover.roughnessMap, roughness: 0.84, metalness: 0.02, envMapIntensity: 0.28
      }),
      penPouchCloth: new THREE.MeshStandardMaterial({
        map: clothSets.pouch.map, normalMap: clothSets.pouch.normalMap, normalScale: new THREE.Vector2(0.32, 0.32),
        roughnessMap: clothSets.pouch.roughnessMap, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.24
      }),
      pouchLiningCloth: new THREE.MeshStandardMaterial({
        map: clothSets.lining.map, normalMap: clothSets.lining.normalMap, normalScale: new THREE.Vector2(0.32, 0.32),
        roughnessMap: clothSets.lining.roughnessMap, roughness: 0.94, metalness: 0.0, envMapIntensity: 0.08,
        side: THREE.DoubleSide
      }),
      curtainFabric: new THREE.MeshStandardMaterial({
        map: clothSets.curtain.map, normalMap: clothSets.curtain.normalMap, normalScale: new THREE.Vector2(0.32, 0.32),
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
      castIronMetal: new THREE.MeshStandardMaterial({
        map: metalSets.silver.map, bumpMap: metalSets.silver.bumpMap, bumpScale: 0.012,
        color: 0x262A2F, roughness: 0.48, metalness: 0.72, envMapIntensity: 0.75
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
      wetBrushBristle: new THREE.MeshStandardMaterial({
        map: clothSets.cover.map, color: 0x16383E,
        roughness: 0.24, metalness: 0.06, envMapIntensity: 0.90
      }),
      windowGlass: new THREE.MeshStandardMaterial({
        map: windowGlassMaps.map, roughnessMap: windowGlassMaps.roughnessMap,
        color: 0xE6F2FA, transparent: true, opacity: 0.13, roughness: 0.07, metalness: 0.10,
        envMapIntensity: 1.45, depthWrite: false
      }),
      ceramicPot: new THREE.MeshStandardMaterial({
        map: ceramicPotMaps.map, normalMap: ceramicPotMaps.normalMap, normalScale: new THREE.Vector2(0.45, 0.45),
        roughnessMap: ceramicPotMaps.roughnessMap, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.22
      }),
      rulerWood: new THREE.MeshStandardMaterial({
        map: rulerMaps.map, bumpMap: rulerMaps.bumpMap, bumpScale: 0.016,
        roughnessMap: rulerMaps.roughnessMap, roughness: 0.52, metalness: 0.02, envMapIntensity: 0.50
      }),
      coloredPencilMaterials: coloredPencilMaterials,
      coloredWaxLeadMaterials: coloredWaxLeadMaterials,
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
        map: plasterMaps.map, color: 0xA89F92, roughness: 0.86, metalness: 0.0, envMapIntensity: 0.20
      }),
      distantBuildingTrim: new THREE.MeshStandardMaterial({
        map: plasterMaps.map, color: 0xCBC2B4, roughness: 0.80, metalness: 0.0, envMapIntensity: 0.22
      }),
      distantBuildingWindow: new THREE.MeshStandardMaterial({
        color: 0x24303C, roughness: 0.18, metalness: 0.24, envMapIntensity: 0.85
      }),
      distantBuildingRoof: new THREE.MeshStandardMaterial({
        map: gardenRockMaps.map, normalMap: gardenRockMaps.normalMap, normalScale: new THREE.Vector2(0.30, 0.30),
        color: 0x525C6C, roughness: 0.74, metalness: 0.06, envMapIntensity: 0.26
      }),
      distantEaveShadow: new THREE.MeshStandardMaterial({
        color: 0x2B241E, roughness: 0.94, metalness: 0.0, envMapIntensity: 0.08
      }),
      midForestRidge: new THREE.MeshStandardMaterial({
        map: foliageSets.standard.map, normalMap: foliageSets.standard.normalMap, normalScale: new THREE.Vector2(0.28, 0.28),
        color: 0x456247, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.18
      }),
      distantHillRidge: new THREE.MeshStandardMaterial({
        map: foliageSets.standard.map, color: 0x5E7A64, roughness: 0.90, metalness: 0.0, envMapIntensity: 0.16
      }),
      skyDome: new THREE.MeshBasicMaterial({
        map: skyTex, side: THREE.BackSide, fog: false
      }),
      glassCaustic: new THREE.MeshBasicMaterial({
        map: glassCausticTex, transparent: true, opacity: 0.26,
        blending: THREE.AdditiveBlending, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
        toneMapped: false, fog: false
      }),
      treeDappleShadow: new THREE.MeshBasicMaterial({
        map: dappleShadowTex, transparent: true, depthWrite: false, opacity: 0.48,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
        toneMapped: false, fog: false
      }),
      contactAORound: new THREE.MeshBasicMaterial({
        map: aoRoundTex, transparent: true, depthWrite: false, opacity: 0.82,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
        toneMapped: false, fog: false
      }),
      contactAORect: new THREE.MeshBasicMaterial({
        map: aoRectTex, transparent: true, depthWrite: false, opacity: 0.86,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
        toneMapped: false, fog: false
      }),
      contactAOCapsule: new THREE.MeshBasicMaterial({
        map: aoCapsuleTex, transparent: true, depthWrite: false, opacity: 0.84,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
        toneMapped: false, fog: false
      })
    };

    return {
      materials: materials,
      waterMaps: waterMaps
    };
  }

  return {
    buildNormalMapFromHeight: buildNormalMapFromHeight,
    generateFloorStoneTextures: generateFloorStoneTextures,
    generateDeskWoodPlankSet: generateDeskWoodPlankSet,
    generateWoodGrainTextures: generateWoodGrainTextures,
    generateNotebookPaperTextures: generateNotebookPaperTextures,
    generateNotebookPageEdgeTextures: generateNotebookPageEdgeTextures,
    generatePencilLacquerTextures: generatePencilLacquerTextures,
    generateCedarConeTextures: generateCedarConeTextures,
    generateBrickWallTextures: generateBrickWallTextures,
    generateGrassFoliageTextures: generateGrassFoliageTextures,
    generateTreeBarkTextures: generateTreeBarkTextures,
    generateAlphaFoliageBoughTextures: generateAlphaFoliageBoughTextures,
    generateGrassTuftAlphaTexture: generateGrassTuftAlphaTexture,
    generatePottingSoilTextures: generatePottingSoilTextures,
    generatePebbleGravelTextures: generatePebbleGravelTextures,
    generateGlassCausticTexture: generateGlassCausticTexture,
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
    generateTreeDappleShadowTexture: generateTreeDappleShadowTexture,
    createAllMaterialSets: createAllMaterialSets
  };
});
