/**
 * scene_builder.js
 * Three.js (r128) リアルタイム3D造形・4層空間構築モジュール
 *
 * - 鉛筆・色鉛筆：角丸六角塗装軸＋6連スカラップ波形削り杉木肌＋摩耗丸み芯先（色鉛筆7本もワックス色芯分離）
 * - 消しゴム：偏摩耗ウェッジ曲面ゴム本体＋紙厚0.016・隙間0.006・半月サムノッチ付き中空厚紙スリーブ
 * - 机・対戦定位置：5枚独立無垢板（非ラップUV 0.02..0.98）＋幕板4本＆物入れ棚板、
 *   奥側の削り出し鉛筆溝＆向かい合う相手椅子の背もたれ、手前右の木製筆置き枕、連続接地高さ関数 getDeskOrPageSurfaceY
 * - 筆跡リボン化：〇・×・黒塗り・グリッド線を縦0.26倍扁平リボン＋始終端12%筆抜きテーパーで紙面に密着（2画×軌道カーブ保持）
 * - 窓まわり細部：植木鉢内の湿潤培養土＋主脈V折りハート卵形葉9枚、カーテン壁ブラケット・ギボシ端飾り・真鍮リング7個、筆洗集光コースティクス
 * - 屋外樹木・中庭・遠景：多段分岐樹木3アーキタイプ(計12本)＋球面ベント法線付き交差アルファ葉房ブーケ(256房)、
 *   犬走り玉砂利＆レンガ花壇縁、木質枝付き自然低木(18株＋72房)、土縁付きレンガ道＆3D草穂タフト(180株)、
 *   木製鋳鉄脚ベンチ、西日木漏れ日ロングシャドウ、軒・彫り込み窓列・ルーバー時計塔を持つ別棟校舎＆2層遠景稜線
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.EnpitsuSceneBuilder = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function hash3(x, y, z, seed) {
    var ix = Math.imul((x * 73856093) | 0, 19349663);
    var iy = Math.imul((y * 19349663) | 0, 83492791);
    var iz = Math.imul((z * 83492791) | 0, 374761393);
    var h = ix ^ iy ^ iz ^ Math.imul(seed | 0, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295.0;
  }

  function computeSmoothNormalsByPosition(geom) {
    geom.computeVertexNormals();
    var pos = geom.attributes.position;
    var norm = geom.attributes.normal;
    if (!pos || !norm) return geom;
    var map = Object.create(null);
    var count = pos.count;
    var keys = new Array(count);
    for (var i = 0; i < count; i++) {
      var k = Math.round(pos.getX(i) * 8000) + '_' +
              Math.round(pos.getY(i) * 8000) + '_' +
              Math.round(pos.getZ(i) * 8000);
      keys[i] = k;
      var acc = map[k];
      if (!acc) {
        map[k] = [norm.getX(i), norm.getY(i), norm.getZ(i)];
      } else {
        acc[0] += norm.getX(i);
        acc[1] += norm.getY(i);
        acc[2] += norm.getZ(i);
      }
    }
    for (var j = 0; j < count; j++) {
      var a = map[keys[j]];
      var len = Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
      if (len > 1e-6) {
        var inv = 1.0 / len;
        norm.setXYZ(j, a[0] * inv, a[1] * inv, a[2] * inv);
      }
    }
    norm.needsUpdate = true;
    return geom;
  }

  function mergeBufferGeometriesSimple(THREE, geoms) {
    var totalVerts = 0;
    var totalIndices = 0;
    var normalized = [];
    for (var i = 0; i < geoms.length; i++) {
      var g = geoms[i];
      if (!g.attributes.normal) g.computeVertexNormals();
      totalVerts += g.attributes.position.count;
      if (g.index) {
        totalIndices += g.index.count;
      } else {
        totalIndices += g.attributes.position.count;
      }
      normalized.push(g);
    }

    var posArr = new Float32Array(totalVerts * 3);
    var normArr = new Float32Array(totalVerts * 3);
    var uvArr = new Float32Array(totalVerts * 2);
    var idxArr = totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

    var vOff = 0;
    var iOff = 0;
    for (var k = 0; k < normalized.length; k++) {
      var gk = normalized[k];
      var pAttr = gk.attributes.position;
      var nAttr = gk.attributes.normal;
      var uAttr = gk.attributes.uv;
      var vc = pAttr.count;
      for (var v = 0; v < vc; v++) {
        var p3 = (vOff + v) * 3;
        var p2 = (vOff + v) * 2;
        posArr[p3] = pAttr.getX(v);
        posArr[p3 + 1] = pAttr.getY(v);
        posArr[p3 + 2] = pAttr.getZ(v);
        normArr[p3] = nAttr.getX(v);
        normArr[p3 + 1] = nAttr.getY(v);
        normArr[p3 + 2] = nAttr.getZ(v);
        uvArr[p2] = uAttr ? uAttr.getX(v) : 0;
        uvArr[p2 + 1] = uAttr ? uAttr.getY(v) : 0;
      }
      if (gk.index) {
        var ic = gk.index.count;
        var srcIdx = gk.index.array;
        for (var ii = 0; ii < ic; ii++) {
          idxArr[iOff + ii] = srcIdx[ii] + vOff;
        }
        iOff += ic;
      } else {
        for (var ni = 0; ni < vc; ni++) {
          idxArr[iOff + ni] = vOff + ni;
        }
        iOff += vc;
      }
      vOff += vc;
    }

    var merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
    merged.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    merged.setIndex(new THREE.BufferAttribute(idxArr, 1));
    return merged;
  }

  function createRoundedRectShape(THREE, w, h, radius) {
    var r = Math.min(radius, w * 0.46, h * 0.46);
    var hw = w * 0.5;
    var hh = h * 0.5;
    var s = new THREE.Shape();
    s.moveTo(-hw + r, -hh);
    s.lineTo(hw - r, -hh);
    s.quadraticCurveTo(hw, -hh, hw, -hh + r);
    s.lineTo(hw, hh - r);
    s.quadraticCurveTo(hw, hh, hw - r, hh);
    s.lineTo(-hw + r, hh);
    s.quadraticCurveTo(-hw, hh, -hw, hh - r);
    s.lineTo(-hw, -hh + r);
    s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
    return s;
  }

  function normalizePlanarUVs(geom, scaleU, scaleV, rotateTop90, offU, offV) {
    geom.computeBoundingBox();
    var bb = geom.boundingBox;
    var pos = geom.attributes.position;
    var norm = geom.attributes.normal;
    var uv = geom.attributes.uv;
    if (!pos || !uv) return geom;
    var sx = Math.max(0.001, bb.max.x - bb.min.x);
    var sy = Math.max(0.001, bb.max.y - bb.min.y);
    var sz = Math.max(0.001, bb.max.z - bb.min.z);
    var su = scaleU || 1.0;
    var sv = scaleV || 1.0;
    var ou = offU || 0.0;
    var ov = offV || 0.0;
    for (var i = 0; i < pos.count; i++) {
      var nx = norm ? Math.abs(norm.getX(i)) : 0;
      var ny = norm ? Math.abs(norm.getY(i)) : 1;
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);
      if (ny >= nx && ny >= 0.45) {
        var u0 = (x - bb.min.x) / sx;
        var v0 = (z - bb.min.z) / sz;
        if (rotateTop90) {
          uv.setXY(i, v0 * su + ou, u0 * sv + ov);
        } else {
          uv.setXY(i, u0 * su + ou, v0 * sv + ov);
        }
      } else if (nx >= 0.5) {
        uv.setXY(i, ((z - bb.min.z) / sz) * su + ou, ((y - bb.min.y) / sy) * sv + ov);
      } else {
        uv.setXY(i, ((x - bb.min.x) / sx) * su + ou, ((y - bb.min.y) / sy) * sv + ov);
      }
    }
    uv.needsUpdate = true;
    return geom;
  }

  function createBeveledSlabGeometry(THREE, w, d, thickness, cornerR, bevelSize, bevelSegs, uvScaleX, uvScaleZ, rotateTopUV90, uvOffU, uvOffV, curveSegs) {
    var bSegs = bevelSegs || 4;
    var cSegs = curveSegs || (bSegs <= 3 ? 6 : 12);
    var shape = createRoundedRectShape(THREE, w - bevelSize * 2.0, d - bevelSize * 2.0, Math.max(0.004, cornerR - bevelSize));
    var depth = Math.max(0.008, thickness - bevelSize * 2.0);
    var geom = new THREE.ExtrudeGeometry(shape, {
      depth: depth,
      bevelEnabled: true,
      bevelSegments: bSegs,
      steps: 1,
      bevelSize: bevelSize,
      bevelThickness: bevelSize,
      curveSegments: cSegs
    });
    geom.rotateX(-Math.PI * 0.5);
    geom.computeBoundingBox();
    var minY = geom.boundingBox.min.y;
    geom.translate(0, -minY, 0);
    geom.computeVertexNormals();
    return normalizePlanarUVs(geom, uvScaleX || 1.0, uvScaleZ || 1.0, !!rotateTopUV90, uvOffU || 0, uvOffV || 0);
  }

  function addContactAO(THREE, parent, mat, w, d, y, opacity) {
    var g = new THREE.PlaneGeometry(w, d);
    g.rotateX(-Math.PI * 0.5);
    var m = mat.clone();
    m.fog = false;
    m.toneMapped = false;
    if (typeof opacity === 'number') {
      m.opacity = opacity;
    }
    var mesh = new THREE.Mesh(g, m);
    mesh.position.y = y;
    mesh.renderOrder = 1;
    parent.add(mesh);
    return mesh;
  }

  // ---------------------------------------------------------------------------
  // ノート見開き曲面・机上定位置・連続接地ハイト関数 & 屋外中庭共通地形ハイト関数
  // ---------------------------------------------------------------------------
  var NOTEBOOK_LAYOUT = {
    spineX: 0.0,
    baseY: 0.145,
    pageWidth: 3.55,
    pageDepth: 4.45,
    rightCenterX: 1.88,
    leftCenterX: -1.88,
    archAmp: 0.095
  };

  var PEN_REST_LAYOUT = {
    x: 4.18,
    z: -0.18,
    yaw: -0.22,
    length: 0.95,
    width: 0.32,
    height: 0.085,
    saddleDepth: 0.032,
    saddleY: 0.053
  };

  var REAR_GROOVE_LAYOUT = {
    xMin: 0.15,
    xMax: 3.45,
    centerX: 1.80,
    z: -3.28,
    halfW: 0.17,
    depth: 0.038,
    bottomY: -0.038
  };

  function getRightPageSurfaceY(worldX, worldZ) {
    var localU = (worldX - 0.10) / NOTEBOOK_LAYOUT.pageWidth;
    localU = Math.max(0, Math.min(1, localU));
    var arch = Math.sin(Math.pow(localU, 0.72) * Math.PI) * NOTEBOOK_LAYOUT.archAmp;
    var zClamped = Math.max(-2.23, Math.min(2.23, worldZ));
    var zWave = Math.cos((zClamped / NOTEBOOK_LAYOUT.pageDepth) * Math.PI) * 0.012;
    return NOTEBOOK_LAYOUT.baseY + arch + zWave;
  }

  function getLeftPageSurfaceY(worldX, worldZ) {
    var localU = (-0.10 - worldX) / NOTEBOOK_LAYOUT.pageWidth;
    localU = Math.max(0, Math.min(1, localU));
    var arch = Math.sin(Math.pow(localU, 0.72) * Math.PI) * NOTEBOOK_LAYOUT.archAmp;
    var zClamped = Math.max(-2.23, Math.min(2.23, worldZ));
    var zWave = Math.cos((zClamped / NOTEBOOK_LAYOUT.pageDepth) * Math.PI) * 0.012;
    return NOTEBOOK_LAYOUT.baseY + arch + zWave;
  }

  /**
   * ノート面・表紙縁・机天板・奥の鉛筆溝を統合した連続高さ関数（ノート外浮遊バグの構造的根絶）
   */
  function getDeskOrPageSurfaceY(wx, wz) {
    if (wz >= -2.23 && wz <= 2.23) {
      if (wx >= 0.10 && wx <= 3.66) {
        return getRightPageSurfaceY(wx, wz);
      }
      if (wx >= -3.66 && wx <= -0.10) {
        return getLeftPageSurfaceY(wx, wz);
      }
      if (wx > -0.10 && wx < 0.10) {
        return NOTEBOOK_LAYOUT.baseY;
      }
    }
    if (wx >= -3.88 && wx <= 3.88 && wz >= -2.36 && wz <= 2.36) {
      return 0.079;
    }
    if (wx >= REAR_GROOVE_LAYOUT.xMin && wx <= REAR_GROOVE_LAYOUT.xMax) {
      var dzG = Math.abs(wz - REAR_GROOVE_LAYOUT.z);
      if (dzG < REAR_GROOVE_LAYOUT.halfW) {
        var endFade = 1.0;
        if (wx - REAR_GROOVE_LAYOUT.xMin < 0.14) endFade = (wx - REAR_GROOVE_LAYOUT.xMin) / 0.14;
        else if (REAR_GROOVE_LAYOUT.xMax - wx < 0.14) endFade = (REAR_GROOVE_LAYOUT.xMax - wx) / 0.14;
        return -REAR_GROOVE_LAYOUT.depth * endFade * Math.cos((dzG / REAR_GROOVE_LAYOUT.halfW) * Math.PI * 0.5);
      }
    }
    return 0.0;
  }

  function getCourtyardTerrainY(worldX, worldZ) {
    var u1 = 0.28 * Math.sin(worldX * 0.13 + 0.45) * Math.cos((worldZ + 17.5) * 0.16);
    var u2 = 0.15 * Math.cos(worldX * 0.07 - worldZ * 0.11);
    var rise = Math.max(0.0, (-13.5 - worldZ) * 0.032);
    return -3.62 + u1 + u2 + rise;
  }

  function getCourtyardPathZ(worldX) {
    return -12.85 + 1.15 * Math.sin(worldX * 0.115 + 0.52);
  }

  // ---------------------------------------------------------------------------
  // A. 主役1：鉛筆（6連スカラップ波形削り境界＋偏心丸み芯先＋自機封蝋冠／相手真鍮カシメ口金＆片減りゴム）
  // ---------------------------------------------------------------------------
  function evalRoundedHexRadius(theta) {
    var sector = Math.PI / 3.0;
    var halfSec = Math.PI / 6.0;
    var mod = ((theta % sector) + sector) % sector;
    var alpha = Math.abs(mod - halfSec);
    var a = 0.118;
    var rf = 0.014;
    var alphaTan = 0.4707054;
    if (alpha <= alphaTan) {
      return a / Math.cos(alpha);
    }
    var beta = halfSec - alpha;
    var dc = (a - rf) / 0.8660254037844386;
    var s = dc * Math.sin(beta);
    return dc * Math.cos(beta) + Math.sqrt(Math.max(0.0, rf * rf - s * s));
  }

  function buildScallopedPencilBodyGeometry(THREE, yTop, radSegsOpt, rScaleOpt, yLeadOpt, yScalBaseOpt) {
    var radSegs = radSegsOpt || 72;
    var rScale = rScaleOpt || 1.0;
    var coneRings = radSegsOpt ? 10 : 16;
    var shaftRings = radSegsOpt ? 12 : 24;
    var yLead = typeof yLeadOpt === 'number' ? yLeadOpt : (0.138 * rScale);
    var yScalMin = typeof yScalBaseOpt === 'number' ? yScalBaseOpt : (0.382 * rScale);
    var yScalAmp = 0.107 * rScale;

    var rHexArr = new Float32Array(radSegs + 1);
    var yScalArr = new Float32Array(radSegs + 1);
    for (var i = 0; i <= radSegs; i++) {
      var th = (i / radSegs) * Math.PI * 2.0;
      var rhRaw = evalRoundedHexRadius(th);
      rHexArr[i] = rhRaw * rScale;
      var normArch = (rhRaw - 0.118) / (0.13409 - 0.118);
      yScalArr[i] = yScalMin + yScalAmp * normArch;
    }

    var stride = radSegs + 1;
    var coneVertCount = (coneRings + 1) * stride;
    var shaftVertCount = (shaftRings + 1) * stride;
    var totalVerts = coneVertCount + shaftVertCount;

    var pos = new Float32Array(totalVerts * 3);
    var uv = new Float32Array(totalVerts * 2);
    var indices = [];
    var rLeadCollar = 0.044 * rScale;
    var rFlat = 0.118 * rScale;
    var rPeak = 0.13409 * rScale;

    for (var jc = 0; jc <= coneRings; jc++) {
      var tc = jc / coneRings;
      for (var ic = 0; ic <= radSegs; ic++) {
        var thetaC = (ic / radSegs) * Math.PI * 2.0;
        var ySc = yScalArr[ic];
        var y = yLead + tc * (ySc - yLead);

        var rCone;
        if (y <= yScalMin) {
          rCone = rLeadCollar + (rFlat - rLeadCollar) * ((y - yLead) / Math.max(0.0001, yScalMin - yLead));
        } else {
          var uArch = (y - yScalMin) / Math.max(0.0001, yScalAmp);
          rCone = rFlat + (rPeak - rFlat) * uArch;
        }
        if (rCone > rHexArr[ic]) rCone = rHexArr[ic];
        if (jc === coneRings) rCone = rHexArr[ic];

        var chatter = (jc > 0 && jc < coneRings) ? (0.0015 * rScale * Math.sin(18.0 * thetaC) * Math.sin(tc * Math.PI)) : 0.0;
        var eccX = 0.0025 * rScale * Math.max(0.0, 1.0 - (y - yLead) / (0.16 * rScale));
        var rFinal = rCone + chatter;

        var vi = jc * stride + ic;
        pos[vi * 3] = rFinal * Math.sin(thetaC) + eccX;
        pos[vi * 3 + 1] = y;
        pos[vi * 3 + 2] = rFinal * Math.cos(thetaC);
        uv[vi * 2] = ic / radSegs;
        uv[vi * 2 + 1] = tc;
      }
    }

    for (var jc2 = 0; jc2 < coneRings; jc2++) {
      for (var ic2 = 0; ic2 < radSegs; ic2++) {
        var a = jc2 * stride + ic2;
        var b = a + 1;
        var d = a + stride;
        var c = d + 1;
        indices.push(a, b, d, b, c, d);
      }
    }
    var coneIndexCount = indices.length;

    for (var js = 0; js <= shaftRings; js++) {
      var ts = js / shaftRings;
      var shapedT = ts < 0.25 ? (ts * 0.4) : (0.10 + (ts - 0.25) / 0.75 * 0.90);
      for (var is = 0; is <= radSegs; is++) {
        var thetaS = (is / radSegs) * Math.PI * 2.0;
        var yScS = yScalArr[is];
        var yS = yScS + shapedT * (yTop - yScS);
        var rS = rHexArr[is];

        var vs = coneVertCount + js * stride + is;
        pos[vs * 3] = rS * Math.sin(thetaS);
        pos[vs * 3 + 1] = yS;
        pos[vs * 3 + 2] = rS * Math.cos(thetaS);
        uv[vs * 2] = is / radSegs;
        uv[vs * 2 + 1] = shapedT;
      }
    }

    for (var js2 = 0; js2 < shaftRings; js2++) {
      for (var is2 = 0; is2 < radSegs; is2++) {
        var as = coneVertCount + js2 * stride + is2;
        var bs = as + 1;
        var ds = as + stride;
        var cs = ds + 1;
        indices.push(as, bs, ds, bs, cs, ds);
      }
    }
    var shaftIndexCount = indices.length - coneIndexCount;

    var geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geom.setIndex(indices);
    geom.clearGroups();
    geom.addGroup(0, coneIndexCount, 0);
    geom.addGroup(coneIndexCount, shaftIndexCount, 1);
    geom.computeVertexNormals();
    return geom;
  }

  function buildWornGraphiteTipGeometry(THREE, rScaleOpt, radSegsOpt) {
    var rScale = rScaleOpt || 1.0;
    var radSegs = radSegsOpt || 36;
    var rings = rScaleOpt ? 8 : 10;
    var stride = radSegs + 1;
    var pos = new Float32Array((rings + 1) * stride * 3);
    var uv = new Float32Array((rings + 1) * stride * 2);
    var indices = [];

    for (var j = 0; j <= rings; j++) {
      var t = j / rings;
      var y, r;
      if (j === 0) {
        y = 0.0;
        r = 0.0001 * rScale;
      } else if (t <= 0.25) {
        var ang = (t / 0.25) * (Math.PI * 0.42);
        r = Math.sin(ang) * 0.011 * rScale;
        y = (1.0 - Math.cos(ang)) * 0.009 * rScale;
      } else {
        var u = (t - 0.25) / 0.75;
        y = (0.009 * (1.0 - Math.cos(Math.PI * 0.42)) + u * (0.138 - 0.0068)) * rScale;
        r = (0.0106 + Math.pow(u, 0.94) * (0.044 - 0.0106)) * rScale;
      }
      if (j === rings) {
        y = 0.138 * rScale;
        r = 0.044 * rScale;
      }
      var eccX = 0.0025 * rScale;
      for (var i = 0; i <= radSegs; i++) {
        var th = (i / radSegs) * Math.PI * 2.0;
        var vi = j * stride + i;
        pos[vi * 3] = r * Math.sin(th) + eccX;
        pos[vi * 3 + 1] = y;
        pos[vi * 3 + 2] = r * Math.cos(th);
        uv[vi * 2] = i / radSegs;
        uv[vi * 2 + 1] = t;
      }
    }
    for (var j2 = 0; j2 < rings; j2++) {
      for (var i2 = 0; i2 < radSegs; i2++) {
        var a = j2 * stride + i2;
        var b = a + 1;
        var d = a + stride;
        var c = d + 1;
        indices.push(a, b, d, b, c, d);
      }
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(indices);
    g.computeVertexNormals();
    return g;
  }

  function buildCrimpedBrassFerruleGeometry(THREE) {
    var radSegs = 48;
    var rings = 24;
    var stride = radSegs + 1;
    var pos = new Float32Array((rings + 1) * stride * 3);
    var uv = new Float32Array((rings + 1) * stride * 2);
    var indices = [];

    for (var j = 0; j <= rings; j++) {
      var t = j / rings;
      var y = 2.28 + t * 0.28;
      var beadLow = Math.exp(-Math.pow((t - 0.14) / 0.065, 2)) * 0.0085;
      var beadHigh = Math.exp(-Math.pow((t - 0.86) / 0.065, 2)) * 0.0085;
      var g1 = Math.exp(-Math.pow((t - 0.41) / 0.025, 2));
      var g2 = Math.exp(-Math.pow((t - 0.50) / 0.025, 2));
      var g3 = Math.exp(-Math.pow((t - 0.59) / 0.025, 2));
      var knurlGroove = -(g1 + g2 + g3) * 0.0045;
      var crimpBand = Math.exp(-Math.pow((t - 0.26) / 0.055, 2)) + Math.exp(-Math.pow((t - 0.74) / 0.055, 2));

      for (var i = 0; i <= radSegs; i++) {
        var th = (i / radSegs) * Math.PI * 2.0;
        var cWave = Math.max(0.0, Math.cos(8.0 * th));
        var crimpDent = -0.0062 * Math.pow(cWave, 3.0) * crimpBand;
        var baseR = (j === 0) ? evalRoundedHexRadius(th) * 1.005 : 0.1325;
        var r = baseR + beadLow + beadHigh + knurlGroove + crimpDent;

        var vi = j * stride + i;
        pos[vi * 3] = r * Math.sin(th);
        pos[vi * 3 + 1] = y;
        pos[vi * 3 + 2] = r * Math.cos(th);
        uv[vi * 2] = i / radSegs;
        uv[vi * 2 + 1] = t;
      }
    }
    for (var j2 = 0; j2 < rings; j2++) {
      for (var i2 = 0; i2 < radSegs; i2++) {
        var a = j2 * stride + i2;
        var b = a + 1;
        var d = a + stride;
        var c = d + 1;
        indices.push(a, b, d, b, c, d);
      }
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(indices);
    g.computeVertexNormals();
    return g;
  }

  function buildSlantedWornTailEraserGeometry(THREE) {
    var radSegs = 36;
    var rings = 12;
    var stride = radSegs + 1;
    var pos = new Float32Array((rings + 1) * stride * 3);
    var uv = new Float32Array((rings + 1) * stride * 2);
    var indices = [];

    for (var j = 0; j <= rings; j++) {
      var t = j / rings;
      for (var i = 0; i <= radSegs; i++) {
        var th = (i / radSegs) * Math.PI * 2.0;
        var sx = Math.sin(th);
        var cz = Math.cos(th);
        var wearBias = 0.5 + 0.5 * (sx * 0.78 - cz * 0.62);
        var maxH = 0.132 - wearBias * 0.056;
        var domeT = t < 0.55 ? (t / 0.55) : 1.0;
        var capAng = t < 0.55 ? 0.0 : ((t - 0.55) / 0.45) * (Math.PI * 0.5);
        var r = 0.125 * Math.cos(capAng) * (1.0 - wearBias * 0.05 * t);
        if (j === rings) r = 0.0001;
        var y = 2.555 + (domeT * 0.58 + Math.sin(capAng) * 0.42) * maxH;

        var vi = j * stride + i;
        pos[vi * 3] = r * sx;
        pos[vi * 3 + 1] = y;
        pos[vi * 3 + 2] = r * cz;
        uv[vi * 2] = i / radSegs;
        uv[vi * 2 + 1] = 1.0 - (0.30 + wearBias * 0.65 * t);
      }
    }
    for (var j2 = 0; j2 < rings; j2++) {
      for (var i2 = 0; i2 < radSegs; i2++) {
        var a = j2 * stride + i2;
        var b = a + 1;
        var d = a + stride;
        var c = d + 1;
        indices.push(a, b, d, b, c, d);
      }
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(indices);
    g.computeVertexNormals();
    return g;
  }

  function createPencilToolGroup(THREE, mats, isPlayer) {
    var root = new THREE.Group();
    var tiltGroup = new THREE.Group();
    root.add(tiltGroup);

    var tipGeom = buildWornGraphiteTipGeometry(THREE);
    var tipMesh = new THREE.Mesh(tipGeom, isPlayer ? mats.playerGraphite : mats.foeGraphite);
    tipMesh.castShadow = true;
    tiltGroup.add(tipMesh);

    var yTop = isPlayer ? 2.62 : 2.28;
    var bodyGeom = buildScallopedPencilBodyGeometry(THREE, yTop);
    var bodyMat = isPlayer ? mats.playerPencilBody : mats.foePencilBody;
    var bodyMesh = new THREE.Mesh(bodyGeom, [mats.cedarCone, bodyMat]);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    tiltGroup.add(bodyMesh);

    if (isPlayer) {
      var crownPts = [];
      for (var c = 0; c <= 16; c++) {
        var tc = c / 16;
        var yC = 2.618 + tc * 0.382;
        var rC;
        if (tc < 0.42) {
          rC = 0.128 + Math.sin(tc / 0.42 * Math.PI) * 0.004;
        } else {
          var ang = ((tc - 0.42) / 0.58) * (Math.PI * 0.5);
          rC = Math.max(0.0002, Math.cos(ang) * 0.128);
        }
        crownPts.push(new THREE.Vector2(rC, yC));
      }
      var crownMesh = new THREE.Mesh(new THREE.LatheGeometry(crownPts, 36), mats.playerCrownIvory);
      crownMesh.castShadow = true;
      tiltGroup.add(crownMesh);

      var ringOffsets = [2.645, 2.715];
      for (var rIdx = 0; rIdx < ringOffsets.length; rIdx++) {
        var gRingPts = [
          new THREE.Vector2(0.127, ringOffsets[rIdx] - 0.016),
          new THREE.Vector2(0.133, ringOffsets[rIdx] - 0.008),
          new THREE.Vector2(0.133, ringOffsets[rIdx] + 0.008),
          new THREE.Vector2(0.127, ringOffsets[rIdx] + 0.016)
        ];
        var gRing = new THREE.Mesh(new THREE.LatheGeometry(gRingPts, 36), mats.ferruleBrassMetal);
        gRing.castShadow = true;
        tiltGroup.add(gRing);
      }
    } else {
      var ferMesh = new THREE.Mesh(buildCrimpedBrassFerruleGeometry(THREE), mats.ferruleBrassMetal);
      ferMesh.castShadow = true;
      tiltGroup.add(ferMesh);

      var capMesh = new THREE.Mesh(buildSlantedWornTailEraserGeometry(THREE), mats.pinkCapRubber);
      capMesh.castShadow = true;
      tiltGroup.add(capMesh);
    }

    return {
      group: root,
      tiltGroup: tiltGroup,
      totalLength: isPlayer ? 3.00 : 2.68,
      hexRadius: 0.118
    };
  }

  // ---------------------------------------------------------------------------
  // B. 主役2：消しゴム（偏摩耗ウェッジ曲面ゴム本体 ＋ 中空サムノッチ厚紙スリーブ）
  // ---------------------------------------------------------------------------
  function buildWornEraserRubberGeometry(THREE, isPlayer) {
    var width = 0.56;
    var length = isPlayer ? 1.02 : 0.92;
    var thick = 0.27;
    var geom = new THREE.BoxGeometry(width, thick, length, 24, 14, 36);
    var pos = geom.attributes.position;
    var uv = geom.attributes.uv;

    var hw = width * 0.5;
    var hh = thick * 0.5;
    var hl = length * 0.5;
    var skewTilt = isPlayer ? 0.024 : -0.030;
    var baseCenterY = hh + 0.022;
    var zOffset = 0.04;

    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);

      var s = (hl - z) / length;
      var wearZone = s > 0.54 ? (s - 0.54) / 0.46 : 0.0;
      var wearCurve = wearZone * wearZone * (3.0 - 2.0 * wearZone);

      var rCorner = 0.040 + 0.095 * wearCurve;
      if (rCorner > hh * 0.92) rCorner = hh * 0.92;

      var cx = Math.max(-hw + rCorner, Math.min(hw - rCorner, x));
      var cy = Math.max(-hh + rCorner, Math.min(hh - rCorner, y));
      var cz = Math.max(-hl + rCorner, Math.min(hl - rCorner, z));

      var dx = x - cx, dy = y - cy, dz = z - cz;
      var dLen = Math.sqrt(dx * dx + dy * dy + dz * dz);
      var rx = x, ry = y, rz = z;
      if (dLen > 1e-6) {
        var inv = rCorner / dLen;
        rx = cx + dx * inv;
        ry = cy + dy * inv;
        rz = cz + dz * inv;
      }

      var nx = rx / hw;
      var lateralWear = (nx * skewTilt) * wearZone * 1.35;
      var thickRatio = 1.0 - 0.445 * Math.pow(wearZone, 1.35);
      var centerLift = 0.026 * Math.pow(wearZone, 1.5) + lateralWear * 0.5;
      var finalY = baseCenterY + ry * thickRatio + centerLift;
      var widthRatio = 1.0 - 0.08 * Math.pow(wearZone, 1.6) - Math.max(0.0, nx * (isPlayer ? 1 : -1)) * 0.045 * wearZone;
      var finalX = rx * widthRatio;
      var finalZ = rz + zOffset;

      pos.setXYZ(i, finalX, finalY, finalZ);
      uv.setXY(i, (finalX / width) + 0.5, 1.0 - Math.max(0.0, Math.min(1.0, s)));
    }

    pos.needsUpdate = true;
    uv.needsUpdate = true;
    return computeSmoothNormalsByPosition(geom);
  }

  function buildHollowNotchedSleeveGeometry(THREE, sleeveLen) {
    var inHW = 0.56 * 0.5 + 0.006;
    var inHH = 0.27 * 0.5 + 0.006;
    var rIn = 0.046;
    var wallT = 0.016;
    var centerY = 0.022 + 0.27 * 0.5;

    var segP = 72;
    var segZ = 18;
    var cxIn = new Float32Array(segP + 1);
    var cyIn = new Float32Array(segP + 1);
    var nxArr = new Float32Array(segP + 1);
    var nyArr = new Float32Array(segP + 1);
    var cxOut = new Float32Array(segP + 1);
    var cyOut = new Float32Array(segP + 1);

    var coreW = inHW - rIn;
    var coreH = inHH - rIn;

    for (var ip = 0; ip <= segP; ip++) {
      var ang = (ip / segP) * Math.PI * 2.0;
      var dirX = -Math.sin(ang);
      var dirY = Math.cos(ang);
      var absX = Math.abs(dirX), absY = Math.abs(dirY);
      var tx = dirX * inHW * 1.35;
      var ty = dirY * inHH * 1.35;
      var clampX = Math.max(-coreW, Math.min(coreW, tx));
      var clampY = Math.max(-coreH, Math.min(coreH, ty));
      var ddx = tx - clampX, ddy = ty - clampY;
      var dl = Math.sqrt(ddx * ddx + ddy * ddy);
      var onx, ony;
      if (dl > 1e-6) {
        onx = ddx / dl; ony = ddy / dl;
      } else {
        onx = absX > absY ? (dirX < 0 ? -1 : 1) : 0;
        ony = absX > absY ? 0 : (dirY < 0 ? -1 : 1);
      }
      var px = clampX + onx * rIn;
      var py = clampY + ony * rIn;
      var seamStep = (ony < -0.8 && px > -0.075 && px < 0.095) ? 0.004 : 0.0;
      var effT = wallT + seamStep;

      cxIn[ip] = px;
      cyIn[ip] = centerY + py;
      nxArr[ip] = onx;
      nyArr[ip] = ony;
      cxOut[ip] = px + onx * effT;
      cyOut[ip] = centerY + py + ony * effT;
    }

    var zBack = 0.51;
    var zFrontBase = zBack - sleeveLen;
    var stride = segP + 1;
    var shellVerts = (segZ + 1) * stride;
    var rimVerts = 2 * stride;
    var totalVerts = shellVerts * 2 + rimVerts * 2;
    var pos = new Float32Array(totalVerts * 3);
    var uv = new Float32Array(totalVerts * 2);
    var indices = [];

    function frontEdgeZ(ip) {
      var x = cxOut[ip];
      var ny = nyArr[ip];
      var halfNotchW = 0.14;
      if (Math.abs(ny) > 0.65 && Math.abs(x) < halfNotchW) {
        var u = x / halfNotchW;
        return zFrontBase + Math.sqrt(Math.max(0.0, 1.0 - u * u)) * 0.11;
      }
      return zFrontBase;
    }

    for (var jz = 0; jz <= segZ; jz++) {
      var tz = jz / segZ;
      for (var ip2 = 0; ip2 <= segP; ip2++) {
        var zF = frontEdgeZ(ip2);
        var zVal = zF + tz * (zBack - zF);
        var uVal = ip2 / segP;
        var vo = jz * stride + ip2;
        pos[vo * 3] = cxOut[ip2]; pos[vo * 3 + 1] = cyOut[ip2]; pos[vo * 3 + 2] = zVal;
        uv[vo * 2] = uVal; uv[vo * 2 + 1] = tz;

        var vi = shellVerts + vo;
        pos[vi * 3] = cxIn[ip2]; pos[vi * 3 + 1] = cyIn[ip2]; pos[vi * 3 + 2] = zVal;
        uv[vi * 2] = uVal; uv[vi * 2 + 1] = tz;
      }
    }

    for (var jz2 = 0; jz2 < segZ; jz2++) {
      for (var ip3 = 0; ip3 < segP; ip3++) {
        var ao = jz2 * stride + ip3;
        var bo = ao + 1, d_o = ao + stride, co = d_o + 1;
        indices.push(ao, bo, d_o, bo, co, d_o);

        var ai = shellVerts + ao;
        var bi = ai + 1, di = ai + stride, ci = di + 1;
        indices.push(ai, di, bi, bi, di, ci);
      }
    }

    var frontRimBase = shellVerts * 2;
    for (var ip4 = 0; ip4 <= segP; ip4++) {
      var zFr = frontEdgeZ(ip4);
      var vOutF = frontRimBase + ip4;
      var vInF = frontRimBase + stride + ip4;
      pos[vOutF * 3] = cxOut[ip4]; pos[vOutF * 3 + 1] = cyOut[ip4]; pos[vOutF * 3 + 2] = zFr;
      pos[vInF * 3] = cxIn[ip4];   pos[vInF * 3 + 1] = cyIn[ip4];   pos[vInF * 3 + 2] = zFr;
      uv[vOutF * 2] = ip4 / segP; uv[vOutF * 2 + 1] = 0.01;
      uv[vInF * 2] = ip4 / segP;  uv[vInF * 2 + 1] = 0.01;
    }
    for (var ip5 = 0; ip5 < segP; ip5++) {
      var fo0 = frontRimBase + ip5, fo1 = fo0 + 1, fi0 = fo0 + stride, fi1 = fi0 + 1;
      indices.push(fo0, fi0, fo1, fo1, fi0, fi1);
    }

    var backRimBase = frontRimBase + rimVerts;
    for (var ip6 = 0; ip6 <= segP; ip6++) {
      var vOutB = backRimBase + ip6;
      var vInB = backRimBase + stride + ip6;
      pos[vOutB * 3] = cxOut[ip6]; pos[vOutB * 3 + 1] = cyOut[ip6]; pos[vOutB * 3 + 2] = zBack;
      pos[vInB * 3] = cxIn[ip6];   pos[vInB * 3 + 1] = cyIn[ip6];   pos[vInB * 3 + 2] = zBack;
      uv[vOutB * 2] = ip6 / segP; uv[vOutB * 2 + 1] = 0.99;
      uv[vInB * 2] = ip6 / segP;  uv[vInB * 2 + 1] = 0.99;
    }
    for (var ip7 = 0; ip7 < segP; ip7++) {
      var bo0 = backRimBase + ip7, bo1 = bo0 + 1, bi0 = bo0 + stride, bi1 = bi0 + 1;
      indices.push(bo0, bo1, bi0, bo1, bi1, bo0);
    }

    var geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    return geom;
  }

  function createEraserToolGroup(THREE, mats, isPlayer) {
    var root = new THREE.Group();
    var tiltGroup = new THREE.Group();
    root.add(tiltGroup);

    var rubberGeom = buildWornEraserRubberGeometry(THREE, isPlayer);
    var rubberMesh = new THREE.Mesh(rubberGeom, mats.eraserRubber);
    rubberMesh.castShadow = true;
    rubberMesh.receiveShadow = true;
    tiltGroup.add(rubberMesh);

    var sleeveGeom = buildHollowNotchedSleeveGeometry(THREE, isPlayer ? 0.62 : 0.56);
    var sleeveMesh = new THREE.Mesh(sleeveGeom, isPlayer ? mats.playerEraserSleeve : mats.foeEraserSleeve);
    sleeveMesh.castShadow = true;
    sleeveMesh.receiveShadow = true;
    tiltGroup.add(sleeveMesh);

    return {
      group: root,
      tiltGroup: tiltGroup,
      tipLocalZ: isPlayer ? -0.46 : -0.41,
      tipLocalY: 0.105
    };
  }

  // ---------------------------------------------------------------------------
  // C. 消しカス3形状
  // ---------------------------------------------------------------------------
  function createCurledCrumbGeometry(THREE) {
    var curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.052, 0.010, -0.022),
      new THREE.Vector3(-0.018, 0.028, 0.024),
      new THREE.Vector3(0.022, 0.024, 0.014),
      new THREE.Vector3(0.048, 0.012, -0.020),
      new THREE.Vector3(0.028, 0.018, -0.032)
    ]);
    return new THREE.TubeGeometry(curve, 14, 0.0135, 7, false);
  }

  function createFlattenedPelletCrumbGeometry(THREE) {
    var g = new THREE.IcosahedronGeometry(0.026, 1);
    var pos = g.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      var n = 0.72 + 0.56 * hash3(x * 40, y * 40, z * 40, 3101);
      pos.setXYZ(i, x * 1.35 * n, y * 0.52 * n + 0.012, z * 1.05 * n);
    }
    g.computeVertexNormals();
    return g;
  }

  function createTwistedChunkCrumbGeometry(THREE) {
    var curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.032, 0.014, 0.016),
      new THREE.Vector3(0.0, 0.026, -0.012),
      new THREE.Vector3(0.034, 0.015, 0.015)
    ]);
    var g = new THREE.TubeGeometry(curve, 10, 0.017, 7, false);
    var pos = g.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      pos.setXYZ(i, x, y * (0.85 + 0.25 * Math.sin(x * 65.0)), z * (0.85 + 0.25 * Math.cos(x * 55.0)));
    }
    g.computeVertexNormals();
    return g;
  }

  // ---------------------------------------------------------------------------
  // D. 盤面筆跡（紙面密着扁平リボン断面 ySquash=0.26 ＋ 始終端12%筆抜きテーパー 1.0→0.25）
  // ---------------------------------------------------------------------------
  function buildPaperRibbonStrokeGeometry(THREE, curve, tubularSegs, radius, radialSegs, ySquash, taperFrac) {
    var tSegs = tubularSegs || 32;
    var rSegs = radialSegs || 8;
    var squash = typeof ySquash === 'number' ? ySquash : 0.26;
    var tFrac = typeof taperFrac === 'number' ? taperFrac : 0.12;
    var geom = new THREE.TubeGeometry(curve, tSegs, radius, rSegs, false);
    var pos = geom.attributes.position;
    var centers = curve.getSpacedPoints(tSegs);
    var stride = rSegs + 1;

    for (var j = 0; j <= tSegs; j++) {
      var t = j / tSegs;
      var taper = 1.0;
      if (tFrac > 0.0) {
        if (t < tFrac) {
          var u0 = t / tFrac;
          taper = 0.25 + 0.75 * (u0 * (2.0 - u0));
        } else if (t > 1.0 - tFrac) {
          var u1 = (1.0 - t) / tFrac;
          taper = 0.25 + 0.75 * (u1 * (2.0 - u1));
        }
      }
      var c = centers[j];
      for (var i = 0; i < stride; i++) {
        var vi = j * stride + i;
        var dx = (pos.getX(vi) - c.x) * taper;
        var dy = (pos.getY(vi) - c.y) * squash * taper;
        var dz = (pos.getZ(vi) - c.z) * taper;
        pos.setXYZ(vi, c.x + dx, c.y + dy, c.z + dz);
      }
    }
    pos.needsUpdate = true;
    geom.computeVertexNormals();
    geom.strokeCurve = curve;
    return geom;
  }

  function createHandDrawnOGeometry(THREE, radius, seedOffset, surfaceYFn, centerX, centerZ) {
    var pts = [];
    var segs = 44;
    var base = surfaceYFn ? surfaceYFn(centerX, centerZ) : 0;
    for (var i = 0; i <= segs; i++) {
      var t = i / segs;
      // 描き終わりが少し重なる手描き円 (2.06 * PI)
      var ang = t * Math.PI * 2.06 + 0.35;
      var wobble = 1.0 + 0.055 * Math.sin(ang * 3.0 + seedOffset) + 0.035 * Math.cos(ang * 5.0 - seedOffset * 1.7);
      var spiralShift = (t - 0.5) * 0.028;
      var lx = Math.cos(ang) * radius * wobble + spiralShift;
      var lz = Math.sin(ang) * radius * (2.0 - wobble) * 0.96;
      var wy = surfaceYFn ? (surfaceYFn(centerX + lx, centerZ + lz) - base) : 0;
      pts.push(new THREE.Vector3(lx, wy + 0.0028, lz));
    }
    var curve = new THREE.CatmullRomCurve3(pts, false);
    return buildPaperRibbonStrokeGeometry(THREE, curve, 48, 0.036, 8, 0.26, 0.12);
  }

  function createHandDrawnXStrokes(THREE, halfSpan, seedOffset, surfaceYFn, centerX, centerZ) {
    function buildStroke(x0, z0, x1, z1, bend) {
      var xm = (x0 + x1) * 0.5 + bend;
      var zm = (z0 + z1) * 0.5 - bend * 0.7;
      var base = surfaceYFn ? surfaceYFn(centerX, centerZ) : 0;
      var y0 = surfaceYFn ? (surfaceYFn(centerX + x0, centerZ + z0) - base) : 0;
      var ym = surfaceYFn ? (surfaceYFn(centerX + xm, centerZ + zm) - base) : 0;
      var y1 = surfaceYFn ? (surfaceYFn(centerX + x1, centerZ + z1) - base) : 0;
      var curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(x0, y0 + 0.0028, z0),
        new THREE.Vector3(xm, ym + 0.0034, zm),
        new THREE.Vector3(x1, y1 + 0.0028, z1)
      ]);
      return buildPaperRibbonStrokeGeometry(THREE, curve, 24, 0.035, 8, 0.26, 0.12);
    }
    return [
      buildStroke(-halfSpan, -halfSpan, halfSpan, halfSpan, 0.025 * Math.sin(seedOffset + 1.1)),
      buildStroke(halfSpan, -halfSpan, -halfSpan, halfSpan, -0.025 * Math.cos(seedOffset + 2.3))
    ];
  }

  function createBlackoutScribbleGeometry(THREE, span, seedOffset, surfaceYFn, centerX, centerZ) {
    var pts = [];
    var zigCount = 9;
    var base = surfaceYFn ? surfaceYFn(centerX, centerZ) : 0;
    for (var i = 0; i <= zigCount; i++) {
      var t = i / zigCount;
      var z = -span + t * span * 2.0;
      var dir = (i & 1) ? 1 : -1;
      var x = dir * span * (0.82 + 0.16 * Math.sin(i * 2.1 + seedOffset));
      var wy = surfaceYFn ? (surfaceYFn(centerX + x, centerZ + z) - base) : 0;
      pts.push(new THREE.Vector3(x, wy + 0.0038, z));
    }
    var curve = new THREE.CatmullRomCurve3(pts, false);
    return buildPaperRibbonStrokeGeometry(THREE, curve, 64, 0.064, 8, 0.26, 0.12);
  }

  function createTornPaperRuptureGroup(THREE, mats, radius) {
    var g = new THREE.Group();
    var rimPts = [
      new THREE.Vector2(0.001, -0.022),
      new THREE.Vector2(radius * 0.58, -0.018),
      new THREE.Vector2(radius * 0.84, 0.036),
      new THREE.Vector2(radius * 1.05, 0.006)
    ];
    var craterGeom = new THREE.LatheGeometry(rimPts, 28);
    var pos = craterGeom.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
      var ang = Math.atan2(vz, vx);
      var rad = Math.hypot(vx, vz);
      if (rad > radius * 0.45) {
        var jag = 1.0 + 0.14 * Math.sin(ang * 7.0) + 0.09 * Math.cos(ang * 11.0);
        pos.setXYZ(i, vx * jag, vy + (vy > 0 ? 0.012 * Math.sin(ang * 9.0) : 0), vz * jag);
      }
    }
    craterGeom.computeVertexNormals();
    var rimMesh = new THREE.Mesh(craterGeom, mats.notebookPaper);
    rimMesh.castShadow = true;
    rimMesh.receiveShadow = true;
    g.add(rimMesh);

    var corePts = [
      new THREE.Vector2(0.001, -0.010),
      new THREE.Vector2(radius * 0.62, -0.008),
      new THREE.Vector2(radius * 0.68, 0.002)
    ];
    var coreMesh = new THREE.Mesh(new THREE.LatheGeometry(corePts, 24), mats.blackoutGraphite);
    g.add(coreMesh);
    return g;
  }

  // ---------------------------------------------------------------------------
  // E. 湾曲紙束・削り出し鉛筆溝付き最奥天板・鞍型木製筆置き枕・観葉植物折り目葉
  // ---------------------------------------------------------------------------
  function buildArchedPaperStackGeometry(THREE, isRight) {
    var w = NOTEBOOK_LAYOUT.pageWidth;
    var d = NOTEBOOK_LAYOUT.pageDepth;
    var baseBottomY = 0.078;
    var baseTopY = NOTEBOOK_LAYOUT.baseY - 0.006;
    var cx = isRight ? NOTEBOOK_LAYOUT.rightCenterX : NOTEBOOK_LAYOUT.leftCenterX;

    var geom = new THREE.BoxGeometry(w, 1.0, d, 28, 4, 24);
    var pos = geom.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var lx = pos.getX(i);
      var ly = pos.getY(i) + 0.5;
      var lz = pos.getZ(i);
      var wx = cx + lx;
      var surfY = isRight ? getRightPageSurfaceY(wx, lz) : getLeftPageSurfaceY(wx, lz);
      var topY = baseTopY + (surfY - NOTEBOOK_LAYOUT.baseY) * 0.75;
      pos.setY(i, baseBottomY + ly * (topY - baseBottomY));
    }
    pos.needsUpdate = true;
    geom.computeVertexNormals();
    return geom;
  }

  /**
   * 相手陣地の削り出し鉛筆溝（凹曲面トラフ: x ∈ [0.15, 3.45], world z = -3.28, 幅 0.34, 深さ 0.038）を
   * 一体成形した最奥無垢板 (plank 0) ジオメトリ（非ラップUV 0.02..0.98）
   */
  function buildGroovedRearPlankGeometry(THREE, w, d, thickness, grooveWorldZ, plankWorldZMid) {
    var geom = new THREE.BoxGeometry(w, thickness, d, 84, 3, 28);
    geom.translate(0, thickness * 0.5, 0);
    var pos = geom.attributes.position;
    var hw = w * 0.5;
    var hd = d * 0.5;
    var localGrooveZ = grooveWorldZ - plankWorldZMid;
    var gHalfW = REAR_GROOVE_LAYOUT.halfW;

    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);

      // 外周エッジの微小面取り (bevel 0.014)
      if (y > thickness - 0.03) {
        var edgeDistX = hw - Math.abs(x);
        var edgeDistZ = hd - Math.abs(z);
        var minEdge = Math.min(edgeDistX, edgeDistZ);
        if (minEdge < 0.022) {
          y -= (0.022 - minEdge) * 0.58;
        }

        // 削り出し凹曲面鉛筆溝
        if (x >= REAR_GROOVE_LAYOUT.xMin - 0.02 && x <= REAR_GROOVE_LAYOUT.xMax + 0.02) {
          var dz = Math.abs(z - localGrooveZ);
          if (dz < gHalfW) {
            var endT = 1.0;
            if (x - REAR_GROOVE_LAYOUT.xMin < 0.14) {
              endT = Math.max(0.0, (x - REAR_GROOVE_LAYOUT.xMin + 0.02) / 0.16);
              endT = endT * endT * (3.0 - 2.0 * endT);
            } else if (REAR_GROOVE_LAYOUT.xMax - x < 0.14) {
              endT = Math.max(0.0, (REAR_GROOVE_LAYOUT.xMax - x + 0.02) / 0.16);
              endT = endT * endT * (3.0 - 2.0 * endT);
            }
            var profile = Math.cos((dz / gHalfW) * Math.PI * 0.5);
            y -= REAR_GROOVE_LAYOUT.depth * endT * Math.pow(profile, 0.85);
          }
        }
      }
      pos.setXYZ(i, x, y, z);
    }
    pos.needsUpdate = true;
    geom.computeVertexNormals();
    return normalizePlanarUVs(geom, 0.96, 0.94, false, 0.02, 0.03);
  }

  /**
   * 自分陣地の無垢材ペントレイ／筆置き枕（0.95 × 0.32 × 0.085, 中央に深さ 0.032 の鞍型くぼみ）
   */
  function buildSaddlePenRestGeometry(THREE) {
    var w = PEN_REST_LAYOUT.length;
    var h = PEN_REST_LAYOUT.height;
    var d = PEN_REST_LAYOUT.width;
    var geom = new THREE.BoxGeometry(w, h, d, 28, 4, 14);
    geom.translate(0, h * 0.5, 0);
    var pos = geom.attributes.position;
    var hw = w * 0.5;
    var hd = d * 0.5;

    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);

      // 角丸面取り
      var cx = Math.max(-hw + 0.045, Math.min(hw - 0.045, x));
      var cz = Math.max(-hd + 0.045, Math.min(hd - 0.045, z));
      var dx = x - cx, dz = z - cz;
      var rad = Math.sqrt(dx * dx + dz * dz);
      if (rad > 0.045) {
        var s = 0.045 / rad;
        x = cx + dx * s;
        z = cz + dz * s;
      }

      if (y > h * 0.45) {
        var topFrac = (y - h * 0.45) / (h * 0.55);
        // 上縁丸め
        var rimDist = Math.min(hw - Math.abs(x), hd - Math.abs(z));
        if (rimDist < 0.032) {
          y -= (0.032 - rimDist) * 0.48 * topFrac;
        }
        // 中央の滑らかな鞍型サドル凹み (深さ 0.032 -> 中央高さ 0.053)
        var uSaddle = Math.abs(x) / (hw * 0.76);
        if (uSaddle < 1.0) {
          var saddleDip = Math.cos(uSaddle * Math.PI * 0.5);
          saddleDip = saddleDip * saddleDip;
          // 鉛筆が転がり落ちないよう前後方向にも緩やかな窪みをつける
          var zCradle = 0.78 + 0.22 * Math.cos((z / hd) * Math.PI * 0.5);
          y -= PEN_REST_LAYOUT.saddleDepth * saddleDip * zCradle * topFrac;
        }
      }
      pos.setXYZ(i, x, y, z);
    }
    pos.needsUpdate = true;
    computeSmoothNormalsByPosition(geom);
    return normalizePlanarUVs(geom, 0.42, 0.28, false, 0.24, 0.34);
  }

  /**
   * 観葉植物のパラメトリックハート〜卵形葉（20×10分割、中央主脈V字折り目＋先端しなり垂れ）
   */
  function buildFoldedOvateLeafGeometry(THREE) {
    var segU = 10;
    var segV = 20;
    var verts = (segV + 1) * (segU + 1);
    var pos = new Float32Array(verts * 3);
    var uv = new Float32Array(verts * 2);
    var indices = [];

    for (var j = 0; j <= segV; j++) {
      var v = j / segV; // 0 = 葉柄付け根, 1 = 鋭い葉先
      // 付け根が少しハート型に張り出し先端が尖る卵形幅エンベロープ
      var widthEnv = Math.sin(Math.pow(v, 0.62) * Math.PI) * (1.08 - 0.24 * v);
      var baseNotch = v < 0.14 ? -Math.cos((v / 0.14) * Math.PI * 0.5) * 0.022 : 0.0;
      var zLen = v * 0.29 + baseNotch;
      var archY = Math.sin(v * Math.PI) * 0.034 - v * v * 0.068;

      for (var i = 0; i <= segU; i++) {
        var uNorm = (i / segU) * 2.0 - 1.0; // -1..+1
        var absU = Math.abs(uNorm);
        var x = uNorm * 0.125 * widthEnv;
        // 中央主脈に沿ったV字の折り目と葉縁の緩やかな丸み
        var vFold = absU * 0.024 * widthEnv - absU * absU * 0.011 * widthEnv;
        var vi = j * (segU + 1) + i;
        pos[vi * 3] = x;
        pos[vi * 3 + 1] = archY + vFold;
        pos[vi * 3 + 2] = zLen - absU * absU * (v < 0.16 ? 0.018 * (1.0 - v / 0.16) : 0.0);
        uv[vi * 2] = 0.5 + uNorm * 0.45 * widthEnv;
        uv[vi * 2 + 1] = v;
      }
    }

    for (var j2 = 0; j2 < segV; j2++) {
      for (var i2 = 0; i2 < segU; i2++) {
        var a = j2 * (segU + 1) + i2;
        var b = a + 1, d = a + (segU + 1), c = d + 1;
        indices.push(a, d, b, b, d, c);
      }
    }

    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(indices);
    g.computeVertexNormals();
    return g;
  }

  // ---------------------------------------------------------------------------
  // F. 屋外樹木3アーキタイプ多段分岐幹 ＋ 球面ベント法線付き交差アルファ葉房ブーケ ＋ 低木・草穂
  // ---------------------------------------------------------------------------
  function addTaperedBranchTube(THREE, parts, pts, rStart, rEnd, tubSegs, radSegs, rootFluteAmp) {
    var curve = new THREE.CatmullRomCurve3(pts);
    var tube = new THREE.TubeGeometry(curve, tubSegs, 1.0, radSegs, false);
    var tp = tube.attributes.position;
    var centers = curve.getSpacedPoints(tubSegs);
    var stride = radSegs + 1;

    for (var j = 0; j <= tubSegs; j++) {
      var t = j / tubSegs;
      var c = centers[j];
      var flare = (rootFluteAmp && t < 0.30) ? Math.pow((0.30 - t) / 0.30, 1.8) * rootFluteAmp : 0.0;
      var rad = rStart + (rEnd - rStart) * Math.pow(t, 0.85) + flare;
      for (var i = 0; i < stride; i++) {
        var vi = j * stride + i;
        var ang = (i / radSegs) * Math.PI * 2.0;
        var flute = (rootFluteAmp && t < 0.34) ? (1.0 + 0.17 * Math.cos(5.0 * ang) * (1.0 - t / 0.34)) : 1.0;
        var s = rad * flute;
        tp.setXYZ(
          vi,
          c.x + (tp.getX(vi) - c.x) * s,
          c.y + (tp.getY(vi) - c.y) * s,
          c.z + (tp.getZ(vi) - c.z) * s
        );
      }
    }
    tube.computeVertexNormals();
    parts.push(tube);
    return curve;
  }

  /**
   * 3種類の多段分岐樹形（主幹→第1枝→第2枝→細枝）と、実際の枝先・枝中腹に吸着する葉房アンカー配列を生成
   * - archetypeId 0: 広葉高木・ケヤキ型（箒状4主枝→12第2枝→14細枝、アンカー22個）
   * - archetypeId 1: 中庭落葉樹・サクラ/クスノキ型（うねり幹→非対称段状4主枝→10第2枝→12細枝、アンカー21個）
   * - archetypeId 2: 株立ち庭木・ヤマボウシ型（3本株立ち主幹→9第2枝→12細枝、アンカー21個）
   */
  function buildDetailedTreeSkeletonGeometry(THREE, archetypeId) {
    var parts = [];
    var anchors = [];

    function pushAnchor(pt, dir, scale, droop) {
      var len = Math.max(0.001, Math.sqrt(dir.x * dir.x + dir.y * dir.y + dir.z * dir.z));
      anchors.push({
        x: pt.x, y: pt.y, z: pt.z,
        dx: dir.x / len, dy: dir.y / len, dz: dir.z / len,
        scale: scale,
        droop: droop || 0.0
      });
    }

    if (archetypeId === 0) {
      // Archetype 0: ケヤキ型（根張り5条フレア半径0.34 → 高さ1.85で第1枝4本 → 第2枝12本 → 細枝14本）
      addTaperedBranchTube(THREE, parts, [
        new THREE.Vector3(0.0, -0.20, 0.0),
        new THREE.Vector3(0.03, 0.65, -0.02),
        new THREE.Vector3(-0.02, 1.32, 0.03),
        new THREE.Vector3(0.0, 1.90, 0.0)
      ], 0.25, 0.175, 16, 11, 0.12);

      var b1Angles = [0.35, 1.88, 3.45, 4.98];
      for (var i0 = 0; i0 < 4; i0++) {
        var a1 = b1Angles[i0];
        var ca1 = Math.cos(a1), sa1 = Math.sin(a1);
        var p1Mid = new THREE.Vector3(ca1 * 0.52, 2.38, sa1 * 0.52);
        var p1End = new THREE.Vector3(ca1 * 0.96, 2.86 + (i0 & 1) * 0.14, sa1 * 0.96);
        addTaperedBranchTube(THREE, parts, [
          new THREE.Vector3(ca1 * 0.06, 1.80 + i0 * 0.03, sa1 * 0.06),
          p1Mid,
          p1End
        ], 0.125, 0.072, 10, 8, 0);

        // 各第1枝から第2枝3本（計12本）＋細枝（計14本）
        for (var s0 = -1; s0 <= 1; s0++) {
          var subAng = a1 + s0 * 0.46;
          var cs = Math.cos(subAng), ss = Math.sin(subAng);
          var reach = s0 === 0 ? 1.78 : 1.96;
          var h2 = (s0 === 0 ? 3.88 : 3.54) + (i0 % 2) * 0.16;
          var p2Mid = new THREE.Vector3(
            (p1End.x + cs * reach) * 0.52,
            (p1End.y + h2) * 0.52 + 0.12,
            (p1End.z + ss * reach) * 0.52
          );
          var p2End = new THREE.Vector3(cs * reach, h2, ss * reach);
          addTaperedBranchTube(THREE, parts, [p1End, p2Mid, p2End], 0.066, 0.034, 8, 6, 0);

          // 第2枝中腹〜先端の葉房
          if (s0 !== 0) {
            pushAnchor(p2Mid, new THREE.Vector3(cs * 0.7, 0.75, ss * 0.7), 1.02, 0.08);
          }

          // 細枝分岐（半径 0.032 → 0.024）
          var twigCount = (s0 === 0 && (i0 & 1) === 0) ? 2 : 1;
          for (var tw0 = 0; tw0 < twigCount; tw0++) {
            var twAng = subAng + (tw0 === 0 ? 0.18 : -0.26) * (s0 === 0 ? 1.3 : s0);
            var ctw = Math.cos(twAng), stw = Math.sin(twAng);
            var twReach = reach + 0.52 + tw0 * 0.14;
            var twH = h2 + (s0 === 0 ? 0.62 : 0.36) - tw0 * 0.10;
            var twEnd = new THREE.Vector3(ctw * twReach, twH, stw * twReach);
            addTaperedBranchTube(THREE, parts, [
              p2End,
              new THREE.Vector3((p2End.x + twEnd.x) * 0.5, (p2End.y + twEnd.y) * 0.5 + 0.08, (p2End.z + twEnd.z) * 0.5),
              twEnd
            ], 0.032, 0.024, 5, 5, 0);
            pushAnchor(twEnd, new THREE.Vector3(ctw * 0.85, s0 === 0 ? 0.95 : 0.55, stw * 0.85), s0 === 0 ? 1.18 : 1.08, s0 === 0 ? 0.0 : 0.18);
          }
        }
      }
    } else if (archetypeId === 1) {
      // Archetype 1: サクラ/クスノキ型（斜めうねり主幹半径0.29 → 高さ1.45/1.95/2.35で段状4主枝 → 第2枝10本 → 細枝12本）
      addTaperedBranchTube(THREE, parts, [
        new THREE.Vector3(0.0, -0.20, 0.0),
        new THREE.Vector3(0.12, 0.72, -0.05),
        new THREE.Vector3(0.22, 1.55, 0.06),
        new THREE.Vector3(0.10, 2.42, -0.04)
      ], 0.22, 0.135, 16, 11, 0.10);

      var tiers1 = [
        { y: 1.45, ox: 0.20, oz: 0.04, ang: -0.25, len: 1.38, topY: 2.15, subs: [-0.38, 0.36] },
        { y: 1.82, ox: 0.19, oz: 0.03, ang: 2.55,  len: 1.32, topY: 2.58, subs: [-0.42, 0.34] },
        { y: 2.12, ox: 0.15, oz: 0.0,  ang: 1.12,  len: 1.24, topY: 2.98, subs: [-0.45, 0.0, 0.45] },
        { y: 2.38, ox: 0.10, oz: -0.04, ang: 4.18, len: 1.18, topY: 3.32, subs: [-0.44, 0.0, 0.44] }
      ];

      for (var t1 = 0; t1 < tiers1.length; t1++) {
        var tr = tiers1[t1];
        var ct1 = Math.cos(tr.ang), st1 = Math.sin(tr.ang);
        var bStart = new THREE.Vector3(tr.ox, tr.y, tr.oz);
        var bMid = new THREE.Vector3(tr.ox + ct1 * tr.len * 0.55, (tr.y + tr.topY) * 0.5 + 0.08, tr.oz + st1 * tr.len * 0.55);
        var bEnd = new THREE.Vector3(tr.ox + ct1 * tr.len, tr.topY, tr.oz + st1 * tr.len);
        addTaperedBranchTube(THREE, parts, [bStart, bMid, bEnd], 0.118 - t1 * 0.01, 0.064, 9, 8, 0);

        for (var sb1 = 0; sb1 < tr.subs.length; sb1++) {
          var sAng1 = tr.ang + tr.subs[sb1];
          var cs1 = Math.cos(sAng1), ss1 = Math.sin(sAng1);
          var sLen1 = 0.86 + (sb1 === 1 ? 0.16 : 0.0);
          var sEnd1 = new THREE.Vector3(bEnd.x + cs1 * sLen1, bEnd.y + 0.42 + t1 * 0.08, bEnd.z + ss1 * sLen1);
          var sMid1 = new THREE.Vector3((bEnd.x + sEnd1.x) * 0.5, (bEnd.y + sEnd1.y) * 0.5 + 0.07, (bEnd.z + sEnd1.z) * 0.5);
          addTaperedBranchTube(THREE, parts, [bEnd, sMid1, sEnd1], 0.060, 0.032, 7, 6, 0);
          pushAnchor(sMid1, new THREE.Vector3(cs1 * 0.8, 0.65, ss1 * 0.8), 1.04, 0.14);

          // 細枝 (計12本)
          var extraTwig = (t1 >= 2 && sb1 === 1) ? 2 : 1;
          for (var et = 0; et < extraTwig; et++) {
            var twA1 = sAng1 + (et === 0 ? 0.16 : -0.28);
            var ctw1 = Math.cos(twA1), stw1 = Math.sin(twA1);
            var twE1 = new THREE.Vector3(sEnd1.x + ctw1 * 0.52, sEnd1.y + (et === 0 ? 0.28 : 0.48), sEnd1.z + stw1 * 0.52);
            addTaperedBranchTube(THREE, parts, [
              sEnd1,
              new THREE.Vector3((sEnd1.x + twE1.x) * 0.5, (sEnd1.y + twE1.y) * 0.5 + 0.05, (sEnd1.z + twE1.z) * 0.5),
              twE1
            ], 0.030, 0.024, 5, 5, 0);
            pushAnchor(twE1, new THREE.Vector3(ctw1 * 0.9, 0.55 + t1 * 0.1, stw1 * 0.9), 1.12, t1 < 2 ? 0.22 : 0.05);
          }
        }
      }
      // 樹冠頂部のまとめ枝先アンカー (合計21個)
      pushAnchor(new THREE.Vector3(0.05, 4.18, -0.08), new THREE.Vector3(0.0, 1.0, 0.0), 1.22, 0.0);
    } else {
      // Archetype 2: 株立ち庭木・ヤマボウシ型（高さ0.15から3本の細身主幹 半径0.13〜0.17 → 第2枝9本 → 細枝12本、アンカー21個）
      var stems = [
        { ang: 0.42,  r0: 0.165, lean: 0.68, h: 2.55 },
        { ang: 2.48,  r0: 0.148, lean: 0.62, h: 2.38 },
        { ang: 4.56,  r0: 0.132, lean: 0.74, h: 2.18 }
      ];
      // 共通株元フレア
      addTaperedBranchTube(THREE, parts, [
        new THREE.Vector3(0, -0.20, 0),
        new THREE.Vector3(0, 0.05, 0),
        new THREE.Vector3(0, 0.24, 0)
      ], 0.24, 0.19, 5, 10, 0.08);

      for (var stIdx = 0; stIdx < 3; stIdx++) {
        var stm = stems[stIdx];
        var cs2 = Math.cos(stm.ang), ss2 = Math.sin(stm.ang);
        var stTop = new THREE.Vector3(cs2 * stm.lean, stm.h, ss2 * stm.lean);
        addTaperedBranchTube(THREE, parts, [
          new THREE.Vector3(cs2 * 0.07, 0.10, ss2 * 0.07),
          new THREE.Vector3(cs2 * stm.lean * 0.52, stm.h * 0.52, ss2 * stm.lean * 0.52),
          stTop
        ], stm.r0, 0.068, 14, 9, 0);

        for (var b2 = -1; b2 <= 1; b2++) {
          var bAng2 = stm.ang + b2 * 0.58;
          var cb2 = Math.cos(bAng2), sb2 = Math.sin(bAng2);
          var bEnd2 = new THREE.Vector3(stTop.x + cb2 * 0.88, stTop.y + (b2 === 0 ? 0.92 : 0.68), stTop.z + sb2 * 0.88);
          var bMid2 = new THREE.Vector3((stTop.x + bEnd2.x) * 0.5, (stTop.y + bEnd2.y) * 0.5 + 0.08, (stTop.z + bEnd2.z) * 0.5);
          addTaperedBranchTube(THREE, parts, [stTop, bMid2, bEnd2], 0.060, 0.030, 7, 6, 0);
          pushAnchor(bMid2, new THREE.Vector3(cb2 * 0.75, 0.72, sb2 * 0.75), 0.96, 0.10);

          var twCnt2 = (b2 === 0) ? 2 : 1; // 3 stems * 4 twigs = 12 twigs, 3*(3+4)=21 anchors!
          for (var tk2 = 0; tk2 < twCnt2; tk2++) {
            var tA2 = bAng2 + (tk2 === 0 ? 0.20 : -0.28);
            var ct2 = Math.cos(tA2), st2 = Math.sin(tA2);
            var twE2 = new THREE.Vector3(bEnd2.x + ct2 * 0.48, bEnd2.y + 0.40 - tk2 * 0.08, bEnd2.z + st2 * 0.48);
            addTaperedBranchTube(THREE, parts, [
              bEnd2,
              new THREE.Vector3((bEnd2.x + twE2.x) * 0.5, (bEnd2.y + twE2.y) * 0.5 + 0.05, (bEnd2.z + twE2.z) * 0.5),
              twE2
            ], 0.028, 0.022, 5, 5, 0);
            pushAnchor(twE2, new THREE.Vector3(ct2 * 0.85, 0.78, st2 * 0.85), b2 === 0 ? 1.08 : 0.98, 0.12);
          }
        }
      }
    }

    return {
      geometry: mergeBufferGeometriesSimple(THREE, parts),
      anchors: anchors
    };
  }

  /**
   * 球面外向きベント法線（カード面法線35%＋外向き放射65%）付き・ドーム湾曲4枚立体交差アルファ葉房ブーケ
   */
  function buildCrossedLeafSprigBouquetGeometry(THREE, seed) {
    var cards = [];
    var cardSpecs = [
      { azim: 0.0 + seed * 0.7,  elev: 0.64, yOff: -0.02, sc: 1.02 },
      { azim: 2.09 + seed * 0.7, elev: 0.58, yOff: -0.04, sc: 1.00 },
      { azim: 4.19 + seed * 0.7, elev: 0.68, yOff: -0.02, sc: 0.98 },
      { azim: 1.05 + seed * 1.1, elev: 0.32, yOff:  0.18, sc: 1.06 } // 上部冠カード
    ];

    for (var c = 0; c < cardSpecs.length; c++) {
      var cs = cardSpecs[c];
      // 4×4分割 ドーム湾曲カード (1.18 × 1.02)
      // PlaneGeometry デフォルト: x ∈ [-W/2, +W/2], y ∈ [-H/2, +H/2] (下端 y=-H/2 が uv.y=0 = 小枝根元!)
      var pg = new THREE.PlaneGeometry(1.18 * cs.sc, 1.02 * cs.sc, 4, 4);
      // 下端(小枝根元)を少し中心寄りに置いて外向きに扇状に開かせる
      pg.translate(0, 0.34 * cs.sc, 0);
      var pAttr = pg.attributes.position;
      for (var vi = 0; vi < pAttr.count; vi++) {
        var lx = pAttr.getX(vi);
        var ly = pAttr.getY(vi); // -0.17 .. +0.85
        var uDom = lx / (0.59 * cs.sc);
        var vDom = (ly - 0.34 * cs.sc) / (0.51 * cs.sc);
        // 中央がふっくら外(+Z)へ膨らみ先端がしなる有機ドーム曲面
        var domeZ = (1.0 - (uDom * uDom * 0.65 + vDom * vDom * 0.55)) * 0.16 * cs.sc;
        pAttr.setZ(vi, domeZ);
      }
      // 水平近くへ倒してから方位角回転（小枝が中心から外周斜め上へ伸びる）
      pg.rotateX(-(Math.PI * 0.5 - cs.elev));
      pg.rotateY(cs.azim);
      pg.translate(0, cs.yOff, 0);
      pg.computeVertexNormals();
      cards.push(pg);
    }

    var merged = mergeBufferGeometriesSimple(THREE, cards);
    var pos = merged.attributes.position;
    var norm = merged.attributes.normal;
    // 球面ベント法線ブレンド: カード面法線 35% + ブーケ中心(0, -0.08, 0)からの外向き放射ベクトル 65%
    for (var i = 0; i < pos.count; i++) {
      var px = pos.getX(i);
      var py = pos.getY(i) + 0.08;
      var pz = pos.getZ(i);
      var rLen = Math.max(0.001, Math.sqrt(px * px + py * py + pz * pz));
      var rx = px / rLen, ry = py / rLen, rz = pz / rLen;

      var nx = norm.getX(i), ny = norm.getY(i), nz = norm.getZ(i);
      if (nx * rx + ny * ry + nz * rz < 0.0) {
        nx = -nx; ny = -ny; nz = -nz;
      }
      var bx = nx * 0.35 + rx * 0.65;
      var by = ny * 0.35 + ry * 0.65;
      var bz = nz * 0.35 + rz * 0.65;
      var bLen = Math.max(0.001, Math.sqrt(bx * bx + by * by + bz * bz));
      norm.setXYZ(i, bx / bLen, by / bLen, bz / bLen);
    }
    norm.needsUpdate = true;
    return merged;
  }

  // 自然低木用の多枝木質ベースジオメトリ
  function buildShrubTwigBaseGeometry(THREE) {
    var parts = [];
    var angles = [0.2, 1.45, 2.7, 3.95, 5.15];
    for (var i = 0; i < angles.length; i++) {
      var a = angles[i];
      var ca = Math.cos(a), sa = Math.sin(a);
      var spread = 0.36 + (i % 2) * 0.12;
      var topH = 0.44 + (i % 3) * 0.08;
      addTaperedBranchTube(THREE, parts, [
        new THREE.Vector3(ca * 0.03, -0.08, sa * 0.03),
        new THREE.Vector3(ca * spread * 0.5, topH * 0.55, sa * spread * 0.5),
        new THREE.Vector3(ca * spread, topH, sa * spread)
      ], 0.038, 0.015, 5, 5, 0);
    }
    return mergeBufferGeometriesSimple(THREE, parts);
  }

  // 交差3枚組のしなる3D草穂タフトジオメトリ（上向きベント法線付き）
  function buildGrassTuftClusterGeometry(THREE) {
    var planes = [];
    for (var k = 0; k < 3; k++) {
      var ang = (k / 3) * Math.PI + 0.22;
      var pg = new THREE.PlaneGeometry(0.46, 0.44, 2, 3);
      pg.translate(0, 0.21, 0);
      var pa = pg.attributes.position;
      for (var vi = 0; vi < pa.count; vi++) {
        var vy = pa.getY(vi);
        var bend = (vy / 0.44);
        pa.setZ(vi, bend * bend * 0.08 * (k === 1 ? -1 : 1));
      }
      pg.rotateY(ang);
      pg.computeVertexNormals();
      planes.push(pg);
    }
    var merged = mergeBufferGeometriesSimple(THREE, planes);
    var pos = merged.attributes.position;
    var norm = merged.attributes.normal;
    for (var i = 0; i < pos.count; i++) {
      var px = pos.getX(i), pz = pos.getZ(i);
      var rl = Math.max(0.01, Math.hypot(px, pz));
      var bx = (px / rl) * 0.32;
      var by = 0.90;
      var bz = (pz / rl) * 0.32;
      var bl = Math.sqrt(bx * bx + by * by + bz * bz);
      norm.setXYZ(i, bx / bl, by / bl, bz / bl);
    }
    norm.needsUpdate = true;
    return merged;
  }

  function buildNaturalGardenRockGeometry(THREE, seed) {
    var geom = new THREE.IcosahedronGeometry(0.42, 2);
    var pos = geom.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      var facet = 0.82 + 0.34 * Math.sin(x * 4.2 + seed) * Math.cos(z * 3.7 - seed) +
                  (hash3(Math.round(x * 15), Math.round(y * 15), Math.round(z * 15), seed * 53) - 0.5) * 0.18;
      var baseSpread = y < 0 ? 1.14 : 0.94;
      pos.setXYZ(i, x * facet * baseSpread * 1.18, y * facet * 0.78, z * facet * baseSpread);
    }
    pos.needsUpdate = true;
    geom.computeBoundingBox();
    return computeSmoothNormalsByPosition(geom);
  }

  // ---------------------------------------------------------------------------
  // G. 机上小物：開口ガセット布ペンケース（角丸六角＋スカラップ＋ワックス色芯の7色鉛筆）＆筆洗コースティクス
  // ---------------------------------------------------------------------------
  function buildOpenGussetPouchGroup(THREE, mats) {
    var pouchGroup = new THREE.Group();
    pouchGroup.position.set(-4.52, 0.0, 0.92);
    pouchGroup.rotation.y = 0.24;

    addContactAO(THREE, pouchGroup, mats.contactAORect, 1.48, 2.72, 0.004, 0.88);

    var segU = 36;
    var segV = 20;
    var stride = segU + 1;
    var halfVerts = (segV + 1) * stride;
    var pos = new Float32Array(halfVerts * 2 * 3);
    var uv = new Float32Array(halfVerts * 2 * 2);
    var outIdx = [];
    var inIdx = [];

    for (var j = 0; j <= segV; j++) {
      var tv = j / segV;
      var z = -1.08 + tv * 2.24;
      var endPinch = tv > 0.84 ? Math.cos(((tv - 0.84) / 0.16) * (Math.PI * 0.46)) : 1.0;
      var mouthFlare = tv < 0.38 ? Math.pow((0.38 - tv) / 0.38, 1.35) : 0.0;

      for (var i = 0; i <= segU; i++) {
        var tu = i / segU;
        var openGap = 0.12 + mouthFlare * 0.92;
        var ang = openGap + tu * (Math.PI * 2.0 - openGap * 2.0);
        var rx = (0.50 + mouthFlare * 0.14) * endPinch;
        var ry = (0.21 - mouthFlare * 0.03) * (0.35 + 0.65 * endPinch);

        var sx = -Math.sin(ang) * rx;
        var sy = 0.22 + Math.cos(ang) * ry;
        if (sy < 0.012) sy = 0.012;

        var gussetIndent = Math.abs(Math.cos(ang)) < 0.35 ? -0.028 * (1.0 - mouthFlare * 0.5) : 0.0;
        sx += (sx < 0 ? -1 : 1) * gussetIndent;

        var nx = -Math.sin(ang), ny = Math.cos(ang);
        var wall = 0.022;

        var vo = j * stride + i;
        pos[vo * 3] = sx; pos[vo * 3 + 1] = sy; pos[vo * 3 + 2] = z;
        uv[vo * 2] = tu * 1.5; uv[vo * 2 + 1] = tv * 2.0;

        var vi = halfVerts + vo;
        pos[vi * 3] = sx - nx * wall;
        pos[vi * 3 + 1] = Math.max(0.020, sy - ny * wall);
        pos[vi * 3 + 2] = z + (tv > 0.92 ? -0.018 : 0.0);
        uv[vi * 2] = tu * 1.5; uv[vi * 2 + 1] = tv * 2.0;
      }
    }

    for (var j2 = 0; j2 < segV; j2++) {
      for (var i2 = 0; i2 < segU; i2++) {
        var a = j2 * stride + i2, b = a + 1, d = a + stride, c = d + 1;
        outIdx.push(a, b, d, b, c, d);
        var ai = halfVerts + a, bi = ai + 1, di = ai + stride, ci = di + 1;
        inIdx.push(ai, di, bi, bi, di, ci);
      }
    }

    var pouchGeom = new THREE.BufferGeometry();
    pouchGeom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    pouchGeom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    pouchGeom.setIndex(outIdx.concat(inIdx));
    pouchGeom.clearGroups();
    pouchGeom.addGroup(0, outIdx.length, 0);
    pouchGeom.addGroup(outIdx.length, inIdx.length, 1);
    pouchGeom.computeVertexNormals();

    var pouchShell = new THREE.Mesh(pouchGeom, [mats.penPouchCloth, mats.pouchLiningCloth]);
    pouchShell.castShadow = true;
    pouchShell.receiveShadow = true;
    pouchGroup.add(pouchShell);

    for (var side = -1; side <= 1; side += 2) {
      var railPts = [], pipePts = [];
      for (var rStep = 0; rStep <= 10; rStep++) {
        var rt = rStep / 10;
        var rz = -1.08 + rt * 1.45;
        var mFlare = rt < 0.58 ? Math.pow((0.58 - rt) / 0.58, 1.35) : 0.0;
        var oAng = 0.12 + mFlare * 0.92;
        railPts.push(new THREE.Vector3(side * Math.sin(oAng) * (0.50 + mFlare * 0.14), 0.22 + Math.cos(oAng) * (0.21 - mFlare * 0.03), rz));
        pipePts.push(new THREE.Vector3(side * 0.49 * (rt > 0.85 ? 0.82 : 1.0), 0.14, -1.02 + rt * 2.12));
      }
      var railMesh = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(railPts), 18, 0.0095, 7, false), mats.spiralSilverMetal);
      railMesh.castShadow = true;
      pouchGroup.add(railMesh);
      pouchGroup.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pipePts), 16, 0.015, 6, false), mats.notebookCoverCloth));
    }

    var sliderGroup = new THREE.Group();
    sliderGroup.position.set(0.0, 0.42, 0.34);
    sliderGroup.add(new THREE.Mesh(createBeveledSlabGeometry(THREE, 0.11, 0.16, 0.055, 0.025, 0.010, 3, 1, 1), mats.ferruleBrassMetal));
    var pullTab = new THREE.Mesh(createBeveledSlabGeometry(THREE, 0.09, 0.24, 0.024, 0.03, 0.006, 3, 1, 1), mats.ferruleBrassMetal);
    pullTab.position.set(0.02, -0.01, 0.15);
    pullTab.rotation.set(0.38, 0.18, 0.12);
    pullTab.castShadow = true;
    sliderGroup.add(pullTab);
    pouchGroup.add(sliderGroup);

    // 7色鉛筆：素のCylinder/Coneを廃止し、36分割角丸六角軸＋6連スカラップ削り杉木肌＋別マテリアルのワックス色芯で構築
    var cpSpecs = [
      { x: -0.31, y: 0.14, z: -0.32, yaw: -0.17, pitch: 0.04, len: 1.52 },
      { x: -0.20, y: 0.17, z: -0.48, yaw: -0.10, pitch: 0.05, len: 1.62 },
      { x: -0.09, y: 0.13, z: -0.38, yaw: -0.03, pitch: 0.03, len: 1.48 },
      { x:  0.02, y: 0.18, z: -0.54, yaw:  0.03, pitch: 0.06, len: 1.64 },
      { x:  0.12, y: 0.14, z: -0.36, yaw:  0.09, pitch: 0.03, len: 1.50 },
      { x:  0.22, y: 0.17, z: -0.44, yaw:  0.15, pitch: 0.05, len: 1.56 },
      { x: -0.13, y: 0.23, z: -0.28, yaw:  0.02, pitch: 0.07, len: 1.44 }
    ];

    var cpWaxTipGeom = buildWornGraphiteTipGeometry(THREE, 0.45, 24);
    cpWaxTipGeom.rotateX(Math.PI * 0.5); // 先端 y=0 -> z=0, 根元 y=0.062 -> z=+0.062 (+Z奥方向へ伸びる)

    for (var ci = 0; ci < 7; ci++) {
      var cs = cpSpecs[ci];
      var lacquerMat = mats.coloredPencilMaterials[ci];
      var waxMat = (mats.coloredWaxLeadMaterials && mats.coloredWaxLeadMaterials[ci]) ? mats.coloredWaxLeadMaterials[ci] : lacquerMat;

      var cpBodyGeom = buildScallopedPencilBodyGeometry(THREE, cs.len, 36, 0.45);
      cpBodyGeom.rotateX(Math.PI * 0.5); // y=0..len -> z=0..+len

      var cpGrp = new THREE.Group();
      var tipZ = -cs.len + 0.30;
      cpGrp.position.set(cs.x, cs.y, cs.z);
      cpGrp.rotation.set(cs.pitch, cs.yaw, ci * 0.52);

      var bodyM = new THREE.Mesh(cpBodyGeom, [mats.cedarCone, lacquerMat]);
      bodyM.position.z = tipZ;
      bodyM.castShadow = true;
      bodyM.receiveShadow = true;
      cpGrp.add(bodyM);

      var leadM = new THREE.Mesh(cpWaxTipGeom, waxMat);
      leadM.position.z = tipZ;
      leadM.castShadow = true;
      cpGrp.add(leadM);

      pouchGroup.add(cpGrp);
    }

    var rulerGeom = createBeveledSlabGeometry(THREE, 1.58, 0.27, 0.030, 0.02, 0.006, 3, 1.0, 1.0);
    var rulerMesh = new THREE.Mesh(rulerGeom, mats.rulerWood);
    rulerMesh.position.set(0.19, 0.21, -0.52);
    rulerMesh.rotation.set(0.12, -1.46, -0.48);
    rulerMesh.castShadow = true;
    rulerMesh.receiveShadow = true;
    pouchGroup.add(rulerMesh);

    return pouchGroup;
  }

  function buildGlassRinseCupWithBrushGroup(THREE, mats) {
    var cupGroup = new THREE.Group();
    cupGroup.position.set(-4.58, 0.0, -2.28);

    addContactAO(THREE, cupGroup, mats.contactAORound, 1.48, 1.48, 0.004, 0.86);

    // 水入りガラスを透過した西日の暖色集光コースティクス明斑 (右奥 +0.52, +0.46)
    var glassCausticMesh = null;
    if (mats.glassCaustic) {
      var causGeom = new THREE.PlaneGeometry(1.15, 0.85);
      causGeom.rotateX(-Math.PI * 0.5);
      glassCausticMesh = new THREE.Mesh(causGeom, mats.glassCaustic);
      glassCausticMesh.position.set(0.52, 0.0045, 0.46);
      glassCausticMesh.rotation.y = -0.66;
      glassCausticMesh.renderOrder = 2;
      cupGroup.add(glassCausticMesh);
    }

    var cupPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.45, 0.0),
      new THREE.Vector2(0.48, 0.05),
      new THREE.Vector2(0.54, 0.48),
      new THREE.Vector2(0.585, 0.90),
      new THREE.Vector2(0.608, 0.945),
      new THREE.Vector2(0.580, 0.975),
      new THREE.Vector2(0.542, 0.945),
      new THREE.Vector2(0.502, 0.50),
      new THREE.Vector2(0.445, 0.145),
      new THREE.Vector2(0.001, 0.135)
    ];
    var cupMesh = new THREE.Mesh(new THREE.LatheGeometry(cupPts, 48), mats.rinseGlassCup);
    cupMesh.castShadow = true;
    cupMesh.receiveShadow = true;
    cupMesh.renderOrder = 3;
    cupGroup.add(cupMesh);

    var waterColPts = [
      new THREE.Vector2(0.001, 0.146),
      new THREE.Vector2(0.442, 0.148),
      new THREE.Vector2(0.518, 0.718)
    ];
    var waterColMesh = new THREE.Mesh(new THREE.LatheGeometry(waterColPts, 36), mats.rinseWater);
    waterColMesh.renderOrder = 2;
    cupGroup.add(waterColMesh);

    var waterGeom = new THREE.CircleGeometry(0.520, 40);
    waterGeom.rotateX(-Math.PI * 0.5);
    var waterMesh = new THREE.Mesh(waterGeom, mats.rinseWater);
    waterMesh.position.y = 0.72;
    waterMesh.receiveShadow = true;
    waterMesh.renderOrder = 2;
    cupGroup.add(waterMesh);

    var meniscusPts = [
      new THREE.Vector2(0.488, 0.720),
      new THREE.Vector2(0.514, 0.724),
      new THREE.Vector2(0.524, 0.744),
      new THREE.Vector2(0.520, 0.718)
    ];
    var meniscusMesh = new THREE.Mesh(new THREE.LatheGeometry(meniscusPts, 40), mats.rinseWater);
    meniscusMesh.renderOrder = 2;
    cupGroup.add(meniscusMesh);

    // 水に浸かって濡れ暗化した穂先〜口金下端を持つ絵筆
    var brushGroup = new THREE.Group();
    brushGroup.position.set(-0.18, 0.24, -0.14);
    brushGroup.rotation.set(0.32, 0.68, -0.44);

    var bristlePts = [
      new THREE.Vector2(0.002, 0.0),
      new THREE.Vector2(0.022, 0.07),
      new THREE.Vector2(0.044, 0.17),
      new THREE.Vector2(0.038, 0.25)
    ];
    var bristleMesh = new THREE.Mesh(new THREE.LatheGeometry(bristlePts, 20), mats.wetBrushBristle || mats.notebookCoverCloth);
    bristleMesh.castShadow = true;
    brushGroup.add(bristleMesh);

    // 水中〜水面下の濡れた銀口金下部と乾燥上部
    var wetFerruleMat = mats.spiralSilverMetal.clone();
    wetFerruleMat.color = new THREE.Color(0x9CB2BA);
    wetFerruleMat.roughness = 0.12;
    var bFerruleWet = new THREE.Mesh(new THREE.LatheGeometry([
      new THREE.Vector2(0.039, 0.25),
      new THREE.Vector2(0.045, 0.39)
    ], 24), wetFerruleMat);
    brushGroup.add(bFerruleWet);

    var bFerruleDry = new THREE.Mesh(new THREE.LatheGeometry([
      new THREE.Vector2(0.045, 0.39),
      new THREE.Vector2(0.052, 0.56)
    ], 24), mats.spiralSilverMetal);
    bFerruleDry.castShadow = true;
    brushGroup.add(bFerruleDry);

    var bHandlePts = [
      new THREE.Vector2(0.052, 0.56),
      new THREE.Vector2(0.062, 0.92),
      new THREE.Vector2(0.044, 1.58),
      new THREE.Vector2(0.020, 2.08),
      new THREE.Vector2(0.001, 2.13)
    ];
    var bHandleMesh = new THREE.Mesh(new THREE.LatheGeometry(bHandlePts, 24), mats.deskWoodPlanks[2]);
    bHandleMesh.castShadow = true;
    brushGroup.add(bHandleMesh);

    cupGroup.add(brushGroup);

    return {
      cupGroup: cupGroup,
      waterMesh: waterMesh,
      glassCausticMesh: glassCausticMesh
    };
  }

  // 木製教室椅子の共通ビルダー（手前自分の椅子フレーム＆机奥の対戦相手椅子）
  function buildClassroomChairGroup(THREE, mats, topHeight) {
    var cg = new THREE.Group();
    var hMax = topHeight || 4.62;
    var hScale = hMax / 4.62;

    for (var cs = -1; cs <= 1; cs += 2) {
      var postCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(cs * 1.16, 0.0, 0.0),
        new THREE.Vector3(cs * 1.16, 2.45 * hScale, 0.05),
        new THREE.Vector3(cs * 1.18, 3.82 * hScale, 0.16),
        new THREE.Vector3(cs * 1.18, 4.60 * hScale, 0.28)
      ]);
      var postMesh = new THREE.Mesh(new THREE.TubeGeometry(postCurve, 18, 0.098, 12, false), mats.deskWoodPlanks[1]);
      postMesh.castShadow = true;
      cg.add(postMesh);

      // 前脚
      var fLegCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(cs * 1.12, 0.0, -1.65),
        new THREE.Vector3(cs * 1.12, 2.32 * hScale, -1.56)
      ]);
      var fLeg = new THREE.Mesh(new THREE.TubeGeometry(fLegCurve, 8, 0.092, 10, false), mats.deskWoodPlanks[1]);
      fLeg.castShadow = true;
      cg.add(fLeg);
    }

    // 座面
    var seatMesh = new THREE.Mesh(
      createBeveledSlabGeometry(THREE, 2.46, 1.82, 0.13, 0.10, 0.025, 3, 0.9, 0.7, false, 0.04, 0.08),
      mats.deskWoodPlanks[3]
    );
    seatMesh.position.set(0, 2.30 * hScale, -0.80);
    seatMesh.castShadow = true;
    seatMesh.receiveShadow = true;
    cg.add(seatMesh);

    // 蒸気曲げ加工の湾曲木製背もたれ板
    var backrestGeom = createBeveledSlabGeometry(THREE, 2.62, 0.105, 0.62 * hScale, 0.08, 0.024, 4, 0.92, 0.42, false, 0.04, 0.25);
    var brPos = backrestGeom.attributes.position;
    for (var bi = 0; bi < brPos.count; bi++) {
      var bx = brPos.getX(bi);
      var bz = brPos.getZ(bi);
      brPos.setZ(bi, bz + 0.14 * (bx * bx / (1.31 * 1.31)));
    }
    backrestGeom.computeVertexNormals();
    var backrestMesh = new THREE.Mesh(backrestGeom, mats.deskWoodPlanks[2]);
    backrestMesh.position.set(0, 3.98 * hScale, 0.16);
    backrestMesh.rotation.x = 0.10;
    backrestMesh.castShadow = true;
    backrestMesh.receiveShadow = true;
    cg.add(backrestMesh);

    return cg;
  }

  // 放課後の中庭の木製座板＆鋳鉄フレームベンチ
  function buildCourtyardGardenBenchGroup(THREE, mats) {
    var bg = new THREE.Group();
    addContactAO(THREE, bg, mats.contactAORect, 2.36, 0.86, 0.012, 0.78);

    // 濃い鋳鉄風ダークグレー脚・肘掛けフレーム2基 (x = ±0.88)
    for (var side = -1; side <= 1; side += 2) {
      var sx = side * 0.88;
      var frontLeg = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sx, 0.0, 0.28),
        new THREE.Vector3(sx, 0.24, 0.24),
        new THREE.Vector3(sx, 0.42, 0.25),
        new THREE.Vector3(sx, 0.58, 0.26)
      ]);
      var rearLeg = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sx, 0.0, -0.26),
        new THREE.Vector3(sx, 0.40, -0.22),
        new THREE.Vector3(sx, 0.85, -0.32)
      ]);
      var armCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sx, 0.55, 0.29),
        new THREE.Vector3(sx, 0.61, 0.04),
        new THREE.Vector3(sx, 0.58, -0.25)
      ]);
      var seatBrace = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sx, 0.41, 0.27),
        new THREE.Vector3(sx, 0.39, -0.23)
      ]);
      var f1 = new THREE.Mesh(new THREE.TubeGeometry(frontLeg, 12, 0.032, 8, false), mats.castIronMetal);
      var f2 = new THREE.Mesh(new THREE.TubeGeometry(rearLeg, 14, 0.032, 8, false), mats.castIronMetal);
      var f3 = new THREE.Mesh(new THREE.TubeGeometry(armCurve, 12, 0.026, 8, false), mats.castIronMetal);
      var f4 = new THREE.Mesh(new THREE.TubeGeometry(seatBrace, 6, 0.026, 8, false), mats.castIronMetal);
      f1.castShadow = f2.castShadow = f3.castShadow = true;
      bg.add(f1); bg.add(f2); bg.add(f3); bg.add(f4);
    }

    // 鋳鉄横繋ぎストレッチャー
    var stretcher = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.020, 1.78, 8), mats.castIronMetal);
    stretcher.rotation.z = Math.PI * 0.5;
    stretcher.position.set(0, 0.18, -0.02);
    bg.add(stretcher);

    // 面取り木製座板4枚
    var seatSlatGeom = createBeveledSlabGeometry(THREE, 2.15, 0.115, 0.036, 0.015, 0.007, 3, 0.92, 0.16, false, 0.04, 0.12);
    for (var s = 0; s < 4; s++) {
      var slat = new THREE.Mesh(seatSlatGeom, mats.deskWoodPlanks[(s + 1) % 5]);
      slat.position.set(0, 0.42 - s * 0.006, 0.23 - s * 0.145);
      slat.rotation.x = -0.04;
      slat.castShadow = true;
      slat.receiveShadow = true;
      bg.add(slat);
    }

    // 面取り木製背板3枚
    var backSlatGeom = createBeveledSlabGeometry(THREE, 2.15, 0.034, 0.105, 0.015, 0.007, 3, 0.92, 0.16, false, 0.04, 0.48);
    for (var b = 0; b < 3; b++) {
      var bSlat = new THREE.Mesh(backSlatGeom, mats.deskWoodPlanks[(b + 2) % 5]);
      bSlat.position.set(0, 0.54 + b * 0.125, -0.24 - b * 0.032);
      bSlat.rotation.x = -0.24;
      bSlat.castShadow = true;
      bSlat.receiveShadow = true;
      bg.add(bSlat);
    }

    return bg;
  }

  // ---------------------------------------------------------------------------
  // メインワールド構築
  // ---------------------------------------------------------------------------
  function buildClassroomWorld(THREE, scene, matSet) {
    var mats = matSet.materials;
    var worldGroup = new THREE.Group();
    scene.add(worldGroup);
    var dummy = new THREE.Object3D();
    var tmpColor = new THREE.Color();

    // =========================================================================
    // 0. 立体雲と西日ハローのある空ドーム
    // =========================================================================
    var skyMesh = new THREE.Mesh(new THREE.SphereGeometry(62, 40, 24), mats.skyDome);
    skyMesh.rotation.y = Math.PI * 1.20;
    scene.add(skyMesh);

    // =========================================================================
    // 第1層：手前自分側の椅子フレーム ＆ 机奥で向かい合う対戦相手側の椅子背もたれ
    // =========================================================================
    var playerChair = buildClassroomChairGroup(THREE, mats, 4.62);
    playerChair.position.set(-4.15, -4.2, 4.18);
    playerChair.rotation.y = 0.18;
    worldGroup.add(playerChair);

    // 対戦相手側の椅子（机奥縁から湾曲木製背板上部がわずかに覗き、対面対戦の空間文脈を示す）
    var rivalChair = buildClassroomChairGroup(THREE, mats, 4.68);
    rivalChair.position.set(1.65, -4.2, -5.35);
    rivalChair.rotation.y = Math.PI - 0.12;
    worldGroup.add(rivalChair);

    // =========================================================================
    // 第2層：室内床・窓まわり建築・カーテン金具一式・培養土＆折り目葉入り素焼き植木鉢
    // =========================================================================
    var floorGeom = new THREE.PlaneGeometry(36, 32);
    floorGeom.rotateX(-Math.PI * 0.5);
    var floorMesh = new THREE.Mesh(floorGeom, mats.floorStone);
    floorMesh.position.set(0, -4.2, 1.2);
    floorMesh.receiveShadow = true;
    worldGroup.add(floorMesh);

    var lowWallMesh = new THREE.Mesh(
      createBeveledSlabGeometry(THREE, 28.0, 0.76, 2.88, 0.06, 0.035, 4, 5.5, 1.5),
      mats.brickWall
    );
    lowWallMesh.position.set(0, -4.2, -7.2);
    lowWallMesh.receiveShadow = true;
    lowWallMesh.castShadow = true;
    worldGroup.add(lowWallMesh);

    var baseboardMesh = new THREE.Mesh(
      createBeveledSlabGeometry(THREE, 28.1, 0.86, 0.28, 0.03, 0.02, 3, 0.94, 0.3, false, 0.03, 0.2),
      mats.deskWoodPlanks[1]
    );
    baseboardMesh.position.set(0, -4.2, -7.16);
    baseboardMesh.receiveShadow = true;
    worldGroup.add(baseboardMesh);

    var apronMoldMesh = new THREE.Mesh(
      createBeveledSlabGeometry(THREE, 27.6, 0.90, 0.20, 0.04, 0.03, 4, 0.94, 0.3, false, 0.03, 0.4),
      mats.deskWoodPlanks[1]
    );
    apronMoldMesh.position.set(0, -1.52, -7.16);
    apronMoldMesh.castShadow = true;
    apronMoldMesh.receiveShadow = true;
    worldGroup.add(apronMoldMesh);

    var sillMesh = new THREE.Mesh(
      createBeveledSlabGeometry(THREE, 28.0, 1.06, 0.22, 0.06, 0.035, 4, 0.94, 0.8, false, 0.03, 0.1),
      mats.deskWoodPlanks[0]
    );
    sillMesh.position.set(0, -1.32, -7.18);
    sillMesh.receiveShadow = true;
    sillMesh.castShadow = true;
    worldGroup.add(sillMesh);

    for (var ws = -1; ws <= 1; ws += 2) {
      var flankWall = new THREE.Mesh(
        createBeveledSlabGeometry(THREE, 6.2, 0.88, 10.3, 0.05, 0.03, 3, 2.0, 3.0),
        mats.plasterWall
      );
      flankWall.position.set(ws * 11.4, -1.10, -7.2);
      flankWall.castShadow = true;
      flankWall.receiveShadow = true;
      worldGroup.add(flankWall);

      var pilaster = new THREE.Mesh(
        createBeveledSlabGeometry(THREE, 0.68, 1.02, 13.2, 0.05, 0.03, 4, 0.5, 0.92, false, 0.1, 0.04),
        mats.deskWoodPlanks[1]
      );
      pilaster.position.set(ws * 8.42, -4.2, -7.15);
      pilaster.castShadow = true;
      pilaster.receiveShadow = true;
      worldGroup.add(pilaster);

      var returnSideWall = new THREE.Mesh(
        createBeveledSlabGeometry(THREE, 0.85, 20.0, 13.4, 0.05, 0.03, 3, 4.0, 3.5),
        mats.plasterWall
      );
      returnSideWall.position.set(ws * 13.6, -4.2, 2.4);
      returnSideWall.receiveShadow = true;
      worldGroup.add(returnSideWall);
    }

    var upperSpandrel = new THREE.Mesh(
      createBeveledSlabGeometry(THREE, 28.4, 0.88, 4.05, 0.05, 0.03, 3, 5.0, 1.5),
      mats.plasterWall
    );
    upperSpandrel.position.set(0, 5.20, -7.2);
    upperSpandrel.castShadow = true;
    upperSpandrel.receiveShadow = true;
    worldGroup.add(upperSpandrel);

    var kamoiHead = new THREE.Mesh(
      createBeveledSlabGeometry(THREE, 17.6, 1.02, 0.28, 0.04, 0.025, 4, 0.94, 0.5, false, 0.03, 0.2),
      mats.deskWoodPlanks[1]
    );
    kamoiHead.position.set(0, 5.02, -7.18);
    kamoiHead.castShadow = true;
    worldGroup.add(kamoiHead);

    var centerMullionPost = new THREE.Mesh(
      createBeveledSlabGeometry(THREE, 0.36, 0.52, 6.22, 0.03, 0.02, 4, 0.4, 0.92, false, 0.2, 0.04),
      mats.deskWoodPlanks[1]
    );
    centerMullionPost.position.set(0, -1.10, -7.18);
    centerMullionPost.castShadow = true;
    centerMullionPost.receiveShadow = true;
    worldGroup.add(centerMullionPost);

    function buildSlidingWindowSash(sashW, sashH, centerX, trackZ, isSlightlyOpen) {
      var sg = new THREE.Group();
      var shiftX = isSlightlyOpen ? 0.52 : 0.0;
      sg.position.set(centerX + shiftX, -1.08, trackZ);
      var stileW = 0.14, railH = 0.16, depthT = 0.075;
      var woodMat = mats.deskWoodPlanks[1];

      var btmRail = new THREE.Mesh(createBeveledSlabGeometry(THREE, sashW, depthT, railH, 0.015, 0.010, 3, 0.9, 0.3, false, 0.05, 0.1), woodMat);
      btmRail.castShadow = true;
      sg.add(btmRail);

      var topRail = new THREE.Mesh(createBeveledSlabGeometry(THREE, sashW, depthT, railH, 0.015, 0.010, 3, 0.9, 0.3, false, 0.05, 0.5), woodMat);
      topRail.position.y = sashH - railH;
      topRail.castShadow = true;
      sg.add(topRail);

      var midBar = new THREE.Mesh(createBeveledSlabGeometry(THREE, sashW - stileW, depthT * 0.9, 0.11, 0.012, 0.008, 3, 0.9, 0.2, false, 0.05, 0.3), woodMat);
      midBar.position.y = 2.68;
      midBar.castShadow = true;
      sg.add(midBar);

      for (var st = -1; st <= 1; st += 2) {
        var stile = new THREE.Mesh(createBeveledSlabGeometry(THREE, stileW, depthT, sashH, 0.015, 0.010, 3, 0.25, 0.92, false, 0.1, 0.04), woodMat);
        stile.position.x = st * (sashW * 0.5 - stileW * 0.5);
        stile.castShadow = true;
        sg.add(stile);
      }

      var paneW = sashW - stileW * 1.8;
      var lowerPaneH = 2.68 - railH + 0.04;
      var upperPaneH = sashH - 2.68 - railH - 0.05;
      var paneLow = new THREE.Mesh(new THREE.PlaneGeometry(paneW, lowerPaneH), mats.windowGlass);
      paneLow.position.set(0, railH + lowerPaneH * 0.5 - 0.02, 0.038);
      paneLow.renderOrder = 2;
      sg.add(paneLow);

      var paneHigh = new THREE.Mesh(new THREE.PlaneGeometry(paneW, upperPaneH), mats.windowGlass);
      paneHigh.position.set(0, 2.75 + upperPaneH * 0.5, 0.038);
      paneHigh.renderOrder = 2;
      sg.add(paneHigh);

      return sg;
    }

    var bayCenters = [-4.14, 4.14];
    for (var bi2 = 0; bi2 < 2; bi2++) {
      var bcX = bayCenters[bi2];
      worldGroup.add(buildSlidingWindowSash(4.06, 6.12, bcX - 1.94, -7.22, bi2 === 0));
      worldGroup.add(buildSlidingWindowSash(4.06, 6.12, bcX + 1.94, -7.14, false));

      var lockGrp = new THREE.Group();
      lockGrp.position.set(bcX + (bi2 === 0 ? 0.26 : 0.0), 1.72, -7.08);
      lockGrp.add(new THREE.Mesh(createBeveledSlabGeometry(THREE, 0.06, 0.05, 0.18, 0.015, 0.008, 3, 1, 1), mats.ferruleBrassMetal));
      var lockHandle = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.014, 8, 16, Math.PI * 1.15), mats.ferruleBrassMetal);
      lockHandle.position.set(0.02, 0.09, 0.03);
      lockHandle.rotation.z = -0.5;
      lockGrp.add(lockHandle);
      worldGroup.add(lockGrp);
    }

    // カーテンレール ＋ 木製壁受けブラケット3個 ＋ 真鍮ギボシ端飾り2個 ＋ 真鍮カーテンリング7個
    var curtainRod = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 17.4, 14), mats.ferruleBrassMetal);
    curtainRod.rotation.z = Math.PI * 0.5;
    curtainRod.position.set(0, 5.08, -6.78);
    curtainRod.castShadow = true;
    worldGroup.add(curtainRod);

    var bracketGeom = createBeveledSlabGeometry(THREE, 0.12, 0.42, 0.20, 0.025, 0.012, 3, 0.3, 0.3, false, 0.1, 0.1);
    var bracketXs = [-8.38, 0.0, 8.38];
    for (var brk = 0; brk < 3; brk++) {
      var brkM = new THREE.Mesh(bracketGeom, mats.deskWoodPlanks[1]);
      brkM.position.set(bracketXs[brk], 4.98, -6.96);
      brkM.castShadow = true;
      worldGroup.add(brkM);
    }

    var finialPts = [
      new THREE.Vector2(0.036, 0.0),
      new THREE.Vector2(0.062, 0.035),
      new THREE.Vector2(0.044, 0.075),
      new THREE.Vector2(0.072, 0.135),
      new THREE.Vector2(0.052, 0.195),
      new THREE.Vector2(0.001, 0.225)
    ];
    var finialGeom = new THREE.LatheGeometry(finialPts, 20);
    for (var fnSide = -1; fnSide <= 1; fnSide += 2) {
      var finM = new THREE.Mesh(finialGeom, mats.ferruleBrassMetal);
      finM.position.set(fnSide * 8.70, 5.08, -6.78);
      finM.rotation.z = -fnSide * Math.PI * 0.5;
      finM.castShadow = true;
      worldGroup.add(finM);
    }

    var ringGeom = new THREE.TorusGeometry(0.058, 0.011, 8, 18);
    for (var cr = 0; cr < 7; cr++) {
      var ringM = new THREE.Mesh(ringGeom, mats.ferruleBrassMetal);
      ringM.position.set(-8.44 + cr * 0.285, 5.075, -6.78);
      ringM.rotation.y = Math.PI * 0.5 + (cr % 2 - 0.5) * 0.18;
      ringM.castShadow = true;
      worldGroup.add(ringM);
    }

    var curtainGeom = new THREE.PlaneGeometry(2.35, 6.38, 28, 18);
    var curPos = curtainGeom.attributes.position;
    for (var ci3 = 0; ci3 < curPos.count; ci3++) {
      var cx3 = curPos.getX(ci3), cy3 = curPos.getY(ci3);
      var uCur = (cx3 / 2.35) + 0.5;
      var vDrop = 0.5 - (cy3 / 6.38);
      var pleatAmp = 0.075 + vDrop * 0.115;
      var pleat = Math.sin(uCur * Math.PI * 2.0 * 4.5) * pleatAmp + Math.cos(uCur * Math.PI * 3.0) * 0.04;
      var gatherX = cx3 * (0.76 + vDrop * 0.28) + vDrop * vDrop * 0.12;
      curPos.setXYZ(ci3, gatherX, cy3, pleat);
    }
    curtainGeom.computeVertexNormals();
    var curtainMesh = new THREE.Mesh(curtainGeom, mats.curtainFabric);
    curtainMesh.position.set(-7.58, 1.86, -6.82);
    curtainMesh.castShadow = true;
    curtainMesh.receiveShadow = true;
    worldGroup.add(curtainMesh);

    // 窓台の素焼き植木鉢 ＋ 湿潤培養土ドーム ＋ ハート〜卵形V折り目観葉植物の葉9枚
    var potGroup = new THREE.Group();
    potGroup.position.set(-3.88, -1.10, -7.02);
    worldGroup.add(potGroup);
    addContactAO(THREE, potGroup, mats.contactAORound, 0.78, 0.78, 0.004, 0.85);

    var saucerMesh = new THREE.Mesh(new THREE.LatheGeometry([
      new THREE.Vector2(0.001, 0.0), new THREE.Vector2(0.28, 0.0),
      new THREE.Vector2(0.32, 0.065), new THREE.Vector2(0.29, 0.072),
      new THREE.Vector2(0.25, 0.024), new THREE.Vector2(0.001, 0.024)
    ], 28), mats.ceramicPot);
    saucerMesh.castShadow = true;
    potGroup.add(saucerMesh);

    var potMesh = new THREE.Mesh(new THREE.LatheGeometry([
      new THREE.Vector2(0.001, 0.024), new THREE.Vector2(0.21, 0.024),
      new THREE.Vector2(0.29, 0.44),  new THREE.Vector2(0.32, 0.45),
      new THREE.Vector2(0.325, 0.52), new THREE.Vector2(0.275, 0.52),
      new THREE.Vector2(0.265, 0.43), new THREE.Vector2(0.001, 0.43)
    ], 32), mats.ceramicPot);
    potMesh.castShadow = true;
    potMesh.receiveShadow = true;
    potGroup.add(potMesh);

    // 鉢内側の湿った培養土盛り上がりドーム (y = 0.445, 半径 0.270)
    var soilPts = [];
    for (var spI = 0; spI <= 8; spI++) {
      var stSoil = spI / 8.0;
      var rSoil = Math.max(0.001, stSoil * 0.272);
      var ySoil = 0.462 - stSoil * stSoil * 0.024;
      soilPts.push(new THREE.Vector2(rSoil, ySoil));
    }
    var soilMesh = new THREE.Mesh(new THREE.LatheGeometry(soilPts, 20), mats.pottingSoil);
    soilMesh.receiveShadow = true;
    potGroup.add(soilMesh);

    var foldedLeafGeom = buildFoldedOvateLeafGeometry(THREE);
    var potLeafMats = [
      mats.foliageLeaf,
      (function () { var m = mats.foliageLeaf.clone(); m.color = new THREE.Color(0xD4EA9E); return m; })(),
      (function () { var m = mats.foliageLeaf.clone(); m.color = new THREE.Color(0x88AA78); return m; })()
    ];

    for (var li2 = 0; li2 < 9; li2++) {
      var lAng = li2 * 2.39996 + 0.4;
      var lRad = 0.05 + (li2 % 3) * 0.065;
      var lH = 0.54 + (li2 % 4) * 0.078;
      var baseX = Math.cos(lAng) * lRad;
      var baseZ = Math.sin(lAng) * lRad;
      var stemCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(Math.cos(lAng) * 0.02, 0.45, Math.sin(lAng) * 0.02),
        new THREE.Vector3(baseX * 0.6, lH - 0.02, baseZ * 0.6),
        new THREE.Vector3(baseX, lH, baseZ)
      ]);
      potGroup.add(new THREE.Mesh(new THREE.TubeGeometry(stemCurve, 8, 0.0095, 6, false), potLeafMats[2]));

      var leafMesh = new THREE.Mesh(foldedLeafGeom, potLeafMats[li2 % 3]);
      leafMesh.position.set(baseX, lH, baseZ);
      // 葉柄から外周方向へ伸びて葉先が自然にしなる姿勢
      leafMesh.rotation.order = 'YXZ';
      leafMesh.rotation.set(0.16 + (li2 % 3) * 0.14, Math.atan2(baseX, baseZ), (li2 % 2 - 0.5) * 0.18);
      var lSc = 0.78 + (li2 % 3) * 0.22;
      leafMesh.scale.set(lSc, lSc, lSc);
      leafMesh.castShadow = true;
      leafMesh.receiveShadow = true;
      potGroup.add(leafMesh);
    }

    // =========================================================================
    // 第3層：屋外中庭（犬走り玉砂利・レンガ花壇・自然低木・土縁レンガ道・3D草穂180株・ベンチ・3種多段樹木＆アルファ葉房256個・西日ロングシャドウ）
    // =========================================================================
    var yardGeom = new THREE.PlaneGeometry(68, 42, 52, 34);
    yardGeom.rotateX(-Math.PI * 0.5);
    var yPos = yardGeom.attributes.position;
    for (var yi = 0; yi < yPos.count; yi++) {
      var wx = yPos.getX(yi);
      var wz = yPos.getZ(yi) - 25.0;
      yPos.setXYZ(yi, wx, getCourtyardTerrainY(wx, wz), wz);
    }
    yardGeom.computeVertexNormals();
    var yardMesh = new THREE.Mesh(yardGeom, mats.courtyardGrass);
    yardMesh.receiveShadow = true;
    worldGroup.add(yardMesh);

    // 地形追従リボン生成ヘルパー
    function buildTerrainRibbonMesh(xMin, xMax, segX, zCenterFn, width, heightAbove, camberAmp, uRepeat, mat) {
      var segZ = 3;
      var vCnt = (segX + 1) * (segZ + 1);
      var rPos = new Float32Array(vCnt * 3);
      var rUv = new Float32Array(vCnt * 2);
      var rIdx = [];
      for (var ix = 0; ix <= segX; ix++) {
        var tx = ix / segX;
        var px = xMin + tx * (xMax - xMin);
        var zc = zCenterFn(px);
        for (var iz = 0; iz <= segZ; iz++) {
          var tz = (iz / segZ) - 0.5;
          var pz = zc + tz * width;
          var cam = (0.25 - tz * tz) * camberAmp;
          var vi = ix * (segZ + 1) + iz;
          rPos[vi * 3] = px;
          rPos[vi * 3 + 1] = getCourtyardTerrainY(px, pz) + heightAbove + cam;
          rPos[vi * 3 + 2] = pz;
          rUv[vi * 2] = tx * uRepeat;
          rUv[vi * 2 + 1] = iz / segZ;
        }
      }
      for (var ix2 = 0; ix2 < segX; ix2++) {
        for (var iz2 = 0; iz2 < segZ; iz2++) {
          var a = ix2 * (segZ + 1) + iz2, b = a + 1, d = a + (segZ + 1), c = d + 1;
          rIdx.push(a, b, d, b, c, d);
        }
      }
      var rg = new THREE.BufferGeometry();
      rg.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
      rg.setAttribute('uv', new THREE.BufferAttribute(rUv, 2));
      rg.setIndex(rIdx);
      rg.computeVertexNormals();
      var rm = new THREE.Mesh(rg, mat);
      rm.receiveShadow = true;
      return rm;
    }

    // ① 校舎窓下の犬走り（玉砂利帯 z = -7.55..-8.55 ＋ コンクリート見切り縁石）と低いレンガ花壇縁 (z = -8.65..-9.75)
    worldGroup.add(buildTerrainRibbonMesh(-19.0, 19.0, 36, function () { return -8.05; }, 1.04, 0.032, 0.02, 4.0, mats.pebbleGravel));

    var apronDividerGeom = createBeveledSlabGeometry(THREE, 1.52, 0.18, 0.24, 0.02, 0.015, 3, 1.0, 0.4);
    var apronDividerMat = mats.gardenRock.clone(); apronDividerMat.color = new THREE.Color(0xC2BCB2);
    var apronDividerInst = new THREE.InstancedMesh(apronDividerGeom, apronDividerMat, 24);
    apronDividerInst.receiveShadow = true;
    for (var ad = 0; ad < 24; ad++) {
      var adx = -17.25 + ad * 1.50;
      var adz = -8.58;
      dummy.position.set(adx, getCourtyardTerrainY(adx, adz) - 0.14, adz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      apronDividerInst.setMatrixAt(ad, dummy.matrix);
    }
    apronDividerInst.instanceMatrix.needsUpdate = true;
    worldGroup.add(apronDividerInst);

    // 花壇内の培養土ベッド＋低いレンガ積み花壇縁 (z ≈ -9.68)
    worldGroup.add(buildTerrainRibbonMesh(-18.5, 18.5, 36, function (x) { return -9.16 + Math.sin(x * 0.18) * 0.10; }, 1.08, 0.08, 0.06, 8.0, mats.pottingSoil));

    var planterBrickGeom = createBeveledSlabGeometry(THREE, 1.48, 0.28, 0.34, 0.03, 0.02, 3, 0.8, 0.4);
    var planterBrickMat = mats.walkwayBrick.clone(); planterBrickMat.color = new THREE.Color(0xffffff);
    var planterBrickInst = new THREE.InstancedMesh(planterBrickGeom, planterBrickMat, 24);
    planterBrickInst.castShadow = true;
    planterBrickInst.receiveShadow = true;
    for (var pbI = 0; pbI < 24; pbI++) {
      var pbx = -17.25 + pbI * 1.50;
      var pbz = -9.68 + Math.sin(pbx * 0.18) * 0.10;
      var pbSlope = -Math.atan(0.10 * 0.18 * Math.cos(pbx * 0.18));
      dummy.position.set(pbx, getCourtyardTerrainY(pbx, pbz) - 0.12 + ((pbI % 3 - 1) * 0.012), pbz);
      dummy.rotation.set(0, pbSlope, (pbI % 2 - 0.5) * 0.018);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      planterBrickInst.setMatrixAt(pbI, dummy.matrix);
      var bWarm = 0.88 + ((pbI * 13) % 7) * 0.032;
      tmpColor.setRGB(bWarm, bWarm * 0.97, bWarm * 0.94);
      planterBrickInst.setColorAt(pbI, tmpColor);
    }
    planterBrickInst.instanceMatrix.needsUpdate = true;
    planterBrickInst.instanceColor.needsUpdate = true;
    worldGroup.add(planterBrickInst);

    // ③ 遊歩道両脇の自然な土肌なじみ帯 (幅 0.42 × 両側) ＋ レンガ遊歩道 ＋ 微小傾きジッター入り石縁石32個
    worldGroup.add(buildTerrainRibbonMesh(-26.0, 26.0, 56, function (x) { return getCourtyardPathZ(x) - 1.30; }, 0.46, 0.008, 0.015, 16.0, mats.pottingSoil));
    worldGroup.add(buildTerrainRibbonMesh(-26.0, 26.0, 56, function (x) { return getCourtyardPathZ(x) + 1.30; }, 0.46, 0.008, 0.015, 16.0, mats.pottingSoil));
    worldGroup.add(buildTerrainRibbonMesh(-26.0, 26.0, 56, getCourtyardPathZ, 2.42, 0.018, 0.10, 3.2, mats.walkwayBrick));

    var curbGeom = createBeveledSlabGeometry(THREE, 1.38, 0.24, 0.26, 0.04, 0.025, 3, 1.0, 0.5);
    var curbMat = mats.gardenRock.clone();
    curbMat.color = new THREE.Color(0xffffff);
    var curbInst = new THREE.InstancedMesh(curbGeom, curbMat, 32);
    curbInst.castShadow = true;
    curbInst.receiveShadow = true;
    var curbCoords = [];
    for (var kb = 0; kb < 32; kb++) {
      var sideK = kb < 16 ? -1 : 1;
      var slotK = kb % 16;
      var kx = -18.0 + slotK * 2.4;
      var kzCenter = getCourtyardPathZ(kx);
      var slopeYaw = -Math.atan(1.15 * 0.115 * Math.cos(kx * 0.115 + 0.52));
      var kz = kzCenter + sideK * 1.28;
      var jH = (hash3(kb, 3, 7, 1901) - 0.5) * 0.05;
      var jTiltX = (hash3(kb, 11, 5, 1907) - 0.5) * 0.075;
      var jTiltZ = (hash3(kb, 17, 9, 1913) - 0.5) * 0.075;
      var ky = getCourtyardTerrainY(kx, kz) - 0.12 + jH;
      dummy.position.set(kx, ky, kz);
      dummy.rotation.set(jTiltX, slopeYaw + (hash3(kb, 23, 1, 1931) - 0.5) * 0.05, jTiltZ);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      curbInst.setMatrixAt(kb, dummy.matrix);
      var cTone = 0.84 + ((kb * 17) % 8) * 0.036;
      tmpColor.setRGB(cTone, cTone * 0.99, cTone * 0.95);
      curbInst.setColorAt(kb, tmpColor);
      curbCoords.push([kx, kz + sideK * 0.18]);
    }
    curbInst.instanceMatrix.needsUpdate = true;
    curbInst.instanceColor.needsUpdate = true;
    worldGroup.add(curbInst);

    // 地面に約4割埋設された自然庭石18個（足元 AO は fog:false 済み）
    var rockGeomA = buildNaturalGardenRockGeometry(THREE, 11);
    var rockGeomB = buildNaturalGardenRockGeometry(THREE, 37);
    var rockMinYA = rockGeomA.boundingBox.min.y, rockMinYB = rockGeomB.boundingBox.min.y;
    var rockHeightA = rockGeomA.boundingBox.max.y - rockMinYA;
    var rockHeightB = rockGeomB.boundingBox.max.y - rockMinYB;
    var rockMatA = mats.gardenRock.clone(); rockMatA.color = new THREE.Color(0xffffff);
    var rockMatB = mats.gardenRock.clone(); rockMatB.color = new THREE.Color(0xffffff);
    var rockInstA = new THREE.InstancedMesh(rockGeomA, rockMatA, 9);
    var rockInstB = new THREE.InstancedMesh(rockGeomB, rockMatB, 9);
    rockInstA.castShadow = rockInstA.receiveShadow = true;
    rockInstB.castShadow = rockInstB.receiveShadow = true;

    var rockClusters = [
      [-11.2, -10.6, 1.35], [-10.4, -10.9, 0.85], [-10.8, -10.2, 0.65],
      [-5.6, -11.0, 1.25],  [-4.9, -11.3, 0.78],
      [-1.2, -15.4, 1.45],  [-0.4, -15.1, 0.92],  [-0.9, -15.9, 0.68],
      [3.8, -10.8, 1.30],   [4.5, -11.1, 0.82],
      [8.2, -15.2, 1.42],   [9.0, -14.8, 0.95],   [8.6, -15.7, 0.72],
      [-7.8, -17.6, 1.50],  [-7.0, -17.9, 0.90],
      [2.1, -19.2, 1.38],   [2.9, -19.5, 0.86],   [11.8, -12.0, 1.22]
    ];
    for (var ri2 = 0; ri2 < 18; ri2++) {
      var rc = rockClusters[ri2];
      var rx2 = rc[0], rz2 = rc[1], rSc = rc[2];
      var useB = (ri2 & 1) === 1;
      var instR = useB ? rockInstB : rockInstA;
      var localIdx = ri2 >> 1;
      var sclY = rSc * 0.85;
      var rockHeight = (useB ? rockHeightB : rockHeightA) * sclY;
      var minLocalY = (useB ? rockMinYB : rockMinYA) * sclY;
      var terrY = getCourtyardTerrainY(rx2, rz2);
      var embedY = (terrY - rockHeight * 0.38) - minLocalY;

      dummy.position.set(rx2, embedY, rz2);
      dummy.rotation.set((ri2 % 3) * 0.12, ri2 * 1.37, ((ri2 + 1) % 3) * 0.10);
      dummy.scale.set(rSc, sclY, rSc * (0.92 + (ri2 % 3) * 0.12));
      dummy.updateMatrix();
      instR.setMatrixAt(localIdx, dummy.matrix);

      var rLum = 0.84 + ((ri2 * 23) % 9) * 0.032;
      tmpColor.setRGB(rLum, rLum * 0.99, rLum * 0.96);
      instR.setColorAt(localIdx, tmpColor);

      var rockAO = addContactAO(THREE, worldGroup, mats.contactAORound, 1.25 * rSc, 1.15 * rSc, terrY + 0.018, 0.68);
      rockAO.position.set(rx2, terrY + 0.018, rz2);
    }
    rockInstA.instanceMatrix.needsUpdate = rockInstA.instanceColor.needsUpdate = true;
    rockInstB.instanceMatrix.needsUpdate = rockInstB.instanceColor.needsUpdate = true;
    worldGroup.add(rockInstA);
    worldGroup.add(rockInstB);

    // ④ 中庭の木製座板＆鋳鉄フレームガーデンベンチ (x = -4.35, z = -13.95, rotation.y = 0.22)
    var benchX = -4.35, benchZ = -13.95;
    var benchY = getCourtyardTerrainY(benchX, benchZ);
    var gardenBench = buildCourtyardGardenBenchGroup(THREE, mats);
    gardenBench.position.set(benchX, benchY, benchZ);
    gardenBench.rotation.y = 0.22;
    worldGroup.add(gardenBench);

    // ⑤ 西日投影方向 (+0.74, 0, +0.68) へ伸びる地形追従ロングシャドウデカールヘルパー (fog:false)
    function addCourtyardSunShadowDecal(originX, originZ, shadowLen, shadowWidth, opacity, useDapple) {
      var dirX = 0.736, dirZ = 0.677;
      var yaw = Math.atan2(dirX, dirZ);
      var cx = originX + dirX * shadowLen * 0.44;
      var cz = originZ + dirZ * shadowLen * 0.44;
      var sg = new THREE.PlaneGeometry(shadowWidth, shadowLen, 4, 6);
      sg.rotateX(-Math.PI * 0.5);
      sg.rotateY(yaw);
      var sp = sg.attributes.position;
      for (var k = 0; k < sp.count; k++) {
        var wxS = cx + sp.getX(k);
        var wzS = cz + sp.getZ(k);
        sp.setXYZ(k, wxS, getCourtyardTerrainY(wxS, wzS) + 0.024, wzS);
      }
      sg.computeVertexNormals();
      var sMat = (useDapple && mats.treeDappleShadow ? mats.treeDappleShadow : mats.contactAORound).clone();
      sMat.opacity = opacity;
      sMat.fog = false;
      sMat.toneMapped = false;
      var sm = new THREE.Mesh(sg, sMat);
      sm.renderOrder = 1;
      worldGroup.add(sm);
    }

    // ベンチの斜め西日影
    addCourtyardSunShadowDecal(benchX, benchZ, 2.55, 2.35, 0.42, false);

    // ② 自然な低木植え込み（14個クローン球を廃止し、木質多枝ベース18株＋アルファ抜き葉房72インスタンス＋新芽/小花ハイライト）
    var bouquetGeomA = buildCrossedLeafSprigBouquetGeometry(THREE, 0.35);
    var bouquetGeomB = buildCrossedLeafSprigBouquetGeometry(THREE, 1.92);

    var shrubBaseGeom = buildShrubTwigBaseGeometry(THREE);
    var shrubBarkMat = mats.treeBark.clone(); shrubBarkMat.color = new THREE.Color(0xffffff);
    var shrubTwigInst = new THREE.InstancedMesh(shrubBaseGeom, shrubBarkMat, 18);
    shrubTwigInst.castShadow = true;

    var shrubBoughMat = mats.foliageBoughSun.clone(); shrubBoughMat.color = new THREE.Color(0xffffff);
    var shrubBoughInst = new THREE.InstancedMesh(bouquetGeomA, shrubBoughMat, 72);
    shrubBoughInst.castShadow = true;
    shrubBoughInst.receiveShadow = true;

    // 18株の不規則クラスター配置（花壇縁内側〜小道脇）
    var shrubCoords = [
      [-14.8, -9.15, 1.05], [-13.2, -9.28, 0.88], [-10.8, -9.10, 1.12], [-9.4, -9.32, 0.84],
      [-6.8, -9.12, 1.08],  [-5.3, -9.24, 0.92],  [-2.6, -9.18, 1.02],  [-1.2, -9.08, 0.82],
      [1.8, -9.16, 1.10],   [3.3, -9.28, 0.86],   [6.1, -9.12, 1.04],   [7.6, -9.26, 0.90],
      [10.4, -9.15, 1.14],  [12.0, -9.25, 0.88],  [14.6, -9.18, 1.02],
      [-6.4, -14.5, 0.96],  [4.8, -11.4, 0.86],   [-1.8, -15.0, 0.90]
    ];

    var sbPtr = 0;
    for (var sh = 0; sh < 18; sh++) {
      var scrd = shrubCoords[sh];
      var shx = scrd[0], shz = scrd[1], shSc = scrd[2];
      var shy = getCourtyardTerrainY(shx, shz) + 0.06;

      dummy.position.set(shx, shy, shz);
      dummy.rotation.set(0, sh * 1.17, 0);
      dummy.scale.set(shSc, shSc, shSc);
      dummy.updateMatrix();
      shrubTwigInst.setMatrixAt(sh, dummy.matrix);
      tmpColor.setRGB(0.90, 0.88, 0.84);
      shrubTwigInst.setColorAt(sh, tmpColor);

      if ((sh & 1) === 0) {
        addCourtyardSunShadowDecal(shx, shz, 2.05 * shSc, 1.55 * shSc, 0.34, true);
      }

      for (var sbf = 0; sbf < 4; sbf++) {
        var bAngS = sh * 0.9 + sbf * 1.57;
        var radS = sbf === 3 ? 0.06 : (0.24 * shSc);
        var hS = sbf === 3 ? (0.48 * shSc) : (0.31 * shSc);
        var bScS = (0.46 + (sbf === 3 ? 0.14 : (sh % 3) * 0.06)) * shSc;

        dummy.position.set(shx + Math.cos(bAngS) * radS, shy + hS, shz + Math.sin(bAngS) * radS);
        dummy.rotation.set((sbf === 3 ? 0.05 : 0.22), bAngS, 0.12);
        dummy.scale.set(bScS * 1.12, bScS * 0.86, bScS * 1.12);
        dummy.updateMatrix();
        shrubBoughInst.setMatrixAt(sbPtr, dummy.matrix);

        // 上部房の一部に西日に輝く淡い山吹〜若芽色アクセント、懐には深い緑影
        if (sbf === 3 && (sh % 3 !== 1)) {
          tmpColor.setRGB(1.24, 1.18, 0.72);
        } else if (sbf === 1) {
          tmpColor.setRGB(0.46, 0.56, 0.44);
        } else {
          tmpColor.setRGB(0.84, 0.94, 0.68);
        }
        shrubBoughInst.setColorAt(sbPtr, tmpColor);
        sbPtr++;
      }
    }
    shrubTwigInst.instanceMatrix.needsUpdate = shrubTwigInst.instanceColor.needsUpdate = true;
    shrubBoughInst.instanceMatrix.needsUpdate = shrubBoughInst.instanceColor.needsUpdate = true;
    worldGroup.add(shrubTwigInst);
    worldGroup.add(shrubBoughInst);

    // 木製フェンス柵 (z = -22.5)
    var fencePostGeom = createBeveledSlabGeometry(THREE, 0.16, 0.16, 1.42, 0.03, 0.015, 3, 0.4, 0.9);
    var fenceMat = mats.deskWoodPlanks[1].clone();
    var fencePostInst = new THREE.InstancedMesh(fencePostGeom, fenceMat, 16);
    fencePostInst.castShadow = true;
    for (var fp = 0; fp < 16; fp++) {
      var fx = -21.0 + fp * 2.8, fz = -22.5;
      dummy.position.set(fx, getCourtyardTerrainY(fx, fz) - 0.12, fz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      fencePostInst.setMatrixAt(fp, dummy.matrix);
    }
    fencePostInst.instanceMatrix.needsUpdate = true;
    worldGroup.add(fencePostInst);

    for (var railLv = 0; railLv < 2; railLv++) {
      var railPtsF = [];
      for (var rf = 0; rf <= 16; rf++) {
        var rfx = -21.5 + (rf / 16) * 43.0, rfz = -22.42;
        railPtsF.push(new THREE.Vector3(rfx, getCourtyardTerrainY(rfx, rfz) + 0.52 + railLv * 0.52, rfz));
      }
      var fRailMesh = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(railPtsF), 32, 0.055, 6, false), mats.deskWoodPlanks[1]);
      fRailMesh.castShadow = true;
      worldGroup.add(fRailMesh);
    }

    // 多段分岐樹木3アーキタイプ（各4本＝計12本）＋ 球面ベント法線付き交差アルファ葉房ブーケ（計256房）
    var treeArchetypes = [
      buildDetailedTreeSkeletonGeometry(THREE, 0), // 22 anchors
      buildDetailedTreeSkeletonGeometry(THREE, 1), // 21 anchors
      buildDetailedTreeSkeletonGeometry(THREE, 2)  // 21 anchors
    ];

    var trunkInsts = [];
    for (var archI = 0; archI < 3; archI++) {
      var tMat = mats.treeBark.clone();
      tMat.color = new THREE.Color(0xffffff);
      var tInst = new THREE.InstancedMesh(treeArchetypes[archI].geometry, tMat, 4);
      tInst.castShadow = true;
      tInst.receiveShadow = true;
      trunkInsts.push(tInst);
      worldGroup.add(tInst);
    }

    // 4*22 + 4*21 + 4*21 = 256 房 → Sun 128 + Shade 128 に完全均等振り分け
    var boughSunMat = mats.foliageBoughSun.clone(); boughSunMat.color = new THREE.Color(0xffffff);
    var boughShadeMat = mats.foliageBoughShade.clone(); boughShadeMat.color = new THREE.Color(0xffffff);
    var boughInstSun = new THREE.InstancedMesh(bouquetGeomA, boughSunMat, 128);
    var boughInstShade = new THREE.InstancedMesh(bouquetGeomB, boughShadeMat, 128);
    boughInstSun.castShadow = boughInstSun.receiveShadow = true;
    boughInstShade.castShadow = boughInstShade.receiveShadow = true;

    // 窓の正面視界を単調に塞がず3層の奥行きで枝ぶり・空抜けを見せる12本レイアウト [x, z, scaleX, scaleY, yaw, archetypeId]
    var treeSpecs = [
      // 近景層 (左右から窓景をフレーミングし枝ぶりと木漏れ日を室内近くに落とす)
      [-14.2, -11.0, 1.16, 1.20, 0.35, 0],
      [ -6.8, -10.6, 0.98, 1.04, 1.62, 2], // 株立ちで軽やかに窓左越しに抜ける
      [  5.8, -10.5, 1.04, 1.08, 2.54, 1], // 段状横張りで空と遠景時計塔を見せる
      [ 13.6, -11.3, 1.18, 1.15, 0.88, 0],
      // 中景層 (遊歩道の向こう側)
      [-18.0, -17.0, 1.26, 1.30, 2.15, 1],
      [-10.2, -16.4, 1.14, 1.18, 0.74, 0],
      [ -2.4, -17.4, 1.08, 1.12, 3.48, 2],
      [  4.2, -16.5, 1.02, 1.06, 1.28, 2],
      [ 11.4, -17.6, 1.22, 1.20, 2.86, 1],
      // 遠景層 (フェンス奥の豊かな高木背景)
      [-12.8, -24.4, 1.32, 1.36, 1.12, 0],
      [ -4.4, -24.9, 1.24, 1.28, 2.38, 1],
      [  8.2, -24.6, 1.30, 1.34, 0.58, 2]
    ];

    var archCounters = [0, 0, 0];
    var sunIdx = 0, shadeIdx = 0;

    for (var ti = 0; ti < 12; ti++) {
      var ts = treeSpecs[ti];
      var tx = ts[0], tz = ts[1], tScXZ = ts[2], tScY = ts[3], tYaw = ts[4], aId = ts[5];
      var ty = getCourtyardTerrainY(tx, tz) - 0.04;

      var localArchSlot = archCounters[aId]++;
      var leanX = (ti % 3 - 1) * 0.032;
      var leanZ = ((ti + 1) % 3 - 1) * 0.030;
      dummy.position.set(tx, ty, tz);
      dummy.rotation.set(leanX, tYaw, leanZ);
      dummy.scale.set(tScXZ, tScY, tScXZ * (0.94 + (ti % 3) * 0.06));
      dummy.updateMatrix();
      trunkInsts[aId].setMatrixAt(localArchSlot, dummy.matrix);
      var bTone = 0.86 + (ti % 4) * 0.065;
      tmpColor.setRGB(bTone, bTone * 0.98, bTone * 0.95);
      trunkInsts[aId].setColorAt(localArchSlot, tmpColor);

      // 根元接地AO (fog:false) ＋ 西日木漏れ日ロングシャドウ (長さ 4.4〜6.2)
      var treeAO = addContactAO(THREE, worldGroup, mats.contactAORound, 2.25 * tScXZ, 2.25 * tScXZ, ty + 0.06, 0.76);
      treeAO.position.set(tx, ty + 0.06, tz);
      addCourtyardSunShadowDecal(tx, tz, (4.4 + (ti % 3) * 0.85) * tScXZ, 3.65 * tScXZ, 0.46, true);

      var cosY = Math.cos(tYaw), sinY = Math.sin(tYaw);
      var ancList = treeArchetypes[aId].anchors;

      for (var ai = 0; ai < ancList.length; ai++) {
        var an = ancList[ai];
        var wxOff = (an.x * cosY + an.z * sinY) * tScXZ;
        var wzOff = (-an.x * sinY + an.z * cosY) * tScXZ;
        var wyOff = an.y * tScY;

        var wdx = an.dx * cosY + an.dz * sinY;
        var wdz = -an.dx * sinY + an.dz * cosY;
        var bAzim = Math.atan2(wdx, wdz) + ((ti * 7 + ai * 3) % 5 - 2) * 0.14;
        var bPitch = an.droop + ((ai % 3 - 1) * 0.08);
        var bRoll = ((ti + ai) % 5 - 2) * 0.10;
        var bSc = an.scale * tScXZ * (0.94 + ((ti * 5 + ai) % 4) * 0.055);

        dummy.position.set(tx + wxOff, ty + wyOff, tz + wzOff);
        dummy.rotation.order = 'YXZ';
        dummy.rotation.set(bPitch, bAzim, bRoll);
        // 上層は大きく扁平な層状に広がり、枝ぶりの隙間（20〜30%）と空抜けを確保
        dummy.scale.set(bSc * 1.08, bSc * 0.82, bSc * 1.08);
        dummy.updateMatrix();
        dummy.rotation.order = 'XYZ';

        // 西日方向 (-0.655, +0.473, -0.594) に対する樹冠内露出度から 3段階色温度グラデーション
        var crownRelY = (an.y - 2.65) / 1.45;
        var sunDot = (-wxOff * 0.56 + crownRelY * tScY * 0.72 - wzOff * 0.40) / Math.max(0.7, tScXZ * 1.65);
        var sunExp = Math.max(0.0, Math.min(1.0, 0.50 + sunDot * 0.52));

        var rC, gC, bC;
        if (sunExp > 0.55) {
          // 中間緑 (0.82, 0.88, 0.72) → 西日若草〜琥珀ハイライト (1.18, 1.14, 0.78)
          var uHi = (sunExp - 0.55) / 0.45;
          rC = 0.82 + 0.36 * uHi;
          gC = 0.88 + 0.26 * uHi;
          bC = 0.72 + 0.06 * uHi;
        } else {
          // 樹冠懐の青み深森影 (0.32, 0.40, 0.36) → 中間緑 (0.82, 0.88, 0.72)
          var uLo = sunExp / 0.55;
          rC = 0.32 + 0.50 * uLo;
          gC = 0.40 + 0.48 * uLo;
          bC = 0.36 + 0.36 * uLo;
        }
        tmpColor.setRGB(rC, gC, bC);

        // 西日側を優先しつつ 128 : 128 に振り分け
        var preferSun = (sunExp >= 0.48);
        if ((preferSun && sunIdx < 128) || shadeIdx >= 128) {
          boughInstSun.setMatrixAt(sunIdx, dummy.matrix);
          boughInstSun.setColorAt(sunIdx, tmpColor);
          sunIdx++;
        } else {
          boughInstShade.setMatrixAt(shadeIdx, dummy.matrix);
          boughInstShade.setColorAt(shadeIdx, tmpColor);
          shadeIdx++;
        }
      }
    }

    for (var archI2 = 0; archI2 < 3; archI2++) {
      trunkInsts[archI2].instanceMatrix.needsUpdate = true;
      trunkInsts[archI2].instanceColor.needsUpdate = true;
    }
    boughInstSun.instanceMatrix.needsUpdate = boughInstSun.instanceColor.needsUpdate = true;
    boughInstShade.instanceMatrix.needsUpdate = boughInstShade.instanceColor.needsUpdate = true;
    worldGroup.add(boughInstSun);
    worldGroup.add(boughInstShade);

    // ③-B 庭石18個・樹木根元12本・縁石脇・ベンチ足元に生えるアルファ抜き3D草穂タフト (InstancedMesh 180株)
    var grassTuftGeom = buildGrassTuftClusterGeometry(THREE);
    var grassTuftMat = mats.grassTuftAlpha.clone(); grassTuftMat.color = new THREE.Color(0xffffff);
    var grassTuftInst = new THREE.InstancedMesh(grassTuftGeom, grassTuftMat, 180);
    grassTuftInst.castShadow = false;
    grassTuftInst.receiveShadow = true;

    for (var gt = 0; gt < 180; gt++) {
      var gxT, gzT, gSc;
      if (gt < 54) {
        // 庭石18個の根元まわり (各3株)
        var rk = rockClusters[(gt / 3) | 0];
        var gAngR = (gt % 3) * 2.1 + gt * 0.37;
        var gRadR = (0.42 + (gt % 2) * 0.16) * rk[2];
        gxT = rk[0] + Math.cos(gAngR) * gRadR;
        gzT = rk[1] + Math.sin(gAngR) * gRadR;
        gSc = 0.85 + (gt % 4) * 0.18;
      } else if (gt < 102) {
        // 樹木12本の根張り脇 (各4株)
        var trk = treeSpecs[((gt - 54) / 4) | 0];
        var gAngT = (gt % 4) * 1.57 + trk[4];
        var gRadT = (0.38 + (gt % 3) * 0.14) * trk[2];
        gxT = trk[0] + Math.cos(gAngT) * gRadT;
        gzT = trk[1] + Math.sin(gAngT) * gRadT;
        gSc = 0.95 + (gt % 3) * 0.22;
      } else if (gt < 166) {
        // 遊歩道縁石32個の外脇 (各2株)
        var cbC = curbCoords[((gt - 102) >> 1) % 32];
        gxT = cbC[0] + ((gt & 1) ? 0.42 : -0.38);
        gzT = cbC[1] + ((gt % 3 - 1) * 0.14);
        gSc = 0.76 + (gt % 4) * 0.16;
      } else {
        // ベンチ脚まわり＆花壇前芝生アクセント (14株)
        var biG = gt - 166;
        if (biG < 6) {
          gxT = benchX + (biG % 3 - 1) * 0.88;
          gzT = benchZ + (biG < 3 ? 0.36 : -0.34);
        } else {
          gxT = -12.5 + (biG - 6) * 3.4;
          gzT = -10.05 + Math.sin(biG * 2.1) * 0.25;
        }
        gSc = 0.88 + (biG % 3) * 0.18;
      }

      var gyT = getCourtyardTerrainY(gxT, gzT) - 0.03;
      dummy.position.set(gxT, gyT, gzT);
      dummy.rotation.set((gt % 3 - 1) * 0.06, gt * 1.93, ((gt + 1) % 3 - 1) * 0.06);
      dummy.scale.set(gSc, gSc * (0.85 + (gt % 4) * 0.12), gSc);
      dummy.updateMatrix();
      grassTuftInst.setMatrixAt(gt, dummy.matrix);

      var gWarm = 0.74 + ((gt * 19) % 9) * 0.052;
      tmpColor.setRGB(gWarm * 1.04, gWarm, gWarm * 0.82);
      grassTuftInst.setColorAt(gt, tmpColor);
    }
    grassTuftInst.instanceMatrix.needsUpdate = grassTuftInst.instanceColor.needsUpdate = true;
    worldGroup.add(grassTuftInst);

    // =========================================================================
    // 第4層：彫り込み窓列・軒の出・破風板・ルーバー時計塔を持つ遠景別棟校舎 (z = -33.5) ＆ 2層遠景稜線
    // =========================================================================
    var annexGroup = new THREE.Group();
    annexGroup.position.set(0, -3.2, -33.5);
    worldGroup.add(annexGroup);

    function addDetailedGabledBuilding(bx, bz, bw, bd, bh, roofH, winCols, hasTower) {
      var bg = new THREE.Group();
      bg.position.set(bx, 0, bz);

      // 基礎台座＋本体外壁＋1・2階間の胴蛇腹コーニス帯
      var plinth = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.24, 0.38, bd + 0.24), mats.gardenRock);
      plinth.position.y = 0.19;
      bg.add(plinth);

      var wall = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), mats.distantBuildingWall);
      wall.position.y = bh * 0.5;
      bg.add(wall);

      var beltTrim = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.14, 0.14, bd + 0.14), mats.distantBuildingTrim);
      beltTrim.position.y = bh * 0.50;
      bg.add(beltTrim);

      // 軒下暗影帯 ＋ 壁から 0.44 張り出す切妻屋根・破風板・棟包み
      var eaveShadow = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.22, 0.22, bd + 0.32), mats.distantEaveShadow);
      eaveShadow.position.y = bh - 0.08;
      bg.add(eaveShadow);

      var eaveHalfD = bd * 0.5 + 0.44;
      var eaveSpanW = bw + 0.84;
      var rShape = new THREE.Shape();
      rShape.moveTo(-eaveHalfD, -0.06);
      rShape.lineTo(eaveHalfD, -0.06);
      rShape.lineTo(eaveHalfD, 0.08);
      rShape.lineTo(0, roofH);
      rShape.lineTo(-eaveHalfD, 0.08);
      rShape.closePath();
      var rGeom = new THREE.ExtrudeGeometry(rShape, { depth: eaveSpanW, bevelEnabled: false });
      rGeom.rotateY(Math.PI * 0.5);
      rGeom.translate(-eaveSpanW * 0.5, bh, 0);
      bg.add(new THREE.Mesh(rGeom, mats.distantBuildingRoof));

      // 棟包み（リッジキャップ）
      var ridgeCap = new THREE.Mesh(new THREE.BoxGeometry(eaveSpanW + 0.08, 0.16, 0.24), mats.distantBuildingTrim);
      ridgeCap.position.set(0, bh + roofH + 0.02, 0);
      bg.add(ridgeCap);

      // 手前南面 (+Z側 z = bd*0.5) に規則正しく並ぶ1階・2階の彫り込み窓開口列 (各階 6〜8窓 ＋ 白い窓台枠)
      var cols = winCols || 7;
      var marginX = 0.62;
      var stepW = (bw - marginX * 2.0) / Math.max(1, cols - 1);
      var winW = Math.min(0.56, stepW * 0.62);
      var winH = bh * 0.26;
      var frameParts = [];
      var glassParts = [];

      for (var fl = 0; fl < 2; fl++) {
        var wy = (fl === 0 ? bh * 0.27 : bh * 0.74);
        for (var wc = 0; wc < cols; wc++) {
          var wxW = -bw * 0.5 + marginX + wc * stepW;
          // 窓外枠＆下窓台シル
          var frm = new THREE.BoxGeometry(winW + 0.11, winH + 0.10, 0.10);
          frm.translate(wxW, wy, bd * 0.5 + 0.01);
          frameParts.push(frm);
          var sillW = new THREE.BoxGeometry(winW + 0.18, 0.07, 0.16);
          sillW.translate(wxW, wy - winH * 0.5 - 0.03, bd * 0.5 + 0.04);
          frameParts.push(sillW);
          // 暗い奥まったガラス面＋中央細桟
          var gls = new THREE.BoxGeometry(winW, winH, 0.06);
          gls.translate(wxW, wy, bd * 0.5 + 0.045);
          glassParts.push(gls);
          var mul = new THREE.BoxGeometry(winW, 0.035, 0.08);
          mul.translate(wxW, wy + 0.04, bd * 0.5 + 0.055);
          frameParts.push(mul);
        }
      }
      bg.add(new THREE.Mesh(mergeBufferGeometriesSimple(THREE, frameParts), mats.distantBuildingTrim));
      bg.add(new THREE.Mesh(mergeBufferGeometriesSimple(THREE, glassParts), mats.distantBuildingWindow));

      if (hasTower) {
        // 文字・針ゼロの時計塔：コーニス軒＋四方ルーバー開口陰影＋丸い陰影くぼみのみ
        var tx0 = 0.6;
        var twH = 2.95;
        var twBaseY = bh + 1.15;
        var tw = new THREE.Mesh(new THREE.BoxGeometry(1.82, twH, 1.82), mats.distantBuildingWall);
        tw.position.set(tx0, twBaseY, 0);
        bg.add(tw);

        var twCornice = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.18, 2.14), mats.distantBuildingTrim);
        twCornice.position.set(tx0, twBaseY + twH * 0.5 - 0.05, 0);
        bg.add(twCornice);

        // 四方のルーバー陰影スリット3段
        for (var lv = 0; lv < 3; lv++) {
          var lvy = twBaseY - 0.35 + lv * 0.20;
          var lvBoxF = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.08, 1.88), mats.distantEaveShadow);
          lvBoxF.position.set(tx0, lvy, 0);
          bg.add(lvBoxF);
          var lvBoxS = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.08, 0.76), mats.distantEaveShadow);
          lvBoxS.position.set(tx0, lvy, 0);
          bg.add(lvBoxS);
        }

        // 丸い時計枠リムと暗い円形凹み陰影（文字・数字・針一切なし）
        var dialRim = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.055, 8, 20), mats.distantBuildingTrim);
        dialRim.position.set(tx0, twBaseY + 0.68, 0.92);
        bg.add(dialRim);
        var dialRecess = new THREE.Mesh(new THREE.CircleGeometry(0.33, 20), mats.distantBuildingWindow);
        dialRecess.position.set(tx0, twBaseY + 0.68, 0.925);
        bg.add(dialRecess);

        var spire = new THREE.Mesh(new THREE.ConeGeometry(1.56, 1.92, 4), mats.distantBuildingRoof);
        spire.rotation.y = Math.PI * 0.25;
        spire.position.set(tx0, twBaseY + twH * 0.5 + 0.96, 0);
        bg.add(spire);
      }

      annexGroup.add(bg);
    }

    addDetailedGabledBuilding(-19.5, -1.5, 7.2, 4.2, 3.3, 1.65, 7, false);
    addDetailedGabledBuilding( -8.2, -2.2, 6.0, 4.0, 3.0, 1.52, 6, false);
    addDetailedGabledBuilding(  6.8, -0.8, 6.8, 4.4, 3.5, 1.82, 7, true);
    addDetailedGabledBuilding( 20.5, -2.4, 6.4, 4.0, 3.1, 1.55, 6, false);

    // 中遠景の雑木林リッジ層 (z = -39.5) ＋ 遠景丘陵リッジ層 (z = -46.0) の2段空気遠近
    var midRidgeGeom = new THREE.PlaneGeometry(96, 11, 64, 6);
    midRidgeGeom.rotateX(-Math.PI * 0.5);
    var mrPos = midRidgeGeom.attributes.position;
    for (var mri = 0; mri < mrPos.count; mri++) {
      var mrx = mrPos.getX(mri);
      var mrz = mrPos.getZ(mri);
      var mrCrest = Math.pow(Math.max(0.0, 1.0 - Math.min(1.0, Math.abs(mrz + 0.8) / 5.2)), 1.25);
      var mrProf = 3.8 + 1.35 * Math.sin(mrx * 0.11 + 1.4) + 0.75 * Math.cos(mrx * 0.24 - 0.8) + 0.38 * Math.sin(mrx * 0.52);
      mrPos.setXYZ(mri, mrx, -3.5 + mrProf * mrCrest, -39.5 + mrz);
    }
    midRidgeGeom.computeVertexNormals();
    worldGroup.add(new THREE.Mesh(midRidgeGeom, mats.midForestRidge));

    var hillGeom = new THREE.PlaneGeometry(112, 16, 64, 8);
    hillGeom.rotateX(-Math.PI * 0.5);
    var hPos = hillGeom.attributes.position;
    for (var hi2 = 0; hi2 < hPos.count; hi2++) {
      var hx2 = hPos.getX(hi2), hz2 = hPos.getZ(hi2);
      var crest = Math.pow(Math.max(0.0, 1.0 - Math.min(1.0, Math.abs(hz2 + 1.2) / 7.5)), 1.35);
      var ridgeProfile = 6.4 + 2.15 * Math.sin(hx2 * 0.068 + 0.7) + 1.10 * Math.cos(hx2 * 0.145 - 0.4) + 0.55 * Math.sin(hx2 * 0.31 + 1.2);
      hPos.setXYZ(hi2, hx2, -3.5 + ridgeProfile * crest, -46.5 + hz2);
    }
    hillGeom.computeVertexNormals();
    worldGroup.add(new THREE.Mesh(hillGeom, mats.distantHillRidge));

    // =========================================================================
    // 5. 木製学校机（5枚独立無垢板 1:1 非ラップUV ＋ 削り出し鉛筆溝 ＋ 端ばめ框 ＋ 幕板4本＆物入れ棚板 ＋ 手前右筆置き枕）
    // =========================================================================
    var deskTopGroup = new THREE.Group();
    deskTopGroup.position.set(0, 0, -0.15);
    deskTopGroup.name = 'DESK_SURFACE';
    worldGroup.add(deskTopGroup);

    var splineCore = new THREE.Mesh(new THREE.BoxGeometry(11.9, 0.36, 8.02), mats.deskGrooveDark);
    splineCore.position.set(0, -0.205, 0);
    deskTopGroup.add(splineCore);

    var plankDepths = [1.68, 1.56, 1.72, 1.60, 1.64];
    var plankYJitter = [-0.0012, 0.0014, -0.0005, 0.0015, -0.0010];
    var curPlankZ = -4.10;

    for (var pk = 0; pk < 5; pk++) {
      var pDepth = plankDepths[pk];
      var zMid = curPlankZ + pDepth * 0.5;
      curPlankZ += pDepth;
      var pGeom;
      if (pk === 0) {
        // 最奥無垢板 (pk=0): 相手陣地の削り出し凹曲面鉛筆溝 (world z = -3.28) を一体成形
        pGeom = buildGroovedRearPlankGeometry(THREE, 11.434, pDepth - 0.005, 0.42, REAR_GROOVE_LAYOUT.z, zMid - 0.15);
      } else {
        var isFrontPlank = (pk === 4);
        // 非ラップUV: uvScaleX=0.96, uvScaleZ=0.94, uvOffU=0.02, uvOffV=0.03 (0..1境界跨ぎゼロ)
        pGeom = createBeveledSlabGeometry(
          THREE, 11.434, pDepth - 0.005, 0.42,
          isFrontPlank ? 0.06 : 0.022, 0.014, 4,
          0.96, 0.94, false, 0.02, 0.03
        );
      }
      var pMesh = new THREE.Mesh(pGeom, mats.deskWoodPlanks[pk]);
      pMesh.position.set(0, -0.42 + plankYJitter[pk], zMid);
      pMesh.castShadow = true;
      pMesh.receiveShadow = true;
      pMesh.name = 'DESK_SURFACE';
      deskTopGroup.add(pMesh);
    }

    // 削り出し鉛筆溝の底に自然な木陰AOライナーを添える
    var grooveShadeAO = addContactAO(THREE, worldGroup, mats.contactAOCapsule, 0.34, 3.36, -0.033, 0.54);
    grooveShadeAO.position.set(REAR_GROOVE_LAYOUT.centerX, -0.033, REAR_GROOVE_LAYOUT.z);
    grooveShadeAO.rotation.y = Math.PI * 0.5;

    // 左右両端の端ばめ框（deskWoodPlanks[1] と [3] を90度回転・非ラップUVで割り当て）
    for (var eb = -1; eb <= 1; eb += 2) {
      var breadGeom = createBeveledSlabGeometry(
        THREE, 0.478, 8.20, 0.42, 0.10, 0.015, 4, 0.94, 0.92, true, 0.03, 0.03
      );
      var breadMesh = new THREE.Mesh(breadGeom, mats.deskWoodPlanks[eb < 0 ? 1 : 3]);
      breadMesh.position.set(eb * 5.96, -0.42, 0);
      breadMesh.castShadow = true;
      breadMesh.receiveShadow = true;
      breadMesh.name = 'DESK_SURFACE';
      deskTopGroup.add(breadMesh);
    }

    // 手前右の自分陣地：無垢材ペントレイ／筆置き枕 (x = 4.18, y = 0.0, z = -0.18, rotation.y = -0.22)
    var penRestGroup = new THREE.Group();
    penRestGroup.position.set(PEN_REST_LAYOUT.x, 0.0, PEN_REST_LAYOUT.z);
    penRestGroup.rotation.y = PEN_REST_LAYOUT.yaw;
    addContactAO(THREE, penRestGroup, mats.contactAORect, 1.14, 0.46, 0.0038, 0.88);
    var penRestMesh = new THREE.Mesh(buildSaddlePenRestGeometry(THREE), mats.deskWoodPlanks[4]);
    penRestMesh.castShadow = true;
    penRestMesh.receiveShadow = true;
    penRestGroup.add(penRestMesh);
    worldGroup.add(penRestGroup);

    // 学校机の下部構造：4本の木製幕板エプロン (y = -1.16 〜 -0.42) ＆ 奥行きのある木製物入れ棚板 (y = -1.38)
    var apronFBGeom = createBeveledSlabGeometry(THREE, 10.10, 0.18, 0.74, 0.02, 0.012, 3, 0.94, 0.3, false, 0.03, 0.1);
    var backApron = new THREE.Mesh(apronFBGeom, mats.deskUnderDark);
    backApron.position.set(0, -1.16, -3.15);
    backApron.castShadow = backApron.receiveShadow = true;
    worldGroup.add(backApron);

    // 手前側は物入れ開口の上桟エプロン (高さ 0.34) にして学校机の物入れ口をリアルに造形
    var frontTopApron = new THREE.Mesh(
      createBeveledSlabGeometry(THREE, 10.10, 0.18, 0.34, 0.02, 0.012, 3, 0.94, 0.25, false, 0.03, 0.5),
      mats.deskUnderDark
    );
    frontTopApron.position.set(0, -0.76, 2.85);
    frontTopApron.castShadow = frontTopApron.receiveShadow = true;
    worldGroup.add(frontTopApron);

    var sideApronGeom = createBeveledSlabGeometry(THREE, 0.18, 6.12, 0.96, 0.02, 0.012, 3, 0.92, 0.35, true, 0.04, 0.1);
    for (var sAp = -1; sAp <= 1; sAp += 2) {
      var sideApron = new THREE.Mesh(sideApronGeom, mats.deskUnderDark);
      sideApron.position.set(sAp * 4.95, -1.38, -0.15);
      sideApron.castShadow = sideApron.receiveShadow = true;
      worldGroup.add(sideApron);
    }

    var cubbyShelf = new THREE.Mesh(
      createBeveledSlabGeometry(THREE, 9.94, 5.62, 0.14, 0.03, 0.012, 3, 0.94, 0.92, false, 0.03, 0.04),
      mats.deskUnderDark
    );
    cubbyShelf.position.set(0, -1.42, -0.30);
    cubbyShelf.castShadow = cubbyShelf.receiveShadow = true;
    worldGroup.add(cubbyShelf);

    var legPts = [
      new THREE.Vector2(0.16, 0.0),
      new THREE.Vector2(0.19, 0.35),
      new THREE.Vector2(0.17, 0.55),
      new THREE.Vector2(0.24, 2.95),
      new THREE.Vector2(0.29, 3.78)
    ];
    var legGeom = new THREE.LatheGeometry(legPts, 24);
    var legCoords = [[-5.25, -3.4], [5.25, -3.4], [-5.25, 3.1], [5.25, 3.1]];
    for (var li = 0; li < legCoords.length; li++) {
      var leg = new THREE.Mesh(legGeom, mats.deskWoodPlanks[1]);
      leg.position.set(legCoords[li][0], -4.2, legCoords[li][1]);
      leg.castShadow = true;
      worldGroup.add(leg);
      var legAO = addContactAO(THREE, worldGroup, mats.contactAORound, 0.96, 0.96, -4.19, 0.78);
      legAO.position.set(legCoords[li][0], -4.19, legCoords[li][1]);
    }

    // =========================================================================
    // 6. 見開きスパイラルノート
    // =========================================================================
    var notebookGroup = new THREE.Group();
    worldGroup.add(notebookGroup);

    addContactAO(THREE, notebookGroup, mats.contactAORect, 8.18, 5.04, 0.0035, 0.92);

    var coverMesh = new THREE.Mesh(createBeveledSlabGeometry(THREE, 7.75, 4.72, 0.075, 0.14, 0.02, 5, 2.0, 1.4), mats.notebookCoverCloth);
    coverMesh.position.set(0, 0.004, 0);
    coverMesh.castShadow = coverMesh.receiveShadow = true;
    notebookGroup.add(coverMesh);

    var stackMats = [
      mats.notebookPageEdge, mats.notebookPageEdge,
      mats.notebookPaper,    mats.notebookPaper,
      mats.notebookPageEdge, mats.notebookPageEdge
    ];
    var leftStack = new THREE.Mesh(buildArchedPaperStackGeometry(THREE, false), stackMats);
    leftStack.position.set(NOTEBOOK_LAYOUT.leftCenterX, 0, 0);
    leftStack.castShadow = leftStack.receiveShadow = true;
    notebookGroup.add(leftStack);

    var rightStack = new THREE.Mesh(buildArchedPaperStackGeometry(THREE, true), stackMats);
    rightStack.position.set(NOTEBOOK_LAYOUT.rightCenterX, 0, 0);
    rightStack.castShadow = rightStack.receiveShadow = true;
    notebookGroup.add(rightStack);

    addContactAO(THREE, notebookGroup, mats.contactAORect, 0.54, 4.56, 0.146, 0.82);

    function createLayeredPageMesh(isRight, archFactor, yOffset, edgeFanX, edgeFanZ, segX, segZ, meshName) {
      var pg = new THREE.PlaneGeometry(NOTEBOOK_LAYOUT.pageWidth, NOTEBOOK_LAYOUT.pageDepth, segX, segZ);
      pg.rotateX(-Math.PI * 0.5);
      var cx = (isRight ? NOTEBOOK_LAYOUT.rightCenterX : NOTEBOOK_LAYOUT.leftCenterX) + (isRight ? edgeFanX : -edgeFanX);
      var pAttr = pg.attributes.position;
      for (var vi = 0; vi < pAttr.count; vi++) {
        var lx = pAttr.getX(vi), lz = pAttr.getZ(vi);
        var fullY = isRight ? getRightPageSurfaceY(cx + lx, lz) : getLeftPageSurfaceY(cx + lx, lz);
        pAttr.setY(vi, NOTEBOOK_LAYOUT.baseY + (fullY - NOTEBOOK_LAYOUT.baseY) * archFactor + yOffset);
      }
      pg.computeVertexNormals();
      var mesh = new THREE.Mesh(pg, mats.notebookPaper);
      mesh.position.set(cx, 0, edgeFanZ);
      mesh.receiveShadow = mesh.castShadow = true;
      if (meshName) mesh.name = meshName;
      return mesh;
    }

    notebookGroup.add(createLayeredPageMesh(false, 0.83, -0.004, 0.028,  0.007, 28, 20, ''));
    notebookGroup.add(createLayeredPageMesh(false, 0.92, -0.002, 0.015, -0.005, 28, 20, ''));
    notebookGroup.add(createLayeredPageMesh(true,  0.83, -0.004, 0.028, -0.007, 28, 20, ''));
    notebookGroup.add(createLayeredPageMesh(true,  0.92, -0.002, 0.015,  0.005, 28, 20, ''));

    var leftPageMesh = createLayeredPageMesh(false, 1.0, 0.0, 0.0, 0.0, 36, 36, 'LEFT_ARCHIVE_PAGE');
    var rightPageMesh = createLayeredPageMesh(true, 1.0, 0.0, 0.0, 0.0, 36, 36, 'RIGHT_ACTIVE_PAGE');
    notebookGroup.add(leftPageMesh);
    notebookGroup.add(rightPageMesh);

    var turns = 22, helixPts = [], helixSamples = 352, zStart = -2.035, pitch = 0.185;
    for (var hs = 0; hs <= helixSamples; hs++) {
      var uH = hs / helixSamples;
      var totalAng = uH * turns * Math.PI * 2.0 + 0.25;
      var hz = zStart + uH * turns * pitch;
      var endTuck = (hs < 5) ? (0.72 + hs * 0.056) : ((hs > helixSamples - 5) ? (0.72 + (helixSamples - hs) * 0.056) : 1.0);
      helixPts.push(new THREE.Vector3(Math.cos(totalAng) * 0.132 * endTuck, 0.172 + Math.sin(totalAng) * 0.132 * endTuck, hz));
    }
    var spiralWireMesh = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(helixPts, false), 352, 0.019, 10, false), mats.spiralSilverMetal);
    spiralWireMesh.castShadow = spiralWireMesh.receiveShadow = true;
    notebookGroup.add(spiralWireMesh);

    var holeMat = mats.blackoutGraphite.clone();
    var holeAOInst = new THREE.InstancedMesh(new THREE.CircleGeometry(0.041, 18), holeMat, turns * 2);
    var hIdx = 0;
    for (var ri = 0; ri < turns; ri++) {
      var rzL = zStart + (ri + 0.42) * pitch, rzR = zStart + (ri + 0.92) * pitch;
      var xL = -0.158, yL = getLeftPageSurfaceY(xL, rzL) + 0.003;
      var slopeL = (getLeftPageSurfaceY(xL + 0.03, rzL) - getLeftPageSurfaceY(xL - 0.03, rzL)) / 0.06;
      dummy.position.set(xL, yL, rzL);
      dummy.rotation.set(-Math.PI * 0.5, 0, Math.atan(slopeL));
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      holeAOInst.setMatrixAt(hIdx++, dummy.matrix);

      var xR = 0.158, yR = getRightPageSurfaceY(xR, rzR) + 0.003;
      var slopeR = (getRightPageSurfaceY(xR + 0.03, rzR) - getRightPageSurfaceY(xR - 0.03, rzR)) / 0.06;
      dummy.position.set(xR, yR, rzR);
      dummy.rotation.set(-Math.PI * 0.5, 0, Math.atan(slopeR));
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      holeAOInst.setMatrixAt(hIdx++, dummy.matrix);
    }
    holeAOInst.instanceMatrix.needsUpdate = true;
    notebookGroup.add(holeAOInst);

    // =========================================================================
    // 7. 机の周辺小物：ガラス筆洗コップ＋コースティクス＋濡れ絵筆 ＆ 開口布ペンケース＋7色鉛筆
    // =========================================================================
    var cupBuilt = buildGlassRinseCupWithBrushGroup(THREE, mats);
    worldGroup.add(cupBuilt.cupGroup);
    var waterMesh = cupBuilt.waterMesh;

    var pouchGroup = buildOpenGussetPouchGroup(THREE, mats);
    worldGroup.add(pouchGroup);

    // =========================================================================
    // 8. シート完了／破綻時にノート右下に立ち上がる3D「めくり角タブ」
    // =========================================================================
    var pageTabGroup = new THREE.Group();
    var tabCornerX = NOTEBOOK_LAYOUT.rightCenterX + NOTEBOOK_LAYOUT.pageWidth * 0.5 - 0.42;
    var tabCornerZ = NOTEBOOK_LAYOUT.pageDepth * 0.5 - 0.42;
    pageTabGroup.position.set(tabCornerX, getRightPageSurfaceY(tabCornerX, tabCornerZ), tabCornerZ);
    pageTabGroup.visible = false;
    notebookGroup.add(pageTabGroup);

    var curlGeom = new THREE.PlaneGeometry(0.86, 0.86, 18, 18);
    curlGeom.rotateX(-Math.PI * 0.5);
    var cPos = curlGeom.attributes.position;
    for (var qi = 0; qi < cPos.count; qi++) {
      var qx = cPos.getX(qi), qz = cPos.getZ(qi);
      var diag = Math.max(0, (qx + qz + 0.35) / 1.15);
      var lift = Math.pow(diag, 1.85) * 0.42;
      var rollBack = Math.pow(diag, 2.6) * 0.18;
      cPos.setXYZ(qi, qx - rollBack, lift, qz - rollBack);
    }
    curlGeom.computeVertexNormals();
    var pageCurlMesh = new THREE.Mesh(curlGeom, mats.notebookPaper);
    pageCurlMesh.castShadow = pageCurlMesh.receiveShadow = true;
    pageCurlMesh.name = 'PAGE_TURN_CORNER_TAB';
    pageTabGroup.add(pageCurlMesh);

    var tabWinRing = new THREE.Mesh(createHandDrawnOGeometry(THREE, 0.16, 0.5, null, 0, 0), mats.playerGraphite);
    tabWinRing.position.set(0.05, 0.20, 0.05);
    tabWinRing.rotation.set(-0.42, 0, -0.42);
    pageTabGroup.add(tabWinRing);

    var tabFailCrease = new THREE.Mesh(createBlackoutScribbleGeometry(THREE, 0.15, 1.2, null, 0, 0), mats.foeGraphite);
    tabFailCrease.position.set(0.04, 0.19, 0.04);
    tabFailCrease.rotation.set(-0.45, 0.3, -0.40);
    pageTabGroup.add(tabFailCrease);

    var tabHitMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.62, 12, 10),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.0, depthWrite: false })
    );
    tabHitMesh.position.set(0.06, 0.18, 0.06);
    tabHitMesh.name = 'PAGE_TURN_CORNER_TAB';
    pageTabGroup.add(tabHitMesh);

    // =========================================================================
    // 9. 消しカス3形状バリエーション InstancedMesh（合計最大650個, 山中心Zを +1.18 に調整して筆置きと分離）
    // =========================================================================
    var maxCrumbs = 650;
    var crumbCaps = [260, 220, 170];
    var crumbGeoms = [
      createCurledCrumbGeometry(THREE),
      createFlattenedPelletCrumbGeometry(THREE),
      createTwistedChunkCrumbGeometry(THREE)
    ];
    var crumbInsts = [];
    for (var ck = 0; ck < 3; ck++) {
      var cMatClone = mats.eraserCrumbRubber.clone();
      cMatClone.color = new THREE.Color(0xffffff);
      var cInst = new THREE.InstancedMesh(crumbGeoms[ck], cMatClone, crumbCaps[ck]);
      cInst.castShadow = cInst.receiveShadow = true;
      cInst.frustumCulled = false;

      dummy.position.set(0, -10, 0);
      dummy.scale.set(0.001, 0.001, 0.001);
      dummy.updateMatrix();
      for (var ci4 = 0; ci4 < crumbCaps[ck]; ci4++) {
        cInst.setMatrixAt(ci4, dummy.matrix);
        var hTone = ((ci4 * 73 + ck * 31) % 19) / 18.0;
        var lumC = 0.62 + hTone * 0.43;
        tmpColor.setRGB(lumC, lumC * 0.99, lumC * (0.95 + hTone * 0.05));
        cInst.setColorAt(ci4, tmpColor);
      }
      cInst.instanceMatrix.needsUpdate = cInst.instanceColor.needsUpdate = true;
      cInst.count = 0;
      worldGroup.add(cInst);
      crumbInsts.push(cInst);
    }

    var moundAOMesh = addContactAO(THREE, worldGroup, mats.contactAORound, 0.42, 0.42, 0.005, 0.0);
    moundAOMesh.position.set(4.18, 0.005, 1.18);

    // =========================================================================
    // 10. 左ページ保存グループ ＆ 主役筆記具4体 ＋ 独立同時有効化対応の密着接地AO一式
    // =========================================================================
    var survivingArchiveGroup = new THREE.Group();
    worldGroup.add(survivingArchiveGroup);

    var playerPencil = createPencilToolGroup(THREE, mats, true);
    var playerEraser = createEraserToolGroup(THREE, mats, true);
    var foePencil = createPencilToolGroup(THREE, mats, false);
    var foeEraser = createEraserToolGroup(THREE, mats, false);

    worldGroup.add(playerPencil.group);
    worldGroup.add(playerEraser.group);
    worldGroup.add(foePencil.group);
    worldGroup.add(foeEraser.group);

    var pencilPickHit = new THREE.Mesh(
      new THREE.CylinderGeometry(0.46, 0.46, 3.35, 12),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.0, depthWrite: false })
    );
    pencilPickHit.position.set(0, 1.48, 0);
    pencilPickHit.name = 'PICK_PLAYER_PENCIL';
    playerPencil.tiltGroup.add(pencilPickHit);

    var eraserPickHit = new THREE.Mesh(
      new THREE.SphereGeometry(0.76, 12, 10),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.0, depthWrite: false })
    );
    eraserPickHit.position.set(0, 0.16, 0.06);
    eraserPickHit.name = 'PICK_PLAYER_ERASER';
    playerEraser.tiltGroup.add(eraserPickHit);

    // 自分・相手それぞれ、活動中芯先AO と 鉛筆待機AO / 消しゴム待機AO を独立同時表示可能に保持
    var playerToolAO = addContactAO(THREE, worldGroup, mats.contactAORound, 0.50, 0.50, 0.16, 0.0);
    var restingToolAO = addContactAO(THREE, worldGroup, mats.contactAORect, 0.78, 1.24, 0.004, 0.88);
    var restingPencilAO = addContactAO(THREE, worldGroup, mats.contactAOCapsule, 0.38, 3.25, 0.004, 0.84);

    var foeToolAO = addContactAO(THREE, worldGroup, mats.contactAORound, 0.46, 0.46, 0.16, 0.0);
    var foeRestingToolAO = addContactAO(THREE, worldGroup, mats.contactAORect, 0.76, 1.14, 0.004, 0.86);
    var foeRestingPencilAO = addContactAO(THREE, worldGroup, mats.contactAOCapsule, 0.36, 2.92, 0.004, 0.82);

    return {
      NOTEBOOK_LAYOUT: NOTEBOOK_LAYOUT,
      PEN_REST_LAYOUT: PEN_REST_LAYOUT,
      REAR_GROOVE_LAYOUT: REAR_GROOVE_LAYOUT,
      getRightPageSurfaceY: getRightPageSurfaceY,
      getLeftPageSurfaceY: getLeftPageSurfaceY,
      getDeskOrPageSurfaceY: getDeskOrPageSurfaceY,
      getCourtyardTerrainY: getCourtyardTerrainY,
      worldGroup: worldGroup,
      deskTopMesh: deskTopGroup,
      penRestGroup: penRestGroup,
      notebookGroup: notebookGroup,
      leftPageMesh: leftPageMesh,
      rightPageMesh: rightPageMesh,
      waterMesh: waterMesh,
      glassCausticMesh: cupBuilt.glassCausticMesh,
      curtainMesh: curtainMesh,
      pageTabGroup: pageTabGroup,
      pageCurlMesh: pageCurlMesh,
      tabWinRing: tabWinRing,
      tabFailCrease: tabFailCrease,
      tabHitMesh: tabHitMesh,
      crumbInst: crumbInsts[0],
      crumbInsts: crumbInsts,
      crumbCaps: crumbCaps,
      maxCrumbs: maxCrumbs,
      moundAOMesh: moundAOMesh,
      survivingArchiveGroup: survivingArchiveGroup,
      playerPencil: playerPencil,
      playerEraser: playerEraser,
      foePencil: foePencil,
      foeEraser: foeEraser,
      pencilPickHit: pencilPickHit,
      eraserPickHit: eraserPickHit,
      playerToolAO: playerToolAO,
      restingToolAO: restingToolAO,
      restingPencilAO: restingPencilAO,
      foeToolAO: foeToolAO,
      foeRestingToolAO: foeRestingToolAO,
      foeRestingPencilAO: foeRestingPencilAO
    };
  }

  return {
    NOTEBOOK_LAYOUT: NOTEBOOK_LAYOUT,
    PEN_REST_LAYOUT: PEN_REST_LAYOUT,
    REAR_GROOVE_LAYOUT: REAR_GROOVE_LAYOUT,
    getRightPageSurfaceY: getRightPageSurfaceY,
    getLeftPageSurfaceY: getLeftPageSurfaceY,
    getDeskOrPageSurfaceY: getDeskOrPageSurfaceY,
    getCourtyardTerrainY: getCourtyardTerrainY,
    createBeveledSlabGeometry: createBeveledSlabGeometry,
    buildPaperRibbonStrokeGeometry: buildPaperRibbonStrokeGeometry,
    createHandDrawnOGeometry: createHandDrawnOGeometry,
    createHandDrawnXStrokes: createHandDrawnXStrokes,
    createBlackoutScribbleGeometry: createBlackoutScribbleGeometry,
    createTornPaperRuptureGroup: createTornPaperRuptureGroup,
    addContactAO: addContactAO,
    buildClassroomWorld: buildClassroomWorld
  };
});
