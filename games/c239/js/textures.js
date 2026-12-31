/**
 * js/textures.js
 * 実行時プロシージャルPBRテクスチャ＆Sobel法線マップ生成モジュール (v3 超高速・高密度・広ダイナミックレンジ版)
 * （事前合成256^2/32^3周期FBM＋スクラッチバッファ再利用＋チェビシェフ多項式/LUT＋局所BBoxスタンプによる超高速生成：<480ms）
 * - ハイトフィールドからSobelフィルタで法線マップを生成する heightToNormalCanvas を実装
 * - 色玉5色を「吹きガラス・研磨ラピス鉱石・鍛金古金金属・半透光翡翠・紫水晶クリスタルガラス」の実在異素材へ分化
 * - 錬金作業机天板（2048x2048 不均等5枚板・虎斑・導管・生き節4箇所・実V溝・蜜蝋摩耗艶・試薬輪染み3箇所・コンパス細線）
 * - 双翼キュリオ棚のダイヤモンド・タフティング深紅ダマスクビロード（512x512 repeat 3,3）
 * - 金箔押し革装古書・非文字の幾何学天体図版羊皮紙・錫釉マヨリカ薬壺・遠景3D山岳岩肌・谷霧・二層雲を生成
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
      RING_LUT[i] = Math.pow(r > 0.0 ? r : 0.0, 0.42);
    }
  })();

  function fastSin01(turns) {
    return SIN_LUT[((turns * 2048.0) | 0) & 2047];
  }
  function fastCos01(turns) {
    return SIN_LUT[(((turns * 2048.0) | 0) + 512) & 2047];
  }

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

  // スクラッチハイトバッファのプール再利用（大容量TypedArrayのGC負荷をゼロ化）
  var HEIGHT_POOL = {};
  function getScratchHeight(len) {
    if (!HEIGHT_POOL[len]) {
      HEIGHT_POOL[len] = new Float32Array(len);
    }
    return HEIGHT_POOL[len];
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

  // 1024px (shift=2) や 512px (shift=1) で 256x256 FBM を整数シフト補間する高速ヘルパー
  function sample256Aligned1024(baked, x, y) {
    var ix0 = (x >> 2) & 255;
    var ix1 = (ix0 + 1) & 255;
    var iy0 = (y >> 2) & 255;
    var iy1 = (iy0 + 1) & 255;
    var tx = (x & 3) * 0.25;
    var ty = (y & 3) * 0.25;
    var r0 = iy0 << 8, r1 = iy1 << 8;
    var a = baked[r0 + ix0] + (baked[r0 + ix1] - baked[r0 + ix0]) * tx;
    var b = baked[r1 + ix0] + (baked[r1 + ix1] - baked[r1 + ix0]) * tx;
    return a + (b - a) * ty;
  }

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

    var x0 = ix & MASK3, x1 = (ix + 1) & MASK3;
    var y0 = (iy & MASK3) << 5, y1 = ((iy + 1) & MASK3) << 5;
    var z0 = (iz & MASK3) << 10, z1 = ((iz + 1) & MASK3) << 10;

    var z0y0 = z0 + y0, z0y1 = z0 + y1, z1y0 = z1 + y0, z1y1 = z1 + y1;
    var c000 = grid3[z0y0 + x0];
    var x00 = c000 + (grid3[z0y0 + x1] - c000) * tx;
    var c010 = grid3[z0y1 + x0];
    var x10 = c010 + (grid3[z0y1 + x1] - c010) * tx;
    var c001 = grid3[z1y0 + x0];
    var x01 = c001 + (grid3[z1y0 + x1] - c001) * tx;
    var c011 = grid3[z1y1 + x0];
    var x11 = c011 + (grid3[z1y1 + x1] - c011) * tx;

    var y0v = x00 + (x10 - x00) * ty;
    var y1v = x01 + (x11 - x01) * ty;
    return y0v + (y1v - y0v) * tz;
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
          var hPP = heightFloatArray[rPrev + xp], hPM = heightFloatArray[rPrev + xm];
          var hNP = heightFloatArray[rNext + xp], hNM = heightFloatArray[rNext + xm];
          var dX = (hPP + 2.0 * heightFloatArray[rCurr + xp] + hNP) -
                   (hPM + 2.0 * heightFloatArray[rCurr + xm] + hNM);
          var dY = (hNM + 2.0 * heightFloatArray[rNext + x] + hNP) -
                   (hPM + 2.0 * heightFloatArray[rPrev + x] + hPP);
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

  function allocPBRBuffers(size, needMetal, poolSlot) {
    var cMap = makeCanvas(size, size);
    var cRough = makeCanvas(size, size);
    var ctxMap = cMap.getContext('2d');
    var ctxRough = cRough.getContext('2d');
    var imgMap = ctxMap.createImageData(size, size);
    var imgRough = ctxRough.createImageData(size, size);
    var height = getScratchHeight((size * size) + (poolSlot || 0));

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
    var nxGrid = new Float32Array(size * size);
    var nzGrid = new Float32Array(size * size);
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
    for (var y = 0; y < size; y++) {
      var sp = sinP[y];
      var row = y * size;
      for (var x = 0; x < size; x++) {
        nxGrid[row + x] = sp * cosT[x];
        nzGrid[row + x] = sp * sinT[x];
      }
    }
    return { cosT: cosT, sinT: sinT, sinP: sinP, cosP: cosP, nxGrid: nxGrid, nzGrid: nzGrid };
  }

  // =========================================================================
  // 1. 色玉5色の異素材テクスチャセット（ガラス・石・金属の3物理素材クラス）
  // =========================================================================

  function createRubyBlownGlassOrbSet(size, trig) {
    var buf = allocPBRBuffers(size, false);
    var fbmA = bakeFBM3D(1301, 3);
    var rawB = buildNoiseGrid3D(1307);
    var nxG = trig.nxGrid, nzG = trig.nzGrid, cosP = trig.cosP;
    for (var y = 0; y < size; y++) {
      var ny = cosP[y] * 3.6;
      var nyM = cosP[y] * 13.0;
      var pRow = y * size;
      for (var x = 0; x < size; x++) {
        var pIdx = pRow + x;
        var nx = nxG[pIdx], nz = nzG[pIdx];
        var veil = sampleGrid3DFast(fbmA, nx * 3.6, ny, nz * 3.6);
        var micro = sampleGrid3DFast(rawB, nx * 13.0, nyM, nz * 13.0);
        var bubble = micro > 0.89 ? (micro - 0.89) * 8.5 : 0.0;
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

  function createLapisStoneOrbSet(size, trig) {
    var buf = allocPBRBuffers(size, true);
    var fbmBase = bakeFBM3D(1409, 3);
    var fbmVein = bakeFBM3D(1423, 3);
    var rawPyrite = buildNoiseGrid3D(1439);
    var nxG = trig.nxGrid, nzG = trig.nzGrid, cosP = trig.cosP;

    for (var y = 0; y < size; y++) {
      var ny = cosP[y];
      var pRow = y * size;
      for (var x = 0; x < size; x++) {
        var pIdx = pRow + x;
        var nx = nxG[pIdx], nz = nzG[pIdx];

        var mineral = sampleGrid3DFast(fbmBase, nx * 4.8, ny * 4.8, nz * 4.8);
        var warp = (mineral - 0.5) * 1.4;
        var vField = sampleGrid3DFast(fbmVein, nx * 5.6 + warp, ny * 5.6 - warp, nz * 5.6 + warp * 0.7);
        var vAbs = Math.abs(vField - 0.51);
        var calcite = (vAbs < 0.042 && mineral > 0.32) ? (1.0 - vAbs / 0.042) * smoothstep(0.32, 0.65, mineral) : 0.0;

        var pyRaw = sampleGrid3DFast(rawPyrite, nx * 15.0, ny * 15.0, nz * 15.0);
        var pyrite = (pyRaw > 0.815 && vField > 0.43) ? smoothstep(0.815, 0.90, pyRaw) : 0.0;

        var deep = smoothstep(0.22, 0.82, mineral);
        var r = 16 + deep * 26;
        var g = 36 + deep * 56;
        var b = 96 + deep * 102;

        if (calcite > 0.0) {
          var cMix = 0.82 * calcite;
          r = r * (1.0 - cMix) + 214 * cMix;
          g = g * (1.0 - cMix) + 220 * cMix;
          b = b * (1.0 - cMix) + 232 * cMix;
        }
        if (pyrite > 0.0) {
          r = r * (1.0 - pyrite) + 234 * pyrite;
          g = g * (1.0 - pyrite) + 194 * pyrite;
          b = b * (1.0 - pyrite) + 92 * pyrite;
        }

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

  function createBurnishedGoldOrbSet(size, trig) {
    var buf = allocPBRBuffers(size, false);
    var rawDimple = buildNoiseGrid3D(1511);
    var rawScratch = buildNoiseGrid3D(1523);
    var nxG = trig.nxGrid, nzG = trig.nzGrid, cosP = trig.cosP;

    for (var y = 0; y < size; y++) {
      var ny = cosP[y];
      var pRow = y * size;
      for (var x = 0; x < size; x++) {
        var pIdx = pRow + x;
        var nx = nxG[pIdx], nz = nzG[pIdx];

        var d1 = sampleGrid3DFast(rawDimple, nx * 8.5, ny * 8.5, nz * 8.5);
        var d2 = sampleGrid3DFast(rawDimple, nx * 15.0 + 13.0, ny * 15.0 + 13.0, nz * 15.0 + 13.0);
        var ridge = clamp01(Math.abs(d1 - 0.5) * 1.45 + Math.abs(d2 - 0.5) * 0.55);

        var scratch = sampleGrid3DFast(rawScratch, nx * 24.0, ny * 10.0, nz * 24.0);
        var patina = clamp01((1.0 - ridge) * 0.82 + (1.0 - scratch) * 0.22 - 0.14);

        var t = clamp01(1.0 - patina * 0.88);
        var sc = scratch - 0.5;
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

  function createEmeraldJadeOrbSet(size, trig) {
    var buf = allocPBRBuffers(size, false);
    var fbmA = bakeFBM3D(1607, 3);
    var fbmB = bakeFBM3D(1619, 3);
    var nxG = trig.nxGrid, nzG = trig.nzGrid, cosP = trig.cosP;

    for (var y = 0; y < size; y++) {
      var ny = cosP[y];
      var pRow = y * size;
      for (var x = 0; x < size; x++) {
        var pIdx = pRow + x;
        var nx = nxG[pIdx], nz = nzG[pIdx];

        var cloud = sampleGrid3DFast(fbmA, nx * 4.5, ny * 4.5, nz * 4.5);
        var fiber = sampleGrid3DFast(fbmB, nx * 8.5 + cloud * 1.4, ny * 11.0 - cloud, nz * 8.5 + cloud);
        var wisp = smoothstep(0.32, 0.78, cloud * 0.6 + fiber * 0.4);
        var celadon = fiber > 0.62 ? smoothstep(0.62, 0.88, fiber) : 0.0;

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

  function createAmethystGlassOrbSet(size, trig) {
    var buf = allocPBRBuffers(size, false);
    var fbmA = bakeFBM3D(1709, 3);
    var rawB = buildNoiseGrid3D(1723);
    var nxG = trig.nxGrid, nzG = trig.nzGrid, cosP = trig.cosP;

    for (var y = 0; y < size; y++) {
      var ny = cosP[y];
      var pRow = y * size;
      for (var x = 0; x < size; x++) {
        var pIdx = pRow + x;
        var nx = nxG[pIdx], nz = nzG[pIdx];

        var n = sampleGrid3DFast(fbmA, nx * 4.2, ny * 4.2, nz * 4.2);
        var planeCoord = ny * 3.2 + Math.abs(nx) * 1.35 + Math.abs(nz) * 1.15 + (n - 0.5) * 0.85;
        var chevron = 0.5 + 0.5 * SIN_LUT[((planeCoord * 1368.95) | 0) & 2047];
        var inc = sampleGrid3DFast(rawB, nx * 13.0, ny * 13.0, nz * 13.0);
        var glint = inc > 0.88 ? (inc - 0.88) * 7.5 : 0.0;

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
  // 2. 錬金作業机・キュリオ棚・書籍・陶器PBRテクスチャ群
  // =========================================================================

  /**
   * agedOakPlanks: 机天板・建具用古木オーク (2048x2048)
   * - 不均等5枚板 [0.0, 0.17, 0.39, 0.60, 0.83, 1.0]・明度差 [0.85, 1.12, 0.93, 1.18, 0.88]・色温度シフト ±12
   * - カテドラルアーチ板目年輪 ＋ 琥珀色の虎斑（メダラリーレイ）＋ 深い導管ピット ＋ 生き節4箇所 ＋ 実V溝ベベル＆木釘ダボ20箇所
   * - 暗部 sRGB(34,20,12) 〜 早材/虎斑明部 sRGB(116,74,43)..(178,122,70)、手擦れ蜜蝋ワックス艶面 (roughness 0.26..0.34)、試薬輪染み3箇所
   */
  function createAgedOakPlanksSet(size) {
    size = size || 2048;
    var buf = allocPBRBuffers(size, false);
    var c32 = buf.c32, r32 = buf.r32, hArr = buf.height;
    var fbmWarp = bakeFBM2D(303, 4, 3);
    var fbmRay = bakeFBM2D(347, 8, 3);
    var fbmFine = bakeFBM2D(404, 16, 2);
    var rawPore = buildNoiseGrid(409);
    var inv = 1.0 / size;
    var fineShift = size >= 2048 ? 3 : (size >= 1024 ? 2 : 1);

    var bounds = [0.0, 0.17, 0.39, 0.60, 0.83, 1.0];
    var plankTones = [0.85, 1.12, 0.93, 1.18, 0.88];
    var plankWarmShift = [-10.0, 11.0, -7.0, 12.0, -11.0];
    var plankPhaseU = [0.04, 0.31, 0.63, 0.18, 0.49];
    var plankRingFreq = [4980.0, 4420.0, 5260.0, 4610.0, 5110.0];
    var plankCenterV = [0.46, 0.54, 0.44, 0.52, 0.48];

    var sinPlankU = new Float32Array(size * 5);
    var wearTrayU = new Float32Array(size);
    var wearPanU = new Float32Array(size);
    var poreUCoord = new Int32Array(size);
    var warpUx = new Int32Array(size);
    var warpUFrac = new Float32Array(size);
    var uRayShift = new Float32Array(size);

    for (var xi = 0; xi < size; xi++) {
      var uu = xi * inv;
      for (var p = 0; p < 5; p++) {
        var archPhase = (uu + plankPhaseU[p]) * 6.2831853;
        sinPlankU[p * size + xi] = Math.sin(archPhase) * 0.46 + Math.cos(archPhase * 0.5 + p) * 0.16;
      }
      wearTrayU[xi] = smoothstep(0.18, 0.30, uu) * (1.0 - smoothstep(0.70, 0.82, uu));
      var panL = smoothstep(0.22, 0.28, uu) * (1.0 - smoothstep(0.38, 0.44, uu));
      var panR = smoothstep(0.56, 0.62, uu) * (1.0 - smoothstep(0.72, 0.78, uu));
      wearPanU[xi] = panL > panR ? panL : panR;

      poreUCoord[xi] = ((uu * 88.0) | 0) & 255;
      var wfx = uu * 128.0;
      warpUx[xi] = wfx | 0;
      warpUFrac[xi] = wfx - (wfx | 0);
      uRayShift[xi] = uu * 3.5;
    }

    var knots = [
      { u: 0.21, v: 0.088, rx: 0.020, ry: 0.032, plank: 0 },
      { u: 0.77, v: 0.285, rx: 0.022, ry: 0.036, plank: 1 },
      { u: 0.33, v: 0.715, rx: 0.019, ry: 0.031, plank: 3 },
      { u: 0.83, v: 0.912, rx: 0.021, ry: 0.034, plank: 4 }
    ];

    // メイン木目パス（分岐最小化＋インライン32bitパック書き込み）
    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var plankIdx = v < 0.17 ? 0 : (v < 0.39 ? 1 : (v < 0.60 ? 2 : (v < 0.83 ? 3 : 4)));
      var bStart = bounds[plankIdx];
      var bEnd = bounds[plankIdx + 1];
      var pv = (v - bStart) / (bEnd - bStart);

      var distVJoint = (v - bStart) < (bEnd - v) ? (v - bStart) : (bEnd - v);
      var seam = distVJoint < 0.0042 ? (1.0 - distVJoint / 0.0042) : 0.0;
      var seamSharp = seam * seam * (2.0 - seam);

      var pTone = plankTones[plankIdx];
      var pWarm = plankWarmShift[plankIdx];
      var pShiftPx = ((plankPhaseU[plankIdx] * 256.0) | 0) & 255;
      var ringFreq = plankRingFreq[plankIdx];
      var pvTerm = (pv - plankCenterV[plankIdx]) * 2.45;
      var sinOff = plankIdx * size;
      var pRow = y * size;

      var wearTrayV = smoothstep(0.64, 0.72, v) * (1.0 - smoothstep(0.88, 0.95, v));
      var wearPanV = smoothstep(0.38, 0.45, v) * (1.0 - smoothstep(0.59, 0.66, v));

      var poreY0 = ((v * 680.0 + plankIdx * 43.0) | 0) & 255;
      var poreRow0 = poreY0 << 8;
      var poreRow1 = ((poreY0 + 1) & 255) << 8;
      var poreShiftX = (plankIdx * 37) & 255;

      var wfy = v * 128.0 + pShiftPx;
      var wiy0 = (wfy | 0) & 255;
      var wiy1 = (wiy0 + 1) & 255;
      var wty = wfy - (wfy | 0);
      var wRow0 = wiy0 << 8;
      var wRow1 = wiy1 << 8;

      var fineRow = ((y >> fineShift) & 255) << 8;
      var rayBaseV = v * 95.0 + plankIdx * 7.3;

      var activeKnot = null;
      var kMinX = -1, kMaxX = -1, kInvRx = 0.0, kDvSq = 0.0, kU = 0.0;
      for (var ki = 0; ki < 4; ki++) {
        if (knots[ki].plank === plankIdx) {
          var kdvTmp = (v - knots[ki].v) / knots[ki].ry;
          if (Math.abs(kdvTmp) < 2.8) {
            activeKnot = knots[ki];
            kU = activeKnot.u;
            kInvRx = 1.0 / activeKnot.rx;
            kDvSq = kdvTmp * kdvTmp;
            kMinX = Math.max(0, ((kU - activeKnot.rx * 2.8) * size) | 0);
            kMaxX = Math.min(size - 1, ((kU + activeKnot.rx * 2.8) * size) | 0);
            break;
          }
        }
      }

      var warmR = pWarm * 0.85, warmG = pWarm * 0.42, warmB = -pWarm * 0.20;

      for (var x = 0; x < size; x++) {
        var pIdx = pRow + x;

        var wx0 = (warpUx[x] + pShiftPx) & 255;
        var wx1 = (wx0 + 1) & 255;
        var wtx = warpUFrac[x];
        var wa = fbmWarp[wRow0 + wx0] + (fbmWarp[wRow0 + wx1] - fbmWarp[wRow0 + wx0]) * wtx;
        var wb = fbmWarp[wRow1 + wx0] + (fbmWarp[wRow1 + wx1] - fbmWarp[wRow1 + wx0]) * wtx;
        var warp = wa + (wb - wa) * wty;

        var fine = fbmFine[fineRow + ((x >> fineShift) & 255)];

        var knotCore = 0.0;
        var knotSwirl = 0.0;
        if (x >= kMinX && x <= kMaxX) {
          var kdu = (x * inv - kU) * kInvRx;
          var kdSq = kdu * kdu + kDvSq;
          if (kdSq < 7.8) {
            knotSwirl = 0.78 / (0.28 + kdSq);
            if (kdSq < 1.0) {
              knotCore = (1.0 - kdSq) * (1.0 - kdSq);
            }
          }
        }

        var radial = pvTerm + (warp - 0.5) * 1.42 + sinPlankU[sinOff + x] + knotSwirl;
        var ring = RING_LUT[((radial * ringFreq) | 0) & 2047];

        // 虎斑（メダラリーレイ）
        var rayField = fbmRay[wRow0 + ((wx0 << 1) & 255)];
        var medullaryRay = 0.0;
        if (rayField > 0.53) {
          var rayWave = SIN_LUT[(((rayBaseV + warp * 4.2 + uRayShift[x]) * 2048.0) | 0) & 2047];
          if (rayWave > 0.35) {
            medullaryRay = (rayField - 0.53) * 2.12 * (rayWave - 0.35) * 0.48;
          }
        }

        // 導管ピット
        var pxIdx = (poreUCoord[x] + poreShiftX) & 255;
        var poreVal = (rawPore[poreRow0 + pxIdx] + rawPore[poreRow1 + pxIdx]) * 0.5;
        var poreThreshold = 0.755 + ring * 0.055;
        var pore = poreVal > poreThreshold ? (poreVal - poreThreshold) * 4.4 : 0.0;
        if (pore > 1.0) pore = 1.0;

        // 蜜蝋ワックス摩耗艶面
        var wT = wearTrayU[x] * wearTrayV;
        var wP = wearPanU[x] * wearPanV;
        var wearMask = wT > wP ? wT : wP;

        var baseGrain = (0.28 + 0.72 * ring) * pTone;
        var waxBoost = 1.0 + 0.10 * wearMask;
        var fn = (fine - 0.5) * 11.0;

        var rCol = (46.0 + 96.0 * baseGrain + warmR + medullaryRay * 96.0) * waxBoost + fn;
        var gCol = (27.0 + 62.0 * baseGrain + warmG + medullaryRay * 66.0) * waxBoost + fn * 0.68;
        var bCol = (15.0 + 36.0 * baseGrain + warmB + medullaryRay * 34.0) * waxBoost + fn * 0.42;

        if (pore > 0.0) {
          var pm = pore * 0.74;
          rCol += (34.0 - rCol) * pm;
          gCol += (20.0 - gCol) * pm;
          bCol += (12.0 - bCol) * pm;
        }
        if (knotCore > 0.0) {
          var km = knotCore * 0.88;
          rCol += (42.0 - rCol) * km;
          gCol += (24.0 - gCol) * km;
          bCol += (14.0 - bCol) * km;
        }
        if (seamSharp > 0.0) {
          var jMix = seamSharp * 0.90;
          rCol += (24.0 - rCol) * jMix;
          gCol += (14.0 - gCol) * jMix;
          bCol += (9.0 - bCol) * jMix;
        }

        var cr = rCol < 0 ? 0 : (rCol > 255 ? 255 : (rCol | 0));
        var cg = gCol < 0 ? 0 : (gCol > 255 ? 255 : (gCol | 0));
        var cb = bCol < 0 ? 0 : (bCol > 255 ? 255 : (bCol | 0));
        c32[pIdx] = IS_LITTLE_ENDIAN
          ? (0xff000000 | (cb << 16) | (cg << 8) | cr) >>> 0
          : ((cr << 24) | (cg << 16) | (cb << 8) | 0xff) >>> 0;

        var hVal = 0.55 + (ring - 0.5) * 0.22 + medullaryRay * 0.08 - pore * 0.30 - knotCore * 0.14;
        if (seamSharp > 0.0) hVal += (0.06 - hVal) * seamSharp;
        hArr[pIdx] = hVal < 0.0 ? 0.0 : (hVal > 1.0 ? 1.0 : hVal);

        var roughBase = 0.74 - ring * 0.10 - medullaryRay * 0.12;
        var roughWorn = 0.26 + (1.0 - ring) * 0.08;
        var roughF = roughBase + (roughWorn - roughBase) * wearMask + pore * 0.18 + seamSharp * 0.22;
        var rg = roughF < 0.24 ? 61 : (roughF > 0.94 ? 240 : ((roughF * 255.0) | 0));
        r32[pIdx] = IS_LITTLE_ENDIAN
          ? (0xff000000 | (rg << 16) | (rg << 8) | rg) >>> 0
          : ((rg << 24) | (rg << 16) | (rg << 8) | 0xff) >>> 0;
      }
    }

    // 局所BBoxスタンプ①：両端の木釘ダボ跡（5枚板 × 両端2個 = 計20箇所）
    var u8Map = buf.imgMap.data;
    var u8Rough = buf.imgRough.data;
    for (var dpi = 0; dpi < 5; dpi++) {
      var vm = (bounds[dpi] + bounds[dpi + 1]) * 0.5;
      var vd = (bounds[dpi + 1] - bounds[dpi]) * 0.27;
      var dList = [[0.052, vm - vd], [0.052, vm + vd], [0.948, vm - vd], [0.948, vm + vd]];
      for (var dli = 0; dli < 4; dli++) {
        var cuD = dList[dli][0], cvD = dList[dli][1];
        var x0D = Math.max(0, ((cuD - 0.010) * size) | 0);
        var x1D = Math.min(size - 1, ((cuD + 0.010) * size) | 0);
        var y0D = Math.max(0, ((cvD - 0.017) * size) | 0);
        var y1D = Math.min(size - 1, ((cvD + 0.017) * size) | 0);
        for (var yd = y0D; yd <= y1D; yd++) {
          var ddy = yd * inv - cvD;
          var rOffD = yd * size;
          for (var xd = x0D; xd <= x1D; xd++) {
            var ddx = (xd * inv - cuD) * 1.95;
            var drSq = ddx * ddx + ddy * ddy;
            if (drSq < 0.00024) {
              var idxD = rOffD + xd;
              var bOffD = idxD << 2;
              var rimFactor = drSq > 0.000145 ? 0.45 : 0.78;
              u8Map[bOffD] = (u8Map[bOffD] * rimFactor) | 0;
              u8Map[bOffD + 1] = (u8Map[bOffD + 1] * rimFactor) | 0;
              u8Map[bOffD + 2] = (u8Map[bOffD + 2] * rimFactor) | 0;
              if (drSq > 0.000145) {
                hArr[idxD] = Math.max(0.04, hArr[idxD] - 0.24);
              }
            }
          }
        }
      }
    }

    // 局所BBoxスタンプ②：試薬輪染み3箇所（左水盤外周・右祭壇外周）とコンパス擦過細線
    var stains = [
      { u: 0.165, v: 0.36, r: 0.046, w: 0.0085 },
      { u: 0.195, v: 0.44, r: 0.036, w: 0.0070 },
      { u: 0.845, v: 0.47, r: 0.058, w: 0.0095 }
    ];
    for (var si = 0; si < 3; si++) {
      var st = stains[si];
      var radU = (st.r + st.w) / 1.65 + 0.005;
      var radV = st.r + st.w + 0.005;
      var sx0 = Math.max(0, ((st.u - radU) * size) | 0);
      var sx1 = Math.min(size - 1, ((st.u + radU) * size) | 0);
      var sy0 = Math.max(0, ((st.v - radV) * size) | 0);
      var sy1 = Math.min(size - 1, ((st.v + radV) * size) | 0);
      for (var ys = sy0; ys <= sy1; ys++) {
        var sdv = ys * inv - st.v;
        var rOffS = ys * size;
        for (var xs = sx0; xs <= sx1; xs++) {
          var sdu = (xs * inv - st.u) * 1.65;
          var sr = Math.sqrt(sdu * sdu + sdv * sdv);
          var rDiff = Math.abs(sr - st.r);
          if (rDiff < st.w) {
            var idxS = rOffS + xs;
            var bOffS = idxS << 2;
            var sm = (1.0 - rDiff / st.w) * 0.42;
            u8Map[bOffS] = (u8Map[bOffS] * (1.0 - sm) + 38.0 * sm) | 0;
            u8Map[bOffS + 1] = (u8Map[bOffS + 1] * (1.0 - sm) + 22.0 * sm) | 0;
            u8Map[bOffS + 2] = (u8Map[bOffS + 2] * (1.0 - sm) + 14.0 * sm) | 0;
            var nRg = Math.min(245, u8Rough[bOffS] + ((sm * 72.0) | 0));
            u8Rough[bOffS] = u8Rough[bOffS + 1] = u8Rough[bOffS + 2] = nRg;
          }
        }
      }
    }

    // 右前計測ゾーンのコンパス擦過細線
    var cx0 = (0.73 * size) | 0, cx1 = (0.86 * size) | 0;
    var cy0 = (0.66 * size) | 0, cy1 = (0.84 * size) | 0;
    for (var yc = cy0; yc <= cy1; yc++) {
      var cdv = yc * inv - 0.75;
      var rOffC = yc * size;
      for (var xc = cx0; xc <= cx1; xc++) {
        var cdu = (xc * inv - 0.79) * 1.85;
        var crDist = Math.sqrt(cdu * cdu + cdv * cdv);
        if (Math.abs(crDist - 0.058) < 0.0013 || Math.abs(crDist - 0.084) < 0.0011) {
          var idxC = rOffC + xc;
          var bOffC = idxC << 2;
          u8Map[bOffC] = Math.min(255, u8Map[bOffC] + 18);
          u8Map[bOffC + 1] = Math.min(255, u8Map[bOffC + 1] + 12);
          u8Map[bOffC + 2] = Math.min(255, u8Map[bOffC + 2] + 8);
          hArr[idxC] = Math.max(0.05, hArr[idxC] - 0.16);
        }
      }
    }

    var baseSet = finalizePBRSet(buf, 2.85, 1, 1, false);
    baseSet.tiledMap = cloneTextureWithRepeat(baseSet.map, true, 2, 2);
    baseSet.tiledNormal = cloneTextureWithRepeat(baseSet.normalMap, false, 2, 2);
    baseSet.tiledRough = cloneTextureWithRepeat(baseSet.roughnessMap, false, 2, 2);
    return baseSet;
  }

  /**
   * tuftedDamaskVelvet: キュリオ棚背板用ダイヤモンド・タフティング深紅ダマスクビロード (512x512, repeat 3,3)
   * - チェビシェフ多項式 cos(8θ) ＆ SIN_LUT による超高速演算
   */
  function createTuftedDamaskVelvetSet(size) {
    size = size || 512;
    var buf = allocPBRBuffers(size, false);
    var fbmPile = bakeFBM2D(3109, 32, 2);
    var fbmWarp = bakeFBM2D(3121, 8, 3);
    var inv = 1.0 / size;

    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var pRow = y * size;
      var gRow = ((y >> 1) & 255) << 8;
      for (var x = 0; x < size; x++) {
        var u = x * inv;
        var pIdx = pRow + x;
        var gIdx = gRow + ((x >> 1) & 255);

        var pile = fbmPile[gIdx];
        var warp = fbmWarp[gIdx] - 0.5;

        // 45度回転 4x4 シームレスダイヤモンド格子
        var du = (u + v) * 4.0 + warp * 0.045 + 8.0;
        var dv = (u - v) * 4.0 - warp * 0.045 + 8.0;
        var fu = du - (du | 0);
        var fv = dv - (dv | 0);

        var mu = (fu - 0.5) * 2.0;
        var mv = (fv - 0.5) * 2.0;
        var puff = (1.0 - mu * mu) * (1.0 - mv * mv);
        var puffCurve = puff > 0.0 ? Math.sqrt(puff) : 0.0;

        var edgeU = fu < 1.0 - fu ? fu : 1.0 - fu;
        var edgeV = fv < 1.0 - fv ? fv : 1.0 - fv;
        var dCrease = edgeU < edgeV ? edgeU : edgeV;
        var crease = dCrease < 0.075 ? (1.0 - smoothstep(0.012, 0.075, dCrease)) : 0.0;

        // ボタン留め凹みと放射8本皺（atan2/cos をチェビシェフ多項式 cos(8θ) へ置換）
        var cx = fu < 0.5 ? fu : fu - 1.0;
        var cy = fv < 0.5 ? fv : fv - 1.0;
        var rSq = cx * cx + cy * cy;
        var buttonDimple = 0.0;
        var radialPleats = 0.0;
        if (rSq < 0.23) {
          var rBtn = Math.sqrt(rSq);
          if (rBtn < 0.115) {
            buttonDimple = 1.0 - smoothstep(0.035, 0.115, rBtn);
          }
          if (rBtn > 0.03 && rBtn < 0.48) {
            var invR2 = 1.0 / rSq;
            var c2 = (cx * cx - cy * cy) * invR2;
            var s2 = 2.0 * cx * cy * invR2;
            var c4 = c2 * c2 - s2 * s2;
            var cos8 = 2.0 * c4 * c4 - 1.0;
            var pleatWave = 0.5 + 0.5 * cos8;
            var decay = 1.0 / (1.0 + rBtn * 5.2 + rSq * 14.0);
            radialPleats = pleatWave * decay * smoothstep(0.055, 0.145, rBtn) * (1.0 - smoothstep(0.32, 0.48, rBtn));
          }
        }

        // ダマスク唐草織り模様（SIN_LUT使用）
        var damU = fastSin01(u * 12.0 + warp * 0.45);
        var damV = fastCos01(v * 12.0 - warp * 0.45);
        var scroll = fastSin01((u + v) * 6.0 + fastSin01(v * 6.0) * 0.25);
        var damAbs = Math.abs(damU * damV * 0.65 + scroll * 0.35);
        var damask = damAbs > 0.18 ? smoothstep(0.18, 0.52, damAbs) * (1.0 - crease * 0.85) * (1.0 - buttonDimple) : 0.0;

        var h = 0.45 + puffCurve * 0.41 + radialPleats * 0.13 + damask * 0.045 + (pile - 0.5) * 0.035;
        if (crease > 0.0) h += (0.12 - h) * (crease * 0.78);
        if (buttonDimple > 0.0) h += (0.05 - h) * (buttonDimple * 0.90);
        buf.height[pIdx] = clamp01(h);

        var sheen = clamp01(puffCurve * 0.76 + radialPleats * 0.34 + damask * 0.24 + (pile - 0.5) * 0.12);
        var darkFold = clamp01(crease * 0.86 + buttonDimple * 0.96);

        var rC = 76.0 + 82.0 * sheen;
        var gC = 12.0 + 23.0 * sheen;
        var bC = 25.0 + 30.0 * sheen;

        rC += (24.0 - rC) * darkFold;
        gC += (4.0 - gC) * darkFold;
        bC += (10.0 - bC) * darkFold;

        buf.c32[pIdx] = packRGBA(rC, gC, bC, 255);

        var rough = 0.84 - puffCurve * 0.16;
        if (damask > 0.0) rough += (0.54 - rough) * (damask * 0.75);
        if (darkFold > 0.0) rough += (0.96 - rough) * darkFold;
        buf.r32[pIdx] = packGray(rough * 255.0);
      }
    }
    return finalizePBRSet(buf, 2.7, 3, 3, false);
  }

  /**
   * createBookAndCeramicDetailSets: 革装古書・非文字幾何学天体図版・錫釉マヨリカ薬壺の3種PBRセット (各 512x512)
   */
  function createBookAndCeramicDetailSets(size) {
    size = size || 512;
    var inv = 1.0 / size;

    // ----- 1) 革装古書セット tooledLeather -----
    var bufLeather = allocPBRBuffers(size, true);
    var fbmGrain = bakeFBM2D(3203, 32, 3);
    var fbmMottle = bakeFBM2D(3217, 8, 2);

    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var dvEdge = v < 1.0 - v ? v : 1.0 - v;
      var cy = (v - 0.5) * 1.65;
      var cySq = cy * cy;
      var pRow = y * size;
      var gRow = (y & 255) << 8;
      var mRow = ((y >> 1) & 255) << 8;
      for (var x = 0; x < size; x++) {
        var u = x * inv;
        var duEdge = u < 1.0 - u ? u : 1.0 - u;
        var dBorder = duEdge < dvEdge ? duEdge : dvEdge;
        var pIdx = pRow + x;

        var pebble = fbmGrain[gRow + (x & 255)];
        var mottle = fbmMottle[mRow + ((x >> 1) & 255)];

        var goldFoil = 0.0;
        if (dBorder >= 0.048 && dBorder <= 0.098) {
          if (dBorder < 0.060 || dBorder > 0.088) {
            goldFoil = 1.0;
          } else if (dBorder >= 0.064 && dBorder <= 0.084) {
            var wave = fastSin01((u + v) * 26.0) * fastCos01((u - v) * 26.0);
            if (wave > 0.48) goldFoil = 0.88;
          }
        }

        // 中央ロゼット空押し刻印（チェビシェフ cos(8θ) で atan2 不使用）
        var blindStamp = 0.0;
        var cx = (u - 0.5) * 2.0;
        var rSq = cx * cx + cySq;
        if (rSq < 0.11) {
          var rad = Math.sqrt(rSq);
          if (rad < 0.045 || Math.abs(rad - 0.14) < 0.013) {
            blindStamp = 1.0;
          } else {
            var invR2 = 1.0 / (rSq + 1e-6);
            var c2 = (cx * cx - cySq) * invR2;
            var s2 = 2.0 * cx * cy * invR2;
            var c4 = c2 * c2 - s2 * s2;
            var cos8 = 2.0 * c4 * c4 - 1.0;
            var petal8 = 0.24 + 0.055 * cos8;
            if (Math.abs(rad - petal8) < 0.016) blindStamp = 1.0;
          }
          if (Math.abs(rad - 0.19) < 0.008 && goldFoil < 0.92) goldFoil = 0.92;
        }
        goldFoil *= (0.78 + 0.22 * pebble);

        var sh = (0.82 + 0.24 * pebble + (mottle - 0.5) * 0.14) * (1.0 - blindStamp * 0.28);
        var lr = 195.0 * sh * (1.0 - goldFoil) + 218.0 * goldFoil;
        var lg = 182.0 * sh * (1.0 - goldFoil) + 174.0 * goldFoil;
        var lb = 172.0 * sh * (1.0 - goldFoil) + 78.0 * goldFoil;

        bufLeather.c32[pIdx] = packRGBA(lr, lg, lb, 255);
        bufLeather.height[pIdx] = clamp01(0.54 + (pebble - 0.5) * 0.28 - blindStamp * 0.22 + goldFoil * 0.10);
        bufLeather.r32[pIdx] = packGray(((0.62 + (1.0 - pebble) * 0.20 + blindStamp * 0.10) * (1.0 - goldFoil) + 0.24 * goldFoil) * 255.0);
        bufLeather.m32[pIdx] = packGray((0.04 * (1.0 - goldFoil) + 0.90 * goldFoil) * 255.0);
      }
    }
    var tooledLeather = finalizePBRSet(bufLeather, 2.3, 1, 1, true);

    // ----- 2) 見開き天体図版羊皮紙 illuminatedPage (非文字100%：純粋幾何学天体軌道・六芒星・月輪太陽紋) -----
    var bufPage = allocPBRBuffers(size, false);
    var fbmPaper = bakeFBM2D(3301, 16, 3);
    var fbmAge = bakeFBM2D(3319, 4, 3);

    var diagCanvas = makeCanvas(size, size);
    var dCtx = diagCanvas.getContext('2d');
    dCtx.clearRect(0, 0, size, size);
    var hc = size * 0.5;

    dCtx.strokeStyle = 'rgba(148, 34, 38, 0.86)';
    dCtx.lineWidth = 2.4;
    dCtx.strokeRect(size * 0.07, size * 0.07, size * 0.86, size * 0.86);
    dCtx.strokeStyle = 'rgba(32, 68, 118, 0.82)';
    dCtx.lineWidth = 1.5;
    dCtx.strokeRect(size * 0.092, size * 0.092, size * 0.816, size * 0.816);

    var radii = [0.355, 0.325, 0.255, 0.198, 0.145, 0.090];
    for (var ri = 0; ri < radii.length; ri++) {
      dCtx.beginPath();
      dCtx.arc(hc, hc, size * radii[ri], 0, Math.PI * 2);
      dCtx.strokeStyle = (ri % 2 === 0) ? 'rgba(32, 68, 118, 0.84)' : 'rgba(148, 34, 38, 0.80)';
      dCtx.lineWidth = (ri === 0 || ri === 2) ? 2.2 : 1.4;
      dCtx.stroke();
    }

    dCtx.strokeStyle = 'rgba(32, 68, 118, 0.55)';
    dCtx.lineWidth = 1.1;
    for (var di2 = 0; di2 < 12; di2++) {
      var a12 = (di2 / 12) * Math.PI * 2;
      dCtx.beginPath();
      dCtx.moveTo(hc + Math.cos(a12) * size * 0.145, hc + Math.sin(a12) * size * 0.145);
      dCtx.lineTo(hc + Math.cos(a12) * size * 0.355, hc + Math.sin(a12) * size * 0.355);
      dCtx.stroke();
    }

    for (var ti = 0; ti < 2; ti++) {
      dCtx.beginPath();
      for (var tv = 0; tv <= 3; tv++) {
        var ta = (tv / 3) * Math.PI * 2 + ti * (Math.PI / 3) - Math.PI * 0.5;
        var px = hc + Math.cos(ta) * size * 0.255;
        var py = hc + Math.sin(ta) * size * 0.255;
        if (tv === 0) dCtx.moveTo(px, py);
        else dCtx.lineTo(px, py);
      }
      dCtx.strokeStyle = ti === 0 ? 'rgba(148, 34, 38, 0.85)' : 'rgba(204, 162, 68, 0.95)';
      dCtx.lineWidth = 2.0;
      dCtx.stroke();
    }

    var epicycles = [
      [0.255, 0.4, 0.026, '#cca244'],
      [0.255, 2.5, 0.022, '#204476'],
      [0.198, -1.1, 0.020, '#942226'],
      [0.325, 3.8, 0.024, '#cca244']
    ];
    for (var ei = 0; ei < epicycles.length; ei++) {
      var ep = epicycles[ei];
      dCtx.beginPath();
      dCtx.arc(hc + Math.cos(ep[1]) * size * ep[0], hc + Math.sin(ep[1]) * size * ep[0], size * ep[2], 0, Math.PI * 2);
      dCtx.fillStyle = ep[3];
      dCtx.fill();
    }

    dCtx.beginPath();
    dCtx.arc(hc, hc, size * 0.044, 0, Math.PI * 2);
    dCtx.fillStyle = 'rgba(204, 162, 68, 0.95)';
    dCtx.fill();

    var corners = [[0.16, 0.16], [0.84, 0.16], [0.16, 0.84], [0.84, 0.84]];
    for (var ci = 0; ci < 4; ci++) {
      var ccx = size * corners[ci][0], ccy = size * corners[ci][1];
      dCtx.beginPath();
      dCtx.arc(ccx, ccy, size * 0.038, 0, Math.PI * 2);
      dCtx.strokeStyle = 'rgba(204, 162, 68, 0.90)';
      dCtx.lineWidth = 2.0;
      dCtx.stroke();
      dCtx.beginPath();
      dCtx.arc(ccx, ccy, size * 0.016, 0, Math.PI * 2);
      dCtx.fillStyle = 'rgba(148, 34, 38, 0.85)';
      dCtx.fill();
    }

    var diagData = dCtx.getImageData(0, 0, size, size).data;

    for (var yp = 0; yp < size; yp++) {
      var vp = yp * inv;
      var edgeV = smoothstep(0.35, 0.50, Math.abs(vp - 0.5));
      var pRowP = yp * size;
      var gRowP = ((yp >> 1) & 255) << 8;
      for (var xp = 0; xp < size; xp++) {
        var up = xp * inv;
        var edgeU = smoothstep(0.36, 0.50, Math.abs(up - 0.5));
        var edgeBurn = edgeU > edgeV ? edgeU : edgeV;
        var pIdxP = pRowP + xp;
        var gIdxP = gRowP + ((xp >> 1) & 255);

        var fiber = fbmPaper[gIdxP];
        var age = fbmAge[gIdxP];
        var vellum = clamp01(0.80 + fiber * 0.14 + age * 0.12 - edgeBurn * 0.22);

        var pr = 234.0 * vellum;
        var pg = 211.0 * vellum;
        var pb = 168.0 * vellum;

        var dOff = pIdxP << 2;
        var daByte = diagData[dOff + 3];
        var da = 0.0, isGoldInk = 0.0;
        if (daByte > 3) {
          da = daByte * 0.0039215686;
          pr = pr * (1.0 - da) + diagData[dOff] * da;
          pg = pg * (1.0 - da) + diagData[dOff + 1] * da;
          pb = pb * (1.0 - da) + diagData[dOff + 2] * da;
          if (diagData[dOff] > 180 && diagData[dOff + 1] > 135) isGoldInk = da;
        }

        bufPage.c32[pIdxP] = packRGBA(pr, pg, pb, 255);
        bufPage.height[pIdxP] = clamp01(0.52 + (fiber - 0.5) * 0.20 - da * 0.06 + isGoldInk * 0.12);
        bufPage.r32[pIdxP] = packGray(((0.66 + (1.0 - age) * 0.20) * (1.0 - isGoldInk) + 0.24 * isGoldInk) * 255.0);
      }
    }
    var illuminatedPage = finalizePBRSet(bufPage, 1.35, 1, 1, true);

    // ----- 3) 錫釉マヨリカ薬壺 majolicaGlaze (SIN_LUT事前計算による超高速版) -----
    var bufMaj = allocPBRBuffers(size, false);
    var fbmCrackle = bakeFBM2D(3407, 16, 3);
    var fbmGlaze = bakeFBM2D(3413, 8, 2);
    var vineWaveX = new Float32Array(size);
    var leafPhaseSqX = new Float32Array(size);
    for (var mx = 0; mx < size; mx++) {
      var uM = mx * inv;
      vineWaveX[mx] = fastSin01(uM * 10.0) * 0.42;
      var u10 = uM * 10.0;
      var lp = (u10 - (u10 | 0)) - 0.5;
      leafPhaseSqX[mx] = lp * lp * 2.2;
    }

    for (var ym = 0; ym < size; ym++) {
      var vm = ym * inv;
      var wheelRib = 0.5 + 0.5 * fastSin01(vm * 68.0);
      var pRowM = ym * size;
      var gRowM = ((ym >> 1) & 255) << 8;
      var isBlueStripe = (vm > 0.14 && vm < 0.175) || (vm > 0.825 && vm < 0.86) || (vm > 0.34 && vm < 0.362) || (vm > 0.638 && vm < 0.66);
      var isOchreStripe = (vm > 0.18 && vm < 0.20) || (vm > 0.80 && vm < 0.82);
      var isVineBand = (vm >= 0.21 && vm <= 0.33) || (vm >= 0.67 && vm <= 0.79);
      var isMidBand = (vm >= 0.40 && vm <= 0.60);
      var bandT = vm < 0.5 ? (vm - 0.27) * 16.0 : (vm - 0.73) * 16.0;
      var envMid = 1.0 - Math.abs(vm - 0.5) * 10.0;

      for (var xm = 0; xm < size; xm++) {
        var pIdxM = pRowM + xm;
        var gIdxM = gRowM + ((xm >> 1) & 255);

        var crField = fbmCrackle[gIdxM];
        var glz = fbmGlaze[gIdxM];
        var crDiff = Math.abs(crField - 0.50);
        var crackle = crDiff < 0.011 ? (1.0 - crDiff / 0.011) : 0.0;

        var mr = 232.0 + (glz - 0.5) * 14.0 - crackle * 46.0;
        var mg = 225.0 + (glz - 0.5) * 14.0 - crackle * 48.0;
        var mb = 210.0 + (glz - 0.5) * 12.0 - crackle * 44.0;

        var cobalt = 0.0;
        var ochre = 0.0;
        if (isBlueStripe) {
          cobalt = 0.90;
        } else if (isOchreStripe) {
          ochre = 0.88;
        } else if (isVineBand) {
          var vw = vineWaveX[xm];
          if (Math.abs(bandT - vw) < 0.14) cobalt = 0.85;
          var dyLeaf = bandT + vw * 0.8;
          var lDistSq = leafPhaseSqX[xm] + dyLeaf * dyLeaf;
          if (lDistSq < 0.1156) {
            var cL = 0.92 * (1.0 - Math.sqrt(lDistSq) / 0.42);
            if (cL > cobalt) cobalt = cL;
          }
        } else if (isMidBand && envMid > 0.0) {
          var diagLeaf = fastSin01(xm * inv * 8.0 + (vm - 0.5) * 2.5);
          if (diagLeaf > 0.35) {
            cobalt = 0.88 * envMid;
          } else if (envMid > 0.2 && Math.abs(diagLeaf + 0.45) < 0.24) {
            ochre = 0.82 * envMid;
          }
        }

        if (cobalt > 0.0) {
          cobalt *= (0.82 + 0.18 * glz);
          mr += (34.0 - mr) * cobalt;
          mg += (68.0 - mg) * cobalt;
          mb += (132.0 - mb) * cobalt;
        }
        if (ochre > 0.0) {
          ochre *= (0.84 + 0.16 * glz);
          mr += (186.0 - mr) * ochre;
          mg += (128.0 - mg) * ochre;
          mb += (44.0 - mb) * ochre;
        }

        bufMaj.c32[pIdxM] = packRGBA(mr, mg, mb, 255);
        bufMaj.height[pIdxM] = clamp01(0.54 + wheelRib * 0.07 + (glz - 0.5) * 0.06 - crackle * 0.10 + cobalt * 0.03);
        bufMaj.r32[pIdxM] = packGray((0.14 + (1.0 - wheelRib) * 0.06 + (1.0 - glz) * 0.06 + crackle * 0.18) * 255.0);
      }
    }
    var majolicaGlaze = finalizePBRSet(bufMaj, 1.55, 1, 1, false);

    return {
      tooledLeather: tooledLeather,
      illuminatedPage: illuminatedPage,
      majolicaGlaze: majolicaGlaze
    };
  }

  function createCrimsonWovenRunnerSet(size) {
    size = size || 1024;
    var buf = allocPBRBuffers(size, true);
    var fbmNap = bakeFBM2D(909, 8, 3);
    var fbmCrush = bakeFBM2D(919, 16, 2);
    var inv = 1.0 / size;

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
      var crRow = ((y >> 2) & 255) << 8;

      for (var x = 0; x < size; x++) {
        var u = x * inv;
        var pIdx = pRow + x;

        var sc1 = sinTwU[x] * cV;
        var sc2 = cosTwU[x] * sV;
        var twill = 0.5 + 0.5 * (sc1 + sc2);
        var crossWeave = 0.5 + 0.5 * (sc1 - sc2);

        var nap = sample256Aligned1024(fbmNap, x, y);
        var crush = fbmCrush[crRow + ((x >> 2) & 255)];

        var dU = u < 1.0 - u ? u : 1.0 - u;
        var dEdge = dU < dV ? dU : dV;

        var goldThread = 0.0;
        if (dEdge >= 0.022 && dEdge <= 0.103) {
          if (dEdge <= 0.088) {
            var outerLine = (dEdge > 0.024 && dEdge < 0.031) ? 1.0 : 0.0;
            var innerLine = (dEdge > 0.080 && dEdge < 0.086) ? 1.0 : 0.0;
            var rawGold = outerLine > innerLine ? outerLine : innerLine;
            if (dEdge > 0.035 && dEdge < 0.076) {
              var rosette = sinU44[x] * sv56;
              var motif;
              if (rosette > 0.52) {
                motif = 1.0;
              } else {
                var diag = (u * 22.0 + v * 28.0) * 2.0;
                var frac = diag - (diag | 0);
                motif = (frac < 0.16 || frac > 0.84) ? 0.85 : 0.0;
              }
              if (motif > rawGold) rawGold = motif;
            }
            goldThread = rawGold * (0.68 + 0.32 * crossWeave);
          } else if (dEdge > 0.098) {
            goldThread = 0.55 * twill;
          }
        }

        var velvetShade = clamp01(0.36 + 0.46 * nap + 0.18 * crush + (twill - 0.5) * 0.10);
        var vr = 32 + 78 * velvetShade;
        var vg = 7 + 15 * velvetShade;
        var vb = 13 + 26 * velvetShade;

        buf.c32[pIdx] = packRGBA(
          vr * (1.0 - goldThread) + 222 * goldThread,
          vg * (1.0 - goldThread) + 176 * goldThread,
          vb * (1.0 - goldThread) + 76 * goldThread,
          255
        );
        buf.height[pIdx] = 0.42 + twill * 0.14 + nap * 0.10 + goldThread * 0.30;
        buf.r32[pIdx] = packGray(((0.86 + (1.0 - nap) * 0.08) * (1.0 - goldThread) + 0.22 * goldThread) * 255.0);
        buf.m32[pIdx] = packGray((0.02 * (1.0 - goldThread) + 0.88 * goldThread) * 255.0);
      }
    }
    return finalizePBRSet(buf, 1.9, 1, 1, true);
  }

  function createHonedDarkSlateSet(size) {
    size = size || 512;
    var buf = allocPBRBuffers(size, false);
    var fbm1 = bakeFBM2D(2111, 8, 3);
    var fbm2 = bakeFBM2D(2129, 16, 3);
    var inv = 1.0 / size;

    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var pRow = y * size;
      var rS = (y & 255) << 8;
      for (var x = 0; x < size; x++) {
        var u = x * inv;
        var pIdx = pRow + x;
        var strata = fbm1[rS + ((x >> 1) & 255)];
        var cleave = sample256(fbm2, u * 0.5 + strata * 0.12, v * 2.0);
        var hairline = Math.abs(strata - 0.52) < 0.014 ? 1.0 : 0.0;
        var t = clamp01(0.32 + strata * 0.45 + cleave * 0.25 + hairline * 0.18);

        buf.c32[pIdx] = packRGBA(24 + 28 * t, 27 + 29 * t, 34 + 31 * t, 255);
        buf.height[pIdx] = 0.5 + (strata - 0.5) * 0.22 + (cleave - 0.5) * 0.18 - hairline * 0.12;
        buf.r32[pIdx] = packGray((0.36 + (1.0 - cleave) * 0.18) * 255.0);
      }
    }
    return finalizePBRSet(buf, 1.5, 1, 1, false);
  }

  function createEbonizedOakSuedeSet(size) {
    size = size || 512;
    var bufW = allocPBRBuffers(size, false, 0);
    var bufS = allocPBRBuffers(size, false, 1);
    var fbm1 = bakeFBM2D(2203, 8, 3);
    var fbm2 = bakeFBM2D(2213, 16, 3);
    var rawG = buildNoiseGrid(2221);
    var inv = 1.0 / size;

    for (var y = 0; y < size; y++) {
      var v9 = y * inv * 9.0;
      var pRow = y * size;
      var rNapY = ((y >> 1) & 255) << 8;
      var rPoreY = (((y * 3) >> 2) & 255) << 8;
      for (var x = 0; x < size; x++) {
        var pIdx = pRow + x;
        var gIdx = rNapY + (x >> 1);

        var n1 = fbm1[gIdx];
        var ring = 0.5 + 0.5 * fastSin01(v9 + n1 * 2.4);
        var pore = rawG[rPoreY | ((x >> 2) & 255)] > 0.78 ? 1.0 : 0.0;

        var wt = clamp01(0.28 + ring * 0.58 + n1 * 0.18 - pore * 0.22);
        bufW.c32[pIdx] = packRGBA(23 + 30 * wt, 17 + 22 * wt, 14 + 17 * wt, 255);
        bufW.height[pIdx] = 0.5 + ring * 0.22 - pore * 0.25;
        bufW.r32[pIdx] = packGray((0.38 + (1.0 - ring) * 0.22 + pore * 0.16) * 255.0);

        var napFine = rawG[rNapY + (x & 255)];
        var brush = fbm2[gIdx];
        var st = clamp01(0.35 + brush * 0.42 + napFine * 0.25);
        bufS.c32[pIdx] = packRGBA(32 + 30 * st, 22 + 20 * st, 19 + 16 * st, 255);
        bufS.height[pIdx] = 0.45 + napFine * 0.28 + brush * 0.15;
        bufS.r32[pIdx] = packGray((0.88 + (1.0 - napFine) * 0.06) * 255.0);
      }
    }
    return {
      wood: finalizePBRSet(bufW, 1.8, 1, 1, false),
      suede: finalizePBRSet(bufS, 1.4, 1, 1, false)
    };
  }

  function createSerpentineMarbleSet(size) {
    size = size || 512;
    var buf = allocPBRBuffers(size, false);
    var fbm1 = bakeFBM2D(2309, 4, 4);
    var fbm2 = bakeFBM2D(2333, 8, 3);
    var inv = 1.0 / size;

    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var pRow = y * size;
      var r0 = ((y >> 1) & 255) << 8;
      for (var x = 0; x < size; x++) {
        var u = x * inv;
        var pIdx = pRow + x;
        var swirl = fbm1[r0 + ((x >> 1) & 255)];
        var detail = sample256(fbm2, u + swirl * 0.22, v - swirl * 0.18);
        var dAbs = Math.abs(detail - 0.49);
        var sAbs = Math.abs(swirl - 0.56);
        var greenVein = dAbs < 0.045 ? (1.0 - smoothstep(0.0, 0.045, dAbs)) : 0.0;
        var goldVein = sAbs < 0.022 ? (1.0 - smoothstep(0.0, 0.022, sAbs)) : 0.0;

        buf.c32[pIdx] = packRGBA(
          16 + swirl * 24 + greenVein * 52 + goldVein * 102,
          34 + swirl * 40 + greenVein * 88 + goldVein * 96,
          26 + swirl * 30 + greenVein * 66 + goldVein * 70,
          255
        );
        buf.height[pIdx] = 0.5 + (swirl - 0.5) * 0.12 - greenVein * 0.08 + goldVein * 0.06;
        buf.r32[pIdx] = packGray((0.14 + (1.0 - detail) * 0.11 + greenVein * 0.03) * 255.0);
      }
    }
    return finalizePBRSet(buf, 0.95, 1, 1, false);
  }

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
        var verdigris = patina > 0.58 ? smoothstep(0.58, 0.84, patina) * (1.0 - dimple * 0.45) : 0.0;
        var soot = (1.0 - dimple) > 0.55 ? smoothstep(0.55, 0.85, 1.0 - dimple) * 0.50 : 0.0;

        var r = (135 + dimple * 48) * (1.0 - soot) + 36 * soot;
        var g = (74 + dimple * 34) * (1.0 - soot) + 40 * soot;
        var b = (48 + dimple * 22) * (1.0 - soot) + 36 * soot;

        buf.c32[pIdx] = packRGBA(
          r * (1.0 - verdigris) + 48 * verdigris,
          g * (1.0 - verdigris) + 92 * verdigris,
          b * (1.0 - verdigris) + 78 * verdigris,
          255
        );
        buf.height[pIdx] = 0.42 + dimple * 0.42 - verdigris * 0.12;
        var roughF = 0.26 + soot * 0.22 + verdigris * 0.24 + (1.0 - dimple) * 0.10;
        buf.r32[pIdx] = packGray((roughF > 0.68 ? 0.68 : roughF) * 255.0);
      }
    }
    return finalizePBRSet(buf, 2.0, 1, 1, false);
  }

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
        var rub = smoothstep(0.28, 0.78, age);
        var cs = castSand - 0.5;

        buf.c32[pIdx] = packRGBA(
          48 + 86 * rub + cs * 14,
          37 + 68 * rub + cs * 12,
          24 + 36 * rub + cs * 8,
          255
        );
        buf.height[pIdx] = 0.45 + castSand * 0.26 + age * 0.20;
        buf.r32[pIdx] = packGray((0.72 - rub * 0.28 + (1.0 - castSand) * 0.04) * 255.0);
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
      var latheLine = 0.5 + 0.5 * fastSin01(y * inv * 160.0);
      var pRow = y * size;
      var gRow = (y >> 1) << 8;
      var bRow = (y & 255) << 8;
      for (var x = 0; x < size; x++) {
        var pIdx = pRow + x;
        var brush = rawBrush[bRow + ((x >> 3) & 255)];
        var sheen = fbmSheen[gRow + (x >> 1)];
        var t = clamp01(0.45 + sheen * 0.38 + brush * 0.12 + latheLine * 0.08);

        buf.c32[pIdx] = packRGBA(198 + 44 * t, 152 + 58 * t, 70 + 68 * t, 255);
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

        buf.c32[pIdx] = packRGBA(22 + 28 * t, 24 + 30 * t, 30 + 34 * t, 255);
        buf.height[pIdx] = 0.52 + (scaleN - 0.5) * 0.42 - pit * 0.30;
        buf.r32[pIdx] = packGray((0.50 + (1.0 - scaleN) * 0.24 + pit * 0.08) * 255.0);
      }
    }
    return finalizePBRSet(buf, 2.2, 2, 2, false);
  }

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
        var pIdx = pRow + x;
        var mottle = sample256Aligned1024(fbmMottle, x, y);
        var fine = fbmFine[prRow + ((x >> 2) & 255)];
        var poreVal = rawPore[prRow + ((x >> 2) & 255)];
        var pore = poreVal > 0.81 ? (poreVal - 0.81) * 5.0 : 0.0;

        var fissure = Math.abs(mottle + (fine - 0.5) * 0.22 - 0.515);
        var goldVein = fissure < 0.015 ? (1.0 - smoothstep(0.0, 0.015, fissure)) * smoothstep(0.35, 0.72, fine) : 0.0;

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

  function createWaterNormalAndBedSet(size) {
    size = size || 512;
    var fbm1 = bakeFBM2D(1919, 8, 3);
    var fbm2 = bakeFBM2D(1931, 16, 2);
    var fbmStone = bakeFBM2D(1949, 16, 3);
    var inv = 1.0 / size;

    var waterHeight = getScratchHeight(size * size + 2);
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
        var joint = dEdge < 0.042 ? (1.0 - smoothstep(0.014, 0.042, dEdge)) : 0.0;

        var rock = sample256Aligned1024(fbmRock, x, y);
        var pit = rawPit[ptRow + ((x >> 1) & 255)] > 0.80 ? 1.0 : 0.0;

        var t = clamp01(0.28 + rock * 0.52 + (hash - 0.5) * 0.28 - pit * 0.14);
        var r = 74 + 44 * t + warmShift * 10;
        var g = 67 + 39 * t + warmShift * 7;
        var b = 59 + 33 * t + warmShift * 3;

        if (damp > 0.0) {
          var moss = damp * smoothstep(0.48, 0.78, rock) * 0.55;
          r = r * (1.0 - damp * 0.24) * (1.0 - moss) + 46 * moss;
          g = g * (1.0 - damp * 0.20) * (1.0 - moss) + 64 * moss;
          b = b * (1.0 - damp * 0.22) * (1.0 - moss) + 38 * moss;
        }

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
        var dMin = ex < ey ? ex : ey;
        var mortar = dMin < 0.036 ? (1.0 - smoothstep(0.010, 0.036, dMin)) : 0.0;

        var n = sample256Aligned1024(fbmN, x, y);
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

  function createBarkAndFoliageSet(size) {
    size = size || 512;
    var bufBark = allocPBRBuffers(size, false, 0);
    var bufLeaf = allocPBRBuffers(size, false, 1);
    var bufTerrain = allocPBRBuffers(size, false, 2);
    var fbm1 = bakeFBM2D(2707, 16, 3);
    var fbm2 = bakeFBM2D(2719, 8, 3);
    var rawS = buildNoiseGrid(2731);
    var inv = 1.0 / size;

    for (var y = 0; y < size; y++) {
      var pRow = y * size;
      var gRow = (y >> 1) << 8;
      var wRow = (y >> 2) << 8;
      var sRow = (y & 255) << 8;
      for (var x = 0; x < size; x++) {
        var u7 = x * inv * 7.0;
        var pIdx = pRow + x;
        var gIdx = gRow + (x >> 1);

        var barkWarp = fbm2[wRow + ((x >> 1) & 255)];
        var fissure = Math.abs(fastSin01(u7 + barkWarp * 1.1));
        var bt = clamp01(0.25 + Math.sqrt(fissure) * 0.58 + barkWarp * 0.17);
        bufBark.c32[pIdx] = packRGBA(36 + 48 * bt, 28 + 37 * bt, 22 + 28 * bt, 255);
        bufBark.height[pIdx] = 0.25 + fissure * 0.58;
        bufBark.r32[pIdx] = packGray((0.82 + (1.0 - fissure) * 0.14) * 255.0);

        var clump = fbm1[gIdx];
        var sprig = rawS[sRow + (x & 255)];
        var lt = clamp01(0.32 + clump * 0.45 + sprig * 0.30);
        bufLeaf.c32[pIdx] = packRGBA(48 + 56 * lt, 74 + 80 * lt, 52 + 48 * lt, 255);
        bufLeaf.height[pIdx] = 0.35 + clump * 0.35 + sprig * 0.30;
        bufLeaf.r32[pIdx] = packGray((0.72 + (1.0 - sprig) * 0.20) * 255.0);

        var patch = fbm2[gIdx];
        bufTerrain.c32[pIdx] = packRGBA(
          42 + patch * 44 + sprig * 18,
          56 + patch * 50 + sprig * 22,
          38 + patch * 26 + sprig * 14,
          255
        );
        bufTerrain.height[pIdx] = 0.4 + patch * 0.32 + sprig * 0.26;
        bufTerrain.r32[pIdx] = packGray((0.82 + (1.0 - sprig) * 0.14) * 255.0);
      }
    }

    return {
      bark: finalizePBRSet(bufBark, 2.4, 1, 2, false),
      foliage: finalizePBRSet(bufLeaf, 2.1, 2, 2, false),
      terrain: finalizePBRSet(bufTerrain, 2.1, 8, 6, false)
    };
  }

  function createDistantMountainRockSet(size) {
    size = size || 512;
    var buf = allocPBRBuffers(size, false);
    var fbmCliff = bakeFBM2D(3511, 16, 4);
    var fbmGully = bakeFBM2D(3529, 8, 3);
    var inv = 1.0 / size;

    for (var y = 0; y < size; y++) {
      var v14 = y * inv * 14.0;
      var pRow = y * size;
      var gRow = ((y >> 1) & 255) << 8;
      for (var x = 0; x < size; x++) {
        var u = x * inv;
        var pIdx = pRow + x;
        var gIdx = gRow + ((x >> 1) & 255);

        var cliff = fbmCliff[gIdx];
        var gully = fbmGully[gIdx];

        var strata = 0.5 + 0.5 * fastSin01(v14 + u * 2.0 + gully * 1.8);
        var verticalRib = 1.0 - Math.abs(fastSin01(u * 9.0 + (cliff - 0.5) * 0.8));
        var crag = clamp01(verticalRib * 0.60 + strata * 0.25 + cliff * 0.30);

        var forest = (verticalRib < 0.55 && gully > 0.32)
          ? smoothstep(0.45, 0.78, 1.0 - verticalRib) * smoothstep(0.32, 0.68, gully) * 0.55
          : 0.0;

        var r = (128.0 + 76.0 * crag) * (1.0 - forest) + 66.0 * forest;
        var g = (118.0 + 70.0 * crag) * (1.0 - forest) + 84.0 * forest;
        var b = (126.0 + 68.0 * crag) * (1.0 - forest) + 76.0 * forest;

        buf.c32[pIdx] = packRGBA(r, g, b, 255);
        buf.height[pIdx] = clamp01(0.28 + verticalRib * 0.42 + strata * 0.16 + (cliff - 0.5) * 0.20);
        buf.r32[pIdx] = packGray((0.80 + (1.0 - crag) * 0.15) * 255.0);
      }
    }
    return finalizePBRSet(buf, 2.3, 4, 2, false);
  }

  function createValleyMistTexture(w, h) {
    w = w || 512;
    h = h || 256;
    var c = makeCanvas(w, h);
    var ctx = c.getContext('2d');
    var img = ctx.createImageData(w, h);
    var dst32 = new Uint32Array(img.data.buffer);
    var fbmA = bakeFBM2D(3607, 4, 4);
    var fbmB = bakeFBM2D(3623, 8, 3);
    var invW = 1.0 / w;
    var invH = 1.0 / h;

    for (var y = 0; y < h; y++) {
      var v = y * invH;
      var sV = Math.sin(v * 3.14159265);
      var vEnv = sV * sV * 185.0;
      var pRow = y * w;
      var rA = (y & 255) << 8;
      for (var x = 0; x < w; x++) {
        var n1 = fbmA[rA + (x & 255)];
        var n2 = sample256(fbmB, x * invW * 3.0 + n1 * 0.18, v * 1.3);
        var billow = smoothstep(0.32, 0.78, n1 * 0.65 + n2 * 0.35);
        var sh = 224.0 + 31.0 * n1;
        dst32[pRow + x] = packRGBA(sh, sh * 0.96, sh, billow * vEnv);
      }
    }
    ctx.putImageData(img, 0, 0);
    var tex = makeCanvasTexture(c, true, 1, 1, false);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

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
      sunAzArr[xi] = 0.38 + 0.62 * Math.pow(0.5 + 0.5 * Math.cos((xi * invW - 0.62) * 6.2831853), 0.85);
    }

    for (var y = 0; y < h; y++) {
      var v = y * invH;
      var bandEnv = smoothstep(0.14, 0.44, v) * (1.0 - smoothstep(0.80, 0.98, v));
      var pRow = y * w;
      if (bandEnv <= 0.001) continue;
      for (var x = 0; x < w; x++) {
        var u = x * invW;
        var warp = fbmWarp[((y >> 2) << 8) + (x >> 2)] - 0.5;
        var cu = u + warp * 0.14;
        var cv = v * 2.2 + warp * 0.08;

        var cloud = sample256(fbmCloud, cu, cv);
        var wisp = fbmWisp[((y >> 1) << 8) + (x >> 2)];
        var density = smoothstep(0.44, 0.78, cloud * 0.76 + wisp * 0.24) * bandEnv;
        if (density <= 0.002) continue;

        var cloudBelow = sample256(fbmCloud, cu, cv + 0.050);
        var underLit = clamp01(((cloud - cloudBelow) * 4.5 + (v - 0.40) * 1.06) * sunAzArr[x]);

        dst32[pRow + x] = packRGBA(
          36 + 212 * underLit,
          28 + 114 * underLit,
          62 + 22 * underLit,
          density * 218.0
        );
      }
    }
    ctx.putImageData(img, 0, 0);
    var tex = makeCanvasTexture(c, true, 1, 1, false);
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  function createHighCirrusTexture(w, h) {
    w = w || 1024;
    h = h || 512;
    var c = makeCanvas(w, h);
    var ctx = c.getContext('2d');
    var img = ctx.createImageData(w, h);
    var dst32 = new Uint32Array(img.data.buffer);
    var fbmStreak = bakeFBM2D(3701, 16, 3);
    var fbmFlow = bakeFBM2D(3719, 4, 3);
    var invW = 1.0 / w;
    var invH = 1.0 / h;

    var sunGlowU = new Float32Array(w);
    for (var xi = 0; xi < w; xi++) {
      sunGlowU[xi] = 0.32 + 0.68 * (0.5 + 0.5 * Math.cos((xi * invW - 0.60) * 6.2831853));
    }

    for (var y = 0; y < h; y++) {
      var v = y * invH;
      var altEnv = smoothstep(0.08, 0.32, v) * (1.0 - smoothstep(0.68, 0.92, v));
      if (altEnv <= 0.001) continue;
      var pRow = y * w;
      var fRow = ((y >> 1) & 255) << 8;
      for (var x = 0; x < w; x++) {
        var u = x * invW;
        var flow = fbmFlow[fRow + ((x >> 2) & 255)] - 0.5;
        var su = u + flow * 0.22 + v * 0.35;
        var sv = v * 4.5 + flow * 0.42;
        var s1 = sample256(fbmStreak, su, sv);
        var s2 = fbmStreak[(((sv * 128.0) | 0) & 255) << 8 | (((su * 256.0 + 79.0) | 0) & 255)];
        var mixS = s1 * 0.68 + s2 * 0.32;
        if (mixS <= 0.54) continue;
        var wisp = smoothstep(0.54, 0.84, mixS) * altEnv;

        var warm = clamp01(sunGlowU[x] * (0.55 + 0.45 * s1));
        dst32[pRow + x] = packRGBA(
          132.0 + 112.0 * warm,
          104.0 + 62.0 * warm,
          148.0 - 36.0 * warm,
          wisp * 168.0
        );
      }
    }
    ctx.putImageData(img, 0, 0);
    var tex = makeCanvasTexture(c, true, 1, 1, false);
    tex.wrapS = THREE.RepeatWrapping;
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
      var v18 = y * inv * 18.0;
      var pRow = y * size;
      var gRow = (y >> 1) << 8;
      for (var x = 0; x < size; x++) {
        var pIdx = pRow + x;
        var gIdx = gRow + (x >> 1);
        var n1 = fbm1[gIdx];
        var n2 = fbm2[gIdx];
        var stria = 0.5 + 0.5 * fastSin01(v18 + n1 * 2.4);
        var nAbs = Math.abs(n1 - 0.5);
        var vein = nAbs < 0.028 ? (1.0 - smoothstep(0.0, 0.028, nAbs)) : 0.0;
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
    grad.addColorStop(0.0, 'rgba(6, 4, 10, 0.86)');
    grad.addColorStop(0.42, 'rgba(10, 7, 14, 0.52)');
    grad.addColorStop(0.76, 'rgba(14, 10, 18, 0.16)');
    grad.addColorStop(1.0, 'rgba(14, 10, 18, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    var tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  function createLinearShelfAOTexture() {
    var c = makeCanvas(32, 128);
    var ctx = c.getContext('2d');
    var grad = ctx.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0.0, 'rgba(6, 3, 9, 0.80)');
    grad.addColorStop(0.42, 'rgba(8, 4, 12, 0.42)');
    grad.addColorStop(1.0, 'rgba(8, 4, 12, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 32, 128);
    return makeCanvasTexture(c, false, 1, 1, true);
  }

  function createCausticShadowTexture(size, causticRgbaCenter, causticRgbaMid) {
    size = size || 256;
    var c = makeCanvas(size, size);
    var ctx = c.getContext('2d');
    var half = size * 0.5;

    var shadowGrad = ctx.createRadialGradient(half, half, size * 0.04, half, half, half);
    shadowGrad.addColorStop(0.0, 'rgba(14, 8, 16, 0.24)');
    shadowGrad.addColorStop(0.34, 'rgba(8, 5, 12, 0.74)');
    shadowGrad.addColorStop(0.64, 'rgba(10, 7, 14, 0.44)');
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
    var tStart = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    var trig512 = buildSphereTrigTables(512);

    var orbSets = {
      red: createRubyBlownGlassOrbSet(512, trig512),
      blue: createLapisStoneOrbSet(512, trig512),
      yellow: createBurnishedGoldOrbSet(512, trig512),
      green: createEmeraldJadeOrbSet(512, trig512),
      purple: createAmethystGlassOrbSet(512, trig512)
    };

    var stoneFloor = createStoneFloorSet(1024);
    var agedOakPlanks = createAgedOakPlanksSet(2048);
    var crimsonWovenRunner = createCrimsonWovenRunnerSet(1024);
    var tuftedDamaskVelvet = createTuftedDamaskVelvetSet(512);
    var bookAndCeramic = createBookAndCeramicDetailSets(512);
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
    var mountainRock = createDistantMountainRockSet(512);
    var valleyMist = createValleyMistTexture(512, 256);
    var twilightCloudVeil = createTwilightCloudVeilTexture(1024, 512);
    var highCirrus = createHighCirrusTexture(1024, 512);
    var crystalStone = createPhilosopherCrystalSet(512);
    var parchmentAndWax = createParchmentAndWaxSet(512);

    var contactAO = createContactAOTexture(256);
    var shelfLinearAO = createLinearShelfAOTexture();
    var causticShadows = {
      red: createCausticShadowTexture(256, 'rgba(255, 72, 104, 0.72)', 'rgba(180, 20, 48, 0.30)'),
      purple: createCausticShadowTexture(256, 'rgba(198, 108, 255, 0.68)', 'rgba(116, 36, 196, 0.28)'),
      green: createCausticShadowTexture(256, 'rgba(92, 230, 158, 0.38)', 'rgba(32, 130, 82, 0.16)')
    };
    var starGlow = createSoftGlowSpriteTexture(128);

    // 初期化完了後にスクラッチハイトプールを解放してメモリを節約
    HEIGHT_POOL = {};

    var tEnd = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();

    return {
      generationTimeMs: +(tEnd - tStart).toFixed(2),
      orbSets: orbSets,
      agedOakPlanks: agedOakPlanks,
      crimsonWovenRunner: crimsonWovenRunner,
      tuftedDamaskVelvet: tuftedDamaskVelvet,
      tooledLeather: bookAndCeramic.tooledLeather,
      illuminatedPage: bookAndCeramic.illuminatedPage,
      majolicaGlaze: bookAndCeramic.majolicaGlaze,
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
      mountainRock: mountainRock,
      valleyMist: valleyMist,
      twilightCloudVeil: twilightCloudVeil,
      highCirrus: highCirrus,
      crystalStone: crystalStone,
      parchmentAndWax: parchmentAndWax,
      stoneFloor: stoneFloor,
      contactAO: contactAO,
      shelfLinearAO: shelfLinearAO,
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
