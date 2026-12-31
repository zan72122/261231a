/**
 * textures.js
 * 実行時プロシージャルテクスチャ生成（8種の素材テクスチャ群＋空グラデーション＋接触影AO）と
 * 全マテリアル一元管理ライブラリ。
 * 地面は 1024×1024、その他全素材は 512×512 で生成し、map / bumpMap / roughnessMap 等を付与する。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.AmidaTextures = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function hash2i(ix, iy, seed) {
    var h = Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }

  function smoothstep(t) {
    return t * t * (3 - 2 * t);
  }

  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function clampByte(v) {
    var n = Math.round(v);
    return n < 0 ? 0 : n > 255 ? 255 : n;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  // シームレス周期 2D バリューノイズ
  function periodicNoise2D(u, v, periodX, periodY, seed) {
    var x = u * periodX;
    var y = v * periodY;
    var ix = Math.floor(x);
    var iy = Math.floor(y);
    var fx = smoothstep(x - ix);
    var fy = smoothstep(y - iy);

    var x0 = ((ix % periodX) + periodX) % periodX;
    var x1 = (x0 + 1) % periodX;
    var y0 = ((iy % periodY) + periodY) % periodY;
    var y1 = (y0 + 1) % periodY;

    var n00 = hash2i(x0, y0, seed);
    var n10 = hash2i(x1, y0, seed);
    var n01 = hash2i(x0, y1, seed);
    var n11 = hash2i(x1, y1, seed);

    return lerp(lerp(n00, n10, fx), lerp(n01, n11, fx), fy);
  }

  function periodicFbm(u, v, basePeriod, octaves, seed) {
    var sum = 0;
    var amp = 0.5;
    var norm = 0;
    var p = basePeriod;
    for (var o = 0; o < octaves; o++) {
      sum += amp * periodicNoise2D(u, v, p, p, seed + o * 97);
      norm += amp;
      amp *= 0.5;
      p *= 2;
    }
    return sum / (norm || 1);
  }

  // シームレス Voronoi セル距離（石畳・石材・水面コースティクス用）
  function periodicVoronoi(u, v, cells, seed) {
    var x = u * cells;
    var y = v * cells;
    var ix = Math.floor(x);
    var iy = Math.floor(y);
    var d1 = 99;
    var d2 = 99;
    var cellHash = 0;

    for (var dy = -1; dy <= 1; dy++) {
      for (var dx = -1; dx <= 1; dx++) {
        var cx = ix + dx;
        var cy = iy + dy;
        var wx = ((cx % cells) + cells) % cells;
        var wy = ((cy % cells) + cells) % cells;
        var px = cx + 0.18 + 0.64 * hash2i(wx, wy, seed);
        var py = cy + 0.18 + 0.64 * hash2i(wx, wy, seed + 311);
        var dist = Math.hypot(x - px, y - py);
        if (dist < d1) {
          d2 = d1;
          d1 = dist;
          cellHash = hash2i(wx, wy, seed + 733);
        } else if (dist < d2) {
          d2 = dist;
        }
      }
    }
    return { d1: d1, d2: d2, edge: d2 - d1, id: cellHash };
  }

  function makeCanvasPair(sizeW, sizeH) {
    var c = document.createElement('canvas');
    c.width = sizeW;
    c.height = sizeH;
    var ctx = c.getContext('2d');
    var img = ctx.createImageData(sizeW, sizeH);
    return { canvas: c, ctx: ctx, img: img, data: img.data };
  }

  function finalizeTexture(THREE, canvasObj, isColor, repeatX, repeatY) {
    canvasObj.ctx.putImageData(canvasObj.img, 0, 0);
    var tex = new THREE.CanvasTexture(canvasObj.canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX || 1, repeatY || 1);
    if (isColor && 'sRGBEncoding' in THREE) {
      tex.encoding = THREE.sRGBEncoding;
    }
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 1. 地面テクスチャ（1024×1024）：庭園の苔芝・湿った土・石畳の複合テクスチャ
   */
  function generateGroundGrassCobbleTexture(THREE, size) {
    var s = size || 1024;
    var colBuf = makeCanvasPair(s, s);
    var bmpBuf = makeCanvasPair(s, s);
    var rghBuf = makeCanvasPair(s, s);

    for (var y = 0; y < s; y++) {
      var v = y / s;
      for (var x = 0; x < s; x++) {
        var u = x / s;
        var idx = (y * s + x) * 4;

        var vor = periodicVoronoi(u, v, 10, 101);
        var macro = periodicFbm(u, v, 4, 4, 211);
        var micro = periodicNoise2D(u, v, 48, 48, 307);

        // 石畳と苔草のブレンド
        var isStone = vor.edge > 0.13 && macro > 0.56 ? 1 : 0;
        var r, g, b, bump, rough;

        if (isStone) {
          var stoneShade = 0.72 + 0.28 * vor.id + (micro - 0.5) * 0.16;
          var edgeBevel = clamp01((vor.edge - 0.13) * 5.0);
          r = clampByte(116 * stoneShade * (0.75 + 0.25 * edgeBevel));
          g = clampByte(112 * stoneShade * (0.76 + 0.24 * edgeBevel));
          b = clampByte(102 * stoneShade * (0.75 + 0.25 * edgeBevel));
          bump = clampByte(135 + 95 * edgeBevel + (micro - 0.5) * 35);
          rough = clampByte(165 - 35 * edgeBevel + micro * 25);
        } else {
          var mossMix = clamp01(macro * 1.25 + (micro - 0.5) * 0.35);
          var soilPatch = clamp01((0.44 - macro) * 2.6);
          var grR = lerp(42, 74, mossMix);
          var grG = lerp(84, 128, mossMix);
          var grB = lerp(40, 56, mossMix);
          r = clampByte(lerp(grR, 78, soilPatch));
          g = clampByte(lerp(grG, 62, soilPatch));
          b = clampByte(lerp(grB, 44, soilPatch));
          bump = clampByte(75 + mossMix * 55 + micro * 45 - soilPatch * 25);
          rough = clampByte(205 + micro * 35 - soilPatch * 20);
        }

        colBuf.data[idx] = r;
        colBuf.data[idx + 1] = g;
        colBuf.data[idx + 2] = b;
        colBuf.data[idx + 3] = 255;

        bmpBuf.data[idx] = bmpBuf.data[idx + 1] = bmpBuf.data[idx + 2] = bump;
        bmpBuf.data[idx + 3] = 255;

        rghBuf.data[idx] = rghBuf.data[idx + 1] = rghBuf.data[idx + 2] = rough;
        rghBuf.data[idx + 3] = 255;
      }
    }

    return {
      map: finalizeTexture(THREE, colBuf, true, 6, 6),
      bumpMap: finalizeTexture(THREE, bmpBuf, false, 6, 6),
      roughnessMap: finalizeTexture(THREE, rghBuf, false, 6, 6)
    };
  }

  /**
   * 2. ウォルナット木目テクスチャ（512×512）：盤面土台・飾り棚・織物木枠・固定横木
   */
  function generateWalnutTimberTexture(THREE, size) {
    var s = size || 512;
    var colBuf = makeCanvasPair(s, s);
    var bmpBuf = makeCanvasPair(s, s);
    var rghBuf = makeCanvasPair(s, s);

    for (var y = 0; y < s; y++) {
      var v = y / s;
      for (var x = 0; x < s; x++) {
        var u = x / s;
        var idx = (y * s + x) * 4;

        var warp = periodicFbm(u, v, 4, 3, 401) * 0.22;
        var ring = Math.sin((u * 11.0 + warp * 9.0) * Math.PI * 2) * 0.5 + 0.5;
        var fiber = periodicNoise2D(u, v, 48, 8, 419);
        var pore = periodicNoise2D(u, v, 64, 16, 433);
        var plankLine = Math.abs(((u * 4) % 1) - 0.5) > 0.485 ? 0.45 : 1.0;

        var grain = clamp01(ring * 0.62 + fiber * 0.28 + (pore - 0.5) * 0.2);
        var r = clampByte(lerp(74, 138, grain) * plankLine);
        var g = clampByte(lerp(44, 86, grain) * plankLine);
        var b = clampByte(lerp(25, 50, grain) * plankLine);

        var bump = clampByte((90 + grain * 90 + fiber * 40) * plankLine);
        var rough = clampByte(130 + (1 - grain) * 65 + pore * 25);

        colBuf.data[idx] = r;
        colBuf.data[idx + 1] = g;
        colBuf.data[idx + 2] = b;
        colBuf.data[idx + 3] = 255;

        bmpBuf.data[idx] = bmpBuf.data[idx + 1] = bmpBuf.data[idx + 2] = bump;
        bmpBuf.data[idx + 3] = 255;

        rghBuf.data[idx] = rghBuf.data[idx + 1] = rghBuf.data[idx + 2] = rough;
        rghBuf.data[idx + 3] = 255;
      }
    }

    return {
      map: finalizeTexture(THREE, colBuf, true, 2, 2),
      bumpMap: finalizeTexture(THREE, bmpBuf, false, 2, 2),
      roughnessMap: finalizeTexture(THREE, rghBuf, false, 2, 2)
    };
  }

  /**
   * 3. 檜・竹節木目テクスチャ（512×512）：あみだ縦線レール・描き足し短横線・木製コマ用
   */
  function generateHinokiBambooTexture(THREE, size) {
    var s = size || 512;
    var colBuf = makeCanvasPair(s, s);
    var bmpBuf = makeCanvasPair(s, s);
    var rghBuf = makeCanvasPair(s, s);

    for (var y = 0; y < s; y++) {
      var v = y / s;
      var nodeDist = Math.min(Math.abs(v - 0.25), Math.abs(v - 0.75));
      var bambooNode = Math.exp(-Math.pow(Math.max(0, nodeDist) * 34, 2));
      for (var x = 0; x < s; x++) {
        var u = x / s;
        var idx = (y * s + x) * 4;

        var fineStreak = periodicNoise2D(u, v, 64, 6, 509);
        var ring = Math.sin((u * 18 + periodicFbm(u, v, 4, 2, 521) * 2.4) * Math.PI * 2) * 0.5 + 0.5;
        var tone = clamp01(0.45 + fineStreak * 0.35 + ring * 0.2 - bambooNode * 0.22);

        var r = clampByte(lerp(168, 232, tone));
        var g = clampByte(lerp(118, 178, tone));
        var b = clampByte(lerp(66, 112, tone));

        var bump = clampByte(115 + fineStreak * 55 + bambooNode * 75);
        var rough = clampByte(118 + (1 - fineStreak) * 52 + bambooNode * 30);

        colBuf.data[idx] = r;
        colBuf.data[idx + 1] = g;
        colBuf.data[idx + 2] = b;
        colBuf.data[idx + 3] = 255;

        bmpBuf.data[idx] = bmpBuf.data[idx + 1] = bmpBuf.data[idx + 2] = bump;
        bmpBuf.data[idx + 3] = 255;

        rghBuf.data[idx] = rghBuf.data[idx + 1] = rghBuf.data[idx + 2] = rough;
        rghBuf.data[idx + 3] = 255;
      }
    }

    return {
      map: finalizeTexture(THREE, colBuf, true, 1, 3),
      bumpMap: finalizeTexture(THREE, bmpBuf, false, 1, 3),
      roughnessMap: finalizeTexture(THREE, rghBuf, false, 1, 3)
    };
  }

  /**
   * 4. 彫り石・レンガ石材テクスチャ（512×512）：水路護岸・ゴール台座・灯籠石柱・ガラクタ石ころ
   */
  function generateCarvedStoneBrickTexture(THREE, size) {
    var s = size || 512;
    var colBuf = makeCanvasPair(s, s);
    var bmpBuf = makeCanvasPair(s, s);
    var rghBuf = makeCanvasPair(s, s);

    for (var y = 0; y < s; y++) {
      var v = y / s;
      var row = Math.floor(v * 6);
      var rowFrac = (v * 6) % 1;
      for (var x = 0; x < s; x++) {
        var u = x / s;
        var idx = (y * s + x) * 4;

        var uShift = (u + (row % 2) * 0.5) % 1;
        var colIdx = Math.floor(uShift * 3);
        var colFrac = (uShift * 3) % 1;

        var wobble = (periodicFbm(u, v, 8, 3, 601) - 0.5) * 0.05;
        var mortarH = Math.min(rowFrac, 1 - rowFrac) + wobble;
        var mortarV = Math.min(colFrac, 1 - colFrac) + wobble;
        var mortarMask = clamp01(Math.min(mortarH * 14, mortarV * 10));

        var blockHash = hash2i(colIdx, row, 613);
        var speckle = periodicFbm(u, v, 16, 3, 631);
        var pit = periodicNoise2D(u, v, 64, 64, 647);

        var baseVal = lerp(74, 152, clamp01(0.35 + blockHash * 0.32 + speckle * 0.38));
        var shade = lerp(52, baseVal, mortarMask);

        colBuf.data[idx] = clampByte(shade * 1.03 + (pit - 0.5) * 18);
        colBuf.data[idx + 1] = clampByte(shade * 0.99 + (pit - 0.5) * 16);
        colBuf.data[idx + 2] = clampByte(shade * 0.94 + (pit - 0.5) * 16);
        colBuf.data[idx + 3] = 255;

        var bump = clampByte(40 + mortarMask * 145 + pit * 45);
        var rough = clampByte(225 - mortarMask * 45 + (1 - pit) * 28);

        bmpBuf.data[idx] = bmpBuf.data[idx + 1] = bmpBuf.data[idx + 2] = bump;
        bmpBuf.data[idx + 3] = 255;

        rghBuf.data[idx] = rghBuf.data[idx + 1] = rghBuf.data[idx + 2] = rough;
        rghBuf.data[idx + 3] = 255;
      }
    }

    return {
      map: finalizeTexture(THREE, colBuf, true, 2, 2),
      bumpMap: finalizeTexture(THREE, bmpBuf, false, 2, 2),
      roughnessMap: finalizeTexture(THREE, rghBuf, false, 2, 2)
    };
  }

  /**
   * 5. 綾織り布・和紙繊維テクスチャ（512×512）：タペストリー背景布・クッション皿・太鼓張り地・和紙
   */
  function generateWovenFabricTexture(THREE, size) {
    var s = size || 512;
    var colBuf = makeCanvasPair(s, s);
    var bmpBuf = makeCanvasPair(s, s);
    var rghBuf = makeCanvasPair(s, s);

    for (var y = 0; y < s; y++) {
      var v = y / s;
      for (var x = 0; x < s; x++) {
        var u = x / s;
        var idx = (y * s + x) * 4;

        var warpThread = Math.sin(u * 96 * Math.PI * 2) * 0.5 + 0.5;
        var weftThread = Math.sin(v * 96 * Math.PI * 2) * 0.5 + 0.5;
        var checker = ((Math.floor(u * 96) + Math.floor(v * 96)) % 2) === 0;
        var weave = checker ? warpThread * 0.75 + 0.25 : weftThread * 0.75 + 0.25;
        var slub = periodicFbm(u, v, 12, 3, 701);

        var lum = clamp01(0.52 + weave * 0.32 + (slub - 0.5) * 0.24);
        var val = clampByte(lum * 235);

        colBuf.data[idx] = val;
        colBuf.data[idx + 1] = clampByte(val * 0.98);
        colBuf.data[idx + 2] = clampByte(val * 0.95);
        colBuf.data[idx + 3] = 255;

        var bump = clampByte(80 + weave * 125 + slub * 35);
        var rough = clampByte(195 + (1 - weave) * 45);

        bmpBuf.data[idx] = bmpBuf.data[idx + 1] = bmpBuf.data[idx + 2] = bump;
        bmpBuf.data[idx + 3] = 255;

        rghBuf.data[idx] = rghBuf.data[idx + 1] = rghBuf.data[idx + 2] = rough;
        rghBuf.data[idx + 3] = 255;
      }
    }

    return {
      map: finalizeTexture(THREE, colBuf, true, 2, 2),
      bumpMap: finalizeTexture(THREE, bmpBuf, false, 2, 2),
      roughnessMap: finalizeTexture(THREE, rghBuf, false, 2, 2)
    };
  }

  /**
   * 6. 鎚目＆ヘアライン金属テクスチャ（512×512）：王冠・真鍮ピン・音響ベル・空き缶ガラクタ
   */
  function generateHammeredMetalTexture(THREE, size) {
    var s = size || 512;
    var colBuf = makeCanvasPair(s, s);
    var bmpBuf = makeCanvasPair(s, s);
    var rghBuf = makeCanvasPair(s, s);

    for (var y = 0; y < s; y++) {
      var v = y / s;
      var brush = periodicNoise2D(0.37, v, 4, 128, 809);
      for (var x = 0; x < s; x++) {
        var u = x / s;
        var idx = (y * s + x) * 4;

        var dimple = periodicVoronoi(u, v, 14, 821);
        var hammer = clamp01(1.0 - dimple.d1 * 1.15);
        var fineBrush = periodicNoise2D(u, v, 8, 96, 839);
        var patina = periodicFbm(u, v, 6, 3, 853);

        var sheen = clamp01(0.62 + hammer * 0.22 + (fineBrush - 0.5) * 0.18 + (brush - 0.5) * 0.1);
        var cVal = clampByte(sheen * 242);

        colBuf.data[idx] = cVal;
        colBuf.data[idx + 1] = clampByte(cVal * 0.97);
        colBuf.data[idx + 2] = clampByte(cVal * 0.92);
        colBuf.data[idx + 3] = 255;

        var bump = clampByte(105 + hammer * 95 + fineBrush * 35);
        var rough = clampByte(58 + (1 - hammer) * 55 + patina * 45);

        bmpBuf.data[idx] = bmpBuf.data[idx + 1] = bmpBuf.data[idx + 2] = bump;
        bmpBuf.data[idx + 3] = 255;

        rghBuf.data[idx] = rghBuf.data[idx + 1] = rghBuf.data[idx + 2] = rough;
        rghBuf.data[idx + 3] = 255;
      }
    }

    return {
      map: finalizeTexture(THREE, colBuf, true, 2, 2),
      bumpMap: finalizeTexture(THREE, bmpBuf, false, 2, 2),
      roughnessMap: finalizeTexture(THREE, rghBuf, false, 2, 2)
    };
  }

  /**
   * 7. 水路水面コースティクス＆さざ波テクスチャ（512×512）：流れる水路用（実行時にUVスクロール）
   */
  function generateCanalWaterTexture(THREE, size) {
    var s = size || 512;
    var colBuf = makeCanvasPair(s, s);
    var bmpBuf = makeCanvasPair(s, s);
    var rghBuf = makeCanvasPair(s, s);

    for (var y = 0; y < s; y++) {
      var v = y / s;
      for (var x = 0; x < s; x++) {
        var u = x / s;
        var idx = (y * s + x) * 4;

        var warpU = u + (periodicFbm(u, v, 4, 2, 907) - 0.5) * 0.08;
        var warpV = v + (periodicFbm(u, v, 4, 2, 919) - 0.5) * 0.08;
        var vor = periodicVoronoi(((warpU % 1) + 1) % 1, ((warpV % 1) + 1) % 1, 9, 937);
        var caustic = Math.pow(Math.max(0, 1.0 - vor.edge * 2.4), 2.4);
        var ripple = Math.sin((u * 6 + v * 14 + caustic * 0.5) * Math.PI * 2) * 0.5 + 0.5;

        var r = clampByte(lerp(18, 96, caustic * 0.85 + ripple * 0.12));
        var g = clampByte(lerp(88, 184, caustic * 0.78 + ripple * 0.18));
        var b = clampByte(lerp(108, 204, caustic * 0.75 + ripple * 0.2));

        var bump = clampByte(95 + ripple * 85 + caustic * 65);
        var rough = clampByte(28 + (1 - caustic) * 38);

        colBuf.data[idx] = r;
        colBuf.data[idx + 1] = g;
        colBuf.data[idx + 2] = b;
        colBuf.data[idx + 3] = 255;

        bmpBuf.data[idx] = bmpBuf.data[idx + 1] = bmpBuf.data[idx + 2] = bump;
        bmpBuf.data[idx + 3] = 255;

        rghBuf.data[idx] = rghBuf.data[idx + 1] = rghBuf.data[idx + 2] = rough;
        rghBuf.data[idx + 3] = 255;
      }
    }

    return {
      map: finalizeTexture(THREE, colBuf, true, 2, 5),
      bumpMap: finalizeTexture(THREE, bmpBuf, false, 2, 5),
      roughnessMap: finalizeTexture(THREE, rghBuf, false, 2, 5)
    };
  }

  /**
   * 8. 漆器・陶磁釉薬・果皮テクスチャ（512×512）：主人公玉・トゲ玉・宝石・果物・朱塗アーチ橋用
   */
  function generateGlazedLacquerTexture(THREE, size) {
    var s = size || 512;
    var colBuf = makeCanvasPair(s, s);
    var bmpBuf = makeCanvasPair(s, s);
    var rghBuf = makeCanvasPair(s, s);

    for (var y = 0; y < s; y++) {
      var v = y / s;
      for (var x = 0; x < s; x++) {
        var u = x / s;
        var idx = (y * s + x) * 4;

        var mottle = periodicFbm(u, v, 6, 4, 1009);
        var speckle = periodicNoise2D(u, v, 48, 48, 1021);
        var crackleVor = periodicVoronoi(u, v, 12, 1033);
        var crackle = crackleVor.edge < 0.035 ? 0.88 : 1.0;

        var glossShade = clamp01((0.72 + mottle * 0.24 + (speckle > 0.82 ? 0.1 : 0)) * crackle);
        var cVal = clampByte(glossShade * 246);

        colBuf.data[idx] = cVal;
        colBuf.data[idx + 1] = clampByte(cVal * 0.98);
        colBuf.data[idx + 2] = clampByte(cVal * 0.96);
        colBuf.data[idx + 3] = 255;

        var bump = clampByte(128 + (mottle - 0.5) * 48 - (1 - crackle) * 70 + (speckle - 0.5) * 20);
        var rough = clampByte(36 + (1 - mottle) * 38 + (1 - crackle) * 65);

        bmpBuf.data[idx] = bmpBuf.data[idx + 1] = bmpBuf.data[idx + 2] = bump;
        bmpBuf.data[idx + 3] = 255;

        rghBuf.data[idx] = rghBuf.data[idx + 1] = rghBuf.data[idx + 2] = rough;
        rghBuf.data[idx + 3] = 255;
      }
    }

    return {
      map: finalizeTexture(THREE, colBuf, true, 1, 1),
      bumpMap: finalizeTexture(THREE, bmpBuf, false, 1, 1),
      roughnessMap: finalizeTexture(THREE, rghBuf, false, 1, 1)
    };
  }

  /**
   * 空の夕映え〜群青グラデーションテクスチャ（1024×512）
   */
  function generateSkyGradientTexture(THREE) {
    var w = 1024;
    var h = 512;
    var buf = makeCanvasPair(w, h);

    for (var y = 0; y < h; y++) {
      var v = y / (h - 1); // 0 = 天頂, 1 = 地平・下部
      for (var x = 0; x < w; x++) {
        var u = x / w;
        var idx = (y * w + x) * 4;

        var cloud = periodicFbm(u, v, 6, 4, 1103);
        var cloudMask = clamp01((cloud - 0.52) * 2.4) * Math.exp(-Math.pow((v - 0.44) * 4.2, 2));

        var r, g, b;
        if (v < 0.36) {
          var t1 = v / 0.36;
          r = lerp(24, 58, t1);
          g = lerp(46, 98, t1);
          b = lerp(92, 148, t1);
        } else if (v < 0.56) {
          var t2 = (v - 0.36) / 0.2;
          r = lerp(58, 206, t2);
          g = lerp(98, 134, t2);
          b = lerp(148, 102, t2);
        } else {
          var t3 = Math.min(1, (v - 0.56) / 0.44);
          r = lerp(206, 152, t3);
          g = lerp(134, 96, t3);
          b = lerp(102, 74, t3);
        }

        r = lerp(r, 232, cloudMask * 0.45);
        g = lerp(g, 178, cloudMask * 0.42);
        b = lerp(b, 146, cloudMask * 0.38);

        buf.data[idx] = clampByte(r);
        buf.data[idx + 1] = clampByte(g);
        buf.data[idx + 2] = clampByte(b);
        buf.data[idx + 3] = 255;
      }
    }

    buf.ctx.putImageData(buf.img, 0, 0);
    var tex = new THREE.CanvasTexture(buf.canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    if ('sRGBEncoding' in THREE) {
      tex.encoding = THREE.sRGBEncoding;
    }
    tex.needsUpdate = true;
    return { map: tex };
  }

  /**
   * 接地部の接触影（AO相当の暗がり）テクスチャ（512×512）
   */
  function generateContactAOTexture(THREE) {
    var s = 512;
    var colBuf = makeCanvasPair(s, s);
    var alpBuf = makeCanvasPair(s, s);

    for (var y = 0; y < s; y++) {
      var dy = (y / (s - 1)) * 2 - 1;
      for (var x = 0; x < s; x++) {
        var dx = (x / (s - 1)) * 2 - 1;
        var idx = (y * s + x) * 4;
        var r = Math.hypot(dx, dy);
        var grain = periodicNoise2D(x / s, y / s, 16, 16, 1201) * 0.06;
        var falloff = Math.pow(Math.max(0, 1 - r + grain), 2.1);
        var alpha = r >= 1.0 ? 0 : clampByte(falloff * 188);

        colBuf.data[idx] = 20;
        colBuf.data[idx + 1] = 14;
        colBuf.data[idx + 2] = 10;
        colBuf.data[idx + 3] = 255;

        alpBuf.data[idx] = alpBuf.data[idx + 1] = alpBuf.data[idx + 2] = alpha;
        alpBuf.data[idx + 3] = 255;
      }
    }

    colBuf.ctx.putImageData(colBuf.img, 0, 0);
    alpBuf.ctx.putImageData(alpBuf.img, 0, 0);

    var mapTex = new THREE.CanvasTexture(colBuf.canvas);
    var alphaTex = new THREE.CanvasTexture(alpBuf.canvas);
    if ('sRGBEncoding' in THREE) {
      mapTex.encoding = THREE.sRGBEncoding;
    }
    return { map: mapTex, alphaMap: alphaTex };
  }

  /**
   * 全マテリアルを生成・登録して返す（単色マテリアル禁止・全素材プロシージャルマップ付与）
   */
  function createMaterialLibrary(THREE) {
    var groundTex = generateGroundGrassCobbleTexture(THREE, 1024);
    var walnutTex = generateWalnutTimberTexture(THREE, 512);
    var hinokiTex = generateHinokiBambooTexture(THREE, 512);
    var stoneTex = generateCarvedStoneBrickTexture(THREE, 512);
    var fabricTex = generateWovenFabricTexture(THREE, 512);
    var metalTex = generateHammeredMetalTexture(THREE, 512);
    var waterTex = generateCanalWaterTexture(THREE, 512);
    var glazeTex = generateGlazedLacquerTexture(THREE, 512);
    var skyTex = generateSkyGradientTexture(THREE);
    var aoTex = generateContactAOTexture(THREE);

    var mats = {
      groundGrassCobbleMat: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: groundTex.map,
        bumpMap: groundTex.bumpMap,
        bumpScale: 0.08,
        roughnessMap: groundTex.roughnessMap,
        roughness: 0.9,
        metalness: 0.02
      }),
      canalStoneWallMat: new THREE.MeshStandardMaterial({
        color: 0xb9aea0,
        map: stoneTex.map,
        bumpMap: stoneTex.bumpMap,
        bumpScale: 0.07,
        roughnessMap: stoneTex.roughnessMap,
        roughness: 0.84,
        metalness: 0.04
      }),
      canalWaterMat: new THREE.MeshStandardMaterial({
        color: 0x8fe4ee,
        map: waterTex.map,
        bumpMap: waterTex.bumpMap,
        bumpScale: 0.045,
        roughnessMap: waterTex.roughnessMap,
        roughness: 0.16,
        metalness: 0.18,
        transparent: true,
        opacity: 0.9
      }),
      boardDeckWalnutMat: new THREE.MeshStandardMaterial({
        color: 0xa46d46,
        map: walnutTex.map,
        bumpMap: walnutTex.bumpMap,
        bumpScale: 0.045,
        roughnessMap: walnutTex.roughnessMap,
        roughness: 0.62,
        metalness: 0.05
      }),
      verticalRailHinokiMat: new THREE.MeshStandardMaterial({
        color: 0xdfb178,
        map: hinokiTex.map,
        bumpMap: hinokiTex.bumpMap,
        bumpScale: 0.035,
        roughnessMap: hinokiTex.roughnessMap,
        roughness: 0.52,
        metalness: 0.05
      }),
      fixedRungTimberMat: new THREE.MeshStandardMaterial({
        color: 0x7c4e2d,
        map: walnutTex.map,
        bumpMap: walnutTex.bumpMap,
        bumpScale: 0.04,
        roughnessMap: walnutTex.roughnessMap,
        roughness: 0.58,
        metalness: 0.06
      }),
      playerShortRungMat: new THREE.MeshStandardMaterial({
        color: 0xf0a843,
        map: hinokiTex.map,
        bumpMap: hinokiTex.bumpMap,
        bumpScale: 0.035,
        roughnessMap: hinokiTex.roughnessMap,
        roughness: 0.42,
        metalness: 0.1,
        emissive: 0x3b2005,
        emissiveMap: hinokiTex.map,
        emissiveIntensity: 0.25
      }),
      playerArchBridgeMat: new THREE.MeshStandardMaterial({
        color: 0xd93b38,
        map: glazeTex.map,
        bumpMap: glazeTex.bumpMap,
        bumpScale: 0.028,
        roughnessMap: glazeTex.roughnessMap,
        roughness: 0.26,
        metalness: 0.16,
        emissive: 0x3c0c0a,
        emissiveMap: glazeTex.map,
        emissiveIntensity: 0.28
      }),
      previewBridgeMat: new THREE.MeshStandardMaterial({
        color: 0xffcf56,
        map: hinokiTex.map,
        bumpMap: hinokiTex.bumpMap,
        bumpScale: 0.02,
        roughnessMap: hinokiTex.roughnessMap,
        roughness: 0.3,
        metalness: 0.12,
        emissive: 0x8a5608,
        emissiveMap: hinokiTex.map,
        emissiveIntensity: 0.55,
        transparent: true,
        opacity: 0.72
      }),
      routePulseHeroMat: new THREE.MeshStandardMaterial({
        color: 0xff9b54,
        map: fabricTex.map,
        bumpMap: fabricTex.bumpMap,
        bumpScale: 0.015,
        roughnessMap: fabricTex.roughnessMap,
        roughness: 0.42,
        metalness: 0.08,
        emissive: 0xb84a18,
        emissiveMap: fabricTex.map,
        emissiveIntensity: 0.58
      }),
      routePulseSpikeMat: new THREE.MeshStandardMaterial({
        color: 0x9c55b8,
        map: fabricTex.map,
        bumpMap: fabricTex.bumpMap,
        bumpScale: 0.015,
        roughnessMap: fabricTex.roughnessMap,
        roughness: 0.48,
        metalness: 0.06,
        emissive: 0x4d1d66,
        emissiveMap: fabricTex.map,
        emissiveIntensity: 0.45
      }),
      heroBodyLacquerMat: new THREE.MeshStandardMaterial({
        color: 0xe2496d,
        map: glazeTex.map,
        bumpMap: glazeTex.bumpMap,
        bumpScale: 0.022,
        roughnessMap: glazeTex.roughnessMap,
        roughness: 0.24,
        metalness: 0.12
      }),
      heroFaceIvoryMat: new THREE.MeshStandardMaterial({
        color: 0xf4e5cf,
        map: glazeTex.map,
        bumpMap: glazeTex.bumpMap,
        bumpScale: 0.012,
        roughnessMap: glazeTex.roughnessMap,
        roughness: 0.32,
        metalness: 0.04
      }),
      eyePupilObsidianMat: new THREE.MeshStandardMaterial({
        color: 0x221b24,
        map: glazeTex.map,
        bumpMap: glazeTex.bumpMap,
        bumpScale: 0.01,
        roughnessMap: glazeTex.roughnessMap,
        roughness: 0.16,
        metalness: 0.15
      }),
      spikeBodyPlumMat: new THREE.MeshStandardMaterial({
        color: 0x5c2b68,
        map: glazeTex.map,
        bumpMap: glazeTex.bumpMap,
        bumpScale: 0.03,
        roughnessMap: glazeTex.roughnessMap,
        roughness: 0.36,
        metalness: 0.14
      }),
      spikeNubCreamMat: new THREE.MeshStandardMaterial({
        color: 0xe5a94c,
        map: glazeTex.map,
        bumpMap: glazeTex.bumpMap,
        bumpScale: 0.02,
        roughnessMap: glazeTex.roughnessMap,
        roughness: 0.34,
        metalness: 0.1
      }),
      pedestalStoneMat: new THREE.MeshStandardMaterial({
        color: 0x9b9286,
        map: stoneTex.map,
        bumpMap: stoneTex.bumpMap,
        bumpScale: 0.055,
        roughnessMap: stoneTex.roughnessMap,
        roughness: 0.78,
        metalness: 0.05
      }),
      pedestalGlowHeroMat: new THREE.MeshStandardMaterial({
        color: 0xf4b23e,
        map: metalTex.map,
        bumpMap: metalTex.bumpMap,
        bumpScale: 0.025,
        roughnessMap: metalTex.roughnessMap,
        roughness: 0.3,
        metalness: 0.65,
        emissive: 0xa85f0c,
        emissiveMap: metalTex.map,
        emissiveIntensity: 0.62
      }),
      pedestalGlowSpikeMat: new THREE.MeshStandardMaterial({
        color: 0x8e429e,
        map: metalTex.map,
        bumpMap: metalTex.bumpMap,
        bumpScale: 0.025,
        roughnessMap: metalTex.roughnessMap,
        roughness: 0.38,
        metalness: 0.48,
        emissive: 0x561b66,
        emissiveMap: metalTex.map,
        emissiveIntensity: 0.52
      }),
      brassGoldMetalMat: new THREE.MeshStandardMaterial({
        color: 0xe6ad36,
        map: metalTex.map,
        bumpMap: metalTex.bumpMap,
        bumpScale: 0.032,
        roughnessMap: metalTex.roughnessMap,
        roughness: 0.28,
        metalness: 0.8
      }),
      rubyGemMat: new THREE.MeshStandardMaterial({
        color: 0xd92648,
        map: glazeTex.map,
        bumpMap: glazeTex.bumpMap,
        bumpScale: 0.018,
        roughnessMap: glazeTex.roughnessMap,
        roughness: 0.14,
        metalness: 0.22,
        emissive: 0x450615,
        emissiveMap: glazeTex.map,
        emissiveIntensity: 0.35
      }),
      emeraldJadeMat: new THREE.MeshStandardMaterial({
        color: 0x28a468,
        map: glazeTex.map,
        bumpMap: glazeTex.bumpMap,
        bumpScale: 0.022,
        roughnessMap: glazeTex.roughnessMap,
        roughness: 0.24,
        metalness: 0.16,
        emissive: 0x0b3b22,
        emissiveMap: glazeTex.map,
        emissiveIntensity: 0.32
      }),
      fruitCrimsonMat: new THREE.MeshStandardMaterial({
        color: 0xdc3e32,
        map: glazeTex.map,
        bumpMap: glazeTex.bumpMap,
        bumpScale: 0.022,
        roughnessMap: glazeTex.roughnessMap,
        roughness: 0.28,
        metalness: 0.06
      }),
      toyTopWoodMat: new THREE.MeshStandardMaterial({
        color: 0x3582b8,
        map: hinokiTex.map,
        bumpMap: hinokiTex.bumpMap,
        bumpScale: 0.03,
        roughnessMap: hinokiTex.roughnessMap,
        roughness: 0.44,
        metalness: 0.08
      }),
      junkTinMetalMat: new THREE.MeshStandardMaterial({
        color: 0x879096,
        map: metalTex.map,
        bumpMap: metalTex.bumpMap,
        bumpScale: 0.055,
        roughnessMap: metalTex.roughnessMap,
        roughness: 0.56,
        metalness: 0.62
      }),
      junkPebbleStoneMat: new THREE.MeshStandardMaterial({
        color: 0x6f706b,
        map: stoneTex.map,
        bumpMap: stoneTex.bumpMap,
        bumpScale: 0.065,
        roughnessMap: stoneTex.roughnessMap,
        roughness: 0.88,
        metalness: 0.03
      }),
      junkWashiPaperMat: new THREE.MeshStandardMaterial({
        color: 0xcabfa8,
        map: fabricTex.map,
        bumpMap: fabricTex.bumpMap,
        bumpScale: 0.06,
        roughnessMap: fabricTex.roughnessMap,
        roughness: 0.92,
        metalness: 0.01
      }),
      tapestryClothIndigoMat: new THREE.MeshStandardMaterial({
        color: 0x2a3f68,
        map: fabricTex.map,
        bumpMap: fabricTex.bumpMap,
        bumpScale: 0.045,
        roughnessMap: fabricTex.roughnessMap,
        roughness: 0.86,
        metalness: 0.02
      }),
      cushionCoralClothMat: new THREE.MeshStandardMaterial({
        color: 0xd14949,
        map: fabricTex.map,
        bumpMap: fabricTex.bumpMap,
        bumpScale: 0.045,
        roughnessMap: fabricTex.roughnessMap,
        roughness: 0.8,
        metalness: 0.03
      }),
      treeTrunkBarkMat: new THREE.MeshStandardMaterial({
        color: 0x644128,
        map: walnutTex.map,
        bumpMap: walnutTex.bumpMap,
        bumpScale: 0.07,
        roughnessMap: walnutTex.roughnessMap,
        roughness: 0.86,
        metalness: 0.02
      }),
      treeFoliageMossMat: new THREE.MeshStandardMaterial({
        color: 0x3b7a47,
        map: groundTex.map,
        bumpMap: groundTex.bumpMap,
        bumpScale: 0.06,
        roughnessMap: groundTex.roughnessMap,
        roughness: 0.85,
        metalness: 0.02
      }),
      petalBlossomMat: new THREE.MeshStandardMaterial({
        color: 0xf29bb2,
        map: glazeTex.map,
        bumpMap: glazeTex.bumpMap,
        bumpScale: 0.015,
        roughnessMap: glazeTex.roughnessMap,
        roughness: 0.45,
        metalness: 0.04,
        side: THREE.DoubleSide
      }),
      lanternGlowAmberMat: new THREE.MeshStandardMaterial({
        color: 0xffc66b,
        map: fabricTex.map,
        bumpMap: fabricTex.bumpMap,
        bumpScale: 0.02,
        roughnessMap: fabricTex.roughnessMap,
        roughness: 0.55,
        metalness: 0.02,
        emissive: 0xd97a1e,
        emissiveMap: fabricTex.map,
        emissiveIntensity: 0.72
      }),
      lanternOffPaperMat: new THREE.MeshStandardMaterial({
        color: 0x8f8578,
        map: fabricTex.map,
        bumpMap: fabricTex.bumpMap,
        bumpScale: 0.025,
        roughnessMap: fabricTex.roughnessMap,
        roughness: 0.88,
        metalness: 0.01
      }),
      skyGradientDomeMat: new THREE.MeshBasicMaterial({
        map: skyTex.map,
        side: THREE.BackSide,
        fog: false,
        depthWrite: false
      }),
      contactAoShadowMat: new THREE.MeshBasicMaterial({
        map: aoTex.map,
        alphaMap: aoTex.alphaMap,
        transparent: true,
        opacity: 0.8,
        depthWrite: false
      })
    };

    return {
      mats: mats,
      waterTextures: waterTex
    };
  }

  return {
    generateGroundGrassCobbleTexture: generateGroundGrassCobbleTexture,
    generateWalnutTimberTexture: generateWalnutTimberTexture,
    generateHinokiBambooTexture: generateHinokiBambooTexture,
    generateCarvedStoneBrickTexture: generateCarvedStoneBrickTexture,
    generateWovenFabricTexture: generateWovenFabricTexture,
    generateHammeredMetalTexture: generateHammeredMetalTexture,
    generateCanalWaterTexture: generateCanalWaterTexture,
    generateGlazedLacquerTexture: generateGlazedLacquerTexture,
    generateSkyGradientTexture: generateSkyGradientTexture,
    generateContactAOTexture: generateContactAOTexture,
    createMaterialLibrary: createMaterialLibrary
  };
});
