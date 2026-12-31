/**
 * main.js
 * Three.js (r128) 真の3Dスマートボール／ハネモノ「ハネスマ」描画・空間・操作統合モジュール
 *
 * - PMREMGenerator による仮想工房IBL環境反射 + ACESFilmicToneMapping (exposure 0.98)
 * - スポット作業灯タイトシャドウ (2048×2048) + 窓からの冷色リム光 + 2段濃度接触AOによる深い明暗と接地感
 * - ExtrudeGeometry UV正規化 + 盤面実座標対応の起毛・摩耗羅紗テクスチャ（走行轍・衝突ハロー・掃引跡・額縁減光）
 * - 貫通穴（Shape.holes）＋深さ 1.10 の4層立体ポケット井戸 ＆ 立体ドレイン回収溝
 * - 役割別5系統ピン造形（誘導フィニアル / 黒ゴムOリングバンパー / 琥珀宝珠親ピン / 黒鋼＋赤銅ガード / 洋白象嵌可動ノブ）
 * - 2層構造の透け吹きガラス玉（クリア外殻＋コバルト＆乳白ツイスト渦リボンコア＋集光コースティクス影）
 * - 9枚ハギ古材スモークオーク作業机（幕板・引き出し・テーパー4本脚）＋ 夜の職人工房空間（床・腰壁・組子窓・窓外屋根シルエット・工具棚・ホーロー作業灯・机上工具群）
 * - 完全非言語（文字・数字・記号・看板ゼロ）、既存の物理機構・操作レスポンス・検証4ケース完全不変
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

    function noopRaycast() {}

    function detHash(idx, salt) {
      var h = Math.imul(idx + 11, 374761393) + Math.imul(salt + 7, 668265263);
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      return ((h ^ (h >>> 16)) >>> 0) * 2.3283064365386963e-10;
    }

    // =========================================================================
    // WebGLRenderer 初期化（ACESFilmicToneMapping, exposure 0.98）
    // =========================================================================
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
      renderer.toneMappingExposure = 0.98;
    }
    container.appendChild(renderer.domElement);

    // シーン・遠景フォグ・透視投影カメラ
    var scene = new THREE.Scene();
    scene.background = new THREE.Color(0x090c12);
    scene.fog = new THREE.FogExp2(0x0b0e15, 0.0105);

    var camera = new THREE.PerspectiveCamera(
      42,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.1,
      140
    );

    // =========================================================================
    // プロシージャルテクスチャ生成 ＆ 仮想工房IBL環境マップ（PMREMGenerator）
    // =========================================================================
    var initialStageTable = world.stageTables[world.currentStageIndex] || world.stageTables[0];
    var texSet = root.HanesumaTextures.buildAllProceduralTextures(THREE, renderer, initialStageTable, M);

    (function setupWorkshopIBL() {
      if (!THREE.PMREMGenerator) return;
      var pmremGenerator = new THREE.PMREMGenerator(renderer);
      if (pmremGenerator.compileCubemapShader) {
        pmremGenerator.compileCubemapShader();
      }
      var envScene = new THREE.Scene();
      var disposables = [];

      function addPanel(geo, mat, px, py, pz, lx, ly, lz) {
        var mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(px, py, pz);
        mesh.lookAt(lx, ly, lz);
        envScene.add(mesh);
        disposables.push(geo, mat);
      }

      // 背景暗室球 (#090c12)
      var domeGeo = new THREE.SphereGeometry(30, 24, 16);
      var domeMat = new THREE.MeshBasicMaterial({ color: 0x090c12, side: THREE.BackSide });
      envScene.add(new THREE.Mesh(domeGeo, domeMat));
      disposables.push(domeGeo, domeMat);

      // 頭上右手前の作業灯ソフトボックス面 (#fff0d4 高輝度暖白)
      var softColor = new THREE.Color(0xfff0d4).multiplyScalar(2.15);
      addPanel(
        new THREE.PlaneGeometry(7.5, 7.5),
        new THREE.MeshBasicMaterial({ color: softColor, side: THREE.DoubleSide }),
        5.0, 14.0, 5.5,
        0.0, 2.5, 0.5
      );

      // 奥左の3×3組子桟入り工房窓冷光パネル (#7aa7ff)
      var winColor = new THREE.Color(0x8cb5ff).multiplyScalar(1.35);
      addPanel(
        new THREE.PlaneGeometry(8.0, 7.0),
        new THREE.MeshBasicMaterial({ map: texSet.sky.envWindowMap, color: winColor, side: THREE.DoubleSide }),
        -7.5, 7.5, -14.0,
        0.0, 3.0, 0.0
      );

      // 左右の暖色木壁バウンス面 (#382214)
      addPanel(
        new THREE.PlaneGeometry(16.0, 10.0),
        new THREE.MeshBasicMaterial({ color: 0x382214, side: THREE.DoubleSide }),
        -14.0, 2.0, 0.0,
        0.0, 2.0, 0.0
      );
      addPanel(
        new THREE.PlaneGeometry(16.0, 10.0),
        new THREE.MeshBasicMaterial({ color: 0x382214, side: THREE.DoubleSide }),
        14.0, 2.0, 0.0,
        0.0, 2.0, 0.0
      );

      // 下方の暗色床吸収面 (#060505)
      addPanel(
        new THREE.PlaneGeometry(24.0, 24.0),
        new THREE.MeshBasicMaterial({ color: 0x060505, side: THREE.DoubleSide }),
        0.0, -10.0, 0.0,
        0.0, 0.0, 0.0
      );

      var envRT = pmremGenerator.fromScene(envScene, 0.025);
      scene.environment = envRT.texture;
      pmremGenerator.dispose();
      for (var di = 0; di < disposables.length; di++) {
        if (disposables[di] && disposables[di].dispose) disposables[di].dispose();
      }
    })();

    // =========================================================================
    // PBRマテリアル群（素材ごとの normalMap / roughnessMap / clearcoat / envMapIntensity 分離）
    // =========================================================================
    var matWorkbenchOak = new THREE.MeshStandardMaterial({
      map: texSet.oak.map,
      normalMap: texSet.oak.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: texSet.oak.roughnessMap,
      roughness: 0.78,
      metalness: 0.03,
      envMapIntensity: 0.32
    });

    var matWorkbenchApronOak = new THREE.MeshStandardMaterial({
      map: texSet.oak.map,
      normalMap: texSet.oak.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: texSet.oak.roughnessMap,
      color: new THREE.Color(0xd8cfc8),
      roughness: 0.80,
      metalness: 0.03,
      envMapIntensity: 0.28
    });

    var matWalnutWood = new THREE.MeshPhysicalMaterial({
      map: texSet.walnut.map,
      normalMap: texSet.walnut.normalMap,
      normalScale: new THREE.Vector2(0.38, 0.38),
      roughnessMap: texSet.walnut.roughnessMap,
      roughness: 0.36,
      metalness: 0.04,
      clearcoat: 0.48,
      clearcoatRoughness: 0.24,
      envMapIntensity: 0.72
    });

    var matPlayfieldFelt = new THREE.MeshStandardMaterial({
      map: texSet.felt.map,
      normalMap: texSet.felt.normalMap,
      normalScale: new THREE.Vector2(0.42, 0.42),
      roughnessMap: texSet.felt.roughnessMap,
      roughness: 0.93,
      metalness: 0.01,
      envMapIntensity: 0.14
    });

    var matCushionFelt = new THREE.MeshStandardMaterial({
      map: texSet.cushionFelt.map,
      normalMap: texSet.cushionFelt.normalMap,
      normalScale: new THREE.Vector2(0.34, 0.34),
      roughnessMap: texSet.cushionFelt.roughnessMap,
      roughness: 0.92,
      metalness: 0.01,
      envMapIntensity: 0.14
    });

    var matPolishedBrass = new THREE.MeshStandardMaterial({
      map: texSet.brass.map,
      normalMap: texSet.brass.normalMap,
      normalScale: new THREE.Vector2(0.28, 0.28),
      roughnessMap: texSet.brass.roughnessMap,
      metalnessMap: texSet.brass.metalnessMap,
      roughness: 0.22,
      metalness: 0.92,
      envMapIntensity: 1.35
    });

    var matPolishedBrassInst = matPolishedBrass.clone();

    var matAntiqueCopper = new THREE.MeshStandardMaterial({
      map: texSet.copper.map,
      normalMap: texSet.copper.normalMap,
      normalScale: new THREE.Vector2(0.34, 0.34),
      roughnessMap: texSet.copper.roughnessMap,
      metalnessMap: texSet.copper.metalnessMap,
      roughness: 0.28,
      metalness: 0.88,
      envMapIntensity: 1.20,
      emissive: new THREE.Color(0x9e2810),
      emissiveMap: texSet.copper.map,
      emissiveIntensity: 0.0 // 通常時は自己発光ゼロ（過負荷警報時のみパルス発光）
    });

    var matBluedSteel = new THREE.MeshStandardMaterial({
      map: texSet.steel.map,
      normalMap: texSet.steel.normalMap,
      normalScale: new THREE.Vector2(0.30, 0.30),
      roughnessMap: texSet.steel.roughnessMap,
      metalnessMap: texSet.steel.metalnessMap,
      roughness: 0.32,
      metalness: 0.88,
      envMapIntensity: 1.10
    });

    var matNickelSilver = new THREE.MeshStandardMaterial({
      map: texSet.nickel.map,
      normalMap: texSet.nickel.normalMap,
      normalScale: new THREE.Vector2(0.36, 0.36),
      roughnessMap: texSet.nickel.roughnessMap,
      metalnessMap: texSet.nickel.metalnessMap,
      roughness: 0.18,
      metalness: 0.94,
      envMapIntensity: 1.45
    });

    var matVulcanizedRubber = new THREE.MeshStandardMaterial({
      map: texSet.rubber.map,
      normalMap: texSet.rubber.normalMap,
      normalScale: new THREE.Vector2(0.36, 0.36),
      roughnessMap: texSet.rubber.roughnessMap,
      roughness: 0.88,
      metalness: 0.02,
      envMapIntensity: 0.15
    });

    // 2層吹きガラス玉マテリアル
    var matMarbleOuterGlass = new THREE.MeshPhysicalMaterial({
      color: 0xdff2ff,
      transparent: true,
      opacity: 0.32,
      roughness: 0.04,
      metalness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 1.65,
      depthWrite: false
    });

    var matMarbleOuterAmber = new THREE.MeshPhysicalMaterial({
      color: 0xfff0d4,
      transparent: true,
      opacity: 0.32,
      roughness: 0.04,
      metalness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 1.65,
      depthWrite: false
    });

    var matMarbleCoreCobalt = new THREE.MeshStandardMaterial({
      map: texSet.cobaltGlass.map,
      normalMap: texSet.cobaltGlass.normalMap,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughnessMap: texSet.cobaltGlass.roughnessMap,
      roughness: 0.18,
      metalness: 0.08,
      transparent: true,
      opacity: 0.84,
      envMapIntensity: 1.15
    });

    var matMarbleCoreAmber = new THREE.MeshStandardMaterial({
      map: texSet.amberGlass.map,
      normalMap: texSet.amberGlass.normalMap,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughnessMap: texSet.amberGlass.roughnessMap,
      roughness: 0.18,
      metalness: 0.08,
      transparent: true,
      opacity: 0.84,
      envMapIntensity: 1.15
    });

    var matMarbleRibbonWhite = new THREE.MeshStandardMaterial({
      color: 0xeef7ff,
      roughness: 0.14,
      metalness: 0.05,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      envMapIntensity: 0.95
    });

    var matMarbleRibbonCyan = new THREE.MeshStandardMaterial({
      color: 0x1976d2,
      roughness: 0.12,
      metalness: 0.08,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      envMapIntensity: 1.10
    });

    var matMarbleRibbonAmber = new THREE.MeshStandardMaterial({
      color: 0xe68a00,
      roughness: 0.12,
      metalness: 0.08,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      envMapIntensity: 1.10
    });

    // 2層カットガラス琥珀珠・張力プリズム外殻＆内部核
    var matCutAmberShell = new THREE.MeshPhysicalMaterial({
      color: 0xd97d18,
      roughness: 0.08,
      metalness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.46,
      flatShading: true,
      envMapIntensity: 1.65,
      depthWrite: false
    });

    var matCutRubyShell = new THREE.MeshPhysicalMaterial({
      color: 0xc8371d,
      roughness: 0.08,
      metalness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.50,
      flatShading: true,
      envMapIntensity: 1.65,
      depthWrite: false
    });

    var matAmberFilamentTemplate = new THREE.MeshStandardMaterial({
      map: texSet.amberGlass.map,
      color: 0xffb74d,
      roughness: 0.18,
      metalness: 0.06,
      emissive: new THREE.Color(0xffa726),
      emissiveIntensity: 0.03
    });

    var matCabinetCoverGlass = new THREE.MeshPhysicalMaterial({
      map: texSet.coverGlass.map,
      roughnessMap: texSet.coverGlass.roughnessMap,
      alphaMap: texSet.coverGlass.alphaMap,
      roughness: 0.05,
      metalness: 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 1.65,
      transparent: true,
      opacity: 0.24,
      depthWrite: false
    });

    var matPocketInnerWalnut = new THREE.MeshPhysicalMaterial({
      map: texSet.walnut.map,
      normalMap: texSet.walnut.normalMap,
      normalScale: new THREE.Vector2(0.38, 0.38),
      roughnessMap: texSet.walnut.roughnessMap,
      color: new THREE.Color(0x9a8478),
      roughness: 0.48,
      metalness: 0.03,
      clearcoat: 0.25,
      envMapIntensity: 0.35,
      side: THREE.BackSide
    });

    var matPocketDeepFunnel = new THREE.MeshStandardMaterial({
      map: texSet.pocketWellGrad,
      roughness: 0.78,
      metalness: 0.24,
      envMapIntensity: 0.12,
      side: THREE.DoubleSide
    });

    var matAbyssBlack = new THREE.MeshBasicMaterial({
      color: 0x020305
    });

    var matWorkshopFloor = new THREE.MeshStandardMaterial({
      map: texSet.floorWood.map,
      normalMap: texSet.floorWood.normalMap,
      normalScale: new THREE.Vector2(0.48, 0.48),
      roughnessMap: texSet.floorWood.roughnessMap,
      roughness: 0.82,
      metalness: 0.02,
      envMapIntensity: 0.18
    });

    var matWainscotWood = new THREE.MeshStandardMaterial({
      map: texSet.walnut.map,
      normalMap: texSet.walnut.normalMap,
      normalScale: new THREE.Vector2(0.32, 0.32),
      color: new THREE.Color(0x463932),
      roughness: 0.68,
      metalness: 0.03,
      envMapIntensity: 0.22
    });

    var matSlatePlaster = new THREE.MeshStandardMaterial({
      map: texSet.slatePlaster.map,
      normalMap: texSet.slatePlaster.normalMap,
      normalScale: new THREE.Vector2(0.40, 0.40),
      roughnessMap: texSet.slatePlaster.roughnessMap,
      roughness: 0.88,
      metalness: 0.02,
      envMapIntensity: 0.14
    });

    var matSaddleLeather = new THREE.MeshStandardMaterial({
      map: texSet.leather.map,
      normalMap: texSet.leather.normalMap,
      normalScale: new THREE.Vector2(0.42, 0.42),
      roughnessMap: texSet.leather.roughnessMap,
      roughness: 0.64,
      metalness: 0.03,
      envMapIntensity: 0.24
    });

    var matEnamelShadeOuter = new THREE.MeshPhysicalMaterial({
      color: 0x0b3b28,
      roughness: 0.14,
      metalness: 0.06,
      clearcoat: 0.90,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.25
    });

    var matEnamelShadeInner = new THREE.MeshStandardMaterial({
      color: 0xffe4b8,
      emissive: new THREE.Color(0xffca7a),
      emissiveIntensity: 0.65,
      roughness: 0.28,
      metalness: 0.18,
      side: THREE.BackSide
    });

    var matLampBulb = new THREE.MeshStandardMaterial({
      color: 0xfff3db,
      emissive: new THREE.Color(0xffd28a),
      emissiveIntensity: 2.2,
      roughness: 0.15
    });

    var matWindowGlass = new THREE.MeshPhysicalMaterial({
      color: 0xbfd8ff,
      transparent: true,
      opacity: 0.14,
      roughness: 0.06,
      metalness: 0.05,
      clearcoat: 1.0,
      envMapIntensity: 1.15,
      depthWrite: false
    });

    var matContactShadowAO = new THREE.MeshBasicMaterial({
      map: texSet.contactAO.map,
      alphaMap: texSet.contactAO.alphaMap,
      transparent: true,
      opacity: 0.88,
      depthWrite: false
    });

    var matContactShadowAOInst = matContactShadowAO.clone();

    var matMarbleShadowAO = new THREE.MeshBasicMaterial({
      map: texSet.contactAO.marbleMap,
      alphaMap: texSet.contactAO.marbleAlphaMap,
      transparent: true,
      opacity: 0.90,
      depthWrite: false
    });

    var matSkyDome = new THREE.MeshBasicMaterial({
      map: texSet.sky.map,
      side: THREE.BackSide,
      fog: false
    });

    // 空グラデーションドーム
    var skyDome = new THREE.Mesh(new THREE.SphereGeometry(76, 32, 24), matSkyDome);
    skyDome.raycast = noopRaycast;
    scene.add(skyDome);

    // =========================================================================
    // 照明設計（明暗ダイナミックレンジ・タイトスポットシャドウ 2048×2048・冷色リム光）
    // =========================================================================
    var hemiLight = new THREE.HemisphereLight(0x4e6285, 0x170f09, 0.16);
    scene.add(hemiLight);

    var keySpotLight = new THREE.SpotLight(0xffe0b2, 2.35);
    keySpotLight.position.set(4.6, 13.8, 5.4);
    keySpotLight.target.position.set(0.1, 2.6, 0.4);
    keySpotLight.angle = 0.72;
    keySpotLight.penumbra = 0.62;
    keySpotLight.decay = 1.25;
    keySpotLight.distance = 38;
    keySpotLight.castShadow = true;
    keySpotLight.shadow.mapSize.width = 2048;
    keySpotLight.shadow.mapSize.height = 2048;
    keySpotLight.shadow.camera.near = 4.0;
    keySpotLight.shadow.camera.far = 28.0;
    if ('focus' in keySpotLight.shadow) {
      keySpotLight.shadow.focus = 0.88;
    }
    keySpotLight.shadow.bias = -0.00022;
    if ('normalBias' in keySpotLight.shadow) {
      keySpotLight.shadow.normalBias = 0.016;
    }
    scene.add(keySpotLight);
    scene.add(keySpotLight.target);

    // 奥左の組子窓から差し込む宵空の冷色リムライト
    var rimLight = new THREE.DirectionalLight(0x6b98ee, 0.52);
    rimLight.position.set(-7.5, 8.8, -12.5);
    scene.add(rimLight);

    // 窓際の微かな宵空バウンス光（奥壁の組子桟・窓台・棚の立体輪郭を浮かび上がらせる控えめな補助光）
    var windowFillLight = new THREE.PointLight(0x5c88e0, 0.30, 22, 1.6);
    windowFillLight.position.set(-5.4, 5.2, -11.4);
    scene.add(windowFillLight);

    // 上部アーチ蓄光珠のポイントライト（未点灯時は控えめ、連鎖点灯時に琥珀色へ増幅）
    var archGlowLight = new THREE.PointLight(0xff9424, 0.22, 10.5);
    archGlowLight.position.set(0.55, 7.35, -3.25);
    scene.add(archGlowLight);

    // =========================================================================
    // UV正規化ユーティリティ（ExtrudeGeometry の1単位タイル反復バグを完全解消）
    // =========================================================================
    var FELT_MIN_X = M.leftX - 0.15;                      // -5.35
    var FELT_SPAN_X = (M.outerRightX + 0.15) - FELT_MIN_X; // 11.05
    var FELT_MIN_Y = M.bottomY - 0.45;                    // -8.05
    var FELT_SPAN_Y = (M.archCenterY + M.archRadius + 0.15) - FELT_MIN_Y; // 15.975

    function normalizePlayfieldUVs(geo) {
      var pos = geo.attributes.position;
      var uv = geo.attributes.uv;
      if (!pos || !uv) return;
      for (var i = 0; i < pos.count; i++) {
        uv.setXY(
          i,
          (pos.getX(i) - FELT_MIN_X) / FELT_SPAN_X,
          (pos.getY(i) - FELT_MIN_Y) / FELT_SPAN_Y
        );
      }
      uv.needsUpdate = true;
    }

    function normalizeTriplanarUVs(geo, scale) {
      geo.computeVertexNormals();
      var pos = geo.attributes.position;
      var norm = geo.attributes.normal;
      var uv = geo.attributes.uv;
      if (!pos || !uv) return;
      for (var i = 0; i < pos.count; i++) {
        var x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        var nx = norm ? Math.abs(norm.getX(i)) : 0;
        var ny = norm ? Math.abs(norm.getY(i)) : 0;
        var nz = norm ? Math.abs(norm.getZ(i)) : 1;
        if (nz >= nx && nz >= ny) {
          uv.setXY(i, x * scale, y * scale);
        } else if (nx >= ny) {
          uv.setXY(i, z * scale, y * scale);
        } else {
          uv.setXY(i, x * scale, z * scale);
        }
      }
      uv.needsUpdate = true;
    }

    function normalizeDeskTopUVs(geo, minX, spanX, minZ, spanZ) {
      geo.computeVertexNormals();
      var pos = geo.attributes.position;
      var norm = geo.attributes.normal;
      var uv = geo.attributes.uv;
      if (!pos || !uv) return;
      for (var i = 0; i < pos.count; i++) {
        var x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        var ny = norm ? Math.abs(norm.getY(i)) : 1;
        if (ny > 0.45) {
          uv.setXY(i, (x - minX) / spanX, (z - minZ) / spanZ);
        } else {
          uv.setXY(i, (x - minX) / spanX, (z - minZ) / spanZ + y * 0.14);
        }
      }
      uv.needsUpdate = true;
    }

    // =========================================================================
    // 共通形状ジェネレータ（角丸矩形・旋盤回転体・2層ガラス玉・5系統ピン・ポケット井戸）
    // =========================================================================
    function makeRoundedRectShape(x0, y0, x1, y1, r) {
      var s = new THREE.Shape();
      var cr = Math.min(r, (x1 - x0) * 0.48, (y1 - y0) * 0.48);
      s.moveTo(x0 + cr, y0);
      s.lineTo(x1 - cr, y0);
      s.quadraticCurveTo(x1, y0, x1, y0 + cr);
      s.lineTo(x1, y1 - cr);
      s.quadraticCurveTo(x1, y1, x1 - cr, y1);
      s.lineTo(x0 + cr, y1);
      s.quadraticCurveTo(x0, y1, x0, y1 - cr);
      s.lineTo(x0, y0 + cr);
      s.quadraticCurveTo(x0, y0, x0 + cr, y0);
      return s;
    }

    function makeRoundedRectHolePath(x0, y0, x1, y1, r) {
      // 外周がCCWのShapeに対し、HoleはCW（時計回り）で記述
      var p = new THREE.Path();
      var cr = Math.min(r, (x1 - x0) * 0.48, (y1 - y0) * 0.48);
      p.moveTo(x0 + cr, y0);
      p.quadraticCurveTo(x0, y0, x0, y0 + cr);
      p.lineTo(x0, y1 - cr);
      p.quadraticCurveTo(x0, y1, x0 + cr, y1);
      p.lineTo(x1 - cr, y1);
      p.quadraticCurveTo(x1, y1, x1, y1 - cr);
      p.lineTo(x1, y0 + cr);
      p.quadraticCurveTo(x1, y0, x1 - cr, y0);
      p.lineTo(x0 + cr, y0);
      return p;
    }

    function makeBeveledBoxGeo(w, h, d, bevel) {
      var b = bevel || 0.03;
      var iw = Math.max(0.02, w - b * 2);
      var ih = Math.max(0.02, h - b * 2);
      var id = Math.max(0.01, d - b * 2);
      var sh = makeRoundedRectShape(-iw * 0.5, -ih * 0.5, iw * 0.5, ih * 0.5, b * 0.8);
      var geo = new THREE.ExtrudeGeometry(sh, {
        depth: id,
        bevelEnabled: true,
        bevelThickness: b,
        bevelSize: b,
        bevelSegments: 3,
        curveSegments: 8
      });
      geo.translate(0, 0, -id * 0.5);
      return geo;
    }

    // 2層吹きガラス玉内部のねじりリボン曲面ジオメトリ（半径 maxR = 0.23）
    function buildMarbleSwirlRibbonGeometry(maxR, twistTurns, phaseOffset) {
      var segU = 22;
      var segV = 8;
      var positions = [];
      var indices = [];
      for (var iu = 0; iu <= segU; iu++) {
        var u = (iu / segU) * 2 - 1; // -1..+1 (極軸)
        var y = u * maxR * 0.94;
        var sliceR = Math.sqrt(Math.max(0, 1 - u * u)) * maxR * 0.94;
        var theta = u * Math.PI * twistTurns + phaseOffset;
        var ca = Math.cos(theta), sa = Math.sin(theta);

        for (var iv = 0; iv <= segV; iv++) {
          var v = (iv / segV) * 2 - 1; // -1..+1 (リボン幅)
          var rx = v * sliceR;
          var rz = Math.sin(v * 1.4) * sliceR * 0.24;
          var wx = rx * ca - rz * sa;
          var wz = rx * sa + rz * ca;
          positions.push(wx, y, wz);
        }
      }
      var stride = segV + 1;
      for (var a = 0; a < segU; a++) {
        for (var b = 0; b < segV; b++) {
          var i0 = a * stride + b;
          var i1 = i0 + 1;
          var i2 = i0 + stride;
          var i3 = i2 + 1;
          indices.push(i0, i2, i1, i1, i2, i3);
        }
      }
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      return geo;
    }

    // ① 上段誘導ピン ('guide', 全高 0.76: 黒染め鋼フランジ座金 + 細くびれ旋盤真鍮シャフト＆どんぐり頂華)
    var geoGuideWasher = (function () {
      var pts = [
        new THREE.Vector2(0.001, 0.0),
        new THREE.Vector2(0.20, 0.0),
        new THREE.Vector2(0.20, 0.022),
        new THREE.Vector2(0.165, 0.038),
        new THREE.Vector2(0.001, 0.038)
      ];
      var g = new THREE.LatheGeometry(pts, 28);
      g.rotateX(Math.PI * 0.5);
      return g;
    })();

    var geoGuideShaft = (function () {
      var pts = [
        new THREE.Vector2(0.001, 0.03),
        new THREE.Vector2(0.145, 0.03),
        new THREE.Vector2(0.135, 0.09),
        new THREE.Vector2(0.082, 0.19),
        new THREE.Vector2(0.075, 0.36),
        new THREE.Vector2(0.118, 0.50),
        new THREE.Vector2(0.155, 0.58),
        new THREE.Vector2(0.142, 0.63),
        new THREE.Vector2(0.152, 0.66),
        new THREE.Vector2(0.110, 0.72),
        new THREE.Vector2(0.038, 0.752),
        new THREE.Vector2(0.001, 0.76)
      ];
      var g = new THREE.LatheGeometry(pts, 32);
      g.rotateX(Math.PI * 0.5);
      return g;
    })();

    // ② 中段ラバーバンパーピン ('bumper', 全高 0.62: 真鍮柱 + z=0.22 加硫黒ゴムOリング + 赤銅マイナス溝キャップ)
    var geoBumperCore = (function () {
      var pts = [
        new THREE.Vector2(0.001, 0.0),
        new THREE.Vector2(0.20, 0.0),
        new THREE.Vector2(0.20, 0.055),
        new THREE.Vector2(0.148, 0.11),
        new THREE.Vector2(0.124, 0.17),
        new THREE.Vector2(0.120, 0.27),
        new THREE.Vector2(0.152, 0.34),
        new THREE.Vector2(0.136, 0.48),
        new THREE.Vector2(0.158, 0.545),
        new THREE.Vector2(0.001, 0.55)
      ];
      var g = new THREE.LatheGeometry(pts, 32);
      g.rotateX(Math.PI * 0.5);
      return g;
    })();

    var geoBumperRubberRing = new THREE.TorusGeometry(0.132, 0.052, 16, 32);

    var geoBumperCopperCap = (function () {
      var pts = [
        new THREE.Vector2(0.001, 0.54),
        new THREE.Vector2(0.164, 0.54),
        new THREE.Vector2(0.168, 0.575),
        new THREE.Vector2(0.130, 0.608),
        new THREE.Vector2(0.055, 0.62),
        new THREE.Vector2(0.001, 0.62)
      ];
      var g = new THREE.LatheGeometry(pts, 28);
      g.rotateX(Math.PI * 0.5);
      return g;
    })();

    var geoScrewSlotBar = new THREE.BoxGeometry(0.21, 0.026, 0.024);

    // ③ 中央親ピン・キングピン ('king', 全高 0.88: 二段鍔真鍮塔 + 赤銅カラー帯 + 琥珀クリスタル宝珠カボション)
    var geoKingTower = (function () {
      var pts = [
        new THREE.Vector2(0.001, 0.0),
        new THREE.Vector2(0.25, 0.0),
        new THREE.Vector2(0.25, 0.055),
        new THREE.Vector2(0.185, 0.10),
        new THREE.Vector2(0.215, 0.145),
        new THREE.Vector2(0.150, 0.21),
        new THREE.Vector2(0.200, 0.34),
        new THREE.Vector2(0.158, 0.44),
        new THREE.Vector2(0.145, 0.56),
        new THREE.Vector2(0.188, 0.67),
        new THREE.Vector2(0.172, 0.755),
        new THREE.Vector2(0.118, 0.745),
        new THREE.Vector2(0.001, 0.73)
      ];
      var g = new THREE.LatheGeometry(pts, 36);
      g.rotateX(Math.PI * 0.5);
      return g;
    })();

    var geoKingCopperCollar = new THREE.TorusGeometry(0.165, 0.028, 12, 32);
    var geoKingCabochonOuter = new THREE.SphereGeometry(0.115, 24, 18);
    var geoKingCabochonCore = new THREE.SphereGeometry(0.068, 16, 12);

    // ④ 下段ガードポスト ('guard', 全高 0.46: 黒染め鍛造鋼テーパー＋六角段差台座 + 赤銅ドーム鋲頭)
    var geoGuardSteelBase = (function () {
      var pts = [
        new THREE.Vector2(0.001, 0.0),
        new THREE.Vector2(0.21, 0.0),
        new THREE.Vector2(0.21, 0.045),
        new THREE.Vector2(0.182, 0.09),
        new THREE.Vector2(0.160, 0.28),
        new THREE.Vector2(0.001, 0.28)
      ];
      var g = new THREE.LatheGeometry(pts, 28);
      g.rotateX(Math.PI * 0.5);
      return g;
    })();

    var geoGuardHexCollar = (function () {
      var g = new THREE.CylinderGeometry(0.188, 0.196, 0.08, 6);
      g.rotateX(Math.PI * 0.5);
      return g;
    })();

    var geoGuardCopperDome = (function () {
      var pts = [
        new THREE.Vector2(0.001, 0.275),
        new THREE.Vector2(0.176, 0.275),
        new THREE.Vector2(0.178, 0.335),
        new THREE.Vector2(0.148, 0.405),
        new THREE.Vector2(0.088, 0.448),
        new THREE.Vector2(0.001, 0.46)
      ];
      var g = new THREE.LatheGeometry(pts, 28);
      g.rotateX(Math.PI * 0.5);
      return g;
    })();

    // ⑤ 可動ギミック用24刻み溝（フルーティング）真鍮台座（半径 0.42, 厚 0.13）＋ 洋白大径くびれノブ（全高 0.94）＋ ウォールナット丸木象嵌
    var geoFlutedPedestal = (function () {
      var flutes = 24;
      var steps = flutes * 4;
      var sh = new THREE.Shape();
      for (var i = 0; i <= steps; i++) {
        var a = (i / steps) * Math.PI * 2;
        var r = 0.402 + 0.016 * Math.cos(a * flutes);
        var px = Math.cos(a) * r;
        var py = Math.sin(a) * r;
        if (i === 0) sh.moveTo(px, py);
        else sh.lineTo(px, py);
      }
      sh.closePath();
      var g = new THREE.ExtrudeGeometry(sh, {
        depth: 0.095,
        bevelEnabled: true,
        bevelThickness: 0.018,
        bevelSize: 0.014,
        bevelSegments: 2,
        curveSegments: steps
      });
      g.translate(0, 0, 0.018);
      return g;
    })();

    var geoMovableNickelKnob = (function () {
      var pts = [
        new THREE.Vector2(0.001, 0.12),
        new THREE.Vector2(0.195, 0.12),
        new THREE.Vector2(0.185, 0.19),
        new THREE.Vector2(0.118, 0.30),
        new THREE.Vector2(0.112, 0.47),
        new THREE.Vector2(0.175, 0.62),
        new THREE.Vector2(0.230, 0.76),
        new THREE.Vector2(0.228, 0.87),
        new THREE.Vector2(0.175, 0.925),
        new THREE.Vector2(0.142, 0.925),
        new THREE.Vector2(0.140, 0.90),
        new THREE.Vector2(0.001, 0.90)
      ];
      var g = new THREE.LatheGeometry(pts, 36);
      g.rotateX(Math.PI * 0.5);
      return g;
    })();

    var geoWalnutInlayDisc = (function () {
      var pts = [
        new THREE.Vector2(0.001, 0.90),
        new THREE.Vector2(0.140, 0.90),
        new THREE.Vector2(0.140, 0.928),
        new THREE.Vector2(0.105, 0.942),
        new THREE.Vector2(0.001, 0.944)
      ];
      var g = new THREE.LatheGeometry(pts, 28);
      g.rotateX(Math.PI * 0.5);
      return g;
    })();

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

    // ポケット井戸：第1層 面取り真鍮ファンネルリム (z = -0.02 〜 +0.22, CCW外向き法線)
    function buildPocketFunnelRimGeometry(radius) {
      var r = radius;
      var pts = [
        new THREE.Vector2(r * 0.875, -0.03),
        new THREE.Vector2(r * 1.16, -0.005),
        new THREE.Vector2(r * 1.15, 0.06),
        new THREE.Vector2(r * 1.09, 0.185),
        new THREE.Vector2(r * 1.00, 0.22),
        new THREE.Vector2(r * 0.92, 0.165),
        new THREE.Vector2(r * 0.88, 0.05),
        new THREE.Vector2(r * 0.875, -0.03)
      ];
      var g = new THREE.LatheGeometry(pts, 44);
      g.rotateX(Math.PI * 0.5);
      return g;
    }

    // 中央ポケット専用：赤銅装飾外輪 (r * 1.14 〜 r * 1.28, CCW外向き法線)
    function buildPocketCopperCollarGeometry(radius) {
      var r = radius;
      var pts = [
        new THREE.Vector2(r * 1.13, 0.0),
        new THREE.Vector2(r * 1.28, 0.0),
        new THREE.Vector2(r * 1.27, 0.035),
        new THREE.Vector2(r * 1.22, 0.088),
        new THREE.Vector2(r * 1.14, 0.088),
        new THREE.Vector2(r * 1.13, 0.0)
      ];
      var g = new THREE.LatheGeometry(pts, 44);
      g.rotateX(Math.PI * 0.5);
      return g;
    }

    // ポケット井戸：第3層 深部シュート漏斗筒 (z = -0.43 〜 -0.88, r*0.85 → r*0.52)
    function buildPocketDeepSleeveGeometry(radius) {
      var r = radius;
      var pts = [
        new THREE.Vector2(r * 0.855, -0.42),
        new THREE.Vector2(r * 0.80, -0.56),
        new THREE.Vector2(r * 0.68, -0.72),
        new THREE.Vector2(r * 0.52, -0.87),
        new THREE.Vector2(0.001, -0.88)
      ];
      var g = new THREE.LatheGeometry(pts, 36);
      g.rotateX(Math.PI * 0.5);
      return g;
    }

    // ポケット井戸：第4層 赤銅アイリスシャッター蓋（同心段差＋中心鋼リベット＋6本放射リブ）
    function createIrisShutterAssembly(radius) {
      var g = new THREE.Group();
      var r = radius * 0.855;
      var pts = [
        new THREE.Vector2(0.001, 0.0),
        new THREE.Vector2(r, 0.0),
        new THREE.Vector2(r * 0.98, 0.045),
        new THREE.Vector2(r * 0.80, 0.052),
        new THREE.Vector2(r * 0.76, 0.032),
        new THREE.Vector2(r * 0.38, 0.032),
        new THREE.Vector2(r * 0.34, 0.055),
        new THREE.Vector2(0.001, 0.055)
      ];
      var plateGeo = new THREE.LatheGeometry(pts, 36);
      plateGeo.rotateX(Math.PI * 0.5);
      var plate = new THREE.Mesh(plateGeo, matAntiqueCopper);
      plate.castShadow = true;
      plate.receiveShadow = true;
      g.add(plate);

      var ribGeo = makeBeveledBoxGeo(r * 0.74, 0.045, 0.036, 0.008);
      for (var k = 0; k < 6; k++) {
        var ang = (k / 6) * Math.PI * 2 + 0.25;
        var rib = new THREE.Mesh(ribGeo, matAntiqueCopper);
        rib.position.set(Math.cos(ang) * r * 0.46, Math.sin(ang) * r * 0.46, 0.048);
        rib.rotation.z = ang + 0.22;
        g.add(rib);
      }

      var centerRivet = new THREE.Mesh(new THREE.SphereGeometry(r * 0.16, 16, 12), matBluedSteel);
      centerRivet.scale.set(1, 1, 0.55);
      centerRivet.position.z = 0.058;
      g.add(centerRivet);

      g.position.z = 0.08;
      return g;
    }

    function buildTeardropShape(length, rootR, tipR) {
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
      return shape;
    }

    function buildTeardropFlipperGeometry(length, rootR, tipR, depthVal, bevelVal) {
      var shape = buildTeardropShape(length, rootR, tipR);
      var b = bevelVal !== undefined ? bevelVal : 0.04;
      var geo = new THREE.ExtrudeGeometry(shape, {
        depth: depthVal !== undefined ? depthVal : 0.22,
        bevelEnabled: true,
        bevelThickness: b,
        bevelSize: b * 0.9,
        bevelSegments: 4,
        curveSegments: 20
      });
      geo.rotateZ(-Math.PI * 0.5);
      normalizeTriplanarUVs(geo, 0.35);
      return geo;
    }

    // 固定ハネ外周の真鍮バンパーリム帯ジオメトリ
    function buildTeardropRimBandGeometry(length, rootR, tipR) {
      var outer = buildTeardropShape(length, rootR + 0.022, tipR + 0.022);
      var innerPts = buildTeardropShape(length, Math.max(0.03, rootR - 0.025), Math.max(0.02, tipR - 0.025)).getPoints(40);
      var hole = new THREE.Path();
      for (var i = innerPts.length - 1; i >= 0; i--) {
        if (i === innerPts.length - 1) hole.moveTo(innerPts[i].x, innerPts[i].y);
        else hole.lineTo(innerPts[i].x, innerPts[i].y);
      }
      hole.closePath();
      outer.holes.push(hole);
      var geo = new THREE.ExtrudeGeometry(outer, {
        depth: 0.14,
        bevelEnabled: true,
        bevelThickness: 0.015,
        bevelSize: 0.012,
        bevelSegments: 2
      });
      geo.rotateZ(-Math.PI * 0.5);
      geo.translate(0, 0, 0.04);
      return geo;
    }

    function buildRotorPaddleGeometry(bladeLen) {
      var shape = new THREE.Shape();
      shape.moveTo(0.14, -0.07);
      shape.quadraticCurveTo(bladeLen * 0.55, -0.13, bladeLen, -0.065);
      shape.quadraticCurveTo(bladeLen + 0.06, 0.0, bladeLen, 0.065);
      shape.quadraticCurveTo(bladeLen * 0.55, 0.13, 0.14, 0.07);
      shape.closePath();

      var geo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.24,
        bevelEnabled: true,
        bevelThickness: 0.035,
        bevelSize: 0.03,
        bevelSegments: 3,
        curveSegments: 16
      });
      normalizeTriplanarUVs(geo, 0.35);
      return geo;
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
      return new THREE.LatheGeometry(pts, 44);
    }

    function buildBobbinGeometry() {
      var pts = [
        new THREE.Vector2(0.001, 0.0),
        new THREE.Vector2(0.30, 0.0),
        new THREE.Vector2(0.32, 0.07),
        new THREE.Vector2(0.16, 0.13),
        new THREE.Vector2(0.16, 0.43),
        new THREE.Vector2(0.32, 0.49),
        new THREE.Vector2(0.30, 0.56),
        new THREE.Vector2(0.001, 0.56)
      ];
      return new THREE.LatheGeometry(pts, 26);
    }

    var sharedGeo = {
      marbleOuter: new THREE.SphereGeometry(M.ballRadius, 48, 36),
      marbleCore: new THREE.SphereGeometry(0.185, 32, 24),
      marbleRibbonA: buildMarbleSwirlRibbonGeometry(0.232, 1.35, 0.0),
      marbleRibbonB: buildMarbleSwirlRibbonGeometry(0.228, -1.15, Math.PI * 0.5),
      pedestalFelt: new THREE.CylinderGeometry(0.25, 0.25, 0.032, 28),
      rotorHub: buildTurnedPinGeometry(0.25, 0.23, 0.56),
      stud: buildTurnedPinGeometry(0.072, 0.088, 0.155),
      aoDisc: new THREE.PlaneGeometry(1, 1),
      orbCutShell: new THREE.IcosahedronGeometry(0.20, 1),
      orbFilament: new THREE.SphereGeometry(0.11, 18, 14),
      bobbin: buildBobbinGeometry()
    };
    sharedGeo.pedestalFelt.rotateX(Math.PI * 0.5);
    sharedGeo.rotorHub.rotateX(Math.PI * 0.5);
    sharedGeo.stud.rotateX(Math.PI * 0.5);

    // 2層構造の透け吹きガラス玉アセンブリ生成関数（'cobalt' | 'amber'）
    function createGlassMarbleAssembly(variant) {
      var isAmber = variant === 'amber';
      var g = new THREE.Group();

      var coreMesh = new THREE.Mesh(sharedGeo.marbleCore, isAmber ? matMarbleCoreAmber : matMarbleCoreCobalt);
      coreMesh.castShadow = true;
      coreMesh.renderOrder = 0;
      g.add(coreMesh);

      var rib1 = new THREE.Mesh(sharedGeo.marbleRibbonA, matMarbleRibbonWhite);
      rib1.renderOrder = 1;
      g.add(rib1);

      var rib2 = new THREE.Mesh(sharedGeo.marbleRibbonB, isAmber ? matMarbleRibbonAmber : matMarbleRibbonCyan);
      rib2.renderOrder = 1;
      g.add(rib2);

      var shellMesh = new THREE.Mesh(sharedGeo.marbleOuter, isAmber ? matMarbleOuterAmber : matMarbleOuterGlass);
      shellMesh.renderOrder = 2;
      g.add(shellMesh);

      return g;
    }

    // 2層カットガラス琥珀蓄光珠アセンブリ
    function createCutAmberOrbAssembly(scaleVal, isRuby) {
      var g = new THREE.Group();
      var coreMat = matAmberFilamentTemplate.clone();
      if (isRuby) {
        coreMat.color.setHex(0xff6e40);
        coreMat.emissive.setHex(0xff3d00);
      }
      var core = new THREE.Mesh(sharedGeo.orbFilament, coreMat);
      g.add(core);

      var shell = new THREE.Mesh(sharedGeo.orbCutShell, isRuby ? matCutRubyShell : matCutAmberShell);
      shell.castShadow = true;
      g.add(shell);

      if (scaleVal && scaleVal !== 1) g.scale.setScalar(scaleVal);
      return { group: g, coreMat: coreMat };
    }

    // =========================================================================
    // 空間構築（1. 工房建築：床・腰壁・組子窓・窓外屋根シルエット・工具棚）
    // =========================================================================
    var workshopGroup = new THREE.Group();
    scene.add(workshopGroup);

    // (A) 工房床面 (y = -6.5, 46 × 38)
    var floorGeo = new THREE.PlaneGeometry(46, 38);
    floorGeo.rotateX(-Math.PI * 0.5);
    var floorMesh = new THREE.Mesh(floorGeo, matWorkshopFloor);
    floorMesh.position.set(0, -6.5, -2.0);
    floorMesh.receiveShadow = true;
    workshopGroup.add(floorMesh);

    // 作業机真下の大型ソフト床落ち影
    var underDeskShadow = new THREE.Mesh(sharedGeo.aoDisc, matContactShadowAO);
    underDeskShadow.rotation.x = -Math.PI * 0.5;
    underDeskShadow.position.set(-0.8, -6.485, 2.6);
    underDeskShadow.scale.set(23.2, 18.0, 1);
    workshopGroup.add(underDeskShadow);

    // (B) 工房奥壁 (z = -13.5, 幅 48, y ∈ [-6.5, +15.5])
    // 下部：縦溝羽目板ウェインスコット腰壁 (y ∈ [-6.5, +0.8])
    var wainscotBack = new THREE.Mesh(new THREE.BoxGeometry(48, 7.3, 0.42), matWainscotWood);
    wainscotBack.position.set(0, -2.85, -13.55);
    wainscotBack.receiveShadow = true;
    workshopGroup.add(wainscotBack);

    // 羽目板の縦目地リブ（InstancedMesh で軽量配置）
    var slatGeo = new THREE.BoxGeometry(0.10, 6.9, 0.08);
    var slatCount = 38;
    var wainscotSlats = new THREE.InstancedMesh(slatGeo, matWainscotWood.clone(), slatCount);
    var envDummy = new THREE.Object3D();
    for (var wsi = 0; wsi < slatCount; wsi++) {
      envDummy.position.set(-22.2 + wsi * 1.2, -2.85, -13.32);
      envDummy.rotation.set(0, 0, 0);
      envDummy.scale.set(1, 1, 1);
      envDummy.updateMatrix();
      wainscotSlats.setMatrixAt(wsi, envDummy.matrix);
    }
    wainscotSlats.instanceMatrix.needsUpdate = true;
    workshopGroup.add(wainscotSlats);

    // 腰壁上端の段付き笠木モールディング (y = +0.82, 突出 0.28) ＆ 床際巾木
    var chairRail = new THREE.Mesh(makeBeveledBoxGeo(48, 0.26, 0.56, 0.04), matWainscotWood);
    chairRail.position.set(0, 0.82, -13.36);
    chairRail.castShadow = true;
    chairRail.receiveShadow = true;
    workshopGroup.add(chairRail);

    var baseboard = new THREE.Mesh(new THREE.BoxGeometry(48, 0.46, 0.50), matWainscotWood);
    baseboard.position.set(0, -6.27, -13.38);
    workshopGroup.add(baseboard);

    // 上部：スレート漆喰壁 (y ∈ [+0.8, +15.5]) — 左寄り窓開口 x ∈ [-9.4, -1.4], y ∈ [+1.3, +8.9] を Shape.holes で貫通くり抜き
    var upperWallShape = new THREE.Shape();
    upperWallShape.moveTo(-24.0, 0.8);
    upperWallShape.lineTo(24.0, 0.8);
    upperWallShape.lineTo(24.0, 15.5);
    upperWallShape.lineTo(-24.0, 15.5);
    upperWallShape.closePath();

    var winHole = new THREE.Path();
    winHole.moveTo(-9.4, 1.3);
    winHole.lineTo(-9.4, 8.9);
    winHole.lineTo(-1.4, 8.9);
    winHole.lineTo(-1.4, 1.3);
    winHole.closePath();
    upperWallShape.holes.push(winHole);

    var upperWallGeo = new THREE.ExtrudeGeometry(upperWallShape, { depth: 0.44, bevelEnabled: false });
    normalizeTriplanarUVs(upperWallGeo, 0.055);
    var upperWallMesh = new THREE.Mesh(upperWallGeo, matSlatePlaster);
    upperWallMesh.position.set(0, 0, -13.76);
    upperWallMesh.receiveShadow = true;
    workshopGroup.add(upperWallMesh);

    // 左右側面壁（オービット時に部屋の閉じた落ち着きを保つ）
    [-23.8, 23.8].forEach(function (wx) {
      var sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.5, 22.0, 28.0), matSlatePlaster);
      sideWall.position.set(wx, 4.5, 0.0);
      workshopGroup.add(sideWall);
    });

    // (C) 木製組子格子の工房窓 (x ∈ [-9.4, -1.4], y ∈ [+1.3, +8.9], z = -13.4)
    var windowGroup = new THREE.Group();
    workshopGroup.add(windowGroup);

    // 窓額縁ケーシング4辺 ＋ 手前に張り出した窓台シル (奥行 0.55)
    var jambMat = matWainscotWood;
    var winTop = new THREE.Mesh(makeBeveledBoxGeo(8.56, 0.34, 0.62, 0.03), jambMat);
    winTop.position.set(-5.4, 9.04, -13.45);
    var winSill = new THREE.Mesh(makeBeveledBoxGeo(8.88, 0.28, 0.82, 0.04), jambMat);
    winSill.position.set(-5.4, 1.22, -13.24);
    var winLeftJamb = new THREE.Mesh(makeBeveledBoxGeo(0.32, 7.8, 0.58, 0.03), jambMat);
    winLeftJamb.position.set(-9.52, 5.1, -13.45);
    var winRightJamb = new THREE.Mesh(makeBeveledBoxGeo(0.32, 7.8, 0.58, 0.03), jambMat);
    winRightJamb.position.set(-1.28, 5.1, -13.45);
    windowGroup.add(winTop, winSill, winLeftJamb, winRightJamb);

    // 縦2本×横2本の主組子桟（3×3＝9区画）＋ 繊細な補助組子細桟
    var vMuntinGeo = makeBeveledBoxGeo(0.15, 7.6, 0.22, 0.02);
    [-6.73, -4.07].forEach(function (mx) {
      var vm = new THREE.Mesh(vMuntinGeo, jambMat);
      vm.position.set(mx, 5.1, -13.46);
      windowGroup.add(vm);
    });
    var hMuntinGeo = makeBeveledBoxGeo(8.0, 0.15, 0.22, 0.02);
    [3.83, 6.37].forEach(function (my) {
      var hm = new THREE.Mesh(hMuntinGeo, jambMat);
      hm.position.set(-5.4, my, -13.46);
      windowGroup.add(hm);
    });
    // 上段欄間風の細い縦組子飾り
    var fineKumikoGeo = new THREE.BoxGeometry(0.055, 2.42, 0.09);
    [-8.5, -7.6, -5.85, -4.95, -3.2, -2.3].forEach(function (kx) {
      var fk = new THREE.Mesh(fineKumikoGeo, jambMat);
      fk.position.set(kx, 7.63, -13.48);
      windowGroup.add(fk);
    });

    // 室内光を微かに反射する薄窓ガラス面（レイ透過）
    var winGlassPane = new THREE.Mesh(new THREE.PlaneGeometry(8.0, 7.6), matWindowGlass);
    winGlassPane.position.set(-5.4, 5.1, -13.50);
    winGlassPane.raycast = noopRaycast;
    windowGroup.add(winGlassPane);

    // 窓の向こう側 (z = -19.5) の遠景シルエット層（切り妻屋根・煉瓦煙突・庭木の枝葉）
    var matExteriorSilhouette = new THREE.MeshBasicMaterial({ color: 0x080b12 });
    var matExteriorMidSilhouette = new THREE.MeshBasicMaterial({ color: 0x0b101b });

    var roofShape = new THREE.Shape();
    roofShape.moveTo(-18.0, -4.0);
    roofShape.lineTo(-18.0, 2.4);
    roofShape.lineTo(-13.2, 5.1);
    roofShape.lineTo(-8.6, 2.7);
    roofShape.lineTo(-7.1, 2.7);
    roofShape.lineTo(-4.3, 4.75); // 隣家の切り妻屋根ピーク（窓越しに見える位置）
    roofShape.lineTo(-1.2, 2.55);
    roofShape.lineTo(3.5, 4.1);
    roofShape.lineTo(8.0, 1.8);
    roofShape.lineTo(8.0, -4.0);
    roofShape.closePath();
    var winTwilightBackdrop = new THREE.Mesh(
      new THREE.PlaneGeometry(22.0, 15.0),
      new THREE.MeshBasicMaterial({ map: texSet.sky.map, fog: false })
    );
    winTwilightBackdrop.position.set(-5.4, 5.2, -22.2);
    winTwilightBackdrop.raycast = noopRaycast;
    workshopGroup.add(winTwilightBackdrop);

    var roofSilhouette = new THREE.Mesh(new THREE.ShapeGeometry(roofShape), matExteriorSilhouette);
    roofSilhouette.position.set(0, 0, -19.8);
    roofSilhouette.raycast = noopRaycast;
    workshopGroup.add(roofSilhouette);

    // 煉瓦煙突シルエット
    var chimney = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 2.1), matExteriorSilhouette);
    chimney.position.set(-5.55, 4.65, -19.75);
    var chimneyCap = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.16), matExteriorSilhouette);
    chimneyCap.position.set(-5.55, 5.68, -19.74);
    workshopGroup.add(chimney, chimneyCap);

    // 窓左奥に揺れる庭木の幹と枝葉クラスター
    var treeGroup = new THREE.Group();
    treeGroup.position.set(-8.15, 1.5, -18.4);
    var trunkM = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.24, 5.8, 8), matExteriorMidSilhouette);
    trunkM.position.y = 2.6;
    trunkM.rotation.z = -0.14;
    treeGroup.add(trunkM);
    var branchSpecs = [
      { x: 0.75, y: 4.1, r: -0.68, l: 2.3 },
      { x: 1.15, y: 5.2, r: -0.52, l: 2.0 },
      { x: 0.35, y: 5.8, r: -0.35, l: 1.8 }
    ];
    branchSpecs.forEach(function (bs) {
      var br = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.09, bs.l, 6), matExteriorMidSilhouette);
      br.position.set(bs.x, bs.y, 0);
      br.rotation.z = bs.r;
      treeGroup.add(br);
    });
    var foliageClusters = [
      { x: 1.35, y: 4.85, sx: 1.15, sy: 0.72 },
      { x: 1.95, y: 5.65, sx: 0.95, sy: 0.58 },
      { x: 0.85, y: 6.35, sx: 1.25, sy: 0.75 },
      { x: 0.15, y: 5.45, sx: 1.05, sy: 0.68 }
    ];
    foliageClusters.forEach(function (fc) {
      var leaf = new THREE.Mesh(new THREE.SphereGeometry(0.75, 12, 10), matExteriorMidSilhouette);
      leaf.position.set(fc.x, fc.y, 0);
      leaf.scale.set(fc.sx, fc.sy, 0.35);
      treeGroup.add(leaf);
    });
    workshopGroup.add(treeGroup);

    // (D) 壁面木製工具棚（右側4段シェルフ x = +9.6, z = -12.2 ＆ 左外側2段小棚 x = -13.2）
    var rightShelfGroup = new THREE.Group();
    rightShelfGroup.position.set(9.6, 0, -12.55);
    workshopGroup.add(rightShelfGroup);

    [-3.25, 3.25].forEach(function (sx) {
      var post = new THREE.Mesh(makeBeveledBoxGeo(0.28, 14.3, 1.12, 0.03), matWainscotWood);
      post.position.set(sx, 0.65, 0);
      rightShelfGroup.add(post);
    });

    var shelfYs = [-3.4, -0.2, 3.0, 6.2];
    var jarGeo = (function () {
      var pts = [
        new THREE.Vector2(0.001, 0.0),
        new THREE.Vector2(0.26, 0.0),
        new THREE.Vector2(0.28, 0.52),
        new THREE.Vector2(0.18, 0.68),
        new THREE.Vector2(0.20, 0.78),
        new THREE.Vector2(0.16, 0.78)
      ];
      return new THREE.LatheGeometry(pts, 20);
    })();
    var matShelfJarAmber = new THREE.MeshPhysicalMaterial({
      color: 0x6e3d14, roughness: 0.14, metalness: 0.05, transparent: true, opacity: 0.62, clearcoat: 0.9, envMapIntensity: 0.85
    });
    var matShelfJarTeal = new THREE.MeshPhysicalMaterial({
      color: 0x1e4d4a, roughness: 0.14, metalness: 0.05, transparent: true, opacity: 0.60, clearcoat: 0.9, envMapIntensity: 0.85
    });
    var matCork = new THREE.MeshStandardMaterial({ color: 0x6e5038, roughness: 0.88 });

    shelfYs.forEach(function (sy) {
      var plank = new THREE.Mesh(makeBeveledBoxGeo(6.8, 0.22, 1.15, 0.03), matWainscotWood);
      plank.position.set(0, sy, 0.02);
      plank.castShadow = true;
      plank.receiveShadow = true;
      rightShelfGroup.add(plank);
    });

    // 保存小瓶5本
    var jarSpecs = [
      { x: -2.1, y: 3.11, s: 1.0, amber: true },
      { x: -1.42, y: 3.11, s: 0.86, amber: false },
      { x: -0.82, y: 3.11, s: 1.12, amber: true },
      { x: 1.55, y: 6.31, s: 0.95, amber: false },
      { x: 2.22, y: 6.31, s: 1.08, amber: true }
    ];
    jarSpecs.forEach(function (js) {
      var jG = new THREE.Group();
      jG.position.set(js.x, js.y, 0.08);
      jG.scale.setScalar(js.s);
      var jm = new THREE.Mesh(jarGeo, js.amber ? matShelfJarAmber : matShelfJarTeal);
      var cork = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.12, 0.16, 14), matCork);
      cork.position.y = 0.80;
      jG.add(jm, cork);
      rightShelfGroup.add(jG);
    });

    // 真鍮取っ手付き木製パーツ小箱4個（サイズ・角度に個体差）
    var boxSpecs = [
      { x: 1.25, y: 3.11, w: 1.45, h: 0.78, d: 0.86, rot: 0.06 },
      { x: -1.65, y: -0.09, w: 1.65, h: 0.88, d: 0.90, rot: -0.05 },
      { x: 0.25, y: -0.09, w: 1.35, h: 0.74, d: 0.84, rot: 0.03 },
      { x: -1.85, y: 6.31, w: 1.55, h: 0.82, d: 0.86, rot: -0.04 }
    ];
    boxSpecs.forEach(function (bx) {
      var bG = new THREE.Group();
      bG.position.set(bx.x, bx.y + bx.h * 0.5, 0.06);
      bG.rotation.y = bx.rot;
      var body = new THREE.Mesh(makeBeveledBoxGeo(bx.w, bx.h, bx.d, 0.03), matWorkbenchApronOak);
      var pull = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.025, 10, 18), matPolishedBrass);
      pull.position.set(0, 0.02, bx.d * 0.5 + 0.02);
      bG.add(body, pull);
      rightShelfGroup.add(bG);
    });

    // 棚奥に立て掛けられた予備の真鍮アーチ枠リング ＆ 大型真鍮歯車シルエット
    var spareArchRing = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.075, 12, 40, Math.PI * 1.35), matPolishedBrass);
    spareArchRing.position.set(1.85, 0.95, -0.22);
    spareArchRing.rotation.set(-0.14, -0.18, -0.16);
    rightShelfGroup.add(spareArchRing);

    var spareGearGroup = new THREE.Group();
    spareGearGroup.position.set(-0.15, 7.15, -0.20);
    spareGearGroup.rotation.set(-0.12, 0.10, 0.2);
    spareGearGroup.add(new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.09, 10, 32), matPolishedBrass));
    for (var gi = 0; gi < 12; gi++) {
      var tooth = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, 0.10), matPolishedBrass);
      var ga = (gi / 12) * Math.PI * 2;
      tooth.position.set(Math.cos(ga) * 0.92, Math.sin(ga) * 0.92, 0);
      tooth.rotation.z = ga + Math.PI * 0.5;
      spareGearGroup.add(tooth);
    }
    rightShelfGroup.add(spareGearGroup);

    // 窓左外側の2段壁掛け小棚 (x = -13.2, y ∈ [+2.0, +6.0])
    var leftShelfGroup = new THREE.Group();
    leftShelfGroup.position.set(-13.2, 0, -12.75);
    workshopGroup.add(leftShelfGroup);
    [2.4, 5.1].forEach(function (ly) {
      var lp = new THREE.Mesh(makeBeveledBoxGeo(3.6, 0.20, 0.85, 0.03), matWainscotWood);
      lp.position.set(0, ly, 0);
      leftShelfGroup.add(lp);
    });
    // 丸めた図面筒2本 ＆ 木箱2個
    var scrollMat = new THREE.MeshStandardMaterial({ color: 0x8a7962, roughness: 0.86 });
    [-0.75, -0.32].forEach(function (rx, idx) {
      var tube = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 1.45, 16), scrollMat);
      tube.rotation.z = Math.PI * 0.5;
      tube.rotation.y = 0.12 - idx * 0.22;
      tube.position.set(rx, 5.33, 0.06 + idx * 0.18);
      leftShelfGroup.add(tube);
    });
    [-0.8, 0.75].forEach(function (lx, idx) {
      var sBox = new THREE.Mesh(makeBeveledBoxGeo(1.25, 0.72, 0.68, 0.03), matWorkbenchApronOak);
      sBox.position.set(lx, 2.86, 0.04);
      sBox.rotation.y = idx === 0 ? 0.05 : -0.07;
      leftShelfGroup.add(sBox);
    });

    // =========================================================================
    // 空間構築（2. 中景土台：9枚ハギ古材スモークオーク作業机・幕板・引き出し・4本脚）
    // =========================================================================
    var deskGroup = new THREE.Group();
    scene.add(deskGroup);

    // 天板：幅 20.8 (x ∈ [-11.2, +9.6], 中心 -0.8) × 奥行 15.6 (z ∈ [-6.05, +9.55], 中心 +1.75) × 厚さ 0.74 (y ∈ [-0.74, 0.0])
    var deskTopShape = makeRoundedRectShape(-11.14, -9.49, 9.54, 5.99, 0.28);
    var deskTopGeo = new THREE.ExtrudeGeometry(deskTopShape, {
      depth: 0.62,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.06,
      bevelSegments: 4,
      curveSegments: 16
    });
    deskTopGeo.rotateX(-Math.PI * 0.5);
    deskTopGeo.translate(0, -0.68, 0);
    normalizeDeskTopUVs(deskTopGeo, -11.2, 20.8, -6.05, 15.6);

    var deskTopMesh = new THREE.Mesh(deskTopGeo, matWorkbenchOak);
    deskTopMesh.castShadow = true;
    deskTopMesh.receiveShadow = true;
    deskGroup.add(deskTopMesh);

    // 天板側面の木口段付きモールディング帯
    var trimFront = new THREE.Mesh(makeBeveledBoxGeo(20.3, 0.24, 0.14, 0.03), matWorkbenchApronOak);
    trimFront.position.set(-0.8, -0.52, 9.55);
    var trimBack = new THREE.Mesh(makeBeveledBoxGeo(20.3, 0.24, 0.14, 0.03), matWorkbenchApronOak);
    trimBack.position.set(-0.8, -0.52, -6.05);
    var trimLeft = new THREE.Mesh(makeBeveledBoxGeo(0.14, 0.24, 15.1, 0.03), matWorkbenchApronOak);
    trimLeft.position.set(-11.20, -0.52, 1.75);
    var trimRight = new THREE.Mesh(makeBeveledBoxGeo(0.14, 0.24, 15.1, 0.03), matWorkbenchApronOak);
    trimRight.position.set(9.60, -0.52, 1.75);
    deskGroup.add(trimFront, trimBack, trimLeft, trimRight);

    // 机天板四隅の真鍮コーナー保護金具（計4個）
    function createDeskCornerBracket(cx, cz, sx, sz) {
      var bg = new THREE.Group();
      bg.position.set(cx, -0.26, cz);
      var armX = new THREE.Mesh(makeBeveledBoxGeo(0.95, 0.42, 0.08, 0.015), matPolishedBrass);
      armX.position.set(-sx * 0.42, 0, sz * 0.03);
      var armZ = new THREE.Mesh(makeBeveledBoxGeo(0.08, 0.42, 0.95, 0.015), matPolishedBrass);
      armZ.position.set(sx * 0.03, 0, -sz * 0.42);
      bg.add(armX, armZ);
      [-0.65, -0.22].forEach(function (off) {
        var sc1 = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), matPolishedBrass);
        sc1.position.set(sx * off, 0, sz * 0.07);
        var sc2 = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), matPolishedBrass);
        sc2.position.set(sx * 0.07, 0, sz * off);
        bg.add(sc1, sc2);
      });
      return bg;
    }
    deskGroup.add(
      createDeskCornerBracket(-11.18, 9.53, -1, 1),
      createDeskCornerBracket(9.58, 9.53, 1, 1),
      createDeskCornerBracket(-11.18, -6.03, -1, -1),
      createDeskCornerBracket(9.58, -6.03, 1, -1)
    );

    // 幕板フレーム (幅 18.8 × 奥行 13.6 × 高さ 1.45, y ∈ [-2.19, -0.74])
    var apronBox = new THREE.Mesh(makeBeveledBoxGeo(18.8, 1.45, 13.6, 0.04), matWorkbenchApronOak);
    apronBox.position.set(-0.8, -1.465, 2.25);
    apronBox.castShadow = true;
    apronBox.receiveShadow = true;
    deskGroup.add(apronBox);

    // 手前側幕板 (z = +9.4) の左右2杯の面取り引き出し前板（各幅 7.4 × 高さ 1.05）＋ 旋盤真鍮の丸座引き手ノブ4個
    var drawerKnobGeo = (function () {
      var pts = [
        new THREE.Vector2(0.001, 0.0),
        new THREE.Vector2(0.22, 0.0),
        new THREE.Vector2(0.20, 0.04),
        new THREE.Vector2(0.08, 0.07),
        new THREE.Vector2(0.09, 0.16),
        new THREE.Vector2(0.19, 0.23),
        new THREE.Vector2(0.17, 0.30),
        new THREE.Vector2(0.001, 0.32)
      ];
      var g = new THREE.LatheGeometry(pts, 24);
      g.rotateX(Math.PI * 0.5);
      return g;
    })();

    [-4.95, 3.35].forEach(function (dx) {
      var dFront = new THREE.Mesh(makeBeveledBoxGeo(7.4, 1.05, 0.18, 0.045), matWorkbenchOak);
      dFront.position.set(dx, -1.42, 9.14);
      dFront.castShadow = true;
      dFront.receiveShadow = true;
      deskGroup.add(dFront);

      [-1.95, 1.95].forEach(function (kx) {
        var knob = new THREE.Mesh(drawerKnobGeo, matPolishedBrass);
        knob.position.set(dx + kx, -1.42, 9.22);
        knob.castShadow = true;
        deskGroup.add(knob);
      });
    });

    // 4本のテーパー角脚 (上端 0.82角 → 下端 0.56角、y = -0.74 〜 -6.5, 長さ 5.76) ＋ H型ストレッチャー貫
    var taperLegGeo = (function () {
      var g = new THREE.CylinderGeometry(0.58, 0.40, 5.76, 4);
      g.rotateY(Math.PI * 0.25);
      normalizeTriplanarUVs(g, 0.14);
      return g;
    })();

    var legCoords = [
      [-9.8, -4.8], [8.2, -4.8],
      [-9.8, 8.6], [8.2, 8.6]
    ];
    legCoords.forEach(function (lc) {
      var dLeg = new THREE.Mesh(taperLegGeo, matWorkbenchApronOak);
      dLeg.position.set(lc[0], -3.62, lc[1]);
      dLeg.castShadow = true;
      dLeg.receiveShadow = true;
      deskGroup.add(dLeg);

      var legFloorAO = new THREE.Mesh(sharedGeo.aoDisc, matContactShadowAO);
      legFloorAO.rotation.x = -Math.PI * 0.5;
      legFloorAO.position.set(lc[0], -6.48, lc[1]);
      legFloorAO.scale.set(2.2, 2.2, 1);
      workshopGroup.add(legFloorAO);
    });

    // H型足掛け貫 (y = -5.4)
    [-9.8, 8.2].forEach(function (lx) {
      var sideStr = new THREE.Mesh(makeBeveledBoxGeo(0.42, 0.46, 13.4, 0.03), matWorkbenchApronOak);
      sideStr.position.set(lx, -5.4, 1.9);
      deskGroup.add(sideStr);
    });
    var centerStr = new THREE.Mesh(makeBeveledBoxGeo(18.0, 0.44, 0.46, 0.03), matWorkbenchApronOak);
    centerStr.position.set(-0.8, -5.4, 1.9);
    deskGroup.add(centerStr);

    // =========================================================================
    // 空間構築（3. 中奥景：真鍮グースネック＆深緑ホーローシェード作業灯 x=+5.6, z=-4.6）
    // =========================================================================
    var workLampGroup = new THREE.Group();
    scene.add(workLampGroup);

    // 黒染め鋼のC型クランプ固定金具（机右奥縁に固定）
    var clampTop = new THREE.Mesh(makeBeveledBoxGeo(0.66, 0.22, 0.92, 0.03), matBluedSteel);
    clampTop.position.set(5.6, 0.10, -5.65);
    var clampSpine = new THREE.Mesh(makeBeveledBoxGeo(0.62, 1.16, 0.24, 0.03), matBluedSteel);
    clampSpine.position.set(5.6, -0.38, -6.08);
    var clampBot = new THREE.Mesh(makeBeveledBoxGeo(0.66, 0.20, 0.86, 0.03), matBluedSteel);
    clampBot.position.set(5.6, -0.86, -5.68);
    var clampCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.30, 0.42, 24), matPolishedBrass);
    clampCollar.position.set(5.6, 0.36, -5.42);
    workLampGroup.add(clampTop, clampSpine, clampBot, clampCollar);

    // 緩やかなアーチを描く真鍮グースネック管 (40分割, 管径 0.11)
    var lampArmCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(5.6, 0.45, -5.40),
      new THREE.Vector3(5.85, 5.4, -4.75),
      new THREE.Vector3(5.55, 10.5, -2.95),
      new THREE.Vector3(5.15, 12.15, -1.05),
      new THREE.Vector3(4.70, 11.10, 1.15)
    ]);
    var lampArmMesh = new THREE.Mesh(new THREE.TubeGeometry(lampArmCurve, 44, 0.11, 14, false), matPolishedBrass);
    workLampGroup.add(lampArmMesh);

    // 先端ソケット＆深緑ホーロー円錐ベル型シェード（SpotLight を遮らないよう castShadow = false）
    var lampHeadGroup = new THREE.Group();
    lampHeadGroup.position.set(4.70, 11.10, 1.15);
    lampHeadGroup.lookAt(0.2, 2.8, 0.6);
    workLampGroup.add(lampHeadGroup);

    var socketMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.42, 24), matPolishedBrass);
    socketMesh.rotation.x = Math.PI * 0.5;
    lampHeadGroup.add(socketMesh);

    var shadePts = [
      new THREE.Vector2(0.23, 0.14),
      new THREE.Vector2(0.38, 0.26),
      new THREE.Vector2(0.78, 0.62),
      new THREE.Vector2(1.05, 0.96),
      new THREE.Vector2(1.03, 0.96)
    ];
    var shadeGeo = new THREE.LatheGeometry(shadePts, 36);
    shadeGeo.rotateX(Math.PI * 0.5);
    var shadeOuter = new THREE.Mesh(shadeGeo, matEnamelShadeOuter);
    var shadeInner = new THREE.Mesh(shadeGeo, matEnamelShadeInner);
    shadeInner.scale.setScalar(0.985);
    var shadeBrassLip = new THREE.Mesh(new THREE.TorusGeometry(1.045, 0.028, 10, 36), matPolishedBrass);
    shadeBrassLip.position.z = 0.96;
    var filamentBulb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12), matLampBulb);
    filamentBulb.position.z = 0.46;
    lampHeadGroup.add(shadeOuter, shadeInner, shadeBrassLip, filamentBulb);

    // =========================================================================
    // 空間構築（4. 机上周辺の非対称職人小道具クラスター — interactiveTargets 外）
    // =========================================================================
    var propsGroup = new THREE.Group();
    scene.add(propsGroup);

    function addDeskAO(x, z, sx, sz) {
      var ao = new THREE.Mesh(sharedGeo.aoDisc, matContactShadowAO);
      ao.rotation.x = -Math.PI * 0.5;
      ao.position.set(x, 0.006, z);
      ao.scale.set(sx, sz, 1);
      propsGroup.add(ao);
    }

    // (1) 左中手前 (-9.5, +3.1)：旋盤ウォールナット浅木皿 (半径 0.88) ＋ 予備の2層吹きガラス玉3個
    addDeskAO(-9.5, 3.1, 2.1, 2.1);
    var dishPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.62, 0.0),
      new THREE.Vector2(0.86, 0.14),
      new THREE.Vector2(0.89, 0.23),
      new THREE.Vector2(0.81, 0.25),
      new THREE.Vector2(0.58, 0.09),
      new THREE.Vector2(0.001, 0.07)
    ];
    var spareDish = new THREE.Mesh(new THREE.LatheGeometry(dishPts, 32), matWalnutWood);
    spareDish.position.set(-9.5, 0.0, 3.1);
    spareDish.castShadow = true;
    spareDish.receiveShadow = true;
    propsGroup.add(spareDish);

    var spareSpecs = [
      { dx: -0.25, dz: 0.14, variant: 'cobalt', rx: 0.5, ry: 1.1 },
      { dx: 0.28, dz: 0.16, variant: 'cobalt', rx: -0.8, ry: 0.4 },
      { dx: 0.02, dz: -0.27, variant: 'amber', rx: 1.2, ry: -0.6 }
    ];
    spareSpecs.forEach(function (sp) {
      var sm = createGlassMarbleAssembly(sp.variant);
      sm.position.set(-9.5 + sp.dx, 0.35, 3.1 + sp.dz);
      sm.rotation.set(sp.rx, sp.ry, 0.3);
      propsGroup.add(sm);

      var sAO = new THREE.Mesh(sharedGeo.aoDisc, matMarbleShadowAO);
      sAO.rotation.x = -Math.PI * 0.5;
      sAO.position.set(-9.5 + sp.dx - 0.03, 0.085, 3.1 + sp.dz + 0.03);
      sAO.scale.set(0.56, 0.56, 1);
      propsGroup.add(sAO);
    });

    // (2) 右手前 (+7.85, +6.1)：洋白＆真鍮製の精密ノギス (全長 2.5) ＋ ウォールナット柄マイナスドライバー ＋ 真鍮小ネジ3本
    addDeskAO(7.65, 6.05, 2.9, 1.9);
    var caliperGroup = new THREE.Group();
    caliperGroup.position.set(7.55, 0.045, 5.95);
    caliperGroup.rotation.y = 0.44;
    propsGroup.add(caliperGroup);

    // 本尺ビーム＋固定外測定ジョウ＋内測定ジョウ＋スライダ＋真鍮固定サムスクリュー
    var calBeam = new THREE.Mesh(makeBeveledBoxGeo(2.50, 0.055, 0.22, 0.012), matNickelSilver);
    calBeam.castShadow = true;
    caliperGroup.add(calBeam);

    var jawShape = new THREE.Shape();
    jawShape.moveTo(0, 0);
    jawShape.lineTo(0.24, 0);
    jawShape.lineTo(0.20, 0.62);
    jawShape.lineTo(0.05, 0.86);
    jawShape.lineTo(0, 0.84);
    jawShape.closePath();
    var outerJawGeo = new THREE.ExtrudeGeometry(jawShape, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2 });
    outerJawGeo.rotateX(Math.PI * 0.5);

    var fixedOuterJaw = new THREE.Mesh(outerJawGeo, matNickelSilver);
    fixedOuterJaw.position.set(-1.24, 0.025, 0.08);
    fixedOuterJaw.castShadow = true;
    var slideOuterJaw = new THREE.Mesh(outerJawGeo, matNickelSilver);
    slideOuterJaw.scale.x = -1;
    slideOuterJaw.position.set(-0.34, 0.025, 0.08);
    slideOuterJaw.castShadow = true;

    var innerJawGeo = makeBeveledBoxGeo(0.11, 0.045, 0.36, 0.008);
    var fixedInnerJaw = new THREE.Mesh(innerJawGeo, matNickelSilver);
    fixedInnerJaw.position.set(-1.17, 0.0, -0.24);
    var slideInnerJaw = new THREE.Mesh(innerJawGeo, matNickelSilver);
    slideInnerJaw.position.set(-0.41, 0.0, -0.24);

    var vernierCarriage = new THREE.Mesh(makeBeveledBoxGeo(0.68, 0.09, 0.30, 0.015), matNickelSilver);
    vernierCarriage.position.set(-0.22, 0.01, 0.0);
    vernierCarriage.castShadow = true;

    var thumbScrew = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.14, 18), matPolishedBrass);
    thumbScrew.position.set(-0.18, 0.07, -0.18);
    var depthRod = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.025, 0.04), matBluedSteel);
    depthRod.position.set(1.22, 0.0, 0.0);
    caliperGroup.add(fixedOuterJaw, slideOuterJaw, fixedInnerJaw, slideInnerJaw, vernierCarriage, thumbScrew, depthRod);

    // ウォールナット丸柄のマイナスドライバー (全長 2.1)
    addDeskAO(8.35, 6.85, 2.2, 0.9);
    var driverGroup = new THREE.Group();
    driverGroup.position.set(8.35, 0.17, 6.85);
    driverGroup.rotation.y = -0.26;
    driverGroup.rotation.z = 0.03;
    propsGroup.add(driverGroup);

    var handlePts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.14, 0.04),
      new THREE.Vector2(0.19, 0.24),
      new THREE.Vector2(0.18, 0.62),
      new THREE.Vector2(0.11, 0.80),
      new THREE.Vector2(0.13, 0.92),
      new THREE.Vector2(0.001, 0.92)
    ];
    var dHandleGeo = new THREE.LatheGeometry(handlePts, 22);
    dHandleGeo.rotateZ(-Math.PI * 0.5);
    var dHandle = new THREE.Mesh(dHandleGeo, matWalnutWood);
    dHandle.position.x = -0.95;
    dHandle.castShadow = true;

    var dFerrule = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.125, 0.18, 18), matPolishedBrass);
    dFerrule.rotation.z = Math.PI * 0.5;
    dFerrule.position.x = 0.04;

    var dShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 1.02, 14), matBluedSteel);
    dShaft.rotation.z = Math.PI * 0.5;
    dShaft.position.x = 0.62;
    dShaft.castShadow = true;

    var dTip = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.022, 0.095), matBluedSteel);
    dTip.position.x = 1.14;
    driverGroup.add(dHandle, dFerrule, dShaft, dTip);

    // 真鍮小ネジ3本
    var tinyScrewSpecs = [
      { x: 6.95, z: 7.25, stand: true, ry: 0.4 },
      { x: 7.22, z: 7.42, stand: false, ry: 1.15 },
      { x: 7.12, z: 7.02, stand: false, ry: -0.65 }
    ];
    tinyScrewSpecs.forEach(function (ts) {
      var sg = new THREE.Group();
      sg.position.set(ts.x, ts.stand ? 0.0 : 0.055, ts.z);
      var shHead = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.05, 14), matPolishedBrass);
      shHead.position.y = 0.14;
      var shThread = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.032, 0.14, 10), matPolishedBrass);
      shThread.position.y = 0.07;
      sg.add(shHead, shThread);
      if (!ts.stand) {
        sg.rotation.y = ts.ry;
        sg.rotation.z = Math.PI * 0.47;
      }
      propsGroup.add(sg);
    });

    // (3) 右奥机角 (+7.6, -3.3)：旋盤真鍮アンティーク油差し（オイラー缶）＋ 不規則配置の木製ボビン3個
    addDeskAO(7.55, -3.35, 1.6, 1.6);
    var oilerGroup = new THREE.Group();
    oilerGroup.position.set(7.55, 0.0, -3.35);
    oilerGroup.rotation.y = -0.58;
    propsGroup.add(oilerGroup);

    var oilerBodyPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.48, 0.0),
      new THREE.Vector2(0.50, 0.08),
      new THREE.Vector2(0.46, 0.28),
      new THREE.Vector2(0.30, 0.46),
      new THREE.Vector2(0.15, 0.54),
      new THREE.Vector2(0.17, 0.64),
      new THREE.Vector2(0.11, 0.66)
    ];
    var oilerBody = new THREE.Mesh(new THREE.LatheGeometry(oilerBodyPts, 28), matPolishedBrass);
    oilerBody.castShadow = true;
    oilerGroup.add(oilerBody);

    var spoutCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.64, 0),
      new THREE.Vector3(0.12, 1.05, 0),
      new THREE.Vector3(0.36, 1.48, 0),
      new THREE.Vector3(0.58, 1.64, 0)
    ]);
    var oilerSpout = new THREE.Mesh(new THREE.TubeGeometry(spoutCurve, 20, 0.032, 10, false), matPolishedBrass);
    oilerSpout.castShadow = true;
    var oilerHandle = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.028, 10, 22), matPolishedBrass);
    oilerHandle.position.set(-0.46, 0.28, 0);
    oilerGroup.add(oilerSpout, oilerHandle);

    var bobbinCluster = [
      { x: 8.48, z: -2.62, s: 1.05, tilt: 0, ry: 0.3 },
      { x: 8.22, z: -1.92, s: 0.84, tilt: 0, ry: 1.4 },
      { x: 6.72, z: -2.48, s: 0.92, tilt: Math.PI * 0.5, ry: 0.72 }
    ];
    bobbinCluster.forEach(function (bc) {
      addDeskAO(bc.x, bc.z, 0.95, 0.95);
      var bm = new THREE.Mesh(sharedGeo.bobbin, matWalnutWood);
      bm.scale.setScalar(bc.s);
      if (bc.tilt) {
        bm.position.set(bc.x, 0.29 * bc.s, bc.z);
        bm.rotation.set(0, bc.ry, bc.tilt);
      } else {
        bm.position.set(bc.x, 0.0, bc.z);
        bm.rotation.y = bc.ry;
      }
      bm.castShadow = true;
      bm.receiveShadow = true;
      propsGroup.add(bm);
    });

    // =========================================================================
    // 傾斜盤面筐体グループ（26度傾斜）＆ 接地ベース枠・加硫黒ゴム脚パッド・背面貫
    // =========================================================================
    var tiltRad = (M.boardTiltDeg * Math.PI) / 180;
    var boardGroup = new THREE.Group();
    boardGroup.position.set(0.45, 4.18, 0.35);
    boardGroup.rotation.x = -Math.PI * 0.5 + tiltRad;
    scene.add(boardGroup);

    // 筐体投影形状に沿った濃密なアンダーキャビネット接地影プレーン
    var underCabinetAO = new THREE.Mesh(sharedGeo.aoDisc, matContactShadowAO);
    underCabinetAO.rotation.x = -Math.PI * 0.5;
    underCabinetAO.position.set(-0.35, 0.008, 2.15);
    underCabinetAO.scale.set(16.2, 14.4, 1);
    scene.add(underCabinetAO);

    // 筐体下部フロントクレードル桟（傾斜下端を机上でしっかり受け止めるウォールナット台座ベース）＋ 4隅ゴム脚パッド
    var cradleSupportGroup = new THREE.Group();
    scene.add(cradleSupportGroup);

    var rubberFootGeo = new THREE.CylinderGeometry(0.34, 0.36, 0.12, 24);
    var footCoords = [
      [-6.85, 6.45], // 部品箱左手前
      [-4.15, 7.62], // メイン筐体左手前
      [5.45, 7.62],  // メイン筐体右手前
      [-4.15, -3.68],// 背面左脚
      [5.05, -3.68]  // 背面右脚
    ];
    footCoords.forEach(function (fc) {
      var padMesh = new THREE.Mesh(rubberFootGeo, matVulcanizedRubber);
      padMesh.position.set(fc[0], 0.06, fc[1]);
      padMesh.castShadow = true;
      padMesh.receiveShadow = true;
      cradleSupportGroup.add(padMesh);

      var brassWasher = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.32, 0.04, 24), matPolishedBrass);
      brassWasher.position.set(fc[0], 0.13, fc[1]);
      cradleSupportGroup.add(brassWasher);

      var fAO = new THREE.Mesh(sharedGeo.aoDisc, matContactShadowAO);
      fAO.rotation.x = -Math.PI * 0.5;
      fAO.position.set(fc[0], 0.009, fc[1]);
      fAO.scale.set(1.35, 1.35, 1);
      cradleSupportGroup.add(fAO);
    });

    // 手前下端を受け止めるウォールナット・フロントクレードル横桟＆サイドチーク受け木
    var frontCradleBeam = new THREE.Mesh(makeBeveledBoxGeo(10.6, 0.44, 0.88, 0.05), matWalnutWood);
    frontCradleBeam.position.set(0.65, 0.34, 7.58);
    frontCradleBeam.castShadow = true;
    frontCradleBeam.receiveShadow = true;
    cradleSupportGroup.add(frontCradleBeam);

    var chestCradleBlock = new THREE.Mesh(makeBeveledBoxGeo(2.3, 0.58, 0.92, 0.05), matWalnutWood);
    chestCradleBlock.position.set(-6.50, 0.40, 6.45);
    chestCradleBlock.castShadow = true;
    cradleSupportGroup.add(chestCradleBlock);

    // 背面脚柱2本 ＋ 横貫（ストレッチャー）＋ 真鍮斜めブレース金具
    var legShape = new THREE.Shape();
    legShape.moveTo(-0.34, -0.34);
    legShape.lineTo(0.34, -0.34);
    legShape.lineTo(0.26, 0.34);
    legShape.lineTo(-0.26, 0.34);
    legShape.closePath();
    var rearLegGeo = new THREE.ExtrudeGeometry(legShape, {
      depth: 5.36,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.06,
      bevelSegments: 3
    });
    rearLegGeo.rotateX(Math.PI * 0.5);
    normalizeTriplanarUVs(rearLegGeo, 0.14);

    [-4.15, 5.05].forEach(function (lx) {
      var leg = new THREE.Mesh(rearLegGeo, matWalnutWood);
      leg.position.set(lx, 5.50, -3.68);
      leg.castShadow = true;
      leg.receiveShadow = true;
      cradleSupportGroup.add(leg);

      // 脚柱と傾斜筐体裏面を結ぶ真鍮斜めブレース支柱
      var braceCurve = new THREE.LineCurve3(
        new THREE.Vector3(lx, 2.25, -3.40),
        new THREE.Vector3(lx, 3.35, -0.65)
      );
      var braceMesh = new THREE.Mesh(new THREE.TubeGeometry(braceCurve, 8, 0.075, 12, false), matPolishedBrass);
      braceMesh.castShadow = true;
      cradleSupportGroup.add(braceMesh);
    });

    // 背面脚柱を横に繋ぐウォールナット貫（ストレッチャー）
    var rearStretcher = new THREE.Mesh(makeBeveledBoxGeo(9.4, 0.38, 0.36, 0.04), matWalnutWood);
    rearStretcher.position.set(0.45, 1.65, -3.68);
    rearStretcher.castShadow = true;
    rearStretcher.receiveShadow = true;
    cradleSupportGroup.add(rearStretcher);

    // =========================================================================
    // 筐体本体（1. ステージ連動の貫通穴付きフェルト盤面＆裏板 ＋ 立体下部アウト溝）
    // =========================================================================
    var feltBedMesh = new THREE.Mesh(new THREE.BufferGeometry(), matPlayfieldFelt);
    feltBedMesh.receiveShadow = true;
    boardGroup.add(feltBedMesh);

    var backBoardMesh = new THREE.Mesh(new THREE.BufferGeometry(), matWalnutWood);
    backBoardMesh.castShadow = true;
    backBoardMesh.receiveShadow = true;
    boardGroup.add(backBoardMesh);

    // ステージごとの貫通穴ジオメトリ＆摩耗フェルトテクスチャをキャッシュ保持（メモリリーク防止＆即時切替）
    var stageBoardCache = {};

    function updateBoardBedForStage(stageTable) {
      var cacheKey = stageTable.id;
      var entry = stageBoardCache[cacheKey];
      if (!entry) {
        var bedShape = new THREE.Shape();
        bedShape.moveTo(M.leftX - 0.15, M.bottomY - 0.45);
        bedShape.lineTo(M.outerRightX + 0.15, M.bottomY - 0.45);
        bedShape.lineTo(M.outerRightX + 0.15, M.archCenterY);
        bedShape.absarc(M.archCenterX, M.archCenterY, M.archRadius + 0.15, 0, Math.PI, false);
        bedShape.lineTo(M.leftX - 0.15, M.bottomY - 0.45);

        // (a) 各ポケット位置の貫通円孔 (半径 pk.radius * 0.88, 44分割, 時計回りCW)
        for (var pi = 0; pi < stageTable.pockets.length; pi++) {
          var pk = stageTable.pockets[pi];
          var pHole = new THREE.Path();
          pHole.absarc(pk.x, pk.y, pk.radius * 0.88, 0, Math.PI * 2, true);
          bedShape.holes.push(pHole);
        }

        // (b) 盤面最下部アウトホール（x ∈ [-1.78, +1.58], y ∈ [-7.88, -7.18], 角丸半径 0.28）
        var drainHole = makeRoundedRectHolePath(-1.78, -7.88, 1.58, -7.18, 0.28);
        bedShape.holes.push(drainHole);

        var fGeo = new THREE.ExtrudeGeometry(bedShape, {
          depth: 0.18,
          bevelEnabled: false,
          curveSegments: 48
        });
        fGeo.translate(0, 0, -0.18);
        normalizePlayfieldUVs(fGeo);

        var bGeo = new THREE.ExtrudeGeometry(bedShape, {
          depth: 0.44,
          bevelEnabled: false,
          curveSegments: 44
        });
        bGeo.translate(0, 0, -0.62);
        normalizeTriplanarUVs(bGeo, 0.11);

        entry = {
          feltGeo: fGeo,
          backGeo: bGeo,
          feltTex: texSet.getStageFelt(stageTable)
        };
        stageBoardCache[cacheKey] = entry;
      }

      feltBedMesh.geometry = entry.feltGeo;
      backBoardMesh.geometry = entry.backGeo;
      matPlayfieldFelt.map = entry.feltTex.map;
      matPlayfieldFelt.normalMap = entry.feltTex.normalMap;
      matPlayfieldFelt.roughnessMap = entry.feltTex.roughnessMap;
      matPlayfieldFelt.needsUpdate = true;
    }

    // 下部アウト溝（ドレイン・トラフ）の立体回収ボックス (x ∈ [-1.78, +1.58], y ∈ [-7.88, -7.18], z ∈ [-0.68, 0.0])
    var drainTroughGroup = new THREE.Group();
    boardGroup.add(drainTroughGroup);

    var drainRimOuter = makeRoundedRectShape(-1.86, -7.94, 1.66, -7.10, 0.32);
    drainRimOuter.holes.push(makeRoundedRectHolePath(-1.78, -7.88, 1.58, -7.18, 0.28));
    var drainRimGeo = new THREE.ExtrudeGeometry(drainRimOuter, {
      depth: 0.06,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.022,
      bevelSegments: 2,
      curveSegments: 16
    });
    drainRimGeo.translate(0, 0, -0.02);
    var drainRimMesh = new THREE.Mesh(drainRimGeo, matBluedSteel);
    drainRimMesh.receiveShadow = true;
    drainTroughGroup.add(drainRimMesh);

    var drainBoxOuter = makeRoundedRectShape(-1.90, -7.98, 1.70, -7.08, 0.30);
    drainBoxOuter.holes.push(makeRoundedRectHolePath(-1.77, -7.87, 1.57, -7.17, 0.27));
    var drainWallGeo = new THREE.ExtrudeGeometry(drainBoxOuter, { depth: 0.68, bevelEnabled: false, curveSegments: 14 });
    drainWallGeo.translate(0, 0, -0.68);
    normalizeTriplanarUVs(drainWallGeo, 0.14);
    var drainWallMesh = new THREE.Mesh(drainWallGeo, matWalnutWood);
    drainWallMesh.receiveShadow = true;
    drainTroughGroup.add(drainWallMesh);

    var drainFloor = new THREE.Mesh(new THREE.PlaneGeometry(3.52, 0.84), matAbyssBlack);
    drainFloor.position.set(-0.10, -7.53, -0.66);
    var drainSlopedGutter = new THREE.Mesh(new THREE.BoxGeometry(3.40, 0.68, 0.05), matBluedSteel);
    drainSlopedGutter.position.set(-0.10, -7.53, -0.56);
    drainSlopedGutter.rotation.y = -0.08;
    drainSlopedGutter.receiveShadow = true;
    drainTroughGroup.add(drainFloor, drainSlopedGutter);

    // 2. 面取りリッチウォールナット外枠アーチフレーム（UV正規化済み）
    var outerFrameShape = new THREE.Shape();
    var pad = 0.72;
    outerFrameShape.moveTo(M.leftX - pad, M.bottomY - 0.95);
    outerFrameShape.lineTo(M.outerRightX + pad, M.bottomY - 0.95);
    outerFrameShape.lineTo(M.outerRightX + pad, M.archCenterY);
    outerFrameShape.absarc(M.archCenterX, M.archCenterY, M.archRadius + pad, 0, Math.PI, false);
    outerFrameShape.lineTo(M.leftX - pad, M.bottomY - 0.95);

    var innerHolePath = new THREE.Path();
    innerHolePath.moveTo(M.leftX, M.bottomY - 0.30);
    innerHolePath.lineTo(M.outerRightX, M.bottomY - 0.30);
    innerHolePath.lineTo(M.outerRightX, M.archCenterY);
    innerHolePath.absarc(M.archCenterX, M.archCenterY, M.archRadius, 0, Math.PI, true);
    // 元の外枠中抜きと同じ輪郭を維持しつつ下部ドレイン開口 (-7.88) を遮らない y = -7.92 に設定
    var cleanFrameHole = new THREE.Path();
    cleanFrameHole.moveTo(M.leftX, M.bottomY - 0.32);
    cleanFrameHole.lineTo(M.leftX, M.archCenterY);
    cleanFrameHole.absarc(M.archCenterX, M.archCenterY, M.archRadius, Math.PI, 0, true);
    cleanFrameHole.lineTo(M.outerRightX, M.bottomY - 0.32);
    cleanFrameHole.lineTo(M.leftX, M.bottomY - 0.32);
    outerFrameShape.holes.push(cleanFrameHole);

    var walnutFrameGeo = new THREE.ExtrudeGeometry(outerFrameShape, {
      depth: 0.72,
      bevelEnabled: true,
      bevelThickness: 0.11,
      bevelSize: 0.09,
      bevelSegments: 4,
      curveSegments: 56
    });
    walnutFrameGeo.translate(0, 0, -0.10);
    normalizeTriplanarUVs(walnutFrameGeo, 0.11);
    var walnutFrameMesh = new THREE.Mesh(walnutFrameGeo, matWalnutWood);
    walnutFrameMesh.castShadow = true;
    walnutFrameMesh.receiveShadow = true;
    boardGroup.add(walnutFrameMesh);

    // 上部半円アーチ木枠内周の曲面真鍮ガイドレール ＋ 留め金具7箇所
    var archGuideRail = new THREE.Mesh(
      new THREE.TorusGeometry(M.archRadius - 0.03, 0.052, 14, 72, Math.PI),
      matPolishedBrass
    );
    archGuideRail.position.set(M.archCenterX, M.archCenterY, 0.30);
    archGuideRail.castShadow = true;
    boardGroup.add(archGuideRail);

    var archClampGeo = makeBeveledBoxGeo(0.14, 0.16, 0.15, 0.02);
    for (var ac = 0; ac < 7; ac++) {
      var angC = (0.08 + (ac / 6) * 0.84) * Math.PI;
      var clampM = new THREE.Mesh(archClampGeo, matBluedSteel);
      clampM.position.set(
        M.archCenterX + Math.cos(angC) * (M.archRadius - 0.01),
        M.archCenterY + Math.sin(angC) * (M.archRadius - 0.01),
        0.30
      );
      clampM.rotation.z = angC;
      boardGroup.add(clampM);
    }

    // 木枠四隅（下部左右角＋アーチ肩接続部左右）の真鍮補強プレート＆マイナス皿ネジ
    function addCabinetBrassBracket(bx, by, flipX, isShoulder) {
      var bg = new THREE.Group();
      bg.position.set(bx, by, 0.74);
      var sh = new THREE.Shape();
      if (isShoulder) {
        sh.moveTo(0, -0.58);
        sh.lineTo(0.56, -0.58);
        sh.lineTo(0.56, 0.58);
        sh.lineTo(0, 0.58);
      } else {
        sh.moveTo(0, 0);
        sh.lineTo(1.28, 0);
        sh.lineTo(1.28, 0.52);
        sh.lineTo(0.52, 0.52);
        sh.lineTo(0.52, 1.28);
        sh.lineTo(0, 1.28);
      }
      sh.closePath();
      var pGeo = new THREE.ExtrudeGeometry(sh, {
        depth: 0.035,
        bevelEnabled: true,
        bevelThickness: 0.012,
        bevelSize: 0.012,
        bevelSegments: 2
      });
      var plate = new THREE.Mesh(pGeo, matPolishedBrass);
      if (flipX) plate.scale.x = -1;
      plate.castShadow = true;
      bg.add(plate);

      var screwCoords = isShoulder
        ? [[0.28, -0.34], [0.28, 0.34]]
        : [[0.26, 0.26], [0.96, 0.26], [0.26, 0.96]];
      screwCoords.forEach(function (sc) {
        var sx = flipX ? -sc[0] : sc[0];
        var head = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.025, 16), matPolishedBrass);
        head.rotation.x = Math.PI * 0.5;
        head.position.set(sx, sc[1], 0.048);
        var slot = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.016, 0.015), matBluedSteel);
        slot.position.set(sx, sc[1], 0.058);
        slot.rotation.z = sx * 1.3 + sc[1];
        bg.add(head, slot);
      });
      boardGroup.add(bg);
    }

    addCabinetBrassBracket(M.leftX - pad - 0.05, M.bottomY - 1.00, false, false);
    addCabinetBrassBracket(M.outerRightX + pad + 0.05, M.bottomY - 1.00, true, false);
    addCabinetBrassBracket(M.leftX - pad - 0.05, M.archCenterY, false, true);
    addCabinetBrassBracket(M.outerRightX + pad + 0.05, M.archCenterY, true, true);

    // 盤面天面の面取り透明カバーガラスリム（必ず raycast 無効化して操作透過を保証）
    var coverBezelShape = new THREE.Shape();
    coverBezelShape.moveTo(M.leftX - 0.12, M.bottomY - 0.30);
    coverBezelShape.lineTo(M.outerRightX + 0.12, M.bottomY - 0.30);
    coverBezelShape.lineTo(M.outerRightX + 0.12, M.archCenterY);
    coverBezelShape.absarc(M.archCenterX, M.archCenterY, M.archRadius + 0.12, 0, Math.PI, false);
    coverBezelShape.lineTo(M.leftX - 0.12, M.bottomY - 0.30);

    var coverWindowHole = new THREE.Path();
    coverWindowHole.moveTo(M.leftX + 0.42, M.bottomY + 0.35);
    coverWindowHole.lineTo(M.leftX + 0.42, M.archCenterY);
    coverWindowHole.absarc(M.archCenterX, M.archCenterY, M.archRadius - 0.42, Math.PI, 0, true);
    coverWindowHole.lineTo(M.outerRightX - 0.42, M.bottomY + 0.35);
    coverWindowHole.lineTo(M.leftX + 0.42, M.bottomY + 0.35);
    coverBezelShape.holes.push(coverWindowHole);

    var coverGlassGeo = new THREE.ShapeGeometry(coverBezelShape, 48);
    normalizePlayfieldUVs(coverGlassGeo);
    var coverGlassMesh = new THREE.Mesh(coverGlassGeo, matCabinetCoverGlass);
    coverGlassMesh.position.z = 0.68;
    coverGlassMesh.raycast = noopRaycast;
    boardGroup.add(coverGlassMesh);

    // 3. 発射レーン仕切り壁 ＋ 先端真鍮フィニアル ＋ 下部左右斜めエプロンレール＆真鍮丸エンドキャップ
    function buildBeveledRailMesh(ax, ay, bx, by, thickness, height, mat) {
      var dx = bx - ax;
      var dy = by - ay;
      var len = Math.sqrt(dx * dx + dy * dy);
      var ang = Math.atan2(dy, dx);
      var rShape = makeRoundedRectShape(-len * 0.5, -thickness * 0.5, len * 0.5, thickness * 0.5, thickness * 0.42);
      var rGeo = new THREE.ExtrudeGeometry(rShape, {
        depth: height,
        bevelEnabled: true,
        bevelThickness: 0.04,
        bevelSize: 0.035,
        bevelSegments: 3
      });
      normalizeTriplanarUVs(rGeo, 0.14);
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
    // エプロンレール天面の真鍮インレイ細帯
    boardGroup.add(buildBeveledRailMesh(M.leftX + 0.08, -4.78, -1.85, -7.20, 0.07, 0.57, matPolishedBrass));
    boardGroup.add(buildBeveledRailMesh(M.dividerX - 0.08, -4.78, 1.65, -7.20, 0.07, 0.57, matPolishedBrass));

    var railEndCapGeo = (function () {
      var g = buildTurnedPinGeometry(0.14, 0.15, 0.64);
      g.rotateX(Math.PI * 0.5);
      return g;
    })();
    [
      [M.dividerX + 0.05, M.dividerTopY + 0.27, 1.12],
      [-1.85, -7.20, 1.0],
      [1.65, -7.20, 1.0]
    ].forEach(function (ec) {
      var cap = new THREE.Mesh(railEndCapGeo, matPolishedBrass);
      cap.position.set(ec[0], ec[1], 0.0);
      cap.scale.setScalar(ec[2]);
      cap.castShadow = true;
      boardGroup.add(cap);
    });

    // 4. 発射レーン出口の真鍮逆止フラップ門（軸受座金＆マイナスネジ追加）
    var oneWayFlapGroup = new THREE.Group();
    oneWayFlapGroup.position.set(M.flapPivotX, M.flapPivotY, 0.22);
    var flapBladeGeo = buildTeardropFlipperGeometry(1.14, 0.11, 0.055, 0.18, 0.025);
    flapBladeGeo.rotateZ(Math.PI);
    var flapBladeMesh = new THREE.Mesh(flapBladeGeo, matPolishedBrass);
    flapBladeMesh.castShadow = true;
    var flapPivotBoss = new THREE.Mesh(geoGuideWasher, matBluedSteel);
    flapPivotBoss.scale.set(0.85, 0.85, 1.5);
    flapPivotBoss.position.z = 0.18;
    oneWayFlapGroup.add(flapBladeMesh, flapPivotBoss);
    boardGroup.add(oneWayFlapGroup);

    // 5. プランジャー発射機構（旋盤真鍮フランジ軸受 ＋ 段付き真鍮＆加硫黒ゴム緩衝ヘッド ＋ 伸縮螺旋バネ ＋ 多面エメラルドカット張力プリズム）
    var bushingPts = [
      new THREE.Vector2(0.115, -0.22),
      new THREE.Vector2(0.28, -0.22),
      new THREE.Vector2(0.30, -0.14),
      new THREE.Vector2(0.20, -0.08),
      new THREE.Vector2(0.20, 0.18),
      new THREE.Vector2(0.32, 0.22),
      new THREE.Vector2(0.32, 0.30),
      new THREE.Vector2(0.115, 0.30)
    ];
    var plungerBushingMesh = new THREE.Mesh(new THREE.LatheGeometry(bushingPts, 28), matPolishedBrass);
    plungerBushingMesh.position.set(M.shooterCenterX, M.bottomY - 0.58, 0.26);
    plungerBushingMesh.castShadow = true;
    boardGroup.add(plungerBushingMesh);

    var plungerGroup = new THREE.Group();
    boardGroup.add(plungerGroup);

    var plungerShaftMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 3.25, 22), matBluedSteel);
    plungerShaftMesh.position.set(M.shooterCenterX, -1.45, 0.26);
    plungerShaftMesh.castShadow = true;
    plungerGroup.add(plungerShaftMesh);

    // 真鍮段付きヘッド ＋ 先端の加硫黒ゴム緩衝チップ (LatheGeometry 28分割)
    var plungerTipMesh = new THREE.Group();
    plungerTipMesh.position.set(M.shooterCenterX, 0.05, 0.26);
    var tipBrassPts = [
      new THREE.Vector2(0.11, -0.18),
      new THREE.Vector2(0.26, -0.16),
      new THREE.Vector2(0.30, -0.06),
      new THREE.Vector2(0.29, 0.04),
      new THREE.Vector2(0.22, 0.05)
    ];
    var tipBrass = new THREE.Mesh(new THREE.LatheGeometry(tipBrassPts, 28), matPolishedBrass);
    tipBrass.castShadow = true;
    var tipRubberPts = [
      new THREE.Vector2(0.001, 0.04),
      new THREE.Vector2(0.28, 0.04),
      new THREE.Vector2(0.28, 0.11),
      new THREE.Vector2(0.21, 0.16),
      new THREE.Vector2(0.001, 0.17)
    ];
    var tipRubber = new THREE.Mesh(new THREE.LatheGeometry(tipRubberPts, 28), matVulcanizedRubber);
    tipRubber.castShadow = true;
    plungerTipMesh.add(tipBrass, tipRubber);
    plungerGroup.add(plungerTipMesh);

    // 旋盤ウォールナット握りノブ ＋ 真鍮口金フェルール ＋ 洋白エンドキャップ
    var knobPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.24, 0.0),
      new THREE.Vector2(0.46, 0.18),
      new THREE.Vector2(0.49, 0.42),
      new THREE.Vector2(0.34, 0.62),
      new THREE.Vector2(0.001, 0.68)
    ];
    var plungerKnobGeo = new THREE.LatheGeometry(knobPts, 32);
    plungerKnobGeo.rotateX(Math.PI);
    var plungerKnobMesh = new THREE.Mesh(plungerKnobGeo, matWalnutWood);
    plungerKnobMesh.position.set(M.shooterCenterX, -2.85, 0.26);
    plungerKnobMesh.castShadow = true;
    var knobFerrule = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.19, 0.16, 24), matPolishedBrass);
    knobFerrule.position.y = 0.05;
    var knobEndCap = new THREE.Mesh(new THREE.SphereGeometry(0.16, 18, 12), matNickelSilver);
    knobEndCap.scale.set(1, 0.45, 1);
    knobEndCap.position.y = -0.66;
    plungerKnobMesh.add(knobFerrule, knobEndCap);
    plungerGroup.add(plungerKnobMesh);

    var springRestLen = 2.25;
    var springCoilMesh = new THREE.Mesh(buildHelicalSpringGeometry(9, springRestLen, 0.26, 0.048), matBluedSteel);
    springCoilMesh.position.set(M.shooterCenterX, M.plungerRestY - 0.08, 0.26);
    springCoilMesh.castShadow = true;
    boardGroup.add(springCoilMesh);

    // 5連張力インジケータ（真鍮小判型ベゼル枠 ＋ 八角エメラルドカット多面クリスタルレンズ ＋ 内部フィラメント核）
    var tensionPrisms = [];
    var prismBezelOuter = makeRoundedRectShape(-0.155, -0.225, 0.155, 0.225, 0.09);
    prismBezelOuter.holes.push(makeRoundedRectHolePath(-0.105, -0.165, 0.105, 0.165, 0.05));
    var prismBezelGeo = new THREE.ExtrudeGeometry(prismBezelOuter, {
      depth: 0.05,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.016,
      bevelSegments: 2
    });
    var prismLensShape = makeRoundedRectShape(-0.085, -0.145, 0.085, 0.145, 0.04);
    var prismLensGeo = new THREE.ExtrudeGeometry(prismLensShape, {
      depth: 0.045,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.025,
      bevelSegments: 1 // フラットファセットのエメラルドカット面取り
    });
    var prismCoreGeo = new THREE.BoxGeometry(0.08, 0.18, 0.03);

    for (var tp = 0; tp < 5; tp++) {
      var isOverPrism = tp === 4;
      var pGroup = new THREE.Group();
      pGroup.position.set(M.outerRightX + 0.36, -6.1 + tp * 0.72, 0.63);

      var pBezel = new THREE.Mesh(prismBezelGeo, matPolishedBrass);
      pGroup.add(pBezel);

      var pCoreMat = matAmberFilamentTemplate.clone();
      if (isOverPrism) {
        pCoreMat.color.setHex(0xff5722);
        pCoreMat.emissive.setHex(0xff2a00);
      }
      var pCore = new THREE.Mesh(prismCoreGeo, pCoreMat);
      pCore.position.z = 0.025;
      pGroup.add(pCore);

      var pLens = new THREE.Mesh(prismLensGeo, isOverPrism ? matCutRubyShell : matCutAmberShell);
      pLens.position.z = 0.03;
      pGroup.add(pLens);

      boardGroup.add(pGroup);
      tensionPrisms.push({ group: pGroup, mat: pCoreMat, isOver: isOverPrism });
    }

    // 6. 上部左端の赤銅過負荷リリーフダンパー ＋ 跳ね上がりセーフティ・フラッグレバー
    var damperGroup = new THREE.Group();
    damperGroup.position.set(M.reliefDamperX, M.reliefDamperY, 0.24);
    var damperBaseCollar = new THREE.Mesh(geoGuardSteelBase, matBluedSteel);
    damperBaseCollar.scale.set(1.55, 1.55, 0.85);
    damperBaseCollar.position.z = -0.22;
    var damperRubberCushion = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.085, 14, 28), matVulcanizedRubber);
    damperRubberCushion.position.z = 0.02;
    var damperHeadGeo = buildTurnedPinGeometry(0.32, 0.38, 0.48);
    damperHeadGeo.rotateX(Math.PI * 0.5);
    var damperHeadMesh = new THREE.Mesh(damperHeadGeo, matAntiqueCopper);
    damperHeadMesh.position.z = -0.18;
    damperHeadMesh.castShadow = true;
    damperGroup.add(damperBaseCollar, damperRubberCushion, damperHeadMesh);
    boardGroup.add(damperGroup);

    var safetyFlagGroup = new THREE.Group();
    safetyFlagGroup.position.set(M.leftX - 0.38, 3.35, 0.66);
    var flagArmGeo = buildTeardropFlipperGeometry(1.15, 0.22, 0.30, 0.18, 0.035);
    flagArmGeo.rotateZ(Math.PI);
    var safetyFlagMesh = new THREE.Mesh(flagArmGeo, matAntiqueCopper);
    safetyFlagMesh.castShadow = true;
    var flagRivet = new THREE.Mesh(geoGuideWasher, matPolishedBrass);
    flagRivet.position.z = 0.20;
    safetyFlagGroup.add(safetyFlagMesh, flagRivet);
    boardGroup.add(safetyFlagGroup);

    // 7. 上部アーチ5連2層カットガラス琥珀蓄光珠バンク
    var resonanceOrbs = [];
    var orbBezelPts = [
      new THREE.Vector2(0.18, 0.0),
      new THREE.Vector2(0.29, 0.0),
      new THREE.Vector2(0.27, 0.08),
      new THREE.Vector2(0.20, 0.10),
      new THREE.Vector2(0.18, 0.04)
    ];
    var orbBezelGeo = new THREE.LatheGeometry(orbBezelPts, 28);
    orbBezelGeo.rotateX(Math.PI * 0.5);

    for (var ro = 0; ro < 5; ro++) {
      var angOrb = Math.PI * 0.72 - (ro / 4) * (Math.PI * 0.44);
      var ox = M.archCenterX + Math.cos(angOrb) * (M.archRadius + 0.36);
      var oy = M.archCenterY + Math.sin(angOrb) * (M.archRadius + 0.36);

      var bezel = new THREE.Mesh(orbBezelGeo, matPolishedBrass);
      bezel.position.set(ox, oy, 0.63);
      bezel.castShadow = true;
      boardGroup.add(bezel);

      var orbObj = createCutAmberOrbAssembly(1.0, false);
      orbObj.group.position.set(ox, oy, 0.70);
      boardGroup.add(orbObj.group);
      resonanceOrbs.push({ group: orbObj.group, mat: orbObj.coreMat, x: ox, y: oy });
    }

    // 8. 中央双葉ハネ門（wingGate：噛み合い真鍮扇形リンク座金＆赤銅軸ピン付き）
    var wingGateLeftGroup = new THREE.Group();
    var wingGateRightGroup = new THREE.Group();
    var wgGeo = buildTeardropFlipperGeometry(world.wingGate.wingLength, 0.16, 0.095, 0.20, 0.03);
    wgGeo.rotateZ(Math.PI);

    function buildSectorGearLink(isRight) {
      var sg = new THREE.Group();
      var sector = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.05, 18, 1, false, isRight ? Math.PI : 0, Math.PI), matPolishedBrass);
      sector.rotation.x = Math.PI * 0.5;
      sector.position.z = 0.02;
      sg.add(sector);
      for (var t = 0; t < 4; t++) {
        var ta = (isRight ? Math.PI * 1.15 : -Math.PI * 0.15) + (isRight ? 1 : 1) * (t - 1.5) * 0.24;
        var tooth = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.05), matPolishedBrass);
        tooth.position.set(Math.cos(ta) * 0.34, Math.sin(ta) * 0.34, 0.02);
        tooth.rotation.z = ta;
        sg.add(tooth);
      }
      var cPin = new THREE.Mesh(geoGuardCopperDome, matAntiqueCopper);
      cPin.scale.set(0.68, 0.68, 0.68);
      cPin.position.z = 0.04;
      sg.add(cPin);
      return sg;
    }

    var wgLeftMesh = new THREE.Mesh(wgGeo, matPolishedBrass);
    var wgRightMesh = new THREE.Mesh(wgGeo, matPolishedBrass);
    wgLeftMesh.castShadow = true;
    wgRightMesh.castShadow = true;
    wingGateLeftGroup.add(wgLeftMesh, buildSectorGearLink(false));
    wingGateRightGroup.add(wgRightMesh, buildSectorGearLink(true));
    wingGateLeftGroup.position.set(world.wingGate.pivotLeftX, world.wingGate.pivotY, 0.10);
    wingGateRightGroup.position.set(world.wingGate.pivotRightX, world.wingGate.pivotY, 0.10);
    boardGroup.add(wingGateLeftGroup, wingGateRightGroup);

    // 9. 左側ウォールナット部品トレイ箱（UV正規化済み＋無摩耗クッション羅紗）
    var chestGroup = new THREE.Group();
    chestGroup.position.set(-6.95, -0.85, -0.10);
    boardGroup.add(chestGroup);

    var chestShape = makeRoundedRectShape(-1.18, -5.85, 1.18, 5.65, 0.12);
    chestShape.holes.push(makeRoundedRectHolePath(-0.92, -5.55, 0.92, 5.35, 0.06));

    var chestWallGeo = new THREE.ExtrudeGeometry(chestShape, {
      depth: 0.56,
      bevelEnabled: true,
      bevelThickness: 0.07,
      bevelSize: 0.06,
      bevelSegments: 3
    });
    normalizeTriplanarUVs(chestWallGeo, 0.11);
    var chestWallMesh = new THREE.Mesh(chestWallGeo, matWalnutWood);
    chestWallMesh.castShadow = true;
    chestWallMesh.receiveShadow = true;
    chestGroup.add(chestWallMesh);

    var chestFloorShape = makeRoundedRectShape(-1.05, -5.7, 1.05, 5.5, 0.05);
    var chestFloorGeo = new THREE.ExtrudeGeometry(chestFloorShape, { depth: 0.14, bevelEnabled: false });
    chestFloorGeo.translate(0, 0, -0.12);
    normalizeTriplanarUVs(chestFloorGeo, 0.35);
    var chestFeltMesh = new THREE.Mesh(chestFloorGeo, matCushionFelt);
    chestFeltMesh.receiveShadow = true;
    chestGroup.add(chestFeltMesh);

    function makeChestLid(heightSpan) {
      var lShape = makeRoundedRectShape(-1.06, -heightSpan * 0.5, 1.06, heightSpan * 0.5, 0.08);
      var lGeo = new THREE.ExtrudeGeometry(lShape, {
        depth: 0.10,
        bevelEnabled: true,
        bevelThickness: 0.03,
        bevelSize: 0.03,
        bevelSegments: 2
      });
      normalizeTriplanarUVs(lGeo, 0.11);
      var lid = new THREE.Mesh(lGeo, matWalnutWood);
      lid.castShadow = true;
      var escutcheon = new THREE.Mesh(makeBeveledBoxGeo(0.52, 0.84, 0.03, 0.01), matPolishedBrass);
      escutcheon.position.set(0, 0, 0.12);
      var handle = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.038, 12, 24), matPolishedBrass);
      handle.position.set(0, 0, 0.16);
      lid.add(escutcheon, handle);
      return lid;
    }

    var upperChestLid = makeChestLid(5.8);
    upperChestLid.position.set(0, 0.85, 0.56);
    chestGroup.add(upperChestLid);

    var lowerChestLid = makeChestLid(3.6);
    lowerChestLid.position.set(0, -3.95, 0.56);
    chestGroup.add(lowerChestLid);

    // 10. 手前の天秤受け皿 ＋ 真鍮スパイラル樋レール＆排出トンネル口金
    var balanceGroup = new THREE.Group();
    balanceGroup.position.set(-2.95, -9.15, 0.15);
    boardGroup.add(balanceGroup);

    var balanceBaseCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.62, 0.16, 28), matPolishedBrass);
    balanceBaseCollar.rotation.x = Math.PI * 0.5;
    balanceBaseCollar.position.z = 0.04;
    balanceGroup.add(balanceBaseCollar);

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

    var bowlFeltLiner = new THREE.Mesh(new THREE.CircleGeometry(1.02, 32), matCushionFelt);
    bowlFeltLiner.position.z = 0.135;
    bowlFeltLiner.receiveShadow = true;
    collectorBowlPivot.add(bowlFeltLiner);

    var bowlRimMesh = new THREE.Mesh(new THREE.TorusGeometry(1.54, 0.075, 16, 44), matPolishedBrass);
    bowlRimMesh.position.z = 0.64;
    bowlRimMesh.castShadow = true;
    collectorBowlPivot.add(bowlRimMesh);

    var latchLeverMesh = buildBeveledRailMesh(-4.0, 2.2, -1.4, 0.1, 0.12, 0.14, matPolishedBrass);
    latchLeverMesh.position.z = 0.35;
    collectorBowlPivot.add(latchLeverMesh);

    var chutePts = [
      new THREE.Vector3(-1.4, -5.8, 0.25),
      new THREE.Vector3(-2.4, -7.1, 0.55),
      new THREE.Vector3(-2.95, -8.3, 0.95)
    ];
    var chuteRailGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(chutePts), 26, 0.068, 12, false);
    var chuteRailLeft = new THREE.Mesh(chuteRailGeo, matPolishedBrass);
    chuteRailLeft.position.x = -0.18;
    chuteRailLeft.castShadow = true;
    var chuteRailRight = new THREE.Mesh(chuteRailGeo, matPolishedBrass);
    chuteRailRight.position.x = 0.18;
    chuteRailRight.castShadow = true;
    boardGroup.add(chuteRailLeft, chuteRailRight);

    // 樋レール起点の真鍮排出アーチ口金
    var chuteHood = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.065, 12, 24, Math.PI), matPolishedBrass);
    chuteHood.position.set(-1.4, -5.78, 0.22);
    boardGroup.add(chuteHood);

    // 11. 左上木枠の3連段階レリーフ・メダリオン（24刻み真鍮座＋2層カット琥珀珠＋立体レリーフ）
    var stageMedallions = [];
    for (var sm = 0; sm < 3; sm++) {
      var mGroup = new THREE.Group();
      mGroup.position.set(-6.95, 6.25 - sm * 0.98, 0.42);

      var mBase = new THREE.Mesh(geoFlutedPedestal, matPolishedBrass);
      mBase.scale.setScalar(0.92);
      mBase.castShadow = true;
      mGroup.add(mBase);

      var mGemObj = createCutAmberOrbAssembly(0.76, false);
      mGemObj.group.position.set(-0.56, 0, 0.08);
      mGroup.add(mGemObj.group);

      if (sm === 0) {
        var rPin = new THREE.Mesh(geoGuideShaft, matPolishedBrass);
        rPin.scale.set(0.62, 0.62, 0.48);
        rPin.position.z = 0.11;
        mGroup.add(rPin);
      } else if (sm === 1) {
        var rWing = new THREE.Mesh(buildTeardropFlipperGeometry(0.42, 0.09, 0.05, 0.12, 0.02), matNickelSilver);
        rWing.position.set(-0.08, 0.16, 0.11);
        rWing.rotation.z = 0.55;
        var rPin2 = new THREE.Mesh(geoGuideShaft, matPolishedBrass);
        rPin2.scale.set(0.48, 0.48, 0.40);
        rPin2.position.set(0.14, 0.06, 0.11);
        mGroup.add(rWing, rPin2);
      } else {
        for (var rb = 0; rb < 4; rb++) {
          var miniBlade = new THREE.Mesh(buildRotorPaddleGeometry(0.28), matAntiqueCopper);
          miniBlade.scale.set(0.85, 0.85, 0.42);
          miniBlade.rotation.z = (rb * Math.PI) / 2 + 0.35;
          miniBlade.position.z = 0.11;
          mGroup.add(miniBlade);
        }
      }

      mGroup.userData = { hitType: 'STAGE_MEDALLION', stageIndex: sm };
      boardGroup.add(mGroup);
      stageMedallions.push({ group: mGroup, gemMat: mGemObj.coreMat, stageIndex: sm });
    }

    // 12. 左手前（x = -8.8, z = +6.2）の真鍮呼び鈴（暗褐色サドルレザー丸コースター＋段付き旋盤ウォールナット台座）
    var muteBellGroup = new THREE.Group();
    muteBellGroup.position.set(-8.8, 0.0, 6.2);
    scene.add(muteBellGroup);

    var bellAO = new THREE.Mesh(sharedGeo.aoDisc, matContactShadowAO);
    bellAO.rotation.x = -Math.PI * 0.5;
    bellAO.position.y = 0.008;
    bellAO.scale.set(2.5, 2.5, 1);
    muteBellGroup.add(bellAO);

    // サドルレザー丸コースター (半径 1.05, 厚 0.05)
    var coasterPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(1.05, 0.0),
      new THREE.Vector2(1.05, 0.036),
      new THREE.Vector2(1.01, 0.052),
      new THREE.Vector2(0.001, 0.052)
    ];
    var leatherCoaster = new THREE.Mesh(new THREE.LatheGeometry(coasterPts, 36), matSaddleLeather);
    leatherCoaster.receiveShadow = true;
    muteBellGroup.add(leatherCoaster);

    // 段付き旋盤ウォールナット台座
    var bellBasePts = [
      new THREE.Vector2(0.001, 0.05),
      new THREE.Vector2(0.84, 0.05),
      new THREE.Vector2(0.82, 0.12),
      new THREE.Vector2(0.72, 0.16),
      new THREE.Vector2(0.68, 0.25),
      new THREE.Vector2(0.001, 0.25)
    ];
    var bellBaseMesh = new THREE.Mesh(new THREE.LatheGeometry(bellBasePts, 32), matWalnutWood);
    bellBaseMesh.castShadow = true;
    bellBaseMesh.receiveShadow = true;
    muteBellGroup.add(bellBaseMesh);

    var bellDomePts = [
      new THREE.Vector2(0.62, 0.0),
      new THREE.Vector2(0.58, 0.22),
      new THREE.Vector2(0.42, 0.44),
      new THREE.Vector2(0.14, 0.54),
      new THREE.Vector2(0.08, 0.62),
      new THREE.Vector2(0.15, 0.68),
      new THREE.Vector2(0.12, 0.72),
      new THREE.Vector2(0.001, 0.73)
    ];
    var bellDomeMesh = new THREE.Mesh(new THREE.LatheGeometry(bellDomePts, 36), matPolishedBrass);
    bellDomeMesh.position.y = 0.26;
    bellDomeMesh.castShadow = true;
    muteBellGroup.add(bellDomeMesh);

    var bellDamperPivot = new THREE.Group();
    bellDamperPivot.position.set(-0.68, 0.28, 0);
    var damperPad = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.14, 22), matCushionFelt);
    damperPad.position.set(0.42, 0.46, 0);
    damperPad.rotation.z = -0.35;
    var damperPadCap = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.23, 0.04, 22), matPolishedBrass);
    damperPadCap.position.set(0.44, 0.52, 0);
    damperPadCap.rotation.z = -0.35;
    var damperRod = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.62, 12), matBluedSteel);
    damperRod.position.set(0.22, 0.26, 0);
    damperRod.rotation.z = -0.68;
    bellDamperPivot.add(damperRod, damperPad, damperPadCap);
    bellDamperPivot.rotation.z = 0.62;
    muteBellGroup.add(bellDamperPivot);

    // 外枠アーチ・左右フレームの真鍮飾り鋲（98インスタンス・専用クローンマテリアル使用）
    var dummy = new THREE.Object3D();
    var studCount = 98;
    var brassStudsInst = new THREE.InstancedMesh(sharedGeo.stud, matPolishedBrassInst, studCount);
    brassStudsInst.castShadow = true;
    var sIdx = 0;
    for (var sa = 0; sa < 56; sa++) {
      var angS = (sa / 55) * Math.PI;
      dummy.position.set(
        M.archCenterX + Math.cos(angS) * (M.archRadius + 0.18),
        M.archCenterY + Math.sin(angS) * (M.archRadius + 0.18),
        0.63
      );
      dummy.rotation.set(0, 0, detHash(sa, 3) * 6.28);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      brassStudsInst.setMatrixAt(sIdx++, dummy.matrix);
    }
    for (var sl = 0; sl < 21; sl++) {
      dummy.position.set(M.leftX - 0.18, M.bottomY + sl * 0.48, 0.63);
      dummy.rotation.set(0, 0, detHash(sl, 7) * 6.28);
      dummy.updateMatrix();
      brassStudsInst.setMatrixAt(sIdx++, dummy.matrix);
    }
    for (var sr = 0; sr < 21; sr++) {
      dummy.position.set(M.outerRightX + 0.18, M.bottomY + sr * 0.48, 0.63);
      dummy.rotation.set(0, 0, detHash(sr, 11) * 6.28);
      dummy.updateMatrix();
      brassStudsInst.setMatrixAt(sIdx++, dummy.matrix);
    }
    brassStudsInst.instanceMatrix.needsUpdate = true;
    boardGroup.add(brassStudsInst);

    // =========================================================================
    // 盤面ギミック（役割別5種ピン・複合ハネ・風車・4層貫通ポケット井戸）の動的構築
    // =========================================================================
    var stageContentGroup = new THREE.Group();
    boardGroup.add(stageContentGroup);

    var fixedPinViews = [];
    var fixedFlipperViews = [];
    var fixedRotorViews = [];
    var movableViews = [];
    var pocketViews = [];
    var interactiveTargets = [];

    function makeAOQuad(size, mat) {
      var m = new THREE.Mesh(sharedGeo.aoDisc, mat || matContactShadowAO);
      m.scale.set(size, size, 1);
      m.position.z = 0.006;
      return m;
    }

    // 役割に応じた固定ピン3Dアセンブリ生成（① guide / ② bumper / ③ king / ④ guard）
    function createFixedPinAssembly(fp, role, index) {
      var g = new THREE.Group();
      g.position.set(fp.x, fp.y, 0);

      var ringRef = null;
      var gemMatRef = null;

      if (role === 'guide') {
        var washer = new THREE.Mesh(geoGuideWasher, matBluedSteel);
        washer.receiveShadow = true;
        var shaft = new THREE.Mesh(geoGuideShaft, matPolishedBrass);
        shaft.castShadow = true;
        shaft.receiveShadow = true;
        g.add(washer, shaft);
      } else if (role === 'king') {
        var tower = new THREE.Mesh(geoKingTower, matPolishedBrass);
        tower.castShadow = true;
        tower.receiveShadow = true;
        var collar = new THREE.Mesh(geoKingCopperCollar, matAntiqueCopper);
        collar.position.z = 0.43;
        collar.castShadow = true;

        var cabCoreMat = matAmberFilamentTemplate.clone();
        cabCoreMat.emissiveIntensity = 0.08;
        var cabCore = new THREE.Mesh(geoKingCabochonCore, cabCoreMat);
        cabCore.position.z = 0.785;
        var cabShell = new THREE.Mesh(geoKingCabochonOuter, matCutAmberShell);
        cabShell.position.z = 0.785;
        cabShell.castShadow = true;

        g.add(tower, collar, cabCore, cabShell);
        for (var cl = 0; cl < 4; cl++) {
          var ca = (cl / 4) * Math.PI * 2 + Math.PI * 0.25;
          var prong = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.032, 0.11), matPolishedBrass);
          prong.position.set(Math.cos(ca) * 0.12, Math.sin(ca) * 0.12, 0.76);
          prong.rotation.z = ca;
          g.add(prong);
        }
        gemMatRef = cabCoreMat;
      } else if (role === 'guard') {
        var gBase = new THREE.Mesh(geoGuardSteelBase, matBluedSteel);
        gBase.castShadow = true;
        gBase.receiveShadow = true;
        var gHex = new THREE.Mesh(geoGuardHexCollar, matBluedSteel);
        gHex.position.z = 0.13;
        var gDome = new THREE.Mesh(geoGuardCopperDome, matAntiqueCopper);
        gDome.castShadow = true;
        gDome.receiveShadow = true;
        g.add(gBase, gHex, gDome);
      } else {
        // 'bumper'（中段加硫黒ゴムOリング付きバンパーピン）
        var bCore = new THREE.Mesh(geoBumperCore, matPolishedBrass);
        bCore.castShadow = true;
        bCore.receiveShadow = true;
        var bRing = new THREE.Mesh(geoBumperRubberRing, matVulcanizedRubber);
        bRing.position.z = 0.22;
        bRing.castShadow = true;
        var bCap = new THREE.Mesh(geoBumperCopperCap, matAntiqueCopper);
        bCap.castShadow = true;
        var bSlot = new THREE.Mesh(geoScrewSlotBar, matBluedSteel);
        bSlot.position.z = 0.612;
        g.add(bCore, bRing, bCap, bSlot);
        ringRef = bRing;
      }

      // 複製感の完全排除：決定論的ハッシュによる軸回り回転と手打ち公差の微傾き (±0.009 rad)
      var h0 = detHash(index, 19);
      var h1 = detHash(index, 37);
      var h2 = detHash(index, 53);
      var baseRotX = (h1 - 0.5) * 0.018;
      var baseRotY = (h2 - 0.5) * 0.018;
      g.rotation.set(baseRotX, baseRotY, h0 * Math.PI * 2);

      return {
        group: g,
        data: fp,
        role: role,
        rubberRing: ringRef,
        gemMat: gemMatRef,
        baseX: fp.x,
        baseY: fp.y,
        phase: h0 * 6.28
      };
    }

    // ⑤ 可動ノブピン3Dアセンブリ（24刻み真鍮台座＋緑羅紗＋洋白大径ノブ＋ウォールナット丸象嵌）
    function createMovablePinAssembly(mg) {
      var mpG = new THREE.Group();
      mpG.position.set(mg.x, mg.y, 0);

      var mpAO = makeAOQuad(1.12);
      mpG.add(mpAO);

      var pedM = new THREE.Mesh(geoFlutedPedestal, matPolishedBrass);
      pedM.castShadow = true;
      pedM.receiveShadow = true;
      mpG.add(pedM);

      var padM = new THREE.Mesh(sharedGeo.pedestalFelt, matCushionFelt);
      padM.position.z = 0.115;
      mpG.add(padM);

      var knobM = new THREE.Mesh(geoMovableNickelKnob, matNickelSilver);
      knobM.castShadow = true;
      knobM.receiveShadow = true;
      mpG.add(knobM);

      var inlayM = new THREE.Mesh(geoWalnutInlayDisc, matWalnutWood);
      inlayM.castShadow = true;
      mpG.add(inlayM);

      return { root: mpG, ao: mpAO, data: mg };
    }

    // 固定ハネ（ウォールナット翼＋外周真鍮バンパー帯＋黒鋼ワッシャー＋マイナス軸ネジ）
    // 可動ハネ（刻み真鍮台座＋洋白翼＋ウォールナット象嵌リブ＋洋白ローレット軸キャップ）
    function createFlipperAssembly(fData, isMovable) {
      var rootG = new THREE.Group();
      rootG.position.set(fData.x, fData.y, 0);

      var ao = makeAOQuad(isMovable ? 1.18 : 0.80);
      rootG.add(ao);

      if (isMovable) {
        var ped = new THREE.Mesh(geoFlutedPedestal, matPolishedBrass);
        ped.castShadow = true;
        ped.receiveShadow = true;
        rootG.add(ped);
        var feltPad = new THREE.Mesh(sharedGeo.pedestalFelt, matCushionFelt);
        feltPad.position.z = 0.115;
        rootG.add(feltPad);
      }

      var pivotG = new THREE.Group();
      pivotG.position.z = isMovable ? 0.13 : 0.03;

      var bladeGeo = buildTeardropFlipperGeometry(fData.length, fData.rootRadius, fData.tipRadius);
      var bladeMesh = new THREE.Mesh(bladeGeo, isMovable ? matNickelSilver : matWalnutWood);
      bladeMesh.castShadow = true;
      bladeMesh.receiveShadow = true;
      pivotG.add(bladeMesh);

      if (isMovable) {
        // 中央ウォールナット象嵌リブ ＋ 洋白ローレット軸キャップ
        var inlayGeo = buildTeardropFlipperGeometry(fData.length * 0.72, fData.rootRadius * 0.42, fData.tipRadius * 0.36, 0.05, 0.012);
        var inlayRib = new THREE.Mesh(inlayGeo, matWalnutWood);
        inlayRib.position.z = 0.23;
        pivotG.add(inlayRib);

        var nCap = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.16, 0.09, 28), matNickelSilver);
        nCap.rotation.x = Math.PI * 0.5;
        nCap.position.z = 0.29;
        pivotG.add(nCap);
      } else {
        // 外周真鍮バンパー帯 ＋ 黒染め鋼ワッシャー ＋ マイナス溝真鍮ネジ
        var rimGeo = buildTeardropRimBandGeometry(fData.length, fData.rootRadius, fData.tipRadius);
        var rimBand = new THREE.Mesh(rimGeo, matPolishedBrass);
        rimBand.castShadow = true;
        pivotG.add(rimBand);

        var washer = new THREE.Mesh(geoGuideWasher, matBluedSteel);
        washer.scale.set(0.92, 0.92, 1.2);
        washer.position.z = 0.255;
        var screwCap = new THREE.Mesh(sharedGeo.stud, matPolishedBrass);
        screwCap.scale.set(1.75, 1.75, 1.4);
        screwCap.position.z = 0.27;
        var slot = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.022, 0.022), matBluedSteel);
        slot.position.z = 0.47;
        pivotG.add(washer, screwCap, slot);
      }

      rootG.add(pivotG);
      return { root: rootG, pivot: pivotG, ao: ao, data: fData };
    }

    // 風車ローター（固定：赤銅パドル＋黒鋼＆真鍮多段ハブ ／ 可動：刻み真鍮台座＋洋白パドル＋ウォールナット天面象嵌）
    function createRotorAssembly(rData, isMovable) {
      var rootG = new THREE.Group();
      rootG.position.set(rData.x, rData.y, 0);

      var ao = makeAOQuad(isMovable ? 1.35 : 1.22);
      rootG.add(ao);

      if (isMovable) {
        var ped = new THREE.Mesh(geoFlutedPedestal, matPolishedBrass);
        ped.scale.set(1.12, 1.12, 1.0);
        ped.castShadow = true;
        ped.receiveShadow = true;
        rootG.add(ped);
        var feltPad = new THREE.Mesh(sharedGeo.pedestalFelt, matCushionFelt);
        feltPad.position.z = 0.115;
        rootG.add(feltPad);
      } else {
        var fixedFlange = new THREE.Mesh(geoGuideWasher, matBluedSteel);
        fixedFlange.scale.set(1.75, 1.75, 1.4);
        rootG.add(fixedFlange);
      }

      var spinG = new THREE.Group();
      spinG.position.z = isMovable ? 0.13 : 0.03;

      var hubMesh = new THREE.Mesh(sharedGeo.rotorHub, isMovable ? matNickelSilver : matPolishedBrass);
      hubMesh.castShadow = true;
      spinG.add(hubMesh);

      if (isMovable) {
        var topInlay = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.04, 24), matWalnutWood);
        topInlay.rotation.x = Math.PI * 0.5;
        topInlay.position.z = 0.55;
        spinG.add(topInlay);
      }

      var paddleGeo = buildRotorPaddleGeometry(rData.bladeLength);
      var count = rData.bladeCount || 4;
      for (var k = 0; k < count; k++) {
        var blade = new THREE.Mesh(paddleGeo, isMovable ? matNickelSilver : matAntiqueCopper);
        blade.rotation.z = (k * Math.PI * 2) / count;
        blade.position.z = 0.08;
        blade.castShadow = true;
        blade.receiveShadow = true;
        spinG.add(blade);
      }

      rootG.add(spinG);
      return { root: rootG, spin: spinG, ao: ao, data: rData };
    }

    // 4層立体ポケット井戸（総深さ 1.10: z = +0.22 〜 -0.88、平面黒丸廃止）
    function createDeepPocketWellAssembly(pk) {
      var pkG = new THREE.Group();
      pkG.position.set(pk.x, pk.y, 0);

      // リム外縁の柔らかい接触影リング（ハードエッジ黒帯を出さず自然にフェルト摩耗マップへ馴染ませる）
      var rimAOGeo = new THREE.RingGeometry(pk.radius * 1.12, pk.radius * 1.42, 40);
      var rimAOMat = new THREE.MeshBasicMaterial({
        color: 0x030906,
        transparent: true,
        opacity: 0.22,
        depthWrite: false
      });
      var rimAO = new THREE.Mesh(rimAOGeo, rimAOMat);
      rimAO.position.z = 0.004;
      pkG.add(rimAO);

      // 第1層：面取り旋盤真鍮ファンネルリム (z = -0.03 〜 +0.22)
      var funnelRim = new THREE.Mesh(buildPocketFunnelRimGeometry(pk.radius), matPolishedBrass);
      funnelRim.castShadow = true;
      funnelRim.receiveShadow = true;
      pkG.add(funnelRim);

      // 中央主役ポケットのみ：赤銅装飾外輪 (r * 1.28) ＋ 4点リベット
      if (pk.hasWingGate) {
        var copperOuter = new THREE.Mesh(buildPocketCopperCollarGeometry(pk.radius), matAntiqueCopper);
        copperOuter.castShadow = true;
        copperOuter.receiveShadow = true;
        pkG.add(copperOuter);
        for (var rv = 0; rv < 4; rv++) {
          var ra = (rv / 4) * Math.PI * 2 + Math.PI * 0.25;
          var riv = new THREE.Mesh(sharedGeo.stud, matPolishedBrass);
          riv.scale.setScalar(0.65);
          riv.position.set(Math.cos(ra) * pk.radius * 1.21, Math.sin(ra) * pk.radius * 1.21, 0.07);
          pkG.add(riv);
        }
      }

      // 第2層：貫通盤面厚みの断面を見せる木口ウォールナット内筒壁 (z = -0.44 〜 -0.01, 内向き法線 BackSide)
      var woodWallGeo = new THREE.CylinderGeometry(pk.radius * 0.88, pk.radius * 0.85, 0.44, 44, 1, true);
      woodWallGeo.rotateX(Math.PI * 0.5);
      normalizeTriplanarUVs(woodWallGeo, 0.42);
      var woodWallMesh = new THREE.Mesh(woodWallGeo, matPocketInnerWalnut);
      woodWallMesh.position.z = -0.22;
      woodWallMesh.receiveShadow = true;
      pkG.add(woodWallMesh);

      // 第3層：深部シュート受けカップ＆暗転傾斜底 (z = -0.42 〜 -0.88, #181a20 → #020305) ＋ 手前横穴排出口
      var deepSleeveMesh = new THREE.Mesh(buildPocketDeepSleeveGeometry(pk.radius), matPocketDeepFunnel);
      deepSleeveMesh.receiveShadow = true;
      pkG.add(deepSleeveMesh);

      var sideExitTunnel = new THREE.Mesh(
        new THREE.CylinderGeometry(pk.radius * 0.34, pk.radius * 0.34, 0.42, 18),
        matAbyssBlack
      );
      sideExitTunnel.position.set(0, -pk.radius * 0.58, -0.66);
      pkG.add(sideExitTunnel);

      // 第4層：過負荷閉鎖用赤銅アイリスシャッター蓋 (z = +0.08)
      var shutterGroup = createIrisShutterAssembly(pk.radius);
      shutterGroup.scale.set(0.001, 0.001, 1);
      shutterGroup.visible = false;
      pkG.add(shutterGroup);

      return { group: pkG, shutter: shutterGroup, data: pk };
    }

    function lookupPinVisualRole(stageTable, pinData) {
      if (stageTable && stageTable.fixedElements) {
        for (var i = 0; i < stageTable.fixedElements.length; i++) {
          var fe = stageTable.fixedElements[i];
          if (fe.id === pinData.id && fe.visualRole) {
            return fe.visualRole;
          }
        }
      }
      if (pinData.radius >= 0.195) return 'king';
      if (pinData.y > 4.2) return 'guide';
      if (pinData.y < -1.0) return 'guard';
      return 'bumper';
    }

    function rebuildStageMeshes() {
      var curStageTable = world.stageTables[world.currentStageIndex] || world.stageTables[0];
      updateBoardBedForStage(curStageTable);

      while (stageContentGroup.children.length > 0) {
        stageContentGroup.remove(stageContentGroup.children[0]);
      }
      fixedPinViews = [];
      fixedFlipperViews = [];
      fixedRotorViews = [];
      movableViews = [];
      pocketViews = [];
      interactiveTargets = [];

      // 1. 役割別4種の固定ピン ＋ 接触影 InstancedMesh
      if (world.fixedPins.length > 0) {
        var fpAOInst = new THREE.InstancedMesh(sharedGeo.aoDisc, matContactShadowAOInst, world.fixedPins.length);
        for (var i = 0; i < world.fixedPins.length; i++) {
          var fp = world.fixedPins[i];
          var role = lookupPinVisualRole(curStageTable, fp);
          var pView = createFixedPinAssembly(fp, role, i);
          stageContentGroup.add(pView.group);
          fixedPinViews.push(pView);

          var aoS = role === 'king' ? 0.88 : (role === 'guard' ? 0.76 : 0.70);
          dummy.position.set(fp.x, fp.y, 0.006);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(aoS, aoS, 1);
          dummy.updateMatrix();
          fpAOInst.setMatrixAt(i, dummy.matrix);
        }
        fpAOInst.instanceMatrix.needsUpdate = true;
        stageContentGroup.add(fpAOInst);
      }

      // 2. 固定ハネ
      for (var fi = 0; fi < world.fixedFlippers.length; fi++) {
        var ff = world.fixedFlippers[fi];
        var fView = createFlipperAssembly(ff, false);
        fView.root.userData = { hitType: 'FIXED_FLIPPER', gimmickId: ff.id };
        stageContentGroup.add(fView.root);
        fixedFlipperViews.push(fView);
        interactiveTargets.push(fView.root);
      }

      // 3. 固定ローター
      for (var ri = 0; ri < world.fixedRotors.length; ri++) {
        var fr = world.fixedRotors[ri];
        var rView = createRotorAssembly(fr, false);
        stageContentGroup.add(rView.root);
        fixedRotorViews.push(rView);
      }

      // 4. 4層立体貫通ポケット井戸
      for (var pi = 0; pi < world.pockets.length; pi++) {
        var pk = world.pockets[pi];
        var pkView = createDeepPocketWellAssembly(pk);
        stageContentGroup.add(pkView.group);
        pocketViews.push(pkView);
      }

      // 5. 可動ギミック（洋白ノブ＆ウォールナット象嵌で意匠統一）
      for (var mi = 0; mi < world.movableGimmicks.length; mi++) {
        var mg = world.movableGimmicks[mi];
        var mView = null;
        if (mg.type === 'pin') {
          mView = createMovablePinAssembly(mg);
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

      // ステージ切替メダリオン・プランジャー・セーフティレバー・ミュート鈴のみをヒット対象に登録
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

    // ドラッグ配置中のガイドハローリング（洋白＆真鍮二重リング）
    var placementHaloMesh = new THREE.Group();
    var haloOuter = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.036, 12, 40), matNickelSilver);
    var haloInner = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.022, 10, 36), matPolishedBrass);
    placementHaloMesh.add(haloOuter, haloInner);
    placementHaloMesh.position.z = 0.05;
    placementHaloMesh.visible = false;
    boardGroup.add(placementHaloMesh);

    // 発射待機ボール ＋ 走行中2層吹きガラスボールプール ＋ 受け皿蓄積ボール ＋ 連鎖光粒エフェクト
    var standbyBallMesh = createGlassMarbleAssembly('cobalt');
    boardGroup.add(standbyBallMesh);

    var standbyBallAO = makeAOQuad(0.82, matMarbleShadowAO);
    boardGroup.add(standbyBallAO);

    var activeBallMap = {};
    var storedBallMeshes = [];
    var rollingChuteMarbles = [];
    var sparkPulses = [];

    function syncStoredBowlMarbles() {
      var list = world.collectorTray.storedBalls;
      while (storedBallMeshes.length < list.length) {
        var sb = list[storedBallMeshes.length];
        var m = createGlassMarbleAssembly('cobalt');
        m.position.set(sb.localX * 0.72, sb.localZ * 0.72, 0.30 + sb.localY * 0.55);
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
      var m = createGlassMarbleAssembly('cobalt');
      boardGroup.add(m);
      rollingChuteMarbles.push({
        mesh: m,
        t: 0,
        holeX: startX,
        holeY: startY,
        p0: new THREE.Vector3(-1.4, -5.8, 0.32),
        p1: new THREE.Vector3(-2.4, -7.1, 0.62),
        p2: new THREE.Vector3(-2.95, -8.85, 1.18)
      });
    }

    function spawnResonanceSpark(fromX, fromY) {
      var litIdx = clampIndex(world.resonanceArch.litBeads - 1, 0, resonanceOrbs.length - 1);
      var targetOrb = resonanceOrbs[litIdx];
      var spMat = matAmberFilamentTemplate.clone();
      spMat.emissiveIntensity = 1.9;
      var sp = new THREE.Mesh(new THREE.IcosahedronGeometry(0.10, 0), spMat);
      boardGroup.add(sp);
      sparkPulses.push({
        mesh: sp,
        mat: spMat,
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
    // 透視投影カメラの初期フレーミング最適化（Section 4.5）＆ 操作連動遠近制御
    // =========================================================================
    var camState = {
      azimuth: 0.04,
      elevation: 0.50,
      targetAzimuth: 0.04,
      targetElevation: 0.50,
      lookOffset: new THREE.Vector3(0, 0, 0),
      targetLookOffset: new THREE.Vector3(0, 0, 0),
      distanceOffset: 0
    };

    function updatePerspectiveCamera(dt) {
      var aspect = window.innerWidth / Math.max(1, window.innerHeight);
      var baseDist = aspect < 1.0
        ? 28.5 / Math.max(0.58, aspect * 0.92)
        : (aspect < 1.35 ? 25.2 : 23.6);

      var modeElevBias = 0;
      var modeAzimBias = 0;
      var modeDistBias = 0;

      if (pointerState.mode === 'PLUNGER' && world.plungerPull > 0.02) {
        modeAzimBias = 0.14 * world.plungerPull;
        modeElevBias = -0.10 * world.plungerPull;
        modeDistBias = -2.2 * world.plungerPull;
        camState.targetLookOffset.set(1.4 * world.plungerPull, -0.8 * world.plungerPull, 0.7 * world.plungerPull);
      } else if (pointerState.mode === 'GIMMICK') {
        modeElevBias = 0.14;
        modeDistBias = -0.8;
        camState.targetLookOffset.set(-0.5, 0.2, 0);
      } else if (world.balls.length > 0) {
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
      var elev = Math.max(0.32, Math.min(1.08, camState.elevation));
      var azim = Math.max(-0.72, Math.min(0.72, camState.azimuth));

      var anchorX = -0.35 + camState.lookOffset.x;
      var anchorY = 2.88 + camState.lookOffset.y;
      var anchorZ = 1.75 + camState.lookOffset.z;

      camera.position.set(
        anchorX + r * Math.cos(elev) * Math.sin(azim),
        anchorY + r * Math.sin(elev),
        anchorZ + r * Math.cos(elev) * Math.cos(azim)
      );
      camera.lookAt(anchorX, anchorY, anchorZ);
    }

    // =========================================================================
    // タップ＆ドラッグ入力制御（Raycaster ＋ 盤面平面投影：既存レスポンス完全維持）
    // =========================================================================
    var raycaster = new THREE.Raycaster();
    var pointerNDC = new THREE.Vector2();
    var boardMathPlane = new THREE.Plane();
    var planeNormalWorld = new THREE.Vector3();
    var planePointWorld = new THREE.Vector3();
    var intersectWorldPt = new THREE.Vector3();
    var AXIS_X = new THREE.Vector3(1, 0, 0);
    var AXIS_Y = new THREE.Vector3(0, 1, 0);

    var pointerState = {
      active: false,
      pointerId: null,
      mode: 'NONE',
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

      if (boardPt && boardPt.x > M.dividerX - 0.1 && boardPt.y < -3.2) {
        pointerState.mode = 'PLUNGER';
        container.classList.add('dragging');
        return;
      }

      if (world.boardStatus === 'OVERLOAD_LOCKED' && boardPt && boardPt.x < -3.8 && boardPt.y > 1.8) {
        pointerState.mode = 'TAP_TARGET';
        pointerState.tapCandidateType = 'SAFETY_FLAG';
        return;
      }

      container.classList.add('dragging');
    }

    function onPointerMove(e) {
      if (!pointerState.active) {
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
            placementHaloMesh.position.set(res.x, res.y, 0.05);
          }
        }
      } else if (pointerState.mode === 'CAMERA_ORBIT') {
        camState.targetAzimuth = Math.max(-0.65, Math.min(0.65, camState.targetAzimuth - dx * 0.0055));
        camState.targetElevation = Math.max(0.32, Math.min(1.08, camState.targetElevation + dy * 0.0048));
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

      if (world.ballInShooter && pull === 0 && world.balls.length === 0 && world.boardStatus === 'READY') {
        plungerGroup.position.y += Math.sin(elapsedSec * 3.1) * 0.045;
      }

      // 5連多面カット張力プリズムの点灯同期（未点灯時 0.03）
      for (var tp = 0; tp < tensionPrisms.length; tp++) {
        var thresh = (tp + 1) * 0.185;
        var activeP = pull >= thresh;
        var prism = tensionPrisms[tp];
        var targetEmissive = activeP ? (prism.isOver && pull > 0.88 ? 2.25 : 1.45) : 0.03;
        prism.mat.emissiveIntensity += (targetEmissive - prism.mat.emissiveIntensity) * Math.min(1, dt * 14);
      }

      // 2. 逆止フラップ＆双葉ハネ門の回転同期
      oneWayFlapGroup.rotation.z = -world.oneWayFlap.angle;
      wingGateLeftGroup.rotation.z = world.wingGate.leftAngle;
      wingGateRightGroup.rotation.z = world.wingGate.rightAngle;

      // 3. 上部赤銅リリーフダンパー＆過負荷セーフティレバー＆アイリスシャッター同期（通常時赤銅発光は 0.0）
      damperGroup.scale.setScalar(1.0 - world.reliefDamper.compression * 0.16);
      var targetFlagRot = world.safetyFlagTripped
        ? (0.18 + Math.sin(elapsedSec * 9.0) * 0.06)
        : 1.48;
      safetyFlagGroup.rotation.z += (targetFlagRot - safetyFlagGroup.rotation.z) * Math.min(1, dt * 12);
      matAntiqueCopper.emissiveIntensity = world.safetyFlagTripped
        ? (0.55 + 0.35 * Math.sin(elapsedSec * 7.5))
        : 0.0;

      for (var pki = 0; pki < pocketViews.length; pki++) {
        var pkv = pocketViews[pki];
        if (world.pocketsSealed) {
          pkv.shutter.visible = true;
          var sLerp = Math.min(1, pkv.shutter.scale.x + dt * 8);
          pkv.shutter.scale.set(sLerp, sLerp, 1);
          pkv.shutter.rotation.z = (1.0 - sLerp) * 1.1;
        } else {
          var sDown = Math.max(0.001, pkv.shutter.scale.x - dt * 8);
          pkv.shutter.scale.set(sDown, sDown, 1);
          pkv.shutter.rotation.z = (1.0 - sDown) * 1.1;
          if (sDown <= 0.01) pkv.shutter.visible = false;
        }
      }

      // 4. 上部5連2層琥珀蓄光珠バンクの発光同期（未点灯時 0.03、点灯時内部核から高輝度発光）
      for (var ro = 0; ro < resonanceOrbs.length; ro++) {
        var isLit = ro < world.resonanceArch.litBeads;
        var orbTarget = isLit ? (1.85 + 0.35 * Math.sin(elapsedSec * 4.5 + ro)) : 0.03;
        resonanceOrbs[ro].mat.emissiveIntensity += (orbTarget - resonanceOrbs[ro].mat.emissiveIntensity) * Math.min(1, dt * 10);
      }
      archGlowLight.intensity = 0.22 + world.resonanceArch.litBeads * 0.26;

      // 5. 固定ピンの衝突微振動・バンパーゴム圧縮・親ピン宝珠微発光同期
      for (var fpi = 0; fpi < fixedPinViews.length; fpi++) {
        var fpv = fixedPinViews[fpi];
        var hg = fpv.data.hitGlow || 0;
        if (hg > 0.005) {
          var vib = Math.sin(elapsedSec * 58.0 + fpv.phase) * 0.015 * hg;
          fpv.group.position.x = fpv.baseX + vib;
          fpv.group.position.y = fpv.baseY - vib * 0.7;
          if (fpv.rubberRing) {
            var rComp = 1.0 - hg * 0.11;
            fpv.rubberRing.scale.set(rComp, rComp, 1.0 + hg * 0.14);
          }
          if (fpv.gemMat) {
            fpv.gemMat.emissiveIntensity = 0.08 + hg * 1.85;
          }
        } else {
          fpv.group.position.x = fpv.baseX;
          fpv.group.position.y = fpv.baseY;
          if (fpv.rubberRing) fpv.rubberRing.scale.set(1, 1, 1);
          if (fpv.gemMat) fpv.gemMat.emissiveIntensity = 0.08;
        }
      }

      // 6. 固定・可動ギミックの位置・角速度・持ち上げ影同期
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
          var aoScale = isDraggingThis ? 1.38 : 1.12;
          mv.ao.scale.set(aoScale, aoScale, 1);
          mv.ao.position.z = 0.006 - mv.root.position.z * 0.65;
        }
        if (mv.pivot) mv.pivot.rotation.z = mv.data.angle;
        if (mv.spin) mv.spin.rotation.z = mv.data.angle;
      }

      // 7. 左側部品箱のスライド蓋＆段階メダリオン発光同期
      var upperTargetX = world.supplyChest.upperLidOpen ? -2.35 : 0.0;
      var lowerTargetX = world.supplyChest.lowerLidOpen ? -2.35 : 0.0;
      upperChestLid.position.x += (upperTargetX - upperChestLid.position.x) * Math.min(1, dt * 5.5);
      lowerChestLid.position.x += (lowerTargetX - lowerChestLid.position.x) * Math.min(1, dt * 5.5);

      for (var smi = 0; smi < stageMedallions.length; smi++) {
        var med = stageMedallions[smi];
        var isCurrent = world.currentStageIndex === med.stageIndex;
        var isUnlocked = med.stageIndex <= world.maxUnlockedStageIndex;
        med.gemMat.emissiveIntensity = isCurrent ? 1.75 : (isUnlocked ? 0.45 : 0.03);
        med.group.scale.setScalar(isCurrent ? 1.08 : 0.96);
      }

      // 8. 発射待機2層吹きガラス玉＆走行中ボール群（内部ツイスト渦自転＋主光源逆方向 (-0.04,-0.05) コースティクス影）
      if (world.ballInShooter) {
        standbyBallMesh.visible = true;
        standbyBallAO.visible = true;
        var sbY = plungerGroup.position.y + M.ballRadius + 0.16;
        standbyBallMesh.position.set(M.shooterCenterX, sbY, M.ballRadius);
        standbyBallAO.position.set(M.shooterCenterX - 0.04, sbY - 0.05, 0.008);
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
          var bm = createGlassMarbleAssembly('cobalt');
          var bao = makeAOQuad(0.84, matMarbleShadowAO);
          boardGroup.add(bm);
          boardGroup.add(bao);
          entry = { mesh: bm, ao: bao };
          activeBallMap[b.id] = entry;
        }
        // ポケット中心へ吸い込まれる直前やドレイン開口上では自然に穴へ沈み込むZオフセットを加味
        var ballZ = b.radius;
        if (b.y < -7.15 && b.x > -1.75 && b.x < 1.55) {
          ballZ = b.radius - Math.min(0.45, (-7.15 - b.y) * 0.65);
        }
        entry.mesh.position.set(b.x, b.y, ballZ);
        entry.mesh.rotateOnWorldAxis(AXIS_X, b.spinX * dt * 0.5);
        entry.mesh.rotateOnWorldAxis(AXIS_Y, b.spinY * dt * 0.5);
        entry.ao.position.set(b.x - 0.04, b.y - 0.05, 0.008);
        entry.ao.visible = ballZ > 0.12;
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

      // 9. 入賞ポケット吸い込み → 地下シュート → 真鍮樋レール → 天秤受け皿への合流アニメーション
      for (var ci = rollingChuteMarbles.length - 1; ci >= 0; ci--) {
        var cm = rollingChuteMarbles[ci];
        cm.t += dt * 2.1;
        if (cm.t >= 1.0) {
          boardGroup.remove(cm.mesh);
          rollingChuteMarbles.splice(ci, 1);
          syncStoredBowlMarbles();
        } else if (cm.t < 0.24) {
          // 最初の24%でポケット穴の深部井戸へ実際に落ち込む
          var dropT = cm.t / 0.24;
          cm.mesh.visible = true;
          cm.mesh.position.set(cm.holeX, cm.holeY - dropT * 0.12, 0.24 - dropT * 0.78);
          cm.mesh.rotation.x += dt * 10;
        } else if (cm.t < 0.32) {
          // 盤面裏の地下シュート通過中
          cm.mesh.visible = false;
        } else {
          // 手前下部の真鍮排出アーチから現れ、2本の真鍮樋レール上を転がって天秤受け皿へ落下
          cm.mesh.visible = true;
          var railT = (cm.t - 0.32) / 0.68;
          var u = 1 - railT;
          cm.mesh.position.set(
            u * u * cm.p0.x + 2 * u * railT * cm.p1.x + railT * railT * cm.p2.x,
            u * u * cm.p0.y + 2 * u * railT * cm.p1.y + railT * railT * cm.p2.y,
            u * u * cm.p0.z + 2 * u * railT * cm.p1.z + railT * railT * cm.p2.z
          );
          cm.mesh.rotation.x += dt * 12;
          cm.mesh.rotation.y += dt * 8;
        }
      }
      if (rollingChuteMarbles.length === 0) {
        syncStoredBowlMarbles();
      }

      var targetBowlZ = 0.95 - world.collectorTray.sinkDepth * 0.55;
      collectorBowlPivot.position.z += (targetBowlZ - collectorBowlPivot.position.z) * Math.min(1, dt * 7);
      balanceBaseSpring.position.z = collectorBowlPivot.position.z;
      balanceBaseSpring.scale.set(1, Math.max(0.42, collectorBowlPivot.position.z / 0.95), 1);

      // 10. 連鎖光粒パルス更新
      for (var si = sparkPulses.length - 1; si >= 0; si--) {
        var spk = sparkPulses[si];
        spk.t += dt * 3.2;
        if (spk.t >= 1.0) {
          boardGroup.remove(spk.mesh);
          if (spk.mat) spk.mat.dispose();
          sparkPulses.splice(si, 1);
        } else {
          var st = spk.t;
          spk.mesh.position.set(
            spk.x0 + (spk.x1 - spk.x0) * st,
            spk.y0 + (spk.y1 - spk.y0) * st,
            0.35 + Math.sin(st * Math.PI) * 0.75
          );
          spk.mesh.rotation.x += dt * 8;
          spk.mesh.rotation.y += dt * 11;
        }
      }
    }

    function onResize() {
      var w = Math.max(1, window.innerWidth);
      var h = Math.max(1, window.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    }
    window.addEventListener('resize', onResize);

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

    syncSceneWithPhysics(0.016, 0);
    updatePerspectiveCamera(0.016);
    renderer.render(scene, camera);
    animFrameId = requestAnimationFrame(animate);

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
【3Dビジュアル全面刷新：表面・形・光・色・空間の主要マテリアル＆造形仕様】
--------------------------------------------------------------------------------
1. 工房IBL環境反射 (PMREMGenerator) + ACESFilmicToneMapping (exposure 0.98)
   - 作業灯暖白ソフトボックス (#fff0d4)、3×3組子窓冷光パネル (#7aa7ff)、木壁バウンス (#382214)、暗室床を映し込み、
     洋白(1.45) / 旋盤真鍮(1.35) / 赤銅(1.20) / 黒染め鋼(1.10) / 吹きガラス(1.65) / 半艶ウォールナット(0.72) /
     スモークオーク机(0.32) / 加硫黒ゴム(0.15) / 起毛羅紗(0.14) の光の返りを明確に分離。
2. ステージ連動の起毛・摩耗ビリヤード羅紗 (1024×1536, UV正規化 1:1 マッピング)
   - 発射レーン走行轍、上部アーチ内周軌道、ピン衝突ハロー＆下流二股V字流路、ハネ/双葉門/風車の扇形・円形掃引目、
     ポケット集束渦摩耗、木枠・レール脇の額縁アンビエント減光 (-38%) を map / RGB normalMap / roughnessMap に統合。
3. 役割別5系統ピン造形（複製感の排除と決定論的個体差）
   - 'guide' (全高0.76): 黒染め鋼フランジ座金 + 細くびれ旋盤真鍮シャフト＆どんぐり頂華
   - 'bumper' (全高0.62): 旋盤真鍮柱 + z=0.22 加硫黒ゴムOリング + 赤銅マイナス溝リベット頭
   - 'king' (全高0.88): 二段鍔真鍮塔 + 赤銅カラー帯 + 4爪留め琥珀クリスタル宝珠カボション
   - 'guard' (全高0.46): 黒染め鍛造鋼テーパー＆六角台座 + 赤銅ドーム鋲頭
   - 可動ノブピン (全高0.94): 24刻み溝真鍮台座 + 緑羅紗座 + 洋白大径ノブ + ウォールナット丸木象嵌
4. 貫通穴（Shape.holes）＋ 総深さ 1.10 の4層立体ポケット井戸 ＆ 立体下部アウト溝
   - 面取り真鍮ファンネルリム（中央は赤銅外輪＋4点鋲）→ 木口ウォールナット内筒壁（三日月落ち影）→
     深部暗転シュート漏斗 (#181a20 → #020305) → 6本放射リブ付き赤銅アイリスシャッター蓋。
5. 職人の夜の工房3層空間
   - 9枚ハギ古材スモークオーク長方形作業机（木口モール・真鍮隅金具・幕板・引き出し2杯・テーパー4本脚・H貫）
   - 机上非対称工具群（レザーコースター上の呼び鈴、予備2層吹きガラス玉入り木皿、洋白＆真鍮ノギス、ドライバー、油差し、ボビン）
   - 真鍮グースネック＆深緑ホーローシェード作業灯、暗色古材床、羽目板腰壁、組子格子窓、窓外の屋根・煙突・庭木シルエット、壁面工具棚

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
