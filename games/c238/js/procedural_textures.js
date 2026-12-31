/**
 * procedural_textures.js
 * 実行時プロシージャルPBRテクスチャ生成モジュール（外部画像ゼロ・完全無文字）
 * - 連続ハイト値 h(u, v) ∈ [0, 1] から 3×3 Sobelフィルタ（周期境界対応）による接空間法線マップ normalMap を生成する buildPbrSet を実装
 * - 周期FBMノイズLUT（128×128 / 256×256）および高速サインLUTをモジュール初期化時に共通キャッシュし、全テクスチャ生成を < 450ms で完了
 * - 実寸整合の長尺塩ビ車両床シート（1024×1024）、起毛モケット座面（1024×512）、実寸基準の化粧鋼板腰壁、ウォルナット窓枠、
 *   天井ルーバー鋼板、座席下パンチングメタル、衣服布4種、部位別血色・ラフネス差を持つ肌3種（skinSubsurfaceMap）、
 *   専用セルロイドつり革輪、異方性頭髪ストランド、多層虹彩瞳、日本家屋漆喰×焼杉壁、和瓦、田舎道アスファルト、トタン屋根、
 *   水面2層波法線、靴底型＆円形＆直線端接地AO、ソフトエッジ3D視線ビームを出力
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

  // 解像度別スクラッチImageData＆共通ハイトバッファプール（115MBの一時TypedArray再確保・GCをゼロ化）
  var SHARED_HEIGHT_BUF = new Int16Array(1024 * 1024);
  var SCRATCH_IMG_POOL = {};

  function allocPbrBuffers(width, height) {
    var colCanvas = makeCanvas(width, height);
    var normCanvas = makeCanvas(width, height);
    var roughCanvas = makeCanvas(width, height);
    var colCtx = colCanvas.getContext('2d');
    var normCtx = normCanvas.getContext('2d');
    var roughCtx = roughCanvas.getContext('2d');

    var key = width + 'x' + height;
    var scratch = SCRATCH_IMG_POOL[key];
    if (!scratch) {
      var cImg = colCtx.createImageData(width, height);
      var nImg = normCtx.createImageData(width, height);
      var rImg = roughCtx.createImageData(width, height);
      scratch = {
        colImg: cImg,
        normImg: nImg,
        roughImg: rImg,
        col32: new Uint32Array(cImg.data.buffer),
        norm32: new Uint32Array(nImg.data.buffer),
        rough32: new Uint32Array(rImg.data.buffer)
      };
      SCRATCH_IMG_POOL[key] = scratch;
    }

    return {
      colCanvas: colCanvas, normCanvas: normCanvas, roughCanvas: roughCanvas,
      colCtx: colCtx, normCtx: normCtx, roughCtx: roughCtx,
      colImg: scratch.colImg, normImg: scratch.normImg, roughImg: scratch.roughImg,
      col32: scratch.col32,
      norm32: scratch.norm32,
      rough32: scratch.rough32,
      heightBuf: SHARED_HEIGHT_BUF
    };
  }

  function finalizePbrBuffers(THREE, buf, width, height, repeatX, repeatY, strength, opts) {
    var options = opts || {};
    var clampS = !!options.clampS;
    var clampT = !!options.clampT;
    var heightBuf = buf.heightBuf;
    var norm32 = buf.norm32;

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

  // ===========================================================================
  // 1. 車両床（1024×1024, repeatX:1, repeatY:4, clampS:true, clampT:false）
  //    車体幅 3.36m に対し u ∈ [0,1] が x ∈ [-1.68m, +1.68m] に1対1整合する重歩行長尺塩ビ床シート
  //    - 縦リブ縞・真鍮ライン・中央ハッチ枠線・粗大2pxチップノイズを全廃
  //    - 通路中央 RGB(68,70,66) -> 座席前端(u=0.193/0.807, x=±1.03m) RGB(57,59,56)
  //    - 座席下オーバーハング(0.193->0.135 / 0.807->0.865)で RGB(22,24,25) へ滑らかに減衰
  //    - 1px微細防滑ミネラル粒子(±5〜8)＋極細溶着シーム(u=0.196/0.804, v=0.50, 幅2px, 明度-5%, 凹み-0.035)
  //    - ハイト振幅 0.47..0.54 (Sobel strength: 0.38)、通路中央サテン rough=136..152 -> 座席際 172..190 -> 座席下 218
  // ===========================================================================
  function generateFloorLinoleum(THREE) {
    var dFine = LUT_F256.data;
    var dBroad = LUT_B128.data;
    var buf = allocPbrBuffers(1024, 1024);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var inv = 1.0 / 1024.0;

    var baseRArr = new Float32Array(1024);
    var baseGArr = new Float32Array(1024);
    var baseBArr = new Float32Array(1024);
    var baseRgArr = new Float32Array(1024);
    var grainScaleArr = new Float32Array(1024);
    var weldUArr = new Uint8Array(1024);

    for (var px = 0; px < 1024; px++) {
      var u = px * inv;
      // 縦溶着目地（u = 0.196 / 0.804、座席前端直下の長尺シート継ぎ目、幅2px）
      if (px === 200 || px === 201 || px === 823 || px === 824) {
        weldUArr[px] = 1;
      }

      if (u >= 0.193 && u <= 0.807) {
        // 中央通路〜座席前端エリア（x ∈ [-1.03m, +1.03m]）
        var distFromCenter = Math.abs(u - 0.5) / 0.307; // 0(中央) .. 1(座席前端)
        var centerProfile = 1.0 - smoothstep(0.0, 1.0, distFromCenter);
        baseRArr[px] = 57.0 + 11.0 * centerProfile; // 68 -> 57
        baseGArr[px] = 59.0 + 11.0 * centerProfile; // 70 -> 59
        baseBArr[px] = 56.0 + 10.0 * centerProfile; // 66 -> 56

        // 歩行摩耗ラフネス：中央 u ∈ [0.36..0.64] で 136..152、座席際で 172..190
        var wearBand = 1.0 - smoothstep(0.10, 0.29, Math.abs(u - 0.5));
        baseRgArr[px] = 181.0 - 38.0 * wearBand; // 中央付近 143, 座席際 181
        grainScaleArr[px] = 1.0;
      } else {
        // 座席下オーバーハングエリア（u < 0.193, u > 0.807）
        var overT = u < 0.5
          ? smoothstep(0.193, 0.135, u)
          : smoothstep(0.807, 0.865, u);
        var deepExtra = u < 0.5
          ? smoothstep(0.135, 0.02, u) * 3.0
          : smoothstep(0.865, 0.98, u) * 3.0;
        baseRArr[px] = 57.0 + (22.0 - 57.0) * overT - deepExtra;
        baseGArr[px] = 59.0 + (24.0 - 59.0) * overT - deepExtra;
        baseBArr[px] = 56.0 + (25.0 - 56.0) * overT - deepExtra;
        baseRgArr[px] = 184.0 + (218.0 - 184.0) * overT;
        grainScaleArr[px] = 1.0 - 0.72 * overT;
      }
    }

    var pIdx = 0;
    for (var y = 0; y < 1024; y++) {
      var onWeldV = (y === 511 || y === 512); // v = 0.50（3.2mピッチ横溶着目地、幅2px）
      var fy = (y & 255) << 8;
      var by = ((y >> 3) & 127) << 7;
      var cy1 = (y & 255) << 8;
      var cy2 = (((y * 3) + 71) & 255) << 8;

      for (var x = 0; x < 1024; x++) {
        var gScale = grainScaleArr[x];
        var nBroad = dBroad[by + ((x >> 3) & 127)] - 0.5;
        var nFine = dFine[fy + (x & 255)] - 0.5;
        // 1px単位の微細防滑ミネラル粒子（±5〜8の繊細な粒状感、粗い2px塊ゼロ）
        var mineralA = CHIP_LUT[cy1 + (x & 255)];
        var mineralB = CHIP_LUT[cy2 + (((x * 3) + 19) & 255)];
        var speckle = ((mineralA - 0.5) * 8.5 + (mineralB > 0.86 ? 4.2 : (mineralB < 0.14 ? -4.0 : 0.0)));
        var delta = (nBroad * 3.8 + nFine * 4.2 + speckle * 0.65) * gScale;

        var r = baseRArr[x] + delta;
        var g = baseGArr[x] + delta * 1.02;
        var b = baseBArr[x] + delta * 0.96;

        // ハイトは [0.47 .. 0.54] の穏やかな微細粒状範囲に収める
        var h = 0.506 + (nFine * 0.020 + (mineralA - 0.5) * 0.024 + nBroad * 0.010) * gScale;
        var rough = baseRgArr[x] + (0.5 - mineralA) * 14.0 * gScale - nBroad * 8.0 * gScale;

        // シートフラッシュ溶着目地（縦2本＋横1本のみ、明度 -5%、ハイト -0.035）
        if (onWeldV || weldUArr[x] === 1) {
          if (gScale > 0.45) {
            r *= 0.95;
            g *= 0.95;
            b *= 0.95;
            h -= 0.035;
            rough += 8.0;
          }
        }

        if (h < 0.47) h = 0.47; else if (h > 0.54) h = 0.54;
        var r0 = r | 0; if (r0 < 0) r0 = 0; else if (r0 > 255) r0 = 255;
        var g0 = g | 0; if (g0 < 0) g0 = 0; else if (g0 > 255) g0 = 255;
        var b0 = b | 0; if (b0 < 0) b0 = 0; else if (b0 > 255) b0 = 255;
        var rv = rough | 0; if (rv < 126) rv = 126; else if (rv > 226) rv = 226;

        col32[pIdx] = 0xff000000 | (b0 << 16) | (g0 << 8) | r0;
        heightBuf[pIdx] = (h * 1024.0) | 0;
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, 1024, 1024, 1, 4, 0.38, { clampS: true, clampT: false });
  }

  // 2. サテンニス仕上げ濃色ウォルナット（512×512）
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

  // 3. 腰壁・妻壁・幕板用ウォームグレージュ化粧鋼板（512×512, repeat(1, 1)：ワールド実寸 1.05m×1.0m UV投影対応）
  function generateWallWainscotPanel(THREE) {
    var dF = LUT_F256.data, dB = LUT_B128.data;
    var buf = allocPbrBuffers(512, 512);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var pIdx = 0;
    for (var y = 0; y < 512; y++) {
      var v = 1.0 - y * (1.0 / 512.0);
      var vGrad = 0.94 + 0.08 * smoothstep(0.0, 0.85, v);
      var fy = ((y << 1) & 255) << 8;
      var by = (y >> 2) << 7;
      for (var x = 0; x < 512; x++) {
        var distSeam = x < 256 ? x : (512 - x);
        var seamGroove = distSeam < 5 ? (1.0 - distSeam / 5.0) : 0.0;
        var stipple = dF[fy + ((x << 1) & 255)];
        var broad = dB[by + (x >> 2)];
        var micro = (stipple - 0.5) * 7.5 + (broad - 0.5) * 5.0;
        var sMul = vGrad * (1.0 - seamGroove * 0.26);
        var r0 = ((178 + micro) * sMul) | 0;
        var g0 = ((172 + micro) * sMul) | 0;
        var b0 = ((156 + micro * 0.85) * sMul) | 0;
        col32[pIdx] = 0xff000000 | (b0 << 16) | (g0 << 8) | r0;
        heightBuf[pIdx] = ((0.55 + (stipple - 0.5) * 0.06 - seamGroove * 0.36) * 1024.0) | 0;
        var rv = (142 + (1.0 - stipple) * 22 + seamGroove * 28) | 0;
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, 512, 512, 1, 1, 0.65);
  }

  // 4. 天井用エッグシェル塗装鋼板＋中央空調ルーバースリット陰影（256×256, repeat(4, 6)）
  function generateCeilingEnamel(THREE) {
    var dF = LUT_F256.data;
    var buf = allocPbrBuffers(256, 256);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var pIdx = 0;
    for (var y = 0; y < 256; y++) {
      var v = y * (1.0 / 256.0);
      var seamY = (y < 3 || y > 252) ? 1.0 : 0.0;
      var inY = (y > 30 && y < 225);
      var lWave = fastSin01(v * 34.0) < -0.45;
      var fy = (y & 255) << 8;
      for (var x = 0; x < 256; x++) {
        var seam = (seamY > 0 || x < 3 || x > 252) ? 1.0 : 0.0;
        var louverSlot = (inY && lWave && x > 92 && x < 164) ? 1.0 : 0.0;
        var stipple = dF[fy + (x & 255)];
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
    return finalizePbrBuffers(THREE, buf, 256, 256, 4, 6, 0.65);
  }

  // 5. 座席下蹴込み用暗色パンチングメタル（256×256, repeat(8, 2)）
  function generateMetalPerforatedDark(THREE) {
    var dM = LUT_M256.data;
    var buf = allocPbrBuffers(256, 256);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var inv = 1.0 / 256.0;
    var pIdx = 0;
    for (var y = 0; y < 256; y++) {
      var v = y * inv;
      var borderY = (y < 28 || y > 227);
      var rowIdx = (v * 12.0) | 0;
      var rowShift = (rowIdx & 1) * 0.5;
      var dy = ((v * 12.0) % 1.0) - 0.5;
      var dy2 = dy * dy;
      var my = (y & 255) << 8;
      for (var x = 0; x < 256; x++) {
        var border = borderY || x < 13 || x > 243;
        var holeMask = 0.0;
        if (!border) {
          var dx = ((x * inv * 22.0 + rowShift) % 1.0) - 0.5;
          var d2 = dx * dx + dy2;
          if (d2 < 0.058) holeMask = 1.0;
          else if (d2 < 0.096) holeMask = (0.096 - d2) * 26.3;
        }
        var streak = dM[my + (x & 255)];
        var st = (streak - 0.5) * 7.0;
        var invH = 1.0 - holeMask;
        var r0 = ((26 + st) * invH + 8 * holeMask) | 0;
        var g0 = ((30 + st) * invH + 10 * holeMask) | 0;
        var b0 = ((34 + st) * invH + 12 * holeMask) | 0;
        col32[pIdx] = 0xff000000 | (b0 << 16) | (g0 << 8) | r0;
        heightBuf[pIdx] = ((0.58 * invH + 0.06 * holeMask + (border ? 0.08 : 0.0)) * 1024.0) | 0;
        var rv = (118 + (1.0 - streak) * 28 + holeMask * 62) | 0;
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, 256, 256, 8, 2, 1.35);
  }

  // 6. 起毛モケット座席（1024×512：1D事前テーブル化により高速生成）
  function generateSeatMoquetteCrimson(THREE) {
    var dF = LUT_F256.data, dB = LUT_B128.data;
    var buf = allocPbrBuffers(1024, 512);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var invW = 1.0 / 1024.0, invH = 1.0 / 512.0;

    var warpArr = new Float32Array(1024);
    var muArr = new Float32Array(1024);
    var seamMulArr = new Float32Array(1024);
    var seamHAddArr = new Float32Array(1024);
    var pipeTAddArr = new Float32Array(1024);
    var sinUArr = new Float32Array(1024);

    for (var ux = 0; ux < 1024; ux++) {
      var u = ux * invW;
      warpArr[ux] = (fastSin01(u * 98.0) * 0.5 + 0.5) * 0.68 + 0.32;
      var mu = ((u * 12.0) % 1.0) - 0.5;
      muArr[ux] = mu < 0 ? -mu : mu;
      var ed = u < 0.5 ? u : (1.0 - u);
      var sc = ed < 0.032 ? (1.0 - ed * 31.25) : 0.0;
      var pb = (ed >= 0.012 && ed < 0.026) ? 1.0 : 0.0;
      seamMulArr[ux] = 1.0 - sc * 0.44;
      seamHAddArr[ux] = pb * 0.22 - sc * 0.32;
      pipeTAddArr[ux] = pb * 0.12;
      sinUArr[ux] = fastSin01(u * 0.5);
    }

    var pIdx = 0;
    for (var y = 0; y < 512; y++) {
      var v = y * invH;
      var weftPlush = (fastSin01(v * 64.0) * 0.5 + 0.5) * 0.68 + 0.32;
      var sinV = fastSin01(v * 0.5);
      var mv = ((v * 6.0) % 1.0) - 0.5; if (mv < 0) mv = -mv;
      var fy = (y & 255) << 8;
      var by = ((y >> 2) & 127) << 7;
      for (var x = 0; x < 1024; x++) {
        var plush = ((x + y) & 2) ? warpArr[x] : weftPlush;
        var tuft = dF[fy + (x & 255)];
        var broadNap = dB[by + ((x >> 2) & 127)];
        var jacquard = (muArr[x] + mv) < 0.20 ? 1.07 : 0.98;
        var centerWell = sinUArr[x] * sinV;
        var tone = (0.28 + 0.42 * centerWell + 0.22 * plush + (tuft - 0.5) * 0.14 + (broadNap - 0.5) * 0.08) *
                   jacquard * seamMulArr[x] + pipeTAddArr[x];
        if (tone < 0) tone = 0; else if (tone > 1) tone = 1;
        var r0 = (76 + 100 * tone) | 0;
        var g0 = (14 + 24 * tone) | 0;
        var b0 = (24 + 32 * tone) | 0;
        col32[pIdx] = 0xff000000 | (b0 << 16) | (g0 << 8) | r0;
        var hc = 0.46 + plush * 0.26 + tuft * 0.12 + seamHAddArr[x];
        heightBuf[pIdx] = ((hc < 0 ? 0 : hc > 1 ? 1 : hc) * 1024.0) | 0;
        var rv = (216 + (1.0 - plush) * 26 - centerWell * 12) | 0;
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, 1024, 512, 1, 1, 1.40);
  }

  // 7a. fabricHerringbone（ツイード杉綾織り：256×256）
  function generateFabricHerringbone(THREE) {
    var dF = LUT_F256.data;
    var buf = allocPbrBuffers(256, 256);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var zigArr = new Float32Array(256);
    for (var zx = 0; zx < 256; zx++) {
      var col = (zx / 256.0) * 16.0;
      var ci = col | 0;
      var cf = col - ci;
      zigArr[zx] = ((ci & 1) ? cf : (1.0 - cf)) * 2.5;
    }
    var pIdx = 0;
    for (var y = 0; y < 256; y++) {
      var v64 = (y / 256.0) * 64.0;
      var fy = (y & 255) << 8;
      for (var x = 0; x < 256; x++) {
        var twill = 0.5 + 0.5 * fastSin01(v64 + zigArr[x]);
        var slub = dF[fy + (x & 255)];
        var fleck = CHIP_LUT[fy + (x & 255)];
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
    return finalizePbrBuffers(THREE, buf, 256, 256, 5, 5, 1.15);
  }

  // 7b. fabricCableKnit（立体ケーブル編みニット：512×512）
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

  // 7c. fabricCrispCotton（細番手シャツ・コート布：256×256）
  function generateFabricCrispCotton(THREE) {
    var dB = LUT_B128.data;
    var buf = allocPbrBuffers(256, 256);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var pIdx = 0;
    for (var y = 0; y < 256; y++) {
      var by = ((y >> 1) & 127) << 7;
      for (var x = 0; x < 256; x++) {
        var fineTwill = 0.5 + 0.5 * SIN_LUT[(((x + y) * 640) >> 1) & 2047];
        var cross = 0.5 + 0.5 * SIN_LUT[(((x * 2 - y) * 320) >> 1) & 2047];
        var fold = dB[by + ((x >> 1) & 127)];
        var val = (236 * (0.88 + fineTwill * 0.08 + cross * 0.04 + (fold - 0.5) * 0.08)) | 0;
        var vb = (val * 0.99) | 0;
        col32[pIdx] = 0xff000000 | (vb << 16) | (val << 8) | val;
        heightBuf[pIdx] = ((0.48 + fineTwill * 0.16 + (fold - 0.5) * 0.12) * 1024.0) | 0;
        var rv = (186 + (1.0 - fineTwill) * 24) | 0;
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, 256, 256, 5, 5, 0.72);
  }

  // 7d. fabricDenimTwill（綾織りパンツ・デニム布：256×256）
  function generateFabricDenimTwill(THREE) {
    var dF = LUT_F256.data;
    var buf = allocPbrBuffers(256, 256);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var pIdx = 0;
    for (var y = 0; y < 256; y++) {
      var fy = (y & 255) << 8;
      for (var x = 0; x < 256; x++) {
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
    return finalizePbrBuffers(THREE, buf, 256, 256, 5, 5, 1.15);
  }

  // 8. ヘアライン金属・真鍮（256×256）
  function generateBrushedMetal(THREE, baseColor) {
    var dM = LUT_M256.data, dF = LUT_F256.data;
    var buf = allocPbrBuffers(256, 256);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var br = baseColor[0], bg = baseColor[1], bb = baseColor[2];
    var pIdx = 0;
    for (var y = 0; y < 256; y++) {
      var v6 = (y / 256.0) * 6.0;
      var my = ((y * 5) & 255) << 8;
      var fy = ((y * 9) & 255) << 8;
      for (var x = 0; x < 256; x++) {
        var streak = dM[my + ((x >> 1) & 255)];
        var micro = dF[fy + ((x >> 1) & 255)];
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
    return finalizePbrBuffers(THREE, buf, 256, 256, 2, 2, 0.55);
  }

  // ===========================================================================
  // 9. 新設専用テクスチャ4種（異種テクスチャ流用の完全排除）
  // ===========================================================================

  // 9a. celluloidStrapRing（256×256：つり革三角リング専用の滑らかな成形セルロイド／ABS樹脂肌、布目・壁目地ゼロ）
  function generateCelluloidStrapRing(THREE) {
    var dM = LUT_M256.data, dF = LUT_F256.data;
    var buf = allocPbrBuffers(256, 256);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var inv = 1.0 / 256.0;
    var pIdx = 0;
    for (var y = 0; y < 256; y++) {
      var v = y * inv;
      var my = (y & 255) << 8;
      var fy = ((y << 1) & 255) << 8;
      var polishBand = fastSin01(v * 3.0) * 0.5 + 0.5;
      for (var x = 0; x < 256; x++) {
        var handGloss = dM[my + (x & 255)];
        var moldMicro = dF[fy + ((x >> 1) & 255)];
        var tone = 0.985 + (handGloss - 0.5) * 0.028 + (moldMicro - 0.5) * 0.012;
        var r0 = clampByte(248 * tone);
        var g0 = clampByte(245 * tone);
        var b0 = clampByte(238 * tone);
        col32[pIdx] = 0xff000000 | (b0 << 16) | (g0 << 8) | r0;
        heightBuf[pIdx] = ((0.50 + (moldMicro - 0.5) * 0.024 + (polishBand - 0.5) * 0.014) * 1024.0) | 0;
        // rough = 46..68（手脂と金型磨き目による繊細な艶ムラ）
        var rv = clampByte(46.0 + handGloss * 15.0 + (1.0 - polishBand) * 7.0);
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, 256, 256, 1, 1, 0.16);
  }

  // 9b. hairStrandFlow（256×256, repeat(2, 2)：V軸毛流れ方向の異方性ヘアストランド束±14%・繊維凹凸・キューティクル帯ラフネス）
  function generateHairStrandFlow(THREE) {
    var dM = LUT_M256.data, dF = LUT_F256.data;
    var buf = allocPbrBuffers(256, 256);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var inv = 1.0 / 256.0;
    var pIdx = 0;
    for (var y = 0; y < 256; y++) {
      var v = y * inv;
      // V軸に沿うキューティクル天使の輪ツヤ帯
      var cuticleSheen = 0.5 + 0.5 * fastCos01(v * 2.0);
      var my = ((y >> 2) & 255) << 8;
      var fy = ((y >> 1) & 255) << 8;
      for (var x = 0; x < 256; x++) {
        var u = x * inv;
        // U方向に細かく並び、V方向に長く伸びる異方性毛束ストランド
        var clumping = dM[my + ((x * 3) & 255)];
        var fineStrand = dF[fy + ((x * 7) & 255)];
        var waveA = 0.5 + 0.5 * fastSin01(u * 28.0 + (clumping - 0.5) * 0.85 + fastSin01(v * 1.0) * 0.16);
        var waveB = 0.5 + 0.5 * fastSin01(u * 62.0 + (fineStrand - 0.5) * 0.65);
        var fiber = waveA * 0.58 + waveB * 0.28 + fineStrand * 0.14;
        // 明暗振幅 ±14%（マテリアルカラー乗算用に基準明度を 222 に設定）
        var lum = clampByte(222.0 * (0.86 + fiber * 0.24 + cuticleSheen * 0.04));
        col32[pIdx] = 0xff000000 | (lum << 16) | (lum << 8) | lum;
        heightBuf[pIdx] = ((0.30 + fiber * 0.44 + (clumping - 0.5) * 0.10) * 1024.0) | 0;
        // rough = 112..164（キューティクル帯と毛束頂点で艶やか、谷間でマット）
        var rv = clampByte(164.0 - cuticleSheen * 26.0 - fiber * 26.0);
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, 256, 256, 2, 2, 0.72);
  }

  // 9c. eyeIrisDetail（256×256, clampS:true, clampT:true：強膜境界リング#181210 -> 放射状繊維の琥珀ダークブラウン虹彩 -> 漆黒瞳孔#09080a）
  function generateEyeIrisDetail(THREE) {
    var dF = LUT_F256.data;
    var buf = allocPbrBuffers(256, 256);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var pIdx = 0;
    for (var y = 0; y < 256; y++) {
      // Canvas y=0 が上まぶた側、y=255 が下まぶた側（下部虹彩に柔らかい琥珀反射クレセントを入れる）
      var dy = (y - 127.5) / 127.5;
      for (var x = 0; x < 256; x++) {
        var dx = (x - 127.5) / 127.5;
        var r = Math.sqrt(dx * dx + dy * dy);
        var ang01 = (Math.atan2(dy, dx) / (Math.PI * 2.0)) + 0.5;

        var r0, g0, b0, h, rv;
        if (r <= 0.36) {
          // 中央の漆黒瞳孔（#09080a）
          r0 = 9; g0 = 8; b0 = 10;
          h = 0.44;
          rv = 16;
        } else if (r < 1.0) {
          var pupilBlend = smoothstep(0.35, 0.41, r);
          var limbusRing = smoothstep(0.82, 0.96, r);
          var irisT = clamp01((r - 0.38) / 0.52);

          // 放射状虹彩ストローマ繊維＋コラレット環
          var noiseAng = dF[(((ang01 * 255) | 0) << 8) + ((r * 180) & 255)];
          var fiber1 = 0.5 + 0.5 * fastSin01(ang01 * 38.0 + (noiseAng - 0.5) * 0.55);
          var fiber2 = 0.5 + 0.5 * fastSin01(ang01 * 74.0 - (noiseAng - 0.5) * 0.40);
          var collarette = Math.exp(-Math.pow((irisT - 0.26) / 0.16, 2));
          var lowerCrescent = clamp01(dy * 0.65 + 0.35) * (1.0 - irisT * 0.45);
          var amberMix = clamp01(0.22 + fiber1 * 0.30 + fiber2 * 0.16 + collarette * 0.24 + lowerCrescent * 0.28);

          // #3b2416 (59,36,22) 〜 #633d24 (99,61,36) 〜 明るい琥珀繊維 (124,78,44)
          var irR = 56.0 + amberMix * 58.0;
          var irG = 34.0 + amberMix * 36.0;
          var irB = 20.0 + amberMix * 20.0;

          // 外周の強膜境界リング（濃茶黒 #181210 = 24, 18, 16）
          irR = irR * (1.0 - limbusRing) + 24.0 * limbusRing;
          irG = irG * (1.0 - limbusRing) + 18.0 * limbusRing;
          irB = irB * (1.0 - limbusRing) + 16.0 * limbusRing;

          // 瞳孔との滑らかな境界ブレンド
          r0 = clampByte(9.0 * (1.0 - pupilBlend) + irR * pupilBlend);
          g0 = clampByte(8.0 * (1.0 - pupilBlend) + irG * pupilBlend);
          b0 = clampByte(10.0 * (1.0 - pupilBlend) + irB * pupilBlend);
          h = 0.46 + (fiber1 * 0.06 + collarette * 0.05) * pupilBlend * (1.0 - limbusRing);
          rv = clampByte(18.0 + (1.0 - fiber1) * 14.0);
        } else {
          // 外周外側は強膜エッジ暗色
          r0 = 24; g0 = 18; b0 = 16;
          h = 0.48;
          rv = 22;
        }

        col32[pIdx] = 0xff000000 | (b0 << 16) | (g0 << 8) | r0;
        heightBuf[pIdx] = (h * 1024.0) | 0;
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, 256, 256, 1, 1, 0.32, { clampS: true, clampT: true });
  }

  // 9d. skinSubsurfaceMap & 肌テクスチャ3種（512×512：V座標に応じた頬・鼻・耳・指先の血色赤み +8R/-4B と額・鼻筋サテン艶 rough=124 vs 首・顎下マット rough=166）
  function generateSkinTonesSet(THREE) {
    var dM = LUT_M256.data, dF = LUT_F256.data;
    var buf = allocPbrBuffers(512, 512);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;

    // Canvas y=0 が v_three=1.0（頭頂・額側）、y=511 が v_three=0.0（顎下・首根元・指先側）
    var blushRArr = new Float32Array(512);
    var blushGArr = new Float32Array(512);
    var blushBArr = new Float32Array(512);
    var jawShadeArr = new Float32Array(512);
    var vRoughArr = new Float32Array(512);

    for (var py = 0; py < 512; py++) {
      var v3d = 1.0 - (py / 511.0); // 1.0=上端(額/頭頂) .. 0.50=頬・鼻・耳 .. 0.0=下端(顎下・首付け根)
      // 頬・鼻・耳領域 (v3d ≈ 0.42..0.62) と末端血色領域の穏やかなサブサーフェス暖色血色 (+8R / -4B)
      var midCheek = Math.exp(-Math.pow((v3d - 0.50) / 0.16, 2));
      var tipWarmth = Math.exp(-Math.pow((v3d - 0.16) / 0.10, 2)) * 0.55;
      var blood = clamp01(midCheek + tipWarmth);
      blushRArr[py] = 8.5 * blood;
      blushGArr[py] = 1.2 * blood;
      blushBArr[py] = -4.2 * blood;

      // 顎下〜首付け根（v3d < 0.20）の自然なセルフシャドウ減衰
      jawShadeArr[py] = 0.90 + 0.10 * smoothstep(0.02, 0.24, v3d);

      // 部位別ラフネス：額・鼻筋（v3d ∈ [0.50..0.82]）の皮脂サテン艶 rough=124 vs 首・顎下（v3d < 0.30）のマット肌 rough=166
      var sebumZone = smoothstep(0.30, 0.56, v3d) * (1.0 - 0.35 * smoothstep(0.84, 1.0, v3d));
      vRoughArr[py] = 166.0 - 42.0 * sebumZone; // 166 -> 124
    }

    var pIdx = 0;
    for (var y = 0; y < 512; y++) {
      var my = (y & 255) << 8;
      var fy = (((y * 5) >> 1) & 255) << 8;
      var bR = blushRArr[y], bG = blushGArr[y], bB = blushBArr[y];
      var jShade = jawShadeArr[y];
      var baseRv = vRoughArr[y];

      for (var x = 0; x < 512; x++) {
        var soft = dM[my + (x & 255)];
        var pore = dF[fy + (((x * 5) >> 1) & 255)];
        var warmth = (0.965 + (soft - 0.5) * 0.055 + (pore - 0.5) * 0.025) * jShade;
        var dSoft = 0.5 - soft;
        var sr = clampByte(236.0 * warmth + bR);
        var sg = clampByte(188.0 * (warmth - dSoft * 0.014) + bG);
        var sb = clampByte(150.0 * (warmth - dSoft * 0.020) + bB);
        col32[pIdx] = 0xff000000 | (sb << 16) | (sg << 8) | sr;
        heightBuf[pIdx] = ((0.50 + (pore - 0.5) * 0.065 + (soft - 0.5) * 0.04) * 1024.0) | 0;
        var rv = clampByte(baseRv + (0.5 - pore) * 16.0);
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    var baseWarm = finalizePbrBuffers(THREE, buf, 512, 512, 1, 1, 0.26, { clampS: false, clampT: true });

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
        var bR2 = blushRArr[yy], bG2 = blushGArr[yy], bB2 = blushBArr[yy];
        var jS2 = jawShadeArr[yy];
        for (var xx = 0; xx < 512; xx++) {
          var soft2 = dM[my2 + ((xx + shiftTex) & 255)];
          var pore2 = dF[fy2 + (((xx * 5) >> 1) & 255)];
          var w2 = (0.965 + (soft2 - 0.5) * 0.055 + (pore2 - 0.5) * 0.025) * jS2;
          var ds2 = 0.5 - soft2;
          var r2 = clampByte(rBase * w2 + bR2);
          var g2 = clampByte(gBase * (w2 - ds2 * 0.014) + bG2);
          var b2 = clampByte(bBase * (w2 - ds2 * 0.020) + bB2);
          c32[idx++] = 0xff000000 | (b2 << 16) | (g2 << 8) | r2;
        }
      }
      ctx.putImageData(img, 0, 0);
      return {
        map: wrapThreeTexture(THREE, c, 1, 1, true, false, true),
        normalMap: baseWarm.normalMap,
        bumpMap: baseWarm.roughnessMap,
        roughnessMap: baseWarm.roughnessMap
      };
    }

    return {
      skinFair: makeSkinAlbedoVariant([245, 204, 176], 0.23),
      skinWarm: baseWarm,
      skinTan: makeSkinAlbedoVariant([214, 162, 125], 0.61),
      skinSubsurfaceMap: baseWarm
    };
  }

  // ===========================================================================
  // 10. 車窓外建築・路面用の専用PBRテクスチャ3種（＋トタン屋根）
  // ===========================================================================

  // 10a. houseWallTimberPlaster（512×512：上半＝生成り漆喰塗り壁 RGB(218,210,196)、下半＝焼杉・下見板張り腰壁 RGB(58,46,38)）
  function generateHouseWallTimberPlaster(THREE) {
    var dM = LUT_M256.data, dF = LUT_F256.data, dB = LUT_B128.data;
    var buf = allocPbrBuffers(512, 512);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var pIdx = 0;

    for (var y = 0; y < 512; y++) {
      // Canvas y < 252 が壁の上半分（2階・上部漆喰壁）、y >= 264 が下半分（焼杉・下見板腰壁）、252..263 が貫（胴差木枠）
      var by = ((y >> 2) & 127) << 7;
      var my = (y & 255) << 8;
      var fy = ((y << 1) & 255) << 8;

      for (var x = 0; x < 512; x++) {
        var isPillar = (x < 10 || x > 501 || (x > 249 && x < 263));
        var trowel = dB[by + ((x >> 2) & 127)];
        var fine = dF[fy + (x & 255)];
        var grain = dM[my + ((x >> 1) & 255)];

        var r0, g0, b0, h, rv;
        if (isPillar || (y >= 250 && y < 264)) {
          // 柱・胴差の古材木枠
          var tShade = 0.85 + (grain - 0.5) * 0.24 + (fine - 0.5) * 0.10;
          r0 = clampByte(66 * tShade);
          g0 = clampByte(50 * tShade);
          b0 = clampByte(39 * tShade);
          h = 0.62 + (grain - 0.5) * 0.08;
          rv = 172;
        } else if (y < 250) {
          // 上半分：温かい生成り漆喰塗り壁 RGB(218, 210, 196) ＋ 鏝ムラ微細凹凸
          var eavesShade = 0.90 + 0.10 * smoothstep(0.0, 44.0, y);
          var pVar = ((trowel - 0.5) * 14.0 + (fine - 0.5) * 7.0);
          r0 = clampByte((218.0 + pVar) * eavesShade);
          g0 = clampByte((210.0 + pVar * 0.96) * eavesShade);
          b0 = clampByte((196.0 + pVar * 0.90) * eavesShade);
          h = 0.54 + (trowel - 0.5) * 0.12 + (fine - 0.5) * 0.05;
          rv = clampByte(202 + (0.5 - trowel) * 20);
        } else {
          // 下半分：濃い焼杉・下見板張り腰壁 RGB(58, 46, 38)（横板段差＋縦板目地＋木目）
          var lapRow = ((y - 264) & 31) / 31.0; // 下見板の重なり傾斜
          var lapLip = ((y - 264) & 31) < 3 ? 0.72 : (0.88 + 0.20 * lapRow);
          var vBoardSeam = ((x & 63) < 2) ? 0.82 : 1.0;
          var woodRing = 0.5 + 0.5 * fastSin01((y / 512.0) * 22.0 + grain * 1.8);
          var sMul = lapLip * vBoardSeam * (0.88 + 0.22 * woodRing + (fine - 0.5) * 0.10);
          r0 = clampByte(58.0 * sMul);
          g0 = clampByte(46.0 * sMul);
          b0 = clampByte(38.0 * sMul);
          h = 0.34 + lapRow * 0.22 - (((x & 63) < 2) ? 0.08 : 0.0) + (fine - 0.5) * 0.05;
          rv = clampByte(166 + (1.0 - woodRing) * 26);
        }

        col32[pIdx] = 0xff000000 | (b0 << 16) | (g0 << 8) | r0;
        heightBuf[pIdx] = (h * 1024.0) | 0;
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, 512, 512, 1, 1, 1.15, { clampS: false, clampT: true });
  }

  // 10b. roofKawaraTile（512×512：桟瓦の波状縦畝×横段差ハイト Sobel 1.45、いぶし銀〜濃藍鼠色 RGB(46,52,60)、釉薬艶 rough=96..138）
  function generateRoofKawaraTile(THREE) {
    var dM = LUT_M256.data, dF = LUT_F256.data;
    var buf = allocPbrBuffers(512, 512);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var inv = 1.0 / 512.0;

    var waveH = new Float32Array(512);
    var waveShade = new Float32Array(512);
    for (var kx = 0; kx < 512; kx++) {
      var u = kx * inv;
      // 桟瓦特有の非対称S字断面（1タイルあたり16列）
      var s1 = fastSin01(u * 16.0);
      var s2 = fastSin01(u * 32.0 + 0.12) * 0.28;
      var w = clamp01(0.5 + 0.44 * (s1 + s2));
      waveH[kx] = w;
      waveShade[kx] = 0.80 + 0.36 * w;
    }

    var pIdx = 0;
    for (var y = 0; y < 512; y++) {
      var v = y * inv;
      // 横方向の瓦葺き段差（10段）
      var coursePhase = (v * 10.0) % 1.0;
      var stepOverlap = coursePhase > 0.87 ? (1.0 - (coursePhase - 0.87) / 0.13) * 0.35 : (0.72 + 0.28 * coursePhase);
      var stepDropH = coursePhase > 0.88 ? -0.26 : (coursePhase * 0.14);
      var my = (y & 255) << 8;
      var fy = ((y << 1) & 255) << 8;

      for (var x = 0; x < 512; x++) {
        var wh = waveH[x];
        var patina = dM[my + (x & 255)];
        var micro = dF[fy + (x & 255)];
        var glaze = waveShade[x] * stepOverlap * (0.92 + (patina - 0.5) * 0.16 + (micro - 0.5) * 0.06);

        var r0 = clampByte(46.0 * glaze + wh * 8.0);
        var g0 = clampByte(52.0 * glaze + wh * 9.0);
        var b0 = clampByte(60.0 * glaze + wh * 11.0);
        var h = clamp01(0.36 + wh * 0.44 + stepDropH + (micro - 0.5) * 0.03);
        var rv = clampByte(96.0 + (1.0 - wh) * 28.0 + (1.0 - patina) * 14.0);

        col32[pIdx] = 0xff000000 | (b0 << 16) | (g0 << 8) | r0;
        heightBuf[pIdx] = (h * 1024.0) | 0;
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, 512, 512, 3, 2, 1.45);
  }

  // 10c. countryRoadAsphalt（512×512：細骨材アスファルト路面 RGB(62,64,68)、路肩白線と轍の摩耗ラフネス差つき・無文字）
  function generateCountryRoadAsphalt(THREE) {
    var dF = LUT_F256.data, dB = LUT_B128.data;
    var buf = allocPbrBuffers(512, 512);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var inv = 1.0 / 512.0;

    var rutArr = new Float32Array(512);
    var lineArr = new Float32Array(512);
    for (var rx = 0; rx < 512; rx++) {
      var u = rx * inv;
      // 路肩白線（u ∈ [0.065, 0.095] と [0.905, 0.935]）
      if ((u >= 0.065 && u <= 0.095) || (u >= 0.905 && u <= 0.935)) {
        lineArr[rx] = 1.0;
      }
      // 左右タイヤ轍の摩耗帯
      var rutL = Math.exp(-Math.pow((u - 0.31) / 0.085, 2));
      var rutR = Math.exp(-Math.pow((u - 0.69) / 0.085, 2));
      rutArr[rx] = clamp01(rutL + rutR);
    }

    var pIdx = 0;
    for (var y = 0; y < 512; y++) {
      var fy = ((y << 1) & 255) << 8;
      var cy = (y & 255) << 8;
      var by = ((y >> 2) & 127) << 7;
      for (var x = 0; x < 512; x++) {
        var agg = CHIP_LUT[cy + (x & 255)];
        var fine = dF[fy + ((x << 1) & 255)];
        var patch = dB[by + ((x >> 2) & 127)];
        var rut = rutArr[x];
        var isLine = lineArr[x] > 0.5 && (agg > 0.08); // 僅かな風化かすれ

        var r0, g0, b0, h, rv;
        if (isLine) {
          var lTone = 0.90 + (fine - 0.5) * 0.14;
          r0 = clampByte(206 * lTone);
          g0 = clampByte(202 * lTone);
          b0 = clampByte(192 * lTone);
          h = 0.58 + (agg - 0.5) * 0.08;
          rv = 176;
        } else {
          var sp = (agg - 0.5) * 14.0 + (fine - 0.5) * 8.0 + (patch - 0.5) * 7.0 - rut * 5.0;
          r0 = clampByte(62.0 + sp);
          g0 = clampByte(64.0 + sp);
          b0 = clampByte(68.0 + sp);
          h = 0.48 + (agg - 0.5) * 0.18 * (1.0 - 0.35 * rut);
          rv = clampByte(198.0 - rut * 54.0 + (0.5 - fine) * 18.0);
        }

        col32[pIdx] = 0xff000000 | (b0 << 16) | (g0 << 8) | r0;
        heightBuf[pIdx] = (h * 1024.0) | 0;
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, 512, 512, 1, 14, 0.95, { clampS: true, clampT: false });
  }

  // 10d. corrugatedRustRoof（256×256：町工場・倉庫用の波板錆トタン屋根PBRセット）
  function generateCorrugatedRustRoof(THREE) {
    var dM = LUT_M256.data, dF = LUT_F256.data;
    var buf = allocPbrBuffers(256, 256);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var inv = 1.0 / 256.0;
    var pIdx = 0;
    for (var y = 0; y < 256; y++) {
      var my = (y & 255) << 8;
      var fy = ((y << 1) & 255) << 8;
      var seamH = (y > 125 && y < 130) ? 0.82 : 1.0;
      for (var x = 0; x < 256; x++) {
        var u = x * inv;
        var wave = 0.5 + 0.5 * fastSin01(u * 28.0);
        var rust = dM[my + (x & 255)];
        var grit = dF[fy + (x & 255)];
        var rustMask = clamp01((rust - 0.36) * 2.2);
        var baseMul = (0.78 + 0.34 * wave) * seamH;
        // 塗装鋼板ベースに自然な赤錆ムラ（インスタンスカラーで赤錆／青緑トタンに染め分け可能）
        var r0 = clampByte((164 * (1.0 - rustMask * 0.25) + 158 * rustMask * 0.45) * baseMul);
        var g0 = clampByte((162 * (1.0 - rustMask * 0.42) + 96 * rustMask * 0.35) * baseMul);
        var b0 = clampByte((158 * (1.0 - rustMask * 0.50) + 72 * rustMask * 0.28) * baseMul);
        var h = 0.32 + wave * 0.42 + (grit - 0.5) * 0.06;
        var rv = clampByte(118 + rustMask * 86 + (1.0 - wave) * 22);
        col32[pIdx] = 0xff000000 | (b0 << 16) | (g0 << 8) | r0;
        heightBuf[pIdx] = (h * 1024.0) | 0;
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, 256, 256, 2, 2, 1.35);
  }

  // 11. 車窓外の草・土の地面（1024×1024）
  function generateGrassEarth(THREE) {
    var tPatch = LUT_M256.data;
    var tBlade = LUT_F256.data;
    var buf = allocPbrBuffers(512, 512);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var pIdx = 0;
    for (var y = 0; y < 512; y++) {
      var py = ((y >> 1) & 255) << 8;
      var by = (y & 255) << 8;
      for (var x = 0; x < 512; x++) {
        var patch = tPatch[py + ((x >> 1) & 255)];
        var blade = tBlade[by + ((x >> 1) & 255)];
        var soilMix = (0.40 - patch) * 3.2;
        if (soilMix < 0) soilMix = 0; else if (soilMix > 1) soilMix = 1;
        var invS = 1.0 - soilMix;
        var r0 = ((66 + blade * 46 + patch * 24) * invS + (108 + blade * 30) * soilMix) | 0;
        var g0 = ((102 + blade * 54 + patch * 22) * invS + (80 + blade * 24) * soilMix) | 0;
        var b0 = ((42 + blade * 20) * invS + (50 + blade * 18) * soilMix) | 0;
        col32[pIdx] = 0xff000000 | (b0 << 16) | (g0 << 8) | r0;
        heightBuf[pIdx] = ((0.32 + blade * 0.48 * (1.0 - 0.35 * soilMix) + patch * 0.12) * 1024.0) | 0;
        var rv = (188 + (1.0 - blade) * 52) | 0;
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, 512, 512, 8, 18, 1.35);
  }

  // 12. 石積み護岸・擁壁（512×512）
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
      var vMoss = (v - 0.65) * 1.6;
      for (var x = 0; x < 512; x++) {
        var xw = x + xShift;
        var col = xw >> 7;
        var colRem = xw & 127;
        var n = dM[my + (x & 255)];
        var grain = dF[fy + (((x * 3) >> 1) & 255)];
        if (rowMortar || colRem < 6 || colRem > 122) {
          var mr = (74 + n * 20) | 0;
          var mg = (72 + n * 20) | 0;
          var mb = (68 + n * 18) | 0;
          col32[pIdx] = 0xff000000 | (mb << 16) | (mg << 8) | mr;
          heightBuf[pIdx] = ((0.16 + n * 0.10) * 1024.0) | 0;
          rough32[pIdx] = 0xffe8e8e8;
        } else {
          var blockTone = CHIP_LUT[rowChip + (col & 255)];
          var warm = (blockTone - 0.5) * 30.0;
          var moss = vMoss + (n - 0.52) * 1.2;
          moss = (moss < 0.0 ? 0.0 : moss > 1.0 ? 1.0 : moss) * 0.36;
          var invM = 1.0 - moss;
          var gr = (grain - 0.5) * 34.0;
          var r0 = ((124 + warm + gr) * invM + 64 * moss) | 0;
          var g0 = ((116 + warm * 0.7 + gr) * invM + 92 * moss) | 0;
          var b0 = ((108 + warm * 0.4 + gr) * invM + 52 * moss) | 0;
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

  // 13. バラスト砕石（512×512）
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

  // 14. 河道のきらめく水面＆副波法線（512×512）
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
        var crest = (h - 0.54) * 2.7;
        if (crest < 0) crest = 0; else if (crest > 1) crest = 1;
        var r0 = (32 + w1 * 34 + crest * 92) | 0;
        var g0 = (72 + w1 * 48 + crest * 82) | 0;
        var b0 = (92 + w2 * 50 + crest * 66) | 0;
        col32[pIdx] = 0xff000000 | (b0 << 16) | (g0 << 8) | r0;
        heightBuf[pIdx] = (h * 1024.0) | 0;
        var rv = (16 + (1.0 - crest) * 24) | 0;
        rough32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
        pIdx++;
      }
    }
    return finalizePbrBuffers(THREE, buf, 512, 512, 3, 12, 1.35);
  }

  // 15. シボ革・樹葉（256×256）
  function generateOrganicSurface(THREE, mode, baseColor) {
    var isLeather = mode === 'leather';
    var dF = LUT_F256.data, dB = LUT_B128.data;
    var buf = allocPbrBuffers(256, 256);
    var col32 = buf.col32, rough32 = buf.rough32, heightBuf = buf.heightBuf;
    var br = baseColor[0], bg = baseColor[1], bb = baseColor[2];
    var pIdx = 0;
    for (var y = 0; y < 256; y++) {
      var fy = (y & 255) << 8;
      var by = ((y >> 1) & 127) << 7;
      for (var x = 0; x < 256; x++) {
        var n = dF[fy + (x & 255)];
        var broad = dB[by + ((x >> 1) & 127)];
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
    return finalizePbrBuffers(THREE, buf, 256, 256, 3, 3, isLeather ? 1.05 : 1.35);
  }

  // 16. 円形・楕円接触AO（256×256：座面・背もたれ・荷物棚・足元アンビエント用）
  function generateContactAOTexture(THREE) {
    var c = makeCanvas(256, 256);
    var ctx = c.getContext('2d');
    var g = ctx.createRadialGradient(128, 128, 8, 128, 128, 124);
    g.addColorStop(0.0, 'rgba(6, 6, 10, 0.82)');
    g.addColorStop(0.45, 'rgba(6, 6, 10, 0.46)');
    g.addColorStop(0.80, 'rgba(6, 6, 10, 0.12)');
    g.addColorStop(1.0, 'rgba(6, 6, 10, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    return wrapThreeTexture(THREE, c, 1, 1, false, true, true);
  }

  // 16b. 靴底専用の接地AOテクスチャ（128×256：かかと＋前足部のリアルな靴型濃密接地影）
  function generateShoeSoleAOTexture(THREE) {
    var c = makeCanvas(128, 256);
    var ctx = c.getContext('2d');
    var img = ctx.createImageData(128, 256);
    var d = img.data;
    var idx = 0;
    for (var y = 0; y < 256; y++) {
      var ny = (y - 128.0) / 112.0; // -1.14 .. +1.14 (前足部〜かかと)
      var soleHalfW = ny < 0 ? (0.64 - 0.10 * Math.abs(ny + 0.35)) : (0.54 - 0.08 * ny);
      for (var x = 0; x < 128; x++) {
        var nx = (x - 64.0) / (64.0 * Math.max(0.35, soleHalfW));
        var dist = Math.sqrt(nx * nx + ny * ny);
        var alpha = (1.0 - smoothstep(0.36, 1.02, dist)) * 0.88;
        d[idx] = 5;
        d[idx + 1] = 5;
        d[idx + 2] = 9;
        d[idx + 3] = clampByte(alpha * 255.0);
        idx += 4;
      }
    }
    ctx.putImageData(img, 0, 0);
    return wrapThreeTexture(THREE, c, 1, 1, false, true, true);
  }

  // 17. 壁際・座席下専用の直線端接地遮蔽テクスチャ（256×256）
  function generateLinearAOTexture(THREE) {
    var c = makeCanvas(256, 256);
    var ctx = c.getContext('2d');
    var g = ctx.createLinearGradient(0, 0, 256, 0);
    g.addColorStop(0.0, 'rgba(6, 6, 10, 0.88)');
    g.addColorStop(0.45, 'rgba(6, 6, 10, 0.36)');
    g.addColorStop(0.78, 'rgba(6, 6, 10, 0.09)');
    g.addColorStop(1.0, 'rgba(6, 6, 10, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    return wrapThreeTexture(THREE, c, 1, 1, false, true, true);
  }

  // 18. ソフトエッジ3D視線ビーム（256×256）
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

  // 19. 太陽光ダスト粒グロー（64×64）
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

  // 20. 夕暮れ空グラデーション天球（512×512）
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
    var waterPrimary = generateWaterSurface(THREE);
    var waterSecondary = clonePbrSetWithRepeat(THREE, waterPrimary, 6, 22);
    var gazeBeam = generateGazeBeamTexture(THREE);

    return {
      floorLinoleum: generateFloorLinoleum(THREE),                            // 1024×1024 重歩行長尺塩ビ床シート
      grassEarth: generateGrassEarth(THREE),                                  // 1024×1024
      seatMoquetteCrimson: generateSeatMoquetteCrimson(THREE),                // 1024×512
      woodWalnutTrimH: clonePbrSetWithRepeat(THREE, walnutBase, 8, 1),        // 512×512 横長窓台・鴨居用
      woodWalnutTrimV: clonePbrSetWithRepeat(THREE, walnutBase, 1, 2),        // 512×512 縦窓柱・袖仕切り用
      woodWalnut: walnutBase,                                                 // 512×512
      woodSleeper: makeTintedPbrVariant(THREE, walnutBase, [68, 46, 32], 76), // 512×512
      wallWainscotPanel: generateWallWainscotPanel(THREE),                    // 512×512 (実寸1.05m×1.0m投影用 repeat 1×1)
      ceilingEnamel: generateCeilingEnamel(THREE),                            // 512×512
      metalPerforatedDark: generateMetalPerforatedDark(THREE),                // 512×512
      stoneBrick: generateStoneBrick(THREE),                                  // 512×512
      ballastGravel: generateBallastGravel(THREE),                            // 512×512
      fabricHerringbone: generateFabricHerringbone(THREE),                    // 512×512 ツイード杉綾織り
      fabricCableKnit: generateFabricCableKnit(THREE),                        // 512×512 ケーブル編みニット
      fabricCrispCotton: crispCotton,                                         // 512×512 細番手シャツ・コート布
      fabricDenimTwill: denimTwill,                                           // 512×512 綾織りパンツ・デニム布
      fabricClothLight: crispCotton,                                          // 512×512 旗ペナント織り布共有
      fabricNavyUniform: makeTintedPbrVariant(THREE, denimTwill, [38, 54, 90], 205), // 512×512 鉄道サージ制服布
      metalStainless: metalSt,                                                // 512×512
      metalBrass: makeTintedPbrVariant(THREE, metalSt, [220, 176, 88], 218),  // 512×512
      waterRiver: waterPrimary,                                               // 512×512
      waterWaveSecondary: waterSecondary,                                     // 512×512
      leatherStrap: generateOrganicSurface(THREE, 'leather', [132, 74, 38]),  // 512×512
      skinFair: skins.skinFair,                                               // 512×512 血色・部位別ラフネス対応
      skinWarm: skins.skinWarm,                                               // 512×512
      skinTan: skins.skinTan,                                                 // 512×512
      skinSubsurfaceMap: skins.skinSubsurfaceMap,                             // 512×512
      celluloidStrapRing: generateCelluloidStrapRing(THREE),                  // 256×256 専用セルロイド樹脂輪
      hairStrandFlow: generateHairStrandFlow(THREE),                          // 256×256 専用異方性頭髪毛束
      eyeIrisDetail: generateEyeIrisDetail(THREE),                            // 256×256 専用多層虹彩・瞳孔
      houseWallTimberPlaster: generateHouseWallTimberPlaster(THREE),          // 512×512 漆喰×焼杉日本家屋壁
      roofKawaraTile: generateRoofKawaraTile(THREE),                          // 512×512 桟瓦（和瓦）屋根
      countryRoadAsphalt: generateCountryRoadAsphalt(THREE),                  // 512×512 県道アスファルト路面
      corrugatedRustRoof: generateCorrugatedRustRoof(THREE),                  // 256×256 町工場・倉庫波板トタン屋根
      foliageTree: generateOrganicSurface(THREE, 'foliage', [196, 214, 188]), // 512×512
      contactAO: generateContactAOTexture(THREE),                             // 256×256 楕円・円形接触AO
      shoeSoleAO: generateShoeSoleAOTexture(THREE),                           // 128×256 靴底専用接地AO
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
