/**
 * game.js
 * Three.js 真の3Dシーン構築・プロシージャル材質適用・熱伝導シーツ変形・湯気粒子空間蓄積・対話制御
 *
 * 【絶対条件遵守】
 * - グロテスク描写なし／寄生虫描写なし
 * - 文字・数字・記号・看板を一切使用しない（完全非言語の3D空間表現のみ）
 * - 操作はタップとドラッグのみ
 * - 透視投影カメラ（PerspectiveCamera）がアイロン操作および視点ドラッグに応じて実空間で移動し遠近視差が変化する
 */
(function () {
  'use strict';

  var STATE_IDS = HeatClothSim.STATE_IDS;

  function clamp(v, a, b) {
    return v < a ? a : (v > b ? b : v);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function startGame() {
    var container = document.getElementById('stage-root');
    if (!container || typeof THREE === 'undefined') return;

    // 独立シミュレーションエンジンと音声合成の初期化
    var sim = new HeatClothSim({ stageIndex: 0 });
    var audio = new IronAudio();

    // WebGLRenderer 初期化（ソフトシャドウ・トーンマッピング有効・白飛び防止）
    var renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if (THREE.sRGBEncoding) {
      renderer.outputEncoding = THREE.sRGBEncoding;
    }
    if (THREE.ACESFilmicToneMapping) {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 0.98;
    }
    container.appendChild(renderer.domElement);

    // シーンと遠景フォグ（窓外の奥行きと室内の空気感）
    var scene = new THREE.Scene();
    scene.background = new THREE.Color(0xc8a987);
    scene.fog = new THREE.FogExp2(0xc7ae92, 0.026);

    // 透視投影カメラ（固定カメラ禁止：操作座標と段階に応じて遠近視差が動的に変化）
    var camera = new THREE.PerspectiveCamera(
      42,
      (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight),
      0.08,
      90
    );

    // 全プロシージャルテクスチャ生成（床1024x1024、他素材512x512）
    var tex = ProceduralTextures.buildAll(THREE);

    // =========================================================================
    // マテリアル定義（全20種：末尾の対応表に全マテリアルを漏れなく記載）
    // =========================================================================
    var mats = {
      oakWoodFloor: new THREE.MeshStandardMaterial({
        name: 'Mat_OakWoodFloor',
        map: tex.woodFloor.map,
        bumpMap: tex.woodFloor.bumpMap,
        bumpScale: 0.018,
        roughnessMap: tex.woodFloor.roughnessMap,
        roughness: 0.68,
        metalness: 0.04
      }),
      cherryTimber: new THREE.MeshStandardMaterial({
        name: 'Mat_CherryTimberFurniture',
        map: tex.timber.map,
        bumpMap: tex.timber.bumpMap,
        bumpScale: 0.012,
        roughnessMap: tex.timber.roughnessMap,
        roughness: 0.56,
        metalness: 0.05
      }),
      linenSmall: new THREE.MeshStandardMaterial({
        name: 'Mat_LinenSmallSheet',
        map: tex.linenSmall.map,
        bumpMap: tex.linenSmall.bumpMap,
        bumpScale: 0.014,
        roughnessMap: tex.linenSmall.roughnessMap,
        roughness: 0.78,
        metalness: 0.02,
        vertexColors: true,
        side: THREE.DoubleSide
      }),
      linenBed: new THREE.MeshStandardMaterial({
        name: 'Mat_LinenBedSheet',
        map: tex.linenBed.map,
        bumpMap: tex.linenBed.bumpMap,
        bumpScale: 0.014,
        roughnessMap: tex.linenBed.roughnessMap,
        roughness: 0.76,
        metalness: 0.02,
        vertexColors: true,
        side: THREE.DoubleSide
      }),
      linenCurtain: new THREE.MeshStandardMaterial({
        name: 'Mat_LinenCurtain',
        map: tex.linenCurtain.map,
        bumpMap: tex.linenCurtain.bumpMap,
        bumpScale: 0.015,
        roughnessMap: tex.linenCurtain.roughnessMap,
        roughness: 0.74,
        metalness: 0.03,
        vertexColors: true,
        side: THREE.DoubleSide
      }),
      foldedLinenStack: new THREE.MeshStandardMaterial({
        name: 'Mat_FoldedLinenBundle',
        map: tex.linenSmall.map,
        bumpMap: tex.linenSmall.bumpMap,
        bumpScale: 0.012,
        roughnessMap: tex.linenSmall.roughnessMap,
        roughness: 0.65,
        metalness: 0.02,
        color: 0xe6dccb
      }),
      soleplateSteel: new THREE.MeshStandardMaterial({
        name: 'Mat_IronSoleplateSteel',
        map: tex.steelMetal.map,
        bumpMap: tex.steelMetal.bumpMap,
        bumpScale: 0.005,
        roughnessMap: tex.steelMetal.roughnessMap,
        roughness: 0.24,
        metalness: 0.88,
        color: 0xd8e0e8
      }),
      ironBodySlate: new THREE.MeshStandardMaterial({
        name: 'Mat_IronBodySlateSteel',
        map: tex.steelMetal.map,
        bumpMap: tex.steelMetal.bumpMap,
        bumpScale: 0.006,
        roughnessMap: tex.steelMetal.roughnessMap,
        roughness: 0.36,
        metalness: 0.62,
        color: 0x2c4257
      }),
      satinBrass: new THREE.MeshStandardMaterial({
        name: 'Mat_SatinBrassHardware',
        map: tex.brassMetal.map,
        bumpMap: tex.brassMetal.bumpMap,
        bumpScale: 0.007,
        roughnessMap: tex.brassMetal.roughnessMap,
        roughness: 0.30,
        metalness: 0.84,
        color: 0xdca84e
      }),
      plasterWall: new THREE.MeshStandardMaterial({
        name: 'Mat_LimePlasterWall',
        map: tex.plasterWall.map,
        bumpMap: tex.plasterWall.bumpMap,
        bumpScale: 0.016,
        roughnessMap: tex.plasterWall.roughnessMap,
        roughness: 0.86,
        metalness: 0.01,
        color: 0xc2ab8e
      }),
      stoneWainscot: new THREE.MeshStandardMaterial({
        name: 'Mat_StoneBrickWainscot',
        map: tex.stoneWainscot.map,
        bumpMap: tex.stoneWainscot.bumpMap,
        bumpScale: 0.025,
        roughnessMap: tex.stoneWainscot.roughnessMap,
        roughness: 0.82,
        metalness: 0.03,
        color: 0x8c7662
      }),
      carafeGlass: new THREE.MeshStandardMaterial({
        name: 'Mat_WaterCarafeGlass',
        map: tex.waterGlass.map,
        bumpMap: tex.waterGlass.bumpMap,
        bumpScale: 0.006,
        roughnessMap: tex.waterGlass.roughnessMap,
        roughness: 0.14,
        metalness: 0.12,
        color: 0xbfe4f2,
        transparent: true,
        opacity: 0.62
      }),
      carafeWater: new THREE.MeshStandardMaterial({
        name: 'Mat_CarafeWaterSurface',
        map: tex.waterGlass.map,
        bumpMap: tex.waterGlass.bumpMap,
        bumpScale: 0.010,
        roughnessMap: tex.waterGlass.roughnessMap,
        roughness: 0.18,
        metalness: 0.18,
        color: 0x4ca3c7,
        transparent: true,
        opacity: 0.82
      }),
      leafFoliage: new THREE.MeshStandardMaterial({
        name: 'Mat_BotanicalFoliage',
        map: tex.leafFoliage.map,
        bumpMap: tex.leafFoliage.bumpMap,
        bumpScale: 0.012,
        roughnessMap: tex.leafFoliage.roughnessMap,
        roughness: 0.52,
        metalness: 0.04,
        side: THREE.DoubleSide
      }),
      terracottaPot: new THREE.MeshStandardMaterial({
        name: 'Mat_TerracottaPot',
        map: tex.terracotta.map,
        bumpMap: tex.terracotta.bumpMap,
        bumpScale: 0.018,
        roughnessMap: tex.terracotta.roughnessMap,
        roughness: 0.78,
        metalness: 0.03
      }),
      meadowEarth: new THREE.MeshStandardMaterial({
        name: 'Mat_OutdoorMeadowEarth',
        map: tex.meadowGround.map,
        bumpMap: tex.meadowGround.bumpMap,
        bumpScale: 0.03,
        roughnessMap: tex.meadowGround.roughnessMap,
        roughness: 0.90,
        metalness: 0.01
      }),
      steamCloud: new THREE.MeshStandardMaterial({
        name: 'Mat_SteamCloudVolume',
        map: tex.linenSmall.map,
        roughnessMap: tex.linenSmall.roughnessMap,
        roughness: 0.92,
        metalness: 0.0,
        color: 0xf7efe4,
        emissive: 0x4a3b2a,
        emissiveIntensity: 0.18,
        transparent: true,
        opacity: 0.34,
        depthWrite: false
      }),
      skyGradient: new THREE.MeshBasicMaterial({
        name: 'Mat_SkyGradientDome',
        vertexColors: true,
        side: THREE.BackSide,
        fog: false
      }),
      sunbeamVolumetric: new THREE.MeshBasicMaterial({
        name: 'Mat_SunbeamVolumetric',
        map: tex.waterGlass.roughnessMap,
        color: 0xffd796,
        transparent: true,
        opacity: 0.07,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false
      }),
      thermalWarning: new THREE.MeshStandardMaterial({
        name: 'Mat_ThermalWarningRing',
        map: tex.brassMetal.map,
        roughnessMap: tex.brassMetal.roughnessMap,
        roughness: 0.42,
        metalness: 0.45,
        color: 0xd97528,
        emissive: 0xb84a14,
        emissiveIntensity: 0.55,
        transparent: true,
        opacity: 0.85
      }),
      contactAO: new THREE.MeshBasicMaterial({
        name: 'Mat_ContactShadowAO',
        map: tex.contactAO,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2
      })
    };

    // =========================================================================
    // 照明構成（朝日キーライト＋室内バウンス＋湯気散乱ポイントライト）
    // =========================================================================
    var hemiLight = new THREE.HemisphereLight(0xffe6c2, 0x4a3423, 0.58);
    scene.add(hemiLight);

    var sunLight = new THREE.DirectionalLight(0xffdfb0, 1.32);
    sunLight.position.set(1.8, 4.4, -4.6);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 0.5;
    sunLight.shadow.camera.far = 16.0;
    sunLight.shadow.camera.left = -4.2;
    sunLight.shadow.camera.right = 4.2;
    sunLight.shadow.camera.top = 4.2;
    sunLight.shadow.camera.bottom = -3.2;
    sunLight.shadow.bias = -0.0005;
    scene.add(sunLight);

    var fillLight = new THREE.DirectionalLight(0x9fc2e6, 0.34);
    fillLight.position.set(-3.2, 2.4, 3.5);
    scene.add(fillLight);

    // 空間に満ちる湯気（蓄積2）で暖かな散乱光が増すポイントライト
    var steamScatterLight = new THREE.PointLight(0xffcf91, 0.25, 7.5);
    steamScatterLight.position.set(0.2, 2.15, -0.6);
    scene.add(steamScatterLight);

    // 接地部接触影（AO相当の暗がり）配置ヘルパー
    function addContactAO(parent, x, y, z, rx, rz, opacityScale) {
      var g = new THREE.PlaneGeometry(rx * 2, rz * 2);
      g.rotateX(-Math.PI / 2);
      var m = mats.contactAO;
      if (typeof opacityScale === 'number' && opacityScale !== 1) {
        m = mats.contactAO.clone();
        m.name = 'Mat_ContactShadowAO';
        m.opacity = 0.78 * opacityScale;
      }
      var mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, y, z);
      mesh.renderOrder = 1;
      parent.add(mesh);
      return mesh;
    }

    // =========================================================================
    // 空グラデーションドームと遠景（フォグ奥行き）
    // =========================================================================
    (function buildSkyAndOutdoor() {
      var skyGeo = new THREE.SphereGeometry(42, 32, 24);
      var pos = skyGeo.attributes.position;
      var cols = new Float32Array(pos.count * 3);
      var cZenith = new THREE.Color(0x285a94);
      var cMid = new THREE.Color(0x7aa8cc);
      var cHorizon = new THREE.Color(0xebb075);
      var tmp = new THREE.Color();

      for (var i = 0; i < pos.count; i++) {
        var ny = clamp((pos.getY(i) + 6) / 40, 0, 1);
        if (ny < 0.35) {
          tmp.copy(cHorizon).lerp(cMid, ny / 0.35);
        } else {
          tmp.copy(cMid).lerp(cZenith, (ny - 0.35) / 0.65);
        }
        cols[i * 3] = tmp.r;
        cols[i * 3 + 1] = tmp.g;
        cols[i * 3 + 2] = tmp.b;
      }
      skyGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      var skyDome = new THREE.Mesh(skyGeo, mats.skyGradient);
      scene.add(skyDome);

      // 窓外の庭地面と緩やかな丘陵
      var groundGeo = new THREE.PlaneGeometry(55, 45, 28, 22);
      groundGeo.rotateX(-Math.PI / 2);
      var gPos = groundGeo.attributes.position;
      for (var k = 0; k < gPos.count; k++) {
        var gx = gPos.getX(k);
        var gz = gPos.getZ(k);
        var dist = Math.max(0, -gz - 3.0);
        var hill = Math.sin(gx * 0.16) * Math.cos(gz * 0.14) * 0.85 * Math.min(1, dist / 10);
        gPos.setY(k, -0.05 + hill);
      }
      groundGeo.computeVertexNormals();
      var outdoorGround = new THREE.Mesh(groundGeo, mats.meadowEarth);
      outdoorGround.position.set(0, 0, -20);
      outdoorGround.receiveShadow = true;
      scene.add(outdoorGround);

      // 窓外の庭木と低い石垣（フォグに溶け込む遠景）
      var gardenWallGeo = new THREE.CylinderGeometry(0.22, 0.26, 5.6, 16);
      gardenWallGeo.rotateZ(Math.PI / 2);
      var gardenWall = new THREE.Mesh(gardenWallGeo, mats.stoneWainscot);
      gardenWall.position.set(0.2, 0.35, -6.2);
      gardenWall.castShadow = true;
      gardenWall.receiveShadow = true;
      scene.add(gardenWall);

      var treePositions = [[-3.4, -8.5, 1.35], [2.9, -9.8, 1.55], [-0.6, -14.2, 2.0], [5.2, -13.5, 1.8]];
      for (var t = 0; t < treePositions.length; t++) {
        var tp = treePositions[t];
        var trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 1.8 * tp[2], 16), mats.cherryTimber);
        trunk.position.set(tp[0], 0.8 * tp[2], tp[1]);
        scene.add(trunk);
        var crown = new THREE.Mesh(new THREE.SphereGeometry(1.05 * tp[2], 20, 16), mats.leafFoliage);
        crown.position.set(tp[0], 2.1 * tp[2], tp[1]);
        scene.add(crown);
      }
    })();

    // =========================================================================
    // 室内建築（1024x1024無垢床・腰壁石積み・漆喰壁・大きな窓枠）
    // =========================================================================
    var roomGroup = new THREE.Group();
    scene.add(roomGroup);

    (function buildRoomArchitecture() {
      var floorGeo = new THREE.PlaneGeometry(8.4, 7.6);
      floorGeo.rotateX(-Math.PI / 2);
      var floor = new THREE.Mesh(floorGeo, mats.oakWoodFloor);
      floor.receiveShadow = true;
      roomGroup.add(floor);

      // 奥の窓付き壁（腰壁＋左右漆喰壁＋上部鴨居壁）
      var lowerBack = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.88, 0.26), mats.stoneWainscot);
      lowerBack.position.set(0, 0.44, -2.15);
      lowerBack.receiveShadow = true;
      roomGroup.add(lowerBack);

      var leftBack = new THREE.Mesh(new THREE.BoxGeometry(2.75, 2.65, 0.24), mats.plasterWall);
      leftBack.position.set(-2.82, 2.20, -2.15);
      leftBack.receiveShadow = true;
      roomGroup.add(leftBack);

      var rightBack = new THREE.Mesh(new THREE.BoxGeometry(2.75, 2.65, 0.24), mats.plasterWall);
      rightBack.position.set(2.82, 2.20, -2.15);
      rightBack.receiveShadow = true;
      roomGroup.add(rightBack);

      var topBack = new THREE.Mesh(new THREE.BoxGeometry(2.92, 0.62, 0.24), mats.plasterWall);
      topBack.position.set(0, 3.22, -2.15);
      topBack.receiveShadow = true;
      roomGroup.add(topBack);

      // 左右の側壁
      var sideWainscotL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.92, 7.6), mats.stoneWainscot);
      sideWainscotL.position.set(-4.1, 0.46, 1.5);
      sideWainscotL.receiveShadow = true;
      roomGroup.add(sideWainscotL);

      var sideWallL = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.65, 7.6), mats.plasterWall);
      sideWallL.position.set(-4.1, 2.24, 1.5);
      sideWallL.receiveShadow = true;
      roomGroup.add(sideWallL);

      var sideWainscotR = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.92, 7.6), mats.stoneWainscot);
      sideWainscotR.position.set(4.1, 0.46, 1.5);
      sideWainscotR.receiveShadow = true;
      roomGroup.add(sideWainscotR);

      var sideWallR = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.65, 7.6), mats.plasterWall);
      sideWallR.position.set(4.1, 2.24, 1.5);
      sideWallR.receiveShadow = true;
      roomGroup.add(sideWallR);

      // 面取り木製窓枠と結露ガラス窓
      var sillShape = new THREE.Shape();
      sillShape.moveTo(-1.58, -0.16);
      sillShape.lineTo(1.58, -0.16);
      sillShape.lineTo(1.58, 0.16);
      sillShape.lineTo(-1.58, 0.16);
      sillShape.closePath();
      var sillGeo = new THREE.ExtrudeGeometry(sillShape, {
        depth: 0.055,
        bevelEnabled: true,
        bevelThickness: 0.012,
        bevelSize: 0.012,
        bevelSegments: 4
      });
      sillGeo.rotateX(Math.PI / 2);
      var windowSill = new THREE.Mesh(sillGeo, mats.cherryTimber);
      windowSill.position.set(0, 0.91, -2.10);
      windowSill.castShadow = true;
      windowSill.receiveShadow = true;
      roomGroup.add(windowSill);

      // 窓縦桟（高分割円柱＋角丸枠）
      var mullionPositions = [-1.44, 0.0, 1.44];
      for (var m = 0; m < mullionPositions.length; m++) {
        var mul = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 2.04, 20), mats.cherryTimber);
        mul.position.set(mullionPositions[m], 1.92, -2.08);
        mul.castShadow = true;
        roomGroup.add(mul);
      }
      var transPositions = [0.92, 1.92, 2.91];
      for (var tr = 0; tr < transPositions.length; tr++) {
        var bar = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 2.92, 20), mats.cherryTimber);
        bar.rotation.z = Math.PI / 2;
        bar.position.set(0, transPositions[tr], -2.08);
        bar.castShadow = true;
        roomGroup.add(bar);
      }

      // 窓ガラス面（空間の湯気蓄積に応じて結露の艶が変化）
      var glassPane = new THREE.Mesh(new THREE.PlaneGeometry(2.84, 1.96), mats.carafeGlass);
      glassPane.position.set(0, 1.91, -2.10);
      roomGroup.add(glassPane);

      // 壁際接地AO
      addContactAO(roomGroup, 0, 0.003, -1.96, 4.1, 0.24, 0.65);
    })();

    // =========================================================================
    // 3段階の家具ステーション（1:アイロン台 / 2:木製ベッド / 3:真鍮カーテンレール）
    // =========================================================================
    function createTurnedLegGeometry(height, rBase, rMid) {
      var pts = [];
      var segs = 18;
      for (var i = 0; i <= segs; i++) {
        var t = i / segs;
        var rad = rBase + Math.sin(t * Math.PI * 2.5) * (rMid - rBase) * 0.55 + (1 - t) * 0.006;
        pts.push(new THREE.Vector2(Math.max(0.014, rad), t * height));
      }
      return new THREE.LatheGeometry(pts, 24);
    }

    function createRoundedBoardGeometry(w, d, thickness) {
      var hw = w * 0.5, hd = d * 0.5, r = Math.min(hw, hd) * 0.16;
      var sh = new THREE.Shape();
      sh.moveTo(-hw + r, -hd);
      sh.lineTo(hw - r, -hd);
      sh.quadraticCurveTo(hw, -hd, hw, -hd + r);
      sh.lineTo(hw, hd - r);
      sh.quadraticCurveTo(hw, hd, hw - r, hd);
      sh.lineTo(-hw + r, hd);
      sh.quadraticCurveTo(-hw, hd, -hw, hd - r);
      sh.lineTo(-hw, -hd + r);
      sh.quadraticCurveTo(-hw, -hd, -hw + r, -hd);
      var geo = new THREE.ExtrudeGeometry(sh, {
        depth: thickness,
        bevelEnabled: true,
        bevelThickness: 0.014,
        bevelSize: 0.014,
        bevelSegments: 5
      });
      geo.rotateX(Math.PI / 2);
      return geo;
    }

    // ステーション1（手前中央左寄り）：ろくろ脚の木製アイロン台
    var tableStation = new THREE.Group();
    tableStation.position.set(-0.55, 0, 0.72);
    scene.add(tableStation);

    (function buildIroningTable() {
      var topGeo = createRoundedBoardGeometry(1.78, 1.08, 0.045);
      var topMesh = new THREE.Mesh(topGeo, mats.cherryTimber);
      topMesh.position.y = 0.79;
      topMesh.castShadow = true;
      topMesh.receiveShadow = true;
      tableStation.add(topMesh);

      var legGeo = createTurnedLegGeometry(0.75, 0.026, 0.040);
      var lx = [-0.72, 0.72], lz = [-0.40, 0.40];
      for (var i = 0; i < 2; i++) {
        for (var j = 0; j < 2; j++) {
          var leg = new THREE.Mesh(legGeo, mats.cherryTimber);
          leg.position.set(lx[i], 0, lz[j]);
          leg.castShadow = true;
          leg.receiveShadow = true;
          tableStation.add(leg);
          addContactAO(tableStation, lx[i], 0.004, lz[j], 0.15, 0.15, 0.95);
        }
      }
      addContactAO(tableStation, 0, 0.002, 0, 0.92, 0.54, 0.42);
    })();

    // ステーション2（右手奥寄り）：ろくろ柱の大きな木製ベッド
    var bedStation = new THREE.Group();
    bedStation.position.set(1.42, 0, 0.15);
    scene.add(bedStation);

    (function buildWoodenBed() {
      var frameGeo = createRoundedBoardGeometry(2.34, 1.72, 0.11);
      var frameMesh = new THREE.Mesh(frameGeo, mats.cherryTimber);
      frameMesh.position.y = 0.46;
      frameMesh.castShadow = true;
      frameMesh.receiveShadow = true;
      bedStation.add(frameMesh);

      var mattGeo = createRoundedBoardGeometry(2.24, 1.62, 0.16);
      var mattMesh = new THREE.Mesh(mattGeo, mats.foldedLinenStack);
      mattMesh.position.y = 0.61;
      mattMesh.castShadow = true;
      mattMesh.receiveShadow = true;
      bedStation.add(mattMesh);

      // ヘッドボード（滑らかなアーチ面取り形状）
      var hbShape = new THREE.Shape();
      hbShape.moveTo(-0.84, 0);
      hbShape.lineTo(0.84, 0);
      hbShape.lineTo(0.84, 0.48);
      hbShape.quadraticCurveTo(0, 0.72, -0.84, 0.48);
      hbShape.closePath();
      var hbGeo = new THREE.ExtrudeGeometry(hbShape, {
        depth: 0.05,
        bevelEnabled: true,
        bevelThickness: 0.015,
        bevelSize: 0.015,
        bevelSegments: 5
      });
      hbGeo.rotateY(Math.PI / 2);
      var headboard = new THREE.Mesh(hbGeo, mats.cherryTimber);
      headboard.position.set(1.13, 0.52, 0);
      headboard.castShadow = true;
      bedStation.add(headboard);

      // 円筒ボルスター枕
      var pillow = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.36, 28), mats.foldedLinenStack);
      pillow.rotation.x = Math.PI / 2;
      pillow.position.set(0.98, 0.70, 0);
      pillow.castShadow = true;
      bedStation.add(pillow);

      var postGeo = createTurnedLegGeometry(0.96, 0.040, 0.058);
      var bx = [-1.08, 1.08], bz = [-0.78, 0.78];
      for (var i = 0; i < 2; i++) {
        for (var j = 0; j < 2; j++) {
          var post = new THREE.Mesh(postGeo, mats.cherryTimber);
          post.position.set(bx[i], 0, bz[j]);
          post.scale.y = (i === 1) ? 1.15 : 0.78;
          post.castShadow = true;
          bedStation.add(post);
          addContactAO(bedStation, bx[i], 0.004, bz[j], 0.20, 0.20, 0.95);
        }
      }
      addContactAO(bedStation, 0, 0.002, 0, 1.24, 0.92, 0.52);
    })();

    // ステーション3（奥の窓辺）：真鍮カーテンレールと旋削フィニアル
    var curtainStation = new THREE.Group();
    curtainStation.position.set(0, 0, -1.78);
    scene.add(curtainStation);

    (function buildCurtainRod() {
      var rod = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.020, 2.26, 24), mats.satinBrass);
      rod.rotation.z = Math.PI / 2;
      rod.position.set(0, 2.66, 0);
      rod.castShadow = true;
      curtainStation.add(rod);

      var finialPts = [
        new THREE.Vector2(0.001, 0.0),
        new THREE.Vector2(0.024, 0.015),
        new THREE.Vector2(0.042, 0.048),
        new THREE.Vector2(0.020, 0.082),
        new THREE.Vector2(0.032, 0.105),
        new THREE.Vector2(0.001, 0.125)
      ];
      var finialGeo = new THREE.LatheGeometry(finialPts, 28);
      var finL = new THREE.Mesh(finialGeo, mats.satinBrass);
      finL.rotation.z = Math.PI / 2;
      finL.position.set(-1.13, 2.66, 0);
      curtainStation.add(finL);

      var finR = new THREE.Mesh(finialGeo, mats.satinBrass);
      finR.rotation.z = -Math.PI / 2;
      finR.position.set(1.13, 2.66, 0);
      curtainStation.add(finR);
    })();

    // 仕上がりリネン積み重ね用の木製サイドシェルフ（3段階の達成物量が視覚的に積まれる）
    var linenShelfGroup = new THREE.Group();
    linenShelfGroup.position.set(-1.82, 0, -0.55);
    scene.add(linenShelfGroup);

    var foldedBundleMeshes = [];
    var shelfHitMesh = null;
    (function buildLinenShelf() {
      var stoolTop = new THREE.Mesh(createRoundedBoardGeometry(0.68, 0.54, 0.038), mats.cherryTimber);
      stoolTop.position.y = 0.64;
      stoolTop.castShadow = true;
      stoolTop.receiveShadow = true;
      linenShelfGroup.add(stoolTop);

      var legGeo = createTurnedLegGeometry(0.61, 0.022, 0.032);
      var sx = [-0.24, 0.24], sz = [-0.18, 0.18];
      for (var i = 0; i < 2; i++) {
        for (var j = 0; j < 2; j++) {
          var l = new THREE.Mesh(legGeo, mats.cherryTimber);
          l.position.set(sx[i], 0, sz[j]);
          l.castShadow = true;
          linenShelfGroup.add(l);
          addContactAO(linenShelfGroup, sx[i], 0.004, sz[j], 0.12, 0.12, 0.85);
        }
      }
      addContactAO(linenShelfGroup, 0, 0.642, 0, 0.24, 0.19, 0.65);

      // 3段階分のピシッと畳まれたリネン束（各段階クリアで1束ずつ積み上がる）
      var bundleMats = [mats.linenSmall, mats.linenBed, mats.linenCurtain];
      for (var b = 0; b < 3; b++) {
        var bGeo = createRoundedBoardGeometry(0.42 - b * 0.02, 0.32 - b * 0.015, 0.055);
        // 頂点カラーを白基準で初期化
        var vc = new Float32Array(bGeo.attributes.position.count * 3);
        for (var q = 0; q < vc.length; q++) vc[q] = 0.96;
        bGeo.setAttribute('color', new THREE.BufferAttribute(vc, 3));
        var bundle = new THREE.Mesh(bGeo, bundleMats[b]);
        bundle.position.set(0, 0.695 + b * 0.064, 0);
        bundle.castShadow = true;
        bundle.receiveShadow = true;
        bundle.visible = false;
        linenShelfGroup.add(bundle);
        foldedBundleMeshes.push(bundle);
      }

      shelfHitMesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.42, 16, 12),
        mats.carafeGlass
      );
      shelfHitMesh.position.set(0, 0.78, 0);
      shelfHitMesh.visible = false;
      linenShelfGroup.add(shelfHitMesh);
    })();

    // =========================================================================
    // InstancedMesh 群（観葉植物の葉78枚・カーテンリング24個・床木栓と庭飛石72個・3D湯気球220個）
    // =========================================================================
    // 1. 窓辺の観葉植物テラコッタ鉢2基 ＋ InstancedMesh 葉78枚
    (function buildPottedPlants() {
      var potPts = [
        new THREE.Vector2(0.001, 0),
        new THREE.Vector2(0.14, 0),
        new THREE.Vector2(0.19, 0.28),
        new THREE.Vector2(0.21, 0.30),
        new THREE.Vector2(0.21, 0.34),
        new THREE.Vector2(0.18, 0.34),
        new THREE.Vector2(0.16, 0.26)
      ];
      var potGeo = new THREE.LatheGeometry(potPts, 28);
      var potLocations = [[-1.95, 0, -1.62], [2.15, 0, -1.58]];
      for (var p = 0; p < potLocations.length; p++) {
        var pot = new THREE.Mesh(potGeo, mats.terracottaPot);
        pot.position.set(potLocations[p][0], 0, potLocations[p][2]);
        pot.castShadow = true;
        pot.receiveShadow = true;
        scene.add(pot);
        addContactAO(scene, potLocations[p][0], 0.004, potLocations[p][2], 0.24, 0.24, 0.95);
      }

      // 滑らかな曲線葉シェイプ
      var leafShape = new THREE.Shape();
      leafShape.moveTo(0, 0);
      leafShape.quadraticCurveTo(0.09, 0.14, 0.04, 0.34);
      leafShape.quadraticCurveTo(0, 0.42, 0, 0.44);
      leafShape.quadraticCurveTo(0, 0.42, -0.04, 0.34);
      leafShape.quadraticCurveTo(-0.09, 0.14, 0, 0);
      var leafGeo = new THREE.ExtrudeGeometry(leafShape, {
        depth: 0.005,
        bevelEnabled: true,
        bevelThickness: 0.003,
        bevelSize: 0.003,
        bevelSegments: 2
      });

      var totalLeaves = 78;
      var instLeaves = new THREE.InstancedMesh(leafGeo, mats.leafFoliage, totalLeaves);
      instLeaves.castShadow = true;
      instLeaves.receiveShadow = true;
      var dummy = new THREE.Object3D();
      for (var i = 0; i < totalLeaves; i++) {
        var potIdx = i < 39 ? 0 : 1;
        var localIdx = i % 39;
        var goldenAngle = localIdx * 2.39996;
        var tier = localIdx / 39;
        var base = potLocations[potIdx];
        dummy.position.set(
          base[0] + Math.cos(goldenAngle) * (0.04 + tier * 0.09),
          0.31 + (1 - tier) * 0.18,
          base[2] + Math.sin(goldenAngle) * (0.04 + tier * 0.09)
        );
        dummy.rotation.set(0, 0, 0);
        dummy.rotation.y = -goldenAngle + Math.PI * 0.5;
        dummy.rotation.x = 0.28 + tier * 0.78;
        var sc = 0.72 + tier * 0.62;
        dummy.scale.set(sc, sc, sc);
        dummy.updateMatrix();
        instLeaves.setMatrixAt(i, dummy.matrix);
      }
      instLeaves.instanceMatrix.needsUpdate = true;
      scene.add(instLeaves);
    })();

    // 2. 真鍮カーテンリング InstancedMesh (24個)
    var instCurtainRings = (function buildCurtainRings() {
      var ringGeo = new THREE.TorusGeometry(0.034, 0.0065, 14, 28);
      var count = 24;
      var inst = new THREE.InstancedMesh(ringGeo, mats.satinBrass, count);
      inst.castShadow = true;
      var dummy = new THREE.Object3D();
      for (var i = 0; i < count; i++) {
        var u = i / (count - 1);
        dummy.position.set(-0.92 + u * 1.84, 2.66, -1.78);
        dummy.rotation.set(0, Math.PI * 0.42, 0);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      scene.add(inst);
      return inst;
    })();

    // 3. 床の真鍮ダボ栓＆中庭の丸石飛石 InstancedMesh (72個)
    (function buildFloorPegsAndGardenStones() {
      var pegGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.006, 16);
      var count = 72;
      var inst = new THREE.InstancedMesh(pegGeo, mats.satinBrass, count);
      var dummy = new THREE.Object3D();
      for (var i = 0; i < count; i++) {
        if (i < 48) {
          var row = (i / 6) | 0;
          var col = i % 6;
          dummy.position.set(-3.0 + col * 1.2 + (row % 2) * 0.4, 0.002, -1.6 + row * 0.65);
          dummy.scale.set(1, 1, 1);
        } else {
          // 窓外の中庭の真鍮ガーデンランタン縁石オーナメント
          var k = i - 48;
          dummy.position.set(-2.2 + (k % 6) * 0.88, 0.02, -3.2 - Math.floor(k / 6) * 0.95);
          dummy.scale.set(6.5, 3.0, 6.5);
        }
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      scene.add(inst);
    })();

    // =========================================================================
    // 主役オブジェクト①：高分割曲面スチームアイロン ＋ 真鍮安全弁 ＋ 鉄置き台 ＋ ガラス水差し
    // =========================================================================
    var ironGroup = new THREE.Group();
    scene.add(ironGroup);

    var safetyValvePlunger = null;
    var ironContactAO = addContactAO(scene, -0.55, 0.808, 0.72, 0.16, 0.11, 0.85);

    (function buildSculptedSteamIron() {
      // パラボラティアドロップ形状の面取りソールプレート
      var soleShape = new THREE.Shape();
      soleShape.moveTo(-0.125, -0.068);
      soleShape.quadraticCurveTo(-0.135, 0, -0.125, 0.068);
      soleShape.quadraticCurveTo(-0.02, 0.078, 0.145, 0.0);
      soleShape.quadraticCurveTo(-0.02, -0.078, -0.125, -0.068);

      var soleGeo = new THREE.ExtrudeGeometry(soleShape, {
        depth: 0.012,
        bevelEnabled: true,
        bevelThickness: 0.006,
        bevelSize: 0.007,
        bevelSegments: 5,
        curveSegments: 28
      });
      soleGeo.rotateX(-Math.PI / 2);
      var soleMesh = new THREE.Mesh(soleGeo, mats.soleplateSteel);
      soleMesh.position.y = 0.007;
      soleMesh.castShadow = true;
      soleMesh.receiveShadow = true;
      ironGroup.add(soleMesh);

      // 遮熱スカート（一段小さいティアドロップ面取り）
      var skirtGeo = new THREE.ExtrudeGeometry(soleShape, {
        depth: 0.016,
        bevelEnabled: true,
        bevelThickness: 0.008,
        bevelSize: 0.008,
        bevelSegments: 4,
        curveSegments: 24
      });
      skirtGeo.rotateX(-Math.PI / 2);
      skirtGeo.scale(0.88, 1.0, 0.86);
      var skirtMesh = new THREE.Mesh(skirtGeo, mats.satinBrass);
      skirtMesh.position.y = 0.024;
      skirtMesh.castShadow = true;
      ironGroup.add(skirtMesh);

      // 滑らかなドーム本体（高分割球体を流線形に変形）
      var domeGeo = new THREE.SphereGeometry(0.088, 36, 24, 0, Math.PI * 2, 0, Math.PI * 0.56);
      var dPos = domeGeo.attributes.position;
      for (var i = 0; i < dPos.count; i++) {
        var x = dPos.getX(i);
        var y = dPos.getY(i);
        var z = dPos.getZ(i);
        var taper = 1 - clamp((x + 0.09) / 0.22, 0, 1) * 0.52;
        dPos.setXYZ(i, x * 1.32 - 0.012, y * 0.62, z * 0.74 * taper);
      }
      domeGeo.computeVertexNormals();
      var domeMesh = new THREE.Mesh(domeGeo, mats.ironBodySlate);
      domeMesh.position.y = 0.032;
      domeMesh.castShadow = true;
      ironGroup.add(domeMesh);

      // エルゴノミック曲線ハンドル（TubeGeometry）
      var handleCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.095, 0.052, 0),
        new THREE.Vector3(-0.088, 0.128, 0),
        new THREE.Vector3(-0.010, 0.145, 0),
        new THREE.Vector3(0.068, 0.122, 0),
        new THREE.Vector3(0.082, 0.058, 0)
      ]);
      var handleGeo = new THREE.TubeGeometry(handleCurve, 40, 0.016, 16, false);
      var handleMesh = new THREE.Mesh(handleGeo, mats.cherryTimber);
      handleMesh.castShadow = true;
      ironGroup.add(handleMesh);

      // 真鍮温度ダイヤル（LatheGeometry）
      var dialPts = [
        new THREE.Vector2(0.001, 0),
        new THREE.Vector2(0.026, 0),
        new THREE.Vector2(0.028, 0.012),
        new THREE.Vector2(0.020, 0.016),
        new THREE.Vector2(0.001, 0.016)
      ];
      var dialMesh = new THREE.Mesh(new THREE.LatheGeometry(dialPts, 28), mats.satinBrass);
      dialMesh.position.set(0.005, 0.078, 0);
      dialMesh.castShadow = true;
      ironGroup.add(dialMesh);

      // 過負荷ロック時に物理的に飛び出す真鍮安全弁プランジャー（要素Cの構造変化表示要素）
      var valvePts = [
        new THREE.Vector2(0.001, 0),
        new THREE.Vector2(0.011, 0),
        new THREE.Vector2(0.011, 0.036),
        new THREE.Vector2(0.018, 0.040),
        new THREE.Vector2(0.018, 0.050),
        new THREE.Vector2(0.001, 0.054)
      ];
      safetyValvePlunger = new THREE.Mesh(new THREE.LatheGeometry(valvePts, 24), mats.satinBrass);
      safetyValvePlunger.position.set(-0.042, 0.068, 0);
      safetyValvePlunger.castShadow = true;
      ironGroup.add(safetyValvePlunger);

      // 後部コードブーツと編み込み電源コード
      var cordCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.112, 0.055, 0),
        new THREE.Vector3(-0.155, 0.095, -0.02),
        new THREE.Vector3(-0.205, 0.165, -0.05),
        new THREE.Vector3(-0.245, 0.255, -0.08)
      ]);
      var cordMesh = new THREE.Mesh(new THREE.TubeGeometry(cordCurve, 24, 0.0065, 12, false), mats.ironBodySlate);
      ironGroup.add(cordMesh);
    })();

    // アイロン待機レスト台と水差し（各段階の作業面脇へ追従配置）
    var stationPropsGroup = new THREE.Group();
    scene.add(stationPropsGroup);

    var restStandGroup = new THREE.Group();
    stationPropsGroup.add(restStandGroup);
    var restStandHitMesh = null;

    (function buildIronRestStand() {
      var ring = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.145, 0.016, 32), mats.satinBrass);
      ring.position.y = 0.008;
      ring.castShadow = true;
      ring.receiveShadow = true;
      restStandGroup.add(ring);

      var pad = new THREE.Mesh(new THREE.CylinderGeometry(0.118, 0.118, 0.020, 32), mats.terracottaPot);
      pad.position.y = 0.012;
      pad.receiveShadow = true;
      restStandGroup.add(pad);

      addContactAO(restStandGroup, 0, 0.001, 0, 0.18, 0.18, 0.85);

      restStandHitMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.08, 16), mats.carafeGlass);
      restStandHitMesh.position.y = 0.04;
      restStandHitMesh.visible = false;
      restStandGroup.add(restStandHitMesh);
    })();

    var carafeGroup = new THREE.Group();
    stationPropsGroup.add(carafeGroup);
    var carafeRippleRing = null;
    var carafeHitMesh = null;

    (function buildWaterCarafe() {
      var vesselPts = [
        new THREE.Vector2(0.001, 0.0),
        new THREE.Vector2(0.082, 0.0),
        new THREE.Vector2(0.098, 0.065),
        new THREE.Vector2(0.078, 0.145),
        new THREE.Vector2(0.042, 0.215),
        new THREE.Vector2(0.056, 0.265),
        new THREE.Vector2(0.052, 0.270),
        new THREE.Vector2(0.038, 0.215),
        new THREE.Vector2(0.072, 0.145),
        new THREE.Vector2(0.090, 0.065),
        new THREE.Vector2(0.001, 0.008)
      ];
      var vessel = new THREE.Mesh(new THREE.LatheGeometry(vesselPts, 36), mats.carafeGlass);
      vessel.castShadow = true;
      carafeGroup.add(vessel);

      var waterInner = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.086, 0.135, 32), mats.carafeWater);
      waterInner.position.y = 0.074;
      carafeGroup.add(waterInner);

      // 過負荷時に水差しタップを非言語で誘導する水面波紋リング
      carafeRippleRing = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.008, 14, 36), mats.carafeWater);
      carafeRippleRing.rotation.x = Math.PI / 2;
      carafeRippleRing.position.y = 0.02;
      carafeRippleRing.visible = false;
      carafeGroup.add(carafeRippleRing);

      addContactAO(carafeGroup, 0, 0.001, 0, 0.14, 0.14, 0.85);

      carafeHitMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.30, 18), mats.carafeGlass);
      carafeHitMesh.position.y = 0.14;
      carafeHitMesh.visible = false;
      carafeGroup.add(carafeHitMesh);
    })();

    // カーテン段階用の小さな木製サイドテーブル（水差しとレスト台の置き場）
    var curtainSideTable = new THREE.Group();
    curtainSideTable.position.set(1.36, 0, -1.26);
    scene.add(curtainSideTable);
    (function buildCurtainSideTable() {
      var top = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.26, 0.036, 32), mats.cherryTimber);
      top.position.y = 0.74;
      top.castShadow = true;
      top.receiveShadow = true;
      curtainSideTable.add(top);
      var stem = new THREE.Mesh(createTurnedLegGeometry(0.73, 0.035, 0.055), mats.cherryTimber);
      stem.castShadow = true;
      curtainSideTable.add(stem);
      var base = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.22, 0.03, 28), mats.cherryTimber);
      base.position.y = 0.015;
      base.castShadow = true;
      curtainSideTable.add(base);
      addContactAO(curtainSideTable, 0, 0.003, 0, 0.26, 0.26, 0.9);
    })();

    // =========================================================================
    // 主役オブジェクト②：熱伝導＆シワ高さ場でリアルタイム変形する3D布メッシュ ＋ 状態構造体
    // =========================================================================
    var clothGroup = new THREE.Group();
    scene.add(clothGroup);

    var clothMesh = null;
    var clothGeo = null;
    var clothRimMesh = null;

    // 状態分岐の3D構造変化要素
    // 1. STATE_THERMAL_OVERLOAD_LOCK 用：過熱焦げハローリング
    var scorchHaloMesh = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.014, 16, 40), mats.thermalWarning);
    scorchHaloMesh.visible = false;
    scene.add(scorchHaloMesh);

    // 2. STATE_CREASE_JAM_BREAKDOWN 用：二重折れジワ隆起尾根メッシュ群
    var creaseRidgeGroup = new THREE.Group();
    scene.add(creaseRidgeGroup);
    var creaseRidgePool = [];
    (function buildCreaseRidgePool() {
      var ridgeGeo = new THREE.CylinderGeometry(0.014, 0.022, 0.16, 16);
      ridgeGeo.rotateZ(Math.PI / 2);
      for (var i = 0; i < 12; i++) {
        var rm = new THREE.Mesh(ridgeGeo, mats.thermalWarning);
        rm.castShadow = true;
        rm.visible = false;
        creaseRidgeGroup.add(rm);
        creaseRidgePool.push(rm);
      }
    })();

    // 3. STATE_STAGE_CLEAR_CASCADE および 蓄積2 用：窓から差し込むボリュメトリック陽光シャフト
    var sunbeamGroup = new THREE.Group();
    scene.add(sunbeamGroup);
    var sunbeamMeshes = [];
    var clearHaloRing = null;
    (function buildSunbeams() {
      var beamConfigs = [
        { x: -0.78, y: 1.95, z: -1.15, rTop: 0.28, rBot: 0.68, len: 3.6 },
        { x: 0.05, y: 2.02, z: -1.05, rTop: 0.34, rBot: 0.82, len: 3.9 },
        { x: 0.82, y: 1.95, z: -1.15, rTop: 0.28, rBot: 0.68, len: 3.6 }
      ];
      for (var i = 0; i < beamConfigs.length; i++) {
        var bc = beamConfigs[i];
        var bGeo = new THREE.CylinderGeometry(bc.rTop, bc.rBot, bc.len, 24, 1, true);
        var bm = new THREE.Mesh(bGeo, mats.sunbeamVolumetric);
        bm.position.set(bc.x, bc.y - 0.55, bc.z + 0.85);
        bm.rotation.x = 0.62;
        bm.rotation.z = -0.18;
        sunbeamGroup.add(bm);
        sunbeamMeshes.push(bm);
      }

      clearHaloRing = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.018, 16, 48), mats.sunbeamVolumetric);
      clearHaloRing.visible = false;
      scene.add(clearHaloRing);
    })();

    // 4. 3D湯気粒子システム ＋ 空間上層の湯気天蓋（蓄積2：220個の3D球体 InstancedMesh）
    var STEAM_MAX = 220;
    var CANOPY_SLOTS = 64; // 0..63 は空間上層に漂い蓄積する湯気層、64..219 は熱い格子から立ち上る湯気粒子
    var steamSphereGeo = new THREE.SphereGeometry(1.0, 16, 12);
    var instSteam = new THREE.InstancedMesh(steamSphereGeo, mats.steamCloud, STEAM_MAX);
    instSteam.frustumCulled = false;
    scene.add(instSteam);

    var steamParticles = [];
    for (var sp = 0; sp < STEAM_MAX; sp++) {
      steamParticles.push({
        active: sp < CANOPY_SLOTS,
        isCanopy: sp < CANOPY_SLOTS,
        x: (Math.random() - 0.5) * 4.4,
        y: 2.35 + Math.random() * 0.65,
        z: -1.4 + Math.random() * 2.6,
        vx: (Math.random() - 0.5) * 0.12,
        vy: 0.25 + Math.random() * 0.35,
        vz: (Math.random() - 0.5) * 0.12,
        age: Math.random() * 6.0,
        life: 1.6 + Math.random() * 1.2,
        baseScale: sp < CANOPY_SLOTS ? (0.18 + Math.random() * 0.22) : 0.04
      });
    }
    var nextDynamicSteamIdx = CANOPY_SLOTS;

    function spawnSteamWorld(wx, wy, wz, intensity, isBurst) {
      var p = steamParticles[nextDynamicSteamIdx];
      nextDynamicSteamIdx++;
      if (nextDynamicSteamIdx >= STEAM_MAX) nextDynamicSteamIdx = CANOPY_SLOTS;

      p.active = true;
      p.x = wx + (Math.random() - 0.5) * 0.05;
      p.y = wy + 0.015;
      p.z = wz + (Math.random() - 0.5) * 0.05;
      p.vx = (Math.random() - 0.5) * (isBurst ? 0.38 : 0.16);
      p.vy = (isBurst ? 0.55 : 0.32) + intensity * 0.42 + Math.random() * 0.18;
      p.vz = (Math.random() - 0.5) * (isBurst ? 0.38 : 0.16);
      p.age = 0;
      p.life = (isBurst ? 1.55 : 1.35) + Math.random() * 0.65;
      p.baseScale = (isBurst ? 0.052 : 0.036) * (0.75 + 0.55 * intensity);
    }

    // =========================================================================
    // 各段階の3D座標変換と布メッシュ再構築
    // =========================================================================
    var STAGE_LAYOUTS = [
      {
        // 1. 小さなシーツ（木製アイロン台上）
        center: new THREE.Vector3(-0.58, 0.808, 0.72),
        restPos: new THREE.Vector3(0.14, 0.794, 0.72),
        carafePos: new THREE.Vector3(0.14, 0.794, 0.41),
        camBase: new THREE.Vector3(-0.56, 2.04, 2.18),
        camLook: new THREE.Vector3(-0.50, 0.78, 0.66),
        mat: mats.linenSmall,
        baseTint: [0.95, 0.92, 0.86]
      },
      {
        // 2. 大きなベッドシーツ（木製ベッド上）
        center: new THREE.Vector3(1.36, 0.625, 0.15),
        restPos: new THREE.Vector3(0.42, 0.614, 0.80),
        carafePos: new THREE.Vector3(0.74, 0.614, 0.80),
        camBase: new THREE.Vector3(1.22, 2.28, 2.38),
        camLook: new THREE.Vector3(1.32, 0.62, 0.14),
        mat: mats.linenBed,
        baseTint: [0.89, 0.93, 0.97]
      },
      {
        // 3. カーテン（窓辺の真鍮レールに縦吊り）
        center: new THREE.Vector3(0.0, 1.56, -1.72),
        restPos: new THREE.Vector3(1.28, 0.758, -1.24),
        carafePos: new THREE.Vector3(1.44, 0.758, -1.36),
        camBase: new THREE.Vector3(0.05, 1.66, 0.92),
        camLook: new THREE.Vector3(0.04, 1.52, -1.68),
        mat: mats.linenCurtain,
        baseTint: [0.96, 0.90, 0.78]
      }
    ];

    function clothUVToWorld(u, v, heightOffset, outVec) {
      var st = sim.stageIndex;
      var cfg = sim.config;
      var lay = STAGE_LAYOUTS[st];
      var h = heightOffset || 0;
      if (!outVec) outVec = new THREE.Vector3();

      if (cfg.orientation === 'vertical') {
        // v=0 が上端（カーテンリング側）、v=1 が下端裾
        var wx = lay.center.x + (u - 0.5) * cfg.worldWidth;
        var wy = lay.center.y + (0.5 - v) * cfg.worldHeight;
        var wz = lay.center.z + h;
        outVec.set(wx, wy, wz);
      } else {
        var hx = lay.center.x + (u - 0.5) * cfg.worldWidth;
        var hy = lay.center.y + h;
        var hz = lay.center.z + (v - 0.5) * cfg.worldHeight;
        outVec.set(hx, hy, hz);
      }
      return outVec;
    }

    function rebuildStageClothMesh() {
      if (clothMesh) {
        clothGroup.remove(clothMesh);
        clothGeo.dispose();
      }
      if (clothRimMesh) {
        clothGroup.remove(clothRimMesh);
        clothRimMesh.geometry.dispose();
      }

      var cfg = sim.config;
      var lay = STAGE_LAYOUTS[sim.stageIndex];

      clothGeo = new THREE.PlaneGeometry(cfg.worldWidth, cfg.worldHeight, sim.nx - 1, sim.ny - 1);
      var vCount = clothGeo.attributes.position.count;
      var colors = new Float32Array(vCount * 3);
      for (var i = 0; i < vCount; i++) {
        colors[i * 3] = 0.92;
        colors[i * 3 + 1] = 0.90;
        colors[i * 3 + 2] = 0.86;
      }
      clothGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

      clothMesh = new THREE.Mesh(clothGeo, lay.mat);
      clothMesh.castShadow = true;
      clothMesh.receiveShadow = true;
      clothGroup.add(clothMesh);

      // 布端の厚みパイピング縁（TubeGeometry による立体ヘム）
      var hw = cfg.worldWidth * 0.5, hh = cfg.worldHeight * 0.5;
      var rimPts;
      if (cfg.orientation === 'vertical') {
        rimPts = [
          new THREE.Vector3(lay.center.x - hw, lay.center.y + hh, lay.center.z),
          new THREE.Vector3(lay.center.x + hw, lay.center.y + hh, lay.center.z),
          new THREE.Vector3(lay.center.x + hw, lay.center.y - hh, lay.center.z),
          new THREE.Vector3(lay.center.x - hw, lay.center.y - hh, lay.center.z)
        ];
      } else {
        rimPts = [
          new THREE.Vector3(lay.center.x - hw, lay.center.y - 0.004, lay.center.z - hh),
          new THREE.Vector3(lay.center.x + hw, lay.center.y - 0.004, lay.center.z - hh),
          new THREE.Vector3(lay.center.x + hw, lay.center.y - 0.004, lay.center.z + hh),
          new THREE.Vector3(lay.center.x - hw, lay.center.y - 0.004, lay.center.z + hh)
        ];
      }
      var rimCurve = new THREE.CatmullRomCurve3(rimPts, true, 'catmullrom', 0.06);
      clothRimMesh = new THREE.Mesh(new THREE.TubeGeometry(rimCurve, 64, 0.011, 10, true), lay.mat);
      clothRimMesh.castShadow = true;
      clothGroup.add(clothRimMesh);

      // レスト台と水差しの位置更新
      restStandGroup.position.copy(lay.restPos);
      carafeGroup.position.copy(lay.carafePos);
      curtainSideTable.visible = (sim.stageIndex === 2);
      instCurtainRings.visible = true;

      updateClothGeometryFromSim();
    }

    var tmpVec = new THREE.Vector3();
    function updateClothGeometryFromSim() {
      if (!clothGeo) return;
      var pos = clothGeo.attributes.position;
      var col = clothGeo.attributes.color;
      var nx = sim.nx;
      var ny = sim.ny;
      var lay = STAGE_LAYOUTS[sim.stageIndex];
      var bt = lay.baseTint;

      var scorchShown = false;
      var ridgeIdx = 0;

      for (var j = 0; j < ny; j++) {
        var v = j / (ny - 1);
        for (var i = 0; i < nx; i++) {
          var u = i / (nx - 1);
          var k = j * nx + i;
          var h = sim.height[k];

          // 張力連鎖波による心地よい表面のさざ波リフト
          var waveLift = 0;
          for (var w = 0; w < sim.activeTensionWaves.length; w++) {
            var wv = sim.activeTensionWaves[w];
            var dist = Math.sqrt((u - wv.u) * (u - wv.u) + (v - wv.v) * (v - wv.v));
            var band = Math.exp(-Math.abs(dist - wv.radius) * 34);
            waveLift += band * 0.012 * wv.strength;
          }

          clothUVToWorld(u, v, h + waveLift, tmpVec);
          pos.setXYZ(k, tmpVec.x, tmpVec.y, tmpVec.z);

          // 頂点カラー：シワの陰影、ピシッとした艶、湿り気、過熱や折れジワの物理状態を非言語で表現
          var valleyShade = 1.0 - Math.min(0.28, Math.abs(h) * 4.2);
          var crispGlow = sim.crisp[k] * 0.075;
          var dampDark = Math.max(0, sim.moisture[k] - 0.42) * 0.14;
          var warmTint = Math.min(0.10, sim.temp[k] * 0.09);

          var r = (bt[0] * valleyShade + crispGlow + warmTint * 0.6) * (1 - dampDark);
          var g = (bt[1] * valleyShade + crispGlow + warmTint * 0.25) * (1 - dampDark);
          var b = (bt[2] * valleyShade + crispGlow * 0.85 - warmTint * 0.15) * (1 - dampDark * 0.85);

          if (sim.overheated[k]) {
            r = 0.72; g = 0.41; b = 0.19;
            if (!scorchShown) {
              scorchShown = true;
              scorchHaloMesh.position.copy(tmpVec);
              if (sim.config.orientation === 'vertical') {
                scorchHaloMesh.rotation.set(0, 0, 0);
                scorchHaloMesh.position.z += 0.015;
              } else {
                scorchHaloMesh.rotation.set(Math.PI / 2, 0, 0);
                scorchHaloMesh.position.y += 0.015;
              }
            }
          } else if (sim.jammed[k]) {
            r *= 0.76; g *= 0.72; b *= 0.68;
            if (ridgeIdx < creaseRidgePool.length && ((i + j) % 2 === 0)) {
              var rm = creaseRidgePool[ridgeIdx++];
              rm.visible = true;
              rm.position.copy(tmpVec);
              if (sim.config.orientation === 'vertical') {
                rm.rotation.set(0, 0, sim.ironAngle + Math.PI * 0.5);
                rm.position.z += 0.022;
              } else {
                rm.rotation.set(0, -sim.ironAngle, 0);
                rm.position.y += 0.022;
              }
            }
          }

          col.setXYZ(k, clamp(r, 0, 1), clamp(g, 0, 1), clamp(b, 0, 1));
        }
      }

      for (var rLeft = ridgeIdx; rLeft < creaseRidgePool.length; rLeft++) {
        creaseRidgePool[rLeft].visible = false;
      }
      scorchHaloMesh.visible = sim.structuralFlags.scorchHaloVisible && scorchShown;

      pos.needsUpdate = true;
      col.needsUpdate = true;
      clothGeo.computeVertexNormals();

      // ピシッと伸びた面積に応じて表面のラフネスが下がり絹のような艶が出る
      lay.mat.roughness = lerp(0.80, 0.50, sim.stageCrispRatio);
    }

    rebuildStageClothMesh();

    // =========================================================================
    // カメラ視差制御とアイロン3D姿勢更新
    // =========================================================================
    var camPosCurrent = STAGE_LAYOUTS[0].camBase.clone();
    var camLookCurrent = STAGE_LAYOUTS[0].camLook.clone();
    var userOrbitYaw = 0;
    var userOrbitPitch = 0;

    var ironPosCurrent = new THREE.Vector3(-0.58, 0.82, 0.72);
    var completedStagesMask = [false, false, false];
    var prevCascadeCount = 0;
    var prevStateId = sim.stateId;
    var clearAutoTimer = 0;

    function updateIronAndCamera(dt, elapsed) {
      var lay = STAGE_LAYOUTS[sim.stageIndex];
      var cfg = sim.config;
      var flags = sim.structuralFlags;

      // アイロン目標座標の算出（レスト台待機 vs 布上滑走）
      var targetPos = new THREE.Vector3();
      if (flags.ironDockedOnStand) {
        targetPos.copy(lay.restPos);
        targetPos.y += 0.024;
      } else {
        var cellI = clamp(Math.round(sim.ironU * (sim.nx - 1)), 0, sim.nx - 1);
        var cellJ = clamp(Math.round(sim.ironV * (sim.ny - 1)), 0, sim.ny - 1);
        var localH = sim.height[cellJ * sim.nx + cellI] || 0;
        var hover = sim.isPressing ? 0.004 : 0.028;
        clothUVToWorld(sim.ironU, sim.ironV, Math.max(0, localH) + hover, targetPos);
      }

      ironPosCurrent.lerp(targetPos, Math.min(1, dt * 18));
      ironGroup.position.copy(ironPosCurrent);

      // カーテン（縦面）とシーツ（水平面）でのアイロン3D姿勢と進行方向チルト
      if (cfg.orientation === 'vertical' && !flags.ironDockedOnStand) {
        ironGroup.rotation.set(0, 0, 0);
        ironGroup.rotation.x = Math.PI * 0.5;
        ironGroup.rotation.y = -sim.ironAngle;
        ironContactAO.visible = false;
      } else {
        var tiltPitch = sim.isPressing ? clamp(sim.ironSpeed * 0.05, 0, 0.08) : -0.04;
        ironGroup.rotation.set(0, -sim.ironAngle, -tiltPitch);
        ironContactAO.visible = true;
        ironContactAO.position.set(ironPosCurrent.x, lay.center.y + 0.003, ironPosCurrent.z);
        var aoScale = flags.ironDockedOnStand ? 0.7 : (sim.isPressing ? 1.05 : 0.85);
        ironContactAO.scale.set(aoScale, 1, aoScale);
      }

      // 安全弁プランジャーの構造変化（STATE_THERMAL_OVERLOAD_LOCK 時に突出＋警告発光）
      var targetValveY = flags.safetyValvePopped ? 0.112 : 0.068;
      safetyValvePlunger.position.y = lerp(safetyValvePlunger.position.y, targetValveY, Math.min(1, dt * 14));
      safetyValvePlunger.material = flags.safetyValvePopped ? mats.thermalWarning : mats.satinBrass;

      // 水差し波紋リングの非言語誘導表示（過負荷ロック中または折れジワ発生中に脈動）
      if (sim.stateId === STATE_IDS.THERMAL_OVERLOAD_LOCK || sim.stateId === STATE_IDS.CREASE_JAM_BREAKDOWN) {
        carafeRippleRing.visible = true;
        var pulse = 1.0 + 0.28 * Math.sin(elapsed * 5.2);
        carafeRippleRing.scale.set(pulse, pulse, 1);
      } else {
        carafeRippleRing.visible = false;
      }

      // 段階達成時の折り畳みリネン束（蓄積1の立体物量表現）と陽光ハロー
      if (sim.stateId === STATE_IDS.STAGE_CLEAR_CASCADE) {
        completedStagesMask[sim.stageIndex] = true;
        clearHaloRing.visible = true;
        clearHaloRing.position.copy(lay.center);
        if (cfg.orientation === 'vertical') {
          clearHaloRing.rotation.set(0, 0, elapsed * 0.6);
          clearHaloRing.position.z += 0.06;
        } else {
          clearHaloRing.rotation.set(Math.PI / 2, 0, elapsed * 0.6);
          clearHaloRing.position.y += 0.06;
        }
        var hScale = 1.0 + 0.18 * Math.sin(elapsed * 3.2);
        clearHaloRing.scale.set(hScale, hScale, 1);
      } else {
        clearHaloRing.visible = false;
      }

      for (var b = 0; b < 3; b++) {
        foldedBundleMeshes[b].visible = completedStagesMask[b];
      }

      // 蓄積2（空間に満ちる湯気層）による陽光ボリュメトリックビームと室内散乱光の増幅
      var steamLevel = clamp(sim.roomSteamAccum, 0, 1.3);
      var beamBonus = flags.sunbeamHaloVisible ? 0.11 : 0.0;
      mats.sunbeamVolumetric.opacity = 0.045 + steamLevel * 0.11 + beamBonus;
      steamScatterLight.intensity = 0.22 + steamLevel * 0.85 + (flags.sunbeamHaloVisible ? 0.45 : 0);

      // 透視投影カメラの動的視差移動（アイロン位置オフセット＋視点ドラッグ回転で実際に遠近が変化）
      var offU = (sim.ironU - 0.5) * 0.46;
      var offV = (sim.ironV - 0.5) * 0.34;
      var desiredCam = lay.camBase.clone();
      var desiredLook = lay.camLook.clone();

      if (cfg.orientation === 'vertical') {
        desiredCam.x += offU * 0.85;
        desiredCam.y -= offV * 0.65;
        desiredLook.x += offU * 0.55;
        desiredLook.y -= offV * 0.55;
      } else {
        desiredCam.x += offU * 0.90;
        desiredCam.z += offV * 0.72;
        desiredLook.x += offU * 0.55;
        desiredLook.z += offV * 0.45;
      }

      // 背景ドラッグによる自由オービット視差を加算
      var rel = desiredCam.clone().sub(desiredLook);
      var radius = rel.length();
      var theta = Math.atan2(rel.x, rel.z) + userOrbitYaw;
      var phi = clamp(Math.asin(clamp(rel.y / Math.max(0.1, radius), -0.95, 0.95)) + userOrbitPitch, 0.18, 1.28);
      desiredCam.set(
        desiredLook.x + radius * Math.cos(phi) * Math.sin(theta),
        desiredLook.y + radius * Math.sin(phi),
        desiredLook.z + radius * Math.cos(phi) * Math.cos(theta)
      );

      camPosCurrent.lerp(desiredCam, Math.min(1, dt * 5.2));
      camLookCurrent.lerp(desiredLook, Math.min(1, dt * 6.5));
      camera.position.copy(camPosCurrent);
      camera.lookAt(camLookCurrent);
    }

    // 3D湯気粒子 InstancedMesh 更新（熱い格子からの立ち上り＋空間上層の湯気天蓋蓄積）
    var steamDummy = new THREE.Object3D();
    function updateSteamParticles(dt, elapsed) {
      var spawned = sim.consumeSteamParticles();
      for (var s = 0; s < spawned.length; s++) {
        var sp = spawned[s];
        clothUVToWorld(sp.u, sp.v, 0.02, tmpVec);
        spawnSteamWorld(tmpVec.x, tmpVec.y, tmpVec.z, sp.intensity, sp.burst);
      }

      // アイドル中もアイロン底面から微かな湯気が立ち上り存在感を示す
      if (!sim.structuralFlags.safetyValvePopped && Math.random() < dt * 7.5) {
        spawnSteamWorld(ironPosCurrent.x, ironPosCurrent.y + 0.02, ironPosCurrent.z, 0.30, false);
      }

      var canopyDensity = clamp(sim.roomSteamAccum / 1.0, 0, 1);

      for (var i = 0; i < STEAM_MAX; i++) {
        var p = steamParticles[i];
        if (p.isCanopy) {
          // 蓄積2：空間上層に消えずにふんわり溜まる湯気層
          p.age += dt;
          p.x += Math.sin(elapsed * 0.35 + i * 0.7) * 0.06 * dt;
          p.z += Math.cos(elapsed * 0.28 + i * 1.1) * 0.05 * dt;
          var visScale = p.baseScale * (0.04 + 1.45 * canopyDensity) * (0.88 + 0.12 * Math.sin(elapsed * 1.2 + i));
          if (canopyDensity < 0.03) visScale = 0.0001;
          steamDummy.position.set(p.x, p.y + Math.sin(elapsed * 0.6 + i) * 0.06, p.z);
          steamDummy.scale.set(visScale * 1.7, visScale * 0.62, visScale * 1.5);
        } else if (p.active) {
          p.age += dt;
          if (p.age >= p.life) {
            p.active = false;
            steamDummy.scale.set(0.0001, 0.0001, 0.0001);
          } else {
            var prog = p.age / p.life;
            p.x += (p.vx + Math.sin(elapsed * 2.4 + i) * 0.08) * dt;
            p.y += p.vy * (1 - prog * 0.35) * dt;
            p.z += (p.vz + Math.cos(elapsed * 2.1 + i) * 0.08) * dt;
            var bell = Math.sin(prog * Math.PI);
            var sc = p.baseScale * (0.6 + prog * 2.3) * Math.max(0.02, bell);
            steamDummy.position.set(p.x, p.y, p.z);
            steamDummy.scale.set(sc * 1.15, sc * 0.95, sc * 1.15);
          }
        } else {
          steamDummy.position.set(0, -10, 0);
          steamDummy.scale.set(0.0001, 0.0001, 0.0001);
        }
        steamDummy.updateMatrix();
        instSteam.setMatrixAt(i, steamDummy.matrix);
      }
      instSteam.instanceMatrix.needsUpdate = true;
    }

    // =========================================================================
    // タップ＆ドラッグ操作制御（3Dレイキャスト・文字UI一切なし）
    // =========================================================================
    var raycaster = new THREE.Raycaster();
    var pointerNDC = new THREE.Vector2();
    var dragPlane = new THREE.Plane();
    var planeHitPoint = new THREE.Vector3();

    var pointerState = {
      isDown: false,
      pointerId: null,
      mode: 'none', // 'cloth' | 'carafe' | 'rest' | 'orbit' | 'next_stage'
      downTime: 0,
      downX: 0,
      downY: 0,
      lastX: 0,
      lastY: 0,
      movedDist: 0,
      hasDragged: false,
      lastU: 0.5,
      lastV: 0.5,
      currentU: 0.5,
      currentV: 0.5
    };

    function updateNDC(clientX, clientY) {
      var rect = renderer.domElement.getBoundingClientRect();
      pointerNDC.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      pointerNDC.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    }

    function projectToActiveClothUV() {
      var lay = STAGE_LAYOUTS[sim.stageIndex];
      var cfg = sim.config;
      if (cfg.orientation === 'vertical') {
        dragPlane.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 0, 1), lay.center);
      } else {
        dragPlane.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), lay.center);
      }
      raycaster.setFromCamera(pointerNDC, camera);
      var hit = raycaster.ray.intersectPlane(dragPlane, planeHitPoint);
      if (!hit) return null;

      var u, v;
      if (cfg.orientation === 'vertical') {
        u = (planeHitPoint.x - lay.center.x) / cfg.worldWidth + 0.5;
        v = 0.5 - (planeHitPoint.y - lay.center.y) / cfg.worldHeight;
      } else {
        u = (planeHitPoint.x - lay.center.x) / cfg.worldWidth + 0.5;
        v = (planeHitPoint.z - lay.center.z) / cfg.worldHeight + 0.5;
      }
      return { u: u, v: v, inBounds: (u >= -0.04 && u <= 1.04 && v >= -0.04 && v <= 1.04) };
    }

    function onPointerDown(ev) {
      if (pointerState.isDown) return;
      audio.unlock();
      updateNDC(ev.clientX, ev.clientY);
      raycaster.setFromCamera(pointerNDC, camera);

      pointerState.isDown = true;
      pointerState.pointerId = ev.pointerId;
      pointerState.downTime = performance.now();
      pointerState.downX = ev.clientX;
      pointerState.downY = ev.clientY;
      pointerState.lastX = ev.clientX;
      pointerState.lastY = ev.clientY;
      pointerState.movedDist = 0;
      pointerState.hasDragged = false;

      if (renderer.domElement.setPointerCapture && ev.pointerId !== undefined) {
        try { renderer.domElement.setPointerCapture(ev.pointerId); } catch (e) {}
      }

      // 1. 水差しへのヒット判定（過負荷安全ロック解除や潤い補給）
      if (raycaster.intersectObject(carafeHitMesh, false).length > 0) {
        pointerState.mode = 'carafe';
        return;
      }

      // 2. 段階クリア状態なら布またはリネン棚のタップで次の段階へ進行
      if (sim.stateId === STATE_IDS.STAGE_CLEAR_CASCADE) {
        if (raycaster.intersectObjects([clothMesh, shelfHitMesh], false).length > 0) {
          pointerState.mode = 'next_stage';
          return;
        }
      }

      // 3. レスト台へのヒット判定
      if (raycaster.intersectObject(restStandHitMesh, false).length > 0) {
        pointerState.mode = 'rest';
        return;
      }

      // 4. 布メッシュまたはアイロンへのヒット判定
      var hitClothOrIron = raycaster.intersectObject(clothMesh, false).length > 0 ||
                           raycaster.intersectObjects(ironGroup.children, true).length > 0;
      var proj = projectToActiveClothUV();
      if ((hitClothOrIron || (proj && proj.inBounds)) && proj) {
        pointerState.mode = 'cloth';
        pointerState.currentU = clamp(proj.u, 0, 1);
        pointerState.currentV = clamp(proj.v, 0, 1);
        pointerState.lastU = pointerState.currentU;
        pointerState.lastV = pointerState.currentV;
        return;
      }

      // 5. 室内背景ドラッグ（透視投影カメラのオービット視差変化＋布外空振り状態）
      pointerState.mode = 'orbit';
    }

    function onPointerMove(ev) {
      if (!pointerState.isDown) return;
      var dx = ev.clientX - pointerState.lastX;
      var dy = ev.clientY - pointerState.lastY;
      pointerState.movedDist += Math.sqrt(dx * dx + dy * dy);
      pointerState.lastX = ev.clientX;
      pointerState.lastY = ev.clientY;

      if (pointerState.movedDist > 7) {
        pointerState.hasDragged = true;
      }

      updateNDC(ev.clientX, ev.clientY);

      if (pointerState.mode === 'cloth') {
        var proj = projectToActiveClothUV();
        if (proj) {
          if (proj.u < -0.08 || proj.u > 1.08 || proj.v < -0.08 || proj.v > 1.08) {
            // 布の外へ大きく外れた場合は布外待機状態へ遷移
            sim.applyPointerInput({ onCloth: false, u: proj.u, v: proj.v, dt: 0.016, isDown: false });
          } else {
            pointerState.currentU = clamp(proj.u, 0, 1);
            pointerState.currentV = clamp(proj.v, 0, 1);
          }
        }
      } else if (pointerState.mode === 'orbit' && pointerState.hasDragged) {
        userOrbitYaw = clamp(userOrbitYaw - dx * 0.0045, -0.44, 0.44);
        userOrbitPitch = clamp(userOrbitPitch + dy * 0.0035, -0.22, 0.26);
      }
    }

    function advanceToNextStageSmooth() {
      clearAutoTimer = 0;
      userOrbitYaw *= 0.35;
      userOrbitPitch *= 0.35;
      sim.applyTapInput({ target: 'next_stage' });
      rebuildStageClothMesh();
    }

    function onPointerUp() {
      if (!pointerState.isDown) return;
      var duration = performance.now() - pointerState.downTime;
      var isTap = (!pointerState.hasDragged && duration < 280);

      if (pointerState.mode === 'carafe') {
        sim.applyTapInput({ target: 'carafe' });
        audio.playCarafeRefresh();
        var lay = STAGE_LAYOUTS[sim.stageIndex];
        for (var m = 0; m < 14; m++) {
          spawnSteamWorld(
            lay.center.x + (Math.random() - 0.5) * 0.8,
            lay.center.y + 0.06,
            lay.center.z + (Math.random() - 0.5) * 0.6,
            0.75,
            true
          );
        }
        updateClothGeometryFromSim();
      } else if (pointerState.mode === 'next_stage' && isTap) {
        advanceToNextStageSmooth();
      } else if (pointerState.mode === 'rest' && isTap) {
        sim.applyTapInput({ target: 'off_cloth', u: -0.25, v: 0.5 });
        audio.playSteamBurst();
        var rPos = STAGE_LAYOUTS[sim.stageIndex].restPos;
        for (var r = 0; r < 8; r++) {
          spawnSteamWorld(rPos.x, rPos.y + 0.06, rPos.z, 0.65, true);
        }
      } else if (pointerState.mode === 'cloth' && isTap) {
        if (sim.stateId === STATE_IDS.STAGE_CLEAR_CASCADE) {
          advanceToNextStageSmooth();
        } else {
          sim.applyTapInput({ target: 'cloth', u: pointerState.currentU, v: pointerState.currentV });
          audio.playSteamBurst();
          updateClothGeometryFromSim();
        }
      } else if (pointerState.mode === 'orbit' && isTap) {
        sim.applyTapInput({ target: 'off_cloth', u: -0.25, v: 0.5 });
      }

      sim.isPressing = false;
      sim.ironSpeed = 0;
      pointerState.isDown = false;
      pointerState.mode = 'none';
    }

    var domEl = renderer.domElement;
    domEl.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);

    function onResize() {
      var w = container.clientWidth || window.innerWidth;
      var h = Math.max(1, container.clientHeight || window.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    }
    window.addEventListener('resize', onResize);

    // =========================================================================
    // メインアニメーション＆熱伝導シミュレーションループ
    // =========================================================================
    var lastTime = performance.now();
    var elapsedTotal = 0;

    function animate(now) {
      requestAnimationFrame(animate);
      var dt = clamp((now - lastTime) * 0.001, 0.001, 0.05);
      lastTime = now;
      elapsedTotal += dt;

      if (pointerState.isDown && pointerState.mode === 'cloth') {
        var holdMs = now - pointerState.downTime;
        // ドラッグ移動開始後、または160ms以上の押下継続で物理アイロン接触を入力評価
        if (pointerState.hasDragged || holdMs >= 160) {
          var du = pointerState.currentU - pointerState.lastU;
          var dv = pointerState.currentV - pointerState.lastV;
          pointerState.lastU = pointerState.currentU;
          pointerState.lastV = pointerState.currentV;
          sim.applyPointerInput({
            onCloth: true,
            u: pointerState.currentU,
            v: pointerState.currentV,
            du: du,
            dv: dv,
            dt: dt,
            isDown: true
          });
        } else {
          sim.stepPhysics(dt, null);
        }
      } else {
        sim.stepPhysics(dt, null);
      }

      // 状態変化に応じた非言語サウンドフィードバックと次段階への自然な余韻移行
      if (sim.chainCascadeCount > prevCascadeCount) {
        prevCascadeCount = sim.chainCascadeCount;
        audio.playCascadeShimmer(sim.stateId === STATE_IDS.STAGE_CLEAR_CASCADE);
      }
      if (sim.stateId !== prevStateId) {
        if (sim.stateId === STATE_IDS.STAGE_CLEAR_CASCADE) {
          audio.playCascadeShimmer(true);
          clearAutoTimer = 0;
        } else if (sim.stateId === STATE_IDS.THERMAL_OVERLOAD_LOCK) {
          audio.playSafetyTrip();
        }
        prevStateId = sim.stateId;
      }

      // 段階クリア後は心地よい余韻（2.4秒）またはタップで次の布（小シーツ→大ベッドシーツ→カーテン）へ自然に移行
      if (sim.stateId === STATE_IDS.STAGE_CLEAR_CASCADE) {
        clearAutoTimer += dt;
        if (clearAutoTimer >= 2.45 && sim.stageIndex < 2) {
          advanceToNextStageSmooth();
        }
      }

      // 連続音更新
      var steamRateSum = 0;
      for (var i = 0; i < sim.count; i += 4) steamRateSum += sim.steamFlux[i];
      audio.updateContinuous(sim.isPressing, sim.ironSpeed, steamRateSum);

      updateClothGeometryFromSim();
      updateSteamParticles(dt, elapsedTotal);
      updateIronAndCamera(dt, elapsedTotal);

      renderer.render(scene, camera);
    }

    // 公開検証フック（自動テスト・完了条件検証用）
    window.__ironGameDebug = {
      sim: sim,
      materials: mats,
      verifyInteractiveStates: function () {
        return HeatClothSim.verifyInteractiveStateTransitions();
      }
    };

    requestAnimationFrame(animate);
  }

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    startGame();
  } else {
    window.addEventListener('load', startGame);
  }
})();

/*
================================================================================
【3D品質仕様 完了条件5：全マテリアルと使用マップ（map／bumpMap／roughnessMap等）の対応表】
--------------------------------------------------------------------------------
番号 | マテリアル名 (Material Name)   | 対象メッシュ                         | 使用マップ・シェーディング構成
-----+--------------------------------+--------------------------------------+--------------------------------------------------
 1   | Mat_OakWoodFloor               | 室内オーク無垢フローリング床(1024px) | map, bumpMap, roughnessMap (プロシージャル木目板)
 2   | Mat_CherryTimberFurniture      | アイロン台・ベッド枠・窓枠・ハンドル | map, bumpMap, roughnessMap (512px チェリー天然木)
 3   | Mat_LinenSmallSheet            | 第1段階：小さなシーツ＆畳み束1       | map, bumpMap, roughnessMap, vertexColors (512px麻)
 4   | Mat_LinenBedSheet              | 第2段階：大きなベッドシーツ＆畳み束2 | map, bumpMap, roughnessMap, vertexColors (512px麻)
 5   | Mat_LinenCurtain               | 第3段階：窓辺の大判カーテン＆畳み束3 | map, bumpMap, roughnessMap, vertexColors (512px麻)
 6   | Mat_FoldedLinenBundle          | ベッドマットレス・円筒ボルスター枕   | map, bumpMap, roughnessMap (512px 生成り織り布)
 7   | Mat_IronSoleplateSteel         | 面取りティアドロップ底面プレート     | map, bumpMap, roughnessMap (512px ヘアライン鋼)
 8   | Mat_IronBodySlateSteel         | アイロンドーム本体・編み込みコード   | map, bumpMap, roughnessMap (512px 濃紺塗装金属)
 9   | Mat_SatinBrassHardware         | ダイヤル・安全弁・カーテン棒・リング | map, bumpMap, roughnessMap (512px サテン真鍮)
10   | Mat_LimePlasterWall            | 室内上部の黄土砂漆喰壁               | map, bumpMap, roughnessMap (512px コテ塗り漆喰)
11   | Mat_StoneBrickWainscot         | 室内腰壁石積み・中庭外構石垣         | map, bumpMap, roughnessMap (512px 石積みレンガ)
12   | Mat_WaterCarafeGlass           | 旋削ガラス水差し本体・窓ガラス面     | map, bumpMap, roughnessMap, transparent (512px露硝子)
13   | Mat_CarafeWaterSurface         | 水差し内部水面・誘導波紋リング       | map, bumpMap, roughnessMap, transparent (512px水面)
14   | Mat_BotanicalFoliage           | 観葉植物葉(InstancedMesh)・庭樹木冠  | map, bumpMap, roughnessMap (512px 植物葉脈)
15   | Mat_TerracottaPot              | テラコッタ植木鉢・アイロン置き耐熱皿 | map, bumpMap, roughnessMap (512px 素焼き土器)
16   | Mat_OutdoorMeadowEarth         | 窓外の庭地面と遠景丘陵               | map, bumpMap, roughnessMap (512px 草地・土壌)
17   | Mat_SteamCloudVolume           | 3D湯気粒子球・空間上層の蓄積湯気天蓋 | map, roughnessMap, emissive, transparent (蒸気層)
18   | Mat_SkyGradientDome            | 屋外空グラデーション天球ドーム       | vertexColors (天頂群青〜地平琥珀グラデーション)
19   | Mat_SunbeamVolumetric          | 窓辺の陽光散乱シャフト・達成光輪     | map (roughnessMap流用透過ムラ), AdditiveBlending
20   | Mat_ThermalWarningRing         | 過熱ハロー・二重折れジワ隆起尾根表示 | map, roughnessMap, emissive (512px 真鍮熱警告)
21   | Mat_ContactShadowAO            | 全家具脚・鉢・水差し・アイロン接触影 | map (256px 放射状プロシージャルContact AOマップ)
================================================================================

【インタラクティブ実装の完了条件4：3つの異なる具体的入力値と排他的到達状態の対応関係】
（HeatClothSim.verifyInteractiveStateTransitions() にて実機計算アサーション検証済み）
--------------------------------------------------------------------------------
1. 範囲中央の心地よい外縁向きスイープ入力（目標成立状態）
   - 具体的入力値: onCloth=true, u: 0.50→1.00 / 0.52→0.00 (各行 v∈{0.08..0.92}), du=±0.028, dt=0.048s (滑走速度 speed ≈ 0.72 m/s)
   - 発火条件式  : overheatedCellCount === 0 && jammedCellCount === 0 && stageCrispRatio >= config.clearThreshold (0.91)
   - 到達状態ID  : STATE_STAGE_CLEAR_CASCADE
   - 発生する構造変化:
     (表示要素) 陽光達成ハローリング(clearHaloRing)出現、サイド棚に畳まれたリネン束メッシュ(foldedBundleMeshes)が新規積層、アイロンがレスト台へ自動帰還
     (物理・論理ステータス) ironStatus='STAGE_COMPLETE_REST', 全布格子が滑らかな高光沢張力面へ遷移
     (次に実行可能な操作) canDragCloth=false, canAdvanceStage=true（布または棚タップ／余韻経過で次段階の大きなベッドシーツ・カーテンへ移行）

2. 有効速度最小値（無移動連続押下）による局所熱過負荷入力（自動補正を行わない目標不成立状態①：過負荷破綻）
   - 具体的入力値: onCloth=true, u=0.50, v=0.50, du=0.0, dv=0.0, dt=0.05s × 65step (滑走速度 speed = 0.0 m/s の同一点連続押し付け)
   - 発火条件式  : speed < 0.04 && stationaryDwell >= 1.65 && nextTemp[k] >= 1.0 && moisture[k] < 0.08 → overheatedCellCount > 0
   - 到達状態ID  : STATE_THERMAL_OVERLOAD_LOCK
   - 発生する構造変化:
     (表示要素) アイロン上部の3D真鍮安全弁プランジャー(safetyValvePlunger)が物理的に上方突出し赤琥珀発光、布上に過熱ハローリング(scorchHaloMesh)と水差し波紋リング(carafeRippleRing)が出現
     (物理・論理ステータス) ironStatus='SAFETY_LOCKED'（時間経過による自動回復なし）
     (次に実行可能な操作) canDragCloth=false, canSteamTapCloth=false, canTapWaterCarafe=true（通常のアイロン滑走がロックされ、3Dガラス水差しのタップによる冷却ミスト解放のみ実行可能）

3. 高速逆方向押し込み入力による二重折れジワ制約違反（自動補正を行わない目標不成立状態②：折れ込み破綻）
   - 具体的入力値: onCloth=true, u: 0.96→0.56 (v=0.50), du=-0.04, dt=0.02s × 10step (滑走速度 speed = 2.48 m/s, 内向き一致度 inwardDot = +1.0)
   - 発火条件式  : speed > 1.85 && inwardDot > 0.55 && Math.abs(nextHeight[k]) >= config.wrinkleAmp * 1.32 → jammedCellCount > 0
   - 到達状態ID  : STATE_CREASE_JAM_BREAKDOWN
   - 発生する構造変化:
     (表示要素) 布面上に立体的な二重折れジワ隆起尾根メッシュ群(creaseRidgePool)が物理隆起し、水差し誘導波紋リングが脈動
     (物理・論理ステータス) ironStatus='CREASE_BLOCKED', jammed[k]=1（時間経過や乾式ドラッグでは平滑化されない非自動補正状態）
     (次に実行可能な操作) 折れジワ箇所への直接タップによる高圧スチーム噴射（moisture[k] >= 0.42 で折れジワ解放）または水差しタップによる全体ミストリセットが必要
================================================================================
*/
