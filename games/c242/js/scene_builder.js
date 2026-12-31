/**
 * scene_builder.js
 * Three.js 真の3Dシーン・滑らかな面取り/回転体/チューブ形状・InstancedMesh群・接触影AOの構築モジュール
 *
 * 素の直方体や低分割球を主役に一切使わず、ExtrudeGeometry(ベベル付)・LatheGeometry・TubeGeometry・
 * 湾曲ページメッシュで机上のノート・鉛筆・消しゴム・筆洗水カップ・〇×筆跡を構築し、
 * スパイラルリング・消しカスの山(最大650個)・ペンケースの色鉛筆・中庭の樹木と石を InstancedMesh で配置する。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.EnpitsuSceneBuilder = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function createRoundedRectShape(THREE, w, h, radius) {
    var r = Math.min(radius, w * 0.45, h * 0.45);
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

  function normalizePlanarUVs(geom, scaleU, scaleV) {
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
    for (var i = 0; i < pos.count; i++) {
      var nx = norm ? Math.abs(norm.getX(i)) : 0;
      var ny = norm ? Math.abs(norm.getY(i)) : 1;
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);
      if (ny >= nx && ny >= 0.45) {
        uv.setXY(i, ((x - bb.min.x) / sx) * su, ((z - bb.min.z) / sz) * sv);
      } else if (nx >= 0.5) {
        uv.setXY(i, ((z - bb.min.z) / sz) * su, ((y - bb.min.y) / sy) * sv);
      } else {
        uv.setXY(i, ((x - bb.min.x) / sx) * su, ((y - bb.min.y) / sy) * sv);
      }
    }
    uv.needsUpdate = true;
    return geom;
  }

  function createBeveledSlabGeometry(THREE, w, d, thickness, cornerR, bevelSize, bevelSegs, uvScaleX, uvScaleZ) {
    var shape = createRoundedRectShape(THREE, w, d, cornerR);
    var depth = Math.max(0.01, thickness - bevelSize * 2.0);
    var geom = new THREE.ExtrudeGeometry(shape, {
      depth: depth,
      bevelEnabled: true,
      bevelSegments: bevelSegs || 5,
      steps: 1,
      bevelSize: bevelSize,
      bevelThickness: bevelSize,
      curveSegments: 18
    });
    geom.rotateX(-Math.PI * 0.5);
    geom.computeBoundingBox();
    var minY = geom.boundingBox.min.y;
    geom.translate(0, -minY, 0);
    geom.computeVertexNormals();
    return normalizePlanarUVs(geom, uvScaleX || 1.0, uvScaleZ || 1.0);
  }

  function addContactAO(THREE, parent, mat, w, d, y, opacity) {
    var g = new THREE.PlaneGeometry(w, d);
    g.rotateX(-Math.PI * 0.5);
    var m = mat;
    if (typeof opacity === 'number') {
      m = mat.clone();
      m.opacity = opacity;
    }
    var mesh = new THREE.Mesh(g, m);
    mesh.position.y = y;
    mesh.renderOrder = 1;
    parent.add(mesh);
    return mesh;
  }

  /**
   * ノート右ページの湾曲高さを返す（背表紙 x=0 から外側へなだらかに膨らんで沈むリアルな見開き曲線）
   */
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
   * 主役メッシュ1：六角面取り軸＋回転体削り木部＋黒鉛芯＋口金金具を備えた3D鉛筆
   * ローカル原点 (0,0,0) が芯の先端になるよう構築
   */
  function createPencilToolGroup(THREE, mats, isPlayer) {
    var root = new THREE.Group();
    var tiltGroup = new THREE.Group();
    root.add(tiltGroup);

    // 1. 黒鉛の芯先 (LatheGeometry, 高分割32)
    var tipPts = [
      new THREE.Vector2(0.0001, 0.0),
      new THREE.Vector2(0.018, 0.025),
      new THREE.Vector2(0.044, 0.135)
    ];
    var tipGeom = new THREE.LatheGeometry(tipPts, 32);
    var tipMesh = new THREE.Mesh(tipGeom, isPlayer ? mats.playerGraphite : mats.foeGraphite);
    tipMesh.castShadow = true;
    tiltGroup.add(tipMesh);

    // 2. 削られた杉木部の円錐 (LatheGeometry, 32分割)
    var conePts = [
      new THREE.Vector2(0.044, 0.135),
      new THREE.Vector2(0.095, 0.30),
      new THREE.Vector2(0.138, 0.46)
    ];
    var coneGeom = new THREE.LatheGeometry(conePts, 32);
    var coneMesh = new THREE.Mesh(coneGeom, mats.cedarCone);
    coneMesh.castShadow = true;
    coneMesh.receiveShadow = true;
    tiltGroup.add(coneMesh);

    // 3. 面取り六角形の塗装木軸 (ExtrudeGeometry)
    var hexShape = new THREE.Shape();
    var hexR = 0.132;
    for (var i = 0; i < 6; i++) {
      var a0 = (i / 6) * Math.PI * 2 - 0.08;
      var a1 = (i / 6) * Math.PI * 2 + 0.08;
      var am = (i / 6) * Math.PI * 2;
      var p0x = Math.cos(a0) * hexR * 0.94;
      var p0y = Math.sin(a0) * hexR * 0.94;
      var pmx = Math.cos(am) * hexR * 1.03;
      var pmy = Math.sin(am) * hexR * 1.03;
      var p1x = Math.cos(a1) * hexR * 0.94;
      var p1y = Math.sin(a1) * hexR * 0.94;
      if (i === 0) hexShape.moveTo(p0x, p0y);
      else hexShape.lineTo(p0x, p0y);
      hexShape.quadraticCurveTo(pmx, pmy, p1x, p1y);
    }
    hexShape.closePath();
    var shaftGeom = new THREE.ExtrudeGeometry(hexShape, {
      depth: 2.15,
      bevelEnabled: true,
      bevelSegments: 3,
      steps: 1,
      bevelSize: 0.008,
      bevelThickness: 0.012,
      curveSegments: 12
    });
    shaftGeom.rotateX(-Math.PI * 0.5);
    shaftGeom.translate(0, 0.45, 0);
    normalizePlanarUVs(shaftGeom, 1.0, 2.0);
    var shaftMesh = new THREE.Mesh(shaftGeom, isPlayer ? mats.playerPencilBody : mats.foePencilBody);
    shaftMesh.castShadow = true;
    shaftMesh.receiveShadow = true;
    tiltGroup.add(shaftMesh);

    // 4. 波打ち金属口金 (LatheGeometry, 32分割)
    var ferPts = [];
    for (var k = 0; k <= 14; k++) {
      var t = k / 14;
      var wave = 0.010 * Math.sin(t * Math.PI * 6.0);
      ferPts.push(new THREE.Vector2(0.138 + wave, 2.58 + t * 0.28));
    }
    var ferGeom = new THREE.LatheGeometry(ferPts, 32);
    var ferMesh = new THREE.Mesh(ferGeom, mats.ferruleBrassMetal);
    ferMesh.castShadow = true;
    tiltGroup.add(ferMesh);

    // 5. 尾端の丸みキャップ (高分割回転体)
    var capPts = [];
    for (var c = 0; c <= 10; c++) {
      var ang = (c / 10) * Math.PI * 0.5;
      capPts.push(new THREE.Vector2(Math.cos(ang) * 0.132, 2.86 + Math.sin(ang) * 0.14));
    }
    var capGeom = new THREE.LatheGeometry(capPts, 28);
    var capMesh = new THREE.Mesh(capGeom, mats.eraserRubber);
    capMesh.castShadow = true;
    tiltGroup.add(capMesh);

    // 筆記時の自然な傾き姿勢
    tiltGroup.rotation.z = isPlayer ? -0.44 : 0.44;
    tiltGroup.rotation.x = isPlayer ? 0.34 : -0.34;

    return {
      group: root,
      tiltGroup: tiltGroup
    };
  }

  /**
   * 主役メッシュ2：角が丸く摩耗した多孔質ゴム本体＋布紙スリーブ付きの3D消しゴム
   */
  function createEraserToolGroup(THREE, mats, isPlayer) {
    var root = new THREE.Group();
    var tiltGroup = new THREE.Group();
    root.add(tiltGroup);

    var rubberGeom = createBeveledSlabGeometry(THREE, 0.56, 0.98, 0.27, 0.10, 0.045, 6, 1.0, 1.0);
    rubberGeom.translate(0, 0.0, 0.04);
    var rubberMesh = new THREE.Mesh(rubberGeom, mats.eraserRubber);
    rubberMesh.castShadow = true;
    rubberMesh.receiveShadow = true;
    tiltGroup.add(rubberMesh);

    // スリーブ（紙布カバー）
    var sleeveGeom = createBeveledSlabGeometry(THREE, 0.60, 0.64, 0.305, 0.09, 0.025, 5, 1.0, 1.0);
    sleeveGeom.translate(0, -0.008, 0.15);
    var sleeveMesh = new THREE.Mesh(sleeveGeom, isPlayer ? mats.playerEraserSleeve : mats.foeEraserSleeve);
    sleeveMesh.castShadow = true;
    sleeveMesh.receiveShadow = true;
    tiltGroup.add(sleeveMesh);

    return {
      group: root,
      tiltGroup: tiltGroup
    };
  }

  /**
   * 消しカス用の有機的な丸まりゴム片ジオメトリ（TubeGeometry）
   */
  function createCurledCrumbGeometry(THREE) {
    var curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.048, 0.012, -0.020),
      new THREE.Vector3(-0.016, 0.026, 0.022),
      new THREE.Vector3(0.024, 0.022, 0.012),
      new THREE.Vector3(0.050, 0.010, -0.024)
    ]);
    return new THREE.TubeGeometry(curve, 12, 0.016, 8, false);
  }

  /**
   * 手描き風の有機的な「〇」3Dチューブジオメトリを生成
   */
  function createHandDrawnOGeometry(THREE, radius, seedOffset, surfaceYFn, centerX, centerZ) {
    var pts = [];
    var segs = 44;
    for (var i = 0; i <= segs; i++) {
      var t = i / segs;
      var ang = t * Math.PI * 2.0 + 0.35;
      var wobble = 1.0 + 0.055 * Math.sin(ang * 3.0 + seedOffset) + 0.035 * Math.cos(ang * 5.0 - seedOffset * 1.7);
      // 始点と終点がわずかに重なる手描きストローク感
      var spiralShift = (t - 0.5) * 0.028;
      var lx = Math.cos(ang) * radius * wobble + spiralShift;
      var lz = Math.sin(ang) * radius * (2.0 - wobble) * 0.96;
      var wy = surfaceYFn ? (surfaceYFn(centerX + lx, centerZ + lz) - surfaceYFn(centerX, centerZ)) : 0;
      pts.push(new THREE.Vector3(lx, wy + 0.014, lz));
    }
    var curve = new THREE.CatmullRomCurve3(pts, false);
    return new THREE.TubeGeometry(curve, 48, 0.034, 10, false);
  }

  /**
   * 手描き風の有機的な「×」2画3Dチューブジオメトリを生成
   */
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

  /**
   * 授業中にやってはいけない消し方①：鉛筆でゴシゴシ真っ黒に塗り潰したジグザグ3D黒鉛塊ジオメトリ
   */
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

  /**
   * 過負荷破綻（STATE_FAIL_OVERLOAD_TEAR）用の紙繊維えぐれ・破断クレーターメッシュ
   */
  function createTornPaperRuptureGroup(THREE, mats, radius) {
    var g = new THREE.Group();
    var rimPts = [
      new THREE.Vector2(0.001, -0.022),
      new THREE.Vector2(radius * 0.58, -0.018),
      new THREE.Vector2(radius * 0.84, 0.036),
      new THREE.Vector2(radius * 1.05, 0.006)
    ];
    var craterGeom = new THREE.LatheGeometry(rimPts, 28);
    // 縁を不規則に波打たせて紙の毛羽立ちを表現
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

  /**
   * 教室の机・見開きスパイラルノート・筆洗水カップ・布ペンケース・窓壁・中庭樹木＆石の3D世界一式を構築
   */
  function buildClassroomWorld(THREE, scene, matSet) {
    var mats = matSet.materials;
    var worldGroup = new THREE.Group();
    scene.add(worldGroup);

    // 1. グラデーション空ドーム
    var skyGeom = new THREE.SphereGeometry(58, 32, 20);
    var skyMesh = new THREE.Mesh(skyGeom, mats.skyDome);
    scene.add(skyMesh);

    // 2. 教室の石・テラゾー床 (1024×1024 地面テクスチャ)
    var floorGeom = new THREE.PlaneGeometry(36, 36);
    floorGeom.rotateX(-Math.PI * 0.5);
    var floorMesh = new THREE.Mesh(floorGeom, mats.floorStone);
    floorMesh.position.y = -4.2;
    floorMesh.receiveShadow = true;
    worldGroup.add(floorMesh);

    // 3. 窓外の草地・中庭地面 ＋ InstancedMesh の小石24個・樹木14本（遠景フォグで奥行き）
    var yardGeom = new THREE.PlaneGeometry(54, 32, 20, 12);
    yardGeom.rotateX(-Math.PI * 0.5);
    var yPos = yardGeom.attributes.position;
    for (var yi = 0; yi < yPos.count; yi++) {
      var yx = yPos.getX(yi);
      var yz = yPos.getZ(yi);
      yPos.setY(yi, 0.35 * Math.sin(yx * 0.18) * Math.cos(yz * 0.22));
    }
    yardGeom.computeVertexNormals();
    var yardMesh = new THREE.Mesh(yardGeom, mats.courtyardGrass);
    yardMesh.position.set(0, -3.6, -21.0);
    yardMesh.receiveShadow = true;
    worldGroup.add(yardMesh);

    // 中庭の丸石 InstancedMesh (24個)
    var pebbleGeom = new THREE.IcosahedronGeometry(0.36, 2);
    var pebbleInst = new THREE.InstancedMesh(pebbleGeom, mats.floorStone, 24);
    pebbleInst.castShadow = true;
    pebbleInst.receiveShadow = true;
    var dummy = new THREE.Object3D();
    for (var pi = 0; pi < 24; pi++) {
      var px = -14.0 + (pi * 1.25) + Math.sin(pi * 3.1) * 0.6;
      var pz = -10.5 - (pi % 5) * 2.4;
      dummy.position.set(px, -3.45, pz);
      dummy.rotation.set(pi * 0.5, pi * 1.1, pi * 0.3);
      dummy.scale.set(1.2 + (pi % 3) * 0.35, 0.65, 1.0 + ((pi + 1) % 3) * 0.3);
      dummy.updateMatrix();
      pebbleInst.setMatrixAt(pi, dummy.matrix);
    }
    pebbleInst.instanceMatrix.needsUpdate = true;
    worldGroup.add(pebbleInst);

    // 中庭の樹木 InstancedMesh（幹14本 ＋ 樹冠42個）
    var trunkPts = [
      new THREE.Vector2(0.32, 0.0),
      new THREE.Vector2(0.22, 1.4),
      new THREE.Vector2(0.16, 3.0)
    ];
    var trunkInst = new THREE.InstancedMesh(new THREE.LatheGeometry(trunkPts, 14), mats.deskWood, 14);
    var crownInst = new THREE.InstancedMesh(new THREE.SphereGeometry(1.35, 18, 14), mats.courtyardGrass, 42);
    trunkInst.castShadow = true;
    crownInst.castShadow = true;
    var crownIdx = 0;
    for (var ti = 0; ti < 14; ti++) {
      var tx = -17.0 + ti * 2.65 + Math.sin(ti * 1.9) * 0.7;
      var tz = -12.5 - (ti % 3) * 4.2;
      var sc = 0.85 + (ti % 4) * 0.18;
      dummy.position.set(tx, -3.55, tz);
      dummy.rotation.set(0, ti * 0.8, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(ti, dummy.matrix);

      for (var ci = 0; ci < 3; ci++) {
        var angC = ci * 2.1 + ti;
        dummy.position.set(
          tx + Math.cos(angC) * 0.55 * sc,
          -3.55 + (2.7 + ci * 0.42) * sc,
          tz + Math.sin(angC) * 0.55 * sc
        );
        dummy.scale.set(sc * (1.05 - ci * 0.12), sc * (0.88 - ci * 0.08), sc * (1.05 - ci * 0.12));
        dummy.updateMatrix();
        crownInst.setMatrixAt(crownIdx++, dummy.matrix);
      }
    }
    trunkInst.instanceMatrix.needsUpdate = true;
    crownInst.instanceMatrix.needsUpdate = true;
    worldGroup.add(trunkInst);
    worldGroup.add(crownInst);

    // 4. 教室のレンガ腰壁と金属窓枠（面取り形状）
    var lowWallGeom = createBeveledSlabGeometry(THREE, 26.0, 0.75, 2.9, 0.08, 0.05, 4, 5.0, 1.5);
    var lowWallMesh = new THREE.Mesh(lowWallGeom, mats.brickWall);
    lowWallMesh.position.set(0, -4.2, -7.2);
    lowWallMesh.receiveShadow = true;
    lowWallMesh.castShadow = true;
    worldGroup.add(lowWallMesh);

    var sillGeom = createBeveledSlabGeometry(THREE, 26.4, 0.96, 0.22, 0.08, 0.04, 4, 6.0, 1.0);
    var sillMesh = new THREE.Mesh(sillGeom, mats.deskWood);
    sillMesh.position.set(0, -1.32, -7.2);
    sillMesh.receiveShadow = true;
    sillMesh.castShadow = true;
    worldGroup.add(sillMesh);

    // 窓の金属縦桟 InstancedMesh (5本)
    var mullionGeom = new THREE.CylinderGeometry(0.065, 0.065, 7.5, 16);
    var mullionInst = new THREE.InstancedMesh(mullionGeom, mats.spiralSilverMetal, 5);
    for (var mi = 0; mi < 5; mi++) {
      dummy.position.set(-10.0 + mi * 5.0, 2.5, -7.2);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mullionInst.setMatrixAt(mi, dummy.matrix);
    }
    mullionInst.instanceMatrix.needsUpdate = true;
    worldGroup.add(mullionInst);

    // 5. 木製机の天板（面取りExtrude, 1024×1024 木目）＋ 旋盤脚4本
    var deskTopGeom = createBeveledSlabGeometry(THREE, 12.2, 8.2, 0.42, 0.28, 0.065, 6, 1.5, 1.0);
    var deskTopMesh = new THREE.Mesh(deskTopGeom, mats.deskWood);
    deskTopMesh.position.set(0, -0.42, -0.15);
    deskTopMesh.receiveShadow = true;
    deskTopMesh.castShadow = true;
    deskTopMesh.name = 'DESK_SURFACE';
    worldGroup.add(deskTopMesh);

    var legPts = [
      new THREE.Vector2(0.16, 0.0),
      new THREE.Vector2(0.19, 0.35),
      new THREE.Vector2(0.24, 2.9),
      new THREE.Vector2(0.29, 3.78)
    ];
    var legGeom = new THREE.LatheGeometry(legPts, 24);
    var legCoords = [[-5.2, -3.4], [5.2, -3.4], [-5.2, 3.1], [5.2, 3.1]];
    for (var li = 0; li < legCoords.length; li++) {
      var leg = new THREE.Mesh(legGeom, mats.deskWood);
      leg.position.set(legCoords[li][0], -4.2, legCoords[li][1]);
      leg.castShadow = true;
      worldGroup.add(leg);
      addContactAO(THREE, worldGroup, mats.contactAORound, 0.95, 0.95, -4.19, 0.72).position.set(legCoords[li][0], -4.19, legCoords[li][1]);
    }

    // 6. 見開きスパイラルノート本体（クロス表紙 ＋ 接触影AO ＋ 紙束 ＋ 湾曲ページ左右 ＋ スパイラル金属リング20連）
    var notebookGroup = new THREE.Group();
    worldGroup.add(notebookGroup);

    // ノート接地部の接触影 (AO)
    addContactAO(THREE, notebookGroup, mats.contactAORect, 8.25, 5.15, 0.003, 0.84);

    // 布クロス表紙
    var coverGeom = createBeveledSlabGeometry(THREE, 7.75, 4.72, 0.075, 0.14, 0.02, 5, 2.0, 1.4);
    var coverMesh = new THREE.Mesh(coverGeom, mats.notebookCoverCloth);
    coverMesh.position.set(0, 0.004, 0);
    coverMesh.castShadow = true;
    coverMesh.receiveShadow = true;
    notebookGroup.add(coverMesh);

    // 左右の下層紙束ブロック（厚み）
    var stackGeom = createBeveledSlabGeometry(THREE, NOTEBOOK_LAYOUT.pageWidth, NOTEBOOK_LAYOUT.pageDepth, 0.075, 0.06, 0.015, 4, 1.0, 1.0);
    var leftStack = new THREE.Mesh(stackGeom, mats.notebookPaper);
    leftStack.position.set(NOTEBOOK_LAYOUT.leftCenterX, 0.074, 0);
    leftStack.castShadow = true;
    leftStack.receiveShadow = true;
    notebookGroup.add(leftStack);

    var rightStack = new THREE.Mesh(stackGeom, mats.notebookPaper);
    rightStack.position.set(NOTEBOOK_LAYOUT.rightCenterX, 0.074, 0);
    rightStack.castShadow = true;
    rightStack.receiveShadow = true;
    notebookGroup.add(rightStack);

    // 背表紙中央の谷間接触影 (AO)
    addContactAO(THREE, notebookGroup, mats.contactAORect, 0.56, 4.58, 0.151, 0.65);

    // 左右の湾曲トップページ（頂点変位で背表紙からふっくらアーチを描く）
    function createArchedPageMesh(isRight) {
      var pg = new THREE.PlaneGeometry(NOTEBOOK_LAYOUT.pageWidth, NOTEBOOK_LAYOUT.pageDepth, 36, 36);
      pg.rotateX(-Math.PI * 0.5);
      var cx = isRight ? NOTEBOOK_LAYOUT.rightCenterX : NOTEBOOK_LAYOUT.leftCenterX;
      var pAttr = pg.attributes.position;
      for (var vi = 0; vi < pAttr.count; vi++) {
        var lx = pAttr.getX(vi);
        var lz = pAttr.getZ(vi);
        var wx = cx + lx;
        var wy = isRight ? getRightPageSurfaceY(wx, lz) : getLeftPageSurfaceY(wx, lz);
        pAttr.setY(vi, wy);
      }
      pg.computeVertexNormals();
      var mesh = new THREE.Mesh(pg, mats.notebookPaper);
      mesh.position.set(cx, 0, 0);
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      mesh.name = isRight ? 'RIGHT_ACTIVE_PAGE' : 'LEFT_ARCHIVE_PAGE';
      return mesh;
    }

    var leftPageMesh = createArchedPageMesh(false);
    var rightPageMesh = createArchedPageMesh(true);
    notebookGroup.add(leftPageMesh);
    notebookGroup.add(rightPageMesh);

    // スパイラル金属リング InstancedMesh (20個) ＋ パンチ穴AO
    var ringCount = 20;
    var ringGeom = new THREE.TorusGeometry(0.128, 0.021, 14, 32);
    var spiralInst = new THREE.InstancedMesh(ringGeom, mats.spiralSilverMetal, ringCount);
    spiralInst.castShadow = true;
    spiralInst.receiveShadow = true;
    var holeAOInst = new THREE.InstancedMesh(
      new THREE.CircleGeometry(0.042, 16),
      mats.blackoutGraphite,
      ringCount * 2
    );
    var hIdx = 0;
    for (var ri = 0; ri < ringCount; ri++) {
      var rz = -2.02 + (ri / (ringCount - 1)) * 4.04;
      dummy.position.set(0, 0.185, rz);
      dummy.rotation.set(0.10, Math.PI * 0.5, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      spiralInst.setMatrixAt(ri, dummy.matrix);

      // 左右の綴じ穴
      for (var side = -1; side <= 1; side += 2) {
        dummy.position.set(side * 0.155, 0.154, rz);
        dummy.rotation.set(-Math.PI * 0.5, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        holeAOInst.setMatrixAt(hIdx++, dummy.matrix);
      }
    }
    spiralInst.instanceMatrix.needsUpdate = true;
    holeAOInst.instanceMatrix.needsUpdate = true;
    notebookGroup.add(spiralInst);
    notebookGroup.add(holeAOInst);

    // 7. 机の周辺小物1：陶器の筆洗水カップ（回転体）＋ 波紋が揺れる水面（素材8：水面）
    var cupGroup = new THREE.Group();
    cupGroup.position.set(-4.55, 0.0, -2.35);
    worldGroup.add(cupGroup);
    addContactAO(THREE, cupGroup, mats.contactAORound, 1.55, 1.55, 0.004, 0.82);

    var cupPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.46, 0.0),
      new THREE.Vector2(0.56, 0.45),
      new THREE.Vector2(0.60, 0.92),
      new THREE.Vector2(0.55, 0.95),
      new THREE.Vector2(0.50, 0.10),
      new THREE.Vector2(0.001, 0.10)
    ];
    var cupMesh = new THREE.Mesh(new THREE.LatheGeometry(cupPts, 36), mats.floorStone);
    cupMesh.castShadow = true;
    cupMesh.receiveShadow = true;
    cupGroup.add(cupMesh);

    var waterGeom = new THREE.CircleGeometry(0.525, 36);
    waterGeom.rotateX(-Math.PI * 0.5);
    var waterMesh = new THREE.Mesh(waterGeom, mats.rinseWater);
    waterMesh.position.y = 0.74;
    waterMesh.receiveShadow = true;
    cupGroup.add(waterMesh);

    // 8. 机の周辺小物2：織り布のペンケース ＋ 色鉛筆束 InstancedMesh (8本)
    var pouchGroup = new THREE.Group();
    pouchGroup.position.set(-4.48, 0.0, 0.85);
    pouchGroup.rotation.y = 0.22;
    worldGroup.add(pouchGroup);
    addContactAO(THREE, pouchGroup, mats.contactAORect, 1.45, 2.75, 0.004, 0.82);

    var pouchGeom = createBeveledSlabGeometry(THREE, 1.05, 2.35, 0.34, 0.24, 0.08, 6, 1.0, 2.0);
    var pouchMesh = new THREE.Mesh(pouchGeom, mats.penPouchCloth);
    pouchMesh.castShadow = true;
    pouchMesh.receiveShadow = true;
    pouchGroup.add(pouchMesh);

    var spareShaftGeom = new THREE.CylinderGeometry(0.055, 0.055, 1.55, 12);
    var spareInst = new THREE.InstancedMesh(spareShaftGeom, mats.cedarCone, 8);
    spareInst.castShadow = true;
    for (var si = 0; si < 8; si++) {
      dummy.position.set(-0.24 + (si % 4) * 0.16, 0.18 + Math.floor(si / 4) * 0.07, -1.15 - (si % 3) * 0.12);
      dummy.rotation.set(Math.PI * 0.47, (si - 3.5) * 0.07, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      spareInst.setMatrixAt(si, dummy.matrix);
    }
    spareInst.instanceMatrix.needsUpdate = true;
    pouchGroup.add(spareInst);

    // 9. シート完了／破綻時にノート右下に立ち上がる3D「めくり角タブ」（文字・記号一切なし、紙の捲れ形状のみ）
    var pageTabGroup = new THREE.Group();
    var tabCornerX = NOTEBOOK_LAYOUT.rightCenterX + NOTEBOOK_LAYOUT.pageWidth * 0.5 - 0.42;
    var tabCornerZ = NOTEBOOK_LAYOUT.pageDepth * 0.5 - 0.42;
    pageTabGroup.position.set(tabCornerX, getRightPageSurfaceY(tabCornerX, tabCornerZ), tabCornerZ);
    pageTabGroup.visible = false;
    notebookGroup.add(pageTabGroup);

    // 滑らかにカールした紙のめくり角メッシュ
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

    // 目標達成時は誇らしげな黒鉛〇花丸ループが角に添えられ、破綻時はクシャッと折れた皺線が浮かぶ（文字・記号不使用）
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

    // タップ判定を快適にする透明ヒットボリューム
    var tabHitMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.62, 12, 10),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.0, depthWrite: false })
    );
    tabHitMesh.position.set(0.06, 0.18, 0.06);
    tabHitMesh.name = 'PAGE_TURN_CORNER_TAB';
    pageTabGroup.add(tabHitMesh);

    // 10. 消しカス大量描画用 InstancedMesh（盤面被覆 ＋ 机上の「消しカスの山」合計最大 650 個）
    var maxCrumbs = 650;
    var crumbGeom = createCurledCrumbGeometry(THREE);
    var crumbInst = new THREE.InstancedMesh(crumbGeom, mats.eraserCrumbRubber, maxCrumbs);
    crumbInst.castShadow = true;
    crumbInst.receiveShadow = true;
    crumbInst.count = 0;
    crumbInst.frustumCulled = false;
    worldGroup.add(crumbInst);

    // 机上の「消しカスの山」用の動的接地AO影
    var moundAOMesh = addContactAO(THREE, worldGroup, mats.contactAORound, 0.4, 0.4, 0.005, 0.0);
    moundAOMesh.position.set(4.42, 0.006, 0.85);

    // 11. 左ページ／机上に積み上がる「消されずに残った〇の3連の列」保存グループ
    var survivingArchiveGroup = new THREE.Group();
    worldGroup.add(survivingArchiveGroup);

    // 12. プレイヤーと相手の3D筆記具（鉛筆＆消しゴム）と接地接触影AO
    var playerPencil = createPencilToolGroup(THREE, mats, true);
    var playerEraser = createEraserToolGroup(THREE, mats, true);
    var foePencil = createPencilToolGroup(THREE, mats, false);
    var foeEraser = createEraserToolGroup(THREE, mats, false);

    worldGroup.add(playerPencil.group);
    worldGroup.add(playerEraser.group);
    worldGroup.add(foePencil.group);
    worldGroup.add(foeEraser.group);

    // 机に置かれた道具をタップで持ち替えるためのヒットメッシュ
    var pencilPickHit = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.42, 3.3, 12),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.0, depthWrite: false })
    );
    pencilPickHit.position.set(0, 1.4, 0);
    pencilPickHit.name = 'PICK_PLAYER_PENCIL';
    playerPencil.tiltGroup.add(pencilPickHit);

    var eraserPickHit = new THREE.Mesh(
      new THREE.SphereGeometry(0.72, 12, 10),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.0, depthWrite: false })
    );
    eraserPickHit.position.set(0, 0.16, 0.08);
    eraserPickHit.name = 'PICK_PLAYER_ERASER';
    playerEraser.tiltGroup.add(eraserPickHit);

    var playerToolAO = addContactAO(THREE, worldGroup, mats.contactAORound, 0.55, 0.55, 0.16, 0.65);
    var restingToolAO = addContactAO(THREE, worldGroup, mats.contactAORect, 0.95, 1.55, 0.006, 0.78);
    var foeToolAO = addContactAO(THREE, worldGroup, mats.contactAORound, 0.50, 0.50, 0.16, 0.55);

    return {
      NOTEBOOK_LAYOUT: NOTEBOOK_LAYOUT,
      getRightPageSurfaceY: getRightPageSurfaceY,
      getLeftPageSurfaceY: getLeftPageSurfaceY,
      worldGroup: worldGroup,
      deskTopMesh: deskTopMesh,
      notebookGroup: notebookGroup,
      leftPageMesh: leftPageMesh,
      rightPageMesh: rightPageMesh,
      waterMesh: waterMesh,
      pageTabGroup: pageTabGroup,
      pageCurlMesh: pageCurlMesh,
      tabWinRing: tabWinRing,
      tabFailCrease: tabFailCrease,
      tabHitMesh: tabHitMesh,
      crumbInst: crumbInst,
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
      foeToolAO: foeToolAO
    };
  }

  return {
    NOTEBOOK_LAYOUT: NOTEBOOK_LAYOUT,
    getRightPageSurfaceY: getRightPageSurfaceY,
    getLeftPageSurfaceY: getLeftPageSurfaceY,
    createBeveledSlabGeometry: createBeveledSlabGeometry,
    createHandDrawnOGeometry: createHandDrawnOGeometry,
    createHandDrawnXStrokes: createHandDrawnXStrokes,
    createBlackoutScribbleGeometry: createBlackoutScribbleGeometry,
    createTornPaperRuptureGroup: createTornPaperRuptureGroup,
    addContactAO: addContactAO,
    buildClassroomWorld: buildClassroomWorld
  };
});
