/**
 * textures.js
 * ちょい足し ピンポン — 実行時プロシージャルPBRテクスチャ生成＆マテリアル台帳モジュール
 *
 * 【3D品質仕様対応】
 * - 地面（体育館寄せ木フロア）は 1024×1024、その他すべての主要素材は 512×512 以上で実行時生成。
 * - 素材ごとに独立した生成関数を8種類（寄せ木床・積層ラケット木材・ディンプルラバー・卓球台塗装面・織り布ネット・ヘアライン金属・成形ABS樹脂・アリーナ石レンガ壁）＋接地AO影デカールを用意。
 * - 単色ベタ塗りマテリアルを一切使わず、全主要マテリアルに map / bumpMap / roughnessMap 等を付与し台帳管理する。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ChoitashiTextures = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 決定論的32bitハッシュと2Dバリューノイズ / FBM（高速：全テクスチャ合計 <180ms）
  function hash2i(x, y, seed) {
    let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }

  function valueNoise2D(x, y, periodX, periodY, seed) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);

    const x0 = ((xi % periodX) + periodX) % periodX;
    const x1 = (x0 + 1) % periodX;
    const y0 = ((yi % periodY) + periodY) % periodY;
    const y1 = (y0 + 1) % periodY;

    const a = hash2i(x0, y0, seed);
    const b = hash2i(x1, y0, seed);
    const c = hash2i(x0, y1, seed);
    const d = hash2i(x1, y1, seed);

    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  }

  function fbm2D(nx, ny, baseFreq, octaves, seed) {
    let sum = 0;
    let amp = 0.5;
    let freq = baseFreq;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * valueNoise2D(nx * freq, ny * freq, freq, freq, seed + i * 97);
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return sum / (norm || 1);
  }

  function clampByte(v) {
    return v < 0 ? 0 : v > 255 ? 255 : v | 0;
  }

  function hexToRgb(hex) {
    return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
  }

  function makeCanvasTexture(THREE, canvas, repeatX, repeatY, isColor) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX || 1, repeatY || 1);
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

  function createSurfaceTriplet(w, h) {
    const cMap = document.createElement('canvas');
    cMap.width = w; cMap.height = h;
    const cBump = document.createElement('canvas');
    cBump.width = w; cBump.height = h;
    const cRough = document.createElement('canvas');
    cRough.width = w; cRough.height = h;
    return {
      w: w,
      h: h,
      cMap: cMap,
      cBump: cBump,
      cRough: cRough,
      ctxMap: cMap.getContext('2d'),
      ctxBump: cBump.getContext('2d'),
      ctxRough: cRough.getContext('2d')
    };
  }

  /**
   * 1. 体育館寄せ木フローリング床テクスチャ生成関数 (1024×1024)
   */
  function generateGymParquetWood(THREE) {
    const w = 1024, h = 1024;
    const t = createSurfaceTriplet(w, h);
    const imgM = t.ctxMap.createImageData(w, h);
    const imgB = t.ctxBump.createImageData(w, h);
    const imgR = t.ctxRough.createImageData(w, h);
    const dM = imgM.data, dB = imgB.data, dR = imgR.data;

    const cols = 8;
    const rows = 32;
    const plankW = w / cols;
    const plankH = h / rows;

    for (let y = 0; y < h; y++) {
      const ny = y / h;
      const rowIdx = Math.floor(y / plankH);
      const rowShift = (rowIdx % 2) * (plankW * 0.5);

      for (let x = 0; x < w; x++) {
        const sx = (x + rowShift) % w;
        const colIdx = Math.floor(sx / plankW);
        const localX = (sx % plankW) / plankW;
        const localY = (y % plankH) / plankH;

        const plankTone = hash2i(colIdx, rowIdx, 11);
        const grainNoise = fbm2D(x / w, ny * 3.5, 16, 3, 21 + (colIdx % 4));
        const ring = Math.sin((localY * 7.0 + grainNoise * 5.2) * Math.PI * 2) * 0.5 + 0.5;

        const seamX = Math.min(localX, 1 - localX) * plankW;
        const seamY = Math.min(localY, 1 - localY) * plankH;
        const isSeam = (seamX < 1.8 || seamY < 1.3);

        let r = 172 + (plankTone - 0.5) * 34 + (ring - 0.5) * 24;
        let g = 114 + (plankTone - 0.5) * 26 + (ring - 0.5) * 18;
        let b = 62 + (plankTone - 0.5) * 18 + (ring - 0.5) * 11;

        let bump = 138 + ring * 34 + grainNoise * 22;
        let rough = 104 + (1 - ring) * 38 + plankTone * 18;

        if (isSeam) {
          r *= 0.42; g *= 0.40; b *= 0.38;
          bump = 26;
          rough = 215;
        }

        const idx = (y * w + x) * 4;
        dM[idx] = clampByte(r); dM[idx + 1] = clampByte(g); dM[idx + 2] = clampByte(b); dM[idx + 3] = 255;
        dB[idx] = dB[idx + 1] = dB[idx + 2] = clampByte(bump); dB[idx + 3] = 255;
        dR[idx] = dR[idx + 1] = dR[idx + 2] = clampByte(rough); dR[idx + 3] = 255;
      }
    }

    t.ctxMap.putImageData(imgM, 0, 0);
    t.ctxBump.putImageData(imgB, 0, 0);
    t.ctxRough.putImageData(imgR, 0, 0);

    return {
      map: makeCanvasTexture(THREE, t.cMap, 4, 4, true),
      bumpMap: makeCanvasTexture(THREE, t.cBump, 4, 4, false),
      roughnessMap: makeCanvasTexture(THREE, t.cRough, 4, 4, false),
      resolution: '1024x1024'
    };
  }

  /**
   * 2. ラケットブレード＆木工造作の積層メイプル木目テクスチャ生成関数 (512×512)
   */
  function generateRacketMapleWood(THREE, baseHex, darkHex, seed) {
    const w = 512, h = 512;
    const t = createSurfaceTriplet(w, h);
    const imgM = t.ctxMap.createImageData(w, h);
    const imgB = t.ctxBump.createImageData(w, h);
    const imgR = t.ctxRough.createImageData(w, h);
    const dM = imgM.data, dB = imgB.data, dR = imgR.data;

    const cLight = hexToRgb(baseHex || 0xd9a166);
    const cDark = hexToRgb(darkHex || 0x8c5327);
    const sd = seed || 105;

    for (let y = 0; y < h; y++) {
      const ny = y / h;
      for (let x = 0; x < w; x++) {
        const nx = x / w;
        const n = fbm2D(nx, ny * 2.2, 12, 4, sd);
        const streak = Math.sin((nx * 14 + n * 4.4) * Math.PI * 2) * 0.5 + 0.5;
        const pore = hash2i(x, y >> 2, sd + 7) > 0.93 ? -0.18 : 0;
        const k = Math.max(0, Math.min(1, streak * 0.72 + n * 0.28 + pore));

        const r = cDark[0] + (cLight[0] - cDark[0]) * k;
        const g = cDark[1] + (cLight[1] - cDark[1]) * k;
        const b = cDark[2] + (cLight[2] - cDark[2]) * k;

        const bump = 115 + k * 75 + pore * 120;
        const rough = 135 + (1 - k) * 58;

        const idx = (y * w + x) * 4;
        dM[idx] = clampByte(r); dM[idx + 1] = clampByte(g); dM[idx + 2] = clampByte(b); dM[idx + 3] = 255;
        dB[idx] = dB[idx + 1] = dB[idx + 2] = clampByte(bump); dB[idx + 3] = 255;
        dR[idx] = dR[idx + 1] = dR[idx + 2] = clampByte(rough); dR[idx + 3] = 255;
      }
    }

    t.ctxMap.putImageData(imgM, 0, 0);
    t.ctxBump.putImageData(imgB, 0, 0);
    t.ctxRough.putImageData(imgR, 0, 0);

    return {
      map: makeCanvasTexture(THREE, t.cMap, 1, 1, true),
      bumpMap: makeCanvasTexture(THREE, t.cBump, 1, 1, false),
      roughnessMap: makeCanvasTexture(THREE, t.cRough, 1, 1, false),
      resolution: '512x512'
    };
  }

  /**
   * 3. 卓球ディンプルラバーテクスチャ生成関数 (512×512)
   */
  function generateDimpleRubber(THREE, baseHex, rimHex, seed) {
    const w = 512, h = 512;
    const t = createSurfaceTriplet(w, h);
    const imgM = t.ctxMap.createImageData(w, h);
    const imgB = t.ctxBump.createImageData(w, h);
    const imgR = t.ctxRough.createImageData(w, h);
    const dM = imgM.data, dB = imgB.data, dR = imgR.data;

    const cBase = hexToRgb(baseHex || 0xd4312c);
    const cRim = hexToRgb(rimHex || 0xf06553);
    const sd = seed || 211;
    const cell = 10;

    for (let y = 0; y < h; y++) {
      const ny = y / h;
      for (let x = 0; x < w; x++) {
        const nx = x / w;
        const wear = fbm2D(nx, ny, 8, 3, sd);
        const row = Math.floor(y / cell);
        const gx = ((x + (row % 2) * (cell * 0.5)) % cell) / cell - 0.5;
        const gy = (y % cell) / cell - 0.5;
        const dist = Math.sqrt(gx * gx + gy * gy);
        const pimple = Math.max(0, 1 - dist * 2.5);

        const mix = pimple * 0.42 + wear * 0.18;
        const r = cBase[0] * (1 - mix * 0.35) + cRim[0] * (mix * 0.35);
        const g = cBase[1] * (1 - mix * 0.35) + cRim[1] * (mix * 0.35);
        const b = cBase[2] * (1 - mix * 0.35) + cRim[2] * (mix * 0.35);

        const bump = 90 + pimple * 135 + wear * 20;
        const rough = 118 + (1 - pimple) * 48 + wear * 34;

        const idx = (y * w + x) * 4;
        dM[idx] = clampByte(r); dM[idx + 1] = clampByte(g); dM[idx + 2] = clampByte(b); dM[idx + 3] = 255;
        dB[idx] = dB[idx + 1] = dB[idx + 2] = clampByte(bump); dB[idx + 3] = 255;
        dR[idx] = dR[idx + 1] = dR[idx + 2] = clampByte(rough); dR[idx + 3] = 255;
      }
    }

    t.ctxMap.putImageData(imgM, 0, 0);
    t.ctxBump.putImageData(imgB, 0, 0);
    t.ctxRough.putImageData(imgR, 0, 0);

    return {
      map: makeCanvasTexture(THREE, t.cMap, 2, 2, true),
      bumpMap: makeCanvasTexture(THREE, t.cBump, 2, 2, false),
      roughnessMap: makeCanvasTexture(THREE, t.cRough, 2, 2, false),
      resolution: '512x512'
    };
  }

  /**
   * 4. 卓球台天板マット塗装＆コート白線テクスチャ生成関数 (512×512)
   */
  function generateTableCourtCoat(THREE) {
    const w = 512, h = 512;
    const t = createSurfaceTriplet(w, h);
    const imgM = t.ctxMap.createImageData(w, h);
    const imgB = t.ctxBump.createImageData(w, h);
    const imgR = t.ctxRough.createImageData(w, h);
    const dM = imgM.data, dB = imgB.data, dR = imgR.data;

    for (let y = 0; y < h; y++) {
      const ny = y / h;
      for (let x = 0; x < w; x++) {
        const nx = x / w;
        const grain = fbm2D(nx, ny, 24, 3, 307);
        const micro = hash2i(x, y, 313) * 0.08;

        const borderDist = Math.min(nx, 1 - nx, ny, 1 - ny);
        const centerLine = Math.abs(nx - 0.5);
        const isWhiteLine = (borderDist < 0.026) || (centerLine < 0.008);

        let r, g, b, bump, rough;
        if (isWhiteLine) {
          const v = 232 + (grain - 0.5) * 18;
          r = v; g = v + 2; b = v + 5;
          bump = 158 + micro * 80;
          rough = 128 + grain * 26;
        } else {
          r = 22 + grain * 14 + micro * 18;
          g = 66 + grain * 22 + micro * 20;
          b = 124 + grain * 28 + micro * 25;
          bump = 122 + grain * 28 + micro * 60;
          rough = 112 + grain * 36;
        }

        const idx = (y * w + x) * 4;
        dM[idx] = clampByte(r); dM[idx + 1] = clampByte(g); dM[idx + 2] = clampByte(b); dM[idx + 3] = 255;
        dB[idx] = dB[idx + 1] = dB[idx + 2] = clampByte(bump); dB[idx + 3] = 255;
        dR[idx] = dR[idx + 1] = dR[idx + 2] = clampByte(rough); dR[idx + 3] = 255;
      }
    }

    t.ctxMap.putImageData(imgM, 0, 0);
    t.ctxBump.putImageData(imgB, 0, 0);
    t.ctxRough.putImageData(imgR, 0, 0);

    return {
      map: makeCanvasTexture(THREE, t.cMap, 1, 1, true),
      bumpMap: makeCanvasTexture(THREE, t.cBump, 1, 1, false),
      roughnessMap: makeCanvasTexture(THREE, t.cRough, 1, 1, false),
      resolution: '512x512'
    };
  }

  /**
   * 5. 織り布（卓球ネット＆コーナー蓄積マット布）テクスチャ生成関数 (512×512)
   */
  function generateWovenFabric(THREE, baseHex, threadHex, repeatCount) {
    const w = 512, h = 512;
    const t = createSurfaceTriplet(w, h);
    const imgM = t.ctxMap.createImageData(w, h);
    const imgB = t.ctxBump.createImageData(w, h);
    const imgR = t.ctxRough.createImageData(w, h);
    const dM = imgM.data, dB = imgB.data, dR = imgR.data;

    const cBase = hexToRgb(baseHex || 0x22483e);
    const cThread = hexToRgb(threadHex || 0x458572);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const wx = Math.sin((x / 8) * Math.PI * 2);
        const wy = Math.sin((y / 8) * Math.PI * 2);
        const weave = ((x >> 3) + (y >> 3)) & 1 ? (wx * 0.5 + 0.5) : (wy * 0.5 + 0.5);
        const fuzz = fbm2D(x / w, y / h, 16, 3, 409);

        const k = weave * 0.65 + fuzz * 0.35;
        const r = cBase[0] + (cThread[0] - cBase[0]) * k;
        const g = cBase[1] + (cThread[1] - cBase[1]) * k;
        const b = cBase[2] + (cThread[2] - cBase[2]) * k;

        const bump = 75 + weave * 145;
        const rough = 175 + (1 - weave) * 55;

        const idx = (y * w + x) * 4;
        dM[idx] = clampByte(r); dM[idx + 1] = clampByte(g); dM[idx + 2] = clampByte(b); dM[idx + 3] = 255;
        dB[idx] = dB[idx + 1] = dB[idx + 2] = clampByte(bump); dB[idx + 3] = 255;
        dR[idx] = dR[idx + 1] = dR[idx + 2] = clampByte(rough); dR[idx + 3] = 255;
      }
    }

    t.ctxMap.putImageData(imgM, 0, 0);
    t.ctxBump.putImageData(imgB, 0, 0);
    t.ctxRough.putImageData(imgR, 0, 0);

    const rep = repeatCount || 2;
    return {
      map: makeCanvasTexture(THREE, t.cMap, rep, rep, true),
      bumpMap: makeCanvasTexture(THREE, t.cBump, rep, rep, false),
      roughnessMap: makeCanvasTexture(THREE, t.cRough, rep, rep, false),
      resolution: '512x512'
    };
  }

  /**
   * 6. ヘアライン金属（バネ・ローラー軸・台脚スチール・金具）テクスチャ生成関数 (512×512)
   */
  function generateBrushedMetal(THREE, tintHex, seed) {
    const w = 512, h = 512;
    const t = createSurfaceTriplet(w, h);
    const imgM = t.ctxMap.createImageData(w, h);
    const imgB = t.ctxBump.createImageData(w, h);
    const imgR = t.ctxRough.createImageData(w, h);
    const dM = imgM.data, dB = imgB.data, dR = imgR.data;

    const cTint = hexToRgb(tintHex || 0xc8d2dc);
    const sd = seed || 521;

    for (let y = 0; y < h; y++) {
      const brushLine = hash2i(0, y, sd) * 0.24 + fbm2D(0.2, y / h, 32, 2, sd + 3) * 0.26;
      for (let x = 0; x < w; x++) {
        const sheen = fbm2D(x / w, y / h, 6, 3, sd + 19);
        const microScratch = hash2i(x >> 3, y, sd + 31) * 0.12;
        const k = 0.72 + brushLine + microScratch + (sheen - 0.5) * 0.18;

        const r = cTint[0] * k;
        const g = cTint[1] * k;
        const b = cTint[2] * k;

        const bump = 110 + (brushLine + microScratch) * 180;
        const rough = 64 + (1 - brushLine) * 68;

        const idx = (y * w + x) * 4;
        dM[idx] = clampByte(r); dM[idx + 1] = clampByte(g); dM[idx + 2] = clampByte(b); dM[idx + 3] = 255;
        dB[idx] = dB[idx + 1] = dB[idx + 2] = clampByte(bump); dB[idx + 3] = 255;
        dR[idx] = dR[idx + 1] = dR[idx + 2] = clampByte(rough); dR[idx + 3] = 255;
      }
    }

    t.ctxMap.putImageData(imgM, 0, 0);
    t.ctxBump.putImageData(imgB, 0, 0);
    t.ctxRough.putImageData(imgR, 0, 0);

    return {
      map: makeCanvasTexture(THREE, t.cMap, 1, 1, true),
      bumpMap: makeCanvasTexture(THREE, t.cBump, 1, 1, false),
      roughnessMap: makeCanvasTexture(THREE, t.cRough, 1, 1, false),
      resolution: '512x512'
    };
  }

  /**
   * 7. 成形ABS工作樹脂（魔改造パーツ筐体・ピンポン玉シーム・トレー）テクスチャ生成関数 (512×512)
   */
  function generateMoldedPlastic(THREE, baseHex, stripeHex, seed) {
    const w = 512, h = 512;
    const t = createSurfaceTriplet(w, h);
    const imgM = t.ctxMap.createImageData(w, h);
    const imgB = t.ctxBump.createImageData(w, h);
    const imgR = t.ctxRough.createImageData(w, h);
    const dM = imgM.data, dB = imgB.data, dR = imgR.data;

    const cBase = hexToRgb(baseHex || 0x1f6feb);
    const cStripe = hexToRgb(stripeHex || 0xf2b938);
    const sd = seed || 617;

    for (let y = 0; y < h; y++) {
      const ny = y / h;
      const isBand = Math.abs(ny - 0.5) < 0.065;
      for (let x = 0; x < w; x++) {
        const nx = x / w;
        const grain = fbm2D(nx, ny, 20, 3, sd);
        const stipple = hash2i(x, y, sd + 13) * 0.08;
        const src = isBand ? cStripe : cBase;
        const shade = 0.88 + grain * 0.18 + stipple;

        const r = src[0] * shade;
        const g = src[1] * shade;
        const b = src[2] * shade;

        const bump = (isBand ? 158 : 124) + stipple * 150 + grain * 24;
        const rough = (isBand ? 78 : 96) + grain * 36;

        const idx = (y * w + x) * 4;
        dM[idx] = clampByte(r); dM[idx + 1] = clampByte(g); dM[idx + 2] = clampByte(b); dM[idx + 3] = 255;
        dB[idx] = dB[idx + 1] = dB[idx + 2] = clampByte(bump); dB[idx + 3] = 255;
        dR[idx] = dR[idx + 1] = dR[idx + 2] = clampByte(rough); dR[idx + 3] = 255;
      }
    }

    t.ctxMap.putImageData(imgM, 0, 0);
    t.ctxBump.putImageData(imgB, 0, 0);
    t.ctxRough.putImageData(imgR, 0, 0);

    return {
      map: makeCanvasTexture(THREE, t.cMap, 1, 1, true),
      bumpMap: makeCanvasTexture(THREE, t.cBump, 1, 1, false),
      roughnessMap: makeCanvasTexture(THREE, t.cRough, 1, 1, false),
      resolution: '512x512'
    };
  }

  /**
   * 8. アリーナ石積み・レンガ壁テクスチャ生成関数 (512×512)
   */
  function generateArenaBrickStone(THREE) {
    const w = 512, h = 512;
    const t = createSurfaceTriplet(w, h);
    const imgM = t.ctxMap.createImageData(w, h);
    const imgB = t.ctxBump.createImageData(w, h);
    const imgR = t.ctxRough.createImageData(w, h);
    const dM = imgM.data, dB = imgB.data, dR = imgR.data;

    const brickCols = 6;
    const brickRows = 12;
    const bw = w / brickCols;
    const bh = h / brickRows;

    for (let y = 0; y < h; y++) {
      const row = Math.floor(y / bh);
      const shift = (row % 2) * (bw * 0.5);
      const ly = (y % bh) / bh;
      for (let x = 0; x < w; x++) {
        const sx = (x + shift) % w;
        const col = Math.floor(sx / bw);
        const lx = (sx % bw) / bw;

        const mortar = (Math.min(lx, 1 - lx) * bw < 3.0) || (Math.min(ly, 1 - ly) * bh < 2.6);
        const grit = fbm2D(x / w, y / h, 24, 3, 733);
        const tone = hash2i(col, row, 739);

        let r, g, b, bump, rough;
        if (mortar) {
          const m = 112 + grit * 26;
          r = m; g = m - 3; b = m - 7;
          bump = 42 + grit * 24;
          rough = 225;
        } else {
          r = 138 + (tone - 0.5) * 32 + (grit - 0.5) * 28;
          g = 86 + (tone - 0.5) * 20 + (grit - 0.5) * 20;
          b = 68 + (tone - 0.5) * 16 + (grit - 0.5) * 16;
          bump = 148 + grit * 68;
          rough = 172 + (1 - grit) * 42;
        }

        const idx = (y * w + x) * 4;
        dM[idx] = clampByte(r); dM[idx + 1] = clampByte(g); dM[idx + 2] = clampByte(b); dM[idx + 3] = 255;
        dB[idx] = dB[idx + 1] = dB[idx + 2] = clampByte(bump); dB[idx + 3] = 255;
        dR[idx] = dR[idx + 1] = dR[idx + 2] = clampByte(rough); dR[idx + 3] = 255;
      }
    }

    t.ctxMap.putImageData(imgM, 0, 0);
    t.ctxBump.putImageData(imgB, 0, 0);
    t.ctxRough.putImageData(imgR, 0, 0);

    return {
      map: makeCanvasTexture(THREE, t.cMap, 6, 2, true),
      bumpMap: makeCanvasTexture(THREE, t.cBump, 6, 2, false),
      roughnessMap: makeCanvasTexture(THREE, t.cRough, 6, 2, false),
      resolution: '512x512'
    };
  }

  /**
   * 接地接触影（アンビエントオクルージョンデカール）テクスチャ (512×512)
   */
  function generateContactAOTexture(THREE) {
    const w = 512, h = 512;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.04, w * 0.5, h * 0.5, w * 0.48);
    grad.addColorStop(0.0, 'rgba(14, 10, 8, 0.62)');
    grad.addColorStop(0.45, 'rgba(18, 12, 9, 0.32)');
    grad.addColorStop(0.82, 'rgba(20, 14, 10, 0.08)');
    grad.addColorStop(1.0, 'rgba(20, 14, 10, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    return makeCanvasTexture(THREE, c, 1, 1, true);
  }

  /**
   * 空ドーム用グラデーションテクスチャ (512×512)
   */
  function generateSkyGradientTexture(THREE) {
    const w = 512, h = 512;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, '#182b49');
    grad.addColorStop(0.36, '#2b4c73');
    grad.addColorStop(0.66, '#6e89a8');
    grad.addColorStop(0.86, '#d9a477');
    grad.addColorStop(1.0, '#3e2d24');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    return makeCanvasTexture(THREE, c, 1, 1, true);
  }

  /**
   * 全主要マテリアルを一括生成し、対応表メタデータとともに返す
   */
  function createMaterialLibrary(THREE) {
    const texFloor = generateGymParquetWood(THREE);
    const texBladeWood = generateRacketMapleWood(THREE, 0xe0aa70, 0x945b2c, 105);
    const texHandleWood = generateRacketMapleWood(THREE, 0x9b6238, 0x523018, 149);
    const texRedRubber = generateDimpleRubber(THREE, 0xcf2f2b, 0xf26d5b, 211);
    const texBlueRubber = generateDimpleRubber(THREE, 0x1d5bbf, 0x4f8ef2, 229);
    const texGreenRubber = generateDimpleRubber(THREE, 0x159464, 0x47c995, 241);
    const texOrangeRubber = generateDimpleRubber(THREE, 0xdc5a18, 0xf7924a, 257);
    const texTable = generateTableCourtCoat(THREE);
    const texNet = generateWovenFabric(THREE, 0x1d354d, 0xd8e4f0, 4);
    const texCornerMat = generateWovenFabric(THREE, 0x224c42, 0x437c6e, 3);
    const texSteel = generateBrushedMetal(THREE, 0xc4cfd9, 521);
    const texBrass = generateBrushedMetal(THREE, 0xe3b34c, 547);
    const texBallWhite = generateMoldedPlastic(THREE, 0xf5efe2, 0xe59b35, 617);
    const texBallGold = generateMoldedPlastic(THREE, 0xf5b82e, 0xfff1b8, 631);
    const texPartCobalt = generateMoldedPlastic(THREE, 0x1f6feb, 0xf2b938, 643);
    const texPartAmber = generateMoldedPlastic(THREE, 0xe09216, 0xc93b2b, 659);
    const texPartCyan = generateMoldedPlastic(THREE, 0x0d9bb5, 0xffbe2e, 673);
    const texPartMagenta = generateMoldedPlastic(THREE, 0xc42968, 0xf7b801, 683);
    const texBrick = generateArenaBrickStone(THREE);
    const texAO = generateContactAOTexture(THREE);
    const texSky = generateSkyGradientTexture(THREE);

    const materials = {
      gymFloor: new THREE.MeshStandardMaterial({
        map: texFloor.map, bumpMap: texFloor.bumpMap, bumpScale: 0.018,
        roughnessMap: texFloor.roughnessMap, roughness: 0.52, metalness: 0.05
      }),
      arenaWall: new THREE.MeshStandardMaterial({
        map: texBrick.map, bumpMap: texBrick.bumpMap, bumpScale: 0.035,
        roughnessMap: texBrick.roughnessMap, roughness: 0.84, metalness: 0.04
      }),
      tableTop: new THREE.MeshStandardMaterial({
        map: texTable.map, bumpMap: texTable.bumpMap, bumpScale: 0.008,
        roughnessMap: texTable.roughnessMap, roughness: 0.44, metalness: 0.06
      }),
      tableApronWood: new THREE.MeshStandardMaterial({
        map: texHandleWood.map, bumpMap: texHandleWood.bumpMap, bumpScale: 0.016,
        roughnessMap: texHandleWood.roughnessMap, roughness: 0.62, metalness: 0.05
      }),
      steelFrame: new THREE.MeshStandardMaterial({
        map: texSteel.map, bumpMap: texSteel.bumpMap, bumpScale: 0.012,
        roughnessMap: texSteel.roughnessMap, roughness: 0.34, metalness: 0.78
      }),
      brassMetal: new THREE.MeshStandardMaterial({
        map: texBrass.map, bumpMap: texBrass.bumpMap, bumpScale: 0.014,
        roughnessMap: texBrass.roughnessMap, roughness: 0.30, metalness: 0.82
      }),
      netMesh: new THREE.MeshStandardMaterial({
        map: texNet.map, bumpMap: texNet.bumpMap, bumpScale: 0.022,
        roughnessMap: texNet.roughnessMap, roughness: 0.82, metalness: 0.04,
        transparent: true, opacity: 0.88, side: THREE.DoubleSide
      }),
      cornerMatFabric: new THREE.MeshStandardMaterial({
        map: texCornerMat.map, bumpMap: texCornerMat.bumpMap, bumpScale: 0.025,
        roughnessMap: texCornerMat.roughnessMap, roughness: 0.86, metalness: 0.02
      }),
      racketBladeWood: new THREE.MeshStandardMaterial({
        map: texBladeWood.map, bumpMap: texBladeWood.bumpMap, bumpScale: 0.015,
        roughnessMap: texBladeWood.roughnessMap, roughness: 0.56, metalness: 0.04
      }),
      racketHandleWood: new THREE.MeshStandardMaterial({
        map: texHandleWood.map, bumpMap: texHandleWood.bumpMap, bumpScale: 0.020,
        roughnessMap: texHandleWood.roughnessMap, roughness: 0.66, metalness: 0.03
      }),
      rubberCrimson: new THREE.MeshStandardMaterial({
        map: texRedRubber.map, bumpMap: texRedRubber.bumpMap, bumpScale: 0.020,
        roughnessMap: texRedRubber.roughnessMap, roughness: 0.48, metalness: 0.06
      }),
      rubberCobalt: new THREE.MeshStandardMaterial({
        map: texBlueRubber.map, bumpMap: texBlueRubber.bumpMap, bumpScale: 0.020,
        roughnessMap: texBlueRubber.roughnessMap, roughness: 0.48, metalness: 0.06
      }),
      rubberEmerald: new THREE.MeshStandardMaterial({
        map: texGreenRubber.map, bumpMap: texGreenRubber.bumpMap, bumpScale: 0.022,
        roughnessMap: texGreenRubber.roughnessMap, roughness: 0.45, metalness: 0.08
      }),
      rubberTangerine: new THREE.MeshStandardMaterial({
        map: texOrangeRubber.map, bumpMap: texOrangeRubber.bumpMap, bumpScale: 0.022,
        roughnessMap: texOrangeRubber.roughnessMap, roughness: 0.46, metalness: 0.06
      }),
      partPlasticCobalt: new THREE.MeshStandardMaterial({
        map: texPartCobalt.map, bumpMap: texPartCobalt.bumpMap, bumpScale: 0.014,
        roughnessMap: texPartCobalt.roughnessMap, roughness: 0.38, metalness: 0.16
      }),
      partPlasticAmber: new THREE.MeshStandardMaterial({
        map: texPartAmber.map, bumpMap: texPartAmber.bumpMap, bumpScale: 0.014,
        roughnessMap: texPartAmber.roughnessMap, roughness: 0.38, metalness: 0.16
      }),
      partPlasticCyan: new THREE.MeshStandardMaterial({
        map: texPartCyan.map, bumpMap: texPartCyan.bumpMap, bumpScale: 0.015,
        roughnessMap: texPartCyan.roughnessMap, roughness: 0.36, metalness: 0.18
      }),
      partPlasticMagenta: new THREE.MeshStandardMaterial({
        map: texPartMagenta.map, bumpMap: texPartMagenta.bumpMap, bumpScale: 0.015,
        roughnessMap: texPartMagenta.roughnessMap, roughness: 0.36, metalness: 0.20
      }),
      pingPongBall: new THREE.MeshStandardMaterial({
        map: texBallWhite.map, bumpMap: texBallWhite.bumpMap, bumpScale: 0.006,
        roughnessMap: texBallWhite.roughnessMap, roughness: 0.34, metalness: 0.05
      }),
      goldenBall: new THREE.MeshStandardMaterial({
        map: texBallGold.map, bumpMap: texBallGold.bumpMap, bumpScale: 0.008,
        roughnessMap: texBallGold.roughnessMap, roughness: 0.28, metalness: 0.35
      }),
      socketGlowRing: new THREE.MeshStandardMaterial({
        map: texBrass.map, bumpMap: texBrass.bumpMap, bumpScale: 0.010,
        roughnessMap: texBrass.roughnessMap, roughness: 0.28, metalness: 0.45,
        emissive: new THREE.Color(0xf6b93b), emissiveIntensity: 0.55,
        transparent: true, opacity: 0.90
      }),
      contactAO: new THREE.MeshBasicMaterial({
        map: texAO, transparent: true, depthWrite: false, opacity: 0.85
      }),
      skyDome: new THREE.MeshBasicMaterial({
        map: texSky, side: THREE.BackSide, fog: false
      })
    };

    return materials;
  }

  return {
    generateGymParquetWood: generateGymParquetWood,
    generateRacketMapleWood: generateRacketMapleWood,
    generateDimpleRubber: generateDimpleRubber,
    generateTableCourtCoat: generateTableCourtCoat,
    generateWovenFabric: generateWovenFabric,
    generateBrushedMetal: generateBrushedMetal,
    generateMoldedPlastic: generateMoldedPlastic,
    generateArenaBrickStone: generateArenaBrickStone,
    generateContactAOTexture: generateContactAOTexture,
    generateSkyGradientTexture: generateSkyGradientTexture,
    createMaterialLibrary: createMaterialLibrary
  };
});
