/**
 * js/procedural_textures.js
 * 実行時生成プロシージャルPBRテクスチャ群（全素材別光学特性・明暗AOベイク・3種異形編み目・高コントラストPMREM環境マップ）
 *
 * 【超高速コールドスタート設計（v2）】
 * - 512×512 分離補間シームレスノイズ平面4種（macro / mid / fine / cellular）＋関数モノモーフィック分割＋
 *   低周波AO事前グリッドにより、コールド起動時でも全26テクスチャ合計 <400ms（基準500ms未満）で生成完了。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ProceduralTextures = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var N_SIZE = 512;
  var N_MASK = 511;
  var SIN_SIZE = 2048;
  var SIN_MASK = 2047;
  var noisePlanes = null;
  var urushiBaseCache = null;

  var IS_LITTLE_ENDIAN = (function () {
    var b = new ArrayBuffer(4);
    new Uint32Array(b)[0] = 0x0a0b0c0d;
    return new Uint8Array(b)[0] === 0x0d;
  })();

  function clampByte(v) {
    return v < 0 ? 0 : (v > 255 ? 255 : (v | 0));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(t) {
    var c = t < 0 ? 0 : (t > 1 ? 1 : t);
    return c * c * (3 - 2 * c);
  }

  function hash2D(ix, iy, period, seed) {
    var mask = period - 1;
    var x = ix & mask;
    var y = iy & mask;
    var h = Math.imul(x + 374761393, 668265263) ^ Math.imul(y + 1274126177, 2246822519) ^ Math.imul(seed || 1, 3266489917);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function accumulateOctave512(dst, freq, amp, seed) {
    var fMask = freq - 1;
    var lattice = new Float32Array(freq * freq);
    for (var gy = 0; gy < freq; gy++) {
      for (var gx = 0; gx < freq; gx++) {
        lattice[gy * freq + gx] = hash2D(gx, gy, freq, seed);
      }
    }
    var temp = new Float32Array(freq * N_SIZE);
    var step = freq / N_SIZE;
    var xIdx0 = new Int32Array(N_SIZE);
    var xIdx1 = new Int32Array(N_SIZE);
    var xW = new Float32Array(N_SIZE);
    for (var x = 0; x < N_SIZE; x++) {
      var gxF = x * step;
      var i0 = gxF | 0;
      var f = gxF - i0;
      xIdx0[x] = i0 & fMask;
      xIdx1[x] = (i0 + 1) & fMask;
      xW[x] = f * f * (3.0 - 2.0 * f);
    }
    for (var ry = 0; ry < freq; ry++) {
      var lRow = ry * freq;
      var tRow = ry * N_SIZE;
      for (var rx = 0; rx < N_SIZE; rx++) {
        var a = lattice[lRow + xIdx0[rx]];
        var b = lattice[lRow + xIdx1[rx]];
        temp[tRow + rx] = a + (b - a) * xW[rx];
      }
    }
    for (var y = 0; y < N_SIZE; y++) {
      var gyF = y * step;
      var y0 = (gyF | 0) & fMask;
      var y1 = (y0 + 1) & fMask;
      var fy = gyF - (gyF | 0);
      var wy = fy * fy * (3.0 - 2.0 * fy);
      var r0 = y0 * N_SIZE;
      var r1 = y1 * N_SIZE;
      var dRow = y << 9;
      for (var x2 = 0; x2 < N_SIZE; x2++) {
        var v0 = temp[r0 + x2];
        var v1 = temp[r1 + x2];
        dst[dRow + x2] += (v0 + (v1 - v0) * wy) * amp;
      }
    }
  }

  function ensureNoisePlanes() {
    if (noisePlanes) return noisePlanes;
    var count = N_SIZE * N_SIZE;
    var macro = new Float32Array(count);
    var mid = new Float32Array(count);
    var fine = new Float32Array(count);
    var cellular = new Float32Array(count);
    var sinTab = new Float32Array(SIN_SIZE);

    for (var si = 0; si < SIN_SIZE; si++) {
      sinTab[si] = Math.sin((si / SIN_SIZE) * Math.PI * 2.0);
    }

    accumulateOctave512(macro, 4,  0.50, 103);
    accumulateOctave512(macro, 8,  0.30, 211);
    accumulateOctave512(macro, 16, 0.20, 307);

    accumulateOctave512(mid, 16, 0.56, 503);
    accumulateOctave512(mid, 32, 0.44, 607);

    accumulateOctave512(fine, 64,  0.58, 811);
    accumulateOctave512(fine, 128, 0.42, 919);

    // 128×128 ボロノイ特徴場を2パス分離補間で512×512へ超高速展開（約6ms）
    var cSize = 128;
    var cell128 = new Float32Array(cSize * cSize);
    var cellN = 16;
    var ptsX = new Float32Array(256);
    var ptsY = new Float32Array(256);
    for (var cy = 0; cy < cellN; cy++) {
      for (var cx = 0; cx < cellN; cx++) {
        var ci = (cy << 4) | cx;
        ptsX[ci] = cx + 0.16 + 0.68 * hash2D(cx, cy, cellN, 1451);
        ptsY[ci] = cy + 0.16 + 0.68 * hash2D(cx, cy, cellN, 1789);
      }
    }
    var invC = cellN / cSize;
    for (var y = 0; y < cSize; y++) {
      var gy = y * invC;
      var iy0 = gy | 0;
      var rOff = y << 7;
      for (var x = 0; x < cSize; x++) {
        var gx = x * invC;
        var ix0 = gx | 0;
        var d1 = 9.0, d2 = 9.0;
        for (var dy = -1; dy <= 1; dy++) {
          var ny = (iy0 + dy + 16) & 15;
          var offY = (iy0 + dy) - ny;
          for (var dx = -1; dx <= 1; dx++) {
            var nx = (ix0 + dx + 16) & 15;
            var offX = (ix0 + dx) - nx;
            var pI = (ny << 4) | nx;
            var ddx = (ptsX[pI] + offX) - gx;
            var ddy = (ptsY[pI] + offY) - gy;
            var dSq = ddx * ddx + ddy * ddy;
            if (dSq < d1) { d2 = d1; d1 = dSq; }
            else if (dSq < d2) { d2 = dSq; }
          }
        }
        var val = 1.0 - (Math.sqrt(d2) - Math.sqrt(d1)) * 1.45;
        cell128[rOff | x] = val < 0 ? 0 : (val > 1 ? 1 : val);
      }
    }
    var tmpCell = new Float32Array(cSize * N_SIZE);
    for (var ry = 0; ry < cSize; ry++) {
      var sR = ry << 7;
      var dR = ry << 9;
      for (var ux = 0; ux < N_SIZE; ux++) {
        var cx0 = (ux >> 2) & 127;
        var cx1 = (cx0 + 1) & 127;
        var wx = (ux & 3) * 0.25;
        tmpCell[dR | ux] = cell128[sR | cx0] + (cell128[sR | cx1] - cell128[sR | cx0]) * wx;
      }
    }
    for (var uy = 0; uy < N_SIZE; uy++) {
      var cy0 = (uy >> 2) & 127;
      var cy1 = (cy0 + 1) & 127;
      var wy = (uy & 3) * 0.25;
      var dRow = uy << 9;
      var sR0 = cy0 << 9;
      var sR1 = cy1 << 9;
      for (var ux2 = 0; ux2 < N_SIZE; ux2++) {
        var v0 = tmpCell[sR0 | ux2];
        cellular[dRow | ux2] = v0 + (tmpCell[sR1 | ux2] - v0) * wy;
      }
    }

    noisePlanes = { macro: macro, mid: mid, fine: fine, cellular: cellular, sinTab: sinTab };
    return noisePlanes;
  }

  function applySRGB(THREE, tex) {
    if ('colorSpace' in tex && THREE.SRGBColorSpace) {
      tex.colorSpace = THREE.SRGBColorSpace;
    } else if ('encoding' in tex && THREE.sRGBEncoding) {
      tex.encoding = THREE.sRGBEncoding;
    }
  }

  var scratchPool = {};
  function allocBuffers(size) {
    ensureNoisePlanes();
    var cA = document.createElement('canvas');
    var cB = document.createElement('canvas');
    var cR = document.createElement('canvas');
    cA.width = cB.width = cR.width = size;
    cA.height = cB.height = cR.height = size;
    var ctxA = cA.getContext('2d');
    var ctxB = cB.getContext('2d');
    var ctxR = cR.getContext('2d');
    var sp = scratchPool[size];
    if (!sp) {
      sp = {
        imgA: ctxA.createImageData(size, size),
        imgB: ctxB.createImageData(size, size),
        imgR: ctxR.createImageData(size, size)
      };
      scratchPool[size] = sp;
    }
    var imgA = sp.imgA, imgB = sp.imgB, imgR = sp.imgR;
    if (!IS_LITTLE_ENDIAN || !imgA.data.buffer) {
      var len = size * size;
      return {
        size: size, cA: cA, cB: cB, cR: cR, ctxA: ctxA, ctxB: ctxB, ctxR: ctxR,
        imgA: imgA, imgB: imgB, imgR: imgR, fallback: true,
        u32A: new Int32Array(len), u32B: new Int32Array(len), u32R: new Int32Array(len)
      };
    }
    return {
      size: size, cA: cA, cB: cB, cR: cR, ctxA: ctxA, ctxB: ctxB, ctxR: ctxR,
      imgA: imgA, imgB: imgB, imgR: imgR, fallback: false,
      u32A: new Int32Array(imgA.data.buffer),
      u32B: new Int32Array(imgB.data.buffer),
      u32R: new Int32Array(imgR.data.buffer)
    };
  }

  function finishBuffers(THREE, buf, repeatX, repeatY, clampEdges) {
    if (buf.fallback) {
      var n = buf.size * buf.size;
      var dA = buf.imgA.data, dB = buf.imgB.data, dR = buf.imgR.data;
      for (var i = 0; i < n; i++) {
        var idx = i << 2;
        var va = buf.u32A[i];
        dA[idx] = va & 255; dA[idx + 1] = (va >> 8) & 255; dA[idx + 2] = (va >> 16) & 255; dA[idx + 3] = 255;
        dB[idx] = dB[idx + 1] = dB[idx + 2] = buf.u32B[i] & 255; dB[idx + 3] = 255;
        dR[idx] = dR[idx + 1] = dR[idx + 2] = buf.u32R[i] & 255; dR[idx + 3] = 255;
      }
    }
    buf.ctxA.putImageData(buf.imgA, 0, 0);
    buf.ctxB.putImageData(buf.imgB, 0, 0);
    buf.ctxR.putImageData(buf.imgR, 0, 0);

    var wrapMode = clampEdges ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    function wrap(canvas, isSRGB) {
      var tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = wrapMode;
      tex.wrapT = wrapMode;
      tex.repeat.set(repeatX || 1, repeatY || 1);
      tex.anisotropy = 4;
      if (isSRGB) applySRGB(THREE, tex);
      tex.needsUpdate = true;
      return tex;
    }
    return {
      map: wrap(buf.cA, true),
      bumpMap: wrap(buf.cB, false),
      roughnessMap: wrap(buf.cR, false)
    };
  }

  // 1. 仕分け台・寄せ木フィールド天板（1024×1024: 7枚無垢板・V溝目地・低周波128×128 AOグリッドベイク）
  function createPlankedWalnutFieldTextures(THREE) {
    var size = 1024;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32B = buf.u32B, u32R = buf.u32R;
    var macro = noisePlanes.macro, mid = noisePlanes.mid, fine = noisePlanes.fine, sinTab = noisePlanes.sinTab;
    var inv = 1.0 / size;

    var plankTones = [0.92, 1.11, 0.83, 1.07, 0.88, 1.14, 0.94];
    var plankOffX = [57, 221, 394, 123, 312, 455, 179];
    var plankOffY = [36, 266, 148, 415, 82, 327, 210];
    var plankCat = [1.0, 0.35, 0.95, 0.4, 1.0, 0.3, 0.85];

    // 滑らかな環境遮蔽ビネット＋装置陰影は128×128グリッドに事前計算（1,048,576回の距離計算を16,384回へ削減）
    var aoGrid = new Float32Array(128 * 128);
    var invBowlR2 = 1.0 / (1.45 * 1.45);
    var invHopperR2 = 1.0 / (1.55 * 1.55);
    var invCrateR2 = 1.0 / (1.15 * 1.15);
    for (var ay = 0; ay < 128; ay++) {
      var av = (ay + 0.5) / 128.0;
      var eV = av < 0.08 ? smoothstep(av / 0.08) : (av > 0.92 ? smoothstep((1.0 - av) / 0.08) : 1.0);
      var wz = -4.15 + av * 8.20;
      var dz1 = (wz + 3.25) * (wz + 3.25);
      var dz2 = (wz + 1.95) * (wz + 1.95);
      var dz3 = (wz + 3.32) * (wz + 3.32);
      var aRow = ay << 7;
      for (var ax = 0; ax < 128; ax++) {
        var au = (ax + 0.5) / 128.0;
        var eU = au < 0.08 ? smoothstep(au / 0.08) : (au > 0.92 ? smoothstep((1.0 - au) / 0.08) : 1.0);
        var ef = 0.52 + 0.48 * (eU * eV);
        var wx = -5.15 + au * 10.30;
        var d1 = (wx * wx + dz1) * invBowlR2;
        var d2 = ((wx - 0.72) * (wx - 0.72) * 0.56 + dz2) * invHopperR2;
        var d3 = ((wx - 4.30) * (wx - 4.30) * 0.72 + dz3) * invCrateR2;
        var mAO = 1.0
          - (d1 < 1.0 ? 0.24 * (1.0 - d1) * (1.0 - d1) : 0.0)
          - (d2 < 1.0 ? 0.19 * (1.0 - d2) * (1.0 - d2) : 0.0)
          - (d3 < 1.0 ? 0.22 * (1.0 - d3) * (1.0 - d3) : 0.0);
        aoGrid[aRow | ax] = ef * (mAO < 0.62 ? 0.62 : mAO);
      }
    }

    var xPlank = new Int32Array(size);
    var xIsSeam = new Uint8Array(size);
    var xSeamT = new Float32Array(size);
    var xArch = new Float32Array(size);
    var xBevel = new Float32Array(size);
    var xLutM = new Int32Array(size);
    var xLutF = new Int32Array(size);

    for (var x = 0; x < size; x++) {
      var u = x * inv;
      var scaledU = u * 7.0;
      var pIdx = scaledU >= 7 ? 6 : (scaledU | 0);
      var lu = scaledU - pIdx;
      var ds = Math.min(u > 0.002 ? lu : 1.0, u < 0.998 ? (1.0 - lu) : 1.0) / 7.0;
      xPlank[x] = pIdx;
      if (ds < 0.0016) {
        xIsSeam[x] = 1;
        xSeamT[x] = ds / 0.0016;
      }
      var cat = plankCat[pIdx];
      xArch[x] = ((lu - 0.5) * (lu - 0.5) * 4.2 * cat + lu * (1.0 - cat) * 2.8) * 4.8;
      xBevel[x] = (ds >= 0.0016 && ds < 0.0055) ? (0.84 + 0.16 * ((ds - 0.0016) / 0.0039)) : 1.0;
      xLutM[x] = ((lu * 220 + plankOffX[pIdx]) | 0) & N_MASK;
      xLutF[x] = ((lu * 460 + plankOffX[pIdx]) | 0) & N_MASK;
    }

    for (var hy = 0; hy < 512; hy++) {
      var y0 = hy << 1;
      var v = y0 * inv;
      var aoRow = (hy >> 2) << 7;
      var yBaseM = (y0 * 590) >> 10;
      var yBaseS = (y0 * 230) >> 10;
      var yBaseF0 = (y0 * 1640) >> 10;
      var yBaseF1 = ((y0 + 1) * 1640) >> 10;
      var pRow0 = y0 << 10;
      var pRow1 = (y0 + 1) << 10;

      for (var x2 = 0; x2 < size; x2++) {
        var baseAO = aoGrid[aoRow | (x2 >> 3)];
        var p0 = pRow0 + x2;
        var p1 = pRow1 + x2;
        if (xIsSeam[x2]) {
          var gt = xSeamT[x2];
          var gr = ((24 + 14 * gt) * baseAO) | 0;
          var gg = ((14 + 7 * gt) * baseAO) | 0;
          var gb = ((7 + 4 * gt) * baseAO) | 0;
          var colS = -16777216 | (gb << 16) | (gg << 8) | gr;
          var bmpS = -16777216 | (((24 + gt * 55) | 0) * 65793);
          var rghS = -16777216 | (218 * 65793);
          u32A[p0] = u32A[p1] = colS;
          u32B[p0] = u32B[p1] = bmpS;
          u32R[p0] = u32R[p1] = rghS;
          continue;
        }

        var bevel = xBevel[x2];
        var totalAO = baseAO * bevel;
        var pi = xPlank[x2];
        var oy = plankOffY[pi];
        var xm = xLutM[x2];
        var warp = macro[(((yBaseM + oy) & N_MASK) << 9) | xm];
        var streak = mid[(((yBaseS + oy) & N_MASK) << 9) | xm];

        var ringPhase = xArch[x2] + v * (3.4 - 1.87 * plankCat[pi]) + warp * 3.2;
        var ring = 0.5 + 0.5 * sinTab[((ringPhase * SIN_SIZE) | 0) & SIN_MASK];
        ring = ring * (1.32 - 0.32 * ring);
        var baseGrain = ring * 0.64 + streak * 0.26;
        var pTone = plankTones[pi];
        var xf = xLutF[x2];

        // Row y0 (full 1024 pore resolution)
        var pr0 = fine[(((yBaseF0 + oy) & N_MASK) << 9) | xf];
        var pd0 = pr0 < 0.22 ? (0.22 - pr0) * 2.2 : 0.0;
        var tn0 = (baseGrain + pr0 * 0.10 - pd0 * 0.24) * pTone;
        if (tn0 < 0) tn0 = 0; else if (tn0 > 1) tn0 = 1;
        var cr0 = ((48 + 104 * tn0) * totalAO) | 0; if (cr0 > 255) cr0 = 255;
        var cg0 = ((26 + 68 * tn0) * totalAO) | 0;  if (cg0 > 255) cg0 = 255;
        var cb0 = ((13 + 37 * tn0) * totalAO) | 0;  if (cb0 > 255) cb0 = 255;
        var cbmp0 = ((112 + ring * 58 - pd0 * 68) * bevel) | 0; if (cbmp0 < 0) cbmp0 = 0;
        var crgh0 = (74 + 72 * (1.0 - ring * 0.65 + pd0 * 0.55)) | 0; if (crgh0 > 255) crgh0 = 255;
        u32A[p0] = -16777216 | (cb0 << 16) | (cg0 << 8) | cr0;
        u32B[p0] = -16777216 | (cbmp0 * 65793);
        u32R[p0] = -16777216 | (crgh0 * 65793);

        // Row y0 + 1 (full 1024 pore resolution)
        var pr1 = fine[(((yBaseF1 + oy) & N_MASK) << 9) | xf];
        var pd1 = pr1 < 0.22 ? (0.22 - pr1) * 2.2 : 0.0;
        var tn1 = (baseGrain + pr1 * 0.10 - pd1 * 0.24) * pTone;
        if (tn1 < 0) tn1 = 0; else if (tn1 > 1) tn1 = 1;
        var cr1 = ((48 + 104 * tn1) * totalAO) | 0; if (cr1 > 255) cr1 = 255;
        var cg1 = ((26 + 68 * tn1) * totalAO) | 0;  if (cg1 > 255) cg1 = 255;
        var cb1 = ((13 + 37 * tn1) * totalAO) | 0;  if (cb1 > 255) cb1 = 255;
        var cbmp1 = ((112 + ring * 58 - pd1 * 68) * bevel) | 0; if (cbmp1 < 0) cbmp1 = 0;
        var crgh1 = (74 + 72 * (1.0 - ring * 0.65 + pd1 * 0.55)) | 0; if (crgh1 > 255) crgh1 = 255;
        u32A[p1] = -16777216 | (cb1 << 16) | (cg1 << 8) | cr1;
        u32B[p1] = -16777216 | (cbmp1 * 65793);
        u32R[p1] = -16777216 | (crgh1 * 65793);
      }
    }
    return finishBuffers(THREE, buf, 1, 1, true);
  }

  // 2. 外周框（かまち）無垢柾目枠（512×512）
  function createFrameStraightWoodTextures(THREE) {
    var size = 512;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32B = buf.u32B, u32R = buf.u32R;
    var macro = noisePlanes.macro, mid = noisePlanes.mid, fine = noisePlanes.fine, sinTab = noisePlanes.sinTab;
    var inv = 1.0 / size;
    var p = 0;
    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var rowW = ((y * 3) & N_MASK) << 9;
      var rowM = ((y * 2) & N_MASK) << 9;
      var rowF = ((y * 4) & N_MASK) << 9;
      for (var x = 0; x < size; x++, p++) {
        var warp = macro[rowW | ((x >> 1) & N_MASK)] * 0.28;
        var fn = fine[rowF | ((x >> 1) & N_MASK)];
        var md = mid[rowM | ((x >> 2) & N_MASK)];
        var straight = 0.5 + 0.5 * sinTab[(((v * 18.0 + warp * 5.0) * SIN_SIZE) | 0) & SIN_MASK];
        var vessel = fn < 0.20 ? (0.20 - fn) * 2.0 : 0.0;
        var tone = straight * 0.55 + md * 0.32 + fn * 0.13 - vessel * 0.25;
        if (tone < 0) tone = 0; else if (tone > 1) tone = 1;
        var cr = (34 + 70 * tone) | 0, cg = (18 + 42 * tone) | 0, cb = (9 + 21 * tone) | 0;
        var cbmp = (118 + straight * 44 - vessel * 56) | 0; if (cbmp < 0) cbmp = 0;
        var crgh = (58 + 50 * (1.0 - straight * 0.55 + vessel * 0.45)) | 0;
        u32A[p] = -16777216 | (cb << 16) | (cg << 8) | cr;
        u32B[p] = -16777216 | (cbmp * 65793);
        u32R[p] = -16777216 | (crgh * 65793);
      }
    }
    return finishBuffers(THREE, buf, 2, 1, false);
  }

  // 3. 玉の通り道・織りウールフェルト／羅紗インレイ（1024×1024）
  function createWoolFeltRunwayTextures(THREE) {
    var size = 1024;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32B = buf.u32B, u32R = buf.u32R;
    var macro = noisePlanes.macro, fine = noisePlanes.fine, sinTab = noisePlanes.sinTab;
    var inv = 1.0 / size;

    var xWeave = new Float32Array(size);
    var xWear = new Float32Array(size);
    var xBorderU = new Float32Array(size);
    for (var x = 0; x < size; x++) {
      var u = x * inv;
      xWeave[x] = Math.sin(u * 340.0 * Math.PI);
      xWear[x] = 1.0 - smoothstep(Math.abs(u - 0.5) / 0.17);
      xBorderU[x] = u < 0.5 ? u : (1.0 - u);
    }

    for (var hy = 0; hy < 512; hy++) {
      var y0 = hy << 1;
      var v0 = y0 * inv;
      var v1 = (y0 + 1) * inv;
      var wV0 = Math.sin(v0 * 440.0 * Math.PI);
      var wV1 = Math.sin(v1 * 440.0 * Math.PI);
      var dBV = (v0 < 0.5 ? v0 : (1.0 - v0)) * 1.25;
      var inVBorderZone = dBV < 0.045;
      var rowF0 = ((y0 * 5) & N_MASK) << 9;
      var rowF1 = (((y0 + 1) * 5) & N_MASK) << 9;
      var rowM = ((y0 * 2) & N_MASK) << 9;
      var pRow0 = y0 << 10;
      var pRow1 = (y0 + 1) << 10;

      for (var x2 = 0; x2 < size; x2++) {
        var dBU = xBorderU[x2];
        var dBorder = dBU < dBV ? dBU : dBV;
        var mottled = macro[rowM | ((x2 + (x2 >> 1)) & N_MASK)] * 0.36;
        var wear = xWear[x2];
        var edgeShade = dBorder < 0.025 ? (0.74 + 0.26 * (dBorder / 0.025)) : 1.0;
        var wb = (1.0 + wear * 0.085) * edgeShade;
        var bmpScale = 125 - wear * 38;
        var rghBase = 244 - 38 * wear;
        var xF = (x2 * 4) & N_MASK;
        var wU = xWeave[x2];

        // Row y0
        var p0 = pRow0 + x2;
        var drewStitch0 = false;
        if (dBorder > 0.0278 && dBorder < 0.0362) {
          var sc0 = (dBU < dBV) ? (v0 * 52.0) : (x2 * inv * 38.0);
          var sf0 = sc0 - (sc0 | 0);
          if (sf0 > 0.22 && sf0 < 0.76) {
            var tr0 = sinTab[(((((sf0 - 0.22) / 0.54) * 0.5) * SIN_SIZE) | 0) & SIN_MASK];
            u32A[p0] = -16777216 | (((114 + 48 * tr0) | 0) << 16) | (((144 + 54 * tr0) | 0) << 8) | ((156 + 56 * tr0) | 0);
            u32B[p0] = -16777216 | (((175 + tr0 * 68) | 0) * 65793);
            u32R[p0] = -16777216 | (195 * 65793);
            drewStitch0 = true;
          }
        }
        if (!drewStitch0) {
          var hs0 = 0.5 + 0.25 * (wU + wV0);
          var np0 = fine[rowF0 | xF];
          var ft0 = mottled + np0 * 0.42 + hs0 * 0.22;
          u32A[p0] = -16777216 | ((((40 + 36 * ft0) * wb) | 0) << 16) | ((((52 + 44 * ft0) * wb) | 0) << 8) | (((36 + 38 * ft0) * wb) | 0);
          u32B[p0] = -16777216 | (((95 + (np0 * 0.6 + hs0 * 0.4) * bmpScale) | 0) * 65793);
          u32R[p0] = -16777216 | (((rghBase - hs0 * 10) | 0) * 65793);
        }

        // Row y0 + 1
        var p1 = pRow1 + x2;
        var dBV1 = inVBorderZone ? ((v1 < 0.5 ? v1 : (1.0 - v1)) * 1.25) : dBV;
        var dB1 = dBU < dBV1 ? dBU : dBV1;
        var drewStitch1 = false;
        if (dB1 > 0.0278 && dB1 < 0.0362) {
          var sc1 = (dBU < dBV1) ? (v1 * 52.0) : (x2 * inv * 38.0);
          var sf1 = sc1 - (sc1 | 0);
          if (sf1 > 0.22 && sf1 < 0.76) {
            var tr1 = sinTab[(((((sf1 - 0.22) / 0.54) * 0.5) * SIN_SIZE) | 0) & SIN_MASK];
            u32A[p1] = -16777216 | (((114 + 48 * tr1) | 0) << 16) | (((144 + 54 * tr1) | 0) << 8) | ((156 + 56 * tr1) | 0);
            u32B[p1] = -16777216 | (((175 + tr1 * 68) | 0) * 65793);
            u32R[p1] = -16777216 | (195 * 65793);
            drewStitch1 = true;
          }
        }
        if (!drewStitch1) {
          var hs1 = 0.5 + 0.25 * (wU + wV1);
          var np1 = fine[rowF1 | xF];
          var ft1 = mottled + np1 * 0.42 + hs1 * 0.22;
          u32A[p1] = -16777216 | ((((40 + 36 * ft1) * wb) | 0) << 16) | ((((52 + 44 * ft1) * wb) | 0) << 8) | (((36 + 38 * ft1) * wb) | 0);
          u32B[p1] = -16777216 | (((95 + (np1 * 0.6 + hs1 * 0.4) * bmpScale) | 0) * 65793);
          u32R[p1] = -16777216 | (((rghBase - hs1 * 10) | 0) * 65793);
        }
      }
    }
    return finishBuffers(THREE, buf, 1, 1, true);
  }

  // 4. 打撃可動域・サドルレザーパッド（512×512）
  function createSaddleLeatherPadTextures(THREE) {
    var size = 512;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32B = buf.u32B, u32R = buf.u32R;
    var cell = noisePlanes.cellular, macro = noisePlanes.macro, fine = noisePlanes.fine;
    var inv = 1.0 / size;
    var p = 0;
    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var dy = (v - 0.46) / 0.34;
      var dy2 = dy * dy;
      var dV = (v < 0.5 ? v : (1.0 - v)) * 0.7;
      var rowC1 = ((y * 2 + 150) & N_MASK) << 9;
      var rowC2 = ((y * 4 + 87) & N_MASK) << 9;
      var rowM = ((y + 200) & N_MASK) << 9;
      var rowF = ((y * 3) & N_MASK) << 9;
      for (var x = 0; x < size; x++, p++) {
        var u = x * inv;
        var dx = (u - 0.5) / 0.38;
        var dSq = dx * dx + dy2;
        var sweepRub = dSq < 1.0 ? (1.0 - dSq) * (1.0 - dSq) : 0.0;

        var dU = u < 0.5 ? u : (1.0 - u);
        var dEdge = dU < dV ? dU : dV;
        var crease = (dEdge > 0.032 && dEdge < 0.044) ? 0.72 : 1.0;
        var burnish = dEdge < 0.032 ? (0.58 + 0.42 * (dEdge / 0.032)) : 1.0;
        var eb = crease * burnish;

        var grain = (1.0 - cell[rowC1 | ((x * 3 + 61) & N_MASK)]) * 0.58 + (1.0 - cell[rowC2 | ((x * 6 + 276) & N_MASK)]) * 0.28 + fine[rowF | ((x * 3) & N_MASK)] * 0.14;
        var tone = grain * 0.52 + macro[rowM | ((x + 102) & N_MASK)] * 0.32 + sweepRub * 0.22;
        if (tone > 1) tone = 1;

        var cbmp = crease < 1.0 ? 54 : ((88 + grain * (118 - sweepRub * 28)) | 0);
        u32A[p] = -16777216 | ((((18 + 22 * tone) * eb) | 0) << 16) | ((((36 + 38 * tone) * eb) | 0) << 8) | (((68 + 58 * tone) * eb) | 0);
        u32B[p] = -16777216 | (cbmp * 65793);
        u32R[p] = -16777216 | (((164 - 50 * (sweepRub * 0.7 + grain * 0.3)) | 0) * 65793);
      }
    }
    return finishBuffers(THREE, buf, 1, 1, true);
  }

  // 5. かご置き場・渦巻きい草／コルク編み受け座（512×512）
  function createCoiledRushPadTextures(THREE) {
    var size = 512;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32B = buf.u32B, u32R = buf.u32R;
    var mid = noisePlanes.mid, fine = noisePlanes.fine, sinTab = noisePlanes.sinTab;
    var inv = 1.0 / size;
    var invTwoPi = 1.0 / (Math.PI * 2.0);
    var p = 0;

    var half = 256;
    var rQuad = new Float32Array(half * half);
    var aQuad = new Float32Array(half * half);
    for (var qy = 0; qy < half; qy++) {
      var ady = (qy + 0.5) / half;
      var qRow = qy << 8;
      for (var qx = 0; qx < half; qx++) {
        var adx = (qx + 0.5) / half;
        rQuad[qRow | qx] = Math.sqrt(adx * adx + ady * ady);
        aQuad[qRow | qx] = Math.atan2(ady, adx) * invTwoPi; // [0 .. 0.25]
      }
    }
    for (var y = 0; y < size; y++) {
      var sy = y >= half ? (y - half) : (half - 1 - y);
      var qRow2 = sy << 8;
      var yNeg = y < half;
      for (var x = 0; x < size; x++, p++) {
        var sx = x >= half ? (x - half) : (half - 1 - x);
        var qIdx = qRow2 | sx;
        var r = rQuad[qIdx];
        var a0 = aQuad[qIdx];
        // atan2(dy, dx) mapped from first-quadrant angle a0 ∈ [0..0.25] to normAng ∈ [0..1]
        var normAng = yNeg ? (x < half ? (a0) : (0.5 - a0)) : (x < half ? (1.0 - a0) : (0.5 + a0));

        var coilCoord = r * 19.0 + normAng;
        var cw = sinTab[(((coilCoord - (coilCoord | 0)) * 0.5 * SIN_SIZE) | 0) & SIN_MASK];
        var coilWave = cw > 0 ? Math.sqrt(cw) : 0.0;

        var spokePhase = normAng * 16.0;
        var spokeFrac = spokePhase - (spokePhase | 0);
        var spokeDist = spokeFrac < 0.5 ? spokeFrac : (1.0 - spokeFrac);
        if (r > 0.10 && r < 0.98 && spokeDist < 0.036 && coilWave > 0.35) {
          var tp = 1.0 - (spokeDist / 0.036);
          u32A[p] = -16777216 | (((34 + 28 * tp) | 0) << 16) | (((56 + 42 * tp) | 0) << 8) | ((74 + 54 * tp) | 0);
          u32B[p] = -16777216 | (((170 + tp * 72) | 0) * 65793);
          u32R[p] = -16777216 | (224 * 65793);
          continue;
        }

        var twist = 0.5 + 0.5 * sinTab[(((normAng * 64.0 + coilCoord * 1.43) * SIN_SIZE) | 0) & SIN_MASK];
        var rLut = (((r * 512) | 0) & N_MASK) << 9;
        var aLut = ((normAng * 1024) | 0) & N_MASK;
        var creviceAO = (0.38 + 0.62 * coilWave) * (r < 0.72 ? 0.86 : (0.86 + 0.14 * ((r - 0.72) / 0.28)));
        var tone = coilWave * 0.55 + twist * 0.18 + mid[rLut | aLut] * 0.17 + fine[rLut | ((aLut << 1) & N_MASK)] * 0.10;

        u32A[p] = -16777216 | ((((48 + 50 * tone) * creviceAO) | 0) << 16) | ((((78 + 70 * tone) * creviceAO) | 0) << 8) | (((96 + 80 * tone) * creviceAO) | 0);
        u32B[p] = -16777216 | (((42 + coilWave * 176 + twist * 26) | 0) * 65793);
        u32R[p] = -16777216 | (((205 + (1.0 - coilWave) * 40) | 0) * 65793);
      }
    }
    return finishBuffers(THREE, buf, 1, 1, true);
  }

  // 6a. 赤かご：斜め2/2網代竹編み（モノモーフィック独立関数でJIT即最適化）
  function buildBasketRedTwill(THREE) {
    var size = 512;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32B = buf.u32B, u32R = buf.u32R;
    var fine = noisePlanes.fine, sinTab = noisePlanes.sinTab;
    var inv = 1.0 / size;
    var stripVarsH = new Float32Array(16);
    var stripVarsV = new Float32Array(16);
    for (var s = 0; s < 16; s++) {
      stripVarsH[s] = hash2D(1, s, 32, 733) * 0.16;
      stripVarsV[s] = hash2D(2, s, 32, 733) * 0.16;
    }
    var p = 0;
    for (var y = 0; y < size; y++) {
      var gv = y * inv * 16.0;
      var iv = gv | 0;
      var fv = gv - iv;
      var rowFH = ((y * 5) & N_MASK) << 9;
      var rowFV = ((y >> 1) & N_MASK) << 9;
      for (var x = 0; x < size; x++, p++) {
        var gu = x * inv * 16.0;
        var iu = gu | 0;
        var fu = gu - iu;
        var phase = (iu - iv + 64) & 3;
        var horizOver = phase < 2;
        if (horizOver ? (fv < 0.065 || fv > 0.935) : (fu < 0.065 || fu > 0.935)) {
          u32A[p] = -16777216 | (9 << 16) | (6 << 8) | 28;
          u32B[p] = -16777216 | (18 * 65793);
          u32R[p] = -16777216 | (242 * 65793);
          continue;
        }
        var across = horizOver ? ((fv - 0.065) / 0.87) : ((fu - 0.065) / 0.87);
        var sVal = sinTab[(((across * 0.5) * SIN_SIZE) | 0) & SIN_MASK];
        var arch = sVal > 0 ? Math.sqrt(sVal) : 0;

        var underShadow = 1.0;
        if (horizOver) {
          if (phase === 0 && fu < 0.18) underShadow = 0.32 + 0.68 * (fu / 0.18);
          else if (phase === 1 && fu > 0.82) underShadow = 0.32 + 0.68 * ((1.0 - fu) / 0.18);
        } else {
          if (phase === 2 && fv > 0.82) underShadow = 0.32 + 0.68 * ((1.0 - fv) / 0.18);
          else if (phase === 3 && fv < 0.18) underShadow = 0.32 + 0.68 * (fv / 0.18);
        }

        var bf = horizOver ? fine[rowFH | ((x >> 1) & N_MASK)] : fine[rowFV | ((x * 5) & N_MASK)];
        var sv = horizOver ? stripVarsH[iv & 15] : stripVarsV[iu & 15];
        var lit = (arch * 0.72 + bf * 0.18 + sv) * underShadow;
        if (lit > 1) lit = 1;

        u32A[p] = -16777216 | (((10 + 42 * lit) | 0) << 16) | (((7 + 35 * lit) | 0) << 8) | ((38 + 170 * lit) | 0);
        u32B[p] = -16777216 | ((((45 + arch * 175 + bf * 24) * (0.45 + 0.55 * underShadow)) | 0) * 65793);
        u32R[p] = -16777216 | (((236 - 110 * (arch * underShadow)) | 0) * 65793);
      }
    }
    return finishBuffers(THREE, buf, 3, 2, false);
  }

  // 6b. 青かご：太細交互の横輪積み柳編み
  function buildBasketBlueCoiled(THREE) {
    var size = 512;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32B = buf.u32B, u32R = buf.u32R;
    var macro = noisePlanes.macro, fine = noisePlanes.fine, sinTab = noisePlanes.sinTab;
    var inv = 1.0 / size;
    var p = 0;
    for (var y = 0; y < size; y++) {
      var pairV = y * inv * 12.0;
      var pairIdx = pairV | 0;
      var pf = pairV - pairIdx;
      var isThick = pf < 0.64;
      var rodLocalV = isThick ? (pf / 0.64) : ((pf - 0.64) / 0.36);
      var isGapRow = (rodLocalV < 0.08 || rodLocalV > 0.92);
      var cylRaw = isGapRow ? 0 : sinTab[(((((rodLocalV - 0.08) / 0.84) * 0.5) * SIN_SIZE) | 0) & SIN_MASK];
      var cylProf = cylRaw > 0 ? Math.sqrt(cylRaw) : 0;
      var rowNum = pairIdx * 2 + (isThick ? 0 : 1);
      var hScale = isThick ? 1.0 : 0.82;
      var rowF = ((y * 5) & N_MASK) << 9;
      var rowM = ((y * 2) & N_MASK) << 9;

      for (var x = 0; x < size; x++, p++) {
        if (isGapRow) {
          u32A[p] = -16777216 | (46 << 16) | (22 << 8) | 8;
          u32B[p] = -16777216 | (16 * 65793);
          u32R[p] = -16777216 | (244 * 65793);
          continue;
        }
        var stakeU = x * inv * 8.0;
        var stakeIdx = stakeU | 0;
        var sf = stakeU - stakeIdx;

        if (!isThick && sf > 0.36 && sf < 0.64 && ((rowNum + stakeIdx) & 1) === 0) {
          var sp = sinTab[(((0.25 - ((sf - 0.5) / 0.14) * 0.25) * SIN_SIZE) | 0) & SIN_MASK];
          u32A[p] = -16777216 | (((66 + 126 * sp) | 0) << 16) | (((34 + 90 * sp) | 0) << 8) | ((12 + 34 * sp) | 0);
          u32B[p] = -16777216 | (((145 + sp * 88) | 0) * 65793);
          u32R[p] = -16777216 | (186 * 65793);
          continue;
        }

        var weaveWave = 0.5 + 0.5 * sinTab[((((sf + (rowNum & 1)) * 0.5 + 0.25)) * SIN_SIZE | 0) & SIN_MASK];
        var shade = (cylProf * 0.62 + weaveWave * 0.24 + fine[rowF | (x & N_MASK)] * 0.14) * hScale * (0.86 + 0.22 * macro[rowM | (x & N_MASK)]);
        if (shade > 1) shade = 1;

        u32A[p] = -16777216 | (((46 + 140 * shade) | 0) << 16) | (((22 + 94 * shade) | 0) << 8) | ((8 + 30 * shade) | 0);
        u32B[p] = -16777216 | (((38 + (cylProf * 150 + weaveWave * 52) * hScale) | 0) * 65793);
        u32R[p] = -16777216 | (((242 - 58 * (cylProf * weaveWave)) | 0) * 65793);
      }
    }
    return finishBuffers(THREE, buf, 3, 2, false);
  }

  // 6c. 緑かご：3軸六つ目透かし竹編み＋深緑麻内張り
  function buildBasketGreenHex(THREE) {
    var size = 512;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32B = buf.u32B, u32R = buf.u32R;
    var fine = noisePlanes.fine, sinTab = noisePlanes.sinTab;
    var inv = 1.0 / size;
    var halfW = 0.155;
    var p = 0;
    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var pA = v * 12.0;
      var iA = pA | 0;
      var dA = Math.abs((pA - iA) - 0.5);
      var hitA = dA < halfW;
      var linenV = 0.5 + 0.5 * sinTab[((v * 90.0 * SIN_SIZE) | 0) & SIN_MASK];
      var rowF = ((y * 3) & N_MASK) << 9;

      for (var x = 0; x < size; x++, p++) {
        var u = x * inv;
        var pB = u * 10.0 + v * 6.0;
        var pC = -u * 10.0 + v * 6.0 + 40.0;
        var iB = pB | 0;
        var iC = pC | 0;
        var dB = Math.abs((pB - iB) - 0.5);
        var dC = Math.abs((pC - iC) - 0.5);
        var hitB = dB < halfW;
        var hitC = dC < halfW;

        if (!hitA && !hitB && !hitC) {
          var eA = dA - halfW, eB = dB - halfW, eC = dC - halfW;
          var minE = eA < eB ? (eA < eC ? eA : eC) : (eB < eC ? eB : eC);
          var drop = minE >= 0.12 ? 1.0 : (0.52 + 0.48 * (minE / 0.12));
          var linenU = 0.5 + 0.5 * sinTab[((u * 90.0 * SIN_SIZE) | 0) & SIN_MASK];
          var lin = (linenU * 0.5 + linenV * 0.5) * fine[rowF | ((x * 4) & N_MASK)];
          u32A[p] = -16777216 | ((((14 + 13 * lin) * drop) | 0) << 16) | ((((24 + 22 * lin) * drop) | 0) << 8) | (((8 + 11 * lin) * drop) | 0);
          u32B[p] = -16777216 | (((20 + lin * 16) | 0) * 65793);
          u32R[p] = -16777216 | (240 * 65793);
          continue;
        }

        var topAxis = 0;
        var underCast = 1.0;
        if (hitA && hitB) { topAxis = ((iA + iB) & 1) === 0 ? 0 : 1; underCast = 0.88; }
        else if (hitB && hitC) { topAxis = ((iB + iC) & 1) === 0 ? 1 : 2; underCast = 0.88; }
        else if (hitC && hitA) { topAxis = ((iC + iA) & 1) === 0 ? 2 : 0; underCast = 0.88; }
        else if (hitA) topAxis = 0;
        else if (hitB) topAxis = 1;
        else topAxis = 2;

        var dc = topAxis === 0 ? dA : (topAxis === 1 ? dB : dC);
        if (topAxis === 0 && ((dB < 0.245 && ((iA + iB) & 1) !== 0) || (dC < 0.245 && ((iC + iA) & 1) === 0))) underCast = 0.56;
        else if (topAxis === 1 && ((dA < 0.245 && ((iA + iB) & 1) === 0) || (dC < 0.245 && ((iB + iC) & 1) !== 0))) underCast = 0.56;
        else if (topAxis === 2 && ((dB < 0.245 && ((iB + iC) & 1) === 0) || (dA < 0.245 && ((iC + iA) & 1) !== 0))) underCast = 0.56;

        var cRaw = sinTab[(((0.25 - (dc / halfW) * 0.25) * SIN_SIZE) | 0) & SIN_MASK];
        var stripArch = cRaw > 0 ? Math.sqrt(cRaw) : 0;
        var fib = fine[rowF | ((x * 3 + topAxis * 150) & N_MASK)];
        var lit2 = (stripArch * 0.78 + fib * 0.22) * underCast;

        u32A[p] = -16777216 | (((34 + 56 * lit2) | 0) << 16) | (((62 + 102 * lit2) | 0) << 8) | ((18 + 28 * lit2) | 0);
        u32B[p] = -16777216 | (((96 + stripArch * 144 * underCast) | 0) * 65793);
        u32R[p] = -16777216 | (((205 - 87 * (stripArch * underCast)) | 0) * 65793);
      }
    }
    return finishBuffers(THREE, buf, 3, 2, false);
  }

  // 6d. 天然籐・麻編み
  function buildNaturalRattan(THREE) {
    var size = 512;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32B = buf.u32B, u32R = buf.u32R;
    var fine = noisePlanes.fine, sinTab = noisePlanes.sinTab;
    var inv = 1.0 / size;
    var p = 0;
    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var cane = 0.5 + 0.5 * sinTab[((v * 20.0 * SIN_SIZE) | 0) & SIN_MASK];
      var rowF = ((y * 4) & N_MASK) << 9;
      for (var x = 0; x < size; x++, p++) {
        var twist = 0.5 + 0.5 * sinTab[(((x * inv * 18.0 + v * 9.0) * SIN_SIZE) | 0) & SIN_MASK];
        var sh = twist * 0.45 + cane * 0.38 + fine[rowF | ((x * 2) & N_MASK)] * 0.17;
        u32A[p] = -16777216 | (((32 + 78 * sh) | 0) << 16) | (((62 + 110 * sh) | 0) << 8) | ((88 + 126 * sh) | 0);
        u32B[p] = -16777216 | (((64 + sh * 168) | 0) * 65793);
        u32R[p] = -16777216 | (((218 - 66 * sh) | 0) * 65793);
      }
    }
    return finishBuffers(THREE, buf, 3, 2, false);
  }

  function createDistinctBasketTextures(THREE, styleType) {
    if (styleType === 'red_twill') return buildBasketRedTwill(THREE);
    if (styleType === 'blue_coiled') return buildBasketBlueCoiled(THREE);
    if (styleType === 'green_hex') return buildBasketGreenHex(THREE);
    return buildNaturalRattan(THREE);
  }

  function createDarkLinenLinerTextures(THREE) {
    var size = 256;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32B = buf.u32B, u32R = buf.u32R;
    var fine = noisePlanes.fine, sinTab = noisePlanes.sinTab;
    var inv = 1.0 / size;
    var p = 0;
    for (var y = 0; y < size; y++) {
      var wv = 0.5 + 0.5 * sinTab[((y * inv * 64.0 * SIN_SIZE) | 0) & SIN_MASK];
      var rowF = ((y * 2) & N_MASK) << 9;
      for (var x = 0; x < size; x++, p++) {
        var wu = 0.5 + 0.5 * sinTab[((x * inv * 64.0 * SIN_SIZE) | 0) & SIN_MASK];
        var w = wu * 0.42 + wv * 0.42 + fine[rowF | ((x * 2) & N_MASK)] * 0.16;
        u32A[p] = -16777216 | (((15 + 15 * w) | 0) << 16) | (((26 + 26 * w) | 0) << 8) | ((9 + 11 * w) | 0);
        u32B[p] = -16777216 | (((90 + w * 70) | 0) * 65793);
        u32R[p] = -16777216 | (242 * 65793);
      }
    }
    return finishBuffers(THREE, buf, 4, 2, false);
  }

  // 7. 砂岩切石ブロック個別テクスチャ（512×512）
  function createCutSandstoneBlockTextures(THREE) {
    var size = 512;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32B = buf.u32B, u32R = buf.u32R;
    var macro = noisePlanes.macro, mid = noisePlanes.mid, fine = noisePlanes.fine, sinTab = noisePlanes.sinTab;
    var inv = 1.0 / size;
    var p = 0;
    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var mossV = v > 0.70 ? smoothstep((v - 0.70) / 0.30) : 0.0;
      var rowW = (y & N_MASK) << 9;
      var rowM = ((y * 2) & N_MASK) << 9;
      var rowF = ((y * 3) & N_MASK) << 9;
      for (var x = 0; x < size; x++, p++) {
        var warp = macro[rowW | (x & N_MASK)];
        var grain = fine[rowF | ((x * 3) & N_MASK)];
        var md = mid[rowM | ((x * 2) & N_MASK)];

        var strata = 0.5 + 0.5 * sinTab[(((v * 5.5 + warp * 1.4) * SIN_SIZE) | 0) & SIN_MASK];
        var chRaw = 0.5 + 0.5 * sinTab[(((x * inv * 34.0 + v * 19.0 + md * 2.2) * SIN_SIZE) | 0) & SIN_MASK];
        var chisel = chRaw * chRaw;
        var moss = mossV * (warp > 0.28 ? Math.min(1.0, (warp - 0.28) * 2.2) : 0.0) * 0.75;

        var st = strata * 0.32 + md * 0.34 + grain * 0.22 + chisel * 0.12;
        var sr = 82 + 90 * st, sg = 72 + 82 * st, sb = 58 + 68 * st;
        u32A[p] = -16777216 | (((sb + (44 + grain * 18 - sb) * moss) | 0) << 16) | (((sg + (72 + grain * 28 - sg) * moss) | 0) << 8) | ((sr + (56 + grain * 24 - sr) * moss) | 0);
        u32B[p] = -16777216 | (((78 + strata * 34 + grain * 74 + chisel * 52) | 0) * 65793);
        u32R[p] = -16777216 | (((204 + 34 * (1.0 - grain * 0.5 + moss * 0.4)) | 0) * 65793);
      }
    }
    return finishBuffers(THREE, buf, 1, 1, false);
  }

  // 8a. 透き漆ろくろ木球（512×512）
  function ensureUrushiBase(THREE) {
    if (urushiBaseCache) return urushiBaseCache;
    ensureNoisePlanes();
    var size = 512;
    var count = size * size;
    var depthArr = new Float32Array(count);
    var buf = allocBuffers(size);
    var u32B = buf.u32B, u32R = buf.u32R;
    var macro = noisePlanes.macro, fine = noisePlanes.fine, sinTab = noisePlanes.sinTab;
    var inv = 1.0 / size;
    var p = 0;
    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var rowW = (y & N_MASK) << 9;
      var rowF = ((y * 2) & N_MASK) << 9;
      for (var x = 0; x < size; x++, p++) {
        var warp = macro[rowW | (x & N_MASK)];
        var fn = fine[rowF | ((x * 2) & N_MASK)];
        var uSin = sinTab[((x * inv * SIN_SIZE) | 0) & SIN_MASK] * 0.35;
        var lr = 0.5 + 0.5 * sinTab[(((v * 10.0 + warp * 1.7 + uSin) * SIN_SIZE) | 0) & SIN_MASK];
        lr = lr * (1.25 - 0.25 * lr);
        depthArr[p] = 0.48 + lr * 0.42 + fn * 0.10;
        u32B[p] = -16777216 | (((122 + lr * 14 + fn * 6) | 0) * 65793);
        u32R[p] = -16777216 | (((16 + (1.0 - lr) * 16) | 0) * 65793);
      }
    }
    var baseSet = finishBuffers(THREE, buf, 1, 1, false);
    urushiBaseCache = { size: size, depthArr: depthArr, bumpMap: baseSet.bumpMap, roughnessMap: baseSet.roughnessMap };
    return urushiBaseCache;
  }

  function createUrushiLacquerTextures(THREE, baseRGB) {
    var base = ensureUrushiBase(THREE);
    var size = base.size;
    var depthArr = base.depthArr;
    var cA = document.createElement('canvas');
    cA.width = cA.height = size;
    var ctxA = cA.getContext('2d');
    var imgA = ctxA.createImageData(size, size);
    var hasU32 = IS_LITTLE_ENDIAN && imgA.data.buffer;
    var u32A = hasU32 ? new Int32Array(imgA.data.buffer) : null;
    var dA = imgA.data;

    var br = baseRGB[0], bg = baseRGB[1], bb = baseRGB[2];
    var count = size * size;
    for (var i = 0; i < count; i++) {
      var d = depthArr[i];
      var cr = (br * d) | 0; if (cr > 255) cr = 255;
      var cg = (bg * d) | 0; if (cg > 255) cg = 255;
      var cb = (bb * d) | 0; if (cb > 255) cb = 255;
      if (u32A) {
        u32A[i] = -16777216 | (cb << 16) | (cg << 8) | cr;
      } else {
        var idx = i << 2;
        dA[idx] = cr; dA[idx + 1] = cg; dA[idx + 2] = cb; dA[idx + 3] = 255;
      }
    }
    ctxA.putImageData(imgA, 0, 0);
    var mapTex = new THREE.CanvasTexture(cA);
    mapTex.wrapS = mapTex.wrapT = THREE.RepeatWrapping;
    mapTex.anisotropy = 4;
    applySRGB(THREE, mapTex);
    mapTex.needsUpdate = true;

    return { map: mapTex, bumpMap: base.bumpMap, roughnessMap: base.roughnessMap };
  }

  // 8b. 内部クラック・気泡透け琥珀共鳴珠（512×512: 深紅褐色外縁〜黄金樹脂内部クラック＆気泡内包物）
  function createAmberGemTextures(THREE) {
    var size = 512;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32B = buf.u32B, u32R = buf.u32R;
    var cell = noisePlanes.cellular, macro = noisePlanes.macro, mid = noisePlanes.mid, fine = noisePlanes.fine, sinTab = noisePlanes.sinTab;
    var inv = 1.0 / size;
    var p = 0;
    for (var y = 0; y < size; y++) {
      var latGlow = sinTab[(((y * inv * 0.5) * SIN_SIZE) | 0) & SIN_MASK];
      var rowM = (y & N_MASK) << 9;
      var rowF = ((y * 2) & N_MASK) << 9;
      for (var x = 0; x < size; x++, p++) {
        var cloud = macro[rowM | (x & N_MASK)];
        var swirl = mid[rowM | ((x + 173) & N_MASK)];
        var warpX = (x + ((cloud * 64) | 0)) & N_MASK;
        var warpY = (y + ((swirl * 64) | 0)) & N_MASK;
        var c = cell[(warpY << 9) | warpX];
        var micro = fine[rowF | ((x * 2) & N_MASK)];

        // 鋭く繊細な黄金クラック脈と気泡きらめき
        var vein = c > 0.72 ? ((c - 0.72) * 3.57) : 0.0;
        vein = vein * vein;
        var bubble = micro > 0.88 ? ((micro - 0.88) * 8.33) : 0.0;
        bubble = bubble * bubble;

        var bodyDepth = latGlow * 0.52 + cloud * 0.34 + swirl * 0.14;
        var glow = bodyDepth * 0.76 + vein * 0.42 + bubble * 0.48;
        if (glow > 1) glow = 1;
        var glowSq = glow * glow;

        var cr = (92 + 163 * glow) | 0;
        var cg = (32 + 176 * (glow * 0.55 + glowSq * 0.45)) | 0;
        var cb = (6 + 82 * glowSq * glow) | 0;
        u32A[p] = -16777216 | (cb << 16) | (cg << 8) | cr;
        u32B[p] = -16777216 | (((124 + vein * 18 + bubble * 14) | 0) * 65793);
        u32R[p] = -16777216 | (((10 + (1.0 - glow) * 14) | 0) * 65793);
      }
    }
    return finishBuffers(THREE, buf, 1, 1, false);
  }

  // 9. 槌目アンティーク真鍮（512×512: 手打ち槌目ファセット・古美ブロンズ凹部＋鏡面黄金稜線）
  function createHammeredBrassTextures(THREE) {
    var size = 512;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32B = buf.u32B, u32R = buf.u32R;
    var cell = noisePlanes.cellular, macro = noisePlanes.macro, mid = noisePlanes.mid, fine = noisePlanes.fine;
    var p = 0;
    for (var y = 0; y < size; y++) {
      var rowC1 = (y & N_MASK) << 9;
      var rowC2 = (((y + (y >> 1)) + 97) & N_MASK) << 9;
      var rowF = (y & N_MASK) << 9;
      for (var x = 0; x < size; x++, p++) {
        var h1 = cell[rowC1 | (x & N_MASK)];
        var h2 = cell[rowC2 | (((x + (x >> 1)) + 189) & N_MASK)];
        var cloud = macro[rowF | (x & N_MASK)];
        var sheenVar = mid[rowF | ((x + 83) & N_MASK)];
        var ridge = h1 * 0.62 + h2 * 0.24 + sheenVar * 0.14;

        // 槌目の面全体が金属光沢を持ち、境界の古い凹みのみ古美パティナが沈む自然な磨き分け
        var pt = (ridge + 0.12) * 1.12;
        if (pt < 0) pt = 0; else if (pt > 1) pt = 1;
        var polished = pt * (1.35 - 0.35 * pt);
        var deepCrevice = ridge < 0.24 ? ((0.24 - ridge) * 3.2) : 0.0;
        var brush = fine[rowF | ((x * 2) & N_MASK)];
        var verd = deepCrevice * (cloud > 0.58 ? ((cloud - 0.58) * 1.6) : 0.0);

        var baseR = lerp(88, 246, polished) - deepCrevice * 36;
        var baseG = lerp(66, 208, polished) - deepCrevice * 28;
        var baseB = lerp(26, 118, polished) - deepCrevice * 10;
        var brFactor = 0.94 + brush * 0.10;

        var cr = ((baseR + (56 - baseR) * verd) * brFactor) | 0; if (cr < 0) cr = 0; else if (cr > 255) cr = 255;
        var cg = ((baseG + (88 - baseG) * verd) * brFactor) | 0; if (cg < 0) cg = 0; else if (cg > 255) cg = 255;
        var cb = ((baseB + (68 - baseB) * verd) * brFactor) | 0; if (cb < 0) cb = 0; else if (cb > 255) cb = 255;

        u32A[p] = -16777216 | (cb << 16) | (cg << 8) | cr;
        u32B[p] = -16777216 | (((72 + ridge * 148 + brush * 16) | 0) * 65793);
        u32R[p] = -16777216 | (((148 - 110 * polished + deepCrevice * 30) | 0) * 65793);
      }
    }
    return finishBuffers(THREE, buf, 2, 2, false);
  }

  function createBambooRubberRodTextures(THREE) {
    var size = 512;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32B = buf.u32B, u32R = buf.u32R;
    var macro = noisePlanes.macro, fine = noisePlanes.fine, sinTab = noisePlanes.sinTab;
    var inv = 1.0 / size;
    var p = 0;
    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var rowF = ((y * 4) & N_MASK) << 9;
      var rowM = (y & N_MASK) << 9;
      for (var x = 0; x < size; x++, p++) {
        var u = x * inv;
        var du = Math.abs(u - 0.5);
        if (du < 0.165) {
          var knurl = 0.5 + 0.5 * sinTab[(((u + v) * 23.0 * SIN_SIZE) | 0) & SIN_MASK] * sinTab[(((u - v + 4.0) * 23.0 * SIN_SIZE) | 0) & SIN_MASK];
          var ge = (0.165 - du) < 0.012 ? 0.65 : 1.0;
          u32A[p] = -16777216 | ((((28 + 26 * knurl) * ge) | 0) << 16) | ((((66 + 50 * knurl) * ge) | 0) << 8) | (((142 + 76 * knurl) * ge) | 0);
          u32B[p] = -16777216 | (((76 + knurl * 144) | 0) * 65793);
          u32R[p] = -16777216 | (((148 + (1.0 - knurl) * 62) | 0) * 65793);
        } else if (Math.abs(u - 0.24) < 0.011 || Math.abs(u - 0.76) < 0.011) {
          u32A[p] = -16777216 | (24 << 16) | (52 << 8) | 78;
          u32B[p] = -16777216 | (224 * 65793);
          u32R[p] = -16777216 | (128 * 65793);
        } else {
          var fib = fine[rowF | ((x >> 1) & N_MASK)];
          var tone = 0.38 + fib * 0.42 + macro[rowM | (x & N_MASK)] * 0.20;
          u32A[p] = -16777216 | (((44 + 48 * tone) | 0) << 16) | (((98 + 76 * tone) | 0) << 8) | ((136 + 88 * tone) | 0);
          u32B[p] = -16777216 | (((108 + fib * 84) | 0) * 65793);
          u32R[p] = -16777216 | (((68 + (1.0 - fib) * 54) | 0) * 65793);
        }
      }
    }
    return finishBuffers(THREE, buf, 1, 1, true);
  }

  // 10a. 作業手袋・厚手綾織り帆布（512×512）
  function createGloveCanvasTextures(THREE) {
    var size = 512;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32B = buf.u32B, u32R = buf.u32R;
    var mid = noisePlanes.mid, fine = noisePlanes.fine, sinTab = noisePlanes.sinTab;
    var inv = 1.0 / size;
    var p = 0;
    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var rowM = ((y * 2) & N_MASK) << 9;
      var rowF = ((y * 3) & N_MASK) << 9;
      for (var x = 0; x < size; x++, p++) {
        var u = x * inv;
        var twill = 0.5 + 0.5 * sinTab[(((u * 52.0 + v * 26.0) * SIN_SIZE) | 0) & SIN_MASK];
        var cross = 0.5 + 0.5 * sinTab[(((u * 26.0 - v * 52.0 + 60.25) * SIN_SIZE) | 0) & SIN_MASK];
        var w = twill * 0.46 + cross * 0.28 + mid[rowM | ((x * 2) & N_MASK)] * 0.16 + fine[rowF | ((x * 3) & N_MASK)] * 0.10;
        u32A[p] = -16777216 | (((118 + 56 * w) | 0) << 16) | (((146 + 58 * w) | 0) << 8) | ((164 + 58 * w) | 0);
        u32B[p] = -16777216 | (((86 + w * 118) | 0) * 65793);
        u32R[p] = -16777216 | (((216 + (1.0 - w) * 32) | 0) * 65793);
      }
    }
    return finishBuffers(THREE, buf, 3, 3, false);
  }

  // 10b. 作業手袋・濃茶スエード当て革（512×512）
  function createGloveSuedeTextures(THREE) {
    var size = 512;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32B = buf.u32B, u32R = buf.u32R;
    var macro = noisePlanes.macro, mid = noisePlanes.mid, fine = noisePlanes.fine;
    var p = 0;
    for (var y = 0; y < size; y++) {
      var rowF = ((y * 5) & N_MASK) << 9;
      var rowM = ((y * 2) & N_MASK) << 9;
      var rowW = (y & N_MASK) << 9;
      for (var x = 0; x < size; x++, p++) {
        var nap = fine[rowF | ((x * 5) & N_MASK)];
        var t = nap * 0.52 + mid[rowM | ((x * 2) & N_MASK)] * 0.30 + macro[rowW | (x & N_MASK)] * 0.18;
        u32A[p] = -16777216 | (((28 + 18 * t) | 0) << 16) | (((48 + 26 * t) | 0) << 8) | ((78 + 38 * t) | 0);
        u32B[p] = -16777216 | (((92 + nap * 108) | 0) * 65793);
        u32R[p] = -16777216 | (((176 + (1.0 - nap) * 44) | 0) * 65793);
      }
    }
    return finishBuffers(THREE, buf, 2, 2, false);
  }

  // 11a. 庭園地面（1024×1024: 2×2マクロブロック展開＋1024フル解像度草葉ディテール）
  function createMeadowGroundTextures(THREE) {
    var size = 1024;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32B = buf.u32B, u32R = buf.u32R;
    var macro = noisePlanes.macro, mid = noisePlanes.mid, fine = noisePlanes.fine, cell = noisePlanes.cellular;
    for (var hy = 0; hy < 512; hy++) {
      var y0 = hy << 1;
      var rowW = hy << 9;
      var rowS = (((hy + (hy >> 1)) + 97) & N_MASK) << 9;
      var rowC = ((hy * 4) & N_MASK) << 9;
      var rowF0 = ((y0 * 3) & N_MASK) << 9;
      var rowF1 = (((y0 + 1) * 3) & N_MASK) << 9;
      var pRow0 = y0 << 10;
      var pRow1 = (y0 + 1) << 10;

      for (var hx = 0; hx < 512; hx++) {
        var patch = macro[rowW | hx];
        var subPatch = mid[rowS | ((hx + (hx >> 1) + 169) & N_MASK)];
        var cloverCell = cell[rowC | ((hx * 4) & N_MASK)];

        var soilMask = 0.0;
        if (patch < 0.35) {
          var st = (0.35 - patch) * 6.25; if (st > 1.0) st = 1.0;
          soilMask = st * st * (3.0 - 2.0 * st);
        }
        var mossMask = 0.0;
        if (subPatch < 0.52 && soilMask < 0.999) {
          var mt = (0.52 - subPatch) * 4.545; if (mt > 1.0) mt = 1.0;
          mossMask = mt * mt * (3.0 - 2.0 * mt) * (1.0 - soilMask) * 0.82;
        }
        var cloverPatch = 0.0, cloverLeaf = 0.0;
        if (patch > 0.60) {
          var ct = (patch - 0.60) * 4.545; if (ct > 1.0) ct = 1.0;
          cloverPatch = ct * ct * (3.0 - 2.0 * ct);
          if (cloverCell < 0.65) {
            var lt = (0.65 - cloverCell) * 2.857; if (lt > 1.0) lt = 1.0;
            cloverLeaf = cloverPatch * lt * lt * (3.0 - 2.0 * lt) * 0.55;
          }
        }

        // 2×2ブロック共通のベース色係数 (color = baseC + slopeC * blades)
        var baseR = 52 + 23 * patch, slopeR = 23.0;
        var baseG = 94 + 26 * patch, slopeG = 26.0;
        var baseB = 34.0, slopeB = 24.0;
        if (mossMask > 0.001) {
          baseR += (24 - baseR) * mossMask; slopeR += (18 - slopeR) * mossMask;
          baseG += (50 - baseG) * mossMask; slopeG += (24 - slopeG) * mossMask;
          baseB += (22 - baseB) * mossMask; slopeB += (12 - slopeB) * mossMask;
        }
        if (cloverLeaf > 0.001) {
          var cR = 44 + cloverCell * 26, cG = 106 + cloverCell * 34, cB = 42 + cloverCell * 20;
          baseR += (cR - baseR) * cloverLeaf; slopeR *= (1.0 - cloverLeaf);
          baseG += (cG - baseG) * cloverLeaf; slopeG *= (1.0 - cloverLeaf);
          baseB += (cB - baseB) * cloverLeaf; slopeB *= (1.0 - cloverLeaf);
        }
        if (soilMask > 0.001) {
          baseR += (38 - baseR) * soilMask; slopeR += (24 - slopeR) * soilMask;
          baseG += (28 - baseG) * soilMask; slopeG += (18 - slopeG) * soilMask;
          baseB += (18 - baseB) * soilMask; slopeB += (12 - slopeB) * soilMask;
        }
        var canBlossom = (cloverPatch > 0.55 && cloverCell < 0.26);
        var x0 = hx << 1;

        for (var dy = 0; dy < 2; dy++) {
          var rF = dy === 0 ? rowF0 : rowF1;
          var pBase = (dy === 0 ? pRow0 : pRow1) + x0;
          for (var dx = 0; dx < 2; dx++) {
            var blades = fine[rF | (((x0 + dx) * 3) & N_MASK)];
            var gr = baseR + slopeR * blades;
            var gg = baseG + slopeG * blades;
            var gb = baseB + slopeB * blades;
            if (canBlossom && blades > 0.87) {
              gr += (226 - gr) * 0.72; gg += (232 - gg) * 0.72; gb += (210 - gb) * 0.72;
            }
            var gBump = 96 + blades * 132 + cloverLeaf * 40;
            var gRough = 196 + (1.0 - blades) * 42;
            var p = pBase + dx;
            u32A[p] = -16777216 | ((gb | 0) << 16) | ((gg | 0) << 8) | (gr | 0);
            u32B[p] = -16777216 | (((gBump + (58 + blades * 54 - gBump) * soilMask) | 0) * 65793);
            u32R[p] = -16777216 | (((gRough + (214 - gRough) * soilMask) | 0) * 65793);
          }
        }
      }
    }
    return finishBuffers(THREE, buf, 5, 5, false);
  }

  // 11b. 樹木葉叢専用テクスチャ（512×512: 純粋ピクセルSDFによる3層重なり広葉樹シルエット・主脈側脈・奥の深い枝影）
  function createFoliageClusterTextures(THREE) {
    var size = 512;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32B = buf.u32B, u32R = buf.u32R;
    var fine = noisePlanes.fine, macro = noisePlanes.macro;

    // 最奥の深い枝影ベース RGB [16, 38, 18] で初期化
    var total = size * size;
    var baseCol = -16777216 | (18 << 16) | (36 << 8) | 16;
    var baseBmp = -16777216 | (22 * 65793);
    var baseRgh = -16777216 | (236 * 65793);
    u32A.fill(baseCol);
    u32B.fill(baseBmp);
    u32R.fill(baseRgh);

    // 3層（下層暗葉・中層翠葉・表層日向若葉）計210枚の尖頭広葉樹スタンプを直接ピクセルラスタライズ
    var layerConfigs = [
      { count: 70, rx: 31, ry: 16, r0: 26, r1: 48, g0: 58, g1: 88, b0: 24, b1: 38, bmpBase: 76 },
      { count: 76, rx: 27, ry: 14, r0: 54, r1: 88, g0: 98, g1: 142, b0: 38, b1: 58, bmpBase: 132 },
      { count: 68, rx: 23, ry: 12, r0: 90, r1: 132, g0: 140, g1: 184, b0: 54, b1: 80, bmpBase: 184 }
    ];

    for (var li = 0; li < 3; li++) {
      var L = layerConfigs[li];
      for (var i = 0; i < L.count; i++) {
        var h1 = hash2D(i, li * 19 + 1, 256, 2111);
        var h2 = hash2D(i, li * 19 + 2, 256, 2333);
        var h3 = hash2D(i, li * 19 + 3, 256, 2557);
        var h4 = hash2D(i, li * 19 + 4, 256, 2777);

        var cx = h1 * size;
        var cy = h2 * size;
        var ang = (h3 - 0.5) * 6.283185;
        var cosA = Math.cos(ang);
        var sinA = Math.sin(ang);
        var sc = 0.80 + h4 * 0.44;
        var rx = L.rx * sc;
        var ry = L.ry * sc;
        var invRx = 1.0 / rx;
        var invRy = 1.0 / ry;
        var sinTab = noisePlanes.sinTab;
        var extX = Math.ceil(Math.abs(cosA) * rx * 1.1 + Math.abs(sinA) * ry * 1.2) + 1;
        var extY = Math.ceil(Math.abs(sinA) * rx * 1.1 + Math.abs(cosA) * ry * 1.2) + 1;

        var lr = L.r0 + (L.r1 - L.r0) * h4;
        var lg = L.g0 + (L.g1 - L.g0) * h3;
        var lb = L.b0 + (L.b1 - L.b0) * h4;

        var minY = (cy - extY) | 0;
        var maxY = (cy + extY) | 0;
        var minX = (cx - extX) | 0;
        var maxX = (cx + extX) | 0;

        for (var py = minY; py <= maxY; py++) {
          var dy = py - cy;
          var wy = py & N_MASK;
          var rowOff = wy << 9;
          var dySin = dy * sinA;
          var dyCos = dy * cosA;
          for (var px = minX; px <= maxX; px++) {
            var dx = px - cx;
            var lx = (dx * cosA + dySin) * invRx;
            if (lx < -1.0 || lx > 1.08) continue;
            var ly = (-dx * sinA + dyCos) * invRy;
            var aly = ly < 0 ? -ly : ly;
            var taper = (1.0 - lx * lx * 0.92) * (0.94 - 0.14 * lx);
            if (aly > taper + 0.18) continue;

            var wx = px & N_MASK;
            var pIdx = rowOff | wx;

            if (aly > taper) {
              if (ly > 0) {
                var oldC = u32A[pIdx];
                var or0 = ((oldC & 255) * 0.62) | 0;
                var og0 = (((oldC >> 8) & 255) * 0.62) | 0;
                var ob0 = (((oldC >> 16) & 255) * 0.62) | 0;
                u32A[pIdx] = -16777216 | (ob0 << 16) | (og0 << 8) | or0;
              }
              continue;
            }

            var edgeFrac = aly / (taper + 0.001);
            var dome = 1.0 - edgeFrac * edgeFrac * 0.35;
            var midrib = aly < 0.075 ? (1.0 - aly * 13.33) * 0.24 : 0.0;
            var svRaw = sinTab[(((lx * 3.5 - aly * 1.4 + 4.25) * SIN_SIZE) | 0) & SIN_MASK];
            var sideVein = (aly > 0.06 && edgeFrac < 0.85 && svRaw > 0) ? svRaw * 0.09 : 0.0;
            var rimLit = edgeFrac > 0.84 ? (edgeFrac - 0.84) * 0.85 : 0.0;
            var micro = fine[rowOff | wx] * 0.14 - 0.06;

            var shade = dome + midrib + sideVein + rimLit + micro + (ly < 0 ? 0.06 : -0.05);
            var cr = (lr * shade) | 0; if (cr < 0) cr = 0; else if (cr > 255) cr = 255;
            var cg = (lg * shade) | 0; if (cg < 0) cg = 0; else if (cg > 255) cg = 255;
            var cb = (lb * shade) | 0; if (cb < 0) cb = 0; else if (cb > 255) cb = 255;
            var cbmp = (L.bmpBase + dome * 42 + midrib * 48) | 0; if (cbmp > 255) cbmp = 255;
            var crgh = (168 - dome * 32 - midrib * 16) | 0;

            u32A[pIdx] = -16777216 | (cb << 16) | (cg << 8) | cr;
            u32B[pIdx] = -16777216 | (cbmp * 65793);
            u32R[pIdx] = -16777216 | (crgh * 65793);
          }
        }
      }
    }
    return finishBuffers(THREE, buf, 2, 2, false);
  }

  function createTreeBarkTextures(THREE) {
    var size = 512;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32B = buf.u32B, u32R = buf.u32R;
    var macro = noisePlanes.macro, fine = noisePlanes.fine, sinTab = noisePlanes.sinTab;
    var inv = 1.0 / size;
    var p = 0;
    for (var y = 0; y < size; y++) {
      var rowW = (y & N_MASK) << 9;
      var rowF = ((y * 2) & N_MASK) << 9;
      for (var x = 0; x < size; x++, p++) {
        var fr = 0.5 + 0.5 * sinTab[(((x * inv * 14.0 + macro[rowW | ((x * 2) & N_MASK)] * 3.2) * SIN_SIZE) | 0) & SIN_MASK];
        fr = fr > 0 ? Math.sqrt(fr) : 0;
        var rb = fine[rowF | ((x * 4) & N_MASK)];
        var moss = macro[rowW | ((x + 204) & N_MASK)] > 0.66 ? 0.35 : 0.0;
        var tone = fr * 0.62 + rb * 0.38;
        var br = 36 + 60 * tone, bg = 28 + 48 * tone, bb = 21 + 35 * tone;
        u32A[p] = -16777216 | (((bb + (42 - bb) * moss) | 0) << 16) | (((bg + (78 - bg) * moss) | 0) << 8) | ((br + (54 - br) * moss) | 0);
        u32B[p] = -16777216 | (((46 + fr * 155 + rb * 42) | 0) * 65793);
        u32R[p] = -16777216 | (((216 + (1.0 - fr) * 32) | 0) * 65793);
      }
    }
    return finishBuffers(THREE, buf, 2, 2, false);
  }

  function createRawTurnedWoodTextures(THREE) {
    var size = 256;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32B = buf.u32B, u32R = buf.u32R;
    var macro = noisePlanes.macro, fine = noisePlanes.fine, sinTab = noisePlanes.sinTab;
    var inv = 1.0 / size;
    var p = 0;
    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var rowW = ((y * 2) & N_MASK) << 9;
      for (var x = 0; x < size; x++, p++) {
        var ring = 0.5 + 0.5 * sinTab[(((v * 8.0 + macro[rowW | ((x * 2) & N_MASK)] * 1.4) * SIN_SIZE) | 0) & SIN_MASK];
        var tone = ring * 0.65 + fine[rowW | ((x * 4) & N_MASK)] * 0.35;
        u32A[p] = -16777216 | (((102 + 54 * tone) | 0) << 16) | (((146 + 56 * tone) | 0) << 8) | ((178 + 56 * tone) | 0);
        u32B[p] = -16777216 | (((104 + tone * 72) | 0) * 65793);
        u32R[p] = -16777216 | (((168 + (1.0 - tone) * 38) | 0) * 65793);
      }
    }
    return finishBuffers(THREE, buf, 1, 1, false);
  }

  function createTerracottaPotTextures(THREE) {
    var size = 256;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32B = buf.u32B, u32R = buf.u32R;
    var fine = noisePlanes.fine, sinTab = noisePlanes.sinTab;
    var inv = 1.0 / size;
    var p = 0;
    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var patina = v > 0.72 ? smoothstep((v - 0.72) / 0.28) * 0.28 : 0.0;
      var wl = 0.5 + 0.5 * sinTab[((v * 24.0 * SIN_SIZE) | 0) & SIN_MASK];
      var rowF = ((y * 2) & N_MASK) << 9;
      for (var x = 0; x < size; x++, p++) {
        var clay = fine[rowF | ((x * 2) & N_MASK)];
        var tone = wl * 0.35 + clay * 0.65;
        u32A[p] = -16777216 | ((((42 + 26 * tone) * (1.0 - patina * 0.25)) | 0) << 16) | ((((64 + 38 * tone) * (1.0 - patina * 0.25)) | 0) << 8) | (((128 + 58 * tone) * (1.0 - patina * 0.35)) | 0);
        u32B[p] = -16777216 | (((96 + clay * 82 + wl * 32) | 0) * 65793);
        u32R[p] = -16777216 | (((212 + (1.0 - clay) * 32) | 0) * 65793);
      }
    }
    return finishBuffers(THREE, buf, 1, 1, false);
  }

  function createGardenWaterTextures(THREE) {
    var size = 512;
    var buf = allocBuffers(size);
    var u32A = buf.u32A, u32B = buf.u32B, u32R = buf.u32R;
    var macro = noisePlanes.macro, mid = noisePlanes.mid, sinTab = noisePlanes.sinTab;
    var inv = 1.0 / size;
    var p = 0;
    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var rowW = (y & N_MASK) << 9;
      var rowM = ((y * 2) & N_MASK) << 9;
      for (var x = 0; x < size; x++, p++) {
        var n1 = macro[rowW | (x & N_MASK)];
        var n2 = mid[rowM | ((x * 2 + 180) & N_MASK)];
        var w1 = sinTab[(((x * inv * 5.0 + n1 * 1.8) * SIN_SIZE) | 0) & SIN_MASK];
        var w2 = sinTab[(((v * 7.0 + n2 * 1.5 + 0.25) * SIN_SIZE) | 0) & SIN_MASK];
        var cRaw = 0.5 + 0.25 * (w1 + w2);
        var caustic = cRaw * cRaw;
        u32A[p] = -16777216 | (((64 + 88 * caustic) | 0) << 16) | (((58 + 88 * caustic) | 0) << 8) | ((18 + 78 * caustic) | 0);
        u32B[p] = -16777216 | (((78 + caustic * 168) | 0) * 65793);
        u32R[p] = -16777216 | (((36 - 24 * caustic) | 0) * 65793);
      }
    }
    return finishBuffers(THREE, buf, 4, 2, false);
  }

  // 12. 真の乗算接地影テクスチャ（256×256: 外周純白 rgb(255,255,255) 〜 中心深焦げ茶黒 rgb(24,16,10)）
  function createMultiplyContactAOTexture(THREE) {
    var size = 256;
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    var ctx = canvas.getContext('2d');

    ctx.fillStyle = 'rgb(255, 255, 255)';
    ctx.fillRect(0, 0, size, size);

    var grad = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.03, size * 0.5, size * 0.5, size * 0.485);
    grad.addColorStop(0.0, 'rgb(24, 16, 10)');
    grad.addColorStop(0.38, 'rgb(64, 48, 34)');
    grad.addColorStop(0.72, 'rgb(168, 154, 140)');
    grad.addColorStop(0.94, 'rgb(242, 238, 234)');
    grad.addColorStop(1.0, 'rgb(255, 255, 255)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    var tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    applySRGB(THREE, tex);
    tex.needsUpdate = true;
    return tex;
  }

  // 13. 高ダイナミックレンジ合成環境マップ
  function createStudioGardenEnvMap(THREE, renderer) {
    if (!THREE.PMREMGenerator) return null;
    try {
      var pmrem = new THREE.PMREMGenerator(renderer);
      if (pmrem.compileCubemapShader) pmrem.compileCubemapShader();
      var envScene = new THREE.Scene();

      var domeGeo = new THREE.SphereGeometry(24, 32, 20);
      var pos = domeGeo.attributes.position;
      var colors = [];
      for (var i = 0; i < pos.count; i++) {
        var ny = pos.getY(i) / 24.0;
        if (ny >= 0) {
          var t = Math.pow(ny, 0.62);
          colors.push(lerp(0.84, 0.11, t), lerp(0.86, 0.34, t), lerp(0.82, 0.72, t));
        } else {
          var tb = Math.min(1.0, -ny * 2.2);
          colors.push(lerp(0.24, 0.06, tb), lerp(0.22, 0.08, tb), lerp(0.16, 0.05, tb));
        }
      }
      domeGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      var domeMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide });
      envScene.add(new THREE.Mesh(domeGeo, domeMat));

      var sunSphere = new THREE.Mesh(
        new THREE.SphereGeometry(2.8, 16, 12),
        new THREE.MeshBasicMaterial({ color: 0xfff0cc })
      );
      sunSphere.position.set(-13.5, 10.1, 5.2);
      envScene.add(sunSphere);

      var coolCard = new THREE.Mesh(
        new THREE.SphereGeometry(2.4, 12, 10),
        new THREE.MeshBasicMaterial({ color: 0xaad4ff })
      );
      coolCard.position.set(11.0, 6.2, -11.0);
      envScene.add(coolCard);

      var silGeo = new THREE.PlaneGeometry(8.5, 7.2);
      var silMat = new THREE.MeshBasicMaterial({ color: 0x0d1a0f, side: THREE.DoubleSide });
      var silAngles = [-2.5, -1.9, -1.3, -0.7, 0.7, 1.4, 2.2];
      for (var s = 0; s < silAngles.length; s++) {
        var sm = new THREE.Mesh(silGeo, silMat);
        var a = silAngles[s];
        sm.position.set(Math.sin(a) * 18.0, 2.2 + (s % 2) * 0.9, -Math.cos(a) * 18.0);
        sm.lookAt(0, 1.5, 0);
        envScene.add(sm);
      }

      var rt = pmrem.fromScene(envScene, 0.025);
      pmrem.dispose();
      domeGeo.dispose();
      domeMat.dispose();
      silGeo.dispose();
      silMat.dispose();
      return rt.texture;
    } catch (e) {
      return null;
    }
  }

  return {
    createPlankedWalnutFieldTextures: createPlankedWalnutFieldTextures,
    createFrameStraightWoodTextures: createFrameStraightWoodTextures,
    createWoolFeltRunwayTextures: createWoolFeltRunwayTextures,
    createSaddleLeatherPadTextures: createSaddleLeatherPadTextures,
    createCoiledRushPadTextures: createCoiledRushPadTextures,
    createDistinctBasketTextures: createDistinctBasketTextures,
    createDarkLinenLinerTextures: createDarkLinenLinerTextures,
    createCutSandstoneBlockTextures: createCutSandstoneBlockTextures,
    createUrushiLacquerTextures: createUrushiLacquerTextures,
    createAmberGemTextures: createAmberGemTextures,
    createHammeredBrassTextures: createHammeredBrassTextures,
    createBambooRubberRodTextures: createBambooRubberRodTextures,
    createGloveCanvasTextures: createGloveCanvasTextures,
    createGloveSuedeTextures: createGloveSuedeTextures,
    createMeadowGroundTextures: createMeadowGroundTextures,
    createFoliageClusterTextures: createFoliageClusterTextures,
    createTreeBarkTextures: createTreeBarkTextures,
    createRawTurnedWoodTextures: createRawTurnedWoodTextures,
    createTerracottaPotTextures: createTerracottaPotTextures,
    createGardenWaterTextures: createGardenWaterTextures,
    createMultiplyContactAOTexture: createMultiplyContactAOTexture,
    createStudioGardenEnvMap: createStudioGardenEnvMap,
    createHardwoodTableTextures: createPlankedWalnutFieldTextures,
    createSandstoneMasonryTextures: createCutSandstoneBlockTextures,
    createContactAOTexture: createMultiplyContactAOTexture
  };
});
