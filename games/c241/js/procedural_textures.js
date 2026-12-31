/**
 * procedural_textures.js
 * L1-Cache-Friendly Ultra-Fast Runtime Procedural PBR & IBL Texture Generators (Three.js r128)
 *
 * Strict constraints:
 * - Zero external image/HDR assets; 100% deterministic procedural synthesis.
 * - Zero text, numbers, or symbols anywhere (strict Wordless guarantee).
 * - L1-cache row-buffered bilinear FBM sampling, inlined 32-bit RGBA pixel packing,
 *   LUT inverse-sqrt tangent-space normalMap synthesis, and pattern caching
 *   keep total boot texture + PMREM synthesis well under 350ms.
 */
(function (root) {
  'use strict';

  var IS_LITTLE_ENDIAN = (function () {
    var b = new ArrayBuffer(4);
    new Uint32Array(b)[0] = 0x0A0B0C0D;
    return new Uint8Array(b)[0] === 0x0D;
  })();

  function packRGBA(r, g, b) {
    var cr = r < 0 ? 0 : (r > 255 ? 255 : (r | 0));
    var cg = g < 0 ? 0 : (g > 255 ? 255 : (g | 0));
    var cb = b < 0 ? 0 : (b > 255 ? 255 : (b | 0));
    return IS_LITTLE_ENDIAN
      ? ((0xFF000000 | (cb << 16) | (cg << 8) | cr) >>> 0)
      : (((cr << 24) | (cg << 16) | (cb << 8) | 0xFF) >>> 0);
  }

  function packGray(v) {
    var c = v < 0 ? 0 : (v > 255 ? 255 : (v | 0));
    return IS_LITTLE_ENDIAN
      ? ((0xFF000000 | (c << 16) | (c << 8) | c) >>> 0)
      : (((c << 24) | (c << 16) | (c << 8) | 0xFF) >>> 0);
  }

  var SIN_2048 = new Float32Array(2048);
  var SIN01_2048 = new Float32Array(2048);
  for (var si = 0; si < 2048; si++) {
    var sv = Math.sin((si / 2048.0) * Math.PI * 2.0);
    SIN_2048[si] = sv;
    SIN01_2048[si] = sv * 0.5 + 0.5;
  }

  var INV_NORM_2048 = new Float32Array(2049);
  for (var ni = 0; ni <= 2048; ni++) {
    INV_NORM_2048[ni] = 127.5 / Math.sqrt(1.0 + (ni / 128.0));
  }

  var GRAY32_CLAMP = new Uint32Array(512);
  for (var gi = 0; gi < 512; gi++) {
    var gv = gi - 128;
    GRAY32_CLAMP[gi] = packGray(gv);
  }
  var BYTE_CLAMP = new Uint8Array(512);
  for (var bi = 0; bi < 512; bi++) {
    var bv = bi - 128;
    BYTE_CLAMP[bi] = bv < 0 ? 0 : (bv > 255 ? 255 : bv);
  }

  function hash2(ix, iy, seed) {
    var h = Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295.0;
  }

  function valueNoisePeriodic(x, y, periodX, periodY, seed) {
    var xi = Math.floor(x);
    var yi = Math.floor(y);
    var xf = x - xi;
    var yf = y - yi;
    var u = xf * xf * (3.0 - 2.0 * xf);
    var v = yf * yf * (3.0 - 2.0 * yf);

    var x0 = ((xi % periodX) + periodX) % periodX;
    var x1 = (x0 + 1) % periodX;
    var y0 = ((yi % periodY) + periodY) % periodY;
    var y1 = (y0 + 1) % periodY;

    var n00 = hash2(x0, y0, seed);
    var n10 = hash2(x1, y0, seed);
    var n01 = hash2(x0, y1, seed);
    var n11 = hash2(x1, y1, seed);

    var nx0 = n00 + (n10 - n00) * u;
    var nx1 = n01 + (n11 - n01) * u;
    return nx0 + (nx1 - nx0) * v;
  }

  function fbmPeriodic(u, v, baseFreqX, baseFreqY, octaves, seed) {
    var sum = 0.0;
    var amp = 0.5;
    var norm = 0.0;
    var fx = baseFreqX;
    var fy = baseFreqY;
    for (var i = 0; i < octaves; i++) {
      sum += amp * valueNoisePeriodic(u * fx, v * fy, fx, fy, seed + i * 97);
      norm += amp;
      amp *= 0.5;
      fx *= 2;
      fy *= 2;
    }
    return sum / norm;
  }

  function createFastFbmSampler(gridW, gridH, baseFreqX, baseFreqY, octaves, seed, targetW) {
    var arr = new Float32Array(gridW * gridH);
    var invGW = 1.0 / gridW;
    var invGH = 1.0 / gridH;
    for (var y = 0; y < gridH; y++) {
      var v = y * invGH;
      var rowOff = y * gridW;
      for (var x = 0; x < gridW; x++) {
        arr[rowOff + x] = fbmPeriodic(x * invGW, v, baseFreqX, baseFreqY, octaves, seed);
      }
    }
    var maskW = gridW - 1;
    var maskH = gridH - 1;
    var rowSpan = new Float32Array(gridW + 1);
    var x0Arr = new Int32Array(targetW);
    var fxArr = new Float32Array(targetW);
    var scaleX = gridW / targetW;
    for (var ix = 0; ix < targetW; ix++) {
      var gx = ix * scaleX;
      var xi = gx | 0;
      x0Arr[ix] = xi & maskW;
      fxArr[ix] = gx - xi;
    }
    var outRow = new Float32Array(targetW);

    return {
      evalRow: function (y, targetH) {
        var gy = (y * gridH) / targetH;
        var yi = gy | 0;
        var fy = gy - yi;
        var r0 = (yi & maskH) * gridW;
        var r1 = ((yi + 1) & maskH) * gridW;
        for (var k = 0; k < gridW; k++) {
          var a = arr[r0 + k];
          rowSpan[k] = a + (arr[r1 + k] - a) * fy;
        }
        rowSpan[gridW] = rowSpan[0];
        for (var x2 = 0; x2 < targetW; x2++) {
          var i0 = x0Arr[x2];
          var b0 = rowSpan[i0];
          outRow[x2] = b0 + (rowSpan[i0 + 1] - b0) * fxArr[x2];
        }
        return outRow;
      }
    };
  }

  function createGrainLUT(size, seed) {
    var arr = new Float32Array(size * size);
    for (var y = 0; y < size; y++) {
      var off = y * size;
      for (var x = 0; x < size; x++) {
        arr[off + x] = hash2(x, y, seed);
      }
    }
    return arr;
  }

  var GRAIN_256_A = createGrainLUT(256, 4177);
  var GRAIN_256_B = createGrainLUT(256, 7919);

  function clamp01(v) {
    return v < 0.0 ? 0.0 : (v > 1.0 ? 1.0 : v);
  }

  function smoothstep(e0, e1, x) {
    var t = (x - e0) / (e1 - e0);
    return t <= 0.0 ? 0.0 : (t >= 1.0 ? 1.0 : t * t * (3.0 - 2.0 * t));
  }

  function hexToRgb(hex) {
    var c = typeof hex === 'number' ? hex : parseInt(String(hex).replace('#', ''), 16);
    return {
      r: (c >> 16) & 255,
      g: (c >> 8) & 255,
      b: c & 255
    };
  }

  function makeCanvasTex(canvas, isColor, repeatX, repeatY) {
    var tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    if (repeatX || repeatY) {
      tex.repeat.set(repeatX || 1, repeatY || 1);
    }
    if (isColor && THREE.sRGBEncoding) {
      tex.encoding = THREE.sRGBEncoding;
    }
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * Fast Tangent-Space Normal Map Builder from Height/Bump ImageData
   */
  function createNormalMapFromHeight(imBump, w, h, strength, repX, repY) {
    var cNorm = document.createElement('canvas');
    cNorm.width = w;
    cNorm.height = h;
    var ctxN = cNorm.getContext('2d');
    var poolKeyN = 'imN_' + w + '_' + h;
    var imN = scratchImagePool[poolKeyN] || (scratchImagePool[poolKeyN] = ctxN.createImageData(w, h));
    var src32 = new Uint32Array(imBump.data.buffer);
    var dst32 = new Uint32Array(imN.data.buffer);
    var scale = (strength !== undefined ? strength : 1.8) / 255.0;
    var scale2Lut = scale * scale * 128.0;

    if (IS_LITTLE_ENDIAN) {
      for (var y = 0; y < h; y++) {
        var ym1 = (y === 0 ? h - 1 : y - 1) * w;
        var y0 = y * w;
        var yp1 = (y === h - 1 ? 0 : y + 1) * w;

        for (var x = 0; x < w; x++) {
          var xm1 = x === 0 ? w - 1 : x - 1;
          var xp1 = x === w - 1 ? 0 : x + 1;

          var rawDX = (src32[y0 + xp1] & 0xFF) - (src32[y0 + xm1] & 0xFF);
          var rawDY = (src32[ym1 + x] & 0xFF) - (src32[yp1 + x] & 0xFF);
          var lutIdx = ((rawDX * rawDX + rawDY * rawDY) * scale2Lut) | 0;
          var invLen = INV_NORM_2048[lutIdx > 2048 ? 2048 : lutIdx];
          var k = scale * invLen;

          var r = (-rawDX * k + 127.5) | 0;
          var g = (-rawDY * k + 127.5) | 0;
          var b = (invLen + 127.5) | 0;
          dst32[y0 + x] = (0xFF000000 | (b << 16) | (g << 8) | r) >>> 0;
        }
      }
    } else {
      var src8 = imBump.data;
      for (var yb = 0; yb < h; yb++) {
        var ym1b = (yb === 0 ? h - 1 : yb - 1) * w;
        var y0b = yb * w;
        var yp1b = (yb === h - 1 ? 0 : yb + 1) * w;
        for (var xb = 0; xb < w; xb++) {
          var xm1b = xb === 0 ? w - 1 : xb - 1;
          var xp1b = xb === w - 1 ? 0 : xb + 1;
          var dXb = (src8[(y0b + xp1b) << 2] - src8[(y0b + xm1b) << 2]) * scale;
          var dYb = (src8[(ym1b + xb) << 2] - src8[(yp1b + xb) << 2]) * scale;
          var invB = 127.5 / Math.sqrt(dXb * dXb + dYb * dYb + 1.0);
          dst32[y0b + xb] = packRGBA(-dXb * invB + 127.5, -dYb * invB + 127.5, invB + 127.5);
        }
      }
    }

    ctxN.putImageData(imN, 0, 0);
    return makeCanvasTex(cNorm, false, repX, repY);
  }

  var scratchImagePool = {};

  function allocTriplet(w, h) {
    var cMap = document.createElement('canvas');
    var cBump = document.createElement('canvas');
    var cRough = document.createElement('canvas');
    cMap.width = cBump.width = cRough.width = w;
    cMap.height = cBump.height = cRough.height = h;
    var ctxM = cMap.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var pk = w + '_' + h;
    var imM = scratchImagePool['M_' + pk] || (scratchImagePool['M_' + pk] = ctxM.createImageData(w, h));
    var imB = scratchImagePool['B_' + pk] || (scratchImagePool['B_' + pk] = ctxB.createImageData(w, h));
    var imR = scratchImagePool['R_' + pk] || (scratchImagePool['R_' + pk] = ctxR.createImageData(w, h));
    return {
      w: w,
      h: h,
      cMap: cMap, cBump: cBump, cRough: cRough,
      ctxM: ctxM, ctxB: ctxB, ctxR: ctxR,
      imM: imM, imB: imB, imR: imR,
      u32M: new Uint32Array(imM.data.buffer),
      u32B: new Uint32Array(imB.data.buffer),
      u32R: new Uint32Array(imR.data.buffer)
    };
  }

  function commitQuad(t, repX, repY, normalStrength) {
    t.ctxM.putImageData(t.imM, 0, 0);
    t.ctxB.putImageData(t.imB, 0, 0);
    t.ctxR.putImageData(t.imR, 0, 0);
    return {
      map: makeCanvasTex(t.cMap, true, repX, repY),
      bumpMap: makeCanvasTex(t.cBump, false, repX, repY),
      normalMap: createNormalMapFromHeight(t.imB, t.w, t.h, normalStrength || 1.8, repX, repY),
      roughnessMap: makeCanvasTex(t.cRough, false, repX, repY)
    };
  }

  var patternCache = {};

  /**
   * Studio Atelier PMREM Environment Map (Section 6.2.2: Darkened lower floor-bounce hemisphere #140D09)
   */
  function createAtelierEnvEquirectTexture(w, h) {
    w = w || 512;
    h = h || 256;
    var canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext('2d');

    var baseGrad = ctx.createLinearGradient(0, 0, 0, h);
    baseGrad.addColorStop(0.00, '#C8DEF6');
    baseGrad.addColorStop(0.24, '#B2C3D2');
    baseGrad.addColorStop(0.46, '#908273');
    baseGrad.addColorStop(0.53, '#726356');
    baseGrad.addColorStop(0.70, '#281C14');
    baseGrad.addColorStop(1.00, '#140D09');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, w, h);

    // 3/4 Left-top studio modeling highlight lobe
    var keyGlow = ctx.createRadialGradient(w * 0.24, h * 0.26, w * 0.018, w * 0.24, h * 0.26, w * 0.22);
    keyGlow.addColorStop(0.00, 'rgba(255, 245, 228, 0.98)');
    keyGlow.addColorStop(0.36, 'rgba(255, 234, 208, 0.56)');
    keyGlow.addColorStop(1.00, 'rgba(255, 234, 208, 0.0)');
    ctx.fillStyle = keyGlow;
    ctx.fillRect(0, 0, w, h);

    // Back arched window daylight reflection lobe (gives crisp window reflections on glass, brass, shears & glaze)
    var winGlow = ctx.createRadialGradient(w * 0.68, h * 0.32, w * 0.015, w * 0.68, h * 0.32, w * 0.20);
    winGlow.addColorStop(0.00, 'rgba(255, 251, 242, 0.96)');
    winGlow.addColorStop(0.44, 'rgba(204, 228, 252, 0.64)');
    winGlow.addColorStop(1.00, 'rgba(204, 228, 252, 0.0)');
    ctx.fillStyle = winGlow;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = 'rgba(255, 250, 240, 0.78)';
    ctx.beginPath();
    ctx.arc(w * 0.68, h * 0.30, w * 0.044, Math.PI, 0, false);
    ctx.lineTo(w * 0.724, h * 0.42);
    ctx.lineTo(w * 0.636, h * 0.42);
    ctx.closePath();
    ctx.fill();

    var rimGlow = ctx.createRadialGradient(w * 0.86, h * 0.39, 4, w * 0.86, h * 0.39, w * 0.13);
    rimGlow.addColorStop(0.0, 'rgba(255, 206, 152, 0.42)');
    rimGlow.addColorStop(1.0, 'rgba(255, 206, 152, 0.0)');
    ctx.fillStyle = rimGlow;
    ctx.fillRect(0, 0, w, h);

    var tex = new THREE.CanvasTexture(canvas);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * Section 3.1: Authentic Venetian Troweled Lime Plaster (コテ仕上げ石灰漆喰)
   * Zero brown/red patches; clean warm ivory-parchment lime RGB(204,194,177) -> RGB(236,228,213),
   * fan-shaped trowel sweep ridges, micro sand aggregate pinholes, and burnished crest vs matte aggregate roughness.
   */
  function createAtelierPlasterBrickTextures(w, h) {
    w = w || 1024;
    h = h || 1024;
    var key = 'venetian_lime_plaster_' + w + '_' + h;
    if (patternCache[key]) return patternCache[key];

    var t = allocTriplet(w, h);
    var u32M = t.u32M, u32B = t.u32B, u32R = t.u32R;
    var bc = BYTE_CLAMP, gc = GRAY32_CLAMP;

    var macroSamp = createFastFbmSampler(64, 64, 3, 3, 3, 1301, w);
    var trowelSamp = createFastFbmSampler(128, 128, 7, 7, 4, 1319, w);

    var invW = 1.0 / w, invH = 1.0 / h;

    for (var y = 0; y < h; y++) {
      var v = y * invH;
      var v2 = v * 2.0;
      var v3 = v * 3.0;
      var gRow = (y & 255) << 8;
      var rowOff = y * w;

      var macroRow = macroSamp.evalRow(y, h);
      var trowelRow = trowelSamp.evalRow(y, h);

      for (var x = 0; x < w; x++) {
        var pIdx = rowOff + x;
        var macro = macroRow[x];
        var trowel = trowelRow[x];
        var xm = x & 255;
        var sandA = GRAIN_256_A[gRow | xm];
        var sandB = GRAIN_256_B[gRow | xm];
        var u = x * invW;

        var arcA = SIN01_2048[(((u * 3.0 + v2 + trowel * 1.15) * 2048.0) | 0) & 2047];
        var arcB = SIN01_2048[(((u * -2.0 + v3 + macro * 0.95 + 16.0) * 2048.0) | 0) & 2047];
        var bScaled = arcB * 0.85;
        var ridge = arcA > bScaled ? arcA : bScaled;
        var crest = smoothstep(0.42, 0.78, ridge);

        var limeTone = clamp01(crest * 0.54 + trowel * 0.28 + macro * 0.18 + (sandA - 0.5) * 0.045);
        var pinhole = sandB < 0.036 ? -1.0 : 0.0;
        var pinDark = pinhole * 6.0;

        // Warm ivory-parchment lime: RGB(204, 194, 177) .. RGB(236, 228, 213)
        var pR = 204.0 + 32.0 * limeTone + pinDark;
        var pG = 194.0 + 34.0 * limeTone + pinDark * 0.95;
        var pB = 177.0 + 36.0 * limeTone + pinDark * 0.90;

        var pHeight = 112.0 + crest * 86.0 + (trowel - 0.5) * 26.0 + (sandA - 0.5) * 13.0 + pinhole * 24.0;
        // Burnished smooth trowel crest ~186 (eff roughness ~0.73) vs exposed sand aggregate recess ~244 (eff roughness ~0.96)
        var pRough = 244.0 - crest * 58.0 + (0.5 - trowel) * 10.0 + (sandA - 0.5) * 7.0 - pinhole * 10.0;

        u32M[pIdx] = IS_LITTLE_ENDIAN
          ? ((0xFF000000 | (bc[(pB | 0) + 128] << 16) | (bc[(pG | 0) + 128] << 8) | bc[(pR | 0) + 128]) >>> 0)
          : packRGBA(pR, pG, pB);
        u32B[pIdx] = gc[(pHeight | 0) + 128];
        u32R[pIdx] = gc[(pRough | 0) + 128];
      }
    }
    var out = commitQuad(t, 1, 1, 1.65);
    patternCache[key] = out;
    return out;
  }

  /**
   * Section 3.2: Semi-Gloss Oil-Painted Wainscot Wood (highlights along chamfered panel stiles & rails)
   */
  function createWainscotWoodTextures(w, h, baseHex) {
    w = w || 512;
    h = h || 512;
    var rgb = hexToRgb(baseHex !== undefined ? baseHex : 0x2F3B37);
    var t = allocTriplet(w, h);
    var u32M = t.u32M, u32B = t.u32B, u32R = t.u32R;
    var bc = BYTE_CLAMP, gc = GRAY32_CLAMP;

    var poreSamp = createFastFbmSampler(64, 128, 24, 4, 3, 1451, w);
    var coatSamp = createFastFbmSampler(64, 64, 4, 4, 3, 1471, w);

    for (var y = 0; y < h; y++) {
      var gRow = (y & 255) << 8;
      var bRow = (y & 31) << 8;
      var rowOff = y * w;
      var poreRow = poreSamp.evalRow(y, h);
      var coatRow = coatSamp.evalRow(y, h);

      for (var x = 0; x < w; x++) {
        var pIdx = rowOff + x;
        var xm = x & 255;
        var brush = GRAIN_256_A[bRow | xm];
        var fine = GRAIN_256_B[gRow | xm];
        var woodPore = poreRow[x];
        var coat = coatRow[x];

        var shade = 0.90 + 0.13 * woodPore + 0.06 * (coat - 0.5) + 0.035 * (brush - 0.5);
        u32M[pIdx] = IS_LITTLE_ENDIAN
          ? ((0xFF000000 | (bc[((rgb.b * shade) | 0) + 128] << 16) | (bc[((rgb.g * shade) | 0) + 128] << 8) | bc[((rgb.r * shade) | 0) + 128]) >>> 0)
          : packRGBA(rgb.r * shade, rgb.g * shade, rgb.b * shade);
        u32B[pIdx] = gc[((124.0 + (woodPore - 0.5) * 44.0 + (brush - 0.5) * 16.0 + (fine - 0.5) * 8.0) | 0) + 128];
        // Leveled semi-gloss oil paint film (195..245 -> eff roughness ~0.40..0.48)
        u32R[pIdx] = gc[((196.0 + (1.0 - woodPore) * 38.0 + (1.0 - coat) * 14.0) | 0) + 128];
      }
    }
    return commitQuad(t, 1, 1, 1.15);
  }

  /**
   * Section 3.2: Smoked Oak Plank Floor (gleaming sunbeam reflection on waxed planks, matte 0.95+ plank grooves)
   */
  function createOakFloorTextures(w, h) {
    w = w || 1024;
    h = h || 1024;
    var t = allocTriplet(w, h);
    var u32M = t.u32M, u32B = t.u32B, u32R = t.u32R;
    var bc = BYTE_CLAMP, gc = GRAY32_CLAMP;
    var planksY = 6, planksX = 2;

    var grainSamp = createFastFbmSampler(128, 128, 4, 28, 3, 1511, w);
    var macroSamp = createFastFbmSampler(64, 64, 3, 12, 3, 1531, w);

    var pTones = new Float32Array(planksY * planksX);
    var pOffX = new Int32Array(planksY * planksX);
    var pOffY = new Int32Array(planksY * planksX);
    for (var r = 0; r < planksY; r++) {
      for (var c = 0; c < planksX; c++) {
        var idx = r * planksX + c;
        pTones[idx] = 0.84 + 0.32 * hash2(r, c, 41);
        pOffX[idx] = (hash2(r, c, 83) * w) | 0;
        pOffY[idx] = (hash2(r, c, 41) * 0.37 * h) | 0;
      }
    }

    var invW = 1.0 / w, invH = 1.0 / h;
    var maskW = w - 1;
    var gRow0 = new Float32Array(w);
    var gRow1 = new Float32Array(w);

    for (var y = 0; y < h; y++) {
      var v = y * invH;
      var rowScaled = v * planksY;
      var row = rowScaled | 0;
      var rowFrac = rowScaled - row;
      var stagger = (row & 1) * 0.5;
      var seamY = rowFrac < 0.5 ? rowFrac : 1.0 - rowFrac;
      var grooveY = seamY < 0.018 ? (seamY / 0.018) : 1.0;
      var rowCoord = (rowFrac - 0.5) * 3.6 + 10.0;
      var gRow = (y & 255) << 8;
      var rowOff = y * w;

      gRow0.set(grainSamp.evalRow((y + pOffY[row * 2]) % h, h));
      gRow1.set(grainSamp.evalRow((y + pOffY[row * 2 + 1]) % h, h));
      var macroRow = macroSamp.evalRow(y, h);

      for (var x = 0; x < w; x++) {
        var uStag = x * invW + stagger;
        if (uStag >= 1.0) uStag -= 1.0;
        var colScaled = uStag * 2.0;
        var col = colScaled | 0;
        var colFrac = colScaled - col;
        var seamX = colFrac < 0.5 ? colFrac : 1.0 - colFrac;
        var groove = seamX < 0.007 ? (seamX / 0.007 < grooveY ? seamX / 0.007 : grooveY) : grooveY;
        if (groove < 1.0) groove = groove * groove * (3.0 - 2.0 * groove);

        var pk = row * 2 + col;
        var gxIdx = (x + pOffX[pk]) & maskW;
        var n1 = col === 0 ? gRow0[gxIdx] : gRow1[gxIdx];
        var n2 = macroRow[x];
        var fine = GRAIN_256_A[gRow | ((x >> 1) & 255)];

        var streak = SIN01_2048[(((rowCoord + (n1 - 0.5) * 1.65 + (n2 - 0.5) * 0.55) * 2252.8) | 0) & 2047];
        var pore = fine < 0.14 ? -0.11 : (fine - 0.5) * 0.05;
        var shade = (0.82 + 0.23 * streak + 0.10 * (n2 - 0.5) + pore) * pTones[pk];
        var pIdx = rowOff + x;

        var fR = (22.0 + (124.0 * shade - 22.0) * groove) | 0;
        var fG = (14.0 + (87.0 * shade - 14.0) * groove) | 0;
        var fB = (9.0 + (57.0 * shade - 9.0) * groove) | 0;
        u32M[pIdx] = IS_LITTLE_ENDIAN
          ? ((0xFF000000 | (bc[fB + 128] << 16) | (bc[fG + 128] << 8) | bc[fR + 128]) >>> 0)
          : packRGBA(fR, fG, fB);
        u32B[pIdx] = gc[(((126.0 + streak * 44.0 + pore * 130.0) * groove) | 0) + 128];
        // Plank face 172..220 (polished oak sheen), seam groove & deep pores -> 255 (matte groove)
        var plankRough = 172.0 + (1.0 - streak) * 44.0 + (pore < -0.05 ? 32.0 : 0.0);
        var finalRough = plankRough * groove + 254.0 * (1.0 - groove);
        u32R[pIdx] = gc[(finalRough | 0) + 128];
      }
    }
    return commitQuad(t, 3, 3, 1.85);
  }

  /**
   * Section 3.2: Beeswax-Polished Solid Walnut Furniture Wood
   * Strong contrast between waxed grain crests (low roughness) and open vessel pores (high matte roughness)
   */
  function createStraightGrainWoodTextures(w, h, baseHex) {
    w = w || 1024;
    h = h || 1024;
    var rgb = hexToRgb(baseHex !== undefined ? baseHex : 0x6E472B);
    var cacheKey = 'beeswax_walnut_' + w + '_' + h;
    var base = patternCache[cacheKey];
    var bc = BYTE_CLAMP, gc = GRAY32_CLAMP;

    if (!base) {
      var shadeField = new Float32Array(w * h);
      var cBump = document.createElement('canvas');
      var cRough = document.createElement('canvas');
      cBump.width = cRough.width = w;
      cBump.height = cRough.height = h;
      var ctxB = cBump.getContext('2d');
      var ctxR = cRough.getContext('2d');
      var imB = ctxB.createImageData(w, h);
      var imR = ctxR.createImageData(w, h);
      var u32B = new Uint32Array(imB.data.buffer);
      var u32R = new Uint32Array(imR.data.buffer);

      var fiberSamp = createFastFbmSampler(64, 256, 6, 96, 3, 1607, w);
      var macroSamp = createFastFbmSampler(64, 64, 3, 12, 3, 1621, w);

      var boards = 4;
      var bToneArr = [0, 0, 0, 0], bOffX = [0, 0, 0, 0], bOffY = [0, 0, 0, 0];
      for (var b = 0; b < boards; b++) {
        bToneArr[b] = 0.93 + 0.14 * hash2(b, 7, 1637);
        var bo = hash2(b, 19, 1657);
        bOffX[b] = (bo * w) | 0;
        bOffY[b] = (bo * 0.5 * h) | 0;
      }

      var invH = 1.0 / h;
      var maskW = w - 1;

      for (var y = 0; y < h; y++) {
        var bScaled = (y * invH) * boards;
        var bIdx = bScaled | 0;
        var bFrac = bScaled - bIdx;
        var glueLine = smoothstep(0.0, 0.008, Math.min(bFrac, 1.0 - bFrac));
        var glueShade = 0.75 + 0.25 * glueLine;
        var glueBump = 0.74 + 0.26 * glueLine;
        var rowMult = bToneArr[bIdx] * (0.96 + 0.08 * Math.sin(bFrac * Math.PI)) * glueShade;
        var ox = bOffX[bIdx];
        var fRow = fiberSamp.evalRow((y + bOffY[bIdx]) % h, h);
        var mRow = macroSamp.evalRow(y, h);
        var gRow = (y & 255) << 8;
        var rowOff = y * w;

        for (var x = 0; x < w; x++) {
          var pIdx = rowOff + x;
          var fiber = fRow[(x + ox) & maskW];
          var macro = mRow[x];
          var poreSample = GRAIN_256_B[gRow | ((x >> 2) & 255)];
          var isPore = poreSample < 0.105 ? (poreSample * 9.523 - 1.0) * 0.20 : 0.0;

          shadeField[pIdx] = (0.82 + 0.26 * fiber + 0.08 * (macro - 0.5) + isPore) * rowMult;
          u32B[pIdx] = gc[(((128.0 + (fiber - 0.5) * 62.0 + isPore * 190.0) * glueBump) | 0) + 128];
          // High contrast: waxed grain ridge ~192 (0.42 * 0.75 = 0.32..0.36) vs open pore & glue seam 255
          var rVal = isPore < -0.02
            ? 254
            : ((188.0 + (1.0 - fiber) * 56.0 + (1.0 - glueLine) * 45.0) | 0);
          u32R[pIdx] = gc[(rVal < 180 ? 180 : (rVal > 255 ? 255 : rVal)) + 128];
        }
      }

      ctxB.putImageData(imB, 0, 0);
      ctxR.putImageData(imR, 0, 0);
      base = {
        shadeField: shadeField,
        bumpMap: makeCanvasTex(cBump, false, 1, 1),
        normalMap: createNormalMapFromHeight(imB, w, h, 1.65, 1, 1),
        roughnessMap: makeCanvasTex(cRough, false, 1, 1)
      };
      patternCache[cacheKey] = base;
    }

    var cMap = document.createElement('canvas');
    cMap.width = w;
    cMap.height = h;
    var ctxM = cMap.getContext('2d');
    var imM = ctxM.createImageData(w, h);
    var u32M = new Uint32Array(imM.data.buffer);
    var sf = base.shadeField;
    var total = w * h;
    var br = rgb.r, bg = rgb.g, bb = rgb.b;
    for (var i = 0; i < total; i++) {
      var sh = sf[i];
      u32M[i] = IS_LITTLE_ENDIAN
        ? ((0xFF000000 | (bc[((bb * sh) | 0) + 128] << 16) | (bc[((bg * sh) | 0) + 128] << 8) | bc[((br * sh) | 0) + 128]) >>> 0)
        : packRGBA(br * sh, bg * sh, bb * sh);
    }
    ctxM.putImageData(imM, 0, 0);

    return {
      map: makeCanvasTex(cMap, true, 1, 1),
      bumpMap: base.bumpMap,
      normalMap: base.normalMap,
      roughnessMap: base.roughnessMap
    };
  }

  /**
   * Section 3.2: Dedicated Mother-of-Pearl Shell / Natural Horn Button Texture (256x256)
   * Concentric micro lathe-turning rings + nacreous cloudy marble sheen (replaces wood-grain reuse!)
   */
  function createShellHornButtonTextures(w, h) {
    w = w || 256;
    h = h || 256;
    var cacheKey = 'shell_horn_btn_' + w + '_' + h;
    if (patternCache[cacheKey]) return patternCache[cacheKey];

    var t = allocTriplet(w, h);
    var u32M = t.u32M, u32B = t.u32B, u32R = t.u32R;
    var bc = BYTE_CLAMP, gc = GRAY32_CLAMP;

    var nacreSampA = createFastFbmSampler(64, 64, 4, 4, 3, 2503, w);
    var nacreSampB = createFastFbmSampler(64, 64, 9, 5, 3, 2521, w);
    var invW = 1.0 / w, invH = 1.0 / h;

    for (var y = 0; y < h; y++) {
      var dy = (y * invH - 0.5) * 2.0;
      var dy2 = dy * dy;
      var rowOff = y * w;
      var nRowA = nacreSampA.evalRow(y, h);
      var nRowB = nacreSampB.evalRow(y, h);
      var gRow = (y & 255) << 8;

      for (var x = 0; x < w; x++) {
        var pIdx = rowOff + x;
        var dx = (x * invW - 0.5) * 2.0;
        var rad = Math.sqrt(dx * dx + dy2);
        var ang = Math.atan2(dy, dx);

        var nA = nRowA[x];
        var nB = nRowB[x];
        var fine = GRAIN_256_A[gRow | (x & 255)];

        // Concentric micro lathe-turning rings + nacreous marble swirls
        var latheRing = SIN01_2048[(((rad * 26.0 + nA * 0.25) * 2048.0) | 0) & 2047];
        var nacreWave = SIN01_2048[(((nA * 1.35 + nB * 0.85 + Math.cos(ang * 2.0) * 0.14) * 2048.0) | 0) & 2047];

        // Subtle pearlescent warm-pink vs cool-aqua iridescence around bright neutral base (tints cleanly via instanceColor)
        var iridShift = (nacreWave - 0.5) * 15.0;
        var baseLum = 224.0 + nacreWave * 24.0 + (latheRing - 0.5) * 8.0 + (fine - 0.5) * 4.0;
        var fR = baseLum + iridShift * 0.75;
        var fG = baseLum + (0.5 - Math.abs(nacreWave - 0.5)) * 6.0;
        var fB = baseLum - iridShift * 0.65;

        u32M[pIdx] = IS_LITTLE_ENDIAN
          ? ((0xFF000000 | (bc[(fB | 0) + 128] << 16) | (bc[(fG | 0) + 128] << 8) | bc[(fR | 0) + 128]) >>> 0)
          : packRGBA(fR, fG, fB);
        u32B[pIdx] = gc[((122.0 + latheRing * 32.0 + nacreWave * 22.0 + (fine - 0.5) * 8.0) | 0) + 128];
        u32R[pIdx] = gc[((186.0 + (1.0 - nacreWave) * 48.0 + (1.0 - latheRing) * 18.0) | 0) + 128];
      }
    }

    var out = commitQuad(t, 1, 1, 1.15);
    patternCache[cacheKey] = out;
    return out;
  }

  function createFleeceFabricTextures(w, h, baseHex, repeatScale) {
    w = w || 1024;
    h = h || 1024;
    var rep = repeatScale !== undefined ? repeatScale : 3;
    var rgb = hexToRgb(baseHex !== undefined ? baseHex : 0xC8523B);
    var cacheKey = 'fleece_' + w + '_' + h + '_' + rep;
    var base = patternCache[cacheKey];
    var bc = BYTE_CLAMP, gc = GRAY32_CLAMP;

    if (!base) {
      var shadeField = new Float32Array(w * h);
      var melangeField = new Float32Array(w * h);
      var cBump = document.createElement('canvas');
      var cRough = document.createElement('canvas');
      cBump.width = cRough.width = w;
      cBump.height = cRough.height = h;
      var ctxB = cBump.getContext('2d');
      var ctxR = cRough.getContext('2d');
      var imB = ctxB.createImageData(w, h);
      var imR = ctxR.createImageData(w, h);
      var u32B = new Uint32Array(imB.data.buffer);
      var u32R = new Uint32Array(imR.data.buffer);

      var napSamp = createFastFbmSampler(64, 64, 4, 4, 3, 601, w);
      var yarnSamp = createFastFbmSampler(128, 128, 36, 72, 2, 619, w);
      var loops = 36.0;

      var colChevron = new Int32Array(w);
      var colBaseStitch = new Float32Array(w);
      var colValley = new Float32Array(w);
      for (var cx = 0; cx < w; cx++) {
        var colPhase = ((cx / w) * loops) % 1.0;
        colChevron[cx] = (Math.abs(colPhase - 0.5) * 0.92 * 2048.0) | 0;
        var wale = Math.sin(colPhase * Math.PI);
        var legSplit = Math.abs(Math.sin(colPhase * Math.PI * 2.0));
        colValley[cx] = 1.0 - 0.25 * Math.exp(-Math.pow((colPhase - 0.5) * 6.5, 2.0));
        colBaseStitch[cx] = 0.48 * wale + 0.16 * (0.5 + 0.5 * legSplit);
      }

      for (var y = 0; y < h; y++) {
        var vPhase = (((y / h) * loops * 2048.0) | 0);
        var gRow = (y & 255) << 8;
        var rowOff = y * w;
        var napRow = napSamp.evalRow(y, h);
        var yarnRow = yarnSamp.evalRow(y, h);

        for (var x = 0; x < w; x++) {
          var pIdx = rowOff + x;
          var loop = SIN01_2048[(vPhase + colChevron[x]) & 2047];
          var stitch = (colBaseStitch[x] + 0.36 * loop) * colValley[x];
          var nap = napRow[x];
          var yarn = yarnRow[x];
          var fiber = GRAIN_256_A[gRow | (x & 255)];

          shadeField[pIdx] = 0.84 + 0.18 * stitch + 0.11 * (nap - 0.5);
          melangeField[pIdx] = ((yarn - 0.5) * 0.72 + (fiber - 0.5) * 0.28) * 0.22;

          u32B[pIdx] = gc[((88.0 + stitch * 116.0 + (nap - 0.5) * 24.0 + (fiber - 0.5) * 20.0) | 0) + 128];
          u32R[pIdx] = gc[((224.0 + (1.0 - stitch) * 24.0 + (1.0 - nap) * 6.0) | 0) + 128];
        }
      }

      ctxB.putImageData(imB, 0, 0);
      ctxR.putImageData(imR, 0, 0);
      base = {
        shadeField: shadeField,
        melangeField: melangeField,
        bumpMap: makeCanvasTex(cBump, false, rep, rep),
        normalMap: createNormalMapFromHeight(imB, w, h, 1.85, rep, rep),
        roughnessMap: makeCanvasTex(cRough, false, rep, rep)
      };
      patternCache[cacheKey] = base;
    }

    var cMap = document.createElement('canvas');
    cMap.width = w;
    cMap.height = h;
    var ctxM = cMap.getContext('2d');
    var imM = ctxM.createImageData(w, h);
    var u32M = new Uint32Array(imM.data.buffer);
    var sf = base.shadeField;
    var mf = base.melangeField;
    var total = w * h;
    var br = rgb.r, bg = rgb.g, bb = rgb.b;

    for (var i = 0; i < total; i++) {
      var sh = sf[i];
      var mel = mf[i];
      var k = sh * (1.0 + mel * 0.85);
      var lift = mel > 0 ? mel * 42.0 : 0.0;
      var fr = (br * k + lift) | 0;
      var fg = (bg * k + lift) | 0;
      var fb = (bb * k + lift * 0.9) | 0;
      u32M[i] = IS_LITTLE_ENDIAN
        ? ((0xFF000000 | (bc[fb + 128] << 16) | (bc[fg + 128] << 8) | bc[fr + 128]) >>> 0)
        : packRGBA(fr, fg, fb);
    }
    ctxM.putImageData(imM, 0, 0);

    return {
      map: makeCanvasTex(cMap, true, rep, rep),
      bumpMap: base.bumpMap,
      normalMap: base.normalMap,
      roughnessMap: base.roughnessMap
    };
  }

  function createWaffleLiningTextures(w, h, baseHex, repeatScale) {
    w = w || 512;
    h = h || 512;
    var rep = repeatScale !== undefined ? repeatScale : 4;
    var rgb = hexToRgb(baseHex !== undefined ? baseHex : 0xE6C9A8);
    var cacheKey = 'waffle_' + w + '_' + h + '_' + rep;
    var base = patternCache[cacheKey];
    var bc = BYTE_CLAMP, gc = GRAY32_CLAMP;

    if (!base) {
      var shadeField = new Float32Array(w * h);
      var cBump = document.createElement('canvas');
      var cRough = document.createElement('canvas');
      cBump.width = cRough.width = w;
      cBump.height = cRough.height = h;
      var ctxB = cBump.getContext('2d');
      var ctxR = cRough.getContext('2d');
      var imB = ctxB.createImageData(w, h);
      var imR = ctxR.createImageData(w, h);
      var u32B = new Uint32Array(imB.data.buffer);
      var u32R = new Uint32Array(imR.data.buffer);

      var softSamp = createFastFbmSampler(64, 64, 6, 6, 2, 1709, w);
      var cells = 18.0;

      var dxP = new Float32Array(w);
      var dyP = new Float32Array(h);
      var twistX = new Int32Array(w);
      var twistY = new Int32Array(h);
      for (var ix = 0; ix < w; ix++) {
        var ux = ix / w;
        dxP[ix] = Math.pow(Math.abs(((ux * cells) % 1.0) - 0.5) * 2.0, 3.4);
        twistX[ix] = (ux * cells * 4.0 * 2048.0) | 0;
      }
      for (var iy = 0; iy < h; iy++) {
        var vy = iy / h;
        dyP[iy] = Math.pow(Math.abs(((vy * cells) % 1.0) - 0.5) * 2.0, 3.4);
        twistY[iy] = (vy * cells * 4.0 * 2048.0) | 0;
      }

      var ribLUT = new Float32Array(257);
      for (var rl = 0; rl <= 256; rl++) {
        var boxDist = Math.pow((rl / 256.0) * 2.0, 1.0 / 3.4);
        ribLUT[rl] = smoothstep(0.38, 0.90, boxDist > 1.0 ? 1.0 : boxDist);
      }

      for (var y = 0; y < h; y++) {
        var dyp = dyP[y];
        var ty = twistY[y];
        var gRow = (y & 255) << 8;
        var rowOff = y * w;
        var softRow = softSamp.evalRow(y, h);

        for (var x = 0; x < w; x++) {
          var pIdx = rowOff + x;
          var lIdx = ((dyp + dxP[x]) * 128.0) | 0;
          var ribProfile = ribLUT[lIdx > 256 ? 256 : lIdx];
          var yarnTwist = SIN01_2048[(twistX[x] + ty) & 2047];
          var fuzz = GRAIN_256_A[gRow | (x & 255)];

          shadeField[pIdx] = 0.72 + 0.32 * ribProfile + 0.05 * yarnTwist * ribProfile + 0.05 * (softRow[x] - 0.5);
          u32B[pIdx] = gc[((44.0 + ribProfile * 176.0 + yarnTwist * 20.0 + (fuzz - 0.5) * 12.0) | 0) + 128];
          u32R[pIdx] = gc[((228.0 + (1.0 - ribProfile) * 22.0) | 0) + 128];
        }
      }

      ctxB.putImageData(imB, 0, 0);
      ctxR.putImageData(imR, 0, 0);
      base = {
        shadeField: shadeField,
        bumpMap: makeCanvasTex(cBump, false, rep, rep),
        normalMap: createNormalMapFromHeight(imB, w, h, 2.65, rep, rep),
        roughnessMap: makeCanvasTex(cRough, false, rep, rep)
      };
      patternCache[cacheKey] = base;
    }

    var cMap = document.createElement('canvas');
    cMap.width = w;
    cMap.height = h;
    var ctxM = cMap.getContext('2d');
    var imM = ctxM.createImageData(w, h);
    var u32M = new Uint32Array(imM.data.buffer);
    var sf = base.shadeField;
    var total = w * h;
    var br = rgb.r, bg = rgb.g, bb = rgb.b;

    for (var i = 0; i < total; i++) {
      var sh = sf[i];
      u32M[i] = IS_LITTLE_ENDIAN
        ? ((0xFF000000 | (bc[((bb * sh) | 0) + 128] << 16) | (bc[((bg * sh) | 0) + 128] << 8) | bc[((br * sh) | 0) + 128]) >>> 0)
        : packRGBA(br * sh, bg * sh, bb * sh);
    }
    ctxM.putImageData(imM, 0, 0);

    return {
      map: makeCanvasTex(cMap, true, rep, rep),
      bumpMap: base.bumpMap,
      normalMap: base.normalMap,
      roughnessMap: base.roughnessMap
    };
  }

  function createRibKnitTextures(w, h, baseHex, repeatX, repeatY) {
    w = w || 512;
    h = h || 512;
    var repX = repeatX || 4;
    var repY = repeatY || 2;
    var rgb = hexToRgb(baseHex !== undefined ? baseHex : 0xA43D29);
    var cacheKey = 'rib_' + w + '_' + h;
    var base = patternCache[cacheKey];
    var bc = BYTE_CLAMP, gc = GRAY32_CLAMP;

    if (!base) {
      var shadeField = new Float32Array(w * h);
      var cBump = document.createElement('canvas');
      var cRough = document.createElement('canvas');
      cBump.width = cRough.width = w;
      cBump.height = cRough.height = h;
      var ctxB = cBump.getContext('2d');
      var ctxR = cRough.getContext('2d');
      var imB = ctxB.createImageData(w, h);
      var imR = ctxR.createImageData(w, h);
      var u32B = new Uint32Array(imB.data.buffer);
      var u32R = new Uint32Array(imR.data.buffer);

      var weaveSamp = createFastFbmSampler(64, 64, 6, 6, 2, 709, w);
      var wales = 32.0;

      var colRibCrown = new Float32Array(w);
      var colRibRaw = new Float32Array(w);
      var colChev = new Int32Array(w);
      for (var ix = 0; ix < w; ix++) {
        var phase = ((ix / w) * wales) % 1.0;
        var rib = smoothstep(0.14, 0.86, Math.sin(phase * Math.PI * 2.0) * 0.5 + 0.5);
        var subCrown = 1.0 - 0.14 * Math.exp(-Math.pow((phase - 0.25) * 9.0, 2.0));
        colRibRaw[ix] = rib;
        colRibCrown[ix] = rib * subCrown;
        colChev[ix] = (Math.abs(((phase * 2.0) % 1.0) - 0.5) * 0.7 * 2048.0) | 0;
      }

      for (var y = 0; y < h; y++) {
        var vPhase = (((y / h) * 72.0 * 2048.0) | 0);
        var gRow = (y & 255) << 8;
        var rowOff = y * w;
        var weaveRow = weaveSamp.evalRow(y, h);

        for (var x = 0; x < w; x++) {
          var pIdx = rowOff + x;
          var rc = colRibCrown[x];
          var crossLoop = SIN01_2048[(vPhase + colChev[x]) & 2047];
          var fuzz = GRAIN_256_B[gRow | (x & 255)];

          shadeField[pIdx] = (0.58 + 0.46 * rc) * (0.95 + 0.08 * crossLoop) + 0.04 * (weaveRow[x] - 0.5);
          u32B[pIdx] = gc[((38.0 + rc * 166.0 + crossLoop * 36.0 + (fuzz - 0.5) * 12.0) | 0) + 128];
          u32R[pIdx] = gc[((218.0 + (1.0 - colRibRaw[x]) * 32.0) | 0) + 128];
        }
      }

      ctxB.putImageData(imB, 0, 0);
      ctxR.putImageData(imR, 0, 0);
      base = {
        shadeField: shadeField,
        cBump: cBump,
        cRough: cRough,
        imB: imB,
        normByRep: {}
      };
      patternCache[cacheKey] = base;
    }

    var repKey = repX + '_' + repY;
    var maps = base.normByRep[repKey];
    if (!maps) {
      maps = {
        bumpMap: makeCanvasTex(base.cBump, false, repX, repY),
        normalMap: createNormalMapFromHeight(base.imB, w, h, 2.55, repX, repY),
        roughnessMap: makeCanvasTex(base.cRough, false, repX, repY)
      };
      base.normByRep[repKey] = maps;
    }

    var cMap = document.createElement('canvas');
    cMap.width = w;
    cMap.height = h;
    var ctxM = cMap.getContext('2d');
    var imM = ctxM.createImageData(w, h);
    var u32M = new Uint32Array(imM.data.buffer);
    var sf = base.shadeField;
    var total = w * h;
    var br = rgb.r, bg = rgb.g, bb = rgb.b;

    for (var i = 0; i < total; i++) {
      var sh = sf[i];
      u32M[i] = IS_LITTLE_ENDIAN
        ? ((0xFF000000 | (bc[((bb * sh) | 0) + 128] << 16) | (bc[((bg * sh) | 0) + 128] << 8) | bc[((br * sh) | 0) + 128]) >>> 0)
        : packRGBA(br * sh, bg * sh, bb * sh);
    }
    ctxM.putImageData(imM, 0, 0);

    return {
      map: makeCanvasTex(cMap, true, repX, repY),
      bumpMap: maps.bumpMap,
      normalMap: maps.normalMap,
      roughnessMap: maps.roughnessMap
    };
  }

  function createWovenRugTextures(w, h) {
    w = w || 1024;
    h = h || 1024;
    var t = allocTriplet(w, h);
    var u32M = t.u32M, u32B = t.u32B, u32R = t.u32R;
    var bc = BYTE_CLAMP, gc = GRAY32_CLAMP;

    var woolSamp = createFastFbmSampler(64, 64, 5, 5, 3, 1811, w);
    var indR = 0x2C, indG = 0x3A, indB = 0x4A;
    var oatR = 0xC9, oatG = 0xBF, oatB = 0xA9;
    var yarns = 92.0;

    var xDx2 = new Float32Array(w);
    var xCellU = new Int32Array(w);
    var xProfU = new Float32Array(w);
    var xShiftV = new Float32Array(w);
    for (var ix = 0; ix < w; ix++) {
      var u = ix / w;
      var dx = (u - 0.5) * 2.0;
      xDx2[ix] = dx * dx;
      var bandScaled = u * 20.0;
      var band = bandScaled | 0;
      var bandFrac = bandScaled - band;
      xShiftV[ix] = ((band & 1) === 0 ? 1.0 : -1.0) * bandFrac * 4.0;
      var wu = u * yarns;
      var cu = wu | 0;
      xCellU[ix] = cu;
      xProfU[ix] = SIN_2048[(((wu - cu) * 1024.0) | 0) & 2047];
    }

    for (var y = 0; y < h; y++) {
      var v = y / h;
      var dy = (v - 0.5) * 2.0;
      var dy2 = dy * dy;
      var vYarns = v * yarns + 16.0;
      var gRow = (y & 255) << 8;
      var rowOff = y * w;
      var woolRow = woolSamp.evalRow(y, h);

      for (var x = 0; x < w; x++) {
        var pIdx = rowOff + x;
        var rad2 = xDx2[x] + dy2;
        var wv = vYarns + xShiftV[x];
        var cv = wv | 0;
        var fv = wv - cv;
        var profU = xProfU[x];
        var profV = SIN_2048[((fv * 1024.0) | 0) & 2047];

        var warpOver = (((xCellU[x] + cv) & 3) < 2);
        var yarnCrown = warpOver ? (profU * (0.72 + 0.28 * profV)) : (profV * (0.72 + 0.28 * profU));

        var useOatmeal = warpOver;
        if (rad2 > 0.6806 && rad2 < 0.7656) useOatmeal = true;
        else if (rad2 >= 0.7656 && rad2 < 0.8372) useOatmeal = false;

        var fuzz = GRAIN_256_A[gRow | (x & 255)];
        var shade = (0.68 + 0.36 * yarnCrown) * (0.93 + 0.14 * woolRow[x]) + (fuzz - 0.5) * 0.05;
        var cr = ((useOatmeal ? oatR : indR) * shade) | 0;
        var cg = ((useOatmeal ? oatG : indG) * shade) | 0;
        var cb = ((useOatmeal ? oatB : indB) * shade) | 0;

        u32M[pIdx] = IS_LITTLE_ENDIAN
          ? ((0xFF000000 | (bc[cb + 128] << 16) | (bc[cg + 128] << 8) | bc[cr + 128]) >>> 0)
          : packRGBA(cr, cg, cb);
        u32B[pIdx] = gc[((48.0 + yarnCrown * 168.0 + (fuzz - 0.5) * 20.0) | 0) + 128];
        u32R[pIdx] = gc[((232.0 + (1.0 - yarnCrown) * 19.0) | 0) + 128];
      }
    }
    return commitQuad(t, 1, 1, 2.2);
  }

  function createBraidedCordTextures(w, h, baseHex) {
    w = w || 512;
    h = h || 512;
    var rgb = hexToRgb(baseHex !== undefined ? baseHex : 0xF4E8D4);
    var t = allocTriplet(w, h);
    var u32M = t.u32M, u32B = t.u32B, u32R = t.u32R;
    var bc = BYTE_CLAMP, gc = GRAY32_CLAMP;
    var invW = 1.0 / w, invH = 1.0 / h;

    for (var y = 0; y < h; y++) {
      var v20 = (y * invH) * 20.0;
      var gRow = (y & 255) << 8;
      var rowOff = y * w;
      for (var x = 0; x < w; x++) {
        var pIdx = rowOff + x;
        var u8 = (x * invW) * 8.0;
        var p1 = u8 + v20 + 32.0;
        var p2 = u8 - v20 + 32.0;

        var d1 = SIN01_2048[((p1 * 2048.0) | 0) & 2047];
        var d2 = SIN01_2048[((p2 * 2048.0) | 0) & 2047];
        var s1 = SIN_2048[((p1 * 1024.0) | 0) & 2047];
        var s2 = SIN_2048[((p2 * 1024.0) | 0) & 2047];
        var firstOver = (s1 * s2) >= 0;
        var rawBraid = firstOver ? (d1 * 0.78 + d2 * 0.22) : (d2 * 0.78 + d1 * 0.22);
        var braid = smoothstep(0.08, 0.94, rawBraid);
        var ply = SIN01_2048[(((firstOver ? p2 : p1) * 5.0 * 2048.0) | 0) & 2047];
        var fiber = GRAIN_256_A[gRow | (x & 255)];

        var shade = 0.58 + 0.47 * braid + 0.05 * (ply - 0.5) * braid + 0.04 * (fiber - 0.5);
        u32M[pIdx] = IS_LITTLE_ENDIAN
          ? ((0xFF000000 | (bc[((rgb.b * shade) | 0) + 128] << 16) | (bc[((rgb.g * shade) | 0) + 128] << 8) | bc[((rgb.r * shade) | 0) + 128]) >>> 0)
          : packRGBA(rgb.r * shade, rgb.g * shade, rgb.b * shade);
        u32B[pIdx] = gc[((36.0 + braid * 188.0 + ply * 16.0 + (fiber - 0.5) * 14.0) | 0) + 128];
        u32R[pIdx] = gc[((198.0 + (1.0 - braid) * 46.0) | 0) + 128];
      }
    }
    return commitQuad(t, 1, 6, 2.75);
  }

  /**
   * Section 3.2: Brushed Metal & Forged Dark Iron Textures
   * - Low rBase (steel/brass): crisp anisotropic hairline satin streaks.
   * - High rBase >= 105 (dark forged iron): subtle forged hammertone micro-dimples + dull oxide sheen.
   */
  function createBrushedMetalTextures(w, h, baseHex, roughnessBase) {
    w = w || 512;
    h = h || 512;
    var rgb = hexToRgb(baseHex !== undefined ? baseHex : 0xD8A95B);
    var rBase = roughnessBase !== undefined ? roughnessBase : 68;
    var isForgedIron = rBase >= 105;
    var cacheKey = (isForgedIron ? 'forged_iron_' : 'satin_metal_') + w + '_' + h;
    var base = patternCache[cacheKey];
    var bc = BYTE_CLAMP, gc = GRAY32_CLAMP;

    if (!base) {
      var streakField = new Float32Array(w * h);
      var patinaField = new Float32Array(w * h);
      var cBump = document.createElement('canvas');
      cBump.width = w;
      cBump.height = h;
      var ctxB = cBump.getContext('2d');
      var imB = ctxB.createImageData(w, h);
      var u32B = new Uint32Array(imB.data.buffer);

      if (isForgedIron) {
        var hamSampA = createFastFbmSampler(64, 64, 16, 16, 3, 937, w);
        var hamSampB = createFastFbmSampler(64, 64, 6, 6, 3, 953, w);
        for (var yi = 0; yi < h; yi++) {
          var rowOffI = yi * w;
          var hRowA = hamSampA.evalRow(yi, h);
          var hRowB = hamSampB.evalRow(yi, h);
          var gRowI = (yi & 255) << 8;
          for (var xi = 0; xi < w; xi++) {
            var pI = rowOffI + xi;
            var dimple = Math.abs(hRowA[xi] - 0.5) * 2.0;
            var hammer = smoothstep(0.08, 0.85, dimple);
            var patI = hRowB[xi];
            var microI = GRAIN_256_B[gRowI | (xi & 255)];
            streakField[pI] = hammer;
            patinaField[pI] = patI;
            u32B[pI] = gc[((92.0 + hammer * 84.0 + (patI - 0.5) * 26.0 + (microI - 0.5) * 14.0) | 0) + 128];
          }
        }
      } else {
        var patSamp = createFastFbmSampler(64, 64, 5, 5, 3, 929, w);
        var aniSamp = createFastFbmSampler(16, 256, 6, 192, 2, 919, w);
        for (var y = 0; y < h; y++) {
          var brushBand = GRAIN_256_A[(y & 255) << 8] * 0.42;
          var fineLine = SIN01_2048[(((y / h) * 180.0 * 2048.0) | 0) & 2047] * 0.16;
          var rowOff = y * w;
          var pRow = patSamp.evalRow(y, h);
          var aRow = aniSamp.evalRow(y, h);
          for (var x = 0; x < w; x++) {
            var pIdx = rowOff + x;
            var pat = pRow[x];
            var strk = brushBand + fineLine + aRow[x] * 0.48;
            streakField[pIdx] = strk;
            patinaField[pIdx] = pat;
            u32B[pIdx] = gc[((104.0 + strk * 72.0 + (pat - 0.5) * 16.0) | 0) + 128];
          }
        }
      }
      ctxB.putImageData(imB, 0, 0);
      base = {
        streakField: streakField,
        patinaField: patinaField,
        bumpMap: makeCanvasTex(cBump, false, 2, 2),
        normalMap: createNormalMapFromHeight(imB, w, h, isForgedIron ? 1.55 : 1.25, 2, 2)
      };
      patternCache[cacheKey] = base;
    }

    var cMap = document.createElement('canvas');
    var cRough = document.createElement('canvas');
    cMap.width = cRough.width = w;
    cMap.height = cRough.height = h;
    var ctxM = cMap.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imM = ctxM.createImageData(w, h);
    var imR = ctxR.createImageData(w, h);
    var u32M = new Uint32Array(imM.data.buffer);
    var u32R = new Uint32Array(imR.data.buffer);
    var sf = base.streakField, pf = base.patinaField;
    var total = w * h;
    var br = rgb.r, bg = rgb.g, bb = rgb.b;

    for (var i = 0; i < total; i++) {
      var strk2 = sf[i], pat2 = pf[i];
      var shade = 0.85 + 0.20 * strk2 + 0.10 * (pat2 - 0.5);
      u32M[i] = IS_LITTLE_ENDIAN
        ? ((0xFF000000 | (bc[((bb * shade) | 0) + 128] << 16) | (bc[((bg * shade) | 0) + 128] << 8) | bc[((br * shade) | 0) + 128]) >>> 0)
        : packRGBA(br * shade, bg * shade, bb * shade);
      u32R[i] = gc[((rBase + (1.0 - strk2) * 44.0 + pat2 * 24.0) | 0) + 128];
    }
    ctxM.putImageData(imM, 0, 0);
    ctxR.putImageData(imR, 0, 0);

    return {
      map: makeCanvasTex(cMap, true, 2, 2),
      bumpMap: base.bumpMap,
      normalMap: base.normalMap,
      roughnessMap: makeCanvasTex(cRough, false, 2, 2)
    };
  }

  /**
   * Section 3.2: Wet-Glazed Celadon Ceramic Texture with Subtle Glaze Crazing (貫入微細凹凸)
   */
  function createCeramicTextures(w, h, baseHex) {
    w = w || 512;
    h = h || 512;
    var rgb = hexToRgb(baseHex !== undefined ? baseHex : 0x3B6E72);
    var t = allocTriplet(w, h);
    var u32M = t.u32M, u32B = t.u32B, u32R = t.u32R;
    var bc = BYTE_CLAMP, gc = GRAY32_CLAMP;
    var glazeSamp = createFastFbmSampler(64, 64, 6, 6, 3, 1013, w);
    var crazeSamp = createFastFbmSampler(128, 128, 14, 14, 2, 1031, w);

    for (var y = 0; y < h; y++) {
      var v = y / h;
      var wheelBand = Math.sin(v * 24.0 * Math.PI) * 0.5 + 0.5;
      var rimDrip = smoothstep(0.72, 1.0, v) * 0.14;
      var gRow = ((y >> 1) & 255) << 8;
      var rowOff = y * w;
      var gRowVals = glazeSamp.evalRow(y, h);
      var cRowVals = crazeSamp.evalRow(y, h);

      for (var x = 0; x < w; x++) {
        var pIdx = rowOff + x;
        var glaze = gRowVals[x];
        // Fine glaze crazing crackle where craze FBM crosses 0.50 contour
        var cDist = Math.abs(cRowVals[x] - 0.50);
        var crazeLine = cDist < 0.014 ? (1.0 - cDist / 0.014) : 0.0;
        var speckle = GRAIN_256_B[gRow | ((x >> 1) & 255)] > 0.975 ? -0.16 : 0.0;
        var shade = 0.80 + 0.21 * glaze + 0.07 * wheelBand + rimDrip + speckle - crazeLine * 0.09;
        var fr = (rgb.r * shade + wheelBand * 8.0) | 0;
        var fg = (rgb.g * shade + wheelBand * 10.0) | 0;
        var fb = (rgb.b * shade + wheelBand * 8.0) | 0;

        u32M[pIdx] = IS_LITTLE_ENDIAN
          ? ((0xFF000000 | (bc[fb + 128] << 16) | (bc[fg + 128] << 8) | bc[fr + 128]) >>> 0)
          : packRGBA(fr, fg, fb);
        u32B[pIdx] = gc[((122.0 + wheelBand * 42.0 + glaze * 34.0 - crazeLine * 32.0 + speckle * 40.0) | 0) + 128];
        u32R[pIdx] = gc[((168.0 + (1.0 - glaze) * 44.0 + crazeLine * 65.0 + (speckle < 0 ? 45.0 : 0.0)) | 0) + 128];
      }
    }
    return commitQuad(t, 1, 1, 1.35);
  }

  /**
   * Section 3.2: Ficus Leaf PBR + High-Contrast Silhouette Vein Translucency Map
   * Veins drop to 0.14 (crisp silhouette occlusion), mesophyll lamina rises to 0.94!
   */
  function createBotanicalLeafTextures(w, h) {
    w = w || 512;
    h = h || 512;
    var t = allocTriplet(w, h);
    var u32M = t.u32M, u32B = t.u32B, u32R = t.u32R;
    var bc = BYTE_CLAMP, gc = GRAY32_CLAMP;

    var cTrans = document.createElement('canvas');
    cTrans.width = w;
    cTrans.height = h;
    var ctxT = cTrans.getContext('2d');
    var imT = ctxT.createImageData(w, h);
    var u32T = new Uint32Array(imT.data.buffer);

    var cellSamp = createFastFbmSampler(64, 64, 12, 12, 2, 1103, w);
    var deepG = hexToRgb(0x234F2C);
    var marginG = hexToRgb(0x3E7A3C);
    var veinG = hexToRgb(0x5E984B);

    var xLat = new Float32Array(w);
    var xArchOff = new Float32Array(w);
    var xLatFade = new Float32Array(w);
    for (var ix = 0; ix < w; ix++) {
      var lat = Math.abs((ix / w) - 0.5) * 2.0;
      xLat[ix] = lat;
      xArchOff[ix] = 0.16 * Math.pow(lat, 1.35) + 0.04 * lat;
      xLatFade[ix] = smoothstep(0.02, 0.12, lat) * (1.0 - smoothstep(0.78, 0.98, lat));
    }

    var GAUSS_256 = new Float32Array(257);
    for (var gi = 0; gi <= 256; gi++) {
      var gz = (gi / 256.0) * 4.0;
      GAUSS_256[gi] = Math.exp(-gz * gz);
    }

    for (var y = 0; y < h; y++) {
      var v = 1.0 - (y / h);
      var invMidW = 64.0 / (0.050 * (1.0 - 0.68 * v) + 0.008);
      var rowOff = y * w;
      var cellRow = cellSamp.evalRow(y, h);

      for (var x = 0; x < w; x++) {
        var pIdx = rowOff + x;
        var lat2 = xLat[x];
        var mIdx = (lat2 * invMidW) | 0;
        var midrib = mIdx >= 256 ? 0.0 : GAUSS_256[mIdx];

        var pairCoord = (v - xArchOff[x]) * 8.4;
        var pairIdx = Math.floor(pairCoord);
        var pairDist = Math.abs(pairCoord - pairIdx - 0.5);
        var lIdx = (pairDist * (64.0 / 0.082)) | 0;
        var latGauss = lIdx >= 256 ? 0.0 : GAUSS_256[lIdx];
        var inSpan = (pairIdx >= 0 && pairIdx < 8) ? 0.88 : 0.30;
        var lateral = latGauss * xLatFade[x] * inSpan;

        var vein = midrib > lateral ? midrib : lateral;
        var cell = cellRow[x];

        var edgeMix = clamp01(lat2 * 0.58 + v * 0.28 + (cell - 0.5) * 0.22);
        var baseR = deepG.r + (marginG.r - deepG.r) * edgeMix;
        var baseG = deepG.g + (marginG.g - deepG.g) * edgeMix;
        var baseB = deepG.b + (marginG.b - deepG.b) * edgeMix;
        var vm = vein * 0.88;

        var fr = (baseR + (veinG.r - baseR) * vm) | 0;
        var fg = (baseG + (veinG.g - baseG) * vm) | 0;
        var fb = (baseB + (veinG.b - baseB) * vm) | 0;

        // Vein silhouette drops to 0.14; backlit lamina rises to 0.94
        var veinMask = clamp01(vein * 1.12);
        var transVal = clamp01((0.94 * (1.0 - veinMask) + 0.14 * veinMask) * (0.95 + 0.06 * edgeMix));

        u32M[pIdx] = IS_LITTLE_ENDIAN
          ? ((0xFF000000 | (bc[fb + 128] << 16) | (bc[fg + 128] << 8) | bc[fr + 128]) >>> 0)
          : packRGBA(fr, fg, fb);
        u32B[pIdx] = gc[((92.0 + vein * 138.0 + cell * 22.0) | 0) + 128];
        u32R[pIdx] = gc[((80.0 + (1.0 - cell) * 28.0 + vein * 22.0) | 0) + 128];
        u32T[pIdx] = gc[((transVal * 255.0) | 0) + 128];
      }
    }

    ctxT.putImageData(imT, 0, 0);
    var quad = commitQuad(t, 1, 1, 1.95);
    quad.translucencyMap = makeCanvasTex(cTrans, false, 1, 1);
    return quad;
  }

  function createPottingSoilTextures(w, h) {
    w = w || 512;
    h = h || 512;
    var key = 'soil_' + w + '_' + h;
    if (patternCache[key]) return patternCache[key];

    var t = allocTriplet(w, h);
    var u32M = t.u32M, u32B = t.u32B, u32R = t.u32R;
    var bc = BYTE_CLAMP, gc = GRAY32_CLAMP;
    var clodSamp = createFastFbmSampler(64, 64, 14, 14, 3, 1901, w);
    var crumbSamp = createFastFbmSampler(128, 128, 36, 36, 2, 1913, w);
    var peat = hexToRgb(0x261B14);
    var akadama = hexToRgb(0x5B3D28);

    for (var y = 0; y < h; y++) {
      var gRow4 = ((y >> 2) & 255) << 8;
      var gRow1 = (y & 255) << 8;
      var rowOff = y * w;
      var clodRow = clodSamp.evalRow(y, h);
      var crumbRow = crumbSamp.evalRow(y, h);

      for (var x = 0; x < w; x++) {
        var pIdx = rowOff + x;
        var clod = clodRow[x];
        var crumb = crumbRow[x];
        var gran = GRAIN_256_B[gRow4 | ((x >> 2) & 255)];
        var fine = GRAIN_256_A[gRow1 | (x & 255)];

        var shade = 0.62 + 0.62 * crumb * clod + (fine - 0.5) * 0.14;
        var r, g, b, hVal;
        if (gran > 0.968 && crumb > 0.52) {
          var pf = 0.82 + 0.2 * fine;
          r = 168.0 * pf; g = 158.0 * pf; b = 144.0 * pf;
          hVal = 215.0 + fine * 35.0;
        } else if (gran > 0.78 && clod > 0.44) {
          r = akadama.r * shade; g = akadama.g * shade; b = akadama.b * shade;
          hVal = 155.0 + crumb * 75.0;
        } else {
          r = peat.r * shade; g = peat.g * shade; b = peat.b * shade;
          hVal = 55.0 + clod * 95.0 + crumb * 55.0 + fine * 20.0;
        }
        u32M[pIdx] = IS_LITTLE_ENDIAN
          ? ((0xFF000000 | (bc[(b | 0) + 128] << 16) | (bc[(g | 0) + 128] << 8) | bc[(r | 0) + 128]) >>> 0)
          : packRGBA(r, g, b);
        u32B[pIdx] = gc[(hVal | 0) + 128];
        u32R[pIdx] = gc[((236.0 + (1.0 - clod) * 18.0) | 0) + 128];
      }
    }
    var out = commitQuad(t, 1, 1, 2.4);
    patternCache[key] = out;
    return out;
  }

  function createTreeBarkTextures(w, h) {
    w = w || 256;
    h = h || 512;
    var t = allocTriplet(w, h);
    var u32M = t.u32M, u32B = t.u32B, u32R = t.u32R;
    var bc = BYTE_CLAMP, gc = GRAY32_CLAMP;
    var barkSamp = createFastFbmSampler(64, 128, 12, 8, 3, 2003, w);
    var lentSamp = createFastFbmSampler(32, 128, 4, 48, 2, 2017, w);
    var base = hexToRgb(0x5A4A3C);

    for (var y = 0; y < h; y++) {
      var gRow = (y & 255) << 8;
      var rowOff = y * w;
      var barkRow = barkSamp.evalRow(y, h);
      var lentRow = lentSamp.evalRow(y, h);
      for (var x = 0; x < w; x++) {
        var pIdx = rowOff + x;
        var vertFiber = barkRow[x];
        var isLent = smoothstep(0.74, 0.86, lentRow[x]) * smoothstep(0.35, 0.65, vertFiber);
        var fine = GRAIN_256_A[gRow | (x & 255)];
        var shade = 0.78 + 0.34 * vertFiber + 0.22 * isLent + (fine - 0.5) * 0.08;
        var fr = (base.r * shade + isLent * 18.0) | 0;
        var fg = (base.g * shade + isLent * 15.0) | 0;
        var fb = (base.b * shade + isLent * 12.0) | 0;

        u32M[pIdx] = IS_LITTLE_ENDIAN
          ? ((0xFF000000 | (bc[fb + 128] << 16) | (bc[fg + 128] << 8) | bc[fr + 128]) >>> 0)
          : packRGBA(fr, fg, fb);
        u32B[pIdx] = gc[((88.0 + vertFiber * 96.0 + isLent * 48.0 + (fine - 0.5) * 16.0) | 0) + 128];
        u32R[pIdx] = gc[((206.0 + (1.0 - vertFiber) * 32.0) | 0) + 128];
      }
    }
    return commitQuad(t, 1, 2, 1.8);
  }

  function createCuttingMatTextures(w, h) {
    w = w || 512;
    h = h || 512;
    var t = allocTriplet(w, h);
    var u32M = t.u32M, u32B = t.u32B, u32R = t.u32R;
    var bc = BYTE_CLAMP, gc = GRAY32_CLAMP;
    var softSamp = createFastFbmSampler(64, 64, 6, 6, 2, 2111, w);
    var base = hexToRgb(0x23423A);

    for (var y = 0; y < h; y++) {
      var gRow = (y & 255) << 8;
      var rowOff = y * w;
      var softRow = softSamp.evalRow(y, h);
      for (var x = 0; x < w; x++) {
        var pIdx = rowOff + x;
        var soft = softRow[x];
        var micro = GRAIN_256_B[gRow | (x & 255)];
        var sh = 0.94 + 0.08 * soft + (micro - 0.5) * 0.05;
        u32M[pIdx] = IS_LITTLE_ENDIAN
          ? ((0xFF000000 | (bc[((base.b * sh) | 0) + 128] << 16) | (bc[((base.g * sh) | 0) + 128] << 8) | bc[((base.r * sh) | 0) + 128]) >>> 0)
          : packRGBA(base.r * sh, base.g * sh, base.b * sh);
        u32B[pIdx] = gc[((124.0 + (micro - 0.5) * 22.0) | 0) + 128];
        u32R[pIdx] = gc[((216.0 + (1.0 - soft) * 12.0) | 0) + 128];
      }
    }
    t.ctxM.putImageData(t.imM, 0, 0);
    t.ctxB.putImageData(t.imB, 0, 0);
    t.ctxR.putImageData(t.imR, 0, 0);

    var insetX = w * 0.06, insetY = h * 0.06;
    var innerW = w - insetX * 2.0, innerH = h - insetY * 2.0;
    var ctxM = t.ctxM;
    ctxM.save();
    ctxM.strokeStyle = 'rgba(128, 182, 162, 0.26)';
    ctxM.lineWidth = 1.0;
    ctxM.beginPath();
    for (var gx = 1; gx < 32; gx++) {
      var px = insetX + (innerW * gx) / 32.0;
      ctxM.moveTo(px, insetY);
      ctxM.lineTo(px, insetY + innerH);
    }
    for (var gy = 1; gy < 24; gy++) {
      var py = insetY + (innerH * gy) / 24.0;
      ctxM.moveTo(insetX, py);
      ctxM.lineTo(insetX + innerW, py);
    }
    ctxM.stroke();

    ctxM.strokeStyle = 'rgba(154, 206, 186, 0.58)';
    ctxM.lineWidth = 1.8;
    ctxM.strokeRect(insetX, insetY, innerW, innerH);
    ctxM.restore();

    return {
      map: makeCanvasTex(t.cMap, true, 1, 1),
      bumpMap: makeCanvasTex(t.cBump, false, 1, 1),
      normalMap: createNormalMapFromHeight(t.imB, w, h, 1.1, 1, 1),
      roughnessMap: makeCanvasTex(t.cRough, false, 1, 1)
    };
  }

  /**
   * Section 7.1: Woven Willow / Rattan Wicker Basket Texture (256x256)
   */
  function createWovenRattanTextures(w, h) {
    w = w || 256;
    h = h || 256;
    var key = 'rattan_' + w + '_' + h;
    if (patternCache[key]) return patternCache[key];

    var t = allocTriplet(w, h);
    var u32M = t.u32M, u32B = t.u32B, u32R = t.u32R;
    var bc = BYTE_CLAMP, gc = GRAY32_CLAMP;
    var caneSamp = createFastFbmSampler(32, 32, 6, 6, 2, 2617, w);
    var base = hexToRgb(0x9C7245);
    var stakes = 18.0;
    var weavers = 28.0;
    var invW = 1.0 / w, invH = 1.0 / h;

    for (var y = 0; y < h; y++) {
      var vW = (y * invH) * weavers;
      var rIdx = vW | 0;
      var rFrac = vW - rIdx;
      var weaverArc = Math.sin(rFrac * Math.PI);
      var rowOff = y * w;
      var caneRow = caneSamp.evalRow(y, h);
      var gRow = (y & 255) << 8;

      for (var x = 0; x < w; x++) {
        var pIdx = rowOff + x;
        var uS = (x * invW) * stakes;
        var cIdx = uS | 0;
        var cFrac = uS - cIdx;
        var stakeArc = Math.sin(cFrac * Math.PI);

        var over = ((rIdx + cIdx) & 1) === 0;
        var wave = over
          ? weaverArc * (0.65 + 0.35 * Math.sin(cFrac * Math.PI))
          : stakeArc * 0.72 * (0.55 + 0.45 * weaverArc);
        var fiber = GRAIN_256_A[gRow | (x & 255)];
        var tone = caneRow[x];

        var shade = (0.52 + 0.56 * wave) * (0.90 + 0.20 * tone) + (fiber - 0.5) * 0.05;
        var fR = base.r * shade;
        var fG = base.g * shade;
        var fB = base.b * shade;

        u32M[pIdx] = IS_LITTLE_ENDIAN
          ? ((0xFF000000 | (bc[(fB | 0) + 128] << 16) | (bc[(fG | 0) + 128] << 8) | bc[(fR | 0) + 128]) >>> 0)
          : packRGBA(fR, fG, fB);
        u32B[pIdx] = gc[((36.0 + wave * 188.0 + (fiber - 0.5) * 16.0) | 0) + 128];
        u32R[pIdx] = gc[((164.0 + (1.0 - wave) * 68.0) | 0) + 128];
      }
    }

    var out = commitQuad(t, 3, 2, 2.35);
    patternCache[key] = out;
    return out;
  }

  /**
   * Section 7.2.2: Wordless Kraft Tailoring Pattern Paper Texture (512x512)
   * Strict Wordless: ZERO letters, numbers, or symbols — only paper pulp fibers and dashed seam-allowance stitch guides.
   */
  function createKraftPatternPaperTextures(w, h) {
    w = w || 512;
    h = h || 512;
    var key = 'kraft_pattern_' + w + '_' + h;
    if (patternCache[key]) return patternCache[key];

    var t = allocTriplet(w, h);
    var u32M = t.u32M, u32B = t.u32B, u32R = t.u32R;
    var bc = BYTE_CLAMP, gc = GRAY32_CLAMP;
    var pulpSamp = createFastFbmSampler(64, 64, 8, 8, 3, 2711, w);
    var base = hexToRgb(0xCCA97E);

    for (var y = 0; y < h; y++) {
      var gRow = (y & 255) << 8;
      var rowOff = y * w;
      var pulpRow = pulpSamp.evalRow(y, h);
      for (var x = 0; x < w; x++) {
        var pIdx = rowOff + x;
        var pulp = pulpRow[x];
        var fleck = GRAIN_256_B[gRow | (x & 255)];
        var sh = 0.91 + 0.14 * pulp + (fleck < 0.04 ? -0.09 : (fleck - 0.5) * 0.04);
        u32M[pIdx] = IS_LITTLE_ENDIAN
          ? ((0xFF000000 | (bc[((base.b * sh) | 0) + 128] << 16) | (bc[((base.g * sh) | 0) + 128] << 8) | bc[((base.r * sh) | 0) + 128]) >>> 0)
          : packRGBA(base.r * sh, base.g * sh, base.b * sh);
        u32B[pIdx] = gc[((122.0 + (pulp - 0.5) * 34.0 + (fleck - 0.5) * 20.0) | 0) + 128];
        u32R[pIdx] = gc[((218.0 + (1.0 - pulp) * 22.0) | 0) + 128];
      }
    }
    t.ctxM.putImageData(t.imM, 0, 0);
    t.ctxB.putImageData(t.imB, 0, 0);
    t.ctxR.putImageData(t.imR, 0, 0);

    // Pure geometric dashed seam-allowance guide lines & straight grainline rule (ZERO characters/numbers/arrows!)
    var ctx = t.ctxM;
    ctx.save();
    ctx.strokeStyle = 'rgba(88, 62, 38, 0.42)';
    ctx.lineWidth = 2.0;
    ctx.setLineDash([9, 7]);
    var pad = w * 0.085;
    ctx.strokeRect(pad, pad, w - pad * 2.0, h - pad * 2.0);

    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(88, 62, 38, 0.28)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(w * 0.5, h * 0.18);
    ctx.lineTo(w * 0.5, h * 0.82);
    ctx.moveTo(w * 0.24, h * 0.46);
    ctx.lineTo(w * 0.76, h * 0.46);
    ctx.stroke();
    ctx.restore();

    var out = {
      map: makeCanvasTex(t.cMap, true, 1, 1),
      bumpMap: makeCanvasTex(t.cBump, false, 1, 1),
      normalMap: createNormalMapFromHeight(t.imB, w, h, 1.2, 1, 1),
      roughnessMap: makeCanvasTex(t.cRough, false, 1, 1)
    };
    patternCache[key] = out;
    return out;
  }

  /**
   * Section 7.2.2: Wordless Tailor's Measuring Ribbon / Ruler Tick Texture (256x64)
   * Strict Wordless: graduated tick lines ONLY, ZERO numbers or letters!
   */
  function createWordlessMeasureRibbonTexture(w, h) {
    w = w || 256;
    h = h || 64;
    var canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext('2d');

    ctx.fillStyle = '#E8D5A7';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(186, 158, 104, 0.22)';
    ctx.fillRect(0, 0, w, 6);
    ctx.fillRect(0, h - 6, w, 6);

    ctx.strokeStyle = 'rgba(54, 42, 28, 0.62)';
    ctx.lineWidth = 1.5;
    var ticks = 32;
    ctx.beginPath();
    for (var i = 0; i < ticks; i++) {
      var px = (i / ticks) * w + 2;
      var tickLen = (i % 4 === 0) ? h * 0.40 : ((i % 2 === 0) ? h * 0.26 : h * 0.16);
      ctx.moveTo(px, 0);
      ctx.lineTo(px, tickLen);
    }
    ctx.stroke();

    return makeCanvasTex(canvas, true, 3, 1);
  }

  function createNaturalStoneTextures(w, h, baseHex) {
    w = w || 256;
    h = h || 256;
    var rgb = hexToRgb(baseHex !== undefined ? baseHex : 0xABA08F);
    var cacheKey = 'stone_' + w + '_' + h;
    var base = patternCache[cacheKey];
    var bc = BYTE_CLAMP, gc = GRAY32_CLAMP;

    if (!base) {
      var shadeField = new Float32Array(w * h);
      var cBump = document.createElement('canvas');
      var cRough = document.createElement('canvas');
      cBump.width = cRough.width = w;
      cBump.height = cRough.height = h;
      var ctxB = cBump.getContext('2d');
      var ctxR = cRough.getContext('2d');
      var imB = ctxB.createImageData(w, h);
      var imR = ctxR.createImageData(w, h);
      var u32B = new Uint32Array(imB.data.buffer);
      var u32R = new Uint32Array(imR.data.buffer);
      var rockSamp = createFastFbmSampler(64, 64, 8, 8, 4, 2207, w);

      for (var y = 0; y < h; y++) {
        var gRow = (y & 255) << 8;
        var rowOff = y * w;
        var rockRow = rockSamp.evalRow(y, h);
        for (var x = 0; x < w; x++) {
          var pIdx = rowOff + x;
          var rock = rockRow[x];
          var grit = GRAIN_256_A[gRow | (x & 255)];
          shadeField[pIdx] = 0.78 + 0.36 * rock + (grit - 0.5) * 0.12;
          u32B[pIdx] = gc[((70.0 + rock * 130.0 + grit * 34.0) | 0) + 128];
          u32R[pIdx] = gc[((218.0 + (1.0 - rock) * 28.0) | 0) + 128];
        }
      }
      ctxB.putImageData(imB, 0, 0);
      ctxR.putImageData(imR, 0, 0);
      base = {
        shadeField: shadeField,
        bumpMap: makeCanvasTex(cBump, false, 1, 1),
        normalMap: createNormalMapFromHeight(imB, w, h, 2.0, 1, 1),
        roughnessMap: makeCanvasTex(cRough, false, 1, 1)
      };
      patternCache[cacheKey] = base;
    }

    var cMap = document.createElement('canvas');
    cMap.width = w;
    cMap.height = h;
    var ctxM = cMap.getContext('2d');
    var imM = ctxM.createImageData(w, h);
    var u32M = new Uint32Array(imM.data.buffer);
    var sf = base.shadeField;
    var total = w * h;
    var br = rgb.r, bg = rgb.g, bb = rgb.b;
    for (var i = 0; i < total; i++) {
      var sh = sf[i];
      u32M[i] = IS_LITTLE_ENDIAN
        ? ((0xFF000000 | (bc[((bb * sh) | 0) + 128] << 16) | (bc[((bg * sh) | 0) + 128] << 8) | bc[((br * sh) | 0) + 128]) >>> 0)
        : packRGBA(br * sh, bg * sh, bb * sh);
    }
    ctxM.putImageData(imM, 0, 0);

    return {
      map: makeCanvasTex(cMap, true, 1, 1),
      bumpMap: base.bumpMap,
      normalMap: base.normalMap,
      roughnessMap: base.roughnessMap
    };
  }

  function createOutdoorCanopyTextures(w, h, baseHex) {
    w = w || 256;
    h = h || 256;
    var rgb = hexToRgb(baseHex !== undefined ? baseHex : 0x467642);
    var cacheKey = 'canopy_' + w + '_' + h;
    var base = patternCache[cacheKey];
    var bc = BYTE_CLAMP, gc = GRAY32_CLAMP;

    if (!base) {
      var shadeField = new Float32Array(w * h);
      var lfField = new Float32Array(w * h);
      var cBump = document.createElement('canvas');
      var cRough = document.createElement('canvas');
      cBump.width = cRough.width = w;
      cBump.height = cRough.height = h;
      var ctxB = cBump.getContext('2d');
      var ctxR = cRough.getContext('2d');
      var imB = ctxB.createImageData(w, h);
      var imR = ctxR.createImageData(w, h);
      var u32B = new Uint32Array(imB.data.buffer);
      var u32R = new Uint32Array(imR.data.buffer);

      var clSamp = createFastFbmSampler(64, 64, 14, 14, 3, 2311, w);
      var mcSamp = createFastFbmSampler(128, 128, 36, 36, 2, 2333, w);
      for (var y = 0; y < h; y++) {
        var clRow = clSamp.evalRow(y, h);
        var mcRow = mcSamp.evalRow(y, h);
        var rowOff = y * w;
        for (var x = 0; x < w; x++) {
          var p = rowOff + x;
          var cl = clRow[x], lf = mcRow[x];
          shadeField[p] = 0.74 + 0.34 * cl + 0.22 * (lf - 0.5);
          lfField[p] = lf - 0.5;
          u32B[p] = gc[((68.0 + cl * 95.0 + lf * 70.0) | 0) + 128];
          u32R[p] = gc[((185.0 + (1.0 - lf) * 45.0) | 0) + 128];
        }
      }
      ctxB.putImageData(imB, 0, 0);
      ctxR.putImageData(imR, 0, 0);
      base = {
        shadeField: shadeField,
        lfField: lfField,
        bumpMap: makeCanvasTex(cBump, false, 2, 2),
        normalMap: createNormalMapFromHeight(imB, w, h, 1.8, 2, 2),
        roughnessMap: makeCanvasTex(cRough, false, 2, 2)
      };
      patternCache[cacheKey] = base;
    }

    var cMap = document.createElement('canvas');
    cMap.width = w;
    cMap.height = h;
    var ctxM = cMap.getContext('2d');
    var imM = ctxM.createImageData(w, h);
    var u32M = new Uint32Array(imM.data.buffer);
    var sf = base.shadeField, lff = base.lfField;
    var total = w * h;
    var br = rgb.r, bg = rgb.g, bb = rgb.b;
    for (var i = 0; i < total; i++) {
      var sh = sf[i], dl = lff[i];
      var fr = (br * sh + dl * 14.0) | 0;
      var fg = (bg * sh + dl * 18.0) | 0;
      var fb = (bb * sh + dl * 8.0) | 0;
      u32M[i] = IS_LITTLE_ENDIAN
        ? ((0xFF000000 | (bc[fb + 128] << 16) | (bc[fg + 128] << 8) | bc[fr + 128]) >>> 0)
        : packRGBA(fr, fg, fb);
    }
    ctxM.putImageData(imM, 0, 0);
    return {
      map: makeCanvasTex(cMap, true, 2, 2),
      bumpMap: base.bumpMap,
      normalMap: base.normalMap,
      roughnessMap: base.roughnessMap
    };
  }

  function createLinenClothTextures(w, h, baseHex) {
    w = w || 256;
    h = h || 256;
    var rgb = hexToRgb(baseHex !== undefined ? baseHex : 0x1F2D42);
    var t = allocTriplet(w, h);
    var u32M = t.u32M, u32B = t.u32B, u32R = t.u32R;
    var bc = BYTE_CLAMP, gc = GRAY32_CLAMP;
    var slubSamp = createFastFbmSampler(32, 32, 6, 6, 2, 2411, w);
    var warpArr = new Float32Array(w);
    for (var ix = 0; ix < w; ix++) warpArr[ix] = SIN01_2048[(((ix / w) * 64.0 * 2048.0) | 0) & 2047];

    for (var y = 0; y < h; y++) {
      var weft = SIN01_2048[(((y / h) * 64.0 * 2048.0) | 0) & 2047];
      var rowOff = y * w;
      var slubRow = slubSamp.evalRow(y, h);
      for (var x = 0; x < w; x++) {
        var pIdx = rowOff + x;
        var weave = 0.5 * warpArr[x] + 0.5 * weft;
        var sh = 0.80 + 0.24 * weave + 0.12 * (slubRow[x] - 0.5);
        u32M[pIdx] = IS_LITTLE_ENDIAN
          ? ((0xFF000000 | (bc[((rgb.b * sh) | 0) + 128] << 16) | (bc[((rgb.g * sh) | 0) + 128] << 8) | bc[((rgb.r * sh) | 0) + 128]) >>> 0)
          : packRGBA(rgb.r * sh, rgb.g * sh, rgb.b * sh);
        u32B[pIdx] = gc[((80.0 + weave * 125.0) | 0) + 128];
        u32R[pIdx] = gc[((224.0 + (1.0 - weave) * 24.0) | 0) + 128];
      }
    }
    return commitQuad(t, 2, 2, 1.6);
  }

  function createSkyGradientTexture(w, h) {
    w = w || 1024;
    h = h || 512;
    var canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext('2d');

    var grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.00, '#2E5B94');
    grad.addColorStop(0.26, '#4B7EB3');
    grad.addColorStop(0.42, '#6497C7');
    grad.addColorStop(0.53, '#C8DFEA');
    grad.addColorStop(0.60, '#F2E4C9');
    grad.addColorStop(0.72, '#DCE6E8');
    grad.addColorStop(1.00, '#89A1A8');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    var sunBloom = ctx.createRadialGradient(w * 0.44, h * 0.44, w * 0.02, w * 0.44, h * 0.44, w * 0.28);
    sunBloom.addColorStop(0.00, 'rgba(255, 246, 224, 0.55)');
    sunBloom.addColorStop(0.45, 'rgba(242, 228, 201, 0.22)');
    sunBloom.addColorStop(1.00, 'rgba(242, 228, 201, 0.0)');
    ctx.fillStyle = sunBloom;
    ctx.fillRect(0, 0, w, h);

    var drawCloudBank = function (cx, cy, scaleX, scaleY, alphaTop, seed) {
      var lobes = 9;
      for (var i = 0; i < lobes; i++) {
        var t = (i / (lobes - 1)) - 0.5;
        var rx = (0.55 + 0.45 * hash2(i, 1, seed)) * scaleX * 0.34;
        var ry = rx * (0.62 + 0.25 * hash2(i, 2, seed)) * (scaleY / scaleX) * 2.1;
        var lx = cx + t * scaleX + (hash2(i, 3, seed) - 0.5) * scaleX * 0.14;
        var ly = cy + Math.abs(t) * scaleY * 0.22 + scaleY * 0.12;
        var gSub = ctx.createRadialGradient(lx, ly, rx * 0.1, lx, ly, rx);
        gSub.addColorStop(0.0, 'rgba(182, 202, 222, ' + (alphaTop * 0.46).toFixed(3) + ')');
        gSub.addColorStop(1.0, 'rgba(182, 202, 222, 0.0)');
        ctx.save();
        ctx.translate(lx, ly);
        ctx.scale(1.0, ry / Math.max(1, rx));
        ctx.fillStyle = gSub;
        ctx.beginPath();
        ctx.arc(0, 0, rx, 0, Math.PI * 2.0);
        ctx.fill();
        ctx.restore();
      }
      for (var j = 0; j < lobes; j++) {
        var t2 = (j / (lobes - 1)) - 0.5;
        var dome = Math.cos(t2 * Math.PI * 0.92);
        var rx2 = (0.52 + 0.52 * dome * (0.7 + 0.3 * hash2(j, 5, seed))) * scaleX * 0.36;
        var ry2 = rx2 * (0.68 + 0.24 * hash2(j, 6, seed));
        var lx2 = cx + t2 * scaleX * 0.92;
        var ly2 = cy - dome * scaleY * 0.34 + (hash2(j, 7, seed) - 0.5) * scaleY * 0.14;
        var gTop = ctx.createRadialGradient(lx2 - rx2 * 0.16, ly2 - ry2 * 0.18, rx2 * 0.08, lx2, ly2, rx2);
        gTop.addColorStop(0.0, 'rgba(255, 251, 244, ' + alphaTop.toFixed(3) + ')');
        gTop.addColorStop(0.52, 'rgba(255, 250, 242, ' + (alphaTop * 0.62).toFixed(3) + ')');
        gTop.addColorStop(1.0, 'rgba(255, 250, 242, 0.0)');
        ctx.save();
        ctx.translate(lx2, ly2);
        ctx.scale(1.0, ry2 / Math.max(1, rx2));
        ctx.fillStyle = gTop;
        ctx.beginPath();
        ctx.arc(0, 0, rx2, 0, Math.PI * 2.0);
        ctx.fill();
        ctx.restore();
      }
    };

    var banks = [
      [0.22, 0.38, 0.15, 0.065, 0.62, 101],
      [0.39, 0.34, 0.18, 0.075, 0.72, 203],
      [0.54, 0.40, 0.16, 0.062, 0.66, 307],
      [0.71, 0.35, 0.19, 0.078, 0.70, 409],
      [0.88, 0.41, 0.14, 0.058, 0.54, 503],
      [0.47, 0.45, 0.22, 0.050, 0.48, 607]
    ];
    for (var b = 0; b < banks.length; b++) {
      var bk = banks[b];
      drawCloudBank(w * bk[0], h * bk[1], w * bk[2], h * bk[3], bk[4], bk[5]);
    }

    var tex = new THREE.CanvasTexture(canvas);
    if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    tex.needsUpdate = true;
    return tex;
  }

  function createContactAOTextures(w, h) {
    w = w || 512;
    h = h || 512;
    var cMap = document.createElement('canvas');
    var cAlpha = document.createElement('canvas');
    cMap.width = cAlpha.width = w;
    cMap.height = cAlpha.height = h;

    var ctxM = cMap.getContext('2d');
    ctxM.fillStyle = '#0D0906';
    ctxM.fillRect(0, 0, w, h);

    var ctxA = cAlpha.getContext('2d');
    var g = ctxA.createRadialGradient(w * 0.5, h * 0.5, w * 0.03, w * 0.5, h * 0.5, w * 0.49);
    g.addColorStop(0.0, 'rgba(255,255,255,0.92)');
    g.addColorStop(0.42, 'rgba(185,185,185,0.52)');
    g.addColorStop(0.78, 'rgba(65,65,65,0.16)');
    g.addColorStop(1.0, 'rgba(0,0,0,0.0)');
    ctxA.fillStyle = '#000000';
    ctxA.fillRect(0, 0, w, h);
    ctxA.fillStyle = g;
    ctxA.fillRect(0, 0, w, h);

    var mapTex = new THREE.CanvasTexture(cMap);
    if (THREE.sRGBEncoding) mapTex.encoding = THREE.sRGBEncoding;
    var alphaTex = new THREE.CanvasTexture(cAlpha);
    return { map: mapTex, alphaMap: alphaTex };
  }

  function createLinearAOTextures(w, h) {
    w = w || 128;
    h = h || 128;
    var cMap = document.createElement('canvas');
    var cAlpha = document.createElement('canvas');
    cMap.width = cAlpha.width = w;
    cMap.height = cAlpha.height = h;

    var ctxM = cMap.getContext('2d');
    ctxM.fillStyle = '#0B0806';
    ctxM.fillRect(0, 0, w, h);

    var ctxA = cAlpha.getContext('2d');
    var g = ctxA.createLinearGradient(0, h, 0, 0);
    g.addColorStop(0.0, 'rgba(255,255,255,0.85)');
    g.addColorStop(0.38, 'rgba(140,140,140,0.36)');
    g.addColorStop(1.0, 'rgba(0,0,0,0.0)');
    ctxA.fillStyle = '#000000';
    ctxA.fillRect(0, 0, w, h);
    ctxA.fillStyle = g;
    ctxA.fillRect(0, 0, w, h);

    var mapTex = new THREE.CanvasTexture(cMap);
    if (THREE.sRGBEncoding) mapTex.encoding = THREE.sRGBEncoding;
    var alphaTex = new THREE.CanvasTexture(cAlpha);
    return { map: mapTex, alphaMap: alphaTex };
  }

  function createFeedbackGlowTextures(w, h, hexColor) {
    w = w || 512;
    h = h || 512;
    var rgb = hexToRgb(hexColor !== undefined ? hexColor : 0xFFCF5C);
    var cMap = document.createElement('canvas');
    var cAlpha = document.createElement('canvas');
    cMap.width = cAlpha.width = w;
    cMap.height = cAlpha.height = h;

    var ctxM = cMap.getContext('2d');
    var gm = ctxM.createRadialGradient(w * 0.5, h * 0.5, w * 0.08, w * 0.5, h * 0.5, w * 0.48);
    gm.addColorStop(0.0, 'rgb(255,250,230)');
    gm.addColorStop(0.45, 'rgb(' + rgb.r + ',' + rgb.g + ',' + rgb.b + ')');
    gm.addColorStop(1.0, 'rgb(' + (rgb.r >> 1) + ',' + (rgb.g >> 1) + ',' + (rgb.b >> 1) + ')');
    ctxM.fillStyle = gm;
    ctxM.fillRect(0, 0, w, h);

    var ctxA = cAlpha.getContext('2d');
    ctxA.fillStyle = '#000000';
    ctxA.fillRect(0, 0, w, h);
    var ga = ctxA.createRadialGradient(w * 0.5, h * 0.5, w * 0.14, w * 0.5, h * 0.5, w * 0.48);
    ga.addColorStop(0.0, 'rgba(255,255,255,0.28)');
    ga.addColorStop(0.58, 'rgba(255,255,255,0.95)');
    ga.addColorStop(0.82, 'rgba(180,180,180,0.42)');
    ga.addColorStop(1.0, 'rgba(0,0,0,0.0)');
    ctxA.fillStyle = ga;
    ctxA.fillRect(0, 0, w, h);

    var mapTex = new THREE.CanvasTexture(cMap);
    if (THREE.sRGBEncoding) mapTex.encoding = THREE.sRGBEncoding;
    var alphaTex = new THREE.CanvasTexture(cAlpha);
    return { map: mapTex, alphaMap: alphaTex, emissiveMap: mapTex };
  }

  root.ProceduralTextures = {
    createNormalMapFromHeight: createNormalMapFromHeight,
    createAtelierEnvEquirectTexture: createAtelierEnvEquirectTexture,
    createAtelierPlasterBrickTextures: createAtelierPlasterBrickTextures,
    createWainscotWoodTextures: createWainscotWoodTextures,
    createOakFloorTextures: createOakFloorTextures,
    createStraightGrainWoodTextures: createStraightGrainWoodTextures,
    createWalnutWoodTextures: createStraightGrainWoodTextures,
    createBrickWallTextures: createAtelierPlasterBrickTextures,
    createShellHornButtonTextures: createShellHornButtonTextures,
    createFleeceFabricTextures: createFleeceFabricTextures,
    createWaffleLiningTextures: createWaffleLiningTextures,
    createRibKnitTextures: createRibKnitTextures,
    createWovenRugTextures: createWovenRugTextures,
    createBraidedCordTextures: createBraidedCordTextures,
    createBrushedMetalTextures: createBrushedMetalTextures,
    createCeramicTextures: createCeramicTextures,
    createBotanicalLeafTextures: createBotanicalLeafTextures,
    createPottingSoilTextures: createPottingSoilTextures,
    createTreeBarkTextures: createTreeBarkTextures,
    createCuttingMatTextures: createCuttingMatTextures,
    createWovenRattanTextures: createWovenRattanTextures,
    createKraftPatternPaperTextures: createKraftPatternPaperTextures,
    createWordlessMeasureRibbonTexture: createWordlessMeasureRibbonTexture,
    createNaturalStoneTextures: createNaturalStoneTextures,
    createOutdoorCanopyTextures: createOutdoorCanopyTextures,
    createLinenClothTextures: createLinenClothTextures,
    createSkyGradientTexture: createSkyGradientTexture,
    createContactAOTextures: createContactAOTextures,
    createLinearAOTextures: createLinearAOTextures,
    createFeedbackGlowTextures: createFeedbackGlowTextures
  };
})(typeof window !== 'undefined' ? window : globalThis);
