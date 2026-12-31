/**
 * textures.js
 * 実行時プロシージャルテクスチャ生成モジュール
 * 地面: 1024x1024 / 各素材: 512x512（map + bumpMap + roughnessMap セット）
 */
(function (root) {
  'use strict';

  function clampByte(v) {
    return v < 0 ? 0 : v > 255 ? 255 : v | 0;
  }

  // 高速32bit周期ハッシュ (period 単位でシームレスにリピート)
  function hash2D(ix, iy, period, seed) {
    var px = ((ix % period) + period) % period;
    var py = ((iy % period) + period) % period;
    var h = Math.imul(px + 374761393, 668265263) ^ Math.imul(py + 1274126177, 2246822519) ^ Math.imul(seed | 1, 3266489917);
    h = Math.imul(h ^ (h >>> 15), 2246822519);
    h = Math.imul(h ^ (h >>> 13), 3266489917);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }

  function valueNoise2D(u, v, freq, seed) {
    var x = u * freq;
    var y = v * freq;
    var ix = Math.floor(x);
    var iy = Math.floor(y);
    var fx = x - ix;
    var fy = y - iy;
    var sx = fx * fx * (3 - 2 * fx);
    var sy = fy * fy * (3 - 2 * fy);
    var n00 = hash2D(ix, iy, freq, seed);
    var n10 = hash2D(ix + 1, iy, freq, seed);
    var n01 = hash2D(ix, iy + 1, freq, seed);
    var n11 = hash2D(ix + 1, iy + 1, freq, seed);
    var nx0 = n00 + (n10 - n00) * sx;
    var nx1 = n01 + (n11 - n01) * sx;
    return nx0 + (nx1 - nx0) * sy;
  }

  function fbm2D(u, v, baseFreq, octaves, seed) {
    var sum = 0;
    var amp = 0.5;
    var norm = 0;
    var freq = baseFreq;
    for (var i = 0; i < octaves; i++) {
      sum += valueNoise2D(u, v, freq, seed + i * 97) * amp;
      norm += amp;
      freq *= 2;
      amp *= 0.5;
    }
    return sum / norm;
  }

  function makeCanvasTexture(canvas, isColor, repeatX, repeatY) {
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

  function createTripleCanvases(size) {
    var cCol = document.createElement('canvas');
    var cBump = document.createElement('canvas');
    var cRough = document.createElement('canvas');
    cCol.width = cBump.width = cRough.width = size;
    cCol.height = cBump.height = cRough.height = size;
    return {
      size: size,
      cCol: cCol,
      cBump: cBump,
      cRough: cRough,
      ctxCol: cCol.getContext('2d'),
      ctxBump: cBump.getContext('2d'),
      ctxRough: cRough.getContext('2d')
    };
  }

  function commitTriple(pack, repX, repY, dCol, dBump, dRough) {
    pack.ctxCol.putImageData(dCol, 0, 0);
    pack.ctxBump.putImageData(dBump, 0, 0);
    pack.ctxRough.putImageData(dRough, 0, 0);
    return {
      map: makeCanvasTexture(pack.cCol, true, repX, repY),
      bumpMap: makeCanvasTexture(pack.cBump, false, repX, repY),
      roughnessMap: makeCanvasTexture(pack.cRough, false, repX, repY)
    };
  }

  // 1. 石畳地面プロシージャルテクスチャ (1024x1024)
  function generateCobbleGroundSet(size) {
    var s = size || 1024;
    var pack = createTripleCanvases(s);
    var dCol = pack.ctxCol.createImageData(s, s);
    var dBump = pack.ctxBump.createImageData(s, s);
    var dRough = pack.ctxRough.createImageData(s, s);
    var col = dCol.data;
    var bmp = dBump.data;
    var rgh = dRough.data;

    var cols = 16;
    var rows = 20;
    for (var y = 0; y < s; y++) {
      var v = y / s;
      var rowF = v * rows;
      var rIdx = Math.floor(rowF);
      var fy = rowF - rIdx;
      var stagger = (rIdx & 1) * 0.5;

      for (var x = 0; x < s; x++) {
        var u = x / s;
        var warp = (valueNoise2D(u, v, 12, 11) - 0.5) * 0.08;
        var colF = (u + warp) * cols + stagger;
        var cIdx = Math.floor(colF);
        var fx = colF - cIdx;

        var cellTone = hash2D(cIdx, rIdx, cols * 2, 31);
        var cellWarm = hash2D(cIdx, rIdx, cols * 2, 73);
        var edgeX = Math.min(fx, 1 - fx);
        var edgeY = Math.min(fy, 1 - fy);
        var edge = Math.min(edgeX * 1.15, edgeY);
        var bevel = edge < 0.11 ? edge / 0.11 : 1.0;
        bevel = bevel * bevel * (3 - 2 * bevel);

        var grain = fbm2D(u, v, 24, 3, 105);
        var damp = valueNoise2D(u, v, 6, 211);
        var isWet = damp > 0.57 ? (damp - 0.57) / 0.43 : 0;

        var baseR = 88 + cellTone * 34 + cellWarm * 18 + (grain - 0.5) * 26;
        var baseG = 86 + cellTone * 31 + cellWarm * 8 + (grain - 0.5) * 24;
        var baseB = 89 + cellTone * 28 - cellWarm * 6 + (grain - 0.5) * 22;

        // 目地と雨湿りによる暗部
        var mortarMix = 1 - bevel;
        var r = (baseR * bevel + 42 * mortarMix) * (1 - isWet * 0.24);
        var g = (baseG * bevel + 40 * mortarMix) * (1 - isWet * 0.22);
        var b = (baseB * bevel + 44 * mortarMix) * (1 - isWet * 0.16);

        var bumpVal = 35 + bevel * 185 + (grain - 0.5) * 35;
        var roughVal = (195 - isWet * 125) * bevel + 235 * mortarMix;

        var p = (y * s + x) * 4;
        col[p] = clampByte(r);
        col[p + 1] = clampByte(g);
        col[p + 2] = clampByte(b);
        col[p + 3] = 255;

        bmp[p] = bmp[p + 1] = bmp[p + 2] = clampByte(bumpVal);
        bmp[p + 3] = 255;

        rgh[p] = rgh[p + 1] = rgh[p + 2] = clampByte(roughVal);
        rgh[p + 3] = 255;
      }
    }
    return commitTriple(pack, 10, 10, dCol, dBump, dRough);
  }

  // 2. 焼きレンガ壁テクスチャ (512x512)
  function generateBrickWallSet(size) {
    var s = size || 512;
    var pack = createTripleCanvases(s);
    var dCol = pack.ctxCol.createImageData(s, s);
    var dBump = pack.ctxBump.createImageData(s, s);
    var dRough = pack.ctxRough.createImageData(s, s);
    var col = dCol.data;
    var bmp = dBump.data;
    var rgh = dRough.data;

    var cols = 8;
    var rows = 16;
    for (var y = 0; y < s; y++) {
      var v = y / s;
      var rowF = v * rows;
      var rIdx = Math.floor(rowF);
      var fy = rowF - rIdx;
      var off = (rIdx & 1) * 0.5;
      for (var x = 0; x < s; x++) {
        var u = x / s;
        var colF = u * cols + off;
        var cIdx = Math.floor(colF);
        var fx = colF - cIdx;

        var bSeed = hash2D(cIdx, rIdx, 16, 401);
        var bBurn = hash2D(cIdx, rIdx, 16, 419);
        var ex = Math.min(fx, 1 - fx);
        var ey = Math.min(fy, 1 - fy);
        var mortar = ex < 0.055 || ey < 0.09 ? 1 : 0;
        var lip = Math.min(ex / 0.08, ey / 0.12, 1);
        var grain = fbm2D(u, v, 20, 3, 433);

        var r, g, b, bv, rv;
        if (mortar) {
          r = 152 + (grain - 0.5) * 28;
          g = 144 + (grain - 0.5) * 26;
          b = 132 + (grain - 0.5) * 24;
          bv = 48 + grain * 24;
          rv = 232;
        } else {
          r = 138 + bSeed * 42 - bBurn * 26 + (grain - 0.5) * 26;
          g = 62 + bSeed * 22 - bBurn * 14 + (grain - 0.5) * 18;
          b = 45 + bSeed * 15 - bBurn * 10 + (grain - 0.5) * 14;
          bv = 135 + lip * 85 + (grain - 0.5) * 35;
          rv = 185 + (grain - 0.5) * 32;
        }

        var p = (y * s + x) * 4;
        col[p] = clampByte(r);
        col[p + 1] = clampByte(g);
        col[p + 2] = clampByte(b);
        col[p + 3] = 255;
        bmp[p] = bmp[p + 1] = bmp[p + 2] = clampByte(bv);
        bmp[p + 3] = 255;
        rgh[p] = rgh[p + 1] = rgh[p + 2] = clampByte(rv);
        rgh[p + 3] = 255;
      }
    }
    return commitTriple(pack, 2, 2, dCol, dBump, dRough);
  }

  // 3. 天然木目テクスチャ (512x512)
  function generateWoodGrainSet(size) {
    var s = size || 512;
    var pack = createTripleCanvases(s);
    var dCol = pack.ctxCol.createImageData(s, s);
    var dBump = pack.ctxBump.createImageData(s, s);
    var dRough = pack.ctxRough.createImageData(s, s);
    var col = dCol.data;
    var bmp = dBump.data;
    var rgh = dRough.data;

    for (var y = 0; y < s; y++) {
      var v = y / s;
      var plankIdx = Math.floor(v * 6);
      var plankEdge = Math.min((v * 6) % 1, 1 - ((v * 6) % 1));
      var seam = plankEdge < 0.03 ? plankEdge / 0.03 : 1;
      var pTone = hash2D(plankIdx, 1, 12, 509);

      for (var x = 0; x < s; x++) {
        var u = x / s;
        var turb = fbm2D(u * 0.5, v * 2.0, 8, 3, 521);
        var ring = 0.5 + 0.5 * Math.sin((v * 26 + turb * 5.2 + pTone * 3) * Math.PI * 2);
        var fiber = valueNoise2D(u, v * 4, 48, 547);

        var shade = 0.72 + ring * 0.28 + (fiber - 0.5) * 0.12 + (pTone - 0.5) * 0.14;
        var r = 132 * shade * (0.45 + 0.55 * seam);
        var g = 84 * shade * (0.45 + 0.55 * seam);
        var b = 48 * shade * (0.45 + 0.55 * seam);

        var bv = (110 + ring * 85 + fiber * 35) * seam;
        var rv = 128 + (1 - ring) * 52 + (1 - seam) * 65;

        var p = (y * s + x) * 4;
        col[p] = clampByte(r);
        col[p + 1] = clampByte(g);
        col[p + 2] = clampByte(b);
        col[p + 3] = 255;
        bmp[p] = bmp[p + 1] = bmp[p + 2] = clampByte(bv);
        bmp[p + 3] = 255;
        rgh[p] = rgh[p + 1] = rgh[p + 2] = clampByte(rv);
        rgh[p + 3] = 255;
      }
    }
    return commitTriple(pack, 1, 1, dCol, dBump, dRough);
  }

  // 4. 彫り石材・花崗岩テクスチャ (512x512)
  function generateGraniteStoneSet(size) {
    var s = size || 512;
    var pack = createTripleCanvases(s);
    var dCol = pack.ctxCol.createImageData(s, s);
    var dBump = pack.ctxBump.createImageData(s, s);
    var dRough = pack.ctxRough.createImageData(s, s);
    var col = dCol.data;
    var bmp = dBump.data;
    var rgh = dRough.data;

    for (var y = 0; y < s; y++) {
      var v = y / s;
      for (var x = 0; x < s; x++) {
        var u = x / s;
        var macro = fbm2D(u, v, 10, 3, 601);
        var fleck = valueNoise2D(u, v, 64, 617);
        var vein = Math.abs(fbm2D(u + 0.2, v, 8, 3, 641) - 0.5);
        var veinLine = vein < 0.03 ? 0.82 : 1.0;

        var lum = (164 + (macro - 0.5) * 46 + (fleck > 0.72 ? 24 : fleck < 0.24 ? -22 : 0)) * veinLine;
        var p = (y * s + x) * 4;
        col[p] = clampByte(lum + 5);
        col[p + 1] = clampByte(lum + 2);
        col[p + 2] = clampByte(lum - 4);
        col[p + 3] = 255;

        bmp[p] = bmp[p + 1] = bmp[p + 2] = clampByte(115 + (macro - 0.5) * 90 + (fleck - 0.5) * 50);
        bmp[p + 3] = 255;
        rgh[p] = rgh[p + 1] = rgh[p + 2] = clampByte(155 + (1 - macro) * 55);
        rgh[p + 3] = 255;
      }
    }
    return commitTriple(pack, 2, 2, dCol, dBump, dRough);
  }

  // 5. 織布（衣服・傘キャンバス地）テクスチャ (512x512)
  function generateFabricWeaveSet(size) {
    var s = size || 512;
    var pack = createTripleCanvases(s);
    var dCol = pack.ctxCol.createImageData(s, s);
    var dBump = pack.ctxBump.createImageData(s, s);
    var dRough = pack.ctxRough.createImageData(s, s);
    var col = dCol.data;
    var bmp = dBump.data;
    var rgh = dRough.data;

    for (var y = 0; y < s; y++) {
      var v = y / s;
      var wy = Math.sin(y * 0.62);
      for (var x = 0; x < s; x++) {
        var u = x / s;
        var wx = Math.sin(x * 0.62);
        var cross = (((x >> 2) + (y >> 2)) & 1) ? 0.55 + 0.45 * wx : 0.55 + 0.45 * wy;
        var fold = fbm2D(u, v, 8, 3, 709);

        var lum = 196 + cross * 34 + (fold - 0.5) * 28;
        var p = (y * s + x) * 4;
        col[p] = col[p + 1] = col[p + 2] = clampByte(lum);
        col[p + 3] = 255;

        bmp[p] = bmp[p + 1] = bmp[p + 2] = clampByte(95 + cross * 110 + (fold - 0.5) * 35);
        bmp[p + 3] = 255;
        rgh[p] = rgh[p + 1] = rgh[p + 2] = clampByte(205 - cross * 25);
        rgh[p + 3] = 255;
      }
    }
    return commitTriple(pack, 2, 2, dCol, dBump, dRough);
  }

  // 5b. パン屋オーニング用ストライプ織布テクスチャ (512x512)
  function generateStripedAwningSet(size) {
    var s = size || 512;
    var pack = createTripleCanvases(s);
    var dCol = pack.ctxCol.createImageData(s, s);
    var dBump = pack.ctxBump.createImageData(s, s);
    var dRough = pack.ctxRough.createImageData(s, s);
    var col = dCol.data;
    var bmp = dBump.data;
    var rgh = dRough.data;

    for (var y = 0; y < s; y++) {
      var v = y / s;
      for (var x = 0; x < s; x++) {
        var u = x / s;
        var stripe = Math.floor(u * 10) % 2 === 0;
        var cross = (((x >> 2) + (y >> 2)) & 1) ? 1 : 0.86;
        var fold = fbm2D(u, v, 8, 2, 733);
        var sh = (0.88 + fold * 0.22) * cross;

        var r = (stripe ? 176 : 234) * sh;
        var g = (stripe ? 50 : 222) * sh;
        var b = (stripe ? 42 : 198) * sh;

        var p = (y * s + x) * 4;
        col[p] = clampByte(r);
        col[p + 1] = clampByte(g);
        col[p + 2] = clampByte(b);
        col[p + 3] = 255;
        bmp[p] = bmp[p + 1] = bmp[p + 2] = clampByte(110 + cross * 95);
        bmp[p + 3] = 255;
        rgh[p] = rgh[p + 1] = rgh[p + 2] = clampByte(212);
        rgh[p + 3] = 255;
      }
    }
    return commitTriple(pack, 1, 1, dCol, dBump, dRough);
  }

  // 6. ヘアライン金属テクスチャ (512x512)
  function generateBrushedMetalSet(size) {
    var s = size || 512;
    var pack = createTripleCanvases(s);
    var dCol = pack.ctxCol.createImageData(s, s);
    var dBump = pack.ctxBump.createImageData(s, s);
    var dRough = pack.ctxRough.createImageData(s, s);
    var col = dCol.data;
    var bmp = dBump.data;
    var rgh = dRough.data;

    for (var y = 0; y < s; y++) {
      var v = y / s;
      var streakRow = hash2D(1, y, s, 811);
      for (var x = 0; x < s; x++) {
        var u = x / s;
        var brush = valueNoise2D(u * 0.25, v * 6.0, 32, 823) * 0.6 + streakRow * 0.4;
        var sheen = 0.85 + 0.15 * Math.sin((u + v * 0.4) * Math.PI * 4);
        var border = Math.min(u, 1 - u, v, 1 - v) < 0.025 ? 0.78 : 1.0;

        var lum = (182 + (brush - 0.5) * 44) * sheen * border;
        var p = (y * s + x) * 4;
        col[p] = clampByte(lum);
        col[p + 1] = clampByte(lum + 3);
        col[p + 2] = clampByte(lum + 8);
        col[p + 3] = 255;

        bmp[p] = bmp[p + 1] = bmp[p + 2] = clampByte((120 + (brush - 0.5) * 70) * border);
        bmp[p + 3] = 255;
        rgh[p] = rgh[p + 1] = rgh[p + 2] = clampByte(68 + brush * 58);
        rgh[p + 3] = 255;
      }
    }
    return commitTriple(pack, 1, 1, dCol, dBump, dRough);
  }

  // 7. 植え込み・草葉テクスチャ (512x512)
  function generateFoliageLeafSet(size) {
    var s = size || 512;
    var pack = createTripleCanvases(s);
    var dCol = pack.ctxCol.createImageData(s, s);
    var dBump = pack.ctxBump.createImageData(s, s);
    var dRough = pack.ctxRough.createImageData(s, s);
    var col = dCol.data;
    var bmp = dBump.data;
    var rgh = dRough.data;

    for (var y = 0; y < s; y++) {
      var v = y / s;
      for (var x = 0; x < s; x++) {
        var u = x / s;
        var canopy = fbm2D(u, v, 12, 3, 907);
        var leaf = valueNoise2D(u, v, 40, 919);
        var highlight = leaf > 0.62 ? (leaf - 0.62) * 1.4 : 0;

        var r = 34 + canopy * 34 + highlight * 42;
        var g = 78 + canopy * 62 + highlight * 56;
        var b = 44 + canopy * 28 + highlight * 18;

        var p = (y * s + x) * 4;
        col[p] = clampByte(r);
        col[p + 1] = clampByte(g);
        col[p + 2] = clampByte(b);
        col[p + 3] = 255;

        bmp[p] = bmp[p + 1] = bmp[p + 2] = clampByte(75 + leaf * 145);
        bmp[p + 3] = 255;
        rgh[p] = rgh[p + 1] = rgh[p + 2] = clampByte(150 - highlight * 65);
        rgh[p + 3] = 255;
      }
    }
    return commitTriple(pack, 2, 2, dCol, dBump, dRough);
  }

  // 8. 水たまり・水面リップルテクスチャ (512x512)
  function generateWaterPuddleSet(size) {
    var s = size || 512;
    var pack = createTripleCanvases(s);
    var dCol = pack.ctxCol.createImageData(s, s);
    var dBump = pack.ctxBump.createImageData(s, s);
    var dRough = pack.ctxRough.createImageData(s, s);
    var col = dCol.data;
    var bmp = dBump.data;
    var rgh = dRough.data;

    var centers = [
      [0.32, 0.36, 26],
      [0.68, 0.58, 32],
      [0.48, 0.74, 22]
    ];
    for (var y = 0; y < s; y++) {
      var v = y / s;
      for (var x = 0; x < s; x++) {
        var u = x / s;
        var wave = 0;
        for (var i = 0; i < centers.length; i++) {
          var dx = u - centers[i][0];
          var dy = v - centers[i][1];
          var d = Math.hypot(dx, dy);
          wave += Math.sin(d * centers[i][2] * Math.PI * 2) * Math.exp(-d * 5.2);
        }
        var n = fbm2D(u, v, 10, 2, 977);
        var crest = 0.5 + wave * 0.25 + (n - 0.5) * 0.15;

        var p = (y * s + x) * 4;
        col[p] = clampByte(54 + crest * 42);
        col[p + 1] = clampByte(78 + crest * 52);
        col[p + 2] = clampByte(104 + crest * 64);
        col[p + 3] = 255;

        bmp[p] = bmp[p + 1] = bmp[p + 2] = clampByte(128 + wave * 90);
        bmp[p + 3] = 255;
        rgh[p] = rgh[p + 1] = rgh[p + 2] = clampByte(22 + (1 - crest) * 24);
        rgh[p + 3] = 255;
      }
    }
    return commitTriple(pack, 1, 1, dCol, dBump, dRough);
  }

  // 9. 焼き立てパンクラスト（クープ入り）テクスチャ (512x512)
  function generateBreadCrustSet(size) {
    var s = size || 512;
    var pack = createTripleCanvases(s);
    var dCol = pack.ctxCol.createImageData(s, s);
    var dBump = pack.ctxBump.createImageData(s, s);
    var dRough = pack.ctxRough.createImageData(s, s);
    var col = dCol.data;
    var bmp = dBump.data;
    var rgh = dRough.data;

    for (var y = 0; y < s; y++) {
      var v = y / s;
      for (var x = 0; x < s; x++) {
        var u = x / s;
        var diag = ((u * 4 + v * 2) % 1 + 1) % 1;
        var coupe = diag < 0.18 ? Math.sin((diag / 0.18) * Math.PI) : 0;
        var crumb = fbm2D(u, v, 18, 3, 1013);

        var r = 198 + coupe * 44 + (crumb - 0.5) * 34;
        var g = 132 + coupe * 68 + (crumb - 0.5) * 28;
        var b = 52 + coupe * 72 + (crumb - 0.5) * 20;

        var p = (y * s + x) * 4;
        col[p] = clampByte(r);
        col[p + 1] = clampByte(g);
        col[p + 2] = clampByte(b);
        col[p + 3] = 255;

        bmp[p] = bmp[p + 1] = bmp[p + 2] = clampByte(150 - coupe * 65 + (crumb - 0.5) * 55);
        bmp[p + 3] = 255;
        rgh[p] = rgh[p + 1] = rgh[p + 2] = clampByte(108 + coupe * 85);
        rgh[p + 3] = 255;
      }
    }
    return commitTriple(pack, 1, 1, dCol, dBump, dRough);
  }

  // 10. キャラクター肌・粘土フィギュア微細粒子テクスチャ (512x512)
  function generateCeramicDollSet(size) {
    var s = size || 512;
    var pack = createTripleCanvases(s);
    var dCol = pack.ctxCol.createImageData(s, s);
    var dBump = pack.ctxBump.createImageData(s, s);
    var dRough = pack.ctxRough.createImageData(s, s);
    var col = dCol.data;
    var bmp = dBump.data;
    var rgh = dRough.data;

    for (var y = 0; y < s; y++) {
      var v = y / s;
      for (var x = 0; x < s; x++) {
        var u = x / s;
        var grain = fbm2D(u, v, 16, 2, 1087);
        var lum = 236 + (grain - 0.5) * 20;
        var p = (y * s + x) * 4;
        col[p] = clampByte(lum + 3);
        col[p + 1] = clampByte(lum);
        col[p + 2] = clampByte(lum - 3);
        col[p + 3] = 255;

        bmp[p] = bmp[p + 1] = bmp[p + 2] = clampByte(120 + (grain - 0.5) * 40);
        bmp[p + 3] = 255;
        rgh[p] = rgh[p + 1] = rgh[p + 2] = clampByte(135 + (grain - 0.5) * 35);
        rgh[p + 3] = 255;
      }
    }
    return commitTriple(pack, 1, 1, dCol, dBump, dRough);
  }

  // 接地部の接触影（Contact AO）ラジアルテクスチャ (512x512)
  function generateContactAOTexture(size) {
    var s = size || 512;
    var c = document.createElement('canvas');
    c.width = c.height = s;
    var ctx = c.getContext('2d');
    var grad = ctx.createRadialGradient(s * 0.5, s * 0.5, s * 0.04, s * 0.5, s * 0.5, s * 0.49);
    grad.addColorStop(0.0, 'rgba(14, 18, 26, 0.68)');
    grad.addColorStop(0.45, 'rgba(16, 21, 30, 0.36)');
    grad.addColorStop(0.78, 'rgba(18, 24, 34, 0.11)');
    grad.addColorStop(1.0, 'rgba(18, 24, 34, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, s, s);
    return makeCanvasTexture(c, true, 1, 1);
  }

  // 視線コーンの自然なグラデーションテクスチャ (512x512)
  function generateGazeConeTexture(size) {
    var s = size || 512;
    var c = document.createElement('canvas');
    c.width = c.height = s;
    var ctx = c.getContext('2d');
    var img = ctx.createImageData(s, s);
    var d = img.data;
    for (var y = 0; y < s; y++) {
      var v = y / (s - 1); // 0 near eyes -> 1 far edge
      for (var x = 0; x < s; x++) {
        var u = (x / (s - 1)) * 2 - 1; // -1..1 across cone width
        var radialFade = Math.pow(Math.max(0, 1 - v), 0.72) * (v < 0.06 ? v / 0.06 : 1);
        var sideFade = Math.pow(Math.max(0, 1 - u * u), 0.65);
        var ripple = 0.9 + 0.1 * Math.sin(v * Math.PI * 10);
        var alpha = clampByte(radialFade * sideFade * ripple * 225);
        var p = (y * s + x) * 4;
        d[p] = 255;
        d[p + 1] = 248;
        d[p + 2] = 230;
        d[p + 3] = alpha;
      }
    }
    ctx.putImageData(img, 0, 0);
    var tex = makeCanvasTexture(c, true, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  // 空ドーム用多段グラデーションテクスチャ (512x512)
  function generateSkyGradientTexture(size) {
    var s = size || 512;
    var c = document.createElement('canvas');
    c.width = c.height = s;
    var ctx = c.getContext('2d');
    var grad = ctx.createLinearGradient(0, 0, 0, s);
    grad.addColorStop(0.0, '#1f2d46');
    grad.addColorStop(0.32, '#3c5372');
    grad.addColorStop(0.56, '#6f879e');
    grad.addColorStop(0.74, '#b89f84');
    grad.addColorStop(0.88, '#7a7f88');
    grad.addColorStop(1.0, '#3e4856');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, s, s);

    // 柔らかな雲層の濃淡をノイズ加算
    var img = ctx.getImageData(0, 0, s, s);
    var d = img.data;
    for (var y = 0; y < s; y++) {
      var v = y / s;
      var cloudBand = Math.exp(-Math.pow((v - 0.52) * 4.5, 2));
      for (var x = 0; x < s; x++) {
        var u = x / s;
        var cl = fbm2D(u, v * 2, 8, 3, 1201);
        var boost = (cl - 0.45) * 34 * cloudBand;
        var p = (y * s + x) * 4;
        d[p] = clampByte(d[p] + boost * 1.05);
        d[p + 1] = clampByte(d[p + 1] + boost * 0.98);
        d[p + 2] = clampByte(d[p + 2] + boost * 0.9);
      }
    }
    ctx.putImageData(img, 0, 0);
    return makeCanvasTexture(c, true, 1, 1);
  }

  root.PlazaTextures = {
    buildAll: function () {
      return {
        cobbleGround: generateCobbleGroundSet(1024),
        brickWall: generateBrickWallSet(512),
        woodGrain: generateWoodGrainSet(512),
        graniteStone: generateGraniteStoneSet(512),
        fabricWeave: generateFabricWeaveSet(512),
        stripedAwning: generateStripedAwningSet(512),
        brushedMetal: generateBrushedMetalSet(512),
        foliageLeaf: generateFoliageLeafSet(512),
        waterPuddle: generateWaterPuddleSet(512),
        breadCrust: generateBreadCrustSet(512),
        ceramicDoll: generateCeramicDollSet(512),
        contactAO: generateContactAOTexture(512),
        gazeCone: generateGazeConeTexture(512),
        skyGradient: generateSkyGradientTexture(512)
      };
    }
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
