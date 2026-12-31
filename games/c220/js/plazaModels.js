/**
 * plazaModels.js
 * 『ばれなきゃ せこいもんがち』3D造形・キャラクター骨格・植栽・建築ディテール生成モジュール
 * - 均等分割水平地面ジオメトリ（Extrudeスリバー三角形・UVジャンプ完全排除）
 * - 4系統植栽ジオメトリ（扁平広葉クラスタ・生垣細葉・垂れアイビー・ラベンダー花穂＆ゼラニウム花房）
 * - 非円形（楕円断面ロフト）衣装＋2関節（肩・肘・手首）腕リグ＋8名個別プロポーション＆大型持ち物＋店内パン職人
 * - 背景彫り込み窓用ルーバー鎧戸・連続波形遠景丘陵リング・遠景糸杉シルエット・複ローブソフト湯気
 */
(function (root) {
  'use strict';

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * clamp(t, 0, 1);
  }

  function seededRand(seed) {
    var h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }

  // 実寸Box投影UV正規化
  function applyWorldBoxUV(geometry, metersPerTile) {
    if (!geometry.attributes.normal) {
      geometry.computeVertexNormals();
    }
    var pos = geometry.attributes.position;
    var norm = geometry.attributes.normal;
    var inv = 1.0 / (metersPerTile || 1.6);
    var uvs = new Float32Array(pos.count * 2);

    for (var i = 0; i < pos.count; i++) {
      var px = pos.getX(i);
      var py = pos.getY(i);
      var pz = pos.getZ(i);
      var nx = Math.abs(norm.getX(i));
      var ny = Math.abs(norm.getY(i));
      var nz = Math.abs(norm.getZ(i));

      var u, v;
      if (ny >= nx && ny >= nz) {
        u = px * inv;
        v = pz * inv;
      } else if (nx >= nz) {
        u = pz * inv;
        v = py * inv;
      } else {
        u = px * inv;
        v = py * inv;
      }
      uvs[i * 2] = u;
      uvs[i * 2 + 1] = v;
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.attributes.uv.needsUpdate = true;
    return geometry;
  }

  /**
   * 【筆頭改修】均等グリッド分割 PlaneGeometry + ワールド直交UVによる完全水平地面ジオメトリ
   * ExtrudeGeometry の30m対角スリバー三角形とベベル法線軸切替によるUVジャンプを根絶する
   */
  function createFlatTiledGroundGeometry(width, depth, segX, segZ, worldCenterX, worldCenterZ, tileMeters) {
    var geo = new THREE.PlaneGeometry(width, depth, segX || 16, segZ || 16);
    geo.rotateX(-Math.PI * 0.5);
    var pos = geo.attributes.position;
    var invTile = 1.0 / (tileMeters || 1.8);
    var cx = worldCenterX || 0;
    var cz = worldCenterZ || 0;
    var uvs = new Float32Array(pos.count * 2);

    for (var i = 0; i < pos.count; i++) {
      var wx = cx + pos.getX(i);
      var wz = cz + pos.getZ(i);
      uvs[i * 2] = wx * invTile;
      uvs[i * 2 + 1] = wz * invTile;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.computeVertexNormals();
    return geo;
  }

  function createBeveledSlabGeometry(width, height, depth, cornerRadius, bevelSize, metersPerTile) {
    var r = Math.min(cornerRadius !== undefined ? cornerRadius : 0.06, width * 0.45, height * 0.45);
    var b = Math.min(bevelSize !== undefined ? bevelSize : 0.03, depth * 0.35, Math.max(0.005, r * 0.85));
    var hw = Math.max(0.012, width * 0.5 - b);
    var hh = Math.max(0.012, height * 0.5 - b);
    var cr = Math.min(r, hw * 0.9, hh * 0.9);

    var shape = new THREE.Shape();
    shape.moveTo(-hw + cr, -hh);
    shape.lineTo(hw - cr, -hh);
    shape.quadraticCurveTo(hw, -hh, hw, -hh + cr);
    shape.lineTo(hw, hh - cr);
    shape.quadraticCurveTo(hw, hh, hw - cr, hh);
    shape.lineTo(-hw + cr, hh);
    shape.quadraticCurveTo(-hw, hh, -hw, hh - cr);
    shape.lineTo(-hw, -hh + cr);
    shape.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);

    var extrudeDepth = Math.max(0.008, depth - b * 2);
    var geo = new THREE.ExtrudeGeometry(shape, {
      depth: extrudeDepth,
      bevelEnabled: b > 0.002,
      bevelSegments: 2,
      steps: 1,
      bevelSize: b,
      bevelThickness: b,
      curveSegments: 5
    });
    geo.translate(0, 0, -extrudeDepth * 0.5);
    geo.computeVertexNormals();
    applyWorldBoxUV(geo, metersPerTile || 1.6);
    return geo;
  }

  function createCapsuleLatheGeometry(rBottom, rTop, cylinderLen, radialSegs, capSegs) {
    var segR = radialSegs || 20;
    var segC = capSegs || 5;
    var halfL = cylinderLen * 0.5;
    var pts = [];

    for (var i = 0; i <= segC; i++) {
      var phi = -Math.PI * 0.5 + (i / segC) * (Math.PI * 0.5);
      pts.push(new THREE.Vector2(Math.max(0.0005, Math.cos(phi) * rBottom), -halfL + Math.sin(phi) * rBottom));
    }
    for (var j = 0; j <= segC; j++) {
      var phi2 = (j / segC) * (Math.PI * 0.5);
      pts.push(new THREE.Vector2(Math.max(0.0005, Math.cos(phi2) * rTop), halfL + Math.sin(phi2) * rTop));
    }

    var geo = new THREE.LatheGeometry(pts, segR);
    geo.computeVertexNormals();
    return geo;
  }

  function createTaperedTubeGeometry(curve, tubularSegs, radialSegs, rStart, rEnd, rootFlare) {
    var tSegs = tubularSegs || 16;
    var rSegs = radialSegs || 12;
    var frames = curve.computeFrenetFrames(tSegs, false);
    var positions = [];
    var uvs = [];
    var indices = [];

    for (var i = 0; i <= tSegs; i++) {
      var u = i / tSegs;
      var pt = curve.getPointAt(u);
      var N = frames.normals[i];
      var B = frames.binormals[i];
      var flare = rootFlare ? Math.pow(Math.max(0, 1 - u * 3.6), 2.2) * rootFlare : 0;
      var baseR = rStart + (rEnd - rStart) * u;

      for (var j = 0; j <= rSegs; j++) {
        var v = j / rSegs;
        var theta = v * Math.PI * 2;
        var cosT = Math.cos(theta);
        var sinT = Math.sin(theta);
        var rootLobe = flare > 0 ? flare * (0.65 + 0.35 * Math.sin(theta * 5 + 0.7)) : 0;
        var rad = Math.max(0.004, baseR + rootLobe);
        var vx = pt.x + (cosT * N.x + sinT * B.x) * rad;
        var vy = pt.y + (cosT * N.y + sinT * B.y) * rad;
        var vz = pt.z + (cosT * N.z + sinT * B.z) * rad;
        positions.push(vx, vy, vz);
        uvs.push(v * 1.5, u * 2.5);
      }
    }

    var stride = rSegs + 1;
    for (var ti = 0; ti < tSegs; ti++) {
      for (var rj = 0; rj < rSegs; rj++) {
        var a = ti * stride + rj;
        var b = (ti + 1) * stride + rj;
        var c = (ti + 1) * stride + (rj + 1);
        var d = ti * stride + (rj + 1);
        indices.push(a, b, d);
        indices.push(b, c, d);
      }
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  // =========================================================================
  // 植栽4系統ジオメトリ（単一丸塊の排除）
  // =========================================================================

  // 系統A: 広葉樹の扁平層状リーフクラスター (Icosahedron(0.26, 2) を水平 1.38倍・垂直 0.54倍、周縁5〜7ローブ非対称凹凸 ±26%)
  function createBroadleafClusterGeometry(seedOffset) {
    var sOff = seedOffset || 1.3;
    var geo = new THREE.IcosahedronGeometry(0.26, 2);
    var pos = geo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);
      var ang = Math.atan2(z, x);
      var lobe6 = Math.sin(ang * 6 + sOff) * 0.15 + Math.cos(ang * 5 - sOff * 0.7) * 0.11; // +-26%
      var crownWave = Math.sin(x * 11.0 + z * 9.5 + sOff) * 0.08;
      var radScale = 1.38 * (1.0 + lobe6);
      var ny = y * 0.54 * (1.0 + crownWave);
      if (ny < 0) ny *= 0.68;
      pos.setXYZ(i, x * radScale, ny, z * radScale);
    }
    geo.computeVertexNormals();
    return geo;
  }

  // 系統B: 生垣・トピアリー用の細密小葉クラスタ (半径 0.14m、細密凹凸)
  function createHedgeFineLeafGeometry() {
    var geo = new THREE.IcosahedronGeometry(0.14, 2);
    var pos = geo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);
      var bump = 1.0 + 0.15 * Math.sin(x * 26.0 + 0.9) * Math.cos(z * 24.0 - 0.6) + 0.07 * Math.cos(y * 28.0);
      pos.setXYZ(i, x * bump * 1.08, y * bump * 0.90, z * bump * 1.08);
    }
    geo.computeVertexNormals();
    return geo;
  }

  // 系統C: プランター笠石から垂れ下がるアイビーつる葉束 (長さ 0.36m の下垂テーパー房)
  function createTrailingIvyBundleGeometry() {
    var positions = [];
    var uvs = [];
    var indices = [];

    function appendSubGeo(sub) {
      var base = positions.length / 3;
      var sp = sub.attributes.position;
      var su = sub.attributes.uv;
      for (var i = 0; i < sp.count; i++) {
        positions.push(sp.getX(i), sp.getY(i), sp.getZ(i));
        uvs.push(su ? su.getX(i) : 0.5, su ? su.getY(i) : 0.5);
      }
      if (sub.index) {
        var idx = sub.index.array;
        for (var k = 0; k < idx.length; k++) indices.push(base + idx[k]);
      } else {
        for (var m = 0; m < sp.count; m++) indices.push(base + m);
      }
    }

    // 笠石を乗り越えて下へ垂れる曲線つる芯
    var vineCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.03, -0.04),
      new THREE.Vector3(0, 0.01, 0.03),
      new THREE.Vector3(0.01, -0.11, 0.065),
      new THREE.Vector3(-0.01, -0.24, 0.055),
      new THREE.Vector3(0.005, -0.36, 0.035)
    ]);
    appendSubGeo(createTaperedTubeGeometry(vineCurve, 8, 5, 0.014, 0.005, 0));

    // 上から下へ小さくなる7段のアイビー葉房
    for (var li = 0; li < 7; li++) {
      var t = li / 6;
      var pt = vineCurve.getPointAt(0.12 + t * 0.86);
      var leafR = (1.0 - t * 0.58) * 0.062;
      var subLeaf = new THREE.IcosahedronGeometry(leafR, 1);
      subLeaf.scale(1.25, 0.42, 1.35);
      subLeaf.rotateX(0.65 + t * 0.35);
      subLeaf.rotateY((li % 2 === 0 ? 1 : -1) * 0.48);
      subLeaf.translate(pt.x + (li % 2 === 0 ? 0.022 : -0.022) * (1 - t * 0.4), pt.y, pt.z + 0.018);
      appendSubGeo(subLeaf);
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  // 系統D-1: 縦長円錐状のラベンダー花穂 (高さ 0.16m)
  function createLavenderSpikeGeometry() {
    var pts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.008, 0.0),
      new THREE.Vector2(0.009, 0.048),
      new THREE.Vector2(0.028, 0.062),
      new THREE.Vector2(0.032, 0.095),
      new THREE.Vector2(0.025, 0.130),
      new THREE.Vector2(0.013, 0.154),
      new THREE.Vector2(0.001, 0.165)
    ];
    var geo = new THREE.LatheGeometry(pts, 10);
    var pos = geo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);
      if (y > 0.05) {
        var whorl = 1.0 + 0.18 * Math.sin(y * 150.0) + 0.10 * Math.cos(Math.atan2(z, x) * 5);
        pos.setXYZ(i, x * whorl, y, z * whorl);
      }
    }
    geo.computeVertexNormals();
    return geo;
  }

  // 系統D-2: 半球房状のゼラニウム・小花・ベリー花房 (径 0.09m、複数小花ローブ盛り上がり)
  function createBlossomUmbelGeometry() {
    var geo = new THREE.IcosahedronGeometry(0.048, 2);
    var pos = geo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);
      var floret = 1.0 + 0.22 * Math.abs(Math.sin(x * 58.0) * Math.cos(z * 58.0));
      var ny = y < 0 ? y * 0.52 : y * 0.88 * floret;
      pos.setXYZ(i, x * 1.12 * floret, ny + 0.022, z * 1.12 * floret);
    }
    geo.computeVertexNormals();
    return geo;
  }

  // 中央二重円形ロゼッタ石枠用の扇形切石ウェッジジオメトリ
  function createMedallionWedgeGeometry(rInner, rOuter, arcAngle, thickness, tileMeters) {
    var shape = new THREE.Shape();
    var segs = 4;
    var halfA = arcAngle * 0.5;
    for (var i = 0; i <= segs; i++) {
      var a = -halfA + (i / segs) * arcAngle;
      var x = Math.cos(a) * rOuter;
      var y = Math.sin(a) * rOuter;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    for (var j = segs; j >= 0; j--) {
      var a2 = -halfA + (j / segs) * arcAngle;
      shape.lineTo(Math.cos(a2) * rInner, Math.sin(a2) * rInner);
    }
    shape.closePath();

    var geo = new THREE.ExtrudeGeometry(shape, {
      depth: thickness,
      bevelEnabled: true,
      bevelSegments: 1,
      steps: 1,
      bevelSize: 0.004,
      bevelThickness: 0.002
    });
    geo.rotateX(-Math.PI * 0.5);
    geo.computeVertexNormals();
    applyWorldBoxUV(geo, tileMeters || 1.6);
    return geo;
  }

  // 隅切り八角形プランター器ジオメトリ (cover_outer_hedge 専用)
  function createOctagonalPlanterBasinGeometry(radius, height, bevel) {
    var shape = new THREE.Shape();
    for (var i = 0; i < 8; i++) {
      var a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      var x = Math.cos(a) * radius;
      var y = Math.sin(a) * radius;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    shape.closePath();
    var geo = new THREE.ExtrudeGeometry(shape, {
      depth: height,
      bevelEnabled: true,
      bevelSegments: 1,
      steps: 1,
      bevelSize: bevel || 0.018,
      bevelThickness: bevel || 0.015
    });
    geo.rotateX(-Math.PI * 0.5);
    geo.computeVertexNormals();
    applyWorldBoxUV(geo, 1.4);
    return geo;
  }

  // 背景タウンハウス用・ルーバー横羽根凹凸付き立体木製鎧戸ジオメトリ (単位サイズ 1x1x1 正規化)
  function createLouveredShutterGeometry() {
    var positions = [];
    var uvs = [];
    var indices = [];

    function addPart(w, h, d, cx, cy, cz, rx) {
      var box = new THREE.BoxGeometry(w, h, d);
      if (rx) box.rotateX(rx);
      box.translate(cx, cy, cz);
      var base = positions.length / 3;
      var bp = box.attributes.position;
      var bu = box.attributes.uv;
      for (var i = 0; i < bp.count; i++) {
        positions.push(bp.getX(i), bp.getY(i), bp.getZ(i));
        uvs.push(bu.getX(i), bu.getY(i));
      }
      var bi = box.index.array;
      for (var k = 0; k < bi.length; k++) indices.push(base + bi[k]);
    }

    // 外枠（左右縦框・上下横框・中桟）
    addPart(0.16, 1.00, 0.90, -0.42, 0, 0, 0);
    addPart(0.16, 1.00, 0.90,  0.42, 0, 0, 0);
    addPart(0.68, 0.09, 0.90,  0,  0.455, 0, 0);
    addPart(0.68, 0.09, 0.90,  0, -0.455, 0, 0);
    addPart(0.68, 0.07, 0.92,  0,  0.0,   0, 0);

    // 背板 + 傾いた8枚のルーバー横羽根
    addPart(0.70, 0.84, 0.36, 0, 0, -0.15, 0);
    for (var li = 0; li < 8; li++) {
      if (li === 3 || li === 4) {
        var ly = li < 4 ? (0.10 + (3 - li) * 0.105) : (-0.10 - (li - 4) * 0.105);
        addPart(0.68, 0.075, 0.72, 0, ly, 0.16, 0.42);
      } else {
        var ly2 = li < 4 ? (0.10 + (3 - li) * 0.105) : (-0.10 - (li - 4) * 0.105);
        addPart(0.68, 0.075, 0.72, 0, ly2, 0.16, 0.42);
      }
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  // 最遠景：連続波形リッジ（尾根・鞍部・緩斜面を3つの正弦高調波＋起伏で変位させた閉じた遠景地形リングメッシュ、周96×奥行8）
  function createDistantRidgeRingGeometry() {
    var segTheta = 96;
    var segRad = 8;
    var positions = [];
    var uvs = [];
    var indices = [];
    var crestPoints = [];

    for (var ir = 0; ir <= segRad; ir++) {
      var vr = ir / segRad; // 0: 内裾(r~44m) -> 0.45: 主稜線(r~56m) -> 1.0: 外縁(r~76m)
      var ridgeEnv = Math.sin(Math.pow(vr, 0.72) * Math.PI);

      for (var it = 0; it <= segTheta; it++) {
        var ut = it / segTheta;
        var th = ut * Math.PI * 2;
        // 北側(z < 0, sin(th) < 0)を主遠景レンジ(z = -44..-66, x = +-62)に楕円展開
        var radBase = 44.0 + vr * 28.0;
        var rx = radBase * 1.18;
        var rz = radBase * 1.02;

        // 3つの正弦高調波による自然な尾根・鞍部・緩斜面
        var h1 = Math.sin(th * 3.0 + 0.65) * 3.15;
        var h2 = Math.cos(th * 5.0 - 1.15) * 2.05;
        var h3 = Math.sin(th * 9.0 + 2.10 + vr * 1.8) * 1.05;
        var northBoost = Math.max(0, -Math.sin(th)) * 6.4; // 旧市街の屋根越しに尾根と糸杉・空が美しく重なる高さ
        var peakH = (8.8 + northBoost + h1 + h2 + h3);
        if (peakH < 3.4) peakH = 3.4;

        var wobbleR = 1.0 + 0.06 * Math.sin(th * 4.0 + vr * 2.5) + 0.04 * Math.cos(th * 7.0 - vr * 1.7);
        var px = Math.cos(th) * rx * wobbleR;
        var pz = Math.sin(th) * rz * wobbleR - 4.0;
        var py = -0.65 + ridgeEnv * peakH;

        positions.push(px, py, pz);
        uvs.push(ut * 18.0, vr * 3.0);

        if (ir === 4 && it < segTheta && pz < 8.0) {
          crestPoints.push({ x: px, y: py, z: pz, th: th });
        }
      }
    }

    var stride = segTheta + 1;
    for (var r = 0; r < segRad; r++) {
      for (var t = 0; t < segTheta; t++) {
        var a = r * stride + t;
        var b = (r + 1) * stride + t;
        var c = (r + 1) * stride + (t + 1);
        var d = r * stride + (t + 1);
        // 内側原点から見て表面(CCW)になる巻き順
        indices.push(a, d, b);
        indices.push(b, d, c);
      }
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return { geometry: geo, crestPoints: crestPoints };
  }

  // 遠景尾根筋の糸杉・雑木林シルエットジオメトリ
  function createDistantCypressGeometry() {
    var pts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.14, 0.0),
      new THREE.Vector2(0.15, 0.35),
      new THREE.Vector2(0.56, 0.58),
      new THREE.Vector2(0.68, 1.25),
      new THREE.Vector2(0.58, 2.15),
      new THREE.Vector2(0.38, 3.05),
      new THREE.Vector2(0.16, 3.72),
      new THREE.Vector2(0.001, 4.05)
    ];
    var geo = new THREE.LatheGeometry(pts, 9);
    var pos = geo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);
      if (y > 0.4) {
        var n = 1.0 + 0.14 * Math.sin(y * 5.2 + Math.atan2(z, x) * 3.0);
        pos.setXYZ(i, x * n, y, z * n);
      }
    }
    geo.computeVertexNormals();
    return geo;
  }

  // ソフトグラデーション透過面を交差合成した湯気パフ（素の白球を完全排除）
  function createSteamWispUnit(baseSteamMat) {
    var mat = baseSteamMat.clone();
    var grp = new THREE.Group();
    var pGeo = new THREE.PlaneGeometry(0.42, 0.42);
    for (var i = 0; i < 3; i++) {
      var plane = new THREE.Mesh(pGeo, mat);
      plane.rotation.y = (i / 3) * Math.PI;
      if (i === 2) plane.rotation.x = 0.32;
      grp.add(plane);
    }
    return { group: grp, mat: mat };
  }

  // 有機輪郭48頂点の水たまりジオメトリ
  function createOrganicPuddleGeometry(baseRadius, seed, uvMeters) {
    var segs = 48;
    var p1 = seededRand(seed * 17 + 3) * Math.PI * 2;
    var p2 = seededRand(seed * 31 + 11) * Math.PI * 2;
    var p3 = seededRand(seed * 47 + 23) * Math.PI * 2;
    var pts = [];
    var maxR = 0;

    for (var i = 0; i < segs; i++) {
      var th = (i / segs) * Math.PI * 2;
      var r =
        baseRadius *
        (1.0 +
          0.21 * Math.sin(2 * th + p1) +
          0.14 * Math.cos(3 * th + p2) +
          0.09 * Math.sin(5 * th + p3));
      if (r > maxR) maxR = r;
      pts.push(new THREE.Vector2(Math.cos(th) * r, Math.sin(th) * r));
    }

    var shape = new THREE.Shape(pts);
    shape.closePath();
    var geo = new THREE.ShapeGeometry(shape, 1);
    geo.rotateX(-Math.PI * 0.5);
    geo.computeVertexNormals();

    var pos = geo.attributes.position;
    var uvs = new Float32Array(pos.count * 2);
    var scaleDiv = uvMeters ? uvMeters : maxR * 2.05;
    var offset = uvMeters ? 0 : 0.5;

    for (var k = 0; k < pos.count; k++) {
      uvs[k * 2] = pos.getX(k) / scaleDiv + offset;
      uvs[k * 2 + 1] = pos.getZ(k) / scaleDiv + offset;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    return geo;
  }

  function createOctagonalUmbrellaGeometry(radius, height, isOpen, isBentShabby) {
    var ribs = 8;
    var subPerGore = 4;
    var radialSegs = ribs * subPerGore;
    var ringSteps = 8;
    var positions = [];
    var uvs = [];
    var indices = [];

    for (var iy = 0; iy <= ringSteps; iy++) {
      var v = iy / ringSteps;
      var baseR = isOpen
        ? Math.sin(v * Math.PI * 0.52) * radius
        : 0.025 + Math.sin(v * Math.PI * 0.80) * radius * 0.24;
      var baseY = isOpen
        ? Math.cos(v * Math.PI * 0.52) * height
        : (1 - v) * height * 2.15;

      for (var ix = 0; ix <= radialSegs; ix++) {
        var u = ix / radialSegs;
        var theta = u * Math.PI * 2;
        var gorePhase = (ix % subPerGore) / subPerGore;
        var goreSag = Math.sin(gorePhase * Math.PI);

        var ribStep = (Math.PI * 2) / ribs;
        var ribIdx = Math.floor(ix / subPerGore) % ribs;
        var a0 = ribIdx * ribStep;
        var a1 = (ribIdx + 1) * ribStep;
        var cosInterp = lerp(Math.cos(a0), Math.cos(a1), gorePhase);
        var sinInterp = lerp(Math.sin(a0), Math.sin(a1), gorePhase);

        var rEff = baseR * (1.0 - (isOpen ? 0.045 : 0.14) * goreSag * v);
        var yEff = baseY + (isOpen ? 0.024 * goreSag * Math.pow(v, 1.5) : 0);

        var vx = cosInterp * rEff;
        var vz = sinInterp * rEff;
        var vy = yEff;

        if (isBentShabby) {
          var dRib2 = Math.abs(((theta - 1.55 + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
          var dRib5 = Math.abs(((theta - 3.92 + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
          if (dRib2 < 0.55) {
            var k2 = (1 - dRib2 / 0.55) * v;
            vy += k2 * 0.095;
            vx *= 1 + k2 * 0.16;
          }
          if (dRib5 < 0.62) {
            var k5 = (1 - dRib5 / 0.62) * v;
            vy -= k5 * 0.11;
            vz *= 1 - k5 * 0.18;
          }
          vy -= goreSag * v * 0.032;
        }

        positions.push(vx, vy, vz);
        uvs.push(u * 2, v);
      }
    }

    var stride = radialSegs + 1;
    for (var ry = 0; ry < ringSteps; ry++) {
      for (var rx = 0; rx < radialSegs; rx++) {
        var a = ry * stride + rx;
        var b = (ry + 1) * stride + rx;
        var c = (ry + 1) * stride + (rx + 1);
        var d = ry * stride + (rx + 1);
        indices.push(a, b, d);
        indices.push(b, c, d);
      }
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  function createSculptedBaguetteGeometry() {
    var geo = new THREE.SphereGeometry(1, 26, 14);
    var pos = geo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);
      var ax = Math.abs(x);
      var tipTaper = Math.pow(Math.max(0.06, 1.0 - Math.pow(ax, 2.4)), 0.45);

      var bx = x * 0.27;
      var by = (y > 0 ? y * 0.056 : y * 0.032) * tipTaper;
      var bz = z * 0.062 * tipTaper;

      if (y > 0.15 && ax < 0.72) {
        var s1 = Math.exp(-Math.pow((x + 0.34 + z * 0.35) * 11.5, 2));
        var s2 = Math.exp(-Math.pow((x + z * 0.35) * 11.5, 2));
        var s3 = Math.exp(-Math.pow((x - 0.34 + z * 0.35) * 11.5, 2));
        var coupe = Math.max(s1, s2, s3);
        by += coupe * 0.009 - (coupe > 0.72 ? (coupe - 0.72) * 0.025 : 0);
      }
      pos.setXYZ(i, bx, by, bz);
    }
    geo.computeVertexNormals();
    return geo;
  }

  function createCroissantGeometry(scale) {
    var s = scale || 1;
    var curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.16 * s, 0.016 * s, 0.085 * s),
      new THREE.Vector3(-0.10 * s, 0.042 * s, -0.025 * s),
      new THREE.Vector3(0, 0.058 * s, -0.065 * s),
      new THREE.Vector3(0.10 * s, 0.042 * s, -0.025 * s),
      new THREE.Vector3(0.16 * s, 0.016 * s, 0.085 * s)
    ]);
    var geo = createTaperedTubeGeometry(curve, 18, 10, 0.018 * s, 0.018 * s, 0);
    var pos = geo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var px = pos.getX(i);
      var py = pos.getY(i);
      var pz = pos.getZ(i);
      var bulge = 1.0 + Math.max(0, 1.0 - Math.abs(px) / (0.16 * s)) * 1.45;
      pos.setXYZ(i, px, py * bulge, pz);
    }
    geo.computeVertexNormals();
    return geo;
  }

  function createBouleBreadGeometry() {
    var geo = new THREE.SphereGeometry(0.115, 18, 14);
    var pos = geo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);
      var ny = y < 0 ? y * 0.45 : y * 0.78;
      if (y > 0.03) {
        var cross = Math.max(Math.exp(-Math.pow(x * 26, 2)), Math.exp(-Math.pow(z * 26, 2)));
        ny -= cross * 0.010;
      }
      pos.setXYZ(i, x, ny + 0.048, z);
    }
    geo.computeVertexNormals();
    return geo;
  }

  function createEggHeadGeometry() {
    var geo = new THREE.SphereGeometry(0.196, 26, 20);
    var pos = geo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);
      var jawTaper = y < 0 ? 1.0 - (-y / 0.196) * 0.095 : 1.0 - (y / 0.196) * 0.025;
      pos.setXYZ(i, x * jawTaper, y * 1.04, z * jawTaper * 0.96);
    }
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * 【人物骨格刷新】非円形（楕円ロフト）トルソー＆衣装ジオメトリ (周28分割 × 高さ8段)
   * X方向（肩幅・腰幅・裾幅）とZ方向（胸厚・腹厚・裾奥行）を独立制御し、
   * 前合わせの縦シーム溝・裾の前後ドレープ波形・プリーツ折り目を付与して回転体コーン感を完全排除
   */
  function createEllipticalGarmentGeometry(spec) {
    var radSegs = 28;
    var hRings = 8;
    var h = spec.height || 0.72;
    var rxHem = spec.rxHem || 0.27;
    var rzHem = spec.rzHem || 0.21;
    var rxWaist = spec.rxWaist || 0.20;
    var rzWaist = spec.rzWaist || 0.155;
    var rxShoulder = spec.rxShoulder || 0.235;
    var rzShoulder = spec.rzShoulder || 0.155;
    var flare = spec.flare !== undefined ? spec.flare : 0.75;
    var bellyFront = spec.bellyFront || 0;
    var backStoop = spec.backStoop || 0;
    var pleats = spec.pleats || 0;
    var seamDepth = spec.seamDepth !== undefined ? spec.seamDepth : 0.010;
    var drapeAmp = spec.drapeAmp !== undefined ? spec.drapeAmp : 0.012;
    var hasVent = !!spec.hasVent;

    var positions = [];
    var uvs = [];
    var indices = [];

    // 下端キャップ中心
    for (var ir = 0; ir <= hRings; ir++) {
      var v = ir / hRings; // 0: 裾 -> 1: 首元肩口
      var py = v * h;
      var rx, rz;

      if (v < 0.56) {
        var tLow = v / 0.56;
        var curveLow = Math.pow(1 - tLow, flare);
        rx = rxWaist + (rxHem - rxWaist) * curveLow;
        rz = rzWaist + (rzHem - rzWaist) * curveLow;
      } else if (v < 0.90) {
        var tUp = (v - 0.56) / 0.34;
        var sUp = tUp * tUp * (3 - 2 * tUp);
        rx = lerp(rxWaist, rxShoulder, sUp);
        rz = lerp(rzWaist, rzShoulder, sUp);
      } else {
        var tNeck = (v - 0.90) / 0.10;
        rx = lerp(rxShoulder, rxShoulder * 0.48, tNeck);
        rz = lerp(rzShoulder, rzShoulder * 0.52, tNeck);
      }

      var hemFactor = Math.max(0, 1.0 - v * 1.65);
      var midBelly = Math.sin(clamp(v / 0.82, 0, 1) * Math.PI);

      for (var ic = 0; ic <= radSegs; ic++) {
        var u = ic / radSegs;
        var th = u * Math.PI * 2; // th=0 -> +Z(正面), th=PI/2 -> +X(左肩), th=PI -> -Z(背中)
        var sinT = Math.sin(th);
        var cosT = Math.cos(th);

        var curRx = rx;
        var curRz = rz;

        // 胸・腹の前後非対称プロファイル（恰幅の腹厚み / 円背の背中丸み）
        if (cosT > 0 && bellyFront > 0) {
          curRz += bellyFront * cosT * midBelly;
        }
        if (cosT < 0 && backStoop > 0) {
          curRz += backStoop * (-cosT) * Math.sin(clamp((v - 0.25) / 0.75, 0, 1) * Math.PI);
        }

        // 前合わせの縦シーム段差溝 (正面 +Z 付近)
        var seam = 0;
        if (seamDepth > 0 && cosT > 0.93 && v < 0.92) {
          seam = -seamDepth * ((cosT - 0.93) / 0.07);
        }
        // 背面センターベント切れ込み (-Z 裾付近)
        var vent = 0;
        if (hasVent && cosT < -0.94 && v < 0.34) {
          vent = -0.016 * ((-cosT - 0.94) / 0.06) * (1 - v / 0.34);
        }

        // 裾の自然な布ドレープ波形またはプリーツスカートの折り目
        var wave = 0;
        if (pleats > 0) {
          wave = Math.cos(th * pleats) * 0.014 * (0.45 + 0.55 * (1 - v));
        } else {
          wave = (Math.sin(th * 5 + 0.4) * 0.6 + Math.cos(th * 3) * 0.4) * drapeAmp * hemFactor;
        }

        var vx = sinT * (curRx + wave);
        var vz = cosT * (curRz + wave) + (cosT >= 0 ? seam : -vent);
        var vy = py + (hemFactor > 0 ? Math.cos(th * 4) * 0.008 * hemFactor : 0);

        positions.push(vx, vy, vz);
        uvs.push(u * 2.2, v * 1.4);
      }
    }

    var stride = radSegs + 1;
    for (var r = 0; r < hRings; r++) {
      for (var c = 0; c < radSegs; c++) {
        var a = r * stride + c;
        var b = (r + 1) * stride + c;
        var cc = (r + 1) * stride + (c + 1);
        var d = r * stride + (c + 1);
        // 外向き法線 (CCW: +Z正面で右から左・下から上)
        indices.push(a, d, b);
        indices.push(b, d, cc);
      }
    }

    // 裾底面キャップ（下から見上げた際の空洞防止）
    var botCenterIdx = positions.length / 3;
    positions.push(0, 0.01, 0);
    uvs.push(0.5, 0.0);
    for (var bc = 0; bc < radSegs; bc++) {
      indices.push(botCenterIdx, bc + 1, bc);
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  function createClassicalColumnGeometry(height, baseR) {
    var h = height || 2.8;
    var r = baseR || 0.34;
    var pts = [
      new THREE.Vector2(0.001, 0),
      new THREE.Vector2(r * 1.40, 0.02),
      new THREE.Vector2(r * 1.40, 0.16),
      new THREE.Vector2(r * 1.16, 0.25),
      new THREE.Vector2(r * 1.02, 0.35),
      new THREE.Vector2(r * 0.92, h * 0.55),
      new THREE.Vector2(r * 0.86, h - 0.32),
      new THREE.Vector2(r * 1.15, h - 0.20),
      new THREE.Vector2(r * 1.36, h - 0.12),
      new THREE.Vector2(r * 1.36, h),
      new THREE.Vector2(0.001, h)
    ];
    var geo = new THREE.LatheGeometry(pts, 26);
    geo.computeVertexNormals();
    return geo;
  }

  function createCeramicStandGeometry() {
    var pts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.31, 0.0),
      new THREE.Vector2(0.36, 0.14),
      new THREE.Vector2(0.38, 0.44),
      new THREE.Vector2(0.33, 0.72),
      new THREE.Vector2(0.37, 0.82),
      new THREE.Vector2(0.31, 0.84),
      new THREE.Vector2(0.27, 0.74),
      new THREE.Vector2(0.27, 0.08),
      new THREE.Vector2(0.001, 0.08)
    ];
    var geo = new THREE.LatheGeometry(pts, 28);
    geo.computeVertexNormals();
    return geo;
  }

  // 前景フレーミング用の鋳鉄装飾プランターボウル（フルート脚付きゴブレット鉢）
  function createCastIronUrnGeometry() {
    var pts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.24, 0.0),
      new THREE.Vector2(0.22, 0.06),
      new THREE.Vector2(0.11, 0.13),
      new THREE.Vector2(0.10, 0.25),
      new THREE.Vector2(0.28, 0.36),
      new THREE.Vector2(0.38, 0.48),
      new THREE.Vector2(0.43, 0.54),
      new THREE.Vector2(0.38, 0.56),
      new THREE.Vector2(0.34, 0.48),
      new THREE.Vector2(0.001, 0.48)
    ];
    var geo = new THREE.LatheGeometry(pts, 22);
    geo.computeVertexNormals();
    return geo;
  }

  function createCurvedAwningCanopyGeometry(width, projZ, dropY) {
    var shape = new THREE.Shape();
    var segs = 12;
    var thick = 0.045;
    for (var i = 0; i <= segs; i++) {
      var t = i / segs;
      var z = t * projZ;
      var y = -t * dropY - Math.sin(t * Math.PI) * 0.09;
      if (i === 0) shape.moveTo(z, y);
      else shape.lineTo(z, y);
    }
    for (var j = segs; j >= 0; j--) {
      var t2 = j / segs;
      var z2 = t2 * projZ;
      var y2 = -t2 * dropY - Math.sin(t2 * Math.PI) * 0.09 - thick;
      shape.lineTo(z2, y2);
    }
    shape.closePath();

    var geo = new THREE.ExtrudeGeometry(shape, {
      depth: width,
      bevelEnabled: false,
      steps: 1
    });
    geo.rotateY(-Math.PI * 0.5);
    geo.translate(width * 0.5, 0, 0);
    geo.computeVertexNormals();

    var pos = geo.attributes.position;
    var uvs = new Float32Array(pos.count * 2);
    for (var k = 0; k < pos.count; k++) {
      var u = (pos.getX(k) + width * 0.5) / width;
      var v = clamp(pos.getZ(k) / projZ, 0, 1);
      uvs[k * 2] = u * 2.0;
      uvs[k * 2 + 1] = v;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    return geo;
  }

  function createScallopedValanceGeometry(width, height, waves) {
    var hw = width * 0.5;
    var nWaves = waves || 9;
    var shape = new THREE.Shape();
    shape.moveTo(-hw, 0);
    shape.lineTo(hw, 0);
    var steps = nWaves * 8;
    for (var i = steps; i >= 0; i--) {
      var t = i / steps;
      var x = -hw + t * width;
      var arch = Math.abs(Math.sin(t * nWaves * Math.PI));
      var y = -height * (0.58 + 0.42 * arch);
      shape.lineTo(x, y);
    }
    shape.closePath();

    var geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.026,
      bevelEnabled: false
    });
    geo.computeVertexNormals();
    var pos = geo.attributes.position;
    var uvs = new Float32Array(pos.count * 2);
    for (var k = 0; k < pos.count; k++) {
      uvs[k * 2] = ((pos.getX(k) + hw) / width) * 2.0;
      uvs[k * 2 + 1] = 0.78 + (-pos.getY(k) / height) * 0.22;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    return geo;
  }

  function createPitchedRoofGeometry(width, height, depth, ridgeShrinkX, ridgeShrinkZ, metersPerTile) {
    var hw = width * 0.5;
    var hd = depth * 0.5;
    var tw = Math.max(0.04, hw * (1 - (ridgeShrinkX || 0)));
    var td = Math.max(0.04, hd * (1 - (ridgeShrinkZ || 0)));

    var v = [
      [-hw, 0,  hd], [ hw, 0,  hd], [ tw, height,  td], [-tw, height,  td],
      [ hw, 0, -hd], [-hw, 0, -hd], [-tw, height, -td], [ tw, height, -td]
    ];
    var quads = [
      [0, 1, 2, 3],
      [4, 5, 6, 7],
      [1, 4, 7, 2],
      [5, 0, 3, 6],
      [3, 2, 7, 6],
      [5, 4, 1, 0]
    ];

    var positions = [];
    for (var qi = 0; qi < quads.length; qi++) {
      var q = quads[qi];
      var p0 = v[q[0]], p1 = v[q[1]], p2 = v[q[2]], p3 = v[q[3]];
      positions.push(
        p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2],
        p0[0], p0[1], p0[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2]
      );
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.computeVertexNormals();

    var pos = geo.attributes.position;
    var norm = geo.attributes.normal;
    var uvs = new Float32Array(pos.count * 2);
    var tile = metersPerTile || 1.6;
    for (var k = 0; k < pos.count; k++) {
      var px = pos.getX(k), py = pos.getY(k), pz = pos.getZ(k);
      var nx = Math.abs(norm.getX(k)), nz = Math.abs(norm.getZ(k));
      var slopeRun = py * 1.25;
      if (nz >= nx) {
        uvs[k * 2] = px / tile;
        uvs[k * 2 + 1] = slopeRun / tile;
      } else {
        uvs[k * 2] = pz / tile;
        uvs[k * 2 + 1] = slopeRun / tile;
      }
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    return geo;
  }

  // 屋根の鋭利な素ポリゴン稜線を消す「棟瓦（リッジキャップ）＆破風板（バージボード）」付加ヘルパー
  function addRoofTrimAndBargeboards(parent, width, height, depth, ridgeShrinkX, ridgeShrinkZ, baseY, roofMat, trimMat) {
    var hw = width * 0.5;
    var hd = depth * 0.5;
    var tw = Math.max(0.04, hw * (1 - (ridgeShrinkX || 0)));
    var td = Math.max(0.04, hd * (1 - (ridgeShrinkZ || 0)));

    // 水平棟瓦 (X方向またはZ方向の主棟)
    if (tw >= td) {
      var ridgeCapX = new THREE.Mesh(
        new THREE.CylinderGeometry(0.10, 0.10, tw * 2 + 0.14, 10, 1, false, 0, Math.PI),
        roofMat
      );
      ridgeCapX.rotation.z = Math.PI * 0.5;
      ridgeCapX.rotation.x = -Math.PI * 0.5;
      ridgeCapX.position.set(0, baseY + height + 0.02, 0);
      parent.add(ridgeCapX);
    } else {
      var ridgeCapZ = new THREE.Mesh(
        new THREE.CylinderGeometry(0.10, 0.10, td * 2 + 0.14, 10, 1, false, 0, Math.PI),
        roofMat
      );
      ridgeCapZ.rotation.x = Math.PI * 0.5;
      ridgeCapZ.position.set(0, baseY + height + 0.02, 0);
      parent.add(ridgeCapZ);
    }

    // 切妻屋根（ridgeShrinkX が小さい＝左右妻壁が切妻三角）または前後妻壁に破風板（バージボード）を取り付け
    if ((ridgeShrinkX || 0) < 0.18 && (ridgeShrinkZ || 0) > 0.75) {
      // 左右側面の切妻斜辺バージボード
      var slopeLenZ = Math.hypot(hd - td, height) + 0.12;
      var slopeAngZ = Math.atan2(height, hd - td);
      var bargeGeoZ = createBeveledSlabGeometry(0.08, 0.15, slopeLenZ, 0.02, 0.008, 1.0);
      for (var sx = -1; sx <= 1; sx += 2) {
        for (var sz = -1; sz <= 1; sz += 2) {
          var bg = new THREE.Mesh(bargeGeoZ, trimMat);
          bg.position.set(sx * (hw + 0.02), baseY + height * 0.5 - 0.02, sz * (hd + td) * 0.5);
          bg.rotation.x = sz * slopeAngZ;
          parent.add(bg);
        }
      }
    } else if ((ridgeShrinkX || 0) > 0.75 && (ridgeShrinkZ || 0) < 0.18) {
      // 正面切妻の左右斜辺バージボード
      var slopeLenX = Math.hypot(hw - tw, height) + 0.12;
      var slopeAngX = Math.atan2(height, hw - tw);
      var bargeGeoX = createBeveledSlabGeometry(slopeLenX, 0.15, 0.09, 0.02, 0.008, 1.0);
      for (var fz = -1; fz <= 1; fz += 2) {
        for (var fx = -1; fx <= 1; fx += 2) {
          var bg2 = new THREE.Mesh(bargeGeoX, trimMat);
          bg2.position.set(fx * (hw + tw) * 0.5, baseY + height * 0.5 - 0.02, fz * (hd + 0.02));
          bg2.rotation.z = -fx * slopeAngX;
          parent.add(bg2);
        }
      }
    } else {
      // 寄棟・マンサードの4隅隅棟キャップ（ヒップリッジ）
      var corners = [[-1, 1], [1, 1], [1, -1], [-1, -1]];
      for (var ci = 0; ci < 4; ci++) {
        var cx0 = corners[ci][0] * hw, cz0 = corners[ci][1] * hd;
        var cx1 = corners[ci][0] * tw, cz1 = corners[ci][1] * td;
        var hipCurve = new THREE.LineCurve3(
          new THREE.Vector3(cx0, baseY + 0.02, cz0),
          new THREE.Vector3(cx1, baseY + height + 0.02, cz1)
        );
        var hipMesh = new THREE.Mesh(new THREE.TubeGeometry(hipCurve, 2, 0.065, 6, false), trimMat);
        parent.add(hipMesh);
      }
    }
  }

  // =========================================================================
  // 共有ジオメトリプール ＆ 小道具ビルダー
  // =========================================================================

  var SHARED_GEO = null;
  function ensureSharedGeometries() {
    if (SHARED_GEO) return SHARED_GEO;
    SHARED_GEO = {
      headEgg: createEggHeadGeometry(),
      neck: createCapsuleLatheGeometry(0.064, 0.060, 0.08, 16, 4),
      nose: new THREE.SphereGeometry(0.024, 14, 12),
      ear: new THREE.SphereGeometry(0.030, 14, 12),
      upperArm: createCapsuleLatheGeometry(0.048, 0.056, 0.13, 16, 4),
      foreArm: createCapsuleLatheGeometry(0.041, 0.047, 0.125, 16, 4),
      elbowJoint: new THREE.SphereGeometry(0.046, 12, 10),
      handMitten: new THREE.SphereGeometry(0.044, 14, 12),
      handThumb: new THREE.SphereGeometry(0.019, 10, 8),
      coatButton: new THREE.CylinderGeometry(0.015, 0.015, 0.012, 12),
      coatToggle: createCapsuleLatheGeometry(0.012, 0.009, 0.038, 10, 3),
      leg: createCapsuleLatheGeometry(0.056, 0.066, 0.27, 16, 5),
      shoeUpper: createCapsuleLatheGeometry(0.052, 0.058, 0.13, 16, 5),
      bootShaft: createCapsuleLatheGeometry(0.058, 0.064, 0.16, 16, 4),
      shoeSole: createBeveledSlabGeometry(0.112, 0.205, 0.026, 0.045, 0.005, 0.5),
      eyeWhite: new THREE.SphereGeometry(0.036, 14, 12),
      eyePupil: new THREE.SphereGeometry(0.020, 12, 10),
      brow: createCapsuleLatheGeometry(0.012, 0.012, 0.062, 10, 3),
      cheek: new THREE.SphereGeometry(0.055, 14, 12),
      beret: createCapsuleLatheGeometry(0.195, 0.145, 0.058, 22, 5),
      baguette: createSculptedBaguetteGeometry(),
      croissant: createCroissantGeometry(1.0),
      boule: createBouleBreadGeometry(),
      closedUmbrella: createOctagonalUmbrellaGeometry(0.46, 0.40, false, false),
      openUmbrella: createOctagonalUmbrellaGeometry(0.56, 0.26, true, false),
      shabbyUmbrella: createOctagonalUmbrellaGeometry(0.41, 0.23, true, true),
      shabbyClosed: createOctagonalUmbrellaGeometry(0.40, 0.35, false, true),
      ribTipBead: new THREE.SphereGeometry(0.012, 8, 6),
      aoDisc: new THREE.PlaneGeometry(1, 1),
      aoRect: new THREE.PlaneGeometry(1, 1)
    };
    SHARED_GEO.aoDisc.rotateX(-Math.PI * 0.5);
    SHARED_GEO.aoRect.rotateX(-Math.PI * 0.5);
    SHARED_GEO.shoeSole.rotateX(-Math.PI * 0.5);
    SHARED_GEO.coatButton.rotateX(Math.PI * 0.5);

    var jCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.72, 0),
      new THREE.Vector3(0, 0.10, 0),
      new THREE.Vector3(0.03, 0.02, 0),
      new THREE.Vector3(0.09, 0.01, 0),
      new THREE.Vector3(0.125, 0.075, 0)
    ]);
    SHARED_GEO.umbrellaShaft = new THREE.TubeGeometry(jCurve, 20, 0.015, 8, false);
    SHARED_GEO.umbrellaTip = new THREE.ConeGeometry(0.020, 0.095, 12);
    return SHARED_GEO;
  }

  function buildUmbrellaProp(mats, clothMat, isOpen, isShabby) {
    var g = ensureSharedGeometries();
    var group = new THREE.Group();

    var shaft = new THREE.Mesh(g.umbrellaShaft, mats.darkTimberFrame);
    shaft.castShadow = true;
    group.add(shaft);

    var canopyGeo = isShabby
      ? (isOpen ? g.shabbyUmbrella : g.shabbyClosed)
      : (isOpen ? g.openUmbrella : g.closedUmbrella);
    var canopy = new THREE.Mesh(canopyGeo, clothMat);
    canopy.position.y = isOpen ? 0.52 : 0.16;
    if (isShabby) canopy.rotation.z = 0.11;
    canopy.castShadow = true;
    canopy.receiveShadow = true;
    group.add(canopy);

    var tipR = isShabby ? (isOpen ? 0.40 : 0.11) : (isOpen ? 0.555 : 0.125);
    var tipY = isOpen ? -0.01 : 0.04;
    for (var ri = 0; ri < 8; ri++) {
      var ang = (ri / 8) * Math.PI * 2;
      var bead = new THREE.Mesh(g.ribTipBead, mats.warmBrassMetal);
      var dy = isShabby && ri === 2 ? 0.08 : (isShabby && ri === 5 ? -0.09 : 0);
      bead.position.set(Math.cos(ang) * tipR, tipY + dy, Math.sin(ang) * tipR);
      canopy.add(bead);
    }

    var ferrule = new THREE.Mesh(g.umbrellaTip, mats.warmBrassMetal);
    ferrule.position.y = isOpen ? 0.82 : 0.99;
    group.add(ferrule);

    return group;
  }


  // 口紐で縛った小麦粉麻袋（素のカプセル楕円を排し、くびれ口・麻紐結び・上部の布ひだ耳を造形）
  function buildFlourSackProp(MAT, sackMat, tieMat, scale) {
    var sc = scale || 1.0;
    var grp = new THREE.Group();
    var pts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.18, 0.0),
      new THREE.Vector2(0.245, 0.06),
      new THREE.Vector2(0.255, 0.17),
      new THREE.Vector2(0.215, 0.29),
      new THREE.Vector2(0.135, 0.38),
      new THREE.Vector2(0.072, 0.435),
      new THREE.Vector2(0.118, 0.505),
      new THREE.Vector2(0.105, 0.545),
      new THREE.Vector2(0.001, 0.525)
    ];
    var geo = new THREE.LatheGeometry(pts, 20);
    var pos = geo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);
      var th = Math.atan2(z, x);
      var fold = y > 0.40 ? (1.0 + 0.22 * Math.sin(th * 5.0)) : (1.0 + 0.06 * Math.cos(th * 3.0 + y * 6.0));
      pos.setXYZ(i, x * fold * 1.06, y, z * fold * 0.88);
    }
    geo.computeVertexNormals();
    var body = new THREE.Mesh(geo, sackMat);
    body.castShadow = true;
    body.receiveShadow = true;
    grp.add(body);

    var tie = new THREE.Mesh(new THREE.TorusGeometry(0.076, 0.014, 8, 18), tieMat);
    tie.rotation.x = Math.PI * 0.5;
    tie.position.y = 0.435;
    grp.add(tie);

    grp.scale.setScalar(sc);
    return grp;
  }

  function buildBreadLootProp(mats, withWrap) {
    var g = ensureSharedGeometries();
    var group = new THREE.Group();

    if (withWrap) {
      var wrapPaper = new THREE.Mesh(
        createCapsuleLatheGeometry(0.068, 0.078, 0.16, 14, 3),
        mats.kraftPaperMat
      );
      wrapPaper.rotation.z = Math.PI * 0.46;
      wrapPaper.rotation.y = 0.22;
      wrapPaper.position.set(-0.02, 0.036, 0.01);
      wrapPaper.castShadow = true;
      group.add(wrapPaper);
    }

    var bag = new THREE.Mesh(g.baguette, mats.bakedBreadCrust);
    bag.rotation.y = 0.24;
    bag.position.set(0.02, 0.038, -0.015);
    bag.scale.setScalar(0.96);
    bag.castShadow = true;
    group.add(bag);

    var cro = new THREE.Mesh(g.croissant, mats.bakedBreadCrust);
    cro.position.set(0.03, 0.062, 0.068);
    cro.scale.setScalar(0.88);
    cro.castShadow = true;
    group.add(cro);

    return group;
  }

  function buildDetailedPigeon(mats, scale) {
    var pg = new THREE.Group();
    var sc = scale || 1.0;

    var body = new THREE.Mesh(createCapsuleLatheGeometry(0.072, 0.056, 0.13, 14, 4), mats.pigeonFeather);
    body.rotation.x = Math.PI * 0.44;
    body.position.set(0, 0.145, -0.01);
    body.castShadow = true;
    pg.add(body);

    var breast = new THREE.Mesh(new THREE.SphereGeometry(0.068, 14, 12), mats.pigeonNeckIridescent);
    breast.position.set(0, 0.175, 0.055);
    breast.scale.set(0.95, 1.08, 0.92);
    pg.add(breast);

    var head = new THREE.Mesh(new THREE.SphereGeometry(0.046, 14, 12), mats.pigeonFeather);
    head.position.set(0, 0.255, 0.095);
    head.castShadow = true;
    pg.add(head);

    var beak = new THREE.Mesh(new THREE.ConeGeometry(0.013, 0.042, 10), mats.wroughtIronDark);
    beak.rotation.x = Math.PI * 0.54;
    beak.position.set(0, 0.250, 0.148);
    pg.add(beak);

    for (var s = -1; s <= 1; s += 2) {
      var wing = new THREE.Mesh(createCapsuleLatheGeometry(0.036, 0.022, 0.13, 12, 4), mats.pigeonFeather);
      wing.position.set(s * 0.066, 0.152, -0.015);
      wing.rotation.set(Math.PI * 0.45, s * -0.14, s * 0.22);
      wing.scale.set(0.55, 1.0, 1.05);
      wing.castShadow = true;
      pg.add(wing);

      var leg = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.095, 8), mats.outrageRedCheek);
      leg.position.set(s * 0.028, 0.048, 0.01);
      pg.add(leg);
    }

    var tail = new THREE.Mesh(createBeveledSlabGeometry(0.075, 0.016, 0.12, 0.015, 0.004, 0.4), mats.wroughtIronDark);
    tail.position.set(0, 0.115, -0.125);
    tail.rotation.x = -0.22;
    tail.castShadow = true;
    pg.add(tail);

    pg.scale.setScalar(sc);
    return pg;
  }

  function buildCastIronStreetLamp(mats) {
    var lamp = new THREE.Group();
    var basePts = [
      new THREE.Vector2(0.001, 0),
      new THREE.Vector2(0.24, 0.0),
      new THREE.Vector2(0.22, 0.14),
      new THREE.Vector2(0.16, 0.28),
      new THREE.Vector2(0.17, 0.72),
      new THREE.Vector2(0.11, 0.86),
      new THREE.Vector2(0.075, 1.05),
      new THREE.Vector2(0.058, 3.18),
      new THREE.Vector2(0.10, 3.26),
      new THREE.Vector2(0.001, 3.30)
    ];
    var post = new THREE.Mesh(new THREE.LatheGeometry(basePts, 16), mats.wroughtIronDark);
    post.castShadow = true;
    post.receiveShadow = true;
    lamp.add(post);

    for (var s = -1; s <= 1; s += 2) {
      var scrollCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 2.86, 0),
        new THREE.Vector3(s * 0.15, 3.04, 0),
        new THREE.Vector3(s * 0.06, 3.23, 0)
      ]);
      lamp.add(new THREE.Mesh(new THREE.TubeGeometry(scrollCurve, 10, 0.015, 6, false), mats.wroughtIronDark));
    }

    var lanternY = 3.48;
    var lowerCup = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.08, 0.12, 6), mats.wroughtIronDark);
    lowerCup.position.y = lanternY - 0.16;
    lamp.add(lowerCup);

    var glassCage = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.14, 0.32, 6), mats.showcaseGlass);
    glassCage.position.y = lanternY + 0.04;
    lamp.add(glassCage);

    for (var fi = 0; fi < 6; fi++) {
      var fa = (fi / 6) * Math.PI * 2 + Math.PI / 6;
      var strut = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.34, 6), mats.wroughtIronDark);
      strut.position.set(Math.cos(fa) * 0.165, lanternY + 0.04, Math.sin(fa) * 0.165);
      lamp.add(strut);
    }

    var bulb = new THREE.Mesh(new THREE.SphereGeometry(0.068, 12, 10), mats.lanternBulbGlow);
    bulb.position.y = lanternY + 0.03;
    lamp.add(bulb);

    var hood = new THREE.Mesh(new THREE.ConeGeometry(0.23, 0.20, 6), mats.wroughtIronDark);
    hood.position.y = lanternY + 0.28;
    hood.castShadow = true;
    lamp.add(hood);

    var finial = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), mats.warmBrassMetal);
    finial.position.y = lanternY + 0.40;
    lamp.add(finial);

    return lamp;
  }

  /**
   * 【8名完全個別化】非円形楕円ロフト衣装 ＋ 2関節（肩→肘→手首）腕リグ ＋ 個別靴・下半身 ＋ 大型固有持ち物
   * - targetHeight (1.12m 〜 1.78m) と widthX / depthZ を正確に反映
   */
  function buildCharacterRig(mats, coatMat, profile) {
    var prof = profile || {};
    var g = ensureSharedGeometries();
    var rootGroup = new THREE.Group();

    // 基準リグ頭頂高 1.48m から targetHeight を精密算出
    var targetH = prof.targetHeight || 1.64;
    var baseRigH = 1.48;
    var scaleY = targetH / baseRigH;
    var widthX = prof.widthX || 1.0;
    var depthZ = prof.depthZ || 0.90;
    var bScale = [widthX * (prof.isChild ? 0.86 : 1.0), scaleY, depthZ * (prof.isChild ? 0.88 : 1.0)];

    var skinMat = prof.skinMat || mats.charSkinWarm;
    var hairMat = prof.hairMat || mats.charHairChestnut;
    var trouserMat = prof.trouserMat || mats.charTrousersWool;
    var shoeStyle = prof.shoeStyle || 'leather_dress';

    // 接地AO（胴体下 + 両足裏 + ステッキ等の追加接地AO対応）
    var aoBody = new THREE.Mesh(g.aoDisc, mats.contactShadowAO);
    aoBody.position.y = 0.010;
    aoBody.scale.set(0.86 * bScale[0], 1, 0.86 * bScale[2]);
    rootGroup.add(aoBody);

    var aoShoeL = new THREE.Mesh(g.aoDisc, mats.contactShadowAO);
    aoShoeL.position.set(-0.105 * bScale[0], 0.011, 0.03);
    aoShoeL.scale.set(0.28, 1, 0.34);
    rootGroup.add(aoShoeL);

    var aoShoeR = new THREE.Mesh(g.aoDisc, mats.contactShadowAO);
    aoShoeR.position.set(0.105 * bScale[0], 0.011, 0.03);
    aoShoeR.scale.set(0.28, 1, 0.34);
    rootGroup.add(aoShoeR);

    var aoCaneTip = null;
    if (prof.propType === 'cane_and_handbag') {
      aoCaneTip = new THREE.Mesh(g.aoDisc, mats.contactShadowAO);
      aoCaneTip.position.set(0.26, 0.011, 0.34);
      aoCaneTip.scale.set(0.18, 1, 0.18);
      rootGroup.add(aoCaneTip);
    }

    var scaleGroup = new THREE.Group();
    scaleGroup.scale.set(bScale[0], bScale[1], bScale[2]);
    rootGroup.add(scaleGroup);

    var bodyPivot = new THREE.Group();
    scaleGroup.add(bodyPivot);

    // --- 個別化された下半身（スラックス色・チノパン・ロングスカート）＆ 靴（黄色ゴム長靴・白ソールスニーカー・ヒールブーツ・革靴） ---
    function createCustomLeg(sideSign) {
      var hipPivot = new THREE.Group();
      hipPivot.position.set(sideSign * 0.105, 0.38, 0);

      if (shoeStyle === 'yellow_rainboot') {
        // 主人公：太ももズボン + マスタード黄色の艶ゴム長靴（シャフト高 0.19m）
        var upperLeg = new THREE.Mesh(createCapsuleLatheGeometry(0.052, 0.060, 0.14, 14, 4), trouserMat);
        upperLeg.position.y = -0.08;
        upperLeg.castShadow = true;
        hipPivot.add(upperLeg);

        var bootGrp = new THREE.Group();
        bootGrp.position.set(0, -0.31, 0.028);

        var bootShaft = new THREE.Mesh(g.bootShaft, mats.yellowRubberBoot);
        bootShaft.position.set(0, 0.095, -0.022);
        bootShaft.castShadow = true;
        bootGrp.add(bootShaft);

        var bootRim = new THREE.Mesh(new THREE.TorusGeometry(0.063, 0.008, 8, 16), mats.yellowRubberBoot);
        bootRim.rotation.x = Math.PI * 0.5;
        bootRim.position.set(0, 0.18, -0.022);
        bootGrp.add(bootRim);

        var bootFoot = new THREE.Mesh(g.shoeUpper, mats.yellowRubberBoot);
        bootFoot.rotation.x = Math.PI * 0.5;
        bootFoot.scale.set(1.04, 1.04, 0.94);
        bootFoot.castShadow = true;
        bootGrp.add(bootFoot);

        var lugSole = new THREE.Mesh(g.shoeSole, mats.wroughtIronDark);
        lugSole.position.set(0, -0.058, 0.005);
        bootGrp.add(lugSole);

        hipPivot.add(bootGrp);
      } else {
        var trouser = new THREE.Mesh(g.leg, trouserMat);
        trouser.position.y = -0.145;
        trouser.castShadow = true;
        trouser.receiveShadow = true;
        hipPivot.add(trouser);

        var shoeGrp = new THREE.Group();
        shoeGrp.position.set(0, -0.31, 0.032);

        var upperMat =
          shoeStyle === 'black_oxford' ? mats.blackLeatherShoe :
          shoeStyle === 'sneaker_whitesole' ? mats.adultNavyWool :
          shoeStyle === 'work_boot' ? mats.camelLeatherMat :
          mats.charLeatherShoe;

        var upper = new THREE.Mesh(g.shoeUpper, upperMat);
        upper.rotation.x = Math.PI * 0.5;
        upper.scale.set(0.96, 1.0, shoeStyle === 'heeled_boot' ? 0.96 : 0.86);
        upper.castShadow = true;
        shoeGrp.add(upper);

        if (shoeStyle === 'heeled_boot' || shoeStyle === 'work_boot') {
          var ankleCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.055, 0.09, 14), upperMat);
          ankleCuff.position.set(0, 0.045, -0.025);
          shoeGrp.add(ankleCuff);
        }

        var soleMat = shoeStyle === 'sneaker_whitesole' ? mats.whiteRubberSole : mats.wroughtIronDark;
        var welt = new THREE.Mesh(g.shoeSole, soleMat);
        welt.position.set(0, -0.058, 0.004);
        if (shoeStyle === 'sneaker_whitesole') welt.scale.set(1.05, 1.45, 1.04);
        shoeGrp.add(welt);

        if (shoeStyle === 'heeled_boot') {
          var heelBlock = new THREE.Mesh(createBeveledSlabGeometry(0.082, 0.042, 0.065, 0.01, 0.004, 0.3), mats.wroughtIronDark);
          heelBlock.position.set(0, -0.052, -0.055);
          shoeGrp.add(heelBlock);
        }

        hipPivot.add(shoeGrp);
      }

      bodyPivot.add(hipPivot);
      return hipPivot;
    }

    var legL = createCustomLeg(-1);
    var legR = createCustomLeg(1);

    // --- 非円形（楕円ロフト）衣装造形 ---
    var style = prof.garmentStyle || 'classic_coat';
    var coatGeo;
    var coatY = 0.33;
    var shoulderHalfX = 0.24;

    if (style === 'short_jacket') {
      // 青年：広肩・細腰のショート丈ブルゾン + 明るいサンドベージュチノパンの腰部露出
      var hipChino = new THREE.Mesh(
        createEllipticalGarmentGeometry({
          rxHem: 0.195, rzHem: 0.150, rxWaist: 0.185, rzWaist: 0.145, rxShoulder: 0.19, rzShoulder: 0.145,
          height: 0.28, flare: 0.6, seamDepth: 0.005, drapeAmp: 0.004
        }),
        trouserMat
      );
      hipChino.position.y = 0.33;
      hipChino.castShadow = true;
      bodyPivot.add(hipChino);

      coatGeo = createEllipticalGarmentGeometry({
        rxHem: 0.215, rzHem: 0.165, rxWaist: 0.210, rzWaist: 0.160, rxShoulder: 0.268, rzShoulder: 0.175,
        height: 0.50, flare: 0.55, seamDepth: 0.012, drapeAmp: 0.008
      });
      coatY = 0.56;
      shoulderHalfX = 0.262;
    } else if (style === 'flare_cape') {
      // 主人公：三角形に広がる撥水フレアレインケープ
      coatGeo = createEllipticalGarmentGeometry({
        rxHem: 0.365, rzHem: 0.305, rxWaist: 0.235, rzWaist: 0.195, rxShoulder: 0.225, rzShoulder: 0.175,
        height: 0.72, flare: 0.92, seamDepth: 0.010, drapeAmp: 0.022
      });
      coatY = 0.33;
      shoulderHalfX = 0.225;
    } else if (style === 'long_trench') {
      // 先頭紳士・エレベーター乗客：縦長シャープな楕円ロングトレンチ（背面ベントスリット付き）
      coatGeo = createEllipticalGarmentGeometry({
        rxHem: 0.265, rzHem: 0.195, rxWaist: 0.190, rzWaist: 0.145, rxShoulder: 0.238, rzShoulder: 0.162,
        height: 0.82, flare: 0.72, seamDepth: 0.013, drapeAmp: 0.012, hasVent: true
      });
      coatY = 0.24;
      shoulderHalfX = 0.238;
    } else if (style === 'aline_plump') {
      // 2番目マダム：ゆったりふくよかなAラインケープコート
      coatGeo = createEllipticalGarmentGeometry({
        rxHem: 0.360, rzHem: 0.295, rxWaist: 0.260, rzWaist: 0.225, rxShoulder: 0.245, rzShoulder: 0.195,
        height: 0.74, flare: 0.95, bellyFront: 0.032, seamDepth: 0.011, drapeAmp: 0.018
      });
      coatY = 0.31;
      shoulderHalfX = 0.248;
    } else if (style === 'cape_midi') {
      // 4番目年配女性：足首まで届く16ひだプリーツロングスカート + 葡萄色ミディコート + レース襟ケープ
      var pleatedSkirt = new THREE.Mesh(
        createEllipticalGarmentGeometry({
          rxHem: 0.335, rzHem: 0.275, rxWaist: 0.235, rzWaist: 0.195, rxShoulder: 0.225, rzShoulder: 0.185,
          height: 0.38, flare: 0.95, pleats: 16, seamDepth: 0, drapeAmp: 0.015
        }),
        mats.pleatedSkirtWool
      );
      pleatedSkirt.position.y = 0.11;
      pleatedSkirt.castShadow = true;
      pleatedSkirt.receiveShadow = true;
      bodyPivot.add(pleatedSkirt);

      coatGeo = createEllipticalGarmentGeometry({
        rxHem: 0.285, rzHem: 0.230, rxWaist: 0.220, rzWaist: 0.185, rxShoulder: 0.225, rzShoulder: 0.180,
        height: 0.62, flare: 0.85, backStoop: 0.036, seamDepth: 0.010, drapeAmp: 0.012
      });
      coatY = 0.43;
      shoulderHalfX = 0.225;

      var laceCape = new THREE.Mesh(
        createEllipticalGarmentGeometry({
          rxHem: 0.285, rzHem: 0.235, rxWaist: 0.250, rzWaist: 0.205, rxShoulder: 0.215, rzShoulder: 0.175,
          height: 0.20, flare: 1.0, pleats: 18, seamDepth: 0.006, drapeAmp: 0.01
        }),
        mats.charKnitCream
      );
      laceCape.position.y = 0.86;
      laceCape.castShadow = true;
      bodyPivot.add(laceCape);
    } else if (style === 'parka_mid') {
      // 散歩客：軽快なミドル丈パーカ + ライトグレー細身パンツ露出
      var hipPants2 = new THREE.Mesh(
        createEllipticalGarmentGeometry({
          rxHem: 0.195, rzHem: 0.150, rxWaist: 0.195, rzWaist: 0.150, rxShoulder: 0.195, rzShoulder: 0.150,
          height: 0.22, flare: 0.5, seamDepth: 0.004, drapeAmp: 0.004
        }),
        trouserMat
      );
      hipPants2.position.y = 0.32;
      bodyPivot.add(hipPants2);

      coatGeo = createEllipticalGarmentGeometry({
        rxHem: 0.250, rzHem: 0.185, rxWaist: 0.218, rzWaist: 0.165, rxShoulder: 0.245, rzShoulder: 0.172,
        height: 0.58, flare: 0.62, seamDepth: 0.011, drapeAmp: 0.009
      });
      coatY = 0.47;
      shoulderHalfX = 0.245;
    } else {
      // 傘の持ち主：胸板と腹が厚いダブルブレストコート
      coatGeo = createEllipticalGarmentGeometry({
        rxHem: 0.285, rzHem: 0.235, rxWaist: 0.235, rzWaist: 0.215, rxShoulder: 0.252, rzShoulder: 0.195,
        height: 0.75, flare: 0.75, bellyFront: 0.048, seamDepth: 0.014, drapeAmp: 0.010, hasVent: true
      });
      coatY = 0.31;
      shoulderHalfX = 0.250;
    }

    var coat = new THREE.Mesh(coatGeo, coatMat);
    coat.position.y = coatY;
    coat.castShadow = true;
    coat.receiveShadow = true;
    bodyPivot.add(coat);

    // ベルト（楕円トルソー合わせた偏平トーラス）
    if (prof.hasBelt) {
      var belt = new THREE.Mesh(new THREE.TorusGeometry(0.195, 0.020, 10, 24), coatMat);
      belt.rotation.x = Math.PI * 0.5;
      belt.scale.set(1.04, 0.80, 1.0);
      belt.position.y = 0.72;
      bodyPivot.add(belt);

      var buckle = new THREE.Mesh(createBeveledSlabGeometry(0.055, 0.048, 0.022, 0.008, 0.004, 0.3), mats.warmBrassMetal);
      buckle.position.set(0, 0.72, 0.168);
      bodyPivot.add(buckle);
    }

    // 襟・マフラー・ショール・フード
    var collarType = prof.collarType || 'lapel';
    if (collarType === 'scarf' || collarType === 'shawl') {
      var scarfMat = prof.scarfMat || mats.charKnitCream;
      var scarfRing = new THREE.Mesh(
        new THREE.TorusGeometry(collarType === 'shawl' ? 0.180 : 0.145, collarType === 'shawl' ? 0.054 : 0.042, 12, 22),
        scarfMat
      );
      scarfRing.rotation.x = Math.PI * 0.5 + 0.12;
      scarfRing.scale.set(1.05, 0.88, 1.0);
      scarfRing.position.set(0, 1.03, 0.01);
      scarfRing.castShadow = true;
      bodyPivot.add(scarfRing);

      var scarfTail = new THREE.Mesh(createBeveledSlabGeometry(0.085, 0.24, 0.032, 0.02, 0.008, 0.4), scarfMat);
      scarfTail.position.set(0.068, 0.89, 0.175);
      scarfTail.rotation.set(-0.22, 0.1, -0.14);
      bodyPivot.add(scarfTail);
    } else if (collarType === 'hood') {
      var hoodRing = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.048, 12, 20, Math.PI * 1.38), coatMat);
      hoodRing.rotation.set(Math.PI * 0.5 - 0.30, 0, Math.PI * 0.81);
      hoodRing.position.set(0, 1.05, -0.025);
      bodyPivot.add(hoodRing);
    } else {
      for (var ls = -1; ls <= 1; ls += 2) {
        var lapel = new THREE.Mesh(createBeveledSlabGeometry(0.075, 0.19, 0.024, 0.012, 0.005, 0.4), coatMat);
        lapel.position.set(ls * 0.062, 0.95, 0.155);
        lapel.rotation.set(-0.24, ls * 0.25, ls * -0.28);
        bodyPivot.add(lapel);
      }
    }

    // 前立てボタン
    var btnMat = prof.buttonMat || mats.wroughtIronDark;
    if (prof.buttonStyle === 'toggles') {
      for (var ti = 0; ti < 3; ti++) {
        var tog = new THREE.Mesh(g.coatToggle, mats.darkTimberFrame);
        tog.rotation.z = Math.PI * 0.5;
        tog.position.set(0, 0.88 - ti * 0.12, 0.195 + ti * 0.024);
        bodyPivot.add(tog);
      }
    } else if (prof.buttonStyle === 'double_brass') {
      for (var dbi = 0; dbi < 3; dbi++) {
        for (var dbs = -1; dbs <= 1; dbs += 2) {
          var db = new THREE.Mesh(g.coatButton, mats.warmBrassMetal);
          db.position.set(dbs * 0.056, 0.88 - dbi * 0.11, 0.215 + dbi * 0.014);
          bodyPivot.add(db);
        }
      }
    } else {
      var bCnt = style === 'short_jacket' ? 3 : 4;
      var topY = style === 'short_jacket' ? 0.92 : 0.90;
      var baseZBtn = style === 'long_trench' ? 0.162 : 0.175;
      for (var bi = 0; bi < bCnt; bi++) {
        var bt = new THREE.Mesh(g.coatButton, btnMat);
        bt.position.set(0, topY - bi * 0.105, baseZBtn + bi * 0.008);
        bodyPivot.add(bt);
      }
    }

    // --- 【2関節腕リグ】肩 armPivot -> 上腕(0.15m) -> 肘 elbowPivot -> 前腕(0.14m) -> 手首 wristGroup + ミトン手 ---
    function createTwoJointArm(sideSign) {
      var shoulderPivot = new THREE.Group();
      shoulderPivot.position.set(sideSign * shoulderHalfX, 0.97, 0);

      var upperSleeve = new THREE.Mesh(g.upperArm, coatMat);
      upperSleeve.position.y = -0.075;
      upperSleeve.castShadow = true;
      shoulderPivot.add(upperSleeve);

      var elbowPivot = new THREE.Group();
      elbowPivot.position.set(0, -0.15, 0);
      shoulderPivot.add(elbowPivot);

      var elbowBall = new THREE.Mesh(g.elbowJoint, coatMat);
      elbowPivot.add(elbowBall);

      var foreSleeve = new THREE.Mesh(g.foreArm, coatMat);
      foreSleeve.position.y = -0.072;
      foreSleeve.castShadow = true;
      elbowPivot.add(foreSleeve);

      var wristGroup = new THREE.Group();
      wristGroup.position.set(0, -0.145, 0);
      elbowPivot.add(wristGroup);

      var hand = new THREE.Mesh(g.handMitten, skinMat);
      hand.position.set(0, -0.032, 0.010);
      hand.scale.set(0.88, 1.06, 0.95);
      hand.castShadow = true;
      wristGroup.add(hand);

      var thumb = new THREE.Mesh(g.handThumb, skinMat);
      thumb.position.set(-sideSign * 0.030, -0.018, 0.034);
      wristGroup.add(thumb);

      bodyPivot.add(shoulderPivot);
      return { shoulder: shoulderPivot, elbow: elbowPivot, wrist: wristGroup };
    }

    var armL = createTwoJointArm(-1);
    var armR = createTwoJointArm(1);

    // --- 首 ＋ 頭部（子ども頭身の場合は headScale = 1.08〜1.14 で明確な幼児・子ども頭身に） ---
    var neckMesh = new THREE.Mesh(g.neck, skinMat);
    neckMesh.position.set(0, 1.07, 0);
    bodyPivot.add(neckMesh);

    var headPivot = new THREE.Group();
    headPivot.position.set(0, 1.26, 0);
    if (prof.headScale) {
      headPivot.scale.setScalar(prof.headScale);
    }
    bodyPivot.add(headPivot);

    var head = new THREE.Mesh(g.headEgg, skinMat);
    head.castShadow = true;
    headPivot.add(head);

    var nose = new THREE.Mesh(g.nose, skinMat);
    nose.position.set(0, -0.012, 0.194);
    nose.scale.set(0.85, 0.95, 1.22);
    headPivot.add(nose);

    for (var es = -1; es <= 1; es += 2) {
      var ear = new THREE.Mesh(g.ear, skinMat);
      ear.position.set(es * 0.190, -0.005, -0.01);
      ear.scale.set(0.48, 1.05, 0.78);
      headPivot.add(ear);
    }

    var eyeScale = prof.eyeScale || 1.0;
    var eyeL = new THREE.Mesh(g.eyeWhite, mats.charEyeSclera);
    eyeL.position.set(-0.070, 0.022, 0.172);
    eyeL.scale.setScalar(eyeScale);
    headPivot.add(eyeL);
    var pupilL = new THREE.Mesh(g.eyePupil, mats.charEyePupil);
    pupilL.position.set(0, 0, 0.023);
    eyeL.add(pupilL);

    var eyeR = new THREE.Mesh(g.eyeWhite, mats.charEyeSclera);
    eyeR.position.set(0.070, 0.022, 0.172);
    eyeR.scale.setScalar(eyeScale);
    headPivot.add(eyeR);
    var pupilR = new THREE.Mesh(g.eyePupil, mats.charEyePupil);
    pupilR.position.set(0, 0, 0.023);
    eyeR.add(pupilR);

    var browScale = prof.thickBrows ? 1.32 : 1.0;
    var browL = new THREE.Mesh(g.brow, hairMat);
    browL.position.set(-0.072, 0.084, 0.178);
    browL.rotation.z = Math.PI * 0.5;
    browL.scale.setScalar(browScale);
    headPivot.add(browL);

    var browR = new THREE.Mesh(g.brow, hairMat);
    browR.position.set(0.072, 0.084, 0.178);
    browR.rotation.z = Math.PI * 0.5;
    browR.scale.setScalar(browScale);
    headPivot.add(browR);

    // --- 髪型・帽子・眼鏡・口髭 ---
    var headStyle = prof.headwear || 'beret';
    if (headStyle === 'coral_beret') {
      var beret = new THREE.Mesh(g.beret, mats.protagonistCoralCloth);
      beret.position.set(0.025, 0.145, -0.015);
      beret.rotation.set(-0.14, 0, -0.18);
      beret.castShadow = true;
      headPivot.add(beret);

      var pip = new THREE.Mesh(createCapsuleLatheGeometry(0.010, 0.010, 0.032, 8, 3), mats.protagonistCoralCloth);
      pip.position.set(0.04, 0.21, -0.02);
      pip.rotation.z = -0.2;
      headPivot.add(pip);

      var bang = new THREE.Mesh(createCapsuleLatheGeometry(0.036, 0.024, 0.11, 12, 4), hairMat);
      bang.position.set(-0.04, 0.115, 0.145);
      bang.rotation.set(0.2, 0.2, 1.32);
      headPivot.add(bang);
    } else if (headStyle === 'fedora') {
      var templeHair = new THREE.Mesh(new THREE.SphereGeometry(0.192, 18, 12, 0, Math.PI * 2, 0.35, 1.35), hairMat);
      templeHair.position.set(0, 0.01, -0.015);
      headPivot.add(templeHair);

      var brim = new THREE.Mesh(new THREE.CylinderGeometry(0.295, 0.305, 0.018, 26), coatMat);
      brim.position.set(0, 0.125, 0.005);
      brim.rotation.x = -0.06;
      brim.castShadow = true;
      headPivot.add(brim);

      var crown = new THREE.Mesh(createCapsuleLatheGeometry(0.165, 0.142, 0.11, 22, 4), coatMat);
      crown.position.set(0, 0.195, -0.005);
      crown.rotation.x = -0.06;
      crown.castShadow = true;
      headPivot.add(crown);

      var ribbon = new THREE.Mesh(new THREE.CylinderGeometry(0.168, 0.170, 0.028, 22), mats.warmBrassMetal);
      ribbon.position.set(0, 0.145, 0);
      ribbon.rotation.x = -0.06;
      headPivot.add(ribbon);
    } else if (headStyle === 'chignon') {
      var skullHair = new THREE.Mesh(new THREE.SphereGeometry(0.204, 20, 16), hairMat);
      skullHair.position.set(0, 0.032, -0.022);
      headPivot.add(skullHair);

      var bun = new THREE.Mesh(new THREE.SphereGeometry(0.102, 18, 14), hairMat);
      bun.position.set(0, 0.235, -0.080);
      bun.castShadow = true;
      headPivot.add(bun);

      var softBang = new THREE.Mesh(createCapsuleLatheGeometry(0.042, 0.034, 0.14, 14, 4), hairMat);
      softBang.position.set(0, 0.125, 0.135);
      softBang.rotation.z = Math.PI * 0.5;
      headPivot.add(softBang);
    } else if (headStyle === 'curly_cluster') {
      var curlCoords = [
        [0, 0.195, 0.03, 0.088], [-0.105, 0.172, 0.04, 0.078], [0.105, 0.172, 0.04, 0.078],
        [-0.150, 0.105, -0.02, 0.076], [0.150, 0.105, -0.02, 0.076], [0, 0.182, -0.09, 0.088],
        [-0.095, 0.125, -0.11, 0.080], [0.095, 0.125, -0.11, 0.080], [0, 0.065, -0.145, 0.080]
      ];
      for (var ci = 0; ci < curlCoords.length; ci++) {
        var cc = curlCoords[ci];
        var curl = new THREE.Mesh(new THREE.SphereGeometry(cc[3], 14, 12), hairMat);
        curl.position.set(cc[0], cc[1], cc[2]);
        curl.castShadow = true;
        headPivot.add(curl);
      }
    } else if (headStyle === 'silver_bob') {
      var bobBack = new THREE.Mesh(new THREE.SphereGeometry(0.214, 20, 16), hairMat);
      bobBack.position.set(0, 0.03, -0.03);
      bobBack.castShadow = true;
      headPivot.add(bobBack);

      for (var bs = -1; bs <= 1; bs += 2) {
        var sideBob = new THREE.Mesh(createCapsuleLatheGeometry(0.070, 0.056, 0.145, 14, 4), hairMat);
        sideBob.position.set(bs * 0.155, -0.015, 0.015);
        sideBob.rotation.z = bs * 0.16;
        headPivot.add(sideBob);
      }
    } else if (headStyle === 'parted_mustache') {
      var capHair = new THREE.Mesh(new THREE.SphereGeometry(0.204, 20, 14), hairMat);
      capHair.position.set(0, 0.04, -0.02);
      capHair.scale.set(1.0, 0.96, 1.0);
      headPivot.add(capHair);

      var sweep = new THREE.Mesh(createCapsuleLatheGeometry(0.046, 0.028, 0.15, 14, 4), hairMat);
      sweep.position.set(0.025, 0.155, 0.105);
      sweep.rotation.set(0.25, -0.18, 1.38);
      headPivot.add(sweep);

      for (var ms = -1; ms <= 1; ms += 2) {
        var stache = new THREE.Mesh(createCapsuleLatheGeometry(0.020, 0.011, 0.058, 10, 4), hairMat);
        stache.position.set(ms * 0.040, -0.052, 0.186);
        stache.rotation.z = Math.PI * 0.5 + ms * 0.22;
        headPivot.add(stache);
      }
    } else if (headStyle === 'tousled_blonde') {
      var baseBlonde = new THREE.Mesh(new THREE.SphereGeometry(0.205, 18, 14), hairMat);
      baseBlonde.position.set(0, 0.042, -0.022);
      headPivot.add(baseBlonde);

      var tufts = [[-0.06, 0.18, 0.08, 0.3], [0.05, 0.19, 0.06, -0.25], [0.0, 0.18, -0.06, 0.1]];
      for (var tfi = 0; tfi < tufts.length; tfi++) {
        var tf = new THREE.Mesh(createCapsuleLatheGeometry(0.048, 0.026, 0.09, 12, 4), hairMat);
        tf.position.set(tufts[tfi][0], tufts[tfi][1], tufts[tfi][2]);
        tf.rotation.set(0.35, 0, tufts[tfi][3]);
        headPivot.add(tf);
      }
    } else if (headStyle === 'flat_cap') {
      var backHair = new THREE.Mesh(new THREE.SphereGeometry(0.195, 16, 12), hairMat);
      backHair.position.set(0, 0.02, -0.025);
      headPivot.add(backHair);

      var capBody = new THREE.Mesh(createCapsuleLatheGeometry(0.198, 0.168, 0.058, 22, 4), mats.charTweedCap);
      capBody.position.set(0, 0.155, 0.01);
      capBody.scale.set(0.95, 0.85, 1.14);
      capBody.rotation.x = 0.08;
      capBody.castShadow = true;
      headPivot.add(capBody);

      var visor = new THREE.Mesh(createBeveledSlabGeometry(0.23, 0.016, 0.115, 0.04, 0.004, 0.4), mats.charTweedCap);
      visor.position.set(0, 0.128, 0.168);
      visor.rotation.x = 0.16;
      headPivot.add(visor);
    }

    if (prof.glasses) {
      var gMat = prof.glasses === 'brass' ? mats.warmBrassMetal : mats.wroughtIronDark;
      var rimGeo = new THREE.TorusGeometry(0.040, 0.0048, 8, 20);
      for (var gs = -1; gs <= 1; gs += 2) {
        var rim = new THREE.Mesh(rimGeo, gMat);
        rim.position.set(gs * 0.070, 0.022, 0.194);
        headPivot.add(rim);
      }
      var bridge = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.058, 6), gMat);
      bridge.rotation.z = Math.PI * 0.5;
      bridge.position.set(0, 0.026, 0.196);
      headPivot.add(bridge);
    }

    // =======================================================================
    // シルエットを大きく崩す8名それぞれの大型固有持ち物（カメラ距離15mで一目で識別可能）
    // =======================================================================
    var cafeCupWorldAnchor = null;

    if (prof.propType === 'newspaper_and_watch') {
      // 1. 先頭紳士：左脇から白く大きく突き出る朝刊ロール紙 (長さ0.42m、径0.058m) + 右手の真鍮懐中時計と鎖
      var newsGrp = new THREE.Group();
      newsGrp.position.set(-0.045, -0.05, 0.06);
      newsGrp.rotation.set(0.32, 0.18, -0.46);
      var rollOuter = new THREE.Mesh(new THREE.CylinderGeometry(0.029, 0.031, 0.42, 16), mats.cleanPaperWhite);
      rollOuter.rotation.x = Math.PI * 0.5;
      rollOuter.castShadow = true;
      newsGrp.add(rollOuter);
      var rollInner = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.43, 12), mats.lightGreySlacks);
      rollInner.rotation.x = Math.PI * 0.5;
      newsGrp.add(rollInner);
      var printBand = new THREE.Mesh(new THREE.CylinderGeometry(0.0305, 0.0305, 0.12, 16), mats.sandChinoMat);
      printBand.rotation.x = Math.PI * 0.5;
      printBand.position.z = 0.05;
      newsGrp.add(printBand);
      armL.elbow.add(newsGrp);

      var watchGrp = new THREE.Group();
      watchGrp.position.set(0.0, -0.045, 0.045);
      var watchCase = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.014, 16), mats.warmBrassMetal);
      watchCase.rotation.x = Math.PI * 0.32;
      watchGrp.add(watchCase);
      var watchFace = new THREE.Mesh(new THREE.CircleGeometry(0.028, 14), mats.cleanPaperWhite);
      watchFace.rotation.x = -Math.PI * 0.18;
      watchFace.position.set(0, 0.008, 0.002);
      watchGrp.add(watchFace);
      var chainCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, -0.01),
        new THREE.Vector3(-0.04, -0.08, -0.03),
        new THREE.Vector3(-0.08, -0.03, -0.06)
      ]);
      watchGrp.add(new THREE.Mesh(new THREE.TubeGeometry(chainCurve, 10, 0.004, 6, false), mats.warmBrassMetal));
      armR.wrist.add(watchGrp);
    } else if (prof.propType === 'marche_basket_full') {
      // 2. 2番目マダム：大型籐編みマルシェかご (幅0.36m × 高さ0.24m) + 飛び出すバゲット2本・赤リンゴ2個・緑葉野菜
      var basketGrp = new THREE.Group();
      basketGrp.position.set(-0.05, -0.08, 0.05);

      var bPts = [
        new THREE.Vector2(0.001, 0),
        new THREE.Vector2(0.115, 0),
        new THREE.Vector2(0.175, 0.23),
        new THREE.Vector2(0.162, 0.235),
        new THREE.Vector2(0.105, 0.016),
        new THREE.Vector2(0.001, 0.016)
      ];
      var bBody = new THREE.Mesh(new THREE.LatheGeometry(bPts, 20), mats.rattanBasketMat);
      bBody.scale.set(1.04, 1.0, 0.80);
      bBody.position.y = -0.22;
      bBody.castShadow = true;
      basketGrp.add(bBody);

      var bRim = new THREE.Mesh(new THREE.TorusGeometry(0.170, 0.014, 8, 20), mats.rattanBasketMat);
      bRim.rotation.x = Math.PI * 0.5;
      bRim.scale.set(1.04, 0.80, 1.0);
      bRim.position.y = 0.01;
      basketGrp.add(bRim);

      var bHandle = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.014, 8, 18, Math.PI), mats.rattanBasketMat);
      bHandle.position.y = 0.01;
      basketGrp.add(bHandle);

      // かごから斜め上に大きく飛び出すバゲット2本
      for (var mbi = 0; mbi < 2; mbi++) {
        var mBag = new THREE.Mesh(g.baguette, mats.bakedBreadCrust);
        mBag.scale.setScalar(0.92);
        mBag.position.set(-0.06 + mbi * 0.09, 0.04 + mbi * 0.02, 0.02 - mbi * 0.03);
        mBag.rotation.set(0.35, 0.2 * mbi, 1.12 - mbi * 0.24);
        mBag.castShadow = true;
        basketGrp.add(mBag);
      }
      // 赤リンゴ2個
      for (var api = 0; api < 2; api++) {
        var apple = new THREE.Mesh(new THREE.SphereGeometry(0.044, 12, 10), mats.glossyAppleRed);
        apple.position.set(0.05 + api * 0.06, 0.01, 0.04 - api * 0.05);
        basketGrp.add(apple);
      }
      // 緑の葉野菜房
      var greens = new THREE.Mesh(createHedgeFineLeafGeometry(), mats.freshLeafGreen);
      greens.scale.set(0.62, 0.72, 0.55);
      greens.position.set(-0.08, 0.025, -0.03);
      basketGrp.add(greens);

      armL.elbow.add(basketGrp);
    } else if (prof.propType === 'backpack_and_book') {
      // 3. 3番目青年：背中の大型濃紺キャンバスバックパック (0.30×0.36×0.15m) + 両手元の見開きガイド本 (0.28×0.21m)
      var packGrp = new THREE.Group();
      packGrp.position.set(0, 0.80, -0.22);
      var packMain = new THREE.Mesh(createBeveledSlabGeometry(0.30, 0.36, 0.15, 0.05, 0.02, 0.6), mats.adultNavyWool);
      packMain.castShadow = true;
      packGrp.add(packMain);

      var packPocket = new THREE.Mesh(createBeveledSlabGeometry(0.24, 0.16, 0.05, 0.03, 0.01, 0.4), mats.adultNavyWool);
      packPocket.position.set(0, -0.07, -0.085);
      packGrp.add(packPocket);

      var packFlap = new THREE.Mesh(createBeveledSlabGeometry(0.29, 0.10, 0.16, 0.04, 0.015, 0.5), mats.camelLeatherMat);
      packFlap.position.set(0, 0.15, -0.005);
      packGrp.add(packFlap);

      for (var pst = -1; pst <= 1; pst += 2) {
        var lStrap = new THREE.Mesh(createBeveledSlabGeometry(0.028, 0.22, 0.018, 0.005, 0.003, 0.3), mats.camelLeatherMat);
        lStrap.position.set(pst * 0.075, 0.04, -0.082);
        packGrp.add(lStrap);
        var pBuckle = new THREE.Mesh(createBeveledSlabGeometry(0.036, 0.024, 0.022, 0.004, 0.002, 0.2), mats.warmBrassMetal);
        pBuckle.position.set(pst * 0.075, -0.03, -0.086);
        packGrp.add(pBuckle);

        var shStrap = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.018, 8, 18, Math.PI * 1.15), mats.camelLeatherMat);
        shStrap.rotation.y = Math.PI * 0.5;
        shStrap.position.set(pst * 0.11, 0.05, 0.14);
        packGrp.add(shStrap);
      }
      bodyPivot.add(packGrp);

      // 胸元の明るいクリーム紙面の見開きガイド本 (0.28 × 0.21m)
      var bookGrp = new THREE.Group();
      bookGrp.position.set(0.10, -0.02, 0.075);
      bookGrp.rotation.set(-0.55, -0.22, 0.14);
      for (var pgS = -1; pgS <= 1; pgS += 2) {
        var coverLeaf = new THREE.Mesh(createBeveledSlabGeometry(0.145, 0.21, 0.014, 0.008, 0.003, 0.4), mats.protagonistCoralCloth);
        coverLeaf.position.set(pgS * 0.068, 0, 0);
        coverLeaf.rotation.y = pgS * -0.26;
        coverLeaf.castShadow = true;
        bookGrp.add(coverLeaf);

        var pageLeaf = new THREE.Mesh(createBeveledSlabGeometry(0.136, 0.198, 0.016, 0.006, 0.003, 0.4), mats.cleanPaperWhite);
        pageLeaf.position.set(pgS * 0.065, 0, 0.010);
        pageLeaf.rotation.y = pgS * -0.26;
        bookGrp.add(pageLeaf);
      }
      armL.wrist.add(bookGrp);
    } else if (prof.propType === 'cane_and_handbag') {
      // 4. 4番目年配女性：右手で地面に突く曲木ステッキ (長さ0.84m) + 左手のローズベージュ布ハンドバッグ
      var caneGrp = new THREE.Group();
      caneGrp.position.set(0.01, -0.02, 0.03);
      var caneCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, -0.68, 0.10),
        new THREE.Vector3(0, -0.10, 0.02),
        new THREE.Vector3(0, 0.04, 0.0),
        new THREE.Vector3(0, 0.07, -0.045),
        new THREE.Vector3(0, 0.02, -0.085)
      ]);
      var caneMesh = new THREE.Mesh(new THREE.TubeGeometry(caneCurve, 18, 0.015, 8, false), mats.darkTimberFrame);
      caneMesh.castShadow = true;
      caneGrp.add(caneMesh);
      var caneCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.03, 10), mats.warmBrassMetal);
      caneCollar.position.set(0, -0.02, 0.008);
      caneGrp.add(caneCollar);
      var caneRubber = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.022, 0.04, 10), mats.wroughtIronDark);
      caneRubber.position.set(0, -0.68, 0.10);
      caneGrp.add(caneRubber);
      armR.wrist.add(caneGrp);

      var hBagGrp = new THREE.Group();
      hBagGrp.position.set(-0.03, -0.14, 0.03);
      var hBagBody = new THREE.Mesh(createBeveledSlabGeometry(0.09, 0.19, 0.24, 0.03, 0.012, 0.4), mats.roseBeigeBagMat);
      hBagBody.castShadow = true;
      hBagGrp.add(hBagBody);
      var hBagClasp = new THREE.Mesh(new THREE.SphereGeometry(0.016, 10, 8), mats.warmBrassMetal);
      hBagClasp.position.y = 0.105;
      hBagGrp.add(hBagClasp);
      var hBagStrap = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.010, 8, 16, Math.PI), mats.camelLeatherMat);
      hBagStrap.rotation.y = Math.PI * 0.5;
      hBagStrap.position.y = 0.095;
      hBagGrp.add(hBagStrap);
      armL.elbow.add(hBagGrp);
    } else if (prof.propType === 'kraft_grocery_bag') {
      // 5. 傘の持ち主：大型クラフト紙の買い物袋 (0.30×0.36×0.14m, #c99e67, 口からバゲットと濃緑ワインボトル首)
      var grocGrp = new THREE.Group();
      grocGrp.position.set(-0.04, -0.24, 0.03);

      var kBag = new THREE.Mesh(createBeveledSlabGeometry(0.14, 0.36, 0.30, 0.02, 0.01, 0.5), mats.kraftPaperMat);
      kBag.castShadow = true;
      grocGrp.add(kBag);

      for (var kh = -1; kh <= 1; kh += 2) {
        var pHandle = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.007, 6, 14, Math.PI), mats.kraftPaperMat);
        pHandle.rotation.y = Math.PI * 0.5;
        pHandle.position.set(kh * 0.055, 0.18, 0);
        grocGrp.add(pHandle);
      }

      var gBagBread = new THREE.Mesh(g.baguette, mats.bakedBreadCrust);
      gBagBread.scale.setScalar(0.95);
      gBagBread.position.set(0.0, 0.24, 0.06);
      gBagBread.rotation.set(0.28, 0.1, 1.32);
      gBagBread.castShadow = true;
      grocGrp.add(gBagBread);

      var wineNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.042, 0.20, 12), mats.wineBottleGlass);
      wineNeck.position.set(0.01, 0.22, -0.06);
      wineNeck.rotation.x = -0.18;
      grocGrp.add(wineNeck);

      var wineFoil = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.05, 12), mats.protagonistCoralCloth);
      wineFoil.position.set(0.01, 0.30, -0.075);
      wineFoil.rotation.x = -0.18;
      grocGrp.add(wineFoil);

      armL.wrist.add(grocGrp);
    } else if (prof.propType === 'sacoche_and_coffee') {
      // 6. 広場散歩客：斜め掛けオリーブサコッシュ鞄 + 右手に持つ白い蓋付きテイクアウトカフェカップ (高さ0.13m)
      var sacStrap = new THREE.Mesh(new THREE.TorusGeometry(0.235, 0.013, 8, 24), mats.camelLeatherMat);
      sacStrap.position.set(0.01, 0.80, 0);
      sacStrap.rotation.set(0.10, 0.22, 0.70);
      sacStrap.scale.set(0.96, 1.24, 0.82);
      bodyPivot.add(sacStrap);

      var sacoche = new THREE.Mesh(createBeveledSlabGeometry(0.065, 0.19, 0.25, 0.025, 0.01, 0.4), mats.adultOliveWool);
      sacoche.position.set(-0.235, 0.59, 0.02);
      sacoche.rotation.z = 0.14;
      sacoche.castShadow = true;
      bodyPivot.add(sacoche);

      var cupGrp = new THREE.Group();
      cupGrp.position.set(0.0, -0.01, 0.045);
      cupGrp.rotation.x = Math.PI * 0.42; // 肘90度曲げ時にカップが垂直に立つ角度
      var cupBody = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.031, 0.115, 14), mats.cleanPaperWhite);
      cupBody.castShadow = true;
      cupGrp.add(cupBody);
      var cupSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.040, 0.036, 0.052, 14), mats.kraftPaperMat);
      cupGrp.add(cupSleeve);
      var cupLid = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.046, 0.018, 14), mats.cleanPaperWhite);
      cupLid.position.y = 0.064;
      cupGrp.add(cupLid);

      cafeCupWorldAnchor = new THREE.Object3D();
      cafeCupWorldAnchor.position.set(0, 0.10, 0);
      cupGrp.add(cafeCupWorldAnchor);
      armR.wrist.add(cupGrp);
    } else if (prof.propType === 'camel_briefcase_and_watch') {
      // 7. エレベーター乗客：大型キャメルタン艶革ブリーフケース (0.42×0.30×0.10m, #b86d2e + 真鍮金具) + 右手首の腕時計
      var caseGrp = new THREE.Group();
      caseGrp.position.set(-0.035, -0.21, 0.02);
      var bCase = new THREE.Mesh(
        createBeveledSlabGeometry(0.10, 0.30, 0.42, 0.024, 0.010, 0.5),
        mats.camelLeatherMat
      );
      bCase.castShadow = true;
      caseGrp.add(bCase);

      var cHandle = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.010, 8, 14, Math.PI), mats.camelLeatherMat);
      cHandle.rotation.y = Math.PI * 0.5;
      cHandle.position.y = 0.15;
      caseGrp.add(cHandle);

      for (var cl = -1; cl <= 1; cl += 2) {
        var clasp = new THREE.Mesh(createBeveledSlabGeometry(0.108, 0.038, 0.026, 0.005, 0.002, 0.2), mats.warmBrassMetal);
        clasp.position.set(0, 0.105, cl * 0.125);
        caseGrp.add(clasp);

        var strapBand = new THREE.Mesh(createBeveledSlabGeometry(0.105, 0.304, 0.024, 0.005, 0.002, 0.3), mats.charLeatherShoe);
        strapBand.position.set(0, 0, cl * 0.125);
        caseGrp.add(strapBand);
      }
      armL.wrist.add(caseGrp);

      // 右手首の真鍮腕時計
      var wristBand = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.043, 0.024, 14), mats.charLeatherShoe);
      wristBand.position.y = 0.012;
      armR.wrist.add(wristBand);
      var wristDial = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.012, 12), mats.warmBrassMetal);
      wristDial.rotation.z = Math.PI * 0.5;
      wristDial.position.set(0.040, 0.012, 0.010);
      armR.wrist.add(wristDial);
    }

    var cheekL = new THREE.Mesh(g.cheek, mats.outrageRedCheek);
    cheekL.position.set(-0.142, -0.032, 0.132);
    cheekL.scale.setScalar(0.01);
    cheekL.visible = false;
    headPivot.add(cheekL);

    var cheekR = new THREE.Mesh(g.cheek, mats.outrageRedCheek);
    cheekR.position.set(0.142, -0.032, 0.132);
    cheekR.scale.setScalar(0.01);
    cheekR.visible = false;
    headPivot.add(cheekR);

    return {
      root: rootGroup,
      scaleGroup: scaleGroup,
      bodyPivot: bodyPivot,
      headPivot: headPivot,
      armLPivot: armL.shoulder,
      elbowLPivot: armL.elbow,
      wristL: armL.wrist,
      armRPivot: armR.shoulder,
      elbowRPivot: armR.elbow,
      wristR: armR.wrist,
      legL: legL,
      legR: legR,
      aoShoeL: aoShoeL,
      aoShoeR: aoShoeR,
      aoCaneTip: aoCaneTip,
      browL: browL,
      browR: browR,
      cheekL: cheekL,
      cheekR: cheekR,
      pupilL: pupilL,
      pupilR: pupilR,
      cafeCupWorldAnchor: cafeCupWorldAnchor,
      idlePose: prof.idlePose || 'standard',
      bodyScale: bScale
    };
  }

  /**
   * パン屋アルコーブ店内カウンター奥のパン職人（環境キャラクター：視線判定・ゲーム難易度に一切非干渉）
   * - 高さ0.24mの白いプリーツコック帽（トーク・ブランシュ）＋ 生成りエプロン ＋ 木製パン窯ピール（柄付き丸べら）
   */
  function buildBakeryChef(mats) {
    var rig = buildCharacterRig(mats, mats.cleanPaperWhite, {
      targetHeight: 1.66,
      widthX: 1.12,
      depthZ: 1.05,
      garmentStyle: 'classic_coat',
      collarType: 'scarf',
      scarfMat: mats.protagonistCoralCloth,
      headwear: 'parted_mustache',
      hairMat: mats.charHairChestnut,
      skinMat: mats.charSkinRosy
    });

    // 白いコック帽 (高さ 0.24m: プリーツ円筒バンド + ふっくら丸頂部クラウン)
    var toqueGroup = new THREE.Group();
    toqueGroup.position.set(0, 0.14, -0.01);
    var toqueBandGeo = new THREE.CylinderGeometry(0.168, 0.156, 0.15, 24);
    var tPos = toqueBandGeo.attributes.position;
    for (var i = 0; i < tPos.count; i++) {
      var tx = tPos.getX(i), ty = tPos.getY(i), tz = tPos.getZ(i);
      var ta = Math.atan2(tz, tx);
      var pleat = 1.0 + 0.045 * Math.cos(ta * 16);
      tPos.setXYZ(i, tx * pleat, ty, tz * pleat);
    }
    toqueBandGeo.computeVertexNormals();
    var toqueBand = new THREE.Mesh(toqueBandGeo, mats.cleanPaperWhite);
    toqueBand.position.y = 0.075;
    toqueBand.castShadow = true;
    toqueGroup.add(toqueBand);

    var toquePuff = new THREE.Mesh(new THREE.SphereGeometry(0.195, 18, 14), mats.cleanPaperWhite);
    toquePuff.scale.set(1.0, 0.56, 1.0);
    toquePuff.position.y = 0.175;
    toquePuff.castShadow = true;
    toqueGroup.add(toquePuff);
    rig.headPivot.add(toqueGroup);

    // 生成りエプロン（胸当て＋腰巻きエプロンスカート）
    var apronBib = new THREE.Mesh(createBeveledSlabGeometry(0.28, 0.26, 0.03, 0.02, 0.006, 0.5), mats.charKnitCream);
    apronBib.position.set(0, 0.85, 0.22);
    rig.bodyPivot.add(apronBib);

    var apronSkirt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.245, 0.295, 0.44, 16, 1, true, -Math.PI * 0.42, Math.PI * 0.84),
      mats.charKnitCream
    );
    apronSkirt.position.set(0, 0.52, 0.02);
    rig.bodyPivot.add(apronSkirt);

    // 木製パン窯ピール（長柄 0.92m + 丸角木べらブレード 0.26×0.32m）
    var peelGroup = new THREE.Group();
    peelGroup.position.set(0.02, -0.02, 0.04);
    peelGroup.rotation.set(0.45, -0.25, -0.22);

    var peelShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.92, 10), mats.walnutWood);
    peelShaft.position.y = 0.12;
    peelGroup.add(peelShaft);

    var peelBlade = new THREE.Mesh(createBeveledSlabGeometry(0.26, 0.32, 0.022, 0.08, 0.006, 0.6), mats.walnutWood);
    peelBlade.position.y = 0.66;
    peelGroup.add(peelBlade);

    var peelLoaf = new THREE.Mesh(ensureSharedGeometries().boule, mats.bakedBreadCrust);
    peelLoaf.position.set(0, 0.66, 0.02);
    peelLoaf.rotation.x = Math.PI * 0.5;
    peelLoaf.scale.setScalar(0.78);
    peelGroup.add(peelLoaf);

    rig.wristR.add(peelGroup);
    rig.peelGroup = peelGroup;
    return rig;
  }

  root.PlazaModels = {
    seededRand: seededRand,
    applyWorldBoxUV: applyWorldBoxUV,
    createFlatTiledGroundGeometry: createFlatTiledGroundGeometry,
    createBeveledSlabGeometry: createBeveledSlabGeometry,
    createCapsuleLatheGeometry: createCapsuleLatheGeometry,
    createTaperedTubeGeometry: createTaperedTubeGeometry,
    createBroadleafClusterGeometry: createBroadleafClusterGeometry,
    createHedgeFineLeafGeometry: createHedgeFineLeafGeometry,
    createTrailingIvyBundleGeometry: createTrailingIvyBundleGeometry,
    createLavenderSpikeGeometry: createLavenderSpikeGeometry,
    createBlossomUmbelGeometry: createBlossomUmbelGeometry,
    createMedallionWedgeGeometry: createMedallionWedgeGeometry,
    createOctagonalPlanterBasinGeometry: createOctagonalPlanterBasinGeometry,
    createLouveredShutterGeometry: createLouveredShutterGeometry,
    createDistantRidgeRingGeometry: createDistantRidgeRingGeometry,
    createDistantCypressGeometry: createDistantCypressGeometry,
    createSteamWispUnit: createSteamWispUnit,
    createOrganicPuddleGeometry: createOrganicPuddleGeometry,
    createOctagonalUmbrellaGeometry: createOctagonalUmbrellaGeometry,
    createClassicalColumnGeometry: createClassicalColumnGeometry,
    createCeramicStandGeometry: createCeramicStandGeometry,
    createCastIronUrnGeometry: createCastIronUrnGeometry,
    createCurvedAwningCanopyGeometry: createCurvedAwningCanopyGeometry,
    createScallopedValanceGeometry: createScallopedValanceGeometry,
    createPitchedRoofGeometry: createPitchedRoofGeometry,
    addRoofTrimAndBargeboards: addRoofTrimAndBargeboards,
    ensureSharedGeometries: ensureSharedGeometries,
    buildUmbrellaProp: buildUmbrellaProp,
    buildFlourSackProp: buildFlourSackProp,
    buildBreadLootProp: buildBreadLootProp,
    buildDetailedPigeon: buildDetailedPigeon,
    buildCastIronStreetLamp: buildCastIronStreetLamp,
    buildCharacterRig: buildCharacterRig,
    buildBakeryChef: buildBakeryChef
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
