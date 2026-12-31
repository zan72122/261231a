/**
 * procedural_textures.js
 * 実行時プロシージャルPBRテクスチャ生成モジュール（外部画像ゼロ・完全無文字）
 * 地面・車両床は 1024×1024、その他全主要素材（木目、石・レンガ、草・土、布、金属、水面、革・壁面・肌）は 512×512 以上で生成。
 * 各素材につき map（カラー）、bumpMap（凹凸）、roughnessMap（粗さ分布）を出力する。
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

  function hash2D(ix, iy, periodX, periodY, seed) {
    var x = ((ix % periodX) + periodX) % periodX;
    var y = ((iy % periodY) + periodY) % periodY;
    var h = Math.imul(x + 374761393, 668265263) ^ Math.imul(y + 1274126177, 2246822519) ^ Math.imul(seed | 1, 3266489917);
    h = Math.imul(h ^ (h >>> 15), 2246822519);
    h = Math.imul(h ^ (h >>> 13), 3266489917);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295.0;
  }

  function valueNoisePeriodic(u, v, freqX, freqY, seed) {
    var fx = u * freqX;
    var fy = v * freqY;
    var x0 = Math.floor(fx);
    var y0 = Math.floor(fy);
    var tx = fx - x0;
    var ty = fy - y0;
    var sx = tx * tx * (3 - 2 * tx);
    var sy = ty * ty * (3 - 2 * ty);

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
    for (var y = 0; y < size; y++) {
      var v = y / size;
      for (var x = 0; x < size; x++) {
        var u = x / size;
        var sum = 0.0;
        var amp = 0.5;
        var norm = 0.0;
        var fx = baseFreq;
        var fy = baseFreq;
        for (var o = 0; o < octaves; o++) {
          sum += amp * valueNoisePeriodic(u, v, fx, fy, seed + o * 97);
          norm += amp;
          amp *= 0.5;
          fx *= 2;
          fy *= 2;
        }
        lut[y * size + x] = sum / norm;
      }
    }
    return { data: lut, size: size };
  }

  function sampleLUT(lutObj, u, v) {
    var s = lutObj.size;
    var fx = ((u % 1) + 1) % 1 * s;
    var fy = ((v % 1) + 1) % 1 * s;
    var x0 = fx | 0;
    var y0 = fy | 0;
    var x1 = (x0 + 1) % s;
    var y1 = (y0 + 1) % s;
    var tx = fx - x0;
    var ty = fy - y0;
    var d = lutObj.data;
    var a = d[y0 * s + x0] + (d[y0 * s + x1] - d[y0 * s + x0]) * tx;
    var b = d[y1 * s + x0] + (d[y1 * s + x1] - d[y1 * s + x0]) * tx;
    return a + (b - a) * ty;
  }

  function makeCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function wrapThreeTexture(THREE, canvas, repeatX, repeatY, isColor) {
    var tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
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

  function buildPbrTriplet(THREE, width, height, repeatX, repeatY, pixelFn) {
    var colCanvas = makeCanvas(width, height);
    var bumpCanvas = makeCanvas(width, height);
    var roughCanvas = makeCanvas(width, height);

    var colCtx = colCanvas.getContext('2d');
    var bumpCtx = bumpCanvas.getContext('2d');
    var roughCtx = roughCanvas.getContext('2d');

    var colImg = colCtx.createImageData(width, height);
    var bumpImg = bumpCtx.createImageData(width, height);
    var roughImg = roughCtx.createImageData(width, height);

    var cd = colImg.data;
    var bd = bumpImg.data;
    var rd = roughImg.data;

    var out = { r: 128, g: 128, b: 128, bump: 128, rough: 128 };
    var idx = 0;
    for (var y = 0; y < height; y++) {
      var v = y / height;
      for (var x = 0; x < width; x++) {
        var u = x / width;
        pixelFn(u, v, x, y, out);
        cd[idx] = clampByte(out.r);
        cd[idx + 1] = clampByte(out.g);
        cd[idx + 2] = clampByte(out.b);
        cd[idx + 3] = 255;

        var bVal = clampByte(out.bump);
        bd[idx] = bVal;
        bd[idx + 1] = bVal;
        bd[idx + 2] = bVal;
        bd[idx + 3] = 255;

        var rVal = clampByte(out.rough);
        rd[idx] = rVal;
        rd[idx + 1] = rVal;
        rd[idx + 2] = rVal;
        rd[idx + 3] = 255;
        idx += 4;
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);

    return {
      map: wrapThreeTexture(THREE, colCanvas, repeatX, repeatY, true),
      bumpMap: wrapThreeTexture(THREE, bumpCanvas, repeatX, repeatY, false),
      roughnessMap: wrapThreeTexture(THREE, roughCanvas, repeatX, repeatY, false)
    };
  }

  // 1. 車両の床（落ち着いた深緑スレート系テラゾー床・1024×1024）
  function generateFloorLinoleum(THREE) {
    var fbmFine = buildPeriodicFbmLUT(256, 20, 4, 101);
    var fbmBroad = buildPeriodicFbmLUT(128, 6, 3, 211);
    return buildPbrTriplet(THREE, 1024, 1024, 2, 4, function (u, v, x, y, out) {
      var nFine = sampleLUT(fbmFine, u * 3, v * 3);
      var nBroad = sampleLUT(fbmBroad, u, v);
      var chip = hash2D(x >> 1, y >> 1, 512, 512, 307);

      var r = 60 + nBroad * 20;
      var g = 70 + nBroad * 22;
      var b = 68 + nBroad * 20;

      if (chip > 0.90) {
        r += 30; g += 28; b += 24;
      } else if (chip < 0.09) {
        r -= 16; g -= 18; b -= 15;
      }

      // 控えめなタイル目地のみ（視線コーンやAO影が見やすい上品な床面）
      var seamU = Math.abs((u * 2) % 1 - 0.5) > 0.493 ? -12 : 0;
      var seamV = Math.abs((v * 2) % 1 - 0.5) > 0.493 ? -12 : 0;
      var seam = Math.min(seamU, seamV);

      out.r = r + (nFine - 0.5) * 14 + seam;
      out.g = g + (nFine - 0.5) * 14 + seam;
      out.b = b + (nFine - 0.5) * 13 + seam;
      out.bump = 122 + nFine * 38 + seam * 2;
      out.rough = 148 + (1 - nBroad) * 52;
    });
  }

  // 2. 車窓外の草・土の地面（1024×1024）
  function generateGrassEarth(THREE) {
    var fbmPatch = buildPeriodicFbmLUT(256, 8, 4, 401);
    var fbmBlade = buildPeriodicFbmLUT(256, 32, 3, 509);
    return buildPbrTriplet(THREE, 1024, 1024, 8, 18, function (u, v, x, y, out) {
      var patch = sampleLUT(fbmPatch, u, v);
      var blade = sampleLUT(fbmBlade, u * 2, v * 4);
      var soilMix = clamp01((0.40 - patch) * 3.4);

      var grassR = 64 + blade * 48 + patch * 24;
      var grassG = 112 + blade * 62 + patch * 26;
      var grassB = 44 + blade * 24;

      var soilR = 108 + blade * 34;
      var soilG = 78 + blade * 26;
      var soilB = 50 + blade * 18;

      out.r = grassR * (1 - soilMix) + soilR * soilMix;
      out.g = grassG * (1 - soilMix) + soilG * soilMix;
      out.b = grassB * (1 - soilMix) + soilB * soilMix;
      out.bump = 90 + blade * 115 * (1 - 0.35 * soilMix);
      out.rough = 185 + (1 - blade) * 55;
    });
  }

  // 3. 木目（512×512：滑らかなニス仕上げウォルナット木目）
  function generateWoodGrain(THREE, tone) {
    var fbm = buildPeriodicFbmLUT(256, 6, 3, tone === 'dark' ? 613 : 677);
    var isDark = tone === 'dark';
    return buildPbrTriplet(THREE, 512, 512, 1, 1, function (u, v, x, y, out) {
      var n = sampleLUT(fbm, u * 0.8, v * 0.25);
      var grainPhase = (u * 8.0 + n * 2.6);
      var ring = 0.5 + 0.5 * Math.sin(grainPhase * Math.PI * 2);
      var fineFiber = sampleLUT(fbm, u * 3.5, v * 0.8);

      var baseR = isDark ? 88 : 148;
      var baseG = isDark ? 54 : 92;
      var baseB = isDark ? 34 : 50;

      var shade = 0.78 + 0.26 * ring + (fineFiber - 0.5) * 0.10;
      out.r = baseR * shade;
      out.g = baseG * shade;
      out.b = baseB * shade;
      out.bump = 116 + ring * 32 + fineFiber * 18;
      out.rough = 94 + (1 - ring) * 46;
    });
  }

  // 4. 石・レンガ（512×512：車窓外の石積み擁壁・駅ホーム石材・川岸の岩）
  function generateStoneBrick(THREE) {
    var fbmRock = buildPeriodicFbmLUT(256, 14, 4, 733);
    return buildPbrTriplet(THREE, 512, 512, 4, 2, function (u, v, x, y, out) {
      var rows = 8;
      var cols = 4;
      var row = Math.floor(v * rows);
      var rowFrac = (v * rows) - row;
      var uShift = u + (row % 2) * (0.5 / cols);
      var col = Math.floor(uShift * cols);
      var colFrac = (uShift * cols) - col;

      var n = sampleLUT(fbmRock, u * 2, v * 2);
      var isMortar = rowFrac < 0.08 || rowFrac > 0.92 || colFrac < 0.045 || colFrac > 0.955;
      var blockTone = hash2D(col, row, cols * 2, rows, 811);

      if (isMortar) {
        out.r = 96 + n * 24;
        out.g = 94 + n * 24;
        out.b = 88 + n * 20;
        out.bump = 56 + n * 24;
        out.rough = 228;
      } else {
        var warm = (blockTone - 0.5) * 28;
        var moss = clamp01((0.32 - v) * 1.6 + (n - 0.55) * 1.2) * 0.35;
        var r = 128 + warm + (n - 0.5) * 42;
        var g = 120 + warm * 0.7 + (n - 0.5) * 38;
        var b = 112 + warm * 0.4 + (n - 0.5) * 34;

        out.r = r * (1 - moss) + 72 * moss;
        out.g = g * (1 - moss) + 104 * moss;
        out.b = b * (1 - moss) + 58 * moss;
        out.bump = 132 + n * 82;
        out.rough = 172 + (1 - n) * 56;
      }
    });
  }

  // 5. 布・モケット織り（512×512：座席モケット・衣服・駅の旗）
  function generateFabricWeave(THREE, baseColor, repeatX, repeatY) {
    var fbm = buildPeriodicFbmLUT(128, 8, 3, 907);
    return buildPbrTriplet(THREE, 512, 512, repeatX || 3, repeatY || 3, function (u, v, x, y, out) {
      var warp = Math.sin(u * Math.PI * 112) * 0.5 + 0.5;
      var weft = Math.sin(v * Math.PI * 112) * 0.5 + 0.5;
      var weave = ((x + y) & 2) ? warp * 0.65 + 0.35 : weft * 0.65 + 0.35;
      var tuft = sampleLUT(fbm, u * 2, v * 2);

      var diamond = Math.abs(((u * 8) % 1) - 0.5) + Math.abs(((v * 8) % 1) - 0.5);
      var motif = diamond < 0.24 ? 1.09 : 0.97;

      var shade = (0.80 + 0.22 * weave + (tuft - 0.5) * 0.14) * motif;
      out.r = baseColor[0] * shade;
      out.g = baseColor[1] * shade;
      out.b = baseColor[2] * shade;
      out.bump = 104 + weave * 72 + tuft * 28;
      out.rough = 194 + (1 - weave) * 44;
    });
  }

  // 6. ヘアライン金属・真鍮（512×512）
  function generateBrushedMetal(THREE, baseColor) {
    var fbm = buildPeriodicFbmLUT(256, 12, 3, 1013);
    return buildPbrTriplet(THREE, 512, 512, 2, 2, function (u, v, x, y, out) {
      var streak = sampleLUT(fbm, u * 0.35, v * 14.0);
      var sheen = 0.85 + 0.22 * Math.sin((v * 6 + streak * 0.8) * Math.PI * 2) * 0.32 + (streak - 0.5) * 0.20;
      out.r = baseColor[0] * sheen;
      out.g = baseColor[1] * sheen;
      out.b = baseColor[2] * sheen;
      out.bump = 118 + streak * 36;
      out.rough = 54 + (1 - streak) * 58;
    });
  }

  // 7. 水面（512×512：車窓外を並走する川のきらめく波紋）
  function generateWaterSurface(THREE) {
    var fbmA = buildPeriodicFbmLUT(256, 10, 4, 1117);
    var fbmB = buildPeriodicFbmLUT(256, 18, 3, 1223);
    return buildPbrTriplet(THREE, 512, 512, 4, 14, function (u, v, x, y, out) {
      var w1 = sampleLUT(fbmA, u + 0.12 * Math.sin(v * Math.PI * 4), v * 1.5);
      var w2 = sampleLUT(fbmB, u * 2.0 - 0.08 * Math.cos(v * Math.PI * 6), v * 2.5);
      var crest = clamp01((w1 * 0.6 + w2 * 0.4 - 0.44) * 3.1);

      out.r = 28 + w1 * 38 + crest * 110;
      out.g = 94 + w1 * 56 + crest * 105;
      out.b = 136 + w2 * 58 + crest * 92;
      out.bump = 84 + (w1 * 0.55 + w2 * 0.45) * 140;
      out.rough = 26 + (1 - crest) * 44;
    });
  }

  // 8. シボ革・車内化粧壁パネル・肌・樹葉（512×512）
  function generateOrganicSurface(THREE, mode, baseColor) {
    var seed = mode === 'leather' ? 1301 : mode === 'wall' ? 1409 : mode === 'foliage' ? 1511 : 1607;
    var freq = mode === 'leather' ? 22 : mode === 'foliage' ? 18 : 10;
    var fbm = buildPeriodicFbmLUT(256, freq, 4, seed);
    return buildPbrTriplet(THREE, 512, 512, 2, 2, function (u, v, x, y, out) {
      var n = sampleLUT(fbm, u * 2, v * 2);
      if (mode === 'leather') {
        // 滑らかで上質なサドルレザーのシボ革質感
        var pebble = 0.82 + 0.28 * n;
        out.r = baseColor[0] * pebble;
        out.g = baseColor[1] * pebble;
        out.b = baseColor[2] * pebble;
        out.bump = 108 + n * 74;
        out.rough = 114 + (1 - n) * 52;
      } else if (mode === 'wall') {
        var subtle = 0.93 + 0.11 * n;
        out.r = baseColor[0] * subtle;
        out.g = baseColor[1] * subtle;
        out.b = baseColor[2] * subtle;
        out.bump = 122 + n * 24;
        out.rough = 148 + (1 - n) * 32;
      } else if (mode === 'foliage') {
        var leaf = 0.70 + 0.50 * n;
        out.r = baseColor[0] * leaf;
        out.g = baseColor[1] * leaf;
        out.b = baseColor[2] * leaf;
        out.bump = 84 + n * 130;
        out.rough = 166 + (1 - n) * 48;
      } else {
        var soft = 0.95 + 0.09 * n;
        out.r = baseColor[0] * soft;
        out.g = baseColor[1] * soft;
        out.b = baseColor[2] * soft;
        out.bump = 124 + n * 16;
        out.rough = 158 + (1 - n) * 24;
      }
    });
  }

  function generateContactAOTexture(THREE) {
    var c = makeCanvas(256, 256);
    var ctx = c.getContext('2d');
    var g = ctx.createRadialGradient(128, 128, 10, 128, 128, 124);
    g.addColorStop(0.0, 'rgba(14, 11, 18, 0.68)');
    g.addColorStop(0.48, 'rgba(14, 11, 18, 0.34)');
    g.addColorStop(0.82, 'rgba(14, 11, 18, 0.09)');
    g.addColorStop(1.0, 'rgba(14, 11, 18, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    var tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  function generateGazeConeTexture(THREE) {
    var c = makeCanvas(256, 256);
    var ctx = c.getContext('2d');
    var g = ctx.createLinearGradient(0, 256, 0, 0);
    g.addColorStop(0.0, 'rgba(255, 255, 255, 0.56)');
    g.addColorStop(0.55, 'rgba(255, 255, 255, 0.22)');
    g.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    var tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  function generateSkyGradientTexture(THREE) {
    var c = makeCanvas(512, 512);
    var ctx = c.getContext('2d');
    var g = ctx.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0.0, '#1c4684');
    g.addColorStop(0.32, '#3c7cb8');
    g.addColorStop(0.54, '#e09d67');
    g.addColorStop(0.68, '#f0be86');
    g.addColorStop(1.0, '#8d755e');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 512);
    return wrapThreeTexture(THREE, c, 1, 1, true);
  }

  function createAllTextures(THREE) {
    return {
      floorLinoleum: generateFloorLinoleum(THREE),                            // 1024×1024
      grassEarth: generateGrassEarth(THREE),                                  // 1024×1024
      woodWalnut: generateWoodGrain(THREE, 'warm'),                           // 512×512
      woodSleeper: generateWoodGrain(THREE, 'dark'),                          // 512×512
      stoneBrick: generateStoneBrick(THREE),                                  // 512×512
      fabricSeatCrimson: generateFabricWeave(THREE, [158, 34, 52], 4, 2),     // 512×512
      fabricClothLight: generateFabricWeave(THREE, [232, 226, 214], 3, 3),    // 512×512
      fabricNavyUniform: generateFabricWeave(THREE, [36, 52, 86], 3, 3),      // 512×512
      metalStainless: generateBrushedMetal(THREE, [208, 214, 222]),           // 512×512
      metalBrass: generateBrushedMetal(THREE, [218, 174, 86]),                // 512×512
      waterRiver: generateWaterSurface(THREE),                                // 512×512
      leatherStrap: generateOrganicSurface(THREE, 'leather', [132, 76, 40]),  // 512×512
      wallCream: generateOrganicSurface(THREE, 'wall', [228, 216, 196]),      // 512×512
      skinWarm: generateOrganicSurface(THREE, 'skin', [240, 192, 156]),       // 512×512
      foliageTree: generateOrganicSurface(THREE, 'foliage', [62, 126, 56]),   // 512×512
      contactAO: generateContactAOTexture(THREE),
      gazeCone: generateGazeConeTexture(THREE),
      skyGradient: generateSkyGradientTexture(THREE)
    };
  }

  return {
    createAllTextures: createAllTextures
  };
});
