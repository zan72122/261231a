/**
 * procedural_textures.js
 * 実行時プロシージャルPBRテクスチャ生成モジュール（外部画像ゼロ・完全無文字）
 * - 連続ハイト値 h(u, v) ∈ [0, 1] から 3×3 Sobelフィルタ（周期境界対応）による接空間法線マップ normalMap を生成する buildPbrSet を実装
 * - 周期FBMノイズLUT（128×128 / 256×256）および高速サインLUTをモジュール初期化時に共通キャッシュし、全テクスチャ生成を < 300ms（上限450ms以内）で完了
 * - 3ゾーン描き分け車両床（1024×1024）、起毛モケット座面（1024×512）、化粧鋼板腰壁、ウォルナット窓枠（横・縦リピート分離）、
 *   天井ルーバー鋼板、座席下パンチングメタル、衣服布4種（杉綾ツイード・ケーブル編み・細番手コットン・綾織りデニム）、
 *   肌3種（skinFair / skinWarm / skinTan）、水面2層波法線、直線端接地AO、ソフトエッジ3D視線ビームを出力
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ProceduralTextures = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function clampByte(v) {
    return v < 0 ? 0 : v > 255 ? 255 : (v | 0);
  }

  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function smoothstep(edge0, edge1, x) {
    var t = (x - edge0) / (edge1 - edge0);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return t * t * (3.0 - 2.0 * t);
  }

  // 高速周期サインLUT（2048エントリ：1周期 [0..1) -> sin(2πt)）
  var SIN_SIZE = 2048;
  var SIN_MASK = SIN_SIZE - 1;
  var SIN_LUT = new Float32Array(SIN_SIZE);
  for (var si = 0; si < SIN_SIZE; si++) {
    SIN_LUT[si] = Math.sin((si / SIN_SIZE) * Math.PI * 2.0);
  }
  function fastSin01(cycles) {
    return SIN_LUT[((cycles * SIN_SIZE) | 0) & SIN_MASK];
  }
  function fastCos01(cycles) {
    return SIN_LUT[(((cycles + 0.25) * SIN_SIZE) | 0) & SIN_MASK];
  }

  var ISQ_MAX = 16.0;
  var ISQ_SCALE = 2047.0 / ISQ_MAX;
  var INV_SQRT_LUT = new Float32Array(2048);
  for (var qi = 0; qi < 2048; qi++) {
    INV_SQRT_LUT[qi] = 127.5 / Math.sqrt((qi / ISQ_SCALE) + 1.0);
  }

  function hash2D(ix, iy, periodX, periodY, seed) {
    var x = ((ix % periodX) + periodX) % periodX;
    var y = ((iy % periodY) + periodY) % periodY;
    var h = Math.imul(x + 374761393, 668265263) ^ Math.imul(y + 1274126177, 2246822519) ^ Math.imul(seed | 1, 3266489917);
    h = Math.imul(h ^ (h >>> 15), 2246822519);
    h = Math.imul(h ^ (h >>> 13), 3266489917);
    return ((h ^ (h >>> 16)) >>> 0) * 2.3283064365386963e-10;
  }

  function valueNoisePeriodic(u, v, freqX, freqY, seed) {
    var fx = u * freqX;
    var fy = v * freqY;
    var x0 = fx | 0;
    var y0 = fy | 0;
    var tx = fx - x0;
    var ty = fy - y0;
    var sx = tx * tx * (3.0 - 2.0 * tx);
    var sy = ty * ty * (3.0 - 2.0 * ty);

    var n00 = hash2D(x0, y0, freqX, freqY, seed);
    var n10 = hash2D(x0 + 1, y0, freqX, freqY, seed);
    var n01 = hash2D(x0, y0 + 1, freqX, freqY, seed);
    var n11 = hash2D(x0 + 1, y0 + 1, freqX, freqY, seed);

    var nx0 = n00 + (n10 - n00) * sx;
    var nx1 = n01 + (n11 - n01) * sx;
    return nx0 + (nx1 - nx0) * sy;
  }

  function buildPeriodicFbmLUT(size, baseFreq, octaves, seed) {
    var lut = new Float32Array(size * size);
    var invS = 1.0 / size;
    var shift = size === 256 ? 8 : 7;
    var mask = size - 1;
    for (var y = 0; y < size; y++) {
      var v = y * invS;
      var row = y << shift;
      for (var x = 0; x < size; x++) {
        var u = x * invS;
        var sum = 0.0;
        var amp = 0.5;
        var norm = 0.0;
        var fx = baseFreq;
        for (var o = 0; o < octaves; o++) {
          sum += amp * valueNoisePeriodic(u, v, fx, fx, seed + o * 97);
          norm += amp;
          amp *= 0.5;
          fx *= 2;
        }
        lut[row + x] = sum / norm;
      }
    }
    return { data: lut, tile512: lut, size: size, mask: mask, shift: shift };
  }

  // モジュール初期化時に1度だけ生成して共通キャッシュ再利用する周期FBMノイズLUT群（128×128 / 256×256）
  var LUT_B128 = buildPeriodicFbmLUT(128, 6, 3, 211);
  var LUT_M256 = buildPeriodicFbmLUT(256, 10, 3, 401);
  var LUT_F256 = buildPeriodicFbmLUT(256, 22, 3, 101);
  var SHARED_LUTS = {
    broad128_a: LUT_B128,
    broad128_b: LUT_B128,
    med256_a: LUT_M256,
    med256_b: LUT_M256,
    fine256_a: LUT_F256,
    fine256_b: LUT_F256
  };

  function sampleLUT(lutObj, u, v) {
    var s = lutObj.size;
    var m = lutObj.mask;
    var ix = (((u + 64.0) * s) | 0) & m;
    var iy = (((v + 64.0) * s) | 0) & m;
    return lutObj.data[(iy << lutObj.shift) + ix];
  }

  function makeCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function wrapThreeTexture(THREE, canvas, repeatX, repeatY, isColor, clampS, clampT) {
    var tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = clampS ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.wrapT = clampT ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.repeat.set(repeatX || 1, repeatY || 1);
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

  function clonePbrSetWithRepeat(THREE, baseSet, repeatX, repeatY, clampS, clampT) {
    function cloneTex(srcTex, isColor) {
      var t = new THREE.CanvasTexture(srcTex.image);
      t.wrapS = clampS ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
      t.wrapT = clampT ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
      t.repeat.set(repeatX || 1, repeatY || 1);
      if (isColor) {
        if ('colorSpace' in t && THREE.SRGBColorSpace) {
          t.colorSpace = THREE.SRGBColorSpace;
        } else if ('encoding' in t && THREE.sRGBEncoding) {
          t.encoding = THREE.sRGBEncoding;
        }
      }
      t.needsUpdate = true;
      return t;
    }
    var mapTex = cloneTex(baseSet.map, true);
    var normTex = cloneTex(baseSet.normalMap, false);
    var roughTex = cloneTex(baseSet.roughnessMap, false);
    return {
      map: mapTex,
      normalMap: normTex,
      bumpMap: roughTex,
      roughnessMap: roughTex
    };
  }

  /**
   * 量子化前の連続ハイト値 h(u, v) ∈ [0, 1] から 3×3 Sobelフィルタ（周期境界対応）で
   * 接空間法線マップ normalMap（リニア色空間）および map / roughnessMap を高速一括生成する
   */
  function allocPbrBuffers(width, height) {
    var colCanvas = makeCanvas(width, height);
    var normCanvas = makeCanvas(width, height);
    var roughCanvas = makeCanvas(width, height);
    var colCtx = colCanvas.getContext('2d');
    var normCtx = normCanvas.getContext('2d');
    var roughCtx = roughCanvas.getContext('2d');
    var colImg = colCtx.createImageData(width, height);
    var normImg = normCtx.createImageData(width, height);
    var roughImg = roughCtx.createImageData(width, height);
    return {
      colCanvas: colCanvas, normCanvas: normCanvas, roughCanvas: roughCanvas,
      colCtx: colCtx, normCtx: normCtx, roughCtx: roughCtx,
      colImg: colImg, normImg: normImg, roughImg: roughImg,
      col32: new Uint32Array(colImg.data.buffer),
      norm32: new Uint32Array(normImg.data.buffer),
      rough32: new Uint32Array(roughImg.data.buffer),
      heightBuf: new Int16Array(width * height)
    };
  }

  function finalizePbrBuffers(THREE, buf, width, height, repeatX, repeatY, strength, opts) {
    var options = opts || {};
    var clampS = !!options.clampS;
    var clampT = !!options.clampT;
    var heightBuf = buf.heightBuf;
    var norm32 = buf.norm32;

    // 3×3 Sobelフィルタ（10bit連続ハイト値に対する整数Sobel演算＋逆平方根LUTで高速生成）
    var sGain = ((strength !== undefined ? strength : 1.0) * 2.2) / 1024.0;
    var sGain2 = sGain * sGain * ISQ_SCALE;
    var wMask = width - 1;
    var hMask = height - 1;
    var nIdx = 0;

    for (var ny = 0; ny < height; ny++) {
      var ym1 = clampT ? (ny > 0 ? ny - 1 : 0) : ((ny - 1) & hMask);
      var yp1 = clampT ? (ny < height - 1 ? ny + 1 : height - 1) : ((ny + 1) & hMask);
      var rTop = ym1 * width;
      var rMid = ny * width;
      var rBot = yp1 * width;

      var xFirst = clampS ? 0 : wMask;
      var hTL = heightBuf[rTop + xFirst], hT = heightBuf[rTop];
      var hML = heightBuf[rMid + xFirst], hM = heightBuf[rMid];
      var hBL = heightBuf[rBot + xFirst], hB = heightBuf[rBot];

      for (var nx = 0; nx < width; nx++) {
        var xp1 = clampS ? (nx < width - 1 ? nx + 1 : width - 1) : ((nx + 1) & wMask);
        var hTR = heightBuf[rTop + xp1];
        var hMR = heightBuf[rMid + xp1];
        var hBR = heightBuf[rBot + xp1];

        var ix = (hTL - hTR) + ((hML - hMR) << 1) + (hBL - hBR);
        var iy = (hBL - hTL) + ((hB - hT) << 1) + (hBR - hTR);
        if ((ix | iy) === 0) {
          norm32[nIdx++] = 0xffff8080;
        } else {
          var d2Idx = ((ix * ix + iy * iy) * sGain2) | 0;
          var invLen = INV_SQRT_LUT[d2Idx > 2047 ? 2047 : d2Idx];
          var k = sGain * invLen;
          norm32[nIdx++] = 0xff000000 | (((invLen + 127.5) | 0) << 16) | (((iy * k + 127.5) | 0) << 8) | ((ix * k + 127.5) | 0);
        }

        hTL = hT; hT = hTR;
        hML = hM; hM = hMR;
        hBL = hB; hB = hBR;
      }
    }

    buf.colCtx.putImageData(buf.colImg, 0, 0);
    buf.normCtx.putImageData(buf.normImg, 0, 0);
    buf.roughCtx.putImageData(buf.roughImg, 0, 0);

    var mapTex = wrapThreeTexture(THREE, buf.colCanvas, repeatX, repeatY, true, clampS, clampT);
    var normTex = wrapThreeTexture(THREE, buf.normCanvas, repeatX, repeatY, false, clampS, clampT);
    var roughTex = wrapThreeTexture(THREE, buf.roughCanvas, repeatX, repeatY, false, clampS, clampT);

    return {
      map: mapTex,
      normalMap: normTex,
      bumpMap: roughTex,
      roughnessMap: roughTex
    };
  }

  function buildPbrSet(THREE, width, height, repeatX, repeatY, strength, pixelFn, opts) {
    var buf = allocPbrBuffers(width, height);
    var col32 = buf.col32;
    var rough32 = buf.rough32;
    var heightBuf = buf.heightBuf;
    var out = { r: 128, g: 128, b: 128, h: 0.5, rough: 128 };
    var invW = 1.0 / width;
    var invH = 1.0 / height;
    var pIdx = 0;
    for (var y = 0; y < height; y++) {
      var v = y * invH;
      for (var x = 0; x < width; x++) {
        var u = x * invW;
        pixelFn(u, v, x, y, out);
        var r0 = out.r | 0; if (r0 < 0) r0 = 0; else if (r0 > 255) r0 = 255;
        var g0 = out.g | 0; if (g0 < 0) g0 = 0; else if (g0 > 255) g0 = 255;
        var b0 = out.b | 0; if (b0 < 0) b0 = 0; else if (b0 > 255) b0 = 255;
        col32[pIdx] = 0xff000000 | (b0 << 16) | (g0 << 8) | r0;
        var hc = out.h;
        heightBuf[pIdx] = ((hc < 0 ? 0 : hc > 1 ? 1 : hc) * 1024.0) | 0;
        var rv = out.rough | 0; if (rv < 0) rv = 0; else if (rv > 255) rv = 255;
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, width, height, repeatX, repeatY, strength, opts);
  }

  // 高速チップ乱数LUT（256×256）
  var CHIP_LUT = new Float32Array(256 * 256);
  for (var cy = 0; cy < 256; cy++) {
    for (var cx = 0; cx < 256; cx++) {
      CHIP_LUT[(cy << 8) + cx] = hash2D(cx, cy, 256, 256, 307);
    }
  }

  // 1. 車両床（1024×1024, repeatX:1, repeatY:4：横断 u ∈ [0,1] を車体幅3.36mに1対1対応させた3ゾーン床）
  //    横断Xプロファイル（1024要素）を事前計算し100万ピクセルループの冗長計算を排除
  function generateFloorLinoleum(THREE) {
    var dFine = LUT_F256.data;
    var dBroad = LUT_B128.data;
    var buf = allocPbrBuffers(1024, 1024);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var inv = 1.0 / 1024.0;

    var zoneArr = new Uint8Array(1024);     // 0=座席下, 1=濃炭緑目地, 2=真鍮ライン, 3=中央通路
    var baseRArr = new Float32Array(1024);
    var baseGArr = new Float32Array(1024);
    var baseBArr = new Float32Array(1024);
    var baseHArr = new Float32Array(1024);
    var baseRgArr = new Float32Array(1024);
    var hatchUArr = new Uint8Array(1024);   // 1=縦ハッチ枠線, 2=ハッチ横範囲内

    for (var px = 0; px < 1024; px++) {
      var u = px * inv;
      if (u >= 0.30 && u <= 0.70) {
        zoneArr[px] = 3;
        var aisleNorm = (u - 0.30) * 2.5;
        var centerWear = fastSin01(aisleNorm * 0.5);
        var ribWave = fastCos01(u * 36.0);
        var ribGroove = ribWave < -0.35 ? -1.0 : (ribWave * 0.35);
        baseRArr[px] = 86 + centerWear * 7 + ribGroove * 5.5;
        baseGArr[px] = 96 + centerWear * 8 + ribGroove * 6.0;
        baseBArr[px] = 90 + centerWear * 6 + ribGroove * 5.5;
        baseHArr[px] = 0.56 + ribWave * 0.16;
        baseRgArr[px] = 138 - centerWear * 26 + (ribWave < -0.35 ? 18 : 0);
        var du = u > 0.5 ? (u - 0.5) : (0.5 - u);
        if (du > 0.1072 && du < 0.1128) hatchUArr[px] = 1;
        else if (du <= 0.1128) hatchUArr[px] = 2;
      } else if ((u >= 0.27 && u < 0.30) || (u > 0.70 && u <= 0.73)) {
        var bandT = u < 0.5 ? ((u - 0.27) * 33.333) : ((0.73 - u) * 33.333);
        if (bandT >= 0.42 && bandT <= 0.64) {
          zoneArr[px] = 2;
          baseRArr[px] = 138; baseGArr[px] = 118; baseBArr[px] = 74;
          baseHArr[px] = 0.66; baseRgArr[px] = 85;
        } else {
          zoneArr[px] = 1;
          baseRArr[px] = 42; baseGArr[px] = 48; baseBArr[px] = 46;
          baseHArr[px] = 0.34; baseRgArr[px] = 168;
        }
      } else {
        zoneArr[px] = 0;
        var edgeT = u < 0.27 ? (u * 3.7037) : ((1.0 - u) * 3.7037);
        if (edgeT < 0) edgeT = 0; else if (edgeT > 1) edgeT = 1;
        var sc = Math.sqrt(edgeT);
        baseRArr[px] = 16 + 14 * sc;
        baseGArr[px] = 20 + 16 * sc;
        baseBArr[px] = 21 + 14 * sc;
        baseHArr[px] = 0.44;
        baseRgArr[px] = 232 - sc * 34;
      }
    }

    var pIdx = 0;
    for (var y = 0; y < 1024; y++) {
      var v = y * inv;
      var fy = (((y * 3) >> 2) & 255) << 8;
      var by = (((y * 3) >> 4) & 127) << 7;
      var cy = ((y >> 1) & 255) << 8;
      var inHatchRangeV = (v >= 0.18 && v <= 0.82);
      var onHatchEdgeV = (v > 0.1772 && v < 0.1828) || (v > 0.8172 && v < 0.8228);
      var onJointV = (v > 0.4978 && v < 0.5022);

      for (var x = 0; x < 1024; x++) {
        var nFine = dFine[fy + (((x * 3) >> 2) & 255)];
        var nBroad = dBroad[by + (((x * 3) >> 4) & 127)];
        var chip = CHIP_LUT[cy + ((x >> 1) & 255)];
        var zn = zoneArr[x];
        var r = baseRArr[x], g = baseGArr[x], b = baseBArr[x];
        var h = baseHArr[x], rough = baseRgArr[x];

        if (zn === 3) {
          var nb = nBroad - 0.5;
          var nf = nFine - 0.5;
          r += nb * 16 + nf * 11;
          g += nb * 18 + nf * 11;
          b += nb * 16 + nf * 10;
          if (chip > 0.885) { r += 34; g += 33; b += 29; }
          else if (chip < 0.095) { r -= 32; g -= 34; b -= 30; }
          else if (chip > 0.79 && chip <= 0.83) { r += 16; g += 18; b += 14; }

          var hu = hatchUArr[x];
          var isSeam = onJointV || (hu === 1 && inHatchRangeV) || (hu >= 1 && onHatchEdgeV);
          if (isSeam) { r -= 24; g -= 24; b -= 24; h -= 0.28; }
          h += nf * 0.06;
          rough += (1.0 - nBroad) * 12;
          if (rough < 110) rough = 110; else if (rough > 145) rough = 145;
        } else if (zn === 2) {
          var sheen = 0.92 + (nFine - 0.5) * 0.18;
          r *= sheen; g *= sheen; b *= sheen;
          h += (nFine - 0.5) * 0.03;
        } else if (zn === 1) {
          var fn2 = (nFine - 0.5) * 7;
          r += fn2; g += fn2; b += fn2;
          h += (nFine - 0.5) * 0.04;
        } else {
          var nm = (nBroad - 0.5) * 5 + (nFine - 0.5) * 5;
          r += nm; g += nm; b += nm;
          if (chip > 0.93) { r += 7; g += 8; b += 7; }
          h += (nFine - 0.5) * 0.09;
          rough += (1.0 - nFine) * 6;
          if (rough < 195) rough = 195; else if (rough > 235) rough = 235;
        }

        var r0 = r | 0; if (r0 < 0) r0 = 0; else if (r0 > 255) r0 = 255;
        var g0 = g | 0; if (g0 < 0) g0 = 0; else if (g0 > 255) g0 = 255;
        var b0 = b | 0; if (b0 < 0) b0 = 0; else if (b0 > 255) b0 = 255;
        col32[pIdx] = 0xff000000 | (b0 << 16) | (g0 << 8) | r0;
        heightBuf[pIdx] = ((h < 0 ? 0 : h > 1 ? 1 : h) * 1024.0) | 0;
        var rv = rough | 0;
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, 1024, 1024, 1, 4, 1.25, { clampS: true, clampT: false });
  }

  // 2. サテンニス仕上げ濃色ウォルナット（512×512：導管凹凸 normalMap 強度0.8、導管rough=150・木肌rough=68）
  function generateWoodWalnutTrimBase(THREE) {
    var dB = LUT_B128.data, dF = LUT_F256.data;
    var buf = allocPbrBuffers(512, 512);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var inv = 1.0 / 512.0;
    var pIdx = 0;
    for (var y = 0; y < 512; y++) {
      var v7 = y * inv * 7.0;
      var by = (((y * 7) >> 4) & 127) << 7;
      var fy1 = (((y * 13) >> 2) & 255) << 8;
      var fy2 = ((y * 11) & 255) << 8;
      for (var x = 0; x < 512; x++) {
        var warp = dB[by + (((x * 3) >> 4) & 127)];
        var ring = 0.5 + 0.5 * fastSin01(v7 + warp * 2.35 + SIN_LUT[(x << 2) & 2047] * 0.18);
        var fineFiber = dF[fy1 + (((x * 3) >> 2) & 255)];
        var poreNoise = dF[fy2 + ((x * 2) & 255)];
        var isPore = poreNoise < 0.24 ? (0.24 - poreNoise) * 4.166 : 0.0;
        var shade = (0.74 + 0.30 * ring + (fineFiber - 0.5) * 0.10) * (1.0 - isPore * 0.32);
        var r0 = (98 * shade) | 0, g0 = (56 * shade) | 0, b0 = (33 * shade) | 0;
        col32[pIdx] = 0xff000000 | (b0 << 16) | (g0 << 8) | r0;
        heightBuf[pIdx] = ((0.62 + ring * 0.08 + (fineFiber - 0.5) * 0.05 - isPore * 0.34) * 1024.0) | 0;
        var rv = (68 + (1.0 - ring) * 14 + isPore * 82) | 0;
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, 512, 512, 1, 1, 0.80);
  }

  // 3. 濃色枕木・樹皮木材（512×512）
  function generateWoodSleeper(THREE) {
    var L = SHARED_LUTS;
    return buildPbrSet(THREE, 512, 512, 2, 2, 1.35, function (u, v, x, y, out) {
      var n = sampleLUT(L.med256_a, u * 1.1, v * 2.4);
      var fissure = sampleLUT(L.fine256_a, u * 1.8, v * 7.5);
      var ring = 0.5 + 0.5 * fastSin01(v * 11.0 + n * 3.0);
      var crack = fissure < 0.25 ? (0.25 - fissure) * 2.8 : 0.0;
      var shade = (0.68 + 0.34 * ring + (fissure - 0.5) * 0.18) * (1.0 - crack * 0.38);

      out.r = 78 * shade;
      out.g = 52 * shade;
      out.b = 36 * shade;
      out.h = 0.55 + ring * 0.18 + fissure * 0.12 - crack * 0.36;
      out.rough = 176 + crack * 55 + (1.0 - ring) * 24;
    });
  }

  // 4. 腰壁・妻壁用ウォームグレージュ化粧鋼板（512×512, repeat(6, 1)）
  function generateWallWainscotPanel(THREE) {
    var dF = LUT_F256.data, dB = LUT_B128.data;
    var buf = allocPbrBuffers(512, 512);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var pIdx = 0;
    for (var y = 0; y < 512; y++) {
      var v = y * (1.0 / 512.0);
      var vGrad = 0.93 + 0.09 * smoothstep(0.0, 0.85, v);
      var fy = ((y << 1) & 255) << 8;
      var by = (y >> 2) << 7;
      for (var x = 0; x < 512; x++) {
        var distSeam = x < 256 ? x : (512 - x);
        var seamGroove = distSeam < 7 ? (1.0 - distSeam / 7.0) : 0.0;
        var stipple = dF[fy + ((x << 1) & 255)];
        var broad = dB[by + (x >> 2)];
        var micro = (stipple - 0.5) * 9.0 + (broad - 0.5) * 6.0;
        var sMul = vGrad * (1.0 - seamGroove * 0.30);
        var r0 = ((178 + micro) * sMul) | 0;
        var g0 = ((172 + micro) * sMul) | 0;
        var b0 = ((156 + micro * 0.85) * sMul) | 0;
        col32[pIdx] = 0xff000000 | (b0 << 16) | (g0 << 8) | r0;
        heightBuf[pIdx] = ((0.55 + (stipple - 0.5) * 0.08 - seamGroove * 0.42) * 1024.0) | 0;
        var rv = (142 + (1.0 - stipple) * 24 + seamGroove * 30) | 0;
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, 512, 512, 6, 1, 0.75);
  }

  // 5. 天井用エッグシェル塗装鋼板＋中央空調ルーバースリット陰影（512×512, repeat(4, 6)）
  function generateCeilingEnamel(THREE) {
    var dF = LUT_F256.data;
    var buf = allocPbrBuffers(512, 512);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var pIdx = 0;
    for (var y = 0; y < 512; y++) {
      var v = y * (1.0 / 512.0);
      var seamY = (y < 5 || y > 506) ? 1.0 : 0.0;
      var inY = (y > 61 && y < 450);
      var lWave = fastSin01(v * 34.0) < -0.45;
      var fy = (((y * 3) >> 1) & 255) << 8;
      for (var x = 0; x < 512; x++) {
        var seam = (seamY > 0 || x < 5 || x > 506) ? 1.0 : 0.0;
        var louverSlot = (inY && lWave && x > 184 && x < 328) ? 1.0 : 0.0;
        var stipple = dF[fy + (((x * 3) >> 1) & 255)];
        var shade = 1.0 - seam * 0.14 - louverSlot * 0.34;
        var st = (stipple - 0.5) * 7.0;
        var r0 = ((232 + st) * shade) | 0;
        var g0 = ((228 + st) * shade) | 0;
        var b0 = ((218 + st) * shade) | 0;
        col32[pIdx] = 0xff000000 | (b0 << 16) | (g0 << 8) | r0;
        heightBuf[pIdx] = ((0.60 + (stipple - 0.5) * 0.04 - seam * 0.22 - louverSlot * 0.45) * 1024.0) | 0;
        var rv = (122 + (1.0 - stipple) * 20 + louverSlot * 65) | 0;
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, 512, 512, 4, 6, 0.65);
  }

  // 6. 座席下蹴込み用暗色パンチングメタル（512×512, repeat(8, 2)）
  function generateMetalPerforatedDark(THREE) {
    var dM = LUT_M256.data;
    var buf = allocPbrBuffers(512, 512);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var inv = 1.0 / 512.0;
    var pIdx = 0;
    for (var y = 0; y < 512; y++) {
      var v = y * inv;
      var borderY = (y < 56 || y > 455);
      var rowIdx = (v * 12.0) | 0;
      var rowShift = (rowIdx & 1) * 0.5;
      var dy = ((v * 12.0) % 1.0) - 0.5;
      var dy2 = dy * dy;
      var my = (((y * 5) >> 1) & 255) << 8;
      for (var x = 0; x < 512; x++) {
        var border = borderY || x < 26 || x > 486;
        var holeMask = 0.0;
        if (!border) {
          var dx = ((x * inv * 22.0 + rowShift) % 1.0) - 0.5;
          var d2 = dx * dx + dy2;
          if (d2 < 0.058) holeMask = 1.0;
          else if (d2 < 0.096) holeMask = (0.096 - d2) * 26.3;
        }
        var streak = dM[my + (((x * 3) >> 2) & 255)];
        var st = (streak - 0.5) * 7.0;
        var invH = 1.0 - holeMask;
        var r0 = ((28 + st) * invH + 10 * holeMask) | 0;
        var g0 = ((32 + st) * invH + 12 * holeMask) | 0;
        var b0 = ((36 + st) * invH + 14 * holeMask) | 0;
        col32[pIdx] = 0xff000000 | (b0 << 16) | (g0 << 8) | r0;
        heightBuf[pIdx] = ((0.58 * invH + 0.06 * holeMask + (border ? 0.08 : 0.0)) * 1024.0) | 0;
        var rv = (118 + (1.0 - streak) * 28 + holeMask * 62) | 0;
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, 512, 512, 8, 2, 1.35);
  }

  // 7. 起毛モケット座席（1024×512：織り目法線強度1.4＋1人分ごとのパイピング縫い目＆座面中央摩耗明度変化）
  function generateSeatMoquetteCrimson(THREE) {
    var L = SHARED_LUTS;
    var buf = allocPbrBuffers(1024, 512);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var invW = 1.0 / 1024.0, invH = 1.0 / 512.0;
    var pIdx = 0;
    for (var y = 0; y < 512; y++) {
      var v = y * invH;
      var weft = fastSin01(v * 64.0) * 0.5 + 0.5;
      var sinV = fastSin01(v * 0.5);
      var mv = ((v * 6.0) % 1.0) - 0.5; if (mv < 0) mv = -mv;
      for (var x = 0; x < 1024; x++) {
        var u = x * invW;
        var warp = fastSin01(u * 98.0) * 0.5 + 0.5;
        var plush = ((x + y) & 2) ? (warp * 0.68 + 0.32) : (weft * 0.68 + 0.32);
        var tuft = LUT_F256.data[((y & 255) << 8) + (x & 255)];
        var broadNap = LUT_B128.data[(((y >> 2) & 127) << 7) + ((x >> 2) & 127)];
        var mu = ((u * 12.0) % 1.0) - 0.5; if (mu < 0) mu = -mu;
        var jacquard = (mu + mv) < 0.20 ? 1.07 : 0.98;
        var edgeDist = u < 0.5 ? u : (1.0 - u);
        var seamCrease = edgeDist < 0.032 ? (1.0 - edgeDist * 31.25) : 0.0;
        var pipingBead = (edgeDist >= 0.012 && edgeDist < 0.026) ? 1.0 : 0.0;
        var centerWell = fastSin01(u * 0.5) * sinV;
        var tone = (0.28 + 0.42 * centerWell + 0.22 * plush + (tuft - 0.5) * 0.14 + (broadNap - 0.5) * 0.08) *
                   jacquard * (1.0 - seamCrease * 0.44) + pipingBead * 0.12;
        if (tone < 0) tone = 0; else if (tone > 1) tone = 1;
        var r0 = (76 + 100 * tone) | 0;
        var g0 = (14 + 24 * tone) | 0;
        var b0 = (24 + 32 * tone) | 0;
        col32[pIdx] = 0xff000000 | (b0 << 16) | (g0 << 8) | r0;
        var hc = 0.46 + plush * 0.26 + tuft * 0.12 - seamCrease * 0.32 + pipingBead * 0.22;
        heightBuf[pIdx] = ((hc < 0 ? 0 : hc > 1 ? 1 : hc) * 1024.0) | 0;
        var rv = (216 + (1.0 - plush) * 26 - centerWell * 12) | 0;
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, 1024, 512, 1, 1, 1.40);
  }

  // 8a. fabricHerringbone（ツイード杉綾織り：512×512）
  function generateFabricHerringbone(THREE) {
    var dF = LUT_F256.data;
    var buf = allocPbrBuffers(512, 512);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var zigArr = new Float32Array(512);
    for (var zx = 0; zx < 512; zx++) {
      var col = (zx / 512.0) * 24.0;
      var ci = col | 0;
      var cf = col - ci;
      zigArr[zx] = ((ci & 1) ? cf : (1.0 - cf)) * 3.0;
    }
    var pIdx = 0;
    for (var y = 0; y < 512; y++) {
      var v96 = (y / 512.0) * 96.0;
      var fy = (((y * 3) >> 1) & 255) << 8;
      var cy = ((y >> 1) & 255) << 8;
      for (var x = 0; x < 512; x++) {
        var twill = 0.5 + 0.5 * fastSin01(v96 + zigArr[x]);
        var slub = dF[fy + (((x * 3) >> 1) & 255)];
        var fleck = CHIP_LUT[cy + ((x >> 1) & 255)];
        var val = (198 + twill * 36 + (slub - 0.5) * 22 + (fleck > 0.88 ? 18 : fleck < 0.10 ? -20 : 0)) | 0;
        if (val < 0) val = 0; else if (val > 255) val = 255;
        var vb = (val * 0.96) | 0;
        col32[pIdx] = 0xff000000 | (vb << 16) | (val << 8) | val;
        heightBuf[pIdx] = ((0.42 + twill * 0.34 + slub * 0.12) * 1024.0) | 0;
        var rv = (214 + (1.0 - twill) * 28) | 0;
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, 512, 512, 4, 4, 1.15);
  }

  // 8b. fabricCableKnit（立体ケーブル編みニット：512×512）
  function generateFabricCableKnit(THREE) {
    var dF = LUT_F256.data;
    var buf = allocPbrBuffers(512, 512);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var lxArr = new Float32Array(512);
    var inCable = new Uint8Array(512);
    for (var cx = 0; cx < 512; cx++) {
      var cu = ((cx / 512.0) * 8.0) % 1.0;
      if (cu >= 0.18 && cu <= 0.82) {
        inCable[cx] = 1;
        lxArr[cx] = (cu - 0.5) * 3.125;
      }
    }
    var pIdx = 0;
    for (var y = 0; y < 512; y++) {
      var v = y * (1.0 / 512.0);
      var twist = fastSin01(v * 8.0) * 0.45;
      var stitch = 0.88 + 0.12 * fastSin01(v * 42.0);
      var purl = 0.5 + 0.5 * fastSin01(v * 36.0);
      var fy = ((y << 1) & 255) << 8;
      for (var x = 0; x < 512; x++) {
        var fuzz = dF[fy + ((x << 1) & 255)];
        var h, shade;
        if (inCable[x]) {
          var lx = lxArr[x];
          var da = lx - twist, db = lx + twist;
          var sa = 1.0 - da * da * 2.2, sb = 1.0 - db * db * 2.2;
          var dome = (sa > sb ? (sa > 0 ? sa : 0) : (sb > 0 ? sb : 0)) * stitch;
          h = 0.38 + dome * 0.52 + (fuzz - 0.5) * 0.06;
          shade = 0.72 + dome * 0.34 + (fuzz - 0.5) * 0.08;
        } else {
          h = 0.22 + purl * 0.16 + (fuzz - 0.5) * 0.05;
          shade = 0.62 + purl * 0.18;
        }
        var val = (228 * shade) | 0; if (val > 255) val = 255;
        var vg = (val * 0.98) | 0, vb = (val * 0.94) | 0;
        col32[pIdx] = 0xff000000 | (vb << 16) | (vg << 8) | val;
        heightBuf[pIdx] = (h * 1024.0) | 0;
        var rv = (224 + (1.0 - fuzz) * 22) | 0;
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, 512, 512, 3, 3, 1.65);
  }

  // 8c. fabricCrispCotton（細番手シャツ・コート布：512×512）
  function generateFabricCrispCotton(THREE) {
    var dB = LUT_B128.data;
    var buf = allocPbrBuffers(512, 512);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var pIdx = 0;
    for (var y = 0; y < 512; y++) {
      var v = y * (1.0 / 512.0);
      var by = (((y * 3) >> 3) & 127) << 7;
      for (var x = 0; x < 512; x++) {
        var u = x * (1.0 / 512.0);
        var fineTwill = 0.5 + 0.5 * SIN_LUT[(((x + y) * 640) >> 1) & 2047];
        var cross = 0.5 + 0.5 * SIN_LUT[(((x * 2 - y) * 320) >> 1) & 2047];
        var fold = dB[by + (((x * 3) >> 3) & 127)];
        var val = (236 * (0.88 + fineTwill * 0.08 + cross * 0.04 + (fold - 0.5) * 0.08)) | 0;
        var vb = (val * 0.99) | 0;
        col32[pIdx] = 0xff000000 | (vb << 16) | (val << 8) | val;
        heightBuf[pIdx] = ((0.48 + fineTwill * 0.16 + (fold - 0.5) * 0.12) * 1024.0) | 0;
        var rv = (186 + (1.0 - fineTwill) * 24) | 0;
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, 512, 512, 4, 4, 0.72);
  }

  // 8d. fabricDenimTwill（綾織りパンツ・デニム布：512×512）
  function generateFabricDenimTwill(THREE) {
    var dF = LUT_F256.data;
    var buf = allocPbrBuffers(512, 512);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var pIdx = 0;
    for (var y = 0; y < 512; y++) {
      var fy = ((y * 5) >> 1 & 255) << 8;
      for (var x = 0; x < 512; x++) {
        var diag = 0.5 + 0.5 * SIN_LUT[((x * 432 - y * 216) & 2047)];
        var wale = 0.5 + 0.5 * SIN_LUT[((x * 352) & 2047)];
        var yarn = dF[fy + (x & 255)];
        var mix = diag * 0.62 + wale * 0.38;
        var val = (210 * (0.78 + mix * 0.24 + (yarn - 0.5) * 0.14)) | 0;
        col32[pIdx] = 0xff000000 | (val << 16) | (val << 8) | val;
        heightBuf[pIdx] = ((0.38 + mix * 0.32 + yarn * 0.10) * 1024.0) | 0;
        var rv = (206 + (1.0 - mix) * 32) | 0;
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, 512, 512, 4, 4, 1.15);
  }

  // 9. 伝統織り布（車掌サージ制服・駅の旗ペナント用：512×512）
  function generateFabricWeave(THREE, baseColor, repeatX, repeatY) {
    var L = SHARED_LUTS;
    return buildPbrSet(THREE, 512, 512, repeatX || 3, repeatY || 3, 0.95, function (u, v, x, y, out) {
      var warp = fastSin01(u * 56.0) * 0.5 + 0.5;
      var weft = fastSin01(v * 56.0) * 0.5 + 0.5;
      var weave = ((x + y) & 2) ? (warp * 0.65 + 0.35) : (weft * 0.65 + 0.35);
      var tuft = sampleLUT(L.broad128_b, u * 2.0, v * 2.0);
      var shade = 0.84 + 0.20 * weave + (tuft - 0.5) * 0.12;

      out.r = baseColor[0] * shade;
      out.g = baseColor[1] * shade;
      out.b = baseColor[2] * shade;
      out.h = 0.42 + weave * 0.28 + tuft * 0.10;
      out.rough = 198 + (1.0 - weave) * 38;
    });
  }

  // 10. ヘアライン金属・真鍮（512×512）
  function generateBrushedMetal(THREE, baseColor) {
    var dM = LUT_M256.data, dF = LUT_F256.data;
    var buf = allocPbrBuffers(512, 512);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var br = baseColor[0], bg = baseColor[1], bb = baseColor[2];
    var pIdx = 0;
    for (var y = 0; y < 512; y++) {
      var v6 = (y / 512.0) * 6.0;
      var my = ((y * 7) & 255) << 8;
      var fy = ((y * 12) & 255) << 8;
      for (var x = 0; x < 512; x++) {
        var streak = dM[my + ((x >> 2) & 255)];
        var micro = dF[fy + ((x >> 2) & 255)];
        var sheen = 0.88 + 0.08 * fastSin01(v6 + streak * 0.8) + (streak - 0.5) * 0.16;
        var r0 = (br * sheen) | 0; if (r0 > 255) r0 = 255;
        var g0 = (bg * sheen) | 0; if (g0 > 255) g0 = 255;
        var b0 = (bb * sheen) | 0; if (b0 > 255) b0 = 255;
        col32[pIdx] = 0xff000000 | (b0 << 16) | (g0 << 8) | r0;
        heightBuf[pIdx] = ((0.48 + streak * 0.16 + micro * 0.08) * 1024.0) | 0;
        var rv = (44 + (1.0 - streak) * 44) | 0;
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, 512, 512, 2, 2, 0.55);
  }

  // 11. 肌テクスチャ3種（skinFair / skinWarm / skinTan：512×512、共通キメnormalMap/roughnessMap＋直接バッファ書き込みで高速化）
  function generateSkinTonesSet(THREE) {
    var dM = LUT_M256.data, dF = LUT_F256.data;
    var buf = allocPbrBuffers(512, 512);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var pIdx = 0;
    for (var y = 0; y < 512; y++) {
      var my = (y & 255) << 8;
      var fy = (((y * 5) >> 1) & 255) << 8;
      for (var x = 0; x < 512; x++) {
        var soft = dM[my + (x & 255)];
        var pore = dF[fy + (((x * 5) >> 1) & 255)];
        var warmth = 0.96 + (soft - 0.5) * 0.07 + (pore - 0.5) * 0.03;
        var dSoft = 0.5 - soft;
        var sr = (236 * warmth) | 0; if (sr > 255) sr = 255;
        var sg = (188 * (warmth - dSoft * 0.015)) | 0; if (sg > 255) sg = 255;
        var sb = (150 * (warmth - dSoft * 0.022)) | 0; if (sb > 255) sb = 255;
        col32[pIdx] = 0xff000000 | (sb << 16) | (sg << 8) | sr;
        heightBuf[pIdx] = ((0.50 + (pore - 0.5) * 0.08 + (soft - 0.5) * 0.05) * 1024.0) | 0;
        var rv = (148 + (1.0 - pore) * 24) | 0;
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    var baseWarm = finalizePbrBuffers(THREE, buf, 512, 512, 1, 1, 0.32);

    function makeSkinAlbedoVariant(rgb, shift) {
      var c = makeCanvas(512, 512);
      var ctx = c.getContext('2d');
      var img = ctx.createImageData(512, 512);
      var c32 = new Uint32Array(img.data.buffer);
      var shiftTex = (shift * 256.0) | 0;
      var rBase = rgb[0], gBase = rgb[1], bBase = rgb[2];
      var idx = 0;
      for (var yy = 0; yy < 512; yy++) {
        var my2 = (yy & 255) << 8;
        var fy2 = (((yy * 5) >> 1) & 255) << 8;
        for (var xx = 0; xx < 512; xx++) {
          var soft2 = dM[my2 + ((xx + shiftTex) & 255)];
          var pore2 = dF[fy2 + (((xx * 5) >> 1) & 255)];
          var w2 = 0.96 + (soft2 - 0.5) * 0.07 + (pore2 - 0.5) * 0.03;
          var ds2 = 0.5 - soft2;
          var r2 = (rBase * w2) | 0; if (r2 > 255) r2 = 255; else if (r2 < 0) r2 = 0;
          var g2 = (gBase * (w2 - ds2 * 0.015)) | 0; if (g2 > 255) g2 = 255; else if (g2 < 0) g2 = 0;
          var b2 = (bBase * (w2 - ds2 * 0.022)) | 0; if (b2 > 255) b2 = 255; else if (b2 < 0) b2 = 0;
          c32[idx++] = 0xff000000 | (b2 << 16) | (g2 << 8) | r2;
        }
      }
      ctx.putImageData(img, 0, 0);
      return {
        map: wrapThreeTexture(THREE, c, 1, 1, true, false, false),
        normalMap: baseWarm.normalMap,
        bumpMap: baseWarm.roughnessMap,
        roughnessMap: baseWarm.roughnessMap
      };
    }

    return {
      skinFair: makeSkinAlbedoVariant([246, 206, 178], 0.23),
      skinWarm: baseWarm,
      skinTan: makeSkinAlbedoVariant([214, 162, 124], 0.61)
    };
  }

  // 12. 車窓外の草・土の地面（1024×1024：直接バッファ書き込みによるモノモーフィック高速化）
  function generateGrassEarth(THREE) {
    var tPatch = LUT_M256.data;
    var tBlade = LUT_F256.data;
    var buf = allocPbrBuffers(1024, 1024);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var pIdx = 0;
    for (var y = 0; y < 1024; y++) {
      var py = (y >> 2) << 8;
      var by = (y & 255) << 8;
      for (var x = 0; x < 1024; x++) {
        var patch = tPatch[py + (x >> 2)];
        var blade = tBlade[by + ((x >> 1) & 255)];
        var soilMix = (0.40 - patch) * 3.2;
        if (soilMix < 0) soilMix = 0; else if (soilMix > 1) soilMix = 1;
        var invS = 1.0 - soilMix;
        var r0 = ((62 + blade * 46 + patch * 24) * invS + (104 + blade * 32) * soilMix) | 0;
        var g0 = ((104 + blade * 58 + patch * 24) * invS + (76 + blade * 24) * soilMix) | 0;
        var b0 = ((42 + blade * 22) * invS + (48 + blade * 18) * soilMix) | 0;
        col32[pIdx] = 0xff000000 | (b0 << 16) | (g0 << 8) | r0;
        heightBuf[pIdx] = ((0.32 + blade * 0.48 * (1.0 - 0.35 * soilMix) + patch * 0.12) * 1024.0) | 0;
        var rv = (188 + (1.0 - blade) * 52) | 0;
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, 1024, 1024, 8, 18, 1.35);
  }

  // 13. 石・レンガ（512×512：直接バッファ書き込みで高速化）
  function generateStoneBrick(THREE) {
    var dM = LUT_M256.data, dF = LUT_F256.data;
    var buf = allocPbrBuffers(512, 512);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var pIdx = 0;
    for (var y = 0; y < 512; y++) {
      var v = y * (1.0 / 512.0);
      var row = y >> 6;
      var rowRem = y & 63;
      var rowMortar = (rowRem < 5 || rowRem > 58);
      var xShift = (row & 1) << 6;
      var my = (y & 255) << 8;
      var fy = (((y * 3) >> 1) & 255) << 8;
      var rowChip = (row & 255) << 8;
      var vMoss = (0.30 - v) * 1.5;
      for (var x = 0; x < 512; x++) {
        var xw = x + xShift;
        var col = xw >> 7;
        var colRem = xw & 127;
        var n = dM[my + (x & 255)];
        var grain = dF[fy + (((x * 3) >> 1) & 255)];
        if (rowMortar || colRem < 6 || colRem > 122) {
          var mr = (84 + n * 22) | 0;
          var mg = (82 + n * 22) | 0;
          var mb = (78 + n * 18) | 0;
          col32[pIdx] = 0xff000000 | (mb << 16) | (mg << 8) | mr;
          heightBuf[pIdx] = ((0.18 + n * 0.10) * 1024.0) | 0;
          rough32[pIdx] = 0xffe8e8e8; // 232
        } else {
          var blockTone = CHIP_LUT[rowChip + (col & 255)];
          var warm = (blockTone - 0.5) * 30.0;
          var moss = vMoss + (n - 0.55) * 1.2;
          moss = (moss < 0.0 ? 0.0 : moss > 1.0 ? 1.0 : moss) * 0.36;
          var invM = 1.0 - moss;
          var gr = (grain - 0.5) * 34.0;
          var r0 = ((126 + warm + gr) * invM + 68 * moss) | 0;
          var g0 = ((118 + warm * 0.7 + gr) * invM + 98 * moss) | 0;
          var b0 = ((110 + warm * 0.4 + gr) * invM + 54 * moss) | 0;
          if (r0 < 0) r0 = 0; else if (r0 > 255) r0 = 255;
          if (g0 < 0) g0 = 0; else if (g0 > 255) g0 = 255;
          if (b0 < 0) b0 = 0; else if (b0 > 255) b0 = 255;
          col32[pIdx] = 0xff000000 | (b0 << 16) | (g0 << 8) | r0;
          heightBuf[pIdx] = ((0.52 + grain * 0.32 + (blockTone - 0.5) * 0.08) * 1024.0) | 0;
          var rv = (176 + (1.0 - grain) * 52) | 0;
          rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        }
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, 512, 512, 4, 2, 1.50);
  }

  // 14. バラスト砕石（512×512）
  function generateBallastGravel(THREE) {
    var dF = LUT_F256.data;
    var buf = allocPbrBuffers(512, 512);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var rustArr = new Float32Array(512);
    for (var rx = 0; rx < 512; rx++) {
      var u = rx / 512.0;
      var du = u > 0.5 ? (u - 0.5) : (0.5 - u);
      rustArr[rx] = clamp01(1.0 - du * 2.4) * 0.28;
    }
    var pIdx = 0;
    for (var y = 0; y < 512; y++) {
      var cy = ((y >> 2) & 255) << 8;
      var fy = ((y * 3) & 255) << 8;
      for (var x = 0; x < 512; x++) {
        var pebbleA = CHIP_LUT[cy + ((x >> 2) & 255)];
        var pebbleB = dF[fy + ((x * 3) & 255)];
        var rust = rustArr[x];
        var invR = 1.0 - rust;
        var base = 76 + pebbleA * 46 + (pebbleB - 0.5) * 34;
        var r0 = (base * invR + (base * 1.12 + 16) * rust) | 0;
        var g0 = (base * 0.96 * invR + (base * 0.86) * rust) | 0;
        var b0 = (base * 0.93 * invR + (base * 0.72) * rust) | 0;
        col32[pIdx] = 0xff000000 | (b0 << 16) | (g0 << 8) | r0;
        heightBuf[pIdx] = ((0.25 + pebbleB * 0.52 + pebbleA * 0.20) * 1024.0) | 0;
        var rv = (212 + (1.0 - pebbleB) * 34) | 0;
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, 512, 512, 4, 24, 1.65);
  }

  // 15. 掘り込まれた河道のきらめく水面＆副波法線（512×512）
  function generateWaterSurface(THREE) {
    var dM = LUT_M256.data, dF = LUT_F256.data;
    var buf = allocPbrBuffers(512, 512);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var pIdx = 0;
    for (var y = 0; y < 512; y++) {
      var v = y * (1.0 / 512.0);
      var v14 = v * 14.0;
      var sOff1 = (fastSin01(v * 2.0) * 25.0) | 0;
      var sOff2 = (fastCos01(v * 3.0) * 20.0) | 0;
      var my = (y & 255) << 8;
      var fy = (((y * 3) >> 1) & 255) << 8;
      for (var x = 0; x < 512; x++) {
        var w1 = dM[my + ((((x * 3) >> 2) + sOff1) & 255)];
        var w2 = dF[fy + ((((x * 5) >> 2) - sOff2) & 255)];
        var ripple = 0.5 + 0.5 * fastSin01(v14 + w1 * 2.6 + SIN_LUT[(x << 3) & 2047] * 0.35);
        var h = w1 * 0.42 + w2 * 0.33 + ripple * 0.25;
        if (h < 0) h = 0; else if (h > 1) h = 1;
        var crest = (h - 0.56) * 2.6;
        if (crest < 0) crest = 0; else if (crest > 1) crest = 1;
        var r0 = (24 + w1 * 28 + crest * 78) | 0;
        var g0 = (66 + w1 * 44 + crest * 74) | 0;
        var b0 = (88 + w2 * 48 + crest * 64) | 0;
        col32[pIdx] = 0xff000000 | (b0 << 16) | (g0 << 8) | r0;
        heightBuf[pIdx] = (h * 1024.0) | 0;
        var rv = (18 + (1.0 - crest) * 26) | 0;
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, 512, 512, 3, 12, 1.35);
  }

  // 16. シボ革・樹葉（512×512）
  function generateOrganicSurface(THREE, mode, baseColor) {
    var isLeather = mode === 'leather';
    var dF = LUT_F256.data, dB = LUT_B128.data;
    var buf = allocPbrBuffers(512, 512);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var br = baseColor[0], bg = baseColor[1], bb = baseColor[2];
    var pIdx = 0;
    for (var y = 0; y < 512; y++) {
      var fy = (((y * 5) >> 2) & 255) << 8;
      var by = (y >> 2) << 7;
      for (var x = 0; x < 512; x++) {
        var n = dF[fy + (((x * 5) >> 2) & 255)];
        var broad = dB[by + (x >> 2)];
        var shade = isLeather ? (0.84 + 0.26 * n + (broad - 0.5) * 0.08) : (0.72 + 0.48 * n + (broad - 0.5) * 0.16);
        var r0 = (br * shade) | 0; if (r0 > 255) r0 = 255;
        var g0 = (bg * shade) | 0; if (g0 > 255) g0 = 255;
        var b0 = (bb * shade) | 0; if (b0 > 255) b0 = 255;
        col32[pIdx] = 0xff000000 | (b0 << 16) | (g0 << 8) | r0;
        heightBuf[pIdx] = ((isLeather ? (0.38 + n * 0.36) : (0.26 + n * 0.58)) * 1024.0) | 0;
        var rv = (isLeather ? (112 + (1.0 - n) * 48) : (174 + (1.0 - n) * 46)) | 0;
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, 512, 512, 2, 2, isLeather ? 1.05 : 1.35);
  }

  // 17. 円形接地AO（256×256）
  function generateContactAOTexture(THREE) {
    var c = makeCanvas(256, 256);
    var ctx = c.getContext('2d');
    var g = ctx.createRadialGradient(128, 128, 8, 128, 128, 124);
    g.addColorStop(0.0, 'rgba(8, 7, 12, 0.74)');
    g.addColorStop(0.46, 'rgba(8, 7, 12, 0.38)');
    g.addColorStop(0.82, 'rgba(8, 7, 12, 0.10)');
    g.addColorStop(1.0, 'rgba(8, 7, 12, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    return wrapThreeTexture(THREE, c, 1, 1, false, true, true);
  }

  // 18. 壁際・座席下専用の直線端接地遮蔽テクスチャ（256×256：u=0で0.84 → u=0.45で0.32 → u=1.0で0.0）
  function generateLinearAOTexture(THREE) {
    var c = makeCanvas(256, 256);
    var ctx = c.getContext('2d');
    var g = ctx.createLinearGradient(0, 0, 256, 0);
    g.addColorStop(0.0, 'rgba(8, 7, 12, 0.84)');
    g.addColorStop(0.45, 'rgba(8, 7, 12, 0.32)');
    g.addColorStop(0.78, 'rgba(8, 7, 12, 0.08)');
    g.addColorStop(1.0, 'rgba(8, 7, 12, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    return wrapThreeTexture(THREE, c, 1, 1, false, true, true);
  }

  // 19. ソフトエッジ3D視線ビーム（256×256：縦減衰＋横両端も滑らかに0.0へ減衰）
  function generateGazeBeamTexture(THREE) {
    var c = makeCanvas(256, 256);
    var ctx = c.getContext('2d');
    var img = ctx.createImageData(256, 256);
    var d = img.data;
    var idx = 0;
    for (var y = 0; y < 256; y++) {
      var yn = y / 255.0;
      var longitudinal = yn * Math.sqrt(yn);
      var rootSoft = smoothstep(1.0, 0.92, yn) * 0.25 + 0.75;
      for (var x = 0; x < 256; x++) {
        var s = fastSin01((x / 255.0) * 0.5);
        var lateral = s * Math.sqrt(s);
        var alpha = clamp01(longitudinal * lateral * rootSoft);
        d[idx] = 255;
        d[idx + 1] = 255;
        d[idx + 2] = 255;
        d[idx + 3] = (alpha * 255.0) | 0;
        idx += 4;
      }
    }
    ctx.putImageData(img, 0, 0);
    return wrapThreeTexture(THREE, c, 1, 1, false, true, true);
  }

  // 20. 太陽光ダスト粒グロー（64×64）
  function generateDustMoteTexture(THREE) {
    var c = makeCanvas(64, 64);
    var ctx = c.getContext('2d');
    var g = ctx.createRadialGradient(32, 32, 1, 32, 32, 30);
    g.addColorStop(0.0, 'rgba(255, 246, 220, 1.0)');
    g.addColorStop(0.38, 'rgba(255, 220, 162, 0.52)');
    g.addColorStop(1.0, 'rgba(255, 196, 120, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    return wrapThreeTexture(THREE, c, 1, 1, true, true, true);
  }

  // 21. 夕暮れ空グラデーション天球（512×512）
  function generateSkyGradientTexture(THREE) {
    var c = makeCanvas(512, 512);
    var ctx = c.getContext('2d');
    var g = ctx.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0.0, '#163264');
    g.addColorStop(0.28, '#34669c');
    g.addColorStop(0.46, '#7d8fa8');
    g.addColorStop(0.56, '#e89b5c');
    g.addColorStop(0.66, '#f4c082');
    g.addColorStop(0.76, '#6e5748');
    g.addColorStop(1.0, '#1c1614');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 512);
    return wrapThreeTexture(THREE, c, 1, 1, true, false, true);
  }

  function makeTintedPbrVariant(THREE, baseSet, targetRGB, refGray) {
    var srcC = baseSet.map.image;
    var w = srcC.width, h = srcC.height;
    var c = makeCanvas(w, h);
    var ctx = c.getContext('2d');
    ctx.drawImage(srcC, 0, 0);
    ctx.globalCompositeOperation = 'multiply';
    var mr = clampByte((targetRGB[0] / refGray) * 255);
    var mg = clampByte((targetRGB[1] / refGray) * 255);
    var mb = clampByte((targetRGB[2] / refGray) * 255);
    ctx.fillStyle = 'rgb(' + mr + ',' + mg + ',' + mb + ')';
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
    return {
      map: wrapThreeTexture(THREE, c, baseSet.map.repeat.x, baseSet.map.repeat.y, true, false, false),
      normalMap: baseSet.normalMap,
      bumpMap: baseSet.roughnessMap,
      roughnessMap: baseSet.roughnessMap
    };
  }

  function createAllTextures(THREE) {
    var metalSt = generateBrushedMetal(THREE, [212, 218, 226]);
    var walnutBase = generateWoodWalnutTrimBase(THREE);
    var crispCotton = generateFabricCrispCotton(THREE);
    var denimTwill = generateFabricDenimTwill(THREE);

    var skins = generateSkinTonesSet(THREE);
    var waterPrimary = generateWaterSurface(THREE, 0);
    var waterSecondary = clonePbrSetWithRepeat(THREE, waterPrimary, 6, 22);
    var gazeBeam = generateGazeBeamTexture(THREE);

    return {
      floorLinoleum: generateFloorLinoleum(THREE),                            // 1024×1024 (3ゾーン床)
      grassEarth: generateGrassEarth(THREE),                                  // 1024×1024
      seatMoquetteCrimson: generateSeatMoquetteCrimson(THREE),                // 1024×512
      woodWalnutTrimH: clonePbrSetWithRepeat(THREE, walnutBase, 8, 1),        // 512×512 横長窓台・鴨居用
      woodWalnutTrimV: clonePbrSetWithRepeat(THREE, walnutBase, 1, 2),        // 512×512 縦窓柱・袖仕切り用
      woodWalnut: walnutBase,                                                 // 512×512
      woodSleeper: makeTintedPbrVariant(THREE, walnutBase, [68, 46, 32], 76), // 512×512
      wallWainscotPanel: generateWallWainscotPanel(THREE),                    // 512×512
      ceilingEnamel: generateCeilingEnamel(THREE),                            // 512×512
      metalPerforatedDark: generateMetalPerforatedDark(THREE),                // 512×512
      stoneBrick: generateStoneBrick(THREE),                                  // 512×512
      ballastGravel: generateBallastGravel(THREE),                            // 512×512
      fabricHerringbone: generateFabricHerringbone(THREE),                    // 512×512 ツイード杉綾織り
      fabricCableKnit: generateFabricCableKnit(THREE),                        // 512×512 ケーブル編みニット
      fabricCrispCotton: crispCotton,                                         // 512×512 細番手シャツ・コート布
      fabricDenimTwill: denimTwill,                                           // 512×512 綾織りパンツ・デニム布
      fabricClothLight: crispCotton,                                          // 512×512 旗ペナント織り布共有
      fabricNavyUniform: makeTintedPbrVariant(THREE, denimTwill, [38, 54, 90], 205),                                         // 512×512 鉄道サージ制服布
      metalStainless: metalSt,                                                // 512×512
      metalBrass: makeTintedPbrVariant(THREE, metalSt, [220, 176, 88], 218),  // 512×512
      waterRiver: waterPrimary,                                               // 512×512
      waterWaveSecondary: waterSecondary,                                     // 512×512
      leatherStrap: generateOrganicSurface(THREE, 'leather', [132, 74, 38]),  // 512×512
      skinFair: skins.skinFair,                                               // 512×512
      skinWarm: skins.skinWarm,                                               // 512×512
      skinTan: skins.skinTan,                                                 // 512×512
      foliageTree: generateOrganicSurface(THREE, 'foliage', [196, 214, 188]), // 512×512
      contactAO: generateContactAOTexture(THREE),                             // 256×256 円形AO
      linearAO: generateLinearAOTexture(THREE),                               // 256×256 直線端AO
      gazeBeam: gazeBeam,                                                     // 256×256 ソフトエッジ視線ビーム
      gazeCone: gazeBeam,
      dustMote: generateDustMoteTexture(THREE),                               // 64×64
      skyGradient: generateSkyGradientTexture(THREE)                          // 512×512
    };
  }

  return {
    createAllTextures: createAllTextures,
    buildPbrSet: buildPbrSet,
    clonePbrSetWithRepeat: clonePbrSetWithRepeat,
    generateLinearAOTexture: generateLinearAOTexture,
    generateGazeBeamTexture: generateGazeBeamTexture
  };
});
