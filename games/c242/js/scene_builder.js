/**
 * scene_builder.js
 * Three.js (r128) リアルタイム3D造形・4層空間構築モジュール
 *
 * - 鉛筆：6連スカラップ波形削り境界＋下塗りプライマー層＋偏心丸み芯先、自機(封蝋冠)と相手(真鍮カシメ口金＋片減りピンクゴム)の非対称造形
 * - 消しゴム：偏摩耗ウェッジ曲面ゴム本体＋紙厚0.016・隙間0.006・半月サムノッチ付き中空厚紙スリーブ
 * - 机・ノート：5枚独立無垢板＋端ばめ框＋物理V溝、72層紙束断面＋中間ズレ頁2層＋22巻き連続ヘリカルリング、3形状消しカスInstancedMesh
 * - 机上小物：開口中空ガセット布ペンケース（7色削り色鉛筆＋目盛り刻み木製ミニ定規）、肉厚透明ガラス筆洗コップ＋青緑水面メニスカス＋立てかけ絵筆
 * - 4層空間：前景椅子背もたれ・教室袖壁/鴨居/木製引き違い窓サッシ/カーテン/素焼き鉢植え・共通地形ハイト関数による中庭(レンガ小道/縁石/4割埋設自然石18個/生垣/木柵/根張り分岐幹＆陽当たり色差葉群72個)・遠景校舎シルエット＆丘陵稜線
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

  /**
   * UV継ぎ目で分割された頂点同士も同一座標なら法線を平均化し、角丸曲面のシェーディング折れを除去する
   */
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
  // ノート見開き曲面関数 & 屋外中庭共通地形ハイト関数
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

  function getRightPageSurfaceY(worldX, worldZ) {
    var localU = (worldX - 0.10) / NOTEBOOK_LAYOUT.pageWidth;
    localU = Math.max(0, Math.min(1, localU));
    var arch = Math.sin(Math.pow(localU, 0.72) * Math.PI) * NOTEBOOK_LAYOUT.archAmp;
    var zWave = Math.cos((worldZ / NOTEBOOK_LAYOUT.pageDepth) * Math.PI) * 0.012;
    return NOTEBOOK_LAYOUT.baseY + arch + zWave;
  }

  function getLeftPageSurfaceY(worldX, worldZ) {
    var localU = (-0.10 - worldX) / NOTEBOOK_LAYOUT.pageWidth;
    localU = Math.max(0, Math.min(1, localU));
    var arch = Math.sin(Math.pow(localU, 0.72) * Math.PI) * NOTEBOOK_LAYOUT.archAmp;
    var zWave = Math.cos((worldZ / NOTEBOOK_LAYOUT.pageDepth) * Math.PI) * 0.012;
    return NOTEBOOK_LAYOUT.baseY + arch + zWave;
  }

  /**
   * 屋外中庭の共通連続地形ハイト関数（すべての石・樹木・低木・小道・縁石・柵がこのY座標を参照し浮きゼロを保証）
   */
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
    // 対辺半径 a = 0.118, 角丸曲率半径 rf = 0.014 => 対角半径 dc + rf = 0.13409
    var sector = Math.PI / 3.0;
    var halfSec = Math.PI / 6.0;
    var mod = ((theta % sector) + sector) % sector;
    var alpha = Math.abs(mod - halfSec); // 0=平面中央, pi/6=稜線角
    var a = 0.118;
    var rf = 0.014;
    var alphaTan = 0.4707054; // atan2((a - rf) * tan(30deg), a)
    if (alpha <= alphaTan) {
      return a / Math.cos(alpha);
    }
    var beta = halfSec - alpha;
    var dc = (a - rf) / 0.8660254037844386; // 0.120089
    var s = dc * Math.sin(beta);
    return dc * Math.cos(beta) + Math.sqrt(Math.max(0.0, rf * rf - s * s));
  }

  function buildScallopedPencilBodyGeometry(THREE, yTop) {
    var radSegs = 72;
    var coneRings = 16;
    var shaftRings = 24;
    var yLead = 0.138;

    // 各角度の正六角面取り半径と6連波形スカラップ高さ yScallop(theta) ≈ 0.435 + 0.054 * cos(6*theta)
    var rHexArr = new Float32Array(radSegs + 1);
    var yScalArr = new Float32Array(radSegs + 1);
    for (var i = 0; i <= radSegs; i++) {
      var th = (i / radSegs) * Math.PI * 2.0;
      var rh = evalRoundedHexRadius(th);
      rHexArr[i] = rh;
      var normArch = (rh - 0.118) / (0.13409 - 0.118);
      yScalArr[i] = 0.382 + 0.107 * normArch;
    }

    var stride = radSegs + 1;
    var coneVertCount = (coneRings + 1) * stride;
    var shaftVertCount = (shaftRings + 1) * stride;
    var totalVerts = coneVertCount + shaftVertCount;

    var pos = new Float32Array(totalVerts * 3);
    var uv = new Float32Array(totalVerts * 2);
    var indices = [];

    // Group 0: 削り杉円錐 (y = 0.138 〜 yScallop(theta))
    for (var jc = 0; jc <= coneRings; jc++) {
      var tc = jc / coneRings;
      for (var ic = 0; ic <= radSegs; ic++) {
        var thetaC = (ic / radSegs) * Math.PI * 2.0;
        var ySc = yScalArr[ic];
        var y = yLead + tc * (ySc - yLead);

        // y <= 0.382 では真円錐断面、yScallop に向けて滑らかに六角断面へ接続
        var rCone;
        if (y <= 0.382) {
          rCone = 0.044 + (0.118 - 0.044) * ((y - yLead) / (0.382 - yLead));
        } else {
          var uArch = (y - 0.382) / Math.max(0.0001, 0.489 - 0.382);
          rCone = 0.118 + (0.13409 - 0.118) * uArch;
        }
        if (rCone > rHexArr[ic]) rCone = rHexArr[ic];
        if (jc === coneRings) rCone = rHexArr[ic];

        // 鉛筆削り刃の微細な多面チャター跡 (±0.0015 * sin(18*theta)) ＋ 手削り微小偏心
        var chatter = (jc > 0 && jc < coneRings) ? (0.0015 * Math.sin(18.0 * thetaC) * Math.sin(tc * Math.PI)) : 0.0;
        var eccX = 0.0025 * Math.max(0.0, 1.0 - (y - yLead) / 0.16);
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

    // Group 1: 六角ラッカー塗装軸 (y = yScallop(theta) 〜 yTop)
    // uv.y = 0 が波形境界 yScallop(theta) に完全追従するため、境界直上に白い下塗りプライマー層が現れ、上端装飾帯は水平になる
    for (var js = 0; js <= shaftRings; js++) {
      var ts = js / shaftRings;
      // 境界付近は密に分割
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

  function buildWornGraphiteTipGeometry(THREE) {
    // 36分割 × 10段、先端曲率半径 0.009 の摩耗丸みドーム＋微小偏心 x +0.0025
    var radSegs = 36;
    var rings = 10;
    var stride = radSegs + 1;
    var pos = new Float32Array((rings + 1) * stride * 3);
    var uv = new Float32Array((rings + 1) * stride * 2);
    var indices = [];

    for (var j = 0; j <= rings; j++) {
      var t = j / rings;
      var y, r;
      if (j === 0) {
        y = 0.0;
        r = 0.0001;
      } else if (t <= 0.25) {
        var ang = (t / 0.25) * (Math.PI * 0.42);
        r = Math.sin(ang) * 0.011;
        y = (1.0 - Math.cos(ang)) * 0.009;
      } else {
        var u = (t - 0.25) / 0.75;
        y = 0.009 * (1.0 - Math.cos(Math.PI * 0.42)) + u * (0.138 - 0.0068);
        r = 0.0106 + Math.pow(u, 0.94) * (0.044 - 0.0106);
      }
      if (j === rings) {
        y = 0.138;
        r = 0.044;
      }
      var eccX = 0.0025;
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
    // 相手鉛筆用 (y = 2.28 〜 2.56): 48分割×24段、上下巻き締めビード・中央ローレット3条・周方向8箇所楕円カシメ刻印凹み
    var radSegs = 48;
    var rings = 24;
    var stride = radSegs + 1;
    var pos = new Float32Array((rings + 1) * stride * 3);
    var uv = new Float32Array((rings + 1) * stride * 2);
    var indices = [];

    for (var j = 0; j <= rings; j++) {
      var t = j / rings;
      var y = 2.28 + t * 0.28;
      // 上下ビード隆起 (t ≈ 0.14, 0.86)
      var beadLow = Math.exp(-Math.pow((t - 0.14) / 0.065, 2)) * 0.0085;
      var beadHigh = Math.exp(-Math.pow((t - 0.86) / 0.065, 2)) * 0.0085;
      // 中央ローレット細溝3条 (t = 0.42, 0.50, 0.58)
      var g1 = Math.exp(-Math.pow((t - 0.41) / 0.025, 2));
      var g2 = Math.exp(-Math.pow((t - 0.50) / 0.025, 2));
      var g3 = Math.exp(-Math.pow((t - 0.59) / 0.025, 2));
      var knurlGroove = -(g1 + g2 + g3) * 0.0045;
      // カシメ刻印が乗る軸方向バンド (t ≈ 0.26 および 0.74)
      var crimpBand = Math.exp(-Math.pow((t - 0.26) / 0.055, 2)) + Math.exp(-Math.pow((t - 0.74) / 0.055, 2));

      for (var i = 0; i <= radSegs; i++) {
        var th = (i / radSegs) * Math.PI * 2.0;
        // 周方向8箇所の楕円カシメ凹み (深さ 0.006)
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
    // 相手鉛筆尾端 (y = 2.555 〜 2.68): 片側が斜めにすり減ったピンク灰色消しゴム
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
        // 片側 (+X, -Z 方向) が大きく斜めに摩耗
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
        // 摩耗側をテクスチャ下端(黒鉛薄汚れ側 v>0.7)に対応付け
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

    // 1. 摩耗丸みを持つ黒鉛芯先 (36分割×10段)
    var tipGeom = buildWornGraphiteTipGeometry(THREE);
    var tipMesh = new THREE.Mesh(tipGeom, isPlayer ? mats.playerGraphite : mats.foeGraphite);
    tipMesh.castShadow = true;
    tiltGroup.add(tipMesh);

    // 2. 6連スカラップ波形削り境界で連続接続する削り杉円錐＋六角ラッカー軸 (72分割×40段)
    var yTop = isPlayer ? 2.62 : 2.28;
    var bodyGeom = buildScallopedPencilBodyGeometry(THREE, yTop);
    var bodyMat = isPlayer ? mats.playerPencilBody : mats.foePencilBody;
    var bodyMesh = new THREE.Mesh(bodyGeom, [mats.cedarCone, bodyMat]);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    tiltGroup.add(bodyMesh);

    if (isPlayer) {
      // 3A. 自機（全長 3.00）：日本の高級学習・事務鉛筆スタイル 封蝋ディップ塗装冠（金リング2本＋アイボリー丸ドーム）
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

      // 封蝋冠の金リング帯2本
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
      // 3B. 相手（全長 2.68）：使い込まれた真鍮カシメ口金（8箇所刻印＋ローレット3条）＋ 片減りピンク消しゴム
      var ferMesh = new THREE.Mesh(buildCrimpedBrassFerruleGeometry(THREE), mats.ferruleBrassMetal);
      ferMesh.castShadow = true;
      tiltGroup.add(ferMesh);

      var capMesh = new THREE.Mesh(buildSlantedWornTailEraserGeometry(THREE), mats.pinkCapRubber);
      capMesh.castShadow = true;
      tiltGroup.add(capMesh);
    }

    tiltGroup.rotation.z = isPlayer ? -0.44 : 0.44;
    tiltGroup.rotation.x = isPlayer ? 0.34 : -0.34;

    return {
      group: root,
      tiltGroup: tiltGroup,
      totalLength: isPlayer ? 3.00 : 2.68
    };
  }

  // ---------------------------------------------------------------------------
  // B. 主役2：消しゴム（偏摩耗ウェッジ曲面ゴム本体 24×36×14 ＋ 紙厚・隙間・半月サムノッチ付き中空スリーブ）
  // ---------------------------------------------------------------------------
  function buildWornEraserRubberGeometry(THREE, isPlayer) {
    var width = 0.56;
    var length = isPlayer ? 1.02 : 0.92;
    var thick = 0.27;
    // 分割数 24 × 14 × 36
    var geom = new THREE.BoxGeometry(width, thick, length, 24, 14, 36);
    var pos = geom.attributes.position;
    var uv = geom.attributes.uv;

    var hw = width * 0.5;
    var hh = thick * 0.5;
    var hl = length * 0.5;
    var skewTilt = isPlayer ? 0.024 : -0.030;
    // スリーブ肉厚(0.016)+クリアランス(0.006)=0.022 分だけ浮かせて底面基準をスリーブ底 y=0 に揃える
    var baseCenterY = hh + 0.022;
    var zOffset = 0.04;

    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);

      // s=0 が後端(+Z), s=1 が露出した摩耗先端(-Z)
      var s = (hl - z) / length;
      // 先端側 42% (s > 0.58) で丸く片減りするドーム摩耗変形
      var wearZone = s > 0.54 ? (s - 0.54) / 0.46 : 0.0;
      var wearCurve = wearZone * wearZone * (3.0 - 2.0 * wearZone);

      // 角の丸み半径が後端 0.04 に対し先端で 0.145 まで大きく丸まる
      var rCorner = 0.040 + 0.095 * wearCurve;
      if (rCorner > hh * 0.92) rCorner = hh * 0.92;

      var cx = Math.max(-hw + rCorner, Math.min(hw - rCorner, x));
      var cy = Math.max(-hh + rCorner, Math.min(hh - rCorner, y));
      var cz = Math.max(-hl + rCorner, Math.min(hl - rCorner, z));

      var dx = x - cx;
      var dy = y - cy;
      var dz = z - cz;
      var dLen = Math.sqrt(dx * dx + dy * dy + dz * dz);
      var rx = x, ry = y, rz = z;
      if (dLen > 1e-6) {
        var inv = rCorner / dLen;
        rx = cx + dx * inv;
        ry = cy + dy * inv;
        rz = cz + dz * inv;
      }

      // 先端中心厚みが 0.27 -> 0.15 (比率 0.555) へなだらかに薄くなるウェッジ曲面＋左右こすり癖の片減り傾斜
      var nx = rx / hw;
      var lateralWear = (nx * skewTilt) * wearZone * 1.35;
      var thickRatio = 1.0 - 0.445 * Math.pow(wearZone, 1.35);
      // 下縁から上縁へ擦り上がった自然なウェッジ中心シフト
      var centerLift = 0.026 * Math.pow(wearZone, 1.5) + lateralWear * 0.5;
      var finalY = baseCenterY + ry * thickRatio + centerLift;
      // 先端側コーナーもわずかに先細り
      var widthRatio = 1.0 - 0.08 * Math.pow(wearZone, 1.6) - Math.max(0.0, nx * (isPlayer ? 1 : -1)) * 0.045 * wearZone;
      var finalX = rx * widthRatio;
      var finalZ = rz + zOffset;

      pos.setXYZ(i, finalX, finalY, finalZ);

      // UVのvを長さ方向に対応付け（先端 s=1 -> uv.y=0 -> Canvas下端の黒鉛薄汚れ領域）
      var uCoord = (finalX / width) + 0.5;
      var vCoord = 1.0 - Math.max(0.0, Math.min(1.0, s));
      uv.setXY(i, uCoord, vCoord);
    }

    pos.needsUpdate = true;
    uv.needsUpdate = true;
    return computeSmoothNormalsByPosition(geom);
  }

  function buildHollowNotchedSleeveGeometry(THREE, sleeveLen) {
    // ゴム外周 (0.56 × 0.27) より片側 0.006 広い内寸 (0.572 × 0.282)、実際の紙厚 0.016、
    // 先端(-Z側)上面・下面中央に半月形 (幅 0.28・深さ 0.11) のU字アーチサムノッチ、底面中央に重ね継ぎ目段差 0.004
    var inHW = 0.56 * 0.5 + 0.006; // 0.286
    var inHH = 0.27 * 0.5 + 0.006; // 0.141
    var rIn = 0.046;
    var wallT = 0.016;
    var centerY = 0.022 + 0.27 * 0.5; // 0.157 (スリーブ外側底面が y ≈ 0.000)

    // 断面外周を 72 分割 (CCW: 上面中央 -> 左上角 -> 左面 -> 左下角 -> 底面 -> 右下角 -> 右面 -> 右上角 -> 上面中央)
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
      // theta=0 を +Y(上面中央), 反時計回り (+Y -> -X -> -Y -> +X)
      var ang = (ip / segP) * Math.PI * 2.0;
      var dirX = -Math.sin(ang);
      var dirY = Math.cos(ang);
      // 超楕円角丸長方形パラメータで滑らかな断面と法線を生成
      var px, py, onx, ony;
      var absX = Math.abs(dirX);
      var absY = Math.abs(dirY);
      // レイとコア矩形拡張境界の正確な角丸投影
      var tx = dirX * inHW * 1.35;
      var ty = dirY * inHH * 1.35;
      var clampX = Math.max(-coreW, Math.min(coreW, tx));
      var clampY = Math.max(-coreH, Math.min(coreH, ty));
      var ddx = tx - clampX;
      var ddy = ty - clampY;
      var dl = Math.sqrt(ddx * ddx + ddy * ddy);
      if (dl > 1e-6) {
        onx = ddx / dl;
        ony = ddy / dl;
      } else {
        onx = absX > absY ? (dirX < 0 ? -1 : 1) : 0;
        ony = absX > absY ? 0 : (dirY < 0 ? -1 : 1);
      }
      px = clampX + onx * rIn;
      py = clampY + ony * rIn;

      // 底面中央 (|px| < 0.085 && ony < -0.8) に紙の貼り合わせ重ね継ぎ目段差 (+0.004)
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
    // 外殻 + 内殻 + 前端厚みリム + 後端厚みリム
    var rimVerts = 2 * stride;
    var totalVerts = shellVerts * 2 + rimVerts * 2;
    var pos = new Float32Array(totalVerts * 3);
    var uv = new Float32Array(totalVerts * 2);
    var indices = [];

    function frontEdgeZ(ip) {
      var x = cxOut[ip];
      var ny = nyArr[ip];
      // 上面・下面の中央に半月形 (幅 0.28 -> 半幅 0.14, 奥行き深さ 0.11) のU字アーチ切り欠き
      var halfNotchW = 0.14;
      if (Math.abs(ny) > 0.65 && Math.abs(x) < halfNotchW) {
        var u = x / halfNotchW;
        var arch = Math.sqrt(Math.max(0.0, 1.0 - u * u)) * 0.11;
        return zFrontBase + arch;
      }
      return zFrontBase;
    }

    // 1. 外殻 (0 .. shellVerts-1) & 2. 内殻 (shellVerts .. 2*shellVerts-1)
    for (var jz = 0; jz <= segZ; jz++) {
      var tz = jz / segZ;
      for (var ip2 = 0; ip2 <= segP; ip2++) {
        var zF = frontEdgeZ(ip2);
        var zVal = zF + tz * (zBack - zF);
        var uVal = ip2 / segP;
        var vVal = tz;

        var vo = jz * stride + ip2;
        pos[vo * 3] = cxOut[ip2];
        pos[vo * 3 + 1] = cyOut[ip2];
        pos[vo * 3 + 2] = zVal;
        uv[vo * 2] = uVal;
        uv[vo * 2 + 1] = vVal;

        var vi = shellVerts + vo;
        pos[vi * 3] = cxIn[ip2];
        pos[vi * 3 + 1] = cyIn[ip2];
        pos[vi * 3 + 2] = zVal;
        uv[vi * 2] = uVal;
        uv[vi * 2 + 1] = vVal;
      }
    }

    for (var jz2 = 0; jz2 < segZ; jz2++) {
      for (var ip3 = 0; ip3 < segP; ip3++) {
        var ao = jz2 * stride + ip3;
        var bo = ao + 1;
        var d_o = ao + stride;
        var co = d_o + 1;
        // 外向きCCW
        indices.push(ao, bo, d_o, bo, co, d_o);

        var ai = shellVerts + ao;
        var bi = ai + 1;
        var di = ai + stride;
        var ci = di + 1;
        // 内向きCCW
        indices.push(ai, di, bi, bi, di, ci);
      }
    }

    // 3. 前端開口リム (サムノッチU字断面の紙厚壁)
    var frontRimBase = shellVerts * 2;
    for (var ip4 = 0; ip4 <= segP; ip4++) {
      var zFr = frontEdgeZ(ip4);
      var vOutF = frontRimBase + ip4;
      var vInF = frontRimBase + stride + ip4;
      pos[vOutF * 3] = cxOut[ip4]; pos[vOutF * 3 + 1] = cyOut[ip4]; pos[vOutF * 3 + 2] = zFr;
      pos[vInF * 3] = cxIn[ip4];   pos[vInF * 3 + 1] = cyIn[ip4];   pos[vInF * 3 + 2] = zFr;
      // 白い紙断面エッジ部(v=0.01)を割り当て
      uv[vOutF * 2] = ip4 / segP; uv[vOutF * 2 + 1] = 0.01;
      uv[vInF * 2] = ip4 / segP;  uv[vInF * 2 + 1] = 0.01;
    }
    for (var ip5 = 0; ip5 < segP; ip5++) {
      var fo0 = frontRimBase + ip5;
      var fo1 = fo0 + 1;
      var fi0 = fo0 + stride;
      var fi1 = fi0 + 1;
      indices.push(fo0, fi0, fo1, fo1, fi0, fi1);
    }

    // 4. 後端開口リム (+Z側紙厚壁)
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
      var bo0 = backRimBase + ip7;
      var bo1 = bo0 + 1;
      var bi0 = bo0 + stride;
      var bi1 = bi0 + 1;
      indices.push(bo0, bo1, bi0, bo1, bi1, bi0);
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
      tiltGroup: tiltGroup
    };
  }

  // ---------------------------------------------------------------------------
  // C. 消しカス3形状（①細長カール片、②ちぎれ扁平ゴム粒、③短ねじれ塊片）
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
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);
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
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);
      pos.setXYZ(i, x, y * (0.85 + 0.25 * Math.sin(x * 65.0)), z * (0.85 + 0.25 * Math.cos(x * 55.0)));
    }
    g.computeVertexNormals();
    return g;
  }

  // ---------------------------------------------------------------------------
  // 盤面筆跡・破綻クレーター生成（既存API完全互換）
  // ---------------------------------------------------------------------------
  function createHandDrawnOGeometry(THREE, radius, seedOffset, surfaceYFn, centerX, centerZ) {
    var pts = [];
    var segs = 44;
    for (var i = 0; i <= segs; i++) {
      var t = i / segs;
      var ang = t * Math.PI * 2.0 + 0.35;
      var wobble = 1.0 + 0.055 * Math.sin(ang * 3.0 + seedOffset) + 0.035 * Math.cos(ang * 5.0 - seedOffset * 1.7);
      var spiralShift = (t - 0.5) * 0.028;
      var lx = Math.cos(ang) * radius * wobble + spiralShift;
      var lz = Math.sin(ang) * radius * (2.0 - wobble) * 0.96;
      var wy = surfaceYFn ? (surfaceYFn(centerX + lx, centerZ + lz) - surfaceYFn(centerX, centerZ)) : 0;
      pts.push(new THREE.Vector3(lx, wy + 0.014, lz));
    }
    var curve = new THREE.CatmullRomCurve3(pts, false);
    return new THREE.TubeGeometry(curve, 48, 0.034, 10, false);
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
        new THREE.Vector3(x0, y0 + 0.014, z0),
        new THREE.Vector3(xm, ym + 0.018, zm),
        new THREE.Vector3(x1, y1 + 0.014, z1)
      ]);
      return new THREE.TubeGeometry(curve, 22, 0.033, 10, false);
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
      pts.push(new THREE.Vector3(x, wy + 0.018, z));
    }
    var curve = new THREE.CatmullRomCurve3(pts, false);
    return new THREE.TubeGeometry(curve, 64, 0.062, 10, false);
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
      var vx = pos.getX(i);
      var vy = pos.getY(i);
      var vz = pos.getZ(i);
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
  // 補助ジオメトリビルダー：湾曲紙束ブロック・開口ペンケース・樹木幹枝・非対称葉群・自然庭石
  // ---------------------------------------------------------------------------
  function buildArchedPaperStackGeometry(THREE, isRight) {
    // BoxGeometry(3.55, 0.072, 4.45) を変形し、上面を 75% アーチに沿わせ、4側面グループに 72層断面マテリアルを適用
    // Three.js BoxGeometry material groups: 0:+X, 1:-X, 2:+Y(top), 3:-Y(bottom), 4:+Z, 5:-Z
    var w = NOTEBOOK_LAYOUT.pageWidth;
    var d = NOTEBOOK_LAYOUT.pageDepth;
    var baseBottomY = 0.078;
    var baseTopY = NOTEBOOK_LAYOUT.baseY - 0.006;
    var cx = isRight ? NOTEBOOK_LAYOUT.rightCenterX : NOTEBOOK_LAYOUT.leftCenterX;

    var geom = new THREE.BoxGeometry(w, 1.0, d, 28, 4, 24);
    var pos = geom.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var lx = pos.getX(i);
      var ly = pos.getY(i) + 0.5; // 0..1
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

  function buildBranchedTreeTrunkGeometry(THREE) {
    // 根張り(ルートフレア)から緩やかに曲がって立ち上がり、高さ 2.0 付近で 3 本の太枝に分岐する単一マージジオメトリ
    var parts = [];

    // メイン幹（y = -0.18 〜 2.15, 根張り5条リブ変形付き）
    var trunkCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.0, -0.18, 0.0),
      new THREE.Vector3(0.05, 0.65, -0.04),
      new THREE.Vector3(-0.04, 1.45, 0.05),
      new THREE.Vector3(0.02, 2.12, -0.02)
    ]);
    var mainTube = new THREE.TubeGeometry(trunkCurve, 20, 1.0, 12, false);
    var mp = mainTube.attributes.position;
    var centers = trunkCurve.getSpacedPoints(20);
    var stride = 13;
    for (var j = 0; j <= 20; j++) {
      var t = j / 20;
      var c = centers[j];
      // 根元フレア (t < 0.30 で太く広がる)
      var flare = t < 0.32 ? Math.pow((0.32 - t) / 0.32, 1.8) * 0.25 : 0.0;
      var baseRad = 0.26 * (1.0 - t * 0.38) + flare;
      for (var i = 0; i < stride; i++) {
        var vi = j * stride + i;
        var ang = (i / 12) * Math.PI * 2.0;
        var rootFlute = t < 0.35 ? (1.0 + 0.16 * Math.cos(5.0 * ang) * (1.0 - t / 0.35)) : 1.0;
        var dx = mp.getX(vi) - c.x;
        var dy = mp.getY(vi) - c.y;
        var dz = mp.getZ(vi) - c.z;
        var scale = baseRad * rootFlute;
        mp.setXYZ(vi, c.x + dx * scale, c.y + dy * scale, c.z + dz * scale);
      }
    }
    mainTube.computeVertexNormals();
    parts.push(mainTube);

    // 3本の分岐太枝
    var branchSpecs = [
      [new THREE.Vector3(0.01, 1.92, -0.01), new THREE.Vector3(-0.52, 2.58, 0.26), new THREE.Vector3(-0.98, 3.18, 0.48), 0.155, 0.068],
      [new THREE.Vector3(0.03, 1.98, -0.02), new THREE.Vector3(0.56, 2.64, 0.22), new THREE.Vector3(1.02, 3.24, 0.38), 0.148, 0.065],
      [new THREE.Vector3(0.0, 2.02, -0.03), new THREE.Vector3(0.08, 2.72, -0.48), new THREE.Vector3(0.16, 3.38, -0.92), 0.142, 0.062]
    ];
    for (var b = 0; b < branchSpecs.length; b++) {
      var sp = branchSpecs[b];
      var bc = new THREE.CatmullRomCurve3([sp[0], sp[1], sp[2]]);
      var bt = new THREE.TubeGeometry(bc, 12, 1.0, 9, false);
      var bp = bt.attributes.position;
      var bCenters = bc.getSpacedPoints(12);
      var bStride = 10;
      for (var bj = 0; bj <= 12; bj++) {
        var btFrac = bj / 12;
        var bcPt = bCenters[bj];
        var br = sp[3] + (sp[4] - sp[3]) * btFrac;
        for (var bi = 0; bi < bStride; bi++) {
          var bvi = bj * bStride + bi;
          bp.setXYZ(
            bvi,
            bcPt.x + (bp.getX(bvi) - bcPt.x) * br,
            bcPt.y + (bp.getY(bvi) - bcPt.y) * br,
            bcPt.z + (bp.getZ(bvi) - bcPt.z) * br
          );
        }
      }
      bt.computeVertexNormals();
      parts.push(bt);
    }

    return mergeBufferGeometriesSimple(THREE, parts);
  }

  function buildOrganicFoliageClusterGeometry(THREE, seed) {
    // IcosahedronGeometry(1.25, 2) (162頂点) を複数空間周波数ノイズで非対称な葉群塊に凹凸変形
    var geom = new THREE.IcosahedronGeometry(1.25, 2);
    var pos = geom.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);
      var len = Math.max(0.001, Math.sqrt(x * x + y * y + z * z));
      var nx = x / len, ny = y / len, nz = z / len;
      var lobe1 = Math.sin(nx * 3.1 + seed) * Math.cos(nz * 2.8 - seed * 0.7) * 0.22;
      var lobe2 = Math.cos(ny * 4.3 + nx * 2.7 + seed * 1.4) * 0.14;
      var bump = (hash3(Math.round(nx * 12), Math.round(ny * 12), Math.round(nz * 12), seed * 97) - 0.5) * 0.18;
      var scale = 1.0 + lobe1 + lobe2 + bump;
      // 樹冠らしいやや扁平で下側が落ち着いたシルエット
      var yFlat = ny < 0 ? 0.74 : 0.88;
      pos.setXYZ(i, x * scale, y * scale * yFlat, z * scale);
    }
    pos.needsUpdate = true;
    return computeSmoothNormalsByPosition(geom);
  }

  function buildNaturalGardenRockGeometry(THREE, seed) {
    var geom = new THREE.IcosahedronGeometry(0.42, 2);
    var pos = geom.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);
      var facet = 0.82 + 0.34 * Math.sin(x * 4.2 + seed) * Math.cos(z * 3.7 - seed) +
                  (hash3(Math.round(x * 15), Math.round(y * 15), Math.round(z * 15), seed * 53) - 0.5) * 0.18;
      // 自然石らしい安定感のある裾広がり断面
      var baseSpread = y < 0 ? 1.14 : 0.94;
      pos.setXYZ(i, x * facet * baseSpread * 1.18, y * facet * 0.78, z * facet * baseSpread);
    }
    pos.needsUpdate = true;
    geom.computeBoundingBox();
    return computeSmoothNormalsByPosition(geom);
  }

  function buildOpenGussetPouchGroup(THREE, mats) {
    var pouchGroup = new THREE.Group();
    pouchGroup.position.set(-4.52, 0.0, 0.92);
    pouchGroup.rotation.y = 0.24;

    addContactAO(THREE, pouchGroup, mats.contactAORect, 1.48, 2.72, 0.004, 0.88);

    // 1. 中空ガセットポーチ外殻（手前 -Z 側がぱっくり大きく口を開けた中空布シェル）
    var segU = 36;
    var segV = 20;
    var stride = segU + 1;
    var halfVerts = (segV + 1) * stride;
    var pos = new Float32Array(halfVerts * 2 * 3);
    var uv = new Float32Array(halfVerts * 2 * 2);
    var outIdx = [];
    var inIdx = [];

    for (var j = 0; j <= segV; j++) {
      var tv = j / segV; // 0 = 開口端(-Z), 1 = 奥閉鎖端(+Z)
      var z = -1.08 + tv * 2.24;
      // 奥端の丸み閉じと中央ガセットの自然な膨らみ
      var endPinch = tv > 0.84 ? Math.cos(((tv - 0.84) / 0.16) * (Math.PI * 0.46)) : 1.0;
      // 開口側(-Z)は左右にぱっくり開いて中の色鉛筆と紺裏地を見せる
      var mouthFlare = tv < 0.38 ? Math.pow((0.38 - tv) / 0.38, 1.35) : 0.0;

      for (var i = 0; i <= segU; i++) {
        var tu = i / segU;
        // 下底中央(tu=0.5)を通り、左開口リップ(tu=0)から右開口リップ(tu=1)へぐるりと回る開いたU字〜O字断面
        var openGap = 0.12 + mouthFlare * 0.92; // 開口角度 (rad)
        var ang = openGap + tu * (Math.PI * 2.0 - openGap * 2.0);
        // ang=pi が底面中央
        var rx = (0.50 + mouthFlare * 0.14) * endPinch;
        var ry = (0.21 - mouthFlare * 0.03) * (0.35 + 0.65 * endPinch);

        var sx = -Math.sin(ang) * rx;
        var sy = 0.22 + Math.cos(ang) * ry;
        if (sy < 0.012) sy = 0.012;

        // 側面ガセットくびれ
        var gussetIndent = Math.abs(Math.cos(ang)) < 0.35 ? -0.028 * (1.0 - mouthFlare * 0.5) : 0.0;
        sx += (sx < 0 ? -1 : 1) * gussetIndent;

        var nx = -Math.sin(ang);
        var ny = Math.cos(ang);
        var wall = 0.022;

        var vo = j * stride + i;
        pos[vo * 3] = sx;
        pos[vo * 3 + 1] = sy;
        pos[vo * 3 + 2] = z;
        uv[vo * 2] = tu * 1.5;
        uv[vo * 2 + 1] = tv * 2.0;

        var vi = halfVerts + vo;
        pos[vi * 3] = sx - nx * wall;
        pos[vi * 3 + 1] = Math.max(0.020, sy - ny * wall);
        pos[vi * 3 + 2] = z + (tv > 0.92 ? -0.018 : 0.0);
        uv[vi * 2] = tu * 1.5;
        uv[vi * 2 + 1] = tv * 2.0;
      }
    }

    for (var j2 = 0; j2 < segV; j2++) {
      for (var i2 = 0; i2 < segU; i2++) {
        var a = j2 * stride + i2;
        var b = a + 1;
        var d = a + stride;
        var c = d + 1;
        outIdx.push(a, b, d, b, c, d);

        var ai = halfVerts + a;
        var bi = ai + 1;
        var di = ai + stride;
        var ci = di + 1;
        inIdx.push(ai, di, bi, bi, di, ci);
      }
    }

    var allIdx = outIdx.concat(inIdx);
    var pouchGeom = new THREE.BufferGeometry();
    pouchGeom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    pouchGeom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    pouchGeom.setIndex(allIdx);
    pouchGeom.clearGroups();
    pouchGeom.addGroup(0, outIdx.length, 0);
    pouchGeom.addGroup(outIdx.length, inIdx.length, 1);
    pouchGeom.computeVertexNormals();

    var pouchShell = new THREE.Mesh(pouchGeom, [mats.penPouchCloth, mats.pouchLiningCloth]);
    pouchShell.castShadow = true;
    pouchShell.receiveShadow = true;
    pouchGroup.add(pouchShell);

    // 2. 縫い目パイピング＆開口縁の金属ファスナーレール2条＋引き手タブ
    for (var side = -1; side <= 1; side += 2) {
      var railPts = [];
      var pipePts = [];
      for (var rStep = 0; rStep <= 10; rStep++) {
        var rt = rStep / 10;
        var rz = -1.08 + rt * 1.45;
        var mFlare = rt < 0.58 ? Math.pow((0.58 - rt) / 0.58, 1.35) : 0.0;
        var oAng = 0.12 + mFlare * 0.92;
        var rxR = 0.50 + mFlare * 0.14;
        var ryR = 0.21 - mFlare * 0.03;
        railPts.push(new THREE.Vector3(side * Math.sin(oAng) * rxR, 0.22 + Math.cos(oAng) * ryR, rz));
        pipePts.push(new THREE.Vector3(side * 0.49 * (rt > 0.85 ? 0.82 : 1.0), 0.14, -1.02 + rt * 2.12));
      }
      var railMesh = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(railPts), 18, 0.0095, 7, false),
        mats.spiralSilverMetal
      );
      railMesh.castShadow = true;
      pouchGroup.add(railMesh);

      var pipeMesh = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pipePts), 16, 0.015, 6, false),
        mats.notebookCoverCloth
      );
      pouchGroup.add(pipeMesh);
    }

    // ファスナー引き手スライダー＆タブ金具
    var sliderGroup = new THREE.Group();
    sliderGroup.position.set(0.0, 0.42, 0.34);
    var sliderBody = new THREE.Mesh(
      createBeveledSlabGeometry(THREE, 0.11, 0.16, 0.055, 0.025, 0.010, 3, 1, 1),
      mats.ferruleBrassMetal
    );
    sliderGroup.add(sliderBody);
    var pullTab = new THREE.Mesh(
      createBeveledSlabGeometry(THREE, 0.09, 0.24, 0.024, 0.03, 0.006, 3, 1, 1),
      mats.ferruleBrassMetal
    );
    pullTab.position.set(0.02, -0.01, 0.15);
    pullTab.rotation.set(0.38, 0.18, 0.12);
    pullTab.castShadow = true;
    sliderGroup.add(pullTab);
    pouchGroup.add(sliderGroup);

    // 3. ポーチ開口部から不規則に覗く 7色の削り済み色鉛筆（六角塗装軸＋杉円錐＋色芯）
    var cpSpecs = [
      { x: -0.31, y: 0.14, z: -0.32, yaw: -0.17, pitch:  0.04, len: 1.52 },
      { x: -0.20, y: 0.17, z: -0.48, yaw: -0.10, pitch:  0.05, len: 1.62 },
      { x: -0.09, y: 0.13, z: -0.38, yaw: -0.03, pitch:  0.03, len: 1.48 },
      { x:  0.02, y: 0.18, z: -0.54, yaw:  0.03, pitch:  0.06, len: 1.64 },
      { x:  0.12, y: 0.14, z: -0.36, yaw:  0.09, pitch:  0.03, len: 1.50 },
      { x:  0.22, y: 0.17, z: -0.44, yaw:  0.15, pitch:  0.05, len: 1.56 },
      { x: -0.13, y: 0.23, z: -0.28, yaw:  0.02, pitch:  0.07, len: 1.44 }
    ];

    var cpHexBarrelGeom = new THREE.CylinderGeometry(0.054, 0.054, 1.0, 6);
    cpHexBarrelGeom.rotateX(Math.PI * 0.5);
    var cpConeGeom = new THREE.ConeGeometry(0.053, 0.19, 18);
    cpConeGeom.rotateX(-Math.PI * 0.5);
    var cpLeadGeom = new THREE.ConeGeometry(0.022, 0.080, 14);
    cpLeadGeom.rotateX(-Math.PI * 0.5);

    for (var ci = 0; ci < 7; ci++) {
      var cs = cpSpecs[ci];
      var cMat = mats.coloredPencilMaterials[ci];
      var cpGrp = new THREE.Group();
      cpGrp.position.set(cs.x, cs.y, cs.z);
      cpGrp.rotation.set(cs.pitch, cs.yaw, ci * 0.52);

      var shaft = new THREE.Mesh(cpHexBarrelGeom, cMat);
      shaft.scale.set(1, 1, cs.len);
      shaft.position.z = -cs.len * 0.5 + 0.52;
      shaft.castShadow = true;
      cpGrp.add(shaft);

      var tipStartZ = -cs.len + 0.52;
      var cone = new THREE.Mesh(cpConeGeom, mats.cedarCone);
      cone.position.z = tipStartZ - 0.095;
      cone.castShadow = true;
      cpGrp.add(cone);

      var lead = new THREE.Mesh(cpLeadGeom, cMat);
      lead.position.z = tipStartZ - 0.205;
      lead.castShadow = true;
      cpGrp.add(lead);

      pouchGroup.add(cpGrp);
    }

    // 4. ポーチ開口内側から斜めに覗く薄型木製ミニ定規（目盛り刻み線のみ、数字・文字ゼロ、布壁と干渉なし）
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

    // 1. 肉厚の口縁ビードと厚底を持つ透明ガラス筆洗コップ (LatheGeometry 48分割)
    var cupPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.45, 0.0),
      new THREE.Vector2(0.48, 0.05),
      new THREE.Vector2(0.54, 0.48),
      new THREE.Vector2(0.585, 0.90),
      new THREE.Vector2(0.608, 0.945), // 肉厚口縁ビード外側
      new THREE.Vector2(0.580, 0.975), // 口縁頂点
      new THREE.Vector2(0.542, 0.945), // 口縁ビード内側
      new THREE.Vector2(0.502, 0.50),
      new THREE.Vector2(0.445, 0.145), // 厚底ガラス上面
      new THREE.Vector2(0.001, 0.135)
    ];
    var cupMesh = new THREE.Mesh(new THREE.LatheGeometry(cupPts, 48), mats.rinseGlassCup);
    cupMesh.castShadow = true;
    cupMesh.receiveShadow = true;
    cupMesh.renderOrder = 3;
    cupGroup.add(cupMesh);

    // 2. 内部の淡い青緑の水柱側面 ＋ 波紋水面(y=0.72) ＋ 水際メニスカスリング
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

    // 3. コップの縁に斜めに立てかけた木軸の絵筆1本（ニス塗りテーパー木軸＋銀口金＋青緑に染まった穂先）
    var brushGroup = new THREE.Group();
    // 穂先を水中に浸し、軸の中腹を口縁(x=+0.45, y=0.97, z=+0.35)に預けて安定させる
    brushGroup.position.set(-0.18, 0.24, -0.14);
    brushGroup.rotation.set(0.32, 0.68, -0.44);

    var bristlePts = [
      new THREE.Vector2(0.002, 0.0),
      new THREE.Vector2(0.022, 0.07),
      new THREE.Vector2(0.044, 0.17),
      new THREE.Vector2(0.038, 0.25)
    ];
    var bristleMesh = new THREE.Mesh(new THREE.LatheGeometry(bristlePts, 20), mats.notebookCoverCloth);
    bristleMesh.castShadow = true;
    brushGroup.add(bristleMesh);

    var bFerrulePts = [
      new THREE.Vector2(0.039, 0.25),
      new THREE.Vector2(0.045, 0.36),
      new THREE.Vector2(0.052, 0.56)
    ];
    var bFerruleMesh = new THREE.Mesh(new THREE.LatheGeometry(bFerrulePts, 24), mats.spiralSilverMetal);
    bFerruleMesh.castShadow = true;
    brushGroup.add(bFerruleMesh);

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
      waterMesh: waterMesh
    };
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
    // 0. 立体雲と西日ハローのある空ドーム（u=0.28 が左奥の窓方向 (-8.6, 6.2, -7.8) に一致するよう回転）
    // =========================================================================
    var skyGeom = new THREE.SphereGeometry(62, 40, 24);
    var skyMesh = new THREE.Mesh(skyGeom, mats.skyDome);
    skyMesh.rotation.y = Math.PI * 1.20;
    scene.add(skyMesh);

    // =========================================================================
    // 第1層：前景フレーム要素（視野外縁近くの木製教室椅子の湾曲背もたれ＆支柱フレーム）
    // =========================================================================
    var chairGroup = new THREE.Group();
    chairGroup.position.set(-4.15, -4.2, 4.18);
    chairGroup.rotation.y = 0.18;
    worldGroup.add(chairGroup);

    for (var cs = -1; cs <= 1; cs += 2) {
      var postCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(cs * 1.18, 0.0, 0.0),
        new THREE.Vector3(cs * 1.18, 2.55, 0.05),
        new THREE.Vector3(cs * 1.20, 3.85, 0.18),
        new THREE.Vector3(cs * 1.20, 4.62, 0.30)
      ]);
      var postMesh = new THREE.Mesh(new THREE.TubeGeometry(postCurve, 18, 0.105, 12, false), mats.deskWoodPlanks[1]);
      postMesh.castShadow = true;
      chairGroup.add(postMesh);
    }
    // 蒸気曲げ加工の湾曲木製背もたれ板
    var backrestGeom = createBeveledSlabGeometry(THREE, 2.68, 0.11, 0.62, 0.08, 0.025, 4, 1.2, 0.4);
    var brPos = backrestGeom.attributes.position;
    for (var bi = 0; bi < brPos.count; bi++) {
      var bx = brPos.getX(bi);
      var bz = brPos.getZ(bi);
      brPos.setZ(bi, bz + 0.14 * (bx * bx / (1.34 * 1.34)));
    }
    backrestGeom.computeVertexNormals();
    var backrestMesh = new THREE.Mesh(backrestGeom, mats.deskWoodPlanks[2]);
    backrestMesh.position.set(0, 4.02, 0.16);
    backrestMesh.rotation.x = 0.11;
    backrestMesh.castShadow = true;
    backrestMesh.receiveShadow = true;
    chairGroup.add(backrestMesh);

    // =========================================================================
    // 第2層：室内床・教室の窓まわり建築一式・引き違い木製窓サッシ・カーテン・素焼き鉢植え
    // =========================================================================
    var floorGeom = new THREE.PlaneGeometry(36, 32);
    floorGeom.rotateX(-Math.PI * 0.5);
    var floorMesh = new THREE.Mesh(floorGeom, mats.floorStone);
    floorMesh.position.set(0, -4.2, 1.2);
    floorMesh.receiveShadow = true;
    worldGroup.add(floorMesh);

    // 下部レンガ腰壁 (y = -4.2 〜 -1.32) ＋ 床巾木 ＋ 窓台下モールディング
    var lowWallMesh = new THREE.Mesh(
      createBeveledSlabGeometry(THREE, 28.0, 0.76, 2.88, 0.06, 0.035, 4, 5.5, 1.5),
      mats.brickWall
    );
    lowWallMesh.position.set(0, -4.2, -7.2);
    lowWallMesh.receiveShadow = true;
    lowWallMesh.castShadow = true;
    worldGroup.add(lowWallMesh);

    var baseboardMesh = new THREE.Mesh(
      createBeveledSlabGeometry(THREE, 28.1, 0.86, 0.28, 0.03, 0.02, 3, 6.0, 0.3),
      mats.deskWoodPlanks[1]
    );
    baseboardMesh.position.set(0, -4.2, -7.16);
    baseboardMesh.receiveShadow = true;
    worldGroup.add(baseboardMesh);

    var apronMoldMesh = new THREE.Mesh(
      createBeveledSlabGeometry(THREE, 27.6, 0.90, 0.20, 0.04, 0.03, 4, 6.0, 0.3),
      mats.deskWoodPlanks[1]
    );
    apronMoldMesh.position.set(0, -1.52, -7.16);
    apronMoldMesh.castShadow = true;
    apronMoldMesh.receiveShadow = true;
    worldGroup.add(apronMoldMesh);

    var sillMesh = new THREE.Mesh(
      createBeveledSlabGeometry(THREE, 28.0, 1.06, 0.22, 0.06, 0.035, 4, 6.0, 0.8),
      mats.deskWoodPlanks[0]
    );
    sillMesh.position.set(0, -1.32, -7.18);
    sillMesh.receiveShadow = true;
    sillMesh.castShadow = true;
    worldGroup.add(sillMesh);

    // 左右の教室袖壁・太柱 (x = ±11.5, y = -4.2〜+9.0) と手前側返り壁（カメラ回転時の虚空を完全排除）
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
        createBeveledSlabGeometry(THREE, 0.68, 1.02, 13.2, 0.05, 0.03, 4, 0.5, 4.0),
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

    // 窓上の垂れ壁・鴨居上框 (y = +5.15 〜 +9.2) と天井見切り
    var upperSpandrel = new THREE.Mesh(
      createBeveledSlabGeometry(THREE, 28.4, 0.88, 4.05, 0.05, 0.03, 3, 5.0, 1.5),
      mats.plasterWall
    );
    upperSpandrel.position.set(0, 5.20, -7.2);
    upperSpandrel.castShadow = true;
    upperSpandrel.receiveShadow = true;
    worldGroup.add(upperSpandrel);

    var kamoiHead = new THREE.Mesh(
      createBeveledSlabGeometry(THREE, 17.6, 1.02, 0.28, 0.04, 0.025, 4, 5.0, 0.5),
      mats.deskWoodPlanks[1]
    );
    kamoiHead.position.set(0, 5.02, -7.18);
    kamoiHead.castShadow = true;
    worldGroup.add(kamoiHead);

    // 中央の窓間柱と木製引き違い学校窓サッシ（2スパン×前後引き違い段差0.08＋中桟 y=+1.65＋真鍮クレセント錠＋反射ガラス）
    var centerMullionPost = new THREE.Mesh(
      createBeveledSlabGeometry(THREE, 0.36, 0.52, 6.22, 0.03, 0.02, 4, 0.4, 3.0),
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
      var stileW = 0.14;
      var railH = 0.16;
      var depthT = 0.075;
      var woodMat = mats.deskWoodPlanks[1];

      var btmRail = new THREE.Mesh(createBeveledSlabGeometry(THREE, sashW, depthT, railH, 0.015, 0.010, 3, 2, 0.3), woodMat);
      btmRail.castShadow = true;
      sg.add(btmRail);

      var topRail = new THREE.Mesh(createBeveledSlabGeometry(THREE, sashW, depthT, railH, 0.015, 0.010, 3, 2, 0.3), woodMat);
      topRail.position.y = sashH - railH;
      topRail.castShadow = true;
      sg.add(topRail);

      // 中桟 (ワールド y = +1.65 => ローカル y = 2.73)
      var midBar = new THREE.Mesh(createBeveledSlabGeometry(THREE, sashW - stileW, depthT * 0.9, 0.11, 0.012, 0.008, 3, 2, 0.2), woodMat);
      midBar.position.y = 2.68;
      midBar.castShadow = true;
      sg.add(midBar);

      for (var st = -1; st <= 1; st += 2) {
        var stile = new THREE.Mesh(createBeveledSlabGeometry(THREE, stileW, depthT, sashH, 0.015, 0.010, 3, 0.3, 3), woodMat);
        stile.position.x = st * (sashW * 0.5 - stileW * 0.5);
        stile.castShadow = true;
        sg.add(stile);
      }

      // 反射窓ガラス上下2枚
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

    // 左ベイ (-8.1 .. -0.18) ＆ 右ベイ (+0.18 .. +8.1) の各2枚引き違い障子（前後段差 0.08）
    var bayCenters = [-4.14, 4.14];
    for (var bi2 = 0; bi2 < 2; bi2++) {
      var bcX = bayCenters[bi2];
      // 左外サッシ(-7.22)と右内サッシ(-7.14)、左ベイの片側を少し開けて放課後の風を通す
      worldGroup.add(buildSlidingWindowSash(4.06, 6.12, bcX - 1.94, -7.22, bi2 === 0));
      worldGroup.add(buildSlidingWindowSash(4.06, 6.12, bcX + 1.94, -7.14, false));

      // 召し合わせ縦框の真鍮クレセント錠金具
      var lockGrp = new THREE.Group();
      lockGrp.position.set(bcX + (bi2 === 0 ? 0.26 : 0.0), 1.72, -7.08);
      var lockBase = new THREE.Mesh(createBeveledSlabGeometry(THREE, 0.06, 0.05, 0.18, 0.015, 0.008, 3, 1, 1), mats.ferruleBrassMetal);
      lockGrp.add(lockBase);
      var lockHandle = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.014, 8, 16, Math.PI * 1.15), mats.ferruleBrassMetal);
      lockHandle.position.set(0.02, 0.09, 0.03);
      lockHandle.rotation.z = -0.5;
      lockGrp.add(lockHandle);
      worldGroup.add(lockGrp);
    }

    // 窓脇の生成り色ドレープカーテン (x = -7.72, z = -6.82) ＋ カーテンレール
    var curtainRod = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 17.4, 14), mats.ferruleBrassMetal);
    curtainRod.rotation.z = Math.PI * 0.5;
    curtainRod.position.set(0, 5.08, -6.78);
    worldGroup.add(curtainRod);

    var curtainGeom = new THREE.PlaneGeometry(2.35, 6.38, 28, 18);
    var curPos = curtainGeom.attributes.position;
    for (var ci3 = 0; ci3 < curPos.count; ci3++) {
      var cx3 = curPos.getX(ci3);
      var cy3 = curPos.getY(ci3);
      var uCur = (cx3 / 2.35) + 0.5;
      var vDrop = 0.5 - (cy3 / 6.38); // 0=上端フック, 1=裾
      // 上端で摘ままれたピンチプリーツから裾へ広がる自然なドレープ襞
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

    // 窓台の小さな素焼き植木鉢と丸葉の観葉植物 (x = -3.88, y = -1.10, z = -7.02)
    var potGroup = new THREE.Group();
    potGroup.position.set(-3.88, -1.10, -7.02);
    worldGroup.add(potGroup);
    addContactAO(THREE, potGroup, mats.contactAORound, 0.78, 0.78, 0.004, 0.85);

    var saucerPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.28, 0.0),
      new THREE.Vector2(0.32, 0.065),
      new THREE.Vector2(0.29, 0.072),
      new THREE.Vector2(0.25, 0.024),
      new THREE.Vector2(0.001, 0.024)
    ];
    var saucerMesh = new THREE.Mesh(new THREE.LatheGeometry(saucerPts, 28), mats.ceramicPot);
    saucerMesh.castShadow = true;
    potGroup.add(saucerMesh);

    var potPts = [
      new THREE.Vector2(0.001, 0.024),
      new THREE.Vector2(0.21, 0.024),
      new THREE.Vector2(0.29, 0.44),
      new THREE.Vector2(0.32, 0.45),
      new THREE.Vector2(0.325, 0.52),
      new THREE.Vector2(0.275, 0.52),
      new THREE.Vector2(0.265, 0.43),
      new THREE.Vector2(0.001, 0.43)
    ];
    var potMesh = new THREE.Mesh(new THREE.LatheGeometry(potPts, 32), mats.ceramicPot);
    potMesh.castShadow = true;
    potMesh.receiveShadow = true;
    potGroup.add(potMesh);

    // 有機的に湾曲した丸葉9枚＋茎
    var leafGeom = new THREE.CircleGeometry(0.145, 16);
    leafGeom.rotateX(-Math.PI * 0.5);
    var lfPos = leafGeom.attributes.position;
    for (var lfi = 0; lfi < lfPos.count; lfi++) {
      var lx2 = lfPos.getX(lfi);
      var lz2 = lfPos.getZ(lfi);
      var lr2 = lx2 * lx2 + lz2 * lz2;
      lfPos.setXYZ(lfi, lx2 * 0.92, -lr2 * 1.35 + lz2 * 0.08, lz2 * 1.12);
    }
    leafGeom.computeVertexNormals();

    for (var li2 = 0; li2 < 9; li2++) {
      var lAng = li2 * 2.39996 + 0.4;
      var lRad = 0.08 + (li2 % 3) * 0.095;
      var lH = 0.56 + (li2 % 4) * 0.085;
      var tipX = Math.cos(lAng) * (lRad + 0.12);
      var tipZ = Math.sin(lAng) * (lRad + 0.12);
      var stemCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(Math.cos(lAng) * 0.03, 0.42, Math.sin(lAng) * 0.03),
        new THREE.Vector3(tipX * 0.55, lH + 0.04, tipZ * 0.55),
        new THREE.Vector3(tipX, lH, tipZ)
      ]);
      var stemMesh = new THREE.Mesh(new THREE.TubeGeometry(stemCurve, 8, 0.011, 6, false), mats.foliageLeaf);
      potGroup.add(stemMesh);

      var leafMesh = new THREE.Mesh(leafGeom, mats.foliageLeaf);
      leafMesh.position.set(tipX, lH, tipZ);
      leafMesh.rotation.set(Math.sin(lAng) * 0.35, -lAng, -Math.cos(lAng) * 0.35);
      var lSc = 0.78 + (li2 % 3) * 0.20;
      leafMesh.scale.set(lSc, lSc, lSc);
      leafMesh.castShadow = true;
      potGroup.add(leafMesh);
    }

    // =========================================================================
    // 第3層：屋外中景・校庭中庭（共通ハイト関数 getCourtyardTerrainY で浮き石ゼロ＋分岐樹木12本）
    // =========================================================================
    var yardGeom = new THREE.PlaneGeometry(68, 40, 48, 32);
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

    // 1. 中庭を緩やかに弧を描いて横切るレンガ敷き遊歩道リボンメッシュ (z ≈ -11.7 〜 -14.0, 幅 2.4)
    var pathSegX = 56;
    var pathSegZ = 4;
    var pathVerts = (pathSegX + 1) * (pathSegZ + 1);
    var pathPos = new Float32Array(pathVerts * 3);
    var pathUv = new Float32Array(pathVerts * 2);
    var pathIdx = [];
    for (var pxI = 0; pxI <= pathSegX; pxI++) {
      var pwx = -26.0 + (pxI / pathSegX) * 52.0;
      var pCenterZ = getCourtyardPathZ(pwx);
      for (var pzI = 0; pzI <= pathSegZ; pzI++) {
        var tvP = (pzI / pathSegZ) - 0.5;
        var pwz = pCenterZ + tvP * 2.42;
        var camber = (0.25 - tvP * tvP) * 0.10 + 0.018;
        var pvi = pxI * (pathSegZ + 1) + pzI;
        pathPos[pvi * 3] = pwx;
        pathPos[pvi * 3 + 1] = getCourtyardTerrainY(pwx, pwz) + camber;
        pathPos[pvi * 3 + 2] = pwz;
        pathUv[pvi * 2] = (pxI / pathSegX) * 3.2;
        pathUv[pvi * 2 + 1] = pzI / pathSegZ;
      }
    }
    for (var pxI2 = 0; pxI2 < pathSegX; pxI2++) {
      for (var pzI2 = 0; pzI2 < pathSegZ; pzI2++) {
        var pa = pxI2 * (pathSegZ + 1) + pzI2;
        var pb = pa + 1;
        var pd = pa + (pathSegZ + 1);
        var pc = pd + 1;
        pathIdx.push(pa, pb, pd, pb, pc, pd);
      }
    }
    var walkwayGeom = new THREE.BufferGeometry();
    walkwayGeom.setAttribute('position', new THREE.BufferAttribute(pathPos, 3));
    walkwayGeom.setAttribute('uv', new THREE.BufferAttribute(pathUv, 2));
    walkwayGeom.setIndex(pathIdx);
    walkwayGeom.computeVertexNormals();
    var walkwayMesh = new THREE.Mesh(walkwayGeom, mats.walkwayBrick);
    walkwayMesh.receiveShadow = true;
    worldGroup.add(walkwayMesh);

    // 両脇の石造り縁石列 (32個: 手前16 + 奥16, 地形ハイトに完全接地)
    var curbGeom = createBeveledSlabGeometry(THREE, 1.38, 0.24, 0.26, 0.04, 0.025, 3, 1.0, 0.5);
    var curbMat = mats.gardenRock.clone();
    curbMat.color = new THREE.Color(0xffffff);
    var curbInst = new THREE.InstancedMesh(curbGeom, curbMat, 32);
    curbInst.castShadow = true;
    curbInst.receiveShadow = true;
    for (var kb = 0; kb < 32; kb++) {
      var sideK = kb < 16 ? -1 : 1;
      var slotK = kb % 16;
      var kx = -18.0 + slotK * 2.4;
      var kzCenter = getCourtyardPathZ(kx);
      var slopeYaw = -Math.atan(1.15 * 0.115 * Math.cos(kx * 0.115 + 0.52));
      var kz = kzCenter + sideK * 1.28;
      var ky = getCourtyardTerrainY(kx, kz) - 0.12;
      dummy.position.set(kx, ky, kz);
      dummy.rotation.set(0, slopeYaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      curbInst.setMatrixAt(kb, dummy.matrix);
      var cTone = 0.88 + ((kb * 17) % 7) * 0.035;
      tmpColor.setRGB(cTone, cTone * 0.99, cTone * 0.96);
      curbInst.setColorAt(kb, tmpColor);
    }
    curbInst.instanceMatrix.needsUpdate = true;
    curbInst.instanceColor.needsUpdate = true;
    worldGroup.add(curbInst);

    // 2. 地面に約4割しっかり埋設された自然庭石 (18個 = 形状2種×9個, 浮き100%根絶＋足元接地AO)
    var rockGeomA = buildNaturalGardenRockGeometry(THREE, 11);
    var rockGeomB = buildNaturalGardenRockGeometry(THREE, 37);
    var rockMinYA = rockGeomA.boundingBox.min.y;
    var rockMinYB = rockGeomB.boundingBox.min.y;
    var rockHeightA = rockGeomA.boundingBox.max.y - rockMinYA;
    var rockHeightB = rockGeomB.boundingBox.max.y - rockMinYB;
    var rockMatA = mats.gardenRock.clone(); rockMatA.color = new THREE.Color(0xffffff);
    var rockMatB = mats.gardenRock.clone(); rockMatB.color = new THREE.Color(0xffffff);
    var rockInstA = new THREE.InstancedMesh(rockGeomA, rockMatA, 9);
    var rockInstB = new THREE.InstancedMesh(rockGeomB, rockMatB, 9);
    rockInstA.castShadow = true; rockInstA.receiveShadow = true;
    rockInstB.castShadow = true; rockInstB.receiveShadow = true;

    // 小道脇や木の根元に2〜3個寄せの自然なクラスター配置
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
      // 石底面(embedY + minLocalY) が getCourtyardTerrainY - rockHeight * 0.38 になるよう約4割を土中に埋設（上部約6割が地表に露出）
      var embedY = (terrY - rockHeight * 0.38) - minLocalY;

      dummy.position.set(rx2, embedY, rz2);
      dummy.rotation.set((ri2 % 3) * 0.12, ri2 * 1.37, ((ri2 + 1) % 3) * 0.10);
      dummy.scale.set(rSc, rSc * 0.85, rSc * (0.92 + (ri2 % 3) * 0.12));
      dummy.updateMatrix();
      instR.setMatrixAt(localIdx, dummy.matrix);

      var rLum = 0.84 + ((ri2 * 23) % 9) * 0.032;
      tmpColor.setRGB(rLum, rLum * 0.99, rLum * 0.96);
      instR.setColorAt(localIdx, tmpColor);

      var rockAO = addContactAO(THREE, worldGroup, mats.contactAORound, 1.25 * rSc, 1.15 * rSc, terrY + 0.018, 0.68);
      rockAO.position.set(rx2, terrY + 0.018, rz2);
    }
    rockInstA.instanceMatrix.needsUpdate = true; rockInstA.instanceColor.needsUpdate = true;
    rockInstB.instanceMatrix.needsUpdate = true; rockInstB.instanceColor.needsUpdate = true;
    worldGroup.add(rockInstA);
    worldGroup.add(rockInstB);

    // 3. 窓下の刈り込み生垣・低木群 (14株, z ≈ -9.4) ＆ 木製フェンス柵 (支柱16本＋横貫板2段, z ≈ -22.5)
    var shrubGeom = buildOrganicFoliageClusterGeometry(THREE, 71);
    var hedgeMat = mats.foliageLeafInstBase.clone();
    hedgeMat.color = new THREE.Color(0xffffff);
    var hedgeInst = new THREE.InstancedMesh(shrubGeom, hedgeMat, 14);
    hedgeInst.castShadow = true;
    hedgeInst.receiveShadow = true;
    for (var hi = 0; hi < 14; hi++) {
      var hx = -13.5 + hi * 2.08 + Math.sin(hi * 2.3) * 0.25;
      var hz = -9.35 + Math.cos(hi * 1.7) * 0.22;
      var hy = getCourtyardTerrainY(hx, hz) + 0.34;
      dummy.position.set(hx, hy, hz);
      dummy.rotation.set(0, hi * 0.95, 0);
      dummy.scale.set(0.92 + (hi % 3) * 0.14, 0.56 + (hi % 2) * 0.10, 0.72);
      dummy.updateMatrix();
      hedgeInst.setMatrixAt(hi, dummy.matrix);
      var hLit = 0.58 + (hi % 4) * 0.08;
      tmpColor.setRGB(hLit * 0.92, hLit * 1.06, hLit * 0.68);
      hedgeInst.setColorAt(hi, tmpColor);
    }
    hedgeInst.instanceMatrix.needsUpdate = true;
    hedgeInst.instanceColor.needsUpdate = true;
    worldGroup.add(hedgeInst);

    var fencePostGeom = createBeveledSlabGeometry(THREE, 0.16, 0.16, 1.42, 0.03, 0.015, 3, 0.4, 1.5);
    var fenceMat = mats.deskWoodPlanks[1].clone();
    var fencePostInst = new THREE.InstancedMesh(fencePostGeom, fenceMat, 16);
    fencePostInst.castShadow = true;
    for (var fp = 0; fp < 16; fp++) {
      var fx = -21.0 + fp * 2.8;
      var fz = -22.5;
      var fy = getCourtyardTerrainY(fx, fz) - 0.12;
      dummy.position.set(fx, fy, fz);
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
        var rfx = -21.5 + (rf / 16) * 43.0;
        var rfz = -22.42;
        railPtsF.push(new THREE.Vector3(rfx, getCourtyardTerrainY(rfx, rfz) + 0.52 + railLv * 0.52, rfz));
      }
      var fRailMesh = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(railPtsF), 32, 0.055, 6, false),
        mats.deskWoodPlanks[1]
      );
      fRailMesh.castShadow = true;
      worldGroup.add(fRailMesh);
    }

    // 4. 根張り・枝分かれ幹と有機的凹凸葉群クラスターによる樹木 (12本 × 葉群6個 = 72インスタンス, 陽当たり色差付き)
    var branchedTrunkGeom = buildBranchedTreeTrunkGeometry(THREE);
    var trunkMat = mats.treeBark.clone();
    trunkMat.color = new THREE.Color(0xffffff);
    var trunkInst = new THREE.InstancedMesh(branchedTrunkGeom, trunkMat, 12);
    trunkInst.castShadow = true;
    trunkInst.receiveShadow = true;

    var crownGeomA = buildOrganicFoliageClusterGeometry(THREE, 19);
    var crownGeomB = buildOrganicFoliageClusterGeometry(THREE, 53);
    var crownMatA = mats.foliageLeafInstBase.clone(); crownMatA.color = new THREE.Color(0xffffff);
    var crownMatB = mats.foliageLeafInstBase.clone(); crownMatB.color = new THREE.Color(0xffffff);
    var crownInstA = new THREE.InstancedMesh(crownGeomA, crownMatA, 36);
    var crownInstB = new THREE.InstancedMesh(crownGeomB, crownMatB, 36);
    crownInstA.castShadow = true; crownInstA.receiveShadow = true;
    crownInstB.castShadow = true; crownInstB.receiveShadow = true;

    // 不等間隔・奥行き3層 (z = -10.8 〜 -25.0) の自然な木立レイアウト（遊歩道を塞がない配置）
    var treeCoords = [
      [-14.6, -11.2, 1.16, 0.4], [-7.4, -10.9, 1.05, 1.7], [6.2, -10.8, 1.12, 2.6], [13.8, -11.4, 1.20, 0.9],
      [-18.2, -17.2, 1.28, 2.1], [-10.6, -16.8, 1.18, 0.8], [-2.8, -17.6, 1.24, 3.5], [4.4, -16.6, 1.08, 1.3], [11.4, -17.8, 1.22, 2.9],
      [-13.2, -24.4, 1.34, 1.1], [-4.8, -24.8, 1.30, 2.4], [7.8, -24.6, 1.36, 0.6]
    ];
    // 3本の分岐枝先と樹冠上下に対応する6個のローカルクラスターオフセット
    var clusterOffsets = [
      [-0.98, 3.32,  0.48, 1.06, 0.86, 1.02], // 左前上枝先（西日直撃）
      [ 1.02, 3.36,  0.38, 1.02, 0.84, 0.98], // 右前枝先
      [ 0.16, 3.52, -0.92, 1.08, 0.88, 1.04], // 奥上枝先
      [-0.24, 4.02, -0.10, 1.12, 0.90, 1.08], // 樹冠頂部（西日ハイライト）
      [-0.68, 2.74, -0.45, 0.90, 0.74, 0.88], // 左奥中段葉群
      [ 0.62, 2.66, -0.35, 0.92, 0.72, 0.90]  // 右下陰葉群（深い森緑）
    ];

    var cIdxA = 0, cIdxB = 0;
    for (var ti = 0; ti < 12; ti++) {
      var tc = treeCoords[ti];
      var tx = tc[0], tz = tc[1], tSc = tc[2], tYaw = tc[3];
      var ty = getCourtyardTerrainY(tx, tz) - 0.05;

      dummy.position.set(tx, ty, tz);
      dummy.rotation.set((ti % 3 - 1) * 0.03, tYaw, ((ti + 1) % 3 - 1) * 0.03);
      dummy.scale.set(tSc, tSc, tSc);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(ti, dummy.matrix);
      var bTone = 0.88 + (ti % 4) * 0.06;
      tmpColor.setRGB(bTone, bTone * 0.98, bTone * 0.95);
      trunkInst.setColorAt(ti, tmpColor);

      var treeAO = addContactAO(THREE, worldGroup, mats.contactAORound, 2.35 * tSc, 2.35 * tSc, ty + 0.07, 0.76);
      treeAO.position.set(tx, ty + 0.07, tz);

      var cosY = Math.cos(tYaw);
      var sinY = Math.sin(tYaw);

      for (var cl = 0; cl < 6; cl++) {
        var co = clusterOffsets[cl];
        var wxOff = (co[0] * cosY + co[2] * sinY) * tSc;
        var wzOff = (-co[0] * sinY + co[2] * cosY) * tSc;
        var wyOff = co[1] * tSc;

        dummy.position.set(tx + wxOff, ty + wyOff, tz + wzOff);
        dummy.rotation.set(cl * 0.45, tYaw + cl * 1.05, cl * 0.28);
        dummy.scale.set(tSc * co[3], tSc * co[4], tSc * co[5]);
        dummy.updateMatrix();

        // 太陽方向 (-8.6, 6.2, -7.8) に対する葉群の露出度から #86B446(若草ハイライト)〜#2B5224(深森影) の色相明暗差を付与
        var sunDot = (-wxOff * 0.58 + (wyOff - 2.9 * tSc) * 0.65 - wzOff * 0.35) / Math.max(0.5, tSc);
        var sunExposure = Math.max(0.0, Math.min(1.0, 0.48 + sunDot * 0.42));
        // foliageLeafInstBase の平均明度と乗算して実効 #2B5224 〜 #86B446 になるよう補間
        var rLeaf = 0.36 + 0.72 * sunExposure;
        var gLeaf = 0.44 + 0.62 * sunExposure;
        var bLeaf = 0.32 + 0.30 * sunExposure;
        tmpColor.setRGB(rLeaf, gLeaf, bLeaf);

        if (((ti + cl) & 1) === 0) {
          crownInstA.setMatrixAt(cIdxA, dummy.matrix);
          crownInstA.setColorAt(cIdxA, tmpColor);
          cIdxA++;
        } else {
          crownInstB.setMatrixAt(cIdxB, dummy.matrix);
          crownInstB.setColorAt(cIdxB, tmpColor);
          cIdxB++;
        }
      }
    }
    trunkInst.instanceMatrix.needsUpdate = true; trunkInst.instanceColor.needsUpdate = true;
    crownInstA.instanceMatrix.needsUpdate = true; crownInstA.instanceColor.needsUpdate = true;
    crownInstB.instanceMatrix.needsUpdate = true; crownInstB.instanceColor.needsUpdate = true;
    worldGroup.add(trunkInst);
    worldGroup.add(crownInstA);
    worldGroup.add(crownInstB);

    // =========================================================================
    // 第4層：屋外遠景シルエット (z = -33.0 別棟校舎・切妻屋根＆時計塔シルエット / z = -46.0 丘陵リッジ)
    // =========================================================================
    var annexGroup = new THREE.Group();
    annexGroup.position.set(0, -3.2, -33.5);
    worldGroup.add(annexGroup);

    function addGabledBuilding(bx, bz, bw, bd, bh, roofH, hasTower) {
      var bg = new THREE.Group();
      bg.position.set(bx, 0, bz);
      var wall = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), mats.distantBuildingWall);
      wall.position.y = bh * 0.5;
      bg.add(wall);

      // 切妻三角屋根プリズム
      var rShape = new THREE.Shape();
      rShape.moveTo(-bd * 0.58, 0);
      rShape.lineTo(bd * 0.58, 0);
      rShape.lineTo(0, roofH);
      rShape.closePath();
      var rGeom = new THREE.ExtrudeGeometry(rShape, { depth: bw + 0.5, bevelEnabled: false });
      rGeom.rotateY(Math.PI * 0.5);
      rGeom.translate(-(bw + 0.5) * 0.5, bh, 0);
      var roof = new THREE.Mesh(rGeom, mats.distantBuildingRoof);
      bg.add(roof);

      if (hasTower) {
        // 文字・数字ゼロの時計塔建築シルエット（丸い凹み陰影のみ）
        var tw = new THREE.Mesh(new THREE.BoxGeometry(1.75, 2.8, 1.75), mats.distantBuildingWall);
        tw.position.set(0.6, bh + 1.1, 0);
        bg.add(tw);
        var spire = new THREE.Mesh(new THREE.ConeGeometry(1.38, 1.75, 4), mats.distantBuildingRoof);
        spire.rotation.y = Math.PI * 0.25;
        spire.position.set(0.6, bh + 3.35, 0);
        bg.add(spire);
      }
      annexGroup.add(bg);
    }

    // 建物同士の間隔を開けて控えめな高さに抑え、背後の遠景雑木林・丘陵稜線が窓から重なって見えるように配置
    addGabledBuilding(-19.5, -1.5, 6.8, 4.2, 3.2, 1.6, false);
    addGabledBuilding(-8.2, -2.2, 5.6, 4.0, 2.9, 1.5, false);
    addGabledBuilding(6.8, -0.8, 6.4, 4.4, 3.4, 1.8, true);
    addGabledBuilding(20.5, -2.4, 6.2, 4.0, 3.0, 1.5, false);

    // 地平線に沿って連なる遠景の雑木林・丘陵リッジメッシュ (z = -46.0, 幅 108, 高さ 4.5〜9.2)
    var hillGeom = new THREE.PlaneGeometry(108, 16, 64, 8);
    hillGeom.rotateX(-Math.PI * 0.5);
    var hPos = hillGeom.attributes.position;
    for (var hi2 = 0; hi2 < hPos.count; hi2++) {
      var hx2 = hPos.getX(hi2);
      var hz2 = hPos.getZ(hi2); // -8..+8
      var crest = 1.0 - Math.min(1.0, Math.abs(hz2 + 1.2) / 7.5);
      crest = Math.pow(Math.max(0.0, crest), 1.35);
      var ridgeProfile = 6.2 + 2.15 * Math.sin(hx2 * 0.068 + 0.7) +
                         1.10 * Math.cos(hx2 * 0.145 - 0.4) +
                         0.55 * Math.sin(hx2 * 0.31 + 1.2);
      hPos.setXYZ(hi2, hx2, -3.5 + ridgeProfile * crest, -46.0 + hz2);
    }
    hillGeom.computeVertexNormals();
    var hillMesh = new THREE.Mesh(hillGeom, mats.distantHillRidge);
    worldGroup.add(hillMesh);

    // =========================================================================
    // 5. 木製机の天板（5枚の独立無垢板＋端ばめ框2本＋物理V溝＋旋盤脚4本）
    // =========================================================================
    var deskTopGroup = new THREE.Group();
    deskTopGroup.position.set(0, 0, -0.15);
    deskTopGroup.name = 'DESK_SURFACE';
    worldGroup.add(deskTopGroup);

    // 板間V溝の下から光漏れを防ぎ暗い目地影を作る下地実矧ぎ芯材
    var splineCore = new THREE.Mesh(
      new THREE.BoxGeometry(11.9, 0.36, 8.02),
      mats.deskGrooveDark
    );
    splineCore.position.set(0, -0.205, 0);
    deskTopGroup.add(splineCore);

    var plankDepths = [1.68, 1.56, 1.72, 1.60, 1.64]; // 合計 8.20
    var plankMatIdx = [0, 1, 2, 0, 1];
    var plankYJitter = [-0.0014, 0.0016, -0.0006, 0.0018, -0.0012];
    var plankUvOff = [[0.0, 0.0], [0.37, 0.42], [0.18, 0.63], [0.54, 0.21], [0.73, 0.51]];
    var curPlankZ = -4.10;

    for (var pk = 0; pk < 5; pk++) {
      var pDepth = plankDepths[pk];
      var zMid = curPlankZ + pDepth * 0.5;
      curPlankZ += pDepth;
      // 各板に bevelSize: 0.014, bevelSegments: 4 の面取り＋0.005の目地隙間で幅0.024・深さ0.018の物理V溝を形成
      var isFrontPlank = (pk === 4);
      var pGeom = createBeveledSlabGeometry(
        THREE,
        11.434,
        pDepth - 0.005,
        0.42,
        isFrontPlank ? 0.06 : 0.022,
        0.014,
        4,
        1.15,
        0.24,
        false,
        plankUvOff[pk][0],
        plankUvOff[pk][1]
      );
      if (pk & 1) {
        // 交互にUVを反転して年輪アーチの向きを変える
        var pUv = pGeom.attributes.uv;
        for (var uvi = 0; uvi < pUv.count; uvi++) {
          pUv.setX(uvi, 1.0 - pUv.getX(uvi));
        }
        pUv.needsUpdate = true;
      }
      var pMesh = new THREE.Mesh(pGeom, mats.deskWoodPlanks[plankMatIdx[pk]]);
      pMesh.position.set(0, -0.42 + plankYJitter[pk], zMid);
      pMesh.castShadow = true;
      pMesh.receiveShadow = true;
      pMesh.name = 'DESK_SURFACE';
      deskTopGroup.add(pMesh);
    }

    // 左右両端の端ばめ框（ブレッドボードエンド 2本, 木目方向90度回転）
    for (var eb = -1; eb <= 1; eb += 2) {
      var breadGeom = createBeveledSlabGeometry(
        THREE, 0.478, 8.20, 0.42, 0.10, 0.015, 4, 1.15, 0.18, true, eb > 0 ? 0.28 : 0.0, 0.15
      );
      var breadMesh = new THREE.Mesh(breadGeom, mats.deskWoodPlanks[eb < 0 ? 1 : 2]);
      breadMesh.position.set(eb * 5.96, -0.42, 0);
      breadMesh.castShadow = true;
      breadMesh.receiveShadow = true;
      breadMesh.name = 'DESK_SURFACE';
      deskTopGroup.add(breadMesh);
    }

    // 旋盤脚4本 ＋ 幕板フレーム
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
    // 6. 見開きスパイラルノート（2段減衰接触AO＋72層紙束断面＋中間ズレ頁左右各2枚＋22巻き連続ヘリカルリング）
    // =========================================================================
    var notebookGroup = new THREE.Group();
    worldGroup.add(notebookGroup);

    // 表紙寸法 (7.75 × 4.72) のすぐ外縁に濃い接地暗線が乗るサイズ (8.18 × 5.04, innerRatio=0.82)
    addContactAO(THREE, notebookGroup, mats.contactAORect, 8.18, 5.04, 0.0035, 0.92);

    var coverGeom = createBeveledSlabGeometry(THREE, 7.75, 4.72, 0.075, 0.14, 0.02, 5, 2.0, 1.4);
    var coverMesh = new THREE.Mesh(coverGeom, mats.notebookCoverCloth);
    coverMesh.position.set(0, 0.004, 0);
    coverMesh.castShadow = true;
    coverMesh.receiveShadow = true;
    notebookGroup.add(coverMesh);

    // 左右の下層紙束ブロック（上面 75% アーチ、側面 72層積層紙断面マテリアル）
    var stackMats = [
      mats.notebookPageEdge, // +X
      mats.notebookPageEdge, // -X
      mats.notebookPaper,    // +Y top
      mats.notebookPaper,    // -Y bottom
      mats.notebookPageEdge, // +Z
      mats.notebookPageEdge  // -Z
    ];
    var leftStack = new THREE.Mesh(buildArchedPaperStackGeometry(THREE, false), stackMats);
    leftStack.position.set(NOTEBOOK_LAYOUT.leftCenterX, 0, 0);
    leftStack.castShadow = true;
    leftStack.receiveShadow = true;
    notebookGroup.add(leftStack);

    var rightStack = new THREE.Mesh(buildArchedPaperStackGeometry(THREE, true), stackMats);
    rightStack.position.set(NOTEBOOK_LAYOUT.rightCenterX, 0, 0);
    rightStack.castShadow = true;
    rightStack.receiveShadow = true;
    notebookGroup.add(rightStack);

    // 背表紙中央の深い谷間接触影 (AO)
    addContactAO(THREE, notebookGroup, mats.contactAORect, 0.54, 4.56, 0.146, 0.82);

    // トップページと下層紙束の間に端が 0.015〜0.030 ずつ微妙にズレた中間ページ層を左右各2枚配置
    function createLayeredPageMesh(isRight, archFactor, yOffset, edgeFanX, edgeFanZ, segX, segZ, meshName) {
      var pg = new THREE.PlaneGeometry(NOTEBOOK_LAYOUT.pageWidth, NOTEBOOK_LAYOUT.pageDepth, segX, segZ);
      pg.rotateX(-Math.PI * 0.5);
      var cx = (isRight ? NOTEBOOK_LAYOUT.rightCenterX : NOTEBOOK_LAYOUT.leftCenterX) + (isRight ? edgeFanX : -edgeFanX);
      var pAttr = pg.attributes.position;
      for (var vi = 0; vi < pAttr.count; vi++) {
        var lx = pAttr.getX(vi);
        var lz = pAttr.getZ(vi);
        var wx = cx + lx;
        var fullY = isRight ? getRightPageSurfaceY(wx, lz) : getLeftPageSurfaceY(wx, lz);
        var wy = NOTEBOOK_LAYOUT.baseY + (fullY - NOTEBOOK_LAYOUT.baseY) * archFactor + yOffset;
        pAttr.setY(vi, wy);
      }
      pg.computeVertexNormals();
      var mesh = new THREE.Mesh(pg, mats.notebookPaper);
      mesh.position.set(cx, 0, edgeFanZ);
      mesh.receiveShadow = true;
      mesh.castShadow = true;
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

    // 22巻きの連続螺旋金属ワイヤー (z = -2.04 〜 +2.04, ピッチ 0.185, 半径 0.132, TubeGeometry 352分割)
    var turns = 22;
    var helixPts = [];
    var helixSamples = 352;
    var zStart = -2.035;
    var pitch = 0.185;
    for (var hs = 0; hs <= helixSamples; hs++) {
      var uH = hs / helixSamples;
      var totalAng = uH * turns * Math.PI * 2.0 + 0.25;
      var hz = zStart + uH * turns * pitch;
      // 両端の針金の折り込み留め
      var endTuck = (hs < 5) ? (0.72 + hs * 0.056) : ((hs > helixSamples - 5) ? (0.72 + (helixSamples - hs) * 0.056) : 1.0);
      var hx = Math.cos(totalAng) * 0.132 * endTuck;
      var hy = 0.172 + Math.sin(totalAng) * 0.132 * endTuck;
      helixPts.push(new THREE.Vector3(hx, hy, hz));
    }
    var helixCurve = new THREE.CatmullRomCurve3(helixPts, false);
    var spiralWireMesh = new THREE.Mesh(
      new THREE.TubeGeometry(helixCurve, 352, 0.019, 10, false),
      mats.spiralSilverMetal
    );
    spiralWireMesh.castShadow = true;
    spiralWireMesh.receiveShadow = true;
    notebookGroup.add(spiralWireMesh);

    // 左右計44個のパンチ穴（直径 0.082、各ページの曲面高さ＋傾斜法線に完全密着）
    var holeMat = mats.blackoutGraphite.clone();
    var holeAOInst = new THREE.InstancedMesh(new THREE.CircleGeometry(0.041, 18), holeMat, turns * 2);
    var hIdx = 0;
    for (var ri = 0; ri < turns; ri++) {
      var rzL = zStart + (ri + 0.42) * pitch;
      var rzR = zStart + (ri + 0.92) * pitch;

      var xL = -0.158;
      var yL = getLeftPageSurfaceY(xL, rzL) + 0.003;
      var slopeL = (getLeftPageSurfaceY(xL + 0.03, rzL) - getLeftPageSurfaceY(xL - 0.03, rzL)) / 0.06;
      dummy.position.set(xL, yL, rzL);
      dummy.rotation.set(-Math.PI * 0.5, 0, Math.atan(slopeL));
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      holeAOInst.setMatrixAt(hIdx++, dummy.matrix);

      var xR = 0.158;
      var yR = getRightPageSurfaceY(xR, rzR) + 0.003;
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
    // 7. 机の周辺小物：透明ガラス筆洗コップ＋青緑水面＋絵筆 ＆ 開口布ペンケース＋7色鉛筆＋木製ミニ定規
    // =========================================================================
    var cupBuilt = buildGlassRinseCupWithBrushGroup(THREE, mats);
    worldGroup.add(cupBuilt.cupGroup);
    var waterMesh = cupBuilt.waterMesh;

    var pouchGroup = buildOpenGussetPouchGroup(THREE, mats);
    worldGroup.add(pouchGroup);

    // =========================================================================
    // 8. シート完了／破綻時にノート右下に立ち上がる3D「めくり角タブ」（文字・記号ゼロ）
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
      var qx = cPos.getX(qi);
      var qz = cPos.getZ(qi);
      var diag = Math.max(0, (qx + qz + 0.35) / 1.15);
      var lift = Math.pow(diag, 1.85) * 0.42;
      var rollBack = Math.pow(diag, 2.6) * 0.18;
      cPos.setXYZ(qi, qx - rollBack, lift, qz - rollBack);
    }
    curlGeom.computeVertexNormals();
    var pageCurlMesh = new THREE.Mesh(curlGeom, mats.notebookPaper);
    pageCurlMesh.castShadow = true;
    pageCurlMesh.receiveShadow = true;
    pageCurlMesh.name = 'PAGE_TURN_CORNER_TAB';
    pageTabGroup.add(pageCurlMesh);

    var tabWinRing = new THREE.Mesh(
      createHandDrawnOGeometry(THREE, 0.16, 0.5, null, 0, 0),
      mats.playerGraphite
    );
    tabWinRing.position.set(0.05, 0.20, 0.05);
    tabWinRing.rotation.set(-0.42, 0, -0.42);
    pageTabGroup.add(tabWinRing);

    var tabFailCrease = new THREE.Mesh(
      createBlackoutScribbleGeometry(THREE, 0.15, 1.2, null, 0, 0),
      mats.foeGraphite
    );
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
    // 9. 消しカス3形状バリエーション InstancedMesh（合計最大650個: 260 + 220 + 170, 全インスタンス色初期化）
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
      cInst.castShadow = true;
      cInst.receiveShadow = true;
      cInst.frustumCulled = false;

      // r128 必須: 0 〜 maxCount-1 の全インスタンスに対して初期化時に setColorAt を呼び出し needsUpdate=true
      dummy.position.set(0, -10, 0);
      dummy.scale.set(0.001, 0.001, 0.001);
      dummy.updateMatrix();
      for (var ci4 = 0; ci4 < crumbCaps[ck]; ci4++) {
        cInst.setMatrixAt(ci4, dummy.matrix);
        // 白い新カス(1.05) 〜 黒鉛を吸って黒ずんだ濃灰カス(0.62) までの自然な明度差
        var hTone = ((ci4 * 73 + ck * 31) % 19) / 18.0;
        var lumC = 0.62 + hTone * 0.43;
        tmpColor.setRGB(lumC, lumC * 0.99, lumC * (0.95 + hTone * 0.05));
        cInst.setColorAt(ci4, tmpColor);
      }
      cInst.instanceMatrix.needsUpdate = true;
      cInst.instanceColor.needsUpdate = true;
      cInst.count = 0;
      worldGroup.add(cInst);
      crumbInsts.push(cInst);
    }

    // 机上の「消しカスの山」用の動的接地AO影
    var moundAOMesh = addContactAO(THREE, worldGroup, mats.contactAORound, 0.42, 0.42, 0.005, 0.0);
    moundAOMesh.position.set(4.18, 0.005, 0.92);

    // =========================================================================
    // 10. 左ページの生き残り「〇3連」保存グループ ＆ 主役筆記具4体 ＋ 密着接地AO一式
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
      new THREE.CylinderGeometry(0.44, 0.44, 3.35, 12),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.0, depthWrite: false })
    );
    pencilPickHit.position.set(0, 1.48, 0);
    pencilPickHit.name = 'PICK_PLAYER_PENCIL';
    playerPencil.tiltGroup.add(pencilPickHit);

    var eraserPickHit = new THREE.Mesh(
      new THREE.SphereGeometry(0.74, 12, 10),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.0, depthWrite: false })
    );
    eraserPickHit.position.set(0, 0.16, 0.06);
    eraserPickHit.name = 'PICK_PLAYER_ERASER';
    playerEraser.tiltGroup.add(eraserPickHit);

    // 盤面ホバー影 ＋ 自機待機ツール接地AO(消しゴム用rect 0.78×1.24 / 鉛筆用capsule 0.38×3.25) ＋ 相手待機ツール接地AO
    var playerToolAO = addContactAO(THREE, worldGroup, mats.contactAORound, 0.54, 0.54, 0.16, 0.68);
    var restingToolAO = addContactAO(THREE, worldGroup, mats.contactAORect, 0.78, 1.24, 0.004, 0.88);
    var restingPencilAO = addContactAO(THREE, worldGroup, mats.contactAOCapsule, 0.38, 3.25, 0.004, 0.86);
    restingPencilAO.visible = false;

    var foeToolAO = addContactAO(THREE, worldGroup, mats.contactAORound, 0.48, 0.48, 0.16, 0.58);
    var foeRestingToolAO = addContactAO(THREE, worldGroup, mats.contactAORect, 0.76, 1.14, 0.004, 0.86);
    var foeRestingPencilAO = addContactAO(THREE, worldGroup, mats.contactAOCapsule, 0.38, 2.92, 0.004, 0.84);
    foeRestingPencilAO.visible = false;

    return {
      NOTEBOOK_LAYOUT: NOTEBOOK_LAYOUT,
      getRightPageSurfaceY: getRightPageSurfaceY,
      getLeftPageSurfaceY: getLeftPageSurfaceY,
      getCourtyardTerrainY: getCourtyardTerrainY,
      worldGroup: worldGroup,
      deskTopMesh: deskTopGroup,
      notebookGroup: notebookGroup,
      leftPageMesh: leftPageMesh,
      rightPageMesh: rightPageMesh,
      waterMesh: waterMesh,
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
    getRightPageSurfaceY: getRightPageSurfaceY,
    getLeftPageSurfaceY: getLeftPageSurfaceY,
    getCourtyardTerrainY: getCourtyardTerrainY,
    createBeveledSlabGeometry: createBeveledSlabGeometry,
    createHandDrawnOGeometry: createHandDrawnOGeometry,
    createHandDrawnXStrokes: createHandDrawnXStrokes,
    createBlackoutScribbleGeometry: createBlackoutScribbleGeometry,
    createTornPaperRuptureGroup: createTornPaperRuptureGroup,
    addContactAO: addContactAO,
    buildClassroomWorld: buildClassroomWorld
  };
});
