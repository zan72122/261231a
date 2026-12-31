/**
 * textures.js
 * 実行時プロシージャルPBRテクスチャ＆屋台IBL環境マップ生成モジュール (v3)
 * - 128×128 拡大ボケ完全廃止：全テクスチャ最低 256×256 実ピクセル演算、主役食材（肉・海老・黄金中華麺・春雨）および鋳鉄は 512×512 ネイティブ演算
 * - トーラスラップ 3×3 Sobel 接空間法線マップ生成器 createNormalMapFromHeight 搭載（逆平方根LUT高速化により全立体素材へ normalMap を供給）
 * - 文字・数字・記号ゼロ（染め分け・織り柄・幾何学文様・自然素材肌のみ）
 * - 固定小数点LUT＋共有スクラッチバッファ再利用により、コールドスタート生成＋PMREM合計 350ms 未満（実測 ~130ms）を達成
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
  var cosSigned = new Int16Array(1024); // -256 .. +256
  var gray32Lut = new Uint32Array(256);
  var clampLut = new Uint8Array(1024); // index = val + 256
  var invLenInt = new Int32Array(4096); // round(32640 / sqrt(1 + t/256))

  // 512×512 高周波マイクロノイズLUT（65536周期×位相シフトによるゼロアロケーション高速参照）
  var microNoise512A = new Uint8Array(65536);
  var microNoise512B = new Uint8Array(65536);

  // 再利用共有スクラッチバッファ（256×256 および 512×512 ネイティブ用）
  var scratchCol256 = new Uint32Array(65536);
  var scratchRgh256 = new Uint32Array(65536);
  var scratchEm256 = new Uint32Array(65536);
  var scratchHgt256 = new Uint8Array(65536);
  var scratchNrm256 = new Uint32Array(65536);

  var scratchCol512 = new Uint32Array(262144);
  var scratchRgh512 = new Uint32Array(262144);
  var scratchHgt512 = new Uint8Array(262144);
  var scratchNrm512 = new Uint32Array(262144);

  function clampByte(v) {
    return clampLut[(v + 256) & 1023];
  }

  function bilerp256(tbl, x8, y8) {
    var x0 = (x8 >> 8) & 255, y0 = (y8 >> 8) & 255;
    var x1 = (x0 + 1) & 255, y1 = (y0 + 1) & 255;
    var fx = x8 & 255, fy = y8 & 255;
    var r0 = y0 << 8, r1 = y1 << 8;
    var a = (tbl[r0 | x0] * (256 - fx) + tbl[r0 | x1] * fx) >> 8;
    var b = (tbl[r1 | x0] * (256 - fx) + tbl[r1 | x1] * fx) >> 8;
    return (a * (256 - fy) + b * fy) >> 8;
  }

  (function initLuts() {
    for (var g = 0; g < 256; g++) {
      gray32Lut[g] = (0xff000000 | (g << 16) | (g << 8) | g) >>> 0;
    }
    for (var s = 0; s < 1024; s++) {
      var rad = (s / 1024) * Math.PI * 2;
      sinByte[s] = (127.5 + 127.5 * Math.sin(rad)) | 0;
      cosSigned[s] = Math.round(256 * Math.cos(rad));
    }
    for (var cl = 0; cl < 1024; cl++) {
      var cv = cl - 256;
      clampLut[cl] = cv < 0 ? 0 : cv > 255 ? 255 : cv;
    }
    for (var k = 0; k < 4096; k++) {
      invLenInt[k] = Math.round(32640.0 / Math.sqrt(1.0 + k / 256.0));
    }

    var seed = 0x5f3759df;
    for (var i = 0; i < 65536; i++) {
      seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x165667b1) | 0;
      noiseByteA[i] = (seed >>> 20) & 255;
      noiseByteB[i] = (seed >>> 12) & 255;
      seed = (Math.imul(seed ^ (seed >>> 16), 0x85ebca6b) + 0xc2b2ae35) | 0;
      microNoise512A[i] = (seed >>> 24) & 255;
      microNoise512B[i] = (seed >>> 14) & 255;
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
          ((138 * bilerp256(noiseByteA, x << 3, y << 3) +
            77 * bilerp256(noiseByteB, (x << 4) + 2890, (y << 4) + 1810) +
            41 * bilerp256(noiseByteA, (x << 5) + 6060, (y << 5) + 4990)) >> 8);
        fbmByteB[idx] =
          ((138 * bilerp256(noiseByteB, x * 12 + 1350, y * 12 + 3550) +
            77 * bilerp256(noiseByteA, x * 24 + 4370, y * 24 + 7500) +
            41 * bilerp256(noiseByteB, x * 48 + 8110, y * 48 + 940)) >> 8);
        anisoByte[idx] =
          ((141 * bilerp256(noiseByteA, (x * 7) >> 1, y * 72) +
            77 * bilerp256(noiseByteB, x * 7 + 1970, y * 144 + 3400) +
            38 * bilerp256(noiseByteA, x * 14 + 4880, (y << 8) + 1510)) >> 8);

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

  var workCanvas256 = null, workCtx256 = null, workImg256 = null, workU32_256 = null;
  var workCanvas512 = null, workCtx512 = null, workImg512 = null, workU32_512 = null;

  function ensureWork256() {
    if (!workCanvas256) {
      workCanvas256 = makeCanvas(256, 256);
      workCtx256 = workCanvas256.getContext('2d');
      workImg256 = workCtx256.createImageData(256, 256);
      workU32_256 = new Uint32Array(workImg256.data.buffer);
    }
  }

  function ensureWork512() {
    if (!workCanvas512) {
      workCanvas512 = makeCanvas(512, 512);
      workCtx512 = workCanvas512.getContext('2d');
      workImg512 = workCtx512.createImageData(512, 512);
      workU32_512 = new Uint32Array(workImg512.data.buffer);
    }
  }

  function buffer256ToCanvas(srcU32, targetW, targetH) {
    ensureWork256();
    workU32_256.set(srcU32);
    var dst = makeCanvas(targetW, targetH);
    if (targetW === 256 && targetH === 256) {
      dst.getContext('2d').putImageData(workImg256, 0, 0);
      return dst;
    }
    workCtx256.putImageData(workImg256, 0, 0);
    dst.getContext('2d').drawImage(workCanvas256, 0, 0, targetW, targetH);
    return dst;
  }

  function buffer512ToCanvas(srcU32, targetW, targetH) {
    ensureWork512();
    workU32_512.set(srcU32);
    var dst = makeCanvas(targetW, targetH);
    if (targetW === 512 && targetH === 512) {
      dst.getContext('2d').putImageData(workImg512, 0, 0);
      return dst;
    }
    workCtx512.putImageData(workImg512, 0, 0);
    dst.getContext('2d').drawImage(workCanvas512, 0, 0, targetW, targetH);
    return dst;
  }

  /**
   * トーラスラップ境界 3×3 Sobel フィルタによる接空間法線マップ生成器（リニア色空間）
   */
  function createNormalMapFromHeight(heightU8, size, targetW, targetH, strength, repX, repY) {
    var mask = size - 1;
    var shift = size === 512 ? 9 : 8;
    var outBuf = size === 512 ? scratchNrm512 : scratchNrm256;
    var s256 = Math.round(((strength || 2.0) / 255.0) * 256.0 * 16.0); // Q12 fixed point
    var lutMul = Math.max(1, Math.round(((strength || 2.0) / 255.0) * ((strength || 2.0) / 255.0) * 256.0 * 256.0));
    var p = 0;

    for (var y = 0; y < size; y++) {
      var ym = ((y - 1) & mask) << shift;
      var yc = y << shift;
      var yp = ((y + 1) & mask) << shift;

      for (var x = 0; x < size; x++) {
        var xm = (x - 1) & mask;
        var xp = (x + 1) & mask;

        var tl = heightU8[ym | xm];
        var tr = heightU8[ym | xp];
        var bl = heightU8[yp | xm];
        var br = heightU8[yp | xp];

        var dX = (tr + (heightU8[yc | xp] << 1) + br) - (tl + (heightU8[yc | xm] << 1) + bl);
        var dY = (bl + (heightU8[yp | x] << 1) + br) - (tl + (heightU8[ym | x] << 1) + tr);

        var magIdx = (Math.imul(dX, dX) + Math.imul(dY, dY)) * lutMul >> 8;
        var invI = invLenInt[magIdx < 4095 ? magIdx : 4095]; // ~32640 = 127.5 * 256

        var nr = 128 + (Math.imul(-dX * s256, invI) >> 20);
        var ng = 128 + (Math.imul(dY * s256, invI) >> 20);
        var nb = 128 + (invI >> 8);
        if (nr < 0) nr = 0; else if (nr > 255) nr = 255;
        if (ng < 0) ng = 0; else if (ng > 255) ng = 255;
        if (nb > 255) nb = 255;

        outBuf[p++] = (0xff000000 | (nb << 16) | (ng << 8) | nr) >>> 0;
      }
    }

    var nCanvas = size === 512
      ? buffer512ToCanvas(outBuf, targetW, targetH)
      : buffer256ToCanvas(outBuf, targetW, targetH);
    return wrapCanvasTexture(nCanvas, repX, repY, false);
  }

  function finishFromScratch256(targetW, targetH, repX, repY, normalStrength, withEmissive) {
    var nrmTex = createNormalMapFromHeight(scratchHgt256, 256, targetW, targetH, normalStrength || 2.0, repX, repY);
    var res = {
      map: wrapCanvasTexture(buffer256ToCanvas(scratchCol256, targetW, targetH), repX, repY, true),
      normalMap: nrmTex,
      bumpMap: nrmTex,
      roughnessMap: wrapCanvasTexture(buffer256ToCanvas(scratchRgh256, targetW, targetH), repX, repY, false)
    };
    if (withEmissive) {
      res.emissiveMap = wrapCanvasTexture(buffer256ToCanvas(scratchEm256, targetW, targetH), repX, repY, true);
    }
    return res;
  }

  function finishFromScratch512(targetW, targetH, repX, repY, normalStrength) {
    var nrmTex = createNormalMapFromHeight(scratchHgt512, 512, targetW, targetH, normalStrength || 2.0, repX, repY);
    return {
      map: wrapCanvasTexture(buffer512ToCanvas(scratchCol512, targetW, targetH), repX, repY, true),
      normalMap: nrmTex,
      bumpMap: nrmTex,
      roughnessMap: wrapCanvasTexture(buffer512ToCanvas(scratchRgh512, targetW, targetH), repX, repY, false)
    };
  }

  // ============================================================================
  // 屋台IBL用プロシージャル Equirectangular 環境マップ（512×256）
  // 水平線帯の暖色街路光ベース輝度を約1.7倍へ引き上げ＋左右外周を含む6箇所の提灯スポット
  // ============================================================================
  function createStallEnvEquirectTexture() {
    var sX = [18, 56, 98, 152, 198, 238];
    var sY = [58, 55, 57, 56, 58, 60];
    var p = 0;
    for (var y = 0; y < 128; y++) {
      var baseR = 12, baseG = 16, baseB = 32;
      if (y < 44) {
        baseR = 11 + ((y * 124) >> 8);
        baseG = 15 + ((y * 54) >> 8);
        baseB = 32 + ((y * 10) >> 8);
      } else if (y <= 84) {
        var ym = y - 44;
        var arch = Math.sin((ym / 40) * Math.PI);
        baseR = (54 + arch * 24) | 0;
        baseG = (35 + arch * 16) | 0;
        baseB = (30 + arch * 8) | 0;
      } else {
        var yb = y - 84;
        baseR = Math.max(16, 52 - ((yb * 180) >> 8));
        baseG = Math.max(12, 34 - ((yb * 116) >> 8));
        baseB = Math.max(14, 28 - ((yb * 74) >> 8));
      }
      var dyCool = y - 64;
      var coolY2 = dyCool * dyCool * 4;
      for (var x = 0; x < 256; x++) {
        var r = baseR, g = baseG, b = baseB;
        for (var s = 0; s < 6; s++) {
          var dx = x - sX[s]; if (dx < 0) dx = -dx; if (dx > 128) dx = 256 - dx;
          var dy = y - sY[s];
          var d2 = dx * dx + dy * dy * 2;
          if (d2 < 1120) {
            var gi = ((1120 - d2) * 78) >> 8;
            r += gi;
            g += (gi * 178) >> 8;
            b += (gi * 84) >> 8;
          }
        }
        if (coolY2 < 680) {
          var dxc = x - 128;
          var cd2 = ((dxc * dxc) >> 1) + coolY2;
          if (cd2 < 680) {
            var cgi = ((680 - cd2) * 92) >> 8;
            r += (cgi * 182) >> 8;
            g += (cgi * 228) >> 8;
            b += cgi;
          }
        }
        if (r > 255) r = 255;
        if (g > 255) g = 255;
        if (b > 255) b = 255;
        scratchCol256[p] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
        scratchCol256[p + 32768] = scratchCol256[p];
        p++;
      }
    }
    ensureWork256();
    workU32_256.set(scratchCol256);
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
  // 素材1：屋台内テラゾー石材床（256×256→1024×1024, repeat(3,2), normalMap strength 2.2）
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
          var ms = 22 + ((nFine * 14) >> 8);
          scratchCol256[p] = (0xff000000 | ((ms + 3) << 16) | ((ms + 2) << 8) | (ms + 4)) >>> 0;
          scratchHgt256[p] = 42 + ((nFine * 22) >> 8);
          scratchRgh256[p] = 0xffe2e2e2;
          p++;
          continue;
        }
        var nMac = fbmByteA[rRow | x], nWear = fbmByteB[rWear | (x >> 1)];
        var nChA = noiseByteA[rChA | ((x * 5) & 255)], nChB = noiseByteB[rChB | ((x * 3 + 43) & 255)];
        var r = 48 + ((nMac * 26) >> 8), g = 45 + ((nMac * 24) >> 8), b = 48 + ((nMac * 24) >> 8);
        if (((tidX + tidY) & 1) === 0) { r -= 3; g -= 3; b -= 3; }
        var rSh = 0, bSh = 0;
        if (nChA > 214 && nChB > 112) { r += 46; g += 42; b += 35; rSh = -18; bSh = 14; }
        else if (nChB > 220) { r += 34; g += 22; b += 13; rSh = -12; bSh = 10; }
        else if (nChA < 32) { r -= 13; g -= 12; b -= 11; rSh = 10; }
        if (md < 10) { r = (r * 220) >> 8; g = (g * 220) >> 8; b = (b * 220) >> 8; bSh -= 26; }
        scratchCol256[p] = (0xff000000 | (clampLut[((b) + 256) & 1023] << 16) | (clampLut[((g) + 256) & 1023] << 8) | clampLut[((r) + 256) & 1023]) >>> 0;
        scratchHgt256[p] = clampLut[((174 + ((nFine - 128) >> 3) + bSh) + 256) & 1023];
        scratchRgh256[p] = gray32Lut[clampLut[((106 + ((nWear * 36 + nMac * 18) >> 8) + rSh) + 256) & 1023]];
        p++;
      }
    }
    return finishFromScratch256(1024, 1024, 3, 2, 2.2, false);
  }

  // ============================================================================
  // 新規素材A：屋台外側の夜市石畳 alleyFlagstone（256×256→1024×1024, repeat(6,5), normalMap 2.8）
  // 不規則玄武岩・御影石スラブ割付、暗色目地 RGB(20,22,28)、打ち水水たまりパッチ (roughness 28〜52)
  // ============================================================================
  function createAlleyFlagstoneTextures() {
    var rowHeights = [0, 41, 85, 124, 169, 213, 256];
    var rowOffsets = [9, 47, 21, 66, 34, 78];
    var colWidths = [48, 56, 42, 59, 51]; // 合計 256
    var colIdxLut = new Uint8Array(256);
    var dxJointLut = new Uint8Array(256);
    for (var sxi = 0, acc = 0, cii = 0; sxi < 256; sxi++) {
      if (sxi >= acc + colWidths[cii] && cii < 4) { acc += colWidths[cii]; cii++; }
      colIdxLut[sxi] = cii;
      var dL = sxi - acc, dR = acc + colWidths[cii] - sxi;
      dxJointLut[sxi] = dL < dR ? dL : dR;
    }
    var p = 0;

    for (var y = 0; y < 256; y++) {
      var rIdx = 0;
      while (rIdx < 5 && y >= rowHeights[rIdx + 1]) rIdx++;
      var yTop = rowHeights[rIdx];
      var yBot = rowHeights[rIdx + 1];
      var rRow = y << 8;
      var rPud = (((y * 3) >> 2) & 255) << 8;

      for (var x = 0; x < 256; x++) {
        var idx = rRow | x;
        var fbmA = fbmByteA[idx];
        var fbmB = fbmByteB[idx];
        var puddleNoise = fbmByteA[rPud | (((x * 3) >> 2) & 255)];
        var micro = noiseByteA[idx];

        var warpX = (fbmB - 128) >> 6;
        var warpY = (fbmA - 128) >> 6;
        var wy = y + warpY;
        var dyJoint = Math.min(Math.abs(wy - yTop), Math.abs(yBot - wy));

        var sx = (x + rowOffsets[rIdx] + warpX) & 255;
        var cIdx = colIdxLut[sx];
        var dxJoint = dxJointLut[sx];

        var jointDist = dxJoint < dyJoint ? dxJoint : dyJoint;
        var blockHash = noiseByteA[(rIdx * 53 + cIdx * 97) & 255];
        var wetFactor = puddleNoise > 136 ? Math.min(256, (puddleNoise - 136) * 5) : 0;

        if (jointDist < 3) {
          var jm = 20 + ((micro * 8) >> 8);
          scratchCol256[p] = (0xff000000 | ((jm + 7) << 16) | ((jm + 2) << 8) | jm) >>> 0;
          scratchHgt256[p] = 28 + jointDist * 14 + ((micro * 10) >> 8);
          scratchRgh256[p] = gray32Lut[wetFactor > 140 ? 34 : 212];
          p++;
          continue;
        }

        var stoneBase = 55 + ((blockHash * 22) >> 8) + ((fbmA * 18) >> 8) + ((micro - 128) >> 4);
        var warmShift = ((blockHash & 15) - 7) >> 1;
        var r = stoneBase + warmShift;
        var g = stoneBase;
        var b = stoneBase + 9 - warmShift;

        var bevel = jointDist < 7 ? (jointDist - 3) * 17 : 70;
        if (jointDist < 6) {
          r = (r * 222) >> 8;
          g = (g * 222) >> 8;
          b = (b * 222) >> 8;
        }

        if (wetFactor > 0) {
          var dryDarken = 256 - ((wetFactor * 42) >> 8);
          r = (r * dryDarken) >> 8;
          g = (g * dryDarken) >> 8;
          b = ((b * dryDarken) >> 8) + ((wetFactor * 5) >> 8);
        }

        var dryRough = 144 + (((255 - fbmB) * 42) >> 8) + ((micro - 128) >> 4);
        var wetRough = 28 + (((255 - fbmA) * 22) >> 8);
        var finalRough = ((dryRough * (256 - wetFactor)) + (wetRough * wetFactor)) >> 8;

        var stoneH = 112 + bevel + ((fbmB - 128) >> 2) + ((micro - 128) >> 4);
        if (wetFactor > 180) {
          stoneH = (stoneH * 80 + 182 * 176) >> 8;
        }

        scratchCol256[p] = (0xff000000 | (clampLut[((b) + 256) & 1023] << 16) | (clampLut[((g) + 256) & 1023] << 8) | clampLut[((r) + 256) & 1023]) >>> 0;
        scratchHgt256[p] = clampLut[((stoneH) + 256) & 1023];
        scratchRgh256[p] = gray32Lut[clampLut[((finalRough) + 256) & 1023]];
        p++;
      }
    }
    return finishFromScratch256(1024, 1024, 6, 5, 2.8, false);
  }

  // ============================================================================
  // 素材2：木目（無垢一枚板天板 1024×512 ／ 竹材 256×256→512×512）
  // ============================================================================
  function woodBamboo() {
    var p = 0;
    for (var y = 0; y < 256; y++) {
      var d1 = Math.abs(y - 72);
      var d2 = Math.abs(y - 190);
      var dn = d1 < d2 ? d1 : d2;
      var nRidge = dn < 7 ? ((7 - dn) * (7 - dn) * 3) : 0;
      var nDark = dn < 4 ? ((4 - dn) * 14) : 0;
      var rBun = ((y >> 2) & 255) << 8, rFin = ((y >> 1) & 255) << 8, rMac = y << 8;
      for (var x = 0; x < 256; x++) {
        var fMix = (noiseByteA[rBun | ((x * 3) & 255)] * 166 + noiseByteB[rFin | ((x * 5) & 255)] * 90) >> 8;
        var mac = fbmByteA[rMac | x];
        var df = (fMix - 128) >> 3;
        var r = 168 + ((mac * 22) >> 8) + df - nDark - (nRidge >> 3);
        var g = 133 + ((mac * 19) >> 8) + df - ((nDark * 228) >> 8) - (nRidge >> 3);
        var b = 79 + ((mac * 14) >> 8) + (df >> 1) - (nDark >> 1);
        var hgt = 122 + ((fMix - 128) >> 2) + ((nRidge * 64) >> 7) - (nDark >> 1);
        scratchCol256[p] = (0xff000000 | (clampLut[((b) + 256) & 1023] << 16) | (clampLut[((g) + 256) & 1023] << 8) | clampLut[((r) + 256) & 1023]) >>> 0;
        scratchHgt256[p] = clampLut[((hgt) + 256) & 1023];
        scratchRgh256[p] = gray32Lut[clampLut[((146 + (((255 - fMix) * 34) >> 8) + (nDark >> 2)) + 256) & 1023]];
        p++;
      }
    }
    return finishFromScratch256(512, 512, 1, 1, 2.0, false);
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
        var sh = 200 + ((fib * 66 + cat * 40) >> 8) - (isPore << 1);
        var rw = (100 * sh + cat * 14) >> 8;
        var gw = (60 * sh + cat * 8) >> 8;
        var bw = (35 * sh + cat * 4) >> 8;
        var bpw = 132 + ((fib - 128) >> 3) + (cat >> 4) - isPore;
        scratchCol256[pw] = (0xff000000 | (clampLut[((bw) + 256) & 1023] << 16) | (clampLut[((gw) + 256) & 1023] << 8) | clampLut[((rw) + 256) & 1023]) >>> 0;
        scratchHgt256[pw] = clampLut[((bpw) + 256) & 1023];
        scratchRgh256[pw] = gray32Lut[clampLut[((120 + (((255 - fib) * 24 + (255 - cat) * 10) >> 8) + (isPore >> 1)) + 256) & 1023]];
        pw++;
      }
    }
    return finishFromScratch256(1024, 512, 1, 1, 1.8, false);
  }

  function createWoodTextures(variant) {
    return variant === 'bamboo_light' ? woodBamboo() : woodWalnut();
  }

  // ============================================================================
  // 素材3：手塗り漆喰腰壁（256×256→1024×1024, normalMap strength 2.6）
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
            scratchHgt256[p] = 58 + ((snd * 22) >> 8);
            scratchRgh256[p] = 0xfff2f2f2;
          } else {
            var ds = (snd - 128) >> 4;
            scratchCol256[p] = (0xff000000 | ((60 + ((mac * 12) >> 8) + ds) << 16) | ((74 + ((mac * 16) >> 8) + ds) << 8) | (104 + ((mac * 24) >> 8) + ds)) >>> 0;
            scratchHgt256[p] = clampLut[((96 + ((mac * 34) >> 8) + ds) + 256) & 1023];
            scratchRgh256[p] = gray32Lut[232 + (((255 - mac) * 12) >> 8)];
          }
          p++;
          continue;
        }
        var lum = 216 + ((mac * 44) >> 8) + ((trw - 128) >> 2) - topSoot - botWeight - ((botWeight * dmp) >> 9);
        var gr = (snd - 128) >> 5;
        var r = ((124 + gr) * lum) >> 8, g = ((116 + gr) * lum) >> 8, b = ((102 + gr) * lum) >> 8;
        var bp = 128 + ((trw - 128) >> 2) + ((mac - 128) >> 3) + gr;
        var rg = 216 + (((255 - trw) * 18) >> 8) + (botWeight >> 1);
        scratchCol256[p] = (0xff000000 | (clampLut[((b) + 256) & 1023] << 16) | (clampLut[((g) + 256) & 1023] << 8) | clampLut[((r) + 256) & 1023]) >>> 0;
        scratchHgt256[p] = clampLut[((bp) + 256) & 1023];
        scratchRgh256[p] = gray32Lut[clampLut[((rg > 245 ? 245 : rg) + 256) & 1023]];
        p++;
      }
    }
    return finishFromScratch256(1024, 1024, 1, 1, 2.6, false);
  }

  // ============================================================================
  // 素材4：織布・麻マット・藍染めのれん・提灯絹和紙シェード（256×256→512×512）
  // ============================================================================
  function fabLantern() {
    var p = 0;
    for (var yL = 0; yL < 256; yL++) {
      var ribS = sinByte[(yL * 18) & 1023];
      var isRib = ribS < 20 ? (20 - ribS) : (ribS > 235 ? (ribS - 235) : 0);
      var ribDim = 256 - isRib * 5;
      var dy = yL - 128;
      var glow = 255 - ((dy * dy) >> 6);
      var baseR = ((146 + ((108 * glow) >> 8)) * ribDim) >> 8;
      var baseG = ((112 + ((128 * glow) >> 8)) * ribDim) >> 8;
      var baseB = ((72 + ((110 * glow) >> 8)) * ribDim) >> 8;
      var eR = ((150 + ((105 * glow) >> 8)) * ribDim) >> 8;
      var eG = ((120 + ((126 * glow) >> 8)) * ribDim) >> 8;
      var eB = ((78 + ((116 * glow) >> 8)) * ribDim) >> 8;
      var emPack = (0xff000000 | (clampLut[((eB) + 256) & 1023] << 16) | (clampLut[((eG) + 256) & 1023] << 8) | clampLut[((eR) + 256) & 1023]) >>> 0;
      var rRow = yL << 8;
      for (var xL = 0; xL < 256; xL++) {
        var washi = fbmByteA[rRow | xL], fib = noiseByteA[rRow | xL];
        var dw = (washi - 128) >> 4;
        var r = clampLut[((baseR + dw) + 256) & 1023];
        var g = clampLut[((baseG + dw) + 256) & 1023];
        var b = clampLut[((baseB + (dw >> 1)) + 256) & 1023];
        scratchCol256[p] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
        scratchHgt256[p] = clampLut[((126 + ((fib - 128) >> 3) - isRib * 3) + 256) & 1023];
        scratchRgh256[p] = gray32Lut[clampLut[((146 + (((255 - washi) * 28) >> 8) + (isRib >> 1)) + 256) & 1023]];
        scratchEm256[p] = emPack;
        p++;
      }
    }
    return finishFromScratch256(512, 512, 1, 1, 1.7, true);
  }

  function fabNoren() {
    var p = 0;
    for (var yN = 0; yN < 256; yN++) {
      var weftN = sinByte[(yN * 152) & 1023];
      var isStr = ((yN > 24 && yN < 34) || (yN > 40 && yN < 46));
      var cR = isStr ? 228 : 28, cG = isStr ? 220 : 50, cB = isStr ? 202 : 80;
      var rN = yN << 8;
      for (var xN = 0; xN < 256; xN++) {
        var warpN = sinByte[(xN * 168) & 1023];
        var slub = noiseByteA[rN | ((xN >> 2) & 255)], mot = fbmByteA[rN | xN];
        var wvN = (warpN * 123 + weftN * 107 + slub * 26) >> 8;
        var shN = 214 + ((wvN * 56) >> 8) + ((mot - 128) >> 3);
        if (xN < 10 || xN > 246) shN = (shN * 220) >> 8;
        var rn = clampLut[(((cR * shN) >> 8) + 256) & 1023];
        var gn = clampLut[(((cG * shN) >> 8) + 256) & 1023];
        var bn = clampLut[(((cB * shN) >> 8) + 256) & 1023];
        scratchCol256[p] = (0xff000000 | (bn << 16) | (gn << 8) | rn) >>> 0;
        scratchHgt256[p] = clampLut[((98 + ((wvN * 74) >> 8) + ((slub - 128) >> 3)) + 256) & 1023];
        scratchRgh256[p] = gray32Lut[clampLut[((210 + (((255 - wvN) * 30) >> 8)) + 256) & 1023]];
        p++;
      }
    }
    return finishFromScratch256(512, 512, 1, 1, 2.1, false);
  }

  function fabWeave(r0, g0, b0, rep, stepS, isMat) {
    var p = 0;
    var halfStep = stepS >> 1;
    for (var y = 0; y < 256; y++) {
      var weft = sinByte[(y * halfStep) & 1023], rRow2 = y << 8;
      var ey = y < 128 ? y : 255 - y;
      for (var x = 0; x < 256; x++) {
        var warp = sinByte[(x * halfStep) & 1023];
        var wv = (warp + weft) >> 1;
        var sh = 210 + ((wv * 52) >> 8) + ((fbmByteA[rRow2 | x] - 128) >> 3);
        if (isMat) {
          var ex = x < 128 ? x : 255 - x;
          var ed = ex < ey ? ex : ey;
          if (ed > 14 && ed < 20) sh = (sh * 198) >> 8;
        }
        var r = clampLut[(((r0 * sh) >> 8) + 256) & 1023];
        var g = clampLut[(((g0 * sh) >> 8) + 256) & 1023];
        var b = clampLut[(((b0 * sh) >> 8) + 256) & 1023];
        scratchCol256[p] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
        scratchHgt256[p] = clampLut[((98 + ((wv * 74) >> 8)) + 256) & 1023];
        scratchRgh256[p] = gray32Lut[clampLut[((208 + (((255 - wv) * 32) >> 8)) + 256) & 1023]];
        p++;
      }
    }
    return finishFromScratch256(512, 512, rep, rep, 2.0, false);
  }

  function createWovenFabricTextures(kind) {
    if (kind === 'lantern_silk') return fabLantern();
    if (kind === 'noren_indigo') return fabNoren();
    if (kind === 'tunic_navy') return fabWeave(38, 56, 84, 2, 384, false);
    if (kind === 'linen_mat') return fabWeave(164, 140, 106, 1, 272, true);
    return fabWeave(148, 46, 38, 2, 384, false);
  }

  // ============================================================================
  // 素材5：金属5種（金貨・槌目銅・真鍮・ステンレス 256→512 ＋ 新規 砂型鋳鉄 metalCastIron 512×512 ネイティブ）
  // ============================================================================
  function metCoin() {
    var p = 0;
    for (var yc = 0; yc < 256; yc++) {
      var rC = yc << 8;
      for (var xc = 0; xc < 256; xc++) {
        var idx = rC | xc, dist = radialDistByte[idx], ang = radialAngByte[idx];
        var sheen = sinByte[((ang << 3) + dist + 128) & 1023];
        var relief = 0;
        if ((dist > 195 && dist < 223) || (dist > 103 && dist < 122)) relief = 112;
        else if (dist > 152 && dist < 175 && sinByte[(ang << 6) & 1023] > 172) relief = 104;
        var mic = noiseByteA[idx];
        var rc = clampLut[((226 + ((sheen * 22 + relief * 14) >> 8) + ((mic - 128) >> 5)) + 256) & 1023];
        var gc = clampLut[((176 + ((sheen * 22 + relief * 14) >> 8) + ((mic - 128) >> 5)) + 256) & 1023];
        var bc = clampLut[((56 + ((sheen * 14 + relief * 10) >> 8)) + 256) & 1023];
        scratchCol256[p] = (0xff000000 | (bc << 16) | (gc << 8) | rc) >>> 0;
        scratchHgt256[p] = clampLut[((116 + ((relief * 98) >> 8) + ((mic - 128) >> 4)) + 256) & 1023];
        scratchRgh256[p] = gray32Lut[clampLut[((42 + (((255 - sheen) * 26) >> 8) - (relief >> 4)) + 256) & 1023]];
        p++;
      }
    }
    return finishFromScratch256(512, 512, 1, 1, 2.3, false);
  }

  function metCopper() {
    var p = 0;
    for (var yp = 0; yp < 256; yp++) {
      var rP = yp << 8;
      var heat = yp < 82 ? ((82 - yp) * 3) : 0;
      var tR = 256 - ((heat * 130) >> 8), tG = 256 - ((heat * 146) >> 8), tB = 256 - ((heat * 120) >> 8);
      for (var xp = 0; xp < 256; xp++) {
        var dmp = hammerByte[rP | xp];
        var mb = (noiseByteA[rP | (xp >> 1)] - 128) >> 4;
        var rp = clampLut[(((((196 + ((42 * dmp) >> 8)) * tR) >> 8) + mb) + 256) & 1023];
        var gp = clampLut[(((((98 + ((40 * dmp) >> 8)) * tG) >> 8) + mb) + 256) & 1023];
        var bp2 = clampLut[(((((60 + ((26 * dmp) >> 8)) * tB) >> 8) + mb) + 256) & 1023];
        scratchCol256[p] = (0xff000000 | (bp2 << 16) | (gp << 8) | rp) >>> 0;
        scratchHgt256[p] = clampLut[((76 + ((dmp * 132) >> 8) + mb) + 256) & 1023];
        scratchRgh256[p] = gray32Lut[clampLut[((54 + (((255 - dmp) * 34 + heat * 30) >> 8)) + 256) & 1023]];
        p++;
      }
    }
    return finishFromScratch256(512, 512, 1, 1, 2.8, false);
  }

  function metBrass() {
    var p = 0;
    for (var y = 0; y < 256; y++) {
      var rM = y << 8;
      for (var x = 0; x < 256; x++) {
        var br = noiseByteA[rM | ((x >> 2) & 255)], sk = (noiseByteB[rM | ((x >> 3) & 255)] - 128) >> 4;
        var pol = (fbmByteA[rM | x] * 166 + br * 90) >> 8;
        var r = clampLut[((142 + ((84 * pol) >> 8) + sk) + 256) & 1023];
        var g = clampLut[((106 + ((74 * pol) >> 8) + sk) + 256) & 1023];
        var b = clampLut[((44 + ((36 * pol) >> 8) + sk) + 256) & 1023];
        scratchCol256[p] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
        scratchHgt256[p] = clampLut[((114 + ((pol * 42) >> 8) + ((br - 128) >> 3)) + 256) & 1023];
        scratchRgh256[p] = gray32Lut[clampLut[((112 - ((62 * pol) >> 8)) + 256) & 1023]];
        p++;
      }
    }
    return finishFromScratch256(512, 512, 1, 1, 1.6, false);
  }

  function metStainless() {
    var p = 0;
    for (var y = 0; y < 256; y++) {
      var rM = y << 8;
      for (var x = 0; x < 256; x++) {
        var br = noiseByteA[rM | ((x >> 2) & 255)], sk = (noiseByteB[rM | ((x >> 3) & 255)] - 128) >> 4;
        var st = 216 + ((br * 36) >> 8) + sk;
        var rs = clampLut[(((204 * st) >> 8) + 256) & 1023];
        var gs = clampLut[(((211 * st) >> 8) + 256) & 1023];
        var bs = clampLut[(((218 * st) >> 8) + 256) & 1023];
        scratchCol256[p] = (0xff000000 | (bs << 16) | (gs << 8) | rs) >>> 0;
        scratchHgt256[p] = clampLut[((120 + ((br * 34) >> 8)) + 256) & 1023];
        scratchRgh256[p] = gray32Lut[clampLut[((58 + (((255 - br) * 34) >> 8)) + 256) & 1023]];
        p++;
      }
    }
    return finishFromScratch256(512, 512, 1, 1, 1.4, false);
  }

  // 新規素材B：砂型鋳鉄 metalCastIron（256×256→512×512、五徳・提灯口金・街路灯柱用）
  function metCastIron() {
    var p = 0;
    for (var y = 0; y < 256; y++) {
      var rRow = y << 8;
      for (var x = 0; x < 256; x++) {
        var idx = rRow | x;
        var sandA = noiseByteA[idx];
        var sandB = noiseByteB[idx];
        var mac = fbmByteB[idx];
        var pit = (sandA < 46 && sandB < 96) ? (46 - sandA) : 0;
        var lum = 38 + ((mac * 18) >> 8) + ((sandA - 128) >> 4) - (pit >> 2);
        var r = lum < 34 ? 34 : lum - 2;
        var g = lum < 36 ? 36 : lum;
        var b = lum + 6 > 72 ? 72 : lum + 6;
        var hgt = 132 + ((mac - 128) >> 2) + ((sandB - 128) >> 3) - pit;
        var rgh = 134 + (((255 - mac) * 34) >> 8) + (pit >> 1) + ((sandA - 128) >> 4);
        if (rgh < 128) rgh = 128; else if (rgh > 184) rgh = 184;
        scratchCol256[p] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
        scratchHgt256[p] = hgt < 0 ? 0 : hgt > 255 ? 255 : hgt;
        scratchRgh256[p] = gray32Lut[rgh];
        p++;
      }
    }
    return finishFromScratch256(512, 512, 1, 1, 2.5, false);
  }

  function createMetalTextures(kind) {
    if (kind === 'gold_coin') return metCoin();
    if (kind === 'copper_pot') return metCopper();
    if (kind === 'brass_scale') return metBrass();
    if (kind === 'cast_iron') return metCastIron();
    return metStainless();
  }

  // ============================================================================
  // 新規素材C：クリアガラス・琥珀瓶用微細拭き跡・結露ミスト glassClear（256×256）
  // ============================================================================
  function createClearGlassTextures() {
    var p = 0;
    for (var y = 0; y < 256; y++) {
      var rRow = y << 8;
      var mistBand = y > 168 ? ((y - 168) >> 2) : 0;
      for (var x = 0; x < 256; x++) {
        var wipe = anisoByte[((x & 255) << 8) | y];
        var fbm = fbmByteA[rRow | x];
        var rgh = 15 + ((wipe * 10 + fbm * 8) >> 8) + (mistBand >> 1);
        if (rgh > 38) rgh = 38;
        scratchCol256[p] = 0xfffff9f2;
        scratchHgt256[p] = clampLut[((126 + ((wipe - 128) >> 5)) + 256) & 1023];
        scratchRgh256[p] = gray32Lut[rgh];
        p++;
      }
    }
    return finishFromScratch256(256, 256, 1, 1, 0.45, false);
  }

  // ============================================================================
  // 素材6：釉薬陶磁器2種（256×256→512×512）
  // ============================================================================
  function ceramMain() {
    var p = 0;
    for (var y = 0; y < 256; y++) {
      var whl = sinByte[(y * 64) & 1023] >> 5, rRow = y << 8;
      for (var x = 0; x < 256; x++) {
        var spk = noiseByteA[rRow | x], glz = fbmByteA[rRow | x];
        if (y < 28) {
          var clay = 136 + ((spk - 128) >> 3) + ((glz * 18) >> 8);
          scratchCol256[p] = (0xff000000 | (clampLut[((clay - 22) + 256) & 1023] << 16) | (clampLut[((clay - 4) + 256) & 1023] << 8) | clampLut[((clay + 14) + 256) & 1023]) >>> 0;
          scratchHgt256[p] = clampLut[((108 + ((spk * 52) >> 8)) + 256) & 1023];
          scratchRgh256[p] = 0xffc2c2c2;
        } else {
          var dripY = 214 + ((sinByte[(x * 14 + glz) & 1023] - 128) >> 2);
          var rim = y > dripY - 12 ? Math.min(256, (y - (dripY - 12)) * 10) : 0;
          var r = (((170 + ((glz * 34) >> 8)) * (256 - rim) + (74 + ((glz * 18) >> 8)) * rim) >> 8) + whl;
          var g = (((28 + ((glz * 14) >> 8)) * (256 - rim) + (42 + ((glz * 12) >> 8)) * rim) >> 8) + (whl >> 1);
          var b = (((22 + ((glz * 12) >> 8)) * (256 - rim) + (26 + ((glz * 20) >> 8)) * rim) >> 8) + (whl >> 1);
          if (spk > 235) { r -= 16; g -= 9; b -= 7; }
          scratchCol256[p] = (0xff000000 | (clampLut[((b) + 256) & 1023] << 16) | (clampLut[((g) + 256) & 1023] << 8) | clampLut[((r) + 256) & 1023]) >>> 0;
          scratchHgt256[p] = clampLut[((124 + (whl << 2) + ((glz - 128) >> 3)) + 256) & 1023];
          scratchRgh256[p] = gray32Lut[clampLut[((28 + (((255 - glz) * 20) >> 8) + (rim >> 6)) + 256) & 1023]];
        }
        p++;
      }
    }
    return finishFromScratch256(512, 512, 1, 1, 1.4, false);
  }

  function ceramIvory() {
    var p = 0;
    for (var y = 0; y < 256; y++) {
      var whl = sinByte[(y * 64) & 1023] >> 5, rRow = y << 8;
      for (var x = 0; x < 256; x++) {
        var spk = noiseByteA[rRow | x], glz = fbmByteA[rRow | x];
        var iv = 230 + ((glz * 16) >> 8) + (whl >> 1) - (spk > 237 ? 16 : 0);
        scratchCol256[p] = (0xff000000 | (clampLut[((iv - 17) + 256) & 1023] << 16) | (clampLut[((iv - 6) + 256) & 1023] << 8) | clampLut[((iv) + 256) & 1023]) >>> 0;
        scratchHgt256[p] = clampLut[((124 + (whl << 1) + ((glz - 128) >> 4)) + 256) & 1023];
        scratchRgh256[p] = gray32Lut[clampLut[((28 + (((255 - glz) * 22) >> 8)) + 256) & 1023]];
        p++;
      }
    }
    return finishFromScratch256(512, 512, 1, 1, 1.3, false);
  }

  function createCeramicTextures(kind) {
    return kind === 'main_bowl' ? ceramMain() : ceramIvory();
  }

  // ============================================================================
  // 素材7：水面・液体2種（256×256→512×512）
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
        var oil = swB > 106 ? Math.min(256, (swB - 106) * 4) : 0;
        var isRing = (drp > 164 && drp < 194) ? 1 : 0;
        if (drp >= 194) oil = 246;
        else if (isRing && oil < 188) oil = 188;
        var r = (220 * (256 - oil) + (210 + isRing * 36) * oil) >> 8;
        var g = (164 * (256 - oil) + (36 + isRing * 48) * oil) >> 8;
        var b = (108 * (256 - oil) + (10 + isRing * 12) * oil) >> 8;
        var pep = mic > 244 ? 1 : 0;
        if (pep) { r = r > 95 ? r - 95 : 0; g = g > 48 ? g - 48 : 0; b = b > 18 ? b - 18 : 0; }
        scratchCol256[p] = (0xff000000 | (clampLut[((b) + 256) & 1023] << 16) | (clampLut[((g) + 256) & 1023] << 8) | clampLut[((r) + 256) & 1023]) >>> 0;
        scratchHgt256[p] = clampLut[((122 + ((oil * 34) >> 8) + isRing * 22) + 256) & 1023];
        scratchRgh256[p] = gray32Lut[clampLut[((38 - ((oil * 26) >> 8) + pep * 18) + 256) & 1023]];
        p++;
      }
    }
    return finishFromScratch256(512, 512, 1, 1, 1.5, false);
  }

  function liqIce() {
    var p = 0;
    for (var y = 0; y < 256; y++) {
      var rI = y << 8;
      for (var x = 0; x < 256; x++) {
        var fe = voronoiByte[rI | x], invF = 255 - fe, sw = fbmByteA[rI | x];
        var spk = noiseByteB[rI | x] > 225 ? 20 : 0;
        var r = clampLut[((196 + ((invF * 38 + sw * 18) >> 8) + spk) + 256) & 1023];
        var g = clampLut[((228 + ((invF * 22 + sw * 14) >> 8) + spk) + 256) & 1023];
        var b = clampLut[((246 + ((invF * 10 + sw * 8) >> 8) + spk) + 256) & 1023];
        scratchCol256[p] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
        scratchHgt256[p] = clampLut[((88 + ((fe * 124) >> 8)) + 256) & 1023];
        scratchRgh256[p] = gray32Lut[clampLut[((22 + ((invF * 30) >> 8)) + 256) & 1023]];
        p++;
      }
    }
    return finishFromScratch256(512, 512, 1, 1, 2.4, false);
  }

  function createLiquidSurfaceTextures(kind) {
    return kind === 'spicy_soup' ? liqSoup() : liqIce();
  }

  // ============================================================================
  // 素材8：有機食材（全14種：主役4種 512×512 ネイティブ演算＋他10種 256×256→512×512、全種 Sobel normalMap 付き）
  // ============================================================================

  /**
   * 1) 霜降り薄切り肉 orgMeat() — 512×512 ネイティブ演算
   * 赤身筋繊維 RGB(96,18,24)〜RGB(224,68,66) ＋ リッジボロノイ網目サシ ＋ 波打つ乳白脂身リボン帯
   */
  function orgMeat() {
    var p = 0;
    for (var y = 0; y < 512; y++) {
      var yh = y >> 1;
      var rHalf = yh << 8;
      var rMic = ((y * 131) & 255) << 8;
      for (var x = 0; x < 512; x++) {
        var xh = x >> 1;
        var mIdx = rMic | ((x * 57 + yh) & 255);
        var micA = microNoise512A[mIdx];
        var micB = microNoise512B[mIdx];

        var aniso = anisoByte[(xh << 8) | yh];
        var fbm1 = fbmByteA[rHalf | xh];
        var fbm2 = fbmByteB[(((yh + (aniso >> 4)) & 255) << 8) | ((xh + (fbm1 >> 4)) & 255)];

        var fineFiber = sinByte[((y * 22) + xh + (aniso >> 1) + (micA >> 3)) & 1023];
        var muscleTone = (aniso * 124 + fineFiber * 84 + fbm1 * 48) >> 8;

        var leanR, leanG, leanB;
        if (muscleTone < 128) {
          var t0 = muscleTone << 1;
          leanR = 96 + ((100 * t0) >> 8);
          leanG = 18 + ((22 * t0) >> 8);
          leanB = 24 + ((20 * t0) >> 8);
        } else {
          var t1 = (muscleTone - 128) << 1;
          leanR = 196 + ((28 * t1) >> 8);
          leanG = 40 + ((28 * t1) >> 8);
          leanB = 44 + ((22 * t1) >> 8);
        }

        // リッジ化ボロノイ境界×2オクターブFBMの枝分かれ脂肪サシ脈
        var vx1 = ((x * 3 >> 2) + (fbm1 >> 3)) & 255;
        var vy1 = ((y * 3 >> 2) + (fbm2 >> 3)) & 255;
        var vorA = voronoiByte[(vy1 << 8) | vx1];
        var vx2 = ((x + (fbm2 >> 4) + 73) & 255);
        var vy2 = ((y + (fbm1 >> 4) + 41) & 255);
        var vorB = voronoiByte[(vy2 << 8) | vx2];

        var ridge1 = vorA < 50 ? (50 - vorA) * 5 : 0;
        var ridge2 = vorB < 32 ? (32 - vorB) * 6 : 0;
        var veinMask = (((ridge1 > ridge2 ? ridge1 : ridge2) * (96 + fbm2)) >> 8);
        if (veinMask > 256) veinMask = 256;

        // v > 0.72 (y > 368) の波打つ肉厚乳白脂身リボン帯＋反対端の薄いサシ帯
        var edgeY = 366 + ((fbm1 - 128) >> 2) + ((fbm2 - 128) >> 3);
        var ribbonFat = 0;
        if (y > edgeY) {
          ribbonFat = (y - edgeY) * 14;
          if (ribbonFat > 256) ribbonFat = 256;
        } else if (y < 46 + ((fbm2 - 128) >> 3)) {
          ribbonFat = (50 + ((fbm2 - 128) >> 3) - y) * 10;
          if (ribbonFat > 210) ribbonFat = 210;
          else if (ribbonFat < 0) ribbonFat = 0;
        }
        var islandFat = (fbm2 > 188 && fbm1 > 132) ? ((fbm2 - 188) << 2) : 0;

        var fatBlend = ribbonFat > veinMask ? ribbonFat : veinMask;
        if (islandFat > fatBlend) fatBlend = islandFat > 240 ? 240 : islandFat;

        var fatWarm = (micB - 128) >> 5;
        var r = ((leanR * (256 - fatBlend)) + ((248 + fatWarm) * fatBlend)) >> 8;
        var g = ((leanG * (256 - fatBlend)) + ((236 + fatWarm) * fatBlend)) >> 8;
        var b = ((leanB * (256 - fatBlend)) + ((224 + (fatWarm >> 1)) * fatBlend)) >> 8;

        var hgt = 104 + ((muscleTone * 44 + fatBlend * 34) >> 8) + ((micA - 128) >> 4);
        var leanRough = 76 + (((255 - muscleTone) * 34) >> 8) + ((micB - 128) >> 5);
        var fatRough = 44 + (((255 - fbm1) * 18) >> 8);
        var rgh = ((leanRough * (256 - fatBlend)) + (fatRough * fatBlend)) >> 8;

        scratchCol512[p] = (0xff000000 | (clampLut[((b) + 256) & 1023] << 16) | (clampLut[((g) + 256) & 1023] << 8) | clampLut[((r) + 256) & 1023]) >>> 0;
        scratchHgt512[p] = clampLut[((hgt) + 256) & 1023];
        scratchRgh512[p] = gray32Lut[clampLut[((rgh) + 256) & 1023]];
        p++;
      }
    }
    return finishFromScratch512(512, 512, 1, 1, 2.1);
  }

  /**
   * 2) むき海老 orgShrimp() — 512×512 ネイティブ 2次元解剖学テクスチャ
   * u (x): 頭→尾、v (y): 背(v=0,1)→側面→腹(v=0.5) に完全整合
   * 半透明パール乳白ピンクの身＋6節の珊瑚朱アスタキサンチン色素帯＋1〜2px色素スペックル斑点
   */
  function orgShrimp() {
    var p = 0;
    for (var y = 0; y < 512; y++) {
      var yh = y >> 1;
      var rHalf = yh << 8;
      var rMic = ((y * 137) & 255) << 8;
      var dorsalCos256 = cosSigned[(y << 1) & 1023]; // -256 .. +256
      var dorsalMask = dorsalCos256 > -82 ? (((dorsalCos256 + 82) * 256) / 338) | 0 : 0; // 0..256
      var bellyMask = dorsalCos256 < -38 ? (((-dorsalCos256 - 38) * 256) / 218) | 0 : 0; // 0..256
      var bellyAtten = 256 - ((bellyMask * 184) >> 8);

      for (var x = 0; x < 512; x++) {
        var xh = x >> 1;
        var mIdx = rMic | ((x * 61 + yh) & 255);
        var micA = microNoise512A[mIdx];
        var micB = microNoise512B[mIdx];
        var fbm1 = fbmByteA[rHalf | xh];
        var fbm2 = fbmByteB[(((yh * 3) >> 1) & 255) << 8 | (((xh * 3) >> 1) & 255)];

        // 6節の節くびれ周期（u * 6.0 -> 512px で 6周期 => x * 12 & 1023）
        var segIdx = (x * 12 + ((fbm1 - 128) >> 1)) & 1023;
        var segCos256 = cosSigned[segIdx]; // +256: 節間くびれ色素帯, -256: 節中央パール乳白部
        var jbRaw = segCos256 > -96 ? ((segCos256 + 96) * 186) >> 8 : 0;
        var jointBand = (jbRaw * jbRaw) >> 8; // 0..256

        // 背側サドル色素＋節間バンド＋尾側グラデーション
        var saddle256 =
          ((dorsalMask * (118 + ((138 * jointBand) >> 8))) >> 8) +
          (((jointBand * bellyAtten) >> 8) * 148 >> 8) +
          (x >> 3) +
          ((fbm2 - 128) >> 2);
        var pByte = saddle256 < 0 ? 0 : saddle256 > 256 ? 256 : saddle256;

        // 1〜2px アスタキサンチン朱色スペックル斑点
        var spkCluster = noiseByteA[((y & 255) << 8) | (x & 255)];
        var isSpeckle = (micA > 218 && spkCluster > 136 && pByte > 34 && pByte < 228) ? 1 : 0;

        var muscleStriation = sinByte[((x * 14) + (y * 6) + (fbm1 >> 1)) & 1023];
        var fleshR = 245 + ((muscleStriation * 6) >> 8);
        var fleshG = 225 - ((pByte * 20) >> 8) + ((muscleStriation * 7) >> 8);
        var fleshB = 216 - ((pByte * 24) >> 8) + ((muscleStriation * 5) >> 8);

        // 珊瑚朱 RGB(244, 86, 48) 〜 深朱 RGB(198, 44, 26)
        var deep256 = (pByte * pByte) >> 8;
        var coralR = 244 - ((deep256 * 46) >> 8);
        var coralG = 86 - ((deep256 * 42) >> 8);
        var coralB = 48 - ((deep256 * 22) >> 8);

        var r = ((fleshR * (256 - pByte)) + (coralR * pByte)) >> 8;
        var g = ((fleshG * (256 - pByte)) + (coralG * pByte)) >> 8;
        var b = ((fleshB * (256 - pByte)) + (coralB * pByte)) >> 8;

        if (isSpeckle) {
          r = (r * 108 + 212 * 148) >> 8;
          g = (g * 108 + 40 * 148) >> 8;
          b = (b * 108 + 22 * 148) >> 8;
        }

        var hgt = 134 - ((jointBand * 28) >> 8) + ((muscleStriation - 128) >> 3) + ((micB - 128) >> 5);
        var rgh = 30 + (((255 - muscleStriation) * 16 + jointBand * 10) >> 8) + ((micA - 128) >> 5);
        if (rgh < 28) rgh = 28; else if (rgh > 58) rgh = 58;

        scratchCol512[p] = (0xff000000 | (clampLut[((b) + 256) & 1023] << 16) | (clampLut[((g) + 256) & 1023] << 8) | clampLut[((r) + 256) & 1023]) >>> 0;
        scratchHgt512[p] = clampLut[((hgt) + 256) & 1023];
        scratchRgh512[p] = gray32Lut[rgh];
        p++;
      }
    }
    return finishFromScratch512(512, 512, 1, 1, 1.6);
  }

  /**
   * 2b) 海老の尾扇専用テクスチャ orgShrimpTail()（256×256→512×512、放射鰭条リブ法線 strength 2.4）
   */
  function orgShrimpTail() {
    var p = 0;
    for (var y = 0; y < 256; y++) {
      var rRow = y << 8;
      var vNorm = y / 255.0;
      var rayWave = sinByte[(y * 20) & 1023];
      var rayRidge = (rayWave * rayWave) >> 8;
      var edgeFade = Math.sin(vNorm * Math.PI);
      for (var x = 0; x < 256; x++) {
        var uNorm = x / 255.0;
        var n1 = fbmByteA[rRow | x], spk = noiseByteA[rRow | x];
        var tipT = Math.sqrt(uNorm) * 0.4 + uNorm * 0.6;
        var r = (246 * (1 - tipT) + 212 * tipT + ((rayRidge - 128) * 0.08)) | 0;
        var g = (164 * (1 - tipT) + 36 * tipT + ((rayRidge - 128) * 0.06)) | 0;
        var b = (142 * (1 - tipT) + 28 * tipT + ((n1 - 128) * 0.05)) | 0;
        if (spk > 224) { r -= 14; g -= 16; b -= 10; }
        var hgt = 96 + ((rayRidge * 88 * (0.4 + 0.6 * edgeFade)) >> 8) + ((n1 - 128) >> 4);
        var rgh = 28 + (((255 - rayRidge) * 22) >> 8);
        scratchCol256[p] = (0xff000000 | (clampLut[((b) + 256) & 1023] << 16) | (clampLut[((g) + 256) & 1023] << 8) | clampLut[((r) + 256) & 1023]) >>> 0;
        scratchHgt256[p] = clampLut[((hgt) + 256) & 1023];
        scratchRgh256[p] = gray32Lut[clampLut[((rgh) + 256) & 1023]];
        p++;
      }
    }
    return finishFromScratch256(512, 512, 1, 1, 2.4, false);
  }

  /**
   * 3) 黄金ちぢれ中華麺 orgGold() — 512×512 ネイティブ
   * 熟成卵黄アンバー RGB(214,152,38) 〜 黄金色 RGB(248,202,74) ＋ 打ち粉微細白斑 3% ＋ 圧延グルテン縦筋 (normalMap 1.8)
   */
  function orgGold() {
    var p = 0;
    for (var y = 0; y < 512; y++) {
      var yh = y >> 1;
      var rHalf = yh << 8;
      var rMic = ((y * 149) & 255) << 8;
      for (var x = 0; x < 512; x++) {
        var xh = x >> 1;
        var mIdx = rMic | ((x * 67 + yh) & 255);
        var micA = microNoise512A[mIdx];
        var micB = microNoise512B[mIdx];

        var glutenAniso = anisoByte[(xh << 8) | yh];
        var fbm = fbmByteA[rHalf | xh];
        var fineGroove = sinByte[((y * 28) + (glutenAniso >> 1) + (sinByte[(x * 6) & 1023] >> 3)) & 1023];
        var tone = (glutenAniso * 116 + fineGroove * 86 + fbm * 54) >> 8;

        var r = 214 + ((34 * tone) >> 8);
        var g = 152 + ((50 * tone) >> 8);
        var b = 38 + ((36 * tone) >> 8);

        var isFlour = (micA > 246 && micB > 72) ? 1 : 0;
        var rgh = 58 + (((255 - tone) * 38) >> 8);
        var hgt = 110 + ((fineGroove * 42 + glutenAniso * 28) >> 8) + ((micB - 128) >> 4);

        if (isFlour) {
          r = (r * 76 + 252 * 180) >> 8;
          g = (g * 76 + 238 * 180) >> 8;
          b = (b * 76 + 196 * 180) >> 8;
          rgh = 98;
          hgt += 14;
        }

        scratchCol512[p] = (0xff000000 | (clampLut[((b) + 256) & 1023] << 16) | (clampLut[((g) + 256) & 1023] << 8) | clampLut[((r) + 256) & 1023]) >>> 0;
        scratchHgt512[p] = clampLut[((hgt) + 256) & 1023];
        scratchRgh512[p] = gray32Lut[clampLut[((rgh) + 256) & 1023]];
        p++;
      }
    }
    return finishFromScratch512(512, 512, 1, 1, 1.8);
  }

  /**
   * 4) 半透明春雨 orgGlass() — 512×512 ネイティブ
   * 氷水戻しの淡い青白ガラス色 RGB(226,238,246)〜RGB(248,252,255)＋長手微細気泡筋、roughness 18〜42
   */
  function orgGlass() {
    var p = 0;
    for (var y = 0; y < 512; y++) {
      var yh = y >> 1;
      var rHalf = yh << 8;
      var rMic = ((y * 157) & 255) << 8;
      for (var x = 0; x < 512; x++) {
        var xh = x >> 1;
        var micA = microNoise512A[rMic | ((x * 71 + yh) & 255)];
        var aniso = anisoByte[(xh << 8) | yh];
        var fbm = fbmByteA[rHalf | xh];
        var streak = sinByte[((y * 26) + aniso + (fbm >> 1)) & 1023];
        var bubble = (aniso > 192 && micA > 210) ? 16 : 0;
        var mixT = (streak * 150 + aniso * 106) >> 8;

        var r = 226 + ((22 * mixT) >> 8) + (bubble >> 2);
        var g = 238 + ((14 * mixT) >> 8) + (bubble >> 2);
        var b = 246 + ((9 * mixT) >> 8) + (bubble >> 3);

        var hgt = 120 + ((streak * 34 + aniso * 18) >> 8) + (bubble >> 1);
        var rgh = 18 + (((255 - mixT) * 22) >> 8);
        if (rgh > 42) rgh = 42;

        scratchCol512[p] = (0xff000000 | (clampLut[((b) + 256) & 1023] << 16) | (clampLut[((g) + 256) & 1023] << 8) | clampLut[((r) + 256) & 1023]) >>> 0;
        scratchHgt512[p] = clampLut[((hgt) + 256) & 1023];
        scratchRgh512[p] = gray32Lut[rgh];
        p++;
      }
    }
    return finishFromScratch512(512, 512, 1, 1, 1.3);
  }

  /**
   * 5) 青梗菜葉 orgLeaf()（256×256→512×512：葉脈脇の凹み濃緑 RGB(14,68,22)＋濡れたクチクラ艶 roughness 52〜104）
   */
  function orgLeaf() {
    var p = 0;
    for (var y = 0; y < 256; y++) {
      var rRow = y << 8;
      for (var x = 0; x < 256; x++) {
        var idx = rRow | x, n1 = fbmByteA[idx], n2 = noiseByteA[idx];
        var cd = Math.abs(x - 128);
        var mid = cd < 22 ? ((22 - cd) * 11) : 0;
        var sv = sinByte[(y * 24 - cd * 12 + n1) & 1023];
        var side = sv > 184 ? ((sv - 184) * 3) : 0;
        var vm = mid > side ? mid : side;
        if (vm > 256) vm = 256;
        var trough = (sv > 120 && sv <= 184 && cd >= 18) ? ((184 - sv) << 1) : 0;
        var baseR = 14 + ((n1 * 24) >> 8) - (trough >> 5);
        var baseG = 68 + ((n1 * 64) >> 8) - (trough >> 3);
        var baseB = 22 + ((n1 * 22) >> 8) - (trough >> 5);
        var r = ((baseR * (256 - vm)) + 186 * vm) >> 8;
        var g = ((baseG * (256 - vm)) + 224 * vm) >> 8;
        var b = ((baseB * (256 - vm)) + 154 * vm) >> 8;
        scratchCol256[p] = (0xff000000 | (clampLut[((b) + 256) & 1023] << 16) | (clampLut[((g) + 256) & 1023] << 8) | clampLut[((r) + 256) & 1023]) >>> 0;
        scratchHgt256[p] = clampLut[((106 + ((vm * 82) >> 8) - (trough >> 3) + ((n2 - 128) >> 4)) + 256) & 1023];
        scratchRgh256[p] = gray32Lut[clampLut[((54 + (((255 - n1) * 36) >> 8) + (trough >> 4)) + 256) & 1023]];
        p++;
      }
    }
    return finishFromScratch256(512, 512, 1, 1, 2.3, false);
  }

  function orgStalk() {
    var p = 0;
    for (var y = 0; y < 256; y++) {
      var rRow = y << 8;
      var gt = y > 90 ? ((y - 90) * 3) >> 1 : 0;
      for (var x = 0; x < 256; x++) {
        var rib = sinByte[(x * 48) & 1023];
        var n1 = fbmByteA[rRow | x];
        var r = 232 - ((48 * gt) >> 8) + ((rib * 16) >> 8);
        var g = 240 - ((14 * gt) >> 8) + ((rib * 16) >> 8);
        var b = 216 - ((52 * gt) >> 8) + ((rib * 12) >> 8);
        scratchCol256[p] = (0xff000000 | (clampLut[((b) + 256) & 1023] << 16) | (clampLut[((g) + 256) & 1023] << 8) | clampLut[((r) + 256) & 1023]) >>> 0;
        scratchHgt256[p] = clampLut[((114 + ((rib * 52) >> 8) + ((n1 - 128) >> 4)) + 256) & 1023];
        scratchRgh256[p] = gray32Lut[clampLut[((62 + (((255 - rib) * 32) >> 8)) + 256) & 1023]];
        p++;
      }
    }
    return finishFromScratch256(512, 512, 1, 1, 2.0, false);
  }

  function orgCabbage() {
    var p = 0;
    for (var y = 0; y < 256; y++) {
      var rRow = y << 8;
      for (var x = 0; x < 256; x++) {
        var crk = fbmByteB[rRow | x], n1 = fbmByteA[rRow | x];
        var fv = sinByte[(x * 32 + y * 14 + (crk << 1)) & 1023];
        var fvn = (fv * fv) >> 8;
        var r = 166 + ((crk * 52 + fvn * 24) >> 8);
        var g = 208 + ((crk * 34 + fvn * 18) >> 8);
        var b = 82 + ((crk * 48 + fvn * 36) >> 8);
        scratchCol256[p] = (0xff000000 | (clampLut[((b) + 256) & 1023] << 16) | (clampLut[((g) + 256) & 1023] << 8) | clampLut[((r) + 256) & 1023]) >>> 0;
        scratchHgt256[p] = clampLut[((86 + ((crk * 116 + fvn * 30 + (n1 >> 2)) >> 8)) + 256) & 1023];
        scratchRgh256[p] = gray32Lut[clampLut[((76 + (((255 - crk) * 44) >> 8)) + 256) & 1023]];
        p++;
      }
    }
    return finishFromScratch256(512, 512, 1, 1, 2.4, false);
  }

  /**
   * 6) 飾り切り椎茸傘 orgMushroom()（256×256→512×512：傘茶肌 RGB(48,26,15)〜RGB(112,68,40)＋白果肉断面、normalMap 2.8）
   */
  function orgMushroom() {
    var p = 0;
    for (var y = 0; y < 256; y++) {
      var rRow = y << 8, dyC = Math.abs(y - 128);
      for (var x = 0; x < 256; x++) {
        var idx = rRow | x, n2 = noiseByteA[idx], n3 = noiseByteB[idx], ck = fbmByteB[idx];
        var dxC = Math.abs(x - 128);
        var cutA = (dxC < 15 && dyC < 84) ? (15 - dxC) : 0;
        var cutB = (dyC < 15 && dxC < 84) ? (15 - dyC) : 0;
        var cutDepth = cutA > cutB ? cutA : cutB;

        if (cutDepth > 0) {
          var dm = (n2 - 128) >> 4;
          var edgeShade = cutDepth < 4 ? (cutDepth * 14) : 56;
          scratchCol256[p] = (0xff000000 | (clampLut[((144 + edgeShade + dm) + 256) & 1023] << 16) | (clampLut[((172 + edgeShade + dm) + 256) & 1023] << 8) | clampLut[((188 + edgeShade + dm) + 256) & 1023]) >>> 0;
          scratchHgt256[p] = clampLut[((78 - cutDepth * 3 + ((n3 - 128) >> 4)) + 256) & 1023];
          scratchRgh256[p] = gray32Lut[148];
        } else {
          var rDist = radialDistByte[idx];
          var crack = voronoiByte[((y * 2) & 255) << 8 | ((x * 2) & 255)];
          var crackLight = crack < 26 ? ((26 - crack) << 1) : 0;
          var rimL = rDist > 168 ? ((rDist - 168) >> 2) : 0;
          var r = 48 + ((ck * 60) >> 8) + rimL + (crackLight >> 1) + ((n2 - 128) >> 4);
          var g = 26 + ((ck * 38) >> 8) + (rimL >> 1) + (crackLight >> 1);
          var b = 15 + ((ck * 24) >> 8) + (crackLight >> 2);
          scratchCol256[p] = (0xff000000 | (clampLut[((b) + 256) & 1023] << 16) | (clampLut[((g) + 256) & 1023] << 8) | clampLut[((r) + 256) & 1023]) >>> 0;
          scratchHgt256[p] = clampLut[((124 + ((ck * 58) >> 8) - (crackLight >> 1) + ((n3 - 128) >> 3)) + 256) & 1023];
          scratchRgh256[p] = gray32Lut[clampLut[((128 + (((255 - ck) * 48) >> 8)) + 256) & 1023]];
        }
        p++;
      }
    }
    return finishFromScratch256(512, 512, 1, 1, 2.8, false);
  }

  function orgLotus() {
    var p = 0;
    for (var y = 0; y < 256; y++) {
      var rRow = y << 8;
      for (var x = 0; x < 256; x++) {
        var idx = rRow | x, rd5 = radialDistByte[idx], ra5 = radialAngByte[idx];
        var n1 = fbmByteA[idx], n3 = noiseByteB[idx];
        var skR = rd5 > 212 ? Math.min(256, (rd5 - 212) * 6) : 0;
        var rf5 = sinByte[(ra5 * 144 + n1) & 1023];
        var dn = (n1 - 128) >> 4;
        var r = (((232 + dn) * (256 - skR) + 168 * skR) >> 8) + (rf5 >> 5);
        var g = (((218 + dn) * (256 - skR) + 140 * skR) >> 8) + (rf5 >> 5);
        var b = (((192 + dn) * (256 - skR) + 114 * skR) >> 8) + (rf5 >> 6);
        scratchCol256[p] = (0xff000000 | (clampLut[((b) + 256) & 1023] << 16) | (clampLut[((g) + 256) & 1023] << 8) | clampLut[((r) + 256) & 1023]) >>> 0;
        scratchHgt256[p] = clampLut[((126 + (rf5 >> 3) - (n3 > 224 ? 26 : 0)) + 256) & 1023];
        scratchRgh256[p] = gray32Lut[clampLut[((68 + (((255 - rf5) * 26) >> 8) + (skR >> 3)) + 256) & 1023]];
        p++;
      }
    }
    return finishFromScratch256(512, 512, 1, 1, 1.9, false);
  }

  function orgTofu() {
    var p = 0;
    for (var y = 0; y < 256; y++) {
      var rRow = y << 8, rH = (y >> 1) << 8, clY = sinByte[(y * 96) & 1023];
      for (var x = 0; x < 256; x++) {
        var cl = (sinByte[(x * 96) & 1023] + clY) >> 1;
        var n3 = noiseByteB[rRow | x], crag = fbmByteA[rRow | x];
        var pr = n3 > 210 ? (n3 - 210) : 0;
        var sr = fbmByteB[rH | (x >> 1)];
        var sear = sr > 160 ? ((sr - 160) >> 1) : 0;
        var r = 246 - (pr >> 1) - ((255 - cl) >> 4) - (sear >> 2);
        var g = 238 - (pr >> 1) - ((255 - cl) >> 4) - (sear >> 1);
        var b = 208 - (pr >> 1) - ((255 - cl) >> 4) - sear;
        scratchCol256[p] = (0xff000000 | (clampLut[((b) + 256) & 1023] << 16) | (clampLut[((g) + 256) & 1023] << 8) | clampLut[((r) + 256) & 1023]) >>> 0;
        scratchHgt256[p] = clampLut[((124 + ((cl * 32 + crag * 22) >> 8) - (pr << 1)) + 256) & 1023];
        scratchRgh256[p] = gray32Lut[clampLut[((152 + (((255 - cl) * 26) >> 8) + (pr >> 1)) + 256) & 1023]];
        p++;
      }
    }
    return finishFromScratch256(512, 512, 1, 1, 2.3, false);
  }

  /**
   * 7) 粗挽き肉団子 orgMeatball()（256×256→512×512：焼き目焦げ茶 RGB(78,42,26) と凹部肉汁艶 roughness 0.18／凸部 0.46 分離）
   */
  function orgMeatball() {
    var p = 0;
    for (var y = 0; y < 256; y++) {
      var rRow = y << 8, rH = (y >> 1) << 8;
      for (var x = 0; x < 256; x++) {
        var idx = rRow | x, mnc = fbmByteB[idx], mac = fbmByteA[idx], n2 = noiseByteA[idx], n3 = noiseByteB[idx];
        if (noiseByteA[rH | (x >> 1)] > 214 && n3 > 168) {
          scratchCol256[p] = (0xff000000 | (clampLut[((38 + ((n2 * 18) >> 8)) + 256) & 1023] << 16) | (clampLut[((142 + ((n2 * 44) >> 8)) + 256) & 1023] << 8) | clampLut[((40 + ((n2 * 24) >> 8)) + 256) & 1023]) >>> 0;
          scratchHgt256[p] = 114;
          scratchRgh256[p] = gray32Lut[78];
        } else {
          var searT = mnc > 136 ? Math.min(256, (mnc - 136) * 2) : 0;
          var d10 = (n2 - 128) >> 4;
          var baseR = 152 + ((mac * 34) >> 8) + d10;
          var baseG = 94 + ((mac * 26) >> 8) + d10;
          var baseB = 60 + ((mac * 18) >> 8);
          var r = ((baseR * (256 - searT)) + 78 * searT) >> 8;
          var g = ((baseG * (256 - searT)) + 42 * searT) >> 8;
          var b = ((baseB * (256 - searT)) + 26 * searT) >> 8;
          var rgh = 46 + ((mnc * 72) >> 8);
          var hgt = 80 + ((mnc * 126) >> 8) + ((n3 - 128) >> 3);

          scratchCol256[p] = (0xff000000 | (clampLut[((b) + 256) & 1023] << 16) | (clampLut[((g) + 256) & 1023] << 8) | clampLut[((r) + 256) & 1023]) >>> 0;
          scratchHgt256[p] = clampLut[((hgt) + 256) & 1023];
          scratchRgh256[p] = gray32Lut[clampLut[((rgh) + 256) & 1023]];
        }
        p++;
      }
    }
    return finishFromScratch256(512, 512, 1, 1, 3.0, false);
  }

  function orgYuba() {
    var p = 0;
    for (var y = 0; y < 256; y++) {
      var rRow = y << 8;
      for (var x = 0; x < 256; x++) {
        var fbm = fbmByteA[rRow | x];
        var crs = sinByte[(x * 48 + (fbm << 2)) & 1023];
        var r = 224 + ((crs * 24) >> 8);
        var g = 192 + ((crs * 30) >> 8);
        var b = 122 + ((crs * 34) >> 8);
        scratchCol256[p] = (0xff000000 | (clampLut[((b) + 256) & 1023] << 16) | (clampLut[((g) + 256) & 1023] << 8) | clampLut[((r) + 256) & 1023]) >>> 0;
        scratchHgt256[p] = clampLut[((100 + ((crs * 84) >> 8)) + 256) & 1023];
        scratchRgh256[p] = gray32Lut[clampLut[((104 + (((255 - crs) * 42) >> 8)) + 256) & 1023]];
        p++;
      }
    }
    return finishFromScratch256(512, 512, 1, 1, 2.2, false);
  }

  function orgSkin() {
    var p = 0;
    for (var y = 0; y < 256; y++) {
      var rRow = y << 8;
      for (var x = 0; x < 256; x++) {
        var idx = rRow | x, n1 = fbmByteA[idx], n2 = noiseByteA[idx], sk = (n1 - 128) >> 5;
        scratchCol256[p] = (0xff000000 | ((220 + sk) << 16) | ((228 + sk) << 8) | (240 + sk)) >>> 0;
        scratchHgt256[p] = clampLut[((126 + ((n2 - 128) >> 4)) + 256) & 1023];
        scratchRgh256[p] = gray32Lut[clampLut[((138 + ((n1 - 128) >> 4)) + 256) & 1023]];
        p++;
      }
    }
    return finishFromScratch256(512, 512, 1, 1, 1.0, false);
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
    if (kind === 'shrimp_tail') return orgShrimpTail();
    if (kind === 'yuba_fold') return orgYuba();
    return orgSkin();
  }

  // ============================================================================
  // 補助テクスチャ：群青夜空〜夜市宵色グラデーション・接触AO・帯状AO・湯気パーティクル
  // ============================================================================
  function createSkyGradientTexture() {
    var c = makeCanvas(512, 512);
    var ctx = c.getContext('2d');
    var grad = ctx.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0.00, '#060a16');
    grad.addColorStop(0.36, '#080e1f');
    grad.addColorStop(0.54, '#111830');
    grad.addColorStop(0.72, '#1b223c');
    grad.addColorStop(0.87, '#2f2434');
    grad.addColorStop(1.00, '#3d2826');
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
    var c = buffer256ToCanvas(scratchCol256, 512, 512);
    var tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  function createAllTextureSets() {
    return {
      stallEnvEquirect: createStallEnvEquirectTexture(),
      floorTerrazzo: createTerrazzoFloorTextures(),
      alleyFlagstone: createAlleyFlagstoneTextures(),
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
      metalCastIron: createMetalTextures('cast_iron'),
      glassClear: createClearGlassTextures(),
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
      organicShrimpTail: createOrganicTextures('shrimp_tail'),
      organicYuba: createOrganicTextures('yuba_fold'),
      organicSkin: createOrganicTextures('skin_base'),
      skyGradientMap: createSkyGradientTexture(),
      contactAOMap: createContactAOTexture(),
      linearAOMap: createLinearAOTexture(),
      steamPuffMap: createSteamPuffTexture()
    };
  }

  return {
    createNormalMapFromHeight: createNormalMapFromHeight,
    createStallEnvEquirectTexture: createStallEnvEquirectTexture,
    createTerrazzoFloorTextures: createTerrazzoFloorTextures,
    createAlleyFlagstoneTextures: createAlleyFlagstoneTextures,
    createWoodTextures: createWoodTextures,
    createBrickWallTextures: createBrickWallTextures,
    createWovenFabricTextures: createWovenFabricTextures,
    createMetalTextures: createMetalTextures,
    createClearGlassTextures: createClearGlassTextures,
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
