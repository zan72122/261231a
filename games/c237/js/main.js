/**
 * main.js
 * Three.js (r128) 真の3Dスマートボール／ハネモノ工芸ゲーム『ハネスマ（hanesuma_3d）』描画・空間・操作統合モジュール
 *
 * - 3層照明設計（広角ホーロー作業灯 SpotLight 0.96rad + 電球スピル光 + 右棚真鍮ブラケット灯 & 組子窓宵空冷光）
 * - 仮想工房IBL環境反射 (PMREMGenerator + renderer.setRenderTarget(null) 復帰) + ACESFilmicToneMapping (exposure 1.05)
 * - 暗色マテリアルの物理アルベド適正化 + toneMapped:false 分割タイト接触AO（机天板と工具の明瞭な分離と足元の締まり）
 * - 立体頂点変位フェルト盤面（60×90分割・ポケット皿モミ引き込み・木枠タッカー引き込み・摩耗轍凹み）＋ 外周＆レール玉縁パイピング
 * - 起毛ウール浅角度リム散乱シェーダ（Grazing Velvet Sheen: onBeforeCompile）＋ 多層繊維・実物理軌道摩耗テクスチャ
 * - 完全非言語の工芸リーダビリティ機構（上部アーチ3段階離脱マーカー＆赤銅過負荷リベット帯、真鍮細線マーケトリ流路＆飾り鋲、
 *   中央主役ポケット寄木ファンネル座板、連鎖→双葉門開放を繋ぐ旋盤真鍮リレー導管＆覗き窓、Stage 2/3 職人下穴アイレット）
 * - プリミティブ図形・クローン複製感の完全根絶（外枠98個鋲・固定ピン・羽目板38本の全個体差、面取り角脚＋真鍮袴金具、
 *   溝付きドライバー＆螺旋ネジ山、中空図面筒＆革ケース、16歯インボリュート一体成形歯車）
 * - 4層空間パララックス（前景エッジの木工バイス＆リネンウエス＋真鍮ピンセット、筐体側面パッチン錠、奥壁構造柱・天井梁・
 *   壁掛け工具ラック4種工具・窓台標本瓶＆真鍮時計、窓外の立体庭木・隣家立体屋根＆暖色格子小窓・遠山稜線）
 * - 既存の物理機構・操作レスポンス・HanesumaPhysics.verifyInteractiveOutcomes() 4ケース完全不変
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

    function markDecorativeNoRaycast(rootObj) {
      if (!rootObj) return rootObj;
      rootObj.traverse(function (node) {
        if (node.isMesh || node.isInstancedMesh || node.isLine) {
          node.raycast = noopRaycast;
        }
      });
      return rootObj;
    }

    // =========================================================================
    // WebGLRenderer 初期化（ACESFilmicToneMapping, exposure 1.05）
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
      renderer.toneMappingExposure = 1.05;
    }
    container.appendChild(renderer.domElement);

    // シーン・遠景フォグ緩和（z = -12.5〜-25.5 の工具棚・窓外風景のコントラスト保護）
    var scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0a0e17);
    scene.fog = new THREE.FogExp2(0x0c111c, 0.0065);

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

      // 背景暗室球 (#0a0e17)
      var domeGeo = new THREE.SphereGeometry(30, 24, 16);
      var domeMat = new THREE.MeshBasicMaterial({ color: 0x0a0e17, side: THREE.BackSide });
      envScene.add(new THREE.Mesh(domeGeo, domeMat));
      disposables.push(domeGeo, domeMat);

      // 頭上右手前の作業灯ソフトボックス面 (#fff0d4 高輝度暖白)
      var softColor = new THREE.Color(0xfff0d4).multiplyScalar(2.25);
      addPanel(
        new THREE.PlaneGeometry(8.2, 8.2),
        new THREE.MeshBasicMaterial({ color: softColor, side: THREE.DoubleSide }),
        4.6, 13.0, 4.2,
        0.0, 2.3, 0.8
      );

      // 右奥の暖色ブラケット灯パネル（スポット外のノギス・油差し・棚の真鍮部品へ明確な金属エッジ反射を付与）
      var sconceEnvColor = new THREE.Color(0xffb86b).multiplyScalar(1.45);
      addPanel(
        new THREE.PlaneGeometry(4.5, 4.5),
        new THREE.MeshBasicMaterial({ color: sconceEnvColor, side: THREE.DoubleSide }),
        10.0, 7.5, -11.5,
        3.5, 2.5, -3.0
      );

      // 奥左の3×3組子桟入り工房窓冷光パネル
      var winColor = new THREE.Color(0x8cb5ff).multiplyScalar(1.48);
      addPanel(
        new THREE.PlaneGeometry(8.5, 7.4),
        new THREE.MeshBasicMaterial({ map: texSet.sky.envWindowMap, color: winColor, side: THREE.DoubleSide }),
        -7.5, 7.5, -14.0,
        0.0, 3.0, 0.0
      );

      // 左右の暖色木壁バウンス面 (#4d301d に引き上げ)
      addPanel(
        new THREE.PlaneGeometry(18.0, 11.0),
        new THREE.MeshBasicMaterial({ color: 0x4d301d, side: THREE.DoubleSide }),
        -14.0, 2.4, 0.0,
        0.0, 2.0, 0.0
      );
      addPanel(
        new THREE.PlaneGeometry(18.0, 11.0),
        new THREE.MeshBasicMaterial({ color: 0x4d301d, side: THREE.DoubleSide }),
        14.0, 2.4, 0.0,
        0.0, 2.0, 0.0
      );

      // 下方の暗色床吸収面
      addPanel(
        new THREE.PlaneGeometry(24.0, 24.0),
        new THREE.MeshBasicMaterial({ color: 0x090706, side: THREE.DoubleSide }),
        0.0, -10.0, 0.0,
        0.0, 0.0, 0.0
      );

      var envRT = pmremGenerator.fromScene(envScene, 0.025);
      renderer.setRenderTarget(null);
      scene.environment = envRT.texture;
      pmremGenerator.dispose();
      for (var di = 0; di < disposables.length; di++) {
        if (disposables[di] && disposables[di].dispose) disposables[di].dispose();
      }
    })();

    // =========================================================================
    // PBRマテリアル群 ＆ 起毛ウール浅角度リム散乱（Grazing Velvet Sheen）シェーダ注入
    // =========================================================================
    function attachWoolVelvetSheen(mat, programKey) {
      mat.onBeforeCompile = function (shader) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <dithering_fragment>',
          [
            'float sheenFresnel = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 3.0);',
            'gl_FragColor.rgb += vec3(0.055, 0.115, 0.075) * sheenFresnel * smoothstep(0.60, 0.95, roughnessFactor);',
            '#include <dithering_fragment>'
          ].join('\n')
        );
      };
      mat.customProgramCacheKey = function () {
        return programKey;
      };
    }

    var matWorkbenchOak = new THREE.MeshStandardMaterial({
      map: texSet.oak.map,
      normalMap: texSet.oak.normalMap,
      normalScale: new THREE.Vector2(0.58, 0.58),
      roughnessMap: texSet.oak.roughnessMap,
      roughness: 0.74,
      metalness: 0.03,
      envMapIntensity: 0.38
    });

    var matWorkbenchApronOak = new THREE.MeshStandardMaterial({
      map: texSet.oak.map,
      normalMap: texSet.oak.normalMap,
      normalScale: new THREE.Vector2(0.46, 0.46),
      roughnessMap: texSet.oak.roughnessMap,
      color: new THREE.Color(0xe2d6cc),
      roughness: 0.78,
      metalness: 0.03,
      envMapIntensity: 0.32
    });

    var matWalnutWood = new THREE.MeshPhysicalMaterial({
      map: texSet.walnut.map,
      normalMap: texSet.walnut.normalMap,
      normalScale: new THREE.Vector2(0.40, 0.40),
      roughnessMap: texSet.walnut.roughnessMap,
      roughness: 0.36,
      metalness: 0.04,
      clearcoat: 0.48,
      clearcoatRoughness: 0.24,
      envMapIntensity: 0.76
    });

    var matWalnutParquetry = new THREE.MeshPhysicalMaterial({
      map: texSet.walnut.map,
      normalMap: texSet.walnut.normalMap,
      normalScale: new THREE.Vector2(0.32, 0.32),
      roughnessMap: texSet.walnut.roughnessMap,
      color: new THREE.Color(0xd2a888),
      roughness: 0.30,
      metalness: 0.05,
      clearcoat: 0.62,
      clearcoatRoughness: 0.18,
      envMapIntensity: 0.85
    });

    var matPlayfieldFelt = new THREE.MeshStandardMaterial({
      map: texSet.felt.map,
      normalMap: texSet.felt.normalMap,
      normalScale: new THREE.Vector2(0.82, 0.82),
      roughnessMap: texSet.felt.roughnessMap,
      roughness: 0.96,
      metalness: 0.01,
      envMapIntensity: 0.18
    });
    attachWoolVelvetSheen(matPlayfieldFelt, 'hanesuma_playfield_wool_sheen_v3');

    var matCushionFelt = new THREE.MeshStandardMaterial({
      map: texSet.cushionFelt.map,
      normalMap: texSet.cushionFelt.normalMap,
      normalScale: new THREE.Vector2(0.54, 0.54),
      roughnessMap: texSet.cushionFelt.roughnessMap,
      roughness: 0.94,
      metalness: 0.01,
      envMapIntensity: 0.18
    });
    attachWoolVelvetSheen(matCushionFelt, 'hanesuma_cushion_wool_sheen_v3');

    var matPolishedBrass = new THREE.MeshStandardMaterial({
      map: texSet.brass.map,
      normalMap: texSet.brass.normalMap,
      normalScale: new THREE.Vector2(0.28, 0.28),
      roughnessMap: texSet.brass.roughnessMap,
      metalnessMap: texSet.brass.metalnessMap,
      roughness: 0.22,
      metalness: 0.92,
      envMapIntensity: 1.38
    });

    // InstancedMesh 専用クローン（通常 Mesh と決して共有せず、全インスタンス setColorAt 初期化）
    var matPolishedBrassInst = matPolishedBrass.clone();
    var matMarquetryStudInst = matPolishedBrass.clone();

    var matAntiqueCopper = new THREE.MeshStandardMaterial({
      map: texSet.copper.map,
      normalMap: texSet.copper.normalMap,
      normalScale: new THREE.Vector2(0.36, 0.36),
      roughnessMap: texSet.copper.roughnessMap,
      metalnessMap: texSet.copper.metalnessMap,
      roughness: 0.28,
      metalness: 0.88,
      envMapIntensity: 1.24,
      emissive: new THREE.Color(0x9e2810),
      emissiveMap: texSet.copper.map,
      emissiveIntensity: 0.0
    });

    // 固定ピンの個体別エイジング用3段階ティントマテリアル（ドローコール最小限・クローン感を排除）
    var pinBrassWarm = matPolishedBrass.clone();
    pinBrassWarm.color = new THREE.Color(0xe6c89c);
    pinBrassWarm.roughness = 0.27;
    var pinBrassAged = matPolishedBrass.clone();
    pinBrassAged.color = new THREE.Color(0xc9a578);
    pinBrassAged.roughness = 0.33;
    var pinBrassVariants = [matPolishedBrass, pinBrassWarm, pinBrassAged];

    var pinCopperClean = matAntiqueCopper.clone();
    pinCopperClean.emissiveIntensity = 0.0;
    var pinCopperWarm = matAntiqueCopper.clone();
    pinCopperWarm.color = new THREE.Color(0xe6c89c);
    pinCopperWarm.roughness = 0.32;
    var pinCopperAged = matAntiqueCopper.clone();
    pinCopperAged.color = new THREE.Color(0xc9a578);
    pinCopperAged.roughness = 0.38;
    var pinCopperVariants = [pinCopperClean, pinCopperWarm, pinCopperAged];

    var matBluedSteel = new THREE.MeshStandardMaterial({
      map: texSet.steel.map,
      normalMap: texSet.steel.normalMap,
      normalScale: new THREE.Vector2(0.32, 0.32),
      roughnessMap: texSet.steel.roughnessMap,
      metalnessMap: texSet.steel.metalnessMap,
      roughness: 0.32,
      metalness: 0.88,
      envMapIntensity: 1.15
    });

    var matCastIron = new THREE.MeshStandardMaterial({
      map: texSet.steel.map,
      normalMap: texSet.rubber.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.56,
      metalness: 0.78,
      color: new THREE.Color(0x525c68),
      envMapIntensity: 0.85
    });

    var matNickelSilver = new THREE.MeshStandardMaterial({
      map: texSet.nickel.map,
      normalMap: texSet.nickel.normalMap,
      normalScale: new THREE.Vector2(0.36, 0.36),
      roughnessMap: texSet.nickel.roughnessMap,
      metalnessMap: texSet.nickel.metalnessMap,
      roughness: 0.18,
      metalness: 0.94,
      envMapIntensity: 1.48
    });

    var matVulcanizedRubber = new THREE.MeshStandardMaterial({
      map: texSet.rubber.map,
      normalMap: texSet.rubber.normalMap,
      normalScale: new THREE.Vector2(0.38, 0.38),
      roughnessMap: texSet.rubber.roughnessMap,
      roughness: 0.88,
      metalness: 0.02,
      envMapIntensity: 0.16
    });

    var matLinenCloth = new THREE.MeshStandardMaterial({
      map: texSet.linen.map,
      normalMap: texSet.linen.normalMap,
      normalScale: new THREE.Vector2(0.52, 0.52),
      roughnessMap: texSet.linen.roughnessMap,
      roughness: 0.90,
      metalness: 0.01,
      envMapIntensity: 0.18,
      side: THREE.DoubleSide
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
      opacity: 0.22,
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
      normalScale: new THREE.Vector2(0.52, 0.52),
      roughnessMap: texSet.floorWood.roughnessMap,
      roughness: 0.80,
      metalness: 0.02,
      envMapIntensity: 0.22
    });

    // 腰壁・棚板マテリアル分離（暗色乗算 0x463932 を廃止し適正反射率へ）
    var matWainscotWood = new THREE.MeshStandardMaterial({
      map: texSet.walnut.map,
      normalMap: texSet.walnut.normalMap,
      normalScale: new THREE.Vector2(0.34, 0.34),
      roughnessMap: texSet.walnut.roughnessMap,
      color: new THREE.Color(0x9e8472),
      roughness: 0.64,
      metalness: 0.03,
      envMapIntensity: 0.30
    });

    var matWainscotSlatInst = new THREE.MeshStandardMaterial({
      map: texSet.walnut.map,
      normalMap: texSet.walnut.normalMap,
      normalScale: new THREE.Vector2(0.34, 0.34),
      roughnessMap: texSet.walnut.roughnessMap,
      color: new THREE.Color(0xaa8f7c),
      roughness: 0.64,
      metalness: 0.03,
      envMapIntensity: 0.30
    });

    var matShelfWood = new THREE.MeshStandardMaterial({
      map: texSet.walnut.map,
      normalMap: texSet.walnut.normalMap,
      normalScale: new THREE.Vector2(0.36, 0.36),
      roughnessMap: texSet.walnut.roughnessMap,
      color: new THREE.Color(0xb59882),
      roughness: 0.58,
      metalness: 0.03,
      envMapIntensity: 0.42
    });

    var matSlatePlaster = new THREE.MeshStandardMaterial({
      map: texSet.slatePlaster.map,
      normalMap: texSet.slatePlaster.normalMap,
      normalScale: new THREE.Vector2(0.62, 0.62),
      roughnessMap: texSet.slatePlaster.roughnessMap,
      roughness: 0.85,
      metalness: 0.02,
      envMapIntensity: 0.20
    });

    var matSaddleLeather = new THREE.MeshStandardMaterial({
      map: texSet.leather.map,
      normalMap: texSet.leather.normalMap,
      normalScale: new THREE.Vector2(0.44, 0.44),
      roughnessMap: texSet.leather.roughnessMap,
      roughness: 0.60,
      metalness: 0.03,
      envMapIntensity: 0.28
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
      emissiveIntensity: 0.72,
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

    var matSconceBulb = new THREE.MeshStandardMaterial({
      color: 0xffe8c2,
      emissive: new THREE.Color(0xffb764),
      emissiveIntensity: 1.8,
      roughness: 0.16
    });

    var matWindowGlass = new THREE.MeshPhysicalMaterial({
      color: 0xbfd8ff,
      transparent: true,
      opacity: 0.13,
      roughness: 0.06,
      metalness: 0.05,
      clearcoat: 1.0,
      envMapIntensity: 1.15,
      depthWrite: false
    });

    // 接触影（Contact AO）：すべて toneMapped: false, fog: false 設定
    var matContactShadowAO = new THREE.MeshBasicMaterial({
      map: texSet.contactAO.map,
      alphaMap: texSet.contactAO.alphaMap,
      transparent: true,
      opacity: 0.84,
      depthWrite: false,
      toneMapped: false,
      fog: false
    });

    var matContactShadowAOInst = matContactShadowAO.clone();
    matContactShadowAOInst.toneMapped = false;
    matContactShadowAOInst.fog = false;

    var matCabinetCoreAO = matContactShadowAO.clone();
    matCabinetCoreAO.opacity = 0.52;
    matCabinetCoreAO.toneMapped = false;
    matCabinetCoreAO.fog = false;

    var matMarbleShadowAO = new THREE.MeshBasicMaterial({
      map: texSet.contactAO.marbleMap,
      alphaMap: texSet.contactAO.marbleAlphaMap,
      transparent: true,
      opacity: 0.90,
      depthWrite: false,
      toneMapped: false,
      fog: false
    });

    var matSkyDome = new THREE.MeshBasicMaterial({
      map: texSet.sky.map,
      side: THREE.BackSide,
      fog: false
    });

    var skyDome = new THREE.Mesh(new THREE.SphereGeometry(76, 32, 24), matSkyDome);
    skyDome.raycast = noopRaycast;
    scene.add(skyDome);

    // =========================================================================
    // 3層照明設計（主作業灯広角スポット + 電球スピル光 + 右棚ブラケット灯 & 組子窓冷光）
    // =========================================================================
    var hemiLight = new THREE.HemisphereLight(0x5c76a3, 0x1e140c, 0.26);
    scene.add(hemiLight);

    // 第1層：主光源ホーロー作業灯スポット（angle 0.96 rad ≈ 55.0° でノギス・ドライバー・呼び鈴・木皿を網羅）
    var keySpotLight = new THREE.SpotLight(0xffe2b8, 2.65);
    keySpotLight.position.set(4.55, 12.60, 3.85);
    keySpotLight.target.position.set(0.05, 2.35, 0.85);
    keySpotLight.angle = 0.96;
    keySpotLight.penumbra = 0.68;
    keySpotLight.decay = 1.15;
    keySpotLight.distance = 44;
    keySpotLight.castShadow = true;
    keySpotLight.shadow.mapSize.width = 2048;
    keySpotLight.shadow.mapSize.height = 2048;
    keySpotLight.shadow.camera.near = 3.5;
    keySpotLight.shadow.camera.far = 29.0;
    if ('focus' in keySpotLight.shadow) {
      keySpotLight.shadow.focus = 0.82;
    }
    keySpotLight.shadow.bias = -0.00020;
    if ('normalBias' in keySpotLight.shadow) {
      keySpotLight.shadow.normalBias = 0.015;
    }
    scene.add(keySpotLight);
    scene.add(keySpotLight.target);

    // 第2層：電球フィラメント広角スピル光（シェード開口から机外縁・壁掛け工具へ漏れる暖色間接光）
    var lampSpillLight = new THREE.PointLight(0xffd49a, 0.72, 28.0, 1.35);
    lampSpillLight.position.set(4.55, 10.65, 1.35);
    scene.add(lampSpillLight);

    // 第3層A：右4段工具棚を照らす真鍮ウォールブラケット小作業灯の実光源
    var shelfSconceLight = new THREE.PointLight(0xffbc72, 0.92, 17.5, 1.35);
    shelfSconceLight.position.set(9.5, 7.75, -11.35);
    scene.add(shelfSconceLight);

    // 第3層B：奥左・組子窓から差し込む宵空の冷色リム＆バウンス光
    var rimLight = new THREE.DirectionalLight(0x7aa8ff, 0.74);
    rimLight.position.set(-7.8, 9.2, -12.2);
    scene.add(rimLight);

    var windowFillLight = new THREE.PointLight(0x6e9cf5, 0.78, 26.0, 1.30);
    windowFillLight.position.set(-6.2, 5.2, -10.6);
    scene.add(windowFillLight);

    // 上部アーチ蓄光珠のポイントライト
    var archGlowLight = new THREE.PointLight(0xff9424, 0.24, 10.5);
    archGlowLight.position.set(0.55, 7.35, -3.25);
    scene.add(archGlowLight);

    // =========================================================================
    // UV正規化 ＆ 幾何ヘルパー
    // =========================================================================
    var FELT_MIN_X = M.leftX - 0.15;
    var FELT_SPAN_X = (M.outerRightX + 0.15) - FELT_MIN_X;
    var FELT_MIN_Y = M.bottomY - 0.45;
    var FELT_SPAN_Y = (M.archCenterY + M.archRadius + 0.15) - FELT_MIN_Y;

    function normalizePlayfieldUVs(geo) {
      var pos = geo.attributes.position;
      var uv = geo.attributes.uv;
      if (!pos) return;
      if (!uv) {
        var uvArr = new Float32Array(pos.count * 2);
        geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
        uv = geo.attributes.uv;
      }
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
      if (!pos) return;
      if (!uv) {
        geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
        uv = geo.attributes.uv;
      }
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

    function distPointToSeg2D(px, py, ax, ay, bx, by) {
      var abx = bx - ax, aby = by - ay;
      var denom = abx * abx + aby * aby;
      var t = denom > 1e-8 ? ((px - ax) * abx + (py - ay) * aby) / denom : 0;
      if (t < 0) t = 0; else if (t > 1) t = 1;
      var dx = px - (ax + abx * t);
      var dy = py - (ay + aby * t);
      return Math.sqrt(dx * dx + dy * dy);
    }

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

    // テーパー付き曲線チューブジオメトリ（庭木の幹・枝など自然有機形状用）
    function buildTaperedCurveTubeGeo(curve, tubularSegs, rStart, rEnd, radialSegs) {
      var frames = curve.computeFrenetFrames(tubularSegs, false);
      var positions = [];
      var uvs = [];
      var indices = [];
      for (var i = 0; i <= tubularSegs; i++) {
        var u = i / tubularSegs;
        var pt = curve.getPointAt(u);
        var N = frames.normals[i];
        var B = frames.binormals[i];
        var rad = rStart + (rEnd - rStart) * u;
        for (var j = 0; j <= radialSegs; j++) {
          var v = (j / radialSegs) * Math.PI * 2;
          var cv = Math.cos(v), sv = Math.sin(v);
          positions.push(
            pt.x + rad * (cv * N.x + sv * B.x),
            pt.y + rad * (cv * N.y + sv * B.y),
            pt.z + rad * (cv * N.z + sv * B.z)
          );
          uvs.push(j / radialSegs, u);
        }
      }
      var stride = radialSegs + 1;
      for (var a = 0; a < tubularSegs; a++) {
        for (var b = 0; b < radialSegs; b++) {
          var i0 = a * stride + b;
          var i1 = i0 + 1;
          var i2 = i0 + stride;
          var i3 = i2 + 1;
          indices.push(i0, i2, i1, i1, i2, i3);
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
    // 共通工芸パーツ・ピン・ガラス玉・ポケット形状ジェネレータ
    // =========================================================================
    function buildMarbleSwirlRibbonGeometry(maxR, twistTurns, phaseOffset) {
      var segU = 22;
      var segV = 8;
      var positions = [];
      var indices = [];
      for (var iu = 0; iu <= segU; iu++) {
        var u = (iu / segU) * 2 - 1;
        var y = u * maxR * 0.94;
        var sliceR = Math.sqrt(Math.max(0, 1 - u * u)) * maxR * 0.94;
        var theta = u * Math.PI * twistTurns + phaseOffset;
        var ca = Math.cos(theta), sa = Math.sin(theta);

        for (var iv = 0; iv <= segV; iv++) {
          var v = (iv / segV) * 2 - 1;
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

    // ピン個体差バリエーション用の六角袋ナット頭＆ローレットカラーリング
    var geoPinHexAcornCap = (function () {
      var g = new THREE.CylinderGeometry(0.125, 0.156, 0.075, 6);
      g.rotateX(Math.PI * 0.5);
      g.translate(0, 0, 0.575);
      return g;
    })();
    var geoPinAcornDome = (function () {
      var g = new THREE.SphereGeometry(0.105, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5);
      g.rotateX(Math.PI * 0.5);
      g.translate(0, 0, 0.608);
      return g;
    })();
    var geoPinKnurlCollar = new THREE.TorusGeometry(0.148, 0.022, 10, 24);

    var geoScrewSlotBar = new THREE.BoxGeometry(0.21, 0.026, 0.024);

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

    // 皿モミ凹みフェルト (Δz = -0.026) と隙間なく密着する面取り真鍮ファンネルリム
    function buildPocketFunnelRimGeometry(radius) {
      var r = radius;
      var pts = [
        new THREE.Vector2(r * 0.875, -0.045),
        new THREE.Vector2(r * 1.165, -0.024),
        new THREE.Vector2(r * 1.155, 0.055),
        new THREE.Vector2(r * 1.09, 0.185),
        new THREE.Vector2(r * 1.00, 0.22),
        new THREE.Vector2(r * 0.92, 0.165),
        new THREE.Vector2(r * 0.88, 0.045),
        new THREE.Vector2(r * 0.875, -0.045)
      ];
      var g = new THREE.LatheGeometry(pts, 44);
      g.rotateX(Math.PI * 0.5);
      return g;
    }

    function buildPocketCopperCollarGeometry(radius) {
      var r = radius;
      var pts = [
        new THREE.Vector2(r * 1.13, -0.020),
        new THREE.Vector2(r * 1.28, -0.012),
        new THREE.Vector2(r * 1.27, 0.035),
        new THREE.Vector2(r * 1.22, 0.088),
        new THREE.Vector2(r * 1.14, 0.088),
        new THREE.Vector2(r * 1.13, -0.020)
      ];
      var g = new THREE.LatheGeometry(pts, 44);
      g.rotateX(Math.PI * 0.5);
      return g;
    }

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

    // 盤面マーケトリ極小皿鋲ジオメトリ（径 0.042, 高さ 0.012）
    var geoFlushInlayStud = (function () {
      var pts = [
        new THREE.Vector2(0.001, 0.0),
        new THREE.Vector2(0.021, 0.0),
        new THREE.Vector2(0.020, 0.006),
        new THREE.Vector2(0.012, 0.011),
        new THREE.Vector2(0.001, 0.012)
      ];
      var g = new THREE.LatheGeometry(pts, 14);
      g.rotateX(Math.PI * 0.5);
      return g;
    })();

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
    // 空間構築（第3層＆第4層：工房建築・構造柱＆天井梁・壁掛け工具ラック・窓台小物・窓外3段パララックス夜景）
    // =========================================================================
    var workshopGroup = new THREE.Group();
    scene.add(workshopGroup);

    // (A) 工房床面 (y = -6.5, 48 × 40)
    var floorGeo = new THREE.PlaneGeometry(48, 40);
    floorGeo.rotateX(-Math.PI * 0.5);
    var floorMesh = new THREE.Mesh(floorGeo, matWorkshopFloor);
    floorMesh.position.set(0, -6.5, -2.0);
    floorMesh.receiveShadow = true;
    workshopGroup.add(floorMesh);

    var underDeskShadow = new THREE.Mesh(sharedGeo.aoDisc, matContactShadowAO);
    underDeskShadow.rotation.x = -Math.PI * 0.5;
    underDeskShadow.position.set(-0.8, -6.485, 2.2);
    underDeskShadow.scale.set(22.4, 17.2, 1);
    workshopGroup.add(underDeskShadow);

    // (B) 工房奥壁＆両側壁の連続ウェインスコット腰壁・笠木モールディング・巾木
    var wainscotBackGeo = new THREE.BoxGeometry(48, 7.3, 0.42);
    normalizeTriplanarUVs(wainscotBackGeo, 0.14);
    var wainscotBack = new THREE.Mesh(wainscotBackGeo, matWainscotWood);
    wainscotBack.position.set(0, -2.85, -13.55);
    wainscotBack.receiveShadow = true;
    workshopGroup.add(wainscotBack);

    // 腰壁の縦羽目板リブ（38本全インスタンスに setColorAt で板ごとの木肌明度差 0xd8c4b4〜0xf5e6d8 を付与）
    var slatGeo = makeBeveledBoxGeo(0.12, 6.88, 0.09, 0.015);
    normalizeTriplanarUVs(slatGeo, 0.16);
    var slatCount = 38;
    var wainscotSlats = new THREE.InstancedMesh(slatGeo, matWainscotSlatInst, slatCount);
    var envDummy = new THREE.Object3D();
    var slatColA = new THREE.Color(0xd8c4b4);
    var slatColB = new THREE.Color(0xf5e6d8);
    var slatTmpCol = new THREE.Color();
    for (var wsi = 0; wsi < slatCount; wsi++) {
      var sh0 = detHash(wsi, 17);
      var sh1 = detHash(wsi, 41);
      envDummy.position.set(-22.2 + wsi * 1.2 + (sh1 - 0.5) * 0.02, -2.85, -13.31);
      envDummy.rotation.set(0, 0, (sh1 - 0.5) * 0.004);
      envDummy.scale.set(0.95 + sh0 * 0.10, 1.0, 0.92 + sh1 * 0.16);
      envDummy.updateMatrix();
      wainscotSlats.setMatrixAt(wsi, envDummy.matrix);
      slatTmpCol.copy(slatColA).lerp(slatColB, sh0);
      wainscotSlats.setColorAt(wsi, slatTmpCol);
    }
    wainscotSlats.instanceMatrix.needsUpdate = true;
    if (wainscotSlats.instanceColor) wainscotSlats.instanceColor.needsUpdate = true;
    workshopGroup.add(wainscotSlats);

    var chairRailGeo = makeBeveledBoxGeo(48, 0.26, 0.56, 0.04);
    normalizeTriplanarUVs(chairRailGeo, 0.14);
    var chairRail = new THREE.Mesh(chairRailGeo, matWainscotWood);
    chairRail.position.set(0, 0.82, -13.36);
    chairRail.castShadow = true;
    chairRail.receiveShadow = true;
    workshopGroup.add(chairRail);

    var baseboardGeo = makeBeveledBoxGeo(48, 0.46, 0.50, 0.03);
    normalizeTriplanarUVs(baseboardGeo, 0.14);
    var baseboard = new THREE.Mesh(baseboardGeo, matWainscotWood);
    baseboard.position.set(0, -6.27, -13.38);
    workshopGroup.add(baseboard);

    // 上部スレート漆喰奥壁（組子窓開口くり抜き）
    var upperWallShape = new THREE.Shape();
    upperWallShape.moveTo(-24.0, 0.8);
    upperWallShape.lineTo(24.0, 0.8);
    upperWallShape.lineTo(24.0, 15.8);
    upperWallShape.lineTo(-24.0, 15.8);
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

    // 左右側壁（triplanar UV正規化＋腰壁・笠木モールディング連続巻き込みで箱感を排除）
    var sidePlasterGeo = new THREE.BoxGeometry(0.5, 15.0, 30.0);
    normalizeTriplanarUVs(sidePlasterGeo, 0.055);
    var sideWainscotGeo = new THREE.BoxGeometry(0.46, 7.3, 30.0);
    normalizeTriplanarUVs(sideWainscotGeo, 0.14);
    var sideRailGeo = makeBeveledBoxGeo(0.58, 0.26, 30.0, 0.04);
    normalizeTriplanarUVs(sideRailGeo, 0.14);
    var sideBaseGeo = makeBeveledBoxGeo(0.54, 0.46, 30.0, 0.03);
    normalizeTriplanarUVs(sideBaseGeo, 0.14);

    [-23.8, 23.8].forEach(function (wx) {
      var sgn = wx < 0 ? 1 : -1;
      var swUp = new THREE.Mesh(sidePlasterGeo, matSlatePlaster);
      swUp.position.set(wx, 8.3, 1.0);
      var swLow = new THREE.Mesh(sideWainscotGeo, matWainscotWood);
      swLow.position.set(wx + sgn * 0.04, -2.85, 1.0);
      var swRail = new THREE.Mesh(sideRailGeo, matWainscotWood);
      swRail.position.set(wx + sgn * 0.14, 0.82, 1.0);
      var swBase = new THREE.Mesh(sideBaseGeo, matWainscotWood);
      swBase.position.set(wx + sgn * 0.12, -6.27, 1.0);
      workshopGroup.add(swUp, swLow, swRail, swBase);
    });

    // 奥壁の構造柱（古材スモークオーク・ピラスター 3本: x = -10.8, +2.4, +15.2）と天井木梁
    var pilasterGeo = makeBeveledBoxGeo(0.68, 20.6, 0.48, 0.045);
    normalizeTriplanarUVs(pilasterGeo, 0.12);
    var ceilingBeamGeo = makeBeveledBoxGeo(0.62, 0.78, 17.6, 0.045);
    normalizeTriplanarUVs(ceilingBeamGeo, 0.10);

    var corbelShape = new THREE.Shape();
    corbelShape.moveTo(0, 0);
    corbelShape.lineTo(1.25, 0);
    corbelShape.lineTo(1.25, -0.22);
    corbelShape.quadraticCurveTo(0.45, -0.34, 0.22, -1.18);
    corbelShape.lineTo(0, -1.18);
    corbelShape.closePath();
    var corbelGeo = new THREE.ExtrudeGeometry(corbelShape, {
      depth: 0.36,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 2
    });
    corbelGeo.rotateY(Math.PI * 0.5);
    corbelGeo.translate(-0.18, 0, 0);
    normalizeTriplanarUVs(corbelGeo, 0.14);

    [-10.8, 2.4, 15.2].forEach(function (px, pIdx) {
      var pil = new THREE.Mesh(pilasterGeo, matWorkbenchApronOak);
      pil.position.set(px, 3.8, -13.28);
      pil.castShadow = true;
      pil.receiveShadow = true;
      workshopGroup.add(pil);

      // 柱脚台座＆柱頭肘木ブラケット
      var plinth = new THREE.Mesh(makeBeveledBoxGeo(0.82, 0.65, 0.58, 0.035), matWorkbenchOak);
      plinth.position.set(px, -6.18, -13.24);
      var corbel = new THREE.Mesh(corbelGeo, matWorkbenchOak);
      corbel.position.set(px, 13.22, -13.04);
      workshopGroup.add(plinth, corbel);

      // 天井梁（手前へ渡る2本: x = -10.8 と x = +2.4、および右端梁）
      if (pIdx < 2) {
        var cBeam = new THREE.Mesh(ceilingBeamGeo, matWorkbenchApronOak);
        cBeam.position.set(px, 13.6, -4.7);
        workshopGroup.add(cBeam);
      }
    });

    // 奥壁天井際の軒桁（コーニス梁）
    var headerBeamGeo = makeBeveledBoxGeo(48, 0.72, 0.58, 0.04);
    normalizeTriplanarUVs(headerBeamGeo, 0.10);
    var headerBeam = new THREE.Mesh(headerBeamGeo, matWorkbenchApronOak);
    headerBeam.position.set(0, 13.62, -13.22);
    workshopGroup.add(headerBeam);

    // (C) 木製組子格子の工房窓 (x ∈ [-9.4, -1.4], y ∈ [+1.3, +8.9]) ＋ 窓台の吹きガラス標本瓶＆真鍮小時計
    var windowGroup = new THREE.Group();
    workshopGroup.add(windowGroup);

    var jambMat = matWainscotWood;
    var winTop = new THREE.Mesh(makeBeveledBoxGeo(8.56, 0.34, 0.62, 0.03), jambMat);
    winTop.position.set(-5.4, 9.04, -13.45);
    var winSill = new THREE.Mesh(makeBeveledBoxGeo(8.88, 0.28, 0.86, 0.04), jambMat);
    winSill.position.set(-5.4, 1.22, -13.22);
    winSill.receiveShadow = true;
    var winLeftJamb = new THREE.Mesh(makeBeveledBoxGeo(0.32, 7.8, 0.58, 0.03), jambMat);
    winLeftJamb.position.set(-9.52, 5.1, -13.45);
    var winRightJamb = new THREE.Mesh(makeBeveledBoxGeo(0.32, 7.8, 0.58, 0.03), jambMat);
    winRightJamb.position.set(-1.28, 5.1, -13.45);
    windowGroup.add(winTop, winSill, winLeftJamb, winRightJamb);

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
    var fineKumikoGeo = makeBeveledBoxGeo(0.06, 2.42, 0.09, 0.01);
    [-8.5, -7.6, -5.85, -4.95, -3.2, -2.3].forEach(function (kx) {
      var fk = new THREE.Mesh(fineKumikoGeo, jambMat);
      fk.position.set(kx, 7.63, -13.48);
      windowGroup.add(fk);
    });

    var winGlassPane = new THREE.Mesh(new THREE.PlaneGeometry(8.0, 7.6), matWindowGlass);
    winGlassPane.position.set(-5.4, 5.1, -13.50);
    winGlassPane.raycast = noopRaycast;
    windowGroup.add(winGlassPane);

    // 窓台（シル右端: -2.35, 1.36, -13.10）の小道具：宵空逆光で透けるコバルト＆琥珀吹きガラス標本瓶2本 ＋ 真鍮小時計
    var matCork = new THREE.MeshStandardMaterial({ color: 0x7d5c40, roughness: 0.86 });
    var matSillBottleCobalt = new THREE.MeshPhysicalMaterial({
      color: 0x1d5bbf, roughness: 0.08, metalness: 0.04, transparent: true, opacity: 0.66, clearcoat: 1.0, envMapIntensity: 1.35
    });
    var matSillBottleAmber = new THREE.MeshPhysicalMaterial({
      color: 0x9e4f12, roughness: 0.08, metalness: 0.04, transparent: true, opacity: 0.68, clearcoat: 1.0, envMapIntensity: 1.35
    });

    (function buildWindowSillProps() {
      var sillProps = new THREE.Group();
      sillProps.position.set(-2.35, 1.36, -13.06);

      var b1Pts = [
        new THREE.Vector2(0.001, 0.0), new THREE.Vector2(0.20, 0.0), new THREE.Vector2(0.23, 0.36),
        new THREE.Vector2(0.11, 0.54), new THREE.Vector2(0.09, 0.68), new THREE.Vector2(0.125, 0.72), new THREE.Vector2(0.075, 0.72)
      ];
      var bottle1 = new THREE.Mesh(new THREE.LatheGeometry(b1Pts, 22), matSillBottleCobalt);
      bottle1.position.set(-0.52, 0, -0.04);
      var cork1 = new THREE.Mesh(new THREE.LatheGeometry([
        new THREE.Vector2(0.001, 0.68), new THREE.Vector2(0.072, 0.68), new THREE.Vector2(0.086, 0.80), new THREE.Vector2(0.001, 0.80)
      ], 16), matCork);
      cork1.position.copy(bottle1.position);

      var b2Pts = [
        new THREE.Vector2(0.001, 0.0), new THREE.Vector2(0.17, 0.0), new THREE.Vector2(0.18, 0.28),
        new THREE.Vector2(0.095, 0.42), new THREE.Vector2(0.115, 0.52), new THREE.Vector2(0.07, 0.52)
      ];
      var bottle2 = new THREE.Mesh(new THREE.LatheGeometry(b2Pts, 20), matSillBottleAmber);
      bottle2.position.set(-0.08, 0, 0.06);
      var cork2 = new THREE.Mesh(new THREE.LatheGeometry([
        new THREE.Vector2(0.001, 0.49), new THREE.Vector2(0.066, 0.49), new THREE.Vector2(0.078, 0.59), new THREE.Vector2(0.001, 0.59)
      ], 16), matCork);
      cork2.position.copy(bottle2.position);

      // 真鍮の小さなアーチ置き時計（文字・数字ゼロ、針とベゼルのみの職人意匠）
      var clockG = new THREE.Group();
      clockG.position.set(0.46, 0, 0.02);
      clockG.rotation.y = -0.24;
      var cPlinth = new THREE.Mesh(makeBeveledBoxGeo(0.56, 0.10, 0.28, 0.02), matWalnutWood);
      cPlinth.position.y = 0.05;
      var cCaseShape = makeRoundedRectShape(-0.22, 0.0, 0.22, 0.54, 0.20);
      var cCaseGeo = new THREE.ExtrudeGeometry(cCaseShape, { depth: 0.18, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 });
      cCaseGeo.translate(0, 0.08, -0.09);
      var cCase = new THREE.Mesh(cCaseGeo, matPolishedBrass);
      var cBezel = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.022, 10, 24), matPolishedBrass);
      cBezel.position.set(0, 0.37, 0.10);
      var cDial = new THREE.Mesh(
        new THREE.CircleGeometry(0.145, 24),
        new THREE.MeshStandardMaterial({ color: 0xe8dcc4, roughness: 0.45, metalness: 0.05 })
      );
      cDial.position.set(0, 0.37, 0.102);
      var handHour = new THREE.Mesh(makeBeveledBoxGeo(0.018, 0.085, 0.012, 0.003), matBluedSteel);
      handHour.position.set(-0.022, 0.395, 0.11);
      handHour.rotation.z = 0.55;
      var handMin = new THREE.Mesh(makeBeveledBoxGeo(0.014, 0.118, 0.012, 0.003), matBluedSteel);
      handMin.position.set(0.032, 0.405, 0.112);
      handMin.rotation.z = -0.62;
      var topRing = new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.014, 8, 18), matPolishedBrass);
      topRing.position.set(0, 0.68, 0);
      clockG.add(cPlinth, cCase, cBezel, cDial, handHour, handMin, topRing);

      sillProps.add(bottle1, cork1, bottle2, cork2, clockG);
      windowGroup.add(sillProps);
    })();

    // =========================================================================
    // 第4層：窓外の立体3段パララックス夜景（z = -16.8 庭木 / z = -20.2 立体屋根＆暖色小窓 / z = -25.5 遠山稜線）
    // =========================================================================
    var winTwilightBackdrop = new THREE.Mesh(
      new THREE.PlaneGeometry(34.0, 22.0),
      new THREE.MeshBasicMaterial({ map: texSet.sky.map, fog: false })
    );
    winTwilightBackdrop.position.set(-5.4, 5.4, -28.5);
    winTwilightBackdrop.raycast = noopRaycast;
    workshopGroup.add(winTwilightBackdrop);

    // 窓外遠景 (z = -25.5)：遠方の低い山並み稜線シルエット
    (function buildDistantMountainRidge() {
      var ridgeShape = new THREE.Shape();
      ridgeShape.moveTo(-22.0, -3.5);
      ridgeShape.lineTo(-22.0, 3.1);
      ridgeShape.quadraticCurveTo(-17.5, 4.8, -13.2, 3.6);
      ridgeShape.quadraticCurveTo(-9.6, 2.7, -6.4, 4.35);
      ridgeShape.quadraticCurveTo(-3.2, 5.55, 0.4, 3.85);
      ridgeShape.quadraticCurveTo(4.2, 2.6, 8.8, 4.1);
      ridgeShape.lineTo(12.0, 2.9);
      ridgeShape.lineTo(12.0, -3.5);
      ridgeShape.closePath();
      var ridgeGeo = new THREE.ExtrudeGeometry(ridgeShape, { depth: 0.6, bevelEnabled: true, bevelThickness: 0.18, bevelSize: 0.18, bevelSegments: 2 });
      var matMountain = new THREE.MeshBasicMaterial({ color: 0x0a101d, fog: false });
      var ridgeMesh = new THREE.Mesh(ridgeGeo, matMountain);
      ridgeMesh.position.set(0, 0, -25.5);
      ridgeMesh.raycast = noopRaycast;
      workshopGroup.add(ridgeMesh);
    })();

    // 窓外中景 (z = -20.2)：厚みと軒先・破風板・瓦棒段差を持つ立体切り妻屋根2棟 ＋ 煉瓦目地煙突 ＋ 琥珀色格子小窓2箇所
    (function buildExteriorRoofsAndWindows() {
      var extMidGroup = new THREE.Group();
      var matHouseWall = new THREE.MeshStandardMaterial({ color: 0x121826, roughness: 0.90, metalness: 0.04 });
      var matRoofSlate = new THREE.MeshStandardMaterial({ color: 0x182234, roughness: 0.72, metalness: 0.16 });
      var matBargeWood = new THREE.MeshStandardMaterial({ color: 0x231c18, roughness: 0.82 });
      var matChimneyBrick = new THREE.MeshStandardMaterial({
        map: texSet.slatePlaster.map,
        normalMap: texSet.slatePlaster.normalMap,
        color: 0x2d2120,
        roughness: 0.88
      });
      var matWarmNeighborWindow = new THREE.MeshStandardMaterial({
        color: 0xffcf86,
        emissive: new THREE.Color(0xffa84c),
        emissiveIntensity: 0.85,
        roughness: 0.25
      });

      function createGabledHouse(cx, baseY, cz, rotY, w, wallH, peakH, depthZ) {
        var hg = new THREE.Group();
        hg.position.set(cx, baseY, cz);
        hg.rotation.y = rotY;

        // 切り妻壁本体
        var wallSh = new THREE.Shape();
        wallSh.moveTo(-w * 0.5, 0);
        wallSh.lineTo(w * 0.5, 0);
        wallSh.lineTo(w * 0.5, wallH);
        wallSh.lineTo(0, wallH + peakH);
        wallSh.lineTo(-w * 0.5, wallH);
        wallSh.closePath();
        var wallGeo = new THREE.ExtrudeGeometry(wallSh, { depth: depthZ, bevelEnabled: false });
        wallGeo.translate(0, 0, -depthZ * 0.5);
        hg.add(new THREE.Mesh(wallGeo, matHouseWall));

        // 左右の立体傾斜屋根スラブ（軒先オーバーハング＋破風板＋瓦棒段差リブ）
        var slopeLen = Math.sqrt((w * 0.5 + 0.42) * (w * 0.5 + 0.42) + (peakH + 0.26) * (peakH + 0.26));
        var pitch = Math.atan2(peakH, w * 0.5);
        [-1, 1].forEach(function (side) {
          var slab = new THREE.Mesh(makeBeveledBoxGeo(slopeLen, 0.16, depthZ + 0.64, 0.025), matRoofSlate);
          slab.position.set(side * (w * 0.25 + 0.12), wallH + peakH * 0.5 - 0.02, 0);
          slab.rotation.z = -side * pitch;
          hg.add(slab);

          // 破風板（手前軒先モールディング）
          var barge = new THREE.Mesh(makeBeveledBoxGeo(slopeLen + 0.06, 0.22, 0.10, 0.015), matBargeWood);
          barge.position.set(side * (w * 0.25 + 0.12), wallH + peakH * 0.5 - 0.05, (depthZ + 0.64) * 0.5);
          barge.rotation.z = -side * pitch;
          hg.add(barge);

          // 瓦棒段差リブ（6本ずつ）
          for (var rb = 0; rb < 6; rb++) {
            var rFrac = (rb + 0.5) / 6;
            var ribX = side * rFrac * (w * 0.5 + 0.25);
            var ribY = wallH + peakH * (1.0 - rFrac) + 0.08;
            var seamRib = new THREE.Mesh(makeBeveledBoxGeo(0.06, 0.07, depthZ + 0.58, 0.01), matRoofSlate);
            seamRib.position.set(ribX, ribY, 0);
            hg.add(seamRib);
          }
        });

        // 棟瓦キャップ
        var ridgeCap = new THREE.Mesh(makeBeveledBoxGeo(0.24, 0.20, depthZ + 0.70, 0.03), matRoofSlate);
        ridgeCap.position.set(0, wallH + peakH + 0.09, 0);
        hg.add(ridgeCap);
        return hg;
      }

      // 隣家1（窓の中央右奥に見える主棟）＆ 隣家2（左奥に重なる副棟）
      var house1 = createGabledHouse(-3.85, -2.4, -20.2, 0.18, 5.4, 4.9, 2.35, 3.8);
      var house2 = createGabledHouse(-9.45, -2.2, -21.1, -0.14, 5.8, 4.7, 2.45, 3.6);
      extMidGroup.add(house1, house2);

      // 煉瓦目地凹凸のある立体四角煙突
      var chimneyGroup = new THREE.Group();
      chimneyGroup.position.set(-5.35, 3.65, -19.85);
      chimneyGroup.rotation.y = 0.18;
      for (var bc = 0; bc < 7; bc++) {
        var courseW = 0.66 + ((bc & 1) ? 0.015 : -0.01);
        var brickCourse = new THREE.Mesh(makeBeveledBoxGeo(courseW, 0.28, 0.66, 0.02), matChimneyBrick);
        brickCourse.position.y = bc * 0.30;
        chimneyGroup.add(brickCourse);
      }
      var chimCorbel = new THREE.Mesh(makeBeveledBoxGeo(0.84, 0.14, 0.84, 0.025), matChimneyBrick);
      chimCorbel.position.y = 2.12;
      var chimFlue = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 0.32, 14), matChimneyBrick);
      chimFlue.position.y = 2.32;
      chimneyGroup.add(chimCorbel, chimFlue);
      extMidGroup.add(chimneyGroup);

      // 斜向かいの隣家壁面に灯る暖かな琥珀色の小さな格子窓 2箇所（控えめな 0.42 × 0.56）
      function createWarmLatticeWindow(wx, wy, wz) {
        var wg = new THREE.Group();
        wg.position.set(wx, wy, wz);
        var frame = new THREE.Mesh(makeBeveledBoxGeo(0.50, 0.64, 0.08, 0.015), matBargeWood);
        var pane = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.56), matWarmNeighborWindow);
        pane.position.z = 0.045;
        var vBar = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.56, 0.03), matBargeWood);
        vBar.position.z = 0.052;
        var hBar = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.032, 0.03), matBargeWood);
        hBar.position.z = 0.052;
        wg.add(frame, pane, vBar, hBar);
        return wg;
      }
      house1.add(createWarmLatticeWindow(-0.88, 3.85, 1.92));
      house1.add(createWarmLatticeWindow(0.68, 3.85, 1.92));

      markDecorativeNoRaycast(extMidGroup);
      workshopGroup.add(extMidGroup);
    })();

    // 窓外近景 (z = -16.8)：CatmullRomCurve3 主幹＋5本の枝 ＋ 扁平不規則多面体リーフクラスター14個（夜風揺らぎ付き）
    var treeGroup = new THREE.Group();
    treeGroup.position.set(-8.25, 1.15, -16.8);
    var treeFoliagePivots = [];
    (function buildSculptedGardenTree() {
      var matTreeBark = new THREE.MeshStandardMaterial({
        map: texSet.oak.map,
        normalMap: texSet.oak.normalMap,
        color: 0x1c222e,
        roughness: 0.90
      });
      var matTreeLeaf = new THREE.MeshStandardMaterial({
        color: 0x12222c,
        roughness: 0.84,
        metalness: 0.04,
        flatShading: true
      });

      var trunkCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.35, 0.0, 0.0),
        new THREE.Vector3(-0.18, 1.85, 0.12),
        new THREE.Vector3(0.22, 3.75, -0.06),
        new THREE.Vector3(0.68, 5.45, 0.08),
        new THREE.Vector3(0.95, 6.65, -0.04)
      ]);
      treeGroup.add(new THREE.Mesh(buildTaperedCurveTubeGeo(trunkCurve, 22, 0.25, 0.075, 9), matTreeBark));

      var branchPaths = [
        [new THREE.Vector3(0.05, 2.85, 0.06), new THREE.Vector3(0.92, 3.55, 0.24), new THREE.Vector3(1.88, 4.15, 0.18)],
        [new THREE.Vector3(0.28, 3.95, -0.04), new THREE.Vector3(1.32, 4.75, -0.20), new THREE.Vector3(2.38, 5.35, -0.10)],
        [new THREE.Vector3(0.45, 4.65, 0.02), new THREE.Vector3(-0.22, 5.45, 0.18), new THREE.Vector3(-0.75, 6.05, 0.10)],
        [new THREE.Vector3(0.72, 5.45, 0.06), new THREE.Vector3(1.55, 6.15, 0.16), new THREE.Vector3(2.25, 6.65, 0.05)],
        [new THREE.Vector3(0.84, 5.95, -0.02), new THREE.Vector3(0.55, 6.75, -0.14), new THREE.Vector3(0.25, 7.35, -0.08)]
      ];
      for (var bi = 0; bi < branchPaths.length; bi++) {
        var bCurve = new THREE.CatmullRomCurve3(branchPaths[bi]);
        treeGroup.add(new THREE.Mesh(buildTaperedCurveTubeGeo(bCurve, 12, 0.095, 0.026, 7), matTreeBark));
      }

      // 扁平不規則12〜20面体リーフクラスター14個
      var leafCoords = [
        [1.55, 4.05, 0.22, 0.62], [2.05, 4.30, 0.14, 0.50],
        [1.75, 4.95, -0.18, 0.66], [2.42, 5.40, -0.08, 0.56], [2.78, 5.18, 0.05, 0.44],
        [-0.42, 5.72, 0.16, 0.58], [-0.88, 6.15, 0.08, 0.48],
        [0.95, 5.85, 0.12, 0.70], [1.65, 6.28, 0.18, 0.60], [2.28, 6.70, 0.04, 0.52],
        [0.62, 6.75, -0.12, 0.64], [0.18, 7.35, -0.06, 0.52], [1.18, 7.05, 0.05, 0.54], [0.35, 5.15, -0.10, 0.56]
      ];
      for (var li = 0; li < leafCoords.length; li++) {
        var lc = leafCoords[li];
        var ico = new THREE.IcosahedronGeometry(lc[3], 1);
        var pAttr = ico.attributes.position;
        for (var vi = 0; vi < pAttr.count; vi++) {
          var vx = pAttr.getX(vi), vy = pAttr.getY(vi), vz = pAttr.getZ(vi);
          var jitter = 0.84 + 0.30 * detHash(li * 31 + vi, 67);
          pAttr.setXYZ(vi, vx * jitter * 1.18, vy * jitter * 0.64, vz * jitter * 0.52);
        }
        ico.computeVertexNormals();
        var lMesh = new THREE.Mesh(ico, matTreeLeaf);
        lMesh.position.set(lc[0], lc[1], lc[2]);
        lMesh.rotation.set((detHash(li, 11) - 0.5) * 0.5, detHash(li, 23) * 3.14, (detHash(li, 37) - 0.5) * 0.45);
        treeGroup.add(lMesh);
        treeFoliagePivots.push({ mesh: lMesh, baseRotZ: lMesh.rotation.z, phase: li * 0.75 });
      }
      markDecorativeNoRaycast(treeGroup);
    })();
    workshopGroup.add(treeGroup);

    // =========================================================================
    // 壁掛け木製ツールラック（x = +4.42, y = 4.6, z = -13.12：角木槌・直角スコヤ・真鍮ディバイダ・U字糸鋸）
    // =========================================================================
    (function buildWallHangingToolRack() {
      var rackGroup = new THREE.Group();
      rackGroup.position.set(4.42, 4.60, -13.12);

      // 面取りウォールナット工具ボード（幅 3.44 × 高さ 2.52）＋ 上下真鍮マウントレール ＋ 真鍮フック6本
      var boardBack = new THREE.Mesh(makeBeveledBoxGeo(3.44, 2.52, 0.14, 0.035), matWalnutWood);
      boardBack.castShadow = true;
      boardBack.receiveShadow = true;
      rackGroup.add(boardBack);

      [-1.08, 1.08].forEach(function (ry) {
        var bStrip = new THREE.Mesh(makeBeveledBoxGeo(3.26, 0.09, 0.04, 0.01), matPolishedBrass);
        bStrip.position.set(0, ry, 0.08);
        rackGroup.add(bStrip);
      });

      var hookCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.05, 0.06),
        new THREE.Vector3(0, -0.02, 0.20),
        new THREE.Vector3(0, 0.09, 0.26)
      ]);
      var hookGeo = new THREE.TubeGeometry(hookCurve, 10, 0.022, 8, false);
      var hookXs = [-1.25, -0.78, -0.32, 0.22, 0.74, 1.24];
      hookXs.forEach(function (hx, hi) {
        var hy = hi < 2 ? 0.72 : (hi === 3 ? 0.66 : 0.76);
        var hBase = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.062, 0.03, 14), matPolishedBrass);
        hBase.rotation.x = Math.PI * 0.5;
        hBase.position.set(hx, hy + 0.05, 0.08);
        var hk = new THREE.Mesh(hookGeo, matPolishedBrass);
        hk.position.set(hx, hy, 0.05);
        rackGroup.add(hBase, hk);
      });

      // ① 木工用角木槌（ウォールナット台形頭＋スモークオーク柄）
      var malletG = new THREE.Group();
      malletG.position.set(-1.02, 0.34, 0.20);
      malletG.rotation.z = 0.08;
      var mHeadShape = new THREE.Shape();
      mHeadShape.moveTo(-0.34, -0.18);
      mHeadShape.lineTo(0.34, -0.18);
      mHeadShape.lineTo(0.40, 0.18);
      mHeadShape.lineTo(-0.40, 0.18);
      mHeadShape.closePath();
      var mHeadGeo = new THREE.ExtrudeGeometry(mHeadShape, { depth: 0.24, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.025, bevelSegments: 2 });
      mHeadGeo.translate(0, 0.34, -0.12);
      normalizeTriplanarUVs(mHeadGeo, 0.35);
      var mHead = new THREE.Mesh(mHeadGeo, matWalnutWood);
      mHead.castShadow = true;
      var mShaft = new THREE.Mesh(makeBeveledBoxGeo(0.11, 1.38, 0.08, 0.02), matWorkbenchApronOak);
      mShaft.position.y = -0.18;
      mShaft.castShadow = true;
      var mBrassRing = new THREE.Mesh(makeBeveledBoxGeo(0.13, 0.05, 0.10, 0.01), matPolishedBrass);
      mBrassRing.position.y = 0.55;
      malletG.add(mHead, mShaft, mBrassRing);
      rackGroup.add(malletG);

      // ② 真鍮＆黒染め鋼の直角スコヤ（曲尺）
      var squareG = new THREE.Group();
      squareG.position.set(-0.26, 0.68, 0.17);
      squareG.rotation.z = -0.04;
      var sqStock = new THREE.Mesh(makeBeveledBoxGeo(0.56, 0.15, 0.10, 0.015), matWalnutWood);
      sqStock.position.set(0.18, 0, 0.02);
      var sqBrassCheek = new THREE.Mesh(makeBeveledBoxGeo(0.57, 0.155, 0.03, 0.008), matPolishedBrass);
      sqBrassCheek.position.set(0.18, 0, 0.075);
      var sqBlade = new THREE.Mesh(makeBeveledBoxGeo(0.14, 1.34, 0.026, 0.006), matBluedSteel);
      sqBlade.position.set(-0.03, -0.62, 0.01);
      sqBlade.castShadow = true;
      squareG.add(sqStock, sqBrassCheek, sqBlade);
      rackGroup.add(squareG);

      // ③ 真鍮製ディバイダ（割りコンパス）
      var dividerG = new THREE.Group();
      dividerG.position.set(0.24, 0.62, 0.18);
      var divHinge = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.028, 10, 20), matPolishedBrass);
      var legCurveL = new THREE.LineCurve3(new THREE.Vector3(-0.03, -0.04, 0), new THREE.Vector3(-0.21, -1.16, 0));
      var legCurveR = new THREE.LineCurve3(new THREE.Vector3(0.03, -0.04, 0), new THREE.Vector3(0.21, -1.16, 0));
      var divLegL = new THREE.Mesh(buildTaperedCurveTubeGeo(legCurveL, 8, 0.036, 0.008, 8), matPolishedBrass);
      var divLegR = new THREE.Mesh(buildTaperedCurveTubeGeo(legCurveR, 8, 0.036, 0.008, 8), matPolishedBrass);
      var wingArc = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.015, 8, 18, 0.78), matPolishedBrass);
      wingArc.rotation.z = -1.96;
      var wingThumb = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.08, 12), matPolishedBrass);
      wingThumb.position.set(0.16, -0.43, 0.02);
      dividerG.add(divHinge, divLegL, divLegR, wingArc, wingThumb);
      rackGroup.add(dividerG);

      // ④ U字フレーム糸鋸（黒染め鋼Uフレーム＋旋盤ウォールナット柄＋極細鋼ブレード）
      var sawG = new THREE.Group();
      sawG.position.set(1.06, 0.16, 0.19);
      sawG.rotation.z = 0.05;
      var bowCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.18, 0.56, 0),
        new THREE.Vector3(0.36, 0.54, 0),
        new THREE.Vector3(0.42, 0.0, 0),
        new THREE.Vector3(0.36, -0.54, 0),
        new THREE.Vector3(-0.18, -0.56, 0)
      ]);
      var sawBow = new THREE.Mesh(new THREE.TubeGeometry(bowCurve, 24, 0.024, 8, false), matBluedSteel);
      sawBow.castShadow = true;
      var sawBlade = new THREE.Mesh(new THREE.BoxGeometry(0.012, 1.12, 0.018), matNickelSilver);
      sawBlade.position.set(-0.18, 0, 0);
      var sawClampTop = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.07, 12), matPolishedBrass);
      sawClampTop.position.set(-0.18, 0.56, 0);
      var sawClampBot = sawClampTop.clone();
      sawClampBot.position.set(-0.18, -0.56, 0);
      var sawHandle = new THREE.Mesh(new THREE.LatheGeometry([
        new THREE.Vector2(0.001, 0.0), new THREE.Vector2(0.055, 0.02), new THREE.Vector2(0.075, 0.18),
        new THREE.Vector2(0.068, 0.38), new THREE.Vector2(0.045, 0.46), new THREE.Vector2(0.001, 0.48)
      ], 16), matWalnutWood);
      sawHandle.position.set(-0.18, -1.06, 0);
      sawG.add(sawBow, sawBlade, sawClampTop, sawClampBot, sawHandle);
      rackGroup.add(sawG);

      markDecorativeNoRaycast(rackGroup);
      workshopGroup.add(rackGroup);
    })();

    // =========================================================================
    // 右4段工具棚（x = +9.6, z = -12.55）＋ 真鍮ウォールブラケット小作業灯 ＋ 一体成形16歯インボリュート歯車
    // =========================================================================
    var rightShelfGroup = new THREE.Group();
    rightShelfGroup.position.set(9.6, 0, -12.55);
    workshopGroup.add(rightShelfGroup);

    // 右棚上部の真鍮ウォールブラケット小作業灯（実体メッシュ: 壁面フランジ径0.28 + 曲管 + 真鍮ミニシェード径0.52 + 暖色球）
    (function buildShelfBrassSconce() {
      var sconceG = new THREE.Group();
      var flange = new THREE.Mesh(new THREE.LatheGeometry([
        new THREE.Vector2(0.001, 0.0), new THREE.Vector2(0.14, 0.0), new THREE.Vector2(0.135, 0.035),
        new THREE.Vector2(0.075, 0.065), new THREE.Vector2(0.001, 0.075)
      ], 22), matPolishedBrass);
      flange.rotation.x = Math.PI * 0.5;
      flange.position.set(9.6, 8.48, -13.32);

      var neckCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(9.6, 8.48, -13.26),
        new THREE.Vector3(9.6, 8.86, -12.62),
        new THREE.Vector3(9.6, 8.72, -12.05),
        new THREE.Vector3(9.6, 8.38, -11.85)
      ]);
      var neckTube = new THREE.Mesh(new THREE.TubeGeometry(neckCurve, 22, 0.034, 10, false), matPolishedBrass);

      var miniHead = new THREE.Group();
      miniHead.position.set(9.6, 8.35, -11.85);
      miniHead.rotation.x = 0.22;
      var miniSocket = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.078, 0.14, 16), matPolishedBrass);
      miniSocket.position.y = 0.06;
      var miniShadePts = [
        new THREE.Vector2(0.072, 0.0),
        new THREE.Vector2(0.14, -0.07),
        new THREE.Vector2(0.24, -0.21),
        new THREE.Vector2(0.26, -0.26),
        new THREE.Vector2(0.252, -0.26)
      ];
      var miniShadeGeo = new THREE.LatheGeometry(miniShadePts, 28);
      var miniShadeOut = new THREE.Mesh(miniShadeGeo, matPolishedBrass);
      var miniShadeIn = new THREE.Mesh(miniShadeGeo, matEnamelShadeInner);
      miniShadeIn.scale.setScalar(0.97);
      var miniBulb = new THREE.Mesh(new THREE.SphereGeometry(0.088, 14, 10), matSconceBulb);
      miniBulb.position.y = -0.13;
      miniHead.add(miniSocket, miniShadeOut, miniShadeIn, miniBulb);

      sconceG.add(flange, neckTube, miniHead);
      markDecorativeNoRaycast(sconceG);
      workshopGroup.add(sconceG);
    })();

    [-3.25, 3.25].forEach(function (sx) {
      var post = new THREE.Mesh(makeBeveledBoxGeo(0.28, 14.3, 1.12, 0.03), matShelfWood);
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
      color: 0x8e521c, roughness: 0.12, metalness: 0.05, transparent: true, opacity: 0.66, clearcoat: 0.95, envMapIntensity: 1.05
    });
    var matShelfJarTeal = new THREE.MeshPhysicalMaterial({
      color: 0x286864, roughness: 0.12, metalness: 0.05, transparent: true, opacity: 0.64, clearcoat: 0.95, envMapIntensity: 1.05
    });

    shelfYs.forEach(function (sy) {
      var plankGeo = makeBeveledBoxGeo(6.8, 0.22, 1.15, 0.03);
      normalizeTriplanarUVs(plankGeo, 0.16);
      var plank = new THREE.Mesh(plankGeo, matShelfWood);
      plank.position.set(0, sy, 0.02);
      plank.castShadow = true;
      plank.receiveShadow = true;
      rightShelfGroup.add(plank);
    });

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
      var cork = new THREE.Mesh(new THREE.LatheGeometry([
        new THREE.Vector2(0.001, 0.72), new THREE.Vector2(0.12, 0.72), new THREE.Vector2(0.145, 0.88), new THREE.Vector2(0.001, 0.88)
      ], 14), matCork);
      jG.add(jm, cork);
      rightShelfGroup.add(jG);
    });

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
      var bodyGeo = makeBeveledBoxGeo(bx.w, bx.h, bx.d, 0.03);
      normalizeTriplanarUVs(bodyGeo, 0.22);
      var body = new THREE.Mesh(bodyGeo, matWorkbenchOak);
      var plate = new THREE.Mesh(makeBeveledBoxGeo(0.36, 0.22, 0.025, 0.006), matPolishedBrass);
      plate.position.set(0, 0.02, bx.d * 0.5 + 0.01);
      var pull = new THREE.Mesh(new THREE.TorusGeometry(0.10, 0.024, 10, 18), matPolishedBrass);
      pull.position.set(0, -0.02, bx.d * 0.5 + 0.03);
      bG.add(body, plate, pull);
      rightShelfGroup.add(bG);
    });

    var spareArchRing = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.075, 12, 40, Math.PI * 1.35), matPolishedBrass);
    spareArchRing.position.set(1.85, 0.95, -0.22);
    spareArchRing.rotation.set(-0.14, -0.18, -0.16);
    rightShelfGroup.add(spareArchRing);

    // 右棚の予備歯車：トーラス＋箱を廃止し、16枚インボリュート台形歯＋4本スポーク抜き穴＋真鍮ハブボス＆キー溝で一体成形
    (function buildPrecisionSpokedGear() {
      var spareGearGroup = new THREE.Group();
      spareGearGroup.position.set(-0.15, 7.18, -0.18);
      spareGearGroup.rotation.set(-0.12, 0.12, 0.22);

      var teeth = 16;
      var rRoot = 0.80, rTip = 0.96;
      var gearShape = new THREE.Shape();
      var stepA = (Math.PI * 2) / teeth;
      for (var ti = 0; ti < teeth; ti++) {
        var a0 = ti * stepA;
        var p0 = a0 + stepA * 0.12;
        var p1 = a0 + stepA * 0.30;
        var p2 = a0 + stepA * 0.56;
        var p3 = a0 + stepA * 0.74;
        if (ti === 0) gearShape.moveTo(Math.cos(a0) * rRoot, Math.sin(a0) * rRoot);
        else gearShape.lineTo(Math.cos(a0) * rRoot, Math.sin(a0) * rRoot);
        gearShape.lineTo(Math.cos(p0) * rRoot, Math.sin(p0) * rRoot);
        gearShape.lineTo(Math.cos(p1) * rTip, Math.sin(p1) * rTip);
        gearShape.lineTo(Math.cos(p2) * rTip, Math.sin(p2) * rTip);
        gearShape.lineTo(Math.cos(p3) * rRoot, Math.sin(p3) * rRoot);
      }
      gearShape.closePath();

      // 4つの扇形スポーク抜き穴 (CW winding)
      var rIn = 0.28, rOut = 0.64;
      for (var q = 0; q < 4; q++) {
        var qa0 = q * Math.PI * 0.5 + 0.18;
        var qa1 = (q + 1) * Math.PI * 0.5 - 0.18;
        var hole = new THREE.Path();
        var segs = 10;
        hole.moveTo(Math.cos(qa0) * rIn, Math.sin(qa0) * rIn);
        for (var s1 = 0; s1 <= segs; s1++) {
          var aa = qa0 + (qa1 - qa0) * (1.0 - s1 / segs);
          if (s1 === 0) {
            hole.moveTo(Math.cos(qa1) * rIn, Math.sin(qa1) * rIn);
          } else {
            hole.lineTo(Math.cos(aa) * rIn, Math.sin(aa) * rIn);
          }
        }
        for (var s2 = 0; s2 <= segs; s2++) {
          var ab = qa0 + (qa1 - qa0) * (s2 / segs);
          hole.lineTo(Math.cos(ab) * rOut, Math.sin(ab) * rOut);
        }
        hole.closePath();
        gearShape.holes.push(hole);
      }

      // 中心軸穴＋キー溝 (CW)
      var bore = new THREE.Path();
      bore.absarc(0, 0, 0.11, 0, Math.PI * 2, true);
      gearShape.holes.push(bore);

      var gearGeo = new THREE.ExtrudeGeometry(gearShape, {
        depth: 0.10,
        bevelEnabled: true,
        bevelThickness: 0.018,
        bevelSize: 0.016,
        bevelSegments: 2,
        curveSegments: 16
      });
      gearGeo.translate(0, 0, -0.05);
      normalizeTriplanarUVs(gearGeo, 0.35);
      spareGearGroup.add(new THREE.Mesh(gearGeo, matPolishedBrass));

      // 中央の旋盤真鍮ハブボス＆キー溝スリット
      var hubBoss = new THREE.Mesh(new THREE.LatheGeometry([
        new THREE.Vector2(0.11, -0.10), new THREE.Vector2(0.25, -0.10), new THREE.Vector2(0.24, 0.10), new THREE.Vector2(0.11, 0.10)
      ], 24), matPolishedBrass);
      hubBoss.rotation.x = Math.PI * 0.5;
      var keyway = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.05, 0.22), matAbyssBlack);
      keyway.position.set(0, 0.115, 0);
      spareGearGroup.add(hubBoss, keyway);
      rightShelfGroup.add(spareGearGroup);
    })();
    markDecorativeNoRaycast(rightShelfGroup);

    // 左2段小棚（x = -13.2, z = -12.75）：中空巻き紙図面筒（革帯＋真鍮バックル）＆ 真鍮キャップ付きサドルレザー図面ケース
    var leftShelfGroup = new THREE.Group();
    leftShelfGroup.position.set(-13.2, 0, -12.75);
    workshopGroup.add(leftShelfGroup);
    [2.4, 5.1].forEach(function (ly) {
      var lpGeo = makeBeveledBoxGeo(3.6, 0.20, 0.85, 0.03);
      normalizeTriplanarUVs(lpGeo, 0.16);
      var lp = new THREE.Mesh(lpGeo, matShelfWood);
      lp.position.set(0, ly, 0);
      leftShelfGroup.add(lp);
    });
    (function buildCraftBlueprintTubes() {
      var parchmentMat = new THREE.MeshStandardMaterial({
        map: texSet.linen.map,
        color: 0xd8c39e,
        roughness: 0.82,
        side: THREE.DoubleSide
      });

      // ① 中空巻き紙図面筒＋サドルレザー締め革帯＋真鍮バックル
      var scroll1 = new THREE.Group();
      scroll1.position.set(-0.74, 5.34, 0.05);
      scroll1.rotation.y = 0.15;
      var outerRoll = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.135, 1.46, 20, 1, true), parchmentMat);
      outerRoll.rotation.z = Math.PI * 0.5;
      var innerRoll = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.098, 1.50, 16, 1, true), parchmentMat);
      innerRoll.rotation.z = Math.PI * 0.5;
      var boreDark = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.092, 1.42, 14), matAbyssBlack);
      boreDark.rotation.z = Math.PI * 0.5;
      var leatherBand = new THREE.Mesh(new THREE.CylinderGeometry(0.143, 0.143, 0.16, 20), matSaddleLeather);
      leatherBand.rotation.z = Math.PI * 0.5;
      var buckle = new THREE.Mesh(makeBeveledBoxGeo(0.07, 0.06, 0.03, 0.008), matPolishedBrass);
      buckle.position.set(0, 0.06, 0.145);
      scroll1.add(outerRoll, innerRoll, boreDark, leatherBand, buckle);
      leftShelfGroup.add(scroll1);

      // ② 真鍮キャップ付きサドルレザー製図面ケース
      var case2 = new THREE.Group();
      case2.position.set(-0.22, 5.35, 0.25);
      case2.rotation.y = -0.14;
      var leatherTube = new THREE.Mesh(new THREE.CylinderGeometry(0.142, 0.142, 1.32, 22), matSaddleLeather);
      leatherTube.rotation.z = Math.PI * 0.5;
      var capGeo = new THREE.LatheGeometry([
        new THREE.Vector2(0.001, 0.14), new THREE.Vector2(0.152, 0.14), new THREE.Vector2(0.154, 0.0), new THREE.Vector2(0.142, 0.0)
      ], 22);
      var capL = new THREE.Mesh(capGeo, matPolishedBrass);
      capL.rotation.z = Math.PI * 0.5;
      capL.position.x = -0.60;
      var capR = new THREE.Mesh(capGeo, matPolishedBrass);
      capR.rotation.z = -Math.PI * 0.5;
      capR.position.x = 0.60;
      var strapRing = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.011, 8, 16), matPolishedBrass);
      strapRing.position.set(0.45, 0.16, 0);
      case2.add(leatherTube, capL, capR, strapRing);
      leftShelfGroup.add(case2);
    })();
    [-0.8, 0.75].forEach(function (lx, idx) {
      var sBoxGeo = makeBeveledBoxGeo(1.25, 0.72, 0.68, 0.03);
      normalizeTriplanarUVs(sBoxGeo, 0.22);
      var sBox = new THREE.Mesh(sBoxGeo, matWorkbenchOak);
      sBox.position.set(lx, 2.86, 0.04);
      sBox.rotation.y = idx === 0 ? 0.05 : -0.07;
      var sPull = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.02, 8, 16), matPolishedBrass);
      sPull.position.set(0, 0, 0.35);
      sBox.add(sPull);
      leftShelfGroup.add(sBox);
    });
    markDecorativeNoRaycast(leftShelfGroup);

    // =========================================================================
    // 空間構築（作業机：9枚ハギ古材スモークオーク・面取り8角テーパー脚・鋼L字金具・旋盤真鍮フェルール袴金具）
    // =========================================================================
    var deskGroup = new THREE.Group();
    scene.add(deskGroup);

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

    var trimFront = new THREE.Mesh(makeBeveledBoxGeo(20.3, 0.24, 0.14, 0.03), matWorkbenchApronOak);
    trimFront.position.set(-0.8, -0.52, 9.55);
    var trimBack = new THREE.Mesh(makeBeveledBoxGeo(20.3, 0.24, 0.14, 0.03), matWorkbenchApronOak);
    trimBack.position.set(-0.8, -0.52, -6.05);
    var trimLeft = new THREE.Mesh(makeBeveledBoxGeo(0.14, 0.24, 15.1, 0.03), matWorkbenchApronOak);
    trimLeft.position.set(-11.20, -0.52, 1.75);
    var trimRight = new THREE.Mesh(makeBeveledBoxGeo(0.14, 0.24, 15.1, 0.03), matWorkbenchApronOak);
    trimRight.position.set(9.60, -0.52, 1.75);
    deskGroup.add(trimFront, trimBack, trimLeft, trimRight);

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

    var apronGeo = makeBeveledBoxGeo(18.8, 1.45, 13.6, 0.04);
    normalizeTriplanarUVs(apronGeo, 0.12);
    var apronBox = new THREE.Mesh(apronGeo, matWorkbenchApronOak);
    apronBox.position.set(-0.8, -1.465, 2.25);
    apronBox.castShadow = true;
    apronBox.receiveShadow = true;
    deskGroup.add(apronBox);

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
      var dFrontGeo = makeBeveledBoxGeo(7.4, 1.05, 0.18, 0.045);
      normalizeTriplanarUVs(dFrontGeo, 0.16);
      var dFront = new THREE.Mesh(dFrontGeo, matWorkbenchOak);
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

    // 素の4角錐台を廃止：角に面取り（ベベル幅 0.045）を施した8角断面テーパー角脚 ＋ 黒染め鋼L字プレート＆真鍮六角ボルト ＋ 旋盤真鍮フェルール袴金具（高さ 0.52）＆黒ゴム底パッド
    var chamferedTaperLegGeo = (function () {
      function makeChamferLoop(halfW, bev) {
        var a = halfW, b = halfW - bev;
        return [
          [-b, -a], [b, -a], [a, -b], [a, b],
          [b, a], [-b, a], [-a, b], [-a, -b]
        ];
      }
      var topLoop = makeChamferLoop(0.41, 0.045);
      var botLoop = makeChamferLoop(0.28, 0.036);
      var yTop = -0.74, yBot = -5.94;
      var positions = [];
      var indices = [];
      for (var i = 0; i < 8; i++) {
        var ni = (i + 1) & 7;
        var base = positions.length / 3;
        positions.push(
          topLoop[i][0], yTop, topLoop[i][1],
          topLoop[ni][0], yTop, topLoop[ni][1],
          botLoop[ni][0], yBot, botLoop[ni][1],
          botLoop[i][0], yBot, botLoop[i][1]
        );
        indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
      }
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setIndex(indices);
      normalizeTriplanarUVs(geo, 0.14);
      return geo;
    })();

    var legBrassFerruleGeo = (function () {
      var pts = [
        new THREE.Vector2(0.001, 0.0),
        new THREE.Vector2(0.35, 0.0),
        new THREE.Vector2(0.34, 0.08),
        new THREE.Vector2(0.31, 0.44),
        new THREE.Vector2(0.335, 0.49),
        new THREE.Vector2(0.31, 0.52),
        new THREE.Vector2(0.001, 0.52)
      ];
      return new THREE.LatheGeometry(pts, 28);
    })();
    var legRubberSoleGeo = new THREE.CylinderGeometry(0.35, 0.365, 0.07, 24);
    var hexBoltHeadGeo = new THREE.CylinderGeometry(0.052, 0.052, 0.038, 6);

    var legCoords = [
      [-9.8, -4.8, -1, -1], [8.2, -4.8, 1, -1],
      [-9.8, 8.6, -1, 1], [8.2, 8.6, 1, 1]
    ];
    legCoords.forEach(function (lc) {
      var lx = lc[0], lz = lc[1], sx = lc[2], sz = lc[3];
      var dLeg = new THREE.Mesh(chamferedTaperLegGeo, matWorkbenchApronOak);
      dLeg.position.set(lx, 0, lz);
      dLeg.castShadow = true;
      dLeg.receiveShadow = true;
      deskGroup.add(dLeg);

      // 幕板との接合部：黒染め鋼L字プレート＋真鍮六角ボルト頭（各脚2発）
      var plateZ = new THREE.Mesh(makeBeveledBoxGeo(0.68, 0.48, 0.05, 0.01), matBluedSteel);
      plateZ.position.set(lx, -2.28, lz + sz * 0.40);
      var plateX = new THREE.Mesh(makeBeveledBoxGeo(0.05, 0.48, 0.68, 0.01), matBluedSteel);
      plateX.position.set(lx + sx * 0.40, -2.28, lz);
      deskGroup.add(plateZ, plateX);

      [-0.18, 0.18].forEach(function (bo) {
        var b1 = new THREE.Mesh(hexBoltHeadGeo, matPolishedBrass);
        b1.rotation.x = Math.PI * 0.5;
        b1.position.set(lx + bo, -2.28, lz + sz * 0.43);
        var b2 = new THREE.Mesh(hexBoltHeadGeo, matPolishedBrass);
        b2.rotation.z = Math.PI * 0.5;
        b2.position.set(lx + sx * 0.43, -2.28, lz + bo);
        deskGroup.add(b1, b2);
      });

      // 床との接地端：旋盤真鍮フェルール（袴金具 高さ 0.52）＋加硫黒ゴム底パッド
      var ferrule = new THREE.Mesh(legBrassFerruleGeo, matPolishedBrass);
      ferrule.position.set(lx, -6.43, lz);
      ferrule.castShadow = true;
      var sole = new THREE.Mesh(legRubberSoleGeo, matVulcanizedRubber);
      sole.position.set(lx, -6.465, lz);
      deskGroup.add(ferrule, sole);

      var legFloorAO = new THREE.Mesh(sharedGeo.aoDisc, matContactShadowAO);
      legFloorAO.rotation.x = -Math.PI * 0.5;
      legFloorAO.position.set(lx, -6.48, lz);
      legFloorAO.scale.set(2.2, 2.2, 1);
      workshopGroup.add(legFloorAO);
    });

    [-9.8, 8.2].forEach(function (lx) {
      var sideStr = new THREE.Mesh(makeBeveledBoxGeo(0.42, 0.46, 13.4, 0.03), matWorkbenchApronOak);
      sideStr.position.set(lx, -5.35, 1.9);
      deskGroup.add(sideStr);
    });
    var centerStr = new THREE.Mesh(makeBeveledBoxGeo(18.0, 0.44, 0.46, 0.03), matWorkbenchApronOak);
    centerStr.position.set(-0.8, -5.35, 1.9);
    deskGroup.add(centerStr);
    markDecorativeNoRaycast(deskGroup);
    markDecorativeNoRaycast(workshopGroup);

    // =========================================================================
    // 真鍮グースネック＆深緑ホーローシェード作業灯（keySpotLight 位置と整合）
    // =========================================================================
    var workLampGroup = new THREE.Group();
    scene.add(workLampGroup);

    var clampTop = new THREE.Mesh(makeBeveledBoxGeo(0.66, 0.22, 0.92, 0.03), matBluedSteel);
    clampTop.position.set(5.6, 0.10, -5.65);
    var clampSpine = new THREE.Mesh(makeBeveledBoxGeo(0.62, 1.16, 0.24, 0.03), matBluedSteel);
    clampSpine.position.set(5.6, -0.38, -6.08);
    var clampBot = new THREE.Mesh(makeBeveledBoxGeo(0.66, 0.20, 0.86, 0.03), matBluedSteel);
    clampBot.position.set(5.6, -0.86, -5.68);
    var clampCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.30, 0.42, 24), matPolishedBrass);
    clampCollar.position.set(5.6, 0.36, -5.42);
    workLampGroup.add(clampTop, clampSpine, clampBot, clampCollar);

    var lampArmCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(5.6, 0.45, -5.40),
      new THREE.Vector3(5.88, 5.6, -4.45),
      new THREE.Vector3(5.52, 11.1, -1.95),
      new THREE.Vector3(5.05, 13.05, 0.95),
      new THREE.Vector3(4.58, 12.15, 2.95)
    ]);
    var lampArmMesh = new THREE.Mesh(new THREE.TubeGeometry(lampArmCurve, 44, 0.11, 14, false), matPolishedBrass);
    workLampGroup.add(lampArmMesh);

    var lampHeadGroup = new THREE.Group();
    lampHeadGroup.position.set(4.58, 12.15, 2.95);
    lampHeadGroup.lookAt(0.05, 2.35, 0.85);
    workLampGroup.add(lampHeadGroup);

    var socketMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.42, 24), matPolishedBrass);
    socketMesh.rotation.x = Math.PI * 0.5;
    lampHeadGroup.add(socketMesh);

    var shadePts = [
      new THREE.Vector2(0.23, 0.14),
      new THREE.Vector2(0.38, 0.26),
      new THREE.Vector2(0.78, 0.62),
      new THREE.Vector2(1.08, 0.96),
      new THREE.Vector2(1.05, 0.96)
    ];
    var shadeGeo = new THREE.LatheGeometry(shadePts, 36);
    shadeGeo.rotateX(Math.PI * 0.5);
    var shadeOuter = new THREE.Mesh(shadeGeo, matEnamelShadeOuter);
    var shadeInner = new THREE.Mesh(shadeGeo, matEnamelShadeInner);
    shadeInner.scale.setScalar(0.985);
    var shadeBrassLip = new THREE.Mesh(new THREE.TorusGeometry(1.065, 0.028, 10, 36), matPolishedBrass);
    shadeBrassLip.position.z = 0.96;
    var filamentBulb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12), matLampBulb);
    filamentBulb.position.z = 0.48;
    lampHeadGroup.add(shadeOuter, shadeInner, shadeBrassLip, filamentBulb);
    markDecorativeNoRaycast(workLampGroup);

    // =========================================================================
    // 机上小道具 ＆ 第1層：前景エッジシルエット（z = +7.8 〜 +9.4：卓上木工バイス ＆ リネンウエス＋真鍮ピンセット）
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

    // (1) 左中手前 (-9.5, +3.1)：旋盤ウォールナット浅木皿 ＋ 予備2層吹きガラス玉3個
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

    // (2) 右手前 (+7.55, +5.95)：精密ノギス ＋ 6本フルート溝付きドライバー（鍛造テーパーマイナス刃）＋ 螺旋ネジ山付き小ネジ3本
    addDeskAO(7.65, 6.05, 2.9, 1.9);
    var caliperGroup = new THREE.Group();
    caliperGroup.position.set(7.55, 0.045, 5.95);
    caliperGroup.rotation.y = 0.44;
    propsGroup.add(caliperGroup);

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

    // 6本縦フルート溝入りウォールナット柄＋ローレット段差真鍮口金＋平鍛造テーパーマイナス刃のドライバー
    addDeskAO(8.35, 6.85, 2.2, 0.9);
    (function buildCraftScrewdriver() {
      var driverGroup = new THREE.Group();
      driverGroup.position.set(8.35, 0.18, 6.85);
      driverGroup.rotation.y = -0.26;
      driverGroup.rotation.z = 0.03;
      propsGroup.add(driverGroup);

      // 6溝フルート断面による木柄メッシュ
      var lenSegs = 16, radSegs = 36;
      var prof = [
        [0.0, 0.002], [0.06, 0.14], [0.22, 0.195], [0.46, 0.195],
        [0.64, 0.18], [0.78, 0.115], [0.88, 0.132], [0.92, 0.118]
      ];
      function evalHandleR(t) {
        var x = t * 0.92;
        for (var i = 0; i < prof.length - 1; i++) {
          if (x >= prof[i][0] && x <= prof[i + 1][0]) {
            var f = (x - prof[i][0]) / (prof[i + 1][0] - prof[i][0]);
            return prof[i][1] + (prof[i + 1][1] - prof[i][1]) * f;
          }
        }
        return 0.118;
      }
      var hPos = [], hIdx = [];
      for (var iu = 0; iu <= lenSegs; iu++) {
        var tu = iu / lenSegs;
        var px = -0.95 + tu * 0.92;
        var baseR = evalHandleR(tu);
        var fluteMask = Math.sin(Math.min(1, Math.max(0, (tu - 0.14) / 0.60)) * Math.PI);
        for (var iv = 0; iv <= radSegs; iv++) {
          var ang = (iv / radSegs) * Math.PI * 2;
          var groove = Math.max(0, Math.cos(ang * 6)) * 0.026 * fluteMask;
          var r = Math.max(0.002, baseR - groove);
          hPos.push(px, Math.cos(ang) * r, Math.sin(ang) * r);
        }
      }
      var stride = radSegs + 1;
      for (var a = 0; a < lenSegs; a++) {
        for (var b = 0; b < radSegs; b++) {
          var i0 = a * stride + b, i1 = i0 + 1, i2 = i0 + stride, i3 = i2 + 1;
          hIdx.push(i0, i1, i2, i1, i3, i2);
        }
      }
      var dHandleGeo = new THREE.BufferGeometry();
      dHandleGeo.setAttribute('position', new THREE.Float32BufferAttribute(hPos, 3));
      dHandleGeo.setIndex(hIdx);
      normalizeTriplanarUVs(dHandleGeo, 0.8);
      var dHandle = new THREE.Mesh(dHandleGeo, matWalnutWood);
      dHandle.castShadow = true;

      // 段差ビード＆ローレット入り真鍮口金フェルール
      var ferrulePts = [
        new THREE.Vector2(0.044, 0.0), new THREE.Vector2(0.128, 0.0), new THREE.Vector2(0.136, 0.03),
        new THREE.Vector2(0.118, 0.06), new THREE.Vector2(0.126, 0.13), new THREE.Vector2(0.106, 0.19), new THREE.Vector2(0.044, 0.20)
      ];
      var dFerruleGeo = new THREE.LatheGeometry(ferrulePts, 24);
      dFerruleGeo.rotateZ(-Math.PI * 0.5);
      var dFerrule = new THREE.Mesh(dFerruleGeo, matPolishedBrass);
      dFerrule.position.x = -0.03;

      var dShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.90, 16), matBluedSteel);
      dShaft.rotation.z = Math.PI * 0.5;
      dShaft.position.x = 0.60;
      dShaft.castShadow = true;

      // 平たく鍛造テーパー成形されたマイナス刃先
      var wedgeShape = new THREE.Shape();
      wedgeShape.moveTo(0.0, -0.042);
      wedgeShape.lineTo(0.11, -0.056);
      wedgeShape.lineTo(0.24, -0.009);
      wedgeShape.lineTo(0.24, 0.009);
      wedgeShape.lineTo(0.11, 0.056);
      wedgeShape.lineTo(0.0, 0.042);
      wedgeShape.closePath();
      var tipGeo = new THREE.ExtrudeGeometry(wedgeShape, { depth: 0.11, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 1 });
      tipGeo.translate(0, 0, -0.055);
      var dTip = new THREE.Mesh(tipGeo, matBluedSteel);
      dTip.position.x = 1.02;

      driverGroup.add(dHandle, dFerrule, dShaft, dTip);
    })();

    // 皿頭マイナス割り溝＋螺旋ネジ山4段を持つ真鍮小ネジ3本
    (function buildThreadedTinyScrews() {
      var screwThreadPts = [
        new THREE.Vector2(0.001, 0.0),
        new THREE.Vector2(0.022, 0.012),
        new THREE.Vector2(0.042, 0.026), new THREE.Vector2(0.026, 0.038),
        new THREE.Vector2(0.044, 0.052), new THREE.Vector2(0.026, 0.064),
        new THREE.Vector2(0.044, 0.078), new THREE.Vector2(0.026, 0.090),
        new THREE.Vector2(0.044, 0.104), new THREE.Vector2(0.028, 0.116),
        new THREE.Vector2(0.036, 0.132),
        new THREE.Vector2(0.082, 0.158),
        new THREE.Vector2(0.080, 0.176),
        new THREE.Vector2(0.048, 0.188),
        new THREE.Vector2(0.001, 0.190)
      ];
      var screwBodyGeo = new THREE.LatheGeometry(screwThreadPts, 18);
      var screwSlotGeo = new THREE.BoxGeometry(0.145, 0.024, 0.020);

      var tinyScrewSpecs = [
        { x: 6.95, z: 7.25, stand: true, ry: 0.4 },
        { x: 7.24, z: 7.44, stand: false, ry: 1.15 },
        { x: 7.12, z: 7.00, stand: false, ry: -0.65 }
      ];
      tinyScrewSpecs.forEach(function (ts, idx) {
        var sg = new THREE.Group();
        sg.position.set(ts.x, ts.stand ? 0.0 : 0.062, ts.z);
        var sBody = new THREE.Mesh(screwBodyGeo, pinBrassVariants[idx % 3]);
        sBody.castShadow = true;
        var sSlot = new THREE.Mesh(screwSlotGeo, matBluedSteel);
        sSlot.position.y = 0.182;
        sSlot.rotation.y = idx * 0.9;
        sg.add(sBody, sSlot);
        if (!ts.stand) {
          sg.rotation.y = ts.ry;
          sg.rotation.z = Math.PI * 0.46;
        }
        propsGroup.add(sg);
      });
    })();

    // (3) 右奥机角 (+7.55, -3.35)：旋盤真鍮アンティーク油差し ＋ 木製ボビン3個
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
    var oilerSpout = new THREE.Mesh(buildTaperedCurveTubeGeo(spoutCurve, 18, 0.042, 0.016, 10), matPolishedBrass);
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

    // (4) 第1層・前景エッジシルエット右 (8.55, 0.0, 8.75)：机縁クランプ固定の小型鋳鉄＆真鍮スクリュー卓上木工バイス
    addDeskAO(8.55, 8.65, 2.2, 1.9);
    (function buildForegroundTableVise() {
      var viseG = new THREE.Group();
      viseG.position.set(8.55, 0.0, 8.75);
      viseG.rotation.y = -0.14;

      // 鋳鉄固定ベース＆背面固定口金
      var rearBase = new THREE.Mesh(makeBeveledBoxGeo(1.15, 0.34, 0.82, 0.04), matCastIron);
      rearBase.position.set(0, 0.17, -0.12);
      rearBase.castShadow = true;
      var rearJaw = new THREE.Mesh(makeBeveledBoxGeo(1.15, 0.62, 0.26, 0.035), matCastIron);
      rearJaw.position.set(0, 0.52, -0.22);
      rearJaw.castShadow = true;

      // 机手前縁を挟み込む下部Cクランプヨーク＆締付ネジ
      var underSpine = new THREE.Mesh(makeBeveledBoxGeo(0.46, 1.08, 0.24, 0.03), matCastIron);
      underSpine.position.set(0, -0.36, 0.66);
      var underFoot = new THREE.Mesh(makeBeveledBoxGeo(0.46, 0.20, 0.62, 0.025), matCastIron);
      underFoot.position.set(0, -0.86, 0.44);
      var clampScrew = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.48, 14), matPolishedBrass);
      clampScrew.position.set(0, -0.92, 0.32);

      // 2本の鋼ガイドロッド＋手前可動口金
      [-0.38, 0.38].forEach(function (gx) {
        var gRod = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 1.06, 14), matNickelSilver);
        gRod.rotation.x = Math.PI * 0.5;
        gRod.position.set(gx, 0.36, 0.16);
        viseG.add(gRod);
      });
      var frontJaw = new THREE.Mesh(makeBeveledBoxGeo(1.15, 0.58, 0.24, 0.035), matCastIron);
      frontJaw.position.set(0, 0.50, 0.34);
      frontJaw.castShadow = true;

      // 口金間に挟まれた加工途中のリッチウォールナット小木片
      var clampedBlock = new THREE.Mesh(makeBeveledBoxGeo(0.76, 0.54, 0.30, 0.03), matWalnutWood);
      clampedBlock.position.set(0.04, 0.72, 0.06);
      clampedBlock.rotation.z = 0.03;
      clampedBlock.castShadow = true;

      // 手前に突き出た旋盤真鍮送りネジボス＆T字送りハンドル（長さ 0.95）
      var leadScrew = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.72, 18), matPolishedBrass);
      leadScrew.rotation.x = Math.PI * 0.5;
      leadScrew.position.set(0, 0.40, 0.42);
      var screwBoss = new THREE.Mesh(new THREE.LatheGeometry([
        new THREE.Vector2(0.001, 0.0), new THREE.Vector2(0.145, 0.0), new THREE.Vector2(0.155, 0.12),
        new THREE.Vector2(0.115, 0.22), new THREE.Vector2(0.001, 0.24)
      ], 22), matPolishedBrass);
      screwBoss.rotation.x = Math.PI * 0.5;
      screwBoss.position.set(0, 0.40, 0.54);

      var tBar = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.95, 14), matPolishedBrass);
      tBar.rotation.z = 1.18;
      tBar.position.set(0, 0.40, 0.70);
      tBar.castShadow = true;
      [-0.47, 0.47].forEach(function (endOff) {
        var ballEnd = new THREE.Mesh(new THREE.SphereGeometry(0.058, 12, 10), matPolishedBrass);
        ballEnd.position.set(-Math.sin(1.18) * endOff, 0.40 + Math.cos(1.18) * endOff, 0.70);
        viseG.add(ballEnd);
      });

      viseG.add(rearBase, rearJaw, underSpine, underFoot, clampScrew, frontJaw, clampedBlock, leadScrew, screwBoss, tBar);
      propsGroup.add(viseG);
    })();

    // (5) 第1層・前景エッジシルエット左 (-10.15, 0.0, 8.35)：折り畳まれた亜麻色リネン職人ウエス（1.5 × 1.1 曲面）＋ 真鍮V字ピンセット（1.35）
    addDeskAO(-10.15, 8.35, 2.0, 1.55);
    (function buildForegroundClothAndTweezers() {
      var fgLeft = new THREE.Group();
      fgLeft.position.set(-10.15, 0.0, 8.35);
      fgLeft.rotation.y = 0.28;

      // 厚みと自然な折り皺を持つ2層折り畳みリネンウエス曲面メッシュ (1.5 × 1.1)
      function makeClothLayerGeo(w, d, yBase, waveAmp, phase) {
        var nx = 18, nz = 14;
        var pos = [], uvs = [], idx = [];
        for (var iz = 0; iz <= nz; iz++) {
          var vz = iz / nz;
          var z = (vz - 0.5) * d;
          var edgePinchZ = Math.sin(vz * Math.PI);
          for (var ix = 0; ix <= nx; ix++) {
            var vx = ix / nx;
            var x = (vx - 0.5) * w;
            var edgePinchX = Math.sin(vx * Math.PI);
            var fold = Math.sin(vx * 7.2 + vz * 2.4 + phase) * waveAmp * edgePinchX * edgePinchZ
              + Math.cos(vz * 5.0 - vx * 1.8) * (waveAmp * 0.55) * edgePinchZ;
            var dome = edgePinchX * edgePinchZ * 0.032;
            pos.push(x, yBase + dome + fold, z);
            uvs.push(vx, vz);
          }
        }
        var st = nx + 1;
        for (var a = 0; a < nz; a++) {
          for (var b = 0; b < nx; b++) {
            var i0 = a * st + b, i1 = i0 + 1, i2 = i0 + st, i3 = i2 + 1;
            idx.push(i0, i2, i1, i1, i2, i3);
          }
        }
        var geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geo.setIndex(idx);
        geo.computeVertexNormals();
        return geo;
      }

      var lowerFold = new THREE.Mesh(makeClothLayerGeo(1.52, 1.12, 0.012, 0.022, 0.0), matLinenCloth);
      lowerFold.castShadow = true;
      lowerFold.receiveShadow = true;
      var upperFold = new THREE.Mesh(makeClothLayerGeo(1.34, 0.94, 0.044, 0.026, 1.4), matLinenCloth);
      upperFold.position.set(0.05, 0, -0.04);
      upperFold.rotation.y = -0.09;
      upperFold.castShadow = true;
      upperFold.receiveShadow = true;
      fgLeft.add(lowerFold, upperFold);

      // ウエスの上に置かれた真鍮製ピンセット（全長 1.35、V字バネ板構造）
      var tweezerG = new THREE.Group();
      tweezerG.position.set(0.04, 0.095, -0.02);
      tweezerG.rotation.y = -0.48;
      tweezerG.rotation.z = -0.02;

      [-1, 1].forEach(function (side) {
        var armCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.675, 0.0, 0.0),
          new THREE.Vector3(-0.20, 0.012, side * 0.046),
          new THREE.Vector3(0.36, 0.015, side * 0.054),
          new THREE.Vector3(0.675, 0.004, side * 0.014)
        ]);
        var armGeo = buildTaperedCurveTubeGeo(armCurve, 18, 0.024, 0.009, 6);
        armGeo.scale(1.0, 1.85, 0.45);
        var armMesh = new THREE.Mesh(armGeo, matPolishedBrass);
        armMesh.castShadow = true;
        tweezerG.add(armMesh);
      });
      var heelWeld = new THREE.Mesh(makeBeveledBoxGeo(0.16, 0.075, 0.036, 0.008), matPolishedBrass);
      heelWeld.position.x = -0.62;
      tweezerG.add(heelWeld);
      fgLeft.add(tweezerG);

      propsGroup.add(fgLeft);
    })();
    markDecorativeNoRaycast(propsGroup);

    // =========================================================================
    // 傾斜盤面筐体グループ（26度傾斜）＆ 分割タイト接触AO（巨大単一黒円 underCabinetAO を廃止）
    // =========================================================================
    var tiltRad = (M.boardTiltDeg * Math.PI) / 180;
    var boardGroup = new THREE.Group();
    boardGroup.position.set(0.45, 4.18, 0.35);
    boardGroup.rotation.x = -Math.PI * 0.5 + tiltRad;
    scene.add(boardGroup);

    // 4分割タイト接地接触影（足元は漆黒に締まり、机天板外周のオーク木目と工具へスポット光を通す）
    var cabinetAOGroup = new THREE.Group();
    scene.add(cabinetAOGroup);
    function addSplitCabinetAO(px, py, pz, sx, sz, mat) {
      var m = new THREE.Mesh(sharedGeo.aoDisc, mat);
      m.rotation.x = -Math.PI * 0.5;
      m.position.set(px, py, pz);
      m.scale.set(sx, sz, 1);
      m.raycast = noopRaycast;
      cabinetAOGroup.add(m);
    }
    // ① フロントクレードル横桟直下
    addSplitCabinetAO(0.65, 0.008, 7.58, 11.4, 2.2, matContactShadowAO);
    // ② 部品箱クレードル直下
    addSplitCabinetAO(-6.50, 0.008, 6.45, 3.2, 2.4, matContactShadowAO);
    // ③ 背面脚・ストレッチャー直下
    addSplitCabinetAO(0.45, 0.008, -3.68, 10.6, 2.0, matContactShadowAO);
    // ④ 傾斜筐体直下のコア投影楕円（opacity: 0.52）
    addSplitCabinetAO(-0.35, 0.007, 1.85, 11.8, 9.6, matCabinetCoreAO);

    var cradleSupportGroup = new THREE.Group();
    scene.add(cradleSupportGroup);

    var rubberFootGeo = new THREE.CylinderGeometry(0.34, 0.36, 0.12, 24);
    var footCoords = [
      [-6.85, 6.45],
      [-4.15, 7.62],
      [5.45, 7.62],
      [-4.15, -3.68],
      [5.05, -3.68]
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

    var frontCradleBeam = new THREE.Mesh(makeBeveledBoxGeo(10.6, 0.44, 0.88, 0.05), matWalnutWood);
    frontCradleBeam.position.set(0.65, 0.34, 7.58);
    frontCradleBeam.castShadow = true;
    frontCradleBeam.receiveShadow = true;
    cradleSupportGroup.add(frontCradleBeam);

    var chestCradleBlock = new THREE.Mesh(makeBeveledBoxGeo(2.3, 0.58, 0.92, 0.05), matWalnutWood);
    chestCradleBlock.position.set(-6.50, 0.40, 6.45);
    chestCradleBlock.castShadow = true;
    cradleSupportGroup.add(chestCradleBlock);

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

      var braceCurve = new THREE.LineCurve3(
        new THREE.Vector3(lx, 2.25, -3.40),
        new THREE.Vector3(lx, 3.35, -0.65)
      );
      var braceMesh = new THREE.Mesh(new THREE.TubeGeometry(braceCurve, 8, 0.075, 12, false), matPolishedBrass);
      braceMesh.castShadow = true;
      cradleSupportGroup.add(braceMesh);
    });

    var rearStretcher = new THREE.Mesh(makeBeveledBoxGeo(9.4, 0.38, 0.36, 0.04), matWalnutWood);
    rearStretcher.position.set(0.45, 1.65, -3.68);
    rearStretcher.castShadow = true;
    rearStretcher.receiveShadow = true;
    cradleSupportGroup.add(rearStretcher);
    markDecorativeNoRaycast(cradleSupportGroup);

    // =========================================================================
    // 筐体本体（1. 立体頂点変位フェルト盤面 60×90分割 ＋ 外周＆レール玉縁パイピング）
    // =========================================================================
    var feltBedMesh = new THREE.Mesh(new THREE.BufferGeometry(), matPlayfieldFelt);
    feltBedMesh.receiveShadow = true;
    boardGroup.add(feltBedMesh);

    var backBoardMesh = new THREE.Mesh(new THREE.BufferGeometry(), matWalnutWood);
    backBoardMesh.castShadow = true;
    backBoardMesh.receiveShadow = true;
    boardGroup.add(backBoardMesh);

    var stageBoardCache = {};
    var activeFeltEntry = null;

    // 盤面任意座標 (bx, by) における立体羅紗Z変位 Δz（ポケット皿モミ引き込み・木枠タッカー引き込み・走行轍凹み）
    function evalFeltSurfaceZ(bx, by, stageTable, feltTex) {
      var dz = 0.0;

      // ① ポケット穴縁の皿モミ引き込み (pk.radius*0.88 <= r <= pk.radius*1.65 で最大 -0.026)
      var pockets = stageTable.pockets || [];
      for (var i = 0; i < pockets.length; i++) {
        var pk = pockets[i];
        var dx = bx - pk.x, dy = by - pk.y;
        var r = Math.sqrt(dx * dx + dy * dy);
        var rIn = pk.radius * 0.88;
        var rOut = pk.radius * 1.65;
        if (r <= rIn) {
          dz -= 0.026;
        } else if (r <= rOut) {
          var t = 1.0 - (r - rIn) / (pk.radius * 0.77);
          dz -= 0.026 * t * t;
        }
      }

      // ② 木枠・仕切りレール・下部エプロン際のタッカー留め引き込み (d < 0.35 で最大 -0.014)
      var dFrame;
      if (by <= M.archCenterY) {
        dFrame = Math.min(Math.abs(bx - M.leftX), Math.abs(M.outerRightX - bx));
      } else {
        var ar = Math.sqrt((bx - M.archCenterX) * (bx - M.archCenterX) + (by - M.archCenterY) * (by - M.archCenterY));
        dFrame = Math.abs(M.archRadius - ar);
      }
      if (by >= M.bottomY - 0.25 && by <= M.dividerTopY + 0.30) {
        var dDiv = Math.abs(bx - (M.dividerX + 0.05)) - 0.07;
        if (dDiv < 0) dDiv = 0;
        if (dDiv < dFrame) dFrame = dDiv;
      }
      if (by < -4.4) {
        var dAprL = Math.max(0, distPointToSeg2D(bx, by, M.leftX + 0.05, -4.75, -1.85, -7.20) - 0.11);
        var dAprR = Math.max(0, distPointToSeg2D(bx, by, M.dividerX - 0.05, -4.75, 1.65, -7.20) - 0.11);
        var dBot = Math.abs(by - (M.bottomY - 0.28));
        dFrame = Math.min(dFrame, dAprL, dAprR, dBot);
      }
      if (dFrame < 0.35) {
        var tf = 1.0 - dFrame / 0.35;
        dz -= 0.014 * tf * tf;
      }

      // ③ 発射レーンおよび主要走行軌道の摩耗轍凹み (Δz -= 0.009 * wear)
      if (feltTex && feltTex.sampleWear) {
        dz -= 0.009 * feltTex.sampleWear(bx, by);
      }
      return dz;
    }

    function currentFeltZ(bx, by) {
      if (!activeFeltEntry) return 0.0;
      return evalFeltSurfaceZ(bx, by, activeFeltEntry.stageTable, activeFeltEntry.feltTex);
    }

    // ドレイン角丸矩形 [-1.78, +1.58] × [-7.88, -7.18], cr=0.27 への符号付き距離＆境界クランプ
    function evalDrainHoleSignedDist(px, py) {
      var cx = -0.10, cy = -7.53;
      var hx = 1.68 - 0.27, hy = 0.35 - 0.27;
      var qx = Math.abs(px - cx) - hx;
      var qy = Math.abs(py - cy) - hy;
      var ox = qx > 0 ? qx : 0;
      var oy = qy > 0 ? qy : 0;
      var outLen = Math.sqrt(ox * ox + oy * oy);
      var inMax = Math.min(Math.max(qx, qy), 0.0);
      return outLen + inMax - 0.27;
    }

    function pushOutOfDrainHole(pt) {
      var cx = -0.10, cy = -7.53;
      var dx = pt[0] - cx, dy = pt[1] - cy;
      var sd = evalDrainHoleSignedDist(pt[0], pt[1]);
      if (sd >= 0) return pt;
      var eps = 0.005;
      var gx = evalDrainHoleSignedDist(pt[0] + eps, pt[1]) - evalDrainHoleSignedDist(pt[0] - eps, pt[1]);
      var gy = evalDrainHoleSignedDist(pt[0], pt[1] + eps) - evalDrainHoleSignedDist(pt[0], pt[1] - eps);
      var gl = Math.sqrt(gx * gx + gy * gy);
      if (gl > 1e-6) {
        return [pt[0] - (gx / gl) * (sd - 0.006), pt[1] - (gy / gl) * (sd - 0.006)];
      }
      return [cx + (dx >= 0 ? 1.68 : -1.68), cy + (dy >= 0 ? 0.35 : -0.35)];
    }

    // 60×90 分割のステージ別立体頂点変位フェルト天面ジオメトリ生成（ポケット穴・ドレイン穴貫通＆境界スナップ）
    function buildDisplacedFeltSurfaceGeometry(stageTable, feltTex) {
      var NX = 60, NY = 90;
      var xMin = M.leftX - 0.14;
      var xMax = M.outerRightX + 0.14;
      var yMin = M.bottomY - 0.44;
      var yMax = M.archCenterY + M.archRadius + 0.14;
      var outerR = M.archRadius + 0.14;

      var stride = NX + 1;
      var baseCount = (NX + 1) * (NY + 1);
      var gxArr = new Float32Array(baseCount);
      var gyArr = new Float32Array(baseCount);
      var outFlag = new Uint8Array(baseCount);
      var drainFlag = new Uint8Array(baseCount);
      var pocketFlags = new Int8Array(baseCount);
      var pockets = stageTable.pockets || [];

      for (var iy = 0; iy <= NY; iy++) {
        var py = yMin + (iy / NY) * (yMax - yMin);
        var row = iy * stride;
        for (var ix = 0; ix <= NX; ix++) {
          var px = xMin + (ix / NX) * (xMax - xMin);
          var idx = row + ix;
          gxArr[idx] = px;
          gyArr[idx] = py;

          if (py > M.archCenterY) {
            var adx = px - M.archCenterX, ady = py - M.archCenterY;
            if (adx * adx + ady * ady > outerR * outerR) outFlag[idx] = 1;
          }
          if (py < -7.0 && evalDrainHoleSignedDist(px, py) < 0.0) {
            drainFlag[idx] = 1;
          }
          var pHit = -1;
          for (var pi = 0; pi < pockets.length; pi++) {
            var pk = pockets[pi];
            var rCut = pk.radius * 0.92;
            var pdx = px - pk.x, pdy = py - pk.y;
            if (pdx * pdx + pdy * pdy < rCut * rCut) {
              pHit = pi;
              break;
            }
          }
          pocketFlags[idx] = pHit;
        }
      }

      var positions = [];
      var indices = [];
      var vertRemap = new Int32Array(baseCount);
      for (var k = 0; k < baseCount; k++) vertRemap[k] = -1;

      function emitSharedVertex(baseIdx) {
        var mapped = vertRemap[baseIdx];
        if (mapped >= 0) return mapped;
        var vx = gxArr[baseIdx], vy = gyArr[baseIdx];
        var vz = evalFeltSurfaceZ(vx, vy, stageTable, feltTex);
        mapped = positions.length / 3;
        positions.push(vx, vy, vz);
        vertRemap[baseIdx] = mapped;
        return mapped;
      }

      function emitClampedVertex(px, py) {
        var cx = px, cy = py;
        if (cy > M.archCenterY) {
          var adx = cx - M.archCenterX, ady = cy - M.archCenterY;
          var ar = Math.sqrt(adx * adx + ady * ady);
          if (ar > outerR) {
            cx = M.archCenterX + (adx / ar) * outerR;
            cy = M.archCenterY + (ady / ar) * outerR;
          }
        }
        for (var pi = 0; pi < pockets.length; pi++) {
          var pk = pockets[pi];
          var rCut = pk.radius * 0.92;
          var pdx = cx - pk.x, pdy = cy - pk.y;
          var pr = Math.sqrt(pdx * pdx + pdy * pdy);
          if (pr < rCut) {
            if (pr > 1e-5) {
              cx = pk.x + (pdx / pr) * rCut;
              cy = pk.y + (pdy / pr) * rCut;
            } else {
              cx = pk.x + rCut;
            }
          }
        }
        if (cy < -7.0 && evalDrainHoleSignedDist(cx, cy) < 0.0) {
          var pushed = pushOutOfDrainHole([cx, cy]);
          cx = pushed[0];
          cy = pushed[1];
        }
        var cz = evalFeltSurfaceZ(cx, cy, stageTable, feltTex);
        var vId = positions.length / 3;
        positions.push(cx, cy, cz);
        return vId;
      }

      function addCandidateTri(a, b, c) {
        if (outFlag[a] && outFlag[b] && outFlag[c]) return;
        if (drainFlag[a] && drainFlag[b] && drainFlag[c]) return;
        if (pocketFlags[a] >= 0 && pocketFlags[a] === pocketFlags[b] && pocketFlags[a] === pocketFlags[c]) return;

        var cleanA = !outFlag[a] && !drainFlag[a] && pocketFlags[a] < 0;
        var cleanB = !outFlag[b] && !drainFlag[b] && pocketFlags[b] < 0;
        var cleanC = !outFlag[c] && !drainFlag[c] && pocketFlags[c] < 0;

        var ia = cleanA ? emitSharedVertex(a) : emitClampedVertex(gxArr[a], gyArr[a]);
        var ib = cleanB ? emitSharedVertex(b) : emitClampedVertex(gxArr[b], gyArr[b]);
        var ic = cleanC ? emitSharedVertex(c) : emitClampedVertex(gxArr[c], gyArr[c]);

        var ax = positions[ia * 3], ay = positions[ia * 3 + 1];
        var bx2 = positions[ib * 3], by2 = positions[ib * 3 + 1];
        var cx2 = positions[ic * 3], cy2 = positions[ic * 3 + 1];
        var area2 = Math.abs((bx2 - ax) * (cy2 - ay) - (cx2 - ax) * (by2 - ay));
        if (area2 < 1e-6) return;

        indices.push(ia, ib, ic);
      }

      for (var qy = 0; qy < NY; qy++) {
        var r0 = qy * stride;
        var r1 = (qy + 1) * stride;
        for (var qx = 0; qx < NX; qx++) {
          var v00 = r0 + qx;
          var v10 = v00 + 1;
          var v01 = r1 + qx;
          var v11 = v01 + 1;
          if ((qx + qy) & 1) {
            addCandidateTri(v00, v10, v11);
            addCandidateTri(v00, v11, v01);
          } else {
            addCandidateTri(v00, v10, v01);
            addCandidateTri(v10, v11, v01);
          }
        }
      }

      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setIndex(indices);
      normalizePlayfieldUVs(geo);
      geo.computeVertexNormals();
      return geo;
    }

    function updateBoardBedForStage(stageTable) {
      var cacheKey = stageTable.id;
      var entry = stageBoardCache[cacheKey];
      if (!entry) {
        var feltTex = texSet.getStageFelt(stageTable);
        var fGeo = buildDisplacedFeltSurfaceGeometry(stageTable, feltTex);

        var bedShape = new THREE.Shape();
        bedShape.moveTo(M.leftX - 0.15, M.bottomY - 0.45);
        bedShape.lineTo(M.outerRightX + 0.15, M.bottomY - 0.45);
        bedShape.lineTo(M.outerRightX + 0.15, M.archCenterY);
        bedShape.absarc(M.archCenterX, M.archCenterY, M.archRadius + 0.15, 0, Math.PI, false);
        bedShape.lineTo(M.leftX - 0.15, M.bottomY - 0.45);

        for (var pi = 0; pi < stageTable.pockets.length; pi++) {
          var pk = stageTable.pockets[pi];
          var pHole = new THREE.Path();
          pHole.absarc(pk.x, pk.y, pk.radius * 0.88, 0, Math.PI * 2, true);
          bedShape.holes.push(pHole);
        }
        bedShape.holes.push(makeRoundedRectHolePath(-1.78, -7.88, 1.58, -7.18, 0.28));

        var bGeo = new THREE.ExtrudeGeometry(bedShape, {
          depth: 0.58,
          bevelEnabled: false,
          curveSegments: 44
        });
        bGeo.translate(0, 0, -0.62);
        normalizeTriplanarUVs(bGeo, 0.11);

        entry = {
          stageTable: stageTable,
          feltGeo: fGeo,
          backGeo: bGeo,
          feltTex: feltTex
        };
        stageBoardCache[cacheKey] = entry;
      }

      activeFeltEntry = entry;
      feltBedMesh.geometry = entry.feltGeo;
      backBoardMesh.geometry = entry.backGeo;
      matPlayfieldFelt.map = entry.feltTex.map;
      matPlayfieldFelt.normalMap = entry.feltTex.normalMap;
      matPlayfieldFelt.roughnessMap = entry.feltTex.roughnessMap;
      matPlayfieldFelt.needsUpdate = true;
    }

    // 木枠内周および仕切りレール際の羅紗折り返しパイピング（布巻き玉縁コード 管径 0.036, matCushionFelt）
    (function buildFeltPerimeterPiping() {
      var pipingGroup = new THREE.Group();
      var pPts = [];
      var rPipe = M.archRadius - 0.018;
      pPts.push(new THREE.Vector3(M.leftX + 0.018, M.bottomY - 0.28, 0.016));
      pPts.push(new THREE.Vector3(M.leftX + 0.018, M.archCenterY - 0.05, 0.016));
      for (var i = 0; i <= 64; i++) {
        var ang = Math.PI - (i / 64) * Math.PI;
        pPts.push(new THREE.Vector3(
          M.archCenterX + Math.cos(ang) * rPipe,
          M.archCenterY + Math.sin(ang) * rPipe,
          0.016
        ));
      }
      pPts.push(new THREE.Vector3(M.outerRightX - 0.018, M.archCenterY - 0.05, 0.016));
      pPts.push(new THREE.Vector3(M.outerRightX - 0.018, M.bottomY - 0.28, 0.016));
      var outerPiping = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pPts), 96, 0.018, 8, false),
        matCushionFelt
      );
      pipingGroup.add(outerPiping);

      // 発射レーン仕切り壁両脇の細パイピングコード
      [-0.088, 0.088].forEach(function (dx) {
        var dLine = new THREE.LineCurve3(
          new THREE.Vector3(M.dividerX + 0.05 + dx, M.bottomY - 0.12, 0.014),
          new THREE.Vector3(M.dividerX + 0.05 + dx, M.dividerTopY + 0.22, 0.014)
        );
        pipingGroup.add(new THREE.Mesh(new THREE.TubeGeometry(dLine, 12, 0.014, 8, false), matCushionFelt));
      });

      markDecorativeNoRaycast(pipingGroup);
      boardGroup.add(pipingGroup);
    })();

    // 下部アウト溝（ドレイン・トラフ）立体回収ボックス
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
    drainRimGeo.translate(0, 0, -0.025);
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
    markDecorativeNoRaycast(drainTroughGroup);

    // 2. 面取りリッチウォールナット外枠アーチフレーム ＆ 第2層：筐体側面の真鍮パッチン錠・マイナス化粧ビス
    var outerFrameShape = new THREE.Shape();
    var pad = 0.72;
    outerFrameShape.moveTo(M.leftX - pad, M.bottomY - 0.95);
    outerFrameShape.lineTo(M.outerRightX + pad, M.bottomY - 0.95);
    outerFrameShape.lineTo(M.outerRightX + pad, M.archCenterY);
    outerFrameShape.absarc(M.archCenterX, M.archCenterY, M.archRadius + pad, 0, Math.PI, false);
    outerFrameShape.lineTo(M.leftX - pad, M.bottomY - 0.95);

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

    // 筐体左右外側面のアンティーク真鍮パッチン錠（トグルラッチ左右各2箇所）＋ 木枠継ぎ目のマイナス化粧ビス
    (function buildCabinetSideHardware() {
      var sideHwGroup = new THREE.Group();
      var sideConfigs = [
        { x: M.leftX - pad - 0.09, sgn: -1 },
        { x: M.outerRightX + pad + 0.09, sgn: 1 }
      ];
      sideConfigs.forEach(function (sc) {
        [-4.65, 0.75].forEach(function (ly) {
          var latchG = new THREE.Group();
          latchG.position.set(sc.x, ly, 0.28);
          var basePlate = new THREE.Mesh(makeBeveledBoxGeo(0.035, 0.56, 0.32, 0.008), matPolishedBrass);
          var catchHook = new THREE.Mesh(makeBeveledBoxGeo(0.055, 0.14, 0.16, 0.01), matPolishedBrass);
          catchHook.position.set(sc.sgn * 0.02, 0.16, 0.18);
          var camLever = new THREE.Mesh(makeBeveledBoxGeo(0.05, 0.28, 0.14, 0.012), matPolishedBrass);
          camLever.position.set(sc.sgn * 0.03, -0.10, -0.04);
          camLever.rotation.y = sc.sgn * 0.18;
          var bailWire = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.018, 8, 18), matPolishedBrass);
          bailWire.rotation.y = Math.PI * 0.5;
          bailWire.scale.set(1.35, 0.72, 1.0);
          bailWire.position.set(sc.sgn * 0.04, 0.04, 0.08);
          latchG.add(basePlate, catchHook, camLever, bailWire);
          sideHwGroup.add(latchG);
        });

        [-7.1, -1.9, 2.2].forEach(function (sy, sIdx) {
          var scHead = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.025, 16), matPolishedBrass);
          scHead.rotation.z = Math.PI * 0.5;
          scHead.position.set(sc.x, sy, 0.16);
          var scSlot = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.11, 0.018), matBluedSteel);
          scSlot.position.set(sc.x + sc.sgn * 0.012, sy, 0.16);
          scSlot.rotation.x = 0.5 + sIdx * 1.05;
          sideHwGroup.add(scHead, scSlot);
        });
      });
      markDecorativeNoRaycast(sideHwGroup);
      boardGroup.add(sideHwGroup);
    })();

    // =========================================================================
    // Section 4.3.1: 上部アーチ内周の「3ゾーン離脱マーカー ＆ 左端過負荷警戒リベット帯」
    // =========================================================================
    var archGuideRail = new THREE.Mesh(
      new THREE.TorusGeometry(M.archRadius - 0.03, 0.052, 14, 72, Math.PI),
      matPolishedBrass
    );
    archGuideRail.position.set(M.archCenterX, M.archCenterY, 0.30);
    archGuideRail.castShadow = true;
    archGuideRail.raycast = noopRaycast;
    boardGroup.add(archGuideRail);

    (function buildArchDropZoneMarkers() {
      var markerGroup = new THREE.Group();
      var R = M.archRadius;

      function makeArcStripGeo(rInner, rOuter, degStart, degEnd, segs, depth, zOffset) {
        var a0 = (degStart * Math.PI) / 180;
        var a1 = (degEnd * Math.PI) / 180;
        var sh = new THREE.Shape();
        for (var i = 0; i <= segs; i++) {
          var a = a0 + (a1 - a0) * (i / segs);
          var px = M.archCenterX + Math.cos(a) * rOuter;
          var py = M.archCenterY + Math.sin(a) * rOuter;
          if (i === 0) sh.moveTo(px, py);
          else sh.lineTo(px, py);
        }
        for (var j = segs; j >= 0; j--) {
          var b = a0 + (a1 - a0) * (j / segs);
          sh.lineTo(M.archCenterX + Math.cos(b) * rInner, M.archCenterY + Math.sin(b) * rInner);
        }
        sh.closePath();
        var geo = new THREE.ExtrudeGeometry(sh, {
          depth: depth,
          bevelEnabled: true,
          bevelThickness: 0.010,
          bevelSize: 0.008,
          bevelSegments: 2
        });
        geo.translate(0, 0, zOffset);
        return geo;
      }

      // ① 右肩ソフトドロップ口（28°〜52°、pullRatio ≈ 0.30〜0.42）：洋白スカッフプレート（弧長 ~1.1, 厚0.025）＋ 二連フルート飾り留め金2基
      var scuffGeo = makeArcStripGeo(R - 0.028, R - 0.002, 34, 46, 16, 0.36, 0.12);
      var scuffPlate = new THREE.Mesh(scuffGeo, matNickelSilver);
      markerGroup.add(scuffPlate);

      [31, 49].forEach(function (deg) {
        var rad = (deg * Math.PI) / 180;
        var claspG = new THREE.Group();
        claspG.position.set(M.archCenterX + Math.cos(rad) * (R + 0.04), M.archCenterY + Math.sin(rad) * (R + 0.04), 0.48);
        claspG.rotation.z = rad;
        var body = new THREE.Mesh(makeBeveledBoxGeo(0.20, 0.22, 0.32, 0.022), matNickelSilver);
        [-0.055, 0.055].forEach(function (fy) {
          var flute = new THREE.Mesh(makeBeveledBoxGeo(0.22, 0.045, 0.34, 0.008), matNickelSilver);
          flute.position.y = fy;
          claspG.add(flute);
        });
        claspG.add(body);
        markerGroup.add(claspG);
      });

      // ② 天頂〜左肩ゴールデン・ドロップゾーン（64°〜116°、pullRatio ≈ 0.44〜0.66 本命連鎖領域）：真鍮台座＋小粒琥珀カボションガラス（径0.075）3基
      var goldenInlayBand = new THREE.Mesh(makeArcStripGeo(R + 0.02, R + 0.11, 65, 115, 28, 0.028, 0.635), matPolishedBrass);
      markerGroup.add(goldenInlayBand);

      var cabCupGeo = (function () {
        var pts = [
          new THREE.Vector2(0.001, 0.0), new THREE.Vector2(0.088, 0.0),
          new THREE.Vector2(0.082, 0.036), new THREE.Vector2(0.046, 0.052), new THREE.Vector2(0.001, 0.032)
        ];
        var g = new THREE.LatheGeometry(pts, 20);
        g.rotateX(Math.PI * 0.5);
        return g;
      })();
      var cabGlassGeo = new THREE.SphereGeometry(0.039, 16, 12);
      var cabCoreGeo = new THREE.SphereGeometry(0.024, 12, 10);

      [68, 90, 112].forEach(function (deg) {
        var rad = (deg * Math.PI) / 180;
        var fx = M.archCenterX + Math.cos(rad) * (R + 0.065);
        var fy = M.archCenterY + Math.sin(rad) * (R + 0.065);
        var finG = new THREE.Group();
        finG.position.set(fx, fy, 0.655);
        finG.add(new THREE.Mesh(cabCupGeo, matPolishedBrass));

        var cMat = matAmberFilamentTemplate.clone();
        cMat.emissiveIntensity = 0.55;
        var cCore = new THREE.Mesh(cabCoreGeo, cMat);
        cCore.position.z = 0.048;
        var cShell = new THREE.Mesh(cabGlassGeo, matCutAmberShell);
        cShell.position.z = 0.048;
        finG.add(cCore, cShell);
        markerGroup.add(finG);
      });

      [64, 116].forEach(function (deg) {
        var rad = (deg * Math.PI) / 180;
        var bClamp = new THREE.Mesh(makeBeveledBoxGeo(0.15, 0.13, 0.24, 0.018), matPolishedBrass);
        bClamp.position.set(M.archCenterX + Math.cos(rad) * (R + 0.01), M.archCenterY + Math.sin(rad) * (R + 0.01), 0.36);
        bClamp.rotation.z = rad;
        markerGroup.add(bClamp);
      });

      // ③ 左端オーバーロード警戒ゾーン（138°〜168°、pullRatio > 0.88 危険域）：赤銅槌目警戒プレート帯（弧長 ~2.4）＋ 黒染め鋼丸頭リベット5発
      var warnPlateTop = new THREE.Mesh(makeArcStripGeo(R - 0.01, R + 0.16, 138, 165, 24, 0.036, 0.635), matAntiqueCopper);
      var warnPlateInner = new THREE.Mesh(makeArcStripGeo(R - 0.025, R + 0.005, 138, 165, 24, 0.44, 0.16), matAntiqueCopper);
      markerGroup.add(warnPlateTop, warnPlateInner);

      var rivetHeadGeo = new THREE.SphereGeometry(0.046, 14, 10);
      [140.5, 146.2, 152.0, 157.8, 163.5].forEach(function (deg) {
        var rad = (deg * Math.PI) / 180;
        var rv = new THREE.Mesh(rivetHeadGeo, matBluedSteel);
        rv.scale.set(1, 1, 0.58);
        rv.position.set(M.archCenterX + Math.cos(rad) * (R + 0.075), M.archCenterY + Math.sin(rad) * (R + 0.075), 0.68);
        markerGroup.add(rv);
      });

      markDecorativeNoRaycast(markerGroup);
      boardGroup.add(markerGroup);
    })();

    // 木枠四隅の真鍮補強プレート＆マイナス皿ネジ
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
      markDecorativeNoRaycast(bg);
      boardGroup.add(bg);
    }

    addCabinetBrassBracket(M.leftX - pad - 0.05, M.bottomY - 1.00, false, false);
    addCabinetBrassBracket(M.outerRightX + pad + 0.05, M.bottomY - 1.00, true, false);
    addCabinetBrassBracket(M.leftX - pad - 0.05, M.archCenterY, false, true);
    addCabinetBrassBracket(M.outerRightX + pad + 0.05, M.archCenterY, true, true);

    // 盤面天面の面取り透明カバーガラスリム（raycast = noopRaycast）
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

    // 3. 発射レーン仕切り壁 ＋ 下部左右斜めエプロンレール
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
      mesh.raycast = noopRaycast;
      return mesh;
    }

    boardGroup.add(buildBeveledRailMesh(M.dividerX + 0.05, M.bottomY - 0.1, M.dividerX + 0.05, M.dividerTopY + 0.25, 0.16, 0.54, matWalnutWood));
    boardGroup.add(buildBeveledRailMesh(M.dividerX + 0.05, M.bottomY - 0.1, M.dividerX + 0.05, M.dividerTopY + 0.25, 0.08, 0.59, matPolishedBrass));
    boardGroup.add(buildBeveledRailMesh(M.leftX + 0.05, -4.75, -1.85, -7.20, 0.24, 0.52, matWalnutWood));
    boardGroup.add(buildBeveledRailMesh(M.dividerX - 0.05, -4.75, 1.65, -7.20, 0.24, 0.52, matWalnutWood));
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
      cap.raycast = noopRaycast;
      boardGroup.add(cap);
    });

    // 4. 発射レーン出口の真鍮逆止フラップ門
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

    // 5. プランジャー発射機構 ＋ 階層造形5連張力インジケータ（5番目ルビー過負荷プリズムに赤銅外枠＆鋼リベット付与）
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
      bevelSegments: 1
    });
    var prismCoreGeo = new THREE.BoxGeometry(0.08, 0.18, 0.03);

    for (var tp = 0; tp < 5; tp++) {
      var isOverPrism = tp === 4;
      var isGoldenPrism = tp === 2 || tp === 3;
      var pGroup = new THREE.Group();
      pGroup.position.set(M.outerRightX + 0.36, -6.1 + tp * 0.72, 0.63);
      var pScale = isOverPrism ? 1.12 : (isGoldenPrism ? 1.04 : 0.96);
      pGroup.scale.setScalar(pScale);

      var bezelMat = isOverPrism ? matAntiqueCopper : (tp === 0 ? matNickelSilver : matPolishedBrass);
      var pBezel = new THREE.Mesh(prismBezelGeo, bezelMat);
      pGroup.add(pBezel);

      if (isOverPrism) {
        [-0.255, 0.255].forEach(function (ry) {
          var warnRiv = new THREE.Mesh(new THREE.SphereGeometry(0.034, 10, 8), matBluedSteel);
          warnRiv.scale.set(1, 1, 0.55);
          warnRiv.position.set(0, ry, 0.03);
          pGroup.add(warnRiv);
        });
      } else if (isGoldenPrism) {
        [-0.185, 0.185].forEach(function (gx) {
          var pip = new THREE.Mesh(geoFlushInlayStud, matPolishedBrass);
          pip.scale.setScalar(1.3);
          pip.position.set(gx, 0, 0.03);
          pGroup.add(pip);
        });
      }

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

      markDecorativeNoRaycast(pGroup);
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

    // 7. 上部アーチ5連2層カットガラス琥珀蓄光珠バンク（2個目 ro===1 スケール1.12 ＆ 5個目 ro===4 スケール1.18 に4枚花弁クラウン爪＋赤銅外輪）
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
    var orbCopperOuterGeo = new THREE.TorusGeometry(0.30, 0.034, 12, 28);

    for (var ro = 0; ro < 5; ro++) {
      var angOrb = Math.PI * 0.72 - (ro / 4) * (Math.PI * 0.44);
      var ox = M.archCenterX + Math.cos(angOrb) * (M.archRadius + 0.36);
      var oy = M.archCenterY + Math.sin(angOrb) * (M.archRadius + 0.36);
      var isMilestoneOrb = (ro === 1 || ro === 4);
      var orbScale = ro === 4 ? 1.18 : (ro === 1 ? 1.12 : 0.98);

      var orbHolder = new THREE.Group();
      orbHolder.position.set(ox, oy, 0.63);
      orbHolder.scale.setScalar(orbScale);

      var bezel = new THREE.Mesh(orbBezelGeo, matPolishedBrass);
      bezel.castShadow = true;
      orbHolder.add(bezel);

      if (isMilestoneOrb) {
        var cRing = new THREE.Mesh(orbCopperOuterGeo, pinCopperClean);
        cRing.position.z = 0.025;
        orbHolder.add(cRing);
        for (var cp = 0; cp < 4; cp++) {
          var pa = (cp / 4) * Math.PI * 2 + Math.PI * 0.25;
          var petal = new THREE.Mesh(makeBeveledBoxGeo(0.055, 0.095, 0.14, 0.012), matPolishedBrass);
          petal.position.set(Math.cos(pa) * 0.23, Math.sin(pa) * 0.23, 0.085);
          petal.rotation.z = pa + Math.PI * 0.5;
          orbHolder.add(petal);
        }
      }

      var orbObj = createCutAmberOrbAssembly(1.0, false);
      orbObj.group.position.z = 0.07;
      orbHolder.add(orbObj.group);

      markDecorativeNoRaycast(orbHolder);
      boardGroup.add(orbHolder);
      resonanceOrbs.push({ group: orbObj.group, mat: orbObj.coreMat, x: ox, y: oy });
    }

    // 8. 中央双葉ハネ門（wingGate）＋ Section 4.3.3 蓄光珠リレー旋盤真鍮導管（管径 0.032 ＋ 黒鋼クランプ6箇所 ＋ 琥珀覗き窓2箇所）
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
        var ta = (isRight ? Math.PI * 1.15 : -Math.PI * 0.15) + (t - 1.5) * 0.24;
        var tooth = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.05), matPolishedBrass);
        tooth.position.set(Math.cos(ta) * 0.34, Math.sin(ta) * 0.34, 0.02);
        tooth.rotation.z = ta;
        sg.add(tooth);
      }
      var cPin = new THREE.Mesh(geoGuardCopperDome, pinCopperClean);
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

    // 連鎖→門開放の因果を可視化する旋盤真鍮リレーコンジット導管＆琥珀覗き窓インジケータ
    var relaySightIndicatorMats = [];
    (function buildResonanceRelayConduits() {
      var relayGroup = new THREE.Group();

      // 上部蓄光珠バンク背後の真鍮集約マニホールドバー
      var manifoldArcPts = [];
      for (var i = 0; i <= 20; i++) {
        var a = Math.PI * 0.72 - (i / 20) * (Math.PI * 0.44);
        manifoldArcPts.push(new THREE.Vector3(
          M.archCenterX + Math.cos(a) * (M.archRadius - 0.12),
          M.archCenterY + Math.sin(a) * (M.archRadius - 0.12),
          0.032
        ));
      }
      relayGroup.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(manifoldArcPts), 24, 0.018, 8, false), matPolishedBrass));

      // 左右のコンジット配管経路（木枠内壁際を降りて双葉ハネ門の左右ピボット軸受へ接続）
      var leftPath = new THREE.CatmullRomCurve3([
        new THREE.Vector3(M.archCenterX + Math.cos(Math.PI * 0.72) * (M.archRadius - 0.12), M.archCenterY + Math.sin(Math.PI * 0.72) * (M.archRadius - 0.12), 0.028),
        new THREE.Vector3(M.archCenterX + Math.cos(Math.PI * 0.87) * (M.archRadius - 0.14), M.archCenterY + Math.sin(Math.PI * 0.87) * (M.archRadius - 0.14), 0.024),
        new THREE.Vector3(M.leftX + 0.14, 2.25, 0.018),
        new THREE.Vector3(M.leftX + 0.14, -1.65, 0.018),
        new THREE.Vector3(-4.15, -2.14, 0.016),
        new THREE.Vector3(-2.15, -2.18, 0.016),
        new THREE.Vector3(world.wingGate.pivotLeftX - 0.24, world.wingGate.pivotY, 0.020)
      ]);
      var rightPath = new THREE.CatmullRomCurve3([
        new THREE.Vector3(M.archCenterX + Math.cos(Math.PI * 0.28) * (M.archRadius - 0.12), M.archCenterY + Math.sin(Math.PI * 0.28) * (M.archRadius - 0.12), 0.028),
        new THREE.Vector3(M.archCenterX + Math.cos(Math.PI * 0.13) * (M.archRadius - 0.14), M.archCenterY + Math.sin(Math.PI * 0.13) * (M.archRadius - 0.14), 0.024),
        new THREE.Vector3(M.dividerX - 0.14, 2.25, 0.018),
        new THREE.Vector3(M.dividerX - 0.14, -1.65, 0.018),
        new THREE.Vector3(3.65, -2.14, 0.016),
        new THREE.Vector3(1.95, -2.18, 0.016),
        new THREE.Vector3(world.wingGate.pivotRightX + 0.24, world.wingGate.pivotY, 0.020)
      ]);

      relayGroup.add(
        new THREE.Mesh(new THREE.TubeGeometry(leftPath, 48, 0.016, 8, false), matPolishedBrass),
        new THREE.Mesh(new THREE.TubeGeometry(rightPath, 48, 0.016, 8, false), matPolishedBrass)
      );

      // 黒染め鋼クランプ留め具6箇所（左右各3箇所）
      var clampGeo = makeBeveledBoxGeo(0.09, 0.055, 0.036, 0.008);
      [0.24, 0.52, 0.78].forEach(function (u) {
        var pL = leftPath.getPointAt(u);
        var tL = leftPath.getTangentAt(u);
        var cL = new THREE.Mesh(clampGeo, matBluedSteel);
        cL.position.set(pL.x, pL.y, pL.z + 0.006);
        cL.rotation.z = Math.atan2(tL.y, tL.x) + Math.PI * 0.5;

        var pR = rightPath.getPointAt(u);
        var tR = rightPath.getTangentAt(u);
        var cR = new THREE.Mesh(clampGeo, matBluedSteel);
        cR.position.set(pR.x, pR.y, pR.z + 0.006);
        cR.rotation.z = Math.atan2(tR.y, tR.x) + Math.PI * 0.5;

        relayGroup.add(cL, cR);
      });

      // 琥珀ガラス覗き窓インジケータ2箇所（双葉ハネ門脇の水平導入部: litBeads>=1 で微発光、WING_OPEN で琥珀発光）
      var sightBezelGeo = (function () {
        var pts = [
          new THREE.Vector2(0.001, 0.0), new THREE.Vector2(0.115, 0.0),
          new THREE.Vector2(0.105, 0.028), new THREE.Vector2(0.068, 0.038), new THREE.Vector2(0.001, 0.020)
        ];
        var g = new THREE.LatheGeometry(pts, 20);
        g.rotateX(Math.PI * 0.5);
        return g;
      })();
      var sightLensGeo = new THREE.SphereGeometry(0.062, 16, 12);
      var sightCoreGeo = new THREE.SphereGeometry(0.040, 12, 10);

      [[-1.68, -2.18], [1.48, -2.18]].forEach(function (sp) {
        var sg = new THREE.Group();
        sg.position.set(sp[0], sp[1], 0.012);
        sg.add(new THREE.Mesh(sightBezelGeo, matPolishedBrass));

        var sMat = matAmberFilamentTemplate.clone();
        sMat.emissiveIntensity = 0.03;
        var sCore = new THREE.Mesh(sightCoreGeo, sMat);
        sCore.position.z = 0.032;
        var sShell = new THREE.Mesh(sightLensGeo, matCutAmberShell);
        sShell.scale.set(1, 1, 0.55);
        sShell.position.z = 0.032;
        sg.add(sCore, sShell);
        relayGroup.add(sg);
        relaySightIndicatorMats.push(sMat);
      });

      markDecorativeNoRaycast(relayGroup);
      boardGroup.add(relayGroup);
    })();

    // 9. 左側ウォールナット部品トレイ箱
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
    markDecorativeNoRaycast(chestGroup);

    // 10. 手前の天秤受け皿 ＋ 真鍮スパイラル樋レール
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
    markDecorativeNoRaycast(balanceGroup);

    var chutePts = [
      new THREE.Vector3(-1.4, -5.8, 0.25),
      new THREE.Vector3(-2.4, -7.1, 0.55),
      new THREE.Vector3(-2.95, -8.3, 0.95)
    ];
    var chuteRailGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(chutePts), 26, 0.068, 12, false);
    var chuteRailLeft = new THREE.Mesh(chuteRailGeo, matPolishedBrass);
    chuteRailLeft.position.x = -0.18;
    chuteRailLeft.castShadow = true;
    chuteRailLeft.raycast = noopRaycast;
    var chuteRailRight = new THREE.Mesh(chuteRailGeo, matPolishedBrass);
    chuteRailRight.position.x = 0.18;
    chuteRailRight.castShadow = true;
    chuteRailRight.raycast = noopRaycast;
    boardGroup.add(chuteRailLeft, chuteRailRight);

    var chuteHood = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.065, 12, 24, Math.PI), matPolishedBrass);
    chuteHood.position.set(-1.4, -5.78, 0.22);
    chuteHood.raycast = noopRaycast;
    boardGroup.add(chuteHood);

    // 11. 左上木枠の3連段階レリーフ・メダリオン（interactiveTargets 対象）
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
          var miniBlade = new THREE.Mesh(buildRotorPaddleGeometry(0.28), pinCopperClean);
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

    // 12. 左手前（x = -8.8, z = +6.2）の真鍮呼び鈴（interactiveTargets 対象）
    var muteBellGroup = new THREE.Group();
    muteBellGroup.position.set(-8.8, 0.0, 6.2);
    scene.add(muteBellGroup);

    var bellAO = new THREE.Mesh(sharedGeo.aoDisc, matContactShadowAO);
    bellAO.rotation.x = -Math.PI * 0.5;
    bellAO.position.y = 0.008;
    bellAO.scale.set(2.5, 2.5, 1);
    bellAO.raycast = noopRaycast;
    muteBellGroup.add(bellAO);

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

    // =========================================================================
    // Section 4.4.1: 外枠98個の真鍮飾り鋲（brassStudsInst：全0..97インスタンスにスケール微差・傾き公差・setColorAt個体色付与）
    // =========================================================================
    var dummy = new THREE.Object3D();
    var studCount = 98;
    var brassStudsInst = new THREE.InstancedMesh(sharedGeo.stud, matPolishedBrassInst, studCount);
    brassStudsInst.castShadow = true;
    brassStudsInst.raycast = noopRaycast;
    var studBrightCol = new THREE.Color(0xfff2d6);
    var studAgedCol = new THREE.Color(0xc89e62);
    var studTmpCol = new THREE.Color();

    function placeVariedBrassStud(idx, px, py, pz) {
      var hScaleXY = 0.94 + 0.12 * detHash(idx, 13);
      var hScaleZ = 0.90 + 0.20 * detHash(idx, 29);
      var hTiltX = (detHash(idx, 31) - 0.5) * 0.076; // ±0.038 rad
      var hTiltY = (detHash(idx, 43) - 0.5) * 0.076;
      var hRotZ = detHash(idx, 59) * Math.PI * 2;
      var jx = (detHash(idx, 71) - 0.5) * 0.014;
      var jy = (detHash(idx, 83) - 0.5) * 0.014;

      dummy.position.set(px + jx, py + jy, pz);
      dummy.rotation.set(hTiltX, hTiltY, hRotZ);
      dummy.scale.set(hScaleXY, hScaleXY, hScaleZ);
      dummy.updateMatrix();
      brassStudsInst.setMatrixAt(idx, dummy.matrix);

      var patinaT = detHash(idx, 97);
      studTmpCol.copy(studAgedCol).lerp(studBrightCol, patinaT);
      brassStudsInst.setColorAt(idx, studTmpCol);
    }

    var sIdx = 0;
    for (var sa = 0; sa < 56; sa++) {
      var angS = (sa / 55) * Math.PI;
      placeVariedBrassStud(
        sIdx++,
        M.archCenterX + Math.cos(angS) * (M.archRadius + 0.18),
        M.archCenterY + Math.sin(angS) * (M.archRadius + 0.18),
        0.63
      );
    }
    for (var sl = 0; sl < 21; sl++) {
      placeVariedBrassStud(sIdx++, M.leftX - 0.18, M.bottomY + sl * 0.48, 0.63);
    }
    for (var sr = 0; sr < 21; sr++) {
      placeVariedBrassStud(sIdx++, M.outerRightX + 0.18, M.bottomY + sr * 0.48, 0.63);
    }
    brassStudsInst.instanceMatrix.needsUpdate = true;
    if (brassStudsInst.instanceColor) brassStudsInst.instanceColor.needsUpdate = true;
    boardGroup.add(brassStudsInst);

    // =========================================================================
    // Section 4.3.2〜4.3.4: ステージ連動の盤面真鍮マーケトリ（細線象嵌）・飾り鋲・中央寄木ファンネル座板・職人下穴アイレット
    // =========================================================================
    // 盤面Z変位にピタリと沿う極細面取り真鍮インレイ細線リボン生成 (幅 0.028, 高さ 0.010)
    function buildFlushMarquetryRibbonGeo(pts2D, width, height) {
      var halfW = width * 0.5;
      var topHalfW = width * 0.34;
      var positions = [];
      var indices = [];
      var n = pts2D.length;

      for (var i = 0; i < n; i++) {
        var cx = pts2D[i][0], cy = pts2D[i][1];
        var tx, ty;
        if (i === 0) {
          tx = pts2D[1][0] - cx; ty = pts2D[1][1] - cy;
        } else if (i === n - 1) {
          tx = cx - pts2D[n - 2][0]; ty = cy - pts2D[n - 2][1];
        } else {
          tx = pts2D[i + 1][0] - pts2D[i - 1][0]; ty = pts2D[i + 1][1] - pts2D[i - 1][1];
        }
        var tl = Math.sqrt(tx * tx + ty * ty) || 1;
        var nx = -ty / tl, ny = tx / tl;
        var zBase = currentFeltZ(cx, cy) - 0.002;
        var zTop = zBase + height + 0.002;

        // 4断面頂点: 左底(0), 左天面面取り(1), 右天面面取り(2), 右底(3)
        positions.push(
          cx + nx * halfW, cy + ny * halfW, zBase,
          cx + nx * topHalfW, cy + ny * topHalfW, zTop,
          cx - nx * topHalfW, cy - ny * topHalfW, zTop,
          cx - nx * halfW, cy - ny * halfW, zBase
        );
      }

      for (var s = 0; s < n - 1; s++) {
        var b0 = s * 4, b1 = (s + 1) * 4;
        // 左斜面
        indices.push(b0, b1, b1 + 1, b0, b1 + 1, b0 + 1);
        // 天面
        indices.push(b0 + 1, b1 + 1, b1 + 2, b0 + 1, b1 + 2, b0 + 2);
        // 右斜面
        indices.push(b0 + 2, b1 + 2, b1 + 3, b0 + 2, b1 + 3, b0 + 3);
      }
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      return geo;
    }

    function sampleQuadraticCurve2D(p0, p1, p2, segs) {
      var out = [];
      for (var i = 0; i <= segs; i++) {
        var t = i / segs;
        var u = 1.0 - t;
        out.push([
          u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
          u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]
        ]);
      }
      return out;
    }

    // 職人下穴アイレット（外径0.26 = 半径0.13、内径0.15 = 半径0.075、高さ0.009 の洋白＆真鍮二重ハトメ飾り座金）
    var geoPilotOuterBrass = (function () {
      var pts = [
        new THREE.Vector2(0.095, -0.004),
        new THREE.Vector2(0.130, -0.002),
        new THREE.Vector2(0.126, 0.007),
        new THREE.Vector2(0.098, 0.009),
        new THREE.Vector2(0.095, -0.004)
      ];
      var g = new THREE.LatheGeometry(pts, 28);
      g.rotateX(Math.PI * 0.5);
      return g;
    })();
    var geoPilotInnerNickel = (function () {
      var pts = [
        new THREE.Vector2(0.074, -0.008),
        new THREE.Vector2(0.098, -0.002),
        new THREE.Vector2(0.096, 0.010),
        new THREE.Vector2(0.076, 0.010),
        new THREE.Vector2(0.074, -0.008)
      ];
      var g = new THREE.LatheGeometry(pts, 28);
      g.rotateX(Math.PI * 0.5);
      return g;
    })();
    var geoPilotCenterBore = new THREE.CircleGeometry(0.075, 22);

    function buildStageCraftInlaysGroup(stageTable) {
      var inlayGroup = new THREE.Group();
      var sIdx2 = stageTable.stageIndex || 0;
      var studCoords = [];

      function addMarquetryCurve(pts2D, width, mat) {
        var m = new THREE.Mesh(buildFlushMarquetryRibbonGeo(pts2D, width || 0.028, 0.010), mat || matPolishedBrass);
        m.receiveShadow = true;
        inlayGroup.add(m);
      }

      // 1. 中央主役ポケットの寄木ファンネル・エスカッション座板（双葉ハネ門 → 中央ポケットを主役化）
      var centerPk = null, leftPk = null, rightPk = null;
      for (var pi = 0; pi < stageTable.pockets.length; pi++) {
        var pk = stageTable.pockets[pi];
        if (pk.hasWingGate) centerPk = pk;
        else if (pk.x < 0) leftPk = pk;
        else rightPk = pk;
      }
      if (centerPk) {
        var cx = centerPk.x;
        var cy = centerPk.y;
        var topY = -1.52;
        var botY = cy - centerPk.radius - 0.34;
        var escShape = new THREE.Shape();
        escShape.moveTo(cx - 1.18, topY);
        escShape.quadraticCurveTo(cx, topY - 0.16, cx + 1.18, topY);
        escShape.quadraticCurveTo(cx + 1.24, cy + 0.12, cx + 0.88, botY + 0.24);
        escShape.quadraticCurveTo(cx, botY - 0.16, cx - 0.88, botY + 0.24);
        escShape.quadraticCurveTo(cx - 1.24, cy + 0.12, cx - 1.18, topY);
        escShape.closePath();

        var escHole = new THREE.Path();
        escHole.absarc(cx, cy, centerPk.radius * 1.15, 0, Math.PI * 2, true);
        escShape.holes.push(escHole);

        var escGeo = new THREE.ExtrudeGeometry(escShape, {
          depth: 0.012,
          bevelEnabled: true,
          bevelThickness: 0.003,
          bevelSize: 0.004,
          bevelSegments: 1,
          curveSegments: 28
        });
        normalizeTriplanarUVs(escGeo, 0.45);
        var escMesh = new THREE.Mesh(escGeo, matWalnutParquetry);
        escMesh.position.z = currentFeltZ(cx, topY) - 0.001;
        escMesh.receiveShadow = true;
        inlayGroup.add(escMesh);

        // 寄木座板の外周真鍮細線トリム
        var escOutlinePts = escShape.getPoints(44).map(function (v) { return [v.x, v.y]; });
        escOutlinePts.push(escOutlinePts[0]);
        addMarquetryCurve(escOutlinePts, 0.030, matPolishedBrass);
        studCoords.push([cx - 1.06, topY - 0.06], [cx + 1.06, topY - 0.06], [cx - 0.78, botY + 0.26], [cx + 0.78, botY + 0.26]);
      }

      // 2. 上段ガイドピン間の谷（通過ゲート）上流の下向き三日月シェブロン弧（幅 0.58、計3箇所）
      var chevronCenters = sIdx2 === 0
        ? [[-0.98, 5.32], [0.78, 5.24], [2.42, 4.86]]
        : (sIdx2 === 1
          ? [[-1.02, 5.36], [1.12, 5.20], [2.82, 4.68]]
          : [[-1.05, 5.40], [1.05, 5.26], [2.76, 4.74]]);

      chevronCenters.forEach(function (cc) {
        var arcPts = sampleQuadraticCurve2D(
          [cc[0] - 0.29, cc[1] + 0.13],
          [cc[0], cc[1] - 0.14],
          [cc[0] + 0.29, cc[1] + 0.13],
          14
        );
        addMarquetryCurve(arcPts, 0.028, matPolishedBrass);
        studCoords.push([cc[0] - 0.29, cc[1] + 0.13], [cc[0], cc[1] - 0.09], [cc[0] + 0.29, cc[1] + 0.13]);
      });

      // 3. 固定ハネの可動扇形スイープ目盛りアーク（点線小鋲7発＋極細真鍮弧）＆ Stage 3 中央ローターコンパスリング
      if (stageTable.fixedElements) {
        for (var fei = 0; fei < stageTable.fixedElements.length; fei++) {
          var fe = stageTable.fixedElements[fei];
          if (fe.type === 'flipper') {
            var rSweep = (fe.length || 1.28) + 0.05;
            var aRest = -Math.PI * 0.5 + (fe.restAngle || 0);
            var dirIn = fe.x < 0 ? 1 : -1;
            var sweepPts = [];
            for (var si3 = 0; si3 <= 18; si3++) {
              var a = aRest + dirIn * (-0.10 + (si3 / 18) * 0.78);
              sweepPts.push([fe.x + Math.cos(a) * rSweep, fe.y + Math.sin(a) * rSweep]);
            }
            addMarquetryCurve(sweepPts, 0.024, matPolishedBrass);
            for (var ti = 0; ti < 7; ti++) {
              var at = aRest + dirIn * (-0.06 + (ti / 6) * 0.70);
              studCoords.push([fe.x + Math.cos(at) * (rSweep + 0.07), fe.y + Math.sin(at) * (rSweep + 0.07)]);
            }
          } else if (fe.type === 'rotor') {
            var rRot = (fe.bladeLength || 1.12) + 0.09;
            var ringPts = [];
            for (var ri2 = 0; ri2 <= 40; ri2++) {
              var ra = (ri2 / 40) * Math.PI * 2;
              ringPts.push([fe.x + Math.cos(ra) * rRot, fe.y + Math.sin(ra) * rRot]);
            }
            addMarquetryCurve(ringPts, 0.024, matPolishedBrass);
            for (var rtk = 0; rtk < 8; rtk++) {
              var rta = (rtk / 8) * Math.PI * 2;
              studCoords.push([fe.x + Math.cos(rta) * (rRot + 0.08), fe.y + Math.sin(rta) * (rRot + 0.08)]);
            }
          }
        }
      }

      // 4. 3対の真鍮インレイ誘導曲線（中央双葉ハネ門開口・左ポケット・右ポケットへ緩やかに集束）
      var cY = centerPk ? centerPk.y : -2.45;
      var lX = leftPk ? leftPk.x : -2.75, lY = leftPk ? leftPk.y : -3.65;
      var rX = rightPk ? rightPk.x : 2.35, rY = rightPk ? rightPk.y : -3.65;

      var guidePairs;
      if (sIdx2 === 0) {
        guidePairs = [
          // 中央双葉門への誘導対
          sampleQuadraticCurve2D([-0.96, 4.15], [-1.05, 1.40], [-0.52, -1.48], 22),
          sampleQuadraticCurve2D([0.78, 4.05], [0.92, 1.40], [0.32, -1.48], 22),
          // 左ポケットへの誘導対
          sampleQuadraticCurve2D([-2.45, 3.85], [-3.25, 0.55], [lX - 0.36, lY + 0.76], 20),
          sampleQuadraticCurve2D([-1.65, -0.55], [-2.15, -1.95], [lX + 0.34, lY + 0.74], 16),
          // 右ポケットへの誘導対
          sampleQuadraticCurve2D([2.35, 3.75], [2.95, 0.55], [rX + 0.36, rY + 0.76], 20),
          sampleQuadraticCurve2D([1.45, -0.55], [1.85, -1.95], [rX - 0.34, rY + 0.74], 16)
        ];
      } else if (sIdx2 === 1) {
        guidePairs = [
          sampleQuadraticCurve2D([-1.02, 4.65], [-1.62, 1.25], [-0.54, -1.52], 24),
          sampleQuadraticCurve2D([1.10, 4.55], [1.48, 1.25], [0.34, -1.52], 24),
          sampleQuadraticCurve2D([-2.65, 3.95], [-3.35, 0.45], [lX - 0.36, lY + 0.78], 20),
          sampleQuadraticCurve2D([-1.55, -0.65], [-2.25, -2.05], [lX + 0.34, lY + 0.76], 16),
          sampleQuadraticCurve2D([2.55, 3.75], [3.05, 0.45], [rX + 0.36, rY + 0.78], 20),
          sampleQuadraticCurve2D([1.35, -0.65], [1.95, -2.05], [rX - 0.34, rY + 0.76], 16)
        ];
      } else {
        guidePairs = [
          sampleQuadraticCurve2D([-1.65, 1.75], [-1.38, -0.45], [-0.54, -1.52], 20),
          sampleQuadraticCurve2D([1.55, 1.75], [1.22, -0.45], [0.34, -1.52], 20),
          sampleQuadraticCurve2D([-2.65, 4.15], [-3.35, 0.95], [lX - 0.36, lY + 0.78], 20),
          sampleQuadraticCurve2D([-2.35, -0.45], [-2.45, -2.05], [lX + 0.34, lY + 0.76], 16),
          sampleQuadraticCurve2D([2.55, 3.95], [3.05, 0.95], [rX + 0.36, rY + 0.78], 20),
          sampleQuadraticCurve2D([2.05, -0.45], [2.15, -2.05], [rX - 0.34, rY + 0.76], 16)
        ];
      }

      for (var gpi = 0; gpi < guidePairs.length; gpi++) {
        var gp = guidePairs[gpi];
        addMarquetryCurve(gp, 0.028, matPolishedBrass);
        studCoords.push(gp[0], gp[(gp.length >> 1)], gp[gp.length - 1]);
      }

      // 5. Stage 2 / Stage 3 の可動ギミック推奨ノード「職人下穴アイレット（真鍮＆洋白ハトメ座金）」
      var pilotNodes = sIdx2 === 1
        ? [[-0.15, 2.05], [-1.65, 1.45], [1.55, 1.45], [-1.45, -0.45], [1.25, -0.45]]
        : (sIdx2 === 2
          ? [[-1.65, 1.85], [1.55, 1.85], [-0.65, 0.45], [-1.35, -0.65], [1.20, -0.65]]
          : []);

      for (var pni = 0; pni < pilotNodes.length; pni++) {
        var pn = pilotNodes[pni];
        var pZ = currentFeltZ(pn[0], pn[1]);
        var eyeG = new THREE.Group();
        eyeG.position.set(pn[0], pn[1], pZ + 0.002);

        var outerRing = new THREE.Mesh(geoPilotOuterBrass, matPolishedBrass);
        var innerLip = new THREE.Mesh(geoPilotInnerNickel, matNickelSilver);
        var boreDisc = new THREE.Mesh(geoPilotCenterBore, matWalnutWood);
        boreDisc.position.z = 0.001;
        eyeG.add(outerRing, innerLip, boreDisc);
        inlayGroup.add(eyeG);

        for (var pkTick = 0; pkTick < 4; pkTick++) {
          var pka = (pkTick / 4) * Math.PI * 2 + Math.PI * 0.25;
          studCoords.push([pn[0] + Math.cos(pka) * 0.175, pn[1] + Math.sin(pka) * 0.175]);
        }
      }

      // 流路分岐点の極小真鍮皿鋲を一括 InstancedMesh 化（全インスタンス setColorAt 初期化）
      if (studCoords.length > 0) {
        var marqStudInst = new THREE.InstancedMesh(geoFlushInlayStud, matMarquetryStudInst, studCoords.length);
        for (var msi = 0; msi < studCoords.length; msi++) {
          var sc2 = studCoords[msi];
          var sz = currentFeltZ(sc2[0], sc2[1]);
          dummy.position.set(sc2[0], sc2[1], sz + 0.001);
          dummy.rotation.set(0, 0, detHash(msi, 61) * 6.28);
          var msScale = 0.92 + 0.16 * detHash(msi, 79);
          dummy.scale.set(msScale, msScale, 1.0);
          dummy.updateMatrix();
          marqStudInst.setMatrixAt(msi, dummy.matrix);

          studTmpCol.copy(studAgedCol).lerp(studBrightCol, 0.35 + 0.65 * detHash(msi, 103));
          marqStudInst.setColorAt(msi, studTmpCol);
        }
        marqStudInst.instanceMatrix.needsUpdate = true;
        if (marqStudInst.instanceColor) marqStudInst.instanceColor.needsUpdate = true;
        inlayGroup.add(marqStudInst);
      }

      markDecorativeNoRaycast(inlayGroup);
      return inlayGroup;
    }

    // =========================================================================
    // 盤面ギミック（個体別エイジング固定ピン・複合ハネ・風車・4層貫通ポケット井戸）の動的構築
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
      m.raycast = noopRaycast;
      return m;
    }

    // Section 4.4.2: 固定ピンの個体別エイジング・パーツ変化（マイナス溝独立角、3本に1本六角袋ナット＋ローレットリング、3種酸化ティント、±0.022rad傾き）
    function createFixedPinAssembly(fp, role, index) {
      var g = new THREE.Group();
      var baseZ = currentFeltZ(fp.x, fp.y);
      g.position.set(fp.x, fp.y, baseZ);

      var ringRef = null;
      var gemMatRef = null;

      var brassVar = pinBrassVariants[(index + (role === 'guide' ? 1 : 0)) % 3];
      var copperVar = pinCopperVariants[(index * 2 + 1) % 3];
      var isAltHardware = (index % 3 === 1);

      if (role === 'guide') {
        var washer = new THREE.Mesh(geoGuideWasher, matBluedSteel);
        washer.receiveShadow = true;
        var shaft = new THREE.Mesh(geoGuideShaft, brassVar);
        shaft.castShadow = true;
        shaft.receiveShadow = true;
        g.add(washer, shaft);
        if (isAltHardware) {
          var gCollar = new THREE.Mesh(geoPinKnurlCollar, matNickelSilver);
          gCollar.scale.setScalar(0.84);
          gCollar.position.z = 0.56;
          g.add(gCollar);
        }
      } else if (role === 'king') {
        var tower = new THREE.Mesh(geoKingTower, brassVar);
        tower.castShadow = true;
        tower.receiveShadow = true;
        var collar = new THREE.Mesh(geoKingCopperCollar, copperVar);
        collar.position.z = 0.43;
        collar.castShadow = true;

        var cabCoreMat = matAmberFilamentTemplate.clone();
        cabCoreMat.emissiveIntensity = 0.12;
        var cabCore = new THREE.Mesh(geoKingCabochonCore, cabCoreMat);
        cabCore.position.z = 0.785;
        var cabShell = new THREE.Mesh(geoKingCabochonOuter, matCutAmberShell);
        cabShell.position.z = 0.785;
        cabShell.castShadow = true;

        g.add(tower, collar, cabCore, cabShell);
        for (var cl = 0; cl < 4; cl++) {
          var ca = (cl / 4) * Math.PI * 2 + Math.PI * 0.25;
          var prong = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.032, 0.11), brassVar);
          prong.position.set(Math.cos(ca) * 0.12, Math.sin(ca) * 0.12, 0.76);
          prong.rotation.z = ca;
          g.add(prong);
        }
        gemMatRef = cabCoreMat;
      } else if (role === 'guard') {
        var gBase = new THREE.Mesh(geoGuardSteelBase, matBluedSteel);
        gBase.castShadow = true;
        gBase.receiveShadow = true;
        var gHex = new THREE.Mesh(geoGuardHexCollar, isAltHardware ? brassVar : matBluedSteel);
        gHex.position.z = 0.13;
        gHex.rotation.z = detHash(index, 47) * Math.PI;
        var gDome = new THREE.Mesh(geoGuardCopperDome, copperVar);
        gDome.castShadow = true;
        gDome.receiveShadow = true;
        g.add(gBase, gHex, gDome);
        if (!isAltHardware) {
          var gSlot = new THREE.Mesh(geoScrewSlotBar, matBluedSteel);
          gSlot.scale.set(0.76, 1.0, 1.0);
          gSlot.position.z = 0.452;
          gSlot.rotation.z = detHash(index, 89) * Math.PI;
          g.add(gSlot);
        }
      } else {
        // 'bumper'（3本に1本は六角袋ナット頭＋洋白ローレットカラー仕様に切替、それ以外は独立角マイナス溝赤銅キャップ）
        var bCore = new THREE.Mesh(geoBumperCore, brassVar);
        bCore.castShadow = true;
        bCore.receiveShadow = true;
        var bRing = new THREE.Mesh(geoBumperRubberRing, matVulcanizedRubber);
        bRing.position.z = 0.22;
        bRing.castShadow = true;
        g.add(bCore, bRing);

        if (isAltHardware) {
          var hexNut = new THREE.Mesh(geoPinHexAcornCap, brassVar);
          hexNut.rotation.z = detHash(index, 67) * Math.PI;
          hexNut.castShadow = true;
          var acornTop = new THREE.Mesh(geoPinAcornDome, copperVar);
          var knurlBand = new THREE.Mesh(geoPinKnurlCollar, matNickelSilver);
          knurlBand.position.z = 0.35;
          g.add(hexNut, acornTop, knurlBand);
        } else {
          var bCap = new THREE.Mesh(geoBumperCopperCap, copperVar);
          bCap.castShadow = true;
          var bSlot = new THREE.Mesh(geoScrewSlotBar, matBluedSteel);
          bSlot.position.z = 0.612;
          bSlot.rotation.z = detHash(index, 73) * Math.PI;
          g.add(bCap, bSlot);
        }
        ringRef = bRing;
      }

      var h0 = detHash(index, 19);
      var h1 = detHash(index, 37);
      var h2 = detHash(index, 53);
      var baseRotX = (h1 - 0.5) * 0.044; // ±0.022 rad 手打ち傾き公差
      var baseRotY = (h2 - 0.5) * 0.044;
      g.rotation.set(baseRotX, baseRotY, h0 * Math.PI * 2);
      markDecorativeNoRaycast(g);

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
        var inlayGeo = buildTeardropFlipperGeometry(fData.length * 0.72, fData.rootRadius * 0.42, fData.tipRadius * 0.36, 0.05, 0.012);
        var inlayRib = new THREE.Mesh(inlayGeo, matWalnutWood);
        inlayRib.position.z = 0.23;
        pivotG.add(inlayRib);

        var nCap = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.16, 0.09, 28), matNickelSilver);
        nCap.rotation.x = Math.PI * 0.5;
        nCap.position.z = 0.29;
        pivotG.add(nCap);
      } else {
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
        slot.rotation.z = fData.x * 0.7;
        pivotG.add(washer, screwCap, slot);
      }

      rootG.add(pivotG);
      return { root: rootG, pivot: pivotG, ao: ao, data: fData };
    }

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
        var blade = new THREE.Mesh(paddleGeo, isMovable ? matNickelSilver : pinCopperClean);
        blade.rotation.z = (k * Math.PI * 2) / count;
        blade.position.z = 0.08;
        blade.castShadow = true;
        blade.receiveShadow = true;
        spinG.add(blade);
      }

      if (!isMovable) markDecorativeNoRaycast(rootG);
      rootG.add(spinG);
      return { root: rootG, spin: spinG, ao: ao, data: rData };
    }

    function createDeepPocketWellAssembly(pk) {
      var pkG = new THREE.Group();
      pkG.position.set(pk.x, pk.y, 0);

      // 皿モミ凹みフェルトに沿う円錐スカート接触影リング
      var rimAOPts = [
        new THREE.Vector2(pk.radius * 1.14, -0.015),
        new THREE.Vector2(pk.radius * 1.46, -0.002)
      ];
      var rimAOGeo = new THREE.LatheGeometry(rimAOPts, 40);
      rimAOGeo.rotateX(Math.PI * 0.5);
      var rimAOMat = new THREE.MeshBasicMaterial({
        color: 0x030906,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
        toneMapped: false
      });
      pkG.add(new THREE.Mesh(rimAOGeo, rimAOMat));

      var funnelRim = new THREE.Mesh(buildPocketFunnelRimGeometry(pk.radius), matPolishedBrass);
      funnelRim.castShadow = true;
      funnelRim.receiveShadow = true;
      pkG.add(funnelRim);

      if (pk.hasWingGate) {
        var copperOuter = new THREE.Mesh(buildPocketCopperCollarGeometry(pk.radius), pinCopperClean);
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

      var woodWallGeo = new THREE.CylinderGeometry(pk.radius * 0.88, pk.radius * 0.85, 0.44, 44, 1, true);
      woodWallGeo.rotateX(Math.PI * 0.5);
      normalizeTriplanarUVs(woodWallGeo, 0.42);
      var woodWallMesh = new THREE.Mesh(woodWallGeo, matPocketInnerWalnut);
      woodWallMesh.position.z = -0.24;
      woodWallMesh.receiveShadow = true;
      pkG.add(woodWallMesh);

      var deepSleeveMesh = new THREE.Mesh(buildPocketDeepSleeveGeometry(pk.radius), matPocketDeepFunnel);
      deepSleeveMesh.receiveShadow = true;
      pkG.add(deepSleeveMesh);

      var sideExitTunnel = new THREE.Mesh(
        new THREE.CylinderGeometry(pk.radius * 0.34, pk.radius * 0.34, 0.42, 18),
        matAbyssBlack
      );
      sideExitTunnel.position.set(0, -pk.radius * 0.58, -0.66);
      pkG.add(sideExitTunnel);

      var shutterGroup = createIrisShutterAssembly(pk.radius);
      shutterGroup.scale.set(0.001, 0.001, 1);
      shutterGroup.visible = false;
      pkG.add(shutterGroup);

      markDecorativeNoRaycast(pkG);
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

      // 0. 盤面真鍮マーケトリ流路ライン・ガイド鋲・中央寄木ファンネル座板・職人下穴アイレット（raycast 無効化済み）
      stageContentGroup.add(buildStageCraftInlaysGroup(curStageTable));

      // 1. 役割別＆個体別エイジングの固定ピン ＋ 接触影 InstancedMesh
      if (world.fixedPins.length > 0) {
        var fpAOInst = new THREE.InstancedMesh(sharedGeo.aoDisc, matContactShadowAOInst, world.fixedPins.length);
        fpAOInst.raycast = noopRaycast;
        for (var i = 0; i < world.fixedPins.length; i++) {
          var fp = world.fixedPins[i];
          var role = lookupPinVisualRole(curStageTable, fp);
          var pView = createFixedPinAssembly(fp, role, i);
          stageContentGroup.add(pView.group);
          fixedPinViews.push(pView);

          var aoS = role === 'king' ? 0.88 : (role === 'guard' ? 0.76 : 0.70);
          dummy.position.set(fp.x, fp.y, currentFeltZ(fp.x, fp.y) + 0.004);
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

      // 5. 可動ギミック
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

    var placementHaloMesh = new THREE.Group();
    var haloOuter = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.036, 12, 40), matNickelSilver);
    var haloInner = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.022, 10, 36), matPolishedBrass);
    placementHaloMesh.add(haloOuter, haloInner);
    placementHaloMesh.position.z = 0.05;
    placementHaloMesh.visible = false;
    markDecorativeNoRaycast(placementHaloMesh);
    boardGroup.add(placementHaloMesh);

    var standbyBallMesh = createGlassMarbleAssembly('cobalt');
    markDecorativeNoRaycast(standbyBallMesh);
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
        markDecorativeNoRaycast(m);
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
      markDecorativeNoRaycast(m);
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
      sp.raycast = noopRaycast;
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
    // 透視投影カメラの初期フレーミング ＆ 操作連動遠近制御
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
          var sIdx3 = pointerState.targetStageIndex;
          if (sIdx3 >= 0 && sIdx3 < world.stageTables.length) {
            world.resetOverloadSafetyLatch();
            world.loadStageFromTable(sIdx3, true);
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
      // 0. 窓外庭木の穏やかな夜風揺らぎ（周期 4.5s, 振幅 0.018 rad）
      var breezePhase = elapsedSec * (6.283185307 / 4.5);
      treeGroup.rotation.z = Math.sin(breezePhase) * 0.018;
      for (var tfi = 0; tfi < treeFoliagePivots.length; tfi++) {
        var fpiv = treeFoliagePivots[tfi];
        fpiv.mesh.rotation.z = fpiv.baseRotZ + Math.sin(breezePhase * 1.15 + fpiv.phase) * 0.022;
      }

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

      // 3. 上部赤銅リリーフダンパー＆過負荷セーフティレバー＆アイリスシャッター同期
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

      // 4. 上部5連琥珀蓄光珠バンク ＆ リレー真鍮導管覗き窓インジケータの発光同期
      var litBeads = world.resonanceArch.litBeads;
      for (var ro = 0; ro < resonanceOrbs.length; ro++) {
        var isLit = ro < litBeads;
        var orbTarget = isLit ? (1.85 + 0.35 * Math.sin(elapsedSec * 4.5 + ro)) : 0.03;
        resonanceOrbs[ro].mat.emissiveIntensity += (orbTarget - resonanceOrbs[ro].mat.emissiveIntensity) * Math.min(1, dt * 10);
      }
      var isWingOpen = world.wingGate && world.wingGate.gateState === 'WING_OPEN';
      var sightTarget = isWingOpen
        ? (2.10 + 0.35 * Math.sin(elapsedSec * 7.0))
        : (litBeads >= 1 ? (0.52 + 0.16 * Math.sin(elapsedSec * 4.2)) : 0.03);
      for (var rsi = 0; rsi < relaySightIndicatorMats.length; rsi++) {
        var rMat = relaySightIndicatorMats[rsi];
        rMat.emissiveIntensity += (sightTarget - rMat.emissiveIntensity) * Math.min(1, dt * 11);
      }
      archGlowLight.intensity = 0.24 + litBeads * 0.26;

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
            fpv.gemMat.emissiveIntensity = 0.12 + hg * 1.85;
          }
        } else {
          fpv.group.position.x = fpv.baseX;
          fpv.group.position.y = fpv.baseY;
          if (fpv.rubberRing) fpv.rubberRing.scale.set(1, 1, 1);
          if (fpv.gemMat) fpv.gemMat.emissiveIntensity = 0.12;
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
        var baseSurfaceZ = (mv.data.x > M.leftX && mv.data.x < M.dividerX) ? currentFeltZ(mv.data.x, mv.data.y) : 0.0;
        var liftZ = (isDraggingThis ? 0.28 : 0.0) + baseSurfaceZ;
        mv.root.position.x = mv.data.x;
        mv.root.position.y = mv.data.y;
        mv.root.position.z += (liftZ - mv.root.position.z) * Math.min(1, dt * 16);
        if (mv.ao) {
          var aoScale = isDraggingThis ? 1.38 : 1.12;
          mv.ao.scale.set(aoScale, aoScale, 1);
          mv.ao.position.z = 0.005 - (mv.root.position.z - baseSurfaceZ) * 0.65;
        }
        if (mv.pivot) mv.pivot.rotation.z = mv.data.angle;
        if (mv.spin) mv.spin.rotation.z = mv.data.angle;
      }

      // 7. 左側部品箱スライド蓋＆段階メダリオン発光同期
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

      // 8. 発射待機2層吹きガラス玉＆走行中ボール群
      if (world.ballInShooter) {
        standbyBallMesh.visible = true;
        standbyBallAO.visible = true;
        var sbY = plungerGroup.position.y + M.ballRadius + 0.16;
        var sbSurfaceZ = currentFeltZ(M.shooterCenterX, sbY);
        standbyBallMesh.position.set(M.shooterCenterX, sbY, M.ballRadius + sbSurfaceZ);
        standbyBallAO.position.set(M.shooterCenterX - 0.04, sbY - 0.05, sbSurfaceZ + 0.006);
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
          markDecorativeNoRaycast(bm);
          var bao = makeAOQuad(0.84, matMarbleShadowAO);
          boardGroup.add(bm);
          boardGroup.add(bao);
          entry = { mesh: bm, ao: bao };
          activeBallMap[b.id] = entry;
        }
        var feltZAtBall = currentFeltZ(b.x, b.y);
        var ballZ = b.radius + feltZAtBall;
        if (b.y < -7.15 && b.x > -1.75 && b.x < 1.55) {
          ballZ = b.radius - Math.min(0.45, (-7.15 - b.y) * 0.65);
        }
        entry.mesh.position.set(b.x, b.y, ballZ);
        entry.mesh.rotateOnWorldAxis(AXIS_X, b.spinX * dt * 0.5);
        entry.mesh.rotateOnWorldAxis(AXIS_Y, b.spinY * dt * 0.5);
        entry.ao.position.set(b.x - 0.04, b.y - 0.05, feltZAtBall + 0.006);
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

      // 9. 入賞ポケット吸い込み → 地下シュート → 真鍮樋レール → 天秤受け皿合流
      for (var ci = rollingChuteMarbles.length - 1; ci >= 0; ci--) {
        var cm = rollingChuteMarbles[ci];
        cm.t += dt * 2.1;
        if (cm.t >= 1.0) {
          boardGroup.remove(cm.mesh);
          rollingChuteMarbles.splice(ci, 1);
          syncStoredBowlMarbles();
        } else if (cm.t < 0.24) {
          var dropT = cm.t / 0.24;
          cm.mesh.visible = true;
          cm.mesh.position.set(cm.holeX, cm.holeY - dropT * 0.12, 0.24 - dropT * 0.78);
          cm.mesh.rotation.x += dt * 10;
        } else if (cm.t < 0.32) {
          cm.mesh.visible = false;
        } else {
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

    root.__verifyInteractiveStates = root.HanesumaPhysics.verifyInteractiveOutcomes;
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
【3Dビジュアル全面刷新（表面・形・光・色・空間）＆ 専門家所見3点の解消仕様】
--------------------------------------------------------------------------------
1. 3層照明アーキテクチャ ＋ 物理アルベド適正化 ＋ 分割接触AO（所見1解消）
   - 第1層 keySpotLight (angle 0.96rad, 2048×2048) ＋ 第2層 lampSpillLight ＋ 第3層 右棚真鍮ブラケット実体灯
     (shelfSconceLight) ＆ 組子窓冷光 (rimLight + windowFillLight) により、盤面主役ヒエラルキーと四隅暗部の締まりを保ちつつ
     ノギス・ドライバー・壁掛け工具ラック・左右工具棚まで立体視認性を確立。
   - PMREMGenerator 仮想工房IBLに右奥暖色ブラケットパネルを追加し、renderer.setRenderTarget(null) でクリーン復帰。
   - スモークオーク机・石灰漆喰・床・腰壁/棚板アルベドを適正反射率へ補正し、単一黒円AOを4分割タイト接触AO (toneMapped:false) に刷新。
2. 立体頂点変位フェルト盤面 ＋ パイピング玉縁 ＋ Grazing Velvet Sheen ＋ 連続軌道摩耗（所見2解消）
   - 60×90分割カスタム天面メッシュでポケット皿モミ引き込み (-0.026)・木枠タッカー引き込み (-0.014)・摩耗轍凹み (-0.009*wear) を立体化。
   - onBeforeCompile により浅角度ウール起毛リム散乱を注入し、512+384異周期繊維＋3×5干渉綾織り・法線強度3.3×0.82・
     実物理流路デザイアパス・3軸色変化（濃緑 → 退色セージ → 亜麻経糸透け → 真鍮粉暗部）・粗さ対比 (0.95↔0.62) を統合。
3. 完全非言語の工芸インレイ・流路ガイド・離脱マーカー・リレー導管（所見3解消）
   - 上部アーチ3段階離脱マーカー（右肩洋白スカッフ＆留め金 / 天頂〜左肩琥珀カボション3基 / 左端赤銅警戒帯＆黒鋼リベット5発）。
   - 上段ピン谷間の三日月シェブロン弧、固定ハネ扇形目盛りアーク、3対のポケット集束真鍮マーケトリ細線＆極小皿鋲。
   - 中央双葉ハネ門〜中央ポケットのウォールナット寄木ファンネル座板、蓄光珠→双葉門を繋ぐ真鍮リレー導管＆連動覗き窓、Stage 2/3 下穴アイレット。
4. プリミティブ脱却・クローン根絶・4層パララックス空間
   - 外枠98個真鍮鋲・羽目板38本・固定ピンすべてに決定論的個体差（setColorAt / 溝角 / 袋ナット切替 / 酸化ティント / 微傾き）。
   - 前景（卓上木工バイス・折り畳みリネンウエス＋真鍮ピンセット）→ 中景（筐体側面パッチン錠）→ 室内奥景（構造柱・天井梁・
     壁掛け工具ラック4種・窓台標本瓶＆真鍮小時計）→ 窓外3段夜景（夜風に揺れる立体庭木・隣家立体切り妻屋根＆琥珀格子窓・遠山稜線）。

================================================================================
【インタラクティブ実装の完了条件：3件（＋補足1件）の具体的入力値・発火条件式・到達状態ID・構造変化】
（window.__hanesumaApp.verifyInteractiveOutcomes() / HanesumaPhysics.verifyInteractiveOutcomes() で検証済み）
--------------------------------------------------------------------------------
1. 具体的入力値1（最小域／軽タップ・浅引き）:
   - 具体的入力値: pullRatio = 0.14 (stageIndex = 0)
   - 発火条件式: pullRatio < 0.25 (初速 v0 = 12.81 < 逆止フラップ突破臨界速度 14.55) && !ball.exitedShooter && ball.y <= restFloorY (-5.93) && ball.vy <= 0
   - 到達状態ID: STATE_SHORT_ROLLBACK（目標不成立状態：自動補正なしの坂道逆流・空振り帰還）
   - 発生する構造変化:
     * 逆止フラップ門は一度も開かず CLOSED 姿勢を維持（flapOpened = false）
     * ボールは消費されずプランジャー頭部に即時帰還着座（ballInShooter = true）し、受け皿・蓄光珠は変化しない
     * 次に実行可能な操作: 補充待機なしで即座にプランジャーをより深く引き直す再発射、または可動ギミックの再配置が可能

2. 具体的入力値2（範囲中央＋可動ギミック誘導配置）:
   - 具体的入力値: pullRatio = 0.54 (stageIndex = 1, 可動ギミック配置: mv_pin_1=(-0.15, 2.05), mv_wing_1=(-1.45, -0.45, restAngle=+0.44), mv_wing_2=(+1.25, -0.45, restAngle=-0.44))
   - 発火条件式: 0.25 <= pullRatio <= 0.88 && ball.chainCount >= 2 (要素Aギミック衝突励起 -> 要素B上部蓄光珠加算＆真鍮導管覗き窓点灯 -> 要素C中央双葉ハネ門が 'WING_OPEN' へ展開) && dist(ball, pocket) < pocket.radius * 0.78 && speed < 15.2
   - 到達状態ID: STATE_POCKET_CAPTURED（目標成立状態：2段階状態伝播による双葉ハネ門開放＆入賞蓄積）
   - 発生する構造変化:
     * 中央双葉ハネ門が外開きV字ファンネル（WING_OPEN）へ構造変形し、上部アーチの琥珀蓄光珠およびリレー導管覗き窓が点灯蓄積
     * 手前の天秤受け皿に新しい実体3Dガラス玉メッシュが恒久追加されて積み上がり、皿が物理的に沈下（sinkDepth 増加、段階閾値到達時は脇の部品箱スライド蓋が開いて新規可動ギミック・風車ローターが解放）
     * 次に実行可能な操作: 蓄積した台レイアウトを維持したままの連続発射、または新たに解放された可動ギミックのドラッグ追加配置が可能

3. 具体的入力値3（最大域／過負荷強打）:
   - 具体的入力値: pullRatio = 0.96 (stageIndex = 0)
   - 発火条件式: pullRatio > 0.88 (初速 v0 = 38.80) && 上部赤銅リリーフダンパー衝突インパルス damperImpactImpulse >= 22.0 (実測 41.59)
   - 到達状態ID: STATE_OVERLOAD_TILT_LOCK（目標不成立状態：自動補正なしの過負荷安全ラッチ破綻・発射ロック）
   - 発生する構造変化:
     * 盤面ステータスが 'OVERLOAD_LOCKED' へ遷移し、左上枠から赤銅セーフティ・レバーが物理的に跳ね上がって露出
     * 全入賞ポケットに赤銅アイリスシャッター蓋が被さって閉鎖（pocketsSealed = true）され、プランジャー発射操作がロック（plungerLocked = true）される
     * 次に実行可能な操作: 通常のプランジャー引き発射が禁止され、跳ね上がった赤銅セーフティ・レバーをタップして手動ラッチ解除する操作のみが要求・解放される

（補足・具体的入力値4：pullRatio = 0.42, stageIndex = 1, 可動ギミック未配置時は y < -7.60 へ落下し STATE_DRAIN_MISS へ排他分岐）
================================================================================
*/
