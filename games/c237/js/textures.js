/**
 * textures.js
 * 実行時プロシージャルPBRテクスチャ＆中心差分RGB法線マップ生成モジュール（BBoxスプラット＆Int32直書き超高速版）
 *
 * 起動時合計 350ms 以内で以下の高解像度PBRテクスチャ一式を生成する：
 *   1. generateSmokedOakDeskTextures    (1024×1024) : 9枚ハギ古材スモークド・ダークオーク作業机（適正物理アルベド・飴色パティナ・RGB normalMap）
 *   2. generateRichWalnutTextures       (1024×1024) : リッチ・ウォールナット工芸木枠（黒褐色導管・飴色虎杢・RGB normalMap）
 *   3. generatePlayfieldFeltTextures    (1024×1536) : 多層異周期マイクロ繊維＋3px×5px干渉綾織り・実物理軌道デザイアパス摩耗・3軸色変化・高強度RGB法線
 *   4. generateCushionFeltTextures      (512×512)   : 部品箱底・パイピング玉縁・消音ベル用の無摩耗起毛ウール羅紗
 *   5. generateMetalAlloyTextures       (512×512)   : 旋盤真鍮 / 鍛金赤銅 / 黒染め鍛造鋼 / 洋白（ローレットnormalMap含）の4種金属
 *   6. generateVulcanizedRubberTextures (256×256)   : 加硫黒ゴム（マットシボnormalMap）
 *   7. generateSwirledGlassTextures     (512×512)   : 2層吹きガラス玉の内部コバルト渦紋／琥珀渦紋
 *   8. generateWorkshopFloorTextures    (512×512)   : 工房床の古材板張りフローリング（適正反射率）
 *   9. generateSlatePlasterTextures     (512×512)   : 工房奥壁のチャコール石灰漆喰コテ跡（煤けビネット・高強度法線 2.2）
 *  10. generateSaddleLeatherTextures    (256×256)   : サドルレザーシボ革（コースター・図面ケース・革帯用）
 *  11. generateLinenClothTextures       (256×256)   : 前景職人ウエス用の亜麻リネン平織り布
 *  12. generatePocketWellGradientTex    (64×256)    : ポケット深部（#181a20 → #020305）暗転グラデーション
 *  13. generateCoverGlassTextures       (512×512)   : 面取りカバーガラス反射・エッジ光彩
 *  14. generateContactAOTexture         (512×512)   : 2段濃度カーブ接地接触影（＋吹きガラス玉コースティクス影）
 *  15. generateEveningSkyTexture        (512×1024)  : 窓外の宵闇〜琥珀残照グラデーション空ドーム＆IBL窓パネル
 */
(function (root) {
  'use strict';

  var IS_LE = (function () {
    var b = new ArrayBuffer(4);
    new Uint32Array(b)[0] = 0x01020304;
    return new Uint8Array(b)[0] === 4;
  })();

  var ALPHA24 = -16777216;
  var SCRATCH_HEIGHT = new Float32Array(1024 * 1536);
  var SCRATCH_IMG_POOL = {};
  function getScratchImg(ctx, W, H, slot) {
    var key = W + 'x' + H + '_' + slot;
    var img = SCRATCH_IMG_POOL[key];
    if (!img) {
      img = ctx.createImageData(W, H);
      SCRATCH_IMG_POOL[key] = img;
    }
    return img;
  }

  var SIN_SIZE = 4096;
  var SIN_MASK = SIN_SIZE - 1;
  var SIN_LUT = new Float32Array(SIN_SIZE);
  var OAK_GRAIN_LUT = new Float32Array(SIN_SIZE);
  for (var si = 0; si < SIN_SIZE; si++) {
    var sv = Math.sin((si / SIN_SIZE) * 6.283185307179586);
    SIN_LUT[si] = sv;
    OAK_GRAIN_LUT[si] = 0.28 + 0.72 * Math.sqrt(0.5 + 0.5 * sv);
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

  function packRGBA(r, g, b) {
    var cr = r < 0 ? 0 : (r > 255 ? 255 : (r | 0));
    var cg = g < 0 ? 0 : (g > 255 ? 255 : (g | 0));
    var cb = b < 0 ? 0 : (b > 255 ? 255 : (b | 0));
    return IS_LE
      ? (ALPHA24 | (cb << 16) | (cg << 8) | cr)
      : ((cr << 24) | (cg << 16) | (cb << 8) | 255);
  }

  function packGray(v) {
    var c = v < 0 ? 0 : (v > 255 ? 255 : (v | 0));
    return IS_LE
      ? (ALPHA24 | (c << 16) | (c << 8) | c)
      : ((c << 24) | (c << 16) | (c << 8) | 255);
  }

  function smoothstep(e0, e1, x) {
    var t = (x - e0) / (e1 - e0);
    if (t <= 0) return 0;
    if (t >= 1) return 1;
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
    var seedMul = Math.imul(seed, 1442695041);
    for (var cy = 0; cy < freqH; cy++) {
      var r = cy * freqW;
      var yMul = Math.imul(cy, 668265263) + seedMul;
      for (var cx = 0; cx < freqW; cx++) {
        var h = Math.imul(cx, 374761393) + yMul;
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        coarse[r + cx] = ((h ^ (h >>> 16)) >>> 0) * 2.3283064365386963e-10;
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

  function buildDirectionalMicroFiberTile(size, seed) {
    var raw = new Float32Array(size * size);
    var mask = size - 1;
    var seedMul = Math.imul(seed, 1442695041);
    for (var y = 0; y < size; y++) {
      var r = y * size;
      var yMul = Math.imul(y, 668265263) + seedMul;
      for (var x = 0; x < size; x++) {
        var h = Math.imul(x, 374761393) + yMul;
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        raw[r + x] = ((h ^ (h >>> 16)) >>> 0) * 2.3283064365386963e-10;
      }
    }
    var out = new Float32Array(size * size);
    for (var y2 = 0; y2 < size; y2++) {
      var rC = y2 * size;
      var rU = ((y2 - 1) & mask) * size;
      var rD = ((y2 + 1) & mask) * size;
      for (var x2 = 0; x2 < size; x2++) {
        var xm1 = (x2 - 1) & mask;
        var xp1 = (x2 + 1) & mask;
        out[rC + x2] = raw[rC + x2] * 0.48 + (raw[rU + xm1] + raw[rD + xp1]) * 0.17 + (raw[rU + xp1] + raw[rD + xm1]) * 0.09;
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

  var ISQRT_LUT = new Float32Array(2048);
  for (var qi = 0; qi < 2048; qi++) {
    ISQRT_LUT[qi] = 127.5 / Math.sqrt(1.0 + (qi / 256.0));
  }

  function buildNormalMapFromHeight(heightField, W, H, strength, THREE, repeatX, repeatY, aniso, clampEdge) {
    var cNorm = createBufferCanvas(W, H);
    var ctxN = cNorm.getContext('2d');
    var imgN = getScratchImg(ctxN, W, H, 0);
    var i32 = new Int32Array(imgN.data.buffer);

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
          var mag2 = ((nx * nx + ny * ny) * 256.0) | 0;
          var invLen = mag2 < 2048 ? ISQRT_LUT[mag2] : (127.5 / Math.sqrt(nx * nx + ny * ny + 1.0));
          var cr = (nx * invLen + 128.0) | 0;
          var cg = (ny * invLen + 128.0) | 0;
          var cb = (invLen + 128.0) | 0;
          if (cr < 0) cr = 0; else if (cr > 255) cr = 255;
          if (cg < 0) cg = 0; else if (cg > 255) cg = 255;
          if (cb > 255) cb = 255;
          i32[idx] = ALPHA24 | (cb << 16) | (cg << 8) | cr;
        }
      } else {
        for (var x2 = 1; x2 < W - 1; x2++) {
          var idx2 = row + x2;
          var nx2 = -(heightField[idx2 + 1] - heightField[idx2 - 1]) * strength;
          var ny2 = -(heightField[rowP + x2] - heightField[rowM + x2]) * strength;
          var invLen2 = 127.5 / Math.sqrt(nx2 * nx2 + ny2 * ny2 + 1.0);
          i32[idx2] = packRGBA(nx2 * invLen2 + 127.5, ny2 * invLen2 + 127.5, invLen2 + 127.5);
        }
      }

      var xmL = clampEdge ? 0 : W - 1;
      var nxL = -(heightField[row + 1] - heightField[row + xmL]) * strength;
      var nyL = -(heightField[rowP] - heightField[rowM]) * strength;
      var ilL = 127.5 / Math.sqrt(nxL * nxL + nyL * nyL + 1.0);
      i32[row] = packRGBA(nxL * ilL + 127.5, nyL * ilL + 127.5, ilL + 127.5);

      var xR = W - 1, xpR = clampEdge ? W - 1 : 0;
      var nxR = -(heightField[row + xpR] - heightField[row + W - 2]) * strength;
      var nyR = -(heightField[rowP + xR] - heightField[rowM + xR]) * strength;
      var ilR = 127.5 / Math.sqrt(nxR * nxR + nyR * nyR + 1.0);
      i32[row + xR] = packRGBA(nxR * ilR + 127.5, nyR * ilR + 127.5, ilR + 127.5);
    }

    ctxN.putImageData(imgN, 0, 0);
    return makeCanvasTex(cNorm, THREE, false, repeatX || 1, repeatY || 1, aniso, clampEdge);
  }

  // 汎用木目・金属・石材用の共有シームレスFBM＆道管タイル（初期化コストを1回に集約）
  var SHARED_FBM_256 = null;
  var SHARED_PORE_512 = null;

  function ensureWoodSharedTiles() {
    if (SHARED_FBM_256) return;
    SHARED_FBM_256 = buildUpsampledFbmTile(256, 256, 64, 64, 8, 8, 3, 131);
    SHARED_PORE_512 = buildUpsampledNoiseTile(512, 512, 256, 64, 173);
  }

  /**
   * 1. 作業机天板・9枚ハギ古材スモークド・ダークオーク（1024×1024）
   */
  function generateSmokedOakDeskTextures(THREE, aniso) {
    var W = 1024, H = 1024;
    ensureWoodSharedTiles();
    var warpTile = SHARED_FBM_256;
    var poreTile = SHARED_PORE_512;
    var oakLut = OAK_GRAIN_LUT;

    var cCol = createBufferCanvas(W, H);
    var cRough = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgC = getScratchImg(ctxC, W, H, 1);
    var imgR = getScratchImg(ctxR, W, H, 2);
    var i32C = new Int32Array(imgC.data.buffer);
    var i32R = new Int32Array(imgR.data.buffer);
    var heightField = SCRATCH_HEIGHT;

    var plankCount = 9;
    var plankTones = new Float32Array(plankCount);
    var plankOffX = new Int32Array(plankCount);
    var plankOffY = new Int32Array(plankCount);
    var plankGrainScale = new Float32Array(plankCount);
    for (var p = 0; p < plankCount; p++) {
      plankTones[p] = 0.84 + 0.28 * hash2D(p, 7, 29);
      plankOffX[p] = (hash2D(p, 13, 43) * 255) | 0;
      plankOffY[p] = (hash2D(p, 23, 61) * 255) | 0;
      plankGrainScale[p] = 5.5 + hash2D(p, 31, 79) * 3.8;
    }

    var plankXIdx = new Int32Array(W);
    var plankAcrossBase = new Float32Array(W);
    var seamGrooveX = new Float32Array(W);
    var patinaX = new Float32Array(W);
    var edgeSmokeX = new Float32Array(W);
    for (var px = 0; px < W; px++) {
      var u0 = px / W;
      var pf = u0 * plankCount;
      var pidx = pf | 0;
      if (pidx >= plankCount) pidx = plankCount - 1;
      var ploc = pf - pidx;
      plankXIdx[px] = pidx;
      plankAcrossBase[px] = (ploc - 0.5) * plankGrainScale[pidx];
      var pxFromSeam = Math.min(ploc, 1.0 - ploc) * (W / plankCount);
      seamGrooveX[px] = pxFromSeam < 2.0 ? (1.0 - pxFromSeam / 2.0) : 0.0;
      var dxC = (u0 - 0.52) * 1.48;
      patinaX[px] = Math.exp(-dxC * dxC * 1.15);
      var ex = Math.abs(u0 - 0.5) * 2.0;
      edgeSmokeX[px] = ex > 0.72 ? (ex - 0.72) * 0.65 : 0.0;
    }

    for (var y = 0; y < H; y++) {
      var row = y * W;
      var wyBase = y >> 2;
      var poreRowBase = (y & 511) << 9;
      var v0 = y / H;
      var dyC = (v0 - 0.52) * 1.52;
      var patinaY = Math.exp(-dyC * dyC * 1.15) * 0.22;
      var ey = Math.abs(v0 - 0.5) * 2.0;
      var edgeSmokeY = ey > 0.72 ? (ey - 0.72) * 0.65 : 0.0;

      for (var x = 0; x < W; x++) {
        var pId = plankXIdx[x];
        var groove = seamGrooveX[x];
        var warp = warpTile[(((wyBase + plankOffY[pId]) & 255) << 8) | (((x >> 2) + plankOffX[pId]) & 255)];
        var grain = oakLut[(((plankAcrossBase[x] + (warp - 0.5) * 1.85) * SIN_SIZE) | 0) & SIN_MASK];

        var finePore = poreTile[poreRowBase | ((x + pId * 53) & 511)];
        var porePit = finePore < 0.20 ? (0.20 - finePore) * 3.8 : 0.0;
        var workPatina = patinaX[x] * patinaY;
        var outerSmoke = edgeSmokeX[x] + edgeSmokeY;
        if (outerSmoke > 0.26) outerSmoke = 0.26;

        var f = (0.24 + 0.62 * grain - porePit * 0.28 + workPatina) * plankTones[pId];
        if (f < 0) f = 0; else if (f > 1) f = 1;
        var seamDark = (1.0 - groove * 0.68) * (1.0 - outerSmoke);

        var idx = row + x;
        var cr = ((46 + f * 68) * seamDark) | 0;
        var cg = ((33 + f * 50) * seamDark) | 0;
        var cb = ((23 + f * 36) * seamDark) | 0;
        var cRgh = ((0.54 + (1.0 - grain) * 0.16 + porePit * 0.14 + groove * 0.18 - workPatina * 0.38) * 255) | 0;
        if (cRgh < 20) cRgh = 20; else if (cRgh > 250) cRgh = 250;

        if (IS_LE) {
          i32C[idx] = ALPHA24 | (cb << 16) | (cg << 8) | cr;
          i32R[idx] = ALPHA24 | (cRgh << 16) | (cRgh << 8) | cRgh;
        } else {
          i32C[idx] = packRGBA(cr, cg, cb);
          i32R[idx] = packGray(cRgh);
        }
        heightField[idx] = 0.52 + grain * 0.14 - porePit * 0.32 - groove * 0.65;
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
    ensureWoodSharedTiles();
    var swirlTile = SHARED_FBM_256;
    var vesselTile = SHARED_PORE_512;

    var cCol = createBufferCanvas(W, H);
    var cRough = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgC = getScratchImg(ctxC, W, H, 1);
    var imgR = getScratchImg(ctxR, W, H, 2);
    var i32C = new Int32Array(imgC.data.buffer);
    var i32R = new Int32Array(imgR.data.buffer);
    var heightField = SCRATCH_HEIGHT;

    var inv = 1 / W;
    for (var y = 0; y < H; y++) {
      var v = y * inv;
      var tigerBase = fastSin01(v * 14.0);
      var row = y * W;
      var swRow = (((y >> 2) + 89) & 255) << 8;
      var vesRow = ((y + 137) & 511) << 9;
      var vShift = v * 0.55;
      var vTig = v * 13.0;

      for (var x = 0; x < W; x++) {
        var swirl = swirlTile[swRow | (((x >> 2) + 67) & 255)];
        var grain = 0.5 + 0.5 * SIN_LUT[(((x * inv * 7.5 + swirl * 2.9 + vShift) * SIN_SIZE) | 0) & SIN_MASK];
        var tiger = 0.86 + 0.22 * (0.5 + 0.5 * SIN_LUT[(((vTig + swirl * 1.4) * SIN_SIZE) | 0) & SIN_MASK]) * tigerBase;
        var vessel = vesselTile[vesRow | ((x + 193) & 511)];
        var darkPore = vessel < 0.19 ? (0.19 - vessel) * 4.0 : 0.0;

        var sheen = (0.26 + 0.66 * grain) * tiger - darkPore * 0.40;
        if (sheen < 0) sheen = 0; else if (sheen > 1) sheen = 1;

        var idx = row + x;
        var cr = (28 + sheen * 92) | 0;
        var cg = (14 + sheen * 49) | 0;
        var cb = (8 + sheen * 25) | 0;
        var cRgh = ((0.24 + (1.0 - grain) * 0.16 + darkPore * 0.26) * 255) | 0;

        if (IS_LE) {
          i32C[idx] = ALPHA24 | (cb << 16) | (cg << 8) | cr;
          i32R[idx] = ALPHA24 | (cRgh << 16) | (cRgh << 8) | cRgh;
        } else {
          i32C[idx] = packRGBA(cr, cg, cb);
          i32R[idx] = packGray(cRgh);
        }
        heightField[idx] = 0.55 + grain * 0.14 - darkPore * 0.36;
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

  function distSqToSegment(px, py, ax, ay, bx, by) {
    var abx = bx - ax, aby = by - ay;
    var denom = abx * abx + aby * aby;
    var t = denom > 1e-8 ? ((px - ax) * abx + (py - ay) * aby) / denom : 0;
    if (t < 0) t = 0; else if (t > 1) t = 1;
    var dx = px - (ax + abx * t);
    var dy = py - (ay + aby * t);
    return dx * dx + dy * dy;
  }

  function distToSegment(px, py, ax, ay, bx, by) {
    return Math.sqrt(distSqToSegment(px, py, ax, ay, bx, by));
  }

  function angleDiff(a, b) {
    var d = a - b;
    while (d > Math.PI) d -= 6.283185307179586;
    while (d < -Math.PI) d += 6.283185307179586;
    return d < 0 ? -d : d;
  }

  // 単一モノモーフィック構造で全ステージの連続デザイアパスを返す
  function buildStageDesirePaths(stageTable) {
    var sIdx = stageTable && typeof stageTable.stageIndex === 'number' ? stageTable.stageIndex : 0;
    var list;
    if (sIdx === 0) {
      list = [
        { pts: [[3.35, 5.95], [2.55, 3.85], [2.45, 0.80], [2.35, -3.65]], halfW: 0.42, strength: 0.82, convY: -99.0, convStr: 0.82 },
        { pts: [[2.65, 5.60], [1.55, 2.55], [1.10, 0.35], [-0.10, -1.65], [-0.10, -2.45]], halfW: 0.44, strength: 0.88, convY: -99.0, convStr: 0.88 },
        { pts: [[-0.10, 6.60], [-0.85, 3.40], [-0.55, 1.35], [-1.15, 0.35], [-0.10, -1.70], [-0.10, -2.45]], halfW: 0.46, strength: 0.90, convY: -99.0, convStr: 0.90 },
        { pts: [[0.65, 4.90], [0.85, 2.20], [1.05, 0.35], [-0.10, -1.70], [-0.10, -2.45]], halfW: 0.44, strength: 0.86, convY: -99.0, convStr: 0.86 },
        { pts: [[-2.60, 6.20], [-3.45, 3.80], [-2.65, 1.40], [-3.15, -0.85], [-2.75, -3.65]], halfW: 0.42, strength: 0.80, convY: -99.0, convStr: 0.80 }
      ];
    } else if (sIdx === 1) {
      list = [
        { pts: [[-1.15, 5.45], [-1.65, 1.45], [-1.45, -0.45], [-0.10, -1.75], [-0.10, -2.55]], halfW: 0.50, strength: 0.39, convY: -0.65, convStr: 0.86 },
        { pts: [[1.15, 5.30], [1.55, 1.45], [1.25, -0.45], [-0.10, -1.75], [-0.10, -2.55]], halfW: 0.50, strength: 0.39, convY: -0.65, convStr: 0.86 },
        { pts: [[0.05, 6.35], [-0.15, 2.05], [-0.10, -0.35], [-0.10, -2.55]], halfW: 0.48, strength: 0.38, convY: -0.85, convStr: 0.88 },
        { pts: [[-2.75, 5.35], [-3.35, 2.15], [-3.15, -0.65], [-2.85, -3.75]], halfW: 0.44, strength: 0.72, convY: -99.0, convStr: 0.72 },
        { pts: [[2.65, 5.05], [2.95, 1.95], [2.80, -0.65], [2.45, -3.75]], halfW: 0.44, strength: 0.72, convY: -99.0, convStr: 0.72 }
      ];
    } else {
      list = [
        { pts: [[-1.10, 5.65], [-0.88, 3.45], [-0.52, 2.55], [-0.98, 2.10], [-2.05, 1.35], [-2.85, 0.35], [-1.35, -0.65], [-0.10, -1.78], [-0.10, -2.55]], halfW: 0.45, strength: 0.84, convY: -99.0, convStr: 0.84 },
        { pts: [[1.15, 5.45], [0.85, 3.35], [0.36, 2.55], [0.78, 2.10], [1.85, 1.35], [2.55, 0.35], [1.20, -0.65], [-0.10, -1.78], [-0.10, -2.55]], halfW: 0.45, strength: 0.84, convY: -99.0, convStr: 0.84 },
        { pts: [[0.02, 6.45], [-0.08, 3.20], [-0.10, 1.15], [-0.65, 0.45], [-0.10, -1.68], [-0.10, -2.55]], halfW: 0.42, strength: 0.80, convY: -99.0, convStr: 0.80 },
        { pts: [[-2.65, 5.65], [-3.15, 2.45], [-2.85, 0.35], [-3.05, -1.75], [-2.85, -3.75]], halfW: 0.40, strength: 0.76, convY: -99.0, convStr: 0.76 },
        { pts: [[2.55, 5.30], [2.82, 2.35], [2.55, 0.35], [2.68, -1.75], [2.45, -3.75]], halfW: 0.40, strength: 0.76, convY: -99.0, convStr: 0.76 }
      ];
    }
    return list;
  }

  var SHARED_FELT_FIBER_512 = null;
  var SHARED_FELT_ENTANGLE_384 = null;
  var SHARED_FELT_CLOUD_256 = null;
  var TWILL_3_LUT = null;
  var TWILL_5_LUT = null;
  var MOD384_X = null;
  var MOD384_Y = null;
  var SHARED_METAL_SCRATCH = null;

  function ensureFeltSharedTables() {
    if (SHARED_FELT_FIBER_512) return;
    ensureWoodSharedTiles();
    SHARED_FELT_FIBER_512 = buildDirectionalMicroFiberTile(512, 509);
    SHARED_FELT_ENTANGLE_384 = buildUpsampledFbmTile(384, 384, 64, 64, 8, 8, 3, 547);
    SHARED_FELT_CLOUD_256 = SHARED_FBM_256;

    TWILL_3_LUT = new Float32Array(4096);
    TWILL_5_LUT = new Float32Array(6144);
    var tri3 = [0.96, 0.52, 0.18];
    var tri5 = [0.94, 0.72, 0.34, 0.16, 0.54];
    for (var i = 0; i < 4096; i++) TWILL_3_LUT[i] = tri3[i % 3];
    for (var j = 0; j < 6144; j++) TWILL_5_LUT[j] = tri5[j % 5];

    MOD384_X = new Int32Array(1024);
    for (var mx = 0; mx < 1024; mx++) MOD384_X[mx] = mx % 384;
    MOD384_Y = new Int32Array(1536);
    for (var my = 0; my < 1536; my++) MOD384_Y[my] = (my % 384) * 384;
  }

  var ROW_UP_0 = new Float32Array(1024 * 4);
  var ROW_UP_1 = new Float32Array(1024 * 4);

  /**
   * 3. 盤面実座標 (bx, by) 1対1対応の起毛・摩耗ビリヤード羅紗テクスチャ（1024×1536）
   *    ローカルBBoxスプラット法により 192×288 グリッド計算を < 5ms に圧縮
   */
  function generatePlayfieldFeltTextures(THREE, stageTable, metrics, aniso) {
    var W = 1024, H = 1536;
    var M = metrics;
    var minX = M.leftX - 0.15;
    var maxX = M.outerRightX + 0.15;
    var spanX = maxX - minX;
    var minY = M.bottomY - 0.45;
    var maxY = M.archCenterY + M.archRadius + 0.15;
    var spanY = maxY - minY;

    ensureFeltSharedTables();
    var fiber512 = SHARED_FELT_FIBER_512;
    var entangle384 = SHARED_FELT_ENTANGLE_384;
    var cloud256 = SHARED_FELT_CLOUD_256;
    var twill3 = TWILL_3_LUT;
    var twill5 = TWILL_5_LUT;
    var mod384X = MOD384_X;
    var mod384Y = MOD384_Y;

    var GW = 192, GH = 288;
    var gField = new Float32Array(GW * GH * 4);

    var gxCoords = new Float32Array(GW);
    var gyCoords = new Float32Array(GH);
    for (var gx0 = 0; gx0 < GW; gx0++) gxCoords[gx0] = minX + ((gx0 + 0.5) / GW) * spanX;
    for (var gy0 = 0; gy0 < GH; gy0++) gyCoords[gy0] = minY + (1.0 - (gy0 + 0.5) / GH) * spanY;

    function bxToGxMin(x) { var i = (((x - minX) / spanX) * GW) | 0; return i < 0 ? 0 : (i >= GW ? GW - 1 : i); }
    function bxToGxMax(x) { var i = ((((x - minX) / spanX) * GW) + 1) | 0; return i < 0 ? 0 : (i >= GW ? GW - 1 : i); }
    function byToGyMin(yTop) { var i = (((1.0 - (yTop - minY) / spanY) * GH)) | 0; return i < 0 ? 0 : (i >= GH ? GH - 1 : i); }
    function byToGyMax(yBot) { var i = (((1.0 - (yBot - minY) / spanY) * GH) + 1) | 0; return i < 0 ? 0 : (i >= GH ? GH - 1 : i); }

    // 1. ベースループ：外枠・仕切り壁・エプロンの額縁チャコールオリーブ汚れ ＆ アーチ軌道・発射レーン
    for (var gy = 0; gy < GH; gy++) {
      var by = gyCoords[gy];
      var gRow = gy * GW;
      var ady = by - M.archCenterY;
      var inShooterY = by > -6.55 && by < 4.05;
      var shooterYFade = inShooterY ? smoothstep(-6.55, -6.05, by) * (1.0 - smoothstep(3.55, 4.05, by)) : 0.0;
      var inDivY = by >= M.bottomY - 0.2 && by <= M.dividerTopY + 0.35;
      var inBotY = by < -4.2;

      for (var gx = 0; gx < GW; gx++) {
        var bx = gxCoords[gx];
        var wear = 0.0, dark = 0.0, hOff = 0.0, brush = 0.0;

        if (inShooterY && bx > 4.40 && bx < 5.54) {
          var dLane = Math.abs(bx - M.shooterCenterX);
          if (dLane < 0.27) {
            var q = dLane / 0.27;
            var rut = (1.0 - q * q) * shooterYFade;
            wear = rut * 0.96;
            hOff -= rut * 0.22;
            brush += (fastSin01(bx * 28.0) - 0.5) * rut * 0.18;
          }
          if (dLane > 0.18 && dLane < 0.34) {
            dark = (1.0 - Math.abs(dLane - 0.26) / 0.08) * shooterYFade * 0.24;
          }
        }

        var adx = bx - M.archCenterX;
        var aRad = by > M.archCenterY - 0.3 ? Math.sqrt(adx * adx + ady * ady) : 0.0;
        if (ady > -0.25 && aRad > 4.70 && aRad < 5.48) {
          var aAngDeg = Math.atan2(ady, adx) * 57.2957795;
          if (aAngDeg >= 5.0 && aAngDeg <= 172.0) {
            var dTrack = Math.abs(aRad - 5.09);
            if (dTrack < 0.34) {
              var angFade = smoothstep(5.0, 15.0, aAngDeg) * (1.0 - smoothstep(158.0, 172.0, aAngDeg));
              var aw = 1.0 - dTrack / 0.34;
              var arcWear = aw * aw * angFade;
              if (arcWear * 0.86 > wear) wear = arcWear * 0.86;
              hOff -= arcWear * 0.14;
              brush += (fastSin01(aRad * 24.0) - 0.5) * arcWear * 0.22;
            }
          }
        }

        var dOuter = by <= M.archCenterY
          ? Math.min(Math.abs(bx - M.leftX), Math.abs(M.outerRightX - bx))
          : Math.abs(M.archRadius - aRad);
        if (inDivY) {
          var dDiv = Math.abs(bx - (M.dividerX + 0.05)) - 0.06;
          if (dDiv < 0) dDiv = 0;
          if (dDiv < dOuter) dOuter = dDiv;
        }
        if (inBotY) {
          var dAprL = Math.max(0, distToSegment(bx, by, M.leftX + 0.05, -4.75, -1.85, -7.20) - 0.10);
          var dAprR = Math.max(0, distToSegment(bx, by, M.dividerX - 0.05, -4.75, 1.65, -7.20) - 0.10);
          var dBot = Math.abs(by - (M.bottomY - 0.25));
          if (dAprL < dOuter) dOuter = dAprL;
          if (dAprR < dOuter) dOuter = dAprR;
          if (dBot < dOuter) dOuter = dBot;
        }
        if (dOuter < 0.56) {
          var eao = 1.0 - dOuter / 0.56;
          var tightCrevice = dOuter < 0.28 ? (1.0 - dOuter / 0.28) * 0.36 : 0.0;
          var eaoV = eao * eao * 0.64 + tightCrevice;
          if (eaoV > dark) dark = eaoV;
        }

        var gBase = (gRow + gx) << 2;
        gField[gBase] = wear;
        gField[gBase + 1] = dark;
        gField[gBase + 2] = hOff;
        gField[gBase + 3] = brush;
      }
    }

    // 2. リリーフダンパー BBoxスプラット
    (function splatDamper() {
      var x0 = bxToGxMin(M.reliefDamperX - 0.95), x1 = bxToGxMax(M.reliefDamperX + 0.95);
      var y0 = byToGyMin(M.reliefDamperY + 0.95), y1 = byToGyMax(M.reliefDamperY - 0.95);
      for (var y = y0; y <= y1; y++) {
        var ddy = gyCoords[y] - M.reliefDamperY;
        var rBase = y * GW;
        for (var x = x0; x <= x1; x++) {
          var ddx = gxCoords[x] - M.reliefDamperX;
          var dSq = ddx * ddx + ddy * ddy;
          if (dSq < 0.84) {
            var d = Math.sqrt(dSq);
            var gIdx = (rBase + x) << 2;
            var dScuff = (1.0 - d / 0.916) * 0.68;
            if (dScuff > gField[gIdx]) gField[gIdx] = dScuff;
            if (d < 0.52) {
              var dDk = (1.0 - d / 0.52) * 0.38;
              if (dDk > gField[gIdx + 1]) gField[gIdx + 1] = dDk;
            }
          }
        }
      }
    })();

    // 3. 連続デザイアパス（各線分ごとのBBoxスプラット）
    var desirePaths = buildStageDesirePaths(stageTable);
    for (var dpi = 0; dpi < desirePaths.length; dpi++) {
      var dp = desirePaths[dpi];
      var pts = dp.pts;
      var hw = dp.halfW;
      var hwSq = hw * hw;
      for (var si2 = 0; si2 < pts.length - 1; si2++) {
        var ax = pts[si2][0], ay = pts[si2][1];
        var bx2 = pts[si2 + 1][0], by2 = pts[si2 + 1][1];
        var sx0 = bxToGxMin((ax < bx2 ? ax : bx2) - hw);
        var sx1 = bxToGxMax((ax > bx2 ? ax : bx2) + hw);
        var sy0 = byToGyMin((ay > by2 ? ay : by2) + hw);
        var sy1 = byToGyMax((ay < by2 ? ay : by2) - hw);
        for (var y = sy0; y <= sy1; y++) {
          var py = gyCoords[y];
          var effStr = dp.strength;
          if (dp.convY > -50.0 && py < dp.convY + 1.2) {
            var convT = clamp01((dp.convY + 1.2 - py) / 2.2);
            effStr = dp.strength + (dp.convStr - dp.strength) * (convT * convT);
          }
          var rBase = y * GW;
          for (var x = sx0; x <= sx1; x++) {
            var px = gxCoords[x];
            var dSq = distSqToSegment(px, py, ax, ay, bx2, by2);
            if (dSq < hwSq) {
              var tTube = 1.0 - Math.sqrt(dSq) / hw;
              var profile = tTube * tTube * (3.0 - 2.0 * tTube);
              var pathWear = profile * effStr;
              var gIdx = (rBase + x) << 2;
              if (pathWear > gField[gIdx]) {
                var deltaW = pathWear - gField[gIdx];
                gField[gIdx] = pathWear;
                gField[gIdx + 2] -= deltaW * 0.14;
                gField[gIdx + 3] += (fastSin01((px * 1.7 + py * 0.9) * 10.0) - 0.5) * deltaW * 0.22;
              }
            }
          }
        }
      }
    }

    // 4. ピン・フリッパー・双葉門・ローター・ポケットのBBoxスプラット（モノモーフィック配列）
    function splatPin(pxC, pyC, wScale) {
      var x0 = bxToGxMin(pxC - 0.78), x1 = bxToGxMax(pxC + 0.78);
      var y0 = byToGyMin(pyC + 0.74), y1 = byToGyMax(pyC - 0.96);
      for (var y = y0; y <= y1; y++) {
        var pdy = gyCoords[y] - pyC;
        var rBase = y * GW;
        for (var x = x0; x <= x1; x++) {
          var pdx = gxCoords[x] - pxC;
          var prSq = pdx * pdx + pdy * pdy;
          var gIdx = (rBase + x) << 2;
          if (prSq < 0.4356) {
            var pr = Math.sqrt(prSq);
            if (pr < 0.28) {
              var rao = 1.0 - pr / 0.28;
              var raoV = rao * rao * 0.62 * wScale;
              if (raoV > gField[gIdx + 1]) gField[gIdx + 1] = raoV;
            }
            if (pr > 0.18 && pr < 0.66) {
              var halo = 1.0 - Math.abs(pr - 0.39) / 0.27;
              if (halo > 0) {
                var upBias = 0.65 + 0.35 * clamp01((pdy + 0.25) / 0.65);
                var hw2 = halo * upBias * 0.76 * wScale;
                if (hw2 > gField[gIdx]) gField[gIdx] = hw2;
                gField[gIdx + 2] -= halo * 0.06 * wScale;
              }
            }
          }
          if (pdy < -0.10 && pdy > -0.90) {
            var downT = (-pdy - 0.10) / 0.80;
            var dBranch = Math.abs(Math.abs(pdx) - (0.20 + downT * 0.27));
            if (dBranch < 0.20) {
              var vw = (1.0 - dBranch / 0.20) * (1.0 - downT) * 0.48 * wScale;
              if (vw > gField[gIdx]) gField[gIdx] = vw;
            }
          }
        }
      }
    }

    function splatSweepSector(cx, cy, maxR, centerAng, spanAng, baseWear, pivotDark) {
      var x0 = bxToGxMin(cx - maxR), x1 = bxToGxMax(cx + maxR);
      var y0 = byToGyMin(cy + maxR), y1 = byToGyMax(cy - maxR);
      for (var y = y0; y <= y1; y++) {
        var fdy = gyCoords[y] - cy;
        var rBase = y * GW;
        for (var x = x0; x <= x1; x++) {
          var fdx = gxCoords[x] - cx;
          var fr = Math.sqrt(fdx * fdx + fdy * fdy);
          var gIdx = (rBase + x) << 2;
          if (fr > 0.14 && fr < maxR) {
            var aDiff = angleDiff(Math.atan2(fdy, fdx), centerAng);
            if (aDiff < spanAng) {
              var sector = (1.0 - aDiff / spanAng) * smoothstep(0.14, 0.30, fr) * (1.0 - smoothstep(maxR * 0.80, maxR, fr));
              var tipBoost = smoothstep(maxR * 0.52, maxR * 0.85, fr) * 0.20;
              var flWear = sector * (baseWear + tipBoost);
              if (flWear > gField[gIdx]) gField[gIdx] = flWear;
              gField[gIdx + 2] -= sector * 0.09;
              gField[gIdx + 3] += (fastSin01(fr * 18.0) - 0.5) * sector * 0.26;
            }
          }
          if (pivotDark > 0 && fr < 0.28) {
            var pivDk = (1.0 - fr / 0.28) * pivotDark;
            if (pivDk > gField[gIdx + 1]) gField[gIdx + 1] = pivDk;
          }
        }
      }
    }

    if (stageTable && stageTable.fixedElements) {
      for (var fi = 0; fi < stageTable.fixedElements.length; fi++) {
        var el = stageTable.fixedElements[fi];
        if (el.type === 'pin') {
          splatPin(el.x, el.y, 1.0);
        } else if (el.type === 'flipper') {
          splatSweepSector(el.x, el.y, (el.length || 1.28) * 1.04, -1.5707963 + (el.restAngle || 0), 0.74, 0.68, 0.48);
        } else if (el.type === 'rotor') {
          var rMax = (el.bladeLength || 1.12) * 1.06;
          var rx0 = bxToGxMin(el.x - rMax), rx1 = bxToGxMax(el.x + rMax);
          var ry0 = byToGyMin(el.y + rMax), ry1 = byToGyMax(el.y - rMax);
          for (var ry = ry0; ry <= ry1; ry++) {
            var rdy = gyCoords[ry] - el.y;
            var rrBase = ry * GW;
            for (var rx = rx0; rx <= rx1; rx++) {
              var rdx = gxCoords[rx] - el.x;
              var rr = Math.sqrt(rdx * rdx + rdy * rdy);
              var rgIdx = (rrBase + rx) << 2;
              if (rr > 0.20 && rr < rMax) {
                var rMask = smoothstep(0.20, 0.36, rr) * (1.0 - smoothstep(rMax * 0.80, rMax, rr));
                var swirlWave = 0.88 + 0.16 * fastSin01((Math.atan2(rdy, rdx) / 6.2831853) * 4.0 - rr * 1.4);
                var rotWear = rMask * 0.78 * swirlWave;
                if (rotWear > gField[rgIdx]) gField[rgIdx] = rotWear;
                gField[rgIdx + 2] -= rMask * 0.12;
                gField[rgIdx + 3] += (fastSin01(rr * 19.0) - 0.5) * rMask * 0.28;
              }
              if (rr < 0.32) {
                var hubDk = (1.0 - rr / 0.32) * 0.52;
                if (hubDk > gField[rgIdx + 1]) gField[rgIdx + 1] = hubDk;
              }
            }
          }
        }
      }
    }
    if (stageTable && stageTable.placeableGimmicks) {
      for (var mi = 0; mi < stageTable.placeableGimmicks.length; mi++) {
        var mg = stageTable.placeableGimmicks[mi];
        if (mg.placed && mg.type === 'pin') splatPin(mg.x, mg.y, 0.68);
      }
    }

    // 双葉ハネ門掃引
    splatSweepSector(-0.92, -2.18, 1.04, 1.5707963, 0.64, 0.62, 0.38);
    splatSweepSector(0.72, -2.18, 1.04, 1.5707963, 0.64, 0.62, 0.38);

    // ポケット入口ファンネル強摩耗
    var pockets = (stageTable && stageTable.pockets) ? stageTable.pockets : [];
    for (var pki = 0; pki < pockets.length; pki++) {
      var pk = pockets[pki];
      var kLim = pk.radius * 1.85;
      var kx0 = bxToGxMin(pk.x - kLim), kx1 = bxToGxMax(pk.x + kLim);
      var ky0 = byToGyMin(pk.y + kLim), ky1 = byToGyMax(pk.y - kLim);
      for (var ky = ky0; ky <= ky1; ky++) {
        var kdy = gyCoords[ky] - pk.y;
        var krBase = ky * GW;
        for (var kx = kx0; kx <= kx1; kx++) {
          var kdx = gxCoords[kx] - pk.x;
          var kr = Math.sqrt(kdx * kdx + kdy * kdy);
          if (kr > pk.radius * 0.78 && kr < kLim) {
            var kgIdx = (krBase + kx) << 2;
            var fWear = 1.0 - clamp01((kr - pk.radius * 0.90) / (pk.radius * 0.92));
            var upFunnel = 0.84 + 0.24 * clamp01((kdy + pk.radius * 0.5) / (pk.radius * 1.6));
            var spiral = fastSin01((Math.atan2(kdy, kdx) / 6.2831853) * 7.0 + kr * 2.2);
            var pw = fWear * upFunnel * (0.72 + 0.24 * spiral);
            if (pw > gField[kgIdx]) gField[kgIdx] = pw;
            gField[kgIdx + 2] -= fWear * fWear * 0.26;
            if (kr < pk.radius * 1.24) {
              var pdk = (1.0 - clamp01((kr - pk.radius * 0.88) / (pk.radius * 0.36))) * 0.44;
              if (pdk > gField[kgIdx + 1]) gField[kgIdx + 1] = pdk;
            }
          }
        }
      }
    }

    for (var gi = 0; gi < GW * GH * 4; gi += 4) {
      if (gField[gi] > 1.0) gField[gi] = 1.0;
      if (gField[gi + 1] > 1.0) gField[gi + 1] = 1.0;
    }

    // 分離バイリニア補間による 1024×1536 合成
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

    function upsampleGridRow(gyRow, dst) {
      var rBase = gyRow * GW * 4;
      for (var x = 0; x < W; x++) {
        var i0 = rBase + gx0Arr[x];
        var i1 = rBase + gx1Arr[x];
        var fx = gfxArr[x];
        var dIdx = x << 2;
        dst[dIdx] = gField[i0] + (gField[i1] - gField[i0]) * fx;
        dst[dIdx + 1] = gField[i0 + 1] + (gField[i1 + 1] - gField[i0 + 1]) * fx;
        dst[dIdx + 2] = gField[i0 + 2] + (gField[i1 + 2] - gField[i0 + 2]) * fx;
        dst[dIdx + 3] = gField[i0 + 3] + (gField[i1 + 3] - gField[i0 + 3]) * fx;
      }
    }

    var cCol = createBufferCanvas(W, H);
    var cRough = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgC = getScratchImg(ctxC, W, H, 1);
    var imgR = getScratchImg(ctxR, W, H, 2);
    var i32C = new Int32Array(imgC.data.buffer);
    var i32R = new Int32Array(imgR.data.buffer);
    var heightField = SCRATCH_HEIGHT;

    var rowA = ROW_UP_0;
    var rowB = ROW_UP_1;
    var cachedY0 = -1;
    var scaleGY = (GH - 1) / (H - 1);

    for (var y = 0; y < H; y++) {
      var yf = y * scaleGY;
      var y0 = yf | 0;
      if (y0 >= GH - 1) { y0 = GH - 2; yf = GH - 1; }
      var fy = yf - y0;

      if (y0 !== cachedY0) {
        if (y0 === cachedY0 + 1 && cachedY0 >= 0) {
          var tmpSwap = rowA;
          rowA = rowB;
          rowB = tmpSwap;
          upsampleGridRow(y0 + 1, rowB);
        } else {
          upsampleGridRow(y0, rowA);
          upsampleGridRow(y0 + 1, rowB);
        }
        cachedY0 = y0;
      }

      var fibRow = (y & 511) << 9;
      var entRow = mod384Y[y];
      var cldRow = ((y >> 2) & 255) << 8;
      var row = y * W;
      var y2 = y << 1;

      for (var x = 0; x < W; x++) {
        var x4 = x << 2;
        var wVal = rowA[x4] + (rowB[x4] - rowA[x4]) * fy;
        var dVal = rowA[x4 + 1] + (rowB[x4 + 1] - rowA[x4 + 1]) * fy;
        var hVal = rowA[x4 + 2] + (rowB[x4 + 2] - rowA[x4 + 2]) * fy;
        var bVal = rowA[x4 + 3] + (rowB[x4 + 3] - rowA[x4 + 3]) * fy;

        var weave = 0.54 * twill3[x + y] + 0.46 * twill5[x + y2];
        var fiberA = fiber512[fibRow | (x & 511)];
        var entangleB = entangle384[entRow + mod384X[x]];
        var cloud = cloud256[cldRow | ((x >> 2) & 255)];

        var napAmp = 1.0 - wVal * 0.56;
        var microTex = 0.86
          + (cloud - 0.5) * 0.14
          + (entangleB - 0.5) * 0.17 * (0.55 + 0.45 * napAmp)
          + (fiberA - 0.5) * 0.22 * napAmp
          + (weave - 0.54) * 0.22 * (0.45 + 0.55 * napAmp)
          + bVal * 0.34;

        var colR = 13.0 + wVal * 39.0;
        var colG = 74.0 + wVal * 44.0;
        var colB = 50.0 + wVal * 24.0;

        if (wVal > 0.72 && weave > 0.56) {
          var flaxT = ((wVal - 0.72) * 3.5714) * ((weave - 0.56) * 2.2727);
          if (flaxT > 0.88) flaxT = 0.88;
          colR += (82.0 - colR) * flaxT;
          colG += (128.0 - colG) * flaxT;
          colB += (84.0 - colB) * flaxT;
        }

        var cr = (colR * microTex * (1.0 - dVal * 0.44) + dVal * 4.2) | 0;
        var cg = (colG * microTex * (1.0 - dVal * 0.52) + dVal * 1.6) | 0;
        var cb = (colB * microTex * (1.0 - dVal * 0.57)) | 0;
        if (cr < 0) cr = 0; else if (cr > 255) cr = 255;
        if (cg < 0) cg = 0; else if (cg > 255) cg = 255;
        if (cb < 0) cb = 0; else if (cb > 255) cb = 255;

        var cRgh = ((0.95 - wVal * 0.33 + (0.52 - weave) * 0.06 * napAmp + dVal * 0.03) * 255) | 0;
        if (cRgh < 153) cRgh = 153; else if (cRgh > 250) cRgh = 250;

        var idx = row + x;
        if (IS_LE) {
          i32C[idx] = ALPHA24 | (cb << 16) | (cg << 8) | cr;
          i32R[idx] = ALPHA24 | (cRgh << 16) | (cRgh << 8) | cRgh;
        } else {
          i32C[idx] = packRGBA(cr, cg, cb);
          i32R[idx] = packGray(cRgh);
        }

        heightField[idx] = 0.50
          + (weave * 0.22 + fiberA * 0.28 + entangleB * 0.16) * napAmp
          + weave * 0.07 * wVal
          + hVal
          + bVal * 0.18;
      }
    }

    ctxC.putImageData(imgC, 0, 0);
    ctxR.putImageData(imgR, 0, 0);

    function sampleWear(bx, by) {
      var u = clamp01((bx - minX) / spanX);
      var vTop = clamp01(1.0 - (by - minY) / spanY);
      var gxf = u * (GW - 1);
      var gyf = vTop * (GH - 1);
      var x0 = gxf | 0;
      var y0 = gyf | 0;
      if (x0 >= GW - 1) { x0 = GW - 2; gxf = GW - 1; }
      if (y0 >= GH - 1) { y0 = GH - 2; gyf = GH - 1; }
      var tx = gxf - x0;
      var ty = gyf - y0;
      var idx00 = (y0 * GW + x0) << 2;
      var idx10 = idx00 + 4;
      var idx01 = idx00 + (GW << 2);
      var idx11 = idx01 + 4;
      var a = gField[idx00] + (gField[idx10] - gField[idx00]) * tx;
      var b = gField[idx01] + (gField[idx11] - gField[idx01]) * tx;
      return a + (b - a) * ty;
    }

    return {
      map: makeCanvasTex(cCol, THREE, true, 1, 1, aniso, true),
      normalMap: buildNormalMapFromHeight(heightField, W, H, 3.3, THREE, 1, 1, aniso, true),
      roughnessMap: makeCanvasTex(cRough, THREE, false, 1, 1, aniso, true),
      sampleWear: sampleWear
    };
  }

  /**
   * 4. 部品箱底・パイピング玉縁・消音パッド用の無摩耗起毛ウール羅紗（512×512）
   */
  function generateCushionFeltTextures(THREE, aniso) {
    var W = 512, H = 512;
    ensureFeltSharedTables();
    var fiber512 = SHARED_FELT_FIBER_512;
    var entangle384 = SHARED_FELT_ENTANGLE_384;
    var twill3 = TWILL_3_LUT;
    var twill5 = TWILL_5_LUT;
    var mod384X = MOD384_X;
    var mod384Y = MOD384_Y;

    var cCol = createBufferCanvas(W, H);
    var cRough = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgC = getScratchImg(ctxC, W, H, 1);
    var imgR = getScratchImg(ctxR, W, H, 2);
    var i32C = new Int32Array(imgC.data.buffer);
    var i32R = new Int32Array(imgR.data.buffer);
    var heightField = SCRATCH_HEIGHT;

    for (var y = 0; y < H; y++) {
      var row = y * W;
      var fRow = y << 9;
      var eRow = mod384Y[y];
      var y2 = y << 1;
      for (var x = 0; x < W; x++) {
        var weave = 0.54 * twill3[x + y] + 0.46 * twill5[x + y2];
        var fuzz = fiber512[fRow | x];
        var ent = entangle384[eRow + mod384X[x]];
        var shade = 0.78 + 0.16 * fuzz + 0.10 * ent + 0.14 * weave;
        var idx = row + x;
        var cr = (14 * shade) | 0;
        var cg = (76 * shade) | 0;
        var cb = (52 * shade) | 0;
        var cRgh = ((0.91 + (1.0 - weave) * 0.06) * 255) | 0;
        if (IS_LE) {
          i32C[idx] = ALPHA24 | (cb << 16) | (cg << 8) | cr;
          i32R[idx] = ALPHA24 | (cRgh << 16) | (cRgh << 8) | cRgh;
        } else {
          i32C[idx] = packRGBA(cr, cg, cb);
          i32R[idx] = packGray(cRgh);
        }
        heightField[idx] = 0.44 + fuzz * 0.28 + ent * 0.14 + weave * 0.24;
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
   * 5. 金属4種テクスチャ（512×512：'brass' | 'copper' | 'steel' | 'nickel'）
   */
  function generateMetalAlloyTextures(THREE, variant, aniso) {
    var W = 512, H = 512;
    ensureWoodSharedTiles();
    if (!SHARED_METAL_SCRATCH) {
      SHARED_METAL_SCRATCH = buildUpsampledNoiseTile(256, 256, 32, 256, 642);
    }
    var patinaTile = SHARED_FBM_256;
    var scratchTile = SHARED_METAL_SCRATCH;
    var mode = variant === 'brass' ? 0 : (variant === 'copper' ? 1 : (variant === 'steel' ? 2 : 3));
    var offX = 37 + mode * 71;
    var offY = 53 + mode * 113;

    var cCol = createBufferCanvas(W, H);
    var cRough = createBufferCanvas(W, H);
    var cMetal = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var ctxM = cMetal.getContext('2d');
    var imgC = getScratchImg(ctxC, W, H, 1);
    var imgR = getScratchImg(ctxR, W, H, 2);
    var imgM = getScratchImg(ctxM, W, H, 3);
    var i32C = new Int32Array(imgC.data.buffer);
    var i32R = new Int32Array(imgR.data.buffer);
    var i32M = new Int32Array(imgM.data.buffer);
    var heightField = SCRATCH_HEIGHT;

    var knurlWave = new Float32Array(1024);
    if (mode === 3) {
      for (var ki = 0; ki < 1024; ki++) knurlWave[ki] = fastSin01((ki / W) * 44.0);
    }

    var inv = 1 / W;
    var seedBase = 601 + mode * 97;
    for (var y = 0; y < H; y++) {
      var v = y * inv;
      var latheLine = noisePow2(v * 320.0, 1.5, 511, 3, seedBase);
      var row = y * W;
      var pRow = (((y >> 1) + offY) & 255) << 8;
      var sRow = ((y + offY) & 255) << 8;

      for (var x = 0; x < W; x++) {
        var patina = patinaTile[pRow | (((x >> 1) + offX) & 255)];
        var fineScratch = scratchTile[sRow | ((x + offX) & 255)];
        var idx = row + x;
        var luster, hVal, rVal, mVal, cr, cg, cb;

        if (mode === 0) {
          var tarnish = patina > 0.64 ? (patina - 0.64) * 0.85 : 0.0;
          luster = clamp01(0.72 + 0.20 * latheLine + 0.08 * fineScratch - tarnish);
          cr = (107 + luster * 135) | 0;
          cg = (83 + luster * 124) | 0;
          cb = (34 + luster * 82) | 0;
          hVal = 0.50 + latheLine * 0.22 + fineScratch * 0.08 - tarnish * 0.18;
          rVal = 0.16 + (1.0 - luster) * 0.28;
          mVal = 0.90 + luster * 0.08;
        } else if (mode === 1) {
          var dimple = fastSin01(x * inv * 18.0 + patina * 1.8) * fastSin01(v * 18.0 + patina * 1.5);
          var ox = patina > 0.60 ? (patina - 0.60) * 0.80 : 0.0;
          luster = clamp01(0.58 + 0.24 * dimple + 0.14 * latheLine - ox);
          cr = (78 + luster * 145) | 0;
          cg = (30 + luster * 82) | 0;
          cb = (22 + luster * 58) | 0;
          hVal = 0.45 + dimple * 0.28 + latheLine * 0.10;
          rVal = 0.22 + (1.0 - luster) * 0.26;
          mVal = 0.85 + luster * 0.11;
        } else if (mode === 2) {
          luster = clamp01(0.45 + 0.34 * patina + 0.21 * latheLine);
          cr = (26 + luster * 46) | 0;
          cg = (33 + luster * 52) | 0;
          cb = (43 + luster * 62) | 0;
          hVal = 0.45 + patina * 0.24 + latheLine * 0.14;
          rVal = 0.26 + (1.0 - luster) * 0.22;
          mVal = 0.86 + luster * 0.10;
        } else {
          var knurl = knurlWave[x + y] * knurlWave[(x - y + 512) & 1023];
          luster = clamp01(0.68 + 0.18 * latheLine + 0.14 * knurl - (patina > 0.72 ? 0.16 : 0));
          cr = (182 + luster * 56) | 0;
          cg = (192 + luster * 52) | 0;
          cb = (202 + luster * 48) | 0;
          hVal = 0.45 + latheLine * 0.14 + knurl * 0.28;
          rVal = 0.14 + (1.0 - luster) * 0.20;
          mVal = 0.92 + luster * 0.06;
        }

        var cRgh = (rVal * 255) | 0;
        var cMet = (mVal * 255) | 0;
        if (IS_LE) {
          i32C[idx] = ALPHA24 | (cb << 16) | (cg << 8) | cr;
          i32R[idx] = ALPHA24 | (cRgh << 16) | (cRgh << 8) | cRgh;
          i32M[idx] = ALPHA24 | (cMet << 16) | (cMet << 8) | cMet;
        } else {
          i32C[idx] = packRGBA(cr, cg, cb);
          i32R[idx] = packGray(cRgh);
          i32M[idx] = packGray(cMet);
        }
        heightField[idx] = hVal;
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
    var imgC = getScratchImg(ctxC, W, H, 1);
    var imgR = getScratchImg(ctxR, W, H, 2);
    var i32C = new Int32Array(imgC.data.buffer);
    var i32R = new Int32Array(imgR.data.buffer);
    var heightField = SCRATCH_HEIGHT;

    for (var i = 0; i < W * H; i++) {
      var n = stipple[i];
      i32C[i] = packRGBA(20 + n * 9, 21 + n * 9, 24 + n * 10);
      heightField[i] = 0.5 + n * 0.25;
      i32R[i] = packGray((0.84 + (1.0 - n) * 0.10) * 255);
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
    ensureWoodSharedTiles();
    var isAmber = variant === 'amber';
    var offX = isAmber ? 113 : 29;
    var offY = isAmber ? 71 : 17;
    var flowTile = SHARED_FBM_256;
    var bubTile = SHARED_PORE_512;

    var cCol = createBufferCanvas(W, H);
    var cRough = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgC = getScratchImg(ctxC, W, H, 1);
    var imgR = getScratchImg(ctxR, W, H, 2);
    var i32C = new Int32Array(imgC.data.buffer);
    var i32R = new Int32Array(imgR.data.buffer);
    var heightField = SCRATCH_HEIGHT;

    var inv = 1 / W;
    for (var y = 0; y < H; y++) {
      var v = y * inv;
      var row = y * W;
      var fRow = (((y >> 1) + offY) & 255) << 8;
      var bRow = ((y + offY) & 511) << 9;
      for (var x = 0; x < W; x++) {
        var u = x * inv;
        var flow = flowTile[fRow | (((x >> 1) + offX) & 255)];
        var s1 = fastSin01(u * 3.0 + v * 2.0 + flow * 2.4);
        var ribbonWhite = s1 * s1 * s1 * s1;
        var s2 = fastSin01(u * 2.0 - v * 3.0 + flow * 1.9 + 0.25);
        var ribbonCyan = s2 * s2 * s2;
        var microBubble = bubTile[bRow | ((x + offX) & 511)] > 0.91 ? 0.30 : 0.0;

        var idx = row + x;
        var cr, cg, cb;
        if (isAmber) {
          cr = (192 + ribbonWhite * 62 + microBubble * 40) | 0;
          cg = (106 + ribbonWhite * 115 + ribbonCyan * 42) | 0;
          cb = (18 + ribbonWhite * 95 + ribbonCyan * 28) | 0;
        } else {
          cr = (18 + ribbonCyan * 24 + ribbonWhite * 212 + microBubble * 90) | 0;
          cg = (82 + ribbonCyan * 84 + ribbonWhite * 158 + microBubble * 80) | 0;
          cb = (178 + ribbonCyan * 56 + ribbonWhite * 74 + microBubble * 50) | 0;
        }
        if (cr > 255) cr = 255;
        if (cg > 255) cg = 255;
        if (cb > 255) cb = 255;
        var cRgh = ((0.08 + (1.0 - ribbonWhite) * 0.08 + microBubble * 0.10) * 255) | 0;

        if (IS_LE) {
          i32C[idx] = ALPHA24 | (cb << 16) | (cg << 8) | cr;
          i32R[idx] = ALPHA24 | (cRgh << 16) | (cRgh << 8) | cRgh;
        } else {
          i32C[idx] = packRGBA(cr, cg, cb);
          i32R[idx] = packGray(cRgh);
        }
        heightField[idx] = 0.50 + microBubble * 0.25 + ribbonWhite * 0.12;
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
   * 8. 工房床・古材板張りフローリング（512×512, repeat 5×4）
   */
  function generateWorkshopFloorTextures(THREE, aniso) {
    var W = 512, H = 512;
    ensureWoodSharedTiles();
    var grainTile = SHARED_FBM_256;
    var cCol = createBufferCanvas(W, H);
    var cRough = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgC = getScratchImg(ctxC, W, H, 1);
    var imgR = getScratchImg(ctxR, W, H, 2);
    var i32C = new Int32Array(imgC.data.buffer);
    var i32R = new Int32Array(imgR.data.buffer);
    var heightField = SCRATCH_HEIGHT;

    var planks = 6;
    var pTones = new Float32Array(planks);
    for (var p = 0; p < planks; p++) pTones[p] = 0.78 + 0.28 * hash2D(p, 5, 89);

    var inv = 1 / W;
    for (var y = 0; y < H; y++) {
      var v = y * inv;
      var row = y * W;
      var gRow = (((y >> 1) + 41) & 255) << 8;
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
        var cr = (24 + shade * 38) | 0;
        var cg = (17 + shade * 27) | 0;
        var cb = (13 + shade * 20) | 0;
        var cRgh = ((0.74 + (1.0 - g) * 0.12 + groove * 0.10) * 255) | 0;
        if (IS_LE) {
          i32C[idx] = ALPHA24 | (cb << 16) | (cg << 8) | cr;
          i32R[idx] = ALPHA24 | (cRgh << 16) | (cRgh << 8) | cRgh;
        } else {
          i32C[idx] = packRGBA(cr, cg, cb);
          i32R[idx] = packGray(cRgh);
        }
        heightField[idx] = 0.52 + g * 0.14 - groove * 0.55;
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
   * 9. 工房奥壁・チャコール石灰漆喰コテ跡テクスチャ（512×512, 法線強度 2.2）
   */
  function generateSlatePlasterTextures(THREE, aniso) {
    var W = 512, H = 512;
    ensureWoodSharedTiles();
    var plasterTile = SHARED_FBM_256;
    var gritTile = SHARED_PORE_512;
    var cCol = createBufferCanvas(W, H);
    var cRough = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgC = getScratchImg(ctxC, W, H, 1);
    var imgR = getScratchImg(ctxR, W, H, 2);
    var i32C = new Int32Array(imgC.data.buffer);
    var i32R = new Int32Array(imgR.data.buffer);
    var heightField = SCRATCH_HEIGHT;

    var inv = 1 / W;
    for (var y = 0; y < H; y++) {
      var v = y * inv;
      var row = y * W;
      var pRow = (((y >> 1) + 163) & 255) << 8;
      var gRow = ((y + 79) & 511) << 9;
      var sootWaveY = 0.90 + 0.10 * fastSin01(v * 1.0 + 0.2);
      for (var x = 0; x < W; x++) {
        var u = x * inv;
        var trowel = plasterTile[pRow | (((x >> 1) + 121) & 255)];
        var grit = gritTile[gRow | ((x + 57) & 511)];
        var arcSweep = fastSin01(u * 3.0 + trowel * 1.35) * fastSin01(v * 3.0 - trowel * 1.15);
        var lum = (0.78 + trowel * 0.24 + arcSweep * 0.08 + (grit - 0.5) * 0.07) * sootWaveY;
        var idx = row + x;
        var cr = (40 * lum) | 0;
        var cg = (46 * lum) | 0;
        var cb = (58 * lum) | 0;
        var cRgh = ((0.80 + (1.0 - trowel) * 0.13) * 255) | 0;
        if (IS_LE) {
          i32C[idx] = ALPHA24 | (cb << 16) | (cg << 8) | cr;
          i32R[idx] = ALPHA24 | (cRgh << 16) | (cRgh << 8) | cRgh;
        } else {
          i32C[idx] = packRGBA(cr, cg, cb);
          i32R[idx] = packGray(cRgh);
        }
        heightField[idx] = 0.48 + trowel * 0.26 + arcSweep * 0.14 + grit * 0.08;
      }
    }
    ctxC.putImageData(imgC, 0, 0);
    ctxR.putImageData(imgR, 0, 0);
    return {
      map: makeCanvasTex(cCol, THREE, true, 4, 2, aniso, false),
      normalMap: buildNormalMapFromHeight(heightField, W, H, 2.2, THREE, 4, 2, aniso, false),
      roughnessMap: makeCanvasTex(cRough, THREE, false, 4, 2, aniso, false)
    };
  }

  /**
   * 10. サドルレザーシボ革テクスチャ（256×256）
   */
  function generateSaddleLeatherTextures(THREE, aniso) {
    var W = 256, H = 256;
    var pebble = buildUpsampledFbmTile(256, 256, 64, 64, 16, 16, 2, 1423);
    var cCol = createBufferCanvas(W, H);
    var cRough = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgC = getScratchImg(ctxC, W, H, 1);
    var imgR = getScratchImg(ctxR, W, H, 2);
    var i32C = new Int32Array(imgC.data.buffer);
    var i32R = new Int32Array(imgR.data.buffer);
    var heightField = SCRATCH_HEIGHT;

    for (var i = 0; i < W * H; i++) {
      var p = pebble[i];
      i32C[i] = packRGBA(48 + p * 34, 27 + p * 21, 16 + p * 14);
      heightField[i] = 0.45 + p * 0.30;
      i32R[i] = packGray((0.50 + (1.0 - p) * 0.22) * 255);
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
   * 11. 職人ウエス用の亜麻色リネン平織り布テクスチャ（256×256）
   */
  function generateLinenClothTextures(THREE, aniso) {
    var W = 256, H = 256;
    ensureWoodSharedTiles();
    var stain = SHARED_FBM_256;
    var cCol = createBufferCanvas(W, H);
    var cRough = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgC = getScratchImg(ctxC, W, H, 1);
    var imgR = getScratchImg(ctxR, W, H, 2);
    var i32C = new Int32Array(imgC.data.buffer);
    var i32R = new Int32Array(imgR.data.buffer);
    var heightField = SCRATCH_HEIGHT;

    for (var y = 0; y < H; y++) {
      var row = y * W;
      var sRow = ((y + 97) & 255) << 8;
      var wy = (y & 3) < 2 ? 0.85 : 0.45;
      for (var x = 0; x < W; x++) {
        var wx = (x & 3) < 2 ? 0.85 : 0.45;
        var plainWeave = ((x >> 1) ^ (y >> 1)) & 1 ? wx : wy;
        var m = stain[sRow | ((x + 43) & 255)];
        var oilDab = m < 0.34 ? (0.34 - m) * 0.55 : 0.0;
        var f = (0.78 + 0.22 * plainWeave) * (1.0 - oilDab);
        var idx = row + x;
        i32C[idx] = packRGBA(146 * f, 132 * f, 108 * f);
        heightField[idx] = 0.45 + plainWeave * 0.32 + m * 0.12;
        i32R[idx] = packGray((0.86 + (1.0 - plainWeave) * 0.08) * 255);
      }
    }
    ctxC.putImageData(imgC, 0, 0);
    ctxR.putImageData(imgR, 0, 0);
    return {
      map: makeCanvasTex(cCol, THREE, true, 3, 2, aniso, false),
      normalMap: buildNormalMapFromHeight(heightField, W, H, 1.8, THREE, 3, 2, aniso, false),
      roughnessMap: makeCanvasTex(cRough, THREE, false, 3, 2, aniso, false)
    };
  }

  /**
   * 12. ポケット井戸深部・暗転縦グラデーション（#181a20 → #020305）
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
   * 13. 面取りカバーガラスベゼル用テクスチャ（512×512）
   */
  function generateCoverGlassTextures(THREE, aniso) {
    var W = 512, H = 512;
    var cCol = createBufferCanvas(W, H);
    var cRough = createBufferCanvas(W, H);
    var cAlpha = createBufferCanvas(W, H);
    var ctxC = cCol.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var ctxA = cAlpha.getContext('2d');
    var imgC = getScratchImg(ctxC, W, H, 1);
    var imgR = getScratchImg(ctxR, W, H, 2);
    var imgA = getScratchImg(ctxA, W, H, 3);
    var i32C = new Int32Array(imgC.data.buffer);
    var i32R = new Int32Array(imgR.data.buffer);
    var i32A = new Int32Array(imgA.data.buffer);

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
        var cr = (205 + streak * 45) | 0;
        var cg = (228 + streak * 25) | 0;
        var cb = (242 + streak * 13) | 0;
        var cRgh = ((0.04 + (1.0 - streak) * 0.06) * 255) | 0;
        var cAlp = ((0.09 + streak * 0.14 + bezelGlow * 0.36) * 255) | 0;
        if (cAlp > 255) cAlp = 255;
        if (IS_LE) {
          i32C[idx] = ALPHA24 | (cb << 16) | (cg << 8) | cr;
          i32R[idx] = ALPHA24 | (cRgh << 16) | (cRgh << 8) | cRgh;
          i32A[idx] = ALPHA24 | (cAlp << 16) | (cAlp << 8) | cAlp;
        } else {
          i32C[idx] = packRGBA(cr, cg, cb);
          i32R[idx] = packGray(cRgh);
          i32A[idx] = packGray(cAlp);
        }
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
   * 14. 2段濃度カーブ接地接触影（512×512）＋ 吹きガラス玉コバルト集光コースティクス影（256×256）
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
   * 15. 工房窓外の宵空ドーム（512×1024）＆ IBL用3×3格子桟入り冷光窓パネル（256×256）
   */
  function generateEveningSkyTexture(THREE) {
    var W = 512, H = 1024;
    var c = createBufferCanvas(W, H);
    var ctx = c.getContext('2d');

    var grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0.00, '#070d1c');
    grad.addColorStop(0.30, '#0b152b');
    grad.addColorStop(0.45, '#192c52');
    grad.addColorStop(0.53, '#4c2e22');
    grad.addColorStop(0.61, '#1d161d');
    grad.addColorStop(1.00, '#070a11');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    var glow = ctx.createRadialGradient(W * 0.45, H * 0.51, 8, W * 0.45, H * 0.51, W * 0.38);
    glow.addColorStop(0.0, 'rgba(232, 146, 80, 0.38)');
    glow.addColorStop(0.55, 'rgba(112, 70, 58, 0.16)');
    glow.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    var PW = 256, PH = 256;
    var cWin = createBufferCanvas(PW, PH);
    var ctxW = cWin.getContext('2d');
    var wGrad = ctxW.createLinearGradient(0, 0, 0, PH);
    wGrad.addColorStop(0.0, '#6a96f0');
    wGrad.addColorStop(0.72, '#8cb8ff');
    wGrad.addColorStop(1.0, '#bf9f86');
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
      linen: generateLinenClothTextures(THREE, maxAniso),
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
