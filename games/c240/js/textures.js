/**
 * js/textures.js
 * 実行時プロシージャルPBRテクスチャ生成モジュール（全テクスチャ 512x512 以上、地面 1024x1024）
 * 外部画像ファイルを一切使わず、素材ごとの専用生成関数で map / bumpMap / roughnessMap を生成する。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MikanTextures = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function clampByte(v) {
    return v < 0 ? 0 : (v > 255 ? 255 : (v | 0));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smooth01(t) {
    var c = t < 0 ? 0 : (t > 1 ? 1 : t);
    return c * c * (3 - 2 * c);
  }

  // 決定論的32bit整数ハッシュと高速タイル可能ノイズテーブル（256x256周期）
  var NOISE_SIZE = 256;
  var NOISE_MASK = 255;
  var valueLut = new Float32Array(NOISE_SIZE * NOISE_SIZE);
  var worleyLut = new Float32Array(NOISE_SIZE * NOISE_SIZE);
  var worleyIdLut = new Float32Array(NOISE_SIZE * NOISE_SIZE);
  var lutsInitialized = false;

  function hash2i(x, y, seed) {
    var h = Math.imul(x & 0xffff, 374761393) ^ Math.imul(y & 0xffff, 668265263) ^ Math.imul(seed | 1, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295.0;
  }

  function ensureNoiseLuts() {
    if (lutsInitialized) return;
    lutsInitialized = true;

    for (var y = 0; y < NOISE_SIZE; y++) {
      for (var x = 0; x < NOISE_SIZE; x++) {
        valueLut[y * NOISE_SIZE + x] = hash2i(x, y, 17);
      }
    }

    // 16x16 周期セルによるタイル可能なWorley細胞距離場（石垣・みかん油胞用）
    var grid = 16;
    var ptsX = new Float32Array(grid * grid);
    var ptsY = new Float32Array(grid * grid);
    var ptsId = new Float32Array(grid * grid);
    for (var cy = 0; cy < grid; cy++) {
      for (var cx = 0; cx < grid; cx++) {
        var idx = cy * grid + cx;
        ptsX[idx] = cx + 0.16 + 0.68 * hash2i(cx, cy, 101);
        ptsY[idx] = cy + 0.16 + 0.68 * hash2i(cx, cy, 211);
        ptsId[idx] = hash2i(cx, cy, 307);
      }
    }

    for (var py = 0; py < NOISE_SIZE; py++) {
      var gy = (py / NOISE_SIZE) * grid;
      var iy = Math.floor(gy);
      for (var px = 0; px < NOISE_SIZE; px++) {
        var gx = (px / NOISE_SIZE) * grid;
        var ix = Math.floor(gx);
        var d1 = 99.0;
        var d2 = 99.0;
        var bestId = 0.0;
        for (var oy = -1; oy <= 1; oy++) {
          var ny = (iy + oy + grid) % grid;
          for (var ox = -1; ox <= 1; ox++) {
            var nx = (ix + ox + grid) % grid;
            var cIdx = ny * grid + nx;
            var dx = (ptsX[cIdx] - nx + (ix + ox)) - gx;
            var dy = (ptsY[cIdx] - ny + (iy + oy)) - gy;
            var d = Math.sqrt(dx * dx + dy * dy);
            if (d < d1) {
              d2 = d1;
              d1 = d;
              bestId = ptsId[cIdx];
            } else if (d < d2) {
              d2 = d;
            }
          }
        }
        var edge = Math.min(1.0, (d2 - d1) * 1.65);
        worleyLut[py * NOISE_SIZE + px] = edge;
        worleyIdLut[py * NOISE_SIZE + px] = bestId;
      }
    }
  }

  function sampleValue(u, v) {
    var x = u * NOISE_SIZE;
    var y = v * NOISE_SIZE;
    var ix = Math.floor(x);
    var iy = Math.floor(y);
    var fx = x - ix;
    var fy = y - iy;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    var x0 = ix & NOISE_MASK;
    var x1 = (ix + 1) & NOISE_MASK;
    var y0 = (iy & NOISE_MASK) * NOISE_SIZE;
    var y1 = ((iy + 1) & NOISE_MASK) * NOISE_SIZE;
    var a = valueLut[y0 + x0];
    var b = valueLut[y0 + x1];
    var c = valueLut[y1 + x0];
    var d = valueLut[y1 + x1];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  }

  function fbm(u, v, octaves) {
    var sum = 0.0;
    var amp = 0.5;
    var freq = 1.0;
    var norm = 0.0;
    for (var i = 0; i < octaves; i++) {
      sum += amp * sampleValue(u * freq + i * 0.173, v * freq + i * 0.291);
      norm += amp;
      amp *= 0.5;
      freq *= 2.0;
    }
    return sum / norm;
  }

  function sampleWorley(u, v) {
    var ix = Math.floor(u * NOISE_SIZE) & NOISE_MASK;
    var iy = Math.floor(v * NOISE_SIZE) & NOISE_MASK;
    var idx = iy * NOISE_SIZE + ix;
    return { edge: worleyLut[idx], id: worleyIdLut[idx] };
  }

  function makeCanvasTexture(THREE, canvas, repeatX, repeatY, isColorMap) {
    var tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX || 1, repeatY || 1);
    tex.anisotropy = 4;
    if (isColorMap) {
      if ('colorSpace' in tex && THREE.SRGBColorSpace) {
        tex.colorSpace = THREE.SRGBColorSpace;
      } else if ('encoding' in tex && THREE.sRGBEncoding) {
        tex.encoding = THREE.sRGBEncoding;
      }
    }
    tex.needsUpdate = true;
    return tex;
  }

  function allocTripleBuffers(w, h) {
    var cMap = document.createElement('canvas');
    var cBump = document.createElement('canvas');
    var cRough = document.createElement('canvas');
    cMap.width = cBump.width = cRough.width = w;
    cMap.height = cBump.height = cRough.height = h;
    var ctxM = cMap.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgM = ctxM.createImageData(w, h);
    var imgB = ctxB.createImageData(w, h);
    var imgR = ctxR.createImageData(w, h);
    return {
      w: w, h: h,
      cMap: cMap, cBump: cBump, cRough: cRough,
      ctxM: ctxM, ctxB: ctxB, ctxR: ctxR,
      imgM: imgM, imgB: imgB, imgR: imgR,
      dM: imgM.data, dB: imgB.data, dR: imgR.data
    };
  }

  function finalizeTriple(THREE, buf, repX, repY) {
    buf.ctxM.putImageData(buf.imgM, 0, 0);
    buf.ctxB.putImageData(buf.imgB, 0, 0);
    buf.ctxR.putImageData(buf.imgR, 0, 0);
    return {
      map: makeCanvasTexture(THREE, buf.cMap, repX, repY, true),
      bumpMap: makeCanvasTexture(THREE, buf.cBump, repX, repY, false),
      roughnessMap: makeCanvasTexture(THREE, buf.cRough, repX, repY, false)
    };
  }

  function writeGray(arr, p, val) {
    var b = clampByte(val);
    arr[p] = b;
    arr[p + 1] = b;
    arr[p + 2] = b;
    arr[p + 3] = 255;
  }

  /**
   * 1. 地面テクスチャ (1024x1024): 里山の赤土轍・小石・路肩の苔草ブレンド
   */
  function createGroundEarthGrassTextures(THREE) {
    ensureNoiseLuts();
    var w = 1024, h = 1024;
    var buf = allocTripleBuffers(w, h);
    for (var y = 0; y < h; y++) {
      var v = y / h;
      for (var x = 0; x < w; x++) {
        var u = x / w;
        var p = (y * w + x) * 4;

        // U方向: 中央(0.26..0.74)が踏み固められた坂道、外側が里山の草苔斜面
        var centerDist = Math.abs(u - 0.5) * 2.0; // 0 at center, 1 at edge
        var nMacro = fbm(u * 3.0, v * 8.0, 4);
        var nGrain = sampleValue(u * 26.0, v * 48.0);
        var wor = sampleWorley(u * 6.0, v * 14.0);

        var grassMask = smooth01((centerDist - 0.44 + (nMacro - 0.5) * 0.22) / 0.24);
        // 荷車の二本の轍(わだち)
        var rutL = Math.exp(-Math.pow((u - 0.39) * 26.0, 2.0));
        var rutR = Math.exp(-Math.pow((u - 0.61) * 26.0, 2.0));
        var rut = Math.min(1.0, rutL + rutR) * (1.0 - grassMask);

        // 土色（温かみのある赤土・黄土）
        var soilR = 134 + nMacro * 42 + nGrain * 18 - rut * 24;
        var soilG = 91 + nMacro * 30 + nGrain * 14 - rut * 18;
        var soilB = 56 + nMacro * 18 + nGrain * 10 - rut * 12;

        // 埋め込まれた小石のアクセント
        var pebble = (wor.edge > 0.72 && wor.id > 0.76 && grassMask < 0.5) ? 1.0 : 0.0;
        if (pebble > 0) {
          soilR = lerp(soilR, 152, 0.55);
          soilG = lerp(soilG, 144, 0.55);
          soilB = lerp(soilB, 132, 0.55);
        }

        // 路肩の深い緑苔・野草
        var blade = sampleValue(u * 40.0, v * 22.0);
        var grR = 54 + nMacro * 38 + blade * 22;
        var grG = 104 + nMacro * 46 + blade * 28;
        var grB = 40 + nMacro * 20 + blade * 12;

        buf.dM[p] = clampByte(lerp(soilR, grR, grassMask));
        buf.dM[p + 1] = clampByte(lerp(soilG, grG, grassMask));
        buf.dM[p + 2] = clampByte(lerp(soilB, grB, grassMask));
        buf.dM[p + 3] = 255;

        var bumpVal = 118 + nGrain * 56 + pebble * 52 - rut * 38 + grassMask * blade * 42;
        var roughVal = 205 - rut * 48 - pebble * 42 + grassMask * 28 + (nGrain - 0.5) * 24;
        writeGray(buf.dB, p, bumpVal);
        writeGray(buf.dR, p, roughVal);
      }
    }
    return finalizeTriple(THREE, buf, 1, 22);
  }

  /**
   * 2. 木材テクスチャ (512x512): 荷車と集荷場の杉・檜の年輪木目と板継ぎ
   */
  function createCedarWoodTextures(THREE) {
    ensureNoiseLuts();
    var w = 512, h = 512;
    var buf = allocTripleBuffers(w, h);
    for (var y = 0; y < h; y++) {
      var v = y / h;
      var plankIdx = Math.floor(v * 4.0);
      var plankEdge = Math.min((v * 4.0) % 1.0, 1.0 - ((v * 4.0) % 1.0));
      var groove = plankEdge < 0.025 ? (1.0 - plankEdge / 0.025) : 0.0;
      for (var x = 0; x < w; x++) {
        var u = x / w;
        var p = (y * w + x) * 4;

        var warp = fbm(u * 2.0 + plankIdx * 0.37, v * 5.0, 3);
        var ring = 0.5 + 0.5 * Math.sin((v * 26.0 + warp * 5.5 + plankIdx * 1.9) * Math.PI);
        var fiber = sampleValue(u * 48.0, v * 6.0);
        var shade = 0.86 + 0.14 * hash2i(plankIdx, 3, 41);

        var r = (142 + ring * 44 + fiber * 16) * shade * (1.0 - groove * 0.55);
        var g = (88 + ring * 30 + fiber * 11) * shade * (1.0 - groove * 0.55);
        var b = (47 + ring * 18 + fiber * 7) * shade * (1.0 - groove * 0.55);

        buf.dM[p] = clampByte(r);
        buf.dM[p + 1] = clampByte(g);
        buf.dM[p + 2] = clampByte(b);
        buf.dM[p + 3] = 255;

        writeGray(buf.dB, p, 128 + ring * 36 + fiber * 32 - groove * 95);
        writeGray(buf.dR, p, 152 + (1.0 - ring) * 42 + groove * 55);
      }
    }
    return finalizeTriple(THREE, buf, 2, 2);
  }

  /**
   * 3. 石材・石垣テクスチャ (512x512): 段々畑の野面積み自然石・目地・うっすら苔
   */
  function createStoneMasonryTextures(THREE) {
    ensureNoiseLuts();
    var w = 512, h = 512;
    var buf = allocTripleBuffers(w, h);
    for (var y = 0; y < h; y++) {
      var v = y / h;
      for (var x = 0; x < w; x++) {
        var u = x / w;
        var p = (y * w + x) * 4;

        var warpU = u * 1.5 + (fbm(u * 3.0, v * 3.0, 2) - 0.5) * 0.08;
        var warpV = v * 2.2 + (fbm(u * 3.0 + 0.4, v * 3.0, 2) - 0.5) * 0.08;
        var wor = sampleWorley(warpU, warpV);
        var grain = fbm(u * 14.0, v * 14.0, 3);
        var mortar = 1.0 - smooth01(wor.edge / 0.22);

        var stoneTone = 104 + wor.id * 52 + (grain - 0.5) * 38;
        var warmTint = (wor.id - 0.5) * 18;
        var moss = smooth01((grain - 0.62) * 3.5) * mortar * 0.7;

        var r = lerp(stoneTone + warmTint, 62, mortar * 0.65);
        var g = lerp(stoneTone + 2, 68, mortar * 0.65) + moss * 34;
        var b = lerp(stoneTone - warmTint * 0.6, 58, mortar * 0.65);

        buf.dM[p] = clampByte(r);
        buf.dM[p + 1] = clampByte(g);
        buf.dM[p + 2] = clampByte(b);
        buf.dM[p + 3] = 255;

        writeGray(buf.dB, p, 148 + grain * 44 - mortar * 105);
        writeGray(buf.dR, p, 168 + mortar * 55 + (1.0 - grain) * 25);
      }
    }
    return finalizeTriple(THREE, buf, 2, 2);
  }

  /**
   * 4. みかん果皮テクスチャ (512x512): 温州みかん特有の油胞ディンプルと瑞々しい艶
   */
  function createMikanPeelTextures(THREE) {
    ensureNoiseLuts();
    var w = 512, h = 512;
    var buf = allocTripleBuffers(w, h);
    for (var y = 0; y < h; y++) {
      var v = y / h;
      // ヘタ極(v~0)と花落ち極(v~1)のほのかな熟色グラデーション
      var poleDist = Math.min(v, 1.0 - v);
      var crownGreenHint = Math.max(0.0, 1.0 - v * 7.5);
      for (var x = 0; x < w; x++) {
        var u = x / w;
        var p = (y * w + x) * 4;

        var pores1 = sampleWorley(u * 5.0, v * 3.0);
        var pores2 = sampleWorley(u * 11.0 + 0.31, v * 7.0 + 0.17);
        var mottle = fbm(u * 4.0, v * 4.0, 3);
        var dimple = pores1.edge * 0.55 + pores2.edge * 0.45;

        var r = 236 + mottle * 18 - (1.0 - dimple) * 18 - crownGreenHint * 32;
        var g = 104 + mottle * 28 + (dimple - 0.5) * 18 + crownGreenHint * 38 + (1.0 - poleDist) * 10;
        var b = 12 + mottle * 10 + crownGreenHint * 14;

        buf.dM[p] = clampByte(r);
        buf.dM[p + 1] = clampByte(g);
        buf.dM[p + 2] = clampByte(b);
        buf.dM[p + 3] = 255;

        // 油胞の微細なくぼみとワックス層の艶（低roughness）
        writeGray(buf.dB, p, 95 + dimple * 125);
        writeGray(buf.dR, p, 58 + (1.0 - dimple) * 48);
      }
    }
    return finalizeTriple(THREE, buf, 1, 1);
  }

  /**
   * 5. 絣（かすり）木綿布地テクスチャ (512x512): 縦横の織り糸と伝統絣文様
   */
  function createKasuriFabricTextures(THREE, baseRGB, fleckRGB) {
    ensureNoiseLuts();
    var w = 512, h = 512;
    var buf = allocTripleBuffers(w, h);
    for (var y = 0; y < h; y++) {
      var v = y / h;
      for (var x = 0; x < w; x++) {
        var u = x / w;
        var p = (y * w + x) * 4;

        var warpThread = 0.5 + 0.5 * Math.sin(u * w * 0.65 * Math.PI);
        var weftThread = 0.5 + 0.5 * Math.sin(v * h * 0.65 * Math.PI);
        var weave = ((x + y) & 1) ? warpThread : weftThread;

        // 井桁絣（かすり）模様のかすれ判定
        var cellU = (u * 8.0) % 1.0;
        var cellV = ((v + (Math.floor(u * 8.0) % 2) * 0.5 / 8.0) * 8.0) % 1.0;
        var jitter = (sampleValue(u * 12.0, v * 36.0) - 0.5) * 0.12;
        var crossH = Math.abs(cellU - 0.5) < 0.085 && Math.abs(cellV + jitter - 0.5) < 0.24;
        var crossV = Math.abs(cellV - 0.5) < 0.085 && Math.abs(cellU + jitter - 0.5) < 0.24;
        var kasuri = (crossH || crossV) ? 0.85 : 0.0;

        var foldNoise = 0.90 + 0.20 * fbm(u * 3.0, v * 3.0, 2);
        var threadTone = 0.88 + weave * 0.22;

        var r = lerp(baseRGB[0], fleckRGB[0], kasuri) * foldNoise * threadTone;
        var g = lerp(baseRGB[1], fleckRGB[1], kasuri) * foldNoise * threadTone;
        var b = lerp(baseRGB[2], fleckRGB[2], kasuri) * foldNoise * threadTone;

        buf.dM[p] = clampByte(r);
        buf.dM[p + 1] = clampByte(g);
        buf.dM[p + 2] = clampByte(b);
        buf.dM[p + 3] = 255;

        writeGray(buf.dB, p, 105 + weave * 95);
        writeGray(buf.dR, p, 198 + (1.0 - weave) * 36);
      }
    }
    return finalizeTriple(THREE, buf, 2, 2);
  }

  /**
   * 6. 竹編み・麦わら編みテクスチャ (512x512): 背負いかご・収穫ざる・帽子の網代編み
   */
  function createWovenBambooTextures(THREE) {
    ensureNoiseLuts();
    var w = 512, h = 512;
    var buf = allocTripleBuffers(w, h);
    var strips = 16.0;
    for (var y = 0; y < h; y++) {
      var v = y / h;
      for (var x = 0; x < w; x++) {
        var u = x / w;
        var p = (y * w + x) * 4;

        var su = u * strips;
        var sv = v * strips;
        var iu = Math.floor(su);
        var iv = Math.floor(sv);
        var fu = su - iu;
        var fv = sv - iv;

        // 2本飛ばし網代編み
        var over = ((iu + iv) % 2) === 0;
        var profile = over ? Math.sin(fu * Math.PI) : Math.sin(fv * Math.PI);
        var gap = Math.min(fu, 1.0 - fu, fv, 1.0 - fv) < 0.08 ? 0.55 : 1.0;
        var fiber = sampleValue(over ? u * 8.0 : u * 48.0, over ? v * 48.0 : v * 8.0);

        var r = (196 + profile * 34 + fiber * 16) * gap;
        var g = (154 + profile * 28 + fiber * 14) * gap;
        var b = (82 + profile * 18 + fiber * 8) * gap;

        buf.dM[p] = clampByte(r);
        buf.dM[p + 1] = clampByte(g);
        buf.dM[p + 2] = clampByte(b);
        buf.dM[p + 3] = 255;

        writeGray(buf.dB, p, (70 + profile * 145) * gap);
        writeGray(buf.dR, p, 118 + (1.0 - profile) * 72);
      }
    }
    return finalizeTriple(THREE, buf, 2, 2);
  }

  /**
   * 7. 鍛造金属テクスチャ (512x512): 車輪の鉄箍・軸金具・ランタン枠の槌目と黒鉄光沢
   */
  function createWroughtMetalTextures(THREE) {
    ensureNoiseLuts();
    var w = 512, h = 512;
    var buf = allocTripleBuffers(w, h);
    for (var y = 0; y < h; y++) {
      var v = y / h;
      for (var x = 0; x < w; x++) {
        var u = x / w;
        var p = (y * w + x) * 4;

        var peen = sampleWorley(u * 3.0, v * 3.0).edge;
        var brush = sampleValue(u * 42.0, v * 4.0);
        var rustHint = smooth01((fbm(u * 5.0, v * 5.0, 3) - 0.56) * 3.2);

        var base = 68 + peen * 34 + brush * 18;
        var r = base + rustHint * 46;
        var g = base + rustHint * 18;
        var b = base + 4 - rustHint * 10;

        buf.dM[p] = clampByte(r);
        buf.dM[p + 1] = clampByte(g);
        buf.dM[p + 2] = clampByte(b);
        buf.dM[p + 3] = 255;

        writeGray(buf.dB, p, 115 + peen * 70 + brush * 26);
        writeGray(buf.dR, p, 84 + rustHint * 96 + (1.0 - peen) * 34);
      }
    }
    return finalizeTriple(THREE, buf, 2, 2);
  }

  /**
   * 8. 水面テクスチャ (512x512): 入り江の海面と里山石水路のさざ波
   */
  function createWaterRipplesTextures(THREE) {
    ensureNoiseLuts();
    var w = 512, h = 512;
    var buf = allocTripleBuffers(w, h);
    for (var y = 0; y < h; y++) {
      var v = y / h;
      for (var x = 0; x < w; x++) {
        var u = x / w;
        var p = (y * w + x) * 4;

        var n1 = fbm(u * 6.0, v * 10.0, 3);
        var wave1 = 0.5 + 0.5 * Math.sin((v * 18.0 + n1 * 2.6 + u * 4.0) * Math.PI * 2.0);
        var wave2 = 0.5 + 0.5 * Math.cos((u * 14.0 - v * 10.0 + n1 * 2.0) * Math.PI * 2.0);
        var crest = Math.pow(wave1 * 0.6 + wave2 * 0.4, 2.2);

        var r = 24 + n1 * 24 + crest * 78;
        var g = 98 + n1 * 38 + crest * 88;
        var b = 132 + n1 * 36 + crest * 82;

        buf.dM[p] = clampByte(r);
        buf.dM[p + 1] = clampByte(g);
        buf.dM[p + 2] = clampByte(b);
        buf.dM[p + 3] = 255;

        writeGray(buf.dB, p, 96 + crest * 140);
        writeGray(buf.dR, p, 28 + (1.0 - crest) * 38);
      }
    }
    return finalizeTriple(THREE, buf, 4, 8);
  }

  /**
   * 9. 柑橘葉群テクスチャ (512x512): 艶のある濃いみかんの葉クラスター
   */
  function createCitrusFoliageTextures(THREE) {
    ensureNoiseLuts();
    var w = 512, h = 512;
    var buf = allocTripleBuffers(w, h);
    for (var y = 0; y < h; y++) {
      var v = y / h;
      for (var x = 0; x < w; x++) {
        var u = x / w;
        var p = (y * w + x) * 4;

        var leafCell = sampleWorley(u * 3.5, v * 3.5);
        var canopyShade = fbm(u * 4.0, v * 4.0, 3);
        var highlight = leafCell.edge * (0.65 + 0.35 * leafCell.id);

        var r = 30 + canopyShade * 34 + highlight * 28;
        var g = 84 + canopyShade * 54 + highlight * 48;
        var b = 26 + canopyShade * 20 + highlight * 14;

        buf.dM[p] = clampByte(r);
        buf.dM[p + 1] = clampByte(g);
        buf.dM[p + 2] = clampByte(b);
        buf.dM[p + 3] = 255;

        writeGray(buf.dB, p, 84 + leafCell.edge * 135);
        writeGray(buf.dR, p, 96 + (1.0 - leafCell.edge) * 78);
      }
    }
    return finalizeTriple(THREE, buf, 2, 2);
  }

  /**
   * 10. 樹皮テクスチャ (512x512): みかんの木の灰褐色樹皮
   */
  function createTreeBarkTextures(THREE) {
    ensureNoiseLuts();
    var w = 512, h = 512;
    var buf = allocTripleBuffers(w, h);
    for (var y = 0; y < h; y++) {
      var v = y / h;
      for (var x = 0; x < w; x++) {
        var u = x / w;
        var p = (y * w + x) * 4;

        var ridge = fbm(u * 14.0, v * 3.0, 4);
        var lichen = smooth01((fbm(u * 5.0 + 0.3, v * 5.0, 2) - 0.63) * 4.0);

        var r = 88 + ridge * 46 + lichen * 28;
        var g = 70 + ridge * 38 + lichen * 36;
        var b = 52 + ridge * 26 + lichen * 20;

        buf.dM[p] = clampByte(r);
        buf.dM[p + 1] = clampByte(g);
        buf.dM[p + 2] = clampByte(b);
        buf.dM[p + 3] = 255;

        writeGray(buf.dB, p, 78 + ridge * 145);
        writeGray(buf.dR, p, 185 + (1.0 - ridge) * 48);
      }
    }
    return finalizeTriple(THREE, buf, 1, 2);
  }

  /**
   * 11. 有機素材テクスチャ (512x512): 手漉き和紙提灯 / 温かみのある肌 / 髪束
   */
  function createOrganicDetailTextures(THREE, kind) {
    ensureNoiseLuts();
    var w = 512, h = 512;
    var buf = allocTripleBuffers(w, h);
    for (var y = 0; y < h; y++) {
      var v = y / h;
      for (var x = 0; x < w; x++) {
        var u = x / w;
        var p = (y * w + x) * 4;

        if (kind === 'washi') {
          var rib = 0.5 + 0.5 * Math.cos(v * 14.0 * Math.PI * 2.0);
          var ribLine = rib < 0.12 ? 0.58 : 1.0;
          var kozo = fbm(u * 12.0, v * 12.0, 3);
          buf.dM[p] = clampByte((236 + kozo * 16) * ribLine);
          buf.dM[p + 1] = clampByte((196 + kozo * 20) * ribLine);
          buf.dM[p + 2] = clampByte((128 + kozo * 18) * ribLine);
          buf.dM[p + 3] = 255;
          writeGray(buf.dB, p, 110 + kozo * 60 - (1.0 - ribLine) * 80);
          writeGray(buf.dR, p, 182 + kozo * 40);
        } else if (kind === 'hair') {
          var strand = sampleValue(u * 38.0, v * 5.0);
          var sheen = 0.5 + 0.5 * Math.sin(v * Math.PI * 2.0);
          buf.dM[p] = clampByte(58 + strand * 26 + sheen * 16);
          buf.dM[p + 1] = clampByte(36 + strand * 18 + sheen * 10);
          buf.dM[p + 2] = clampByte(26 + strand * 12 + sheen * 8);
          buf.dM[p + 3] = 255;
          writeGray(buf.dB, p, 100 + strand * 95);
          writeGray(buf.dR, p, 128 + (1.0 - sheen) * 56);
        } else {
          // skin: 頬のほんのり血色と柔らかな肌理
          var micro = fbm(u * 10.0, v * 10.0, 2);
          var cheek = Math.exp(-Math.pow((v - 0.56) * 5.5, 2.0)) * 0.5;
          buf.dM[p] = clampByte(236 + micro * 12 + cheek * 12);
          buf.dM[p + 1] = clampByte(192 + micro * 12 - cheek * 10);
          buf.dM[p + 2] = clampByte(160 + micro * 10 - cheek * 14);
          buf.dM[p + 3] = 255;
          writeGray(buf.dB, p, 122 + micro * 22);
          writeGray(buf.dR, p, 156 + micro * 24);
        }
      }
    }
    return finalizeTriple(THREE, buf, 1, 1);
  }

  /**
   * 12. 接触影（AO相当の接地暗がり）& 非言語ガイド波紋テクスチャ (512x512)
   */
  function createContactShadowTexture(THREE) {
    var w = 512, h = 512;
    var cColor = document.createElement('canvas');
    var cAlpha = document.createElement('canvas');
    cColor.width = cAlpha.width = w;
    cColor.height = cAlpha.height = h;
    var ctxC = cColor.getContext('2d');
    var ctxA = cAlpha.getContext('2d');

    ctxC.fillStyle = '#1d120a';
    ctxC.fillRect(0, 0, w, h);

    var grad = ctxA.createRadialGradient(w * 0.5, h * 0.5, w * 0.04, w * 0.5, h * 0.5, w * 0.49);
    grad.addColorStop(0.0, '#ffffff');
    grad.addColorStop(0.42, '#b8b8b8');
    grad.addColorStop(0.76, '#3c3c3c');
    grad.addColorStop(1.0, '#000000');
    ctxA.fillStyle = '#000000';
    ctxA.fillRect(0, 0, w, h);
    ctxA.fillStyle = grad;
    ctxA.fillRect(0, 0, w, h);

    var map = new THREE.CanvasTexture(cColor);
    var alphaMap = new THREE.CanvasTexture(cAlpha);
    if ('colorSpace' in map && THREE.SRGBColorSpace) {
      map.colorSpace = THREE.SRGBColorSpace;
    }
    return { map: map, alphaMap: alphaMap };
  }

  function createRippleRingTexture(THREE) {
    var w = 512, h = 512;
    var cColor = document.createElement('canvas');
    var cAlpha = document.createElement('canvas');
    cColor.width = cAlpha.width = w;
    cColor.height = cAlpha.height = h;
    var ctxC = cColor.getContext('2d');
    var ctxA = cAlpha.getContext('2d');

    var gradC = ctxC.createRadialGradient(w * 0.5, h * 0.5, w * 0.15, w * 0.5, h * 0.5, w * 0.5);
    gradC.addColorStop(0.0, '#ffe49c');
    gradC.addColorStop(0.7, '#ffae42');
    gradC.addColorStop(1.0, '#ff8818');
    ctxC.fillStyle = gradC;
    ctxC.fillRect(0, 0, w, h);

    ctxA.fillStyle = '#000000';
    ctxA.fillRect(0, 0, w, h);
    var gradA = ctxA.createRadialGradient(w * 0.5, h * 0.5, w * 0.24, w * 0.5, h * 0.5, w * 0.48);
    gradA.addColorStop(0.0, '#000000');
    gradA.addColorStop(0.48, '#d8d8d8');
    gradA.addColorStop(0.76, '#ffffff');
    gradA.addColorStop(1.0, '#000000');
    ctxA.fillStyle = gradA;
    ctxA.fillRect(0, 0, w, h);

    var map = new THREE.CanvasTexture(cColor);
    var alphaMap = new THREE.CanvasTexture(cAlpha);
    if ('colorSpace' in map && THREE.SRGBColorSpace) {
      map.colorSpace = THREE.SRGBColorSpace;
    }
    return { map: map, alphaMap: alphaMap };
  }

  return {
    createGroundEarthGrassTextures: createGroundEarthGrassTextures,
    createCedarWoodTextures: createCedarWoodTextures,
    createStoneMasonryTextures: createStoneMasonryTextures,
    createMikanPeelTextures: createMikanPeelTextures,
    createKasuriFabricTextures: createKasuriFabricTextures,
    createWovenBambooTextures: createWovenBambooTextures,
    createWroughtMetalTextures: createWroughtMetalTextures,
    createWaterRipplesTextures: createWaterRipplesTextures,
    createCitrusFoliageTextures: createCitrusFoliageTextures,
    createTreeBarkTextures: createTreeBarkTextures,
    createOrganicDetailTextures: createOrganicDetailTextures,
    createContactShadowTexture: createContactShadowTexture,
    createRippleRingTexture: createRippleRingTexture
  };
});
