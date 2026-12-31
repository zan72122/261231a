/**
 * procedural_textures.js
 * Runtime Procedural PBR Texture Generators (Zero external images, Zero flat untextured surfaces)
 *
 * Generates 9 distinct material texture sets (map, bumpMap, roughnessMap / alphaMap):
 * 1. createOakFloorTextures(1024, 1024)       - Ground wood planks (1024x1024)
 * 2. createWalnutWoodTextures(512, 512)       - Hanger, stand, worktable, window frame (512x512)
 * 3. createBrickWallTextures(512, 512)        - Terracotta atelier brick & mortar wall (512x512)
 * 4. createFleeceFabricTextures(512, 512, hex)- Hoodie fleece knit outer & lining fabric (512x512)
 * 5. createRibKnitTextures(512, 512, hex)     - Cuffs, hem, pocket rib & woven rug (512x512)
 * 6. createBraidedCordTextures(512, 512, hex) - Braided cotton drawstring & knots (512x512)
 * 7. createBrushedMetalTextures(512, 512, hex)- Brass grommets/rack & dark cast iron (512x512)
 * 8. createCeramicTextures(512, 512, hex)     - Glazed ceramic planter pot (512x512)
 * 9. createBotanicalLeafTextures(512, 512)    - Plant leaf venation & surface (512x512)
 * Plus auxiliary procedural maps: sky gradient (1024x512), contact AO (512x512), feedback glow (512x512).
 */
(function (root) {
  'use strict';

  function hash2(ix, iy, seed) {
    var h = Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295.0;
  }

  function valueNoisePeriodic(x, y, periodX, periodY, seed) {
    var xi = Math.floor(x);
    var yi = Math.floor(y);
    var xf = x - xi;
    var yf = y - yi;
    var u = xf * xf * (3.0 - 2.0 * xf);
    var v = yf * yf * (3.0 - 2.0 * yf);

    var x0 = ((xi % periodX) + periodX) % periodX;
    var x1 = (x0 + 1) % periodX;
    var y0 = ((yi % periodY) + periodY) % periodY;
    var y1 = (y0 + 1) % periodY;

    var n00 = hash2(x0, y0, seed);
    var n10 = hash2(x1, y0, seed);
    var n01 = hash2(x0, y1, seed);
    var n11 = hash2(x1, y1, seed);

    var nx0 = n00 + (n10 - n00) * u;
    var nx1 = n01 + (n11 - n01) * u;
    return nx0 + (nx1 - nx0) * v;
  }

  function fbmPeriodic(u, v, baseFreqX, baseFreqY, octaves, seed) {
    var sum = 0;
    var amp = 0.5;
    var norm = 0;
    var fx = baseFreqX;
    var fy = baseFreqY;
    for (var i = 0; i < octaves; i++) {
      sum += amp * valueNoisePeriodic(u * fx, v * fy, fx, fy, seed + i * 97);
      norm += amp;
      amp *= 0.5;
      fx *= 2;
      fy *= 2;
    }
    return sum / norm;
  }

  function clampByte(v) {
    return v < 0 ? 0 : (v > 255 ? 255 : (v | 0));
  }

  function hexToRgb(hex) {
    var c = typeof hex === 'number' ? hex : parseInt(String(hex).replace('#', ''), 16);
    return {
      r: (c >> 16) & 255,
      g: (c >> 8) & 255,
      b: c & 255
    };
  }

  function makeCanvasTex(canvas, isColor, repeatX, repeatY) {
    var tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    if (repeatX || repeatY) {
      tex.repeat.set(repeatX || 1, repeatY || 1);
    }
    if (isColor && THREE.sRGBEncoding) {
      tex.encoding = THREE.sRGBEncoding;
    }
    tex.needsUpdate = true;
    return tex;
  }

  function allocTriplet(w, h) {
    var cMap = document.createElement('canvas');
    var cBump = document.createElement('canvas');
    var cRough = document.createElement('canvas');
    cMap.width = cBump.width = cRough.width = w;
    cMap.height = cBump.height = cRough.height = h;
    var ctxM = cMap.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var ctxR = cRough.getContext('2d');
    return {
      cMap: cMap, cBump: cBump, cRough: cRough,
      ctxM: ctxM, ctxB: ctxB, ctxR: ctxR,
      imM: ctxM.createImageData(w, h),
      imB: ctxB.createImageData(w, h),
      imR: ctxR.createImageData(w, h)
    };
  }

  function commitTriplet(t, repX, repY) {
    t.ctxM.putImageData(t.imM, 0, 0);
    t.ctxB.putImageData(t.imB, 0, 0);
    t.ctxR.putImageData(t.imR, 0, 0);
    return {
      map: makeCanvasTex(t.cMap, true, repX, repY),
      bumpMap: makeCanvasTex(t.cBump, false, repX, repY),
      roughnessMap: makeCanvasTex(t.cRough, false, repX, repY)
    };
  }

  function writeGray(im, idx, val) {
    var b = clampByte(val);
    im.data[idx] = b;
    im.data[idx + 1] = b;
    im.data[idx + 2] = b;
    im.data[idx + 3] = 255;
  }

  // 1. Ground Oak Plank Floor (1024x1024 required)
  function createOakFloorTextures(w, h) {
    w = w || 1024; h = h || 1024;
    var t = allocTriplet(w, h);
    var dM = t.imM.data;
    var planksY = 8;
    var planksX = 2;

    for (var y = 0; y < h; y++) {
      var v = y / h;
      var row = Math.floor(v * planksY);
      var rowFrac = (v * planksY) - row;
      var stagger = (row % 2) * 0.5;

      for (var x = 0; x < w; x++) {
        var u = x / w;
        var uStag = (u + stagger) % 1.0;
        var col = Math.floor(uStag * planksX);
        var colFrac = (uStag * planksX) - col;
        var plankSeed = row * 17 + col * 31 + 5;
        var plankTone = 0.84 + 0.24 * hash2(row, col, 41);

        var n1 = fbmPeriodic(u, v, 6, 24, 3, plankSeed);
        var ring = Math.sin((v * planksY * 3.2 + n1 * 4.8) * Math.PI * 2.0) * 0.5 + 0.5;
        var fine = valueNoisePeriodic(u * 96, v * 320, 96, 320, 11);

        // Beveled plank groove seams
        var seamY = Math.min(rowFrac, 1.0 - rowFrac);
        var seamX = Math.min(colFrac, 1.0 - colFrac);
        var groove = 1.0;
        if (seamY < 0.022) groove = Math.min(groove, seamY / 0.022);
        if (seamX < 0.008) groove = Math.min(groove, seamX / 0.008);

        var grain = (0.58 + 0.28 * ring + 0.14 * fine) * plankTone;
        var r = (166 * grain + 16) * (0.38 + 0.62 * groove);
        var g = (114 * grain + 10) * (0.36 + 0.64 * groove);
        var b = (68 * grain + 6) * (0.34 + 0.66 * groove);

        var idx = (y * w + x) * 4;
        dM[idx] = clampByte(r);
        dM[idx + 1] = clampByte(g);
        dM[idx + 2] = clampByte(b);
        dM[idx + 3] = 255;

        writeGray(t.imB, idx, (grain * 175 + fine * 45) * groove);
        writeGray(t.imR, idx, 105 + (1.0 - ring) * 65 + (1.0 - groove) * 80);
      }
    }
    return commitTriplet(t, 4, 4);
  }

  // 2. Walnut Furniture & Hanger Wood (512x512)
  function createWalnutWoodTextures(w, h, baseHex) {
    w = w || 512; h = h || 512;
    var rgb = hexToRgb(baseHex !== undefined ? baseHex : 0x7A4B2A);
    var t = allocTriplet(w, h);
    var dM = t.imM.data;

    for (var y = 0; y < h; y++) {
      var v = y / h;
      for (var x = 0; x < w; x++) {
        var u = x / w;
        var warp = fbmPeriodic(u, v, 4, 8, 3, 103);
        var streak = Math.sin((u * 14.0 + warp * 5.2) * Math.PI) * 0.5 + 0.5;
        var pores = valueNoisePeriodic(u * 128, v * 48, 128, 48, 211);
        var shade = 0.68 + 0.34 * streak + 0.10 * pores;

        var idx = (y * w + x) * 4;
        dM[idx] = clampByte(rgb.r * shade);
        dM[idx + 1] = clampByte(rgb.g * shade);
        dM[idx + 2] = clampByte(rgb.b * shade);
        dM[idx + 3] = 255;

        writeGray(t.imB, idx, 95 + streak * 95 + pores * 45);
        writeGray(t.imR, idx, 88 + (1.0 - streak) * 72);
      }
    }
    return commitTriplet(t, 2, 2);
  }

  // 3. Terracotta Studio Brick Wall (512x512)
  function createBrickWallTextures(w, h) {
    w = w || 512; h = h || 512;
    var t = allocTriplet(w, h);
    var dM = t.imM.data;
    var rows = 8;
    var cols = 4;

    for (var y = 0; y < h; y++) {
      var v = y / h;
      var rIdx = Math.floor(v * rows);
      var rFrac = (v * rows) - rIdx;
      var off = (rIdx % 2) * 0.5;

      for (var x = 0; x < w; x++) {
        var u = x / w;
        var uOff = (u + off) % 1.0;
        var cIdx = Math.floor(uOff * cols);
        var cFrac = (uOff * cols) - cIdx;

        var noise = fbmPeriodic(u, v, 16, 16, 3, 307);
        var grit = valueNoisePeriodic(u * 128, v * 128, 128, 128, 313);
        var mY = Math.min(rFrac, 1.0 - rFrac) + (noise - 0.5) * 0.025;
        var mX = Math.min(cFrac, 1.0 - cFrac) + (noise - 0.5) * 0.018;
        var isMortar = (mY < 0.075 || mX < 0.038);

        var idx = (y * w + x) * 4;
        if (isMortar) {
          var mTone = 178 + grit * 34 - 16;
          dM[idx] = clampByte(mTone + 8);
          dM[idx + 1] = clampByte(mTone + 2);
          dM[idx + 2] = clampByte(mTone - 10);
          dM[idx + 3] = 255;
          writeGray(t.imB, idx, 42 + grit * 38);
          writeGray(t.imR, idx, 218 + grit * 25);
        } else {
          var bVar = hash2(rIdx, cIdx, 509);
          var warm = 0.78 + 0.34 * bVar + (noise - 0.5) * 0.24;
          dM[idx] = clampByte(164 * warm + grit * 16);
          dM[idx + 1] = clampByte(86 * warm + grit * 12);
          dM[idx + 2] = clampByte(62 * warm + grit * 10);
          dM[idx + 3] = 255;
          writeGray(t.imB, idx, 148 + noise * 62 + grit * 35);
          writeGray(t.imR, idx, 165 + (1.0 - noise) * 55);
        }
      }
    }
    return commitTriplet(t, 4, 3);
  }

  // 4. Heavyweight Fleece Sweatshirt Knit Fabric (512x512)
  function createFleeceFabricTextures(w, h, baseHex, repeatScale) {
    w = w || 512; h = h || 512;
    var rgb = hexToRgb(baseHex);
    var rep = repeatScale || 5;
    var t = allocTriplet(w, h);
    var dM = t.imM.data;

    for (var y = 0; y < h; y++) {
      var v = y / h;
      for (var x = 0; x < w; x++) {
        var u = x / w;
        // Jersey knit V-stitch micro-loops + soft brushed fleece nap
        var colPhase = (u * 64.0) % 1.0;
        var vShift = Math.abs(colPhase - 0.5) * 0.85;
        var loop = Math.sin(((v * 64.0) + vShift) * Math.PI * 2.0) * 0.5 + 0.5;
        var wale = Math.sin(colPhase * Math.PI) * 0.5 + 0.5;
        var stitch = loop * 0.55 + wale * 0.45;

        var nap = fbmPeriodic(u, v, 12, 12, 3, 601);
        var fuzz = valueNoisePeriodic(u * 160, v * 160, 160, 160, 617);
        var shade = 0.78 + 0.20 * stitch + 0.14 * (nap - 0.5) + 0.08 * (fuzz - 0.5);

        var idx = (y * w + x) * 4;
        dM[idx] = clampByte(rgb.r * shade);
        dM[idx + 1] = clampByte(rgb.g * shade);
        dM[idx + 2] = clampByte(rgb.b * shade);
        dM[idx + 3] = 255;

        writeGray(t.imB, idx, 85 + stitch * 110 + fuzz * 45);
        writeGray(t.imR, idx, 182 + (1.0 - stitch) * 48);
      }
    }
    return commitTriplet(t, rep, rep);
  }

  // 5. Ribbed Knit Fabric & Woven Rug (512x512)
  function createRibKnitTextures(w, h, baseHex, repeatX, repeatY) {
    w = w || 512; h = h || 512;
    var rgb = hexToRgb(baseHex);
    var t = allocTriplet(w, h);
    var dM = t.imM.data;

    for (var y = 0; y < h; y++) {
      var v = y / h;
      for (var x = 0; x < w; x++) {
        var u = x / w;
        var rib = Math.sin(u * 40.0 * Math.PI * 2.0) * 0.5 + 0.5;
        var cross = Math.sin(v * 96.0 * Math.PI * 2.0) * 0.5 + 0.5;
        var weave = fbmPeriodic(u, v, 8, 8, 2, 709);
        var shade = 0.70 + 0.28 * rib + 0.09 * cross + 0.08 * (weave - 0.5);

        var idx = (y * w + x) * 4;
        dM[idx] = clampByte(rgb.r * shade);
        dM[idx + 1] = clampByte(rgb.g * shade);
        dM[idx + 2] = clampByte(rgb.b * shade);
        dM[idx + 3] = 255;

        writeGray(t.imB, idx, 60 + rib * 145 + cross * 35);
        writeGray(t.imR, idx, 175 + (1.0 - rib) * 55);
      }
    }
    return commitTriplet(t, repeatX || 3, repeatY || 2);
  }

  // 6. Braided Cotton Drawstring Cord (512x512)
  function createBraidedCordTextures(w, h, baseHex) {
    w = w || 512; h = h || 512;
    var rgb = hexToRgb(baseHex !== undefined ? baseHex : 0xF1E4CF);
    var t = allocTriplet(w, h);
    var dM = t.imM.data;

    for (var y = 0; y < h; y++) {
      var v = y / h;
      for (var x = 0; x < w; x++) {
        var u = x / w;
        // Criss-cross diamond cotton plait weave
        var d1 = Math.sin((u * 8.0 + v * 24.0) * Math.PI * 2.0) * 0.5 + 0.5;
        var d2 = Math.sin((u * 8.0 - v * 24.0) * Math.PI * 2.0) * 0.5 + 0.5;
        var braid = Math.max(d1, d2) * 0.72 + (d1 * d2) * 0.28;
        var fiber = valueNoisePeriodic(u * 128, v * 128, 128, 128, 811);
        var shade = 0.72 + 0.28 * braid + 0.07 * (fiber - 0.5);

        var idx = (y * w + x) * 4;
        dM[idx] = clampByte(rgb.r * shade);
        dM[idx + 1] = clampByte(rgb.g * shade);
        dM[idx + 2] = clampByte(rgb.b * shade);
        dM[idx + 3] = 255;

        writeGray(t.imB, idx, 55 + braid * 165 + fiber * 30);
        writeGray(t.imR, idx, 160 + (1.0 - braid) * 65);
      }
    }
    return commitTriplet(t, 1, 6);
  }

  // 7. Brushed Metal (Brass Grommets/Rack & Cast Iron) (512x512)
  function createBrushedMetalTextures(w, h, baseHex, roughnessBase) {
    w = w || 512; h = h || 512;
    var rgb = hexToRgb(baseHex !== undefined ? baseHex : 0xCFA15A);
    var rBase = roughnessBase !== undefined ? roughnessBase : 78;
    var t = allocTriplet(w, h);
    var dM = t.imM.data;

    for (var y = 0; y < h; y++) {
      var v = y / h;
      var brushLine = valueNoisePeriodic(1.5, v * 256, 4, 256, 907);
      for (var x = 0; x < w; x++) {
        var u = x / w;
        var aniso = valueNoisePeriodic(u * 24, v * 240, 24, 240, 919);
        var patina = fbmPeriodic(u, v, 6, 6, 3, 929);
        var streak = brushLine * 0.45 + aniso * 0.55;
        var shade = 0.80 + 0.22 * streak + 0.12 * (patina - 0.5);

        var idx = (y * w + x) * 4;
        dM[idx] = clampByte(rgb.r * shade);
        dM[idx + 1] = clampByte(rgb.g * shade);
        dM[idx + 2] = clampByte(rgb.b * shade);
        dM[idx + 3] = 255;

        writeGray(t.imB, idx, 100 + streak * 85);
        writeGray(t.imR, idx, rBase + (1.0 - streak) * 52 + patina * 28);
      }
    }
    return commitTriplet(t, 2, 2);
  }

  // 8. Glazed Ceramic Pot Texture (512x512)
  function createCeramicTextures(w, h, baseHex) {
    w = w || 512; h = h || 512;
    var rgb = hexToRgb(baseHex !== undefined ? baseHex : 0x3D6E70);
    var t = allocTriplet(w, h);
    var dM = t.imM.data;

    for (var y = 0; y < h; y++) {
      var v = y / h;
      var wheelBand = Math.sin(v * 28.0 * Math.PI) * 0.5 + 0.5;
      for (var x = 0; x < w; x++) {
        var u = x / w;
        var glaze = fbmPeriodic(u, v, 8, 8, 3, 1013);
        var speckle = hash2(x >> 1, y >> 1, 1021) > 0.965 ? -0.22 : 0.0;
        var shade = 0.76 + 0.22 * glaze + 0.10 * wheelBand + speckle;

        var idx = (y * w + x) * 4;
        dM[idx] = clampByte(rgb.r * shade + wheelBand * 12);
        dM[idx + 1] = clampByte(rgb.g * shade + wheelBand * 14);
        dM[idx + 2] = clampByte(rgb.b * shade + wheelBand * 10);
        dM[idx + 3] = 255;

        writeGray(t.imB, idx, 110 + wheelBand * 65 + glaze * 45);
        writeGray(t.imR, idx, 62 + (1.0 - glaze) * 58);
      }
    }
    return commitTriplet(t, 1, 1);
  }

  // 9. Botanical Foliage Leaf Venation Texture (512x512)
  function createBotanicalLeafTextures(w, h) {
    w = w || 512; h = h || 512;
    var t = allocTriplet(w, h);
    var dM = t.imM.data;

    for (var y = 0; y < h; y++) {
      var v = y / h;
      for (var x = 0; x < w; x++) {
        var u = x / w;
        var midrib = Math.exp(-Math.pow((u - 0.5) * 18.0, 2.0));
        var latDist = Math.abs(((v * 9.0 - Math.abs(u - 0.5) * 4.5) % 1.0 + 1.0) % 1.0 - 0.5);
        var lateral = Math.exp(-Math.pow(latDist * 8.5, 2.0)) * (1.0 - Math.abs(u - 0.5) * 1.1);
        var vein = Math.max(midrib, lateral * 0.75);
        var cell = fbmPeriodic(u, v, 16, 16, 2, 1103);

        var r = 42 + vein * 48 + cell * 22;
        var g = 104 + vein * 58 + cell * 32;
        var b = 52 + vein * 26 + cell * 16;

        var idx = (y * w + x) * 4;
        dM[idx] = clampByte(r);
        dM[idx + 1] = clampByte(g);
        dM[idx + 2] = clampByte(b);
        dM[idx + 3] = 255;

        writeGray(t.imB, idx, 95 + vein * 130 + cell * 25);
        writeGray(t.imR, idx, 85 + (1.0 - vein) * 55);
      }
    }
    return commitTriplet(t, 1, 1);
  }

  // Auxiliary: Sky Dome Gradient + Distant Hills Texture (1024x512)
  function createSkyGradientTexture(w, h) {
    w = w || 1024; h = h || 512;
    var canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    var ctx = canvas.getContext('2d');
    var grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.00, '#2B4C7E');
    grad.addColorStop(0.34, '#5682B1');
    grad.addColorStop(0.56, '#D9A679');
    grad.addColorStop(0.70, '#E8C598');
    grad.addColorStop(1.00, '#6A7B76');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Soft distant mountain ridge silhouettes (no text/symbols)
    ctx.fillStyle = 'rgba(68, 86, 108, 0.52)';
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (var x = 0; x <= w; x += 16) {
      var u = x / w;
      var hill = h * 0.64 - Math.sin(u * Math.PI * 4.0) * 28 - Math.cos(u * Math.PI * 10.0) * 14;
      ctx.lineTo(x, hill);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    var tex = new THREE.CanvasTexture(canvas);
    if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    tex.needsUpdate = true;
    return tex;
  }

  // Auxiliary: Soft Radial Contact Shadow (AO) Texture (512x512)
  function createContactAOTextures(w, h) {
    w = w || 512; h = h || 512;
    var cMap = document.createElement('canvas');
    var cAlpha = document.createElement('canvas');
    cMap.width = cAlpha.width = w;
    cMap.height = cAlpha.height = h;

    var ctxM = cMap.getContext('2d');
    ctxM.fillStyle = '#18110B';
    ctxM.fillRect(0, 0, w, h);

    var ctxA = cAlpha.getContext('2d');
    var g = ctxA.createRadialGradient(w * 0.5, h * 0.5, w * 0.04, w * 0.5, h * 0.5, w * 0.49);
    g.addColorStop(0.0, 'rgba(255,255,255,0.88)');
    g.addColorStop(0.45, 'rgba(180,180,180,0.48)');
    g.addColorStop(0.80, 'rgba(65,65,65,0.14)');
    g.addColorStop(1.0, 'rgba(0,0,0,0.0)');
    ctxA.fillStyle = '#000000';
    ctxA.fillRect(0, 0, w, h);
    ctxA.fillStyle = g;
    ctxA.fillRect(0, 0, w, h);

    var mapTex = new THREE.CanvasTexture(cMap);
    if (THREE.sRGBEncoding) mapTex.encoding = THREE.sRGBEncoding;
    var alphaTex = new THREE.CanvasTexture(cAlpha);
    return { map: mapTex, alphaMap: alphaTex };
  }

  // Auxiliary: Luminous Ring / Sparkle Glow Texture (512x512)
  function createFeedbackGlowTextures(w, h, hexColor) {
    w = w || 512; h = h || 512;
    var rgb = hexToRgb(hexColor !== undefined ? hexColor : 0xFFCF5C);
    var cMap = document.createElement('canvas');
    var cAlpha = document.createElement('canvas');
    cMap.width = cAlpha.width = w;
    cMap.height = cAlpha.height = h;

    var ctxM = cMap.getContext('2d');
    var gm = ctxM.createRadialGradient(w * 0.5, h * 0.5, w * 0.08, w * 0.5, h * 0.5, w * 0.48);
    gm.addColorStop(0.0, 'rgb(255,250,230)');
    gm.addColorStop(0.45, 'rgb(' + rgb.r + ',' + rgb.g + ',' + rgb.b + ')');
    gm.addColorStop(1.0, 'rgb(' + (rgb.r >> 1) + ',' + (rgb.g >> 1) + ',' + (rgb.b >> 1) + ')');
    ctxM.fillStyle = gm;
    ctxM.fillRect(0, 0, w, h);

    var ctxA = cAlpha.getContext('2d');
    ctxA.fillStyle = '#000000';
    ctxA.fillRect(0, 0, w, h);
    var ga = ctxA.createRadialGradient(w * 0.5, h * 0.5, w * 0.14, w * 0.5, h * 0.5, w * 0.48);
    ga.addColorStop(0.0, 'rgba(255,255,255,0.28)');
    ga.addColorStop(0.58, 'rgba(255,255,255,0.95)');
    ga.addColorStop(0.82, 'rgba(180,180,180,0.42)');
    ga.addColorStop(1.0, 'rgba(0,0,0,0.0)');
    ctxA.fillStyle = ga;
    ctxA.fillRect(0, 0, w, h);

    var mapTex = new THREE.CanvasTexture(cMap);
    if (THREE.sRGBEncoding) mapTex.encoding = THREE.sRGBEncoding;
    var alphaTex = new THREE.CanvasTexture(cAlpha);
    return { map: mapTex, alphaMap: alphaTex, emissiveMap: mapTex };
  }

  root.ProceduralTextures = {
    createOakFloorTextures: createOakFloorTextures,
    createWalnutWoodTextures: createWalnutWoodTextures,
    createBrickWallTextures: createBrickWallTextures,
    createFleeceFabricTextures: createFleeceFabricTextures,
    createRibKnitTextures: createRibKnitTextures,
    createBraidedCordTextures: createBraidedCordTextures,
    createBrushedMetalTextures: createBrushedMetalTextures,
    createCeramicTextures: createCeramicTextures,
    createBotanicalLeafTextures: createBotanicalLeafTextures,
    createSkyGradientTexture: createSkyGradientTexture,
    createContactAOTextures: createContactAOTextures,
    createFeedbackGlowTextures: createFeedbackGlowTextures
  };
})(typeof window !== 'undefined' ? window : globalThis);
