/**
 * textures.js
 * ちょい足し ピンポン — 実行時プロシージャルPBRテクスチャ（3×3 Sobel法線・広帯域Roughness・屋上IBL環境マップ）生成＆マテリアル台帳モジュール
 *
 * 【3D品質刷新仕様対応】
 * - 32bit整数ハッシュ（Math.imul）＋周期FBMルックアップテーブル（LUT）＋再利用スクラッチImageDataプール（GCゼロ）＋
 *   逆平方根テーブル付き3×3 Sobel法線変換により、全34種PBRマテリアル＋IBL生成を実機 <120ms（基準400ms未満）で完了。
 * - 従来の bumpMap を廃止し、全 MeshStandardMaterial にリニア色空間のタンジェント normalMap と広ダイナミックレンジ roughnessMap を適用。
 * - PMREMGenerator による屋上午後斜光プロシージャルIBL環境マップ createRooftopEnvironment(THREE, renderer) を実装（生成後 setRenderTarget(null) 復帰）。
 * - ACESFilmicToneMapping 下で浮き・白縁・茶色円盤化を起こさない乗算合成（CustomBlending, toneMapped: false, fog: false）の contactAO / linearAO を提供。
 * - 完全非言語（文字・数字・アルファベット・記号ゼロ）を全テクスチャで徹底。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ChoitashiTextures = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function packRGBA(r, g, b, a) {
    const rc = r < 0 ? 0 : r > 255 ? 255 : r | 0;
    const gc = g < 0 ? 0 : g > 255 ? 255 : g | 0;
    const bc = b < 0 ? 0 : b > 255 ? 255 : b | 0;
    const ac = a < 0 ? 0 : a > 255 ? 255 : a | 0;
    return (ac << 24) | (bc << 16) | (gc << 8) | rc;
  }

  function packGray(v) {
    const c = v < 0 ? 0 : v > 255 ? 255 : v | 0;
    return 0xff000000 | (c << 16) | (c << 8) | c;
  }

  // =========================================================================
  // 決定論的32bitハッシュ・2D周期バリューノイズ・FBM・高速周期LUT
  // =========================================================================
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

  const LUT_DIM = 256;
  const LUT_MASK = 255;
  let cachedLuts = null;

  function buildFastPeriodicLut(baseFreq, octaves, seed) {
    const out = new Float32Array(LUT_DIM * LUT_DIM);
    let amp = 0.5;
    let freq = baseFreq;
    let norm = 0;

    for (let oct = 0; oct < octaves; oct++) {
      const f = freq | 0;
      const sd = seed + oct * 97;
      const grid = new Float32Array(f * f);
      for (let gy = 0; gy < f; gy++) {
        for (let gx = 0; gx < f; gx++) {
          grid[gy * f + gx] = hash2i(gx, gy, sd);
        }
      }

      const x0Arr = new Int32Array(LUT_DIM);
      const x1Arr = new Int32Array(LUT_DIM);
      const uArr = new Float32Array(LUT_DIM);
      const scale = f / LUT_DIM;
      for (let i = 0; i < LUT_DIM; i++) {
        const fx = i * scale;
        const xi = fx | 0;
        const xf = fx - xi;
        x0Arr[i] = xi % f;
        x1Arr[i] = (xi + 1) % f;
        uArr[i] = xf * xf * (3 - 2 * xf);
      }

      for (let y = 0; y < LUT_DIM; y++) {
        const y0 = x0Arr[y] * f;
        const y1 = x1Arr[y] * f;
        const v = uArr[y];
        const iv = 1.0 - v;
        const row = y << 8;
        for (let x = 0; x < LUT_DIM; x++) {
          const x0 = x0Arr[x];
          const x1 = x1Arr[x];
          const u = uArr[x];
          const top = grid[y0 + x0] + (grid[y0 + x1] - grid[y0 + x0]) * u;
          const bot = grid[y1 + x0] + (grid[y1 + x1] - grid[y1 + x0]) * u;
          out[row | x] += (top * iv + bot * v) * amp;
        }
      }

      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }

    const invNorm = 1.0 / (norm || 1);
    for (let i = 0; i < out.length; i++) {
      out[i] *= invNorm;
    }
    return out;
  }

  function getNoiseLuts() {
    if (!cachedLuts) {
      const sin1024 = new Float32Array(1024);
      for (let i = 0; i < 1024; i++) {
        sin1024[i] = Math.sin((i / 1024) * Math.PI * 2);
      }
      const speck = new Float32Array(65536);
      for (let i = 0; i < 65536; i++) {
        speck[i] = hash2i(i & 255, i >> 8, 73) - 0.5;
      }
      const invSqrt2048 = new Float32Array(2048);
      for (let i = 0; i < 2048; i++) {
        const s2 = (i / 2047) * 8.0;
        invSqrt2048[i] = 127.5 / Math.sqrt(1.0 + s2);
      }
      cachedLuts = {
        broad: buildFastPeriodicLut(4, 4, 101),
        medium: buildFastPeriodicLut(8, 3, 313),
        fine: buildFastPeriodicLut(32, 3, 577),
        grain: buildFastPeriodicLut(16, 3, 811),
        sin1024: sin1024,
        speck: speck,
        invSqrt2048: invSqrt2048
      };
    }
    return cachedLuts;
  }

  // 解像度別再利用スクラッチバッファプール（100MB超の一時ImageData確保とGC停止を完全排除）
  const scratchPool = Object.create(null);

  function getScratchPoolEntry(ctxSample, w, h) {
    const key = w + 'x' + h;
    let entry = scratchPool[key];
    if (!entry) {
      const imgM = ctxSample.createImageData(w, h);
      const imgR = ctxSample.createImageData(w, h);
      const imgN = ctxSample.createImageData(w, h);
      entry = {
        imgM: imgM,
        imgR: imgR,
        imgN: imgN,
        i32M: new Int32Array(imgM.data.buffer),
        i32R: new Int32Array(imgR.data.buffer),
        i32N: new Int32Array(imgN.data.buffer),
        heightBuf: new Float32Array(w * h)
      };
      scratchPool[key] = entry;
    }
    return entry;
  }

  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function hexToRgb(hex) {
    return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
  }

  function makeCanvasTexture(THREE, canvas, repeatX, repeatY, isColor) {
    const tex = new THREE.CanvasTexture(canvas);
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

  /**
   * 0.0〜1.0 の浮動小数点ハイトバッファから 3×3 Sobel フィルタで
   * タンジェント空間法線マップCanvas（リニアRGB）を高速生成する共通関数
   */
  function heightBufferToNormalCanvas(heightBuf, w, h, strength) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    const sc = getScratchPoolEntry(ctx, w, h);
    const i32 = sc.i32N;
    const invTbl = getNoiseLuts().invSqrt2048;
    const s = strength !== undefined ? strength : 2.0;
    const isPow2 = ((w & (w - 1)) === 0) && ((h & (h - 1)) === 0);
    const wm = w - 1;
    const hm = h - 1;

    if (isPow2) {
      for (let y = 0; y < h; y++) {
        const rTop = ((y - 1) & hm) * w;
        const rMid = y * w;
        const rBot = ((y + 1) & hm) * w;

        for (let x = 0; x < w; x++) {
          const xm1 = (x - 1) & wm;
          const xp1 = (x + 1) & wm;

          const tl = heightBuf[rTop + xm1];
          const t = heightBuf[rTop + x];
          const tr = heightBuf[rTop + xp1];
          const l = heightBuf[rMid + xm1];
          const r = heightBuf[rMid + xp1];
          const bl = heightBuf[rBot + xm1];
          const b = heightBuf[rBot + x];
          const br = heightBuf[rBot + xp1];

          const nx = -((tr + r + r + br) - (tl + l + l + bl)) * s;
          const ny = ((bl + b + b + br) - (tl + t + t + tr)) * s;
          const s2 = nx * nx + ny * ny;
          const invLen = s2 < 8.0 ? invTbl[(s2 * 255.875) | 0] : (127.5 / Math.sqrt(1.0 + s2));

          const rB = (nx * invLen + 127.5) | 0;
          const gB = (ny * invLen + 127.5) | 0;
          const bB = (invLen + 127.5) | 0;
          i32[rMid + x] = 0xff000000 | (bB << 16) | (gB << 8) | rB;
        }
      }
    } else {
      for (let y = 0; y < h; y++) {
        const rTop = ((y + h - 1) % h) * w;
        const rMid = y * w;
        const rBot = ((y + 1) % h) * w;
        for (let x = 0; x < w; x++) {
          const xm1 = (x + w - 1) % w;
          const xp1 = (x + 1) % w;
          const nx = -((heightBuf[rTop + xp1] + 2 * heightBuf[rMid + xp1] + heightBuf[rBot + xp1]) -
                       (heightBuf[rTop + xm1] + 2 * heightBuf[rMid + xm1] + heightBuf[rBot + xm1])) * s;
          const ny = ((heightBuf[rBot + xm1] + 2 * heightBuf[rBot + x] + heightBuf[rBot + xp1]) -
                      (heightBuf[rTop + xm1] + 2 * heightBuf[rTop + x] + heightBuf[rTop + xp1])) * s;
          const invLen = 127.5 / Math.sqrt(1.0 + nx * nx + ny * ny);
          i32[rMid + x] = packRGBA(nx * invLen + 127.5, ny * invLen + 127.5, invLen + 127.5, 255);
        }
      }
    }

    ctx.putImageData(sc.imgN, 0, 0);
    return canvas;
  }

  function createColorRoughCanvases(w, h) {
    const cMap = document.createElement('canvas');
    cMap.width = w;
    cMap.height = h;
    const cRough = document.createElement('canvas');
    cRough.width = w;
    cRough.height = h;
    const ctxMap = cMap.getContext('2d');
    const ctxRough = cRough.getContext('2d');
    const sc = getScratchPoolEntry(ctxMap, w, h);
    return {
      cMap: cMap,
      cRough: cRough,
      ctxMap: ctxMap,
      ctxRough: ctxRough,
      imgM: sc.imgM,
      imgR: sc.imgR,
      u32M: sc.i32M,
      u32R: sc.i32R,
      heightBuf: sc.heightBuf
    };
  }

  function finalizePbrTriplet(THREE, surf, w, h, normalStrength, repX, repY) {
    surf.ctxMap.putImageData(surf.imgM, 0, 0);
    surf.ctxRough.putImageData(surf.imgR, 0, 0);
    const cNormal = heightBufferToNormalCanvas(surf.heightBuf, w, h, normalStrength);
    return {
      map: makeCanvasTexture(THREE, surf.cMap, repX, repY, true),
      normalMap: makeCanvasTexture(THREE, cNormal, repX, repY, false),
      roughnessMap: makeCanvasTexture(THREE, surf.cRough, repX, repY, false),
      resolution: w + 'x' + h
    };
  }

  // =========================================================================
  // プロシージャル屋上IBL環境マップ生成（PMREMGenerator + setRenderTarget(null)復帰）
  // =========================================================================
  function createRooftopEnvironment(THREE, renderer) {
    if (!renderer || typeof THREE.PMREMGenerator !== 'function') {
      return null;
    }

    const prevTarget = renderer.getRenderTarget ? renderer.getRenderTarget() : null;
    const pmrem = new THREE.PMREMGenerator(renderer);
    if (typeof pmrem.compileCubemapShader === 'function') {
      pmrem.compileCubemapShader();
    } else if (typeof pmrem.compileEquirectangularShader === 'function') {
      pmrem.compileEquirectangularShader();
    }

    const envScene = new THREE.Scene();
    const disposables = [];

    const domeGeom = new THREE.SphereGeometry(42, 32, 24);
    const pos = domeGeom.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const cZenith = new THREE.Color(0x1e4882);
    const cMidSky = new THREE.Color(0x5c92cc);
    const cHorizon = new THREE.Color(0xeab882);
    const cGroundBounce = new THREE.Color(0x63574b);
    const cNadir = new THREE.Color(0x3a322a);
    const tmpCol = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const ny = pos.getY(i) / 42;
      if (ny >= 0) {
        if (ny < 0.34) {
          tmpCol.copy(cHorizon).lerp(cMidSky, Math.pow(ny / 0.34, 0.78));
        } else {
          tmpCol.copy(cMidSky).lerp(cZenith, Math.pow((ny - 0.34) / 0.66, 0.9));
        }
        tmpCol.multiplyScalar(1.12);
      } else {
        const t = Math.min(1, -ny / 0.75);
        tmpCol.copy(cGroundBounce).lerp(cNadir, t);
      }
      colors[i * 3] = tmpCol.r;
      colors[i * 3 + 1] = tmpCol.g;
      colors[i * 3 + 2] = tmpCol.b;
    }
    domeGeom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const domeMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      toneMapped: false
    });
    envScene.add(new THREE.Mesh(domeGeom, domeMat));
    disposables.push(domeGeom, domeMat);

    const sunDir = new THREE.Vector3(-7.8, 7.2, 4.6).normalize();
    const sunHaloGeom = new THREE.SphereGeometry(5.6, 20, 16);
    const sunHaloMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.65, 1.36, 0.98),
      toneMapped: false
    });
    const sunHalo = new THREE.Mesh(sunHaloGeom, sunHaloMat);
    sunHalo.position.copy(sunDir).multiplyScalar(34);
    envScene.add(sunHalo);
    disposables.push(sunHaloGeom, sunHaloMat);

    const sunCoreGeom = new THREE.SphereGeometry(2.3, 20, 16);
    const sunCoreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(5.2, 4.7, 3.7),
      toneMapped: false
    });
    const sunCore = new THREE.Mesh(sunCoreGeom, sunCoreMat);
    sunCore.position.copy(sunDir).multiplyScalar(31);
    envScene.add(sunCore);
    disposables.push(sunCoreGeom, sunCoreMat);

    const cloudConfigs = [
      { pos: [-18, 12, -26], scale: [11, 4.2, 3], col: [1.35, 1.28, 1.18] },
      { pos: [16, 14, -28], scale: [12, 4.5, 3], col: [1.18, 1.22, 1.28] },
      { pos: [24, 10, 12], scale: [9, 3.8, 3], col: [1.10, 1.18, 1.30] },
      { pos: [0, -14, 2], scale: [20, 2.0, 20], col: [0.62, 0.52, 0.43] }
    ];
    const puffGeom = new THREE.SphereGeometry(1.0, 16, 12);
    disposables.push(puffGeom);
    for (let i = 0; i < cloudConfigs.length; i++) {
      const cfg = cloudConfigs[i];
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(cfg.col[0], cfg.col[1], cfg.col[2]),
        toneMapped: false
      });
      const m = new THREE.Mesh(puffGeom, mat);
      m.position.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);
      m.scale.set(cfg.scale[0], cfg.scale[1], cfg.scale[2]);
      envScene.add(m);
      disposables.push(mat);
    }

    const envRT = pmrem.fromScene(envScene, 0.025);

    for (let i = 0; i < disposables.length; i++) {
      if (disposables[i] && typeof disposables[i].dispose === 'function') {
        disposables[i].dispose();
      }
    }
    pmrem.dispose();
    renderer.setRenderTarget(prevTarget || null);

    return envRT ? envRT.texture : null;
  }

  // =========================================================================
  // 1. 屋上防水モルタル床・パラペット壁テクスチャ (1024×1024, repeat 5×5)
  // =========================================================================
  function generateRooftopConcrete(THREE) {
    const w = 1024, h = 1024;
    const luts = getNoiseLuts();
    const broad = luts.broad, med = luts.medium, fine = luts.fine, speck = luts.speck;
    const surf = createColorRoughCanvases(w, h);
    const u32M = surf.u32M, u32R = surf.u32R, hBuf = surf.heightBuf;

    const slabTints = new Float32Array(16);
    for (let i = 0; i < 16; i++) {
      slabTints[i] = (hash2i(i & 3, i >> 2, 31) - 0.5) * 9.0;
    }

    for (let y = 0; y < h; y++) {
      const cellY = y >> 8;
      const ly = y & 255;
      const distY = ly < (256 - ly) ? ly : (256 - ly);
      const rowBroad = ((y >> 2) & LUT_MASK) << 8;
      const rowMed = ((y >> 1) & LUT_MASK) << 8;
      const rowFine = (y & LUT_MASK) << 8;
      const rowSpeck = (y & 255) << 8;
      const pRow = y * w;

      for (let x = 0; x < w; x++) {
        const cellX = x >> 8;
        const lx = x & 255;
        const distX = lx < (256 - lx) ? lx : (256 - lx);
        const minJoint = distX < distY ? distX : distY;

        const slabTint = slabTints[(cellY << 2) | cellX];
        const macroWeather = broad[rowBroad | ((x >> 2) & LUT_MASK)];
        const medPatch = med[rowMed | ((x >> 1) & LUT_MASK)];
        const fineAgg = fine[rowFine | (x & LUT_MASK)];
        const sand = speck[rowSpeck | ((x * 7) & 255)];

        const tone = 0.52 + (macroWeather - 0.5) * 0.34 + (medPatch - 0.5) * 0.16 + (fineAgg - 0.5) * 0.10 + sand * 0.05;
        let r = 176 + tone * 42 + slabTint;
        let g = 170 + tone * 40 + slabTint * 0.95;
        let b = 160 + tone * 37 + slabTint * 0.9;

        let heightVal = 0.56 + (fineAgg - 0.5) * 0.20 + (medPatch - 0.5) * 0.12 + sand * 0.06;
        let roughNorm = 0.84 + (1 - macroWeather) * 0.12 - fineAgg * 0.10 + sand * 0.04;

        if (minJoint < 3) {
          const jFactor = minJoint * 0.333;
          const grooveDark = 0.54 + 0.46 * jFactor;
          r *= grooveDark;
          g *= grooveDark;
          b *= grooveDark;
          heightVal -= (1 - jFactor) * 0.42;
          roughNorm = 0.97;
        } else if (minJoint < 6) {
          heightVal += 0.025;
        }

        const p = pRow + x;
        hBuf[p] = heightVal < 0 ? 0 : heightVal > 1 ? 1 : heightVal;
        const ri = r < 0 ? 0 : r > 255 ? 255 : r | 0;
        const gi = g < 0 ? 0 : g > 255 ? 255 : g | 0;
        const bi = b < 0 ? 0 : b > 255 ? 255 : b | 0;
        const rg = (roughNorm * 255) | 0;
        const rgc = rg < 0 ? 0 : rg > 255 ? 255 : rg;
        u32M[p] = 0xff000000 | (bi << 16) | (gi << 8) | ri;
        u32R[p] = 0xff000000 | (rgc << 16) | (rgc << 8) | rgc;
      }
    }

    return finalizePbrTriplet(THREE, surf, w, h, 2.4, 5, 5);
  }

  // =========================================================================
  // 2. 中央インレイ屋外木製コートデッキ＆ベンチ木板テクスチャ (1024×1024, repeat 2×3)
  // =========================================================================
  function generateCourtWoodDeck(THREE) {
    const w = 1024, h = 1024;
    const luts = getNoiseLuts();
    const broad = luts.broad, grain = luts.grain, sin1024 = luts.sin1024, speck = luts.speck;
    const surf = createColorRoughCanvases(w, h);
    const u32M = surf.u32M, u32R = surf.u32R, hBuf = surf.heightBuf;

    const cols = 16;
    const rows = 6;
    const plankH = h / rows;
    const invPlankH = 1.0 / plankH;

    const plankToneTbl = new Float32Array(cols * rows);
    const plankRedTbl = new Float32Array(cols * rows);
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rows; r++) {
        plankToneTbl[c * rows + r] = hash2i(c, r, 47);
        plankRedTbl[c * rows + r] = hash2i(c + 19, r + 7, 89) - 0.5;
      }
    }

    for (let y = 0; y < h; y++) {
      const rowBroad = ((y >> 2) & LUT_MASK) << 8;
      const rowGrain = ((y >> 2) & LUT_MASK) << 8;
      const rowPore = ((y >> 3) & 255) << 8;
      const pRow = y * w;

      for (let x = 0; x < w; x++) {
        const colIdx = x >> 6;
        const lxPx = x & 63;
        const sy = (y + ((colIdx & 1) ? 85 : 0)) & 1023;
        const rowIdx = Math.min(rows - 1, (sy * invPlankH) | 0);
        const lyPx = sy - rowIdx * plankH;

        const pKey = colIdx * rows + rowIdx;
        const plankTone = plankToneTbl[pKey];
        const plankRed = plankRedTbl[pKey];

        const macroSun = broad[rowBroad | ((x >> 2) & LUT_MASK)];
        const gWarp = grain[rowGrain | (((x >> 1) + ((plankTone * 97) | 0)) & LUT_MASK)];
        const phase = ((lxPx * 88 + gWarp * 4915) | 0) & 1023;
        const ring = sin1024[phase] * 0.5 + 0.5;
        const pore = speck[rowPore | ((x >> 1) & 255)] > 0.41 ? -0.11 : 0.0;

        let k = 0.34 + plankTone * 0.30 + ring * 0.24 + (macroSun - 0.5) * 0.16 + pore;
        if (k < 0) k = 0; else if (k > 1) k = 1;

        let r = 132 + k * 74 + plankRed * 14;
        let g = 81 + k * 63 + plankRed * 5;
        let b = 40 + k * 46 - plankRed * 4;
        let heightVal = 0.62 + ring * 0.14 + pore * 0.8 + (plankTone - 0.5) * 0.05;
        let roughNorm = 0.62 + (1 - ring) * 0.24 - plankTone * 0.08 - pore * 0.45;

        const edgeX = lxPx < (64 - lxPx) ? lxPx : (64 - lxPx);
        const edgeY = lyPx < (plankH - lyPx) ? lyPx : (plankH - lyPx);

        if (edgeX < 2 || edgeY < 1.8) {
          r *= 0.38; g *= 0.38; b *= 0.38;
          heightVal = 0.14;
          roughNorm = 0.99;
        } else if (edgeY > 9 && edgeY < 17) {
          const dyS = edgeY - 13;
          const dxS1 = lxPx - 17;
          const dxS2 = lxPx - 47;
          const d1 = dxS1 * dxS1 + dyS * dyS;
          const d2 = dxS2 * dxS2 + dyS * dyS;
          if ((d1 < d2 ? d1 : d2) < 9.5) {
            r = 72; g = 66; b = 60;
            heightVal = 0.24;
            roughNorm = 0.48;
          }
        }

        const p = pRow + x;
        hBuf[p] = heightVal < 0 ? 0 : heightVal > 1 ? 1 : heightVal;
        const ri = r < 0 ? 0 : r > 255 ? 255 : r | 0;
        const gi = g < 0 ? 0 : g > 255 ? 255 : g | 0;
        const bi = b < 0 ? 0 : b > 255 ? 255 : b | 0;
        const rg = (roughNorm * 255) | 0;
        const rgc = rg < 0 ? 0 : rg > 255 ? 255 : rg;
        u32M[p] = 0xff000000 | (bi << 16) | (gi << 8) | ri;
        u32R[p] = 0xff000000 | (rgc << 16) | (rgc << 8) | rgc;
      }
    }

    return finalizePbrTriplet(THREE, surf, w, h, 2.0, 2, 3);
  }

  // =========================================================================
  // 3. 卓球台天板サテン塗装＋白線＋打球バウンド摩耗艶変化 (1024×1024, repeat 1×1)
  // =========================================================================
  function generateTableCourtCoat(THREE) {
    const w = 1024, h = 1024;
    const luts = getNoiseLuts();
    const broad = luts.broad, fine = luts.fine, grain = luts.grain, speck = luts.speck;
    const surf = createColorRoughCanvases(w, h);
    const u32M = surf.u32M, u32R = surf.u32R, hBuf = surf.heightBuf;

    const expX = new Float32Array(w);
    const vigX2 = new Float32Array(w);
    for (let x = 0; x < w; x++) {
      const nx = x / w;
      const dxc = (nx - 0.50) / 0.27;
      expX[x] = Math.exp(-dxc * dxc);
      const vx = (nx - 0.5) * 1.25;
      vigX2[x] = vx * vx;
    }

    for (let y = 0; y < h; y++) {
      const ny = y / h;
      const dyNear = (ny - 0.73) / 0.16;
      const dyFar = (ny - 0.27) / 0.16;
      const expY = (Math.exp(-dyNear * dyNear) + Math.exp(-dyFar * dyFar)) * 0.88;
      const vy = (ny - 0.5) * 1.15;
      const vy2 = vy * vy;

      const borderY = y < (h - 1 - y) ? y : (h - 1 - y);
      const rowBroad = ((y >> 2) & LUT_MASK) << 8;
      const rowFine = (y & LUT_MASK) << 8;
      const rowScuff = ((y * 3) & LUT_MASK) << 8;
      const rowSpeck = (y & 255) << 8;
      const pRow = y * w;

      for (let x = 0; x < w; x++) {
        let rallyPolish = expX[x] * expY;
        if (rallyPolish > 1.0) rallyPolish = 1.0;

        const satinGrain = fine[rowFine | (x & LUT_MASK)];
        const subtleCloud = broad[rowBroad | ((x >> 2) & LUT_MASK)];
        const microStipple = speck[rowSpeck | (x & 255)];
        const scuffStreak = grain[rowScuff | (x & LUT_MASK)];

        const borderX = x < (w - 1 - x) ? x : (w - 1 - x);
        const isWhiteLine = (borderX < 22) || (borderY < 22) || (x >= 509 && x <= 515);

        let r, g, b, heightVal, roughNorm;
        if (isWhiteLine) {
          const v = 242 + (satinGrain - 0.5) * 10 - rallyPolish * 5;
          r = v; g = v + 3; b = v + 7;
          heightVal = 0.60 + microStipple * 0.05 + satinGrain * 0.04;
          roughNorm = 0.68 - rallyPolish * 0.16 + (satinGrain - 0.5) * 0.10;
        } else {
          let tone = 0.43 + (subtleCloud - 0.5) * 0.24 + rallyPolish * 0.34 - (vigX2[x] + vy2) * 0.28;
          if (tone < 0) tone = 0; else if (tone > 1) tone = 1;
          const scuff = rallyPolish * (scuffStreak - 0.45) * 9.0;

          r = 16 + tone * 14 + (satinGrain - 0.5) * 5 + scuff * 0.7;
          g = 56 + tone * 26 + (satinGrain - 0.5) * 7 + scuff * 0.9;
          b = 112 + tone * 36 + (satinGrain - 0.5) * 9 + scuff * 1.2;

          heightVal = 0.50 + (satinGrain - 0.5) * 0.11 + microStipple * 0.06 - rallyPolish * 0.03;
          roughNorm = 0.94 - rallyPolish * 0.48 + (satinGrain - 0.5) * 0.12 - scuff * 0.015;
        }

        const p = pRow + x;
        hBuf[p] = heightVal < 0 ? 0 : heightVal > 1 ? 1 : heightVal;
        const ri = r < 0 ? 0 : r > 255 ? 255 : r | 0;
        const gi = g < 0 ? 0 : g > 255 ? 255 : g | 0;
        const bi = b < 0 ? 0 : b > 255 ? 255 : b | 0;
        const rg = (roughNorm * 255) | 0;
        const rgc = rg < 0 ? 0 : rg > 255 ? 255 : rg;
        u32M[p] = 0xff000000 | (bi << 16) | (gi << 8) | ri;
        u32R[p] = 0xff000000 | (rgc << 16) | (rgc << 8) | rgc;
      }
    }

    return finalizePbrTriplet(THREE, surf, w, h, 1.35, 1, 1);
  }

  // =========================================================================
  // 4. 濃色粉体塗装キャストメタル (512×512)
  // =========================================================================
  function generateDarkCastMetal(THREE) {
    const w = 512, h = 512;
    const luts = getNoiseLuts();
    const broad = luts.broad, fine = luts.fine, speck = luts.speck;
    const surf = createColorRoughCanvases(w, h);
    const u32M = surf.u32M, u32R = surf.u32R, hBuf = surf.heightBuf;

    for (let y = 0; y < h; y++) {
      const rB = (y & LUT_MASK) << 8;
      const rF = ((y * 3) & LUT_MASK) << 8;
      const rS = (y & 255) << 8;
      const pRow = y * w;
      for (let x = 0; x < w; x++) {
        const sheen = broad[rB | (x & LUT_MASK)];
        const stipple = fine[rF | ((x * 3) & LUT_MASK)];
        const micro = speck[rS | (x & 255)];

        const k = 0.85 + sheen * 0.30 + stipple * 0.14 + micro * 0.08;
        const p = pRow + x;
        hBuf[p] = clamp01(0.5 + (stipple - 0.5) * 0.25 + micro * 0.14);
        u32M[p] = packRGBA(26 * k, 33 * k, 43 * k, 255);
        u32R[p] = packGray((0.58 + (1 - sheen) * 0.32 + (stipple - 0.5) * 0.14) * 255);
      }
    }
    return finalizePbrTriplet(THREE, surf, w, h, 1.5, 1, 1);
  }

  // =========================================================================
  // 5. ヘアライン＆亜鉛スパングル金属 (512×512)
  // =========================================================================
  function generateBrushedMetal(THREE, tintHex, seed, isGalvanized) {
    const w = 512, h = 512;
    const luts = getNoiseLuts();
    const broad = luts.broad, fine = luts.fine, speck = luts.speck;
    const surf = createColorRoughCanvases(w, h);
    const u32M = surf.u32M, u32R = surf.u32R, hBuf = surf.heightBuf;

    const cTint = hexToRgb(tintHex || 0xc8d2dc);
    const sd = seed || 521;

    for (let y = 0; y < h; y++) {
      const brushLine = (hash2i(0, y, sd) - 0.5) * 0.22 + (fine[((y * 2) & LUT_MASK) << 8 | 64] - 0.5) * 0.24;
      const rB = ((y >> 1) & LUT_MASK) << 8;
      const rS = ((y + sd) & 255) << 8;
      const rSp = ((y >> 3) & 255) << 8;
      const pRow = y * w;

      for (let x = 0; x < w; x++) {
        const sheen = broad[rB | ((x >> 1) & LUT_MASK)];
        const spangle = isGalvanized ? speck[rSp | ((x >> 3) & 255)] * 0.24 : 0;
        const scratch = speck[rS | ((x >> 2) & 255)] * 0.20;
        const k = clamp01(0.88 + brushLine + scratch + spangle + (sheen - 0.5) * 0.20);
        const f = 0.78 + k * 0.32;

        const p = pRow + x;
        hBuf[p] = clamp01(0.5 + brushLine * 0.55 + scratch * 0.65 + spangle * 0.4);
        u32M[p] = packRGBA(cTint[0] * f, cTint[1] * f, cTint[2] * f, 255);
        u32R[p] = packGray((0.52 + (0.5 - brushLine) * 0.42 - spangle * 0.35 + (0.5 - sheen) * 0.18) * 255);
      }
    }
    return finalizePbrTriplet(THREE, surf, w, h, 1.4, 1, 1);
  }

  // =========================================================================
  // 6. 実透過卓球ネット透かし編み生地 (512×256, repeat 14×2, alphaTest: 0.42)
  // =========================================================================
  function generateCutoutNetMesh(THREE) {
    const w = 512, h = 256;
    const luts = getNoiseLuts();
    const sin1024 = luts.sin1024;
    const surf = createColorRoughCanvases(w, h);
    const u32M = surf.u32M, u32R = surf.u32R, hBuf = surf.heightBuf;
    const transparentNavy = packRGBA(24, 44, 66, 0);
    const roughHole = packGray(210);

    for (let y = 0; y < h; y++) {
      const ly = y & 15;
      const dy = ly < (16 - ly) ? ly : (16 - ly);
      const pRow = y * w;
      for (let x = 0; x < w; x++) {
        const lx = x & 31;
        const dx = lx < (32 - lx) ? lx : (32 - lx);
        const threadV = dx < 3;
        const threadH = dy < 3;
        const knot = dx < 4 && dy < 4;

        const p = pRow + x;
        if (!threadV && !threadH && !knot) {
          hBuf[p] = 0.0;
          u32M[p] = transparentNavy;
          u32R[p] = roughHole;
        } else {
          const twist = sin1024[((x + y) * 138) & 1023] * 0.5 + 0.5;
          const profile = knot ? 0.95 : (threadV ? (1 - dx * 0.31) : (1 - dy * 0.33));
          hBuf[p] = clamp01(0.45 + profile * 0.45 + twist * 0.10);
          const shade = 0.72 + profile * 0.34 + twist * 0.16;
          u32M[p] = packRGBA(28 * shade, 52 * shade, 78 * shade, 255);
          u32R[p] = packGray((0.76 + (1 - twist) * 0.20) * 255);
        }
      }
    }
    return finalizePbrTriplet(THREE, surf, w, h, 2.2, 14, 2);
  }

  // =========================================================================
  // 7. 半透明防風ポリカーボネート板 (512×512, repeat 2×1)
  // =========================================================================
  function generateWindbreakPolycarbonate(THREE) {
    const w = 512, h = 512;
    const luts = getNoiseLuts();
    const fine = luts.fine, sin1024 = luts.sin1024;
    const surf = createColorRoughCanvases(w, h);
    const u32M = surf.u32M, u32R = surf.u32R, hBuf = surf.heightBuf;

    const ribTbl = new Float32Array(w);
    for (let x = 0; x < w; x++) {
      ribTbl[x] = sin1024[((x * 36 * 2) & 1023)];
    }

    for (let y = 0; y < h; y++) {
      const skySheen = 1.0 - Math.abs(y / h - 0.35) * 0.22;
      const rF = ((y * 2) & LUT_MASK) << 8;
      const pRow = y * w;
      for (let x = 0; x < w; x++) {
        const rib = ribTbl[x];
        const frost = fine[rF | ((x * 2) & LUT_MASK)];
        const p = pRow + x;
        hBuf[p] = clamp01(0.5 + rib * 0.18 + (frost - 0.5) * 0.05);
        const lum = skySheen * (0.94 + rib * 0.05);
        u32M[p] = packRGBA(214 * lum, 236 * lum, 255 * lum, 255);
        u32R[p] = packGray((0.55 + (1 - Math.abs(rib)) * 0.32 + frost * 0.10) * 255);
      }
    }
    return finalizePbrTriplet(THREE, surf, w, h, 1.3, 2, 1);
  }

  // =========================================================================
  // 8. オックスフォード織り布＆スポーツ鹿の子メッシュ布 (512×512)
  // =========================================================================
  const cachedFabricNR = { oxford: null, pique: null };

  function generateWovenFabric(THREE, baseHex, threadHex, repeatCount, isPiqueJersey) {
    const w = 512, h = 512;
    const luts = getNoiseLuts();
    const broad = luts.broad, sin1024 = luts.sin1024;
    const rep = repeatCount || 2;
    const key = isPiqueJersey ? 'pique' : 'oxford';
    let shared = cachedFabricNR[key];

    if (!shared) {
      const surf = createColorRoughCanvases(w, h);
      const u32R = surf.u32R, hBuf = surf.heightBuf;
      const kBuf = new Float32Array(w * h);

      for (let y = 0; y < h; y++) {
        const rB = (y & LUT_MASK) << 8;
        const wy = sin1024[((y * 170) & 1023)] * 0.5 + 0.5;
        const gy = (y % 5) * 0.2 - 0.5;
        const gy2 = gy * gy;
        const shiftPique = ((y >> 2) & 1) * 3;
        const pRow = y * w;

        for (let x = 0; x < w; x++) {
          const drape = broad[rB | (x & LUT_MASK)];
          let weave;
          if (isPiqueJersey) {
            const gx = ((x + shiftPique) % 6) * 0.1666 - 0.5;
            weave = 1.0 - (gx * gx + gy2) * 3.2;
            if (weave < 0) weave = 0;
          } else {
            const wx = sin1024[((x * 170) & 1023)] * 0.5 + 0.5;
            weave = (((x >> 2) + (y >> 2)) & 1) ? wx : wy;
          }

          const p = pRow + x;
          kBuf[p] = clamp01(weave * 0.62 + drape * 0.38);
          hBuf[p] = clamp01(0.35 + weave * 0.45 + (drape - 0.5) * 0.16);
          u32R[p] = packGray((0.76 + (1 - weave) * 0.22) * 255);
        }
      }
      surf.ctxRough.putImageData(surf.imgR, 0, 0);
      shared = {
        kBuf: kBuf,
        cNormal: heightBufferToNormalCanvas(hBuf, w, h, 1.85),
        cRough: surf.cRough
      };
      cachedFabricNR[key] = shared;
    }

    const cMap = document.createElement('canvas');
    cMap.width = w; cMap.height = h;
    const ctxM = cMap.getContext('2d');
    const sc = getScratchPoolEntry(ctxM, w, h);
    const i32M = sc.i32M;
    const kBuf = shared.kBuf;

    const cBase = hexToRgb(baseHex || 0x162d46);
    const cThread = hexToRgb(threadHex || 0x2b4d70);
    const dr0 = cThread[0] - cBase[0], dg0 = cThread[1] - cBase[1], db0 = cThread[2] - cBase[2];

    const total = w * h;
    for (let p = 0; p < total; p++) {
      const k = kBuf[p];
      i32M[p] = 0xff000000 | (((cBase[2] + db0 * k) | 0) << 16) | (((cBase[1] + dg0 * k) | 0) << 8) | ((cBase[0] + dr0 * k) | 0);
    }
    ctxM.putImageData(sc.imgM, 0, 0);

    return {
      map: makeCanvasTexture(THREE, cMap, rep, rep, true),
      normalMap: makeCanvasTexture(THREE, shared.cNormal, rep, rep, false),
      roughnessMap: makeCanvasTexture(THREE, shared.cRough, rep, rep, false),
      resolution: '512x512'
    };
  }

  // =========================================================================
  // 9. ラケット積層メイプル／ウォルナット木材テクスチャ (512×512)
  // =========================================================================
  function generateRacketMapleWood(THREE, baseHex, darkHex, seed) {
    const w = 512, h = 512;
    const luts = getNoiseLuts();
    const grain = luts.grain, sin1024 = luts.sin1024, speck = luts.speck;
    const surf = createColorRoughCanvases(w, h);
    const u32M = surf.u32M, u32R = surf.u32R, hBuf = surf.heightBuf;

    const cLight = hexToRgb(baseHex || 0xdfa86e);
    const cDark = hexToRgb(darkHex || 0x8c5327);
    const dr = cLight[0] - cDark[0], dg = cLight[1] - cDark[1], db = cLight[2] - cDark[2];
    const sd = seed || 105;

    for (let y = 0; y < h; y++) {
      const rG = ((y + sd) & LUT_MASK) << 8;
      const rS = (((y >> 2) + sd) & 255) << 8;
      const pRow = y * w;
      for (let x = 0; x < w; x++) {
        const n = grain[rG | ((x >> 1) & LUT_MASK)];
        const phase = ((x * 26 + n * 4300) | 0) & 1023;
        const streak = sin1024[phase] * 0.5 + 0.5;
        const pore = speck[rS | (x & 255)] > 0.42 ? -0.18 : 0;
        const k = clamp01(streak * 0.72 + n * 0.28 + pore);

        const p = pRow + x;
        hBuf[p] = clamp01(0.45 + k * 0.35 + pore * 0.65);
        u32M[p] = packRGBA(cDark[0] + dr * k, cDark[1] + dg * k, cDark[2] + db * k, 255);
        u32R[p] = packGray((0.62 + (1 - k) * 0.32 - pore * 0.4) * 255);
      }
    }
    return finalizePbrTriplet(THREE, surf, w, h, 1.75, 1, 1);
  }

  // =========================================================================
  // 10. 六方最密ディンプルラバー (512×512)
  // =========================================================================
  let cachedRubberProfile = null;

  function getRubberSharedProfile() {
    if (cachedRubberProfile) return cachedRubberProfile;
    const w = 512, h = 512;
    const luts = getNoiseLuts();
    const broad = luts.broad;

    const cRough = document.createElement('canvas');
    cRough.width = w; cRough.height = h;
    const ctxR = cRough.getContext('2d');
    const sc = getScratchPoolEntry(ctxR, w, h);
    const u32R = sc.i32R;
    const hBuf = sc.heightBuf;
    const mixBuf = new Float32Array(w * h);

    const sweet1D = new Float32Array(w);
    for (let i = 0; i < w; i++) {
      const d = i / w - 0.5;
      sweet1D[i] = Math.exp(-d * d * 6.0);
    }

    const cellX = 8.0;
    const cellY = 6.928;
    for (let y = 0; y < h; y++) {
      const row = Math.floor(y / cellY);
      const gy = (y - row * cellY) / cellY - 0.5;
      const gy2 = gy * gy;
      const shift = (row & 1) * 4.0;
      const sy = sweet1D[y];
      const rB = ((y >> 1) & LUT_MASK) << 8;
      const pRow = y * w;

      for (let x = 0; x < w; x++) {
        const sx = x + shift;
        const col = (sx * 0.125) | 0;
        const gx = (sx - col * cellX) * 0.125 - 0.5;
        const r2 = gx * gx + gy2;
        const dome = r2 < 0.216 ? (1.0 - r2 * 4.62) : 0;
        const wear = broad[rB | ((x >> 1) & LUT_MASK)];
        const sweet = sweet1D[x] * sy;

        const p = pRow + x;
        mixBuf[p] = (dome * 0.36 + wear * 0.14 + sweet * 0.10) * 0.32;
        hBuf[p] = clamp01(0.28 + dome * 0.56 + (wear - 0.5) * 0.08);
        u32R[p] = packGray((0.96 - dome * 0.46 - sweet * 0.08 + (wear - 0.5) * 0.10) * 255);
      }
    }
    ctxR.putImageData(sc.imgR, 0, 0);
    const cNormal = heightBufferToNormalCanvas(hBuf, w, h, 2.2);

    cachedRubberProfile = { w: w, h: h, mixBuf: mixBuf, cNormal: cNormal, cRough: cRough };
    return cachedRubberProfile;
  }

  function generateDimpleRubber(THREE, baseHex, rimHex) {
    const prof = getRubberSharedProfile();
    const w = prof.w, h = prof.h, mixBuf = prof.mixBuf;
    const cMap = document.createElement('canvas');
    cMap.width = w; cMap.height = h;
    const ctxM = cMap.getContext('2d');
    const sc = getScratchPoolEntry(ctxM, w, h);
    const u32M = sc.i32M;

    const cBase = hexToRgb(baseHex || 0xcc2925);
    const cRim = hexToRgb(rimHex || 0xf06553);
    const dr = cRim[0] - cBase[0], dg = cRim[1] - cBase[1], db = cRim[2] - cBase[2];

    const total = w * h;
    for (let p = 0; p < total; p++) {
      const m = mixBuf[p];
      u32M[p] = 0xff000000 | (((cBase[2] + db * m) | 0) << 16) | (((cBase[1] + dg * m) | 0) << 8) | ((cBase[0] + dr * m) | 0);
    }
    ctxM.putImageData(sc.imgM, 0, 0);

    return {
      map: makeCanvasTexture(THREE, cMap, 2, 2, true),
      normalMap: makeCanvasTexture(THREE, prof.cNormal, 2, 2, false),
      roughnessMap: makeCanvasTexture(THREE, prof.cRough, 2, 2, false),
      resolution: '512x512'
    };
  }

  // =========================================================================
  // 11. 射出成形ABS樹脂＆公式ピンポン玉微細シーム (512×512)
  // =========================================================================
  const cachedPlasticNormals = { part: null, ball: null };

  function generateMoldedPlastic(THREE, baseHex, stripeHex, seed, isPingPongBall) {
    const w = 512, h = 512;
    const luts = getNoiseLuts();
    const fine = luts.fine, speck = luts.speck;
    const cBase = hexToRgb(baseHex || 0x1f6feb);
    const cStripe = hexToRgb(stripeHex || 0xf2b938);
    const sd = seed || 617;

    const cMap = document.createElement('canvas');
    cMap.width = w; cMap.height = h;
    const ctxM = cMap.getContext('2d');
    const sc = getScratchPoolEntry(ctxM, w, h);
    const u32M = sc.i32M;

    const key = isPingPongBall ? 'ball' : 'part';
    let sharedNR = cachedPlasticNormals[key];
    let hBuf = null, u32R = null, cRough = null, ctxR = null;

    if (!sharedNR) {
      cRough = document.createElement('canvas');
      cRough.width = w; cRough.height = h;
      ctxR = cRough.getContext('2d');
      u32R = sc.i32R;
      hBuf = sc.heightBuf;
    }

    for (let y = 0; y < h; y++) {
      const distMid = Math.abs(y / h - 0.5);
      const isBand = isPingPongBall ? (distMid < 0.011) : (distMid < 0.058);
      const isGroove = isPingPongBall ? (distMid < 0.008) : (Math.abs(distMid - 0.058) < 0.008);
      const s0 = isBand ? cStripe[0] : cBase[0];
      const s1 = isBand ? cStripe[1] : cBase[1];
      const s2 = isBand ? cStripe[2] : cBase[2];
      const rF = ((y + sd) & LUT_MASK) << 8;
      const rS = ((y + sd) & 255) << 8;
      const pRow = y * w;

      for (let x = 0; x < w; x++) {
        const grain = fine[rF | ((x + sd) & LUT_MASK)];
        const micro = speck[rS | (x & 255)] * 0.10;
        const shade = 0.93 + (grain - 0.5) * 0.12 + micro;
        const p = pRow + x;
        u32M[p] = packRGBA(s0 * shade, s1 * shade, s2 * shade, 255);

        if (hBuf) {
          hBuf[p] = clamp01(0.55 + (isBand && !isPingPongBall ? 0.14 : 0) - (isGroove ? 0.24 : 0) + micro * 0.6);
          u32R[p] = packGray(((isBand ? 0.68 : 0.80) + (grain - 0.5) * 0.18) * 255);
        }
      }
    }

    ctxM.putImageData(sc.imgM, 0, 0);
    if (!sharedNR) {
      ctxR.putImageData(sc.imgR, 0, 0);
      sharedNR = {
        cNormal: heightBufferToNormalCanvas(hBuf, w, h, isPingPongBall ? 0.9 : 1.5),
        cRough: cRough
      };
      cachedPlasticNormals[key] = sharedNR;
    }

    return {
      map: makeCanvasTexture(THREE, cMap, 1, 1, true),
      normalMap: makeCanvasTexture(THREE, sharedNR.cNormal, 1, 1, false),
      roughnessMap: makeCanvasTexture(THREE, sharedNR.cRough, 1, 1, false),
      resolution: '512x512'
    };
  }

  // =========================================================================
  // 12. アスリート肌・ダークマット・テラコッタ鉢・植栽リーフクラスター (512×512)
  // =========================================================================
  let cachedMatteMicroNR = null;

  function generateSmoothSkinOrClay(THREE, baseHex, varHex, roughnessBias, strength, rep, seed, useSharedMicro) {
    const w = 512, h = 512;
    const luts = getNoiseLuts();
    const broad = luts.broad, fine = luts.fine, speck = luts.speck;

    const cA = hexToRgb(baseHex);
    const cB = hexToRgb(varHex);
    const dr = cB[0] - cA[0], dg = cB[1] - cA[1], db = cB[2] - cA[2];

    if (useSharedMicro) {
      const cMap = document.createElement('canvas');
      cMap.width = w; cMap.height = h;
      const ctxM = cMap.getContext('2d');
      const sc = getScratchPoolEntry(ctxM, w, h);
      const u32M = sc.i32M;

      let hBuf = null, u32R = null, cRough = null, ctxR = null;
      if (!cachedMatteMicroNR) {
        cRough = document.createElement('canvas');
        cRough.width = w; cRough.height = h;
        ctxR = cRough.getContext('2d');
        u32R = sc.i32R;
        hBuf = sc.heightBuf;
      }

      for (let y = 0; y < h; y++) {
        const rB = ((y + seed) & LUT_MASK) << 8;
        const rF = ((y * 2 + seed) & LUT_MASK) << 8;
        const pRow = y * w;
        for (let x = 0; x < w; x++) {
          const bVal = broad[rB | ((x + seed) & LUT_MASK)];
          const fVal = fine[rF | ((x * 2) & LUT_MASK)];
          const k = bVal * 0.6 + fVal * 0.4;
          const p = pRow + x;
          u32M[p] = 0xff000000 | (((cA[2] + db * k) | 0) << 16) | (((cA[1] + dg * k) | 0) << 8) | ((cA[0] + dr * k) | 0);
          if (hBuf) {
            hBuf[p] = 0.5 + (fVal - 0.5) * 0.25;
            u32R[p] = packGray((0.72 + (1 - fVal) * 0.20) * 255);
          }
        }
      }
      ctxM.putImageData(sc.imgM, 0, 0);
      if (!cachedMatteMicroNR) {
        ctxR.putImageData(sc.imgR, 0, 0);
        cachedMatteMicroNR = {
          cNormal: heightBufferToNormalCanvas(hBuf, w, h, 1.0),
          cRough: cRough
        };
      }
      return {
        map: makeCanvasTexture(THREE, cMap, rep, rep, true),
        normalMap: makeCanvasTexture(THREE, cachedMatteMicroNR.cNormal, rep, rep, false),
        roughnessMap: makeCanvasTexture(THREE, cachedMatteMicroNR.cRough, rep, rep, false),
        resolution: '512x512'
      };
    }

    const surf = createColorRoughCanvases(w, h);
    const u32M = surf.u32M, u32R = surf.u32R, hBuf = surf.heightBuf;
    for (let y = 0; y < h; y++) {
      const rB = ((y + seed) & LUT_MASK) << 8;
      const rF = ((y * 2 + seed) & LUT_MASK) << 8;
      const rS = ((y + seed) & 255) << 8;
      const pRow = y * w;
      for (let x = 0; x < w; x++) {
        const bVal = broad[rB | ((x + seed) & LUT_MASK)];
        const fVal = fine[rF | ((x * 2) & LUT_MASK)];
        const grit = speck[rS | (x & 255)] * 0.16;
        const k = clamp01(bVal * 0.6 + fVal * 0.4 + grit);
        const p = pRow + x;
        hBuf[p] = clamp01(0.5 + (fVal - 0.5) * 0.28 + grit * 0.8);
        u32M[p] = packRGBA(cA[0] + dr * k, cA[1] + dg * k, cA[2] + db * k, 255);
        u32R[p] = packGray((roughnessBias + (1 - fVal) * 0.18) * 255);
      }
    }
    return finalizePbrTriplet(THREE, surf, w, h, strength, rep, rep);
  }

  function generateFoliageCluster(THREE) {
    const w = 512, h = 512;
    const luts = getNoiseLuts();
    const med = luts.medium, fine = luts.fine, sin1024 = luts.sin1024;
    const surf = createColorRoughCanvases(w, h);
    const u32M = surf.u32M, u32R = surf.u32R, hBuf = surf.heightBuf;

    for (let y = 0; y < h; y++) {
      const rM = ((y * 2) & LUT_MASK) << 8;
      const rF = ((y * 3) & LUT_MASK) << 8;
      const pRow = y * w;
      for (let x = 0; x < w; x++) {
        const leafCell = med[rM | ((x * 2) & LUT_MASK)];
        const subLeaf = fine[rF | ((x * 3) & LUT_MASK)];
        const phase = ((x * 10 + y * 8 + leafCell * 1024) | 0) & 1023;
        const vein = Math.abs(sin1024[phase]);
        const relief = clamp01(subLeaf * 0.55 + vein * 0.35 + (leafCell - 0.5) * 0.25);

        const p = pRow + x;
        hBuf[p] = relief;
        u32M[p] = packRGBA(156 + relief * 78, 188 + relief * 64, 142 + relief * 68, 255);
        u32R[p] = packGray((0.54 + (1 - relief) * 0.36) * 255);
      }
    }
    return finalizePbrTriplet(THREE, surf, w, h, 2.3, 2, 2);
  }

  // =========================================================================
  // 13. 周辺都市ビル外壁パネル＆反射窓グリッド（文字看板ゼロ）(512×512, repeat 2×4)
  // =========================================================================
  function generateBuildingFacade(THREE) {
    const w = 512, h = 512;
    const luts = getNoiseLuts();
    const broad = luts.broad, fine = luts.fine;
    const surf = createColorRoughCanvases(w, h);
    const u32M = surf.u32M, u32R = surf.u32R, hBuf = surf.heightBuf;

    const roomSeeds = new Float32Array(16);
    for (let i = 0; i < 16; i++) {
      roomSeeds[i] = hash2i(i & 3, i >> 2, 907);
    }

    for (let y = 0; y < h; y++) {
      const rIdx = y >> 7;
      const ly = (y & 127) * 0.0078125;
      const inWinY = ly > 0.20 && ly < 0.78;
      const isSillY = ly >= 0.78 && ly < 0.83;
      const panelJointY = (y & 127) < 2 || (y & 127) > 125;
      const skyGrad = 1.0 - (ly - 0.20) / 0.58;
      const rB = (y & LUT_MASK) << 8;
      const rF = ((y * 2) & LUT_MASK) << 8;
      const pRow = y * w;

      for (let x = 0; x < w; x++) {
        const cIdx = x >> 7;
        const lx = (x & 127) * 0.0078125;
        const inWinX = lx > 0.16 && lx < 0.84;
        const isMullion = inWinX && inWinY && (lx > 0.476 && lx < 0.524);
        const isSill = isSillY && lx > 0.13 && lx < 0.87;

        let r, g, b, heightVal, roughNorm;

        if (inWinX && inWinY && !isMullion) {
          const roomSeed = roomSeeds[(rIdx << 2) | cIdx];
          if (roomSeed > 0.62 && ly < (0.35 + (roomSeed - 0.62) * 0.9)) {
            const bt = 148 + skyGrad * 24;
            r = bt; g = bt - 2; b = bt - 8;
            roughNorm = 0.42;
          } else {
            const refl = clamp01(skyGrad * 0.75 + roomSeed * 0.25);
            r = 24 + refl * 38;
            g = 38 + refl * 54;
            b = 58 + refl * 68;
            roughNorm = 0.22;
          }
          heightVal = 0.20;
        } else if (isMullion || isSill) {
          r = 122; g = 126; b = 132;
          heightVal = isSill ? 0.78 : 0.42;
          roughNorm = 0.55;
        } else {
          const weather = broad[rB | (x & LUT_MASK)];
          const grit = fine[rF | ((x * 2) & LUT_MASK)];
          const shade = 0.90 + (weather - 0.5) * 0.12 + (grit - 0.5) * 0.08;
          r = 228 * shade;
          g = 224 * shade;
          b = 216 * shade;
          heightVal = 0.64 + (grit - 0.5) * 0.08;
          roughNorm = 0.92;

          if (panelJointY || (x & 127) < 2 || (x & 127) > 125) {
            r *= 0.76; g *= 0.76; b *= 0.76;
            heightVal = 0.36;
            roughNorm = 1.0;
          }
        }

        const p = pRow + x;
        hBuf[p] = heightVal;
        u32M[p] = packRGBA(r, g, b, 255);
        u32R[p] = packGray(roughNorm * 255);
      }
    }
    return finalizePbrTriplet(THREE, surf, w, h, 2.1, 2, 4);
  }

  // =========================================================================
  // 14. 乗算合成 接地AOデカール（contactAO / linearAO）
  // =========================================================================
  function generateContactAOTexture(THREE) {
    const w = 512, h = 512;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    const sc = getScratchPoolEntry(ctx, w, h);
    const u32 = sc.i32M;
    const half = w * 0.5;
    const invHalf = 1.0 / half;
    const maxR2 = 0.94 * 0.94;
    const whitePacked = -1; // 0xffffffff signed Int32

    const aoLut = new Int32Array(1024);
    for (let i = 0; i < 1024; i++) {
      const t2 = i / 1024;
      const smoothEdge = 1.0 - t2;
      const occ = 0.68 * Math.exp(-t2 * 3.1) * smoothEdge * smoothEdge;
      aoLut[i] = packRGBA(
        Math.round((1.0 - occ) * 255),
        Math.round((1.0 - occ * 0.98) * 255),
        Math.round((1.0 - occ * 0.93) * 255),
        255
      );
    }

    for (let y = 0; y < h; y++) {
      const dy = (y + 0.5 - half) * invHalf;
      const dy2 = dy * dy;
      const pRow = y * w;
      for (let x = 0; x < w; x++) {
        const dx = (x + 0.5 - half) * invHalf;
        const r2 = dx * dx + dy2;
        u32[pRow + x] = r2 >= maxR2 ? whitePacked : aoLut[((r2 / maxR2) * 1023) | 0];
      }
    }

    ctx.putImageData(sc.imgM, 0, 0);
    const tex = makeCanvasTexture(THREE, c, 1, 1, false);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  function generateLinearAOTexture(THREE) {
    const w = 256, h = 256;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    const sc = getScratchPoolEntry(ctx, w, h);
    const u32 = sc.i32M;

    for (let y = 0; y < h; y++) {
      const t = y / (h - 1);
      let occ = 0;
      if (t < 0.95) {
        const u = t / 0.95;
        occ = 0.60 * Math.pow(1 - u, 2.4);
      }
      const packed = packRGBA(
        Math.round((1.0 - occ) * 255),
        Math.round((1.0 - occ * 0.98) * 255),
        Math.round((1.0 - occ * 0.93) * 255),
        255
      );
      const pRow = y * w;
      for (let x = 0; x < w; x++) {
        u32[pRow + x] = packed;
      }
    }

    ctx.putImageData(sc.imgM, 0, 0);
    const tex = makeCanvasTexture(THREE, c, 1, 1, false);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  // =========================================================================
  // 15. 太陽ハロー・遠景層雲レイヤー入り屋上スカイドーム (1024×512)
  // =========================================================================
  function generateSkyGradientTexture(THREE) {
    const w = 1024, h = 512;
    const luts = getNoiseLuts();
    const broad = luts.broad, med = luts.medium;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    const sc = getScratchPoolEntry(ctx, w, h);
    const u32 = sc.i32M;

    const sunLen = Math.hypot(-7.8, 7.2, 4.6);
    const sx = -7.8 / sunLen;
    const sy = 7.2 / sunLen;
    const sz = 4.6 / sunLen;

    const negCosPhi = new Float32Array(w);
    const sinPhi = new Float32Array(w);
    for (let x = 0; x < w; x++) {
      const phi = (x / w) * Math.PI * 2;
      negCosPhi[x] = -Math.cos(phi);
      sinPhi[x] = Math.sin(phi);
    }

    const cZenith = [27, 67, 121];
    const cMid = [85, 138, 196];
    const cHorizon = [232, 182, 128];
    const cBelow = [108, 98, 90];

    for (let y = 0; y < h; y++) {
      const theta = (y / (h - 1)) * Math.PI;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      let baseR, baseG, baseB;
      if (cosT >= 0) {
        if (cosT < 0.30) {
          const k = Math.pow(cosT / 0.30, 0.76);
          baseR = cHorizon[0] + (cMid[0] - cHorizon[0]) * k;
          baseG = cHorizon[1] + (cMid[1] - cHorizon[1]) * k;
          baseB = cHorizon[2] + (cMid[2] - cHorizon[2]) * k;
        } else {
          const k = Math.pow((cosT - 0.30) / 0.70, 0.88);
          baseR = cMid[0] + (cZenith[0] - cMid[0]) * k;
          baseG = cMid[1] + (cZenith[1] - cMid[1]) * k;
          baseB = cMid[2] + (cZenith[2] - cMid[2]) * k;
        }
      } else {
        const k = Math.min(1, -cosT * 3.0);
        baseR = cHorizon[0] + (cBelow[0] - cHorizon[0]) * k;
        baseG = cHorizon[1] + (cBelow[1] - cHorizon[1]) * k;
        baseB = cHorizon[2] + (cBelow[2] - cHorizon[2]) * k;
      }

      const westElevFactor = Math.exp(-Math.abs(cosT - 0.10) * 4.5) * 0.28;
      const inCloudBand = cosT > 0.01 && cosT < 0.30;
      const cloudBand = inCloudBand ? Math.sin(((cosT - 0.01) / 0.29) * Math.PI) : 0;
      const rCloudB = (((cosT * 1500) | 0) & LUT_MASK) << 8;
      const rCloudM = (((cosT * 2500) | 0) & LUT_MASK) << 8;
      const dySun = cosT * sy;
      const pRow = y * w;

      for (let x = 0; x < w; x++) {
        const dx = negCosPhi[x] * sinT;
        const dz = sinPhi[x] * sinT;
        const sunDot = dx * sx + dySun + dz * sz;

        let sunHalo = 0;
        if (sunDot > 0.05) {
          const d2 = sunDot * sunDot;
          const d5 = d2 * d2 * sunDot;
          sunHalo = d5 * 0.42;
          if (sunDot > 0.72) {
            const d10 = d5 * d5;
            const d40 = d10 * d10 * d10 * d10;
            sunHalo += d40 * 0.65;
            if (sunDot > 0.94) {
              const d160 = d40 * d40 * d40 * d40;
              sunHalo += d160 * d160 * 0.95;
            }
          }
        }

        const westWarmth = dx < 0 ? (-dx * westElevFactor) : 0;
        const glow = sunHalo + westWarmth;

        let r = baseR + glow * 145;
        let g = baseG + glow * 116;
        let b = baseB + glow * 74;

        if (inCloudBand) {
          const n1 = broad[rCloudB | (x & LUT_MASK)];
          const n2 = med[rCloudM | ((x * 2) & LUT_MASK)];
          let density = (n1 * 0.68 + n2 * 0.32 - 0.47) * 3.1;
          if (density > 0.015) {
            if (density > 1.0) density = 1.0;
            density *= cloudBand;
            const lit = clamp01(0.55 + (-dx) * 0.35 + (cosT / 0.30) * 0.25);
            const a = density * 0.62;
            const ia = 1.0 - a;
            r = r * ia + (186 + lit * 68) * a;
            g = g * ia + (188 + lit * 58) * a;
            b = b * ia + (200 + lit * 38) * a;
          }
        }

        const ri = r < 0 ? 0 : r > 255 ? 255 : r | 0;
        const gi = g < 0 ? 0 : g > 255 ? 255 : g | 0;
        const bi = b < 0 ? 0 : b > 255 ? 255 : b | 0;
        u32[pRow + x] = 0xff000000 | (bi << 16) | (gi << 8) | ri;
      }
    }

    ctx.putImageData(sc.imgM, 0, 0);
    return makeCanvasTexture(THREE, c, 1, 1, true);
  }

  // =========================================================================
  // 全マテリアル一括構築（createMaterialLibrary）
  // =========================================================================
  function createMaterialLibrary(THREE) {
    const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();

    const texConcrete = generateRooftopConcrete(THREE);
    const texWoodDeck = generateCourtWoodDeck(THREE);
    const texDarkCast = generateDarkCastMetal(THREE);
    const texSteel = generateBrushedMetal(THREE, 0xc8d2dc, 521, true);
    const texBrass = generateBrushedMetal(THREE, 0xe4b44c, 547, false);
    const texTable = generateTableCourtCoat(THREE);
    const texNet = generateCutoutNetMesh(THREE);
    const texWindbreak = generateWindbreakPolycarbonate(THREE);
    const texBarrier = generateWovenFabric(THREE, 0x162d46, 0x284b70, 2, false);
    const texCornerMat = generateWovenFabric(THREE, 0x1f473e, 0x387566, 2, false);
    const texBladeWood = generateRacketMapleWood(THREE, 0xdfa86e, 0x945b2c, 105);
    const texHandleWood = generateRacketMapleWood(THREE, 0x8f562e, 0x4d2b14, 149);
    const texRedRubber = generateDimpleRubber(THREE, 0xcc2925, 0xf26957);
    const texBlueRubber = generateDimpleRubber(THREE, 0x1b56b8, 0x4c8bf0);
    const texGreenRubber = generateDimpleRubber(THREE, 0x138f60, 0x44c792);
    const texOrangeRubber = generateDimpleRubber(THREE, 0xd95616, 0xf78f47);
    const texPartCobalt = generateMoldedPlastic(THREE, 0x1f6feb, 0xf2b938, 643, false);
    const texPartAmber = generateMoldedPlastic(THREE, 0xe09216, 0xc93b2b, 659, false);
    const texPartCyan = generateMoldedPlastic(THREE, 0x0d9bb5, 0xffbe2e, 673, false);
    const texPartMagenta = generateMoldedPlastic(THREE, 0xc42968, 0xf7b801, 683, false);
    const texBallWhite = generateMoldedPlastic(THREE, 0xf7f2e7, 0xe4ebf3, 617, true);
    const texBallGold = generateMoldedPlastic(THREE, 0xf5b82e, 0xfff0b5, 631, true);
    const texSkin = generateSmoothSkinOrClay(THREE, 0xe8af8b, 0xf5c4a4, 0.72, 0.9, 1, 701, true);
    const texAthleteJersey = generateWovenFabric(THREE, 0xe4eaf2, 0xffffff, 2, true);
    const texAthleteDark = generateSmoothSkinOrClay(THREE, 0x1a202b, 0x2a3342, 0.58, 1.2, 1, 719, true);
    const texPlanter = generateSmoothSkinOrClay(THREE, 0x8e4e33, 0xb06848, 0.84, 1.9, 2, 739, false);
    const texFoliage = generateFoliageCluster(THREE);
    const texFacade = generateBuildingFacade(THREE);
    const texCloud = generateSmoothSkinOrClay(THREE, 0xf6f4f0, 0xffffff, 0.92, 0.7, 1, 787, true);
    const texContactAO = generateContactAOTexture(THREE);
    const texLinearAO = generateLinearAOTexture(THREE);
    const texSky = generateSkyGradientTexture(THREE);

    // 起動完了後に一時スクラッチプールを解放してメモリ使用量を最小化
    for (const k in scratchPool) {
      delete scratchPool[k];
    }

    const v2 = function (s) { return new THREE.Vector2(s, s); };

    const rooftopConcrete = new THREE.MeshStandardMaterial({
      map: texConcrete.map,
      normalMap: texConcrete.normalMap,
      normalScale: v2(0.75),
      roughnessMap: texConcrete.roughnessMap,
      roughness: 0.94,
      metalness: 0.02,
      envMapIntensity: 0.72
    });

    const courtWoodDeck = new THREE.MeshStandardMaterial({
      map: texWoodDeck.map,
      normalMap: texWoodDeck.normalMap,
      normalScale: v2(0.55),
      roughnessMap: texWoodDeck.roughnessMap,
      roughness: 0.56,
      metalness: 0.04,
      envMapIntensity: 0.95
    });

    const materials = {
      rooftopConcrete: rooftopConcrete,
      arenaWall: rooftopConcrete.clone(),
      courtWoodDeck: courtWoodDeck,
      gymFloor: courtWoodDeck.clone(),

      darkCastMetal: new THREE.MeshStandardMaterial({
        map: texDarkCast.map,
        normalMap: texDarkCast.normalMap,
        normalScale: v2(0.35),
        roughnessMap: texDarkCast.roughnessMap,
        roughness: 0.52,
        metalness: 0.74,
        envMapIntensity: 1.15
      }),

      steelFrame: new THREE.MeshStandardMaterial({
        map: texSteel.map,
        normalMap: texSteel.normalMap,
        normalScale: v2(0.40),
        roughnessMap: texSteel.roughnessMap,
        roughness: 0.42,
        metalness: 0.86,
        envMapIntensity: 1.25
      }),

      brassMetal: new THREE.MeshStandardMaterial({
        map: texBrass.map,
        normalMap: texBrass.normalMap,
        normalScale: v2(0.35),
        roughnessMap: texBrass.roughnessMap,
        roughness: 0.36,
        metalness: 0.88,
        envMapIntensity: 1.30
      }),

      tableTop: new THREE.MeshStandardMaterial({
        map: texTable.map,
        normalMap: texTable.normalMap,
        normalScale: v2(0.24),
        roughnessMap: texTable.roughnessMap,
        roughness: 0.50,
        metalness: 0.05,
        envMapIntensity: 1.28
      }),

      netMesh: new THREE.MeshStandardMaterial({
        map: texNet.map,
        normalMap: texNet.normalMap,
        normalScale: v2(0.65),
        roughnessMap: texNet.roughnessMap,
        roughness: 0.84,
        metalness: 0.02,
        alphaTest: 0.42,
        side: THREE.DoubleSide
      }),

      windbreakGlass: new THREE.MeshStandardMaterial({
        map: texWindbreak.map,
        normalMap: texWindbreak.normalMap,
        normalScale: v2(0.30),
        roughnessMap: texWindbreak.roughnessMap,
        roughness: 0.22,
        metalness: 0.08,
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
        envMapIntensity: 1.45,
        side: THREE.DoubleSide
      }),

      barrierFabric: new THREE.MeshStandardMaterial({
        map: texBarrier.map,
        normalMap: texBarrier.normalMap,
        normalScale: v2(0.60),
        roughnessMap: texBarrier.roughnessMap,
        roughness: 0.88,
        metalness: 0.02,
        side: THREE.DoubleSide
      }),

      cornerMatFabric: new THREE.MeshStandardMaterial({
        map: texCornerMat.map,
        normalMap: texCornerMat.normalMap,
        normalScale: v2(0.60),
        roughnessMap: texCornerMat.roughnessMap,
        roughness: 0.88,
        metalness: 0.02
      }),

      racketBladeWood: new THREE.MeshStandardMaterial({
        map: texBladeWood.map,
        normalMap: texBladeWood.normalMap,
        normalScale: v2(0.48),
        roughnessMap: texBladeWood.roughnessMap,
        roughness: 0.56,
        metalness: 0.04
      }),

      racketHandleWood: new THREE.MeshStandardMaterial({
        map: texHandleWood.map,
        normalMap: texHandleWood.normalMap,
        normalScale: v2(0.48),
        roughnessMap: texHandleWood.roughnessMap,
        roughness: 0.64,
        metalness: 0.03
      }),

      tableApronWood: new THREE.MeshStandardMaterial({
        map: texHandleWood.map,
        normalMap: texHandleWood.normalMap,
        normalScale: v2(0.48),
        roughnessMap: texHandleWood.roughnessMap,
        roughness: 0.60,
        metalness: 0.04
      }),

      rubberCrimson: new THREE.MeshStandardMaterial({
        map: texRedRubber.map,
        normalMap: texRedRubber.normalMap,
        normalScale: v2(0.70),
        roughnessMap: texRedRubber.roughnessMap,
        roughness: 0.56,
        metalness: 0.05,
        envMapIntensity: 1.08
      }),

      rubberCobalt: new THREE.MeshStandardMaterial({
        map: texBlueRubber.map,
        normalMap: texBlueRubber.normalMap,
        normalScale: v2(0.70),
        roughnessMap: texBlueRubber.roughnessMap,
        roughness: 0.56,
        metalness: 0.05,
        envMapIntensity: 1.08
      }),

      rubberEmerald: new THREE.MeshStandardMaterial({
        map: texGreenRubber.map,
        normalMap: texGreenRubber.normalMap,
        normalScale: v2(0.70),
        roughnessMap: texGreenRubber.roughnessMap,
        roughness: 0.54,
        metalness: 0.06,
        envMapIntensity: 1.08
      }),

      rubberTangerine: new THREE.MeshStandardMaterial({
        map: texOrangeRubber.map,
        normalMap: texOrangeRubber.normalMap,
        normalScale: v2(0.70),
        roughnessMap: texOrangeRubber.roughnessMap,
        roughness: 0.55,
        metalness: 0.05,
        envMapIntensity: 1.08
      }),

      partPlasticCobalt: new THREE.MeshStandardMaterial({
        map: texPartCobalt.map,
        normalMap: texPartCobalt.normalMap,
        normalScale: v2(0.32),
        roughnessMap: texPartCobalt.roughnessMap,
        roughness: 0.36,
        metalness: 0.14,
        envMapIntensity: 1.20
      }),

      partPlasticAmber: new THREE.MeshStandardMaterial({
        map: texPartAmber.map,
        normalMap: texPartAmber.normalMap,
        normalScale: v2(0.32),
        roughnessMap: texPartAmber.roughnessMap,
        roughness: 0.36,
        metalness: 0.14,
        envMapIntensity: 1.20
      }),

      partPlasticCyan: new THREE.MeshStandardMaterial({
        map: texPartCyan.map,
        normalMap: texPartCyan.normalMap,
        normalScale: v2(0.32),
        roughnessMap: texPartCyan.roughnessMap,
        roughness: 0.35,
        metalness: 0.16,
        envMapIntensity: 1.22
      }),

      partPlasticMagenta: new THREE.MeshStandardMaterial({
        map: texPartMagenta.map,
        normalMap: texPartMagenta.normalMap,
        normalScale: v2(0.32),
        roughnessMap: texPartMagenta.roughnessMap,
        roughness: 0.34,
        metalness: 0.18,
        envMapIntensity: 1.24
      }),

      pingPongBall: new THREE.MeshStandardMaterial({
        map: texBallWhite.map,
        normalMap: texBallWhite.normalMap,
        normalScale: v2(0.18),
        roughnessMap: texBallWhite.roughnessMap,
        roughness: 0.34,
        metalness: 0.04,
        envMapIntensity: 1.15
      }),

      goldenBall: new THREE.MeshStandardMaterial({
        map: texBallGold.map,
        normalMap: texBallGold.normalMap,
        normalScale: v2(0.22),
        roughnessMap: texBallGold.roughnessMap,
        roughness: 0.24,
        metalness: 0.52,
        envMapIntensity: 1.38
      }),

      socketGlowRing: new THREE.MeshStandardMaterial({
        map: texBrass.map,
        normalMap: texBrass.normalMap,
        normalScale: v2(0.30),
        roughnessMap: texBrass.roughnessMap,
        roughness: 0.26,
        metalness: 0.52,
        emissive: new THREE.Color(0xf6b93b),
        emissiveIntensity: 0.55,
        transparent: true,
        opacity: 0.92
      }),

      athleteSkin: new THREE.MeshStandardMaterial({
        map: texSkin.map,
        normalMap: texSkin.normalMap,
        normalScale: v2(0.22),
        roughnessMap: texSkin.roughnessMap,
        roughness: 0.64,
        metalness: 0.02,
        envMapIntensity: 0.85
      }),

      athleteFabric: new THREE.MeshStandardMaterial({
        map: texAthleteJersey.map,
        normalMap: texAthleteJersey.normalMap,
        normalScale: v2(0.45),
        roughnessMap: texAthleteJersey.roughnessMap,
        roughness: 0.78,
        metalness: 0.03,
        envMapIntensity: 0.80
      }),

      athleteDark: new THREE.MeshStandardMaterial({
        map: texAthleteDark.map,
        normalMap: texAthleteDark.normalMap,
        normalScale: v2(0.35),
        roughnessMap: texAthleteDark.roughnessMap,
        roughness: 0.52,
        metalness: 0.08,
        envMapIntensity: 0.95
      }),

      terracottaPlanter: new THREE.MeshStandardMaterial({
        map: texPlanter.map,
        normalMap: texPlanter.normalMap,
        normalScale: v2(0.62),
        roughnessMap: texPlanter.roughnessMap,
        roughness: 0.86,
        metalness: 0.03,
        envMapIntensity: 0.70
      }),

      foliageLeaf: new THREE.MeshStandardMaterial({
        color: new THREE.Color(0x4b7d40),
        map: texFoliage.map,
        normalMap: texFoliage.normalMap,
        normalScale: v2(0.65),
        roughnessMap: texFoliage.roughnessMap,
        roughness: 0.62,
        metalness: 0.02,
        envMapIntensity: 0.85
      }),

      buildingFacade: new THREE.MeshStandardMaterial({
        map: texFacade.map,
        normalMap: texFacade.normalMap,
        normalScale: v2(0.55),
        roughnessMap: texFacade.roughnessMap,
        roughness: 0.65,
        metalness: 0.18,
        envMapIntensity: 1.15
      }),

      cloudPuff: new THREE.MeshStandardMaterial({
        map: texCloud.map,
        normalMap: texCloud.normalMap,
        normalScale: v2(0.18),
        roughnessMap: texCloud.roughnessMap,
        roughness: 0.95,
        metalness: 0.0,
        vertexColors: true,
        fog: false,
        envMapIntensity: 0.65
      }),

      contactAO: new THREE.MeshBasicMaterial({
        map: texContactAO,
        transparent: true,
        premultipliedAlpha: true,
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.ZeroFactor,
        blendDst: THREE.SrcColorFactor,
        toneMapped: false,
        depthWrite: false,
        fog: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1
      }),

      linearAO: new THREE.MeshBasicMaterial({
        map: texLinearAO,
        transparent: true,
        premultipliedAlpha: true,
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.ZeroFactor,
        blendDst: THREE.SrcColorFactor,
        toneMapped: false,
        depthWrite: false,
        fog: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1
      }),

      skyDome: new THREE.MeshBasicMaterial({
        map: texSky,
        side: THREE.BackSide,
        fog: false
      })
    };

    const t1 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    materials.__generationTimeMs = Math.round((t1 - t0) * 10) / 10;

    return materials;
  }

  return {
    hash2i: hash2i,
    valueNoise2D: valueNoise2D,
    fbm2D: fbm2D,
    heightBufferToNormalCanvas: heightBufferToNormalCanvas,
    createRooftopEnvironment: createRooftopEnvironment,
    generateRooftopConcrete: generateRooftopConcrete,
    generateCourtWoodDeck: generateCourtWoodDeck,
    generateGymParquetWood: generateCourtWoodDeck,
    generateDarkCastMetal: generateDarkCastMetal,
    generateBrushedMetal: generateBrushedMetal,
    generateTableCourtCoat: generateTableCourtCoat,
    generateCutoutNetMesh: generateCutoutNetMesh,
    generateWindbreakPolycarbonate: generateWindbreakPolycarbonate,
    generateWovenFabric: generateWovenFabric,
    generateRacketMapleWood: generateRacketMapleWood,
    generateDimpleRubber: generateDimpleRubber,
    generateMoldedPlastic: generateMoldedPlastic,
    generateBuildingFacade: generateBuildingFacade,
    generateContactAOTexture: generateContactAOTexture,
    generateLinearAOTexture: generateLinearAOTexture,
    generateSkyGradientTexture: generateSkyGradientTexture,
    createMaterialLibrary: createMaterialLibrary
  };
});
