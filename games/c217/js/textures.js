/**
 * UmatobiTextures - 実行時プロシージャルPBRテクスチャ生成モジュール
 *
 * 3D品質仕様準拠：
 * - 地面（赤土トラック・中央芝生広場）は 1024×1024 px
 * - 木目・焼きレンガ・自然花崗岩・布織物・体操マット帆布・ヘアライン金属・水面・樹葉・肌革は各 512×512 px
 * - 全素材について map（色）＋ bumpMap（凹凸）＋ roughnessMap（粗さ）の3枚組を生成し、単色ベタ塗りマテリアルを排除
 */
(function (root, factory) {
  root.UmatobiTextures = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var NOISE_SIZE = 256;
  var NOISE_MASK = NOISE_SIZE - 1;
  var baseGridA = new Float32Array(NOISE_SIZE * NOISE_SIZE);
  var baseGridB = new Float32Array(NOISE_SIZE * NOISE_SIZE);

  (function initNoiseTables() {
    for (var y = 0; y < NOISE_SIZE; y++) {
      for (var x = 0; x < NOISE_SIZE; x++) {
        var h1 = Math.imul(x * 374761393 + y * 668265263 + 0x9e3779b9, 0x85ebca6b);
        h1 ^= h1 >>> 13;
        h1 = Math.imul(h1, 0xc2b2ae35);
        h1 ^= h1 >>> 16;
        baseGridA[y * NOISE_SIZE + x] = (h1 >>> 0) / 4294967296;

        var h2 = Math.imul(x * 2246822519 + y * 3266489917 + 0x517cc1b7, 0x27d4eb2f);
        h2 ^= h2 >>> 15;
        h2 = Math.imul(h2, 0x165667b1);
        h2 ^= h2 >>> 13;
        baseGridB[y * NOISE_SIZE + x] = (h2 >>> 0) / 4294967296;
      }
    }
  })();

  function sampleTileNoise(grid, u, v, freq) {
    var fx = u * freq;
    var fy = v * freq;
    var ix = Math.floor(fx);
    var iy = Math.floor(fy);
    var tx = fx - ix;
    var ty = fy - iy;
    tx = tx * tx * (3 - 2 * tx);
    ty = ty * ty * (3 - 2 * ty);

    var p = freq | 0;
    var x0 = ((ix % p) + p) % p & NOISE_MASK;
    var x1 = (((ix + 1) % p) + p) % p & NOISE_MASK;
    var y0 = ((iy % p) + p) % p & NOISE_MASK;
    var y1 = (((iy + 1) % p) + p) % p & NOISE_MASK;

    var v00 = grid[y0 * NOISE_SIZE + x0];
    var v10 = grid[y0 * NOISE_SIZE + x1];
    var v01 = grid[y1 * NOISE_SIZE + x0];
    var v11 = grid[y1 * NOISE_SIZE + x1];

    var a = v00 + (v10 - v00) * tx;
    var b = v01 + (v11 - v01) * tx;
    return a + (b - a) * ty;
  }

  function fbmPeriodic(u, v, baseFreq) {
    return (
      sampleTileNoise(baseGridA, u, v, baseFreq) * 0.54 +
      sampleTileNoise(baseGridB, u, v, baseFreq * 2) * 0.30 +
      sampleTileNoise(baseGridA, u + 0.37, v + 0.19, baseFreq * 4) * 0.16
    );
  }

  function clampByte(v) {
    return v < 0 ? 0 : (v > 255 ? 255 : (v | 0));
  }

  function buildTextureTriplet(THREE, width, height, repeatX, repeatY, isSRGB, pixelFn) {
    var cMap = document.createElement('canvas');
    var cBump = document.createElement('canvas');
    var cRough = document.createElement('canvas');
    cMap.width = cBump.width = cRough.width = width;
    cMap.height = cBump.height = cRough.height = height;

    var ctxM = cMap.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var ctxR = cRough.getContext('2d');

    var imgM = ctxM.createImageData(width, height);
    var imgB = ctxB.createImageData(width, height);
    var imgR = ctxR.createImageData(width, height);

    var dM = imgM.data;
    var dB = imgB.data;
    var dR = imgR.data;

    var out = { r: 0, g: 0, b: 0, bump: 128, rough: 180 };
    var invW = 1 / width;
    var invH = 1 / height;

    for (var y = 0; y < height; y++) {
      var v = y * invH;
      var rowOffset = y * width;
      for (var x = 0; x < width; x++) {
        var u = x * invW;
        pixelFn(u, v, x, y, out);
        var idx = (rowOffset + x) << 2;

        dM[idx] = clampByte(out.r);
        dM[idx + 1] = clampByte(out.g);
        dM[idx + 2] = clampByte(out.b);
        dM[idx + 3] = 255;

        var bVal = clampByte(out.bump);
        dB[idx] = dB[idx + 1] = dB[idx + 2] = bVal;
        dB[idx + 3] = 255;

        var rVal = clampByte(out.rough);
        dR[idx] = dR[idx + 1] = dR[idx + 2] = rVal;
        dR[idx + 3] = 255;
      }
    }

    ctxM.putImageData(imgM, 0, 0);
    ctxB.putImageData(imgB, 0, 0);
    ctxR.putImageData(imgR, 0, 0);

    function wrapTex(canvas, srgb) {
      var tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeatX, repeatY);
      tex.anisotropy = 4;
      if (srgb) {
        if ('colorSpace' in tex && THREE.SRGBColorSpace) {
          tex.colorSpace = THREE.SRGBColorSpace;
        } else if ('encoding' in tex && THREE.sRGBEncoding) {
          tex.encoding = THREE.sRGBEncoding;
        }
      }
      tex.needsUpdate = true;
      return tex;
    }

    return {
      map: wrapTex(cMap, isSRGB),
      bumpMap: wrapTex(cBump, false),
      roughnessMap: wrapTex(cRough, false)
    };
  }

  // 1. 赤土・クレー走路面テクスチャ (1024×1024)
  function createClayTrackTexture(THREE) {
    return buildTextureTriplet(THREE, 1024, 1024, 18, 3, true, function (u, v, x, y, out) {
      var n1 = fbmPeriodic(u, v, 16);
      var n2 = sampleTileNoise(baseGridB, u, v, 64);
      var grit = baseGridA[((y & NOISE_MASK) * NOISE_SIZE) + (x & NOISE_MASK)];
      var laneShade = Math.sin(v * Math.PI) * 0.14;
      var pebble = grit > 0.93 ? 28 : (grit < 0.06 ? -22 : 0);

      out.r = 166 + (n1 - 0.5) * 48 + (n2 - 0.5) * 22 + laneShade * 28 + pebble;
      out.g = 94 + (n1 - 0.5) * 32 + (n2 - 0.5) * 16 + laneShade * 18 + pebble * 0.7;
      out.b = 54 + (n1 - 0.5) * 22 + (n2 - 0.5) * 12 + pebble * 0.5;
      out.bump = 118 + (n2 - 0.5) * 70 + pebble * 1.8;
      out.rough = 205 - laneShade * 30 + (n1 - 0.5) * 35 - (pebble > 0 ? 35 : 0);
    });
  }

  // 2. 芝生・クローバー草地テクスチャ (1024×1024)
  function createMeadowGrassTexture(THREE) {
    return buildTextureTriplet(THREE, 1024, 1024, 14, 14, true, function (u, v, x, y, out) {
      var patch = fbmPeriodic(u, v, 12);
      var blade = sampleTileNoise(baseGridA, u * 1.4, v, 48);
      var fine = baseGridB[((y & NOISE_MASK) * NOISE_SIZE) + (x & NOISE_MASK)];
      var soil = patch < 0.34 ? (0.34 - patch) * 2.2 : 0;

      var gBase = 116 + (patch - 0.5) * 46 + (blade - 0.5) * 32 + (fine - 0.5) * 18;
      var rBase = 52 + (patch - 0.5) * 34 + (blade - 0.5) * 18 + soil * 62;
      var bBase = 40 + (blade - 0.5) * 16 + soil * 18;

      out.r = rBase;
      out.g = gBase - soil * 18;
      out.b = bBase;
      out.bump = 110 + blade * 85 + fine * 35 - soil * 45;
      out.rough = 195 + (1 - blade) * 38;
    });
  }

  // 3. 天然木目（杉・欅）テクスチャ (512×512)
  function createWoodGrainTexture(THREE) {
    return buildTextureTriplet(THREE, 512, 512, 3, 3, true, function (u, v, x, y, out) {
      var warp = fbmPeriodic(u, v, 8) * 0.16;
      var ring = Math.sin((u * 14.0 + warp * 9.0) * Math.PI * 2) * 0.5 + 0.5;
      var fiber = sampleTileNoise(baseGridA, u * 4, v, 32);
      var plankSeam = (Math.abs(((u * 4) % 1) - 0.02) < 0.014) ? 1 : 0;

      var tone = ring * 0.65 + fiber * 0.35;
      out.r = (142 + tone * 52) * (1 - plankSeam * 0.45);
      out.g = (88 + tone * 38) * (1 - plankSeam * 0.45);
      out.b = (48 + tone * 22) * (1 - plankSeam * 0.45);
      out.bump = plankSeam ? 35 : (115 + ring * 55 + fiber * 40);
      out.rough = 152 + (1 - ring) * 48 + plankSeam * 50;
    });
  }

  // 4. 焼きレンガ壁テクスチャ (512×512：円周トーラス壁に合わせて高密度タイリング)
  function createBrickStoneTexture(THREE) {
    return buildTextureTriplet(THREE, 512, 512, 56, 3, true, function (u, v, x, y, out) {
      var rows = 6;
      var cols = 4;
      var row = Math.floor(v * rows);
      var rowFrac = (v * rows) - row;
      var stagger = (row & 1) ? 0.5 : 0.0;
      var colVal = u * cols + stagger;
      var col = Math.floor(colVal);
      var colFrac = colVal - col;

      var mortar = (rowFrac < 0.09 || rowFrac > 0.93 || colFrac < 0.05 || colFrac > 0.96);
      var cellHash = baseGridA[((row * 19 + col * 37) & NOISE_MASK)];
      var rockNoise = fbmPeriodic(u, v, 24);

      if (mortar) {
        out.r = 172 + (rockNoise - 0.5) * 24;
        out.g = 162 + (rockNoise - 0.5) * 22;
        out.b = 148 + (rockNoise - 0.5) * 20;
        out.bump = 62 + rockNoise * 26;
        out.rough = 228;
      } else {
        var tint = (cellHash - 0.5) * 38;
        out.r = 154 + tint + (rockNoise - 0.5) * 34;
        out.g = 78 + tint * 0.55 + (rockNoise - 0.5) * 24;
        out.b = 58 + tint * 0.35 + (rockNoise - 0.5) * 20;
        out.bump = 148 + (rockNoise - 0.5) * 65;
        out.rough = 186 + (1 - rockNoise) * 36;
      }
    });
  }

  // 5. 自然花崗岩・川石テクスチャ (512×512：縁石岩用)
  function createNaturalRockTexture(THREE) {
    return buildTextureTriplet(THREE, 512, 512, 2, 2, true, function (u, v, x, y, out) {
      var macro = fbmPeriodic(u, v, 8);
      var crystal = sampleTileNoise(baseGridB, u, v, 48);
      var speck = baseGridA[((y & NOISE_MASK) * NOISE_SIZE) + (x & NOISE_MASK)];
      var mica = speck > 0.88 ? 28 : (speck < 0.12 ? -24 : 0);

      var base = 126 + (macro - 0.5) * 46 + (crystal - 0.5) * 24 + mica;
      out.r = base * 1.02;
      out.g = base * 0.99;
      out.b = base * 0.94;
      out.bump = 120 + (crystal - 0.5) * 75 + mica * 1.4;
      out.rough = 178 + (1 - macro) * 45 - (mica > 0 ? 40 : 0);
    });
  }

  // 6. 体操服・リボン布織りテクスチャ (512×512)
  function createWovenFabricTexture(THREE) {
    return buildTextureTriplet(THREE, 512, 512, 4, 4, true, function (u, v, x, y, out) {
      var wx = Math.sin(x * 0.785) * 0.5 + 0.5;
      var wy = Math.sin(y * 0.785) * 0.5 + 0.5;
      var weave = ((x + y) & 2) ? wx * 0.7 + 0.3 : wy * 0.7 + 0.3;
      var fold = fbmPeriodic(u, v, 8);

      var lum = 205 + (weave - 0.5) * 28 + (fold - 0.5) * 26;
      out.r = lum;
      out.g = lum * 0.99;
      out.b = lum * 0.97;
      out.bump = 108 + weave * 75 + (fold - 0.5) * 35;
      out.rough = 202 + (1 - weave) * 34;
    });
  }

  // 7. 体操マット厚手帆布・キルティングテクスチャ (512×512)
  function createGymMatCanvasTexture(THREE) {
    return buildTextureTriplet(THREE, 512, 512, 2, 2, true, function (u, v, x, y, out) {
      var canvasGrain = ((x & 1) ^ (y & 1)) ? 10 : -10;
      var n = fbmPeriodic(u, v, 16);
      var edgeDist = Math.min(u, 1 - u, v, 1 - v);
      var stitch = (Math.abs(edgeDist - 0.06) < 0.008 && ((x + y) & 8)) ? -38 : 0;

      var base = 212 + (n - 0.5) * 24 + canvasGrain * 0.6 + stitch;
      out.r = base * 0.98;
      out.g = base * 0.99;
      out.b = base;
      out.bump = 132 + canvasGrain * 2.2 + stitch * 1.8 + (n - 0.5) * 30;
      out.rough = 148 + (1 - n) * 44;
    });
  }

  // 8. ヘアライン金属（真鍮・アルミ支柱）テクスチャ (512×512)
  function createBrushedMetalTexture(THREE) {
    return buildTextureTriplet(THREE, 512, 512, 2, 2, true, function (u, v, x, y, out) {
      var streak = sampleTileNoise(baseGridA, u * 0.25, v * 6.0, 32);
      var fine = baseGridB[((y & NOISE_MASK) * NOISE_SIZE) + ((x >> 2) & NOISE_MASK)];
      var sheen = Math.sin(u * Math.PI * 4) * 14;

      var val = 188 + (streak - 0.5) * 38 + (fine - 0.5) * 22 + sheen;
      out.r = val;
      out.g = val * 0.99;
      out.b = val * 1.02;
      out.bump = 122 + (streak - 0.5) * 48 + (fine - 0.5) * 26;
      out.rough = 74 + (1 - streak) * 58;
    });
  }

  // 9. 池の水面（コースティクス＆さざ波）テクスチャ (512×512)
  function createRippledWaterTexture(THREE) {
    return buildTextureTriplet(THREE, 512, 512, 5, 5, true, function (u, v, x, y, out) {
      var w1 = fbmPeriodic(u, v, 12);
      var w2 = fbmPeriodic(u + 0.23, v + 0.41, 20);
      var caustic = Math.pow(Math.max(0, 1.0 - Math.abs(w1 - w2) * 3.4), 2.2);

      out.r = 28 + caustic * 78 + w1 * 18;
      out.g = 104 + caustic * 92 + w1 * 28;
      out.b = 142 + caustic * 84 + w2 * 30;
      out.bump = 110 + (w1 - w2) * 135 + caustic * 45;
      out.rough = 26 + (1 - caustic) * 36;
    });
  }

  // 10. 樹冠の葉群テクスチャ (512×512)
  function createFoliageTexture(THREE) {
    return buildTextureTriplet(THREE, 512, 512, 3, 3, true, function (u, v, x, y, out) {
      var cluster = fbmPeriodic(u, v, 16);
      var leaf = sampleTileNoise(baseGridB, u, v, 48);
      var sunFlecks = leaf > 0.72 ? 26 : 0;

      out.r = 44 + cluster * 38 + sunFlecks * 0.7;
      out.g = 108 + cluster * 56 + leaf * 28 + sunFlecks;
      out.b = 42 + cluster * 24;
      out.bump = 95 + leaf * 110 + cluster * 40;
      out.rough = 172 + (1 - leaf) * 44;
    });
  }

  // 11. 肌・シューズ滑面質感テクスチャ (512×512)
  function createSkinLeatherTexture(THREE) {
    return buildTextureTriplet(THREE, 512, 512, 2, 2, true, function (u, v, x, y, out) {
      var soft = fbmPeriodic(u, v, 12);
      var grain = sampleTileNoise(baseGridA, u, v, 32);
      var lum = 224 + (soft - 0.5) * 18 + (grain - 0.5) * 12;
      out.r = lum;
      out.g = lum * 0.98;
      out.b = lum * 0.96;
      out.bump = 124 + (grain - 0.5) * 34;
      out.rough = 144 + (1 - soft) * 36;
    });
  }

  // 接地部の接触影（Contact AO）用ソフト放射テクスチャ (512×512)
  function createContactAOTexture(THREE) {
    var canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    var ctx = canvas.getContext('2d');
    var grad = ctx.createRadialGradient(256, 256, 18, 256, 256, 250);
    grad.addColorStop(0.0, 'rgba(12, 16, 22, 0.72)');
    grad.addColorStop(0.42, 'rgba(14, 18, 24, 0.44)');
    grad.addColorStop(0.75, 'rgba(16, 20, 26, 0.14)');
    grad.addColorStop(1.0, 'rgba(16, 20, 26, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    var tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }

  function createAllTextures(THREE) {
    return {
      clayTrack: createClayTrackTexture(THREE),
      meadowGrass: createMeadowGrassTexture(THREE),
      woodGrain: createWoodGrainTexture(THREE),
      brickStone: createBrickStoneTexture(THREE),
      naturalRock: createNaturalRockTexture(THREE),
      wovenFabric: createWovenFabricTexture(THREE),
      gymMatCanvas: createGymMatCanvasTexture(THREE),
      brushedMetal: createBrushedMetalTexture(THREE),
      rippledWater: createRippledWaterTexture(THREE),
      foliage: createFoliageTexture(THREE),
      skinLeather: createSkinLeatherTexture(THREE),
      contactAO: createContactAOTexture(THREE)
    };
  }

  return {
    createAllTextures: createAllTextures
  };
});
