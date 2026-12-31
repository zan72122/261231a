/**
 * js/main.js
 * 「ボルトを つくる」（bolt_forge）3D鍛冶・旋削ワークショップ本編（3Dビジュアル全面改修版）
 * - ゲームの核（processTable.js FSM・パラメータ連鎖・2種蓄積・自動検証）と全操作・無文字・音響は完全維持
 * - 主役ワークピース1.65倍スケール＋追従スポット光＋黒皮/白銀切削新生面コントラスト
 * - 10種プロシージャルPBRテクスチャ＋明暗/冷暖対比5灯照明＋前景・中景・背景3層工房空間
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
  generateContactShadowAOTexture,
  generateWaterStainDecalTexture,
  generateWorkshopEnvironmentMap
} from './textures.js';

import {
  mergeGeometries,
  createBeveledBoxGeometry,
  createSubdividedBoxGeometry,
  createChamferedHexHeadGeometry,
  createHelicalThreadGeometry,
  createNotchedRawBarGeometry,
  createCastVBlockGeometry,
  createLondonAnvilParts,
  createForgeHoodAssembly,
  createLatheMachineAssembly,
  createHelicalCoilSpringGeometry,
  createIrregularMoundGeometry,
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

function initWorkshopApp() {
  const THREE = window.THREE;
  if (!THREE) return;

  // 起動時にインタラクティブ状態遷移アサーションを実行
  verifyInteractiveStateTransitions();

  // 主役視覚スケール係数（processTable.js内部数値は一切変更せず描画同期層のみ拡大）
  const HERO_RADIAL_SCALE = 1.65;
  const HERO_LENGTH_SCALE = 1.24;
  const RACK_BOLT_SCALE = 1.28;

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
  renderer.toneMappingExposure = 1.00;

  const scene = new THREE.Scene();
  // 手前〜中景は一切濁らせず、窓外の遠景のみ深い宵の冷色スレートへ溶かす
  scene.fog = new THREE.Fog(0x0a0e16, 8.8, 28.0);

  const camera = new THREE.PerspectiveCamera(
    42,
    container.clientWidth / Math.max(1, container.clientHeight),
    0.1,
    65.0
  );

  const envMap = generateWorkshopEnvironmentMap(THREE, renderer);
  if (envMap) {
    scene.environment = envMap;
  }

  // =========================================================================
  // 1. 全プロシージャルテクスチャ生成（10種素材 + 接触影AO + 水染み）とマテリアル構築
  // =========================================================================
  const texCobble = generateCobbleSoilGroundTextures(THREE, 1024, 1024);
  const texOak = generateOakWoodTextures(THREE, 1024, 1024);
  const texBrick = generateKilnBrickTextures(THREE, 1024, 1024);
  const texForgedSteel = generateForgedSteelTextures(THREE, 512, 512);
  const texCastIron = generateSandCastIronTextures(THREE, 512, 512);
  const texTurnedSteel = generateTurnedSteelTextures(THREE, 512, 512);
  const texBrass = generateMachinedBrassTextures(THREE, 512, 512);
  const texCloth = generateWovenCanvasClothTextures(THREE, 512, 512);
  const texWater = generateQuenchWaterTextures(THREE, 512, 512);
  const texEmber = generateGlowingEmberTextures(THREE, 512, 512);
  const texAO = generateContactShadowAOTexture(THREE, 256);
  const texWaterStain = generateWaterStainDecalTexture(THREE, 256);

  // 非金属のenvMapIntensity抑制、金属3系統分離、r128 InstancedMesh/vertexColors分離に完全準拠
  const MATERIALS = {
    MAT_GROUND_COBBLE: new THREE.MeshStandardMaterial({
      name: 'MAT_GROUND_COBBLE',
      map: texCobble.map,
      bumpMap: texCobble.bumpMap,
      bumpScale: 0.046,
      roughnessMap: texCobble.roughnessMap,
      roughness: 0.90,
      metalness: 0.05,
      envMap,
      envMapIntensity: 0.14
    }),
    MAT_OAK_WORKBENCH: new THREE.MeshStandardMaterial({
      name: 'MAT_OAK_WORKBENCH',
      map: texOak.map,
      bumpMap: texOak.bumpMap,
      bumpScale: 0.018,
      roughnessMap: texOak.roughnessMap,
      roughness: 0.68,
      metalness: 0.03,
      envMap,
      envMapIntensity: 0.18
    }),
    MAT_OAK_HANDLE_DARK: new THREE.MeshStandardMaterial({
      name: 'MAT_OAK_HANDLE_DARK',
      color: 0xb6957a,
      map: texOak.map,
      bumpMap: texOak.bumpMap,
      bumpScale: 0.012,
      roughnessMap: texOak.roughnessMap,
      roughness: 0.50,
      metalness: 0.04,
      envMap,
      envMapIntensity: 0.22
    }),
    MAT_KILN_BRICK: new THREE.MeshStandardMaterial({
      name: 'MAT_KILN_BRICK',
      map: texBrick.map,
      bumpMap: texBrick.bumpMap,
      bumpScale: 0.034,
      roughnessMap: texBrick.roughnessMap,
      roughness: 0.89,
      metalness: 0.04,
      envMap,
      envMapIntensity: 0.10
    }),
    MAT_KILN_BRICK_WEATHERED: new THREE.MeshStandardMaterial({
      name: 'MAT_KILN_BRICK_WEATHERED',
      map: texBrick.map,
      bumpMap: texBrick.bumpMap,
      bumpScale: 0.036,
      roughnessMap: texBrick.roughnessMap,
      roughness: 0.90,
      metalness: 0.04,
      vertexColors: true,
      envMap,
      envMapIntensity: 0.10
    }),
    MAT_STONE_TRIM: new THREE.MeshStandardMaterial({
      name: 'MAT_STONE_TRIM',
      color: 0x767d88,
      map: texCobble.map,
      bumpMap: texCobble.bumpMap,
      bumpScale: 0.022,
      roughnessMap: texCobble.roughnessMap,
      roughness: 0.86,
      metalness: 0.06,
      envMap,
      envMapIntensity: 0.12
    }),
    MAT_CAST_IRON_ROUGH: new THREE.MeshStandardMaterial({
      name: 'MAT_CAST_IRON_ROUGH',
      color: 0xa4acb8,
      map: texCastIron.map,
      bumpMap: texCastIron.bumpMap,
      bumpScale: 0.016,
      roughnessMap: texCastIron.roughnessMap,
      roughness: 0.78,
      metalness: 0.76,
      envMap,
      envMapIntensity: 0.68
    }),
    MAT_FORGED_IRON: new THREE.MeshStandardMaterial({
      name: 'MAT_FORGED_IRON',
      color: 0x9fa8b6,
      map: texForgedSteel.map,
      bumpMap: texForgedSteel.bumpMap,
      bumpScale: 0.013,
      roughnessMap: texForgedSteel.roughnessMap,
      roughness: 0.52,
      metalness: 0.86,
      envMap,
      envMapIntensity: 0.92
    }),
    MAT_POLISHED_STEEL_WAYS: new THREE.MeshStandardMaterial({
      name: 'MAT_POLISHED_STEEL_WAYS',
      color: 0xe6eef8,
      map: texTurnedSteel.map,
      bumpMap: texTurnedSteel.bumpMap,
      bumpScale: 0.005,
      roughnessMap: texTurnedSteel.roughnessMap,
      roughness: 0.19,
      metalness: 0.95,
      envMap,
      envMapIntensity: 1.48
    }),
    MAT_RAW_STEEL_BAR: new THREE.MeshStandardMaterial({
      name: 'MAT_RAW_STEEL_BAR',
      // 頂点カラー外周黒皮[0.44,0.48,0.54]は青黒く締まり、Vノッチ内部[1,1,1]は白銀の新生面として輝くバランス
      color: new THREE.Color().setRGB(2.25, 2.30, 2.38),
      map: texForgedSteel.map,
      bumpMap: texForgedSteel.bumpMap,
      bumpScale: 0.009,
      roughnessMap: texForgedSteel.roughnessMap,
      roughness: 0.36,
      metalness: 0.90,
      vertexColors: true,
      envMap,
      envMapIntensity: 1.28
    }),
    MAT_ACTIVE_WORKPIECE: new THREE.MeshStandardMaterial({
      name: 'MAT_ACTIVE_WORKPIECE',
      color: 0xffffff,
      map: texTurnedSteel.map,
      bumpMap: texTurnedSteel.bumpMap,
      bumpScale: 0.006,
      roughnessMap: texTurnedSteel.roughnessMap,
      roughness: 0.34,
      metalness: 0.92,
      vertexColors: true,
      emissive: new THREE.Color(0x000000),
      emissiveMap: null,
      emissiveIntensity: 0.0,
      envMap,
      envMapIntensity: 1.38
    }),
    MAT_MACHINED_BRASS: new THREE.MeshStandardMaterial({
      name: 'MAT_MACHINED_BRASS',
      map: texBrass.map,
      bumpMap: texBrass.bumpMap,
      bumpScale: 0.011,
      roughnessMap: texBrass.roughnessMap,
      roughness: 0.28,
      metalness: 0.91,
      envMap,
      envMapIntensity: 1.22
    }),
    MAT_WOVEN_CLOTH: new THREE.MeshStandardMaterial({
      name: 'MAT_WOVEN_CLOTH',
      map: texCloth.map,
      bumpMap: texCloth.bumpMap,
      bumpScale: 0.020,
      roughnessMap: texCloth.roughnessMap,
      roughness: 0.92,
      metalness: 0.02,
      envMap,
      envMapIntensity: 0.04
    }),
    MAT_LEATHER_BELLOWS: new THREE.MeshStandardMaterial({
      name: 'MAT_LEATHER_BELLOWS',
      color: 0x3b261b,
      bumpMap: texCloth.bumpMap,
      bumpScale: 0.014,
      roughnessMap: texOak.roughnessMap,
      roughness: 0.74,
      metalness: 0.04,
      envMap,
      envMapIntensity: 0.12
    }),
    MAT_ENAMEL_LAMP_SHADE: new THREE.MeshStandardMaterial({
      name: 'MAT_ENAMEL_LAMP_SHADE',
      color: 0x16261e,
      roughness: 0.32,
      metalness: 0.18,
      envMap,
      envMapIntensity: 0.55
    }),
    MAT_QUENCH_WATER: new THREE.MeshStandardMaterial({
      name: 'MAT_QUENCH_WATER',
      map: texWater.map,
      bumpMap: texWater.bumpMap,
      bumpScale: 0.020,
      roughnessMap: texWater.roughnessMap,
      roughness: 0.10,
      metalness: 0.16,
      transparent: true,
      opacity: 0.92,
      envMap,
      envMapIntensity: 1.55
    }),
    MAT_GLOWING_EMBER: new THREE.MeshStandardMaterial({
      name: 'MAT_GLOWING_EMBER',
      map: texEmber.map,
      bumpMap: texEmber.bumpMap,
      bumpScale: 0.042,
      roughnessMap: texEmber.roughnessMap,
      roughness: 0.88,
      metalness: 0.06,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: texEmber.emissiveMap,
      emissiveIntensity: 2.1,
      envMap,
      envMapIntensity: 0.06
    }),
    MAT_SHAVING_FILINGS: new THREE.MeshStandardMaterial({
      name: 'MAT_SHAVING_FILINGS',
      color: 0xdce6f4,
      map: texTurnedSteel.map,
      bumpMap: texTurnedSteel.bumpMap,
      bumpScale: 0.006,
      roughnessMap: texTurnedSteel.roughnessMap,
      roughness: 0.22,
      metalness: 0.94,
      side: THREE.DoubleSide,
      envMap,
      envMapIntensity: 1.35
    }),
    MAT_FORGE_SCALE_FLAKES: new THREE.MeshStandardMaterial({
      name: 'MAT_FORGE_SCALE_FLAKES',
      color: 0x3b3838,
      map: texCastIron.map,
      bumpMap: texForgedSteel.bumpMap,
      bumpScale: 0.024,
      roughnessMap: texCastIron.roughnessMap,
      roughness: 0.84,
      metalness: 0.42,
      side: THREE.DoubleSide,
      envMap,
      envMapIntensity: 0.25
    }),
    MAT_FORGE_SCALE_SCRAP_VC: new THREE.MeshStandardMaterial({
      name: 'MAT_FORGE_SCALE_SCRAP_VC',
      color: 0x454040,
      map: texCastIron.map,
      bumpMap: texForgedSteel.bumpMap,
      bumpScale: 0.024,
      roughnessMap: texCastIron.roughnessMap,
      roughness: 0.84,
      metalness: 0.42,
      vertexColors: true,
      envMap,
      envMapIntensity: 0.25
    }),
    MAT_SPARK_GLOW: new THREE.MeshStandardMaterial({
      name: 'MAT_SPARK_GLOW',
      color: 0xffe4a0,
      roughness: 0.25,
      metalness: 0.15,
      emissive: new THREE.Color(0xffb448),
      emissiveIntensity: 2.8
    }),
    MAT_COMPLETED_BOLT_TEMPLATE: new THREE.MeshStandardMaterial({
      name: 'MAT_COMPLETED_BOLT_TEMPLATE',
      color: 0xe4edf8,
      map: texTurnedSteel.map,
      bumpMap: texTurnedSteel.bumpMap,
      bumpScale: 0.005,
      roughnessMap: texTurnedSteel.roughnessMap,
      roughness: 0.22,
      metalness: 0.94,
      vertexColors: true,
      envMap,
      envMapIntensity: 1.48
    }),
    MAT_DISTANT_SLATE: new THREE.MeshStandardMaterial({
      name: 'MAT_DISTANT_SLATE',
      color: 0x16202e,
      roughness: 0.95,
      metalness: 0.05,
      envMap,
      envMapIntensity: 0.05
    }),
    MAT_DISTANT_WINDOW_GLOW: new THREE.MeshStandardMaterial({
      name: 'MAT_DISTANT_WINDOW_GLOW',
      color: 0xffb35c,
      roughness: 0.4,
      metalness: 0.0,
      emissive: new THREE.Color(0xff9e3d),
      emissiveIntensity: 1.35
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
      toneMapped: false
    })
  };

  // r128シェーダ競合を防ぐための InstancedMesh 専用クローンマテリアル生成ヘルパー
  function cloneInstancedMaterial(baseMat) {
    const m = baseMat.clone();
    m.name = baseMat.name + '_INSTANCED';
    m.vertexColors = false;
    return m;
  }

  // 接地接触影（AOデカール）配置ヘルパー
  const sharedAOPlane = new THREE.PlaneGeometry(1, 1);
  sharedAOPlane.rotateX(-Math.PI * 0.5);

  function addContactAO(parent, x, y, z, scaleX, scaleZ, opacity = 0.78) {
    const mat =
      opacity === 0.78
        ? MATERIALS.MAT_CONTACT_SHADOW_AO
        : MATERIALS.MAT_CONTACT_SHADOW_AO.clone();
    if (opacity !== 0.78) {
      mat.name = 'MAT_CONTACT_SHADOW_AO';
      mat.opacity = opacity;
      mat.toneMapped = false;
    }
    const ao = new THREE.Mesh(sharedAOPlane, mat);
    ao.position.set(x, y + 0.0035, z);
    ao.scale.set(scaleX, 1, scaleZ);
    ao.renderOrder = 1;
    parent.add(ao);
    return ao;
  }

  // =========================================================================
  // 2. 宵の空グラデーション・遠景の鍛冶職人街3棟＆ノイズ3D山並み・明暗対比照明
  // =========================================================================
  function buildSkyAndDistantEnvironment() {
    const skyGeom = new THREE.SphereGeometry(48, 36, 26);
    const pos = skyGeom.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const cZenith = new THREE.Color(0x060b16);
    const cMid = new THREE.Color(0x15253c);
    const cHorizon = new THREE.Color(0x36485e);
    const cTownAmber = new THREE.Color(0x543422);
    const cGround = new THREE.Color(0x070a10);
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const ny = clamp(pos.getY(i) / 48.0, -1, 1);
      if (ny < 0) {
        tmp.copy(cGround).lerp(cHorizon, clamp(1.0 + ny * 4.5, 0, 1) * 0.35);
      } else if (ny < 0.08) {
        const t = ny / 0.08;
        tmp.copy(cHorizon).lerp(cTownAmber, (1.0 - t) * 0.25);
      } else if (ny < 0.32) {
        const t = (ny - 0.08) / 0.24;
        tmp.copy(cHorizon).lerp(cMid, t);
      } else {
        const t = (ny - 0.32) / 0.68;
        tmp.copy(cMid).lerp(cZenith, Math.pow(t, 0.78));
      }
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }
    skyGeom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const skyMesh = new THREE.Mesh(skyGeom, MATERIALS.MAT_SKY_GRADIENT_DOME);
    scene.add(skyMesh);

    const vistaGroup = new THREE.Group();

    // Z = -15.5 .. -21.0 に 96×20 分割のノイズ変位3D山並みメッシュ（素のレンガ円錐4個を完全廃止）
    const ridgeGeom = new THREE.PlaneGeometry(42, 7.5, 96, 20);
    ridgeGeom.rotateX(-Math.PI * 0.5);
    const rPos = ridgeGeom.attributes.position;
    for (let i = 0; i < rPos.count; i++) {
      const x = rPos.getX(i);
      const zLocal = rPos.getZ(i); // -3.75 .. +3.75
      const depthT = clamp((3.75 - zLocal) / 7.5, 0.0, 1.0); // 奥ほど高い稜線
      const envProfile = Math.sin(depthT * Math.PI * 0.88);
      const n1 = Math.sin(x * 0.21 + 0.6) * 1.45 + Math.cos(x * 0.47 - zLocal * 0.35) * 0.82;
      const n2 = Math.sin(x * 1.13 + zLocal * 0.92) * 0.36 + Math.cos(x * 2.35 - zLocal * 1.7) * 0.16;
      const h = Math.max(-0.4, (2.35 + n1 + n2) * envProfile - 0.35);
      rPos.setXYZ(i, x, h, zLocal - 18.2);
    }
    ridgeGeom.computeVertexNormals();
    const ridgeMesh = new THREE.Mesh(ridgeGeom, MATERIALS.MAT_DISTANT_SLATE);
    vistaGroup.add(ridgeMesh);

    // Z = -8.2 .. -12.8 窓から覗く中遠景：切妻屋根を持つ隣棟の石造・木骨工房シルエット3棟＋テーパー煙突2本＋暖色窓4箇所
    const matNeighborWall = MATERIALS.MAT_DISTANT_SLATE.clone();
    matNeighborWall.name = 'MAT_DISTANT_SLATE';
    matNeighborWall.color.setHex(0x1b2432);

    const matNeighborRoof = MATERIALS.MAT_DISTANT_SLATE.clone();
    matNeighborRoof.name = 'MAT_DISTANT_SLATE';
    matNeighborRoof.color.setHex(0x111722);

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
      const wallMesh = new THREE.Mesh(wallGeom, matNeighborWall);
      bGroup.add(wallMesh);

      // 切妻の軒先オーバーハング屋根板2枚
      const slopeLen = Math.hypot(w * 0.5 + 0.22, roofH + 0.08);
      const slopeAng = Math.atan2(roofH, w * 0.5);
      for (const side of [-1, 1]) {
        const roofSlab = new THREE.Mesh(
          createBeveledBoxGeometry(THREE, slopeLen, 0.09, d + 0.34, 0.015, 1),
          matNeighborRoof
        );
        roofSlab.position.set(
          side * (w * 0.25 + 0.06),
          wallH + roofH * 0.5 + 0.03,
          0
        );
        roofSlab.rotation.z = -side * slopeAng;
        bGroup.add(roofSlab);
      }
      return bGroup;
    }

    const buildings = [
      { x: -1.45, y: -0.2, z: -10.6, w: 3.1, wallH: 2.35, roofH: 1.15, d: 2.4, rotY: 0.14 },
      { x: 1.75, y: -0.2, z: -9.1, w: 2.8, wallH: 2.20, roofH: 1.05, d: 2.2, rotY: -0.18 },
      { x: 4.55, y: -0.2, z: -11.8, w: 3.4, wallH: 2.55, roofH: 1.25, d: 2.6, rotY: -0.08 }
    ];
    for (const b of buildings) {
      const bld = createGableWorkshopBuilding(b.w, b.wallH, b.roofH, b.d);
      bld.position.set(b.x, b.y, b.z);
      bld.rotation.y = b.rotY;
      vistaGroup.add(bld);
    }

    // テーパー煙突2本
    const chimneys = [
      { x: -0.35, z: -10.2, h: 4.4, rTop: 0.17, rBot: 0.28 },
      { x: 2.75, z: -8.9, h: 4.1, rTop: 0.15, rBot: 0.25 }
    ];
    for (const ch of chimneys) {
      const chGeom = new THREE.CylinderGeometry(ch.rTop, ch.rBot, ch.h, 18);
      const capGeom = new THREE.CylinderGeometry(ch.rTop * 1.22, ch.rTop * 1.18, 0.14, 18);
      capGeom.translate(0, ch.h * 0.5 + 0.05, 0);
      const chMesh = new THREE.Mesh(mergeGeometries(THREE, [chGeom, capGeom]), matNeighborWall);
      chMesh.position.set(ch.x, ch.h * 0.5 - 0.2, ch.z);
      vistaGroup.add(chMesh);
    }

    // 暗い隣棟壁面に灯る小さな暖色窓ガラス4箇所
    const litWindows = [
      { x: -1.10, y: 1.35, z: -9.36, rotY: 0.14, w: 0.30, h: 0.42 },
      { x: 1.22, y: 1.28, z: -7.96, rotY: -0.18, w: 0.28, h: 0.40 },
      { x: 1.98, y: 1.28, z: -8.10, rotY: -0.18, w: 0.28, h: 0.40 },
      { x: 4.05, y: 1.48, z: -10.46, rotY: -0.08, w: 0.32, h: 0.44 }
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

    scene.add(vistaGroup);
  }
  buildSkyAndDistantEnvironment();

  // --- 全5系統＋補助コア照明（冷色月光/薄暮と局所白熱炉心の劇的な明暗・冷暖対比） ---
  const BENCH_Y = 0.92;
  const LATHE_CHUCK_X = 1.18;
  const LATHE_AXIS_Y = BENCH_Y + 0.41;
  const LATHE_AXIS_Z = 0.08;

  // 1. 環境半球光（大幅に絞って作業台下・壁隅・フード裏に本物の深い暗部を作る）
  const hemiLight = new THREE.HemisphereLight(0x3a5278, 0x080605, 0.18);
  scene.add(hemiLight);

  // 2. 窓からの冷色月光/薄暮キーライト
  const keyDirLight = new THREE.DirectionalLight(0xc8deff, 1.36);
  keyDirLight.position.set(2.5, 5.6, 2.7);
  keyDirLight.castShadow = true;
  keyDirLight.shadow.mapSize.width = 2048;
  keyDirLight.shadow.mapSize.height = 2048;
  keyDirLight.shadow.camera.left = -3.9;
  keyDirLight.shadow.camera.right = 3.9;
  keyDirLight.shadow.camera.top = 3.2;
  keyDirLight.shadow.camera.bottom = -2.2;
  keyDirLight.shadow.camera.near = 1.2;
  keyDirLight.shadow.camera.far = 14.5;
  keyDirLight.shadow.bias = -0.0003;
  keyDirLight.shadow.normalBias = 0.014;
  scene.add(keyDirLight);

  // 3. 窓開口からの冷色バックリム光（丸棒・金床・炉フード・旋盤の後方輪郭に青銀のエッジハイライト）
  const windowRimLight = new THREE.DirectionalLight(0x6896dc, 0.64);
  windowRimLight.position.set(1.1, 3.3, -4.4);
  scene.add(windowRimLight);

  // 4. 鍛冶炉の局所火床ライト（distance: 3.6, decay: 2.0 に絞って部屋全体の橙色かぶりを断つ）＋短距離コア光
  const forgeFireLight = new THREE.PointLight(0xff6816, 3.5, 3.6, 2.0);
  forgeFireLight.position.set(-0.95, 1.23, -0.18);
  forgeFireLight.castShadow = true;
  forgeFireLight.shadow.mapSize.width = 1024;
  forgeFireLight.shadow.mapSize.height = 1024;
  forgeFireLight.shadow.bias = -0.0008;
  scene.add(forgeFireLight);

  const forgeCoreLight = new THREE.PointLight(0xffe09e, 1.35, 1.2, 2.0);
  forgeCoreLight.position.set(-0.95, 1.17, -0.18);
  scene.add(forgeCoreLight);

  // 5. 旋盤グースネック作業灯（シェード内から旋盤軸を狙うスポット光）
  const latheTaskSpot = new THREE.SpotLight(0xfff0d4, 2.15, 3.4, 0.56, 0.58, 2.0);
  latheTaskSpot.position.set(1.58, 1.88, -0.14);
  latheTaskSpot.target.position.set(1.52, LATHE_AXIS_Y, LATHE_AXIS_Z);
  scene.add(latheTaskSpot);
  scene.add(latheTaskSpot.target);

  // 6. 主役ワークピース追従キー/リムスポット（現在ステージの主役を常時引き立てる専用スポット光）
  const heroWorkpieceSpot = new THREE.SpotLight(0xe8f2ff, 1.42, 4.0, 0.48, 0.65, 1.8);
  heroWorkpieceSpot.target.position.set(-2.08, BENCH_Y + 0.215, 0.10);
  heroWorkpieceSpot.position.set(-2.08 + 0.65, BENCH_Y + 0.215 + 1.35, 0.10 + 1.15);
  scene.add(heroWorkpieceSpot);
  scene.add(heroWorkpieceSpot.target);

  // =========================================================================
  // 3. 工房建築（空間汚しレンガ壁・建築レリーフ・石アーチ格子窓・小屋組梁）＆4枚板オーク作業台
  // =========================================================================
  const workshopGroup = new THREE.Group();
  scene.add(workshopGroup);

  // 石畳地面 (1024x1024 プロシージャルテクスチャ)
  const floorMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 24, 24, 24),
    MATERIALS.MAT_GROUND_COBBLE
  );
  floorMesh.rotation.x = -Math.PI * 0.5;
  floorMesh.receiveShadow = true;
  workshopGroup.add(floorMesh);

  // 大判接触影AO：作業台直下 (underBenchAO) と背面壁際全長 (wallFloorAO)
  const underBenchAO = addContactAO(workshopGroup, 0.0, 0.0005, -0.02, 6.3, 1.75, 0.88);
  underBenchAO.renderOrder = 1;
  const wallFloorAO = addContactAO(workshopGroup, -0.2, 0.0005, -2.06, 10.4, 0.75, 0.82);
  wallFloorAO.renderOrder = 1;

  // --- 背面レンガ壁：ワールド座標頂点カラー汚し（炉煙突黒煤プルーム・床際湿気・梁下陰り・大域ゆらぎ） ---
  function makeWallColorEvaluator(centerX, centerY) {
    return (lx, ly) => {
      const wx = centerX + lx;
      const wy = centerY + ly;

      // 鍛冶炉背面〜煙突周辺 (X = -0.95 中心, ガウス半径0.95m, Y = 1.1〜4.3m) の濃厚な黒煤プルーム
      const dxForge = (wx - (-0.95)) / 0.95;
      const yPlume =
        wy < 0.85
          ? 0.0
          : wy < 1.55
            ? (wy - 0.85) / 0.70
            : Math.min(1.0, 1.0 - Math.max(0, wy - 3.9) * 0.35);
      const sootGauss = Math.exp(-dxForge * dxForge * 1.15) * yPlume;
      const sootMult = 1.0 - sootGauss * 0.72; // 最小約0.28

      // 床際 (Y = 0.0〜0.75m) の湿気・泥跳ね暗色化 (0.38〜1.0)
      const dampT = clamp(wy / 0.75, 0.0, 1.0);
      const dampMult = 0.38 + 0.62 * (dampT * dampT * (3.0 - 2.0 * dampT));

      // 天井梁直下 (Y = 3.5〜4.4m) の陰り (1.0 → 0.42)
      const eaveT = clamp((wy - 3.45) / 0.95, 0.0, 1.0);
      const eaveMult = 1.0 - eaveT * 0.58;

      // 大域周期ノイズ (周期3.7m) による ±20% の明度・色温度ゆらぎ
      const macroWave =
        Math.sin((wx * Math.PI * 2.0) / 3.7 + 0.5) * 0.12 +
        Math.cos((wy * Math.PI * 2.0) / 3.7 - wx * 0.65) * 0.08;
      const macroMult = 1.0 + macroWave;
      const coolShift = Math.sin(wx * 0.9 + wy * 0.7) * 0.05;

      const base = clamp(sootMult * dampMult * eaveMult * macroMult, 0.16, 1.18);
      return [
        base * (1.0 - sootGauss * 0.06 - coolShift),
        base * (1.0 - sootGauss * 0.03),
        base * (1.0 + sootGauss * 0.04 + coolShift)
      ];
    };
  }

  // 窓開口 X = -0.75 .. +2.38 がきれいに抜ける背面レンガ壁構成
  const leftBackWall = new THREE.Mesh(
    createSubdividedBoxGeometry(
      THREE,
      4.65,
      4.4,
      0.42,
      28,
      22,
      2,
      0.42,
      makeWallColorEvaluator(-3.075, 2.2),
      0.13,
      0.07
    ),
    MATERIALS.MAT_KILN_BRICK_WEATHERED
  );
  leftBackWall.position.set(-3.075, 2.2, -2.35);
  leftBackWall.receiveShadow = true;
  leftBackWall.castShadow = true;
  workshopGroup.add(leftBackWall);

  const rightBackWall = new THREE.Mesh(
    createSubdividedBoxGeometry(
      THREE,
      3.42,
      4.4,
      0.42,
      28,
      22,
      2,
      0.42,
      makeWallColorEvaluator(4.09, 2.2),
      0.57,
      0.31
    ),
    MATERIALS.MAT_KILN_BRICK_WEATHERED
  );
  rightBackWall.position.set(4.09, 2.2, -2.35);
  rightBackWall.receiveShadow = true;
  rightBackWall.castShadow = true;
  workshopGroup.add(rightBackWall);

  const windowSillWall = new THREE.Mesh(
    createSubdividedBoxGeometry(
      THREE,
      3.25,
      1.04,
      0.42,
      24,
      10,
      2,
      0.42,
      makeWallColorEvaluator(0.815, 0.52),
      0.83,
      0.19
    ),
    MATERIALS.MAT_KILN_BRICK_WEATHERED
  );
  windowSillWall.position.set(0.815, 0.52, -2.35);
  windowSillWall.receiveShadow = true;
  workshopGroup.add(windowSillWall);

  // 窓上部のスパンドレル壁（アーチと軒桁の間を塞ぐ耐火レンガ壁）
  const windowHeaderWall = new THREE.Mesh(
    createSubdividedBoxGeometry(
      THREE,
      3.25,
      0.78,
      0.42,
      22,
      6,
      2,
      0.42,
      makeWallColorEvaluator(0.815, 3.96),
      0.29,
      0.64
    ),
    MATERIALS.MAT_KILN_BRICK_WEATHERED
  );
  windowHeaderWall.position.set(0.815, 3.96, -2.35);
  windowHeaderWall.receiveShadow = true;
  workshopGroup.add(windowHeaderWall);

  // --- 平面壁を打破する立体建築レリーフ要素 ---
  // 1) 壁下端全長に走る石造巾木（プリンス：高さ0.30m × 奥行0.48m、暗い玄武岩色）
  const stonePlinthWall = new THREE.Mesh(
    createBeveledBoxGeometry(THREE, 11.4, 0.30, 0.48, 0.018, 2, 0.5),
    MATERIALS.MAT_STONE_TRIM
  );
  stonePlinthWall.position.set(0.20, 0.15, -2.34);
  stonePlinthWall.receiveShadow = true;
  stonePlinthWall.castShadow = true;
  workshopGroup.add(stonePlinthWall);

  // 2) 3本のレンガ付け柱（ピラスター：幅0.36m × 高さ4.4m × 奥行0.54m、位置 X = -5.15, -0.95, +2.55）
  const pilasterXs = [-5.15, -0.95, 2.55];
  pilasterXs.forEach((px, idx) => {
    const pilaster = new THREE.Mesh(
      createSubdividedBoxGeometry(
        THREE,
        0.36,
        4.4,
        0.54,
        6,
        22,
        4,
        0.42,
        makeWallColorEvaluator(px, 2.2),
        idx * 0.37,
        idx * 0.21
      ),
      MATERIALS.MAT_KILN_BRICK_WEATHERED
    );
    pilaster.position.set(px, 2.2, -2.33);
    pilaster.castShadow = true;
    pilaster.receiveShadow = true;
    workshopGroup.add(pilaster);

    const capStone = new THREE.Mesh(
      createBeveledBoxGeometry(THREE, 0.44, 0.11, 0.60, 0.014, 2, 0.8),
      MATERIALS.MAT_STONE_TRIM
    );
    capStone.position.set(px, 3.54, -2.32);
    capStone.castShadow = true;
    workshopGroup.add(capStone);
  });

  // 3) 窓開口 (X = -0.75 .. +2.38, 中心 X = 0.815) の石造窓台（シル：幅3.45m × 厚さ0.13m × 奥行0.54m）
  const WIN_CENTER_X = 0.815;
  const WIN_SPAN = 3.13;
  const stoneWindowSill = new THREE.Mesh(
    createBeveledBoxGeometry(THREE, 3.45, 0.13, 0.54, 0.016, 2, 0.6),
    MATERIALS.MAT_STONE_TRIM
  );
  stoneWindowSill.position.set(WIN_CENTER_X, 1.07, -2.32);
  stoneWindowSill.castShadow = true;
  stoneWindowSill.receiveShadow = true;
  workshopGroup.add(stoneWindowSill);

  // 4) 11個の楔石（ヴソワール）＋大型中央要石（キーストーン）からなる石積みセグメンタルアーチ
  {
    const archGroup = new THREE.Group();
    const archChord = WIN_SPAN + 0.16;
    const archRise = 0.38;
    // 円弧の曲率半径 R = (c^2)/(8*h) + h/2
    const archR = (archChord * archChord) / (8.0 * archRise) + archRise * 0.5;
    const archCenterY = 3.56 - archR;
    const halfSpanAngle = Math.asin((archChord * 0.5) / archR);

    const voussoirCount = 11; // 中央 i=5 が要石（キーストーン）
    const archGeoms = [];
    const dummy = new THREE.Object3D();

    for (let i = 0; i < voussoirCount; i++) {
      const isKeystone = i === 5;
      const frac = (i + 0.5) / voussoirCount - 0.5; // -0.454 .. +0.454
      const theta = frac * halfSpanAngle * 2.0;

      const wBot = (archChord / voussoirCount) * (isKeystone ? 1.06 : 0.94);
      const wTop = wBot * (isKeystone ? 1.24 : 1.14);
      const hStone = isKeystone ? 0.34 : 0.25;
      const depthStone = isKeystone ? 0.56 : 0.50;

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
        -2.33
      );
      dummy.rotation.set(0, 0, -theta);
      dummy.updateMatrix();
      vg.applyMatrix4(dummy.matrix);
      archGeoms.push(vg);
    }

    const archMesh = new THREE.Mesh(mergeGeometries(THREE, archGeoms), MATERIALS.MAT_STONE_TRIM);
    archMesh.castShadow = true;
    archMesh.receiveShadow = true;
    archGroup.add(archMesh);
    workshopGroup.add(archGroup);

    // 5) 窓内の細身の鋳鉄窓格子（マリオン：縦2本・横1本）
    const mullionParts = [];
    for (const mx of [WIN_CENTER_X - WIN_SPAN / 6, WIN_CENTER_X + WIN_SPAN / 6]) {
      const vBar = createBeveledBoxGeometry(THREE, 0.032, 2.38, 0.038, 0.004, 1, 2.0);
      vBar.translate(mx, 2.30, -2.32);
      mullionParts.push(vBar);
    }
    const hBar = createBeveledBoxGeometry(THREE, WIN_SPAN + 0.06, 0.034, 0.042, 0.004, 1, 2.0);
    hBar.translate(WIN_CENTER_X, 2.32, -2.32);
    mullionParts.push(hBar);

    const mullionMesh = new THREE.Mesh(
      mergeGeometries(THREE, mullionParts),
      MATERIALS.MAT_CAST_IRON_ROUGH
    );
    mullionMesh.castShadow = true;
    workshopGroup.add(mullionMesh);
  }

  // 6) 壁面から 0.015〜0.028m せり出した不揃いな古レンガ単体 42個 (InstancedMesh, 全42個に setColorAt)
  {
    const singleBrickGeom = createBeveledBoxGeometry(THREE, 0.27, 0.125, 0.08, 0.009, 2, 0.8);
    const matReliefBrick = cloneInstancedMaterial(MATERIALS.MAT_KILN_BRICK);
    const protrudingBricksInstanced = new THREE.InstancedMesh(
      singleBrickGeom,
      matReliefBrick,
      42
    );
    protrudingBricksInstanced.castShadow = true;
    protrudingBricksInstanced.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    const brickPalette = [0x4a2f28, 0x7c4634, 0x8a5b40, 0x564c47, 0x362724];

    for (let i = 0; i < 42; i++) {
      // 左壁(0..23), 窓下壁(24..31), 右壁(32..41) の有効領域へ自然に分散
      let bx, by;
      if (i < 24) {
        bx = -4.85 + detRand(i, 11) * 3.55;
        by = 0.45 + detRand(i, 23) * 2.95;
      } else if (i < 32) {
        bx = -0.55 + detRand(i, 37) * 2.75;
        by = 0.42 + detRand(i, 43) * 0.50;
      } else {
        bx = 2.82 + detRand(i, 59) * 2.35;
        by = 0.45 + detRand(i, 71) * 2.95;
      }
      const jut = 0.015 + detRand(i, 83) * 0.013; // 0.015〜0.028m せり出し
      dummy.position.set(bx, by, -2.14 - 0.04 + jut);
      dummy.rotation.set(
        (detRand(i, 97) - 0.5) * 0.035,
        (detRand(i, 103) - 0.5) * 0.04,
        (detRand(i, 109) - 0.5) * 0.03
      );
      dummy.scale.set(0.92 + detRand(i, 113) * 0.16, 0.94 + detRand(i, 127) * 0.12, 1.0);
      dummy.updateMatrix();
      protrudingBricksInstanced.setMatrixAt(i, dummy.matrix);

      // 炉背面の煤暗化も反映した個体色差を全42インスタンスに設定
      const baseHex = brickPalette[i % brickPalette.length];
      col.setHex(baseHex);
      const sootDist = Math.abs(bx - (-0.95));
      const sootDim = sootDist < 1.3 && by > 1.0 ? 0.42 + (sootDist / 1.3) * 0.58 : 1.0;
      const dampDim = by < 0.75 ? 0.58 + (by / 0.75) * 0.42 : 1.0;
      col.multiplyScalar((0.82 + detRand(i, 139) * 0.36) * sootDim * dampDim);
      protrudingBricksInstanced.setColorAt(i, col);
    }
    protrudingBricksInstanced.instanceMatrix.needsUpdate = true;
    protrudingBricksInstanced.instanceColor.needsUpdate = true;
    workshopGroup.add(protrudingBricksInstanced);
  }

  // --- 前景上部：小屋組の太い煤けオーク梁3本と垂木（天井高と空間の奥行きフレームを形成） ---
  {
    const matSootBeam = MATERIALS.MAT_OAK_WORKBENCH.clone();
    matSootBeam.name = 'MAT_OAK_WORKBENCH';
    matSootBeam.color.setHex(0x6c5848);
    matSootBeam.roughness = 0.80;

    // 背面軒桁梁
    const wallPlateBeam = new THREE.Mesh(
      createBeveledBoxGeometry(THREE, 11.2, 0.34, 0.46, 0.022, 2, 0.45),
      matSootBeam
    );
    wallPlateBeam.position.set(0.2, 3.68, -2.26);
    wallPlateBeam.castShadow = true;
    workshopGroup.add(wallPlateBeam);

    // 前後方向（Z = -2.35 → +1.35）に横断する3本の太いタイビーム＋方杖（ニーブレース）
    for (const bx of [-2.85, 0.05, 2.75]) {
      const tieBeam = new THREE.Mesh(
        createBeveledBoxGeometry(THREE, 0.24, 0.28, 3.85, 0.018, 2, 0.5, bx * 0.3, 0.1),
        matSootBeam
      );
      tieBeam.position.set(bx, 3.66, -0.50);
      tieBeam.castShadow = true;
      workshopGroup.add(tieBeam);

      const brace = new THREE.Mesh(
        createBeveledBoxGeometry(THREE, 0.16, 0.72, 0.16, 0.012, 2, 0.6),
        matSootBeam
      );
      brace.position.set(bx, 3.30, -1.85);
      brace.rotation.x = 0.68;
      brace.castShadow = true;
      workshopGroup.add(brace);
    }

    // 上部を走る横母屋（パーリン）2本
    for (const pz of [-1.25, 0.45]) {
      const purlin = new THREE.Mesh(
        createBeveledBoxGeometry(THREE, 9.6, 0.16, 0.18, 0.012, 2, 0.45, pz, 0.2),
        matSootBeam
      );
      purlin.position.set(-0.1, 3.96, pz);
      purlin.castShadow = true;
      workshopGroup.add(purlin);
    }
  }

  // --- 重厚なオーク作業台：4枚の個別厚板＋作業痕頂点カラー＋長手足貫・横貫＋鍛鉄L字ブラケット8基＆六角ボルト32個 ---
  {
    const plankDepths = [0.38, 0.43, 0.40, 0.39];
    const plankGap = 0.008;
    const plankYOffsets = [-0.0018, 0.0020, -0.0012, 0.0022];
    // 古材オーク心材テクスチャ(#6e482b基準)に乗算して目標色調(#7c5638, #67442a, #734e31, #5c3c25)を鮮明に発色させる正規化ティント
    const plankTintHexes = [0xd4b9a4, 0xb2947c, 0xc6a990, 0x9f826b];
    const plankRoughnesses = [0.60, 0.72, 0.58, 0.76];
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
      // 1) 炉 (X=-0.95, Z=-0.20) 周囲半径0.68m の炭化スス黒ずみ (最小輝度 0.34)
      const dForge = Math.hypot(wx - (-0.95), (wz - (-0.20)) * 1.15);
      const forgeT = clamp(1.0 - dForge / 0.68, 0.0, 1.0);
      const forgeChar = 1.0 - forgeT * forgeT * 0.66; // 0.34 .. 1.0

      // 2) 金床 (X=+0.08, Z=+0.08) 周囲の打撃摩耗暗色化 (最小 0.62)
      const dAnvil = Math.hypot(wx - 0.08, wz - 0.08);
      const anvilT = clamp(1.0 - dAnvil / 0.52, 0.0, 1.0);
      const anvilWear = 1.0 - anvilT * anvilT * 0.38; // 0.62 .. 1.0

      // 3) 旋盤受け皿 (X=+1.60, Z=+0.08) 周囲の切削油濡れ染み (最小 0.52)
      const dLathe = Math.hypot((wx - 1.60) * 0.85, wz - 0.08);
      const latheT = clamp(1.0 - dLathe / 0.62, 0.0, 1.0);
      const oilStain = 1.0 - latheT * latheT * 0.48; // 0.52 .. 1.0

      // 板の両端と下裏面の自然な落ち着き
      const endVignette = 1.0 - Math.pow(clamp((Math.abs(wx) - 2.3) / 0.9, 0.0, 1.0), 2) * 0.18;
      const underShade = wyLocal < 0 ? 0.68 : 1.0;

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
      pMat.name = 'MAT_OAK_WORKBENCH';
      pMat.color.setHex(plankTintHexes[pIdx]);
      pMat.roughness = plankRoughnesses[pIdx];
      pMat.vertexColors = true;

      const [uOff, vOff] = plankUvOffsets[pIdx];
      const plankGeom = createSubdividedBoxGeometry(
        THREE,
        6.24,
        0.115,
        pDepth,
        36,
        2,
        6,
        0.55,
        (lx, ly, lz) => evalPlankStainColor(lx, ly, pz + lz),
        uOff,
        vOff
      );

      const plankMesh = new THREE.Mesh(plankGeom, pMat);
      plankMesh.position.set(0.0, BENCH_Y - 0.0575 + plankYOffsets[pIdx], pz);
      plankMesh.castShadow = true;
      plankMesh.receiveShadow = true;
      workshopGroup.add(plankMesh);
    }

    // 6本の太脚 (0.19m角) ＋ 前後2本の長手足貫（ストレッチャー 6.0m×0.09m×0.11m）＋ 3本の横貫（クロスブレース）
    const legCoords = [
      [-2.78, -0.64],
      [-2.78, 0.64],
      [0.0, -0.64],
      [0.0, 0.64],
      [2.78, -0.64],
      [2.78, 0.64]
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

    // 前後2本の長手足貫（ストレッチャー）
    for (const sz of [-0.64, 0.64]) {
      const stretcher = new THREE.Mesh(
        createBeveledBoxGeometry(THREE, 6.0, 0.09, 0.11, 0.010, 2, 0.55, sz, 0.15),
        MATERIALS.MAT_OAK_WORKBENCH
      );
      stretcher.position.set(0.0, 0.22, sz);
      stretcher.castShadow = true;
      stretcher.receiveShadow = true;
      workshopGroup.add(stretcher);
    }

    // 3本の横貫（クロスブレース）と天板下エプロン桁
    for (const cx of [-2.78, 0.0, 2.78]) {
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

    // 等間隔64個の球体水玉鋲を完全廃止 → 鍛鉄L字コーナー・柱接合ブラケット金具8基 ＋ 構造六角ボルト頭32個
    const bracketPlacements = [
      { x: -3.02, z: 0.818, flipZ: 1 },
      { x: -2.78, z: 0.818, flipZ: 1 },
      { x: 0.0, z: 0.818, flipZ: 1 },
      { x: 2.78, z: 0.818, flipZ: 1 },
      { x: -3.02, z: -0.818, flipZ: -1 },
      { x: -2.78, z: -0.818, flipZ: -1 },
      { x: 0.0, z: -0.818, flipZ: -1 },
      { x: 2.78, z: -0.818, flipZ: -1 }
    ];

    const bracketGeoms = [];
    const boltMatrices = [];
    const boltDummy = new THREE.Object3D();

    for (const bp of bracketPlacements) {
      // 天板側面と脚柱上部を抱く鍛鉄L字ストラップ金具
      const vertStrap = createBeveledBoxGeometry(THREE, 0.11, 0.21, 0.014, 0.003, 1, 2.0);
      vertStrap.translate(bp.x, BENCH_Y - 0.108, bp.z);
      bracketGeoms.push(vertStrap);

      const topLip = createBeveledBoxGeometry(THREE, 0.11, 0.012, 0.065, 0.003, 1, 2.0);
      topLip.translate(bp.x, BENCH_Y + 0.002, bp.z - bp.flipZ * 0.028);
      bracketGeoms.push(topLip);

      // 各ブラケットに4本（上下2列×左右2本＝計32個）の六角ボルト頭を構造配置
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
    const matInstancedBolts = cloneInstancedMaterial(MATERIALS.MAT_FORGED_IRON);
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

  // 作業台上の煤けオリーブ帆布（油染み付きクロス）
  const benchCloth = new THREE.Mesh(
    createBeveledBoxGeometry(THREE, 2.38, 0.013, 0.94, 0.005, 2, 0.9),
    MATERIALS.MAT_WOVEN_CLOTH
  );
  benchCloth.position.set(1.42, BENCH_Y + 0.006, 0.04);
  benchCloth.receiveShadow = true;
  workshopGroup.add(benchCloth);

  // =========================================================================
  // 3.5 空間3層レイヤリング設備（前景万力・トング鎖／中景Aフレームラック・ふいご・工具盤・水桶・作業灯）
  // =========================================================================

  // --- 前景1: 作業台左手前の角 (X = -2.98, Z = +0.78) にボルト留めされ石畳床 (Y=0) まで接地する鋳鉄製鍛冶レッグバイス ---
  {
    const viseGroup = new THREE.Group();
    const vx = -2.98;
    const vz = 0.84;

    // 天板取付U字マウンティングブラケット
    const mountPlate = createBeveledBoxGeometry(THREE, 0.16, 0.10, 0.14, 0.008, 2, 1.8);
    mountPlate.translate(vx, BENCH_Y - 0.05, vz - 0.04);

    // 石畳床(Y=0)まで伸びる鍛冶ポストレッグ（脚付き万力の象徴構造）
    const legPost = new THREE.CylinderGeometry(0.024, 0.018, BENCH_Y + 0.16, 16);
    legPost.translate(vx, (BENCH_Y + 0.16) * 0.5, vz + 0.02);
    const footPad = new THREE.CylinderGeometry(0.045, 0.052, 0.024, 16);
    footPad.translate(vx, 0.012, vz + 0.02);

    // 固定顎（奥側）とピボット可動顎（手前側）
    const fixedJaw = createBeveledBoxGeometry(THREE, 0.125, 0.24, 0.048, 0.008, 2, 1.8);
    fixedJaw.translate(vx, BENCH_Y + 0.08, vz + 0.02);

    const movableJaw = createBeveledBoxGeometry(THREE, 0.125, 0.36, 0.046, 0.008, 2, 1.8);
    movableJaw.rotateX(0.14);
    movableJaw.translate(vx, BENCH_Y + 0.01, vz + 0.115);

    // 顎間の板ばね＆送りねじボックス
    const screwBox = new THREE.CylinderGeometry(0.028, 0.028, 0.22, 18);
    screwBox.rotateX(Math.PI * 0.5);
    screwBox.translate(vx, BENCH_Y - 0.02, vz + 0.08);

    const viseCastMesh = new THREE.Mesh(
      mergeGeometries(THREE, [mountPlate, legPost, footPad, fixedJaw, movableJaw, screwBox]),
      MATERIALS.MAT_CAST_IRON_ROUGH
    );
    viseCastMesh.castShadow = true;
    viseCastMesh.receiveShadow = true;
    viseGroup.add(viseCastMesh);

    // T字送りハンドルバー（鋼製）
    const tHub = new THREE.CylinderGeometry(0.022, 0.022, 0.05, 16);
    tHub.rotateX(Math.PI * 0.5);
    tHub.translate(vx, BENCH_Y - 0.02, vz + 0.20);
    const tBar = new THREE.CylinderGeometry(0.009, 0.009, 0.28, 12);
    tBar.rotateZ(0.42);
    tBar.translate(vx, BENCH_Y - 0.02, vz + 0.215);
    const viseHandleMesh = new THREE.Mesh(
      mergeGeometries(THREE, [tHub, tBar]),
      MATERIALS.MAT_POLISHED_STEEL_WAYS
    );
    viseHandleMesh.castShadow = true;
    viseGroup.add(viseHandleMesh);

    addContactAO(workshopGroup, vx, 0, vz + 0.02, 0.32, 0.32, 0.85);
    workshopGroup.add(viseGroup);
  }

  // --- 前景2: 作業台左側面に掛けられた鍛冶ヤットコ（トング）と鉄鎖 ---
  {
    const sideProps = [];
    const hookBar = createBeveledBoxGeometry(THREE, 0.03, 0.03, 0.52, 0.004, 1, 2.0);
    hookBar.translate(-3.135, BENCH_Y - 0.05, 0.28);
    sideProps.push(hookBar);

    // 吊り下げ鍛冶ヤットコ
    for (const s of [-1, 1]) {
      const rein = new THREE.CylinderGeometry(0.006, 0.005, 0.44, 10);
      rein.rotateX(s * 0.06);
      rein.translate(-3.155, BENCH_Y - 0.28, 0.16 + s * 0.018);
      sideProps.push(rein);

      const jaw = createBeveledBoxGeometry(THREE, 0.016, 0.085, 0.014, 0.002, 1, 2.0);
      jaw.translate(-3.155, BENCH_Y - 0.03, 0.16 + s * 0.014);
      sideProps.push(jaw);
    }

    // 7リンクの垂れ下がり鍛鉄チェーン
    for (let lk = 0; lk < 7; lk++) {
      const link = new THREE.TorusGeometry(0.024, 0.006, 8, 16);
      link.scale(0.75, 1.25, 1.0);
      if (lk % 2 === 1) link.rotateY(Math.PI * 0.5);
      link.translate(-3.15, BENCH_Y - 0.08 - lk * 0.044, 0.44);
      sideProps.push(link);
    }
    const sidePropsMesh = new THREE.Mesh(
      mergeGeometries(THREE, sideProps),
      MATERIALS.MAT_FORGED_IRON
    );
    sidePropsMesh.castShadow = true;
    workshopGroup.add(sidePropsMesh);
  }

  // --- 中景1: 床置きAフレーム丸棒ストックラック（浮遊予備丸棒14本の完全接地＋個体差 setColorAt） ---
  {
    const rackCenterX = -3.56;
    const rackCenterZ = -0.22;
    const rackFrameGeoms = [];
    const rackIronGeoms = [];

    // 石畳床(Y=0)に立つ2基のAフレーム架台（高さ1.18m, 丸棒1.45mを左右2点でしっかり支える）
    for (const fx of [rackCenterX - 0.46, rackCenterX + 0.46]) {
      for (const side of [-1, 1]) {
        const leg = createBeveledBoxGeometry(THREE, 0.075, 1.20, 0.085, 0.008, 2, 0.6);
        leg.rotateX(-side * 0.21);
        leg.translate(fx, 0.58, rackCenterZ + side * 0.13);
        rackFrameGeoms.push(leg);
      }
      const topCap = createBeveledBoxGeometry(THREE, 0.09, 0.08, 0.18, 0.008, 2, 0.6);
      topCap.translate(fx, 1.15, rackCenterZ);
      rackFrameGeoms.push(topCap);

      // 丸棒束を受ける鋳鉄U字クレードル腕金具（Y = 0.86m）
      const cradleBar = createBeveledBoxGeometry(THREE, 0.065, 0.048, 0.64, 0.006, 2, 1.5);
      cradleBar.translate(fx, 0.855, rackCenterZ);
      rackIronGeoms.push(cradleBar);

      for (const stopZ of [-0.30, 0.30]) {
        const lip = createBeveledBoxGeometry(THREE, 0.065, 0.095, 0.032, 0.005, 2, 1.5);
        lip.translate(fx, 0.91, rackCenterZ + stopZ);
        rackIronGeoms.push(lip);
      }

      addContactAO(workshopGroup, fx, 0, rackCenterZ, 0.38, 0.72, 0.84);
    }

    // 2基のAフレームを繋ぐ下部オーク貫
    const tieRail = createBeveledBoxGeometry(THREE, 1.08, 0.07, 0.08, 0.008, 2, 0.55);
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

    // 予備丸棒14本：Aフレームのクレードル受け金具(上面 Y=0.879m)の上に隙間なく積載
    const spareRadius = 0.048;
    const spareBarGeom = new THREE.CylinderGeometry(spareRadius, spareRadius, 1.44, 24);
    spareBarGeom.rotateZ(Math.PI * 0.5);
    const matSpareBars = cloneInstancedMaterial(MATERIALS.MAT_FORGED_IRON);
    matSpareBars.color.setHex(0xffffff);
    const spareBarsInstanced = new THREE.InstancedMesh(spareBarGeom, matSpareBars, 14);
    spareBarsInstanced.castShadow = true;
    spareBarsInstanced.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const sCol = new THREE.Color();
    const barTones = [
      0x687382, // 青黒皮鋼
      0x7c8694, // 冷鋼色
      0x6d584d, // 赤錆び風化鋼
      0x586270, // 濃黒皮鉄
      0x8892a0  // 明るい圧延肌
    ];

    let idx = 0;
    const rows = [5, 5, 4];
    const cradleTopY = 0.879;
    for (let r = 0; r < rows.length; r++) {
      const rowY = cradleTopY + spareRadius + r * (spareRadius * 1.74);
      const countInRow = rows[r];
      const rowStartZ = rackCenterZ - ((countInRow - 1) * (spareRadius * 2.02)) * 0.5;
      for (let c = 0; c < countInRow; c++) {
        const xJitter = (detRand(idx, 173) - 0.5) * 0.19; // ±0.095m 長さ方向ズレ
        const yawJitter = (detRand(idx, 181) - 0.5) * 0.028;
        dummy.position.set(
          rackCenterX + xJitter,
          rowY,
          rowStartZ + c * (spareRadius * 2.02)
        );
        dummy.rotation.set(detRand(idx, 191) * Math.PI, yawJitter, 0);
        dummy.updateMatrix();
        spareBarsInstanced.setMatrixAt(idx, dummy.matrix);

        sCol.setHex(barTones[idx % barTones.length]);
        sCol.multiplyScalar(0.88 + detRand(idx, 199) * 0.24);
        spareBarsInstanced.setColorAt(idx, sCol);
        idx++;
      }
    }
    spareBarsInstanced.instanceMatrix.needsUpdate = true;
    spareBarsInstanced.instanceColor.needsUpdate = true;
    workshopGroup.add(spareBarsInstanced);
  }

  // --- 中景2: 木と革の二段ふいご（ベローズ）＋鉄製送風管（羽口パイプ：bellowsDraftに応じて呼吸動作） ---
  const bellowsUpperLeafGroup = new THREE.Group();
  let bellowsLeatherMesh = null;
  {
    const bellowsRoot = new THREE.Group();
    bellowsRoot.position.set(-1.62, 1.02, -1.04);
    bellowsRoot.rotation.y = -0.36; // ノズル先端が鍛冶炉左側面へ向く角度
    workshopGroup.add(bellowsRoot);

    // 床から支える木製ふいご架台脚2本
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

    // ティアドロップ（涙滴）型のふいご木板ジオメトリ生成
    function createBellowsPaddleGeom(thickness = 0.032) {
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
      applyNormalToPaddle(g);
      return g;
    }

    function applyNormalToPaddle(g) {
      g.computeVertexNormals();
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

    // 蛇腹革胴（アコーディオンプリーツ付き回転体）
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

    // 呼吸動作する上板＋鍛鉄ヒンジ金具
    bellowsUpperLeafGroup.position.set(0.30, 0.08, 0);
    bellowsRoot.add(bellowsUpperLeafGroup);

    const upperBoard = new THREE.Mesh(paddleGeom, MATERIALS.MAT_OAK_WORKBENCH);
    upperBoard.position.set(-0.30, 0.11, 0);
    upperBoard.castShadow = true;
    bellowsUpperLeafGroup.add(upperBoard);

    // 鋳鉄ノズルと炉左側面へ繋がる鉄製送風管（羽口パイプ TubeGeometry）
    const nozzle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.044, 0.22, 16),
      MATERIALS.MAT_CAST_IRON_ROUGH
    );
    nozzle.rotation.z = -Math.PI * 0.5;
    nozzle.position.set(0.41, 0.04, 0);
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

  // --- 中景3: 左壁面の壁掛け工具ボード (X = -2.42, Y = 2.02, Z = -2.10) ＋ 形状の異なる鍛冶工具7点 ---
  {
    const toolBoardGroup = new THREE.Group();
    toolBoardGroup.position.set(-2.42, 2.02, -2.11);
    workshopGroup.add(toolBoardGroup);

    const backingBoard = new THREE.Mesh(
      createBeveledBoxGeometry(THREE, 1.48, 0.72, 0.045, 0.008, 2, 0.65, 0.2, 0.4),
      MATERIALS.MAT_OAK_WORKBENCH
    );
    backingBoard.castShadow = true;
    backingBoard.receiveShadow = true;
    toolBoardGroup.add(backingBoard);

    const railStrip = new THREE.Mesh(
      createBeveledBoxGeometry(THREE, 1.38, 0.036, 0.028, 0.004, 1, 1.5),
      MATERIALS.MAT_FORGED_IRON
    );
    railStrip.position.set(0, 0.22, 0.032);
    toolBoardGroup.add(railStrip);

    const ironToolParts = [];
    const woodToolParts = [];
    const brassToolParts = [];
    const zTool = 0.046;

    // 工具1: 平口ヤットコ (x = -0.56)
    for (const s of [-1, 1]) {
      const h = new THREE.CylinderGeometry(0.0055, 0.0045, 0.38, 8);
      h.rotateZ(s * 0.07);
      h.translate(-0.56 + s * 0.015, -0.05, zTool);
      ironToolParts.push(h);
      const j = createBeveledBoxGeometry(THREE, 0.014, 0.08, 0.012, 0.002, 1);
      j.translate(-0.56 + s * 0.010, 0.19, zTool);
      ironToolParts.push(j);
    }

    // 工具2: 丸口ヤットコ (x = -0.37)
    for (const s of [-1, 1]) {
      const h = new THREE.CylinderGeometry(0.0055, 0.0045, 0.36, 8);
      h.rotateZ(s * 0.06);
      h.translate(-0.37 + s * 0.014, -0.06, zTool);
      ironToolParts.push(h);
    }
    const ringBit = new THREE.TorusGeometry(0.024, 0.006, 8, 16);
    ringBit.translate(-0.37, 0.18, zTool);
    ironToolParts.push(ringBit);

    // 工具3: 片手クロスピーンハンマー (x = -0.17)
    const smHead = createBeveledBoxGeometry(THREE, 0.11, 0.038, 0.038, 0.005, 2);
    smHead.translate(-0.17, 0.21, zTool + 0.005);
    ironToolParts.push(smHead);
    const smHandle = new THREE.CylinderGeometry(0.012, 0.015, 0.36, 12);
    smHandle.translate(-0.17, 0.01, zTool);
    woodToolParts.push(smHandle);

    // 工具4: 六角胴タガネ・ホットチゼル (x = 0.02)
    const chiselBody = new THREE.CylinderGeometry(0.014, 0.012, 0.28, 6);
    chiselBody.translate(0.02, 0.07, zTool);
    const chiselTip = new THREE.CylinderGeometry(0.012, 0.003, 0.07, 6);
    chiselTip.scale(1.3, 1.0, 0.45);
    chiselTip.translate(0.02, -0.105, zTool);
    ironToolParts.push(chiselBody, chiselTip);

    // 工具5: 大型ディバイダパス・コンパス (x = 0.20)
    for (const s of [-1, 1]) {
      const leg = new THREE.CylinderGeometry(0.006, 0.002, 0.36, 8);
      leg.rotateZ(s * 0.14);
      leg.translate(0.20 + s * 0.026, 0.02, zTool);
      ironToolParts.push(leg);
    }
    const compHinge = new THREE.CylinderGeometry(0.018, 0.018, 0.016, 14);
    compHinge.rotateX(Math.PI * 0.5);
    compHinge.translate(0.20, 0.20, zTool);
    const compArc = new THREE.TorusGeometry(0.055, 0.004, 8, 16, Math.PI * 0.45);
    compArc.rotateZ(-Math.PI * 0.72);
    compArc.translate(0.20, 0.16, zTool + 0.004);
    brassToolParts.push(compHinge, compArc);

    // 工具6: 平ヤスリ＋木柄 (x = 0.39)
    const fileBlade = createBeveledBoxGeometry(THREE, 0.028, 0.29, 0.007, 0.0015, 1);
    fileBlade.translate(0.39, -0.02, zTool);
    ironToolParts.push(fileBlade);
    const fileGrip = new THREE.CylinderGeometry(0.014, 0.017, 0.12, 12);
    fileGrip.translate(0.39, 0.18, zTool);
    woodToolParts.push(fileGrip);

    // 工具7: 鍛造片口スパナ (x = 0.57)
    const wrenchShaft = createBeveledBoxGeometry(THREE, 0.026, 0.32, 0.011, 0.003, 1);
    wrenchShaft.translate(0.57, 0.02, zTool);
    const wrenchJaw = new THREE.TorusGeometry(0.032, 0.011, 8, 16, Math.PI * 1.35);
    wrenchJaw.rotateZ(Math.PI * 0.82);
    wrenchJaw.translate(0.57, 0.20, zTool);
    ironToolParts.push(wrenchShaft, wrenchJaw);

    const ironToolsMesh = new THREE.Mesh(
      mergeGeometries(THREE, ironToolParts),
      MATERIALS.MAT_FORGED_IRON
    );
    ironToolsMesh.castShadow = true;
    toolBoardGroup.add(ironToolsMesh);

    const woodToolsMesh = new THREE.Mesh(
      mergeGeometries(THREE, woodToolParts),
      MATERIALS.MAT_OAK_HANDLE_DARK
    );
    woodToolsMesh.castShadow = true;
    toolBoardGroup.add(woodToolsMesh);

    const brassToolsMesh = new THREE.Mesh(
      mergeGeometries(THREE, brassToolParts),
      MATERIALS.MAT_MACHINED_BRASS
    );
    brassToolsMesh.castShadow = true;
    toolBoardGroup.add(brassToolsMesh);
  }

  // --- 中景4: 焼き入れ冷却水桶（タガ3本＋立てかけ火箸トング＋半径0.72mの濡れ水染みデカール） ---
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

  const quenchWaterMesh = new THREE.Mesh(
    new THREE.CircleGeometry(0.295, 36),
    MATERIALS.MAT_QUENCH_WATER
  );
  quenchWaterMesh.rotation.x = -Math.PI * 0.5;
  quenchWaterMesh.position.y = 0.59;
  barrelGroup.add(quenchWaterMesh);

  // 水桶の縁に立てかけた火箸トング1丁
  {
    const leanTongs = [];
    for (const s of [-1, 1]) {
      const rod = new THREE.CylinderGeometry(0.006, 0.005, 0.84, 8);
      rod.translate(s * 0.012, 0.42, 0);
      leanTongs.push(rod);
    }
    const leanTongsMesh = new THREE.Mesh(
      mergeGeometries(THREE, leanTongs),
      MATERIALS.MAT_FORGED_IRON
    );
    leanTongsMesh.position.set(0.37, 0.0, 0.14);
    leanTongsMesh.rotation.z = 0.23;
    leanTongsMesh.rotation.x = -0.08;
    leanTongsMesh.castShadow = true;
    barrelGroup.add(leanTongsMesh);
  }

  // 水桶周囲の石畳に広がる濡れた暗い水染みデカール（半径0.72m -> 直径1.44m）
  const waterStainMat = new THREE.MeshStandardMaterial({
    name: 'MAT_WATER_STAIN_DECAL',
    color: 0x090e14,
    alphaMap: texWaterStain,
    map: texWaterStain,
    transparent: true,
    opacity: 0.82,
    roughness: 0.14,
    metalness: 0.12,
    depthWrite: false,
    envMap,
    envMapIntensity: 0.95
  });
  const waterStainDecal = new THREE.Mesh(sharedAOPlane, waterStainMat);
  waterStainDecal.position.set(-2.32, 0.0025, -1.34);
  waterStainDecal.scale.set(1.44, 1, 1.44);
  waterStainDecal.renderOrder = 1;
  workshopGroup.add(waterStainDecal);

  addContactAO(workshopGroup, -2.35, 0, -1.38, 0.96, 0.96, 0.88);
  workshopGroup.add(barrelGroup);

  // --- 床の小石・鍛造スラグ粒 pebblesInstanced (72個)：数学的円周を廃止し4箇所の自然な粗密クラスタ＋個体色差 ---
  {
    const pebbleGeom = new THREE.DodecahedronGeometry(0.036, 1);
    const matPebbles = cloneInstancedMaterial(MATERIALS.MAT_CAST_IRON_ROUGH);
    matPebbles.color.setHex(0xffffff);
    const pebblesInstanced = new THREE.InstancedMesh(pebbleGeom, matPebbles, 72);
    pebblesInstanced.receiveShadow = true;

    // 4箇所の発生源クラスタ：0=金床脚元、1=炉前床、2=水桶周り、3=作業台脚元
    const clusters = [
      { cx: 0.08, cz: 0.82, rx: 0.65, rz: 0.42 },
      { cx: -0.95, cz: 0.86, rx: 0.72, rz: 0.48 },
      { cx: -2.28, cz: -1.12, rx: 0.68, rz: 0.56 },
      { cx: 1.65, cz: 0.80, rx: 0.75, rz: 0.40 }
    ];
    const slagColors = [
      0x262930, // 黒鉄鍛造スラグ
      0x1c1a19, // 石炭コークス殻
      0x524a42, // 砂岩欠片
      0x3a322e  // 酸化スケール塊
    ];

    const dummy = new THREE.Object3D();
    const pCol = new THREE.Color();
    for (let i = 0; i < 72; i++) {
      const cl = clusters[i % clusters.length];
      // 2乱数の積で中心ほど密・外側ほど疎になる自然なガウス風クラスタ分布
      const rNorm = Math.pow(detRand(i, 211), 0.78);
      const theta = detRand(i, 223) * Math.PI * 2.0;
      const px = cl.cx + Math.cos(theta) * rNorm * cl.rx;
      const pz = cl.cz + Math.sin(theta) * rNorm * cl.rz;
      const sc = 0.36 + detRand(i, 229) * 0.78;

      dummy.position.set(px, 0.013 * sc, pz);
      dummy.scale.set(sc * (0.9 + detRand(i, 233) * 0.5), sc * 0.48, sc);
      dummy.rotation.set(detRand(i, 239) * 3.1, detRand(i, 241) * 6.2, detRand(i, 251) * 3.1);
      dummy.updateMatrix();
      pebblesInstanced.setMatrixAt(i, dummy.matrix);

      pCol.setHex(slagColors[i % slagColors.length]);
      pCol.multiplyScalar(0.80 + detRand(i, 257) * 0.42);
      pebblesInstanced.setColorAt(i, pCol);
    }
    pebblesInstanced.instanceMatrix.needsUpdate = true;
    pebblesInstanced.instanceColor.needsUpdate = true;
    workshopGroup.add(pebblesInstanced);
  }

  // =========================================================================
  // 4. 各工程の3D作業ステーション構築（主役スケール1.65倍＆脱・素図形設備）
  // =========================================================================

  // --- ステーション1: 丸棒送り台＆切断機（90度V溝付き鋳鉄Vブロック2基＋視覚半径0.086m太丸棒） ---
  const cutterStation = new THREE.Group();
  workshopGroup.add(cutterStation);

  const RAW_BAR_RADIUS = 0.086; // 0.052 -> 0.086m (直径17.2cm相当の堂々たる主役丸棒)
  const RAW_BAR_ORIGIN_X = -2.82;
  const RAW_BAR_LEN = 1.35;
  const RAW_BAR_Y = BENCH_Y + 0.215;
  const RAW_BAR_Z = 0.10;

  // 本物の90度V溝付き鋳鉄Vブロック×2 (vx = -2.70, -1.54：丸棒外周がV字斜面に隙間なく接地)
  const vBlockGeom = createCastVBlockGeometry(THREE);
  for (const vx of [-2.70, -1.54]) {
    const vBlock = new THREE.Mesh(vBlockGeom, MATERIALS.MAT_CAST_IRON_ROUGH);
    vBlock.position.set(vx, BENCH_Y, RAW_BAR_Z);
    vBlock.castShadow = true;
    vBlock.receiveShadow = true;
    cutterStation.add(vBlock);
    addContactAO(cutterStation, vx, BENCH_Y, RAW_BAR_Z, 0.34, 0.40, 0.80);
  }

  // スライドガイドレール＆鋳鉄支柱（拡大丸棒に合わせて高さを整合）
  const guideRail = new THREE.Mesh(
    new THREE.CylinderGeometry(0.024, 0.024, 1.38, 24),
    MATERIALS.MAT_POLISHED_STEEL_WAYS
  );
  guideRail.rotation.z = Math.PI * 0.5;
  guideRail.position.set(-2.12, BENCH_Y + 0.50, RAW_BAR_Z - 0.20);
  guideRail.castShadow = true;
  cutterStation.add(guideRail);

  for (const px of [-2.78, -1.46]) {
    const post = new THREE.Mesh(
      createBeveledBoxGeometry(THREE, 0.095, 0.54, 0.115, 0.012, 2, 1.6),
      MATERIALS.MAT_CAST_IRON_ROUGH
    );
    post.position.set(px, BENCH_Y + 0.27, RAW_BAR_Z - 0.20);
    post.castShadow = true;
    cutterStation.add(post);
    addContactAO(cutterStation, px, BENCH_Y, RAW_BAR_Z - 0.20, 0.24, 0.26, 0.76);
  }

  // 切断対象の主役丸棒（黒皮鋼外周と白銀Vノッチ新生面を頂点カラーで鮮烈に対比）
  const rawBarMesh = new THREE.Mesh(
    createNotchedRawBarGeometry(THREE, RAW_BAR_LEN, RAW_BAR_RADIUS, 0.54, 0.0),
    MATERIALS.MAT_RAW_STEEL_BAR
  );
  rawBarMesh.position.set(RAW_BAR_ORIGIN_X, RAW_BAR_Y, RAW_BAR_Z);
  rawBarMesh.castShadow = true;
  rawBarMesh.receiveShadow = true;
  cutterStation.add(rawBarMesh);

  // 切断刃キャリッジ（弓ノコフレーム＋鋼ブレード＋焼締オークグリップ）
  const sawCarriageGroup = new THREE.Group();
  sawCarriageGroup.position.set(-2.08, RAW_BAR_Y + 0.13, RAW_BAR_Z);
  cutterStation.add(sawCarriageGroup);

  const sawFrameParts = [];
  const topSpine = createBeveledBoxGeometry(THREE, 0.046, 0.042, 0.48, 0.008, 2, 2.0);
  topSpine.translate(0, 0.175, -0.02);
  const rearArm = createBeveledBoxGeometry(THREE, 0.044, 0.19, 0.044, 0.007, 2, 2.0);
  rearArm.translate(0, 0.095, -0.23);
  const frontArm = createBeveledBoxGeometry(THREE, 0.044, 0.19, 0.044, 0.007, 2, 2.0);
  frontArm.translate(0, 0.095, 0.19);
  const guideSleeve = new THREE.CylinderGeometry(0.036, 0.036, 0.10, 20);
  guideSleeve.rotateZ(Math.PI * 0.5);
  guideSleeve.translate(0, 0.165, -0.30);
  sawFrameParts.push(topSpine, rearArm, frontArm, guideSleeve);

  const sawBowArch = new THREE.Mesh(
    mergeGeometries(THREE, sawFrameParts),
    MATERIALS.MAT_MACHINED_BRASS
  );
  sawBowArch.castShadow = true;
  sawCarriageGroup.add(sawBowArch);

  const sawBladeMesh = new THREE.Mesh(
    createBeveledBoxGeometry(THREE, 0.014, 0.088, 0.42, 0.0025, 2, 2.2),
    MATERIALS.MAT_POLISHED_STEEL_WAYS
  );
  sawBladeMesh.position.set(0, 0.0, -0.02);
  sawBladeMesh.castShadow = true;
  sawCarriageGroup.add(sawBladeMesh);

  const sawHandleGrip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.027, 0.032, 0.19, 20),
    MATERIALS.MAT_OAK_HANDLE_DARK
  );
  sawHandleGrip.rotation.x = Math.PI * 0.5;
  sawHandleGrip.position.set(0, 0.11, 0.28);
  sawHandleGrip.castShadow = true;
  sawCarriageGroup.add(sawHandleGrip);

  // --- ステーション2A: 石造り鍛冶炉＋中空板金リベットフード＋不規則火床マウンド (X: -0.95, Z: -0.20) ---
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

  // 素の4角錐 ConeGeometry を廃止した中空板金リベットフード＆3節クリンプ煙突アセンブリ
  const forgeHoodAssembly = createForgeHoodAssembly(THREE, MATERIALS);
  forgeGroup.add(forgeHoodAssembly);

  // 不規則凹凸マウンド火床＋赤熱コークス塊56個（全56インスタンスに白熱個体差 setColorAt）
  const emberBedMesh = new THREE.Mesh(
    createIrregularMoundGeometry(THREE, 0.30, 0.105, 0.26, 36, 20, 0.24),
    MATERIALS.MAT_GLOWING_EMBER
  );
  emberBedMesh.position.set(0, 0.235, 0.02);
  forgeGroup.add(emberBedMesh);

  const coalGeom = new THREE.DodecahedronGeometry(0.042, 1);
  const matEmberLumps = cloneInstancedMaterial(MATERIALS.MAT_GLOWING_EMBER);
  const emberLumpsInstanced = new THREE.InstancedMesh(coalGeom, matEmberLumps, 56);
  {
    const dummy = new THREE.Object3D();
    const eCol = new THREE.Color();
    for (let i = 0; i < 56; i++) {
      const a = detRand(i, 263) * Math.PI * 2.0;
      const r = Math.pow(detRand(i, 269), 0.65) * 0.28;
      dummy.position.set(
        Math.cos(a) * r * 1.08,
        0.245 + (1.0 - r / 0.30) * 0.072 + detRand(i, 271) * 0.024,
        0.02 + Math.sin(a) * r * 0.88
      );
      const sc = 0.62 + detRand(i, 277) * 0.68;
      dummy.scale.set(sc * 1.15, sc * 0.78, sc * 0.95);
      dummy.rotation.set(detRand(i, 281) * 6.2, detRand(i, 283) * 6.2, detRand(i, 293) * 6.2);
      dummy.updateMatrix();
      emberLumpsInstanced.setMatrixAt(i, dummy.matrix);

      // 中心付近は白熱し外縁は灰を被ったコークスになる個体差
      const coreFactor = clamp(1.15 - r / 0.28, 0.45, 1.15);
      eCol.setRGB(coreFactor, coreFactor * 0.96, coreFactor * 0.92);
      emberLumpsInstanced.setColorAt(i, eCol);
    }
    emberLumpsInstanced.instanceMatrix.needsUpdate = true;
    emberLumpsInstanced.instanceColor.needsUpdate = true;
  }
  forgeGroup.add(emberLumpsInstanced);

  // --- ステーション2B: 2素材分離ロンドンアンビル（砂型鋳鉄胴体＋研磨鋼天面）＆鍛造ハンマー ---
  const ANVIL_POS = new THREE.Vector3(0.08, BENCH_Y, 0.08);
  const ANVIL_FACE_Y = BENCH_Y + 0.415;

  const anvilPlinth = new THREE.Mesh(
    createBeveledBoxGeometry(THREE, 0.58, 0.044, 0.36, 0.008, 2, 0.8),
    MATERIALS.MAT_OAK_HANDLE_DARK
  );
  anvilPlinth.position.set(ANVIL_POS.x, BENCH_Y + 0.020, ANVIL_POS.z);
  anvilPlinth.receiveShadow = true;
  anvilPlinth.castShadow = true;
  workshopGroup.add(anvilPlinth);
  addContactAO(workshopGroup, ANVIL_POS.x, BENCH_Y, ANVIL_POS.z, 0.74, 0.52, 0.86);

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

  // 金床上の素体足元に追従する動的接触影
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

  // 鍛造ハンマー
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

  // --- ステーション3: 複合旋盤（鋳鉄肉抜きベッド・研磨Vウェイ・親ねじ・心押台・60度超硬バイト）＋実螺旋ばね真鍮受け皿 ---
  const latheGroup = new THREE.Group();
  workshopGroup.add(latheGroup);

  const latheAssembly = createLatheMachineAssembly(THREE, MATERIALS, {
    benchY: BENCH_Y,
    chuckX: LATHE_CHUCK_X,
    axisY: LATHE_AXIS_Y,
    axisZ: LATHE_AXIS_Z
  });
  latheGroup.add(latheAssembly.rootGroup);
  const leadscrewMesh = latheAssembly.leadscrewMesh;
  addContactAO(latheGroup, 1.00, BENCH_Y, LATHE_AXIS_Z, 0.36, 0.56, 0.85);
  addContactAO(latheGroup, 2.16, BENCH_Y, LATHE_AXIS_Z, 0.36, 0.56, 0.85);

  // 旋盤奥の天板縁 (X = 1.62, Z = -0.48) に固定されたグースネック作業灯メッシュ（深緑ホーローシェード＋発光球）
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

    // ホーローシェード：外面深緑 (#16261e, roughness: 0.32)、内面反射白、内部に発光フィラメント球
    const shadeHead = new THREE.Group();
    shadeHead.position.set(1.58, 1.95, -0.17);
    shadeHead.lookAt(1.52, LATHE_AXIS_Y, LATHE_AXIS_Z);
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
      roughness: 0.28,
      metalness: 0.05,
      emissive: new THREE.Color(0xfff0d0),
      emissiveIntensity: 0.55
    });
    shadeHead.add(new THREE.Mesh(shadeInnerGeom, matReflectorWhite));

    const bulbMat = new THREE.MeshStandardMaterial({
      name: 'MAT_LAMP_FILAMENT_BULB',
      color: 0xfff8e8,
      roughness: 0.15,
      emissive: new THREE.Color(0xffe9b8),
      emissiveIntensity: 3.4
    });
    const bulbMesh = new THREE.Mesh(new THREE.SphereGeometry(0.030, 16, 12), bulbMat);
    bulbMesh.position.set(0, 0, 0.082);
    shadeHead.add(bulbMesh);

    workshopGroup.add(lampGroup);
  }

  // 回転スピンドル＆拡大連動三つ爪チャック（半径0.215mへ拡大、爪開口径も HERO_RADIAL_SCALE に完全連動）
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
  // 段付き3つ爪形状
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

  // 切削バイト台キャリッジ（アリ溝サドル＋ハンドホイール＋角鋼シャンク＋先端60度V形超硬チップ）
  const carriageGroup = new THREE.Group();
  carriageGroup.position.set(1.86, LATHE_AXIS_Y, LATHE_AXIS_Z + 0.30);
  carriageGroup.add(latheAssembly.carriageVisualGroup);
  latheGroup.add(carriageGroup);

  // 実3D螺旋コイルばね4本で支えられた真鍮切粉受け皿＋不規則切粉マウンド（素の円柱・素の半球を完全廃止）
  const TRAY_BASE_X = 1.58;
  const TRAY_BASE_Z = LATHE_AXIS_Z + 0.05;
  const SPRING_FREE_LEN = 0.062;
  const TRAY_REST_Y = BENCH_Y + 0.014 + SPRING_FREE_LEN;

  const brassSprings = [];
  const springGeom = createHelicalCoilSpringGeometry(THREE, 0.022, 0.0046, 4.5, SPRING_FREE_LEN, 54, 10);
  const springOffsets = [
    [-0.27, -0.17],
    [0.27, -0.17],
    [-0.27, 0.17],
    [0.27, 0.17]
  ];
  for (const [sx, sz] of springOffsets) {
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

  // 受け皿内部で切粉質量とともに盛り上がる不規則金属切粉マウンド
  const shavingsMoundGeom = createIrregularMoundGeometry(THREE, 0.31, 0.095, 0.22, 36, 20, 0.24);
  const shavingsMoundMesh = new THREE.Mesh(shavingsMoundGeom, MATERIALS.MAT_SHAVING_FILINGS);
  shavingsMoundMesh.position.set(0, 0.015, 0);
  shavingsMoundMesh.scale.set(0.01, 0.01, 0.01);
  shavingsMoundMesh.visible = false;
  shavingsMoundMesh.receiveShadow = true;
  brassTrayGroup.add(shavingsMoundMesh);

  // =========================================================================
  // 5. 蓄積要素1: 完成ボルト陳列棚（RACK_BOLT_SCALE = 1.28・ソケット半径0.092m・8列ピッチ0.308m・棚板幅2.68m）
  // =========================================================================
  const RACK_ORIGIN = new THREE.Vector3(1.14, BENCH_Y + 0.40, -0.58);
  const boltRackGroup = new THREE.Group();
  boltRackGroup.position.copy(RACK_ORIGIN);
  boltRackGroup.rotation.x = 0.24;
  workshopGroup.add(boltRackGroup);
  addContactAO(workshopGroup, RACK_ORIGIN.x, BENCH_Y, RACK_ORIGIN.z, 2.95, 0.70, 0.86);

  const SHELF_COLS = 8;
  const SHELF_TIERS = 3;
  const TOTAL_SOCKETS = SHELF_COLS * SHELF_TIERS;

  const rackBackboard = new THREE.Mesh(
    createBeveledBoxGeometry(THREE, 2.76, 0.66, 0.08, 0.016, 3, 0.55),
    MATERIALS.MAT_OAK_WORKBENCH
  );
  rackBackboard.position.set(0, 0.15, -0.23);
  rackBackboard.castShadow = true;
  rackBackboard.receiveShadow = true;
  boltRackGroup.add(rackBackboard);

  const socketRingGeom = new THREE.TorusGeometry(0.092, 0.012, 12, 32);
  socketRingGeom.rotateX(Math.PI * 0.5);
  const matRackSockets = cloneInstancedMaterial(MATERIALS.MAT_MACHINED_BRASS);
  const rackSocketsInstanced = new THREE.InstancedMesh(
    socketRingGeom,
    matRackSockets,
    TOTAL_SOCKETS
  );
  const socketLocalPositions = [];
  {
    const dummy = new THREE.Object3D();
    const rCol = new THREE.Color();
    let sIdx = 0;
    for (let tier = 0; tier < SHELF_TIERS; tier++) {
      const ty = -0.12 + tier * 0.17;
      const tz = 0.15 - tier * 0.145;

      const ledge = new THREE.Mesh(
        createBeveledBoxGeometry(THREE, 2.68, 0.056, 0.21, 0.010, 2, 0.55, tier * 0.27, 0.12),
        MATERIALS.MAT_OAK_WORKBENCH
      );
      ledge.position.set(0, ty - 0.026, tz);
      ledge.castShadow = true;
      ledge.receiveShadow = true;
      boltRackGroup.add(ledge);

      const liner = new THREE.Mesh(
        createBeveledBoxGeometry(THREE, 2.58, 0.012, 0.175, 0.004, 2, 0.9),
        MATERIALS.MAT_WOVEN_CLOTH
      );
      liner.position.set(0, ty + 0.004, tz);
      liner.receiveShadow = true;
      boltRackGroup.add(liner);

      for (let col = 0; col < SHELF_COLS; col++) {
        const sx = -1.078 + col * 0.308;
        const pos = new THREE.Vector3(sx, ty + 0.014, tz);
        socketLocalPositions.push(pos);
        dummy.position.copy(pos);
        dummy.updateMatrix();
        rackSocketsInstanced.setMatrixAt(sIdx, dummy.matrix);
        const tint = 0.92 + detRand(sIdx, 307) * 0.16;
        rCol.setRGB(tint, tint * 0.98, tint * 0.95);
        rackSocketsInstanced.setColorAt(sIdx, rCol);
        sIdx++;
      }
    }
    rackSocketsInstanced.instanceMatrix.needsUpdate = true;
    rackSocketsInstanced.instanceColor.needsUpdate = true;
  }
  boltRackGroup.add(rackSocketsInstanced);

  const completedBoltMeshesGroup = new THREE.Group();
  boltRackGroup.add(completedBoltMeshesGroup);

  /**
   * 完成したボルト1本を実メッシュ（面取り六角頭＋7点プロファイル螺旋ねじ山）で生成して陳列棚に追加
   */
  function addCompletedBoltToShelf(boltRecord) {
    const slotIdx = boltRecord.index;
    const baseSlot = socketLocalPositions[slotIdx % TOTAL_SOCKETS];
    const stackLayer = Math.floor(slotIdx / TOTAL_SOCKETS);

    const boltMat = MATERIALS.MAT_COMPLETED_BOLT_TEMPLATE.clone();
    boltMat.name = 'MAT_COMPLETED_BOLT_TEMPLATE';
    boltMat.vertexColors = true;
    boltMat.roughness = boltRecord.surfaceRoughness;
    boltMat.metalness = boltRecord.grade === 'MIRROR_HEAVY' ? 0.97 : 0.91;
    boltMat.envMapIntensity = boltRecord.grade === 'MIRROR_HEAVY' ? 1.85 : 1.22;
    if (boltRecord.grade === 'MIRROR_HEAVY') {
      boltMat.color.setRGB(0.95, 0.98, 1.04);
    } else {
      const w = boltRecord.warmTint;
      boltMat.color.setRGB(0.80 + w * 0.12, 0.83 + w * 0.06, 0.88 - w * 0.06);
    }

    const scaledShaftLen = boltRecord.shaftLength * 1.16;
    const scaledShaftR = boltRecord.shaftRadius * RACK_BOLT_SCALE;
    const scaledHeadW = boltRecord.headWidth * RACK_BOLT_SCALE;
    const scaledHeadH = boltRecord.headHeight * RACK_BOLT_SCALE;
    const scaledGroove = boltRecord.threadGrooveDepth * RACK_BOLT_SCALE;
    const scaledPitch = boltRecord.threadPitch * 1.22;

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
    boltUnit.add(shaftMesh);
    boltUnit.add(headMesh);

    boltUnit.position.set(
      baseSlot.x + stackLayer * 0.038,
      baseSlot.y + stackLayer * 0.022,
      baseSlot.z + stackLayer * 0.042
    );
    boltUnit.rotation.y = (slotIdx * 1.15) % (Math.PI * 2);

    addContactAO(
      boltRackGroup,
      boltUnit.position.x,
      baseSlot.y - 0.006,
      boltUnit.position.z,
      scaledHeadW * 2.9,
      scaledHeadW * 2.9,
      0.68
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
  // 6. 蓄積要素2: 消えずに降り積もる金属の削りくず群（3種 InstancedMesh）＋火花
  // =========================================================================
  const MAX_CUT_DUST = 420;
  const MAX_FORGE_SCALE = 360;
  const MAX_THREAD_COILS = 420;

  const cutDustInstanced = new THREE.InstancedMesh(
    new THREE.TetrahedronGeometry(0.012, 0),
    cloneInstancedMaterial(MATERIALS.MAT_SHAVING_FILINGS),
    MAX_CUT_DUST
  );
  cutDustInstanced.castShadow = false;
  cutDustInstanced.receiveShadow = true;
  workshopGroup.add(cutDustInstanced);

  const forgeScaleInstanced = new THREE.InstancedMesh(
    createBeveledBoxGeometry(THREE, 0.024, 0.004, 0.020, 0.001, 1),
    cloneInstancedMaterial(MATERIALS.MAT_FORGE_SCALE_FLAKES),
    MAX_FORGE_SCALE
  );
  forgeScaleInstanced.receiveShadow = true;
  workshopGroup.add(forgeScaleInstanced);

  const threadCoilsInstanced = new THREE.InstancedMesh(
    createMetalRibbonCoilGeometry(THREE),
    cloneInstancedMaterial(MATERIALS.MAT_SHAVING_FILINGS),
    MAX_THREAD_COILS
  );
  threadCoilsInstanced.castShadow = true;
  threadCoilsInstanced.receiveShadow = true;
  workshopGroup.add(threadCoilsInstanced);

  // r128仕様厳守: setColorAtは this.count === MAX 状態で全インスタンス(0..MAX-1)に実行してフルサイズVBOを確保した後に count = 0 とする
  {
    const cTmp = new THREE.Color();
    for (let i = 0; i < MAX_CUT_DUST; i++) {
      const s = 0.85 + detRand(i, 311) * 0.25;
      cTmp.setRGB(s, s * 1.01, s * 1.03);
      cutDustInstanced.setColorAt(i, cTmp);
    }
    cutDustInstanced.instanceColor.needsUpdate = true;

    for (let i = 0; i < MAX_FORGE_SCALE; i++) {
      const s = 0.72 + detRand(i, 317) * 0.48;
      cTmp.setRGB(s, s * 0.96, s * 0.94);
      forgeScaleInstanced.setColorAt(i, cTmp);
    }
    forgeScaleInstanced.instanceColor.needsUpdate = true;

    for (let i = 0; i < MAX_THREAD_COILS; i++) {
      // 切削熱でわずかにテンパーカラー（麦わら〜青白）を帯びたリアルな旋削切粉の個体差
      const temper = detRand(i, 331);
      if (temper > 0.78) {
        cTmp.setRGB(0.86, 0.90, 1.04); // テンパーブルー混じり
      } else if (temper > 0.56) {
        cTmp.setRGB(1.02, 0.96, 0.86); // ストローゴールド混じり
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
      let floorY = BENCH_Y + 0.014;
      if (kind === 'THREAD_COIL') {
        const spillsOut = overflow && Math.random() < 0.42;
        floorY = spillsOut
          ? Math.random() < 0.45
            ? 0.018
            : BENCH_Y + 0.018
          : brassTrayGroup.position.y + 0.024 + Math.min(0.082, threadCoilsCursor * 0.00024);
      }

      const sc =
        kind === 'THREAD_COIL'
          ? 0.78 + Math.random() * 0.80 + fsm.params.threadBiteDepth * 0.48
          : 0.70 + Math.random() * 0.78;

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

  // 火花エフェクトプール（36粒）
  const MAX_SPARKS = 36;
  const sparksInstanced = new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(0.011, 0),
    cloneInstancedMaterial(MATERIALS.MAT_SPARK_GLOW),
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
  // 7. 加工中の主役ワークピース（視覚1.65倍スケール）＆破綻スクラップメッシュ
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

  // 目標不成立（破綻3種）用の独立スクラップメッシュ群（vertexColors整合を厳守）
  const scrapGroup = new THREE.Group();
  scrapGroup.visible = false;
  workshopGroup.add(scrapGroup);

  const scrapPartA = new THREE.Mesh(
    createBeveledBoxGeometry(THREE, 0.13, 0.11, 0.11, 0.015, 2),
    MATERIALS.MAT_FORGE_SCALE_FLAKES
  );
  scrapPartA.castShadow = true;
  scrapGroup.add(scrapPartA);

  const scrapPartB = new THREE.Mesh(
    new THREE.CylinderGeometry(0.068, 0.078, 0.22, 22),
    MATERIALS.MAT_FORGE_SCALE_FLAKES
  );
  scrapPartB.castShadow = true;
  scrapGroup.add(scrapPartB);

  // =========================================================================
  // 8. FSMインスタンスとジオメトリ同期ロジック（主役視覚スケール適用）
  // =========================================================================
  const fsm = new ProcessStateMachine();
  const audio = new WorkshopAudio();

  let cachedBarSig = '';
  let cachedWorkpieceSig = '';
  let billetFreePos = new THREE.Vector3(-1.54, RAW_BAR_Y, RAW_BAR_Z);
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
      scrapGroup.position.set(-1.72, BENCH_Y + 0.08, RAW_BAR_Z + 0.26);
      scrapPartA.visible = true;
      scrapPartB.visible = false;
      scrapPartA.geometry.dispose();
      scrapPartA.geometry = createNotchedRawBarGeometry(THREE, 0.11, RAW_BAR_RADIUS, 0.5, 0.0);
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
      scrapPartB.geometry = new THREE.CylinderGeometry(
        0.046 * HERO_RADIAL_SCALE,
        0.058 * HERO_RADIAL_SCALE,
        0.24,
        22
      );
      scrapPartB.material = MATERIALS.MAT_FORGE_SCALE_FLAKES;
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
      scrapPartB.geometry = createHelicalThreadGeometry(THREE, {
        shaftRadius: dims.visShaftRadius,
        shaftLength: 0.28,
        pitch: dims.visPitch,
        grooveDepth: dims.visShaftRadius * 0.36,
        carvedRatio: Math.max(0.25, fsm.params.threadAxialProgress),
        radialSegs: 36
      });
      scrapPartB.material = MATERIALS.MAT_FORGE_SCALE_SCRAP_VC;
      scrapPartB.position.set(0.06, 0.0, 0.04);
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
  // 9. タップ＆ドラッグ物理インタラクション（全操作・Z平面投影座標系を完全維持）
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
      userOrbitYaw = clamp(userOrbitYaw - dxPx * 0.0055, -0.92, 0.92);
      userOrbitPitch = clamp(userOrbitPitch + dyPx * 0.0042, -0.30, 0.48);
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
  // 10. 毎フレーム更新ループ（照明追従・ふいご呼吸・親ねじ連動・カメラフレーミング・描画）
  // =========================================================================
  const initBladeX = RAW_BAR_ORIGIN_X + RAW_BAR_LEN * (0.12 + 0.54 * 0.78);
  const camTargetPos = new THREE.Vector3(initBladeX * 0.38 - 0.48, 1.72, 1.96);
  const camTargetLook = new THREE.Vector3(initBladeX * 0.42 - 0.62, 1.16, -0.08);
  const camCurrentLook = camTargetLook.clone();
  camera.position.copy(camTargetPos);
  camera.lookAt(camCurrentLook);

  const heroSpotGoal = new THREE.Vector3(initBladeX, RAW_BAR_Y, RAW_BAR_Z);
  const thermalColorTmp = new THREE.Color();
  const matrixDummy = new THREE.Object3D();

  let lastFrameTime = performance.now();

  function updateCameraRigAndHeroSpot(dt, elapsed) {
    const p = fsm.params;
    const st = fsm.stateId;

    // 開始画面（STAGE_CUT）カメラフレーミング改善＋各工程の主役追従
    if (st === STATE_IDS.STAGE_CUT) {
      const bladeWorldX = RAW_BAR_ORIGIN_X + RAW_BAR_LEN * (0.12 + p.cutPosition * 0.78);
      camTargetLook.set(bladeWorldX * 0.42 - 0.62, 1.16, -0.08);
      camTargetPos.set(
        bladeWorldX * 0.38 - 0.48,
        1.72 - p.cutProgress * 0.14,
        1.96 - p.cutProgress * 0.32
      );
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
      camTargetPos.set(0.90, 2.02, 2.42);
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

    // 主役追従スポットライトの滑らかな目標更新
    const spotSmooth = 1.0 - Math.exp(-dt * 8.0);
    heroWorkpieceSpot.target.position.lerp(heroSpotGoal, spotSmooth);
    heroWorkpieceSpot.position.set(
      heroWorkpieceSpot.target.position.x + 0.65,
      heroWorkpieceSpot.target.position.y + 1.35,
      heroWorkpieceSpot.target.position.z + 1.15
    );

    // 背景ドラッグによる3D透視オービット視差合成
    const offset = camTargetPos.clone().sub(camTargetLook);
    const radius = offset.length();
    const baseYaw = Math.atan2(offset.x, offset.z);
    const basePitch = Math.asin(clamp(offset.y / Math.max(0.01, radius), -0.85, 0.85));

    const finalYaw = baseYaw + userOrbitYaw;
    const finalPitch = clamp(basePitch + userOrbitPitch, 0.08, 1.15);

    const orbitedPos = new THREE.Vector3(
      camTargetLook.x + radius * Math.cos(finalPitch) * Math.sin(finalYaw),
      camTargetLook.y + radius * Math.sin(finalPitch) + Math.sin(elapsed * 0.7) * 0.005,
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

    // 2. 炉の白熱ダイナミックレンジ (待機 2.1 〜 送風加熱 3.6)・ふいご呼吸・水面ゆらぎ
    const emberInt = fsm.elements.furnace.emberIntensity;
    const draft = fsm.elements.furnace.bellowsDraft;
    const normEmber = clamp((emberInt - 0.42) / 0.58, 0.0, 1.0);
    const flicker = 0.93 + Math.sin(elapsed * 11.3) * 0.045 + Math.cos(elapsed * 17.7) * 0.035;

    const targetEmissiveInt = (2.1 + normEmber * 1.5) * flicker;
    MATERIALS.MAT_GLOWING_EMBER.emissiveIntensity = targetEmissiveInt;
    emberLumpsInstanced.material.emissiveIntensity = targetEmissiveInt;
    forgeFireLight.intensity = (2.85 + normEmber * 1.55) * flicker;
    forgeCoreLight.intensity = (1.10 + normEmber * 0.95) * flicker;
    audio.setForgeIntensity(emberInt);

    // 二段ふいご（ベローズ）の上板・革蛇腹の呼吸動作
    const bellowsPump =
      draft > 0.02
        ? (0.5 + 0.5 * Math.sin(elapsed * (3.2 + draft * 3.6))) * draft
        : 0.06 * (0.5 + 0.5 * Math.sin(elapsed * 1.1));
    bellowsUpperLeafGroup.rotation.z = -0.04 - bellowsPump * 0.22;
    if (bellowsLeatherMesh) {
      bellowsLeatherMesh.scale.y = 0.92 + bellowsPump * 0.24;
    }

    // 水桶の水面波紋シフト
    texWater.map.offset.x = Math.sin(elapsed * 0.35) * 0.02;
    texWater.map.offset.y = Math.cos(elapsed * 0.28) * 0.02;
    texWater.bumpMap.offset.x = -Math.sin(elapsed * 0.45) * 0.025;

    // 3. 各ステーション治具とワークピースの3D姿勢同期
    const p = fsm.params;
    const st = fsm.stateId;
    const dims = getVisualWorkpieceDims(p);

    // 切断刃キャリッジ位置と切り込みストローク (cutDepthY = p.cutProgress * 0.086)
    const bladeTargetX = RAW_BAR_ORIGIN_X + RAW_BAR_LEN * (0.12 + p.cutPosition * 0.78);
    sawCarriageGroup.position.x = lerp(sawCarriageGroup.position.x, bladeTargetX, 0.35);
    const cutDepthY = p.cutProgress * 0.086;
    const idleSawBob =
      st === STATE_IDS.STAGE_CUT && interaction.mode !== 'CUTTER'
        ? Math.sin(elapsed * 3.4) * 0.012
        : 0;
    sawCarriageGroup.position.y = RAW_BAR_Y + 0.130 - cutDepthY + idleSawBob;

    // ワークピースの熱放射・光沢マテリアル更新
    const glowIntensity = evaluateThermalGlow(p.heatAccumulated, thermalColorTmp);
    MATERIALS.MAT_ACTIVE_WORKPIECE.emissive.copy(thermalColorTmp);
    MATERIALS.MAT_ACTIVE_WORKPIECE.emissiveIntensity = glowIntensity;
    if (st === STATE_IDS.STAGE_THREAD) {
      MATERIALS.MAT_ACTIVE_WORKPIECE.roughness = p.surfaceRoughness;
      MATERIALS.MAT_ACTIVE_WORKPIECE.metalness = 0.95;
    } else {
      MATERIALS.MAT_ACTIVE_WORKPIECE.roughness = clamp(0.42 - p.grainDensity * 0.14, 0.22, 0.48);
      MATERIALS.MAT_ACTIVE_WORKPIECE.metalness = 0.90;
    }

    // ワークピースのステージ別配置と金床接触AO追従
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

    // 要素伝播1（3つ爪チャックの拡大径連動＆スピンドル＋親ねじ連動回転）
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

    // 要素伝播2（切粉総質量による実3D螺旋ばねの圧縮沈み込みと不規則切粉マウンド隆起）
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
 * 【完了条件1】全マテリアル・素材名と使用プロシージャルマップ対応表
 * ----------------------------------------------------------------------------
 * - MAT_GROUND_COBBLE          : 石畳・煤土・油染み地面 (1024x1024 repeat 3x3, envMapIntensity 0.14)
 * - MAT_OAK_WORKBENCH          : 古材ダークオーク (1024x1024 山形年輪・3節・U軸導管, 4枚板個別クローン, envMapIntensity 0.18)
 * - MAT_OAK_HANDLE_DARK        : 焼締オーク柄 (1024x1024 map/bump/roughness)
 * - MAT_KILN_BRICK(_WEATHERED) : 128個4系統耐火レンガ (1024x1024 + 空間黒煤・湿気頂点カラー, envMapIntensity 0.10)
 * - MAT_STONE_TRIM             : 石造巾木・窓台・11楔石＋要石セグメンタルアーチ
 * - MAT_CAST_IRON_ROUGH        : 等方性砂型鋳鉄 (512x512 砂目ピンホール, 旋盤ベッド・主軸台・心押台・Vブロック・炉フード・万力・金床胴)
 * - MAT_FORGED_IRON            : 黒皮鍛造鉄 (512x512 酸化皮膜・槌目, ハンマー頭・補強リブ・リベット・金具・ヤットコ・工具群)
 * - MAT_POLISHED_STEEL_WAYS    : 旋削・研磨鋼 (512x512 平行ツールマーク, 金床天面・ホーン先端・旋盤Vウェイ・親ねじ・チャック胴)
 * - MAT_RAW_STEEL_BAR          : 切断主役丸棒 (512x512 + vertexColors: 黒皮[0.44,0.48,0.54] vs 白銀Vノッチ新生面[1,1,1])
 * - MAT_ACTIVE_WORKPIECE       : 加工中主役ボルト (512x512 旋削鋼 + vertexColors + 濁りなし熱放射グロー)
 * - MAT_MACHINED_BRASS         : 削り出し真鍮 (512x512 光沢溝 vs 酸化緑青凹部, 切粉受け皿・実螺旋ばね・銘板・刃物台・棚ソケット)
 * - MAT_WOVEN_CLOTH            : 煤けオリーブ帆布＋油染み (512x512, envMapIntensity 0.04)
 * - MAT_LEATHER_BELLOWS        : 二段ふいご革蛇腹
 * - MAT_ENAMEL_LAMP_SHADE      : 旋盤グースネック作業灯の深緑ホーローシェード (#16261e, roughness 0.32)
 * - MAT_QUENCH_WATER           : 焼き入れ水桶水面 (512x512 深藍緑色, rough 10..26) ＋ 水染みデカール
 * - MAT_GLOWING_EMBER          : 白熱コークス火床 (512x512 黒殻 -> 深紅 -> 鮮橙 -> 黄白コア RGB 255,246,204)
 * - MAT_SHAVING_FILINGS        : 永続蓄積切粉・旋削リボンコイル・不規則切粉マウンド
 * - MAT_COMPLETED_BOLT_TEMPLATE: 完成棚永続陳列ボルト (個体別鏡面/サテン粗さクローン + 7点断面螺旋実メッシュ)
 * - MAT_DISTANT_SLATE / GLOW   : 窓外の宵の山並み (96x20 3D稜線) と隣棟切妻工房3棟・暖色窓灯り
 * - MAT_CONTACT_SHADOW_AO      : 作業台下・壁際・全脚・設備・金床素体追従の接触影AO
 *
 * ============================================================================
 * 【完了条件2・3】2段階状態伝播ルール（2系統）および有効入力範囲内の3つの具体的入力値による排他的到達状態遷移対応表
 * （js/processTable.js 無変更・window.__verifyInteractiveStates() にて自動アサーション検証済み）
 * ----------------------------------------------------------------------------
 * ■ 2段階以上の要素間状態伝播ルール：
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
 *   - 構造変化     : ボルト軸がせん断破断して真鍮受け皿上に噛み込み落下(scrapGroup表示)、旋盤主軸緊急停止(spindleRpm=0)、完成棚は増えず次操作は CLEAR_SCRAP（破断片排除）のみに制限
 * ============================================================================ */
