/**
 * textures.js
 * ちょい足し ピンポン — 実行時プロシージャルPBRテクスチャ（3×3 Sobel法線・広帯域Roughness・屋上IBL環境マップ）生成＆マテリアル台帳モジュール
 *
 * 【3D品質全面刷新仕様（v3）対応】
 * - 32bit整数ハッシュ（Math.imul）＋周期FBMルックアップテーブル（LUT）＋変数分離1D事前計算テーブル＋再利用スクラッチImageDataプール＋
 *   スライディングレジスタ付き3×3 Sobel法線変換により、全37種PBRマテリアル＋IBL生成を実機 <120ms（VM上でも <400ms）で高速完了。
 * - 不等幅30列×列別独立不等長板割り（隣接目地回避・カテドラル木目・節・ベースライン摩耗）の一枚割りコートデッキ（1024×1024, repeat 1×1）と
 *   ベンチ専用一枚板木目（512×256, repeat 1×1）を分離生成し、周期的タイル反復を根絶。
 * - 裏ソフト粘着ラバー（generateTackySheetRubber）と表ソフト六方最密ディンプルラバー（generateDimpleRubber）および素地マット木材のPBR粗さ対比を確立。
 * - 開始画面画角（仰角 0°〜5.5°）に深いセルリアン〜コバルトブルーが入る天球ドーム（toneMapped: false）と、白浮きを抑えた等倍PMREM屋上IBLを構築。
 * - ACESFilmicToneMapping 下で浮き・白縁を起こさない高遮蔽乗算合成（CustomBlending, toneMapped: false, fog: false）の contactAO / linearAO を提供。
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
   * 0.0〜1.0 の浮動小数点ハイトバッファからスライディング3×3 Sobelフィルタ（1pxあたり3ロード）で
   * タンジェント空間法線マップCanvas（リニアRGB）を超高速生成する共通関数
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

        let tl = heightBuf[rTop + wm];
        let t = heightBuf[rTop];
        let ml = heightBuf[rMid + wm];
        let mc = heightBuf[rMid];
        let bl = heightBuf[rBot + wm];
        let b = heightBuf[rBot];

        for (let x = 0; x < w; x++) {
          const xp1 = (x + 1) & wm;
          const tr = heightBuf[rTop + xp1];
          const mr = heightBuf[rMid + xp1];
          const br = heightBuf[rBot + xp1];

          const nx = -((tr + mr + mr + br) - (tl + ml + ml + bl)) * s;
          const ny = ((bl + b + b + br) - (tl + t + t + tr)) * s;
          const s2 = nx * nx + ny * ny;
          const invLen = s2 < 8.0 ? invTbl[(s2 * 255.875) | 0] : (127.5 / Math.sqrt(1.0 + s2));

          const rB = (nx * invLen + 127.5) | 0;
          const gB = (ny * invLen + 127.5) | 0;
          const bB = (invLen + 127.5) | 0;
          i32[rMid + x] = 0xff000000 | (bB << 16) | (gB << 8) | rB;

          tl = t; t = tr;
          ml = mc; mc = mr;
          bl = b; b = br;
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
  // プロシージャル屋上IBL環境マップ生成（PMREMGenerator + 等倍コントラスト + setRenderTarget復帰）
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
    const cZenith = new THREE.Color(0x0e2a5c);
    const cMidSky = new THREE.Color(0x265aa0);
    const cHorizon = new THREE.Color(0xd28e54);
    const cGroundBounce = new THREE.Color(0x241c16);
    const cNadir = new THREE.Color(0x0f0c0a);
    const tmpCol = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const ny = pos.getY(i) / 42;
      if (ny >= 0) {
        if (ny < 0.24) {
          tmpCol.copy(cHorizon).lerp(cMidSky, Math.pow(ny / 0.24, 0.72));
        } else {
          tmpCol.copy(cMidSky).lerp(cZenith, Math.pow((ny - 0.24) / 0.76, 0.88));
        }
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

    const sunDir = new THREE.Vector3(-9.2, 5.6, 4.2).normalize();
    const sunHaloGeom = new THREE.SphereGeometry(5.4, 20, 16);
    const sunHaloMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.32, 1.02, 0.68),
      toneMapped: false
    });
    const sunHalo = new THREE.Mesh(sunHaloGeom, sunHaloMat);
    sunHalo.position.copy(sunDir).multiplyScalar(34);
    envScene.add(sunHalo);
    disposables.push(sunHaloGeom, sunHaloMat);

    const sunCoreGeom = new THREE.SphereGeometry(2.2, 20, 16);
    const sunCoreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(4.2, 3.5, 2.5),
      toneMapped: false
    });
    const sunCore = new THREE.Mesh(sunCoreGeom, sunCoreMat);
    sunCore.position.copy(sunDir).multiplyScalar(31);
    envScene.add(sunCore);
    disposables.push(sunCoreGeom, sunCoreMat);

    const cloudConfigs = [
      { pos: [-18, 12, -26], scale: [10, 3.8, 3], col: [0.96, 0.88, 0.78] },
      { pos: [16, 14, -28], scale: [11, 4.0, 3], col: [0.76, 0.82, 0.92] },
      { pos: [24, 10, 12], scale: [9, 3.5, 3], col: [0.70, 0.78, 0.90] },
      { pos: [0, -14, 2], scale: [20, 2.0, 20], col: [0.18, 0.14, 0.11] }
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
  // 1. 屋上防水モルタル床・パラペット壁テクスチャ (1024×1024, repeat 4×4)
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

    const distLut = new Int32Array(256);
    for (let i = 0; i < 256; i++) {
      distLut[i] = i < (256 - i) ? i : (256 - i);
    }

    for (let y = 0; y < h; y++) {
      const cellY4 = (y >> 8) << 2;
      const distY = distLut[y & 255];
      const rowBroad = ((y >> 2) & LUT_MASK) << 8;
      const rowMed = ((y >> 1) & LUT_MASK) << 8;
      const rowFine = (y & LUT_MASK) << 8;
      const rowSpeck = (y & 255) << 8;
      const pRow = y * w;

      if (distY < 2) {
        for (let x = 0; x < w; x++) {
          const p = pRow + x;
          hBuf[p] = 0.08;
          u32M[p] = 0xff18191a;
          u32R[p] = 0xfff5f5f5;
        }
        continue;
      }

      for (let x = 0; x < w; x++) {
        const distX = distLut[x & 255];
        const p = pRow + x;

        if (distX < 2) {
          hBuf[p] = 0.08;
          u32M[p] = 0xff18191a;
          u32R[p] = 0xfff5f5f5;
          continue;
        }

        const minJoint = distX < distY ? distX : distY;
        const slabTint = slabTints[cellY4 | (x >> 8)];
        const macroWeather = broad[rowBroad | ((x >> 2) & LUT_MASK)];
        const medPatch = med[rowMed | ((x >> 1) & LUT_MASK)];
        const fineAgg = fine[rowFine | (x & LUT_MASK)];
        const sand = speck[rowSpeck | ((x * 7) & 255)];

        let tone = 0.50 + (macroWeather - 0.5) * 0.36 + (medPatch - 0.5) * 0.18 + (fineAgg - 0.5) * 0.12 + sand * 0.06;
        if (tone < 0) tone = 0; else if (tone > 1) tone = 1;

        let r = 82 + tone * 38 + slabTint;
        let g = 80 + tone * 36 + slabTint * 0.95;
        let b = 76 + tone * 34 + slabTint * 0.90;

        let heightVal = 0.56 + (fineAgg - 0.5) * 0.22 + (medPatch - 0.5) * 0.13 + sand * 0.06;
        let roughNorm = 0.94 - fineAgg * 0.06 + sand * 0.03;

        if (macroWeather < 0.44) {
          let damp = (0.44 - macroWeather) * 3.333333;
          if (damp > 1.0) damp = 1.0;
          const dampMul = 1.0 - 0.26 * damp;
          r *= dampMul;
          g *= dampMul;
          b *= dampMul;
          roughNorm = roughNorm * (1.0 - damp) + 0.62 * damp;
        }

        if (minJoint < 4) {
          const jf = (minJoint - 1.8) * 0.4545;
          r = 26 + (r - 26) * jf;
          g = 25 + (g - 25) * jf;
          b = 24 + (b - 24) * jf;
          heightVal = 0.08 + (heightVal - 0.08) * jf;
          roughNorm = 0.96;
        } else if (minJoint < 7) {
          heightVal += 0.025;
        }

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

    return finalizePbrTriplet(THREE, surf, w, h, 2.4, 4, 4);
  }

  // =========================================================================
  // 2. 不等幅30列・非周期一枚割り木製コートデッキ (1024×1024, repeat 1×1)
  // =========================================================================
  function generateCourtWoodDeck(THREE) {
    const w = 1024, h = 1024;
    const luts = getNoiseLuts();
    const broad = luts.broad, grain = luts.grain, sin1024 = luts.sin1024, speck = luts.speck;
    const surf = createColorRoughCanvases(w, h);
    const u32M = surf.u32M, u32R = surf.u32R, hBuf = surf.heightBuf;

    const cols = 30;
    const wRaw = new Float32Array(cols);
    let wSum = 0;
    for (let c = 0; c < cols; c++) {
      wRaw[c] = 0.62 + hash2i(c, 3, 157) * 0.78;
      wSum += wRaw[c];
    }
    const colW = new Int32Array(cols);
    let intSum = 0;
    for (let c = 0; c < cols; c++) {
      const cw = Math.max(22, Math.min(47, Math.round((wRaw[c] / wSum) * w)));
      colW[c] = cw;
      intSum += cw;
    }
    let guard = 0;
    while (intSum !== w && guard < 256) {
      const idx = (guard * 7) % cols;
      if (intSum < w && colW[idx] < 47) {
        colW[idx]++;
        intSum++;
      } else if (intSum > w && colW[idx] > 22) {
        colW[idx]--;
        intSum--;
      }
      guard++;
    }

    const colOfX = new Uint8Array(w);
    const lxOfX = new Float32Array(w);
    const uInCol = new Float32Array(w);
    const edgeDistX = new Float32Array(w);
    const screw1X = new Float32Array(w);
    const screw2X = new Float32Array(w);
    let xCursor = 0;
    for (let c = 0; c < cols; c++) {
      const cw = colW[c];
      const invCw = 1.0 / cw;
      for (let lx = 0; lx < cw; lx++) {
        const x = xCursor + lx;
        const lxf = lx + 0.5;
        colOfX[x] = c;
        lxOfX[x] = lxf;
        uInCol[x] = lxf * invCw;
        const dR = cw - lxf;
        edgeDistX[x] = lxf < dR ? lxf : dR;
        const d1 = lxf - cw * 0.24;
        const d2 = lxf - cw * 0.76;
        screw1X[x] = d1 * d1;
        screw2X[x] = d2 * d2;
      }
      xCursor += cw;
    }

    const maxPlanks = cols * 4;
    const plankToneTbl = new Float32Array(maxPlanks);
    const plankWarmTbl = new Float32Array(maxPlanks);
    const grainCenterU = new Float32Array(maxPlanks);
    const grainFreq = new Float32Array(maxPlanks);
    const grainArch = new Float32Array(maxPlanks);
    const grainSeedOff = new Uint8Array(maxPlanks);
    const hasKnot = new Uint8Array(maxPlanks);
    const knotX = new Float32Array(maxPlanks);
    const knotY = new Float32Array(maxPlanks);
    const knotR = new Float32Array(maxPlanks);

    // メモリ局所性を高める [y * 30 + c] レイアウト
    const segOfYC = new Uint8Array(h * cols);
    const lyOfYC = new Float32Array(h * cols);
    const archTermYC = new Float32Array(h * cols);
    const edgeYOfYC = new Float32Array(h * cols);

    let prevJoints = [];
    for (let c = 0; c < cols; c++) {
      const nSeg = 2 + (Math.floor(hash2i(c, 9, 271) * 3) % 3);
      const lenRaw = new Float32Array(nSeg);
      let lSum = 0;
      for (let s = 0; s < nSeg; s++) {
        lenRaw[s] = 0.55 + hash2i(c, s + 20, 389) * 0.90;
        lSum += lenRaw[s];
      }
      const segLen = new Int32Array(nSeg);
      let sIntSum = 0;
      for (let s = 0; s < nSeg; s++) {
        const sl = Math.max(120, Math.round((lenRaw[s] / lSum) * h));
        segLen[s] = sl;
        sIntSum += sl;
      }
      let sg = 0;
      while (sIntSum !== h && sg < 128) {
        const si = sg % nSeg;
        if (sIntSum < h) {
          segLen[si]++;
          sIntSum++;
        } else if (sIntSum > h && segLen[si] > 120) {
          segLen[si]--;
          sIntSum--;
        }
        sg++;
      }

      const segStart = new Int32Array(nSeg);
      let acc = 0;
      for (let s = 0; s < nSeg; s++) {
        segStart[s] = acc;
        acc += segLen[s];
      }

      let phaseY = Math.floor(hash2i(c, 41, 503) * 1024) & 1023;
      for (let attempt = 0; attempt < 8; attempt++) {
        let tooClose = false;
        for (let s = 0; s < nSeg; s++) {
          const jy = (segStart[s] - phaseY + 1024) & 1023;
          for (let pj = 0; pj < prevJoints.length; pj++) {
            const diff = Math.abs(jy - prevJoints[pj]);
            const cDiff = diff < (1024 - diff) ? diff : (1024 - diff);
            if (cDiff < 28) {
              tooClose = true;
              break;
            }
          }
          if (tooClose) break;
        }
        if (!tooClose) break;
        phaseY = (phaseY + 137) & 1023;
      }

      const curJoints = [];
      for (let s = 0; s < nSeg; s++) {
        curJoints.push((segStart[s] - phaseY + 1024) & 1023);

        const pId = c * 4 + s;
        plankToneTbl[pId] = hash2i(c, s, 47);
        plankWarmTbl[pId] = hash2i(c + 31, s + 13, 89) - 0.5;
        grainCenterU[pId] = 0.18 + hash2i(c, s, 613) * 0.64;
        grainFreq[pId] = 9.5 + hash2i(c, s, 719) * 9.5;
        grainArch[pId] = (hash2i(c, s, 757) - 0.5) * 5.2;
        grainSeedOff[pId] = (hash2i(c, s, 797) * 255) | 0;

        if (segLen[s] >= 90 && hash2i(c, s, 829) < 0.35) {
          hasKnot[pId] = 1;
          knotX[pId] = (0.28 + hash2i(c, s, 863) * 0.44) * colW[c];
          knotY[pId] = 28.0 + hash2i(c, s, 911) * (segLen[s] - 56.0);
          knotR[pId] = 5.0 + hash2i(c, s, 953) * 4.0;
        }
      }
      prevJoints = curJoints;

      for (let y = 0; y < h; y++) {
        const sy = (y + phaseY) & 1023;
        let sIdx = nSeg - 1;
        for (let s = 0; s < nSeg - 1; s++) {
          if (sy < segStart[s + 1]) {
            sIdx = s;
            break;
          }
        }
        const ly = (sy - segStart[sIdx]) + 0.5;
        const sl = segLen[sIdx];
        const dBot = sl - ly;
        const dv = ly / sl - 0.5;
        const pId = c * 4 + sIdx;
        const yc = y * cols + c;
        segOfYC[yc] = sIdx;
        lyOfYC[yc] = ly;
        archTermYC[yc] = dv * dv * grainArch[pId];
        edgeYOfYC[yc] = ly < dBot ? ly : dBot;
      }
    }

    const uCathedralTbl = new Float32Array(w * 4);
    for (let x = 0; x < w; x++) {
      const c = colOfX[x];
      const u = uInCol[x];
      const base4 = x << 2;
      for (let s = 0; s < 4; s++) {
        const pId = c * 4 + s;
        const du = u - grainCenterU[pId];
        uCathedralTbl[base4 | s] = Math.sqrt(du * du + 0.008) * grainFreq[pId];
      }
    }

    const wearExpX = new Float32Array(w);
    for (let x = 0; x < w; x++) {
      const dx = x / w - 0.5;
      wearExpX[x] = Math.exp(-(dx * dx) / 0.14);
    }
    const wearExpY = new Float32Array(h);
    for (let y = 0; y < h; y++) {
      const ny = y / h;
      const dy1 = ny - 0.18;
      const dy2 = ny - 0.82;
      wearExpY[y] = Math.exp(-(dy1 * dy1) / 0.03) + Math.exp(-(dy2 * dy2) / 0.03);
    }

    for (let y = 0; y < h; y++) {
      const wy = wearExpY[y];
      const ycBase = y * cols;
      const rowBroad = ((y >> 2) & LUT_MASK) << 8;
      const rowGrain = ((y >> 2) & LUT_MASK) << 8;
      const rowPore = ((y >> 2) & 255) << 8;
      const pRow = y * w;

      for (let x = 0; x < w; x++) {
        const p = pRow + x;
        const edgeX = edgeDistX[x];
        if (edgeX < 1.8) {
          hBuf[p] = 0.08;
          u32M[p] = 0xff0b0e12;
          u32R[p] = 0xfffafafa;
          continue;
        }

        const c = colOfX[x];
        const ycIdx = ycBase + c;
        const edgeY = edgeYOfYC[ycIdx];
        if (edgeY < 2.0) {
          hBuf[p] = 0.08;
          u32M[p] = 0xff0b0e12;
          u32R[p] = 0xfffafafa;
          continue;
        }

        const sIdx = segOfYC[ycIdx];
        const pId = (c << 2) | sIdx;
        const plankTone = plankToneTbl[pId];
        const plankWarm = plankWarmTbl[pId];
        const seedOff = grainSeedOff[pId];

        const macroSun = broad[rowBroad | ((x >> 2) & LUT_MASK)];
        const gWarp = grain[rowGrain | (((x >> 1) + seedOff) & LUT_MASK)];

        let knotCore = 0.0;
        let knotSwirl = 0.0;
        if (hasKnot[pId]) {
          const kdy = lyOfYC[ycIdx] - knotY[pId];
          const kr = knotR[pId];
          if (kdy > -kr * 4.8 && kdy < kr * 4.8) {
            const kdx = lxOfX[x] - knotX[pId];
            const kd2 = kdx * kdx + kdy * kdy * 0.38;
            const kr2 = kr * kr;
            if (kd2 < kr2 * 9.0) {
              const tSw = 1.0 - kd2 / (kr2 * 9.0);
              knotSwirl = tSw * tSw * 2.6;
              if (kd2 < kr2) {
                knotCore = 1.0 - kd2 / kr2;
              }
            }
          }
        }

        const cathedral = uCathedralTbl[(x << 2) | sIdx] + archTermYC[ycIdx] + gWarp * 3.2 + knotSwirl;
        const ring = sin1024[((cathedral * 1024) | 0) & 1023] * 0.5 + 0.5;
        const pore = speck[rowPore | ((x + seedOff) & 255)] > 0.39 ? -0.10 : 0.0;

        let k = plankTone * 0.70 + ring * 0.22 + (macroSun - 0.5) * 0.10 + pore * 0.55;
        if (k < 0) k = 0; else if (k > 1) k = 1;

        let r, g, b;
        if (k < 0.5) {
          const t = k * 2.0;
          r = 56 + 50 * t;
          g = 32 + 29 * t;
          b = 16 + 13 * t;
        } else {
          const t = (k - 0.5) * 2.0;
          r = 106 + 52 * t;
          g = 61 + 35 * t;
          b = 29 + 18 * t;
        }
        r += plankWarm * 18.0;
        g += plankWarm * 6.0;
        b -= plankWarm * 5.0;

        let heightVal = 0.64 + ring * 0.15 + pore * 0.85 + (plankTone - 0.5) * 0.06;
        let roughNorm = 0.66 + (1.0 - ring) * 0.20 - plankTone * 0.06 - pore * 0.36;

        if (knotCore > 0.0) {
          const kc = knotCore * 0.88;
          const ikc = 1.0 - kc;
          r = r * ikc + 38.0 * kc;
          g = g * ikc + 21.0 * kc;
          b = b * ikc + 11.0 * kc;
          heightVal -= knotCore * 0.12;
          roughNorm += knotCore * 0.10;
        }

        let wear = wearExpX[x] * wy;
        if (wear > 0.002) {
          if (wear > 1.0) wear = 1.0;
          const wMul = 1.0 - 0.08 * wear;
          r *= wMul;
          g *= wMul;
          b *= wMul;
          roughNorm -= 0.16 * wear;
        }

        if (edgeX < 3.0 || edgeY < 3.2) {
          r *= 0.84;
          g *= 0.84;
          b *= 0.84;
          heightVal *= 0.76;
        } else if (edgeY > 8.4 && edgeY < 13.6) {
          const dyS = edgeY - 11.0;
          const dy2 = dyS * dyS;
          const d1 = screw1X[x] + dy2;
          const d2 = screw2X[x] + dy2;
          if ((d1 < d2 ? d1 : d2) < 4.84) {
            r = 46;
            g = 40;
            b = 35;
            heightVal = 0.20;
            roughNorm = 0.44;
          }
        }

        if (roughNorm < 0.12) roughNorm = 0.12;
        else if (roughNorm > 0.99) roughNorm = 0.99;

        hBuf[p] = heightVal < 0 ? 0 : heightVal > 1 ? 1 : heightVal;
        const ri = r < 0 ? 0 : r > 255 ? 255 : r | 0;
        const gi = g < 0 ? 0 : g > 255 ? 255 : g | 0;
        const bi = b < 0 ? 0 : b > 255 ? 255 : b | 0;
        const rg = (roughNorm * 255) | 0;
        u32M[p] = 0xff000000 | (bi << 16) | (gi << 8) | ri;
        u32R[p] = 0xff000000 | (rg << 16) | (rg << 8) | rg;
      }
    }

    return finalizePbrTriplet(THREE, surf, w, h, 2.15, 1, 1);
  }

  // =========================================================================
  // 2b. ベンチ座板・背板専用 一枚板長手木目テクスチャ (512×256, repeat 1×1)
  // =========================================================================
  function generateBenchSlatWood(THREE) {
    const w = 512, h = 256;
    const luts = getNoiseLuts();
    const broad = luts.broad, grain = luts.grain, sin1024 = luts.sin1024, speck = luts.speck;
    const surf = createColorRoughCanvases(w, h);
    const u32M = surf.u32M, u32R = surf.u32R, hBuf = surf.heightBuf;

    const nxArchTbl = new Float32Array(w);
    for (let x = 0; x < w; x++) {
      const nx = x / w - 0.5;
      nxArchTbl[x] = nx * nx * 2.2;
    }

    for (let y = 0; y < h; y++) {
      const ny = y / h - 0.5;
      const nyCath = Math.sqrt(ny * ny + 0.015) * 14.0;
      const rowG = (y & LUT_MASK) << 8;
      const rowB = ((y >> 1) & LUT_MASK) << 8;
      const rowS = (y & 255) << 8;
      const pRow = y * w;

      for (let x = 0; x < w; x++) {
        const gVal = grain[rowG | ((x >> 1) & LUT_MASK)];
        const sheen = broad[rowB | ((x >> 1) & LUT_MASK)];
        const cathedral = nyCath + nxArchTbl[x] + gVal * 2.6;
        const streak = sin1024[((cathedral * 1024) | 0) & 1023] * 0.5 + 0.5;
        const pore = speck[rowS | ((x >> 1) & 255)] > 0.41 ? -0.11 : 0.0;
        let k = 0.24 + streak * 0.52 + (sheen - 0.5) * 0.24 + pore;
        if (k < 0) k = 0; else if (k > 1) k = 1;

        const r = (79 + 61 * k) | 0;
        const g = (43 + 38 * k) | 0;
        const b = (20 + 21 * k) | 0;
        const rg = ((0.68 + (1.0 - streak) * 0.24 - pore * 0.30) * 255) | 0;

        const p = pRow + x;
        const hv = 0.52 + streak * 0.22 + pore * 0.70;
        hBuf[p] = hv < 0 ? 0 : hv > 1 ? 1 : hv;
        u32M[p] = 0xff000000 | (b << 16) | (g << 8) | r;
        u32R[p] = 0xff000000 | (rg << 16) | (rg << 8) | rg;
      }
    }

    return finalizePbrTriplet(THREE, surf, w, h, 1.65, 1, 1);
  }

  // =========================================================================
  // 3. 卓球台天板 濃紺インディゴ塗装＋チョーク白線＋打球摩耗ポリッシュ (1024×1024, repeat 1×1)
  // =========================================================================
  function generateTableCourtCoat(THREE) {
    const w = 1024, h = 1024;
    const luts = getNoiseLuts();
    const broad = luts.broad, fine = luts.fine, grain = luts.grain, speck = luts.speck;
    const surf = createColorRoughCanvases(w, h);
    const u32M = surf.u32M, u32R = surf.u32R, hBuf = surf.heightBuf;

    const expX = new Float32Array(w);
    const vigX2 = new Float32Array(w);
    const whiteLineX = new Uint8Array(w);
    for (let x = 0; x < w; x++) {
      const nx = x / w;
      const dxc = (nx - 0.50) / 0.26;
      expX[x] = Math.exp(-dxc * dxc);
      const vx = (nx - 0.5) * 1.25;
      vigX2[x] = vx * vx * 0.26;
      if (x < 22 || x > w - 23 || (x >= 509 && x <= 515)) whiteLineX[x] = 1;
    }

    for (let y = 0; y < h; y++) {
      const ny = y / h;
      const dyNear = (ny - 0.73) / 0.16;
      const dyFar = (ny - 0.27) / 0.16;
      const expY = (Math.exp(-dyNear * dyNear) + Math.exp(-dyFar * dyFar)) * 0.92;
      const vy = (ny - 0.5) * 1.15;
      const vy2Term = vy * vy * 0.26;
      const isBorderY = (y < 22 || y > h - 23);

      const rowBroad = ((y >> 2) & LUT_MASK) << 8;
      const rowFine = (y & LUT_MASK) << 8;
      const rowScuff = ((y * 3) & LUT_MASK) << 8;
      const rowSpeck = (y & 255) << 8;
      const pRow = y * w;

      for (let x = 0; x < w; x++) {
        let rallyPolish = expX[x] * expY;
        if (rallyPolish > 1.0) rallyPolish = 1.0;

        const satinGrain = fine[rowFine | (x & LUT_MASK)];
        const microStipple = speck[rowSpeck | (x & 255)];

        let r, g, b, heightVal, roughNorm;
        if (isBorderY || whiteLineX[x]) {
          const delta = (satinGrain - 0.5) * 7.0 - rallyPolish * 4.0;
          r = 234 + delta;
          g = 237 + delta;
          b = 242 + delta;
          heightVal = 0.60 + microStipple * 0.05 + satinGrain * 0.04;
          roughNorm = 0.76 - rallyPolish * 0.12 + (satinGrain - 0.5) * 0.06;
        } else {
          const subtleCloud = broad[rowBroad | ((x >> 2) & LUT_MASK)];
          const scuffStreak = grain[rowScuff | (x & LUT_MASK)];
          let tone = 0.42 + (subtleCloud - 0.5) * 0.24 + rallyPolish * 0.36 - vigX2[x] - vy2Term;
          if (tone < 0) tone = 0; else if (tone > 1) tone = 1;
          const scuff = rallyPolish * (scuffStreak - 0.46) * 8.0;
          const sg = satinGrain - 0.5;

          r = 10 + tone * 12 + sg * 4 + scuff * 0.6;
          g = 34 + tone * 22 + sg * 5 + scuff * 0.8;
          b = 78 + tone * 34 + sg * 7 + scuff * 1.1;

          heightVal = 0.50 + sg * 0.10 + microStipple * 0.05 - rallyPolish * 0.03;
          roughNorm = 0.74 - rallyPolish * 0.50 + sg * 0.06;
        }

        if (roughNorm < 0.18) roughNorm = 0.18;
        else if (roughNorm > 0.96) roughNorm = 0.96;

        const p = pRow + x;
        hBuf[p] = heightVal < 0 ? 0 : heightVal > 1 ? 1 : heightVal;
        const ri = r < 0 ? 0 : r > 255 ? 255 : r | 0;
        const gi = g < 0 ? 0 : g > 255 ? 255 : g | 0;
        const bi = b < 0 ? 0 : b > 255 ? 255 : b | 0;
        const rg = (roughNorm * 255) | 0;
        u32M[p] = 0xff000000 | (bi << 16) | (gi << 8) | ri;
        u32R[p] = 0xff000000 | (rg << 16) | (rg << 8) | rg;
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

        const k = 0.82 + sheen * 0.28 + stipple * 0.14 + micro * 0.08;
        const p = pRow + x;
        const hv = 0.5 + (stipple - 0.5) * 0.25 + micro * 0.14;
        hBuf[p] = hv < 0 ? 0 : hv > 1 ? 1 : hv;
        const r = (24 * k) | 0, g = (30 * k) | 0, b = (40 * k) | 0;
        const rg = ((0.58 + (1 - sheen) * 0.32 + (stipple - 0.5) * 0.14) * 255) | 0;
        const rgc = rg < 0 ? 0 : rg > 255 ? 255 : rg;
        u32M[p] = 0xff000000 | (b << 16) | (g << 8) | r;
        u32R[p] = 0xff000000 | (rgc << 16) | (rgc << 8) | rgc;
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
    const c0 = cTint[0], c1 = cTint[1], c2 = cTint[2];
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
        let k = 0.88 + brushLine + scratch + spangle + (sheen - 0.5) * 0.20;
        if (k < 0) k = 0; else if (k > 1) k = 1;
        const f = 0.78 + k * 0.32;

        const p = pRow + x;
        const hv = 0.5 + brushLine * 0.55 + scratch * 0.65 + spangle * 0.4;
        hBuf[p] = hv < 0 ? 0 : hv > 1 ? 1 : hv;
        const ri = c0 * f, gi = c1 * f, bi = c2 * f;
        const rc = ri > 255 ? 255 : ri | 0;
        const gc = gi > 255 ? 255 : gi | 0;
        const bc = bi > 255 ? 255 : bi | 0;
        const rg = ((0.52 + (0.5 - brushLine) * 0.42 - spangle * 0.35 + (0.5 - sheen) * 0.18) * 255) | 0;
        const rgc = rg < 0 ? 0 : rg > 255 ? 255 : rg;
        u32M[p] = 0xff000000 | (bc << 16) | (gc << 8) | rc;
        u32R[p] = 0xff000000 | (rgc << 16) | (rgc << 8) | rgc;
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
    const transparentNavy = packRGBA(20, 38, 58, 0);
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
          const shade = 0.68 + profile * 0.32 + twist * 0.16;
          u32M[p] = packRGBA(24 * shade, 46 * shade, 70 * shade, 255);
          u32R[p] = packGray((0.76 + (1 - twist) * 0.20) * 255);
        }
      }
    }
    return finalizePbrTriplet(THREE, surf, w, h, 2.2, 14, 2);
  }

  // =========================================================================
  // 7. スモークブルーグレー中空ツインウォール防風ポリカーボネート板 (512×512)
  // =========================================================================
  function generateWindbreakPolycarbonate(THREE) {
    const w = 512, h = 512;
    const luts = getNoiseLuts();
    const fine = luts.fine, sin1024 = luts.sin1024;
    const surf = createColorRoughCanvases(w, h);
    const u32M = surf.u32M, u32R = surf.u32R, hBuf = surf.heightBuf;

    const ribTbl = new Float32Array(w);
    const ribWallTbl = new Float32Array(w);
    for (let x = 0; x < w; x++) {
      ribTbl[x] = sin1024[((x & 15) * 64) & 1023];
      const lx = x & 15;
      ribWallTbl[x] = (lx === 0 || lx === 15) ? 1.0 : 0.0;
    }

    for (let y = 0; y < h; y++) {
      const skySheen = 0.92 + (1.0 - y / h) * 0.14;
      const rF = ((y * 2) & LUT_MASK) << 8;
      const pRow = y * w;
      for (let x = 0; x < w; x++) {
        const rib = ribTbl[x];
        const wall = ribWallTbl[x];
        const frost = fine[rF | ((x * 2) & LUT_MASK)];
        const sVal = sin1024[((x + y) * 6) & 1023];
        const diagSpec = sVal > 0 ? sVal * 0.14 : 0.0;

        const p = pRow + x;
        const hv = 0.50 + rib * 0.16 - wall * 0.12 + (frost - 0.5) * 0.04;
        hBuf[p] = hv < 0 ? 0 : hv > 1 ? 1 : hv;
        const lum = skySheen * (0.94 + rib * 0.05 + diagSpec) * (1.0 - wall * 0.12);
        const r = (84 * lum) | 0, g = (118 * lum) | 0, b = (144 * lum) | 0;
        let rn = 0.62 - diagSpec * 1.4 + wall * 0.25 + (frost - 0.5) * 0.08;
        if (rn < 0.1) rn = 0.1; else if (rn > 0.98) rn = 0.98;
        const rg = (rn * 255) | 0;
        u32M[p] = 0xff000000 | (b << 16) | (g << 8) | r;
        u32R[p] = 0xff000000 | (rg << 16) | (rg << 8) | rg;
      }
    }
    return finalizePbrTriplet(THREE, surf, w, h, 1.2, 2, 1);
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
          const rg = ((0.76 + (1 - weave) * 0.22) * 255) | 0;
          u32R[p] = 0xff000000 | (rg << 16) | (rg << 8) | rg;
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
  // 9. ラケット素地メイプル／ウォルナット木材テクスチャ (512×512, マット導管仕上げ・共有法線キャッシュ)
  // =========================================================================
  let cachedRacketWoodNR = null;

  function generateRacketMapleWood(THREE, baseHex, darkHex) {
    const w = 512, h = 512;
    const luts = getNoiseLuts();
    const grain = luts.grain, sin1024 = luts.sin1024, speck = luts.speck;

    if (!cachedRacketWoodNR) {
      const surf = createColorRoughCanvases(w, h);
      const u32R = surf.u32R, hBuf = surf.heightBuf;
      const kBuf = new Float32Array(w * h);
      const sd = 105;

      for (let y = 0; y < h; y++) {
        const rG = ((y + sd) & LUT_MASK) << 8;
        const rS = (((y >> 2) + sd) & 255) << 8;
        const pRow = y * w;
        for (let x = 0; x < w; x++) {
          const n = grain[rG | ((x >> 1) & LUT_MASK)];
          const streak = sin1024[((x * 26 + n * 4300) | 0) & 1023] * 0.5 + 0.5;
          const pore = speck[rS | (x & 255)] > 0.40 ? -0.20 : 0;
          let k = streak * 0.72 + n * 0.28 + pore;
          if (k < 0) k = 0; else if (k > 1) k = 1;

          const p = pRow + x;
          kBuf[p] = k;
          const hv = 0.45 + k * 0.36 + pore * 0.72;
          hBuf[p] = hv < 0 ? 0 : hv > 1 ? 1 : hv;
          let rn = 0.82 + (1 - k) * 0.16 - pore * 0.3;
          if (rn > 1.0) rn = 1.0;
          const rg = (rn * 255) | 0;
          u32R[p] = 0xff000000 | (rg << 16) | (rg << 8) | rg;
        }
      }
      surf.ctxRough.putImageData(surf.imgR, 0, 0);
      cachedRacketWoodNR = {
        kBuf: kBuf,
        cNormal: heightBufferToNormalCanvas(hBuf, w, h, 1.9),
        cRough: surf.cRough
      };
    }

    const cMap = document.createElement('canvas');
    cMap.width = w; cMap.height = h;
    const ctxM = cMap.getContext('2d');
    const sc = getScratchPoolEntry(ctxM, w, h);
    const i32M = sc.i32M;
    const kBuf = cachedRacketWoodNR.kBuf;

    const cLight = hexToRgb(baseHex || 0xd69c62);
    const cDark = hexToRgb(darkHex || 0x824c23);
    const dr = cLight[0] - cDark[0], dg = cLight[1] - cDark[1], db = cLight[2] - cDark[2];

    const total = w * h;
    for (let p = 0; p < total; p++) {
      const k = kBuf[p];
      i32M[p] = 0xff000000 | (((cDark[2] + db * k) | 0) << 16) | (((cDark[1] + dg * k) | 0) << 8) | ((cDark[0] + dr * k) | 0);
    }
    ctxM.putImageData(sc.imgM, 0, 0);

    return {
      map: makeCanvasTexture(THREE, cMap, 1, 1, true),
      normalMap: makeCanvasTexture(THREE, cachedRacketWoodNR.cNormal, 1, 1, false),
      roughnessMap: makeCanvasTexture(THREE, cachedRacketWoodNR.cRough, 1, 1, false),
      resolution: '512x512'
    };
  }

  // =========================================================================
  // 10a. 裏ソフト粘着トップシートラバー（滑らかな光沢 roughness=0.20 ＋ 中央打球擦れ 0.48）(512×512, repeat 1×1)
  // =========================================================================
  let cachedTackyProfile = null;

  function getTackyRubberSharedProfile() {
    if (cachedTackyProfile) return cachedTackyProfile;
    const w = 512, h = 512;
    const luts = getNoiseLuts();
    const broad = luts.broad, fine = luts.fine, grain = luts.grain, speck = luts.speck;

    const cRough = document.createElement('canvas');
    cRough.width = w; cRough.height = h;
    const ctxR = cRough.getContext('2d');
    const sc = getScratchPoolEntry(ctxR, w, h);
    const u32R = sc.i32R;
    const hBuf = sc.heightBuf;
    const scuffBuf = new Float32Array(w * h);

    const sweetExpX = new Float32Array(w);
    for (let x = 0; x < w; x++) {
      const dx = (x / w - 0.50) / 0.23;
      sweetExpX[x] = Math.exp(-dx * dx * 1.35);
    }
    const sweetExpY = new Float32Array(h);
    for (let y = 0; y < h; y++) {
      const dy = (y / h - 0.54) / 0.21;
      sweetExpY[y] = Math.exp(-dy * dy * 1.35);
    }

    for (let y = 0; y < h; y++) {
      const sy = sweetExpY[y];
      const rB = ((y >> 1) & LUT_MASK) << 8;
      const rF = ((y * 2) & LUT_MASK) << 8;
      const rG = ((y * 3) & LUT_MASK) << 8;
      const rS = (y & 255) << 8;
      const pRow = y * w;

      for (let x = 0; x < w; x++) {
        const sweetEnv = sweetExpX[x] * sy;
        const microBubble = fine[rF | ((x * 2) & LUT_MASK)];
        const pore = speck[rS | (x & 255)];
        const streak = grain[rG | (x & LUT_MASK)];
        const sheen = broad[rB | ((x >> 1) & LUT_MASK)];

        let impactScuff = sweetEnv * (0.45 + streak * 0.75 + pore * 0.35);
        if (impactScuff < 0) impactScuff = 0; else if (impactScuff > 1) impactScuff = 1;
        const p = pRow + x;
        scuffBuf[p] = impactScuff;

        hBuf[p] = 0.52 + (microBubble - 0.5) * 0.09 + pore * 0.05 - impactScuff * 0.04;
        let rVal = 0.20 + impactScuff * 0.28 + (0.5 - sheen) * 0.03;
        if (rVal < 0.14) rVal = 0.14; else if (rVal > 0.60) rVal = 0.60;
        const rg = (rVal * 255) | 0;
        u32R[p] = 0xff000000 | (rg << 16) | (rg << 8) | rg;
      }
    }

    ctxR.putImageData(sc.imgR, 0, 0);
    const cNormal = heightBufferToNormalCanvas(hBuf, w, h, 0.55);
    cachedTackyProfile = { w: w, h: h, scuffBuf: scuffBuf, cNormal: cNormal, cRough: cRough };
    return cachedTackyProfile;
  }

  function generateTackySheetRubber(THREE, baseHex, scuffHex) {
    const prof = getTackyRubberSharedProfile();
    const w = prof.w, h = prof.h, scuffBuf = prof.scuffBuf;
    const cMap = document.createElement('canvas');
    cMap.width = w; cMap.height = h;
    const ctxM = cMap.getContext('2d');
    const sc = getScratchPoolEntry(ctxM, w, h);
    const u32M = sc.i32M;

    const cBase = hexToRgb(baseHex || 0x9e1418);
    const cScuff = hexToRgb(scuffHex || 0xc8585c);
    const dr = cScuff[0] - cBase[0], dg = cScuff[1] - cBase[1], db = cScuff[2] - cBase[2];

    const total = w * h;
    for (let p = 0; p < total; p++) {
      const m = scuffBuf[p] * 0.34;
      u32M[p] = 0xff000000 |
        (((cBase[2] + db * m) | 0) << 16) |
        (((cBase[1] + dg * m) | 0) << 8) |
        ((cBase[0] + dr * m) | 0);
    }
    ctxM.putImageData(sc.imgM, 0, 0);

    return {
      map: makeCanvasTexture(THREE, cMap, 1, 1, true),
      normalMap: makeCanvasTexture(THREE, prof.cNormal, 1, 1, false),
      roughnessMap: makeCanvasTexture(THREE, prof.cRough, 1, 1, false),
      resolution: '512x512'
    };
  }

  // =========================================================================
  // 10b. 魔改造パーツ用 表ソフト六方最密ディンプルラバー（粒頂点 roughness=0.42 / 谷部 roughness=0.88）(512×512)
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
        mixBuf[p] = (dome * 0.42 + wear * 0.12 + sweet * 0.08) * 0.34;
        hBuf[p] = 0.24 + dome * 0.62 + (wear - 0.5) * 0.07;
        const rg = ((0.88 - dome * 0.46 + (wear - 0.5) * 0.06) * 255) | 0;
        u32R[p] = 0xff000000 | (rg << 16) | (rg << 8) | rg;
      }
    }
    ctxR.putImageData(sc.imgR, 0, 0);
    const cNormal = heightBufferToNormalCanvas(hBuf, w, h, 2.35);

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

    const cBase = hexToRgb(baseHex || 0x134294);
    const cRim = hexToRgb(rimHex || 0x3b6ec7);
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
      const hBase = 0.55 + (isBand && !isPingPongBall ? 0.14 : 0) - (isGroove ? 0.24 : 0);
      const rBase = isBand ? 0.68 : 0.80;

      for (let x = 0; x < w; x++) {
        const grain = fine[rF | ((x + sd) & LUT_MASK)];
        const micro = speck[rS | (x & 255)] * 0.10;
        const shade = 0.93 + (grain - 0.5) * 0.12 + micro;
        const p = pRow + x;
        const r = s0 * shade, g = s1 * shade, b = s2 * shade;
        const rc = r > 255 ? 255 : r | 0;
        const gc = g > 255 ? 255 : g | 0;
        const bc = b > 255 ? 255 : b | 0;
        u32M[p] = 0xff000000 | (bc << 16) | (gc << 8) | rc;

        if (hBuf) {
          hBuf[p] = hBase + micro * 0.6;
          const rg = ((rBase + (grain - 0.5) * 0.18) * 255) | 0;
          u32R[p] = 0xff000000 | (rg << 16) | (rg << 8) | rg;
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
  // 12. アスリート肌・ダークマット・テラコッタ鉢・ボタニカル葉脈テクスチャ (512×512)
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
            const rg = ((0.72 + (1 - fVal) * 0.20) * 255) | 0;
            u32R[p] = 0xff000000 | (rg << 16) | (rg << 8) | rg;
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
        let k = bVal * 0.6 + fVal * 0.4 + grit;
        if (k < 0) k = 0; else if (k > 1) k = 1;
        const p = pRow + x;
        hBuf[p] = 0.5 + (fVal - 0.5) * 0.28 + grit * 0.8;
        const r = (cA[0] + dr * k) | 0, g = (cA[1] + dg * k) | 0, b = (cA[2] + db * k) | 0;
        const rg = ((roughnessBias + (1 - fVal) * 0.18) * 255) | 0;
        const rgc = rg > 255 ? 255 : rg;
        u32M[p] = 0xff000000 | (b << 16) | (g << 8) | r;
        u32R[p] = 0xff000000 | (rgc << 16) | (rgc << 8) | rgc;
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

    const midribTbl = new Float32Array(w);
    const absDxTbl = new Float32Array(w);
    for (let x = 0; x < w; x++) {
      const adx = Math.abs(x / w - 0.5);
      midribTbl[x] = Math.exp(-adx * 18.0) * 0.24;
      absDxTbl[x] = adx * 12.0;
    }

    for (let y = 0; y < h; y++) {
      const rM = ((y * 2) & LUT_MASK) << 8;
      const rF = ((y * 3) & LUT_MASK) << 8;
      const ny9 = (y / h) * 9.0;
      const pRow = y * w;
      for (let x = 0; x < w; x++) {
        const chevron = Math.abs(sin1024[(((absDxTbl[x] + ny9) * 1024) | 0) & 1023]);
        const leafCell = med[rM | ((x * 2) & LUT_MASK)];
        const subLeaf = fine[rF | ((x * 3) & LUT_MASK)];
        let relief = subLeaf * 0.38 + chevron * 0.32 + midribTbl[x] + (leafCell - 0.5) * 0.16;
        if (relief < 0) relief = 0; else if (relief > 1) relief = 1;

        const p = pRow + x;
        hBuf[p] = relief;
        const r = (182 + relief * 62) | 0;
        const g = (206 + relief * 46) | 0;
        const b = (174 + relief * 54) | 0;
        const rg = ((0.46 + (1 - relief) * 0.38) * 255) | 0;
        u32M[p] = 0xff000000 | (b << 16) | (g << 8) | r;
        u32R[p] = 0xff000000 | (rg << 16) | (rg << 8) | rg;
      }
    }
    return finalizePbrTriplet(THREE, surf, w, h, 2.2, 1, 1);
  }

  // =========================================================================
  // 13. 周辺都市ビル外壁パネル・窓枠落影・雨垂れ・夕方点灯窓 (512×512, repeat 2×4)
  // =========================================================================
  function generateBuildingFacade(THREE) {
    const w = 512, h = 512;
    const luts = getNoiseLuts();
    const broad = luts.broad, fine = luts.fine;
    const surf = createColorRoughCanvases(w, h);
    const u32M = surf.u32M, u32R = surf.u32R, hBuf = surf.heightBuf;

    const paneSeeds = new Float32Array(32);
    for (let i = 0; i < 32; i++) {
      paneSeeds[i] = hash2i(i & 7, i >> 3, 907);
    }

    for (let y = 0; y < h; y++) {
      const rIdx8 = (y >> 7) << 3;
      const yInCell = y & 127;
      const inWinY = yInCell >= 26 && yInCell < 100;
      const isSillY = yInCell >= 100 && yInCell < 106;
      const isDripBandY = yInCell >= 106 && yInCell < 112;
      const panelJointY = yInCell < 2 || yInCell > 125;
      let skyGrad = 1.0 - (yInCell - 26) / 74.0;
      if (skyGrad < 0) skyGrad = 0; else if (skyGrad > 1) skyGrad = 1;
      const paneLocalY = yInCell - 26;
      const rB = (y & LUT_MASK) << 8;
      const rF = ((y * 2) & LUT_MASK) << 8;
      const pRow = y * w;

      for (let x = 0; x < w; x++) {
        const cIdx2 = (x >> 7) << 1;
        const xInCell = x & 127;
        const inWinX = xInCell >= 21 && xInCell <= 106;
        const isMullion = inWinX && inWinY && (xInCell >= 61 && xInCell <= 66);
        const isSill = isSillY && xInCell >= 17 && xInCell <= 110;

        let r, g, b, heightVal, roughNorm;

        if (inWinX && inWinY && !isMullion) {
          const isRightPane = xInCell > 66 ? 1 : 0;
          const paneLocalX = isRightPane ? (xInCell - 67) : (xInCell - 21);
          const inRecessShadow = (paneLocalY < 6) || (paneLocalX < 5);
          const pSeed = paneSeeds[rIdx8 | cIdx2 | isRightPane];

          if (pSeed > 0.86) {
            const warmGrad = (0.88 + (1.0 - skyGrad) * 0.18) * (inRecessShadow ? 0.36 : 1.0);
            r = 216 * warmGrad;
            g = 162 * warmGrad;
            b = 88 * warmGrad;
            roughNorm = 0.24;
          } else if (pSeed > 0.70 && paneLocalY < (28 + ((pSeed - 0.70) * 240) | 0)) {
            if (inRecessShadow) {
              r = 9; g = 13; b = 19;
              roughNorm = 0.26;
            } else {
              const slat = ((paneLocalY & 3) === 0) ? 0.86 : 1.02;
              r = 88 * slat;
              g = 86 * slat;
              b = 82 * slat;
              roughNorm = 0.44;
            }
          } else if (inRecessShadow) {
            r = 9;
            g = 13;
            b = 19;
            roughNorm = 0.22;
          } else {
            let refl = skyGrad * 0.76 + pSeed * 0.24;
            if (refl > 1) refl = 1;
            r = 14 + refl * 26;
            g = 24 + refl * 38;
            b = 38 + refl * 52;
            roughNorm = 0.16;
          }
          heightVal = inRecessShadow ? 0.12 : 0.22;
        } else if (isMullion || isSill) {
          r = 74;
          g = 77;
          b = 82;
          heightVal = isSill ? 0.80 : 0.44;
          roughNorm = 0.52;
        } else {
          const weather = broad[rB | (x & LUT_MASK)];
          const grit = fine[rF | ((x * 2) & LUT_MASK)];
          let shade = 0.90 + (weather - 0.5) * 0.15 + (grit - 0.5) * 0.09;

          if (isDripBandY && xInCell >= 17 && xInCell <= 111) {
            const dripFade = 0.72 + ((yInCell - 106) / 6.0) * 0.16 * (0.5 + weather * 0.5);
            if (dripFade < 1.0) shade *= dripFade;
          }

          r = 148 * shade;
          g = 144 * shade;
          b = 138 * shade;
          heightVal = 0.64 + (grit - 0.5) * 0.09;
          roughNorm = 0.90;

          if (panelJointY || xInCell < 2 || xInCell > 125) {
            r *= 0.68;
            g *= 0.68;
            b *= 0.68;
            heightVal = 0.30;
            roughNorm = 0.99;
          }
        }

        const p = pRow + x;
        hBuf[p] = heightVal;
        const ri = r > 255 ? 255 : r | 0;
        const gi = g > 255 ? 255 : g | 0;
        const bi = b > 255 ? 255 : b | 0;
        const rg = (roughNorm * 255) | 0;
        u32M[p] = 0xff000000 | (bi << 16) | (gi << 8) | ri;
        u32R[p] = 0xff000000 | (rg << 16) | (rg << 8) | rg;
      }
    }
    return finalizePbrTriplet(THREE, surf, w, h, 2.2, 2, 4);
  }

  // =========================================================================
  // 14. 乗算合成 接地AOデカール（contactAO occ=0.82 / linearAO occ=0.76）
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
    const whitePacked = -1;

    const aoLut = new Int32Array(1024);
    for (let i = 0; i < 1024; i++) {
      const t2 = i / 1024;
      const smoothEdge = 1.0 - t2;
      const occ = 0.82 * Math.exp(-t2 * 2.85) * smoothEdge * smoothEdge;
      aoLut[i] = packRGBA(
        Math.round((1.0 - occ) * 255),
        Math.round((1.0 - occ * 0.98) * 255),
        Math.round((1.0 - occ * 0.94) * 255),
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
        occ = 0.76 * Math.pow(1 - u, 2.25);
      }
      const packed = packRGBA(
        Math.round((1.0 - occ) * 255),
        Math.round((1.0 - occ * 0.98) * 255),
        Math.round((1.0 - occ * 0.94) * 255),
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
  // 15. 開始画面低仰角（0°〜5.5°）高彩度青空＆西側夕陽グロー入り天球ドーム (1024×512)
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

    const sunLen = Math.hypot(-9.2, 5.6, 4.2);
    const sx = -9.2 / sunLen;
    const sy = 5.6 / sunLen;
    const sz = 4.2 / sunLen;

    const negCosPhi = new Float32Array(w);
    const sinPhi = new Float32Array(w);
    for (let x = 0; x < w; x++) {
      const phi = (x / w) * Math.PI * 2;
      negCosPhi[x] = -Math.cos(phi);
      sinPhi[x] = Math.sin(phi);
    }

    const sunSectorLut = new Float32Array(1024);
    const sunHaloLut = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) {
      const d = i / 1023;
      if (d > 0.20) {
        sunSectorLut[i] = Math.pow((d - 0.20) / 0.80, 1.8);
      }
      if (d > 0.62) {
        let hVal = Math.pow((d - 0.62) / 0.38, 3.2) * 0.55;
        if (d > 0.94) {
          hVal += Math.pow((d - 0.94) / 0.06, 4.0) * 1.10;
        }
        sunHaloLut[i] = hVal;
      }
    }

    const cHorizon = [148, 138, 136];
    const cCerulean = [42, 98, 170];
    const cCobalt = [18, 54, 116];
    const cZenith = [9, 28, 70];
    const cBelow = [48, 42, 38];

    for (let y = 0; y < h; y++) {
      const theta = (y / (h - 1)) * Math.PI;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      let baseR, baseG, baseB;
      if (cosT >= 0) {
        if (cosT < 0.045) {
          const k = Math.pow(cosT / 0.045, 0.72);
          baseR = cHorizon[0] + (cCerulean[0] - cHorizon[0]) * k;
          baseG = cHorizon[1] + (cCerulean[1] - cHorizon[1]) * k;
          baseB = cHorizon[2] + (cCerulean[2] - cHorizon[2]) * k;
        } else if (cosT < 0.11) {
          const k = Math.pow((cosT - 0.045) / 0.065, 0.80);
          baseR = cCerulean[0] + (cCobalt[0] - cCerulean[0]) * k;
          baseG = cCerulean[1] + (cCobalt[1] - cCerulean[1]) * k;
          baseB = cCerulean[2] + (cCobalt[2] - cCerulean[2]) * k;
        } else {
          const k = Math.pow((cosT - 0.11) / 0.89, 0.86);
          baseR = cCobalt[0] + (cZenith[0] - cCobalt[0]) * k;
          baseG = cCobalt[1] + (cZenith[1] - cCobalt[1]) * k;
          baseB = cCobalt[2] + (cZenith[2] - cCobalt[2]) * k;
        }
      } else {
        const k = Math.min(1.0, -cosT * 6.5);
        baseR = cHorizon[0] + (cBelow[0] - cHorizon[0]) * k;
        baseG = cHorizon[1] + (cBelow[1] - cHorizon[1]) * k;
        baseB = cHorizon[2] + (cBelow[2] - cHorizon[2]) * k;
      }

      const horizonFade = cosT >= 0 ? Math.exp(-cosT * 11.5) : Math.exp(cosT * 14.0);
      const inWispyBand = cosT > 0.012 && cosT < 0.075;
      const wispyEnv = inWispyBand ? Math.sin(((cosT - 0.012) / 0.063) * Math.PI) * 0.24 : 0;
      const wispyElevBonus = inWispyBand ? ((cosT - 0.012) / 0.063) * 0.28 : 0;
      const rCloudB = (((cosT * 1900) | 0) & LUT_MASK) << 8;
      const rCloudM = (((cosT * 3100) | 0) & LUT_MASK) << 8;
      const dySun = cosT * sy;
      const sinTsx = sinT * sx;
      const sinTsz = sinT * sz;
      const pRow = y * w;

      for (let x = 0; x < w; x++) {
        const sunDot = negCosPhi[x] * sinTsx + dySun + sinPhi[x] * sinTsz;

        let r = baseR;
        let g = baseG;
        let b = baseB;

        if (sunDot > 0.20) {
          const lutIdx = sunDot >= 1.0 ? 1023 : (sunDot * 1023) | 0;
          const amb = sunSectorLut[lutIdx] * horizonFade;
          r += 96.0 * amb;
          g += 56.0 * amb;
          b += 20.0 * amb;

          if (sunDot > 0.62) {
            const halo = sunHaloLut[lutIdx];
            r += halo * 148.0;
            g += halo * 116.0;
            b += halo * 72.0;
          }
        }

        if (inWispyBand) {
          const n1 = broad[rCloudB | (x & LUT_MASK)];
          const n2 = med[rCloudM | ((x * 2) & LUT_MASK)];
          let density = (n1 * 0.66 + n2 * 0.34 - 0.58) * 2.8;
          if (density > 0.01) {
            if (density > 1.0) density = 1.0;
            const a = density * wispyEnv;
            let lit = 0.32 + (sunDot > 0 ? sunDot * 0.68 : 0) + wispyElevBonus;
            if (lit > 1.0) lit = 1.0;
            const ia = 1.0 - a;
            r = r * ia + (74 + 162 * lit) * a;
            g = g * ia + (92 + 120 * lit) * a;
            b = b * ia + (122 + 58 * lit) * a;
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
    const texBenchWood = generateBenchSlatWood(THREE);
    const texDarkCast = generateDarkCastMetal(THREE);
    const texSteel = generateBrushedMetal(THREE, 0xc8d2dc, 521, true);
    const texBrass = generateBrushedMetal(THREE, 0xe4b44c, 547, false);
    const texTable = generateTableCourtCoat(THREE);
    const texNet = generateCutoutNetMesh(THREE);
    const texWindbreak = generateWindbreakPolycarbonate(THREE);
    const texBarrier = generateWovenFabric(THREE, 0x13273d, 0x244366, 2, false);
    const texCornerMat = generateWovenFabric(THREE, 0x193b33, 0x2f6356, 2, false);
    const texBladeWood = generateRacketMapleWood(THREE, 0xd89f64, 0x875024);
    const texHandleWood = generateRacketMapleWood(THREE, 0x7e4a25, 0x42230f);
    const texTackyCrimson = generateTackySheetRubber(THREE, 0x9e1418, 0xc8585c);
    const texTackyCobalt = generateTackySheetRubber(THREE, 0x103c8f, 0x4a72ba);
    const texDimpleCobalt = generateDimpleRubber(THREE, 0x134294, 0x3b6ec7);
    const texGreenRubber = generateDimpleRubber(THREE, 0x0e734c, 0x2ea375);
    const texOrangeRubber = generateDimpleRubber(THREE, 0xc2440e, 0xe87438);
    const texPartCobalt = generateMoldedPlastic(THREE, 0x185bc7, 0xe8ad2c, 643, false);
    const texPartAmber = generateMoldedPlastic(THREE, 0xd48412, 0xb83223, 659, false);
    const texPartCyan = generateMoldedPlastic(THREE, 0x0b879e, 0xf2b224, 673, false);
    const texPartMagenta = generateMoldedPlastic(THREE, 0xb0215a, 0xebad00, 683, false);
    const texBallWhite = generateMoldedPlastic(THREE, 0xf5efe4, 0xdce4ee, 617, true);
    const texBallGold = generateMoldedPlastic(THREE, 0xf2b329, 0xffeaa6, 631, true);
    const texSkin = generateSmoothSkinOrClay(THREE, 0xdfa27d, 0xedb896, 0.74, 0.9, 1, 701, true);
    const texAthleteJersey = generateWovenFabric(THREE, 0xd8e0ea, 0xf0f4f8, 2, true);
    const texAthleteDark = generateSmoothSkinOrClay(THREE, 0x161b24, 0x242c3a, 0.60, 1.2, 1, 719, true);
    const texPlanter = generateSmoothSkinOrClay(THREE, 0x7d4229, 0x9e593b, 0.86, 1.9, 2, 739, false);
    const texFoliage = generateFoliageCluster(THREE);
    const texFacade = generateBuildingFacade(THREE);
    const texCloud = generateSmoothSkinOrClay(THREE, 0xf0eee9, 0xfaf8f5, 0.94, 0.7, 1, 787, true);
    const texContactAO = generateContactAOTexture(THREE);
    const texLinearAO = generateLinearAOTexture(THREE);
    const texSky = generateSkyGradientTexture(THREE);

    for (const k in scratchPool) {
      delete scratchPool[k];
    }

    const v2 = function (s) { return new THREE.Vector2(s, s); };

    const rooftopConcrete = new THREE.MeshStandardMaterial({
      map: texConcrete.map,
      normalMap: texConcrete.normalMap,
      normalScale: v2(0.80),
      roughnessMap: texConcrete.roughnessMap,
      roughness: 0.94,
      metalness: 0.02,
      envMapIntensity: 0.36
    });

    const rooftopTar = rooftopConcrete.clone();
    rooftopTar.color.setHex(0x454a52);
    rooftopTar.roughness = 0.92;
    rooftopTar.envMapIntensity = 0.28;
    rooftopTar.vertexColors = true;

    const courtWoodDeck = new THREE.MeshStandardMaterial({
      map: texWoodDeck.map,
      normalMap: texWoodDeck.normalMap,
      normalScale: v2(0.62),
      roughnessMap: texWoodDeck.roughnessMap,
      roughness: 0.86,
      metalness: 0.03,
      envMapIntensity: 0.54
    });

    const benchSlatWood = new THREE.MeshStandardMaterial({
      map: texBenchWood.map,
      normalMap: texBenchWood.normalMap,
      normalScale: v2(0.48),
      roughnessMap: texBenchWood.roughnessMap,
      roughness: 0.52,
      metalness: 0.03,
      envMapIntensity: 0.52
    });

    const tackyRubberCrimson = new THREE.MeshStandardMaterial({
      map: texTackyCrimson.map,
      normalMap: texTackyCrimson.normalMap,
      normalScale: v2(0.32),
      roughnessMap: texTackyCrimson.roughnessMap,
      roughness: 1.0,
      metalness: 0.04,
      envMapIntensity: 1.15
    });

    const tackyRubberCobalt = new THREE.MeshStandardMaterial({
      map: texTackyCobalt.map,
      normalMap: texTackyCobalt.normalMap,
      normalScale: v2(0.32),
      roughnessMap: texTackyCobalt.roughnessMap,
      roughness: 1.0,
      metalness: 0.04,
      envMapIntensity: 1.15
    });

    const rubberDimpleCobalt = new THREE.MeshStandardMaterial({
      map: texDimpleCobalt.map,
      normalMap: texDimpleCobalt.normalMap,
      normalScale: v2(0.75),
      roughnessMap: texDimpleCobalt.roughnessMap,
      roughness: 0.96,
      metalness: 0.04,
      envMapIntensity: 0.72
    });

    const materials = {
      rooftopConcrete: rooftopConcrete,
      rooftopTar: rooftopTar,
      arenaWall: rooftopConcrete.clone(),
      courtWoodDeck: courtWoodDeck,
      gymFloor: courtWoodDeck.clone(),
      benchSlatWood: benchSlatWood,

      darkCastMetal: new THREE.MeshStandardMaterial({
        map: texDarkCast.map,
        normalMap: texDarkCast.normalMap,
        normalScale: v2(0.38),
        roughnessMap: texDarkCast.roughnessMap,
        roughness: 0.52,
        metalness: 0.76,
        envMapIntensity: 0.95
      }),

      steelFrame: new THREE.MeshStandardMaterial({
        map: texSteel.map,
        normalMap: texSteel.normalMap,
        normalScale: v2(0.40),
        roughnessMap: texSteel.roughnessMap,
        roughness: 0.42,
        metalness: 0.86,
        envMapIntensity: 1.05
      }),

      brassMetal: new THREE.MeshStandardMaterial({
        map: texBrass.map,
        normalMap: texBrass.normalMap,
        normalScale: v2(0.35),
        roughnessMap: texBrass.roughnessMap,
        roughness: 0.28,
        metalness: 0.90,
        envMapIntensity: 1.22
      }),

      tableTop: new THREE.MeshStandardMaterial({
        map: texTable.map,
        normalMap: texTable.normalMap,
        normalScale: v2(0.24),
        roughnessMap: texTable.roughnessMap,
        roughness: 1.0,
        metalness: 0.04,
        envMapIntensity: 0.88
      }),

      netMesh: new THREE.MeshStandardMaterial({
        map: texNet.map,
        normalMap: texNet.normalMap,
        normalScale: v2(0.65),
        roughnessMap: texNet.roughnessMap,
        roughness: 0.86,
        metalness: 0.02,
        envMapIntensity: 0.40,
        alphaTest: 0.42,
        side: THREE.DoubleSide
      }),

      windbreakGlass: new THREE.MeshStandardMaterial({
        map: texWindbreak.map,
        normalMap: texWindbreak.normalMap,
        normalScale: v2(0.28),
        roughnessMap: texWindbreak.roughnessMap,
        roughness: 0.14,
        metalness: 0.08,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
        envMapIntensity: 0.92,
        side: THREE.DoubleSide
      }),

      barrierFabric: new THREE.MeshStandardMaterial({
        map: texBarrier.map,
        normalMap: texBarrier.normalMap,
        normalScale: v2(0.60),
        roughnessMap: texBarrier.roughnessMap,
        roughness: 0.88,
        metalness: 0.02,
        envMapIntensity: 0.35,
        side: THREE.DoubleSide
      }),

      cornerMatFabric: new THREE.MeshStandardMaterial({
        map: texCornerMat.map,
        normalMap: texCornerMat.normalMap,
        normalScale: v2(0.60),
        roughnessMap: texCornerMat.roughnessMap,
        roughness: 0.88,
        metalness: 0.02,
        envMapIntensity: 0.35
      }),

      racketBladeWood: new THREE.MeshStandardMaterial({
        map: texBladeWood.map,
        normalMap: texBladeWood.normalMap,
        normalScale: v2(0.54),
        roughnessMap: texBladeWood.roughnessMap,
        roughness: 0.76,
        metalness: 0.02,
        envMapIntensity: 0.40
      }),

      racketHandleWood: new THREE.MeshStandardMaterial({
        map: texHandleWood.map,
        normalMap: texHandleWood.normalMap,
        normalScale: v2(0.56),
        roughnessMap: texHandleWood.roughnessMap,
        roughness: 0.84,
        metalness: 0.02,
        envMapIntensity: 0.40
      }),

      tableApronWood: new THREE.MeshStandardMaterial({
        map: texHandleWood.map,
        normalMap: texHandleWood.normalMap,
        normalScale: v2(0.52),
        roughnessMap: texHandleWood.roughnessMap,
        roughness: 0.78,
        metalness: 0.02,
        envMapIntensity: 0.40
      }),

      tackyRubberCrimson: tackyRubberCrimson,
      tackyRubberCobalt: tackyRubberCobalt,
      rubberDimpleCobalt: rubberDimpleCobalt,
      rubberCrimson: tackyRubberCrimson,
      rubberCobalt: rubberDimpleCobalt,

      rubberEmerald: new THREE.MeshStandardMaterial({
        map: texGreenRubber.map,
        normalMap: texGreenRubber.normalMap,
        normalScale: v2(0.75),
        roughnessMap: texGreenRubber.roughnessMap,
        roughness: 0.96,
        metalness: 0.04,
        envMapIntensity: 0.72
      }),

      rubberTangerine: new THREE.MeshStandardMaterial({
        map: texOrangeRubber.map,
        normalMap: texOrangeRubber.normalMap,
        normalScale: v2(0.75),
        roughnessMap: texOrangeRubber.roughnessMap,
        roughness: 0.96,
        metalness: 0.04,
        envMapIntensity: 0.72
      }),

      partPlasticCobalt: new THREE.MeshStandardMaterial({
        map: texPartCobalt.map,
        normalMap: texPartCobalt.normalMap,
        normalScale: v2(0.32),
        roughnessMap: texPartCobalt.roughnessMap,
        roughness: 0.36,
        metalness: 0.14,
        envMapIntensity: 0.88
      }),

      partPlasticAmber: new THREE.MeshStandardMaterial({
        map: texPartAmber.map,
        normalMap: texPartAmber.normalMap,
        normalScale: v2(0.32),
        roughnessMap: texPartAmber.roughnessMap,
        roughness: 0.36,
        metalness: 0.14,
        envMapIntensity: 0.88
      }),

      partPlasticCyan: new THREE.MeshStandardMaterial({
        map: texPartCyan.map,
        normalMap: texPartCyan.normalMap,
        normalScale: v2(0.32),
        roughnessMap: texPartCyan.roughnessMap,
        roughness: 0.35,
        metalness: 0.16,
        envMapIntensity: 0.90
      }),

      partPlasticMagenta: new THREE.MeshStandardMaterial({
        map: texPartMagenta.map,
        normalMap: texPartMagenta.normalMap,
        normalScale: v2(0.32),
        roughnessMap: texPartMagenta.roughnessMap,
        roughness: 0.34,
        metalness: 0.18,
        envMapIntensity: 0.92
      }),

      pingPongBall: new THREE.MeshStandardMaterial({
        map: texBallWhite.map,
        normalMap: texBallWhite.normalMap,
        normalScale: v2(0.18),
        roughnessMap: texBallWhite.roughnessMap,
        roughness: 0.36,
        metalness: 0.04,
        envMapIntensity: 0.82
      }),

      goldenBall: new THREE.MeshStandardMaterial({
        map: texBallGold.map,
        normalMap: texBallGold.normalMap,
        normalScale: v2(0.22),
        roughnessMap: texBallGold.roughnessMap,
        roughness: 0.26,
        metalness: 0.56,
        envMapIntensity: 1.15
      }),

      socketGlowRing: new THREE.MeshStandardMaterial({
        map: texBrass.map,
        normalMap: texBrass.normalMap,
        normalScale: v2(0.30),
        roughnessMap: texBrass.roughnessMap,
        roughness: 0.28,
        metalness: 0.52,
        emissive: new THREE.Color(0xf6b93b),
        emissiveIntensity: 0.55,
        transparent: true,
        opacity: 0.92
      }),

      athleteSkin: new THREE.MeshStandardMaterial({
        map: texSkin.map,
        normalMap: texSkin.normalMap,
        normalScale: v2(0.24),
        roughnessMap: texSkin.roughnessMap,
        roughness: 0.68,
        metalness: 0.02,
        envMapIntensity: 0.48
      }),

      athleteFabric: new THREE.MeshStandardMaterial({
        map: texAthleteJersey.map,
        normalMap: texAthleteJersey.normalMap,
        normalScale: v2(0.48),
        roughnessMap: texAthleteJersey.roughnessMap,
        roughness: 0.82,
        metalness: 0.02,
        envMapIntensity: 0.40
      }),

      athleteDark: new THREE.MeshStandardMaterial({
        map: texAthleteDark.map,
        normalMap: texAthleteDark.normalMap,
        normalScale: v2(0.35),
        roughnessMap: texAthleteDark.roughnessMap,
        roughness: 0.56,
        metalness: 0.06,
        envMapIntensity: 0.55
      }),

      terracottaPlanter: new THREE.MeshStandardMaterial({
        map: texPlanter.map,
        normalMap: texPlanter.normalMap,
        normalScale: v2(0.64),
        roughnessMap: texPlanter.roughnessMap,
        roughness: 0.88,
        metalness: 0.02,
        envMapIntensity: 0.34
      }),

      foliageLeaf: new THREE.MeshStandardMaterial({
        color: new THREE.Color(0x35662c),
        map: texFoliage.map,
        normalMap: texFoliage.normalMap,
        normalScale: v2(0.68),
        roughnessMap: texFoliage.roughnessMap,
        roughness: 0.58,
        metalness: 0.02,
        envMapIntensity: 0.46
      }),

      buildingFacade: new THREE.MeshStandardMaterial({
        map: texFacade.map,
        normalMap: texFacade.normalMap,
        normalScale: v2(0.60),
        roughnessMap: texFacade.roughnessMap,
        roughness: 0.68,
        metalness: 0.20,
        vertexColors: true,
        envMapIntensity: 0.54
      }),

      cloudPuff: new THREE.MeshStandardMaterial({
        map: texCloud.map,
        normalMap: texCloud.normalMap,
        normalScale: v2(0.20),
        roughnessMap: texCloud.roughnessMap,
        roughness: 0.96,
        metalness: 0.0,
        vertexColors: true,
        fog: false,
        envMapIntensity: 0.38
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
        toneMapped: false,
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
    generateBenchSlatWood: generateBenchSlatWood,
    generateGymParquetWood: generateCourtWoodDeck,
    generateDarkCastMetal: generateDarkCastMetal,
    generateBrushedMetal: generateBrushedMetal,
    generateTableCourtCoat: generateTableCourtCoat,
    generateCutoutNetMesh: generateCutoutNetMesh,
    generateWindbreakPolycarbonate: generateWindbreakPolycarbonate,
    generateWovenFabric: generateWovenFabric,
    generateRacketMapleWood: generateRacketMapleWood,
    generateTackySheetRubber: generateTackySheetRubber,
    generateDimpleRubber: generateDimpleRubber,
    generateMoldedPlastic: generateMoldedPlastic,
    generateBuildingFacade: generateBuildingFacade,
    generateContactAOTexture: generateContactAOTexture,
    generateLinearAOTexture: generateLinearAOTexture,
    generateSkyGradientTexture: generateSkyGradientTexture,
    createMaterialLibrary: createMaterialLibrary
  };
});
