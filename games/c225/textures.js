/**
 * textures.js
 * 実行時プロシージャルPBRテクスチャ生成・3×3 Sobel接空間法線マップ・Box投影UV正規化・
 * 素材別マテリアル一元管理ライブラリ（Three.js r128 完全互換・高速LUT生成 <350ms）。
 *
 * - 3×3 Sobel フィルタによるリニア色空間接空間 normalMap 生成（bumpMap 廃止）
 * - ExtrudeGeometry / 建築木工部材のUV歪みを解消する applyBoxProjectedUV
 * - 水面2層法線マップ＋水紋白泡マスク（水色Voronoi網目カラー廃止）
 * - 川底玉石（1024×1024）・岸辺湿土苔芝（1024×1024）・縦棒専用摺り漆U字溝木目（512×1024）
 * - 古材ウォルナット・焼杉背板・濡れ苔自然石・専用樹皮＆専用葉叢・漆・鎚目金属・織布・乗算Contact AO
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.AmidaTextures = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function hash2i(ix, iy, seed) {
    var h =
      Math.imul(ix | 0, 374761393) ^
      Math.imul(iy | 0, 668265263) ^
      Math.imul(seed | 0, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }

  function smoothstep(t) {
    return t * t * (3 - 2 * t);
  }

  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function clampByte(v) {
    var n = (v + 0.5) | 0;
    return n < 0 ? 0 : n > 255 ? 255 : n;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  // 事前インデックス展開によるゼロ中間割当・シームレス周期2Dノイズ加算
  function accumPeriodicNoise(target, weight, width, height, periodX, periodY, seed) {
    var px = Math.max(1, periodX | 0);
    var py = Math.max(1, periodY | 0);
    var grid = new Float32Array(px * py);
    for (var gy = 0; gy < py; gy++) {
      var gRow = gy * px;
      for (var gx = 0; gx < px; gx++) {
        grid[gRow + gx] = hash2i(gx, gy, seed);
      }
    }

    var x0Arr = new Int32Array(width);
    var x1Arr = new Int32Array(width);
    var fxArr = new Float32Array(width);
    var invW = px / width;
    for (var x = 0; x < width; x++) {
      var xf = x * invW;
      var ix = xf | 0;
      var x0 = ix % px;
      x0Arr[x] = x0;
      x1Arr[x] = x0 + 1 === px ? 0 : x0 + 1;
      var tx = xf - ix;
      fxArr[x] = tx * tx * (3 - 2 * tx);
    }

    var invH = py / height;
    for (var y = 0; y < height; y++) {
      var yf = y * invH;
      var iy = yf | 0;
      var y0 = iy % py;
      var y1 = y0 + 1 === py ? 0 : y0 + 1;
      var ty = yf - iy;
      var fy = ty * ty * (3 - 2 * ty);
      var row0 = y0 * px;
      var row1 = y1 * px;
      var rowOut = y * width;

      for (var xi = 0; xi < width; xi++) {
        var i0 = x0Arr[xi];
        var i1 = x1Arr[xi];
        var fx = fxArr[xi];
        var n00 = grid[row0 + i0];
        var n10 = grid[row0 + i1];
        var n01 = grid[row1 + i0];
        var n11 = grid[row1 + i1];
        var nx0 = n00 + (n10 - n00) * fx;
        var nx1 = n01 + (n11 - n01) * fx;
        target[rowOut + xi] += (nx0 + (nx1 - nx0) * fy) * weight;
      }
    }
  }

  function bakePeriodicNoise(width, height, periodX, periodY, seed) {
    var out = new Float32Array(width * height);
    accumPeriodicNoise(out, 1.0, width, height, periodX, periodY, seed);
    return out;
  }

  function bakePeriodicFbm(width, height, basePeriodX, basePeriodY, octaves, seed) {
    var out = new Float32Array(width * height);
    var amp = 0.5;
    var norm = 0;
    for (var o = 0; o < octaves; o++) {
      norm += amp;
      amp *= 0.5;
    }
    amp = 0.5 / (norm || 1);
    var px = basePeriodX;
    var py = basePeriodY;
    for (var k = 0; k < octaves; k++) {
      accumPeriodicNoise(out, amp, width, height, px, py, seed + k * 97);
      amp *= 0.5;
      px *= 2;
      py *= 2;
    }
    return out;
  }

  // 高速シームレス Voronoi バッファ生成（大解像度時は256グリッド計算＋バイリニア補間で滑らかかつ16倍高速）
  function bakePeriodicVoronoi(width, height, cellsX, cellsY, seed, jitter) {
    var cxN = Math.max(2, cellsX | 0);
    var cyN = Math.max(2, cellsY | 0);
    var jit = typeof jitter === 'number' ? jitter : 0.68;
    var pad = (1 - jit) * 0.5;

    var featX = new Float32Array(cxN * cyN);
    var featY = new Float32Array(cxN * cyN);
    var featId = new Float32Array(cxN * cyN);
    var featId2 = new Float32Array(cxN * cyN);

    for (var cy = 0; cy < cyN; cy++) {
      for (var cx = 0; cx < cxN; cx++) {
        var idx = cy * cxN + cx;
        featX[idx] = pad + jit * hash2i(cx, cy, seed);
        featY[idx] = pad + jit * hash2i(cx, cy, seed + 311);
        featId[idx] = hash2i(cx, cy, seed + 733);
        featId2[idx] = hash2i(cx, cy, seed + 1187);
      }
    }

    var simW = Math.min(256, width);
    var simH = Math.min(256, height);
    var simTotal = simW * simH;
    var sD1 = new Float32Array(simTotal);
    var sEdge = new Float32Array(simTotal);
    var sId = new Float32Array(simTotal);
    var sId2 = new Float32Array(simTotal);

    var wrapX = new Int32Array(cxN + 2);
    for (var wxI = -1; wxI <= cxN; wxI++) {
      wrapX[wxI + 1] = ((wxI % cxN) + cxN) % cxN;
    }
    var wrapY = new Int32Array(cyN + 2);
    for (var wyI = -1; wyI <= cyN; wyI++) {
      wrapY[wyI + 1] = ((wyI % cyN) + cyN) % cyN;
    }

    var invSW = cxN / simW;
    var invSH = cyN / simH;

    for (var y = 0; y < simH; y++) {
      var gy = y * invSH;
      var iy = gy | 0;
      var rowOff = y * simW;

      for (var x = 0; x < simW; x++) {
        var gx = x * invSW;
        var ix = gx | 0;
        var min1Sq = 999;
        var min2Sq = 999;
        var bestId = 0;
        var bestId2 = 0;

        for (var dy = -1; dy <= 1; dy++) {
          var ny = iy + dy;
          var wyBase = wrapY[ny + 1] * cxN;
          for (var dx = -1; dx <= 1; dx++) {
            var nx = ix + dx;
            var cIdx = wyBase + wrapX[nx + 1];
            var ddx = gx - (nx + featX[cIdx]);
            var ddy = gy - (ny + featY[cIdx]);
            var dSq = ddx * ddx + ddy * ddy;
            if (dSq < min1Sq) {
              min2Sq = min1Sq;
              min1Sq = dSq;
              bestId = featId[cIdx];
              bestId2 = featId2[cIdx];
            } else if (dSq < min2Sq) {
              min2Sq = dSq;
            }
          }
        }

        var d1 = Math.sqrt(min1Sq);
        var p = rowOff + x;
        sD1[p] = d1;
        sEdge[p] = Math.sqrt(min2Sq) - d1;
        sId[p] = bestId;
        sId2[p] = bestId2;
      }
    }

    if (simW === width && simH === height) {
      return { d1: sD1, edge: sEdge, id: sId, id2: sId2 };
    }

    // 距離場はバイリニア補間、セルIDは最近傍でシームレス拡大
    var total = width * height;
    var d1Arr = new Float32Array(total);
    var edgeArr = new Float32Array(total);
    var idArr = new Float32Array(total);
    var id2Arr = new Float32Array(total);

    var u0A = new Int32Array(width);
    var u1A = new Int32Array(width);
    var unA = new Int32Array(width);
    var fuA = new Float32Array(width);
    var scaleX = simW / width;
    for (var ux = 0; ux < width; ux++) {
      var sx = ux * scaleX;
      var i0 = sx | 0;
      var fx = sx - i0;
      u0A[ux] = i0;
      u1A[ux] = i0 + 1 === simW ? 0 : i0 + 1;
      unA[ux] = fx < 0.5 ? i0 : u1A[ux];
      fuA[ux] = fx;
    }

    var scaleY = simH / height;
    for (var uy = 0; uy < height; uy++) {
      var sy = uy * scaleY;
      var j0 = sy | 0;
      var fy = sy - j0;
      var j1 = j0 + 1 === simH ? 0 : j0 + 1;
      var jn = fy < 0.5 ? j0 : j1;
      var r0 = j0 * simW;
      var r1 = j1 * simW;
      var rn = jn * simW;
      var rDst = uy * width;

      for (var uxi = 0; uxi < width; uxi++) {
        var c0 = u0A[uxi];
        var c1 = u1A[uxi];
        var cn = unA[uxi];
        var fu = fuA[uxi];
        var dst = rDst + uxi;

        var a00 = sD1[r0 + c0];
        var a10 = sD1[r0 + c1];
        var a01 = sD1[r1 + c0];
        var a11 = sD1[r1 + c1];
        d1Arr[dst] = a00 + (a10 - a00) * fu + (a01 - a00 + (a00 - a10 - a01 + a11) * fu) * fy;

        var e00 = sEdge[r0 + c0];
        var e10 = sEdge[r0 + c1];
        var e01 = sEdge[r1 + c0];
        var e11 = sEdge[r1 + c1];
        edgeArr[dst] = e00 + (e10 - e00) * fu + (e01 - e00 + (e00 - e10 - e01 + e11) * fu) * fy;

        idArr[dst] = sId[rn + cn];
        id2Arr[dst] = sId2[rn + cn];
      }
    }

    return { d1: d1Arr, edge: edgeArr, id: idArr, id2: id2Arr };
  }

  function makeCanvasPair(sizeW, sizeH) {
    var c = document.createElement('canvas');
    c.width = sizeW;
    c.height = sizeH;
    var ctx = c.getContext('2d');
    var img = ctx.createImageData(sizeW, sizeH);
    return { canvas: c, ctx: ctx, img: img, data: img.data };
  }

  function finalizeTexture(THREE, canvasObj, isColor, repeatX, repeatY, clampEdge) {
    canvasObj.ctx.putImageData(canvasObj.img, 0, 0);
    var tex = new THREE.CanvasTexture(canvasObj.canvas);
    tex.wrapS = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.wrapT = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.repeat.set(repeatX || 1, repeatY || 1);
    if (isColor && 'sRGBEncoding' in THREE) {
      tex.encoding = THREE.sRGBEncoding;
    }
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 4-1-1. ハイト配列から周期境界付き 3×3 Sobel フィルタで接空間 normalMap を生成する共通関数
   */
  function heightBufferToNormalTexture(THREE, heightFloat32, width, height, strength, repeatX, repeatY) {
    var normBuf = makeCanvasPair(width, height);
    var data = normBuf.data;
    var s = typeof strength === 'number' ? strength : 2.6;

    for (var y = 0; y < height; y++) {
      var ym = y === 0 ? height - 1 : y - 1;
      var yp = y === height - 1 ? 0 : y + 1;
      var rTop = ym * width;
      var rMid = y * width;
      var rBot = yp * width;

      for (var x = 0; x < width; x++) {
        var xm = x === 0 ? width - 1 : x - 1;
        var xp = x === width - 1 ? 0 : x + 1;

        var tl = heightFloat32[rTop + xm];
        var tc = heightFloat32[rTop + x];
        var tr = heightFloat32[rTop + xp];
        var ml = heightFloat32[rMid + xm];
        var mr = heightFloat32[rMid + xp];
        var bl = heightFloat32[rBot + xm];
        var bc = heightFloat32[rBot + x];
        var br = heightFloat32[rBot + xp];

        var dx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) * s;
        var dy = (bl + 2 * bc + br - (tl + 2 * tc + tr)) * s;

        var invLen = 127.5 / Math.sqrt(dx * dx + dy * dy + 1.0);
        var idx = (rMid + x) << 2;
        data[idx] = clampByte(127.5 - dx * invLen);
        data[idx + 1] = clampByte(127.5 - dy * invLen);
        data[idx + 2] = clampByte(127.5 + invLen);
        data[idx + 3] = 255;
      }
    }

    return finalizeTexture(THREE, normBuf, false, repeatX || 1, repeatY || 1, false);
  }

  /**
   * 4-1-2. ExtrudeGeometry 等のUV歪みを直す Box投影UV正規化ヘルパー
   */
  function applyBoxProjectedUV(geometry, scaleU, scaleV, primaryAxis) {
    if (!geometry || !geometry.attributes || !geometry.attributes.position) {
      return geometry;
    }
    var sU = typeof scaleU === 'number' ? scaleU : 1.0;
    var sV = typeof scaleV === 'number' ? scaleV : sU;
    var axis = primaryAxis === 'x' ? 'x' : 'z';

    if (geometry.index !== null) {
      var nonIdx = geometry.toNonIndexed();
      geometry.setIndex(null);
      geometry.setAttribute('position', nonIdx.attributes.position);
      if (nonIdx.attributes.normal) {
        geometry.setAttribute('normal', nonIdx.attributes.normal);
      }
    }

    geometry.computeVertexNormals();
    var pos = geometry.attributes.position;
    var norm = geometry.attributes.normal;
    var count = pos.count;
    var uvs = new Float32Array(count * 2);

    for (var i = 0; i < count; i += 3) {
      var i1 = Math.min(count - 1, i + 1);
      var i2 = Math.min(count - 1, i + 2);
      var nx = (norm.getX(i) + norm.getX(i1) + norm.getX(i2)) / 3;
      var ny = (norm.getY(i) + norm.getY(i1) + norm.getY(i2)) / 3;
      var nz = (norm.getZ(i) + norm.getZ(i1) + norm.getZ(i2)) / 3;
      var anx = Math.abs(nx);
      var any = Math.abs(ny);
      var anz = Math.abs(nz);

      for (var k = 0; k < 3 && i + k < count; k++) {
        var vi = i + k;
        var px = pos.getX(vi);
        var py = pos.getY(vi);
        var pz = pos.getZ(vi);
        var u = 0;
        var v = 0;

        if (axis === 'z') {
          if (any >= anx && any >= anz) {
            u = px * sU + 0.5;
            v = pz * sV;
          } else if (anx >= anz) {
            u = py * sU + 0.5;
            v = pz * sV;
          } else {
            u = px * sU + 0.5;
            v = py * sU + 0.5;
          }
        } else {
          if (any >= anx && any >= anz) {
            u = pz * sU + 0.5;
            v = px * sV;
          } else if (anz >= anx) {
            u = py * sU + 0.5;
            v = px * sV;
          } else {
            u = pz * sU + 0.5;
            v = py * sU + 0.5;
          }
        }

        uvs[vi * 2] = u;
        uvs[vi * 2 + 1] = v;
      }
    }

    var BufferAttr =
      pos.constructor || (typeof THREE !== 'undefined' ? THREE.BufferAttribute : null);
    if (BufferAttr) {
      geometry.setAttribute('uv', new BufferAttr(uvs, 2));
    }
    return geometry;
  }

  /**
   * 1. 川の水面2層法線マップ＋水紋白泡アルファマスク（512×512）
   */
  function generateRiverWaterNormalSet(THREE, size) {
    var s = size || 512;
    var total = s * s;

    var swellFbm = bakePeriodicFbm(s, s, 4, 2, 3, 907);
    var rippleFbm = bakePeriodicFbm(s, s, 8, 12, 2, 953);
    var waveH = new Float32Array(total);
    var rippleH = new Float32Array(total);
    var roughBuf = makeCanvasPair(s, s);

    var sinU4 = new Float32Array(s);
    var cosU3 = new Float32Array(s);
    var sinU8 = new Float32Array(s);
    var envUArr = new Float32Array(s);
    for (var xi = 0; xi < s; xi++) {
      var uf = xi / s;
      sinU4[xi] = uf * 4 * Math.PI * 2;
      cosU3[xi] = uf * 3 * Math.PI * 2;
      sinU8[xi] = uf * 8 * Math.PI * 2;
      var eu = Math.sin((xi / (s - 1)) * Math.PI);
      envUArr[xi] = eu * Math.sqrt(Math.max(0, eu));
    }

    for (var y = 0; y < s; y++) {
      var vf = y / s;
      var v2 = vf * 2 * Math.PI * 2;
      var v4 = vf * 4 * Math.PI * 2;
      var v12 = vf * 12 * Math.PI * 2;
      var row = y * s;
      for (var x = 0; x < s; x++) {
        var p = row + x;
        var sw = swellFbm[p];
        var rp = rippleFbm[p];
        var w = (sw - 0.5) * 1.1;
        var band1 = Math.sin(sinU4[x] + v2 + w) * 0.5 + 0.5;
        var band2 = Math.cos(cosU3[x] - v4 + rp * 2.2) * 0.5 + 0.5;
        var h = sw * 0.58 + band1 * 0.25 + band2 * 0.17;
        waveH[p] = h;

        var ripA = Math.sin(sinU8[x] + v12 + w * 1.3) * 0.5 + 0.5;
        rippleH[p] = rp * 0.58 + ripA * 0.42;

        var idx = p << 2;
        var rgh = clampByte(18 + (1 - h) * 28);
        roughBuf.data[idx] = roughBuf.data[idx + 1] = roughBuf.data[idx + 2] = rgh;
        roughBuf.data[idx + 3] = 255;
      }
    }

    var foamBuf = makeCanvasPair(s, s);
    var streakNoise = bakePeriodicFbm(s, s, 14, 3, 3, 977);
    var bubbleNoise = bakePeriodicNoise(s, s, 44, 32, 991);
    for (var fy = 0; fy < s; fy++) {
      var ev = Math.sin((fy / (s - 1)) * Math.PI);
      var envV = Math.sqrt(Math.max(0, ev));
      var fRow = fy * s;
      for (var fx = 0; fx < s; fx++) {
        var fp = fRow + fx;
        var filament = clamp01((streakNoise[fp] - 0.36) * 2.3);
        var bubbles = bubbleNoise[fp] > 0.66 ? (bubbleNoise[fp] - 0.66) * 2.6 : 0;
        var mask = clamp01((filament * 0.78 + bubbles * 0.48) * envUArr[fx] * envV);
        var fIdx = fp << 2;
        var lum = clampByte(228 + mask * 27);
        foamBuf.data[fIdx] = clampByte(lum * 0.95);
        foamBuf.data[fIdx + 1] = clampByte(lum * 0.99);
        foamBuf.data[fIdx + 2] = 255;
        foamBuf.data[fIdx + 3] = clampByte(mask * 245);
      }
    }

    return {
      waveNormal: heightBufferToNormalTexture(THREE, waveH, s, s, 2.6, 3, 12),
      rippleNormal: heightBufferToNormalTexture(THREE, rippleH, s, s, 1.9, 5, 18),
      roughnessMap: finalizeTexture(THREE, roughBuf, false, 3, 12, false),
      foamMask: finalizeTexture(THREE, foamBuf, true, 1, 1, true)
    };
  }

  /**
   * 2. 川底玉石テクスチャ（1024×1024）
   */
  function generateRiverbedPebbleTexture(THREE, size) {
    var s = size || 1024;
    var total = s * s;
    var vorBig = bakePeriodicVoronoi(s, s, 14, 14, 1301, 0.72);
    var vorSml = bakePeriodicVoronoi(s, s, 28, 28, 1327, 0.72);
    var sandGrain = bakePeriodicNoise(s, s, 28, 28, 1361);
    var microGrit = bakePeriodicNoise(s, s, 96, 96, 1381);

    var colBuf = makeCanvasPair(s, s);
    var rghBuf = makeCanvasPair(s, s);
    var hArr = new Float32Array(total);

    for (var i = 0; i < total; i++) {
      var idx = i << 2;
      var domeBig = clamp01(vorBig.edge[i] * 3.1) * clamp01(1.0 - vorBig.d1[i] * 0.92);
      var domeSml = clamp01(vorSml.edge[i] * 3.4) * clamp01(1.0 - vorSml.d1[i] * 0.95);
      var useBig = domeBig > 0.16;
      var dome = useBig ? domeBig : domeSml * 0.76;
      var stoneId = useBig ? vorBig.id[i] : vorSml.id[i];
      var stoneHue = useBig ? vorBig.id2[i] : vorSml.id2[i];

      var grit = (microGrit[i] - 0.5) * 0.14 + (sandGrain[i] - 0.5) * 0.16;

      var r, g, b, rough, hgt;
      if (dome > 0.09) {
        var baseR, baseG, baseB;
        if (stoneHue < 0.36) {
          baseR = 40 + stoneId * 52;
          baseG = 35 + stoneId * 44;
          baseB = 29 + stoneId * 34;
        } else if (stoneHue < 0.74) {
          baseR = 48 + stoneId * 48;
          baseG = 60 + stoneId * 54;
          baseB = 66 + stoneId * 56;
        } else {
          baseR = 31 + stoneId * 35;
          baseG = 51 + stoneId * 51;
          baseB = 38 + stoneId * 34;
        }
        var domeSqrt = Math.sqrt(clamp01(dome * 1.45));
        var shade = clamp01(0.24 + 0.76 * domeSqrt + grit * 0.45) * 1.34;
        r = clampByte(baseR * shade);
        g = clampByte(baseG * shade);
        b = clampByte(baseB * shade);
        hgt = clamp01(0.18 + Math.sqrt(dome) * 0.78 + grit * 0.15);
        rough = clampByte(82 + (1 - dome) * 74 + microGrit[i] * 34);
      } else {
        var silt = sandGrain[i] * 0.6 + microGrit[i] * 0.4;
        var creviceLum = 13 + silt * 12;
        r = clampByte(creviceLum * 1.04);
        g = clampByte(creviceLum * 0.98);
        b = clampByte(creviceLum * 0.88);
        hgt = clamp01(0.04 + silt * 0.12);
        rough = clampByte(195 + microGrit[i] * 42);
      }

      colBuf.data[idx] = r;
      colBuf.data[idx + 1] = g;
      colBuf.data[idx + 2] = b;
      colBuf.data[idx + 3] = 255;

      rghBuf.data[idx] = rghBuf.data[idx + 1] = rghBuf.data[idx + 2] = rough;
      rghBuf.data[idx + 3] = 255;
      hArr[i] = hgt;
    }

    return {
      map: finalizeTexture(THREE, colBuf, true, 3, 18, false),
      normalMap: heightBufferToNormalTexture(THREE, hArr, s, s, 3.3, 3, 18),
      roughnessMap: finalizeTexture(THREE, rghBuf, false, 3, 18, false)
    };
  }

  /**
   * 3. 岸辺立体地形専用テクスチャ（1024×1024）
   */
  function generateRiversideTerrainTexture(THREE, size) {
    var s = size || 1024;
    var total = s * s;
    var macroPatch = bakePeriodicFbm(s, s, 4, 4, 3, 211);
    var cloverPatch = bakePeriodicNoise(s, s, 14, 14, 239);
    var grassFiber = bakePeriodicNoise(s, s, 84, 32, 263);
    var fineBlade = bakePeriodicNoise(s, s, 36, 108, 281);

    var colBuf = makeCanvasPair(s, s);
    var rghBuf = makeCanvasPair(s, s);
    var hArr = new Float32Array(total);

    for (var i = 0; i < total; i++) {
      var idx = i << 2;
      var mac = macroPatch[i];
      var clv = cloverPatch[i];
      var blade = grassFiber[i] * 0.55 + fineBlade[i] * 0.45;

      var soilWeight = clamp01((0.36 - mac) * 3.1);
      var sunGrass = clamp01((mac - 0.34) * 1.65 + (clv - 0.5) * 0.45);
      var isGritStone = soilWeight > 0.34 && fineBlade[i] > 0.88 && grassFiber[i] > 0.72;

      var r, g, b, rough, hgt;
      if (isGritStone) {
        var stTone = 0.74 + clv * 0.32;
        r = clampByte(98 * stTone);
        g = clampByte(94 * stTone);
        b = clampByte(86 * stTone);
        hgt = 0.76;
        rough = clampByte(154 + blade * 34);
      } else {
        var bOff = blade - 0.5;
        var grR = 29 + sunGrass * 59 + bOff * 22;
        var grG = 56 + sunGrass * 79 + bOff * 28;
        var grB = 34 + sunGrass * 28 + bOff * 14;

        var dampSoilR = 36 + bOff * 14;
        var dampSoilG = 28 + bOff * 12;
        var dampSoilB = 21 + bOff * 10;

        r = clampByte(grR + (dampSoilR - grR) * soilWeight);
        g = clampByte(grG + (dampSoilG - grG) * soilWeight);
        b = clampByte(grB + (dampSoilB - grB) * soilWeight);

        hgt = clamp01(0.28 + (1 - soilWeight) * (0.28 + blade * 0.36) + clv * 0.12);
        rough = clampByte(lerp(208 + (1 - blade) * 30, 148 + blade * 28, soilWeight));
      }

      colBuf.data[idx] = r;
      colBuf.data[idx + 1] = g;
      colBuf.data[idx + 2] = b;
      colBuf.data[idx + 3] = 255;

      rghBuf.data[idx] = rghBuf.data[idx + 1] = rghBuf.data[idx + 2] = rough;
      rghBuf.data[idx + 3] = 255;
      hArr[i] = hgt;
    }

    return {
      map: finalizeTexture(THREE, colBuf, true, 1, 1, false),
      normalMap: heightBufferToNormalTexture(THREE, hArr, s, s, 2.5, 1, 1),
      roughnessMap: finalizeTexture(THREE, rghBuf, false, 1, 1, false)
    };
  }

  /**
   * 4. 護岸自然石・橋脚基礎石・石台座用テクスチャ（512×512）
   */
  function generateWetMossStoneTexture(THREE, size) {
    var s = size || 512;
    var total = s * s;
    var macroRock = bakePeriodicFbm(s, s, 5, 5, 3, 601);
    var mossPatch = bakePeriodicFbm(s, s, 7, 7, 2, 619);
    var crystal = bakePeriodicNoise(s, s, 72, 72, 641);
    var crackVor = bakePeriodicVoronoi(s, s, 8, 8, 659, 0.78);

    var colBuf = makeCanvasPair(s, s);
    var rghBuf = makeCanvasPair(s, s);
    var hArr = new Float32Array(total);

    for (var y = 0; y < s; y++) {
      var v = y / s;
      var wetBand = clamp01((0.35 - v) * 2.2) * 0.5;
      var row = y * s;
      for (var x = 0; x < s; x++) {
        var i = row + x;
        var idx = i << 2;

        var fissure = clamp01(crackVor.edge[i] * 11.0);
        var cr = crystal[i];
        var mac = macroRock[i];
        var moss = clamp01((mossPatch[i] - 0.56) * 3.2) * fissure;

        var granite = (0.46 + mac * 0.36 + (cr - 0.5) * 0.24) * (0.42 + 0.58 * fissure);
        var r = lerp(granite * 184, 54 + cr * 28, moss * 0.78);
        var g = lerp(granite * 179, 88 + cr * 34, moss * 0.78);
        var b = lerp(granite * 168, 52 + cr * 20, moss * 0.78);

        var wetMask = clamp01(wetBand + (1 - fissure) * 0.45 + (cr > 0.76 ? 0.42 : 0));
        r *= 1 - wetMask * 0.22;
        g *= 1 - wetMask * 0.2;
        b *= 1 - wetMask * 0.16;

        colBuf.data[idx] = clampByte(r);
        colBuf.data[idx + 1] = clampByte(g);
        colBuf.data[idx + 2] = clampByte(b);
        colBuf.data[idx + 3] = 255;

        var roughNorm = lerp(0.83 + (1 - cr) * 0.06, 0.32 + cr * 0.11, wetMask);
        roughNorm = lerp(roughNorm, 0.88, moss * 0.65);
        var rByte = clampByte(roughNorm * 255);
        rghBuf.data[idx] = rghBuf.data[idx + 1] = rghBuf.data[idx + 2] = rByte;
        rghBuf.data[idx + 3] = 255;

        hArr[i] = clamp01(fissure * (0.38 + mac * 0.42 + cr * 0.16) + moss * 0.08);
      }
    }

    return {
      map: finalizeTexture(THREE, colBuf, true, 2, 2, false),
      normalMap: heightBufferToNormalTexture(THREE, hArr, s, s, 2.9, 2, 2),
      roughnessMap: finalizeTexture(THREE, rghBuf, false, 2, 2, false)
    };
  }

  /**
   * 5. あみだ縦棒（縦レール）専用木工テクスチャ（512×1024）
   */
  function generateRailJoineryTimberTexture(THREE) {
    var w = 512;
    var h = 1024;
    var total = w * h;
    var warpFbm = bakePeriodicFbm(w, h, 4, 3, 2, 503);
    var fineVessel = bakePeriodicNoise(w, h, 96, 10, 521);
    var silkyRay = bakePeriodicNoise(w, h, 28, 36, 547);

    var colBuf = makeCanvasPair(w, h);
    var rghBuf = makeCanvasPair(w, h);
    var hArr = new Float32Array(total);

    // U方向（512列）の溝陰影プロファイルLUTを事前計算
    var baseRLut = new Float32Array(w);
    var baseGLut = new Float32Array(w);
    var baseBLut = new Float32Array(w);
    var grooveBotLut = new Float32Array(w);
    var uPhaseLut = new Float32Array(w);

    for (var ux = 0; ux < w; ux++) {
      var u = ux / (w - 1);
      uPhaseLut[ux] = u * 13.0 * Math.PI * 2;
      var distCenter = Math.abs(u - 0.5);
      var grooveWallT = 1 - smoothstep(clamp01((distCenter - 0.06) / 0.16));
      var grooveBottomT = 1 - smoothstep(clamp01(distCenter / 0.11));
      var br = lerp(215, 181, grooveWallT);
      var bg = lerp(158, 121, grooveWallT);
      var bb = lerp(94, 62, grooveWallT);
      baseRLut[ux] = lerp(br, 82, grooveBottomT * 0.92);
      baseGLut[ux] = lerp(bg, 49, grooveBottomT * 0.92);
      baseBLut[ux] = lerp(bb, 24, grooveBottomT * 0.92);
      grooveBotLut[ux] = grooveBottomT;
    }

    for (var y = 0; y < h; y++) {
      var row = y * w;
      for (var x = 0; x < w; x++) {
        var i = row + x;
        var idx = i << 2;

        var ringFreq = Math.sin(uPhaseLut[x] + (warpFbm[i] - 0.5) * 8.5) * 0.5 + 0.5;
        var streak = fineVessel[i];
        var grain = clamp01(ringFreq * 0.48 + streak * 0.38 + (silkyRay[i] - 0.5) * 0.22);
        var gbT = grooveBotLut[x];

        var grainMod = 0.78 + grain * 0.34;
        colBuf.data[idx] = clampByte(baseRLut[x] * grainMod);
        colBuf.data[idx + 1] = clampByte(baseGLut[x] * grainMod);
        colBuf.data[idx + 2] = clampByte(baseBLut[x] * grainMod);
        colBuf.data[idx + 3] = 255;

        var roughVal = lerp(0.52 + (1 - grain) * 0.1, 0.26 + (1 - streak) * 0.05, gbT);
        var rByte = clampByte(roughVal * 255);
        rghBuf.data[idx] = rghBuf.data[idx + 1] = rghBuf.data[idx + 2] = rByte;
        rghBuf.data[idx + 3] = 255;

        hArr[i] = clamp01(0.5 + (grain - 0.5) * 0.55 * (1 - gbT * 0.45) + (streak - 0.5) * 0.28);
      }
    }

    return {
      map: finalizeTexture(THREE, colBuf, true, 1, 1, false),
      normalMap: heightBufferToNormalTexture(THREE, hArr, w, h, 2.4, 1, 1),
      roughnessMap: finalizeTexture(THREE, rghBuf, false, 1, 1, false)
    };
  }

  /**
   * 6. 重厚な古材ウォルナット木目テクスチャ（512×512）
   */
  function generateAgedWalnutTimberTexture(THREE, size) {
    var s = size || 512;
    var total = s * s;
    var warpFbm = bakePeriodicFbm(s, s, 4, 3, 2, 401);
    var fiberNoise = bakePeriodicNoise(s, s, 56, 8, 419);
    var poreNoise = bakePeriodicNoise(s, s, 84, 18, 433);

    var colBuf = makeCanvasPair(s, s);
    var rghBuf = makeCanvasPair(s, s);
    var hArr = new Float32Array(total);

    var uPhase = new Float32Array(s);
    var seamLut = new Float32Array(s);
    for (var ux = 0; ux < s; ux++) {
      var u = ux / s;
      uPhase[ux] = u * 10.0 * Math.PI * 2;
      seamLut[ux] = Math.abs(((u * 3) % 1) - 0.5) > 0.486 ? 0.52 : 1.0;
    }

    for (var y = 0; y < s; y++) {
      var row = y * s;
      for (var x = 0; x < s; x++) {
        var i = row + x;
        var idx = i << 2;

        var ring = Math.sin(uPhase[x] + (warpFbm[i] - 0.5) * 13.5) * 0.5 + 0.5;
        var fiber = fiberNoise[i];
        var pore = poreNoise[i] < 0.22 ? (0.22 - poreNoise[i]) * 3.4 : 0;
        var plankSeam = seamLut[x];

        var grain = clamp01(ring * 0.58 + fiber * 0.34);
        var r = lerp(71 + grain * 67, 38, pore) * plankSeam;
        var g = lerp(40 + grain * 46, 21, pore) * plankSeam;
        var b = lerp(22 + grain * 29, 11, pore) * plankSeam;

        colBuf.data[idx] = clampByte(r);
        colBuf.data[idx + 1] = clampByte(g);
        colBuf.data[idx + 2] = clampByte(b);
        colBuf.data[idx + 3] = 255;

        var rByte = clampByte(clamp01(0.52 + (1 - grain) * 0.18 + pore * 0.14) * 255);
        rghBuf.data[idx] = rghBuf.data[idx + 1] = rghBuf.data[idx + 2] = rByte;
        rghBuf.data[idx + 3] = 255;

        hArr[i] = clamp01((0.35 + grain * 0.48 + fiber * 0.18 - pore * 0.32) * plankSeam);
      }
    }

    return {
      map: finalizeTexture(THREE, colBuf, true, 2, 2, false),
      normalMap: heightBufferToNormalTexture(THREE, hArr, s, s, 2.8, 2, 2),
      roughnessMap: finalizeTexture(THREE, rghBuf, false, 2, 2, false)
    };
  }

  /**
   * 7. 焼杉板（Charred Cedar）テクスチャ（512×512）
   */
  function generateCharredCedarBoardTexture(THREE, size) {
    var s = size || 512;
    var total = s * s;
    var grainStreak = bakePeriodicNoise(s, s, 72, 8, 1409);
    var charCrack = bakePeriodicNoise(s, s, 36, 48, 1427);
    var warp = bakePeriodicFbm(s, s, 5, 3, 2, 1447);

    var colBuf = makeCanvasPair(s, s);
    var rghBuf = makeCanvasPair(s, s);
    var hArr = new Float32Array(total);

    var uPhase = new Float32Array(s);
    var jointLut = new Float32Array(s);
    for (var ux = 0; ux < s; ux++) {
      var u = ux / s;
      uPhase[ux] = u * 28 * Math.PI * 2;
      jointLut[ux] = Math.abs(((u * 6) % 1) - 0.5) > 0.478 ? 0.55 : 1.0;
    }

    for (var y = 0; y < s; y++) {
      var row = y * s;
      for (var x = 0; x < s; x++) {
        var i = row + x;
        var idx = i << 2;

        var ridge = Math.sin(uPhase[x] + (warp[i] - 0.5) * 9.0) * 0.5 + 0.5;
        var silverChar = clamp01(ridge * 0.55 + grainStreak[i] * 0.45 - (charCrack[i] < 0.2 ? 0.28 : 0));
        var pj = jointLut[x];

        colBuf.data[idx] = clampByte((22 + silverChar * 27) * pj);
        colBuf.data[idx + 1] = clampByte((18 + silverChar * 21) * pj);
        colBuf.data[idx + 2] = clampByte((16 + silverChar * 17) * pj);
        colBuf.data[idx + 3] = 255;

        var rByte = clampByte((0.82 - silverChar * 0.34) * 255);
        rghBuf.data[idx] = rghBuf.data[idx + 1] = rghBuf.data[idx + 2] = rByte;
        rghBuf.data[idx + 3] = 255;

        hArr[i] = clamp01((0.25 + silverChar * 0.65) * pj);
      }
    }

    return {
      map: finalizeTexture(THREE, colBuf, true, 2, 1, false),
      normalMap: heightBufferToNormalTexture(THREE, hArr, s, s, 3.0, 2, 1),
      roughnessMap: finalizeTexture(THREE, rghBuf, false, 2, 1, false)
    };
  }

  /**
   * 8. 白木檜（Hinoki）木目テクスチャ（512×512）
   */
  function generateHinokiWoodTexture(THREE, size) {
    var s = size || 512;
    var total = s * s;
    var fineStreak = bakePeriodicNoise(s, s, 72, 6, 509);
    var warp = bakePeriodicFbm(s, s, 4, 3, 2, 521);

    var colBuf = makeCanvasPair(s, s);
    var rghBuf = makeCanvasPair(s, s);
    var hArr = new Float32Array(total);

    var uPhase = new Float32Array(s);
    for (var ux = 0; ux < s; ux++) {
      uPhase[ux] = (ux / s) * 15 * Math.PI * 2;
    }

    for (var y = 0; y < s; y++) {
      var row = y * s;
      for (var x = 0; x < s; x++) {
        var i = row + x;
        var idx = i << 2;

        var ring = Math.sin(uPhase[x] + (warp[i] - 0.5) * 6.0) * 0.5 + 0.5;
        var streak = fineStreak[i];
        var tone = clamp01(0.38 + streak * 0.38 + ring * 0.24);

        colBuf.data[idx] = clampByte(174 + tone * 66);
        colBuf.data[idx + 1] = clampByte(124 + tone * 64);
        colBuf.data[idx + 2] = clampByte(72 + tone * 50);
        colBuf.data[idx + 3] = 255;

        var rByte = clampByte(104 + (1 - streak) * 52);
        rghBuf.data[idx] = rghBuf.data[idx + 1] = rghBuf.data[idx + 2] = rByte;
        rghBuf.data[idx + 3] = 255;

        hArr[i] = clamp01(0.3 + tone * 0.45 + streak * 0.22);
      }
    }

    return {
      map: finalizeTexture(THREE, colBuf, true, 1, 2, false),
      normalMap: heightBufferToNormalTexture(THREE, hArr, s, s, 2.2, 1, 2),
      roughnessMap: finalizeTexture(THREE, rghBuf, false, 1, 2, false)
    };
  }

  /**
   * 9. 樹木専用の樹皮＆葉叢テクスチャ（512×512×2種）
   */
  function generateBarkAndFoliageTextures(THREE, size) {
    var s = size || 512;
    var total = s * s;

    var barkWarp = bakePeriodicFbm(s, s, 6, 3, 2, 1511);
    var barkRidge = bakePeriodicNoise(s, s, 38, 6, 1531);
    var barkMicro = bakePeriodicNoise(s, s, 80, 24, 1549);

    var barkCol = makeCanvasPair(s, s);
    var barkRgh = makeCanvasPair(s, s);
    var barkH = new Float32Array(total);

    var uPhase = new Float32Array(s);
    for (var ux = 0; ux < s; ux++) {
      uPhase[ux] = (ux / s) * 14 * Math.PI;
    }

    for (var y = 0; y < s; y++) {
      var row = y * s;
      for (var x = 0; x < s; x++) {
        var i = row + x;
        var idx = i << 2;

        var fissure = Math.abs(Math.sin(uPhase[x] + (barkWarp[i] - 0.5) * 11.0));
        var plate = clamp01(Math.sqrt(fissure) * 0.7 + barkRidge[i] * 0.3);
        var lichen = barkMicro[i] > 0.82 && plate > 0.6 ? 0.18 : 0;

        barkCol.data[idx] = clampByte(36 + plate * 56 + lichen * 26);
        barkCol.data[idx + 1] = clampByte(24 + plate * 40 + lichen * 34);
        barkCol.data[idx + 2] = clampByte(17 + plate * 27 + lichen * 20);
        barkCol.data[idx + 3] = 255;

        var rByte = clampByte(192 + (1 - plate) * 48);
        barkRgh.data[idx] = barkRgh.data[idx + 1] = barkRgh.data[idx + 2] = rByte;
        barkRgh.data[idx + 3] = 255;

        barkH[i] = clamp01(plate * 0.82 + barkMicro[i] * 0.18);
      }
    }

    var leafVorA = bakePeriodicVoronoi(s, s, 16, 16, 1601, 0.78);
    var leafVorB = bakePeriodicVoronoi(s, s, 30, 30, 1621, 0.8);
    var leafMacro = bakePeriodicNoise(s, s, 6, 6, 1637);
    var leafVein = bakePeriodicNoise(s, s, 96, 96, 1657);

    var folCol = makeCanvasPair(s, s);
    var folRgh = makeCanvasPair(s, s);
    var folH = new Float32Array(total);

    for (var fi = 0; fi < total; fi++) {
      var fIdx = fi << 2;
      var lA = clamp01(1.0 - leafVorA.d1[fi] * 1.15);
      var lB = clamp01(1.0 - leafVorB.d1[fi] * 1.18);
      var cluster = lA * 0.85 > lB ? lA * 0.85 : lB;
      var minEdge = leafVorA.edge[fi] < leafVorB.edge[fi] ? leafVorA.edge[fi] : leafVorB.edge[fi];
      var aoGap = clamp01(minEdge * 5.2);
      var shade = clamp01((0.46 + cluster * 0.44 + (leafMacro[fi] - 0.5) * 0.24) * (0.48 + 0.52 * aoGap));
      var lum = clamp01(0.44 + shade * 0.62 + (leafVein[fi] - 0.5) * 0.12);

      folCol.data[fIdx] = clampByte(lum * 238);
      folCol.data[fIdx + 1] = clampByte(lum * 248);
      folCol.data[fIdx + 2] = clampByte(lum * 226);
      folCol.data[fIdx + 3] = 255;

      var fRough = clampByte(132 + (1 - cluster) * 68 + leafVein[fi] * 26);
      folRgh.data[fIdx] = folRgh.data[fIdx + 1] = folRgh.data[fIdx + 2] = fRough;
      folRgh.data[fIdx + 3] = 255;

      folH[fi] = clamp01(cluster * 0.75 + aoGap * 0.15 + leafVein[fi] * 0.1);
    }

    return {
      bark: {
        map: finalizeTexture(THREE, barkCol, true, 2, 3, false),
        normalMap: heightBufferToNormalTexture(THREE, barkH, s, s, 3.5, 2, 3),
        roughnessMap: finalizeTexture(THREE, barkRgh, false, 2, 3, false)
      },
      foliage: {
        map: finalizeTexture(THREE, folCol, true, 2, 2, false),
        normalMap: heightBufferToNormalTexture(THREE, folH, s, s, 2.8, 2, 2),
        roughnessMap: finalizeTexture(THREE, folRgh, false, 2, 2, false)
      }
    };
  }

  /**
   * 10. 綾織り布・和紙繊維テクスチャ（512×512）
   */
  function generateWovenFabricTexture(THREE, size) {
    var s = size || 512;
    var total = s * s;
    var slubFbm = bakePeriodicFbm(s, s, 12, 12, 2, 701);

    var colBuf = makeCanvasPair(s, s);
    var rghBuf = makeCanvasPair(s, s);
    var hArr = new Float32Array(total);

    var warpLut = new Float32Array(s);
    var ixLut = new Int32Array(s);
    for (var ux = 0; ux < s; ux++) {
      var u = ux / s;
      warpLut[ux] = (Math.sin(u * 88 * Math.PI * 2) * 0.5 + 0.5) * 0.72 + 0.28;
      ixLut[ux] = (u * 88) | 0;
    }

    for (var y = 0; y < s; y++) {
      var v = y / s;
      var weftVal = (Math.sin(v * 88 * Math.PI * 2) * 0.5 + 0.5) * 0.72 + 0.28;
      var iyCheck = (v * 88) | 0;
      var row = y * s;
      for (var x = 0; x < s; x++) {
        var i = row + x;
        var idx = i << 2;

        var weave = ((ixLut[x] + iyCheck) & 1) === 0 ? warpLut[x] : weftVal;
        var slub = slubFbm[i];
        var val = clampByte(clamp01(0.56 + weave * 0.3 + (slub - 0.5) * 0.22) * 242);

        colBuf.data[idx] = val;
        colBuf.data[idx + 1] = clampByte(val * 0.98);
        colBuf.data[idx + 2] = clampByte(val * 0.95);
        colBuf.data[idx + 3] = 255;

        var rByte = clampByte(192 + (1 - weave) * 48);
        rghBuf.data[idx] = rghBuf.data[idx + 1] = rghBuf.data[idx + 2] = rByte;
        rghBuf.data[idx + 3] = 255;

        hArr[i] = clamp01(weave * 0.72 + slub * 0.28);
      }
    }

    return {
      map: finalizeTexture(THREE, colBuf, true, 2, 2, false),
      normalMap: heightBufferToNormalTexture(THREE, hArr, s, s, 2.3, 2, 2),
      roughnessMap: finalizeTexture(THREE, rghBuf, false, 2, 2, false)
    };
  }

  /**
   * 11. 鎚目＆ヘアライン金属テクスチャ（512×512）
   */
  function generateHammeredMetalTexture(THREE, size) {
    var s = size || 512;
    var total = s * s;
    var dimpleVor = bakePeriodicVoronoi(s, s, 14, 14, 821, 0.66);
    var fineBrush = bakePeriodicNoise(s, s, 10, 96, 839);
    var patina = bakePeriodicNoise(s, s, 8, 8, 853);

    var colBuf = makeCanvasPair(s, s);
    var rghBuf = makeCanvasPair(s, s);
    var hArr = new Float32Array(total);

    for (var i = 0; i < total; i++) {
      var idx = i << 2;
      var hammer = clamp01(1.0 - dimpleVor.d1[i] * 1.12);
      var brush = fineBrush[i];
      var cVal = clampByte(clamp01(0.68 + hammer * 0.22 + (brush - 0.5) * 0.16) * 248);

      colBuf.data[idx] = cVal;
      colBuf.data[idx + 1] = clampByte(cVal * 0.98);
      colBuf.data[idx + 2] = clampByte(cVal * 0.93);
      colBuf.data[idx + 3] = 255;

      var rByte = clampByte(44 + (1 - hammer) * 48 + patina[i] * 38);
      rghBuf.data[idx] = rghBuf.data[idx + 1] = rghBuf.data[idx + 2] = rByte;
      rghBuf.data[idx + 3] = 255;

      hArr[i] = clamp01(hammer * 0.78 + brush * 0.22);
    }

    return {
      map: finalizeTexture(THREE, colBuf, true, 2, 2, false),
      normalMap: heightBufferToNormalTexture(THREE, hArr, s, s, 2.2, 2, 2),
      roughnessMap: finalizeTexture(THREE, rghBuf, false, 2, 2, false)
    };
  }

  /**
   * 12. 漆器・陶磁釉薬・果皮テクスチャ（512×512）
   */
  function generateGlazedLacquerTexture(THREE, size) {
    var s = size || 512;
    var total = s * s;
    var mottleFbm = bakePeriodicFbm(s, s, 6, 6, 3, 1009);
    var speckleNoise = bakePeriodicNoise(s, s, 48, 48, 1021);
    var crackleVor = bakePeriodicVoronoi(s, s, 12, 12, 1033, 0.72);

    var colBuf = makeCanvasPair(s, s);
    var rghBuf = makeCanvasPair(s, s);
    var hArr = new Float32Array(total);

    for (var i = 0; i < total; i++) {
      var idx = i << 2;
      var mottle = mottleFbm[i];
      var speckle = speckleNoise[i];
      var crackle = crackleVor.edge[i] < 0.03 ? 0.9 : 1.0;

      var glossShade = clamp01((0.78 + mottle * 0.2 + (speckle > 0.84 ? 0.08 : 0)) * crackle);
      var cVal = clampByte(glossShade * 250);

      colBuf.data[idx] = cVal;
      colBuf.data[idx + 1] = clampByte(cVal * 0.99);
      colBuf.data[idx + 2] = clampByte(cVal * 0.97);
      colBuf.data[idx + 3] = 255;

      var rByte = clampByte(24 + (1 - mottle) * 30 + (1 - crackle) * 58);
      rghBuf.data[idx] = rghBuf.data[idx + 1] = rghBuf.data[idx + 2] = rByte;
      rghBuf.data[idx + 3] = 255;

      hArr[i] = clamp01(0.5 + (mottle - 0.5) * 0.35 - (1 - crackle) * 0.38 + (speckle - 0.5) * 0.1);
    }

    return {
      map: finalizeTexture(THREE, colBuf, true, 1, 1, false),
      normalMap: heightBufferToNormalTexture(THREE, hArr, s, s, 1.8, 1, 1),
      roughnessMap: finalizeTexture(THREE, rghBuf, false, 1, 1, false)
    };
  }

  /**
   * 13. 空ドーム用グラデーション＆立体的ちぎれ雲テクスチャ（1024×512）
   */
  function generateSkyGradientTexture(THREE) {
    var w = 1024;
    var h = 512;
    var cloudMacro = bakePeriodicFbm(w, h, 6, 4, 3, 1103);
    var cloudDetail = bakePeriodicNoise(w, h, 20, 12, 1129);
    var buf = makeCanvasPair(w, h);

    for (var y = 0; y < h; y++) {
      var v = y / (h - 1);
      var row = y * w;
      var dBand = (v - 0.39) * 5.2;
      var bandEnv = Math.exp(-dBand * dBand);
      var dCir = (v - 0.24) * 6.5;
      var highCirrusEnv = Math.exp(-dCir * dCir) * 0.42;

      var baseR, baseG, baseB;
      if (v < 0.30) {
        var t1 = v / 0.30;
        baseR = 27 + t1 * 51;
        baseG = 51 + t1 * 73;
        baseB = 88 + t1 * 80;
      } else if (v < 0.49) {
        var st2 = smoothstep((v - 0.30) / 0.19);
        baseR = 78 + st2 * 151;
        baseG = 124 + st2 * 47;
        baseB = 168 - st2 * 48;
      } else if (v < 0.58) {
        var t3 = (v - 0.49) / 0.09;
        baseR = 229 - t3 * 31;
        baseG = 171 + t3 * 13;
        baseB = 120 + t3 * 46;
      } else {
        var t4 = Math.min(1, (v - 0.58) / 0.42);
        baseR = 198 - t4 * 156;
        baseG = 184 - t4 * 126;
        baseB = 166 - t4 * 112;
      }

      for (var x = 0; x < w; x++) {
        var i = row + x;
        var idx = i << 2;

        var cRaw = cloudMacro[i] * 0.68 + cloudDetail[i] * 0.32;
        var cMask = clamp01((cRaw - 0.50) * 2.9) * bandEnv;
        var cirrus = clamp01((cloudDetail[i] - 0.55) * 2.6) * highCirrusEnv;

        var topSide = y > 2 ? cloudMacro[i - w * 2] : cRaw;
        var sunLit = clamp01(0.55 + (cRaw - topSide) * 3.8);

        var r = lerp(baseR, 156 + sunLit * 94, cMask * 0.72);
        var g = lerp(baseG, 148 + sunLit * 74, cMask * 0.72);
        var b = lerp(baseB, 158 + sunLit * 34, cMask * 0.72);

        buf.data[idx] = clampByte(lerp(r, 236, cirrus));
        buf.data[idx + 1] = clampByte(lerp(g, 224, cirrus));
        buf.data[idx + 2] = clampByte(lerp(b, 214, cirrus));
        buf.data[idx + 3] = 255;
      }
    }

    buf.ctx.putImageData(buf.img, 0, 0);
    var tex = new THREE.CanvasTexture(buf.canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    if ('sRGBEncoding' in THREE) {
      tex.encoding = THREE.sRGBEncoding;
    }
    tex.needsUpdate = true;
    return { map: tex };
  }

  /**
   * 14. 乗算ブレンド専用 Contact AO 接地影テクスチャ（512×512）
   */
  function generateMultiplyContactAOTexture(THREE) {
    var s = 512;
    var buf = makeCanvasPair(s, s);
    var softNoise = bakePeriodicNoise(s, s, 14, 14, 1201);
    var invHalf = 2 / (s - 1);

    for (var y = 0; y < s; y++) {
      var dy = y * invHalf - 1;
      var dySq = dy * dy;
      var row = y * s;
      for (var x = 0; x < s; x++) {
        var dx = x * invHalf - 1;
        var rSq = dx * dx + dySq;
        var i = row + x;
        var idx = i << 2;

        if (rSq >= 1.0) {
          buf.data[idx] = 255;
          buf.data[idx + 1] = 255;
          buf.data[idx + 2] = 255;
          buf.data[idx + 3] = 255;
        } else {
          var r = Math.sqrt(rSq);
          var grain = (softNoise[i] - 0.5) * 0.04 * (1 - r);
          var st = smoothstep(clamp01(1 - r + grain));
          var shadowWeight = st * Math.sqrt(st);
          buf.data[idx] = clampByte(255 - shadowWeight * 217);
          buf.data[idx + 1] = clampByte(255 - shadowWeight * 227);
          buf.data[idx + 2] = clampByte(255 - shadowWeight * 233);
          buf.data[idx + 3] = 255;
        }
      }
    }

    buf.ctx.putImageData(buf.img, 0, 0);
    var tex = new THREE.CanvasTexture(buf.canvas);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    if ('sRGBEncoding' in THREE) {
      tex.encoding = THREE.sRGBEncoding;
    }
    tex.needsUpdate = true;
    return { map: tex };
  }

  /**
   * 全マテリアルを生成・登録して返す（全45種）
   */
  function createMaterialLibrary(THREE) {
    var terrainTex = generateRiversideTerrainTexture(THREE, 1024);
    var riverbedTex = generateRiverbedPebbleTexture(THREE, 1024);
    var waterSet = generateRiverWaterNormalSet(THREE, 512);
    var wetStoneTex = generateWetMossStoneTexture(THREE, 512);
    var railTex = generateRailJoineryTimberTexture(THREE);
    var walnutTex = generateAgedWalnutTimberTexture(THREE, 512);
    var charredTex = generateCharredCedarBoardTexture(THREE, 512);
    var hinokiTex = generateHinokiWoodTexture(THREE, 512);
    var treeSet = generateBarkAndFoliageTextures(THREE, 512);
    var fabricTex = generateWovenFabricTexture(THREE, 512);
    var metalTex = generateHammeredMetalTexture(THREE, 512);
    var glazeTex = generateGlazedLacquerTexture(THREE, 512);
    var skyTex = generateSkyGradientTexture(THREE);
    var aoTex = generateMultiplyContactAOTexture(THREE);

    var rubyGemMat = new THREE.MeshPhysicalMaterial({
      color: 0xe61c46,
      map: glazeTex.map,
      normalMap: glazeTex.normalMap,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughnessMap: glazeTex.roughnessMap,
      roughness: 0.08,
      metalness: 0.04,
      transmission: 0.55,
      ior: 1.62,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.6,
      transparent: true,
      emissive: 0x3b0411,
      emissiveIntensity: 0.24
    });
    if ('thickness' in rubyGemMat) rubyGemMat.thickness = 0.6;

    var emeraldJadeMat = new THREE.MeshPhysicalMaterial({
      color: 0x1fb06c,
      map: glazeTex.map,
      normalMap: glazeTex.normalMap,
      normalScale: new THREE.Vector2(0.38, 0.38),
      roughnessMap: glazeTex.roughnessMap,
      roughness: 0.08,
      metalness: 0.04,
      transmission: 0.55,
      ior: 1.62,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.6,
      transparent: true,
      emissive: 0x072e1a,
      emissiveIntensity: 0.22
    });
    if ('thickness' in emeraldJadeMat) emeraldJadeMat.thickness = 0.6;

    var mats = {
      groundGrassCobbleMat: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        map: terrainTex.map,
        normalMap: terrainTex.normalMap,
        normalScale: new THREE.Vector2(0.82, 0.82),
        roughnessMap: terrainTex.roughnessMap,
        roughness: 0.92,
        metalness: 0.01,
        envMapIntensity: 0.45
      }),
      riverbedPebbleMat: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        map: riverbedTex.map,
        normalMap: riverbedTex.normalMap,
        normalScale: new THREE.Vector2(1.05, 1.05),
        roughnessMap: riverbedTex.roughnessMap,
        roughness: 0.72,
        metalness: 0.04,
        envMapIntensity: 0.55
      }),
      canalStoneWallMat: new THREE.MeshStandardMaterial({
        color: 0xc2bcb2,
        map: wetStoneTex.map,
        normalMap: wetStoneTex.normalMap,
        normalScale: new THREE.Vector2(0.95, 0.95),
        roughnessMap: wetStoneTex.roughnessMap,
        roughness: 0.82,
        metalness: 0.04,
        envMapIntensity: 0.7
      }),
      canalWaterMat: new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        vertexColors: true,
        normalMap: waterSet.waveNormal,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughnessMap: waterSet.roughnessMap,
        roughness: 0.09,
        metalness: 0.05,
        clearcoat: 0.92,
        clearcoatRoughness: 0.08,
        envMapIntensity: 1.45,
        transparent: true,
        opacity: 0.82
      }),
      waterFoamStreakMat: new THREE.MeshBasicMaterial({
        color: 0xe9f8fb,
        map: waterSet.foamMask,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
        side: THREE.DoubleSide
      }),
      boardDeckWalnutMat: new THREE.MeshStandardMaterial({
        color: 0x9c6742,
        map: walnutTex.map,
        normalMap: walnutTex.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: walnutTex.roughnessMap,
        roughness: 0.64,
        metalness: 0.04,
        envMapIntensity: 0.75
      }),
      verticalRailHinokiMat: new THREE.MeshStandardMaterial({
        color: 0xd89b5a,
        map: railTex.map,
        normalMap: railTex.normalMap,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughnessMap: railTex.roughnessMap,
        roughness: 0.44,
        metalness: 0.05,
        envMapIntensity: 0.95
      }),
      railGrooveLinerMat: new THREE.MeshPhysicalMaterial({
        color: 0x4e2f18,
        map: walnutTex.map,
        normalMap: walnutTex.normalMap,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughnessMap: walnutTex.roughnessMap,
        roughness: 0.28,
        metalness: 0.05,
        clearcoat: 0.48,
        clearcoatRoughness: 0.22,
        envMapIntensity: 1.05
      }),
      charredCedarMat: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: charredTex.map,
        normalMap: charredTex.normalMap,
        normalScale: new THREE.Vector2(0.92, 0.92),
        roughnessMap: charredTex.roughnessMap,
        roughness: 0.72,
        metalness: 0.05,
        envMapIntensity: 0.65
      }),
      darkRoofSlateLacquerMat: new THREE.MeshPhysicalMaterial({
        color: 0x2b3038,
        map: walnutTex.map,
        normalMap: walnutTex.normalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughnessMap: walnutTex.roughnessMap,
        roughness: 0.42,
        metalness: 0.08,
        clearcoat: 0.35,
        clearcoatRoughness: 0.28,
        envMapIntensity: 0.95
      }),
      blackLacquerPlateMat: new THREE.MeshPhysicalMaterial({
        color: 0x1b1718,
        map: glazeTex.map,
        normalMap: glazeTex.normalMap,
        normalScale: new THREE.Vector2(0.28, 0.28),
        roughnessMap: glazeTex.roughnessMap,
        roughness: 0.16,
        metalness: 0.08,
        clearcoat: 0.9,
        clearcoatRoughness: 0.1,
        envMapIntensity: 1.35
      }),
      fixedRungTimberMat: new THREE.MeshStandardMaterial({
        color: 0x76492a,
        map: walnutTex.map,
        normalMap: walnutTex.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: walnutTex.roughnessMap,
        roughness: 0.58,
        metalness: 0.05,
        envMapIntensity: 0.75
      }),
      playerShortRungMat: new THREE.MeshStandardMaterial({
        color: 0xf2ab46,
        map: hinokiTex.map,
        normalMap: hinokiTex.normalMap,
        normalScale: new THREE.Vector2(0.65, 0.65),
        roughnessMap: hinokiTex.roughnessMap,
        roughness: 0.38,
        metalness: 0.08,
        emissive: 0x361c04,
        emissiveMap: hinokiTex.map,
        emissiveIntensity: 0.22,
        envMapIntensity: 1.0
      }),
      playerArchBridgeMat: new THREE.MeshPhysicalMaterial({
        color: 0xd9382e,
        map: glazeTex.map,
        normalMap: glazeTex.normalMap,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughnessMap: glazeTex.roughnessMap,
        roughness: 0.16,
        metalness: 0.08,
        clearcoat: 0.85,
        clearcoatRoughness: 0.12,
        envMapIntensity: 1.3,
        emissive: 0x2c0705,
        emissiveMap: glazeTex.map,
        emissiveIntensity: 0.18
      }),
      previewBridgeMat: new THREE.MeshStandardMaterial({
        color: 0xffd25a,
        map: hinokiTex.map,
        normalMap: hinokiTex.normalMap,
        normalScale: new THREE.Vector2(0.4, 0.4),
        roughnessMap: hinokiTex.roughnessMap,
        roughness: 0.28,
        metalness: 0.14,
        emissive: 0x996008,
        emissiveMap: hinokiTex.map,
        emissiveIntensity: 0.62,
        transparent: true,
        opacity: 0.76
      }),
      socketInvalidCopperMat: new THREE.MeshStandardMaterial({
        color: 0xb54b38,
        map: metalTex.map,
        normalMap: metalTex.normalMap,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughness: 0.36,
        metalness: 0.65,
        emissive: 0x681c10,
        emissiveIntensity: 0.48,
        transparent: true,
        opacity: 0.78
      }),
      routePulseHeroMat: new THREE.MeshStandardMaterial({
        color: 0xff9b54,
        map: fabricTex.map,
        normalMap: fabricTex.normalMap,
        normalScale: new THREE.Vector2(0.35, 0.35),
        roughnessMap: fabricTex.roughnessMap,
        roughness: 0.42,
        metalness: 0.06,
        emissive: 0xb84a18,
        emissiveMap: fabricTex.map,
        emissiveIntensity: 0.58
      }),
      routePulseSpikeMat: new THREE.MeshStandardMaterial({
        color: 0x9c55b8,
        map: fabricTex.map,
        normalMap: fabricTex.normalMap,
        normalScale: new THREE.Vector2(0.35, 0.35),
        roughnessMap: fabricTex.roughnessMap,
        roughness: 0.48,
        metalness: 0.06,
        emissive: 0x4d1d66,
        emissiveMap: fabricTex.map,
        emissiveIntensity: 0.45
      }),
      heroBodyLacquerMat: new THREE.MeshPhysicalMaterial({
        color: 0xe24268,
        map: glazeTex.map,
        normalMap: glazeTex.normalMap,
        normalScale: new THREE.Vector2(0.38, 0.38),
        roughnessMap: glazeTex.roughnessMap,
        roughness: 0.16,
        metalness: 0.08,
        clearcoat: 0.85,
        clearcoatRoughness: 0.12,
        envMapIntensity: 1.3
      }),
      heroFaceIvoryMat: new THREE.MeshPhysicalMaterial({
        color: 0xf5e8d4,
        map: glazeTex.map,
        normalMap: glazeTex.normalMap,
        normalScale: new THREE.Vector2(0.22, 0.22),
        roughnessMap: glazeTex.roughnessMap,
        roughness: 0.26,
        metalness: 0.03,
        clearcoat: 0.55,
        clearcoatRoughness: 0.18,
        envMapIntensity: 1.05
      }),
      eyePupilObsidianMat: new THREE.MeshPhysicalMaterial({
        color: 0x1e1720,
        map: glazeTex.map,
        normalMap: glazeTex.normalMap,
        normalScale: new THREE.Vector2(0.18, 0.18),
        roughness: 0.1,
        metalness: 0.12,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
        envMapIntensity: 1.5
      }),
      spikeBodyPlumMat: new THREE.MeshPhysicalMaterial({
        color: 0x5c296a,
        map: glazeTex.map,
        normalMap: glazeTex.normalMap,
        normalScale: new THREE.Vector2(0.5, 0.5),
        roughnessMap: glazeTex.roughnessMap,
        roughness: 0.22,
        metalness: 0.1,
        clearcoat: 0.72,
        clearcoatRoughness: 0.15,
        envMapIntensity: 1.25
      }),
      spikeNubCreamMat: new THREE.MeshPhysicalMaterial({
        color: 0xe8ab4c,
        map: glazeTex.map,
        normalMap: glazeTex.normalMap,
        normalScale: new THREE.Vector2(0.35, 0.35),
        roughnessMap: glazeTex.roughnessMap,
        roughness: 0.26,
        metalness: 0.08,
        clearcoat: 0.6,
        clearcoatRoughness: 0.18,
        envMapIntensity: 1.15
      }),
      pedestalStoneMat: new THREE.MeshStandardMaterial({
        color: 0xa39b8e,
        map: wetStoneTex.map,
        normalMap: wetStoneTex.normalMap,
        normalScale: new THREE.Vector2(0.88, 0.88),
        roughnessMap: wetStoneTex.roughnessMap,
        roughness: 0.78,
        metalness: 0.04,
        envMapIntensity: 0.72
      }),
      wetWaterlineStoneMat: new THREE.MeshStandardMaterial({
        color: 0x3b423b,
        map: wetStoneTex.map,
        normalMap: wetStoneTex.normalMap,
        normalScale: new THREE.Vector2(0.95, 0.95),
        roughness: 0.28,
        metalness: 0.06,
        envMapIntensity: 1.15
      }),
      pedestalGlowHeroMat: new THREE.MeshStandardMaterial({
        color: 0xf4b43e,
        map: metalTex.map,
        normalMap: metalTex.normalMap,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughnessMap: metalTex.roughnessMap,
        roughness: 0.26,
        metalness: 0.76,
        emissive: 0xa85f0c,
        emissiveMap: metalTex.map,
        emissiveIntensity: 0.62,
        envMapIntensity: 1.25
      }),
      pedestalGlowSpikeMat: new THREE.MeshStandardMaterial({
        color: 0x9144a3,
        map: metalTex.map,
        normalMap: metalTex.normalMap,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughnessMap: metalTex.roughnessMap,
        roughness: 0.34,
        metalness: 0.58,
        emissive: 0x561b66,
        emissiveMap: metalTex.map,
        emissiveIntensity: 0.52
      }),
      brassGoldMetalMat: new THREE.MeshStandardMaterial({
        color: 0xe8b243,
        map: metalTex.map,
        normalMap: metalTex.normalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughnessMap: metalTex.roughnessMap,
        roughness: 0.24,
        metalness: 0.86,
        envMapIntensity: 1.35
      }),
      rubyGemMat: rubyGemMat,
      emeraldJadeMat: emeraldJadeMat,
      fruitCrimsonMat: new THREE.MeshPhysicalMaterial({
        color: 0xdc382c,
        map: glazeTex.map,
        normalMap: glazeTex.normalMap,
        normalScale: new THREE.Vector2(0.38, 0.38),
        roughnessMap: glazeTex.roughnessMap,
        roughness: 0.2,
        metalness: 0.04,
        clearcoat: 0.78,
        clearcoatRoughness: 0.14,
        envMapIntensity: 1.25
      }),
      toyTopWoodMat: new THREE.MeshStandardMaterial({
        color: 0x327fb5,
        map: hinokiTex.map,
        normalMap: hinokiTex.normalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughnessMap: hinokiTex.roughnessMap,
        roughness: 0.4,
        metalness: 0.08,
        envMapIntensity: 0.95
      }),
      junkTinMetalMat: new THREE.MeshStandardMaterial({
        color: 0x899298,
        map: metalTex.map,
        normalMap: metalTex.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: metalTex.roughnessMap,
        roughness: 0.52,
        metalness: 0.68,
        envMapIntensity: 1.0
      }),
      junkPebbleStoneMat: new THREE.MeshStandardMaterial({
        color: 0x70726c,
        map: wetStoneTex.map,
        normalMap: wetStoneTex.normalMap,
        normalScale: new THREE.Vector2(0.95, 0.95),
        roughnessMap: wetStoneTex.roughnessMap,
        roughness: 0.86,
        metalness: 0.03
      }),
      junkWashiPaperMat: new THREE.MeshStandardMaterial({
        color: 0xd1c6b0,
        map: fabricTex.map,
        normalMap: fabricTex.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: fabricTex.roughnessMap,
        roughness: 0.92,
        metalness: 0.01
      }),
      tapestryClothIndigoMat: new THREE.MeshStandardMaterial({
        color: 0x24385e,
        map: fabricTex.map,
        normalMap: fabricTex.normalMap,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughnessMap: fabricTex.roughnessMap,
        roughness: 0.88,
        metalness: 0.02
      }),
      cushionCoralClothMat: new THREE.MeshStandardMaterial({
        color: 0xd44545,
        map: fabricTex.map,
        normalMap: fabricTex.normalMap,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughnessMap: fabricTex.roughnessMap,
        roughness: 0.8,
        metalness: 0.03
      }),
      treeTrunkBarkMat: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: treeSet.bark.map,
        normalMap: treeSet.bark.normalMap,
        normalScale: new THREE.Vector2(1.2, 1.2),
        roughnessMap: treeSet.bark.roughnessMap,
        roughness: 0.9,
        metalness: 0.02,
        envMapIntensity: 0.45
      }),
      treeFoliageMossMat: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: treeSet.foliage.map,
        normalMap: treeSet.foliage.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: treeSet.foliage.roughnessMap,
        roughness: 0.82,
        metalness: 0.02,
        side: THREE.DoubleSide,
        envMapIntensity: 0.55
      }),
      distantMountainMat: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        map: treeSet.foliage.map,
        normalMap: treeSet.foliage.normalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughness: 0.92,
        metalness: 0.01,
        envMapIntensity: 0.35
      }),
      petalBlossomMat: new THREE.MeshStandardMaterial({
        color: 0xf49eb5,
        map: glazeTex.map,
        normalMap: glazeTex.normalMap,
        normalScale: new THREE.Vector2(0.25, 0.25),
        roughness: 0.42,
        metalness: 0.04,
        side: THREE.DoubleSide
      }),
      lanternGlowAmberMat: new THREE.MeshStandardMaterial({
        color: 0xffcb74,
        map: fabricTex.map,
        normalMap: fabricTex.normalMap,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughnessMap: fabricTex.roughnessMap,
        roughness: 0.52,
        metalness: 0.02,
        emissive: 0xe68422,
        emissiveMap: fabricTex.map,
        emissiveIntensity: 0.86
      }),
      lanternOffPaperMat: new THREE.MeshStandardMaterial({
        color: 0x9c9284,
        map: fabricTex.map,
        normalMap: fabricTex.normalMap,
        normalScale: new THREE.Vector2(0.5, 0.5),
        roughnessMap: fabricTex.roughnessMap,
        roughness: 0.88,
        metalness: 0.01
      }),
      skyGradientDomeMat: new THREE.MeshBasicMaterial({
        map: skyTex.map,
        side: THREE.BackSide,
        fog: false,
        depthWrite: false
      }),
      contactAoShadowMat: new THREE.MeshBasicMaterial({
        map: aoTex.map,
        blending: THREE.MultiplyBlending,
        premultipliedAlpha: true,
        transparent: true,
        depthWrite: false,
        toneMapped: false
      })
    };

    return {
      mats: mats,
      waterTextures: waterSet
    };
  }

  return {
    heightBufferToNormalTexture: heightBufferToNormalTexture,
    applyBoxProjectedUV: applyBoxProjectedUV,
    generateRiverWaterNormalSet: generateRiverWaterNormalSet,
    generateRiverbedPebbleTexture: generateRiverbedPebbleTexture,
    generateRiversideTerrainTexture: generateRiversideTerrainTexture,
    generateWetMossStoneTexture: generateWetMossStoneTexture,
    generateRailJoineryTimberTexture: generateRailJoineryTimberTexture,
    generateAgedWalnutTimberTexture: generateAgedWalnutTimberTexture,
    generateCharredCedarBoardTexture: generateCharredCedarBoardTexture,
    generateHinokiWoodTexture: generateHinokiWoodTexture,
    generateBarkAndFoliageTextures: generateBarkAndFoliageTextures,
    generateWovenFabricTexture: generateWovenFabricTexture,
    generateHammeredMetalTexture: generateHammeredMetalTexture,
    generateGlazedLacquerTexture: generateGlazedLacquerTexture,
    generateSkyGradientTexture: generateSkyGradientTexture,
    generateMultiplyContactAOTexture: generateMultiplyContactAOTexture,
    createMaterialLibrary: createMaterialLibrary
  };
});
