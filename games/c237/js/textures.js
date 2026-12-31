/**
 * textures.js
 * 実行時プロシージャルPBRテクスチャ生成モジュール（高速32bitビットマスクFBM版・外部画像不使用）
 *
 * 以下の素材ごとに専用の生成関数を備え、512×512以上（地面・盤面布は1024×1024）の
 * map / bumpMap / roughnessMap / metalnessMap / alphaMap / emissiveMap を生成する：
 *   1. generateOakWorkbenchTextures (1024×1024) : 地面（作業台オーク古材板目・目地・導管）
 *   2. generateWalnutWoodTextures   (512×512)   : 筐体木枠・部品箱・受け皿ウォールナット杢目
 *   3. generateWoolFeltTextures     (1024×1024) : 盤面ビリヤード羅紗ウール布の織り目と起毛
 *   4. generateMetalAlloyTextures   (512×512)   : ヘアライン真鍮（Brass）および赤銅（Copper）
 *   5. generateBluedSteelTextures   (512×512)   : 黒染め鍛造鋼（バネ・レール・軸受）
 *   6. generateSwirledGlassTextures (512×512)   : 吹きガラス玉のコバルト渦紋／琥珀蓄光珠
 *   7. generateTravertineTextures   (512×512)   : 作業台周辺のトラバーチン石材（層状孔・鉱物脈）
 *   8. generateCoverGlassTextures   (512×512)   : 筐体縁の面取りガラス反射・拭き筋マップ
 *   9. generateContactAOTexture     (512×512)   : 接地部のソフト接触影（AO相当の暗がり）
 *  10. generateEveningSkyTexture    (512×1024)  : 工房天窓の夕暮れ〜宵グラデーション空ドーム
 */
(function (root) {
  'use strict';

  function hash2D(ix, iy, seed) {
    var h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) * 2.3283064365386963e-10;
  }

  function clampByte(v) {
    return v < 0 ? 0 : (v > 255 ? 255 : (v | 0));
  }

  /**
   * 2のべき乗周期マスクによる高速シームレス2Dバリューノイズ
   */
  function noisePow2(x, y, maskX, maskY, seed) {
    var xi = x | 0;
    var yi = y | 0;
    var tx = x - xi;
    var ty = y - yi;
    var xf = tx * tx * (3 - 2 * tx);
    var yf = ty * ty * (3 - 2 * ty);

    var x0 = xi & maskX;
    var x1 = (x0 + 1) & maskX;
    var y0 = yi & maskY;
    var y1 = (y0 + 1) & maskY;

    var v00 = hash2D(x0, y0, seed);
    var v10 = hash2D(x1, y0, seed);
    var v01 = hash2D(x0, y1, seed);
    var v11 = hash2D(x1, y1, seed);

    var a = v00 + (v10 - v00) * xf;
    var b = v01 + (v11 - v01) * xf;
    return a + (b - a) * yf;
  }

  function fbmPow2(u, v, freqX, freqY, octaves, seed) {
    var sum = 0;
    var amp = 0.5;
    var norm = 0;
    var fx = freqX;
    var fy = freqY;
    for (var o = 0; o < octaves; o++) {
      sum += amp * noisePow2(u * fx, v * fy, fx - 1, fy - 1, seed + o * 97);
      norm += amp;
      amp *= 0.5;
      fx <<= 1;
      fy <<= 1;
    }
    return sum / norm;
  }

  /**
   * 低周波FBMを 128×128 グリッドに事前計算しバイリニア補間する高速サンプラ
   */
  function buildFbmField(gridSize, freqX, freqY, octaves, seed) {
    var field = new Float32Array(gridSize * gridSize);
    var inv = 1 / gridSize;
    for (var gy = 0; gy < gridSize; gy++) {
      var v = gy * inv;
      var row = gy * gridSize;
      for (var gx = 0; gx < gridSize; gx++) {
        field[row + gx] = fbmPow2(gx * inv, v, freqX, freqY, octaves, seed);
      }
    }
    return field;
  }

  function sampleField(field, mask, uScaled, vScaled, stride) {
    var xi = uScaled | 0;
    var yi = vScaled | 0;
    var fx = uScaled - xi;
    var fy = vScaled - yi;
    var x0 = xi & mask;
    var x1 = (x0 + 1) & mask;
    var y0 = (yi & mask) * stride;
    var y1 = ((yi + 1) & mask) * stride;
    var a = field[y0 + x0] + (field[y0 + x1] - field[y0 + x0]) * fx;
    var b = field[y1 + x0] + (field[y1 + x1] - field[y1 + x0]) * fx;
    return a + (b - a) * fy;
  }

  function applySRGB(tex, THREE) {
    if ('colorSpace' in tex && THREE.SRGBColorSpace) {
      tex.colorSpace = THREE.SRGBColorSpace;
    } else if ('encoding' in tex && THREE.sRGBEncoding) {
      tex.encoding = THREE.sRGBEncoding;
    }
  }

  function makeCanvasTex(canvas, THREE, isColor, repeatX, repeatY, maxAniso) {
    var tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    if (repeatX || repeatY) {
      tex.repeat.set(repeatX || 1, repeatY || 1);
    }
    if (maxAniso) {
      tex.anisotropy = Math.min(8, maxAniso);
    }
    if (isColor) {
      applySRGB(tex, THREE);
    }
    tex.needsUpdate = true;
    return tex;
  }

  function createBufferCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  /**
   * 1. 地面（作業台オーク古材板目・1024×1024）
   */
  function generateOakWorkbenchTextures(THREE, aniso) {
    var W = 1024, H = 1024;
    var G = 128, GM = G - 1;
    var warpField = buildFbmField(G, 4, 8, 3, 127);

    var cCol = createBufferCanvas(W, H);
    var cBump = createBufferCanvas(W, H);
    var cRough = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgC = ctxC.createImageData(W, H);
    var imgB = ctxB.createImageData(W, H);
    var imgR = ctxR.createImageData(W, H);
    var dC = imgC.data, dB = imgB.data, dR = imgR.data;

    var plankCount = 6;
    var invW = 1 / W, invH = 1 / H;
    for (var y = 0; y < H; y++) {
      var v = y * invH;
      var plankF = v * plankCount;
      var plankIdx = plankF | 0;
      var plankLocal = plankF - plankIdx;
      var seamDist = plankLocal < 1 - plankLocal ? plankLocal : 1 - plankLocal;
      var seamMask = seamDist < 0.014 ? seamDist / 0.014 : 1.0;
      var plankSeed = 110 + plankIdx * 37;
      var plankTone = 0.86 + 0.24 * hash2D(plankIdx, 3, 19);
      var vG = v * G;
      var vPore = v * 64;

      for (var x = 0; x < W; x++) {
        var u = x * invW;
        var idx = (y * W + x) << 2;

        var warp = sampleField(warpField, GM, (u + plankIdx * 0.17) * G, vG, G);
        var ring = 0.5 + 0.5 * Math.sin((plankLocal * 7.5 + warp * 2.8 + u * 0.45) * 6.2831853);
        ring = Math.sqrt(ring);

        var finePore = noisePow2(u * 256, vPore, 255, 63, plankSeed);
        var porePit = finePore < 0.16 ? (0.16 - finePore) * 3.5 : 0;

        var lum = (0.42 + 0.36 * ring - porePit * 0.24) * plankTone * (0.35 + 0.65 * seamMask);
        dC[idx] = clampByte(lum * 138 + 20);
        dC[idx + 1] = clampByte(lum * 92 + 12);
        dC[idx + 2] = clampByte(lum * 54 + 8);
        dC[idx + 3] = 255;

        var bumpV = clampByte((0.52 + 0.28 * ring - porePit * 0.55) * seamMask * 255);
        dB[idx] = bumpV; dB[idx + 1] = bumpV; dB[idx + 2] = bumpV; dB[idx + 3] = 255;

        var roughV = clampByte((0.56 + (1 - ring) * 0.22 + porePit * 0.25 + (1 - seamMask) * 0.3) * 255);
        dR[idx] = roughV; dR[idx + 1] = roughV; dR[idx + 2] = roughV; dR[idx + 3] = 255;
      }
    }

    ctxC.putImageData(imgC, 0, 0);
    ctxB.putImageData(imgB, 0, 0);
    ctxR.putImageData(imgR, 0, 0);

    return {
      map: makeCanvasTex(cCol, THREE, true, 2, 2, aniso),
      bumpMap: makeCanvasTex(cBump, THREE, false, 2, 2, aniso),
      roughnessMap: makeCanvasTex(cRough, THREE, false, 2, 2, aniso)
    };
  }

  /**
   * 2. 筐体ウォールナット無垢材木目（512×512）
   */
  function generateWalnutWoodTextures(THREE, aniso) {
    var W = 512, H = 512;
    var G = 128, GM = G - 1;
    var swirlField = buildFbmField(G, 4, 4, 4, 307);

    var cCol = createBufferCanvas(W, H);
    var cBump = createBufferCanvas(W, H);
    var cRough = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgC = ctxC.createImageData(W, H);
    var imgB = ctxB.createImageData(W, H);
    var imgR = ctxR.createImageData(W, H);
    var dC = imgC.data, dB = imgB.data, dR = imgR.data;

    var inv = 1 / W;
    for (var y = 0; y < H; y++) {
      var v = y * inv;
      var vG = v * G;
      var vVes = v * 32;
      for (var x = 0; x < W; x++) {
        var u = x * inv;
        var idx = (y * W + x) << 2;
        var swirl = sampleField(swirlField, GM, u * G, vG, G);
        var grain = 0.5 + 0.5 * Math.sin((u * 9.0 + swirl * 3.6 + v * 0.8) * 6.2831853);
        var vessel = noisePow2(u * 128, vVes, 127, 31, 331);
        var sheen = 0.45 + 0.42 * grain + 0.13 * vessel;

        dC[idx] = clampByte(44 + sheen * 82);
        dC[idx + 1] = clampByte(22 + sheen * 45);
        dC[idx + 2] = clampByte(13 + sheen * 25);
        dC[idx + 3] = 255;

        var bv = clampByte((0.42 + grain * 0.4 + vessel * 0.18) * 255);
        dB[idx] = bv; dB[idx + 1] = bv; dB[idx + 2] = bv; dB[idx + 3] = 255;

        var rv = clampByte((0.28 + (1 - grain) * 0.24 + (1 - vessel) * 0.10) * 255);
        dR[idx] = rv; dR[idx + 1] = rv; dR[idx + 2] = rv; dR[idx + 3] = 255;
      }
    }

    ctxC.putImageData(imgC, 0, 0);
    ctxB.putImageData(imgB, 0, 0);
    ctxR.putImageData(imgR, 0, 0);

    return {
      map: makeCanvasTex(cCol, THREE, true, 1, 1, aniso),
      bumpMap: makeCanvasTex(cBump, THREE, false, 1, 1, aniso),
      roughnessMap: makeCanvasTex(cRough, THREE, false, 1, 1, aniso)
    };
  }

  /**
   * 3. 盤面ビリヤード羅紗ウールフェルト布（1024×1024）
   */
  function generateWoolFeltTextures(THREE, aniso) {
    var W = 1024, H = 1024;
    var G = 128, GM = G - 1;
    var mottleField = buildFbmField(G, 8, 8, 3, 521);

    var cCol = createBufferCanvas(W, H);
    var cBump = createBufferCanvas(W, H);
    var cRough = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgC = ctxC.createImageData(W, H);
    var imgB = ctxB.createImageData(W, H);
    var imgR = ctxR.createImageData(W, H);
    var dC = imgC.data, dB = imgB.data, dR = imgR.data;

    var inv = 1 / W;
    for (var y = 0; y < H; y++) {
      var v = y * inv;
      var dy = v - 0.5;
      var vG = v * G;
      var vFuzz = v * 256;
      for (var x = 0; x < W; x++) {
        var u = x * inv;
        var dx = u - 0.5;
        var idx = (y * W + x) << 2;

        var weave = (((x + y) & 3) === 0 ? 0.85 : 0.45) * (((x - y) & 3) === 0 ? 0.9 : 0.55);
        var fuzz = noisePow2(u * 256, vFuzz, 255, 255, 509);
        var mottling = sampleField(mottleField, GM, u * G, vG, G);
        var d2 = (dx * dx + dy * dy) * 0.55;
        var vignette = 1.0 - (d2 > 0.32 ? 0.32 : d2);

        var shade = (0.72 + 0.16 * mottling + 0.07 * fuzz + 0.06 * weave) * vignette;
        dC[idx] = clampByte(18 * shade);
        dC[idx + 1] = clampByte(80 * shade);
        dC[idx + 2] = clampByte(57 * shade);
        dC[idx + 3] = 255;

        var bv = clampByte((0.35 + 0.35 * fuzz + 0.30 * weave) * 255);
        dB[idx] = bv; dB[idx + 1] = bv; dB[idx + 2] = bv; dB[idx + 3] = 255;

        var rv = clampByte((0.76 + 0.18 * (1 - weave) + 0.05 * fuzz) * 255);
        dR[idx] = rv; dR[idx + 1] = rv; dR[idx + 2] = rv; dR[idx + 3] = 255;
      }
    }

    ctxC.putImageData(imgC, 0, 0);
    ctxB.putImageData(imgB, 0, 0);
    ctxR.putImageData(imgR, 0, 0);

    return {
      map: makeCanvasTex(cCol, THREE, true, 1, 1, aniso),
      bumpMap: makeCanvasTex(cBump, THREE, false, 2, 2, aniso),
      roughnessMap: makeCanvasTex(cRough, THREE, false, 2, 2, aniso)
    };
  }

  /**
   * 4. ヘアライン真鍮（Brass）および赤銅（Copper）テクスチャ（512×512）
   */
  function generateMetalAlloyTextures(THREE, variant, aniso) {
    var W = 512, H = 512;
    var isCopper = variant === 'copper';
    var seedBase = isCopper ? 701 : 601;
    var G = 128, GM = G - 1;
    var patinaField = buildFbmField(G, 8, 8, 3, seedBase + 19);

    var cCol = createBufferCanvas(W, H);
    var cBump = createBufferCanvas(W, H);
    var cRough = createBufferCanvas(W, H);
    var cMetal = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var ctxM = cMetal.getContext('2d');
    var imgC = ctxC.createImageData(W, H);
    var imgB = ctxB.createImageData(W, H);
    var imgR = ctxR.createImageData(W, H);
    var imgM = ctxM.createImageData(W, H);
    var dC = imgC.data, dB = imgB.data, dR = imgR.data, dM = imgM.data;

    var inv = 1 / W;
    for (var y = 0; y < H; y++) {
      var v = y * inv;
      var vG = v * G;
      var brushLine = noisePow2(v * 256, 1.5, 255, 3, seedBase);
      var vScratch = v * 256;
      for (var x = 0; x < W; x++) {
        var u = x * inv;
        var idx = (y * W + x) << 2;

        var patina = sampleField(patinaField, GM, u * G, vG, G);
        var fineScratch = noisePow2(u * 32, vScratch, 31, 255, seedBase + 41);
        var luster = 0.72 + 0.18 * brushLine + 0.10 * fineScratch - (patina > 0.68 ? (patina - 0.68) * 0.55 : 0);

        if (isCopper) {
          dC[idx] = clampByte(218 * luster);
          dC[idx + 1] = clampByte(96 * luster);
          dC[idx + 2] = clampByte(66 * luster);
        } else {
          dC[idx] = clampByte(226 * luster);
          dC[idx + 1] = clampByte(178 * luster);
          dC[idx + 2] = clampByte(76 * luster);
        }
        dC[idx + 3] = 255;

        var bv = clampByte((0.45 + 0.35 * brushLine + 0.20 * fineScratch) * 255);
        dB[idx] = bv; dB[idx + 1] = bv; dB[idx + 2] = bv; dB[idx + 3] = 255;

        var rv = clampByte((0.20 + (1 - luster) * 0.38) * 255);
        dR[idx] = rv; dR[idx + 1] = rv; dR[idx + 2] = rv; dR[idx + 3] = 255;

        var mv = clampByte((0.86 + luster * 0.12) * 255);
        dM[idx] = mv; dM[idx + 1] = mv; dM[idx + 2] = mv; dM[idx + 3] = 255;
      }
    }

    ctxC.putImageData(imgC, 0, 0);
    ctxB.putImageData(imgB, 0, 0);
    ctxR.putImageData(imgR, 0, 0);
    ctxM.putImageData(imgM, 0, 0);

    return {
      map: makeCanvasTex(cCol, THREE, true, 1, 1, aniso),
      bumpMap: makeCanvasTex(cBump, THREE, false, 1, 1, aniso),
      roughnessMap: makeCanvasTex(cRough, THREE, false, 1, 1, aniso),
      metalnessMap: makeCanvasTex(cMetal, THREE, false, 1, 1, aniso)
    };
  }

  /**
   * 5. 黒染め鍛造鋼鉄（バネ・レール・軸受け・512×512）
   */
  function generateBluedSteelTextures(THREE, aniso) {
    var W = 512, H = 512;
    var G = 128, GM = G - 1;
    var dimpleField = buildFbmField(G, 16, 16, 3, 811);

    var cCol = createBufferCanvas(W, H);
    var cBump = createBufferCanvas(W, H);
    var cRough = createBufferCanvas(W, H);
    var cMetal = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var ctxM = cMetal.getContext('2d');
    var imgC = ctxC.createImageData(W, H);
    var imgB = ctxB.createImageData(W, H);
    var imgR = ctxR.createImageData(W, H);
    var imgM = ctxM.createImageData(W, H);
    var dC = imgC.data, dB = imgB.data, dR = imgR.data, dM = imgM.data;

    var inv = 1 / W;
    for (var y = 0; y < H; y++) {
      var v = y * inv;
      var vG = v * G;
      var vBr = v * 32;
      for (var x = 0; x < W; x++) {
        var u = x * inv;
        var idx = (y * W + x) << 2;
        var dimple = sampleField(dimpleField, GM, u * G, vG, G);
        var brushed = noisePow2(u * 128, vBr, 127, 31, 829);
        var tone = 0.55 + 0.30 * dimple + 0.15 * brushed;

        dC[idx] = clampByte(58 * tone);
        dC[idx + 1] = clampByte(68 * tone);
        dC[idx + 2] = clampByte(82 * tone);
        dC[idx + 3] = 255;

        var bv = clampByte((0.40 + 0.45 * dimple + 0.15 * brushed) * 255);
        dB[idx] = bv; dB[idx + 1] = bv; dB[idx + 2] = bv; dB[idx + 3] = 255;

        var rv = clampByte((0.28 + (1 - brushed) * 0.25) * 255);
        dR[idx] = rv; dR[idx + 1] = rv; dR[idx + 2] = rv; dR[idx + 3] = 255;

        var mv = clampByte((0.82 + 0.15 * brushed) * 255);
        dM[idx] = mv; dM[idx + 1] = mv; dM[idx + 2] = mv; dM[idx + 3] = 255;
      }
    }

    ctxC.putImageData(imgC, 0, 0);
    ctxB.putImageData(imgB, 0, 0);
    ctxR.putImageData(imgR, 0, 0);
    ctxM.putImageData(imgM, 0, 0);

    return {
      map: makeCanvasTex(cCol, THREE, true, 1, 1, aniso),
      bumpMap: makeCanvasTex(cBump, THREE, false, 1, 1, aniso),
      roughnessMap: makeCanvasTex(cRough, THREE, false, 1, 1, aniso),
      metalnessMap: makeCanvasTex(cMetal, THREE, false, 1, 1, aniso)
    };
  }

  /**
   * 6. 吹きガラス玉（コバルト＆乳白渦紋 / 琥珀クリスタル・512×512）
   */
  function generateSwirledGlassTextures(THREE, variant, aniso) {
    var W = 512, H = 512;
    var isAmber = variant === 'amber';
    var seedBase = isAmber ? 953 : 907;
    var G = 128, GM = G - 1;
    var flowField = buildFbmField(G, 4, 4, 3, seedBase);

    var cCol = createBufferCanvas(W, H);
    var cBump = createBufferCanvas(W, H);
    var cRough = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgC = ctxC.createImageData(W, H);
    var imgB = ctxB.createImageData(W, H);
    var imgR = ctxR.createImageData(W, H);
    var dC = imgC.data, dB = imgB.data, dR = imgR.data;

    var inv = 1 / W;
    for (var y = 0; y < H; y++) {
      var v = y * inv;
      var vG = v * G;
      var vBub = v * 128;
      for (var x = 0; x < W; x++) {
        var u = x * inv;
        var idx = (y * W + x) << 2;

        var flow = sampleField(flowField, GM, u * G, vG, G);
        var s1 = 0.5 + 0.5 * Math.sin((u * 3.0 + v * 2.0 + flow * 2.4) * 6.2831853);
        var ribbon1 = s1 * s1 * s1;
        var s2 = 0.5 + 0.5 * Math.cos((u * 2.0 - v * 3.0 + flow * 1.9) * 6.2831853);
        var ribbon2 = s2 * s2 * s2 * s2;
        var microBubble = noisePow2(u * 128, vBub, 127, 127, seedBase + 29) > 0.92 ? 0.25 : 0;

        if (isAmber) {
          dC[idx] = clampByte(196 + ribbon1 * 55 + microBubble * 40);
          dC[idx + 1] = clampByte(115 + ribbon1 * 95 + ribbon2 * 35);
          dC[idx + 2] = clampByte(24 + ribbon1 * 58 + ribbon2 * 30);
        } else {
          dC[idx] = clampByte(26 + ribbon1 * 195 + ribbon2 * 45 + microBubble * 90);
          dC[idx + 1] = clampByte(88 + ribbon1 * 145 + ribbon2 * 115 + microBubble * 80);
          dC[idx + 2] = clampByte(176 + ribbon1 * 72 + ribbon2 * 60 + microBubble * 50);
        }
        dC[idx + 3] = 255;

        var bv = clampByte((0.50 + microBubble * 0.30 + flow * 0.12) * 255);
        dB[idx] = bv; dB[idx + 1] = bv; dB[idx + 2] = bv; dB[idx + 3] = 255;

        var rv = clampByte((0.08 + (1 - ribbon1) * 0.08 + microBubble * 0.12) * 255);
        dR[idx] = rv; dR[idx + 1] = rv; dR[idx + 2] = rv; dR[idx + 3] = 255;
      }
    }

    ctxC.putImageData(imgC, 0, 0);
    ctxB.putImageData(imgB, 0, 0);
    ctxR.putImageData(imgR, 0, 0);

    return {
      map: makeCanvasTex(cCol, THREE, true, 1, 1, aniso),
      bumpMap: makeCanvasTex(cBump, THREE, false, 1, 1, aniso),
      roughnessMap: makeCanvasTex(cRough, THREE, false, 1, 1, aniso)
    };
  }

  /**
   * 7. 作業台周囲のトラバーチン石材テクスチャ（512×512）
   */
  function generateTravertineTextures(THREE, aniso) {
    var W = 512, H = 512;
    var G = 128, GM = G - 1;
    var strataField = buildFbmField(G, 4, 16, 4, 1103);

    var cCol = createBufferCanvas(W, H);
    var cBump = createBufferCanvas(W, H);
    var cRough = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgC = ctxC.createImageData(W, H);
    var imgB = ctxB.createImageData(W, H);
    var imgR = ctxR.createImageData(W, H);
    var dC = imgC.data, dB = imgB.data, dR = imgR.data;

    var inv = 1 / W;
    for (var y = 0; y < H; y++) {
      var v = y * inv;
      var vG = v * G;
      var vPit = v * 128;
      for (var x = 0; x < W; x++) {
        var u = x * inv;
        var idx = (y * W + x) << 2;

        var strata = sampleField(strataField, GM, u * G, vG, G);
        var vein = 0.5 + 0.5 * Math.sin((v * 6.0 + strata * 2.2) * 6.2831853);
        var pitNoise = noisePow2(u * 64, vPit, 63, 127, 1129);
        var pit = pitNoise < 0.14 ? (0.14 - pitNoise) * 4.2 : 0;

        var base = 0.52 + 0.26 * vein + 0.14 * strata - pit * 0.35;
        dC[idx] = clampByte(base * 172);
        dC[idx + 1] = clampByte(base * 158);
        dC[idx + 2] = clampByte(base * 138);
        dC[idx + 3] = 255;

        var bv = clampByte((0.58 + 0.22 * vein - pit * 0.55) * 255);
        dB[idx] = bv; dB[idx + 1] = bv; dB[idx + 2] = bv; dB[idx + 3] = 255;

        var rv = clampByte((0.62 + pit * 0.32 + (1 - vein) * 0.14) * 255);
        dR[idx] = rv; dR[idx + 1] = rv; dR[idx + 2] = rv; dR[idx + 3] = 255;
      }
    }

    ctxC.putImageData(imgC, 0, 0);
    ctxB.putImageData(imgB, 0, 0);
    ctxR.putImageData(imgR, 0, 0);

    return {
      map: makeCanvasTex(cCol, THREE, true, 1, 1, aniso),
      bumpMap: makeCanvasTex(cBump, THREE, false, 1, 1, aniso),
      roughnessMap: makeCanvasTex(cRough, THREE, false, 1, 1, aniso)
    };
  }

  /**
   * 8. 面取りガラスベゼル用テクスチャ（512×512）
   */
  function generateCoverGlassTextures(THREE, aniso) {
    var W = 512, H = 512;
    var cCol = createBufferCanvas(W, H);
    var cRough = createBufferCanvas(W, H);
    var cAlpha = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var ctxA = cAlpha.getContext('2d');
    var imgC = ctxC.createImageData(W, H);
    var imgR = ctxR.createImageData(W, H);
    var imgA = ctxA.createImageData(W, H);
    var dC = imgC.data, dR = imgR.data, dA = imgA.data;

    var inv = 1 / W;
    for (var y = 0; y < H; y++) {
      var v = y * inv;
      var ay = Math.abs(v - 0.5) * 2.0;
      for (var x = 0; x < W; x++) {
        var u = x * inv;
        var idx = (y * W + x) << 2;

        var st = 0.5 + 0.5 * Math.sin((u * 1.4 - v * 1.1) * 6.2831853);
        var st2 = st * st;
        var streak = st2 * st2 * st2;
        var ax = Math.abs(u - 0.5) * 2.0;
        var edge = ax > ay ? ax : ay;
        var bezelGlow = edge > 0.84 ? (edge - 0.84) * 6.25 : 0;

        dC[idx] = clampByte(195 + streak * 50);
        dC[idx + 1] = clampByte(222 + streak * 30);
        dC[idx + 2] = clampByte(232 + streak * 20);
        dC[idx + 3] = 255;

        var rv = clampByte((0.06 + (1 - streak) * 0.08) * 255);
        dR[idx] = rv; dR[idx + 1] = rv; dR[idx + 2] = rv; dR[idx + 3] = 255;

        var av = clampByte((0.12 + streak * 0.16 + bezelGlow * 0.34) * 255);
        dA[idx] = av; dA[idx + 1] = av; dA[idx + 2] = av; dA[idx + 3] = 255;
      }
    }

    ctxC.putImageData(imgC, 0, 0);
    ctxR.putImageData(imgR, 0, 0);
    ctxA.putImageData(imgA, 0, 0);

    return {
      map: makeCanvasTex(cCol, THREE, true, 1, 1, aniso),
      roughnessMap: makeCanvasTex(cRough, THREE, false, 1, 1, aniso),
      alphaMap: makeCanvasTex(cAlpha, THREE, false, 1, 1, aniso)
    };
  }

  /**
   * 9. 接触影（AO相当の暗がり・512×512）
   */
  function generateContactAOTexture(THREE) {
    var W = 512, H = 512;
    var cCol = createBufferCanvas(W, H);
    var cAlpha = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxA = cAlpha.getContext('2d');

    ctxC.fillStyle = '#050807';
    ctxC.fillRect(0, 0, W, H);

    var grad = ctxA.createRadialGradient(W * 0.5, H * 0.5, W * 0.04, W * 0.5, H * 0.5, W * 0.49);
    grad.addColorStop(0.0, 'rgba(255,255,255,0.88)');
    grad.addColorStop(0.38, 'rgba(210,210,210,0.56)');
    grad.addColorStop(0.72, 'rgba(95,95,95,0.18)');
    grad.addColorStop(1.0, 'rgba(0,0,0,0.0)');
    ctxA.fillStyle = '#000000';
    ctxA.fillRect(0, 0, W, H);
    ctxA.fillStyle = grad;
    ctxA.fillRect(0, 0, W, H);

    var map = new THREE.CanvasTexture(cCol);
    applySRGB(map, THREE);
    var alphaMap = new THREE.CanvasTexture(cAlpha);
    map.needsUpdate = true;
    alphaMap.needsUpdate = true;
    return { map: map, alphaMap: alphaMap };
  }

  /**
   * 10. 工房遠景の夕暮れ空グラデーションドーム（512×1024）
   */
  function generateEveningSkyTexture(THREE) {
    var W = 512, H = 1024;
    var c = createBufferCanvas(W, H);
    var ctx = c.getContext('2d');

    var grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0.00, '#0c1324');
    grad.addColorStop(0.30, '#182540');
    grad.addColorStop(0.52, '#2d324a');
    grad.addColorStop(0.64, '#5a392c');
    grad.addColorStop(0.72, '#261d24');
    grad.addColorStop(1.00, '#0d0f17');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    var glow = ctx.createRadialGradient(W * 0.36, H * 0.56, 12, W * 0.36, H * 0.56, W * 0.48);
    glow.addColorStop(0.0, 'rgba(235, 162, 92, 0.28)');
    glow.addColorStop(0.5, 'rgba(175, 104, 62, 0.10)');
    glow.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    var tex = new THREE.CanvasTexture(c);
    applySRGB(tex, THREE);
    tex.needsUpdate = true;
    return { map: tex };
  }

  function buildAllProceduralTextures(THREE, renderer) {
    var maxAniso = (renderer && renderer.capabilities && renderer.capabilities.getMaxAnisotropy)
      ? renderer.capabilities.getMaxAnisotropy()
      : 4;

    return {
      oak: generateOakWorkbenchTextures(THREE, maxAniso),
      walnut: generateWalnutWoodTextures(THREE, maxAniso),
      felt: generateWoolFeltTextures(THREE, maxAniso),
      brass: generateMetalAlloyTextures(THREE, 'brass', maxAniso),
      copper: generateMetalAlloyTextures(THREE, 'copper', maxAniso),
      steel: generateBluedSteelTextures(THREE, maxAniso),
      cobaltGlass: generateSwirledGlassTextures(THREE, 'cobalt', maxAniso),
      amberGlass: generateSwirledGlassTextures(THREE, 'amber', maxAniso),
      travertine: generateTravertineTextures(THREE, maxAniso),
      coverGlass: generateCoverGlassTextures(THREE, maxAniso),
      contactAO: generateContactAOTexture(THREE),
      sky: generateEveningSkyTexture(THREE)
    };
  }

  var exportsObj = {
    buildAllProceduralTextures: buildAllProceduralTextures,
    applySRGB: applySRGB
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObj;
  }
  root.HanesumaTextures = exportsObj;
})(typeof window !== 'undefined' ? window : globalThis);
