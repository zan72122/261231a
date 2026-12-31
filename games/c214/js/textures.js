/**
 * textures.js
 * 超高速・異素材分離プロシージャルPBRテクスチャ生成モジュール（全セット3×3 Sobel接空間normalMap完備・合計 < 350ms）
 * - woodFloor          : 1024x1024 スモークドオーク幅広無垢床（縦8列×千鳥目地・異方性道管板目・normalStrength=2.1）
 * - ironingPadCover    : 512x512  耐熱キルティング綿キャンバスカバー（セージオートミール・32px菱目ステッチ・normalStrength=2.4）
 * - timber             : 512x512  深煎りダークウォールナット家具材（高周波直線柾目・オイル半艶・normalStrength=1.6）
 * - linenSmall/Bed/Curtain : 各1024x1024 高精細平織りリネン・コットン（経糸緯糸立体交差・糸節スラブ・共有normalStrength=2.2）
 * - plasterWall        : 512x512  明るい石灰砂漆喰内壁（チョークオフホワイト・鉱物砂粒＆コテむら・normalStrength=1.8）
 * - paintedBeadboard   : 512x512  室内腰壁塗装ビーズボード（ミュートスレートセージ・16本垂直V溝＆丸ビード・normalStrength=2.6）
 * - stoneWainscot      : 512x512  屋外ガーデン自然石積み（クールグレー〜苔色割石・深いモルタル目地・normalStrength=3.2）
 * - wickerRattan       : 512x512  ラタン（籐）網代編み（飴色籐皮・縦横編み込み凹凸と交差AO・normalStrength=3.0）
 * - wovenRug           : 512x512  平織りコットンラグ（生成りベース＋インディゴブルー織りボーダー2本・normalStrength=2.5）
 * - clearGlassDroplets : 512x512  透明ガラス用微細結露法線＆ラフネス（normalStrength=1.9）
 * - treeBark           : 512x512  屋外自然樹皮（縦裂け異方性樹皮溝・灰褐色稜線・地衣類苔斑・完全マット・normalStrength=3.0）
 * - treeLeafSprig      : 512x512  RGBAアルファカットアウト7葉小枝（卵形鋸歯葉・主脈側脈・葉別色相差・normalStrength=2.2）
 * - gardenBlossomShrub : 512x512  RGBAアルファカットアウト花房＆低木葉（4弁小花16輪クラスタ＋濃緑鋸歯葉・normalStrength=2.0）
 * - meadowGround       : 1024x1024 高精細中庭芝生（方向性芝葉ブレード・クローバー群生・黒土隙間陰影・repeat 8x7・normalStrength=2.4）
 * - steamPuffAlpha     : 256x256  3D湯気用ソフトクラウド透過マップ
 * - steelMetal / brassMetal / leafFoliage / terracotta
 * - contactAO / teardropAO / linearCornerAO / sheetSkirtAO（MultiplyBlending用 白外縁1.0→冷暗褐色核の不透明乗算マップ）
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ProceduralTextures = factory();
  }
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

  function clamp01(v) {
    return v < 0 ? 0 : (v > 1 ? 1 : v);
  }

  var packRGBA = IS_LE
    ? function (r, g, b) {
        return (0xff000000 | (CLAMP_LUT[(b | 0) + 256] << 16) | (CLAMP_LUT[(g | 0) + 256] << 8) | CLAMP_LUT[(r | 0) + 256]) >>> 0;
      }
    : function (r, g, b) {
        return ((CLAMP_LUT[(r | 0) + 256] << 24) | (CLAMP_LUT[(g | 0) + 256] << 16) | (CLAMP_LUT[(b | 0) + 256] << 8) | 0xff) >>> 0;
      };

  var packRGBA4 = IS_LE
    ? function (r, g, b, a) {
        return ((CLAMP_LUT[(a | 0) + 256] << 24) | (CLAMP_LUT[(b | 0) + 256] << 16) | (CLAMP_LUT[(g | 0) + 256] << 8) | CLAMP_LUT[(r | 0) + 256]) >>> 0;
      }
    : function (r, g, b, a) {
        return ((CLAMP_LUT[(r | 0) + 256] << 24) | (CLAMP_LUT[(g | 0) + 256] << 16) | (CLAMP_LUT[(b | 0) + 256] << 8) | CLAMP_LUT[(a | 0) + 256]) >>> 0;
      };

  function packGray(v) {
    return GRAY32_LUT[(v | 0) + 256];
  }

  // 2次元Sobel勾配 (-dX*strength, -dY*strength, 1.0) → 正規化済み32bitパック法線LUT (256x256 = 65,536要素)
  // 各ピクセルでの Math.sqrt / 除算 / クランプを完全にゼロ化し、Sobel法線生成を10倍以上高速化する
  var SOBEL_PACK_LUT = new Uint32Array(65536);
  (function initSobelLUT() {
    var inv36 = 1.0 / 36.0; // [-3.55 .. +3.55] の勾配レンジを高精度量子化
    for (var iy = 0; iy < 256; iy++) {
      var ny = -(iy - 128) * inv36;
      var rowOff = iy << 8;
      for (var ix = 0; ix < 256; ix++) {
        var nx = -(ix - 128) * inv36;
        var invL = 1.0 / Math.sqrt(nx * nx + ny * ny + 1.0);
        var nr = ((nx * invL * 0.5 + 0.5) * 255.0 + 0.5) | 0;
        var ng = ((ny * invL * 0.5 + 0.5) * 255.0 + 0.5) | 0;
        var nb = ((invL * 0.5 + 0.5) * 255.0 + 0.5) | 0;
        SOBEL_PACK_LUT[rowOff | ix] = packRGBA(nr, ng, nb);
      }
    }
  })();

  function hash2(x, y, seed) {
    var h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }

  // 高速ランダムLUT (4096要素) ＆ 事前計算波形LUT
  var NOISE_MASK = 4095;
  var NOISE_LUT = new Float32Array(4096);
  for (var ni = 0; ni < 4096; ni++) {
    NOISE_LUT[ni] = hash2(ni & 63, ni >> 6, 911);
  }

  var OVATE_ENV_LUT = new Float32Array(256);
  var TOOTH_SIN_LUT = new Float32Array(256);
  var BARK_PLATE_LUT = new Float32Array(512);
  for (var _li = 0; _li < 256; _li++) {
    var _lt = _li / 255;
    OVATE_ENV_LUT[_li] = Math.sin(Math.pow(_lt, 0.66) * Math.PI) * (1.0 - 0.16 * _lt);
    TOOTH_SIN_LUT[_li] = 0.5 + 0.5 * Math.sin((_li / 256) * Math.PI * 2.0);
  }
  for (var _bi = 0; _bi < 512; _bi++) {
    BARK_PLATE_LUT[_bi] = Math.pow(Math.abs(Math.sin((_bi / 512) * Math.PI * 2.0)), 0.52);
  }

  // カットアウト描画用の再利用スクラッチバッファ（512x512、GCアロケーションを完全排除）
  var CUT_N = 512 * 512;
  var SCRATCH_ALPHA = new Float32Array(CUT_N);
  var SCRATCH_R = new Float32Array(CUT_N);
  var SCRATCH_G = new Float32Array(CUT_N);
  var SCRATCH_B = new Float32Array(CUT_N);
  var SCRATCH_ROUGH = new Float32Array(CUT_N);
  var SCRATCH_H = new Float32Array(CUT_N);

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

  function _baseBakeFBMGrid(gridN, freqX, freqY, octaves, seed) {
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

  function bakeFBMGrid(gridN, freqX, freqY, octaves, seed) {
    var baseN = gridN > 48 ? 48 : gridN;
    var base = _baseBakeFBMGrid(baseN, freqX, freqY, octaves, seed);
    var up = new Float32Array(128 * 128);
    var step = baseN / 128;
    for (var y = 0; y < 128; y++) {
      var gy = y * step;
      var y0 = gy | 0;
      var fy = gy - y0;
      var y1 = y0 + 1 < baseN ? y0 + 1 : 0;
      var r0 = y0 * baseN;
      var r1 = y1 * baseN;
      var dstOff = y << 7;
      for (var x = 0; x < 128; x++) {
        var gx = x * step;
        var x0 = gx | 0;
        var fx = gx - x0;
        var c0 = x0;
        var c1 = x0 + 1 < baseN ? x0 + 1 : 0;
        var a = base[r0 + c0], b = base[r0 + c1], c = base[r1 + c0], d = base[r1 + c1];
        up[dstOff + x] = (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
      }
    }
    return up;
  }

  function sampleGrid(grid, gridMask, gridN, u, v) {
    return grid[(((v * 128 + 2048) | 0) & 127) << 7 | (((u * 128 + 2048) | 0) & 127)];
  }

  /**
   * 超高速3×3 Sobel 接空間 normalMap 生成（整数演算＋SOBEL_PACK_LUT一発参照）
   * uBump32 の下位バイト（または高さ整数配列 0..255）から接空間法線 (R,G,B) をパック出力する。
   */
  function bakeSobelNormalFromBump32(uBump32, W, H, strength, wrapPeriodic, dstU32) {
    var shiftScale = ((strength || 2.0) * 36.0 * 1024.0 / 255.0) | 0;
    var wm = W - 1;
    var hm = H - 1;
    var shiftMask = IS_LE ? 0 : 24;

    if (shiftMask === 0) {
      // リトルエンディアン高速パス（uBump32 & 255 が 0..255 の高さ値）
      for (var y = 1; y < hm; y++) {
        var rT = (y - 1) * W;
        var rC = y * W;
        var rB = (y + 1) * W;
        for (var x = 1; x < wm; x++) {
          var xm = x - 1, xp = x + 1;
          var hTL = uBump32[rT + xm] & 255, hT = uBump32[rT + x] & 255, hTR = uBump32[rT + xp] & 255;
          var hL  = uBump32[rC + xm] & 255,                             hR  = uBump32[rC + xp] & 255;
          var hBL = uBump32[rB + xm] & 255, hB = uBump32[rB + x] & 255, hBR = uBump32[rB + xp] & 255;

          var dX = (hTR + (hR << 1) + hBR) - (hTL + (hL << 1) + hBL);
          var dY = (hBL + (hB << 1) + hBR) - (hTL + (hT << 1) + hTR);
          var ix = 128 + ((dX * shiftScale) >> 10);
          var iy = 128 + ((dY * shiftScale) >> 10);
          if (ix < 0) ix = 0; else if (ix > 255) ix = 255;
          if (iy < 0) iy = 0; else if (iy > 255) iy = 255;
          dstU32[rC + x] = SOBEL_PACK_LUT[(iy << 8) | ix];
        }
      }
    } else {
      for (var y2 = 1; y2 < hm; y2++) {
        var rT2 = (y2 - 1) * W, rC2 = y2 * W, rB2 = (y2 + 1) * W;
        for (var x2 = 1; x2 < wm; x2++) {
          var xm2 = x2 - 1, xp2 = x2 + 1;
          var hTL2 = (uBump32[rT2 + xm2] >>> 24) & 255, hT2 = (uBump32[rT2 + x2] >>> 24) & 255, hTR2 = (uBump32[rT2 + xp2] >>> 24) & 255;
          var hL2  = (uBump32[rC2 + xm2] >>> 24) & 255,                                           hR2  = (uBump32[rC2 + xp2] >>> 24) & 255;
          var hBL2 = (uBump32[rB2 + xm2] >>> 24) & 255, hB2 = (uBump32[rB2 + x2] >>> 24) & 255, hBR2 = (uBump32[rB2 + xp2] >>> 24) & 255;
          var dX2 = (hTR2 + (hR2 << 1) + hBR2) - (hTL2 + (hL2 << 1) + hBL2);
          var dY2 = (hBL2 + (hB2 << 1) + hBR2) - (hTL2 + (hT2 << 1) + hTR2);
          var ix2 = CLAMP_LUT[(128 + ((dX2 * shiftScale) >> 10)) + 256];
          var iy2 = CLAMP_LUT[(128 + ((dY2 * shiftScale) >> 10)) + 256];
          dstU32[rC2 + x2] = SOBEL_PACK_LUT[(iy2 << 8) | ix2];
        }
      }
    }

    function readH(idx) {
      return shiftMask === 0 ? (uBump32[idx] & 255) : ((uBump32[idx] >>> 24) & 255);
    }
    function idxX(v) {
      return wrapPeriodic !== false ? ((v + W) & wm) : (v < 0 ? 0 : (v >= W ? wm : v));
    }
    function idxY(v) {
      return wrapPeriodic !== false ? ((v + H) & hm) : (v < 0 ? 0 : (v >= H ? hm : v));
    }
    function evalBorder(bx, by) {
      var xL = idxX(bx - 1), xR = idxX(bx + 1);
      var rT = idxY(by - 1) * W, rC = by * W, rB = idxY(by + 1) * W;
      var dX = (readH(rT + xR) + (readH(rC + xR) << 1) + readH(rB + xR)) -
               (readH(rT + xL) + (readH(rC + xL) << 1) + readH(rB + xL));
      var dY = (readH(rB + xL) + (readH(rB + bx) << 1) + readH(rB + xR)) -
               (readH(rT + xL) + (readH(rT + bx) << 1) + readH(rT + xR));
      var ix = 128 + ((dX * shiftScale) >> 10);
      var iy = 128 + ((dY * shiftScale) >> 10);
      if (ix < 0) ix = 0; else if (ix > 255) ix = 255;
      if (iy < 0) iy = 0; else if (iy > 255) iy = 255;
      dstU32[rC + bx] = SOBEL_PACK_LUT[(iy << 8) | ix];
    }
    for (var bx = 0; bx < W; bx++) {
      evalBorder(bx, 0);
      evalBorder(bx, hm);
    }
    for (var by = 1; by < hm; by++) {
      evalBorder(0, by);
      evalBorder(wm, by);
    }
  }

  // Float32Array(W*H) [0.0..1.0] からの外部互換ラッパー
  function bakeSobelNormalCanvas(heightField, W, H, strength, wrapPeriodic) {
    var cNormal = document.createElement('canvas');
    cNormal.width = W;
    cNormal.height = H;
    var ctx = cNormal.getContext('2d');
    var dNormal = ctx.createImageData(W, H);
    var uNormal = new Uint32Array(dNormal.data.buffer);
    var tmpBump = new Uint32Array(W * H);
    for (var i = 0; i < W * H; i++) {
      tmpBump[i] = packGray(heightField[i] * 255.0);
    }
    bakeSobelNormalFromBump32(tmpBump, W, H, strength, wrapPeriodic, uNormal);
    ctx.putImageData(dNormal, 0, 0);
    return cNormal;
  }

  var IMG_POOL = {};
  function getScratchPool(ctx, w, h) {
    var key = w + 'x' + h;
    var entry = IMG_POOL[key];
    if (!entry) {
      var dC = ctx.createImageData(w, h);
      var dB = ctx.createImageData(w, h);
      var dR = ctx.createImageData(w, h);
      var dN = ctx.createImageData(w, h);
      entry = {
        dColor: dC, dBump: dB, dRough: dR, dNormal: dN,
        uColor: new Uint32Array(dC.data.buffer),
        uBump: new Uint32Array(dB.data.buffer),
        uRough: new Uint32Array(dR.data.buffer),
        uNormal: new Uint32Array(dN.data.buffer)
      };
      IMG_POOL[key] = entry;
    }
    return entry;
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
    var pool = getScratchPool(cColor.getContext('2d'), w, h);
    return {
      w: w,
      h: h,
      cColor: cColor,
      cBump: cBump,
      cRough: cRough,
      dColor: pool.dColor,
      dBump: pool.dBump,
      dRough: pool.dRough,
      dNormal: pool.dNormal,
      uColor: pool.uColor,
      uBump: pool.uBump,
      uRough: pool.uRough,
      uNormal: pool.uNormal
    };
  }

  function finalizeTextureSet(THREE, pair, repeatX, repeatY, isSRGB, normalStrength, clampEdge) {
    pair.cColor.getContext('2d').putImageData(pair.dColor, 0, 0);
    pair.cBump.getContext('2d').putImageData(pair.dBump, 0, 0);
    pair.cRough.getContext('2d').putImageData(pair.dRough, 0, 0);

    var cNormal = document.createElement('canvas');
    cNormal.width = pair.w;
    cNormal.height = pair.h;
    var nCtx = cNormal.getContext('2d');
    bakeSobelNormalFromBump32(pair.uBump, pair.w, pair.h, normalStrength || 2.0, !clampEdge, pair.uNormal);
    nCtx.putImageData(pair.dNormal, 0, 0);

    var map = new THREE.CanvasTexture(pair.cColor);
    var normalMap = new THREE.CanvasTexture(cNormal);
    var bumpMap = new THREE.CanvasTexture(pair.cBump);
    var roughnessMap = new THREE.CanvasTexture(pair.cRough);

    var wrapMode = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    var list = [map, normalMap, bumpMap, roughnessMap];
    for (var i = 0; i < list.length; i++) {
      list[i].wrapS = wrapMode;
      list[i].wrapT = wrapMode;
      if (!clampEdge) {
        list[i].repeat.set(repeatX || 1, repeatY || 1);
      }
      list[i].needsUpdate = true;
    }
    if (isSRGB !== false && THREE.sRGBEncoding) {
      map.encoding = THREE.sRGBEncoding;
    }
    return { map: map, normalMap: normalMap, bumpMap: bumpMap, roughnessMap: roughnessMap };
  }

  // 1. スモークドオーク幅広無垢フローリング (1024x1024, repeat 2.4x2.4, normalStrength = 2.1)
  function createWoodFloorTextures(THREE) {
    var W = 1024, H = 1024;
    var p = makeCanvasPair(W, H);
    var uc = p.uColor, ub = p.uBump, ur = p.uRough;
    var grainGrid = bakeFBMGrid(48, 14, 3, 3, 107);
    var warpGrid = bakeFBMGrid(48, 6, 4, 2, 131);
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

    var seamColor32 = packRGBA(30, 18, 11);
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
          var coreBump = 152 - lateWood * 30 - pore * 54 + (aniso - 0.5) * 24;
          var rough = 86 + lateWood * 28 + pore * 28 + (1 - aniso) * 18;
          if (rough < 86) rough = 86; else if (rough > 142) rough = 142;
          var rGray = GRAY32_LUT[(rough | 0) + 256];

          if (minS0 < 1.55) {
            uc[p0] = seamColor32; ub[p0] = seamBump32; ur[p0] = seamRough32;
          } else {
            var ch0 = minS0 < 3.5 ? (0.82 + 0.0923 * (minS0 - 1.55)) : 1.0;
            var t0 = coreTone * ch0;
            var b0 = minS0 < 3.5 ? coreBump * (0.68 + 0.16 * (minS0 - 1.55)) : coreBump;
            uc[p0] = packRGBA(baseR * t0, baseG * t0, baseB * t0);
            ub[p0] = GRAY32_LUT[(b0 | 0) + 256];
            ur[p0] = rGray;
          }

          if (minS1 < 1.55) {
            uc[p1] = seamColor32; ub[p1] = seamBump32; ur[p1] = seamRough32;
          } else {
            var ch1 = minS1 < 3.5 ? (0.82 + 0.0923 * (minS1 - 1.55)) : 1.0;
            var t1 = coreTone * ch1 * 0.996;
            var b1 = minS1 < 3.5 ? coreBump * (0.68 + 0.16 * (minS1 - 1.55)) : coreBump;
            uc[p1] = packRGBA(baseR * t1, baseG * t1, baseB * t1);
            ub[p1] = GRAY32_LUT[(b1 | 0) + 256];
            ur[p1] = rGray;
          }
        }
      }
    }
    return finalizeTextureSet(THREE, p, 2.4, 2.4, true, 2.1, false);
  }

  // 2. アイロン台専用・耐熱キルティング綿キャンバスカバー (512x512, repeat 4.0x3.0, normalStrength = 2.4)
  function createIroningPadCoverTextures(THREE) {
    var W = 512, H = 512;
    var p = makeCanvasPair(W, H);
    var uc = p.uColor, ub = p.uBump, ur = p.uRough;
    var cottonGrid = bakeFBMGrid(48, 8, 8, 2, 241);
    var sin32 = new Float32Array(32);
    for (var s = 0; s < 32; s++) sin32[s] = Math.sin((s / 32) * Math.PI);

    for (var y = 0; y < H; y++) {
      var mRow = ((y >> 2) & 127) << 7;
      var rowOff = y * W;
      for (var x = 0; x < W; x++) {
        var macro = cottonGrid[mRow | ((x >> 2) & 127)];
        var d1 = (x + y) & 31;
        var d2 = (x - y) & 31;
        var g1 = d1 < (32 - d1) ? d1 : (32 - d1);
        var g2 = d2 < (32 - d2) ? d2 : (32 - d2);
        var minG = g1 < g2 ? g1 : g2;

        var quiltPuff = Math.sqrt(sin32[d1] * sin32[d2]);
        var canvasWeave = (((x + y) & 1) ? 0.032 : -0.032) + (((x >> 2) & 3) === 0 ? -0.035 : 0.012);

        var shade = 0.94 + quiltPuff * 0.09 + canvasWeave + (macro - 0.5) * 0.04;
        var bump = 128 + quiltPuff * 76 + canvasWeave * 195;
        var rough = 216 + (1 - quiltPuff) * 20;

        if (minG < 2) {
          var along = (g1 < g2) ? (x - y) : (x + y);
          if ((((along >> 2) & 1) === 0) && minG === 0) {
            shade = 1.05; bump = 120; rough = 204;
          } else {
            shade *= 0.82; bump = 56; rough = 238;
          }
        }
        if (rough < 204) rough = 204; else if (rough > 240) rough = 240;

        var pIdx = rowOff + x;
        uc[pIdx] = packRGBA(186 * shade, 193 * shade, 187 * shade);
        ub[pIdx] = packGray(bump);
        ur[pIdx] = packGray(rough);
      }
    }
    return finalizeTextureSet(THREE, p, 4.0, 3.0, true, 2.4, false);
  }

  // 3. 深煎りダークウォールナット家具材 (512x512, repeat 1.5x1.5, normalStrength = 1.6)
  function createTimberFurnitureTextures(THREE) {
    var W = 512, H = 512;
    var p = makeCanvasPair(W, H);
    var uc = p.uColor, ub = p.uBump, ur = p.uRough;
    var streakGrid = bakeFBMGrid(48, 28, 3, 3, 203);
    var subtleGrid = bakeFBMGrid(48, 8, 2, 2, 227);

    for (var y = 0; y < H; y++) {
      var gRow = ((y >> 2) & 127) << 7;
      var rowOff = y * W;
      var yPore = y >> 3;
      for (var x = 0; x < W; x++) {
        var gx = (x >> 2) & 127;
        var st = streakGrid[gRow | gx];
        var sb = subtleGrid[gRow | gx];
        var microPore = NOISE_LUT[(x * 73 ^ yPore * 179 ^ 211) & 4095];
        var vessel = microPore > 0.84 ? (microPore - 0.84) * 4.5 : 0;

        var grainTone = 0.78 + st * 0.36 + (sb - 0.5) * 0.16 - vessel * 0.22;
        var pIdx = rowOff + x;
        uc[pIdx] = packRGBA(56 * grainTone, 38 * grainTone, 26 * grainTone);
        ub[pIdx] = packGray(132 + (st - 0.5) * 52 - vessel * 52);
        ur[pIdx] = packGray(74 + (1 - st) * 34 + vessel * 18);
      }
    }
    return finalizeTextureSet(THREE, p, 1.5, 1.5, true, 1.6, false);
  }

  // 4. 高精細平織りリネン・コットン布地 マスター織り場事前生成＋共有Sobel normalMap (各1024x1024, normalStrength = 2.2)
  function buildMasterLinenField() {
    var W = 1024, H = 1024, TW = 512;
    var count = W * H;
    var shadeMilli = new Uint16Array(count);
    var bump32 = new Uint32Array(count);
    var rough32 = new Uint32Array(count);
    var tileBump32 = new Uint32Array(TW * TW);

    var macroGrid = bakeFBMGrid(48, 8, 8, 2, 331);
    var slubX = new Float32Array(TW);
    var slubY = new Float32Array(TW);
    var yarnCrown = [0.30, 0.92, 0.97, 0.34];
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
      var tbRow = y * TW;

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
        var b32 = GRAY32_LUT[((82 + whNep * 145) | 0) + 256];
        rowS[x] = (shade * 1024) | 0;
        rowB[x] = b32;
        tileBump32[tbRow + x] = b32;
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

    var tileNormal32 = new Uint32Array(TW * TW);
    bakeSobelNormalFromBump32(tileBump32, TW, TW, 2.2, true, tileNormal32);
    var normal32 = new Uint32Array(count);
    for (var ny = 0; ny < TW; ny++) {
      var nRow = tileNormal32.subarray(ny * TW, (ny + 1) * TW);
      var nr0 = ny * W;
      var nr1 = (ny + TW) * W;
      normal32.set(nRow, nr0); normal32.set(nRow, nr0 + TW);
      normal32.set(nRow, nr1); normal32.set(nRow, nr1 + TW);
    }

    return { W: W, H: H, shadeMilli: shadeMilli, bump32: bump32, rough32: rough32, normal32: normal32 };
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

      master.cNormal = document.createElement('canvas');
      master.cNormal.width = W; master.cNormal.height = H;
      var dn = master.cNormal.getContext('2d').createImageData(W, H);
      new Uint32Array(dn.data.buffer).set(master.normal32);
      master.cNormal.getContext('2d').putImageData(dn, 0, 0);
    }
    var cColor = document.createElement('canvas');
    cColor.width = W; cColor.height = H;
    var dColor = cColor.getContext('2d').createImageData(W, H);
    var uc = new Uint32Array(dColor.data.buffer);
    var sm = master.shadeMilli;
    var br = baseRGB[0], bg = baseRGB[1], bb = baseRGB[2];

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
    var normalMap = new THREE.CanvasTexture(master.cNormal);
    var bumpMap = new THREE.CanvasTexture(master.cBump);
    var roughnessMap = new THREE.CanvasTexture(master.cRough);
    var list = [map, normalMap, bumpMap, roughnessMap];
    for (var i = 0; i < list.length; i++) {
      list[i].wrapS = THREE.RepeatWrapping;
      list[i].wrapT = THREE.RepeatWrapping;
      list[i].repeat.set(repX || 7, repY || 5);
      list[i].needsUpdate = true;
    }
    if (THREE.sRGBEncoding) map.encoding = THREE.sRGBEncoding;
    return { map: map, normalMap: normalMap, bumpMap: bumpMap, roughnessMap: roughnessMap };
  }

  // 5. 石灰砂漆喰の上部内壁 (512x512, repeat 2.5x2.0, normalStrength = 1.8)
  function createLimePlasterWallTextures(THREE) {
    var W = 512, H = 512;
    var p = makeCanvasPair(W, H);
    var uc = p.uColor, ub = p.uBump, ur = p.uRough;
    var trowelGrid1 = bakeFBMGrid(48, 5, 5, 3, 503);
    var trowelGrid2 = bakeFBMGrid(48, 15, 15, 2, 523);
    var invW = 1 / W, invH = 1 / H;

    for (var y = 0; y < H; y++) {
      var v = y * invH;
      var gRow1 = ((y >> 2) & 127) << 7;
      var rowOff = y * W;
      for (var x = 0; x < W; x++) {
        var u = x * invW;
        var f1 = trowelGrid1[gRow1 | ((x >> 2) & 127)];
        var f2 = sampleGrid(trowelGrid2, 127, 128, u + f1 * 0.08, v - f1 * 0.06);
        var sandGrit = NOISE_LUT[(x * 73 ^ y * 179 ^ 541) & 4095];
        var delta = (f1 - 0.5) * 10 + (f2 - 0.5) * 6 + (sandGrit - 0.5) * 7;

        var pIdx = rowOff + x;
        uc[pIdx] = packRGBA(235 + delta, 230 + delta * 0.96, 221 + delta * 0.90);
        ub[pIdx] = packGray(120 + (f2 - 0.5) * 48 + (sandGrit - 0.5) * 52);
        ur[pIdx] = packGray(218 + (1 - f1) * 18 + sandGrit * 12);
      }
    }
    return finalizeTextureSet(THREE, p, 2.5, 2.0, true, 1.8, false);
  }

  // 6. 室内腰壁用・塗装ビーズボード (512x512, repeat 3.5x1.2, normalStrength = 2.6)
  function createPaintedBeadboardTextures(THREE) {
    var W = 512, H = 512;
    var p = makeCanvasPair(W, H);
    var uc = p.uColor, ub = p.uBump, ur = p.uRough;
    var brushGrid = bakeFBMGrid(48, 12, 3, 2, 563);

    var profAO = new Float32Array(32);
    var profBump = new Float32Array(32);
    var profRough = new Float32Array(32);
    for (var lx = 0; lx < 32; lx++) {
      if (lx < 3) {
        var tV = Math.abs(lx - 1.3) / 1.4;
        profAO[lx] = 0.64 + 0.32 * tV;
        profBump[lx] = 28 + tV * 115;
        profRough[lx] = 168;
      } else if (lx < 7) {
        var bn = (lx - 4.6) / 2.2;
        var arc = Math.sqrt(Math.max(0, 1 - bn * bn));
        profAO[lx] = 0.86 + 0.18 * arc;
        profBump[lx] = 108 + arc * 88;
        profRough[lx] = 134 + (1 - arc) * 20;
      } else if (lx < 9) {
        var sg = Math.abs(lx - 7.8) / 1.1;
        profAO[lx] = 0.72 + 0.26 * sg;
        profBump[lx] = 48 + sg * 112;
        profRough[lx] = 166;
      } else {
        profAO[lx] = 1.0;
        profBump[lx] = 166;
        profRough[lx] = 148;
      }
    }

    for (var y = 0; y < H; y++) {
      var gRow = ((y >> 2) & 127) << 7;
      var rowOff = y * W;
      var yb = y >> 3;
      for (var x = 0; x < W; x++) {
        var bIdx = x >> 5;
        var lx2 = x & 31;
        var brush = brushGrid[gRow | ((x >> 2) & 127)];
        var fineBrush = NOISE_LUT[(x * 73 ^ yb * 179 ^ 577) & 4095] - 0.5;
        var boardVar = ((bIdx * 37) & 7) * 0.008 - 0.028;

        var mult = (1.0 + boardVar + (brush - 0.5) * 0.04 + fineBrush * 0.02) * profAO[lx2];
        var pIdx = rowOff + x;
        uc[pIdx] = packRGBA(94 * mult, 112 * mult, 108 * mult);
        ub[pIdx] = packGray(profBump[lx2] + fineBrush * 12);
        var rv = profRough[lx2] + (0.5 - brush) * 14;
        ur[pIdx] = packGray(rv < 132 ? 132 : (rv > 172 ? 172 : rv));
      }
    }
    return finalizeTextureSet(THREE, p, 3.5, 1.2, true, 2.6, false);
  }

  // 7. 屋外ガーデン石垣専用・自然石積み (512x512, repeat 3.0x1.5, normalStrength = 3.2)
  function createGardenStoneTextures(THREE) {
    var W = 512, H = 512;
    var p = makeCanvasPair(W, H);
    var uc = p.uColor, ub = p.uBump, ur = p.uRough;
    var stoneGrid = bakeFBMGrid(48, 10, 10, 3, 593);
    var warpGrid = bakeFBMGrid(48, 6, 6, 2, 601);
    var invW = 1 / W, invH = 1 / H;

    for (var y = 0; y < H; y++) {
      var v = y * invH;
      var gRow = ((y >> 2) & 127) << 7;
      var rowOff = y * W;
      for (var x = 0; x < W; x++) {
        var u = x * invW;
        var gx = (x >> 2) & 127;
        var warp = warpGrid[gRow | gx] - 0.5;
        var mineral = stoneGrid[gRow | gx];
        var grit = NOISE_LUT[((x >> 1) * 73 ^ (y >> 1) * 179 ^ 613) & 4095];

        var ry = (v + warp * 0.055) * 6.0 + 12.0;
        var rIdx = ry | 0;
        var fy = ry - rIdx;
        var rowStagger = NOISE_LUT[(rIdx * 73 ^ 7 * 179 ^ 617) & 4095];
        var colScale = 3.0 + (rIdx & 1);
        var ux = (u + rowStagger + warp * 0.07) * colScale + 12.0;
        var cIdx = ux | 0;
        var fx = ux - cIdx;

        var mY = (fy < 0.5 ? fy : 1 - fy) * 14.0;
        var mX = (fx < 0.5 ? fx : 1 - fx) * 11.0;
        var mortar = mY < mX ? mY : mX;

        var r, g, b, bump, rough;
        if (mortar < 0.52) {
          var mShade = 0.58 + mortar * 0.36;
          r = (88 + grit * 14) * mShade;
          g = (88 + grit * 14) * mShade;
          b = (82 + grit * 12) * mShade;
          bump = 24 + mortar * 46;
          rough = 240;
        } else {
          var stoneTone = 0.82 + 0.34 * NOISE_LUT[(cIdx * 73 ^ rIdx * 179 ^ 631) & 4095];
          var moss = NOISE_LUT[((cIdx + 19) * 73 ^ (rIdx + 5) * 179 ^ 641) & 4095] > 0.58 ? Math.max(0, mineral - 0.40) * 0.82 : 0;
          var edgeRound = Math.min(1, (mortar - 0.52) * 2.1);
          var er = 0.76 + 0.24 * edgeRound;
          r = (118 * stoneTone + (mineral - 0.5) * 28 + grit * 10 - moss * 28) * er;
          g = (116 * stoneTone + (mineral - 0.5) * 26 + grit * 10 + moss * 22) * er;
          b = (108 * stoneTone + (mineral - 0.5) * 24 + grit * 9 - moss * 22) * er;
          bump = 112 + edgeRound * 62 + mineral * 48 + grit * 20;
          rough = 186 + (1 - mineral) * 38 + moss * 18;
        }

        var pIdx = rowOff + x;
        uc[pIdx] = packRGBA(r, g, b);
        ub[pIdx] = packGray(bump);
        ur[pIdx] = packGray(rough);
      }
    }
    return finalizeTextureSet(THREE, p, 3.0, 1.5, true, 3.2, false);
  }

  // 8. 前景ランドリーバスケット用・ラタン（籐）網代編み (512x512, repeat 3.0x2.0, normalStrength = 3.0)
  function createWickerRattanTextures(THREE) {
    var W = 512, H = 512;
    var p = makeCanvasPair(W, H);
    var uc = p.uColor, ub = p.uBump, ur = p.uRough;
    var sin32 = new Float32Array(32);
    var sqrtSin32 = new Float32Array(32);
    var sin16 = new Float32Array(16);
    var sqrtSin16 = new Float32Array(16);
    for (var i = 0; i < 32; i++) {
      sin32[i] = Math.sin(((i + 0.5) / 32) * Math.PI);
      sqrtSin32[i] = Math.sqrt(sin32[i]);
    }
    for (var j = 0; j < 16; j++) {
      sin16[j] = Math.sin(((j + 0.5) / 16) * Math.PI);
      sqrtSin16[j] = Math.sqrt(sin16[j]);
    }

    for (var y = 0; y < H; y++) {
      var row = y >> 4;
      var ly = y & 15;
      var fy = (ly + 0.5) * 0.0625;
      var minFy = fy < (1 - fy) ? fy : (1 - fy);
      var rowOff = y * W;
      for (var x = 0; x < W; x++) {
        var col = x >> 5;
        var lx = x & 31;
        var fx = (lx + 0.5) * 0.03125;
        var minFx = (fx < (1 - fx) ? fx : (1 - fx)) * 1.4;
        var edgeGap = minFy < minFx ? minFy : minFx;
        var horizOver = ((row + col) & 1) === 0;

        var heightVal, fiber, strandTone;
        if (horizOver) {
          heightVal = (0.35 + 0.65 * sin32[lx]) * sqrtSin16[ly];
          fiber = NOISE_LUT[((x >> 2) * 73 ^ y * 179 ^ 653) & 4095] - 0.5;
          strandTone = 0.90 + 0.20 * NOISE_LUT[(row * 73 ^ col * 179 ^ 659) & 4095];
        } else {
          heightVal = (0.28 + 0.62 * sin16[ly]) * sqrtSin32[lx];
          fiber = NOISE_LUT[(x * 73 ^ (y >> 2) * 179 ^ 661) & 4095] - 0.5;
          strandTone = 0.84 + 0.20 * NOISE_LUT[((col + 17) * 73 ^ row * 179 ^ 673) & 4095];
        }

        var ao = edgeGap < 0.12 ? (0.34 + (edgeGap / 0.12) * 0.66) : (0.56 + 0.48 * heightVal);
        var shade = strandTone * ao + fiber * 0.08;
        var bump = 38 + clamp01(heightVal * (edgeGap < 0.09 ? 0.35 : 1.0)) * 188;
        var rough = 95 + (1 - heightVal) * 48 + Math.abs(fiber) * 14;
        if (rough < 95) rough = 95; else if (rough > 155) rough = 155;

        var pIdx = rowOff + x;
        uc[pIdx] = packRGBA(156 * shade, 112 * shade, 64 * shade);
        ub[pIdx] = packGray(bump);
        ur[pIdx] = packGray(rough);
      }
    }
    return finalizeTextureSet(THREE, p, 3.0, 2.0, true, 3.0, false);
  }

  // 9. 床敷き平織りコットンラグ (512x512, repeat 1.0x1.0, normalStrength = 2.5)
  function createWovenRugTextures(THREE) {
    var W = 512, H = 512;
    var p = makeCanvasPair(W, H);
    var uc = p.uColor, ub = p.uBump, ur = p.uRough;
    var cottonVar = bakeFBMGrid(48, 6, 6, 2, 683);

    for (var y = 0; y < H; y++) {
      var v = y / H;
      var gRow = ((y >> 2) & 127) << 7;
      var ribWave = 0.5 + 0.5 * Math.sin((y / 3.0) * Math.PI * 2);
      var dv = v < 0.5 ? v : (1 - v);
      var isSideTrim = (dv < 0.022);
      var rowOff = y * W;
      var y3 = (y / 3) | 0;

      for (var x = 0; x < W; x++) {
        var u = x / W;
        var macro = cottonVar[gRow | ((x >> 2) & 127)];
        var slub = NOISE_LUT[((x >> 2) * 73 ^ (y >> 1) * 179 ^ 691) & 4095] - 0.5;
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
    return finalizeTextureSet(THREE, p, 1.0, 1.0, true, 2.5, false);
  }

  // 10. 透明ガラス用・微細結露法線＆ラフネスマップ (512x512, normalStrength = 1.9)
  function createClearGlassDropletsTextures(THREE) {
    var W = 512, H = 512;
    var p = makeCanvasPair(W, H);
    var uc = p.uColor, ub = p.uBump, ur = p.uRough;
    var mistGrid = bakeFBMGrid(48, 6, 6, 2, 701);
    var white32 = packRGBA(254, 254, 255);

    for (var y = 0; y < H; y++) {
      var gRow = ((y >> 2) & 127) << 7;
      var cy = y >> 4;
      var lyBase = (y & 15) * 0.0625;
      var rowOff = y * W;

      for (var x = 0; x < W; x++) {
        var cx = x >> 4;
        var hasDrop = NOISE_LUT[(cx * 73 ^ cy * 179 ^ 733) & 4095] > 0.62;
        var dropDome = 0;
        if (hasDrop) {
          var lx = (x & 15) * 0.0625 - (0.25 + 0.5 * NOISE_LUT[(cx * 73 ^ cy * 179 ^ 719) & 4095]);
          var ly = lyBase - (0.25 + 0.5 * NOISE_LUT[(cx * 73 ^ cy * 179 ^ 727) & 4095]);
          var r2 = lx * lx + ly * ly;
          if (r2 < 0.08) dropDome = Math.sqrt(1 - r2 * 12.5);
        }
        var mist = mistGrid[gRow | ((x >> 2) & 127)];
        var pIdx = rowOff + x;
        uc[pIdx] = white32;
        ub[pIdx] = packGray(128 + dropDome * 110 + (mist - 0.5) * 10);
        ur[pIdx] = packGray(dropDome > 0.05 ? 6 : (10 + (mist > 0.45 ? (mist - 0.45) * 68 : 0)));
      }
    }
    return finalizeTextureSet(THREE, p, 1.5, 1.5, false, 1.9, false);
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
    var cloudGrid = bakeFBMGrid(48, 4, 4, 3, 751);

    for (var y = 0; y < S; y++) {
      var ny = (y / S) * 2 - 1;
      var gRow = ((y >> 1) & 127) << 7;
      var rowOff = y * S;
      for (var x = 0; x < S; x++) {
        var nx = (x / S) * 2 - 1;
        var r = Math.sqrt(nx * nx + ny * ny);
        var fbm = cloudGrid[gRow | ((x >> 1) & 127)];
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

  // 12. 異方性ヘアライン研磨スチール ＆ サテン真鍮 (512x512, normalStrength = 1.2)
  function createBrushedMetalTextures(THREE, isBrass) {
    var W = 512, H = 512;
    var p = makeCanvasPair(W, H);
    var uc = p.uColor, ub = p.uBump, ur = p.uRough;
    var sheenGrid = bakeFBMGrid(48, 4, 8, 2, isBrass ? 457 : 463);
    var sA = isBrass ? 401 : 419;
    var sB = isBrass ? 431 : 443;

    for (var y = 0; y < H; y++) {
      var gRow = ((y >> 2) & 127) << 7;
      var brushLine = NOISE_LUT[(3 * 73 ^ y * 179 ^ sA) & 4095];
      var rowOff = y * W;
      for (var x = 0; x < W; x++) {
        var aniso = NOISE_LUT[((x >> 4) * 73 ^ y * 179 ^ sB) & 4095];
        var sheen = sheenGrid[gRow | ((x >> 2) & 127)];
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
        ub[pIdx] = packGray(118 + streak * 36);
      }
    }
    return finalizeTextureSet(THREE, p, 1.5, 1.5, true, 1.2, false);
  }

  // 13. 観葉植物葉脈・素焼きテラコッタ (512x512, normalStrength = 2.0)
  function createBotanicalAndEarthTextures(THREE, mode) {
    var W = 512, H = 512;
    var p = makeCanvasPair(W, H);
    var uc = p.uColor, ub = p.uBump, ur = p.uRough;
    var fbmGrid = bakeFBMGrid(48, 10, 10, 3, mode === 'terracotta' ? 709 : 757);
    var invW = 1 / W, invH = 1 / H;

    for (var y = 0; y < H; y++) {
      var v = y * invH;
      var gRow = ((y >> 2) & 127) << 7;
      var rowOff = y * W;
      for (var x = 0; x < W; x++) {
        var u = x * invW;
        var fbm = fbmGrid[gRow | ((x >> 2) & 127)];
        var micro = NOISE_LUT[((x >> 1) * 73 ^ (y >> 1) * 179 ^ 727) & 4095];
        var r, g, b, bump, rough;

        if (mode === 'terracotta') {
          var throwRing = TOOTH_SIN_LUT[(((v * 26 + (fbm - 0.5) * 0.8) * 256) | 0) & 255];
          var efflo = (fbm > 0.63 && micro > 0.68) ? (fbm - 0.63) * 1.4 : 0;
          r = 166 + (fbm - 0.5) * 28 + throwRing * 10 + efflo * 58;
          g = 86 + (fbm - 0.5) * 18 + throwRing * 6 + efflo * 56;
          b = 56 + (fbm - 0.5) * 14 + throwRing * 4 + efflo * 52;
          bump = 116 + throwRing * 38 + (micro - 0.5) * 34 + efflo * 26;
          rough = 185 + (1 - throwRing) * 25 + efflo * 20;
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
          bump = 116 + veinLift * 92 + (micro - 0.5) * 14;
          rough = 64 + (1 - fbm) * 32 + veinLift * 22;
        }

        var pIdx = rowOff + x;
        uc[pIdx] = packRGBA(r, g, b);
        ub[pIdx] = packGray(bump);
        ur[pIdx] = packGray(rough);
      }
    }
    return finalizeTextureSet(THREE, p, 1, 1, true, 2.0, false);
  }

  // 14. 高精細中庭芝生 meadowGround (1024x1024, repeat 8.0x7.0, normalStrength = 2.4)
  // 512x512精密タイルを2x2シームレス展開＋長周期マクロ陰影変調で1024x1024高精細と超高速(<15ms)を両立
  function createMeadowGroundTextures(THREE) {
    var W = 1024, H = 1024;
    var p = makeCanvasPair(W, H);
    var uc = p.uColor, ub = p.uBump, ur = p.uRough;
    var patchGrid = bakeFBMGrid(48, 7, 7, 3, 739);
    var cloverGrid = bakeFBMGrid(48, 14, 14, 2, 761);

    for (var y = 0; y < H; y += 2) {
      var gRow = ((y >> 3) & 127) << 7;
      var rowOff0 = y * W;
      var rowOff1 = rowOff0 + W;
      var bladeY0 = y >> 2;
      var bladeY1 = (y + ((y * 3) & 7)) >> 2;

      for (var x = 0; x < W; x++) {
        var gx = (x >> 3) & 127;
        var fbm = patchGrid[gRow | gx];
        var clv = cloverGrid[gRow | gx];

        var b0a = NOISE_LUT[(x * 73 ^ bladeY0 * 179 ^ 787) & 4095];
        var b0b = NOISE_LUT[(((x + (y >> 1)) >> 1) * 97 ^ bladeY1 * 151 ^ 809) & 4095];
        var peak0 = b0a > b0b ? b0a : b0b;
        var b1a = NOISE_LUT[(x * 73 ^ (bladeY0 + 1) * 179 ^ 787) & 4095];
        var peak1 = b1a > b0b ? b1a : b0b;

        var clvSpot = (clv > 0.62 && fbm > 0.44 && NOISE_LUT[((x >> 2) * 53 ^ (y >> 2) * 131 ^ 823) & 4095] > 0.52) ? 1.0 : 0.0;

        // Row y
        var soil0 = peak0 < 0.27 ? (0.27 - peak0) * 3.7 : 0.0;
        var sun0 = peak0 > 0.62 ? (peak0 - 0.62) * 2.63 : 0.0;
        var lush0 = fbm * 0.65 + sun0 * 0.45;
        if (lush0 > 1) lush0 = 1;
        var p0 = rowOff0 + x;
        uc[p0] = packRGBA(
          42 + lush0 * 54 + clvSpot * 10 - soil0 * 14,
          58 + lush0 * 90 + clvSpot * 18 - soil0 * 22,
          30 + lush0 * 32 + clvSpot * 12 - soil0 * 10
        );
        ub[p0] = packGray(84 + peak0 * 92 + fbm * 42 + clvSpot * 24 - soil0 * 52);
        ur[p0] = packGray(178 + (1.0 - sun0) * 34 + soil0 * 26 - clvSpot * 14);

        // Row y + 1
        var soil1 = peak1 < 0.27 ? (0.27 - peak1) * 3.7 : 0.0;
        var sun1 = peak1 > 0.62 ? (peak1 - 0.62) * 2.63 : 0.0;
        var lush1 = fbm * 0.65 + sun1 * 0.45;
        if (lush1 > 1) lush1 = 1;
        var p1 = rowOff1 + x;
        uc[p1] = packRGBA(
          42 + lush1 * 54 + clvSpot * 10 - soil1 * 14,
          58 + lush1 * 90 + clvSpot * 18 - soil1 * 22,
          30 + lush1 * 32 + clvSpot * 12 - soil1 * 10
        );
        ub[p1] = packGray(84 + peak1 * 92 + fbm * 42 + clvSpot * 24 - soil1 * 52);
        ur[p1] = packGray(178 + (1.0 - sun1) * 34 + soil1 * 26 - clvSpot * 14);
      }
    }
    return finalizeTextureSet(THREE, p, 8.0, 7.0, true, 2.4, false);
  }

  // 15. 屋外自然樹皮 treeBark (512x512, repeat 2.0x3.5, normalStrength = 3.0)
  function createTreeBarkTextures(THREE) {
    var W = 512, H = 512;
    var p = makeCanvasPair(W, H);
    var uc = p.uColor, ub = p.uBump, ur = p.uRough;
    var barkFBM = bakeFBMGrid(48, 18, 3, 3, 839);
    var warpFBM = bakeFBMGrid(48, 6, 4, 2, 853);
    var lichenFBM = bakeFBMGrid(48, 7, 7, 3, 863);
    var invW = 1 / W;

    for (var y = 0; y < H; y++) {
      var gRow = ((y >> 2) & 127) << 7;
      var rowOff = y * W;
      var yh = y >> 1;
      for (var x = 0; x < W; x++) {
        var u = x * invW;
        var gx = (x >> 2) & 127;
        var warp = warpFBM[gRow | gx] - 0.5;
        var gxW = (((u + warp * 0.07) * 128 + 512) | 0) & 127;
        var aniso = barkFBM[gRow | gxW];
        var lich = lichenFBM[gRow | gx];
        var grit = NOISE_LUT[(x * 73 ^ yh * 179 ^ 877) & 4095] - 0.5;

        // 事前計算 BARK_PLATE_LUT で Math.pow/sin を完全排除
        var phIdx = (((u * 7.5 + warp * 1.2 + (aniso - 0.5) * 0.325) * 512 + 4096) | 0) & 511;
        var plate = BARK_PLATE_LUT[phIdx];
        var ridgeH = clamp01(plate * 0.72 + aniso * 0.34 + grit * 0.08 - 0.08);

        var r = 31 + ridgeH * 55 + grit * 7;
        var g = 25 + ridgeH * 48 + grit * 6;
        var b = 20 + ridgeH * 39 + grit * 5;

        if (lich > 0.63 && ridgeH > 0.42) {
          var lm = (lich - 0.63) * 2.3;
          if (lm > 0.72) lm = 0.72;
          r = r * (1 - lm) + 96 * lm;
          g = g * (1 - lm) + 108 * lm;
          b = b * (1 - lm) + 82 * lm;
        }

        var rough = 216 + (1.0 - ridgeH) * 30 + (grit >= 0 ? grit : -grit) * 6;
        if (rough > 248) rough = 248;

        var pIdx = rowOff + x;
        uc[pIdx] = packRGBA(r, g, b);
        ub[pIdx] = packGray(28 + ridgeH * 204);
        ur[pIdx] = packGray(rough);
      }
    }
    return finalizeTextureSet(THREE, p, 2.0, 3.5, true, 3.0, false);
  }

  // 16. RGBAアルファカットアウト7葉小枝 treeLeafSprig (512x512, ClampToEdgeWrapping, normalStrength = 2.2)
  function createTreeLeafSprigTextures(THREE) {
    var W = 512, H = 512;
    var p = makeCanvasPair(W, H);
    var uc = p.uColor, ub = p.uBump, ur = p.uRough;

    var alphaBuf = SCRATCH_ALPHA;
    var rgbR = SCRATCH_R, rgbG = SCRATCH_G, rgbB = SCRATCH_B;
    var roughBuf = SCRATCH_ROUGH, hBuf = SCRATCH_H;

    alphaBuf.fill(0);
    rgbR.fill(68); rgbG.fill(122); rgbB.fill(48);
    roughBuf.fill(112); hBuf.fill(0.43);

    var leaves = [
      { bx: 0.488, by: 0.82, ang: -1.06, len: 0.35, hw: 0.122, r: 58, g: 118, b: 44 },
      { bx: 0.512, by: 0.77, ang:  1.04, len: 0.36, hw: 0.124, r: 64, g: 126, b: 47 },
      { bx: 0.486, by: 0.61, ang: -0.86, len: 0.39, hw: 0.132, r: 72, g: 136, b: 50 },
      { bx: 0.510, by: 0.56, ang:  0.84, len: 0.39, hw: 0.130, r: 68, g: 132, b: 48 },
      { bx: 0.490, by: 0.40, ang: -0.60, len: 0.36, hw: 0.120, r: 84, g: 148, b: 56 },
      { bx: 0.506, by: 0.37, ang:  0.58, len: 0.35, hw: 0.118, r: 88, g: 152, b: 58 },
      { bx: 0.498, by: 0.27, ang: -0.03, len: 0.35, hw: 0.118, r: 96, g: 160, b: 64 }
    ];

    // 中央の小枝軸（細枝 RGB [68, 54, 38]）
    var invH = 1 / H, invW = 1 / W;
    for (var ty = (0.23 * H) | 0; ty < (0.97 * H) | 0; ty++) {
      var tv = ty * invH;
      var stemX = 0.50 + Math.sin((tv - 0.5) * 4.2) * 0.010;
      var stemRadPx = 2.2 + (tv - 0.23) * 3.4;
      var x0 = Math.max(0, (stemX * W - stemRadPx - 2) | 0);
      var x1 = Math.min(W - 1, (stemX * W + stemRadPx + 2) | 0);
      for (var tx = x0; tx <= x1; tx++) {
        var distPx = Math.abs(tx - stemX * W);
        var cov = clamp01((stemRadPx + 0.8 - distPx) * 0.6667);
        if (cov > 0) {
          var idx = ty * W + tx;
          var rn = distPx / (stemRadPx + 0.8);
          var cyl = Math.sqrt(rn < 1 ? 1 - rn * rn : 0);
          var sh = 0.78 + 0.32 * cyl;
          rgbR[idx] = 68 * sh; rgbG[idx] = 54 * sh; rgbB[idx] = 38 * sh;
          roughBuf[idx] = 196;
          hBuf[idx] = 0.46 + 0.20 * cyl;
          if (cov > alphaBuf[idx]) alphaBuf[idx] = cov;
        }
      }
    }

    // 7枚の重なり合う卵形鋸歯葉（LUT参照で Math.pow/sin ゼロ高速描画）
    for (var li = 0; li < leaves.length; li++) {
      var lf = leaves[li];
      var dirX = Math.sin(lf.ang);
      var dirY = -Math.cos(lf.ang);
      var perpX = -dirY, perpY = dirX;

      var tipX = lf.bx + dirX * lf.len;
      var tipY = lf.by + dirY * lf.len;
      var pad = lf.hw * 1.25;
      var minPxX = Math.max(1, ((Math.min(lf.bx, tipX) - pad) * W) | 0);
      var maxPxX = Math.min(W - 2, ((Math.max(lf.bx, tipX) + pad) * W) | 0);
      var minPxY = Math.max(1, ((Math.min(lf.by, tipY) - pad) * H) | 0);
      var maxPxY = Math.min(H - 2, ((Math.max(lf.by, tipY) + pad) * H) | 0);

      var invLen = 1.0 / lf.len;
      var seedL = 907 + li * 13;

      for (var py = minPxY; py <= maxPxY; py++) {
        var vy = py * invH - lf.by;
        var rowOff = py * W;
        var pyh = py >> 1;
        for (var px = minPxX; px <= maxPxX; px++) {
          var vx = px * invW - lf.bx;
          var along = (vx * dirX + vy * dirY) * invLen;
          if (along < -0.045 || along > 1.01) continue;
          var side = vx * perpX + vy * perpY;
          var absSide = side >= 0 ? side : -side;

          if (along < 0.015) {
            if (absSide < 0.0075) {
              var petCov = clamp01((0.0075 - absSide) * W * 0.8);
              var pId0 = rowOff + px;
              rgbR[pId0] = 72; rgbG[pId0] = 84; rgbB[pId0] = 42;
              roughBuf[pId0] = 148; hBuf[pId0] = 0.56;
              if (petCov > alphaBuf[pId0]) alphaBuf[pId0] = petCov;
            }
            if (along < 0.0) continue;
          }

          var envIdx = (along * 255) | 0;
          if (envIdx > 255) envIdx = 255;
          var baseEnv = OVATE_ENV_LUT[envIdx];
          var toothIdx = (((along * 12.0 - absSide * 3.0) * 256 + 1024) | 0) & 255;
          var toothAmp = (along > 0.08 && along < 0.94) ? (0.91 + 0.09 * TOOTH_SIN_LUT[toothIdx]) : 0.96;
          var halfW = lf.hw * baseEnv * toothAmp;

          var edgeDistPx = (halfW - absSide) * W;
          if (edgeDistPx <= -1.2) continue;
          var covL = (edgeDistPx + 1.0) * 0.5556;
          if (covL > 1) covL = 1; else if (covL < 0) covL = 0;

          var normSide = absSide / (halfW > 0.006 ? halfW : 0.006);
          var midrib = absSide < 0.0085 ? (1.0 - absSide * 117.6) * (1.0 - along * 0.45) : 0.0;
          var veinCoord = along * 9.5 - normSide * 1.45 + 10.0;
          var vDiff = (veinCoord - (veinCoord | 0)) - 0.5;
          var veinFrac = (vDiff >= 0 ? vDiff : -vDiff) * 2.0;
          var latVein = veinFrac > 0.76 ? ((veinFrac - 0.76) * 4.16) * (1.0 - normSide * 0.75) * baseEnv : 0.0;
          var veinLift = midrib > latVein * 0.78 ? midrib : latVein * 0.78;

          var bladeDome = 1.0 - normSide * normSide * 0.42;
          var cellNoise = NOISE_LUT[((px >> 1) * 73 ^ pyh * 179 ^ seedL) & 4095] - 0.5;
          var tipBright = 0.88 + 0.20 * along + 0.08 * normSide + cellNoise * 0.06;

          var lr = lf.r * tipBright + veinLift * 28;
          var lg = lf.g * tipBright + veinLift * 34;
          var lb = lf.b * tipBright + veinLift * 14;

          var pId = rowOff + px;
          var prevA = alphaBuf[pId];
          if (prevA > 0.02) {
            var underAO = covL > 0.85 ? 1.0 : 0.90;
            rgbR[pId] = rgbR[pId] * (1 - covL) + lr * underAO * covL;
            rgbG[pId] = rgbG[pId] * (1 - covL) + lg * underAO * covL;
            rgbB[pId] = rgbB[pId] * (1 - covL) + lb * underAO * covL;
            alphaBuf[pId] = prevA + covL * (1.0 - prevA);
          } else {
            rgbR[pId] = lr; rgbG[pId] = lg; rgbB[pId] = lb;
            alphaBuf[pId] = covL;
          }
          roughBuf[pId] = 80 + (1.0 - bladeDome) * 52 + veinLift * 18;
          hBuf[pId] = 0.42 + li * 0.028 + bladeDome * 0.16 + veinLift * 0.18;
        }
      }
    }

    for (var k = 0; k < CUT_N; k++) {
      uc[k] = packRGBA4(rgbR[k], rgbG[k], rgbB[k], (alphaBuf[k] * 255.0 + 0.5) | 0);
      ub[k] = packGray(hBuf[k] * 255.0);
      ur[k] = packGray(roughBuf[k]);
    }
    return finalizeTextureSet(THREE, p, 1.0, 1.0, true, 2.2, true);
  }

  // 17. RGBAアルファカットアウト花房＆低木葉 gardenBlossomShrub (512x512, ClampToEdgeWrapping, normalStrength = 2.0)
  // atan2/cos/pow を回転座標変換＋二乗比アイデンティティで全廃し <8ms で描画
  function createGardenBlossomShrubTextures(THREE) {
    var W = 512, H = 512;
    var p = makeCanvasPair(W, H);
    var uc = p.uColor, ub = p.uBump, ur = p.uRough;

    var alphaBuf = SCRATCH_ALPHA;
    var rgbR = SCRATCH_R, rgbG = SCRATCH_G, rgbB = SCRATCH_B;
    var roughBuf = SCRATCH_ROUGH, hBuf = SCRATCH_H;

    alphaBuf.fill(0);
    rgbR.fill(56); rgbG.fill(98); rgbB.fill(52);
    roughBuf.fill(148); hBuf.fill(0.42);

    var invW = 1 / W, invH = 1 / H;

    // 1. 周囲を縁取る濃緑低木鋸歯葉 9枚
    var outerLeaves = 9;
    for (var li = 0; li < outerLeaves; li++) {
      var ang = (li / outerLeaves) * Math.PI * 2 + 0.25;
      var dirX = Math.cos(ang), dirY = Math.sin(ang);
      var bx = 0.50 + dirX * 0.11, by = 0.54 + dirY * 0.11;
      var perpX = -dirY, perpY = dirX;
      var len = 0.31 + (li % 3) * 0.025;
      var invLen = 1 / len;
      var hw = 0.135;

      var minX = Math.max(1, ((Math.min(bx, bx + dirX * len) - hw * 1.15) * W) | 0);
      var maxX = Math.min(W - 2, ((Math.max(bx, bx + dirX * len) + hw * 1.15) * W) | 0);
      var minY = Math.max(1, ((Math.min(by, by + dirY * len) - hw * 1.15) * H) | 0);
      var maxY = Math.min(H - 2, ((Math.max(by, by + dirY * len) + hw * 1.15) * H) | 0);

      var baseLR = 46 + (li % 3) * 5, baseLG = 96 + (li % 3) * 7, baseLB = 46 + (li % 2) * 5;

      for (var py = minY; py <= maxY; py++) {
        var vy = py * invH - by;
        var rowOff = py * W;
        for (var px = minX; px <= maxX; px++) {
          var vx = px * invW - bx;
          var along = (vx * dirX + vy * dirY) * invLen;
          if (along <= 0 || along >= 1) continue;
          var side = vx * perpX + vy * perpY;
          var absSide = side >= 0 ? side : -side;
          var env = OVATE_ENV_LUT[(along * 255) | 0];
          var teeth = 0.90 + 0.10 * TOOTH_SIN_LUT[((along * 9.0 * 256) | 0) & 255];
          var curHW = hw * env * teeth;
          var distPx = (curHW - absSide) * W;
          if (distPx <= -1.2) continue;
          var cov = clamp01((distPx + 1.0) * 0.5556);
          var ns = absSide / (curHW > 0.005 ? curHW : 0.005);
          var vein = ns < 0.08 ? (1 - ns * 12.5) * 0.5 : 0;
          var shade = 0.76 + 0.28 * along + vein * 0.22;

          var idx = rowOff + px;
          rgbR[idx] = baseLR * shade;
          rgbG[idx] = baseLG * shade;
          rgbB[idx] = baseLB * shade;
          roughBuf[idx] = 132;
          hBuf[idx] = 0.44 + (1 - ns * 0.5) * 0.12 + vein * 0.10;
          if (cov > alphaBuf[idx]) alphaBuf[idx] = cov;
        }
      }
    }

    // 2. 中央のアジサイ／ガマズミ系4弁小花 16輪クラスタ（|cos(2θ)| = |rx^2 - ry^2| / r^2 で高速化）
    for (var fi = 0; fi < 16; fi++) {
      var ringR = fi < 5 ? (0.075 + (fi & 1) * 0.03) : (0.175 + (fi % 3) * 0.028);
      var fAng = fi < 5 ? (fi / 5) * Math.PI * 2 : ((fi - 5) / 11) * Math.PI * 2 + 0.18;
      var fcx = 0.50 + Math.cos(fAng) * ringR;
      var fcy = 0.48 + Math.sin(fAng) * ringR * 0.92;
      var frad = 0.078 + (fi % 3) * 0.009;
      var cRot = Math.cos(fi * 1.17), sRot = Math.sin(fi * 1.17);

      var x0 = Math.max(1, ((fcx - frad * 1.05) * W) | 0);
      var x1 = Math.min(W - 2, ((fcx + frad * 1.05) * W) | 0);
      var y0 = Math.max(1, ((fcy - frad * 1.05) * H) | 0);
      var y1 = Math.min(H - 2, ((fcy + frad * 1.05) * H) | 0);
      var budR = frad * 0.14;
      var flLift = 0.60 + fi * 0.012;

      for (var fy = y0; fy <= y1; fy++) {
        var dy = fy * invH - fcy;
        var rowOffF = fy * W;
        for (var fx = x0; fx <= x1; fx++) {
          var dx = fx * invW - fcx;
          var r2 = dx * dx + dy * dy;
          if (r2 > frad * frad * 1.05) continue;
          var r = Math.sqrt(r2) + 1e-7;
          // 回転座標での4弁包絡: |cos(2θ)| = |rx^2 - ry^2| / r^2
          var rx = dx * cRot + dy * sRot;
          var ry = -dx * sRot + dy * cRot;
          var diff2 = rx * rx - ry * ry;
          var lobe = (diff2 >= 0 ? diff2 : -diff2) / (r2 + 1e-9);
          var sqrtLobe = Math.sqrt(lobe);
          var maxR = frad * (0.34 + 0.66 * sqrtLobe);
          var edgePx = (maxR - r) * W;
          if (edgePx <= -1.2) continue;
          var covF = clamp01((edgePx + 1.0) * 0.588);

          var idxF = rowOffF + fx;
          var pr, pg, pb, fh, fRough;
          if (r < budR) {
            pr = 202; pg = 212; pb = 128;
            fh = 0.86;
            fRough = 158;
          } else {
            var nr = r / maxR;
            var cup = 4.0 * nr * (1.0 - nr);
            var bright = (0.90 + 0.11 * cup) * (0.88 + 0.12 * lobe);
            pr = 246 * bright; pg = 247 * bright; pb = 252 * bright;
            fh = flLift + cup * 0.18 * lobe;
            fRough = 118 + (1.0 - cup) * 36;
          }

          rgbR[idxF] = rgbR[idxF] * (1 - covF) + pr * covF;
          rgbG[idxF] = rgbG[idxF] * (1 - covF) + pg * covF;
          rgbB[idxF] = rgbB[idxF] * (1 - covF) + pb * covF;
          roughBuf[idxF] = fRough;
          hBuf[idxF] = fh > 1 ? 1 : fh;
          var pA = alphaBuf[idxF];
          alphaBuf[idxF] = pA + covF * (1.0 - pA);
        }
      }
    }

    for (var m = 0; m < CUT_N; m++) {
      uc[m] = packRGBA4(rgbR[m], rgbG[m], rgbB[m], (alphaBuf[m] * 255.0 + 0.5) | 0);
      ub[m] = packGray(hBuf[m] * 255.0);
      ur[m] = packGray(roughBuf[m]);
    }
    return finalizeTextureSet(THREE, p, 1.0, 1.0, true, 2.0, true);
  }

  // =========================================================================
  // 乗算合成（MultiplyBlending）対応の不透明カラー乗算AOテクスチャ群
  // 外縁は純白 rgba(255,255,255,1.0) で無変化、接地核は冷暗褐色 rgba(34,26,22,1.0)
  // =========================================================================
  function createContactAOTexture(THREE) {
    var S = 256;
    var canvas = document.createElement('canvas');
    canvas.width = S;
    canvas.height = S;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = 'rgba(255, 255, 255, 1.0)';
    ctx.fillRect(0, 0, S, S);

    var grad = ctx.createRadialGradient(S * 0.5, S * 0.5, S * 0.03, S * 0.5, S * 0.5, S * 0.485);
    grad.addColorStop(0.0, 'rgba(34, 26, 22, 1.0)');
    grad.addColorStop(0.38, 'rgba(96, 86, 80, 1.0)');
    grad.addColorStop(0.72, 'rgba(196, 191, 187, 1.0)');
    grad.addColorStop(1.0, 'rgba(255, 255, 255, 1.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, S, S);

    var tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  function createTeardropAOTexture(THREE) {
    var S = 256;
    var canvas = document.createElement('canvas');
    canvas.width = S;
    canvas.height = S;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = 'rgba(255, 255, 255, 1.0)';
    ctx.fillRect(0, 0, S, S);

    var layers = 14;
    for (var layer = 0; layer < layers; layer++) {
      var t = layer / (layers - 1);
      var sc = 1.0 - t * 0.56;
      var ease = t * t * (3 - 2 * t);
      var r = Math.round(255 - (255 - 34) * ease);
      var g = Math.round(255 - (255 - 26) * ease);
      var b = Math.round(255 - (255 - 22) * ease);

      ctx.save();
      ctx.translate(S * 0.48, S * 0.5);
      ctx.scale(sc, sc);
      ctx.beginPath();
      ctx.moveTo(-S * 0.36, -S * 0.25);
      ctx.quadraticCurveTo(-S * 0.40, 0, -S * 0.36, S * 0.25);
      ctx.quadraticCurveTo(-S * 0.04, S * 0.30, S * 0.44, 0);
      ctx.quadraticCurveTo(-S * 0.04, -S * 0.30, -S * 0.36, -S * 0.25);
      ctx.closePath();
      ctx.fillStyle = 'rgba(' + r + ',' + g + ',' + b + ',1.0)';
      ctx.fill();
      ctx.restore();
    }

    var tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  function createLinearCornerAOTexture(THREE) {
    var S = 128;
    var canvas = document.createElement('canvas');
    canvas.width = S;
    canvas.height = S;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = 'rgba(255, 255, 255, 1.0)';
    ctx.fillRect(0, 0, S, S);

    var grad = ctx.createLinearGradient(0, S, 0, 0);
    grad.addColorStop(0.0, 'rgba(54, 45, 40, 1.0)');
    grad.addColorStop(0.36, 'rgba(136, 128, 122, 1.0)');
    grad.addColorStop(0.74, 'rgba(218, 214, 210, 1.0)');
    grad.addColorStop(1.0, 'rgba(255, 255, 255, 1.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, S, S);

    var tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  function createSheetSkirtAOTexture(THREE) {
    var S = 256;
    var canvas = document.createElement('canvas');
    canvas.width = S;
    canvas.height = S;
    var ctx = canvas.getContext('2d');
    var img = ctx.createImageData(S, S);
    var u32 = new Uint32Array(img.data.buffer);

    for (var y = 0; y < S; y++) {
      var ny = Math.abs((y + 0.5) / S * 2.0 - 1.0);
      var rowOff = y * S;
      for (var x = 0; x < S; x++) {
        var nx = Math.abs((x + 0.5) / S * 2.0 - 1.0);
        var qx = nx > 0.64 ? nx - 0.64 : 0.0;
        var qy = ny > 0.64 ? ny - 0.64 : 0.0;
        var dBox = Math.sqrt(qx * qx + qy * qy) - 0.14;

        var dark = 0.0;
        if (dBox > 0.20) {
          dark = 0.0;
        } else if (dBox >= -0.06) {
          var band = 1.0 - Math.abs((dBox - 0.02) / 0.18);
          if (band < 0) band = 0;
          dark = band * band * (3 - 2 * band) * 0.68;
          if (dBox < 0 && dark < 0.42) dark = 0.42;
        } else {
          dark = 0.42;
        }

        u32[rowOff + x] = packRGBA(
          255 - (255 - 38) * dark,
          255 - (255 - 30) * dark,
          255 - (255 - 25) * dark
        );
      }
    }
    ctx.putImageData(img, 0, 0);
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
        var subKeys = ['map', 'normalMap', 'bumpMap', 'roughnessMap', 'alphaMap'];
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
      treeBark: createTreeBarkTextures(THREE),
      treeLeafSprig: createTreeLeafSprigTextures(THREE),
      gardenBlossomShrub: createGardenBlossomShrubTextures(THREE),
      steamPuffAlpha: createSteamPuffAlphaTexture(THREE),
      steelMetal: createBrushedMetalTextures(THREE, false),
      brassMetal: createBrushedMetalTextures(THREE, true),
      leafFoliage: createBotanicalAndEarthTextures(THREE, 'leaf'),
      terracotta: createBotanicalAndEarthTextures(THREE, 'terracotta'),
      meadowGround: createMeadowGroundTextures(THREE),
      contactAO: createContactAOTexture(THREE),
      teardropAO: createTeardropAOTexture(THREE),
      linearCornerAO: createLinearCornerAOTexture(THREE),
      sheetSkirtAO: createSheetSkirtAOTexture(THREE)
    };
  }

  return {
    buildAll: buildAll,
    applyMaxAnisotropy: applyMaxAnisotropy,
    bakeSobelNormalCanvas: bakeSobelNormalCanvas
  };
});
