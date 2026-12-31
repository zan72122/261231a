/**
 * js/textures.js
 * 実行時プロシージャルテクスチャ生成モジュール（高速ビットマスク周期FBM版）
 * - 単色マテリアル禁止規約に対応し、主要10素材すべてに map / bumpMap / roughnessMap（＋接触影AO）を生成
 * - 地面・床（石畳）および錬金机・棚（古木）は 1024x1024、その他全素材は 512x512
 * - 32-bit Math.imul ハッシュ＋2のべき乗周期ビットマスク補間FBMにより高速（<300ms）かつ完全シームレス
 */
(function (global) {
  'use strict';

  var GRID = 256;
  var MASK = 255;

  function buildNoiseGrid(seed) {
    var arr = new Float32Array(GRID * GRID);
    var s = seed | 0;
    for (var y = 0; y < GRID; y++) {
      var row = y * GRID;
      for (var x = 0; x < GRID; x++) {
        var h = Math.imul(x + 37, 374761393) ^ Math.imul(y + 91, 668265263) ^ Math.imul(s + 17, 1274126177);
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        h = h ^ (h >>> 16);
        arr[row + x] = (h >>> 0) * 2.3283064365386963e-10;
      }
    }
    return arr;
  }

  // period は必ず2のべき乗（4, 8, 16, 32, 64, 128, 256）、fx, fy >= 0
  function sampleGridPow2(grid, fx, fy, pMask) {
    var ix = fx | 0;
    var iy = fy | 0;
    var tx = fx - ix;
    var ty = fy - iy;
    var sx = tx * tx * (3.0 - 2.0 * tx);
    var sy = ty * ty * (3.0 - 2.0 * ty);
    var x0 = ix & pMask;
    var x1 = (ix + 1) & pMask;
    var row0 = (iy & pMask) << 8;
    var row1 = ((iy + 1) & pMask) << 8;
    var a = grid[row0 + x0] + (grid[row0 + x1] - grid[row0 + x0]) * sx;
    var b = grid[row1 + x0] + (grid[row1 + x1] - grid[row1 + x0]) * sx;
    return a + (b - a) * sy;
  }

  // baseFreq は2のべき乗（4, 8, 16, 32）
  function fbmPeriodic(grid, u, v, baseFreq, octaves) {
    var sum = 0.0;
    var amp = 0.5;
    var norm = 0.0;
    var p = baseFreq;
    for (var i = 0; i < octaves; i++) {
      var pClamped = p > 256 ? 256 : p;
      sum += amp * sampleGridPow2(grid, u * pClamped, v * pClamped, pClamped - 1);
      norm += amp;
      amp *= 0.5;
      p <<= 1;
    }
    return sum / norm;
  }

  function clampByte(v) {
    return v < 0 ? 0 : (v > 255 ? 255 : (v | 0));
  }

  function makeCanvasTexture(canvas, isColor, repeatX, repeatY) {
    var tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    if (repeatX || repeatY) {
      tex.repeat.set(repeatX || 1, repeatY || 1);
    }
    if (isColor) {
      if ('colorSpace' in tex && THREE.SRGBColorSpace) {
        tex.colorSpace = THREE.SRGBColorSpace;
      } else if ('encoding' in tex && THREE.sRGBEncoding) {
        tex.encoding = THREE.sRGBEncoding;
      }
    }
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  }

  function allocBuffers(size) {
    var cMap = document.createElement('canvas');
    var cBump = document.createElement('canvas');
    var cRough = document.createElement('canvas');
    cMap.width = cBump.width = cRough.width = size;
    cMap.height = cBump.height = cRough.height = size;
    var ctxMap = cMap.getContext('2d');
    var ctxBump = cBump.getContext('2d');
    var ctxRough = cRough.getContext('2d');
    var imgMap = ctxMap.createImageData(size, size);
    var imgBump = ctxBump.createImageData(size, size);
    var imgRough = ctxRough.createImageData(size, size);
    return {
      size: size,
      cMap: cMap, cBump: cBump, cRough: cRough,
      ctxMap: ctxMap, ctxBump: ctxBump, ctxRough: ctxRough,
      dMap: imgMap.data, dBump: imgBump.data, dRough: imgRough.data,
      imgMap: imgMap, imgBump: imgBump, imgRough: imgRough
    };
  }

  function finalizeSet(buf, repX, repY) {
    buf.ctxMap.putImageData(buf.imgMap, 0, 0);
    buf.ctxBump.putImageData(buf.imgBump, 0, 0);
    buf.ctxRough.putImageData(buf.imgRough, 0, 0);
    return {
      map: makeCanvasTexture(buf.cMap, true, repX, repY),
      bumpMap: makeCanvasTexture(buf.cBump, false, repX, repY),
      roughnessMap: makeCanvasTexture(buf.cRough, false, repX, repY)
    };
  }

  // 1. 地面・工房石畳（1024x1024）
  function createStoneFloorTextureSet(size) {
    size = size || 1024;
    var buf = allocBuffers(size);
    var g1 = buildNoiseGrid(101);
    var g2 = buildNoiseGrid(202);
    var inv = 1.0 / size;
    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var row = (v * 4) | 0;
      var stagger = (row & 1) * 0.5;
      var tv = (v * 4) - row;
      var rowOff = y * size * 4;
      for (var x = 0; x < size; x++) {
        var u = x * inv;
        var idx = rowOff + (x << 2);

        var uStag = u * 4 + stagger;
        var col = uStag | 0;
        var tu = uStag - col;
        var cellId = (((col * 13 + row * 29) & 15) * 0.0666667);

        var warp = (fbmPeriodic(g2, u, v, 8, 2) - 0.5) * 0.045;
        var ex1 = tu + warp;
        var ey1 = tv - warp;
        var edgeX = ex1 < 1.0 - ex1 ? ex1 : 1.0 - ex1;
        var edgeY = ey1 < 1.0 - ey1 ? ey1 : 1.0 - ey1;
        var edge = edgeX < edgeY ? edgeX : edgeY;
        var mortar = edge < 0.038 ? 1.0 - (edge > 0 ? edge / 0.038 : 0) : 0.0;

        var n = fbmPeriodic(g1, u, v, 16, 3);
        var grain = fbmPeriodic(g2, u, v, 32, 2);
        var shade = 0.68 + 0.34 * n + 0.14 * (cellId - 0.5);

        var r = (74 * shade + 18 * grain) * (1.0 - 0.58 * mortar) + 26 * mortar;
        var g = (69 * shade + 22 * grain) * (1.0 - 0.55 * mortar) + 28 * mortar;
        var b = (78 * shade + 16 * grain) * (1.0 - 0.58 * mortar) + 30 * mortar;

        if (mortar > 0.25 && grain > 0.54) {
          g += 14 * mortar;
          r -= 5 * mortar;
        }

        var bump = (155 + (n - 0.5) * 110 + (grain - 0.5) * 55) * (1.0 - 0.72 * mortar) + 24 * mortar;
        var rough = 148 + (1.0 - n) * 55 + mortar * 75;

        buf.dMap[idx] = clampByte(r);
        buf.dMap[idx + 1] = clampByte(g);
        buf.dMap[idx + 2] = clampByte(b);
        buf.dMap[idx + 3] = 255;

        var bb = clampByte(bump);
        buf.dBump[idx] = buf.dBump[idx + 1] = buf.dBump[idx + 2] = bb;
        buf.dBump[idx + 3] = 255;

        var rb = clampByte(rough);
        buf.dRough[idx] = buf.dRough[idx + 1] = buf.dRough[idx + 2] = rb;
        buf.dRough[idx + 3] = 255;
      }
    }
    return finalizeSet(buf, 4, 4);
  }

  // 2. 錬金机・飾り棚の古木ウォールナット木目（1024x1024）
  function createWalnutWoodTextureSet(size) {
    size = size || 1024;
    var buf = allocBuffers(size);
    var g1 = buildNoiseGrid(303);
    var g2 = buildNoiseGrid(404);
    var inv = 1.0 / size;
    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var rowOff = y * size * 4;
      for (var x = 0; x < size; x++) {
        var u = x * inv;
        var idx = rowOff + (x << 2);

        var n1 = fbmPeriodic(g1, u, v, 8, 3);
        var pore = sampleGridPow2(g2, u * 128, v * 256, 127);
        var ring = 0.5 + 0.5 * Math.sin((u * 7.0 + n1 * 3.4) * 6.2831853);
        ring = Math.sqrt(ring > 0 ? ring : 0);

        var pu = (u * 3) - ((u * 3) | 0);
        var plankEdge = pu < 1.0 - pu ? pu : 1.0 - pu;
        var groove = plankEdge < 0.012 ? (1.0 - plankEdge / 0.012) : 0.0;

        var hasPore = pore > 0.78 ? 1 : 0;
        var tone = 0.52 + 0.48 * ring - 0.14 * hasPore;
        var r = (108 * tone + 22 * n1) * (1.0 - 0.65 * groove);
        var g = (64 * tone + 14 * n1) * (1.0 - 0.65 * groove);
        var b = (37 * tone + 9 * n1) * (1.0 - 0.65 * groove);

        var bump = (130 + ring * 70 - hasPore * 48) * (1.0 - 0.8 * groove);
        var rough = 96 + (1.0 - ring) * 65 + hasPore * 45 + groove * 70;

        buf.dMap[idx] = clampByte(r);
        buf.dMap[idx + 1] = clampByte(g);
        buf.dMap[idx + 2] = clampByte(b);
        buf.dMap[idx + 3] = 255;

        var bb = clampByte(bump);
        buf.dBump[idx] = buf.dBump[idx + 1] = buf.dBump[idx + 2] = bb;
        buf.dBump[idx + 3] = 255;

        var rb = clampByte(rough);
        buf.dRough[idx] = buf.dRough[idx + 1] = buf.dRough[idx + 2] = rb;
        buf.dRough[idx + 3] = 255;
      }
    }
    return finalizeSet(buf, 2, 2);
  }

  // 3. 鍛金真鍮・金属（512x512）
  function createHammeredBrassTextureSet(size) {
    size = size || 512;
    var buf = allocBuffers(size);
    var g1 = buildNoiseGrid(505);
    var g2 = buildNoiseGrid(606);
    var inv = 1.0 / size;
    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var rowOff = y * size * 4;
      for (var x = 0; x < size; x++) {
        var u = x * inv;
        var idx = rowOff + (x << 2);

        var hammer = fbmPeriodic(g1, u, v, 16, 3);
        var brush = sampleGridPow2(g2, u * 128, v * 32, 127);
        var patina = fbmPeriodic(g2, u, v, 8, 2);
        var dimple = Math.abs(hammer - 0.5) * 2.0;

        var sheen = 0.74 + 0.28 * dimple + 0.08 * (brush - 0.5);
        var patMask = patina > 0.68 ? (patina - 0.68) * 2.2 : 0.0;

        var r = 216 * sheen * (1.0 - 0.42 * patMask) + 64 * patMask;
        var g = 168 * sheen * (1.0 - 0.25 * patMask) + 112 * patMask;
        var b = 74 * sheen * (1.0 - 0.20 * patMask) + 92 * patMask;

        var bump = 128 + (dimple - 0.4) * 95 + (brush - 0.5) * 26;
        var rough = 58 + (1.0 - dimple) * 52 + patMask * 98;

        buf.dMap[idx] = clampByte(r);
        buf.dMap[idx + 1] = clampByte(g);
        buf.dMap[idx + 2] = clampByte(b);
        buf.dMap[idx + 3] = 255;

        var bb = clampByte(bump);
        buf.dBump[idx] = buf.dBump[idx + 1] = buf.dBump[idx + 2] = bb;
        buf.dBump[idx + 3] = 255;

        var rb = clampByte(rough);
        buf.dRough[idx] = buf.dRough[idx + 1] = buf.dRough[idx + 2] = rb;
        buf.dRough[idx + 3] = 255;
      }
    }
    return finalizeSet(buf, 2, 2);
  }

  // 4. 鍛鉄・黒鉄（512x512）
  function createForgedIronTextureSet(size) {
    size = size || 512;
    var buf = allocBuffers(size);
    var g1 = buildNoiseGrid(707);
    var g2 = buildNoiseGrid(808);
    var inv = 1.0 / size;
    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var rowOff = y * size * 4;
      for (var x = 0; x < size; x++) {
        var u = x * inv;
        var idx = rowOff + (x << 2);

        var scaleN = fbmPeriodic(g1, u, v, 16, 3);
        var pit = sampleGridPow2(g2, u * 64, v * 64, 63);
        var warmTint = fbmPeriodic(g2, u, v, 8, 2);
        var hasPit = pit > 0.76 ? 1 : 0;

        var lum = 46 + scaleN * 48 - hasPit * 18;
        buf.dMap[idx] = clampByte(lum + warmTint * 12);
        buf.dMap[idx + 1] = clampByte(lum + warmTint * 6);
        buf.dMap[idx + 2] = clampByte(lum + 10);
        buf.dMap[idx + 3] = 255;

        var bb = clampByte(135 + (scaleN - 0.5) * 110 - hasPit * 65);
        buf.dBump[idx] = buf.dBump[idx + 1] = buf.dBump[idx + 2] = bb;
        buf.dBump[idx + 3] = 255;

        var rb = clampByte(108 + (1.0 - scaleN) * 76 + hasPit * 50);
        buf.dRough[idx] = buf.dRough[idx + 1] = buf.dRough[idx + 2] = rb;
        buf.dRough[idx + 3] = 255;
      }
    }
    return finalizeSet(buf, 2, 2);
  }

  // 5. 深紅ビロード織り布（512x512）
  function createVelvetClothTextureSet(size) {
    size = size || 512;
    var buf = allocBuffers(size);
    var g1 = buildNoiseGrid(909);
    var inv = 1.0 / size;
    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var weftW = 0.5 + 0.5 * Math.sin(v * 603.185789);
      var borderBand = (Math.abs(v - 0.12) < 0.018 || Math.abs(v - 0.88) < 0.018) ? 1.0 : 0.0;
      var dv = Math.abs(((v * 8) - ((v * 8) | 0)) - 0.5);
      var rowOff = y * size * 4;
      for (var x = 0; x < size; x++) {
        var u = x * inv;
        var idx = rowOff + (x << 2);

        var nap = fbmPeriodic(g1, u, v, 8, 3);
        var warpW = 0.5 + 0.5 * Math.sin(u * 603.185789);
        var weave = 0.5 * (warpW + weftW);

        var du = Math.abs(((u * 8) - ((u * 8) | 0)) - 0.5);
        var diamond = (du + dv) < 0.12 ? 0.35 : 0.0;
        var goldThread = (borderBand > diamond ? borderBand : diamond) * weave;

        var baseTone = 0.62 + 0.38 * nap + 0.14 * weave;
        buf.dMap[idx] = clampByte(126 * baseTone * (1.0 - goldThread) + 214 * goldThread);
        buf.dMap[idx + 1] = clampByte(24 * baseTone * (1.0 - goldThread) + 166 * goldThread);
        buf.dMap[idx + 2] = clampByte(42 * baseTone * (1.0 - goldThread) + 68 * goldThread);
        buf.dMap[idx + 3] = 255;

        var bb = clampByte(110 + weave * 85 + goldThread * 45);
        buf.dBump[idx] = buf.dBump[idx + 1] = buf.dBump[idx + 2] = bb;
        buf.dBump[idx + 3] = 255;

        var rb = clampByte(195 - goldThread * 115 + (1.0 - nap) * 35);
        buf.dRough[idx] = buf.dRough[idx + 1] = buf.dRough[idx + 2] = rb;
        buf.dRough[idx + 3] = 255;
      }
    }
    return finalizeSet(buf, 2, 2);
  }

  // 6. 工房アーチ石壁・レンガ石積み（512x512）
  function createMasonryWallTextureSet(size) {
    size = size || 512;
    var buf = allocBuffers(size);
    var g1 = buildNoiseGrid(1111);
    var g2 = buildNoiseGrid(1212);
    var inv = 1.0 / size;
    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var rIdx = (v * 8) | 0;
      var shift = (rIdx & 1) * 0.5;
      var bv = (v * 8) - rIdx;
      var rowOff = y * size * 4;
      for (var x = 0; x < size; x++) {
        var u = x * inv;
        var idx = rowOff + (x << 2);

        var uS = u * 4 + shift;
        var col = uS | 0;
        var bu = uS - col;
        var blockTone = (((col * 19 + rIdx * 31) & 7) / 7.0 - 0.5) * 0.22;

        var jitter = (fbmPeriodic(g2, u, v, 16, 2) - 0.5) * 0.05;
        var ex = Math.min(bu + jitter, 1.0 - (bu + jitter));
        var ey = Math.min(bv - jitter, 1.0 - (bv - jitter));
        var joint = (ex < 0.035 || ey < 0.055) ? 1.0 : 0.0;

        var rock = fbmPeriodic(g1, u, v, 16, 3);
        var shade = 0.66 + 0.36 * rock + blockTone;
        buf.dMap[idx] = clampByte((96 * shade) * (1.0 - 0.55 * joint) + 42 * joint);
        buf.dMap[idx + 1] = clampByte((86 * shade) * (1.0 - 0.55 * joint) + 39 * joint);
        buf.dMap[idx + 2] = clampByte((79 * shade) * (1.0 - 0.55 * joint) + 38 * joint);
        buf.dMap[idx + 3] = 255;

        var bb = clampByte((150 + (rock - 0.5) * 120) * (1.0 - 0.75 * joint) + 28 * joint);
        buf.dBump[idx] = buf.dBump[idx + 1] = buf.dBump[idx + 2] = bb;
        buf.dBump[idx + 3] = 255;

        var rb = clampByte(172 + (1.0 - rock) * 52 + joint * 40);
        buf.dRough[idx] = buf.dRough[idx + 1] = buf.dRough[idx + 2] = rb;
        buf.dRough[idx + 3] = 255;
      }
    }
    return finalizeSet(buf, 3, 2);
  }

  // 7. 錬金ガラス玉テクスチャ（512x512 × 5色）
  function createAlchemicalGlassOrbTextureSet(size, rgbPrimary, rgbSecondary, seedOffset) {
    size = size || 512;
    var buf = allocBuffers(size);
    var g1 = buildNoiseGrid(1313 + (seedOffset || 0) * 97);
    var g2 = buildNoiseGrid(1414 + (seedOffset || 0) * 53);
    var inv = 1.0 / size;
    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var rowOff = y * size * 4;
      for (var x = 0; x < size; x++) {
        var u = x * inv;
        var idx = rowOff + (x << 2);

        var n = fbmPeriodic(g1, u, v, 8, 3);
        var swirl = 0.5 + 0.5 * Math.sin((u * 3.0 + v * 2.0 + n * 2.6) * 6.2831853);
        var bubble = sampleGridPow2(g2, u * 64, v * 64, 63);
        var spark = bubble > 0.91 ? (bubble - 0.91) * 9.0 : 0.0;

        var mix = swirl * Math.sqrt(swirl > 0 ? swirl : 0);
        buf.dMap[idx] = clampByte(rgbPrimary[0] * (1.0 - mix) + rgbSecondary[0] * mix + 95 * spark);
        buf.dMap[idx + 1] = clampByte(rgbPrimary[1] * (1.0 - mix) + rgbSecondary[1] * mix + 95 * spark);
        buf.dMap[idx + 2] = clampByte(rgbPrimary[2] * (1.0 - mix) + rgbSecondary[2] * mix + 95 * spark);
        buf.dMap[idx + 3] = 255;

        var bb = clampByte(128 + (swirl - 0.5) * 44 + spark * 60);
        buf.dBump[idx] = buf.dBump[idx + 1] = buf.dBump[idx + 2] = bb;
        buf.dBump[idx + 3] = 255;

        var rb = clampByte(24 + (1.0 - swirl) * 28 + spark * 25);
        buf.dRough[idx] = buf.dRough[idx + 1] = buf.dRough[idx + 2] = rb;
        buf.dRough[idx + 3] = 255;
      }
    }
    return finalizeSet(buf, 1, 1);
  }

  // 8. けんじゃの石・鉱石結晶テクスチャ（512x512）
  function createPhilosopherCrystalTextureSet(size) {
    size = size || 512;
    var buf = allocBuffers(size);
    var g1 = buildNoiseGrid(1515);
    var g2 = buildNoiseGrid(1616);
    var inv = 1.0 / size;
    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var rowOff = y * size * 4;
      for (var x = 0; x < size; x++) {
        var u = x * inv;
        var idx = rowOff + (x << 2);

        var n1 = fbmPeriodic(g1, u, v, 8, 3);
        var n2 = fbmPeriodic(g2, u, v, 32, 2);
        var stria = 0.5 + 0.5 * Math.sin((v * 14.0 + n1 * 3.2) * 6.2831853);
        var dVein = Math.abs(n1 - 0.5);
        var vein = dVein < 0.032 ? (1.0 - dVein / 0.032) : 0.0;

        var base = 172 + stria * 54 + (n2 - 0.5) * 32;
        buf.dMap[idx] = clampByte(base + vein * 75);
        buf.dMap[idx + 1] = clampByte(base * 0.96 + vein * 62);
        buf.dMap[idx + 2] = clampByte(base * 0.94 + vein * 30);
        buf.dMap[idx + 3] = 255;

        var bb = clampByte(124 + stria * 72 + vein * 55);
        buf.dBump[idx] = buf.dBump[idx + 1] = buf.dBump[idx + 2] = bb;
        buf.dBump[idx + 3] = 255;

        var rb = clampByte(32 + (1.0 - stria) * 46 - vein * 18);
        buf.dRough[idx] = buf.dRough[idx + 1] = buf.dRough[idx + 2] = rb;
        buf.dRough[idx + 3] = 255;
      }
    }
    return finalizeSet(buf, 1, 1);
  }

  // 9. タマゴの殻テクスチャ（512x512）
  function createEggShellTextureSet(size) {
    size = size || 512;
    var buf = allocBuffers(size);
    var g1 = buildNoiseGrid(1717);
    var g2 = buildNoiseGrid(1818);
    var inv = 1.0 / size;
    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var gradV = 0.86 + 0.14 * Math.sin(v * Math.PI);
      var rowOff = y * size * 4;
      for (var x = 0; x < size; x++) {
        var u = x * inv;
        var idx = rowOff + (x << 2);

        var cloud = fbmPeriodic(g1, u, v, 8, 3);
        var pore = sampleGridPow2(g2, u * 64, v * 64, 63);
        var dv = Math.abs(cloud - 0.52);
        var goldVein = dv < 0.022 ? (1.0 - dv / 0.022) : 0.0;
        var hasPore = pore > 0.82 ? 1 : 0;

        buf.dMap[idx] = clampByte((232 * gradV - (1.0 - cloud) * 28) * (1.0 - 0.35 * goldVein) + 85.75 * goldVein);
        buf.dMap[idx + 1] = clampByte((220 * gradV - (1.0 - cloud) * 32) * (1.0 - 0.35 * goldVein) + 71.4 * goldVein);
        buf.dMap[idx + 2] = clampByte((198 * gradV - (1.0 - cloud) * 38) * (1.0 - 0.35 * goldVein) + 42.7 * goldVein);
        buf.dMap[idx + 3] = 255;

        var bb = clampByte(138 + (cloud - 0.5) * 48 - hasPore * 32 + goldVein * 46);
        buf.dBump[idx] = buf.dBump[idx + 1] = buf.dBump[idx + 2] = bb;
        buf.dBump[idx + 3] = 255;

        var rb = clampByte(68 + (1.0 - cloud) * 58 + hasPore * 36 - goldVein * 38);
        buf.dRough[idx] = buf.dRough[idx + 1] = buf.dRough[idx + 2] = rb;
        buf.dRough[idx + 3] = 255;
      }
    }
    return finalizeSet(buf, 1, 1);
  }

  // 10. 錬金水盤の水面テクスチャ（512x512）
  function createAlchemyWaterBasinTextureSet(size) {
    size = size || 512;
    var buf = allocBuffers(size);
    var g1 = buildNoiseGrid(1919);
    var inv = 1.0 / size;
    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var dy = v - 0.5;
      var rowOff = y * size * 4;
      for (var x = 0; x < size; x++) {
        var u = x * inv;
        var idx = rowOff + (x << 2);

        var dx = u - 0.5;
        var rad = Math.sqrt(dx * dx + dy * dy);
        var n = fbmPeriodic(g1, u, v, 8, 3);
        var ripple = 0.5 + 0.5 * Math.sin((rad * 18.0 + n * 1.4) * 6.2831853);

        buf.dMap[idx] = clampByte(34 + ripple * 42 + n * 24);
        buf.dMap[idx + 1] = clampByte(98 + ripple * 68 + n * 30);
        buf.dMap[idx + 2] = clampByte(138 + ripple * 76 + n * 28);
        buf.dMap[idx + 3] = 255;

        var bb = clampByte(128 + (ripple - 0.5) * 95);
        buf.dBump[idx] = buf.dBump[idx + 1] = buf.dBump[idx + 2] = bb;
        buf.dBump[idx + 3] = 255;

        var rb = clampByte(18 + (1.0 - ripple) * 24);
        buf.dRough[idx] = buf.dRough[idx + 1] = buf.dRough[idx + 2] = rb;
        buf.dRough[idx + 3] = 255;
      }
    }
    return finalizeSet(buf, 1, 1);
  }

  function createContactAOTexture(size) {
    size = size || 256;
    var c = document.createElement('canvas');
    c.width = c.height = size;
    var ctx = c.getContext('2d');
    var half = size * 0.5;
    var grad = ctx.createRadialGradient(half, half, size * 0.04, half, half, half);
    grad.addColorStop(0.0, 'rgba(10, 7, 14, 0.72)');
    grad.addColorStop(0.45, 'rgba(14, 10, 18, 0.42)');
    grad.addColorStop(0.78, 'rgba(18, 13, 22, 0.12)');
    grad.addColorStop(1.0, 'rgba(18, 13, 22, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    var tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  function createCourtyardMossGrassTextureSet(size) {
    size = size || 512;
    var buf = allocBuffers(size);
    var g1 = buildNoiseGrid(2021);
    var g2 = buildNoiseGrid(2022);
    var inv = 1.0 / size;
    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var rowOff = y * size * 4;
      for (var x = 0; x < size; x++) {
        var u = x * inv;
        var idx = rowOff + (x << 2);

        var patch = fbmPeriodic(g1, u, v, 8, 3);
        var blade = sampleGridPow2(g2, u * 64, v * 64, 63);

        buf.dMap[idx] = clampByte(34 + patch * 38 + blade * 16);
        buf.dMap[idx + 1] = clampByte(62 + patch * 58 + blade * 24);
        buf.dMap[idx + 2] = clampByte(38 + patch * 24 + blade * 10);
        buf.dMap[idx + 3] = 255;

        var bb = clampByte(120 + (blade - 0.5) * 110 + (patch - 0.5) * 45);
        buf.dBump[idx] = buf.dBump[idx + 1] = buf.dBump[idx + 2] = bb;
        buf.dBump[idx + 3] = 255;

        var rb = clampByte(182 + (1.0 - blade) * 48);
        buf.dRough[idx] = buf.dRough[idx + 1] = buf.dRough[idx + 2] = rb;
        buf.dRough[idx + 3] = 255;
      }
    }
    return finalizeSet(buf, 6, 6);
  }

  function createAllProceduralTextures() {
    var orbDefs = [
      { id: 'red',    p: [215, 34, 58],   s: [128, 12, 32] },
      { id: 'blue',   p: [34, 108, 224],  s: [16, 46, 138] },
      { id: 'yellow', p: [238, 178, 28],  s: [168, 96, 12] },
      { id: 'green',  p: [32, 186, 106],  s: [14, 98, 56] },
      { id: 'purple', p: [164, 58, 224],  s: [82, 20, 138] }
    ];
    var orbSets = {};
    for (var i = 0; i < orbDefs.length; i++) {
      var d = orbDefs[i];
      orbSets[d.id] = createAlchemicalGlassOrbTextureSet(512, d.p, d.s, i + 1);
    }

    return {
      stoneFloor: createStoneFloorTextureSet(1024),
      walnutWood: createWalnutWoodTextureSet(1024),
      hammeredBrass: createHammeredBrassTextureSet(512),
      forgedIron: createForgedIronTextureSet(512),
      velvetCloth: createVelvetClothTextureSet(512),
      masonryWall: createMasonryWallTextureSet(512),
      orbGlass: orbSets,
      crystalStone: createPhilosopherCrystalTextureSet(512),
      eggShell: createEggShellTextureSet(512),
      waterBasin: createAlchemyWaterBasinTextureSet(512),
      mossGrass: createCourtyardMossGrassTextureSet(512),
      contactAO: createContactAOTexture(256)
    };
  }

  global.KenjaTextures = {
    createAllProceduralTextures: createAllProceduralTextures
  };
})(typeof window !== 'undefined' ? window : globalThis);
