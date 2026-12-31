/**
 * textures.js
 * 実行時プロシージャルPBRテクスチャ生成モジュール（外部画像・単色ベタ塗り不使用）
 *
 * 地面(1024×1024)・机木目(1024×1024)・ノート紙繊維(1024×1024) をはじめ、
 * 石床・木目・紙・レンガ壁・草葉・織り布・ヘアライン金属・水面・多孔質ゴム・黒鉛結晶の
 * 計10種類の素材別プロシージャル生成関数（すべて 512×512 以上）を提供し、
 * map / bumpMap / roughnessMap (/ metalnessMap) を生成する。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.EnpitsuTextures = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var LUT_SIZE = 256;
  var LUT_MASK = LUT_SIZE - 1;
  var fbmLut = null;
  var grainLut = null;

  function hash2D(ix, iy, seed) {
    var h = Math.imul(ix & 255, 374761393) ^ Math.imul(iy & 255, 668265263) ^ Math.imul(seed, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295.0;
  }

  function smoothNoisePeriodic(x, y, period, seed) {
    var p = period;
    var xi = Math.floor(x);
    var yi = Math.floor(y);
    var xf = x - xi;
    var yf = y - yi;
    var u = xf * xf * (3.0 - 2.0 * xf);
    var v = yf * yf * (3.0 - 2.0 * yf);
    var x0 = ((xi % p) + p) % p;
    var y0 = ((yi % p) + p) % p;
    var x1 = (x0 + 1) % p;
    var y1 = (y0 + 1) % p;
    var n00 = hash2D(x0, y0, seed);
    var n10 = hash2D(x1, y0, seed);
    var n01 = hash2D(x0, y1, seed);
    var n11 = hash2D(x1, y1, seed);
    var nx0 = n00 + (n10 - n00) * u;
    var nx1 = n01 + (n11 - n01) * u;
    return nx0 + (nx1 - nx0) * v;
  }

  function ensureLuts() {
    if (fbmLut && grainLut) return;
    fbmLut = new Float32Array(LUT_SIZE * LUT_SIZE);
    grainLut = new Float32Array(LUT_SIZE * LUT_SIZE);
    for (var y = 0; y < LUT_SIZE; y++) {
      for (var x = 0; x < LUT_SIZE; x++) {
        var u = x / LUT_SIZE;
        var v = y / LUT_SIZE;
        var f = 0.0;
        var amp = 0.5;
        var freq = 4;
        for (var o = 0; o < 5; o++) {
          f += amp * smoothNoisePeriodic(u * freq, v * freq, freq, 101 + o * 37);
          freq *= 2;
          amp *= 0.5;
        }
        fbmLut[y * LUT_SIZE + x] = f;
        var g = 0.65 * hash2D(x, y, 911) + 0.35 * smoothNoisePeriodic(u * 64, v * 64, 64, 733);
        grainLut[y * LUT_SIZE + x] = g;
      }
    }
  }

  function sampleFbm(u, v) {
    var fx = u * LUT_SIZE;
    var fy = v * LUT_SIZE;
    var x0 = Math.floor(fx) & LUT_MASK;
    var y0 = Math.floor(fy) & LUT_MASK;
    var x1 = (x0 + 1) & LUT_MASK;
    var y1 = (y0 + 1) & LUT_MASK;
    var tx = fx - Math.floor(fx);
    var ty = fy - Math.floor(fy);
    var a = fbmLut[y0 * LUT_SIZE + x0];
    var b = fbmLut[y0 * LUT_SIZE + x1];
    var c = fbmLut[y1 * LUT_SIZE + x0];
    var d = fbmLut[y1 * LUT_SIZE + x1];
    return (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
  }

  function sampleGrain(px, py) {
    return grainLut[((py & LUT_MASK) << 8) | (px & LUT_MASK)];
  }

  function clampByte(v) {
    return v < 0 ? 0 : (v > 255 ? 255 : (v | 0));
  }

  function makeCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function wrapCanvasTexture(THREE, canvas, isColor, repeatX, repeatY) {
    var tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX || 1, repeatY || 1);
    tex.anisotropy = 4;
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

  function buildPbrMaps(THREE, width, height, repeatX, repeatY, pixelFn) {
    ensureLuts();
    var cMap = makeCanvas(width, height);
    var cBump = makeCanvas(width, height);
    var cRough = makeCanvas(width, height);
    var ctxM = cMap.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgM = ctxM.createImageData(width, height);
    var imgB = ctxB.createImageData(width, height);
    var imgR = ctxR.createImageData(width, height);
    var dM = imgM.data;
    var dB = imgB.data;
    var dR = imgR.data;

    var out = { r: 128, g: 128, b: 128, bump: 128, rough: 160, metal: 0 };
    var useMetal = false;
    var cMetal = null;
    var ctxMt = null;
    var imgMt = null;
    var dMt = null;

    for (var y = 0; y < height; y++) {
      var v = y / height;
      for (var x = 0; x < width; x++) {
        var u = x / width;
        pixelFn(u, v, x, y, out);
        var idx = (y * width + x) << 2;
        dM[idx] = clampByte(out.r);
        dM[idx + 1] = clampByte(out.g);
        dM[idx + 2] = clampByte(out.b);
        dM[idx + 3] = 255;

        var bVal = clampByte(out.bump);
        dB[idx] = bVal; dB[idx + 1] = bVal; dB[idx + 2] = bVal; dB[idx + 3] = 255;

        var rVal = clampByte(out.rough);
        dR[idx] = rVal; dR[idx + 1] = rVal; dR[idx + 2] = rVal; dR[idx + 3] = 255;

        if (out.useMetal) {
          if (!useMetal) {
            useMetal = true;
            cMetal = makeCanvas(width, height);
            ctxMt = cMetal.getContext('2d');
            imgMt = ctxMt.createImageData(width, height);
            dMt = imgMt.data;
          }
          var mVal = clampByte(out.metal);
          dMt[idx] = mVal; dMt[idx + 1] = mVal; dMt[idx + 2] = mVal; dMt[idx + 3] = 255;
        }
      }
    }

    ctxM.putImageData(imgM, 0, 0);
    ctxB.putImageData(imgB, 0, 0);
    ctxR.putImageData(imgR, 0, 0);

    var res = {
      map: wrapCanvasTexture(THREE, cMap, true, repeatX, repeatY),
      bumpMap: wrapCanvasTexture(THREE, cBump, false, repeatX, repeatY),
      roughnessMap: wrapCanvasTexture(THREE, cRough, false, repeatX, repeatY)
    };
    if (useMetal && ctxMt && imgMt) {
      ctxMt.putImageData(imgMt, 0, 0);
      res.metalnessMap = wrapCanvasTexture(THREE, cMetal, false, repeatX, repeatY);
    }
    return res;
  }

  // -------------------------------------------------------------------------
  // 素材1：地面（教室の石・テラゾー床タイル, 1024×1024）
  // -------------------------------------------------------------------------
  function generateFloorStoneTextures(THREE) {
    return buildPbrMaps(THREE, 1024, 1024, 4, 4, function (u, v, x, y, out) {
      var tiles = 4.0;
      var tu = (u * tiles) % 1.0;
      var tv = (v * tiles) % 1.0;
      var mortar = (tu < 0.028 || tu > 0.972 || tv < 0.028 || tv > 0.972);
      var f1 = sampleFbm(u * 2.0, v * 2.0);
      var f2 = sampleFbm(u * 9.0 + 0.31, v * 9.0 + 0.17);
      var gr = sampleGrain(x, y);

      if (mortar) {
        out.r = 76 + gr * 18;
        out.g = 71 + gr * 16;
        out.b = 65 + gr * 15;
        out.bump = 52 + gr * 25;
        out.rough = 228;
      } else {
        var chip = (f2 > 0.63) ? 26 : ((f2 < 0.33) ? -22 : 0);
        var baseR = 132 + f1 * 34 + chip + (gr - 0.5) * 14;
        var baseG = 123 + f1 * 30 + chip * 0.85 + (gr - 0.5) * 13;
        var baseB = 110 + f1 * 26 + chip * 0.7 + (gr - 0.5) * 12;
        out.r = baseR;
        out.g = baseG;
        out.b = baseB;
        out.bump = 152 + f2 * 52 + gr * 22;
        out.rough = 148 + (1.0 - f1) * 48;
      }
      out.useMetal = false;
    });
  }

  // -------------------------------------------------------------------------
  // 素材2：木目（机天板 1024×1024 ／ 鉛筆削り木部・塗装木軸 512×512）
  // -------------------------------------------------------------------------
  function generateWoodGrainTextures(THREE, width, height, palette) {
    var w = width || 1024;
    var h = height || 1024;
    var pal = palette || {
      darkR: 72, darkG: 39, darkB: 18,
      lightR: 152, lightG: 94, lightB: 48,
      planks: 3, baseRough: 118
    };
    return buildPbrMaps(THREE, w, h, 1, 1, function (u, v, x, y, out) {
      var plankIdx = Math.floor(v * pal.planks);
      var pv = (v * pal.planks) % 1.0;
      var seam = (pal.planks > 1) && (pv < 0.012 || pv > 0.988);
      var warp = sampleFbm(u * 1.4 + plankIdx * 0.37, v * 3.2) * 0.22;
      var fine = sampleFbm(u * 18.0, v * 3.0);
      var ringArg = (v * 14.0 + warp * 12.0 + plankIdx * 1.9);
      var ring = 0.5 + 0.5 * Math.sin(ringArg * Math.PI * 2.0);
      ring = Math.pow(ring, 0.68);
      var streak = sampleFbm(u * 32.0, v * 4.0);
      var t = ring * 0.74 + fine * 0.18 + (streak - 0.5) * 0.14;
      t = Math.max(0, Math.min(1, t));

      if (seam) {
        out.r = pal.darkR * 0.55;
        out.g = pal.darkG * 0.55;
        out.b = pal.darkB * 0.55;
        out.bump = 68;
        out.rough = 215;
      } else {
        out.r = pal.darkR + (pal.lightR - pal.darkR) * t;
        out.g = pal.darkG + (pal.lightG - pal.darkG) * t;
        out.b = pal.darkB + (pal.lightB - pal.darkB) * t;
        out.bump = 118 + t * 62 + streak * 24;
        out.rough = pal.baseRough + (1.0 - t) * 48 + (1.0 - streak) * 18;
      }
      out.useMetal = false;
    });
  }

  // -------------------------------------------------------------------------
  // 素材3：ノート紙面（綿パルプ繊維・控えめな罫線・白飛ばし防止クリーム色, 1024×1024）
  // -------------------------------------------------------------------------
  function generateNotebookPaperTextures(THREE) {
    return buildPbrMaps(THREE, 1024, 1024, 1, 1, function (u, v, x, y, out) {
      var fiber1 = sampleFbm(u * 12.0, v * 12.0);
      var fiber2 = sampleFbm(u * 36.0 + 0.2, v * 28.0 + 0.4);
      var gr = sampleGrain(x, y);
      var edgeShade = 1.0 - 0.10 * Math.pow(Math.abs(u - 0.5) * 2.0, 2.4) - 0.06 * Math.pow(Math.abs(v - 0.5) * 2.0, 2.4);

      // ノートの薄い横罫線（文字・数字なし）
      var ruleCycle = (v * 16.0) % 1.0;
      var isRule = (v > 0.08 && v < 0.94 && ruleCycle < 0.030);

      var baseR = (220 + (fiber1 - 0.5) * 18 + (fiber2 - 0.5) * 10) * edgeShade;
      var baseG = (209 + (fiber1 - 0.5) * 16 + (fiber2 - 0.5) * 9) * edgeShade;
      var baseB = (185 + (fiber1 - 0.5) * 15 + (fiber2 - 0.5) * 9) * edgeShade;

      if (isRule) {
        baseR = baseR * 0.78 + 16;
        baseG = baseG * 0.83 + 22;
        baseB = baseB * 0.89 + 30;
      }

      out.r = baseR;
      out.g = baseG;
      out.b = baseB;
      out.bump = 124 + fiber2 * 56 + gr * 34;
      out.rough = 198 + (1.0 - fiber2) * 32;
      out.useMetal = false;
    });
  }

  // -------------------------------------------------------------------------
  // 素材4：教室のレンガ・漆喰壁（512×512）
  // -------------------------------------------------------------------------
  function generateBrickWallTextures(THREE) {
    return buildPbrMaps(THREE, 512, 512, 3, 2, function (u, v, x, y, out) {
      var rows = 8.0;
      var cols = 4.0;
      var rowIdx = Math.floor(v * rows);
      var rv = (v * rows) % 1.0;
      var offset = (rowIdx & 1) ? 0.5 : 0.0;
      var cu = ((u * cols) + offset) % 1.0;
      var noise = sampleFbm(u * 5.0, v * 5.0);
      var gr = sampleGrain(x, y);
      var mortar = (rv < 0.09 || rv > 0.93 || cu < 0.045 || cu > 0.955);

      if (mortar) {
        out.r = 152 + (gr - 0.5) * 24;
        out.g = 141 + (gr - 0.5) * 22;
        out.b = 124 + (gr - 0.5) * 20;
        out.bump = 58 + gr * 32;
        out.rough = 235;
      } else {
        var brickVar = ((rowIdx * 17 + Math.floor(u * cols + offset) * 31) % 7) * 4.5;
        out.r = 148 + brickVar + (noise - 0.5) * 38 + (gr - 0.5) * 16;
        out.g = 79 + brickVar * 0.45 + (noise - 0.5) * 22 + (gr - 0.5) * 12;
        out.b = 58 + brickVar * 0.30 + (noise - 0.5) * 18 + (gr - 0.5) * 10;
        out.bump = 148 + noise * 58 + gr * 32;
        out.rough = 192 + (1.0 - noise) * 38;
      }
      out.useMetal = false;
    });
  }

  // -------------------------------------------------------------------------
  // 素材5：窓外の草・土・樹葉（512×512）
  // -------------------------------------------------------------------------
  function generateGrassFoliageTextures(THREE) {
    return buildPbrMaps(THREE, 512, 512, 2, 2, function (u, v, x, y, out) {
      var f1 = sampleFbm(u * 4.0, v * 4.0);
      var f2 = sampleFbm(u * 16.0 + 0.4, v * 16.0 + 0.1);
      var gr = sampleGrain(x, y);
      var soilMix = f1 < 0.34 ? (0.34 - f1) * 2.2 : 0.0;

      var grassR = 46 + f2 * 48 + gr * 18;
      var grassG = 94 + f2 * 64 + gr * 22;
      var grassB = 38 + f2 * 28 + gr * 12;

      var soilR = 98 + gr * 24;
      var soilG = 72 + gr * 18;
      var soilB = 46 + gr * 14;

      out.r = grassR * (1 - soilMix) + soilR * soilMix;
      out.g = grassG * (1 - soilMix) + soilG * soilMix;
      out.b = grassB * (1 - soilMix) + soilB * soilMix;
      out.bump = 105 + f2 * 95 + gr * 40;
      out.rough = 182 + soilMix * 45;
      out.useMetal = false;
    });
  }

  // -------------------------------------------------------------------------
  // 素材6：織り布（ノート背表紙クロス・布ペンケース・消しゴム布紙スリーブ, 512×512）
  // -------------------------------------------------------------------------
  function generateWovenClothTextures(THREE, baseColor) {
    var col = baseColor || { r: 34, g: 64, b: 96 };
    return buildPbrMaps(THREE, 512, 512, 2, 2, function (u, v, x, y, out) {
      var warp = 0.5 + 0.5 * Math.sin(u * Math.PI * 2.0 * 96.0);
      var weft = 0.5 + 0.5 * Math.sin(v * Math.PI * 2.0 * 96.0);
      var checker = ((Math.floor(u * 96.0) + Math.floor(v * 96.0)) & 1) ? warp : weft;
      var f = sampleFbm(u * 6.0, v * 6.0);
      var gr = sampleGrain(x, y);
      var shade = 0.72 + checker * 0.34 + (f - 0.5) * 0.16;

      out.r = col.r * shade + (gr - 0.5) * 10;
      out.g = col.g * shade + (gr - 0.5) * 10;
      out.b = col.b * shade + (gr - 0.5) * 10;
      out.bump = 96 + checker * 112 + gr * 24;
      out.rough = 212 - checker * 24;
      out.useMetal = false;
    });
  }

  // -------------------------------------------------------------------------
  // 素材7：ヘアライン金属（スパイラルリング・鉛筆口金金具・窓枠金具, 512×512）
  // -------------------------------------------------------------------------
  function generateBrushedMetalTextures(THREE, tint) {
    var c = tint || { r: 196, g: 184, b: 156 };
    return buildPbrMaps(THREE, 512, 512, 1, 1, function (u, v, x, y, out) {
      var streak = sampleFbm(u * 2.0, v * 42.0);
      var fineStreak = 0.5 + 0.5 * Math.sin((v * 210.0 + streak * 4.0) * Math.PI);
      var patina = sampleFbm(u * 5.0 + 0.5, v * 5.0 + 0.2);
      var lum = 0.76 + streak * 0.24 + fineStreak * 0.12 - (patina > 0.68 ? 0.14 : 0);

      out.r = c.r * lum;
      out.g = c.g * lum;
      out.b = c.b * lum;
      out.bump = 118 + fineStreak * 68 + streak * 32;
      out.rough = 58 + (1.0 - fineStreak) * 44 + (patina > 0.68 ? 48 : 0);
      out.useMetal = true;
      out.metal = patina > 0.72 ? 195 : 238;
    });
  }

  // -------------------------------------------------------------------------
  // 素材8：水面（机の隅の陶器筆洗カップの水面・波紋と反射, 512×512）
  // -------------------------------------------------------------------------
  function generateWaterRippleTextures(THREE) {
    return buildPbrMaps(THREE, 512, 512, 1, 1, function (u, v, x, y, out) {
      var dx = u - 0.5;
      var dy = v - 0.5;
      var dist = Math.sqrt(dx * dx + dy * dy);
      var turb = sampleFbm(u * 5.0, v * 5.0);
      var ring1 = Math.sin((dist * 26.0 - turb * 2.4) * Math.PI * 2.0);
      var ring2 = Math.sin(((u - 0.32) * 14.0 + (v - 0.62) * 12.0 + turb * 3.0) * Math.PI);
      var wave = 0.5 + 0.32 * ring1 + 0.18 * ring2;

      out.r = 48 + wave * 54 + turb * 22;
      out.g = 116 + wave * 68 + turb * 26;
      out.b = 138 + wave * 74 + turb * 24;
      out.bump = 88 + wave * 138;
      out.rough = 18 + (1.0 - wave) * 24;
      out.useMetal = false;
    });
  }

  // -------------------------------------------------------------------------
  // 素材9：多孔質ゴム（消しゴム本体・消しカスの山, 512×512）
  // -------------------------------------------------------------------------
  function generateVulcanizedRubberTextures(THREE, smudgeLevel) {
    var sm = typeof smudgeLevel === 'number' ? smudgeLevel : 0.18;
    return buildPbrMaps(THREE, 512, 512, 1, 1, function (u, v, x, y, out) {
      var pore = sampleGrain(x, y);
      var f1 = sampleFbm(u * 8.0, v * 8.0);
      var cornerDist = Math.hypot(u - 0.82, v - 0.18);
      var smudge = Math.max(0, (0.45 - cornerDist) * 1.9) * sm * (0.5 + f1);

      var baseR = 224 - pore * 18 - smudge * 135;
      var baseG = 214 - pore * 18 - smudge * 132;
      var baseB = 194 - pore * 16 - smudge * 124;

      out.r = baseR;
      out.g = baseG;
      out.b = baseB;
      out.bump = 118 + f1 * 54 - (pore > 0.78 ? 44 : 0);
      out.rough = 186 + pore * 38;
      out.useMetal = false;
    });
  }

  // -------------------------------------------------------------------------
  // 素材10：黒鉛結晶（鉛筆芯・手描き〇×筆跡・鉛筆黒塗り跡, 512×512）
  // -------------------------------------------------------------------------
  function generateGraphiteLeadTextures(THREE, tintColor) {
    var tint = tintColor || { r: 42, g: 45, b: 52 };
    return buildPbrMaps(THREE, 512, 512, 2, 2, function (u, v, x, y, out) {
      var tooth = sampleFbm(u * 22.0, v * 22.0);
      var stroke = 0.5 + 0.5 * Math.sin((u * 38.0 + v * 14.0 + tooth * 4.5) * Math.PI);
      var gr = sampleGrain(x, y);
      var sheen = stroke * 0.6 + tooth * 0.4;

      // 紙の凹凸の谷間にわずかにクリーム紙色が透けるリアルな黒鉛の乗り
      var paperPeek = (tooth < 0.24 && gr < 0.35) ? 0.28 : 0.0;
      out.r = (tint.r + sheen * 28) * (1 - paperPeek) + 195 * paperPeek;
      out.g = (tint.g + sheen * 28) * (1 - paperPeek) + 186 * paperPeek;
      out.b = (tint.b + sheen * 30) * (1 - paperPeek) + 168 * paperPeek;
      out.bump = 96 + sheen * 110 + gr * 28;
      out.rough = 74 + (1.0 - sheen) * 92 + paperPeek * 60;
      out.useMetal = true;
      out.metal = 78 + sheen * 64;
    });
  }

  // -------------------------------------------------------------------------
  // 補助：夕暮れ〜放課後のグラデーション空テクスチャ (512×512) ＆ 接触影AOテクスチャ (512×512)
  // -------------------------------------------------------------------------
  function generateSkyGradientTexture(THREE) {
    var c = makeCanvas(512, 512);
    var ctx = c.getContext('2d');
    var grad = ctx.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0.0, '#1D3E68');
    grad.addColorStop(0.38, '#4E82B8');
    grad.addColorStop(0.70, '#C9956B');
    grad.addColorStop(0.88, '#DF9F61');
    grad.addColorStop(1.0, '#8E6A4E');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
    return wrapCanvasTexture(THREE, c, true, 1, 1);
  }

  function generateContactAOTexture(THREE, shapeType) {
    var c = makeCanvas(512, 512);
    var ctx = c.getContext('2d');
    var img = ctx.createImageData(512, 512);
    var d = img.data;
    for (var y = 0; y < 512; y++) {
      var ny = (y / 511.0) * 2.0 - 1.0;
      for (var x = 0; x < 512; x++) {
        var nx = (x / 511.0) * 2.0 - 1.0;
        var dist;
        if (shapeType === 'rect') {
          var qx = Math.max(0, Math.abs(nx) - 0.56) / 0.44;
          var qy = Math.max(0, Math.abs(ny) - 0.56) / 0.44;
          dist = Math.sqrt(qx * qx + qy * qy);
        } else {
          dist = Math.sqrt(nx * nx + ny * ny);
        }
        var alpha = Math.max(0, 1.0 - dist);
        alpha = Math.pow(alpha, 2.1);
        var idx = (y * 512 + x) << 2;
        d[idx] = 24;
        d[idx + 1] = 16;
        d[idx + 2] = 10;
        d[idx + 3] = clampByte(alpha * 195);
      }
    }
    ctx.putImageData(img, 0, 0);
    var tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  function createAllMaterialSets(THREE) {
    var floorMaps = generateFloorStoneTextures(THREE);
    var deskWoodMaps = generateWoodGrainTextures(THREE, 1024, 1024, {
      darkR: 68, darkG: 37, darkB: 16,
      lightR: 144, lightG: 88, lightB: 43,
      planks: 4, baseRough: 112
    });
    var cedarMaps = generateWoodGrainTextures(THREE, 512, 512, {
      darkR: 176, darkG: 126, darkB: 82,
      lightR: 224, lightG: 181, lightB: 132,
      planks: 1, baseRough: 168
    });
    var playerBarrelMaps = generateWoodGrainTextures(THREE, 512, 512, {
      darkR: 24, darkG: 78, darkB: 48,
      lightR: 46, lightG: 124, lightB: 78,
      planks: 1, baseRough: 92
    });
    var foeBarrelMaps = generateWoodGrainTextures(THREE, 512, 512, {
      darkR: 108, darkG: 26, darkB: 24,
      lightR: 168, lightG: 48, lightB: 38,
      planks: 1, baseRough: 94
    });
    var paperMaps = generateNotebookPaperTextures(THREE);
    var brickMaps = generateBrickWallTextures(THREE);
    var grassMaps = generateGrassFoliageTextures(THREE);
    var coverClothMaps = generateWovenClothTextures(THREE, { r: 28, g: 72, b: 76 });
    var pouchClothMaps = generateWovenClothTextures(THREE, { r: 38, g: 58, b: 96 });
    var sleeveClothMaps = generateWovenClothTextures(THREE, { r: 44, g: 92, b: 138 });
    var foeSleeveClothMaps = generateWovenClothTextures(THREE, { r: 126, g: 38, b: 36 });
    var silverMetalMaps = generateBrushedMetalTextures(THREE, { r: 204, g: 206, b: 210 });
    var brassMetalMaps = generateBrushedMetalTextures(THREE, { r: 208, g: 172, b: 102 });
    var waterMaps = generateWaterRippleTextures(THREE);
    var rubberMaps = generateVulcanizedRubberTextures(THREE, 0.22);
    var darkCrumbRubberMaps = generateVulcanizedRubberTextures(THREE, 0.55);
    var playerGraphiteMaps = generateGraphiteLeadTextures(THREE, { r: 34, g: 44, b: 56 });
    var foeGraphiteMaps = generateGraphiteLeadTextures(THREE, { r: 64, g: 32, b: 34 });
    var blackoutGraphiteMaps = generateGraphiteLeadTextures(THREE, { r: 22, g: 23, b: 27 });

    var aoRoundTex = generateContactAOTexture(THREE, 'round');
    var aoRectTex = generateContactAOTexture(THREE, 'rect');
    var skyTex = generateSkyGradientTexture(THREE);

    var materials = {
      floorStone: new THREE.MeshStandardMaterial({
        map: floorMaps.map, bumpMap: floorMaps.bumpMap, bumpScale: 0.03,
        roughnessMap: floorMaps.roughnessMap, roughness: 0.82, metalness: 0.04
      }),
      deskWood: new THREE.MeshStandardMaterial({
        map: deskWoodMaps.map, bumpMap: deskWoodMaps.bumpMap, bumpScale: 0.012,
        roughnessMap: deskWoodMaps.roughnessMap, roughness: 0.64, metalness: 0.03
      }),
      cedarCone: new THREE.MeshStandardMaterial({
        map: cedarMaps.map, bumpMap: cedarMaps.bumpMap, bumpScale: 0.018,
        roughnessMap: cedarMaps.roughnessMap, roughness: 0.78, metalness: 0.0
      }),
      playerPencilBody: new THREE.MeshStandardMaterial({
        map: playerBarrelMaps.map, bumpMap: playerBarrelMaps.bumpMap, bumpScale: 0.012,
        roughnessMap: playerBarrelMaps.roughnessMap, roughness: 0.38, metalness: 0.06
      }),
      foePencilBody: new THREE.MeshStandardMaterial({
        map: foeBarrelMaps.map, bumpMap: foeBarrelMaps.bumpMap, bumpScale: 0.012,
        roughnessMap: foeBarrelMaps.roughnessMap, roughness: 0.38, metalness: 0.06
      }),
      notebookPaper: new THREE.MeshStandardMaterial({
        map: paperMaps.map, bumpMap: paperMaps.bumpMap, bumpScale: 0.016,
        roughnessMap: paperMaps.roughnessMap, roughness: 0.88, metalness: 0.0
      }),
      brickWall: new THREE.MeshStandardMaterial({
        map: brickMaps.map, bumpMap: brickMaps.bumpMap, bumpScale: 0.06,
        roughnessMap: brickMaps.roughnessMap, roughness: 0.86, metalness: 0.02
      }),
      courtyardGrass: new THREE.MeshStandardMaterial({
        map: grassMaps.map, bumpMap: grassMaps.bumpMap, bumpScale: 0.08,
        roughnessMap: grassMaps.roughnessMap, roughness: 0.90, metalness: 0.0
      }),
      notebookCoverCloth: new THREE.MeshStandardMaterial({
        map: coverClothMaps.map, bumpMap: coverClothMaps.bumpMap, bumpScale: 0.022,
        roughnessMap: coverClothMaps.roughnessMap, roughness: 0.86, metalness: 0.02
      }),
      penPouchCloth: new THREE.MeshStandardMaterial({
        map: pouchClothMaps.map, bumpMap: pouchClothMaps.bumpMap, bumpScale: 0.028,
        roughnessMap: pouchClothMaps.roughnessMap, roughness: 0.90, metalness: 0.0
      }),
      playerEraserSleeve: new THREE.MeshStandardMaterial({
        map: sleeveClothMaps.map, bumpMap: sleeveClothMaps.bumpMap, bumpScale: 0.016,
        roughnessMap: sleeveClothMaps.roughnessMap, roughness: 0.72, metalness: 0.02
      }),
      foeEraserSleeve: new THREE.MeshStandardMaterial({
        map: foeSleeveClothMaps.map, bumpMap: foeSleeveClothMaps.bumpMap, bumpScale: 0.016,
        roughnessMap: foeSleeveClothMaps.roughnessMap, roughness: 0.72, metalness: 0.02
      }),
      spiralSilverMetal: new THREE.MeshStandardMaterial({
        map: silverMetalMaps.map, bumpMap: silverMetalMaps.bumpMap, bumpScale: 0.01,
        roughnessMap: silverMetalMaps.roughnessMap, metalnessMap: silverMetalMaps.metalnessMap,
        roughness: 0.28, metalness: 0.88
      }),
      ferruleBrassMetal: new THREE.MeshStandardMaterial({
        map: brassMetalMaps.map, bumpMap: brassMetalMaps.bumpMap, bumpScale: 0.012,
        roughnessMap: brassMetalMaps.roughnessMap, metalnessMap: brassMetalMaps.metalnessMap,
        roughness: 0.26, metalness: 0.86
      }),
      rinseWater: new THREE.MeshStandardMaterial({
        map: waterMaps.map, bumpMap: waterMaps.bumpMap, bumpScale: 0.032,
        roughnessMap: waterMaps.roughnessMap, roughness: 0.09, metalness: 0.14,
        transparent: true, opacity: 0.86
      }),
      eraserRubber: new THREE.MeshStandardMaterial({
        map: rubberMaps.map, bumpMap: rubberMaps.bumpMap, bumpScale: 0.02,
        roughnessMap: rubberMaps.roughnessMap, roughness: 0.78, metalness: 0.0
      }),
      eraserCrumbRubber: new THREE.MeshStandardMaterial({
        map: darkCrumbRubberMaps.map, bumpMap: darkCrumbRubberMaps.bumpMap, bumpScale: 0.024,
        roughnessMap: darkCrumbRubberMaps.roughnessMap, roughness: 0.82, metalness: 0.0
      }),
      playerGraphite: new THREE.MeshStandardMaterial({
        map: playerGraphiteMaps.map, bumpMap: playerGraphiteMaps.bumpMap, bumpScale: 0.022,
        roughnessMap: playerGraphiteMaps.roughnessMap, metalnessMap: playerGraphiteMaps.metalnessMap,
        roughness: 0.40, metalness: 0.34
      }),
      foeGraphite: new THREE.MeshStandardMaterial({
        map: foeGraphiteMaps.map, bumpMap: foeGraphiteMaps.bumpMap, bumpScale: 0.022,
        roughnessMap: foeGraphiteMaps.roughnessMap, metalnessMap: foeGraphiteMaps.metalnessMap,
        roughness: 0.42, metalness: 0.30
      }),
      blackoutGraphite: new THREE.MeshStandardMaterial({
        map: blackoutGraphiteMaps.map, bumpMap: blackoutGraphiteMaps.bumpMap, bumpScale: 0.032,
        roughnessMap: blackoutGraphiteMaps.roughnessMap, metalnessMap: blackoutGraphiteMaps.metalnessMap,
        roughness: 0.30, metalness: 0.44
      }),
      skyDome: new THREE.MeshBasicMaterial({
        map: skyTex, side: THREE.BackSide, fog: false
      }),
      contactAORound: new THREE.MeshBasicMaterial({
        map: aoRoundTex, transparent: true, depthWrite: false, opacity: 0.76, polygonOffset: true, polygonOffsetFactor: -1
      }),
      contactAORect: new THREE.MeshBasicMaterial({
        map: aoRectTex, transparent: true, depthWrite: false, opacity: 0.78, polygonOffset: true, polygonOffsetFactor: -1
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
    generateBrickWallTextures: generateBrickWallTextures,
    generateGrassFoliageTextures: generateGrassFoliageTextures,
    generateWovenClothTextures: generateWovenClothTextures,
    generateBrushedMetalTextures: generateBrushedMetalTextures,
    generateWaterRippleTextures: generateWaterRippleTextures,
    generateVulcanizedRubberTextures: generateVulcanizedRubberTextures,
    generateGraphiteLeadTextures: generateGraphiteLeadTextures,
    generateSkyGradientTexture: generateSkyGradientTexture,
    generateContactAOTexture: generateContactAOTexture,
    createAllMaterialSets: createAllMaterialSets
  };
});
