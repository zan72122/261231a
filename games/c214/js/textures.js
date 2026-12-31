/**
 * textures.js
 * 高速プロシージャルテクスチャ生成モジュール（全13セット合計 < 180ms）
 * - 地面（オーク無垢フローリング）: 1024x1024 (map / bumpMap / roughnessMap)
 * - 家具木材（シダー・チェリー木目）: 512x512 (map / bumpMap / roughnessMap)
 * - 布（高密度リネン平織り×3色調）: 512x512 (map / bumpMap / roughnessMap)
 * - 金属（ヘアライン鋼・サテン真鍮）: 512x512 (map / bumpMap / roughnessMap)
 * - 石・漆喰レンガ壁（砂漆喰・腰壁石積み）: 512x512 (map / bumpMap / roughnessMap)
 * - 水面・結露ガラス: 512x512 (map / bumpMap / roughnessMap)
 * - 草土・観葉植物葉脈・テラコッタ素焼き: 512x512 (map / bumpMap / roughnessMap)
 * - 接地部接触影（Contact AO）用グラデーションマップ: 256x256
 */
(function (root, factory) {
  root.ProceduralTextures = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var SIN_SIZE = 2048;
  var SIN_MASK = SIN_SIZE - 1;
  var SIN_LUT = new Float32Array(SIN_SIZE);
  for (var s = 0; s < SIN_SIZE; s++) {
    SIN_LUT[s] = 0.5 + 0.5 * Math.sin((s / SIN_SIZE) * Math.PI * 2);
  }

  function fastWave01(cycles) {
    return SIN_LUT[(Math.floor(cycles * SIN_SIZE) & SIN_MASK)];
  }

  function clampByte(v) {
    return v < 0 ? 0 : (v > 255 ? 255 : (v | 0));
  }

  function hash2(x, y, seed) {
    var h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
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

  // 周期FBMを高速グリッド(gridN x gridN)に事前焼き込みし、512/1024解像度でバイリニア補間参照する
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

  function sampleGrid(grid, gridMask, gridN, u, v) {
    var gx = u * gridN;
    var gy = v * gridN;
    var x0 = gx | 0;
    var y0 = gy | 0;
    var fx = gx - x0;
    var fy = gy - y0;
    x0 &= gridMask;
    y0 &= gridMask;
    var x1 = (x0 + 1) & gridMask;
    var y1 = (y0 + 1) & gridMask;
    var r0 = y0 * gridN;
    var r1 = y1 * gridN;
    var a = grid[r0 + x0];
    var b = grid[r0 + x1];
    var c = grid[r1 + x0];
    var d = grid[r1 + x1];
    return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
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
    return {
      cColor: cColor,
      cBump: cBump,
      cRough: cRough,
      dColor: cColor.getContext('2d').createImageData(w, h),
      dBump: cBump.getContext('2d').createImageData(w, h),
      dRough: cRough.getContext('2d').createImageData(w, h)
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

  // 1. 地面：オーク無垢フローリング (1024x1024)
  function createWoodFloorTextures(THREE) {
    var W = 1024, H = 1024;
    var p = makeCanvasPair(W, H);
    var dc = p.dColor.data, db = p.dBump.data, dr = p.dRough.data;
    var GN = 128, GM = GN - 1;
    var fbmGrid = bakeFBMGrid(GN, 6, 24, 3, 107);
    var planksY = 8;
    var invW = 1 / W, invH = 1 / H;

    for (var y = 0; y < H; y++) {
      var v = y * invH;
      var plankRow = (v * planksY) | 0;
      var rowFrac = v * planksY - plankRow;
      var rowOffset = (plankRow & 1) * 0.5 + ((plankRow * 0.27) % 1);
      var seamY = rowFrac < 0.5 ? rowFrac : (1 - rowFrac);

      for (var x = 0; x < W; x++) {
        var u = x * invW;
        var uShift = u + rowOffset;
        if (uShift >= 1) uShift -= 1;
        var plankCol = (uShift * 2) | 0;
        var colFrac = uShift * 2 - plankCol;
        var seamX = colFrac < 0.5 ? colFrac : (1 - colFrac);
        var sY = seamY * 95, sX = seamX * 150;
        var seamMask = sY < sX ? sY : sX;
        if (seamMask > 1) seamMask = 1;

        var n = sampleGrid(fbmGrid, GM, GN, uShift, v);
        var fine = hash2((x >> 1), (y >> 2), 97);
        var ring = fastWave01(rowFrac * 6.5 + n * 5.2);
        var plankTone = 0.84 + 0.26 * hash2(plankCol, plankRow, 91);
        var mFactor = 0.35 + 0.65 * seamMask;

        var r = (118 * plankTone + ring * 26 + fine * 12) * mFactor;
        var g = (74 * plankTone + ring * 18 + fine * 8) * mFactor;
        var b = (42 * plankTone + ring * 10 + fine * 5) * mFactor;

        var bump = (seamMask < 0.75) ? (40 + seamMask * 120) : (128 + ring * 38 + fine * 28);
        var rough = (seamMask < 0.75) ? 235 : (105 + (1 - ring) * 58 + fine * 24);

        var idx = (y * W + x) << 2;
        dc[idx] = clampByte(r); dc[idx + 1] = clampByte(g); dc[idx + 2] = clampByte(b); dc[idx + 3] = 255;
        var bv = clampByte(bump), rv = clampByte(rough);
        db[idx] = bv; db[idx + 1] = bv; db[idx + 2] = bv; db[idx + 3] = 255;
        dr[idx] = rv; dr[idx + 1] = rv; dr[idx + 2] = rv; dr[idx + 3] = 255;
      }
    }
    return finalizeTextureSet(THREE, p, 2.6, 2.6, true);
  }

  // 2. 木材家具：チェリー＆シダー天然木 (512x512)
  function createTimberFurnitureTextures(THREE) {
    var W = 512, H = 512;
    var p = makeCanvasPair(W, H);
    var dc = p.dColor.data, db = p.dBump.data, dr = p.dRough.data;
    var GN = 128, GM = GN - 1;
    var fbmGrid = bakeFBMGrid(GN, 4, 16, 3, 203);
    var invW = 1 / W, invH = 1 / H;

    for (var y = 0; y < H; y++) {
      var v = y * invH;
      for (var x = 0; x < W; x++) {
        var u = x * invW;
        var warp = sampleGrid(fbmGrid, GM, GN, u, v);
        var streak = hash2(x >> 1, y >> 3, 211);
        var grain = fastWave01(u * 14 + warp * 4.5);

        var idx = (y * W + x) << 2;
        dc[idx] = clampByte(142 + grain * 32 + streak * 14);
        dc[idx + 1] = clampByte(92 + grain * 22 + streak * 9);
        dc[idx + 2] = clampByte(54 + grain * 12 + streak * 6);
        dc[idx + 3] = 255;
        var bv = clampByte(118 + grain * 42 + streak * 32);
        var rv = clampByte(96 + (1 - grain) * 52 + streak * 22);
        db[idx] = bv; db[idx + 1] = bv; db[idx + 2] = bv; db[idx + 3] = 255;
        dr[idx] = rv; dr[idx + 1] = rv; dr[idx + 2] = rv; dr[idx + 3] = 255;
      }
    }
    return finalizeTextureSet(THREE, p, 1.5, 1.5, true);
  }

  // 3. 布：高密度リネン織目テクスチャ (512x512)
  function createLinenClothTextures(THREE, baseRGB, repeatScale, seedOffset) {
    var W = 512, H = 512;
    var p = makeCanvasPair(W, H);
    var dc = p.dColor.data, db = p.dBump.data, dr = p.dRough.data;
    var br = baseRGB[0], bg = baseRGB[1], bb = baseRGB[2];
    var GN = 64, GM = GN - 1;
    var macroGrid = bakeFBMGrid(GN, 8, 8, 2, 331 + (seedOffset || 0));
    var slubXArr = new Float32Array(W);
    var slubYArr = new Float32Array(H);
    var waveArr = new Float32Array(W);
    for (var i = 0; i < W; i++) {
      slubXArr[i] = tileNoise((i / W) * 64, 0.5, 64, 4, 313 + (seedOffset || 0));
      slubYArr[i] = tileNoise(0.5, (i / H) * 64, 4, 64, 307 + (seedOffset || 0));
      waveArr[i] = 0.5 + 0.5 * Math.sin(i * (Math.PI * 0.5));
    }
    var invW = 1 / W, invH = 1 / H;

    for (var y = 0; y < H; y++) {
      var v = y * invH;
      var weftWave = waveArr[y];
      var slubY = slubYArr[y];
      var yHalf = y >> 1;
      for (var x = 0; x < W; x++) {
        var u = x * invW;
        var slubX = slubXArr[x];
        var macro = sampleGrid(macroGrid, GM, GN, u, v);
        var checker = ((x >> 1) + yHalf) & 1;
        var weave = checker ? (waveArr[x] * 0.75 + slubX * 0.25) : (weftWave * 0.75 + slubY * 0.25);
        var shade = 0.88 + weave * 0.14 + (macro - 0.5) * 0.06;

        var idx = (y * W + x) << 2;
        dc[idx] = clampByte(br * shade);
        dc[idx + 1] = clampByte(bg * shade);
        dc[idx + 2] = clampByte(bb * shade);
        dc[idx + 3] = 255;
        var bv = clampByte(92 + weave * 115 + (slubX - 0.5) * 26);
        var rv = clampByte(158 + (1 - weave) * 58);
        db[idx] = bv; db[idx + 1] = bv; db[idx + 2] = bv; db[idx + 3] = 255;
        dr[idx] = rv; dr[idx + 1] = rv; dr[idx + 2] = rv; dr[idx + 3] = 255;
      }
    }
    var rep = repeatScale || 6;
    return finalizeTextureSet(THREE, p, rep, rep, true);
  }

  // 4. 金属：ヘアライン仕上げスチール＆サテン真鍮 (512x512)
  function createBrushedMetalTextures(THREE, isBrass) {
    var W = 512, H = 512;
    var p = makeCanvasPair(W, H);
    var dc = p.dColor.data, db = p.dBump.data, dr = p.dRough.data;
    var GN = 64, GM = GN - 1;
    var sheenGrid = bakeFBMGrid(GN, 4, 8, 2, isBrass ? 457 : 463);
    var invW = 1 / W, invH = 1 / H;

    for (var y = 0; y < H; y++) {
      var v = y * invH;
      var brushLine = hash2(3, y, isBrass ? 401 : 419);
      for (var x = 0; x < W; x++) {
        var u = x * invW;
        var aniso = hash2(x >> 4, y, isBrass ? 431 : 443);
        var sheen = sampleGrid(sheenGrid, GM, GN, u, v);
        var streak = 0.55 * brushLine + 0.45 * aniso;

        var r, g, b, rough;
        if (isBrass) {
          r = 186 + streak * 42 + sheen * 18;
          g = 142 + streak * 34 + sheen * 14;
          b = 64 + streak * 22 + sheen * 8;
          rough = 58 + (1 - streak) * 54;
        } else {
          r = 172 + streak * 48 + sheen * 16;
          g = 180 + streak * 48 + sheen * 16;
          b = 190 + streak * 48 + sheen * 18;
          rough = 42 + (1 - streak) * 52;
        }
        var idx = (y * W + x) << 2;
        dc[idx] = clampByte(r); dc[idx + 1] = clampByte(g); dc[idx + 2] = clampByte(b); dc[idx + 3] = 255;
        var bv = clampByte(116 + streak * 36), rv = clampByte(rough);
        db[idx] = bv; db[idx + 1] = bv; db[idx + 2] = bv; db[idx + 3] = 255;
        dr[idx] = rv; dr[idx + 1] = rv; dr[idx + 2] = rv; dr[idx + 3] = 255;
      }
    }
    return finalizeTextureSet(THREE, p, 1.5, 1.5, true);
  }

  // 5. 石・漆喰レンガ壁：砂漆喰と石積み腰壁 (512x512)
  function createPlasterStoneWallTextures(THREE, isStoneBrick) {
    var W = 512, H = 512;
    var p = makeCanvasPair(W, H);
    var dc = p.dColor.data, db = p.dBump.data, dr = p.dRough.data;
    var GN = 128, GM = GN - 1;
    var minGrid = bakeFBMGrid(GN, 16, 16, 3, 503);
    var invW = 1 / W, invH = 1 / H;

    for (var y = 0; y < H; y++) {
      var v = y * invH;
      for (var x = 0; x < W; x++) {
        var u = x * invW;
        var mineral = sampleGrid(minGrid, GM, GN, u, v);
        var grit = hash2(x >> 1, y >> 1, 521);
        var r, g, b, bump, rough;

        if (isStoneBrick) {
          var ry = v * 8;
          var rIdx = ry | 0;
          var fy = ry - rIdx;
          var ux = (u + (rIdx & 1) * 0.5) * 4;
          var cIdx = ux | 0;
          var fx = ux - cIdx;
          var mY = (fy < 0.5 ? fy : 1 - fy) * 18;
          var mX = (fx < 0.5 ? fx : 1 - fx) * 14;
          var mortar = mY < mX ? mY : mX;
          if (mortar > 1) mortar = 1;
          var blockTint = 0.82 + 0.30 * hash2(cIdx, rIdx, 541);

          if (mortar < 0.55) {
            r = 128 + grit * 22; g = 116 + grit * 20; b = 102 + grit * 18;
            bump = 62 + mortar * 70; rough = 232;
          } else {
            r = (112 + mineral * 34 + grit * 14) * blockTint;
            g = (92 + mineral * 28 + grit * 12) * blockTint;
            b = (74 + mineral * 22 + grit * 10) * blockTint;
            bump = 132 + mineral * 54 + grit * 30;
            rough = 175 + (1 - mineral) * 45;
          }
        } else {
          var trowel = fastWave01(u * 3 + v * 2 + mineral * 2.6);
          r = 184 + mineral * 26 + trowel * 12 + grit * 8;
          g = 162 + mineral * 22 + trowel * 10 + grit * 7;
          b = 132 + mineral * 18 + trowel * 8 + grit * 6;
          bump = 114 + mineral * 40 + grit * 34;
          rough = 188 + (1 - trowel) * 38;
        }

        var idx = (y * W + x) << 2;
        dc[idx] = clampByte(r); dc[idx + 1] = clampByte(g); dc[idx + 2] = clampByte(b); dc[idx + 3] = 255;
        var bv = clampByte(bump), rv = clampByte(rough);
        db[idx] = bv; db[idx + 1] = bv; db[idx + 2] = bv; db[idx + 3] = 255;
        dr[idx] = rv; dr[idx + 1] = rv; dr[idx + 2] = rv; dr[idx + 3] = 255;
      }
    }
    return finalizeTextureSet(THREE, p, isStoneBrick ? 3.0 : 2.5, isStoneBrick ? 1.5 : 2.0, true);
  }

  // 6. 水面・水差し＆窓結露ガラス (512x512)
  function createWaterGlassTextures(THREE) {
    var W = 512, H = 512;
    var p = makeCanvasPair(W, H);
    var dc = p.dColor.data, db = p.dBump.data, dr = p.dRough.data;
    var GN = 128, GM = GN - 1;
    var g1 = bakeFBMGrid(GN, 10, 10, 3, 607);
    var g2 = bakeFBMGrid(GN, 14, 14, 2, 619);
    var invW = 1 / W, invH = 1 / H;

    for (var y = 0; y < H; y++) {
      var v = y * invH;
      for (var x = 0; x < W; x++) {
        var u = x * invW;
        var n1 = sampleGrid(g1, GM, GN, u, v);
        var n2 = sampleGrid(g2, GM, GN, u, v);
        var diff = 1 - Math.abs(n1 - n2) * 2.2;
        var caustic = diff > 0 ? diff * diff : 0;
        var dew = hash2(x >> 2, y >> 2, 631);
        var drop = dew > 0.78 ? (dew - 0.78) * 4.2 : 0;

        var idx = (y * W + x) << 2;
        dc[idx] = clampByte(82 + caustic * 78 + drop * 65);
        dc[idx + 1] = clampByte(148 + caustic * 76 + drop * 55);
        dc[idx + 2] = clampByte(178 + caustic * 68 + drop * 45);
        dc[idx + 3] = 255;
        var bv = clampByte(112 + caustic * 64 + drop * 78);
        var rv = clampByte(24 + (1 - caustic) * 32 + drop * 48);
        db[idx] = bv; db[idx + 1] = bv; db[idx + 2] = bv; db[idx + 3] = 255;
        dr[idx] = rv; dr[idx + 1] = rv; dr[idx + 2] = rv; dr[idx + 3] = 255;
      }
    }
    return finalizeTextureSet(THREE, p, 1.5, 1.5, true);
  }

  // 7. 草・観葉植物葉＆テラコッタ土器・庭土 (512x512)
  function createBotanicalAndEarthTextures(THREE, mode) {
    var W = 512, H = 512;
    var p = makeCanvasPair(W, H);
    var dc = p.dColor.data, db = p.dBump.data, dr = p.dRough.data;
    var GN = 128, GM = GN - 1;
    var seed = mode === 'terracotta' ? 709 : (mode === 'meadow' ? 739 : 757);
    var fbmGrid = bakeFBMGrid(GN, mode === 'meadow' ? 6 : 12, mode === 'meadow' ? 6 : 12, 3, seed);
    var invW = 1 / W, invH = 1 / H;

    for (var y = 0; y < H; y++) {
      var v = y * invH;
      for (var x = 0; x < W; x++) {
        var u = x * invW;
        var fbm = sampleGrid(fbmGrid, GM, GN, u, v);
        var micro = hash2(x >> 1, y >> 1, 727);
        var r, g, b, bump, rough;

        if (mode === 'terracotta') {
          var band = fastWave01(v * 8 + fbm);
          r = 152 + fbm * 34 + band * 12 + micro * 10;
          g = 72 + fbm * 20 + band * 7 + micro * 6;
          b = 44 + fbm * 14 + band * 4 + micro * 5;
          bump = 115 + fbm * 42 + micro * 45;
          rough = 178 + (1 - band) * 42;
        } else if (mode === 'meadow') {
          r = 56 + fbm * 46 + micro * 18;
          g = 94 + fbm * 52 + micro * 22;
          b = 42 + fbm * 24 + micro * 10;
          bump = 108 + fbm * 58 + micro * 44;
          rough = 196 + (1 - fbm) * 40;
        } else {
          var distMid = Math.abs(u - 0.5);
          var midrib = distMid < 0.08 ? (1 - distMid / 0.08) : 0;
          var vein = fastWave01(v * 18 - distMid * 14);
          r = 32 + fbm * 24 + vein * 12 + midrib * 28;
          g = 92 + fbm * 42 + vein * 20 + midrib * 38;
          b = 46 + fbm * 20 + vein * 8 + midrib * 16;
          bump = 110 + vein * 48 + midrib * 64;
          rough = 88 + (1 - vein) * 52;
        }

        var idx = (y * W + x) << 2;
        dc[idx] = clampByte(r); dc[idx + 1] = clampByte(g); dc[idx + 2] = clampByte(b); dc[idx + 3] = 255;
        var bv = clampByte(bump), rv = clampByte(rough);
        db[idx] = bv; db[idx + 1] = bv; db[idx + 2] = bv; db[idx + 3] = 255;
        dr[idx] = rv; dr[idx + 1] = rv; dr[idx + 2] = rv; dr[idx + 3] = 255;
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
    var grad = ctx.createRadialGradient(S * 0.5, S * 0.5, S * 0.04, S * 0.5, S * 0.5, S * 0.49);
    grad.addColorStop(0.0, 'rgba(20, 12, 6, 0.72)');
    grad.addColorStop(0.45, 'rgba(24, 14, 8, 0.36)');
    grad.addColorStop(0.78, 'rgba(28, 18, 10, 0.10)');
    grad.addColorStop(1.0, 'rgba(28, 18, 10, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, S, S);
    var tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }

  function buildAll(THREE) {
    return {
      woodFloor: createWoodFloorTextures(THREE),
      timber: createTimberFurnitureTextures(THREE),
      linenSmall: createLinenClothTextures(THREE, [226, 217, 201], 5, 0),
      linenBed: createLinenClothTextures(THREE, [206, 218, 228], 8, 17),
      linenCurtain: createLinenClothTextures(THREE, [224, 205, 172], 7, 37),
      steelMetal: createBrushedMetalTextures(THREE, false),
      brassMetal: createBrushedMetalTextures(THREE, true),
      plasterWall: createPlasterStoneWallTextures(THREE, false),
      stoneWainscot: createPlasterStoneWallTextures(THREE, true),
      waterGlass: createWaterGlassTextures(THREE),
      leafFoliage: createBotanicalAndEarthTextures(THREE, 'leaf'),
      terracotta: createBotanicalAndEarthTextures(THREE, 'terracotta'),
      meadowGround: createBotanicalAndEarthTextures(THREE, 'meadow'),
      contactAO: createContactAOTexture(THREE)
    };
  }

  return {
    buildAll: buildAll
  };
});
