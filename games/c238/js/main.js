/**
 * main.js
 * 『つり革で けんすい』（tsurikawa_kensui_3d） Three.js (r128) リアルタイム3D本体
 * - 遊びの核（注意伝播モデル AttentionSystemModule による視線・注意蓄積・近隣伝播）と操作体系・状態機械を完全維持
 * - PMREM環境マップ（IBL）＋車窓外の架線柱・左岸近景樹木による「動く木漏れ日・遮光シャドウ」＋車内マテリアル fog:false 分離
 * - 長尺塩ビ床シートのクリアコート応答・起毛モケットのフレネルベルベット艶・セルロイド樹脂輪・異方性毛束・多層虹彩瞳
 * - 2段首リグのクォータニオン視線同期・立位乗客の実在背景つり革リングIKグリップ・呼吸＆車体揺れ0.16秒遅延の慣性身体追従
 * - 左右個別靴底接地AOパッド追従＋座面・背もたれ・荷物棚接触AOによる徹底した接地感
 */
(function () {
  'use strict';

  var AttentionMod = window.AttentionSystemModule;
  var TexMod = window.ProceduralTextures;
  var CharMod = window.CharacterBuilderModule;
  var EnvMod = window.EnvironmentBuilderModule;
  var AudioMod = window.AudioSynthModule;

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * clamp(t, 0, 1);
  }

  // ============================================================================
  // 全マテリアル一括生成（素材別物理応答・専用PBRテクスチャ・車内 fog:false 分離）
  // ============================================================================
  function createMaterialRegistry(THREE, TEX) {
    var V2 = THREE.Vector2;

    // 起毛モケット座席：斜め視線フレネル起毛リム艶 (1 - N·V)^3 * 0.14 を付与した MeshPhysicalMaterial
    var seatMoquetteMat = new THREE.MeshPhysicalMaterial({
      map: TEX.seatMoquetteCrimson.map,
      normalMap: TEX.seatMoquetteCrimson.normalMap,
      normalScale: new V2(1.35, 1.35),
      roughnessMap: TEX.seatMoquetteCrimson.roughnessMap,
      roughness: 0.90,
      metalness: 0.0,
      clearcoat: 0.08,
      clearcoatRoughness: 0.78,
      envMapIntensity: 0.34,
      fog: false
    });
    seatMoquetteMat.onBeforeCompile = function (shader) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <tonemapping_fragment>',
        'float moqNdotV = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);\n' +
        'float moqRim = pow(1.0 - moqNdotV, 3.0) * 0.14;\n' +
        'gl_FragColor.rgb += vec3(0.86, 0.24, 0.32) * moqRim;\n' +
        '#include <tonemapping_fragment>'
      );
    };

    var irisMat = new THREE.MeshPhysicalMaterial({
      map: TEX.eyeIrisDetail.map,
      normalMap: TEX.eyeIrisDetail.normalMap,
      normalScale: new V2(0.22, 0.22),
      roughnessMap: TEX.eyeIrisDetail.roughnessMap,
      roughness: 0.18,
      metalness: 0.02,
      clearcoat: 0.96,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.35,
      fog: false
    });

    return {
      // --- 車内建築・構造マテリアル（すべて fog: false で遠景フォグによる黒浮きを完全遮断） ---
      floorLinoleum: new THREE.MeshPhysicalMaterial({
        map: TEX.floorLinoleum.map,
        normalMap: TEX.floorLinoleum.normalMap,
        normalScale: new V2(0.24, 0.24),
        roughnessMap: TEX.floorLinoleum.roughnessMap,
        roughness: 0.64,
        metalness: 0.02,
        clearcoat: 0.16,
        clearcoatRoughness: 0.46,
        envMapIntensity: 0.68,
        fog: false
      }),
      woodWalnutTrimH: new THREE.MeshPhysicalMaterial({
        map: TEX.woodWalnutTrimH.map,
        normalMap: TEX.woodWalnutTrimH.normalMap,
        normalScale: new V2(0.80, 0.80),
        roughnessMap: TEX.woodWalnutTrimH.roughnessMap,
        roughness: 0.36,
        metalness: 0.04,
        clearcoat: 0.68,
        clearcoatRoughness: 0.20,
        envMapIntensity: 0.85,
        fog: false
      }),
      woodWalnutTrimV: new THREE.MeshPhysicalMaterial({
        map: TEX.woodWalnutTrimV.map,
        normalMap: TEX.woodWalnutTrimV.normalMap,
        normalScale: new V2(0.80, 0.80),
        roughnessMap: TEX.woodWalnutTrimV.roughnessMap,
        roughness: 0.36,
        metalness: 0.04,
        clearcoat: 0.68,
        clearcoatRoughness: 0.20,
        envMapIntensity: 0.85,
        fog: false
      }),
      woodWalnut: new THREE.MeshPhysicalMaterial({
        map: TEX.woodWalnut.map,
        normalMap: TEX.woodWalnut.normalMap,
        normalScale: new V2(0.80, 0.80),
        roughnessMap: TEX.woodWalnut.roughnessMap,
        roughness: 0.36,
        metalness: 0.04,
        clearcoat: 0.68,
        clearcoatRoughness: 0.20,
        envMapIntensity: 0.85,
        fog: false
      }),
      wallWainscotPanel: new THREE.MeshStandardMaterial({
        map: TEX.wallWainscotPanel.map,
        normalMap: TEX.wallWainscotPanel.normalMap,
        normalScale: new V2(0.48, 0.48),
        roughnessMap: TEX.wallWainscotPanel.roughnessMap,
        roughness: 0.74,
        metalness: 0.06,
        envMapIntensity: 0.52,
        fog: false
      }),
      ceilingEnamel: new THREE.MeshStandardMaterial({
        map: TEX.ceilingEnamel.map,
        normalMap: TEX.ceilingEnamel.normalMap,
        normalScale: new V2(0.45, 0.45),
        roughnessMap: TEX.ceilingEnamel.roughnessMap,
        roughness: 0.66,
        metalness: 0.05,
        envMapIntensity: 0.48,
        shadowSide: THREE.DoubleSide,
        fog: false
      }),
      ceilingLampAcrylic: new THREE.MeshStandardMaterial({
        color: 0xfff5e4,
        emissive: 0xffead0,
        emissiveIntensity: 0.82,
        roughness: 0.32,
        metalness: 0.02,
        fog: false
      }),
      metalPerforatedDark: new THREE.MeshStandardMaterial({
        map: TEX.metalPerforatedDark.map,
        normalMap: TEX.metalPerforatedDark.normalMap,
        normalScale: new V2(1.25, 1.25),
        roughnessMap: TEX.metalPerforatedDark.roughnessMap,
        roughness: 0.80,
        metalness: 0.44,
        envMapIntensity: 0.28,
        fog: false
      }),
      metalStainless: new THREE.MeshStandardMaterial({
        map: TEX.metalStainless.map,
        normalMap: TEX.metalStainless.normalMap,
        normalScale: new V2(0.25, 0.25),
        roughnessMap: TEX.metalStainless.roughnessMap,
        roughness: 0.22,
        metalness: 0.90,
        envMapIntensity: 1.30,
        fog: false
      }),
      metalBrass: new THREE.MeshStandardMaterial({
        map: TEX.metalBrass.map,
        normalMap: TEX.metalBrass.normalMap,
        normalScale: new V2(0.28, 0.28),
        roughnessMap: TEX.metalBrass.roughnessMap,
        roughness: 0.26,
        metalness: 0.88,
        envMapIntensity: 1.25,
        fog: false
      }),
      castAluminum: new THREE.MeshStandardMaterial({
        map: TEX.metalStainless.map,
        normalMap: TEX.metalStainless.normalMap,
        normalScale: new V2(0.32, 0.32),
        color: 0xc2cad4,
        roughness: 0.36,
        metalness: 0.78,
        envMapIntensity: 1.10,
        fog: false
      }),
      castIronDark: new THREE.MeshStandardMaterial({
        color: 0x16191e,
        normalMap: TEX.metalStainless.normalMap,
        normalScale: new V2(0.40, 0.40),
        roughness: 0.74,
        metalness: 0.45,
        envMapIntensity: 0.38,
        fog: false
      }),
      rubberGasket: new THREE.MeshStandardMaterial({
        color: 0x141518,
        roughness: 0.92,
        metalness: 0.02,
        envMapIntensity: 0.16,
        fog: false
      }),
      rubberDark: new THREE.MeshStandardMaterial({
        color: 0x181616,
        roughness: 0.86,
        metalness: 0.03,
        envMapIntensity: 0.22,
        fog: false
      }),
      cuffInnerDark: new THREE.MeshStandardMaterial({
        color: 0x161418,
        roughness: 0.96,
        metalness: 0.0,
        envMapIntensity: 0.10,
        fog: false
      }),
      rollBlindFabric: new THREE.MeshStandardMaterial({
        map: TEX.fabricCrispCotton.map,
        normalMap: TEX.fabricCrispCotton.normalMap,
        normalScale: new V2(0.65, 0.65),
        color: 0xd8c8a8,
        emissive: 0x5c3e1e,
        emissiveIntensity: 0.16,
        roughness: 0.88,
        metalness: 0.0,
        envMapIntensity: 0.28,
        fog: false
      }),
      seatMoquetteCrimson: seatMoquetteMat,
      windowGlass: new THREE.MeshPhysicalMaterial({
        color: 0xf2f8ff,
        transparent: true,
        opacity: 0.085,
        roughness: 0.04,
        metalness: 0.08,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        reflectivity: 0.88,
        envMapIntensity: 1.15,
        depthWrite: false,
        fog: false
      }),

      // --- つり革（専用セルロイド樹脂テクスチャ）・革製品・靴マテリアル ---
      strapRingIvory: new THREE.MeshPhysicalMaterial({
        map: TEX.celluloidStrapRing.map,
        normalMap: TEX.celluloidStrapRing.normalMap,
        normalScale: new V2(0.16, 0.16),
        roughnessMap: TEX.celluloidStrapRing.roughnessMap,
        color: 0xf0e3c8,
        roughness: 0.22,
        metalness: 0.02,
        clearcoat: 0.85,
        clearcoatRoughness: 0.12,
        envMapIntensity: 0.98,
        fog: false
      }),
      heroStrapRing: new THREE.MeshPhysicalMaterial({
        map: TEX.celluloidStrapRing.map,
        normalMap: TEX.celluloidStrapRing.normalMap,
        normalScale: new V2(0.16, 0.16),
        roughnessMap: TEX.celluloidStrapRing.roughnessMap,
        color: 0xf7ebd2,
        emissive: 0xd4881c,
        emissiveIntensity: 0.04,
        roughness: 0.22,
        metalness: 0.02,
        clearcoat: 0.85,
        clearcoatRoughness: 0.12,
        envMapIntensity: 1.08,
        fog: false
      }),
      leatherStrap: new THREE.MeshPhysicalMaterial({
        map: TEX.leatherStrap.map,
        normalMap: TEX.leatherStrap.normalMap,
        normalScale: new V2(0.65, 0.65),
        roughnessMap: TEX.leatherStrap.roughnessMap,
        roughness: 0.48,
        metalness: 0.03,
        clearcoat: 0.22,
        clearcoatRoughness: 0.36,
        envMapIntensity: 0.65,
        fog: false
      }),
      leatherDarkShoe: new THREE.MeshPhysicalMaterial({
        map: TEX.leatherStrap.map,
        normalMap: TEX.leatherStrap.normalMap,
        normalScale: new V2(0.65, 0.65),
        roughnessMap: TEX.leatherStrap.roughnessMap,
        color: 0x543828,
        roughness: 0.34,
        metalness: 0.04,
        clearcoat: 0.45,
        clearcoatRoughness: 0.22,
        envMapIntensity: 0.80,
        fog: false
      }),
      leatherBlackShoe: new THREE.MeshPhysicalMaterial({
        map: TEX.leatherStrap.map,
        roughnessMap: TEX.leatherStrap.roughnessMap,
        normalMap: TEX.leatherStrap.normalMap,
        normalScale: new V2(0.55, 0.55),
        color: 0x26282e,
        roughness: 0.32,
        metalness: 0.05,
        clearcoat: 0.50,
        clearcoatRoughness: 0.20,
        envMapIntensity: 0.85,
        fog: false
      }),

      // --- 人物衣服（4種の布地織り目 × fog: false） ---
      protagonistShirt: new THREE.MeshStandardMaterial({
        map: TEX.fabricCrispCotton.map,
        normalMap: TEX.fabricCrispCotton.normalMap,
        normalScale: new V2(0.75, 0.75),
        roughnessMap: TEX.fabricCrispCotton.roughnessMap,
        color: 0xf6f2e8,
        roughness: 0.86,
        metalness: 0.0,
        envMapIntensity: 0.32,
        fog: false
      }),
      protagonistVest: new THREE.MeshStandardMaterial({
        map: TEX.fabricCableKnit.map,
        normalMap: TEX.fabricCableKnit.normalMap,
        normalScale: new V2(0.85, 0.85),
        roughnessMap: TEX.fabricCableKnit.roughnessMap,
        color: 0x2b4570,
        roughness: 0.90,
        metalness: 0.0,
        envMapIntensity: 0.30,
        fog: false
      }),
      protagonistTrousers: new THREE.MeshStandardMaterial({
        map: TEX.fabricDenimTwill.map,
        normalMap: TEX.fabricDenimTwill.normalMap,
        normalScale: new V2(0.85, 0.85),
        roughnessMap: TEX.fabricDenimTwill.roughnessMap,
        color: 0x2b3546,
        roughness: 0.88,
        metalness: 0.0,
        envMapIntensity: 0.30,
        fog: false
      }),
      coatTealCotton: new THREE.MeshStandardMaterial({
        map: TEX.fabricCrispCotton.map,
        normalMap: TEX.fabricCrispCotton.normalMap,
        normalScale: new V2(0.85, 0.85),
        roughnessMap: TEX.fabricCrispCotton.roughnessMap,
        color: 0x2d7378,
        roughness: 0.87,
        metalness: 0.0,
        envMapIntensity: 0.32,
        fog: false
      }),
      slacksCharcoalTwill: new THREE.MeshStandardMaterial({
        map: TEX.fabricDenimTwill.map,
        normalMap: TEX.fabricDenimTwill.normalMap,
        normalScale: new V2(0.85, 0.85),
        roughnessMap: TEX.fabricDenimTwill.roughnessMap,
        color: 0x333840,
        roughness: 0.88,
        metalness: 0.0,
        envMapIntensity: 0.30,
        fog: false
      }),
      tweedCapBrown: new THREE.MeshStandardMaterial({
        map: TEX.fabricHerringbone.map,
        normalMap: TEX.fabricHerringbone.normalMap,
        normalScale: new V2(0.95, 0.95),
        roughnessMap: TEX.fabricHerringbone.roughnessMap,
        color: 0x725943,
        roughness: 0.92,
        metalness: 0.0,
        envMapIntensity: 0.28,
        fog: false
      }),
      cardiganOchreKnit: new THREE.MeshStandardMaterial({
        map: TEX.fabricCableKnit.map,
        normalMap: TEX.fabricCableKnit.normalMap,
        normalScale: new V2(1.05, 1.05),
        roughnessMap: TEX.fabricCableKnit.roughnessMap,
        color: 0xc58136,
        roughness: 0.93,
        metalness: 0.0,
        envMapIntensity: 0.30,
        fog: false
      }),
      corduroyBrownTwill: new THREE.MeshStandardMaterial({
        map: TEX.fabricDenimTwill.map,
        normalMap: TEX.fabricDenimTwill.normalMap,
        normalScale: new V2(0.95, 0.95),
        roughnessMap: TEX.fabricDenimTwill.roughnessMap,
        color: 0x5c3e28,
        roughness: 0.91,
        metalness: 0.0,
        envMapIntensity: 0.28,
        fog: false
      }),
      blazerPlumCotton: new THREE.MeshStandardMaterial({
        map: TEX.fabricCrispCotton.map,
        normalMap: TEX.fabricCrispCotton.normalMap,
        normalScale: new V2(0.85, 0.85),
        roughnessMap: TEX.fabricCrispCotton.roughnessMap,
        color: 0x7d3f60,
        roughness: 0.87,
        metalness: 0.0,
        envMapIntensity: 0.32,
        fog: false
      }),
      skirtNavyPleated: new THREE.MeshStandardMaterial({
        map: TEX.fabricDenimTwill.map,
        normalMap: TEX.fabricDenimTwill.normalMap,
        normalScale: new V2(0.85, 0.85),
        roughnessMap: TEX.fabricDenimTwill.roughnessMap,
        color: 0x232e47,
        roughness: 0.89,
        metalness: 0.0,
        envMapIntensity: 0.30,
        fog: false
      }),
      tightsDark: new THREE.MeshStandardMaterial({
        color: 0x221f26,
        roughness: 0.78,
        metalness: 0.0,
        envMapIntensity: 0.26,
        fog: false
      }),
      parkaOliveCotton: new THREE.MeshStandardMaterial({
        map: TEX.fabricCrispCotton.map,
        normalMap: TEX.fabricCrispCotton.normalMap,
        normalScale: new V2(0.85, 0.85),
        roughnessMap: TEX.fabricCrispCotton.roughnessMap,
        color: 0x567042,
        roughness: 0.88,
        metalness: 0.0,
        envMapIntensity: 0.32,
        fog: false
      }),
      denimIndigoTwill: new THREE.MeshStandardMaterial({
        map: TEX.fabricDenimTwill.map,
        normalMap: TEX.fabricDenimTwill.normalMap,
        normalScale: new V2(0.95, 0.95),
        roughnessMap: TEX.fabricDenimTwill.roughnessMap,
        color: 0x2b4366,
        roughness: 0.90,
        metalness: 0.0,
        envMapIntensity: 0.30,
        fog: false
      }),
      sneakerUpperNavy: new THREE.MeshStandardMaterial({
        map: TEX.fabricDenimTwill.map,
        normalMap: TEX.fabricDenimTwill.normalMap,
        normalScale: new V2(0.80, 0.80),
        color: 0x2c3b54,
        roughness: 0.86,
        metalness: 0.0,
        envMapIntensity: 0.30,
        fog: false
      }),
      sneakerSoleWhite: new THREE.MeshStandardMaterial({
        color: 0xece8de,
        roughness: 0.72,
        metalness: 0.02,
        envMapIntensity: 0.35,
        fog: false
      }),
      backpackCanvas: new THREE.MeshStandardMaterial({
        map: TEX.fabricHerringbone.map,
        normalMap: TEX.fabricHerringbone.normalMap,
        normalScale: new V2(0.90, 0.90),
        roughnessMap: TEX.fabricHerringbone.roughnessMap,
        color: 0x998467,
        roughness: 0.91,
        metalness: 0.0,
        envMapIntensity: 0.30,
        fog: false
      }),
      coatForestHerringbone: new THREE.MeshStandardMaterial({
        map: TEX.fabricHerringbone.map,
        normalMap: TEX.fabricHerringbone.normalMap,
        normalScale: new V2(0.90, 0.90),
        roughnessMap: TEX.fabricHerringbone.roughnessMap,
        color: 0x315744,
        roughness: 0.91,
        metalness: 0.0,
        envMapIntensity: 0.30,
        fog: false
      }),
      mufflerMustardKnit: new THREE.MeshStandardMaterial({
        map: TEX.fabricCableKnit.map,
        normalMap: TEX.fabricCableKnit.normalMap,
        normalScale: new V2(1.05, 1.05),
        roughnessMap: TEX.fabricCableKnit.roughnessMap,
        color: 0xd4a23a,
        roughness: 0.93,
        metalness: 0.0,
        envMapIntensity: 0.30,
        fog: false
      }),
      skirtBrownLong: new THREE.MeshStandardMaterial({
        map: TEX.fabricCrispCotton.map,
        normalMap: TEX.fabricCrispCotton.normalMap,
        normalScale: new V2(0.85, 0.85),
        color: 0x4b362b,
        roughness: 0.90,
        metalness: 0.0,
        envMapIntensity: 0.28,
        fog: false
      }),
      suitCharcoalHerringbone: new THREE.MeshStandardMaterial({
        map: TEX.fabricHerringbone.map,
        normalMap: TEX.fabricHerringbone.normalMap,
        normalScale: new V2(0.85, 0.85),
        roughnessMap: TEX.fabricHerringbone.roughnessMap,
        color: 0x3a3f48,
        roughness: 0.88,
        metalness: 0.0,
        envMapIntensity: 0.32,
        fog: false
      }),
      tieBurgundy: new THREE.MeshStandardMaterial({
        map: TEX.fabricCrispCotton.map,
        normalMap: TEX.fabricCrispCotton.normalMap,
        normalScale: new V2(0.55, 0.55),
        color: 0x8e2432,
        roughness: 0.72,
        metalness: 0.02,
        envMapIntensity: 0.40,
        fog: false
      }),
      conductorUniform: new THREE.MeshStandardMaterial({
        map: TEX.fabricNavyUniform.map,
        normalMap: TEX.fabricNavyUniform.normalMap,
        normalScale: new V2(0.85, 0.85),
        roughnessMap: TEX.fabricNavyUniform.roughnessMap,
        color: 0x849cd0,
        roughness: 0.86,
        metalness: 0.0,
        envMapIntensity: 0.34,
        fog: false
      }),
      gloveWhiteCloth: new THREE.MeshStandardMaterial({
        map: TEX.fabricCrispCotton.map,
        normalMap: TEX.fabricCrispCotton.normalMap,
        normalScale: new V2(0.65, 0.65),
        color: 0xf2f0ea,
        roughness: 0.84,
        metalness: 0.0,
        envMapIntensity: 0.35,
        fog: false
      }),
      bookPageCream: new THREE.MeshStandardMaterial({
        color: 0xf3ead8,
        roughness: 0.88,
        metalness: 0.0,
        fog: false
      }),

      // --- 肌3種（部位別血色・ラフネス差）・専用異方性毛束3種・多層虹彩瞳 ---
      skinFair: new THREE.MeshStandardMaterial({
        map: TEX.skinFair.map,
        normalMap: TEX.skinFair.normalMap,
        normalScale: new V2(0.24, 0.24),
        roughnessMap: TEX.skinFair.roughnessMap,
        roughness: 0.88,
        metalness: 0.01,
        envMapIntensity: 0.44,
        fog: false
      }),
      skinWarm: new THREE.MeshStandardMaterial({
        map: TEX.skinWarm.map,
        normalMap: TEX.skinWarm.normalMap,
        normalScale: new V2(0.24, 0.24),
        roughnessMap: TEX.skinWarm.roughnessMap,
        roughness: 0.88,
        metalness: 0.01,
        envMapIntensity: 0.44,
        fog: false
      }),
      skinTan: new THREE.MeshStandardMaterial({
        map: TEX.skinTan.map,
        normalMap: TEX.skinTan.normalMap,
        normalScale: new V2(0.24, 0.24),
        roughnessMap: TEX.skinTan.roughnessMap,
        roughness: 0.88,
        metalness: 0.01,
        envMapIntensity: 0.44,
        fog: false
      }),
      hairDark: new THREE.MeshStandardMaterial({
        map: TEX.hairStrandFlow.map,
        normalMap: TEX.hairStrandFlow.normalMap,
        normalScale: new V2(0.55, 0.55),
        roughnessMap: TEX.hairStrandFlow.roughnessMap,
        color: 0x2a211e,
        roughness: 0.56,
        metalness: 0.03,
        envMapIntensity: 0.48,
        fog: false
      }),
      hairChestnut: new THREE.MeshStandardMaterial({
        map: TEX.hairStrandFlow.map,
        normalMap: TEX.hairStrandFlow.normalMap,
        normalScale: new V2(0.55, 0.55),
        roughnessMap: TEX.hairStrandFlow.roughnessMap,
        color: 0x663c26,
        roughness: 0.56,
        metalness: 0.03,
        envMapIntensity: 0.48,
        fog: false
      }),
      hairSilver: new THREE.MeshStandardMaterial({
        map: TEX.hairStrandFlow.map,
        normalMap: TEX.hairStrandFlow.normalMap,
        normalScale: new V2(0.55, 0.55),
        roughnessMap: TEX.hairStrandFlow.roughnessMap,
        color: 0xa6aeb8,
        roughness: 0.56,
        metalness: 0.04,
        envMapIntensity: 0.52,
        fog: false
      }),
      eyeSclera: new THREE.MeshPhysicalMaterial({
        color: 0xfbf9f4,
        roughness: 0.18,
        metalness: 0.0,
        clearcoat: 0.90,
        clearcoatRoughness: 0.07,
        envMapIntensity: 0.95,
        fog: false
      }),
      eyeIris: irisMat,
      eyePupil: irisMat,
      corneaLens: new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.12,
        roughness: 0.03,
        metalness: 0.04,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        reflectivity: 0.94,
        envMapIntensity: 1.55,
        depthWrite: false,
        fog: false
      }),
      eyeCatchlight: new THREE.MeshBasicMaterial({
        color: 0xffffff,
        fog: false
      }),
      mouthInner: new THREE.MeshStandardMaterial({
        color: 0x3b2224,
        roughness: 0.72,
        metalness: 0.0,
        fog: false
      }),
      cheekBlush: new THREE.MeshStandardMaterial({
        color: 0xe8646c,
        emissive: 0x802028,
        emissiveIntensity: 0.20,
        roughness: 0.65,
        metalness: 0.0,
        fog: false
      }),
      eyeglassLens: new THREE.MeshPhysicalMaterial({
        color: 0xf0f8ff,
        transparent: true,
        opacity: 0.22,
        roughness: 0.04,
        metalness: 0.10,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        envMapIntensity: 1.65,
        reflectivity: 0.92,
        depthWrite: false,
        fog: false
      }),

      // --- 駅の旗ペナント布6色（車内・路線図にも共用、fog: false） ---
      flagClothSun: new THREE.MeshStandardMaterial({
        map: TEX.fabricClothLight.map,
        normalMap: TEX.fabricClothLight.normalMap,
        normalScale: new V2(0.80, 0.80),
        roughnessMap: TEX.fabricClothLight.roughnessMap,
        color: 0xd94f30,
        roughness: 0.88,
        metalness: 0.0,
        envMapIntensity: 0.32,
        side: THREE.DoubleSide,
        fog: false
      }),
      flagClothMountain: new THREE.MeshStandardMaterial({
        map: TEX.fabricClothLight.map,
        normalMap: TEX.fabricClothLight.normalMap,
        normalScale: new V2(0.80, 0.80),
        roughnessMap: TEX.fabricClothLight.roughnessMap,
        color: 0x2d8659,
        roughness: 0.88,
        metalness: 0.0,
        envMapIntensity: 0.32,
        side: THREE.DoubleSide,
        fog: false
      }),
      flagClothOcean: new THREE.MeshStandardMaterial({
        map: TEX.fabricClothLight.map,
        normalMap: TEX.fabricClothLight.normalMap,
        normalScale: new V2(0.80, 0.80),
        roughnessMap: TEX.fabricClothLight.roughnessMap,
        color: 0x2667a8,
        roughness: 0.88,
        metalness: 0.0,
        envMapIntensity: 0.32,
        side: THREE.DoubleSide,
        fog: false
      }),
      flagClothSakura: new THREE.MeshStandardMaterial({
        map: TEX.fabricClothLight.map,
        normalMap: TEX.fabricClothLight.normalMap,
        normalScale: new V2(0.80, 0.80),
        roughnessMap: TEX.fabricClothLight.roughnessMap,
        color: 0xc9597e,
        roughness: 0.88,
        metalness: 0.0,
        envMapIntensity: 0.32,
        side: THREE.DoubleSide,
        fog: false
      }),
      flagClothGinkgo: new THREE.MeshStandardMaterial({
        map: TEX.fabricClothLight.map,
        normalMap: TEX.fabricClothLight.normalMap,
        normalScale: new V2(0.80, 0.80),
        roughnessMap: TEX.fabricClothLight.roughnessMap,
        color: 0xd69629,
        roughness: 0.88,
        metalness: 0.0,
        envMapIntensity: 0.32,
        side: THREE.DoubleSide,
        fog: false
      }),
      flagClothStar: new THREE.MeshStandardMaterial({
        map: TEX.fabricClothLight.map,
        normalMap: TEX.fabricClothLight.normalMap,
        normalScale: new V2(0.80, 0.80),
        roughnessMap: TEX.fabricClothLight.roughnessMap,
        color: 0x5d4696,
        roughness: 0.88,
        metalness: 0.0,
        envMapIntensity: 0.32,
        side: THREE.DoubleSide,
        fog: false
      }),

      // --- 車窓外地形・水面・鉄道構造物・沿線建築（夕霞空気遠近 fog: true） ---
      exteriorTerrain: new THREE.MeshStandardMaterial({
        map: TEX.grassEarth.map,
        normalMap: TEX.grassEarth.normalMap,
        normalScale: new V2(0.95, 0.95),
        roughnessMap: TEX.grassEarth.roughnessMap,
        roughness: 0.92,
        metalness: 0.0,
        envMapIntensity: 0.35,
        vertexColors: true
      }),
      ballastBed: new THREE.MeshStandardMaterial({
        map: TEX.ballastGravel.map,
        normalMap: TEX.ballastGravel.normalMap,
        normalScale: new V2(1.25, 1.25),
        roughnessMap: TEX.ballastGravel.roughnessMap,
        roughness: 0.94,
        metalness: 0.02,
        envMapIntensity: 0.30
      }),
      woodSleeper: new THREE.MeshStandardMaterial({
        map: TEX.woodSleeper.map,
        normalMap: TEX.woodSleeper.normalMap,
        normalScale: new V2(1.05, 1.05),
        roughnessMap: TEX.woodSleeper.roughnessMap,
        roughness: 0.84,
        metalness: 0.02,
        envMapIntensity: 0.35
      }),
      stoneMasonry: new THREE.MeshStandardMaterial({
        map: TEX.stoneBrick.map,
        normalMap: TEX.stoneBrick.normalMap,
        normalScale: new V2(1.15, 1.15),
        roughnessMap: TEX.stoneBrick.roughnessMap,
        roughness: 0.86,
        metalness: 0.03,
        envMapIntensity: 0.38
      }),
      catenarySteel: new THREE.MeshStandardMaterial({
        map: TEX.metalStainless.map,
        normalMap: TEX.metalStainless.normalMap,
        normalScale: new V2(0.30, 0.30),
        color: 0x626c76,
        roughness: 0.44,
        metalness: 0.68,
        envMapIntensity: 0.95
      }),
      waterRiver: new THREE.MeshPhysicalMaterial({
        map: TEX.waterRiver.map,
        normalMap: TEX.waterWaveSecondary.normalMap,
        normalScale: new V2(1.18, 1.18),
        roughnessMap: TEX.waterRiver.roughnessMap,
        clearcoat: 0.96,
        clearcoatRoughness: 0.05,
        roughness: 0.07,
        metalness: 0.14,
        envMapIntensity: 1.55
      }),
      houseWallTimberPlaster: new THREE.MeshStandardMaterial({
        map: TEX.houseWallTimberPlaster.map,
        normalMap: TEX.houseWallTimberPlaster.normalMap,
        normalScale: new V2(1.05, 1.05),
        roughnessMap: TEX.houseWallTimberPlaster.roughnessMap,
        roughness: 0.90,
        metalness: 0.01,
        envMapIntensity: 0.36
      }),
      roofKawaraTile: new THREE.MeshStandardMaterial({
        map: TEX.roofKawaraTile.map,
        normalMap: TEX.roofKawaraTile.normalMap,
        normalScale: new V2(1.30, 1.30),
        roughnessMap: TEX.roofKawaraTile.roughnessMap,
        roughness: 0.48,
        metalness: 0.12,
        envMapIntensity: 0.72
      }),
      countryRoadAsphalt: new THREE.MeshStandardMaterial({
        map: TEX.countryRoadAsphalt.map,
        normalMap: TEX.countryRoadAsphalt.normalMap,
        normalScale: new V2(0.85, 0.85),
        roughnessMap: TEX.countryRoadAsphalt.roughnessMap,
        roughness: 0.88,
        metalness: 0.02,
        envMapIntensity: 0.32
      }),
      corrugatedRustRoof: new THREE.MeshStandardMaterial({
        map: TEX.corrugatedRustRoof.map,
        normalMap: TEX.corrugatedRustRoof.normalMap,
        normalScale: new V2(1.20, 1.20),
        roughnessMap: TEX.corrugatedRustRoof.roughnessMap,
        roughness: 0.68,
        metalness: 0.34,
        envMapIntensity: 0.56
      }),

      // --- 天球・接地AO（toneMapped:false, depthWrite:false, fog:false）・視線＆エフェクト ---
      skyDome: new THREE.MeshBasicMaterial({
        map: TEX.skyGradient,
        side: THREE.BackSide,
        fog: false
      }),
      contactAO: new THREE.MeshBasicMaterial({
        map: TEX.contactAO,
        transparent: true,
        opacity: 0.86,
        toneMapped: false,
        depthWrite: false,
        fog: false
      }),
      seatContactAO: new THREE.MeshBasicMaterial({
        map: TEX.contactAO,
        transparent: true,
        opacity: 0.82,
        toneMapped: false,
        depthWrite: false,
        fog: false
      }),
      footAmbientAO: new THREE.MeshBasicMaterial({
        map: TEX.contactAO,
        transparent: true,
        opacity: 0.36,
        toneMapped: false,
        depthWrite: false,
        fog: false
      }),
      shoeSoleAO: new THREE.MeshBasicMaterial({
        map: TEX.shoeSoleAO || TEX.contactAO,
        transparent: true,
        opacity: 0.86,
        toneMapped: false,
        depthWrite: false,
        fog: false
      }),
      linearAO: new THREE.MeshBasicMaterial({
        map: TEX.linearAO,
        transparent: true,
        opacity: 0.95,
        toneMapped: false,
        depthWrite: false,
        fog: false
      }),
      safeContourGlow: new THREE.MeshBasicMaterial({
        color: 0xf2b43b,
        transparent: true,
        opacity: 0.18,
        depthWrite: false,
        fog: false
      }),
      comboGoldRing: new THREE.MeshBasicMaterial({
        color: 0xf5ca56,
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
        fog: false
      }),
      effectRipple: new THREE.MeshBasicMaterial({
        color: 0xe8dfd0,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
        fog: false
      }),
      gazeConeSafe: new THREE.MeshBasicMaterial({
        map: TEX.gazeBeam,
        color: 0x8ec8dc,
        transparent: true,
        opacity: 0.10,
        side: THREE.DoubleSide,
        depthWrite: false,
        fog: false
      }),
      gazeConeWarn: new THREE.MeshBasicMaterial({
        map: TEX.gazeBeam,
        color: 0xf27030,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthWrite: false,
        fog: false
      }),
      propagationPulseTube: new THREE.MeshBasicMaterial({
        color: 0xf27830,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        fog: false
      })
    };
  }

  // ============================================================================
  // ジオメトリ・IK・無文字旗レリーフ・8方位円弧ヘルパー
  // ============================================================================
  function createRoundedTriangleRingGeometry(THREE, scale, tubeRadius) {
    var s = scale || 1.0;
    var pts = [
      new THREE.Vector3(0.0 * s, 0.095 * s, 0),
      new THREE.Vector3(0.058 * s, 0.032 * s, 0),
      new THREE.Vector3(0.082 * s, -0.052 * s, 0),
      new THREE.Vector3(0.045 * s, -0.082 * s, 0),
      new THREE.Vector3(-0.045 * s, -0.082 * s, 0),
      new THREE.Vector3(-0.082 * s, -0.052 * s, 0),
      new THREE.Vector3(-0.058 * s, 0.032 * s, 0)
    ];
    var curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.45);
    return new THREE.TubeGeometry(curve, 44, tubeRadius || 0.0155, 18, true);
  }

  function createHorizontalSectorArcGeometry(THREE, innerR, outerR, centerAzimuth, halfSpanRad, segs) {
    var n = segs || 10;
    var verts = [];
    var indices = [];
    for (var i = 0; i <= n; i++) {
      var a = centerAzimuth - halfSpanRad + (i / n) * (halfSpanRad * 2.0);
      var sa = Math.sin(a);
      var ca = Math.cos(a);
      verts.push(innerR * sa, 0, innerR * ca);
      verts.push(outerR * sa, 0, outerR * ca);
    }
    for (var j = 0; j < n; j++) {
      var b = j * 2;
      indices.push(b, b + 1, b + 2);
      indices.push(b + 1, b + 3, b + 2);
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * 親階層に非等方スケールがある場合でも純粋回転基底を抽出して正確なクォータニオンを求めるヘルパー
   */
  function extractWorldPureQuaternion(THREE, obj, outQuat) {
    var e = obj.matrixWorld.elements;
    var xAxis = new THREE.Vector3(e[0], e[1], e[2]).normalize();
    var yAxis = new THREE.Vector3(e[4], e[5], e[6]).normalize();
    var zAxis = new THREE.Vector3().crossVectors(xAxis, yAxis).normalize();
    yAxis.crossVectors(zAxis, xAxis).normalize();
    var rotMat = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis);
    return outQuat.setFromRotationMatrix(rotMat);
  }

  function solveTwoBoneArmIK(THREE, shoulderGroup, elbowGroup, shoulderWorld, targetWorld, upperLen, foreLen, poleOutVec) {
    var dx = targetWorld.x - shoulderWorld.x;
    var dy = targetWorld.y - shoulderWorld.y;
    var dz = targetWorld.z - shoulderWorld.z;
    var dist = Math.hypot(dx, dy, dz);
    var maxReach = (upperLen + foreLen) * 0.992;
    var minReach = Math.abs(upperLen - foreLen) + 0.03;
    var clampedDist = clamp(dist, minReach, maxReach);

    var cosShoulder = clamp(
      (upperLen * upperLen + clampedDist * clampedDist - foreLen * foreLen) / (2 * upperLen * clampedDist),
      -1, 1
    );
    var angleShoulder = Math.acos(cosShoulder);

    var dir = new THREE.Vector3(dx, dy, dz);
    if (dir.lengthSq() < 1e-6) dir.set(0, 1, 0);
    dir.normalize();

    var pole = poleOutVec.clone().normalize();
    var ortho = pole.clone().addScaledVector(dir, -pole.dot(dir));
    if (ortho.lengthSq() < 1e-5) ortho.set(1, 0, 0.2).normalize();
    else ortho.normalize();

    var upperDir = dir.clone().multiplyScalar(Math.cos(angleShoulder)).addScaledVector(ortho, Math.sin(angleShoulder)).normalize();
    var elbowWorld = new THREE.Vector3(
      shoulderWorld.x + upperDir.x * upperLen,
      shoulderWorld.y + upperDir.y * upperLen,
      shoulderWorld.z + upperDir.z * upperLen
    );
    var foreDir = new THREE.Vector3(
      targetWorld.x - elbowWorld.x,
      targetWorld.y - elbowWorld.y,
      targetWorld.z - elbowWorld.z
    ).normalize();

    var downAxis = new THREE.Vector3(0, -1, 0);
    var qUpperWorld = new THREE.Quaternion().setFromUnitVectors(downAxis, upperDir);
    var qParentWorld = new THREE.Quaternion();
    if (shoulderGroup.parent) {
      extractWorldPureQuaternion(THREE, shoulderGroup.parent, qParentWorld);
    }
    shoulderGroup.quaternion.copy(qParentWorld.clone().invert().multiply(qUpperWorld));

    var qForeWorld = new THREE.Quaternion().setFromUnitVectors(downAxis, foreDir);
    elbowGroup.quaternion.copy(qUpperWorld.clone().invert().multiply(qForeWorld));
  }

  function createFlagEmblemGroup(THREE, MAT, motifIndex) {
    var g = new THREE.Group();
    var kind = motifIndex % 6;
    if (kind === 0) {
      var sunDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.014, 22), MAT.metalBrass);
      sunDisc.rotation.x = Math.PI * 0.5;
      g.add(sunDisc);
      for (var r = 0; r < 6; r++) {
        var ang = (r / 6) * Math.PI * 2;
        var ray = new THREE.Mesh(new THREE.SphereGeometry(0.010, 12, 10), MAT.metalBrass);
        ray.position.set(Math.cos(ang) * 0.062, Math.sin(ang) * 0.062, 0);
        g.add(ray);
      }
    } else if (kind === 1) {
      var p1 = new THREE.Mesh(new THREE.ConeGeometry(0.048, 0.085, 18), MAT.protagonistShirt);
      p1.position.set(-0.022, -0.008, 0);
      p1.scale.set(1, 1, 0.35);
      var p2 = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.068, 18), MAT.metalBrass);
      p2.position.set(0.028, -0.016, 0.003);
      p2.scale.set(1, 1, 0.35);
      g.add(p1, p2);
    } else if (kind === 2) {
      for (var w = 0; w < 2; w++) {
        var wavePts = [
          new THREE.Vector3(-0.055, -0.02 + w * 0.035, 0),
          new THREE.Vector3(-0.018, 0.005 + w * 0.035, 0),
          new THREE.Vector3(0.018, -0.02 + w * 0.035, 0),
          new THREE.Vector3(0.055, 0.005 + w * 0.035, 0)
        ];
        var waveGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(wavePts), 20, 0.009, 12, false);
        g.add(new THREE.Mesh(waveGeo, MAT.protagonistShirt));
      }
    } else if (kind === 3) {
      for (var p = 0; p < 5; p++) {
        var a = (p / 5) * Math.PI * 2 + 0.3;
        var petal = new THREE.Mesh(new THREE.SphereGeometry(0.021, 14, 12), MAT.protagonistShirt);
        petal.scale.set(0.85, 1.15, 0.38);
        petal.position.set(Math.cos(a) * 0.034, Math.sin(a) * 0.034, 0);
        petal.rotation.z = a - Math.PI * 0.5;
        g.add(petal);
      }
      g.add(new THREE.Mesh(new THREE.SphereGeometry(0.016, 14, 12), MAT.metalBrass));
    } else if (kind === 4) {
      for (var l = -1; l <= 1; l++) {
        var leaf = new THREE.Mesh(new THREE.SphereGeometry(0.028, 14, 12), MAT.protagonistShirt);
        leaf.scale.set(0.75, 1.35, 0.32);
        leaf.position.set(l * 0.022, 0.008 - Math.abs(l) * 0.008, 0);
        leaf.rotation.z = -l * 0.38;
        g.add(leaf);
      }
    } else {
      var moonPts = [
        new THREE.Vector3(0.022, 0.048, 0),
        new THREE.Vector3(-0.026, 0.020, 0),
        new THREE.Vector3(-0.026, -0.020, 0),
        new THREE.Vector3(0.022, -0.048, 0)
      ];
      var moonGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(moonPts), 20, 0.012, 12, false);
      g.add(new THREE.Mesh(moonGeo, MAT.metalBrass));
      var starDot = new THREE.Mesh(new THREE.SphereGeometry(0.015, 14, 12), MAT.protagonistShirt);
      starDot.position.set(0.028, 0.004, 0);
      g.add(starDot);
    }
    return g;
  }

  // ============================================================================
  // ゲーム本体クラス
  // ============================================================================
  function TsurikawaKensuiGame(container) {
    this.container = container;
    this.THREE = window.THREE;
    this.audio = new AudioMod.TrainAudioSynth();
    this.attention = new AttentionMod.AttentionSystem({
      propagationRadius: 2.75,
      propagationGain: 1.45,
      directGain: 1.48,
      decayRate: 0.75
    });

    this.state = {
      carStage: 1,
      completedReps: 0,
      armBulkLevel: 0.0,
      flagsCount: 0,
      stationProgress: 0.55,
      repStreak: 0,

      actionStateId: 'STATE_IDLE_READY',
      lastOutcomeStateId: 'NONE',

      postureState: 'STANDING_CALM',
      strapPhysicsMode: 'CALM_HANG',
      canGrabStrap: true,
      canSteadyBouncingStrap: false,
      requiresStandUpInput: false,

      bodyLift: 0.0,
      prevBodyLift: 0.0,
      verticalSpeed: 0.0,
      lateralOffset: 0.0,
      repArmed: true,
      repPulseTimer: 0.0,
      shockImpulseTimer: 0.0,
      autoHoldCyclePhase: 0.0,
      repsInCurrentHold: 0,
      peakDetectionDuringAttempt: 0.0,

      strapBounceY: 0.0,
      strapBounceVelY: 0.0,
      strapSwingX: 0.0,
      strapSwingVelX: 0.0,
      strapSwingZ: 0.0,
      boingCooldown: 0.0,
      stumbleTimer: 0.0,

      trainSpeed: 1.0,
      worldScrollZ: 0.0,
      stationStopTimer: 0.0,
      doorOpenAmount: 0.0,

      camAzimuth: 0.34,
      camPitch: 0.08,
      camDistance: 2.85,
      targetAzimuth: 0.34,
      targetPitch: 0.08
    };

    this.input = {
      active: false,
      pointerId: null,
      mode: 'none',
      startX: 0,
      startY: 0,
      currX: 0,
      currY: 0,
      startTime: 0,
      holdSec: 0,
      dragPullRatio: 0,
      dragLateralRatio: 0,
      orbitStartAz: 0,
      orbitStartPitch: 0
    };

    this.elapsed = 0.0;
    this.rafId = null;
    this.stationFlagMeshes = [];
    this.comboHaloMeshes = [];
    this.passengerRigs = [];
    this.propagationArcs = [];
    this.directionalRiskSectors = [];
    this.conductorRig = null;

    this._initThree();
    this._buildMaterialsAndTextures();
    this._buildWorld();
    this._bindEvents();
    this._syncStageActivation();
  }

  TsurikawaKensuiGame.prototype._initThree = function () {
    var THREE = this.THREE;
    var w = Math.max(320, this.container.clientWidth || window.innerWidth);
    var h = Math.max(240, this.container.clientHeight || window.innerHeight);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xc9936a);
    // 遠景山並み用の夕霞フォグ（車内専用マテリアルは fog: false により白浮きゼロ）
    this.scene.fog = new THREE.FogExp2(0xc9936a, 0.0068);

    this.camera = new THREE.PerspectiveCamera(46, w / h, 0.12, 220);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if ('outputColorSpace' in this.renderer && THREE.SRGBColorSpace) {
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    } else if ('outputEncoding' in this.renderer && THREE.sRGBEncoding) {
      this.renderer.outputEncoding = THREE.sRGBEncoding;
    }
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.98;

    this.scene.environment = EnvMod.buildProceduralPMREM(THREE, this.renderer);

    this.container.appendChild(this.renderer.domElement);
    this.raycaster = new THREE.Raycaster();
    this.pointerNDC = new THREE.Vector2();
  };

  TsurikawaKensuiGame.prototype._buildMaterialsAndTextures = function () {
    this.TEX = TexMod.createAllTextures(this.THREE);
    this.MAT = createMaterialRegistry(this.THREE, this.TEX);
  };

  TsurikawaKensuiGame.prototype._buildWorld = function () {
    var THREE = this.THREE;
    var MAT = this.MAT;

    // 1. 夕暮れグラデーション空ドーム
    var skyMesh = new THREE.Mesh(new THREE.SphereGeometry(185, 32, 20), MAT.skyDome);
    this.scene.add(skyMesh);

    // 2. 光源設計：引き締まった暗部を作る HemisphereLight ＋ 窓外の架線柱・樹木影を車内へ走らせる夕陽 DirectionalLight
    var hemiLight = new THREE.HemisphereLight(0x7ea6d8, 0x161110, 0.24);
    this.scene.add(hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffc275, 2.55);
    this.sunLight.position.set(-11.5, 4.8, 2.6);
    this.sunLight.target.position.set(0.0, 0.82, -1.0);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.camera.near = 1.2;
    this.sunLight.shadow.camera.far = 28.0;
    this.sunLight.shadow.camera.left = -7.2;
    this.sunLight.shadow.camera.right = 6.2;
    this.sunLight.shadow.camera.top = 5.6;
    this.sunLight.shadow.camera.bottom = -4.2;
    this.sunLight.shadow.bias = -0.00035;
    this.sunLight.shadow.normalBias = 0.016;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.safeOpportunityLight = new THREE.PointLight(0xf2a83b, 0.12, 1.8, 2.0);
    this.safeOpportunityLight.position.set(-0.48, 2.00, 1.15);
    this.scene.add(this.safeOpportunityLight);

    // 3. 電車車両グループ
    this.carriageGroup = new THREE.Group();
    this.scene.add(this.carriageGroup);

    // 4. 車窓外風景と車内建築ディテールの構築
    EnvMod.buildExteriorLandscape(THREE, MAT, this.TEX, this);
    EnvMod.buildCarriageInterior(THREE, MAT, this.TEX, this, createRoundedTriangleRingGeometry);

    this._buildStationFlagGallery();
    this._buildHeroTsurikawa();
    CharMod.buildProtagonist(THREE, MAT, this);
    this._buildPassengersAndConductor();
    this._bindPassengerStrapGrips();
    EnvMod.updateExteriorScroll(this, 0.0);
    this._updateObserversVisuals(0.016, { x: this.protagonistBasePos.x, y: 1.38, z: this.protagonistBasePos.z });
    this._buildFeedbackEffects();
  };

  /**
   * 立位乗客（pax_stage1_window, pax_stage2_stand_mid）の手と頭上の実在する最寄り背景つり革リングを連結し、
   * 握られているつり革に自然な手元引き寄せ角を与え、毎フレームのIKターゲットにする
   */
  TsurikawaKensuiGame.prototype._bindPassengerStrapGrips = function () {
    if (!this.bgStrapAnchors || this.bgStrapAnchors.length === 0) return;
    var THREE = this.THREE;
    this.carriageGroup.updateMatrixWorld(true);
    var carInv = new THREE.Matrix4().copy(this.carriageGroup.matrixWorld).invert();

    for (var i = 0; i < this.passengerRigs.length; i++) {
      var rig = this.passengerRigs[i];
      if (!rig.strapGripArm) continue;
      var arm = rig.armRigs[rig.strapGripArm];
      if (!arm) continue;

      var shLocal = new THREE.Vector3();
      arm.shoulder.getWorldPosition(shLocal);
      shLocal.applyMatrix4(carInv);

      var wantSide = rig.posSide || (rig.root.position.x >= 0 ? 1 : -1);
      var bestIdx = -1;
      var bestDist = 1e9;
      for (var b = 0; b < this.bgStrapAnchors.length; b++) {
        var anc = this.bgStrapAnchors[b];
        if (anc.grippedBy || anc.side !== wantSide) continue;
        var d = Math.hypot(anc.x - shLocal.x, anc.z - shLocal.z);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = b;
        }
      }

      if (bestIdx >= 0) {
        var targetAnc = this.bgStrapAnchors[bestIdx];
        targetAnc.grippedBy = rig.id;
        // つり革ベルトが乗客の手元方向へ僅かに引かれる角度を設定
        targetAnc.gripPullX = clamp((shLocal.x - targetAnc.x) * 0.72, -0.34, 0.34);
        targetAnc.gripPullZ = clamp((shLocal.z - targetAnc.z) * 0.68, -0.32, 0.32);
        rig.grippedStrapIndex = bestIdx;
      }
    }
  };

  TsurikawaKensuiGame.prototype._buildStationFlagGallery = function () {
    var THREE = this.THREE;
    var MAT = this.MAT;

    this.flagGalleryGroup = new THREE.Group();
    this.flagGalleryGroup.position.set(-1.46, 2.05, 0.0);
    this.carriageGroup.add(this.flagGalleryGroup);

    var rodGeo = new THREE.CylinderGeometry(0.013, 0.013, 4.4, 14);
    rodGeo.rotateX(Math.PI * 0.5);
    var rodMesh = new THREE.Mesh(rodGeo, MAT.metalBrass);
    rodMesh.position.set(0.04, 0, -0.45);
    rodMesh.castShadow = true;
    this.flagGalleryGroup.add(rodMesh);

    for (var fs = 0; fs < 8; fs++) {
      var sock = new THREE.Mesh(new THREE.TorusGeometry(0.019, 0.0045, 10, 18), MAT.metalBrass);
      sock.position.set(0.05, 0, 1.52 - fs * 0.34);
      this.flagGalleryGroup.add(sock);
    }

    this.miniTrainToken = new THREE.Group();
    var locoBody = new THREE.Mesh(
      EnvMod.createBeveledExtrudeNorm(THREE, 0.054, 0.050, 0.108, 0.014, 0.005),
      MAT.metalBrass
    );
    var locoRoof = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.025, 0.088, 14), MAT.woodWalnut);
    locoRoof.rotation.x = Math.PI * 0.5;
    locoRoof.position.y = 0.031;
    this.miniTrainToken.add(locoBody, locoRoof);
    this.miniTrainToken.position.set(0.06, 0.045, 1.55);
    this.flagGalleryGroup.add(this.miniTrainToken);
  };

  TsurikawaKensuiGame.prototype._spawnStationFlagMesh = function (flagIndex) {
    var THREE = this.THREE;
    var MAT = this.MAT;
    var flagMats = [
      MAT.flagClothSun,
      MAT.flagClothMountain,
      MAT.flagClothOcean,
      MAT.flagClothSakura,
      MAT.flagClothGinkgo,
      MAT.flagClothStar
    ];
    var clothMat = flagMats[flagIndex % flagMats.length];

    var holder = new THREE.Group();
    var zSlot = 1.52 - (flagIndex % 12) * 0.34;
    var yTier = flagIndex >= 12 ? -0.14 : 0.0;
    holder.position.set(0.06, yTier, zSlot);

    var bracket = new THREE.Mesh(new THREE.SphereGeometry(0.022, 14, 12), MAT.metalBrass);
    var mast = new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.0075, 0.24, 12), MAT.woodWalnut);
    mast.rotation.z = -Math.PI * 0.42;
    mast.position.set(0.11, -0.02, 0);
    var finial = new THREE.Mesh(new THREE.SphereGeometry(0.014, 12, 10), MAT.metalBrass);
    finial.position.set(0.22, -0.05, 0);
    holder.add(bracket, mast, finial);

    var pennantShape = new THREE.Shape();
    pennantShape.moveTo(-0.09, 0.0);
    pennantShape.lineTo(0.09, -0.03);
    pennantShape.lineTo(0.08, -0.23);
    pennantShape.lineTo(0.0, -0.30);
    pennantShape.lineTo(-0.08, -0.23);
    pennantShape.closePath();

    var pennantGeo = new THREE.ExtrudeGeometry(pennantShape, {
      depth: 0.008,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.003,
      bevelThickness: 0.003
    });
    var clothGroup = new THREE.Group();
    clothGroup.position.set(0.12, -0.025, 0);
    clothGroup.rotation.y = Math.PI * 0.36;

    var clothMesh = new THREE.Mesh(pennantGeo, clothMat);
    clothMesh.castShadow = true;
    clothGroup.add(clothMesh);

    var emblem = createFlagEmblemGroup(THREE, MAT, flagIndex);
    emblem.position.set(0.0, -0.145, 0.012);
    emblem.scale.set(0.85, 0.85, 0.85);
    clothGroup.add(emblem);

    holder.add(clothGroup);
    holder.scale.set(0.01, 0.01, 0.01);
    this.flagGalleryGroup.add(holder);

    this.stationFlagMeshes.push({
      root: holder,
      cloth: clothGroup,
      appearProgress: 0.0,
      phase: flagIndex * 0.8
    });
  };

  TsurikawaKensuiGame.prototype._buildHeroTsurikawa = function () {
    var THREE = this.THREE;
    var MAT = this.MAT;

    this.heroAnchorPos = new THREE.Vector3(-0.56, 2.24, 1.12);
    this.heroStrapRoot = new THREE.Group();
    this.heroStrapRoot.position.copy(this.heroAnchorPos);
    this.carriageGroup.add(this.heroStrapRoot);

    var clampMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.031, 0.066, 20), MAT.metalBrass);
    clampMesh.rotation.x = Math.PI * 0.5;
    clampMesh.castShadow = true;
    this.heroStrapRoot.add(clampMesh);

    this.strapBeltSegments = [];
    var parentNode = this.heroStrapRoot;
    for (var s = 0; s < 4; s++) {
      var segPivot = new THREE.Group();
      segPivot.position.set(0, s === 0 ? -0.02 : -0.068, 0);
      var segMesh = new THREE.Mesh(
        EnvMod.createBeveledExtrudeNorm(THREE, 0.036, 0.074, 0.014, 0.007, 0.004),
        MAT.leatherStrap
      );
      segMesh.position.y = -0.034;
      segMesh.castShadow = true;
      segMesh.receiveShadow = true;
      segPivot.add(segMesh);
      parentNode.add(segPivot);
      this.strapBeltSegments.push(segPivot);
      parentNode = segPivot;
    }

    this.heroRingGroup = new THREE.Group();
    this.heroRingGroup.position.set(0, -0.072, 0);
    parentNode.add(this.heroRingGroup);

    var buckleMesh = new THREE.Mesh(
      EnvMod.createBeveledExtrudeNorm(THREE, 0.050, 0.042, 0.026, 0.009, 0.004),
      MAT.metalBrass
    );
    buckleMesh.position.y = -0.005;
    buckleMesh.castShadow = true;
    this.heroRingGroup.add(buckleMesh);

    this.heroRingMesh = new THREE.Mesh(
      createRoundedTriangleRingGeometry(THREE, 1.16, 0.0175),
      MAT.heroStrapRing
    );
    this.heroRingMesh.position.y = -0.105;
    this.heroRingMesh.castShadow = true;
    this.heroRingMesh.receiveShadow = true;
    this.heroRingGroup.add(this.heroRingMesh);

    this.safeContourTube = new THREE.Mesh(
      createRoundedTriangleRingGeometry(THREE, 1.21, 0.004),
      MAT.safeContourGlow
    );
    this.safeContourTube.position.y = -0.105;
    this.heroRingGroup.add(this.safeContourTube);

    // タッチ・ドラッグ判定用の透明ヒット球（半径 0.36m 完全維持）
    this.strapHitCollider = new THREE.Mesh(
      new THREE.SphereGeometry(0.36, 12, 10),
      MAT.effectRipple
    );
    this.strapHitCollider.position.y = -0.12;
    this.heroRingGroup.add(this.strapHitCollider);
  };

  TsurikawaKensuiGame.prototype._buildPassengersAndConductor = function () {
    var passengerSpecs = [
      {
        id: 'pax_stage1_window',
        minStage: 1,
        seated: false,
        pos: { x: 0.76, y: 0, z: -0.95 },
        distractedDir: { x: 1.0, y: 0.05, z: -0.15 },
        watchDir: { x: -0.82, y: 0.08, z: 0.56 },
        cyclePeriod: 8.6,
        cycleOffset: 1.2,
        watchDuty: 0.19,
        attentionRadius: 3.8
      },
      {
        id: 'pax_stage1_sleeper',
        minStage: 1,
        seated: true,
        pos: { x: -1.24, y: 0, z: -2.35 },
        distractedDir: { x: 0.25, y: -0.88, z: 0.35 },
        watchDir: { x: 0.32, y: 0.12, z: 0.94 },
        cyclePeriod: 9.8,
        cycleOffset: 4.4,
        watchDuty: 0.17,
        attentionRadius: 4.2
      },
      {
        id: 'pax_stage2_reader_right',
        minStage: 2,
        seated: true,
        pos: { x: 1.24, y: 0, z: 1.75 },
        distractedDir: { x: -0.45, y: -0.82, z: -0.20 },
        watchDir: { x: -0.92, y: 0.12, z: -0.36 },
        cyclePeriod: 6.8,
        cycleOffset: 0.5,
        watchDuty: 0.24,
        attentionRadius: 3.7
      },
      {
        id: 'pax_stage2_stand_near',
        minStage: 2,
        seated: false,
        pos: { x: 0.48, y: 0, z: 0.65 },
        distractedDir: { x: 0.78, y: -0.58, z: -0.25 },
        watchDir: { x: -0.88, y: 0.10, z: 0.44 },
        cyclePeriod: 7.4,
        cycleOffset: 3.1,
        watchDuty: 0.23,
        attentionRadius: 3.5
      },
      {
        id: 'pax_stage2_seat_left_near',
        minStage: 2,
        seated: true,
        pos: { x: -1.24, y: 0, z: 2.55 },
        distractedDir: { x: 0.88, y: -0.42, z: 0.30 },
        watchDir: { x: 0.45, y: 0.14, z: -0.88 },
        cyclePeriod: 8.1,
        cycleOffset: 5.7,
        watchDuty: 0.22,
        attentionRadius: 3.6
      },
      {
        id: 'pax_stage2_stand_mid',
        minStage: 2,
        seated: false,
        pos: { x: -0.46, y: 0, z: -1.45 },
        distractedDir: { x: -0.94, y: 0.06, z: -0.32 },
        watchDir: { x: -0.08, y: 0.08, z: 0.99 },
        cyclePeriod: 7.9,
        cycleOffset: 2.0,
        watchDuty: 0.22,
        attentionRadius: 3.9
      }
    ];

    for (var i = 0; i < passengerSpecs.length; i++) {
      var spec = passengerSpecs[i];
      var eyeHeight = spec.seated ? 1.16 : 1.48;
      var obs = this.attention.addObserver({
        id: spec.id,
        role: 'passenger',
        position: { x: spec.pos.x, y: eyeHeight, z: spec.pos.z },
        distractedDir: spec.distractedDir,
        watchDir: spec.watchDir,
        cyclePeriod: spec.cyclePeriod,
        cycleOffset: spec.cycleOffset,
        watchDuty: spec.watchDuty,
        attentionRadius: spec.attentionRadius,
        fovHalfAngle: Math.PI * 0.24,
        peripheralHalfAngle: Math.PI * 0.45
      });
      obs.minStage = spec.minStage;

      var rig = CharMod.createBespokeObserverRig(this.THREE, this.MAT, this.TEX, spec, false);
      this.carriageGroup.add(rig.root);
      rig.observer = obs;
      this.passengerRigs.push(rig);
    }

    var conductorSpec = {
      id: 'conductor_patrol',
      minStage: 3,
      seated: false,
      pos: { x: 0.04, y: 0, z: -4.4 }
    };
    var condObs = this.attention.addObserver({
      id: 'conductor_patrol',
      role: 'conductor',
      position: { x: 0.04, y: 1.54, z: -4.4 },
      distractedDir: { x: 0, y: -0.04, z: 1 },
      watchDir: { x: -0.35, y: 0.05, z: 0.93 },
      cyclePeriod: 5.4,
      cycleOffset: 0.8,
      watchDuty: 0.34,
      attentionRadius: 5.0,
      fovHalfAngle: Math.PI * 0.28,
      peripheralHalfAngle: Math.PI * 0.48,
      patrolZMin: -4.6,
      patrolZMax: 2.75,
      patrolSpeed: 0.90,
      patrolDir: 1,
      sensitivity: 1.18
    });
    condObs.minStage = 3;

    this.conductorRig = CharMod.createBespokeObserverRig(this.THREE, this.MAT, this.TEX, conductorSpec, true);
    this.conductorRig.observer = condObs;
    this.carriageGroup.add(this.conductorRig.root);
  };

  TsurikawaKensuiGame.prototype._buildFeedbackEffects = function () {
    var THREE = this.THREE;
    var MAT = this.MAT;

    this.comboHaloGroup = new THREE.Group();
    this.comboHaloGroup.position.set(-0.56, 2.21, 1.12);
    this.carriageGroup.add(this.comboHaloGroup);

    for (var i = 0; i < 5; i++) {
      var ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.048 + i * 0.015, 0.0038, 10, 28),
        MAT.comboGoldRing
      );
      ring.visible = false;
      this.comboHaloGroup.add(ring);
      this.comboHaloMeshes.push(ring);
    }

    this.footRiskArcGroup = new THREE.Group();
    this.footRiskArcGroup.position.set(this.protagonistBasePos.x, 0.012, this.protagonistBasePos.z);
    this.carriageGroup.add(this.footRiskArcGroup);

    this.handRiskArcGroup = new THREE.Group();
    this.handRiskArcGroup.position.set(0, -0.005, 0);
    this.heroRingGroup.add(this.handRiskArcGroup);

    var sectorSpan = (Math.PI * 2.0) / 8.0;
    for (var dirIdx = 0; dirIdx < 8; dirIdx++) {
      var centerAz = dirIdx * sectorSpan;
      var secMat = new THREE.MeshBasicMaterial({
        color: 0xf0962c,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
        fog: false
      });

      var footArcGeo = createHorizontalSectorArcGeometry(THREE, 0.342, 0.362, centerAz, sectorSpan * 0.42, 10);
      var footArcMesh = new THREE.Mesh(footArcGeo, secMat);
      footArcMesh.visible = false;
      this.footRiskArcGroup.add(footArcMesh);

      var handArcGeo = createHorizontalSectorArcGeometry(THREE, 0.103, 0.108, centerAz, sectorSpan * 0.40, 8);
      var handArcMesh = new THREE.Mesh(handArcGeo, secMat);
      handArcMesh.visible = false;
      this.handRiskArcGroup.add(handArcMesh);

      this.directionalRiskSectors.push({
        index: dirIdx,
        centerAz: centerAz,
        material: secMat,
        footMesh: footArcMesh,
        handMesh: handArcMesh,
        smoothLevel: 0.0
      });
    }

    this.whiffDustRing = new THREE.Mesh(new THREE.RingGeometry(0.14, 0.27, 28), MAT.comboGoldRing);
    this.whiffDustRing.rotation.x = -Math.PI * 0.5;
    this.whiffDustRing.position.set(-0.56, 0.018, 1.14);
    this.whiffDustRing.visible = false;
    this.carriageGroup.add(this.whiffDustRing);
    this.whiffDustTimer = 0.0;

    this.fallImpactRing = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.018, 14, 36), MAT.gazeConeWarn);
    this.fallImpactRing.rotation.x = Math.PI * 0.5;
    this.fallImpactRing.position.set(-0.56, 0.028, 1.14);
    this.fallImpactRing.visible = false;
    this.carriageGroup.add(this.fallImpactRing);
    this.fallImpactTimer = 0.0;

    this.boingCoilRing = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.008, 12, 32), MAT.propagationPulseTube);
    this.boingCoilRing.position.set(-0.56, 2.04, 1.12);
    this.boingCoilRing.visible = false;
    this.carriageGroup.add(this.boingCoilRing);

    var archPts = [];
    for (var ai = 0; ai <= 16; ai++) {
      var u = ai / 16;
      archPts.push(new THREE.Vector3(0, Math.sin(u * Math.PI) * 0.22, u));
    }
    var archTubeGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(archPts), 20, 0.007, 8, false);
    for (var p = 0; p < 6; p++) {
      var arcMat = MAT.propagationPulseTube.clone();
      var arcTube = new THREE.Mesh(archTubeGeo, arcMat);
      arcTube.visible = false;
      this.carriageGroup.add(arcTube);
      this.propagationArcs.push(arcTube);
    }
  };

  TsurikawaKensuiGame.prototype._syncStageActivation = function () {
    this.attention.setStageActivation(this.state.carStage);
    for (var i = 0; i < this.passengerRigs.length; i++) {
      var pr = this.passengerRigs[i];
      pr.root.visible = pr.observer.active;
      if (pr.grippedStrapIndex >= 0 && this.bgStrapAnchors && this.bgStrapAnchors[pr.grippedStrapIndex]) {
        this.bgStrapAnchors[pr.grippedStrapIndex].grippedBy = pr.observer.active ? pr.id : null;
      }
    }
    if (this.conductorRig) {
      this.conductorRig.root.visible = this.conductorRig.observer.active;
    }
  };

  // ============================================================================
  // 操作イベント・レイキャスト・状態機械（仕様完全維持）
  // ============================================================================
  TsurikawaKensuiGame.prototype._bindEvents = function () {
    var self = this;
    var dom = this.renderer.domElement;

    dom.addEventListener('pointerdown', function (ev) {
      self.audio.unlock();
      self._onPointerDown(ev);
    });
    window.addEventListener('pointermove', function (ev) {
      self._onPointerMove(ev);
    });
    window.addEventListener('pointerup', function (ev) {
      self._onPointerUp(ev);
    });
    window.addEventListener('pointercancel', function (ev) {
      self._onPointerUp(ev);
    });
    window.addEventListener('resize', function () {
      self._onResize();
    });

    var muteBtn = document.getElementById('mute-toggle');
    if (muteBtn) {
      muteBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        self.audio.unlock();
        var isMuted = self.audio.toggleMute();
        var waves = document.getElementById('speaker-waves');
        if (waves) waves.style.opacity = isMuted ? '0.0' : '1.0';
        muteBtn.style.opacity = isMuted ? '0.48' : '0.88';
      });
    }
  };

  TsurikawaKensuiGame.prototype._raycastTarget = function (clientX, clientY) {
    var rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNDC.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    this.pointerNDC.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNDC, this.camera);

    var strapHits = this.raycaster.intersectObject(this.strapHitCollider, false);
    if (strapHits.length > 0) return 'strap';

    var bodyHits = this.raycaster.intersectObject(this.protagonistCollider, false);
    if (bodyHits.length > 0) return 'protagonist';

    return 'orbit';
  };

  TsurikawaKensuiGame.prototype._onPointerDown = function (ev) {
    if (this.input.active) return;
    var hit = this._raycastTarget(ev.clientX, ev.clientY);

    this.input.active = true;
    this.input.pointerId = ev.pointerId;
    this.input.startX = ev.clientX;
    this.input.startY = ev.clientY;
    this.input.currX = ev.clientX;
    this.input.currY = ev.clientY;
    this.input.startTime = performance.now();
    this.input.holdSec = 0;
    this.input.dragPullRatio = 0;
    this.input.dragLateralRatio = 0;

    if (this.state.requiresStandUpInput && (hit === 'protagonist' || hit === 'strap')) {
      this.input.mode = 'standup';
      return;
    }

    if (this.state.canSteadyBouncingStrap && hit === 'strap') {
      this.input.mode = 'steady';
      this.state.strapBounceVelY *= 0.25;
      this.state.strapBounceY *= 0.35;
      this.state.boingCooldown = Math.min(this.state.boingCooldown, 0.22);
      this.audio.playGripStrain(0.2);
      return;
    }

    if (this.state.canGrabStrap && (hit === 'strap' || hit === 'protagonist')) {
      this.input.mode = 'strap';
      this.state.actionStateId = 'STATE_PULLING';
      this.state.postureState = 'HANGING_PULL';
      this.state.strapPhysicsMode = 'TAUT_GRIP';
      this.state.autoHoldCyclePhase = 0.0;
      this.state.repsInCurrentHold = 0;
      this.state.repArmed = true;
      this.state.peakDetectionDuringAttempt = this.attention.maxNoticeLevel;
      this.audio.playGripStrain(0.1);
    } else {
      this.input.mode = 'orbit';
      this.input.orbitStartAz = this.state.targetAzimuth;
      this.input.orbitStartPitch = this.state.targetPitch;
    }
  };

  TsurikawaKensuiGame.prototype._onPointerMove = function (ev) {
    if (!this.input.active || ev.pointerId !== this.input.pointerId) return;
    this.input.currX = ev.clientX;
    this.input.currY = ev.clientY;

    var dx = ev.clientX - this.input.startX;
    var dy = ev.clientY - this.input.startY;
    var h = Math.max(300, this.container.clientHeight || window.innerHeight);
    var w = Math.max(300, this.container.clientWidth || window.innerWidth);

    if (this.input.mode === 'orbit') {
      this.state.targetAzimuth = clamp(this.input.orbitStartAz - (dx / w) * 2.1, -0.92, 0.98);
      this.state.targetPitch = clamp(this.input.orbitStartPitch + (dy / h) * 1.05, -0.18, 0.38);
      return;
    }

    if (this.input.mode === 'strap') {
      var pullRef = Math.max(95, h * 0.19);
      var latRef = Math.max(95, w * 0.16);
      this.input.dragPullRatio = clamp(dy / pullRef, 0, 1.35);
      this.input.dragLateralRatio = clamp(dx / latRef, -1.35, 1.35);
    }
  };

  TsurikawaKensuiGame.prototype._onPointerUp = function (ev) {
    if (!this.input.active) return;
    if (ev && ev.pointerId !== undefined && this.input.pointerId !== null && ev.pointerId !== this.input.pointerId) {
      return;
    }

    var mode = this.input.mode;
    var dy = this.input.currY - this.input.startY;

    if (mode === 'standup') {
      if (dy <= 24) {
        this._recoverFromFloorFall();
      }
    } else if (mode === 'strap' && this.state.actionStateId === 'STATE_PULLING') {
      this.evaluateAttemptOutcome({
        dragPullRatio: this.input.dragPullRatio,
        dragLateralRatio: this.input.dragLateralRatio,
        holdSec: this.input.holdSec,
        bodyLiftAtRelease: this.state.bodyLift,
        repsInHold: this.state.repsInCurrentHold,
        peakDetection: Math.max(this.state.peakDetectionDuringAttempt, this.attention.maxNoticeLevel)
      });
    }

    this.input.active = false;
    this.input.pointerId = null;
    this.input.mode = 'none';
  };

  /**
   * 入力変数を直接評価し、4種の排他的到達状態へ分岐させる中核評価関数（仕様完全維持）
   */
  TsurikawaKensuiGame.prototype.evaluateAttemptOutcome = function (params) {
    var dragPull = params.dragPullRatio || 0;
    var dragLat = params.dragLateralRatio || 0;
    var holdSec = params.holdSec || 0;
    var lift = params.bodyLiftAtRelease || 0;
    var repsDone = params.repsInHold || 0;
    var peakDet = params.peakDetection || 0;

    var pullImpulse = Math.max(dragPull, holdSec * 1.15);

    if (Math.abs(dragLat) >= 0.75 && pullImpulse >= 0.35) {
      this._enterOverloadSwingFall(dragLat);
      return 'STATE_OVERLOAD_SWING_FALL';
    }

    if (peakDet >= 1.0 && (lift >= 0.15 || pullImpulse >= 0.35)) {
      this._enterSpottedBoing();
      return 'STATE_SPOTTED_BOING';
    }

    if ((pullImpulse >= 0.45 && Math.abs(dragLat) < 0.75 && (lift >= 0.72 || repsDone >= 1)) && peakDet < 1.0) {
      if (repsDone === 0) {
        this._completeOneCleanRep();
      }
      this.state.actionStateId = 'STATE_REP_SUCCESS';
      this.state.lastOutcomeStateId = 'STATE_REP_SUCCESS';
      this.state.postureState = 'STANDING_CALM';
      this.state.strapPhysicsMode = 'CALM_HANG';
      this.state.canGrabStrap = true;
      this.state.canSteadyBouncingStrap = false;
      this.state.requiresStandUpInput = false;
      this.state.lateralOffset = 0;
      return 'STATE_REP_SUCCESS';
    }

    this._enterWhiffSlip();
    return 'STATE_WHIFF_SLIP';
  };

  TsurikawaKensuiGame.prototype._completeOneCleanRep = function () {
    this.state.completedReps += 1;
    this.state.repsInCurrentHold += 1;
    this.state.repStreak += 1;
    this.state.armBulkLevel = Math.min(12.0, this.state.armBulkLevel + 1.0);
    this.state.repPulseTimer = 0.28;

    this._refreshComboHalos();
    this.audio.playRepPump(this.state.repStreak);

    var progressGain = 0.34 + Math.min(this.state.repStreak, 5) * 0.08;
    this._advanceStationJourney(progressGain);
  };

  TsurikawaKensuiGame.prototype._advanceStationJourney = function (deltaProgress) {
    this.state.stationProgress += deltaProgress;
    while (this.state.stationProgress >= 1.0) {
      this.state.stationProgress -= 1.0;
      var newFlagIdx = this.state.flagsCount;
      this.state.flagsCount += 1;
      this._spawnStationFlagMesh(newFlagIdx);
      this.audio.playStationFlagChime();

      this.state.stationStopTimer = 2.6;
      this.stationPlatformGroup.position.z = 8.5;

      var prevStage = this.state.carStage;
      if (this.state.flagsCount >= 4) {
        this.state.carStage = 3;
      } else if (this.state.flagsCount >= 2) {
        this.state.carStage = 2;
      }
      if (this.state.carStage !== prevStage) {
        this._syncStageActivation();
      }
    }
  };

  TsurikawaKensuiGame.prototype._refreshComboHalos = function () {
    var activeRings = Math.min(this.state.repStreak, this.comboHaloMeshes.length);
    for (var i = 0; i < this.comboHaloMeshes.length; i++) {
      this.comboHaloMeshes[i].visible = i < activeRings;
    }
  };

  TsurikawaKensuiGame.prototype._enterWhiffSlip = function () {
    this.state.actionStateId = 'STATE_WHIFF_SLIP';
    this.state.lastOutcomeStateId = 'STATE_WHIFF_SLIP';
    this.state.postureState = 'STUMBLE_IDLE';
    this.state.strapPhysicsMode = 'PENDULUM_SWAY';
    this.state.repStreak = 0;
    this._refreshComboHalos();

    this.state.canGrabStrap = true;
    this.state.canSteadyBouncingStrap = false;
    this.state.requiresStandUpInput = false;
    this.state.stumbleTimer = 0.45;
    this.state.strapSwingVelX = 1.6;
    this.whiffDustRing.visible = true;
    this.whiffDustTimer = 0.45;
    this.audio.playWhiff();
  };

  TsurikawaKensuiGame.prototype._enterSpottedBoing = function () {
    this.state.actionStateId = 'STATE_SPOTTED_BOING';
    this.state.lastOutcomeStateId = 'STATE_SPOTTED_BOING';
    this.state.postureState = 'FLUSTERED_CROUCH';
    this.state.strapPhysicsMode = 'ELASTIC_BOING';
    this.state.repStreak = 0;
    this._refreshComboHalos();

    this.state.canGrabStrap = false;
    this.state.canSteadyBouncingStrap = true;
    this.state.requiresStandUpInput = false;

    this.state.bodyLift = 0.0;
    this.state.strapBounceY = 0.24;
    this.state.strapBounceVelY = 3.4;
    this.state.strapSwingVelX = 2.8;
    this.state.boingCooldown = 1.65;
    this.boingCoilRing.visible = true;

    this.attention.triggerSpottedCascade();
    this.audio.playBiyonSpring();

    if (this.input.active && this.input.mode === 'strap') {
      this.input.active = false;
      this.input.mode = 'none';
    }
  };

  TsurikawaKensuiGame.prototype._enterOverloadSwingFall = function (dragLat) {
    this.state.actionStateId = 'STATE_OVERLOAD_SWING_FALL';
    this.state.lastOutcomeStateId = 'STATE_OVERLOAD_SWING_FALL';
    this.state.postureState = 'FLOOR_SIT_FALL';
    this.state.strapPhysicsMode = 'LATERAL_WHIP';
    this.state.repStreak = 0;
    this._refreshComboHalos();

    this.state.canGrabStrap = false;
    this.state.canSteadyBouncingStrap = false;
    this.state.requiresStandUpInput = true;

    this.state.bodyLift = 0.0;
    this.state.shockImpulseTimer = 0.42;
    this.state.strapSwingVelX = (dragLat >= 0 ? 1 : -1) * 4.2;
    this.fallImpactRing.visible = true;
    this.fallImpactTimer = 0.65;
    this.audio.playButtDrop();

    if (this.input.active && this.input.mode === 'strap') {
      this.input.active = false;
      this.input.mode = 'none';
    }
  };

  TsurikawaKensuiGame.prototype._recoverFromFloorFall = function () {
    this.state.actionStateId = 'STATE_IDLE_READY';
    this.state.postureState = 'STANDING_CALM';
    this.state.strapPhysicsMode = 'CALM_HANG';
    this.state.requiresStandUpInput = false;
    this.state.canGrabStrap = true;
    this.state.canSteadyBouncingStrap = false;
    this.state.lateralOffset = 0;
    this.fallImpactRing.visible = false;
    this.audio.playGripStrain(0.35);
  };

  // ============================================================================
  // 毎フレーム更新
  // ============================================================================
  TsurikawaKensuiGame.prototype.update = function (dt) {
    var safeDt = clamp(dt, 0.001, 0.065);
    this.elapsed += safeDt;
    var st = this.state;

    st.prevBodyLift = st.bodyLift;

    if (this.input.active && this.input.mode === 'strap' && st.actionStateId === 'STATE_PULLING') {
      this.input.holdSec += safeDt;
      st.lateralOffset = lerp(st.lateralOffset, this.input.dragLateralRatio * 0.65, clamp(12 * safeDt, 0, 1));

      var liveImpulse = Math.max(this.input.dragPullRatio, this.input.holdSec * 1.15);
      if (Math.abs(this.input.dragLateralRatio) >= 0.75 && liveImpulse >= 0.35) {
        this._enterOverloadSwingFall(this.input.dragLateralRatio);
      } else {
        st.autoHoldCyclePhase += safeDt * 1.42;
        var holdWave = st.autoHoldCyclePhase < 0.72
          ? (st.autoHoldCyclePhase / 0.72)
          : (0.26 + 0.74 * (0.5 - 0.5 * Math.cos((st.autoHoldCyclePhase - 0.72) * Math.PI * 2.0)));
        var directDragLift = clamp(this.input.dragPullRatio * 1.12, 0, 1.0);
        var targetLift = Math.max(clamp(holdWave, 0, 1), directDragLift);

        st.bodyLift = lerp(st.bodyLift, targetLift, clamp(11.5 * safeDt, 0, 1));

        if (st.bodyLift >= 0.78 && st.repArmed) {
          st.repArmed = false;
          this._completeOneCleanRep();
        } else if (st.bodyLift <= 0.42) {
          st.repArmed = true;
        }
      }
    } else {
      st.bodyLift = lerp(st.bodyLift, 0.0, clamp(12.0 * safeDt, 0, 1));
      st.lateralOffset = lerp(st.lateralOffset, 0.0, clamp(8.0 * safeDt, 0, 1));
    }

    st.verticalSpeed = (st.bodyLift - st.prevBodyLift) / safeDt;
    if (st.repPulseTimer > 0) st.repPulseTimer = Math.max(0, st.repPulseTimer - safeDt);
    if (st.shockImpulseTimer > 0) st.shockImpulseTimer = Math.max(0, st.shockImpulseTimer - safeDt);
    if (st.stumbleTimer > 0) st.stumbleTimer = Math.max(0, st.stumbleTimer - safeDt);

    var targetWorld = {
      x: this.protagonistBasePos.x + st.lateralOffset * 0.25,
      y: 1.38 + st.bodyLift * 0.42,
      z: this.protagonistBasePos.z
    };
    var attReport = this.attention.step(safeDt, this.elapsed, targetWorld, {
      bodyLift: st.bodyLift,
      verticalSpeed: st.verticalSpeed,
      lateralOffset: st.lateralOffset,
      repPulse: st.repPulseTimer > 0 ? 1.0 : 0.0,
      shockImpulse: st.shockImpulseTimer > 0 ? 1.35 : 0.0
    });

    if (st.actionStateId === 'STATE_PULLING') {
      st.peakDetectionDuringAttempt = Math.max(st.peakDetectionDuringAttempt, attReport.maxNoticeLevel);
      if (attReport.maxNoticeLevel >= 1.0 && st.bodyLift >= 0.15) {
        this._enterSpottedBoing();
      }
    }

    if (st.boingCooldown > 0) {
      st.boingCooldown = Math.max(0, st.boingCooldown - safeDt);
      if (st.boingCooldown <= 0) {
        st.canGrabStrap = true;
        st.canSteadyBouncingStrap = false;
        st.postureState = 'STANDING_CALM';
        st.strapPhysicsMode = 'CALM_HANG';
        st.actionStateId = 'STATE_IDLE_READY';
        this.boingCoilRing.visible = false;
      }
    }

    var springK = 68.0;
    var dampY = 4.4;
    st.strapBounceVelY += (-springK * st.strapBounceY - dampY * st.strapBounceVelY) * safeDt;
    st.strapBounceY += st.strapBounceVelY * safeDt;

    st.strapSwingVelX += (-38.0 * st.strapSwingX - 3.6 * st.strapSwingVelX) * safeDt;
    st.strapSwingX += st.strapSwingVelX * safeDt;

    if (st.stationStopTimer > 0) {
      st.stationStopTimer = Math.max(0, st.stationStopTimer - safeDt);
      st.trainSpeed = lerp(st.trainSpeed, 0.15, clamp(4.0 * safeDt, 0, 1));
      var openTarget = (st.stationStopTimer > 0.55 && st.stationStopTimer < 2.15) ? 1.0 : 0.0;
      st.doorOpenAmount = lerp(st.doorOpenAmount, openTarget, clamp(6.5 * safeDt, 0, 1));
    } else {
      st.trainSpeed = lerp(st.trainSpeed, 1.0, clamp(2.5 * safeDt, 0, 1));
      st.doorOpenAmount = lerp(st.doorOpenAmount, 0.0, clamp(6.5 * safeDt, 0, 1));
      this._advanceStationJourney(safeDt * 0.018 * st.trainSpeed);
    }

    for (var di = 0; di < this.slidingDoors.length; di++) {
      var dObj = this.slidingDoors[di];
      dObj.mesh.position.z = dObj.baseZ + dObj.dir * st.doorOpenAmount * 0.48;
    }

    this.audio.updateTrainClatter(safeDt, st.trainSpeed);
    EnvMod.updateExteriorScroll(this, safeDt);

    var rollSway = Math.sin(this.elapsed * 2.3) * 0.008 * st.trainSpeed + Math.sin(this.elapsed * 5.7) * 0.003 * st.trainSpeed;
    var bobSway = Math.abs(Math.sin(this.elapsed * 6.4)) * 0.007 * st.trainSpeed;
    this.carriageGroup.rotation.z = rollSway;
    this.carriageGroup.position.y = bobSway;

    this._updateHeroStrapAndGlow(safeDt, attReport);
    this._updateProtagonistRig(safeDt);
    this._updateObserversVisuals(safeDt, targetWorld);
    this._updateFlagsAndEffects(safeDt);
    this._updatePerspectiveCamera(safeDt);
  };

  TsurikawaKensuiGame.prototype._updateHeroStrapAndGlow = function (dt, attReport) {
    var st = this.state;
    var trainSway = Math.sin(this.elapsed * 2.4) * 0.045 * st.trainSpeed;

    var pullStretch = st.actionStateId === 'STATE_PULLING' ? (-0.012 * (0.4 + st.bodyLift)) : 0.0;
    var bounceCompress = clamp(st.strapBounceY, -0.18, 0.34);

    for (var i = 0; i < this.strapBeltSegments.length; i++) {
      var seg = this.strapBeltSegments[i];
      var baseStep = i === 0 ? -0.02 : -0.068;
      seg.position.y = baseStep + pullStretch * 0.25 + bounceCompress * 0.18;
      var whipCurl = st.strapSwingX * (0.22 + i * 0.12) + st.lateralOffset * 0.18 + (st.actionStateId === 'STATE_PULLING' ? 0 : trainSway);
      var boingWave = Math.sin(this.elapsed * 24.0 + i * 1.1) * Math.abs(st.strapBounceY) * 1.65;
      seg.rotation.z = clamp(whipCurl + boingWave, -1.05, 1.05);
      seg.rotation.x = Math.cos(this.elapsed * 19.0 + i) * Math.abs(st.strapBounceY) * 0.75;
    }

    var safe = attReport.safeOpportunityLevel;
    var pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 4.2);
    var showSafeGlow = (st.canGrabStrap && st.actionStateId !== 'STATE_PULLING' && safe > 0.38);

    this.safeContourTube.visible = showSafeGlow;
    if (showSafeGlow) {
      var glowStrength = clamp((safe - 0.38) / 0.52, 0, 1);
      this.MAT.safeContourGlow.opacity = 0.08 + 0.16 * glowStrength * (0.78 + 0.22 * pulse);
      this.MAT.safeContourGlow.color.setHex(attReport.preTurnWarningLevel > 0.25 ? 0xe88a2e : 0xf2b43b);
      this.MAT.heroStrapRing.emissiveIntensity = 0.05 + 0.23 * glowStrength * (0.82 + 0.18 * pulse);
      this.safeOpportunityLight.intensity = 0.08 + 0.30 * glowStrength;
    } else {
      this.MAT.heroStrapRing.emissiveIntensity = 0.02;
      this.safeOpportunityLight.intensity = 0.04;
    }
  };

  TsurikawaKensuiGame.prototype._updateProtagonistRig = function (dt) {
    var THREE = this.THREE;
    var st = this.state;

    var permBulk = 1.0 + 0.135 * Math.min(st.armBulkLevel, 10) + (st.repPulseTimer > 0 ? 0.18 : 0.0);
    var activeFlex = 1.0 + 0.20 * st.bodyLift;
    var bicepRadial = permBulk * activeFlex;
    var foreRadial = (1.0 + 0.095 * Math.min(st.armBulkLevel, 10)) * (1.0 + 0.10 * st.bodyLift);
    var shoulderRadial = 1.0 + 0.085 * Math.min(st.armBulkLevel, 10);

    for (var a = 0; a < this.arms.length; a++) {
      var arm = this.arms[a];
      arm.biceps.scale.set(bicepRadial, 1.0, bicepRadial);
      arm.forearm.scale.set(foreRadial, 1.0, foreRadial);
      arm.deltoid.scale.set(shoulderRadial, 1.0, shoulderRadial);
      arm.cuff.scale.set(shoulderRadial * 1.02, 1.0, shoulderRadial * 1.02);
    }

    var liftHeight = st.bodyLift * 0.48;
    var rootX = this.protagonistBasePos.x + st.lateralOffset * 0.22;
    var rootY = liftHeight;

    if (st.postureState === 'FLOOR_SIT_FALL') {
      this.protagonistRoot.position.set(rootX, 0.0, this.protagonistBasePos.z);
      this.pelvisGroup.position.set(0, 0.22, 0.04);
      this.torsoGroup.rotation.set(-0.22, 0, Math.sin(this.elapsed * 5.0) * 0.05);
      for (var lf = 0; lf < this.legs.length; lf++) {
        this.legs[lf].hip.rotation.set(-1.38, this.legs[lf].side * 0.26, 0);
        this.legs[lf].knee.rotation.set(0.28, 0, 0);
      }
    } else if (st.postureState === 'FLUSTERED_CROUCH') {
      this.protagonistRoot.position.set(rootX, 0.0, this.protagonistBasePos.z);
      this.pelvisGroup.position.set(0, 0.70, 0);
      this.torsoGroup.rotation.set(0.18, Math.sin(this.elapsed * 14) * 0.08, 0);
      for (var lc = 0; lc < this.legs.length; lc++) {
        this.legs[lc].hip.rotation.set(-0.42, 0, 0);
        this.legs[lc].knee.rotation.set(0.76, 0, 0);
      }
    } else {
      var stumbleBob = st.stumbleTimer > 0 ? Math.sin(st.stumbleTimer * 26) * 0.035 : 0;
      this.protagonistRoot.position.set(rootX, rootY + stumbleBob, this.protagonistBasePos.z);
      this.pelvisGroup.position.set(0, 0.84, 0);
      this.torsoGroup.rotation.set(-0.14 * st.bodyLift, 0, -st.lateralOffset * 0.18);

      var hipBend = -0.52 * st.bodyLift;
      var kneeBend = 1.08 * st.bodyLift;
      for (var lp = 0; lp < this.legs.length; lp++) {
        this.legs[lp].hip.rotation.set(hipBend, 0, this.legs[lp].side * 0.04);
        this.legs[lp].knee.rotation.set(kneeBend, 0, 0.0);
      }
    }

    // 足元の2層接地AO更新：懸垂で浮くほど左右個別の靴底AOパッドが薄れ縮小し、着地で濃く締まる
    var shadowScale = clamp(1.0 - st.bodyLift * 0.45, 0.44, 1.15);
    if (st.postureState === 'FLOOR_SIT_FALL') shadowScale = 1.28;
    this.protagonistShadowDisc.position.x = rootX;
    this.protagonistShadowDisc.scale.set(shadowScale, shadowScale, 1);
    this.protagonistShadowDisc.material.opacity = 0.36 * clamp(1.0 - st.bodyLift * 0.55, 0.25, 1.1);
    this.footRiskArcGroup.position.x = rootX;

    this.carriageGroup.updateMatrixWorld(true);
    if (this.protagonistShoeAOs && this.protagonistShoeAOs.length === 2) {
      var carInv = new THREE.Matrix4().copy(this.carriageGroup.matrixWorld).invert();
      var shPos = new THREE.Vector3();
      var shQuat = new THREE.Quaternion();
      for (var si = 0; si < 2; si++) {
        var shoeObj = this.legs[si].shoe;
        var pad = this.protagonistShoeAOs[si];
        if (!shoeObj || !pad) continue;
        shoeObj.getWorldPosition(shPos);
        shoeObj.getWorldQuaternion(shQuat);
        shPos.applyMatrix4(carInv);

        var shoeLift = Math.max(0, shPos.y - 0.015);
        var atten = clamp(1.0 - shoeLift * 2.2, 0.08, 1.0);
        var fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(shQuat);
        var yawShoe = Math.atan2(fwd.x, fwd.z);

        pad.position.set(shPos.x, 0.0048, shPos.z);
        pad.rotation.order = 'YXZ';
        pad.rotation.set(-Math.PI * 0.5, yawShoe, 0);
        var padScale = 0.58 + 0.42 * atten;
        pad.scale.set(padScale, padScale, 1);
        pad.material.opacity = 0.86 * atten;
      }
    }

    var showBlush = (st.postureState === 'FLUSTERED_CROUCH' || st.postureState === 'FLOOR_SIT_FALL');
    for (var ck = 0; ck < this.protagonistFace.cheeks.length; ck++) {
      this.protagonistFace.cheeks[ck].visible = showBlush;
    }
    if (this.protagonistFace.brows) {
      for (var pb = 0; pb < this.protagonistFace.brows.length; pb++) {
        var bObj = this.protagonistFace.brows[pb];
        if (showBlush) {
          bObj.pivot.rotation.z = bObj.side * 0.28;
          bObj.pivot.position.y = bObj.baseY + 0.004;
        } else if (st.bodyLift > 0.30) {
          bObj.pivot.rotation.z = -bObj.side * 0.24 * st.bodyLift;
          bObj.pivot.position.y = bObj.baseY - 0.004 * st.bodyLift;
        } else {
          bObj.pivot.rotation.z = 0;
          bObj.pivot.position.y = bObj.baseY;
        }
      }
    }
    if (showBlush) {
      this.protagonistFace.mouth.scale.set(0.75, 1.35, 1.0);
    } else if (st.bodyLift > 0.35) {
      this.protagonistFace.mouth.scale.set(1.25, 0.85, 1.0);
    } else {
      this.protagonistFace.mouth.scale.set(1.0, 0.72, 1.0);
    }

    // 両腕の3D 2ボーンIK更新
    var ringWorld = new THREE.Vector3();
    this.heroRingMesh.getWorldPosition(ringWorld);

    for (var idx = 0; idx < this.arms.length; idx++) {
      var armObj = this.arms[idx];
      var sSide = armObj.side;
      var shoulderWorld = new THREE.Vector3();
      armObj.shoulder.getWorldPosition(shoulderWorld);

      var handTarget = new THREE.Vector3();
      if (st.postureState === 'FLOOR_SIT_FALL') {
        handTarget.set(shoulderWorld.x + sSide * 0.14, shoulderWorld.y - 0.38, shoulderWorld.z + 0.16);
      } else if (st.postureState === 'FLUSTERED_CROUCH') {
        handTarget.set(shoulderWorld.x + sSide * 0.05, shoulderWorld.y - 0.24, shoulderWorld.z + 0.20);
      } else if (st.actionStateId === 'STATE_PULLING') {
        handTarget.set(ringWorld.x + sSide * 0.056, ringWorld.y - 0.045, ringWorld.z);
      } else {
        if (sSide === -1) {
          handTarget.set(ringWorld.x - 0.032, ringWorld.y - 0.048, ringWorld.z);
        } else {
          handTarget.set(shoulderWorld.x + 0.07, shoulderWorld.y - 0.48, shoulderWorld.z + 0.06);
        }
      }

      var poleVec = new THREE.Vector3(sSide * 0.85, -0.15, 0.52);
      solveTwoBoneArmIK(
        THREE,
        armObj.shoulder,
        armObj.elbow,
        shoulderWorld,
        handTarget,
        this.upperArmLen,
        this.foreArmLen,
        poleVec
      );
    }
  };

  /**
   * 乗客6名・巡回車掌1名の呼吸＆0.16秒遅延の車体揺れ慣性追従・実在背景つり革リングへの2ボーンIKグリップ・
   * 2段首リグのクォータニオン視線同期・3D視線フラスタム・8方位リスクアークの統合更新
   */
  TsurikawaKensuiGame.prototype._updateObserversVisuals = function (dt, targetWorld) {
    var THREE = this.THREE;
    var allRigs = this.passengerRigs.slice();
    if (this.conductorRig) allRigs.push(this.conductorRig);

    var sectorRisks = [0, 0, 0, 0, 0, 0, 0, 0];
    var forwardAxis = new THREE.Vector3(0, 0, 1);
    var gazeVec = new THREE.Vector3();

    // 電車の横揺れ rollSway に対して 0.16秒遅れて上体が揺り返す慣性スウェイ（±0.014 rad）
    var delayedT = Math.max(0, this.elapsed - 0.16);
    var delayedCarRoll = (Math.sin(delayedT * 2.3) * 0.008 + Math.sin(delayedT * 5.7) * 0.003) * this.state.trainSpeed;
    var inertiaWorldRoll = clamp(-delayedCarRoll * 1.45, -0.014, 0.014);

    var desiredEuler = new THREE.Euler(0, 0, 0, 'YXZ');
    var qDesiredRoot = new THREE.Quaternion();
    var qRootWorld = new THREE.Quaternion();
    var qMountWorld = new THREE.Quaternion();
    var qMountInRoot = new THREE.Quaternion();
    var qLocalHead = new THREE.Quaternion();
    var headPosInRoot = new THREE.Vector3();
    var rootInvMat = new THREE.Matrix4();

    for (var i = 0; i < allRigs.length; i++) {
      var rig = allRigs[i];
      var obs = rig.observer;
      if (!obs || !obs.active) continue;

      // 1. 車掌の巡回歩行＋個別靴底接地AOパッドの歩幅追従
      if (rig.isConductor) {
        rig.root.position.set(obs.position.x, 0, obs.position.z);
        var legs = rig.body.userData.legPivots;
        var isWalking = (obs.patrolPauseTimer <= 0 && obs.shockTimer <= 0);
        var walkDirYaw = obs.patrolDir >= 0 ? 0 : Math.PI;
        rig.body.rotation.y = lerp(rig.body.rotation.y, walkDirYaw, clamp(8.0 * dt, 0, 1));

        if (legs && isWalking) {
          var stride = Math.sin(this.elapsed * 7.2) * 0.42;
          legs[0].rotation.x = stride;
          legs[1].rotation.x = -stride;
          if (rig.armRigs) {
            rig.armRigs.left.shoulder.rotation.x = -stride * 0.62;
            rig.armRigs.right.shoulder.rotation.x = stride * 0.62;
            rig.armRigs.left.elbow.rotation.x = -0.25 - Math.max(0, -stride) * 0.25;
            rig.armRigs.right.elbow.rotation.x = -0.25 - Math.max(0, stride) * 0.25;
          }
        } else if (legs) {
          legs[0].rotation.x = 0;
          legs[1].rotation.x = 0;
          if (rig.armRigs) {
            rig.armRigs.left.shoulder.rotation.x = -0.14;
            rig.armRigs.right.shoulder.rotation.x = -0.32;
            rig.armRigs.right.elbow.rotation.x = -0.58;
          }
        }
      }

      // 2. 個体別の呼吸胸郭運動（周期 3.6〜4.8秒）＋ 車体横揺れ慣性スウェイ ＋ PRE_TURN予備動作
      var breathAngle = ((this.elapsed / (rig.breathPeriod || 4.0)) * Math.PI * 2.0) + (rig.breathPhase || 0.0);
      var breathWave = Math.sin(breathAngle);

      var isPreTurn = (obs.status === 'PRE_TURN' || obs.preTurnAmount > 0.12);
      var alertWeight = clamp(Math.max(obs.preTurnAmount, obs.noticeLevel * 1.25), 0, 1);
      var headTiltZ = 0.0;
      var extraPitch = 0.0;
      var torsoTwist = 0.0;

      if (rig.id === 'pax_stage1_window') {
        extraPitch = isPreTurn ? 0.12 * obs.preTurnAmount : 0.0;
        torsoTwist = -0.16 * alertWeight;
      } else if (rig.id === 'pax_stage1_sleeper') {
        if (!isPreTurn && obs.noticeLevel < 0.18 && obs.scheduledGlanceWeight < 0.15) {
          var dozeNod = Math.pow(0.5 + 0.5 * Math.sin(this.elapsed * 1.75 + 0.6), 2.2);
          extraPitch = 0.26 * dozeNod;
        } else {
          extraPitch = isPreTurn ? (-0.16 * Math.sin(obs.preTurnAmount * Math.PI)) : 0.0;
        }
      } else if (rig.id === 'pax_stage2_reader_right') {
        var readNeckPitch = 0.14 * (1.0 - alertWeight);
        extraPitch = readNeckPitch;
        if (rig.propRefs && rig.propRefs.book) {
          var lowerAmt = clamp(Math.max(obs.preTurnAmount, obs.scheduledGlanceWeight, obs.noticeLevel), 0, 1);
          rig.propRefs.book.position.y = 0.12 - 0.052 * lowerAmt;
          rig.propRefs.book.rotation.x = -0.58 - 0.28 * lowerAmt;
        }
        headTiltZ = -0.07 * alertWeight;
      } else if (rig.id === 'pax_stage2_stand_near') {
        torsoTwist = -0.34 * clamp(Math.max(obs.preTurnAmount, obs.scheduledGlanceWeight, obs.noticeLevel), 0, 1);
        if (rig.propRefs && rig.propRefs.notebook) {
          rig.propRefs.notebook.position.y = 0.145 - 0.035 * alertWeight;
        }
      } else if (rig.id === 'pax_stage2_seat_left_near') {
        headTiltZ = 0.16 * clamp(Math.max(obs.preTurnAmount, obs.noticeLevel), 0, 1);
      } else if (rig.id === 'pax_stage2_stand_mid') {
        torsoTwist = 0.24 * clamp(Math.max(obs.preTurnAmount, obs.scheduledGlanceWeight, obs.noticeLevel), 0, 1);
      }

      if (rig.upperTorso) {
        var bodyY = rig.body.rotation.y;
        // 車両座標系での横揺れ(Z軸回転)をキャラクターの向きに応じた前後ピッチと左右ロールに分解投影
        var swayLocalPitch = Math.sin(bodyY) * inertiaWorldRoll;
        var swayLocalRoll = Math.cos(bodyY) * inertiaWorldRoll;
        var shockLean = (obs.status === 'SPOTTED' || obs.shockTimer > 0) ? -0.09 : 0.0;

        rig.upperTorso.position.y = rig.baseTorsoY + breathWave * 0.0024;
        rig.upperTorso.rotation.x = rig.baseTorsoPitch + breathWave * 0.007 + swayLocalPitch + shockLean;
        rig.upperTorso.rotation.z = rig.baseTorsoRoll + swayLocalRoll;
        if (!rig.isConductor) {
          rig.upperTorso.rotation.y = lerp(rig.upperTorso.rotation.y, torsoTwist, clamp(8.0 * dt, 0, 1));
        }
      }

      // 3. 2段首リグ（neckMount 子階層の headPivot + 0.45倍追従 neckPivot）を 3D視線ベクトル gazeDir へクォータニオン同期
      rig.root.updateMatrixWorld(true);

      var yaw = Math.atan2(obs.gazeDir.x, obs.gazeDir.z);
      var pitch = -Math.asin(clamp(obs.gazeDir.y, -0.88, 0.85)) + extraPitch;
      var microTwitch = isPreTurn ? Math.sin(this.elapsed * 22.0 + i) * 0.032 : 0.0;

      desiredEuler.set(pitch * 0.78, yaw + microTwitch, headTiltZ, 'YXZ');
      qDesiredRoot.setFromEuler(desiredEuler);

      if (rig.neckMount && rig.neckPivot) {
        extractWorldPureQuaternion(THREE, rig.root, qRootWorld);
        extractWorldPureQuaternion(THREE, rig.neckMount, qMountWorld);
        qMountInRoot.copy(qRootWorld).invert().multiply(qMountWorld);
        qLocalHead.copy(qMountInRoot).invert().multiply(qDesiredRoot);

        rig.headPivot.quaternion.copy(qLocalHead);
        rig.neckPivot.quaternion.set(0, 0, 0, 1).slerp(qLocalHead, 0.45);
      } else {
        rig.headPivot.rotation.order = 'YXZ';
        rig.headPivot.rotation.set(pitch * 0.78, yaw + microTwitch, headTiltZ);
      }

      // 4. 立位乗客（pax_stage1_window, pax_stage2_stand_mid）の実在背景つり革リングへの2ボーンIK解決（宙掴みゼロ）
      if (rig.strapGripArm && rig.grippedStrapIndex >= 0 && this.bgStrapAnchors && this.bgStrapAnchors[rig.grippedStrapIndex]) {
        var gripAnc = this.bgStrapAnchors[rig.grippedStrapIndex];
        var gripArm = rig.armRigs[rig.strapGripArm];
        if (gripArm) {
          var ringTargetWorld = gripAnc.localRingBottom.clone();
          this.carriageGroup.localToWorld(ringTargetWorld);

          var shWorld = new THREE.Vector3();
          gripArm.shoulder.getWorldPosition(shWorld);

          var elWorld = new THREE.Vector3();
          var fingerWorld = new THREE.Vector3(0, -0.036, 0.0);
          gripArm.hand.rotation.set(0.0, 0.0, 0.0);
          rig.root.updateMatrixWorld(true);
          gripArm.elbow.getWorldPosition(elWorld);
          gripArm.hand.localToWorld(fingerWorld);
          var uWorldLen = Math.max(0.20, shWorld.distanceTo(elWorld));
          var fWorldLen = Math.max(0.22, elWorld.distanceTo(fingerWorld));
          var sideSign = rig.strapGripArm === 'right' ? 1 : -1;
          var poleDir = new THREE.Vector3(sideSign * 0.65, -0.25, 0.55);

          solveTwoBoneArmIK(
            THREE,
            gripArm.shoulder,
            gripArm.elbow,
            shWorld,
            ringTargetWorld,
            uWorldLen,
            fWorldLen,
            poleDir
          );
        }
      }

      // 車掌歩行時の左右靴底接地AOパッド動的追従
      if (rig.isConductor && rig.shoeAOMeshes && rig.shoeAOMeshes.length === 2) {
        rootInvMat.copy(rig.root.matrixWorld).invert();
        var cShoePos = new THREE.Vector3();
        for (var csi = 0; csi < 2; csi++) {
          var cEntry = rig.shoeAOMeshes[csi];
          cEntry.shoe.getWorldPosition(cShoePos);
          cShoePos.applyMatrix4(rootInvMat);
          cEntry.mesh.position.set(cShoePos.x, 0.0048, cShoePos.z);
          cEntry.mesh.rotation.y = rig.body.rotation.y;
          var liftAtten = clamp(1.0 - Math.max(0, cShoePos.y - 0.01) * 3.0, 0.35, 1.0);
          cEntry.mesh.material.opacity = 0.86 * liftAtten;
        }
      }

      // 5. 目の実座標から伸びる3Dピッチ連動視線フラスタム更新
      var isWarn = (obs.noticeLevel >= 0.20 || obs.status === 'PRE_TURN' || obs.status === 'SPOTTED');
      if (rig.gazeFrustum) {
        rootInvMat.copy(rig.root.matrixWorld).invert();
        rig.headPivot.getWorldPosition(headPosInRoot);
        headPosInRoot.applyMatrix4(rootInvMat);

        gazeVec.set(obs.gazeDir.x, obs.gazeDir.y, obs.gazeDir.z).normalize();
        rig.gazeFrustum.pivot.quaternion.setFromUnitVectors(forwardAxis, gazeVec);
        rig.gazeFrustum.pivot.position.set(headPosInRoot.x, headPosInRoot.y + 0.102, headPosInRoot.z);

        if (isWarn) {
          rig.gazeFrustum.material.color.setHex(0xf27030);
          rig.gazeFrustum.material.opacity = 0.15 + 0.10 * clamp(Math.max(obs.noticeLevel, obs.preTurnAmount), 0, 1);
        } else {
          rig.gazeFrustum.material.color.setHex(0x8ec8dc);
          var downAtten = obs.gazeDir.y < -0.5 ? 0.045 : 0.072;
          rig.gazeFrustum.material.opacity = downAtten;
        }
      }

      // 6. 床面の補助視線扇形
      rig.gazeConePivot.rotation.y = yaw;
      var pitchHorizFactor = clamp((obs.gazeDir.y + 0.75) / 0.62, 0.0, 1.0);
      var targetFanReach = 0.30 + 0.70 * pitchHorizFactor;
      var curReach = rig.gazeConePivot.scale.z;
      var nextReach = lerp(curReach, targetFanReach, clamp(10.0 * dt, 0, 1));
      rig.gazeConePivot.scale.set(0.55 + 0.45 * nextReach, 1.0, nextReach);
      rig.gazeConeSafeMesh.visible = !isWarn;
      rig.gazeConeWarnMesh.visible = isWarn;

      // 7. 表情（多層瞳・上まぶた・可動立体眉）アニメーション
      var brows = rig.face.brows;
      if (obs.status === 'SPOTTED' || obs.shockTimer > 0) {
        var pop = 1.55 + Math.sin(this.elapsed * 22.0) * 0.10;
        for (var e = 0; e < rig.face.eyes.length; e++) {
          rig.face.eyes[e].sclera.scale.set(pop, pop * 1.05, 0.85);
          rig.face.eyes[e].pupil.scale.set(0.82, 0.82, 1.0);
          if (rig.face.eyes[e].upperLid) rig.face.eyes[e].upperLid.position.y = 0.004;
        }
        rig.face.mouth.scale.set(1.20, 2.25, 1.1);
        if (brows) {
          for (var sb = 0; sb < brows.length; sb++) {
            brows[sb].pivot.position.y = brows[sb].baseY + 0.014;
            brows[sb].pivot.rotation.z = brows[sb].side * 0.22;
          }
        }
      } else {
        var isSleepingNow = (rig.id === 'pax_stage1_sleeper' && !isPreTurn && obs.noticeLevel < 0.18 && obs.scheduledGlanceWeight < 0.15);
        var widen = isSleepingNow ? 0.22 : (1.0 + obs.noticeLevel * 0.30);
        for (var e2 = 0; e2 < rig.face.eyes.length; e2++) {
          rig.face.eyes[e2].sclera.scale.set(1.02, widen * 0.94, 0.62);
          rig.face.eyes[e2].pupil.scale.set(1.0, isSleepingNow ? 0.25 : 1.0, 1.0);
          if (rig.face.eyes[e2].upperLid) {
            rig.face.eyes[e2].upperLid.position.y = isSleepingNow ? -0.008 : 0.0;
          }
        }
        rig.face.mouth.scale.set(1.0, 0.8 + obs.noticeLevel * 0.6, 1.0);

        if (brows) {
          for (var nb = 0; nb < brows.length; nb++) {
            var bSide = brows[nb].side;
            if (obs.noticeLevel >= 0.25) {
              brows[nb].pivot.position.y = brows[nb].baseY - 0.004 * obs.noticeLevel;
              brows[nb].pivot.rotation.z = -bSide * (0.28 * obs.noticeLevel);
            } else if (isPreTurn) {
              brows[nb].pivot.position.y = brows[nb].baseY + 0.008 * obs.preTurnAmount;
              brows[nb].pivot.rotation.z = (rig.id === 'pax_stage2_seat_left_near') ? (-bSide * 0.22) : (bSide * 0.12);
            } else if (isSleepingNow) {
              brows[nb].pivot.position.y = brows[nb].baseY - 0.003;
              brows[nb].pivot.rotation.z = bSide * 0.10;
            } else {
              brows[nb].pivot.position.y = brows[nb].baseY;
              brows[nb].pivot.rotation.z = 0.0;
            }
          }
        }
      }

      // 8. 8方位リスクアークへの視線カバー率反映
      var dxT = targetWorld.x - obs.position.x;
      var dyT = targetWorld.y - obs.position.y;
      var dzT = targetWorld.z - obs.position.z;
      var distT = Math.hypot(dxT, dyT, dzT);
      var gazeCoverage = 0.0;
      if (distT > 1e-4 && distT < obs.attentionRadius) {
        var cosAng = (obs.gazeDir.x * dxT + obs.gazeDir.y * dyT + obs.gazeDir.z * dzT) / distT;
        var cosFov = Math.cos(obs.fovHalfAngle);
        var cosPer = Math.cos(obs.peripheralHalfAngle);
        var distF = Math.pow(Math.max(0, 1.0 - distT / obs.attentionRadius), 1.25);
        var angF = 0.0;
        if (cosAng >= cosFov) {
          angF = 0.62 + 0.38 * clamp((cosAng - cosFov) / Math.max(1e-4, 1.0 - cosFov), 0, 1);
        } else if (cosAng >= cosPer) {
          angF = 0.34 * clamp((cosAng - cosPer) / Math.max(1e-4, cosFov - cosPer), 0, 1);
        }
        gazeCoverage = distF * angF;
      }

      if (obs.status === 'PRE_TURN' || obs.noticeLevel >= 0.18 || gazeCoverage > 0.16) {
        var azFromHero = Math.atan2(obs.position.x - targetWorld.x, obs.position.z - targetWorld.z);
        if (azFromHero < 0) azFromHero += Math.PI * 2.0;
        var secIdx = Math.round(azFromHero / ((Math.PI * 2.0) / 8.0)) % 8;

        var riskIntensity = clamp(
          Math.max(
            obs.status === 'PRE_TURN' ? (0.32 + 0.35 * obs.preTurnAmount) : 0.0,
            obs.noticeLevel,
            gazeCoverage > 0.16 ? ((gazeCoverage - 0.16) / 0.64) : 0.0
          ),
          0.0,
          1.0
        );
        if (riskIntensity > sectorRisks[secIdx]) {
          sectorRisks[secIdx] = riskIntensity;
        }
      }
    }

    var colAmber = new THREE.Color(0xf0962c);
    var colVermilion = new THREE.Color(0xe84c24);
    for (var sIdx = 0; sIdx < this.directionalRiskSectors.length; sIdx++) {
      var sec = this.directionalRiskSectors[sIdx];
      var targetRisk = sectorRisks[sIdx];
      sec.smoothLevel = lerp(sec.smoothLevel, targetRisk, clamp(11.0 * dt, 0, 1));
      if (sec.smoothLevel < 0.03 && targetRisk <= 0.0) {
        sec.smoothLevel = 0.0;
        sec.footMesh.visible = false;
        sec.handMesh.visible = false;
        sec.material.opacity = 0.0;
      } else {
        sec.footMesh.visible = true;
        sec.handMesh.visible = true;
        var severeT = clamp((sec.smoothLevel - 0.25) / 0.65, 0, 1);
        sec.material.color.copy(colAmber).lerp(colVermilion, severeT);
        sec.material.opacity = lerp(0.30, 0.62, severeT) * clamp(sec.smoothLevel / 0.25, 0.25, 1.0);
      }
    }

    var links = this.attention.propagationLinks;
    for (var p = 0; p < this.propagationArcs.length; p++) {
      var arcMesh = this.propagationArcs[p];
      if (p < links.length) {
        var lnk = links[p];
        var ax = lnk.fromPos.x, ay = lnk.fromPos.y + 0.08, az = lnk.fromPos.z;
        var bx = lnk.toPos.x, by = lnk.toPos.y + 0.08, bz = lnk.toPos.z;
        var dxL = bx - ax, dyL = by - ay, dzL = bz - az;
        var horizDist = Math.max(0.05, Math.hypot(dxL, dyL, dzL));

        arcMesh.visible = true;
        arcMesh.position.set(ax, ay, az);
        var yawLink = Math.atan2(dxL, dzL);
        var pitchLink = -Math.asin(clamp(dyL / horizDist, -0.7, 0.7));
        arcMesh.rotation.order = 'YXZ';
        arcMesh.rotation.set(pitchLink, yawLink, 0);
        arcMesh.scale.set(1.0, 0.8 + 0.6 * lnk.strength, horizDist);
        var pulseOp = 0.24 + 0.22 * lnk.strength * (0.65 + 0.35 * Math.sin(this.elapsed * 12.0 + p));
        arcMesh.material.opacity = clamp(pulseOp, 0.12, 0.46);
      } else {
        arcMesh.visible = false;
      }
    }
  };

  TsurikawaKensuiGame.prototype._updateFlagsAndEffects = function (dt) {
    var nextSlotZ = 1.52 - Math.min(this.state.flagsCount, 11) * 0.34;
    var segEndZ = nextSlotZ - 0.34;
    this.miniTrainToken.position.z = lerp(nextSlotZ, segEndZ, clamp(this.state.stationProgress, 0, 1));

    for (var i = 0; i < this.stationFlagMeshes.length; i++) {
      var fm = this.stationFlagMeshes[i];
      if (fm.appearProgress < 1.0) {
        fm.appearProgress = Math.min(1.0, fm.appearProgress + dt * 3.8);
        var ease = 1 - Math.pow(1 - fm.appearProgress, 3);
        fm.root.scale.set(ease, ease, ease);
      }
      fm.cloth.rotation.z = Math.sin(this.elapsed * 3.6 + fm.phase) * 0.08;
    }

    for (var c = 0; c < this.comboHaloMeshes.length; c++) {
      var ring = this.comboHaloMeshes[c];
      if (!ring.visible) continue;
      ring.rotation.x = Math.PI * 0.5 + Math.sin(this.elapsed * 3.2 + c) * 0.24;
      ring.rotation.y = this.elapsed * (1.5 + c * 0.35);
    }

    if (this.whiffDustTimer > 0) {
      this.whiffDustTimer = Math.max(0, this.whiffDustTimer - dt);
      var wp = 1.0 - this.whiffDustTimer / 0.45;
      var ws = 0.7 + wp * 1.1;
      this.whiffDustRing.scale.set(ws, ws, 1);
      if (this.whiffDustTimer <= 0) this.whiffDustRing.visible = false;
    }

    if (this.fallImpactTimer > 0) {
      this.fallImpactTimer = Math.max(0, this.fallImpactTimer - dt);
      var fp = 1.0 - this.fallImpactTimer / 0.65;
      var fs = 0.65 + fp * 1.55;
      this.fallImpactRing.scale.set(fs, fs, 1);
      if (this.fallImpactTimer <= 0) this.fallImpactRing.visible = false;
    }

    if (this.boingCoilRing.visible) {
      var bs = 0.82 + Math.abs(Math.sin(this.elapsed * 20)) * 0.45;
      this.boingCoilRing.scale.set(bs, bs, bs);
    }
  };

  TsurikawaKensuiGame.prototype._updatePerspectiveCamera = function (dt) {
    var st = this.state;
    st.camAzimuth = lerp(st.camAzimuth, st.targetAzimuth, clamp(7.5 * dt, 0, 1));
    st.camPitch = lerp(st.camPitch, st.targetPitch, clamp(7.5 * dt, 0, 1));

    var dynamicDist = st.camDistance - st.bodyLift * 0.52;
    var focusX = -0.34 + st.lateralOffset * 0.12;
    var focusY = 1.24 + st.bodyLift * 0.36;
    var focusZ = 0.85;

    var camX = focusX + Math.sin(st.camAzimuth) * Math.cos(st.camPitch) * dynamicDist;
    var camY = clamp(focusY + Math.sin(st.camPitch) * dynamicDist + 0.18, 0.45, 2.22);
    var camZ = focusZ + Math.cos(st.camAzimuth) * Math.cos(st.camPitch) * dynamicDist;

    camX = clamp(camX, -1.36, 1.38);
    camZ = clamp(camZ, -5.8, 4.4);

    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(focusX, focusY + 0.08, focusZ - 0.38);
  };

  TsurikawaKensuiGame.prototype._onResize = function () {
    var w = Math.max(320, this.container.clientWidth || window.innerWidth);
    var h = Math.max(240, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  TsurikawaKensuiGame.prototype.start = function () {
    var self = this;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    var lastTime = performance.now();
    function frame(now) {
      var dt = (now - lastTime) * 0.001;
      lastTime = now;
      self.update(dt);
      self.renderer.render(self.scene, self.camera);
      self.rafId = requestAnimationFrame(frame);
    }
    this.rafId = requestAnimationFrame(frame);
  };

  // ============================================================================
  // インタラクティブ実装の完了条件 検証用アサーション関数（契約・返却値を完全維持）
  // ============================================================================
  TsurikawaKensuiGame.prototype.verifyInteractiveStates = function () {
    var snapshot = JSON.parse(JSON.stringify({
      carStage: this.state.carStage,
      completedReps: this.state.completedReps,
      armBulkLevel: this.state.armBulkLevel,
      flagsCount: this.state.flagsCount,
      stationProgress: this.state.stationProgress,
      repStreak: this.state.repStreak
    }));

    var results = [];

    // 検証ケース1：浅い入力（dragPullRatio = 0.20, dragLateralRatio = 0.05, holdSec = 0.18）→ 空振り未達状態
    this.state.bodyLift = 0.28;
    this.state.repsInCurrentHold = 0;
    var state1 = this.evaluateAttemptOutcome({
      dragPullRatio: 0.20,
      dragLateralRatio: 0.05,
      holdSec: 0.18,
      bodyLiftAtRelease: 0.28,
      repsInHold: 0,
      peakDetection: 0.10
    });
    results.push({
      caseId: 'CASE_1_SHALLOW_INPUT',
      concreteInput: { dragPullRatio: 0.20, dragLateralRatio: 0.05, holdSec: 0.18, peakDetection: 0.10 },
      conditionExpr: 'pullImpulse (0.207) < 0.45 && bodyLiftAtRelease (0.28) < 0.72',
      reachedStateId: state1,
      structuralChanges: {
        whiffDustRingVisible: this.whiffDustRing.visible,
        postureState: this.state.postureState,
        strapPhysicsMode: this.state.strapPhysicsMode,
        canGrabStrap: this.state.canGrabStrap
      },
      passed: state1 === 'STATE_WHIFF_SLIP' && this.whiffDustRing.visible === true && this.state.postureState === 'STUMBLE_IDLE'
    });

    // 検証ケース2：範囲中央の適正垂直引き＋安全な離し（dragPullRatio = 0.72, dragLateralRatio = 0.08, holdSec = 0.65）→ 目標成立状態
    var repsBefore = this.state.completedReps;
    this.state.stationProgress = 0.85;
    this.state.bodyLift = 0.82;
    this.state.repsInCurrentHold = 0;
    var state2 = this.evaluateAttemptOutcome({
      dragPullRatio: 0.72,
      dragLateralRatio: 0.08,
      holdSec: 0.65,
      bodyLiftAtRelease: 0.82,
      repsInHold: 0,
      peakDetection: 0.15
    });
    this._updateProtagonistRig(0.016);
    results.push({
      caseId: 'CASE_2_CLEAN_VERTICAL_PULL',
      concreteInput: { dragPullRatio: 0.72, dragLateralRatio: 0.08, holdSec: 0.65, peakDetection: 0.15 },
      conditionExpr: 'pullImpulse (0.7475) >= 0.45 && Math.abs(dragLateralRatio) (0.08) < 0.75 && bodyLiftAtRelease (0.82) >= 0.72 && peakDetection (0.15) < 1.0',
      reachedStateId: state2,
      structuralChanges: {
        completedRepsIncremented: this.state.completedReps === repsBefore + 1,
        bicepsScaleX: Number(this.arms[0].biceps.scale.x.toFixed(3)),
        comboHaloRing0Visible: this.comboHaloMeshes[0].visible,
        stationFlagMeshesCount: this.stationFlagMeshes.length,
        canGrabStrap: this.state.canGrabStrap
      },
      passed: state2 === 'STATE_REP_SUCCESS' && this.state.completedReps === repsBefore + 1 && this.comboHaloMeshes[0].visible === true && this.stationFlagMeshes.length >= 1
    });

    // 検証ケース3：乗客視線下での強引な長押し（dragPullRatio = 0.84, dragLateralRatio = 0.10, holdSec = 1.45, peakDetection = 1.0）→ 目撃発覚「ビヨン！」状態
    var state3 = this.evaluateAttemptOutcome({
      dragPullRatio: 0.84,
      dragLateralRatio: 0.10,
      holdSec: 1.45,
      bodyLiftAtRelease: 0.80,
      repsInHold: 0,
      peakDetection: 1.0
    });
    results.push({
      caseId: 'CASE_3_HELD_WHILE_WATCHED',
      concreteInput: { dragPullRatio: 0.84, dragLateralRatio: 0.10, holdSec: 1.45, peakDetection: 1.0 },
      conditionExpr: 'peakDetection (1.0) >= 1.0 && bodyLiftAtRelease (0.80) >= 0.15',
      reachedStateId: state3,
      structuralChanges: {
        boingCoilRingVisible: this.boingCoilRing.visible,
        strapPhysicsMode: this.state.strapPhysicsMode,
        canGrabStrap: this.state.canGrabStrap,
        canSteadyBouncingStrap: this.state.canSteadyBouncingStrap
      },
      passed: state3 === 'STATE_SPOTTED_BOING' && this.state.canGrabStrap === false && this.state.canSteadyBouncingStrap === true
    });

    // 検証ケース4：逆方向・最大横引き過負荷（dragPullRatio = 0.65, dragLateralRatio = -0.92, holdSec = 0.42）→ 過負荷尻もち落下状態
    var state4 = this.evaluateAttemptOutcome({
      dragPullRatio: 0.65,
      dragLateralRatio: -0.92,
      holdSec: 0.42,
      bodyLiftAtRelease: 0.55,
      repsInHold: 0,
      peakDetection: 0.20
    });
    results.push({
      caseId: 'CASE_4_LATERAL_OVERLOAD',
      concreteInput: { dragPullRatio: 0.65, dragLateralRatio: -0.92, holdSec: 0.42, peakDetection: 0.20 },
      conditionExpr: 'Math.abs(dragLateralRatio) (0.92) >= 0.75 && pullImpulse (0.65) >= 0.35',
      reachedStateId: state4,
      structuralChanges: {
        fallImpactRingVisible: this.fallImpactRing.visible,
        postureState: this.state.postureState,
        canGrabStrap: this.state.canGrabStrap,
        requiresStandUpInput: this.state.requiresStandUpInput
      },
      passed: state4 === 'STATE_OVERLOAD_SWING_FALL' && this.state.requiresStandUpInput === true && this.state.canGrabStrap === false
    });

    // 検証後のクリーンな初期状態復元
    while (this.stationFlagMeshes.length > snapshot.flagsCount) {
      var popped = this.stationFlagMeshes.pop();
      this.flagGalleryGroup.remove(popped.root);
    }
    this.state.carStage = snapshot.carStage;
    this.state.completedReps = snapshot.completedReps;
    this.state.armBulkLevel = snapshot.armBulkLevel;
    this.state.flagsCount = snapshot.flagsCount;
    this.state.stationProgress = snapshot.stationProgress;
    this.state.repStreak = snapshot.repStreak;
    this.state.actionStateId = 'STATE_IDLE_READY';
    this.state.postureState = 'STANDING_CALM';
    this.state.strapPhysicsMode = 'CALM_HANG';
    this.state.canGrabStrap = true;
    this.state.canSteadyBouncingStrap = false;
    this.state.requiresStandUpInput = false;
    this.state.boingCooldown = 0;
    this.state.strapBounceY = 0;
    this.state.strapBounceVelY = 0;
    this.whiffDustRing.visible = false;
    this.fallImpactRing.visible = false;
    this.boingCoilRing.visible = false;
    for (var o = 0; o < this.attention.observers.length; o++) {
      this.attention.observers[o].noticeLevel = 0;
      this.attention.observers[o].shockTimer = 0;
      this.attention.observers[o].status = 'UNAWARE';
    }
    this._refreshComboHalos();
    this._syncStageActivation();
    this._updateProtagonistRig(0.016);

    return {
      allPassed: results.every(function (r) { return r.passed; }),
      distinctStateCount: 4,
      cases: results
    };
  };

  window.addEventListener('load', function () {
    var container = document.getElementById('game-viewport');
    if (!container || !window.THREE) return;
    var game = new TsurikawaKensuiGame(container);
    window.__tsurikawaGame = game;
    window.__verifyInteractiveStates = function () {
      return game.verifyInteractiveStates();
    };
    game.start();
  });
})();

/* =============================================================================
 * 【PBRマテリアル・専用プロシージャルテクスチャ・PMREM環境反射 対応表】
 * -----------------------------------------------------------------------------
 * マテリアルキー           | 対象オブジェクト                         | 使用PBRマップ・物理応答設定
 * -------------------------+------------------------------------------+-----------------------------------------------------------
 * floorLinoleum            | 重歩行長尺塩ビ車両床シート（実寸整合）   | MeshPhysicalMaterial, clearcoat:0.16, normalScale:0.24, fog:false
 * woodWalnutTrimH / V      | サテンニス仕上げウォルナット窓台・窓柱   | MeshPhysicalMaterial, clearcoat:0.68, normalMap, fog:false
 * wallWainscotPanel        | 腰壁・妻壁化粧鋼板（実寸1.05m×1.0m投影）| map/normalMap/roughnessMap (512x512), fog:false
 * metalStainless / Brass   | 沓摺り・手すり・荷物棚・真鍮金具・眼鏡枠 | metalness:0.88~0.90, roughness:0.22~0.26, envMapIntensity:1.30
 * seatMoquetteCrimson      | 1人幅分割ロングシート起毛モケット        | MeshPhysicalMaterial + Fresnel起毛リム艶 (1-N·V)^3*0.14, fog:false
 * strapRingIvory / hero    | 硬質セルロイドつり革三角リング           | celluloidStrapRing専用PBR, clearcoat:0.85, fog:false
 * hairDark/Chestnut/Silver | 異方性毛束ストランド頭髪                 | hairStrandFlow専用PBR, roughness:0.56, fog:false
 * eyeSclera / eyeIris      | 多層瞳（白目・放射状琥珀虹彩・角膜層）   | eyeIrisDetail専用PBR, clearcoat:0.96, envMapIntensity:1.35
 * skinFair / Warm / Tan    | 血色・部位別ラフネス差を持つ肌           | skinSubsurfaceMap V血色・皮脂サテン/顎下マット, fog:false
 * houseWallTimberPlaster   | 日本家屋（生成り漆喰2階×焼杉下見板腰壁）| houseWallTimberPlaster専用PBR (512x512), fog:true
 * roofKawaraTile           | 日本家屋・農家の桟瓦（和瓦）屋根         | roofKawaraTile波状段差法線 (Sobel 1.45), roughness:0.48
 * countryRoadAsphalt       | 対岸県道アスファルト路面                 | countryRoadAsphalt専用PBR（路肩白線・轍摩耗差・無文字）
 * windowGlass              | 高透明環境反射ガラス                     | MeshPhysicalMaterial, opacity:0.085, reflectivity:0.88
 * waterRiver               | 広い河道(y=-0.74m)の2層波きらめく水面    | MeshPhysicalMaterial, clearcoat:0.96, 2層法線スクロール
 * =============================================================================
 *
 * 【インタラクティブ実装の完了条件4：具体的入力値・発火条件式・到達状態ID・発生する構造変化の検証対応表】
 * （window.__verifyInteractiveStates() により実行時にも決定論的に検証可能）
 *
 * 1. [浅引き・短タップ入力（範囲下限付近）]
 *    - 具体的入力値   : { dragPullRatio: 0.20, dragLateralRatio: 0.05, holdSec: 0.18, bodyLiftAtRelease: 0.28, peakDetection: 0.10 }
 *    - 発火条件式     : pullImpulse (= Math.max(0.20, 0.18*1.15) = 0.207) < 0.45 && bodyLiftAtRelease (0.28) < 0.72
 *    - 到達状態ID     : 'STATE_WHIFF_SLIP'（目標不成立状態：空振り未達、自動補正なし）
 *    - 発生する構造変化: completedRepsは増加せずrepStreakが0へリセット・コンボ黄金リング非表示化・足元にwhiffDustRingメッシュが出現・
 *                        postureStateが'STUMBLE_IDLE'、strapPhysicsModeが'PENDULUM_SWAY'へ遷移。
 *
 * 2. [範囲中央の適正垂直引き＋安全な離し]
 *    - 具体的入力値   : { dragPullRatio: 0.72, dragLateralRatio: 0.08, holdSec: 0.65, bodyLiftAtRelease: 0.82, peakDetection: 0.15 }
 *    - 発火条件式     : pullImpulse (0.7475) >= 0.45 && Math.abs(dragLateralRatio) (0.08) < 0.75 && bodyLiftAtRelease (0.82) >= 0.72 && peakDetection (0.15) < 1.0
 *    - 到達状態ID     : 'STATE_REP_SUCCESS'（目標成立状態：こっそり懸垂成立）
 *    - 発生する構造変化: completedRepsとarmBulkLevelが+1増加し3D上腕・前腕LatheGeometryが物理的に肥大化・comboHaloMeshesに黄金リングが出現・
 *                        stationProgress進行により鴨居レールに新規3D駅の旗メッシュ（StationFlag）が掲揚（旗2本で段階2、旗4本で段階3へ車両構造が遷移）・
 *                        canGrabStrap = true で次の懸垂入力を即受付。
 *
 * 3. [乗客・車掌の視線および注意伝播下での強引な長押し]
 *    - 具体的入力値   : { dragPullRatio: 0.84, dragLateralRatio: 0.10, holdSec: 1.45, bodyLiftAtRelease: 0.80, peakDetection: 1.0 }
 *    - 発火条件式     : peakDetection (1.0) >= 1.0 && bodyLiftAtRelease (0.80) >= 0.15
 *    - 到達状態ID     : 'STATE_SPOTTED_BOING'（目標不成立状態：目撃発覚によるつり革「ビヨン！」反動、自動補正なし）
 *    - 発生する構造変化: 目撃乗客および伝播した近隣乗客の3D眼球メッシュが拡大驚愕顔へ変形・boingCoilRingが出現しつり革が'ELASTIC_BOING'で天井側へ跳ね上がる・
 *                        canGrabStrap = false となり懸垂掴みがロックされ、次に実行可能な操作が canSteadyBouncingStrap = true（跳ねるつり革をタップして鎮める操作またはカメラ回転）へ切り替わる。
 *
 * 4. [最大横方向ドラッグ過負荷（逆方向・過大横引き）]
 *    - 具体的入力値   : { dragPullRatio: 0.65, dragLateralRatio: -0.92, holdSec: 0.42, bodyLiftAtRelease: 0.55, peakDetection: 0.20 }
 *    - 発火条件式     : Math.abs(dragLateralRatio) (0.92) >= 0.75 && pullImpulse (0.65) >= 0.35
 *    - 到達状態ID     : 'STATE_OVERLOAD_SWING_FALL'（目標不成立状態：横過負荷によるグリップ破綻・尻もち落下、自動補正なし）
 *    - 発生する構造変化: 主人公3Dリグが床座り姿勢（'FLOOR_SIT_FALL'）へ変形し床面にfallImpactRing衝撃メッシュが出現（衝撃音がAttentionSystemへ伝播）・
 *                        canGrabStrap = false かつ requiresStandUpInput = true となり、次に実行可能な操作が「主人公をタップ／上ドラッグして立ち上がらせる操作」に限定される。
 * ============================================================================= */
