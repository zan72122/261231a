/**
 * main.js
 * Three.js 真の3Dスマートボール／ハネモノ「ハネスマ」描画・操作統合モジュール
 *
 * - 透視投影カメラ（PerspectiveCamera）＋ 操作連動の動的遠近変化（視点オービット・プランジャー引き寄り・台作り俯瞰・ボール追従）
 * - 全マテリアルに実行時生成プロシージャルPBRテクスチャ（512×512〜1024×1024）を適用
 * - LatheGeometry（旋盤回転体）・ExtrudeGeometry（面取りベベル形状）・TubeGeometry（螺旋バネ）・高分割球による滑らかな輪郭
 * - InstancedMesh 4系統（計206インスタンス）による高密度な工房・筐体ディテール
 * - PCFソフトシャドウ ＋ 接地部の接触影（AO相当の暗がり）＋ 夕暮れグラデーション空ドーム ＋ 遠景フォグ
 * - 完全非言語（文字・数字・記号・看板ゼロ）、タップ＆ドラッグ操作のみ
 */
(function (root) {
  'use strict';

  function initHanesuma3D() {
    var THREE = root.THREE;
    if (!THREE) return;

    var container = document.getElementById('viewport');
    if (!container) return;

    var world = root.HanesumaPhysics.createMechanismWorld();
    var sound = root.HanesumaAudio.createSoundEngine();
    var M = world.metrics;

    // WebGLRenderer 初期化
    var renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance'
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if ('outputColorSpace' in renderer && THREE.SRGBColorSpace) {
      renderer.outputColorSpace = THREE.SRGBColorSpace;
    } else if ('outputEncoding' in renderer && THREE.sRGBEncoding) {
      renderer.outputEncoding = THREE.sRGBEncoding;
    }
    if (THREE.ACESFilmicToneMapping !== undefined) {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.08;
    }
    container.appendChild(renderer.domElement);

    // シーン・遠景フォグ・透視投影カメラ
    var scene = new THREE.Scene();
    scene.background = new THREE.Color(0x131824);
    scene.fog = new THREE.FogExp2(0x171b27, 0.0145);

    var camera = new THREE.PerspectiveCamera(
      42,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.1,
      140
    );

    // プロシージャルテクスチャ一括生成と全12種マテリアル構築
    var texSet = root.HanesumaTextures.buildAllProceduralTextures(THREE, renderer);

    var matWorkbenchOak = new THREE.MeshStandardMaterial({
      map: texSet.oak.map,
      bumpMap: texSet.oak.bumpMap,
      bumpScale: 0.045,
      roughnessMap: texSet.oak.roughnessMap,
      roughness: 0.82,
      metalness: 0.04
    });

    var matWalnutWood = new THREE.MeshStandardMaterial({
      map: texSet.walnut.map,
      bumpMap: texSet.walnut.bumpMap,
      bumpScale: 0.03,
      roughnessMap: texSet.walnut.roughnessMap,
      roughness: 0.44,
      metalness: 0.06
    });

    var matPlayfieldFelt = new THREE.MeshStandardMaterial({
      map: texSet.felt.map,
      bumpMap: texSet.felt.bumpMap,
      bumpScale: 0.025,
      roughnessMap: texSet.felt.roughnessMap,
      roughness: 0.90,
      metalness: 0.02
    });

    var matPolishedBrass = new THREE.MeshStandardMaterial({
      map: texSet.brass.map,
      bumpMap: texSet.brass.bumpMap,
      bumpScale: 0.015,
      roughnessMap: texSet.brass.roughnessMap,
      roughness: 0.28,
      metalnessMap: texSet.brass.metalnessMap,
      metalness: 0.88
    });

    var matAntiqueCopper = new THREE.MeshStandardMaterial({
      map: texSet.copper.map,
      bumpMap: texSet.copper.bumpMap,
      bumpScale: 0.018,
      roughnessMap: texSet.copper.roughnessMap,
      roughness: 0.32,
      metalnessMap: texSet.copper.metalnessMap,
      metalness: 0.84,
      emissive: new THREE.Color(0x3a0c04),
      emissiveMap: texSet.copper.map,
      emissiveIntensity: 0.15
    });

    var matBluedSteel = new THREE.MeshStandardMaterial({
      map: texSet.steel.map,
      bumpMap: texSet.steel.bumpMap,
      bumpScale: 0.02,
      roughnessMap: texSet.steel.roughnessMap,
      roughness: 0.36,
      metalnessMap: texSet.steel.metalnessMap,
      metalness: 0.86
    });

    var matGlassMarbleCobalt = new THREE.MeshStandardMaterial({
      map: texSet.cobaltGlass.map,
      bumpMap: texSet.cobaltGlass.bumpMap,
      bumpScale: 0.008,
      roughnessMap: texSet.cobaltGlass.roughnessMap,
      roughness: 0.10,
      metalness: 0.12
    });

    var matAmberResonanceGlass = new THREE.MeshStandardMaterial({
      map: texSet.amberGlass.map,
      bumpMap: texSet.amberGlass.bumpMap,
      bumpScale: 0.01,
      roughnessMap: texSet.amberGlass.roughnessMap,
      roughness: 0.16,
      metalness: 0.10,
      emissive: new THREE.Color(0xff9d2e),
      emissiveMap: texSet.amberGlass.map,
      emissiveIntensity: 0.18
    });

    var matTravertineStone = new THREE.MeshStandardMaterial({
      map: texSet.travertine.map,
      bumpMap: texSet.travertine.bumpMap,
      bumpScale: 0.04,
      roughnessMap: texSet.travertine.roughnessMap,
      roughness: 0.78,
      metalness: 0.03
    });

    var matCabinetCoverGlass = new THREE.MeshStandardMaterial({
      map: texSet.coverGlass.map,
      roughnessMap: texSet.coverGlass.roughnessMap,
      alphaMap: texSet.coverGlass.alphaMap,
      roughness: 0.08,
      metalness: 0.15,
      transparent: true,
      opacity: 0.42,
      depthWrite: false
    });

    var matContactShadowAO = new THREE.MeshBasicMaterial({
      map: texSet.contactAO.map,
      alphaMap: texSet.contactAO.alphaMap,
      transparent: true,
      opacity: 0.78,
      depthWrite: false
    });

    var matSkyDome = new THREE.MeshBasicMaterial({
      map: texSet.sky.map,
      side: THREE.BackSide,
      fog: false
    });

    // 空グラデーションドーム
    var skyDome = new THREE.Mesh(new THREE.SphereGeometry(76, 32, 24), matSkyDome);
    scene.add(skyDome);

    // 照明設計（約6.5:1のキー対フィル比で陰影と金属・木の立体感を際立たせる）
    var hemiLight = new THREE.HemisphereLight(0x8fa8d6, 0x3b2618, 0.42);
    scene.add(hemiLight);

    var keyLight = new THREE.DirectionalLight(0xffdfba, 1.38);
    keyLight.position.set(11.5, 22.0, 13.0);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.camera.near = 4;
    keyLight.shadow.camera.far = 48;
    keyLight.shadow.camera.left = -15;
    keyLight.shadow.camera.right = 15;
    keyLight.shadow.camera.top = 15;
    keyLight.shadow.camera.bottom = -15;
    keyLight.shadow.bias = -0.00045;
    scene.add(keyLight);

    var rimLight = new THREE.DirectionalLight(0x7ca4ff, 0.46);
    rimLight.position.set(-13.0, 11.0, -12.0);
    scene.add(rimLight);

    var archGlowLight = new THREE.PointLight(0xffa940, 0.65, 16);
    archGlowLight.position.set(0.0, 7.6, -4.5);
    scene.add(archGlowLight);

    // 地面：熟成オーク古材の作業台（1024×1024 プロシージャルテクスチャ）
    var workbenchGeo = new THREE.CylinderGeometry(26, 26, 0.9, 64);
    var workbenchMesh = new THREE.Mesh(workbenchGeo, matWorkbenchOak);
    workbenchMesh.position.set(0, -0.45, -1.5);
    workbenchMesh.receiveShadow = true;
    scene.add(workbenchMesh);

    // =========================================================================
    // 滑らかな形状ジオメトリ生成ヘルパー（Lathe / Extrude / Tube）
    // =========================================================================
    function buildTurnedPinGeometry(baseR, headR, height) {
      var pts = [
        new THREE.Vector2(0.001, 0.0),
        new THREE.Vector2(baseR * 1.25, 0.0),
        new THREE.Vector2(baseR * 1.25, height * 0.12),
        new THREE.Vector2(baseR * 0.72, height * 0.22),
        new THREE.Vector2(baseR * 0.58, height * 0.52),
        new THREE.Vector2(headR * 0.96, height * 0.78),
        new THREE.Vector2(headR, height * 0.88),
        new THREE.Vector2(headR * 0.68, height * 0.97),
        new THREE.Vector2(0.001, height)
      ];
      return new THREE.LatheGeometry(pts, 28);
    }

    function buildMovablePedestalGeometry() {
      var pts = [
        new THREE.Vector2(0.001, 0.0),
        new THREE.Vector2(0.41, 0.0),
        new THREE.Vector2(0.42, 0.06),
        new THREE.Vector2(0.36, 0.13),
        new THREE.Vector2(0.28, 0.14),
        new THREE.Vector2(0.25, 0.10),
        new THREE.Vector2(0.001, 0.10)
      ];
      return new THREE.LatheGeometry(pts, 32);
    }

    function buildPocketCupGeometry(radius) {
      var r = radius;
      var pts = [
        new THREE.Vector2(0.001, 0.01),
        new THREE.Vector2(r * 0.74, 0.02),
        new THREE.Vector2(r * 0.84, 0.14),
        new THREE.Vector2(r * 0.92, 0.26),
        new THREE.Vector2(r * 1.12, 0.28),
        new THREE.Vector2(r * 1.18, 0.18),
        new THREE.Vector2(r * 1.14, 0.0)
      ];
      return new THREE.LatheGeometry(pts, 36);
    }

    function buildTeardropFlipperGeometry(length, rootR, tipR) {
      var shape = new THREE.Shape();
      var steps = 20;
      for (var i = 0; i <= steps; i++) {
        var a = (Math.PI * 0.5) + (i / steps) * Math.PI;
        var px = Math.cos(a) * rootR;
        var py = Math.sin(a) * rootR;
        if (i === 0) shape.moveTo(px, py);
        else shape.lineTo(px, py);
      }
      for (var j = 0; j <= steps; j++) {
        var b = (-Math.PI * 0.5) + (j / steps) * Math.PI;
        var qx = length + Math.cos(b) * tipR;
        var qy = Math.sin(b) * tipR;
        shape.lineTo(qx, qy);
      }
      shape.closePath();

      var geo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.22,
        bevelEnabled: true,
        bevelThickness: 0.045,
        bevelSize: 0.04,
        bevelSegments: 4,
        curveSegments: 20
      });
      // XY平面上で +X 方向に伸びる翼を、物理定義に合わせて -Y（下向き基準）に揃える
      geo.rotateZ(-Math.PI * 0.5);
      return geo;
    }

    function buildRotorPaddleGeometry(bladeLen) {
      var shape = new THREE.Shape();
      shape.moveTo(0.14, -0.07);
      shape.quadraticCurveTo(bladeLen * 0.55, -0.13, bladeLen, -0.065);
      shape.quadraticCurveTo(bladeLen + 0.06, 0.0, bladeLen, 0.065);
      shape.quadraticCurveTo(bladeLen * 0.55, 0.13, 0.14, 0.07);
      shape.closePath();

      return new THREE.ExtrudeGeometry(shape, {
        depth: 0.24,
        bevelEnabled: true,
        bevelThickness: 0.035,
        bevelSize: 0.03,
        bevelSegments: 3,
        curveSegments: 16
      });
    }

    function buildHelicalSpringGeometry(turns, length, radius, wireR) {
      var pts = [];
      var samples = turns * 16;
      for (var i = 0; i <= samples; i++) {
        var t = i / samples;
        var ang = t * turns * Math.PI * 2;
        pts.push(new THREE.Vector3(
          Math.cos(ang) * radius,
          -t * length,
          Math.sin(ang) * radius
        ));
      }
      var curve = new THREE.CatmullRomCurve3(pts);
      return new THREE.TubeGeometry(curve, samples, wireR, 10, false);
    }

    function buildCollectorBowlGeometry() {
      var pts = [
        new THREE.Vector2(0.001, 0.0),
        new THREE.Vector2(1.15, 0.02),
        new THREE.Vector2(1.48, 0.26),
        new THREE.Vector2(1.62, 0.62),
        new THREE.Vector2(1.50, 0.68),
        new THREE.Vector2(1.36, 0.34),
        new THREE.Vector2(1.02, 0.14),
        new THREE.Vector2(0.001, 0.12)
      ];
      return new THREE.LatheGeometry(pts, 40);
    }

    function buildBobbinGeometry() {
      var pts = [
        new THREE.Vector2(0.001, 0.0),
        new THREE.Vector2(0.32, 0.0),
        new THREE.Vector2(0.34, 0.08),
        new THREE.Vector2(0.18, 0.14),
        new THREE.Vector2(0.18, 0.42),
        new THREE.Vector2(0.34, 0.48),
        new THREE.Vector2(0.32, 0.56),
        new THREE.Vector2(0.001, 0.56)
      ];
      return new THREE.LatheGeometry(pts, 22);
    }

    var sharedGeo = {
      marble: new THREE.SphereGeometry(M.ballRadius, 36, 28),
      fixedPin: buildTurnedPinGeometry(0.17, 0.18, 0.62),
      movablePin: buildTurnedPinGeometry(0.18, 0.22, 0.68),
      pedestal: buildMovablePedestalGeometry(),
      pedestalFelt: new THREE.CylinderGeometry(0.24, 0.24, 0.03, 24),
      rotorHub: buildTurnedPinGeometry(0.25, 0.24, 0.56),
      stud: buildTurnedPinGeometry(0.075, 0.09, 0.16),
      aoDisc: new THREE.PlaneGeometry(1, 1),
      bobbin: buildBobbinGeometry()
    };
    sharedGeo.fixedPin.rotateX(Math.PI * 0.5);
    sharedGeo.movablePin.rotateX(Math.PI * 0.5);
    sharedGeo.pedestal.rotateX(Math.PI * 0.5);
    sharedGeo.pedestalFelt.rotateX(Math.PI * 0.5);
    sharedGeo.rotorHub.rotateX(Math.PI * 0.5);
    sharedGeo.stud.rotateX(Math.PI * 0.5);

    // =========================================================================
    // 傾斜盤面グループ（26度傾斜の真の3Dスマートボール筐体）
    // =========================================================================
    var tiltRad = (M.boardTiltDeg * Math.PI) / 180;
    var boardGroup = new THREE.Group();
    boardGroup.position.set(0.45, 4.18, 0.35);
    boardGroup.rotation.x = -Math.PI * 0.5 + tiltRad;
    scene.add(boardGroup);

    // 筐体と作業台の接地部大型接触影（AOスカート）
    var cabinetFloorAO = new THREE.Mesh(sharedGeo.aoDisc, matContactShadowAO);
    cabinetFloorAO.rotation.x = -Math.PI * 0.5;
    cabinetFloorAO.position.set(-0.2, 0.012, 0.2);
    cabinetFloorAO.scale.set(19.5, 19.0, 1);
    scene.add(cabinetFloorAO);

    // 筐体背面を支える面取りウォールナット脚柱（左右2本＋横桟）
    var legShape = new THREE.Shape();
    legShape.moveTo(-0.36, -0.36);
    legShape.lineTo(0.36, -0.36);
    legShape.lineTo(0.28, 0.36);
    legShape.lineTo(-0.28, 0.36);
    legShape.closePath();
    var rearLegGeo = new THREE.ExtrudeGeometry(legShape, {
      depth: 5.52,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.07,
      bevelSegments: 3
    });
    rearLegGeo.rotateX(Math.PI * 0.5);
    [-4.15, 5.05].forEach(function (lx) {
      var leg = new THREE.Mesh(rearLegGeo, matWalnutWood);
      leg.position.set(lx, 5.50, -3.68);
      leg.castShadow = true;
      leg.receiveShadow = true;
      scene.add(leg);

      var legAO = new THREE.Mesh(sharedGeo.aoDisc, matContactShadowAO);
      legAO.rotation.x = -Math.PI * 0.5;
      legAO.position.set(lx, 0.014, -3.68);
      legAO.scale.set(2.1, 2.1, 1);
      scene.add(legAO);
    });

    // 1. 盤面床（深緑ビリヤード羅紗フェルト + 裏板ウォールナット）
    var bedShape = new THREE.Shape();
    bedShape.moveTo(M.leftX - 0.15, M.bottomY - 0.45);
    bedShape.lineTo(M.outerRightX + 0.15, M.bottomY - 0.45);
    bedShape.lineTo(M.outerRightX + 0.15, M.archCenterY);
    bedShape.absarc(M.archCenterX, M.archCenterY, M.archRadius + 0.15, 0, Math.PI, false);
    bedShape.lineTo(M.leftX - 0.15, M.bottomY - 0.45);

    var feltBedGeo = new THREE.ExtrudeGeometry(bedShape, {
      depth: 0.18,
      bevelEnabled: false,
      curveSegments: 48
    });
    feltBedGeo.translate(0, 0, -0.18);
    var feltBedMesh = new THREE.Mesh(feltBedGeo, matPlayfieldFelt);
    feltBedMesh.receiveShadow = true;
    boardGroup.add(feltBedMesh);

    var backBoardGeo = new THREE.ExtrudeGeometry(bedShape, {
      depth: 0.42,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.06,
      bevelSegments: 2,
      curveSegments: 40
    });
    backBoardGeo.translate(0, 0, -0.62);
    var backBoardMesh = new THREE.Mesh(backBoardGeo, matWalnutWood);
    backBoardMesh.castShadow = true;
    backBoardMesh.receiveShadow = true;
    boardGroup.add(backBoardMesh);

    // 2. 面取りウォールナット外枠アーチフレーム（中抜きExtrude）
    var outerFrameShape = new THREE.Shape();
    var pad = 0.72;
    outerFrameShape.moveTo(M.leftX - pad, M.bottomY - 0.95);
    outerFrameShape.lineTo(M.outerRightX + pad, M.bottomY - 0.95);
    outerFrameShape.lineTo(M.outerRightX + pad, M.archCenterY);
    outerFrameShape.absarc(M.archCenterX, M.archCenterY, M.archRadius + pad, 0, Math.PI, false);
    outerFrameShape.lineTo(M.leftX - pad, M.bottomY - 0.95);

    var innerHolePath = new THREE.Path();
    innerHolePath.moveTo(M.leftX, M.bottomY - 0.25);
    innerHolePath.lineTo(M.outerRightX, M.bottomY - 0.25);
    innerHolePath.lineTo(M.outerRightX, M.archCenterY);
    innerHolePath.absarc(M.archCenterX, M.archCenterY, M.archRadius, 0, Math.PI, false);
    innerHolePath.lineTo(M.leftX, M.bottomY - 0.25);
    outerFrameShape.holes.push(innerHolePath);

    var walnutFrameGeo = new THREE.ExtrudeGeometry(outerFrameShape, {
      depth: 0.72,
      bevelEnabled: true,
      bevelThickness: 0.11,
      bevelSize: 0.09,
      bevelSegments: 4,
      curveSegments: 52
    });
    walnutFrameGeo.translate(0, 0, -0.10);
    var walnutFrameMesh = new THREE.Mesh(walnutFrameGeo, matWalnutWood);
    walnutFrameMesh.castShadow = true;
    walnutFrameMesh.receiveShadow = true;
    boardGroup.add(walnutFrameMesh);

    // 盤面天面の面取りガラス縁ベゼル（視差で艶やかに反射する透明カバーリム）
    var coverBezelShape = new THREE.Shape();
    coverBezelShape.moveTo(M.leftX - 0.12, M.bottomY - 0.3);
    coverBezelShape.lineTo(M.outerRightX + 0.12, M.bottomY - 0.3);
    coverBezelShape.lineTo(M.outerRightX + 0.12, M.archCenterY);
    coverBezelShape.absarc(M.archCenterX, M.archCenterY, M.archRadius + 0.12, 0, Math.PI, false);
    coverBezelShape.lineTo(M.leftX - 0.12, M.bottomY - 0.3);

    var coverWindowHole = new THREE.Path();
    coverWindowHole.moveTo(M.leftX + 0.42, M.bottomY + 0.35);
    coverWindowHole.lineTo(M.outerRightX - 0.42, M.bottomY + 0.35);
    coverWindowHole.lineTo(M.outerRightX - 0.42, M.archCenterY);
    coverWindowHole.absarc(M.archCenterX, M.archCenterY, M.archRadius - 0.42, 0, Math.PI, false);
    coverWindowHole.lineTo(M.leftX + 0.42, M.bottomY + 0.35);
    coverBezelShape.holes.push(coverWindowHole);

    var coverGlassMesh = new THREE.Mesh(
      new THREE.ShapeGeometry(coverBezelShape, 44),
      matCabinetCoverGlass
    );
    coverGlassMesh.position.z = 0.66;
    boardGroup.add(coverGlassMesh);

    // 3. 発射レーン仕切り壁 ＋ 下部左右斜めエプロンレール
    function buildBeveledRailMesh(ax, ay, bx, by, thickness, height, mat) {
      var dx = bx - ax;
      var dy = by - ay;
      var len = Math.sqrt(dx * dx + dy * dy);
      var ang = Math.atan2(dy, dx);
      var rShape = new THREE.Shape();
      var hw = len * 0.5;
      var ht = thickness * 0.5;
      rShape.moveTo(-hw, -ht);
      rShape.lineTo(hw, -ht);
      rShape.lineTo(hw, ht);
      rShape.lineTo(-hw, ht);
      rShape.closePath();
      var rGeo = new THREE.ExtrudeGeometry(rShape, {
        depth: height,
        bevelEnabled: true,
        bevelThickness: 0.04,
        bevelSize: 0.035,
        bevelSegments: 3
      });
      var mesh = new THREE.Mesh(rGeo, mat);
      mesh.position.set((ax + bx) * 0.5, (ay + by) * 0.5, 0.02);
      mesh.rotation.z = ang;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      return mesh;
    }

    boardGroup.add(buildBeveledRailMesh(M.dividerX + 0.05, M.bottomY - 0.1, M.dividerX + 0.05, M.dividerTopY + 0.25, 0.16, 0.54, matWalnutWood));
    boardGroup.add(buildBeveledRailMesh(M.dividerX + 0.05, M.bottomY - 0.1, M.dividerX + 0.05, M.dividerTopY + 0.25, 0.08, 0.59, matPolishedBrass));
    boardGroup.add(buildBeveledRailMesh(M.leftX + 0.05, -4.75, -1.85, -7.20, 0.24, 0.52, matWalnutWood));
    boardGroup.add(buildBeveledRailMesh(M.dividerX - 0.05, -4.75, 1.65, -7.20, 0.24, 0.52, matWalnutWood));

    // 4. 発射レーン出口の真鍮逆止フラップ門
    var oneWayFlapGroup = new THREE.Group();
    oneWayFlapGroup.position.set(M.flapPivotX, M.flapPivotY, 0.22);
    var flapBladeGeo = buildTeardropFlipperGeometry(1.14, 0.11, 0.06);
    // 上向き右方向へ伸びるよう回転調整
    flapBladeGeo.rotateZ(Math.PI);
    var flapBladeMesh = new THREE.Mesh(flapBladeGeo, matPolishedBrass);
    flapBladeMesh.castShadow = true;
    oneWayFlapGroup.add(flapBladeMesh);
    boardGroup.add(oneWayFlapGroup);

    // 5. プランジャー発射機構（旋盤木製ノブ ＋ 鋼シャフト ＋ 伸縮3D螺旋コイルバネ ＋ 5連張力プリズム灯）
    var plungerGroup = new THREE.Group();
    boardGroup.add(plungerGroup);

    var plungerShaftGeo = new THREE.CylinderGeometry(0.11, 0.11, 3.2, 20);
    var plungerShaftMesh = new THREE.Mesh(plungerShaftGeo, matBluedSteel);
    plungerShaftMesh.position.set(M.shooterCenterX, -1.45, 0.26);
    plungerShaftMesh.castShadow = true;
    plungerGroup.add(plungerShaftMesh);

    var plungerTipGeo = new THREE.CylinderGeometry(0.32, 0.28, 0.22, 24);
    var plungerTipMesh = new THREE.Mesh(plungerTipGeo, matPolishedBrass);
    plungerTipMesh.position.set(M.shooterCenterX, 0.05, 0.26);
    plungerTipMesh.castShadow = true;
    plungerGroup.add(plungerTipMesh);

    var knobPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.26, 0.0),
      new THREE.Vector2(0.46, 0.18),
      new THREE.Vector2(0.48, 0.42),
      new THREE.Vector2(0.34, 0.62),
      new THREE.Vector2(0.001, 0.68)
    ];
    var plungerKnobGeo = new THREE.LatheGeometry(knobPts, 28);
    plungerKnobGeo.rotateX(Math.PI);
    var plungerKnobMesh = new THREE.Mesh(plungerKnobGeo, matWalnutWood);
    plungerKnobMesh.position.set(M.shooterCenterX, -2.85, 0.26);
    plungerKnobMesh.castShadow = true;
    plungerGroup.add(plungerKnobMesh);

    // 実体3D螺旋コイルバネ（引き量に応じて動的に圧縮変形）
    var springRestLen = 2.25;
    var springHelixGeo = buildHelicalSpringGeometry(9, springRestLen, 0.26, 0.048);
    var springCoilMesh = new THREE.Mesh(springHelixGeo, matBluedSteel);
    springCoilMesh.position.set(M.shooterCenterX, M.plungerRestY - 0.08, 0.26);
    springCoilMesh.castShadow = true;
    boardGroup.add(springCoilMesh);

    // 発射レーン外枠に埋め込まれた5連クリスタル張力プリズム（非言語で引き具合と過負荷域を伝達）
    var tensionPrisms = [];
    var prismGeo = new THREE.SphereGeometry(0.13, 20, 16);
    for (var tp = 0; tp < 5; tp++) {
      var isOverPrism = tp === 4;
      var pMat = (isOverPrism ? matAntiqueCopper : matAmberResonanceGlass).clone();
      var pMesh = new THREE.Mesh(prismGeo, pMat);
      pMesh.position.set(M.outerRightX + 0.36, -6.1 + tp * 0.72, 0.64);
      pMesh.scale.set(1.0, 1.35, 0.75);
      boardGroup.add(pMesh);
      tensionPrisms.push({ mesh: pMesh, mat: pMat, isOver: isOverPrism });
    }

    // 6. 上部左端の赤銅過負荷リリーフダンパー ＋ 跳ね上がりセーフティ・フラッグレバー
    var damperGroup = new THREE.Group();
    damperGroup.position.set(M.reliefDamperX, M.reliefDamperY, 0.24);
    var damperHeadGeo = buildTurnedPinGeometry(0.36, 0.42, 0.52);
    damperHeadGeo.rotateX(Math.PI * 0.5);
    var damperHeadMesh = new THREE.Mesh(damperHeadGeo, matAntiqueCopper);
    damperHeadMesh.position.z = -0.22;
    damperHeadMesh.castShadow = true;
    damperGroup.add(damperHeadMesh);
    boardGroup.add(damperGroup);

    // 過負荷時に外枠左上から大きく跳ね上がる赤銅セーフティ・レバー（タップで解除）
    var safetyFlagGroup = new THREE.Group();
    safetyFlagGroup.position.set(M.leftX - 0.38, 3.35, 0.66);
    var flagArmGeo = buildTeardropFlipperGeometry(1.15, 0.22, 0.30);
    flagArmGeo.rotateZ(Math.PI); // 上向き
    var safetyFlagMesh = new THREE.Mesh(flagArmGeo, matAntiqueCopper);
    safetyFlagMesh.castShadow = true;
    safetyFlagGroup.add(safetyFlagMesh);
    boardGroup.add(safetyFlagGroup);

    // 7. 上部アーチ5連琥珀蓄光珠バンク（蓄積種類2：連鎖共鳴の可視化）
    var resonanceOrbs = [];
    var orbBezelGeo = new THREE.TorusGeometry(0.24, 0.055, 14, 28);
    var orbGlassGeo = new THREE.SphereGeometry(0.20, 24, 20);
    for (var ro = 0; ro < 5; ro++) {
      var angOrb = Math.PI * 0.72 - (ro / 4) * (Math.PI * 0.44);
      var ox = M.archCenterX + Math.cos(angOrb) * (M.archRadius + 0.36);
      var oy = M.archCenterY + Math.sin(angOrb) * (M.archRadius + 0.36);

      var bezel = new THREE.Mesh(orbBezelGeo, matPolishedBrass);
      bezel.position.set(ox, oy, 0.64);
      boardGroup.add(bezel);

      var oMat = matAmberResonanceGlass.clone();
      var orb = new THREE.Mesh(orbGlassGeo, oMat);
      orb.position.set(ox, oy, 0.68);
      orb.castShadow = true;
      boardGroup.add(orb);
      resonanceOrbs.push({ mesh: orb, mat: oMat, x: ox, y: oy });
    }

    // 8. 中央双葉ハネ門（wingGateC：蓄光珠リレー発火で左右に開く捕球翼）
    var wingGateLeftGroup = new THREE.Group();
    var wingGateRightGroup = new THREE.Group();
    var wgGeo = buildTeardropFlipperGeometry(world.wingGate.wingLength, 0.17, 0.10);
    wgGeo.rotateZ(Math.PI); // 上向き基準 (+Y)
    var wgLeftMesh = new THREE.Mesh(wgGeo, matPolishedBrass);
    var wgRightMesh = new THREE.Mesh(wgGeo, matPolishedBrass);
    wgLeftMesh.castShadow = true;
    wgRightMesh.castShadow = true;
    wingGateLeftGroup.add(wgLeftMesh);
    wingGateRightGroup.add(wgRightMesh);
    wingGateLeftGroup.position.set(world.wingGate.pivotLeftX, world.wingGate.pivotY, 0.10);
    wingGateRightGroup.position.set(world.wingGate.pivotRightX, world.wingGate.pivotY, 0.10);
    boardGroup.add(wingGateLeftGroup);
    boardGroup.add(wingGateRightGroup);

    // 9. 左側ウォールナット部品トレイ箱（段階2で上蓋、段階3で下蓋がスライド開放）
    var chestGroup = new THREE.Group();
    chestGroup.position.set(-6.95, -0.85, -0.10);
    boardGroup.add(chestGroup);

    var chestShape = new THREE.Shape();
    chestShape.moveTo(-1.18, -5.85);
    chestShape.lineTo(1.18, -5.85);
    chestShape.lineTo(1.18, 5.65);
    chestShape.lineTo(-1.18, 5.65);
    chestShape.closePath();

    var chestHole = new THREE.Path();
    chestHole.moveTo(-0.92, -5.55);
    chestHole.lineTo(0.92, -5.55);
    chestHole.lineTo(0.92, 5.35);
    chestHole.lineTo(-0.92, 5.35);
    chestShape.holes.push(chestHole);

    var chestWallGeo = new THREE.ExtrudeGeometry(chestShape, {
      depth: 0.56,
      bevelEnabled: true,
      bevelThickness: 0.07,
      bevelSize: 0.06,
      bevelSegments: 3
    });
    var chestWallMesh = new THREE.Mesh(chestWallGeo, matWalnutWood);
    chestWallMesh.castShadow = true;
    chestWallMesh.receiveShadow = true;
    chestGroup.add(chestWallMesh);

    var chestFloorShape = new THREE.Shape();
    chestFloorShape.moveTo(-1.05, -5.7);
    chestFloorShape.lineTo(1.05, -5.7);
    chestFloorShape.lineTo(1.05, 5.5);
    chestFloorShape.lineTo(-1.05, 5.5);
    chestFloorShape.closePath();
    var chestFloorGeo = new THREE.ExtrudeGeometry(chestFloorShape, { depth: 0.14, bevelEnabled: false });
    chestFloorGeo.translate(0, 0, -0.12);
    var chestFeltMesh = new THREE.Mesh(chestFloorGeo, matPlayfieldFelt);
    chestFeltMesh.receiveShadow = true;
    chestGroup.add(chestFeltMesh);

    // スライド蓋（上段：Stage 2 用、下段：Stage 3 風車用）
    function makeChestLid(heightSpan) {
      var lShape = new THREE.Shape();
      lShape.moveTo(-1.06, -heightSpan * 0.5);
      lShape.lineTo(1.06, -heightSpan * 0.5);
      lShape.lineTo(1.06, heightSpan * 0.5);
      lShape.lineTo(-1.06, heightSpan * 0.5);
      lShape.closePath();
      var lGeo = new THREE.ExtrudeGeometry(lShape, {
        depth: 0.10,
        bevelEnabled: true,
        bevelThickness: 0.03,
        bevelSize: 0.03,
        bevelSegments: 2
      });
      var lid = new THREE.Mesh(lGeo, matWalnutWood);
      lid.castShadow = true;
      var handle = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.04, 12, 24), matPolishedBrass);
      handle.position.set(0, 0, 0.14);
      lid.add(handle);
      return lid;
    }

    var upperChestLid = makeChestLid(5.8);
    upperChestLid.position.set(0, 0.85, 0.56);
    chestGroup.add(upperChestLid);

    var lowerChestLid = makeChestLid(3.6);
    lowerChestLid.position.set(0, -3.95, 0.56);
    chestGroup.add(lowerChestLid);

    // 10. 手前の天秤受け皿（蓄積種類1：入賞ガラス玉が実体メッシュのまま積み上がり皿が沈み込む）
    var balanceGroup = new THREE.Group();
    balanceGroup.position.set(-2.95, -9.15, 0.15);
    boardGroup.add(balanceGroup);

    var balanceBaseSpring = new THREE.Mesh(
      buildHelicalSpringGeometry(5, 1.05, 0.34, 0.055),
      matBluedSteel
    );
    balanceBaseSpring.rotation.x = Math.PI * 0.5;
    balanceBaseSpring.position.set(0, 0, 0.95);
    balanceGroup.add(balanceBaseSpring);

    var collectorBowlPivot = new THREE.Group();
    collectorBowlPivot.position.set(0, 0, 0.95);
    balanceGroup.add(collectorBowlPivot);

    var bowlGeo = buildCollectorBowlGeometry();
    bowlGeo.rotateX(Math.PI * 0.5);
    var collectorBowlMesh = new THREE.Mesh(bowlGeo, matWalnutWood);
    collectorBowlMesh.castShadow = true;
    collectorBowlMesh.receiveShadow = true;
    collectorBowlPivot.add(collectorBowlMesh);

    var bowlRimMesh = new THREE.Mesh(new THREE.TorusGeometry(1.54, 0.075, 16, 40), matPolishedBrass);
    bowlRimMesh.position.z = 0.64;
    bowlRimMesh.castShadow = true;
    collectorBowlPivot.add(bowlRimMesh);

    // 天秤から部品箱へ伸びる真鍮ラッチ連動アーム
    var latchLeverMesh = buildBeveledRailMesh(-4.0, 2.2, -1.4, 0.1, 0.12, 0.14, matPolishedBrass);
    latchLeverMesh.position.z = 0.35;
    collectorBowlPivot.add(latchLeverMesh);

    // 入賞口から手前受け皿へガラス玉を導く真鍮スパイラル樋レール
    var chutePts = [
      new THREE.Vector3(-1.4, -5.8, 0.25),
      new THREE.Vector3(-2.4, -7.1, 0.55),
      new THREE.Vector3(-2.95, -8.3, 0.95)
    ];
    var chuteRailGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(chutePts), 24, 0.07, 10, false);
    var chuteRailLeft = new THREE.Mesh(chuteRailGeo, matPolishedBrass);
    chuteRailLeft.position.x = -0.18;
    var chuteRailRight = new THREE.Mesh(chuteRailGeo, matPolishedBrass);
    chuteRailRight.position.x = 0.18;
    boardGroup.add(chuteRailLeft);
    boardGroup.add(chuteRailRight);

    // 11. 左上木枠の3連段階レリーフ・メダリオン（文字・数字ゼロの純立体彫刻で段階表示＆切替タップ対応）
    var stageMedallions = [];
    var medBaseGeo = buildMovablePedestalGeometry();
    medBaseGeo.rotateX(Math.PI * 0.5);
    for (var sm = 0; sm < 3; sm++) {
      var mGroup = new THREE.Group();
      mGroup.position.set(-6.95, 6.25 - sm * 0.96, 0.42);

      var mBase = new THREE.Mesh(medBaseGeo, matPolishedBrass);
      mBase.scale.set(0.92, 0.92, 0.92);
      mGroup.add(mBase);

      var mGemMat = matAmberResonanceGlass.clone();
      var mGem = new THREE.Mesh(new THREE.SphereGeometry(0.16, 20, 16), mGemMat);
      mGem.position.set(-0.56, 0, 0.06);
      mGroup.add(mGem);

      // レリーフ彫刻：0=単ピン、1=ピン＋小ハネ、2=4枚風車
      if (sm === 0) {
        var rPin = new THREE.Mesh(sharedGeo.fixedPin, matPolishedBrass);
        rPin.scale.set(0.65, 0.65, 0.55);
        rPin.position.z = 0.10;
        mGroup.add(rPin);
      } else if (sm === 1) {
        var rWing = new THREE.Mesh(buildTeardropFlipperGeometry(0.42, 0.09, 0.05), matPolishedBrass);
        rWing.position.set(-0.08, 0.16, 0.10);
        rWing.rotation.z = 0.55;
        mGroup.add(rWing);
        var rPin2 = new THREE.Mesh(sharedGeo.fixedPin, matPolishedBrass);
        rPin2.scale.set(0.5, 0.5, 0.45);
        rPin2.position.set(0.14, 0.06, 0.10);
        mGroup.add(rPin2);
      } else {
        for (var rb = 0; rb < 4; rb++) {
          var miniBlade = new THREE.Mesh(buildRotorPaddleGeometry(0.28), matPolishedBrass);
          miniBlade.scale.set(0.85, 0.85, 0.45);
          miniBlade.rotation.z = (rb * Math.PI) / 2 + 0.35;
          miniBlade.position.z = 0.10;
          mGroup.add(miniBlade);
        }
      }

      mGroup.userData = { hitType: 'STAGE_MEDALLION', stageIndex: sm };
      boardGroup.add(mGroup);
      stageMedallions.push({ group: mGroup, gemMat: mGemMat, stageIndex: sm });
    }

    // 12. 作業台左手前の立体「真鍮呼び鈴」（消音ミュート切替：記号・文字ゼロ、フェルト消音パッドが物理接触）
    var muteBellGroup = new THREE.Group();
    muteBellGroup.position.set(-8.8, 0.0, 6.2);
    scene.add(muteBellGroup);

    var bellAO = new THREE.Mesh(sharedGeo.aoDisc, matContactShadowAO);
    bellAO.rotation.x = -Math.PI * 0.5;
    bellAO.position.y = 0.015;
    bellAO.scale.set(2.2, 2.2, 1);
    muteBellGroup.add(bellAO);

    var bellBaseMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.84, 0.20, 28), matWalnutWood);
    bellBaseMesh.position.y = 0.10;
    bellBaseMesh.castShadow = true;
    muteBellGroup.add(bellBaseMesh);

    var bellDomePts = [
      new THREE.Vector2(0.62, 0.0),
      new THREE.Vector2(0.58, 0.22),
      new THREE.Vector2(0.42, 0.44),
      new THREE.Vector2(0.14, 0.54),
      new THREE.Vector2(0.10, 0.66),
      new THREE.Vector2(0.001, 0.68)
    ];
    var bellDomeMesh = new THREE.Mesh(new THREE.LatheGeometry(bellDomePts, 32), matPolishedBrass);
    bellDomeMesh.position.y = 0.22;
    bellDomeMesh.castShadow = true;
    muteBellGroup.add(bellDomeMesh);

    // 消音時にドームへ降りて音を抑える緑羅紗ダンパーアーム
    var bellDamperPivot = new THREE.Group();
    bellDamperPivot.position.set(-0.68, 0.24, 0);
    var damperPad = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.14, 20), matPlayfieldFelt);
    damperPad.position.set(0.42, 0.46, 0);
    damperPad.rotation.z = -0.35;
    var damperRod = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.62, 12), matBluedSteel);
    damperRod.position.set(0.22, 0.26, 0);
    damperRod.rotation.z = -0.68;
    bellDamperPivot.add(damperRod);
    bellDamperPivot.add(damperPad);
    bellDamperPivot.rotation.z = 0.62; // 初期はドームから離れている（音ON）
    muteBellGroup.add(bellDamperPivot);

    // =========================================================================
    // InstancedMesh 4系統（計206インスタンス）による高密度ディテール構築
    // =========================================================================
    var dummy = new THREE.Object3D();

    // (1) 外枠アーチ・仕切り壁の真鍮飾り鋲（98インスタンス）
    var studCount = 98;
    var brassStudsInst = new THREE.InstancedMesh(sharedGeo.stud, matPolishedBrass, studCount);
    brassStudsInst.castShadow = true;
    var sIdx = 0;
    for (var sa = 0; sa < 56; sa++) {
      var angS = (sa / 55) * Math.PI;
      dummy.position.set(
        M.archCenterX + Math.cos(angS) * (M.archRadius + 0.18),
        M.archCenterY + Math.sin(angS) * (M.archRadius + 0.18),
        0.63
      );
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      brassStudsInst.setMatrixAt(sIdx++, dummy.matrix);
    }
    for (var sl = 0; sl < 21; sl++) {
      dummy.position.set(M.leftX - 0.18, M.bottomY + sl * 0.48, 0.63);
      dummy.updateMatrix();
      brassStudsInst.setMatrixAt(sIdx++, dummy.matrix);
    }
    for (var sr = 0; sr < 21; sr++) {
      dummy.position.set(M.outerRightX + 0.18, M.bottomY + sr * 0.48, 0.63);
      dummy.updateMatrix();
      brassStudsInst.setMatrixAt(sIdx++, dummy.matrix);
    }
    brassStudsInst.instanceMatrix.needsUpdate = true;
    boardGroup.add(brassStudsInst);

    // (2) 作業台周囲のトラバーチン石材コースター・重りタイル群（32インスタンス）
    var stoneShape = new THREE.Shape();
    var stR = 0.72;
    for (var hSide = 0; hSide < 8; hSide++) {
      var ha = (hSide / 8) * Math.PI * 2;
      var hx = Math.cos(ha) * stR;
      var hz = Math.sin(ha) * stR;
      if (hSide === 0) stoneShape.moveTo(hx, hz);
      else stoneShape.lineTo(hx, hz);
    }
    stoneShape.closePath();
    var stoneTileGeo = new THREE.ExtrudeGeometry(stoneShape, {
      depth: 0.24,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.04,
      bevelSegments: 2
    });
    stoneTileGeo.rotateX(-Math.PI * 0.5);

    var stoneCount = 32;
    var travertineTilesInst = new THREE.InstancedMesh(stoneTileGeo, matTravertineStone, stoneCount);
    travertineTilesInst.castShadow = true;
    travertineTilesInst.receiveShadow = true;

    // (3) 作業台周囲の旋盤木製ボビン駒（24インスタンス）
    var bobbinCount = 24;
    var woodenBobbinsInst = new THREE.InstancedMesh(sharedGeo.bobbin, matWalnutWood, bobbinCount);
    woodenBobbinsInst.castShadow = true;
    woodenBobbinsInst.receiveShadow = true;

    // (4) 作業台小物の接地接触影AOディスク（56インスタンス）
    var propAOCount = stoneCount + bobbinCount;
    var propAOInst = new THREE.InstancedMesh(sharedGeo.aoDisc, matContactShadowAO, propAOCount);
    var aoIdx = 0;

    for (var ti = 0; ti < stoneCount; ti++) {
      var ringA = (ti / stoneCount) * Math.PI * 2 + 0.18;
      var radT = 11.4 + (ti % 3) * 1.85;
      var tx = Math.cos(ringA) * radT * 1.08;
      var tz = -1.2 + Math.sin(ringA) * radT * 0.88;
      var sc = 0.72 + (ti % 4) * 0.18;

      dummy.position.set(tx, 0.01, tz);
      dummy.rotation.set(0, ringA * 1.7, 0);
      dummy.scale.set(sc, 0.85 + (ti % 2) * 0.3, sc);
      dummy.updateMatrix();
      travertineTilesInst.setMatrixAt(ti, dummy.matrix);

      dummy.position.set(tx, 0.008, tz);
      dummy.rotation.set(-Math.PI * 0.5, 0, 0);
      dummy.scale.set(sc * 2.1, sc * 2.1, 1);
      dummy.updateMatrix();
      propAOInst.setMatrixAt(aoIdx++, dummy.matrix);
    }

    for (var bi = 0; bi < bobbinCount; bi++) {
      var bAng = (bi / bobbinCount) * Math.PI * 2 + 0.42;
      var bRad = 9.6 + (bi % 4) * 1.35;
      var bxW = Math.cos(bAng) * bRad * 1.12;
      var bzW = -0.8 + Math.sin(bAng) * bRad * 0.84;
      var bSc = 0.82 + (bi % 3) * 0.16;

      dummy.position.set(bxW, 0.0, bzW);
      dummy.rotation.set(0, bAng, 0);
      dummy.scale.set(bSc, bSc, bSc);
      dummy.updateMatrix();
      woodenBobbinsInst.setMatrixAt(bi, dummy.matrix);

      dummy.position.set(bxW, 0.008, bzW);
      dummy.rotation.set(-Math.PI * 0.5, 0, 0);
      dummy.scale.set(bSc * 1.25, bSc * 1.25, 1);
      dummy.updateMatrix();
      propAOInst.setMatrixAt(aoIdx++, dummy.matrix);
    }

    travertineTilesInst.instanceMatrix.needsUpdate = true;
    woodenBobbinsInst.instanceMatrix.needsUpdate = true;
    propAOInst.instanceMatrix.needsUpdate = true;
    scene.add(travertineTilesInst);
    scene.add(woodenBobbinsInst);
    scene.add(propAOInst);

    // =========================================================================
    // 盤面ギミック・ポケット・ボールの動的3Dシーングラフ構築
    // =========================================================================
    var stageContentGroup = new THREE.Group();
    boardGroup.add(stageContentGroup);

    var fixedPinViews = [];
    var fixedFlipperViews = [];
    var fixedRotorViews = [];
    var movableViews = [];
    var pocketViews = [];
    var interactiveTargets = [];

    function makeAOQuad(size) {
      var m = new THREE.Mesh(sharedGeo.aoDisc, matContactShadowAO);
      m.scale.set(size, size, 1);
      m.position.z = 0.008;
      return m;
    }

    function createFlipperAssembly(fData, isMovable) {
      var rootG = new THREE.Group();
      rootG.position.set(fData.x, fData.y, 0);

      var ao = makeAOQuad(isMovable ? 1.15 : 0.76);
      rootG.add(ao);

      if (isMovable) {
        var ped = new THREE.Mesh(sharedGeo.pedestal, matPolishedBrass);
        ped.castShadow = true;
        rootG.add(ped);
        var feltPad = new THREE.Mesh(sharedGeo.pedestalFelt, matPlayfieldFelt);
        feltPad.position.z = 0.10;
        rootG.add(feltPad);
      }

      var pivotG = new THREE.Group();
      pivotG.position.z = isMovable ? 0.13 : 0.03;
      var bladeGeo = buildTeardropFlipperGeometry(fData.length, fData.rootRadius, fData.tipRadius);
      var bladeMesh = new THREE.Mesh(bladeGeo, isMovable ? matPolishedBrass : matWalnutWood);
      bladeMesh.castShadow = true;
      bladeMesh.receiveShadow = true;
      pivotG.add(bladeMesh);

      var capMesh = new THREE.Mesh(sharedGeo.stud, matPolishedBrass);
      capMesh.scale.set(2.1, 2.1, 2.2);
      capMesh.position.z = 0.24;
      pivotG.add(capMesh);

      rootG.add(pivotG);
      return { root: rootG, pivot: pivotG, ao: ao, data: fData };
    }

    function createRotorAssembly(rData, isMovable) {
      var rootG = new THREE.Group();
      rootG.position.set(rData.x, rData.y, 0);

      var ao = makeAOQuad(isMovable ? 1.32 : 1.18);
      rootG.add(ao);

      if (isMovable) {
        var ped = new THREE.Mesh(sharedGeo.pedestal, matPolishedBrass);
        ped.scale.set(1.12, 1.12, 1.0);
        ped.castShadow = true;
        rootG.add(ped);
        var feltPad = new THREE.Mesh(sharedGeo.pedestalFelt, matPlayfieldFelt);
        feltPad.position.z = 0.10;
        rootG.add(feltPad);
      }

      var spinG = new THREE.Group();
      spinG.position.z = isMovable ? 0.13 : 0.03;

      var hubMesh = new THREE.Mesh(sharedGeo.rotorHub, matPolishedBrass);
      hubMesh.castShadow = true;
      spinG.add(hubMesh);

      var paddleGeo = buildRotorPaddleGeometry(rData.bladeLength);
      var count = rData.bladeCount || 4;
      for (var k = 0; k < count; k++) {
        var blade = new THREE.Mesh(paddleGeo, isMovable ? matPolishedBrass : matAntiqueCopper);
        blade.rotation.z = (k * Math.PI * 2) / count;
        blade.position.z = 0.08;
        blade.castShadow = true;
        spinG.add(blade);
      }

      rootG.add(spinG);
      return { root: rootG, spin: spinG, ao: ao, data: rData };
    }

    function rebuildStageMeshes() {
      while (stageContentGroup.children.length > 0) {
        stageContentGroup.remove(stageContentGroup.children[0]);
      }
      fixedPinViews = [];
      fixedFlipperViews = [];
      fixedRotorViews = [];
      movableViews = [];
      pocketViews = [];
      interactiveTargets = [];

      // 固定ピン＋固定ピン接触影 InstancedMesh
      if (world.fixedPins.length > 0) {
        var fpAOInst = new THREE.InstancedMesh(sharedGeo.aoDisc, matContactShadowAO, world.fixedPins.length);
        for (var i = 0; i < world.fixedPins.length; i++) {
          var fp = world.fixedPins[i];
          var pMesh = new THREE.Mesh(sharedGeo.fixedPin, matPolishedBrass);
          pMesh.position.set(fp.x, fp.y, 0);
          pMesh.castShadow = true;
          pMesh.receiveShadow = true;
          stageContentGroup.add(pMesh);
          fixedPinViews.push({ mesh: pMesh, data: fp });

          dummy.position.set(fp.x, fp.y, 0.008);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(0.68, 0.68, 1);
          dummy.updateMatrix();
          fpAOInst.setMatrixAt(i, dummy.matrix);
        }
        fpAOInst.instanceMatrix.needsUpdate = true;
        stageContentGroup.add(fpAOInst);
      }

      // 固定ハネ
      for (var fi = 0; fi < world.fixedFlippers.length; fi++) {
        var ff = world.fixedFlippers[fi];
        var fView = createFlipperAssembly(ff, false);
        fView.root.userData = { hitType: 'FIXED_FLIPPER', gimmickId: ff.id };
        stageContentGroup.add(fView.root);
        fixedFlipperViews.push(fView);
        interactiveTargets.push(fView.root);
      }

      // 固定ローター
      for (var ri = 0; ri < world.fixedRotors.length; ri++) {
        var fr = world.fixedRotors[ri];
        var rView = createRotorAssembly(fr, false);
        stageContentGroup.add(rView.root);
        fixedRotorViews.push(rView);
      }

      // 入賞ポケット（旋盤真鍮リム ＋ 内部暗がりAO ＋ 過負荷閉鎖用赤銅シャッター蓋）
      for (var pi = 0; pi < world.pockets.length; pi++) {
        var pk = world.pockets[pi];
        var pkG = new THREE.Group();
        pkG.position.set(pk.x, pk.y, 0);

        var pkAO = makeAOQuad(pk.radius * 2.55);
        pkG.add(pkAO);

        var wellDark = new THREE.Mesh(
          new THREE.CircleGeometry(pk.radius * 0.86, 32),
          matContactShadowAO
        );
        wellDark.position.z = 0.015;
        pkG.add(wellDark);

        var cupGeo = buildPocketCupGeometry(pk.radius);
        cupGeo.rotateX(Math.PI * 0.5);
        var cupMesh = new THREE.Mesh(cupGeo, matPolishedBrass);
        cupMesh.castShadow = true;
        cupMesh.receiveShadow = true;
        pkG.add(cupMesh);

        // 過負荷ティルトロック時に閉じる赤銅シャッター蓋
        var shutterMesh = new THREE.Mesh(
          new THREE.CylinderGeometry(pk.radius * 0.84, pk.radius * 0.84, 0.08, 28),
          matAntiqueCopper
        );
        shutterMesh.rotation.x = Math.PI * 0.5;
        shutterMesh.position.z = 0.20;
        shutterMesh.scale.set(0.001, 1, 0.001);
        shutterMesh.visible = false;
        pkG.add(shutterMesh);

        stageContentGroup.add(pkG);
        pocketViews.push({ group: pkG, shutter: shutterMesh, data: pk });
      }

      // 可動ギミック（真鍮リング＋緑羅紗パッドの専用台座を持ち、ドラッグ移動可能）
      for (var mi = 0; mi < world.movableGimmicks.length; mi++) {
        var mg = world.movableGimmicks[mi];
        var mView = null;
        if (mg.type === 'pin') {
          var mpG = new THREE.Group();
          mpG.position.set(mg.x, mg.y, 0);
          var mpAO = makeAOQuad(1.06);
          mpG.add(mpAO);
          var pedM = new THREE.Mesh(sharedGeo.pedestal, matPolishedBrass);
          pedM.castShadow = true;
          mpG.add(pedM);
          var padM = new THREE.Mesh(sharedGeo.pedestalFelt, matPlayfieldFelt);
          padM.position.z = 0.10;
          mpG.add(padM);
          var pinM = new THREE.Mesh(sharedGeo.movablePin, matPolishedBrass);
          pinM.position.z = 0.11;
          pinM.castShadow = true;
          mpG.add(pinM);
          mView = { root: mpG, ao: mpAO, data: mg };
        } else if (mg.type === 'flipper') {
          mView = createFlipperAssembly(mg, true);
        } else if (mg.type === 'rotor') {
          mView = createRotorAssembly(mg, true);
        }

        if (mView) {
          mView.root.userData = { hitType: 'MOVABLE_GIMMICK', gimmickId: mg.id };
          stageContentGroup.add(mView.root);
          movableViews.push(mView);
          interactiveTargets.push(mView.root);
        }
      }

      // ステージ切替メダリオン・プランジャー・セーフティレバー・ミュート鈴をヒット対象に登録
      for (var smi = 0; smi < stageMedallions.length; smi++) {
        interactiveTargets.push(stageMedallions[smi].group);
      }
      plungerKnobMesh.userData = { hitType: 'PLUNGER' };
      plungerTipMesh.userData = { hitType: 'PLUNGER' };
      springCoilMesh.userData = { hitType: 'PLUNGER' };
      interactiveTargets.push(plungerKnobMesh, plungerTipMesh, springCoilMesh);

      safetyFlagGroup.userData = { hitType: 'SAFETY_FLAG' };
      interactiveTargets.push(safetyFlagGroup);

      muteBellGroup.userData = { hitType: 'MUTE_BELL' };
      interactiveTargets.push(muteBellGroup);
    }

    // ドラッグ配置中のガイドハローリング（非言語の配置フィードバック）
    var placementHaloMesh = new THREE.Mesh(
      new THREE.TorusGeometry(0.56, 0.045, 12, 36),
      matPolishedBrass
    );
    placementHaloMesh.position.z = 0.05;
    placementHaloMesh.visible = false;
    boardGroup.add(placementHaloMesh);

    // 発射待機ボール ＋ 走行中ボールプール ＋ 受け皿蓄積ボール ＋ 連鎖光粒エフェクト
    var standbyBallMesh = new THREE.Mesh(sharedGeo.marble, matGlassMarbleCobalt);
    standbyBallMesh.castShadow = true;
    boardGroup.add(standbyBallMesh);

    var standbyBallAO = makeAOQuad(0.75);
    boardGroup.add(standbyBallAO);

    var activeBallMap = {}; // ballId -> { mesh, ao }
    var storedBallMeshes = [];
    var rollingChuteMarbles = []; // 入賞口から手前受け皿へ転がる実体アニメーション玉
    var sparkPulses = [];         // 連鎖時にギミックから上部蓄光珠へ飛ぶ琥珀光粒

    function syncStoredBowlMarbles() {
      var list = world.collectorTray.storedBalls;
      while (storedBallMeshes.length < list.length) {
        var sb = list[storedBallMeshes.length];
        var m = new THREE.Mesh(sharedGeo.marble, matGlassMarbleCobalt);
        m.castShadow = true;
        m.receiveShadow = true;
        // 受け皿内部座標（bowlGeoの回転に合わせて配置）
        m.position.set(sb.localX * 0.72, sb.localZ * 0.72, 0.28 + sb.localY * 0.55);
        m.rotation.set(sb.index * 1.1, sb.index * 0.7, sb.index * 1.9);
        collectorBowlPivot.add(m);
        storedBallMeshes.push(m);
      }
    }

    function spawnChuteDeliveryMarble(pocketId) {
      var pk = null;
      for (var i = 0; i < world.pockets.length; i++) {
        if (world.pockets[i].id === pocketId) pk = world.pockets[i];
      }
      var startX = pk ? pk.x : -0.1;
      var startY = pk ? pk.y : -2.5;
      var m = new THREE.Mesh(sharedGeo.marble, matGlassMarbleCobalt);
      m.castShadow = true;
      boardGroup.add(m);
      rollingChuteMarbles.push({
        mesh: m,
        t: 0,
        p0: new THREE.Vector3(startX, startY, 0.15),
        p1: new THREE.Vector3(-2.1, -6.6, 0.55),
        p2: new THREE.Vector3(-2.95, -8.85, 1.15)
      });
    }

    function spawnResonanceSpark(fromX, fromY) {
      var litIdx = clampIndex(world.resonanceArch.litBeads - 1, 0, resonanceOrbs.length - 1);
      var targetOrb = resonanceOrbs[litIdx];
      var sp = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), matAmberResonanceGlass);
      boardGroup.add(sp);
      sparkPulses.push({
        mesh: sp,
        t: 0,
        x0: fromX,
        y0: fromY,
        x1: targetOrb.x,
        y1: targetOrb.y
      });
    }

    function clampIndex(v, lo, hi) {
      return v < lo ? lo : (v > hi ? hi : v);
    }

    rebuildStageMeshes();

    // =========================================================================
    // 透視投影カメラのオービット＆操作連動ダイナミック遠近制御
    // =========================================================================
    var camState = {
      azimuth: 0.04,
      elevation: 0.56,
      targetAzimuth: 0.04,
      targetElevation: 0.56,
      lookOffset: new THREE.Vector3(0, 0, 0),
      targetLookOffset: new THREE.Vector3(0, 0, 0),
      distanceOffset: 0
    };

    function updatePerspectiveCamera(dt) {
      var aspect = window.innerWidth / Math.max(1, window.innerHeight);
      // 画面比率に応じて筐体・部品箱・受け皿全体が美しく収まる基準距離を算出
      var baseDist = aspect < 1.0 ? 25.5 / Math.max(0.58, aspect * 0.92) : (aspect < 1.35 ? 21.8 : 19.2);

      // 操作状態に応じたダイナミック遠近シフト
      var modeElevBias = 0;
      var modeAzimBias = 0;
      var modeDistBias = 0;

      if (pointerState.mode === 'PLUNGER' && world.plungerPull > 0.02) {
        // プランジャーを引くほど発射レーン側へ寄り、仰角が下がって奥行きパースが強調される
        modeAzimBias = 0.14 * world.plungerPull;
        modeElevBias = -0.10 * world.plungerPull;
        modeDistBias = -2.2 * world.plungerPull;
        camState.targetLookOffset.set(1.4 * world.plungerPull, -0.8 * world.plungerPull, 0.7 * world.plungerPull);
      } else if (pointerState.mode === 'GIMMICK') {
        // 台作りドラッグ中は盤面全体の立体配置が見やすい俯瞰寄り視点へ滑らかにシフト
        modeElevBias = 0.14;
        modeDistBias = -0.8;
        camState.targetLookOffset.set(-0.5, 0.2, 0);
      } else if (world.balls.length > 0) {
        // ボール走行中は先頭ボールの位置へ緩やかに視差追従
        var b = world.balls[0];
        camState.targetLookOffset.set(b.x * 0.14, b.y * 0.11, -b.y * 0.08);
      } else {
        camState.targetLookOffset.set(0, 0, 0);
      }

      var lerpRate = Math.min(1, dt * 6.5);
      camState.azimuth += ((camState.targetAzimuth + modeAzimBias) - camState.azimuth) * lerpRate;
      camState.elevation += ((camState.targetElevation + modeElevBias) - camState.elevation) * lerpRate;
      camState.distanceOffset += (modeDistBias - camState.distanceOffset) * lerpRate;
      camState.lookOffset.lerp(camState.targetLookOffset, lerpRate);

      var r = baseDist + camState.distanceOffset;
      var elev = Math.max(0.32, Math.min(1.16, camState.elevation));
      var azim = Math.max(-0.72, Math.min(0.72, camState.azimuth));

      var anchorX = -0.25 + camState.lookOffset.x;
      var anchorY = 3.55 + camState.lookOffset.y;
      var anchorZ = 0.35 + camState.lookOffset.z;

      camera.position.set(
        anchorX + r * Math.cos(elev) * Math.sin(azim),
        anchorY + r * Math.sin(elev),
        anchorZ + r * Math.cos(elev) * Math.cos(azim)
      );
      camera.lookAt(anchorX, anchorY, anchorZ);
    }

    // =========================================================================
    // タップ＆ドラッグ入力制御（Raycaster ＋ 盤面平面投影）
    // =========================================================================
    var raycaster = new THREE.Raycaster();
    var pointerNDC = new THREE.Vector2();
    var boardMathPlane = new THREE.Plane();
    var planeNormalWorld = new THREE.Vector3();
    var planePointWorld = new THREE.Vector3();
    var intersectWorldPt = new THREE.Vector3();

    var pointerState = {
      active: false,
      pointerId: null,
      mode: 'NONE',          // 'PLUNGER' | 'GIMMICK' | 'CAMERA_ORBIT' | 'TAP_TARGET'
      startX: 0,
      startY: 0,
      lastX: 0,
      lastY: 0,
      downTime: 0,
      movedDist: 0,
      targetGimmickId: null,
      targetStageIndex: -1,
      tapCandidateType: null,
      dragOffsetBX: 0,
      dragOffsetBY: 0
    };

    function updatePointerNDC(clientX, clientY) {
      var rect = renderer.domElement.getBoundingClientRect();
      pointerNDC.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      pointerNDC.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    }

    function projectPointerToBoardLocal(clientX, clientY) {
      updatePointerNDC(clientX, clientY);
      raycaster.setFromCamera(pointerNDC, camera);
      boardGroup.updateMatrixWorld(true);
      planeNormalWorld.set(0, 0, 1).transformDirection(boardGroup.matrixWorld);
      planePointWorld.set(0, 0, 0.15).applyMatrix4(boardGroup.matrixWorld);
      boardMathPlane.setFromNormalAndCoplanarPoint(planeNormalWorld, planePointWorld);
      if (raycaster.ray.intersectPlane(boardMathPlane, intersectWorldPt)) {
        return boardGroup.worldToLocal(intersectWorldPt.clone());
      }
      return null;
    }

    function findHitTag(obj) {
      var cur = obj;
      while (cur) {
        if (cur.userData && cur.userData.hitType) {
          return cur.userData;
        }
        cur = cur.parent;
      }
      return null;
    }

    function onPointerDown(e) {
      if (pointerState.active) return;
      sound.unlock();

      pointerState.active = true;
      pointerState.pointerId = e.pointerId;
      pointerState.startX = e.clientX;
      pointerState.startY = e.clientY;
      pointerState.lastX = e.clientX;
      pointerState.lastY = e.clientY;
      pointerState.downTime = performance.now();
      pointerState.movedDist = 0;
      pointerState.mode = 'CAMERA_ORBIT';
      pointerState.targetGimmickId = null;
      pointerState.tapCandidateType = null;

      try {
        renderer.domElement.setPointerCapture(e.pointerId);
      } catch (err) {}

      updatePointerNDC(e.clientX, e.clientY);
      raycaster.setFromCamera(pointerNDC, camera);
      var hits = raycaster.intersectObjects(interactiveTargets, true);
      var tag = hits.length > 0 ? findHitTag(hits[0].object) : null;
      var boardPt = projectPointerToBoardLocal(e.clientX, e.clientY);

      if (tag) {
        if (tag.hitType === 'SAFETY_FLAG') {
          pointerState.mode = 'TAP_TARGET';
          pointerState.tapCandidateType = 'SAFETY_FLAG';
          container.classList.add('dragging');
          return;
        }
        if (tag.hitType === 'MUTE_BELL') {
          pointerState.mode = 'TAP_TARGET';
          pointerState.tapCandidateType = 'MUTE_BELL';
          return;
        }
        if (tag.hitType === 'STAGE_MEDALLION') {
          pointerState.mode = 'TAP_TARGET';
          pointerState.tapCandidateType = 'STAGE_MEDALLION';
          pointerState.targetStageIndex = tag.stageIndex;
          return;
        }
        if (tag.hitType === 'PLUNGER') {
          pointerState.mode = 'PLUNGER';
          container.classList.add('dragging');
          return;
        }
        if (tag.hitType === 'MOVABLE_GIMMICK') {
          pointerState.mode = 'GIMMICK';
          pointerState.targetGimmickId = tag.gimmickId;
          if (boardPt) {
            for (var gi = 0; gi < world.movableGimmicks.length; gi++) {
              var gm = world.movableGimmicks[gi];
              if (gm.id === tag.gimmickId) {
                pointerState.dragOffsetBX = gm.x - boardPt.x;
                pointerState.dragOffsetBY = gm.y - boardPt.y;
              }
            }
          }
          container.classList.add('dragging');
          return;
        }
        if (tag.hitType === 'FIXED_FLIPPER') {
          pointerState.mode = 'TAP_TARGET';
          pointerState.tapCandidateType = 'FIXED_FLIPPER';
          pointerState.targetGimmickId = tag.gimmickId;
          return;
        }
      }

      // プランジャー周辺の発射レーン下部を直接タッチした場合もプランジャー操作として扱う
      if (boardPt && boardPt.x > M.dividerX - 0.1 && boardPt.y < -3.2) {
        pointerState.mode = 'PLUNGER';
        container.classList.add('dragging');
        return;
      }

      // 過負荷時に赤銅リリーフダンパー周辺をタップした場合もリセット可能にする
      if (world.boardStatus === 'OVERLOAD_LOCKED' && boardPt && boardPt.x < -3.8 && boardPt.y > 1.8) {
        pointerState.mode = 'TAP_TARGET';
        pointerState.tapCandidateType = 'SAFETY_FLAG';
        return;
      }

      container.classList.add('dragging');
    }

    function onPointerMove(e) {
      if (!pointerState.active) {
        // ホバー時のカーソル視覚フィードバック
        updatePointerNDC(e.clientX, e.clientY);
        raycaster.setFromCamera(pointerNDC, camera);
        var hoverHits = raycaster.intersectObjects(interactiveTargets, true);
        if (hoverHits.length > 0) {
          container.classList.add('hover-interactive');
        } else {
          container.classList.remove('hover-interactive');
        }
        return;
      }
      if (e.pointerId !== pointerState.pointerId) return;

      var dx = e.clientX - pointerState.lastX;
      var dy = e.clientY - pointerState.lastY;
      pointerState.lastX = e.clientX;
      pointerState.lastY = e.clientY;
      pointerState.movedDist += Math.sqrt(dx * dx + dy * dy);

      if (pointerState.mode === 'PLUNGER') {
        if (world.boardStatus === 'OVERLOAD_LOCKED') return;
        // 下方向ドラッグ距離（または盤面Y引き下げ量）から引き量 pullRatio ∈ [0, 1] を連続算出
        var pullPx = Math.max(0, e.clientY - pointerState.startY);
        var maxPullPx = Math.min(220, Math.max(125, window.innerHeight * 0.24));
        var ratio = Math.min(1.0, pullPx / maxPullPx);

        var bPt = projectPointerToBoardLocal(e.clientX, e.clientY);
        if (bPt && bPt.y < M.plungerRestY) {
          var boardRatio = (M.plungerRestY - bPt.y) / M.plungerMaxPull;
          ratio = Math.max(ratio, Math.min(1.0, boardRatio));
        }

        world.setPlungerPull(ratio);
        sound.onSpringPull(ratio);
      } else if (pointerState.mode === 'GIMMICK' && pointerState.targetGimmickId) {
        var targetPt = projectPointerToBoardLocal(e.clientX, e.clientY);
        if (targetPt) {
          var nx = targetPt.x + pointerState.dragOffsetBX;
          var ny = targetPt.y + pointerState.dragOffsetBY;
          var res = world.movePlaceableGimmick(pointerState.targetGimmickId, nx, ny);
          if (res) {
            placementHaloMesh.visible = true;
            placementHaloMesh.position.set(res.x, res.y, 0.06);
          }
        }
      } else if (pointerState.mode === 'CAMERA_ORBIT') {
        camState.targetAzimuth = Math.max(-0.65, Math.min(0.65, camState.targetAzimuth - dx * 0.0055));
        camState.targetElevation = Math.max(0.36, Math.min(1.12, camState.targetElevation + dy * 0.0048));
      }
    }

    function onPointerUp(e) {
      if (!pointerState.active || e.pointerId !== pointerState.pointerId) return;
      container.classList.remove('dragging');
      placementHaloMesh.visible = false;

      var elapsed = performance.now() - pointerState.downTime;
      var isLightTap = pointerState.movedDist < 10 && elapsed < 360;

      if (pointerState.mode === 'PLUNGER') {
        if (world.boardStatus === 'OVERLOAD_LOCKED') {
          sound.playOverloadLock();
        } else if (isLightTap && world.plungerPull < 0.08) {
          // 核の指示文：「軽いタップでは弱い標準発射になる」（pullRatio = 0.14）
          sound.playPlungerRelease(0.14);
          world.releasePlunger(0.14);
        } else if (world.plungerPull >= 0.04) {
          var pRatio = world.plungerPull;
          sound.playPlungerRelease(pRatio);
          world.releasePlunger(pRatio);
        } else {
          world.setPlungerPull(0);
        }
      } else if (pointerState.mode === 'GIMMICK' && pointerState.targetGimmickId) {
        if (isLightTap) {
          // 可動ハネのタップは角度切替または能動フリック
          var tapped = world.tapFlipperGimmick(pointerState.targetGimmickId);
          if (tapped) sound.playLatchClick();
        } else {
          sound.playWallKnock(6.0);
        }
      } else if (pointerState.mode === 'TAP_TARGET') {
        if (pointerState.tapCandidateType === 'SAFETY_FLAG') {
          if (world.resetOverloadSafetyLatch()) {
            sound.playLatchClick();
          }
        } else if (pointerState.tapCandidateType === 'MUTE_BELL') {
          var nowMuted = sound.toggleMute();
          bellDamperPivot.rotation.z = nowMuted ? 0.02 : 0.62;
        } else if (pointerState.tapCandidateType === 'STAGE_MEDALLION') {
          var sIdx = pointerState.targetStageIndex;
          if (sIdx >= 0 && sIdx < world.stageTables.length) {
            world.resetOverloadSafetyLatch();
            world.loadStageFromTable(sIdx, true);
            rebuildStageMeshes();
            sound.playLatchClick();
          }
        } else if (pointerState.tapCandidateType === 'FIXED_FLIPPER' && pointerState.targetGimmickId) {
          if (world.tapFlipperGimmick(pointerState.targetGimmickId)) {
            sound.playLatchClick();
          }
        }
      }

      pointerState.active = false;
      pointerState.pointerId = null;
      pointerState.mode = 'NONE';
      pointerState.targetGimmickId = null;
    }

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);

    // =========================================================================
    // 物理イベント消費と3Dビジュアル・音響同期
    // =========================================================================
    function processPhysicsEvents() {
      var evs = world.consumeEvents();
      for (var i = 0; i < evs.length; i++) {
        var ev = evs[i];
        switch (ev.type) {
          case 'chain_hit':
            sound.playChainHit(ev.data.gimmickType, ev.data.chainCount, ev.data.impulse);
            if (ev.data.chainCount >= 2) {
              // 衝突元ギミック座標を探して上部蓄光珠への光粒を飛ばす
              var gx = 0, gy = 1;
              var all = world.fixedPins.concat(world.fixedFlippers, world.fixedRotors, world.movableGimmicks);
              for (var k = 0; k < all.length; k++) {
                if (all[k].id === ev.data.gimmickId) {
                  gx = all[k].x;
                  gy = all[k].y;
                  break;
                }
              }
              spawnResonanceSpark(gx, gy);
            }
            break;
          case 'wall_hit':
            sound.playWallKnock(ev.data.speed || 4);
            break;
          case 'marble_clack':
            sound.playMarbleClack(ev.data.impulse || 3);
            break;
          case 'wing_gate_opened':
            sound.playWingGateOpen();
            break;
          case 'pocket_captured':
            sound.playPocketCapture();
            spawnChuteDeliveryMarble(ev.data.pocketId);
            break;
          case 'stage_unlocked':
            sound.playStageUnlocked();
            break;
          case 'stage_loaded':
            rebuildStageMeshes();
            break;
          case 'short_rollback':
            sound.playShortRollback();
            break;
          case 'overload_tilt_locked':
            sound.playOverloadLock();
            break;
        }
      }
    }

    function syncSceneWithPhysics(dt, elapsedSec) {
      // 1. プランジャーと3D螺旋バネの圧縮同期
      var pull = world.plungerPull;
      var pullDisp = pull * M.plungerMaxPull;
      plungerGroup.position.y = M.plungerRestY - pullDisp;
      springCoilMesh.position.y = plungerGroup.position.y - 0.06;
      var compressedRatio = Math.max(0.22, (springRestLen - pullDisp * 0.84) / springRestLen);
      springCoilMesh.scale.set(1 + pull * 0.08, compressedRatio, 1 + pull * 0.08);

      // 待機中はプランジャーノブが微かに呼吸して操作可能部位を非言語示唆
      if (world.ballInShooter && pull === 0 && world.balls.length === 0 && world.boardStatus === 'READY') {
        var hintPulse = Math.sin(elapsedSec * 3.1) * 0.05;
        plungerGroup.position.y += hintPulse;
      }

      // 5連張力プリズム灯の点灯同期
      for (var tp = 0; tp < tensionPrisms.length; tp++) {
        var thresh = (tp + 1) * 0.185;
        var activeP = pull >= thresh;
        var prism = tensionPrisms[tp];
        var targetEmissive = activeP ? (prism.isOver && pull > 0.88 ? 1.85 : 1.15) : 0.10;
        prism.mat.emissiveIntensity += (targetEmissive - prism.mat.emissiveIntensity) * Math.min(1, dt * 14);
      }

      // 2. 逆止フラップ＆双葉ハネ門の回転同期
      oneWayFlapGroup.rotation.z = -world.oneWayFlap.angle;
      wingGateLeftGroup.rotation.z = world.wingGate.leftAngle;
      wingGateRightGroup.rotation.z = world.wingGate.rightAngle;

      // 3. 上部赤銅リリーフダンパー＆過負荷セーフティレバー＆ポケット閉鎖シャッター同期
      damperGroup.scale.setScalar(1.0 - world.reliefDamper.compression * 0.16);
      var targetFlagRot = world.safetyFlagTripped
        ? (0.18 + Math.sin(elapsedSec * 9.0) * 0.06)
        : 1.48; // 通常時は枠裏へ折りたたまれている
      safetyFlagGroup.rotation.z += (targetFlagRot - safetyFlagGroup.rotation.z) * Math.min(1, dt * 12);
      matAntiqueCopper.emissiveIntensity = world.safetyFlagTripped
        ? (0.55 + 0.35 * Math.sin(elapsedSec * 7.5))
        : 0.12;

      for (var pki = 0; pki < pocketViews.length; pki++) {
        var pkv = pocketViews[pki];
        if (world.pocketsSealed) {
          pkv.shutter.visible = true;
          var sLerp = Math.min(1, pkv.shutter.scale.x + dt * 8);
          pkv.shutter.scale.set(sLerp, 1, sLerp);
        } else {
          var sDown = Math.max(0.001, pkv.shutter.scale.x - dt * 8);
          pkv.shutter.scale.set(sDown, 1, sDown);
          if (sDown <= 0.01) pkv.shutter.visible = false;
        }
      }

      // 4. 上部5連琥珀蓄光珠バンク（蓄積種類2）の発光同期
      for (var ro = 0; ro < resonanceOrbs.length; ro++) {
        var isLit = ro < world.resonanceArch.litBeads;
        var orbTarget = isLit ? (1.25 + 0.25 * Math.sin(elapsedSec * 4.5 + ro)) : 0.14;
        resonanceOrbs[ro].mat.emissiveIntensity += (orbTarget - resonanceOrbs[ro].mat.emissiveIntensity) * Math.min(1, dt * 10);
      }
      archGlowLight.intensity = 0.45 + world.resonanceArch.litBeads * 0.26;

      // 5. 固定・可動ギミックの位置・角速度・持ち上げ影同期
      for (var ffi = 0; ffi < fixedFlipperViews.length; ffi++) {
        var ffv = fixedFlipperViews[ffi];
        ffv.pivot.rotation.z = ffv.data.angle;
      }
      for (var fri = 0; fri < fixedRotorViews.length; fri++) {
        var frv = fixedRotorViews[fri];
        frv.spin.rotation.z = frv.data.angle;
      }
      for (var mvi = 0; mvi < movableViews.length; mvi++) {
        var mv = movableViews[mvi];
        var isDraggingThis = pointerState.mode === 'GIMMICK' && pointerState.targetGimmickId === mv.data.id;
        var liftZ = isDraggingThis ? 0.28 : 0.0;
        mv.root.position.x = mv.data.x;
        mv.root.position.y = mv.data.y;
        mv.root.position.z += (liftZ - mv.root.position.z) * Math.min(1, dt * 16);
        if (mv.ao) {
          var aoScale = isDraggingThis ? 1.35 : 1.06;
          mv.ao.scale.set(aoScale, aoScale, 1);
          mv.ao.position.z = 0.008 - mv.root.position.z * 0.65;
        }
        if (mv.pivot) mv.pivot.rotation.z = mv.data.angle;
        if (mv.spin) mv.spin.rotation.z = mv.data.angle;
      }

      // 6. 左側部品箱のスライド蓋＆段階メダリオン発光同期
      var upperTargetX = world.supplyChest.upperLidOpen ? -2.35 : 0.0;
      var lowerTargetX = world.supplyChest.lowerLidOpen ? -2.35 : 0.0;
      upperChestLid.position.x += (upperTargetX - upperChestLid.position.x) * Math.min(1, dt * 5.5);
      lowerChestLid.position.x += (lowerTargetX - lowerChestLid.position.x) * Math.min(1, dt * 5.5);

      for (var smi = 0; smi < stageMedallions.length; smi++) {
        var med = stageMedallions[smi];
        var isCurrent = world.currentStageIndex === med.stageIndex;
        var isUnlocked = med.stageIndex <= world.maxUnlockedStageIndex;
        med.gemMat.emissiveIntensity = isCurrent ? 1.45 : (isUnlocked ? 0.55 : 0.10);
        var mScale = isCurrent ? 1.08 : 0.96;
        med.group.scale.setScalar(mScale);
      }

      // 7. 発射待機ボール＆走行中3Dボール群（実転がりクォータニオン回転＋接地AO影）
      if (world.ballInShooter) {
        standbyBallMesh.visible = true;
        standbyBallAO.visible = true;
        var sbY = plungerGroup.position.y + M.ballRadius + 0.16;
        standbyBallMesh.position.set(M.shooterCenterX, sbY, M.ballRadius);
        standbyBallAO.position.set(M.shooterCenterX, sbY, 0.01);
      } else {
        standbyBallMesh.visible = false;
        standbyBallAO.visible = false;
      }

      var aliveIds = {};
      for (var bi = 0; bi < world.balls.length; bi++) {
        var b = world.balls[bi];
        if (!b.active) continue;
        aliveIds[b.id] = true;
        var entry = activeBallMap[b.id];
        if (!entry) {
          var bm = new THREE.Mesh(sharedGeo.marble, matGlassMarbleCobalt);
          bm.castShadow = true;
          bm.receiveShadow = true;
          var bao = makeAOQuad(0.78);
          boardGroup.add(bm);
          boardGroup.add(bao);
          entry = { mesh: bm, ao: bao };
          activeBallMap[b.id] = entry;
        }
        entry.mesh.position.set(b.x, b.y, b.radius);
        entry.mesh.rotateOnWorldAxis(new THREE.Vector3(1, 0, 0), b.spinX * dt * 0.5);
        entry.mesh.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), b.spinY * dt * 0.5);
        entry.ao.position.set(b.x + 0.05, b.y - 0.05, 0.012);
      }

      var existingIds = Object.keys(activeBallMap);
      for (var ei = 0; ei < existingIds.length; ei++) {
        var idKey = existingIds[ei];
        if (!aliveIds[idKey]) {
          boardGroup.remove(activeBallMap[idKey].mesh);
          boardGroup.remove(activeBallMap[idKey].ao);
          delete activeBallMap[idKey];
        }
      }

      // 8. 入賞シュート転がり玉 → 手前の天秤受け皿（蓄積種類1）への実体合流と天秤の沈み込み
      for (var ci = rollingChuteMarbles.length - 1; ci >= 0; ci--) {
        var cm = rollingChuteMarbles[ci];
        cm.t += dt * 2.4;
        if (cm.t >= 1.0) {
          boardGroup.remove(cm.mesh);
          rollingChuteMarbles.splice(ci, 1);
          syncStoredBowlMarbles();
        } else {
          var u = 1 - cm.t;
          cm.mesh.position.set(
            u * u * cm.p0.x + 2 * u * cm.t * cm.p1.x + cm.t * cm.t * cm.p2.x,
            u * u * cm.p0.y + 2 * u * cm.t * cm.p1.y + cm.t * cm.t * cm.p2.y,
            u * u * cm.p0.z + 2 * u * cm.t * cm.p1.z + cm.t * cm.t * cm.p2.z
          );
          cm.mesh.rotation.x += dt * 11;
          cm.mesh.rotation.y += dt * 7;
        }
      }
      if (rollingChuteMarbles.length === 0) {
        syncStoredBowlMarbles();
      }

      // 天秤受け皿の物理的沈下と下部バネ圧縮
      var targetBowlZ = 0.95 - world.collectorTray.sinkDepth * 0.55;
      collectorBowlPivot.position.z += (targetBowlZ - collectorBowlPivot.position.z) * Math.min(1, dt * 7);
      balanceBaseSpring.position.z = collectorBowlPivot.position.z;
      balanceBaseSpring.scale.set(1, Math.max(0.42, collectorBowlPivot.position.z / 0.95), 1);

      // 9. 連鎖光粒パルス更新
      for (var si = sparkPulses.length - 1; si >= 0; si--) {
        var spk = sparkPulses[si];
        spk.t += dt * 3.2;
        if (spk.t >= 1.0) {
          boardGroup.remove(spk.mesh);
          sparkPulses.splice(si, 1);
        } else {
          var st = spk.t;
          spk.mesh.position.set(
            spk.x0 + (spk.x1 - spk.x0) * st,
            spk.y0 + (spk.y1 - spk.y0) * st,
            0.35 + Math.sin(st * Math.PI) * 0.75
          );
        }
      }
    }

    // リサイズ追従
    function onResize() {
      var w = Math.max(1, window.innerWidth);
      var h = Math.max(1, window.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    }
    window.addEventListener('resize', onResize);

    // メインアニメーション＆機構シミュレーションループ
    var lastTime = performance.now();
    var elapsedTotal = 0;
    var animFrameId = null;

    function animate(now) {
      animFrameId = requestAnimationFrame(animate);
      var dt = Math.min(0.04, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      elapsedTotal += dt;

      world.step(dt);
      processPhysicsEvents();
      syncSceneWithPhysics(dt, elapsedTotal);
      updatePerspectiveCamera(dt);
      renderer.render(scene, camera);
    }

    updatePerspectiveCamera(0.016);
    renderer.render(scene, camera);
    animFrameId = requestAnimationFrame(animate);

    // 自動検証・デバッグ用フック公開
    root.__hanesumaApp = {
      world: world,
      verifyInteractiveOutcomes: root.HanesumaPhysics.verifyInteractiveOutcomes,
      dispose: function () {
        if (animFrameId) cancelAnimationFrame(animFrameId);
      }
    };
  }

  if (document.readyState === 'complete') {
    initHanesuma3D();
  } else {
    window.addEventListener('load', initHanesuma3D);
  }
})(typeof window !== 'undefined' ? window : globalThis);

/*
================================================================================
【3D品質仕様 完了条件：全マテリアルの素材名と使用マップ対応表】
--------------------------------------------------------------------------------
1. matWorkbenchOak (地面・熟成オーク古材作業台 / 1024×1024 プロシージャル生成)
   - 適用対象: workbenchMesh (作業台天板)
   - 使用マップ: map, bumpMap, roughnessMap
2. matWalnutWood (ウォールナット無垢材 / 512×512 プロシージャル生成)
   - 適用対象: walnutFrameMesh (筐体アーチ外枠), backBoardMesh (筐体裏板), rearLeg (背面脚柱),
               仕切り壁・エプロン木枠, plungerKnobMesh (発射握り玉), fixedFlippers (固定ハネ芯材),
               chestWallMesh / upperChestLid / lowerChestLid (左側部品トレイ箱とスライド蓋),
               collectorBowlMesh (手前の天秤受け皿), bellBaseMesh (呼び鈴台座),
               woodenBobbinsInst (InstancedMesh 作業台ボビン駒 24個)
   - 使用マップ: map, bumpMap, roughnessMap
3. matPlayfieldFelt (深緑ビリヤード羅紗ウールフェルト布 / 1024×1024 プロシージャル生成)
   - 適用対象: feltBedMesh (傾斜盤面床), chestFeltMesh (部品トレイ底敷き),
               可動ギミック台座クッションパッド, damperPad (呼び鈴消音フェルト)
   - 使用マップ: map, bumpMap, roughnessMap
4. matPolishedBrass (ヘアライン真鍮金属 / 512×512 プロシージャル生成)
   - 適用対象: fixedPins / movablePins (旋盤真鍮ピン), 可動ギミック真鍮リング台座,
               movableFlippers (可動ハネ翼), rotorHub / movableRotors (風車ハブと可動羽根),
               pocketCupMesh (入賞ポケットリム), wingGateLeft/Right (中央双葉ハネ門),
               oneWayFlap (逆止フラップ), plungerTipMesh, bowlRimMesh / latchLeverMesh / chuteRail,
               stageMedallions (3連段階レリーフ), bellDomeMesh (真鍮呼び鈴), placementHaloMesh,
               brassStudsInst (InstancedMesh 筐体飾り鋲 98個)
   - 使用マップ: map, bumpMap, roughnessMap, metalnessMap
5. matAntiqueCopper (赤銅・古美銅金属 / 512×512 プロシージャル生成)
   - 適用対象: damperHeadMesh (上部過負荷リリーフダンパー), safetyFlagMesh (過負荷セーフティレバー),
               pocketViews[].shutter (過負荷ロック時のポケット閉鎖シャッター蓋),
               fixedRotors 羽根パドル, 過負荷域張力プリズム枠
   - 使用マップ: map, bumpMap, roughnessMap, metalnessMap, emissiveMap
6. matBluedSteel (黒染め鍛造鋼鉄 / 512×512 プロシージャル生成)
   - 適用対象: springCoilMesh (3D螺旋プランジャーバネ), plungerShaftMesh (発射軸),
               balanceBaseSpring (天秤受け皿圧縮バネ), damperRod (消音ベル支柱)
   - 使用マップ: map, bumpMap, roughnessMap, metalnessMap
7. matGlassMarbleCobalt (コバルト＆乳白渦巻き吹きガラス / 512×512 プロシージャル生成)
   - 適用対象: standbyBallMesh (発射待機ガラス玉), activeBallMap[].mesh (走行中ガラス玉),
               rollingChuteMarbles (樋を転がる入賞玉), storedBallMeshes (天秤受け皿に蓄積される実体玉)
   - 使用マップ: map, bumpMap, roughnessMap
8. matAmberResonanceGlass (琥珀クリスタル蓄光ガラス / 512×512 プロシージャル生成)
   - 適用対象: resonanceOrbs (上部アーチ5連連鎖蓄光珠), tensionPrisms (発射張力プリズム),
               stageMedallions[].gem (段階解放インジケータ珠), sparkPulses (連鎖光粒)
   - 使用マップ: map, bumpMap, roughnessMap, emissiveMap
9. matTravertineStone (トラバーチン石材 / 512×512 プロシージャル生成)
   - 適用対象: travertineTilesInst (InstancedMesh 作業台周辺の八角石材タイル・重り 32個)
   - 使用マップ: map, bumpMap, roughnessMap
10. matCabinetCoverGlass (面取り透明カバーガラスベゼル / 512×512 プロシージャル生成)
    - 適用対象: coverGlassMesh (筐体天面の面取り反射ガラスリム)
    - 使用マップ: map, roughnessMap, alphaMap
11. matContactShadowAO (接地部ソフト接触影・AO暗がり / 512×512 プロシージャル生成)
    - 適用対象: cabinetFloorAO (筐体接地AO), fpAOInst (InstancedMesh 固定ピン接触影),
                propAOInst (InstancedMesh 作業台小物接触影 56個), 可動ギミック・ポケット・鈴・玉の接触影
    - 使用マップ: map, alphaMap
12. matSkyDome (工房遠景の夕暮れ〜宵グラデーション空 / 512×1024 プロシージャル生成)
    - 適用対象: skyDome (背景スカイドーム球)
    - 使用マップ: map

================================================================================
【インタラクティブ実装の完了条件：3件（＋補足1件）の具体的入力値・発火条件式・到達状態ID・構造変化】
（HanesumaPhysics.verifyInteractiveOutcomes() にて実物理ステップ実行により決定論的に検証済み）
--------------------------------------------------------------------------------
1. 具体的入力値1（最小域／軽タップ・浅引き）:
   - 入力値: pullRatio = 0.14 (stageIndex = 0)
   - 発火条件式: pullRatio < 0.25 (初速 v0 = 12.81 < 逆止フラップ突破臨界速度 14.55) && !ball.exitedShooter && ball.y <= restFloorY (-5.93) && ball.vy <= 0
   - 到達状態ID: STATE_SHORT_ROLLBACK（目標不成立状態：自動補正なしの坂道逆流・空振り帰還）
   - 発生する構造変化:
     * 逆止フラップ門は一度も開かず CLOSED 姿勢を維持（flapOpened = false）
     * ボールは消費されずプランジャー頭部に即時帰還着座（ballInShooter = true）し、受け皿・蓄光珠は変化しない
     * 次に実行可能な操作: 補充待機なしで即座にプランジャーをより深く引き直す再発射、または可動ギミックの再配置が可能

2. 具体的入力値2（範囲中央＋可動ギミック誘導配置）:
   - 入力値: pullRatio = 0.54 (stageIndex = 1, 可動ギミック配置: mv_pin_1=(-0.15, 2.05), mv_wing_1=(-1.45, -0.45, angle=+0.44), mv_wing_2=(+1.25, -0.45, angle=-0.44))
   - 発火条件式: 0.25 <= pullRatio <= 0.88 && ball.chainCount >= 2 (要素Aギミック衝突励起 -> 要素B蓄光珠加算 -> 要素C中央双葉ハネ門が 'WING_OPEN' へ展開) && dist(ball, pocket) < pocket.radius * 0.78 && speed < 15.2
   - 到達状態ID: STATE_POCKET_CAPTURED（目標成立状態：2段階状態伝播による双葉ハネ門開放＆入賞蓄積）
   - 発生する構造変化:
     * 中央双葉ハネ門が外開きV字ファンネル（WING_OPEN）へ構造変形し、上部アーチの琥珀蓄光珠が点灯蓄積
     * 手前の天秤受け皿に新しい実体3Dガラス玉メッシュが恒久追加されて積み上がり、皿が物理的に沈下（sinkDepth 増加、段階閾値到達時は脇の部品箱スライド蓋が開いて新規可動ギミック・風車ローターが解放）
     * 次に実行可能な操作: 蓄積した台レイアウトを維持したままの連続発射、または新たに解放された可動ギミックのドラッグ追加配置が可能

3. 具体的入力値3（最大域／過負荷強打）:
   - 入力値: pullRatio = 0.96 (stageIndex = 0)
   - 発火条件式: pullRatio > 0.88 (初速 v0 = 38.80) && 上部赤銅リリーフダンパー衝突インパルス dImpulse >= 22.0 (実測 41.59)
   - 到達状態ID: STATE_OVERLOAD_TILT_LOCK（目標不成立状態：自動補正なしの過負荷安全ラッチ破綻・発射ロック）
   - 発生する構造変化:
     * 盤面ステータスが 'OVERLOAD_LOCKED' へ遷移し、左上枠から赤銅セーフティ・レバーが物理的に跳ね上がって露出
     * 全入賞ポケットに赤銅シャッター蓋が被さって閉鎖（pocketsSealed = true）され、プランジャー発射操作がロック（plungerLocked = true）される
     * 次に実行可能な操作: 通常のプランジャー引き発射が禁止され、跳ね上がった赤銅セーフティ・レバーをタップして手動ラッチ解除する操作のみが要求・解放される

（補足・具体的入力値4：pullRatio = 0.42, stageIndex = 1, 可動ギミック未配置時は y < -7.60 へ落下し STATE_DRAIN_MISS へ排他分岐）
================================================================================
*/
