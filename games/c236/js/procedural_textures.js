/**
 * js/procedural_textures.js
 * 実行時生成プロシージャルPBRテクスチャ群（全9素材関数＋接触AO影＋合成環境マップ）
 *
 * 【3D品質仕様 準拠】
 * - 地面（庭園芝・苔土）: 1024×1024 (map / bumpMap / roughnessMap)
 * - 木目（欅・ウォールナット無垢材）: 1024×1024 (map / bumpMap / roughnessMap)
 * - 石・レンガ（砂岩切石積みの反発壁・台座）: 512×512 (map / bumpMap / roughnessMap)
 * - 布・編みかご（ラタン＋染め麻編み目・色別）: 512×512 (map / bumpMap / roughnessMap)
 * - しなる棒（積層竹繊維＋天然ゴムグリップ芯）: 512×512 (map / bumpMap / roughnessMap)
 * - 金属（槌目アンティーク真鍮）: 512×512 (map / bumpMap / roughnessMap)
 * - 漆塗り木球・琥珀共鳴珠（ろくろ木目＋艶漆・色別）: 512×512 (map / bumpMap / roughnessMap)
 * - 水面（庭園小川のコースティクス波紋）: 512×512 (map / bumpMap / roughnessMap)
 * - 手袋布（両手パーツの厚手綾織り綿布）: 512×512 (map / bumpMap / roughnessMap)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ProceduralTextures = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function clampByte(v) {
    return v < 0 ? 0 : (v > 255 ? 255 : (v | 0));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(t) {
    return t * t * (3 - 2 * t);
  }

  // 高速32bit整数ハッシュによる周期2Dノイズ（シームレスタイリング対応）
  function hash2D(ix, iy, period, seed) {
    var mask = (period & (period - 1)) === 0 ? (period - 1) : -1;
    var x = mask >= 0 ? (ix & mask) : (((ix % period) + period) % period);
    var y = mask >= 0 ? (iy & mask) : (((iy % period) + period) % period);
    var h = Math.imul(x + 374761393, 668265263) ^ Math.imul(y + 1274126177, 2246822519) ^ Math.imul(seed || 1, 3266489917);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function valueNoise2D(u, v, freq, seed) {
    var x = u * freq;
    var y = v * freq;
    var ix = Math.floor(x);
    var iy = Math.floor(y);
    var fx = smoothstep(x - ix);
    var fy = smoothstep(y - iy);
    var n00 = hash2D(ix, iy, freq, seed);
    var n10 = hash2D(ix + 1, iy, freq, seed);
    var n01 = hash2D(ix, iy + 1, freq, seed);
    var n11 = hash2D(ix + 1, iy + 1, freq, seed);
    return lerp(lerp(n00, n10, fx), lerp(n01, n11, fx), fy);
  }

  function fbm2D(u, v, baseFreq, octaves, seed) {
    var sum = 0.0;
    var amp = 0.5;
    var norm = 0.0;
    var freq = baseFreq;
    for (var o = 0; o < octaves; o++) {
      sum += amp * valueNoise2D(u, v, freq, seed + o * 97);
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return sum / norm;
  }

  function makeCanvasSet(THREE, size, repeatX, repeatY, pixelFn) {
    var cAlbedo = document.createElement('canvas');
    var cBump = document.createElement('canvas');
    var cRough = document.createElement('canvas');
    cAlbedo.width = cBump.width = cRough.width = size;
    cAlbedo.height = cBump.height = cRough.height = size;

    var ctxA = cAlbedo.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var ctxR = cRough.getContext('2d');

    var imgA = ctxA.createImageData(size, size);
    var imgB = ctxB.createImageData(size, size);
    var imgR = ctxR.createImageData(size, size);
    var dA = imgA.data;
    var dB = imgB.data;
    var dR = imgR.data;

    var out = { r: 0, g: 0, b: 0, bump: 128, rough: 128 };
    var inv = 1.0 / size;
    for (var y = 0; y < size; y++) {
      var v = y * inv;
      var rowOffset = y * size * 4;
      for (var x = 0; x < size; x++) {
        var u = x * inv;
        pixelFn(u, v, out);
        var idx = rowOffset + x * 4;
        dA[idx] = clampByte(out.r);
        dA[idx + 1] = clampByte(out.g);
        dA[idx + 2] = clampByte(out.b);
        dA[idx + 3] = 255;

        var bVal = clampByte(out.bump);
        dB[idx] = dB[idx + 1] = dB[idx + 2] = bVal;
        dB[idx + 3] = 255;

        var rVal = clampByte(out.rough);
        dR[idx] = dR[idx + 1] = dR[idx + 2] = rVal;
        dR[idx + 3] = 255;
      }
    }

    ctxA.putImageData(imgA, 0, 0);
    ctxB.putImageData(imgB, 0, 0);
    ctxR.putImageData(imgR, 0, 0);

    function wrapTex(canvas, isSRGB) {
      var tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeatX || 1, repeatY || 1);
      tex.anisotropy = 4;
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

    return {
      map: wrapTex(cAlbedo, true),
      bumpMap: wrapTex(cBump, false),
      roughnessMap: wrapTex(cRough, false)
    };
  }

  // 1. 地面テクスチャ（草・苔・黒土庭園地面 1024×1024）
  function createMeadowGroundTextures(THREE) {
    return makeCanvasSet(THREE, 1024, 7, 7, function (u, v, out) {
      var macro = fbm2D(u, v, 8, 4, 11);
      var blades = valueNoise2D(u, v, 64, 37);
      var clover = valueNoise2D(u, v, 32, 73);
      var soilMix = Math.max(0, Math.min(1, (0.38 - macro) * 3.2));

      var grassR = lerp(34, 82, macro * 0.65 + blades * 0.35);
      var grassG = lerp(74, 138, macro * 0.60 + blades * 0.40);
      var grassB = lerp(28, 52, clover);

      var soilR = lerp(64, 92, blades);
      var soilG = lerp(46, 66, blades);
      var soilB = lerp(29, 42, blades);

      out.r = lerp(grassR, soilR, soilMix);
      out.g = lerp(grassG, soilG, soilMix);
      out.b = lerp(grassB, soilB, soilMix);
      out.bump = lerp(110 + blades * 125, 70 + clover * 65, soilMix);
      out.rough = lerp(195 + (1 - blades) * 45, 225, soilMix);
    });
  }

  // 2. 木目テクスチャ（欅・ウォールナット無垢材 1024×1024）
  function createHardwoodTableTextures(THREE) {
    return makeCanvasSet(THREE, 1024, 2, 2, function (u, v, out) {
      var warp = fbm2D(u, v, 4, 4, 101) * 0.22;
      var ringCoord = (v * 11.0 + warp * 8.5 + Math.sin(u * Math.PI * 2) * 0.45);
      var ring = 0.5 + 0.5 * Math.sin(ringCoord * Math.PI * 2);
      ring = Math.pow(ring, 0.65);
      var pores = valueNoise2D(u * 3.0, v * 0.35, 128, 211);
      var streak = fbm2D(u * 2.0, v * 0.5, 16, 3, 307);

      var tone = ring * 0.68 + streak * 0.22 + pores * 0.10;
      out.r = lerp(66, 146, tone);
      out.g = lerp(37, 88, tone);
      out.b = lerp(19, 47, tone);
      out.bump = 115 + ring * 65 - (pores < 0.18 ? 48 : 0);
      out.rough = lerp(78, 138, 1.0 - ring * 0.7 + (pores < 0.18 ? 0.3 : 0));
    });
  }

  // 3. 石・レンガテクスチャ（砂岩切石積み反発リム・台座 512×512）
  function createSandstoneMasonryTextures(THREE) {
    return makeCanvasSet(THREE, 512, 4, 1, function (u, v, out) {
      var rows = 4.0;
      var rowIdx = Math.floor(v * rows);
      var rowFrac = (v * rows) - rowIdx;
      var cols = 4.0;
      var shiftedU = u + (rowIdx % 2) * 0.125;
      var colIdx = Math.floor(shiftedU * cols);
      var colFrac = (shiftedU * cols) - colIdx;

      var mortarH = (rowFrac < 0.07 || rowFrac > 0.93);
      var mortarV = (colFrac < 0.045 || colFrac > 0.955);
      var grain = fbm2D(u, v, 32, 3, 409);
      var blockTint = hash2D(colIdx, rowIdx, 16, 503);

      if (mortarH || mortarV) {
        out.r = 72 + grain * 24;
        out.g = 64 + grain * 22;
        out.b = 54 + grain * 18;
        out.bump = 42 + grain * 30;
        out.rough = 232;
      } else {
        var edgeBevel = Math.min(
          Math.min(rowFrac - 0.07, 0.93 - rowFrac) * 10.0,
          Math.min(colFrac - 0.045, 0.955 - colFrac) * 10.0,
          1.0
        );
        var base = 0.35 + grain * 0.45 + blockTint * 0.20;
        out.r = lerp(112, 176, base) * (0.85 + 0.15 * edgeBevel);
        out.g = lerp(98, 156, base) * (0.85 + 0.15 * edgeBevel);
        out.b = lerp(80, 128, base) * (0.85 + 0.15 * edgeBevel);
        out.bump = 95 + edgeBevel * 95 + grain * 45;
        out.rough = 175 + (1.0 - grain) * 55;
      }
    });
  }

  // 4. 布・編みかごテクスチャ（ラタン＆染め麻クロス編み目 512×512）
  function createWovenRattanTextures(THREE, baseRGB) {
    return makeCanvasSet(THREE, 512, 3, 2, function (u, v, out) {
      var cells = 24.0;
      var cu = u * cells;
      var cv = v * cells;
      var iu = Math.floor(cu);
      var iv = Math.floor(cv);
      var fu = cu - iu;
      var fv = cv - iv;

      var warpOver = ((iu + iv) % 2) === 0;
      var profileH = Math.sin(fu * Math.PI);
      var profileV = Math.sin(fv * Math.PI);
      var ridge = warpOver ? (profileH * 0.78 + profileV * 0.22) : (profileV * 0.78 + profileH * 0.22);
      var fiber = valueNoise2D(warpOver ? u * 0.5 : u * 3.0, warpOver ? v * 3.0 : v * 0.5, 64, 613);

      var shade = 0.36 + ridge * 0.54 + fiber * 0.14;
      out.r = baseRGB[0] * shade;
      out.g = baseRGB[1] * shade;
      out.b = baseRGB[2] * shade;
      out.bump = 55 + ridge * 175 + fiber * 20;
      out.rough = 155 + (1.0 - ridge) * 75;
    });
  }

  // 5. しなる棒テクスチャ（積層竹繊維＋中央天然ゴムグリップ 512×512）
  function createBambooRubberRodTextures(THREE) {
    return makeCanvasSet(THREE, 512, 1, 1, function (u, v, out) {
      // u: 長手方向 [0..1], v: 円周方向 [0..1]
      var centerGrip = Math.abs(u - 0.5) < 0.16;
      var fibers = valueNoise2D(u * 0.25, v * 3.5, 96, 701);
      var nodeRing = Math.abs(u - 0.24) < 0.012 || Math.abs(u - 0.76) < 0.012;

      if (centerGrip) {
        // 中央の弾性天然ゴム・ダイヤローレット帯（珊瑚琥珀色）
        var knurl = 0.5 + 0.5 * Math.sin((u + v) * Math.PI * 44) * Math.sin((u - v) * Math.PI * 44);
        out.r = lerp(168, 224, knurl);
        out.g = lerp(84, 126, knurl);
        out.b = lerp(38, 62, knurl);
        out.bump = 95 + knurl * 120;
        out.rough = 135 + (1 - knurl) * 60;
      } else if (nodeRing) {
        out.r = 105;
        out.g = 72;
        out.b = 36;
        out.bump = 215;
        out.rough = 130;
      } else {
        var tone = 0.45 + fibers * 0.45 + 0.10 * Math.sin(u * Math.PI);
        out.r = lerp(152, 226, tone);
        out.g = lerp(114, 178, tone);
        out.b = lerp(56, 102, tone);
        out.bump = 115 + fibers * 75;
        out.rough = 85 + (1 - fibers) * 55;
      }
    });
  }

  // 6. 金属テクスチャ（槌目アンティーク真鍮 512×512）
  function createHammeredBrassTextures(THREE) {
    return makeCanvasSet(THREE, 512, 2, 2, function (u, v, out) {
      var dimple1 = valueNoise2D(u, v, 16, 809);
      var dimple2 = valueNoise2D(u + 0.17, v + 0.31, 32, 821);
      var brush = valueNoise2D(u * 4.0, v * 0.4, 128, 839);
      var facet = Math.abs(dimple1 - 0.5) * 1.4 + dimple2 * 0.35;
      var patina = Math.max(0, 0.42 - facet) * 1.8;

      var sheen = clamp01(0.42 + facet * 0.45 + brush * 0.18 - patina * 0.35);
      out.r = lerp(118, 232, sheen);
      out.g = lerp(86, 186, sheen);
      out.b = lerp(32, 82, sheen);
      out.bump = 90 + facet * 115 + brush * 25;
      out.rough = lerp(42, 128, patina + (1 - brush) * 0.25);
    });
  }

  // 7. 漆塗り木球・琥珀珠テクスチャ（ろくろ木目＋深艶漆 512×512）
  function createUrushiLacquerTextures(THREE, baseRGB, isAmberGem) {
    return makeCanvasSet(THREE, 512, 1, 1, function (u, v, out) {
      var latheGrain = 0.5 + 0.5 * Math.sin((v * 9.0 + fbm2D(u, v, 8, 3, 907) * 1.6) * Math.PI * 2);
      var micro = valueNoise2D(u, v, 64, 919);
      var depth = isAmberGem
        ? (0.62 + latheGrain * 0.22 + micro * 0.22)
        : (0.72 + latheGrain * 0.20 + micro * 0.10);

      out.r = baseRGB[0] * depth;
      out.g = baseRGB[1] * depth;
      out.b = baseRGB[2] * depth;
      out.bump = 120 + latheGrain * 26 + micro * 12;
      out.rough = isAmberGem ? (18 + (1 - micro) * 24) : (26 + (1 - latheGrain) * 34);
    });
  }

  // 8. 水面テクスチャ（庭園小川の波紋・コースティクス 512×512）
  function createGardenWaterTextures(THREE) {
    return makeCanvasSet(THREE, 512, 4, 2, function (u, v, out) {
      var w1 = Math.sin((u * 6.0 + fbm2D(u, v, 8, 3, 953) * 1.8) * Math.PI * 2);
      var w2 = Math.cos((v * 8.0 + fbm2D(u + 0.4, v, 8, 3, 967) * 1.6) * Math.PI * 2);
      var caustic = Math.pow(0.5 + 0.25 * (w1 + w2), 2.2);

      out.r = lerp(22, 108, caustic);
      out.g = lerp(94, 192, caustic);
      out.b = lerp(106, 204, caustic);
      out.bump = 80 + caustic * 165;
      out.rough = lerp(16, 52, 1.0 - caustic);
    });
  }

  // 9. 手袋布テクスチャ（両手パーツの厚手綾織りクラフト綿布 512×512）
  function createWovenGloveFabricTextures(THREE) {
    return makeCanvasSet(THREE, 512, 3, 3, function (u, v, out) {
      var twill = 0.5 + 0.5 * Math.sin((u * 48 + v * 24) * Math.PI * 2);
      var cross = 0.5 + 0.5 * Math.cos((u * 24 - v * 48) * Math.PI * 2);
      var nap = fbm2D(u, v, 16, 3, 991);
      var weave = twill * 0.45 + cross * 0.35 + nap * 0.20;

      out.r = lerp(176, 232, weave);
      out.g = lerp(154, 210, weave);
      out.b = lerp(124, 176, weave);
      out.bump = 90 + weave * 110;
      out.rough = 195 + (1 - weave) * 45;
    });
  }

  // 接地部の接触影（AO相当の乗算・ソフト暗がりテクスチャ 256×256）
  function createContactAOTexture(THREE) {
    var size = 256;
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    var ctx = canvas.getContext('2d');
    var grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.06, size / 2, size / 2, size * 0.49);
    grad.addColorStop(0.0, 'rgba(18, 12, 6, 0.72)');
    grad.addColorStop(0.45, 'rgba(22, 15, 8, 0.42)');
    grad.addColorStop(0.78, 'rgba(26, 18, 10, 0.14)');
    grad.addColorStop(1.0, 'rgba(26, 18, 10, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    var tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }

  // 合成環境反射マップ（金属・漆ボール・水面の立体反射用 PMREM）
  function createStudioGardenEnvMap(THREE, renderer) {
    if (!THREE.PMREMGenerator) return null;
    try {
      var pmrem = new THREE.PMREMGenerator(renderer);
      if (pmrem.compileCubemapShader) pmrem.compileCubemapShader();
      var envScene = new THREE.Scene();

      var domeGeo = new THREE.SphereGeometry(20, 24, 16);
      var pos = domeGeo.attributes.position;
      var colors = [];
      for (var i = 0; i < pos.count; i++) {
        var ny = pos.getY(i) / 20;
        if (ny >= 0) {
          var t = Math.pow(ny, 0.65);
          colors.push(lerp(0.92, 0.16, t), lerp(0.88, 0.44, t), lerp(0.78, 0.78, t));
        } else {
          var tb = Math.min(1, -ny * 1.5);
          colors.push(lerp(0.45, 0.18, tb), lerp(0.38, 0.24, tb), lerp(0.25, 0.14, tb));
        }
      }
      domeGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      var domeMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide });
      envScene.add(new THREE.Mesh(domeGeo, domeMat));

      // 太陽方向の明るい反射ハイライトパネル
      var sunCard = new THREE.Mesh(
        new THREE.SphereGeometry(2.4, 12, 10),
        new THREE.MeshBasicMaterial({ color: 0xfff3d1 })
      );
      sunCard.position.set(8, 12, 6);
      envScene.add(sunCard);

      var rt = pmrem.fromScene(envScene, 0.03);
      pmrem.dispose();
      domeGeo.dispose();
      domeMat.dispose();
      return rt.texture;
    } catch (e) {
      return null;
    }
  }

  function clamp01(v) {
    return v < 0 ? 0 : (v > 1 ? 1 : v);
  }

  return {
    createMeadowGroundTextures: createMeadowGroundTextures,
    createHardwoodTableTextures: createHardwoodTableTextures,
    createSandstoneMasonryTextures: createSandstoneMasonryTextures,
    createWovenRattanTextures: createWovenRattanTextures,
    createBambooRubberRodTextures: createBambooRubberRodTextures,
    createHammeredBrassTextures: createHammeredBrassTextures,
    createUrushiLacquerTextures: createUrushiLacquerTextures,
    createGardenWaterTextures: createGardenWaterTextures,
    createWovenGloveFabricTextures: createWovenGloveFabricTextures,
    createContactAOTexture: createContactAOTexture,
    createStudioGardenEnvMap: createStudioGardenEnvMap
  };
});
