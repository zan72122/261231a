/**
 * textures.js
 * 実行時プロシージャルPBRテクスチャ＆Tangent-Space法線マップ生成モジュール (v3 全面刷新・超高速版)
 * - Math.imul 32bit周期ハッシュ ＋ 事前計算周期FBMノイズLUT ＋ Int32直接書込みによる超高速生成（コールド起動でも < 300ms）
 * - 3x3 Sobel フィルタによる Tangent-Space RGB normalMap 統一
 * - 広場用・直交千鳥ピンコロ石畳 (1.80m×1.80m, 16列×18段, フラットプラトー断面, 斑岩4色, ラフネス 0.58〜0.95)
 * - 外周車道用・玄武岩ピンコロ石畳 (1.50m×1.50m, 12列×14段)
 * - 樹皮・3層複葉・釉薬陶器・腐葉土・立体籐編み・毛束フロー・遠景植生・ソフト湯気・建築深陰AO
 */
(function (root) {
  'use strict';

  var IS_LE = (function () {
    var b = new ArrayBuffer(4);
    new Uint32Array(b)[0] = 0x0a0b0c0d;
    return new Uint8Array(b)[0] === 0x0d;
  })();

  var _maxAnisotropy = 12;

  function packRGB(r, g, b) {
    var cr = r | 0; if (cr < 0) cr = 0; else if (cr > 255) cr = 255;
    var cg = g | 0; if (cg < 0) cg = 0; else if (cg > 255) cg = 255;
    var cb = b | 0; if (cb < 0) cb = 0; else if (cb > 255) cb = 255;
    return IS_LE ? (-16777216 | (cb << 16) | (cg << 8) | cr) : ((cr << 24) | (cg << 16) | (cb << 8) | 0xff);
  }

  function packRGBA(r, g, b, a) {
    var cr = r | 0; if (cr < 0) cr = 0; else if (cr > 255) cr = 255;
    var cg = g | 0; if (cg < 0) cg = 0; else if (cg > 255) cg = 255;
    var cb = b | 0; if (cb < 0) cb = 0; else if (cb > 255) cb = 255;
    var ca = a | 0; if (ca < 0) ca = 0; else if (ca > 255) ca = 255;
    return IS_LE ? ((ca << 24) | (cb << 16) | (cg << 8) | cr) : ((cr << 24) | (cg << 16) | (cb << 8) | ca);
  }

  function packGray(v) {
    var c = v | 0; if (c < 0) c = 0; else if (c > 255) c = 255;
    return IS_LE ? (-16777216 | (c * 0x010101)) : ((c * 0x01010100) | 0xff);
  }

  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function smoothstep(e0, e1, x) {
    var t = (x - e0) / (e1 - e0);
    return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
  }

  function hash2D(ix, iy, period, seed) {
    var px = ix % period;
    if (px < 0) px += period;
    var py = iy % period;
    if (py < 0) py += period;
    var h =
      Math.imul(px + 374761393, 668265263) ^
      Math.imul(py + 1274126177, 2246822519) ^
      Math.imul(seed | 1, 3266489917);
    h = Math.imul(h ^ (h >>> 15), 2246822519);
    h = Math.imul(h ^ (h >>> 13), 3266489917);
    return ((h ^ (h >>> 16)) >>> 0) * 2.3283064365386963e-10;
  }

  function hash2DP(ix, iy, periodX, periodY, seed) {
    var px = ix % periodX;
    if (px < 0) px += periodX;
    var py = iy % periodY;
    if (py < 0) py += periodY;
    var h =
      Math.imul(px + 374761393, 668265263) ^
      Math.imul(py + 1274126177, 2246822519) ^
      Math.imul(seed | 1, 3266489917);
    h = Math.imul(h ^ (h >>> 15), 2246822519);
    h = Math.imul(h ^ (h >>> 13), 3266489917);
    return ((h ^ (h >>> 16)) >>> 0) * 2.3283064365386963e-10;
  }

  function valueNoise2D(u, v, freq, seed) {
    var x = u * freq;
    var y = v * freq;
    var ix = x | 0;
    var iy = y | 0;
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

  var LUT_DIM = 512;
  var LUT_MASK = 511;
  var lutLow512 = null;
  var lutMid512 = null;
  var lutFine512 = null;
  var sinLUT = null;
  var invNormLUT = null;

  function buildUpsampledFBM512(gridDim, baseFreq, octaves, seed) {
    var gMask = gridDim - 1;
    var grid = new Float32Array(gridDim * gridDim);
    var invG = 1 / gridDim;
    for (var gy = 0; gy < gridDim; gy++) {
      var gv = gy * invG;
      var grow = gy * gridDim;
      for (var gx = 0; gx < gridDim; gx++) {
        grid[grow + gx] = fbm2D(gx * invG, gv, baseFreq, octaves, seed);
      }
    }
    var out = new Float32Array(LUT_DIM * LUT_DIM);
    var step = gridDim / LUT_DIM;
    for (var y = 0; y < LUT_DIM; y++) {
      var fy = y * step;
      var iy = fy | 0;
      var ty = fy - iy;
      var r0 = (iy & gMask) * gridDim;
      var r1 = ((iy + 1) & gMask) * gridDim;
      var outRow = y << 9;
      for (var x = 0; x < LUT_DIM; x++) {
        var fx = x * step;
        var ix = fx | 0;
        var tx = fx - ix;
        var x0 = ix & gMask;
        var x1 = (ix + 1) & gMask;
        var a = grid[r0 + x0] + (grid[r0 + x1] - grid[r0 + x0]) * tx;
        var b = grid[r1 + x0] + (grid[r1 + x1] - grid[r1 + x0]) * tx;
        out[outRow | x] = a + (b - a) * ty;
      }
    }
    return out;
  }

  function ensureNoiseLUTs() {
    if (lutLow512) return;
    lutLow512 = buildUpsampledFBM512(64, 4, 3, 101);
    lutMid512 = buildUpsampledFBM512(128, 16, 3, 313);
    lutFine512 = buildUpsampledFBM512(256, 32, 2, 619);
    sinLUT = new Float32Array(1024);
    for (var i = 0; i < 1024; i++) {
      sinLUT[i] = Math.sin((i / 1024) * Math.PI * 2);
    }
    invNormLUT = new Float32Array(4096);
    for (var j = 0; j < 4096; j++) {
      invNormLUT[j] = 127.0 / Math.sqrt((j * (8.0 / 4095.0)) + 1.0);
    }
  }

  function fastSin01(turn) {
    return sinLUT[((turn * 1024) | 0) & 1023];
  }

  function heightToNormalImageData(heightFloat32, size, strength) {
    var c = document.createElement('canvas');
    c.width = c.height = size;
    var ctx = c.getContext('2d');
    var scratch = getScratchImageData(ctx, size);
    var img = scratch.norm;
    var out32 = scratch.norm32;
    var mask = size - 1;
    var k = strength * 0.25;
    var flatNormal = packRGB(128, 128, 255);

    for (var y = 0; y < size; y++) {
      var r0 = ((y - 1) & mask) * size;
      var r1 = y * size;
      var r2 = ((y + 1) & mask) * size;

      for (var x = 0; x < size; x++) {
        var xm = (x - 1) & mask;
        var xp = (x + 1) & mask;

        var tl = heightFloat32[r0 + xm];
        var tr = heightFloat32[r0 + xp];
        var bl = heightFloat32[r2 + xm];
        var br = heightFloat32[r2 + xp];

        var dX = (tr - tl + (heightFloat32[r1 + xp] - heightFloat32[r1 + xm]) * 2 + br - bl) * k;
        var dY = (bl - tl + (heightFloat32[r2 + x] - heightFloat32[r0 + x]) * 2 + br - tr) * k;
        var gSq = dX * dX + dY * dY;

        if (gSq < 1e-6) {
          out32[r1 + x] = flatNormal;
        } else {
          var inv127 = 127.0 / Math.sqrt(gSq + 1.0);
          var nr = (128.5 - dX * inv127) | 0;
          var ng = (128.5 + dY * inv127) | 0;
          var nb = (128.5 + inv127) | 0;
          if (nr < 0) nr = 0; else if (nr > 255) nr = 255;
          if (ng < 0) ng = 0; else if (ng > 255) ng = 255;
          if (nb < 0) nb = 0; else if (nb > 255) nb = 255;
          out32[r1 + x] = IS_LE ? (-16777216 | (nb << 16) | (ng << 8) | nr) : ((nr << 24) | (ng << 16) | (nb << 8) | 255);
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    return { canvas: c, imageData: img };
  }

  function makeCanvasTexture(canvas, isColor, repeatX, repeatY) {
    var tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX || 1, repeatY || 1);
    tex.anisotropy = _maxAnisotropy;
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

  var _sharedHeight = null;
  var _scratchImgBySize = {};

  function getSharedHeightBuffer(len) {
    if (!_sharedHeight || _sharedHeight.length < len) {
      _sharedHeight = new Float32Array(1024 * 1024);
    }
    return _sharedHeight.subarray(0, len);
  }

  function getScratchImageData(ctx, size) {
    var entry = _scratchImgBySize[size];
    if (!entry) {
      var dCol = ctx.createImageData(size, size);
      var dRough = ctx.createImageData(size, size);
      var dNorm = ctx.createImageData(size, size);
      entry = {
        col: dCol,
        rough: dRough,
        norm: dNorm,
        col32: new Int32Array(dCol.data.buffer),
        rgh32: new Int32Array(dRough.data.buffer),
        norm32: new Int32Array(dNorm.data.buffer)
      };
      _scratchImgBySize[size] = entry;
    }
    return entry;
  }

  function createPBRBuffers(size) {
    var cCol = document.createElement('canvas');
    var cRough = document.createElement('canvas');
    cCol.width = cRough.width = size;
    cCol.height = cRough.height = size;
    var ctxCol = cCol.getContext('2d');
    var ctxRough = cRough.getContext('2d');
    var sc = getScratchImageData(ctxCol, size);
    return {
      size: size,
      cCol: cCol,
      cRough: cRough,
      ctxCol: ctxCol,
      ctxRough: ctxRough,
      dCol: sc.col,
      dRough: sc.rough,
      col32: sc.col32,
      rgh32: sc.rgh32,
      height: getSharedHeightBuffer(size * size)
    };
  }

  function finalizePBRSet(buf, normalStrength, repX, repY) {
    buf.ctxCol.putImageData(buf.dCol, 0, 0);
    buf.ctxRough.putImageData(buf.dRough, 0, 0);
    var normRes = heightToNormalImageData(buf.height, buf.size, normalStrength);
    var rx = repX || 1;
    var ry = repY || 1;
    return {
      map: makeCanvasTexture(buf.cCol, true, rx, ry),
      normalMap: makeCanvasTexture(normRes.canvas, false, rx, ry),
      roughnessMap: makeCanvasTexture(buf.cRough, false, rx, ry)
    };
  }

  function buildCellTable(cols, rows, seed) {
    var arr = new Float32Array(cols * rows);
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        arr[r * cols + c] = hash2DP(c, r, cols, rows, seed);
      }
    }
    return arr;
  }

  // 1a. 広場用・水平直交千鳥ピンコロ石畳 (cobbleGround: 1024x1024, 実寸 1.80m x 1.80m = 16列x18段, 石実寸 11.25cm x 10.0cm)
  function generateCobbleGroundSet(size) {
    var s = size || 1024;
    var buf = createPBRBuffers(s);
    var col32 = buf.col32;
    var rgh32 = buf.rgh32;
    var hgt = buf.height;
    var invS = 1 / s;
    var cols = 16;
    var rows = 18;
    var tType = buildCellTable(cols, rows, 31);
    var tLum = buildCellTable(cols, rows, 73);
    var tTilt = buildCellTable(cols, rows, 127);
    var tTiltSlope = buildCellTable(cols, rows, 193);

    var pR = [120, 131, 99, 139];
    var pG = [113, 116, 107, 127];
    var pB = [106, 103, 116, 113];
    var invSlopeSpan = 1.0 / (0.125 - 0.038);
    var invWetSpan = 1.0 / (0.74 - 0.48);

    var uColsByX = new Float32Array(s);
    for (var xi = 0; xi < s; xi++) uColsByX[xi] = xi * invS * cols + 32.0;

    for (var y = 0; y < s; y++) {
      var vRows = y * invS * rows + 36.0;
      var rowOff = y * s;
      var ly0 = ((y >> 1) & LUT_MASK) << 9;
      var ly2 = (y & LUT_MASK) << 9;
      var lyWet = (((y >> 1) + 217) & LUT_MASK) << 9;

      for (var x = 0; x < s; x++) {
        var lx0 = (x >> 1) & LUT_MASK;
        var lx2 = x & LUT_MASK;

        var nLow = lutLow512[ly0 | lx0];
        var nMid = lutMid512[ly2 | lx2];
        var nFine = lutFine512[ly2 | lx2];
        var wetNoise = lutLow512[lyWet | ((lx0 + 163) & LUT_MASK)];

        var rowF = vRows + (nLow - 0.5) * 0.044;
        var rIdx = rowF | 0;
        var fy = rowF - rIdx;

        var colF = uColsByX[x] + (rIdx & 1) * 0.5 + (nMid - 0.5) * 0.056;
        var cIdx = colF | 0;
        var fu = colF - cIdx;

        var cellKey = (rIdx % 18) * 16 + (cIdx & 15);
        var stoneType = tType[cellKey];
        var stoneLum = tLum[cellKey];
        var stoneTilt = tTilt[cellKey];
        var stoneSlope = tTiltSlope[cellKey];

        var edgeU = fu < 0.5 ? fu : 1 - fu;
        var edgeV = fy < 0.5 ? fy : 1 - fy;
        var cTrim = (edgeU < 0.082 && edgeV < 0.082) ? (0.082 - edgeU) * (0.082 - edgeV) * 3.8 : 0;
        var minEdge = (edgeU < edgeV ? edgeU : edgeV) - cTrim;

        var stoneMask;
        if (minEdge <= 0.038) stoneMask = 0;
        else if (minEdge >= 0.125) stoneMask = 1;
        else {
          var smt = (minEdge - 0.038) * invSlopeSpan;
          stoneMask = smt * smt * (3 - 2 * smt);
        }
        var invMask = 1 - stoneMask;

        var cSlot = stoneType < 0.25 ? 0 : stoneType < 0.50 ? 1 : stoneType < 0.75 ? 2 : 3;
        var toneScale = 0.89 + stoneLum * 0.22 + (nFine - 0.5) * 0.05;

        var wetMask;
        if (wetNoise <= 0.48) wetMask = 0;
        else if (wetNoise >= 0.74) wetMask = 1;
        else {
          var wmt = (wetNoise - 0.48) * invWetSpan;
          wetMask = wmt * wmt * (3 - 2 * wmt);
        }

        var mortarLum = 38 + nFine * 16;
        var wetScale = 1.0 - wetMask * 0.10;
        var tsMask = toneScale * stoneMask;

        var r = (pR[cSlot] * tsMask + mortarLum * invMask) * wetScale;
        var g = (pG[cSlot] * tsMask + (mortarLum - 1) * invMask) * wetScale;
        var b = (pB[cSlot] * tsMask + (mortarLum + 2) * invMask) * (1.0 - wetMask * 0.08);

        var planarTilt = (stoneTilt - 0.5) * 0.034 + (stoneSlope - 0.5) * ((fu - 0.5) * 0.016 + (fy - 0.5) * 0.014);
        var plateauH = 0.74 + planarTilt + (nFine - 0.5) * 0.064;
        var mortarH = 0.18 + (nFine - 0.5) * 0.018;

        var idx = rowOff + x;
        hgt[idx] = mortarH * invMask + plateauH * stoneMask;

        var dryStoneRough = 0.76 + nFine * 0.10;
        var wetStoneRough = 0.58 + nMid * 0.08;
        var finalRough = (dryStoneRough + (wetStoneRough - dryStoneRough) * wetMask) * stoneMask + 0.95 * invMask;

        col32[idx] = packRGB(r, g, b);
        rgh32[idx] = packGray(finalRough * 255);
      }
    }
    return finalizePBRSet(buf, 1.35, 1, 1);
  }

  // 1b. 外周車道専用・暗青灰玄武岩ピンコロ石畳 (streetBasaltCobble: 512x512, 実寸 1.50m x 1.50m = 12列x14段)
  function generateStreetBasaltCobbleSet(size) {
    var s = size || 512;
    var buf = createPBRBuffers(s);
    var col32 = buf.col32;
    var rgh32 = buf.rgh32;
    var hgt = buf.height;
    var invS = 1 / s;
    var cols = 12;
    var rows = 14;
    var tType = buildCellTable(cols, rows, 59);
    var tLum = buildCellTable(cols, rows, 103);
    var tTilt = buildCellTable(cols, rows, 179);

    var bR = [70, 77, 84, 91];
    var bG = [78, 86, 93, 100];
    var bB = [88, 96, 104, 111];
    var invSlope = 1.0 / (0.132 - 0.040);

    for (var y = 0; y < s; y++) {
      var vRows = y * invS * rows + 28.0;
      var rowOff = y * s;
      var ly = (y & LUT_MASK) << 9;
      var lyWet = ((y + 173) & LUT_MASK) << 9;

      for (var x = 0; x < s; x++) {
        var lx = x & LUT_MASK;
        var nLow = lutLow512[ly | lx];
        var nMid = lutMid512[ly | lx];
        var nFine = lutFine512[ly | lx];
        var wetNoise = lutLow512[lyWet | ((lx + 97) & LUT_MASK)];

        var rowF = vRows + (nLow - 0.5) * 0.042;
        var rIdx = rowF | 0;
        var fy = rowF - rIdx;

        var colF = x * invS * cols + (rIdx & 1) * 0.5 + (nMid - 0.5) * 0.050 + 24.0;
        var cIdx = colF | 0;
        var fu = colF - cIdx;

        var cellKey = (rIdx % 14) * 12 + (cIdx % 12);
        var st = tType[cellKey];
        var sl = tLum[cellKey];
        var stilt = tTilt[cellKey];

        var edgeU = fu < 0.5 ? fu : 1 - fu;
        var edgeV = fy < 0.5 ? fy : 1 - fy;
        var cTrim = (edgeU < 0.085 && edgeV < 0.085) ? (0.085 - edgeU) * (0.085 - edgeV) * 3.8 : 0;
        var minEdge = (edgeU < edgeV ? edgeU : edgeV) - cTrim;

        var stoneMask;
        if (minEdge <= 0.040) stoneMask = 0;
        else if (minEdge >= 0.132) stoneMask = 1;
        else {
          var t = (minEdge - 0.040) * invSlope;
          stoneMask = t * t * (3 - 2 * t);
        }
        var invMask = 1 - stoneMask;

        var slot = st < 0.28 ? 0 : st < 0.54 ? 1 : st < 0.78 ? 2 : 3;
        var tone = (0.90 + sl * 0.20 + (nFine - 0.5) * 0.05) * stoneMask;
        var wetMask = wetNoise <= 0.45 ? 0 : wetNoise >= 0.72 ? 1 : smoothstep(0.45, 0.72, wetNoise);
        var mortar = 27 + nFine * 11;
        var wetDark = 1.0 - wetMask * 0.11;

        var idx = rowOff + x;
        hgt[idx] = 0.17 * invMask + (0.73 + (stilt - 0.5) * 0.04 + (nFine - 0.5) * 0.06) * stoneMask;
        col32[idx] = packRGB(
          (bR[slot] * tone + mortar * invMask) * wetDark,
          (bG[slot] * tone + (mortar + 1) * invMask) * wetDark,
          (bB[slot] * tone + (mortar + 4) * invMask) * wetDark
        );
        var rough = (0.80 + nFine * 0.08 - wetMask * 0.18) * stoneMask + 0.95 * invMask;
        rgh32[idx] = packGray(clamp01(rough) * 255);
      }
    }
    return finalizePBRSet(buf, 1.45, 1, 1);
  }

  // 2. 歩道帯・テラス床・花崗岩ボーダー石帯用の大判切石 (flagstoneWalk: 512x512)
  function generateFlagstoneWalkSet(size) {
    var s = size || 512;
    var buf = createPBRBuffers(s);
    var col32 = buf.col32;
    var rgh32 = buf.rgh32;
    var hgt = buf.height;
    var invS = 1 / s;
    var slabSeeds = buildCellTable(6, 4, 151);

    for (var y = 0; y < s; y++) {
      var rowF = y * invS * 4;
      var rIdx = rowF | 0;
      var fy = rowF - rIdx;
      var ey = fy < 0.5 ? fy : 1 - fy;
      var stag = (rIdx & 1) * 0.5;
      var rowOff = y * s;
      var ly2 = ((y << 1) & LUT_MASK) << 9;
      var lyDamp = ((y + 256) & LUT_MASK) << 9;

      for (var x = 0; x < s; x++) {
        var colF = x * invS * 3 + stag;
        var cIdx = colF | 0;
        var fx = colF - cIdx;
        var ex = (fx < 0.5 ? fx : 1 - fx) * 1.25;
        var edge = ex < ey ? ex : ey;
        var chamfer = edge >= 0.064 ? 1 : smoothstep(0.022, 0.064, edge);
        var invC = 1 - chamfer;

        var lx2 = (x << 1) & LUT_MASK;
        var macro = lutLow512[ly2 | lx2];
        var mid = lutMid512[ly2 | lx2];
        var mica = lutFine512[ly2 | lx2];
        var dampN = lutLow512[lyDamp | ((x + 102) & LUT_MASK)];
        var damp = dampN <= 0.48 ? 0 : dampN >= 0.74 ? 1 : smoothstep(0.48, 0.74, dampN);

        var slabSeed = slabSeeds[(rIdx & 3) * 6 + (cIdx % 6)];
        var sparkle = mica > 0.75 ? 16 : mica < 0.23 ? -14 : 0;
        var baseLum = 166 + (slabSeed - 0.5) * 16 + (macro - 0.5) * 18 + sparkle;
        var wetDark = 1 - damp * 0.10;

        var idx = rowOff + x;
        hgt[idx] = 0.22 * invC + chamfer * (0.74 + (mid - 0.5) * 0.06 + (mica - 0.5) * 0.04);
        col32[idx] = packRGB(
          ((baseLum + 6) * chamfer + 62 * invC) * wetDark,
          ((baseLum + 3) * chamfer + 60 * invC) * wetDark,
          ((baseLum - 3) * chamfer + 60 * invC) * wetDark
        );
        rgh32[idx] = packGray(((0.76 - damp * 0.16 + (mica - 0.5) * 0.06) * chamfer + 0.94 * invC) * 255);
      }
    }
    return finalizePBRSet(buf, 1.45, 1, 1);
  }

  // 3. 彫り石材・花崗岩 (graniteStone: 512x512)
  function generateGraniteStoneSet(size) {
    var s = size || 512;
    var buf = createPBRBuffers(s);
    var col32 = buf.col32;
    var rgh32 = buf.rgh32;
    var hgt = buf.height;

    for (var y = 0; y < s; y++) {
      var rowOff = y * s;
      var ly2 = ((y << 1) & LUT_MASK) << 9;
      var ly3 = ((y * 3) & LUT_MASK) << 9;
      for (var x = 0; x < s; x++) {
        var lx2 = (x << 1) & LUT_MASK;
        var macro = lutLow512[ly2 | lx2];
        var mid = lutMid512[ly2 | lx2];
        var fleck = lutFine512[ly3 | ((x * 3) & LUT_MASK)];
        var vein = mid > 0.478 && mid < 0.522 ? 0.90 : 1.0;

        var lum = (176 + (macro - 0.5) * 28 + (fleck > 0.72 ? 18 : fleck < 0.25 ? -16 : 0)) * vein;
        var idx = rowOff + x;
        hgt[idx] = 0.5 + (macro - 0.5) * 0.18 + (fleck - 0.5) * 0.12 - (1 - vein) * 0.14;
        col32[idx] = packRGB(lum + 5, lum + 2, lum - 4);
        rgh32[idx] = packGray((0.64 + (1 - macro) * 0.18) * 255);
      }
    }
    return finalizePBRSet(buf, 1.55, 1, 1);
  }

  // 4. 焼きレンガ壁 (brickWall: 512x512)
  function generateBrickWallSet(size) {
    var s = size || 512;
    var buf = createPBRBuffers(s);
    var col32 = buf.col32;
    var rgh32 = buf.rgh32;
    var hgt = buf.height;
    var invS = 1 / s;
    var bSeeds = buildCellTable(12, 14, 401);
    var bBurns = buildCellTable(12, 14, 419);

    for (var y = 0; y < s; y++) {
      var rowF = y * invS * 14;
      var rIdx = rowF | 0;
      var fy = rowF - rIdx;
      var ey = fy < 0.5 ? fy : 1 - fy;
      var maskY = ey >= 0.125 ? 1 : smoothstep(0.065, 0.125, ey);
      var off = (rIdx & 1) * 0.5;
      var rowOff = y * s;
      var ly = (y & LUT_MASK) << 9;
      var ly2 = ((y << 1) & LUT_MASK) << 9;

      for (var x = 0; x < s; x++) {
        var colF = x * invS * 6 + off;
        var cIdx = colF | 0;
        var fx = colF - cIdx;
        var ex = fx < 0.5 ? fx : 1 - fx;
        var mx = ex >= 0.062 ? 1 : (ex <= 0.032 ? 0 : smoothstep(0.032, 0.062, ex));
        var brickMask = mx * maskY;
        var invM = 1 - brickMask;

        var cKey = (rIdx % 14) * 12 + (cIdx % 12);
        var bSeed = bSeeds[cKey];
        var bBurn = bBurns[cKey];
        var grain = lutFine512[ly2 | ((x << 1) & LUT_MASK)];
        var weather = lutLow512[ly | (x & LUT_MASK)];

        var tMix = clamp01(bSeed * 0.78 + (1 - bBurn) * 0.32 - 0.1);
        var br = 92 + tMix * 72 + (grain - 0.5) * 24 - (1 - weather) * 14;
        var bg = 40 + tMix * 36 + (grain - 0.5) * 16 - (1 - weather) * 8;
        var bb = 30 + tMix * 26 + (grain - 0.5) * 12 - (1 - weather) * 6;

        var mr = 148 + (grain - 0.5) * 24;
        var mg = 140 + (grain - 0.5) * 22;
        var mb = 128 + (grain - 0.5) * 20;

        var idx = rowOff + x;
        hgt[idx] = brickMask * (0.68 + (bSeed - 0.5) * 0.08 + (grain - 0.5) * 0.11) + invM * (0.14 + grain * 0.06);
        col32[idx] = packRGB(br * brickMask + mr * invM, bg * brickMask + mg * invM, bb * brickMask + mb * invM);
        rgh32[idx] = packGray(((0.76 + (grain - 0.5) * 0.12) * brickMask + 0.94 * invM) * 255);
      }
    }
    return finalizePBRSet(buf, 2.3, 1, 1);
  }

  // 5a. 切石ライムストーン積石 (townLimestone: 512x512)
  function generateTownLimestoneSet(size) {
    var s = size || 512;
    var buf = createPBRBuffers(s);
    var col32 = buf.col32;
    var rgh32 = buf.rgh32;
    var hgt = buf.height;
    var invS = 1 / s;
    var tones = buildCellTable(8, 8, 503);

    for (var y = 0; y < s; y++) {
      var rowF = y * invS * 8;
      var rIdx = rowF | 0;
      var fy = rowF - rIdx;
      var ey = fy < 0.5 ? fy : 1 - fy;
      var maskY = ey >= 0.075 ? 1 : smoothstep(0.032, 0.075, ey);
      var off = (rIdx & 1) * 0.5;
      var rowOff = y * s;
      var ly2 = ((y << 1) & LUT_MASK) << 9;

      for (var x = 0; x < s; x++) {
        var colF = x * invS * 4 + off;
        var cIdx = colF | 0;
        var fx = colF - cIdx;
        var ex = fx < 0.5 ? fx : 1 - fx;
        var mask = (ex >= 0.045 ? 1 : smoothstep(0.018, 0.045, ex)) * maskY;
        var invM = 1 - mask;

        var blockTone = tones[((rIdx & 7) << 3) | (cIdx & 7)];
        var lx2 = (x << 1) & LUT_MASK;
        var nMid = lutMid512[ly2 | lx2];
        var nFine = lutFine512[ly2 | lx2];

        var shade = 0.90 + blockTone * 0.16 + (nMid - 0.5) * 0.10 + (nFine - 0.5) * 0.06;
        var idx = rowOff + x;
        hgt[idx] = mask * (0.72 + (blockTone - 0.5) * 0.06 + (nFine - 0.5) * 0.08) + invM * 0.22;
        col32[idx] = packRGB(204 * shade * mask + 128 * invM, 193 * shade * mask + 120 * invM, 174 * shade * mask + 108 * invM);
        rgh32[idx] = packGray(((0.80 + (nMid - 0.5) * 0.08) * mask + 0.94 * invM) * 255);
      }
    }
    return finalizePBRSet(buf, 2.0, 1, 1);
  }

  // 5b. オーカー／テラコッタ漆喰コテむら壁 (townStuccoOchre: 512x512)
  function generateTownStuccoOchreSet(size) {
    var s = size || 512;
    var buf = createPBRBuffers(s);
    var col32 = buf.col32;
    var rgh32 = buf.rgh32;
    var hgt = buf.height;
    var invS = 1 / s;

    for (var y = 0; y < s; y++) {
      var rowOff = y * s;
      var ly = (y & LUT_MASK) << 9;
      var ly2 = ((y << 1) & LUT_MASK) << 9;
      for (var x = 0; x < s; x++) {
        var u = x * invS;
        var lx2 = (x << 1) & LUT_MASK;
        var nLow = lutLow512[ly | (x & LUT_MASK)];
        var nMid = lutMid512[ly2 | lx2];
        var nFine = lutFine512[ly2 | lx2];
        var trowel = fastSin01(u * 3 + nLow * 1.6) * 0.5 + 0.5;
        var shade = 0.88 + nLow * 0.16 + (trowel - 0.5) * 0.07 + (nFine - 0.5) * 0.06;

        var idx = rowOff + x;
        hgt[idx] = 0.5 + (trowel - 0.5) * 0.18 + (nMid - 0.5) * 0.14 + (nFine - 0.5) * 0.09;
        col32[idx] = packRGB(218 * shade, 198 * shade, 174 * shade);
        rgh32[idx] = packGray((0.86 + (nMid - 0.5) * 0.08) * 255);
      }
    }
    return finalizePBRSet(buf, 1.7, 1, 1);
  }

  // 5c. 波形テラコッタ瓦／スレート屋根材 (townRoofTile: 512x512)
  function generateTownRoofTileSet(size) {
    var s = size || 512;
    var buf = createPBRBuffers(s);
    var col32 = buf.col32;
    var rgh32 = buf.rgh32;
    var hgt = buf.height;
    var invS = 1 / s;
    var tileVars = buildCellTable(16, 10, 701);

    for (var y = 0; y < s; y++) {
      var rowF = y * invS * 10;
      var rIdx = rowF | 0;
      var fy = rowF - rIdx;
      var courseStep = fy >= 0.16 ? 1 : smoothstep(0.0, 0.16, fy);
      var overlapShadow = 0.60 + 0.40 * (fy >= 0.28 ? 1 : smoothstep(0.0, 0.28, fy));
      var rowOff = y * s;
      var ly2 = ((y << 1) & LUT_MASK) << 9;

      for (var x = 0; x < s; x++) {
        var colF = x * invS * 8 + (rIdx & 1) * 0.15;
        var cIdx = colF | 0;
        var fx = colF - cIdx;

        var tileVar = tileVars[(rIdx % 10) * 16 + (cIdx & 15)];
        var grain = lutFine512[ly2 | ((x << 1) & LUT_MASK)];
        var waveArch = fastSin01(fx * 0.5);

        var base = (196 + (tileVar - 0.5) * 32 + waveArch * 26 + (grain - 0.5) * 16) * overlapShadow;
        var idx = rowOff + x;
        hgt[idx] = waveArch * 0.52 + courseStep * 0.38 + (grain - 0.5) * 0.05;
        col32[idx] = packRGB(base * 1.04, base * 0.99, base * 0.95);
        rgh32[idx] = packGray((0.58 - waveArch * 0.10 + (1 - courseStep) * 0.24 + (grain - 0.5) * 0.06) * 255);
      }
    }
    return finalizePBRSet(buf, 2.9, 1, 1);
  }

  // 6a. 家具・建具用 5枚板接ぎウォールナット／オーク木目 (woodGrain: 512x512)
  function generateWoodGrainSet(size) {
    var s = size || 512;
    var buf = createPBRBuffers(s);
    var col32 = buf.col32;
    var rgh32 = buf.rgh32;
    var hgt = buf.height;
    var invS = 1 / s;
    var pTones = [0.24, 0.68, 0.41, 0.82, 0.53];

    for (var y = 0; y < s; y++) {
      var pf = y * invS * 5;
      var pIdx = pf | 0;
      var py = pf - pIdx;
      var edge = py < 0.5 ? py : 1 - py;
      var seam = edge >= 0.042 ? 1 : smoothstep(0.012, 0.042, edge);
      var pTone = pTones[pIdx % 5];
      var pShift = (pTone * 200) | 0;
      var rowOff = y * s;
      var ly2 = ((y << 1) & LUT_MASK) << 9;
      var ly5 = ((y * 5) & LUT_MASK) << 9;

      for (var x = 0; x < s; x++) {
        var turb = lutLow512[ly2 | (((x >> 1) + pShift) & LUT_MASK)];
        var ring = 0.5 + 0.5 * fastSin01(py * 5.5 + turb * 4.6 + pTone * 3.0);
        var pore = lutFine512[ly5 | (x & LUT_MASK)];
        var poreDip = pore < 0.24 ? (0.24 - pore) * 2.2 : 0;

        var shade = (0.74 + ring * 0.26 - poreDip * 0.18 + (pTone - 0.5) * 0.14) * (0.42 + 0.58 * seam);
        var idx = rowOff + x;
        hgt[idx] = seam * (0.65 + ring * 0.20 - poreDip * 0.25);
        col32[idx] = packRGB(142 * shade, 92 * shade, 54 * shade);
        rgh32[idx] = packGray(((0.40 + (1 - ring) * 0.14 + poreDip * 0.22) * seam + 0.74 * (1 - seam)) * 255);
      }
    }
    return finalizePBRSet(buf, 1.8, 1, 1);
  }

  // 6b. 街路樹・低木専用 樹皮テクスチャ (treeBark: 512x512, roughness 0.86〜0.96, Sobel 2.8)
  function generateTreeBarkSet(size) {
    var s = size || 512;
    var buf = createPBRBuffers(s);
    var col32 = buf.col32;
    var rgh32 = buf.rgh32;
    var hgt = buf.height;
    var invS = 1 / s;

    for (var y = 0; y < s; y++) {
      var rowOff = y * s;
      var lyLow = ((y >> 1) & LUT_MASK) << 9;
      var lyMid = (y & LUT_MASK) << 9;
      var lyFlake = (((y >> 1) + 149) & LUT_MASK) << 9;

      for (var x = 0; x < s; x++) {
        var u = x * invS;
        var nLow = lutLow512[lyLow | (x & LUT_MASK)];
        var nMid = lutMid512[lyMid | ((x * 3) & LUT_MASK)];
        var nFine = lutFine512[lyMid | ((x << 2) & LUT_MASK)];
        var flakeN = lutLow512[lyFlake | (((x >> 1) + 83) & LUT_MASK)] * 0.70 + lutMid512[lyFlake | (x & LUT_MASK)] * 0.30;

        var ridgeWave = 0.5 + 0.5 * fastSin01(u * 13.0 + (nLow - 0.5) * 1.45 + (nMid - 0.5) * 0.45);
        var fissure = ridgeWave <= 0.18 ? 0 : ridgeWave >= 0.58 ? 1 : smoothstep(0.18, 0.58, ridgeWave);
        var flakePlate = flakeN <= 0.56 ? 0 : flakeN >= 0.66 ? 1 : smoothstep(0.56, 0.66, flakeN);
        var moss = (1 - fissure) * (nLow > 0.60 ? (nLow >= 0.80 ? 1 : (nLow - 0.60) * 5.0) : 0) * 0.55;

        var baseR = 54 + fissure * 34;
        var baseG = 44 + fissure * 31;
        var baseB = 35 + fissure * 27;

        var mixFlake = flakePlate * (0.35 + 0.65 * fissure);
        var invF = 1 - mixFlake;
        var fn = nFine - 0.5;
        var r = baseR * invF + (122 + fn * 16) * mixFlake + fn * 12;
        var g = baseG * invF + (112 + fn * 15) * mixFlake + fn * 11;
        var b = baseB * invF + (94 + fn * 14) * mixFlake + fn * 9;

        if (moss > 0) {
          var invM = 1 - moss;
          r = r * invM + 76 * moss;
          g = g * invM + 97 * moss;
          b = b * invM + 56 * moss;
        }

        var idx = rowOff + x;
        hgt[idx] = 0.20 + fissure * 0.54 - mixFlake * 0.14 + fn * 0.12;
        col32[idx] = packRGB(r, g, b);
        rgh32[idx] = packGray((0.86 + invF * 0.06 + (1 - fissure) * 0.04) * 255);
      }
    }
    return finalizePBRSet(buf, 2.8, 1, 1);
  }

  // 7a. 撥水レインケープ・置き傘布用の高密度綾織り (fabricWeave: 512x512, roughness 0.36〜0.50)
  function generateFabricWeaveSet(size) {
    var s = size || 512;
    var buf = createPBRBuffers(s);
    var col32 = buf.col32;
    var rgh32 = buf.rgh32;
    var hgt = buf.height;
    var twillLut = [0.5, 0.853, 1.0, 0.853, 0.5, 0.146, 0.0, 0.146];

    for (var y = 0; y < s; y++) {
      var rowOff = y * s;
      var ly2 = ((y << 1) & LUT_MASK) << 9;
      var ly4 = ((y << 2) & LUT_MASK) << 9;
      var y2 = y << 1;
      for (var x = 0; x < s; x++) {
        var twill = twillLut[(x + y2) & 7];
        var fold = lutLow512[ly2 | ((x << 1) & LUT_MASK)];
        var bead = lutFine512[ly4 | ((x << 2) & LUT_MASK)];
        var dropGloss = bead > 0.82 ? (bead - 0.82) * 3.8 : 0;

        var idx = rowOff + x;
        hgt[idx] = 0.45 + twill * 0.28 + dropGloss * 0.24 + (fold - 0.5) * 0.14;
        col32[idx] = packGray(220 + twill * 18 + (fold - 0.5) * 16);
        rgh32[idx] = packGray(clamp01(0.49 - twill * 0.05 - dropGloss * 0.14) * 255);
      }
    }
    return finalizePBRSet(buf, 1.45, 2, 2);
  }

  // 7b. 大人たちの冬コート用 厚手マットウール・ヘリンボーン起毛 (woolHerringbone: 512x512, roughness 0.84〜0.94)
  function generateWoolHerringboneSet(size) {
    var s = size || 512;
    var buf = createPBRBuffers(s);
    var col32 = buf.col32;
    var rgh32 = buf.rgh32;
    var hgt = buf.height;
    var ridgeLut = new Float32Array(16);
    for (var i = 0; i < 16; i++) ridgeLut[i] = Math.sin(i * (Math.PI * 0.125));

    for (var y = 0; y < s; y++) {
      var rowOff = y * s;
      var ly2 = ((y << 1) & LUT_MASK) << 9;
      var ly4 = ((y << 2) & LUT_MASK) << 9;
      for (var x = 0; x < s; x++) {
        var ridge = ridgeLut[(((x >> 4) & 1) ? (x + y) : (x - y + s)) & 15];
        var fuzz = lutFine512[ly4 | ((x << 2) & LUT_MASK)];
        var drape = lutLow512[ly2 | ((x << 1) & LUT_MASK)];

        var idx = rowOff + x;
        hgt[idx] = 0.5 + ridge * 0.28 + (fuzz - 0.5) * 0.22;
        col32[idx] = packGray(204 + ridge * 20 + (fuzz - 0.5) * 22 + (drape - 0.5) * 16);
        rgh32[idx] = packGray(clamp01(0.89 + (fuzz - 0.5) * 0.08 - ridge * 0.02) * 255);
      }
    }
    return finalizePBRSet(buf, 2.0, 2, 2);
  }

  // 7c. 革靴・キャメル鞄・ゴム長靴用 艶革シボ (leatherGrain: 256x256, roughness 0.20〜0.28)
  function generateLeatherGrainSet(size) {
    var s = size || 256;
    var buf = createPBRBuffers(s);
    var col32 = buf.col32;
    var rgh32 = buf.rgh32;
    var hgt = buf.height;

    for (var y = 0; y < s; y++) {
      var rowOff = y * s;
      var ly = ((y << 1) & LUT_MASK) << 9;
      var ly3 = ((y * 6) & LUT_MASK) << 9;
      for (var x = 0; x < s; x++) {
        var pebble = lutFine512[ly3 | ((x * 6) & LUT_MASK)];
        var sheen = lutMid512[ly | ((x << 1) & LUT_MASK)];
        var idx = rowOff + x;
        hgt[idx] = 0.5 + (pebble - 0.5) * 0.28;
        col32[idx] = packGray(214 + (pebble - 0.5) * 20 + (sheen - 0.5) * 12);
        rgh32[idx] = packGray((0.20 + (1 - pebble) * 0.08) * 255);
      }
    }
    return finalizePBRSet(buf, 1.15, 2, 2);
  }

  // 7d. マルシェかご・パン陳列かご・自転車前かご用 立体籐編み網代 (rattanWeave: 256x256, Sobel 2.4, roughness 0.58〜0.82)
  function generateRattanWeaveSet(size) {
    var s = size || 256;
    var buf = createPBRBuffers(s);
    var col32 = buf.col32;
    var rgh32 = buf.rgh32;
    var hgt = buf.height;
    var invS = 1 / s;
    var strands = 12;
    var shadeTbl = buildCellTable(12, 12, 829);

    for (var y = 0; y < s; y++) {
      var vf = y * invS * strands;
      var vi = vf | 0;
      var vy = vf - vi;
      var sinVy = fastSin01(vy * 0.5);
      var rowOff = y * s;
      var ly = ((y << 1) & LUT_MASK) << 9;

      for (var x = 0; x < s; x++) {
        var uf = x * invS * strands;
        var ui = uf | 0;
        var ux = uf - ui;
        var sinUx = fastSin01(ux * 0.5);

        var overH = ((ui + vi) & 1) === 0;
        var profCross = overH ? sinVy : sinUx;
        var profAlong = overH ? (0.72 + 0.28 * sinUx) : (0.72 + 0.28 * sinVy);
        var reedMask = profCross <= 0.08 ? 0 : profCross >= 0.26 ? 1 : smoothstep(0.08, 0.26, profCross);
        var arch = profCross * profAlong;

        var fiber = lutFine512[ly | (((x << 1) + (overH ? 37 : 129)) & LUT_MASK)];
        var shadeVar = shadeTbl[(overH ? vi : ui) * 12 + (overH ? (ui >> 1) : (vi >> 1))];

        var idx = rowOff + x;
        var invR = 1 - reedMask;
        hgt[idx] = 0.12 * invR + reedMask * (0.34 + arch * 0.56 + (fiber - 0.5) * 0.08);
        var lum = (162 + arch * 68 + (shadeVar - 0.5) * 22 + (fiber - 0.5) * 16) * reedMask + 64 * invR;
        col32[idx] = packRGB(lum * 1.04, lum * 0.98, lum * 0.88);
        var rgh = (0.78 - arch * 0.20 + (fiber - 0.5) * 0.06) * reedMask + 0.92 * invR;
        rgh32[idx] = packGray(clamp01(rgh) * 255);
      }
    }
    return finalizePBRSet(buf, 2.4, 2, 2);
  }

  // 8. パン屋オーニング用 太縞キャンバス地 (stripedAwning: 512x512)
  function generateStripedAwningSet(size) {
    var s = size || 512;
    var buf = createPBRBuffers(s);
    var col32 = buf.col32;
    var rgh32 = buf.rgh32;
    var hgt = buf.height;
    var invS = 1 / s;

    for (var y = 0; y < s; y++) {
      var v = y * invS;
      var rowOff = y * s;
      var rainDamp = v > 0.68 ? smoothstep(0.68, 0.98, v) * 0.16 : 0;
      var ly = (y & LUT_MASK) << 9;
      var ly2 = ((y << 1) & LUT_MASK) << 9;

      for (var x = 0; x < s; x++) {
        var su = x * invS * 10;
        var sIdx = su | 0;
        var sf = su - sIdx;
        var isRed = (sIdx & 1) === 0;
        var sfEdge = sf < 0.5 ? sf : 1 - sf;
        var stitchGroove = sfEdge >= 0.045 ? 1 : smoothstep(0.015, 0.045, sfEdge);

        var weave = (((x >> 1) + (y >> 1)) & 1) ? 1.0 : 0.92;
        var fold = lutLow512[ly2 | ((x << 1) & LUT_MASK)];
        var dampNoise = rainDamp > 0 ? rainDamp * (0.7 + 0.6 * lutMid512[ly | ((x << 1) & LUT_MASK)]) : 0;
        var sh = (0.90 + (fold - 0.5) * 0.18) * weave * (0.76 + 0.24 * stitchGroove) * (1 - dampNoise);

        var idx = rowOff + x;
        hgt[idx] = stitchGroove * (0.62 + weave * 0.22) + (fold - 0.5) * 0.12;
        col32[idx] = packRGB((isRed ? 181 : 239) * sh, (isRed ? 45 : 227) * sh, (isRed ? 37 : 206) * sh);
        rgh32[idx] = packGray((0.82 - dampNoise * 0.20 + (1 - stitchGroove) * 0.10) * 255);
      }
    }
    return finalizePBRSet(buf, 1.9, 1, 1);
  }

  // 9a. 異方性ヘアライン金属 (brushedMetal: 512x512)
  function generateBrushedMetalSet(size) {
    var s = size || 512;
    var buf = createPBRBuffers(s);
    var col32 = buf.col32;
    var rgh32 = buf.rgh32;
    var hgt = buf.height;

    for (var y = 0; y < s; y++) {
      var streak = hash2D(1, y, s, 811) * 0.45;
      var rowOff = y * s;
      var ly4 = ((y << 2) & LUT_MASK) << 9;
      for (var x = 0; x < s; x++) {
        var brush = lutFine512[ly4 | ((x >> 2) & LUT_MASK)] * 0.55 + streak;
        var lum = 205 + (brush - 0.5) * 34;

        var idx = rowOff + x;
        hgt[idx] = 0.5 + (brush - 0.5) * 0.32;
        col32[idx] = packRGB(lum, lum + 2, lum + 5);
        rgh32[idx] = packGray((0.20 + brush * 0.14) * 255);
      }
    }
    return finalizePBRSet(buf, 1.5, 1, 1);
  }

  // 9b. 透明ガラス専用マップ (clearGlass: 256x256, 中央 roughness 0.03 / 枠際曇り 0.24 ＋ 斜め反射ハイライト筋)
  function generateClearGlassSet(size) {
    var s = size || 256;
    var buf = createPBRBuffers(s);
    var col32 = buf.col32;
    var rgh32 = buf.rgh32;
    var hgt = buf.height;
    var invS = 1 / s;

    for (var y = 0; y < s; y++) {
      var v = y * invS;
      var rowOff = y * s;
      var dyEdge = v < 0.5 ? v : 1 - v;
      var ly3 = ((y * 6) & LUT_MASK) << 9;
      var diagV = (1.0 - v) * 0.66;
      for (var x = 0; x < s; x++) {
        var u = x * invS;
        var dxEdge = u < 0.5 ? u : 1 - u;
        var borderDist = dxEdge < dyEdge ? dxEdge : dyEdge;
        var edgeMist = borderDist >= 0.15 ? 0 : 1 - smoothstep(0.02, 0.15, borderDist);
        var droplet = 0;
        if (edgeMist > 0.08) {
          var drop = lutFine512[ly3 | ((x * 6) & LUT_MASK)];
          if (drop > 0.77) droplet = (drop - 0.77) * 3.6;
        }

        var diag = u * 0.74 + diagV;
        var d1 = (diag - 0.56) * 16.0;
        var d2 = (diag - 0.67) * 26.0;
        var s1 = d1 > -1 && d1 < 1 ? (1 - d1 * d1) * (1 - d1 * d1) : 0;
        var s2 = d2 > -1 && d2 < 1 ? (1 - d2 * d2) * (1 - d2 * d2) * 0.72 : 0;
        var specStreak = s1 + s2;
        if (specStreak > 1) specStreak = 1;

        var lum = 216 + edgeMist * 18 + specStreak * 39;
        var idx = rowOff + x;
        hgt[idx] = 0.5 + droplet * 0.34;
        col32[idx] = packRGB(lum - 4, lum + 1, lum + 6);
        var rgh = 0.03 + edgeMist * 0.21 + droplet * 0.06 - specStreak * 0.015;
        rgh32[idx] = packGray(clamp01(rgh) * 255);
      }
    }
    return finalizePBRSet(buf, 0.75, 1, 1);
  }

  // 9c. 釉薬陶器・白磁大皿専用 (ceramicGlaze: 256x256, roughness 0.12〜0.22)
  function generateCeramicGlazeSet(size) {
    var s = size || 256;
    var buf = createPBRBuffers(s);
    var col32 = buf.col32;
    var rgh32 = buf.rgh32;
    var hgt = buf.height;
    var invS = 1 / s;

    for (var y = 0; y < s; y++) {
      var v24 = y * invS * 24.0;
      var rowOff = y * s;
      var ly = ((y << 1) & LUT_MASK) << 9;
      var ly3 = ((y * 3) & LUT_MASK) << 9;

      for (var x = 0; x < s; x++) {
        var lx = (x << 1) & LUT_MASK;
        var nLow = lutLow512[ly | lx];
        var nMid = lutMid512[ly | ((lx + 67) & LUT_MASK)];
        var nFine = lutFine512[ly | lx];

        var wheelRing = 0.5 + 0.5 * fastSin01(v24 + (nLow - 0.5) * 0.22);
        var c1 = nMid - 0.50; if (c1 < 0) c1 = -c1;
        var c2 = lutMid512[ly3 | ((x * 3) & LUT_MASK)] - 0.49; if (c2 < 0) c2 = -c2;
        var crackle = (c1 < 0.011 ? (1 - c1 * 90.9) : 0) + (c2 < 0.009 ? (1 - c2 * 111.1) * 0.7 : 0);
        if (crackle > 1) crackle = 1;

        var lum = 236 + (wheelRing - 0.5) * 10 + (nLow - 0.5) * 8 - crackle * 22;
        var idx = rowOff + x;
        hgt[idx] = 0.55 + wheelRing * 0.16 - crackle * 0.18 + (nFine - 0.5) * 0.04;
        col32[idx] = packRGB(lum, lum + 1, lum + 2);
        var rgh = 0.13 + (1 - wheelRing) * 0.04 + crackle * 0.05 + nFine * 0.03;
        rgh32[idx] = packGray(clamp01(rgh) * 255);
      }
    }
    return finalizePBRSet(buf, 0.65, 1, 1);
  }

  // 9d. プランター・ツリーサークル・鉢用 黒褐色腐葉土 (richSoil: 256x256, roughness 0.92〜1.00)
  function generateRichSoilSet(size) {
    var s = size || 256;
    var buf = createPBRBuffers(s);
    var col32 = buf.col32;
    var rgh32 = buf.rgh32;
    var hgt = buf.height;

    for (var y = 0; y < s; y++) {
      var rowOff = y * s;
      var ly2 = ((y << 1) & LUT_MASK) << 9;
      var ly4 = ((y << 2) & LUT_MASK) << 9;

      for (var x = 0; x < s; x++) {
        var lx2 = (x << 1) & LUT_MASK;
        var clod = lutMid512[ly2 | lx2];
        var macro = lutLow512[ly2 | lx2];
        var crumb = lutFine512[ly4 | ((x << 2) & LUT_MASK)];
        var pebble = crumb > 0.885 ? smoothstep(0.885, 0.96, crumb) : 0;

        var soilShade = 0.58 + clod * 0.42 + (macro - 0.5) * 0.25 + (crumb - 0.5) * 0.24;
        var invP = 1 - pebble;
        var r = (46 * soilShade) * invP + 118 * pebble;
        var g = (34 * soilShade) * invP + 110 * pebble;
        var b = (25 * soilShade) * invP + 98 * pebble;

        var idx = rowOff + x;
        hgt[idx] = 0.30 + clod * 0.38 + crumb * 0.22 + pebble * 0.18;
        col32[idx] = packRGB(r, g, b);
        rgh32[idx] = packGray((0.92 + invP * 0.08 - clod * 0.02) * 255);
      }
    }
    return finalizePBRSet(buf, 2.25, 2, 2);
  }

  // 10. 大小3層の小葉が角度を変えて重なる複葉クラスター (foliageLeaf: 512x512, 隙間24〜42/r=0.90, 葉面112〜196/r=0.28〜0.50)
  function generateFoliageLeafSet(size) {
    var s = size || 512;
    var buf = createPBRBuffers(s);
    var col32 = buf.col32;
    var rgh32 = buf.rgh32;
    var hgt = buf.height;
    var invS = 1 / s;

    var cosA = [0.8829, 0.8192, 0.9613];
    var sinA = [0.4695, -0.5736, 0.2756];
    var freqU = [4.0, 6.0, 8.0];
    var freqV = [4.0, 5.0, 7.0];
    var offU = [0.13, 0.41, 0.67];
    var offV = [0.27, 0.59, 0.19];
    // 事前計算セルジッターLUT（内側ループのhash2D呼び出しゼロ化）
    var jitTables = [
      buildCellTable(16, 16, 911),
      buildCellTable(16, 16, 964),
      buildCellTable(16, 16, 1017)
    ];

    for (var y = 0; y < s; y++) {
      var v = y * invS;
      var rowOff = y * s;
      var ly2 = ((y << 1) & LUT_MASK) << 9;
      var ly3 = ((y * 3) & LUT_MASK) << 9;

      for (var x = 0; x < s; x++) {
        var u = x * invS;
        var lx2 = (x << 1) & LUT_MASK;
        var canopyN = lutMid512[ly2 | lx2];
        var warpU = (lutLow512[ly2 | lx2] - 0.5) * 0.08;
        var warpV = (canopyN - 0.5) * 0.06;
        var fineN = lutFine512[ly3 | ((x * 3) & LUT_MASK)];

        var curLum = 26 + canopyN * 15;
        var curRough = 0.90;
        var curH = 0.08 + canopyN * 0.06;

        var uw = u + warpU + 2.0;
        var vw = v + warpV + 2.0;

        for (var layer = 0; layer < 3; layer++) {
          var uu = uw * freqU[layer] + offU[layer];
          var cu = uu | 0;
          var fu = uu - cu - 0.5;
          var vShift = vw * freqV[layer] + offV[layer] + (cu & 1) * 0.5;
          var cv = vShift | 0;

          var cJitter = jitTables[layer][((cv & 15) << 4) | (cu & 15)];
          if (cJitter < 0.14) continue;

          var fv = vShift - cv - 0.5;
          var ca = cosA[layer];
          var sa = sinA[layer];
          var ru = fu * ca - fv * sa;
          var rv = fu * sa + fv * ca;
          var rPinch = ru * (1.0 + rv * 0.55);
          var dSq = rPinch * rPinch * 2.45 + rv * rv * 1.18;

          if (dSq < 0.23) {
            var mask;
            if (dSq <= 0.14) mask = 1.0;
            else {
              var mt = (dSq - 0.14) * 11.1111;
              mask = 1.0 - mt * mt * (3 - 2 * mt);
            }
            var absRu = ru < 0 ? -ru : ru;
            var midrib = (absRu < 0.055 ? (1.0 - absRu * 18.18) : 0) * mask;
            var sideVein = (0.5 + 0.5 * fastSin01(rv * 7.5 - absRu * 6.0)) * mask;

            var layerBase = 114 + layer * 28 + cJitter * 20 + midrib * 16 + sideVein * 8 + (fineN - 0.5) * 10;
            if (layerBase > 196) layerBase = 196;
            var layerRough = 0.48 - layer * 0.07 - sideVein * 0.05 + (1 - cJitter) * 0.05;
            if (layerRough < 0.28) layerRough = 0.28;
            var layerH = 0.24 + layer * 0.22 + midrib * 0.15 + sideVein * 0.08;

            var invM = 1 - mask;
            curLum = curLum * invM + layerBase * mask;
            curRough = curRough * invM + layerRough * mask;
            curH = curH * invM + layerH * mask;
          }
        }

        var idx = rowOff + x;
        hgt[idx] = curH;
        col32[idx] = packRGB(curLum * 0.97, curLum * 1.03, curLum * 0.93);
        rgh32[idx] = packGray(curRough * 255);
      }
    }
    return finalizePBRSet(buf, 2.4, 1, 1);
  }

  // 10b. 遠景丘陵専用 微細樹冠マット植生テクスチャ (distantFoliage: 256x256)
  function generateDistantFoliageSet(size) {
    var s = size || 256;
    var buf = createPBRBuffers(s);
    var col32 = buf.col32;
    var rgh32 = buf.rgh32;
    var hgt = buf.height;

    for (var y = 0; y < s; y++) {
      var rowOff = y * s;
      var ly = ((y << 1) & LUT_MASK) << 9;
      var lyF = ((y << 2) & LUT_MASK) << 9;
      for (var x = 0; x < s; x++) {
        var lx = (x << 1) & LUT_MASK;
        var crown = lutLow512[ly | lx] * 0.45 + lutMid512[ly | lx] * 0.35 + lutFine512[lyF | ((x << 2) & LUT_MASK)] * 0.20;
        var lum = 188 + (crown - 0.5) * 64;
        var idx = rowOff + x;
        hgt[idx] = 0.35 + crown * 0.45;
        col32[idx] = packRGB(lum * 0.94, lum * 1.03, lum * 0.98);
        rgh32[idx] = packGray((0.94 + (1 - crown) * 0.05) * 255);
      }
    }
    return finalizePBRSet(buf, 1.15, 6, 3);
  }

  // 11a. 水たまりの風さざ波＆微細波紋法線マップ (waterPuddle: 512x512)
  function generateWaterPuddleSet(size) {
    var s = size || 512;
    var buf = createPBRBuffers(s);
    var col32 = buf.col32;
    var rgh32 = buf.rgh32;
    var hgt = buf.height;
    var invS = 1 / s;
    col32.fill(packRGB(20, 29, 38));
    rgh32.fill(packGray(8));

    for (var y = 0; y < s; y++) {
      var v = y * invS;
      var rowOff = y * s;
      var ly2 = ((y << 1) & LUT_MASK) << 9;
      for (var x = 0; x < s; x++) {
        var u = x * invS;
        var breeze1 = fastSin01(u * 5 + v * 3) * 0.28;
        var breeze2 = fastSin01(u * 3 - v * 6 + 6.25) * 0.22;
        var micro = lutMid512[ly2 | ((x << 1) & LUT_MASK)] - 0.5;
        hgt[rowOff + x] = 0.5 + (breeze1 + breeze2) * 0.22 + micro * 0.18;
      }
    }
    return finalizePBRSet(buf, 1.4, 1, 1);
  }

  // 11b. 水たまり周囲の濡れ石畳にじみ縁 (wetHaloAO: 256x256)
  function generateWetHaloAOTexture(size) {
    var s = size || 256;
    var c = document.createElement('canvas');
    c.width = c.height = s;
    var ctx = c.getContext('2d');
    var img = ctx.createImageData(s, s);
    var d32 = new Int32Array(img.data.buffer);
    var half = s * 0.5;
    var maxSq = (s * 0.49) * (s * 0.49);
    var invMaxSq = 1 / maxSq;
    var white = packRGB(255, 255, 255);

    for (var y = 0; y < s; y++) {
      var dy = y - half;
      var dySq = dy * dy;
      var rowOff = y * s;
      for (var x = 0; x < s; x++) {
        var dx = x - half;
        var dSq = dx * dx + dySq;
        if (dSq >= maxSq) {
          d32[rowOff + x] = white;
        } else {
          var t = smoothstep(0.13, 1.0, dSq * invMaxSq);
          d32[rowOff + x] = packRGB(116 + 139 * t, 122 + 133 * t, 132 + 123 * t);
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    var tex = makeCanvasTexture(c, false, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  // 12. 卵黄照りクラストとクープ内マット打ち粉クラム (breadCrust: 512x512)
  function generateBreadCrustSet(size) {
    var s = size || 512;
    var buf = createPBRBuffers(s);
    var col32 = buf.col32;
    var rgh32 = buf.rgh32;
    var hgt = buf.height;
    var invS = 1 / s;

    for (var y = 0; y < s; y++) {
      var v2 = y * invS * 2;
      var rowOff = y * s;
      var ly2 = ((y << 1) & LUT_MASK) << 9;
      for (var x = 0; x < s; x++) {
        var dRaw = x * invS * 3 + v2;
        var diag = dRaw - (dRaw | 0);
        var coupeMask = diag < 0.22 ? smoothstep(0.15, 0.72, fastSin01((diag / 0.22) * 0.5)) : 0;
        var invM = 1 - coupeMask;

        var lx2 = (x << 1) & LUT_MASK;
        var blister = lutFine512[ly2 | lx2];
        var bakeShade = lutLow512[ly2 | lx2];

        var cr = 201 + (bakeShade - 0.5) * 32 + (blister - 0.5) * 18;
        var cg = 123 + (bakeShade - 0.5) * 24 + (blister - 0.5) * 14;
        var cb = 40 + (bakeShade - 0.5) * 14 + (blister - 0.5) * 10;

        var mr = 243 + (blister - 0.5) * 16;
        var mg = 216 + (blister - 0.5) * 16;
        var mb = 163 + (blister - 0.5) * 14;

        var idx = rowOff + x;
        hgt[idx] = 0.72 - coupeMask * 0.42 + (blister - 0.5) * (0.08 + coupeMask * 0.14);
        col32[idx] = packRGB(cr * invM + mr * coupeMask, cg * invM + mg * coupeMask, cb * invM + mb * coupeMask);
        rgh32[idx] = packGray((0.32 * invM + 0.88 * coupeMask) * 255);
      }
    }
    return finalizePBRSet(buf, 2.3, 1, 1);
  }

  // 13a. キャラクター肌専用微細テクスチャ (ceramicDoll: 256x256)
  function generateCeramicDollSet(size) {
    var s = size || 256;
    var buf = createPBRBuffers(s);
    var col32 = buf.col32;
    var rgh32 = buf.rgh32;
    var hgt = buf.height;

    for (var y = 0; y < s; y++) {
      var rowOff = y * s;
      var ly2 = ((y << 2) & LUT_MASK) << 9;
      for (var x = 0; x < s; x++) {
        var grain = lutMid512[ly2 | ((x << 2) & LUT_MASK)];
        var lum = 240 + (grain - 0.5) * 12;
        var idx = rowOff + x;
        hgt[idx] = 0.5 + (grain - 0.5) * 0.14;
        col32[idx] = packRGB(lum + 2, lum, lum - 2);
        rgh32[idx] = packGray((0.64 + (grain - 0.5) * 0.10) * 255);
      }
    }
    return finalizePBRSet(buf, 0.55, 1, 1);
  }

  // 13b. 登場人物の髪5色専用 毛束フロー筋テクスチャ (hairStrand: 256x256, roughness 0.38〜0.60)
  function generateHairStrandSet(size) {
    var s = size || 256;
    var buf = createPBRBuffers(s);
    var col32 = buf.col32;
    var rgh32 = buf.rgh32;
    var hgt = buf.height;
    var invS = 1 / s;

    for (var y = 0; y < s; y++) {
      var v = y * invS;
      var rowOff = y * s;
      var lyLow = (y & LUT_MASK) << 9;
      var lyFine = ((y << 1) & LUT_MASK) << 9;
      var dv = (v - 0.38) * 3.8;
      var sheenBand = dv > -1 && dv < 1 ? (1 - dv * dv) * (1 - dv * dv) * 0.12 : 0;

      for (var x = 0; x < s; x++) {
        var u = x * invS;
        var flowWarp = (lutLow512[lyLow | ((x << 1) & LUT_MASK)] - 0.5) * 0.08;
        var lockWave = 0.5 + 0.5 * fastSin01((u + flowWarp) * 22.0);
        var fineStrand = 0.5 + 0.5 * fastSin01((u + flowWarp * 0.6) * 68.0);
        var micro = lutFine512[lyFine | ((x * 3) & LUT_MASK)];

        var bundle = lockWave * 0.58 + fineStrand * 0.30 + micro * 0.12;
        var lum = 196 + bundle * 48 + sheenBand * 85;
        var idx = rowOff + x;
        hgt[idx] = 0.25 + lockWave * 0.42 + fineStrand * 0.24 + (micro - 0.5) * 0.08;
        col32[idx] = packGray(lum);
        var rgh = 0.58 - bundle * 0.14 - sheenBand * 0.55;
        if (rgh < 0.38) rgh = 0.38; else if (rgh > 0.60) rgh = 0.60;
        rgh32[idx] = packGray(rgh * 255);
      }
    }
    return finalizePBRSet(buf, 1.35, 2, 1);
  }

  // 14a. 乗算合成用 円形Contact AO (contactAO: 256x256)
  function generateContactAOTexture(size) {
    var s = size || 256;
    var c = document.createElement('canvas');
    c.width = c.height = s;
    var ctx = c.getContext('2d');
    var img = ctx.createImageData(s, s);
    var d32 = new Int32Array(img.data.buffer);
    var half = s * 0.5;
    var maxSq = (s * 0.49) * (s * 0.49);
    var invMax = 1 / (s * 0.49);
    var white = packRGB(255, 255, 255);

    for (var y = 0; y < s; y++) {
      var dy = y - half;
      var dySq = dy * dy;
      var rowOff = y * s;
      for (var x = 0; x < s; x++) {
        var dx = x - half;
        var dSq = dx * dx + dySq;
        if (dSq >= maxSq) {
          d32[rowOff + x] = white;
        } else {
          var dist = Math.sqrt(dSq) * invMax;
          var t = smoothstep(0.04, 1.0, dist);
          d32[rowOff + x] = packRGB(36 + 219 * t, 40 + 215 * t, 50 + 205 * t);
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    var tex = makeCanvasTexture(c, false, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  // 14b. 乗算合成用 角丸矩形Contact AO & 大判建築深陰AO (256x256)
  function generateContactRectAOTexture(size, centerR, centerG, centerB, boxRatio) {
    var s = size || 256;
    var c = document.createElement('canvas');
    c.width = c.height = s;
    var ctx = c.getContext('2d');
    var img = ctx.createImageData(s, s);
    var d32 = new Int32Array(img.data.buffer);
    var half = s * 0.5;
    var bRatio = boxRatio || 0.27;
    var fallRatio = 0.48 - bRatio;
    var boxHalf = s * bRatio;
    var invRadius = 1 / (s * fallRatio);

    var dxSqLut = new Float32Array(s);
    for (var i = 0; i < s; i++) {
      var dd = Math.abs(i - half) - boxHalf;
      if (dd < 0) dd = 0;
      dxSqLut[i] = dd * dd;
    }

    var cr = centerR !== undefined ? centerR : 36;
    var cg = centerG !== undefined ? centerG : 40;
    var cb = centerB !== undefined ? centerB : 50;
    var centerDark = packRGB(cr, cg, cb);
    var edgeWhite = packRGB(255, 255, 255);
    var maxSq = (s * fallRatio) * (s * fallRatio);

    for (var y = 0; y < s; y++) {
      var dySq = dxSqLut[y];
      var rowOff = y * s;
      for (var x = 0; x < s; x++) {
        var sumSq = dxSqLut[x] + dySq;
        if (sumSq <= 0) {
          d32[rowOff + x] = centerDark;
        } else if (sumSq >= maxSq) {
          d32[rowOff + x] = edgeWhite;
        } else {
          var dist = Math.sqrt(sumSq) * invRadius;
          var t = dist * dist * (3 - 2 * dist);
          d32[rowOff + x] = packRGB(cr + (255 - cr) * t, cg + (255 - cg) * t, cb + (255 - cb) * t);
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    var tex = makeCanvasTexture(c, false, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  // 14c. ターゲットスポット＆潜伏光輪用のアルファフェードテクスチャ (softGlow: 256x256)
  function generateSoftGlowTexture(size) {
    var s = size || 256;
    var c = document.createElement('canvas');
    c.width = c.height = s;
    var ctx = c.getContext('2d');
    var img = ctx.createImageData(s, s);
    var d32 = new Int32Array(img.data.buffer);
    var half = s * 0.5;
    var maxSq = (s * 0.49) * (s * 0.49);
    var invMaxSq = 1 / maxSq;
    var zero = packRGBA(255, 248, 224, 0);

    for (var y = 0; y < s; y++) {
      var dy = y - half;
      var dySq = dy * dy;
      var rowOff = y * s;
      for (var x = 0; x < s; x++) {
        var dx = x - half;
        var dSq = dx * dx + dySq;
        if (dSq >= maxSq) {
          d32[rowOff + x] = zero;
        } else {
          var a = (1.0 - smoothstep(0.02, 1.0, dSq * invMaxSq)) * 0.58;
          d32[rowOff + x] = packRGBA(255, 250, 234, a * 255);
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    var tex = makeCanvasTexture(c, true, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  // 14d. ソフト複ローブ湯気パフ透過テクスチャ (steamWisp: 128x128)
  function generateSteamWispTexture(size) {
    var s = size || 128;
    var c = document.createElement('canvas');
    c.width = c.height = s;
    var ctx = c.getContext('2d');
    var img = ctx.createImageData(s, s);
    var d32 = new Int32Array(img.data.buffer);
    var invS = 1 / s;
    var lobes = [
      [0.50, 0.52, 0.30, 1.0],
      [0.37, 0.46, 0.22, 0.78],
      [0.63, 0.45, 0.23, 0.80],
      [0.50, 0.34, 0.20, 0.68]
    ];

    for (var y = 0; y < s; y++) {
      var v = y * invS;
      var rowOff = y * s;
      var ly = ((y << 2) & LUT_MASK) << 9;
      for (var x = 0; x < s; x++) {
        var u = x * invS;
        var sum = 0;
        for (var li = 0; li < lobes.length; li++) {
          var lb = lobes[li];
          var dx = (u - lb[0]) / lb[2];
          var dy = (v - lb[1]) / lb[2];
          var d2 = dx * dx + dy * dy;
          if (d2 < 1.0) {
            var w = 1.0 - d2;
            sum += w * w * lb[3];
          }
        }
        var n = lutLow512[ly | ((x << 2) & LUT_MASK)];
        var alpha = clamp01(sum * (0.72 + 0.36 * n));
        d32[rowOff + x] = packRGBA(252, 249, 244, alpha * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
    var tex = makeCanvasTexture(c, true, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  // 15. 視線コーンの自然なグラデーションテクスチャ (gazeCone: 256x256)
  function generateGazeConeTexture(size) {
    var s = size || 256;
    var c = document.createElement('canvas');
    c.width = c.height = s;
    var ctx = c.getContext('2d');
    var img = ctx.createImageData(s, s);
    var d32 = new Int32Array(img.data.buffer);
    var inv = 1 / (s - 1);

    var sideLut = new Float32Array(s);
    for (var xi = 0; xi < s; xi++) {
      var u = xi * inv * 2 - 1;
      sideLut[xi] = Math.pow(Math.max(0, 1 - u * u), 0.65);
    }

    for (var y = 0; y < s; y++) {
      var v = y * inv;
      var radialFade = Math.pow(Math.max(0, 1 - v), 0.72) * (v < 0.06 ? v / 0.06 : 1);
      var ripple = (0.9 + 0.1 * Math.sin(v * Math.PI * 10)) * radialFade * 225;
      var rowOff = y * s;
      for (var x = 0; x < s; x++) {
        d32[rowOff + x] = packRGBA(255, 248, 230, ripple * sideLut[x]);
      }
    }
    ctx.putImageData(img, 0, 0);
    var tex = makeCanvasTexture(c, true, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  // 16. 雨上がりの雲間から薄日が差す多層空ドーム (skyGradient: 1024x512)
  function generateSkyGradientTexture(width, height) {
    var w = width || 1024;
    var h = height || 512;
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    var ctx = c.getContext('2d');
    var img = ctx.createImageData(w, h);
    var d32 = new Int32Array(img.data.buffer);
    var invW = 1 / w;
    var invH = 1 / h;

    var stops = [
      [0.00, 28, 43, 66],
      [0.26, 50, 72, 100],
      [0.42, 77, 101, 128],
      [0.51, 232, 211, 181],
      [0.60, 120, 137, 156],
      [0.72, 62, 78, 94],
      [1.00, 38, 50, 62]
    ];

    var sunBreakX = new Float32Array(w);
    for (var xi = 0; xi < w; xi++) {
      var du = Math.abs(xi * invW - 0.32);
      if (du > 0.5) du = 1 - du;
      sunBreakX[xi] = Math.exp(-du * du * 26);
    }

    for (var y = 0; y < h; y++) {
      var v = y * invH;
      var si = 0;
      while (si < stops.length - 2 && v > stops[si + 1][0]) si++;
      var s0 = stops[si];
      var s1 = stops[si + 1];
      var st = clamp01((v - s0[0]) / (s1[0] - s0[0]));
      var br = s0[1] + (s1[1] - s0[1]) * st;
      var bg = s0[2] + (s1[2] - s0[2]) * st;
      var bb = s0[3] + (s1[3] - s0[3]) * st;

      var skyMask = smoothstep(0.08, 0.26, v) * (1 - smoothstep(0.56, 0.72, v));
      var rowOff = y * w;
      if (skyMask <= 0.002) {
        var flatCol = packRGB(br, bg, bb);
        d32.fill(flatCol, rowOff, rowOff + w);
        continue;
      }

      var sunBand = Math.exp(-Math.pow((v - 0.50) * 9.5, 2)) * 38;
      var lyC1 = ((y * 3) & LUT_MASK) << 9;
      var lyC2 = ((y << 2) & LUT_MASK) << 9;
      var lyTop = (((y * 3) - 9) & LUT_MASK) << 9;

      for (var x = 0; x < w; x++) {
        var lx1 = x & LUT_MASK;
        var c1 = lutLow512[lyC1 | lx1];
        var c2 = lutMid512[lyC2 | (((x * 3 >> 1) + 87) & LUT_MASK)];
        var cloud = c1 * 0.68 + c2 * 0.32;
        var cTop = lutLow512[lyTop | ((lx1 + 6) & LUT_MASK)];
        var rimLight = cloud > cTop ? (cloud - cTop) * 145 : 0;
        var billow = (cloud - 0.48) * 52 * skyMask;
        var sunBreak = sunBreakX[x] * sunBand;

        d32[rowOff + x] = packRGB(
          br + billow * 0.96 + rimLight * 1.15 + sunBreak * 1.12,
          bg + billow * 0.94 + rimLight * 1.04 + sunBreak * 0.98,
          bb + billow * 0.92 + rimLight * 0.88 + sunBreak * 0.78
        );
      }
    }
    ctx.putImageData(img, 0, 0);
    var tex = makeCanvasTexture(c, true, 1, 1);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  root.PlazaTextures = {
    heightToNormalImageData: heightToNormalImageData,
    buildAll: function (maxAnisotropy) {
      if (maxAnisotropy && maxAnisotropy > 0) {
        _maxAnisotropy = Math.max(4, Math.min(16, maxAnisotropy | 0));
      }
      ensureNoiseLUTs();
      var waterSet = generateWaterPuddleSet(256);
      return {
        cobbleGround: generateCobbleGroundSet(1024),
        streetBasaltCobble: generateStreetBasaltCobbleSet(512),
        flagstoneWalk: generateFlagstoneWalkSet(512),
        graniteStone: generateGraniteStoneSet(256),
        brickWall: generateBrickWallSet(512),
        townLimestone: generateTownLimestoneSet(512),
        townStuccoOchre: generateTownStuccoOchreSet(256),
        townRoofTile: generateTownRoofTileSet(512),
        woodGrain: generateWoodGrainSet(512),
        treeBark: generateTreeBarkSet(512),
        fabricWeave: generateFabricWeaveSet(256),
        woolHerringbone: generateWoolHerringboneSet(256),
        leatherGrain: generateLeatherGrainSet(256),
        rattanWeave: generateRattanWeaveSet(256),
        stripedAwning: generateStripedAwningSet(256),
        brushedMetal: generateBrushedMetalSet(256),
        clearGlass: generateClearGlassSet(256),
        ceramicGlaze: generateCeramicGlazeSet(256),
        richSoil: generateRichSoilSet(256),
        foliageLeaf: generateFoliageLeafSet(512),
        distantFoliage: generateDistantFoliageSet(256),
        waterPuddle: waterSet,
        waterPuddleNormal: waterSet.normalMap,
        wetHaloAO: generateWetHaloAOTexture(256),
        breadCrust: generateBreadCrustSet(256),
        ceramicDoll: generateCeramicDollSet(256),
        hairStrand: generateHairStrandSet(256),
        contactAO: generateContactAOTexture(256),
        contactRectAO: generateContactRectAOTexture(256, 36, 40, 50, 0.27),
        deepArchAO: generateContactRectAOTexture(256, 18, 21, 30, 0.31),
        softGlow: generateSoftGlowTexture(256),
        steamWisp: generateSteamWispTexture(128),
        gazeCone: generateGazeConeTexture(256),
        skyGradient: generateSkyGradientTexture(1024, 512)
      };
    }
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
