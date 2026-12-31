/**
 * textures.js
 * 実行時プロシージャルテクスチャ生成モジュール（全テクスチャ 512×512 以上、地面床は 1024×1024）
 * 素材ごとの専用生成関数（計8系統＋空グラデーション・接触影AO・湯気マップ）：
 *   1. 地面・石材テラゾー床タイル (1024×1024) : createTerrazzoFloorTextures
 *   2. 木目（濃色ウォールナット／白木竹材, 512×512） : createWoodTextures
 *   3. 石・レンガ漆喰壁 (512×512) : createBrickWallTextures
 *   4. 織布・麻マット・提灯絹布 (512×512) : createWovenFabricTextures
 *   5. 金属（ヘアラインステンレス・真鍮・金貨・槌目銅, 512×512） : createMetalTextures
 *   6. 釉薬陶磁器（主役お椀・予備ボウル・レンゲ, 512×512） : createCeramicTextures
 *   7. 水面・液体（麻辣湯ラー油スープ水面・敷き氷結晶面, 512×512） : createLiquidSurfaceTextures
 *   8. 有機食材・肌質感（葉脈・きのこ・豆腐蓮根・麺・霜降り肉・肉団子・エビ・湯葉・肌, 512×512） : createOrganicTextures
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MalatangTextures = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 高速・決定論的 256×256 周期ノイズテーブル（バイリニア補間＋FBM）
  var GRID_SIZE = 256;
  var GRID_MASK = 255;
  var baseNoiseA = new Float32Array(GRID_SIZE * GRID_SIZE);
  var baseNoiseB = new Float32Array(GRID_SIZE * GRID_SIZE);

  (function initNoiseTables() {
    var seed = 0x5f3759df;
    function nextRand() {
      seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x165667b1) | 0;
      return ((seed >>> 0) & 0xfffffff) / 0xfffffff;
    }
    for (var i = 0; i < GRID_SIZE * GRID_SIZE; i++) {
      baseNoiseA[i] = nextRand();
      baseNoiseB[i] = nextRand();
    }
  })();

  function samplePeriodic(table, x, y) {
    var xi = Math.floor(x);
    var yi = Math.floor(y);
    var xf = x - xi;
    var yf = y - yi;
    var u = xf * xf * (3 - 2 * xf);
    var v = yf * yf * (3 - 2 * yf);
    var x0 = xi & GRID_MASK;
    var x1 = (xi + 1) & GRID_MASK;
    var y0 = (yi & GRID_MASK) * GRID_SIZE;
    var y1 = ((yi + 1) & GRID_MASK) * GRID_SIZE;
    var n00 = table[y0 + x0];
    var n10 = table[y0 + x1];
    var n01 = table[y1 + x0];
    var n11 = table[y1 + x1];
    var nx0 = n00 + (n10 - n00) * u;
    var nx1 = n01 + (n11 - n01) * u;
    return nx0 + (nx1 - nx0) * v;
  }

  function fbm(u, v, freq, octaves) {
    var sum = 0;
    var amp = 0.5;
    var norm = 0;
    var f = freq;
    for (var o = 0; o < octaves; o++) {
      var tbl = (o & 1) === 0 ? baseNoiseA : baseNoiseB;
      sum += amp * samplePeriodic(tbl, u * f + o * 17.3, v * f + o * 31.7);
      norm += amp;
      amp *= 0.5;
      f *= 2.0;
    }
    return sum / norm;
  }

  function clampByte(v) {
    return v < 0 ? 0 : v > 255 ? 255 : v | 0;
  }

  function makeCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function wrapCanvasTexture(canvas, repeatX, repeatY, isColor) {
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

  function buildPBRSet(w, h, repeatX, repeatY, pixelFn) {
    var cCol = makeCanvas(w, h);
    var cBump = makeCanvas(w, h);
    var cRough = makeCanvas(w, h);
    var ctxCol = cCol.getContext('2d');
    var ctxBump = cBump.getContext('2d');
    var ctxRough = cRough.getContext('2d');
    var imgCol = ctxCol.createImageData(w, h);
    var imgBump = ctxBump.createImageData(w, h);
    var imgRough = ctxRough.createImageData(w, h);
    var dCol = imgCol.data;
    var dBump = imgBump.data;
    var dRough = imgRough.data;

    var out = { r: 128, g: 128, b: 128, bump: 128, rough: 128 };
    var invW = 1 / w;
    var invH = 1 / h;

    for (var y = 0; y < h; y++) {
      var v = y * invH;
      var rowOff = y * w;
      for (var x = 0; x < w; x++) {
        var u = x * invW;
        pixelFn(u, v, x, y, out);
        var idx = (rowOff + x) << 2;
        dCol[idx] = clampByte(out.r);
        dCol[idx + 1] = clampByte(out.g);
        dCol[idx + 2] = clampByte(out.b);
        dCol[idx + 3] = 255;

        var bVal = clampByte(out.bump);
        dBump[idx] = bVal;
        dBump[idx + 1] = bVal;
        dBump[idx + 2] = bVal;
        dBump[idx + 3] = 255;

        var rVal = clampByte(out.rough);
        dRough[idx] = rVal;
        dRough[idx + 1] = rVal;
        dRough[idx + 2] = rVal;
        dRough[idx + 3] = 255;
      }
    }

    ctxCol.putImageData(imgCol, 0, 0);
    ctxBump.putImageData(imgBump, 0, 0);
    ctxRough.putImageData(imgRough, 0, 0);

    return {
      map: wrapCanvasTexture(cCol, repeatX, repeatY, true),
      bumpMap: wrapCanvasTexture(cBump, repeatX, repeatY, false),
      roughnessMap: wrapCanvasTexture(cRough, repeatX, repeatY, false)
    };
  }

  // ============================================================================
  // 素材1：地面・店舗床テラゾー石材タイル（1024×1024 必須）
  // ============================================================================
  function createTerrazzoFloorTextures() {
    return buildPBRSet(1024, 1024, 4, 4, function (u, v, _x, _y, out) {
      var tiles = 4;
      var gx = (u * tiles) % 1;
      var gy = (v * tiles) % 1;
      var tileIdX = Math.floor(u * tiles);
      var tileIdY = Math.floor(v * tiles);
      var mortarDist = Math.min(gx, 1 - gx, gy, 1 - gy);
      var isMortar = mortarDist < 0.024;

      var nMacro = fbm(u + tileIdX * 0.17, v + tileIdY * 0.31, 14, 3);
      var nChip = samplePeriodic(baseNoiseA, u * 112, v * 112);
      var nFine = samplePeriodic(baseNoiseB, u * 220, v * 220);

      if (isMortar) {
        var mShade = 28 + nFine * 18;
        out.r = mShade + 4;
        out.g = mShade + 2;
        out.b = mShade + 3;
        out.bump = 35 + nFine * 25;
        out.rough = 232;
      } else {
        var tileTone = ((tileIdX + tileIdY) & 1) === 0 ? 1.0 : 0.91;
        var baseR = (56 + nMacro * 26) * tileTone;
        var baseG = (47 + nMacro * 21) * tileTone;
        var baseB = (49 + nMacro * 22) * tileTone;

        // テラゾー骨材チップ（琥珀色・白石英・赤土チップ）
        if (nChip > 0.84) {
          baseR += 48;
          baseG += 38;
          baseB += 28;
        } else if (nChip < 0.13) {
          baseR -= 14;
          baseG -= 12;
          baseB -= 10;
        }
        var bevel = mortarDist < 0.048 ? (mortarDist - 0.024) / 0.024 : 1.0;
        out.r = baseR * (0.82 + 0.18 * bevel);
        out.g = baseG * (0.82 + 0.18 * bevel);
        out.b = baseB * (0.82 + 0.18 * bevel);
        out.bump = 135 + bevel * 65 + (nFine - 0.5) * 28;
        out.rough = 105 + nMacro * 58 - (nChip > 0.84 ? 25 : 0);
      }
    });
  }

  // ============================================================================
  // 素材2：木目（濃色ウォールナット天板／明るい竹・白木トレイ, 512×512）
  // ============================================================================
  function createWoodTextures(variant) {
    var isLight = variant === 'bamboo_light';
    var repX = isLight ? 1 : 2;
    var repY = isLight ? 1 : 2;
    return buildPBRSet(512, 512, repX, repY, function (u, v, _x, _y, out) {
      var warp = fbm(u, v, 6, 3) * 0.16;
      var ringCoord = (v * (isLight ? 18 : 13) + warp * 5.2 + u * 1.4);
      var ring = 0.5 + 0.5 * Math.sin(ringCoord * Math.PI * 2);
      var fiber = samplePeriodic(baseNoiseA, u * 190, v * 26);
      var pore = samplePeriodic(baseNoiseB, u * 95, v * 12);

      if (isLight) {
        out.r = 176 + ring * 34 + (fiber - 0.5) * 18;
        out.g = 138 + ring * 30 + (fiber - 0.5) * 16;
        out.b = 88 + ring * 22 + (fiber - 0.5) * 12;
        out.bump = 124 + ring * 38 + (fiber - 0.5) * 34;
        out.rough = 112 + (1 - ring) * 44;
      } else {
        out.r = 64 + ring * 38 + (fiber - 0.5) * 16 - (pore > 0.82 ? 12 : 0);
        out.g = 36 + ring * 23 + (fiber - 0.5) * 10 - (pore > 0.82 ? 8 : 0);
        out.b = 22 + ring * 14 + (fiber - 0.5) * 8;
        out.bump = 118 + ring * 45 + (fiber - 0.5) * 32 - (pore > 0.82 ? 35 : 0);
        out.rough = 84 + (1 - ring) * 48 + (pore > 0.82 ? 36 : 0);
      }
    });
  }

  // ============================================================================
  // 素材3：石・レンガ漆喰壁（店舗奥壁・柱, 512×512）
  // ============================================================================
  function createBrickWallTextures() {
    return buildPBRSet(512, 512, 3, 2, function (u, v, _x, _y, out) {
      var rows = 8;
      var cols = 4;
      var row = Math.floor(v * rows);
      var stagger = (row & 1) * 0.5;
      var bx = ((u * cols) + stagger) % 1;
      var by = (v * rows) % 1;
      var joint = bx < 0.055 || bx > 0.945 || by < 0.09 || by > 0.91;

      var nBrick = fbm(u + row * 0.13, v, 16, 3);
      var nGrain = samplePeriodic(baseNoiseA, u * 140, v * 140);

      if (joint) {
        var m = 66 + nGrain * 24;
        out.r = m + 6;
        out.g = m + 1;
        out.b = m - 4;
        out.bump = 42 + nGrain * 26;
        out.rough = 228;
      } else {
        var brickVar = ((row * 7 + Math.floor(u * cols + stagger)) % 5) * 5;
        out.r = 112 + brickVar + nBrick * 36 + (nGrain - 0.5) * 18;
        out.g = 56 + brickVar * 0.5 + nBrick * 22 + (nGrain - 0.5) * 12;
        out.b = 42 + nBrick * 16 + (nGrain - 0.5) * 10;
        out.bump = 138 + nBrick * 52 + (nGrain - 0.5) * 36;
        out.rough = 176 + (1 - nBrick) * 44;
      }
    });
  }

  // ============================================================================
  // 素材4：織布（主人公エプロン・衣服・ランチョン布・提灯絹布, 512×512）
  // ============================================================================
  function createWovenFabricTextures(kind) {
    return buildPBRSet(512, 512, 2, 2, function (u, v, _x, _y, out) {
      var warp = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 96);
      var weft = 0.5 + 0.5 * Math.sin(v * Math.PI * 2 * 96);
      var weave = (warp * 0.52 + weft * 0.48);
      var drape = fbm(u, v, 8, 3);

      var r0 = 158, g0 = 52, b0 = 42; // 臙脂エプロン
      if (kind === 'tunic_navy') {
        r0 = 46; g0 = 66; b0 = 96;
      } else if (kind === 'linen_mat') {
        r0 = 172; g0 = 148; b0 = 114;
      } else if (kind === 'lantern_silk') {
        r0 = 216; g0 = 78; b0 = 32;
      }

      var shade = 0.80 + weave * 0.22 + (drape - 0.5) * 0.20;
      out.r = r0 * shade;
      out.g = g0 * shade;
      out.b = b0 * shade;
      out.bump = 96 + weave * 78 + (drape - 0.5) * 30;
      out.rough = kind === 'lantern_silk' ? (126 + (1 - weave) * 42) : (188 + (1 - weave) * 46);
    });
  }

  // ============================================================================
  // 素材5：金属（ステンレス・真鍮秤・金貨コイン・槌目銅鍋, 512×512）
  //        ※コイン表面も文字・数字・記号ゼロ（同心円リングと幾何学ドット装飾のみ）
  // ============================================================================
  function createMetalTextures(kind) {
    return buildPBRSet(512, 512, 1, 1, function (u, v, _x, _y, out) {
      if (kind === 'gold_coin') {
        var dx = u - 0.5;
        var dy = v - 0.5;
        var dist = Math.hypot(dx, dy) * 2.0;
        var angle = Math.atan2(dy, dx);
        var radialSheen = 0.5 + 0.5 * Math.cos(angle * 2 + dist * 4);
        var ring1 = Math.abs(dist - 0.82) < 0.055 ? 1 : 0;
        var ring2 = Math.abs(dist - 0.44) < 0.038 ? 1 : 0;
        var bead = (Math.abs(dist - 0.65) < 0.045 && Math.cos(angle * 16) > 0.35) ? 1 : 0;
        var micro = samplePeriodic(baseNoiseA, u * 120, v * 120);
        var relief = ring1 * 0.45 + ring2 * 0.35 + bead * 0.4;

        out.r = 214 + radialSheen * 26 + relief * 18 + (micro - 0.5) * 10;
        out.g = 162 + radialSheen * 24 + relief * 16 + (micro - 0.5) * 8;
        out.b = 46 + radialSheen * 14 + relief * 10;
        out.bump = 115 + relief * 95 + (micro - 0.5) * 18;
        out.rough = 56 + (1 - radialSheen) * 34 - relief * 14;
        return;
      }

      var brush = samplePeriodic(baseNoiseA, u * 16, v * 210);
      var streak = samplePeriodic(baseNoiseB, u * 6, v * 140);
      var hammer = fbm(u, v, 18, 3);

      if (kind === 'brass_scale') {
        var br = 0.82 + brush * 0.16 + (streak - 0.5) * 0.12;
        out.r = 192 * br;
        out.g = 148 * br;
        out.b = 64 * br;
        out.bump = 118 + brush * 42 + (hammer - 0.5) * 28;
        out.rough = 68 + (1 - brush) * 45;
      } else if (kind === 'copper_pot') {
        var hm = 0.5 + 0.5 * Math.sin(hammer * Math.PI * 6);
        out.r = 168 + hm * 36;
        out.g = 86 + hm * 24;
        out.b = 54 + hm * 16;
        out.bump = 104 + hm * 84;
        out.rough = 74 + (1 - hm) * 48;
      } else {
        // stainless steel
        var st = 0.80 + brush * 0.18 + (streak - 0.5) * 0.10;
        out.r = 186 * st;
        out.g = 194 * st;
        out.b = 202 * st;
        out.bump = 120 + brush * 36;
        out.rough = 64 + (1 - brush) * 44;
      }
    });
  }

  // ============================================================================
  // 素材6：釉薬陶磁器（主役お椀・空ボウルスタック・レンゲ, 512×512）
  // ============================================================================
  function createCeramicTextures(kind) {
    return buildPBRSet(512, 512, 1, 1, function (u, v, _x, _y, out) {
      var wheelRing = 0.5 + 0.5 * Math.sin(v * Math.PI * 2 * 28);
      var speckle = samplePeriodic(baseNoiseA, u * 130, v * 130);
      var glazeFlow = fbm(u, v, 9, 3);

      if (kind === 'main_bowl') {
        // 口縁に飴釉、胴に深い朱赤〜黒釉、見込みに温かみのある生成り白釉のグラデーション
        var rimBand = v > 0.86 ? (v - 0.86) / 0.14 : 0;
        var baseR = 148 + glazeFlow * 32 - rimBand * 35;
        var baseG = 38 + glazeFlow * 16 + rimBand * 34;
        var baseB = 28 + glazeFlow * 14 + rimBand * 18;
        if (speckle > 0.90) {
          baseR -= 24; baseG -= 14; baseB -= 10;
        }
        out.r = baseR + wheelRing * 8;
        out.g = baseG + wheelRing * 5;
        out.b = baseB + wheelRing * 4;
        out.bump = 122 + wheelRing * 32 + (glazeFlow - 0.5) * 24;
        out.rough = 48 + (1 - glazeFlow) * 34;
      } else {
        // 生成り白磁〜青白磁（予備空ボウル・内面・レンゲ）
        var ivory = 216 + glazeFlow * 22 + wheelRing * 7 - (speckle > 0.91 ? 22 : 0);
        out.r = ivory;
        out.g = ivory - 6;
        out.b = ivory - 16;
        out.bump = 124 + wheelRing * 26 + (speckle > 0.91 ? -18 : 0);
        out.rough = 52 + (1 - glazeFlow) * 28;
      }
    });
  }

  // ============================================================================
  // 素材7：水面・液体（麻辣湯ラー油スープ水面／冷蔵クラッシュアイス水面, 512×512）
  // ============================================================================
  function createLiquidSurfaceTextures(kind) {
    return buildPBRSet(512, 512, 1, 1, function (u, v, _x, _y, out) {
      var swirlA = fbm(u + 0.2, v - 0.1, 7, 4);
      var swirlB = fbm(u + swirlA * 0.22, v + swirlA * 0.18, 13, 3);
      var droplet = samplePeriodic(baseNoiseA, u * 44, v * 44);

      if (kind === 'spicy_soup') {
        // 白湯ベースと紅油（ラー油）が渦巻く濃厚麻辣湯スープ水面
        var chiliOil = swirlB > 0.50 ? Math.min(1, (swirlB - 0.50) * 3.2) : 0;
        var spiceSpec = droplet > 0.92 ? 1 : 0;
        out.r = 188 * (1 - chiliOil) + 196 * chiliOil - spiceSpec * 70;
        out.g = 122 * (1 - chiliOil) + 42 * chiliOil - spiceSpec * 30;
        out.b = 64 * (1 - chiliOil) + 16 * chiliOil;
        out.bump = 120 + swirlB * 56 + chiliOil * 24;
        out.rough = 26 + (1 - chiliOil) * 28;
      } else {
        // 冷蔵ショーケース敷き氷の結晶水面
        var facet = Math.abs(swirlB - 0.5) * 2;
        var sparkle = droplet > 0.86 ? 26 : 0;
        out.r = 182 + facet * 44 + sparkle;
        out.g = 214 + facet * 32 + sparkle;
        out.b = 232 + facet * 20 + sparkle;
        out.bump = 96 + facet * 118;
        out.rough = 30 + (1 - facet) * 44;
      }
    });
  }

  // ============================================================================
  // 素材8：有機食材・キャラクター肌プロシージャルテクスチャ（512×512）
  // ============================================================================
  function createOrganicTextures(kind) {
    return buildPBRSet(512, 512, 1, 1, function (u, v, _x, _y, out) {
      var n1 = fbm(u, v, 10, 3);
      var n2 = samplePeriodic(baseNoiseA, u * 72, v * 72);
      var vein = Math.abs(Math.sin((u * 8 + v * 3 + n1 * 1.8) * Math.PI));

      if (kind === 'leaf_jade') {
        out.r = 32 + vein * 36 + n1 * 18;
        out.g = 118 + vein * 52 + n1 * 26;
        out.b = 48 + vein * 24 + n1 * 14;
        out.bump = 112 + vein * 68 + (n2 - 0.5) * 20;
        out.rough = 104 + (1 - vein) * 42;
      } else if (kind === 'stalk_ivory') {
        var rib = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 18);
        out.r = 214 + rib * 22 + (n1 - 0.5) * 16;
        out.g = 224 + rib * 20 + (n1 - 0.5) * 14;
        out.b = 188 + rib * 20 + (n1 - 0.5) * 16;
        out.bump = 116 + rib * 46;
        out.rough = 92 + (1 - rib) * 32;
      } else if (kind === 'cabbage_ruffle') {
        var crinkle = fbm(u, v, 22, 3);
        out.r = 184 + crinkle * 46;
        out.g = 208 + crinkle * 36;
        out.b = 118 + crinkle * 48;
        out.bump = 96 + crinkle * 110;
        out.rough = 116 + (1 - crinkle) * 38;
      } else if (kind === 'mushroom_cap') {
        var dx = u - 0.5;
        var dy = v - 0.5;
        var star = (Math.abs(dx) < 0.055 && Math.abs(dy) < 0.28) || (Math.abs(dy) < 0.055 && Math.abs(dx) < 0.28);
        if (star) {
          out.r = 222 + (n2 - 0.5) * 18;
          out.g = 204 + (n2 - 0.5) * 16;
          out.b = 172 + (n2 - 0.5) * 14;
          out.bump = 78;
          out.rough = 164;
        } else {
          out.r = 96 + n1 * 38 + (n2 - 0.5) * 14;
          out.g = 58 + n1 * 26 + (n2 - 0.5) * 10;
          out.b = 36 + n1 * 16;
          out.bump = 126 + n1 * 48 + (n2 - 0.5) * 28;
          out.rough = 132 + (1 - n1) * 40;
        }
      } else if (kind === 'lotus_tofu') {
        out.r = 226 + (n1 - 0.5) * 18 - (n2 > 0.85 ? 12 : 0);
        out.g = 216 + (n1 - 0.5) * 18 - (n2 > 0.85 ? 12 : 0);
        out.b = 188 + (n1 - 0.5) * 16 - (n2 > 0.85 ? 12 : 0);
        out.bump = 128 - (n2 > 0.82 ? 42 : 0) + (n1 - 0.5) * 22;
        out.rough = 118 + n2 * 44;
      } else if (kind === 'noodle_glass') {
        var strand = 0.5 + 0.5 * Math.sin((v * 28 + n1 * 2) * Math.PI * 2);
        out.r = 224 + strand * 24;
        out.g = 228 + strand * 22;
        out.b = 226 + strand * 22;
        out.bump = 110 + strand * 72;
        out.rough = 44 + (1 - strand) * 34;
      } else if (kind === 'noodle_gold') {
        var wave = 0.5 + 0.5 * Math.sin((v * 24 + Math.sin(u * 18) * 0.4) * Math.PI * 2);
        out.r = 226 + wave * 22;
        out.g = 178 + wave * 26;
        out.b = 66 + wave * 22;
        out.bump = 108 + wave * 76;
        out.rough = 86 + (1 - wave) * 38;
      } else if (kind === 'marbled_meat') {
        // 清潔で美味しそうな霜降り薄切り肉（明るい珊瑚赤とクリーム脂のマーブル）
        var marble = Math.sin((u * 7 + v * 4 + n1 * 4.2) * Math.PI);
        var isFat = marble > 0.52;
        out.r = isFat ? (238 + (n2 - 0.5) * 12) : (192 + n1 * 28);
        out.g = isFat ? (220 + (n2 - 0.5) * 12) : (68 + n1 * 22);
        out.b = isFat ? (202 + (n2 - 0.5) * 12) : (62 + n1 * 18);
        out.bump = 118 + (isFat ? 26 : 0) + (n2 - 0.5) * 28;
        out.rough = isFat ? 76 : 108;
      } else if (kind === 'meatball_seared') {
        var dimple = fbm(u, v, 24, 3);
        out.r = 148 + dimple * 42;
        out.g = 96 + dimple * 32;
        out.b = 62 + dimple * 22;
        out.bump = 96 + dimple * 92;
        out.rough = 114 + (1 - dimple) * 44;
      } else if (kind === 'shrimp_coral') {
        var band = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 7);
        out.r = 232 + band * 18;
        out.g = 118 + band * 76;
        out.b = 92 + band * 68;
        out.bump = 114 + band * 56;
        out.rough = 72 + band * 28;
      } else if (kind === 'yuba_fold') {
        var crease = 0.5 + 0.5 * Math.sin((u * 16 + n1 * 3) * Math.PI * 2);
        out.r = 224 + crease * 22;
        out.g = 194 + crease * 24;
        out.b = 124 + crease * 26;
        out.bump = 108 + crease * 74;
        out.rough = 104 + (1 - crease) * 38;
      } else {
        // skin_base (主人公の肌ベース — 色調変化はマテリアル color で暖色⇔青ざめを補間)
        out.r = 238 + (n1 - 0.5) * 10;
        out.g = 226 + (n1 - 0.5) * 10;
        out.b = 218 + (n1 - 0.5) * 10;
        out.bump = 126 + (n2 - 0.5) * 12;
        out.rough = 136 + (n1 - 0.5) * 18;
      }
    });
  }

  // ============================================================================
  // 補助テクスチャ：夕暮れ空グラデーション・接地部接触影（AO）・湯気パーティクル（すべて 512×512）
  // ============================================================================
  function createSkyGradientTexture() {
    var c = makeCanvas(512, 512);
    var ctx = c.getContext('2d');
    var grad = ctx.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0.00, '#0e1324');
    grad.addColorStop(0.32, '#1d1b33');
    grad.addColorStop(0.62, '#3d2433');
    grad.addColorStop(0.84, '#6e3627');
    grad.addColorStop(1.00, '#361f22');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
    return wrapCanvasTexture(c, 1, 1, true);
  }

  function createContactAOTexture() {
    var c = makeCanvas(512, 512);
    var ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 512, 512);
    var grad = ctx.createRadialGradient(256, 256, 18, 256, 256, 250);
    grad.addColorStop(0.00, 'rgba(10, 6, 8, 0.72)');
    grad.addColorStop(0.42, 'rgba(12, 8, 10, 0.44)');
    grad.addColorStop(0.75, 'rgba(12, 8, 10, 0.14)');
    grad.addColorStop(1.00, 'rgba(12, 8, 10, 0.00)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
    var tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  function createSteamPuffTexture() {
    var c = makeCanvas(512, 512);
    var ctx = c.getContext('2d');
    var img = ctx.createImageData(512, 512);
    var d = img.data;
    for (var y = 0; y < 512; y++) {
      var dy = (y - 256) / 256;
      for (var x = 0; x < 512; x++) {
        var dx = (x - 256) / 256;
        var r = Math.hypot(dx, dy);
        var falloff = Math.max(0, 1 - r);
        var n = fbm(x / 512, y / 512, 5, 3);
        var alpha = Math.pow(falloff, 1.8) * (0.45 + 0.55 * n);
        var idx = (y * 512 + x) << 2;
        d[idx] = 252;
        d[idx + 1] = 245;
        d[idx + 2] = 238;
        d[idx + 3] = clampByte(alpha * 220);
      }
    }
    ctx.putImageData(img, 0, 0);
    var tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  function createAllTextureSets() {
    return {
      floorTerrazzo: createTerrazzoFloorTextures(),
      woodWalnut: createWoodTextures('walnut'),
      woodBamboo: createWoodTextures('bamboo_light'),
      wallBrick: createBrickWallTextures(),
      fabricApron: createWovenFabricTextures('apron_red'),
      fabricTunic: createWovenFabricTextures('tunic_navy'),
      fabricMat: createWovenFabricTextures('linen_mat'),
      fabricLantern: createWovenFabricTextures('lantern_silk'),
      metalStainless: createMetalTextures('stainless'),
      metalBrass: createMetalTextures('brass_scale'),
      metalGoldCoin: createMetalTextures('gold_coin'),
      metalCopper: createMetalTextures('copper_pot'),
      ceramicMainBowl: createCeramicTextures('main_bowl'),
      ceramicIvory: createCeramicTextures('ivory_bowl'),
      liquidSpicySoup: createLiquidSurfaceTextures('spicy_soup'),
      liquidChilledIce: createLiquidSurfaceTextures('chilled_ice'),
      organicLeaf: createOrganicTextures('leaf_jade'),
      organicStalk: createOrganicTextures('stalk_ivory'),
      organicCabbage: createOrganicTextures('cabbage_ruffle'),
      organicMushroom: createOrganicTextures('mushroom_cap'),
      organicLotusTofu: createOrganicTextures('lotus_tofu'),
      organicNoodleGlass: createOrganicTextures('noodle_glass'),
      organicNoodleGold: createOrganicTextures('noodle_gold'),
      organicMeat: createOrganicTextures('marbled_meat'),
      organicMeatball: createOrganicTextures('meatball_seared'),
      organicShrimp: createOrganicTextures('shrimp_coral'),
      organicYuba: createOrganicTextures('yuba_fold'),
      organicSkin: createOrganicTextures('skin_base'),
      skyGradientMap: createSkyGradientTexture(),
      contactAOMap: createContactAOTexture(),
      steamPuffMap: createSteamPuffTexture()
    };
  }

  return {
    createTerrazzoFloorTextures: createTerrazzoFloorTextures,
    createWoodTextures: createWoodTextures,
    createBrickWallTextures: createBrickWallTextures,
    createWovenFabricTextures: createWovenFabricTextures,
    createMetalTextures: createMetalTextures,
    createCeramicTextures: createCeramicTextures,
    createLiquidSurfaceTextures: createLiquidSurfaceTextures,
    createOrganicTextures: createOrganicTextures,
    createSkyGradientTexture: createSkyGradientTexture,
    createContactAOTexture: createContactAOTexture,
    createSteamPuffTexture: createSteamPuffTexture,
    createAllTextureSets: createAllTextureSets
  };
});
