/**
 * UmatobiTextures - 超高速プロシージャルPBRテクスチャ＆乗算コンタクトAO生成モジュール（v2全面改善版）
 *
 * 改善仕様：
 * - 周期境界中央差分による接空間 normalMap（RGB・リニア色空間）＋広帯域 roughnessMap（リニア）＋ map（sRGB）
 * - 真砂土トラック（1024×1024）：3層粒度構造（明部 #cfa980 〜 轍暗部 #8c6544）＋上位7%石英結晶キラメキ（局所 roughness 0.26〜0.38）＋FBMかすれ石灰白線
 * - 校庭芝生（1024×1024, repeat 52×52）：草束ブレード密度・クローバー群落明暗コントラスト強化
 * - 体操服ニット（512×512）：鹿の子編み目＆布寄れシワ振幅 ±16%（196〜252）、normalStrength 3.2、完全マット粗さ（0.90〜0.97）
 * - 子どもの肌（512×512, repeat 1×1）：塩ビ光沢を排した柔らかいマット肌質（実効 roughness 0.62〜0.78）
 * - 校舎モルタル外壁（512×512）：吹付スタッコ砂粒凹凸（normalStrength 3.1）＋打ち継ぎ目地＋庇下からの経年雨垂れウェザリング（-12%）
 * - 教室連窓（512×512）：暗い室内奥アンカー（#0f1824）＋ガラス部 roughness 0.07 による鮮明な空反射
 * - コンタクトAO（512×512）：MultiplyBlending 専用（外周純白 #ffffff → コア濃暗褐色 #2a221c、alpha=255 不透明、フォグ白浮き完全根絶）
 */
(function (root, factory) {
  root.UmatobiTextures = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var N_SIZE = 512;
  var N_MASK = N_SIZE - 1;
  var rawA = new Float32Array(N_SIZE * N_SIZE);
  var rawB = new Float32Array(N_SIZE * N_SIZE);
  var fbmLow = new Float32Array(N_SIZE * N_SIZE);
  var fbmHigh = new Float32Array(N_SIZE * N_SIZE);
  var sharedHBuf = new Float32Array(1024 * 1024);
  var SIN_LUT = new Float32Array(256);
  for (var _si = 0; _si < 256; _si++) {
    SIN_LUT[_si] = Math.sin((_si / 256.0) * Math.PI * 2.0) * 0.5 + 0.5;
  }

  function buildOctaveGrid(src, cells, outArr, weight, addMode) {
    var step = N_SIZE / cells;
    var invStep = 1.0 / step;
    var cMask = cells - 1;
    var uCurve = new Float32Array(step);
    for (var s = 0; s < step; s++) {
      var t = s * invStep;
      uCurve[s] = t * t * (3.0 - 2.0 * t);
    }

    var strideShift = 9;
    var cellStride = step;
    for (var cy = 0; cy < cells; cy++) {
      var y0 = ((cy * cellStride) & N_MASK) << strideShift;
      var y1 = ((((cy + 1) & cMask) * cellStride) & N_MASK) << strideShift;
      var baseY = cy * step;
      for (var cx = 0; cx < cells; cx++) {
        var x0 = (cx * cellStride) & N_MASK;
        var x1 = (((cx + 1) & cMask) * cellStride) & N_MASK;
        var v00 = src[y0 + x0];
        var v10 = src[y0 + x1];
        var v01 = src[y1 + x0];
        var v11 = src[y1 + x1];
        var dv0 = v10 - v00;
        var dv1 = v11 - v01;
        var baseX = cx * step;

        for (var sy = 0; sy < step; sy++) {
          var ty = uCurve[sy];
          var rowIdx = ((baseY + sy) << strideShift) + baseX;
          var a0 = v00 + (v01 - v00) * ty;
          var da = dv0 + (dv1 - dv0) * ty;
          if (addMode) {
            for (var sx = 0; sx < step; sx++) {
              outArr[rowIdx + sx] += (a0 + da * uCurve[sx]) * weight;
            }
          } else {
            for (var sx2 = 0; sx2 < step; sx2++) {
              outArr[rowIdx + sx2] = (a0 + da * uCurve[sx2]) * weight;
            }
          }
        }
      }
    }
  }

  (function initFastNoiseTables() {
    var total = N_SIZE * N_SIZE;
    for (var i = 0; i < total; i++) {
      var h1 = Math.imul(i * 374761393 + 0x9e3779b9, 0x85ebca6b);
      h1 ^= h1 >>> 13;
      h1 = Math.imul(h1, 0xc2b2ae35);
      h1 ^= h1 >>> 16;
      rawA[i] = (h1 >>> 0) * 2.3283064365386963e-10;

      var h2 = Math.imul(i * 2246822519 + 0x517cc1b7, 0x27d4eb2f);
      h2 ^= h2 >>> 15;
      h2 = Math.imul(h2, 0x165667b1);
      h2 ^= h2 >>> 13;
      rawB[i] = (h2 >>> 0) * 2.3283064365386963e-10;
    }

    buildOctaveGrid(rawA, 8, fbmLow, 0.52, false);
    buildOctaveGrid(rawB, 16, fbmLow, 0.31, true);
    buildOctaveGrid(rawA, 32, fbmLow, 0.17, true);

    buildOctaveGrid(rawB, 32, fbmHigh, 0.50, false);
    buildOctaveGrid(rawA, 64, fbmHigh, 0.32, true);
    buildOctaveGrid(rawB, 128, fbmHigh, 0.18, true);
  })();

  function smoothstep(edge0, edge1, x) {
    var t = (x - edge0) / (edge1 - edge0);
    if (t <= 0.0) return 0.0;
    if (t >= 1.0) return 1.0;
    return t * t * (3.0 - 2.0 * t);
  }

  function configureCanvasTexture(THREE, canvas, repeatX, repeatY, isSRGB, maxAniso) {
    var tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = maxAniso || 8;
    if (isSRGB) {
      if ('colorSpace' in tex && THREE.SRGBColorSpace) {
        tex.colorSpace = THREE.SRGBColorSpace;
      } else if ('encoding' in tex && THREE.sRGBEncoding) {
        tex.encoding = THREE.sRGBEncoding;
      }
    }
    tex.needsUpdate = true;
    return tex;
  }

  function finalizePBRTriplet(THREE, cMap, ctxM, imgM, cRough, ctxR, imgR, width, height, repeatX, repeatY, normalStrength, maxAniso) {
    ctxM.putImageData(imgM, 0, 0);
    ctxR.putImageData(imgR, 0, 0);

    var cNorm = document.createElement('canvas');
    cNorm.width = width;
    cNorm.height = height;
    var ctxN = cNorm.getContext('2d');
    var imgN = ctxN.createImageData(width, height);
    var dN32 = new Uint32Array(imgN.data.buffer);
    var hBuf = sharedHBuf;

    var wm1 = width - 1;
    var hm1 = height - 1;
    for (var y = 0; y < height; y++) {
      var ym1 = (y === 0 ? hm1 : y - 1) * width;
      var yp1 = (y === hm1 ? 0 : y + 1) * width;
      var rowOffset = y * width;

      var du0 = (hBuf[rowOffset + 1] - hBuf[rowOffset + wm1]) * normalStrength;
      var dv0 = (hBuf[ym1] - hBuf[yp1]) * normalStrength;
      var d20 = du0 * du0 + dv0 * dv0;
      var il0 = 255.0 / (2.0 + d20);
      dN32[rowOffset] = 0xff000000 | (((il0 + 127.5) | 0) << 16) | ((Math.max(0, Math.min(255, (-dv0 * il0 + 127.5) | 0))) << 8) | Math.max(0, Math.min(255, (-du0 * il0 + 127.5) | 0));

      for (var x = 1; x < wm1; x++) {
        var p = rowOffset + x;
        var du = (hBuf[p + 1] - hBuf[p - 1]) * normalStrength;
        var dv = (hBuf[ym1 + x] - hBuf[yp1 + x]) * normalStrength;
        var il = 255.0 / (2.0 + du * du + dv * dv);
        var nxB = (-du * il + 127.5) | 0;
        var nyB = (-dv * il + 127.5) | 0;
        var nzB = (il + 127.5) | 0;
        if (nxB < 0) nxB = 0; else if (nxB > 255) nxB = 255;
        if (nyB < 0) nyB = 0; else if (nyB > 255) nyB = 255;
        dN32[p] = 0xff000000 | (nzB << 16) | (nyB << 8) | nxB;
      }

      var duW = (hBuf[rowOffset] - hBuf[rowOffset + wm1 - 1]) * normalStrength;
      var dvW = (hBuf[ym1 + wm1] - hBuf[yp1 + wm1]) * normalStrength;
      var ilW = 255.0 / (2.0 + duW * duW + dvW * dvW);
      dN32[rowOffset + wm1] = 0xff000000 | (((ilW + 127.5) | 0) << 16) | ((Math.max(0, Math.min(255, (-dvW * ilW + 127.5) | 0))) << 8) | Math.max(0, Math.min(255, (-duW * ilW + 127.5) | 0));
    }
    ctxN.putImageData(imgN, 0, 0);

    return {
      map: configureCanvasTexture(THREE, cMap, repeatX, repeatY, true, maxAniso),
      normalMap: configureCanvasTexture(THREE, cNorm, repeatX, repeatY, false, maxAniso),
      roughnessMap: configureCanvasTexture(THREE, cRough, repeatX, repeatY, false, maxAniso)
    };
  }

  function allocMapRough(width, height) {
    var cM = document.createElement('canvas');
    var cR = document.createElement('canvas');
    cM.width = cR.width = width;
    cM.height = cR.height = height;
    var ctxM = cM.getContext('2d');
    var ctxR = cR.getContext('2d');
    var imgM = ctxM.createImageData(width, height);
    var imgR = ctxR.createImageData(width, height);
    return {
      cM: cM,
      cR: cR,
      ctxM: ctxM,
      ctxR: ctxR,
      imgM: imgM,
      imgR: imgR,
      dM32: new Uint32Array(imgM.data.buffer),
      dR32: new Uint32Array(imgR.data.buffer)
    };
  }

  // 1. 校庭真砂土トラック＋石灰白線テクスチャ (1024×1024：3層粒度・石英7%キラメキ・石灰粉かすれ)
  function createClayTrackTexture(THREE, maxAniso) {
    var W = 1024, H = 1024;
    var b = allocMapRough(W, H);
    var hBuf = sharedHBuf;

    var rutV = new Float32Array(H);
    var distEdgeV = new Float32Array(H);
    var distCenterV = new Float32Array(H);
    var rakeV = new Float32Array(H);
    var dashU = new Float32Array(W);
    var y, x;

    for (y = 0; y < H; y++) {
      var v = y / H;
      var r1 = Math.exp(-((v - 0.30) * (v - 0.30)) / 0.0135);
      var r2 = Math.exp(-((v - 0.70) * (v - 0.70)) / 0.0155);
      rutV[y] = Math.min(1.0, r1 * 0.85 + r2 * 1.05);
      var dOut = Math.abs(v - 0.0725);
      var dIn = Math.abs(v - 0.9275);
      distEdgeV[y] = dOut < dIn ? dOut : dIn;
      distCenterV[y] = Math.abs(v - 0.50);
      rakeV[y] = Math.sin(v * 230.0) * 0.022;
    }
    for (x = 0; x < W; x++) {
      var dp = ((x / W) * 3.0) % 1.0;
      dashU[x] = smoothstep(0.05, 0.14, dp) * (1.0 - smoothstep(0.55, 0.64, dp));
    }

    for (y = 0; y < H; y++) {
      var rowOff = y << 10;
      var nRowLow = ((y >> 1) & N_MASK) << 9;
      var nRowHi = (y & N_MASK) << 9;
      var nRowGrit = ((y * 3) & N_MASK) << 9;
      var rBaseV = rutV[y];
      var dEdge = distEdgeV[y];
      var dCen = distCenterV[y];
      var rk = rakeV[y];

      for (x = 0; x < W; x++) {
        var macro = fbmLow[nRowLow + ((x >> 1) & N_MASK)];
        var mid = fbmHigh[nRowHi + (x & N_MASK)];
        var gA = rawA[nRowHi + (x & N_MASK)];
        var gB = rawB[nRowGrit + ((x * 3) & N_MASK)];

        // 第1層：大域の湿り気・踏み固め色ムラ（明部 #cfa980=207,169,128 〜 轍暗部 #8c6544=140,101,68、明度差38%）
        var rut = rBaseV * (0.64 + 0.52 * macro);
        if (rut > 1.0) rut = 1.0;
        var dryLift = (1.0 - rut) * macro;

        var cr = 186.0 + dryLift * 24.0 - rut * 48.0 + (mid - 0.5) * 24.0;
        var cg = 149.0 + dryLift * 22.0 - rut * 48.0 + (mid - 0.5) * 19.0;
        var cb = 112.0 + dryLift * 18.0 - rut * 44.0 + (mid - 0.5) * 15.0;

        // 第2層：中粒の花崗岩風化砂礫（赤茶・黄土・灰白の微細色粒バリエーション）
        if (gB > 0.68) {
          // 灰白長石粒
          var fel = (gB - 0.68) * 28.0;
          cr += fel * 1.05;
          cg += fel * 1.02;
          cb += fel * 0.98;
        } else if (gB < 0.28) {
          // 赤茶・黄土砂粒
          var och = (0.28 - gB) * 32.0;
          cr += och * 0.45;
          cg -= och * 0.28;
          cb -= och * 0.55;
        }

        // 基本は 0.92〜0.99 (235〜253) の超マット真砂土面
        var rough = 248.0 - rut * 11.0 + (0.5 - mid) * 8.0;
        var h = 0.46 - rut * 0.12 + mid * 0.24 + gB * 0.14 + rk;

        // 第3層：太陽光を鋭く反射する石英・雲母結晶粒（上位 7% ピクセルで局所 roughness = 0.26〜0.38 = 66〜97）
        if (gA > 0.93) {
          var qz = (gA - 0.93) * 14.2857;
          var qMix = 0.52 + 0.46 * qz;
          cr += (234.0 - cr) * qMix;
          cg += (216.0 - cg) * qMix;
          cb += (190.0 - cb) * qMix;
          rough = 67.0 + (1.0 - qz) * 30.0;
          h += 0.26 * qz;
        } else if (gA < 0.065) {
          // 黒雲母・小石の影粒
          cr -= 26.0;
          cg -= 22.0;
          cb -= 17.0;
          h -= 0.18;
          rough = 252.0;
        }

        // 石灰白線（外縁・内縁 幅約7cm ＋ 中央破線）：FBMノイズによるエッジ毛羽立ち＋踏み荒らしかすれ（0.70〜1.0）＋roughness 0.99
        if (dEdge < 0.022 || dCen < 0.018) {
          var fray = (mid - 0.5) * 0.0065 + (gB - 0.5) * 0.0032;
          var oEdge = 1.0 - smoothstep(0.0052, 0.0108, dEdge + fray);
          var cDash = (1.0 - smoothstep(0.0042, 0.0092, dCen + fray)) * dashU[x] * 0.92;
          var lineM = oEdge > cDash ? oEdge : cDash;
          if (lineM > 0.01) {
            var scuff = 0.70 + 0.30 * smoothstep(0.22, 0.78, macro * 0.55 + mid * 0.45);
            var powder = lineM * scuff * (0.86 + 0.18 * gA);
            if (powder > 1.0) powder = 1.0;
            var cLum = 240.0 + 10.0 * gA;
            cr += (cLum - cr) * powder;
            cg += (cLum - 1.0 - cg) * powder;
            cb += (cLum - 4.0 - cb) * powder;
            rough += (253.0 - rough) * powder;
            h += 0.09 * powder;
          }
        }

        var pIdx = rowOff + x;
        hBuf[pIdx] = h;
        var ir = cr < 0 ? 0 : (cr > 255 ? 255 : (cr | 0));
        var ig = cg < 0 ? 0 : (cg > 255 ? 255 : (cg | 0));
        var ib = cb < 0 ? 0 : (cb > 255 ? 255 : (cb | 0));
        b.dM32[pIdx] = 0xff000000 | (ib << 16) | (ig << 8) | ir;
        var rv = rough < 0 ? 0 : (rough > 255 ? 255 : (rough | 0));
        b.dR32[pIdx] = 0xff000000 | (rv * 0x010101);
      }
    }

    return finalizePBRTriplet(THREE, b.cM, b.ctxM, b.imgM, b.cR, b.ctxR, b.imgR, W, H, 1, 1, 3.8, maxAniso);
  }

  // 2. 校庭芝生・クローバー草地テクスチャ (1024×1024, repeat 52×52：草束ブレード＆クローバー明暗強化)
  function createMeadowGrassTexture(THREE, maxAniso) {
    var W = 1024, H = 1024;
    var b = allocMapRough(W, H);
    var hBuf = sharedHBuf;

    for (var y = 0; y < H; y++) {
      var rowOff = y << 10;
      var nRowLow = ((y >> 1) & N_MASK) << 9;
      var nRowHi = (y & N_MASK) << 9;
      var nRowB = ((y * 2) & N_MASK) << 9;
      var nRowTuft = ((y * 3) & N_MASK) << 9;

      for (var x = 0; x < W; x++) {
        var patch = fbmLow[nRowLow + ((x >> 1) & N_MASK)];
        var turf = fbmHigh[nRowHi + (x & N_MASK)];
        var tuft = fbmHigh[nRowTuft + ((x * 3) & N_MASK)];
        var bladeA = rawA[nRowHi + (x & N_MASK)];
        var bladeB = rawB[nRowB + ((x * 2) & N_MASK)];

        var clover = turf > 0.58 ? (turf - 0.58) * 2.38 : 0.0;
        var dry = patch < 0.33 ? (0.33 - patch) * 2.25 : 0.0;
        var bladeRidge = (tuft - 0.5) * 28.0 + (bladeA - 0.5) * 24.0;

        // 若草〜濃緑クローバー〜乾いた芝の豊かな明暗差（プラスチックベタ塗り根絶）
        var cr = 86.0 + (patch - 0.5) * 32.0 + bladeRidge * 0.85 + dry * 46.0 - clover * 18.0;
        var cg = 136.0 + (patch - 0.5) * 38.0 + bladeRidge * 1.05 - dry * 12.0 + clover * 10.0;
        var cb = 62.0 + (turf - 0.5) * 20.0 + (bladeB - 0.5) * 16.0 + dry * 14.0 - clover * 6.0;

        // 草株根元の微小自己遮蔽ポケット
        if (tuft < 0.28 && bladeB < 0.35) {
          cr *= 0.80;
          cg *= 0.82;
          cb *= 0.80;
        }

        // シロツメクサの小花粒アクセント
        if (clover > 0.48 && bladeA > 0.948) {
          cr = 232.0;
          cg = 236.0;
          cb = 222.0;
        }

        var pIdx = rowOff + x;
        hBuf[pIdx] = 0.28 + turf * 0.26 + tuft * 0.22 + bladeA * 0.22 + bladeB * 0.12 - dry * 0.16;
        var ir = cr < 0 ? 0 : (cr > 255 ? 255 : (cr | 0));
        var ig = cg < 0 ? 0 : (cg > 255 ? 255 : (cg | 0));
        var ib = cb < 0 ? 0 : (cb > 255 ? 255 : (cb | 0));
        b.dM32[pIdx] = 0xff000000 | (ib << 16) | (ig << 8) | ir;
        var rv = (176.0 + (1.0 - bladeA * 0.62 - clover * 0.28) * 74.0) | 0;
        if (rv < 172) rv = 172; else if (rv > 252) rv = 252;
        b.dR32[pIdx] = 0xff000000 | (rv * 0x010101);
      }
    }

    return finalizePBRTriplet(THREE, b.cM, b.ctxM, b.imgM, b.cR, b.ctxR, b.imgR, W, H, 52, 52, 3.9, maxAniso);
  }

  // 3. 体育用エステル帆布マット (512×512, 二重ステッチ溝＆四隅耳当てパッチ＆鈍い帆布面ハイライト)
  function createGymMatCanvasTexture(THREE, maxAniso) {
    var W = 512, H = 512;
    var b = allocMapRough(W, H);
    var hBuf = sharedHBuf;

    var warpT = new Float32Array(W);
    var edgeT = new Float32Array(W);
    for (var i = 0; i < W; i++) {
      warpT[i] = Math.sin((i + 0.5) * Math.PI * 0.5) * 0.5 + 0.5;
      var u = i / W;
      edgeT[i] = u < 0.5 ? u : 1.0 - u;
    }

    for (var y = 0; y < H; y++) {
      var rowOff = y << 9;
      var weft = warpT[y];
      var eV = edgeT[y];
      for (var x = 0; x < W; x++) {
        var weaveCrest = (((x >> 1) + (y >> 1)) & 1) ? warpT[x] : weft;
        var wrinkle = fbmLow[((y * 2) & N_MASK) << 9 | ((x * 2) & N_MASK)];

        var eU = edgeT[x];
        var edgeDist = eU < eV ? eU : eV;
        var earPatch = 0.0;
        if (eU < 0.15 && eV < 0.15) {
          var cornerR2 = eU * eU + eV * eV;
          if (cornerR2 < 0.022) earPatch = cornerR2 < 0.018 ? 1.0 : (0.022 - cornerR2) * 250.0;
        }
        var isStitch = (edgeDist > 0.0505 && edgeDist < 0.0615) || (edgeDist > 0.0665 && edgeDist < 0.0775);
        var base = 224.0 + (weaveCrest - 0.5) * 24.0 + (wrinkle - 0.5) * 22.0;
        var cr = base * 0.98, cg = base * 0.99, cb = base;
        var rough = 162.0 - weaveCrest * 78.0 + (0.5 - wrinkle) * 18.0;
        var h = 0.52 + weaveCrest * 0.26 + (wrinkle - 0.5) * 0.18;

        if (earPatch > 0.01) {
          cr += (122.0 - cr) * earPatch;
          cg += (138.0 - cg) * earPatch;
          cb += (170.0 - cb) * earPatch;
          h += 0.16 * earPatch;
          rough += (116.0 - rough) * earPatch;
        }
        if (isStitch) {
          if (((x + y) & 6) < 4) {
            cr += 26.0; cg += 26.0; cb += 28.0; h -= 0.10; rough = 200.0;
          } else {
            cr *= 0.65; cg *= 0.65; cb *= 0.70; h -= 0.30; rough = 222.0;
          }
        }

        var pIdx = rowOff + x;
        hBuf[pIdx] = h;
        var ir = cr < 0 ? 0 : (cr > 255 ? 255 : (cr | 0));
        var ig = cg < 0 ? 0 : (cg > 255 ? 255 : (cg | 0));
        var ib = cb < 0 ? 0 : (cb > 255 ? 255 : (cb | 0));
        b.dM32[pIdx] = 0xff000000 | (ib << 16) | (ig << 8) | ir;
        var rv = rough < 0 ? 0 : (rough > 255 ? 255 : (rough | 0));
        b.dR32[pIdx] = 0xff000000 | (rv * 0x010101);
      }
    }

    return finalizePBRTriplet(THREE, b.cM, b.ctxM, b.imgM, b.cR, b.ctxR, b.imgR, W, H, 1, 1, 3.0, maxAniso);
  }

  // 4. 体操服ニット＆ハーフパンツ布地 (512×512：鹿の子編み目＆布寄れシワ振幅 ±16% [196..252], normalStrength 3.2, 完全マット粗さ)
  function createWovenFabricTexture(THREE, maxAniso) {
    var W = 512, H = 512;
    var b = allocMapRough(W, H);
    var hBuf = sharedHBuf;

    var sinHalf = new Float32Array(W + 4);
    for (var i = 0; i < W + 4; i++) {
      sinHalf[i] = Math.sin(i * Math.PI * 0.5) * 0.5 + 0.5;
    }

    for (var y = 0; y < H; y++) {
      var rowOff = y << 9;
      var shift = ((y >> 2) & 1) * 2;
      var ky = sinHalf[y] * 0.38;
      var diagRow = ((y * 2) & N_MASK) << 9;
      for (var x = 0; x < W; x++) {
        var knit = sinHalf[x + shift] * 0.62 + ky; // 0..1 鹿の子ピケ編み目
        var softFold = fbmLow[rowOff + x];
        var microYarn = fbmHigh[diagRow + (x & N_MASK)];
        var foldWave = SIN_LUT[(((x * 3 + (y >> 1)) + ((softFold * 165.0) | 0)) & 255)];

        // 明度振幅 ±16%（196〜252）：編み目の陰影と布の自然な寄れシワを鮮明化
        var lum = 224.0 + (knit - 0.5) * 30.0 + (foldWave - 0.5) * 18.0 + (softFold - 0.5) * 12.0 + (microYarn - 0.5) * 8.0;
        if (lum < 196.0) lum = 196.0;
        else if (lum > 252.0) lum = 252.0;

        var pIdx = rowOff + x;
        hBuf[pIdx] = 0.28 + knit * 0.38 + foldWave * 0.24 + softFold * 0.14;
        var ir = lum | 0;
        var ig = (lum * 0.994) | 0;
        var ib = (lum * 0.982) | 0;
        b.dM32[pIdx] = 0xff000000 | (ib << 16) | (ig << 8) | ir;
        // material.roughness=0.97 と乗算して実効 0.90〜0.97 の完全マット綿布にする
        var rv = (238.0 + (1.0 - knit * 0.7 - foldWave * 0.3) * 17.0) | 0;
        if (rv < 236) rv = 236; else if (rv > 255) rv = 255;
        b.dR32[pIdx] = 0xff000000 | (rv * 0x010101);
      }
    }

    return finalizePBRTriplet(THREE, b.cM, b.ctxM, b.imgM, b.cR, b.ctxR, b.imgR, W, H, 4, 4, 3.2, maxAniso);
  }

  // 5. 樹葉クラスター＆葉脈テクスチャ (512×512)
  function createFoliageTexture(THREE, maxAniso) {
    var W = 512, H = 512;
    var b = allocMapRough(W, H);
    var hBuf = sharedHBuf;

    for (var y = 0; y < H; y++) {
      var rowOff = y << 9;
      var vTerm = (y / H) * 14.0;
      for (var x = 0; x < W; x++) {
        var cluster = fbmLow[rowOff + x];
        var leaves = fbmHigh[rowOff + x];
        var vein = Math.abs(SIN_LUT[(((x * 9) + ((vTerm * 128.0 + cluster * 256.0) | 0)) & 255)] * 2.0 - 1.0);
        var micro = rawA[rowOff + x];

        var pIdx = rowOff + x;
        hBuf[pIdx] = 0.20 + leaves * 0.48 + cluster * 0.24 - vein * 0.12 + micro * 0.08;
        var cr = (58.0 + cluster * 46.0 + leaves * 32.0) | 0;
        var cg = (112.0 + cluster * 54.0 + leaves * 44.0 + (1.0 - vein) * 12.0) | 0;
        var cb = (48.0 + cluster * 26.0 + leaves * 18.0) | 0;
        b.dM32[pIdx] = 0xff000000 | (Math.min(255, cb) << 16) | (Math.min(255, cg) << 8) | Math.min(255, cr);
        var rv = (192.0 + (1.0 - leaves) * 44.0 + vein * 16.0) | 0;
        if (rv > 252) rv = 252;
        b.dR32[pIdx] = 0xff000000 | (rv * 0x010101);
      }
    }

    return finalizePBRTriplet(THREE, b.cM, b.ctxM, b.imgM, b.cR, b.ctxR, b.imgR, W, H, 3, 3, 4.0, maxAniso);
  }

  // 6. 子どもの肌専用テクスチャ (512×512, repeat 1×1：塩ビテカリを消した柔らかいマット肌 roughness 0.62〜0.80)
  function createCharacterSkinTexture(THREE, maxAniso) {
    var W = 512, H = 512;
    var b = allocMapRough(W, H);
    var hBuf = sharedHBuf;

    for (var i = 0; i < W * H; i++) {
      var soft = fbmLow[i];
      var pore = fbmHigh[i];
      var lum = 240.0 + (soft - 0.5) * 10.0 + (pore - 0.5) * 6.0;
      hBuf[i] = 0.48 + pore * 0.16 + soft * 0.12;
      var ir = lum > 255 ? 255 : (lum | 0);
      var ig = (lum * 0.972) | 0;
      var ib = (lum * 0.952) | 0;
      b.dM32[i] = 0xff000000 | (ib << 16) | (ig << 8) | ir;
      // material.roughness=0.76 と乗算して実効 roughness 0.62〜0.76 (マップ単体も 0.81〜1.0) を実現
      var rv = (208.0 + (1.0 - soft * 0.65 - pore * 0.35) * 47.0) | 0;
      if (rv < 208) rv = 208; else if (rv > 255) rv = 255;
      b.dR32[i] = 0xff000000 | (rv * 0x010101);
    }

    return finalizePBRTriplet(THREE, b.cM, b.ctxM, b.imgM, b.cR, b.ctxR, b.imgR, W, H, 1, 1, 0.85, maxAniso);
  }

  // 7. 運動靴メッシュアッパー＆ゴムソール専用テクスチャ (512×512)
  function createShoeRubberTexture(THREE, maxAniso) {
    var W = 512, H = 512;
    var b = allocMapRough(W, H);
    var hBuf = sharedHBuf;

    var poreSin = new Float32Array(W);
    var treadSin = new Float32Array(W);
    for (var i = 0; i < W; i++) {
      poreSin[i] = Math.sin(i * Math.PI * 0.5);
      treadSin[i] = Math.sin((i / W) * Math.PI * 32.0) * 0.5 + 0.5;
    }

    for (var y = 0; y < H; y++) {
      var rowOff = y << 9;
      var isRubber = (y < (H * 0.28));
      var py = poreSin[y];
      for (var x = 0; x < W; x++) {
        var lum, rough, h;
        if (isRubber) {
          var tr = treadSin[x];
          lum = 240.0 + (tr - 0.5) * 14.0;
          rough = 135.0 + (1.0 - tr) * 24.0;
          h = 0.55 + tr * 0.24;
        } else {
          var md = poreSin[x] * py;
          if (md < 0.0) md = 0.0;
          var gr = fbmHigh[rowOff + x];
          lum = 236.0 - md * 28.0 + (gr - 0.5) * 12.0;
          rough = 196.0 + md * 42.0;
          h = 0.52 - md * 0.30 + gr * 0.09;
        }
        var pIdx = rowOff + x;
        hBuf[pIdx] = h;
        b.dM32[pIdx] = 0xff000000 | (((lum * 0.98) | 0) << 16) | (((lum * 0.99) | 0) << 8) | (lum | 0);
        var rv = rough | 0;
        b.dR32[pIdx] = 0xff000000 | (rv * 0x010101);
      }
    }

    return finalizePBRTriplet(THREE, b.cM, b.ctxM, b.imgM, b.cR, b.ctxR, b.imgR, W, H, 3, 3, 2.8, maxAniso);
  }

  // 8. 校舎外壁吹付モルタル壁テクスチャ (512×512：スタッコ砂粒凹凸 normalStrength 3.1 ＋ 打ち継ぎ目地 ＋ 経年雨垂れ -12%)
  function createConcreteWallTexture(THREE, maxAniso) {
    var W = 512, H = 512;
    var b = allocMapRough(W, H);
    var hBuf = sharedHBuf;

    for (var y = 0; y < H; y++) {
      var rowOff = y << 9;
      var vFrac = y / H;
      var panelV = (vFrac * 3.0) % 1.0;
      var jV = Math.abs(panelV - 0.5) < 0.0085;
      var streakRow = ((y >> 3) & N_MASK) << 9;
      // パネル上端・目地直下から下へ薄く伸びる経年雨垂れエンベロープ
      var dripEnv = Math.exp(-panelV * 4.2) * 0.72 + Math.exp(-vFrac * 2.8) * 0.45;

      for (var x = 0; x < W; x++) {
        var stucco = fbmHigh[rowOff + x];
        var macro = fbmLow[rowOff + x];
        var grit = rawA[rowOff + x];
        var streakNoise = fbmLow[streakRow + ((x * 5) & N_MASK)];
        var fineStreak = fbmHigh[streakRow + ((x * 7) & N_MASK)];
        var jU = Math.abs((((x / W) * 2.0) % 1.0) - 0.5) < 0.0075;
        var joint = (jU || jV) ? 1.0 : 0.0;

        // 経年雨垂れ筋（最大約 -12% 明度減衰）
        var dripFactor = dripEnv * Math.max(0.0, streakNoise * 0.7 + fineStreak * 0.5 - 0.36);
        var dripDark = Math.min(28.0, dripFactor * 34.0);

        var base = 230.0 + (macro - 0.5) * 16.0 + (stucco - 0.5) * 15.0 + (grit - 0.5) * 10.0 - dripDark - joint * 32.0;
        if (base < 145.0) base = 145.0; else if (base > 248.0) base = 248.0;

        var pIdx = rowOff + x;
        hBuf[pIdx] = 0.52 + stucco * 0.25 + grit * 0.16 - joint * 0.36;
        b.dM32[pIdx] = 0xff000000 | (((base * 0.952) | 0) << 16) | (((base * 0.984) | 0) << 8) | (base | 0);
        var rv = (232.0 + (1.0 - stucco) * 22.0) | 0;
        if (rv > 254) rv = 254;
        b.dR32[pIdx] = 0xff000000 | (rv * 0x010101);
      }
    }

    return finalizePBRTriplet(THREE, b.cM, b.ctxM, b.imgM, b.cR, b.ctxR, b.imgR, W, H, 4, 2, 3.1, maxAniso);
  }

  // 9. 校舎・体育館 アルミサッシ連窓（深い室内暗部アンカー #0f1824 ＋ 空反射ガラス roughness 0.07 ＋ カーテン端）(512×512)
  function createSchoolWindowTexture(THREE, maxAniso) {
    var W = 512, H = 512;
    var b = allocMapRough(W, H);
    var dM = b.imgM.data, dR = b.imgR.data, hBuf = sharedHBuf;

    var colMullion = new Uint8Array(W);
    var colBorder = new Uint8Array(W);
    var colCurtain = new Uint8Array(W);
    for (var xi = 0; xi < W; xi++) {
      var u0 = xi / W;
      if (u0 < 0.036 || u0 > 0.964) colBorder[xi] = 1;
      var pU = (u0 - 0.036) / 0.928;
      if (Math.abs(pU - 0.25) < 0.014 || Math.abs(pU - 0.50) < 0.020 || Math.abs(pU - 0.75) < 0.014) colMullion[xi] = 1;
      if (pU < 0.105 || pU > 0.885 || Math.abs(pU - 0.48) < 0.042) colCurtain[xi] = 1;
    }
    for (var y = 0; y < H; y++) {
      var rowOff = y << 9;
      var v = y / H;
      var vBorder = (v < 0.046 || v > 0.954);
      var hSash = (vBorder || Math.abs(v - 0.28) < 0.021 || Math.abs(v - 0.62) < 0.013);
      var skyGrad = Math.max(0.0, 1.0 - v * 1.28);

      for (var x = 0; x < W; x++) {
        var borderOuter = (colBorder[x] === 1 || vBorder);
        var mullion = (colMullion[x] === 1);

        var pIdx = rowOff + x;
        var idx = pIdx << 2;

        if (borderOuter || hSash || mullion) {
          var sh = ((x + y) & 15) * 0.55;
          dM[idx] = (192 + sh) | 0;
          dM[idx + 1] = (198 + sh) | 0;
          dM[idx + 2] = (205 + sh) | 0;
          dM[idx + 3] = 255;
          hBuf[pIdx] = borderOuter ? 0.90 : 0.76;
          dR[idx] = dR[idx + 1] = dR[idx + 2] = 74;
          dR[idx + 3] = 255;
        } else {
          // 教室室内奥の深い暗部アンカー #0f1824 (RGB 15, 24, 36) ＋ 上部のほのかな青空映り込み
          var roomD = fbmLow[rowOff + x];
          var cr = 13.0 + skyGrad * 20.0 + roomD * 5.0;
          var cg = 21.0 + skyGrad * 34.0 + roomD * 7.0;
          var cb = 33.0 + skyGrad * 52.0 + roomD * 9.0;

          if (v > 0.30 && colCurtain[x] === 1) {
            var pleat = ((x >> 2) & 1) ? 0.72 : 0.28;
            var cMix = 0.44 + 0.20 * pleat;
            cr = cr * (1.0 - cMix) + (186.0 + pleat * 26.0) * cMix;
            cg = cg * (1.0 - cMix) + (202.0 + pleat * 22.0) * cMix;
            cb = cb * (1.0 - cMix) + (216.0 + pleat * 18.0) * cMix;
          }

          var dDiag = ((x * 0.0013671875) + v * 0.5) - 0.46;
          if (Math.abs(dDiag) < 0.11) {
            var gl = (1.0 - Math.abs(dDiag) / 0.11) * 0.22;
            cr += gl * 96.0;
            cg += gl * 118.0;
            cb += gl * 142.0;
          }

          dM[idx] = cr | 0;
          dM[idx + 1] = cg | 0;
          dM[idx + 2] = cb | 0;
          dM[idx + 3] = 255;
          hBuf[pIdx] = 0.20;
          // ガラス部 roughness = 18/255 ≈ 0.07（PMREMの青空と積雲をくっきり映し込む）
          dR[idx] = dR[idx + 1] = dR[idx + 2] = 18;
          dR[idx + 3] = 255;
        }
      }
    }

    return finalizePBRTriplet(THREE, b.cM, b.ctxM, b.imgM, b.cR, b.ctxR, b.imgR, W, H, 1, 1, 2.7, maxAniso);
  }

  // 10. 天然木目・樹皮テクスチャ (512×512)
  function createWoodGrainTexture(THREE, maxAniso) {
    var W = 512, H = 512;
    var b = allocMapRough(W, H);
    var hBuf = sharedHBuf;

    for (var y = 0; y < H; y++) {
      var rowOff = y << 9;
      for (var x = 0; x < W; x++) {
        var warp = fbmLow[rowOff + x] * 0.20;
        var bark = fbmHigh[rowOff + ((x * 2) & N_MASK)];
        var ridge = SIN_LUT[(((x * 7) + ((warp * 2048.0) | 0)) & 255)];
        var tone = ridge * 0.54 + bark * 0.46;

        var pIdx = rowOff + x;
        hBuf[pIdx] = 0.22 + ridge * 0.40 + bark * 0.36;
        b.dM32[pIdx] = 0xff000000 | (((56.0 + tone * 30.0) | 0) << 16) | (((80.0 + tone * 44.0) | 0) << 8) | ((110.0 + tone * 58.0) | 0);
        var rv = (204.0 + (1.0 - tone) * 44.0) | 0;
        b.dR32[pIdx] = 0xff000000 | (rv * 0x010101);
      }
    }

    return finalizePBRTriplet(THREE, b.cM, b.ctxM, b.imgM, b.cR, b.ctxR, b.imgR, W, H, 2, 2, 3.1, maxAniso);
  }

  // 11. 自然花崗岩・縁石骨材テクスチャ (512×512)
  function createNaturalRockTexture(THREE, maxAniso) {
    var W = 512, H = 512;
    var b = allocMapRough(W, H);
    var hBuf = sharedHBuf;

    for (var i = 0; i < W * H; i++) {
      var macro = fbmLow[i];
      var crystal = fbmHigh[i];
      var speck = rawA[i];
      var mica = speck > 0.89 ? 26.0 : (speck < 0.11 ? -24.0 : 0.0);
      var base = 166.0 + (macro - 0.5) * 38.0 + (crystal - 0.5) * 26.0 + mica;

      hBuf[i] = 0.36 + crystal * 0.38 + (mica > 0 ? 0.16 : 0.0);
      b.dM32[i] = 0xff000000 | (((base * 0.96) | 0) << 16) | (((base * 0.99) | 0) << 8) | (Math.min(255, (base * 1.01) | 0));
      var rv = (194.0 + (1.0 - macro) * 48.0 - (mica > 0 ? 48.0 : 0.0)) | 0;
      b.dR32[i] = 0xff000000 | (rv * 0x010101);
    }

    return finalizePBRTriplet(THREE, b.cM, b.ctxM, b.imgM, b.cR, b.ctxR, b.imgR, W, H, 2, 2, 3.2, maxAniso);
  }

  // 12. ヘアライン金属＆塗装鋼板テクスチャ (512×512)
  function createBrushedMetalTexture(THREE, maxAniso) {
    var W = 512, H = 512;
    var b = allocMapRough(W, H);
    var hBuf = sharedHBuf;

    for (var y = 0; y < H; y++) {
      var rowOff = y << 9;
      var sRow = ((y * 4) & N_MASK) << 9;
      for (var x = 0; x < W; x++) {
        var streak = fbmHigh[sRow + (x >> 2)];
        var fine = rawB[rowOff + (x >> 2)];
        var val = 218.0 + (streak - 0.5) * 24.0 + (fine - 0.5) * 14.0;

        var pIdx = rowOff + x;
        hBuf[pIdx] = 0.45 + streak * 0.22 + fine * 0.12;
        var iv = val | 0;
        b.dM32[pIdx] = 0xff000000 | ((Math.min(255, (val * 1.02) | 0)) << 16) | (iv << 8) | iv;
        // material.roughness=0.22 と乗算して 0.18〜0.22 のシャープな空反射を生む
        var rv = (206.0 + (1.0 - streak) * 48.0) | 0;
        if (rv > 255) rv = 255;
        b.dR32[pIdx] = 0xff000000 | (rv * 0x010101);
      }
    }

    return finalizePBRTriplet(THREE, b.cM, b.ctxM, b.imgM, b.cR, b.ctxR, b.imgR, W, H, 2, 2, 1.5, maxAniso);
  }

  // 13. 体育館折板スレート屋根＆住宅瓦リブテクスチャ (512×512)
  function createSlateRoofTexture(THREE, maxAniso) {
    var W = 512, H = 512;
    var b = allocMapRough(W, H);
    var hBuf = sharedHBuf;

    var ribX = new Float32Array(W);
    for (var i = 0; i < W; i++) {
      ribX[i] = Math.sin((i / W) * Math.PI * 16.0);
    }

    for (var y = 0; y < H; y++) {
      var rowOff = y << 9;
      var lap = (((y / H) * 6.0) % 1.0) < 0.06 ? -20.0 : 0.0;
      for (var x = 0; x < W; x++) {
        var rib = ribX[x];
        var ribCrest = rib > 0.55 ? 20.0 : (rib < -0.55 ? -11.0 : 0.0);
        var weath = fbmLow[rowOff + x];
        var val = 206.0 + ribCrest + lap + (weath - 0.5) * 20.0;

        var pIdx = rowOff + x;
        hBuf[pIdx] = 0.48 + rib * 0.28 + (lap < 0 ? -0.20 : 0.0);
        b.dM32[pIdx] = 0xff000000 | ((val | 0) << 16) | (((val * 0.99) | 0) << 8) | ((val * 0.96) | 0);
        var rv = (168.0 + (1.0 - weath) * 54.0) | 0;
        b.dR32[pIdx] = 0xff000000 | (rv * 0x010101);
      }
    }

    return finalizePBRTriplet(THREE, b.cM, b.ctxM, b.imgM, b.cR, b.ctxR, b.imgR, W, H, 8, 3, 3.2, maxAniso);
  }

  // 14. ビオトープ観察池の水面さざ波テクスチャ (512×512)
  function createRippledWaterTexture(THREE, maxAniso) {
    var W = 512, H = 512;
    var b = allocMapRough(W, H);
    var hBuf = sharedHBuf;

    for (var y = 0; y < H; y++) {
      var rowOff = y << 9;
      var row2 = ((y + 210) & N_MASK) << 9;
      for (var x = 0; x < W; x++) {
        var w1 = fbmLow[rowOff + x];
        var w2 = fbmLow[row2 + ((x + 138) & N_MASK)];
        var cRaw = 1.0 - Math.abs(w1 - w2) * 3.2;
        var caustic = cRaw > 0.0 ? cRaw * cRaw : 0.0;

        var pIdx = rowOff + x;
        hBuf[pIdx] = 0.5 + (w1 - w2) * 0.45 + caustic * 0.14;
        b.dM32[pIdx] = 0xff000000 | (((98.0 + caustic * 64.0 + w2 * 24.0) | 0) << 16) | (((86.0 + caustic * 68.0 + w1 * 22.0) | 0) << 8) | ((34.0 + caustic * 54.0 + w1 * 16.0) | 0);
        var rv = (24.0 + (1.0 - caustic) * 28.0) | 0;
        b.dR32[pIdx] = 0xff000000 | (rv * 0x010101);
      }
    }

    return finalizePBRTriplet(THREE, b.cM, b.ctxM, b.imgM, b.cR, b.ctxR, b.imgR, W, H, 3, 3, 2.6, maxAniso);
  }

  // 15. ゴール網・防球フェンス用の菱形メッシュ透過テクスチャ (256×256)
  function createNetMeshTexture(THREE, maxAniso) {
    var size = 256;
    var canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    var ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, size, size);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    for (var i = -size; i <= size * 2; i += 32) {
      ctx.moveTo(i, 0);
      ctx.lineTo(i + size, size);
      ctx.moveTo(i + size, 0);
      ctx.lineTo(i, size);
    }
    ctx.stroke();
    return configureCanvasTexture(THREE, canvas, 1, 1, true, maxAniso);
  }

  // 16. キャラクター足元専用 2点靴底コア乗算Contact AO (512×512：外周 #ffffff → コア #2a221c, alpha=255)
  function createContactCharAOTexture(THREE) {
    var size = 512;
    var canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    var ctx = canvas.getContext('2d');
    var img = ctx.createImageData(size, size);
    var d32 = new Uint32Array(img.data.buffer);
    var inv = 2.0 / size;

    var lx2T = new Float32Array(size);
    var rx2T = new Float32Array(size);
    var bx2T = new Float32Array(size);
    for (var i = 0; i < size; i++) {
      var nx = (i + 0.5) * inv - 1.0;
      bx2T[i] = nx * nx * 1.18;
      var lx = (nx + 0.24) / 0.21;
      var rx = (nx - 0.24) / 0.21;
      lx2T[i] = lx * lx;
      rx2T[i] = rx * rx;
    }

    for (var y = 0; y < size; y++) {
      var ny = (y + 0.5) * inv - 1.0;
      var by2 = ny * ny * 1.42;
      var sy2 = (ny / 0.34) * (ny / 0.34);
      var rowOff = y << 9;
      var isEdgeY = (y < 2 || y >= size - 2);
      for (var x = 0; x < size; x++) {
        if (isEdgeY || x < 2 || x >= size - 2) {
          d32[rowOff + x] = 0xffffffff;
          continue;
        }
        var rBroad2 = bx2T[x] + by2;
        var broadA = rBroad2 < 1.0 ? (1.0 - rBroad2) * (1.0 - rBroad2) * 0.36 : 0.0;

        var dL2 = lx2T[x] + sy2;
        var dR2 = rx2T[x] + sy2;
        var minC2 = dL2 < dR2 ? dL2 : dR2;
        var coreA = minC2 < 1.0 ? (1.0 - minC2) * (1.0 - minC2) * 0.88 : 0.0;

        var occ = broadA + coreA * 0.84;
        if (occ > 1.0) occ = 1.0;

        // 外周 RGB(255,255,255) → 接地コア RGB(42,34,28) (#2a221c) へ補間
        var cr = (255.0 - (255.0 - 42.0) * occ) | 0;
        var cg = (255.0 - (255.0 - 34.0) * occ) | 0;
        var cb = (255.0 - (255.0 - 28.0) * occ) | 0;
        d32[rowOff + x] = 0xff000000 | (cb << 16) | (cg << 8) | cr;
      }
    }
    ctx.putImageData(img, 0, 0);
    var tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  // 17. 角丸矩形SDF 乗算Contact AO (512×512：外周 #ffffff → コア #2a221c, alpha=255)
  function createRoundedRectAOTexture(THREE, halfW, halfH, cornerR, falloff, maxOcc) {
    var size = 512;
    var canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    var ctx = canvas.getContext('2d');
    var img = ctx.createImageData(size, size);
    var d32 = new Uint32Array(img.data.buffer);
    var inv = 2.0 / size;
    var invFall = 1.0 / falloff;
    var bx = halfW - cornerR;
    var by = halfH - cornerR;

    var qx2T = new Float32Array(size);
    var qxT = new Float32Array(size);
    for (var i = 0; i < size; i++) {
      var px = Math.abs((i + 0.5) * inv - 1.0);
      var qx = px > bx ? px - bx : 0.0;
      qxT[i] = qx;
      qx2T[i] = qx * qx;
    }

    for (var y = 0; y < size; y++) {
      var py = Math.abs((y + 0.5) * inv - 1.0);
      var qy = py > by ? py - by : 0.0;
      var qy2 = qy * qy;
      var rowOff = y << 9;
      var isEdgeY = (y < 2 || y >= size - 2);
      for (var x = 0; x < size; x++) {
        if (isEdgeY || x < 2 || x >= size - 2) {
          d32[rowOff + x] = 0xffffffff;
          continue;
        }
        var qx2 = qxT[x];
        var outD = (qx2 === 0.0 ? qy : (qy === 0.0 ? qx2 : Math.sqrt(qx2T[x] + qy2))) - cornerR;
        var t = outD > 0.0 ? outD * invFall : 0.0;
        var occ = t < 1.0 ? (1.0 - t) * (1.0 - t) * maxOcc : 0.0;

        var cr = (255.0 - (255.0 - 42.0) * occ) | 0;
        var cg = (255.0 - (255.0 - 34.0) * occ) | 0;
        var cb = (255.0 - (255.0 - 28.0) * occ) | 0;
        d32[rowOff + x] = 0xff000000 | (cb << 16) | (cg << 8) | cr;
      }
    }
    ctx.putImageData(img, 0, 0);
    var tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  function createAllTextures(THREE, maxAnisotropy) {
    var aniso = maxAnisotropy || 8;
    var charAO = createContactCharAOTexture(THREE);
    var matAO = createRoundedRectAOTexture(THREE, 0.76, 0.74, 0.16, 0.22, 0.92);
    var boxAO = createRoundedRectAOTexture(THREE, 0.78, 0.78, 0.10, 0.20, 0.86);

    return {
      clayTrack: createClayTrackTexture(THREE, aniso),
      meadowGrass: createMeadowGrassTexture(THREE, aniso),
      gymMatCanvas: createGymMatCanvasTexture(THREE, aniso),
      wovenFabric: createWovenFabricTexture(THREE, aniso),
      foliage: createFoliageTexture(THREE, aniso),
      characterSkin: createCharacterSkinTexture(THREE, aniso),
      shoeRubber: createShoeRubberTexture(THREE, aniso),
      concreteWall: createConcreteWallTexture(THREE, aniso),
      schoolWindow: createSchoolWindowTexture(THREE, aniso),
      woodGrain: createWoodGrainTexture(THREE, aniso),
      naturalRock: createNaturalRockTexture(THREE, aniso),
      brushedMetal: createBrushedMetalTexture(THREE, aniso),
      slateRoof: createSlateRoofTexture(THREE, aniso),
      rippledWater: createRippledWaterTexture(THREE, aniso),
      netMesh: createNetMeshTexture(THREE, aniso),
      contactCharAO: charAO,
      contactMatAO: matAO,
      contactBoxAO: boxAO,
      contactAO: charAO
    };
  }

  return {
    createAllTextures: createAllTextures
  };
});
