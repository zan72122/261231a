/**
 * js/textures.js
 * 実行時プロシージャルテクスチャ生成モジュール（全主要素材対応・外部画像ファイル不使用）
 *
 * 素材別生成関数（8種 + 接触影AOマップ）：
 * 1. generateCobbleSoilGroundTextures (1024x1024) : 石畳・鍛冶土間の地面
 * 2. generateOakWoodTextures          (512x512)   : 古材オーク木目（作業台・完成棚・柄）
 * 3. generateKilnBrickTextures        (512x512)   : 耐火レンガ・石積み（鍛冶炉・工房壁）
 * 4. generateForgedSteelTextures      (512x512)   : 鍛造鋼・黒皮鉄（丸棒・ボルト・金床・チャック）
 * 5. generateMachinedBrassTextures    (512x512)   : 削り出し真鍮（切粉受け皿・バイト台・金具）
 * 6. generateWovenCanvasClothTextures (512x512)   : 厚手帆布（工具敷き布・棚内張り布）
 * 7. generateQuenchWaterTextures      (512x512)   : 焼き入れ水桶の水面（波紋凹凸・反射粗さ）
 * 8. generateGlowingEmberTextures     (512x512)   : 鍛冶炉の熾火コークス（発光emissiveMap付き）
 */

const NOISE_SIZE = 256;
const NOISE_MASK = NOISE_SIZE - 1;

function createPeriodicNoiseTable(seed) {
  const table = new Float32Array(NOISE_SIZE * NOISE_SIZE);
  for (let y = 0; y < NOISE_SIZE; y++) {
    for (let x = 0; x < NOISE_SIZE; x++) {
      let h = Math.imul(x + 37, 374761393) ^ Math.imul(y + 91, 668265263) ^ Math.imul(seed, 1274126177);
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      h = h ^ (h >>> 16);
      table[y * NOISE_SIZE + x] = (h >>> 0) / 4294967295;
    }
  }
  return table;
}

const NOISE_A = createPeriodicNoiseTable(101);
const NOISE_B = createPeriodicNoiseTable(313);

function sampleNoise(table, fx, fy) {
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = fx - ix;
  const ty = fy - iy;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);

  const x0 = ix & NOISE_MASK;
  const x1 = (ix + 1) & NOISE_MASK;
  const y0 = (iy & NOISE_MASK) * NOISE_SIZE;
  const y1 = ((iy + 1) & NOISE_MASK) * NOISE_SIZE;

  const n00 = table[y0 + x0];
  const n10 = table[y0 + x1];
  const n01 = table[y1 + x0];
  const n11 = table[y1 + x1];

  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function fbm2D(u, v, freq, octaves, table = NOISE_A) {
  let sum = 0;
  let amp = 0.5;
  let f = freq;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * sampleNoise(table, u * f, v * f);
    norm += amp;
    f *= 2.0;
    amp *= 0.5;
  }
  return sum / norm;
}

function clampByte(v) {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

function finalizeCanvasTexture(THREE, canvas, repeatX, repeatY, isColorMap) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (isColorMap) {
    if ('SRGBColorSpace' in THREE && 'colorSpace' in tex) {
      tex.colorSpace = THREE.SRGBColorSpace;
    } else if ('sRGBEncoding' in THREE) {
      tex.encoding = THREE.sRGBEncoding;
    }
  }
  tex.needsUpdate = true;
  return tex;
}

function makeCanvasPairOrQuad(width, height, withEmissive = false) {
  const cMap = document.createElement('canvas');
  const cBump = document.createElement('canvas');
  const cRough = document.createElement('canvas');
  cMap.width = cBump.width = cRough.width = width;
  cMap.height = cBump.height = cRough.height = height;

  const result = {
    cMap,
    cBump,
    cRough,
    imgMap: cMap.getContext('2d').createImageData(width, height),
    imgBump: cBump.getContext('2d').createImageData(width, height),
    imgRough: cRough.getContext('2d').createImageData(width, height)
  };

  if (withEmissive) {
    const cEmissive = document.createElement('canvas');
    cEmissive.width = width;
    cEmissive.height = height;
    result.cEmissive = cEmissive;
    result.imgEmissive = cEmissive.getContext('2d').createImageData(width, height);
  }
  return result;
}

function commitImageData(buffers) {
  buffers.cMap.getContext('2d').putImageData(buffers.imgMap, 0, 0);
  buffers.cBump.getContext('2d').putImageData(buffers.imgBump, 0, 0);
  buffers.cRough.getContext('2d').putImageData(buffers.imgRough, 0, 0);
  if (buffers.cEmissive) {
    buffers.cEmissive.getContext('2d').putImageData(buffers.imgEmissive, 0, 0);
  }
}

/**
 * 1. 地面用プロシージャルテクスチャ：石畳と鍛冶場の煤土（1024×1024）
 */
export function generateCobbleSoilGroundTextures(THREE, width = 1024, height = 1024) {
  const buf = makeCanvasPairOrQuad(width, height);
  const dM = buf.imgMap.data;
  const dB = buf.imgBump.data;
  const dR = buf.imgRough.data;

  const gridCols = 8;
  const gridRows = 8;

  for (let y = 0; y < height; y++) {
    const v = y / height;
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const idx = (y * width + x) * 4;

      const warpX = (fbm2D(u, v, 16, 3, NOISE_A) - 0.5) * 0.045;
      const warpY = (fbm2D(u + 0.3, v + 0.7, 16, 3, NOISE_B) - 0.5) * 0.045;

      const row = Math.floor(((v + warpY + 1) % 1) * gridRows);
      const stagger = (row & 1) * 0.5;
      const gx = (((u + warpX + stagger / gridCols + 1) % 1) * gridCols);
      const gy = (((v + warpY + 1) % 1) * gridRows);

      const cellX = Math.floor(gx);
      const cellY = Math.floor(gy);
      const fx = gx - cellX;
      const fy = gy - cellY;

      const edgeDist = Math.min(fx, 1 - fx, fy, 1 - fy);
      const stoneSeed = sampleNoise(NOISE_B, cellX * 13.7, cellY * 29.3);
      const micro = fbm2D(u, v, 48, 3, NOISE_A);
      const soot = fbm2D(u + 0.2, v + 0.4, 8, 3, NOISE_B);

      let r, g, b, bump, rough;
      if (edgeDist < 0.085) {
        // 目地の踏み固められた煤土
        const dirt = 0.7 + micro * 0.5;
        r = 38 * dirt;
        g = 33 * dirt;
        b = 29 * dirt;
        bump = 28 + micro * 45;
        rough = 228 + micro * 22;
      } else {
        // 玄武岩・砂岩の石畳
        const dome = Math.min(1, (edgeDist - 0.085) / 0.16);
        const shade = (0.72 + stoneSeed * 0.36) * (0.78 + micro * 0.34) * (0.80 + dome * 0.22);
        const warmShift = (stoneSeed - 0.5) * 16;
        const oilDarken = soot > 0.62 ? 0.80 : 1.0;
        r = (78 + warmShift) * shade * oilDarken;
        g = (74 + warmShift * 0.6) * shade * oilDarken;
        b = (71 - warmShift * 0.4) * shade * oilDarken;
        bump = 95 + dome * 110 + (micro - 0.5) * 48;
        rough = soot > 0.62 ? 115 + micro * 45 : 168 + micro * 52;
      }

      dM[idx] = clampByte(r);
      dM[idx + 1] = clampByte(g);
      dM[idx + 2] = clampByte(b);
      dM[idx + 3] = 255;

      const bVal = clampByte(bump);
      dB[idx] = dB[idx + 1] = dB[idx + 2] = bVal;
      dB[idx + 3] = 255;

      const rVal = clampByte(rough);
      dR[idx] = dR[idx + 1] = dR[idx + 2] = rVal;
      dR[idx + 3] = 255;
    }
  }

  commitImageData(buf);
  return {
    map: finalizeCanvasTexture(THREE, buf.cMap, 4, 4, true),
    bumpMap: finalizeCanvasTexture(THREE, buf.cBump, 4, 4, false),
    roughnessMap: finalizeCanvasTexture(THREE, buf.cRough, 4, 4, false)
  };
}

/**
 * 2. 木材用プロシージャルテクスチャ：重厚な古材オーク木目（512×512）
 */
export function generateOakWoodTextures(THREE, width = 512, height = 512) {
  const buf = makeCanvasPairOrQuad(width, height);
  const dM = buf.imgMap.data;
  const dB = buf.imgBump.data;
  const dR = buf.imgRough.data;

  for (let y = 0; y < height; y++) {
    const v = y / height;
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const idx = (y * width + x) * 4;

      const warp = fbm2D(u * 0.5, v * 2.0, 10, 3, NOISE_A);
      const ringCoord = (v * 11.0 + warp * 2.6);
      const ring = 0.5 + 0.5 * Math.sin(ringCoord * Math.PI * 2.0);
      const fineFiber = sampleNoise(NOISE_B, u * 180, v * 24);
      const wear = fbm2D(u, v, 6, 2, NOISE_B);

      const plankSeam = Math.min(v * 4 - Math.floor(v * 4), 1 - (v * 4 - Math.floor(v * 4)));
      const seamFactor = plankSeam < 0.018 ? 0.42 : 1.0;

      const tone = (0.64 + ring * 0.30 + (fineFiber - 0.5) * 0.14) * (0.84 + wear * 0.28) * seamFactor;
      const r = 132 * tone;
      const g = 84 * tone;
      const b = 46 * tone;

      const bump = seamFactor < 1.0 ? 30 : 120 + ring * 55 + fineFiber * 48;
      const rough = 138 + (1 - ring) * 52 + (1 - wear) * 35;

      dM[idx] = clampByte(r);
      dM[idx + 1] = clampByte(g);
      dM[idx + 2] = clampByte(b);
      dM[idx + 3] = 255;

      const bVal = clampByte(bump);
      dB[idx] = dB[idx + 1] = dB[idx + 2] = bVal;
      dB[idx + 3] = 255;

      const rVal = clampByte(rough);
      dR[idx] = dR[idx + 1] = dR[idx + 2] = rVal;
      dR[idx + 3] = 255;
    }
  }

  commitImageData(buf);
  return {
    map: finalizeCanvasTexture(THREE, buf.cMap, 2, 2, true),
    bumpMap: finalizeCanvasTexture(THREE, buf.cBump, 2, 2, false),
    roughnessMap: finalizeCanvasTexture(THREE, buf.cRough, 2, 2, false)
  };
}

/**
 * 3. 石・耐火レンガ用プロシージャルテクスチャ（512×512）
 */
export function generateKilnBrickTextures(THREE, width = 512, height = 512) {
  const buf = makeCanvasPairOrQuad(width, height);
  const dM = buf.imgMap.data;
  const dB = buf.imgBump.data;
  const dR = buf.imgRough.data;

  const cols = 4;
  const rows = 8;

  for (let y = 0; y < height; y++) {
    const v = y / height;
    const gy = v * rows;
    const row = Math.floor(gy);
    const fy = gy - row;
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const idx = (y * width + x) * 4;

      const gx = ((u + (row & 1) * 0.5 / cols) * cols) % cols;
      const col = Math.floor(gx);
      const fx = gx - col;

      const grit = fbm2D(u, v, 42, 3, NOISE_A);
      const scorch = fbm2D(u + 0.4, v + 0.1, 7, 3, NOISE_B);
      const brickTint = sampleNoise(NOISE_B, col * 19.1, row * 31.7);

      const isMortar = fx < 0.055 || fx > 0.945 || fy < 0.09 || fy > 0.91;

      let r, g, b, bump, rough;
      if (isMortar) {
        const m = 0.65 + grit * 0.45;
        r = 62 * m;
        g = 56 * m;
        b = 50 * m;
        bump = 38 + grit * 35;
        rough = 232;
      } else {
        const scorchDark = scorch > 0.58 ? 0.64 : 1.0;
        const base = (0.72 + brickTint * 0.34) * (0.78 + grit * 0.35) * scorchDark;
        r = (146 + brickTint * 24) * base;
        g = (74 + brickTint * 14) * base;
        b = (50 + brickTint * 8) * base;
        bump = 135 + (grit - 0.5) * 90;
        rough = 185 + grit * 50;
      }

      dM[idx] = clampByte(r);
      dM[idx + 1] = clampByte(g);
      dM[idx + 2] = clampByte(b);
      dM[idx + 3] = 255;

      const bVal = clampByte(bump);
      dB[idx] = dB[idx + 1] = dB[idx + 2] = bVal;
      dB[idx + 3] = 255;

      const rVal = clampByte(rough);
      dR[idx] = dR[idx + 1] = dR[idx + 2] = rVal;
      dR[idx + 3] = 255;
    }
  }

  commitImageData(buf);
  return {
    map: finalizeCanvasTexture(THREE, buf.cMap, 2, 2, true),
    bumpMap: finalizeCanvasTexture(THREE, buf.cBump, 2, 2, false),
    roughnessMap: finalizeCanvasTexture(THREE, buf.cRough, 2, 2, false)
  };
}

/**
 * 4. 金属（鍛造鋼・黒皮鉄）用プロシージャルテクスチャ（512×512）
 */
export function generateForgedSteelTextures(THREE, width = 512, height = 512) {
  const buf = makeCanvasPairOrQuad(width, height);
  const dM = buf.imgMap.data;
  const dB = buf.imgBump.data;
  const dR = buf.imgRough.data;

  for (let y = 0; y < height; y++) {
    const v = y / height;
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const idx = (y * width + x) * 4;

      const brush = sampleNoise(NOISE_A, u * 16, v * 210);
      const peen = fbm2D(u, v, 18, 3, NOISE_B);
      const oxide = fbm2D(u + 0.5, v + 0.2, 9, 2, NOISE_A);

      const lum = 156 + (brush - 0.5) * 38 + (peen - 0.5) * 34 - oxide * 24;
      const r = lum * 0.96;
      const g = lum * 0.98;
      const b = lum * 1.03;

      const bump = 128 + (brush - 0.5) * 44 + (peen - 0.5) * 66;
      const rough = 92 + oxide * 85 + (1 - brush) * 36;

      dM[idx] = clampByte(r);
      dM[idx + 1] = clampByte(g);
      dM[idx + 2] = clampByte(b);
      dM[idx + 3] = 255;

      const bVal = clampByte(bump);
      dB[idx] = dB[idx + 1] = dB[idx + 2] = bVal;
      dB[idx + 3] = 255;

      const rVal = clampByte(rough);
      dR[idx] = dR[idx + 1] = dR[idx + 2] = rVal;
      dR[idx + 3] = 255;
    }
  }

  commitImageData(buf);
  return {
    map: finalizeCanvasTexture(THREE, buf.cMap, 1, 1, true),
    bumpMap: finalizeCanvasTexture(THREE, buf.cBump, 1, 1, false),
    roughnessMap: finalizeCanvasTexture(THREE, buf.cRough, 1, 1, false)
  };
}

/**
 * 5. 削り出し真鍮・青銅用プロシージャルテクスチャ（512×512）
 */
export function generateMachinedBrassTextures(THREE, width = 512, height = 512) {
  const buf = makeCanvasPairOrQuad(width, height);
  const dM = buf.imgMap.data;
  const dB = buf.imgBump.data;
  const dR = buf.imgRough.data;

  for (let y = 0; y < height; y++) {
    const v = y / height;
    const dy = v - 0.5;
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const dx = u - 0.5;
      const idx = (y * width + x) * 4;

      const rad = Math.sqrt(dx * dx + dy * dy);
      const latheGroove = 0.5 + 0.5 * Math.sin(rad * 260.0 + sampleNoise(NOISE_A, u * 24, v * 24) * 2.2);
      const patina = fbm2D(u, v, 12, 3, NOISE_B);

      const sheen = 0.78 + latheGroove * 0.22 - patina * 0.18;
      const r = 208 * sheen;
      const g = (164 - patina * 18) * sheen;
      const b = (78 + patina * 14) * sheen;

      const bump = 115 + latheGroove * 52 - patina * 25;
      const rough = 76 + patina * 96 + (1 - latheGroove) * 28;

      dM[idx] = clampByte(r);
      dM[idx + 1] = clampByte(g);
      dM[idx + 2] = clampByte(b);
      dM[idx + 3] = 255;

      const bVal = clampByte(bump);
      dB[idx] = dB[idx + 1] = dB[idx + 2] = bVal;
      dB[idx + 3] = 255;

      const rVal = clampByte(rough);
      dR[idx] = dR[idx + 1] = dR[idx + 2] = rVal;
      dR[idx + 3] = 255;
    }
  }

  commitImageData(buf);
  return {
    map: finalizeCanvasTexture(THREE, buf.cMap, 1, 1, true),
    bumpMap: finalizeCanvasTexture(THREE, buf.cBump, 1, 1, false),
    roughnessMap: finalizeCanvasTexture(THREE, buf.cRough, 1, 1, false)
  };
}

/**
 * 6. 布（厚手帆布・工具敷き布）用プロシージャルテクスチャ（512×512）
 */
export function generateWovenCanvasClothTextures(THREE, width = 512, height = 512) {
  const buf = makeCanvasPairOrQuad(width, height);
  const dM = buf.imgMap.data;
  const dB = buf.imgBump.data;
  const dR = buf.imgRough.data;

  for (let y = 0; y < height; y++) {
    const v = y / height;
    const weft = 0.5 + 0.5 * Math.sin(v * Math.PI * 128);
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const idx = (y * width + x) * 4;

      const warp = 0.5 + 0.5 * Math.sin(u * Math.PI * 128);
      const checker = ((Math.floor(u * 64) + Math.floor(v * 64)) & 1) === 0;
      const weave = checker ? warp * 0.75 + 0.25 : weft * 0.75 + 0.25;
      const stain = fbm2D(u, v, 8, 3, NOISE_A);

      const tone = (0.68 + weave * 0.32) * (0.76 + (1 - stain) * 0.28);
      const r = 74 * tone;
      const g = 92 * tone;
      const b = 82 * tone;

      const bump = 85 + weave * 115;
      const rough = 196 + (1 - weave) * 44;

      dM[idx] = clampByte(r);
      dM[idx + 1] = clampByte(g);
      dM[idx + 2] = clampByte(b);
      dM[idx + 3] = 255;

      const bVal = clampByte(bump);
      dB[idx] = dB[idx + 1] = dB[idx + 2] = bVal;
      dB[idx + 3] = 255;

      const rVal = clampByte(rough);
      dR[idx] = dR[idx + 1] = dR[idx + 2] = rVal;
      dR[idx + 3] = 255;
    }
  }

  commitImageData(buf);
  return {
    map: finalizeCanvasTexture(THREE, buf.cMap, 2, 2, true),
    bumpMap: finalizeCanvasTexture(THREE, buf.cBump, 2, 2, false),
    roughnessMap: finalizeCanvasTexture(THREE, buf.cRough, 2, 2, false)
  };
}

/**
 * 7. 水面（焼き入れ冷却水桶の水面）用プロシージャルテクスチャ（512×512）
 */
export function generateQuenchWaterTextures(THREE, width = 512, height = 512) {
  const buf = makeCanvasPairOrQuad(width, height);
  const dM = buf.imgMap.data;
  const dB = buf.imgBump.data;
  const dR = buf.imgRough.data;

  for (let y = 0; y < height; y++) {
    const v = y / height;
    const dy = v - 0.5;
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const dx = u - 0.5;
      const idx = (y * width + x) * 4;

      const dist = Math.sqrt(dx * dx + dy * dy);
      const ringWave = Math.sin(dist * 52.0) * 0.5 + 0.5;
      const crossWave = fbm2D(u, v, 14, 3, NOISE_B);
      const wave = ringWave * 0.55 + crossWave * 0.45;

      const r = 28 + wave * 24;
      const g = 58 + wave * 36;
      const b = 74 + wave * 42;

      const bump = 90 + wave * 135;
      const rough = 18 + (1 - wave) * 28;

      dM[idx] = clampByte(r);
      dM[idx + 1] = clampByte(g);
      dM[idx + 2] = clampByte(b);
      dM[idx + 3] = 255;

      const bVal = clampByte(bump);
      dB[idx] = dB[idx + 1] = dB[idx + 2] = bVal;
      dB[idx + 3] = 255;

      const rVal = clampByte(rough);
      dR[idx] = dR[idx + 1] = dR[idx + 2] = rVal;
      dR[idx + 3] = 255;
    }
  }

  commitImageData(buf);
  return {
    map: finalizeCanvasTexture(THREE, buf.cMap, 1, 1, true),
    bumpMap: finalizeCanvasTexture(THREE, buf.cBump, 1, 1, false),
    roughnessMap: finalizeCanvasTexture(THREE, buf.cRough, 1, 1, false)
  };
}

/**
 * 8. 鍛冶炉の熾火コークス用プロシージャルテクスチャ（512×512, emissiveMap付き）
 */
export function generateGlowingEmberTextures(THREE, width = 512, height = 512) {
  const buf = makeCanvasPairOrQuad(width, height, true);
  const dM = buf.imgMap.data;
  const dB = buf.imgBump.data;
  const dR = buf.imgRough.data;
  const dE = buf.imgEmissive.data;

  for (let y = 0; y < height; y++) {
    const v = y / height;
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const idx = (y * width + x) * 4;

      const n1 = fbm2D(u, v, 14, 3, NOISE_A);
      const n2 = fbm2D(u + 0.35, v + 0.65, 22, 3, NOISE_B);
      const crack = Math.max(0, 1.0 - Math.abs(n1 - 0.5) * 7.5);
      const glow = Math.min(1.0, Math.pow(crack, 1.4) + Math.max(0, n2 - 0.62) * 1.4);

      dM[idx] = clampByte(34 + n2 * 26);
      dM[idx + 1] = clampByte(26 + n2 * 18);
      dM[idx + 2] = clampByte(24 + n2 * 16);
      dM[idx + 3] = 255;

      const bVal = clampByte(60 + n1 * 160 - crack * 50);
      dB[idx] = dB[idx + 1] = dB[idx + 2] = bVal;
      dB[idx + 3] = 255;

      const rVal = clampByte(205 + (1 - glow) * 40);
      dR[idx] = dR[idx + 1] = dR[idx + 2] = rVal;
      dR[idx + 3] = 255;

      dE[idx] = clampByte(glow * 255);
      dE[idx + 1] = clampByte(Math.pow(glow, 1.65) * 165);
      dE[idx + 2] = clampByte(Math.pow(glow, 3.0) * 55);
      dE[idx + 3] = 255;
    }
  }

  commitImageData(buf);
  return {
    map: finalizeCanvasTexture(THREE, buf.cMap, 1, 1, true),
    bumpMap: finalizeCanvasTexture(THREE, buf.cBump, 1, 1, false),
    roughnessMap: finalizeCanvasTexture(THREE, buf.cRough, 1, 1, false),
    emissiveMap: finalizeCanvasTexture(THREE, buf.cEmissive, 1, 1, true)
  };
}

/**
 * 接地部の接触影（AO相当のソフト暗がり）用プロシージャルアルファテクスチャ（256×256）
 */
export function generateContactShadowAOTexture(THREE, size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    size * 0.06,
    size * 0.5,
    size * 0.5,
    size * 0.5
  );
  grad.addColorStop(0.0, 'rgba(8, 6, 5, 0.78)');
  grad.addColorStop(0.48, 'rgba(10, 8, 7, 0.44)');
  grad.addColorStop(0.80, 'rgba(12, 10, 8, 0.14)');
  grad.addColorStop(1.0, 'rgba(12, 10, 8, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * 金属鏡面反射用のプロシージャル工房環境マップ生成（PMREMGenerator）
 */
export function generateWorkshopEnvironmentMap(THREE, renderer) {
  if (!THREE.PMREMGenerator) return null;
  const pmrem = new THREE.PMREMGenerator(renderer);
  if (pmrem.compileEquirectangularShader) {
    pmrem.compileEquirectangularShader();
  }

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x1b2230);

  // 上方からの窓辺冷色トップ光ドーム
  const skyPanel = new THREE.Mesh(
    new THREE.SphereGeometry(12, 24, 16),
    new THREE.MeshBasicMaterial({ color: 0x324664, side: THREE.BackSide })
  );
  envScene.add(skyPanel);

  // 窓の明るいハイライト面（鏡面ねじ山にシャープな白銀反射筋を作る）
  const windowLightMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(7.5, 4.5),
    new THREE.MeshBasicMaterial({ color: 0xdbe9ff, side: THREE.DoubleSide })
  );
  windowLightMesh.position.set(3.5, 5.5, -6.5);
  windowLightMesh.lookAt(0, 0, 0);
  envScene.add(windowLightMesh);

  // 鍛冶炉方向の暖色アンバー反射面
  const forgeGlowMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(5.5, 4.0),
    new THREE.MeshBasicMaterial({ color: 0xff7b29, side: THREE.DoubleSide })
  );
  forgeGlowMesh.position.set(-5.5, 1.5, -2.5);
  forgeGlowMesh.lookAt(0, 0, 0);
  envScene.add(forgeGlowMesh);

  // 床方向の暗い照り返し
  const floorBounce = new THREE.Mesh(
    new THREE.CircleGeometry(10, 24),
    new THREE.MeshBasicMaterial({ color: 0x241b15, side: THREE.DoubleSide })
  );
  floorBounce.rotation.x = -Math.PI * 0.5;
  floorBounce.position.y = -3.0;
  envScene.add(floorBounce);

  const rt = pmrem.fromScene(envScene, 0.03);
  pmrem.dispose();
  return rt.texture;
}
