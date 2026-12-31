/**
 * js/main.js
 * 「ボルトを つくる」（bolt_forge / c212_v2 全面改修版）3D鍛冶・旋削ワークショップ本編
 * - ゲームの核（js/processTable.js FSM・遷移条件・2系統状態伝播・2種永続蓄積）と操作・無文字・音響を完全維持
 * - 開始画面パノラマ3/4構図（fov=45, 全4工程＋前景マスター六角ボルト＆半螺合ナット＋真鍮ノギス＋中間鍛造見本を一望）
 * - roughness*roughnessMap 二重乗算解消、非金属 metalness=0、onBeforeCompile 黒皮(0.58)/白銀切削面(0.10..0.22)ラフネス分離
 * - 3面囲み工房建築（耐火レンガ炉裏チムニーブレスト＋下部乱石腰壁＆木笠木＋上部古漆喰＆ハーフティンバー木骨壁）
 * - 工程連動4ゾーン立体道具配置＋床貫通タガ締めオーク丸太切り株アンビル基礎＋曇り窓ガラス・油瓶・2層水桶透過表現
 * - 壁貫通グレア光源廃止・4シャドウ遮蔽整合照明・防振革座面パッド・建築入隅AOストリップ7本
 */

import {
  STATE_IDS,
  ProcessStateMachine,
  verifyInteractiveStateTransitions
} from './processTable.js';

import {
  generateCobbleSoilGroundTextures,
  generateOakWoodTextures,
  generateKilnBrickTextures,
  generateForgedSteelTextures,
  generateSandCastIronTextures,
  generateTurnedSteelTextures,
  generateMachinedBrassTextures,
  generateWovenCanvasClothTextures,
  generateQuenchWaterTextures,
  generateGlowingEmberTextures,
  generateAgedLimePlasterTextures,
  generateAshlarRubbleStoneTextures,
  generateAgedLeatherTextures,
  generateSootyWindowGlassTextures,
  generateContactShadowAOTexture,
  generateCornerAOStripTexture,
  generateWaterStainDecalTexture,
  generateSoftSmokePlumeTexture,
  generateWorkshopEnvironmentMap
} from './textures.js';

import {
  mergeGeometries,
  createBeveledBoxGeometry,
  createSubdividedBoxGeometry,
  createTaperedChimneyFlueGeometry,
  createChamferedHexHeadGeometry,
  createHelicalThreadGeometry,
  createThreadedHexNutGeometry,
  createVernierCaliperGeometry,
  createSwageBlockGeometry,
  createCutBilletSampleGeometry,
  createNotchedRawBarGeometry,
  createChamferedSpareBarGeometry,
  createCastVBlockGeometry,
  createBoundOakAnvilStumpGeometry,
  createLondonAnvilParts,
  createToothedSawBladeGeometry,
  createTurnedSawHandleParts,
  createCastScrollBracketGeometry,
  createBeveledBrassSocketGeometry,
  createIrregularLumpGeometry,
  createCrescentSawChipGeometry,
  createTeardropSparkGeometry,
  createFracturedShaftGeometry,
  createForgeHoodAssembly,
  createLatheMachineAssembly,
  createHelicalCoilSpringGeometry,
  createIrregularMoundGeometry,
  createHammerPartsGeometry,
  createBrassChipTrayGeometry,
  createMetalRibbonCoilGeometry,
  createWoodenBarrelGeometry,
  createBlacksmithTongsGeometry,
  createFirePokerGeometry,
  createStumpSideToolsParts,
  createMeasuringRackToolsParts,
  createBrassThumbOilerParts,
  createOilGlassBottleParts,
  createScrewPitchGaugeParts,
  createTapDieStockGeometry,
  createDrapedLeatherApronGeometry
} from './geometry.js';

import { WorkshopAudio } from './audio.js';

// 自動検証フックを公開し、起動時に状態遷移テーブルの整合性を検証
window.__verifyInteractiveStates = verifyInteractiveStateTransitions;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function detRand(i, salt = 1) {
  let h = Math.imul(i + 67, 374761393) ^ Math.imul(salt + 131, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

/**
 * 赤熱温度パラメータ (0.0〜1.35) から放射発光色と強度を計算
 */
function evaluateThermalGlow(heat, outColor) {
  if (heat <= 0.16) {
    outColor.setRGB(0, 0, 0);
    return 0.0;
  }
  const t = clamp((heat - 0.16) / 1.05, 0, 1.15);
  if (t < 0.35) {
    const k = t / 0.35;
    outColor.setRGB(0.62 * k, 0.05 * k, 0.01 * k);
    return k * 0.95;
  }
  if (t < 0.78) {
    const k = (t - 0.35) / 0.43;
    outColor.setRGB(0.62 + 0.38 * k, 0.05 + 0.45 * k, 0.01 + 0.07 * k);
    return 0.95 + k * 1.15;
  }
  const k = Math.min(1.0, (t - 0.78) / 0.35);
  outColor.setRGB(1.0, 0.50 + 0.47 * k, 0.08 + 0.74 * k);
  return 2.10 + k * 1.35;
}

/**
 * 主役丸棒・ボルト・ナット用の「黒皮(roughness 0.58) vs 白銀切削面(roughnessFactor)」ピクセル単位分離シェーダフック
 * Three.js r128 シェーダキャッシュ衝突防止のため固有 customProgramCacheKey を必ず付与
 */
function attachBlackScaleRoughnessSplit(material, cacheTag = 'v1') {
  const keyStr = 'forged-cut-roughness-split-' + cacheTag;
  material.customProgramCacheKey = function () {
    return keyStr;
  };
  material.onBeforeCompile = function (shader) {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      [
        '#include <roughnessmap_fragment>',
        '#ifdef USE_COLOR',
        '  float vColLuma = dot( vColor.rgb, vec3( 0.299, 0.587, 0.114 ) );',
        '  float cutMask = smoothstep( 0.52, 0.88, vColLuma );',
        '  roughnessFactor = mix( 0.58, roughnessFactor, cutMask );',
        '#endif'
      ].join('\n')
    );
  };
  return material;
}

function initWorkshopApp() {
  const THREE = window.THREE;
  if (!THREE) return;

  // 起動時にインタラクティブ状態遷移アサーションを実行
  verifyInteractiveStateTransitions();

  // 主役視覚スケール係数（processTable.js内部数値は一切変更せず描画同期層のみ拡大）
  const HERO_RADIAL_SCALE = 1.65;
  const HERO_LENGTH_SCALE = 1.24;
  const RACK_BOLT_SCALE = 1.22;

  const canvas = document.getElementById('forge-canvas');
  const container = document.getElementById('workshop-root');

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance'
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  if ('SRGBColorSpace' in THREE && 'outputColorSpace' in renderer) {
    renderer.outputColorSpace = THREE.SRGBColorSpace;
  } else if ('sRGBEncoding' in THREE) {
    renderer.outputEncoding = THREE.sRGBEncoding;
  }
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x090e17, 10.5, 29.0);

  // パノラマ3/4構図のため fov = 45 に設定
  const camera = new THREE.PerspectiveCamera(
    45,
    container.clientWidth / Math.max(1, container.clientHeight),
    0.1,
    65.0
  );

  const envMap = generateWorkshopEnvironmentMap(THREE, renderer);
  if (envMap) {
    scene.environment = envMap;
  }

  // =========================================================================
  // 1. 全プロシージャルPBRテクスチャ生成と物理整合マテリアル構築（二重乗算バグ解消）
  // =========================================================================
  const texCobble = generateCobbleSoilGroundTextures(THREE, 1024, 1024);
  const texOak = generateOakWoodTextures(THREE, 1024, 1024);
  const texBrick = generateKilnBrickTextures(THREE, 1024, 1024);
  const texPlaster = generateAgedLimePlasterTextures(THREE, 1024, 1024);
  const texStoneDado = generateAshlarRubbleStoneTextures(THREE, 1024, 1024);
  const texForgedSteel = generateForgedSteelTextures(THREE, 512, 512);
  const texCastIron = generateSandCastIronTextures(THREE, 512, 512);
  const texTurnedSteel = generateTurnedSteelTextures(THREE, 512, 512);
  const texBrass = generateMachinedBrassTextures(THREE, 512, 512);
  const texCloth = generateWovenCanvasClothTextures(THREE, 512, 512);
  const texLeather = generateAgedLeatherTextures(THREE, 512, 512);
  const texWindowGlass = generateSootyWindowGlassTextures(THREE, 512, 512);
  const texWater = generateQuenchWaterTextures(THREE, 512, 512);
  const texEmber = generateGlowingEmberTextures(THREE, 512, 512);
  const texAO = generateContactShadowAOTexture(THREE, 256);
  const texCornerAO = generateCornerAOStripTexture(THREE, 128, 64);
  const texWaterStain = generateWaterStainDecalTexture(THREE, 256);
  const texSmokePlume = generateSoftSmokePlumeTexture(THREE, 128);

  const MATERIALS = {
    MAT_AGED_PLASTER: new THREE.MeshStandardMaterial({
      name: 'MAT_AGED_PLASTER',
      map: texPlaster.map,
      bumpMap: texPlaster.bumpMap,
      bumpScale: 0.016,
      roughnessMap: texPlaster.roughnessMap,
      roughness: 1.00,
      metalness: 0.00,
      envMap,
      envMapIntensity: 0.03
    }),
    MAT_AGED_PLASTER_VC: new THREE.MeshStandardMaterial({
      name: 'MAT_AGED_PLASTER_VC',
      map: texPlaster.map,
      bumpMap: texPlaster.bumpMap,
      bumpScale: 0.016,
      roughnessMap: texPlaster.roughnessMap,
      roughness: 1.00,
      metalness: 0.00,
      vertexColors: true,
      envMap,
      envMapIntensity: 0.03
    }),
    MAT_STONE_DADO: new THREE.MeshStandardMaterial({
      name: 'MAT_STONE_DADO',
      map: texStoneDado.map,
      bumpMap: texStoneDado.bumpMap,
      bumpScale: 0.032,
      roughnessMap: texStoneDado.roughnessMap,
      roughness: 1.00,
      metalness: 0.00,
      envMap,
      envMapIntensity: 0.04
    }),
    MAT_STONE_DADO_VC: new THREE.MeshStandardMaterial({
      name: 'MAT_STONE_DADO_VC',
      map: texStoneDado.map,
      bumpMap: texStoneDado.bumpMap,
      bumpScale: 0.032,
      roughnessMap: texStoneDado.roughnessMap,
      roughness: 1.00,
      metalness: 0.00,
      vertexColors: true,
      envMap,
      envMapIntensity: 0.04
    }),
    MAT_STONE_TRIM: new THREE.MeshStandardMaterial({
      name: 'MAT_STONE_TRIM',
      color: 0x9099a6,
      map: texStoneDado.map,
      bumpMap: texStoneDado.bumpMap,
      bumpScale: 0.022,
      roughnessMap: texStoneDado.roughnessMap,
      roughness: 1.00,
      metalness: 0.00,
      envMap,
      envMapIntensity: 0.04
    }),
    MAT_KILN_BRICK: new THREE.MeshStandardMaterial({
      name: 'MAT_KILN_BRICK',
      map: texBrick.map,
      bumpMap: texBrick.bumpMap,
      bumpScale: 0.028,
      roughnessMap: texBrick.roughnessMap,
      roughness: 1.00,
      metalness: 0.00,
      envMap,
      envMapIntensity: 0.04
    }),
    MAT_KILN_BRICK_WEATHERED: new THREE.MeshStandardMaterial({
      name: 'MAT_KILN_BRICK_WEATHERED',
      map: texBrick.map,
      bumpMap: texBrick.bumpMap,
      bumpScale: 0.028,
      roughnessMap: texBrick.roughnessMap,
      roughness: 1.00,
      metalness: 0.00,
      vertexColors: true,
      envMap,
      envMapIntensity: 0.04
    }),
    MAT_GROUND_COBBLE: new THREE.MeshStandardMaterial({
      name: 'MAT_GROUND_COBBLE',
      map: texCobble.map,
      bumpMap: texCobble.bumpMap,
      bumpScale: 0.024,
      roughnessMap: texCobble.roughnessMap,
      roughness: 1.00,
      metalness: 0.00,
      envMap,
      envMapIntensity: 0.05
    }),
    MAT_OAK_WORKBENCH: new THREE.MeshStandardMaterial({
      name: 'MAT_OAK_WORKBENCH',
      map: texOak.map,
      bumpMap: texOak.bumpMap,
      bumpScale: 0.015,
      roughnessMap: texOak.roughnessMap,
      roughness: 0.98,
      metalness: 0.00,
      envMap,
      envMapIntensity: 0.06
    }),
    MAT_OAK_HANDLE_DARK: new THREE.MeshStandardMaterial({
      name: 'MAT_OAK_HANDLE_DARK',
      color: 0xb6957a,
      map: texOak.map,
      bumpMap: texOak.bumpMap,
      bumpScale: 0.010,
      roughnessMap: texOak.roughnessMap,
      roughness: 0.78,
      metalness: 0.00,
      envMap,
      envMapIntensity: 0.12
    }),
    MAT_WOVEN_CLOTH: new THREE.MeshStandardMaterial({
      name: 'MAT_WOVEN_CLOTH',
      map: texCloth.map,
      bumpMap: texCloth.bumpMap,
      bumpScale: 0.018,
      roughnessMap: texCloth.roughnessMap,
      roughness: 1.00,
      metalness: 0.00,
      envMap,
      envMapIntensity: 0.02
    }),
    MAT_LEATHER_BELLOWS: new THREE.MeshStandardMaterial({
      name: 'MAT_LEATHER_BELLOWS',
      map: texLeather.map,
      bumpMap: texLeather.bumpMap,
      bumpScale: 0.014,
      roughnessMap: texLeather.roughnessMap,
      roughness: 1.00,
      metalness: 0.00,
      envMap,
      envMapIntensity: 0.10
    }),
    MAT_CAST_IRON_ROUGH: new THREE.MeshStandardMaterial({
      name: 'MAT_CAST_IRON_ROUGH',
      color: 0xa4acb8,
      map: texCastIron.map,
      bumpMap: texCastIron.bumpMap,
      bumpScale: 0.016,
      roughnessMap: texCastIron.roughnessMap,
      roughness: 1.00,
      metalness: 0.82,
      envMap,
      envMapIntensity: 0.46
    }),
    MAT_FORGED_IRON: new THREE.MeshStandardMaterial({
      name: 'MAT_FORGED_IRON',
      color: 0x9aa4b4,
      map: texForgedSteel.map,
      bumpMap: texForgedSteel.bumpMap,
      bumpScale: 0.012,
      roughnessMap: texForgedSteel.roughnessMap,
      roughness: 1.00,
      metalness: 0.88,
      envMap,
      envMapIntensity: 0.74
    }),
    MAT_MACHINED_BRASS: new THREE.MeshStandardMaterial({
      name: 'MAT_MACHINED_BRASS',
      map: texBrass.map,
      bumpMap: texBrass.bumpMap,
      bumpScale: 0.009,
      roughnessMap: texBrass.roughnessMap,
      roughness: 1.00,
      metalness: 0.93,
      envMap,
      envMapIntensity: 1.15
    }),
    MAT_POLISHED_STEEL_WAYS: new THREE.MeshStandardMaterial({
      name: 'MAT_POLISHED_STEEL_WAYS',
      color: 0xe6eef8,
      map: texTurnedSteel.map,
      bumpMap: texTurnedSteel.bumpMap,
      bumpScale: 0.004,
      roughnessMap: texTurnedSteel.roughnessMap,
      roughness: 0.20,
      metalness: 0.96,
      envMap,
      envMapIntensity: 1.42
    }),
    MAT_RAW_STEEL_BAR: attachBlackScaleRoughnessSplit(
      new THREE.MeshStandardMaterial({
        name: 'MAT_RAW_STEEL_BAR',
        color: 0xeef5ff,
        map: texTurnedSteel.map,
        bumpMap: texForgedSteel.bumpMap,
        bumpScale: 0.006,
        roughnessMap: texTurnedSteel.roughnessMap,
        roughness: 0.18,
        metalness: 0.94,
        vertexColors: true,
        envMap,
        envMapIntensity: 1.45
      }),
      'raw-bar'
    ),
    MAT_ACTIVE_WORKPIECE: attachBlackScaleRoughnessSplit(
      new THREE.MeshStandardMaterial({
        name: 'MAT_ACTIVE_WORKPIECE',
        color: 0xf0f6ff,
        map: texTurnedSteel.map,
        bumpMap: texTurnedSteel.bumpMap,
        bumpScale: 0.006,
        roughnessMap: texTurnedSteel.roughnessMap,
        roughness: 0.22,
        metalness: 0.94,
        vertexColors: true,
        emissive: new THREE.Color(0x000000),
        emissiveMap: null,
        emissiveIntensity: 0.0,
        envMap,
        envMapIntensity: 1.45
      }),
      'active-wp'
    ),
    MAT_COMPLETED_BOLT_TEMPLATE: attachBlackScaleRoughnessSplit(
      new THREE.MeshStandardMaterial({
        name: 'MAT_COMPLETED_BOLT_TEMPLATE',
        color: 0xeaf2fc,
        map: texTurnedSteel.map,
        bumpMap: texTurnedSteel.bumpMap,
        bumpScale: 0.005,
        roughnessMap: texTurnedSteel.roughnessMap,
        roughness: 0.18,
        metalness: 0.94,
        vertexColors: true,
        envMap,
        envMapIntensity: 1.45
      }),
      'completed-template'
    ),
    MAT_WINDOW_GLASS: new THREE.MeshStandardMaterial({
      name: 'MAT_WINDOW_GLASS',
      color: 0xd0e2f5,
      map: texWindowGlass.map,
      alphaMap: texWindowGlass.alphaMap,
      roughnessMap: texWindowGlass.roughnessMap,
      bumpMap: texWindowGlass.bumpMap,
      bumpScale: 0.004,
      roughness: 1.00,
      metalness: 0.05,
      transparent: true,
      depthWrite: false,
      envMap,
      envMapIntensity: 0.85
    }),
    MAT_ENAMEL_LAMP_SHADE: new THREE.MeshStandardMaterial({
      name: 'MAT_ENAMEL_LAMP_SHADE',
      color: 0x123828,
      roughness: 0.30,
      metalness: 0.10,
      envMap,
      envMapIntensity: 0.52
    }),
    MAT_QUENCH_WATER: new THREE.MeshStandardMaterial({
      name: 'MAT_QUENCH_WATER',
      map: texWater.map,
      bumpMap: texWater.bumpMap,
      bumpScale: 0.016,
      roughnessMap: texWater.roughnessMap,
      roughness: 1.00,
      metalness: 0.08,
      transparent: true,
      opacity: 0.74,
      envMap,
      envMapIntensity: 1.35
    }),
    MAT_GLOWING_EMBER: new THREE.MeshStandardMaterial({
      name: 'MAT_GLOWING_EMBER',
      map: texEmber.map,
      bumpMap: texEmber.bumpMap,
      bumpScale: 0.042,
      roughnessMap: texEmber.roughnessMap,
      roughness: 0.94,
      metalness: 0.00,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: texEmber.emissiveMap,
      emissiveIntensity: 2.2,
      envMap,
      envMapIntensity: 0.04
    }),
    MAT_SHAVING_FILINGS: new THREE.MeshStandardMaterial({
      name: 'MAT_SHAVING_FILINGS',
      color: 0xe0eaf8,
      map: texTurnedSteel.map,
      bumpMap: texTurnedSteel.bumpMap,
      bumpScale: 0.005,
      roughnessMap: texTurnedSteel.roughnessMap,
      roughness: 0.22,
      metalness: 0.95,
      side: THREE.DoubleSide,
      envMap,
      envMapIntensity: 1.38
    }),
    MAT_FORGE_SCALE_FLAKES: new THREE.MeshStandardMaterial({
      name: 'MAT_FORGE_SCALE_FLAKES',
      color: 0x3b3838,
      map: texCastIron.map,
      bumpMap: texForgedSteel.bumpMap,
      bumpScale: 0.024,
      roughnessMap: texCastIron.roughnessMap,
      roughness: 0.92,
      metalness: 0.45,
      side: THREE.DoubleSide,
      envMap,
      envMapIntensity: 0.24
    }),
    MAT_FORGE_SCALE_SCRAP_VC: new THREE.MeshStandardMaterial({
      name: 'MAT_FORGE_SCALE_SCRAP_VC',
      color: 0x524e52,
      map: texCastIron.map,
      bumpMap: texForgedSteel.bumpMap,
      bumpScale: 0.024,
      roughnessMap: texCastIron.roughnessMap,
      roughness: 0.88,
      metalness: 0.55,
      vertexColors: true,
      envMap,
      envMapIntensity: 0.32
    }),
    MAT_SPARK_GLOW: new THREE.MeshStandardMaterial({
      name: 'MAT_SPARK_GLOW',
      color: 0xfff0b8,
      roughness: 0.22,
      metalness: 0.10,
      emissive: new THREE.Color(0xffb444),
      emissiveIntensity: 3.1
    }),
    MAT_DISTANT_SLATE: new THREE.MeshStandardMaterial({
      name: 'MAT_DISTANT_SLATE',
      color: 0x152030,
      roughness: 0.96,
      metalness: 0.00,
      envMap,
      envMapIntensity: 0.03
    }),
    MAT_DISTANT_WINDOW_GLOW: new THREE.MeshStandardMaterial({
      name: 'MAT_DISTANT_WINDOW_GLOW',
      color: 0xffba66,
      roughness: 0.42,
      metalness: 0.00,
      emissive: new THREE.Color(0xff9d3b),
      emissiveIntensity: 1.45
    }),
    MAT_SKY_GRADIENT_DOME: new THREE.MeshBasicMaterial({
      name: 'MAT_SKY_GRADIENT_DOME',
      vertexColors: true,
      side: THREE.BackSide,
      fog: false
    }),
    MAT_CONTACT_SHADOW_AO: new THREE.MeshBasicMaterial({
      name: 'MAT_CONTACT_SHADOW_AO',
      color: 0x040508,
      map: texAO,
      alphaMap: texAO,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      toneMapped: false,
      fog: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1
    }),
    MAT_CORNER_AO_STRIP: new THREE.MeshBasicMaterial({
      name: 'MAT_CORNER_AO_STRIP',
      color: 0x030407,
      map: texCornerAO,
      alphaMap: texCornerAO,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      toneMapped: false,
      fog: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1
    })
  };

  // InstancedMesh と通常 Mesh のマテリアル共有を厳禁（Three.js r128 互換規則）
  function cloneInstancedMaterial(baseMat, tag = '') {
    const m = baseMat.clone();
    m.name = baseMat.name + '_INSTANCED' + (tag ? '_' + tag : '');
    m.vertexColors = false;
    return m;
  }

  const sharedAOPlane = new THREE.PlaneGeometry(1, 1);
  sharedAOPlane.rotateX(-Math.PI * 0.5);

  function addContactAO(parent, x, y, z, scaleX, scaleZ, opacity = 0.78) {
    let mat = MATERIALS.MAT_CONTACT_SHADOW_AO;
    if (opacity !== 0.78) {
      mat = MATERIALS.MAT_CONTACT_SHADOW_AO.clone();
      mat.name = 'MAT_CONTACT_SHADOW_AO';
      mat.opacity = opacity;
      mat.toneMapped = false;
      mat.fog = false;
      mat.polygonOffset = true;
      mat.polygonOffsetFactor = -1;
      mat.polygonOffsetUnits = -1;
    }
    const ao = new THREE.Mesh(sharedAOPlane, mat);
    ao.position.set(x, y + 0.003, z);
    ao.scale.set(scaleX, 1, scaleZ);
    ao.renderOrder = 1;
    parent.add(ao);
    return ao;
  }

  /**
   * 設備底面の油浸革防振パッド追加（角丸天板との隙間浮きを物理的にゼロ化）
   */
  function addLeatherSeatPad(parent, x, y, z, width, depth, rotY = 0) {
    const pad = new THREE.Mesh(
      createBeveledBoxGeometry(THREE, width, 0.006, depth, 0.0015, 1, 2.5),
      MATERIALS.MAT_LEATHER_BELLOWS
    );
    pad.position.set(x, y + 0.0022, z);
    pad.rotation.y = rotY;
    pad.receiveShadow = true;
    parent.add(pad);
    return pad;
  }

  /**
   * 建築入隅AOストリップ配置ヘルパー（v=0側が入隅接合線に密着するよう配置）
   */
  function addCornerAOStrip(parent, length, stripWidth, pos, euler) {
    const g = new THREE.PlaneGeometry(length, stripWidth);
    // Plane下辺(y = -stripWidth/2, UV v = 0)をローカル原点(y = 0)へシフト
    g.translate(0, stripWidth * 0.5, 0);
    const uv = g.attributes.uv;
    const repU = Math.max(1, Math.round(length * 1.5));
    for (let i = 0; i < uv.count; i++) {
      uv.setX(i, uv.getX(i) * repU);
    }
    const m = new THREE.Mesh(g, MATERIALS.MAT_CORNER_AO_STRIP);
    m.position.set(pos[0], pos[1], pos[2]);
    m.rotation.set(euler[0], euler[1], euler[2]);
    m.renderOrder = 2;
    parent.add(m);
    return m;
  }

  // =========================================================================
  // 2. 窓外4層遠景（石畳路地＋鍛鉄ブラケット外灯＋切妻隣棟＆宵煙3枚＋3D山並み＋薄暮空）
  // =========================================================================
  const smokeWisps = [];
  function buildSkyAndDistantEnvironment() {
    const skyGeom = new THREE.SphereGeometry(48, 36, 26);
    const pos = skyGeom.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const cZenith = new THREE.Color(0x050913);
    const cMid = new THREE.Color(0x14243b);
    const cHorizon = new THREE.Color(0x2d4058);
    const cTownAmber = new THREE.Color(0x4b3022);
    const cGround = new THREE.Color(0x06080d);
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const ny = clamp(pos.getY(i) / 48.0, -1, 1);
      if (ny < 0) {
        tmp.copy(cGround).lerp(cHorizon, clamp(1.0 + ny * 4.5, 0, 1) * 0.30);
      } else if (ny < 0.08) {
        const t = ny / 0.08;
        tmp.copy(cHorizon).lerp(cTownAmber, (1.0 - t) * 0.24);
      } else if (ny < 0.34) {
        const t = (ny - 0.08) / 0.26;
        tmp.copy(cHorizon).lerp(cMid, t);
      } else {
        const t = (ny - 0.34) / 0.66;
        tmp.copy(cMid).lerp(cZenith, Math.pow(t, 0.78));
      }
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }
    skyGeom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    scene.add(new THREE.Mesh(skyGeom, MATERIALS.MAT_SKY_GRADIENT_DOME));

    const vistaGroup = new THREE.Group();

    // 第1層（窓直外 Z = -2.65 .. -7.5）：石畳の路地地面と縁石
    const matAlleyCobble = MATERIALS.MAT_GROUND_COBBLE.clone();
    matAlleyCobble.name = 'MAT_GROUND_COBBLE_ALLEY';
    matAlleyCobble.color.setHex(0x6e7888);
    const alleyPlane = new THREE.Mesh(new THREE.PlaneGeometry(14.0, 6.2), matAlleyCobble);
    alleyPlane.rotation.x = -Math.PI * 0.5;
    alleyPlane.position.set(1.0, -0.02, -5.6);
    vistaGroup.add(alleyPlane);

    const alleyCurb = new THREE.Mesh(
      createBeveledBoxGeometry(THREE, 9.5, 0.14, 0.32, 0.02, 2, 0.8),
      MATERIALS.MAT_STONE_DADO
    );
    alleyCurb.position.set(1.2, 0.05, -7.45);
    vistaGroup.add(alleyCurb);

    // 第4層（Z = -18.2）：96×20 分割ノイズ変位3D山並み
    const ridgeGeom = new THREE.PlaneGeometry(42, 7.5, 96, 20);
    ridgeGeom.rotateX(-Math.PI * 0.5);
    const rPos = ridgeGeom.attributes.position;
    for (let i = 0; i < rPos.count; i++) {
      const x = rPos.getX(i);
      const zLocal = rPos.getZ(i);
      const depthT = clamp((3.75 - zLocal) / 7.5, 0.0, 1.0);
      const envProfile = Math.sin(depthT * Math.PI * 0.88);
      const n1 = Math.sin(x * 0.21 + 0.6) * 1.45 + Math.cos(x * 0.47 - zLocal * 0.35) * 0.82;
      const n2 = Math.sin(x * 1.13 + zLocal * 0.92) * 0.36 + Math.cos(x * 2.35 - zLocal * 1.7) * 0.16;
      const h = Math.max(-0.4, (2.40 + n1 + n2) * envProfile - 0.35);
      rPos.setXYZ(i, x, h, zLocal - 18.2);
    }
    ridgeGeom.computeVertexNormals();
    vistaGroup.add(new THREE.Mesh(ridgeGeom, MATERIALS.MAT_DISTANT_SLATE));

    // 第3層（Z = -8.0 .. -11.8）：切妻隣棟工房3棟＋テーパー煙突2本＋暖色窓灯り
    const matNeighborWall = MATERIALS.MAT_DISTANT_SLATE.clone();
    matNeighborWall.name = 'MAT_DISTANT_SLATE';
    matNeighborWall.color.setHex(0x1b2534);

    const matNeighborRoof = MATERIALS.MAT_DISTANT_SLATE.clone();
    matNeighborRoof.name = 'MAT_DISTANT_SLATE';
    matNeighborRoof.color.setHex(0x101722);

    function createGableWorkshopBuilding(w, wallH, roofH, d) {
      const bGroup = new THREE.Group();
      const s = new THREE.Shape();
      s.moveTo(-w * 0.5, 0);
      s.lineTo(w * 0.5, 0);
      s.lineTo(w * 0.5, wallH);
      s.lineTo(0, wallH + roofH);
      s.lineTo(-w * 0.5, wallH);
      s.closePath();

      const wallGeom = new THREE.ExtrudeGeometry(s, {
        depth: d,
        bevelEnabled: true,
        bevelThickness: 0.04,
        bevelSize: 0.04,
        bevelSegments: 2
      });
      wallGeom.translate(0, 0, -d * 0.5);
      bGroup.add(new THREE.Mesh(wallGeom, matNeighborWall));

      const slopeLen = Math.hypot(w * 0.5 + 0.22, roofH + 0.08);
      const slopeAng = Math.atan2(roofH, w * 0.5);
      for (const side of [-1, 1]) {
        const roofSlab = new THREE.Mesh(
          createBeveledBoxGeometry(THREE, slopeLen, 0.09, d + 0.34, 0.015, 1),
          matNeighborRoof
        );
        roofSlab.position.set(side * (w * 0.25 + 0.06), wallH + roofH * 0.5 + 0.03, 0);
        roofSlab.rotation.z = -side * slopeAng;
        bGroup.add(roofSlab);
      }
      return bGroup;
    }

    const buildings = [
      { x: -1.35, y: -0.1, z: -10.4, w: 3.1, wallH: 2.35, roofH: 1.15, d: 2.4, rotY: 0.14 },
      { x: 1.65, y: -0.1, z: -8.3, w: 2.85, wallH: 2.25, roofH: 1.08, d: 2.2, rotY: -0.16 },
      { x: 4.55, y: -0.1, z: -11.6, w: 3.4, wallH: 2.55, roofH: 1.25, d: 2.6, rotY: -0.08 }
    ];
    for (const b of buildings) {
      const bld = createGableWorkshopBuilding(b.w, b.wallH, b.roofH, b.d);
      bld.position.set(b.x, b.y, b.z);
      bld.rotation.y = b.rotY;
      vistaGroup.add(bld);
    }

    const chimneys = [
      { x: -0.25, z: -10.0, h: 4.1, rTop: 0.17, rBot: 0.28 },
      { x: 2.55, z: -8.2, h: 3.85, rTop: 0.15, rBot: 0.25 }
    ];
    const matSmoke = new THREE.MeshBasicMaterial({
      name: 'MAT_CHIMNEY_SMOKE',
      color: 0x8ea0b8,
      map: texSmokePlume,
      alphaMap: texSmokePlume,
      transparent: true,
      opacity: 0.30,
      depthWrite: false,
      side: THREE.DoubleSide
    });

    chimneys.forEach((ch, idx) => {
      const chGeom = new THREE.CylinderGeometry(ch.rTop, ch.rBot, ch.h, 18);
      const capGeom = new THREE.CylinderGeometry(ch.rTop * 1.24, ch.rTop * 1.18, 0.14, 18);
      capGeom.translate(0, ch.h * 0.5 + 0.05, 0);
      const chMesh = new THREE.Mesh(mergeGeometries(THREE, [chGeom, capGeom]), matNeighborWall);
      chMesh.position.set(ch.x, ch.h * 0.5 - 0.1, ch.z);
      vistaGroup.add(chMesh);

      // 煙突先端から薄くたなびく半透明の宵煙（計3枚）
      const wispCount = idx === 1 ? 2 : 1;
      for (let w = 0; w < wispCount; w++) {
        const wisp = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 2.2), matSmoke);
        wisp.position.set(ch.x + 0.22 + w * 0.35, ch.h + 0.85 + w * 0.42, ch.z);
        wisp.rotation.z = -0.26 - w * 0.12;
        wisp.userData.baseX = wisp.position.x;
        wisp.userData.baseY = wisp.position.y;
        wisp.userData.phase = idx * 2.1 + w * 1.7;
        vistaGroup.add(wisp);
        smokeWisps.push(wisp);
      }
    });

    const litWindows = [
      { x: -0.95, y: 1.38, z: -9.16, rotY: 0.14, w: 0.30, h: 0.42 },
      { x: 1.12, y: 1.32, z: -7.16, rotY: -0.16, w: 0.28, h: 0.40 },
      { x: 1.92, y: 1.32, z: -7.30, rotY: -0.16, w: 0.28, h: 0.40 },
      { x: 4.05, y: 1.50, z: -10.26, rotY: -0.08, w: 0.32, h: 0.44 }
    ];
    for (const lw of litWindows) {
      const pane = new THREE.Mesh(
        new THREE.PlaneGeometry(lw.w, lw.h),
        MATERIALS.MAT_DISTANT_WINDOW_GLOW
      );
      pane.position.set(lw.x, lw.y, lw.z);
      pane.rotation.y = lw.rotY;
      vistaGroup.add(pane);
    }

    // 第2層：隣棟軒先の鍛鉄ブラケット外灯1基（X = +1.15, Y = 2.15, Z = -6.8）＋暖色フィラメント発光＆ハロー
    {
      const lanternGroup = new THREE.Group();
      lanternGroup.position.set(1.15, 2.15, -6.8);

      const armCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.0, 0.12, -0.42),
        new THREE.Vector3(0.0, 0.24, -0.18),
        new THREE.Vector3(0.0, 0.16, 0.0)
      ]);
      const scrollCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.0, -0.16, -0.40),
        new THREE.Vector3(0.0, 0.05, -0.22),
        new THREE.Vector3(0.0, 0.18, -0.08)
      ]);
      const armGeom = new THREE.TubeGeometry(armCurve, 12, 0.016, 8, false);
      const scrollGeom = new THREE.TubeGeometry(scrollCurve, 10, 0.011, 8, false);

      const hoodPts = [
        new THREE.Vector2(0.0, 0.16),
        new THREE.Vector2(0.04, 0.14),
        new THREE.Vector2(0.14, 0.06),
        new THREE.Vector2(0.09, 0.05),
        new THREE.Vector2(0.06, -0.12),
        new THREE.Vector2(0.0, -0.15)
      ];
      const cageRoof = new THREE.LatheGeometry(hoodPts, 6);
      const ironLantern = new THREE.Mesh(
        mergeGeometries(THREE, [armGeom, scrollGeom]),
        MATERIALS.MAT_FORGED_IRON
      );
      lanternGroup.add(ironLantern);

      const capPts = [
        new THREE.Vector2(0.0, 0.17),
        new THREE.Vector2(0.035, 0.14),
        new THREE.Vector2(0.145, 0.06),
        new THREE.Vector2(0.0, 0.055)
      ];
      const lanternCap = new THREE.Mesh(
        new THREE.LatheGeometry(capPts, 6),
        MATERIALS.MAT_FORGED_IRON
      );
      lanternGroup.add(lanternCap);
      cageRoof.dispose();

      const matLanternCore = new THREE.MeshStandardMaterial({
        name: 'MAT_STREET_LANTERN_CORE',
        color: 0xffe4a8,
        roughness: 0.2,
        metalness: 0.0,
        emissive: new THREE.Color(0xffaa3c),
        emissiveIntensity: 3.6
      });
      const lanternGlass = new THREE.Mesh(
        new THREE.CylinderGeometry(0.075, 0.052, 0.18, 6),
        matLanternCore
      );
      lanternGlass.position.y = -0.03;
      lanternGroup.add(lanternGlass);

      // 柔らかい暖色ハロービルボード＋シャドウなし局所ポイント光（テクスチャユニット上限を圧迫しない）
      const matHalo = new THREE.MeshBasicMaterial({
        name: 'MAT_LANTERN_HALO',
        color: 0xffb250,
        map: texAO,
        alphaMap: texAO,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
        toneMapped: false
      });
      const haloPlane = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), matHalo);
      haloPlane.position.set(0, -0.03, 0.08);
      lanternGroup.add(haloPlane);

      const alleyLight = new THREE.PointLight(0xffa642, 1.05, 5.2, 2.0);
      alleyLight.position.set(1.15, 2.05, -6.65);
      vistaGroup.add(alleyLight);

      vistaGroup.add(lanternGroup);
    }

    scene.add(vistaGroup);
  }
  buildSkyAndDistantEnvironment();

  // =========================================================================
  // 2.5 遮蔽整合シャドウ照明（壁貫通グレア光源廃止・4シャドウ光源＋小径補助スポット）
  // =========================================================================
  const BENCH_Y = 0.92;
  const LATHE_CHUCK_X = 1.18;
  const LATHE_AXIS_Y = BENCH_Y + 0.41; // 1.33
  const LATHE_AXIS_Z = 0.08;

  // 1. 環境半球光（強度 0.11 に絞り、作業台下・入隅・天井梁奥に本物の深い暗部を残す）
  const hemiLight = new THREE.HemisphereLight(0x2b3e5e, 0x060504, 0.11);
  scene.add(hemiLight);

  // 2. 主キーライト（2048×2048 シャドウ）
  const keyDirLight = new THREE.DirectionalLight(0xd4e6ff, 1.14);
  keyDirLight.position.set(1.8, 4.9, 2.3);
  keyDirLight.target.position.set(-0.3, 0.9, -0.2);
  keyDirLight.castShadow = true;
  keyDirLight.shadow.mapSize.width = 2048;
  keyDirLight.shadow.mapSize.height = 2048;
  keyDirLight.shadow.camera.left = -4.8;
  keyDirLight.shadow.camera.right = 4.6;
  keyDirLight.shadow.camera.top = 3.8;
  keyDirLight.shadow.camera.bottom = -2.6;
  keyDirLight.shadow.camera.near = 0.8;
  keyDirLight.shadow.camera.far = 15.5;
  keyDirLight.shadow.bias = -0.00025;
  keyDirLight.shadow.normalBias = 0.012;
  scene.add(keyDirLight);
  scene.add(keyDirLight.target);

  // 3. 窓斜光スポット（壁貫通 windowRimLight を完全廃止し、アーチ窓・マリオン・ガラス瓶の影を投影する 1024×1024 シャドウSpotLight）
  const windowShaftSpot = new THREE.SpotLight(0x7aaeff, 1.65, 9.5, 0.56, 0.52, 1.6);
  windowShaftSpot.position.set(0.82, 2.55, -2.95);
  windowShaftSpot.target.position.set(-0.15, 0.92, 0.35);
  windowShaftSpot.castShadow = true;
  windowShaftSpot.shadow.mapSize.width = 1024;
  windowShaftSpot.shadow.mapSize.height = 1024;
  windowShaftSpot.shadow.camera.near = 0.5;
  windowShaftSpot.shadow.camera.far = 9.5;
  windowShaftSpot.shadow.bias = -0.0003;
  scene.add(windowShaftSpot);
  scene.add(windowShaftSpot.target);

  // 4. 鍛冶炉の局所赤熱ライト（512×512 シャドウ）＋短距離コア光
  const forgeFireLight = new THREE.PointLight(0xff5c10, 3.10, 3.4, 2.0);
  forgeFireLight.position.set(-0.95, 1.23, -0.18);
  forgeFireLight.castShadow = true;
  forgeFireLight.shadow.mapSize.width = 512;
  forgeFireLight.shadow.mapSize.height = 512;
  forgeFireLight.shadow.bias = -0.0007;
  scene.add(forgeFireLight);

  const forgeCoreLight = new THREE.PointLight(0xffe29a, 1.35, 1.1, 2.0);
  forgeCoreLight.position.set(-0.95, 1.17, -0.18);
  scene.add(forgeCoreLight);

  // 5. 旋盤グースネック作業灯（1024×1024 シャドウ有効化：主軸・バイト・ベッド肉抜き窓の影を真鍮受け皿へ投影）
  const latheTaskSpot = new THREE.SpotLight(0xffe6b8, 2.30, 3.2, 0.50, 0.55, 2.0);
  latheTaskSpot.position.set(1.58, 1.88, -0.14);
  latheTaskSpot.target.position.set(1.50, 1.33, 0.08);
  latheTaskSpot.castShadow = true;
  latheTaskSpot.shadow.mapSize.width = 1024;
  latheTaskSpot.shadow.mapSize.height = 1024;
  latheTaskSpot.shadow.camera.near = 0.18;
  latheTaskSpot.shadow.camera.far = 3.2;
  latheTaskSpot.shadow.bias = -0.0003;
  scene.add(latheTaskSpot);
  scene.add(latheTaskSpot.target);

  // 6. 主役ワークピース追従小径ピンポイントスポット（angle: 0.30, 強度: 0.76 で周囲の影を洗い流さずねじ山稜線のみ引き立てる）
  const heroWorkpieceSpot = new THREE.SpotLight(0xf0f6ff, 0.76, 2.6, 0.30, 0.60, 2.0);
  heroWorkpieceSpot.target.position.set(-2.08, BENCH_Y + 0.215, 0.10);
  heroWorkpieceSpot.position.set(-2.08 + 0.55, BENCH_Y + 0.215 + 1.25, 0.10 + 0.95);
  scene.add(heroWorkpieceSpot);
  scene.add(heroWorkpieceSpot.target);

  // =========================================================================
  // 3. 3面囲み工房建築（耐火レンガチムニー＋乱石腰壁＋古漆喰＆ハーフティンバー木骨壁＋曇りガラス窓）
  // =========================================================================
  const workshopGroup = new THREE.Group();
  scene.add(workshopGroup);

  const floorMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 24, 24, 24),
    MATERIALS.MAT_GROUND_COBBLE
  );
  floorMesh.rotation.x = -Math.PI * 0.5;
  floorMesh.receiveShadow = true;
  workshopGroup.add(floorMesh);

  addContactAO(workshopGroup, -0.1, 0.0005, 0.0, 6.4, 1.85, 0.88);

  const LEFT_WALL_X = -3.95;
  const RIGHT_WALL_X = 3.35;
  const BACK_WALL_Z = -2.35;
  const BACK_FACE_Z = -2.14;
  const WING_FRONT_Z = 2.85; // オービット回転でも壁端が虚空に切れない袖壁奥行き
  const WING_LEN_Z = WING_FRONT_Z - BACK_WALL_Z; // 5.20m
  const WING_MID_Z = (BACK_WALL_Z + WING_FRONT_Z) * 0.5; // +0.25m

  // 古漆喰・乱石腰壁・チムニー用の空間頂点カラー関数（入隅・床際・天井梁下・炉裏煤の自然な陰影）
  function makePlasterColorFn(wxCenter, wyCenter, wzCenter) {
    return (lx, ly, lz) => {
      const wx = wxCenter + lx;
      const wy = wyCenter + ly;
      const wz = wzCenter + lz;
      const cornerLeft = clamp((wx - LEFT_WALL_X) / 0.85, 0.0, 1.0);
      const cornerRight = clamp((RIGHT_WALL_X - wx) / 0.85, 0.0, 1.0);
      const cornerBack = clamp((wz - BACK_FACE_Z) / 0.85, 0.0, 1.0);
      const cornerShade = 0.62 + 0.38 * Math.min(1.0, cornerLeft * cornerRight + cornerBack * 0.35);

      const dxChim = Math.abs(wx - (-0.95));
      const chimSoot = dxChim < 1.45 ? 1.0 - Math.exp(-(dxChim * dxChim) / 0.95) * 0.34 : 1.0;
      const eaveShade = 1.0 - clamp((wy - 3.35) / 1.05, 0.0, 1.0) * 0.48;
      const wave = 1.0 + Math.sin(wx * 1.1 + wy * 0.9) * 0.07;
      const c = clamp(cornerShade * chimSoot * eaveShade * wave, 0.28, 1.08);
      return [c * 0.98, c * 1.00, c * 1.03];
    };
  }

  function makeDadoColorFn(wxCenter, wyCenter) {
    return (lx, ly) => {
      const wx = wxCenter + lx;
      const wy = wyCenter + ly;
      const floorDamp = 0.44 + 0.56 * clamp(wy / 0.62, 0.0, 1.0);
      const wave = 0.94 + 0.10 * Math.cos(wx * 1.3 + wy * 1.7);
      const c = clamp(floorDamp * wave, 0.26, 1.06);
      return [c * 0.97, c * 0.99, c * 1.03];
    };
  }

  const matHalfTimberOak = MATERIALS.MAT_OAK_WORKBENCH.clone();
  matHalfTimberOak.name = 'MAT_OAK_HALF_TIMBER';
  matHalfTimberOak.color.setHex(0x635042);
  matHalfTimberOak.roughness = 0.98;

  // --- 領域A: 耐火レンガ防火チムニーブレスト（中心 X = -0.95, 幅 1.64m [X = -1.77 .. -0.13], 前面 Z = -1.98） ---
  const CHIMNEY_X = -0.95;
  const CHIMNEY_W = 1.64; // -1.77 .. -0.13
  const CHIMNEY_COURSE_H = 0.138; // レンガ1段の実寸ピッチ 0.138m
  const CHIMNEY_UV_SCALE = 1.0 / (16.0 * CHIMNEY_COURSE_H); // 16段 = 2.208m

  {
    function evalChimneySoot(lx, ly, centerY) {
      const wx = CHIMNEY_X + lx;
      const wy = centerY + ly;
      const dx = (wx - CHIMNEY_X) / 0.72;
      const yPlume = wy < 1.05 ? 0.15 : Math.min(1.0, (wy - 0.90) / 0.85);
      const soot = 1.0 - Math.exp(-dx * dx * 1.2) * yPlume * 0.64;
      const eave = 1.0 - clamp((wy - 3.45) / 0.95, 0.0, 1.0) * 0.42;
      const c = clamp(soot * eave, 0.22, 1.04);
      return [c * 0.97, c * 0.98, c * 1.02];
    }

    // チムニー下部石造台座 (Y = 0.0 .. 0.30m)
    const chimPlinth = new THREE.Mesh(
      createBeveledBoxGeometry(THREE, CHIMNEY_W + 0.08, 0.30, 0.42, 0.014, 2, 0.75),
      MATERIALS.MAT_STONE_DADO
    );
    chimPlinth.position.set(CHIMNEY_X, 0.15, -2.16);
    chimPlinth.castShadow = true;
    chimPlinth.receiveShadow = true;
    workshopGroup.add(chimPlinth);

    // チムニー胸壁本体 (Y = 0.30 .. 2.45m, 高さ2.15m, 中心Y = 1.375m, 前面 Z = -1.98)
    // Y = 0.30m でテクスチャ v = 0 (水平目地) に一致させる uvOffsetV
    const lowerCenterY = 1.375;
    const uvOffVLower = (lowerCenterY - 0.30) * CHIMNEY_UV_SCALE;
    const chimLower = new THREE.Mesh(
      createSubdividedBoxGeometry(
        THREE,
        CHIMNEY_W,
        2.15,
        0.38,
        18,
        18,
        4,
        CHIMNEY_UV_SCALE,
        (lx, ly) => evalChimneySoot(lx, ly, lowerCenterY),
        0.5,
        uvOffVLower
      ),
      MATERIALS.MAT_KILN_BRICK_WEATHERED
    );
    chimLower.position.set(CHIMNEY_X, lowerCenterY, -2.17);
    chimLower.castShadow = true;
    chimLower.receiveShadow = true;
    workshopGroup.add(chimLower);

    // 石造マントルコーベル（Y = 2.45m、段付き持ち送り石2段）
    const corbel1 = new THREE.Mesh(
      createBeveledBoxGeometry(THREE, CHIMNEY_W + 0.10, 0.085, 0.44, 0.012, 2, 0.8),
      MATERIALS.MAT_STONE_TRIM
    );
    corbel1.position.set(CHIMNEY_X, 2.49, -2.15);
    corbel1.castShadow = true;
    corbel1.receiveShadow = true;
    workshopGroup.add(corbel1);

    const corbel2 = new THREE.Mesh(
      createBeveledBoxGeometry(THREE, CHIMNEY_W + 0.18, 0.095, 0.49, 0.014, 2, 0.8),
      MATERIALS.MAT_STONE_TRIM
    );
    corbel2.position.set(CHIMNEY_X, 2.58, -2.13);
    corbel2.castShadow = true;
    corbel2.receiveShadow = true;
    workshopGroup.add(corbel2);

    // 上部テーパー煙突胸壁 (Y = 2.63 .. 4.38m, 幅 1.54m -> 1.06m へ天井煙道へ絞り込み)
    const upperH = 1.75;
    const upperCenterY = 2.63 + upperH * 0.5;
    const uvOffVUpper = (upperCenterY - 0.30) * CHIMNEY_UV_SCALE;
    const chimUpper = new THREE.Mesh(
      createTaperedChimneyFlueGeometry(
        THREE,
        1.54,
        1.06,
        upperH,
        0.36,
        0.26,
        CHIMNEY_UV_SCALE,
        (lx, ly) => evalChimneySoot(lx, ly, upperCenterY),
        0.5,
        uvOffVUpper
      ),
      MATERIALS.MAT_KILN_BRICK_WEATHERED
    );
    chimUpper.position.set(CHIMNEY_X, upperCenterY, -2.18);
    chimUpper.castShadow = true;
    chimUpper.receiveShadow = true;
    workshopGroup.add(chimUpper);

    // チムニーブレスト前面・側面のみに限定し、段ピッチ 0.138m へ厳密スナップさせたせり出し単体レンガ 18個
    const singleBrickGeom = createBeveledBoxGeometry(THREE, 0.235, 0.120, 0.085, 0.008, 2, 0.8);
    const matReliefBrick = cloneInstancedMaterial(MATERIALS.MAT_KILN_BRICK, 'CHIMNEY_RELIEF');
    const protrudingBricksInstanced = new THREE.InstancedMesh(singleBrickGeom, matReliefBrick, 18);
    protrudingBricksInstanced.castShadow = true;
    protrudingBricksInstanced.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const bCol = new THREE.Color();
    const brickPalette = [0x543830, 0x764536, 0x82573f, 0x524945, 0x3b2c28];
    const chimneyBrickSpecs = [
      // 前面左・右（炉フード裏の中央X=-0.95を避けて両脇に配置し視認性を最大化、全て段番号 courseIdx にスナップ）
      { side: 'F', course: 2, x: -1.56 },
      { side: 'F', course: 4, x: -1.48 },
      { side: 'F', course: 6, x: -1.58 },
      { side: 'F', course: 8, x: -1.44 },
      { side: 'F', course: 10, x: -1.55 },
      { side: 'F', course: 12, x: -1.46 },
      { side: 'F', course: 14, x: -1.52 },
      { side: 'F', course: 2, x: -0.34 },
      { side: 'F', course: 5, x: -0.42 },
      { side: 'F', course: 7, x: -0.32 },
      { side: 'F', course: 9, x: -0.44 },
      { side: 'F', course: 11, x: -0.35 },
      { side: 'F', course: 13, x: -0.40 },
      { side: 'F', course: 18, x: -1.22, upper: true },
      { side: 'F', course: 20, x: -0.68, upper: true },
      // チムニー左・右側面
      { side: 'L', course: 3, z: -2.06 },
      { side: 'L', course: 9, z: -2.05 },
      { side: 'R', course: 6, z: -2.06 }
    ];

    for (let i = 0; i < 18; i++) {
      const sp = chimneyBrickSpecs[i];
      // 段中心 Y = 0.30 + (course + 0.5) * 0.138 に完全スナップ（目地跨ぎゼロ）
      const by = 0.30 + (sp.course + 0.5) * CHIMNEY_COURSE_H;
      const jut = 0.015 + detRand(i, 83) * 0.011;
      if (sp.side === 'F') {
        const frontZ = sp.upper ? -2.02 : -1.98;
        dummy.position.set(sp.x, by, frontZ - 0.042 + jut);
        dummy.rotation.set(0, (detRand(i, 103) - 0.5) * 0.03, (detRand(i, 109) - 0.5) * 0.015);
      } else if (sp.side === 'L') {
        dummy.position.set(-1.77 + 0.042 - jut, by, sp.z);
        dummy.rotation.set(0, Math.PI * 0.5, 0);
      } else {
        dummy.position.set(-0.13 - 0.042 + jut, by, sp.z);
        dummy.rotation.set(0, Math.PI * 0.5, 0);
      }
      dummy.scale.set(0.94 + detRand(i, 113) * 0.10, 1.0, 1.0);
      dummy.updateMatrix();
      protrudingBricksInstanced.setMatrixAt(i, dummy.matrix);

      bCol.setHex(brickPalette[i % brickPalette.length]);
      bCol.multiplyScalar(0.76 + detRand(i, 139) * 0.32);
      protrudingBricksInstanced.setColorAt(i, bCol);
    }
    protrudingBricksInstanced.instanceMatrix.needsUpdate = true;
    protrudingBricksInstanced.instanceColor.needsUpdate = true;
    workshopGroup.add(protrudingBricksInstanced);
  }

  // --- 領域B & C: 背面壁・左右袖壁の下部乱石腰壁（Y = 0..1.12m）＋オーク笠木＋上部古漆喰＆ハーフティンバー木骨壁 ---
  // 窓開口はチムニー右脇と一切干渉しない X = -0.04 .. +2.40 (中心 X = +1.18, 幅 2.44m, Y = 1.135 .. 3.52m) に配置
  const WIN_LEFT_X = -0.04;
  const WIN_RIGHT_X = 2.40;
  const WIN_CENTER_X = (WIN_LEFT_X + WIN_RIGHT_X) * 0.5; // +1.18
  const WIN_SPAN = WIN_RIGHT_X - WIN_LEFT_X; // 2.44

  {
    // 1) 背面壁 下部乱石腰壁（左ベイ X = -3.95..-1.77、右＆窓下通し X = -0.13..+3.35, Y = 0..1.12m）
    const leftBackDado = new THREE.Mesh(
      createSubdividedBoxGeometry(
        THREE,
        2.18,
        1.12,
        0.42,
        14,
        8,
        2,
        0.52,
        makeDadoColorFn(-2.86, 0.56),
        0.1,
        0.0
      ),
      MATERIALS.MAT_STONE_DADO_VC
    );
    leftBackDado.position.set(-2.86, 0.56, BACK_WALL_Z);
    leftBackDado.receiveShadow = true;
    leftBackDado.castShadow = true;
    workshopGroup.add(leftBackDado);

    const rightBackDado = new THREE.Mesh(
      createSubdividedBoxGeometry(
        THREE,
        3.48,
        1.12,
        0.42,
        22,
        8,
        2,
        0.52,
        makeDadoColorFn(1.61, 0.56),
        0.45,
        0.0
      ),
      MATERIALS.MAT_STONE_DADO_VC
    );
    rightBackDado.position.set(1.61, 0.56, BACK_WALL_Z);
    rightBackDado.receiveShadow = true;
    rightBackDado.castShadow = true;
    workshopGroup.add(rightBackDado);

    // 背面壁 ダークオーク見切り笠木レール（Y = 1.12m, 高さ0.075m, 壁面からの出0.045m）
    const leftDadoRail = new THREE.Mesh(
      createBeveledBoxGeometry(THREE, 2.20, 0.075, 0.10, 0.010, 2, 0.6),
      matHalfTimberOak
    );
    leftDadoRail.position.set(-2.86, 1.135, BACK_FACE_Z + 0.005);
    leftDadoRail.castShadow = true;
    leftDadoRail.receiveShadow = true;
    workshopGroup.add(leftDadoRail);

    const rightDadoRail = new THREE.Mesh(
      createBeveledBoxGeometry(THREE, 0.96, 0.075, 0.10, 0.010, 2, 0.6),
      matHalfTimberOak
    );
    rightDadoRail.position.set(2.88, 1.135, BACK_FACE_Z + 0.005);
    rightDadoRail.castShadow = true;
    rightDadoRail.receiveShadow = true;
    workshopGroup.add(rightDadoRail);

    // 2) 背面壁 上部古漆喰壁（左ベイ X = -3.95..-1.77、窓脇左小柱 X = -0.13..-0.04、窓上スパンドレル、右ベイ X = +2.40..+3.35）
    const upperH = 3.23; // Y = 1.15 .. 4.38
    const upperCY = 1.15 + upperH * 0.5;

    const leftBackPlaster = new THREE.Mesh(
      createSubdividedBoxGeometry(
        THREE,
        2.18,
        upperH,
        0.42,
        16,
        18,
        2,
        0.38,
        makePlasterColorFn(-2.86, upperCY, BACK_WALL_Z),
        0.12,
        0.18
      ),
      MATERIALS.MAT_AGED_PLASTER_VC
    );
    leftBackPlaster.position.set(-2.86, upperCY, BACK_WALL_Z);
    leftBackPlaster.receiveShadow = true;
    leftBackPlaster.castShadow = true;
    workshopGroup.add(leftBackPlaster);

    const winLeftJambPlaster = new THREE.Mesh(
      createSubdividedBoxGeometry(
        THREE,
        0.10,
        upperH,
        0.42,
        2,
        12,
        2,
        0.38,
        makePlasterColorFn(-0.085, upperCY, BACK_WALL_Z)
      ),
      MATERIALS.MAT_AGED_PLASTER_VC
    );
    winLeftJambPlaster.position.set(-0.085, upperCY, BACK_WALL_Z);
    winLeftJambPlaster.receiveShadow = true;
    workshopGroup.add(winLeftJambPlaster);

    const winHeaderPlaster = new THREE.Mesh(
      createSubdividedBoxGeometry(
        THREE,
        WIN_SPAN + 0.04,
        0.86,
        0.42,
        16,
        6,
        2,
        0.38,
        makePlasterColorFn(WIN_CENTER_X, 3.95, BACK_WALL_Z),
        0.34,
        0.62
      ),
      MATERIALS.MAT_AGED_PLASTER_VC
    );
    winHeaderPlaster.position.set(WIN_CENTER_X, 3.95, BACK_WALL_Z);
    winHeaderPlaster.receiveShadow = true;
    winHeaderPlaster.castShadow = true;
    workshopGroup.add(winHeaderPlaster);

    const rightBackPlaster = new THREE.Mesh(
      createSubdividedBoxGeometry(
        THREE,
        0.95,
        upperH,
        0.42,
        10,
        18,
        2,
        0.38,
        makePlasterColorFn(2.875, upperCY, BACK_WALL_Z),
        0.68,
        0.24
      ),
      MATERIALS.MAT_AGED_PLASTER_VC
    );
    rightBackPlaster.position.set(2.875, upperCY, BACK_WALL_Z);
    rightBackPlaster.receiveShadow = true;
    rightBackPlaster.castShadow = true;
    workshopGroup.add(rightBackPlaster);

    // 3) 古漆喰の剥離レンガ覗きパッチ2箇所（左背面 X = -2.95, Y = 1.62 と 右背面 X = +2.86, Y = 1.88）
    const brickPatchCenters = [
      { x: -2.95, y: 1.62, seed: 1 },
      { x: 2.86, y: 1.88, seed: 2 }
    ];
    for (const bp of brickPatchCenters) {
      // 漆喰面から僅かに段落ち・縁取りされた不規則漆喰剥離リム＋下地古レンガ4個
      const patchBack = new THREE.Mesh(
        createBeveledBoxGeometry(THREE, 0.34, 0.22, 0.020, 0.004, 1, 0.9),
        MATERIALS.MAT_STONE_DADO
      );
      patchBack.position.set(bp.x, bp.y, BACK_FACE_Z - 0.004);
      workshopGroup.add(patchBack);

      const subBricks = [
        { ox: -0.07, oy: 0.045, w: 0.145 },
        { ox: 0.078, oy: 0.045, w: 0.130 },
        { ox: -0.02, oy: -0.045, w: 0.155 },
        { ox: 0.11, oy: -0.045, w: 0.082 }
      ];
      const patchGeoms = [];
      for (const sb of subBricks) {
        const g = createBeveledBoxGeometry(THREE, sb.w, 0.074, 0.022, 0.004, 1, 1.1);
        g.translate(bp.x + sb.ox, bp.y + sb.oy, BACK_FACE_Z - 0.001);
        patchGeoms.push(g);
      }
      const patchBrickMesh = new THREE.Mesh(
        mergeGeometries(THREE, patchGeoms),
        MATERIALS.MAT_KILN_BRICK
      );
      patchBrickMesh.receiveShadow = true;
      workshopGroup.add(patchBrickMesh);

      // 剥離周囲の不規則な漆喰盛り上がり縁（段差 0.012m 表現）
      const rimGeoms = [];
      for (let k = 0; k < 7; k++) {
        const ang = (k / 7) * Math.PI * 2.0 + bp.seed * 0.5;
        const rg = createBeveledBoxGeometry(THREE, 0.13, 0.042, 0.016, 0.005, 1, 0.6);
        rg.rotateZ(ang + Math.PI * 0.5);
        rg.translate(bp.x + Math.cos(ang) * 0.175, bp.y + Math.sin(ang) * 0.115, BACK_FACE_Z + 0.006);
        rimGeoms.push(rg);
      }
      const rimMesh = new THREE.Mesh(mergeGeometries(THREE, rimGeoms), MATERIALS.MAT_AGED_PLASTER);
      rimMesh.receiveShadow = true;
      workshopGroup.add(rimMesh);
    }

    // 4) 左袖壁（内面 X = -3.95, Z = -2.35 .. +2.85）：下部乱石腰壁＋木枠ルーバー高窓開口（Z = -1.06..-0.14, Y = 2.30..3.25）
    const leftWingCenterX = LEFT_WALL_X - 0.18;
    const leftWingDado = new THREE.Mesh(
      createSubdividedBoxGeometry(
        THREE,
        0.36,
        1.12,
        WING_LEN_Z,
        2,
        8,
        24,
        0.52,
        makeDadoColorFn(LEFT_WALL_X, 0.56)
      ),
      MATERIALS.MAT_STONE_DADO_VC
    );
    leftWingDado.position.set(leftWingCenterX, 0.56, WING_MID_Z);
    leftWingDado.receiveShadow = true;
    leftWingDado.castShadow = true;
    workshopGroup.add(leftWingDado);

    const leftWingRail = new THREE.Mesh(
      createBeveledBoxGeometry(THREE, 0.10, 0.075, WING_LEN_Z, 0.010, 2, 0.6),
      matHalfTimberOak
    );
    leftWingRail.position.set(LEFT_WALL_X + 0.005, 1.135, WING_MID_Z);
    leftWingRail.castShadow = true;
    workshopGroup.add(leftWingRail);

    // 左袖壁上部古漆喰（高窓開口 Y=2.30..3.25, Z=-1.06..-0.14 を抜く4分割パネル）
    const lwPanels = [
      { y0: 1.15, y1: 2.30, z0: BACK_WALL_Z, z1: WING_FRONT_Z },
      { y0: 3.25, y1: 4.38, z0: BACK_WALL_Z, z1: WING_FRONT_Z },
      { y0: 2.30, y1: 3.25, z0: BACK_WALL_Z, z1: -1.06 },
      { y0: 2.30, y1: 3.25, z0: -0.14, z1: WING_FRONT_Z }
    ];
    for (const pnl of lwPanels) {
      const ph = pnl.y1 - pnl.y0;
      const pzLen = pnl.z1 - pnl.z0;
      const pcy = pnl.y0 + ph * 0.5;
      const pcz = pnl.z0 + pzLen * 0.5;
      const mesh = new THREE.Mesh(
        createSubdividedBoxGeometry(
          THREE,
          0.36,
          ph,
          pzLen,
          2,
          8,
          10,
          0.38,
          makePlasterColorFn(LEFT_WALL_X, pcy, pcz)
        ),
        MATERIALS.MAT_AGED_PLASTER_VC
      );
      mesh.position.set(leftWingCenterX, pcy, pcz);
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      workshopGroup.add(mesh);
    }

    // 左袖壁の木枠ルーバー小高窓（Y = 2.30..3.25, Z = -0.60 中心）
    {
      const louverParts = [];
      for (const fy of [2.32, 3.23]) {
        const sill = createBeveledBoxGeometry(THREE, 0.42, 0.055, 0.98, 0.008, 2, 0.8);
        sill.translate(leftWingCenterX + 0.02, fy, -0.60);
        louverParts.push(sill);
      }
      for (const fz of [-1.05, -0.15]) {
        const jamb = createBeveledBoxGeometry(THREE, 0.40, 0.94, 0.055, 0.008, 2, 0.8);
        jamb.translate(leftWingCenterX + 0.02, 2.775, fz);
        louverParts.push(jamb);
      }
      for (let sl = 0; sl < 5; sl++) {
        const slat = createBeveledBoxGeometry(THREE, 0.14, 0.024, 0.86, 0.004, 1, 1.0);
        slat.rotateZ(-0.48);
        slat.translate(LEFT_WALL_X - 0.10, 2.46 + sl * 0.155, -0.60);
        louverParts.push(slat);
      }
      const louverMesh = new THREE.Mesh(mergeGeometries(THREE, louverParts), matHalfTimberOak);
      louverMesh.castShadow = true;
      workshopGroup.add(louverMesh);

      const clerestoryGlass = new THREE.Mesh(
        new THREE.PlaneGeometry(0.86, 0.88),
        MATERIALS.MAT_WINDOW_GLASS
      );
      clerestoryGlass.rotation.y = Math.PI * 0.5;
      clerestoryGlass.position.set(LEFT_WALL_X - 0.22, 2.775, -0.60);
      workshopGroup.add(clerestoryGlass);
    }

    // 5) 右袖壁（内面 X = +3.35, Z = -2.35 .. +2.85）：下部乱石腰壁＋木笠木＋上部古漆喰
    const rightWingCenterX = RIGHT_WALL_X + 0.18;
    const rightWingDado = new THREE.Mesh(
      createSubdividedBoxGeometry(
        THREE,
        0.36,
        1.12,
        WING_LEN_Z,
        2,
        8,
        24,
        0.52,
        makeDadoColorFn(RIGHT_WALL_X, 0.56)
      ),
      MATERIALS.MAT_STONE_DADO_VC
    );
    rightWingDado.position.set(rightWingCenterX, 0.56, WING_MID_Z);
    rightWingDado.receiveShadow = true;
    rightWingDado.castShadow = true;
    workshopGroup.add(rightWingDado);

    const rightWingRail = new THREE.Mesh(
      createBeveledBoxGeometry(THREE, 0.10, 0.075, WING_LEN_Z, 0.010, 2, 0.6),
      matHalfTimberOak
    );
    rightWingRail.position.set(RIGHT_WALL_X - 0.005, 1.135, WING_MID_Z);
    rightWingRail.castShadow = true;
    workshopGroup.add(rightWingRail);

    const rightWingPlaster = new THREE.Mesh(
      createSubdividedBoxGeometry(
        THREE,
        0.36,
        upperH,
        WING_LEN_Z,
        2,
        18,
        24,
        0.38,
        makePlasterColorFn(RIGHT_WALL_X, upperCY, WING_MID_Z)
      ),
      MATERIALS.MAT_AGED_PLASTER_VC
    );
    rightWingPlaster.position.set(rightWingCenterX, upperCY, WING_MID_Z);
    rightWingPlaster.receiveShadow = true;
    rightWingPlaster.castShadow = true;
    workshopGroup.add(rightWingPlaster);

    // 6) ハーフティンバー木骨構造（太さ 0.18m × 0.20m、壁面から +0.045m 浮き出る柱・横胴差し梁 Y=2.52m・斜め筋交い）
    const timberParts = [];
    // 背面縦ポスト4本
    const backPostXs = [-3.84, -2.56, 2.50, 3.24];
    for (const px of backPostXs) {
      const post = createBeveledBoxGeometry(THREE, 0.18, 2.52, 0.10, 0.012, 2, 0.5);
      post.translate(px, 2.42, BACK_FACE_Z + 0.005);
      timberParts.push(post);
    }
    // 背面横胴差し梁（Y = 2.52m）
    const leftGirt = createBeveledBoxGeometry(THREE, 2.16, 0.16, 0.10, 0.012, 2, 0.5);
    leftGirt.translate(-2.85, 2.52, BACK_FACE_Z + 0.005);
    timberParts.push(leftGirt);

    const rightGirt = createBeveledBoxGeometry(THREE, 0.94, 0.16, 0.10, 0.012, 2, 0.5);
    rightGirt.translate(2.87, 2.52, BACK_FACE_Z + 0.005);
    timberParts.push(rightGirt);

    // 背面斜め筋交い（ブレース3本）
    const brace1 = createBeveledBoxGeometry(THREE, 0.13, 1.56, 0.09, 0.010, 2, 0.55);
    brace1.rotateZ(-0.68);
    brace1.translate(-3.20, 3.08, BACK_FACE_Z + 0.004);
    timberParts.push(brace1);

    const brace2 = createBeveledBoxGeometry(THREE, 0.13, 1.32, 0.09, 0.010, 2, 0.55);
    brace2.rotateZ(0.54);
    brace2.translate(-2.16, 3.08, BACK_FACE_Z + 0.004);
    timberParts.push(brace2);

    const brace3 = createBeveledBoxGeometry(THREE, 0.12, 1.28, 0.09, 0.010, 2, 0.55);
    brace3.rotateZ(0.48);
    brace3.translate(2.87, 3.08, BACK_FACE_Z + 0.004);
    timberParts.push(brace3);

    // 左右袖壁の縦ポスト各2本＋横胴差し梁（Y=2.52m）＋斜め筋交い各1本
    for (const [wx, dirX] of [
      [LEFT_WALL_X, 1],
      [RIGHT_WALL_X, -1]
    ]) {
      for (const pz of [-1.45, 0.85]) {
        const wPost = createBeveledBoxGeometry(THREE, 0.10, 2.52, 0.18, 0.012, 2, 0.5);
        wPost.translate(wx + dirX * 0.005, 2.42, pz);
        timberParts.push(wPost);
      }
      if (wx === RIGHT_WALL_X) {
        const wGirt = createBeveledBoxGeometry(THREE, 0.10, 0.16, WING_LEN_Z, 0.012, 2, 0.5);
        wGirt.translate(wx + dirX * 0.005, 2.52, WING_MID_Z);
        timberParts.push(wGirt);
      } else {
        // 左袖壁は高窓開口を避けて前後2分割の胴差し梁
        const wgBack = createBeveledBoxGeometry(THREE, 0.10, 0.16, 1.26, 0.012, 2, 0.5);
        wgBack.translate(wx + dirX * 0.005, 2.52, -1.72);
        const wgFront = createBeveledBoxGeometry(THREE, 0.10, 0.16, 2.98, 0.012, 2, 0.5);
        wgFront.translate(wx + dirX * 0.005, 2.52, 1.36);
        timberParts.push(wgBack, wgFront);
      }
      const wBrace = createBeveledBoxGeometry(THREE, 0.09, 1.48, 0.13, 0.010, 2, 0.55);
      wBrace.rotateX(0.62);
      wBrace.translate(wx + dirX * 0.004, 3.08, 0.25);
      timberParts.push(wBrace);
    }

    const halfTimberMesh = new THREE.Mesh(mergeGeometries(THREE, timberParts), matHalfTimberOak);
    halfTimberMesh.castShadow = true;
    halfTimberMesh.receiveShadow = true;
    workshopGroup.add(halfTimberMesh);
  }

  // --- 石造セグメンタルアーチ窓＋鋳鉄マリオン格子（6区画）＋煤と結露の曇り窓ガラス ---
  {
    const sillWidth = WIN_SPAN + 0.24;
    const stoneWindowSill = new THREE.Mesh(
      createBeveledBoxGeometry(THREE, sillWidth, 0.13, 0.54, 0.016, 2, 0.6),
      MATERIALS.MAT_STONE_TRIM
    );
    stoneWindowSill.position.set(WIN_CENTER_X, 1.07, -2.26);
    stoneWindowSill.castShadow = true;
    stoneWindowSill.receiveShadow = true;
    workshopGroup.add(stoneWindowSill);

    // 左右窓枠石柱（ジャンブ）
    for (const jx of [WIN_LEFT_X - 0.05, WIN_RIGHT_X + 0.05]) {
      const jambStone = new THREE.Mesh(
        createBeveledBoxGeometry(THREE, 0.14, 2.38, 0.48, 0.012, 2, 0.65),
        MATERIALS.MAT_STONE_TRIM
      );
      jambStone.position.set(jx, 2.32, -2.31);
      jambStone.castShadow = true;
      jambStone.receiveShadow = true;
      workshopGroup.add(jambStone);
    }

    // 11個の楔石＋中央要石からなる石積みセグメンタルアーチ
    const archChord = WIN_SPAN + 0.14;
    const archRise = 0.34;
    const archR = (archChord * archChord) / (8.0 * archRise) + archRise * 0.5;
    const archCenterY = 3.52 - archR;
    const halfSpanAngle = Math.asin((archChord * 0.5) / archR);

    const voussoirCount = 11;
    const archGeoms = [];
    const dummy = new THREE.Object3D();

    for (let i = 0; i < voussoirCount; i++) {
      const isKeystone = i === 5;
      const frac = (i + 0.5) / voussoirCount - 0.5;
      const theta = frac * halfSpanAngle * 2.0;

      const wBot = (archChord / voussoirCount) * (isKeystone ? 1.06 : 0.94);
      const wTop = wBot * (isKeystone ? 1.24 : 1.14);
      const hStone = isKeystone ? 0.32 : 0.24;
      const depthStone = isKeystone ? 0.55 : 0.49;

      const vs = new THREE.Shape();
      vs.moveTo(-wBot * 0.5, -hStone * 0.5);
      vs.lineTo(wBot * 0.5, -hStone * 0.5);
      vs.lineTo(wTop * 0.5, hStone * 0.5);
      vs.lineTo(-wTop * 0.5, hStone * 0.5);
      vs.closePath();

      const vg = new THREE.ExtrudeGeometry(vs, {
        depth: depthStone - 0.016,
        bevelEnabled: true,
        bevelThickness: 0.008,
        bevelSize: 0.008,
        bevelSegments: 2
      });
      vg.translate(0, 0, -(depthStone - 0.016) * 0.5);

      const rMid = archR + (isKeystone ? 0.015 : 0.0);
      dummy.position.set(
        WIN_CENTER_X + Math.sin(theta) * rMid,
        archCenterY + Math.cos(theta) * rMid,
        -2.31
      );
      dummy.rotation.set(0, 0, -theta);
      dummy.updateMatrix();
      vg.applyMatrix4(dummy.matrix);
      archGeoms.push(vg);
    }

    const archMesh = new THREE.Mesh(mergeGeometries(THREE, archGeoms), MATERIALS.MAT_STONE_TRIM);
    archMesh.castShadow = true;
    archMesh.receiveShadow = true;
    workshopGroup.add(archMesh);

    // 鋳鉄窓格子マリオン（縦2本・横1本＝6区画）
    const colW = WIN_SPAN / 3;
    const m1X = WIN_LEFT_X + colW;
    const m2X = WIN_LEFT_X + colW * 2;
    const mMidY = 2.30;
    const mullionParts = [];
    for (const mx of [m1X, m2X]) {
      const vBar = createBeveledBoxGeometry(THREE, 0.032, 2.36, 0.038, 0.004, 1, 2.0);
      vBar.translate(mx, 2.30, -2.28);
      mullionParts.push(vBar);
    }
    const hBar = createBeveledBoxGeometry(THREE, WIN_SPAN + 0.04, 0.034, 0.042, 0.004, 1, 2.0);
    hBar.translate(WIN_CENTER_X, mMidY, -2.28);
    mullionParts.push(hBar);

    const mullionMesh = new THREE.Mesh(
      mergeGeometries(THREE, mullionParts),
      MATERIALS.MAT_CAST_IRON_ROUGH
    );
    mullionMesh.castShadow = true;
    workshopGroup.add(mullionMesh);

    // 6区画それぞれに煤と結露のにじみを持つ曇り窓ガラス板をはめ込み（castShadow=false で窓斜光シャドウを通す）
    const paneCentersX = [WIN_LEFT_X + colW * 0.5, WIN_CENTER_X, WIN_RIGHT_X - colW * 0.5];
    const paneRows = [
      { cy: (1.135 + mMidY) * 0.5, h: mMidY - 1.135 },
      { cy: (mMidY + 3.44) * 0.5, h: 3.44 - mMidY }
    ];
    for (const px of paneCentersX) {
      for (const pr of paneRows) {
        const glassPane = new THREE.Mesh(
          new THREE.PlaneGeometry(colW - 0.02, pr.h - 0.02),
          MATERIALS.MAT_WINDOW_GLASS
        );
        glassPane.position.set(px, pr.cy, -2.285);
        glassPane.renderOrder = 3;
        workshopGroup.add(glassPane);
      }
    }
  }

  // --- 建築入隅AOストリップ7本（壁×床3本 ＋ 壁×壁垂直4本） ---
  {
    const backSpanX = RIGHT_WALL_X - LEFT_WALL_X; // 7.30m
    const backMidX = (LEFT_WALL_X + RIGHT_WALL_X) * 0.5; // -0.30m
    // ①背面壁×床
    addCornerAOStrip(
      workshopGroup,
      backSpanX,
      0.34,
      [backMidX, 0.002, BACK_FACE_Z],
      [-Math.PI * 0.5, 0, 0]
    );
    // ②左袖壁×床
    addCornerAOStrip(
      workshopGroup,
      WING_LEN_Z,
      0.34,
      [LEFT_WALL_X, 0.002, WING_MID_Z],
      [-Math.PI * 0.5, 0, -Math.PI * 0.5]
    );
    // ③右袖壁×床
    addCornerAOStrip(
      workshopGroup,
      WING_LEN_Z,
      0.34,
      [RIGHT_WALL_X, 0.002, WING_MID_Z],
      [-Math.PI * 0.5, 0, Math.PI * 0.5]
    );
    // ④背面壁×左袖壁の垂直入隅
    addCornerAOStrip(
      workshopGroup,
      4.38,
      0.28,
      [LEFT_WALL_X + 0.003, 2.19, BACK_FACE_Z + 0.003],
      [0, Math.PI * 0.5, -Math.PI * 0.5]
    );
    // ⑤背面壁×右袖壁の垂直入隅
    addCornerAOStrip(
      workshopGroup,
      4.38,
      0.28,
      [RIGHT_WALL_X - 0.003, 2.19, BACK_FACE_Z + 0.003],
      [0, -Math.PI * 0.5, Math.PI * 0.5]
    );
    // ⑥チムニーブレスト左側面×背面壁
    addCornerAOStrip(
      workshopGroup,
      4.08,
      0.22,
      [-1.77, 2.34, BACK_FACE_Z + 0.004],
      [0, 0, Math.PI * 0.5]
    );
    // ⑦チムニーブレスト右側面×背面壁
    addCornerAOStrip(
      workshopGroup,
      4.08,
      0.22,
      [-0.13, 2.34, BACK_FACE_Z + 0.004],
      [0, 0, -Math.PI * 0.5]
    );
  }

  // --- 小屋組の太い煤けオーク梁と垂木（3面囲み壁に架け渡す） ---
  {
    const wallPlateBeam = new THREE.Mesh(
      createBeveledBoxGeometry(THREE, 7.6, 0.30, 0.44, 0.020, 2, 0.45),
      matHalfTimberOak
    );
    wallPlateBeam.position.set(-0.30, 3.70, -2.24);
    wallPlateBeam.castShadow = true;
    workshopGroup.add(wallPlateBeam);

    for (const bx of [-2.85, 0.05, 2.55]) {
      const tieBeam = new THREE.Mesh(
        createBeveledBoxGeometry(THREE, 0.24, 0.28, 5.10, 0.018, 2, 0.5, bx * 0.3, 0.1),
        matHalfTimberOak
      );
      tieBeam.position.set(bx, 3.68, 0.20);
      tieBeam.castShadow = true;
      workshopGroup.add(tieBeam);

      const brace = new THREE.Mesh(
        createBeveledBoxGeometry(THREE, 0.16, 0.72, 0.16, 0.012, 2, 0.6),
        matHalfTimberOak
      );
      brace.position.set(bx, 3.30, -1.85);
      brace.rotation.x = 0.68;
      brace.castShadow = true;
      workshopGroup.add(brace);
    }

    for (const pz of [-1.25, 0.45, 2.15]) {
      const purlin = new THREE.Mesh(
        createBeveledBoxGeometry(THREE, 7.5, 0.16, 0.18, 0.012, 2, 0.45, pz, 0.2),
        matHalfTimberOak
      );
      purlin.position.set(-0.30, 3.98, pz);
      purlin.castShadow = true;
      workshopGroup.add(purlin);
    }
  }

  // --- 重厚な無塗装古材オーク作業台：4枚板（roughness [0.96, 1.00, 0.95, 1.00] で濡れ光り完全排除） ---
  {
    const plankDepths = [0.38, 0.43, 0.40, 0.39];
    const plankGap = 0.008;
    const plankYOffsets = [-0.0018, 0.0020, -0.0012, 0.0022];
    const plankTintHexes = [0xd4b9a4, 0xb2947c, 0xc6a990, 0x9f826b];
    const plankRoughnesses = [0.96, 1.00, 0.95, 1.00];
    const plankUvOffsets = [
      [0.08, 0.05],
      [0.43, 0.37],
      [0.76, 0.64],
      [0.24, 0.82]
    ];

    const totalBenchDepth =
      plankDepths.reduce((acc, v) => acc + v, 0) + plankGap * (plankDepths.length - 1);
    let cursorZ = -totalBenchDepth * 0.5;

    function evalPlankStainColor(wx, wyLocal, wz) {
      const dForge = Math.hypot(wx - (-0.95), (wz - (-0.20)) * 1.15);
      const forgeT = clamp(1.0 - dForge / 0.68, 0.0, 1.0);
      const forgeChar = 1.0 - forgeT * forgeT * 0.66;

      const dAnvil = Math.hypot(wx - 0.08, wz - 0.08);
      const anvilT = clamp(1.0 - dAnvil / 0.52, 0.0, 1.0);
      const anvilWear = 1.0 - anvilT * anvilT * 0.40;

      const dLathe = Math.hypot((wx - 1.60) * 0.85, wz - 0.08);
      const latheT = clamp(1.0 - dLathe / 0.62, 0.0, 1.0);
      const oilStain = 1.0 - latheT * latheT * 0.46;

      const endVignette = 1.0 - Math.pow(clamp((Math.abs(wx) - 2.3) / 0.9, 0.0, 1.0), 2) * 0.18;
      const underShade = wyLocal < 0 ? 0.62 : 1.0;

      const c = forgeChar * anvilWear * oilStain * endVignette * underShade;
      return [
        c * (1.0 - forgeT * 0.05),
        c * (1.0 - forgeT * 0.03),
        c * (1.0 + oilStain * 0.02)
      ];
    }

    for (let pIdx = 0; pIdx < 4; pIdx++) {
      const pDepth = plankDepths[pIdx];
      const pz = cursorZ + pDepth * 0.5;
      cursorZ += pDepth + plankGap;

      const pMat = MATERIALS.MAT_OAK_WORKBENCH.clone();
      pMat.name = 'MAT_OAK_WORKBENCH_PLANK';
      pMat.color.setHex(plankTintHexes[pIdx]);
      pMat.roughness = plankRoughnesses[pIdx];
      pMat.metalness = 0.0;
      pMat.vertexColors = true;

      const [uOff, vOff] = plankUvOffsets[pIdx];
      const plankGeom = createSubdividedBoxGeometry(
        THREE,
        6.14,
        0.115,
        pDepth,
        36,
        2,
        6,
        0.55,
        (lx, ly, lz) => evalPlankStainColor(lx - 0.08, ly, pz + lz),
        uOff,
        vOff
      );

      const plankMesh = new THREE.Mesh(plankGeom, pMat);
      plankMesh.position.set(-0.08, BENCH_Y - 0.0575 + plankYOffsets[pIdx], pz);
      plankMesh.castShadow = true;
      plankMesh.receiveShadow = true;
      workshopGroup.add(plankMesh);
    }

    // 丸太切り株 (X=+0.08) と一切干渉しない柱割 (cx = -2.78, -0.52, +2.62)
    const legCoords = [
      [-2.78, -0.64],
      [-2.78, 0.64],
      [-0.52, -0.64],
      [-0.52, 0.64],
      [2.62, -0.64],
      [2.62, 0.64]
    ];
    const legGeom = createBeveledBoxGeometry(THREE, 0.19, 0.81, 0.19, 0.015, 2, 0.6);
    for (const [lx, lz] of legCoords) {
      const leg = new THREE.Mesh(legGeom, MATERIALS.MAT_OAK_WORKBENCH);
      leg.position.set(lx, 0.405, lz);
      leg.castShadow = true;
      leg.receiveShadow = true;
      workshopGroup.add(leg);
      addContactAO(workshopGroup, lx, 0, lz, 0.54, 0.54, 0.84);
    }

    for (const sz of [-0.64, 0.64]) {
      const stretcher = new THREE.Mesh(
        createBeveledBoxGeometry(THREE, 5.84, 0.09, 0.11, 0.010, 2, 0.55, sz, 0.15),
        MATERIALS.MAT_OAK_WORKBENCH
      );
      stretcher.position.set(-0.08, 0.22, sz);
      stretcher.castShadow = true;
      stretcher.receiveShadow = true;
      workshopGroup.add(stretcher);
    }

    for (const cx of [-2.78, -0.52, 2.62]) {
      const crossBrace = new THREE.Mesh(
        createBeveledBoxGeometry(THREE, 0.11, 0.095, 1.34, 0.010, 2, 0.55, cx * 0.2, 0.3),
        MATERIALS.MAT_OAK_WORKBENCH
      );
      crossBrace.position.set(cx, 0.22, 0.0);
      crossBrace.castShadow = true;
      crossBrace.receiveShadow = true;
      workshopGroup.add(crossBrace);

      const upperBearer = new THREE.Mesh(
        createBeveledBoxGeometry(THREE, 0.15, 0.10, 1.54, 0.010, 2, 0.55),
        MATERIALS.MAT_OAK_WORKBENCH
      );
      upperBearer.position.set(cx, BENCH_Y - 0.155, 0.0);
      upperBearer.castShadow = true;
      workshopGroup.add(upperBearer);
    }

    const bracketPlacements = [
      { x: -3.02, z: 0.818, flipZ: 1 },
      { x: -2.78, z: 0.818, flipZ: 1 },
      { x: -0.52, z: 0.818, flipZ: 1 },
      { x: 2.62, z: 0.818, flipZ: 1 },
      { x: -3.02, z: -0.818, flipZ: -1 },
      { x: -2.78, z: -0.818, flipZ: -1 },
      { x: -0.52, z: -0.818, flipZ: -1 },
      { x: 2.62, z: -0.818, flipZ: -1 }
    ];

    const bracketGeoms = [];
    const boltMatrices = [];
    const boltDummy = new THREE.Object3D();

    for (const bp of bracketPlacements) {
      const vertStrap = createBeveledBoxGeometry(THREE, 0.11, 0.21, 0.014, 0.003, 1, 2.0);
      vertStrap.translate(bp.x, BENCH_Y - 0.108, bp.z);
      bracketGeoms.push(vertStrap);

      const topLip = createBeveledBoxGeometry(THREE, 0.11, 0.012, 0.065, 0.003, 1, 2.0);
      topLip.translate(bp.x, BENCH_Y + 0.002, bp.z - bp.flipZ * 0.028);
      bracketGeoms.push(topLip);

      const localBoltOffsets = [
        [-0.032, -0.042],
        [0.032, -0.042],
        [-0.032, -0.155],
        [0.032, -0.155]
      ];
      for (const [ox, oy] of localBoltOffsets) {
        boltDummy.position.set(bp.x + ox, BENCH_Y + oy, bp.z + bp.flipZ * 0.008);
        boltDummy.rotation.set(bp.flipZ > 0 ? Math.PI * 0.5 : -Math.PI * 0.5, (ox + oy) * 5.0, 0);
        boltDummy.scale.setScalar(1.0);
        boltDummy.updateMatrix();
        boltMatrices.push(boltDummy.matrix.clone());
      }
    }

    const bracketsMesh = new THREE.Mesh(
      mergeGeometries(THREE, bracketGeoms),
      MATERIALS.MAT_FORGED_IRON
    );
    bracketsMesh.castShadow = true;
    workshopGroup.add(bracketsMesh);

    const hexBoltHeadGeom = createChamferedHexHeadGeometry(THREE, 0.014, 0.012, 1.0);
    const matInstancedBolts = cloneInstancedMaterial(MATERIALS.MAT_FORGED_IRON, 'BENCH_BOLTS');
    const benchBoltsInstanced = new THREE.InstancedMesh(
      hexBoltHeadGeom,
      matInstancedBolts,
      32
    );
    benchBoltsInstanced.castShadow = true;
    const bCol = new THREE.Color();
    for (let i = 0; i < 32; i++) {
      benchBoltsInstanced.setMatrixAt(i, boltMatrices[i]);
      const shade = 0.72 + detRand(i, 151) * 0.36;
      bCol.setRGB(shade, shade * 0.98, shade * 1.02);
      benchBoltsInstanced.setColorAt(i, bCol);
    }
    benchBoltsInstanced.instanceMatrix.needsUpdate = true;
    benchBoltsInstanced.instanceColor.needsUpdate = true;
    workshopGroup.add(benchBoltsInstanced);
  }

  // 作業台上の煤けオリーブ帆布（旋盤下〜右奥、丸太切り株 X=+0.08 に重ならない X = +1.56）
  const benchCloth = new THREE.Mesh(
    createBeveledBoxGeometry(THREE, 2.02, 0.012, 0.92, 0.005, 2, 0.9),
    MATERIALS.MAT_WOVEN_CLOTH
  );
  benchCloth.position.set(1.56, BENCH_Y + 0.005, 0.04);
  benchCloth.receiveShadow = true;
  workshopGroup.add(benchCloth);

  // =========================================================================
  // 3.5 前景マスター見本スタンド＆中間工程見本（開始1フレーム目で「ボルトを作る工房」と即座に読める構成）
  // =========================================================================
  {
    // 1) 前景マスター六角ボルト＆半螺合ナット＋真鍮ノギス検査スタンド (X = -1.42, Y = BENCH_Y, Z = +0.58)
    const standX = -1.42;
    const standZ = 0.58;
    addLeatherSeatPad(workshopGroup, standX, BENCH_Y, standZ, 0.396, 0.236);
    addContactAO(workshopGroup, standX, BENCH_Y, standZ, 0.50, 0.34, 0.80);

    const masterStandGroup = new THREE.Group();
    masterStandGroup.position.set(standX, BENCH_Y + 0.005, standZ);
    workshopGroup.add(masterStandGroup);

    // 面取り焼締オーク台盤 (0.38m × 0.026m × 0.22m)
    const standPlinth = new THREE.Mesh(
      createBeveledBoxGeometry(THREE, 0.38, 0.026, 0.22, 0.005, 2, 1.2),
      MATERIALS.MAT_OAK_HANDLE_DARK
    );
    standPlinth.position.set(0, 0.013, 0);
    standPlinth.castShadow = true;
    standPlinth.receiveShadow = true;
    masterStandGroup.add(standPlinth);

    // 四隅の真鍮飾り鋲4個 ＋ 上面左右2基のV字クレードル受け台（高さ0.048m）
    const standBrassParts = [];
    const studBase = new THREE.SphereGeometry(0.007, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
    for (const [sx, sz] of [
      [-0.168, -0.088],
      [0.168, -0.088],
      [-0.168, 0.088],
      [0.168, 0.088]
    ]) {
      const st = studBase.clone();
      st.translate(sx, 0.025, sz);
      standBrassParts.push(st);
    }
    studBase.dispose();

    const cradleConfigs = [
      { lx: -0.095, lz: 0.025, h: 0.044 },
      { lx: 0.065, lz: -0.032, h: 0.066 }
    ];
    for (const cc of cradleConfigs) {
      const cs = new THREE.Shape();
      cs.moveTo(-0.034, 0);
      cs.lineTo(0.034, 0);
      cs.lineTo(0.028, cc.h);
      cs.lineTo(0.016, cc.h);
      cs.lineTo(0.0, cc.h - 0.020);
      cs.lineTo(-0.016, cc.h);
      cs.lineTo(-0.028, cc.h);
      cs.closePath();
      const cg = new THREE.ExtrudeGeometry(cs, {
        depth: 0.016,
        bevelEnabled: true,
        bevelThickness: 0.002,
        bevelSize: 0.002,
        bevelSegments: 1
      });
      cg.translate(0, 0, -0.008);
      cg.rotateY(Math.PI * 0.5 - 0.38);
      cg.translate(cc.lx, 0.025, cc.lz);
      standBrassParts.push(cg);
    }
    const standBrassMesh = new THREE.Mesh(
      mergeGeometries(THREE, standBrassParts),
      MATERIALS.MAT_MACHINED_BRASS
    );
    standBrassMesh.castShadow = true;
    masterStandGroup.add(standBrassMesh);

    // マスター完成見本六角ボルト＋実際にねじ山中腹に螺合した六角ナット＋予備ナット
    const matMasterBolt = attachBlackScaleRoughnessSplit(
      MATERIALS.MAT_COMPLETED_BOLT_TEMPLATE.clone(),
      'master-sample'
    );
    matMasterBolt.name = 'MAT_MASTER_BOLT_SAMPLE';
    matMasterBolt.roughness = 0.14;
    matMasterBolt.metalness = 0.96;
    matMasterBolt.envMapIntensity = 1.52;
    matMasterBolt.vertexColors = true;

    const masterBoltPivot = new THREE.Group();
    // 水平から +14度 頭を起こし、Y軸周りに -0.38 rad 振って面取り六角頭と螺旋ねじ山の両方を開始カメラ正面へ向ける
    masterBoltPivot.position.set(-0.18, 0.098, 0.058);
    masterBoltPivot.rotation.order = 'YXZ';
    masterBoltPivot.rotation.y = -0.38;
    masterBoltPivot.rotation.z = -(Math.PI * 0.5 - (14.0 * Math.PI) / 180.0);
    masterStandGroup.add(masterBoltPivot);

    const masterShaftMesh = new THREE.Mesh(
      createHelicalThreadGeometry(THREE, {
        shaftRadius: 0.094,
        shaftLength: 0.46,
        pitch: 0.040,
        grooveDepth: 0.024,
        carvedRatio: 1.0,
        radialSegs: 56
      }),
      matMasterBolt
    );
    masterShaftMesh.castShadow = true;
    masterShaftMesh.receiveShadow = true;
    masterBoltPivot.add(masterShaftMesh);

    const masterHeadMesh = new THREE.Mesh(
      createChamferedHexHeadGeometry(THREE, 0.156, 0.080, 1.0),
      matMasterBolt
    );
    masterHeadMesh.position.y = 0.46;
    masterHeadMesh.castShadow = true;
    masterHeadMesh.receiveShadow = true;
    masterBoltPivot.add(masterHeadMesh);

    const hexNutGeom = createThreadedHexNutGeometry(THREE, 0.146, 0.066, 0.074, 5);
    const engagedNutMesh = new THREE.Mesh(hexNutGeom, matMasterBolt);
    // 先端から 0.21m の中腹に実際に螺合して嵌まっている状態
    engagedNutMesh.position.y = 0.21 - 0.033;
    engagedNutMesh.rotation.y = 0.34;
    engagedNutMesh.castShadow = true;
    engagedNutMesh.receiveShadow = true;
    masterBoltPivot.add(engagedNutMesh);

    // 予備の同型六角ナット1個（台座右手前に寝かせて配置）
    const spareNutMesh = new THREE.Mesh(hexNutGeom, matMasterBolt);
    spareNutMesh.position.set(0.135, 0.026, 0.068);
    spareNutMesh.rotation.y = 0.52;
    spareNutMesh.castShadow = true;
    spareNutMesh.receiveShadow = true;
    masterStandGroup.add(spareNutMesh);

    // 真鍮製バーニアノギス（全長0.31m、台座手前に斜め rotY = 0.24 rad で添える）
    const caliperMesh = new THREE.Mesh(
      createVernierCaliperGeometry(THREE),
      MATERIALS.MAT_MACHINED_BRASS
    );
    caliperMesh.position.set(standX + 0.04, BENCH_Y + 0.002, standZ + 0.155);
    caliperMesh.rotation.y = 0.24;
    caliperMesh.castShadow = true;
    caliperMesh.receiveShadow = true;
    workshopGroup.add(caliperMesh);
    addContactAO(workshopGroup, standX + 0.04, BENCH_Y, standZ + 0.155, 0.34, 0.12, 0.62);

    // 2) 鍛造スウェージ型ブロック＆2段階中間素体見本（アンビル左手前 X = -0.34, Y = BENCH_Y, Z = +0.48）
    const swageX = -0.41;
    const swageZ = 0.47;
    addLeatherSeatPad(workshopGroup, swageX, BENCH_Y, swageZ, 0.206, 0.146, 0.10);
    addContactAO(workshopGroup, swageX, BENCH_Y, swageZ, 0.28, 0.22, 0.80);

    const swageBlockMesh = new THREE.Mesh(
      createSwageBlockGeometry(THREE),
      MATERIALS.MAT_CAST_IRON_ROUGH
    );
    swageBlockMesh.position.set(swageX, BENCH_Y + 0.005, swageZ);
    swageBlockMesh.rotation.y = 0.10;
    swageBlockMesh.castShadow = true;
    swageBlockMesh.receiveShadow = true;
    workshopGroup.add(swageBlockMesh);

    // ①切断直後の黒皮丸棒ビレット（半径0.056m, 長さ0.24m, 切断面のみ白銀）
    const cutBilletSample = new THREE.Mesh(
      createCutBilletSampleGeometry(THREE, 0.056, 0.24),
      MATERIALS.MAT_RAW_STEEL_BAR
    );
    cutBilletSample.position.set(-0.27, BENCH_Y + 0.056, 0.56);
    cutBilletSample.rotation.y = -0.26;
    cutBilletSample.castShadow = true;
    cutBilletSample.receiveShadow = true;
    workshopGroup.add(cutBilletSample);
    addContactAO(workshopGroup, -0.16, BENCH_Y, 0.53, 0.28, 0.14, 0.72);

    // ②六角頭だけ据え込み鍛造された未ねじ切り黒皮ボルト素体（軸R=0.060, 軸長=0.20, 頭R=0.098, carvedRatio=0.0）
    const matForgedBlankSample = attachBlackScaleRoughnessSplit(
      MATERIALS.MAT_COMPLETED_BOLT_TEMPLATE.clone(),
      'forged-blank-sample'
    );
    matForgedBlankSample.name = 'MAT_FORGED_BLANK_SAMPLE';
    matForgedBlankSample.roughness = 0.26;
    matForgedBlankSample.vertexColors = true;

    const blankSampleGroup = new THREE.Group();
    blankSampleGroup.position.set(-0.22, BENCH_Y + 0.064, 0.40);
    blankSampleGroup.rotation.order = 'YXZ';
    blankSampleGroup.rotation.y = -0.44;
    blankSampleGroup.rotation.z = -(Math.PI * 0.5 - 0.18);

    const blankShaft = new THREE.Mesh(
      createHelicalThreadGeometry(THREE, {
        shaftRadius: 0.060,
        shaftLength: 0.20,
        pitch: 0.030,
        grooveDepth: 0.0,
        carvedRatio: 0.0,
        radialSegs: 36
      }),
      matForgedBlankSample
    );
    blankShaft.castShadow = true;
    blankSampleGroup.add(blankShaft);

    const blankHead = new THREE.Mesh(
      createChamferedHexHeadGeometry(THREE, 0.098, 0.054, 0.92),
      matForgedBlankSample
    );
    blankHead.position.y = 0.20;
    blankHead.castShadow = true;
    blankSampleGroup.add(blankHead);
    workshopGroup.add(blankSampleGroup);
    addContactAO(workshopGroup, -0.14, BENCH_Y, 0.37, 0.26, 0.16, 0.72);
  }

  // =========================================================================
  // 3.6 空間レイヤリング設備＆工程動線と連動した4ゾーン工房道具配置（高所 toolBoardGroup 完全廃止）
  // =========================================================================

  // --- 前景左端: 鋳鉄製鍛冶レッグバイス (X = -2.98, Z = +0.84) ---
  {
    const viseGroup = new THREE.Group();
    const vx = -2.98;
    const vz = 0.84;

    const mountPlate = createBeveledBoxGeometry(THREE, 0.16, 0.10, 0.14, 0.008, 2, 1.8);
    mountPlate.translate(vx, BENCH_Y - 0.05, vz - 0.04);

    const postPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.052, 0.0),
      new THREE.Vector2(0.045, 0.024),
      new THREE.Vector2(0.018, 0.036),
      new THREE.Vector2(0.024, BENCH_Y + 0.16),
      new THREE.Vector2(0.0, BENCH_Y + 0.16)
    ];
    const legPost = new THREE.LatheGeometry(postPts, 16);
    legPost.translate(vx, 0.0, vz + 0.02);

    const fixedJaw = createBeveledBoxGeometry(THREE, 0.125, 0.24, 0.048, 0.008, 2, 1.8);
    fixedJaw.translate(vx, BENCH_Y + 0.08, vz + 0.02);

    const movableJaw = createBeveledBoxGeometry(THREE, 0.125, 0.36, 0.046, 0.008, 2, 1.8);
    movableJaw.rotateX(0.14);
    movableJaw.translate(vx, BENCH_Y + 0.01, vz + 0.115);

    const screwBox = createBeveledBoxGeometry(THREE, 0.058, 0.058, 0.22, 0.012, 2, 1.8);
    screwBox.translate(vx, BENCH_Y - 0.02, vz + 0.08);

    const viseCastMesh = new THREE.Mesh(
      mergeGeometries(THREE, [mountPlate, legPost, fixedJaw, movableJaw, screwBox]),
      MATERIALS.MAT_CAST_IRON_ROUGH
    );
    viseCastMesh.castShadow = true;
    viseCastMesh.receiveShadow = true;
    viseGroup.add(viseCastMesh);

    const tHub = new THREE.CylinderGeometry(0.022, 0.022, 0.05, 16);
    tHub.rotateX(Math.PI * 0.5);
    tHub.translate(vx, BENCH_Y - 0.02, vz + 0.20);
    const tBar = new THREE.CylinderGeometry(0.009, 0.009, 0.26, 12);
    tBar.rotateZ(0.42);
    tBar.translate(vx, BENCH_Y - 0.02, vz + 0.215);
    const ballA = new THREE.SphereGeometry(0.014, 10, 8);
    ballA.translate(vx - Math.sin(0.42) * 0.13, BENCH_Y - 0.02 + Math.cos(0.42) * 0.13, vz + 0.215);
    const ballB = new THREE.SphereGeometry(0.014, 10, 8);
    ballB.translate(vx + Math.sin(0.42) * 0.13, BENCH_Y - 0.02 - Math.cos(0.42) * 0.13, vz + 0.215);

    const viseHandleMesh = new THREE.Mesh(
      mergeGeometries(THREE, [tHub, tBar, ballA, ballB]),
      MATERIALS.MAT_POLISHED_STEEL_WAYS
    );
    viseHandleMesh.castShadow = true;
    viseGroup.add(viseHandleMesh);

    addContactAO(workshopGroup, vx, 0, vz + 0.02, 0.34, 0.34, 0.85);
    workshopGroup.add(viseGroup);
  }

  // --- 中景左: 床置きAフレーム丸棒ストックラック＋両端3段面取り・長さばらつき予備丸棒14本 (X = -3.38, Z = -0.26) ---
  {
    const rackCenterX = -3.38;
    const rackCenterZ = -0.26;
    const rackFrameGeoms = [];
    const rackIronGeoms = [];

    for (const fx of [rackCenterX - 0.42, rackCenterX + 0.42]) {
      for (const side of [-1, 1]) {
        const leg = createBeveledBoxGeometry(THREE, 0.072, 1.18, 0.082, 0.008, 2, 0.6);
        leg.rotateX(-side * 0.20);
        leg.translate(fx, 0.57, rackCenterZ + side * 0.125);
        rackFrameGeoms.push(leg);
      }
      const topCap = createBeveledBoxGeometry(THREE, 0.088, 0.078, 0.17, 0.008, 2, 0.6);
      topCap.translate(fx, 1.13, rackCenterZ);
      rackFrameGeoms.push(topCap);

      const cradleBar = createBeveledBoxGeometry(THREE, 0.064, 0.046, 0.62, 0.006, 2, 1.5);
      cradleBar.translate(fx, 0.855, rackCenterZ);
      rackIronGeoms.push(cradleBar);

      for (const stopZ of [-0.29, 0.29]) {
        const lip = createBeveledBoxGeometry(THREE, 0.064, 0.092, 0.030, 0.005, 2, 1.5);
        lip.translate(fx, 0.91, rackCenterZ + stopZ);
        rackIronGeoms.push(lip);
      }

      addContactAO(workshopGroup, fx, 0, rackCenterZ, 0.36, 0.70, 0.84);
    }

    const tieRail = createBeveledBoxGeometry(THREE, 0.98, 0.068, 0.078, 0.008, 2, 0.55);
    tieRail.translate(rackCenterX, 0.26, rackCenterZ);
    rackFrameGeoms.push(tieRail);

    const rackOakMesh = new THREE.Mesh(
      mergeGeometries(THREE, rackFrameGeoms),
      MATERIALS.MAT_OAK_WORKBENCH
    );
    rackOakMesh.castShadow = true;
    rackOakMesh.receiveShadow = true;
    workshopGroup.add(rackOakMesh);

    const rackIronMesh = new THREE.Mesh(
      mergeGeometries(THREE, rackIronGeoms),
      MATERIALS.MAT_CAST_IRON_ROUGH
    );
    rackIronMesh.castShadow = true;
    rackIronMesh.receiveShadow = true;
    workshopGroup.add(rackIronMesh);

    // 素のCylinderGeometryを廃止：両端3段面取り24分割丸棒＋長さスケール 0.93〜1.06 ばらつき
    const spareRadius = 0.046;
    const spareBarGeom = createChamferedSpareBarGeometry(THREE, 1.12, spareRadius);
    const matSpareBars = cloneInstancedMaterial(MATERIALS.MAT_FORGED_IRON, 'SPARE_BARS');
    matSpareBars.color.setHex(0xffffff);
    const spareBarsInstanced = new THREE.InstancedMesh(spareBarGeom, matSpareBars, 14);
    spareBarsInstanced.castShadow = true;
    spareBarsInstanced.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const sCol = new THREE.Color();
    const barTones = [0x586372, 0x6c7684, 0x645248, 0x4c5664, 0x76808e];

    let idx = 0;
    const rows = [5, 5, 4];
    const cradleTopY = 0.878;
    for (let r = 0; r < rows.length; r++) {
      const rowY = cradleTopY + spareRadius + r * (spareRadius * 1.74);
      const countInRow = rows[r];
      const rowStartZ = rackCenterZ - ((countInRow - 1) * (spareRadius * 2.04)) * 0.5;
      for (let c = 0; c < countInRow; c++) {
        const lenScale = 0.93 + detRand(idx, 167) * 0.13; // 0.93..1.06 の個体長さ差
        const xJitter = (detRand(idx, 173) - 0.5) * 0.11;
        const yawJitter = (detRand(idx, 181) - 0.5) * 0.026;
        dummy.position.set(
          rackCenterX + 0.06 + xJitter,
          rowY,
          rowStartZ + c * (spareRadius * 2.04)
        );
        dummy.rotation.set(detRand(idx, 191) * Math.PI, yawJitter, 0);
        dummy.scale.set(lenScale, 1.0, 1.0);
        dummy.updateMatrix();
        spareBarsInstanced.setMatrixAt(idx, dummy.matrix);

        sCol.setHex(barTones[idx % barTones.length]);
        sCol.multiplyScalar(0.86 + detRand(idx, 199) * 0.24);
        spareBarsInstanced.setColorAt(idx, sCol);
        idx++;
      }
    }
    spareBarsInstanced.instanceMatrix.needsUpdate = true;
    spareBarsInstanced.instanceColor.needsUpdate = true;
    workshopGroup.add(spareBarsInstanced);
  }

  // --- 中景2: 木と革の二段ふいご（ベローズ）＋鉄製送風管 ---
  const bellowsUpperLeafGroup = new THREE.Group();
  let bellowsLeatherMesh = null;
  {
    const bellowsRoot = new THREE.Group();
    bellowsRoot.position.set(-1.62, 1.02, -1.04);
    bellowsRoot.rotation.y = -0.36;
    workshopGroup.add(bellowsRoot);

    for (const sz of [-0.20, 0.20]) {
      const standPost = new THREE.Mesh(
        createBeveledBoxGeometry(THREE, 0.075, 1.04, 0.075, 0.008, 2, 0.6),
        MATERIALS.MAT_OAK_WORKBENCH
      );
      standPost.position.set(-0.08, -0.50, sz);
      standPost.castShadow = true;
      bellowsRoot.add(standPost);
    }
    addContactAO(workshopGroup, -1.68, 0, -1.04, 0.62, 0.68, 0.82);

    function createBellowsPaddleGeom(thickness = 0.030) {
      const s = new THREE.Shape();
      s.moveTo(0.32, -0.045);
      s.lineTo(0.32, 0.045);
      s.quadraticCurveTo(0.05, 0.25, -0.22, 0.23);
      s.absarc(-0.22, 0.0, 0.23, Math.PI * 0.5, Math.PI * 1.5, false);
      s.quadraticCurveTo(0.05, -0.25, 0.32, -0.045);
      s.closePath();

      const g = new THREE.ExtrudeGeometry(s, {
        depth: thickness,
        bevelEnabled: true,
        bevelThickness: 0.006,
        bevelSize: 0.006,
        bevelSegments: 2
      });
      g.rotateX(Math.PI * 0.5);
      g.computeVertexNormals();
      return g;
    }

    const paddleGeom = createBellowsPaddleGeom(0.030);
    const midBoard = new THREE.Mesh(paddleGeom, MATERIALS.MAT_OAK_WORKBENCH);
    midBoard.position.y = 0.04;
    midBoard.castShadow = true;
    bellowsRoot.add(midBoard);

    const lowerBoard = new THREE.Mesh(paddleGeom, MATERIALS.MAT_OAK_WORKBENCH);
    lowerBoard.position.y = -0.09;
    lowerBoard.rotation.z = 0.08;
    lowerBoard.castShadow = true;
    bellowsRoot.add(lowerBoard);

    const pleatPts = [];
    for (let p = 0; p <= 10; p++) {
      const t = p / 10;
      const r = (p % 2 === 0 ? 0.215 : 0.175) * (0.92 + Math.sin(t * Math.PI) * 0.08);
      pleatPts.push(new THREE.Vector2(r, t * 0.25));
    }
    const leatherGeom = new THREE.LatheGeometry(pleatPts, 24);
    leatherGeom.scale(1.22, 1.0, 0.92);
    bellowsLeatherMesh = new THREE.Mesh(leatherGeom, MATERIALS.MAT_LEATHER_BELLOWS);
    bellowsLeatherMesh.position.set(-0.12, -0.07, 0);
    bellowsLeatherMesh.castShadow = true;
    bellowsRoot.add(bellowsLeatherMesh);

    bellowsUpperLeafGroup.position.set(0.30, 0.08, 0);
    bellowsRoot.add(bellowsUpperLeafGroup);

    const upperBoard = new THREE.Mesh(paddleGeom, MATERIALS.MAT_OAK_WORKBENCH);
    upperBoard.position.set(-0.30, 0.11, 0);
    upperBoard.castShadow = true;
    bellowsUpperLeafGroup.add(upperBoard);

    const nozzlePts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.044, 0.0),
      new THREE.Vector2(0.036, 0.08),
      new THREE.Vector2(0.022, 0.22),
      new THREE.Vector2(0.0, 0.22)
    ];
    const nozzle = new THREE.Mesh(
      new THREE.LatheGeometry(nozzlePts, 16),
      MATERIALS.MAT_CAST_IRON_ROUGH
    );
    nozzle.rotation.z = -Math.PI * 0.5;
    nozzle.position.set(0.30, 0.04, 0);
    nozzle.castShadow = true;
    bellowsRoot.add(nozzle);

    const tuyereCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.24, 1.06, -0.90),
      new THREE.Vector3(-1.18, 1.05, -0.58),
      new THREE.Vector3(-1.25, 1.12, -0.30),
      new THREE.Vector3(-1.12, 1.14, -0.22)
    ]);
    const tuyerePipe = new THREE.Mesh(
      new THREE.TubeGeometry(tuyereCurve, 20, 0.024, 12, false),
      MATERIALS.MAT_FORGED_IRON
    );
    tuyerePipe.castShadow = true;
    workshopGroup.add(tuyerePipe);
  }

  // --- ゾーン1（切断・計測ステーション背後：X = -2.62 .. -1.85, Y = 1.34 .. 1.76, Z = -2.10） ---
  {
    const zone1Group = new THREE.Group();
    zone1Group.position.set(-2.22, 1.56, -2.11);
    workshopGroup.add(zone1Group);

    // オーク横桟2本＋鍛鉄角テーパーペグ8本
    const railParts = [];
    for (const ry of [0.16, -0.14]) {
      const rail = createBeveledBoxGeometry(THREE, 0.86, 0.058, 0.032, 0.006, 2, 0.7);
      rail.translate(0, ry, 0);
      railParts.push(rail);
    }
    zone1Group.add(new THREE.Mesh(mergeGeometries(THREE, railParts), MATERIALS.MAT_OAK_WORKBENCH));

    const pegParts = [];
    const pegXs = [-0.36, -0.25, -0.14, -0.04, 0.06, 0.14, 0.25, 0.34];
    for (let i = 0; i < pegXs.length; i++) {
      const py = i < 2 ? -0.14 : 0.16;
      const peg = createBeveledBoxGeometry(THREE, 0.011, 0.013, 0.056, 0.002, 1, 3.0);
      peg.rotateX(-0.14);
      peg.translate(pegXs[i], py + 0.006, 0.026);
      pegParts.push(peg);
    }
    const pegsMesh = new THREE.Mesh(mergeGeometries(THREE, pegParts), MATERIALS.MAT_FORGED_IRON);
    pegsMesh.castShadow = true;
    zone1Group.add(pegsMesh);

    // ①鋸歯付き予備弓ノコ刃2本（長さ0.42m、僅かに異なる傾きで下段桟に吊り下げ）
    const spareBladeBase = createToothedSawBladeGeometry(THREE);
    spareBladeBase.rotateY(Math.PI * 0.5); // Z長手 → X長手へ回転して壁面に沿わせる
    const sb1 = spareBladeBase.clone();
    sb1.rotateZ(0.038);
    sb1.translate(-0.15, -0.165, 0.032);
    const sb2 = spareBladeBase.clone();
    sb2.rotateZ(-0.045);
    sb2.translate(-0.13, -0.215, 0.038);
    spareBladeBase.dispose();

    // ②鋼製直角曲尺・③真鍮ヒンジ大型ディバイダ・④ケガキ針＆木柄ヤスリ2本
    const rackTools = createMeasuringRackToolsParts(THREE);
    const z1SteelMesh = new THREE.Mesh(
      mergeGeometries(THREE, [sb1, sb2, rackTools.steelGeom]),
      MATERIALS.MAT_POLISHED_STEEL_WAYS
    );
    z1SteelMesh.castShadow = true;
    zone1Group.add(z1SteelMesh);

    const z1BrassMesh = new THREE.Mesh(rackTools.brassGeom, MATERIALS.MAT_MACHINED_BRASS);
    z1BrassMesh.castShadow = true;
    zone1Group.add(z1BrassMesh);

    const z1WoodMesh = new THREE.Mesh(rackTools.woodGeom, MATERIALS.MAT_OAK_HANDLE_DARK);
    z1WoodMesh.castShadow = true;
    zone1Group.add(z1WoodMesh);
  }

  // --- ゾーン2A（チムニー左脇の鍛鉄トング掛け：X = -1.74, Y = 1.48, Z = -1.96）：形状の異なるヤットコ3丁＋火かき棒 ---
  {
    const tongRackGroup = new THREE.Group();
    tongRackGroup.position.set(-1.66, 1.54, -1.95);
    workshopGroup.add(tongRackGroup);

    const barBracket = createBeveledBoxGeometry(THREE, 0.44, 0.028, 0.045, 0.004, 1, 2.0);
    barBracket.translate(0.0, 0.0, 0.015);

    // 非対称な間隔・角度で吊るされたカシメ鋲ボス付き鍛冶ヤットコ3種＋L字火かき棒
    const tongBolt = createBlacksmithTongsGeometry(THREE, 'bolt', 0.52);
    tongBolt.rotateZ(0.04);
    tongBolt.translate(-0.17, 0.0, 0.032);

    const tongBox = createBlacksmithTongsGeometry(THREE, 'box', 0.46);
    tongBox.rotateZ(-0.035);
    tongBox.translate(-0.04, 0.0, 0.034);

    const tongFlat = createBlacksmithTongsGeometry(THREE, 'flat', 0.41);
    tongFlat.rotateZ(0.055);
    tongFlat.translate(0.07, 0.0, 0.032);

    const firePoker = createFirePokerGeometry(THREE, 0.58);
    firePoker.rotateZ(-0.03);
    firePoker.translate(0.18, 0.01, 0.032);

    const hearthToolsMesh = new THREE.Mesh(
      mergeGeometries(THREE, [barBracket, tongBolt, tongBox, tongFlat, firePoker]),
      MATERIALS.MAT_FORGED_IRON
    );
    hearthToolsMesh.castShadow = true;
    tongRackGroup.add(hearthToolsMesh);
  }

  // --- ゾーン3（石造アーチ窓の窓台：Y = 1.135, Z = -2.08）：真鍮長口オイラー＋2層透過切削油瓶2本＋扇形ピッチゲージ＋ウエス ---
  {
    const sillY = 1.135;
    const sillZ = -2.08;

    // ①真鍮製長口オイラー
    const oilerMesh = new THREE.Mesh(
      createBrassThumbOilerParts(THREE),
      MATERIALS.MAT_MACHINED_BRASS
    );
    oilerMesh.position.set(0.24, sillY, sillZ + 0.02);
    oilerMesh.rotation.y = -0.35;
    oilerMesh.castShadow = true;
    workshopGroup.add(oilerMesh);
    addContactAO(workshopGroup, 0.24, sillY, sillZ + 0.02, 0.14, 0.14, 0.65);

    // ②半透明琥珀色の切削油ガラス角瓶・丸瓶2本（外側薄緑透明ガラス＋内部琥珀色オイル液柱＋コルク栓）
    const matBottleGlass = new THREE.MeshStandardMaterial({
      name: 'MAT_OIL_BOTTLE_GLASS',
      color: 0xd8efe4,
      roughness: 0.08,
      metalness: 0.04,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      envMap,
      envMapIntensity: 1.25
    });
    const matAmberOil = new THREE.MeshStandardMaterial({
      name: 'MAT_AMBER_CUTTING_OIL',
      color: 0xc87416,
      roughness: 0.14,
      metalness: 0.02,
      transparent: true,
      opacity: 0.78,
      envMap,
      envMapIntensity: 0.95
    });
    const matCork = MATERIALS.MAT_OAK_HANDLE_DARK.clone();
    matCork.name = 'MAT_BOTTLE_CORK';
    matCork.color.setHex(0xb89268);
    matCork.roughness = 0.96;

    const bottleConfigs = [
      { x: 0.56, z: sillZ - 0.01, isSq: true, h: 0.19, ry: 0.28 },
      { x: 0.69, z: sillZ + 0.03, isSq: false, h: 0.14, ry: -0.42 }
    ];
    for (const bc of bottleConfigs) {
      const parts = createOilGlassBottleParts(THREE, bc.isSq, bc.h);
      const bGrp = new THREE.Group();
      bGrp.position.set(bc.x, sillY, bc.z);
      bGrp.rotation.y = bc.ry;

      const oilInner = new THREE.Mesh(parts.oilGeom, matAmberOil);
      oilInner.renderOrder = 3;
      bGrp.add(oilInner);

      const glassOuter = new THREE.Mesh(parts.glassGeom, matBottleGlass);
      glassOuter.castShadow = true; // 窓斜光で瓶のシルエット影を室内へ落とす
      glassOuter.renderOrder = 4;
      bGrp.add(glassOuter);

      const corkTop = new THREE.Mesh(parts.corkGeom, matCork);
      corkTop.castShadow = true;
      bGrp.add(corkTop);

      workshopGroup.add(bGrp);
      addContactAO(workshopGroup, bc.x, sillY, bc.z, 0.11, 0.11, 0.66);
    }

    // ③扇形に開いたねじピッチゲージ束
    const pitchGauge = createScrewPitchGaugeParts(THREE);
    const pgGroup = new THREE.Group();
    pgGroup.position.set(1.08, sillY, sillZ + 0.03);
    pgGroup.rotation.y = -0.52;
    const pgCase = new THREE.Mesh(pitchGauge.brassCaseGeom, MATERIALS.MAT_MACHINED_BRASS);
    pgCase.castShadow = true;
    const pgLeaves = new THREE.Mesh(pitchGauge.steelLeavesGeom, MATERIALS.MAT_POLISHED_STEEL_WAYS);
    pgLeaves.castShadow = true;
    pgGroup.add(pgCase, pgLeaves);
    workshopGroup.add(pgGroup);

    // ④丸めた油染みウエス布
    const ragGeom = createIrregularMoundGeometry(THREE, 0.085, 0.034, 0.068, 18, 10, 0.34);
    const ragMesh = new THREE.Mesh(ragGeom, MATERIALS.MAT_WOVEN_CLOTH);
    ragMesh.position.set(1.34, sillY, sillZ + 0.02);
    ragMesh.rotation.y = 0.65;
    ragMesh.castShadow = true;
    ragMesh.receiveShadow = true;
    workshopGroup.add(ragMesh);
  }

  // --- ゾーン4（右袖壁2段棚：X = +3.03..+3.35, Y = 1.38 / 1.86, Z = -1.65 .. -0.35）：パーツ箱2箱＋ダイスハンドル＋予備チャック＋革エプロン ---
  {
    const shelfX = RIGHT_WALL_X - 0.16; // 3.19
    const shelfZ = -1.00;
    const shelfWoodParts = [];
    const shelfIronParts = [];

    for (const sy of [1.38, 1.86]) {
      const board = createBeveledBoxGeometry(THREE, 0.32, 0.036, 1.34, 0.006, 2, 0.6);
      board.translate(shelfX, sy, shelfZ);
      shelfWoodParts.push(board);

      for (const bz of [shelfZ - 0.48, shelfZ + 0.48]) {
        const armH = createBeveledBoxGeometry(THREE, 0.28, 0.020, 0.026, 0.003, 1, 2.0);
        armH.translate(shelfX + 0.01, sy - 0.028, bz);
        const armV = createBeveledBoxGeometry(THREE, 0.020, 0.20, 0.026, 0.003, 1, 2.0);
        armV.translate(RIGHT_WALL_X - 0.012, sy - 0.118, bz);
        const strut = createBeveledBoxGeometry(THREE, 0.24, 0.016, 0.018, 0.002, 1, 2.0);
        strut.rotateZ(0.62);
        strut.translate(shelfX + 0.04, sy - 0.095, bz);
        shelfIronParts.push(armH, armV, strut);
      }
    }

    // ①仕切り付き木製パーツ箱2箱（上段 Y=1.86 上、箱縁から完成ストック風六角頭が覗く静的ディテール）
    const boxBoltsGeoms = [];
    for (let b = 0; b < 2; b++) {
      const bx = shelfX - 0.01;
      const by = 1.878;
      const bz = shelfZ - 0.32 + b * 0.44;
      const bw = 0.22;
      const bh = 0.095;
      const bd = 0.32;
      const wt = 0.016;

      const frontW = createBeveledBoxGeometry(THREE, wt, bh, bd, 0.003, 1, 0.9);
      frontW.translate(bx - bw * 0.5 + wt * 0.5, by + bh * 0.5, bz);
      const backW = createBeveledBoxGeometry(THREE, wt, bh, bd, 0.003, 1, 0.9);
      backW.translate(bx + bw * 0.5 - wt * 0.5, by + bh * 0.5, bz);
      const sideL = createBeveledBoxGeometry(THREE, bw, bh, wt, 0.003, 1, 0.9);
      sideL.translate(bx, by + bh * 0.5, bz - bd * 0.5 + wt * 0.5);
      const sideR = createBeveledBoxGeometry(THREE, bw, bh, wt, 0.003, 1, 0.9);
      sideR.translate(bx, by + bh * 0.5, bz + bd * 0.5 - wt * 0.5);
      const divider = createBeveledBoxGeometry(THREE, bw - wt, bh * 0.85, 0.012, 0.002, 1, 0.9);
      divider.translate(bx, by + bh * 0.42, bz);
      shelfWoodParts.push(frontW, backW, sideL, sideR, divider);

      for (let k = 0; k < 4; k++) {
        const hx = createChamferedHexHeadGeometry(THREE, 0.024, 0.020, 1.0);
        hx.rotateZ(0.35 + k * 0.18);
        hx.rotateX((k - 1.5) * 0.22);
        hx.translate(bx - 0.03 + (k % 2) * 0.045, by + bh - 0.004, bz - 0.09 + k * 0.06);
        boxBoltsGeoms.push(hx);
      }
    }

    // 棚下の木釘ペグ
    const apronPeg = new THREE.CylinderGeometry(0.012, 0.015, 0.08, 12);
    apronPeg.rotateZ(Math.PI * 0.5);
    apronPeg.translate(RIGHT_WALL_X - 0.035, 1.24, -0.52);
    shelfWoodParts.push(apronPeg);

    const rightShelvesWood = new THREE.Mesh(
      mergeGeometries(THREE, shelfWoodParts),
      MATERIALS.MAT_OAK_WORKBENCH
    );
    rightShelvesWood.castShadow = true;
    rightShelvesWood.receiveShadow = true;
    workshopGroup.add(rightShelvesWood);

    // ②T字タップハンドル＆丸ダイスホルダー（下段 Y=1.38 上）
    const dieStock = createTapDieStockGeometry(THREE);
    dieStock.rotateY(1.22);
    dieStock.translate(shelfX - 0.02, 1.398, -1.28);
    shelfIronParts.push(dieStock);
    shelfIronParts.push(...boxBoltsGeoms);

    const rightShelvesIron = new THREE.Mesh(
      mergeGeometries(THREE, shelfIronParts),
      MATERIALS.MAT_FORGED_IRON
    );
    rightShelvesIron.castShadow = true;
    workshopGroup.add(rightShelvesIron);

    // ③予備の小型三つ爪チャック1基（下段 Y=1.38 上）
    const spareChuckPts = [
      new THREE.Vector2(0.022, 0.0),
      new THREE.Vector2(0.072, 0.0),
      new THREE.Vector2(0.072, 0.044),
      new THREE.Vector2(0.024, 0.044)
    ];
    const spareChuckParts = [new THREE.LatheGeometry(spareChuckPts, 24)];
    for (let j = 0; j < 3; j++) {
      const ang = (j / 3) * Math.PI * 2.0;
      const sj = createBeveledBoxGeometry(THREE, 0.038, 0.018, 0.016, 0.002, 1, 2.5);
      sj.translate(0.042, 0.052, 0);
      sj.rotateY(ang);
      spareChuckParts.push(sj);
    }
    const spareChuckMesh = new THREE.Mesh(
      mergeGeometries(THREE, spareChuckParts),
      MATERIALS.MAT_POLISHED_STEEL_WAYS
    );
    spareChuckMesh.position.set(shelfX - 0.02, 1.398, -0.76);
    spareChuckMesh.castShadow = true;
    workshopGroup.add(spareChuckMesh);

    // ④棚下の木釘に掛けられた革の鍛冶エプロン
    const leatherApronMesh = new THREE.Mesh(
      createDrapedLeatherApronGeometry(THREE),
      MATERIALS.MAT_LEATHER_BELLOWS
    );
    leatherApronMesh.position.set(RIGHT_WALL_X - 0.02, 1.12, -0.52);
    leatherApronMesh.castShadow = true;
    leatherApronMesh.receiveShadow = true;
    workshopGroup.add(leatherApronMesh);
  }

  // --- 中景4: 焼き入れ冷却水桶（2層水深表現：opacity=0.74 の水面越しに暗い濡れ木内底 Y=0.10m と沈殿黒鉄スケール片7個が透ける） ---
  const barrelGroup = new THREE.Group();
  barrelGroup.position.set(-2.35, 0.0, -1.38);
  const barrelWood = new THREE.Mesh(
    createWoodenBarrelGeometry(THREE),
    MATERIALS.MAT_OAK_WORKBENCH
  );
  barrelWood.castShadow = true;
  barrelWood.receiveShadow = true;
  barrelGroup.add(barrelWood);

  for (const [hy, hr] of [
    [0.12, 0.318],
    [0.36, 0.348],
    [0.58, 0.334]
  ]) {
    const hoop = new THREE.Mesh(
      new THREE.TorusGeometry(hr, 0.013, 12, 36),
      MATERIALS.MAT_FORGED_IRON
    );
    hoop.rotation.x = Math.PI * 0.5;
    hoop.position.y = hy;
    barrelGroup.add(hoop);
  }

  // 水面下の暗い濡れ木底板（Y = 0.103m）＋沈殿した黒鉄鍛造スケール片7個
  {
    const matSubmergedWood = MATERIALS.MAT_OAK_WORKBENCH.clone();
    matSubmergedWood.name = 'MAT_BARREL_SUBMERGED_BOTTOM';
    matSubmergedWood.color.setHex(0x22201c);
    matSubmergedWood.roughness = 0.95;
    const innerBottom = new THREE.Mesh(new THREE.CircleGeometry(0.264, 28), matSubmergedWood);
    innerBottom.rotation.x = -Math.PI * 0.5;
    innerBottom.position.y = 0.103;
    barrelGroup.add(innerBottom);

    const sedGeoms = [];
    for (let s = 0; s < 7; s++) {
      const ang = s * 0.92 + 0.3;
      const rad = 0.04 + (s % 4) * 0.048;
      const flake = createIrregularLumpGeometry(THREE, 0.024 + (s % 3) * 0.008, s % 3);
      flake.scale(1.2, 0.28, 0.95);
      flake.rotateY(ang * 1.7);
      flake.translate(Math.cos(ang) * rad, 0.112, Math.sin(ang) * rad);
      sedGeoms.push(flake);
    }
    const sedimentMesh = new THREE.Mesh(
      mergeGeometries(THREE, sedGeoms),
      MATERIALS.MAT_FORGE_SCALE_FLAKES
    );
    barrelGroup.add(sedimentMesh);
  }

  const quenchWaterMesh = new THREE.Mesh(
    new THREE.CircleGeometry(0.295, 36),
    MATERIALS.MAT_QUENCH_WATER
  );
  quenchWaterMesh.rotation.x = -Math.PI * 0.5;
  quenchWaterMesh.position.y = 0.59;
  quenchWaterMesh.renderOrder = 3;
  barrelGroup.add(quenchWaterMesh);

  // 水桶に立てかけた肉厚鍛造トング
  {
    const leanTongsMesh = new THREE.Mesh(
      createBlacksmithTongsGeometry(THREE, 'flat', 0.68),
      MATERIALS.MAT_FORGED_IRON
    );
    leanTongsMesh.position.set(0.32, 0.64, 0.12);
    leanTongsMesh.rotation.z = 0.24;
    leanTongsMesh.rotation.x = -0.08;
    leanTongsMesh.castShadow = true;
    barrelGroup.add(leanTongsMesh);
  }

  const waterStainMat = new THREE.MeshStandardMaterial({
    name: 'MAT_WATER_STAIN_DECAL',
    color: 0x090e14,
    alphaMap: texWaterStain,
    map: texWaterStain,
    transparent: true,
    opacity: 0.80,
    roughness: 0.16,
    metalness: 0.04,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    envMap,
    envMapIntensity: 0.85
  });
  const waterStainDecal = new THREE.Mesh(sharedAOPlane, waterStainMat);
  waterStainDecal.position.set(-2.32, 0.0025, -1.34);
  waterStainDecal.scale.set(1.44, 1, 1.44);
  waterStainDecal.renderOrder = 1;
  workshopGroup.add(waterStainDecal);

  addContactAO(workshopGroup, -2.35, 0, -1.38, 0.96, 0.96, 0.88);
  workshopGroup.add(barrelGroup);

  // --- 床の鍛造スラグ塊72個：Dodecahedron1種複製を完全廃止し、3種類の異なる非対称ジオメトリ（24個×3種）に分割 ---
  {
    const clusters = [
      { cx: 0.08, cz: 0.82, rx: 0.65, rz: 0.42 },
      { cx: -0.95, cz: 0.86, rx: 0.72, rz: 0.48 },
      { cx: -2.28, cz: -1.12, rx: 0.68, rz: 0.56 },
      { cx: 1.65, cz: 0.80, rx: 0.75, rz: 0.40 }
    ];
    const slagColors = [0x262930, 0x1c1a19, 0x4e4842, 0x38322e];
    const dummy = new THREE.Object3D();
    const pCol = new THREE.Color();

    for (let vIdx = 0; vIdx < 3; vIdx++) {
      const lumpGeom = createIrregularLumpGeometry(THREE, 0.036, vIdx);
      const matSlag = cloneInstancedMaterial(MATERIALS.MAT_CAST_IRON_ROUGH, `FLOOR_SLAG_${vIdx}`);
      matSlag.color.setHex(0xffffff);
      const slagInstanced = new THREE.InstancedMesh(lumpGeom, matSlag, 24);
      slagInstanced.receiveShadow = true;

      for (let k = 0; k < 24; k++) {
        const i = vIdx * 24 + k;
        const cl = clusters[i % clusters.length];
        const rNorm = Math.pow(detRand(i, 211), 0.78);
        const theta = detRand(i, 223) * Math.PI * 2.0;
        const px = cl.cx + Math.cos(theta) * rNorm * cl.rx;
        const pz = cl.cz + Math.sin(theta) * rNorm * cl.rz;
        const sc = 0.40 + detRand(i, 229) * 0.75;

        dummy.position.set(px, 0.012 * sc, pz);
        dummy.scale.set(sc * (0.88 + detRand(i, 233) * 0.45), sc * 0.62, sc);
        dummy.rotation.set(detRand(i, 239) * 0.5, detRand(i, 241) * 6.28, detRand(i, 251) * 0.5);
        dummy.updateMatrix();
        slagInstanced.setMatrixAt(k, dummy.matrix);

        pCol.setHex(slagColors[i % slagColors.length]);
        pCol.multiplyScalar(0.80 + detRand(i, 257) * 0.42);
        slagInstanced.setColorAt(k, pCol);
      }
      slagInstanced.instanceMatrix.needsUpdate = true;
      slagInstanced.instanceColor.needsUpdate = true;
      workshopGroup.add(slagInstanced);
    }
  }

  // =========================================================================
  // 4. 各工程の3D作業ステーション構築（全ワールド判定座標を1ミリも変えずに維持）
  // =========================================================================

  // --- ステーション1: 丸棒送り台＆28山鋸歯ブレード・挽物柄弓ノコ切断機 ---
  const cutterStation = new THREE.Group();
  workshopGroup.add(cutterStation);

  const RAW_BAR_RADIUS = 0.086;
  const RAW_BAR_ORIGIN_X = -2.82;
  const RAW_BAR_LEN = 1.35;
  const RAW_BAR_Y = BENCH_Y + 0.215;
  const RAW_BAR_Z = 0.10;

  const vBlockGeom = createCastVBlockGeometry(THREE);
  for (const vx of [-2.70, -1.54]) {
    addLeatherSeatPad(cutterStation, vx, BENCH_Y, RAW_BAR_Z, 0.196, 0.276);
    const vBlock = new THREE.Mesh(vBlockGeom, MATERIALS.MAT_CAST_IRON_ROUGH);
    vBlock.position.set(vx, BENCH_Y + 0.004, RAW_BAR_Z);
    vBlock.castShadow = true;
    vBlock.receiveShadow = true;
    cutterStation.add(vBlock);
    addContactAO(cutterStation, vx, BENCH_Y, RAW_BAR_Z, 0.34, 0.40, 0.80);
  }

  const guideRail = new THREE.Mesh(
    new THREE.CylinderGeometry(0.024, 0.024, 1.38, 24),
    MATERIALS.MAT_POLISHED_STEEL_WAYS
  );
  guideRail.rotation.z = Math.PI * 0.5;
  guideRail.position.set(-2.12, BENCH_Y + 0.50, RAW_BAR_Z - 0.20);
  guideRail.castShadow = true;
  cutterStation.add(guideRail);

  for (const px of [-2.78, -1.46]) {
    addLeatherSeatPad(cutterStation, px, BENCH_Y, RAW_BAR_Z - 0.20, 0.112, 0.132);
    const post = new THREE.Mesh(
      createBeveledBoxGeometry(THREE, 0.095, 0.54, 0.115, 0.012, 2, 1.6),
      MATERIALS.MAT_CAST_IRON_ROUGH
    );
    post.position.set(px, BENCH_Y + 0.272, RAW_BAR_Z - 0.20);
    post.castShadow = true;
    cutterStation.add(post);
    addContactAO(cutterStation, px, BENCH_Y, RAW_BAR_Z - 0.20, 0.24, 0.26, 0.76);
  }

  const rawBarMesh = new THREE.Mesh(
    createNotchedRawBarGeometry(THREE, RAW_BAR_LEN, RAW_BAR_RADIUS, 0.54, 0.0),
    MATERIALS.MAT_RAW_STEEL_BAR
  );
  rawBarMesh.position.set(RAW_BAR_ORIGIN_X, RAW_BAR_Y, RAW_BAR_Z);
  rawBarMesh.castShadow = true;
  rawBarMesh.receiveShadow = true;
  cutterStation.add(rawBarMesh);

  const sawCarriageGroup = new THREE.Group();
  sawCarriageGroup.position.set(-2.08, RAW_BAR_Y + 0.13, RAW_BAR_Z);
  cutterStation.add(sawCarriageGroup);

  const sawFrameParts = [];
  const topSpine = createBeveledBoxGeometry(THREE, 0.044, 0.040, 0.48, 0.008, 2, 2.0);
  topSpine.translate(0, 0.175, -0.02);
  const rearArm = createBeveledBoxGeometry(THREE, 0.042, 0.19, 0.042, 0.007, 2, 2.0);
  rearArm.translate(0, 0.095, -0.23);
  const frontArm = createBeveledBoxGeometry(THREE, 0.042, 0.19, 0.042, 0.007, 2, 2.0);
  frontArm.translate(0, 0.095, 0.19);
  const guideSleeve = new THREE.CylinderGeometry(0.036, 0.036, 0.10, 20);
  guideSleeve.rotateZ(Math.PI * 0.5);
  guideSleeve.translate(0, 0.165, -0.30);
  sawFrameParts.push(topSpine, rearArm, frontArm, guideSleeve);

  const sawHandleParts = createTurnedSawHandleParts(THREE);
  sawFrameParts.push(sawHandleParts.brassGeom);

  const sawBowArch = new THREE.Mesh(
    mergeGeometries(THREE, sawFrameParts),
    MATERIALS.MAT_MACHINED_BRASS
  );
  sawBowArch.castShadow = true;
  sawCarriageGroup.add(sawBowArch);

  const sawBladeMesh = new THREE.Mesh(
    createToothedSawBladeGeometry(THREE),
    MATERIALS.MAT_POLISHED_STEEL_WAYS
  );
  sawBladeMesh.position.set(0, 0.014, -0.02);
  sawBladeMesh.castShadow = true;
  sawCarriageGroup.add(sawBladeMesh);

  const sawHandleGrip = new THREE.Mesh(
    sawHandleParts.woodGripGeom,
    MATERIALS.MAT_OAK_HANDLE_DARK
  );
  sawHandleGrip.castShadow = true;
  sawCarriageGroup.add(sawHandleGrip);

  // --- ステーション2A: 耐火レンガ鍛冶炉＋中空板金リベットフード＋3種非対称コークス塊56個 (FORGE_POS = (-0.95, 1.14, -0.20)) ---
  const FORGE_POS = new THREE.Vector3(-0.95, BENCH_Y + 0.22, -0.20);
  const forgeGroup = new THREE.Group();
  forgeGroup.position.set(FORGE_POS.x, BENCH_Y, FORGE_POS.z);
  workshopGroup.add(forgeGroup);

  const hearthBase = new THREE.Mesh(
    createBeveledBoxGeometry(THREE, 0.92, 0.24, 0.78, 0.024, 3, 0.65),
    MATERIALS.MAT_KILN_BRICK
  );
  hearthBase.position.set(0, 0.12, 0);
  hearthBase.castShadow = true;
  hearthBase.receiveShadow = true;
  forgeGroup.add(hearthBase);
  addContactAO(workshopGroup, FORGE_POS.x, BENCH_Y, FORGE_POS.z, 1.12, 0.98, 0.88);

  for (const sx of [-0.38, 0.38]) {
    const cheek = new THREE.Mesh(
      createBeveledBoxGeometry(THREE, 0.15, 0.38, 0.64, 0.018, 2, 0.65, sx, 0.2),
      MATERIALS.MAT_KILN_BRICK
    );
    cheek.position.set(sx, 0.41, -0.04);
    cheek.castShadow = true;
    cheek.receiveShadow = true;
    forgeGroup.add(cheek);
  }
  const forgeBackWall = new THREE.Mesh(
    createBeveledBoxGeometry(THREE, 0.90, 0.40, 0.16, 0.018, 2, 0.65, 0.4, 0.3),
    MATERIALS.MAT_KILN_BRICK
  );
  forgeBackWall.position.set(0, 0.42, -0.30);
  forgeBackWall.castShadow = true;
  forgeGroup.add(forgeBackWall);

  forgeGroup.add(createForgeHoodAssembly(THREE, MATERIALS));

  const emberBedMesh = new THREE.Mesh(
    createIrregularMoundGeometry(THREE, 0.30, 0.105, 0.26, 36, 20, 0.24),
    MATERIALS.MAT_GLOWING_EMBER
  );
  emberBedMesh.position.set(0, 0.235, 0.02);
  forgeGroup.add(emberBedMesh);

  // 赤熱コークス塊56個：19 + 19 + 18 の3種非対称塊 InstancedMesh に分割
  const emberLumpMaterials = [];
  {
    const counts = [19, 19, 18];
    const dummy = new THREE.Object3D();
    const eCol = new THREE.Color();
    let globalIdx = 0;

    for (let vIdx = 0; vIdx < 3; vIdx++) {
      const cnt = counts[vIdx];
      const cokeGeom = createIrregularLumpGeometry(THREE, 0.042, vIdx);
      const matCoke = cloneInstancedMaterial(MATERIALS.MAT_GLOWING_EMBER, `COKE_${vIdx}`);
      emberLumpMaterials.push(matCoke);
      const inst = new THREE.InstancedMesh(cokeGeom, matCoke, cnt);

      for (let k = 0; k < cnt; k++) {
        const i = globalIdx++;
        const a = detRand(i, 263) * Math.PI * 2.0;
        const r = Math.pow(detRand(i, 269), 0.65) * 0.28;
        dummy.position.set(
          Math.cos(a) * r * 1.08,
          0.245 + (1.0 - r / 0.30) * 0.072 + detRand(i, 271) * 0.024,
          0.02 + Math.sin(a) * r * 0.88
        );
        const sc = 0.62 + detRand(i, 277) * 0.68;
        dummy.scale.set(sc * 1.12, sc * 0.82, sc * 0.96);
        dummy.rotation.set(detRand(i, 281) * 6.2, detRand(i, 283) * 6.2, detRand(i, 293) * 6.2);
        dummy.updateMatrix();
        inst.setMatrixAt(k, dummy.matrix);

        const coreFactor = clamp(1.15 - r / 0.28, 0.45, 1.15);
        eCol.setRGB(coreFactor, coreFactor * 0.96, coreFactor * 0.92);
        inst.setColorAt(k, eCol);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.instanceColor.needsUpdate = true;
      forgeGroup.add(inst);
    }
  }

  // --- ステーション2B: 床貫通タガ締めオーク丸太切り株＋一体シルエットロンドンアンビル (ANVIL_POS=(0.08,0.92,0.08), ANVIL_FACE_Y=1.335厳守) ---
  const ANVIL_POS = new THREE.Vector3(0.08, BENCH_Y, 0.08);
  const ANVIL_FACE_Y = BENCH_Y + 0.415; // 1.335m 完全維持

  {
    const { stumpWoodGeom, ironBindingsGeom } = createBoundOakAnvilStumpGeometry(THREE, BENCH_Y);
    const matStumpWood = MATERIALS.MAT_OAK_WORKBENCH.clone();
    matStumpWood.name = 'MAT_OAK_ANVIL_STUMP_VC';
    matStumpWood.color.setHex(0xb89a80);
    matStumpWood.roughness = 0.98;
    matStumpWood.metalness = 0.0;
    matStumpWood.vertexColors = true;

    const stumpGroup = new THREE.Group();
    stumpGroup.position.set(ANVIL_POS.x, 0.0, ANVIL_POS.z);
    workshopGroup.add(stumpGroup);

    const stumpWoodMesh = new THREE.Mesh(stumpWoodGeom, matStumpWood);
    stumpWoodMesh.castShadow = true;
    stumpWoodMesh.receiveShadow = true;
    stumpGroup.add(stumpWoodMesh);

    const stumpIronMesh = new THREE.Mesh(ironBindingsGeom, MATERIALS.MAT_FORGED_IRON);
    stumpIronMesh.castShadow = true;
    stumpIronMesh.receiveShadow = true;
    stumpGroup.add(stumpIronMesh);

    // 床面(Y=0)と天板貫通部(Y=BENCH_Y)の両方に重厚な接触影AOを付与
    addContactAO(workshopGroup, ANVIL_POS.x, 0.0, ANVIL_POS.z, 0.86, 0.86, 0.90);
    addContactAO(workshopGroup, ANVIL_POS.x, BENCH_Y, ANVIL_POS.z, 0.74, 0.74, 0.84);

    // ゾーン2B: 切り株右側面（ワールド X = +0.34, Y = 1.06 付近）に打ち込んだ鍛鉄ループホルダ＋八角胴ホットチゼル＆片手ボールピーンハンマー
    const holderLoop = createBeveledBoxGeometry(THREE, 0.085, 0.024, 0.16, 0.004, 1, 2.5);
    holderLoop.translate(0.26, 0.96, 0.04);
    const sideTools = createStumpSideToolsParts(THREE);

    const hotChisel = sideTools.chiselGeom;
    hotChisel.rotateZ(-0.10);
    hotChisel.translate(0.265, 1.12, -0.01);

    const bpHead = sideTools.bpHeadGeom;
    bpHead.rotateY(0.35);
    bpHead.translate(0.27, 1.11, 0.085);

    const bpHandle = sideTools.bpHandleGeom;
    bpHandle.translate(0.27, 1.11, 0.085);

    const holderIronMesh = new THREE.Mesh(
      mergeGeometries(THREE, [holderLoop, hotChisel, bpHead]),
      MATERIALS.MAT_FORGED_IRON
    );
    holderIronMesh.castShadow = true;
    stumpGroup.add(holderIronMesh);

    const holderWoodMesh = new THREE.Mesh(bpHandle, MATERIALS.MAT_OAK_HANDLE_DARK);
    holderWoodMesh.castShadow = true;
    stumpGroup.add(holderWoodMesh);
  }

  const { castBodyGeom: anvilBodyGeom, polishedFaceGeom: anvilFaceGeom } =
    createLondonAnvilParts(THREE);
  const anvilBodyMesh = new THREE.Mesh(anvilBodyGeom, MATERIALS.MAT_CAST_IRON_ROUGH);
  anvilBodyMesh.position.set(ANVIL_POS.x, BENCH_Y + 0.040, ANVIL_POS.z);
  anvilBodyMesh.castShadow = true;
  anvilBodyMesh.receiveShadow = true;
  workshopGroup.add(anvilBodyMesh);

  const anvilFaceMesh = new THREE.Mesh(anvilFaceGeom, MATERIALS.MAT_POLISHED_STEEL_WAYS);
  anvilFaceMesh.position.set(ANVIL_POS.x, BENCH_Y + 0.040, ANVIL_POS.z);
  anvilFaceMesh.castShadow = true;
  anvilFaceMesh.receiveShadow = true;
  workshopGroup.add(anvilFaceMesh);

  const workpieceAnvilAO = addContactAO(
    workshopGroup,
    ANVIL_POS.x,
    ANVIL_FACE_Y,
    ANVIL_POS.z,
    0.26,
    0.26,
    0.72
  );
  workpieceAnvilAO.visible = false;

  const hammerGroup = new THREE.Group();
  hammerGroup.position.set(ANVIL_POS.x + 0.24, ANVIL_FACE_Y + 0.65, ANVIL_POS.z + 0.04);
  workshopGroup.add(hammerGroup);

  const { headGeom: hammerHeadGeom, handleGeom: hammerHandleGeom } =
    createHammerPartsGeometry(THREE);
  const hammerHeadMesh = new THREE.Mesh(hammerHeadGeom, MATERIALS.MAT_FORGED_IRON);
  hammerHeadMesh.position.set(-0.24, 0, 0);
  hammerHeadMesh.castShadow = true;
  hammerGroup.add(hammerHeadMesh);

  const hammerHandleMesh = new THREE.Mesh(hammerHandleGeom, MATERIALS.MAT_OAK_HANDLE_DARK);
  hammerHandleMesh.position.set(-0.26, 0, 0);
  hammerHandleMesh.castShadow = true;
  hammerGroup.add(hammerHandleMesh);

  // --- ステーション3: 複合旋盤＋防振革パッド＋深緑ホーローグースネック作業灯＋実螺旋ばね真鍮受け皿 ---
  const latheGroup = new THREE.Group();
  workshopGroup.add(latheGroup);

  addLeatherSeatPad(latheGroup, 1.01, BENCH_Y, LATHE_AXIS_Z, 0.236, 0.436);
  addLeatherSeatPad(latheGroup, 2.13, BENCH_Y, LATHE_AXIS_Z, 0.236, 0.436);

  const latheAssembly = createLatheMachineAssembly(THREE, MATERIALS, {
    benchY: BENCH_Y + 0.004,
    chuckX: LATHE_CHUCK_X,
    axisY: LATHE_AXIS_Y,
    axisZ: LATHE_AXIS_Z
  });
  latheGroup.add(latheAssembly.rootGroup);
  const leadscrewMesh = latheAssembly.leadscrewMesh;
  addContactAO(latheGroup, 1.01, BENCH_Y, LATHE_AXIS_Z, 0.36, 0.56, 0.85);
  addContactAO(latheGroup, 2.13, BENCH_Y, LATHE_AXIS_Z, 0.36, 0.56, 0.85);

  // 深緑ホーローシェード（#123828）グースネック作業灯
  {
    const lampGroup = new THREE.Group();
    const clampBase = new THREE.Mesh(
      createBeveledBoxGeometry(THREE, 0.085, 0.10, 0.095, 0.008, 2, 2.0),
      MATERIALS.MAT_CAST_IRON_ROUGH
    );
    clampBase.position.set(1.62, BENCH_Y + 0.03, -0.48);
    clampBase.castShadow = true;
    lampGroup.add(clampBase);

    const neckCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(1.62, BENCH_Y + 0.08, -0.48),
      new THREE.Vector3(1.63, BENCH_Y + 0.52, -0.52),
      new THREE.Vector3(1.60, BENCH_Y + 0.96, -0.38),
      new THREE.Vector3(1.58, 1.97, -0.18)
    ]);
    const neckTube = new THREE.Mesh(
      new THREE.TubeGeometry(neckCurve, 24, 0.013, 12, false),
      MATERIALS.MAT_FORGED_IRON
    );
    neckTube.castShadow = true;
    lampGroup.add(neckTube);

    const shadeHead = new THREE.Group();
    shadeHead.position.set(1.58, 1.95, -0.17);
    shadeHead.lookAt(1.50, LATHE_AXIS_Y, LATHE_AXIS_Z);
    lampGroup.add(shadeHead);

    const shadeOuterPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.028, 0.005),
      new THREE.Vector2(0.032, 0.042),
      new THREE.Vector2(0.115, 0.125),
      new THREE.Vector2(0.132, 0.145),
      new THREE.Vector2(0.138, 0.150)
    ];
    const shadeOuterGeom = new THREE.LatheGeometry(shadeOuterPts, 28);
    shadeOuterGeom.rotateX(Math.PI * 0.5);
    const shadeOuterMesh = new THREE.Mesh(shadeOuterGeom, MATERIALS.MAT_ENAMEL_LAMP_SHADE);
    shadeOuterMesh.castShadow = true;
    shadeHead.add(shadeOuterMesh);

    const shadeInnerPts = [
      new THREE.Vector2(0.134, 0.148),
      new THREE.Vector2(0.110, 0.122),
      new THREE.Vector2(0.028, 0.042),
      new THREE.Vector2(0.0, 0.040)
    ];
    const shadeInnerGeom = new THREE.LatheGeometry(shadeInnerPts, 28);
    shadeInnerGeom.rotateX(Math.PI * 0.5);
    const matReflectorWhite = new THREE.MeshStandardMaterial({
      name: 'MAT_LAMP_REFLECTOR',
      color: 0xf5efe2,
      roughness: 0.35,
      metalness: 0.00,
      emissive: new THREE.Color(0xffe6b8),
      emissiveIntensity: 0.65
    });
    const innerMesh = new THREE.Mesh(shadeInnerGeom, matReflectorWhite);
    innerMesh.castShadow = false;
    shadeHead.add(innerMesh);

    const bulbMat = new THREE.MeshStandardMaterial({
      name: 'MAT_LAMP_FILAMENT_BULB',
      color: 0xfff8e8,
      roughness: 0.15,
      metalness: 0.00,
      emissive: new THREE.Color(0xffe6b2),
      emissiveIntensity: 3.6
    });
    const bulbMesh = new THREE.Mesh(new THREE.SphereGeometry(0.028, 16, 12), bulbMat);
    bulbMesh.position.set(0, 0, 0.072);
    bulbMesh.castShadow = false;
    shadeHead.add(bulbMesh);

    workshopGroup.add(lampGroup);
  }

  const spindleGroup = new THREE.Group();
  spindleGroup.position.set(LATHE_CHUCK_X, LATHE_AXIS_Y, LATHE_AXIS_Z);
  latheGroup.add(spindleGroup);

  const chuckPts = [
    new THREE.Vector2(0.0, -0.055),
    new THREE.Vector2(0.185, -0.055),
    new THREE.Vector2(0.215, -0.038),
    new THREE.Vector2(0.215, 0.048),
    new THREE.Vector2(0.202, 0.056),
    new THREE.Vector2(0.055, 0.056),
    new THREE.Vector2(0.045, 0.025),
    new THREE.Vector2(0.0, 0.025)
  ];
  const chuckGeom = new THREE.LatheGeometry(chuckPts, 40);
  chuckGeom.rotateZ(-Math.PI * 0.5);
  const chuckBody = new THREE.Mesh(chuckGeom, MATERIALS.MAT_POLISHED_STEEL_WAYS);
  chuckBody.castShadow = true;
  chuckBody.receiveShadow = true;
  spindleGroup.add(chuckBody);

  const chuckJaws = [];
  const jawStep1 = createBeveledBoxGeometry(THREE, 0.068, 0.046, 0.040, 0.005, 2, 2.0);
  const jawStep2 = createBeveledBoxGeometry(THREE, 0.038, 0.028, 0.036, 0.004, 2, 2.0);
  jawStep2.translate(0.022, -0.022, 0);
  const jawGeom = mergeGeometries(THREE, [jawStep1, jawStep2]);
  for (let j = 0; j < 3; j++) {
    const jawHolder = new THREE.Group();
    jawHolder.rotation.x = (j / 3) * Math.PI * 2.0;
    const jawMesh = new THREE.Mesh(jawGeom, MATERIALS.MAT_FORGED_IRON);
    jawMesh.position.set(0.072, 0.145, 0);
    jawMesh.castShadow = true;
    jawHolder.add(jawMesh);
    spindleGroup.add(jawHolder);
    chuckJaws.push(jawMesh);
  }

  const carriageGroup = new THREE.Group();
  carriageGroup.position.set(1.86, LATHE_AXIS_Y, LATHE_AXIS_Z + 0.30);
  carriageGroup.add(latheAssembly.carriageVisualGroup);
  latheGroup.add(carriageGroup);

  const TRAY_BASE_X = 1.58;
  const TRAY_BASE_Z = LATHE_AXIS_Z + 0.05;
  const SPRING_FREE_LEN = 0.062;
  const TRAY_REST_Y = BENCH_Y + 0.014 + SPRING_FREE_LEN;

  const brassSprings = [];
  const springGeom = createHelicalCoilSpringGeometry(THREE, 0.022, 0.0046, 4.5, SPRING_FREE_LEN, 54, 10);
  for (const [sx, sz] of [
    [-0.27, -0.17],
    [0.27, -0.17],
    [-0.27, 0.17],
    [0.27, 0.17]
  ]) {
    const sp = new THREE.Mesh(springGeom, MATERIALS.MAT_MACHINED_BRASS);
    sp.position.set(TRAY_BASE_X + sx, BENCH_Y + 0.013, TRAY_BASE_Z + sz);
    sp.castShadow = true;
    latheGroup.add(sp);
    brassSprings.push(sp);
  }

  const brassTrayGroup = new THREE.Group();
  brassTrayGroup.position.set(TRAY_BASE_X, TRAY_REST_Y, TRAY_BASE_Z);
  latheGroup.add(brassTrayGroup);
  addContactAO(latheGroup, TRAY_BASE_X, BENCH_Y + 0.01, TRAY_BASE_Z, 0.92, 0.66, 0.78);

  const brassTrayMesh = new THREE.Mesh(
    createBrassChipTrayGeometry(THREE),
    MATERIALS.MAT_MACHINED_BRASS
  );
  brassTrayMesh.castShadow = true;
  brassTrayMesh.receiveShadow = true;
  brassTrayGroup.add(brassTrayMesh);

  const shavingsMoundMesh = new THREE.Mesh(
    createIrregularMoundGeometry(THREE, 0.31, 0.095, 0.22, 36, 20, 0.24),
    MATERIALS.MAT_SHAVING_FILINGS
  );
  shavingsMoundMesh.position.set(0, 0.015, 0);
  shavingsMoundMesh.scale.set(0.01, 0.01, 0.01);
  shavingsMoundMesh.visible = false;
  shavingsMoundMesh.receiveShadow = true;
  brassTrayGroup.add(shavingsMoundMesh);

  // =========================================================================
  // 5. 蓄積要素1: 完成ボルト陳列棚（Torus24個廃止 → S字スクロール鋳鉄支柱＋段別面取り座ぐり真鍮ベゼル＋仕切りリブ）
  // =========================================================================
  const RACK_ORIGIN = new THREE.Vector3(1.06, BENCH_Y + 0.38, -0.60);
  const boltRackGroup = new THREE.Group();
  boltRackGroup.position.copy(RACK_ORIGIN);
  boltRackGroup.rotation.x = 0.22;
  workshopGroup.add(boltRackGroup);
  addContactAO(workshopGroup, RACK_ORIGIN.x, BENCH_Y, RACK_ORIGIN.z, 2.55, 0.68, 0.86);

  const SHELF_COLS = 8;
  const SHELF_TIERS = 3;
  const TOTAL_SOCKETS = SHELF_COLS * SHELF_TIERS;
  const socketLocalPositions = [];

  {
    const rackWidth = 2.34;
    const rackBackboard = new THREE.Mesh(
      createBeveledBoxGeometry(THREE, rackWidth + 0.06, 0.64, 0.065, 0.014, 2, 0.55),
      MATERIALS.MAT_OAK_WORKBENCH
    );
    rackBackboard.position.set(0, 0.14, -0.23);
    rackBackboard.castShadow = true;
    rackBackboard.receiveShadow = true;
    boltRackGroup.add(rackBackboard);

    // 左右両端のS字スクロール肉抜き鋳鉄サイドブラケット支柱2基
    const scrollBracketGeom = createCastScrollBracketGeometry(THREE);
    for (const side of [-1, 1]) {
      const brk = new THREE.Mesh(scrollBracketGeom, MATERIALS.MAT_CAST_IRON_ROUGH);
      brk.position.set(side * (rackWidth * 0.5 + 0.022), 0.02, -0.02);
      brk.castShadow = true;
      brk.receiveShadow = true;
      boltRackGroup.add(brk);
    }

    // 下段（大径ヘビーボルト用八角面取りベゼル8基）と中上段（標準精密面取りベゼル16基）を分けて構築
    const heavySocketInst = new THREE.InstancedMesh(
      createBeveledBrassSocketGeometry(THREE, true),
      cloneInstancedMaterial(MATERIALS.MAT_MACHINED_BRASS, 'RACK_HEAVY'),
      SHELF_COLS
    );
    heavySocketInst.castShadow = true;
    heavySocketInst.receiveShadow = true;

    const stdSocketInst = new THREE.InstancedMesh(
      createBeveledBrassSocketGeometry(THREE, false),
      cloneInstancedMaterial(MATERIALS.MAT_MACHINED_BRASS, 'RACK_STD'),
      SHELF_COLS * 2
    );
    stdSocketInst.castShadow = true;
    stdSocketInst.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const rCol = new THREE.Color();
    const dividerGeoms = [];
    let heavyIdx = 0;
    let stdIdx = 0;

    // 4本ごとのグループ間に少し広い仕切りスペースを設け、機械的等間隔感を解消
    const colOffsetsX = [-0.99, -0.73, -0.47, -0.21, 0.21, 0.47, 0.73, 0.99];

    for (let tier = 0; tier < SHELF_TIERS; tier++) {
      const ty = -0.12 + tier * 0.168;
      const tz = 0.15 - tier * 0.145;

      const ledge = new THREE.Mesh(
        createBeveledBoxGeometry(THREE, rackWidth, 0.052, 0.205, 0.009, 2, 0.55, tier * 0.27, 0.12),
        MATERIALS.MAT_OAK_WORKBENCH
      );
      ledge.position.set(0, ty - 0.024, tz);
      ledge.castShadow = true;
      ledge.receiveShadow = true;
      boltRackGroup.add(ledge);

      // 中央の木製ゲージ仕切りリブ＋真鍮インデックスプレート
      const divRib = createBeveledBoxGeometry(THREE, 0.036, 0.034, 0.185, 0.005, 1, 0.8);
      divRib.translate(0.0, ty + 0.016, tz);
      dividerGeoms.push(divRib);

      for (let col = 0; col < SHELF_COLS; col++) {
        const sx = colOffsetsX[col];
        const pos = new THREE.Vector3(sx, ty + 0.002, tz);
        socketLocalPositions.push(new THREE.Vector3(sx, ty + 0.016, tz));

        dummy.position.copy(pos);
        dummy.rotation.set(0, (col * 0.4 + tier * 0.7) * 0.15, 0);
        dummy.updateMatrix();
        const tint = 0.90 + detRand(tier * 8 + col, 307) * 0.18;
        rCol.setRGB(tint, tint * 0.98, tint * 0.94);

        if (tier === 0) {
          heavySocketInst.setMatrixAt(heavyIdx, dummy.matrix);
          heavySocketInst.setColorAt(heavyIdx, rCol);
          heavyIdx++;
        } else {
          stdSocketInst.setMatrixAt(stdIdx, dummy.matrix);
          stdSocketInst.setColorAt(stdIdx, rCol);
          stdIdx++;
        }
      }
    }

    const dividersMesh = new THREE.Mesh(
      mergeGeometries(THREE, dividerGeoms),
      MATERIALS.MAT_OAK_HANDLE_DARK
    );
    dividersMesh.castShadow = true;
    boltRackGroup.add(dividersMesh);

    heavySocketInst.instanceMatrix.needsUpdate = true;
    heavySocketInst.instanceColor.needsUpdate = true;
    stdSocketInst.instanceMatrix.needsUpdate = true;
    stdSocketInst.instanceColor.needsUpdate = true;
    boltRackGroup.add(heavySocketInst, stdSocketInst);
  }

  // 完成ボルト陳列グループ（ゲーム開始時 0本 を厳守）
  const completedBoltMeshesGroup = new THREE.Group();
  boltRackGroup.add(completedBoltMeshesGroup);

  function addCompletedBoltToShelf(boltRecord) {
    const slotIdx = boltRecord.index;
    const baseSlot = socketLocalPositions[slotIdx % TOTAL_SOCKETS];
    const stackLayer = Math.floor(slotIdx / TOTAL_SOCKETS);

    const boltMat = attachBlackScaleRoughnessSplit(
      MATERIALS.MAT_COMPLETED_BOLT_TEMPLATE.clone(),
      'racked-' + slotIdx
    );
    boltMat.name = 'MAT_COMPLETED_BOLT_RACKED';
    boltMat.vertexColors = true;
    boltMat.roughness = boltRecord.surfaceRoughness;
    boltMat.metalness = boltRecord.grade === 'MIRROR_HEAVY' ? 0.97 : 0.93;
    boltMat.envMapIntensity = boltRecord.grade === 'MIRROR_HEAVY' ? 1.75 : 1.32;
    if (boltRecord.grade === 'MIRROR_HEAVY') {
      boltMat.color.setRGB(0.95, 0.98, 1.04);
    } else {
      const w = boltRecord.warmTint;
      boltMat.color.setRGB(0.84 + w * 0.10, 0.87 + w * 0.05, 0.92 - w * 0.05);
    }

    const scaledShaftLen = boltRecord.shaftLength * 1.14;
    const scaledShaftR = boltRecord.shaftRadius * RACK_BOLT_SCALE;
    const scaledHeadW = boltRecord.headWidth * RACK_BOLT_SCALE;
    const scaledHeadH = boltRecord.headHeight * RACK_BOLT_SCALE;
    const scaledGroove = boltRecord.threadGrooveDepth * RACK_BOLT_SCALE;
    const scaledPitch = boltRecord.threadPitch * 1.20;

    const boltUnit = new THREE.Group();
    const headMesh = new THREE.Mesh(
      createChamferedHexHeadGeometry(THREE, scaledHeadW, scaledHeadH, 1.0),
      boltMat
    );
    const shaftMesh = new THREE.Mesh(
      createHelicalThreadGeometry(THREE, {
        shaftRadius: scaledShaftR,
        shaftLength: scaledShaftLen,
        pitch: scaledPitch,
        grooveDepth: scaledGroove,
        carvedRatio: 1.0,
        radialSegs: 36
      }),
      boltMat
    );
    headMesh.position.y = scaledShaftLen;
    headMesh.castShadow = true;
    shaftMesh.castShadow = true;
    boltUnit.add(shaftMesh, headMesh);

    boltUnit.position.set(
      baseSlot.x + stackLayer * 0.036,
      baseSlot.y + stackLayer * 0.022,
      baseSlot.z + stackLayer * 0.040
    );
    boltUnit.rotation.y = (slotIdx * 1.15) % (Math.PI * 2);

    addContactAO(
      boltRackGroup,
      boltUnit.position.x,
      baseSlot.y - 0.004,
      boltUnit.position.z,
      scaledHeadW * 2.8,
      scaledHeadW * 2.8,
      0.66
    );

    boltUnit.userData.flyT = 0.0;
    boltUnit.userData.targetPos = boltUnit.position.clone();
    boltUnit.userData.startPos = boltRackGroup.worldToLocal(
      new THREE.Vector3(LATHE_CHUCK_X + 0.28, LATHE_AXIS_Y + 0.08, LATHE_AXIS_Z)
    );
    boltUnit.position.copy(boltUnit.userData.startPos);

    completedBoltMeshesGroup.add(boltUnit);
  }

  // =========================================================================
  // 6. 蓄積要素2: 金属の削りくず群（三日月マイクロチップ・鍛造スケール・旋削コイル）＋涙滴スピンドル火花
  // =========================================================================
  const MAX_CUT_DUST = 420;
  const MAX_FORGE_SCALE = 360;
  const MAX_THREAD_COILS = 420;

  const cutDustInstanced = new THREE.InstancedMesh(
    createCrescentSawChipGeometry(THREE),
    cloneInstancedMaterial(MATERIALS.MAT_SHAVING_FILINGS, 'CUT_DUST'),
    MAX_CUT_DUST
  );
  cutDustInstanced.castShadow = false;
  cutDustInstanced.receiveShadow = true;
  workshopGroup.add(cutDustInstanced);

  const forgeScaleInstanced = new THREE.InstancedMesh(
    createIrregularLumpGeometry(THREE, 0.014, 0),
    cloneInstancedMaterial(MATERIALS.MAT_FORGE_SCALE_FLAKES, 'FORGE_SCALE'),
    MAX_FORGE_SCALE
  );
  forgeScaleInstanced.receiveShadow = true;
  workshopGroup.add(forgeScaleInstanced);

  const threadCoilsInstanced = new THREE.InstancedMesh(
    createMetalRibbonCoilGeometry(THREE),
    cloneInstancedMaterial(MATERIALS.MAT_SHAVING_FILINGS, 'THREAD_COILS'),
    MAX_THREAD_COILS
  );
  threadCoilsInstanced.castShadow = true;
  threadCoilsInstanced.receiveShadow = true;
  workshopGroup.add(threadCoilsInstanced);

  // r128仕様厳守: count === maxCount 状態で全インスタンスに setColorAt を実行してから count = 0 に変更
  {
    const cTmp = new THREE.Color();
    for (let i = 0; i < MAX_CUT_DUST; i++) {
      const s = 0.85 + detRand(i, 311) * 0.25;
      cTmp.setRGB(s, s * 1.01, s * 1.03);
      cutDustInstanced.setColorAt(i, cTmp);
    }
    cutDustInstanced.instanceColor.needsUpdate = true;

    for (let i = 0; i < MAX_FORGE_SCALE; i++) {
      const s = 0.70 + detRand(i, 317) * 0.48;
      cTmp.setRGB(s, s * 0.96, s * 0.94);
      forgeScaleInstanced.setColorAt(i, cTmp);
    }
    forgeScaleInstanced.instanceColor.needsUpdate = true;

    for (let i = 0; i < MAX_THREAD_COILS; i++) {
      const temper = detRand(i, 331);
      if (temper > 0.78) {
        cTmp.setRGB(0.84, 0.90, 1.05);
      } else if (temper > 0.56) {
        cTmp.setRGB(1.02, 0.95, 0.84);
      } else {
        const s = 0.88 + temper * 0.22;
        cTmp.setRGB(s, s * 1.01, s * 1.04);
      }
      threadCoilsInstanced.setColorAt(i, cTmp);
    }
    threadCoilsInstanced.instanceColor.needsUpdate = true;
  }
  cutDustInstanced.count = 0;
  forgeScaleInstanced.count = 0;
  threadCoilsInstanced.count = 0;

  const activeShavingParticles = [];
  let cutDustCursor = 0;
  let forgeScaleCursor = 0;
  let threadCoilsCursor = 0;

  function spawnPersistentShavings(kind, count, originVec, spread = 1.0) {
    let mesh, maxCap, index;
    for (let n = 0; n < count; n++) {
      if (kind === 'CUT_DUST') {
        mesh = cutDustInstanced;
        maxCap = MAX_CUT_DUST;
        index = cutDustCursor % maxCap;
        cutDustCursor++;
        mesh.count = Math.min(maxCap, cutDustCursor);
      } else if (kind === 'FORGE_SCALE') {
        mesh = forgeScaleInstanced;
        maxCap = MAX_FORGE_SCALE;
        index = forgeScaleCursor % maxCap;
        forgeScaleCursor++;
        mesh.count = Math.min(maxCap, forgeScaleCursor);
      } else {
        mesh = threadCoilsInstanced;
        maxCap = MAX_THREAD_COILS;
        index = threadCoilsCursor % maxCap;
        threadCoilsCursor++;
        mesh.count = Math.min(maxCap, threadCoilsCursor);
      }

      const overflow = fsm.elements.brassChipTray.overflowSpillActive;
      let floorY = BENCH_Y + 0.012;
      if (kind === 'THREAD_COIL') {
        const spillsOut = overflow && Math.random() < 0.42;
        floorY = spillsOut
          ? Math.random() < 0.45
            ? 0.018
            : BENCH_Y + 0.016
          : brassTrayGroup.position.y + 0.024 + Math.min(0.082, threadCoilsCursor * 0.00024);
      }

      const sc =
        kind === 'THREAD_COIL'
          ? 0.78 + Math.random() * 0.80 + fsm.params.threadBiteDepth * 0.48
          : 0.72 + Math.random() * 0.76;

      activeShavingParticles.push({
        mesh,
        index,
        settled: false,
        pos: new THREE.Vector3(
          originVec.x + (Math.random() - 0.5) * 0.06,
          originVec.y + (Math.random() - 0.5) * 0.04,
          originVec.z + (Math.random() - 0.5) * 0.06
        ),
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 0.65 * spread,
          0.35 + Math.random() * 0.65,
          (Math.random() - 0.42) * 0.65 * spread + (overflow && kind === 'THREAD_COIL' ? 0.36 : 0)
        ),
        rot: new THREE.Euler(
          Math.random() * Math.PI,
          Math.random() * Math.PI,
          Math.random() * Math.PI
        ),
        rotVel: new THREE.Vector3(
          (Math.random() - 0.5) * 9,
          (Math.random() - 0.5) * 9,
          (Math.random() - 0.5) * 9
        ),
        scale: sc,
        floorY
      });
    }
  }

  // 進行方向へ伸びる涙滴スピンドル火花プール（36粒）
  const MAX_SPARKS = 36;
  const sparksInstanced = new THREE.InstancedMesh(
    createTeardropSparkGeometry(THREE),
    cloneInstancedMaterial(MATERIALS.MAT_SPARK_GLOW, 'SPARKS'),
    MAX_SPARKS
  );
  {
    const spCol = new THREE.Color();
    for (let i = 0; i < MAX_SPARKS; i++) {
      const w = 0.88 + detRand(i, 401) * 0.24;
      spCol.setRGB(1.0, 0.86 * w, 0.62 * w);
      sparksInstanced.setColorAt(i, spCol);
    }
    sparksInstanced.instanceColor.needsUpdate = true;
  }
  sparksInstanced.count = MAX_SPARKS;
  workshopGroup.add(sparksInstanced);

  const sparkPool = Array.from({ length: MAX_SPARKS }, () => ({
    life: 0,
    pos: new THREE.Vector3(0, -20, 0),
    vel: new THREE.Vector3(0, 1, 0)
  }));
  let sparkCursor = 0;

  function emitSparks(origin, count, speed = 1.6) {
    for (let i = 0; i < count; i++) {
      const sp = sparkPool[sparkCursor % MAX_SPARKS];
      sparkCursor++;
      sp.life = 0.18 + Math.random() * 0.24;
      sp.pos.copy(origin);
      sp.vel.set(
        (Math.random() - 0.5) * speed,
        0.4 + Math.random() * speed * 0.85,
        (Math.random() - 0.3) * speed
      );
    }
  }

  // =========================================================================
  // 7. 加工中の主役ワークピース＆ねじり破断専用スクラップメッシュ（素のCylinderGeometry廃止）
  // =========================================================================
  const activeWorkpieceGroup = new THREE.Group();
  activeWorkpieceGroup.visible = false;
  workshopGroup.add(activeWorkpieceGroup);

  const activeShaftMesh = new THREE.Mesh(
    createHelicalThreadGeometry(THREE, {
      shaftRadius: 0.052 * HERO_RADIAL_SCALE,
      shaftLength: 0.40 * HERO_LENGTH_SCALE,
      pitch: 0.028 * 1.42,
      grooveDepth: 0.0,
      carvedRatio: 0.0,
      radialSegs: 48
    }),
    MATERIALS.MAT_ACTIVE_WORKPIECE
  );
  activeShaftMesh.castShadow = true;
  activeShaftMesh.receiveShadow = true;
  activeWorkpieceGroup.add(activeShaftMesh);

  const activeHeadMesh = new THREE.Mesh(
    createChamferedHexHeadGeometry(THREE, 0.054 * HERO_RADIAL_SCALE, 0.042 * 1.45, 0.0),
    MATERIALS.MAT_ACTIVE_WORKPIECE
  );
  activeHeadMesh.castShadow = true;
  activeHeadMesh.receiveShadow = true;
  activeWorkpieceGroup.add(activeHeadMesh);

  const scrapGroup = new THREE.Group();
  scrapGroup.visible = false;
  workshopGroup.add(scrapGroup);

  const scrapPartA = new THREE.Mesh(
    createChamferedHexHeadGeometry(THREE, 0.09, 0.06, 0.65),
    MATERIALS.MAT_FORGE_SCALE_SCRAP_VC
  );
  scrapPartA.castShadow = true;
  scrapGroup.add(scrapPartA);

  const scrapPartB = new THREE.Mesh(
    createFracturedShaftGeometry(THREE, 0.054 * HERO_RADIAL_SCALE, 0.24),
    MATERIALS.MAT_FORGE_SCALE_SCRAP_VC
  );
  scrapPartB.castShadow = true;
  scrapGroup.add(scrapPartB);

  // =========================================================================
  // 8. FSMインスタンスとジオメトリ同期ロジック
  // =========================================================================
  const fsm = new ProcessStateMachine();
  const audio = new WorkshopAudio();

  let cachedBarSig = '';
  let cachedWorkpieceSig = '';
  const billetFreePos = new THREE.Vector3(-1.54, RAW_BAR_Y, RAW_BAR_Z);
  let completionAutoFeedTimer = 0;
  let cameraImpactKick = 0;

  function getVisualWorkpieceDims(p) {
    const rawShaftLen = Math.max(0.20, p.billetLength - p.headHeight * 0.55);
    return {
      rawShaftLen,
      visShaftRadius: p.shaftRadius * HERO_RADIAL_SCALE,
      visShaftLen: rawShaftLen * HERO_LENGTH_SCALE,
      visHeadWidth: p.headWidth * HERO_RADIAL_SCALE,
      visHeadHeight: p.headHeight * 1.45,
      visPitch: p.threadPitch * 1.42
    };
  }

  function syncRawBarGeometry() {
    const p = fsm.params;
    const sig = `${p.cutPosition.toFixed(3)}_${p.cutProgress.toFixed(3)}`;
    if (sig === cachedBarSig) return;
    cachedBarSig = sig;
    rawBarMesh.geometry.dispose();
    rawBarMesh.geometry = createNotchedRawBarGeometry(
      THREE,
      RAW_BAR_LEN,
      RAW_BAR_RADIUS,
      p.cutPosition,
      p.cutProgress
    );
  }

  function syncActiveWorkpieceGeometry(forceRebuild = false) {
    const p = fsm.params;
    const hexCrisp = clamp(p.forgeImpulseTotal / 0.65, 0.0, 1.0);
    const carved = fsm.stateId === STATE_IDS.STAGE_THREAD ? p.threadAxialProgress : 0.0;
    const groove = fsm.stateId === STATE_IDS.STAGE_THREAD ? p.threadGrooveDepth : 0.0;
    const dims = getVisualWorkpieceDims(p);

    const sig = [
      p.shaftRadius.toFixed(3),
      dims.rawShaftLen.toFixed(3),
      p.headWidth.toFixed(3),
      p.headHeight.toFixed(3),
      hexCrisp.toFixed(2),
      p.threadPitch.toFixed(3),
      groove.toFixed(4),
      carved.toFixed(3)
    ].join('_');

    if (!forceRebuild && sig === cachedWorkpieceSig) return;
    cachedWorkpieceSig = sig;

    activeShaftMesh.geometry.dispose();
    activeShaftMesh.geometry = createHelicalThreadGeometry(THREE, {
      shaftRadius: dims.visShaftRadius,
      shaftLength: dims.visShaftLen,
      pitch: dims.visPitch,
      grooveDepth: groove * HERO_RADIAL_SCALE,
      carvedRatio: carved,
      radialSegs: 48
    });

    activeHeadMesh.geometry.dispose();
    activeHeadMesh.geometry = createChamferedHexHeadGeometry(
      THREE,
      dims.visHeadWidth,
      dims.visHeadHeight,
      hexCrisp
    );
    activeHeadMesh.position.y = dims.visShaftLen;
  }

  function configureScrapVisualForFailure(failStateId) {
    scrapGroup.visible = true;
    activeWorkpieceGroup.visible = false;
    workpieceAnvilAO.visible = false;
    const dims = getVisualWorkpieceDims(fsm.params);

    if (failStateId === STATE_IDS.TERMINAL_FAIL_SHORT_DROP) {
      scrapGroup.position.set(-1.72, BENCH_Y + 0.08, RAW_BAR_Z + 0.24);
      scrapPartA.visible = true;
      scrapPartB.visible = false;
      scrapPartA.geometry.dispose();
      scrapPartA.geometry = createCutBilletSampleGeometry(THREE, RAW_BAR_RADIUS, 0.11);
      scrapPartA.material = MATERIALS.MAT_RAW_STEEL_BAR;
      scrapPartA.position.set(-0.055, 0, 0);
      scrapPartA.rotation.set(0.45, 0.3, 0.32);
    } else if (failStateId === STATE_IDS.TERMINAL_FAIL_FORGE_CRACK) {
      scrapGroup.position.set(ANVIL_POS.x, ANVIL_FACE_Y + 0.045, ANVIL_POS.z);
      scrapPartA.visible = true;
      scrapPartB.visible = true;
      scrapPartA.geometry.dispose();
      scrapPartA.geometry = createChamferedHexHeadGeometry(
        THREE,
        0.075 * HERO_RADIAL_SCALE,
        0.048 * 1.45,
        0.65
      );
      scrapPartA.material = MATERIALS.MAT_FORGE_SCALE_SCRAP_VC;
      scrapPartA.position.set(-0.10, 0.0, 0.03);
      scrapPartA.rotation.set(0.95, 0.2, 0.6);

      scrapPartB.geometry.dispose();
      scrapPartB.geometry = createFracturedShaftGeometry(
        THREE,
        0.052 * HERO_RADIAL_SCALE,
        0.24
      );
      scrapPartB.material = MATERIALS.MAT_FORGE_SCALE_SCRAP_VC;
      scrapPartB.position.set(0.11, 0.02, -0.02);
      scrapPartB.rotation.set(1.48, 0.4, -0.5);
    } else if (failStateId === STATE_IDS.TERMINAL_FAIL_THREAD_SHEAR) {
      scrapGroup.position.set(TRAY_BASE_X - 0.08, brassTrayGroup.position.y + 0.085, TRAY_BASE_Z + 0.10);
      scrapPartA.visible = true;
      scrapPartB.visible = true;
      scrapPartA.geometry.dispose();
      scrapPartA.geometry = createChamferedHexHeadGeometry(
        THREE,
        dims.visHeadWidth,
        dims.visHeadHeight,
        1.0
      );
      scrapPartA.material = MATERIALS.MAT_RAW_STEEL_BAR;
      scrapPartA.position.set(-0.22, 0.14, -0.04);
      scrapPartA.rotation.set(0.2, 0.0, -Math.PI * 0.5);

      scrapPartB.geometry.dispose();
      scrapPartB.geometry = createFracturedShaftGeometry(THREE, dims.visShaftRadius, 0.26);
      scrapPartB.material = MATERIALS.MAT_FORGE_SCALE_SCRAP_VC;
      scrapPartB.position.set(0.06, 0.01, 0.04);
      scrapPartB.rotation.set(0.3, 0.5, 1.32);
    }
  }

  function handleDispatchResult(res, effectOrigin) {
    if (!res) return;
    if (res.emitted) {
      if (res.emitted.cutDust > 0) {
        spawnPersistentShavings('CUT_DUST', res.emitted.cutDust, effectOrigin, 0.55);
      }
      if (res.emitted.forgeScale > 0) {
        spawnPersistentShavings('FORGE_SCALE', res.emitted.forgeScale, effectOrigin, 1.1);
      }
      if (res.emitted.threadCoils > 0) {
        spawnPersistentShavings('THREAD_COIL', res.emitted.threadCoils, effectOrigin, 0.72);
      }
      if (res.emitted.newCompletedBolt) {
        const isMirror = res.emitted.newCompletedBolt.grade === 'MIRROR_HEAVY';
        addCompletedBoltToShelf(res.emitted.newCompletedBolt);
        audio.playBoltRacked(isMirror);
        activeWorkpieceGroup.visible = false;
        completionAutoFeedTimer = 1.25;
      }
    }

    if (res.transitioned) {
      if (res.stateId === STATE_IDS.STAGE_HEAT) {
        const cutWorldX = RAW_BAR_ORIGIN_X + RAW_BAR_LEN * (0.12 + fsm.params.cutPosition * 0.78);
        billetFreePos.set(cutWorldX + 0.14, RAW_BAR_Y + 0.05, RAW_BAR_Z);
        activeWorkpieceGroup.visible = true;
        syncActiveWorkpieceGeometry(true);
      } else if (res.stateId === STATE_IDS.STAGE_FORGE) {
        activeWorkpieceGroup.visible = true;
        syncActiveWorkpieceGeometry(true);
      } else if (res.stateId === STATE_IDS.STAGE_THREAD) {
        activeWorkpieceGroup.visible = true;
        const dims = getVisualWorkpieceDims(fsm.params);
        carriageGroup.position.set(
          LATHE_CHUCK_X + 0.10 + dims.visHeadHeight + dims.visShaftLen,
          LATHE_AXIS_Y,
          LATHE_AXIS_Z + 0.30
        );
        syncActiveWorkpieceGeometry(true);
      } else if (
        res.stateId === STATE_IDS.TERMINAL_FAIL_SHORT_DROP ||
        res.stateId === STATE_IDS.TERMINAL_FAIL_FORGE_CRACK ||
        res.stateId === STATE_IDS.TERMINAL_FAIL_THREAD_SHEAR
      ) {
        audio.playFractureSnap();
        emitSparks(effectOrigin, 18, 2.2);
        configureScrapVisualForFailure(res.stateId);
      } else if (res.stateId === STATE_IDS.STAGE_CUT) {
        scrapGroup.visible = false;
        activeWorkpieceGroup.visible = false;
        workpieceAnvilAO.visible = false;
        cachedBarSig = '';
        syncRawBarGeometry();
      }
    }
  }

  // =========================================================================
  // 9. タップ＆ドラッグ物理インタラクション（全操作・Z平面投影座標系を1ミリも変えずに完全維持）
  // =========================================================================
  const raycaster = new THREE.Raycaster();
  const pointerNDC = new THREE.Vector2();
  const workPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -RAW_BAR_Z);
  const planeHit = new THREE.Vector3();

  const interaction = {
    active: false,
    mode: 'NONE',
    pointerId: null,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    startWorld: new THREE.Vector3(),
    lastWorld: new THREE.Vector3(),
    downTimestamp: 0,
    lastMoveTimestamp: 0,
    maxPullHeight: 0,
    peakDownSpeed: 0,
    totalPixelTravel: 0
  };

  let userOrbitYaw = 0.0;
  let userOrbitPitch = 0.0;

  function updateRayFromEvent(e) {
    const rect = canvas.getBoundingClientRect();
    pointerNDC.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    pointerNDC.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    raycaster.setFromCamera(pointerNDC, camera);
  }

  function projectToZPlane(targetZ, outVec) {
    workPlane.constant = -targetZ;
    const hit = raycaster.ray.intersectPlane(workPlane, outVec);
    if (!hit) {
      outVec.set(0, BENCH_Y + 0.3, targetZ);
    }
    return outVec;
  }

  function stationPathZ(worldX) {
    const forgeInfluence = Math.exp(-Math.pow((worldX - FORGE_POS.x) / 0.48, 2));
    return lerp(RAW_BAR_Z, FORGE_POS.z + 0.02, forgeInfluence);
  }

  function hitDistanceToPoint(worldPt) {
    return raycaster.ray.distanceToPoint(worldPt);
  }

  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    audio.unlock();
    canvas.setPointerCapture(e.pointerId);
    updateRayFromEvent(e);

    interaction.active = true;
    interaction.pointerId = e.pointerId;
    interaction.startX = interaction.lastX = e.clientX;
    interaction.startY = interaction.lastY = e.clientY;
    interaction.downTimestamp = interaction.lastMoveTimestamp = performance.now();
    interaction.maxPullHeight = 0;
    interaction.peakDownSpeed = 0;
    interaction.totalPixelTravel = 0;

    const st = fsm.stateId;

    if (
      st === STATE_IDS.TERMINAL_BOLT_STANDARD ||
      st === STATE_IDS.TERMINAL_BOLT_MIRROR_HEAVY
    ) {
      completionAutoFeedTimer = 0;
      const res = fsm.dispatch({ type: 'FEED_NEXT_BAR' });
      handleDispatchResult(res, new THREE.Vector3(-2.0, RAW_BAR_Y, RAW_BAR_Z));
      interaction.mode = 'ORBIT';
      return;
    }

    if (
      st === STATE_IDS.TERMINAL_FAIL_SHORT_DROP ||
      st === STATE_IDS.TERMINAL_FAIL_FORGE_CRACK ||
      st === STATE_IDS.TERMINAL_FAIL_THREAD_SHEAR
    ) {
      if (hitDistanceToPoint(scrapGroup.position) < 0.62) {
        interaction.mode = 'SCRAP_CLEAR';
        projectToZPlane(scrapGroup.position.z, interaction.startWorld);
        interaction.lastWorld.copy(interaction.startWorld);
        return;
      }
      interaction.mode = 'ORBIT';
      return;
    }

    if (st === STATE_IDS.STAGE_CUT) {
      projectToZPlane(RAW_BAR_Z, planeHit);
      if (
        planeHit.x >= -2.95 &&
        planeHit.x <= -1.32 &&
        planeHit.y >= BENCH_Y - 0.1 &&
        planeHit.y <= BENCH_Y + 0.78
      ) {
        interaction.mode = 'CUTTER';
        interaction.startWorld.copy(planeHit);
        interaction.lastWorld.copy(planeHit);
        const normPos = clamp((planeHit.x - (-2.64)) / 1.06, 0.05, 0.95);
        fsm.dispatch({ type: 'CUT_AIM', cutPosition: normPos });
        syncRawBarGeometry();
        return;
      }
    } else if (st === STATE_IDS.STAGE_HEAT) {
      if (
        hitDistanceToPoint(billetFreePos) < 0.56 ||
        hitDistanceToPoint(FORGE_POS) < 0.56
      ) {
        interaction.mode = 'BILLET_MOVE';
        projectToZPlane(billetFreePos.z, interaction.startWorld);
        interaction.lastWorld.copy(interaction.startWorld);
        return;
      }
    } else if (st === STATE_IDS.STAGE_FORGE) {
      const dims = getVisualWorkpieceDims(fsm.params);
      const billetCenter = new THREE.Vector3(
        ANVIL_POS.x,
        ANVIL_FACE_Y + (dims.visShaftLen + dims.visHeadHeight) * 0.5,
        ANVIL_POS.z
      );
      const hammerCenter = hammerGroup.position;
      if (hitDistanceToPoint(hammerCenter) < 0.48) {
        interaction.mode = 'HAMMER_SWING';
        projectToZPlane(ANVIL_POS.z, interaction.startWorld);
        interaction.lastWorld.copy(interaction.startWorld);
        return;
      }
      if (hitDistanceToPoint(billetCenter) < 0.54) {
        interaction.mode = 'FORGED_DRAG';
        projectToZPlane(ANVIL_POS.z, interaction.startWorld);
        interaction.lastWorld.copy(interaction.startWorld);
        return;
      }
    } else if (st === STATE_IDS.STAGE_THREAD) {
      const threadFocus = new THREE.Vector3(1.60, LATHE_AXIS_Y, LATHE_AXIS_Z + 0.08);
      if (
        hitDistanceToPoint(carriageGroup.position) < 0.60 ||
        hitDistanceToPoint(threadFocus) < 0.60
      ) {
        interaction.mode = 'THREAD_BIT';
        projectToZPlane(LATHE_AXIS_Z + 0.10, interaction.startWorld);
        interaction.lastWorld.copy(interaction.startWorld);
        return;
      }
    }

    interaction.mode = 'ORBIT';
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!interaction.active || e.pointerId !== interaction.pointerId) return;
    e.preventDefault();
    updateRayFromEvent(e);

    const now = performance.now();
    const dt = Math.max(0.005, (now - interaction.lastMoveTimestamp) * 0.001);
    const dxPx = e.clientX - interaction.lastX;
    const dyPx = e.clientY - interaction.lastY;
    interaction.totalPixelTravel += Math.hypot(dxPx, dyPx);

    if (interaction.mode === 'ORBIT') {
      userOrbitYaw = clamp(userOrbitYaw - dxPx * 0.0048, -0.62, 0.62);
      userOrbitPitch = clamp(userOrbitPitch + dyPx * 0.0038, -0.26, 0.42);
    } else if (interaction.mode === 'CUTTER' && fsm.stateId === STATE_IDS.STAGE_CUT) {
      projectToZPlane(RAW_BAR_Z, planeHit);
      const dWorldX = planeHit.x - interaction.lastWorld.x;
      const dWorldY = planeHit.y - interaction.lastWorld.y;

      const normPos = clamp((planeHit.x - (-2.64)) / 1.06, 0.05, 0.95);
      const nearBarHeight = planeHit.y < RAW_BAR_Y + 0.26;
      const downStroke = Math.max(0, -dWorldY) * 2.35;
      const sawStroke = nearBarHeight ? Math.abs(dWorldX) * 1.45 : 0.0;
      const strokeMag = downStroke + sawStroke;
      const pressure = clamp(0.45 + (RAW_BAR_Y + 0.24 - planeHit.y) * 2.2, 0.25, 1.45);

      if (strokeMag > 0.004) {
        audio.playSawStroke(fsm.params.cutProgress, pressure);
        const cutWorldX = RAW_BAR_ORIGIN_X + RAW_BAR_LEN * (0.12 + fsm.params.cutPosition * 0.78);
        const sparkOrigin = new THREE.Vector3(cutWorldX, RAW_BAR_Y, RAW_BAR_Z);
        if (Math.random() < 0.55) emitSparks(sparkOrigin, 2, 1.1);

        const res = fsm.dispatch({
          type: 'CUT_STROKE',
          cutPosition: normPos,
          strokeMagnitude: strokeMag,
          downwardPressure: pressure
        });
        syncRawBarGeometry();
        handleDispatchResult(res, sparkOrigin);
      } else {
        fsm.dispatch({ type: 'CUT_AIM', cutPosition: normPos });
        syncRawBarGeometry();
      }
      interaction.lastWorld.copy(planeHit);
    } else if (interaction.mode === 'BILLET_MOVE' && fsm.stateId === STATE_IDS.STAGE_HEAT) {
      projectToZPlane(RAW_BAR_Z, planeHit);
      const targetX = clamp(planeHit.x, -1.85, 0.42);
      const targetY = clamp(planeHit.y, BENCH_Y + 0.16, BENCH_Y + 0.82);
      const targetZ = stationPathZ(targetX);
      billetFreePos.set(targetX, targetY, targetZ);

      const distToHearth = billetFreePos.distanceTo(
        new THREE.Vector3(FORGE_POS.x, BENCH_Y + 0.28, FORGE_POS.z + 0.02)
      );
      const inRatio = clamp(1.0 - distToHearth / 0.46, 0.0, 1.0);
      fsm.dispatch({ type: 'FURNACE_DRAG', inFurnaceRatio: inRatio });
      interaction.lastWorld.copy(planeHit);
    } else if (interaction.mode === 'HAMMER_SWING' && fsm.stateId === STATE_IDS.STAGE_FORGE) {
      projectToZPlane(ANVIL_POS.z, planeHit);
      const dims = getVisualWorkpieceDims(fsm.params);
      const boltTopY = ANVIL_FACE_Y + dims.visShaftLen + dims.visHeadHeight;
      const lift = clamp(planeHit.y - (boltTopY + 0.04), -0.05, 0.62);
      interaction.maxPullHeight = Math.max(interaction.maxPullHeight, lift);
      const vyDown = -(planeHit.y - interaction.lastWorld.y) / dt;
      if (vyDown > 0) {
        interaction.peakDownSpeed = Math.max(interaction.peakDownSpeed, vyDown);
      }
      hammerGroup.position.y = boltTopY + 0.05 + Math.max(0, lift);
      hammerGroup.rotation.z = -lift * 0.68;

      if (lift <= 0.04 && interaction.maxPullHeight > 0.10 && interaction.peakDownSpeed > 0.45) {
        const strikeForce = clamp(
          interaction.maxPullHeight * 1.15 + interaction.peakDownSpeed * 0.16,
          0.18,
          1.38
        );
        interaction.maxPullHeight = 0;
        interaction.peakDownSpeed = 0;
        triggerAnvilBlow(strikeForce);
      }
      interaction.lastWorld.copy(planeHit);
    } else if (interaction.mode === 'FORGED_DRAG' && fsm.stateId === STATE_IDS.STAGE_FORGE) {
      projectToZPlane(ANVIL_POS.z, planeHit);
      if (interaction.totalPixelTravel > 28) {
        const tx = clamp(planeHit.x, -1.25, 1.48);
        const ty = clamp(planeHit.y, BENCH_Y + 0.24, BENCH_Y + 0.88);
        activeWorkpieceGroup.position.set(tx, ty, stationPathZ(tx));
      }
      interaction.lastWorld.copy(planeHit);
    } else if (interaction.mode === 'THREAD_BIT' && fsm.stateId === STATE_IDS.STAGE_THREAD) {
      projectToZPlane(LATHE_AXIS_Z + 0.10, planeHit);
      const dims = getVisualWorkpieceDims(fsm.params);
      const shaftRootX = LATHE_CHUCK_X + 0.10 + dims.visHeadHeight;
      const shaftTipX = shaftRootX + dims.visShaftLen;

      const radialPush = clamp((LATHE_AXIS_Y + 0.16 - planeHit.y) / 0.26, 0.0, 1.0);
      const prevClampedX = clamp(interaction.lastWorld.x, shaftRootX, shaftTipX + 0.06);
      const currClampedX = clamp(planeHit.x, shaftRootX, shaftTipX + 0.06);
      const inwardFeed = Math.max(0, prevClampedX - currClampedX);
      const axialDelta = inwardFeed / Math.max(0.20, dims.visShaftLen * 0.86);
      const feedVel = clamp((Math.abs(currClampedX - prevClampedX) / dt) * 0.44, 0.0, 1.45);

      carriageGroup.position.x = currClampedX;
      carriageGroup.position.z = LATHE_AXIS_Z + 0.30 - radialPush * 0.135;

      const bitContact = new THREE.Vector3(
        currClampedX,
        LATHE_AXIS_Y - 0.02,
        LATHE_AXIS_Z + dims.visShaftRadius * 0.85
      );
      if (radialPush >= 0.18 && axialDelta > 0.001) {
        audio.playThreadCarve(radialPush, feedVel);
        if (Math.random() < 0.65) emitSparks(bitContact, 2, 1.25);
      }

      const res = fsm.dispatch({
        type: 'THREAD_CUT_DRAG',
        biteDepth: radialPush,
        axialDelta,
        feedVelocity: feedVel
      });
      syncActiveWorkpieceGeometry(false);
      handleDispatchResult(res, bitContact);
      interaction.lastWorld.copy(planeHit);
    } else if (interaction.mode === 'SCRAP_CLEAR') {
      projectToZPlane(scrapGroup.position.z, planeHit);
      scrapGroup.position.x += (planeHit.x - interaction.lastWorld.x) * 0.85;
      scrapGroup.position.y += Math.max(0, (planeHit.y - interaction.lastWorld.y) * 0.65);
      interaction.lastWorld.copy(planeHit);
    }

    interaction.lastX = e.clientX;
    interaction.lastY = e.clientY;
    interaction.lastMoveTimestamp = now;
  });

  function triggerAnvilBlow(strikeForce) {
    const dims = getVisualWorkpieceDims(fsm.params);
    const impactPt = new THREE.Vector3(
      ANVIL_POS.x,
      ANVIL_FACE_Y + dims.visShaftLen + dims.visHeadHeight * 0.8,
      ANVIL_POS.z
    );
    audio.playAnvilStrike(strikeForce, fsm.params.heatAccumulated);
    emitSparks(impactPt, Math.round(4 + strikeForce * 10), 1.8 + strikeForce);
    cameraImpactKick = Math.min(0.08, strikeForce * 0.055);

    const res = fsm.dispatch({
      type: 'HAMMER_BLOW',
      strikeForce,
      timestamp: performance.now()
    });
    if (fsm.stateId === STATE_IDS.STAGE_FORGE) {
      syncActiveWorkpieceGeometry(true);
    }
    handleDispatchResult(res, impactPt);
  }

  function finishPointerInteraction(e) {
    if (!interaction.active || e.pointerId !== interaction.pointerId) return;
    updateRayFromEvent(e);

    const st = fsm.stateId;
    const isTap = interaction.totalPixelTravel < 22;

    if (interaction.mode === 'ORBIT' && isTap) {
      userOrbitYaw *= 0.25;
      userOrbitPitch *= 0.25;
    } else if (interaction.mode === 'BILLET_MOVE' && st === STATE_IDS.STAGE_HEAT) {
      const anvilTarget = new THREE.Vector3(ANVIL_POS.x, ANVIL_FACE_Y + 0.12, ANVIL_POS.z);
      const dAnvil = billetFreePos.distanceTo(anvilTarget);
      if (dAnvil <= 0.62) {
        const res = fsm.dispatch({ type: 'PLACE_ON_ANVIL', anvilDistance: dAnvil });
        handleDispatchResult(res, anvilTarget);
      } else if (isTap) {
        billetFreePos.set(FORGE_POS.x, BENCH_Y + 0.28, FORGE_POS.z + 0.02);
        fsm.dispatch({ type: 'FURNACE_DRAG', inFurnaceRatio: 0.95 });
      }
    } else if (interaction.mode === 'HAMMER_SWING' && st === STATE_IDS.STAGE_FORGE) {
      if (isTap || interaction.maxPullHeight > 0.06) {
        const force = isTap
          ? 0.56
          : clamp(interaction.maxPullHeight * 1.05 + interaction.peakDownSpeed * 0.12, 0.24, 1.32);
        triggerAnvilBlow(force);
      }
    } else if (interaction.mode === 'FORGED_DRAG' && st === STATE_IDS.STAGE_FORGE) {
      if (isTap) {
        projectToZPlane(ANVIL_POS.z, planeHit);
        const radialErr = Math.abs(planeHit.x - ANVIL_POS.x);
        const tapForce = clamp(0.66 - radialErr * 0.65, 0.32, 0.72);
        const dims = getVisualWorkpieceDims(fsm.params);
        hammerGroup.position.y = ANVIL_FACE_Y + dims.visShaftLen + dims.visHeadHeight + 0.04;
        triggerAnvilBlow(tapForce);
      } else {
        const dFurnace = activeWorkpieceGroup.position.distanceTo(
          new THREE.Vector3(FORGE_POS.x, BENCH_Y + 0.30, FORGE_POS.z)
        );
        const dLathe = activeWorkpieceGroup.position.distanceTo(
          new THREE.Vector3(LATHE_CHUCK_X + 0.18, LATHE_AXIS_Y, LATHE_AXIS_Z)
        );

        if (dFurnace <= 0.62) {
          billetFreePos.set(FORGE_POS.x, BENCH_Y + 0.28, FORGE_POS.z + 0.02);
          const res = fsm.dispatch({ type: 'RETURN_TO_FURNACE', furnaceDistance: dFurnace });
          fsm.dispatch({ type: 'FURNACE_DRAG', inFurnaceRatio: 0.92 });
          handleDispatchResult(res, FORGE_POS);
        } else if (dLathe <= 0.68) {
          const res = fsm.dispatch({ type: 'MOUNT_ON_LATHE', latheDistance: dLathe });
          handleDispatchResult(res, new THREE.Vector3(LATHE_CHUCK_X, LATHE_AXIS_Y, LATHE_AXIS_Z));
        }
      }
    } else if (interaction.mode === 'SCRAP_CLEAR') {
      const mag = isTap ? 0.35 : clamp(interaction.totalPixelTravel / 110, 0.18, 1.0);
      const res = fsm.dispatch({ type: 'CLEAR_SCRAP', clearGestureMagnitude: mag });
      handleDispatchResult(res, scrapGroup.position);
    }

    interaction.active = false;
    interaction.mode = 'NONE';
    interaction.pointerId = null;
  }

  canvas.addEventListener('pointerup', finishPointerInteraction);
  canvas.addEventListener('pointercancel', finishPointerInteraction);

  // =========================================================================
  // 10. カメラリグ（開始パノラマ3/4構図 ↔ 切断ストローク補間）＆毎フレーム更新ループ
  // =========================================================================
  const camPosWide = new THREE.Vector3(-1.62, 2.14, 4.18);
  const camLookWide = new THREE.Vector3(-0.46, 1.22, -0.18);
  const camPosCut = new THREE.Vector3();
  const camLookCut = new THREE.Vector3();

  // 起動1フレーム目を camPosWide / camLookWide で即時初期化
  const camTargetPos = camPosWide.clone();
  const camTargetLook = camLookWide.clone();
  const camCurrentLook = camLookWide.clone();
  camera.position.copy(camPosWide);
  camera.lookAt(camCurrentLook);

  const initBladeX = RAW_BAR_ORIGIN_X + RAW_BAR_LEN * (0.12 + 0.54 * 0.78);
  const heroSpotGoal = new THREE.Vector3(initBladeX, RAW_BAR_Y, RAW_BAR_Z);
  const thermalColorTmp = new THREE.Color();
  const matrixDummy = new THREE.Object3D();
  const sparkLookTarget = new THREE.Vector3();

  let lastFrameTime = performance.now();

  function updateCameraRigAndHeroSpot(dt, elapsed) {
    const p = fsm.params;
    const st = fsm.stateId;

    if (st === STATE_IDS.STAGE_CUT) {
      const bladeWorldX = RAW_BAR_ORIGIN_X + RAW_BAR_LEN * (0.12 + p.cutPosition * 0.78);
      const cutFocus = clamp(
        p.cutProgress * 1.35 + (interaction.mode === 'CUTTER' ? 0.22 : 0.0),
        0.0,
        1.0
      );
      // iPad (1.43:1) 〜 16:9 では (-1.62, 2.14, 4.18) そのまま、4:3 等の狭横幅画面のみ僅かに引いて左端丸棒切れを防止
      const narrowPull = Math.max(0.0, 1.42 - camera.aspect);
      camPosWide.set(-1.62 - narrowPull * 0.45, 2.14 + narrowPull * 0.22, 4.18 + narrowPull * 3.85);
      camLookWide.set(-0.46 - narrowPull * 0.38, 1.22, -0.18);
      camPosCut.set(bladeWorldX * 0.36 - 0.82, 1.76, 2.36);
      camLookCut.set(bladeWorldX * 0.44 - 0.56, 1.18, -0.06);
      camTargetPos.lerpVectors(camPosWide, camPosCut, cutFocus);
      camTargetLook.lerpVectors(camLookWide, camLookCut, cutFocus);
      heroSpotGoal.set(bladeWorldX, RAW_BAR_Y, RAW_BAR_Z);
    } else if (st === STATE_IDS.STAGE_HEAT) {
      camTargetLook.set(-0.62, 1.24, -0.14);
      camTargetPos.set(
        -0.68 + billetFreePos.x * 0.15,
        1.92 - p.inFurnaceRatio * 0.12,
        2.26 - p.inFurnaceRatio * 0.26
      );
      heroSpotGoal.copy(billetFreePos);
    } else if (st === STATE_IDS.STAGE_FORGE) {
      const dims = getVisualWorkpieceDims(p);
      const restPoiseY = ANVIL_FACE_Y + dims.visShaftLen + dims.visHeadHeight + 0.15;
      const hammerLift = Math.max(0, hammerGroup.position.y - restPoiseY);
      camTargetLook.set(0.22, 1.34, -0.08);
      camTargetPos.set(
        0.16,
        1.94 + hammerLift * 0.22 - cameraImpactKick * 0.7,
        2.22 + hammerLift * 0.20 - cameraImpactKick * 0.5
      );
      heroSpotGoal.set(
        activeWorkpieceGroup.position.x,
        activeWorkpieceGroup.position.y + dims.visShaftLen * 0.55,
        activeWorkpieceGroup.position.z
      );
    } else if (st === STATE_IDS.STAGE_THREAD) {
      const dims = getVisualWorkpieceDims(p);
      const trackX = 1.44 + (1.0 - p.threadAxialProgress) * 0.28;
      camTargetLook.set(trackX, 1.30, -0.04);
      camTargetPos.set(
        trackX + 0.12,
        1.78 - p.threadBiteDepth * 0.12,
        1.92 - p.threadBiteDepth * 0.24
      );
      heroSpotGoal.set(
        LATHE_CHUCK_X + 0.10 + dims.visHeadHeight + dims.visShaftLen * 0.5,
        LATHE_AXIS_Y,
        LATHE_AXIS_Z
      );
    } else if (
      st === STATE_IDS.TERMINAL_BOLT_STANDARD ||
      st === STATE_IDS.TERMINAL_BOLT_MIRROR_HEAVY
    ) {
      camTargetLook.set(0.98, 1.44, -0.34);
      camTargetPos.set(0.88, 2.02, 2.42);
      heroSpotGoal.set(RACK_ORIGIN.x, RACK_ORIGIN.y + 0.12, RACK_ORIGIN.z);
    } else {
      camTargetLook.copy(scrapGroup.position);
      camTargetPos.set(
        scrapGroup.position.x + 0.16,
        scrapGroup.position.y + 0.60,
        scrapGroup.position.z + 1.62
      );
      heroSpotGoal.copy(scrapGroup.position);
    }

    cameraImpactKick = Math.max(0, cameraImpactKick - dt * 0.35);

    // 主役追従ピンポイントスポット（目標 + (0.55, 1.25, 0.95)）
    const spotSmooth = 1.0 - Math.exp(-dt * 8.0);
    heroWorkpieceSpot.target.position.lerp(heroSpotGoal, spotSmooth);
    heroWorkpieceSpot.position.set(
      heroWorkpieceSpot.target.position.x + 0.55,
      heroWorkpieceSpot.target.position.y + 1.25,
      heroWorkpieceSpot.target.position.z + 0.95
    );

    // 背景ドラッグによるオービット回転（左右袖壁の内側へ滑らかにクランプし壁裏抜け・虚空切れを防止）
    const offset = camTargetPos.clone().sub(camTargetLook);
    const radius = offset.length();
    const baseYaw = Math.atan2(offset.x, offset.z);
    const basePitch = Math.asin(clamp(offset.y / Math.max(0.01, radius), -0.85, 0.85));

    const finalYaw = baseYaw + userOrbitYaw;
    const finalPitch = clamp(basePitch + userOrbitPitch, 0.08, 1.05);

    const orbitedPos = new THREE.Vector3(
      clamp(
        camTargetLook.x + radius * Math.cos(finalPitch) * Math.sin(finalYaw),
        LEFT_WALL_X + 0.32,
        RIGHT_WALL_X - 0.32
      ),
      camTargetLook.y + radius * Math.sin(finalPitch) + Math.sin(elapsed * 0.7) * 0.004,
      Math.max(-1.65, camTargetLook.z + radius * Math.cos(finalPitch) * Math.cos(finalYaw))
    );

    const smooth = 1.0 - Math.exp(-dt * 5.2);
    camera.position.lerp(orbitedPos, smooth);
    camCurrentLook.lerp(camTargetLook, smooth);
    camera.lookAt(camCurrentLook);
  }

  function animate(now) {
    requestAnimationFrame(animate);
    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) * 0.001));
    lastFrameTime = now;
    const elapsed = now * 0.001;

    // 1. 工程ごとの物理時間更新
    if (fsm.stateId === STATE_IDS.STAGE_HEAT) {
      fsm.dispatch({ type: 'FURNACE_HEAT_STEP', dt });
    } else if (fsm.stateId === STATE_IDS.STAGE_FORGE) {
      fsm.dispatch({ type: 'COOL_STEP', dt });
    } else if (
      (fsm.stateId === STATE_IDS.TERMINAL_BOLT_STANDARD ||
        fsm.stateId === STATE_IDS.TERMINAL_BOLT_MIRROR_HEAVY) &&
      completionAutoFeedTimer > 0
    ) {
      completionAutoFeedTimer -= dt;
      if (completionAutoFeedTimer <= 0) {
        const res = fsm.dispatch({ type: 'FEED_NEXT_BAR' });
        handleDispatchResult(res, new THREE.Vector3(-2.0, RAW_BAR_Y, RAW_BAR_Z));
      }
    }

    // 2. 炉の赤熱脈動（2.6〜4.2）・ふいご呼吸・水面ゆらぎ・窓外煙突の宵煙たなびき
    const emberInt = fsm.elements.furnace.emberIntensity;
    const draft = fsm.elements.furnace.bellowsDraft;
    const normEmber = clamp((emberInt - 0.42) / 0.58, 0.0, 1.0);
    const flicker = 0.93 + Math.sin(elapsed * 11.3) * 0.045 + Math.cos(elapsed * 17.7) * 0.035;

    const targetEmissiveInt = (2.15 + normEmber * 1.55) * flicker;
    MATERIALS.MAT_GLOWING_EMBER.emissiveIntensity = targetEmissiveInt;
    for (const mCoke of emberLumpMaterials) {
      mCoke.emissiveIntensity = targetEmissiveInt;
    }
    forgeFireLight.intensity = (2.80 + normEmber * 1.35) * flicker;
    forgeCoreLight.intensity = (1.15 + normEmber * 0.90) * flicker;
    audio.setForgeIntensity(emberInt);

    const bellowsPump =
      draft > 0.02
        ? (0.5 + 0.5 * Math.sin(elapsed * (3.2 + draft * 3.6))) * draft
        : 0.06 * (0.5 + 0.5 * Math.sin(elapsed * 1.1));
    bellowsUpperLeafGroup.rotation.z = -0.04 - bellowsPump * 0.22;
    if (bellowsLeatherMesh) {
      bellowsLeatherMesh.scale.y = 0.92 + bellowsPump * 0.24;
    }

    texWater.map.offset.x = Math.sin(elapsed * 0.35) * 0.02;
    texWater.map.offset.y = Math.cos(elapsed * 0.28) * 0.02;
    texWater.bumpMap.offset.x = -Math.sin(elapsed * 0.45) * 0.025;

    for (const wisp of smokeWisps) {
      const ph = wisp.userData.phase;
      wisp.position.x = wisp.userData.baseX + Math.sin(elapsed * 0.42 + ph) * 0.14;
      wisp.position.y = wisp.userData.baseY + Math.cos(elapsed * 0.35 + ph) * 0.06;
    }

    // 3. 各ステーション治具とワークピースの3D姿勢同期
    const p = fsm.params;
    const st = fsm.stateId;
    const dims = getVisualWorkpieceDims(p);

    const bladeTargetX = RAW_BAR_ORIGIN_X + RAW_BAR_LEN * (0.12 + p.cutPosition * 0.78);
    sawCarriageGroup.position.x = lerp(sawCarriageGroup.position.x, bladeTargetX, 0.35);
    const cutDepthY = p.cutProgress * 0.086;
    const idleSawBob =
      st === STATE_IDS.STAGE_CUT && interaction.mode !== 'CUTTER'
        ? Math.sin(elapsed * 3.4) * 0.010
        : 0;
    sawCarriageGroup.position.y = RAW_BAR_Y + 0.130 - cutDepthY + idleSawBob;

    // ワークピースの熱放射＆切削面ラフネス更新（黒皮側は onBeforeCompile で常時 0.58 に保たれる）
    const glowIntensity = evaluateThermalGlow(p.heatAccumulated, thermalColorTmp);
    MATERIALS.MAT_ACTIVE_WORKPIECE.emissive.copy(thermalColorTmp);
    MATERIALS.MAT_ACTIVE_WORKPIECE.emissiveIntensity = glowIntensity;
    if (st === STATE_IDS.STAGE_THREAD) {
      MATERIALS.MAT_ACTIVE_WORKPIECE.roughness = clamp(p.surfaceRoughness * 0.65, 0.12, 0.28);
      MATERIALS.MAT_ACTIVE_WORKPIECE.metalness = 0.95;
    } else {
      MATERIALS.MAT_ACTIVE_WORKPIECE.roughness = clamp(0.34 - p.grainDensity * 0.12, 0.18, 0.36);
      MATERIALS.MAT_ACTIVE_WORKPIECE.metalness = 0.93;
    }

    workpieceAnvilAO.visible = false;
    if (st === STATE_IDS.STAGE_HEAT) {
      activeWorkpieceGroup.visible = true;
      const idleFloat =
        interaction.mode !== 'BILLET_MOVE' && p.inFurnaceRatio < 0.2
          ? Math.sin(elapsed * 3.2) * 0.012
          : 0;
      activeWorkpieceGroup.position.set(
        billetFreePos.x,
        billetFreePos.y + idleFloat,
        billetFreePos.z
      );
      activeWorkpieceGroup.rotation.set(0, 0, -Math.PI * 0.5);
    } else if (st === STATE_IDS.STAGE_FORGE) {
      activeWorkpieceGroup.visible = true;
      if (interaction.mode !== 'FORGED_DRAG' || interaction.totalPixelTravel <= 28) {
        activeWorkpieceGroup.position.set(ANVIL_POS.x, ANVIL_FACE_Y, ANVIL_POS.z);
        activeWorkpieceGroup.rotation.set(0, elapsed * 0.25, 0);
        workpieceAnvilAO.visible = true;
        workpieceAnvilAO.position.set(ANVIL_POS.x, ANVIL_FACE_Y + 0.002, ANVIL_POS.z);
        const aoSpan = dims.visShaftRadius * 3.4;
        workpieceAnvilAO.scale.set(aoSpan, 1, aoSpan);
      }
      if (interaction.mode !== 'HAMMER_SWING') {
        const poiseY =
          ANVIL_FACE_Y +
          (dims.visShaftLen + dims.visHeadHeight) +
          0.15 +
          Math.sin(elapsed * 3.6) * 0.018;
        hammerGroup.position.y = lerp(hammerGroup.position.y, poiseY, 0.18);
        hammerGroup.rotation.z = lerp(
          hammerGroup.rotation.z,
          -0.14 - Math.sin(elapsed * 3.6) * 0.05,
          0.18
        );
      }
    } else if (st === STATE_IDS.STAGE_THREAD) {
      activeWorkpieceGroup.visible = true;
      activeWorkpieceGroup.position.set(
        LATHE_CHUCK_X + 0.10 + dims.visHeadHeight + dims.visShaftLen,
        LATHE_AXIS_Y,
        LATHE_AXIS_Z
      );
      activeWorkpieceGroup.rotation.set(spindleGroup.rotation.x, 0, Math.PI * 0.5);

      if (interaction.mode !== 'THREAD_BIT') {
        carriageGroup.position.z = lerp(
          carriageGroup.position.z,
          LATHE_AXIS_Z + 0.29 + Math.sin(elapsed * 3.5) * 0.010,
          0.15
        );
      }
    }

    // 要素伝播1（3つ爪チャック径追従＆スピンドル＋親ねじ連動回転）
    const chuckState = fsm.elements.latheChuck;
    const jawRadial = Math.max(0.082, chuckState.jawApertureRadius * HERO_RADIAL_SCALE + 0.032);
    for (const jawMesh of chuckJaws) {
      jawMesh.position.y = lerp(jawMesh.position.y, jawRadial, 0.22);
    }
    if (chuckState.spindleRpm > 0) {
      const dRot = (chuckState.spindleRpm / 60) * Math.PI * 2.0 * dt;
      spindleGroup.rotation.x += dRot;
      if (leadscrewMesh) {
        leadscrewMesh.rotation.x -= dRot * 0.45;
      }
    }

    // 要素伝播2（切粉総質量による螺旋ばね圧縮沈み込み＆不規則切粉マウンド隆起）
    const trayComp = fsm.elements.brassChipTray.springCompression;
    const springScaleY = Math.max(0.38, 1.0 - trayComp * 0.56);
    const targetTrayY = BENCH_Y + 0.013 + SPRING_FREE_LEN * springScaleY;
    brassTrayGroup.position.y = lerp(brassTrayGroup.position.y, targetTrayY, 0.16);
    for (const sp of brassSprings) {
      sp.scale.y = lerp(sp.scale.y, springScaleY, 0.16);
    }
    const moundFill = clamp(fsm.accumulation.shavingsPile.totalMass / 2.6, 0, 1.18);
    if (moundFill > 0.02) {
      shavingsMoundMesh.visible = true;
      shavingsMoundMesh.scale.set(
        0.35 + moundFill * 0.68,
        0.20 + moundFill * 0.95,
        0.35 + moundFill * 0.68
      );
    }

    if (scrapGroup.visible && interaction.mode !== 'SCRAP_CLEAR') {
      scrapGroup.rotation.y = Math.sin(elapsed * 4.5) * 0.04;
    }

    // 4. 完成棚へ飛行中のボルトアニメーション
    for (const boltObj of completedBoltMeshesGroup.children) {
      if (boltObj.userData.flyT < 1.0) {
        boltObj.userData.flyT = Math.min(1.0, boltObj.userData.flyT + dt * 1.9);
        const t = boltObj.userData.flyT;
        const ease = 1 - Math.pow(1 - t, 3);
        boltObj.position.lerpVectors(boltObj.userData.startPos, boltObj.userData.targetPos, ease);
        boltObj.position.y += Math.sin(t * Math.PI) * 0.28;
      }
    }

    // 5. 永続堆積する切粉群（3種 InstancedMesh）の物理落下更新
    let dustDirty = false;
    let scaleDirty = false;
    let coilDirty = false;
    for (let i = activeShavingParticles.length - 1; i >= 0; i--) {
      const pt = activeShavingParticles[i];
      pt.vel.y -= 4.8 * dt;
      pt.pos.addScaledVector(pt.vel, dt);
      pt.rot.x += pt.rotVel.x * dt;
      pt.rot.y += pt.rotVel.y * dt;
      pt.rot.z += pt.rotVel.z * dt;

      if (pt.pos.y <= pt.floorY) {
        pt.pos.y = pt.floorY;
        pt.settled = true;
        pt.rot.x *= 0.25;
      }

      matrixDummy.position.copy(pt.pos);
      matrixDummy.rotation.copy(pt.rot);
      matrixDummy.scale.setScalar(pt.scale);
      matrixDummy.updateMatrix();
      pt.mesh.setMatrixAt(pt.index, matrixDummy.matrix);

      if (pt.mesh === cutDustInstanced) dustDirty = true;
      else if (pt.mesh === forgeScaleInstanced) scaleDirty = true;
      else coilDirty = true;

      if (pt.settled) {
        activeShavingParticles.splice(i, 1);
      }
    }
    if (dustDirty) cutDustInstanced.instanceMatrix.needsUpdate = true;
    if (scaleDirty) forgeScaleInstanced.instanceMatrix.needsUpdate = true;
    if (coilDirty) threadCoilsInstanced.instanceMatrix.needsUpdate = true;

    // 6. 涙滴スピンドル火花パーティクル更新（進行方向へベクトル整列）
    for (let i = 0; i < MAX_SPARKS; i++) {
      const sp = sparkPool[i];
      if (sp.life > 0) {
        sp.life -= dt;
        sp.vel.y -= 5.2 * dt;
        sp.pos.addScaledVector(sp.vel, dt);
        const s = Math.max(0.25, sp.life * 4.2);
        const speedStretch = clamp(sp.vel.length() * 0.65, 0.8, 2.2);
        matrixDummy.position.copy(sp.pos);
        sparkLookTarget.copy(sp.pos).add(sp.vel);
        matrixDummy.lookAt(sparkLookTarget);
        matrixDummy.scale.set(s, s, s * speedStretch);
      } else {
        matrixDummy.position.set(0, -20, 0);
        matrixDummy.rotation.set(0, 0, 0);
        matrixDummy.scale.setScalar(0.001);
      }
      matrixDummy.updateMatrix();
      sparksInstanced.setMatrixAt(i, matrixDummy.matrix);
    }
    sparksInstanced.instanceMatrix.needsUpdate = true;

    // 7. カメラフレーミング・主役スポット追従・レンダリング
    updateCameraRigAndHeroSpot(dt, elapsed);
    renderer.render(scene, camera);
  }

  function handleResize() {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    updateCameraRigAndHeroSpot(10.0, 0.0);
    renderer.render(scene, camera);
  }

  window.addEventListener('resize', handleResize);
  syncRawBarGeometry();
  // 初回フレームを即時描画し開始1フレーム目からパノラマ全体構図を表示
  updateCameraRigAndHeroSpot(10.0, 0.0);
  camera.position.copy(camTargetPos);
  camCurrentLook.copy(camTargetLook);
  camera.lookAt(camCurrentLook);
  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}

if (document.readyState === 'complete') {
  initWorkshopApp();
} else {
  window.addEventListener('load', initWorkshopApp);
}

/* ============================================================================
 * 【完了条件1】物理整合マテリアル＆プロシージャルPBRマップ対応表（二重乗算解消・anisotropy=8）
 * ----------------------------------------------------------------------------
 * - MAT_AGED_PLASTER(_VC)      : 古漆喰・石灰モルタル壁 (1024x1024 repeat 2x2, metalness 0.00, 実効roughness 0.88..0.99, env 0.03)
 * - MAT_STONE_DADO(_VC)        : 乱石積み・切石腰壁 (1024x1024 repeat 2x1, metalness 0.00, 実効roughness 0.83..0.98, env 0.04)
 * - MAT_KILN_BRICK(_WEATHERED) : イングリッシュボンド耐火レンガ (1024x1024, metalness 0.00, 実効roughness 0.81..0.97, 炉裏チムニー限定)
 * - MAT_WOVEN_CLOTH            : 厚手オリーブ帆布 (512x512 repeat 2x2, metalness 0.00, 実効roughness 0.77..0.99, env 0.02)
 * - MAT_GROUND_COBBLE          : 乾いた煤土と石畳床 (1024x1024 repeat 3x3, metalness 0.00, 実効roughness 0.80..1.00, env 0.05)
 * - MAT_OAK_WORKBENCH          : 無塗装古材オーク作業台・梁・丸太切り株 (1024x1024, metalness 0.00, 実効roughness 0.73..0.97, env 0.06)
 * - MAT_OAK_HANDLE_DARK        : 手脂で磨かれた堅木柄・検査台 (1024x1024, metalness 0.00, 実効roughness 0.59..0.72, env 0.12)
 * - MAT_LEATHER_BELLOWS        : 経年オイルドレザーふいご・エプロン・防振座面 (512x512, metalness 0.00, 実効roughness 0.53..0.84)
 * - MAT_CAST_IRON_ROUGH        : 砂型鋳鉄設備群 (512x512 repeat 2x2, metalness 0.82, 実効roughness 0.66..0.85, env 0.46)
 * - MAT_FORGED_IRON            : 黒皮鍛造鉄・ヤットコ・タガ帯・金具 (512x512, metalness 0.88, 実効roughness 0.49..0.68, env 0.74)
 * - MAT_MACHINED_BRASS         : 削り出し真鍮・ノギス・油差し・面取りベゼル (512x512, metalness 0.93, 実効roughness 0.25..0.64)
 * - MAT_POLISHED_STEEL_WAYS    : 精密研削鋼・金床天面・28山鋸刃 (512x512, metalness 0.96, 実効roughness 0.14..0.19, env 1.42)
 * - MAT_RAW_STEEL_BAR / ACTIVE : onBeforeCompile 頂点輝度分離（黒皮 roughness 0.58 vs 切削ねじ山・Vノッチ白銀 0.10..0.22）
 * - MAT_WINDOW_GLASS / OIL / WATER : 煤結露曇りガラス6区画・2層透過琥珀切削油瓶2本・樽底と沈殿物が透ける焼き入れ水桶(opacity 0.74)
 *
 * ============================================================================
 * 【インタラクティブ実装の完了条件 2・3・4】2段階状態伝播ルール（2系統）および
 * 有効入力範囲内の3つの具体的入力値による排他的到達状態遷移対応表
 * （js/processTable.js 無変更・window.__verifyInteractiveStates() にて自動アサーション検証済み）
 * ----------------------------------------------------------------------------
 * ■ 2段階以上の要素間状態伝播ルール（2系統）：
 *   - 系統1: 炉 ForgeFurnace (ACTIVE_BLAST_HEATING) → 素体 BilletWorkpiece (AUSTENITE_PLASTIC → FORGED_HEX_READY & clampedRadius)
 *            → 旋盤三つ爪チャック LatheThreeJawChuck (clampedRadius参照で3爪径追従把持・CHUCK_ENGAGED_SPINNING回転起動)
 *   - 系統2: バイト台 ThreadingToolCarriage (CUTTING_ENGAGED) → 切粉蓄積 shavingsPile (コイル放出・totalMass増加)
 *            → 実螺旋ばね支え真鍮受け皿 SpringBrassChipTray (ばね圧縮沈下・TRAY_LIGHT → TRAY_WEIGHTED → TRAY_BRIMMING溢れ遷移)
 *
 * ■ 3件の具体的入力値・発火条件式・到達状態ID・発生する構造変化の対応関係：
 * [対応1: 低域切り込み入力 → 標準ボルト成立]
 *   - 具体的入力値 : biteDepth = 0.25 (UI有効範囲[0.0, 1.0]の浅切り域), feedVelocity = 0.40, axialDelta = 0.22×5
 *   - 発火条件式   : p.threadAxialProgress >= 0.92 && p.threadBiteAvg >= 0.18 && p.threadBiteAvg <= 0.84 && !(p.forgeImpulseTotal >= 0.78 && p.threadBiteAvg >= 0.42 && p.threadFeedVelocityPeak <= 0.58)
 *   - 到達状態ID   : TERMINAL_BOLT_STANDARD（目標成立状態）
 *   - 構造変化     : 中溝螺旋実メッシュ＋サテン鋼光沢ボルトが生成され完成棚へ1本格納(completedBolts+1)、次操作は FEED_NEXT_BAR
 *
 * [対応2: 中央深切り・滑らか送り入力 → 重厚鏡面ボルト成立]
 *   - 具体的入力値 : biteDepth = 0.56 (UI有効範囲[0.0, 1.0]の中央深切り域), feedVelocity = 0.34, axialDelta = 0.22×5 (forgeImpulseTotal >= 0.78)
 *   - 発火条件式   : p.threadAxialProgress >= 0.92 && p.forgeImpulseTotal >= 0.78 && p.threadBiteAvg >= 0.42 && p.threadBiteAvg <= 0.84 && p.threadFeedVelocityPeak <= 0.58
 *   - 到達状態ID   : TERMINAL_BOLT_MIRROR_HEAVY（目標成立状態）
 *   - 構造変化     : 太軸・大六角頭・深溝螺旋実メッシュ＋鏡面高反射(roughness<=0.13)重厚ボルトが完成棚へ1本格納、大径切粉大量堆積、次操作は FEED_NEXT_BAR
 *
 * [対応3: 最大域過負荷切り込み入力 → 自動補正なしの軸せん断破綻]
 *   - 具体的入力値 : biteDepth = 0.93 (UI有効範囲[0.0, 1.0]の最大過負荷域), feedVelocity = 0.45, axialDelta = 0.15
 *   - 発火条件式   : input.type === 'THREAD_CUT_DRAG' && (input.biteDepth > 0.84 || (input.biteDepth > 0.35 && input.feedVelocity > 0.92))
 *   - 到達状態ID   : TERMINAL_FAIL_THREAD_SHEAR（目標不成立・過負荷破綻状態、自動補正なし）
 *   - 構造変化     : ボルト軸がねじりせん断破断して真鍮受け皿上に噛み込み落下(scrapGroup表示)、旋盤主軸緊急停止(spindleRpm=0)、完成棚は増えず次操作は CLEAR_SCRAP（破断片排除）のみに制限
 * ============================================================================ */
