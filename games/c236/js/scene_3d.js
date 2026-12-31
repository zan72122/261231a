/**
 * js/scene_3d.js
 * Three.js 真の3D庭園工房ワールド・プロシージャルPBR材質・多節しなり棒メッシュ・透視投影動的カメラ
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KorokoroScene3D = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function clamp(v, min, max) {
    return v < min ? min : (v > max ? max : v);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  // 角丸長方形のShape生成（面取りExtrudeGeometry用）
  function createRoundedRectShape(THREE, width, height, radius) {
    var s = new THREE.Shape();
    var x = -width / 2;
    var y = -height / 2;
    var r = Math.min(radius, width * 0.45, height * 0.45);
    s.moveTo(x + r, y);
    s.lineTo(x + width - r, y);
    s.quadraticCurveTo(x + width, y, x + width, y + r);
    s.lineTo(x + width, y + height - r);
    s.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    s.lineTo(x + r, y + height);
    s.quadraticCurveTo(x, y + height, x, y + height - r);
    s.lineTo(x, y + r);
    s.quadraticCurveTo(x, y, x + r, y);
    return s;
  }

  // r128互換の滑らかなカプセル回転体（指・手首・丸柱用 LatheGeometry）
  function createSmoothCapsuleGeometry(THREE, radius, cylinderLen, radialSegs) {
    var pts = [];
    var halfL = cylinderLen * 0.5;
    var capSteps = 8;
    for (var i = 0; i <= capSteps; i++) {
      var a = -Math.PI * 0.5 + (i / capSteps) * (Math.PI * 0.5);
      pts.push(new THREE.Vector2(Math.max(0.0001, Math.cos(a) * radius), -halfL + Math.sin(a) * radius));
    }
    for (var j = 0; j <= capSteps; j++) {
      var b = (j / capSteps) * (Math.PI * 0.5);
      pts.push(new THREE.Vector2(Math.max(0.0001, Math.cos(b) * radius), halfL + Math.sin(b) * radius));
    }
    return new THREE.LatheGeometry(pts, radialSegs || 20);
  }

  function KorokoroApp(containerEl, soundButtonEl) {
    this.container = containerEl;
    this.soundButton = soundButtonEl;
    this.sound = new window.SoundSynth();
    this.sim = new window.TabletopSim({ seed: 20261231 });

    this.width = Math.max(320, containerEl.clientWidth || window.innerWidth);
    this.height = Math.max(240, containerEl.clientHeight || window.innerHeight);

    this.materials = {};
    this.basketVisuals = {};
    this.activeBallMeshes = {};
    this.bowlBeadMeshes = [];
    this.crystalBeadMeshes = [];
    this.harvestBallMeshes = [];
    this.pulseParticles = [];
    this.travelingBeadArcs = [];

    // 透視投影カメラの動的パラメータ（操作で遠近が実際に変化・固定カメラ禁止）
    this.userOrbitAzimuth = 0.0;
    this.userOrbitElevation = 7.45;
    this.camPosCurrent = { x: 0.0, y: 7.45, z: 8.15 };
    this.camLookCurrent = { x: 0.0, y: 0.15, z: -0.35 };
    this.camFovCurrent = 43.5;

    // ポインタ入力状態（タップ＆ドラッグのみ）
    this.pointerState = {
      active: false,
      pointerId: null,
      mode: 'NONE', // 'ROD_DRAG' | 'CAMERA_ORBIT'
      downTime: 0,
      startClientX: 0,
      startClientY: 0,
      lastClientX: 0,
      lastClientY: 0,
      totalMovePx: 0,
      grabWorldX: 0,
      grabWorldZ: 2.22,
      candidateBallId: null,
      hasInteractedOnce: false
    };

    this.elapsedTime = 0.0;
    this.rafId = null;

    this.initRendererAndScene();
    this.initMaterials();
    this.buildSkyAndEnvironment();
    this.buildTableAndWalls();
    this.buildResonanceBowlAndRails();
    this.buildFlexibleRodAndHands();
    this.buildAimDewPearls();
    this.syncStageBaskets();
    this.bindEvents();
    this.exposeVerificationHarness();

    this.lastFrameTime = performance.now();
    this.animate = this.animate.bind(this);
    this.rafId = requestAnimationFrame(this.animate);
  }

  KorokoroApp.prototype.initRendererAndScene = function () {
    var THREE = window.THREE;
    this.scene = new THREE.Scene();
    // 遠景に奥行きを出す指数フォグ（白飛ばしを防ぎつつ青みがかった庭園空気遠近感を作る）
    this.scene.fog = new THREE.FogExp2(0x9ab9cb, 0.0155);

    this.camera = new THREE.PerspectiveCamera(this.camFovCurrent, this.width / this.height, 0.15, 160);
    this.camera.position.set(this.camPosCurrent.x, this.camPosCurrent.y, this.camPosCurrent.z);
    this.camera.lookAt(this.camLookCurrent.x, this.camLookCurrent.y, this.camLookCurrent.z);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(this.width, this.height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    if ('outputColorSpace' in this.renderer && THREE.SRGBColorSpace) {
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    } else if ('outputEncoding' in this.renderer && THREE.sRGBEncoding) {
      this.renderer.outputEncoding = THREE.sRGBEncoding;
    }
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;

    this.container.appendChild(this.renderer.domElement);

    // 立体感と材質の反射差を際立たせる3点照明＋環境反射マップ
    var hemiLight = new THREE.HemisphereLight(0xd9eeff, 0x3d4b2c, 0.62);
    hemiLight.position.set(0, 22, 0);
    this.scene.add(hemiLight);

    var sunLight = new THREE.DirectionalLight(0xfff1d6, 1.28);
    sunLight.position.set(8.5, 14.5, 7.5);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 2.0;
    sunLight.shadow.camera.far = 36.0;
    var d = 8.8;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0006;
    this.scene.add(sunLight);

    var rimFillLight = new THREE.DirectionalLight(0x8ec5ff, 0.36);
    rimFillLight.position.set(-9.0, 6.5, -8.0);
    this.scene.add(rimFillLight);

    this.envMap = window.ProceduralTextures.createStudioGardenEnvMap(THREE, this.renderer);
    if (this.envMap) {
      this.scene.environment = this.envMap;
    }

    this.raycaster = new THREE.Raycaster();
    this.tablePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.30);
  };

  /**
   * 全19マテリアルの初期化（単色ベタ塗りゼロ・すべてプロシージャルマップまたはグラデーション頂点彩色）
   */
  KorokoroApp.prototype.initMaterials = function () {
    var THREE = window.THREE;
    var PT = window.ProceduralTextures;

    var texGround = PT.createMeadowGroundTextures(THREE);
    var texWood = PT.createHardwoodTableTextures(THREE);
    var texStone = PT.createSandstoneMasonryTextures(THREE);
    var texRod = PT.createBambooRubberRodTextures(THREE);
    var texBrass = PT.createHammeredBrassTextures(THREE);
    var texWater = PT.createGardenWaterTextures(THREE);
    var texGlove = PT.createWovenGloveFabricTextures(THREE);
    var texAO = PT.createContactAOTexture(THREE);

    var texRattanNat = PT.createWovenRattanTextures(THREE, [212, 168, 108]);
    var texBasketRed = PT.createWovenRattanTextures(THREE, [198, 48, 56]);
    var texBasketBlue = PT.createWovenRattanTextures(THREE, [32, 108, 176]);
    var texBasketGreen = PT.createWovenRattanTextures(THREE, [36, 146, 82]);

    var texBallRed = PT.createUrushiLacquerTextures(THREE, [226, 42, 54], false);
    var texBallBlue = PT.createUrushiLacquerTextures(THREE, [28, 118, 198], false);
    var texBallGreen = PT.createUrushiLacquerTextures(THREE, [32, 164, 92], false);
    var texAmberBead = PT.createUrushiLacquerTextures(THREE, [248, 176, 28], true);

    this.waterTexSet = texWater;

    this.materials.matSkyGradient = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      fog: false
    });

    this.materials.matMeadowGround = new THREE.MeshStandardMaterial({
      map: texGround.map,
      bumpMap: texGround.bumpMap,
      bumpScale: 0.08,
      roughnessMap: texGround.roughnessMap,
      roughness: 0.92,
      metalness: 0.02
    });

    this.materials.matTreeCanopy = new THREE.MeshStandardMaterial({
      map: texGround.map,
      bumpMap: texGround.bumpMap,
      bumpScale: 0.06,
      roughnessMap: texGround.roughnessMap,
      color: 0x8fd47a,
      roughness: 0.85,
      metalness: 0.02
    });

    this.materials.matGardenWater = new THREE.MeshStandardMaterial({
      map: texWater.map,
      bumpMap: texWater.bumpMap,
      bumpScale: 0.045,
      roughnessMap: texWater.roughnessMap,
      envMap: this.envMap,
      envMapIntensity: 1.15,
      roughness: 0.14,
      metalness: 0.12,
      transparent: true,
      opacity: 0.92
    });

    this.materials.matHardwoodTable = new THREE.MeshStandardMaterial({
      map: texWood.map,
      bumpMap: texWood.bumpMap,
      bumpScale: 0.022,
      roughnessMap: texWood.roughnessMap,
      envMap: this.envMap,
      envMapIntensity: 0.55,
      roughness: 0.42,
      metalness: 0.05
    });

    this.materials.matSandstoneWall = new THREE.MeshStandardMaterial({
      map: texStone.map,
      bumpMap: texStone.bumpMap,
      bumpScale: 0.045,
      roughnessMap: texStone.roughnessMap,
      roughness: 0.84,
      metalness: 0.03
    });

    this.materials.matBambooRubberRod = new THREE.MeshStandardMaterial({
      map: texRod.map,
      bumpMap: texRod.bumpMap,
      bumpScale: 0.025,
      roughnessMap: texRod.roughnessMap,
      envMap: this.envMap,
      envMapIntensity: 0.65,
      roughness: 0.36,
      metalness: 0.08
    });

    this.materials.matGloveFabric = new THREE.MeshStandardMaterial({
      map: texGlove.map,
      bumpMap: texGlove.bumpMap,
      bumpScale: 0.024,
      roughnessMap: texGlove.roughnessMap,
      roughness: 0.86,
      metalness: 0.02
    });

    this.materials.matHammeredBrass = new THREE.MeshStandardMaterial({
      map: texBrass.map,
      bumpMap: texBrass.bumpMap,
      bumpScale: 0.025,
      roughnessMap: texBrass.roughnessMap,
      envMap: this.envMap,
      envMapIntensity: 1.25,
      roughness: 0.26,
      metalness: 0.84
    });

    this.materials.matRattanNatural = new THREE.MeshStandardMaterial({
      map: texRattanNat.map,
      bumpMap: texRattanNat.bumpMap,
      bumpScale: 0.04,
      roughnessMap: texRattanNat.roughnessMap,
      roughness: 0.74,
      metalness: 0.03
    });

    this.materials.matBasketRed = new THREE.MeshStandardMaterial({
      map: texBasketRed.map,
      bumpMap: texBasketRed.bumpMap,
      bumpScale: 0.048,
      roughnessMap: texBasketRed.roughnessMap,
      roughness: 0.72,
      metalness: 0.04,
      side: THREE.DoubleSide
    });

    this.materials.matBasketBlue = new THREE.MeshStandardMaterial({
      map: texBasketBlue.map,
      bumpMap: texBasketBlue.bumpMap,
      bumpScale: 0.048,
      roughnessMap: texBasketBlue.roughnessMap,
      roughness: 0.72,
      metalness: 0.04,
      side: THREE.DoubleSide
    });

    this.materials.matBasketGreen = new THREE.MeshStandardMaterial({
      map: texBasketGreen.map,
      bumpMap: texBasketGreen.bumpMap,
      bumpScale: 0.048,
      roughnessMap: texBasketGreen.roughnessMap,
      roughness: 0.72,
      metalness: 0.04,
      side: THREE.DoubleSide
    });

    this.materials.matBallRed = new THREE.MeshStandardMaterial({
      map: texBallRed.map,
      bumpMap: texBallRed.bumpMap,
      bumpScale: 0.008,
      roughnessMap: texBallRed.roughnessMap,
      envMap: this.envMap,
      envMapIntensity: 1.15,
      roughness: 0.14,
      metalness: 0.08
    });

    this.materials.matBallBlue = new THREE.MeshStandardMaterial({
      map: texBallBlue.map,
      bumpMap: texBallBlue.bumpMap,
      bumpScale: 0.008,
      roughnessMap: texBallBlue.roughnessMap,
      envMap: this.envMap,
      envMapIntensity: 1.15,
      roughness: 0.14,
      metalness: 0.08
    });

    this.materials.matBallGreen = new THREE.MeshStandardMaterial({
      map: texBallGreen.map,
      bumpMap: texBallGreen.bumpMap,
      bumpScale: 0.008,
      roughnessMap: texBallGreen.roughnessMap,
      envMap: this.envMap,
      envMapIntensity: 1.15,
      roughness: 0.14,
      metalness: 0.08
    });

    this.materials.matAmberBead = new THREE.MeshStandardMaterial({
      map: texAmberBead.map,
      bumpMap: texAmberBead.bumpMap,
      bumpScale: 0.008,
      roughnessMap: texAmberBead.roughnessMap,
      envMap: this.envMap,
      envMapIntensity: 1.35,
      roughness: 0.10,
      metalness: 0.16,
      emissive: 0x6b3c00,
      emissiveIntensity: 0.35
    });

    this.materials.matContactAO = new THREE.MeshBasicMaterial({
      map: texAO,
      transparent: true,
      opacity: 0.85,
      depthWrite: false
    });

    this.materials.matAimDewPearl = new THREE.MeshStandardMaterial({
      map: texAmberBead.map,
      roughnessMap: texAmberBead.roughnessMap,
      roughness: 0.16,
      metalness: 0.10,
      emissive: 0x8a5200,
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.78
    });

    this.ballGeo = new THREE.SphereGeometry(this.sim.ballRadius, 36, 28);
    this.beadGeo = new THREE.SphereGeometry(0.155, 28, 22);
    this.aoPlaneGeo = new THREE.PlaneGeometry(1, 1);
    this.aoPlaneGeo.rotateX(-Math.PI / 2);
  };

  KorokoroApp.prototype.getBallMaterial = function (colorId) {
    if (colorId === 'red') return this.materials.matBallRed;
    if (colorId === 'blue') return this.materials.matBallBlue;
    return this.materials.matBallGreen;
  };

  KorokoroApp.prototype.getBasketMaterial = function (colorId) {
    if (colorId === 'red') return this.materials.matBasketRed;
    if (colorId === 'blue') return this.materials.matBasketBlue;
    return this.materials.matBasketGreen;
  };

  KorokoroApp.prototype.createAOMesh = function (scaleX, scaleZ, yPos) {
    var mesh = new window.THREE.Mesh(this.aoPlaneGeo, this.materials.matContactAO);
    mesh.scale.set(scaleX, 1, scaleZ);
    mesh.position.y = yPos;
    mesh.renderOrder = 1;
    return mesh;
  };

  /**
   * グラデーション空ドーム・起伏のある庭園地面・小川水面・InstancedMesh群（樹木・葉群・川石）
   */
  KorokoroApp.prototype.buildSkyAndEnvironment = function () {
    var THREE = window.THREE;

    // 1. グラデーション空ドーム
    var skyGeo = new THREE.SphereGeometry(92, 32, 22);
    var skyPos = skyGeo.attributes.position;
    var skyColors = [];
    for (var i = 0; i < skyPos.count; i++) {
      var ny = clamp(skyPos.getY(i) / 92, -1, 1);
      if (ny >= 0) {
        var t = Math.pow(ny, 0.58);
        // 地平の温かみある薄霞から天頂の深い群青へ（白飛ばしなし）
        skyColors.push(
          lerp(0.84, 0.12, t),
          lerp(0.88, 0.34, t),
          lerp(0.86, 0.62, t)
        );
      } else {
        skyColors.push(0.45, 0.56, 0.42);
      }
    }
    skyGeo.setAttribute('color', new THREE.Float32BufferAttribute(skyColors, 3));
    var skyMesh = new THREE.Mesh(skyGeo, this.materials.matSkyGradient);
    this.scene.add(skyMesh);

    // 2. 1024×1024テクスチャの庭園起伏地面（小川の窪みと遠景の丘陵）
    var groundY = -2.45;
    var groundGeo = new THREE.PlaneGeometry(110, 110, 56, 56);
    groundGeo.rotateX(-Math.PI / 2);
    var gPos = groundGeo.attributes.position;
    for (var g = 0; g < gPos.count; g++) {
      var gx = gPos.getX(g);
      var gz = gPos.getZ(g);
      var distCenter = Math.hypot(gx, gz);
      // 奥 z ≈ -12.5 に蛇行する小川の川床
      var streamCenterZ = -12.5 + Math.sin(gx * 0.16) * 1.8;
      var distStream = Math.abs(gz - streamCenterZ);
      var hill = distCenter > 9.5 ? Math.sin(gx * 0.11) * Math.cos(gz * 0.11) * 1.4 + (distCenter - 9.5) * 0.08 : 0.0;
      var trench = distStream < 2.6 ? -Math.cos((distStream / 2.6) * Math.PI * 0.5) * 0.85 : 0.0;
      gPos.setY(g, groundY + hill + trench);
    }
    groundGeo.computeVertexNormals();
    var groundMesh = new THREE.Mesh(groundGeo, this.materials.matMeadowGround);
    groundMesh.receiveShadow = true;
    this.scene.add(groundMesh);

    // 3. 庭園小川の水面メッシュ（法線・UVアニメーション）
    var waterGeo = new THREE.PlaneGeometry(86, 5.2, 48, 8);
    waterGeo.rotateX(-Math.PI / 2);
    var wPos = waterGeo.attributes.position;
    for (var w = 0; w < wPos.count; w++) {
      var wx = wPos.getX(w);
      var wz = wPos.getZ(w);
      wPos.setZ(w, wz - 12.5 + Math.sin(wx * 0.16) * 1.8);
      wPos.setY(w, groundY - 0.18);
    }
    waterGeo.computeVertexNormals();
    this.waterMesh = new THREE.Mesh(waterGeo, this.materials.matGardenWater);
    this.scene.add(this.waterMesh);

    // 4. 石畳テラス基壇（テーブル足元の円形切石テラス）
    var plinthGeo = new THREE.CylinderGeometry(7.6, 8.1, 0.36, 48);
    var plinthMesh = new THREE.Mesh(plinthGeo, this.materials.matSandstoneWall);
    plinthMesh.position.set(0, groundY + 0.14, 0);
    plinthMesh.receiveShadow = true;
    this.scene.add(plinthMesh);

    // 5. InstancedMesh #1 & #2: 庭園の木々（幹30本＋高分割葉冠75個）
    var trunkGeo = new THREE.CylinderGeometry(0.18, 0.30, 2.2, 14);
    var canopyGeo = new THREE.IcosahedronGeometry(1.15, 2);
    var treeCount = 26;
    var trunkInst = new THREE.InstancedMesh(trunkGeo, this.materials.matHardwoodTable, treeCount);
    var canopyInst = new THREE.InstancedMesh(canopyGeo, this.materials.matTreeCanopy, treeCount * 3);
    trunkInst.castShadow = true;
    canopyInst.castShadow = true;
    canopyInst.receiveShadow = true;

    var dummy = new THREE.Object3D();
    var cIdx = 0;
    for (var t = 0; t < treeCount; t++) {
      var ang = -Math.PI * 0.95 + (t / (treeCount - 1)) * Math.PI * 1.90;
      // 手前カメラ正面は視界を開け、奥〜左右の庭園を豊かに囲む
      if (Math.abs(Math.atan2(Math.sin(ang), Math.cos(ang))) < 0.48) continue;
      var rad = 14.5 + (t % 4) * 3.8;
      var tx = Math.sin(ang) * rad;
      var tz = Math.cos(ang) * rad - 3.0;
      var scaleT = 0.85 + (t % 3) * 0.28;
      var baseH = groundY + 0.8 * scaleT;

      dummy.position.set(tx, baseH, tz);
      dummy.rotation.set(0, t * 0.7, 0);
      dummy.scale.set(scaleT, scaleT, scaleT);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(t, dummy.matrix);

      for (var lobe = 0; lobe < 3; lobe++) {
        var lx = tx + (lobe - 1) * 0.55 * scaleT;
        var ly = baseH + (1.35 + (lobe === 1 ? 0.45 : 0.0)) * scaleT;
        var lz = tz + ((lobe % 2) - 0.5) * 0.45 * scaleT;
        var ls = scaleT * (lobe === 1 ? 1.15 : 0.86);
        dummy.position.set(lx, ly, lz);
        dummy.rotation.set(lobe * 0.5, t * 1.1, 0);
        dummy.scale.set(ls, ls * 0.88, ls);
        dummy.updateMatrix();
        canopyInst.setMatrixAt(cIdx++, dummy.matrix);
      }
    }
    // 未使用インスタンスを地下遠方へ退避（正スケール維持）
    for (var rem = cIdx; rem < treeCount * 3; rem++) {
      dummy.position.set(0, -40, -60);
      dummy.scale.set(0.01, 0.01, 0.01);
      dummy.updateMatrix();
      canopyInst.setMatrixAt(rem, dummy.matrix);
    }
    trunkInst.instanceMatrix.needsUpdate = true;
    canopyInst.instanceMatrix.needsUpdate = true;
    this.scene.add(trunkInst);
    this.scene.add(canopyInst);

    // 6. InstancedMesh #3: 小川岸辺とテラス周囲の丸石群（92個）
    var pebbleGeo = new THREE.SphereGeometry(0.36, 16, 12);
    var pebbleCount = 92;
    var pebbleInst = new THREE.InstancedMesh(pebbleGeo, this.materials.matSandstoneWall, pebbleCount);
    pebbleInst.receiveShadow = true;
    pebbleInst.castShadow = true;
    for (var p = 0; p < pebbleCount; p++) {
      if (p < 52) {
        // 小川の両岸
        var px = -24 + (p / 51) * 48;
        var bankSide = (p % 2 === 0) ? -2.45 : 2.45;
        var pz = -12.5 + Math.sin(px * 0.16) * 1.8 + bankSide;
        dummy.position.set(px, groundY - 0.02, pz);
      } else {
        // テラス外周縁石
        var pa = ((p - 52) / 40) * Math.PI * 2;
        dummy.position.set(Math.cos(pa) * 7.95, groundY + 0.16, Math.sin(pa) * 7.95);
      }
      var psx = 0.75 + (p % 5) * 0.22;
      var psz = 0.65 + ((p * 3) % 4) * 0.20;
      dummy.rotation.set(0, p * 0.9, 0);
      dummy.scale.set(psx, 0.45, psz);
      dummy.updateMatrix();
      pebbleInst.setMatrixAt(p, dummy.matrix);
    }
    pebbleInst.instanceMatrix.needsUpdate = true;
    this.scene.add(pebbleInst);
  };

  /**
   * 欅・ウォールナット無垢材テーブル・ろくろ脚・4辺の砂岩反発壁（手前の壁を含む）・供給シュート・脇の収穫木箱
   */
  KorokoroApp.prototype.buildTableAndWalls = function () {
    var THREE = window.THREE;
    this.tableGroup = new THREE.Group();
    this.scene.add(this.tableGroup);

    // 1. 面取り角丸テーブル天板（y = -0.34 .. 0.0）
    var topShape = createRoundedRectShape(THREE, 11.2, 9.1, 0.52);
    var topGeo = new THREE.ExtrudeGeometry(topShape, {
      depth: 0.28,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.06,
      bevelSegments: 5,
      curveSegments: 18
    });
    topGeo.rotateX(Math.PI / 2);
    // Extrudeは+Zから-Yへ向かうため上面が y=0 になるよう配置
    var topMesh = new THREE.Mesh(topGeo, this.materials.matHardwoodTable);
    topMesh.position.set(0, -0.06, -0.05);
    topMesh.receiveShadow = true;
    topMesh.castShadow = true;
    this.tableGroup.add(topMesh);

    // 2. ろくろ回転体（LatheGeometry）のテーブル4本脚＋テラス接地AO影
    var legPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.24, 0.02),
      new THREE.Vector2(0.18, 0.22),
      new THREE.Vector2(0.26, 0.55),
      new THREE.Vector2(0.19, 1.35),
      new THREE.Vector2(0.29, 1.78),
      new THREE.Vector2(0.32, 2.15)
    ];
    var legGeo = new THREE.LatheGeometry(legPts, 24);
    var legCoords = [
      [-4.6, -3.6],
      [4.6, -3.6],
      [-4.6, 3.5],
      [4.6, 3.5]
    ];
    for (var l = 0; l < legCoords.length; l++) {
      var leg = new THREE.Mesh(legGeo, this.materials.matHardwoodTable);
      leg.position.set(legCoords[l][0], -2.28, legCoords[l][1]);
      leg.castShadow = true;
      leg.receiveShadow = true;
      this.tableGroup.add(leg);

      var legAO = this.createAOMesh(1.35, 1.35, -2.26, 0.78);
      legAO.position.x = legCoords[l][0];
      legAO.position.z = legCoords[l][1];
      this.tableGroup.add(legAO);
    }
    // テーブル全体の床下ソフトAO影
    var underTableAO = this.createAOMesh(12.2, 10.2, -2.265, 0.55);
    this.tableGroup.add(underTableAO);

    // 3. 面取り砂岩切石の反発壁（奥壁・手前の壁・左右壁）
    // 素の直方体を使わず、すべて角丸面取りExtrudeGeometryで構成
    var that = this;
    function addBeveledStoneWall(w, d, h, posX, posZ) {
      var ws = createRoundedRectShape(THREE, w, d, Math.min(w, d) * 0.32);
      var wg = new THREE.ExtrudeGeometry(ws, {
        depth: h,
        bevelEnabled: true,
        bevelThickness: 0.045,
        bevelSize: 0.045,
        bevelSegments: 4,
        curveSegments: 12
      });
      wg.rotateX(-Math.PI / 2);
      var wm = new THREE.Mesh(wg, that.materials.matSandstoneWall);
      wm.position.set(posX, 0.02, posZ);
      wm.castShadow = true;
      wm.receiveShadow = true;
      that.tableGroup.add(wm);

      // 壁接地部の接触影（AO）
      var wao = that.createAOMesh(w + 0.38, d + 0.38, 0.003, 0.62);
      wao.position.x = posX;
      wao.position.z = posZ;
      that.tableGroup.add(wao);
    }

    // 奥の反発壁 (内面 z = -4.15)
    addBeveledStoneWall(10.9, 0.42, 0.46, 0.0, -4.38);
    // 手前の反発壁（飛ばしすぎ・跳ね返りを受け止める手前の壁：内面 z = +4.05）
    addBeveledStoneWall(10.9, 0.40, 0.38, 0.0, 4.27);
    // 左右の反発壁 (内面 x = ±5.15)
    addBeveledStoneWall(0.42, 8.95, 0.44, -5.38, -0.05);
    addBeveledStoneWall(0.42, 8.95, 0.44, 5.38, -0.05);

    // 4. InstancedMesh #4: 反発石壁の上面に並ぶ真鍮飾り鋲（32個）
    var studGeo = new THREE.SphereGeometry(0.065, 16, 12);
    var studCoords = [];
    for (var sx = -4.5; sx <= 4.5; sx += 1.125) {
      studCoords.push([sx, 0.51, -4.38]);
      studCoords.push([sx, 0.43, 4.27]);
    }
    for (var sz = -3.4; sz <= 3.4; sz += 1.13) {
      studCoords.push([-5.38, 0.49, sz]);
      studCoords.push([5.38, 0.49, sz]);
    }
    var studInst = new THREE.InstancedMesh(studGeo, this.materials.matHammeredBrass, studCoords.length);
    var sDummy = new THREE.Object3D();
    for (var si = 0; si < studCoords.length; si++) {
      sDummy.position.set(studCoords[si][0], studCoords[si][1], studCoords[si][2]);
      sDummy.scale.set(1.0, 0.55, 1.0);
      sDummy.updateMatrix();
      studInst.setMatrixAt(si, sDummy.matrix);
    }
    studInst.instanceMatrix.needsUpdate = true;
    this.tableGroup.add(studInst);

    // 5. 中央のボール供給木製樋（シュート）＆真鍮アーチ（第3段階では傾斜が強まり速く転がる視覚変化）
    this.chuteGroup = new THREE.Group();
    this.chuteGroup.position.set(0, 0.02, -1.55);
    var troughGeo = new THREE.CylinderGeometry(0.36, 0.36, 1.15, 24, 1, true, Math.PI * 0.15, Math.PI * 0.70);
    troughGeo.rotateZ(Math.PI);
    troughGeo.rotateX(Math.PI * 0.5);
    var troughMat = this.materials.matHardwoodTable.clone();
    troughMat.side = THREE.DoubleSide;
    this.materials.matHardwoodChuteDouble = troughMat;
    var troughMesh = new THREE.Mesh(troughGeo, troughMat);
    troughMesh.position.set(0, 0.28, 0);
    troughMesh.castShadow = true;
    this.chuteGroup.add(troughMesh);

    var archGeo = new THREE.TorusGeometry(0.39, 0.048, 16, 32, Math.PI);
    var archFront = new THREE.Mesh(archGeo, this.materials.matHammeredBrass);
    archFront.position.set(0, 0.20, 0.52);
    archFront.castShadow = true;
    this.chuteGroup.add(archFront);

    var archBack = new THREE.Mesh(archGeo, this.materials.matHammeredBrass);
    archBack.position.set(0, 0.26, -0.52);
    archBack.castShadow = true;
    this.chuteGroup.add(archBack);

    var chuteAO = this.createAOMesh(1.15, 1.6, 0.004, 0.65);
    this.chuteGroup.add(chuteAO);
    this.tableGroup.add(this.chuteGroup);

    // 6. テーブル脇の収穫木箱（クリア済み段階のボールが消えずに永続堆積する視覚器）
    this.harvestCrateGroup = new THREE.Group();
    this.harvestCrateGroup.position.set(4.35, 0.0, -3.25);
    var cratePts = [
      new THREE.Vector2(0.001, 0.02),
      new THREE.Vector2(0.56, 0.02),
      new THREE.Vector2(0.68, 0.52),
      new THREE.Vector2(0.61, 0.54),
      new THREE.Vector2(0.50, 0.10),
      new THREE.Vector2(0.001, 0.10)
    ];
    var crateMesh = new THREE.Mesh(new THREE.LatheGeometry(cratePts, 28), this.materials.matHardwoodTable);
    crateMesh.castShadow = true;
    crateMesh.receiveShadow = true;
    this.harvestCrateGroup.add(crateMesh);
    var crateAO = this.createAOMesh(1.5, 1.5, 0.004, 0.72);
    this.harvestCrateGroup.add(crateAO);
    this.tableGroup.add(this.harvestCrateGroup);
  };

  /**
   * 蓄積種別B：中央奥の槌目真鍮「共鳴ボウル」と脇の「祝祭結晶皿」＋共鳴導波レール
   */
  KorokoroApp.prototype.buildResonanceBowlAndRails = function () {
    var THREE = window.THREE;
    var bx = this.sim.resonanceBowl.x;
    var bz = this.sim.resonanceBowl.z;

    this.bowlGroup = new THREE.Group();
    this.bowlGroup.position.set(bx, 0, bz);

    // 石の円形台座
    var baseGeo = new THREE.CylinderGeometry(0.58, 0.66, 0.18, 32);
    var baseMesh = new THREE.Mesh(baseGeo, this.materials.matSandstoneWall);
    baseMesh.position.y = 0.09;
    baseMesh.castShadow = true;
    baseMesh.receiveShadow = true;
    this.bowlGroup.add(baseMesh);

    // 真鍮の共鳴杯（LatheGeometry回転体）
    var bowlPts = [
      new THREE.Vector2(0.001, 0.18),
      new THREE.Vector2(0.32, 0.18),
      new THREE.Vector2(0.24, 0.28),
      new THREE.Vector2(0.56, 0.52),
      new THREE.Vector2(0.62, 0.72),
      new THREE.Vector2(0.55, 0.74),
      new THREE.Vector2(0.47, 0.50),
      new THREE.Vector2(0.28, 0.34),
      new THREE.Vector2(0.001, 0.33)
    ];
    var bowlGeo = new THREE.LatheGeometry(bowlPts, 36);
    this.brassBowlMesh = new THREE.Mesh(bowlGeo, this.materials.matHammeredBrass);
    this.brassBowlMesh.castShadow = true;
    this.brassBowlMesh.receiveShadow = true;
    this.bowlGroup.add(this.brassBowlMesh);

    var bowlAO = this.createAOMesh(1.65, 1.65, 0.004, 0.78);
    this.bowlGroup.add(bowlAO);
    this.tableGroup.add(this.bowlGroup);

    // カスケード達成後に琥珀結晶珠が永続蓄積していく脇の祝祭皿
    this.crystalDishGroup = new THREE.Group();
    this.crystalDishGroup.position.set(bx + 1.38, 0, bz - 0.12);
    var dishPts = [
      new THREE.Vector2(0.001, 0.02),
      new THREE.Vector2(0.44, 0.02),
      new THREE.Vector2(0.58, 0.24),
      new THREE.Vector2(0.52, 0.26),
      new THREE.Vector2(0.38, 0.09),
      new THREE.Vector2(0.001, 0.08)
    ];
    var dishMesh = new THREE.Mesh(new THREE.LatheGeometry(dishPts, 32), this.materials.matHammeredBrass);
    dishMesh.castShadow = true;
    dishMesh.receiveShadow = true;
    this.crystalDishGroup.add(dishMesh);
    this.crystalDishGroup.add(this.createAOMesh(1.35, 1.35, 0.004, 0.70));
    this.tableGroup.add(this.crystalDishGroup);

    // カスケード発火時に広がる黄金共鳴リング
    var ringGeo = new THREE.RingGeometry(0.55, 0.76, 48);
    ringGeo.rotateX(-Math.PI / 2);
    this.materials.matCascadeWave = this.materials.matAimDewPearl.clone();
    this.cascadeWaveMesh = new THREE.Mesh(ringGeo, this.materials.matCascadeWave);
    this.cascadeWaveMesh.position.set(bx, 0.04, bz);
    this.cascadeWaveMesh.visible = false;
    this.tableGroup.add(this.cascadeWaveMesh);
  };

  /**
   * 主役1 & 2：13ノード×20分割のリアルタイム変形しなり棒チューブメッシュ ＋ 両端を握る立体造形の手袋両手
   */
  KorokoroApp.prototype.buildFlexibleRodAndHands = function () {
    var THREE = window.THREE;
    var rings = this.sim.rod.nodes.length; // 13
    var radialSegs = 20;
    this.rodRings = rings;
    this.rodRadialSegs = radialSegs;

    var vertCount = rings * (radialSegs + 1);
    var positions = new Float32Array(vertCount * 3);
    var normals = new Float32Array(vertCount * 3);
    var uvs = new Float32Array(vertCount * 2);
    var indices = [];

    for (var i = 0; i < rings; i++) {
      var u = i / (rings - 1);
      for (var j = 0; j <= radialSegs; j++) {
        var v = j / radialSegs;
        var idx2 = (i * (radialSegs + 1) + j) * 2;
        uvs[idx2] = u;
        uvs[idx2 + 1] = v;
      }
    }

    for (var ri = 0; ri < rings - 1; ri++) {
      for (var rj = 0; rj < radialSegs; rj++) {
        var a = ri * (radialSegs + 1) + rj;
        var b = (ri + 1) * (radialSegs + 1) + rj;
        var c = (ri + 1) * (radialSegs + 1) + (rj + 1);
        var d = ri * (radialSegs + 1) + (rj + 1);
        indices.push(a, b, d, b, c, d);
      }
    }

    this.rodGeo = new THREE.BufferGeometry();
    this.rodGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.rodGeo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    this.rodGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.rodGeo.setIndex(indices);

    this.rodMesh = new THREE.Mesh(this.rodGeo, this.materials.matBambooRubberRod);
    this.rodMesh.castShadow = true;
    this.rodMesh.receiveShadow = true;
    this.scene.add(this.rodMesh);

    // 両端を握る滑らかな造形の手袋パーツ（左右ペア）＋真鍮口金＋接地接触影
    this.leftHandGroup = this.createSculptedHandGroup(-1);
    this.rightHandGroup = this.createSculptedHandGroup(1);
    this.scene.add(this.leftHandGroup);
    this.scene.add(this.rightHandGroup);

    this.leftHandAO = this.createAOMesh(0.95, 0.95, 0.004, 0.68);
    this.rightHandAO = this.createAOMesh(0.95, 0.95, 0.004, 0.68);
    this.scene.add(this.leftHandAO);
    this.scene.add(this.rightHandAO);

    // 未操作時のやさしい誘導波紋リング（文字・矢印なしの純粋な円形リップル）
    var inviteGeo = new THREE.RingGeometry(0.24, 0.34, 36);
    inviteGeo.rotateX(-Math.PI / 2);
    this.materials.matInviteRing = this.materials.matAimDewPearl.clone();
    this.inviteRingMesh = new THREE.Mesh(inviteGeo, this.materials.matInviteRing);
    this.inviteRingMesh.position.set(0, 0.015, 2.22);
    this.scene.add(this.inviteRingMesh);

    this.updateFlexibleRodGeometry();
  };

  KorokoroApp.prototype.createSculptedHandGroup = function (sideSign) {
    var THREE = window.THREE;
    var g = new THREE.Group();

    // 棒端の真鍮口金フェルール（LatheGeometry）
    var ferruleGeo = createSmoothCapsuleGeometry(THREE, 0.115, 0.24, 20);
    ferruleGeo.rotateZ(Math.PI * 0.5);
    var ferrule = new THREE.Mesh(ferruleGeo, this.materials.matHammeredBrass);
    ferrule.castShadow = true;
    g.add(ferrule);

    // 丸みのある手のひら（高分割球体の滑らかな楕円造形）
    var palm = new THREE.Mesh(new THREE.SphereGeometry(0.22, 26, 20), this.materials.matGloveFabric);
    palm.scale.set(0.95, 0.78, 1.15);
    palm.position.set(sideSign * 0.08, -0.02, 0.14);
    palm.castShadow = true;
    palm.receiveShadow = true;
    g.add(palm);

    // 棒を包み込む3本の丸指カプセル
    var fingerGeo = createSmoothCapsuleGeometry(THREE, 0.058, 0.18, 16);
    for (var f = 0; f < 3; f++) {
      var finger = new THREE.Mesh(fingerGeo, this.materials.matGloveFabric);
      finger.position.set(sideSign * (-0.04 + f * 0.075), 0.08, -0.02);
      finger.rotation.x = Math.PI * 0.36;
      finger.castShadow = true;
      g.add(finger);
    }

    // 親指カプセル
    var thumb = new THREE.Mesh(createSmoothCapsuleGeometry(THREE, 0.064, 0.16, 16), this.materials.matGloveFabric);
    thumb.position.set(-sideSign * 0.11, 0.09, 0.08);
    thumb.rotation.set(0.3, 0, sideSign * 0.6);
    thumb.castShadow = true;
    g.add(thumb);

    // 木製カフス袖口＋真鍮飾り帯
    var cuffPts = [
      new THREE.Vector2(0.15, 0.0),
      new THREE.Vector2(0.21, 0.08),
      new THREE.Vector2(0.24, 0.32),
      new THREE.Vector2(0.19, 0.35),
      new THREE.Vector2(0.001, 0.35)
    ];
    var cuff = new THREE.Mesh(new THREE.LatheGeometry(cuffPts, 24), this.materials.matHardwoodTable);
    cuff.rotation.x = Math.PI * 0.52;
    cuff.position.set(sideSign * 0.11, -0.04, 0.28);
    cuff.castShadow = true;
    g.add(cuff);

    return g;
  };

  /**
   * 毎フレーム 13ノードの機構座標からしなり棒の3Dチューブ頂点と法線を再計算
   */
  KorokoroApp.prototype.updateFlexibleRodGeometry = function () {
    var nodes = this.sim.rod.nodes;
    var rings = this.rodRings;
    var radialSegs = this.rodRadialSegs;
    var posArr = this.rodGeo.attributes.position.array;
    var normArr = this.rodGeo.attributes.normal.array;

    for (var i = 0; i < rings; i++) {
      var prev = nodes[Math.max(0, i - 1)];
      var next = nodes[Math.min(rings - 1, i + 1)];
      var tx = next.x - prev.x;
      var tz = next.z - prev.z;
      var tLen = Math.hypot(tx, tz) || 1.0;
      tx /= tLen;
      tz /= tLen;

      // 水平法線ベクトル (-tz, 0, tx)
      var nx = -tz;
      var nz = tx;

      // 中央グリップ部がわずかに太く、両端へ滑らかに絞られる有機的断面
      var u = i / (rings - 1);
      var midProfile = 1.0 + 0.16 * Math.sin(u * Math.PI);
      var r = this.sim.rod.rodRadius * midProfile;

      var cx = nodes[i].x;
      var cy = nodes[i].y;
      var cz = nodes[i].z;

      for (var j = 0; j <= radialSegs; j++) {
        var phi = (j / radialSegs) * Math.PI * 2;
        var cosP = Math.cos(phi);
        var sinP = Math.sin(phi);

        var vnx = cosP * nx;
        var vny = sinP;
        var vnz = cosP * nz;

        var baseIdx = (i * (radialSegs + 1) + j) * 3;
        posArr[baseIdx] = cx + r * vnx;
        posArr[baseIdx + 1] = cy + r * vny;
        posArr[baseIdx + 2] = cz + r * vnz;

        normArr[baseIdx] = vnx;
        normArr[baseIdx + 1] = vny;
        normArr[baseIdx + 2] = vnz;
      }
    }

    this.rodGeo.attributes.position.needsUpdate = true;
    this.rodGeo.attributes.normal.needsUpdate = true;

    // 左右の手袋パーツを両端ノードの接線方向に合わせて配置
    var n0 = nodes[0];
    var n1 = nodes[1];
    var leftAngle = Math.atan2(n1.z - n0.z, n1.x - n0.x);
    this.leftHandGroup.position.set(n0.x, n0.y, n0.z);
    this.leftHandGroup.rotation.y = -leftAngle;
    this.leftHandAO.position.set(n0.x, 0.004, n0.z + 0.10);

    var nLast = nodes[rings - 1];
    var nPrev = nodes[rings - 2];
    var rightAngle = Math.atan2(nLast.z - nPrev.z, nLast.x - nPrev.x);
    this.rightHandGroup.position.set(nLast.x, nLast.y, nLast.z);
    this.rightHandGroup.rotation.y = -rightAngle;
    this.rightHandAO.position.set(nLast.x, 0.004, nLast.z + 0.10);
  };

  /**
   * 矢印・記号を一切使わない純粋な球体光滴（4粒）によるしなり弾道プレビュー
   */
  KorokoroApp.prototype.buildAimDewPearls = function () {
    var THREE = window.THREE;
    this.aimPearls = [];
    var pearlGeo = new THREE.SphereGeometry(0.068, 16, 12);
    for (var i = 0; i < 4; i++) {
      var m = new THREE.Mesh(pearlGeo, this.materials.matAimDewPearl);
      m.visible = false;
      this.scene.add(m);
      this.aimPearls.push(m);
    }
  };

  /**
   * 段階に応じた編みかご（LatheGeometry回転体＋天然ラタン縁＋真鍮共鳴ベル環＋接地AO影）の生成・同期
   */
  KorokoroApp.prototype.syncStageBaskets = function () {
    var THREE = window.THREE;
    var oldKeys = Object.keys(this.basketVisuals);
    for (var i = 0; i < oldKeys.length; i++) {
      this.scene.remove(this.basketVisuals[oldKeys[i]].group);
    }
    this.basketVisuals = {};
    if (this.railsGroup) {
      this.scene.remove(this.railsGroup);
    }
    this.railsGroup = new THREE.Group();
    this.scene.add(this.railsGroup);

    // 厚みのある編みかご断面プロファイル（回転体）
    var basketPts = [
      new THREE.Vector2(0.001, 0.03),
      new THREE.Vector2(0.66, 0.03),
      new THREE.Vector2(0.84, 0.34),
      new THREE.Vector2(0.96, 0.82),
      new THREE.Vector2(0.88, 0.85),
      new THREE.Vector2(0.76, 0.36),
      new THREE.Vector2(0.60, 0.11),
      new THREE.Vector2(0.001, 0.10)
    ];
    var basketLatheGeo = new THREE.LatheGeometry(basketPts, 36);
    var lipTorusGeo = new THREE.TorusGeometry(0.93, 0.068, 16, 44);
    lipTorusGeo.rotateX(Math.PI / 2);
    var bellRingGeo = new THREE.TorusGeometry(0.99, 0.032, 14, 44);
    bellRingGeo.rotateX(Math.PI / 2);

    for (var b = 0; b < this.sim.baskets.length; b++) {
      var bk = this.sim.baskets[b];
      var grp = new THREE.Group();
      grp.position.set(bk.x, 0, bk.z);

      var bodyMesh = new THREE.Mesh(basketLatheGeo, this.getBasketMaterial(bk.colorId));
      bodyMesh.castShadow = true;
      bodyMesh.receiveShadow = true;
      grp.add(bodyMesh);

      var lipMesh = new THREE.Mesh(lipTorusGeo, this.materials.matRattanNatural);
      lipMesh.position.y = 0.83;
      lipMesh.castShadow = true;
      grp.add(lipMesh);

      var bellMesh = new THREE.Mesh(bellRingGeo, this.materials.matHammeredBrass);
      bellMesh.position.y = 0.72;
      bellMesh.castShadow = true;
      grp.add(bellMesh);

      var ao = this.createAOMesh(2.25, 2.25, 0.004, 0.80);
      grp.add(ao);

      var storedGroup = new THREE.Group();
      grp.add(storedGroup);

      // かごから中央真鍮ボウルへ伸びるテーブル上の真鍮象嵌（インレイ）共鳴レール
      var dxRail = this.sim.resonanceBowl.x - bk.x;
      var dzRail = this.sim.resonanceBowl.z - bk.z;
      var railLen = Math.hypot(dxRail, dzRail) - 1.55;
      if (railLen > 0.2) {
        var railShape = createRoundedRectShape(THREE, 0.07, railLen, 0.03);
        var railGeo = new THREE.ExtrudeGeometry(railShape, { depth: 0.012, bevelEnabled: false });
        railGeo.rotateX(Math.PI / 2);
        var railMesh = new THREE.Mesh(railGeo, this.materials.matHammeredBrass);
        var dirX = dxRail / Math.hypot(dxRail, dzRail);
        var dirZ = dzRail / Math.hypot(dxRail, dzRail);
        railMesh.position.set(
          bk.x + dirX * (0.98 + railLen * 0.5),
          0.014,
          bk.z + dirZ * (0.98 + railLen * 0.5)
        );
        railMesh.rotation.y = Math.atan2(dirX, dirZ);
        this.railsGroup.add(railMesh);
      }

      this.scene.add(grp);
      this.basketVisuals[bk.id] = {
        group: grp,
        bodyMesh: bodyMesh,
        bellMesh: bellMesh,
        storedGroup: storedGroup,
        renderedStoredCount: 0,
        appearScale: 0.05
      };
    }

    // 第3段階では供給シュートがやや前傾して「速く転がる段階」を非言語の機構姿勢で示す
    if (this.chuteGroup) {
      this.chuteGroup.rotation.x = this.sim.stage >= 3 ? 0.16 : 0.05;
    }
  };

  /**
   * 画面座標からテーブル平面 (y = 0.30) 上の3D座標へのレイキャスト変換
   */
  KorokoroApp.prototype.screenToTablePoint = function (clientX, clientY) {
    var rect = this.renderer.domElement.getBoundingClientRect();
    var ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    var ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera({ x: ndcX, y: ndcY }, this.camera);
    var target = new window.THREE.Vector3();
    var hit = this.raycaster.ray.intersectPlane(this.tablePlane, target);
    return hit || new window.THREE.Vector3(0, 0.30, 2.22);
  };

  /**
   * タップ＆ドラッグ操作イベントのバインド
   */
  KorokoroApp.prototype.bindEvents = function () {
    var that = this;
    var dom = this.renderer.domElement;

    if (this.soundButton) {
      this.soundButton.addEventListener('click', function (e) {
        e.stopPropagation();
        var muted = that.sound.toggleMute();
        that.soundButton.classList.toggle('is-muted', muted);
      });
    }

    dom.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      that.sound.unlock();
      if (that.pointerState.active) return;

      var worldPt = that.screenToTablePoint(e.clientX, e.clientY);
      var rect = dom.getBoundingClientRect();
      var relY = (e.clientY - rect.top) / Math.max(1, rect.height);

      // テーブル上の打撃可能ボール近くをタップしたか判定
      var nearBallId = null;
      var bestBallDist = 0.82;
      for (var i = 0; i < that.sim.activeBalls.length; i++) {
        var b = that.sim.activeBalls[i];
        if (!b.canBeStruck) continue;
        var d = Math.hypot(worldPt.x - b.x, worldPt.z - b.z);
        if (d < bestBallDist) {
          bestBallDist = d;
          nearBallId = b.id;
        }
      }

      that.pointerState.active = true;
      that.pointerState.pointerId = e.pointerId;
      that.pointerState.downTime = performance.now();
      that.pointerState.startClientX = e.clientX;
      that.pointerState.startClientY = e.clientY;
      that.pointerState.lastClientX = e.clientX;
      that.pointerState.lastClientY = e.clientY;
      that.pointerState.totalMovePx = 0;
      that.pointerState.candidateBallId = nearBallId;
      that.pointerState.hasInteractedOnce = true;

      // 画面上部（庭園・奥側）のドラッグは3D視点オービット、手前・テーブル中央側はしなり棒ドラッグ
      if (relY < 0.30 && worldPt.z < -1.2 && nearBallId === null) {
        that.pointerState.mode = 'CAMERA_ORBIT';
      } else {
        that.pointerState.mode = 'ROD_DRAG';
        that.pointerState.grabWorldX = clamp(worldPt.x, -1.6, 1.6);
        that.pointerState.grabWorldZ = clamp(worldPt.z, 1.1, 2.7);
      }

      if (dom.setPointerCapture) {
        try { dom.setPointerCapture(e.pointerId); } catch (err) {}
      }
    }, { passive: false });

    dom.addEventListener('pointermove', function (e) {
      if (!that.pointerState.active || e.pointerId !== that.pointerState.pointerId) return;
      e.preventDefault();

      var moveDx = e.clientX - that.pointerState.lastClientX;
      var moveDy = e.clientY - that.pointerState.lastClientY;
      that.pointerState.lastClientX = e.clientX;
      that.pointerState.lastClientY = e.clientY;
      that.pointerState.totalMovePx += Math.hypot(moveDx, moveDy);

      if (that.pointerState.mode === 'CAMERA_ORBIT') {
        that.userOrbitAzimuth = clamp(that.userOrbitAzimuth - moveDx * 0.0045, -0.62, 0.62);
        that.userOrbitElevation = clamp(that.userOrbitElevation + moveDy * 0.016, 5.1, 9.6);
        return;
      }

      // しなり棒ドラッグ計算：3D平面上の牽引ベクトルから pullDistance と aimAngle を算出
      var pt = that.screenToTablePoint(e.clientX, e.clientY);
      var dx = pt.x - that.pointerState.grabWorldX;
      var dz = pt.z - that.pointerState.grabWorldZ;
      var dragMag = Math.hypot(dx, dz);

      if (dragMag > 0.04) {
        var pullDist, aimAngle;
        if (dz >= -0.06) {
          // 手前へ引いてしならせるスリングショット操作（右下へ引けば左上のかごを狙う）
          pullDist = clamp(Math.hypot(dx * 0.72, Math.max(0.02, dz)) * 0.56, 0.0, 0.96);
          aimAngle = clamp(Math.atan2(-dx, Math.max(0.24, dz)), -0.94, 0.94);
        } else {
          // かご方向へ直接押し出すフリック・ドラッグ操作にも対応
          pullDist = clamp(Math.hypot(dx * 0.72, -dz) * 0.50, 0.0, 0.96);
          aimAngle = clamp(Math.atan2(dx, Math.max(0.24, -dz)), -0.94, 0.94);
        }
        var lateral = clamp(that.pointerState.grabWorldX / 1.5, -0.5, 0.5);
        var shiftX = clamp(that.pointerState.grabWorldX * 0.28, -0.65, 0.65);
        that.sim.rod.setDragInput(pullDist, aimAngle, lateral, shiftX);
      }
    }, { passive: false });

    function finishPointer(e) {
      if (!that.pointerState.active || (e && e.pointerId !== undefined && e.pointerId !== that.pointerState.pointerId)) {
        return;
      }
      var elapsed = performance.now() - that.pointerState.downTime;
      var wasShortTap = that.pointerState.totalMovePx < 14 && elapsed < 320;

      if (that.pointerState.mode === 'ROD_DRAG') {
        if (wasShortTap) {
          // 短いタップ：棒はしならせず、離れたボールを打撃位置正面へ軽く呼び寄せる
          that.sim.rod.release();
          var nudged = that.sim.nudgeBallToStrikeZone(that.pointerState.candidateBallId || undefined);
          if (nudged) {
            that.sound.playBallStrike(1.6);
          }
        } else if (that.sim.rod.isDragging) {
          var energy = that.sim.rod.getNormalizedBendEnergy();
          that.sim.rod.release();
          if (energy > 0.04) {
            that.sound.playRodSnap(energy);
          }
        }
      }

      that.pointerState.active = false;
      that.pointerState.pointerId = null;
      that.pointerState.mode = 'NONE';
    }

    dom.addEventListener('pointerup', finishPointer);
    dom.addEventListener('pointercancel', finishPointer);

    window.addEventListener('resize', function () {
      that.onResize();
    });
  };

  KorokoroApp.prototype.onResize = function () {
    this.width = Math.max(320, this.container.clientWidth || window.innerWidth);
    this.height = Math.max(240, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(this.width, this.height);
  };

  /**
   * シミュレーションイベントに応じた3D演出・効果音・堆積メッシュ同期
   */
  KorokoroApp.prototype.processSimEvents = function () {
    var events = this.sim.consumeEvents();
    for (var i = 0; i < events.length; i++) {
      var ev = events[i];
      var p = ev.payload;
      if (ev.type === 'stage_setup') {
        this.syncStageBaskets();
        this.syncHarvestedBalls();
      } else if (ev.type === 'rod_struck_ball') {
        this.sound.playBallStrike(p.launchSpeed);
        this.spawnImpactSparks(p.contactX, 0.30, p.contactZ, 4);
      } else if (ev.type === 'ball_wall_bounce') {
        this.sound.playWallBounce(p.isFrontWall);
        this.spawnImpactSparks(p.x, 0.28, p.z, 5);
      } else if (ev.type === 'ball_captured') {
        this.sound.playBasketCapture(p.chainStreak);
      } else if (ev.type === 'amber_bead_accumulated') {
        this.sound.playAmberBeadClink(p.bowlCount);
        this.spawnTravelingAmberArc(p.sourceBasketX, p.sourceBasketZ);
      } else if (ev.type === 'resonance_cascade_triggered') {
        this.sound.playResonanceCascade();
      } else if (ev.type === 'wrong_basket_repelled') {
        this.sound.playWrongBasketRepel();
      } else if (ev.type === 'stage_completed') {
        this.sound.playStageClear();
      }
    }
  };

  KorokoroApp.prototype.spawnImpactSparks = function (x, y, z, count) {
    var THREE = window.THREE;
    var geo = new THREE.SphereGeometry(0.048, 10, 8);
    for (var i = 0; i < count; i++) {
      var m = new THREE.Mesh(geo, this.materials.matAimDewPearl);
      m.position.set(x, y, z);
      var ang = (i / count) * Math.PI * 2 + Math.random() * 0.6;
      var spd = 1.1 + Math.random() * 1.4;
      this.scene.add(m);
      this.pulseParticles.push({
        mesh: m,
        vx: Math.cos(ang) * spd,
        vy: 1.4 + Math.random() * 1.2,
        vz: Math.sin(ang) * spd,
        life: 0.38
      });
    }
  };

  KorokoroApp.prototype.spawnTravelingAmberArc = function (srcX, srcZ) {
    var m = new window.THREE.Mesh(this.beadGeo, this.materials.matAmberBead);
    m.position.set(srcX, 0.85, srcZ);
    m.castShadow = true;
    this.scene.add(m);
    this.travelingBeadArcs.push({
      mesh: m,
      sx: srcX,
      sz: srcZ,
      tx: this.sim.resonanceBowl.x,
      tz: this.sim.resonanceBowl.z,
      progress: 0.0
    });
  };

  KorokoroApp.prototype.syncHarvestedBalls = function () {
    while (this.harvestBallMeshes.length < this.sim.harvestedBalls.length && this.harvestBallMeshes.length < 24) {
      var idx = this.harvestBallMeshes.length;
      var rec = this.sim.harvestedBalls[idx];
      var m = new window.THREE.Mesh(this.ballGeo, this.getBallMaterial(rec.colorId));
      m.scale.set(0.62, 0.62, 0.62);
      var layer = Math.floor(idx / 6);
      var slot = idx % 6;
      var ang = (slot / 6) * Math.PI * 2 + layer * 0.5;
      var rad = slot === 5 ? 0.0 : 0.28;
      m.position.set(
        this.harvestCrateGroup.position.x + Math.cos(ang) * rad,
        0.22 + layer * 0.26,
        this.harvestCrateGroup.position.z + Math.sin(ang) * rad
      );
      m.castShadow = true;
      this.scene.add(m);
      this.harvestBallMeshes.push(m);
    }
  };

  /**
   * 3Dオブジェクト・2種類の蓄積メッシュ・動的透視投影カメラの毎フレーム同期
   */
  KorokoroApp.prototype.updateVisuals = function (dt) {
    var THREE = window.THREE;
    this.elapsedTime += dt;

    // 水面UVスクロール
    if (this.waterTexSet) {
      this.waterTexSet.map.offset.x = (this.elapsedTime * 0.045) % 1;
      this.waterTexSet.bumpMap.offset.x = (this.elapsedTime * 0.055) % 1;
      this.waterTexSet.bumpMap.offset.y = Math.sin(this.elapsedTime * 0.4) * 0.03;
    }

    // 初回操作前のやさしい呼吸誘導（文字・記号ゼロのアフォーダンス）
    if (!this.pointerState.hasInteractedOnce && !this.sim.rod.isDragging) {
      var pulse = 0.5 + 0.5 * Math.sin(this.elapsedTime * 3.2);
      this.inviteRingMesh.visible = true;
      var s = 0.85 + pulse * 0.65;
      this.inviteRingMesh.scale.set(s, s, 1);
    } else {
      this.inviteRingMesh.visible = false;
    }

    // 1. 多節しなり棒メッシュ更新＋共鳴カスケード帯電ブースト時の黄金発光フィードバック
    this.updateFlexibleRodGeometry();
    if (this.sim.rodResonanceBoostTimer > 0) {
      var boostPulse = 0.25 + 0.20 * Math.sin(this.elapsedTime * 8.0);
      this.materials.matBambooRubberRod.emissive.setHex(0x6e4200);
      this.materials.matBambooRubberRod.emissiveIntensity = boostPulse;
    } else {
      this.materials.matBambooRubberRod.emissive.setHex(0x000000);
      this.materials.matBambooRubberRod.emissiveIntensity = 0.0;
    }

    // 2. ドラッグ中の球体光滴プレビュー（矢印記号なし）
    if (this.sim.rod.isDragging && this.sim.rod.pullDistance > 0.05) {
      var apex = this.sim.rod.nodes[6];
      var fx = Math.sin(this.sim.rod.aimAngle);
      var fz = -Math.cos(this.sim.rod.aimAngle);
      var reach = 0.75 + this.sim.rod.pullDistance * 2.8;
      for (var p = 0; p < this.aimPearls.length; p++) {
        var frac = (p + 1) / (this.aimPearls.length + 0.4);
        var pearl = this.aimPearls[p];
        pearl.visible = true;
        pearl.position.set(
          apex.x + fx * reach * frac,
          0.26 + Math.sin(frac * Math.PI) * (0.18 + this.sim.rod.pullDistance * 0.35),
          apex.z + fz * reach * frac
        );
        var pScale = 1.12 - frac * 0.42;
        pearl.scale.set(pScale, pScale, pScale);
      }
    } else {
      for (var hp = 0; hp < this.aimPearls.length; hp++) {
        this.aimPearls[hp].visible = false;
      }
    }

    // 3. アクティブボール＆テーブル接地AO影の同期
    var seenIds = {};
    for (var b = 0; b < this.sim.activeBalls.length; b++) {
      var ball = this.sim.activeBalls[b];
      seenIds[ball.id] = true;
      var entry = this.activeBallMeshes[ball.id];
      if (!entry) {
        var mesh = new THREE.Mesh(this.ballGeo, this.getBallMaterial(ball.colorId));
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        var ao = this.createAOMesh(0.76, 0.76, 0.005, 0.75);
        this.scene.add(mesh);
        this.scene.add(ao);
        entry = { mesh: mesh, ao: ao };
        this.activeBallMeshes[ball.id] = entry;
      }
      entry.mesh.position.set(ball.x, ball.y, ball.z);
      entry.mesh.rotation.x += ball.spinX * dt;
      entry.mesh.rotation.z += ball.spinZ * dt;

      var hAbove = Math.max(0, ball.y - ball.radius);
      var aoScale = clamp(0.78 - hAbove * 0.25, 0.28, 0.78);
      entry.ao.position.set(ball.x, 0.005, ball.z);
      entry.ao.scale.set(aoScale, 1, aoScale);
    }

    var activeKeys = Object.keys(this.activeBallMeshes);
    for (var ak = 0; ak < activeKeys.length; ak++) {
      var kId = activeKeys[ak];
      if (!seenIds[kId]) {
        this.scene.remove(this.activeBallMeshes[kId].mesh);
        this.scene.remove(this.activeBallMeshes[kId].ao);
        delete this.activeBallMeshes[kId];
      }
    }

    // 4. 蓄積種別A：各色かごの弾みアニメと内部に物理的に積もった色ボール群の同期
    for (var bi = 0; bi < this.sim.baskets.length; bi++) {
      var bk = this.sim.baskets[bi];
      var vis = this.basketVisuals[bk.id];
      if (!vis) continue;

      vis.appearScale = lerp(vis.appearScale, 1.0, Math.min(1, dt * 10));
      var bounce = Math.sin(bk.bounceAnim * Math.PI) * 0.14;
      var shake = Math.sin(bk.rejectShakeAnim * Math.PI * 5) * bk.rejectShakeAnim * 0.14;

      vis.group.position.x = bk.x + shake;
      vis.group.position.z = bk.z;
      vis.group.scale.set(
        vis.appearScale * (1.0 + bounce * 0.55),
        vis.appearScale * (1.0 - bounce * 0.35),
        vis.appearScale * (1.0 + bounce * 0.55)
      );

      if (bk.bellResonance > 0) {
        vis.bellMesh.position.y = 0.72 + Math.sin(this.elapsedTime * 38) * bk.bellResonance * 0.025;
      } else {
        vis.bellMesh.position.y = 0.72;
      }

      // かご内の堆積ボール実体メッシュを追加
      while (vis.renderedStoredCount < bk.storedBalls.length) {
        var sRec = bk.storedBalls[vis.renderedStoredCount];
        var sMesh = new THREE.Mesh(this.ballGeo, this.getBallMaterial(sRec.colorId));
        // storedGroupはかごローカル座標
        sMesh.position.set(sRec.x - bk.x, sRec.y, sRec.z - bk.z);
        sMesh.rotation.set(vis.renderedStoredCount * 0.8, vis.renderedStoredCount * 1.3, 0);
        sMesh.castShadow = true;
        sMesh.receiveShadow = true;
        vis.storedGroup.add(sMesh);
        vis.renderedStoredCount += 1;
      }
    }

    // 5. 蓄積種別B：真鍮共鳴ボウル内の琥珀珠＆祝祭結晶皿の琥珀珠ストック同期
    for (var ta = this.travelingBeadArcs.length - 1; ta >= 0; ta--) {
      var arc = this.travelingBeadArcs[ta];
      arc.progress += dt * 3.2;
      if (arc.progress >= 1.0) {
        this.scene.remove(arc.mesh);
        this.travelingBeadArcs.splice(ta, 1);
      } else {
        var ap = arc.progress;
        arc.mesh.position.set(
          lerp(arc.sx, arc.tx, ap),
          0.75 + Math.sin(ap * Math.PI) * 1.15,
          lerp(arc.sz, arc.tz, ap)
        );
      }
    }

    var bowlCount = this.sim.resonanceBowl.storedBeads.length;
    while (this.bowlBeadMeshes.length > bowlCount) {
      var remM = this.bowlBeadMeshes.pop();
      this.scene.remove(remM);
    }
    while (this.bowlBeadMeshes.length < bowlCount) {
      var bd = this.sim.resonanceBowl.storedBeads[this.bowlBeadMeshes.length];
      var bm = new THREE.Mesh(this.beadGeo, this.materials.matAmberBead);
      bm.position.set(bd.x, bd.y, bd.z);
      bm.castShadow = true;
      this.scene.add(bm);
      this.bowlBeadMeshes.push(bm);
    }

    var crysCount = this.sim.resonanceBowl.crystallizedBeads.length;
    while (this.crystalBeadMeshes.length < crysCount && this.crystalBeadMeshes.length < 30) {
      var ci = this.crystalBeadMeshes.length;
      var cm = new THREE.Mesh(this.beadGeo, this.materials.matAmberBead);
      var cLayer = Math.floor(ci / 6);
      var cSlot = ci % 6;
      var cAng = (cSlot / 6) * Math.PI * 2 + cLayer * 0.6;
      var cRad = cSlot === 5 ? 0.0 : 0.23;
      cm.position.set(
        this.crystalDishGroup.position.x + Math.cos(cAng) * cRad,
        0.18 + cLayer * 0.19,
        this.crystalDishGroup.position.z + Math.sin(cAng) * cRad
      );
      cm.castShadow = true;
      this.scene.add(cm);
      this.crystalBeadMeshes.push(cm);
    }

    // カスケード共鳴波リング
    if (this.sim.resonanceBowl.cascadeActiveTimer > 0) {
      this.cascadeWaveMesh.visible = true;
      var wavePhase = 1.0 - (this.sim.resonanceBowl.cascadeActiveTimer / 2.6);
      var wScale = 1.0 + wavePhase * 7.5;
      this.cascadeWaveMesh.scale.set(wScale, wScale, 1);
      this.cascadeWaveMesh.material.opacity = Math.max(0, (1.0 - wavePhase) * 0.78);
    } else {
      this.cascadeWaveMesh.visible = false;
    }

    // パーティクル更新
    for (var pi = this.pulseParticles.length - 1; pi >= 0; pi--) {
      var pt = this.pulseParticles[pi];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.scene.remove(pt.mesh);
        this.pulseParticles.splice(pi, 1);
      } else {
        pt.vy -= 9.8 * dt;
        pt.mesh.position.x += pt.vx * dt;
        pt.mesh.position.y = Math.max(0.05, pt.mesh.position.y + pt.vy * dt);
        pt.mesh.position.z += pt.vz * dt;
        var ps = pt.life / 0.38;
        pt.mesh.scale.set(ps, ps, ps);
      }
    }

    // 6. 動的透視投影カメラの更新（棒の引き量・狙い方向・ボール追跡・オービット操作で遠近がリアルタイムに変化）
    var pull = this.sim.rod.isDragging ? this.sim.rod.pullDistance : 0.0;
    var aim = this.sim.rod.aimAngle;

    var activeFocusX = 0.0;
    var activeFocusZ = 0.0;
    if (this.sim.activeBalls.length > 0) {
      activeFocusX = this.sim.activeBalls[0].x * 0.16;
      activeFocusZ = this.sim.activeBalls[0].z * 0.12;
    }

    var orbitRadius = 8.25 + pull * 1.15;
    var targetCamX = Math.sin(this.userOrbitAzimuth) * orbitRadius - Math.sin(aim) * pull * 1.55 + activeFocusX;
    var targetCamY = this.userOrbitElevation - pull * 1.28;
    var targetCamZ = Math.cos(this.userOrbitAzimuth) * orbitRadius + activeFocusZ * 0.4;

    var targetLookX = Math.sin(aim) * pull * 0.85 + activeFocusX;
    var targetLookY = 0.16;
    var targetLookZ = -0.38 - pull * 0.45 + activeFocusZ;

    var camSmooth = Math.min(1.0, dt * 7.5);
    this.camPosCurrent.x = lerp(this.camPosCurrent.x, targetCamX, camSmooth);
    this.camPosCurrent.y = lerp(this.camPosCurrent.y, targetCamY, camSmooth);
    this.camPosCurrent.z = lerp(this.camPosCurrent.z, targetCamZ, camSmooth);

    this.camLookCurrent.x = lerp(this.camLookCurrent.x, targetLookX, camSmooth);
    this.camLookCurrent.y = lerp(this.camLookCurrent.y, targetLookY, camSmooth);
    this.camLookCurrent.z = lerp(this.camLookCurrent.z, targetLookZ, camSmooth);

    var targetFov = 43.5 - pull * 3.0;
    if (Math.abs(targetFov - this.camFovCurrent) > 0.02) {
      this.camFovCurrent = lerp(this.camFovCurrent, targetFov, camSmooth);
      this.camera.fov = this.camFovCurrent;
      this.camera.updateProjectionMatrix();
    }

    this.camera.position.set(this.camPosCurrent.x, this.camPosCurrent.y, this.camPosCurrent.z);
    this.camera.lookAt(this.camLookCurrent.x, this.camLookCurrent.y, this.camLookCurrent.z);
  };

  KorokoroApp.prototype.animate = function (now) {
    this.rafId = requestAnimationFrame(this.animate);
    var dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;

    this.sim.update(dt);
    this.processSimEvents();
    this.updateVisuals(dt);
    this.renderer.render(this.scene, this.camera);
  };

  /**
   * ブラウザコンソール・自動検証用アサーション関数（インタラクティブ完了条件 4 ＆ 3D仕様検証）
   */
  KorokoroApp.prototype.exposeVerificationHarness = function () {
    var that = this;
    window.__verifyInteractiveStates = function () {
      var simCheck = window.TabletopSim.runDeterministicVerification();

      // カメラが入力によって実際に3D位置・透視投影視野角を変化させることを検証
      var baseCamPos = that.camera.position.clone();
      var baseFov = that.camera.fov;
      that.sim.rod.setDragInput(0.65, -0.55, 0, 0);
      that.updateVisuals(0.12);
      var shiftedCamPos = that.camera.position.clone();
      var shiftedFov = that.camera.fov;
      that.sim.rod.release();
      that.updateVisuals(0.12);

      var cameraMovedDist = baseCamPos.distanceTo(shiftedCamPos);
      var visibleText = (document.body.innerText || '').trim();

      var assertions = {
        allThreePlusDistinctOutcomes:
          simCheck.case1Weak.outcomeStateId === 'STATE_SHORT_STALL' &&
          simCheck.case2Match.outcomeStateId === 'STATE_MATCH_CAPTURED' &&
          simCheck.case3Overshoot.outcomeStateId === 'STATE_OVERSHOOT_WALL_REBOUND' &&
          simCheck.case4WrongDir.outcomeStateId === 'STATE_WRONG_COLOR_REPELLED',
        twoStageChainCascadeVerified:
          simCheck.cascadePropagation.crystallizedBeads === 3 &&
          simCheck.cascadePropagation.blueBasketAutoCapturedByCascade === 1 &&
          simCheck.cascadePropagation.rodBoostActive === true,
        isTruePerspectiveCameraMoving:
          that.camera.isPerspectiveCamera === true &&
          cameraMovedDist > 0.15 &&
          Math.abs(shiftedFov - baseFov) > 0.1,
        zeroTextOrNumbersInDOM: visibleText === '',
        materialCountRegistered: Object.keys(that.materials).length
      };

      if (!assertions.allThreePlusDistinctOutcomes) {
        throw new Error('Outcome state branching assertion failed: ' + JSON.stringify(simCheck));
      }
      if (!assertions.twoStageChainCascadeVerified) {
        throw new Error('2-stage state propagation cascade assertion failed');
      }
      if (!assertions.zeroTextOrNumbersInDOM) {
        throw new Error('Wordless constraint violated, found text: ' + visibleText);
      }

      return {
        passed: true,
        assertions: assertions,
        deterministicCases: simCheck
      };
    };
  };

  return KorokoroApp;
});
