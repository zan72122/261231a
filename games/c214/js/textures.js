/**
 * textures.js
 * 超高速・異素材分離プロシージャルPBRテクスチャ生成モジュール（全セット合計 < 200ms）
 * - woodFloor         : 1024x1024 スモークドオーク幅広無垢床（縦8列×千鳥目地・異方性道管板目）
 * - ironingPadCover   : 512x512  耐熱キルティング綿キャンバスカバー（セージオートミール・32px菱目ステッチ）
 * - timber            : 512x512  深煎りダークウォールナット家具材（高周波直線柾目・オイル半艶）
 * - linenSmall/Bed/Curtain : 各1024x1024 高精細平織りリネン・コットン（経糸緯糸立体交差・糸節スラブ）
 * - plasterWall       : 512x512  明るい石灰砂漆喰内壁（チョークオフホワイト・鉱物砂粒＆非周期コテむら）
 * - paintedBeadboard  : 512x512  室内腰壁塗装ビーズボード（ミュートスレートセージ・16本垂直V溝＆丸面ビード）
 * - stoneWainscot     : 512x512  屋外ガーデン自然石積み（クールグレー〜苔色割石・深いモルタル目地）
 * - wickerRattan      : 512x512  ラタン（籐）網代編み（飴色籐皮・縦横編み込み凹凸と交差AO）
 * - wovenRug          : 512x512  平織りコットンラグ（生成りベース＋インディゴブルー織りボーダー2本）
 * - clearGlassDroplets: 512x512  透明ガラス用微細結露バンプ＆ラフネス（不透明青着色ゼロ）
 * - steamPuffAlpha    : 256x256  3D湯気用ソフトクラウド透過マップ（3オクターブFBM減衰）
 * - steelMetal / brassMetal / leafFoliage / terracotta / meadowGround
 * - contactAO / teardropAO / linearCornerAO
 */
(function (root, factory) {
  root.ProceduralTextures = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // リトルエンディアン判定（RGBA Uint32高速書き込み用）
  var IS_LE = (function () {
    var b = new ArrayBuffer(4);
    new Uint8Array(b)[0] = 0x11;
    return new Uint32Array(b)[0] === 0x11;
  })();

  // Clamped byte & gray32 lookup tables (offset +256 handles [-256..511] branchlessly)
  var CLAMP_LUT = new Uint8Array(768);
  var GRAY32_LUT = new Uint32Array(768);
  for (var _ci = 0; _ci < 768; _ci++) {
    var _cv = _ci - 256;
    if (_cv < 0) _cv = 0; else if (_cv > 255) _cv = 255;
    CLAMP_LUT[_ci] = _cv;
    GRAY32_LUT[_ci] = IS_LE
      ? ((0xff000000 | (_cv << 16) | (_cv << 8) | _cv) >>> 0)
      : (((_cv << 24) | (_cv << 16) | (_cv << 8) | 0xff) >>> 0);
  }

  function clampByte(v) {
    return CLAMP_LUT[(v | 0) + 256];
  }

  function clamp01(v) {
    return v < 0 ? 0 : (v > 1 ? 1 : v);
  }

  var packRGBA = IS_LE
    ? function (r, g, b) {
        return (0xff000000 | (CLAMP_LUT[(b | 0) + 256] << 16) | (CLAMP_LUT[(g | 0) + 256] << 8) | CLAMP_LUT[(r | 0) + 256]);
      }
    : function (r, g, b) {
        return ((CLAMP_LUT[(r | 0) + 256] << 24) | (CLAMP_LUT[(g | 0) + 256] << 16) | (CLAMP_LUT[(b | 0) + 256] << 8) | 0xff);
      };

  function packGray(v) {
    return GRAY32_LUT[(v | 0) + 256];
  }

  function hash2(x, y, seed) {
    var h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }

  // 高速ランダムLUT (4096要素)
  var NOISE_MASK = 4095;
  var NOISE_LUT = new Float32Array(4096);
  for (var ni = 0; ni < 4096; ni++) {
    NOISE_LUT[ni] = hash2(ni & 63, ni >> 6, 911);
  }

  function fastHash(x, y, seed) {
    return NOISE_LUT[(Math.imul(x, 73) ^ Math.imul(y, 179) ^ seed) & NOISE_MASK];
  }

  function tileNoise(x, y, periodX, periodY, seed) {
    var ix = Math.floor(x);
    var iy = Math.floor(y);
    var fx = x - ix;
    var fy = y - iy;
    var ux = fx * fx * (3 - 2 * fx);
    var uy = fy * fy * (3 - 2 * fy);

    var x0 = ((ix % periodX) + periodX) % periodX;
    var x1 = (x0 + 1) % periodX;
    var y0 = ((iy % periodY) + periodY) % periodY;
    var y1 = (y0 + 1) % periodY;

    var a = hash2(x0, y0, seed);
    var b = hash2(x1, y0, seed);
    var c = hash2(x0, y1, seed);
    var d = hash2(x1, y1, seed);
    return (a * (1 - ux) + b * ux) * (1 - uy) + (c * (1 - ux) + d * ux) * uy;
  }

  function bakeFBMGrid(gridN, freqX, freqY, octaves, seed) {
    var out = new Float32Array(gridN * gridN);
    for (var gy = 0; gy < gridN; gy++) {
      var v = gy / gridN;
      for (var gx = 0; gx < gridN; gx++) {
        var u = gx / gridN;
        var sum = 0, amp = 0.5, norm = 0, fx = freqX, fy = freqY;
        for (var o = 0; o < octaves; o++) {
          sum += amp * tileNoise(u * fx, v * fy, fx, fy, seed + o * 31);
          norm += amp;
          amp *= 0.5;
          fx *= 2;
          fy *= 2;
        }
        out[gy * gridN + gx] = sum / norm;
      }
    }
    return out;
  }

  var _origBake = bakeFBMGrid;
  bakeFBMGrid = function(gridN, freqX, freqY, octaves, seed) {
    var baseN = gridN > 64 ? 64 : gridN;
    var base = _origBake(baseN, freqX, freqY, octaves, seed);
    var gm = baseN - 1;
    var up = new Float32Array(128 * 128);
    var step = baseN / 128;
    for (var y = 0; y < 128; y++) {
      var gy = y * step;
      var y0 = gy | 0;
      var fy = gy - y0;
      var r0 = (y0 & gm) * baseN;
      var r1 = ((y0 + 1) & gm) * baseN;
      var dstOff = y << 7;
      for (var x = 0; x < 128; x++) {
        var gx = x * step;
        var x0 = gx | 0;
        var fx = gx - x0;
        var c0 = x0 & gm;
        var c1 = (x0 + 1) & gm;
        var a = base[r0 + c0], b = base[r0 + c1], c = base[r1 + c0], d = base[r1 + c1];
        up[dstOff + x] = (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
      }
    }
    return up;
  };

  function sampleGrid(grid, gridMask, gridN, u, v) {
    return grid[(((v * 128 + 2048) | 0) & 127) << 7 | (((u * 128 + 2048) | 0) & 127)];
  }

  function makeCanvasPair(w, h) {
    var cColor = document.createElement('canvas');
    cColor.width = w;
    cColor.height = h;
    var cBump = document.createElement('canvas');
    cBump.width = w;
    cBump.height = h;
    var cRough = document.createElement('canvas');
    cRough.width = w;
    cRough.height = h;
    var dColor = cColor.getContext('2d').createImageData(w, h);
    var dBump = cBump.getContext('2d').createImageData(w, h);
    var dRough = cRough.getContext('2d').createImageData(w, h);
    return {
      cColor: cColor,
      cBump: cBump,
      cRough: cRough,
      dColor: dColor,
      dBump: dBump,
      dRough: dRough,
      uColor: new Uint32Array(dColor.data.buffer),
      uBump: new Uint32Array(dBump.data.buffer),
      uRough: new Uint32Array(dRough.data.buffer)
    };
  }

  function finalizeTextureSet(THREE, pair, repeatX, repeatY, isSRGB) {
    pair.cColor.getContext('2d').putImageData(pair.dColor, 0, 0);
    pair.cBump.getContext('2d').putImageData(pair.dBump, 0, 0);
    pair.cRough.getContext('2d').putImageData(pair.dRough, 0, 0);

    var map = new THREE.CanvasTexture(pair.cColor);
    var bumpMap = new THREE.CanvasTexture(pair.cBump);
    var roughnessMap = new THREE.CanvasTexture(pair.cRough);

    var list = [map, bumpMap, roughnessMap];
    for (var i = 0; i < list.length; i++) {
      list[i].wrapS = THREE.RepeatWrapping;
      list[i].wrapT = THREE.RepeatWrapping;
      list[i].repeat.set(repeatX || 1, repeatY || 1);
      list[i].needsUpdate = true;
    }
    if (isSRGB !== false && THREE.sRGBEncoding) {
      map.encoding = THREE.sRGBEncoding;
    }
    return { map: map, bumpMap: bumpMap, roughnessMap: roughnessMap };
  }

  // 1. スモークドオーク幅広無垢フローリング (1024x1024, repeat 2.4x2.4, 縦8列×千鳥目地)
  function createWoodFloorTextures(THREE) {
    var W = 1024, H = 1024;
    var p = makeCanvasPair(W, H);
    var uc = p.uColor, ub = p.uBump, ur = p.uRough;
    var grainGrid = bakeFBMGrid(64, 14, 3, 3, 107);
    var warpGrid = bakeFBMGrid(64, 6, 4, 2, 131);
    var invH = 1 / H;

    var colStaggers = new Float32Array(8);
    var pLum = new Float32Array(16);
    var pBaseR = new Float32Array(16);
    var pBaseG = new Float32Array(16);
    var pBaseB = new Float32Array(16);
    var pHashArr = new Float32Array(16);
    var pCathedral = new Float32Array(16);
    for (var c = 0; c < 8; c++) {
      colStaggers[c] = ((c & 1) * 0.5 + ((c * 0.37) % 1)) % 1;
      for (var py = 0; py < 2; py++) {
        var pid = c * 2 + py;
        var ph = hash2(c, py, 91);
        var warm = hash2(c + 13, py + 7, 149) - 0.5;
        pHashArr[pid] = ph;
        pLum[pid] = 0.84 + 0.32 * ph;
        pBaseR[pid] = 98 + warm * 10;
        pBaseG[pid] = 66 + warm * 3;
        pBaseB[pid] = 42 - warm * 3;
        pCathedral[pid] = (hash2(c, py, 173) - 0.5) * 0.35;
      }
    }

    var seamColor32 = packRGBA(32, 20, 12);
    var seamBump32 = packGray(18);
    var seamRough32 = packGray(242);

    for (var y = 0; y < H; y += 2) {
      var v = y * invH;
      var rowOff0 = y * W;
      var rowOff1 = rowOff0 + W;
      var yPoreRow = y >> 3;

      for (var cIdx = 0; cIdx < 8; cIdx++) {
        var vShift = v + colStaggers[cIdx];
        if (vShift >= 1) vShift -= 1;
        var plankIdxY = vShift >= 0.5 ? 1 : 0;
        var localYpx0 = (vShift * 2 - plankIdxY) * 512;
        var localYpx1 = localYpx0 + 2.0;
        var dY0 = localYpx0 < (512 - localYpx0) ? localYpx0 : (512 - localYpx0);
        var dY1 = localYpx1 < (512 - localYpx1) ? localYpx1 : (512 - localYpx1);

        var pid = cIdx * 2 + plankIdxY;
        var ph = pHashArr[pid];
        var lum = pLum[pid];
        var cath = pCathedral[pid];
        var baseR = pBaseR[pid], baseG = pBaseG[pid], baseB = pBaseB[pid];
        var vTerm = vShift * (1.1 + ph * 0.7);
        var xStart = cIdx << 7;
        var wRow = (((vShift * 128) | 0) & 127) << 7;
        var gRow = ((((vShift * 0.85) * 128) | 0) & 127) << 7;
        var phOffW = (ph * 47) | 0;
        var phOffG = (ph * 64) | 0;

        for (var lx = 0; lx < 128; lx++) {
          var x = xStart + lx;
          var dX = lx < (128 - lx) ? lx : (128 - lx);
          var minS0 = dX < dY0 ? dX : dY0;
          var minS1 = dX < dY1 ? dX : dY1;
          var p0 = rowOff0 + x;
          var p1 = rowOff1 + x;

          var dxArch = ((lx * 0.0078125 - 0.5) - cath) * 2.1;
          var warp = warpGrid[wRow | (((x >> 3) + phOffW) & 127)];
          var aniso = grainGrid[gRow | ((((x * 7) >> 5) + phOffG) & 127)];

          var growthCoord = dxArch * dxArch * 3.4 + vTerm + warp * 1.35 + aniso * 0.55;
          var ringSaw = growthCoord - (growthCoord | 0);
          var lateWood = ringSaw > 0.72 ? (ringSaw - 0.72) * 3.5714 : (ringSaw * 0.22);

          var poreHash = NOISE_LUT[(x * 73 ^ yPoreRow * 179 ^ (cIdx * 31 + 19)) & 4095];
          var pore = poreHash > 0.86 ? (poreHash - 0.86) * 5.5 : 0;

          var coreTone = (1.0 - lateWood * 0.22 - pore * 0.24 + (aniso - 0.5) * 0.14) * lum;
          var coreBump = 144 - lateWood * 26 - pore * 48 + (aniso - 0.5) * 22;
          var rough = 86 + lateWood * 28 + pore * 28 + (1 - aniso) * 18;
          if (rough < 86) rough = 86; else if (rough > 142) rough = 142;
          var rGray = GRAY32_LUT[(rough | 0) + 256];

          if (minS0 < 1.55) {
            uc[p0] = seamColor32; ub[p0] = seamBump32; ur[p0] = seamRough32;
          } else {
            var ch0 = minS0 < 3.5 ? (0.82 + 0.0923 * (minS0 - 1.55)) : 1.0;
            var t0 = coreTone * ch0;
            uc[p0] = packRGBA(baseR * t0, baseG * t0, baseB * t0);
            ub[p0] = GRAY32_LUT[((minS0 < 3.5 ? coreBump * 0.75 : coreBump) | 0) + 256];
            ur[p0] = rGray;
          }

          if (minS1 < 1.55) {
            uc[p1] = seamColor32; ub[p1] = seamBump32; ur[p1] = seamRough32;
          } else {
            var ch1 = minS1 < 3.5 ? (0.82 + 0.0923 * (minS1 - 1.55)) : 1.0;
            var t1 = coreTone * ch1 * 0.996;
            uc[p1] = packRGBA(baseR * t1, baseG * t1, baseB * t1);
            ub[p1] = GRAY32_LUT[((minS1 < 3.5 ? coreBump * 0.75 : coreBump) | 0) + 256];
            ur[p1] = rGray;
          }
        }
      }
    }
    return finalizeTextureSet(THREE, p, 2.4, 2.4, true);
  }

  // 2. アイロン台専用・耐熱キルティング綿キャンバスカバー (512x512, repeat 4.0x3.0)
  function createIroningPadCoverTextures(THREE) {
    var W = 512, H = 512;
    var p = makeCanvasPair(W, H);
    var uc = p.uColor, ub = p.uBump, ur = p.uRough;
    var GN = 64, GM = GN - 1;
    var cottonGrid = bakeFBMGrid(GN, 8, 8, 2, 241);
    var sin32 = new Float32Array(32);
    for (var s = 0; s < 32; s++) sin32[s] = Math.sin((s / 32) * Math.PI);

    for (var y = 0; y < H; y++) {
      var v = y / H;
      var rowOff = y * W;
      for (var x = 0; x < W; x++) {
        var u = x / W;
        var macro = sampleGrid(cottonGrid, GM, GN, u, v);
        var d1 = (x + y) & 31;
        var d2 = (x - y) & 31;
        var g1 = d1 < (32 - d1) ? d1 : (32 - d1);
        var g2 = d2 < (32 - d2) ? d2 : (32 - d2);
        var minG = g1 < g2 ? g1 : g2;

        var quiltPuff = Math.sqrt(sin32[d1] * sin32[d2]);
        var canvasWeave = (((x + y) & 1) ? 0.03 : -0.03) + (((x >> 2) & 3) === 0 ? -0.035 : 0.01);

        var shade = 0.94 + quiltPuff * 0.09 + canvasWeave + (macro - 0.5) * 0.04;
        var bump = 132 + quiltPuff * 68 + canvasWeave * 180;
        var rough = 216 + (1 - quiltPuff) * 20;

        if (minG < 2) {
          var along = (g1 < g2) ? (x - y) : (x + y);
          if ((((along >> 2) & 1) === 0) && minG === 0) {
            shade = 1.05; bump = 112; rough = 208;
          } else {
            shade *= 0.84; bump = 68; rough = 238;
          }
        }
        if (rough < 208) rough = 208; else if (rough > 240) rough = 240;

        var pIdx = rowOff + x;
        uc[pIdx] = packRGBA(186 * shade, 193 * shade, 187 * shade);
        ub[pIdx] = packGray(bump);
        ur[pIdx] = packGray(rough);
      }
    }
    return finalizeTextureSet(THREE, p, 4.0, 3.0, true);
  }

  // 3. 深煎りダークウォールナット家具材 (512x512, repeat 1.5x1.5)
  function createTimberFurnitureTextures(THREE) {
    var W = 512, H = 512;
    var p = makeCanvasPair(W, H);
    var uc = p.uColor, ub = p.uBump, ur = p.uRough;
    var GN = 128, GM = GN - 1;
    var streakGrid = bakeFBMGrid(GN, 28, 3, 3, 203);
    var subtleGrid = bakeFBMGrid(GN, 8, 2, 2, 227);
    var invW = 1 / W, invH = 1 / H;

    for (var y = 0; y < H; y++) {
      var v = y * invH;
      var rowOff = y * W;
      var yPore = y >> 3;
      for (var x = 0; x < W; x++) {
        var u = x * invW;
        var st = sampleGrid(streakGrid, GM, GN, u, v);
        var sb = sampleGrid(subtleGrid, GM, GN, u, v);
        var microPore = fastHash(x, yPore, 211);
        var vessel = microPore > 0.84 ? (microPore - 0.84) * 4.5 : 0;

        var grainTone = 0.78 + st * 0.36 + (sb - 0.5) * 0.16 - vessel * 0.22;
        var pIdx = rowOff + x;
        uc[pIdx] = packRGBA(56 * grainTone, 38 * grainTone, 26 * grainTone);
        ub[pIdx] = packGray(132 + (st - 0.5) * 48 - vessel * 46);
        ur[pIdx] = packGray(74 + (1 - st) * 34 + vessel * 18);
      }
    }
    return finalizeTextureSet(THREE, p, 1.5, 1.5, true);
  }

  // 4. 高精細平織りリネン・コットン布地 マスター織り場事前生成＋3種展開 (各1024x1024)
  function buildMasterLinenField() {
    var W = 1024, H = 1024, TW = 512;
    var count = W * H;
    var shadeMilli = new Uint16Array(count);
    var bump32 = new Uint32Array(count);
    var rough32 = new Uint32Array(count);

    var macroGrid = bakeFBMGrid(64, 8, 8, 2, 331);
    var slubX = new Float32Array(TW);
    var slubY = new Float32Array(TW);
    var yarnCrown = [0.32, 0.92, 0.96, 0.36];
    for (var i = 0; i < TW; i++) {
      var nx = (i / TW) * 64;
      var s1 = tileNoise(nx, 0.35, 64, 4, 344);
      var s2 = tileNoise(nx * 2.0, 1.7, 128, 4, 360);
      slubX[i] = s1 * 0.65 + (s2 > 0.72 ? (s2 - 0.72) * 1.4 : 0.12);

      var t1 = tileNoise(0.45, nx, 4, 64, 372);
      var t2 = tileNoise(1.9, nx * 2.0, 4, 128, 390);
      slubY[i] = t1 * 0.65 + (t2 > 0.72 ? (t2 - 0.72) * 1.4 : 0.12);
    }

    var rowS = new Uint16Array(TW);
    var rowB = new Uint32Array(TW);
    var rowR = new Uint32Array(TW);
    for (var y = 0; y < TW; y++) {
      var sy = slubY[y];
      var weftThread = y >> 2;
      var weftCrown = yarnCrown[y & 3];
      var yh = y >> 1;
      var mRow = (y >> 2) << 7;

      for (var x = 0; x < TW; x++) {
        var warpOver = (((x >> 2) + weftThread) & 1) === 0;
        var warpCrown = yarnCrown[x & 3];
        var weaveHeight = warpOver
          ? (warpCrown * (0.68 + 0.32 * weftCrown) + slubX[x] * 0.24)
          : (weftCrown * (0.68 + 0.32 * warpCrown) + sy * 0.24);
        var nep = NOISE_LUT[((x >> 1) * 73 ^ yh * 179 ^ 401) & 4095] > 0.992 ? 0.22 : 0.0;
        var macro = macroGrid[mRow | (x >> 2)];
        var shade = 0.955 + (weaveHeight - 0.6) * 0.075 + (macro - 0.5) * 0.025 + nep * 0.04;
        var wh = weaveHeight * 0.85;
        if (wh > 1) wh = 1; else if (wh < 0) wh = 0;
        var whNep = wh + nep;
        if (whNep > 1) whNep = 1;
        rowS[x] = (shade * 1024) | 0;
        rowB[x] = GRAY32_LUT[((90 + whNep * 125) | 0) + 256];
        rowR[x] = GRAY32_LUT[((168 + (1 - wh) * 64) | 0) + 256];
      }
      var r0 = y * W;
      var r1 = (y + TW) * W;
      shadeMilli.set(rowS, r0); shadeMilli.set(rowS, r0 + TW);
      shadeMilli.set(rowS, r1); shadeMilli.set(rowS, r1 + TW);
      bump32.set(rowB, r0); bump32.set(rowB, r0 + TW);
      bump32.set(rowB, r1); bump32.set(rowB, r1 + TW);
      rough32.set(rowR, r0); rough32.set(rowR, r0 + TW);
      rough32.set(rowR, r1); rough32.set(rowR, r1 + TW);
    }
    return { W: W, H: H, shadeMilli: shadeMilli, bump32: bump32, rough32: rough32 };
  }

  function instantiateLinenFromMaster(THREE, master, baseRGB, repX, repY, offX, offY) {
    var W = master.W, H = master.H;
    if (!master.cBump) {
      master.cBump = document.createElement('canvas');
      master.cBump.width = W; master.cBump.height = H;
      var db = master.cBump.getContext('2d').createImageData(W, H);
      new Uint32Array(db.data.buffer).set(master.bump32);
      master.cBump.getContext('2d').putImageData(db, 0, 0);

      master.cRough = document.createElement('canvas');
      master.cRough.width = W; master.cRough.height = H;
      var dr = master.cRough.getContext('2d').createImageData(W, H);
      new Uint32Array(dr.data.buffer).set(master.rough32);
      master.cRough.getContext('2d').putImageData(dr, 0, 0);
    }
    var cColor = document.createElement('canvas');
    cColor.width = W; cColor.height = H;
    var dColor = cColor.getContext('2d').createImageData(W, H);
    var uc = new Uint32Array(dColor.data.buffer);
    var sm = master.shadeMilli;
    var br = baseRGB[0], bg = baseRGB[1], bb = baseRGB[2];

    // Precompute 256-entry shade -> packed RGBA LUT! (Turns 1,048,576 pixel color calcs into 1 array read!)
    var colorLUT = new Uint32Array(1280);
    for (var sv = 850; sv < 1200; sv++) {
      colorLUT[sv] = packRGBA((br * sv) >> 10, (bg * sv) >> 10, (bb * sv) >> 10);
    }

    for (var y = 0; y < H; y++) {
      var sy = (y + offY) & 1023;
      var dstRow = y * W;
      var srcRow = sy * W;
      for (var x = 0; x < W; x++) {
        uc[dstRow + x] = colorLUT[sm[srcRow + ((x + offX) & 1023)]];
      }
    }
    cColor.getContext('2d').putImageData(dColor, 0, 0);

    var map = new THREE.CanvasTexture(cColor);
    var bumpMap = new THREE.CanvasTexture(master.cBump);
    var roughnessMap = new THREE.CanvasTexture(master.cRough);
    var list = [map, bumpMap, roughnessMap];
    for (var i = 0; i < list.length; i++) {
      list[i].wrapS = THREE.RepeatWrapping;
      list[i].wrapT = THREE.RepeatWrapping;
      list[i].repeat.set(repX || 7, repY || 5);
      list[i].needsUpdate = true;
    }
    if (THREE.sRGBEncoding) map.encoding = THREE.sRGBEncoding;
    return { map: map, bumpMap: bumpMap, roughnessMap: roughnessMap };
  }

  // 5. 石灰砂漆喰の上部内壁 (512x512, repeat 2.5x2.0, RGB基準 235,230,221)
  function createLimePlasterWallTextures(THREE) {
    var W = 512, H = 512;
    var p = makeCanvasPair(W, H);
    var uc = p.uColor, ub = p.uBump, ur = p.uRough;
    var GN = 128, GM = GN - 1;
    var trowelGrid1 = bakeFBMGrid(GN, 5, 5, 3, 503);
    var trowelGrid2 = bakeFBMGrid(GN, 15, 15, 2, 523);
    var invW = 1 / W, invH = 1 / H;

    for (var y = 0; y < H; y++) {
      var v = y * invH;
      var rowOff = y * W;
      for (var x = 0; x < W; x++) {
        var u = x * invW;
        var f1 = sampleGrid(trowelGrid1, GM, GN, u, v);
        var f2 = sampleGrid(trowelGrid2, GM, GN, u + f1 * 0.08, v - f1 * 0.06);
        var sandGrit = fastHash(x, y, 541);
        var delta = (f1 - 0.5) * 10 + (f2 - 0.5) * 6 + (sandGrit - 0.5) * 7;

        var pIdx = rowOff + x;
        uc[pIdx] = packRGBA(235 + delta, 230 + delta * 0.96, 221 + delta * 0.90);
        ub[pIdx] = packGray(120 + (f2 - 0.5) * 44 + (sandGrit - 0.5) * 52);
        ur[pIdx] = packGray(218 + (1 - f1) * 18 + sandGrit * 12);
      }
    }
    return finalizeTextureSet(THREE, p, 2.5, 2.0, true);
  }

  // 6. 室内腰壁用・塗装ビーズボード (512x512, repeat 3.5x1.2, RGB基準 94,112,108)
  function createPaintedBeadboardTextures(THREE) {
    var W = 512, H = 512;
    var p = makeCanvasPair(W, H);
    var uc = p.uColor, ub = p.uBump, ur = p.uRough;
    var GN = 64, GM = GN - 1;
    var brushGrid = bakeFBMGrid(GN, 12, 3, 2, 563);

    var profAO = new Float32Array(32);
    var profBump = new Float32Array(32);
    var profRough = new Float32Array(32);
    for (var lx = 0; lx < 32; lx++) {
      if (lx < 3) {
        var tV = Math.abs(lx - 1.3) / 1.4;
        profAO[lx] = 0.68 + 0.28 * tV;
        profBump[lx] = 36 + tV * 105;
        profRough[lx] = 168;
      } else if (lx < 7) {
        var bn = (lx - 4.6) / 2.2;
        var arc = Math.sqrt(Math.max(0, 1 - bn * bn));
        profAO[lx] = 0.88 + 0.16 * arc;
        profBump[lx] = 110 + arc * 82;
        profRough[lx] = 134 + (1 - arc) * 20;
      } else if (lx < 9) {
        var sg = Math.abs(lx - 7.8) / 1.1;
        profAO[lx] = 0.74 + 0.24 * sg;
        profBump[lx] = 54 + sg * 105;
        profRough[lx] = 166;
      } else {
        profAO[lx] = 1.0;
        profBump[lx] = 164;
        profRough[lx] = 148;
      }
    }

    for (var y = 0; y < H; y++) {
      var v = y / H;
      var rowOff = y * W;
      var yb = y >> 3;
      for (var x = 0; x < W; x++) {
        var bIdx = x >> 5;
        var lx2 = x & 31;
        var brush = sampleGrid(brushGrid, GM, GN, x / W, v);
        var fineBrush = fastHash(x, yb, 577) - 0.5;
        var boardVar = ((bIdx * 37) & 7) * 0.008 - 0.028;

        var mult = (1.0 + boardVar + (brush - 0.5) * 0.04 + fineBrush * 0.02) * profAO[lx2];
        var pIdx = rowOff + x;
        uc[pIdx] = packRGBA(94 * mult, 112 * mult, 108 * mult);
        ub[pIdx] = packGray(profBump[lx2] + fineBrush * 12);
        var rv = profRough[lx2] + (0.5 - brush) * 14;
        ur[pIdx] = packGray(rv < 132 ? 132 : (rv > 172 ? 172 : rv));
      }
    }
    return finalizeTextureSet(THREE, p, 3.5, 1.2, true);
  }

  // 7. 屋外ガーデン石垣専用・自然石積み (512x512, repeat 3.0x1.5)
  function createGardenStoneTextures(THREE) {
    var W = 512, H = 512;
    var p = makeCanvasPair(W, H);
    var uc = p.uColor, ub = p.uBump, ur = p.uRough;
    var GN = 128, GM = GN - 1;
    var stoneGrid = bakeFBMGrid(GN, 10, 10, 3, 593);
    var warpGrid = bakeFBMGrid(GN, 6, 6, 2, 601);
    var invW = 1 / W, invH = 1 / H;

    for (var y = 0; y < H; y++) {
      var v = y * invH;
      var rowOff = y * W;
      for (var x = 0; x < W; x++) {
        var u = x * invW;
        var warp = sampleGrid(warpGrid, GM, GN, u, v) - 0.5;
        var mineral = sampleGrid(stoneGrid, GM, GN, u, v);
        var grit = fastHash(x >> 1, y >> 1, 613);

        var ry = (v + warp * 0.055) * 6.0 + 12.0;
        var rIdx = ry | 0;
        var fy = ry - rIdx;
        var rowStagger = fastHash(rIdx, 7, 617);
        var colScale = 3.0 + (rIdx & 1);
        var ux = (u + rowStagger + warp * 0.07) * colScale + 12.0;
        var cIdx = ux | 0;
        var fx = ux - cIdx;

        var mY = (fy < 0.5 ? fy : 1 - fy) * 14.0;
        var mX = (fx < 0.5 ? fx : 1 - fx) * 11.0;
        var mortar = mY < mX ? mY : mX;

        var r, g, b, bump, rough;
        if (mortar < 0.52) {
          var mShade = 0.62 + mortar * 0.35;
          r = (92 + grit * 14) * mShade;
          g = (92 + grit * 14) * mShade;
          b = (86 + grit * 12) * mShade;
          bump = 30 + mortar * 45;
          rough = 238;
        } else {
          var stoneTone = 0.82 + 0.34 * fastHash(cIdx, rIdx, 631);
          var moss = fastHash(cIdx + 19, rIdx + 5, 641) > 0.62 ? Math.max(0, mineral - 0.42) * 0.75 : 0;
          var edgeRound = Math.min(1, (mortar - 0.52) * 2.1);
          var er = 0.78 + 0.22 * edgeRound;
          r = (118 * stoneTone + (mineral - 0.5) * 28 + grit * 10 - moss * 26) * er;
          g = (116 * stoneTone + (mineral - 0.5) * 26 + grit * 10 + moss * 18) * er;
          b = (108 * stoneTone + (mineral - 0.5) * 24 + grit * 9 - moss * 22) * er;
          bump = 115 + edgeRound * 55 + mineral * 45 + grit * 20;
          rough = 186 + (1 - mineral) * 38 + moss * 18;
        }

        var pIdx = rowOff + x;
        uc[pIdx] = packRGBA(r, g, b);
        ub[pIdx] = packGray(bump);
        ur[pIdx] = packGray(rough);
      }
    }
    return finalizeTextureSet(THREE, p, 3.0, 1.5, true);
  }

  // 8. 前景ランドリーバスケット用・ラタン（籐）網代編み (512x512, repeat 3.0x2.0)
  function createWickerRattanTextures(THREE) {
    var W = 512, H = 512;
    var p = makeCanvasPair(W, H);
    var uc = p.uColor, ub = p.uBump, ur = p.uRough;
    var sin32 = new Float32Array(32);
    var sin16 = new Float32Array(16);
    for (var i = 0; i < 32; i++) sin32[i] = Math.sin(((i + 0.5) / 32) * Math.PI);
    for (var j = 0; j < 16; j++) sin16[j] = Math.sin(((j + 0.5) / 16) * Math.PI);

    for (var y = 0; y < H; y++) {
      var row = y >> 4;
      var ly = y & 15;
      var fy = (ly + 0.5) / 16;
      var rowOff = y * W;
      for (var x = 0; x < W; x++) {
        var col = x >> 5;
        var lx = x & 31;
        var fx = (lx + 0.5) / 32;
        var horizOver = ((row + col) & 1) === 0;

        var heightVal, fiber, strandTone;
        if (horizOver) {
          heightVal = (0.35 + 0.65 * sin32[lx]) * Math.sqrt(sin16[ly]);
          fiber = fastHash(x >> 2, y, 653) - 0.5;
          strandTone = 0.90 + 0.20 * fastHash(row, col, 659);
        } else {
          heightVal = (0.28 + 0.62 * sin16[ly]) * Math.sqrt(sin32[lx]);
          fiber = fastHash(x, y >> 2, 661) - 0.5;
          strandTone = 0.84 + 0.20 * fastHash(col + 17, row, 673);
        }

        var edgeGap = Math.min(fy, 1 - fy, fx * 1.4, (1 - fx) * 1.4);
        var ao = edgeGap < 0.11 ? (0.42 + (edgeGap / 0.11) * 0.58) : (0.58 + 0.46 * heightVal);
        var shade = strandTone * ao + fiber * 0.08;
        var bump = 45 + clamp01(heightVal * (edgeGap < 0.09 ? 0.4 : 1.0)) * 180;
        var rough = 95 + (1 - heightVal) * 48 + Math.abs(fiber) * 14;
        if (rough < 95) rough = 95; else if (rough > 155) rough = 155;

        var pIdx = rowOff + x;
        uc[pIdx] = packRGBA(156 * shade, 112 * shade, 64 * shade);
        ub[pIdx] = packGray(bump);
        ur[pIdx] = packGray(rough);
      }
    }
    return finalizeTextureSet(THREE, p, 3.0, 2.0, true);
  }

  // 9. 床敷き平織りコットンラグ (512x512, repeat 1.0x1.0)
  function createWovenRugTextures(THREE) {
    var W = 512, H = 512;
    var p = makeCanvasPair(W, H);
    var uc = p.uColor, ub = p.uBump, ur = p.uRough;
    var GN = 64, GM = GN - 1;
    var cottonVar = bakeFBMGrid(GN, 6, 6, 2, 683);

    for (var y = 0; y < H; y++) {
      var v = y / H;
      var ribWave = 0.5 + 0.5 * Math.sin((y / 3.0) * Math.PI * 2);
      var dv = v < 0.5 ? v : (1 - v);
      var isSideTrim = (dv < 0.022);
      var rowOff = y * W;
      var y3 = (y / 3) | 0;

      for (var x = 0; x < W; x++) {
        var u = x / W;
        var macro = sampleGrid(cottonVar, GM, GN, u, v);
        var slub = fastHash(x >> 2, y >> 1, 691) - 0.5;
        var knot = (((x >> 1) + y3) & 1) ? 0.05 : -0.05;

        var du = u < 0.5 ? u : (1 - u);
        var isBand = (du > 0.045 && du < 0.088) || (du > 0.112 && du < 0.132);
        var indigoMix = isBand ? (((x + y) & 3) === 0 ? 0.78 : 1.0) : (isSideTrim ? 0.55 : 0.0);

        var br = 214 * (1 - indigoMix) + 52 * indigoMix;
        var bg = 206 * (1 - indigoMix) + 74 * indigoMix;
        var bb = 192 * (1 - indigoMix) + 98 * indigoMix;
        var shade = 0.92 + ribWave * 0.10 + knot + slub * 0.05 + (macro - 0.5) * 0.05;

        var pIdx = rowOff + x;
        uc[pIdx] = packRGBA(br * shade, bg * shade, bb * shade);
        ub[pIdx] = packGray(96 + ribWave * 98 + knot * 220 + slub * 24);
        ur[pIdx] = packGray(215 + (1 - ribWave) * 24 + Math.abs(slub) * 10);
      }
    }
    return finalizeTextureSet(THREE, p, 1.0, 1.0, true);
  }

  // 10. 透明ガラス用・微細結露バンプ＆ラフネスマップ (512x512, 不透明青着色厳禁)
  function createClearGlassDropletsTextures(THREE) {
    var W = 512, H = 512;
    var p = makeCanvasPair(W, H);
    var uc = p.uColor, ub = p.uBump, ur = p.uRough;
    var GN = 64, GM = GN - 1;
    var mistGrid = bakeFBMGrid(GN, 6, 6, 2, 701);
    var white32 = packRGBA(254, 254, 255);

    for (var y = 0; y < H; y++) {
      var v = y / H;
      var cy = y >> 4;
      var lyBase = (y & 15) * 0.0625;
      var rowOff = y * W;

      for (var x = 0; x < W; x++) {
        var cx = x >> 4;
        var hasDrop = fastHash(cx, cy, 733) > 0.62;
        var dropDome = 0;
        if (hasDrop) {
          var lx = (x & 15) * 0.0625 - (0.25 + 0.5 * fastHash(cx, cy, 719));
          var ly = lyBase - (0.25 + 0.5 * fastHash(cx, cy, 727));
          var r2 = lx * lx + ly * ly;
          if (r2 < 0.08) dropDome = Math.sqrt(1 - r2 * 12.5);
        }
        var mist = sampleGrid(mistGrid, GM, GN, x / W, v);
        var pIdx = rowOff + x;
        uc[pIdx] = white32;
        ub[pIdx] = packGray(128 + dropDome * 110 + (mist - 0.5) * 10);
        ur[pIdx] = packGray(dropDome > 0.05 ? 6 : (10 + Math.max(0, mist - 0.45) * 68));
      }
    }
    return finalizeTextureSet(THREE, p, 1.5, 1.5, false);
  }

  // 11. 3D湯気用ソフトクラウド透過マップ (256x256)
  function createSteamPuffAlphaTexture(THREE) {
    var S = 256;
    var cAlpha = document.createElement('canvas');
    cAlpha.width = S;
    cAlpha.height = S;
    var ctx = cAlpha.getContext('2d');
    var img = ctx.createImageData(S, S);
    var u32 = new Uint32Array(img.data.buffer);
    var GN = 64, GM = GN - 1;
    var cloudGrid = bakeFBMGrid(GN, 4, 4, 3, 751);

    for (var y = 0; y < S; y++) {
      var ny = (y / S) * 2 - 1;
      var rowOff = y * S;
      for (var x = 0; x < S; x++) {
        var nx = (x / S) * 2 - 1;
        var r = Math.sqrt(nx * nx + ny * ny);
        var fbm = sampleGrid(cloudGrid, GM, GN, x / S, y / S);
        var warpedR = r + (fbm - 0.5) * 0.28 * r;
        var falloff = 1.0 - clamp01(warpedR / 0.92);
        var soft = falloff * falloff * (3 - 2 * falloff) * (0.72 + 0.28 * fbm);
        u32[rowOff + x] = packGray(soft * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
    var tex = new THREE.CanvasTexture(cAlpha);
    tex.needsUpdate = true;
    return tex;
  }

  // 12. 異方性ヘアライン研磨スチール ＆ サテン真鍮 (512x512)
  function createBrushedMetalTextures(THREE, isBrass) {
    var W = 512, H = 512;
    var p = makeCanvasPair(W, H);
    var uc = p.uColor, ub = p.uBump, ur = p.uRough;
    var GN = 64, GM = GN - 1;
    var sheenGrid = bakeFBMGrid(GN, 4, 8, 2, isBrass ? 457 : 463);
    var invW = 1 / W, invH = 1 / H;

    for (var y = 0; y < H; y++) {
      var v = y * invH;
      var brushLine = fastHash(3, y, isBrass ? 401 : 419);
      var rowOff = y * W;
      for (var x = 0; x < W; x++) {
        var aniso = fastHash(x >> 4, y, isBrass ? 431 : 443);
        var sheen = sampleGrid(sheenGrid, GM, GN, x * invW, v);
        var streak = 0.55 * brushLine + 0.45 * aniso;

        var pIdx = rowOff + x;
        if (isBrass) {
          var bt = 0.90 + streak * 0.16 + (sheen - 0.5) * 0.08;
          uc[pIdx] = packRGBA(212 * bt, 168 * bt, 86 * bt);
          ur[pIdx] = packGray(44 + (1 - streak) * 44);
        } else {
          var st = 0.92 + streak * 0.14 + (sheen - 0.5) * 0.06;
          uc[pIdx] = packRGBA(208 * st, 215 * st, 224 * st);
          ur[pIdx] = packGray(24 + (1 - streak) * 38);
        }
        ub[pIdx] = packGray(118 + streak * 32);
      }
    }
    return finalizeTextureSet(THREE, p, 1.5, 1.5, true);
  }

  // 13. 観葉植物葉脈・素焼きテラコッタ・庭芝土 (512x512)
  function createBotanicalAndEarthTextures(THREE, mode) {
    var W = 512, H = 512;
    var p = makeCanvasPair(W, H);
    var uc = p.uColor, ub = p.uBump, ur = p.uRough;
    var GN = 128, GM = GN - 1;
    var seed = mode === 'terracotta' ? 709 : (mode === 'meadow' ? 739 : 757);
    var fbmGrid = bakeFBMGrid(GN, mode === 'meadow' ? 8 : 10, mode === 'meadow' ? 8 : 10, 3, seed);
    var invW = 1 / W, invH = 1 / H;

    for (var y = 0; y < H; y++) {
      var v = y * invH;
      var rowOff = y * W;
      for (var x = 0; x < W; x++) {
        var u = x * invW;
        var fbm = sampleGrid(fbmGrid, GM, GN, u, v);
        var micro = fastHash(x >> 1, y >> 1, 727);
        var r, g, b, bump, rough;

        if (mode === 'terracotta') {
          var throwRing = 0.5 + 0.5 * Math.sin((v * 26 + (fbm - 0.5) * 0.8) * Math.PI * 2);
          var efflo = (fbm > 0.63 && micro > 0.68) ? (fbm - 0.63) * 1.4 : 0;
          r = 166 + (fbm - 0.5) * 28 + throwRing * 10 + efflo * 58;
          g = 86 + (fbm - 0.5) * 18 + throwRing * 6 + efflo * 56;
          b = 56 + (fbm - 0.5) * 14 + throwRing * 4 + efflo * 52;
          bump = 116 + throwRing * 36 + (micro - 0.5) * 34 + efflo * 26;
          rough = 185 + (1 - throwRing) * 25 + efflo * 20;
        } else if (mode === 'meadow') {
          var grassBlade = fastHash(x, y >> 1, 787) - 0.5;
          r = 66 + fbm * 42 + grassBlade * 16;
          g = 118 + fbm * 54 + grassBlade * 22;
          b = 52 + fbm * 24 + grassBlade * 10;
          bump = 112 + fbm * 58 + grassBlade * 44;
          rough = 192 + (1 - fbm) * 40;
        } else {
          var distMid = Math.abs(u - 0.5);
          var midrib = distMid < 0.045 ? (1 - distMid / 0.045) : 0;
          var latCoord = v * 11.0 - distMid * 1.9 + 10.0;
          var latDist = Math.abs((latCoord - (latCoord | 0)) - 0.5) * 2;
          var lateralVein = latDist > 0.78 ? ((latDist - 0.78) * 4.545) * (1 - distMid * 1.3) : 0;
          if (lateralVein < 0) lateralVein = 0;
          var veinLift = midrib > lateralVein * 0.75 ? midrib : lateralVein * 0.75;
          r = 44 + fbm * 24 + veinLift * 36;
          g = 114 + fbm * 40 + veinLift * 48;
          b = 52 + fbm * 18 + veinLift * 20;
          bump = 116 + veinLift * 88 + (micro - 0.5) * 14;
          rough = 64 + (1 - fbm) * 32 + veinLift * 22;
        }

        var pIdx = rowOff + x;
        uc[pIdx] = packRGBA(r, g, b);
        ub[pIdx] = packGray(bump);
        ur[pIdx] = packGray(rough);
      }
    }
    return finalizeTextureSet(THREE, p, mode === 'meadow' ? 4 : 1, mode === 'meadow' ? 4 : 1, true);
  }

  function createContactAOTexture(THREE) {
    var S = 256;
    var canvas = document.createElement('canvas');
    canvas.width = S;
    canvas.height = S;
    var ctx = canvas.getContext('2d');
    var grad = ctx.createRadialGradient(S * 0.5, S * 0.5, S * 0.03, S * 0.5, S * 0.5, S * 0.49);
    grad.addColorStop(0.0, 'rgba(15, 10, 6, 0.78)');
    grad.addColorStop(0.42, 'rgba(18, 12, 8, 0.40)');
    grad.addColorStop(0.76, 'rgba(20, 14, 9, 0.11)');
    grad.addColorStop(1.0, 'rgba(20, 14, 9, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, S, S);
    var tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }

  function createTeardropAOTexture(THREE) {
    var S = 256;
    var canvas = document.createElement('canvas');
    canvas.width = S;
    canvas.height = S;
    var ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, S, S);
    for (var layer = 0; layer < 8; layer++) {
      var t = layer / 7;
      var sc = 1.0 - t * 0.52;
      var alpha = 0.09 + t * 0.055;
      ctx.save();
      ctx.translate(S * 0.48, S * 0.5);
      ctx.scale(sc, sc);
      ctx.beginPath();
      ctx.moveTo(-S * 0.36, -S * 0.25);
      ctx.quadraticCurveTo(-S * 0.40, 0, -S * 0.36, S * 0.25);
      ctx.quadraticCurveTo(-S * 0.04, S * 0.30, S * 0.44, 0);
      ctx.quadraticCurveTo(-S * 0.04, -S * 0.30, -S * 0.36, -S * 0.25);
      ctx.closePath();
      ctx.fillStyle = 'rgba(14, 10, 7, ' + alpha.toFixed(3) + ')';
      ctx.fill();
      ctx.restore();
    }
    var tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }

  function createLinearCornerAOTexture(THREE) {
    var S = 128;
    var canvas = document.createElement('canvas');
    canvas.width = S;
    canvas.height = S;
    var ctx = canvas.getContext('2d');
    var grad = ctx.createLinearGradient(0, S, 0, 0);
    grad.addColorStop(0.0, 'rgba(14, 11, 8, 0.72)');
    grad.addColorStop(0.35, 'rgba(16, 13, 10, 0.34)');
    grad.addColorStop(0.72, 'rgba(18, 15, 12, 0.09)');
    grad.addColorStop(1.0, 'rgba(18, 15, 12, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, S, S);
    var tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  function applyMaxAnisotropy(renderer, texBundle) {
    if (!renderer || !renderer.capabilities || !texBundle) return;
    var maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);
    var keys = Object.keys(texBundle);
    for (var i = 0; i < keys.length; i++) {
      var entry = texBundle[keys[i]];
      if (!entry) continue;
      if (entry.isTexture) {
        entry.anisotropy = maxAniso;
        entry.needsUpdate = true;
      } else {
        var subKeys = ['map', 'bumpMap', 'roughnessMap', 'alphaMap'];
        for (var j = 0; j < subKeys.length; j++) {
          var sub = entry[subKeys[j]];
          if (sub && sub.isTexture) {
            sub.anisotropy = maxAniso;
            sub.needsUpdate = true;
          }
        }
      }
    }
  }

  function buildAll(THREE) {
    var masterLinen = buildMasterLinenField();
    var glassSet = createClearGlassDropletsTextures(THREE);
    return {
      woodFloor: createWoodFloorTextures(THREE),
      ironingPadCover: createIroningPadCoverTextures(THREE),
      timber: createTimberFurnitureTextures(THREE),
      linenSmall: instantiateLinenFromMaster(THREE, masterLinen, [246, 243, 236], 7, 5, 0, 0),
      linenBed: instantiateLinenFromMaster(THREE, masterLinen, [236, 243, 249], 10, 7, 317, 193),
      linenCurtain: instantiateLinenFromMaster(THREE, masterLinen, [244, 234, 214], 8, 10, 619, 541),
      plasterWall: createLimePlasterWallTextures(THREE),
      paintedBeadboard: createPaintedBeadboardTextures(THREE),
      stoneWainscot: createGardenStoneTextures(THREE),
      wickerRattan: createWickerRattanTextures(THREE),
      wovenRug: createWovenRugTextures(THREE),
      clearGlassDroplets: glassSet,
      waterGlass: glassSet,
      steamPuffAlpha: createSteamPuffAlphaTexture(THREE),
      steelMetal: createBrushedMetalTextures(THREE, false),
      brassMetal: createBrushedMetalTextures(THREE, true),
      leafFoliage: createBotanicalAndEarthTextures(THREE, 'leaf'),
      terracotta: createBotanicalAndEarthTextures(THREE, 'terracotta'),
      meadowGround: createBotanicalAndEarthTextures(THREE, 'meadow'),
      contactAO: createContactAOTexture(THREE),
      teardropAO: createTeardropAOTexture(THREE),
      linearCornerAO: createLinearCornerAOTexture(THREE)
    };
  }

  return {
    buildAll: buildAll,
    applyMaxAnisotropy: applyMaxAnisotropy
  };
});
