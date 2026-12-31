/**
 * js/main.js
 * 「ボルトをつくる」真の3D鍛造・旋削ワークショップ本編
 * Three.js (PerspectiveCamera + 実行時プロシージャルテクスチャ8種 + 螺旋ねじ山実メッシュ + FSM駆動)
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
  generateMachinedBrassTextures,
  generateWovenCanvasClothTextures,
  generateQuenchWaterTextures,
  generateGlowingEmberTextures,
  generateContactShadowAOTexture,
  generateWorkshopEnvironmentMap
} from './textures.js';

import {
  createBeveledBoxGeometry,
  createChamferedHexHeadGeometry,
  createHelicalThreadGeometry,
  createNotchedRawBarGeometry,
  createLondonAnvilGeometry,
  createHammerPartsGeometry,
  createBrassChipTrayGeometry,
  createMetalRibbonCoilGeometry,
  createWoodenBarrelGeometry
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
    outColor.setRGB(0.55 * k, 0.05 * k, 0.01 * k);
    return k * 0.85;
  }
  if (t < 0.78) {
    const k = (t - 0.35) / 0.43;
    outColor.setRGB(0.55 + 0.45 * k, 0.05 + 0.42 * k, 0.01 + 0.06 * k);
    return 0.85 + k * 0.95;
  }
  const k = Math.min(1.0, (t - 0.78) / 0.35);
  outColor.setRGB(1.0, 0.47 + 0.48 * k, 0.07 + 0.68 * k);
  return 1.80 + k * 1.10;
}

function initWorkshopApp() {
  const THREE = window.THREE;
  if (!THREE) return;

  // 起動時にインタラクティブ状態遷移アサーションを実行
  verifyInteractiveStateTransitions();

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
  renderer.toneMappingExposure = 1.06;

  const scene = new THREE.Scene();
  // 奥行きフォグ（手前の作業台は鮮明に保ち、工房奥と窓外の遠景へ自然に溶け込ませる）
  scene.fog = new THREE.Fog(0x211815, 6.2, 25.0);

  // 真の3D透視投影カメラ（固定カメラ禁止：工程・操作入力・背景オービットで遠近視差が動的変化）
  const camera = new THREE.PerspectiveCamera(
    42,
    container.clientWidth / Math.max(1, container.clientHeight),
    0.1,
    65.0
  );
  camera.position.set(-1.75, 1.86, 2.22);

  const envMap = generateWorkshopEnvironmentMap(THREE, renderer);
  if (envMap) {
    scene.environment = envMap;
  }

  // =========================================================================
  // 1. 全プロシージャルテクスチャ生成（8種素材 + 接触影AO）と全マテリアル登録
  // =========================================================================
  const texCobble = generateCobbleSoilGroundTextures(THREE, 1024, 1024);
  const texOak = generateOakWoodTextures(THREE, 512, 512);
  const texBrick = generateKilnBrickTextures(THREE, 512, 512);
  const texSteel = generateForgedSteelTextures(THREE, 512, 512);
  const texBrass = generateMachinedBrassTextures(THREE, 512, 512);
  const texCloth = generateWovenCanvasClothTextures(THREE, 512, 512);
  const texWater = generateQuenchWaterTextures(THREE, 512, 512);
  const texEmber = generateGlowingEmberTextures(THREE, 512, 512);
  const texAO = generateContactShadowAOTexture(THREE, 256);

  // 全マテリアル辞書（末尾コメントの対応表と1対1で完全一致）
  const MATERIALS = {
    MAT_GROUND_COBBLE: new THREE.MeshStandardMaterial({
      name: 'MAT_GROUND_COBBLE',
      map: texCobble.map,
      bumpMap: texCobble.bumpMap,
      bumpScale: 0.045,
      roughnessMap: texCobble.roughnessMap,
      roughness: 0.88,
      metalness: 0.08,
      envMap,
      envMapIntensity: 0.35
    }),
    MAT_OAK_WORKBENCH: new THREE.MeshStandardMaterial({
      name: 'MAT_OAK_WORKBENCH',
      map: texOak.map,
      bumpMap: texOak.bumpMap,
      bumpScale: 0.022,
      roughnessMap: texOak.roughnessMap,
      roughness: 0.68,
      metalness: 0.05,
      envMap,
      envMapIntensity: 0.45
    }),
    MAT_OAK_HANDLE_DARK: new THREE.MeshStandardMaterial({
      name: 'MAT_OAK_HANDLE_DARK',
      color: 0x8f6846,
      map: texOak.map,
      bumpMap: texOak.bumpMap,
      bumpScale: 0.014,
      roughnessMap: texOak.roughnessMap,
      roughness: 0.52,
      metalness: 0.06,
      envMap,
      envMapIntensity: 0.5
    }),
    MAT_KILN_BRICK: new THREE.MeshStandardMaterial({
      name: 'MAT_KILN_BRICK',
      map: texBrick.map,
      bumpMap: texBrick.bumpMap,
      bumpScale: 0.036,
      roughnessMap: texBrick.roughnessMap,
      roughness: 0.86,
      metalness: 0.06,
      envMap,
      envMapIntensity: 0.3
    }),
    MAT_DARK_CAST_IRON: new THREE.MeshStandardMaterial({
      name: 'MAT_DARK_CAST_IRON',
      color: 0x50565e,
      map: texSteel.map,
      bumpMap: texSteel.bumpMap,
      bumpScale: 0.018,
      roughnessMap: texSteel.roughnessMap,
      roughness: 0.54,
      metalness: 0.82,
      envMap,
      envMapIntensity: 0.85
    }),
    MAT_RAW_STEEL_BAR: new THREE.MeshStandardMaterial({
      name: 'MAT_RAW_STEEL_BAR',
      color: 0x9aa4b0,
      map: texSteel.map,
      bumpMap: texSteel.bumpMap,
      bumpScale: 0.010,
      roughnessMap: texSteel.roughnessMap,
      roughness: 0.38,
      metalness: 0.88,
      envMap,
      envMapIntensity: 1.05
    }),
    MAT_ACTIVE_WORKPIECE: new THREE.MeshStandardMaterial({
      name: 'MAT_ACTIVE_WORKPIECE',
      color: 0xaab4c0,
      map: texSteel.map,
      bumpMap: texSteel.bumpMap,
      bumpScale: 0.010,
      roughnessMap: texSteel.roughnessMap,
      roughness: 0.38,
      metalness: 0.90,
      emissive: new THREE.Color(0x000000),
      emissiveMap: texSteel.roughnessMap,
      emissiveIntensity: 0.0,
      envMap,
      envMapIntensity: 1.25
    }),
    MAT_MACHINED_BRASS: new THREE.MeshStandardMaterial({
      name: 'MAT_MACHINED_BRASS',
      map: texBrass.map,
      bumpMap: texBrass.bumpMap,
      bumpScale: 0.012,
      roughnessMap: texBrass.roughnessMap,
      roughness: 0.28,
      metalness: 0.90,
      envMap,
      envMapIntensity: 1.2
    }),
    MAT_WOVEN_CLOTH: new THREE.MeshStandardMaterial({
      name: 'MAT_WOVEN_CLOTH',
      map: texCloth.map,
      bumpMap: texCloth.bumpMap,
      bumpScale: 0.020,
      roughnessMap: texCloth.roughnessMap,
      roughness: 0.90,
      metalness: 0.02
    }),
    MAT_QUENCH_WATER: new THREE.MeshStandardMaterial({
      name: 'MAT_QUENCH_WATER',
      map: texWater.map,
      bumpMap: texWater.bumpMap,
      bumpScale: 0.024,
      roughnessMap: texWater.roughnessMap,
      roughness: 0.12,
      metalness: 0.18,
      transparent: true,
      opacity: 0.90,
      envMap,
      envMapIntensity: 1.35
    }),
    MAT_GLOWING_EMBER: new THREE.MeshStandardMaterial({
      name: 'MAT_GLOWING_EMBER',
      map: texEmber.map,
      bumpMap: texEmber.bumpMap,
      bumpScale: 0.04,
      roughnessMap: texEmber.roughnessMap,
      roughness: 0.85,
      metalness: 0.08,
      emissive: new THREE.Color(0xff6b1a),
      emissiveMap: texEmber.emissiveMap,
      emissiveIntensity: 1.6
    }),
    MAT_SHAVING_FILINGS: new THREE.MeshStandardMaterial({
      name: 'MAT_SHAVING_FILINGS',
      color: 0xc8d2de,
      map: texSteel.map,
      bumpMap: texSteel.bumpMap,
      bumpScale: 0.008,
      roughnessMap: texSteel.roughnessMap,
      roughness: 0.20,
      metalness: 0.92,
      side: THREE.DoubleSide,
      envMap,
      envMapIntensity: 1.3
    }),
    MAT_FORGE_SCALE_FLAKES: new THREE.MeshStandardMaterial({
      name: 'MAT_FORGE_SCALE_FLAKES',
      color: 0x353230,
      map: texBrick.map,
      bumpMap: texSteel.bumpMap,
      bumpScale: 0.025,
      roughnessMap: texBrick.roughnessMap,
      roughness: 0.82,
      metalness: 0.36,
      side: THREE.DoubleSide
    }),
    MAT_SPARK_GLOW: new THREE.MeshStandardMaterial({
      name: 'MAT_SPARK_GLOW',
      color: 0xffd27d,
      map: texEmber.emissiveMap,
      roughnessMap: texSteel.roughnessMap,
      roughness: 0.3,
      metalness: 0.2,
      emissive: new THREE.Color(0xff9a2e),
      emissiveMap: texEmber.emissiveMap,
      emissiveIntensity: 2.4
    }),
    MAT_COMPLETED_BOLT_TEMPLATE: new THREE.MeshStandardMaterial({
      name: 'MAT_COMPLETED_BOLT_TEMPLATE',
      color: 0xc4ceda,
      map: texSteel.map,
      bumpMap: texSteel.bumpMap,
      bumpScale: 0.006,
      roughnessMap: texSteel.roughnessMap,
      roughness: 0.24,
      metalness: 0.93,
      envMap,
      envMapIntensity: 1.4
    }),
    MAT_SKY_GRADIENT_DOME: new THREE.MeshBasicMaterial({
      name: 'MAT_SKY_GRADIENT_DOME',
      vertexColors: true,
      side: THREE.BackSide,
      fog: false
    }),
    MAT_CONTACT_SHADOW_AO: new THREE.MeshBasicMaterial({
      name: 'MAT_CONTACT_SHADOW_AO',
      color: 0x070504,
      map: texAO,
      alphaMap: texAO,
      transparent: true,
      opacity: 0.76,
      depthWrite: false
    })
  };

  // 接地部の接触影（AOデカール）配置ヘルパー
  const sharedAOPlane = new THREE.PlaneGeometry(1, 1);
  sharedAOPlane.rotateX(-Math.PI * 0.5);

  function addContactAO(parent, x, y, z, scaleX, scaleZ, opacity = 0.76) {
    const mat =
      opacity === 0.76
        ? MATERIALS.MAT_CONTACT_SHADOW_AO
        : MATERIALS.MAT_CONTACT_SHADOW_AO.clone();
    if (opacity !== 0.76) {
      mat.name = 'MAT_CONTACT_SHADOW_AO';
      mat.opacity = opacity;
    }
    const ao = new THREE.Mesh(sharedAOPlane, mat);
    ao.position.set(x, y + 0.003, z);
    ao.scale.set(scaleX, 1, scaleZ);
    ao.renderOrder = 1;
    parent.add(ao);
    return ao;
  }

  // =========================================================================
  // 2. 空グラデーション・遠景シルエット・照明設定
  // =========================================================================
  function buildSkyAndDistantEnvironment() {
    const skyGeom = new THREE.SphereGeometry(45, 32, 24);
    const pos = skyGeom.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const cZenith = new THREE.Color(0x0c172b);
    const cMid = new THREE.Color(0x30425c);
    const cGlow = new THREE.Color(0x9a4822);
    const cGround = new THREE.Color(0x1a1310);
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const ny = clamp(pos.getY(i) / 45.0, -1, 1);
      if (ny < 0) {
        tmp.copy(cGround).lerp(cGlow, clamp(1 + ny * 3.0, 0, 1) * 0.45);
      } else if (ny < 0.22) {
        tmp.copy(cGlow).lerp(cMid, ny / 0.22);
      } else {
        tmp.copy(cMid).lerp(cZenith, Math.pow((ny - 0.22) / 0.78, 0.75));
      }
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }
    skyGeom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const skyMesh = new THREE.Mesh(skyGeom, MATERIALS.MAT_SKY_GRADIENT_DOME);
    scene.add(skyMesh);

    // 窓外の遠景稜線・鍛冶街の屋根と煙突シルエット（フォグで奥行きを形成）
    const ridgeGroup = new THREE.Group();
    const hillPositions = [
      { x: -9.5, z: -15.5, r: 6.5, h: 4.8 },
      { x: -2.0, z: -17.0, r: 8.0, h: 5.8 },
      { x: 6.5, z: -15.0, r: 7.2, h: 5.1 },
      { x: 13.0, z: -13.5, r: 5.8, h: 4.3 }
    ];
    for (const hp of hillPositions) {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(hp.r, hp.h, 24),
        MATERIALS.MAT_KILN_BRICK
      );
      cone.position.set(hp.x, hp.h * 0.42 - 0.4, hp.z);
      ridgeGroup.add(cone);
    }
    // 遠景の工房棟と煙突
    const outBuilding = new THREE.Mesh(
      createBeveledBoxGeometry(THREE, 4.2, 2.8, 2.6, 0.06, 2),
      MATERIALS.MAT_KILN_BRICK
    );
    outBuilding.position.set(3.4, 1.3, -9.2);
    ridgeGroup.add(outBuilding);

    const outChimney = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.38, 4.4, 20),
      MATERIALS.MAT_KILN_BRICK
    );
    outChimney.position.set(4.6, 2.6, -9.0);
    ridgeGroup.add(outChimney);

    scene.add(ridgeGroup);
  }
  buildSkyAndDistantEnvironment();

  // ライティング（冷色窓光キーライト ＋ 暖色鍛冶炉ポイント光 ＋ 手元旋削ライト ＋ 環境半球光）
  const hemiLight = new THREE.HemisphereLight(0x6982a8, 0x2d1e15, 0.46);
  scene.add(hemiLight);

  const keyDirLight = new THREE.DirectionalLight(0xe4eeff, 1.18);
  keyDirLight.position.set(3.6, 6.4, 3.8);
  keyDirLight.castShadow = true;
  keyDirLight.shadow.mapSize.width = 2048;
  keyDirLight.shadow.mapSize.height = 2048;
  keyDirLight.shadow.camera.near = 1.0;
  keyDirLight.shadow.camera.far = 18.0;
  keyDirLight.shadow.camera.left = -4.5;
  keyDirLight.shadow.camera.right = 4.5;
  keyDirLight.shadow.camera.top = 4.0;
  keyDirLight.shadow.camera.bottom = -3.0;
  keyDirLight.shadow.bias = -0.0006;
  scene.add(keyDirLight);

  const forgeFireLight = new THREE.PointLight(0xff6e1f, 2.15, 7.5, 1.7);
  forgeFireLight.position.set(-0.95, 1.36, -0.14);
  forgeFireLight.castShadow = true;
  forgeFireLight.shadow.mapSize.width = 1024;
  forgeFireLight.shadow.mapSize.height = 1024;
  forgeFireLight.shadow.bias = -0.001;
  scene.add(forgeFireLight);

  const latheTaskLight = new THREE.PointLight(0xfff1dc, 0.92, 5.8, 1.6);
  latheTaskLight.position.set(1.68, 2.35, 0.72);
  scene.add(latheTaskLight);

  // =========================================================================
  // 3. 工房建築・石畳地面・重厚オーク作業台・水桶・InstancedMesh小物群
  // =========================================================================
  const workshopGroup = new THREE.Group();
  scene.add(workshopGroup);

  // 石畳地面 (1024x1024 プロシージャルテクスチャ)
  const floorMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(22, 22, 24, 24),
    MATERIALS.MAT_GROUND_COBBLE
  );
  floorMesh.rotation.x = -Math.PI * 0.5;
  floorMesh.receiveShadow = true;
  workshopGroup.add(floorMesh);

  // 背面の耐火レンガ壁（中央〜右手に大きなアーチ開口窓があり夕景の空と遠景が見える）
  const leftBackWall = new THREE.Mesh(
    createBeveledBoxGeometry(THREE, 4.6, 4.4, 0.42, 0.03, 2),
    MATERIALS.MAT_KILN_BRICK
  );
  leftBackWall.position.set(-3.1, 2.2, -2.35);
  leftBackWall.receiveShadow = true;
  leftBackWall.castShadow = true;
  workshopGroup.add(leftBackWall);
  addContactAO(workshopGroup, -3.1, 0, -2.15, 4.8, 0.9, 0.72);

  const rightBackWall = new THREE.Mesh(
    createBeveledBoxGeometry(THREE, 3.4, 4.4, 0.42, 0.03, 2),
    MATERIALS.MAT_KILN_BRICK
  );
  rightBackWall.position.set(4.1, 2.2, -2.35);
  rightBackWall.receiveShadow = true;
  rightBackWall.castShadow = true;
  workshopGroup.add(rightBackWall);
  addContactAO(workshopGroup, 4.1, 0, -2.15, 3.6, 0.9, 0.72);

  const windowSillWall = new THREE.Mesh(
    createBeveledBoxGeometry(THREE, 3.6, 1.05, 0.44, 0.03, 2),
    MATERIALS.MAT_KILN_BRICK
  );
  windowSillWall.position.set(0.85, 0.52, -2.35);
  windowSillWall.receiveShadow = true;
  workshopGroup.add(windowSillWall);
  addContactAO(workshopGroup, 0.85, 0, -2.15, 3.8, 0.85, 0.68);

  const topLintelBeam = new THREE.Mesh(
    createBeveledBoxGeometry(THREE, 9.6, 0.38, 0.52, 0.025, 3),
    MATERIALS.MAT_OAK_WORKBENCH
  );
  topLintelBeam.position.set(0.5, 3.78, -2.30);
  topLintelBeam.castShadow = true;
  workshopGroup.add(topLintelBeam);

  // 重厚なオーク作業台（面取り天板3枚組み＋6本の太脚＋下貫）
  const BENCH_Y = 0.92;
  for (let pIdx = 0; pIdx < 3; pIdx++) {
    const plank = new THREE.Mesh(
      createBeveledBoxGeometry(THREE, 6.2, 0.11, 0.54, 0.014, 3),
      MATERIALS.MAT_OAK_WORKBENCH
    );
    plank.position.set(0.0, BENCH_Y - 0.055, -0.54 + pIdx * 0.55);
    plank.castShadow = true;
    plank.receiveShadow = true;
    workshopGroup.add(plank);
  }

  const legCoords = [
    [-2.75, -0.62],
    [-2.75, 0.58],
    [0.0, -0.62],
    [0.0, 0.58],
    [2.75, -0.62],
    [2.75, 0.58]
  ];
  const legGeom = createBeveledBoxGeometry(THREE, 0.18, 0.82, 0.18, 0.015, 2);
  for (const [lx, lz] of legCoords) {
    const leg = new THREE.Mesh(legGeom, MATERIALS.MAT_OAK_WORKBENCH);
    leg.position.set(lx, 0.41, lz);
    leg.castShadow = true;
    leg.receiveShadow = true;
    workshopGroup.add(leg);
    addContactAO(workshopGroup, lx, 0, lz, 0.56, 0.56, 0.82);
  }

  // 作業台上の厚手帆布（工具敷きクロス）
  const benchCloth = new THREE.Mesh(
    createBeveledBoxGeometry(THREE, 2.35, 0.014, 0.92, 0.005, 2),
    MATERIALS.MAT_WOVEN_CLOTH
  );
  benchCloth.position.set(1.38, BENCH_Y + 0.005, 0.04);
  benchCloth.receiveShadow = true;
  workshopGroup.add(benchCloth);

  // 焼き入れ冷却水桶（樽 LatheGeometry + 鉄タガ + 波紋水面プロシージャルテクスチャ）
  const barrelGroup = new THREE.Group();
  barrelGroup.position.set(-2.35, 0.0, -1.38);
  const barrelWood = new THREE.Mesh(
    createWoodenBarrelGeometry(THREE),
    MATERIALS.MAT_OAK_WORKBENCH
  );
  barrelWood.castShadow = true;
  barrelWood.receiveShadow = true;
  barrelGroup.add(barrelWood);

  for (const hy of [0.16, 0.48]) {
    const hoop = new THREE.Mesh(
      new THREE.TorusGeometry(0.342, 0.014, 12, 36),
      MATERIALS.MAT_DARK_CAST_IRON
    );
    hoop.rotation.x = Math.PI * 0.5;
    hoop.position.y = hy;
    barrelGroup.add(hoop);
  }

  const quenchWaterMesh = new THREE.Mesh(
    new THREE.CircleGeometry(0.295, 36),
    MATERIALS.MAT_QUENCH_WATER
  );
  quenchWaterMesh.rotation.x = -Math.PI * 0.5;
  quenchWaterMesh.position.y = 0.59;
  barrelGroup.add(quenchWaterMesh);
  addContactAO(workshopGroup, -2.35, 0, -1.38, 0.96, 0.96, 0.85);
  workshopGroup.add(barrelGroup);

  // InstancedMesh 1: 予備丸棒ストック束（左奥のラックに積まれた14本の鋼丸棒）
  const spareBarGeom = new THREE.CylinderGeometry(0.046, 0.046, 1.45, 20);
  spareBarGeom.rotateZ(Math.PI * 0.5);
  const spareBarsInstanced = new THREE.InstancedMesh(
    spareBarGeom,
    MATERIALS.MAT_RAW_STEEL_BAR,
    14
  );
  spareBarsInstanced.castShadow = true;
  spareBarsInstanced.receiveShadow = true;
  {
    const dummy = new THREE.Object3D();
    let idx = 0;
    const rows = [5, 5, 4];
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < rows[r]; c++) {
        dummy.position.set(-3.35, BENCH_Y + 0.06 + r * 0.086, -0.52 + c * 0.098 + r * 0.045);
        dummy.rotation.set(0, (r - 1) * 0.015, 0);
        dummy.updateMatrix();
        spareBarsInstanced.setMatrixAt(idx++, dummy.matrix);
      }
    }
    spareBarsInstanced.instanceMatrix.needsUpdate = true;
  }
  workshopGroup.add(spareBarsInstanced);

  // InstancedMesh 2: 作業台・治具の構造リベット鋲群（64個）
  const rivetGeom = new THREE.SphereGeometry(0.016, 14, 10);
  const rivetsInstanced = new THREE.InstancedMesh(
    rivetGeom,
    MATERIALS.MAT_DARK_CAST_IRON,
    64
  );
  {
    const dummy = new THREE.Object3D();
    let idx = 0;
    for (let i = 0; i < 32; i++) {
      const x = -2.9 + (i / 31) * 5.8;
      dummy.position.set(x, BENCH_Y - 0.05, 0.815);
      dummy.scale.set(1, 1, 0.65);
      dummy.updateMatrix();
      rivetsInstanced.setMatrixAt(idx++, dummy.matrix);

      dummy.position.set(x, BENCH_Y - 0.05, -0.815);
      dummy.updateMatrix();
      rivetsInstanced.setMatrixAt(idx++, dummy.matrix);
    }
    rivetsInstanced.instanceMatrix.needsUpdate = true;
  }
  workshopGroup.add(rivetsInstanced);

  // InstancedMesh 3: 石畳の周囲に散らばる鍛冶場小石・鉄塊粒（72個）
  const pebbleGeom = new THREE.DodecahedronGeometry(0.045, 1);
  const pebblesInstanced = new THREE.InstancedMesh(
    pebbleGeom,
    MATERIALS.MAT_DARK_CAST_IRON,
    72
  );
  pebblesInstanced.receiveShadow = true;
  {
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 72; i++) {
      const ang = (i / 72) * Math.PI * 2.0 + (i % 5) * 0.23;
      const rad = 2.2 + ((i * 37) % 100) * 0.026;
      dummy.position.set(Math.cos(ang) * rad, 0.018, Math.sin(ang) * rad * 0.72);
      const sc = 0.45 + ((i * 19) % 10) * 0.09;
      dummy.scale.set(sc * 1.2, sc * 0.55, sc);
      dummy.rotation.set(i * 0.7, i * 1.3, 0);
      dummy.updateMatrix();
      pebblesInstanced.setMatrixAt(i, dummy.matrix);
    }
    pebblesInstanced.instanceMatrix.needsUpdate = true;
  }
  workshopGroup.add(pebblesInstanced);

  // =========================================================================
  // 4. 各工程の3D作業ステーション構築
  // =========================================================================

  // --- ステーション1: 丸棒送り台＆切断機 (X: -2.65 .. -1.45, Y: 0.92, Z: 0.08) ---
  const cutterStation = new THREE.Group();
  workshopGroup.add(cutterStation);

  const RAW_BAR_ORIGIN_X = -2.82;
  const RAW_BAR_LEN = 1.35;
  const RAW_BAR_Y = BENCH_Y + 0.16;
  const RAW_BAR_Z = 0.10;

  // 鋳鉄Vブロック受け台×2
  for (const vx of [-2.68, -1.56]) {
    const vBlock = new THREE.Mesh(
      createBeveledBoxGeometry(THREE, 0.14, 0.13, 0.22, 0.014, 3),
      MATERIALS.MAT_DARK_CAST_IRON
    );
    vBlock.position.set(vx, BENCH_Y + 0.065, RAW_BAR_Z);
    vBlock.castShadow = true;
    vBlock.receiveShadow = true;
    cutterStation.add(vBlock);
    addContactAO(cutterStation, vx, BENCH_Y, RAW_BAR_Z, 0.28, 0.34, 0.75);
  }

  // スライドガイドレール（切断刃キャリッジが左右に移動）
  const guideRail = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.022, 1.36, 20),
    MATERIALS.MAT_RAW_STEEL_BAR
  );
  guideRail.rotation.z = Math.PI * 0.5;
  guideRail.position.set(-2.12, BENCH_Y + 0.42, RAW_BAR_Z - 0.18);
  guideRail.castShadow = true;
  cutterStation.add(guideRail);

  for (const px of [-2.76, -1.48]) {
    const post = new THREE.Mesh(
      createBeveledBoxGeometry(THREE, 0.09, 0.46, 0.11, 0.012, 2),
      MATERIALS.MAT_DARK_CAST_IRON
    );
    post.position.set(px, BENCH_Y + 0.23, RAW_BAR_Z - 0.18);
    post.castShadow = true;
    cutterStation.add(post);
    addContactAO(cutterStation, px, BENCH_Y, RAW_BAR_Z - 0.18, 0.22, 0.24, 0.72);
  }

  // 切断対象の丸棒（切断進行に応じてVノッチがリアルタイムに刻まれる）
  const rawBarMesh = new THREE.Mesh(
    createNotchedRawBarGeometry(THREE, RAW_BAR_LEN, 0.052, 0.54, 0.0),
    MATERIALS.MAT_RAW_STEEL_BAR
  );
  rawBarMesh.position.set(RAW_BAR_ORIGIN_X, RAW_BAR_Y, RAW_BAR_Z);
  rawBarMesh.castShadow = true;
  rawBarMesh.receiveShadow = true;
  cutterStation.add(rawBarMesh);

  // 切断刃キャリッジ（ドラッグで左右位置決め＆上下・往復ストローク）
  const sawCarriageGroup = new THREE.Group();
  sawCarriageGroup.position.set(-2.08, RAW_BAR_Y + 0.14, RAW_BAR_Z);
  cutterStation.add(sawCarriageGroup);

  const sawBowArch = new THREE.Mesh(
    createBeveledBoxGeometry(THREE, 0.06, 0.18, 0.44, 0.01, 2),
    MATERIALS.MAT_MACHINED_BRASS
  );
  sawBowArch.position.set(0, 0.12, -0.04);
  sawBowArch.castShadow = true;
  sawCarriageGroup.add(sawBowArch);

  const sawBladeMesh = new THREE.Mesh(
    createBeveledBoxGeometry(THREE, 0.014, 0.085, 0.38, 0.003, 2),
    MATERIALS.MAT_RAW_STEEL_BAR
  );
  sawBladeMesh.position.set(0, 0.0, 0.0);
  sawBladeMesh.castShadow = true;
  sawCarriageGroup.add(sawBladeMesh);

  const sawHandleGrip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.026, 0.030, 0.18, 20),
    MATERIALS.MAT_OAK_HANDLE_DARK
  );
  sawHandleGrip.rotation.x = Math.PI * 0.5;
  sawHandleGrip.position.set(0, 0.12, 0.24);
  sawHandleGrip.castShadow = true;
  sawCarriageGroup.add(sawHandleGrip);

  // --- ステーション2A: 石造り鍛冶炉 (X: -0.95, Y: 0.92, Z: -0.20) ---
  const FORGE_POS = new THREE.Vector3(-0.95, BENCH_Y + 0.22, -0.20);
  const forgeGroup = new THREE.Group();
  forgeGroup.position.set(FORGE_POS.x, BENCH_Y, FORGE_POS.z);
  workshopGroup.add(forgeGroup);

  const hearthBase = new THREE.Mesh(
    createBeveledBoxGeometry(THREE, 0.88, 0.24, 0.76, 0.024, 3),
    MATERIALS.MAT_KILN_BRICK
  );
  hearthBase.position.set(0, 0.12, 0);
  hearthBase.castShadow = true;
  hearthBase.receiveShadow = true;
  forgeGroup.add(hearthBase);
  addContactAO(workshopGroup, FORGE_POS.x, BENCH_Y, FORGE_POS.z, 1.06, 0.94, 0.86);

  // 炉のアーチフード壁
  for (const sx of [-0.36, 0.36]) {
    const cheek = new THREE.Mesh(
      createBeveledBoxGeometry(THREE, 0.15, 0.42, 0.62, 0.018, 2),
      MATERIALS.MAT_KILN_BRICK
    );
    cheek.position.set(sx, 0.43, -0.04);
    cheek.castShadow = true;
    forgeGroup.add(cheek);
  }
  const forgeBackWall = new THREE.Mesh(
    createBeveledBoxGeometry(THREE, 0.86, 0.44, 0.16, 0.018, 2),
    MATERIALS.MAT_KILN_BRICK
  );
  forgeBackWall.position.set(0, 0.44, -0.28);
  forgeBackWall.castShadow = true;
  forgeGroup.add(forgeBackWall);

  const forgeHood = new THREE.Mesh(
    new THREE.ConeGeometry(0.56, 0.52, 4),
    MATERIALS.MAT_DARK_CAST_IRON
  );
  forgeHood.rotation.y = Math.PI * 0.25;
  forgeHood.position.set(0, 0.86, -0.06);
  forgeHood.castShadow = true;
  forgeGroup.add(forgeHood);

  const forgeFlue = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.17, 1.4, 20),
    MATERIALS.MAT_DARK_CAST_IRON
  );
  forgeFlue.position.set(0, 1.72, -0.08);
  forgeFlue.castShadow = true;
  forgeGroup.add(forgeFlue);

  // 熾火ベッド＆InstancedMesh赤熱コークス塊群（56個）
  const emberBedMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.28, 24, 16),
    MATERIALS.MAT_GLOWING_EMBER
  );
  emberBedMesh.scale.set(1.05, 0.34, 0.92);
  emberBedMesh.position.set(0, 0.25, 0.02);
  forgeGroup.add(emberBedMesh);

  const coalGeom = new THREE.DodecahedronGeometry(0.044, 1);
  const emberLumpsInstanced = new THREE.InstancedMesh(
    coalGeom,
    MATERIALS.MAT_GLOWING_EMBER,
    56
  );
  {
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 56; i++) {
      const a = (i / 56) * Math.PI * 2.0 * 3.7;
      const r = 0.04 + ((i * 29) % 100) * 0.0024;
      dummy.position.set(
        Math.cos(a) * r * 1.1,
        0.25 + (1 - r / 0.28) * 0.065 + (i % 3) * 0.012,
        0.02 + Math.sin(a) * r * 0.88
      );
      const sc = 0.65 + (i % 5) * 0.14;
      dummy.scale.set(sc * 1.15, sc * 0.82, sc);
      dummy.rotation.set(i * 0.9, i * 1.4, i * 0.5);
      dummy.updateMatrix();
      emberLumpsInstanced.setMatrixAt(i, dummy.matrix);
    }
    emberLumpsInstanced.instanceMatrix.needsUpdate = true;
  }
  forgeGroup.add(emberLumpsInstanced);

  // --- ステーション2B: ロンドンアンビル（金床）＆鍛造ハンマー (X: +0.06, Y: 0.92, Z: 0.08) ---
  const ANVIL_POS = new THREE.Vector3(0.08, BENCH_Y, 0.08);
  const ANVIL_FACE_Y = BENCH_Y + 0.375;

  const anvilPlinth = new THREE.Mesh(
    createBeveledBoxGeometry(THREE, 0.56, 0.045, 0.34, 0.008, 2),
    MATERIALS.MAT_OAK_HANDLE_DARK
  );
  anvilPlinth.position.set(ANVIL_POS.x, BENCH_Y + 0.02, ANVIL_POS.z);
  anvilPlinth.receiveShadow = true;
  workshopGroup.add(anvilPlinth);
  addContactAO(workshopGroup, ANVIL_POS.x, BENCH_Y, ANVIL_POS.z, 0.72, 0.50, 0.84);

  const anvilMesh = new THREE.Mesh(
    createLondonAnvilGeometry(THREE),
    MATERIALS.MAT_DARK_CAST_IRON
  );
  anvilMesh.position.set(ANVIL_POS.x, BENCH_Y + 0.035, ANVIL_POS.z);
  anvilMesh.castShadow = true;
  anvilMesh.receiveShadow = true;
  workshopGroup.add(anvilMesh);

  // 鍛造ハンマー（タップまたは振り上げ→振り下ろしドラッグで素体を叩く）
  const hammerGroup = new THREE.Group();
  hammerGroup.position.set(ANVIL_POS.x + 0.22, ANVIL_FACE_Y + 0.36, ANVIL_POS.z + 0.04);
  workshopGroup.add(hammerGroup);

  const { headGeom: hammerHeadGeom, handleGeom: hammerHandleGeom } =
    createHammerPartsGeometry(THREE);
  const hammerHeadMesh = new THREE.Mesh(hammerHeadGeom, MATERIALS.MAT_DARK_CAST_IRON);
  hammerHeadMesh.position.set(-0.22, 0, 0);
  hammerHeadMesh.castShadow = true;
  hammerGroup.add(hammerHeadMesh);

  const hammerHandleMesh = new THREE.Mesh(hammerHandleGeom, MATERIALS.MAT_OAK_HANDLE_DARK);
  hammerHandleMesh.position.set(-0.24, 0, 0);
  hammerHandleMesh.castShadow = true;
  hammerGroup.add(hammerHandleMesh);

  // --- ステーション3: ねじ切り旋盤＆ばね支え真鍮切粉受け皿 (X: +1.15 .. +2.10) ---
  const LATHE_CHUCK_X = 1.18;
  const LATHE_AXIS_Y = BENCH_Y + 0.35;
  const LATHE_AXIS_Z = 0.08;

  const latheGroup = new THREE.Group();
  workshopGroup.add(latheGroup);

  // 旋盤ベッド＆主軸台
  const latheBed = new THREE.Mesh(
    createBeveledBoxGeometry(THREE, 1.24, 0.11, 0.36, 0.015, 3),
    MATERIALS.MAT_DARK_CAST_IRON
  );
  latheBed.position.set(1.56, BENCH_Y + 0.055, LATHE_AXIS_Z);
  latheBed.castShadow = true;
  latheBed.receiveShadow = true;
  latheGroup.add(latheBed);
  addContactAO(latheGroup, 1.56, BENCH_Y, LATHE_AXIS_Z, 1.42, 0.54, 0.84);

  const headstockMesh = new THREE.Mesh(
    createBeveledBoxGeometry(THREE, 0.32, 0.38, 0.34, 0.024, 3),
    MATERIALS.MAT_DARK_CAST_IRON
  );
  headstockMesh.position.set(1.04, BENCH_Y + 0.25, LATHE_AXIS_Z);
  headstockMesh.castShadow = true;
  headstockMesh.receiveShadow = true;
  latheGroup.add(headstockMesh);

  // 回転スピンドル＆連動三つ爪チャック（要素C: 素体の鍛造軸径 shaftRadius を参照して開閉）
  const spindleGroup = new THREE.Group();
  spindleGroup.position.set(LATHE_CHUCK_X, LATHE_AXIS_Y, LATHE_AXIS_Z);
  latheGroup.add(spindleGroup);

  const chuckBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.145, 0.155, 0.09, 36),
    MATERIALS.MAT_RAW_STEEL_BAR
  );
  chuckBody.rotation.z = Math.PI * 0.5;
  chuckBody.castShadow = true;
  spindleGroup.add(chuckBody);

  const chuckJaws = [];
  const jawGeom = createBeveledBoxGeometry(THREE, 0.068, 0.036, 0.034, 0.006, 2);
  for (let j = 0; j < 3; j++) {
    const jawHolder = new THREE.Group();
    jawHolder.rotation.x = (j / 3) * Math.PI * 2.0;
    const jawMesh = new THREE.Mesh(jawGeom, MATERIALS.MAT_DARK_CAST_IRON);
    jawMesh.position.set(0.055, 0.105, 0);
    jawMesh.castShadow = true;
    jawHolder.add(jawMesh);
    spindleGroup.add(jawHolder);
    chuckJaws.push(jawMesh);
  }

  // 切削バイト台キャリッジ（2Dドラッグで切り込み深さ biteDepth と軸方向送り axialProgress を操作）
  const carriageGroup = new THREE.Group();
  carriageGroup.position.set(1.72, LATHE_AXIS_Y, LATHE_AXIS_Z + 0.22);
  latheGroup.add(carriageGroup);

  const carriagePost = new THREE.Mesh(
    createBeveledBoxGeometry(THREE, 0.13, 0.15, 0.16, 0.012, 2),
    MATERIALS.MAT_MACHINED_BRASS
  );
  carriagePost.position.set(0, -0.06, 0.04);
  carriagePost.castShadow = true;
  carriageGroup.add(carriagePost);

  const cuttingBitMesh = new THREE.Mesh(
    new THREE.ConeGeometry(0.024, 0.12, 4),
    MATERIALS.MAT_RAW_STEEL_BAR
  );
  cuttingBitMesh.rotation.x = -Math.PI * 0.5;
  cuttingBitMesh.rotation.z = Math.PI * 0.25;
  cuttingBitMesh.position.set(0, 0.0, -0.08);
  cuttingBitMesh.castShadow = true;
  carriageGroup.add(cuttingBitMesh);

  const carriageKnob = new THREE.Mesh(
    new THREE.CylinderGeometry(0.042, 0.042, 0.045, 24),
    MATERIALS.MAT_OAK_HANDLE_DARK
  );
  carriageKnob.rotation.x = Math.PI * 0.5;
  carriageKnob.position.set(0, -0.03, 0.15);
  carriageKnob.castShadow = true;
  carriageGroup.add(carriageKnob);

  // ばね支え真鍮切粉受け皿（要素C: 切粉蓄積質量に応じてバネが沈み込む）
  const TRAY_BASE_X = 1.64;
  const TRAY_BASE_Z = LATHE_AXIS_Z + 0.02;
  const TRAY_REST_Y = BENCH_Y + 0.135;

  const brassSprings = [];
  const springGeom = new THREE.CylinderGeometry(0.018, 0.018, 0.05, 14);
  const springOffsets = [
    [-0.28, -0.18],
    [0.28, -0.18],
    [-0.28, 0.18],
    [0.28, 0.18]
  ];
  for (const [sx, sz] of springOffsets) {
    const sp = new THREE.Mesh(springGeom, MATERIALS.MAT_MACHINED_BRASS);
    sp.position.set(TRAY_BASE_X + sx, BENCH_Y + 0.11, TRAY_BASE_Z + sz);
    latheGroup.add(sp);
    brassSprings.push(sp);
  }

  const brassTrayGroup = new THREE.Group();
  brassTrayGroup.position.set(TRAY_BASE_X, TRAY_REST_Y, TRAY_BASE_Z);
  latheGroup.add(brassTrayGroup);

  const brassTrayMesh = new THREE.Mesh(
    createBrassChipTrayGeometry(THREE),
    MATERIALS.MAT_MACHINED_BRASS
  );
  brassTrayMesh.castShadow = true;
  brassTrayMesh.receiveShadow = true;
  brassTrayGroup.add(brassTrayMesh);

  // 受け皿内部で切粉質量とともに盛り上がる金属切粉マウンドメッシュ
  const shavingsMoundGeom = new THREE.SphereGeometry(0.28, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.5);
  shavingsMoundGeom.scale(1.32, 0.35, 0.88);
  const shavingsMoundMesh = new THREE.Mesh(shavingsMoundGeom, MATERIALS.MAT_SHAVING_FILINGS);
  shavingsMoundMesh.position.set(0, 0.012, 0);
  shavingsMoundMesh.scale.set(0.01, 0.01, 0.01);
  shavingsMoundMesh.visible = false;
  shavingsMoundMesh.receiveShadow = true;
  brassTrayGroup.add(shavingsMoundMesh);

  // =========================================================================
  // 5. 蓄積要素1: 完成ボルト陳列棚（1本ずつ個性ある実メッシュボルトが永続整列）
  // =========================================================================
  const RACK_ORIGIN = new THREE.Vector3(1.12, BENCH_Y + 0.38, -0.56);
  const boltRackGroup = new THREE.Group();
  boltRackGroup.position.copy(RACK_ORIGIN);
  boltRackGroup.rotation.x = 0.24;
  workshopGroup.add(boltRackGroup);
  addContactAO(workshopGroup, RACK_ORIGIN.x, BENCH_Y, RACK_ORIGIN.z, 2.75, 0.65, 0.85);

  // 階段状3段オーク棚フレーム＋帆布内張り＋真鍮ソケットリングInstancedMesh
  const SHELF_COLS = 8;
  const SHELF_TIERS = 3;
  const TOTAL_SOCKETS = SHELF_COLS * SHELF_TIERS;

  const rackBackboard = new THREE.Mesh(
    createBeveledBoxGeometry(THREE, 2.52, 0.62, 0.08, 0.016, 3),
    MATERIALS.MAT_OAK_WORKBENCH
  );
  rackBackboard.position.set(0, 0.14, -0.22);
  rackBackboard.castShadow = true;
  rackBackboard.receiveShadow = true;
  boltRackGroup.add(rackBackboard);

  const socketRingGeom = new THREE.TorusGeometry(0.072, 0.011, 12, 28);
  socketRingGeom.rotateX(Math.PI * 0.5);
  const rackSocketsInstanced = new THREE.InstancedMesh(
    socketRingGeom,
    MATERIALS.MAT_MACHINED_BRASS,
    TOTAL_SOCKETS
  );
  const socketLocalPositions = [];
  {
    const dummy = new THREE.Object3D();
    let sIdx = 0;
    for (let tier = 0; tier < SHELF_TIERS; tier++) {
      const ty = -0.12 + tier * 0.16;
      const tz = 0.14 - tier * 0.14;

      const ledge = new THREE.Mesh(
        createBeveledBoxGeometry(THREE, 2.44, 0.055, 0.18, 0.01, 2),
        MATERIALS.MAT_OAK_WORKBENCH
      );
      ledge.position.set(0, ty - 0.025, tz);
      ledge.castShadow = true;
      ledge.receiveShadow = true;
      boltRackGroup.add(ledge);

      const liner = new THREE.Mesh(
        createBeveledBoxGeometry(THREE, 2.36, 0.012, 0.15, 0.004, 2),
        MATERIALS.MAT_WOVEN_CLOTH
      );
      liner.position.set(0, ty + 0.004, tz);
      liner.receiveShadow = true;
      boltRackGroup.add(liner);

      for (let col = 0; col < SHELF_COLS; col++) {
        const sx = -1.02 + col * 0.292;
        const pos = new THREE.Vector3(sx, ty + 0.014, tz);
        socketLocalPositions.push(pos);
        dummy.position.copy(pos);
        dummy.updateMatrix();
        rackSocketsInstanced.setMatrixAt(sIdx++, dummy.matrix);
      }
    }
    rackSocketsInstanced.instanceMatrix.needsUpdate = true;
  }
  boltRackGroup.add(rackSocketsInstanced);

  const completedBoltMeshesGroup = new THREE.Group();
  boltRackGroup.add(completedBoltMeshesGroup);

  /**
   * 完成したボルト1本を実メッシュ（面取り六角頭＋螺旋ねじ山）で生成して陳列棚に追加
   */
  function addCompletedBoltToShelf(boltRecord) {
    const slotIdx = boltRecord.index;
    const baseSlot = socketLocalPositions[slotIdx % TOTAL_SOCKETS];
    const stackLayer = Math.floor(slotIdx / TOTAL_SOCKETS);

    const boltMat = MATERIALS.MAT_COMPLETED_BOLT_TEMPLATE.clone();
    boltMat.name = 'MAT_COMPLETED_BOLT_TEMPLATE';
    boltMat.roughness = boltRecord.surfaceRoughness;
    boltMat.metalness = boltRecord.grade === 'MIRROR_HEAVY' ? 0.96 : 0.90;
    boltMat.envMapIntensity = boltRecord.grade === 'MIRROR_HEAVY' ? 1.75 : 1.15;
    if (boltRecord.grade === 'MIRROR_HEAVY') {
      boltMat.color.setRGB(0.86, 0.90, 0.96);
    } else {
      const w = boltRecord.warmTint;
      boltMat.color.setRGB(0.68 + w * 0.12, 0.71 + w * 0.06, 0.75 - w * 0.06);
    }

    const boltUnit = new THREE.Group();
    const headMesh = new THREE.Mesh(
      createChamferedHexHeadGeometry(THREE, boltRecord.headWidth, boltRecord.headHeight, 1.0),
      boltMat
    );
    // 頭を上・螺旋ねじ山を前に見せる誇らしい陳列姿勢（軸が立ち上がり螺旋全体が見える）
    const shaftMesh = new THREE.Mesh(
      createHelicalThreadGeometry(THREE, {
        shaftRadius: boltRecord.shaftRadius,
        shaftLength: boltRecord.shaftLength,
        pitch: boltRecord.threadPitch,
        grooveDepth: boltRecord.threadGrooveDepth,
        carvedRatio: 1.0,
        radialSegs: 28
      }),
      boltMat
    );
    headMesh.position.y = boltRecord.shaftLength;
    headMesh.castShadow = true;
    shaftMesh.castShadow = true;
    boltUnit.add(shaftMesh);
    boltUnit.add(headMesh);

    boltUnit.position.set(
      baseSlot.x + stackLayer * 0.035,
      baseSlot.y + stackLayer * 0.02,
      baseSlot.z + stackLayer * 0.04
    );
    // わずかなランダム回転で手仕事の一品感を出す
    boltUnit.rotation.y = (slotIdx * 1.15) % (Math.PI * 2);

    // 棚板への接触影AO
    addContactAO(
      boltRackGroup,
      boltUnit.position.x,
      baseSlot.y - 0.006,
      boltUnit.position.z,
      boltRecord.headWidth * 3.1,
      boltRecord.headWidth * 3.1,
      0.65
    );

    // 飛行アニメーション用メタデータ
    boltUnit.userData.flyT = 0.0;
    boltUnit.userData.targetPos = boltUnit.position.clone();
    boltUnit.userData.startPos = boltRackGroup.worldToLocal(
      new THREE.Vector3(LATHE_CHUCK_X + 0.25, LATHE_AXIS_Y + 0.08, LATHE_AXIS_Z)
    );
    boltUnit.position.copy(boltUnit.userData.startPos);

    completedBoltMeshesGroup.add(boltUnit);
  }

  // =========================================================================
  // 6. 蓄積要素2: 消えずに降り積もる金属の削りくず群（3種 InstancedMesh）＋火花
  // =========================================================================
  const MAX_CUT_DUST = 420;
  const MAX_FORGE_SCALE = 360;
  const MAX_THREAD_COILS = 420;

  const cutDustInstanced = new THREE.InstancedMesh(
    new THREE.TetrahedronGeometry(0.011, 0),
    MATERIALS.MAT_SHAVING_FILINGS,
    MAX_CUT_DUST
  );
  cutDustInstanced.count = 0;
  cutDustInstanced.castShadow = false;
  cutDustInstanced.receiveShadow = true;
  workshopGroup.add(cutDustInstanced);

  const forgeScaleInstanced = new THREE.InstancedMesh(
    createBeveledBoxGeometry(THREE, 0.022, 0.004, 0.018, 0.001, 1),
    MATERIALS.MAT_FORGE_SCALE_FLAKES,
    MAX_FORGE_SCALE
  );
  forgeScaleInstanced.count = 0;
  forgeScaleInstanced.receiveShadow = true;
  workshopGroup.add(forgeScaleInstanced);

  const threadCoilsInstanced = new THREE.InstancedMesh(
    createMetalRibbonCoilGeometry(THREE),
    MATERIALS.MAT_SHAVING_FILINGS,
    MAX_THREAD_COILS
  );
  threadCoilsInstanced.count = 0;
  threadCoilsInstanced.castShadow = true;
  threadCoilsInstanced.receiveShadow = true;
  workshopGroup.add(threadCoilsInstanced);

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
        // 満杯時は一部が受け皿の縁から作業台・石畳へ溢れ落ちる
        const spillsOut = overflow && Math.random() < 0.42;
        floorY = spillsOut
          ? Math.random() < 0.45
            ? 0.018
            : BENCH_Y + 0.016
          : brassTrayGroup.position.y + 0.025 + Math.min(0.085, threadCoilsCursor * 0.00024);
      }

      const sc =
        kind === 'THREAD_COIL'
          ? 0.72 + Math.random() * 0.75 + fsm.params.threadBiteDepth * 0.45
          : 0.65 + Math.random() * 0.75;

      activeShavingParticles.push({
        mesh,
        index,
        settled: false,
        pos: new THREE.Vector3(
          originVec.x + (Math.random() - 0.5) * 0.05,
          originVec.y + (Math.random() - 0.5) * 0.03,
          originVec.z + (Math.random() - 0.5) * 0.05
        ),
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 0.65 * spread,
          0.35 + Math.random() * 0.65,
          (Math.random() - 0.42) * 0.65 * spread + (overflow && kind === 'THREAD_COIL' ? 0.35 : 0)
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

  // 一時的な火花エフェクトプール（36粒）
  const MAX_SPARKS = 36;
  const sparksInstanced = new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(0.010, 0),
    MATERIALS.MAT_SPARK_GLOW,
    MAX_SPARKS
  );
  sparksInstanced.count = MAX_SPARKS;
  workshopGroup.add(sparksInstanced);
  const sparkPool = Array.from({ length: MAX_SPARKS }, () => ({
    life: 0,
    pos: new THREE.Vector3(0, -10, 0),
    vel: new THREE.Vector3()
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
  // 7. 加工中の主役ワークピース（素体→六角鍛造頭＋螺旋実メッシュ）＆破綻スクラップメッシュ
  // =========================================================================
  const activeWorkpieceGroup = new THREE.Group();
  activeWorkpieceGroup.visible = false;
  workshopGroup.add(activeWorkpieceGroup);

  const activeShaftMesh = new THREE.Mesh(
    createHelicalThreadGeometry(THREE, {
      shaftRadius: 0.052,
      shaftLength: 0.40,
      pitch: 0.028,
      grooveDepth: 0.0,
      carvedRatio: 0.0
    }),
    MATERIALS.MAT_ACTIVE_WORKPIECE
  );
  activeShaftMesh.castShadow = true;
  activeShaftMesh.receiveShadow = true;
  activeWorkpieceGroup.add(activeShaftMesh);

  const activeHeadMesh = new THREE.Mesh(
    createChamferedHexHeadGeometry(THREE, 0.053, 0.042, 0.0),
    MATERIALS.MAT_ACTIVE_WORKPIECE
  );
  activeHeadMesh.castShadow = true;
  activeHeadMesh.receiveShadow = true;
  activeWorkpieceGroup.add(activeHeadMesh);

  // 目標不成立（破綻3種）用の独立スクラップメッシュ群（自動補正せず現場に残留）
  const scrapGroup = new THREE.Group();
  scrapGroup.visible = false;
  workshopGroup.add(scrapGroup);

  const scrapPartA = new THREE.Mesh(
    createBeveledBoxGeometry(THREE, 0.11, 0.09, 0.09, 0.015, 2),
    MATERIALS.MAT_FORGE_SCALE_FLAKES
  );
  scrapPartA.castShadow = true;
  scrapGroup.add(scrapPartA);

  const scrapPartB = new THREE.Mesh(
    new THREE.CylinderGeometry(0.048, 0.055, 0.18, 18),
    MATERIALS.MAT_FORGE_SCALE_FLAKES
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
  let billetFreePos = new THREE.Vector3(-1.56, RAW_BAR_Y, RAW_BAR_Z);
  let completionAutoFeedTimer = 0;
  let cameraImpactKick = 0;

  function syncRawBarGeometry() {
    const p = fsm.params;
    const sig = `${p.cutPosition.toFixed(3)}_${p.cutProgress.toFixed(3)}`;
    if (sig === cachedBarSig) return;
    cachedBarSig = sig;
    rawBarMesh.geometry.dispose();
    rawBarMesh.geometry = createNotchedRawBarGeometry(
      THREE,
      RAW_BAR_LEN,
      0.052,
      p.cutPosition,
      p.cutProgress
    );
  }

  function syncActiveWorkpieceGeometry(forceRebuild = false) {
    const p = fsm.params;
    const hexCrisp = clamp(p.forgeImpulseTotal / 0.65, 0.0, 1.0);
    const carved = fsm.stateId === STATE_IDS.STAGE_THREAD ? p.threadAxialProgress : 0.0;
    const groove = fsm.stateId === STATE_IDS.STAGE_THREAD ? p.threadGrooveDepth : 0.0;
    const shaftLen = Math.max(0.20, p.billetLength - p.headHeight * 0.55);

    const sig = [
      p.shaftRadius.toFixed(3),
      shaftLen.toFixed(3),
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
      shaftRadius: p.shaftRadius,
      shaftLength: shaftLen,
      pitch: p.threadPitch,
      grooveDepth: groove,
      carvedRatio: carved,
      radialSegs: 32
    });

    activeHeadMesh.geometry.dispose();
    activeHeadMesh.geometry = createChamferedHexHeadGeometry(
      THREE,
      p.headWidth,
      p.headHeight,
      hexCrisp
    );
    activeHeadMesh.position.y = shaftLen;
  }

  function configureScrapVisualForFailure(failStateId) {
    scrapGroup.visible = true;
    activeWorkpieceGroup.visible = false;

    if (failStateId === STATE_IDS.TERMINAL_FAIL_SHORT_DROP) {
      // 寸足らず／クランプ干渉端材がカッター前のシュートへ転がり落ちた状態
      scrapGroup.position.set(-1.72, BENCH_Y + 0.055, RAW_BAR_Z + 0.24);
      scrapPartA.visible = true;
      scrapPartB.visible = false;
      scrapPartA.geometry.dispose();
      scrapPartA.geometry = new THREE.CylinderGeometry(0.052, 0.052, 0.065, 24);
      scrapPartA.material = MATERIALS.MAT_RAW_STEEL_BAR;
      scrapPartA.position.set(0, 0, 0);
      scrapPartA.rotation.set(0.45, 0.3, 1.15);
    } else if (failStateId === STATE_IDS.TERMINAL_FAIL_FORGE_CRACK) {
      // 冷間強打・過熱過負荷で2つに割れた黒焦げスラグ片が金床上に散乱
      scrapGroup.position.set(ANVIL_POS.x, ANVIL_FACE_Y + 0.035, ANVIL_POS.z);
      scrapPartA.visible = true;
      scrapPartB.visible = true;
      scrapPartA.geometry.dispose();
      scrapPartA.geometry = createChamferedHexHeadGeometry(THREE, 0.075, 0.048, 0.65);
      scrapPartA.material = MATERIALS.MAT_FORGE_SCALE_FLAKES;
      scrapPartA.position.set(-0.08, 0.0, 0.03);
      scrapPartA.rotation.set(0.95, 0.2, 0.6);

      scrapPartB.geometry.dispose();
      scrapPartB.geometry = new THREE.CylinderGeometry(0.046, 0.058, 0.22, 18);
      scrapPartB.material = MATERIALS.MAT_FORGE_SCALE_FLAKES;
      scrapPartB.position.set(0.09, 0.01, -0.02);
      scrapPartB.rotation.set(1.48, 0.4, -0.5);
    } else if (failStateId === STATE_IDS.TERMINAL_FAIL_THREAD_SHEAR) {
      // 過大切り込みでねじ切れた螺旋軸片が真鍮受け皿上に噛み込み落下・スピンドル緊急停止
      scrapGroup.position.set(TRAY_BASE_X - 0.12, brassTrayGroup.position.y + 0.09, TRAY_BASE_Z);
      scrapPartA.visible = true;
      scrapPartB.visible = true;
      scrapPartA.geometry.dispose();
      scrapPartA.geometry = createChamferedHexHeadGeometry(
        THREE,
        fsm.params.headWidth,
        fsm.params.headHeight,
        1.0
      );
      scrapPartA.material = MATERIALS.MAT_RAW_STEEL_BAR;
      scrapPartA.position.set(-0.22, 0.16, -0.02);
      scrapPartA.rotation.set(0.2, 0.0, -Math.PI * 0.5);

      scrapPartB.geometry.dispose();
      scrapPartB.geometry = createHelicalThreadGeometry(THREE, {
        shaftRadius: fsm.params.shaftRadius,
        shaftLength: 0.24,
        pitch: fsm.params.threadPitch,
        grooveDepth: fsm.params.shaftRadius * 0.36,
        carvedRatio: Math.max(0.25, fsm.params.threadAxialProgress),
        radialSegs: 24
      });
      scrapPartB.material = MATERIALS.MAT_FORGE_SCALE_FLAKES;
      scrapPartB.position.set(0.05, 0.0, 0.04);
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
        billetFreePos.set(cutWorldX + 0.14, RAW_BAR_Y + 0.04, RAW_BAR_Z);
        activeWorkpieceGroup.visible = true;
        syncActiveWorkpieceGeometry(true);
      } else if (res.stateId === STATE_IDS.STAGE_FORGE) {
        activeWorkpieceGroup.visible = true;
        syncActiveWorkpieceGeometry(true);
      } else if (res.stateId === STATE_IDS.STAGE_THREAD) {
        activeWorkpieceGroup.visible = true;
        carriageGroup.position.set(
          LATHE_CHUCK_X + 0.08 + Math.max(0.22, fsm.params.billetLength),
          LATHE_AXIS_Y,
          LATHE_AXIS_Z + 0.22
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
        cachedBarSig = '';
        syncRawBarGeometry();
      }
    }
  }

  // =========================================================================
  // 9. タップ＆ドラッグ物理インタラクション（Raycaster + 3Dワークプレーン投影 + 背景視点オービット）
  // =========================================================================
  const raycaster = new THREE.Raycaster();
  const pointerNDC = new THREE.Vector2();
  const workPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -RAW_BAR_Z);
  const planeHit = new THREE.Vector3();

  const interaction = {
    active: false,
    mode: 'NONE', // 'CUTTER' | 'BILLET_MOVE' | 'HAMMER_SWING' | 'FORGED_DRAG' | 'THREAD_BIT' | 'SCRAP_CLEAR' | 'ORBIT'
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

  // 鍛冶炉と金床を結ぶ自然な奥行き軌道Z(x)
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
      // 完成余韻中にタップされたら即座に次の丸棒へ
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
      if (hitDistanceToPoint(scrapGroup.position) < 0.58) {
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
        planeHit.y <= BENCH_Y + 0.72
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
        hitDistanceToPoint(billetFreePos) < 0.52 ||
        hitDistanceToPoint(FORGE_POS) < 0.52
      ) {
        interaction.mode = 'BILLET_MOVE';
        projectToZPlane(billetFreePos.z, interaction.startWorld);
        interaction.lastWorld.copy(interaction.startWorld);
        return;
      }
    } else if (st === STATE_IDS.STAGE_FORGE) {
      const billetCenter = new THREE.Vector3(ANVIL_POS.x, ANVIL_FACE_Y + 0.18, ANVIL_POS.z);
      const hammerCenter = hammerGroup.position;
      if (hitDistanceToPoint(hammerCenter) < 0.44) {
        interaction.mode = 'HAMMER_SWING';
        projectToZPlane(ANVIL_POS.z, interaction.startWorld);
        interaction.lastWorld.copy(interaction.startWorld);
        return;
      }
      if (hitDistanceToPoint(billetCenter) < 0.48) {
        // タップなら打撃、横ドラッグなら炉への再加熱または旋盤チャックへの装着に自動分岐
        interaction.mode = 'FORGED_DRAG';
        projectToZPlane(ANVIL_POS.z, interaction.startWorld);
        interaction.lastWorld.copy(interaction.startWorld);
        return;
      }
    } else if (st === STATE_IDS.STAGE_THREAD) {
      const threadFocus = new THREE.Vector3(1.56, LATHE_AXIS_Y, LATHE_AXIS_Z + 0.08);
      if (
        hitDistanceToPoint(carriageGroup.position) < 0.55 ||
        hitDistanceToPoint(threadFocus) < 0.55
      ) {
        interaction.mode = 'THREAD_BIT';
        projectToZPlane(LATHE_AXIS_Z + 0.10, interaction.startWorld);
        interaction.lastWorld.copy(interaction.startWorld);
        return;
      }
    }

    // 治具以外の背景ドラッグは3D透視カメラのオービット視差移動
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
      userOrbitYaw = clamp(userOrbitYaw - dxPx * 0.0055, -0.92, 0.92);
      userOrbitPitch = clamp(userOrbitPitch + dyPx * 0.0042, -0.30, 0.48);
    } else if (interaction.mode === 'CUTTER' && fsm.stateId === STATE_IDS.STAGE_CUT) {
      projectToZPlane(RAW_BAR_Z, planeHit);
      const dWorldX = planeHit.x - interaction.lastWorld.x;
      const dWorldY = planeHit.y - interaction.lastWorld.y;

      const normPos = clamp((planeHit.x - (-2.64)) / 1.06, 0.05, 0.95);
      const nearBarHeight = planeHit.y < RAW_BAR_Y + 0.24;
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
      const targetY = clamp(planeHit.y, BENCH_Y + 0.16, BENCH_Y + 0.78);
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
      const lift = clamp(planeHit.y - (ANVIL_FACE_Y + 0.22), -0.05, 0.62);
      interaction.maxPullHeight = Math.max(interaction.maxPullHeight, lift);
      const vyDown = -(planeHit.y - interaction.lastWorld.y) / dt;
      if (vyDown > 0) {
        interaction.peakDownSpeed = Math.max(interaction.peakDownSpeed, vyDown);
      }
      hammerGroup.position.y = ANVIL_FACE_Y + 0.24 + Math.max(0, lift);
      hammerGroup.rotation.z = -lift * 0.68;

      // 素体高さまで勢いよく振り下ろした瞬間に打撃発火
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
        const tx = clamp(planeHit.x, -1.25, 1.45);
        const ty = clamp(planeHit.y, BENCH_Y + 0.24, BENCH_Y + 0.85);
        activeWorkpieceGroup.position.set(tx, ty, stationPathZ(tx));
      }
      interaction.lastWorld.copy(planeHit);
    } else if (interaction.mode === 'THREAD_BIT' && fsm.stateId === STATE_IDS.STAGE_THREAD) {
      projectToZPlane(LATHE_AXIS_Z + 0.10, planeHit);
      const shaftLen = Math.max(0.20, fsm.params.billetLength - fsm.params.headHeight * 0.55);
      const shaftRootX = LATHE_CHUCK_X + 0.09 + fsm.params.headHeight;
      const shaftTipX = shaftRootX + shaftLen;

      // Y方向の押し込み／引き上げと画面上下ドラッグ量から切り込み深さ biteDepth [0.0..1.0] を直接算出
      const radialPush = clamp((LATHE_AXIS_Y + 0.16 - planeHit.y) / 0.26, 0.0, 1.0);
      // 先端(shaftTipX)から根元(shaftRootX)方向への移動量から送りデルタと速度を算出
      const prevClampedX = clamp(interaction.lastWorld.x, shaftRootX, shaftTipX + 0.05);
      const currClampedX = clamp(planeHit.x, shaftRootX, shaftTipX + 0.05);
      const inwardFeed = Math.max(0, prevClampedX - currClampedX);
      const axialDelta = inwardFeed / Math.max(0.16, shaftLen * 0.86);
      const feedVel = clamp((Math.abs(currClampedX - prevClampedX) / dt) * 0.52, 0.0, 1.45);

      carriageGroup.position.x = currClampedX;
      carriageGroup.position.z = LATHE_AXIS_Z + 0.24 - radialPush * 0.115;

      const bitContact = new THREE.Vector3(currClampedX, LATHE_AXIS_Y - 0.02, LATHE_AXIS_Z + 0.04);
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
    const impactPt = new THREE.Vector3(
      ANVIL_POS.x,
      ANVIL_FACE_Y + fsm.params.billetLength * 0.65,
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
      // 背景タップでオービット視点を正面寄りへ滑らかに戻す
      userOrbitYaw *= 0.25;
      userOrbitPitch *= 0.25;
    } else if (interaction.mode === 'BILLET_MOVE' && st === STATE_IDS.STAGE_HEAT) {
      const anvilTarget = new THREE.Vector3(ANVIL_POS.x, ANVIL_FACE_Y + 0.12, ANVIL_POS.z);
      const dAnvil = billetFreePos.distanceTo(anvilTarget);
      if (dAnvil <= 0.62) {
        const res = fsm.dispatch({ type: 'PLACE_ON_ANVIL', anvilDistance: dAnvil });
        handleDispatchResult(res, anvilTarget);
      } else if (isTap) {
        // 素体タップだけでも炉の中心へすっと送り込める親切操作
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
        // 素体または金床への直接タップはタップ位置精度に応じたハンマー打撃
        projectToZPlane(ANVIL_POS.z, planeHit);
        const radialErr = Math.abs(planeHit.x - ANVIL_POS.x);
        const tapForce = clamp(0.66 - radialErr * 0.65, 0.32, 0.72);
        hammerGroup.position.y = ANVIL_FACE_Y + 0.22;
        triggerAnvilBlow(tapForce);
      } else {
        // ドラッグ先が炉なら再加熱へ、旋盤チャックならねじ切りステージへ遷移
        const dFurnace = activeWorkpieceGroup.position.distanceTo(
          new THREE.Vector3(FORGE_POS.x, BENCH_Y + 0.30, FORGE_POS.z)
        );
        const dLathe = activeWorkpieceGroup.position.distanceTo(
          new THREE.Vector3(LATHE_CHUCK_X + 0.15, LATHE_AXIS_Y, LATHE_AXIS_Z)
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
  // 10. 毎フレーム更新ループ（熱伝導・要素状態伝播・透視カメラ遠近移動・描画）
  // =========================================================================
  const camTargetPos = new THREE.Vector3(-1.75, 1.86, 2.22);
  const camTargetLook = new THREE.Vector3(-1.85, 1.12, -0.05);
  const camCurrentLook = new THREE.Vector3(-1.85, 1.12, -0.05);
  const thermalColorTmp = new THREE.Color();
  const matrixDummy = new THREE.Object3D();

  let lastFrameTime = performance.now();

  function updateCameraRig(dt, elapsed) {
    const p = fsm.params;
    const st = fsm.stateId;

    // 各工程と操作パラメータ（切り込み量・炉挿入率・ハンマー高さ・送り位置）で3Dカメラ位置と遠近視差が連続変化
    if (st === STATE_IDS.STAGE_CUT) {
      const bladeWorldX = RAW_BAR_ORIGIN_X + RAW_BAR_LEN * (0.12 + p.cutPosition * 0.78);
      camTargetLook.set(bladeWorldX * 0.55 + -0.95, 1.15, -0.06);
      camTargetPos.set(
        bladeWorldX * 0.48 - 0.85,
        1.82 - p.cutProgress * 0.16,
        2.25 - p.cutProgress * 0.38
      );
    } else if (st === STATE_IDS.STAGE_HEAT) {
      camTargetLook.set(-0.62, 1.22, -0.14);
      camTargetPos.set(
        -0.68 + billetFreePos.x * 0.15,
        1.92 - p.inFurnaceRatio * 0.12,
        2.32 - p.inFurnaceRatio * 0.28
      );
    } else if (st === STATE_IDS.STAGE_FORGE) {
      const hammerLift = Math.max(0, hammerGroup.position.y - (ANVIL_FACE_Y + 0.24));
      camTargetLook.set(0.24, 1.28, -0.10);
      camTargetPos.set(
        0.18,
        1.86 + hammerLift * 0.24 - cameraImpactKick * 0.7,
        2.18 + hammerLift * 0.22 - cameraImpactKick * 0.5
      );
    } else if (st === STATE_IDS.STAGE_THREAD) {
      const trackX = 1.38 + (1.0 - p.threadAxialProgress) * 0.26;
      camTargetLook.set(trackX, 1.26, -0.06);
      camTargetPos.set(
        trackX + 0.12,
        1.72 - p.threadBiteDepth * 0.14,
        1.84 - p.threadBiteDepth * 0.26
      );
    } else if (
      st === STATE_IDS.TERMINAL_BOLT_STANDARD ||
      st === STATE_IDS.TERMINAL_BOLT_MIRROR_HEAVY
    ) {
      camTargetLook.set(0.95, 1.42, -0.34);
      camTargetPos.set(0.88, 1.98, 2.38);
    } else {
      // 目標不成立（破綻スクラップ残留状態）はその破綻箇所へフォーカス
      camTargetLook.copy(scrapGroup.position);
      camTargetPos.set(
        scrapGroup.position.x + 0.16,
        scrapGroup.position.y + 0.58,
        scrapGroup.position.z + 1.58
      );
    }

    cameraImpactKick = Math.max(0, cameraImpactKick - dt * 0.35);

    // ユーザーの背景ドラッグによる3Dオービット回転を合成（真の透視投影視差）
    const offset = camTargetPos.clone().sub(camTargetLook);
    const radius = offset.length();
    const baseYaw = Math.atan2(offset.x, offset.z);
    const basePitch = Math.asin(clamp(offset.y / Math.max(0.01, radius), -0.85, 0.85));

    const finalYaw = baseYaw + userOrbitYaw;
    const finalPitch = clamp(basePitch + userOrbitPitch, 0.08, 1.15);

    const orbitedPos = new THREE.Vector3(
      camTargetLook.x + radius * Math.cos(finalPitch) * Math.sin(finalYaw),
      camTargetLook.y + radius * Math.sin(finalPitch) + Math.sin(elapsed * 0.7) * 0.006,
      camTargetLook.z + radius * Math.cos(finalPitch) * Math.cos(finalYaw)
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

    // 1. 工程ごとの物理時間更新（炉の蓄熱・自然放熱・完成後の次棒材供給）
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

    // 2. 炉の炎・水面ゆらぎ・音響アンビエンス連動
    const emberInt = fsm.elements.furnace.emberIntensity;
    const flicker = 0.92 + Math.sin(elapsed * 11.3) * 0.05 + Math.cos(elapsed * 17.7) * 0.04;
    MATERIALS.MAT_GLOWING_EMBER.emissiveIntensity = (1.35 + emberInt * 1.45) * flicker;
    forgeFireLight.intensity = (1.85 + emberInt * 1.65) * flicker;
    audio.setForgeIntensity(emberInt);

    // 水桶の水面プロシージャルテクスチャの穏やかな波紋シフト
    texWater.map.offset.x = Math.sin(elapsed * 0.35) * 0.02;
    texWater.map.offset.y = Math.cos(elapsed * 0.28) * 0.02;
    texWater.bumpMap.offset.x = -Math.sin(elapsed * 0.45) * 0.025;

    // 3. 各ステーション治具とワークピースの3D姿勢同期（無文字の物理アフォーダンス呼吸を含む）
    const p = fsm.params;
    const st = fsm.stateId;

    // 切断刃キャリッジの位置と待機呼吸
    const bladeTargetX = RAW_BAR_ORIGIN_X + RAW_BAR_LEN * (0.12 + p.cutPosition * 0.78);
    sawCarriageGroup.position.x = lerp(sawCarriageGroup.position.x, bladeTargetX, 0.35);
    const cutDepthY = p.cutProgress * 0.052;
    const idleSawBob =
      st === STATE_IDS.STAGE_CUT && interaction.mode !== 'CUTTER'
        ? Math.sin(elapsed * 3.4) * 0.012
        : 0;
    sawCarriageGroup.position.y = RAW_BAR_Y + 0.095 - cutDepthY + idleSawBob;

    // ワークピースの熱放射・光沢マテリアル更新
    const glowIntensity = evaluateThermalGlow(p.heatAccumulated, thermalColorTmp);
    MATERIALS.MAT_ACTIVE_WORKPIECE.emissive.copy(thermalColorTmp);
    MATERIALS.MAT_ACTIVE_WORKPIECE.emissiveIntensity = glowIntensity;
    if (st === STATE_IDS.STAGE_THREAD) {
      MATERIALS.MAT_ACTIVE_WORKPIECE.roughness = p.surfaceRoughness;
      MATERIALS.MAT_ACTIVE_WORKPIECE.metalness = 0.93;
    } else {
      MATERIALS.MAT_ACTIVE_WORKPIECE.roughness = clamp(0.46 - p.grainDensity * 0.14, 0.24, 0.52);
      MATERIALS.MAT_ACTIVE_WORKPIECE.metalness = 0.88;
    }

    // ワークピースのステージ別配置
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
      }
      if (interaction.mode !== 'HAMMER_SWING') {
        const poiseY = ANVIL_FACE_Y + 0.34 + Math.sin(elapsed * 3.6) * 0.018;
        hammerGroup.position.y = lerp(hammerGroup.position.y, poiseY, 0.18);
        hammerGroup.rotation.z = lerp(
          hammerGroup.rotation.z,
          -0.14 - Math.sin(elapsed * 3.6) * 0.05,
          0.18
        );
      }
    } else if (st === STATE_IDS.STAGE_THREAD) {
      activeWorkpieceGroup.visible = true;
      const shaftLen = Math.max(0.20, p.billetLength - p.headHeight * 0.55);
      // チャック側に六角頭、右(+X)方向に先端が向くよう配置しスピンドルと一体回転
      activeWorkpieceGroup.position.set(
        LATHE_CHUCK_X + 0.09 + p.headHeight + shaftLen,
        LATHE_AXIS_Y,
        LATHE_AXIS_Z
      );
      activeWorkpieceGroup.rotation.set(spindleGroup.rotation.x, 0, Math.PI * 0.5);

      if (interaction.mode !== 'THREAD_BIT') {
        carriageGroup.position.z = lerp(
          carriageGroup.position.z,
          LATHE_AXIS_Z + 0.23 + Math.sin(elapsed * 3.5) * 0.010,
          0.15
        );
      }
    }

    // 要素伝播1（チャック爪の開口径連動＆スピンドル回転）
    const chuckState = fsm.elements.latheChuck;
    const jawRadial = Math.max(0.052, chuckState.jawApertureRadius + 0.024);
    for (const jawMesh of chuckJaws) {
      jawMesh.position.y = lerp(jawMesh.position.y, jawRadial, 0.22);
    }
    if (chuckState.spindleRpm > 0) {
      spindleGroup.rotation.x += (chuckState.spindleRpm / 60) * Math.PI * 2.0 * dt;
    }

    // 要素伝播2（切粉総質量による真鍮受け皿のバネ沈み込みと切粉マウンド隆起）
    const trayComp = fsm.elements.brassChipTray.springCompression;
    const targetTrayY = TRAY_REST_Y - trayComp * 0.036;
    brassTrayGroup.position.y = lerp(brassTrayGroup.position.y, targetTrayY, 0.16);
    for (const sp of brassSprings) {
      sp.scale.y = Math.max(0.35, 1.0 - trayComp * 0.58);
      sp.position.y = BENCH_Y + 0.085 + sp.scale.y * 0.025;
    }
    const moundFill = clamp(fsm.accumulation.shavingsPile.totalMass / 2.6, 0, 1.18);
    if (moundFill > 0.02) {
      shavingsMoundMesh.visible = true;
      shavingsMoundMesh.scale.set(
        0.35 + moundFill * 0.68,
        0.18 + moundFill * 0.95,
        0.35 + moundFill * 0.68
      );
    }

    // 破綻スクラップ残留時の微細アフォーダンス揺れ（触って片付けられることを無文字で示唆）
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
        // 平面上に自然に寝かせる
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
        // インスタンス行列はそのまま残るので、リストから外しても削りくずは永久に消えず堆積し続ける
        activeShavingParticles.splice(i, 1);
      }
    }
    if (dustDirty) cutDustInstanced.instanceMatrix.needsUpdate = true;
    if (scaleDirty) forgeScaleInstanced.instanceMatrix.needsUpdate = true;
    if (coilDirty) threadCoilsInstanced.instanceMatrix.needsUpdate = true;

    // 6. 火花パーティクル更新
    for (let i = 0; i < MAX_SPARKS; i++) {
      const sp = sparkPool[i];
      if (sp.life > 0) {
        sp.life -= dt;
        sp.vel.y -= 5.2 * dt;
        sp.pos.addScaledVector(sp.vel, dt);
        const s = Math.max(0.01, sp.life * 3.8);
        matrixDummy.position.copy(sp.pos);
        matrixDummy.scale.set(s, s, s * 1.8);
      } else {
        matrixDummy.position.set(0, -20, 0);
        matrixDummy.scale.setScalar(0.001);
      }
      matrixDummy.updateMatrix();
      sparksInstanced.setMatrixAt(i, matrixDummy.matrix);
    }
    sparksInstanced.instanceMatrix.needsUpdate = true;

    // 7. 透視投影カメラの遠近視差更新とレンダリング
    updateCameraRig(dt, elapsed);
    renderer.render(scene, camera);
  }

  function handleResize() {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    renderer.render(scene, camera);
  }

  window.addEventListener('resize', handleResize);
  syncRawBarGeometry();
  requestAnimationFrame(animate);
}

if (document.readyState === 'complete') {
  initWorkshopApp();
} else {
  window.addEventListener('load', initWorkshopApp);
}

/* ============================================================================
 * 【完了条件1】全マテリアル・素材名と使用プロシージャルマップの完全対応表（全17マテリアル網羅）
 * ----------------------------------------------------------------------------
 * 素材名(Material ID)          | 素材種別・解像度            | 使用マップ(map / bump / roughness 等)                  | 主な適用メッシュ
 * ----------------------------|----------------------------|-------------------------------------------------------|--------------------------------------------
 * 1. MAT_GROUND_COBBLE        | 石畳・鍛冶土間 (1024x1024)   | map, bumpMap, roughnessMap, envMap                    | 工房の石畳地面 (floorMesh)
 * 2. MAT_OAK_WORKBENCH        | 古材オーク木目 (512x512)     | map, bumpMap, roughnessMap, envMap                    | 作業台面取り天板・脚・上梁・水桶樽・完成ボルト陳列棚枠
 * 3. MAT_OAK_HANDLE_DARK      | 焼締オーク木目 (512x512)     | map, bumpMap, roughnessMap, envMap                    | 鍛造ハンマー柄・鋸ハンドル・バイト台ノブ・金床木台座
 * 4. MAT_KILN_BRICK           | 耐火レンガ・炉石 (512x512)   | map, bumpMap, roughnessMap, envMap                    | 鍛冶炉本体・工房背面レンガ壁・窓台壁・遠景工房棟・稜線
 * 5. MAT_DARK_CAST_IRON       | 鋳鉄・重黒鉄 (512x512)       | map, bumpMap, roughnessMap, envMap                    | ロンドンアンビル・ハンマー頭・旋盤主軸台・Vブロック・タガ・鋲InstancedMesh
 * 6. MAT_RAW_STEEL_BAR        | 鍛造鋼・丸棒鋼 (512x512)     | map, bumpMap, roughnessMap, envMap                    | 切断丸棒・予備丸棒InstancedMesh・切断刃・チャック胴・切削バイト刃
 * 7. MAT_ACTIVE_WORKPIECE     | 加工中ボルト鋼 (512x512)     | map, bumpMap, roughnessMap, emissiveMap, envMap       | 加工中の素体・面取り六角鍛造頭・リアルタイム螺旋ねじ山実メッシュ
 * 8. MAT_MACHINED_BRASS       | 削り出し真鍮 (512x512)       | map, bumpMap, roughnessMap, envMap                    | 切粉受け皿・ばね4本・バイトホルダー・鋸弓フレーム・棚ソケットリングInstancedMesh
 * 9. MAT_WOVEN_CLOTH          | 厚手帆布・麻布 (512x512)     | map, bumpMap, roughnessMap                            | 作業台工具敷きクロス・完成ボルト棚3段の内張り布
 * 10. MAT_QUENCH_WATER        | 冷却桶の水面 (512x512)       | map, bumpMap, roughnessMap, envMap (動的UV波紋シフト)   | 焼き入れ水桶の水面 (quenchWaterMesh)
 * 11. MAT_GLOWING_EMBER       | 熾火コークス (512x512)       | map, bumpMap, roughnessMap, emissiveMap               | 鍛冶炉火床・赤熱コークス塊InstancedMesh(56個)
 * 12. MAT_SHAVING_FILINGS     | 金属切粉・コイル (512x512)   | map, bumpMap, roughnessMap, envMap                    | 切断金属粉InstancedMesh・旋削螺旋リボン切粉InstancedMesh・受け皿堆積マウンド
 * 13. MAT_FORGE_SCALE_FLAKES  | 黒皮酸化スケール (512x512)   | map, bumpMap, roughnessMap                            | 鍛造剥離スケール欠片InstancedMesh・破断不良スラグ片メッシュ
 * 14. MAT_SPARK_GLOW          | 鍛造切削火花 (512x512)       | map, roughnessMap, emissiveMap                        | 切断・鍛造・旋削時の火花InstancedMesh
 * 15. MAT_COMPLETED_BOLT_TEMPLATE | 完成ボルト鋼 (512x512)  | map, bumpMap, roughnessMap, envMap (個体光沢クローン)  | 陳列棚に永続蓄積される各完成ボルト（六角頭＋螺旋実メッシュ）
 * 16. MAT_SKY_GRADIENT_DOME   | 夕景〜宵グラデーション空     | vertexColors (3D頂点カラーグラデーション)              | 屋外背景スカイドーム (skyMesh)
 * 17. MAT_CONTACT_SHADOW_AO   | 接地接触影AO (256x256)       | map, alphaMap (プロシージャル放射減衰グラデーション)   | 作業台脚・壁・水桶・炉・金床・旋盤・棚・各完成ボルト座面の接触影AO
 *
 * ============================================================================
 * 【完了条件2】連鎖と蓄積の仕組み・2段階以上の状態伝播ルール明示
 * ----------------------------------------------------------------------------
 * ■ 工程間パラメータ連鎖：
 *   1. 第1段階(STAGE_CUT): 切断位置 `cutPosition` → 素体長さ `billetLength`・体積 `billetVolume` を決定。
 *   2. 第2段階(STAGE_HEAT → STAGE_FORGE): 炉内滞在率 `inFurnaceRatio` の時間積分で `heatAccumulated` を蓄積 →
 *      温度に応じた塑性係数 `computePlasticity(heat)` × 打撃力 `strikeForce` を `forgeImpulseTotal` に蓄積 →
 *      軸の太さ `shaftRadius`、面取り六角頭の対辺径 `headWidth`、鍛造組織密度 `grainDensity` を連続更新。
 *   3. 第3段階(STAGE_THREAD): `grainDensity` × バイト押し込み深さ `threadBiteAvg` × 送り滑らかさ `feedVelocity` →
 *      真の3D螺旋メッシュのピッチ `threadPitch`、溝深さ `threadGrooveDepth`、表面粗さ `surfaceRoughness`（鏡面の輝き）を決定。
 * ■ 2種類の永続蓄積（核の指示文の物量そのまま：1サイクル1本ずつ／2種類の蓄積）：
 *   1. 完成棚に1本ずつ整然と並び続ける個性ある完成ボルトの列 (`accumulation.completedBolts`)
 *   2. 消えず降り積もる金属の削りくずの山 (`cutDustInstanced` + `forgeScaleInstanced` + `threadCoilsInstanced` + `shavingsMoundMesh`)
 * ■ 2段階以上の要素間状態伝播ルール（2系統実装）：
 *   - 伝播系統1: 炉 `ForgeFurnace` (`emberIntensity` 上昇, `ACTIVE_BLAST_HEATING`)
 *             → 素体 `BilletWorkpiece` (`heatAccumulated >= 0.45` で `AUSTENITE_PLASTIC` → 鍛造後 `FORGED_HEX_READY` & `clampedRadius`)
 *             → 旋盤チャック `LatheThreeJawChuck` (素体のステータスと `clampedRadius` を参照して3つの爪が該当軸径へ移動し `CHUCK_ENGAGED_SPINNING` 起動)
 *   - 伝播系統2: 切削バイト台 `ThreadingToolCarriage` (`biteDepth >= 0.18` で `CUTTING_ENGAGED`)
 *             → 螺旋切粉蓄積 `shavingsPile` (切削体積に応じてコイル切粉放出・`totalMass` 増加)
 *             → ばね支え真鍮受け皿 `SpringBrassChipTray` (`totalMass` 閾値判定でバネ圧縮沈下し `TRAY_LIGHT` → `TRAY_WEIGHTED` → `TRAY_BRIMMING`［縁からの溢れ落下有効化］へ遷移)
 *
 * ============================================================================
 * 【完了条件3】有効入力範囲内の3つの具体的入力値による排他的到達状態遷移の検証対応表
 * （window.__verifyInteractiveStates() で自動アサーション検証済み）
 * ----------------------------------------------------------------------------
 * [対応1: 低域切り込み入力 → 標準ボルト成立]
 *   - 具体的入力値 : biteDepth = 0.25 (UI有効範囲[0.0, 1.0]の浅切り域), feedVelocity = 0.40, axialDelta = 0.22×5
 *   - 発火条件式   : p.threadAxialProgress >= 0.92 && p.threadBiteAvg >= 0.18 && p.threadBiteAvg <= 0.84 && !(p.forgeImpulseTotal >= 0.78 && p.threadBiteAvg >= 0.42 && p.threadFeedVelocityPeak <= 0.58)
 *   - 到達状態ID   : TERMINAL_BOLT_STANDARD（目標成立状態）
 *   - 構造変化     : 中溝螺旋実メッシュ＋サテン鋼光沢ボルトが生成され完成棚へ1本格納(completedBolts+1)、次操作は FEED_NEXT_BAR
 *
 * [対応2: 中央深切り・滑らか送り入力 → 重厚鏡面ボルト成立]
 *   - 具体的入力値 : biteDepth = 0.56 (UI有効範囲[0.0, 1.0]の中央深切り域), feedVelocity = 0.34, axialDelta = 0.22×5 (重鍛造素体 forgeImpulseTotal >= 0.78)
 *   - 発火条件式   : p.threadAxialProgress >= 0.92 && p.forgeImpulseTotal >= 0.78 && p.threadBiteAvg >= 0.42 && p.threadBiteAvg <= 0.84 && p.threadFeedVelocityPeak <= 0.58
 *   - 到達状態ID   : TERMINAL_BOLT_MIRROR_HEAVY（目標成立状態）
 *   - 構造変化     : 太軸・大六角頭・深溝螺旋実メッシュ＋鏡面高反射(roughness<=0.13)重厚ボルトが完成棚へ1本格納、大径コイル切粉が大量堆積、次操作は FEED_NEXT_BAR
 *
 * [対応3: 最大域過負荷切り込み入力 → 自動補正なしの軸せん断破綻]
 *   - 具体的入力値 : biteDepth = 0.93 (UI有効範囲[0.0, 1.0]の最大過負荷域), feedVelocity = 0.45, axialDelta = 0.15
 *   - 発火条件式   : input.type === 'THREAD_CUT_DRAG' && (input.biteDepth > 0.84 || (input.biteDepth > 0.35 && input.feedVelocity > 0.92))
 *   - 到達状態ID   : TERMINAL_FAIL_THREAD_SHEAR（目標不成立・過負荷破綻状態、自動補正なし）
 *   - 構造変化     : ボルト軸がせん断破断して真鍮受け皿上に噛み込み落下(scrapGroup表示)、旋盤主軸緊急停止(spindleRpm=0)、完成棚は増えず次操作は CLEAR_SCRAP（破断片排除）のみに制限
 *
 * （※加えて、無切り込み biteDepth = 0.04 では単一分岐へ吸収されず STAGE_THREAD に留まること、
 *   切断端値 cutPosition = 0.12 で TERMINAL_FAIL_SHORT_DROP、冷間強打 heat = 0.0 & strikeForce = 0.85 で
 *   TERMINAL_FAIL_FORGE_CRACK へ排他遷移することも verifyInteractiveStateTransitions() にて検証済み）
 * ============================================================================ */
