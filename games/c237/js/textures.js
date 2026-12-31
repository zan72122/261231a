/**
 * textures.js
 * 実行時プロシージャルPBRテクスチャ＆中心差分RGB法線マップ生成モジュール（超高速32bitバッファ直書き版・外部画像不使用）
 *
 * 起動時合計 250ms 以内で以下の高解像度PBRテクスチャ一式を生成する：
 *   1. generateSmokedOakDeskTextures    (1024×1024) : 9枚ハギ古材スモークド・ダークオーク作業机（V字目地・384×96導管・RGB normalMap）
 *   2. generateRichWalnutTextures       (1024×1024) : リッチ・ウォールナット工芸木枠（黒褐色導管・飴色虎杢・RGB normalMap）
 *   3. generatePlayfieldFeltTextures    (1024×1536) : 盤面実座標1対1対応の起毛・摩耗ビリヤード羅紗（走行轍・衝突ハロー・掃引跡・額縁減光）
 *   4. generateCushionFeltTextures      (512×512)   : 部品箱底・台座パッド・消音ベル用の無摩耗ウール羅紗
 *   5. generateMetalAlloyTextures       (512×512)   : 旋盤真鍮 / 鍛金赤銅 / 黒染め鍛造鋼 / 洋白（ローレットnormalMap含）の4種金属
 *   6. generateVulcanizedRubberTextures (256×256)   : 加硫黒ゴム（マットシボnormalMap）
 *   7. generateSwirledGlassTextures     (512×512)   : 2層吹きガラス玉の内部コバルト渦紋／琥珀渦紋
 *   8. generateWorkshopFloorTextures    (512×512)   : 工房床の暗色古材フローリング板張り
 *   9. generateSlatePlasterTextures     (512×512)   : 工房奥壁のチャコールスレート漆喰コテ跡
 *  10. generateSaddleLeatherTextures    (256×256)   : 呼び鈴下敷きの暗褐色サドルレザー丸コースター
 *  11. generatePocketWellGradientTex    (64×256)    : ポケット深部（#181a20 → #020305）暗転グラデーション
 *  12. generateCoverGlassTextures       (512×512)   : 面取りカバーガラス反射・エッジ光彩
 *  13. generateContactAOTexture         (512×512)   : 2段濃度カーブ接地接触影（＋吹きガラス玉コースティクス影）
 *  14. generateEveningSkyTexture        (512×1024)  : 窓外の宵闇〜琥珀残照グラデーション空ドーム＆IBL窓パネル
 */
(function (root) {
  'use strict';

  var IS_LE = (function () {
    var b = new ArrayBuffer(4);
    new Uint32Array(b)[0] = 0x01020304;
    return new Uint8Array(b)[0] === 4;
  })();

  var SIN_SIZE = 4096;
  var SIN_MASK = SIN_SIZE - 1;
  var SIN_LUT = new Float32Array(SIN_SIZE);
  for (var si = 0; si < SIN_SIZE; si++) {
    SIN_LUT[si] = Math.sin((si / SIN_SIZE) * 6.283185307179586);
  }

  function fastSin01(cycles) {
    return 0.5 + 0.5 * SIN_LUT[((cycles * SIN_SIZE) | 0) & SIN_MASK];
  }

  function hash2D(ix, iy, seed) {
    var h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) * 2.3283064365386963e-10;
  }

  function clamp01(v) {
    return v < 0 ? 0 : (v > 1 ? 1 : v);
  }

  function clampByte(v) {
    var i = v | 0;
    return i < 0 ? 0 : (i > 255 ? 255 : i);
  }

  function packRGBA(r, g, b) {
    var cr = r < 0 ? 0 : (r > 255 ? 255 : (r | 0));
    var cg = g < 0 ? 0 : (g > 255 ? 255 : (g | 0));
    var cb = b < 0 ? 0 : (b > 255 ? 255 : (b | 0));
    return IS_LE
      ? ((255 << 24) | (cb << 16) | (cg << 8) | cr) >>> 0
      : ((cr << 24) | (cg << 16) | (cb << 8) | 255) >>> 0;
  }

  function packGray(v) {
    var c = v < 0 ? 0 : (v > 255 ? 255 : (v | 0));
    return IS_LE
      ? ((255 << 24) | (c << 16) | (c << 8) | c) >>> 0
      : ((c << 24) | (c << 16) | (c << 8) | 255) >>> 0;
  }

  function smoothstep(e0, e1, x) {
    var t = clamp01((x - e0) / (e1 - e0));
    return t * t * (3 - 2 * t);
  }

  function noisePow2(x, y, maskX, maskY, seed) {
    var xi = Math.floor(x);
    var yi = Math.floor(y);
    var tx = x - xi;
    var ty = y - yi;
    var xf = tx * tx * (3 - 2 * tx);
    var yf = ty * ty * (3 - 2 * ty);

    var x0 = xi & maskX;
    var x1 = (x0 + 1) & maskX;
    var y0 = yi & maskY;
    var y1 = (y0 + 1) & maskY;

    var v00 = hash2D(x0, y0, seed);
    var v10 = hash2D(x1, y0, seed);
    var v01 = hash2D(x0, y1, seed);
    var v11 = hash2D(x1, y1, seed);

    var a = v00 + (v10 - v00) * xf;
    var b = v01 + (v11 - v01) * xf;
    return a + (b - a) * yf;
  }

  function fbmPow2(u, v, freqX, freqY, octaves, seed) {
    var sum = 0;
    var amp = 0.5;
    var norm = 0;
    var fx = freqX;
    var fy = freqY;
    for (var o = 0; o < octaves; o++) {
      sum += amp * noisePow2(u * fx, v * fy, fx - 1, fy - 1, seed + o * 97);
      norm += amp;
      amp *= 0.5;
      fx <<= 1;
      fy <<= 1;
    }
    return sum / norm;
  }

  /**
   * 指定解像度 (tw × th) のシームレスFBMタイルを事前生成（内側ループでの補間コストをゼロ化）
   */
  function buildUpsampledFbmTile(tw, th, coarseW, coarseH, freqX, freqY, octaves, seed) {
    var coarse = new Float32Array(coarseW * coarseH);
    for (var cy = 0; cy < coarseH; cy++) {
      var v = cy / coarseH;
      var cRow = cy * coarseW;
      for (var cx = 0; cx < coarseW; cx++) {
        coarse[cRow + cx] = fbmPow2(cx / coarseW, v, freqX, freqY, octaves, seed);
      }
    }
    var out = new Float32Array(tw * th);
    var cmX = coarseW - 1;
    var cmY = coarseH - 1;
    var sx = coarseW / tw;
    var sy = coarseH / th;
    for (var y = 0; y < th; y++) {
      var fyF = y * sy;
      var y0 = fyF | 0;
      var ty = fyF - y0;
      var r0 = (y0 & cmY) * coarseW;
      var r1 = ((y0 + 1) & cmY) * coarseW;
      var oRow = y * tw;
      for (var x = 0; x < tw; x++) {
        var fxF = x * sx;
        var x0 = fxF | 0;
        var tx = fxF - x0;
        var c0 = x0 & cmX;
        var c1 = (x0 + 1) & cmX;
        var a = coarse[r0 + c0] + (coarse[r0 + c1] - coarse[r0 + c0]) * tx;
        var b = coarse[r1 + c0] + (coarse[r1 + c1] - coarse[r1 + c0]) * tx;
        out[oRow + x] = a + (b - a) * ty;
      }
    }
    return out;
  }

  function buildUpsampledNoiseTile(tw, th, freqW, freqH, seed) {
    var coarse = new Float32Array(freqW * freqH);
    for (var cy = 0; cy < freqH; cy++) {
      var r = cy * freqW;
      for (var cx = 0; cx < freqW; cx++) {
        coarse[r + cx] = hash2D(cx, cy, seed);
      }
    }
    var out = new Float32Array(tw * th);
    var cmX = freqW - 1;
    var cmY = freqH - 1;
    var sx = freqW / tw;
    var sy = freqH / th;
    for (var y = 0; y < th; y++) {
      var fyF = y * sy;
      var y0 = fyF | 0;
      var ty = fyF - y0;
      ty = ty * ty * (3 - 2 * ty);
      var r0 = (y0 & cmY) * freqW;
      var r1 = ((y0 + 1) & cmY) * freqW;
      var oRow = y * tw;
      for (var x = 0; x < tw; x++) {
        var fxF = x * sx;
        var x0 = fxF | 0;
        var tx = fxF - x0;
        tx = tx * tx * (3 - 2 * tx);
        var c0 = x0 & cmX;
        var c1 = (x0 + 1) & cmX;
        var a = coarse[r0 + c0] + (coarse[r0 + c1] - coarse[r0 + c0]) * tx;
        var b = coarse[r1 + c0] + (coarse[r1 + c1] - coarse[r1 + c0]) * tx;
        out[oRow + x] = a + (b - a) * ty;
      }
    }
    return out;
  }

  function applySRGB(tex, THREE) {
    if ('colorSpace' in tex && THREE.SRGBColorSpace) {
      tex.colorSpace = THREE.SRGBColorSpace;
    } else if ('encoding' in tex && THREE.sRGBEncoding) {
      tex.encoding = THREE.sRGBEncoding;
    }
  }

  function createBufferCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function makeCanvasTex(canvas, THREE, isColor, repeatX, repeatY, maxAniso, clampEdge) {
    var tex = new THREE.CanvasTexture(canvas);
    if (clampEdge) {
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
    } else {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
    }
    if (repeatX || repeatY) {
      tex.repeat.set(repeatX || 1, repeatY || 1);
    }
    if (maxAniso) {
      tex.anisotropy = Math.min(8, maxAniso);
    }
    if (isColor) {
      applySRGB(tex, THREE);
    }
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 中心差分RGB法線マップ生成器（Uint32直書き高速版・リニア色空間保持）
   */
  var ISQRT_LUT = new Float32Array(2048);
  for (var qi = 0; qi < 2048; qi++) {
    ISQRT_LUT[qi] = 127.5 / Math.sqrt(1.0 + (qi / 256.0));
  }

  function buildNormalMapFromHeight(heightField, W, H, strength, THREE, repeatX, repeatY, aniso, clampEdge) {
    var cNorm = createBufferCanvas(W, H);
    var ctxN = cNorm.getContext('2d');
    var imgN = ctxN.createImageData(W, H);
    var u32 = new Uint32Array(imgN.data.buffer);

    for (var y = 0; y < H; y++) {
      var ym1 = y > 0 ? y - 1 : (clampEdge ? 0 : H - 1);
      var yp1 = y + 1 < H ? y + 1 : (clampEdge ? H - 1 : 0);
      var row = y * W;
      var rowM = ym1 * W;
      var rowP = yp1 * W;

      if (IS_LE) {
        for (var x = 1; x < W - 1; x++) {
          var idx = row + x;
          var nx = -(heightField[idx + 1] - heightField[idx - 1]) * strength;
          var ny = -(heightField[rowP + x] - heightField[rowM + x]) * strength;
          var mag2 = (nx * nx + ny * ny) * 256.0;
          var invLen = mag2 < 2047.0 ? ISQRT_LUT[mag2 | 0] : (127.5 / Math.sqrt(nx * nx + ny * ny + 1.0));
          var cr = (nx * invLen + 128.0) | 0;
          var cg = (ny * invLen + 128.0) | 0;
          var cb = (invLen + 128.0) | 0;
          u32[idx] = (255 << 24) | ((cb > 255 ? 255 : cb) << 16) | ((cg < 0 ? 0 : (cg > 255 ? 255 : cg)) << 8) | (cr < 0 ? 0 : (cr > 255 ? 255 : cr));
        }
      } else {
        for (var x2 = 1; x2 < W - 1; x2++) {
          var idx2 = row + x2;
          var nx2 = -(heightField[idx2 + 1] - heightField[idx2 - 1]) * strength;
          var ny2 = -(heightField[rowP + x2] - heightField[rowM + x2]) * strength;
          var invLen2 = 127.5 / Math.sqrt(nx2 * nx2 + ny2 * ny2 + 1.0);
          u32[idx2] = packRGBA(nx2 * invLen2 + 127.5, ny2 * invLen2 + 127.5, invLen2 + 127.5);
        }
      }

      var xmL = clampEdge ? 0 : W - 1;
      var nxL = -(heightField[row + 1] - heightField[row + xmL]) * strength;
      var nyL = -(heightField[rowP] - heightField[rowM]) * strength;
      var ilL = 127.5 / Math.sqrt(nxL * nxL + nyL * nyL + 1.0);
      u32[row] = packRGBA(nxL * ilL + 127.5, nyL * ilL + 127.5, ilL + 127.5);

      var xR = W - 1, xpR = clampEdge ? W - 1 : 0;
      var nxR = -(heightField[row + xpR] - heightField[row + W - 2]) * strength;
      var nyR = -(heightField[rowP + xR] - heightField[rowM + xR]) * strength;
      var ilR = 127.5 / Math.sqrt(nxR * nxR + nyR * nyR + 1.0);
      u32[row + xR] = packRGBA(nxR * ilR + 127.5, nyR * ilR + 127.5, ilR + 127.5);
    }

    ctxN.putImageData(imgN, 0, 0);
    return makeCanvasTex(cNorm, THREE, false, repeatX || 1, repeatY || 1, aniso, clampEdge);
  }

  /**
   * 1. 作業机天板・9枚ハギ古材スモークド・ダークオーク（1024×1024）
   */
  function generateSmokedOakDeskTextures(THREE, aniso) {
    var W = 1024, H = 1024;
    var warpTile = buildUpsampledFbmTile(256, 256, 64, 64, 8, 4, 3, 131);
    // 512×512 タイルに 192×48 導管ノイズ → 1024×1024 上で2×2反復＝実質 384×96 高精細道管ピット
    var poreTile = buildUpsampledNoiseTile(512, 512, 256, 64, 173);

    var cCol = createBufferCanvas(W, H);
    var cRough = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgC = ctxC.createImageData(W, H);
    var imgR = ctxR.createImageData(W, H);
    var u32C = new Uint32Array(imgC.data.buffer);
    var u32R = new Uint32Array(imgR.data.buffer);
    var heightField = new Float32Array(W * H);

    var plankCount = 9;
    var plankTones = new Float32Array(plankCount);
    var plankOffX = new Int32Array(plankCount);
    var plankOffY = new Int32Array(plankCount);
    var plankGrainScale = new Float32Array(plankCount);
    for (var p = 0; p < plankCount; p++) {
      plankTones[p] = 0.84 + 0.30 * hash2D(p, 7, 29);
      plankOffX[p] = (hash2D(p, 13, 43) * 255) | 0;
      plankOffY[p] = (hash2D(p, 23, 61) * 255) | 0;
      plankGrainScale[p] = 5.5 + hash2D(p, 31, 79) * 3.8;
    }

    var plankXIdx = new Int32Array(W);
    var plankAcrossBase = new Float32Array(W);
    var seamGrooveX = new Float32Array(W);
    var patinaX = new Float32Array(W);
    for (var px = 0; px < W; px++) {
      var u0 = px / W;
      var pf = u0 * plankCount;
      var pidx = pf | 0;
      if (pidx >= plankCount) pidx = plankCount - 1;
      var ploc = pf - pidx;
      plankXIdx[px] = pidx;
      plankAcrossBase[px] = (ploc - 0.5) * plankGrainScale[pidx];
      var pxFromSeam = Math.min(ploc, 1.0 - ploc) * (W / plankCount);
      seamGrooveX[px] = pxFromSeam < 1.8 ? (1.0 - pxFromSeam / 1.8) : 0.0;
      var dxC = (u0 - 0.52) * 1.55;
      patinaX[px] = Math.exp(-dxC * dxC * 1.2);
    }

    for (var y = 0; y < H; y++) {
      var row = y * W;
      var wyBase = y >> 2;
      var poreRowBase = (y & 511) << 9;
      var dyC = (y / H - 0.50) * 1.65;
      var patinaY = Math.exp(-dyC * dyC * 1.2) * 0.08;

      for (var x = 0; x < W; x++) {
        var pId = plankXIdx[x];
        var groove = seamGrooveX[x];
        var warp = warpTile[(((wyBase + plankOffY[pId]) & 255) << 8) | (((x >> 2) + plankOffX[pId]) & 255)];
        var s = SIN_LUT[(((plankAcrossBase[x] + (warp - 0.5) * 1.85) * SIN_SIZE) | 0) & SIN_MASK];
        var grain = 0.28 + 0.72 * Math.sqrt(0.5 + 0.5 * s);

        var finePore = poreTile[poreRowBase | ((x + pId * 53) & 511)];
        var porePit = finePore < 0.20 ? (0.20 - finePore) * 3.8 : 0.0;
        var workPatina = patinaX[x] * patinaY;

        var baseFactor = (0.26 + 0.58 * grain - porePit * 0.28 + workPatina) * plankTones[pId];
        if (baseFactor < 0) baseFactor = 0; else if (baseFactor > 1) baseFactor = 1;
        var seamDark = 1.0 - groove * 0.72;
        var f = baseFactor * seamDark;

        var idx = row + x;
        u32C[idx] = packRGBA((27 + f * 48) * seamDark, (20 + f * 37) * seamDark, (16 + f * 28) * seamDark);
        heightField[idx] = 0.52 + grain * 0.14 - porePit * 0.32 - groove * 0.65;

        var rough = 0.56 + (1.0 - grain) * 0.16 + porePit * 0.14 + groove * 0.18 - workPatina * 0.35;
        u32R[idx] = packGray(rough * 255);
      }
    }

    ctxC.putImageData(imgC, 0, 0);
    ctxR.putImageData(imgR, 0, 0);

    return {
      map: makeCanvasTex(cCol, THREE, true, 1, 1, aniso, false),
      normalMap: buildNormalMapFromHeight(heightField, W, H, 2.4, THREE, 1, 1, aniso, false),
      roughnessMap: makeCanvasTex(cRough, THREE, false, 1, 1, aniso, false)
    };
  }

  /**
   * 2. 筐体リッチ・ウォールナット無垢材（1024×1024）
   */
  function generateRichWalnutTextures(THREE, aniso) {
    var W = 1024, H = 1024;
    var swirlTile = buildUpsampledFbmTile(256, 256, 64, 64, 4, 4, 4, 307);
    var vesselTile = buildUpsampledNoiseTile(512, 512, 256, 64, 331);

    var cCol = createBufferCanvas(W, H);
    var cRough = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgC = ctxC.createImageData(W, H);
    var imgR = ctxR.createImageData(W, H);
    var u32C = new Uint32Array(imgC.data.buffer);
    var u32R = new Uint32Array(imgR.data.buffer);
    var heightField = new Float32Array(W * H);

    var inv = 1 / W;
    for (var y = 0; y < H; y++) {
      var v = y * inv;
      var tigerBase = fastSin01(v * 14.0);
      var row = y * W;
      var swRow = (y >> 2) << 8;
      var vesRow = (y & 511) << 9;
      var vShift = v * 0.55;
      var vTig = v * 13.0;

      for (var x = 0; x < W; x++) {
        var swirl = swirlTile[swRow | (x >> 2)];
        var grain = 0.5 + 0.5 * SIN_LUT[(((x * inv * 7.5 + swirl * 2.9 + vShift) * SIN_SIZE) | 0) & SIN_MASK];
        var tiger = 0.86 + 0.22 * (0.5 + 0.5 * SIN_LUT[(((vTig + swirl * 1.4) * SIN_SIZE) | 0) & SIN_MASK]) * tigerBase;
        var vessel = vesselTile[vesRow | (x & 511)];
        var darkPore = vessel < 0.19 ? (0.19 - vessel) * 4.0 : 0.0;

        var sheen = (0.24 + 0.64 * grain) * tiger - darkPore * 0.42;
        if (sheen < 0) sheen = 0; else if (sheen > 1) sheen = 1;

        var idx = row + x;
        u32C[idx] = packRGBA(23 + sheen * 84, 11 + sheen * 43, 6 + sheen * 21);
        heightField[idx] = 0.55 + grain * 0.14 - darkPore * 0.36;
        u32R[idx] = packGray((0.24 + (1.0 - grain) * 0.16 + darkPore * 0.26) * 255);
      }
    }

    ctxC.putImageData(imgC, 0, 0);
    ctxR.putImageData(imgR, 0, 0);

    return {
      map: makeCanvasTex(cCol, THREE, true, 1, 1, aniso, false),
      normalMap: buildNormalMapFromHeight(heightField, W, H, 1.9, THREE, 1, 1, aniso, false),
      roughnessMap: makeCanvasTex(cRough, THREE, false, 1, 1, aniso, false)
    };
  }

  function distToSegment(px, py, ax, ay, bx, by) {
    var abx = bx - ax, aby = by - ay;
    var t = ((px - ax) * abx + (py - ay) * aby) / (abx * abx + aby * aby);
    if (t < 0) t = 0; else if (t > 1) t = 1;
    var dx = px - (ax + abx * t);
    var dy = py - (ay + aby * t);
    return Math.sqrt(dx * dx + dy * dy);
  }

  function angleDiff(a, b) {
    var d = a - b;
    while (d > Math.PI) d -= 6.283185307179586;
    while (d < -Math.PI) d += 6.283185307179586;
    return Math.abs(d);
  }

  // 全ステージ共通の繊維ノイズタイルはモジュール初期化時に1回だけ構築して再利用
  var SHARED_FELT_FUZZ = null;
  var SHARED_FELT_MOTTLE = null;

  /**
   * 3. 盤面実座標 (bx, by) 1対1対応の起毛・摩耗ビリヤード羅紗テクスチャ（1024×1536）
   */
  function generatePlayfieldFeltTextures(THREE, stageTable, metrics, aniso) {
    var W = 1024, H = 1536;
    var M = metrics;
    var minX = M.leftX - 0.15;                      // -5.35
    var maxX = M.outerRightX + 0.15;                // +5.70
    var spanX = maxX - minX;                        // 11.05
    var minY = M.bottomY - 0.45;                    // -8.05
    var maxY = M.archCenterY + M.archRadius + 0.15; // +7.925
    var spanY = maxY - minY;                        // 15.975

    if (!SHARED_FELT_FUZZ) {
      SHARED_FELT_FUZZ = buildUpsampledNoiseTile(256, 256, 128, 128, 509);
      SHARED_FELT_MOTTLE = buildUpsampledFbmTile(256, 256, 64, 64, 8, 8, 3, 521);
    }
    var fuzzTile = SHARED_FELT_FUZZ;
    var mottleTile = SHARED_FELT_MOTTLE;

    // 256×384 インターリーブ4チャンネル摩耗フィールド [wear, dark, height, brush]
    var GW = 256, GH = 384;
    var gField = new Float32Array(GW * GH * 4);

    var pins = [];
    var flippers = [];
    var rotors = [];
    if (stageTable && stageTable.fixedElements) {
      for (var fi = 0; fi < stageTable.fixedElements.length; fi++) {
        var el = stageTable.fixedElements[fi];
        if (el.type === 'pin') pins.push(el);
        else if (el.type === 'flipper') flippers.push(el);
        else if (el.type === 'rotor') rotors.push(el);
      }
    }
    if (stageTable && stageTable.placeableGimmicks) {
      for (var mi = 0; mi < stageTable.placeableGimmicks.length; mi++) {
        var mg = stageTable.placeableGimmicks[mi];
        if (mg.placed && mg.type === 'pin') pins.push({ x: mg.x, y: mg.y, radius: mg.radius, soft: true });
      }
    }
    var pockets = (stageTable && stageTable.pockets) ? stageTable.pockets : [];
    var wingSweeps = [
      { x: -0.92, y: -2.18, baseAngle: 1.5707963, span: 0.62, len: 1.02 },
      { x: 0.72, y: -2.18, baseAngle: 1.5707963, span: 0.62, len: 1.02 }
    ];

    for (var gy = 0; gy < GH; gy++) {
      var vNorm = 1.0 - (gy + 0.5) / GH;
      var by = minY + vNorm * spanY;
      var gRow = gy * GW;

      for (var gx = 0; gx < GW; gx++) {
        var bx = minX + ((gx + 0.5) / GW) * spanX;
        var wear = 0.0, dark = 0.0, hOff = 0.0, brush = 0.0;

        // (A) 発射レーン走行痕
        if (by > -6.55 && by < 4.05 && bx > 4.42 && bx < 5.52) {
          var yFade = smoothstep(-6.55, -6.10, by) * (1.0 - smoothstep(3.55, 4.05, by));
          var dLane = Math.abs(bx - M.shooterCenterX);
          if (dLane < 0.24) {
            var q = dLane / 0.24;
            var rut = (1.0 - q * q) * yFade;
            if (rut * 0.95 > wear) wear = rut * 0.95;
            hOff -= rut * 0.18;
            brush += fastSin01(bx * 26.0) * rut * 0.12;
          }
          if (dLane > 0.16 && dLane < 0.30) {
            var sideBand = (1.0 - Math.abs(dLane - 0.23) / 0.07) * yFade * 0.13;
            if (sideBand > dark) dark = sideBand;
          }
        }

        // (B) 上部アーチ内周ガイド軌道 & 左端リリーフダンパー擦れ跡
        var adx = bx - M.archCenterX;
        var ady = by - M.archCenterY;
        var aRad = Math.sqrt(adx * adx + ady * ady);
        if (ady > -0.2) {
          var aAngDeg = Math.atan2(ady, adx) * 57.2957795;
          if (aAngDeg >= 6.0 && aAngDeg <= 171.0) {
            var dTrack = Math.abs(aRad - 5.095);
            if (dTrack < 0.30) {
              var angFade = smoothstep(6.0, 16.0, aAngDeg) * (1.0 - smoothstep(158.0, 171.0, aAngDeg));
              var aw = 1.0 - dTrack / 0.30;
              var arcWear = aw * aw * angFade;
              if (arcWear * 0.82 > wear) wear = arcWear * 0.82;
              hOff -= arcWear * 0.11;
              brush += (fastSin01(aRad * 22.0) - 0.5) * arcWear * 0.20;
            }
          }
        }
        var ddx = bx - M.reliefDamperX, ddy = by - M.reliefDamperY;
        var dDamperSq = ddx * ddx + ddy * ddy;
        if (dDamperSq < 0.7744) {
          var dDamper = Math.sqrt(dDamperSq);
          var dScuff = (1.0 - dDamper / 0.88) * 0.65;
          if (dScuff > wear) wear = dScuff;
          if (dDamper < 0.48) {
            var dDk = (1.0 - dDamper / 0.48) * 0.26;
            if (dDk > dark) dark = dDk;
          }
        }

        // (C) ピン周囲の衝突ハロー＆下流V字流路
        for (var pi = 0; pi < pins.length; pi++) {
          var pin = pins[pi];
          var pdx = bx - pin.x;
          if (pdx > 0.75 || pdx < -0.75) continue;
          var pdy = by - pin.y;
          if (pdy > 0.70 || pdy < -0.95) continue;
          var pr = Math.sqrt(pdx * pdx + pdy * pdy);
          var wScale = pin.soft ? 0.65 : 1.0;

          if (pr < 0.30) {
            var rao = 1.0 - pr / 0.30;
            var raoV = rao * rao * 0.32 * wScale;
            if (raoV > dark) dark = raoV;
          }
          if (pr > 0.18 && pr < 0.64) {
            var halo = 1.0 - Math.abs(pr - 0.38) / 0.26;
            if (halo > 0) {
              var upBias = 0.65 + 0.35 * clamp01((pdy + 0.25) / 0.65);
              var hw = halo * upBias * 0.72 * wScale;
              if (hw > wear) wear = hw;
              hOff -= halo * 0.06 * wScale;
            }
          }
          if (pdy < -0.10 && pdy > -0.88) {
            var downT = (-pdy - 0.10) / 0.78;
            var dBranch = Math.abs(Math.abs(pdx) - (0.20 + downT * 0.26));
            if (dBranch < 0.18) {
              var vw = (1.0 - dBranch / 0.18) * (1.0 - downT) * 0.42 * wScale;
              if (vw > wear) wear = vw;
            }
          }
        }

        // (D) 固定ハネ・双葉ハネ門・風車ローターの掃引跡
        for (var fli = 0; fli < flippers.length; fli++) {
          var fl = flippers[fli];
          var fdx = bx - fl.x, fdy = by - fl.y;
          var maxR = (fl.length || 1.28) * 0.98;
          if (Math.abs(fdx) > maxR || Math.abs(fdy) > maxR) continue;
          var fr = Math.sqrt(fdx * fdx + fdy * fdy);
          if (fr > 0.16 && fr < maxR) {
            var aDiff = angleDiff(Math.atan2(fdy, fdx), -1.5707963 + (fl.restAngle || 0));
            if (aDiff < 0.68) {
              var sector = (1.0 - aDiff / 0.68) * smoothstep(0.16, 0.32, fr) * (1.0 - smoothstep(maxR * 0.80, maxR, fr));
              if (sector * 0.62 > wear) wear = sector * 0.62;
              brush += (fastSin01(fr * 18.0) - 0.5) * sector * 0.24;
            }
          }
        }
        for (var wi = 0; wi < 2; wi++) {
          var ws = wingSweeps[wi];
          var wdx = bx - ws.x, wdy = by - ws.y;
          if (Math.abs(wdx) > ws.len || Math.abs(wdy) > ws.len) continue;
          var wr = Math.sqrt(wdx * wdx + wdy * wdy);
          if (wr > 0.14 && wr < ws.len) {
            var wDiff = angleDiff(Math.atan2(wdy, wdx), ws.baseAngle);
            if (wDiff < ws.span) {
              var wSec = (1.0 - wDiff / ws.span) * (1.0 - smoothstep(ws.len * 0.78, ws.len, wr));
              if (wSec * 0.54 > wear) wear = wSec * 0.54;
              brush += (fastSin01(wr * 20.0) - 0.5) * wSec * 0.20;
            }
          }
        }
        for (var rti = 0; rti < rotors.length; rti++) {
          var rt = rotors[rti];
          var rdx = bx - rt.x, rdy = by - rt.y;
          var rMax = (rt.bladeLength || 1.12) * 0.98;
          if (Math.abs(rdx) > rMax || Math.abs(rdy) > rMax) continue;
          var rr = Math.sqrt(rdx * rdx + rdy * rdy);
          if (rr > 0.22 && rr < rMax) {
            var rMask = smoothstep(0.22, 0.38, rr) * (1.0 - smoothstep(rMax * 0.78, rMax, rr));
            if (rMask * 0.66 > wear) wear = rMask * 0.66;
            brush += (fastSin01(rr * 19.0) - 0.5) * rMask * 0.25;
          }
        }

        // (E) ポケット入口の集束ファンネル摩耗
        for (var pki = 0; pki < pockets.length; pki++) {
          var pk = pockets[pki];
          var kdx = bx - pk.x, kdy = by - pk.y;
          var kLim = pk.radius * 1.72;
          if (Math.abs(kdx) > kLim || Math.abs(kdy) > kLim) continue;
          var kr = Math.sqrt(kdx * kdx + kdy * kdy);
          if (kr > pk.radius * 0.80 && kr < kLim) {
            var fWear = 1.0 - clamp01((kr - pk.radius * 0.88) / (pk.radius * 0.82));
            var spiral = fastSin01((Math.atan2(kdy, kdx) / 6.2831853) * 7.0 + kr * 2.2);
            var pw = fWear * (0.58 + 0.26 * spiral);
            if (pw > wear) wear = pw;
            hOff -= fWear * fWear * 0.22;
            if (kr < pk.radius * 1.24) {
              var pdk = (1.0 - (kr - pk.radius * 0.86) / (pk.radius * 0.38)) * 0.28;
              if (pdk > dark) dark = pdk;
            }
          }
        }

        // (F) 木枠内周・レール脇の額縁アンビエント減光
        var dOuter = by <= M.archCenterY
          ? Math.min(Math.abs(bx - M.leftX), Math.abs(M.outerRightX - bx))
          : Math.abs(M.archRadius - aRad);
        if (by >= M.bottomY - 0.2 && by <= M.dividerTopY + 0.35) {
          var dDiv = Math.abs(bx - (M.dividerX + 0.05)) - 0.06;
          if (dDiv < 0) dDiv = 0;
          if (dDiv < dOuter) dOuter = dDiv;
        }
        if (by < -4.2) {
          var dAprL = Math.max(0, distToSegment(bx, by, M.leftX + 0.05, -4.75, -1.85, -7.20) - 0.10);
          var dAprR = Math.max(0, distToSegment(bx, by, M.dividerX - 0.05, -4.75, 1.65, -7.20) - 0.10);
          var dBot = Math.abs(by - (M.bottomY - 0.25));
          dOuter = Math.min(dOuter, dAprL, dAprR, dBot);
        }
        if (dOuter < 0.58) {
          var eao = 1.0 - dOuter / 0.58;
          var eaoV = eao * eao * 0.42;
          if (eaoV > dark) dark = eaoV;
        }

        var gBase = (gRow + gx) << 2;
        gField[gBase] = wear > 1 ? 1 : wear;
        gField[gBase + 1] = dark > 1 ? 1 : dark;
        gField[gBase + 2] = hOff;
        gField[gBase + 3] = brush;
      }
    }

    // 1D 補間テーブルを事前構築し、1024×1536 ピクセルループから関数呼び出しを完全排除
    var gx0Arr = new Int32Array(W);
    var gx1Arr = new Int32Array(W);
    var gfxArr = new Float32Array(W);
    var scaleGX = (GW - 1) / (W - 1);
    for (var ix = 0; ix < W; ix++) {
      var xf = ix * scaleGX;
      var x0 = xf | 0;
      if (x0 >= GW - 1) { x0 = GW - 2; xf = GW - 1; }
      gx0Arr[ix] = x0 << 2;
      gx1Arr[ix] = (x0 + 1) << 2;
      gfxArr[ix] = xf - x0;
    }

    var cCol = createBufferCanvas(W, H);
    var cRough = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgC = ctxC.createImageData(W, H);
    var imgR = ctxR.createImageData(W, H);
    var u32C = new Uint32Array(imgC.data.buffer);
    var u32R = new Uint32Array(imgR.data.buffer);
    var heightField = new Float32Array(W * H);

    var scaleGY = (GH - 1) / (H - 1);
    for (var y = 0; y < H; y++) {
      var yf = y * scaleGY;
      var y0 = yf | 0;
      if (y0 >= GH - 1) { y0 = GH - 2; yf = GH - 1; }
      var fy = yf - y0;
      var omFy = 1.0 - fy;
      var r0Base = y0 * GW * 4;
      var r1Base = (y0 + 1) * GW * 4;

      var fuzzRow = (y & 255) << 8;
      var motRow = ((y >> 2) & 255) << 8;
      var row = y * W;
      var y2 = y << 1;

      for (var x = 0; x < W; x++) {
        var c0 = gx0Arr[x];
        var c1 = gx1Arr[x];
        var fx = gfxArr[x];
        var omFx = 1.0 - fx;

        var w00 = omFx * omFy, w10 = fx * omFy, w01 = omFx * fy, w11 = fx * fy;
        var i00 = r0Base + c0, i10 = r0Base + c1, i01 = r1Base + c0, i11 = r1Base + c1;

        var wVal = gField[i00] * w00 + gField[i10] * w10 + gField[i01] * w01 + gField[i11] * w11;
        var dVal = gField[i00 + 1] * w00 + gField[i10 + 1] * w10 + gField[i01 + 1] * w01 + gField[i11 + 1] * w11;
        var hVal = gField[i00 + 2] * w00 + gField[i10 + 2] * w10 + gField[i01 + 2] * w01 + gField[i11 + 2] * w11;
        var bVal = gField[i00 + 3] * w00 + gField[i10 + 3] * w10 + gField[i01 + 3] * w01 + gField[i11 + 3] * w11;

        // 周期3〜4pxの綾織り目 + 起毛ウール繊維ノイズ
        var ta = ((x + y) & 3) * 0.25 - 0.5;
        var tb = ((x - y2) & 3) * 0.25 - 0.5;
        var weave = 0.55 + 0.28 * (ta < 0 ? -ta : ta) + 0.22 * (tb < 0 ? -tb : tb);
        var fuzz = fuzzTile[fuzzRow | (x & 255)];
        var mottle = mottleTile[motRow | ((x >> 2) & 255)];

        var napAmp = 1.0 - wVal * 0.62;
        var microTex = 0.80 + (mottle - 0.5) * 0.16 + (fuzz - 0.5) * 0.14 * napAmp + (weave - 0.65) * 0.16 * napAmp + bVal * 0.35;
        var factor = microTex * (1.0 - dVal);

        var idx = row + x;
        u32C[idx] = packRGBA((16.5 + wVal * 19.5) * factor, (84.0 + wVal * 24.0) * factor, (59.5 + wVal * 21.0) * factor);
        heightField[idx] = 0.50 + (weave * 0.16 + fuzz * 0.20) * napAmp + hVal + bVal * 0.16;
        u32R[idx] = packGray((0.93 - wVal * 0.28 + (0.5 - weave) * 0.06 * napAmp + dVal * 0.04) * 255);
      }
    }

    ctxC.putImageData(imgC, 0, 0);
    ctxR.putImageData(imgR, 0, 0);

    return {
      map: makeCanvasTex(cCol, THREE, true, 1, 1, aniso, true),
      normalMap: buildNormalMapFromHeight(heightField, W, H, 1.8, THREE, 1, 1, aniso, true),
      roughnessMap: makeCanvasTex(cRough, THREE, false, 1, 1, aniso, true)
    };
  }

  /**
   * 4. 部品箱底・台座クッション・消音パッド用の無摩耗ウール羅紗（512×512）
   */
  function generateCushionFeltTextures(THREE, aniso) {
    var W = 512, H = 512;
    if (!SHARED_FELT_FUZZ) {
      SHARED_FELT_FUZZ = buildUpsampledNoiseTile(256, 256, 128, 128, 509);
      SHARED_FELT_MOTTLE = buildUpsampledFbmTile(256, 256, 64, 64, 8, 8, 3, 521);
    }
    var fuzzTile = SHARED_FELT_FUZZ;
    var cCol = createBufferCanvas(W, H);
    var cRough = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgC = ctxC.createImageData(W, H);
    var imgR = ctxR.createImageData(W, H);
    var u32C = new Uint32Array(imgC.data.buffer);
    var u32R = new Uint32Array(imgR.data.buffer);
    var heightField = new Float32Array(W * H);

    for (var y = 0; y < H; y++) {
      var row = y * W;
      var fRow = (y & 255) << 8;
      for (var x = 0; x < W; x++) {
        var weave = (((x + y) & 3) === 0 ? 0.82 : 0.48) * (((x - y) & 3) === 0 ? 0.88 : 0.56);
        var fuzz = fuzzTile[fRow | (x & 255)];
        var shade = 0.78 + 0.14 * fuzz + 0.12 * weave;
        var idx = row + x;
        u32C[idx] = packRGBA(15 * shade, 78 * shade, 55 * shade);
        heightField[idx] = 0.45 + fuzz * 0.25 + weave * 0.22;
        u32R[idx] = packGray((0.88 + (1.0 - weave) * 0.08) * 255);
      }
    }
    ctxC.putImageData(imgC, 0, 0);
    ctxR.putImageData(imgR, 0, 0);
    return {
      map: makeCanvasTex(cCol, THREE, true, 1, 1, aniso, false),
      normalMap: buildNormalMapFromHeight(heightField, W, H, 1.5, THREE, 1, 1, aniso, false),
      roughnessMap: makeCanvasTex(cRough, THREE, false, 1, 1, aniso, false)
    };
  }

  /**
   * 5. 金属4種テクスチャ（512×512：'brass' | 'copper' | 'steel' | 'nickel'）
   */
  function generateMetalAlloyTextures(THREE, variant, aniso) {
    var W = 512, H = 512;
    var seedMap = { brass: 601, copper: 701, steel: 811, nickel: 883 };
    var seedBase = seedMap[variant] || 601;
    var patinaTile = buildUpsampledFbmTile(256, 256, 64, 64, 8, 8, 3, seedBase + 19);
    var scratchTile = buildUpsampledNoiseTile(256, 256, 32, 256, seedBase + 41);

    var cCol = createBufferCanvas(W, H);
    var cRough = createBufferCanvas(W, H);
    var cMetal = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var ctxM = cMetal.getContext('2d');
    var imgC = ctxC.createImageData(W, H);
    var imgR = ctxR.createImageData(W, H);
    var imgM = ctxM.createImageData(W, H);
    var u32C = new Uint32Array(imgC.data.buffer);
    var u32R = new Uint32Array(imgR.data.buffer);
    var u32M = new Uint32Array(imgM.data.buffer);
    var heightField = new Float32Array(W * H);

    var mode = variant === 'brass' ? 0 : (variant === 'copper' ? 1 : (variant === 'steel' ? 2 : 3));
    var inv = 1 / W;
    for (var y = 0; y < H; y++) {
      var v = y * inv;
      var latheLine = noisePow2(v * 320.0, 1.5, 511, 3, seedBase);
      var row = y * W;
      var pRow = (y >> 1) << 8;
      var sRow = (y & 255) << 8;

      for (var x = 0; x < W; x++) {
        var u = x * inv;
        var patina = patinaTile[pRow | (x >> 1)];
        var fineScratch = scratchTile[sRow | (x & 255)];
        var idx = row + x;
        var luster, hVal, rVal, mVal;

        if (mode === 0) {
          var tarnish = patina > 0.64 ? (patina - 0.64) * 0.85 : 0.0;
          luster = clamp01(0.72 + 0.20 * latheLine + 0.08 * fineScratch - tarnish);
          u32C[idx] = packRGBA(107 + luster * 135, 83 + luster * 124, 34 + luster * 82);
          hVal = 0.50 + latheLine * 0.22 + fineScratch * 0.08 - tarnish * 0.18;
          rVal = 0.16 + (1.0 - luster) * 0.28;
          mVal = 0.90 + luster * 0.08;
        } else if (mode === 1) {
          var dimple = fastSin01(u * 18.0 + patina * 1.8) * fastSin01(v * 18.0 + patina * 1.5);
          var ox = patina > 0.60 ? (patina - 0.60) * 0.80 : 0.0;
          luster = clamp01(0.58 + 0.24 * dimple + 0.14 * latheLine - ox);
          u32C[idx] = packRGBA(74 + luster * 145, 28 + luster * 80, 20 + luster * 56);
          hVal = 0.45 + dimple * 0.28 + latheLine * 0.10;
          rVal = 0.22 + (1.0 - luster) * 0.26;
          mVal = 0.85 + luster * 0.11;
        } else if (mode === 2) {
          luster = clamp01(0.45 + 0.34 * patina + 0.21 * latheLine);
          u32C[idx] = packRGBA(22 + luster * 40, 29 + luster * 46, 38 + luster * 56);
          hVal = 0.45 + patina * 0.24 + latheLine * 0.14;
          rVal = 0.26 + (1.0 - luster) * 0.22;
          mVal = 0.86 + luster * 0.10;
        } else {
          var knurl = fastSin01((u + v) * 44.0) * fastSin01((u - v) * 44.0);
          luster = clamp01(0.68 + 0.18 * latheLine + 0.14 * knurl - (patina > 0.72 ? 0.16 : 0));
          u32C[idx] = packRGBA(182 + luster * 56, 192 + luster * 52, 202 + luster * 48);
          hVal = 0.45 + latheLine * 0.14 + knurl * 0.28;
          rVal = 0.14 + (1.0 - luster) * 0.20;
          mVal = 0.92 + luster * 0.06;
        }

        heightField[idx] = hVal;
        u32R[idx] = packGray(rVal * 255);
        u32M[idx] = packGray(mVal * 255);
      }
    }

    ctxC.putImageData(imgC, 0, 0);
    ctxR.putImageData(imgR, 0, 0);
    ctxM.putImageData(imgM, 0, 0);

    var nStrength = mode === 3 ? 1.65 : (mode === 1 ? 1.45 : 1.25);
    return {
      map: makeCanvasTex(cCol, THREE, true, 1, 1, aniso, false),
      normalMap: buildNormalMapFromHeight(heightField, W, H, nStrength, THREE, 1, 1, aniso, false),
      roughnessMap: makeCanvasTex(cRough, THREE, false, 1, 1, aniso, false),
      metalnessMap: makeCanvasTex(cMetal, THREE, false, 1, 1, aniso, false)
    };
  }

  /**
   * 6. 加硫黒ゴムテクスチャ（256×256）
   */
  function generateVulcanizedRubberTextures(THREE, aniso) {
    var W = 256, H = 256;
    var stipple = buildUpsampledNoiseTile(256, 256, 128, 128, 941);
    var cCol = createBufferCanvas(W, H);
    var cRough = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgC = ctxC.createImageData(W, H);
    var imgR = ctxR.createImageData(W, H);
    var u32C = new Uint32Array(imgC.data.buffer);
    var u32R = new Uint32Array(imgR.data.buffer);
    var heightField = new Float32Array(W * H);

    for (var i = 0; i < W * H; i++) {
      var n = stipple[i];
      u32C[i] = packRGBA(18 + n * 8, 19 + n * 8, 22 + n * 9);
      heightField[i] = 0.5 + n * 0.25;
      u32R[i] = packGray((0.84 + (1.0 - n) * 0.10) * 255);
    }
    ctxC.putImageData(imgC, 0, 0);
    ctxR.putImageData(imgR, 0, 0);
    return {
      map: makeCanvasTex(cCol, THREE, true, 2, 2, aniso, false),
      normalMap: buildNormalMapFromHeight(heightField, W, H, 1.4, THREE, 2, 2, aniso, false),
      roughnessMap: makeCanvasTex(cRough, THREE, false, 2, 2, aniso, false)
    };
  }

  /**
   * 7. 吹きガラス玉の内部渦紋コアテクスチャ（512×512：'cobalt' | 'amber'）
   */
  function generateSwirledGlassTextures(THREE, variant, aniso) {
    var W = 512, H = 512;
    var isAmber = variant === 'amber';
    var seedBase = isAmber ? 953 : 907;
    var flowTile = buildUpsampledFbmTile(256, 256, 64, 64, 4, 4, 3, seedBase);
    var bubTile = buildUpsampledNoiseTile(256, 256, 128, 128, seedBase + 29);

    var cCol = createBufferCanvas(W, H);
    var cRough = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgC = ctxC.createImageData(W, H);
    var imgR = ctxR.createImageData(W, H);
    var u32C = new Uint32Array(imgC.data.buffer);
    var u32R = new Uint32Array(imgR.data.buffer);
    var heightField = new Float32Array(W * H);

    var inv = 1 / W;
    for (var y = 0; y < H; y++) {
      var v = y * inv;
      var row = y * W;
      var fRow = (y >> 1) << 8;
      var bRow = (y & 255) << 8;
      for (var x = 0; x < W; x++) {
        var u = x * inv;
        var flow = flowTile[fRow | (x >> 1)];
        var s1 = fastSin01(u * 3.0 + v * 2.0 + flow * 2.4);
        var ribbonWhite = s1 * s1 * s1 * s1;
        var s2 = fastSin01(u * 2.0 - v * 3.0 + flow * 1.9 + 0.25);
        var ribbonCyan = s2 * s2 * s2;
        var microBubble = bubTile[bRow | (x & 255)] > 0.91 ? 0.30 : 0.0;

        var idx = row + x;
        if (isAmber) {
          u32C[idx] = packRGBA(
            192 + ribbonWhite * 62 + microBubble * 40,
            106 + ribbonWhite * 115 + ribbonCyan * 42,
            18 + ribbonWhite * 95 + ribbonCyan * 28
          );
        } else {
          u32C[idx] = packRGBA(
            18 + ribbonCyan * 24 + ribbonWhite * 212 + microBubble * 90,
            82 + ribbonCyan * 84 + ribbonWhite * 158 + microBubble * 80,
            178 + ribbonCyan * 56 + ribbonWhite * 74 + microBubble * 50
          );
        }
        heightField[idx] = 0.50 + microBubble * 0.25 + ribbonWhite * 0.12;
        u32R[idx] = packGray((0.08 + (1.0 - ribbonWhite) * 0.08 + microBubble * 0.10) * 255);
      }
    }

    ctxC.putImageData(imgC, 0, 0);
    ctxR.putImageData(imgR, 0, 0);
    return {
      map: makeCanvasTex(cCol, THREE, true, 1, 1, aniso, false),
      normalMap: buildNormalMapFromHeight(heightField, W, H, 1.1, THREE, 1, 1, aniso, false),
      roughnessMap: makeCanvasTex(cRough, THREE, false, 1, 1, aniso, false)
    };
  }

  /**
   * 8. 工房床・暗色古材板張りフローリング（512×512, repeat 5×4）
   */
  function generateWorkshopFloorTextures(THREE, aniso) {
    var W = 512, H = 512;
    var grainTile = buildUpsampledFbmTile(256, 256, 64, 64, 4, 8, 3, 1217);
    var cCol = createBufferCanvas(W, H);
    var cRough = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgC = ctxC.createImageData(W, H);
    var imgR = ctxR.createImageData(W, H);
    var u32C = new Uint32Array(imgC.data.buffer);
    var u32R = new Uint32Array(imgR.data.buffer);
    var heightField = new Float32Array(W * H);

    var planks = 6;
    var pTones = new Float32Array(planks);
    for (var p = 0; p < planks; p++) pTones[p] = 0.78 + 0.28 * hash2D(p, 5, 89);

    var inv = 1 / W;
    for (var y = 0; y < H; y++) {
      var v = y * inv;
      var row = y * W;
      var gRow = (y >> 1) << 8;
      for (var x = 0; x < W; x++) {
        var u = x * inv;
        var pf = u * planks;
        var pid = pf | 0;
        var ploc = pf - pid;
        var seamX = Math.min(ploc, 1.0 - ploc) * (W / planks) < 1.6 ? 1.0 : 0.0;
        var endY = (v + (pid & 1) * 0.5) % 1.0;
        var seamY = Math.min(endY, 1.0 - endY) * H < 1.6 ? 1.0 : 0.0;
        var groove = seamX > seamY ? seamX : seamY;

        var g = grainTile[gRow | (((x >> 1) + pid * 47) & 255)];
        var tone = pTones[pid] * (0.45 + 0.55 * fastSin01(ploc * 4.5 + g * 1.8));
        var shade = tone * (1.0 - groove * 0.75);

        var idx = row + x;
        u32C[idx] = packRGBA(14 + shade * 24, 10 + shade * 18, 8 + shade * 13);
        heightField[idx] = 0.52 + g * 0.14 - groove * 0.55;
        u32R[idx] = packGray((0.76 + (1.0 - g) * 0.12 + groove * 0.10) * 255);
      }
    }
    ctxC.putImageData(imgC, 0, 0);
    ctxR.putImageData(imgR, 0, 0);
    return {
      map: makeCanvasTex(cCol, THREE, true, 5, 4, aniso, false),
      normalMap: buildNormalMapFromHeight(heightField, W, H, 2.0, THREE, 5, 4, aniso, false),
      roughnessMap: makeCanvasTex(cRough, THREE, false, 5, 4, aniso, false)
    };
  }

  /**
   * 9. 工房奥壁・暗色チャコールスレート漆喰コテ跡テクスチャ（512×512）
   */
  function generateSlatePlasterTextures(THREE, aniso) {
    var W = 512, H = 512;
    var plasterTile = buildUpsampledFbmTile(256, 256, 64, 64, 8, 8, 4, 1301);
    var gritTile = buildUpsampledNoiseTile(256, 256, 128, 128, 1327);
    var cCol = createBufferCanvas(W, H);
    var cRough = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgC = ctxC.createImageData(W, H);
    var imgR = ctxR.createImageData(W, H);
    var u32C = new Uint32Array(imgC.data.buffer);
    var u32R = new Uint32Array(imgR.data.buffer);
    var heightField = new Float32Array(W * H);

    for (var y = 0; y < H; y++) {
      var row = y * W;
      var pRow = (y >> 1) << 8;
      var gRow = (y & 255) << 8;
      for (var x = 0; x < W; x++) {
        var trowel = plasterTile[pRow | (x >> 1)];
        var grit = gritTile[gRow | (x & 255)];
        var lum = 0.72 + trowel * 0.28 + (grit - 0.5) * 0.08;
        var idx = row + x;
        u32C[idx] = packRGBA(17 * lum, 21 * lum, 29 * lum);
        heightField[idx] = 0.50 + trowel * 0.24 + grit * 0.08;
        u32R[idx] = packGray((0.82 + (1.0 - trowel) * 0.12) * 255);
      }
    }
    ctxC.putImageData(imgC, 0, 0);
    ctxR.putImageData(imgR, 0, 0);
    return {
      map: makeCanvasTex(cCol, THREE, true, 4, 2, aniso, false),
      normalMap: buildNormalMapFromHeight(heightField, W, H, 1.5, THREE, 4, 2, aniso, false),
      roughnessMap: makeCanvasTex(cRough, THREE, false, 4, 2, aniso, false)
    };
  }

  /**
   * 10. サドルレザー丸コースター用シボ革テクスチャ（256×256）
   */
  function generateSaddleLeatherTextures(THREE, aniso) {
    var W = 256, H = 256;
    var pebble = buildUpsampledFbmTile(256, 256, 64, 64, 16, 16, 3, 1423);
    var cCol = createBufferCanvas(W, H);
    var cRough = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgC = ctxC.createImageData(W, H);
    var imgR = ctxR.createImageData(W, H);
    var u32C = new Uint32Array(imgC.data.buffer);
    var u32R = new Uint32Array(imgR.data.buffer);
    var heightField = new Float32Array(W * H);

    for (var i = 0; i < W * H; i++) {
      var p = pebble[i];
      u32C[i] = packRGBA(34 + p * 26, 19 + p * 15, 12 + p * 10);
      heightField[i] = 0.45 + p * 0.30;
      u32R[i] = packGray((0.54 + (1.0 - p) * 0.22) * 255);
    }
    ctxC.putImageData(imgC, 0, 0);
    ctxR.putImageData(imgR, 0, 0);
    return {
      map: makeCanvasTex(cCol, THREE, true, 2, 2, aniso, false),
      normalMap: buildNormalMapFromHeight(heightField, W, H, 1.7, THREE, 2, 2, aniso, false),
      roughnessMap: makeCanvasTex(cRough, THREE, false, 2, 2, aniso, false)
    };
  }

  /**
   * 11. ポケット井戸深部・暗転縦グラデーション（#181a20 → #020305）
   */
  function generatePocketWellGradientTex(THREE) {
    var W = 64, H = 256;
    var c = createBufferCanvas(W, H);
    var ctx = c.getContext('2d');
    var grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0.00, '#181a20');
    grad.addColorStop(0.45, '#0b0c10');
    grad.addColorStop(1.00, '#020305');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    return makeCanvasTex(c, THREE, true, 1, 1, 2, true);
  }

  /**
   * 12. 面取りカバーガラスベゼル用テクスチャ（512×512）
   */
  function generateCoverGlassTextures(THREE, aniso) {
    var W = 512, H = 512;
    var cCol = createBufferCanvas(W, H);
    var cRough = createBufferCanvas(W, H);
    var cAlpha = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var ctxA = cAlpha.getContext('2d');
    var imgC = ctxC.createImageData(W, H);
    var imgR = ctxR.createImageData(W, H);
    var imgA = ctxA.createImageData(W, H);
    var u32C = new Uint32Array(imgC.data.buffer);
    var u32R = new Uint32Array(imgR.data.buffer);
    var u32A = new Uint32Array(imgA.data.buffer);

    var inv = 1 / W;
    for (var y = 0; y < H; y++) {
      var v = y * inv;
      var ay = Math.abs(v - 0.5) * 2.0;
      var row = y * W;
      for (var x = 0; x < W; x++) {
        var u = x * inv;
        var st = fastSin01(u * 1.35 - v * 1.05);
        var st2 = st * st;
        var streak = st2 * st2 * st2;
        var ax = Math.abs(u - 0.5) * 2.0;
        var edge = ax > ay ? ax : ay;
        var bezelGlow = edge > 0.82 ? (edge - 0.82) * 5.55 : 0.0;

        var idx = row + x;
        u32C[idx] = packRGBA(205 + streak * 45, 228 + streak * 25, 242 + streak * 13);
        u32R[idx] = packGray((0.04 + (1.0 - streak) * 0.06) * 255);
        u32A[idx] = packGray((0.09 + streak * 0.14 + bezelGlow * 0.36) * 255);
      }
    }

    ctxC.putImageData(imgC, 0, 0);
    ctxR.putImageData(imgR, 0, 0);
    ctxA.putImageData(imgA, 0, 0);

    return {
      map: makeCanvasTex(cCol, THREE, true, 1, 1, aniso, true),
      roughnessMap: makeCanvasTex(cRough, THREE, false, 1, 1, aniso, true),
      alphaMap: makeCanvasTex(cAlpha, THREE, false, 1, 1, aniso, true)
    };
  }

  /**
   * 13. 2段濃度カーブ接地接触影（512×512）＋ 吹きガラス玉コバルト集光コースティクス影（256×256）
   */
  function generateContactAOTexture(THREE) {
    var W = 512, H = 512;
    var cCol = createBufferCanvas(W, H);
    var cAlpha = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxA = cAlpha.getContext('2d');

    ctxC.fillStyle = '#030504';
    ctxC.fillRect(0, 0, W, H);

    var grad = ctxA.createRadialGradient(W * 0.5, H * 0.5, 0, W * 0.5, H * 0.5, W * 0.5);
    grad.addColorStop(0.00, 'rgba(255,255,255,0.96)');
    grad.addColorStop(0.18, 'rgba(242,242,242,0.94)');
    grad.addColorStop(0.38, 'rgba(135,135,135,0.52)');
    grad.addColorStop(0.55, 'rgba(64,64,64,0.22)');
    grad.addColorStop(0.80, 'rgba(22,22,22,0.07)');
    grad.addColorStop(1.00, 'rgba(0,0,0,0.0)');
    ctxA.fillStyle = '#000000';
    ctxA.fillRect(0, 0, W, H);
    ctxA.fillStyle = grad;
    ctxA.fillRect(0, 0, W, H);

    var MW = 256, MH = 256;
    var cMCol = createBufferCanvas(MW, MH);
    var cMAlpha = createBufferCanvas(MW, MH);
    var ctxMC = cMCol.getContext('2d');
    var ctxMA = cMAlpha.getContext('2d');

    ctxMC.fillStyle = '#020405';
    ctxMC.fillRect(0, 0, MW, MH);
    var caustic = ctxMC.createRadialGradient(MW * 0.39, MH * 0.61, 2, MW * 0.39, MH * 0.61, MW * 0.24);
    caustic.addColorStop(0.0, 'rgba(42, 168, 235, 0.85)');
    caustic.addColorStop(0.55, 'rgba(18, 96, 152, 0.40)');
    caustic.addColorStop(1.0, 'rgba(3, 5, 6, 0.0)');
    ctxMC.fillStyle = caustic;
    ctxMC.fillRect(0, 0, MW, MH);
    var coreDark = ctxMC.createRadialGradient(MW * 0.52, MH * 0.48, 0, MW * 0.52, MH * 0.48, MW * 0.18);
    coreDark.addColorStop(0.0, 'rgba(2, 4, 5, 0.98)');
    coreDark.addColorStop(1.0, 'rgba(2, 4, 5, 0.0)');
    ctxMC.fillStyle = coreDark;
    ctxMC.fillRect(0, 0, MW, MH);

    var mGrad = ctxMA.createRadialGradient(MW * 0.48, MH * 0.52, 0, MW * 0.48, MH * 0.52, MW * 0.48);
    mGrad.addColorStop(0.00, 'rgba(255,255,255,0.95)');
    mGrad.addColorStop(0.22, 'rgba(235,235,235,0.88)');
    mGrad.addColorStop(0.52, 'rgba(120,120,120,0.36)');
    mGrad.addColorStop(1.00, 'rgba(0,0,0,0.0)');
    ctxMA.fillStyle = '#000000';
    ctxMA.fillRect(0, 0, MW, MH);
    ctxMA.fillStyle = mGrad;
    ctxMA.fillRect(0, 0, MW, MH);

    return {
      map: makeCanvasTex(cCol, THREE, true, 1, 1, 2, true),
      alphaMap: makeCanvasTex(cAlpha, THREE, false, 1, 1, 2, true),
      marbleMap: makeCanvasTex(cMCol, THREE, true, 1, 1, 2, true),
      marbleAlphaMap: makeCanvasTex(cMAlpha, THREE, false, 1, 1, 2, true)
    };
  }

  /**
   * 14. 工房窓外の宵空ドーム（512×1024）＆ IBL用3×3格子桟入り冷光窓パネル（256×256）
   */
  function generateEveningSkyTexture(THREE) {
    var W = 512, H = 1024;
    var c = createBufferCanvas(W, H);
    var ctx = c.getContext('2d');

    var grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0.00, '#050914');
    grad.addColorStop(0.32, '#080e1d');
    grad.addColorStop(0.46, '#13203b');
    grad.addColorStop(0.53, '#3b241c');
    grad.addColorStop(0.60, '#181318');
    grad.addColorStop(1.00, '#07090e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    var glow = ctx.createRadialGradient(W * 0.44, H * 0.51, 8, W * 0.44, H * 0.51, W * 0.36);
    glow.addColorStop(0.0, 'rgba(218, 134, 72, 0.32)');
    glow.addColorStop(0.55, 'rgba(98, 62, 54, 0.12)');
    glow.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    var PW = 256, PH = 256;
    var cWin = createBufferCanvas(PW, PH);
    var ctxW = cWin.getContext('2d');
    var wGrad = ctxW.createLinearGradient(0, 0, 0, PH);
    wGrad.addColorStop(0.0, '#6a96f0');
    wGrad.addColorStop(0.72, '#8ab4ff');
    wGrad.addColorStop(1.0, '#b59a84');
    ctxW.fillStyle = wGrad;
    ctxW.fillRect(0, 0, PW, PH);
    ctxW.fillStyle = '#0c1018';
    ctxW.fillRect(0, 0, PW, 10);
    ctxW.fillRect(0, PH - 10, PW, 10);
    ctxW.fillRect(0, 0, 10, PH);
    ctxW.fillRect(PW - 10, 0, 10, PH);
    ctxW.fillRect(Math.round(PW / 3) - 5, 0, 10, PH);
    ctxW.fillRect(Math.round((PW * 2) / 3) - 5, 0, 10, PH);
    ctxW.fillRect(0, Math.round(PH / 3) - 5, PW, 10);
    ctxW.fillRect(0, Math.round((PH * 2) / 3) - 5, PW, 10);

    return {
      map: makeCanvasTex(c, THREE, true, 1, 1, 2, true),
      envWindowMap: makeCanvasTex(cWin, THREE, true, 1, 1, 2, true)
    };
  }

  function buildAllProceduralTextures(THREE, renderer, initialStageTable, metrics) {
    var maxAniso = (renderer && renderer.capabilities && renderer.capabilities.getMaxAnisotropy)
      ? renderer.capabilities.getMaxAnisotropy()
      : 4;

    var stageFeltCache = {};
    function getStageFelt(stageTable) {
      var key = (stageTable && stageTable.id) ? stageTable.id : 'default_stage';
      if (!stageFeltCache[key]) {
        stageFeltCache[key] = generatePlayfieldFeltTextures(THREE, stageTable, metrics, maxAniso);
      }
      return stageFeltCache[key];
    }

    return {
      oak: generateSmokedOakDeskTextures(THREE, maxAniso),
      walnut: generateRichWalnutTextures(THREE, maxAniso),
      felt: getStageFelt(initialStageTable),
      getStageFelt: getStageFelt,
      cushionFelt: generateCushionFeltTextures(THREE, maxAniso),
      brass: generateMetalAlloyTextures(THREE, 'brass', maxAniso),
      copper: generateMetalAlloyTextures(THREE, 'copper', maxAniso),
      steel: generateMetalAlloyTextures(THREE, 'steel', maxAniso),
      nickel: generateMetalAlloyTextures(THREE, 'nickel', maxAniso),
      rubber: generateVulcanizedRubberTextures(THREE, maxAniso),
      cobaltGlass: generateSwirledGlassTextures(THREE, 'cobalt', maxAniso),
      amberGlass: generateSwirledGlassTextures(THREE, 'amber', maxAniso),
      floorWood: generateWorkshopFloorTextures(THREE, maxAniso),
      slatePlaster: generateSlatePlasterTextures(THREE, maxAniso),
      leather: generateSaddleLeatherTextures(THREE, maxAniso),
      pocketWellGrad: generatePocketWellGradientTex(THREE),
      coverGlass: generateCoverGlassTextures(THREE, maxAniso),
      contactAO: generateContactAOTexture(THREE),
      sky: generateEveningSkyTexture(THREE)
    };
  }

  var exportsObj = {
    buildAllProceduralTextures: buildAllProceduralTextures,
    generatePlayfieldFeltTextures: generatePlayfieldFeltTextures,
    buildNormalMapFromHeight: buildNormalMapFromHeight,
    applySRGB: applySRGB
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObj;
  }
  root.HanesumaTextures = exportsObj;
})(typeof window !== 'undefined' ? window : globalThis);
