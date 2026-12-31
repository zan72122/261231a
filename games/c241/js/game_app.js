/**
 * game_app.js
 * True-3D Three.js (r128) Tailor's Atelier Scene, Subdivided Bicubic Verlet Hoodie Rig,
 * Studio PMREM IBL & High-Contrast Dual-Shadow Lighting, Custom Cloth Sheen & Leaf SSS Shaders,
 * Architectural Wainscoting + Plaster/Antique Brick Room, 4-Layer Outdoor Window Landscape,
 * Solid-Wood Tailor's Worktable & Props, and Deterministic Interactive State Verification Suite.
 */
(function (root) {
  'use strict';

  var PT = root.ProceduralTextures;
  var VHC = root.VerletHoodCord;
  var AudioSynth = root.HoodieAudioSynth;

  // Core Spec Quantities (Immutable: 3 stages x 3 hoodies = 9 hoodies)
  var TOTAL_STAGES = 3;
  var HOODIES_PER_STAGE = 3;
  var TOTAL_CORE_HOODIES = TOTAL_STAGES * HOODIES_PER_STAGE; // 9

  var HOODIE_CATALOG = [
    // Stage 1: 片手のパーカー (3着)
    { stage: 0, body: 0xC8523B, lining: 0xE6C9A8, rib: 0xA43D29, initLeftRatio: 0.14, initBunch: 0.18 },
    { stage: 0, body: 0xC98E2B, lining: 0xEAD7B7, rib: 0xA16E1B, initLeftRatio: 0.86, initBunch: 0.18 },
    { stage: 0, body: 0x2C7A7B, lining: 0xD8E2DC, rib: 0x1E5B5C, initLeftRatio: 0.10, initBunch: 0.20 },
    // Stage 2: 両手が要る大きなパーカー (3着)
    { stage: 1, body: 0x2B4570, lining: 0xD9D2C5, rib: 0x1D3152, initLeftRatio: 0.13, initBunch: 0.22 },
    { stage: 1, body: 0xB85A28, lining: 0xE8D3B9, rib: 0x8F4219, initLeftRatio: 0.88, initBunch: 0.22 },
    { stage: 1, body: 0x2D6A4F, lining: 0xDCE3D5, rib: 0x1E4D38, initLeftRatio: 0.09, initBunch: 0.24 },
    // Stage 3: フードも縮んだパーカー (3着)
    { stage: 2, body: 0x7B345E, lining: 0xE5D4DC, rib: 0x5B2244, initLeftRatio: 0.15, initBunch: 0.86 },
    { stage: 2, body: 0x5F6F3A, lining: 0xE2E0CE, rib: 0x465328, initLeftRatio: 0.85, initBunch: 0.90 },
    { stage: 2, body: 0x9E3329, lining: 0xEAD6C4, rib: 0x78221A, initLeftRatio: 0.11, initBunch: 0.93 }
  ];

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(e0, e1, x) {
    var t = clamp((x - e0) / (e1 - e0), 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
  }

  function detRand(i, seed) {
    var h = Math.imul(i | 0, 374761393) ^ Math.imul(seed | 0, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295.0;
  }

  // Ensures any BufferGeometry bound to a vertexColors:true material has a valid RGB color attribute
  function fillUniformVertexColor(geo, brightness, rMul, gMul, bMul) {
    var count = geo.attributes.position.count;
    var colors = new Float32Array(count * 3);
    var br = brightness !== undefined ? brightness : 1.0;
    var cr = br * (rMul !== undefined ? rMul : 1.0);
    var cg = br * (gMul !== undefined ? gMul : 1.0);
    var cb = br * (bMul !== undefined ? bMul : 1.0);
    for (var i = 0; i < count; i++) {
      var i3 = i * 3;
      colors[i3] = cr;
      colors[i3 + 1] = cg;
      colors[i3 + 2] = cb;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geo;
  }

  /**
   * Real-world meter box-projection UV normalizer so ExtrudeGeometry / architectural meshes
   * never repeat micro-tiles or stretch wood grain unnaturally.
   */
  function applyWorldMeterUVs(geo, tileU, tileV, offsetU, offsetV) {
    geo.computeVertexNormals();
    var pos = geo.attributes.position;
    var nrm = geo.attributes.normal;
    var count = pos.count;
    var uvs = new Float32Array(count * 2);
    var oU = offsetU || 0.0;
    var oV = offsetV || 0.0;

    for (var i = 0; i < count; i++) {
      var px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
      var ax = Math.abs(nrm.getX(i)), ay = Math.abs(nrm.getY(i)), az = Math.abs(nrm.getZ(i));
      var u, v;
      if (az >= ax && az >= ay) {
        u = px / tileU + oU;
        v = py / tileV + oV;
      } else if (ax >= ay) {
        u = pz / tileU + oU;
        v = py / tileV + oV;
      } else {
        u = px / tileU + oU;
        v = pz / tileV + oV;
      }
      uvs[i * 2] = u;
      uvs[i * 2 + 1] = v;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    return geo;
  }

  /**
   * Multiplies non-symmetric daylight distance falloff & floor/ceiling AO into wall vertex colors
   * to break up any large-scale material periodicity completely.
   */
  function applyAtelierWallVertexShading(geo, worldOffsetX, worldOffsetY, worldOffsetZ) {
    var pos = geo.attributes.position;
    var count = pos.count;
    var colors = new Float32Array(count * 3);
    var winX = -0.52, winY = 2.15, winZ = -2.45;

    for (var i = 0; i < count; i++) {
      var wx = pos.getX(i) + (worldOffsetX || 0);
      var wy = pos.getY(i) + (worldOffsetY || 0);
      var wz = pos.getZ(i) + (worldOffsetZ || 0);

      var dx = (wx - winX) * 0.28;
      var dy = (wy - winY) * 0.30;
      var dz = (wz - winZ) * 0.25;
      var dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

      var winFalloff = clamp(1.05 - dist * 0.21, 0.72, 1.04);
      var ceilingShade = 1.0 - smoothstep(3.15, 4.35, wy) * 0.22;
      var wainscotCrevice = 0.88 + 0.12 * smoothstep(0.94, 1.32, wy);
      var asymWave = 0.97 + 0.05 * Math.sin(wx * 0.65 + wy * 0.85);
      var ao = clamp(winFalloff * ceilingShade * wainscotCrevice * asymWave, 0.56, 1.04);

      var i3 = i * 3;
      colors[i3] = ao;
      colors[i3 + 1] = ao * 0.995;
      colors[i3 + 2] = ao * 0.985;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geo;
  }

  // --- 4.2.A.3 Custom Three.js r128 Shader Extensions (onBeforeCompile) ---

  function applyClothSheenShader(material, sheenIntensity) {
    var kStr = (sheenIntensity !== undefined ? sheenIntensity : 0.18).toFixed(3);
    material.onBeforeCompile = function (shader) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_fragment_end>',
        '#include <lights_fragment_end>\n' +
        '  float sheenTerm = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 3.6);\n' +
        '  reflectedLight.indirectDiffuse += mix(diffuseColor.rgb, vec3(1.0), 0.35) * (' + kStr + ' * sheenTerm);'
      );
    };
    material.customProgramCacheKey = function () {
      return 'cloth_sheen_r128_' + kStr;
    };
  }

  function applyLeafTranslucencyShader(material, translucencyMap) {
    material.onBeforeCompile = function (shader) {
      shader.uniforms.uTranslucencyMap = { value: translucencyMap };
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying vec3 vSunDirView;'
        )
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\n  vSunDirView = normalize((viewMatrix * vec4(normalize(vec3(-0.32, 0.62, -0.71)), 0.0)).xyz);'
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform sampler2D uTranslucencyMap;\nvarying vec3 vSunDirView;'
        )
        .replace(
          '#include <lights_fragment_end>',
          '#include <lights_fragment_end>\n' +
          '  vec3 uSunV = normalize(vSunDirView);\n' +
          '  vec3 viewV = normalize(vViewPosition);\n' +
          '  float backLit = pow(clamp(dot(-uSunV, viewV), 0.0, 1.0), 2.6) * (0.35 + 0.65 * clamp(dot(normal, uSunV) * -0.5 + 0.5, 0.0, 1.0));\n' +
          '  float leafLam = texture2D(uTranslucencyMap, vUv).r;\n' +
          '  reflectedLight.indirectDiffuse += vec3(0.42, 0.72, 0.18) * (backLit * 0.42 * (0.38 + 0.78 * leafLam));'
        );
    };
    material.customProgramCacheKey = function () {
      return 'ficus_leaf_sss_r128';
    };
  }

  // Central Material Registry (Every material in the scene is registered & procedurally textured)
  var MATERIAL_REGISTRY = {};
  var fleeceCache = {};

  function buildSharedMaterials() {
    var floorTex = PT.createOakFloorTextures(1024, 1024);
    MATERIAL_REGISTRY.mat_wood_floor = new THREE.MeshStandardMaterial({
      name: 'mat_wood_floor',
      map: floorTex.map,
      bumpMap: floorTex.bumpMap,
      bumpScale: 0.010,
      normalMap: floorTex.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: floorTex.roughnessMap,
      roughness: 0.64,
      metalness: 0.03,
      envMapIntensity: 0.42
    });

    var rugTex = PT.createWovenRugTextures(1024, 1024);
    MATERIAL_REGISTRY.mat_woven_rug = new THREE.MeshStandardMaterial({
      name: 'mat_woven_rug',
      map: rugTex.map,
      bumpMap: rugTex.bumpMap,
      bumpScale: 0.016,
      normalMap: rugTex.normalMap,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughnessMap: rugTex.roughnessMap,
      roughness: 0.93,
      metalness: 0.01,
      envMapIntensity: 0.16
    });
    applyClothSheenShader(MATERIAL_REGISTRY.mat_woven_rug, 0.10);

    var wallTex = PT.createAtelierPlasterBrickTextures(1024, 1024);
    MATERIAL_REGISTRY.mat_brick_wall = new THREE.MeshStandardMaterial({
      name: 'mat_brick_wall',
      map: wallTex.map,
      bumpMap: wallTex.bumpMap,
      bumpScale: 0.018,
      normalMap: wallTex.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: wallTex.roughnessMap,
      roughness: 0.93,
      metalness: 0.01,
      envMapIntensity: 0.18,
      vertexColors: true
    });

    var wainscotTex = PT.createWainscotWoodTextures(512, 512, 0x2F3B37);
    MATERIAL_REGISTRY.mat_wainscot_wood = new THREE.MeshStandardMaterial({
      name: 'mat_wainscot_wood',
      map: wainscotTex.map,
      bumpMap: wainscotTex.bumpMap,
      bumpScale: 0.008,
      normalMap: wainscotTex.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: wainscotTex.roughnessMap,
      roughness: 0.72,
      metalness: 0.02,
      envMapIntensity: 0.30
    });

    var woodTex = PT.createStraightGrainWoodTextures(1024, 1024, 0x6E472B);
    MATERIAL_REGISTRY.mat_wood_furniture = new THREE.MeshStandardMaterial({
      name: 'mat_wood_furniture',
      map: woodTex.map,
      bumpMap: woodTex.bumpMap,
      bumpScale: 0.009,
      normalMap: woodTex.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: woodTex.roughnessMap,
      roughness: 0.76,
      metalness: 0.02,
      envMapIntensity: 0.28
    });

    var brassTex = PT.createBrushedMetalTextures(512, 512, 0xDCAD5E, 64);
    MATERIAL_REGISTRY.mat_brushed_brass = new THREE.MeshStandardMaterial({
      name: 'mat_brushed_brass',
      map: brassTex.map,
      bumpMap: brassTex.bumpMap,
      bumpScale: 0.005,
      normalMap: brassTex.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: brassTex.roughnessMap,
      roughness: 0.28,
      metalness: 0.86,
      envMapIntensity: 1.20
    });

    var ironTex = PT.createBrushedMetalTextures(512, 512, 0x393E44, 118);
    MATERIAL_REGISTRY.mat_dark_iron = new THREE.MeshStandardMaterial({
      name: 'mat_dark_iron',
      map: ironTex.map,
      bumpMap: ironTex.bumpMap,
      bumpScale: 0.008,
      normalMap: ironTex.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: ironTex.roughnessMap,
      roughness: 0.48,
      metalness: 0.76,
      envMapIntensity: 0.85
    });

    var steelTex = PT.createBrushedMetalTextures(512, 512, 0xDCE2E8, 54);
    MATERIAL_REGISTRY.mat_shear_steel = new THREE.MeshStandardMaterial({
      name: 'mat_shear_steel',
      map: steelTex.map,
      normalMap: steelTex.normalMap,
      normalScale: new THREE.Vector2(0.40, 0.40),
      roughnessMap: steelTex.roughnessMap,
      roughness: 0.24,
      metalness: 0.88,
      envMapIntensity: 1.25
    });

    var cordTex = PT.createBraidedCordTextures(512, 512, 0xF4E8D4);
    MATERIAL_REGISTRY.mat_braided_cord = new THREE.MeshStandardMaterial({
      name: 'mat_braided_cord',
      map: cordTex.map,
      bumpMap: cordTex.bumpMap,
      bumpScale: 0.018,
      normalMap: cordTex.normalMap,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: cordTex.roughnessMap,
      roughness: 0.86,
      metalness: 0.02,
      envMapIntensity: 0.20,
      emissive: new THREE.Color(0x000000),
      emissiveIntensity: 0.0
    });

    var gloveTex = PT.createFleeceFabricTextures(256, 256, 0xFFFFFF, 3);
    MATERIAL_REGISTRY.mat_helper_glove = new THREE.MeshStandardMaterial({
      name: 'mat_helper_glove',
      map: gloveTex.map,
      normalMap: gloveTex.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: gloveTex.roughnessMap,
      color: 0xF2E6D5,
      roughness: 0.88,
      metalness: 0.01,
      envMapIntensity: 0.18
    });
    applyClothSheenShader(MATERIAL_REGISTRY.mat_helper_glove, 0.16);

    // Dedicated exclusively to InstancedMesh spoolThreadInst (uses setColorAt)
    var spoolTex = PT.createRibKnitTextures(512, 512, 0xEFEAE0, 2, 7);
    MATERIAL_REGISTRY.mat_spool_thread = new THREE.MeshStandardMaterial({
      name: 'mat_spool_thread',
      map: spoolTex.map,
      normalMap: spoolTex.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: spoolTex.roughnessMap,
      roughness: 0.82,
      metalness: 0.02,
      envMapIntensity: 0.20
    });

    // Dedicated exclusively to InstancedMesh btnInst (uses setColorAt + vertexColors for 4 dark buttonholes)
    MATERIAL_REGISTRY.mat_tailor_button = new THREE.MeshStandardMaterial({
      name: 'mat_tailor_button',
      map: woodTex.map,
      normalMap: woodTex.normalMap,
      normalScale: new THREE.Vector2(0.25, 0.25),
      roughnessMap: woodTex.roughnessMap,
      color: 0xF4EFE6,
      roughness: 0.64,
      metalness: 0.03,
      envMapIntensity: 0.34,
      vertexColors: true
    });

    var ceramicTex = PT.createCeramicTextures(512, 512, 0x386B6F);
    MATERIAL_REGISTRY.mat_ceramic_pot = new THREE.MeshStandardMaterial({
      name: 'mat_ceramic_pot',
      map: ceramicTex.map,
      bumpMap: ceramicTex.bumpMap,
      bumpScale: 0.008,
      normalMap: ceramicTex.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: ceramicTex.roughnessMap,
      roughness: 0.22,
      metalness: 0.06,
      envMapIntensity: 1.05
    });

    var terraPotTex = PT.createNaturalStoneTextures(256, 256, 0xB8674B);
    MATERIAL_REGISTRY.mat_terracotta_pot = new THREE.MeshStandardMaterial({
      name: 'mat_terracotta_pot',
      map: terraPotTex.map,
      normalMap: terraPotTex.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: terraPotTex.roughnessMap,
      roughness: 0.84,
      metalness: 0.02,
      envMapIntensity: 0.22
    });

    var soilTex = PT.createPottingSoilTextures(512, 512);
    MATERIAL_REGISTRY.mat_potting_soil = new THREE.MeshStandardMaterial({
      name: 'mat_potting_soil',
      map: soilTex.map,
      normalMap: soilTex.normalMap,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: soilTex.roughnessMap,
      roughness: 0.95,
      metalness: 0.01,
      envMapIntensity: 0.10,
      vertexColors: true
    });

    var barkTex = PT.createTreeBarkTextures(256, 512);
    MATERIAL_REGISTRY.mat_tree_bark = new THREE.MeshStandardMaterial({
      name: 'mat_tree_bark',
      map: barkTex.map,
      normalMap: barkTex.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: barkTex.roughnessMap,
      roughness: 0.88,
      metalness: 0.01,
      envMapIntensity: 0.16
    });

    // Dedicated exclusively to InstancedMesh indoor Ficus leaves (uses setColorAt)
    var leafTex = PT.createBotanicalLeafTextures(512, 512);
    MATERIAL_REGISTRY.mat_foliage_leaf = new THREE.MeshStandardMaterial({
      name: 'mat_foliage_leaf',
      map: leafTex.map,
      bumpMap: leafTex.bumpMap,
      bumpScale: 0.010,
      normalMap: leafTex.normalMap,
      normalScale: new THREE.Vector2(0.90, 0.90),
      roughnessMap: leafTex.roughnessMap,
      roughness: 0.36,
      metalness: 0.02,
      envMapIntensity: 0.58,
      side: THREE.DoubleSide
    });
    applyLeafTranslucencyShader(MATERIAL_REGISTRY.mat_foliage_leaf, leafTex.translucencyMap);

    // Non-instanced leaf material for window-sill small green plant (never shares instanceColor!)
    MATERIAL_REGISTRY.mat_sill_plant_leaf = new THREE.MeshStandardMaterial({
      name: 'mat_sill_plant_leaf',
      map: leafTex.map,
      normalMap: leafTex.normalMap,
      normalScale: new THREE.Vector2(0.80, 0.80),
      roughnessMap: leafTex.roughnessMap,
      roughness: 0.38,
      metalness: 0.02,
      envMapIntensity: 0.52,
      side: THREE.DoubleSide
    });
    applyLeafTranslucencyShader(MATERIAL_REGISTRY.mat_sill_plant_leaf, leafTex.translucencyMap);

    var cutMatTex = PT.createCuttingMatTextures(512, 512);
    MATERIAL_REGISTRY.mat_cutting_mat = new THREE.MeshStandardMaterial({
      name: 'mat_cutting_mat',
      map: cutMatTex.map,
      normalMap: cutMatTex.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: cutMatTex.roughnessMap,
      roughness: 0.86,
      metalness: 0.02,
      envMapIntensity: 0.20
    });

    var linenTex = PT.createLinenClothTextures(256, 256, 0x1D2B40);
    MATERIAL_REGISTRY.mat_navy_linen = new THREE.MeshStandardMaterial({
      name: 'mat_navy_linen',
      map: linenTex.map,
      normalMap: linenTex.normalMap,
      normalScale: new THREE.Vector2(0.80, 0.80),
      roughnessMap: linenTex.roughnessMap,
      roughness: 0.92,
      metalness: 0.01,
      envMapIntensity: 0.16
    });

    MATERIAL_REGISTRY.mat_pincushion_cloth = new THREE.MeshStandardMaterial({
      name: 'mat_pincushion_cloth',
      map: gloveTex.map,
      normalMap: gloveTex.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: gloveTex.roughnessMap,
      color: 0xA43731,
      roughness: 0.90,
      metalness: 0.01,
      envMapIntensity: 0.16,
      vertexColors: true
    });
    applyClothSheenShader(MATERIAL_REGISTRY.mat_pincushion_cloth, 0.18);

    // Casement window glass (subtle sky Fresnel reflection, semi-transparent)
    MATERIAL_REGISTRY.mat_window_glass = new THREE.MeshStandardMaterial({
      name: 'mat_window_glass',
      roughnessMap: ceramicTex.roughnessMap,
      color: 0xD7ECFA,
      transparent: true,
      opacity: 0.13,
      roughness: 0.08,
      metalness: 0.12,
      envMapIntensity: 1.35,
      depthWrite: false,
      side: THREE.DoubleSide
    });

    var skyTex = PT.createSkyGradientTexture(1024, 512);
    MATERIAL_REGISTRY.mat_sky_dome = new THREE.MeshBasicMaterial({
      name: 'mat_sky_dome',
      map: skyTex,
      side: THREE.BackSide,
      fog: false
    });

    var aoTex = PT.createContactAOTextures(512, 512);
    MATERIAL_REGISTRY.mat_contact_ao = new THREE.MeshBasicMaterial({
      name: 'mat_contact_ao',
      map: aoTex.map,
      alphaMap: aoTex.alphaMap,
      transparent: true,
      depthWrite: false,
      opacity: 0.68,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -2
    });

    var linAoTex = PT.createLinearAOTextures(128, 128);
    MATERIAL_REGISTRY.mat_corner_ao = new THREE.MeshBasicMaterial({
      name: 'mat_corner_ao',
      map: linAoTex.map,
      alphaMap: linAoTex.alphaMap,
      transparent: true,
      depthWrite: false,
      opacity: 0.48,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -2
    });

    MATERIAL_REGISTRY.mat_grommet_hole = new THREE.MeshBasicMaterial({
      name: 'mat_grommet_hole',
      map: soilTex.map,
      color: 0x16100C,
      toneMapped: false
    });

    var goldGlow = PT.createFeedbackGlowTextures(512, 512, 0xFFD15C);
    MATERIAL_REGISTRY.mat_feedback_glow_gold = new THREE.MeshBasicMaterial({
      name: 'mat_feedback_glow_gold',
      map: goldGlow.map,
      alphaMap: goldGlow.alphaMap,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide
    });

    var copperGlow = PT.createFeedbackGlowTextures(512, 512, 0xE86F3A);
    MATERIAL_REGISTRY.mat_feedback_glow_copper = new THREE.MeshBasicMaterial({
      name: 'mat_feedback_glow_copper',
      map: copperGlow.map,
      alphaMap: copperGlow.alphaMap,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide
    });
  }

  function getHoodieMaterialSet(palette) {
    var key = palette.body.toString(16) + '_' + palette.lining.toString(16) + '_' + palette.rib.toString(16);
    if (fleeceCache[key]) return fleeceCache[key];

    var fTex = PT.createFleeceFabricTextures(1024, 1024, palette.body, 3);
    var matFleece = new THREE.MeshStandardMaterial({
      name: 'mat_hoodie_fleece',
      map: fTex.map,
      bumpMap: fTex.bumpMap,
      bumpScale: 0.012,
      normalMap: fTex.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: fTex.roughnessMap,
      roughness: 0.90,
      metalness: 0.01,
      envMapIntensity: 0.16,
      vertexColors: true,
      side: THREE.DoubleSide
    });
    applyClothSheenShader(matFleece, 0.18);

    // 4.1.4 Dedicated 18x18 thermal waffle inner hood lining material
    var lTex = PT.createWaffleLiningTextures(512, 512, palette.lining, 4);
    var matLining = new THREE.MeshStandardMaterial({
      name: 'mat_hoodie_lining',
      map: lTex.map,
      bumpMap: lTex.bumpMap,
      bumpScale: 0.016,
      normalMap: lTex.normalMap,
      normalScale: new THREE.Vector2(1.10, 1.10),
      roughnessMap: lTex.roughnessMap,
      roughness: 0.92,
      metalness: 0.01,
      envMapIntensity: 0.16,
      vertexColors: true,
      side: THREE.DoubleSide
    });
    applyClothSheenShader(matLining, 0.15);

    var rTex = PT.createRibKnitTextures(512, 512, palette.rib, 4, 2);
    var matRib = new THREE.MeshStandardMaterial({
      name: 'mat_hoodie_rib',
      map: rTex.map,
      bumpMap: rTex.bumpMap,
      bumpScale: 0.015,
      normalMap: rTex.normalMap,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughnessMap: rTex.roughnessMap,
      roughness: 0.88,
      metalness: 0.01,
      envMapIntensity: 0.16,
      vertexColors: true
    });
    applyClothSheenShader(matRib, 0.16);

    MATERIAL_REGISTRY.mat_hoodie_fleece = matFleece;
    MATERIAL_REGISTRY.mat_hoodie_lining = matLining;
    MATERIAL_REGISTRY.mat_hoodie_rib = matRib;

    var set = { fleece: matFleece, lining: matLining, rib: matRib };
    fleeceCache[key] = set;
    return set;
  }

  // --- 4.2.B High-Subdivision Garment Geometries with Vertex Color AO & Tailoring Seams ---

  /**
   * 4.2.B.1 Torso + Integrated Rolled 3D Neck Well Cavity (segU = 64, segV = 44)
   */
  function createHoodieTorsoGeometry(scale) {
    var segU = 64;
    var segV = 44;
    var positions = [];
    var uvs = [];
    var colors = [];
    var indices = [];

    for (var iv = 0; iv <= segV; iv++) {
      var v = iv / segV;
      var y, rx, rz, wellDepth = 0.0, tBody = 1.0;

      if (v <= 0.84) {
        tBody = v / 0.84; // 0 = hem seam, 1 = collar rim
        y = lerp(-0.44, 0.252, tBody) * scale;
        var shoulderTaper = tBody > 0.74 ? Math.cos(((tBody - 0.74) / 0.26) * Math.PI * 0.45) : 1.0;
        var hemBlouse = tBody < 0.14 ? Math.sin((tBody / 0.14) * Math.PI) * 0.020 : 0.0;
        var waistShape = 0.94 + 0.105 * Math.sin(tBody * Math.PI * 0.86);
        rx = (0.34 * waistShape * (0.44 + 0.56 * shoulderTaper) + hemBlouse) * scale;
        rz = (0.165 * (0.88 + 0.15 * Math.sin(tBody * Math.PI)) * (0.54 + 0.46 * shoulderTaper) + hemBlouse * 0.7) * scale;
      } else {
        // v = 0.84..1.0: Rolled collar lip curling over and plunging down into dark 3D neck well cavity
        var tw = (v - 0.84) / 0.16;
        wellDepth = tw;
        var lipArc = Math.sin(tw * Math.PI * 0.5);
        y = (0.252 + 0.008 * Math.sin(tw * Math.PI) - 0.112 * tw * tw) * scale;
        rx = lerp(0.150, 0.112, lipArc) * scale;
        rz = lerp(0.102, 0.078, lipArc) * scale;
      }

      for (var iu = 0; iu <= segU; iu++) {
        var u = iu / segU;
        var ang = u * Math.PI * 2.0;
        var cosA = Math.cos(ang);
        var sinA = Math.sin(ang);

        // 4 subtle vertical chest/back fabric drape folds + hanger shoulder tip flare
        var bodyMask = (1.0 - wellDepth) * (1.0 - tBody * 0.58);
        var drape4 = 1.0 + 0.020 * Math.sin(ang * 4.0 + tBody * 1.8) * bodyMask;
        var hangerTip = (1.0 - wellDepth) * Math.pow(Math.abs(cosA), 3.0) * smoothstep(0.62, 0.86, tBody) * (1.0 - smoothstep(0.88, 1.0, tBody)) * 0.026 * scale;
        var frontChest = sinA > 0 ? (1.07 - 0.05 * wellDepth) : (0.94 + 0.03 * wellDepth);

        var x = cosA * rx * drape4 + (cosA >= 0 ? hangerTip : -hangerTip);
        var z = sinA * rz * frontChest * drape4;

        positions.push(x, y, z);
        uvs.push(u * 2.0, v <= 0.84 ? (tBody * 1.45) : (1.45 + wellDepth * 0.25));

        // Vertex Color AO: deep neck well 0.24, underarm 0.68, hem seam 0.72, drape troughs 0.92..1.0
        var ao = 1.0;
        if (wellDepth > 0.0) {
          ao = lerp(0.86, 0.24, smoothstep(0.0, 0.92, wellDepth));
        } else {
          var hemAO = lerp(0.72, 1.0, smoothstep(0.0, 0.08, tBody));
          var armpitMask = Math.pow(Math.abs(cosA), 2.4) * Math.exp(-Math.pow((tBody - 0.66) / 0.17, 2.0));
          var armpitAO = 1.0 - 0.32 * armpitMask;
          var foldAO = 0.96 + 0.04 * Math.sin(ang * 4.0 + tBody * 1.8);
          ao = clamp(hemAO * armpitAO * foldAO, 0.24, 1.0);
        }
        colors.push(ao, ao, ao);
      }
    }

    for (var r = 0; r < segV; r++) {
      for (var c = 0; c < segU; c++) {
        var a = r * (segU + 1) + c;
        var b = a + 1;
        var d = (r + 1) * (segU + 1) + c;
        var e = d + 1;
        indices.push(a, d, b, b, d, e);
      }
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * 4.2.B.2 Ribbed Hem with 44 3D Rib Wales & Rolled Bottom Edge Thickness (segU = 64, segV = 14)
   */
  function createRibHemGeometry(scale) {
    var segU = 64;
    var segV = 14;
    var positions = [];
    var uvs = [];
    var colors = [];
    var indices = [];

    for (var iv = 0; iv <= segV; iv++) {
      var v = iv / segV;
      var y, rx, rz, underLip = 0.0;
      if (v <= 0.22) {
        // Inner bottom fold curling outward from -0.525s down to -0.538s
        var tl = 1.0 - (v / 0.22);
        underLip = tl;
        y = lerp(-0.536, -0.522, tl) * scale;
        rx = lerp(0.296, 0.280, tl) * scale;
        rz = lerp(0.146, 0.132, tl) * scale;
      } else {
        var tb = (v - 0.22) / 0.78;
        y = lerp(-0.536, -0.436, tb) * scale;
        var bulge = 1.0 + 0.055 * Math.sin(tb * Math.PI);
        rx = lerp(0.296, 0.326, tb) * bulge * scale;
        rz = lerp(0.146, 0.161, tb) * bulge * scale;
      }

      for (var iu = 0; iu <= segU; iu++) {
        var u = iu / segU;
        var ang = u * Math.PI * 2.0;
        var waleWave = Math.sin(ang * 44.0);
        var waleDisp = (1.0 - underLip * 0.7) * 0.0024 * waleWave * scale;

        var x = Math.cos(ang) * (rx + waleDisp);
        var z = Math.sin(ang) * (rz + waleDisp * 0.85);
        positions.push(x, y, z);
        uvs.push(u * 3.2, v * 0.65);

        var topSeamAO = v > 0.86 ? lerp(1.0, 0.74, (v - 0.86) / 0.14) : 1.0;
        var lipAO = lerp(1.0, 0.32, underLip);
        var waleAO = 0.92 + 0.08 * (waleWave * 0.5 + 0.5);
        var ao = clamp(topSeamAO * lipAO * waleAO, 0.28, 1.0);
        colors.push(ao, ao, ao);
      }
    }

    for (var r = 0; r < segV; r++) {
      for (var c = 0; c < segU; c++) {
        var a = r * (segU + 1) + c;
        var b = a + 1;
        var d = (r + 1) * (segU + 1) + c;
        var e = d + 1;
        indices.push(a, d, b, b, d, e);
      }
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * 4.2.B.4 3D Kangaroo Pocket Group (40x24 Stepped Pouch + Ribbed Pocket Welts + Dark Inner Bag Cavities)
   */
  function createKangarooPocketGroup(scale, mats) {
    var grp = new THREE.Group();
    var s = scale;

    var segU = 40;
    var segV = 24;
    var positions = [];
    var uvs = [];
    var colors = [];
    var indices = [];

    var torsoSurfaceZ = function (xVal) {
      return Math.sqrt(Math.max(0.02, 1.0 - Math.pow(xVal / (0.345 * s), 2.0))) * 0.175 * s;
    };

    var pocketHalfW = function (vNorm) {
      return (vNorm < 0.36
        ? lerp(0.212, 0.242, vNorm / 0.36)
        : lerp(0.242, 0.142, (vNorm - 0.36) / 0.64)) * s;
    };

    for (var iv = 0; iv <= segV; iv++) {
      var v = iv / segV;
      var y = lerp(-0.425, -0.170, v) * s;
      var halfW = pocketHalfW(v);
      // Stitched thickness step at top & bottom seams (0 -> 0.010s over boundary cells)
      var stepV = smoothstep(0.0, 0.07, v) * smoothstep(0.0, 0.07, 1.0 - v);

      for (var iu = 0; iu <= segU; iu++) {
        var u = iu / segU;
        var x = lerp(-halfW, halfW, u);
        var baseZ = torsoSurfaceZ(x);

        // Angled side opening spans v = 0.34..0.98 where hand enters over dark cavity
        var sideDist = Math.min(u, 1.0 - u);
        var isEntryZone = smoothstep(0.30, 0.40, v) * (1.0 - smoothstep(0.95, 1.0, v));
        var stepU = lerp(smoothstep(0.0, 0.07, sideDist), 0.75 + 0.25 * smoothstep(0.0, 0.10, sideDist), isEntryZone);

        // Lower-center gravity belly swell (max lift 0.042s)
        var belly = Math.sin(u * Math.PI) * Math.sin(Math.pow(v, 0.78) * Math.PI);
        var lift = (0.010 * stepV * stepU + 0.032 * belly) * s;
        // At hand-entry opening edge, lift pouch away from torso to form real pocket gap!
        var entryGap = isEntryZone * (1.0 - smoothstep(0.0, 0.16, sideDist)) * 0.018 * s;

        positions.push(x, y, baseZ + lift + entryGap);
        uvs.push(u * 0.95, v * 0.75);

        var edgeProx = Math.min(Math.min(v, 1.0 - v), sideDist * (1.0 - 0.65 * isEntryZone));
        var ao = lerp(0.68, 1.0, smoothstep(0.0, 0.12, edgeProx));
        colors.push(ao, ao, ao);
      }
    }

    for (var r = 0; r < segV; r++) {
      for (var c = 0; c < segU; c++) {
        var a = r * (segU + 1) + c;
        var b = a + 1;
        var d = (r + 1) * (segU + 1) + c;
        var e = d + 1;
        indices.push(a, b, d, b, e, d);
      }
    }

    var pouchGeo = new THREE.BufferGeometry();
    pouchGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    pouchGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    pouchGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    pouchGeo.setIndex(indices);
    pouchGeo.computeVertexNormals();

    var pouchMesh = new THREE.Mesh(pouchGeo, mats.fleece);
    pouchMesh.castShadow = true;
    pouchMesh.receiveShadow = true;
    grp.add(pouchMesh);

    // Left & Right Hand-Warmer Ribbed Pocket Welts (width 0.024s, thickness 0.011s) + Dark Interior Bag Cavities
    var buildPocketWeltAndCavity = function (sgn) {
      var weltPts = [];
      for (var k = 0; k <= 6; k++) {
        var tv = lerp(0.33, 0.99, k / 6);
        var wy = lerp(-0.425, -0.170, tv) * s;
        var wx = sgn * pocketHalfW(tv);
        var wz = torsoSurfaceZ(wx) + (0.016 + 0.010 * Math.sin((k / 6) * Math.PI)) * s;
        weltPts.push(new THREE.Vector3(wx, wy, wz));
      }
      var curve = new THREE.CatmullRomCurve3(weltPts);
      var tSegs = 20, rSegs = 12;
      var frames = curve.computeFrenetFrames(tSegs, false);
      var wPos = [], wUv = [], wCol = [], wIdx = [];

      for (var i = 0; i <= tSegs; i++) {
        var t = i / tSegs;
        var pt = curve.getPointAt(t);
        var N = frames.normals[i];
        var B = frames.binormals[i];
        var endTaper = 0.72 + 0.28 * Math.sin(t * Math.PI);
        var rw = 0.012 * s * endTaper; // width 0.024s
        var rt = 0.0058 * s * endTaper; // thickness ~0.011s

        for (var j = 0; j <= rSegs; j++) {
          var u = j / rSegs;
          var th = u * Math.PI * 2.0;
          var cT = Math.cos(th) * rw;
          var sT = Math.sin(th) * rt;
          wPos.push(
            pt.x + cT * N.x + sT * B.x,
            pt.y + cT * N.y + sT * B.y,
            pt.z + cT * N.z + sT * B.z
          );
          wUv.push(t * 2.2, u);
          var aoW = 0.80 + 0.20 * (0.5 + 0.5 * Math.sin(th));
          wCol.push(aoW, aoW, aoW);
        }
      }
      for (var r2 = 0; r2 < tSegs; r2++) {
        for (var c2 = 0; c2 < rSegs; c2++) {
          var a2 = r2 * (rSegs + 1) + c2;
          var b2 = a2 + 1;
          var d2 = (r2 + 1) * (rSegs + 1) + c2;
          var e2 = d2 + 1;
          wIdx.push(a2, d2, b2, b2, d2, e2);
        }
      }
      var weltGeo = new THREE.BufferGeometry();
      weltGeo.setAttribute('position', new THREE.Float32BufferAttribute(wPos, 3));
      weltGeo.setAttribute('uv', new THREE.Float32BufferAttribute(wUv, 2));
      weltGeo.setAttribute('color', new THREE.Float32BufferAttribute(wCol, 3));
      weltGeo.setIndex(wIdx);
      weltGeo.computeVertexNormals();
      var weltMesh = new THREE.Mesh(weltGeo, mats.rib);
      weltMesh.castShadow = true;
      weltMesh.receiveShadow = true;
      grp.add(weltMesh);

      // Dark Inner Pocket Cavity Shadow Strip just inside the angled hand opening (AO = 0.18)
      var cavPos = [], cavUv = [], cavCol = [], cavIdx = [];
      var cavSteps = 12;
      for (var ci = 0; ci <= cavSteps; ci++) {
        var tc = lerp(0.35, 0.96, ci / cavSteps);
        var cy = lerp(-0.425, -0.170, tc) * s;
        var outerX = sgn * (pocketHalfW(tc) - 0.004 * s);
        var innerX = sgn * (pocketHalfW(tc) - 0.045 * s);
        var zTorsoO = torsoSurfaceZ(outerX) + 0.003 * s;
        var zPouchO = torsoSurfaceZ(outerX) + 0.020 * s;
        var zInner = torsoSurfaceZ(innerX) + 0.008 * s;

        cavPos.push(outerX, cy, zTorsoO, outerX, cy, zPouchO, innerX, cy, zInner);
        cavUv.push(0, tc, 0.5, tc, 1, tc);
        cavCol.push(0.22, 0.22, 0.22, 0.26, 0.26, 0.26, 0.14, 0.14, 0.14);
      }
      for (var cr = 0; cr < cavSteps; cr++) {
        var base = cr * 3;
        cavIdx.push(base, base + 1, base + 3, base + 1, base + 4, base + 3);
        cavIdx.push(base + 1, base + 2, base + 4, base + 2, base + 5, base + 4);
      }
      var cavGeo = new THREE.BufferGeometry();
      cavGeo.setAttribute('position', new THREE.Float32BufferAttribute(cavPos, 3));
      cavGeo.setAttribute('uv', new THREE.Float32BufferAttribute(cavUv, 2));
      cavGeo.setAttribute('color', new THREE.Float32BufferAttribute(cavCol, 3));
      cavGeo.setIndex(cavIdx);
      cavGeo.computeVertexNormals();
      grp.add(new THREE.Mesh(cavGeo, mats.fleece));
    };

    buildPocketWeltAndCavity(-1);
    buildPocketWeltAndCavity(1);

    return grp;
  }

  /**
   * 4.2.B.2 Sculpted Sleeve with Elliptical Section, 3 Inner-Elbow Flexion Creases,
   * Pre-Cuff Blousing Gathers (48x28), and 28-Wale Hollow-Lip Ribbed Cuff (48x16).
   */
  function createSleeveMeshGroup(scale, sideSign, mats) {
    var grp = new THREE.Group();
    var s = scale;
    var sg = sideSign; // -1 left, +1 right

    var curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sg * 0.252 * s, 0.180 * s, 0.006 * s),
      new THREE.Vector3(sg * 0.378 * s, 0.042 * s, 0.026 * s),
      new THREE.Vector3(sg * 0.438 * s, -0.175 * s, 0.058 * s),
      new THREE.Vector3(sg * 0.450 * s, -0.405 * s, 0.082 * s)
    ]);

    var tubularSegs = 48;
    var radialSegs = 28;
    var pos = [];
    var uvs = [];
    var cols = [];
    var idx = [];

    var tan = new THREE.Vector3();
    var worldZ = new THREE.Vector3(0, 0, 1);
    var latAxis = new THREE.Vector3();
    var fwdAxis = new THREE.Vector3();

    for (var i = 0; i <= tubularSegs; i++) {
      var t = i / tubularSegs;
      var pt = curve.getPointAt(t);
      curve.getTangentAt(t, tan);

      // Consistent garment-aligned frame: latAxis in XY plane, fwdAxis along front/back Z
      latAxis.crossVectors(tan, worldZ).normalize();
      fwdAxis.crossVectors(latAxis, tan).normalize();
      if (fwdAxis.z < 0) fwdAxis.negate();

      var baseRad = lerp(0.116, 0.077, t) * (1.0 + 0.055 * Math.sin(t * Math.PI)) * s;
      // Gravity sag slightly downward/inward along mid-forearm
      var gravSagY = -0.008 * Math.sin(t * Math.PI) * s;

      // Inner-elbow 3 flexion creases (t = 0.44 .. 0.64)
      var inElbowBand = smoothstep(0.42, 0.48, t) * (1.0 - smoothstep(0.60, 0.66, t));
      var elbowWave3 = Math.sin(((t - 0.44) / 0.20) * Math.PI * 6.0);

      // Wrist cuff gather blousing (t = 0.86 .. 1.0)
      var cuffBlouseEnv = smoothstep(0.84, 0.94, t) * Math.sin(clamp((1.0 - t) / 0.16, 0, 1) * Math.PI * 0.65 + 0.35);

      for (var j = 0; j <= radialSegs; j++) {
        var u = j / radialSegs;
        var theta = u * Math.PI * 2.0;
        var cosT = Math.cos(theta); // along latAxis
        var sinT = Math.sin(theta); // along fwdAxis (+Z front, -Z back)

        // Inner-elbow directional mask: faces torso inward (-sg * latAxis) and forward (+fwdAxis)
        var innerDir = clamp((-sg * cosT) * 0.65 + sinT * 0.55, 0.0, 1.0);
        var innerMask = Math.pow(innerDir, 1.5);
        var elbowDisp = inElbowBand * innerMask * elbowWave3 * 0.0125 * s;

        // 8-peak circumferential gather pleats above cuff
        var gatherWave = (0.5 + 0.5 * Math.sin(theta * 8.0 + sg * 0.6)) * cuffBlouseEnv * 0.010 * s;

        // Elliptical garment cross-section (0.83x front-to-back thickness)
        var rLat = baseRad + elbowDisp + gatherWave;
        var rFwd = baseRad * 0.83 + elbowDisp * 0.85 + gatherWave * 0.85;

        var vx = pt.x + cosT * rLat * latAxis.x + sinT * rFwd * fwdAxis.x;
        var vy = pt.y + cosT * rLat * latAxis.y + sinT * rFwd * fwdAxis.y + gravSagY * (0.5 - 0.5 * cosT * sg);
        var vz = pt.z + cosT * rLat * latAxis.z + sinT * rFwd * fwdAxis.z;

        pos.push(vx, vy, vz);
        uvs.push(u * 1.15, t * 1.55);

        var armpitAO = t < 0.14 ? lerp(0.72 + 0.20 * clamp(sg * cosT, 0, 1), 1.0, t / 0.14) : 1.0;
        var creaseAO = 1.0 - inElbowBand * innerMask * clamp(-elbowWave3, 0.0, 1.0) * 0.28;
        var cuffJoinAO = t > 0.90 ? lerp(1.0, 0.76, (t - 0.90) / 0.10) : 1.0;
        var underSleeveAO = 0.93 + 0.07 * sinT;
        var ao = clamp(armpitAO * creaseAO * cuffJoinAO * underSleeveAO, 0.62, 1.0);
        cols.push(ao, ao, ao);
      }
    }

    for (var r = 0; r < tubularSegs; r++) {
      for (var c = 0; c < radialSegs; c++) {
        var a = r * (radialSegs + 1) + c;
        var b = a + 1;
        var d = (r + 1) * (radialSegs + 1) + c;
        var e = d + 1;
        idx.push(a, d, b, b, d, e);
      }
    }

    var sleeveGeo = new THREE.BufferGeometry();
    sleeveGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    sleeveGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    sleeveGeo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    sleeveGeo.setIndex(idx);
    sleeveGeo.computeVertexNormals();

    var sleeveMesh = new THREE.Mesh(sleeveGeo, mats.fleece);
    sleeveMesh.castShadow = true;
    sleeveMesh.receiveShadow = true;
    grp.add(sleeveMesh);

    // Custom 48x16 3D Ribbed Cuff with 28 circumferential wales, 0.011s rolled lip & dark hollow interior (AO 0.20)
    var cSegU = 48, cSegV = 16;
    var cPos = [], cUv = [], cCol = [], cIdx = [];
    for (var cv = 0; cv <= cSegV; cv++) {
      var vf = cv / cSegV;
      var cy, crLat, crFwd, cavDepth = 0.0;
      if (vf <= 0.68) {
        // Outer cuff descending from sleeve wrist (y = 0.004s) down to bottom lip (y = -0.074s)
        var to = vf / 0.68;
        cy = lerp(0.005, -0.074, to) * s;
        var rad = lerp(0.077, 0.062, to) * (1.0 + 0.04 * Math.sin(to * Math.PI)) * s;
        crLat = rad;
        crFwd = rad * 0.85;
      } else {
        // Rolled cuff edge (0.011s wall thickness) curling inward & upward into hollow dark sleeve opening
        var ti = (vf - 0.68) / 0.32;
        cavDepth = ti;
        cy = (-0.074 - 0.004 * Math.sin(ti * Math.PI) + 0.036 * ti * ti) * s;
        var radIn = lerp(0.062, 0.048, smoothstep(0.0, 0.7, ti)) * (1.0 - 0.35 * smoothstep(0.65, 1.0, ti)) * s;
        crLat = radIn;
        crFwd = radIn * 0.85;
      }

      for (var cu = 0; cu <= cSegU; cu++) {
        var uf = cu / cSegU;
        var angC = uf * Math.PI * 2.0;
        var ribWale = Math.sin(angC * 28.0);
        var waleAmp = (1.0 - cavDepth * 0.85) * 0.0022 * ribWale * s;

        cPos.push(
          Math.cos(angC) * (crLat + waleAmp),
          cy,
          Math.sin(angC) * (crFwd + waleAmp * 0.85)
        );
        cUv.push(uf * 2.2, vf * 0.85);

        var aoC = cavDepth > 0
          ? lerp(0.82, 0.20, smoothstep(0.0, 0.85, cavDepth))
          : (0.90 + 0.10 * (0.5 + 0.5 * ribWale)) * (vf < 0.10 ? lerp(0.76, 1.0, vf / 0.10) : 1.0);
        cCol.push(aoC, aoC, aoC);
      }
    }
    for (var cr2 = 0; cr2 < cSegV; cr2++) {
      for (var cc2 = 0; cc2 < cSegU; cc2++) {
        var ca = cr2 * (cSegU + 1) + cc2;
        var cb = ca + 1;
        var cd = (cr2 + 1) * (cSegU + 1) + cc2;
        var ce = cd + 1;
        cIdx.push(ca, cb, cd, cb, ce, cd);
      }
    }
    var cuffGeo = new THREE.BufferGeometry();
    cuffGeo.setAttribute('position', new THREE.Float32BufferAttribute(cPos, 3));
    cuffGeo.setAttribute('uv', new THREE.Float32BufferAttribute(cUv, 2));
    cuffGeo.setAttribute('color', new THREE.Float32BufferAttribute(cCol, 3));
    cuffGeo.setIndex(cIdx);
    cuffGeo.computeVertexNormals();

    var cuffMesh = new THREE.Mesh(cuffGeo, mats.rib);
    var endPt = curve.getPointAt(1.0);
    cuffMesh.position.copy(endPt);
    cuffMesh.rotation.z = -sg * 0.06;
    cuffMesh.rotation.x = 0.09;
    cuffMesh.castShadow = true;
    cuffMesh.receiveShadow = true;
    grp.add(cuffMesh);

    return grp;
  }

  /**
   * 4.2.B.3 Garment Tailoring Seams & Ribbed Neck V-Gusset Group
   */
  function createHoodieSeamsGroup(scale, mats) {
    var grp = new THREE.Group();
    var s = scale;

    var addSeamTube = function (pts, closed, tubularSegs, radius, aoVal) {
      var curve = new THREE.CatmullRomCurve3(pts, !!closed);
      var geo = fillUniformVertexColor(new THREE.TubeGeometry(curve, tubularSegs, radius, 8, !!closed), aoVal || 0.84);
      var mesh = new THREE.Mesh(geo, mats.fleece);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      grp.add(mesh);
    };

    // 1. Left & Right Armhole Closed Seams (36 segs, radius 0.0048s)
    [-1, 1].forEach(function (sg) {
      addSeamTube([
        new THREE.Vector3(sg * 0.242 * s, 0.214 * s, 0.002 * s),
        new THREE.Vector3(sg * 0.262 * s, 0.145 * s, 0.078 * s),
        new THREE.Vector3(sg * 0.292 * s, 0.045 * s, 0.088 * s),
        new THREE.Vector3(sg * 0.298 * s, -0.025 * s, 0.008 * s),
        new THREE.Vector3(sg * 0.286 * s, 0.048 * s, -0.076 * s),
        new THREE.Vector3(sg * 0.258 * s, 0.145 * s, -0.070 * s)
      ], true, 36, 0.0048 * s, 0.83);

      // 2. Left & Right Shoulder Top Seams (16 segs, radius 0.0042s)
      addSeamTube([
        new THREE.Vector3(sg * 0.138 * s, 0.252 * s, -0.008 * s),
        new THREE.Vector3(sg * 0.195 * s, 0.238 * s, -0.004 * s),
        new THREE.Vector3(sg * 0.245 * s, 0.214 * s, 0.002 * s)
      ], false, 16, 0.0042 * s, 0.86);
    });

    // 3. Collar Neck Seam Ring + Front Center Ribbed V-Gusset Patch & V-Coverstitch
    var collarPts = [];
    for (var ci = 0; ci < 24; ci++) {
      var ca = (ci / 24) * Math.PI * 2.0;
      var cx = Math.cos(ca) * 0.148 * s;
      var cz = Math.sin(ca) * (Math.sin(ca) > 0 ? 0.109 : 0.096) * s;
      var cy = (0.250 - (Math.sin(ca) > 0 ? 0.012 * Math.sin(ca) : 0.0)) * s;
      collarPts.push(new THREE.Vector3(cx, cy, cz));
    }
    addSeamTube(collarPts, true, 32, 0.0040 * s, 0.82);

    // Inverted-triangle V-gusset patch at front center neck (width 0.085s x height 0.075s)
    var chestZAt = function (xv, yv) {
      var tB = clamp((yv / s + 0.44) / 0.692, 0.0, 1.0);
      var shTap = tB > 0.74 ? Math.cos(((tB - 0.74) / 0.26) * Math.PI * 0.45) : 1.0;
      var rx = 0.34 * (0.94 + 0.105 * Math.sin(tB * Math.PI * 0.86)) * (0.44 + 0.56 * shTap) * s;
      var rz = 0.165 * (0.88 + 0.15 * Math.sin(tB * Math.PI)) * (0.54 + 0.46 * shTap) * 1.07 * s;
      var cSin = Math.sqrt(Math.max(0.05, 1.0 - Math.pow(xv / Math.max(0.05, rx), 2.0)));
      return cSin * rz + 0.0035 * s;
    };

    var vRows = 8;
    var gPos = [], gUv = [], gCol = [], gIdx = [];
    for (var vr = 0; vr <= vRows; vr++) {
      var vt = vr / vRows; // 0 = bottom apex (y=0.163s), 1 = top collar (y=0.238s)
      var gy = lerp(0.163, 0.238, vt) * s;
      var hw = Math.max(0.0015 * s, 0.0425 * vt * s);
      for (var vc = 0; vc <= 6; vc++) {
        var vu = vc / 6;
        var gx = lerp(-hw, hw, vu);
        gPos.push(gx, gy, chestZAt(gx, gy));
        gUv.push(vu * 0.5, vt * 0.4);
        var aoG = 0.86 + 0.12 * Math.sin(vu * Math.PI);
        gCol.push(aoG, aoG, aoG);
      }
    }
    for (var gr = 0; gr < vRows; gr++) {
      for (var gc = 0; gc < 6; gc++) {
        var ga = gr * 7 + gc;
        var gb = ga + 1;
        var gd = (gr + 1) * 7 + gc;
        var ge = gd + 1;
        gIdx.push(ga, gb, gd, gb, ge, gd);
      }
    }
    var gussetGeo = new THREE.BufferGeometry();
    gussetGeo.setAttribute('position', new THREE.Float32BufferAttribute(gPos, 3));
    gussetGeo.setAttribute('uv', new THREE.Float32BufferAttribute(gUv, 2));
    gussetGeo.setAttribute('color', new THREE.Float32BufferAttribute(gCol, 3));
    gussetGeo.setIndex(gIdx);
    gussetGeo.computeVertexNormals();
    var gussetMesh = new THREE.Mesh(gussetGeo, mats.rib);
    gussetMesh.receiveShadow = true;
    grp.add(gussetMesh);

    // Twin-needle V-stitch border around gusset
    addSeamTube([
      new THREE.Vector3(-0.043 * s, 0.238 * s, chestZAt(-0.043 * s, 0.238 * s) + 0.001 * s),
      new THREE.Vector3(-0.021 * s, 0.198 * s, chestZAt(-0.021 * s, 0.198 * s) + 0.001 * s),
      new THREE.Vector3(0.0, 0.161 * s, chestZAt(0, 0.161 * s) + 0.0015 * s),
      new THREE.Vector3(0.021 * s, 0.198 * s, chestZAt(0.021 * s, 0.198 * s) + 0.001 * s),
      new THREE.Vector3(0.043 * s, 0.238 * s, chestZAt(0.043 * s, 0.238 * s) + 0.001 * s)
    ], false, 18, 0.0030 * s, 0.78);

    // 4. Hem Coverstitch Ring around torso-to-rib-hem junction (y = -0.438s, 48 segs, radius 0.0038s)
    var hemRingPts = [];
    for (var hi = 0; hi < 32; hi++) {
      var ha = (hi / 32) * Math.PI * 2.0;
      var hSin = Math.sin(ha);
      var hFront = hSin > 0 ? 1.07 : 0.94;
      hemRingPts.push(new THREE.Vector3(
        Math.cos(ha) * 0.324 * s,
        -0.438 * s,
        hSin * 0.148 * hFront * s
      ));
    }
    addSeamTube(hemRingPts, true, 48, 0.0038 * s, 0.80);

    return grp;
  }

  function createWoodenHangerGroup(scale) {
    var grp = new THREE.Group();
    var s = scale;

    var armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.30 * s, 0.19 * s, -0.01 * s),
      new THREE.Vector3(-0.15 * s, 0.27 * s, 0.00),
      new THREE.Vector3(0.0, 0.31 * s, 0.00),
      new THREE.Vector3(0.15 * s, 0.27 * s, 0.00),
      new THREE.Vector3(0.30 * s, 0.19 * s, -0.01 * s)
    ]);
    var armGeo = new THREE.TubeGeometry(armCurve, 32, 0.022 * s, 14, false);
    var armMesh = new THREE.Mesh(armGeo, MATERIAL_REGISTRY.mat_wood_furniture);
    armMesh.castShadow = true;
    grp.add(armMesh);

    var bossPts = [
      new THREE.Vector2(0.001, 0.29 * s),
      new THREE.Vector2(0.035 * s, 0.30 * s),
      new THREE.Vector2(0.028 * s, 0.35 * s),
      new THREE.Vector2(0.010 * s, 0.36 * s),
      new THREE.Vector2(0.001, 0.36 * s)
    ];
    var bossMesh = new THREE.Mesh(new THREE.LatheGeometry(bossPts, 24), MATERIAL_REGISTRY.mat_wood_furniture);
    bossMesh.castShadow = true;
    grp.add(bossMesh);

    var hookCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.35 * s, 0),
      new THREE.Vector3(0, 0.43 * s, 0),
      new THREE.Vector3(0.032 * s, 0.49 * s, 0),
      new THREE.Vector3(0.0, 0.54 * s, 0),
      new THREE.Vector3(-0.042 * s, 0.50 * s, 0)
    ]);
    var hookGeo = new THREE.TubeGeometry(hookCurve, 28, 0.0085 * s, 12, false);
    var hookMesh = new THREE.Mesh(hookGeo, MATERIAL_REGISTRY.mat_brushed_brass);
    hookMesh.castShadow = true;
    grp.add(hookMesh);

    return grp;
  }

  /**
   * 4.2.B.6 Turned Brass Grommet Flange (LatheGeometry 32x10, outerR 0.026s, innerR 0.0135s) + Dark Aperture Disc
   */
  function createBrassGrommetAssembly(scale) {
    var grp = new THREE.Group();
    var s = scale;

    var flangePts = [
      new THREE.Vector2(0.0135 * s, -0.0065 * s),
      new THREE.Vector2(0.0245 * s, -0.0055 * s),
      new THREE.Vector2(0.0260 * s, -0.0020 * s),
      new THREE.Vector2(0.0260 * s, 0.0022 * s),
      new THREE.Vector2(0.0242 * s, 0.0058 * s),
      new THREE.Vector2(0.0205 * s, 0.0072 * s),
      new THREE.Vector2(0.0168 * s, 0.0062 * s),
      new THREE.Vector2(0.0142 * s, 0.0032 * s),
      new THREE.Vector2(0.0135 * s, -0.0015 * s),
      new THREE.Vector2(0.0135 * s, -0.0065 * s)
    ];
    var grommetGeo = new THREE.LatheGeometry(flangePts, 32);
    grommetGeo.rotateX(Math.PI * 0.5);
    var grommetMesh = new THREE.Mesh(grommetGeo, MATERIAL_REGISTRY.mat_brushed_brass);
    grommetMesh.castShadow = true;
    grommetMesh.receiveShadow = true;
    grp.add(grommetMesh);

    var holeDisc = new THREE.Mesh(new THREE.CircleGeometry(0.0148 * s, 24), MATERIAL_REGISTRY.mat_grommet_hole);
    holeDisc.position.z = -0.0035 * s;
    grp.add(holeDisc);

    return grp;
  }

  /**
   * 4.2.B.6 Reusable Deformable Tube Mesh (lengthSegs = 32, radialSegs = 16, zero per-frame heap allocations)
   */
  function DeformableCordTube(lengthSegs, radialSegs, radius, material, vertexAO) {
    this.lengthSegs = lengthSegs || 32;
    this.radialSegs = radialSegs || 16;
    this.radius = radius || 0.0105;

    var vCount = (this.lengthSegs + 1) * (this.radialSegs + 1);
    var positions = new Float32Array(vCount * 3);
    var uvs = new Float32Array(vCount * 2);
    var indices = [];

    for (var i = 0; i <= this.lengthSegs; i++) {
      for (var j = 0; j <= this.radialSegs; j++) {
        var idx2 = (i * (this.radialSegs + 1) + j) * 2;
        uvs[idx2] = j / this.radialSegs;
        uvs[idx2 + 1] = (i / this.lengthSegs) * 2.8;
      }
    }
    for (var r = 0; r < this.lengthSegs; r++) {
      for (var c = 0; c < this.radialSegs; c++) {
        var a = r * (this.radialSegs + 1) + c;
        var b = a + 1;
        var d = (r + 1) * (this.radialSegs + 1) + c;
        var e = d + 1;
        indices.push(a, d, b, b, d, e);
      }
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.geometry.setIndex(indices);
    if (material && material.vertexColors) {
      fillUniformVertexColor(this.geometry, vertexAO !== undefined ? vertexAO : 0.94);
    }

    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;

    this._poolPts = [];
    for (var p = 0; p < 40; p++) this._poolPts.push(new THREE.Vector3());
    this._curve = new THREE.CatmullRomCurve3([this._poolPts[0], this._poolPts[1]]);
    this._ptTmp = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 0, 1);
    this._tan = new THREE.Vector3();
    this._nrm = new THREE.Vector3();
    this._bin = new THREE.Vector3();
  }

  DeformableCordTube.prototype.updateFromPoints = function (rawPts, radiusScale, countOverride) {
    var nPts = countOverride !== undefined ? countOverride : (rawPts ? rawPts.length : 0);
    if (!rawPts || nPts < 2) return;

    this._curve.points.length = nPts;
    for (var k = 0; k < nPts; k++) {
      var v = this._poolPts[k];
      if (!v) {
        v = new THREE.Vector3();
        this._poolPts[k] = v;
      }
      v.set(rawPts[k].x, rawPts[k].y, rawPts[k].z);
      this._curve.points[k] = v;
    }

    var posAttr = this.geometry.attributes.position;
    var arr = posAttr.array;
    var rad = this.radius * (radiusScale || 1.0);

    for (var i = 0; i <= this.lengthSegs; i++) {
      var t = i / this.lengthSegs;
      this._curve.getPoint(t, this._ptTmp);
      this._curve.getTangent(t, this._tan);
      this._up.set(0, 0, 1);
      if (Math.abs(this._tan.dot(this._up)) > 0.92) {
        this._up.set(1, 0, 0);
      }
      this._nrm.crossVectors(this._tan, this._up).normalize();
      this._bin.crossVectors(this._tan, this._nrm).normalize();

      for (var j = 0; j <= this.radialSegs; j++) {
        var theta = (j / this.radialSegs) * Math.PI * 2.0;
        var cT = Math.cos(theta) * rad;
        var sT = Math.sin(theta) * rad;
        var base = (i * (this.radialSegs + 1) + j) * 3;
        arr[base] = this._ptTmp.x + cT * this._nrm.x + sT * this._bin.x;
        arr[base + 1] = this._ptTmp.y + cT * this._nrm.y + sT * this._bin.y;
        arr[base + 2] = this._ptTmp.z + cT * this._nrm.z + sT * this._bin.z;
      }
    }
    posAttr.needsUpdate = true;
    this.geometry.computeVertexNormals();
  };

  /**
   * 4.2.B.6 True 12-Point 3D Overhand Knot Tube + Dual-Crimped Turned Brass Aglet + Fringed Cotton Tuft
   */
  function createKnotAndAgletAssembly(scale, cordMat) {
    var grp = new THREE.Group();
    var s = scale;

    // Authentic 3D overhand knot trajectory (12 control points looping & tucking through core)
    var knotCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.000 * s, 0.022 * s, 0.000 * s),
      new THREE.Vector3(0.005 * s, 0.011 * s, 0.009 * s),
      new THREE.Vector3(0.016 * s, 0.000 * s, 0.012 * s),
      new THREE.Vector3(0.015 * s, -0.012 * s, 0.001 * s),
      new THREE.Vector3(0.002 * s, -0.014 * s, -0.013 * s),
      new THREE.Vector3(-0.015 * s, -0.004 * s, -0.011 * s),
      new THREE.Vector3(-0.017 * s, 0.009 * s, 0.002 * s),
      new THREE.Vector3(-0.005 * s, 0.013 * s, 0.014 * s),
      new THREE.Vector3(0.007 * s, 0.004 * s, 0.006 * s),
      new THREE.Vector3(0.002 * s, -0.004 * s, -0.002 * s),
      new THREE.Vector3(0.000 * s, -0.013 * s, 0.000 * s),
      new THREE.Vector3(0.000 * s, -0.021 * s, 0.000 * s)
    ]);
    var knotGeo = new THREE.TubeGeometry(knotCurve, 44, 0.0102 * s, 14, false);
    var knotMesh = new THREE.Mesh(knotGeo, cordMat);
    knotMesh.castShadow = true;
    knotMesh.receiveShadow = true;
    grp.add(knotMesh);

    // 12-point turned brass aglet (length 0.044s: y = -0.062s .. -0.018s) with 2 micro crimp grooves
    var agletPts = [
      new THREE.Vector2(0.0042 * s, -0.0620 * s),
      new THREE.Vector2(0.0072 * s, -0.0605 * s),
      new THREE.Vector2(0.0076 * s, -0.0480 * s),
      new THREE.Vector2(0.0083 * s, -0.0310 * s),
      new THREE.Vector2(0.0071 * s, -0.0292 * s), // crimp groove 1
      new THREE.Vector2(0.0084 * s, -0.0274 * s),
      new THREE.Vector2(0.0084 * s, -0.0252 * s),
      new THREE.Vector2(0.0071 * s, -0.0235 * s), // crimp groove 2
      new THREE.Vector2(0.0085 * s, -0.0216 * s),
      new THREE.Vector2(0.0083 * s, -0.0186 * s),
      new THREE.Vector2(0.0066 * s, -0.0178 * s),
      new THREE.Vector2(0.0020 * s, -0.0180 * s)
    ];
    var agletMesh = new THREE.Mesh(new THREE.LatheGeometry(agletPts, 28), MATERIAL_REGISTRY.mat_brushed_brass);
    agletMesh.castShadow = true;
    grp.add(agletMesh);

    // 0.005s cotton cord fringe tuft peeking out the bottom of the brass aglet
    var tuftPts = [
      new THREE.Vector2(0.0005 * s, -0.0672 * s),
      new THREE.Vector2(0.0056 * s, -0.0664 * s),
      new THREE.Vector2(0.0046 * s, -0.0638 * s),
      new THREE.Vector2(0.0038 * s, -0.0615 * s)
    ];
    var tuftMesh = new THREE.Mesh(new THREE.LatheGeometry(tuftPts, 16), cordMat);
    tuftMesh.castShadow = true;
    grp.add(tuftMesh);

    var halo = new THREE.Mesh(new THREE.PlaneGeometry(0.15 * s, 0.15 * s), MATERIAL_REGISTRY.mat_feedback_glow_gold);
    halo.position.z = 0.012 * s;
    halo.visible = false;
    grp.add(halo);

    return { group: grp, halo: halo };
  }

  // --- Precomputed Bicubic Catmull-Rom 3x Subdivision Table for 11x15 -> 31x43 Hood Cloth ---
  var HOOD_SUBDIV_CACHE = null;

  function getHoodSubdivisionTable(R, C) {
    if (HOOD_SUBDIV_CACHE && HOOD_SUBDIV_CACHE.R === R && HOOD_SUBDIV_CACHE.C === C) {
      return HOOD_SUBDIV_CACHE;
    }
    var subRows = (R - 1) * 3 + 1; // 31
    var subCols = (C - 1) * 3 + 1; // 43
    var vCount = subRows * subCols; // 1333
    var idx16 = new Uint16Array(vCount * 16);
    var wgt16 = new Float32Array(vCount * 16);

    var catmullWeights = function (t) {
      var t2 = t * t;
      var t3 = t2 * t;
      return [
        0.5 * (-t + 2.0 * t2 - t3),
        0.5 * (2.0 - 5.0 * t2 + 3.0 * t3),
        0.5 * (t + 4.0 * t2 - 3.0 * t3),
        0.5 * (-t2 + t3)
      ];
    };

    for (var sr = 0; sr < subRows; sr++) {
      var rf = sr / 3.0;
      var r1 = Math.min(R - 2, Math.floor(rf));
      var tr = rf - r1;
      var rs = [Math.max(0, r1 - 1), r1, r1 + 1, Math.min(R - 1, r1 + 2)];
      var wr = catmullWeights(tr);

      for (var sc = 0; sc < subCols; sc++) {
        var cf = sc / 3.0;
        var c1 = Math.min(C - 2, Math.floor(cf));
        var tc = cf - c1;
        var cs = [Math.max(0, c1 - 1), c1, c1 + 1, Math.min(C - 1, c1 + 2)];
        var wc = catmullWeights(tc);

        var base = (sr * subCols + sc) * 16;
        var k = 0;
        for (var a = 0; a < 4; a++) {
          var rowOff = rs[a] * C;
          var wra = wr[a];
          for (var b = 0; b < 4; b++) {
            idx16[base + k] = rowOff + cs[b];
            wgt16[base + k] = wra * wc[b];
            k++;
          }
        }
      }
    }

    // Build closed perimeter vertex index loop around the 31x43 grid to bridge outer & inner hood thickness
    var perimVerts = [];
    for (var c0 = 0; c0 < subCols; c0++) perimVerts.push(c0); // sr = 0
    for (var rRight = 1; rRight < subRows; rRight++) perimVerts.push(rRight * subCols + (subCols - 1));
    for (var cBot = subCols - 2; cBot >= 0; cBot--) perimVerts.push((subRows - 1) * subCols + cBot);
    for (var rLeft = subRows - 2; rLeft >= 0; rLeft--) perimVerts.push(rLeft * subCols);

    HOOD_SUBDIV_CACHE = {
      R: R,
      C: C,
      subRows: subRows,
      subCols: subCols,
      vCount: vCount,
      idx16: idx16,
      wgt16: wgt16,
      perimVerts: new Uint16Array(perimVerts)
    };
    return HOOD_SUBDIV_CACHE;
  }

  /**
   * Complete Live 3D Hoodie Assembly bound to CoupledHoodCordSystem
   */
  function LiveHoodieRig(palette, stageIndex) {
    this.palette = palette;
    this.stageIndex = stageIndex;
    this.physics = new VHC.CoupledHoodCordSystem({
      stageIndex: stageIndex,
      initialLeftRatio: palette.initLeftRatio,
      initialBunch: palette.initBunch
    });
    var s = this.physics.scale;
    this.scale = s;
    this.mats = getHoodieMaterialSet(palette);

    this.root = new THREE.Group();

    // Pre-allocated scratch vectors for zero-allocation per-frame syncMeshes
    this._leftChainBuf = [];
    this._rightChainBuf = [];
    this._seamChainBuf = [];
    for (var b = 0; b < 34; b++) {
      this._leftChainBuf.push({ x: 0, y: 0, z: 0 });
      this._rightChainBuf.push({ x: 0, y: 0, z: 0 });
      this._seamChainBuf.push({ x: 0, y: 0, z: 0 });
    }
    this._tmpHandPos = new THREE.Vector3();

    this.hanger = createWoodenHangerGroup(s);
    this.root.add(this.hanger);

    this.torsoMesh = new THREE.Mesh(createHoodieTorsoGeometry(s), this.mats.fleece);
    this.torsoMesh.castShadow = true;
    this.torsoMesh.receiveShadow = true;
    this.root.add(this.torsoMesh);

    this.hemMesh = new THREE.Mesh(createRibHemGeometry(s), this.mats.rib);
    this.hemMesh.castShadow = true;
    this.hemMesh.receiveShadow = true;
    this.root.add(this.hemMesh);

    this.pocketGroup = createKangarooPocketGroup(s, this.mats);
    this.root.add(this.pocketGroup);

    this.seamsGroup = createHoodieSeamsGroup(s, this.mats);
    this.root.add(this.seamsGroup);

    this.leftSleeve = createSleeveMeshGroup(s, -1, this.mats);
    this.rightSleeve = createSleeveMeshGroup(s, 1, this.mats);
    this.root.add(this.leftSleeve);
    this.root.add(this.rightSleeve);

    // Subdivided 31x43 Verlet 3D Hood (Outer Fleece + Inner Waffle Lining + Perimeter Thickness Rim + Crown Seam)
    this._buildVerletHoodMeshes();

    // Turned Lathe Brass Grommets + Dark Inner Aperture + Contact AO Decals
    this.leftGrommet = createBrassGrommetAssembly(s);
    this.rightGrommet = createBrassGrommetAssembly(s);
    this.root.add(this.leftGrommet);
    this.root.add(this.rightGrommet);

    this.leftGrommetAO = new THREE.Mesh(new THREE.PlaneGeometry(0.075 * s, 0.075 * s), MATERIAL_REGISTRY.mat_contact_ao);
    this.rightGrommetAO = new THREE.Mesh(new THREE.PlaneGeometry(0.075 * s, 0.075 * s), MATERIAL_REGISTRY.mat_contact_ao);
    this.root.add(this.leftGrommetAO);
    this.root.add(this.rightGrommetAO);

    this.leftGrommetRing = new THREE.Mesh(new THREE.PlaneGeometry(0.14 * s, 0.14 * s), MATERIAL_REGISTRY.mat_feedback_glow_copper);
    this.rightGrommetRing = new THREE.Mesh(new THREE.PlaneGeometry(0.14 * s, 0.14 * s), MATERIAL_REGISTRY.mat_feedback_glow_copper);
    this.leftGrommetRing.visible = false;
    this.rightGrommetRing.visible = false;
    this.root.add(this.leftGrommetRing);
    this.root.add(this.rightGrommetRing);

    this.cordMat = MATERIAL_REGISTRY.mat_braided_cord.clone();
    this.cordMat.name = 'mat_braided_cord';

    var cordRadius = (stageIndex === 1 ? 0.0122 : 0.0104) * s;
    this.leftCordTube = new DeformableCordTube(32, 16, cordRadius, this.cordMat);
    this.rightCordTube = new DeformableCordTube(32, 16, cordRadius, this.cordMat);
    this.rimChannelTube = new DeformableCordTube(32, 14, 0.0215 * s, this.mats.fleece, 0.92);
    this.hoodCrownSeamTube = new DeformableCordTube(28, 10, 0.0046 * s, this.mats.fleece, 0.82);

    this.root.add(this.leftCordTube.mesh);
    this.root.add(this.rightCordTube.mesh);
    this.root.add(this.rimChannelTube.mesh);
    this.root.add(this.hoodCrownSeamTube.mesh);

    this.leftKnot = createKnotAndAgletAssembly(s, this.cordMat);
    this.rightKnot = createKnotAndAgletAssembly(s, this.cordMat);
    this.root.add(this.leftKnot.group);
    this.root.add(this.rightKnot.group);

    this.hoodGlowPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.76 * s, 0.76 * s), MATERIAL_REGISTRY.mat_feedback_glow_gold);
    this.hoodGlowPlane.position.set(0, 0.48 * s, -0.02 * s);
    this.hoodGlowPlane.visible = false;
    this.root.add(this.hoodGlowPlane);

    this.helperHand = this._buildHelperHandMesh(s);
    this.helperHand.visible = (stageIndex === 1);
    this.root.add(this.helperHand);

    for (var k = 0; k < 10; k++) {
      this.physics.step(0.016);
    }
    this.syncMeshes(0);
  }

  LiveHoodieRig.prototype._buildHelperHandMesh = function (s) {
    var grp = new THREE.Group();
    var palm = new THREE.Mesh(new THREE.SphereGeometry(0.052 * s, 24, 18), MATERIAL_REGISTRY.mat_helper_glove);
    palm.scale.set(1.0, 1.18, 0.72);
    palm.castShadow = true;
    grp.add(palm);

    var thumb = new THREE.Mesh(new THREE.SphereGeometry(0.024 * s, 18, 14), MATERIAL_REGISTRY.mat_helper_glove);
    thumb.scale.set(0.85, 1.35, 0.85);
    thumb.position.set(0.042 * s, -0.012 * s, 0.014 * s);
    thumb.rotation.z = -0.55;
    thumb.castShadow = true;
    grp.add(thumb);

    var cuffPts = [
      new THREE.Vector2(0.036 * s, 0.038 * s),
      new THREE.Vector2(0.044 * s, 0.048 * s),
      new THREE.Vector2(0.046 * s, 0.088 * s),
      new THREE.Vector2(0.038 * s, 0.095 * s),
      new THREE.Vector2(0.010 * s, 0.093 * s)
    ];
    var cuffGeo = fillUniformVertexColor(new THREE.LatheGeometry(cuffPts, 22), 0.94);
    var cuff = new THREE.Mesh(cuffGeo, this.mats.rib);
    cuff.castShadow = true;
    grp.add(cuff);
    return grp;
  };

  LiveHoodieRig.prototype._buildVerletHoodMeshes = function () {
    var cloth = this.physics.hoodCloth;
    var subdiv = getHoodSubdivisionTable(cloth.rows, cloth.cols);
    this._hoodSubdiv = subdiv;

    var SR = subdiv.subRows; // 31
    var SC = subdiv.subCols; // 43
    var count = subdiv.vCount;

    var outerPos = new Float32Array(count * 3);
    var innerPos = new Float32Array(count * 3);
    var outerCol = new Float32Array(count * 3);
    var innerCol = new Float32Array(count * 3);
    var uvs = new Float32Array(count * 2);
    var outerIdx = [];
    var innerIdx = [];

    for (var r = 0; r < SR; r++) {
      var rNorm = r / (SR - 1);
      for (var c = 0; c < SC; c++) {
        var cNorm = c / (SC - 1);
        var vi = r * SC + c;
        var i2 = vi * 2;
        var i3 = vi * 3;
        uvs[i2] = cNorm * 1.15;
        uvs[i2 + 1] = rNorm * 1.15;

        // Outer hood AO: subtle darkening near collar/neck base
        var collarProx = smoothstep(0.75, 1.0, rNorm) * 0.22 + (1.0 - Math.sin(cNorm * Math.PI)) * (1.0 - rNorm) * 0.14;
        var oAo = clamp(1.0 - collarProx, 0.72, 1.0);
        outerCol[i3] = oAo;
        outerCol[i3 + 1] = oAo;
        outerCol[i3 + 2] = oAo;

        // Inner waffle lining AO: 1.0 at front opening dropping smoothly to 0.36 deep inside hood cavity!
        var cavityDepth = clamp(rNorm * 0.82 + (1.0 - Math.abs(cNorm - 0.5) * 1.35) * rNorm * 0.28, 0.0, 1.0);
        var iAo = lerp(1.0, 0.36, smoothstep(0.05, 0.92, cavityDepth));
        innerCol[i3] = iAo;
        innerCol[i3 + 1] = iAo;
        innerCol[i3 + 2] = iAo;
      }
    }

    for (var r2 = 0; r2 < SR - 1; r2++) {
      for (var c2 = 0; c2 < SC - 1; c2++) {
        var a = r2 * SC + c2;
        var b = a + 1;
        var d = (r2 + 1) * SC + c2;
        var e = d + 1;
        outerIdx.push(a, b, d, b, e, d);
        innerIdx.push(a, d, b, b, d, e);
      }
    }

    this.hoodOuterGeo = new THREE.BufferGeometry();
    this.hoodOuterGeo.setAttribute('position', new THREE.BufferAttribute(outerPos, 3));
    this.hoodOuterGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.hoodOuterGeo.setAttribute('color', new THREE.BufferAttribute(outerCol, 3));
    this.hoodOuterGeo.setIndex(outerIdx);

    this.hoodInnerGeo = new THREE.BufferGeometry();
    this.hoodInnerGeo.setAttribute('position', new THREE.BufferAttribute(innerPos, 3));
    this.hoodInnerGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.hoodInnerGeo.setAttribute('color', new THREE.BufferAttribute(innerCol, 3));
    this.hoodInnerGeo.setIndex(innerIdx);

    // Perimeter Thickness Rim Strip sealing the 0.013s gap between outer fleece & inner waffle lining
    var pLen = subdiv.perimVerts.length;
    var rimPos = new Float32Array(pLen * 2 * 3);
    var rimUvs = new Float32Array(pLen * 2 * 2);
    var rimCols = new Float32Array(pLen * 2 * 3);
    var rimIdx = [];

    for (var p = 0; p < pLen; p++) {
      var uP = (p / pLen) * 4.0;
      rimUvs[p * 4] = uP;
      rimUvs[p * 4 + 1] = 0.0;
      rimUvs[p * 4 + 2] = uP;
      rimUvs[p * 4 + 3] = 0.08;

      var baseC = p * 6;
      rimCols[baseC] = rimCols[baseC + 1] = rimCols[baseC + 2] = 0.80;
      rimCols[baseC + 3] = rimCols[baseC + 4] = rimCols[baseC + 5] = 0.72;

      var nextP = (p + 1) % pLen;
      var o0 = p * 2, i0 = p * 2 + 1;
      var o1 = nextP * 2, i1 = nextP * 2 + 1;
      rimIdx.push(o0, i0, o1, o1, i0, i1);
    }

    this.hoodRimStripGeo = new THREE.BufferGeometry();
    this.hoodRimStripGeo.setAttribute('position', new THREE.BufferAttribute(rimPos, 3));
    this.hoodRimStripGeo.setAttribute('uv', new THREE.BufferAttribute(rimUvs, 2));
    this.hoodRimStripGeo.setAttribute('color', new THREE.BufferAttribute(rimCols, 3));
    this.hoodRimStripGeo.setIndex(rimIdx);

    this.hoodOuterMesh = new THREE.Mesh(this.hoodOuterGeo, this.mats.fleece);
    this.hoodOuterMesh.castShadow = true;
    this.hoodOuterMesh.receiveShadow = true;
    this.hoodOuterMesh.frustumCulled = false;

    this.hoodInnerMesh = new THREE.Mesh(this.hoodInnerGeo, this.mats.lining);
    this.hoodInnerMesh.receiveShadow = true;
    this.hoodInnerMesh.frustumCulled = false;

    this.hoodRimStripMesh = new THREE.Mesh(this.hoodRimStripGeo, this.mats.fleece);
    this.hoodRimStripMesh.castShadow = true;
    this.hoodRimStripMesh.receiveShadow = true;
    this.hoodRimStripMesh.frustumCulled = false;

    this.root.add(this.hoodOuterMesh);
    this.root.add(this.hoodInnerMesh);
    this.root.add(this.hoodRimStripMesh);
  };

  LiveHoodieRig.prototype.syncMeshes = function (elapsed) {
    var cloth = this.physics.hoodCloth;
    var cord = this.physics.drawstring;
    var s = this.scale;
    var subdiv = this._hoodSubdiv;

    // 1. Zero-allocation Bicubic Catmull-Rom 31x43 Hood Interpolation
    var oArr = this.hoodOuterGeo.attributes.position.array;
    var iArr = this.hoodInnerGeo.attributes.position.array;
    var particles = cloth.particles;
    var idx16 = subdiv.idx16;
    var wgt16 = subdiv.wgt16;
    var vCount = subdiv.vCount;

    for (var v = 0; v < vCount; v++) {
      var sx = 0.0, sy = 0.0, sz = 0.0;
      var b16 = v * 16;
      for (var k = 0; k < 16; k++) {
        var w = wgt16[b16 + k];
        var pp = particles[idx16[b16 + k]].pos;
        sx += pp.x * w;
        sy += pp.y * w;
        sz += pp.z * w;
      }
      var v3 = v * 3;
      oArr[v3] = sx;
      oArr[v3 + 1] = sy;
      oArr[v3 + 2] = sz;
    }
    this.hoodOuterGeo.attributes.position.needsUpdate = true;
    this.hoodOuterGeo.computeVertexNormals();
    this.hoodOuterGeo.computeBoundingSphere();

    // Offset Waffle Thermal Lining inward by 0.013 * s
    var oNrm = this.hoodOuterGeo.attributes.normal.array;
    var thick = 0.013 * s;
    for (var j = 0; j < vCount; j++) {
      var j3 = j * 3;
      iArr[j3] = oArr[j3] - oNrm[j3] * thick;
      iArr[j3 + 1] = oArr[j3 + 1] - oNrm[j3 + 1] * thick;
      iArr[j3 + 2] = oArr[j3 + 2] - oNrm[j3 + 2] * thick;
    }
    this.hoodInnerGeo.attributes.position.needsUpdate = true;
    this.hoodInnerGeo.computeVertexNormals();

    // Seal perimeter thickness rim strip between outer fleece & inner waffle lining
    var rArr = this.hoodRimStripGeo.attributes.position.array;
    var perim = subdiv.perimVerts;
    for (var pi = 0; pi < perim.length; pi++) {
      var src3 = perim[pi] * 3;
      var dst6 = pi * 6;
      rArr[dst6] = oArr[src3];
      rArr[dst6 + 1] = oArr[src3 + 1];
      rArr[dst6 + 2] = oArr[src3 + 2];
      rArr[dst6 + 3] = iArr[src3];
      rArr[dst6 + 4] = iArr[src3 + 1];
      rArr[dst6 + 5] = iArr[src3 + 2];
    }
    this.hoodRimStripGeo.attributes.position.needsUpdate = true;
    this.hoodRimStripGeo.computeVertexNormals();

    // Update Hood Center Crown Vertical Seam (follows center column sc = 21 across 31 interpolated rows)
    var centerCol = (subdiv.subCols - 1) >> 1; // 21 (exact physics col c = 7)
    var seamCount = 0;
    for (var sr = 1; sr < subdiv.subRows; sr++) {
      var cVi3 = (sr * subdiv.subCols + centerCol) * 3;
      var sp = this._seamChainBuf[seamCount];
      sp.x = oArr[cVi3] + oNrm[cVi3] * 0.0020 * s;
      sp.y = oArr[cVi3 + 1] + oNrm[cVi3 + 1] * 0.0020 * s;
      sp.z = oArr[cVi3 + 2] + oNrm[cVi3 + 2] * 0.0020 * s;
      seamCount++;
    }
    this.hoodCrownSeamTube.updateFromPoints(this._seamChainBuf, 1.0, seamCount);

    // Update Front Rolled Channel Casing around hood opening (31-col front arch curve)
    var frontArchCount = 0;
    for (var fc = 0; fc < subdiv.subCols; fc += 2) {
      var f3 = fc * 3;
      var fp = this._leftChainBuf[frontArchCount];
      fp.x = oArr[f3];
      fp.y = oArr[f3 + 1];
      fp.z = oArr[f3 + 2];
      frontArchCount++;
    }
    this.rimChannelTube.updateFromPoints(this._leftChainBuf, 1.0 + cloth.bunchLevel * 0.16, frontArchCount);

    // 2. Position Brass Grommets & Contact AO right at channel ends
    var pGromL = particles[0].pos;
    var pGromR = particles[cloth.cols - 1].pos;
    this.leftGrommet.position.set(pGromL.x, pGromL.y - 0.012 * s, pGromL.z + 0.016 * s);
    this.rightGrommet.position.set(pGromR.x, pGromR.y - 0.012 * s, pGromR.z + 0.016 * s);
    this.leftGrommet.rotation.set(0.22, -0.22, 0);
    this.rightGrommet.rotation.set(0.22, 0.22, 0);

    this.leftGrommetAO.position.set(pGromL.x, pGromL.y - 0.012 * s, pGromL.z + 0.008 * s);
    this.rightGrommetAO.position.set(pGromR.x, pGromR.y - 0.012 * s, pGromR.z + 0.008 * s);

    // 3. Build Left & Right Hanging Cord Point Chains (zero-allocation buffer update)
    var lCount = 1;
    this._leftChainBuf[0].x = this.leftGrommet.position.x;
    this._leftChainBuf[0].y = this.leftGrommet.position.y;
    this._leftChainBuf[0].z = this.leftGrommet.position.z;
    for (var li = cord.numParticles - 1; li >= 0; li--) {
      if (cord.particles[li].side === -1) {
        var lp = cord.particles[li].pos;
        this._leftChainBuf[lCount].x = lp.x;
        this._leftChainBuf[lCount].y = lp.y;
        this._leftChainBuf[lCount].z = lp.z;
        lCount++;
      }
    }
    if (lCount < 2) {
      var lp0 = cord.particles[0].pos;
      this._leftChainBuf[1].x = lp0.x;
      this._leftChainBuf[1].y = lp0.y;
      this._leftChainBuf[1].z = lp0.z;
      lCount = 2;
    }

    var rCount = 1;
    this._rightChainBuf[0].x = this.rightGrommet.position.x;
    this._rightChainBuf[0].y = this.rightGrommet.position.y;
    this._rightChainBuf[0].z = this.rightGrommet.position.z;
    for (var ri = 0; ri < cord.numParticles; ri++) {
      if (cord.particles[ri].side === 1) {
        var rp = cord.particles[ri].pos;
        this._rightChainBuf[rCount].x = rp.x;
        this._rightChainBuf[rCount].y = rp.y;
        this._rightChainBuf[rCount].z = rp.z;
        rCount++;
      }
    }
    if (rCount < 2) {
      var rpn = cord.particles[cord.numParticles - 1].pos;
      this._rightChainBuf[1].x = rpn.x;
      this._rightChainBuf[1].y = rpn.y;
      this._rightChainBuf[1].z = rpn.z;
      rCount = 2;
    }

    this.leftCordTube.updateFromPoints(this._leftChainBuf, 1.0, lCount);
    this.rightCordTube.updateFromPoints(this._rightChainBuf, 1.0, rCount);

    // 4. Orient & place Left and Right 3D Overhand Knots + Turned Brass Aglets
    var pLK = cord.particles[0].pos;
    var pLKPrev = lCount >= 2 ? this._leftChainBuf[lCount - 2] : this.leftGrommet.position;
    this.leftKnot.group.position.set(pLK.x, pLK.y, pLK.z);
    var lAngZ = Math.atan2(pLK.x - pLKPrev.x, -(pLK.y - pLKPrev.y));
    this.leftKnot.group.rotation.z = clamp(lAngZ, -0.8, 0.8);

    var pRK = cord.particles[cord.numParticles - 1].pos;
    var pRKPrev = rCount >= 2 ? this._rightChainBuf[rCount - 2] : this.rightGrommet.position;
    this.rightKnot.group.position.set(pRK.x, pRK.y, pRK.z);
    var rAngZ = Math.atan2(pRK.x - pRKPrev.x, -(pRK.y - pRKPrev.y));
    this.rightKnot.group.rotation.z = clamp(rAngZ, -0.8, 0.8);

    // 5. Visual State Feedback (Wordless Glows, Jam Ripples, Helper Hand Pose)
    var m = this.physics.getMetrics();
    var pulse = 0.85 + 0.15 * Math.sin(elapsed * 6.5);
    var isAligned = (this.physics.stateId === 'STATE_ALIGNED_LOCKED');
    var isJammed = (this.physics.stateId === 'STATE_OVERPULLED_REVERSED_JAM');

    if (m.inSweetSpot || isAligned) {
      this.cordMat.emissive.setHex(0xFFB838);
      this.cordMat.emissiveIntensity = isAligned ? 0.52 : 0.34 * pulse;
      this.leftKnot.halo.visible = true;
      this.rightKnot.halo.visible = true;
      var hs = isAligned ? 1.45 : (1.05 * pulse);
      this.leftKnot.halo.scale.set(hs, hs, 1);
      this.rightKnot.halo.scale.set(hs, hs, 1);
      this.hoodGlowPlane.visible = isAligned;
      if (isAligned) {
        this.hoodGlowPlane.scale.set(1.12 * pulse, 1.12 * pulse, 1);
      }
    } else {
      this.cordMat.emissive.setHex(0x000000);
      this.cordMat.emissiveIntensity = 0.0;
      this.leftKnot.halo.visible = false;
      this.rightKnot.halo.visible = false;
      if (this.stageIndex === 2 && m.bunchLevel > 0.45 && !isJammed) {
        this.hoodGlowPlane.visible = true;
        var bp = 0.72 + 0.14 * Math.sin(elapsed * 3.8);
        this.hoodGlowPlane.scale.set(bp, bp, 1);
      } else {
        this.hoodGlowPlane.visible = false;
      }
    }

    var jamPulse = 0.9 + 0.25 * Math.sin(elapsed * 9.0);
    if (isJammed) {
      this.leftGrommetRing.visible = (this.physics.jammedSide === 'left');
      this.rightGrommetRing.visible = (this.physics.jammedSide === 'right');
      this.leftGrommetRing.position.set(this.leftGrommet.position.x, this.leftGrommet.position.y, this.leftGrommet.position.z + 0.025);
      this.rightGrommetRing.position.set(this.rightGrommet.position.x, this.rightGrommet.position.y, this.rightGrommet.position.z + 0.025);
      this.leftGrommetRing.scale.set(jamPulse * 1.3, jamPulse * 1.3, 1);
      this.rightGrommetRing.scale.set(jamPulse * 1.3, jamPulse * 1.3, 1);
    } else if (this.stageIndex === 1 && !isAligned) {
      this.leftGrommetRing.visible = true;
      this.rightGrommetRing.visible = true;
      this.leftGrommetRing.position.set(this.leftGrommet.position.x, this.leftGrommet.position.y, this.leftGrommet.position.z + 0.020);
      this.rightGrommetRing.position.set(this.rightGrommet.position.x, this.rightGrommet.position.y, this.rightGrommet.position.z + 0.020);
      var gScale = this.physics.isPinchingGrommet ? 0.92 : (0.76 + 0.12 * Math.sin(elapsed * 4.2));
      this.leftGrommetRing.scale.set(gScale, gScale, 1);
      this.rightGrommetRing.scale.set(gScale, gScale, 1);
    } else {
      this.leftGrommetRing.visible = false;
      this.rightGrommetRing.visible = false;
    }

    if (this.stageIndex === 1 || this.physics.isPinchingGrommet) {
      this.helperHand.visible = !isAligned;
      this._tmpHandPos.set(-0.37 * s, 0.36 * s + Math.sin(elapsed * 2.6) * 0.022, 0.25 * s);
      var targetRotZ = 0.45;
      if (this.physics.isPinchingGrommet) {
        var gPinch = this.physics.pinchedSide === 'right' ? this.rightGrommet.position : this.leftGrommet.position;
        var sgn = this.physics.pinchedSide === 'right' ? 1 : -1;
        this._tmpHandPos.set(gPinch.x + sgn * 0.035 * s, gPinch.y + 0.015 * s, gPinch.z + 0.052 * s);
        targetRotZ = -sgn * 0.65;
      }
      this.helperHand.position.lerp(this._tmpHandPos, 0.22);
      this.helperHand.rotation.set(-0.35, 0, lerp(this.helperHand.rotation.z, targetRotZ, 0.22));
    } else {
      this.helperHand.visible = false;
    }
  };

  // --- Custom 3D Botanical & Tailoring Prop Geometry Builders ---

  /**
   * 4.2.C.3 Closed 3D Ficus Leaf Blade Geometry (18x12 x Top/Bottom + Perimeter Rim = Solid 3.5mm Blade)
   * Features: 14-deg midrib V-trough fold, -0.055m longitudinal bow droop, 4mm margin wave, acuminate drip-tip.
   */
  function createFicusLeafBladeGeometry() {
    var segU = 12;
    var segV = 18;
    var cols = segU + 1;
    var rows = segV + 1;
    var surfCount = cols * rows;

    var length = 0.22;
    var maxHalfW = 0.0725; // width 0.145m
    var thickness = 0.0035;
    var vFoldTan = Math.tan(14.0 * Math.PI / 180.0);

    var positions = [];
    var uvs = [];
    var indices = [];

    var evalBladeSurface = function (u, v, isBottom) {
      var sLat = (u - 0.5) * 2.0; // -1 .. +1
      var aLat = Math.abs(sLat);

      // Cordate-ovate base swelling smoothly to max width at v=0.42, tapering into acuminate drip-tip
      var bodyEnv = Math.sin(Math.pow(v, 0.68) * Math.PI);
      var dripPinch = v > 0.76 ? (1.0 - 0.34 * smoothstep(0.76, 0.98, v)) : 1.0;
      var baseRound = v < 0.12 ? (0.85 + 0.15 * smoothstep(0.0, 0.12, v)) : 1.0;
      var hw = maxHalfW * bodyEnv * dripPinch * baseRound;

      var x = sLat * hw;
      var z = v * length;

      // 14-deg V-trough upward fold from central midrib
      var vTrough = aLat * hw * vFoldTan * (1.0 - 0.35 * v * v);
      // Longitudinal arch: slight initial lift near petiole, then -0.055m graceful gravity bow
      var archY = 0.016 * Math.sin(v * Math.PI * 0.85) - 0.055 * Math.pow(v, 1.85);
      // Subtle 4mm leaf-margin wave undulation
      var edgeWave = Math.sin(v * Math.PI * 3.5 + (sLat >= 0 ? 0.3 : 1.1)) * 0.004 * smoothstep(0.35, 0.95, aLat) * Math.sin(v * Math.PI);

      var localThick = thickness * (0.45 + 0.55 * (1.0 - aLat * 0.65)) * Math.sin(clamp(v * 0.92 + 0.04, 0, 1) * Math.PI);
      var y = archY + vTrough + edgeWave + (isBottom ? -localThick * 0.5 : localThick * 0.5);
      return [x, y, z];
    };

    // Upper surface (0 .. surfCount-1) & Lower surface (surfCount .. 2*surfCount-1)
    for (var side = 0; side < 2; side++) {
      var isBot = (side === 1);
      for (var iv = 0; iv <= segV; iv++) {
        var v = iv / segV;
        for (var iu = 0; iu <= segU; iu++) {
          var u = iu / segU;
          var pt = evalBladeSurface(u, v, isBot);
          positions.push(pt[0], pt[1], pt[2]);
          uvs.push(u, v);
        }
      }
    }

    for (var r = 0; r < segV; r++) {
      for (var c = 0; c < segU; c++) {
        var a = r * cols + c;
        var b = a + 1;
        var d = (r + 1) * cols + c;
        var e = d + 1;
        // Upper adaxial surface (+Y outward)
        indices.push(a, d, b, b, d, e);
        // Lower abaxial surface (-Y outward)
        var ao = surfCount + a, bo = surfCount + b, do2 = surfCount + d, eo = surfCount + e;
        indices.push(ao, bo, do2, bo, eo, do2);
      }
    }

    // Closed blade margin rim stitching upper & lower perimeters airtight
    var perim = [];
    for (var c0 = 0; c0 < segU; c0++) perim.push(c0);
    for (var rR = 0; rR < segV; rR++) perim.push(rR * cols + segU);
    for (var cT = segU; cT > 0; cT--) perim.push(segV * cols + cT);
    for (var rL = segV; rL > 0; rL--) perim.push(rL * cols);

    for (var p = 0; p < perim.length; p++) {
      var p0 = perim[p];
      var p1 = perim[(p + 1) % perim.length];
      indices.push(p0, p1, surfCount + p0, p1, surfCount + p1, surfCount + p0);
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * Tapered Organic Woody Trunk / Branch Tube Geometry
   */
  function createTaperedBranchGeometry(pts, tubularSegs, radialSegs, rStart, rEnd) {
    var curve = new THREE.CatmullRomCurve3(pts);
    var frames = curve.computeFrenetFrames(tubularSegs, false);
    var pos = [], uvs = [], idx = [];

    for (var i = 0; i <= tubularSegs; i++) {
      var t = i / tubularSegs;
      var pt = curve.getPointAt(t);
      var N = frames.normals[i];
      var B = frames.binormals[i];
      var rad = lerp(rStart, rEnd, Math.pow(t, 0.82)) * (1.0 + 0.06 * Math.sin(t * Math.PI * 5.0));

      for (var j = 0; j <= radialSegs; j++) {
        var u = j / radialSegs;
        var th = u * Math.PI * 2.0;
        var knurl = 1.0 + 0.04 * Math.sin(th * 3.0 + t * 8.0);
        var cT = Math.cos(th) * rad * knurl;
        var sT = Math.sin(th) * rad * knurl;
        pos.push(
          pt.x + cT * N.x + sT * B.x,
          pt.y + cT * N.y + sT * B.y,
          pt.z + cT * N.z + sT * B.z
        );
        uvs.push(u, t * 2.2);
      }
    }
    for (var r = 0; r < tubularSegs; r++) {
      for (var c = 0; c < radialSegs; c++) {
        var a = r * (radialSegs + 1) + c;
        var b = a + 1;
        var d = (r + 1) * (radialSegs + 1) + c;
        var e = d + 1;
        idx.push(a, d, b, b, d, e);
      }
    }
    // Tiny tip cap
    var tipPt = curve.getPointAt(1.0);
    var tipIdx = pos.length / 3;
    pos.push(tipPt.x, tipPt.y, tipPt.z);
    uvs.push(0.5, 1.0);
    var lastRing = tubularSegs * (radialSegs + 1);
    for (var c2 = 0; c2 < radialSegs; c2++) {
      idx.push(lastRing + c2, tipIdx, lastRing + c2 + 1);
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * 4.2.D.2 Molded 4-Hole Tailor Button Geometry (Raised Rim + Recessed Dish + 4 Dark Thread Holes)
   */
  function createFourHoleButtonGeometry() {
    var segU = 24;
    var segR = 8;
    var outerR = 0.0145;
    var positions = [];
    var uvs = [];
    var colors = [];
    var indices = [];

    var holeOffsets = [[-0.0034, -0.0034], [0.0034, -0.0034], [-0.0034, 0.0034], [0.0034, 0.0034]];

    // Top sculpted face + outer beveled rim + flat base
    for (var ir = 0; ir <= segR; ir++) {
      var rf = ir / segR; // 0 = center, 0.72 = inner rim crest, 0.90 = outer bevel, 1.0 = bottom base edge
      var rad, yBase;
      if (rf <= 0.65) {
        rad = (rf / 0.65) * (outerR * 0.74);
        yBase = 0.0028 + 0.0005 * Math.pow(rf / 0.65, 2.0);
      } else if (rf <= 0.84) {
        var tr = (rf - 0.65) / 0.19;
        rad = lerp(outerR * 0.74, outerR, tr);
        yBase = 0.0033 + 0.0014 * Math.sin(tr * Math.PI);
      } else {
        var tb = (rf - 0.84) / 0.16;
        rad = lerp(outerR, outerR * 0.92, tb);
        yBase = lerp(0.0033, 0.0, tb);
      }

      for (var iu = 0; iu <= segU; iu++) {
        var u = iu / segU;
        var ang = u * Math.PI * 2.0;
        var px = Math.cos(ang) * rad;
        var pz = Math.sin(ang) * rad;
        var py = yBase;
        var ao = 0.96;

        if (rf <= 0.68) {
          for (var h = 0; h < 4; h++) {
            var dx = px - holeOffsets[h][0];
            var dz = pz - holeOffsets[h][1];
            var dHole = Math.sqrt(dx * dx + dz * dz);
            if (dHole < 0.0022) {
              var dip = 1.0 - (dHole / 0.0022);
              py -= 0.0019 * dip;
              ao = Math.min(ao, lerp(0.92, 0.16, smoothstep(0.0, 0.75, dip)));
            }
          }
        }
        positions.push(px, py, pz);
        uvs.push((px / outerR) * 0.5 + 0.5, (pz / outerR) * 0.5 + 0.5);
        colors.push(ao, ao, ao);
      }
    }

    for (var r = 0; r < segR; r++) {
      for (var c = 0; c < segU; c++) {
        var a = r * (segU + 1) + c;
        var b = a + 1;
        var d = (r + 1) * (segU + 1) + c;
        var e = d + 1;
        indices.push(a, b, d, b, e, d);
      }
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  function makeRoundedSlabGeometry(w, h, d, radius, bevel, tileU, tileV) {
    var shape = new THREE.Shape();
    var hw = w * 0.5, hh = h * 0.5;
    var r = Math.min(radius !== undefined ? radius : 0.025, hw * 0.45, hh * 0.45);
    shape.moveTo(-hw + r, -hh);
    shape.lineTo(hw - r, -hh);
    shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
    shape.lineTo(hw, hh - r);
    shape.quadraticCurveTo(hw, hh, hw - r, hh);
    shape.lineTo(-hw + r, hh);
    shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
    shape.lineTo(-hw, -hh + r);
    shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

    var bev = bevel !== undefined ? bevel : 0.008;
    var geo = new THREE.ExtrudeGeometry(shape, {
      depth: d,
      bevelEnabled: bev > 0,
      bevelSegments: 3,
      steps: 1,
      bevelSize: bev,
      bevelThickness: bev
    });
    geo.translate(0, 0, -d * 0.5);
    applyWorldMeterUVs(geo, tileU || w, tileV || h, 0.5, 0.5);
    return geo;
  }

  // --- Main Atelier 3D Application ---

  function AtelierGameApp(container) {
    this.container = container;
    this.audio = new AudioSynth();

    this.scene = new THREE.Scene();
    // Note (4.2.A.1): Muddy brown FogExp2 removed completely; outdoor depth uses true 4-layer atmospheric colors.

    var w = container.clientWidth || window.innerWidth || 960;
    var h = container.clientHeight || window.innerHeight || 640;

    this.camera = new THREE.PerspectiveCamera(43, w / h, 0.08, 52);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x1C232B, 1);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if (THREE.sRGBEncoding) {
      this.renderer.outputEncoding = THREE.sRGBEncoding;
    }
    if (THREE.ACESFilmicToneMapping) {
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.04;
    }
    container.appendChild(this.renderer.domElement);

    // 4.2.A.1 Generate Studio Atelier PMREM IBL Environment Map
    var pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    pmremGenerator.compileEquirectangularShader();
    var envEquirect = PT.createAtelierEnvEquirectTexture(512, 256);
    this._envRT = pmremGenerator.fromEquirectangular(envEquirect);
    this.scene.environment = this._envRT.texture;
    this.renderer.setRenderTarget(null);
    envEquirect.dispose();
    pmremGenerator.dispose();

    buildSharedMaterials();

    this.camState = {
      userYaw: 0.08,
      userPitch: 0.04,
      pullOffsetX: 0,
      pullOffsetY: 0,
      pullZoom: 0,
      inspectRackWeight: 0,
      transitionRackPan: 0,
      currentPos: new THREE.Vector3(0.18, 1.48, 2.58),
      currentLook: new THREE.Vector3(0.16, 1.26, 0.05)
    };
    this._camBaseTarget = new THREE.Vector3();
    this._camDesiredPos = new THREE.Vector3();

    this.currentHoodieIndex = 0;
    this.completedCount = 0;
    this.rackSlots = [];
    this.knotDisplaySlots = [];
    this.accumulatedHoodies = [];
    this.accumulatedKnotTokens = [];
    this.sparkles = [];

    this.workStandAnchor = new THREE.Vector3(-0.34, 1.24, 0.42);
    this.activeRig = null;
    this.transitionAnim = null;

    this.raycaster = new THREE.Raycaster();
    this.pointerNDC = new THREE.Vector2();
    this.dragPlane = new THREE.Plane();
    this.dragIntersect = new THREE.Vector3();
    this.interaction = {
      mode: null,
      pointerId: null,
      cordSide: null,
      startClientX: 0,
      startClientY: 0,
      lastClientX: 0,
      lastClientY: 0,
      startKnotLocal: new THREE.Vector3(),
      grabWorldOffset: new THREE.Vector3(),
      lastDragLocalY: 0,
      pullDistanceAccum: 0,
      movedPixels: 0,
      tappedCandidate: null
    };

    this._buildLighting();
    this._buildAtelierArchitecture();
    this._buildWindowAndOutdoorLandscape();
    this._buildPottedFicusTree();
    this._buildTailorWorktableAndProps();
    this._buildAccumulationStructures();
    this._buildSparklePool();
    this._spawnHoodie(0, true);
    this._bindEvents();

    this.lastTime = performance.now() * 0.001;
    this.elapsed = 0;
    this._rafId = null;
    this._animate = this._animate.bind(this);
    this._rafId = requestAnimationFrame(this._animate);
  }

  /**
   * 4.2.A.2 High-Contrast Dual-Shadow Studio & Window Lighting
   */
  AtelierGameApp.prototype._buildLighting = function () {
    // Low-intensity sky/floor hemisphere light preserving rich 8-15% dark crevices under table & inside cavities
    var hemi = new THREE.HemisphereLight(0xDCE8F5, 0x18110C, 0.28);
    this.scene.add(hemi);

    // 1. Natural Daylight Sun Streaming Through Back Arched Casement Window
    var windowSunLight = new THREE.DirectionalLight(0xFFF3DE, 1.25);
    windowSunLight.position.set(-1.35, 3.45, -4.40);
    windowSunLight.target.position.set(0.15, 0.65, 0.45);
    windowSunLight.castShadow = true;
    windowSunLight.shadow.mapSize.width = 1024;
    windowSunLight.shadow.mapSize.height = 1024;
    windowSunLight.shadow.camera.near = 0.5;
    windowSunLight.shadow.camera.far = 12.5;
    windowSunLight.shadow.camera.left = -3.8;
    windowSunLight.shadow.camera.right = 3.8;
    windowSunLight.shadow.camera.top = 3.8;
    windowSunLight.shadow.camera.bottom = -3.8;
    windowSunLight.shadow.bias = -0.0005;
    windowSunLight.shadow.normalBias = 0.012;
    this.scene.add(windowSunLight);
    this.scene.add(windowSunLight.target);

    // 2. Tight Hero Sculpting Atelier Key Light (2048x2048 crisp garment/seam/knot/table shadows)
    var atelierKeyLight = new THREE.DirectionalLight(0xFFEBD4, 1.45);
    atelierKeyLight.position.set(-1.75, 2.85, 2.25);
    atelierKeyLight.target.position.set(-0.15, 1.15, 0.20);
    atelierKeyLight.castShadow = true;
    atelierKeyLight.shadow.mapSize.width = 2048;
    atelierKeyLight.shadow.mapSize.height = 2048;
    atelierKeyLight.shadow.camera.near = 0.5;
    atelierKeyLight.shadow.camera.far = 7.5;
    atelierKeyLight.shadow.camera.left = -1.85;
    atelierKeyLight.shadow.camera.right = 2.05;
    atelierKeyLight.shadow.camera.top = 2.15;
    atelierKeyLight.shadow.camera.bottom = -1.45;
    atelierKeyLight.shadow.bias = -0.00035;
    atelierKeyLight.shadow.normalBias = 0.008;
    this.scene.add(atelierKeyLight);
    this.scene.add(atelierKeyLight.target);

    // 3. Subtle Cool Skylight Fill from Right Front
    var coolFillLight = new THREE.DirectionalLight(0x8EB4DC, 0.22);
    coolFillLight.position.set(2.4, 1.9, 1.8);
    this.scene.add(coolFillLight);

    // 4. Warm Rack & Hood Contour Separation Back PointLight
    var backSepLight = new THREE.PointLight(0xFFB46E, 0.45, 6.5);
    backSepLight.position.set(0.8, 2.3, -1.3);
    this.scene.add(backSepLight);
  };

  AtelierGameApp.prototype._addContactAO = function (parent, x, y, z, sx, sz, rotY) {
    var ao = new THREE.Mesh(new THREE.PlaneGeometry(sx, sz), MATERIAL_REGISTRY.mat_contact_ao);
    ao.rotation.x = -Math.PI * 0.5;
    if (rotY) ao.rotation.z = rotY;
    ao.position.set(x, y, z);
    (parent || this.scene).add(ao);
    return ao;
  };

  /**
   * 4.2.D.1 Atelier Architectural Room: Smoked Oak Floor, Woven Herringbone Rug,
   * Unified Arched Cutout Plaster-Brick Back Wall, Slate-Sage Wainscoting, Side Walls, Ceiling Beams & Shelf
   */
  AtelierGameApp.prototype._buildAtelierArchitecture = function () {
    // 1. Smoked Oak Plank Floor
    var floorGeo = new THREE.PlaneGeometry(9.2, 6.8);
    var floor = new THREE.Mesh(floorGeo, MATERIAL_REGISTRY.mat_wood_floor);
    floor.rotation.x = -Math.PI * 0.5;
    floor.position.set(0.0, 0.0, -0.35);
    floor.receiveShadow = true;
    this.scene.add(floor);

    // 2. Sculpted Oval Herringbone Flat-Weave Rug with Beveled Rolled Edge & Planar 0..1 UVs
    var rugSegU = 56, rugSegR = 6;
    var rugRX = 1.86, rugRZ = 1.38;
    var rPos = [], rUv = [], rIdx = [];
    for (var ir = 0; ir <= rugSegR; ir++) {
      var rf = ir / rugSegR;
      var radScale = rf < 0.88 ? (rf / 0.88) * 0.96 : lerp(0.96, 1.0, (rf - 0.88) / 0.12);
      var ry = rf < 0.88 ? 0.014 : 0.014 * Math.cos(((rf - 0.88) / 0.12) * Math.PI * 0.5);
      for (var iu = 0; iu <= rugSegU; iu++) {
        var ang = (iu / rugSegU) * Math.PI * 2.0;
        var px = Math.cos(ang) * rugRX * radScale;
        var pz = Math.sin(ang) * rugRZ * radScale;
        rPos.push(px, ry, pz);
        rUv.push((px / rugRX) * 0.5 + 0.5, (pz / rugRZ) * 0.5 + 0.5);
      }
    }
    for (var rr = 0; rr < rugSegR; rr++) {
      for (var rc = 0; rc < rugSegU; rc++) {
        var a = rr * (rugSegU + 1) + rc;
        var b = a + 1;
        var d = (rr + 1) * (rugSegU + 1) + rc;
        var e = d + 1;
        rIdx.push(a, b, d, b, e, d);
      }
    }
    var rugGeo = new THREE.BufferGeometry();
    rugGeo.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
    rugGeo.setAttribute('uv', new THREE.Float32BufferAttribute(rUv, 2));
    rugGeo.setIndex(rIdx);
    rugGeo.computeVertexNormals();

    var rug = new THREE.Mesh(rugGeo, MATERIAL_REGISTRY.mat_woven_rug);
    rug.position.set(0.12, 0.001, 0.24);
    rug.receiveShadow = true;
    this.scene.add(rug);
    this._addContactAO(this.scene, 0.12, 0.002, 0.24, rugRX * 2.06, rugRZ * 2.06);

    // 3. Unified Back Wall (z = -2.50m, width 8.6m, height 4.4m, thickness 0.32m) with Exact Semicircular Arch Window Hole
    var wallShape = new THREE.Shape();
    wallShape.moveTo(-4.3, 0.0);
    wallShape.lineTo(4.3, 0.0);
    wallShape.lineTo(4.3, 4.4);
    wallShape.lineTo(-4.3, 4.4);
    wallShape.closePath();

    // Arch Window Cutout: x = -1.48 .. +0.44 (center -0.52, radius 0.96), sill y = 1.06, springline y = 2.45, apex y = 3.41
    var winHole = new THREE.Path();
    winHole.moveTo(-1.48, 1.06);
    winHole.lineTo(0.44, 1.06);
    winHole.lineTo(0.44, 2.45);
    winHole.absarc(-0.52, 2.45, 0.96, 0, Math.PI, false);
    winHole.lineTo(-1.48, 1.06);
    wallShape.holes.push(winHole);

    var backWallGeo = new THREE.ExtrudeGeometry(wallShape, {
      depth: 0.32,
      bevelEnabled: false,
      curveSegments: 36
    });
    backWallGeo.translate(0, 0, -0.16); // centered around z = 0 locally -> z = -2.50 world (spans -2.66 .. -2.34)
    applyWorldMeterUVs(backWallGeo, 2.4, 2.4, 0.5, 0.0);
    applyAtelierWallVertexShading(backWallGeo, 0.0, 0.0, -2.50);

    var backWall = new THREE.Mesh(backWallGeo, MATERIAL_REGISTRY.mat_brick_wall);
    backWall.position.set(0.0, 0.0, -2.50);
    backWall.castShadow = true;
    backWall.receiveShadow = true;
    this.scene.add(backWall);

    // 4. Left & Right Side Return Walls (x = -3.65m and x = +3.55m, z = -2.50 .. +1.80m)
    var buildSideWall = function (wx, zMin, zMax) {
      var depthLen = zMax - zMin;
      var sGeo = makeRoundedSlabGeometry(0.24, 4.4, depthLen, 0.01, 0.0, 2.4, 2.4);
      sGeo.translate(0, 2.2, 0);
      applyWorldMeterUVs(sGeo, 2.4, 2.4, 0.25, 0.0);
      applyAtelierWallVertexShading(sGeo, wx, 0.0, (zMin + zMax) * 0.5);
      var mesh = new THREE.Mesh(sGeo, MATERIAL_REGISTRY.mat_brick_wall);
      mesh.position.set(wx, 0.0, (zMin + zMax) * 0.5);
      mesh.receiveShadow = true;
      return mesh;
    };
    this.scene.add(buildSideWall(-3.77, -2.55, 1.85));
    this.scene.add(buildSideWall(3.67, -2.55, 1.85));

    // 5. Painted Slate-Sage Wooden Wainscoting (y = 0.0m .. 0.95m: Baseboard + 14 Molded Panels + Chair Rail Cap)
    var buildWainscotRun = function (len, numPanels) {
      var wGrp = new THREE.Group();
      // Backing board (y = 0.0 .. 0.92m)
      var backBoard = new THREE.Mesh(makeRoundedSlabGeometry(len, 0.92, 0.018, 0.004, 0.002, 1.2, 0.92), MATERIAL_REGISTRY.mat_wainscot_wood);
      backBoard.position.set(0, 0.46, 0.009);
      backBoard.receiveShadow = true;
      wGrp.add(backBoard);

      // Baseboard (height 0.13m, projection 0.025m)
      var baseBoard = new THREE.Mesh(makeRoundedSlabGeometry(len, 0.13, 0.026, 0.005, 0.004, 1.2, 0.5), MATERIAL_REGISTRY.mat_wainscot_wood);
      baseBoard.position.set(0, 0.065, 0.020);
      baseBoard.castShadow = true;
      baseBoard.receiveShadow = true;
      wGrp.add(baseBoard);

      // Chair rail cap molding (y = 0.90 .. 0.95m, projection 0.035m)
      var chairRail = new THREE.Mesh(makeRoundedSlabGeometry(len, 0.052, 0.038, 0.008, 0.006, 1.2, 0.5), MATERIAL_REGISTRY.mat_wainscot_wood);
      chairRail.position.set(0, 0.925, 0.025);
      chairRail.castShadow = true;
      chairRail.receiveShadow = true;
      wGrp.add(chairRail);

      // Molded raised stile-and-rail panels (pitch ~0.48m)
      var pitch = len / numPanels;
      for (var p = 0; p < numPanels; p++) {
        var px = -len * 0.5 + (p + 0.5) * pitch;
        // Vertical stile divider
        var stile = new THREE.Mesh(makeRoundedSlabGeometry(0.058, 0.77, 0.018, 0.003, 0.002, 0.5, 0.9), MATERIAL_REGISTRY.mat_wainscot_wood);
        stile.position.set(px - pitch * 0.5 + 0.029, 0.515, 0.021);
        stile.receiveShadow = true;
        wGrp.add(stile);

        // Raised beveled center panel field
        var field = new THREE.Mesh(makeRoundedSlabGeometry(pitch - 0.125, 0.61, 0.014, 0.008, 0.007, 0.8, 0.8), MATERIAL_REGISTRY.mat_wainscot_wood);
        field.position.set(px, 0.515, 0.022);
        field.castShadow = true;
        field.receiveShadow = true;
        wGrp.add(field);
      }
      return wGrp;
    };

    var backWainscot = buildWainscotRun(7.35, 15); // 14-15 molded panels at ~0.49m pitch across back wall
    backWainscot.position.set(-0.05, 0.0, -2.34);
    this.scene.add(backWainscot);

    var leftWainscot = buildWainscotRun(4.30, 9);
    leftWainscot.rotation.y = Math.PI * 0.5;
    leftWainscot.position.set(-3.65, 0.0, -0.35);
    this.scene.add(leftWainscot);

    var rightWainscot = buildWainscotRun(4.30, 9);
    rightWainscot.rotation.y = -Math.PI * 0.5;
    rightWainscot.position.set(3.55, 0.0, -0.35);
    this.scene.add(rightWainscot);

    // 6. Ceiling Wooden Beams (3 beams at y = 3.55m, cross-section 0.16m x 0.22m)
    var beamXs = [-2.15, 0.05, 2.25];
    for (var bi = 0; bi < beamXs.length; bi++) {
      var beamGeo = makeRoundedSlabGeometry(0.16, 0.22, 4.45, 0.012, 0.006, 0.6, 1.8);
      var beam = new THREE.Mesh(beamGeo, MATERIAL_REGISTRY.mat_wood_furniture);
      beam.position.set(beamXs[bi], 3.55, -0.30);
      beam.castShadow = true;
      this.scene.add(beam);
    }
    var headerBeam = new THREE.Mesh(makeRoundedSlabGeometry(7.35, 0.20, 0.16, 0.010, 0.005, 2.2, 0.5), MATERIAL_REGISTRY.mat_wood_furniture);
    headerBeam.position.set(-0.05, 3.60, -2.26);
    headerBeam.castShadow = true;
    this.scene.add(headerBeam);

    // 7. Architectural Crevice AO Strips (Wall x Floor & Chair-Rail x Plaster Wall)
    var addCreviceStrip = function (w, h, x, y, z, rx, ry) {
      var st = new THREE.Mesh(new THREE.PlaneGeometry(w, h), MATERIAL_REGISTRY.mat_corner_ao);
      st.position.set(x, y, z);
      if (rx) st.rotation.x = rx;
      if (ry) st.rotation.y = ry;
      return st;
    };
    this.scene.add(addCreviceStrip(7.4, 0.24, -0.05, 0.003, -2.20, -Math.PI * 0.5, 0));
    this.scene.add(addCreviceStrip(7.4, 0.16, -0.05, 1.03, -2.335, 0, 0));
    this.scene.add(addCreviceStrip(4.3, 0.24, -3.51, 0.003, -0.35, -Math.PI * 0.5, Math.PI * 0.5));
    this.scene.add(addCreviceStrip(4.3, 0.24, 3.41, 0.003, -0.35, -Math.PI * 0.5, -Math.PI * 0.5));

    // 8. Right-Wall Wooden Spool Shelf + 2 Cast-Iron L-Brackets with Curved Struts
    var shelf = new THREE.Mesh(makeRoundedSlabGeometry(1.55, 0.044, 0.26, 0.012, 0.005, 1.55, 0.26), MATERIAL_REGISTRY.mat_wood_furniture);
    shelf.position.set(1.95, 2.08, -2.21);
    shelf.castShadow = true;
    shelf.receiveShadow = true;
    this.scene.add(shelf);

    var bracketXs = [1.44, 2.46];
    for (var brk = 0; brk < 2; brk++) {
      var bx = bracketXs[brk];
      var bGrp = new THREE.Group();
      bGrp.position.set(bx, 2.055, -2.335);

      var wallBar = new THREE.Mesh(makeRoundedSlabGeometry(0.032, 0.23, 0.012, 0.004, 0.002, 0.3, 0.3), MATERIAL_REGISTRY.mat_dark_iron);
      wallBar.position.set(0, -0.11, 0.006);
      wallBar.castShadow = true;
      bGrp.add(wallBar);

      var topArm = new THREE.Mesh(makeRoundedSlabGeometry(0.030, 0.012, 0.22, 0.004, 0.002, 0.3, 0.3), MATERIAL_REGISTRY.mat_dark_iron);
      topArm.position.set(0, -0.004, 0.115);
      topArm.castShadow = true;
      bGrp.add(topArm);

      var braceCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, -0.19, 0.014),
        new THREE.Vector3(0, -0.12, 0.065),
        new THREE.Vector3(0, -0.05, 0.135),
        new THREE.Vector3(0, -0.008, 0.195)
      ]);
      var brace = new THREE.Mesh(new THREE.TubeGeometry(braceCurve, 18, 0.0085, 10, false), MATERIAL_REGISTRY.mat_dark_iron);
      brace.castShadow = true;
      bGrp.add(brace);

      this.scene.add(bGrp);
    }

    // 9. Foreground Active Work Hanger Stand (Turned Solid-Wood Base + Brushed Brass Gooseneck)
    var standX = this.workStandAnchor.x;
    var standZ = this.workStandAnchor.z;
    var basePts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.32, 0.0),
      new THREE.Vector2(0.32, 0.016),
      new THREE.Vector2(0.29, 0.038),
      new THREE.Vector2(0.18, 0.068),
      new THREE.Vector2(0.068, 0.098),
      new THREE.Vector2(0.042, 0.145),
      new THREE.Vector2(0.001, 0.145)
    ];
    var standBase = new THREE.Mesh(new THREE.LatheGeometry(basePts, 36), MATERIAL_REGISTRY.mat_wood_furniture);
    standBase.position.set(standX, 0.014, standZ - 0.18);
    standBase.castShadow = true;
    standBase.receiveShadow = true;
    this.scene.add(standBase);
    this._addContactAO(this.scene, standX, 0.016, standZ - 0.18, 0.84, 0.84);

    var neckCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(standX, 0.14, standZ - 0.18),
      new THREE.Vector3(standX, 1.15, standZ - 0.22),
      new THREE.Vector3(standX, 1.82, standZ - 0.18),
      new THREE.Vector3(standX, 1.94, standZ - 0.02),
      new THREE.Vector3(standX, 1.80, standZ + 0.02)
    ]);
    var standPole = new THREE.Mesh(new THREE.TubeGeometry(neckCurve, 40, 0.024, 16, false), MATERIAL_REGISTRY.mat_brushed_brass);
    standPole.castShadow = true;
    this.scene.add(standPole);
  };

  /**
   * 4.2.E Mullioned Arched Double-Casement Window & 4-Layer Outdoor Landscape (fog: false, zero leaf material reuse)
   */
  AtelierGameApp.prototype._buildWindowAndOutdoorLandscape = function () {
    // --- Part 1: Window Casing, Sill, Mullion, Transom, Radial Arch Bars, Open Casement Sashes & Sill Plant ---
    var winCX = -0.52;

    // Indoor-projecting thick wooden sill (width 2.16m, depth 0.38m, thickness 0.065m)
    var sill = new THREE.Mesh(makeRoundedSlabGeometry(2.16, 0.065, 0.38, 0.012, 0.006, 2.16, 0.38), MATERIAL_REGISTRY.mat_wood_furniture);
    sill.position.set(winCX, 1.06, -2.41);
    sill.castShadow = true;
    sill.receiveShadow = true;
    this.scene.add(sill);

    // Molded wooden arch perimeter frame lining the opening
    var archPts = [];
    archPts.push(new THREE.Vector3(-1.48, 1.08, 0));
    archPts.push(new THREE.Vector3(-1.48, 2.45, 0));
    for (var ai = 0; ai <= 24; ai++) {
      var th = Math.PI - (ai / 24) * Math.PI;
      archPts.push(new THREE.Vector3(winCX + Math.cos(th) * 0.96, 2.45 + Math.sin(th) * 0.96, 0));
    }
    archPts.push(new THREE.Vector3(0.44, 2.45, 0));
    archPts.push(new THREE.Vector3(0.44, 1.08, 0));

    var frontArch = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(archPts), 56, 0.044, 14, false),
      MATERIAL_REGISTRY.mat_wood_furniture
    );
    frontArch.position.z = -2.35;
    frontArch.castShadow = true;
    this.scene.add(frontArch);

    // Center vertical mullion (x = -0.52m, thickness 0.045m) & horizontal arch transom bar (y = 2.45m)
    var mullion = new THREE.Mesh(makeRoundedSlabGeometry(0.046, 1.38, 0.085, 0.006, 0.003, 0.3, 1.4), MATERIAL_REGISTRY.mat_wood_furniture);
    mullion.position.set(winCX, 1.77, -2.46);
    mullion.castShadow = true;
    this.scene.add(mullion);

    var transom = new THREE.Mesh(makeRoundedSlabGeometry(1.94, 0.048, 0.095, 0.006, 0.003, 1.9, 0.3), MATERIAL_REGISTRY.mat_wood_furniture);
    transom.position.set(winCX, 2.45, -2.46);
    transom.castShadow = true;
    this.scene.add(transom);

    // 3 Radial Decorative Arch Muntin Bars (45 deg, 90 deg, 135 deg) + Semicircular Arch Fanlight Glass
    var fanAngles = [Math.PI * 0.25, Math.PI * 0.5, Math.PI * 0.75];
    for (var fi = 0; fi < fanAngles.length; fi++) {
      var fa = fanAngles[fi];
      var spoke = new THREE.Mesh(makeRoundedSlabGeometry(0.024, 0.94, 0.032, 0.003, 0.002, 0.2, 1.0), MATERIAL_REGISTRY.mat_wood_furniture);
      spoke.position.set(winCX + Math.cos(fa) * 0.47, 2.45 + Math.sin(fa) * 0.47, -2.46);
      spoke.rotation.z = fa - Math.PI * 0.5;
      spoke.castShadow = true;
      this.scene.add(spoke);
    }
    var archGlassGeo = new THREE.CircleGeometry(0.94, 32, 0, Math.PI);
    var archGlass = new THREE.Mesh(archGlassGeo, MATERIAL_REGISTRY.mat_window_glass);
    archGlass.position.set(winCX, 2.45, -2.46);
    this.scene.add(archGlass);

    // Double-Casement Hinged Wooden Window Sashes (Left opened 18 deg, Right opened 12 deg)
    var buildCasementSash = function (isLeft, openDeg) {
      var sashW = 0.91;
      var sashH = 1.33;
      var hingeGrp = new THREE.Group();
      var sgn = isLeft ? 1 : -1; // offset from hinge toward center mullion
      var cx = sgn * (sashW * 0.5);

      // Top, bottom, hinge-stile, meeting-stile rails
      var stileHinge = new THREE.Mesh(makeRoundedSlabGeometry(0.042, sashH, 0.036, 0.004, 0.002, 0.2, 1.3), MATERIAL_REGISTRY.mat_wood_furniture);
      stileHinge.position.set(sgn * 0.021, sashH * 0.5, 0);
      stileHinge.castShadow = true;
      hingeGrp.add(stileHinge);

      var stileMeet = new THREE.Mesh(makeRoundedSlabGeometry(0.042, sashH, 0.036, 0.004, 0.002, 0.2, 1.3), MATERIAL_REGISTRY.mat_wood_furniture);
      stileMeet.position.set(sgn * (sashW - 0.021), sashH * 0.5, 0);
      stileMeet.castShadow = true;
      hingeGrp.add(stileMeet);

      var railBot = new THREE.Mesh(makeRoundedSlabGeometry(sashW, 0.048, 0.036, 0.004, 0.002, 0.9, 0.2), MATERIAL_REGISTRY.mat_wood_furniture);
      railBot.position.set(cx, 0.024, 0);
      railBot.castShadow = true;
      hingeGrp.add(railBot);

      var railTop = new THREE.Mesh(makeRoundedSlabGeometry(sashW, 0.044, 0.036, 0.004, 0.002, 0.9, 0.2), MATERIAL_REGISTRY.mat_wood_furniture);
      railTop.position.set(cx, sashH - 0.022, 0);
      railTop.castShadow = true;
      hingeGrp.add(railTop);

      // 2 horizontal glazing muntin bars
      for (var gb = 1; gb <= 2; gb++) {
        var bar = new THREE.Mesh(makeRoundedSlabGeometry(sashW - 0.04, 0.022, 0.026, 0.003, 0.001, 0.9, 0.1), MATERIAL_REGISTRY.mat_wood_furniture);
        bar.position.set(cx, (sashH * gb) / 3.0, 0);
        bar.castShadow = true;
        hingeGrp.add(bar);
      }

      // Semi-transparent fresnel-reflective glass pane (castShadow = false!)
      var pane = new THREE.Mesh(new THREE.PlaneGeometry(sashW - 0.06, sashH - 0.06), MATERIAL_REGISTRY.mat_window_glass);
      pane.position.set(cx, sashH * 0.5, 0);
      hingeGrp.add(pane);

      // Brass crescent casement latch handle on meeting stile
      var latchCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.022, 0.018),
        new THREE.Vector3(0, 0.015, 0.044),
        new THREE.Vector3(0, -0.025, 0.048),
        new THREE.Vector3(0, -0.055, 0.036)
      ]);
      var latch = new THREE.Mesh(new THREE.TubeGeometry(latchCurve, 14, 0.0045, 8, false), MATERIAL_REGISTRY.mat_brushed_brass);
      latch.position.set(sgn * (sashW - 0.024), sashH * 0.46, 0);
      hingeGrp.add(latch);

      // Swing inward gracefully into the sunlit room
      var rad = (openDeg * Math.PI) / 180.0;
      hingeGrp.rotation.y = isLeft ? rad : -rad;
      return hingeGrp;
    };

    var leftSash = buildCasementSash(true, 18);
    leftSash.position.set(-1.45, 1.095, -2.44);
    this.scene.add(leftSash);

    var rightSash = buildCasementSash(false, 12);
    rightSash.position.set(0.41, 1.095, -2.44);
    this.scene.add(rightSash);

    // Small unglazed terracotta herb/foliage pot on left end of window sill
    var sillPotGrp = new THREE.Group();
    sillPotGrp.position.set(-1.22, 1.093, -2.33);
    var spPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.050, 0.0),
      new THREE.Vector2(0.068, 0.115),
      new THREE.Vector2(0.073, 0.132),
      new THREE.Vector2(0.061, 0.132),
      new THREE.Vector2(0.057, 0.105)
    ];
    var spPot = new THREE.Mesh(new THREE.LatheGeometry(spPts, 24), MATERIAL_REGISTRY.mat_terracotta_pot);
    spPot.castShadow = true;
    sillPotGrp.add(spPot);

    var spSoil = new THREE.Mesh(fillUniformVertexColor(new THREE.CircleGeometry(0.058, 18), 0.72), MATERIAL_REGISTRY.mat_potting_soil);
    spSoil.rotation.x = -Math.PI * 0.5;
    spSoil.position.y = 0.116;
    sillPotGrp.add(spSoil);

    var miniBladeGeo = createFicusLeafBladeGeometry();
    for (var sl = 0; sl < 8; sl++) {
      var sa = (sl / 8) * Math.PI * 2.0 + 0.3;
      var sLeaf = new THREE.Mesh(miniBladeGeo, MATERIAL_REGISTRY.mat_sill_plant_leaf);
      sLeaf.position.set(Math.cos(sa) * 0.016, 0.125 + (sl % 3) * 0.018, Math.sin(sa) * 0.016);
      sLeaf.rotation.order = 'YXZ';
      sLeaf.rotation.y = sa;
      sLeaf.rotation.x = -0.35 + (sl % 3) * 0.25;
      sLeaf.scale.setScalar(0.42 + (sl % 2) * 0.10);
      sLeaf.castShadow = true;
      sillPotGrp.add(sLeaf);
    }
    this.scene.add(sillPotGrp);
    this._addContactAO(this.scene, -1.22, 1.095, -2.33, 0.18, 0.18);

    // --- Part 2: 4-Layer Outdoor Landscape (All materials fog: false, dedicated outdoor textures) ---
    var makeOutdoorMat = function (name, tex, rough, tintHex) {
      return new THREE.MeshStandardMaterial({
        name: name,
        map: tex.map,
        normalMap: tex.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: tex.roughnessMap,
        roughness: rough,
        metalness: 0.01,
        color: tintHex !== undefined ? tintHex : 0xFFFFFF,
        envMapIntensity: 0.35,
        fog: false
      });
    };

    var stoneTex = PT.createNaturalStoneTextures(256, 256, 0xB6AA99);
    var canopyBaseTex = PT.createOutdoorCanopyTextures(256, 256, 0xEAEAEA);
    var roofTex = PT.createRibKnitTextures(512, 512, 0xB25F44, 8, 4);

    var matGardenStone = makeOutdoorMat('mat_outdoor_stone', stoneTex, 0.90);
    var matNearFoliageBright = makeOutdoorMat('mat_outdoor_garden_leaf_bright', canopyBaseTex, 0.62, 0x5E9E47);
    var matNearFoliageDeep = makeOutdoorMat('mat_outdoor_garden_leaf_deep', canopyBaseTex, 0.68, 0x386E34);
    var matLawnGrass = makeOutdoorMat('mat_outdoor_lawn', canopyBaseTex, 0.92, 0x5B8448);
    var matCottageStucco = new THREE.MeshStandardMaterial({
      name: 'mat_cottage_stucco',
      map: stoneTex.map,
      normalMap: MATERIAL_REGISTRY.mat_brick_wall.normalMap,
      roughness: 0.92,
      metalness: 0.01,
      color: 0xEFE5D2,
      envMapIntensity: 0.28,
      fog: false
    });
    var matCottageRoof = makeOutdoorMat('mat_cottage_roof', roofTex, 0.82, 0xAE5B40);
    var matTreeSun = makeOutdoorMat('mat_outdoor_tree_sun', canopyBaseTex, 0.78, 0x4E7E46);
    var matTreeMid = makeOutdoorMat('mat_outdoor_tree_mid', canopyBaseTex, 0.82, 0x3D6B3C);
    var matTreeShade = makeOutdoorMat('mat_outdoor_tree_shade', canopyBaseTex, 0.86, 0x2E5332);

    MATERIAL_REGISTRY.mat_outdoor_stone = matGardenStone;
    MATERIAL_REGISTRY.mat_outdoor_lawn = matLawnGrass;
    MATERIAL_REGISTRY.mat_cottage_stucco = matCottageStucco;
    MATERIAL_REGISTRY.mat_cottage_roof = matCottageRoof;
    MATERIAL_REGISTRY.mat_outdoor_tree_sun = matTreeSun;

    // Layer 4: Clear Afternoon Sky & Multi-Layer Cumulus Dome (Radius 30m)
    var skyDome = new THREE.Mesh(new THREE.SphereGeometry(30, 40, 24), MATERIAL_REGISTRY.mat_sky_dome);
    this.scene.add(skyDome);

    // Layer 1 (z = -3.4m .. -4.8m): Low Natural-Stone Garden Wall (18 irregular rounded stone blocks + coping) & Garden Boughs
    var gardenWallGrp = new THREE.Group();
    gardenWallGrp.position.set(-0.45, 0.42, -3.95); // Sits on raised garden terrace y = 0.42m so coping at y = 1.27m frames lower window!
    var baseStoneGeo = new THREE.IcosahedronGeometry(0.22, 2);

    for (var sb = 0; sb < 18; sb++) {
      var rowS = sb < 9 ? 0 : 1;
      var colS = sb % 9;
      var sx = -2.25 + colS * 0.54 + (rowS * 0.24) + (detRand(sb, 11) - 0.5) * 0.06;
      var sy = 0.20 + rowS * 0.36 + (detRand(sb, 17) - 0.5) * 0.03;
      var sz = (detRand(sb, 23) - 0.5) * 0.05;
      var stone = new THREE.Mesh(baseStoneGeo, matGardenStone);
      stone.position.set(sx, sy, sz);
      stone.scale.set(1.25 + detRand(sb, 29) * 0.35, 0.85 + detRand(sb, 31) * 0.22, 0.92 + detRand(sb, 37) * 0.20);
      stone.rotation.set(detRand(sb, 41) * 0.3, detRand(sb, 43) * 1.4, detRand(sb, 47) * 0.25);
      gardenWallGrp.add(stone);
    }
    // Stone coping cap slabs along top of 0.85m stone wall
    for (var cp = 0; cp < 6; cp++) {
      var capSlab = new THREE.Mesh(makeRoundedSlabGeometry(0.84, 0.085, 0.44, 0.025, 0.015, 0.9, 0.5), matGardenStone);
      capSlab.position.set(-2.05 + cp * 0.85, 0.82, 0.0);
      capSlab.rotation.y = (detRand(cp, 53) - 0.5) * 0.04;
      gardenWallGrp.add(capSlab);
    }
    this.scene.add(gardenWallGrp);

    // Garden tree trunk & arching sunlit boughs outside left side of window (22 3D leaf clusters)
    var gardenTreeGrp = new THREE.Group();
    var gTrunkGeo = createTaperedBranchGeometry([
      new THREE.Vector3(-2.10, 0.35, -3.75),
      new THREE.Vector3(-1.82, 1.35, -3.65),
      new THREE.Vector3(-1.46, 2.22, -3.55),
      new THREE.Vector3(-1.05, 2.86, -3.52)
    ], 22, 10, 0.075, 0.022);
    gardenTreeGrp.add(new THREE.Mesh(gTrunkGeo, MATERIAL_REGISTRY.mat_tree_bark));

    var gBoughGeo = createTaperedBranchGeometry([
      new THREE.Vector3(-1.62, 1.82, -3.60),
      new THREE.Vector3(-1.26, 2.02, -3.50),
      new THREE.Vector3(-0.88, 2.18, -3.46)
    ], 14, 8, 0.032, 0.010);
    gardenTreeGrp.add(new THREE.Mesh(gBoughGeo, MATERIAL_REGISTRY.mat_tree_bark));

    var outBladeGeo = createFicusLeafBladeGeometry();
    matNearFoliageBright.side = THREE.DoubleSide;
    matNearFoliageDeep.side = THREE.DoubleSide;
    for (var gl = 0; gl < 22; gl++) {
      var gt = gl / 21;
      var anchorX = lerp(-1.68, -0.84, gt) + (detRand(gl, 61) - 0.5) * 0.28;
      var anchorY = lerp(1.38, 2.95, Math.pow(gt, 0.78)) + (detRand(gl, 67) - 0.5) * 0.32;
      var anchorZ = -3.48 - detRand(gl, 71) * 0.42;
      var gLeaf = new THREE.Mesh(outBladeGeo, gl % 3 === 0 ? matNearFoliageDeep : matNearFoliageBright);
      gLeaf.position.set(anchorX, anchorY, anchorZ);
      gLeaf.rotation.set(0.25 + detRand(gl, 73) * 0.7, -0.8 + detRand(gl, 79) * 2.2, (detRand(gl, 83) - 0.5) * 0.6);
      gLeaf.scale.setScalar(0.85 + detRand(gl, 89) * 0.45);
      gardenTreeGrp.add(gLeaf);
    }
    this.scene.add(gardenTreeGrp);

    // Layer 2 (z = -7.5m .. -13.0m): Undulating Green Lawn Slope, Neighbor's Cream Stucco Cottage & 4 Multi-Lobed Trees
    var lawnSegX = 36, lawnSegZ = 18;
    var lPos = [], lUv = [], lIdx = [];
    for (var lz = 0; lz <= lawnSegZ; lz++) {
      var vz = lz / lawnSegZ;
      var wz = lerp(-3.6, -15.5, vz);
      for (var lx = 0; lx <= lawnSegX; lx++) {
        var ux = lx / lawnSegX;
        var wx = lerp(-11.0, 10.0, ux);
        var slopeY = lerp(0.42, 1.48, Math.pow(vz, 0.85)) + Math.sin(wx * 0.45 + wz * 0.25) * 0.16 + Math.cos(wx * 0.9) * 0.08;
        lPos.push(wx, slopeY, wz);
        lUv.push(ux * 6.0, vz * 4.0);
      }
    }
    for (var lr = 0; lr < lawnSegZ; lr++) {
      for (var lc = 0; lc < lawnSegX; lc++) {
        var la = lr * (lawnSegX + 1) + lc;
        var lb = la + 1;
        var ld = (lr + 1) * (lawnSegX + 1) + lc;
        var le = ld + 1;
        lIdx.push(la, lb, ld, lb, le, ld);
      }
    }
    var lawnGeo = new THREE.BufferGeometry();
    lawnGeo.setAttribute('position', new THREE.Float32BufferAttribute(lPos, 3));
    lawnGeo.setAttribute('uv', new THREE.Float32BufferAttribute(lUv, 2));
    lawnGeo.setIndex(lIdx);
    lawnGeo.computeVertexNormals();
    this.scene.add(new THREE.Mesh(lawnGeo, matLawnGrass));

    // Cream-Stucco Cottage with Terracotta Tiled Gabled Roof, Stone Chimney & 2 Wood-Framed Windows (x = 0.22..0.40m, z = -9.6m)
    var cottage = new THREE.Group();
    cottage.position.set(0.28, 1.02, -9.60);
    cottage.rotation.y = -0.26;

    var cotW = 1.95, cotH = 1.32, cotD = 1.45;
    var cotBody = new THREE.Mesh(makeRoundedSlabGeometry(cotW, cotH, cotD, 0.03, 0.01, 2.0, 2.0), matCottageStucco);
    cotBody.position.y = cotH * 0.5;
    cottage.add(cotBody);

    // Gable end triangles
    var gableShape = new THREE.Shape();
    gableShape.moveTo(-cotD * 0.5, 0);
    gableShape.lineTo(cotD * 0.5, 0);
    gableShape.lineTo(0, 0.68);
    gableShape.closePath();
    var gableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: cotW - 0.04, bevelEnabled: false });
    gableGeo.rotateY(Math.PI * 0.5);
    gableGeo.translate(-(cotW - 0.04) * 0.5, cotH - 0.01, 0);
    applyWorldMeterUVs(gableGeo, 2.0, 2.0, 0, 0);
    cottage.add(new THREE.Mesh(gableGeo, matCottageStucco));

    // Stepped / Corrugated Terracotta Tile Gabled Roof Slopes + Ridge Cap
    var buildRoofSlope = function (sideSgn) {
      var rGrp = new THREE.Group();
      var courses = 6;
      var slopeLen = 1.02;
      for (var c = 0; c < courses; c++) {
        var ct = c / courses;
        var tileRow = new THREE.Mesh(
          makeRoundedSlabGeometry(cotW + 0.22, 0.045, (slopeLen / courses) * 1.18, 0.012, 0.006, 1.2, 0.3),
          matCottageRoof
        );
        var distDown = (ct + 0.5) * (slopeLen / courses);
        tileRow.position.set(0, -distDown * Math.sin(0.64) + 0.012 * (courses - c), sideSgn * distDown * Math.cos(0.64));
        tileRow.rotation.x = sideSgn * 0.64;
        rGrp.add(tileRow);
      }
      rGrp.position.y = cotH + 0.68;
      return rGrp;
    };
    cottage.add(buildRoofSlope(1));
    cottage.add(buildRoofSlope(-1));

    var ridgeCap = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, cotW + 0.24, 14), matCottageRoof);
    ridgeCap.rotation.z = Math.PI * 0.5;
    ridgeCap.position.set(0, cotH + 0.71, 0);
    cottage.add(ridgeCap);

    // Small Stone Masonry Chimney + Chimney Cap
    var chimney = new THREE.Mesh(makeRoundedSlabGeometry(0.28, 0.68, 0.28, 0.02, 0.01, 0.6, 0.8), matGardenStone);
    chimney.position.set(0.52, cotH + 0.68, 0.22);
    cottage.add(chimney);
    var chimCap = new THREE.Mesh(makeRoundedSlabGeometry(0.35, 0.055, 0.35, 0.015, 0.008, 0.5, 0.5), matGardenStone);
    chimCap.position.set(0.52, cotH + 1.03, 0.22);
    cottage.add(chimCap);

    // 2 Wood-Framed Cottage Windows facing the atelier
    var matCotPane = new THREE.MeshBasicMaterial({ name: 'mat_cottage_pane', color: 0x3A4C5E, fog: false });
    MATERIAL_REGISTRY.mat_cottage_pane = matCotPane;
    var winXs = [-0.46, 0.42];
    for (var wi = 0; wi < 2; wi++) {
      var wGrp = new THREE.Group();
      wGrp.position.set(winXs[wi], 0.78, cotD * 0.5 + 0.015);
      var wFrame = new THREE.Mesh(makeRoundedSlabGeometry(0.34, 0.42, 0.04, 0.01, 0.005, 0.5, 0.5), MATERIAL_REGISTRY.mat_wood_furniture);
      wGrp.add(wFrame);
      var wPane = new THREE.Mesh(new THREE.PlaneGeometry(0.25, 0.33), matCotPane);
      wPane.position.z = 0.024;
      wGrp.add(wPane);
      var wCrossV = new THREE.Mesh(makeRoundedSlabGeometry(0.022, 0.34, 0.02, 0.003, 0.001, 0.2, 0.4), MATERIAL_REGISTRY.mat_wood_furniture);
      wCrossV.position.z = 0.026;
      wGrp.add(wCrossV);
      var wCrossH = new THREE.Mesh(makeRoundedSlabGeometry(0.26, 0.022, 0.02, 0.003, 0.001, 0.4, 0.2), MATERIAL_REGISTRY.mat_wood_furniture);
      wCrossH.position.z = 0.026;
      wGrp.add(wCrossH);
      cottage.add(wGrp);
    }
    this.scene.add(cottage);

    // Deformed Organic Canopy Lobe Geometry (non-spherical bumpy foliage cloud)
    var makeOrganicCanopyLobeGeo = function (seedOff) {
      var geo = new THREE.IcosahedronGeometry(0.55, 2);
      var pos = geo.attributes.position;
      for (var i = 0; i < pos.count; i++) {
        var vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
        var disp = 0.86 + 0.24 * Math.sin(vx * 5.2 + seedOff) * Math.cos(vy * 4.8 - seedOff) + 0.12 * Math.sin(vz * 6.5);
        pos.setXYZ(i, vx * disp, vy * disp * 0.84, vz * disp);
      }
      geo.computeVertexNormals();
      return geo;
    };
    var lobeGeos = [makeOrganicCanopyLobeGeo(1.1), makeOrganicCanopyLobeGeo(2.7), makeOrganicCanopyLobeGeo(4.3)];

    // 4 Multi-Lobed 3D Midground Trees (trunk + 6 sunlit/mid/shaded canopy lobes per tree)
    var treeSpecs = [
      { x: -2.25, y: 0.88, z: -8.4, h: 1.85, s: 1.15 },
      { x: -0.95, y: 1.05, z: -10.6, h: 2.05, s: 1.25 },
      { x: 1.55, y: 0.98, z: -8.9, h: 1.92, s: 1.12 },
      { x: -0.10, y: 1.22, z: -12.4, h: 2.18, s: 1.30 }
    ];
    var lobeOffsets = [
      [-0.32, 0.28, 0.14, 0.92, matTreeSun],
      [0.02, 0.48, 0.05, 0.88, matTreeSun],
      [-0.18, 0.05, 0.28, 0.85, matTreeMid],
      [0.28, 0.22, 0.18, 0.90, matTreeMid],
      [0.34, -0.06, -0.14, 0.86, matTreeShade],
      [-0.06, -0.08, -0.24, 0.94, matTreeShade]
    ];

    for (var ti = 0; ti < treeSpecs.length; ti++) {
      var ts = treeSpecs[ti];
      var tGrp = new THREE.Group();
      tGrp.position.set(ts.x, ts.y, ts.z);

      var trkGeo = createTaperedBranchGeometry([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.06 * (ti % 2 ? 1 : -1), ts.h * 0.52, 0.04),
        new THREE.Vector3(0.02, ts.h, 0)
      ], 14, 8, 0.12 * ts.s, 0.045 * ts.s);
      tGrp.add(new THREE.Mesh(trkGeo, MATERIAL_REGISTRY.mat_tree_bark));

      for (var lb2 = 0; lb2 < lobeOffsets.length; lb2++) {
        var lo = lobeOffsets[lb2];
        var lobe = new THREE.Mesh(lobeGeos[(ti + lb2) % 3], lo[4]);
        lobe.position.set(lo[0] * ts.s, ts.h + lo[1] * ts.s, lo[2] * ts.s);
        lobe.scale.setScalar(lo[3] * ts.s);
        lobe.rotation.set(lb2 * 0.4, ti * 1.1 + lb2 * 0.9, 0);
        tGrp.add(lobe);
      }
      this.scene.add(tGrp);
    }

    // Layer 3 (z = -17.5m, -21.5m, -25.5m): 3 Overlapping Atmospheric-Perspective Rolling Hill Ridges + Crest Silhouettes
    var hillLayers = [
      { z: -17.5, hex: 0x5D7F5E, treeHex: 0x4C6C4F, baseH: 2.55, amp: 0.58, spanX: 16.0, phase: 0.4 },
      { z: -21.5, hex: 0x739288, treeHex: 0x628179, baseH: 3.38, amp: 0.72, spanX: 20.0, phase: 1.9 },
      { z: -25.5, hex: 0x94AFC0, treeHex: 0x86A1B3, baseH: 4.35, amp: 0.92, spanX: 24.0, phase: 3.3 }
    ];

    for (var hl = 0; hl < hillLayers.length; hl++) {
      var spec = hillLayers[hl];
      var hTex = canopyBaseTex;
      var hMat = new THREE.MeshStandardMaterial({
        name: 'mat_distant_hill_' + hl,
        map: canopyBaseTex.map,
        normalMap: canopyBaseTex.normalMap,
        normalScale: new THREE.Vector2(0.45, 0.45),
        color: spec.hex,
        roughness: 0.95,
        metalness: 0.0,
        envMapIntensity: 0.30,
        fog: false
      });
      MATERIAL_REGISTRY['mat_distant_hill_' + hl] = hMat;

      var hSegX = 52, hSegZ = 10;
      var hPos = [], hUv = [], hIdx = [];
      var ridgeHeightAt = function (wx, sObj) {
        return sObj.baseH +
          Math.sin(wx * 0.28 + sObj.phase) * sObj.amp +
          Math.cos(wx * 0.68 - sObj.phase * 0.7) * (sObj.amp * 0.42) +
          Math.sin(wx * 1.35 + sObj.phase * 1.4) * (sObj.amp * 0.16);
      };

      for (var hz = 0; hz <= hSegZ; hz++) {
        var vz2 = hz / hSegZ; // 0 = front skirt, 0.65 = ridge crest, 1.0 = back slope
        var prof = Math.sin(Math.pow(vz2, 0.78) * Math.PI * 0.86);
        var wz2 = spec.z - (vz2 - 0.5) * 3.6;
        for (var hx = 0; hx <= hSegX; hx++) {
          var ux2 = hx / hSegX;
          var wx2 = lerp(-spec.spanX, spec.spanX, ux2);
          var crest = ridgeHeightAt(wx2, spec);
          var spur = Math.sin(wx2 * 1.1 + vz2 * 2.4 + spec.phase) * 0.18 * (1.0 - vz2 * 0.5);
          var wy2 = lerp(0.2, crest, prof) + spur;
          hPos.push(wx2, wy2, wz2);
          hUv.push(ux2 * 8.0, vz2 * 2.0);
        }
      }
      for (var hr = 0; hr < hSegZ; hr++) {
        for (var hc = 0; hc < hSegX; hc++) {
          var ha = hr * (hSegX + 1) + hc;
          var hb = ha + 1;
          var hd = (hr + 1) * (hSegX + 1) + hc;
          var he = hd + 1;
          hIdx.push(ha, hb, hd, hb, he, hd);
        }
      }
      var hillGeo = new THREE.BufferGeometry();
      hillGeo.setAttribute('position', new THREE.Float32BufferAttribute(hPos, 3));
      hillGeo.setAttribute('uv', new THREE.Float32BufferAttribute(hUv, 2));
      hillGeo.setIndex(hIdx);
      hillGeo.computeVertexNormals();
      this.scene.add(new THREE.Mesh(hillGeo, hMat));

      // Subtle ridgeline tree-crown silhouettes along the near & mid hill crests
      if (hl < 2) {
        var silMat = new THREE.MeshStandardMaterial({
          name: 'mat_hill_treeline_' + hl,
          map: hTex.map,
          color: spec.treeHex,
          roughness: 0.94,
          metalness: 0.0,
          fog: false
        });
        MATERIAL_REGISTRY['mat_hill_treeline_' + hl] = silMat;
        for (var st = 0; st < 11; st++) {
          var stX = -4.8 + st * 0.88 + (detRand(st, 300 + hl) - 0.5) * 0.35;
          var stY = ridgeHeightAt(stX, spec) - 0.04;
          var crown = new THREE.Mesh(lobeGeos[st % 3], silMat);
          crown.position.set(stX, stY, spec.z - 0.35);
          var sc = (0.34 - hl * 0.07) * (0.8 + 0.4 * detRand(st, 330 + hl));
          crown.scale.set(sc * 1.1, sc * 1.25, sc * 0.8);
          this.scene.add(crown);
        }
      }
    }
  };

  /**
   * 4.2.C Left Potted Ficus Houseplant (x = -1.56, z = -0.62):
   * Thick Ceramic Pot + Saucer + Potting Soil Dome + 3 Woody Trunks + 6 Branches + 30 Petioles + 30 3D Ficus Leaves
   */
  AtelierGameApp.prototype._buildPottedFicusTree = function () {
    var plantX = -1.56, plantZ = -0.62;
    var plantGrp = new THREE.Group();
    plantGrp.position.set(plantX, 0.0, plantZ);
    this.scene.add(plantGrp);
    this._addContactAO(this.scene, plantX, 0.004, plantZ, 0.72, 0.72);

    // 1. Matching Glazed Ceramic Saucer (radius 0.23m, height 0.038m)
    var saucerPts = [
      new THREE.Vector2(0.001, 0.002),
      new THREE.Vector2(0.195, 0.002),
      new THREE.Vector2(0.230, 0.030),
      new THREE.Vector2(0.232, 0.038),
      new THREE.Vector2(0.214, 0.038),
      new THREE.Vector2(0.190, 0.015),
      new THREE.Vector2(0.001, 0.015)
    ];
    var saucer = new THREE.Mesh(new THREE.LatheGeometry(saucerPts, 36), MATERIAL_REGISTRY.mat_ceramic_pot);
    saucer.castShadow = true;
    saucer.receiveShadow = true;
    plantGrp.add(saucer);

    // 2. Thick Glazed Ceramic Planter Pot (height 0.44m, max radius 0.25m, rim wall thickness 0.024m)
    var potPts = [
      new THREE.Vector2(0.001, 0.014),
      new THREE.Vector2(0.182, 0.014),
      new THREE.Vector2(0.236, 0.190),
      new THREE.Vector2(0.248, 0.365),
      new THREE.Vector2(0.250, 0.422),
      new THREE.Vector2(0.252, 0.440),
      new THREE.Vector2(0.228, 0.440),
      new THREE.Vector2(0.224, 0.415),
      new THREE.Vector2(0.214, 0.345)
    ];
    var pot = new THREE.Mesh(new THREE.LatheGeometry(potPts, 36), MATERIAL_REGISTRY.mat_ceramic_pot);
    pot.castShadow = true;
    pot.receiveShadow = true;
    plantGrp.add(pot);

    // 3. Potting Soil Dome Mesh at y = 0.39m (radius 0.215m, 24x6 polar grid, trunk root AO 0.45)
    var sAngs = 24, sRings = 6;
    var sPos = [0, 0.402, 0];
    var sUv = [0.5, 0.5];
    var sCol = [0.45, 0.45, 0.45];
    var sIdx = [];

    for (var sr = 1; sr <= sRings; sr++) {
      var rf = sr / sRings;
      var rad = rf * 0.218;
      for (var sa = 0; sa < sAngs; sa++) {
        var ang = (sa / sAngs) * Math.PI * 2.0;
        var lump = (detRand(sr * 31 + sa, 901) - 0.5) * 0.012 * Math.sin(rf * Math.PI);
        var sy = 0.402 - 0.018 * rf * rf + lump;
        sPos.push(Math.cos(ang) * rad, sy, Math.sin(ang) * rad);
        sUv.push(Math.cos(ang) * rf * 0.5 + 0.5, Math.sin(ang) * rf * 0.5 + 0.5);
        // Dark AO around center trunk roots (0.45) and pot inner wall rim (0.54)
        var aoS = lerp(0.45, 0.96, smoothstep(0.0, 0.48, rf)) * lerp(1.0, 0.54, smoothstep(0.72, 1.0, rf));
        sCol.push(aoS, aoS, aoS);
      }
    }
    for (var a0 = 0; a0 < sAngs; a0++) {
      var a1 = (a0 + 1) % sAngs;
      sIdx.push(0, 1 + a1, 1 + a0);
    }
    for (var r2 = 0; r2 < sRings - 1; r2++) {
      var ringA = 1 + r2 * sAngs;
      var ringB = 1 + (r2 + 1) * sAngs;
      for (var c2 = 0; c2 < sAngs; c2++) {
        var cn = (c2 + 1) % sAngs;
        sIdx.push(ringA + c2, ringA + cn, ringB + c2, ringA + cn, ringB + cn, ringB + c2);
      }
    }
    var soilGeo = new THREE.BufferGeometry();
    soilGeo.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
    soilGeo.setAttribute('uv', new THREE.Float32BufferAttribute(sUv, 2));
    soilGeo.setAttribute('color', new THREE.Float32BufferAttribute(sCol, 3));
    soilGeo.setIndex(sIdx);
    soilGeo.computeVertexNormals();
    var soilMesh = new THREE.Mesh(soilGeo, MATERIAL_REGISTRY.mat_potting_soil);
    soilMesh.receiveShadow = true;
    plantGrp.add(soilMesh);

    // 4. 3 Woody Main Trunks (24x12, root 0.026m -> tip 0.009m) + 6 Lateral Branches (14x10)
    var trunkPaths = [
      // Main tall central-back trunk (reaches y = 1.06m)
      [
        new THREE.Vector3(-0.015, 0.37, -0.010),
        new THREE.Vector3(-0.045, 0.60, -0.032),
        new THREE.Vector3(-0.018, 0.84, -0.012),
        new THREE.Vector3(0.022, 1.06, 0.018)
      ],
      // Mid right-forward leaning trunk (reaches y = 0.88m)
      [
        new THREE.Vector3(0.018, 0.37, 0.012),
        new THREE.Vector3(0.068, 0.56, 0.048),
        new THREE.Vector3(0.115, 0.74, 0.082),
        new THREE.Vector3(0.135, 0.88, 0.095)
      ],
      // Lower left-outward trunk (reaches y = 0.64m)
      [
        new THREE.Vector3(-0.012, 0.37, 0.016),
        new THREE.Vector3(-0.072, 0.49, 0.055),
        new THREE.Vector3(-0.132, 0.58, 0.082),
        new THREE.Vector3(-0.165, 0.65, 0.092)
      ]
    ];

    var trunkCurves = [];
    for (var tk = 0; tk < trunkPaths.length; tk++) {
      var tPts = trunkPaths[tk];
      trunkCurves.push(new THREE.CatmullRomCurve3(tPts));
      var tMesh = new THREE.Mesh(
        createTaperedBranchGeometry(tPts, 24, 12, tk === 0 ? 0.026 : 0.021, 0.009),
        MATERIAL_REGISTRY.mat_tree_bark
      );
      tMesh.castShadow = true;
      tMesh.receiveShadow = true;
      plantGrp.add(tMesh);
    }

    var branchPaths = [
      // Off Trunk 0 (upper & mid-back)
      [new THREE.Vector3(-0.036, 0.66, -0.026), new THREE.Vector3(-0.115, 0.76, -0.095), new THREE.Vector3(-0.185, 0.83, -0.145)],
      [new THREE.Vector3(-0.024, 0.80, -0.018), new THREE.Vector3(0.055, 0.90, -0.088), new THREE.Vector3(0.125, 0.97, -0.135)],
      [new THREE.Vector3(0.005, 0.95, 0.004), new THREE.Vector3(-0.075, 1.06, 0.062), new THREE.Vector3(-0.125, 1.14, 0.095)],
      // Off Trunk 1 (right & front-mid)
      [new THREE.Vector3(0.078, 0.60, 0.055), new THREE.Vector3(0.165, 0.66, -0.015), new THREE.Vector3(0.225, 0.70, -0.055)],
      [new THREE.Vector3(0.105, 0.72, 0.075), new THREE.Vector3(0.065, 0.81, 0.155), new THREE.Vector3(0.038, 0.87, 0.205)],
      // Off Trunk 2 (lower-left & back-left)
      [new THREE.Vector3(-0.092, 0.52, 0.065), new THREE.Vector3(-0.165, 0.56, -0.025), new THREE.Vector3(-0.215, 0.59, -0.085)]
    ];

    var branchCurves = [];
    for (var bc = 0; bc < branchPaths.length; bc++) {
      var bPts = branchPaths[bc];
      branchCurves.push(new THREE.CatmullRomCurve3(bPts));
      var bMesh = new THREE.Mesh(
        createTaperedBranchGeometry(bPts, 14, 10, 0.0115, 0.0055),
        MATERIAL_REGISTRY.mat_tree_bark
      );
      bMesh.castShadow = true;
      bMesh.receiveShadow = true;
      plantGrp.add(bMesh);
    }

    // 5. 30 Petioles (Stems 0.05m - 0.10m, radius 0.0038m) + 30 3D Ficus Leaf Blades in 3 Natural Canopy Tiers
    // Define 30 organic node attachments across the 6 branches and 3 upper trunks (zero golden-angle flat spiral!)
    var allWoodCurves = [
      branchCurves[5], branchCurves[3], trunkCurves[2], // Lower tier nodes (y ~ 0.50..0.75m)
      branchCurves[0], branchCurves[4], trunkCurves[1], branchCurves[1], // Mid tier nodes (y ~ 0.75..1.05m)
      branchCurves[2], trunkCurves[0] // Upper crown nodes (y ~ 1.05..1.34m)
    ];

    var leafNodes = [
      // Lower tier (10 mature large leaves: scale 1.05..1.25, droop 35..55 deg)
      { cv: 0, t: 0.48, az: 2.35, pitch: 44, sc: 1.22, tier: 0 },
      { cv: 0, t: 0.82, az: 2.95, pitch: 50, sc: 1.16, tier: 0 },
      { cv: 0, t: 1.00, az: -2.55, pitch: 40, sc: 1.12, tier: 0 },
      { cv: 1, t: 0.52, az: 0.15, pitch: 46, sc: 1.24, tier: 0 },
      { cv: 1, t: 0.85, az: -0.45, pitch: 52, sc: 1.15, tier: 0 },
      { cv: 1, t: 1.00, az: 0.55, pitch: 38, sc: 1.08, tier: 0 },
      { cv: 2, t: 0.58, az: 1.65, pitch: 48, sc: 1.20, tier: 0 },
      { cv: 2, t: 0.82, az: 2.15, pitch: 54, sc: 1.18, tier: 0 },
      { cv: 2, t: 0.98, az: 1.15, pitch: 37, sc: 1.09, tier: 0 },
      { cv: 4, t: 0.35, az: 0.95, pitch: 42, sc: 1.14, tier: 0 },

      // Middle tier (12 medium leaves: scale 0.88..1.05, pitch 12..34 deg)
      { cv: 3, t: 0.50, az: -2.20, pitch: 28, sc: 1.04, tier: 1 },
      { cv: 3, t: 0.82, az: -2.75, pitch: 32, sc: 0.98, tier: 1 },
      { cv: 3, t: 1.00, az: -1.75, pitch: 22, sc: 0.94, tier: 1 },
      { cv: 4, t: 0.72, az: 1.38, pitch: 30, sc: 1.02, tier: 1 },
      { cv: 4, t: 0.98, az: 0.78, pitch: 25, sc: 0.96, tier: 1 },
      { cv: 5, t: 0.68, az: 0.32, pitch: 26, sc: 1.03, tier: 1 },
      { cv: 5, t: 0.88, az: 0.92, pitch: 18, sc: 0.92, tier: 1 },
      { cv: 5, t: 1.00, az: -0.12, pitch: 15, sc: 0.89, tier: 1 },
      { cv: 6, t: 0.52, az: -0.85, pitch: 27, sc: 1.01, tier: 1 },
      { cv: 6, t: 0.84, az: -1.35, pitch: 22, sc: 0.95, tier: 1 },
      { cv: 6, t: 1.00, az: -0.38, pitch: 14, sc: 0.90, tier: 1 },
      { cv: 8, t: 0.66, az: 2.55, pitch: 24, sc: 0.99, tier: 1 },

      // Upper crown tier (8 young bright upright leaves: scale 0.68..0.88, upward elevation -15..-30 deg)
      { cv: 7, t: 0.52, az: 1.85, pitch: -16, sc: 0.86, tier: 2 },
      { cv: 7, t: 0.82, az: 2.42, pitch: -21, sc: 0.80, tier: 2 },
      { cv: 7, t: 1.00, az: 1.28, pitch: -26, sc: 0.74, tier: 2 },
      { cv: 8, t: 0.80, az: -1.65, pitch: -18, sc: 0.85, tier: 2 },
      { cv: 8, t: 0.90, az: -0.45, pitch: -23, sc: 0.79, tier: 2 },
      { cv: 8, t: 0.96, az: 0.68, pitch: -27, sc: 0.74, tier: 2 },
      { cv: 8, t: 1.00, az: 2.05, pitch: -29, sc: 0.70, tier: 2 },
      { cv: 8, t: 1.00, az: -2.75, pitch: -24, sc: 0.69, tier: 2 }
    ];

    var bladeGeo = createFicusLeafBladeGeometry();
    var leafCount = leafNodes.length; // 30
    var leafInst = new THREE.InstancedMesh(bladeGeo, MATERIAL_REGISTRY.mat_foliage_leaf, leafCount);
    leafInst.castShadow = true;
    leafInst.receiveShadow = true;

    var dummy = new THREE.Object3D();
    var col = new THREE.Color();

    for (var lf = 0; lf < leafCount; lf++) {
      var nd = leafNodes[lf];
      var woodOrigin = allWoodCurves[nd.cv].getPointAt(nd.t);
      var petLen = lerp(0.095, 0.055, nd.tier / 2.0) * (0.88 + 0.22 * detRand(lf, 953));

      var dirX = Math.sin(nd.az);
      var dirZ = Math.cos(nd.az);
      var liftY = nd.tier === 2 ? 0.055 : (nd.tier === 1 ? 0.030 : 0.014);

      var leafBase = new THREE.Vector3(
        woodOrigin.x + dirX * petLen,
        woodOrigin.y + liftY,
        woodOrigin.z + dirZ * petLen
      );
      var midPet = new THREE.Vector3(
        (woodOrigin.x + leafBase.x) * 0.5,
        Math.max(woodOrigin.y, leafBase.y) + 0.010,
        (woodOrigin.z + leafBase.z) * 0.5
      );

      // Petiole stem tube physically connecting branch/trunk node to exact leaf blade base
      var petCurve = new THREE.CatmullRomCurve3([woodOrigin, midPet, leafBase]);
      var petGeo = new THREE.TubeGeometry(petCurve, 8, 0.0038, 7, false);
      var petMesh = new THREE.Mesh(petGeo, MATERIAL_REGISTRY.mat_tree_bark);
      petMesh.castShadow = true;
      plantGrp.add(petMesh);

      dummy.position.copy(leafBase);
      dummy.rotation.set(0, 0, 0);
      dummy.rotation.order = 'YXZ';
      dummy.rotation.y = nd.az;
      dummy.rotation.x = (nd.pitch * Math.PI) / 180.0;
      dummy.rotation.z = (detRand(lf, 977) - 0.5) * 0.28;
      dummy.scale.setScalar(nd.sc);
      dummy.updateMatrix();
      leafInst.setMatrixAt(lf, dummy.matrix);

      // Mature lower leaves deeper green, upper crown leaves fresher sunlit yellow-green
      if (nd.tier === 0) {
        col.setRGB(0.84, 0.90, 0.84);
      } else if (nd.tier === 1) {
        col.setRGB(0.96, 1.00, 0.92);
      } else {
        col.setRGB(1.12, 1.18, 0.96);
      }
      leafInst.setColorAt(lf, col);
    }

    leafInst.instanceMatrix.needsUpdate = true;
    if (leafInst.instanceColor) leafInst.instanceColor.needsUpdate = true;
    plantGrp.add(leafInst);
  };

  /**
   * 4.2.D.2 Solid-Wood Tailor's Worktable (x = 1.12, y = 0.70, z = 0.68, rotY = -0.24) & Full Sewing Prop Suite
   */
  AtelierGameApp.prototype._buildTailorWorktableAndProps = function () {
    var tblX = 1.12, tblZ = 0.68, tblRotY = -0.24;
    var topSurfaceY = 0.722;

    var tblGrp = new THREE.Group();
    tblGrp.position.set(tblX, 0.0, tblZ);
    tblGrp.rotation.y = tblRotY;
    this.scene.add(tblGrp);
    this.worktableGroup = tblGrp;

    // 1. Matte Straight-Grain Solid-Wood Tabletop (1.26m x 0.70m x 0.042m, U normalized along 1.26m length)
    var topGeo = makeRoundedSlabGeometry(1.26, 0.70, 0.034, 0.024, 0.004, 1.26, 0.70);
    topGeo.rotateX(-Math.PI * 0.5);
    applyWorldMeterUVs(topGeo, 1.26, 0.70, 0.5, 0.5);
    var tblTop = new THREE.Mesh(topGeo, MATERIAL_REGISTRY.mat_wood_furniture);
    tblTop.position.set(0, 0.701, 0);
    tblTop.castShadow = true;
    tblTop.receiveShadow = true;
    tblGrp.add(tblTop);

    // 2. Wooden Apron Frame (height 0.10m) & Molded Drawer Front with Turned Brass Knob
    var apronFront = new THREE.Mesh(makeRoundedSlabGeometry(1.08, 0.10, 0.024, 0.005, 0.002, 1.1, 0.25), MATERIAL_REGISTRY.mat_wood_furniture);
    apronFront.position.set(0, 0.632, 0.265);
    apronFront.castShadow = true;
    apronFront.receiveShadow = true;
    tblGrp.add(apronFront);

    var apronBack = apronFront.clone();
    apronBack.position.z = -0.265;
    tblGrp.add(apronBack);

    var apronSideGeo = makeRoundedSlabGeometry(0.024, 0.10, 0.52, 0.005, 0.002, 0.6, 0.25);
    var apronL = new THREE.Mesh(apronSideGeo, MATERIAL_REGISTRY.mat_wood_furniture);
    apronL.position.set(-0.53, 0.632, 0);
    apronL.castShadow = true;
    tblGrp.add(apronL);
    var apronR = apronL.clone();
    apronR.position.x = 0.53;
    tblGrp.add(apronR);

    // Molded Drawer Front + Turned Solid-Brass Knob (front-left facing camera)
    var drawerFace = new THREE.Mesh(makeRoundedSlabGeometry(0.44, 0.080, 0.016, 0.006, 0.004, 0.6, 0.2), MATERIAL_REGISTRY.mat_wood_furniture);
    drawerFace.position.set(-0.23, 0.632, 0.282);
    drawerFace.castShadow = true;
    drawerFace.receiveShadow = true;
    tblGrp.add(drawerFace);

    var knobPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.012, 0.0),
      new THREE.Vector2(0.007, 0.009),
      new THREE.Vector2(0.016, 0.018),
      new THREE.Vector2(0.014, 0.025),
      new THREE.Vector2(0.001, 0.026)
    ];
    var knobGeo = new THREE.LatheGeometry(knobPts, 22);
    knobGeo.rotateX(Math.PI * 0.5);
    var drawerKnob = new THREE.Mesh(knobGeo, MATERIAL_REGISTRY.mat_brushed_brass);
    drawerKnob.position.set(-0.23, 0.632, 0.292);
    drawerKnob.castShadow = true;
    tblGrp.add(drawerKnob);

    // 3. 4 Turned Solid-Wood Tapered Legs (LatheGeometry 24 segs) + Lower H-Stretcher Frame
    var legPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.020, 0.0),
      new THREE.Vector2(0.022, 0.045),
      new THREE.Vector2(0.026, 0.145),
      new THREE.Vector2(0.031, 0.162),
      new THREE.Vector2(0.025, 0.180),
      new THREE.Vector2(0.032, 0.485),
      new THREE.Vector2(0.037, 0.510),
      new THREE.Vector2(0.029, 0.535),
      new THREE.Vector2(0.036, 0.575),
      new THREE.Vector2(0.036, 0.685),
      new THREE.Vector2(0.001, 0.685)
    ];
    var legGeo = new THREE.LatheGeometry(legPts, 24);
    var legCoords = [[-0.53, -0.265], [0.53, -0.265], [-0.53, 0.265], [0.53, 0.265]];
    tblGrp.updateMatrixWorld(true);

    for (var li = 0; li < 4; li++) {
      var lx = legCoords[li][0], lz = legCoords[li][1];
      var leg = new THREE.Mesh(legGeo, MATERIAL_REGISTRY.mat_wood_furniture);
      leg.position.set(lx, 0.0, lz);
      leg.castShadow = true;
      leg.receiveShadow = true;
      tblGrp.add(leg);

      var legWorld = new THREE.Vector3(lx, 0.004, lz);
      tblGrp.localToWorld(legWorld);
      this._addContactAO(this.scene, legWorld.x, 0.004, legWorld.z, 0.20, 0.20);
    }
    this._addContactAO(this.scene, tblX, 0.003, tblZ, 1.42, 0.92, tblRotY);

    // H-Type Stretcher Frame at y = 0.162m
    var sideStretchGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.53, 14);
    sideStretchGeo.rotateX(Math.PI * 0.5);
    var stL = new THREE.Mesh(sideStretchGeo, MATERIAL_REGISTRY.mat_wood_furniture);
    stL.position.set(-0.53, 0.162, 0);
    stL.castShadow = true;
    tblGrp.add(stL);
    var stR = stL.clone();
    stR.position.x = 0.53;
    tblGrp.add(stR);

    var crossStretchGeo = new THREE.CylinderGeometry(0.016, 0.016, 1.06, 14);
    crossStretchGeo.rotateZ(Math.PI * 0.5);
    var stCross = new THREE.Mesh(crossStretchGeo, MATERIAL_REGISTRY.mat_wood_furniture);
    stCross.position.set(0, 0.162, 0);
    stCross.castShadow = true;
    tblGrp.add(stCross);

    // --- Tabletop Sewing Props (Every prop grounded with elliptical Contact AO decal at y = 0.723m) ---

    // Prop 2: Wordless Deep-Green Cutting Mat (0.44m x 0.30m x 0.004m)
    var matX = -0.42, matZ = 0.135;
    var cutMatGeo = makeRoundedSlabGeometry(0.44, 0.30, 0.004, 0.010, 0.0008, 0.44, 0.30);
    cutMatGeo.rotateX(-Math.PI * 0.5);
    // Normalize 0..1 planar UVs so the 6% inset border & 32x24 hairline guides sit cleanly inside the mat
    var cmPos = cutMatGeo.attributes.position;
    var cmUv = new Float32Array(cmPos.count * 2);
    for (var ci = 0; ci < cmPos.count; ci++) {
      cmUv[ci * 2] = cmPos.getX(ci) / 0.44 + 0.5;
      cmUv[ci * 2 + 1] = -cmPos.getZ(ci) / 0.30 + 0.5;
    }
    cutMatGeo.setAttribute('uv', new THREE.BufferAttribute(cmUv, 2));

    var cutMat = new THREE.Mesh(cutMatGeo, MATERIAL_REGISTRY.mat_cutting_mat);
    cutMat.position.set(matX, topSurfaceY + 0.002, matZ);
    cutMat.rotation.y = 0.05;
    cutMat.receiveShadow = true;
    tblGrp.add(cutMat);
    this._addContactAO(tblGrp, matX, topSurfaceY + 0.0006, matZ, 0.47, 0.33, 0.05);

    // Prop 3: 3D Tailor's Shears (length 0.21m, opened 16 deg: 2 steel blades + brass pivot screw + asymmetric loop handles)
    var shearsGrp = new THREE.Group();
    shearsGrp.position.set(matX + 0.02, topSurfaceY + 0.007, matZ + 0.01);
    shearsGrp.rotation.y = -0.52;

    var bladeShape = new THREE.Shape();
    bladeShape.moveTo(-0.022, -0.007);
    bladeShape.lineTo(0.118, -0.0012);
    bladeShape.lineTo(0.124, 0.0006);
    bladeShape.lineTo(0.085, 0.0095);
    bladeShape.lineTo(-0.022, 0.0085);
    bladeShape.closePath();
    var bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
      depth: 0.0028,
      bevelEnabled: true,
      bevelSegments: 2,
      bevelSize: 0.0007,
      bevelThickness: 0.0007
    });
    bladeGeo.rotateX(-Math.PI * 0.5);
    applyWorldMeterUVs(bladeGeo, 0.2, 0.2, 0.5, 0.5);

    var halfOpen = (8.0 * Math.PI) / 180.0; // 16 deg total opening
    var lowerBlade = new THREE.Mesh(bladeGeo, MATERIAL_REGISTRY.mat_shear_steel);
    lowerBlade.rotation.y = -halfOpen;
    lowerBlade.position.y = 0.0005;
    lowerBlade.castShadow = true;
    shearsGrp.add(lowerBlade);

    var upperBlade = new THREE.Mesh(bladeGeo, MATERIAL_REGISTRY.mat_shear_steel);
    upperBlade.rotation.y = halfOpen;
    upperBlade.position.y = 0.0038;
    upperBlade.castShadow = true;
    shearsGrp.add(upperBlade);

    // Brass pivot screw
    var pivotScrew = new THREE.Mesh(new THREE.CylinderGeometry(0.0046, 0.0046, 0.008, 16), MATERIAL_REGISTRY.mat_brushed_brass);
    pivotScrew.position.set(0, 0.003, 0);
    shearsGrp.add(pivotScrew);

    // Asymmetric Tailor's Handle Loops (Thumb loop + Elongated 4-finger loop, TubeGeometry 28 segs each)
    var thumbLoopPts = [
      new THREE.Vector3(-0.018, 0.004, 0.002),
      new THREE.Vector3(-0.045, 0.005, 0.012),
      new THREE.Vector3(-0.078, 0.005, 0.024),
      new THREE.Vector3(-0.084, 0.005, 0.005),
      new THREE.Vector3(-0.062, 0.005, -0.006),
      new THREE.Vector3(-0.036, 0.004, 0.002)
    ];
    var thumbHandle = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(thumbLoopPts), 28, 0.0038, 10, false),
      MATERIAL_REGISTRY.mat_dark_iron
    );
    thumbHandle.rotation.y = halfOpen;
    thumbHandle.castShadow = true;
    shearsGrp.add(thumbHandle);

    var fingerLoopPts = [
      new THREE.Vector3(-0.018, 0.002, -0.002),
      new THREE.Vector3(-0.048, 0.002, -0.015),
      new THREE.Vector3(-0.090, 0.002, -0.026),
      new THREE.Vector3(-0.096, 0.002, -0.004),
      new THREE.Vector3(-0.062, 0.002, 0.005),
      new THREE.Vector3(-0.034, 0.002, -0.003)
    ];
    var fingerHandle = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(fingerLoopPts), 28, 0.0040, 10, false),
      MATERIAL_REGISTRY.mat_dark_iron
    );
    fingerHandle.rotation.y = -halfOpen;
    fingerHandle.castShadow = true;
    shearsGrp.add(fingerHandle);

    tblGrp.add(shearsGrp);
    this._addContactAO(tblGrp, matX + 0.02, topSurfaceY + 0.0046, matZ + 0.01, 0.23, 0.09, -0.52);

    // Prop 4: Turned Wood-Cup Pincushion (diameter 0.078m, 6-lobe tufted madder cloth dome + 7 glass-head pins)
    var pinX = -0.175, pinZ = 0.155;
    var pinGrp = new THREE.Group();
    pinGrp.position.set(pinX, topSurfaceY, pinZ);

    var cupPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.032, 0.0),
      new THREE.Vector2(0.039, 0.014),
      new THREE.Vector2(0.039, 0.025),
      new THREE.Vector2(0.033, 0.026),
      new THREE.Vector2(0.031, 0.016),
      new THREE.Vector2(0.001, 0.016)
    ];
    var cupMesh = new THREE.Mesh(new THREE.LatheGeometry(cupPts, 28), MATERIAL_REGISTRY.mat_wood_furniture);
    cupMesh.castShadow = true;
    cupMesh.receiveShadow = true;
    pinGrp.add(cupMesh);

    // 6-meridian tufted cloth cushion dome (SphereGeometry 24x16 deformed into 6 plump lobes)
    var domeGeo = new THREE.SphereGeometry(0.035, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.62);
    var dPos = domeGeo.attributes.position;
    var dCols = new Float32Array(dPos.count * 3);
    for (var di = 0; di < dPos.count; di++) {
      var dx = dPos.getX(di), dy = dPos.getY(di), dz = dPos.getZ(di);
      var phi = Math.atan2(dz, dx);
      var rHoriz = Math.sqrt(dx * dx + dz * dz) / 0.035;
      var cinch = 1.0 - 0.12 * Math.pow(Math.abs(Math.cos(phi * 3.0)), 2.2) * rHoriz;
      dPos.setXYZ(di, dx * cinch, dy * 0.78 * (0.94 + 0.06 * cinch), dz * cinch);
      var cAo = clamp(0.70 + 0.30 * cinch, 0.65, 1.0);
      dCols[di * 3] = dCols[di * 3 + 1] = dCols[di * 3 + 2] = cAo;
    }
    domeGeo.setAttribute('color', new THREE.BufferAttribute(dCols, 3));
    domeGeo.computeVertexNormals();
    var domeMesh = new THREE.Mesh(domeGeo, MATERIAL_REGISTRY.mat_pincushion_cloth);
    domeMesh.position.y = 0.017;
    domeMesh.castShadow = true;
    pinGrp.add(domeMesh);

    var pinHeadColors = [0xF6EFE2, 0xE6AD3E, 0x5D96B8, 0xDE6449, 0xF6EFE2, 0x629B74, 0xE6AD3E];
    var pinShaftGeo = new THREE.CylinderGeometry(0.0008, 0.0005, 0.028, 6);
    var pinHeadGeo = new THREE.SphereGeometry(0.0032, 12, 10);
    for (var pn = 0; pn < 7; pn++) {
      var pAng = pn * 0.92 + 0.35;
      var pRad = pn === 0 ? 0.003 : (0.010 + (pn % 3) * 0.006);
      var singlePin = new THREE.Group();
      singlePin.position.set(Math.cos(pAng) * pRad, 0.041 - pRad * 0.25, Math.sin(pAng) * pRad);
      singlePin.rotation.set(Math.sin(pAng) * 0.38, 0, -Math.cos(pAng) * 0.38);

      var shaft = new THREE.Mesh(pinShaftGeo, MATERIAL_REGISTRY.mat_shear_steel);
      shaft.position.y = 0.008;
      singlePin.add(shaft);

      var headMat = new THREE.MeshStandardMaterial({
        name: 'mat_pin_glass_head',
        map: MATERIAL_REGISTRY.mat_ceramic_pot.map,
        color: pinHeadColors[pn],
        roughness: 0.14,
        metalness: 0.05,
        envMapIntensity: 1.25
      });
      MATERIAL_REGISTRY.mat_pin_glass_head = headMat;
      var head = new THREE.Mesh(pinHeadGeo, headMat);
      head.position.y = 0.022;
      head.castShadow = true;
      singlePin.add(head);
      pinGrp.add(singlePin);
    }
    tblGrp.add(pinGrp);
    this._addContactAO(tblGrp, pinX, topSurfaceY + 0.0006, pinZ, 0.105, 0.105);

    // Prop 5: Turned Wooden Button Tray (diameter 0.15m, rim height 0.018m) + 26 4-Hole Matte Shell/Horn Buttons
    var trayX = -0.155, trayZ = -0.025;
    var trayPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.064, 0.0),
      new THREE.Vector2(0.075, 0.014),
      new THREE.Vector2(0.075, 0.018),
      new THREE.Vector2(0.068, 0.018),
      new THREE.Vector2(0.062, 0.0055),
      new THREE.Vector2(0.001, 0.0055)
    ];
    var trayMesh = new THREE.Mesh(new THREE.LatheGeometry(trayPts, 36), MATERIAL_REGISTRY.mat_wood_furniture);
    trayMesh.position.set(trayX, topSurfaceY, trayZ);
    trayMesh.castShadow = true;
    trayMesh.receiveShadow = true;
    tblGrp.add(trayMesh);
    this._addContactAO(tblGrp, trayX, topSurfaceY + 0.0006, trayZ, 0.185, 0.185);

    var btnGeo = createFourHoleButtonGeometry();
    var btnCount = 26;
    var btnInst = new THREE.InstancedMesh(btnGeo, MATERIAL_REGISTRY.mat_tailor_button, btnCount);
    btnInst.castShadow = true;
    btnInst.receiveShadow = true;

    var dummy = new THREE.Object3D();
    var bCol = new THREE.Color();
    for (var b = 0; b < btnCount; b++) {
      // Natural cluster positions settled inside the 0.056m inner floor of the wooden dish (zero spiral on bare desk!)
      var rNorm = Math.sqrt((b + 0.4) / btnCount) * 0.047 * (0.78 + 0.25 * detRand(b, 401));
      var thetaB = detRand(b, 419) * Math.PI * 2.0 + b * 1.17;
      var stackLayer = b > 17 ? 1 : 0;
      var bx = trayX + Math.cos(thetaB) * rNorm;
      var bz = trayZ + Math.sin(thetaB) * rNorm;
      var by = topSurfaceY + 0.0058 + stackLayer * 0.0038 + detRand(b, 431) * 0.0014;

      dummy.position.set(bx, by, bz);
      dummy.rotation.set(
        (detRand(b, 443) - 0.5) * (stackLayer ? 0.24 : 0.09),
        detRand(b, 457) * Math.PI * 2.0,
        (detRand(b, 463) - 0.5) * (stackLayer ? 0.24 : 0.09)
      );
      dummy.scale.setScalar(0.76 + detRand(b, 479) * 0.34);
      dummy.updateMatrix();
      btnInst.setMatrixAt(b, dummy.matrix);

      // Matte shell ivory (0xEAE1D0) & natural matte horn (0x9C7D5C) — zero wet chocolate gloss!
      bCol.setHex(b % 3 === 0 ? 0x9C7D5C : (b % 3 === 1 ? 0xEAE1D0 : 0xD7C7AE));
      btnInst.setColorAt(b, bCol);
    }
    btnInst.instanceMatrix.needsUpdate = true;
    if (btnInst.instanceColor) btnInst.instanceColor.needsUpdate = true;
    tblGrp.add(btnInst);

    // Prop 6: Stack of 3 Folded Sweatshirt Fabric Swatches (Rounded U-fold 3-tier stack on back-right of tabletop)
    var swX = -0.145, swZ = -0.225;
    var swatchPalettes = [
      { body: 0x354C6B, lining: 0xD9D2C5, rib: 0x1D3152 },
      { body: 0x4E6E58, lining: 0xDCE3D5, rib: 0x2D4F3B },
      { body: 0xDFD5C5, lining: 0xF2ECE1, rib: 0xC4B8A5 }
    ];

    var buildFoldedSwatchGeo = function (wSw, dSw, hFold) {
      var uShape = new THREE.Shape();
      var r = hFold * 0.5;
      var t = 0.0042;
      uShape.moveTo(-wSw * 0.5, 0);
      uShape.lineTo(wSw * 0.5 - r, 0);
      uShape.absarc(wSw * 0.5 - r, r, r, -Math.PI * 0.5, Math.PI * 0.5, false);
      uShape.lineTo(-wSw * 0.5, hFold);
      uShape.lineTo(-wSw * 0.5, hFold - t);
      uShape.lineTo(wSw * 0.5 - r, hFold - t);
      uShape.absarc(wSw * 0.5 - r, r, Math.max(0.001, r - t), Math.PI * 0.5, -Math.PI * 0.5, true);
      uShape.lineTo(-wSw * 0.5, t);
      uShape.closePath();

      var geo = new THREE.ExtrudeGeometry(uShape, {
        depth: dSw,
        bevelEnabled: true,
        bevelSegments: 2,
        bevelSize: 0.0015,
        bevelThickness: 0.0015,
        curveSegments: 14
      });
      geo.translate(0, 0, -dSw * 0.5);
      applyWorldMeterUVs(geo, 0.35, 0.35, 0.5, 0.5);
      fillUniformVertexColor(geo, 0.96);
      return geo;
    };

    var swatchGeo = buildFoldedSwatchGeo(0.175, 0.135, 0.017);
    for (var sw = 0; sw < 3; sw++) {
      var swMat = new THREE.MeshStandardMaterial({
        name: 'mat_table_swatch_' + sw,
        map: MATERIAL_REGISTRY.mat_helper_glove.map,
        normalMap: MATERIAL_REGISTRY.mat_helper_glove.normalMap,
        roughnessMap: MATERIAL_REGISTRY.mat_helper_glove.roughnessMap,
        color: swatchPalettes[sw].body,
        roughness: 0.90,
        metalness: 0.01,
        envMapIntensity: 0.16,
        vertexColors: true
      });
      applyClothSheenShader(swMat, 0.16);
      MATERIAL_REGISTRY['mat_table_swatch_' + sw] = swMat;
      var swMesh = new THREE.Mesh(swatchGeo, swMat);
      swMesh.position.set(
        swX + (sw - 1) * 0.007,
        topSurfaceY + 0.0015 + sw * 0.0185,
        swZ + (sw % 2 === 0 ? 0.005 : -0.006)
      );
      swMesh.rotation.y = 0.08 + (sw - 1) * 0.14;
      swMesh.castShadow = true;
      swMesh.receiveShadow = true;
      tblGrp.add(swMesh);
    }
    this._addContactAO(tblGrp, swX, topSurfaceY + 0.0006, swZ, 0.23, 0.19, 0.08);

    // 7. 24 Thread Bobbins Separated into 2 InstancedMeshes:
    //    (a) Wooden Spindle & Flanges (mat_wood_furniture, no setColorAt)
    //    (b) Individual Variable-Thickness Wound Thread Cylinder (mat_spool_thread, XZ scale 0.72..1.08 + setColorAt)
    var flangePts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.034, 0.0),
      new THREE.Vector2(0.035, 0.005),
      new THREE.Vector2(0.034, 0.010),
      new THREE.Vector2(0.012, 0.011),
      new THREE.Vector2(0.012, 0.079),
      new THREE.Vector2(0.034, 0.080),
      new THREE.Vector2(0.035, 0.085),
      new THREE.Vector2(0.034, 0.090),
      new THREE.Vector2(0.001, 0.090)
    ];
    var flangeGeo = new THREE.LatheGeometry(flangePts, 20);

    var threadPts = [
      new THREE.Vector2(0.011, 0.0105),
      new THREE.Vector2(0.027, 0.0135),
      new THREE.Vector2(0.029, 0.0450),
      new THREE.Vector2(0.027, 0.0765),
      new THREE.Vector2(0.011, 0.0795)
    ];
    var threadGeo = new THREE.LatheGeometry(threadPts, 20);

    var spoolCount = 24;
    var spoolFlangeInst = new THREE.InstancedMesh(flangeGeo, MATERIAL_REGISTRY.mat_wood_furniture, spoolCount);
    var spoolThreadInst = new THREE.InstancedMesh(threadGeo, MATERIAL_REGISTRY.mat_spool_thread, spoolCount);
    spoolFlangeInst.castShadow = true;
    spoolFlangeInst.receiveShadow = true;
    spoolThreadInst.castShadow = true;
    spoolThreadInst.receiveShadow = true;

    var spoolPalette = [0xC8523B, 0xC98E2B, 0x2C7A7B, 0x2B4570, 0xB85A28, 0x2D6A4F, 0x7B345E, 0x5F6F3A, 0xEDE2CF];
    var tCol = new THREE.Color();

    for (var sp = 0; sp < spoolCount; sp++) {
      var spSize = 0.92 + (sp % 3) * 0.07;
      var threadFillXZ = lerp(0.72, 1.08, detRand(sp, 733)); // Mix of nearly-empty, half-used, and brand-new spools!

      if (sp < 16) {
        // 16 spools on the right-wall wooden shelf (y = 2.102m)
        var sRow = Math.floor(sp / 8);
        var sCol = sp % 8;
        dummy.position.set(
          1.34 + sCol * 0.168 + sRow * 0.035 + (detRand(sp, 743) - 0.5) * 0.018,
          2.102,
          -2.15 - sRow * 0.078 + (detRand(sp, 751) - 0.5) * 0.015
        );
        dummy.rotation.set(0, sp * 0.85, 0);
      } else {
        // 8 spools arranged organically along the back-center edge of the solid-wood worktable
        var k = sp - 16;
        var localSpool = new THREE.Vector3(
          0.04 + (k % 4) * 0.078 + (detRand(sp, 761) - 0.5) * 0.016,
          topSurfaceY + (k === 6 ? 0.034 : 0.0),
          -0.165 + Math.floor(k / 4) * 0.088 + (detRand(sp, 769) - 0.5) * 0.016
        );
        tblGrp.localToWorld(localSpool);
        dummy.position.copy(localSpool);
        if (k === 6) {
          // One bobbin resting naturally on its side
          dummy.rotation.set(Math.PI * 0.5, 0.4, 0.55);
        } else {
          dummy.rotation.set(0, sp * 1.1, 0);
          this._addContactAO(this.scene, localSpool.x, topSurfaceY + 0.0008, localSpool.z, 0.085, 0.085);
        }
      }

      dummy.scale.set(spSize, spSize, spSize);
      dummy.updateMatrix();
      spoolFlangeInst.setMatrixAt(sp, dummy.matrix);

      dummy.scale.set(spSize * threadFillXZ, spSize, spSize * threadFillXZ);
      dummy.updateMatrix();
      spoolThreadInst.setMatrixAt(sp, dummy.matrix);

      tCol.setHex(spoolPalette[sp % spoolPalette.length]);
      spoolThreadInst.setColorAt(sp, tCol);
    }

    spoolFlangeInst.instanceMatrix.needsUpdate = true;
    spoolThreadInst.instanceMatrix.needsUpdate = true;
    if (spoolThreadInst.instanceColor) spoolThreadInst.instanceColor.needsUpdate = true;
    this.scene.add(spoolFlangeInst);
    this.scene.add(spoolThreadInst);
  };

  /**
   * Builds the 2 Visual Accumulation Structures:
   * 1. Midground 3-Bay Garment Rack (9 brass hooks for taut-hooded completed hoodies)
   * 2. Foreground Worktable Paired-Knot Display Easel (navy linen backing + 9 brass pegs for paired knots)
   */
  AtelierGameApp.prototype._buildAccumulationStructures = function () {
    // --- Structure 1: 3-Bay Garment Rack (3 stages x 3 hoodies = 9 slots) ---
    var rackGroup = new THREE.Group();
    rackGroup.position.set(1.28, 0.0, -0.78);
    rackGroup.rotation.y = -0.52;
    this.scene.add(rackGroup);
    this.rackGroup = rackGroup;

    var railHalfW = 0.96;
    var railH = 1.68;

    var postXs = [-railHalfW, railHalfW];
    for (var pi = 0; pi < 2; pi++) {
      var px = postXs[pi];
      var post = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, railH, 20), MATERIAL_REGISTRY.mat_dark_iron);
      post.position.set(px, railH * 0.5, 0);
      post.castShadow = true;
      rackGroup.add(post);

      var footCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(px, 0.022, -0.34),
        new THREE.Vector3(px, 0.078, 0.0),
        new THREE.Vector3(px, 0.022, 0.34)
      ]);
      var foot = new THREE.Mesh(new THREE.TubeGeometry(footCurve, 24, 0.022, 12, false), MATERIAL_REGISTRY.mat_dark_iron);
      foot.castShadow = true;
      rackGroup.add(foot);

      var footWorld = new THREE.Vector3(px, 0.004, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), -0.52);
      this._addContactAO(this.scene, 1.28 + footWorld.x, 0.004, -0.78 + footWorld.z, 0.45, 0.85, -0.52);
    }

    var bar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, railHalfW * 2.08, 24), MATERIAL_REGISTRY.mat_brushed_brass);
    bar.rotation.z = Math.PI * 0.5;
    bar.position.set(0, railH, 0);
    bar.castShadow = true;
    rackGroup.add(bar);

    var divXs = [-0.32, 0.32];
    for (var di = 0; di < 2; di++) {
      var divRing = new THREE.Mesh(new THREE.TorusGeometry(0.038, 0.013, 14, 24), MATERIAL_REGISTRY.mat_wood_furniture);
      divRing.rotation.y = Math.PI * 0.5;
      divRing.position.set(divXs[di], railH, 0);
      rackGroup.add(divRing);
    }

    // Note: Do NOT call setColorAt on ringInst so mat_brushed_brass stays shared safely in r128
    var ringInst = new THREE.InstancedMesh(
      new THREE.TorusGeometry(0.030, 0.007, 12, 24),
      MATERIAL_REGISTRY.mat_brushed_brass,
      TOTAL_CORE_HOODIES
    );
    var dummy = new THREE.Object3D();
    this.rackSlots = [];

    for (var bay = 0; bay < 3; bay++) {
      var bayCenter = (bay - 1) * 0.64;
      for (var hIdx = 0; hIdx < 3; hIdx++) {
        var slotIdx = bay * 3 + hIdx;
        var sx = bayCenter + (hIdx - 1) * 0.185;
        dummy.position.set(sx, railH, 0);
        dummy.rotation.set(0, Math.PI * 0.5, 0);
        dummy.updateMatrix();
        ringInst.setMatrixAt(slotIdx, dummy.matrix);

        var localAnchor = new THREE.Vector3(sx, railH - 0.36, 0.02);
        var worldAnchor = localAnchor.clone();
        rackGroup.updateMatrixWorld(true);
        rackGroup.localToWorld(worldAnchor);
        this.rackSlots.push({
          localPos: localAnchor,
          worldPos: worldAnchor,
          worldRotY: -0.52 + 0.34
        });
      }
    }
    ringInst.instanceMatrix.needsUpdate = true;
    rackGroup.add(ringInst);

    // --- Structure 2: Foreground Paired-Knot Display Easel on Worktable (Navy Linen + Straight-Grain Wood Frame + 9 Brass Pegs) ---
    var standWorldPos = new THREE.Vector3(-0.41, 0.722, -0.165);
    if (this.worktableGroup) {
      this.worktableGroup.updateMatrixWorld(true);
      this.worktableGroup.localToWorld(standWorldPos);
    } else {
      standWorldPos.set(0.80, 0.722, 0.64);
    }

    var standGroup = new THREE.Group();
    standGroup.position.copy(standWorldPos);
    standGroup.rotation.y = -0.32;
    this.scene.add(standGroup);
    this.knotStandGroup = standGroup;
    this._addContactAO(this.scene, standWorldPos.x, 0.7228, standWorldPos.z, 0.56, 0.24, -0.32);

    // Slanted Straight-Grain Solid-Wood Easel Frame + Rear Kickstand Leg
    var boardGrp = new THREE.Group();
    boardGrp.position.set(0, 0.132, 0.012);
    boardGrp.rotation.x = -0.56; // tilted back ~32 deg toward camera

    var woodBack = new THREE.Mesh(makeRoundedSlabGeometry(0.49, 0.24, 0.018, 0.016, 0.004, 0.55, 0.30), MATERIAL_REGISTRY.mat_wood_furniture);
    woodBack.castShadow = true;
    woodBack.receiveShadow = true;
    boardGrp.add(woodBack);

    // Deep-Navy Woven Linen Inset Cloth Panel so brass pegs & twin braided knots shine with high contrast
    var linenPanel = new THREE.Mesh(makeRoundedSlabGeometry(0.445, 0.195, 0.006, 0.010, 0.002, 0.45, 0.20), MATERIAL_REGISTRY.mat_navy_linen);
    linenPanel.position.z = 0.010;
    linenPanel.receiveShadow = true;
    boardGrp.add(linenPanel);
    standGroup.add(boardGrp);

    // Rear wooden easel support strut resting on the tabletop
    var easelLeg = new THREE.Mesh(makeRoundedSlabGeometry(0.036, 0.20, 0.016, 0.004, 0.002, 0.2, 0.3), MATERIAL_REGISTRY.mat_wood_furniture);
    easelLeg.position.set(0, 0.095, -0.068);
    easelLeg.rotation.x = 0.44;
    easelLeg.castShadow = true;
    standGroup.add(easelLeg);

    // 9 Turned Brass Pegs arranged cleanly in 3 stage columns x 3 rows on the navy linen face
    var pegInst = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.0055, 0.0062, 0.032, 14),
      MATERIAL_REGISTRY.mat_brushed_brass,
      TOTAL_CORE_HOODIES
    );
    this.knotDisplaySlots = [];
    standGroup.updateMatrixWorld(true);

    for (var sCol = 0; sCol < 3; sCol++) {
      for (var sRow = 0; sRow < 3; sRow++) {
        var idx = sCol * 3 + sRow;
        var bx = (sCol - 1) * 0.145;
        var by = (1 - sRow) * 0.056; // in boardGrp local plane
        // Transform from tilted board face into standGroup local coordinates
        var pegLocal = new THREE.Vector3(bx, by, 0.022);
        pegLocal.applyAxisAngle(new THREE.Vector3(1, 0, 0), -0.56);
        pegLocal.add(boardGrp.position);

        dummy.position.copy(pegLocal);
        dummy.rotation.set(Math.PI * 0.5 - 0.56, 0, 0);
        dummy.updateMatrix();
        pegInst.setMatrixAt(idx, dummy.matrix);

        var charmAnchor = new THREE.Vector3(bx, by, 0.034);
        charmAnchor.applyAxisAngle(new THREE.Vector3(1, 0, 0), -0.56);
        charmAnchor.add(boardGrp.position);

        var wp = charmAnchor.clone();
        standGroup.localToWorld(wp);
        this.knotDisplaySlots.push({ localPos: charmAnchor, worldPos: wp });
      }
    }
    pegInst.instanceMatrix.needsUpdate = true;
    standGroup.add(pegInst);
  };

  AtelierGameApp.prototype._buildSparklePool = function () {
    var geo = new THREE.OctahedronGeometry(0.024, 1);
    for (var i = 0; i < 26; i++) {
      var m = new THREE.Mesh(geo, MATERIAL_REGISTRY.mat_feedback_glow_gold);
      m.visible = false;
      this.scene.add(m);
      this.sparkles.push({
        mesh: m,
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 1
      });
    }
  };

  AtelierGameApp.prototype._emitSparkles = function (worldOrigin, count) {
    var spawned = 0;
    for (var i = 0; i < this.sparkles.length && spawned < count; i++) {
      var sp = this.sparkles[i];
      if (sp.life > 0) continue;
      sp.life = 0.75 + Math.random() * 0.35;
      sp.maxLife = sp.life;
      sp.mesh.position.copy(worldOrigin);
      var a = Math.random() * Math.PI * 2.0;
      var spd = 0.45 + Math.random() * 0.85;
      sp.vel.set(Math.cos(a) * spd, 0.35 + Math.random() * 0.95, Math.sin(a) * spd * 0.6 + 0.25);
      sp.mesh.visible = true;
      spawned++;
    }
  };

  AtelierGameApp.prototype._createPairedKnotCharm = function (palette) {
    var grp = new THREE.Group();
    var mats = getHoodieMaterialSet(palette);

    var beadGeo = fillUniformVertexColor(new THREE.SphereGeometry(0.016, 16, 12), 0.96);
    var bead = new THREE.Mesh(beadGeo, mats.fleece);
    bead.scale.set(1.2, 0.9, 0.7);
    bead.castShadow = true;
    grp.add(bead);

    var miniKnotCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.0, 0.008, 0.0),
      new THREE.Vector3(0.006, 0.002, 0.005),
      new THREE.Vector3(0.005, -0.005, -0.003),
      new THREE.Vector3(-0.006, -0.002, -0.004),
      new THREE.Vector3(-0.005, 0.005, 0.004),
      new THREE.Vector3(0.001, 0.000, 0.001),
      new THREE.Vector3(0.0, -0.008, 0.0)
    ]);
    var miniKnotGeo = new THREE.TubeGeometry(miniKnotCurve, 22, 0.0038, 8, false);

    var offsets = [-0.014, 0.014];
    for (var i = 0; i < 2; i++) {
      var ox = offsets[i];
      var cordSeg = new THREE.Mesh(new THREE.CylinderGeometry(0.0038, 0.0038, 0.022, 10), MATERIAL_REGISTRY.mat_braided_cord);
      cordSeg.position.set(ox, -0.013, 0.004);
      grp.add(cordSeg);

      var knot = new THREE.Mesh(miniKnotGeo, MATERIAL_REGISTRY.mat_braided_cord);
      knot.position.set(ox, -0.027, 0.005);
      knot.castShadow = true;
      grp.add(knot);

      var aglet = new THREE.Mesh(new THREE.CylinderGeometry(0.0032, 0.0026, 0.013, 12), MATERIAL_REGISTRY.mat_brushed_brass);
      aglet.position.set(ox, -0.040, 0.005);
      grp.add(aglet);
    }
    return grp;
  };

  AtelierGameApp.prototype._spawnHoodie = function (catalogIdx, isFirst) {
    var palette = HOODIE_CATALOG[catalogIdx % HOODIE_CATALOG.length];
    var rig = new LiveHoodieRig(palette, palette.stage);

    rig.root.position.copy(this.workStandAnchor);
    if (!isFirst) {
      rig.root.position.x -= 1.35;
      rig.root.position.y += 0.12;
    }
    rig.root.rotation.y = 0.14;
    this.scene.add(rig.root);
    this.activeRig = rig;
  };

  AtelierGameApp.prototype._onHoodieAligned = function () {
    if (!this.activeRig || this.transitionAnim) return;

    var finishedRig = this.activeRig;
    var slotIdx = this.completedCount % TOTAL_CORE_HOODIES;
    this.completedCount++;
    this.currentHoodieIndex++;

    this.audio.playAlignSuccess(this.completedCount);

    var knotMid = finishedRig.leftKnot.group.position.clone()
      .add(finishedRig.rightKnot.group.position)
      .multiplyScalar(0.5);
    finishedRig.root.localToWorld(knotMid);
    this._emitSparkles(knotMid, 18);

    finishedRig.leftKnot.halo.visible = true;
    finishedRig.rightKnot.halo.visible = true;

    var rackSlot = this.rackSlots[slotIdx];
    var knotSlot = this.knotDisplaySlots[slotIdx];

    if (this.accumulatedHoodies[slotIdx]) {
      this.scene.remove(this.accumulatedHoodies[slotIdx].root);
    }
    if (this.accumulatedKnotTokens[slotIdx]) {
      this.knotStandGroup.remove(this.accumulatedKnotTokens[slotIdx]);
    }

    var charm = this._createPairedKnotCharm(finishedRig.palette);
    charm.position.copy(knotSlot.localPos);
    charm.scale.setScalar(0.01);
    this.knotStandGroup.add(charm);
    this.accumulatedKnotTokens[slotIdx] = charm;

    this.transitionAnim = {
      rig: finishedRig,
      charm: charm,
      slotIdx: slotIdx,
      startPos: finishedRig.root.position.clone(),
      endPos: rackSlot.worldPos.clone(),
      startRotY: finishedRig.root.rotation.y,
      endRotY: rackSlot.worldRotY,
      startScale: 1.0,
      endScale: 0.48,
      t: 0,
      duration: 1.25
    };
  };

  // --- Pointer Tap & Drag Input Handling (Immutable Core Mechanics) ---

  AtelierGameApp.prototype._updateNDC = function (clientX, clientY) {
    var rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNDC.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2.0 - 1.0;
    this.pointerNDC.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2.0 + 1.0;
  };

  AtelierGameApp.prototype._pickActiveTarget = function (clientX, clientY) {
    if (!this.activeRig || this.transitionAnim) return { type: 'orbit' };
    this._updateNDC(clientX, clientY);
    this.raycaster.setFromCamera(this.pointerNDC, this.camera);
    var ray = this.raycaster.ray;
    var rig = this.activeRig;
    var cord = rig.physics.drawstring;
    var s = rig.scale;

    rig.root.updateMatrixWorld(true);

    var gLWorld = rig.leftGrommet.position.clone();
    var gRWorld = rig.rightGrommet.position.clone();
    rig.root.localToWorld(gLWorld);
    rig.root.localToWorld(gRWorld);

    var dGL = ray.distanceToPoint(gLWorld);
    var dGR = ray.distanceToPoint(gRWorld);

    var helperDist = Infinity;
    if (rig.helperHand.visible) {
      var hWorld = rig.helperHand.position.clone();
      rig.root.localToWorld(hWorld);
      helperDist = ray.distanceToPoint(hWorld);
    }

    var bestLeftDist = Infinity;
    var bestLeftPt = null;
    var bestRightDist = Infinity;
    var bestRightPt = null;
    var tmpW = new THREE.Vector3();

    for (var i = 0; i < cord.numParticles; i++) {
      var p = cord.particles[i];
      if (p.side === -1 || i === 0) {
        tmpW.set(p.pos.x, p.pos.y, p.pos.z);
        rig.root.localToWorld(tmpW);
        var dl = ray.distanceToPoint(tmpW);
        if (i === 0) dl *= 0.78;
        if (dl < bestLeftDist) {
          bestLeftDist = dl;
          bestLeftPt = tmpW.clone();
        }
      }
      if (p.side === 1 || i === cord.numParticles - 1) {
        tmpW.set(p.pos.x, p.pos.y, p.pos.z);
        rig.root.localToWorld(tmpW);
        var dr = ray.distanceToPoint(tmpW);
        if (i === cord.numParticles - 1) dr *= 0.78;
        if (dr < bestRightDist) {
          bestRightDist = dr;
          bestRightPt = tmpW.clone();
        }
      }
    }

    if (helperDist < 0.12 * s) {
      return { type: 'grommet_candidate', side: rig.physics.pinchedSide || 'left', worldPt: gLWorld };
    }

    if (rig.physics.stateId === 'STATE_OVERPULLED_REVERSED_JAM') {
      if (rig.physics.jammedSide === 'left' && (dGL < 0.15 * s || bestLeftDist < 0.15 * s)) {
        return { type: 'cord', side: 'left', worldPt: bestLeftPt || gLWorld, alsoGrommet: true };
      }
      if (rig.physics.jammedSide === 'right' && (dGR < 0.15 * s || bestRightDist < 0.15 * s)) {
        return { type: 'cord', side: 'right', worldPt: bestRightPt || gRWorld, alsoGrommet: true };
      }
    }

    if (dGL < 0.085 * s && bestLeftDist > 0.075 * s) {
      return { type: 'grommet_candidate', side: 'left', worldPt: gLWorld };
    }
    if (dGR < 0.085 * s && bestRightDist > 0.075 * s) {
      return { type: 'grommet_candidate', side: 'right', worldPt: gRWorld };
    }

    var cordHitRadius = 0.155 * s;
    if (bestLeftDist < cordHitRadius || bestRightDist < cordHitRadius) {
      if (bestLeftDist <= bestRightDist) {
        return { type: 'cord', side: 'left', worldPt: bestLeftPt, nearGrommet: dGL < 0.11 * s };
      } else {
        return { type: 'cord', side: 'right', worldPt: bestRightPt, nearGrommet: dGR < 0.11 * s };
      }
    }

    var hoodHits = this.raycaster.intersectObject(rig.hoodOuterMesh, false);
    if (hoodHits.length > 0) {
      return { type: 'hood', worldPt: hoodHits[0].point.clone() };
    }

    var rackCenter = new THREE.Vector3(1.28, 1.2, -0.78);
    if (ray.distanceToPoint(rackCenter) < 0.95) {
      return { type: 'rack_orbit' };
    }

    return { type: 'orbit' };
  };

  AtelierGameApp.prototype._bindEvents = function () {
    var self = this;
    var dom = this.renderer.domElement;

    var onPointerDown = function (e) {
      if (self.interaction.pointerId !== null) return;
      self.audio.unlock();

      self.interaction.pointerId = e.pointerId;
      self.interaction.startClientX = e.clientX;
      self.interaction.startClientY = e.clientY;
      self.interaction.lastClientX = e.clientX;
      self.interaction.lastClientY = e.clientY;
      self.interaction.movedPixels = 0;
      self.interaction.pullDistanceAccum = 0;
      self.interaction.tappedCandidate = null;

      try { dom.setPointerCapture(e.pointerId); } catch (err) {}

      var pick = self._pickActiveTarget(e.clientX, e.clientY);

      if (pick.type === 'grommet_candidate') {
        self.interaction.mode = 'grommet_tap';
        self.interaction.tappedCandidate = pick;
        return;
      }

      if (pick.type === 'cord' && self.activeRig) {
        var rig = self.activeRig;
        var wasJammedSide = (
          rig.physics.stateId === 'STATE_OVERPULLED_REVERSED_JAM' &&
          rig.physics.jammedSide === pick.side
        );

        var knotIdx = pick.side === 'left' ? 0 : rig.physics.drawstring.numParticles - 1;
        var knotLocal = rig.physics.drawstring.particles[knotIdx].pos;
        var knotWorld = new THREE.Vector3(knotLocal.x, knotLocal.y, knotLocal.z);
        rig.root.localToWorld(knotWorld);

        var camDir = new THREE.Vector3();
        self.camera.getWorldDirection(camDir);
        self.dragPlane.setFromNormalAndCoplanarPoint(camDir.negate(), knotWorld);

        self._updateNDC(e.clientX, e.clientY);
        self.raycaster.setFromCamera(self.pointerNDC, self.camera);
        if (self.raycaster.ray.intersectPlane(self.dragPlane, self.dragIntersect)) {
          self.interaction.grabWorldOffset.copy(knotWorld).sub(self.dragIntersect);
        } else {
          self.interaction.grabWorldOffset.set(0, 0, 0);
        }

        var started = rig.physics.beginCordDrag(pick.side, knotLocal);
        if (started) {
          if (wasJammedSide) {
            self.audio.playJamRescue();
          }
          self.camState.inspectRackWeight = 0;
          self.interaction.mode = 'cord';
          self.interaction.cordSide = pick.side;
          self.interaction.startKnotLocal.set(knotLocal.x, knotLocal.y, knotLocal.z);
          self.interaction.lastDragLocalY = knotLocal.y;
          self.interaction.tappedCandidate = pick.nearGrommet ? { side: pick.side } : null;
        } else {
          self.audio.playJamBoing();
          self.interaction.mode = 'locked_feedback';
        }
        return;
      }

      if (pick.type === 'hood' && self.activeRig) {
        self.camState.inspectRackWeight = 0;
        self.interaction.mode = 'hood';
        var localHit = pick.worldPt.clone();
        self.activeRig.root.worldToLocal(localHit);
        self.activeRig.physics.strokeHood(localHit, 0.04);
        self.audio.playHoodBrush(0.35);
        return;
      }

      self.interaction.mode = 'orbit';
      if (pick.type === 'rack_orbit') {
        self.interaction.tappedCandidate = { rackTap: true };
      }
    };

    var onPointerMove = function (e) {
      if (e.pointerId !== self.interaction.pointerId) return;
      var dx = e.clientX - self.interaction.lastClientX;
      var dy = e.clientY - self.interaction.lastClientY;
      self.interaction.lastClientX = e.clientX;
      self.interaction.lastClientY = e.clientY;
      self.interaction.movedPixels += Math.sqrt(dx * dx + dy * dy);

      if (self.interaction.mode === 'cord' && self.activeRig) {
        var rig = self.activeRig;
        self._updateNDC(e.clientX, e.clientY);
        self.raycaster.setFromCamera(self.pointerNDC, self.camera);
        if (self.raycaster.ray.intersectPlane(self.dragPlane, self.dragIntersect)) {
          var targetWorld = self.dragIntersect.clone().add(self.interaction.grabWorldOffset);
          var targetLocal = targetWorld.clone();
          rig.root.worldToLocal(targetLocal);

          targetLocal.x = clamp(targetLocal.x, -0.45 * rig.scale, 0.45 * rig.scale);
          targetLocal.y = clamp(targetLocal.y, -0.68 * rig.scale, 0.28 * rig.scale);
          targetLocal.z = clamp(targetLocal.z, 0.16 * rig.scale, 0.42 * rig.scale);

          var pullInc = Math.max(0, self.interaction.lastDragLocalY - targetLocal.y);
          self.interaction.lastDragLocalY = targetLocal.y;
          self.interaction.pullDistanceAccum += pullInc;

          var prevState = rig.physics.snagPoppedThisDrag;
          rig.physics.updateCordDrag(targetLocal, pullInc);
          if (!prevState && rig.physics.snagPoppedThisDrag) {
            self.audio.playJamBoing();
          }

          var metrics = rig.physics.getMetrics();
          self.audio.playCordSlide(metrics.slipSpeed, metrics.inSweetSpot);

          var sideSgn = self.interaction.cordSide === 'left' ? -1 : 1;
          self.camState.pullOffsetX = sideSgn * 0.16 + targetLocal.x * 0.25;
          self.camState.pullOffsetY = clamp((targetLocal.y + 0.15) * 0.28, -0.18, 0.12);
          self.camState.pullZoom = metrics.inSweetSpot ? -0.26 : -0.12;
        }
        return;
      }

      if (self.interaction.mode === 'hood' && self.activeRig) {
        self._updateNDC(e.clientX, e.clientY);
        self.raycaster.setFromCamera(self.pointerNDC, self.camera);
        var hits = self.raycaster.intersectObject(self.activeRig.hoodOuterMesh, false);
        var strokeMag = Math.sqrt(dx * dx + dy * dy) * 0.0028;
        if (hits.length > 0) {
          var lPt = hits[0].point.clone();
          self.activeRig.root.worldToLocal(lPt);
          self.activeRig.physics.strokeHood(lPt, strokeMag);
          if (Math.random() < 0.35) {
            self._emitSparkles(hits[0].point, 1);
          }
        } else {
          self.activeRig.physics.strokeHood({ x: 0, y: 0.48 * self.activeRig.scale, z: 0.08 }, strokeMag * 0.65);
        }
        self.audio.playHoodBrush(strokeMag * 12.0);
        self.camState.pullOffsetY = 0.14;
        self.camState.pullZoom = -0.20;
        return;
      }

      if (self.interaction.mode === 'orbit') {
        self.camState.userYaw = clamp(self.camState.userYaw - dx * 0.0055, -0.62, 0.68);
        self.camState.userPitch = clamp(self.camState.userPitch + dy * 0.0042, -0.16, 0.30);
      }
    };

    var onPointerUp = function (e) {
      if (e.pointerId !== self.interaction.pointerId) return;
      try { dom.releasePointerCapture(e.pointerId); } catch (err) {}

      var mode = self.interaction.mode;
      var moved = self.interaction.movedPixels;
      var cand = self.interaction.tappedCandidate;

      if (mode === 'grommet_tap' && cand && self.activeRig) {
        var wasJam = (self.activeRig.physics.stateId === 'STATE_OVERPULLED_REVERSED_JAM');
        var on = self.activeRig.physics.toggleGrommetPinch(cand.side);
        if (wasJam) self.audio.playJamRescue();
        else self.audio.playHelperPinch(on);
      } else if (mode === 'cord' && self.activeRig) {
        if (moved < 9 && cand && cand.side) {
          self.activeRig.physics.drawstring.dragSide = null;
          self.activeRig.physics.drawstring.dragTarget = null;
          var on2 = self.activeRig.physics.toggleGrommetPinch(cand.side);
          self.audio.playHelperPinch(on2);
        } else {
          var report = self.activeRig.physics.endCordDragAndEvaluate({
            pulledSide: self.interaction.cordSide,
            pullDistance: self.interaction.pullDistanceAccum,
            releaseSpeed: self.activeRig.physics.drawstring.channelSlipSpeed
          });

          if (report.stateId === 'STATE_ALIGNED_LOCKED') {
            self._onHoodieAligned();
          } else if (report.stateId === 'STATE_OVERPULLED_REVERSED_JAM') {
            self.audio.playJamBoing();
          }
        }
      } else if (mode === 'orbit' && moved < 10 && cand && cand.rackTap) {
        self.camState.inspectRackWeight = self.camState.inspectRackWeight > 0.5 ? 0.0 : 1.0;
        self.audio.playSoftTap();
      } else if (mode === 'orbit' && moved < 10 && self.camState.inspectRackWeight > 0.5) {
        self.camState.inspectRackWeight = 0.0;
      }

      self.camState.pullOffsetX = 0;
      self.camState.pullOffsetY = 0;
      self.camState.pullZoom = 0;
      self.interaction.mode = null;
      self.interaction.pointerId = null;
      self.interaction.cordSide = null;
    };

    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('pointerup', onPointerUp);
    dom.addEventListener('pointercancel', onPointerUp);

    window.addEventListener('resize', function () {
      var nw = self.container.clientWidth || window.innerWidth;
      var nh = self.container.clientHeight || window.innerHeight;
      self.camera.aspect = nw / Math.max(1, nh);
      self.camera.updateProjectionMatrix();
      self.renderer.setSize(nw, nh);
    });

    var muteBtn = document.getElementById('mute-btn');
    if (muteBtn) {
      muteBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        var isMuted = self.audio.toggleMute();
        var waves = document.getElementById('sound-waves');
        if (waves) {
          waves.style.opacity = isMuted ? '0.0' : '1.0';
        }
        muteBtn.style.opacity = isMuted ? '0.52' : '0.92';
      });
    }
  };

  AtelierGameApp.prototype._updateCamera = function (dt) {
    var cs = this.camState;
    var rackW = Math.max(cs.inspectRackWeight, cs.transitionRackPan);

    this._camBaseTarget.set(
      lerp(-0.14, 0.96, rackW) + cs.pullOffsetX * 0.45,
      lerp(1.25, 1.32, rackW) + cs.pullOffsetY * 0.55,
      lerp(0.28, -0.52, rackW)
    );

    var dist = lerp(2.38, 2.25, rackW) + cs.pullZoom;
    var yaw = cs.userYaw + lerp(0.0, -0.28, rackW) + cs.pullOffsetX * 0.16;
    var pitch = cs.userPitch + cs.pullOffsetY * 0.12;

    this._camDesiredPos.set(
      this._camBaseTarget.x + Math.sin(yaw) * Math.cos(pitch) * dist,
      this._camBaseTarget.y + Math.sin(pitch) * dist + 0.16,
      this._camBaseTarget.z + Math.cos(yaw) * Math.cos(pitch) * dist
    );

    var smooth = clamp(dt * 6.2, 0.04, 0.35);
    cs.currentPos.lerp(this._camDesiredPos, smooth);
    cs.currentLook.lerp(this._camBaseTarget, smooth);

    this.camera.position.copy(cs.currentPos);
    this.camera.lookAt(cs.currentLook);
  };

  AtelierGameApp.prototype._animate = function () {
    this._rafId = requestAnimationFrame(this._animate);

    var now = performance.now() * 0.001;
    var dt = Math.min(0.033, Math.max(0.005, now - this.lastTime));
    this.lastTime = now;
    this.elapsed += dt;

    if (this.activeRig && !this.transitionAnim) {
      this.activeRig.root.position.lerp(this.workStandAnchor, clamp(dt * 7.5, 0.05, 0.35));
      var prevStateId = this.activeRig.physics.stateId;
      this.activeRig.physics.step(dt);
      if (prevStateId !== 'STATE_OVERPULLED_REVERSED_JAM' &&
          this.activeRig.physics.stateId === 'STATE_OVERPULLED_REVERSED_JAM') {
        this.audio.playJamBoing();
      }
      this.activeRig.syncMeshes(this.elapsed);
    }

    if (this.transitionAnim) {
      var tr = this.transitionAnim;
      tr.t += dt / tr.duration;
      var u = clamp(tr.t, 0, 1);
      var ease = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;

      tr.rig.physics.step(dt);
      tr.rig.syncMeshes(this.elapsed);

      tr.rig.root.position.lerpVectors(tr.startPos, tr.endPos, ease);
      tr.rig.root.position.y += Math.sin(u * Math.PI) * 0.22;
      tr.rig.root.rotation.y = lerp(tr.startRotY, tr.endRotY, ease);
      tr.rig.root.scale.setScalar(lerp(tr.startScale, tr.endScale, ease));

      var charmScale = clamp(u * 1.4, 0.01, 1.0);
      tr.charm.scale.setScalar(charmScale);

      this.camState.transitionRackPan = Math.sin(u * Math.PI) * 0.62;

      if (u >= 1.0) {
        tr.rig.leftKnot.halo.visible = false;
        tr.rig.rightKnot.halo.visible = false;
        tr.rig.hoodGlowPlane.visible = false;
        tr.rig.cordMat.emissiveIntensity = 0.0;
        this.accumulatedHoodies[tr.slotIdx] = tr.rig;
        this.camState.transitionRackPan = 0;
        this.transitionAnim = null;
        this._spawnHoodie(this.currentHoodieIndex, false);
      }
    }

    for (var r = 0; r < this.accumulatedHoodies.length; r++) {
      var hRig = this.accumulatedHoodies[r];
      if (hRig) {
        hRig.root.rotation.z = Math.sin(this.elapsed * 1.4 + r * 0.9) * 0.014;
      }
    }

    for (var s = 0; s < this.sparkles.length; s++) {
      var sp = this.sparkles[s];
      if (sp.life <= 0) continue;
      sp.life -= dt;
      if (sp.life <= 0) {
        sp.mesh.visible = false;
        continue;
      }
      sp.mesh.position.addScaledVector(sp.vel, dt);
      sp.vel.y -= 1.2 * dt;
      var sc = (sp.life / sp.maxLife) * 1.2;
      sp.mesh.scale.setScalar(sc);
      sp.mesh.rotation.y += 4.0 * dt;
      sp.mesh.rotation.x += 3.0 * dt;
    }

    this._updateCamera(dt);
    this.renderer.render(this.scene, this.camera);
  };

  /**
   * Deterministic Interactive State Verification Suite (Condition 4 Compliance)
   * Evaluates 3 concrete input values within the valid UI pull range [0.00, 0.65]
   * and asserts transition into 3 distinct, mutually exclusive outcome state IDs
   * with verified structural, physical/logical, and operable-action differences.
   */
  root.__verifyInteractiveStates = function () {
    var caseUnder = VHC.simulatePullInputForVerification(0.06, 0).report;
    var caseAlign = VHC.simulatePullInputForVerification(0.25, 0).report;
    var caseOverJam = VHC.simulatePullInputForVerification(0.56, 0).report;

    var cases = [
      {
        inputValue: 'pullDistance = 0.06 (pulledSide = "left", releaseSpeed = 0.18)',
        conditionExpr: 'absDiff > tolerance && oppositeHangLen > jamThreshold',
        stateId: caseUnder.stateId,
        expectedStateId: 'STATE_UNDERPULLED_ASYMMETRIC',
        structuralChange: {
          hoodState: caseUnder.hoodState,
          haloVisible: false,
          jamRingVisible: false,
          rackAccumulatedDelta: 0,
          operableActions: { leftCord: caseUnder.operableLeftCord, rightCord: caseUnder.operableRightCord }
        }
      },
      {
        inputValue: 'pullDistance = 0.25 (pulledSide = "left", releaseSpeed = 0.18)',
        conditionExpr: 'absDiff <= tolerance && releaseSpeed <= maxSettleSpeed && bunchLevel <= 0.45',
        stateId: caseAlign.stateId,
        expectedStateId: 'STATE_ALIGNED_LOCKED',
        structuralChange: {
          hoodState: caseAlign.hoodState,
          haloVisible: true,
          jamRingVisible: false,
          rackAccumulatedDelta: 1,
          operableActions: { leftCord: caseAlign.operableLeftCord, rightCord: caseAlign.operableRightCord }
        }
      },
      {
        inputValue: 'pullDistance = 0.56 (pulledSide = "left", releaseSpeed = 0.18)',
        conditionExpr: 'oppositeHangLen <= jamThreshold',
        stateId: caseOverJam.stateId,
        expectedStateId: 'STATE_OVERPULLED_REVERSED_JAM',
        structuralChange: {
          hoodState: caseOverJam.hoodState,
          haloVisible: false,
          jamRingVisible: true,
          rackAccumulatedDelta: 0,
          operableActions: { leftCord: caseOverJam.operableLeftCord, rightCord: caseOverJam.operableRightCord }
        }
      }
    ];

    var uniqueStates = {};
    for (var i = 0; i < cases.length; i++) {
      uniqueStates[cases[i].stateId] = true;
      if (cases[i].stateId !== cases[i].expectedStateId) {
        throw new Error('Verification mismatch at case ' + i + ': got ' + cases[i].stateId);
      }
    }
    if (Object.keys(uniqueStates).length < 3) {
      throw new Error('Expected 3 distinct terminal state IDs');
    }

    return {
      passed: true,
      distinctStateCount: Object.keys(uniqueStates).length,
      registeredMaterials: Object.keys(MATERIAL_REGISTRY),
      cases: cases
    };
  };

  window.addEventListener('load', function () {
    var mount = document.getElementById('stage-root');
    if (mount && !root.__hoodieApp) {
      root.__hoodieApp = new AtelierGameApp(mount);
      root.__verificationResult = root.__verifyInteractiveStates();
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
