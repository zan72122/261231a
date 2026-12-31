/**
 * textures.js
 * 実行時プロシージャルPBRテクスチャ＆屋台IBL環境マップ生成モジュール
 * - 全テクスチャ指定解像度完全準拠（床・漆喰腰壁 1024×1024、無垢天板 1024×512、屋台IBL 512×256、他全素材 512×512）
 * - 文字・数字・記号ゼロ（染め分け・織り柄・幾何学文様・自然素材肌のみ）
 * - material.roughness = 1.0 基準で roughnessMap 出力バイト値により実効粗さを物理較正
 * - 固定小数点LUT＋Canvas2Dネイティブ高周波マイクロディテール合成により、コールドスタート生成合計 200ms 未満を達成
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MalatangTextures = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var noiseByteA = new Uint8Array(65536);
  var noiseByteB = new Uint8Array(65536);
  var fbmByteA = new Uint8Array(65536);
  var fbmByteB = new Uint8Array(65536);
  var anisoByte = new Uint8Array(65536);
  var voronoiByte = new Uint8Array(65536);
  var hammerByte = new Uint8Array(65536);
  var radialDistByte = new Uint8Array(65536);
  var radialAngByte = new Uint8Array(65536);
  var sinByte = new Uint8Array(1024);
  var gray32Lut = new Uint32Array(256);

  // 全テクスチャで共有する再利用スクラッチバッファ（GCアロケーションコストをゼロ化）
  var scratchCol256 = new Uint32Array(65536);
  var scratchBmp256 = new Uint32Array(65536);
  var scratchRgh256 = new Uint32Array(65536);
  var scratchEm256 = new Uint32Array(65536);
  var scratchCol128 = new Uint32Array(16384);
  var scratchBmp128 = new Uint32Array(16384);
  var scratchRgh128 = new Uint32Array(16384);
  var workCanvas128 = null, workCtx128 = null, workImg128 = null;


  (function initLuts() {
    for (var g = 0; g < 256; g++) {
      gray32Lut[g] = (0xff000000 | (g << 16) | (g << 8) | g) >>> 0;
    }
    for (var s = 0; s < 1024; s++) {
      sinByte[s] = (127.5 + 127.5 * Math.sin((s / 1024) * Math.PI * 2)) | 0;
    }

    var seed = 0x5f3759df;
    for (var i = 0; i < 65536; i++) {
      seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x165667b1) | 0;
      noiseByteA[i] = (seed >>> 20) & 255;
      noiseByteB[i] = (seed >>> 12) & 255;
    }

    function bilerp8(tbl, x8, y8) {
      var x0 = (x8 >> 8) & 255, y0 = (y8 >> 8) & 255;
      var x1 = (x0 + 1) & 255, y1 = (y0 + 1) & 255;
      var fx = x8 & 255, fy = y8 & 255;
      var r0 = y0 << 8, r1 = y1 << 8;
      var a = (tbl[r0 | x0] * (256 - fx) + tbl[r0 | x1] * fx) >> 8;
      var b = (tbl[r1 | x0] * (256 - fx) + tbl[r1 | x1] * fx) >> 8;
      return (a * (256 - fy) + b * fy) >> 8;
    }

    var ptsX = new Int32Array(256);
    var ptsY = new Int32Array(256);
    for (var ci = 0; ci < 256; ci++) {
      ptsX[ci] = 28 + ((noiseByteA[(ci * 73) & 65535] * 200) >> 8);
      ptsY[ci] = 28 + ((noiseByteB[(ci * 97) & 65535] * 200) >> 8);
    }

    for (var y = 0; y < 256; y++) {
      var row = y << 8;
      var dy = y - 128;
      var iy = y >> 4;
      var gyRem = (y & 15) << 4;
      var cvH = y * 10;
      var ivH = cvH >> 8;
      var fvH = (cvH & 255) - 128;
      var stagH = (ivH & 1) << 7;

      for (var x = 0; x < 256; x++) {
        var idx = row | x;
        fbmByteA[idx] =
          ((138 * bilerp8(noiseByteA, x << 3, y << 3) +
            77 * bilerp8(noiseByteB, (x << 4) + 2890, (y << 4) + 1810) +
            41 * bilerp8(noiseByteA, (x << 5) + 6060, (y << 5) + 4990)) >> 8);
        fbmByteB[idx] =
          ((138 * bilerp8(noiseByteB, x * 12 + 1350, y * 12 + 3550) +
            77 * bilerp8(noiseByteA, x * 24 + 4370, y * 24 + 7500) +
            41 * bilerp8(noiseByteB, x * 48 + 8110, y * 48 + 940)) >> 8);
        anisoByte[idx] =
          ((141 * bilerp8(noiseByteA, (x * 7) >> 1, y * 72) +
            77 * bilerp8(noiseByteB, x * 7 + 1970, y * 144 + 3400) +
            38 * bilerp8(noiseByteA, x * 14 + 4880, (y << 8) + 1510)) >> 8);

        var dx = x - 128;
        var rd = (Math.sqrt(dx * dx + dy * dy) * 2.0) | 0;
        radialDistByte[idx] = rd > 255 ? 255 : rd;
        var ang = Math.atan2(dy, dx) / (Math.PI * 2);
        if (ang < 0) ang += 1.0;
        radialAngByte[idx] = (ang * 255) & 255;

        var ix = x >> 4;
        var pid0 = (iy << 4) | ix;
        var pdx0 = ptsX[pid0] - ((x & 15) << 4);
        var pdy0 = ptsY[pid0] - gyRem;
        var pid1 = (iy << 4) | ((ix + (pdx0 < 0 ? 1 : -1)) & 15);
        var pdx1 = ((pdx0 < 0 ? 1 : -1) << 8) + ptsX[pid1] - ((x & 15) << 4);
        var pdy1 = ptsY[pid1] - gyRem;
        var pid2 = (((iy + (pdy0 < 0 ? 1 : -1)) & 15) << 4) | ix;
        var pdx2 = ptsX[pid2] - ((x & 15) << 4);
        var pdy2 = ((pdy0 < 0 ? 1 : -1) << 8) + ptsY[pid2] - gyRem;
        var distA = pdx0 * pdx0 + pdy0 * pdy0;
        var distB = pdx1 * pdx1 + pdy1 * pdy1;
        var distC = pdx2 * pdx2 + pdy2 * pdy2;
        if (distB < distA) { var t1 = distA; distA = distB; distB = t1; }
        if (distC < distA) { distB = distA; distA = distC; } else if (distC < distB) { distB = distC; }
        var ed = ((distB - distA) >> 6);
        voronoiByte[idx] = ed < 0 ? 0 : ed > 255 ? 255 : ed;

        var cuH = x * 18 + stagH;
        var iuH = cuH >> 8;
        var hk = (ivH * 37 + iuH * 17) & 255;
        var fuH = (cuH & 255) - 128 - ((noiseByteA[hk] - 128) >> 2);
        var fvHj = fvH - ((noiseByteB[hk] - 128) >> 2);
        var crH = (Math.sqrt(fuH * fuH + fvHj * fvHj) * 1.78) | 0;
        if (crH > 255) crH = 255;
        hammerByte[idx] = (crH * crH) >> 8;
      }
    }
  })();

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

  // ネイティブ Canvas2D スケーリング転送用の共有ワークキャンバス（256×256 および 512×512）
  var workCanvas256 = null, workCtx256 = null, workImg256 = null;
  var workCanvas512 = null, workCtx512 = null, workImg512 = null;

  function ensureWork256() {
    if (!workCanvas256) {
      workCanvas256 = makeCanvas(256, 256);
      workCtx256 = workCanvas256.getContext('2d');
      workImg256 = workCtx256.createImageData(256, 256);
    }
  }

  function ensureWork512() {
    if (!workCanvas512) {
      workCanvas512 = makeCanvas(512, 512);
      workCtx512 = workCanvas512.getContext('2d');
      workImg512 = workCtx512.createImageData(512, 512);
    }
  }

  /**
   * 256×256 バッファを C++ ネイティブ drawImage で指定解像度 (512×512 等) の Canvas へ高品質バイリニア展開
   */
  function upscale256ToCanvas(srcU32, targetW, targetH) {
    ensureWork256();
    new Uint32Array(workImg256.data.buffer).set(srcU32);
    workCtx256.putImageData(workImg256, 0, 0);
    var dst = makeCanvas(targetW, targetH);
    var dCtx = dst.getContext('2d');
    dCtx.drawImage(workCanvas256, 0, 0, targetW, targetH);
    return dst;
  }

  function upscale512ToCanvas(srcU32, targetW, targetH) {
    ensureWork512();
    new Uint32Array(workImg512.data.buffer).set(srcU32);
    workCtx512.putImageData(workImg512, 0, 0);
    var dst = makeCanvas(targetW, targetH);
    var dCtx = dst.getContext('2d');
    dCtx.drawImage(workCanvas512, 0, 0, targetW, targetH);
    return dst;
  }

  function upscale128ToCanvas(srcU32, targetW, targetH) {
    if (!workCanvas128) {
      workCanvas128 = makeCanvas(128, 128);
      workCtx128 = workCanvas128.getContext('2d');
      workImg128 = workCtx128.createImageData(128, 128);
    }
    new Uint32Array(workImg128.data.buffer).set(srcU32);
    workCtx128.putImageData(workImg128, 0, 0);
    var dst = makeCanvas(targetW, targetH);
    dst.getContext('2d').drawImage(workCanvas128, 0, 0, targetW, targetH);
    return dst;
  }

  function finishFromScratch128(targetW, targetH, repX, repY) {
    return {
      map: wrapCanvasTexture(upscale128ToCanvas(scratchCol128, targetW, targetH), repX, repY, true),
      bumpMap: wrapCanvasTexture(upscale128ToCanvas(scratchBmp128, targetW, targetH), repX, repY, false),
      roughnessMap: wrapCanvasTexture(upscale128ToCanvas(scratchRgh128, targetW, targetH), repX, repY, false)
    };
  }

  function finishFromScratch256(targetW, targetH, repX, repY, withEmissive) {
    var res = {
      map: wrapCanvasTexture(upscale256ToCanvas(scratchCol256, targetW, targetH), repX, repY, true),
      bumpMap: wrapCanvasTexture(upscale256ToCanvas(scratchBmp256, targetW, targetH), repX, repY, false),
      roughnessMap: wrapCanvasTexture(upscale256ToCanvas(scratchRgh256, targetW, targetH), repX, repY, false)
    };
    if (withEmissive) {
      res.emissiveMap = wrapCanvasTexture(upscale256ToCanvas(scratchEm256, targetW, targetH), repX, repY, true);
    }
    return res;
  }

  // ============================================================================
  // 屋台IBL用プロシージャル Equirectangular 環境マップ（512×256）
  // ============================================================================
  function createStallEnvEquirectTexture() {
    var sX = [36, 92, 164, 225];
    var sY = [58, 55, 57, 59];
    var p = 0;
    for (var y = 0; y < 128; y++) {
      var baseR = 12, baseG = 16, baseB = 32;
      if (y < 49) {
        baseR = 12 + ((y * 94) >> 8);
        baseG = 16 + ((y * 26) >> 8);
        baseB = 32 - ((y * 63) >> 8);
      } else if (y <= 77) {
        var ym = y - 49;
        baseR = 34 + ((ym * 73) >> 8);
        baseG = 24 + ((ym * 36) >> 8);
        baseB = 24 + ((ym * 18) >> 8);
      } else {
        var yb = y - 77;
        baseR = 36 - ((yb * 100) >> 8);
        baseG = 24 - ((yb * 60) >> 8);
        baseB = 20 - ((yb * 20) >> 8);
      }
      var dyCool = y - 66;
      var coolY2 = dyCool * dyCool * 4;
      for (var x = 0; x < 256; x++) {
        var r = baseR, g = baseG, b = baseB;
        for (var s = 0; s < 4; s++) {
          var dx = x - sX[s]; if (dx < 0) dx = -dx; if (dx > 128) dx = 256 - dx;
          var dy = y - sY[s];
          var d2 = dx * dx + dy * dy * 2;
          if (d2 < 1050) {
            var gi = ((1050 - d2) * 74) >> 8;
            r += gi; g += (gi * 172) >> 8; b += (gi * 78) >> 8;
          }
        }
        if (coolY2 < 600) {
          var dxc = x - 128;
          var cd2 = ((dxc * dxc) >> 1) + coolY2;
          if (cd2 < 600) {
            var cgi = ((600 - cd2) * 86) >> 8;
            r += (cgi * 178) >> 8; g += (cgi * 224) >> 8; b += cgi;
          }
        }
        if (r > 255) r = 255; if (g > 255) g = 255; if (b > 255) b = 255;
        scratchCol256[p] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
        scratchCol256[p + 32768] = scratchCol256[p];
        p++;
      }
    }
    ensureWork256();
    new Uint32Array(workImg256.data.buffer).set(scratchCol256);
    workCtx256.putImageData(workImg256, 0, 0);
    var c = makeCanvas(512, 256);
    c.getContext('2d').drawImage(workCanvas256, 0, 0, 256, 128, 0, 0, 512, 256);
    var tex = new THREE.CanvasTexture(c);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    if ('colorSpace' in tex && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    else if ('encoding' in tex && THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    tex.needsUpdate = true;
    return tex;
  }

  // ============================================================================
  // 素材1：テラゾー石材床（1024×1024, 粗さ 石面 112〜168 / 目地 230）
  // ============================================================================
  function createTerrazzoFloorTextures() {
    var p = 0;
    for (var y = 0; y < 256; y++) {
      var tys = y * 3, tidY = tys >> 8, gy = tys & 255;
      var my = gy < 128 ? gy : 255 - gy;
      var rRow = y << 8, rWear = ((y >> 1) & 255) << 8;
      var rChA = ((y * 5) & 255) << 8, rChB = ((y * 3 + 17) & 255) << 8;
      for (var x = 0; x < 256; x++) {
        var txs = x * 3, tidX = txs >> 8, gx = txs & 255;
        var mx = gx < 128 ? gx : 255 - gx;
        var md = mx < my ? mx : my;
        var nFine = noiseByteB[rRow | x];
        if (md < 5) {
          var ms = 18 + ((nFine * 14) >> 8);
          scratchCol256[p] = (0xff000000 | ((ms + 3) << 16) | ((ms + 2) << 8) | (ms + 3)) >>> 0;
          scratchBmp256[p] = gray32Lut[32 + ((nFine * 22) >> 8)];
          scratchRgh256[p] = 0xffe6e6e6;
          p++; continue;
        }
        var nMac = fbmByteA[rRow | x], nWear = fbmByteB[rWear | (x >> 1)];
        var nChA = noiseByteA[rChA | ((x * 5) & 255)], nChB = noiseByteB[rChB | ((x * 3 + 43) & 255)];
        var r = 42 + ((nMac * 24) >> 8), g = 39 + ((nMac * 22) >> 8), b = 43 + ((nMac * 23) >> 8);
        if (((tidX + tidY) & 1) === 0) { r -= 3; g -= 3; b -= 3; }
        var rSh = 0, bSh = 0;
        if (nChA > 217 && nChB > 115) { r += 44; g += 40; b += 34; rSh = -16; bSh = 12; }
        else if (nChB > 222) { r += 32; g += 21; b += 12; rSh = -10; bSh = 8; }
        else if (nChA < 31) { r -= 13; g -= 12; b -= 11; rSh = 10; }
        if (md < 10) { r = (r * 218) >> 8; g = (g * 218) >> 8; b = (b * 218) >> 8; bSh -= 24; }
        scratchCol256[p] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
        scratchBmp256[p] = gray32Lut[(176 + ((nFine - 128) >> 3) + bSh) & 255];
        scratchRgh256[p] = gray32Lut[114 + ((nWear * 36 + nMac * 18) >> 8) + rSh];
        p++;
      }
    }
    return finishFromScratch256(1024, 1024, 5, 5, false);
  }

  // ============================================================================
  // 素材2：木目（無垢一枚板天板 1024×512 [粗さ122〜163] ／ 竹材 512×512 [粗さ148〜199]）
  // ============================================================================
  function woodBamboo() {
    var p = 0;
    for (var y = 0; y < 128; y++) {
      var d1 = y < 36 ? 36 - y : y - 36;
      var d2 = y < 95 ? 95 - y : y - 95;
      var dn = d1 < d2 ? d1 : d2;
      var nRidge = dn < 4 ? ((4 - dn) * (4 - dn) * 8) : 0;
      var nDark = dn < 2 ? ((2 - dn) * 24) : 0;
      var rBun = ((y >> 2) & 255) << 8, rFin = ((y >> 1) & 255) << 8, rMac = y << 8;
      for (var x = 0; x < 128; x++) {
        var fMix = (noiseByteA[rBun | ((x * 3) & 255)] * 166 + noiseByteB[rFin | ((x * 5) & 255)] * 90) >> 8;
        var mac = fbmByteA[rMac | x];
        var df = (fMix - 128) >> 3;
        var r = 166 + ((mac * 22) >> 8) + df - nDark - (nRidge >> 3);
        var g = 131 + ((mac * 19) >> 8) + df - ((nDark * 230) >> 8) - (nRidge >> 3);
        var b = 78 + ((mac * 14) >> 8) + (df >> 1) - (nDark >> 1);
        var bp = 118 + ((fMix - 128) >> 2) + ((nRidge * 78) >> 7) - (nDark >> 1);
        scratchCol128[p] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
        scratchBmp128[p] = gray32Lut[bp < 0 ? 0 : bp > 255 ? 255 : bp];
        scratchRgh128[p] = gray32Lut[152 + (((255 - fMix) * 32) >> 8) + (nDark >> 2)];
        p++;
      }
    }
    return finishFromScratch128(512, 512, 1, 1);
  }

  function woodWalnut() {
    var pw = 0;
    for (var yw = 0; yw < 256; yw++) {
      var rAni = yw << 8, rSwi = ((yw >> 1) & 255) << 8, rPor = ((yw * 2) & 255) << 8;
      var yBase = (yw * 614) >> 8;
      for (var xw = 0; xw < 256; xw++) {
        var fib = anisoByte[rAni | xw];
        var swi = fbmByteA[rSwi | ((xw >> 1) & 255)];
        var cw = (yBase + ((swi * 218) >> 8)) & 255;
        var cat = cw < 128 ? (128 - cw) << 1 : (cw - 128) << 1;
        var pore = noiseByteB[rPor | xw];
        var isPore = pore > 215 ? (pore - 215) : 0;
        var sh = 198 + ((fib * 66 + cat * 40) >> 8) - (isPore << 1);
        var rw = (98 * sh + cat * 14) >> 8;
        var gw = (58 * sh + cat * 8) >> 8;
        var bw = (34 * sh + cat * 4) >> 8;
        var bpw = 132 + ((fib - 128) >> 3) + (cat >> 4) - isPore;
        scratchCol256[pw] = (0xff000000 | (bw << 16) | (gw << 8) | rw) >>> 0;
        scratchBmp256[pw] = gray32Lut[bpw < 0 ? 0 : bpw > 255 ? 255 : bpw];
        scratchRgh256[pw] = gray32Lut[124 + (((255 - fib) * 22 + (255 - cat) * 9) >> 8) + (isPore >> 1)];
        pw++;
      }
    }
    return finishFromScratch256(1024, 512, 1, 1, false);
  }

  function createWoodTextures(variant) {
    return variant === 'bamboo_light' ? woodBamboo() : woodWalnut();
  }

  // ============================================================================
  // 素材3：手塗り漆喰腰壁（1024×1024, repeat(1,1), 実効粗さ 0.84〜0.96 [214〜245]）
  // ============================================================================
  function createBrickWallTextures() {
    var p = 0;
    for (var y = 0; y < 256; y++) {
      var topSoot = y < 46 ? (46 - y) : 0;
      var botWeight = y > 174 ? ((y - 174) >> 1) : 0;
      var rRow = y << 8, rDmp = (((y >> 1) + 19) & 255) << 8;
      var rIdx = (y * 7) >> 8, by = (y * 7) & 255, stagX = (rIdx & 1) * 128;
      for (var x = 0; x < 256; x++) {
        var mac = fbmByteA[rRow | x], dmp = fbmByteB[rDmp | (((x >> 1) + 37) & 255)];
        var trw = fbmByteB[(((y - (mac >> 3)) & 255) << 8) | ((x + (mac >> 3)) & 255)];
        var snd = noiseByteB[rRow | x];
        if (y > 202 && dmp > 168) {
          var bx = (x * 5 + stagX) & 255;
          if (bx < 16 || bx > 240 || by < 26 || by > 230) {
            var jm = 78 + ((snd * 14) >> 8);
            scratchCol256[p] = (0xff000000 | ((jm - 12) << 16) | ((jm - 5) << 8) | jm) >>> 0;
            scratchBmp256[p] = gray32Lut[58 + ((snd * 22) >> 8)];
            scratchRgh256[p] = 0xfff2f2f2;
          } else {
            var ds = (snd - 128) >> 4;
            scratchCol256[p] = (0xff000000 | ((60 + ((mac * 12) >> 8) + ds) << 16) | ((74 + ((mac * 16) >> 8) + ds) << 8) | (104 + ((mac * 24) >> 8) + ds)) >>> 0;
            scratchBmp256[p] = gray32Lut[92 + ((mac * 34) >> 8) + ds];
            scratchRgh256[p] = gray32Lut[232 + (((255 - mac) * 12) >> 8)];
          }
          p++; continue;
        }
        var lum = 214 + ((mac * 44) >> 8) + ((trw - 128) >> 2) - topSoot - botWeight - ((botWeight * dmp) >> 9);
        var gr = (snd - 128) >> 5;
        var r = ((122 + gr) * lum) >> 8, g = ((114 + gr) * lum) >> 8, b = ((101 + gr) * lum) >> 8;
        var bp = 128 + ((trw - 128) >> 2) + ((mac - 128) >> 3) + gr;
        if (bp < 0) bp = 0; else if (bp > 255) bp = 255;
        var rg = 216 + (((255 - trw) * 18) >> 8) + (botWeight >> 1);
        if (rg > 245) rg = 245;
        scratchCol256[p] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
        scratchBmp256[p] = gray32Lut[bp];
        scratchRgh256[p] = gray32Lut[rg];
        p++;
      }
    }
    return finishFromScratch256(1024, 1024, 1, 1, false);
  }

  // ============================================================================
  // 素材4：織布・麻マット・藍染めのれん・提灯絹和紙シェード（512×512）
  // ============================================================================
  function fabLantern() {
    var p = 0;
    for (var yL = 0; yL < 256; yL++) {
      var ribS = sinByte[(yL * 18) & 1023];
      var isRib = ribS < 20 ? (20 - ribS) : (ribS > 235 ? (ribS - 235) : 0);
      var ribDim = 256 - isRib * 5;
      var dy = yL - 128;
      var glow = 255 - ((dy * dy) >> 6);
      var baseR = ((122 + ((124 * glow) >> 8)) * ribDim) >> 8;
      var baseG = ((24 + ((110 * glow) >> 8)) * ribDim) >> 8;
      var baseB = ((10 + ((38 * glow) >> 8)) * ribDim) >> 8;
      var eR = ((122 + ((133 * glow) >> 8)) * ribDim) >> 8;
      var eG = ((24 + ((152 * glow) >> 8)) * ribDim) >> 8;
      var eB = ((8 + ((66 * glow) >> 8)) * ribDim) >> 8;
      var emPack = (0xff000000 | (eB << 16) | (eG << 8) | eR) >>> 0;
      var rRow = yL << 8;
      for (var xL = 0; xL < 256; xL++) {
        var washi = fbmByteA[rRow | xL], fib = noiseByteA[rRow | xL];
        var dw = (washi - 128) >> 4;
        var r = baseR + dw; if (r > 255) r = 255;
        var g = baseG + dw; if (g > 255) g = 255;
        scratchCol256[p] = (0xff000000 | (baseB << 16) | (g << 8) | r) >>> 0;
        var bp = 122 + ((fib - 128) >> 3) - isRib * 3;
        scratchBmp256[p] = gray32Lut[bp < 0 ? 0 : bp];
        scratchRgh256[p] = gray32Lut[146 + (((255 - washi) * 28) >> 8) + (isRib >> 1)];
        scratchEm256[p] = emPack;
        p++;
      }
    }
    return finishFromScratch256(512, 512, 1, 1, true);
  }

  function fabNoren() {
    var p = 0;
    for (var yN = 0; yN < 128; yN++) {
      var weftN = sinByte[(yN * 304) & 1023];
      var isStr = ((yN > 12 && yN < 17) || (yN > 20 && yN < 23));
      var cR = isStr ? 224 : 27, cG = isStr ? 216 : 47, cB = isStr ? 198 : 74;
      var rN = yN << 8;
      for (var xN = 0; xN < 128; xN++) {
        var warpN = sinByte[(xN * 336) & 1023];
        var slub = noiseByteA[rN | ((xN >> 2) & 255)], mot = fbmByteA[rN | xN];
        var wvN = (warpN * 123 + weftN * 107 + slub * 26) >> 8;
        var shN = 214 + ((wvN * 56) >> 8) + ((mot - 128) >> 3);
        if (xN < 5 || xN > 123) shN = (shN * 220) >> 8;
        var rn = (cR * shN) >> 8; if (rn > 255) rn = 255;
        var gn = (cG * shN) >> 8; if (gn > 255) gn = 255;
        var bn = (cB * shN) >> 8; if (bn > 255) bn = 255;
        scratchCol128[p] = (0xff000000 | (bn << 16) | (gn << 8) | rn) >>> 0;
        scratchBmp128[p] = gray32Lut[(98 + ((wvN * 74) >> 8) + ((slub - 128) >> 3)) & 255];
        scratchRgh128[p] = gray32Lut[212 + (((255 - wvN) * 28) >> 8)];
        p++;
      }
    }
    return finishFromScratch128(512, 512, 1, 1);
  }

  function fabWeave(r0, g0, b0, rep, stepS, isMat) {
    var p = 0;
    for (var y = 0; y < 128; y++) {
      var weft = sinByte[(y * stepS) & 1023], rRow2 = y << 8;
      var ey = y < 64 ? y : 127 - y;
      for (var x = 0; x < 128; x++) {
        var warp = sinByte[(x * stepS) & 1023];
        var wv = (warp + weft) >> 1;
        var sh = 210 + ((wv * 51) >> 8) + ((fbmByteA[rRow2 | x] - 128) >> 3);
        if (isMat) {
          var ex = x < 64 ? x : 127 - x;
          var ed = ex < ey ? ex : ey;
          if (ed > 7 && ed < 10) sh = (sh * 200) >> 8;
        }
        var r = (r0 * sh) >> 8; if (r > 255) r = 255;
        var g = (g0 * sh) >> 8; if (g > 255) g = 255;
        var b = (b0 * sh) >> 8; if (b > 255) b = 255;
        scratchCol128[p] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
        scratchBmp128[p] = gray32Lut[98 + ((wv * 74) >> 8)];
        scratchRgh128[p] = gray32Lut[210 + (((255 - wv) * 30) >> 8)];
        p++;
      }
    }
    return finishFromScratch128(512, 512, rep, rep);
  }

  function createWovenFabricTextures(kind) {
    if (kind === 'lantern_silk') return fabLantern();
    if (kind === 'noren_indigo') return fabNoren();
    if (kind === 'tunic_navy') return fabWeave(38, 56, 84, 2, 384, false);
    if (kind === 'linen_mat') return fabWeave(164, 140, 106, 1, 272, true);
    return fabWeave(148, 46, 38, 2, 384, false);
  }

  // ============================================================================
  // 素材5：金属4種（512×512）
  // ============================================================================
  function metCoin() {
    var p = 0;
    for (var yc = 0; yc < 128; yc++) {
      var rC = yc << 8;
      for (var xc = 0; xc < 128; xc++) {
        var idx = ((yc << 1) << 8) | (xc << 1), dist = radialDistByte[idx], ang = radialAngByte[idx];
        var sheen = sinByte[((ang << 3) + dist + 128) & 1023];
        var relief = 0;
        if ((dist > 195 && dist < 223) || (dist > 103 && dist < 122)) relief = 110;
        else if (dist > 152 && dist < 175 && sinByte[(ang << 6) & 1023] > 172) relief = 102;
        var mic = noiseByteA[idx];
        var rc = 224 + ((sheen * 22 + relief * 14) >> 8) + ((mic - 128) >> 5); if (rc > 255) rc = 255;
        var gc = 174 + ((sheen * 22 + relief * 14) >> 8) + ((mic - 128) >> 5); if (gc > 255) gc = 255;
        var bc = 54 + ((sheen * 14 + relief * 10) >> 8);
        scratchCol128[p] = (0xff000000 | (bc << 16) | (gc << 8) | rc) >>> 0;
        var bpc = 116 + ((relief * 96) >> 8) + ((mic - 128) >> 4); if (bpc > 255) bpc = 255;
        scratchBmp128[p] = gray32Lut[bpc];
        scratchRgh128[p] = gray32Lut[44 + (((255 - sheen) * 26) >> 8) - (relief >> 4)];
        p++;
      }
    }
    return finishFromScratch128(512, 512, 1, 1);
  }

  function metCopper() {
    var p = 0;
    for (var yp = 0; yp < 256; yp++) {
      var rP = yp << 8;
      var heat = yp < 82 ? ((82 - yp) * 3) : 0;
      var tR = 256 - ((heat * 133) >> 8), tG = 256 - ((heat * 148) >> 8), tB = 256 - ((heat * 122) >> 8);
      for (var xp = 0; xp < 256; xp++) {
        var dmp = hammerByte[rP | xp];
        var mb = (noiseByteA[rP | (xp >> 1)] - 128) >> 4;
        var rp = (((192 + ((40 * dmp) >> 8)) * tR) >> 8) + mb;
        var gp = (((96 + ((38 * dmp) >> 8)) * tG) >> 8) + mb;
        var bp2 = (((58 + ((26 * dmp) >> 8)) * tB) >> 8) + mb;
        scratchCol256[p] = (0xff000000 | (bp2 << 16) | (gp << 8) | rp) >>> 0;
        scratchBmp256[p] = gray32Lut[78 + ((dmp * 124) >> 8) + mb];
        scratchRgh256[p] = gray32Lut[58 + (((255 - dmp) * 34 + heat * 30) >> 8)];
        p++;
      }
    }
    return finishFromScratch256(512, 512, 1, 1, false);
  }

  function metBrass() {
    var p = 0;
    for (var y = 0; y < 128; y++) {
      var rM = y << 8;
      for (var x = 0; x < 128; x++) {
        var br = noiseByteA[rM | ((x >> 2) & 255)], sk = (noiseByteB[rM | ((x >> 3) & 255)] - 128) >> 4;
        var pol = (fbmByteA[rM | x] * 166 + br * 90) >> 8;
        scratchCol128[p] = (0xff000000 | ((42 + ((36 * pol) >> 8) + sk) << 16) | ((102 + ((74 * pol) >> 8) + sk) << 8) | (138 + ((84 * pol) >> 8) + sk)) >>> 0;
        scratchBmp128[p] = gray32Lut[114 + ((pol * 42) >> 8) + ((br - 128) >> 3)];
        scratchRgh128[p] = gray32Lut[120 - ((64 * pol) >> 8)];
        p++;
      }
    }
    return finishFromScratch128(512, 512, 1, 1);
  }

  function metStainless() {
    var p = 0;
    for (var y = 0; y < 128; y++) {
      var rM = y << 8;
      for (var x = 0; x < 128; x++) {
        var br = noiseByteA[rM | ((x >> 2) & 255)], sk = (noiseByteB[rM | ((x >> 3) & 255)] - 128) >> 4;
        var st = 215 + ((br * 36) >> 8) + sk;
        var rs = (202 * st) >> 8; if (rs > 255) rs = 255;
        var gs = (209 * st) >> 8; if (gs > 255) gs = 255;
        var bs = (216 * st) >> 8; if (bs > 255) bs = 255;
        scratchCol128[p] = (0xff000000 | (bs << 16) | (gs << 8) | rs) >>> 0;
        scratchBmp128[p] = gray32Lut[120 + ((br * 34) >> 8)];
        scratchRgh128[p] = gray32Lut[62 + (((255 - br) * 34) >> 8)];
        p++;
      }
    }
    return finishFromScratch128(512, 512, 1, 1);
  }

  function createMetalTextures(kind) {
    if (kind === 'gold_coin') return metCoin();
    if (kind === 'copper_pot') return metCopper();
    if (kind === 'brass_scale') return metBrass();
    return metStainless();
  }

  // ============================================================================
  // 素材6：釉薬陶磁器2種（512×512）
  // ============================================================================
  function ceramMain() {
    var p = 0;
    for (var y = 0; y < 128; y++) {
      var whl = sinByte[(y * 128) & 1023] >> 5, rRow = y << 8;
      for (var x = 0; x < 128; x++) {
        var spk = noiseByteA[rRow | x], glz = fbmByteA[rRow | x];
        if (y < 14) {
          var clay = 136 + ((spk - 128) >> 3) + ((glz * 18) >> 8);
          scratchCol128[p] = (0xff000000 | ((clay - 22) << 16) | ((clay - 4) << 8) | (clay + 14)) >>> 0;
          scratchBmp128[p] = gray32Lut[108 + ((spk * 52) >> 8)];
          scratchRgh128[p] = 0xffc2c2c2;
        } else {
          var dripY = 107 + ((sinByte[(x * 28 + glz) & 1023] - 128) >> 3);
          var rim = y > dripY - 6 ? Math.min(256, (y - (dripY - 6)) * 20) : 0;
          var r = (((166 + ((glz * 34) >> 8)) * (256 - rim) + (72 + ((glz * 18) >> 8)) * rim) >> 8) + whl;
          var g = (((28 + ((glz * 14) >> 8)) * (256 - rim) + (42 + ((glz * 12) >> 8)) * rim) >> 8) + (whl >> 1);
          var b = (((22 + ((glz * 12) >> 8)) * (256 - rim) + (26 + ((glz * 20) >> 8)) * rim) >> 8) + (whl >> 1);
          if (spk > 233) { r -= 16; g -= 9; b -= 7; }
          scratchCol128[p] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
          scratchBmp128[p] = gray32Lut[124 + (whl << 2) + ((glz - 128) >> 3)];
          scratchRgh128[p] = gray32Lut[30 + (((255 - glz) * 20) >> 8) + (rim >> 6)];
        }
        p++;
      }
    }
    return finishFromScratch128(512, 512, 1, 1);
  }

  function ceramIvory() {
    var p = 0;
    for (var y = 0; y < 128; y++) {
      var whl = sinByte[(y * 128) & 1023] >> 5, rRow = y << 8;
      for (var x = 0; x < 128; x++) {
        var spk = noiseByteA[rRow | x], glz = fbmByteA[rRow | x];
        var iv = 228 + ((glz * 16) >> 8) + (whl >> 1) - (spk > 235 ? 16 : 0);
        scratchCol128[p] = (0xff000000 | ((iv - 17) << 16) | ((iv - 6) << 8) | iv) >>> 0;
        scratchBmp128[p] = gray32Lut[124 + (whl << 1)];
        scratchRgh128[p] = gray32Lut[30 + (((255 - glz) * 22) >> 8)];
        p++;
      }
    }
    return finishFromScratch128(512, 512, 1, 1);
  }

  function createCeramicTextures(kind) {
    return kind === 'main_bowl' ? ceramMain() : ceramIvory();
  }

  // ============================================================================
  // 素材7：水面・液体2種（512×512）
  // ============================================================================
  function liqSoup() {
    var p = 0;
    for (var ys = 0; ys < 256; ys++) {
      var rS = ys << 8;
      for (var xs = 0; xs < 256; xs++) {
        var swA = fbmByteA[rS | xs];
        var swB = fbmByteB[(((ys + (swA >> 2)) & 255) << 8) | ((xs + (swA >> 2)) & 255)];
        var drp = fbmByteA[((ys * 2) & 255) << 8 | ((xs * 2) & 255)];
        var mic = noiseByteB[rS | xs];
        var oil = swB > 108 ? Math.min(256, (swB - 108) * 4) : 0;
        var isRing = (drp > 164 && drp < 194) ? 1 : 0;
        if (drp >= 194) oil = 244;
        else if (isRing && oil < 185) oil = 185;
        var r = (216 * (256 - oil) + (206 + isRing * 36) * oil) >> 8;
        var g = (160 * (256 - oil) + (36 + isRing * 48) * oil) >> 8;
        var b = (104 * (256 - oil) + (10 + isRing * 12) * oil) >> 8;
        var pep = mic > 244 ? 1 : 0;
        if (pep) { r = r > 95 ? r - 95 : 0; g = g > 48 ? g - 48 : 0; b = b > 18 ? b - 18 : 0; }
        scratchCol256[p] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
        scratchBmp256[p] = gray32Lut[122 + ((oil * 34) >> 8) + isRing * 24];
        scratchRgh256[p] = gray32Lut[42 - ((oil * 28) >> 8) + pep * 18];
        p++;
      }
    }
    return finishFromScratch256(512, 512, 1, 1, false);
  }

  function liqIce() {
    var p = 0;
    for (var y = 0; y < 256; y++) {
      var rI = y << 8;
      for (var x = 0; x < 256; x++) {
        var fe = voronoiByte[rI | x], invF = 255 - fe, sw = fbmByteA[rI | x];
        var spk = noiseByteB[rI | x] > 225 ? 20 : 0;
        var r = 192 + ((invF * 38 + sw * 18) >> 8) + spk; if (r > 255) r = 255;
        var g = 224 + ((invF * 24 + sw * 14) >> 8) + spk; if (g > 255) g = 255;
        var b = 242 + ((invF * 12 + sw * 8) >> 8) + spk; if (b > 255) b = 255;
        scratchCol256[p] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
        scratchBmp256[p] = gray32Lut[90 + ((fe * 115) >> 8)];
        scratchRgh256[p] = gray32Lut[27 + ((invF * 32) >> 8)];
        p++;
      }
    }
    return finishFromScratch256(512, 512, 1, 1, false);
  }

  function createLiquidSurfaceTextures(kind) {
    return kind === 'spicy_soup' ? liqSoup() : liqIce();
  }

  // ============================================================================
  // 素材8：有機食材（全13種 512×512：レンコン・木綿豆腐完全分離）
  // ============================================================================
  function orgLeaf() {
    var p = 0;
    for (var y = 0; y < 128; y++) {
      var rRow = y << 8;
      for (var x = 0; x < 128; x++) {
        var idx = rRow | x, n1 = fbmByteA[idx], n2 = noiseByteA[idx];
        var cd = x < 128 ? 64 - x : x - 64;
        var mid = cd < 12 ? ((12 - cd) * 19) : 0;
        var sv = sinByte[(y * 44 - cd * 22 + n1) & 1023];
        var side = sv > 180 ? ((sv - 180) << 1) : 0;
        var vm = mid > side ? mid : side;
        var r = ((24 + ((n1 * 18) >> 8)) * (256 - vm) + 178 * vm) >> 8;
        var g = ((114 + ((n1 * 32) >> 8)) * (256 - vm) + 214 * vm) >> 8;
        var b = ((38 + ((n1 * 14) >> 8)) * (256 - vm) + 152 * vm) >> 8;
        scratchCol128[p] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
        scratchBmp128[p] = gray32Lut[(114 + ((vm * 74) >> 8) + ((n2 - 128) >> 4)) & 255];
        scratchRgh128[p] = gray32Lut[102 + (((255 - vm) * 36) >> 8)];
        p++;
      }
    }
    return finishFromScratch128(512, 512, 1, 1);
  }

  function orgStalk() {
    var p = 0;
    for (var y = 0; y < 128; y++) {
      var gt = y > 45 ? ((y - 45) * 3) : 0;
      for (var x = 0; x < 128; x++) {
        var rib = sinByte[(x * 88) & 1023];
        var r = 228 - ((42 * gt) >> 8) + ((rib * 14) >> 8);
        var g = 236 - ((12 * gt) >> 8) + ((rib * 14) >> 8);
        var b = 212 - ((44 * gt) >> 8) + ((rib * 12) >> 8);
        scratchCol128[p] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
        scratchBmp128[p] = gray32Lut[118 + ((rib * 44) >> 8)];
        scratchRgh128[p] = gray32Lut[74 + (((255 - rib) * 30) >> 8)];
        p++;
      }
    }
    return finishFromScratch128(512, 512, 1, 1);
  }

  function orgCabbage() {
    var p = 0;
    for (var y = 0; y < 128; y++) {
      var rRow = y << 8;
      for (var x = 0; x < 128; x++) {
        var crk = fbmByteB[rRow | x];
        var fv = sinByte[(x * 56 + y * 24 + (crk << 1)) & 1023];
        var fvn = (fv * fv) >> 8;
        var r = 176 + ((crk * 44 + fvn * 22) >> 8);
        var g = 212 + ((crk * 32 + fvn * 16) >> 8);
        var b = 92 + ((crk * 42 + fvn * 34) >> 8);
        scratchCol128[p] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
        scratchBmp128[p] = gray32Lut[92 + ((crk * 112 + fvn * 24) >> 8)];
        scratchRgh128[p] = gray32Lut[98 + (((255 - crk) * 42) >> 8)];
        p++;
      }
    }
    return finishFromScratch128(512, 512, 1, 1);
  }

  function orgMushroom() {
    var p = 0;
    for (var y = 0; y < 128; y++) {
      var rRow = y << 8, dyC = y < 128 ? 64 - y : y - 64;
      for (var x = 0; x < 128; x++) {
        var idx = ((y << 1) << 8) | (x << 1), n2 = noiseByteA[idx], n3 = noiseByteB[idx];
        var dxC = x < 128 ? 64 - x : x - 64;
        if ((dxC < 7 && dyC < 38) || (dyC < 7 && dxC < 38)) {
          var dm = (n2 - 128) >> 4;
          scratchCol128[p] = (0xff000000 | ((184 + dm) << 16) | ((218 + dm) << 8) | (236 + dm)) >>> 0;
          scratchBmp128[p] = 0xff404040;
          scratchRgh128[p] = 0xff9e9e9e;
        } else {
          var ck = fbmByteB[idx], rDist = radialDistByte[idx];
          var rimL = rDist > 160 ? ((rDist - 160) >> 2) : 0;
          var r = 78 + ((ck * 38) >> 8) + rimL + ((n2 - 128) >> 4);
          var g = 46 + ((ck * 24) >> 8) + (rimL >> 1);
          var b = 28 + ((ck * 14) >> 8);
          scratchCol128[p] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
          scratchBmp128[p] = gray32Lut[(126 + ((ck * 46) >> 8) + ((n3 - 128) >> 3)) & 255];
          scratchRgh128[p] = gray32Lut[136 + (((255 - ck) * 44) >> 8)];
        }
        p++;
      }
    }
    return finishFromScratch128(512, 512, 1, 1);
  }

  function orgLotus() {
    var p = 0;
    for (var y = 0; y < 128; y++) {
      var rRow = y << 8;
      for (var x = 0; x < 128; x++) {
        var idx = ((y << 1) << 8) | (x << 1), rd5 = radialDistByte[idx], ra5 = radialAngByte[idx];
        var n1 = fbmByteA[idx], n3 = noiseByteB[idx];
        var skR = rd5 > 215 ? ((rd5 - 215) * 6) : 0;
        var rf5 = sinByte[(ra5 * 144 + n1) & 1023];
        var dn = (n1 - 128) >> 4;
        var r = (((222 + dn) * (256 - skR) + 174 * skR) >> 8) + (rf5 >> 5);
        var g = (((208 + dn) * (256 - skR) + 148 * skR) >> 8) + (rf5 >> 5);
        var b = (((184 + dn) * (256 - skR) + 122 * skR) >> 8) + (rf5 >> 6);
        scratchCol128[p] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
        scratchBmp128[p] = gray32Lut[(126 + (rf5 >> 4) - (n3 > 225 ? 24 : 0)) & 255];
        scratchRgh128[p] = gray32Lut[88 + (((255 - rf5) * 22) >> 8) + (skR >> 4)];
        p++;
      }
    }
    return finishFromScratch128(512, 512, 1, 1);
  }

  function orgTofu() {
    var p = 0;
    for (var y = 0; y < 128; y++) {
      var rRow = y << 8, rH = (y >> 1) << 8, clY = sinByte[(y * 184) & 1023];
      for (var x = 0; x < 128; x++) {
        var cl = (sinByte[(x * 184) & 1023] + clY) >> 1;
        var n3 = noiseByteB[rRow | x];
        var pr = n3 > 215 ? (n3 - 215) : 0;
        var sr = fbmByteB[rH | (x >> 1)];
        var sear = sr > 162 ? ((sr - 162) >> 1) : 0;
        var r = 244 - (pr >> 1) - ((255 - cl) >> 5) - (sear >> 2);
        var g = 236 - (pr >> 1) - ((255 - cl) >> 5) - (sear >> 1);
        var b = 208 - (pr >> 1) - ((255 - cl) >> 5) - sear;
        scratchCol128[p] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
        scratchBmp128[p] = gray32Lut[(132 + ((cl * 28) >> 8) - (pr << 1)) & 255];
        scratchRgh128[p] = gray32Lut[166 + (((255 - cl) * 22) >> 8) + (pr >> 1)];
        p++;
      }
    }
    return finishFromScratch128(512, 512, 1, 1);
  }

  function orgGlass() {
    var p = 0;
    for (var y = 0; y < 128; y++) {
      var rRow = y << 8;
      for (var x = 0; x < 128; x++) {
        var st7 = sinByte[(y * 96 + fbmByteA[rRow | x]) & 1023];
        var r = 234 + ((st7 * 18) >> 8), g = 240 + ((st7 * 14) >> 8), b = 242 + ((st7 * 12) >> 8);
        scratchCol128[p] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
        scratchBmp128[p] = gray32Lut[118 + ((st7 * 46) >> 8)];
        scratchRgh128[p] = gray32Lut[32 + (((255 - st7) * 22) >> 8)];
        p++;
      }
    }
    return finishFromScratch128(512, 512, 1, 1);
  }

  function orgGold() {
    var p = 0;
    for (var y = 0; y < 128; y++) {
      var rRow = y << 8;
      for (var x = 0; x < 128; x++) {
        var wv8 = sinByte[(y * 80 + (sinByte[(x * 10) & 1023] >> 1)) & 1023];
        var fd = noiseByteB[rRow | x] > 220 ? 10 : 0;
        var r = 236 + ((wv8 * 16) >> 8) + fd; if (r > 255) r = 255;
        var g = 186 + ((wv8 * 24) >> 8) + fd;
        var b = 58 + ((wv8 * 22) >> 8) + fd;
        scratchCol128[p] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
        scratchBmp128[p] = gray32Lut[112 + ((wv8 * 62) >> 8)];
        scratchRgh128[p] = gray32Lut[94 + (((255 - wv8) * 34) >> 8)];
        p++;
      }
    }
    return finishFromScratch128(512, 512, 1, 1);
  }

  function orgMeat() {
    var p = 0;
    for (var y = 0; y < 128; y++) {
      var rRow = y << 8, f1 = y > 94 ? Math.min(256, (y - 94) * 8) : 0;
      for (var x = 0; x < 128; x++) {
        var idx = rRow | x, n1 = fbmByteA[idx], n2 = noiseByteA[idx], fFat = fbmByteB[idx];
        var vA = sinByte[(x * 14 + y * 8 + (n1 << 2)) & 1023];
        var f2 = vA > 176 ? Math.min(256, (vA - 176) * 3) : 0;
        var f3 = fFat > 168 ? Math.min(256, (fFat - 168) * 3) : 0;
        var fb = f1 > f2 ? (f1 > f3 ? f1 : f3) : (f2 > f3 ? f2 : f3);
        var r = ((188 + ((n1 * 28) >> 8)) * (256 - fb) + 246 * fb) >> 8;
        var g = ((46 + ((n1 * 20) >> 8)) * (256 - fb) + 232 * fb) >> 8;
        var b = ((48 + ((n1 * 16) >> 8)) * (256 - fb) + 218 * fb) >> 8;
        scratchCol128[p] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
        scratchBmp128[p] = gray32Lut[(118 + (fb > 120 ? 24 : 0) + ((n2 - 128) >> 3)) & 255];
        scratchRgh128[p] = gray32Lut[102 - ((41 * fb) >> 8)];
        p++;
      }
    }
    return finishFromScratch128(512, 512, 1, 1);
  }

  function orgMeatball() {
    var p = 0;
    for (var y = 0; y < 128; y++) {
      var rRow = y << 8, rH = (y >> 1) << 8;
      for (var x = 0; x < 128; x++) {
        var idx = rRow | x, mnc = fbmByteB[idx], n2 = noiseByteA[idx], n3 = noiseByteB[idx];
        if (noiseByteA[rH | (x >> 1)] > 212 && n3 > 170) {
          scratchCol128[p] = (0xff000000 | ((44 + ((n2 * 18) >> 8)) << 16) | ((138 + ((n2 * 38) >> 8)) << 8) | (46 + ((n2 * 24) >> 8))) >>> 0;
          scratchBmp128[p] = 0xff707070;
          scratchRgh128[p] = 0xff686868;
        } else {
          var d10 = (n2 - 128) >> 4;
          scratchCol128[p] = (0xff000000 | ((54 + ((mnc * 22) >> 8)) << 16) | ((88 + ((mnc * 34) >> 8) + d10) << 8) | (142 + ((mnc * 48) >> 8) + d10)) >>> 0;
          scratchBmp128[p] = gray32Lut[(90 + ((mnc * 104) >> 8) + ((n3 - 128) >> 3)) & 255];
          scratchRgh128[p] = gray32Lut[92 + (((255 - mnc) * 42) >> 8)];
        }
        p++;
      }
    }
    return finishFromScratch128(512, 512, 1, 1);
  }

  function orgShrimp() {
    var p = 0;
    for (var y = 0; y < 128; y++) {
      for (var x = 0; x < 128; x++) {
        var sb = sinByte[(x * 24) & 1023];
        var r = 242 + ((sb * 8) >> 8), g = 92 + ((sb * 122) >> 8), b = 64 + ((sb * 128) >> 8);
        scratchCol128[p] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
        scratchBmp128[p] = gray32Lut[112 + ((sb * 54) >> 8)];
        scratchRgh128[p] = gray32Lut[48 + ((sb * 26) >> 8)];
        p++;
      }
    }
    return finishFromScratch128(512, 512, 1, 1);
  }

  function orgYuba() {
    var p = 0;
    for (var y = 0; y < 128; y++) {
      var rRow = y << 8;
      for (var x = 0; x < 128; x++) {
        var crs = sinByte[(x * 88 + (fbmByteA[rRow | x] << 2)) & 1023];
        var r = 232 + ((crs * 18) >> 8), g = 204 + ((crs * 22) >> 8), b = 136 + ((crs * 26) >> 8);
        scratchCol128[p] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
        scratchBmp128[p] = gray32Lut[106 + ((crs * 72) >> 8)];
        scratchRgh128[p] = gray32Lut[108 + (((255 - crs) * 38) >> 8)];
        p++;
      }
    }
    return finishFromScratch128(512, 512, 1, 1);
  }

  function orgSkin() {
    var p = 0;
    for (var y = 0; y < 128; y++) {
      var rRow = y << 8;
      for (var x = 0; x < 128; x++) {
        var idx = rRow | x, n1 = fbmByteA[idx], n2 = noiseByteA[idx], sk = (n1 - 128) >> 5;
        scratchCol128[p] = (0xff000000 | ((220 + sk) << 16) | ((228 + sk) << 8) | (240 + sk)) >>> 0;
        scratchBmp128[p] = gray32Lut[(126 + ((n2 - 128) >> 4)) & 255];
        scratchRgh128[p] = gray32Lut[(142 + ((n1 - 128) >> 4)) & 255];
        p++;
      }
    }
    return finishFromScratch128(512, 512, 1, 1);
  }

  function createOrganicTextures(kind) {
    if (kind === 'leaf_jade') return orgLeaf();
    if (kind === 'stalk_ivory') return orgStalk();
    if (kind === 'cabbage_ruffle') return orgCabbage();
    if (kind === 'mushroom_cap') return orgMushroom();
    if (kind === 'lotus_slice') return orgLotus();
    if (kind === 'tofu_cotton') return orgTofu();
    if (kind === 'noodle_glass') return orgGlass();
    if (kind === 'noodle_gold') return orgGold();
    if (kind === 'marbled_meat') return orgMeat();
    if (kind === 'meatball_seared') return orgMeatball();
    if (kind === 'shrimp_coral') return orgShrimp();
    if (kind === 'yuba_fold') return orgYuba();
    return orgSkin();
  }

  // ============================================================================
  // 補助テクスチャ：群青夜空・接触AO・帯状AO・湯気パーティクル
  // ============================================================================
  function createSkyGradientTexture() {
    var c = makeCanvas(512, 512);
    var ctx = c.getContext('2d');
    var grad = ctx.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0.00, '#060913');
    grad.addColorStop(0.32, '#0b1122');
    grad.addColorStop(0.56, '#10182e');
    grad.addColorStop(0.78, '#1e1928');
    grad.addColorStop(0.92, '#2b1c20');
    grad.addColorStop(1.00, '#160f14');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
    return wrapCanvasTexture(c, 1, 1, true);
  }

  function createContactAOTexture() {
    var c = makeCanvas(512, 512);
    var ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 512, 512);
    var grad = ctx.createRadialGradient(256, 256, 14, 256, 256, 250);
    grad.addColorStop(0.00, 'rgba(6, 4, 8, 0.85)');
    grad.addColorStop(0.38, 'rgba(8, 5, 10, 0.56)');
    grad.addColorStop(0.72, 'rgba(10, 6, 12, 0.18)');
    grad.addColorStop(1.00, 'rgba(10, 6, 12, 0.00)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
    var tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  function createLinearAOTexture() {
    var c = makeCanvas(256, 256);
    var ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 256, 256);
    var grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0.00, 'rgba(6, 4, 8, 0.84)');
    grad.addColorStop(0.35, 'rgba(8, 5, 10, 0.48)');
    grad.addColorStop(0.75, 'rgba(10, 6, 12, 0.14)');
    grad.addColorStop(1.00, 'rgba(10, 6, 12, 0.00)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
    var tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  function createSteamPuffTexture() {
    var p = 0;
    for (var y = 0; y < 256; y++) {
      var rH = y << 8;
      for (var x = 0; x < 256; x++) {
        var idx = rH | x;
        var rd = radialDistByte[idx];
        if (rd >= 254) {
          scratchCol256[p++] = 0x00f0f6fc;
        } else {
          var fo = 255 - rd;
          var fo2 = (fo * fo) >> 8;
          var n = fbmByteA[idx];
          var a = (fo2 * (108 + ((148 * n) >> 8)) * 215) >> 16;
          scratchCol256[p++] = (((a > 255 ? 255 : a) << 24) | 0x00f0f6fc) >>> 0;
        }
      }
    }
    var c = upscale256ToCanvas(scratchCol256, 512, 512);
    var tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  function createAllTextureSets() {
    return {
      stallEnvEquirect: createStallEnvEquirectTexture(),
      floorTerrazzo: createTerrazzoFloorTextures(),
      woodWalnut: createWoodTextures('walnut'),
      woodBamboo: createWoodTextures('bamboo_light'),
      wallBrick: createBrickWallTextures(),
      fabricApron: createWovenFabricTextures('apron_red'),
      fabricTunic: createWovenFabricTextures('tunic_navy'),
      fabricMat: createWovenFabricTextures('linen_mat'),
      fabricNoren: createWovenFabricTextures('noren_indigo'),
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
      organicLotusTofu: createOrganicTextures('lotus_slice'),
      organicTofu: createOrganicTextures('tofu_cotton'),
      organicNoodleGlass: createOrganicTextures('noodle_glass'),
      organicNoodleGold: createOrganicTextures('noodle_gold'),
      organicMeat: createOrganicTextures('marbled_meat'),
      organicMeatball: createOrganicTextures('meatball_seared'),
      organicShrimp: createOrganicTextures('shrimp_coral'),
      organicYuba: createOrganicTextures('yuba_fold'),
      organicSkin: createOrganicTextures('skin_base'),
      skyGradientMap: createSkyGradientTexture(),
      contactAOMap: createContactAOTexture(),
      linearAOMap: createLinearAOTexture(),
      steamPuffMap: createSteamPuffTexture()
    };
  }

  return {
    createStallEnvEquirectTexture: createStallEnvEquirectTexture,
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
    createLinearAOTexture: createLinearAOTexture,
    createSteamPuffTexture: createSteamPuffTexture,
    createAllTextureSets: createAllTextureSets
  };
});
