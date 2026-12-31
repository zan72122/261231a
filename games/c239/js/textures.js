/**
 * js/textures.js
 * 実行時プロシージャルPBRテクスチャ＆Sobel法線マップ生成モジュール
 * （事前合成256^2/32^3周期FBM＋32bitパック書き込み＋1D三角関数LUTによる超高速版：<450ms）
 * - ハイトフィールドからSobelフィルタで法線マップを生成する heightToNormalCanvas を実装
 * - 色玉5色を「吹きガラス・研磨ラピス鉱石・鍛金古金金属・半透光翡翠・紫水晶クリスタルガラス」の実在異素材へ分化
 * - 錬金作業机の4ゾーン（古木オーク板目・非反復金襴ベルベット敷布・水磨き黒粘板岩・黒檀スエード・蛇紋岩大理石・鍛金古銅）
 * - 天秤・飾り棚の多段階金属（古色鋳造青銅・旋盤磨き真鍮・鍛鉄黒鉄）、風化石灰岩、水面法線＋沈水石床、夕暮れ雲層を生成
 */
(function (global) {
  'use strict';

  var GRID = 256;
  var MASK = 255;
  var SIN_LUT = new Float32Array(2048);
  var RING_LUT = new Float32Array(2048);
  (function () {
    for (var i = 0; i < 2048; i++) {
      var sv = Math.sin((i / 2048.0) * 6.283185307179586);
      SIN_LUT[i] = sv;
      var r = 0.5 + 0.5 * sv;
      RING_LUT[i] = Math.sqrt(r > 0.0 ? r : 0.0);
    }
  })();
  function fastSin01(turns) {
    return SIN_LUT[((turns * 2048.0) | 0) & 2047];
  }

  // リトルエンディアン判定（Canvas ImageData への高速32bit一括書き込み用）
  var IS_LITTLE_ENDIAN = (function () {
    var b = new ArrayBuffer(4);
    new Uint32Array(b)[0] = 0x0a0b0c0d;
    return new Uint8Array(b)[0] === 0x0d;
  })();

  function packRGBA(r, g, b, a) {
    var cr = r < 0 ? 0 : (r > 255 ? 255 : (r | 0));
    var cg = g < 0 ? 0 : (g > 255 ? 255 : (g | 0));
    var cb = b < 0 ? 0 : (b > 255 ? 255 : (b | 0));
    var ca = a < 0 ? 0 : (a > 255 ? 255 : (a | 0));
    return IS_LITTLE_ENDIAN
      ? ((ca << 24) | (cb << 16) | (cg << 8) | cr) >>> 0
      : ((cr << 24) | (cg << 16) | (cb << 8) | ca) >>> 0;
  }

  function packGray(v) {
    var c = v < 0 ? 0 : (v > 255 ? 255 : (v | 0));
    return IS_LITTLE_ENDIAN
      ? (0xff000000 | (c << 16) | (c << 8) | c) >>> 0
      : ((c << 24) | (c << 16) | (c << 8) | 0xff) >>> 0;
  }

  function buildNoiseGrid(seed) {
    var arr = new Float32Array(GRID * GRID);
    var s = seed | 0;
    for (var y = 0; y < GRID; y++) {
      var row = y << 8;
      for (var x = 0; x < GRID; x++) {
        var h = Math.imul(x + 37, 374761393) ^ Math.imul(y + 91, 668265263) ^ Math.imul(s + 17, 1274126177);
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        h = h ^ (h >>> 16);
        arr[row + x] = (h >>> 0) * 2.3283064365386963e-10;
      }
    }
    return arr;
  }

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

  // 複数オクターブの周期FBMを256x256格子へ事前合成（1024x1024ループ内でのオクターブ反復を1回のバイリニア補間に短縮）
  function bakeFBM2D(seed, baseFreq, octaves) {
    var raw = buildNoiseGrid(seed);
    var baked = new Float32Array(GRID * GRID);
    var inv = 1.0 / GRID;
    for (var y = 0; y < GRID; y++) {
      var v = y * inv;
      var row = y << 8;
      for (var x = 0; x < GRID; x++) {
        var u = x * inv;
        var sum = 0.0, amp = 0.5, norm = 0.0, p = baseFreq;
        for (var o = 0; o < octaves; o++) {
          var pc = p > 256 ? 256 : p;
          sum += amp * sampleGridPow2(raw, u * pc, v * pc, pc - 1);
          norm += amp;
          amp *= 0.5;
          p <<= 1;
        }
        baked[row + x] = sum / norm;
      }
    }
    return baked;
  }

  function sample256(baked, u, v) {
    var fx = u * 256.0 + 4096.0;
    var fy = v * 256.0 + 4096.0;
    var ix = fx | 0;
    var iy = fy | 0;
    var tx = fx - ix;
    var ty = fy - iy;
    var x0 = ix & MASK;
    var x1 = (ix + 1) & MASK;
    var r0 = (iy & MASK) << 8;
    var r1 = ((iy + 1) & MASK) << 8;
    var a = baked[r0 + x0] + (baked[r0 + x1] - baked[r0 + x0]) * tx;
    var b = baked[r1 + x0] + (baked[r1 + x1] - baked[r1 + x0]) * tx;
    return a + (b - a) * ty;
  }

  // 3D球面サンプリング用の高速32^3周期ノイズ＆事前合成3D FBM（極のUV収束歪み防止）
  var GRID3 = 32;
  var MASK3 = 31;

  function buildNoiseGrid3D(seed) {
    var arr = new Float32Array(GRID3 * GRID3 * GRID3);
    var s = seed | 0;
    for (var z = 0; z < GRID3; z++) {
      var zOff = z << 10;
      for (var y = 0; y < GRID3; y++) {
        var yOff = zOff + (y << 5);
        for (var x = 0; x < GRID3; x++) {
          var h = Math.imul(x + 19, 374761393) ^
                  Math.imul(y + 73, 668265263) ^
                  Math.imul(z + 131, 2246822519) ^
                  Math.imul(s + 29, 1274126177);
          h = Math.imul(h ^ (h >>> 13), 1274126177);
          h = h ^ (h >>> 16);
          arr[yOff + x] = (h >>> 0) * 2.3283064365386963e-10;
        }
      }
    }
    return arr;
  }

  function sampleGrid3DFast(grid3, fx, fy, fz) {
    var px = fx + 512.0;
    var py = fy + 512.0;
    var pz = fz + 512.0;
    var ix = px | 0;
    var iy = py | 0;
    var iz = pz | 0;
    var tx = px - ix;
    var ty = py - iy;
    var tz = pz - iz;
    var sx = tx * tx * (3.0 - 2.0 * tx);
    var sy = ty * ty * (3.0 - 2.0 * ty);
    var sz = tz * tz * (3.0 - 2.0 * tz);

    var x0 = ix & MASK3, x1 = (ix + 1) & MASK3;
    var y0 = (iy & MASK3) << 5, y1 = ((iy + 1) & MASK3) << 5;
    var z0 = (iz & MASK3) << 10, z1 = ((iz + 1) & MASK3) << 10;

    var c000 = grid3[z0 + y0 + x0], c100 = grid3[z0 + y0 + x1];
    var c010 = grid3[z0 + y1 + x0], c110 = grid3[z0 + y1 + x1];
    var c001 = grid3[z1 + y0 + x0], c101 = grid3[z1 + y0 + x1];
    var c011 = grid3[z1 + y1 + x0], c111 = grid3[z1 + y1 + x1];

    var x00 = c000 + (c100 - c000) * sx;
    var x10 = c010 + (c110 - c010) * sx;
    var x01 = c001 + (c101 - c001) * sx;
    var x11 = c011 + (c111 - c011) * sx;
    var y0v = x00 + (x10 - x00) * sy;
    var y1v = x01 + (x11 - x01) * sy;
    return y0v + (y1v - y0v) * sz;
  }

  function bakeFBM3D(seed, octaves) {
    var raw = buildNoiseGrid3D(seed);
    var out = new Float32Array(GRID3 * GRID3 * GRID3);
    for (var z = 0; z < GRID3; z++) {
      var zOff = z << 10;
      for (var y = 0; y < GRID3; y++) {
        var yOff = zOff + (y << 5);
        for (var x = 0; x < GRID3; x++) {
          var sum = 0.0, amp = 0.5, norm = 0.0, f = 1.0;
          for (var o = 0; o < octaves; o++) {
            sum += amp * sampleGrid3DFast(raw, x * f, y * f, z * f);
            norm += amp;
            amp *= 0.5;
            f *= 2.0;
          }
          out[yOff + x] = sum / norm;
        }
      }
    }
    return out;
  }

  function clamp01(v) {
    return v < 0.0 ? 0.0 : (v > 1.0 ? 1.0 : v);
  }

  function smoothstep(e0, e1, x) {
    var t = (x - e0) / (e1 - e0);
    if (t <= 0.0) return 0.0;
    if (t >= 1.0) return 1.0;
    return t * t * (3.0 - 2.0 * t);
  }

  function makeCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h || w;
    return c;
  }

  function makeCanvasTexture(canvas, isColor, repeatX, repeatY, clampEdge) {
    var tex = new THREE.CanvasTexture(canvas);
    if (clampEdge) {
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
    } else {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
    }
    tex.repeat.set(repeatX || 1, repeatY || 1);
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

  /**
   * ハイトフィールド Float32Array から Sobel フィルタで接空間法線マップ Canvas を高速生成
   */
  function heightToNormalCanvas(heightFloatArray, size, strength, optHeight) {
    var w = size | 0;
    var h = (optHeight || size) | 0;
    var wMask = w - 1;
    var hMask = h - 1;
    var isPow2 = ((w & wMask) === 0) && ((h & hMask) === 0);
    var cNorm = makeCanvas(w, h);
    var ctx = cNorm.getContext('2d');
    var img = ctx.createImageData(w, h);
    var dst32 = new Uint32Array(img.data.buffer);
    var s = strength !== undefined ? strength : 2.2;

    if (isPow2 && IS_LITTLE_ENDIAN) {
      for (var y = 0; y < h; y++) {
        var rPrev = ((y - 1) & hMask) * w;
        var rCurr = y * w;
        var rNext = ((y + 1) & hMask) * w;
        for (var x = 0; x < w; x++) {
          var xm = (x - 1) & wMask;
          var xp = (x + 1) & wMask;
          var dX = (heightFloatArray[rPrev + xp] + 2.0 * heightFloatArray[rCurr + xp] + heightFloatArray[rNext + xp]) -
                   (heightFloatArray[rPrev + xm] + 2.0 * heightFloatArray[rCurr + xm] + heightFloatArray[rNext + xm]);
          var dY = (heightFloatArray[rNext + xm] + 2.0 * heightFloatArray[rNext + x] + heightFloatArray[rNext + xp]) -
                   (heightFloatArray[rPrev + xm] + 2.0 * heightFloatArray[rPrev + x] + heightFloatArray[rPrev + xp]);
          var nx = -dX * s;
          var ny = dY * s;
          var invLen = 127.0 / Math.sqrt(nx * nx + ny * ny + 1.0);
          var cr = (nx * invLen + 128.0) | 0;
          var cg = (ny * invLen + 128.0) | 0;
          var cb = (invLen + 128.0) | 0;
          dst32[rCurr + x] = 0xff000000 | (cb << 16) | (cg << 8) | cr;
        }
      }
    } else {
      for (var y2 = 0; y2 < h; y2++) {
        var rP = ((y2 - 1 + h) % h) * w;
        var rC = y2 * w;
        var rN = ((y2 + 1) % h) * w;
        for (var x2 = 0; x2 < w; x2++) {
          var xm2 = (x2 - 1 + w) % w;
          var xp2 = (x2 + 1) % w;
          var dX2 = (heightFloatArray[rP + xp2] + 2.0 * heightFloatArray[rC + xp2] + heightFloatArray[rN + xp2]) -
                    (heightFloatArray[rP + xm2] + 2.0 * heightFloatArray[rC + xm2] + heightFloatArray[rN + xm2]);
          var dY2 = (heightFloatArray[rN + xm2] + 2.0 * heightFloatArray[rN + x2] + heightFloatArray[rN + xp2]) -
                    (heightFloatArray[rP + xm2] + 2.0 * heightFloatArray[rP + x2] + heightFloatArray[rP + xp2]);
          var nx2 = -dX2 * s;
          var ny2 = dY2 * s;
          var il2 = 127.0 / Math.sqrt(nx2 * nx2 + ny2 * ny2 + 1.0);
          dst32[rC + x2] = packRGBA(nx2 * il2 + 128.0, ny2 * il2 + 128.0, il2 + 128.0, 255);
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    return cNorm;
  }

  function allocPBRBuffers(size, needMetal) {
    var cMap = makeCanvas(size, size);
    var cRough = makeCanvas(size, size);
    var ctxMap = cMap.getContext('2d');
    var ctxRough = cRough.getContext('2d');
    var imgMap = ctxMap.createImageData(size, size);
    var imgRough = ctxRough.createImageData(size, size);
    var height = new Float32Array(size * size);

    var cMetal = null, ctxMetal = null, imgMetal = null, m32 = null;
    if (needMetal) {
      cMetal = makeCanvas(size, size);
      ctxMetal = cMetal.getContext('2d');
      imgMetal = ctxMetal.createImageData(size, size);
      m32 = new Uint32Array(imgMetal.data.buffer);
    }

    return {
      size: size,
      cMap: cMap, cRough: cRough, cMetal: cMetal,
      ctxMap: ctxMap, ctxRough: ctxRough, ctxMetal: ctxMetal,
      imgMap: imgMap, imgRough: imgRough, imgMetal: imgMetal,
      c32: new Uint32Array(imgMap.data.buffer),
      r32: new Uint32Array(imgRough.data.buffer),
      m32: m32,
      height: height
    };
  }

  function finalizePBRSet(buf, normalStrength, repX, repY, clampEdge) {
    buf.ctxMap.putImageData(buf.imgMap, 0, 0);
    buf.ctxRough.putImageData(buf.imgRough, 0, 0);
    var cNorm = heightToNormalCanvas(buf.height, buf.size, normalStrength);
    var normalTex = makeCanvasTexture(cNorm, false, repX, repY, clampEdge);
    var out = {
      map: makeCanvasTexture(buf.cMap, true, repX, repY, clampEdge),
      normalMap: normalTex,
      bumpMap: normalTex,
      roughnessMap: makeCanvasTexture(buf.cRough, false, repX, repY, clampEdge),
      canvases: { map: buf.cMap, normal: cNorm, rough: buf.cRough }
    };
    if (buf.cMetal) {
      buf.ctxMetal.putImageData(buf.imgMetal, 0, 0);
      out.metalnessMap = makeCanvasTexture(buf.cMetal, false, repX, repY, clampEdge);
      out.canvases.metal = buf.cMetal;
    }
    return out;
  }

  function cloneTextureWithRepeat(tex, isColor, repX, repY) {
    return makeCanvasTexture(tex.image, isColor, repX, repY, false);
  }

  function buildSphereTrigTables(size) {
    var cosT = new Float32Array(size);
    var sinT = new Float32Array(size);
    var sinP = new Float32Array(size);
    var cosP = new Float32Array(size);
    var inv = 1.0 / size;
    for (var i = 0; i < size; i++) {
      var u = (i + 0.5) * inv;
      var theta = u * 6.283185307179586;
      cosT[i] = Math.cos(theta);
      sinT[i] = Math.sin(theta);
      var phi = u * 3.141592653589793;
      sinP[i] = Math.sin(phi);
      cosP[i] = Math.cos(phi);
    }
    return { cosT: cosT, sinT: sinT, sinP: sinP, cosP: cosP };
  }

  // =========================================================================
  // 4.1.1 色玉5色の異素材テクスチャセット（ガラス・石・金属の3物理素材クラス）
  // =========================================================================

  // red: 深紅吹きガラス玉 (Ruby Blown Glass, 512x512)
  function createRubyBlownGlassOrbSet(size, trig) {
    var buf = allocPBRBuffers(size, false);
    var fbmA = bakeFBM3D(1301, 3);
    var rawB = buildNoiseGrid3D(1307);
    for (var y = 0; y < size; y++) {
      var sp = trig.sinP[y], cp = trig.cosP[y];
      var pRow = y * size;
      for (var x = 0; x < size; x++) {
        var nx = sp * trig.cosT[x];
        var ny = cp;
        var nz = sp * trig.sinT[x];

        var veil = sampleGrid3DFast(fbmA, nx * 3.6, ny * 3.6, nz * 3.6);
        var micro = sampleGrid3DFast(rawB, nx * 13.0, ny * 13.0, nz * 13.0);
        var bubble = micro > 0.89 ? (micro - 0.89) * 8.5 : 0.0;

        var pIdx = pRow + x;
        var density = 0.62 + 0.38 * veil;
        buf.c32[pIdx] = packRGBA(
          152 * density + 48 * veil + 68 * bubble,
          12 * density + 10 * veil + 36 * bubble,
          34 * density + 16 * veil + 44 * bubble,
          255
        );
        buf.height[pIdx] = 0.5 + (veil - 0.5) * 0.16 + bubble * 0.12;
        buf.r32[pIdx] = packGray(11 + (1.0 - veil) * 12 + bubble * 10);
      }
    }
    return finalizePBRSet(buf, 0.75, 1, 1, false);
  }

  // blue: 研磨ラピスラズリ鉱石玉 (Polished Lapis Stone, 512x512)
  function createLapisStoneOrbSet(size, trig) {
    var buf = allocPBRBuffers(size, true);
    var fbmBase = bakeFBM3D(1409, 3);
    var fbmVein = bakeFBM3D(1423, 3);
    var rawPyrite = buildNoiseGrid3D(1439);

    for (var y = 0; y < size; y++) {
      var sp = trig.sinP[y], cp = trig.cosP[y];
      var pRow = y * size;
      for (var x = 0; x < size; x++) {
        var nx = sp * trig.cosT[x];
        var ny = cp;
        var nz = sp * trig.sinT[x];

        var mineral = sampleGrid3DFast(fbmBase, nx * 4.8, ny * 4.8, nz * 4.8);
        var warp = (mineral - 0.5) * 1.4;
        var vField = sampleGrid3DFast(fbmVein, nx * 5.6 + warp, ny * 5.6 - warp, nz * 5.6 + warp * 0.7);
        var calcite = (1.0 - smoothstep(0.0, 0.042, Math.abs(vField - 0.51))) * smoothstep(0.32, 0.65, mineral);

        var pyRaw = sampleGrid3DFast(rawPyrite, nx * 15.0, ny * 15.0, nz * 15.0);
        var pyrite = (pyRaw > 0.815 && vField > 0.43) ? smoothstep(0.815, 0.90, pyRaw) : 0.0;

        var deep = smoothstep(0.22, 0.82, mineral);
        var r = 16 + deep * 26;
        var g = 36 + deep * 56;
        var b = 96 + deep * 102;

        var cMix = 0.82 * calcite;
        r = r * (1.0 - cMix) + 214 * cMix;
        g = g * (1.0 - cMix) + 220 * cMix;
        b = b * (1.0 - cMix) + 232 * cMix;

        r = r * (1.0 - pyrite) + 234 * pyrite;
        g = g * (1.0 - pyrite) + 194 * pyrite;
        b = b * (1.0 - pyrite) + 92 * pyrite;

        var pIdx = pRow + x;
        buf.c32[pIdx] = packRGBA(r, g, b, 255);
        buf.height[pIdx] = 0.5 + (mineral - 0.5) * 0.28 - calcite * 0.14 + pyrite * 0.16;

        var roughF = 0.36 + (1.0 - deep) * 0.22;
        roughF = roughF * (1.0 - calcite) + 0.64 * calcite;
        roughF = roughF * (1.0 - pyrite) + 0.18 * pyrite;
        buf.r32[pIdx] = packGray(roughF * 255.0);
        buf.m32[pIdx] = packGray((0.04 * (1.0 - pyrite) + 0.92 * pyrite) * 255.0);
      }
    }
    return finalizePBRSet(buf, 1.9, 1, 1, false);
  }

  // yellow: 鍛金古金・オーリカルクム金属玉 (Burnished Antique Gold Metal, 512x512)
  function createBurnishedGoldOrbSet(size, trig) {
    var buf = allocPBRBuffers(size, false);
    var rawDimple = buildNoiseGrid3D(1511);
    var rawScratch = buildNoiseGrid3D(1523);

    for (var y = 0; y < size; y++) {
      var sp = trig.sinP[y], cp = trig.cosP[y];
      var pRow = y * size;
      for (var x = 0; x < size; x++) {
        var nx = sp * trig.cosT[x];
        var ny = cp;
        var nz = sp * trig.sinT[x];

        var d1 = sampleGrid3DFast(rawDimple, nx * 8.5, ny * 8.5, nz * 8.5);
        var d2 = sampleGrid3DFast(rawDimple, nx * 15.0 + 13.0, ny * 15.0 + 13.0, nz * 15.0 + 13.0);
        var ridge = clamp01(Math.abs(d1 - 0.5) * 1.45 + Math.abs(d2 - 0.5) * 0.55);

        var scratch = sampleGrid3DFast(rawScratch, nx * 24.0, ny * 10.0, nz * 24.0);
        var patina = clamp01((1.0 - ridge) * 0.82 + (1.0 - scratch) * 0.22 - 0.14);

        var t = clamp01(1.0 - patina * 0.88);
        var sc = scratch - 0.5;
        var pIdx = pRow + x;
        buf.c32[pIdx] = packRGBA(
          89 + 145 * t + sc * 14,
          56 + 129 * t + sc * 11,
          16 + 69 * t + sc * 6,
          255
        );
        buf.height[pIdx] = 0.35 + ridge * 0.52 + sc * 0.08;
        buf.r32[pIdx] = packGray((0.15 + patina * 0.33) * 255.0);
      }
    }
    return finalizePBRSet(buf, 2.6, 1, 1, false);
  }

  // green: 半透光翡翠・ジェダイト玉 (Translucent Emerald Jade, 512x512)
  function createEmeraldJadeOrbSet(size, trig) {
    var buf = allocPBRBuffers(size, false);
    var fbmA = bakeFBM3D(1607, 3);
    var fbmB = bakeFBM3D(1619, 3);

    for (var y = 0; y < size; y++) {
      var sp = trig.sinP[y], cp = trig.cosP[y];
      var pRow = y * size;
      for (var x = 0; x < size; x++) {
        var nx = sp * trig.cosT[x];
        var ny = cp;
        var nz = sp * trig.sinT[x];

        var cloud = sampleGrid3DFast(fbmA, nx * 4.5, ny * 4.5, nz * 4.5);
        var fiber = sampleGrid3DFast(fbmB, nx * 8.5 + cloud * 1.4, ny * 11.0 - cloud, nz * 8.5 + cloud);
        var wisp = smoothstep(0.32, 0.78, cloud * 0.6 + fiber * 0.4);
        var celadon = smoothstep(0.62, 0.88, fiber);

        var pIdx = pRow + x;
        buf.c32[pIdx] = packRGBA(
          14 + wisp * 26 + celadon * 76,
          82 + wisp * 84 + celadon * 46,
          53 + wisp * 52 + celadon * 55,
          255
        );
        buf.height[pIdx] = 0.5 + (fiber - 0.5) * 0.18 + (cloud - 0.5) * 0.12;
        buf.r32[pIdx] = packGray((0.20 + (1.0 - wisp) * 0.14) * 255.0);
      }
    }
    return finalizePBRSet(buf, 1.0, 1, 1, false);
  }

  // purple: 紫水晶クリスタルガラス玉 (Amethyst Crystal Glass, 512x512)
  function createAmethystGlassOrbSet(size, trig) {
    var buf = allocPBRBuffers(size, false);
    var fbmA = bakeFBM3D(1709, 3);
    var rawB = buildNoiseGrid3D(1723);

    for (var y = 0; y < size; y++) {
      var sp = trig.sinP[y], cp = trig.cosP[y];
      var pRow = y * size;
      for (var x = 0; x < size; x++) {
        var nx = sp * trig.cosT[x];
        var ny = cp;
        var nz = sp * trig.sinT[x];

        var n = sampleGrid3DFast(fbmA, nx * 4.2, ny * 4.2, nz * 4.2);
        var planeCoord = ny * 3.2 + Math.abs(nx) * 1.35 + Math.abs(nz) * 1.15 + (n - 0.5) * 0.85;
        var chevron = 0.5 + 0.5 * SIN_LUT[((planeCoord * 1368.95) | 0) & 2047];
        var inc = sampleGrid3DFast(rawB, nx * 13.0, ny * 13.0, nz * 13.0);
        var glint = inc > 0.88 ? (inc - 0.88) * 7.5 : 0.0;

        var pIdx = pRow + x;
        buf.c32[pIdx] = packRGBA(
          64 + chevron * 64 + n * 24 + glint * 62,
          16 + chevron * 28 + n * 12 + glint * 45,
          114 + chevron * 88 + n * 28 + glint * 70,
          255
        );
        buf.height[pIdx] = 0.5 + (chevron - 0.5) * 0.14 + glint * 0.14;
        buf.r32[pIdx] = packGray((0.05 + (1.0 - chevron) * 0.05 + glint * 0.02) * 255.0);
      }
    }
    return finalizePBRSet(buf, 0.85, 1, 1, false);
  }

  // =========================================================================
  // 4.1.2 錬金作業机・4ゾーン専用テクスチャ群
  // =========================================================================

  // agedOakPlanks: 机天板・挽物脚用古木オーク (1024x1024) — 幅広板目4枚・木釘ダボ跡・深彫り導管・油染み暗化
  function createAgedOakPlanksSet(size) {
    size = size || 1024;
    var buf = allocPBRBuffers(size, false);
    var fbmWarp = bakeFBM2D(303, 4, 3);
    var fbmFine = bakeFBM2D(404, 16, 2);
    var rawPore = buildNoiseGrid(409);
    var inv = 1.0 / size;

    var sinPlankU = new Float32Array(size * 4);
    var duSqArr = new Float32Array(size);
    for (var p = 0; p < 4; p++) {
      var shift = p * 0.27;
      var off = p * size;
      for (var xi = 0; xi < size; xi++) {
        var uu = xi * inv;
        sinPlankU[off + xi] = Math.sin((uu + shift) * 6.2831853) * 0.42;
        if (p === 0) {
          var du = (uu - 0.5) * 1.65;
          duSqArr[xi] = du * du;
        }
      }
    }

    var dowels = [];
    for (var pi = 0; pi < 4; pi++) {
      var vc = (pi + 0.5) * 0.25;
      dowels.push([0.055, vc - 0.065], [0.055, vc + 0.065], [0.945, vc - 0.065], [0.945, vc + 0.065]);
    }

    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var plankIdx = (v * 4.0) | 0;
      if (plankIdx > 3) plankIdx = 3;
      var pv = (v * 4.0) - plankIdx;
      var plankEdge = pv < 1.0 - pv ? pv : 1.0 - pv;
      var seam = plankEdge < 0.011 ? (1.0 - plankEdge / 0.011) : 0.0;
      var plankShift = plankIdx * 0.27;
      var plankTone = (plankIdx === 1 ? 0.93 : (plankIdx === 2 ? 1.05 : (plankIdx === 3 ? 0.96 : 1.01)));
      var pRow = y * size;
      var dvCenter = (v - 0.5) * 1.45;
      var dvSq = dvCenter * dvCenter;
      var sinOff = plankIdx * size;
      var pvTerm = (pv - 0.5) * 2.1;
      var poreY = ((v * 220.0) | 0) & 255;
      var poreRow = poreY << 8;

      for (var x = 0; x < size; x++) {
        var u = x * inv;
        var pIdx = pRow + x;

        var warp = sample256(fbmWarp, u * 0.5 + plankShift, v * 0.5 + plankShift);
        var fine = fbmFine[((y >> 2) << 8) + (x >> 2)];
        var radial = pvTerm + (warp - 0.5) * 1.35 + sinPlankU[sinOff + x];
        var ring = RING_LUT[((radial * 4889.24) | 0) & 2047];

        var poreX = ((u * 48.0 + plankIdx * 17.0) | 0) & 255;
        var poreSample = rawPore[poreRow + poreX];
        var pore = poreSample > 0.77 ? (poreSample - 0.77) * 4.2 : 0.0;

        var oilWear = 1.0 - smoothstep(0.032, 0.60, duSqArr[x] + dvSq);

        var dowelMask = 0.0, dowelRim = 0.0;
        if (u < 0.085 || u > 0.915) {
          for (var di = 0; di < dowels.length; di++) {
            var dx = (u - dowels[di][0]) * 1.95;
            var dy = v - dowels[di][1];
            var drSq = dx * dx + dy * dy;
            if (drSq < 0.000225) {
              dowelMask = 1.0;
              if (drSq > 0.000132) dowelRim = 1.0;
              break;
            }
          }
        }

        var grainMix = clamp01((0.32 + 0.68 * ring) * plankTone * (1.0 - 0.24 * oilWear) - pore * 0.22);
        if (dowelMask > 0.0) grainMix = grainMix * 0.72 * (1.0 - 0.55 * dowelRim);
        grainMix *= (1.0 - 0.78 * seam);

        var fn = (fine - 0.5);
        buf.c32[pIdx] = packRGBA(
          36 + 62 * grainMix + fn * 8,
          21 + 39 * grainMix + fn * 5,
          13 + 23 * grainMix + fn * 4,
          255
        );
        buf.height[pIdx] = clamp01((0.52 + ring * 0.22 - pore * 0.24 - dowelRim * 0.22) * (1.0 - 0.72 * seam));

        var roughF = 0.76 - ring * 0.14 - oilWear * 0.20 + pore * 0.12 + seam * 0.18;
        if (roughF < 0.42) roughF = 0.42;
        if (roughF > 0.84) roughF = 0.84;
        buf.r32[pIdx] = packGray(roughF * 255.0);
      }
    }
    var baseSet = finalizePBRSet(buf, 2.1, 1, 1, false);
    baseSet.tiledMap = cloneTextureWithRepeat(baseSet.map, true, 2, 2);
    baseSet.tiledNormal = cloneTextureWithRepeat(baseSet.normalMap, false, 2, 2);
    baseSet.tiledRough = cloneTextureWithRepeat(baseSet.roughnessMap, false, 2, 2);
    return baseSet;
  }

  // crimsonWovenRunner: 中央天秤下の深紅金襴タペストリー敷布 (1024x1024, repeat(1,1) 非反復固定)
  function createCrimsonWovenRunnerSet(size) {
    size = size || 1024;
    var buf = allocPBRBuffers(size, true);
    var fbmNap = bakeFBM2D(909, 8, 3);
    var fbmCrush = bakeFBM2D(919, 16, 2);
    var inv = 1.0 / size;

    // 1D三角関数LUTで420万回のsin呼び出しを除去
    var sinU44 = new Float32Array(size);
    var sinV56 = new Float32Array(size);
    var cosTwU = new Float32Array(size);
    var sinTwU = new Float32Array(size);
    for (var i = 0; i < size; i++) {
      var t = i * inv;
      sinU44[i] = Math.abs(Math.sin(t * 44.0 * 3.14159265));
      sinV56[i] = Math.abs(Math.sin(t * 56.0 * 3.14159265));
      var ang = t * 180.0 * 6.2831853;
      cosTwU[i] = Math.cos(ang);
      sinTwU[i] = Math.sin(ang);
    }

    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var dV = v < 1.0 - v ? v : 1.0 - v;
      var cV = cosTwU[y], sV = sinTwU[y];
      var sv56 = sinV56[y];
      var pRow = y * size;

      for (var x = 0; x < size; x++) {
        var u = x * inv;
        var pIdx = pRow + x;

        // sin(A+B) = sinA cosB + cosA sinB, sin(A-B) = sinA cosB - cosA sinB
        var sc1 = sinTwU[x] * cV;
        var sc2 = cosTwU[x] * sV;
        var twill = 0.5 + 0.5 * (sc1 + sc2);
        var crossWeave = 0.5 + 0.5 * (sc1 - sc2);

        var nap = sample256(fbmNap, u, v);
        var crush = fbmCrush[((y >> 2) << 8) + (x >> 2)];

        var dU = u < 1.0 - u ? u : 1.0 - u;
        var dEdge = dU < dV ? dU : dV;

        var goldThread = 0.0;
        if (dEdge >= 0.022 && dEdge <= 0.088) {
          var outerLine = (dEdge > 0.024 && dEdge < 0.031) ? 1.0 : 0.0;
          var innerLine = (dEdge > 0.080 && dEdge < 0.086) ? 1.0 : 0.0;
          var bandMid = (dEdge > 0.035 && dEdge < 0.076) ? 1.0 : 0.0;
          var rosette = sinU44[x] * sv56;
          var diag = ((u * 22.0 + v * 28.0) * 2.0);
          var frac = diag - (diag | 0);
          var lattice = (frac < 0.16 || frac > 0.84) ? 0.85 : 0.0;
          var motif = bandMid * (rosette > 0.52 ? 1.0 : lattice);
          var rawGold = outerLine > innerLine ? outerLine : innerLine;
          if (motif > rawGold) rawGold = motif;
          goldThread = rawGold * (0.68 + 0.32 * crossWeave);
        } else if (dEdge > 0.098 && dEdge < 0.103) {
          goldThread = 0.55 * twill;
        }

        var velvetShade = clamp01(0.36 + 0.46 * nap + 0.18 * crush + (twill - 0.5) * 0.10);
        var vr = 28 + 68 * velvetShade;
        var vg = 6 + 13 * velvetShade;
        var vb = 11 + 23 * velvetShade;

        buf.c32[pIdx] = packRGBA(
          vr * (1.0 - goldThread) + 216 * goldThread,
          vg * (1.0 - goldThread) + 170 * goldThread,
          vb * (1.0 - goldThread) + 72 * goldThread,
          255
        );
        buf.height[pIdx] = 0.42 + twill * 0.14 + nap * 0.10 + goldThread * 0.30;
        buf.r32[pIdx] = packGray(((0.88 + (1.0 - nap) * 0.08) * (1.0 - goldThread) + 0.24 * goldThread) * 255.0);
        buf.m32[pIdx] = packGray((0.02 * (1.0 - goldThread) + 0.88 * goldThread) * 255.0);
      }
    }
    return finalizePBRSet(buf, 1.9, 1, 1, true);
  }

  // honedDarkSlate: 水磨き黒粘板岩プレート・下段石座用 (512x512)
  function createHonedDarkSlateSet(size) {
    size = size || 512;
    var buf = allocPBRBuffers(size, false);
    var fbm1 = bakeFBM2D(2111, 8, 3);
    var fbm2 = bakeFBM2D(2129, 16, 3);
    var inv = 1.0 / size;

    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var pRow = y * size;
      for (var x = 0; x < size; x++) {
        var u = x * inv;
        var pIdx = pRow + x;
        var strata = sample256(fbm1, u, v * 2.0);
        var cleave = sample256(fbm2, u * 0.5 + strata * 0.12, v * 2.0);
        var hairline = Math.abs(strata - 0.52) < 0.014 ? 1.0 : 0.0;
        var t = clamp01(0.32 + strata * 0.45 + cleave * 0.25 + hairline * 0.18);

        buf.c32[pIdx] = packRGBA(22 + 24 * t, 25 + 25 * t, 31 + 27 * t, 255);
        buf.height[pIdx] = 0.5 + (strata - 0.5) * 0.22 + (cleave - 0.5) * 0.18 - hairline * 0.12;
        buf.r32[pIdx] = packGray((0.38 + (1.0 - cleave) * 0.18) * 255.0);
      }
    }
    return finalizePBRSet(buf, 1.5, 1, 1, false);
  }

  // ebonizedOakSuede: 黒檀染め古木 ＆ 起毛ダークスエード革張り (512x512 × 2)
  function createEbonizedOakSuedeSet(size) {
    size = size || 512;
    var bufW = allocPBRBuffers(size, false);
    var bufS = allocPBRBuffers(size, false);
    var fbm1 = bakeFBM2D(2203, 8, 3);
    var fbm2 = bakeFBM2D(2213, 16, 3);
    var rawG = buildNoiseGrid(2221);
    var inv = 1.0 / size;

    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var pRow = y * size;
      var rNapY = ((y >> 1) & 255) << 8;
      for (var x = 0; x < size; x++) {
        var u = x * inv;
        var pIdx = pRow + x;

        var n1 = fbm1[((y >> 1) << 8) + (x >> 1)];
        var ring = 0.5 + 0.5 * Math.sin((v * 9.0 + n1 * 2.4) * 6.2831853);
        var pore = rawG[(((y * 3) >> 2) & 255) << 8 | ((x >> 2) & 255)] > 0.78 ? 1.0 : 0.0;

        var wt = clamp01(0.28 + ring * 0.58 + n1 * 0.18 - pore * 0.22);
        bufW.c32[pIdx] = packRGBA(20 + 25 * wt, 15 + 19 * wt, 12 + 15 * wt, 255);
        bufW.height[pIdx] = 0.5 + ring * 0.22 - pore * 0.25;
        bufW.r32[pIdx] = packGray((0.40 + (1.0 - ring) * 0.22 + pore * 0.16) * 255.0);

        var napFine = rawG[rNapY + (x & 255)];
        var brush = fbm2[((y >> 1) << 8) + (x >> 1)];
        var st = clamp01(0.35 + brush * 0.42 + napFine * 0.25);
        bufS.c32[pIdx] = packRGBA(28 + 26 * st, 19 + 17 * st, 16 + 13 * st, 255);
        bufS.height[pIdx] = 0.45 + napFine * 0.28 + brush * 0.15;
        bufS.r32[pIdx] = packGray((0.89 + (1.0 - napFine) * 0.06) * 255.0);
      }
    }
    return {
      wood: finalizePBRSet(bufW, 1.8, 1, 1, false),
      suede: finalizePBRSet(bufS, 1.4, 1, 1, false)
    };
  }

  // serpentineMarble: 右脇タマゴ祭壇下の蛇紋岩大理石 (512x512)
  function createSerpentineMarbleSet(size) {
    size = size || 512;
    var buf = allocPBRBuffers(size, false);
    var fbm1 = bakeFBM2D(2309, 4, 4);
    var fbm2 = bakeFBM2D(2333, 8, 3);
    var inv = 1.0 / size;

    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var pRow = y * size;
      for (var x = 0; x < size; x++) {
        var u = x * inv;
        var pIdx = pRow + x;
        var swirl = sample256(fbm1, u, v);
        var detail = sample256(fbm2, u + swirl * 0.22, v - swirl * 0.18);
        var greenVein = 1.0 - smoothstep(0.0, 0.045, Math.abs(detail - 0.49));
        var goldVein = 1.0 - smoothstep(0.0, 0.022, Math.abs(swirl - 0.56));

        buf.c32[pIdx] = packRGBA(
          14 + swirl * 20 + greenVein * 48 + goldVein * 96,
          29 + swirl * 34 + greenVein * 82 + goldVein * 92,
          22 + swirl * 26 + greenVein * 62 + goldVein * 68,
          255
        );
        buf.height[pIdx] = 0.5 + (swirl - 0.5) * 0.12 - greenVein * 0.08 + goldVein * 0.06;
        buf.r32[pIdx] = packGray((0.14 + (1.0 - detail) * 0.11 + greenVein * 0.03) * 255.0);
      }
    }
    return finalizePBRSet(buf, 0.95, 1, 1, false);
  }

  // agedCopperTray: 鍛金古銅受け皿 (512x512)
  function createAgedCopperTraySet(size) {
    size = size || 512;
    var buf = allocPBRBuffers(size, false);
    var fbm1 = bakeFBM2D(2411, 16, 3);
    var fbm2 = bakeFBM2D(2423, 8, 3);

    for (var y = 0; y < size; y++) {
      var pRow = y * size;
      var gRow = (y >> 1) << 8;
      for (var x = 0; x < size; x++) {
        var pIdx = pRow + x;
        var gIdx = gRow + (x >> 1);
        var hammer = fbm1[gIdx];
        var dimple = Math.abs(hammer - 0.5) * 2.0;
        var patina = fbm2[gIdx];
        var verdigris = smoothstep(0.58, 0.84, patina) * (1.0 - dimple * 0.45);
        var soot = smoothstep(0.55, 0.85, 1.0 - dimple) * 0.55;

        var r = (125 + dimple * 44) * (1.0 - soot) + 32 * soot;
        var g = (67 + dimple * 30) * (1.0 - soot) + 36 * soot;
        var b = (45 + dimple * 20) * (1.0 - soot) + 34 * soot;

        buf.c32[pIdx] = packRGBA(
          r * (1.0 - verdigris) + 46 * verdigris,
          g * (1.0 - verdigris) + 84 * verdigris,
          b * (1.0 - verdigris) + 72 * verdigris,
          255
        );
        buf.height[pIdx] = 0.42 + dimple * 0.42 - verdigris * 0.12;
        var roughF = 0.28 + soot * 0.22 + verdigris * 0.24 + (1.0 - dimple) * 0.10;
        buf.r32[pIdx] = packGray((roughF > 0.68 ? 0.68 : roughF) * 255.0);
      }
    }
    return finalizePBRSet(buf, 2.0, 1, 1, false);
  }

  // =========================================================================
  // 4.1.3 天秤・飾り棚の多段階金属テクスチャ群
  // =========================================================================

  function createPatinatedCastBronzeSet(size) {
    size = size || 512;
    var buf = allocPBRBuffers(size, false);
    var fbmAge = bakeFBM2D(2503, 8, 3);
    var rawSand = buildNoiseGrid(2521);

    for (var y = 0; y < size; y++) {
      var pRow = y * size;
      var gRow = (y >> 1) << 8;
      var sRow = (y & 255) << 8;
      for (var x = 0; x < size; x++) {
        var pIdx = pRow + x;
        var castSand = rawSand[sRow + (x & 255)];
        var age = fbmAge[gRow + (x >> 1)];
        var rub = smoothstep(0.30, 0.78, age);
        var cs = castSand - 0.5;

        buf.c32[pIdx] = packRGBA(
          44 + 78 * rub + cs * 14,
          34 + 62 * rub + cs * 12,
          22 + 32 * rub + cs * 8,
          255
        );
        buf.height[pIdx] = 0.45 + castSand * 0.26 + age * 0.20;
        buf.r32[pIdx] = packGray((0.74 - rub * 0.28 + (1.0 - castSand) * 0.04) * 255.0);
      }
    }
    return finalizePBRSet(buf, 1.8, 2, 2, false);
  }

  function createBurnishedBrassSet(size) {
    size = size || 512;
    var buf = allocPBRBuffers(size, false);
    var fbmSheen = bakeFBM2D(2609, 8, 2);
    var rawBrush = buildNoiseGrid(2617);
    var inv = 1.0 / size;

    for (var y = 0; y < size; y++) {
      var latheLine = 0.5 + 0.5 * Math.sin(y * inv * 160.0 * 6.2831853);
      var pRow = y * size;
      var gRow = (y >> 1) << 8;
      var bRow = (y & 255) << 8;
      for (var x = 0; x < size; x++) {
        var pIdx = pRow + x;
        var brush = rawBrush[bRow + ((x >> 3) & 255)];
        var sheen = fbmSheen[gRow + (x >> 1)];
        var t = clamp01(0.45 + sheen * 0.38 + brush * 0.12 + latheLine * 0.08);

        buf.c32[pIdx] = packRGBA(196 + 44 * t, 150 + 58 * t, 68 + 68 * t, 255);
        buf.height[pIdx] = 0.5 + (brush - 0.5) * 0.16 + (latheLine - 0.5) * 0.08;
        buf.r32[pIdx] = packGray((0.16 + (1.0 - t) * 0.16) * 255.0);
      }
    }
    return finalizePBRSet(buf, 1.1, 2, 2, false);
  }

  function createForgedBlackIronSet(size) {
    size = size || 512;
    var buf = allocPBRBuffers(size, false);
    var fbmScale = bakeFBM2D(707, 16, 3);
    var rawPit = buildNoiseGrid(808);

    for (var y = 0; y < size; y++) {
      var pRow = y * size;
      var gRow = (y >> 1) << 8;
      var ptRow = ((y >> 2) & 255) << 8;
      for (var x = 0; x < size; x++) {
        var pIdx = pRow + x;
        var scaleN = fbmScale[gRow + (x >> 1)];
        var pit = rawPit[ptRow + ((x >> 2) & 255)] > 0.77 ? 1.0 : 0.0;
        var t = clamp01(scaleN * 0.85 - pit * 0.25);

        buf.c32[pIdx] = packRGBA(20 + 26 * t, 22 + 28 * t, 27 + 32 * t, 255);
        buf.height[pIdx] = 0.52 + (scaleN - 0.5) * 0.42 - pit * 0.30;
        buf.r32[pIdx] = packGray((0.52 + (1.0 - scaleN) * 0.24 + pit * 0.08) * 255.0);
      }
    }
    return finalizePBRSet(buf, 2.2, 2, 2, false);
  }

  // =========================================================================
  // 4.1.4 タマゴ・水盤・石造建築・植生・夕暮れ雲テクスチャ群
  // =========================================================================

  // calcifiedEggShell: タマゴ殻 (1024x1024)
  function createCalcifiedEggShellSet(size) {
    size = size || 1024;
    var buf = allocPBRBuffers(size, true);
    var fbmMottle = bakeFBM2D(1717, 8, 3);
    var fbmFine = bakeFBM2D(1818, 32, 2);
    var rawPore = buildNoiseGrid(1831);
    var inv = 1.0 / size;

    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var gradV = 0.88 + 0.12 * Math.sin(v * 3.14159265);
      var pRow = y * size;
      var prRow = ((y >> 2) & 255) << 8;

      for (var x = 0; x < size; x++) {
        var u = x * inv;
        var pIdx = pRow + x;
        var mottle = sample256(fbmMottle, u, v);
        var fine = fbmFine[((y >> 2) << 8) + (x >> 2)];
        var poreVal = rawPore[prRow + ((x >> 2) & 255)];
        var pore = poreVal > 0.81 ? (poreVal - 0.81) * 5.0 : 0.0;

        var fissure = Math.abs(mottle + (fine - 0.5) * 0.22 - 0.515);
        var goldVein = (1.0 - smoothstep(0.0, 0.015, fissure)) * smoothstep(0.35, 0.72, fine);

        var sh = gradV * (0.86 + 0.16 * mottle + (fine - 0.5) * 0.06) - pore * 0.06;
        buf.c32[pIdx] = packRGBA(
          236 * sh * (1.0 - goldVein) + 228 * goldVein,
          222 * sh * (1.0 - goldVein) + 186 * goldVein,
          194 * sh * (1.0 - goldVein) + 96 * goldVein,
          255
        );
        buf.height[pIdx] = 0.55 + (mottle - 0.5) * 0.18 + (fine - 0.5) * 0.08 - pore * 0.28 + goldVein * 0.18;
        buf.r32[pIdx] = packGray(((0.40 + (1.0 - mottle) * 0.18 + pore * 0.14) * (1.0 - goldVein) + 0.18 * goldVein) * 255.0);
        buf.m32[pIdx] = packGray((0.02 * (1.0 - goldVein) + 0.90 * goldVein) * 255.0);
      }
    }
    return finalizePBRSet(buf, 2.0, 1, 1, false);
  }

  // waterNormalAndBed: 水面法線 ＋ 沈水石肌・コースティクス (512x512)
  function createWaterNormalAndBedSet(size) {
    size = size || 512;
    var fbm1 = bakeFBM2D(1919, 8, 3);
    var fbm2 = bakeFBM2D(1931, 16, 2);
    var fbmStone = bakeFBM2D(1949, 16, 3);
    var inv = 1.0 / size;

    var waterHeight = new Float32Array(size * size);
    var bufBed = allocPBRBuffers(size, false);

    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var dy = v - 0.5;
      var pRow = y * size;
      var gRow = (y >> 1) << 8;
      for (var x = 0; x < size; x++) {
        var u = x * inv;
        var dx = u - 0.5;
        var pIdx = pRow + x;
        var gIdx = gRow + (x >> 1);

        var n1 = fbm1[gIdx];
        var n2 = fbm2[gIdx];
        var wX = fastSin01(u * 5.0 + v * 2.0 + n1 * 0.45);
        var wY = fastSin01(v * 6.0 - u * 3.0 + n2 * 0.45 + 10.0);
        var rad = Math.sqrt(dx * dx + dy * dy);
        var ring = fastSin01(rad * 9.0 - n1 * 0.6 + 10.0) * (1.0 - smoothstep(0.15, 0.5, rad));
        waterHeight[pIdx] = 0.5 + wX * 0.16 + wY * 0.16 + ring * 0.12;

        var stone = fbmStone[gIdx];
        var cA = Math.abs(fastSin01(u * 4.0 + n1 * 1.3));
        var cB = Math.abs(fastSin01(v * 4.0 + n2 * 1.3));
        var cc = 1.0 - (cA < cB ? cA : cB);
        var cc2 = cc * cc;
        var caustic = cc2 * cc2 * cc * (1.0 - smoothstep(0.28, 0.52, rad));

        bufBed.c32[pIdx] = packRGBA(
          18 + stone * 22 + caustic * 78,
          25 + stone * 28 + caustic * 92,
          30 + stone * 30 + caustic * 84,
          255
        );
        bufBed.height[pIdx] = 0.5 + (stone - 0.5) * 0.35;
        bufBed.r32[pIdx] = packGray((0.22 + (1.0 - stone) * 0.24) * 255.0);
      }
    }

    var cWaterNorm = heightToNormalCanvas(waterHeight, size, 1.85);
    var waterNormTex = makeCanvasTexture(cWaterNorm, false, 1, 1, false);
    var bedSet = finalizePBRSet(bufBed, 1.8, 1, 1, false);
    return {
      waterNormal: waterNormTex,
      wetStoneBed: bedSet
    };
  }

  // weatheredLimestone: 風化石灰岩切石積み (1024x1024)
  function createWeatheredLimestoneSet(size) {
    size = size || 1024;
    var buf = allocPBRBuffers(size, false);
    var fbmRock = bakeFBM2D(1111, 16, 3);
    var fbmJit = bakeFBM2D(1212, 16, 2);
    var rawPit = buildNoiseGrid(1229);
    var inv = 1.0 / size;

    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var course = (v * 6.0) | 0;
      var shift = (course & 1) * 0.5;
      var bv = (v * 6.0) - course;
      var damp = smoothstep(0.52, 0.98, v);
      var pRow = y * size;
      var gRow = (y >> 2) << 8;
      var ptRow = ((y >> 1) & 255) << 8;

      for (var x = 0; x < size; x++) {
        var u = x * inv;
        var pIdx = pRow + x;
        var gIdx = gRow + (x >> 2);

        var uS = u * 3.0 + shift;
        var col = uS | 0;
        var bu = uS - col;

        var hash = ((col * 23 + course * 41) & 15) * 0.0666667;
        var warmShift = (((col * 11 + course * 17) & 7) * 0.142857 - 0.5);

        var jitter = (fbmJit[gIdx] - 0.5) * 0.032;
        var bx = bu + jitter;
        var by = bv - jitter;
        var ex = bx < 1.0 - bx ? bx : 1.0 - bx;
        var ey = by < 1.0 - by ? by : 1.0 - by;
        var dEdge = ex < ey ? ex : ey;
        var joint = 1.0 - smoothstep(0.014, 0.042, dEdge);

        var rock = sample256(fbmRock, u, v);
        var pit = rawPit[ptRow + ((x >> 1) & 255)] > 0.80 ? 1.0 : 0.0;

        var t = clamp01(0.28 + rock * 0.52 + (hash - 0.5) * 0.28 - pit * 0.14);
        var r = 72 + 42 * t + warmShift * 10;
        var g = 65 + 37 * t + warmShift * 7;
        var b = 57 + 31 * t + warmShift * 3;

        var moss = damp * smoothstep(0.48, 0.78, rock) * 0.55;
        r = r * (1.0 - damp * 0.24) * (1.0 - moss) + 46 * moss;
        g = g * (1.0 - damp * 0.20) * (1.0 - moss) + 64 * moss;
        b = b * (1.0 - damp * 0.22) * (1.0 - moss) + 38 * moss;

        var jMix = 0.78 * joint;
        buf.c32[pIdx] = packRGBA(
          r * (1.0 - jMix) + 28 * jMix,
          g * (1.0 - jMix) + 25 * jMix,
          b * (1.0 - jMix) + 23 * jMix,
          255
        );
        buf.height[pIdx] = clamp01((0.58 + (rock - 0.5) * 0.34 - pit * 0.22) * (1.0 - 0.72 * joint) + 0.08 * joint);
        buf.r32[pIdx] = packGray((0.80 + (1.0 - rock) * 0.12 + joint * 0.04) * 255.0);
      }
    }
    var set = finalizePBRSet(buf, 2.5, 2, 2, false);
    set.singleMap = cloneTextureWithRepeat(set.map, true, 1, 1);
    set.singleNormal = cloneTextureWithRepeat(set.normalMap, false, 1, 1);
    set.singleRough = cloneTextureWithRepeat(set.roughnessMap, false, 1, 1);
    return set;
  }

  // stoneFloor: 室内・テラス大判石畳床 (1024x1024)
  function createStoneFloorSet(size) {
    size = size || 1024;
    var buf = allocPBRBuffers(size, false);
    var fbmN = bakeFBM2D(101, 16, 3);
    var fbmG = bakeFBM2D(202, 32, 2);
    var inv = 1.0 / size;

    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var row = (v * 4.0) | 0;
      var stagger = (row & 1) * 0.5;
      var tv = (v * 4.0) - row;
      var pRow = y * size;
      var gRow = (y >> 2) << 8;

      for (var x = 0; x < size; x++) {
        var u = x * inv;
        var pIdx = pRow + x;
        var gIdx = gRow + (x >> 2);

        var uStag = u * 4.0 + stagger;
        var col = uStag | 0;
        var tu = uStag - col;
        var cellId = (((col * 13 + row * 29) & 15) * 0.0666667);

        var grain = fbmG[gIdx];
        var warp = (grain - 0.5) * 0.04;
        var bx = tu + warp;
        var by = tv - warp;
        var ex = bx < 1.0 - bx ? bx : 1.0 - bx;
        var ey = by < 1.0 - by ? by : 1.0 - by;
        var mortar = 1.0 - smoothstep(0.010, 0.036, ex < ey ? ex : ey);

        var n = sample256(fbmN, u, v);
        var shade = 0.56 + 0.34 * n + 0.16 * (cellId - 0.5);
        var mMix = 0.68 * mortar;

        buf.c32[pIdx] = packRGBA(
          (68 * shade + 14 * grain) * (1.0 - mMix) + 22 * mMix,
          (63 * shade + 15 * grain) * (1.0 - mMix) + 21 * mMix,
          (60 * shade + 13 * grain) * (1.0 - mMix) + 22 * mMix,
          255
        );
        buf.height[pIdx] = clamp01((0.56 + (n - 0.5) * 0.30 + (grain - 0.5) * 0.14) * (1.0 - 0.72 * mortar) + 0.10 * mortar);
        buf.r32[pIdx] = packGray((0.68 + (1.0 - n) * 0.18 + mortar * 0.10) * 255.0);
      }
    }
    return finalizePBRSet(buf, 2.3, 4, 3, false);
  }

  // barkAndFoliage: 縦裂け樹皮・葉叢凹凸・谷間の苔草地 (512x512)
  function createBarkAndFoliageSet(size) {
    size = size || 512;
    var bufBark = allocPBRBuffers(size, false);
    var bufLeaf = allocPBRBuffers(size, false);
    var bufTerrain = allocPBRBuffers(size, false);
    var fbm1 = bakeFBM2D(2707, 16, 3);
    var fbm2 = bakeFBM2D(2719, 8, 3);
    var rawS = buildNoiseGrid(2731);
    var inv = 1.0 / size;

    for (var y = 0; y < size; y++) {
      var pRow = y * size;
      var gRow = (y >> 1) << 8;
      var sRow = (y & 255) << 8;
      for (var x = 0; x < size; x++) {
        var u = x * inv;
        var pIdx = pRow + x;
        var gIdx = gRow + (x >> 1);

        var barkWarp = fbm2[((y >> 2) << 8) + ((x >> 1) & 255)];
        var fissure = Math.abs(Math.sin((u * 14.0 + barkWarp * 2.2) * 3.14159265));
        var bt = clamp01(0.25 + Math.sqrt(fissure) * 0.58 + barkWarp * 0.17);
        bufBark.c32[pIdx] = packRGBA(34 + 46 * bt, 26 + 35 * bt, 21 + 26 * bt, 255);
        bufBark.height[pIdx] = 0.25 + fissure * 0.58;
        bufBark.r32[pIdx] = packGray((0.82 + (1.0 - fissure) * 0.14) * 255.0);

        var clump = fbm1[gIdx];
        var sprig = rawS[sRow + (x & 255)];
        var lt = clamp01(0.32 + clump * 0.45 + sprig * 0.30);
        bufLeaf.c32[pIdx] = packRGBA(48 + 56 * lt, 72 + 78 * lt, 52 + 48 * lt, 255);
        bufLeaf.height[pIdx] = 0.35 + clump * 0.35 + sprig * 0.30;
        bufLeaf.r32[pIdx] = packGray((0.72 + (1.0 - sprig) * 0.20) * 255.0);

        var patch = fbm2[gIdx];
        bufTerrain.c32[pIdx] = packRGBA(
          36 + patch * 36 + sprig * 16,
          50 + patch * 44 + sprig * 20,
          34 + patch * 22 + sprig * 12,
          255
        );
        bufTerrain.height[pIdx] = 0.4 + patch * 0.32 + sprig * 0.26;
        bufTerrain.r32[pIdx] = packGray((0.84 + (1.0 - sprig) * 0.12) * 255.0);
      }
    }

    return {
      bark: finalizePBRSet(bufBark, 2.4, 1, 2, false),
      foliage: finalizePBRSet(bufLeaf, 2.1, 2, 2, false),
      terrain: finalizePBRSet(bufTerrain, 2.0, 8, 6, false)
    };
  }

  // twilightCloudVeil: 上空の夕暮れ雲レイヤー (1024x512)
  function createTwilightCloudVeilTexture(w, h) {
    w = w || 1024;
    h = h || 512;
    var c = makeCanvas(w, h);
    var ctx = c.getContext('2d');
    var img = ctx.createImageData(w, h);
    var dst32 = new Uint32Array(img.data.buffer);
    var fbmCloud = bakeFBM2D(2801, 8, 4);
    var fbmWarp = bakeFBM2D(2819, 4, 3);
    var fbmWisp = bakeFBM2D(2833, 16, 2);
    var invW = 1.0 / w;
    var invH = 1.0 / h;

    var sunAzArr = new Float32Array(w);
    for (var xi = 0; xi < w; xi++) {
      sunAzArr[xi] = 0.42 + 0.58 * (0.5 + 0.5 * Math.cos((xi * invW - 0.62) * 6.2831853));
    }

    for (var y = 0; y < h; y++) {
      var v = y * invH;
      var bandEnv = smoothstep(0.14, 0.44, v) * (1.0 - smoothstep(0.80, 0.98, v));
      var pRow = y * w;
      for (var x = 0; x < w; x++) {
        var u = x * invW;
        var warp = fbmWarp[((y >> 2) << 8) + (x >> 2)] - 0.5;
        var cu = u + warp * 0.14;
        var cv = v * 2.2 + warp * 0.08;

        var cloud = sample256(fbmCloud, cu, cv);
        var wisp = fbmWisp[((y >> 1) << 8) + (x >> 2)];
        var density = smoothstep(0.45, 0.78, cloud * 0.76 + wisp * 0.24) * bandEnv;

        var cloudBelow = sample256(fbmCloud, cu, cv + 0.048);
        var underLit = clamp01((cloud - cloudBelow) * 3.6 + (v - 0.42) * 0.85) * sunAzArr[x];
        if (underLit > 1.0) underLit = 1.0;

        dst32[pRow + x] = packRGBA(
          43 + 183 * underLit,
          34 + 94 * underLit,
          64 + 12 * underLit,
          density * 212.0
        );
      }
    }
    ctx.putImageData(img, 0, 0);
    var tex = makeCanvasTexture(c, true, 1, 1, false);
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  function createPhilosopherCrystalSet(size) {
    size = size || 512;
    var buf = allocPBRBuffers(size, false);
    var fbm1 = bakeFBM2D(1515, 8, 3);
    var fbm2 = bakeFBM2D(1616, 32, 2);
    var inv = 1.0 / size;

    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var pRow = y * size;
      var gRow = (y >> 1) << 8;
      for (var x = 0; x < size; x++) {
        var pIdx = pRow + x;
        var gIdx = gRow + (x >> 1);
        var n1 = fbm1[gIdx];
        var n2 = fbm2[gIdx];
        var stria = 0.5 + 0.5 * Math.sin((v * 18.0 + n1 * 2.4) * 6.2831853);
        var vein = 1.0 - smoothstep(0.0, 0.028, Math.abs(n1 - 0.5));
        var base = 182 + stria * 44 + (n2 - 0.5) * 24;

        buf.c32[pIdx] = packRGBA(base + vein * 64, base * 0.97 + vein * 56, base * 0.96 + vein * 42, 255);
        buf.height[pIdx] = 0.45 + stria * 0.28 + vein * 0.22;
        buf.r32[pIdx] = packGray((0.08 + (1.0 - stria) * 0.14 - vein * 0.05) * 255.0);
      }
    }
    return finalizePBRSet(buf, 1.3, 1, 1, false);
  }

  function createParchmentAndWaxSet(size) {
    size = size || 512;
    var buf = allocPBRBuffers(size, false);
    var fbm1 = bakeFBM2D(2903, 16, 3);
    var fbm2 = bakeFBM2D(2917, 4, 3);
    var inv = 1.0 / size;

    for (var y = 0; y < size; y++) {
      var edgeDark = smoothstep(0.32, 0.50, Math.abs(y * inv - 0.5));
      var pRow = y * size;
      var gRow = (y >> 1) << 8;
      for (var x = 0; x < size; x++) {
        var pIdx = pRow + x;
        var gIdx = gRow + (x >> 1);
        var fiber = fbm1[gIdx];
        var stain = fbm2[gIdx];
        var sh = clamp01(0.76 + fiber * 0.18 + stain * 0.12 - edgeDark * 0.24);

        buf.c32[pIdx] = packRGBA(228 * sh, 204 * sh, 162 * sh, 255);
        buf.height[pIdx] = 0.5 + (fiber - 0.5) * 0.24;
        buf.r32[pIdx] = packGray((0.56 + (1.0 - stain) * 0.26) * 255.0);
      }
    }
    return finalizePBRSet(buf, 1.1, 1, 1, false);
  }

  function createContactAOTexture(size) {
    size = size || 256;
    var c = makeCanvas(size, size);
    var ctx = c.getContext('2d');
    var half = size * 0.5;
    var grad = ctx.createRadialGradient(half, half, size * 0.03, half, half, half);
    grad.addColorStop(0.0, 'rgba(6, 4, 10, 0.84)');
    grad.addColorStop(0.42, 'rgba(10, 7, 14, 0.50)');
    grad.addColorStop(0.76, 'rgba(14, 10, 18, 0.15)');
    grad.addColorStop(1.0, 'rgba(14, 10, 18, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    var tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  function createCausticShadowTexture(size, causticRgbaCenter, causticRgbaMid) {
    size = size || 256;
    var c = makeCanvas(size, size);
    var ctx = c.getContext('2d');
    var half = size * 0.5;

    var shadowGrad = ctx.createRadialGradient(half, half, size * 0.04, half, half, half);
    shadowGrad.addColorStop(0.0, 'rgba(14, 8, 16, 0.22)');
    shadowGrad.addColorStop(0.34, 'rgba(8, 5, 12, 0.72)');
    shadowGrad.addColorStop(0.64, 'rgba(10, 7, 14, 0.42)');
    shadowGrad.addColorStop(1.0, 'rgba(10, 7, 14, 0.0)');
    ctx.fillStyle = shadowGrad;
    ctx.fillRect(0, 0, size, size);

    var cx = half * 1.10;
    var cy = half * 1.08;
    var causticGrad = ctx.createRadialGradient(cx, cy, 0.0, cx, cy, size * 0.26);
    causticGrad.addColorStop(0.0, causticRgbaCenter);
    causticGrad.addColorStop(0.55, causticRgbaMid);
    causticGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = causticGrad;
    ctx.fillRect(0, 0, size, size);
    ctx.globalCompositeOperation = 'source-over';

    var tex = new THREE.CanvasTexture(c);
    if ('colorSpace' in tex && THREE.SRGBColorSpace) {
      tex.colorSpace = THREE.SRGBColorSpace;
    } else if ('encoding' in tex && THREE.sRGBEncoding) {
      tex.encoding = THREE.sRGBEncoding;
    }
    tex.needsUpdate = true;
    return tex;
  }

  function createSoftGlowSpriteTexture(size) {
    size = size || 128;
    var c = makeCanvas(size, size);
    var ctx = c.getContext('2d');
    var half = size * 0.5;
    var grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0.0, 'rgba(255, 250, 236, 1.0)');
    grad.addColorStop(0.28, 'rgba(255, 236, 198, 0.55)');
    grad.addColorStop(0.68, 'rgba(220, 196, 255, 0.12)');
    grad.addColorStop(1.0, 'rgba(180, 160, 230, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    var tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  function createAllProceduralTextures() {
    var trig512 = buildSphereTrigTables(512);

    var orbSets = {
      red: createRubyBlownGlassOrbSet(512, trig512),
      blue: createLapisStoneOrbSet(512, trig512),
      yellow: createBurnishedGoldOrbSet(512, trig512),
      green: createEmeraldJadeOrbSet(512, trig512),
      purple: createAmethystGlassOrbSet(512, trig512)
    };

    var stoneFloor = createStoneFloorSet(1024);
    var agedOakPlanks = createAgedOakPlanksSet(1024);
    var crimsonWovenRunner = createCrimsonWovenRunnerSet(1024);
    var honedDarkSlate = createHonedDarkSlateSet(512);
    var ebonizedOakSuede = createEbonizedOakSuedeSet(512);
    var serpentineMarble = createSerpentineMarbleSet(512);
    var agedCopperTray = createAgedCopperTraySet(512);

    var patinatedCastBronze = createPatinatedCastBronzeSet(512);
    var burnishedBrass = createBurnishedBrassSet(512);
    var forgedBlackIron = createForgedBlackIronSet(512);

    var calcifiedEggShell = createCalcifiedEggShellSet(1024);
    var waterNormalAndBed = createWaterNormalAndBedSet(512);
    var weatheredLimestone = createWeatheredLimestoneSet(1024);
    var barkAndFoliage = createBarkAndFoliageSet(512);
    var twilightCloudVeil = createTwilightCloudVeilTexture(1024, 512);
    var crystalStone = createPhilosopherCrystalSet(512);
    var parchmentAndWax = createParchmentAndWaxSet(512);

    var contactAO = createContactAOTexture(256);
    var causticShadows = {
      red: createCausticShadowTexture(256, 'rgba(255, 72, 104, 0.72)', 'rgba(180, 20, 48, 0.30)'),
      purple: createCausticShadowTexture(256, 'rgba(198, 108, 255, 0.68)', 'rgba(116, 36, 196, 0.28)'),
      green: createCausticShadowTexture(256, 'rgba(92, 230, 158, 0.38)', 'rgba(32, 130, 82, 0.16)')
    };
    var starGlow = createSoftGlowSpriteTexture(128);

    return {
      orbSets: orbSets,
      agedOakPlanks: agedOakPlanks,
      crimsonWovenRunner: crimsonWovenRunner,
      honedDarkSlate: honedDarkSlate,
      ebonizedOakSuede: ebonizedOakSuede,
      serpentineMarble: serpentineMarble,
      agedCopperTray: agedCopperTray,
      patinatedCastBronze: patinatedCastBronze,
      burnishedBrass: burnishedBrass,
      forgedBlackIron: forgedBlackIron,
      calcifiedEggShell: calcifiedEggShell,
      waterNormalAndBed: waterNormalAndBed,
      weatheredLimestone: weatheredLimestone,
      barkAndFoliage: barkAndFoliage,
      twilightCloudVeil: twilightCloudVeil,
      crystalStone: crystalStone,
      parchmentAndWax: parchmentAndWax,
      stoneFloor: stoneFloor,
      contactAO: contactAO,
      causticShadows: causticShadows,
      starGlow: starGlow,

      // 互換エイリアス
      orbGlass: orbSets,
      walnutWood: agedOakPlanks,
      hammeredBrass: burnishedBrass,
      forgedIron: forgedBlackIron,
      velvetCloth: crimsonWovenRunner,
      masonryWall: weatheredLimestone,
      eggShell: calcifiedEggShell,
      mossGrass: barkAndFoliage.terrain
    };
  }

  global.KenjaTextures = {
    heightToNormalCanvas: heightToNormalCanvas,
    createAllProceduralTextures: createAllProceduralTextures
  };
})(typeof window !== 'undefined' ? window : globalThis);
