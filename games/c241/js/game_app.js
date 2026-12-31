/**
 * game_app.js
 * True-3D Three.js (r128) Tailor's Atelier Scene (v3 Quality Overhaul):
 * - Venetian Troweled Lime Plaster + Solid Ceiling Slab + Spatial Vertex Dimming
 * - 13x19 -> 37x55 Bicubic Cowl/Shawl Verlet Hood + Flat Folded Fabric Casing Band & Twin-Needle Stitch
 * - 64x36 Flattened Asymmetric Hanging Sleeves, Diagonal Elbow Flexion Creases, Blousing Step & Double-Turnback 2x2 Rib Cuffs
 * - Zero Raw Primitives (Sculpted Knitted Mitten, Hitch-Loop Charms, Contoured Hanger, Forged T-Joints & Saddle Hooks, Turned Stretchers, 5-Seed Cleaved Stones)
 * - Exact Zero-Float Physical Hook-to-Eyelet / Hook-to-Ring Suspension & Multi-Material Specular/SSS Separation
 * - 5-Layer Spatial Framing (Foreground Wicker Fabric-Bolt Basket & Worktable -> Hero Hoodie -> Ficus, Rack, Limestone Voussoir Window & Left-Wall Patterns/Sconce -> Garden Wall & Hedges -> Shutters Cottage, Hills & Sky)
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

  // Exact local Y of the inner top bearing saddle of the brass hanger hook (scaled by s)
  var HOOK_SADDLE_LOCAL_Y = 0.515;

  var HOODIE_CATALOG = [
    // Stage 1: 片手のパーカー (3着)
    { stage: 0, body: 0xCE533A, lining: 0xEAD0B0, rib: 0xA33B26, initLeftRatio: 0.14, initBunch: 0.18 },
    { stage: 0, body: 0xCF9128, lining: 0xEFE0C2, rib: 0xA26D17, initLeftRatio: 0.86, initBunch: 0.18 },
    { stage: 0, body: 0x297D7E, lining: 0xDCE7E1, rib: 0x1B5B5D, initLeftRatio: 0.10, initBunch: 0.20 },
    // Stage 2: 両手が要る大きなパーカー (3着)
    { stage: 1, body: 0x2A4775, lining: 0xDFD8CB, rib: 0x1B2F52, initLeftRatio: 0.13, initBunch: 0.22 },
    { stage: 1, body: 0xBE5B26, lining: 0xEED9BF, rib: 0x914116, initLeftRatio: 0.88, initBunch: 0.22 },
    { stage: 1, body: 0x2B6E51, lining: 0xE0E8D9, rib: 0x1C4E38, initLeftRatio: 0.09, initBunch: 0.24 },
    // Stage 3: フードも縮んだパーカー (3着)
    { stage: 2, body: 0x803461, lining: 0xEAD8E1, rib: 0x5C2044, initLeftRatio: 0.15, initBunch: 0.86 },
    { stage: 2, body: 0x617339, lining: 0xE6E4D2, rib: 0x465426, initLeftRatio: 0.85, initBunch: 0.90 },
    { stage: 2, body: 0xA43328, lining: 0xEEDBC9, rib: 0x7A2018, initLeftRatio: 0.11, initBunch: 0.93 }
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
   * never repeat micro-tiles or stretch wood/plaster grain unnaturally.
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
   * Section 6.3.1: High-Contrast Spatial Vertex Dimming for Plaster Walls & Ceiling Slab
   * Expands dynamic range down to 0.28 in deep ceiling corners, behind rack, and room perimeters.
   */
  function applyAtelierWallVertexShading(geo, worldOffsetX, worldOffsetY, worldOffsetZ, isCeiling) {
    var pos = geo.attributes.position;
    var count = pos.count;
    var colors = new Float32Array(count * 3);
    var winX = -0.52, winY = 2.05, winZ = -2.45;

    for (var i = 0; i < count; i++) {
      var wx = pos.getX(i) + (worldOffsetX || 0);
      var wy = pos.getY(i) + (worldOffsetY || 0);
      var wz = pos.getZ(i) + (worldOffsetZ || 0);

      var dx = (wx - winX) * 0.34;
      var dy = (wy - winY) * 0.38;
      var dz = (wz - winZ) * 0.30;
      var dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

      var winFalloff = clamp(1.06 - dist * 0.34, 0.42, 1.04);
      var ceilingShade = 1.0 - smoothstep(2.92, 3.72, wy) * 0.42;
      var wainscotCrevice = 0.80 + 0.20 * smoothstep(0.92, 1.34, wy);
      var rackCornerPocket = 1.0 - 0.30 * smoothstep(1.25, 3.45, wx) * (1.0 - smoothstep(-2.55, -0.45, wz));
      var leftCornerPocket = 1.0 - 0.24 * smoothstep(-2.45, -3.65, wx);
      var asymWave = 0.97 + 0.04 * Math.sin(wx * 0.62 + wy * 0.82);

      var ao = winFalloff * ceilingShade * wainscotCrevice * rackCornerPocket * leftCornerPocket * asymWave;
      if (isCeiling) {
        // Solid ceiling slab between beams stays deeply shaded (0.28..0.48) with slight window bounce
        var ceilBounce = 0.46 - 0.16 * clamp(Math.sqrt(Math.pow((wx + 0.3) * 0.28, 2) + Math.pow((wz + 1.1) * 0.36, 2)), 0, 1);
        ao = clamp(ceilBounce, 0.28, 0.48);
      } else {
        ao = clamp(ao, 0.28, 1.03);
      }

      var i3 = i * 3;
      colors[i3] = ao;
      colors[i3 + 1] = ao * 0.992;
      colors[i3 + 2] = ao * 0.978;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geo;
  }

  /**
   * Section 6.3.1: Spatial Vertex Shading for Smoked Oak Floor & Painted Wainscoting
   * Bakes warm window sunbeam corridor (~1.02) dropping smoothly to 0.20..0.28 under the worktable
   * and 0.26..0.36 in the room's back/side corners.
   */
  function applyFloorAndWainscotSpatialShading(geo, worldOffsetX, worldOffsetY, worldOffsetZ, parentRotY) {
    var pos = geo.attributes.position;
    var count = pos.count;
    var colors = new Float32Array(count * 3);
    var cosR = Math.cos(parentRotY || 0);
    var sinR = Math.sin(parentRotY || 0);

    // Worktable footprint in world space: center (1.12, 0.68), rotY = -0.24
    var tblCX = 1.12, tblCZ = 0.68;
    var cosT = Math.cos(0.24), sinT = Math.sin(0.24);

    for (var i = 0; i < count; i++) {
      var lx = pos.getX(i);
      var ly = pos.getY(i);
      var lz = pos.getZ(i);

      var rx = lx * cosR + lz * sinR;
      var rz = -lx * sinR + lz * cosR;

      var wx = rx + (worldOffsetX || 0);
      var wy = ly + (worldOffsetY || 0);
      var wz = rz + (worldOffsetZ || 0);

      // Sunbeam corridor from window (-0.52, -2.4) toward (+0.20, +0.60)
      var beamT = clamp((wz + 2.40) / 3.40, 0.0, 1.25);
      var beamCenterX = lerp(-0.52, 0.22, beamT);
      var beamDistX = Math.abs(wx - beamCenterX);
      var sunCorridor = (1.0 - smoothstep(0.55, 2.25, beamDistX)) * (1.0 - smoothstep(0.85, 2.35, wz));

      // Room radial & corner vignetting
      var roomRad = Math.sqrt(Math.pow(wx * 0.25, 2) + Math.pow((wz + 0.25) * 0.30, 2));
      var baseLight = clamp(0.92 - roomRad * 0.46 + sunCorridor * 0.18, 0.28, 1.02);

      // Deep corner pockets (back-left, back-right behind rack, far-front corners)
      var backCornerMask = smoothstep(2.05, 3.65, Math.abs(wx)) * smoothstep(-0.6, -2.35, wz);
      baseLight *= (1.0 - 0.36 * backCornerMask);

      // Floor-level under-table & under-furniture shadow pockets (applies near floor wy < 0.65)
      if (wy < 0.65) {
        var dtx = wx - tblCX;
        var dtz = wz - tblCZ;
        var utX = Math.abs(dtx * cosT + dtz * sinT);
        var utZ = Math.abs(-dtx * sinT + dtz * cosT);
        var underTable = (1.0 - smoothstep(0.42, 0.78, utX)) * (1.0 - smoothstep(0.18, 0.48, utZ));
        var heightFade = 1.0 - smoothstep(0.02, 0.58, wy);
        baseLight *= (1.0 - 0.72 * underTable * heightFade);

        // Under-rack & wall-baseboard floor darkening
        var wallSkirt = smoothstep(-1.85, -2.42, wz) * 0.26 + smoothstep(2.85, 3.65, Math.abs(wx)) * 0.28;
        baseLight *= (1.0 - wallSkirt * heightFade);
      } else {
        // Wainscot vertical gradient: darker near floor baseboard, crisp catchlight near chair rail
        var wainVert = lerp(0.68, 1.0, smoothstep(0.04, 0.88, wy));
        baseLight *= wainVert;
      }

      var ao = clamp(baseLight, 0.20, 1.02);
      var i3 = i * 3;
      colors[i3] = ao;
      colors[i3 + 1] = ao * 0.992;
      colors[i3 + 2] = ao * 0.980;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geo;
  }

  // --- Section 3.2: Directional Peach-Fuzz Cloth Sheen + AO Masking + Window Backlit Translucency ---

  function applyClothSheenShader(material, sheenIntensity, backlitTranslucency) {
    var kStr = (sheenIntensity !== undefined ? sheenIntensity : 0.18).toFixed(3);
    var tStr = (backlitTranslucency !== undefined ? backlitTranslucency : 0.0).toFixed(3);
    material.onBeforeCompile = function (shader) {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying vec3 vKeyDirView;\nvarying vec3 vSunDirView;'
        )
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\n' +
          '  vKeyDirView = normalize((viewMatrix * vec4(normalize(vec3(-2.35, 2.95, 1.12)), 0.0)).xyz);\n' +
          '  vSunDirView = normalize((viewMatrix * vec4(normalize(vec3(-1.45, 3.35, -4.50)), 0.0)).xyz);'
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying vec3 vKeyDirView;\nvarying vec3 vSunDirView;'
        )
        .replace(
          '#include <lights_fragment_end>',
          '#include <lights_fragment_end>\n' +
          '  vec3 viewV = normalize(vViewPosition);\n' +
          '  vec3 kDirV = normalize(vKeyDirView);\n' +
          '  vec3 sDirV = normalize(vSunDirView);\n' +
          '  float fresnel = pow(1.0 - clamp(abs(dot(normal, viewV)), 0.0, 1.0), 3.2);\n' +
          '  float lightRim = 0.20 + 0.80 * clamp(max(dot(normal, kDirV), dot(normal, sDirV)) * 0.65 + 0.45, 0.0, 1.0);\n' +
          '  float aoMask = clamp(max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)) * 1.35, 0.25, 1.0);\n' +
          '  #ifdef USE_COLOR\n' +
          '    aoMask = smoothstep(0.26, 0.96, min(vColor.r, min(vColor.g, vColor.b)));\n' +
          '  #endif\n' +
          '  reflectedLight.indirectDiffuse += mix(diffuseColor.rgb, vec3(1.0, 0.97, 0.91), 0.34) * (' + kStr + ' * fresnel * lightRim * aoMask);\n' +
          '  if (' + tStr + ' > 0.001) {\n' +
          '    float backScatter = pow(clamp(dot(-sDirV, viewV), 0.0, 1.0), 2.4) * pow(1.0 - clamp(abs(dot(normal, viewV)), 0.0, 1.0), 1.6);\n' +
          '    reflectedLight.indirectDiffuse += mix(diffuseColor.rgb, vec3(1.0, 0.88, 0.70), 0.42) * (' + tStr + ' * backScatter * (0.30 + 0.70 * aoMask));\n' +
          '  }'
        );
    };
    material.customProgramCacheKey = function () {
      return 'cloth_sheen_sss_v3_' + kStr + '_' + tStr;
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
          '#include <begin_vertex>\n  vSunDirView = normalize((viewMatrix * vec4(normalize(vec3(-0.29, 0.56, -0.78)), 0.0)).xyz);'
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
          '  float backLit = pow(clamp(dot(-uSunV, viewV), 0.0, 1.0), 2.4) * (0.30 + 0.70 * clamp(dot(normal, uSunV) * -0.5 + 0.5, 0.0, 1.0));\n' +
          '  float leafLam = texture2D(uTranslucencyMap, vUv).r;\n' +
          '  reflectedLight.indirectDiffuse += vec3(0.45, 0.78, 0.18) * (backLit * 0.54 * leafLam);'
        );
    };
    material.customProgramCacheKey = function () {
      return 'ficus_leaf_sss_v3';
    };
  }

  // Central Material Registry
  var MATERIAL_REGISTRY = {};
  var fleeceCache = {};

  function buildSharedMaterials() {
    var floorTex = PT.createOakFloorTextures(1024, 1024);
    MATERIAL_REGISTRY.mat_wood_floor = new THREE.MeshStandardMaterial({
      name: 'mat_wood_floor',
      map: floorTex.map,
      bumpMap: floorTex.bumpMap,
      bumpScale: 0.011,
      normalMap: floorTex.normalMap,
      normalScale: new THREE.Vector2(0.90, 0.90),
      roughnessMap: floorTex.roughnessMap,
      roughness: 0.52,
      metalness: 0.03,
      envMapIntensity: 0.62,
      vertexColors: true
    });

    var rugTex = PT.createWovenRugTextures(1024, 1024);
    MATERIAL_REGISTRY.mat_woven_rug = new THREE.MeshStandardMaterial({
      name: 'mat_woven_rug',
      map: rugTex.map,
      bumpMap: rugTex.bumpMap,
      bumpScale: 0.016,
      normalMap: rugTex.normalMap,
      normalScale: new THREE.Vector2(1.10, 1.10),
      roughnessMap: rugTex.roughnessMap,
      roughness: 0.94,
      metalness: 0.00,
      envMapIntensity: 0.14
    });
    applyClothSheenShader(MATERIAL_REGISTRY.mat_woven_rug, 0.10, 0.0);

    var wallTex = PT.createAtelierPlasterBrickTextures(1024, 1024);
    MATERIAL_REGISTRY.mat_brick_wall = new THREE.MeshStandardMaterial({
      name: 'mat_brick_wall',
      map: wallTex.map,
      bumpMap: wallTex.bumpMap,
      bumpScale: 0.014,
      normalMap: wallTex.normalMap,
      normalScale: new THREE.Vector2(0.92, 0.92),
      roughnessMap: wallTex.roughnessMap,
      roughness: 0.98,
      metalness: 0.01,
      envMapIntensity: 0.24,
      vertexColors: true
    });

    var wainscotTex = PT.createWainscotWoodTextures(512, 512, 0x2F3B37);
    MATERIAL_REGISTRY.mat_wainscot_wood = new THREE.MeshStandardMaterial({
      name: 'mat_wainscot_wood',
      map: wainscotTex.map,
      bumpMap: wainscotTex.bumpMap,
      bumpScale: 0.008,
      normalMap: wainscotTex.normalMap,
      normalScale: new THREE.Vector2(0.70, 0.70),
      roughnessMap: wainscotTex.roughnessMap,
      roughness: 0.48,
      metalness: 0.03,
      envMapIntensity: 0.58,
      vertexColors: true
    });

    var woodTex = PT.createStraightGrainWoodTextures(1024, 1024, 0x6E472B);
    MATERIAL_REGISTRY.mat_wood_furniture = new THREE.MeshStandardMaterial({
      name: 'mat_wood_furniture',
      map: woodTex.map,
      bumpMap: woodTex.bumpMap,
      bumpScale: 0.009,
      normalMap: woodTex.normalMap,
      normalScale: new THREE.Vector2(0.82, 0.82),
      roughnessMap: woodTex.roughnessMap,
      roughness: 0.42,
      metalness: 0.03,
      envMapIntensity: 0.74
    });

    var brassTex = PT.createBrushedMetalTextures(512, 512, 0xDCAD5E, 52);
    MATERIAL_REGISTRY.mat_brushed_brass = new THREE.MeshStandardMaterial({
      name: 'mat_brushed_brass',
      map: brassTex.map,
      bumpMap: brassTex.bumpMap,
      bumpScale: 0.004,
      normalMap: brassTex.normalMap,
      normalScale: new THREE.Vector2(0.42, 0.42),
      roughnessMap: brassTex.roughnessMap,
      roughness: 0.23,
      metalness: 0.90,
      envMapIntensity: 1.35
    });

    var ironTex = PT.createBrushedMetalTextures(512, 512, 0x363B41, 122);
    MATERIAL_REGISTRY.mat_dark_iron = new THREE.MeshStandardMaterial({
      name: 'mat_dark_iron',
      map: ironTex.map,
      bumpMap: ironTex.bumpMap,
      bumpScale: 0.008,
      normalMap: ironTex.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: ironTex.roughnessMap,
      roughness: 0.56,
      metalness: 0.74,
      envMapIntensity: 0.88
    });

    var steelTex = PT.createBrushedMetalTextures(512, 512, 0xE2E8EE, 36);
    MATERIAL_REGISTRY.mat_shear_steel = new THREE.MeshStandardMaterial({
      name: 'mat_shear_steel',
      map: steelTex.map,
      normalMap: steelTex.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: steelTex.roughnessMap,
      roughness: 0.13,
      metalness: 0.94,
      envMapIntensity: 1.55
    });

    var cordTex = PT.createBraidedCordTextures(512, 512, 0xF4E8D4);
    MATERIAL_REGISTRY.mat_braided_cord = new THREE.MeshStandardMaterial({
      name: 'mat_braided_cord',
      map: cordTex.map,
      bumpMap: cordTex.bumpMap,
      bumpScale: 0.018,
      normalMap: cordTex.normalMap,
      normalScale: new THREE.Vector2(1.35, 1.35),
      roughnessMap: cordTex.roughnessMap,
      roughness: 0.88,
      metalness: 0.01,
      envMapIntensity: 0.16,
      emissive: new THREE.Color(0x000000),
      emissiveIntensity: 0.0
    });
    applyClothSheenShader(MATERIAL_REGISTRY.mat_braided_cord, 0.16, 0.18);

    var gloveTex = PT.createFleeceFabricTextures(256, 256, 0xFFFFFF, 3);
    MATERIAL_REGISTRY.mat_helper_glove = new THREE.MeshStandardMaterial({
      name: 'mat_helper_glove',
      map: gloveTex.map,
      normalMap: gloveTex.normalMap,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughnessMap: gloveTex.roughnessMap,
      color: 0xF2E6D5,
      roughness: 0.92,
      metalness: 0.00,
      envMapIntensity: 0.15,
      vertexColors: true
    });
    applyClothSheenShader(MATERIAL_REGISTRY.mat_helper_glove, 0.18, 0.10);

    // Dedicated exclusively to InstancedMesh spoolThreadInst (uses setColorAt)
    var spoolTex = PT.createRibKnitTextures(512, 512, 0xEFEAE0, 2, 7);
    MATERIAL_REGISTRY.mat_spool_thread = new THREE.MeshStandardMaterial({
      name: 'mat_spool_thread',
      map: spoolTex.map,
      normalMap: spoolTex.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: spoolTex.roughnessMap,
      roughness: 0.84,
      metalness: 0.01,
      envMapIntensity: 0.18
    });

    // Dedicated exclusively to InstancedMesh btnInst (uses setColorAt + dedicated shell/horn nacre texture!)
    var buttonTex = PT.createShellHornButtonTextures(256, 256);
    MATERIAL_REGISTRY.mat_tailor_button = new THREE.MeshStandardMaterial({
      name: 'mat_tailor_button',
      map: buttonTex.map,
      bumpMap: buttonTex.bumpMap,
      bumpScale: 0.004,
      normalMap: buttonTex.normalMap,
      normalScale: new THREE.Vector2(0.42, 0.42),
      roughnessMap: buttonTex.roughnessMap,
      color: 0xFFFFFF,
      roughness: 0.28,
      metalness: 0.05,
      envMapIntensity: 0.72,
      vertexColors: true
    });

    var ceramicTex = PT.createCeramicTextures(512, 512, 0x366A6E);
    MATERIAL_REGISTRY.mat_ceramic_pot = new THREE.MeshStandardMaterial({
      name: 'mat_ceramic_pot',
      map: ceramicTex.map,
      bumpMap: ceramicTex.bumpMap,
      bumpScale: 0.008,
      normalMap: ceramicTex.normalMap,
      normalScale: new THREE.Vector2(0.70, 0.70),
      roughnessMap: ceramicTex.roughnessMap,
      roughness: 0.14,
      metalness: 0.06,
      envMapIntensity: 1.32
    });

    var terraPotTex = PT.createNaturalStoneTextures(256, 256, 0xB8674B);
    MATERIAL_REGISTRY.mat_terracotta_pot = new THREE.MeshStandardMaterial({
      name: 'mat_terracotta_pot',
      map: terraPotTex.map,
      normalMap: terraPotTex.normalMap,
      normalScale: new THREE.Vector2(0.80, 0.80),
      roughnessMap: terraPotTex.roughnessMap,
      roughness: 0.88,
      metalness: 0.01,
      envMapIntensity: 0.18
    });

    var soilTex = PT.createPottingSoilTextures(512, 512);
    MATERIAL_REGISTRY.mat_potting_soil = new THREE.MeshStandardMaterial({
      name: 'mat_potting_soil',
      map: soilTex.map,
      normalMap: soilTex.normalMap,
      normalScale: new THREE.Vector2(1.20, 1.20),
      roughnessMap: soilTex.roughnessMap,
      roughness: 0.96,
      metalness: 0.00,
      envMapIntensity: 0.10,
      vertexColors: true
    });

    var barkTex = PT.createTreeBarkTextures(256, 512);
    MATERIAL_REGISTRY.mat_tree_bark = new THREE.MeshStandardMaterial({
      name: 'mat_tree_bark',
      map: barkTex.map,
      normalMap: barkTex.normalMap,
      normalScale: new THREE.Vector2(1.00, 1.00),
      roughnessMap: barkTex.roughnessMap,
      roughness: 0.89,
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
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: leafTex.roughnessMap,
      roughness: 0.34,
      metalness: 0.02,
      envMapIntensity: 0.64,
      side: THREE.DoubleSide
    });
    applyLeafTranslucencyShader(MATERIAL_REGISTRY.mat_foliage_leaf, leafTex.translucencyMap);

    // Non-instanced leaf material for window-sill small green plant (never shares instanceColor!)
    MATERIAL_REGISTRY.mat_sill_plant_leaf = new THREE.MeshStandardMaterial({
      name: 'mat_sill_plant_leaf',
      map: leafTex.map,
      normalMap: leafTex.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: leafTex.roughnessMap,
      roughness: 0.36,
      metalness: 0.02,
      envMapIntensity: 0.58,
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
      roughness: 0.84,
      metalness: 0.02,
      envMapIntensity: 0.24
    });

    var linenTex = PT.createLinenClothTextures(256, 256, 0x1D2B40);
    MATERIAL_REGISTRY.mat_navy_linen = new THREE.MeshStandardMaterial({
      name: 'mat_navy_linen',
      map: linenTex.map,
      normalMap: linenTex.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: linenTex.roughnessMap,
      roughness: 0.93,
      metalness: 0.00,
      envMapIntensity: 0.14
    });

    MATERIAL_REGISTRY.mat_pincushion_cloth = new THREE.MeshStandardMaterial({
      name: 'mat_pincushion_cloth',
      map: gloveTex.map,
      normalMap: gloveTex.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: gloveTex.roughnessMap,
      color: 0xA43731,
      roughness: 0.92,
      metalness: 0.00,
      envMapIntensity: 0.15,
      vertexColors: true
    });
    applyClothSheenShader(MATERIAL_REGISTRY.mat_pincushion_cloth, 0.18, 0.05);

    // Woven Willow / Rattan Basket Material (Section 7.1)
    var rattanTex = PT.createWovenRattanTextures(256, 256);
    MATERIAL_REGISTRY.mat_rattan_basket = new THREE.MeshStandardMaterial({
      name: 'mat_rattan_basket',
      map: rattanTex.map,
      bumpMap: rattanTex.bumpMap,
      bumpScale: 0.012,
      normalMap: rattanTex.normalMap,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: rattanTex.roughnessMap,
      roughness: 0.72,
      metalness: 0.02,
      envMapIntensity: 0.36,
      vertexColors: true
    });

    // Limestone Architectural Voussoir & Quoin Stone Trim (Section 7.2.1)
    var limeStoneTex = PT.createNaturalStoneTextures(256, 256, 0xDFD5C2);
    MATERIAL_REGISTRY.mat_limestone_trim = new THREE.MeshStandardMaterial({
      name: 'mat_limestone_trim',
      map: limeStoneTex.map,
      bumpMap: limeStoneTex.bumpMap,
      bumpScale: 0.010,
      normalMap: limeStoneTex.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: limeStoneTex.roughnessMap,
      roughness: 0.86,
      metalness: 0.01,
      envMapIntensity: 0.24
    });

    // Wordless Kraft Tailoring Pattern Paper (Section 7.2.2)
    var kraftTex = PT.createKraftPatternPaperTextures(512, 512);
    MATERIAL_REGISTRY.mat_kraft_pattern = new THREE.MeshStandardMaterial({
      name: 'mat_kraft_pattern',
      map: kraftTex.map,
      bumpMap: kraftTex.bumpMap,
      bumpScale: 0.006,
      normalMap: kraftTex.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: kraftTex.roughnessMap,
      roughness: 0.84,
      metalness: 0.01,
      envMapIntensity: 0.22,
      side: THREE.DoubleSide
    });

    // Wordless Measuring Ribbon Tape (Section 7.2.2)
    var ribbonMap = PT.createWordlessMeasureRibbonTexture(256, 64);
    MATERIAL_REGISTRY.mat_measure_ribbon = new THREE.MeshStandardMaterial({
      name: 'mat_measure_ribbon',
      map: ribbonMap,
      normalMap: linenTex.normalMap,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughness: 0.68,
      metalness: 0.02,
      envMapIntensity: 0.32,
      side: THREE.DoubleSide
    });

    // Sconce Enamel Shade Exterior & Warm Interior (Section 7.2.2)
    MATERIAL_REGISTRY.mat_enamel_shade = new THREE.MeshStandardMaterial({
      name: 'mat_enamel_shade',
      map: ceramicTex.map,
      normalMap: ceramicTex.normalMap,
      normalScale: new THREE.Vector2(0.25, 0.25),
      roughnessMap: ceramicTex.roughnessMap,
      color: 0x204B3B,
      roughness: 0.16,
      metalness: 0.08,
      envMapIntensity: 1.28
    });

    MATERIAL_REGISTRY.mat_enamel_inner = new THREE.MeshStandardMaterial({
      name: 'mat_enamel_inner',
      map: ceramicTex.map,
      color: 0xF8EBD2,
      emissive: new THREE.Color(0xFFB866),
      emissiveIntensity: 0.55,
      roughness: 0.28,
      metalness: 0.04,
      side: THREE.DoubleSide
    });

    MATERIAL_REGISTRY.mat_lamp_filament = new THREE.MeshBasicMaterial({
      name: 'mat_lamp_filament',
      map: ceramicTex.map,
      color: 0xFFE6B0
    });

    // Casement window glass (crisp sky/muntin Fresnel reflection, Section 3.2)
    MATERIAL_REGISTRY.mat_window_glass = new THREE.MeshStandardMaterial({
      name: 'mat_window_glass',
      roughnessMap: ceramicTex.roughnessMap,
      color: 0xDAEEFC,
      transparent: true,
      opacity: 0.15,
      roughness: 0.06,
      metalness: 0.15,
      envMapIntensity: 1.55,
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
      opacity: 0.72,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -2
    });

    // Dedicated soft floor-drop ambient shadow decal under suspended hero hoodie (Section 6.3.2)
    MATERIAL_REGISTRY.mat_soft_drop_ao = new THREE.MeshBasicMaterial({
      name: 'mat_soft_drop_ao',
      map: aoTex.map,
      alphaMap: aoTex.alphaMap,
      transparent: true,
      depthWrite: false,
      opacity: 0.34,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -3
    });

    var linAoTex = PT.createLinearAOTextures(128, 128);
    MATERIAL_REGISTRY.mat_corner_ao = new THREE.MeshBasicMaterial({
      name: 'mat_corner_ao',
      map: linAoTex.map,
      alphaMap: linAoTex.alphaMap,
      transparent: true,
      depthWrite: false,
      opacity: 0.54,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -2
    });

    MATERIAL_REGISTRY.mat_grommet_hole = new THREE.MeshBasicMaterial({
      name: 'mat_grommet_hole',
      map: soilTex.map,
      color: 0x110C08,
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
      bumpScale: 0.013,
      normalMap: fTex.normalMap,
      normalScale: new THREE.Vector2(1.20, 1.20),
      roughnessMap: fTex.roughnessMap,
      roughness: 0.94,
      metalness: 0.00,
      envMapIntensity: 0.14,
      vertexColors: true,
      side: THREE.DoubleSide
    });
    applyClothSheenShader(matFleece, 0.20, 0.15);

    var lTex = PT.createWaffleLiningTextures(512, 512, palette.lining, 4);
    var matLining = new THREE.MeshStandardMaterial({
      name: 'mat_hoodie_lining',
      map: lTex.map,
      bumpMap: lTex.bumpMap,
      bumpScale: 0.017,
      normalMap: lTex.normalMap,
      normalScale: new THREE.Vector2(1.35, 1.35),
      roughnessMap: lTex.roughnessMap,
      roughness: 0.95,
      metalness: 0.00,
      envMapIntensity: 0.12,
      vertexColors: true,
      side: THREE.DoubleSide
    });
    applyClothSheenShader(matLining, 0.16, 0.12);

    var rTex = PT.createRibKnitTextures(512, 512, palette.rib, 4, 2);
    var matRib = new THREE.MeshStandardMaterial({
      name: 'mat_hoodie_rib',
      map: rTex.map,
      bumpMap: rTex.bumpMap,
      bumpScale: 0.016,
      normalMap: rTex.normalMap,
      normalScale: new THREE.Vector2(1.30, 1.30),
      roughnessMap: rTex.roughnessMap,
      roughness: 0.92,
      metalness: 0.00,
      envMapIntensity: 0.14,
      vertexColors: true
    });
    applyClothSheenShader(matRib, 0.18, 0.08);

    MATERIAL_REGISTRY.mat_hoodie_fleece = matFleece;
    MATERIAL_REGISTRY.mat_hoodie_lining = matLining;
    MATERIAL_REGISTRY.mat_hoodie_rib = matRib;

    var set = { fleece: matFleece, lining: matLining, rib: matRib };
    fleeceCache[key] = set;
    return set;
  }

  // --- High-Subdivision Garment Geometries with Asymmetric Drape & Deep Cavity AO ---

  /**
   * Torso + Integrated Rolled 3D Neck Well Cavity (segU = 64, segV = 44)
   * Includes subtle asymmetric drape harmonics (Section 5.3.2) and deep 0.12 neck well AO (Section 6.3.3).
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
        tBody = v / 0.84;
        y = lerp(-0.44, 0.252, tBody) * scale;
        var shoulderTaper = tBody > 0.74 ? Math.cos(((tBody - 0.74) / 0.26) * Math.PI * 0.45) : 1.0;
        var hemBlouse = tBody < 0.14 ? Math.sin((tBody / 0.14) * Math.PI) * 0.022 : 0.0;
        var waistShape = 0.94 + 0.105 * Math.sin(tBody * Math.PI * 0.86);
        rx = (0.34 * waistShape * (0.44 + 0.56 * shoulderTaper) + hemBlouse) * scale;
        rz = (0.162 * (0.88 + 0.15 * Math.sin(tBody * Math.PI)) * (0.54 + 0.46 * shoulderTaper) + hemBlouse * 0.7) * scale;
      } else {
        var tw = (v - 0.84) / 0.16;
        wellDepth = tw;
        var lipArc = Math.sin(tw * Math.PI * 0.5);
        y = (0.252 + 0.008 * Math.sin(tw * Math.PI) - 0.118 * tw * tw) * scale;
        rx = lerp(0.148, 0.106, lipArc) * scale;
        rz = lerp(0.104, 0.076, lipArc) * scale;
      }

      for (var iu = 0; iu <= segU; iu++) {
        var u = iu / segU;
        var ang = u * Math.PI * 2.0;
        var cosA = Math.cos(ang);
        var sinA = Math.sin(ang);

        var bodyMask = (1.0 - wellDepth) * (1.0 - tBody * 0.56);
        var asymHarmonic = 0.018 * Math.sin(ang * 3.0 + 0.55 + tBody * 1.5) + 0.011 * Math.sin(ang * 5.0 - 0.8 + tBody * 1.2);
        var drape = 1.0 + (0.016 * Math.sin(ang * 4.0 + tBody * 1.8) + asymHarmonic) * bodyMask;
        var hangerTip = (1.0 - wellDepth) * Math.pow(Math.abs(cosA), 3.0) * smoothstep(0.62, 0.86, tBody) * (1.0 - smoothstep(0.88, 1.0, tBody)) * 0.028 * scale;
        var frontChest = sinA > 0 ? (1.07 - 0.05 * wellDepth) : (0.93 + 0.03 * wellDepth);

        var x = cosA * rx * drape + (cosA >= 0 ? hangerTip : -hangerTip);
        var z = sinA * rz * frontChest * drape;

        positions.push(x, y, z);
        uvs.push(u * 2.0, v <= 0.84 ? (tBody * 1.45) : (1.45 + wellDepth * 0.25));

        var ao = 1.0;
        if (wellDepth > 0.0) {
          ao = lerp(0.84, 0.12, smoothstep(0.0, 0.92, wellDepth));
        } else {
          var hemAO = lerp(0.68, 1.0, smoothstep(0.0, 0.08, tBody));
          var armpitMask = Math.pow(Math.abs(cosA), 2.4) * Math.exp(-Math.pow((tBody - 0.66) / 0.17, 2.0));
          var armpitAO = 1.0 - 0.52 * armpitMask; // deep underarm shadow down to ~0.48
          var foldAO = 0.94 + 0.06 * Math.sin(ang * 3.0 + 0.55 + tBody * 1.5);
          ao = clamp(hemAO * armpitAO * foldAO, 0.12, 1.0);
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
   * Ribbed Hem with 44 2x2 Rib Wales & Rolled Bottom Edge Thickness (segU = 64, segV = 14)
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
        var tl = 1.0 - (v / 0.22);
        underLip = tl;
        y = lerp(-0.536, -0.520, tl) * scale;
        rx = lerp(0.296, 0.278, tl) * scale;
        rz = lerp(0.144, 0.130, tl) * scale;
      } else {
        var tb = (v - 0.22) / 0.78;
        y = lerp(-0.536, -0.436, tb) * scale;
        var bulge = 1.0 + 0.055 * Math.sin(tb * Math.PI);
        rx = lerp(0.296, 0.326, tb) * bulge * scale;
        rz = lerp(0.144, 0.159, tb) * bulge * scale;
      }

      for (var iu = 0; iu <= segU; iu++) {
        var u = iu / segU;
        var ang = u * Math.PI * 2.0;
        var ribProf = smoothstep(-0.65, 0.65, Math.sin(ang * 44.0));
        var waleSigned = ribProf * 2.0 - 1.0;
        var waleDisp = (1.0 - underLip * 0.7) * 0.0032 * waleSigned * scale;

        var x = Math.cos(ang) * (rx + waleDisp);
        var z = Math.sin(ang) * (rz + waleDisp * 0.85);
        positions.push(x, y, z);
        uvs.push(u * 3.2, v * 0.65);

        var topSeamAO = v > 0.86 ? lerp(1.0, 0.68, (v - 0.86) / 0.14) : 1.0;
        var lipAO = lerp(1.0, 0.24, underLip);
        var waleAO = lerp(0.72, 1.0, ribProf);
        var ao = clamp(topSeamAO * lipAO * waleAO, 0.20, 1.0);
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
   * 3D Kangaroo Pocket Group (Asymmetric u=0.485 belly swell + Deep AO=0.10 inner pocket bag cavities)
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
      return Math.sqrt(Math.max(0.02, 1.0 - Math.pow(xVal / (0.345 * s), 2.0))) * 0.172 * s;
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
      var stepV = smoothstep(0.0, 0.07, v) * smoothstep(0.0, 0.07, 1.0 - v);

      for (var iu = 0; iu <= segU; iu++) {
        var u = iu / segU;
        var x = lerp(-halfW, halfW, u);
        var baseZ = torsoSurfaceZ(x);

        var sideDist = Math.min(u, 1.0 - u);
        var isEntryZone = smoothstep(0.30, 0.40, v) * (1.0 - smoothstep(0.95, 1.0, v));
        var stepU = lerp(smoothstep(0.0, 0.07, sideDist), 0.75 + 0.25 * smoothstep(0.0, 0.10, sideDist), isEntryZone);

        // Subtle natural cloth bias centered at u = 0.485 (Section 5.3.2)
        var uSkew = u < 0.485 ? (u / 0.485) * 0.5 : 0.5 + ((u - 0.485) / 0.515) * 0.5;
        var belly = Math.sin(uSkew * Math.PI) * Math.sin(Math.pow(v, 0.76) * Math.PI);
        var microFold = 0.0025 * Math.sin(u * Math.PI * 3.0 + 0.4) * Math.sin(v * Math.PI);
        var lift = (0.010 * stepV * stepU + 0.033 * belly + microFold) * s;
        var entryGap = isEntryZone * (1.0 - smoothstep(0.0, 0.16, sideDist)) * 0.019 * s;

        positions.push(x, y, baseZ + lift + entryGap);
        uvs.push(u * 0.95, v * 0.75);

        var edgeProx = Math.min(Math.min(v, 1.0 - v), sideDist * (1.0 - 0.65 * isEntryZone));
        var ao = lerp(0.62, 1.0, smoothstep(0.0, 0.12, edgeProx));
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

    var buildPocketWeltAndCavity = function (sgn) {
      var weltPts = [];
      for (var k = 0; k <= 6; k++) {
        var tv = lerp(0.33, 0.99, k / 6);
        var wy = lerp(-0.425, -0.170, tv) * s;
        var wx = sgn * pocketHalfW(tv);
        var wz = torsoSurfaceZ(wx) + (0.016 + 0.011 * Math.sin((k / 6) * Math.PI)) * s;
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
        var rw = 0.0125 * s * endTaper;
        var rt = 0.0060 * s * endTaper;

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
          var aoW = 0.76 + 0.24 * (0.5 + 0.5 * Math.sin(th));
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

      // Deep Pocket Interior Cavity (AO = 0.10, Section 6.3.3)
      var cavPos = [], cavUv = [], cavCol = [], cavIdx = [];
      var cavSteps = 12;
      for (var ci = 0; ci <= cavSteps; ci++) {
        var tc = lerp(0.35, 0.96, ci / cavSteps);
        var cy = lerp(-0.425, -0.170, tc) * s;
        var outerX = sgn * (pocketHalfW(tc) - 0.004 * s);
        var innerX = sgn * (pocketHalfW(tc) - 0.050 * s);
        var zTorsoO = torsoSurfaceZ(outerX) + 0.003 * s;
        var zPouchO = torsoSurfaceZ(outerX) + 0.021 * s;
        var zInner = torsoSurfaceZ(innerX) + 0.007 * s;

        cavPos.push(outerX, cy, zTorsoO, outerX, cy, zPouchO, innerX, cy, zInner);
        cavUv.push(0, tc, 0.5, tc, 1, tc);
        cavCol.push(0.16, 0.16, 0.16, 0.20, 0.20, 0.20, 0.10, 0.10, 0.10);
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
   * Section 5.1: 64x36 Asymmetric Empty-Hanger Flattened Sleeve (flatRatio 0.62),
   * Upper-Arm Gravity Drapes, Deep Diagonal Elbow Flexion Creases + Outer Silhouette Buckling (AO 0.44),
   * Under-Sleeve Inseam Welt, Pre-Cuff Blousing Step (0.088s -> 0.059s) + Coverstitch Ring,
   * and Forward-Tilted (rotX = -0.24) Double-Turnback 26-Wale 2x2 Ribbed Cuff (AO 0.12 cavity).
   */
  function createSleeveMeshGroup(scale, sideSign, mats) {
    var grp = new THREE.Group();
    var s = scale;
    var sg = sideSign; // -1 left, +1 right

    var asymPhase = sg > 0 ? 0.0 : 0.68;
    var asymFwd = sg > 0 ? 0.012 : 0.0;

    var curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sg * 0.248 * s, 0.182 * s, 0.004 * s),
      new THREE.Vector3(sg * 0.355 * s, 0.068 * s, 0.016 * s),
      new THREE.Vector3(sg * 0.418 * s, -0.105 * s, (0.042 + asymFwd) * s),
      new THREE.Vector3(sg * 0.442 * s, -0.265 * s, (0.078 + asymFwd) * s),
      new THREE.Vector3(sg * 0.448 * s, -0.398 * s, (0.112 + asymFwd) * s)
    ]);

    var tubularSegs = 64;
    var radialSegs = 36;
    var pos = [];
    var uvs = [];
    var cols = [];
    var idx = [];

    var tan = new THREE.Vector3();
    var worldZ = new THREE.Vector3(0, 0, 1);
    var latAxis = new THREE.Vector3();
    var fwdAxis = new THREE.Vector3();

    var inseamPts = [];
    var wristRingPts = [];

    for (var i = 0; i <= tubularSegs; i++) {
      var t = i / tubularSegs;
      var pt = curve.getPointAt(t);
      curve.getTangentAt(t, tan);

      latAxis.crossVectors(tan, worldZ).normalize();
      fwdAxis.crossVectors(latAxis, tan).normalize();
      if (fwdAxis.z < 0) fwdAxis.negate();

      // Base lateral profile + dramatic pre-cuff blousing swell (0.088s) cinching sharply to 0.059s at t=1.0
      var upperTaper = lerp(0.116, 0.0735, clamp(t / 0.78, 0.0, 1.0)) * (1.0 + 0.045 * Math.sin(clamp(t / 0.78, 0.0, 1.0) * Math.PI));
      var blouseSwell = 0.0155 * smoothstep(0.73, 0.86, t) * (1.0 - smoothstep(0.89, 0.985, t));
      var wristCinch = smoothstep(0.90, 1.00, t);
      var baseLatR = lerp(upperTaper + blouseSwell, 0.059, wristCinch) * s;

      // Empty hanging sleeve flattening: 0.78 at shoulder cap -> 0.62 along hanging arm -> 0.72 at cuff seam
      var armFlat = lerp(0.78, 0.62, smoothstep(0.04, 0.28, t));
      var flatRatio = lerp(armFlat, 0.72, smoothstep(0.88, 1.00, t));

      // Overhang fold drooping -0.006s over cuff seam at t = 0.91..0.98
      var blouseOverhangY = -0.0065 * smoothstep(0.86, 0.94, t) * (1.0 - smoothstep(0.95, 1.00, t)) * s;
      var gravSagY = -0.009 * Math.sin(t * Math.PI) * s + blouseOverhangY;

      // Upper-arm diagonal gravity drape envelope (t = 0.14..0.46)
      var upperDrapeEnv = smoothstep(0.12, 0.22, t) * (1.0 - smoothstep(0.38, 0.48, t));
      // Elbow diagonal chevron crease envelope (t = 0.36..0.68) & outer counter-buckle (t = 0.44..0.64)
      var elbowEnv = smoothstep(0.35, 0.41, t) * (1.0 - smoothstep(0.61, 0.69, t));
      var outerElbowEnv = smoothstep(0.43, 0.48, t) * (1.0 - smoothstep(0.59, 0.65, t));
      var outerWaveRaw = Math.sin(((t - 0.44) / 0.20) * Math.PI * 4.0 + asymPhase * 0.7);
      // Pre-cuff 9 irregular vertical gather pleats (t = 0.75..0.98)
      var blousePleatEnv = smoothstep(0.74, 0.85, t) * (1.0 - smoothstep(0.95, 1.00, t));

      for (var j = 0; j <= radialSegs; j++) {
        var u = j / radialSegs;
        var theta = u * Math.PI * 2.0;
        var cosT = Math.cos(theta);
        var sinT = Math.sin(theta);

        // 1. Upper-arm 2 diagonal gravity drape hollows from shoulder tip toward inner elbow
        var drapeWave = Math.sin(theta * 2.0 + sg * t * 3.2 + asymPhase);
        var drapeHollow = Math.pow(Math.max(0.0, drapeWave), 2.2) * (0.35 + 0.65 * Math.abs(sinT));
        var upperDrapeDisp = -0.011 * upperDrapeEnv * drapeHollow * s;

        // 2. Diagonal chevron/diamond elbow flexion creases (inner-front) + outer silhouette counter-buckling
        var diagT = ((t - 0.36) / 0.32) + 0.16 * Math.cos(theta - sg * 0.35) + asymPhase * 0.08;
        var rawW = Math.sin(diagT * Math.PI * 7.0);
        var ridge = Math.pow(Math.max(0.0, rawW), 0.75);
        var trough = Math.pow(Math.max(0.0, -rawW), 1.85);

        var innerFrontMask = Math.pow(clamp((-sg * cosT) * 0.62 + sinT * 0.62, 0.0, 1.0), 1.25);
        var innerElbowDisp = elbowEnv * innerFrontMask * (0.019 * ridge - 0.023 * trough) * s;

        var outerMask = Math.pow(clamp(sg * cosT * 0.80 + 0.20, 0.0, 1.0), 1.6);
        var outerBuckleDisp = outerElbowEnv * outerMask * (
          0.011 * Math.max(0.0, outerWaveRaw) - 0.008 * Math.max(0.0, -outerWaveRaw)
        ) * s;

        // 3. Irregular 9-pleat blousing gathers above wrist cuff
        var pleatRaw = 0.66 * Math.sin(theta * 9.0 + asymPhase + t * 1.3) + 0.34 * Math.sin(theta * 5.0 - asymPhase * 1.4);
        var pleatDisp = blousePleatEnv * (pleatRaw >= 0.0 ? pleatRaw * 0.012 : pleatRaw * 0.010) * s;

        // 4. Under-sleeve inseam groove along inner-facing axis (-sg * cosT > 0.94)
        var inseamAlign = clamp((-sg * cosT) * 0.96 - Math.abs(sinT) * 0.35, 0.0, 1.0);
        var inseamGroove = Math.pow(inseamAlign, 6.0) * (1.0 - wristCinch * 0.5);

        var totalDispLat = upperDrapeDisp * 0.75 + innerElbowDisp + outerBuckleDisp + pleatDisp - inseamGroove * 0.0028 * s;
        var totalDispFwd = upperDrapeDisp + innerElbowDisp * 0.88 + outerBuckleDisp * 0.55 + pleatDisp * 0.85;

        var rLat = baseLatR + totalDispLat;
        var rFwd = baseLatR * flatRatio + totalDispFwd;

        var vx = pt.x + cosT * rLat * latAxis.x + sinT * rFwd * fwdAxis.x;
        var vy = pt.y + cosT * rLat * latAxis.y + sinT * rFwd * fwdAxis.y + gravSagY * (0.55 - 0.45 * cosT * sg);
        var vz = pt.z + cosT * rLat * latAxis.z + sinT * rFwd * fwdAxis.z;

        pos.push(vx, vy, vz);
        uvs.push(u * 1.15, t * 1.60);

        // Rich multi-scale vertex AO: elbow trough 0.44, blousing pleat valley 0.54, inseam groove 0.66
        var armpitAO = t < 0.15 ? lerp(0.56 + 0.28 * clamp(sg * cosT, 0, 1), 1.0, t / 0.15) : 1.0;
        var drapeAO = 1.0 - 0.28 * upperDrapeEnv * drapeHollow;
        var elbowCreaseAO = 1.0 - 0.56 * clamp(elbowEnv * innerFrontMask * trough * 1.08, 0.0, 1.0)
                          - 0.22 * outerElbowEnv * outerMask * Math.max(0.0, -outerWaveRaw);
        var blousePleatAO = 1.0 - 0.46 * blousePleatEnv * clamp(-pleatRaw, 0.0, 1.0);
        var cuffJoinAO = t > 0.91 ? lerp(1.0, 0.62, (t - 0.91) / 0.09) : 1.0;
        var inseamAO = 1.0 - 0.34 * inseamGroove;
        var underSleeveAO = 0.91 + 0.09 * sinT;

        var ao = clamp(armpitAO * drapeAO * elbowCreaseAO * blousePleatAO * cuffJoinAO * inseamAO * underSleeveAO, 0.42, 1.0);
        cols.push(ao, ao, ao);

        // Sample wrist stitch ring at t = 1.0
        if (i === tubularSegs && j < radialSegs) {
          wristRingPts.push(new THREE.Vector3(vx, vy, vz));
        }
      }

      // Sample inner-sleeve longitudinal inseam welt points (t = 0.03..0.98)
      if (i >= 2 && i <= tubularSegs - 1 && (i % 2 === 0)) {
        var inCos = -sg;
        var rInLat = baseLatR - 0.0012 * s;
        inseamPts.push(new THREE.Vector3(
          pt.x + inCos * rInLat * latAxis.x - 0.006 * s * fwdAxis.x,
          pt.y + inCos * rInLat * latAxis.y + gravSagY * 0.95,
          pt.z + inCos * rInLat * latAxis.z - 0.006 * s * fwdAxis.z
        ));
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

    // Under-sleeve longitudinal inseam seam tube (Section 5.1.3)
    if (inseamPts.length >= 4) {
      var inseamGeo = fillUniformVertexColor(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(inseamPts), 28, 0.0036 * s, 6, false),
        0.66
      );
      var inseamMesh = new THREE.Mesh(inseamGeo, mats.fleece);
      inseamMesh.castShadow = true;
      inseamMesh.receiveShadow = true;
      grp.add(inseamMesh);
    }

    // Elliptical sleeve-to-cuff coverstitch seam ring (Section 5.1.4)
    if (wristRingPts.length >= 8) {
      var cuffStitchGeo = fillUniformVertexColor(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(wristRingPts, true), 36, 0.0034 * s, 7, true),
        0.54
      );
      var cuffStitchMesh = new THREE.Mesh(cuffStitchGeo, mats.fleece);
      cuffStitchMesh.castShadow = true;
      cuffStitchMesh.receiveShadow = true;
      grp.add(cuffStitchMesh);
    }

    // Double-Turnback 26-Wale 2x2 Ribbed Cuff (56x22, outer R 0.060s -> 0.051s, flatRatio 0.72, wall 0.014s, inner AO 0.12)
    var cSegU = 56, cSegV = 22;
    var cPos = [], cUv = [], cCol = [], cIdx = [];
    for (var cv = 0; cv <= cSegV; cv++) {
      var vf = cv / cSegV;
      var cy, crLat, crFwd, cavDepth = 0.0, lipCurve = 0.0;
      if (vf <= 0.64) {
        var to = vf / 0.64;
        cy = lerp(0.004, -0.082, to) * s;
        var rad = lerp(0.060, 0.051, to) * (1.0 + 0.032 * Math.sin(to * Math.PI)) * s;
        crLat = rad;
        crFwd = rad * 0.72;
      } else {
        // Thick 0.014s double-turnback folded lip curling inward and ascending 0.055s into dark AO=0.12 sleeve tunnel
        var ti = (vf - 0.64) / 0.36;
        cavDepth = ti;
        lipCurve = Math.sin(clamp(ti / 0.32, 0.0, 1.0) * Math.PI);
        cy = (-0.082 - 0.0045 * Math.sin(clamp(ti / 0.30, 0.0, 1.0) * Math.PI) + 0.055 * Math.pow(clamp((ti - 0.18) / 0.82, 0.0, 1.0), 1.35)) * s;
        var radIn = lerp(0.051, 0.037, smoothstep(0.0, 0.38, ti)) * (1.0 - 0.22 * smoothstep(0.65, 1.0, ti)) * s;
        crLat = radIn;
        crFwd = radIn * 0.72;
      }

      for (var cu = 0; cu <= cSegU; cu++) {
        var uf = cu / cSegU;
        var angC = uf * Math.PI * 2.0;
        var ribProfile = smoothstep(-0.65, 0.65, Math.sin(angC * 26.0));
        var ribSigned = ribProfile * 2.0 - 1.0;
        var waleAmp = (1.0 - smoothstep(0.15, 0.75, cavDepth) * 0.85) * 0.0042 * ribSigned * s;

        cPos.push(
          Math.cos(angC) * (crLat + waleAmp),
          cy,
          Math.sin(angC) * (crFwd + waleAmp * 0.80)
        );
        cUv.push(uf * 2.4, vf * 0.95);

        var waleAO = lerp(0.64, 1.0, ribProfile);
        var aoC;
        if (cavDepth > 0.0) {
          var tunnelAO = lerp(0.88, 0.12, smoothstep(0.06, 0.78, cavDepth));
          aoC = tunnelAO * lerp(waleAO, 1.0, smoothstep(0.0, 0.5, cavDepth)) + lipCurve * 0.04;
        } else {
          var topCrevice = vf < 0.12 ? lerp(0.64, 1.0, vf / 0.12) : 1.0;
          aoC = waleAO * topCrevice;
        }
        aoC = clamp(aoC, 0.12, 1.0);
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
    // Forward tilt (-0.24) aligned with forearm tangent so double-turnback lip & dark sleeve hole face the camera!
    cuffMesh.rotation.order = 'ZXY';
    cuffMesh.rotation.x = -0.24;
    cuffMesh.rotation.z = -sg * 0.05;
    cuffMesh.castShadow = true;
    cuffMesh.receiveShadow = true;
    grp.add(cuffMesh);

    return grp;
  }

  /**
   * Garment Tailoring Seams & Ribbed Neck V-Gusset Group
   */
  function createHoodieSeamsGroup(scale, mats) {
    var grp = new THREE.Group();
    var s = scale;

    var addSeamTube = function (pts, closed, tubularSegs, radius, aoVal) {
      var curve = new THREE.CatmullRomCurve3(pts, !!closed);
      var geo = fillUniformVertexColor(new THREE.TubeGeometry(curve, tubularSegs, radius, 8, !!closed), aoVal || 0.82);
      var mesh = new THREE.Mesh(geo, mats.fleece);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      grp.add(mesh);
    };

    [-1, 1].forEach(function (sg) {
      addSeamTube([
        new THREE.Vector3(sg * 0.240 * s, 0.214 * s, 0.002 * s),
        new THREE.Vector3(sg * 0.260 * s, 0.145 * s, 0.076 * s),
        new THREE.Vector3(sg * 0.290 * s, 0.045 * s, 0.086 * s),
        new THREE.Vector3(sg * 0.296 * s, -0.025 * s, 0.008 * s),
        new THREE.Vector3(sg * 0.284 * s, 0.048 * s, -0.074 * s),
        new THREE.Vector3(sg * 0.256 * s, 0.145 * s, -0.068 * s)
      ], true, 36, 0.0046 * s, 0.80);

      addSeamTube([
        new THREE.Vector3(sg * 0.136 * s, 0.252 * s, -0.008 * s),
        new THREE.Vector3(sg * 0.192 * s, 0.238 * s, -0.004 * s),
        new THREE.Vector3(sg * 0.242 * s, 0.214 * s, 0.002 * s)
      ], false, 16, 0.0040 * s, 0.84);
    });

    var collarPts = [];
    for (var ci = 0; ci < 24; ci++) {
      var ca = (ci / 24) * Math.PI * 2.0;
      var cx = Math.cos(ca) * 0.146 * s;
      var cz = Math.sin(ca) * (Math.sin(ca) > 0 ? 0.110 : 0.096) * s;
      var cy = (0.251 - (Math.sin(ca) > 0 ? 0.011 * Math.sin(ca) : 0.0)) * s;
      collarPts.push(new THREE.Vector3(cx, cy, cz));
    }
    addSeamTube(collarPts, true, 32, 0.0040 * s, 0.78);

    var chestZAt = function (xv, yv) {
      var tB = clamp((yv / s + 0.44) / 0.692, 0.0, 1.0);
      var shTap = tB > 0.74 ? Math.cos(((tB - 0.74) / 0.26) * Math.PI * 0.45) : 1.0;
      var rx = 0.34 * (0.94 + 0.105 * Math.sin(tB * Math.PI * 0.86)) * (0.44 + 0.56 * shTap) * s;
      var rz = 0.162 * (0.88 + 0.15 * Math.sin(tB * Math.PI)) * (0.54 + 0.46 * shTap) * 1.07 * s;
      var cSin = Math.sqrt(Math.max(0.05, 1.0 - Math.pow(xv / Math.max(0.05, rx), 2.0)));
      return cSin * rz + 0.0038 * s;
    };

    var vRows = 8;
    var gPos = [], gUv = [], gCol = [], gIdx = [];
    for (var vr = 0; vr <= vRows; vr++) {
      var vt = vr / vRows;
      var gy = lerp(0.163, 0.240, vt) * s;
      var hw = Math.max(0.0015 * s, 0.043 * vt * s);
      for (var vc = 0; vc <= 6; vc++) {
        var vu = vc / 6;
        var gx = lerp(-hw, hw, vu);
        gPos.push(gx, gy, chestZAt(gx, gy));
        gUv.push(vu * 0.5, vt * 0.4);
        var aoG = 0.84 + 0.14 * Math.sin(vu * Math.PI);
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

    addSeamTube([
      new THREE.Vector3(-0.044 * s, 0.240 * s, chestZAt(-0.044 * s, 0.240 * s) + 0.001 * s),
      new THREE.Vector3(-0.021 * s, 0.199 * s, chestZAt(-0.021 * s, 0.199 * s) + 0.001 * s),
      new THREE.Vector3(0.0, 0.161 * s, chestZAt(0, 0.161 * s) + 0.0015 * s),
      new THREE.Vector3(0.021 * s, 0.199 * s, chestZAt(0.021 * s, 0.199 * s) + 0.001 * s),
      new THREE.Vector3(0.044 * s, 0.240 * s, chestZAt(0.044 * s, 0.240 * s) + 0.001 * s)
    ], false, 18, 0.0028 * s, 0.74);

    var hemRingPts = [];
    for (var hi = 0; hi < 32; hi++) {
      var ha = (hi / 32) * Math.PI * 2.0;
      var hSin = Math.sin(ha);
      var hFront = hSin > 0 ? 1.07 : 0.93;
      hemRingPts.push(new THREE.Vector3(
        Math.cos(ha) * 0.324 * s,
        -0.438 * s,
        hSin * 0.146 * hFront * s
      ));
    }
    addSeamTube(hemRingPts, true, 48, 0.0036 * s, 0.76);

    return grp;
  }

  /**
   * Section 5.2.3 & 6.1: Contoured Solid-Wood Tailor's Hanger (40x16 swept closed-tip body)
   * + Turned Brass Ferrule Washer + Brass Hook normalized to exact inner saddle Y = 0.515 * s.
   */
  function createWoodenHangerGroup(scale) {
    var grp = new THREE.Group();
    var s = scale;

    // 40x16 custom contoured wooden hanger sweep with closed hemispherical shoulder tips & central neck block
    var armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.305 * s, 0.188 * s, 0.018 * s),
      new THREE.Vector3(-0.185 * s, 0.258 * s, 0.006 * s),
      new THREE.Vector3(0.0, 0.312 * s, -0.003 * s),
      new THREE.Vector3(0.185 * s, 0.258 * s, 0.006 * s),
      new THREE.Vector3(0.305 * s, 0.188 * s, 0.018 * s)
    ]);

    var segL = 40;
    var segR = 16;
    var frames = armCurve.computeFrenetFrames(segL, false);
    var hPos = [], hUv = [], hIdx = [];
    var tan = new THREE.Vector3();
    var upAxis = new THREE.Vector3();
    var fwdAxis = new THREE.Vector3();

    for (var i = 0; i <= segL; i++) {
      var u = i / segL; // 0 (left tip) .. 0.5 (neck boss) .. 1 (right tip)
      var pt = armCurve.getPointAt(u);
      armCurve.getTangentAt(u, tan);

      // Keep consistent vertical & front-back section axes
      fwdAxis.set(0, 0, 1);
      upAxis.crossVectors(fwdAxis, tan).normalize();
      if (upAxis.y < 0) upAxis.negate();
      fwdAxis.crossVectors(tan, upAxis).normalize();

      var distEnd = Math.min(u, 1.0 - u); // 0 at tips -> 0.5 at center
      var tipDome = distEnd < 0.06 ? Math.sqrt(Math.max(0.0, 1.0 - Math.pow(1.0 - distEnd / 0.06, 2.0))) : 1.0;
      var centerBoss = Math.exp(-Math.pow((u - 0.5) / 0.11, 2.0));
      var shoulderFlare = smoothstep(0.24, 0.06, distEnd);

      // Height 0.052s at central neck block, sleek 0.026s along arms; depth flares to 0.036s at shoulder tips!
      var halfH = (0.0135 + 0.0125 * centerBoss) * tipDome * s;
      var halfD = (0.0092 + 0.0088 * shoulderFlare + 0.0085 * centerBoss) * tipDome * s;

      for (var j = 0; j <= segR; j++) {
        var v = j / segR;
        var th = v * Math.PI * 2.0;
        // Slightly flat underside & rounded top crest like a real shaped wooden coat hanger
        var cT = Math.cos(th);
        var sT = Math.sin(th);
        var yLoc = (sT >= 0 ? sT : sT * 0.78) * halfH + centerBoss * 0.006 * s;
        var zLoc = cT * halfD;

        hPos.push(
          pt.x + upAxis.x * yLoc + fwdAxis.x * zLoc,
          pt.y + upAxis.y * yLoc + fwdAxis.y * zLoc,
          pt.z + upAxis.z * yLoc + fwdAxis.z * zLoc
        );
        hUv.push(u * 1.4, v * 0.45);
      }
    }
    for (var r = 0; r < segL; r++) {
      for (var c = 0; c < segR; c++) {
        var a = r * (segR + 1) + c;
        var b = a + 1;
        var d = (r + 1) * (segR + 1) + c;
        var e = d + 1;
        hIdx.push(a, d, b, b, d, e);
      }
    }
    var hangerWoodGeo = new THREE.BufferGeometry();
    hangerWoodGeo.setAttribute('position', new THREE.Float32BufferAttribute(hPos, 3));
    hangerWoodGeo.setAttribute('uv', new THREE.Float32BufferAttribute(hUv, 2));
    hangerWoodGeo.setIndex(hIdx);
    hangerWoodGeo.computeVertexNormals();

    var hangerWoodMesh = new THREE.Mesh(hangerWoodGeo, MATERIAL_REGISTRY.mat_wood_furniture);
    hangerWoodMesh.castShadow = true;
    hangerWoodMesh.receiveShadow = true;
    grp.add(hangerWoodMesh);

    // Turned brass ferrule collar washer at neck crest (y = 0.338s .. 0.360s)
    var ferrulePts = [
      new THREE.Vector2(0.001, 0.336 * s),
      new THREE.Vector2(0.020 * s, 0.338 * s),
      new THREE.Vector2(0.021 * s, 0.344 * s),
      new THREE.Vector2(0.015 * s, 0.349 * s),
      new THREE.Vector2(0.016 * s, 0.356 * s),
      new THREE.Vector2(0.011 * s, 0.361 * s),
      new THREE.Vector2(0.001, 0.361 * s)
    ];
    var ferruleMesh = new THREE.Mesh(new THREE.LatheGeometry(ferrulePts, 24), MATERIAL_REGISTRY.mat_brushed_brass);
    ferruleMesh.position.z = -0.003 * s;
    ferruleMesh.castShadow = true;
    grp.add(ferruleMesh);

    // Brass Hook: wire radius 0.0078s, apex centerline at (0, 0.5228s, 0) => exact inner bearing saddle Y = 0.515s!
    var hookWireR = 0.0078 * s;
    var hookApexCenterY = (HOOK_SADDLE_LOCAL_Y + 0.0078) * s; // 0.5228 * s
    var hookCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.0, 0.356 * s, -0.003 * s),
      new THREE.Vector3(0.0, 0.418 * s, -0.001 * s),
      new THREE.Vector3(0.033 * s, 0.476 * s, 0.0),
      new THREE.Vector3(0.0, hookApexCenterY, 0.0),
      new THREE.Vector3(-0.036 * s, 0.494 * s, 0.0),
      new THREE.Vector3(-0.041 * s, 0.472 * s, 0.0)
    ]);
    var hookGeo = new THREE.TubeGeometry(hookCurve, 30, hookWireR, 12, false);
    var hookMesh = new THREE.Mesh(hookGeo, MATERIAL_REGISTRY.mat_brushed_brass);
    hookMesh.castShadow = true;
    grp.add(hookMesh);

    // Turned rounded brass ball tip sealing the hook end
    var tipPts = [
      new THREE.Vector2(0.0005 * s, -0.0095 * s),
      new THREE.Vector2(0.0075 * s, -0.0070 * s),
      new THREE.Vector2(0.0098 * s, 0.0),
      new THREE.Vector2(0.0078 * s, 0.0070 * s),
      new THREE.Vector2(0.0005 * s, 0.0095 * s)
    ];
    var hookTip = new THREE.Mesh(new THREE.LatheGeometry(tipPts, 16), MATERIAL_REGISTRY.mat_brushed_brass);
    hookTip.position.set(-0.041 * s, 0.472 * s, 0.0);
    hookTip.castShadow = true;
    grp.add(hookTip);

    return grp;
  }

  /**
   * Section 4.2.3: Refined Small Turned Brass Grommet (outerR 0.0195s, innerR 0.0108s, 32x10 Lathe)
   * Embedded flush onto the flat hood casing normal.
   */
  function createBrassGrommetAssembly(scale) {
    var grp = new THREE.Group();
    var s = scale;

    var flangePts = [
      new THREE.Vector2(0.0108 * s, -0.0048 * s),
      new THREE.Vector2(0.0184 * s, -0.0040 * s),
      new THREE.Vector2(0.0195 * s, -0.0014 * s),
      new THREE.Vector2(0.0195 * s, 0.0016 * s),
      new THREE.Vector2(0.0180 * s, 0.0044 * s),
      new THREE.Vector2(0.0154 * s, 0.0054 * s),
      new THREE.Vector2(0.0128 * s, 0.0045 * s),
      new THREE.Vector2(0.0112 * s, 0.0020 * s),
      new THREE.Vector2(0.0108 * s, -0.0012 * s),
      new THREE.Vector2(0.0108 * s, -0.0048 * s)
    ];
    var grommetGeo = new THREE.LatheGeometry(flangePts, 32);
    grommetGeo.rotateX(Math.PI * 0.5);
    var grommetMesh = new THREE.Mesh(grommetGeo, MATERIAL_REGISTRY.mat_brushed_brass);
    grommetMesh.castShadow = true;
    grommetMesh.receiveShadow = true;
    grp.add(grommetMesh);

    var holeDisc = new THREE.Mesh(new THREE.CircleGeometry(0.0116 * s, 24), MATERIAL_REGISTRY.mat_grommet_hole);
    holeDisc.position.z = -0.0024 * s;
    grp.add(holeDisc);

    return grp;
  }

  /**
   * Reusable Deformable Round Cord / Seam Tube (zero per-frame heap allocations)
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
    for (var p = 0; p < 64; p++) this._poolPts.push(new THREE.Vector3());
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
   * Section 4.2.1: Flat Folded Fabric Casing Band (DeformableCasingBand, 48x14)
   * Replaces the round headphone-like rimChannelTube with an authentic flat folded fabric drawstring casing
   * aligned to the local hood cloth surface normal (rThick = 0.0078s normal x rWidth = 0.0215s tangent).
   */
  function DeformableCasingBand(lengthSegs, radialSegs, rThick, rWidth, material) {
    this.lengthSegs = lengthSegs || 48;
    this.radialSegs = radialSegs || 14;
    this.rThick = rThick;
    this.rWidth = rWidth;

    var vCount = (this.lengthSegs + 1) * (this.radialSegs + 1);
    var positions = new Float32Array(vCount * 3);
    var uvs = new Float32Array(vCount * 2);
    var colors = new Float32Array(vCount * 3);
    var indices = [];

    for (var i = 0; i <= this.lengthSegs; i++) {
      var uLen = (i / this.lengthSegs) * 2.4;
      for (var j = 0; j <= this.radialSegs; j++) {
        var vi = i * (this.radialSegs + 1) + j;
        var th = (j / this.radialSegs) * Math.PI * 2.0;
        uvs[vi * 2] = (j / this.radialSegs) * 0.45;
        uvs[vi * 2 + 1] = uLen;

        // Subtle tailoring seam shading on inner tucked edge & underside of folded casing
        var ao = clamp(0.84 + 0.16 * Math.cos(th) - 0.12 * Math.max(0.0, Math.sin(th)), 0.68, 1.0);
        colors[vi * 3] = ao;
        colors[vi * 3 + 1] = ao;
        colors[vi * 3 + 2] = ao;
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
    this.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.geometry.setIndex(indices);

    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;

    this._tan = new THREE.Vector3();
    this._nrm = new THREE.Vector3();
    this._bin = new THREE.Vector3();
  }

  DeformableCasingBand.prototype.updateFromHoodSurface = function (oArr, oNrm, subCols, scale, bunchLevel) {
    var posAttr = this.geometry.attributes.position;
    var arr = posAttr.array;
    var rT = this.rThick * (1.0 + bunchLevel * 0.18);
    var rW = this.rWidth;
    var maxCol = subCols - 1;

    for (var i = 0; i <= this.lengthSegs; i++) {
      var fCol = (i / this.lengthSegs) * maxCol;
      var c0 = Math.min(maxCol - 1, Math.floor(fCol));
      var c1 = c0 + 1;
      var frac = fCol - c0;

      // Blend slightly inward from sr=0 toward sr=1 (~0.008s offset) so flat casing wraps the front edge cleanly
      var i00 = c0 * 3, i01 = c1 * 3;
      var i10 = (subCols + c0) * 3, i11 = (subCols + c1) * 3;

      var e0x = lerp(oArr[i00], oArr[i10], 0.36);
      var e0y = lerp(oArr[i00 + 1], oArr[i10 + 1], 0.36);
      var e0z = lerp(oArr[i00 + 2], oArr[i10 + 2], 0.36);

      var e1x = lerp(oArr[i01], oArr[i11], 0.36);
      var e1y = lerp(oArr[i01 + 1], oArr[i11 + 1], 0.36);
      var e1z = lerp(oArr[i01 + 2], oArr[i11 + 2], 0.36);

      var px = lerp(e0x, e1x, frac);
      var py = lerp(e0y, e1y, frac);
      var pz = lerp(e0z, e1z, frac);

      // Tangent along front opening curve
      this._tan.set(e1x - e0x, e1y - e0y, e1z - e0z);
      if (this._tan.lengthSq() < 1e-10) this._tan.set(1, 0, 0);
      else this._tan.normalize();

      // Local cloth surface normal interpolated from hoodOuterGeo
      var nx = lerp(oNrm[i00], oNrm[i01], frac);
      var ny = lerp(oNrm[i00 + 1], oNrm[i01 + 1], frac);
      var nz = lerp(oNrm[i00 + 2], oNrm[i01 + 2], frac);
      this._nrm.set(nx, ny, nz);
      // Orthogonalize normal against curve tangent
      var dotTN = this._nrm.dot(this._tan);
      this._nrm.addScaledVector(this._tan, -dotTN);
      if (this._nrm.lengthSq() < 1e-8) this._nrm.set(0, 0, 1);
      else this._nrm.normalize();

      // Binormal lies flat in the hood cloth tangent plane
      this._bin.crossVectors(this._tan, this._nrm).normalize();

      // Taper casing thickness gently right at collar insertion ends
      var endTaper = 0.76 + 0.24 * smoothstep(0.0, 0.08, Math.min(i / this.lengthSegs, 1.0 - i / this.lengthSegs));
      var curRT = rT * endTaper;
      var curRW = rW * endTaper;

      for (var j = 0; j <= this.radialSegs; j++) {
        var theta = (j / this.radialSegs) * Math.PI * 2.0;
        var cT = Math.cos(theta) * curRT;
        var sT = Math.sin(theta) * curRW;
        var base = (i * (this.radialSegs + 1) + j) * 3;
        arr[base] = px + cT * this._nrm.x + sT * this._bin.x;
        arr[base + 1] = py + cT * this._nrm.y + sT * this._bin.y;
        arr[base + 2] = pz + cT * this._nrm.z + sT * this._bin.z;
      }
    }

    posAttr.needsUpdate = true;
    this.geometry.computeVertexNormals();
  };

  /**
   * 12-Point 3D Overhand Knot Tube + Dual-Crimped Turned Brass Aglet + Fringed Cotton Tuft
   */
  function createKnotAndAgletAssembly(scale, cordMat) {
    var grp = new THREE.Group();
    var s = scale;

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
    var knotGeo = new THREE.TubeGeometry(knotCurve, 44, 0.0100 * s, 14, false);
    var knotMesh = new THREE.Mesh(knotGeo, cordMat);
    knotMesh.castShadow = true;
    knotMesh.receiveShadow = true;
    grp.add(knotMesh);

    var agletPts = [
      new THREE.Vector2(0.0040 * s, -0.0620 * s),
      new THREE.Vector2(0.0070 * s, -0.0605 * s),
      new THREE.Vector2(0.0074 * s, -0.0480 * s),
      new THREE.Vector2(0.0081 * s, -0.0310 * s),
      new THREE.Vector2(0.0069 * s, -0.0292 * s),
      new THREE.Vector2(0.0082 * s, -0.0274 * s),
      new THREE.Vector2(0.0082 * s, -0.0252 * s),
      new THREE.Vector2(0.0069 * s, -0.0235 * s),
      new THREE.Vector2(0.0083 * s, -0.0216 * s),
      new THREE.Vector2(0.0081 * s, -0.0186 * s),
      new THREE.Vector2(0.0064 * s, -0.0178 * s),
      new THREE.Vector2(0.0020 * s, -0.0180 * s)
    ];
    var agletMesh = new THREE.Mesh(new THREE.LatheGeometry(agletPts, 28), MATERIAL_REGISTRY.mat_brushed_brass);
    agletMesh.castShadow = true;
    grp.add(agletMesh);

    var tuftPts = [
      new THREE.Vector2(0.0005 * s, -0.0672 * s),
      new THREE.Vector2(0.0054 * s, -0.0664 * s),
      new THREE.Vector2(0.0045 * s, -0.0638 * s),
      new THREE.Vector2(0.0036 * s, -0.0615 * s)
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

  // --- Precomputed Bicubic Catmull-Rom 3x Subdivision Table for 13x19 -> 37x55 Hood Cloth ---
  var HOOD_SUBDIV_CACHE = null;

  function getHoodSubdivisionTable(R, C) {
    if (HOOD_SUBDIV_CACHE && HOOD_SUBDIV_CACHE.R === R && HOOD_SUBDIV_CACHE.C === C) {
      return HOOD_SUBDIV_CACHE;
    }
    var subRows = (R - 1) * 3 + 1; // 37
    var subCols = (C - 1) * 3 + 1; // 55
    var vCount = subRows * subCols; // 2035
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

    var perimVerts = [];
    for (var c0 = 0; c0 < subCols; c0++) perimVerts.push(c0);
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

    // Pre-allocated scratch buffers (64 slots >= subCols=55, subRows=37) for zero-allocation per-frame syncMeshes
    this._leftChainBuf = [];
    this._rightChainBuf = [];
    this._seamChainBuf = [];
    this._stitchChainBuf = [];
    for (var b = 0; b < 64; b++) {
      this._leftChainBuf.push({ x: 0, y: 0, z: 0 });
      this._rightChainBuf.push({ x: 0, y: 0, z: 0 });
      this._seamChainBuf.push({ x: 0, y: 0, z: 0 });
      this._stitchChainBuf.push({ x: 0, y: 0, z: 0 });
    }
    this._tmpHandPos = new THREE.Vector3();
    this._zAxis = new THREE.Vector3(0, 0, 1);
    this._tmpGromNrm = new THREE.Vector3();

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

    // Subdivided 37x55 Verlet 3D Cowl Hood (Outer Fleece + Inner Waffle Lining + Perimeter Thickness Rim)
    this._buildVerletHoodMeshes();

    // Refined Small Turned Brass Grommets + Flush Contact AO Decals
    this.leftGrommet = createBrassGrommetAssembly(s);
    this.rightGrommet = createBrassGrommetAssembly(s);
    this.root.add(this.leftGrommet);
    this.root.add(this.rightGrommet);

    this.leftGrommetAO = new THREE.Mesh(new THREE.PlaneGeometry(0.056 * s, 0.056 * s), MATERIAL_REGISTRY.mat_contact_ao);
    this.rightGrommetAO = new THREE.Mesh(new THREE.PlaneGeometry(0.056 * s, 0.056 * s), MATERIAL_REGISTRY.mat_contact_ao);
    this.root.add(this.leftGrommetAO);
    this.root.add(this.rightGrommetAO);

    this.leftGrommetRing = new THREE.Mesh(new THREE.PlaneGeometry(0.13 * s, 0.13 * s), MATERIAL_REGISTRY.mat_feedback_glow_copper);
    this.rightGrommetRing = new THREE.Mesh(new THREE.PlaneGeometry(0.13 * s, 0.13 * s), MATERIAL_REGISTRY.mat_feedback_glow_copper);
    this.leftGrommetRing.visible = false;
    this.rightGrommetRing.visible = false;
    this.root.add(this.leftGrommetRing);
    this.root.add(this.rightGrommetRing);

    this.cordMat = MATERIAL_REGISTRY.mat_braided_cord.clone();
    this.cordMat.name = 'mat_braided_cord';
    applyClothSheenShader(this.cordMat, 0.16, 0.18);

    var cordRadius = (stageIndex === 1 ? 0.0118 : 0.0100) * s;
    this.leftCordTube = new DeformableCordTube(32, 16, cordRadius, this.cordMat);
    this.rightCordTube = new DeformableCordTube(32, 16, cordRadius, this.cordMat);
    // Flat folded fabric casing band (rThick = 0.0078s x rWidth = 0.0215s) + twin-needle coverstitch seam tube!
    this.hoodCasingBand = new DeformableCasingBand(48, 14, 0.0078 * s, 0.0215 * s, this.mats.fleece);
    this.hoodCasingStitchTube = new DeformableCordTube(40, 8, 0.0026 * s, this.mats.fleece, 0.74);
    this.hoodCrownSeamTube = new DeformableCordTube(32, 10, 0.0044 * s, this.mats.fleece, 0.80);

    this.root.add(this.leftCordTube.mesh);
    this.root.add(this.rightCordTube.mesh);
    this.root.add(this.hoodCasingBand.mesh);
    this.root.add(this.hoodCasingStitchTube.mesh);
    this.root.add(this.hoodCrownSeamTube.mesh);

    this.leftKnot = createKnotAndAgletAssembly(s, this.cordMat);
    this.rightKnot = createKnotAndAgletAssembly(s, this.cordMat);
    this.root.add(this.leftKnot.group);
    this.root.add(this.rightKnot.group);

    this.hoodGlowPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.72 * s, 0.72 * s), MATERIAL_REGISTRY.mat_feedback_glow_gold);
    this.hoodGlowPlane.position.set(0, 0.42 * s, -0.04 * s);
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

  /**
   * Section 5.2.1: Sculpted Parametric Knitted Mitten Helper Hand (Zero SphereGeometry!)
   * 28x20 mitten palm/4-finger tapered shell with palm concavity & side piping + 18x14 gusseted thumb + 32x10 24-wale ribbed cuff.
   */
  LiveHoodieRig.prototype._buildHelperHandMesh = function (s) {
    var grp = new THREE.Group();

    // 1. 28x20 Parametric Knitted Mitten Body (v=0 fingertip dome -> v=1 wrist cuff join)
    var mSegU = 28, mSegV = 20;
    var mPos = [], mUv = [], mCol = [], mIdx = [];
    for (var iv = 0; iv <= mSegV; iv++) {
      var v = iv / mSegV;
      // Tip at y = -0.058s, palm widest at v=0.52 (y = 0.0), wrist cinch at v=1.0 (y = +0.042s)
      var y = lerp(-0.058, 0.042, Math.pow(v, 0.86)) * s;
      var domeCap = v < 0.18 ? Math.sin((v / 0.18) * Math.PI * 0.5) : 1.0;
      // Squared-off 4-finger rounded taper + wrist narrowing
      var palmEnv = 1.0 + 0.14 * Math.sin(v * Math.PI * 0.92) - 0.24 * smoothstep(0.68, 1.0, v);
      var rx = 0.046 * domeCap * palmEnv * s;
      var rz = 0.027 * (0.78 + 0.22 * domeCap) * (1.0 - 0.10 * smoothstep(0.7, 1.0, v)) * s;

      for (var iu = 0; iu <= mSegU; iu++) {
        var u = iu / mSegU;
        var th = u * Math.PI * 2.0;
        var cosT = Math.cos(th);
        var sinT = Math.sin(th);

        // Boxy-rounded 4-finger mitten silhouette + palm concavity (-Z side) + subtle 3 inter-finger knuckle hints on dorsal (+Z)
        var fingerSquare = 1.0 + 0.08 * Math.cos(th * 2.0) * (1.0 - smoothstep(0.0, 0.55, v));
        var palmHollow = sinT < 0 ? (-0.0055 * Math.pow(-sinT, 1.6) * Math.sin(v * Math.PI) * s) : 0.0;
        var dorsalArch = sinT > 0 ? (0.0040 * Math.pow(sinT, 1.3) * Math.sin(v * Math.PI * 0.85) * s) : 0.0;
        var sidePiping = Math.pow(Math.abs(cosT), 10.0) * 0.0022 * s * domeCap;

        var px = cosT * rx * fingerSquare + (cosT >= 0 ? sidePiping : -sidePiping);
        var pz = sinT * rz + palmHollow + dorsalArch;

        mPos.push(px, y, pz);
        mUv.push(u * 1.4, v * 1.2);

        var seamAO = 1.0 - 0.14 * Math.pow(Math.abs(cosT), 8.0);
        var palmAO = sinT < 0 ? (1.0 - 0.22 * (-sinT) * Math.sin(v * Math.PI)) : 1.0;
        var wristAO = v > 0.85 ? lerp(1.0, 0.78, (v - 0.85) / 0.15) : 1.0;
        var ao = clamp(seamAO * palmAO * wristAO, 0.68, 1.0);
        mCol.push(ao, ao, ao);
      }
    }
    for (var mr = 0; mr < mSegV; mr++) {
      for (var mc = 0; mc < mSegU; mc++) {
        var ma = mr * (mSegU + 1) + mc;
        var mb = ma + 1;
        var md = (mr + 1) * (mSegU + 1) + mc;
        var me = md + 1;
        mIdx.push(ma, md, mb, mb, md, me);
      }
    }
    var mittenGeo = new THREE.BufferGeometry();
    mittenGeo.setAttribute('position', new THREE.Float32BufferAttribute(mPos, 3));
    mittenGeo.setAttribute('uv', new THREE.Float32BufferAttribute(mUv, 2));
    mittenGeo.setAttribute('color', new THREE.Float32BufferAttribute(mCol, 3));
    mittenGeo.setIndex(mIdx);
    mittenGeo.computeVertexNormals();
    var mittenMesh = new THREE.Mesh(mittenGeo, MATERIAL_REGISTRY.mat_helper_glove);
    mittenMesh.castShadow = true;
    mittenMesh.receiveShadow = true;
    grp.add(mittenMesh);

    // 2. 18x14 Parametric Gusseted Thumb branching naturally from side web crease
    var thumbCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.028 * s, 0.016 * s, 0.004 * s),
      new THREE.Vector3(0.048 * s, -0.002 * s, 0.014 * s),
      new THREE.Vector3(0.056 * s, -0.024 * s, 0.021 * s),
      new THREE.Vector3(0.050 * s, -0.040 * s, 0.024 * s)
    ]);
    var tSegL = 14, tSegR = 18;
    var tFrames = thumbCurve.computeFrenetFrames(tSegL, false);
    var tPos = [], tUv = [], tCol = [], tIdx = [];
    for (var ti = 0; ti <= tSegL; ti++) {
      var tv = ti / tSegL;
      var tPt = thumbCurve.getPointAt(tv);
      var tN = tFrames.normals[ti];
      var tB = tFrames.binormals[ti];
      var tipCap = tv > 0.80 ? Math.cos(((tv - 0.80) / 0.20) * Math.PI * 0.5) : 1.0;
      var gussetFlare = 1.0 + 0.28 * (1.0 - smoothstep(0.0, 0.35, tv));
      var rThumbA = 0.0175 * s * tipCap * gussetFlare;
      var rThumbB = 0.0155 * s * tipCap * gussetFlare;

      for (var tj = 0; tj <= tSegR; tj++) {
        var tu = tj / tSegR;
        var tTh = tu * Math.PI * 2.0;
        var cTh = Math.cos(tTh) * rThumbA;
        var sTh = Math.sin(tTh) * rThumbB;
        tPos.push(
          tPt.x + cTh * tN.x + sTh * tB.x,
          tPt.y + cTh * tN.y + sTh * tB.y,
          tPt.z + cTh * tN.z + sTh * tB.z
        );
        tUv.push(tu * 0.8, tv * 0.8);
        var aoT = tv < 0.22 ? lerp(0.72, 1.0, tv / 0.22) : 0.96;
        tCol.push(aoT, aoT, aoT);
      }
    }
    for (var tr = 0; tr < tSegL; tr++) {
      for (var tc = 0; tc < tSegR; tc++) {
        var ta = tr * (tSegR + 1) + tc;
        var tb2 = ta + 1;
        var td = (tr + 1) * (tSegR + 1) + tc;
        var te = td + 1;
        tIdx.push(ta, td, tb2, tb2, td, te);
      }
    }
    var thumbGeo = new THREE.BufferGeometry();
    thumbGeo.setAttribute('position', new THREE.Float32BufferAttribute(tPos, 3));
    thumbGeo.setAttribute('uv', new THREE.Float32BufferAttribute(tUv, 2));
    thumbGeo.setAttribute('color', new THREE.Float32BufferAttribute(tCol, 3));
    thumbGeo.setIndex(tIdx);
    thumbGeo.computeVertexNormals();
    var thumbMesh = new THREE.Mesh(thumbGeo, MATERIAL_REGISTRY.mat_helper_glove);
    thumbMesh.castShadow = true;
    grp.add(thumbMesh);

    // 3. 32x10 Sculpted 24-Wale Ribbed Wrist Cuff with folded top lip
    var cSegU = 32, cSegV = 10;
    var cPos = [], cUv = [], cCol = [], cIdx = [];
    for (var cv = 0; cv <= cSegV; cv++) {
      var cvf = cv / cSegV;
      var cy, crX, crZ, isInner = 0.0;
      if (cvf <= 0.78) {
        var cto = cvf / 0.78;
        cy = lerp(0.038, 0.094, cto) * s;
        crX = lerp(0.038, 0.043, Math.sin(cto * Math.PI * 0.7)) * s;
        crZ = crX * 0.74;
      } else {
        var cti = (cvf - 0.78) / 0.22;
        isInner = cti;
        cy = lerp(0.094, 0.076, cti) * s;
        crX = lerp(0.042, 0.030, cti) * s;
        crZ = crX * 0.74;
      }
      for (var cu = 0; cu <= cSegU; cu++) {
        var cuf = cu / cSegU;
        var angW = cuf * Math.PI * 2.0;
        var wale = smoothstep(-0.65, 0.65, Math.sin(angW * 24.0));
        var wAmp = (1.0 - isInner) * 0.0024 * (wale * 2.0 - 1.0) * s;
        cPos.push(Math.cos(angW) * (crX + wAmp), cy, Math.sin(angW) * (crZ + wAmp * 0.8));
        cUv.push(cuf * 1.6, cvf * 0.6);
        var cAo = isInner > 0 ? lerp(0.85, 0.24, isInner) : lerp(0.70, 1.0, wale);
        cCol.push(cAo, cAo, cAo);
      }
    }
    for (var wr = 0; wr < cSegV; wr++) {
      for (var wc = 0; wc < cSegU; wc++) {
        var wa = wr * (cSegU + 1) + wc;
        var wb = wa + 1;
        var wd = (wr + 1) * (cSegU + 1) + wc;
        var we = wd + 1;
        cIdx.push(wa, wd, wb, wb, wd, we);
      }
    }
    var cuffGeo = new THREE.BufferGeometry();
    cuffGeo.setAttribute('position', new THREE.Float32BufferAttribute(cPos, 3));
    cuffGeo.setAttribute('uv', new THREE.Float32BufferAttribute(cUv, 2));
    cuffGeo.setAttribute('color', new THREE.Float32BufferAttribute(cCol, 3));
    cuffGeo.setIndex(cIdx);
    cuffGeo.computeVertexNormals();
    var cuffMesh = new THREE.Mesh(cuffGeo, this.mats.rib);
    cuffMesh.castShadow = true;
    grp.add(cuffMesh);

    return grp;
  };

  LiveHoodieRig.prototype._buildVerletHoodMeshes = function () {
    var cloth = this.physics.hoodCloth;
    var subdiv = getHoodSubdivisionTable(cloth.rows, cloth.cols);
    this._hoodSubdiv = subdiv;

    var SR = subdiv.subRows; // 37
    var SC = subdiv.subCols; // 55
    var count = subdiv.vCount; // 2035

    var outerPos = new Float32Array(count * 3);
    var innerPos = new Float32Array(count * 3);
    var outerCol = new Float32Array(count * 3);
    var innerCol = new Float32Array(count * 3);
    var uvs = new Float32Array(count * 2);
    var outerIdx = [];
    var innerIdx = [];

    for (var r = 0; r < SR; r++) {
      var rNorm = r / (SR - 1);
      // Section 4.2.2: Twin-needle coverstitch groove along sr = 3 (AO = 0.66)
      var stitchGroove = r === 3 ? 0.66 : ((r === 2 || r === 4) ? 0.88 : 1.0);

      for (var c = 0; c < SC; c++) {
        var cNorm = c / (SC - 1);
        var vi = r * SC + c;
        var i2 = vi * 2;
        var i3 = vi * 3;
        uvs[i2] = cNorm * 1.15;
        uvs[i2 + 1] = rNorm * 1.15;

        var collarProx = smoothstep(0.72, 1.0, rNorm) * 0.28 + (1.0 - Math.sin(cNorm * Math.PI)) * (1.0 - rNorm) * 0.16;
        var oAo = clamp((1.0 - collarProx) * stitchGroove, 0.58, 1.0);
        outerCol[i3] = oAo;
        outerCol[i3 + 1] = oAo;
        outerCol[i3 + 2] = oAo;

        // Inner waffle lining AO: 1.0 at soft front cowl dropping to 0.24 deep inside hood sack (Section 6.3.3)
        var cavityDepth = clamp(rNorm * 0.84 + (1.0 - Math.abs(cNorm - 0.5) * 1.35) * rNorm * 0.30, 0.0, 1.0);
        var iAo = lerp(1.0, 0.24, smoothstep(0.04, 0.90, cavityDepth));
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
      rimCols[baseC] = rimCols[baseC + 1] = rimCols[baseC + 2] = 0.78;
      rimCols[baseC + 3] = rimCols[baseC + 4] = rimCols[baseC + 5] = 0.70;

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
    var SC = subdiv.subCols;
    var SR = subdiv.subRows;

    // 1. Zero-allocation Bicubic Catmull-Rom 37x55 Hood Interpolation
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

    // Offset Waffle Thermal Lining inward by 0.011 * s
    var oNrm = this.hoodOuterGeo.attributes.normal.array;
    var thick = 0.011 * s;
    for (var j = 0; j < vCount; j++) {
      var j3 = j * 3;
      iArr[j3] = oArr[j3] - oNrm[j3] * thick;
      iArr[j3 + 1] = oArr[j3 + 1] - oNrm[j3 + 1] * thick;
      iArr[j3 + 2] = oArr[j3 + 2] - oNrm[j3 + 2] * thick;
    }
    this.hoodInnerGeo.attributes.position.needsUpdate = true;
    this.hoodInnerGeo.computeVertexNormals();

    // Seal perimeter thickness rim strip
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

    // Update Hood Center Crown Vertical Seam (sc = 27 across sr = 1..36)
    var centerCol = (SC - 1) >> 1;
    var seamCount = 0;
    for (var sr = 1; sr < SR; sr++) {
      var cVi3 = (sr * SC + centerCol) * 3;
      var sp = this._seamChainBuf[seamCount];
      sp.x = oArr[cVi3] + oNrm[cVi3] * 0.0020 * s;
      sp.y = oArr[cVi3 + 1] + oNrm[cVi3 + 1] * 0.0020 * s;
      sp.z = oArr[cVi3 + 2] + oNrm[cVi3 + 2] * 0.0020 * s;
      seamCount++;
    }
    this.hoodCrownSeamTube.updateFromPoints(this._seamChainBuf, 1.0, seamCount);

    // Update Flat Folded Fabric Casing Band & Twin-Needle Coverstitch Seam along sr = 3
    this.hoodCasingBand.updateFromHoodSurface(oArr, oNrm, SC, s, cloth.bunchLevel);

    var stitchCount = 0;
    var stitchRowOff = 3 * SC;
    for (var sc = 0; sc < SC; sc++) {
      var sVi3 = (stitchRowOff + sc) * 3;
      var stp = this._stitchChainBuf[stitchCount];
      stp.x = oArr[sVi3] + oNrm[sVi3] * 0.0018 * s;
      stp.y = oArr[sVi3 + 1] + oNrm[sVi3 + 1] * 0.0018 * s;
      stp.z = oArr[sVi3 + 2] + oNrm[sVi3 + 2] * 0.0018 * s;
      stitchCount++;
    }
    this.hoodCasingStitchTube.updateFromPoints(this._stitchChainBuf, 1.0, stitchCount);

    // 2. Embed Refined Brass Grommets & Contact AO Flush onto Flat Casing Surface Normal (sr = 1, sc = 2 & 52)
    var gViL3 = (1 * SC + 2) * 3;
    var gViR3 = (1 * SC + (SC - 3)) * 3;

    this._tmpGromNrm.set(oNrm[gViL3], oNrm[gViL3 + 1], oNrm[gViL3 + 2]);
    if (this._tmpGromNrm.z < 0.0) this._tmpGromNrm.negate();
    this._tmpGromNrm.z += 0.25;
    this._tmpGromNrm.normalize();

    this.leftGrommet.position.set(
      oArr[gViL3] + this._tmpGromNrm.x * 0.0062 * s,
      oArr[gViL3 + 1] + this._tmpGromNrm.y * 0.0062 * s,
      oArr[gViL3 + 2] + this._tmpGromNrm.z * 0.0062 * s
    );
    this.leftGrommet.quaternion.setFromUnitVectors(this._zAxis, this._tmpGromNrm);
    this.leftGrommetAO.position.set(
      oArr[gViL3] + this._tmpGromNrm.x * 0.0046 * s,
      oArr[gViL3 + 1] + this._tmpGromNrm.y * 0.0046 * s,
      oArr[gViL3 + 2] + this._tmpGromNrm.z * 0.0046 * s
    );
    this.leftGrommetAO.quaternion.copy(this.leftGrommet.quaternion);

    this._tmpGromNrm.set(oNrm[gViR3], oNrm[gViR3 + 1], oNrm[gViR3 + 2]);
    if (this._tmpGromNrm.z < 0.0) this._tmpGromNrm.negate();
    this._tmpGromNrm.z += 0.25;
    this._tmpGromNrm.normalize();

    this.rightGrommet.position.set(
      oArr[gViR3] + this._tmpGromNrm.x * 0.0062 * s,
      oArr[gViR3 + 1] + this._tmpGromNrm.y * 0.0062 * s,
      oArr[gViR3 + 2] + this._tmpGromNrm.z * 0.0062 * s
    );
    this.rightGrommet.quaternion.setFromUnitVectors(this._zAxis, this._tmpGromNrm);
    this.rightGrommetAO.position.set(
      oArr[gViR3] + this._tmpGromNrm.x * 0.0046 * s,
      oArr[gViR3 + 1] + this._tmpGromNrm.y * 0.0046 * s,
      oArr[gViR3 + 2] + this._tmpGromNrm.z * 0.0046 * s
    );
    this.rightGrommetAO.quaternion.copy(this.rightGrommet.quaternion);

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
      this.leftGrommetRing.position.set(this.leftGrommet.position.x, this.leftGrommet.position.y, this.leftGrommet.position.z + 0.022);
      this.rightGrommetRing.position.set(this.rightGrommet.position.x, this.rightGrommet.position.y, this.rightGrommet.position.z + 0.022);
      this.leftGrommetRing.scale.set(jamPulse * 1.3, jamPulse * 1.3, 1);
      this.rightGrommetRing.scale.set(jamPulse * 1.3, jamPulse * 1.3, 1);
    } else if (this.stageIndex === 1 && !isAligned) {
      this.leftGrommetRing.visible = true;
      this.rightGrommetRing.visible = true;
      this.leftGrommetRing.position.set(this.leftGrommet.position.x, this.leftGrommet.position.y, this.leftGrommet.position.z + 0.018);
      this.rightGrommetRing.position.set(this.rightGrommet.position.x, this.rightGrommet.position.y, this.rightGrommet.position.z + 0.018);
      var gScale = this.physics.isPinchingGrommet ? 0.92 : (0.76 + 0.12 * Math.sin(elapsed * 4.2));
      this.leftGrommetRing.scale.set(gScale, gScale, 1);
      this.rightGrommetRing.scale.set(gScale, gScale, 1);
    } else {
      this.leftGrommetRing.visible = false;
      this.rightGrommetRing.visible = false;
    }

    if (this.stageIndex === 1 || this.physics.isPinchingGrommet) {
      this.helperHand.visible = !isAligned;
      this._tmpHandPos.set(-0.34 * s, 0.30 * s + Math.sin(elapsed * 2.6) * 0.020, 0.23 * s);
      var targetRotZ = 0.45;
      var targetScaleX = 1.0;
      if (this.physics.isPinchingGrommet) {
        var isRight = this.physics.pinchedSide === 'right';
        var gPinch = isRight ? this.rightGrommet.position : this.leftGrommet.position;
        var sgn = isRight ? 1 : -1;
        this._tmpHandPos.set(gPinch.x + sgn * 0.032 * s, gPinch.y + 0.016 * s, gPinch.z + 0.046 * s);
        targetRotZ = -sgn * 0.62;
        targetScaleX = isRight ? -1.0 : 1.0;
      }
      this.helperHand.scale.x = targetScaleX;
      this.helperHand.position.lerp(this._tmpHandPos, 0.22);
      this.helperHand.rotation.set(-0.35, 0, lerp(this.helperHand.rotation.z, targetRotZ, 0.22));
    } else {
      this.helperHand.visible = false;
    }
  };

  // --- Custom 3D Botanical, Masonry & Tailoring Prop Geometry Builders ---

  /**
   * Closed 3D Ficus Leaf Blade Geometry (18x12 x Top/Bottom + Perimeter Rim = Solid 3.5mm Blade)
   */
  function createFicusLeafBladeGeometry() {
    var segU = 12;
    var segV = 18;
    var cols = segU + 1;
    var rows = segV + 1;
    var surfCount = cols * rows;

    var length = 0.22;
    var maxHalfW = 0.0725;
    var thickness = 0.0035;
    var vFoldTan = Math.tan(14.0 * Math.PI / 180.0);

    var positions = [];
    var uvs = [];
    var indices = [];

    var evalBladeSurface = function (u, v, isBottom) {
      var sLat = (u - 0.5) * 2.0;
      var aLat = Math.abs(sLat);

      var bodyEnv = Math.sin(Math.pow(v, 0.68) * Math.PI);
      var dripPinch = v > 0.76 ? (1.0 - 0.34 * smoothstep(0.76, 0.98, v)) : 1.0;
      var baseRound = v < 0.12 ? (0.85 + 0.15 * smoothstep(0.0, 0.12, v)) : 1.0;
      var hw = maxHalfW * bodyEnv * dripPinch * baseRound;

      var x = sLat * hw;
      var z = v * length;

      var vTrough = aLat * hw * vFoldTan * (1.0 - 0.35 * v * v);
      var archY = 0.016 * Math.sin(v * Math.PI * 0.85) - 0.055 * Math.pow(v, 1.85);
      var edgeWave = Math.sin(v * Math.PI * 3.5 + (sLat >= 0 ? 0.3 : 1.1)) * 0.004 * smoothstep(0.35, 0.95, aLat) * Math.sin(v * Math.PI);

      var localThick = thickness * (0.45 + 0.55 * (1.0 - aLat * 0.65)) * Math.sin(clamp(v * 0.92 + 0.04, 0, 1) * Math.PI);
      var y = archY + vTrough + edgeWave + (isBottom ? -localThick * 0.5 : localThick * 0.5);
      return [x, y, z];
    };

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
        indices.push(a, d, b, b, d, e);
        var ao = surfCount + a, bo = surfCount + b, do2 = surfCount + d, eo = surfCount + e;
        indices.push(ao, bo, do2, bo, eo, do2);
      }
    }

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
   * Molded 4-Hole Shell/Horn Tailor Button Geometry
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

    for (var ir = 0; ir <= segR; ir++) {
      var rf = ir / segR;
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
              ao = Math.min(ao, lerp(0.92, 0.14, smoothstep(0.0, 0.75, dip)));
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
      bevelSegments: 2,
      curveSegments: 5,
      steps: 1,
      bevelSize: bev,
      bevelThickness: bev
    });
    geo.translate(0, 0, -d * 0.5);
    applyWorldMeterUVs(geo, tileU || w, tileV || h, 0.5, 0.5);
    return geo;
  }

  /**
   * Section 5.3.4: 5 Distinct Planar-Cleaved Natural Quarry Stone Geometries (replaces cloned Icosahedron)
   */
  function createCleavedNaturalStoneGeometry(seed) {
    var segU = 18, segV = 12;
    var planes = [];
    for (var p = 0; p < 7; p++) {
      var th = detRand(p, seed * 31 + 7) * Math.PI * 2.0;
      var ph = (detRand(p, seed * 47 + 13) - 0.5) * Math.PI * 0.88;
      var nx = Math.cos(ph) * Math.cos(th);
      var ny = Math.sin(ph) * 1.15;
      var nz = Math.cos(ph) * Math.sin(th);
      var len = Math.sqrt(nx * nx + ny * ny + nz * nz);
      planes.push({
        nx: nx / len,
        ny: ny / len,
        nz: nz / len,
        dist: 0.165 + detRand(p, seed * 59 + 19) * 0.055
      });
    }

    var pos = [], uvs = [], idx = [];
    for (var iv = 0; iv <= segV; iv++) {
      var v = iv / segV;
      var phi = v * Math.PI;
      var sinP = Math.sin(phi);
      var cosP = Math.cos(phi);
      for (var iu = 0; iu <= segU; iu++) {
        var u = iu / segU;
        var theta = u * Math.PI * 2.0;
        var dx = sinP * Math.cos(theta) * 1.22;
        var dy = cosP * 0.86;
        var dz = sinP * Math.sin(theta) * 0.94;
        var dLen = Math.max(1e-5, Math.sqrt(dx * dx + dy * dy + dz * dz));
        var ux = dx / dLen, uy = dy / dLen, uz = dz / dLen;

        var rMax = 0.235;
        for (var k = 0; k < planes.length; k++) {
          var pl = planes[k];
          var dot = ux * pl.nx + uy * pl.ny + uz * pl.nz;
          if (dot > 0.22) {
            var rClip = pl.dist / dot;
            // Smooth bevel blend across cleaved rock faces
            if (rClip < rMax) {
              rMax = lerp(rClip, rMax, 0.18);
            }
          }
        }
        var crag = 1.0 + 0.045 * Math.sin(ux * 11.0 + seed) * Math.cos(uy * 9.0 - uz * 8.0);
        var rad = rMax * crag;
        pos.push(ux * rad * 1.16, uy * rad * 0.86, uz * rad * 0.95);
        uvs.push(u * 1.4, v * 1.1);
      }
    }
    for (var r = 0; r < segV; r++) {
      for (var c = 0; c < segU; c++) {
        var a = r * (segU + 1) + c;
        var b = a + 1;
        var d = (r + 1) * (segU + 1) + c;
        var e = d + 1;
        idx.push(a, d, b, b, d, e);
      }
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * Section 5.3.3 & 7.1: Rolled Fabric Bolt Assembly (Turned Wooden Core + 32x14 Multi-Wrap Cloth Cylinder + Draped Selvedge Ear Flap)
   */
  function createFabricBoltRollGroup(length, outerRadius, clothMat) {
    var grp = new THREE.Group();
    var hLen = length * 0.5;
    var coreR = outerRadius * 0.36;

    // 1. Turned wooden core spindle peeking 2.2cm out both ends with recessed end bore
    var corePts = [
      new THREE.Vector2(0.001, -hLen - 0.006),
      new THREE.Vector2(coreR * 0.45, -hLen - 0.006),
      new THREE.Vector2(coreR * 0.52, -hLen - 0.018),
      new THREE.Vector2(coreR, -hLen - 0.018),
      new THREE.Vector2(coreR, hLen + 0.022),
      new THREE.Vector2(coreR * 0.52, hLen + 0.022),
      new THREE.Vector2(coreR * 0.42, hLen + 0.008),
      new THREE.Vector2(0.001, hLen + 0.008)
    ];
    var coreMesh = new THREE.Mesh(new THREE.LatheGeometry(corePts, 20), MATERIAL_REGISTRY.mat_wood_furniture);
    coreMesh.castShadow = true;
    grp.add(coreMesh);

    // 2. 32x14 Multi-Wrap Spiral Rolled Cloth Body + Top/Bottom Layered End Spirals
    var segU = 32, segV = 14;
    var pos = [], uvs = [], cols = [], idx = [];
    // Spiral wrap spans 2.15 turns so the layered cloth edge step & trailing selvedge flap read authentically
    var totalTurns = 2.14;

    for (var iv = 0; iv <= segV; iv++) {
      var v = iv / segV; // 0 = bottom end, 1 = top end
      var y = lerp(-hLen, hLen, v);
      var endPinch = 1.0 - 0.035 * Math.pow(Math.abs(v - 0.5) * 2.0, 4.0) + 0.015 * Math.sin(v * Math.PI * 3.0);

      for (var iu = 0; iu <= segU; iu++) {
        var u = iu / segU;
        var theta = u * Math.PI * 2.0 * totalTurns;
        var spiralR = lerp(coreR * 1.12, outerRadius, u) * endPinch;
        // Trailing loose cloth ear flap peeling softly away on the final 10% of the outer wrap
        var flapT = smoothstep(0.89, 1.0, u);
        var flapLift = flapT * outerRadius * 0.24 * (0.65 + 0.35 * Math.sin(v * Math.PI * 1.4));
        var rad = spiralR + flapLift;

        pos.push(Math.cos(theta) * rad, y, Math.sin(theta) * rad);
        uvs.push(u * 2.6, v * (length * 2.4));

        var wrapAO = u < 0.48 ? 0.52 : lerp(0.82, 1.0, (u - 0.48) / 0.52);
        var flapShadow = (u > 0.84 && u < 0.90) ? 0.72 : 1.0;
        var ao = clamp(wrapAO * flapShadow, 0.45, 1.0);
        cols.push(ao, ao, ao);
      }
    }
    for (var r = 0; r < segV; r++) {
      for (var c = 0; c < segU; c++) {
        var a = r * (segU + 1) + c;
        var b = a + 1;
        var d = (r + 1) * (segU + 1) + c;
        var e = d + 1;
        idx.push(a, d, b, b, d, e);
      }
    }

    // Layered concentric end-cap disc showing rolled cloth plies at top & bottom ends
    var capRings = 5, capSegs = 24;
    for (var side = -1; side <= 1; side += 2) {
      var baseIdx = pos.length / 3;
      var cy = side * hLen;
      for (var cr = 0; cr <= capRings; cr++) {
        var rf = cr / capRings;
        var rr = lerp(coreR * 1.02, outerRadius * 0.97, rf);
        var ringGroove = Math.sin(rf * Math.PI * 8.0) * 0.0018;
        var ringAO = clamp(0.68 + 0.24 * rf + 0.08 * Math.sin(rf * Math.PI * 8.0), 0.52, 0.96);
        for (var cs = 0; cs <= capSegs; cs++) {
          var ca = (cs / capSegs) * Math.PI * 2.0;
          pos.push(Math.cos(ca) * rr, cy + side * ringGroove, Math.sin(ca) * rr);
          uvs.push(Math.cos(ca) * rf * 0.5 + 0.5, Math.sin(ca) * rf * 0.5 + 0.5);
          cols.push(ringAO, ringAO, ringAO);
        }
      }
      for (var r2 = 0; r2 < capRings; r2++) {
        for (var c2 = 0; c2 < capSegs; c2++) {
          var p0 = baseIdx + r2 * (capSegs + 1) + c2;
          var p1 = p0 + 1;
          var p2 = baseIdx + (r2 + 1) * (capSegs + 1) + c2;
          var p3 = p2 + 1;
          if (side > 0) idx.push(p0, p1, p2, p1, p3, p2);
          else idx.push(p0, p2, p1, p1, p2, p3);
        }
      }
    }

    var clothGeo = new THREE.BufferGeometry();
    clothGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    clothGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    clothGeo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    clothGeo.setIndex(idx);
    clothGeo.computeVertexNormals();

    var clothMesh = new THREE.Mesh(clothGeo, clothMat);
    clothMesh.castShadow = true;
    clothMesh.receiveShadow = true;
    grp.add(clothMesh);

    return grp;
  }

  // --- Main Atelier 3D Application ---

  function AtelierGameApp(container) {
    this.container = container;
    this.audio = new AudioSynth();

    this.scene = new THREE.Scene();

    var w = container.clientWidth || window.innerWidth || 960;
    var h = container.clientHeight || window.innerHeight || 640;

    this.camera = new THREE.PerspectiveCamera(43, w / h, 0.08, 52);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x161C22, 1);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if (THREE.sRGBEncoding) {
      this.renderer.outputEncoding = THREE.sRGBEncoding;
    }
    if (THREE.ACESFilmicToneMapping) {
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.03;
    }
    container.appendChild(this.renderer.domElement);

    // Studio Atelier PMREM IBL Environment Map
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
      userYaw: 0.055,
      userPitch: 0.00,
      pullOffsetX: 0,
      pullOffsetY: 0,
      pullZoom: 0,
      inspectRackWeight: 0,
      transitionRackPan: 0,
      currentPos: new THREE.Vector3(-0.004, 1.40, 2.88),
      currentLook: new THREE.Vector3(-0.15, 1.29, 0.22)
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

    // Section 6.1.2: Work Stand Gooseneck Eyelet at (-0.34, 1.785, 0.42), inner lower bearing Y = 1.782m
    this.workStandEyeletPos = new THREE.Vector3(-0.34, 1.785, 0.42);
    this.workStandBearingY = 1.782;
    this.workStandAnchor = new THREE.Vector3(-0.34, 1.782 - HOOK_SADDLE_LOCAL_Y * 1.0, 0.42);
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
   * Section 6.2.2: High-Contrast 3/4 Atelier Modeling & Window Daylight Lighting (Dual 2048x2048 Shadow Maps)
   */
  AtelierGameApp.prototype._buildLighting = function () {
    // Low-intensity sky/dark-earth hemisphere preserving deep 8-15% shadow crevices
    var hemi = new THREE.HemisphereLight(0xD6E4F2, 0x120C08, 0.18);
    this.scene.add(hemi);

    // 1. Primary Sun Streaming Through Back Arched Casement Window (2048x2048 crisp muntin & foliage shadows)
    var windowSunLight = new THREE.DirectionalLight(0xFFF2DA, 1.45);
    windowSunLight.position.set(-1.45, 3.35, -4.50);
    windowSunLight.target.position.set(0.25, 0.55, 0.55);
    windowSunLight.castShadow = true;
    windowSunLight.shadow.mapSize.width = 2048;
    windowSunLight.shadow.mapSize.height = 2048;
    windowSunLight.shadow.camera.near = 0.5;
    windowSunLight.shadow.camera.far = 11.8;
    windowSunLight.shadow.camera.left = -3.4;
    windowSunLight.shadow.camera.right = 3.4;
    windowSunLight.shadow.camera.top = 3.4;
    windowSunLight.shadow.camera.bottom = -3.2;
    windowSunLight.shadow.bias = -0.00035;
    windowSunLight.shadow.normalBias = 0.008;
    this.scene.add(windowSunLight);
    this.scene.add(windowSunLight.target);

    // 2. 3/4 Side-Top Atelier Modeling Key Light (2048x2048 tight hero hoodie & worktable shadow frustum)
    var atelierKeyLight = new THREE.DirectionalLight(0xFFEAD0, 1.28);
    atelierKeyLight.position.set(-2.35, 2.95, 1.12);
    atelierKeyLight.target.position.set(-0.20, 1.18, 0.32);
    atelierKeyLight.castShadow = true;
    atelierKeyLight.shadow.mapSize.width = 2048;
    atelierKeyLight.shadow.mapSize.height = 2048;
    atelierKeyLight.shadow.camera.near = 0.5;
    atelierKeyLight.shadow.camera.far = 6.8;
    atelierKeyLight.shadow.camera.left = -1.55;
    atelierKeyLight.shadow.camera.right = 1.85;
    atelierKeyLight.shadow.camera.top = 1.95;
    atelierKeyLight.shadow.camera.bottom = -1.35;
    atelierKeyLight.shadow.bias = -0.00022;
    atelierKeyLight.shadow.normalBias = 0.005;
    this.scene.add(atelierKeyLight);
    this.scene.add(atelierKeyLight.target);

    // 3. Restrained Cool Skylight Fill (0.11 intensity so right-side garment shading retains rich tonal falloff)
    var coolFillLight = new THREE.DirectionalLight(0x8EB4DC, 0.11);
    coolFillLight.position.set(2.4, 1.9, 1.8);
    this.scene.add(coolFillLight);

    // 4. Subtle Warm Rack Rim Separation Light (kept gentle so back-right corner stays richly shaded)
    var backSepLight = new THREE.PointLight(0xFFB46E, 0.22, 5.2);
    backSepLight.position.set(0.72, 2.22, -1.32);
    this.scene.add(backSepLight);
  };

  AtelierGameApp.prototype._addContactAO = function (parent, x, y, z, sx, sz, rotY, matOverride) {
    var ao = new THREE.Mesh(
      new THREE.PlaneGeometry(sx, sz),
      matOverride || MATERIAL_REGISTRY.mat_contact_ao
    );
    ao.rotation.x = -Math.PI * 0.5;
    if (rotY) ao.rotation.z = rotY;
    ao.position.set(x, y, z);
    (parent || this.scene).add(ao);
    return ao;
  };

  /**
   * Atelier Room Architecture + Solid Ceiling Slab + Left Foreground Wicker Basket + Left Back-Wall Tailor Props
   */
  AtelierGameApp.prototype._buildAtelierArchitecture = function () {
    var self = this;

    // 1. Smoked Oak Plank Floor (52x38 subdivided for smooth spatial under-table & corner vertex dimming)
    var floorGeo = new THREE.PlaneGeometry(9.2, 6.8, 52, 38);
    floorGeo.rotateX(-Math.PI * 0.5);
    applyFloorAndWainscotSpatialShading(floorGeo, 0.0, 0.0, -0.35, 0.0);
    var floor = new THREE.Mesh(floorGeo, MATERIAL_REGISTRY.mat_wood_floor);
    floor.position.set(0.0, 0.0, -0.35);
    floor.receiveShadow = true;
    this.scene.add(floor);

    // 2. Sculpted Oval Herringbone Flat-Weave Rug + Hero Hoodie Floor Ambient Drop Shadow Decal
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

    // Section 6.3.2: Soft ambient drop-shadow decal directly beneath the suspended hero hoodie (-0.34, 0.0155, 0.42)
    this._addContactAO(this.scene, -0.34, 0.0155, 0.42, 0.82, 0.56, 0.14, MATERIAL_REGISTRY.mat_soft_drop_ao);

    // 3. Unified Venetian Lime-Plaster Back Wall with Re-Proportioned Arched Window Cutout (Section 7.2.1)
    // Sill y = 1.02m, Springline y = 2.22m, Semicircular Arch Radius = 0.90m (Apex y = 3.12m, x = -1.42 .. +0.38)
    var wallShape = new THREE.Shape();
    wallShape.moveTo(-4.3, 0.0);
    wallShape.lineTo(4.3, 0.0);
    wallShape.lineTo(4.3, 4.1);
    wallShape.lineTo(-4.3, 4.1);
    wallShape.closePath();

    var winHole = new THREE.Path();
    winHole.moveTo(-1.42, 1.02);
    winHole.lineTo(0.38, 1.02);
    winHole.lineTo(0.38, 2.22);
    winHole.absarc(-0.52, 2.22, 0.90, 0, Math.PI, false);
    winHole.lineTo(-1.42, 1.02);
    wallShape.holes.push(winHole);

    var backWallGeo = new THREE.ExtrudeGeometry(wallShape, {
      depth: 0.32,
      bevelEnabled: false,
      curveSegments: 36,
      steps: 2
    });
    backWallGeo.translate(0, 0, -0.16); // world spans z = -2.66 .. -2.34
    applyWorldMeterUVs(backWallGeo, 2.2, 2.2, 0.5, 0.0);
    applyAtelierWallVertexShading(backWallGeo, 0.0, 0.0, -2.50, false);

    var backWall = new THREE.Mesh(backWallGeo, MATERIAL_REGISTRY.mat_brick_wall);
    backWall.position.set(0.0, 0.0, -2.50);
    backWall.castShadow = true;
    backWall.receiveShadow = true;
    this.scene.add(backWall);

    // 4. Left & Right Side Return Walls
    var buildSideWall = function (wx, zMin, zMax) {
      var depthLen = zMax - zMin;
      var sGeo = new THREE.BoxGeometry(0.24, 4.1, depthLen, 1, 16, 18);
      sGeo.translate(0, 2.05, 0);
      applyWorldMeterUVs(sGeo, 2.2, 2.2, 0.25, 0.0);
      applyAtelierWallVertexShading(sGeo, wx, 0.0, (zMin + zMax) * 0.5, false);
      var mesh = new THREE.Mesh(sGeo, MATERIAL_REGISTRY.mat_brick_wall);
      mesh.position.set(wx, 0.0, (zMin + zMax) * 0.5);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      return mesh;
    };
    this.scene.add(buildSideWall(-3.77, -2.55, 2.05));
    this.scene.add(buildSideWall(3.67, -2.55, 2.05));

    // 5. Semi-Gloss Oil-Painted Wooden Wainscoting with Spatial Vertex Shading (Section 3.2 & 6.3.1)
    var buildWainscotRun = function (len, numPanels, worldX, worldZ, rotY) {
      var wGrp = new THREE.Group();
      var addWainPart = function (geo, lx, ly, lz, castS) {
        geo.translate(lx, ly, lz);
        applyFloorAndWainscotSpatialShading(geo, worldX, 0.0, worldZ, rotY);
        var m = new THREE.Mesh(geo, MATERIAL_REGISTRY.mat_wainscot_wood);
        if (castS) m.castShadow = true;
        m.receiveShadow = true;
        wGrp.add(m);
      };

      addWainPart(makeRoundedSlabGeometry(len, 0.92, 0.018, 0.004, 0.002, 1.2, 0.92), 0, 0.46, 0.009, false);
      addWainPart(makeRoundedSlabGeometry(len, 0.13, 0.026, 0.005, 0.004, 1.2, 0.5), 0, 0.065, 0.020, true);
      addWainPart(makeRoundedSlabGeometry(len, 0.052, 0.040, 0.008, 0.006, 1.2, 0.5), 0, 0.925, 0.026, true);

      var pitch = len / numPanels;
      for (var p = 0; p < numPanels; p++) {
        var px = -len * 0.5 + (p + 0.5) * pitch;
        addWainPart(makeRoundedSlabGeometry(0.058, 0.77, 0.018, 0.003, 0.002, 0.5, 0.9), px - pitch * 0.5 + 0.029, 0.515, 0.021, false);
        addWainPart(makeRoundedSlabGeometry(pitch - 0.125, 0.61, 0.015, 0.008, 0.007, 0.8, 0.8), px, 0.515, 0.023, true);
      }
      wGrp.position.set(worldX, 0.0, worldZ);
      wGrp.rotation.y = rotY;
      return wGrp;
    };

    this.scene.add(buildWainscotRun(7.35, 15, -0.05, -2.34, 0.0));
    this.scene.add(buildWainscotRun(4.50, 9, -3.65, -0.25, Math.PI * 0.5));
    this.scene.add(buildWainscotRun(4.50, 9, 3.55, -0.25, -Math.PI * 0.5));

    // 6. Solid Ceiling Slab (y = 3.66m, 8.6m x 4.6m x 0.16m) + Perimeter Cornice Moldings + Wooden Beams (Section 6.2.1)
    var ceilGeo = new THREE.BoxGeometry(8.6, 0.16, 4.65, 24, 1, 14);
    applyWorldMeterUVs(ceilGeo, 2.2, 2.2, 0.0, 0.0);
    applyAtelierWallVertexShading(ceilGeo, 0.0, 3.74, -0.30, true);
    var ceilingSlab = new THREE.Mesh(ceilGeo, MATERIAL_REGISTRY.mat_brick_wall);
    ceilingSlab.position.set(0.0, 3.74, -0.30); // bottom face sits flush at y = 3.66m right atop the y=3.55m beams!
    ceilingSlab.castShadow = true;
    ceilingSlab.receiveShadow = true;
    this.scene.add(ceilingSlab);

    // Perimeter wooden cornice moldings along ceiling-wall junction
    var backCornice = new THREE.Mesh(makeRoundedSlabGeometry(7.40, 0.08, 0.10, 0.008, 0.004, 2.2, 0.3), MATERIAL_REGISTRY.mat_wood_furniture);
    backCornice.position.set(-0.05, 3.62, -2.30);
    backCornice.castShadow = true;
    this.scene.add(backCornice);

    var sideCorniceGeo = makeRoundedSlabGeometry(0.10, 0.08, 4.50, 0.008, 0.004, 0.3, 2.2);
    var leftCornice = new THREE.Mesh(sideCorniceGeo, MATERIAL_REGISTRY.mat_wood_furniture);
    leftCornice.position.set(-3.61, 3.62, -0.25);
    leftCornice.castShadow = true;
    this.scene.add(leftCornice);

    var rightCornice = new THREE.Mesh(sideCorniceGeo, MATERIAL_REGISTRY.mat_wood_furniture);
    rightCornice.position.set(3.51, 3.62, -0.25);
    rightCornice.castShadow = true;
    this.scene.add(rightCornice);

    // 3 Solid Wooden Ceiling Beams at y = 3.55m (0.16m x 0.22m -> spans y = 3.44..3.66m, flush under ceiling slab!)
    var beamXs = [-2.15, 0.05, 2.25];
    for (var bi = 0; bi < beamXs.length; bi++) {
      var beamGeo = makeRoundedSlabGeometry(0.16, 0.22, 4.55, 0.012, 0.006, 0.6, 1.8);
      var beam = new THREE.Mesh(beamGeo, MATERIAL_REGISTRY.mat_wood_furniture);
      beam.position.set(beamXs[bi], 3.55, -0.25);
      beam.castShadow = true;
      beam.receiveShadow = true;
      this.scene.add(beam);
    }

    // 7. Architectural Crevice AO Strips (Floor, Chair-Rail, Ceiling & Shelf Junctions)
    var addCreviceStrip = function (w, h, x, y, z, rx, ry, rz) {
      var st = new THREE.Mesh(new THREE.PlaneGeometry(w, h), MATERIAL_REGISTRY.mat_corner_ao);
      st.position.set(x, y, z);
      if (rx) st.rotation.x = rx;
      if (ry) st.rotation.y = ry;
      if (rz) st.rotation.z = rz;
      return st;
    };
    this.scene.add(addCreviceStrip(7.4, 0.26, -0.05, 0.003, -2.20, -Math.PI * 0.5, 0, 0));
    this.scene.add(addCreviceStrip(7.4, 0.16, -0.05, 1.03, -2.335, 0, 0, 0));
    this.scene.add(addCreviceStrip(7.4, 0.28, -0.05, 3.48, -2.335, 0, 0, Math.PI));
    this.scene.add(addCreviceStrip(4.5, 0.26, -3.51, 0.003, -0.25, -Math.PI * 0.5, Math.PI * 0.5, 0));
    this.scene.add(addCreviceStrip(4.5, 0.26, 3.41, 0.003, -0.25, -Math.PI * 0.5, -Math.PI * 0.5, 0));

    // 8. Right-Wall Wooden Spool Shelf + 2 Cast-Iron L-Brackets + Wall/Bracket Contact AO
    var shelf = new THREE.Mesh(makeRoundedSlabGeometry(1.55, 0.044, 0.26, 0.012, 0.005, 1.55, 0.26), MATERIAL_REGISTRY.mat_wood_furniture);
    shelf.position.set(1.95, 2.08, -2.21);
    shelf.castShadow = true;
    shelf.receiveShadow = true;
    this.scene.add(shelf);
    // Shelf-to-wall contact AO strip
    this.scene.add(addCreviceStrip(1.58, 0.10, 1.95, 2.13, -2.336, 0, 0, 0));
    this.scene.add(addCreviceStrip(1.58, 0.12, 1.95, 2.02, -2.336, 0, 0, Math.PI));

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

      // Wall contact AO behind cast-iron bracket
      var brkAO = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.28), MATERIAL_REGISTRY.mat_contact_ao);
      brkAO.position.set(0, -0.11, 0.001);
      bGrp.add(brkAO);

      this.scene.add(bGrp);
    }

    // 9. Foreground Active Work Hanger Stand + Turned Brass Hook-Receiving Eyelet Ring (Section 6.1.2)
    var standX = this.workStandEyeletPos.x; // -0.34
    var standZ = this.workStandEyeletPos.z; // 0.42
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
    standBase.position.set(standX, 0.014, standZ - 0.20);
    standBase.castShadow = true;
    standBase.receiveShadow = true;
    this.scene.add(standBase);
    this._addContactAO(this.scene, standX, 0.016, standZ - 0.20, 0.84, 0.84);

    // Gooseneck pole arching up behind the hood and curving down to tip collar at (standX, 1.805, standZ)
    var neckCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(standX, 0.14, standZ - 0.20),
      new THREE.Vector3(standX, 1.16, standZ - 0.24),
      new THREE.Vector3(standX, 1.83, standZ - 0.20),
      new THREE.Vector3(standX, 1.95, standZ - 0.05),
      new THREE.Vector3(standX, 1.806, standZ)
    ]);
    var standPole = new THREE.Mesh(new THREE.TubeGeometry(neckCurve, 42, 0.022, 16, false), MATERIAL_REGISTRY.mat_brushed_brass);
    standPole.castShadow = true;
    this.scene.add(standPole);

    // Turned brass finial collar + hook-receiving eyelet ring at exact (standX, 1.785, standZ) (outerD 0.022m, holeD 0.011m)
    var collarPts = [
      new THREE.Vector2(0.001, 1.795),
      new THREE.Vector2(0.016, 1.796),
      new THREE.Vector2(0.026, 1.804),
      new THREE.Vector2(0.023, 1.814),
      new THREE.Vector2(0.001, 1.815)
    ];
    var standTipCollar = new THREE.Mesh(new THREE.LatheGeometry(collarPts, 24), MATERIAL_REGISTRY.mat_brushed_brass);
    standTipCollar.position.set(standX, 0.0, standZ);
    standTipCollar.castShadow = true;
    this.scene.add(standTipCollar);

    // Sculpted closed brass eyelet ring (outerR = 0.011m -> outerD 0.022m, wireR = 0.0028m -> holeD ~0.011m)
    // Oriented perpendicular to the hanger hook plane so the hook physically threads through the eyelet hole!
    var eyeletPts = [];
    for (var ei = 0; ei < 20; ei++) {
      var ea = (ei / 20) * Math.PI * 2.0;
      eyeletPts.push(new THREE.Vector3(
        0.0,
        Math.sin(ea) * 0.0084,
        Math.cos(ea) * 0.0084
      ));
    }
    var eyeletRing = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(eyeletPts, true), 28, 0.0028, 10, true),
      MATERIAL_REGISTRY.mat_brushed_brass
    );
    eyeletRing.position.set(standX, 1.785, standZ);
    eyeletRing.rotation.y = 0.14; // aligned with hero hoodie hanger hook plane!
    eyeletRing.castShadow = true;
    this.scene.add(eyeletRing);

    // 10. Section 7.1: Left-Foreground Tailor's Wicker Fabric-Bolt Basket (x = -1.24, y = 0.0, z = 1.02)
    this._buildLeftForegroundFabricBasket();

    // 11. Section 7.2.2: Left-Back-Wall Tailor's Atelier Details (Patterns Rail, L-Square & Ribbon, Enamel Sconce)
    this._buildLeftWallTailorDetails();
  };

  /**
   * Section 7.1: Left Foreground Framing Prop — Wicker Willow Basket + 3 Slanted Fabric Bolt Rolls
   */
  AtelierGameApp.prototype._buildLeftForegroundFabricBasket = function () {
    var bx = -1.24, bz = 1.02;
    var basketGrp = new THREE.Group();
    basketGrp.position.set(bx, 0.0, bz);
    basketGrp.rotation.y = 0.28;
    this.scene.add(basketGrp);

    this._addContactAO(this.scene, bx, 0.003, bz, 0.52, 0.52);

    // Double-walled Lathe wicker basket (height 0.42m, base diameter 0.30m -> r=0.15m, top rim diameter 0.38m -> r=0.19m)
    var bPts = [
      new THREE.Vector2(0.001, 0.004),
      new THREE.Vector2(0.146, 0.004),
      new THREE.Vector2(0.154, 0.032),
      new THREE.Vector2(0.172, 0.165),
      new THREE.Vector2(0.186, 0.320),
      new THREE.Vector2(0.194, 0.398),
      new THREE.Vector2(0.200, 0.415),
      new THREE.Vector2(0.190, 0.424),
      new THREE.Vector2(0.174, 0.412),
      new THREE.Vector2(0.168, 0.330),
      new THREE.Vector2(0.154, 0.170),
      new THREE.Vector2(0.136, 0.034),
      new THREE.Vector2(0.001, 0.030)
    ];
    var basketGeo = new THREE.LatheGeometry(bPts, 36);
    // Bake dark interior bottom AO = 0.18 and rich exterior rim shading into vertex colors
    var bPos = basketGeo.attributes.position;
    var bCol = new Float32Array(bPos.count * 3);
    for (var i = 0; i < bPos.count; i++) {
      var px = bPos.getX(i), py = bPos.getY(i), pz = bPos.getZ(i);
      var rad = Math.sqrt(px * px + pz * pz);
      var outerRAtY = lerp(0.150, 0.194, clamp(py / 0.42, 0, 1));
      var isInterior = (py < 0.405 && rad < outerRAtY - 0.008);
      var ao;
      if (isInterior) {
        ao = lerp(0.18, 0.68, smoothstep(0.04, 0.39, py));
      } else {
        ao = lerp(0.72, 1.0, smoothstep(0.0, 0.16, py));
      }
      bCol[i * 3] = ao;
      bCol[i * 3 + 1] = ao;
      bCol[i * 3 + 2] = ao;
    }
    basketGeo.setAttribute('color', new THREE.BufferAttribute(bCol, 3));

    var basketMesh = new THREE.Mesh(basketGeo, MATERIAL_REGISTRY.mat_rattan_basket);
    basketMesh.castShadow = true;
    basketMesh.receiveShadow = true;
    basketGrp.add(basketMesh);

    // Braided thick willow top rim hoop + 2 woven ear carry handles (custom closed/arched TubeGeometry, zero raw Torus!)
    var rimLoopPts = [];
    for (var ri = 0; ri < 32; ri++) {
      var ra = (ri / 32) * Math.PI * 2.0;
      var braidWave = 0.0022 * Math.sin(ra * 16.0);
      rimLoopPts.push(new THREE.Vector3(
        Math.cos(ra) * (0.192 + braidWave),
        0.418 + 0.0020 * Math.cos(ra * 16.0),
        Math.sin(ra) * (0.192 + braidWave)
      ));
    }
    var rimHoopGeo = fillUniformVertexColor(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rimLoopPts, true), 48, 0.0125, 10, true),
      0.96
    );
    var rimHoop = new THREE.Mesh(rimHoopGeo, MATERIAL_REGISTRY.mat_rattan_basket);
    rimHoop.castShadow = true;
    basketGrp.add(rimHoop);

    [-1, 1].forEach(function (sgn) {
      var earCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sgn * 0.188, 0.398, -0.048),
        new THREE.Vector3(sgn * 0.212, 0.442, -0.026),
        new THREE.Vector3(sgn * 0.216, 0.452, 0.0),
        new THREE.Vector3(sgn * 0.212, 0.442, 0.026),
        new THREE.Vector3(sgn * 0.188, 0.398, 0.048)
      ]);
      var earGeo = fillUniformVertexColor(new THREE.TubeGeometry(earCurve, 18, 0.0085, 8, false), 0.94);
      var earMesh = new THREE.Mesh(earGeo, MATERIAL_REGISTRY.mat_rattan_basket);
      earMesh.castShadow = true;
      basketGrp.add(earMesh);
    });

    // Wooden base reinforcing hoop band at y = 0.016m
    var baseBandPts = [
      new THREE.Vector2(0.146, 0.002),
      new THREE.Vector2(0.157, 0.004),
      new THREE.Vector2(0.159, 0.026),
      new THREE.Vector2(0.149, 0.028)
    ];
    var baseBand = new THREE.Mesh(new THREE.LatheGeometry(baseBandPts, 32), MATERIAL_REGISTRY.mat_wood_furniture);
    baseBand.castShadow = true;
    basketGrp.add(baseBand);

    // 4 Solid-Wood Exterior Cradle Staves & Turned Bun Feet around the Wicker Basket ("木枠・編み柳の丸籠")
    var bunPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.022, 0.0),
      new THREE.Vector2(0.026, 0.016),
      new THREE.Vector2(0.018, 0.032),
      new THREE.Vector2(0.001, 0.034)
    ];
    var bunFootGeo = new THREE.LatheGeometry(bunPts, 16);
    for (var stv = 0; stv < 4; stv++) {
      var stAng = stv * Math.PI * 0.5 + Math.PI * 0.25;
      var cSt = Math.cos(stAng), sSt = Math.sin(stAng);
      var foot = new THREE.Mesh(bunFootGeo, MATERIAL_REGISTRY.mat_wood_furniture);
      foot.position.set(cSt * 0.132, 0.0, sSt * 0.132);
      foot.castShadow = true;
      basketGrp.add(foot);

      var staveCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(cSt * 0.148, 0.022, sSt * 0.148),
        new THREE.Vector3(cSt * 0.174, 0.170, sSt * 0.174),
        new THREE.Vector3(cSt * 0.197, 0.405, sSt * 0.197)
      ]);
      var stave = new THREE.Mesh(new THREE.TubeGeometry(staveCurve, 14, 0.0075, 8, false), MATERIAL_REGISTRY.mat_wood_furniture);
      stave.castShadow = true;
      basketGrp.add(stave);
    }

    // 3 Dedicated Fabric Bolt Materials & Slanted Bolts leaning prominently out of the wicker basket (tops reach y=0.80..0.88m!)
    var boltConfigs = [
      { name: 'mat_bolt_ecru', hex: 0xEAE0CE, len: 0.68, rad: 0.062, x: -0.032, y: 0.515, z: -0.036, rx: 0.22, rz: -0.20, ry: 0.4 },
      { name: 'mat_bolt_charcoal', hex: 0x3D434C, len: 0.63, rad: 0.057, x: 0.058, y: 0.485, z: -0.020, rx: -0.20, rz: -0.32, ry: 1.9 },
      { name: 'mat_bolt_mustard', hex: 0xC98D2B, len: 0.58, rad: 0.053, x: 0.018, y: 0.455, z: 0.044, rx: -0.28, rz: -0.14, ry: 3.5 }
    ];

    for (var bi = 0; bi < boltConfigs.length; bi++) {
      var cfg = boltConfigs[bi];
      var bMat = new THREE.MeshStandardMaterial({
        name: cfg.name,
        map: MATERIAL_REGISTRY.mat_helper_glove.map,
        normalMap: MATERIAL_REGISTRY.mat_helper_glove.normalMap,
        normalScale: new THREE.Vector2(1.15, 1.15),
        roughnessMap: MATERIAL_REGISTRY.mat_helper_glove.roughnessMap,
        color: cfg.hex,
        roughness: 0.92,
        metalness: 0.00,
        envMapIntensity: 0.14,
        vertexColors: true,
        side: THREE.DoubleSide
      });
      applyClothSheenShader(bMat, 0.18, 0.08);
      MATERIAL_REGISTRY[cfg.name] = bMat;

      var bolt = createFabricBoltRollGroup(cfg.len, cfg.rad, bMat);
      bolt.position.set(cfg.x, cfg.y, cfg.z);
      bolt.rotation.set(cfg.rx, cfg.ry, cfg.rz);
      basketGrp.add(bolt);
    }
  };

  /**
   * Section 7.2.2: Left Back-Wall Tailor's Atelier Details (100% Wordless)
   * 1. Brass Hanger Rail + 3 Curved Kraft Garment Patterns with V-Notches & Stitch Lines
   * 2. Solid-Wood Tailor's L-Square + U-Draped Measuring Ribbon
   * 3. Brass Gooseneck Wall Sconce Lamp with Deep-Green Enamel Shade & Subtle Warm PointLight
   */
  AtelierGameApp.prototype._buildLeftWallTailorDetails = function () {
    var wallZ = -2.338;

    // --- 1. Brass Hanger Rail & 3 Hanging Curved Kraft Paper Patterns (x = -2.20, y = 2.28, z = -2.31) ---
    var railGrp = new THREE.Group();
    railGrp.position.set(-2.20, 2.28, wallZ);
    this.scene.add(railGrp);

    // Wall contact AO behind pattern rail
    var railAO = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.09), MATERIAL_REGISTRY.mat_contact_ao);
    railAO.position.set(0, 0, 0.002);
    railGrp.add(railAO);

    // Brass rod (length 0.78m) via LatheGeometry with turned finial end-knobs + 2 wall mounting rosettes
    var rodHalf = 0.39;
    var rodLathePts = [
      new THREE.Vector2(0.001, -rodHalf - 0.024),
      new THREE.Vector2(0.015, -rodHalf - 0.016),
      new THREE.Vector2(0.011, -rodHalf - 0.004),
      new THREE.Vector2(0.0075, -rodHalf),
      new THREE.Vector2(0.0075, rodHalf),
      new THREE.Vector2(0.011, rodHalf + 0.004),
      new THREE.Vector2(0.015, rodHalf + 0.016),
      new THREE.Vector2(0.001, rodHalf + 0.024)
    ];
    var rodGeo = new THREE.LatheGeometry(rodLathePts, 20);
    rodGeo.rotateZ(Math.PI * 0.5);
    var rodMesh = new THREE.Mesh(rodGeo, MATERIAL_REGISTRY.mat_brushed_brass);
    rodMesh.position.z = 0.036;
    rodMesh.castShadow = true;
    railGrp.add(rodMesh);

    var mountPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.024, 0.0),
      new THREE.Vector2(0.022, 0.007),
      new THREE.Vector2(0.009, 0.012),
      new THREE.Vector2(0.009, 0.038),
      new THREE.Vector2(0.001, 0.038)
    ];
    var mountGeo = new THREE.LatheGeometry(mountPts, 20);
    mountGeo.rotateX(Math.PI * 0.5);
    [-0.33, 0.33].forEach(function (mx) {
      var mnt = new THREE.Mesh(mountGeo, MATERIAL_REGISTRY.mat_brushed_brass);
      mnt.position.set(mx, 0, 0.001);
      mnt.castShadow = true;
      railGrp.add(mnt);
    });

    // Helper: 16x24 curved kraft sewing pattern piece with authentic garment silhouette, V-notches & curled lower hem
    var buildKraftPatternMesh = function (kind, patW, patH, curlAmp) {
      var segU = 16, segV = 24;
      var pPos = [], pUv = [], pIdx = [];

      for (var iv = 0; iv <= segV; iv++) {
        var v = iv / segV; // 0 = top clip edge, 1 = bottom curled hem
        var y = -v * patH;

        // Distinct tailoring pattern silhouettes (0: Hoodie Bodice half-front, 1: Set-in Sleeve, 2: Cowl Hood side piece)
        var xLeft = -patW * 0.5;
        var xRight = patW * 0.5;
        if (kind === 0) {
          // Hoodie bodice pattern: neck scoop at top-left, sloped shoulder & curved armhole cutout at top-right!
          if (v < 0.16) xLeft = -patW * lerp(0.18, 0.50, v / 0.16);
          if (v < 0.38) {
            var armT = v / 0.38;
            xRight = patW * (0.34 + 0.16 * Math.pow(armT, 1.8) - 0.07 * Math.sin(armT * Math.PI));
          }
        } else if (kind === 1) {
          // Sleeve bell-cap pattern tapering down toward wrist cuff
          var capT = v < 0.28 ? Math.sin((v / 0.28) * Math.PI * 0.5) : 1.0;
          var wristTap = lerp(1.0, 0.64, clamp((v - 0.28) / 0.72, 0, 1));
          var hw = patW * 0.5 * (0.35 + 0.65 * capT) * wristTap;
          xLeft = -hw;
          xRight = hw;
        } else {
          // Cowl hood side pattern: curved back-head crown & S-front neckline
          var crownW = Math.sin(clamp(v * 0.85 + 0.12, 0, 1) * Math.PI * 0.88);
          xLeft = -patW * (0.28 + 0.24 * crownW);
          xRight = patW * (0.32 + 0.16 * Math.sin(v * Math.PI));
        }

        // Tailor's alignment V-notch indentations along pattern edges (zero text!)
        var notchA = Math.exp(-Math.pow((v - 0.46) / 0.022, 2.0)) * 0.011;
        var notchB = Math.exp(-Math.pow((v - 0.74) / 0.022, 2.0)) * 0.010;
        xRight -= notchA;
        xLeft += notchB;

        // Soft paper curl lifting lower hem off the plaster wall to catch 3/4 key-light shadows
        var hemCurlZ = curlAmp * Math.pow(v, 2.2) + 0.005 * Math.sin(v * Math.PI);

        for (var iu = 0; iu <= segU; iu++) {
          var u = iu / segU;
          var px = lerp(xLeft, xRight, u);
          var cornerCurl = Math.pow(Math.abs(u - 0.5) * 2.0, 2.0) * Math.pow(v, 1.8) * 0.010;
          pPos.push(px, y, hemCurlZ + cornerCurl);
          pUv.push(u, 1.0 - v);
        }
      }
      for (var r = 0; r < segV; r++) {
        for (var c = 0; c < segU; c++) {
          var a = r * (segU + 1) + c;
          var b = a + 1;
          var d = (r + 1) * (segU + 1) + c;
          var e = d + 1;
          pIdx.push(a, d, b, b, d, e);
        }
      }
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(pUv, 2));
      geo.setIndex(pIdx);
      geo.computeVertexNormals();
      var mesh = new THREE.Mesh(geo, MATERIAL_REGISTRY.mat_kraft_pattern);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      return mesh;
    };

    var patternSpecs = [
      { kind: 0, x: -0.23, w: 0.23, h: 0.54, curl: 0.028, rotZ: -0.025 },
      { kind: 1, x: 0.03, w: 0.21, h: 0.49, curl: 0.034, rotZ: 0.018 },
      { kind: 2, x: 0.26, w: 0.19, h: 0.39, curl: 0.024, rotZ: -0.015 }
    ];
    for (var pi = 0; pi < patternSpecs.length; pi++) {
      var ps = patternSpecs[pi];
      var patHolder = new THREE.Group();
      patHolder.position.set(ps.x, -0.018, 0.034);
      patHolder.rotation.z = ps.rotZ;

      var patMesh = buildKraftPatternMesh(ps.kind, ps.w, ps.h, ps.curl);
      patHolder.add(patMesh);

      // Sculpted brass spring clip hanging from the rod
      var clipHook = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 0.026, -0.008),
          new THREE.Vector3(0, 0.028, 0.008),
          new THREE.Vector3(0, 0.010, 0.004),
          new THREE.Vector3(0, -0.004, 0.003)
        ]), 12, 0.0024, 8, false),
        MATERIAL_REGISTRY.mat_brushed_brass
      );
      patHolder.add(clipHook);

      var clipJaw = new THREE.Mesh(makeRoundedSlabGeometry(0.026, 0.022, 0.009, 0.003, 0.001, 0.1, 0.1), MATERIAL_REGISTRY.mat_brushed_brass);
      clipJaw.position.set(0, -0.006, 0.003);
      clipJaw.castShadow = true;
      patHolder.add(clipJaw);

      railGrp.add(patHolder);
    }

    // --- 2. Wall-Hung Solid-Wood Tailor's L-Square & Soft U-Draped Measuring Ribbon (x = -1.68, y = 2.16, z = -2.31) ---
    var ruleGrp = new THREE.Group();
    ruleGrp.position.set(-1.68, 2.16, wallZ);
    this.scene.add(ruleGrp);

    var pegAO = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.09), MATERIAL_REGISTRY.mat_contact_ao);
    pegAO.position.set(0, 0, 0.002);
    ruleGrp.add(pegAO);

    var rulePegPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.016, 0.0),
      new THREE.Vector2(0.007, 0.008),
      new THREE.Vector2(0.006, 0.036),
      new THREE.Vector2(0.010, 0.042),
      new THREE.Vector2(0.001, 0.045)
    ];
    var rulePegGeo = new THREE.LatheGeometry(rulePegPts, 18);
    rulePegGeo.rotateX(Math.PI * 0.5);
    var rulePeg = new THREE.Mesh(rulePegGeo, MATERIAL_REGISTRY.mat_brushed_brass);
    rulePeg.castShadow = true;
    ruleGrp.add(rulePeg);

    // Solid-Wood L-Square (long arm 0.44m, short arm 0.23m, brass corner reinforcement, tick-only edge)
    var lSquare = new THREE.Group();
    lSquare.position.set(0.0, 0.010, 0.020);
    lSquare.rotation.z = 0.16;

    var longArm = new THREE.Mesh(makeRoundedSlabGeometry(0.036, 0.44, 0.007, 0.003, 0.0015, 0.2, 0.5), MATERIAL_REGISTRY.mat_wood_furniture);
    longArm.position.set(0.0, -0.21, 0.0);
    longArm.castShadow = true;
    lSquare.add(longArm);

    var shortArm = new THREE.Mesh(makeRoundedSlabGeometry(0.22, 0.032, 0.007, 0.003, 0.0015, 0.3, 0.2), MATERIAL_REGISTRY.mat_wood_furniture);
    shortArm.position.set(0.092, -0.006, 0.0);
    shortArm.castShadow = true;
    lSquare.add(shortArm);

    var cornerBrass = new THREE.Mesh(makeRoundedSlabGeometry(0.042, 0.042, 0.0085, 0.003, 0.001, 0.1, 0.1), MATERIAL_REGISTRY.mat_brushed_brass);
    cornerBrass.position.set(0.003, -0.005, 0.0);
    lSquare.add(cornerBrass);

    // Wordless tick-only inlay strip along ruler edge
    var tickStrip = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.011), MATERIAL_REGISTRY.mat_measure_ribbon);
    tickStrip.rotation.z = -Math.PI * 0.5;
    tickStrip.position.set(0.011, -0.22, 0.0042);
    lSquare.add(tickStrip);

    ruleGrp.add(lSquare);

    // Soft U-draped Tailor's Measuring Ribbon looped over the brass peg (28x2 curved ribbon strip + brass tips)
    var ribCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.046, -0.36, 0.024),
      new THREE.Vector3(-0.034, -0.18, 0.029),
      new THREE.Vector3(-0.014, -0.02, 0.030),
      new THREE.Vector3(0.0, 0.011, 0.031),
      new THREE.Vector3(0.016, -0.02, 0.030),
      new THREE.Vector3(0.038, -0.20, 0.027),
      new THREE.Vector3(0.052, -0.41, 0.022)
    ]);
    var rSteps = 30;
    var rbPos = [], rbUv = [], rbIdx = [];
    var rHalfW = 0.0095;
    for (var rs = 0; rs <= rSteps; rs++) {
      var rt = rs / rSteps;
      var rpt = ribCurve.getPointAt(rt);
      var twist = Math.sin(rt * Math.PI * 2.0) * 0.22;
      var dxW = Math.sin(twist) * rHalfW;
      var dzW = Math.cos(twist) * rHalfW;
      rbPos.push(rpt.x - dxW, rpt.y, rpt.z - dzW * 0.45);
      rbPos.push(rpt.x + dxW, rpt.y, rpt.z + dzW * 0.45);
      rbUv.push(rt * 2.2, 0.0, rt * 2.2, 1.0);
    }
    for (var rk = 0; rk < rSteps; rk++) {
      var b0 = rk * 2;
      rbIdx.push(b0, b0 + 1, b0 + 2, b0 + 1, b0 + 3, b0 + 2);
    }
    var ribbonGeo = new THREE.BufferGeometry();
    ribbonGeo.setAttribute('position', new THREE.Float32BufferAttribute(rbPos, 3));
    ribbonGeo.setAttribute('uv', new THREE.Float32BufferAttribute(rbUv, 2));
    ribbonGeo.setIndex(rbIdx);
    ribbonGeo.computeVertexNormals();
    var ribbonMesh = new THREE.Mesh(ribbonGeo, MATERIAL_REGISTRY.mat_measure_ribbon);
    ribbonMesh.castShadow = true;
    ruleGrp.add(ribbonMesh);

    // Brass metal end tabs on both ribbon ends
    [[-0.046, -0.362, 0.024], [0.052, -0.412, 0.022]].forEach(function (ep) {
      var tab = new THREE.Mesh(makeRoundedSlabGeometry(0.017, 0.009, 0.003, 0.001, 0.0005, 0.05, 0.05), MATERIAL_REGISTRY.mat_brushed_brass);
      tab.position.set(ep[0], ep[1], ep[2]);
      ruleGrp.add(tab);
    });

    // --- 3. Brass Gooseneck Wall Sconce Lamp with Deep-Green Enamel Shade (x = -2.56, y = 2.50, z = -2.338) ---
    var lampGrp = new THREE.Group();
    lampGrp.position.set(-2.56, 2.50, wallZ);
    this.scene.add(lampGrp);

    var lampAO = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.18), MATERIAL_REGISTRY.mat_contact_ao);
    lampAO.position.set(0, 0, 0.002);
    lampGrp.add(lampAO);

    // Forged-iron wall backplate escutcheon
    var escPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.062, 0.0),
      new THREE.Vector2(0.058, 0.012),
      new THREE.Vector2(0.036, 0.020),
      new THREE.Vector2(0.020, 0.032),
      new THREE.Vector2(0.001, 0.032)
    ];
    var escGeo = new THREE.LatheGeometry(escPts, 24);
    escGeo.rotateX(Math.PI * 0.5);
    var escMesh = new THREE.Mesh(escGeo, MATERIAL_REGISTRY.mat_dark_iron);
    escMesh.castShadow = true;
    lampGrp.add(escMesh);

    // S-curved brass gooseneck arm arching outward & slightly toward the sewing patterns
    var gooseCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.0, 0.0, 0.028),
      new THREE.Vector3(0.015, 0.095, 0.115),
      new THREE.Vector3(0.038, 0.145, 0.205),
      new THREE.Vector3(0.055, 0.088, 0.275),
      new THREE.Vector3(0.062, 0.028, 0.292)
    ]);
    var gooseArm = new THREE.Mesh(new THREE.TubeGeometry(gooseCurve, 26, 0.0085, 12, false), MATERIAL_REGISTRY.mat_brushed_brass);
    gooseArm.castShadow = true;
    lampGrp.add(gooseArm);

    var shadePivot = new THREE.Group();
    shadePivot.position.set(0.062, 0.028, 0.292);
    shadePivot.rotation.z = -0.22;
    shadePivot.rotation.x = 0.14;
    lampGrp.add(shadePivot);

    // Brass lamp socket holder
    var sockPts = [
      new THREE.Vector2(0.001, 0.020),
      new THREE.Vector2(0.018, 0.018),
      new THREE.Vector2(0.022, -0.022),
      new THREE.Vector2(0.026, -0.028),
      new THREE.Vector2(0.001, -0.028)
    ];
    var sockMesh = new THREE.Mesh(new THREE.LatheGeometry(sockPts, 20), MATERIAL_REGISTRY.mat_brushed_brass);
    sockMesh.castShadow = true;
    shadePivot.add(sockMesh);

    // Deep-green porcelain enamel flared shade exterior + warm emissive cream inner reflector (LatheGeometry 28 segs)
    var shadeOuterPts = [
      new THREE.Vector2(0.023, -0.026),
      new THREE.Vector2(0.034, -0.034),
      new THREE.Vector2(0.068, -0.068),
      new THREE.Vector2(0.118, -0.112),
      new THREE.Vector2(0.126, -0.118),
      new THREE.Vector2(0.122, -0.122)
    ];
    var shadeOuter = new THREE.Mesh(new THREE.LatheGeometry(shadeOuterPts, 28), MATERIAL_REGISTRY.mat_enamel_shade);
    shadeOuter.castShadow = true;
    shadePivot.add(shadeOuter);

    var shadeInnerPts = [
      new THREE.Vector2(0.121, -0.121),
      new THREE.Vector2(0.114, -0.111),
      new THREE.Vector2(0.065, -0.068),
      new THREE.Vector2(0.031, -0.035),
      new THREE.Vector2(0.001, -0.032)
    ];
    var shadeInner = new THREE.Mesh(new THREE.LatheGeometry(shadeInnerPts, 28), MATERIAL_REGISTRY.mat_enamel_inner);
    shadePivot.add(shadeInner);

    // Warm filament glass bulb peeking inside shade
    var bulbPts = [
      new THREE.Vector2(0.001, -0.092),
      new THREE.Vector2(0.021, -0.085),
      new THREE.Vector2(0.026, -0.066),
      new THREE.Vector2(0.015, -0.044),
      new THREE.Vector2(0.012, -0.032)
    ];
    var bulbMesh = new THREE.Mesh(new THREE.LatheGeometry(bulbPts, 18), MATERIAL_REGISTRY.mat_lamp_filament);
    shadePivot.add(bulbMesh);

    // Subtle warm local PointLight softly grazing the hanging kraft patterns & upper Ficus leaves
    var sconceLight = new THREE.PointLight(0xFFD59E, 0.32, 2.8);
    sconceLight.position.set(0.08, -0.10, 0.31);
    lampGrp.add(sconceLight);
  };

  /**
   * Section 7.2.1 & 7.3: Arched Window with 3D Limestone Voussoirs/Quoins & Enhanced 4-Layer Outdoor Landscape
   */
  AtelierGameApp.prototype._buildWindowAndOutdoorLandscape = function () {
    var winCX = -0.52;
    var sillY = 1.02;
    var springY = 2.22;
    var archR = 0.90; // apex y = 3.12m (fits gracefully inside initial 43-deg FOV!)

    // --- Part 1: 3D Projecting Limestone Voussoir Arch (17 Wedge Blocks + Oversized Keystone) & 8 Quoin Jamb Stones ---
    var voussoirCount = 17;
    var dTheta = Math.PI / voussoirCount;
    var gapAng = 0.0044; // ~8mm mortar joint gap

    for (var vk = 0; vk < voussoirCount; vk++) {
      var isKeystone = (vk === 8);
      var th0 = vk * dTheta + gapAng;
      var th1 = (vk + 1) * dTheta - gapAng;
      var rIn = archR + 0.004;
      var rOut = isKeystone ? (archR + 0.224) : (archR + 0.168);
      var reliefDepth = isKeystone ? 0.038 : 0.028;

      var vShape = new THREE.Shape();
      vShape.moveTo(Math.cos(th0) * rIn, Math.sin(th0) * rIn);
      vShape.lineTo(Math.cos(th0) * rOut, Math.sin(th0) * rOut);
      vShape.absarc(0, 0, rOut, th0, th1, false);
      vShape.lineTo(Math.cos(th1) * rIn, Math.sin(th1) * rIn);
      vShape.absarc(0, 0, rIn, th1, th0, true);
      vShape.closePath();

      var vGeo = new THREE.ExtrudeGeometry(vShape, {
        depth: reliefDepth,
        bevelEnabled: true,
        bevelSegments: 2,
        bevelSize: 0.004,
        bevelThickness: 0.004,
        curveSegments: 6
      });
      applyWorldMeterUVs(vGeo, 0.55, 0.55, vk * 0.17, 0.2);
      var vMesh = new THREE.Mesh(vGeo, MATERIAL_REGISTRY.mat_limestone_trim);
      vMesh.position.set(winCX, springY, -2.342);
      vMesh.castShadow = true;
      vMesh.receiveShadow = true;
      this.scene.add(vMesh);
    }

    // Left & Right Alternating Long/Short Quoin Jamb Blocks (4 courses per side = 8 blocks)
    var quoinCourses = 4;
    var jambSpanH = springY - (sillY + 0.035); // 1.165m
    var coursePitch = jambSpanH / quoinCourses;
    for (var side = -1; side <= 1; side += 2) {
      var innerEdgeX = winCX + side * (archR + 0.004);
      for (var qc = 0; qc < quoinCourses; qc++) {
        var isLong = ((qc + (side > 0 ? 1 : 0)) % 2 === 0);
        var qW = isLong ? 0.215 : 0.150;
        var qH = coursePitch - 0.009; // 8-9mm mortar joint gap
        var qGeo = makeRoundedSlabGeometry(qW, qH, 0.028, 0.005, 0.004, 0.55, 0.55);
        var qMesh = new THREE.Mesh(qGeo, MATERIAL_REGISTRY.mat_limestone_trim);
        qMesh.position.set(
          innerEdgeX + side * (qW * 0.5),
          sillY + 0.035 + (qc + 0.5) * coursePitch,
          -2.342 + 0.014
        );
        qMesh.castShadow = true;
        qMesh.receiveShadow = true;
        this.scene.add(qMesh);
      }
    }

    // --- Part 2: Wooden Window Sill, Arch Liner, Mullion, Transom, Radial Fanlight & Open Double Casements ---
    var sill = new THREE.Mesh(makeRoundedSlabGeometry(2.26, 0.065, 0.38, 0.012, 0.006, 2.26, 0.38), MATERIAL_REGISTRY.mat_wood_furniture);
    sill.position.set(winCX, sillY, -2.41);
    sill.castShadow = true;
    sill.receiveShadow = true;
    this.scene.add(sill);

    var archPts = [];
    archPts.push(new THREE.Vector3(winCX - archR, sillY + 0.02, 0));
    archPts.push(new THREE.Vector3(winCX - archR, springY, 0));
    for (var ai = 0; ai <= 24; ai++) {
      var th = Math.PI - (ai / 24) * Math.PI;
      archPts.push(new THREE.Vector3(winCX + Math.cos(th) * archR, springY + Math.sin(th) * archR, 0));
    }
    archPts.push(new THREE.Vector3(winCX + archR, springY, 0));
    archPts.push(new THREE.Vector3(winCX + archR, sillY + 0.02, 0));

    var frontArch = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(archPts), 56, 0.038, 14, false),
      MATERIAL_REGISTRY.mat_wood_furniture
    );
    frontArch.position.z = -2.37;
    frontArch.castShadow = true;
    this.scene.add(frontArch);

    var mullionH = springY - sillY - 0.02;
    var mullion = new THREE.Mesh(makeRoundedSlabGeometry(0.044, mullionH, 0.085, 0.006, 0.003, 0.3, 1.2), MATERIAL_REGISTRY.mat_wood_furniture);
    mullion.position.set(winCX, sillY + 0.01 + mullionH * 0.5, -2.46);
    mullion.castShadow = true;
    this.scene.add(mullion);

    var transom = new THREE.Mesh(makeRoundedSlabGeometry(archR * 2.02, 0.046, 0.095, 0.006, 0.003, 1.8, 0.3), MATERIAL_REGISTRY.mat_wood_furniture);
    transom.position.set(winCX, springY, -2.46);
    transom.castShadow = true;
    this.scene.add(transom);

    var fanAngles = [Math.PI * 0.25, Math.PI * 0.5, Math.PI * 0.75];
    for (var fi = 0; fi < fanAngles.length; fi++) {
      var fa = fanAngles[fi];
      var spoke = new THREE.Mesh(makeRoundedSlabGeometry(0.024, archR - 0.02, 0.032, 0.003, 0.002, 0.2, 0.9), MATERIAL_REGISTRY.mat_wood_furniture);
      spoke.position.set(winCX + Math.cos(fa) * (archR * 0.49), springY + Math.sin(fa) * (archR * 0.49), -2.46);
      spoke.rotation.z = fa - Math.PI * 0.5;
      spoke.castShadow = true;
      this.scene.add(spoke);
    }
    var archGlassGeo = new THREE.CircleGeometry(archR - 0.02, 32, 0, Math.PI);
    var archGlass = new THREE.Mesh(archGlassGeo, MATERIAL_REGISTRY.mat_window_glass);
    archGlass.position.set(winCX, springY, -2.46);
    this.scene.add(archGlass);

    var buildCasementSash = function (isLeft, openDeg) {
      var sashW = 0.855;
      var sashH = 1.14;
      var hingeGrp = new THREE.Group();
      var sgn = isLeft ? 1 : -1;
      var cx = sgn * (sashW * 0.5);

      var stileHinge = new THREE.Mesh(makeRoundedSlabGeometry(0.040, sashH, 0.036, 0.004, 0.002, 0.2, 1.2), MATERIAL_REGISTRY.mat_wood_furniture);
      stileHinge.position.set(sgn * 0.020, sashH * 0.5, 0);
      stileHinge.castShadow = true;
      hingeGrp.add(stileHinge);

      var stileMeet = new THREE.Mesh(makeRoundedSlabGeometry(0.040, sashH, 0.036, 0.004, 0.002, 0.2, 1.2), MATERIAL_REGISTRY.mat_wood_furniture);
      stileMeet.position.set(sgn * (sashW - 0.020), sashH * 0.5, 0);
      stileMeet.castShadow = true;
      hingeGrp.add(stileMeet);

      var railBot = new THREE.Mesh(makeRoundedSlabGeometry(sashW, 0.046, 0.036, 0.004, 0.002, 0.9, 0.2), MATERIAL_REGISTRY.mat_wood_furniture);
      railBot.position.set(cx, 0.023, 0);
      railBot.castShadow = true;
      hingeGrp.add(railBot);

      var railTop = new THREE.Mesh(makeRoundedSlabGeometry(sashW, 0.042, 0.036, 0.004, 0.002, 0.9, 0.2), MATERIAL_REGISTRY.mat_wood_furniture);
      railTop.position.set(cx, sashH - 0.021, 0);
      railTop.castShadow = true;
      hingeGrp.add(railTop);

      for (var gb = 1; gb <= 2; gb++) {
        var bar = new THREE.Mesh(makeRoundedSlabGeometry(sashW - 0.04, 0.022, 0.026, 0.003, 0.001, 0.9, 0.1), MATERIAL_REGISTRY.mat_wood_furniture);
        bar.position.set(cx, (sashH * gb) / 3.0, 0);
        bar.castShadow = true;
        hingeGrp.add(bar);
      }

      var pane = new THREE.Mesh(new THREE.PlaneGeometry(sashW - 0.056, sashH - 0.056), MATERIAL_REGISTRY.mat_window_glass);
      pane.position.set(cx, sashH * 0.5, 0);
      hingeGrp.add(pane);

      var latchCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.022, 0.018),
        new THREE.Vector3(0, 0.015, 0.044),
        new THREE.Vector3(0, -0.025, 0.048),
        new THREE.Vector3(0, -0.055, 0.036)
      ]);
      var latch = new THREE.Mesh(new THREE.TubeGeometry(latchCurve, 14, 0.0045, 8, false), MATERIAL_REGISTRY.mat_brushed_brass);
      latch.position.set(sgn * (sashW - 0.024), sashH * 0.46, 0);
      hingeGrp.add(latch);

      var rad = (openDeg * Math.PI) / 180.0;
      hingeGrp.rotation.y = isLeft ? rad : -rad;
      return hingeGrp;
    };

    var leftSash = buildCasementSash(true, 18);
    leftSash.position.set(winCX - archR + 0.025, sillY + 0.035, -2.44);
    this.scene.add(leftSash);

    var rightSash = buildCasementSash(false, 12);
    rightSash.position.set(winCX + archR - 0.025, sillY + 0.035, -2.44);
    this.scene.add(rightSash);

    // Small unglazed terracotta herb/foliage pot on left end of window sill
    var sillPotGrp = new THREE.Group();
    sillPotGrp.position.set(-1.16, sillY + 0.033, -2.33);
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
    this._addContactAO(this.scene, -1.16, sillY + 0.035, -2.33, 0.18, 0.18);

    // --- Part 3: 4-Layer Outdoor Landscape (Cleaved Stone Wall + Mortar Plinth, Garden Shrubs, Shutters Cottage, Hills & Sky) ---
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
    var mortarTex = PT.createNaturalStoneTextures(256, 256, 0x8F8577);
    var canopyBaseTex = PT.createOutdoorCanopyTextures(256, 256, 0xEAEAEA);
    var roofTex = PT.createRibKnitTextures(512, 512, 0xB25F44, 8, 4);

    var matGardenStone = makeOutdoorMat('mat_outdoor_stone', stoneTex, 0.90);
    var matMortarPlinth = makeOutdoorMat('mat_outdoor_mortar', mortarTex, 0.95);
    var matNearFoliageBright = makeOutdoorMat('mat_outdoor_garden_leaf_bright', canopyBaseTex, 0.62, 0x62A34A);
    var matNearFoliageMid = makeOutdoorMat('mat_outdoor_garden_leaf_mid', canopyBaseTex, 0.66, 0x48803B);
    var matNearFoliageDeep = makeOutdoorMat('mat_outdoor_garden_leaf_deep', canopyBaseTex, 0.72, 0x2F5B2D);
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
    var matCottageShutter = makeOutdoorMat('mat_cottage_shutter', stoneTex, 0.62, 0x426356);
    var matCottageFlower = makeOutdoorMat('mat_cottage_flower', canopyBaseTex, 0.75, 0xE67E52);
    var matTreeSun = makeOutdoorMat('mat_outdoor_tree_sun', canopyBaseTex, 0.78, 0x4E7E46);
    var matTreeMid = makeOutdoorMat('mat_outdoor_tree_mid', canopyBaseTex, 0.82, 0x3D6B3C);
    var matTreeShade = makeOutdoorMat('mat_outdoor_tree_shade', canopyBaseTex, 0.86, 0x2E5332);

    MATERIAL_REGISTRY.mat_outdoor_stone = matGardenStone;
    MATERIAL_REGISTRY.mat_outdoor_mortar = matMortarPlinth;
    MATERIAL_REGISTRY.mat_outdoor_lawn = matLawnGrass;
    MATERIAL_REGISTRY.mat_cottage_stucco = matCottageStucco;
    MATERIAL_REGISTRY.mat_cottage_roof = matCottageRoof;
    MATERIAL_REGISTRY.mat_cottage_shutter = matCottageShutter;
    MATERIAL_REGISTRY.mat_outdoor_tree_sun = matTreeSun;

    var skyDome = new THREE.Mesh(new THREE.SphereGeometry(30, 40, 24), MATERIAL_REGISTRY.mat_sky_dome);
    this.scene.add(skyDome);

    // Layer 1 (z = -3.95m): Natural Quarry-Stone Garden Wall with Mortar Plinth + 5 Distinct Cleaved Stone Geometries (Section 5.3.4)
    var gardenWallGrp = new THREE.Group();
    gardenWallGrp.position.set(-0.45, 0.42, -3.95);

    // Continuous stone-masonry mortar core & plinth base eliminating any inter-stone air gaps
    var mortarCore = new THREE.Mesh(makeRoundedSlabGeometry(5.05, 0.76, 0.34, 0.03, 0.015, 1.8, 0.8), matMortarPlinth);
    mortarCore.position.set(0.05, 0.38, 0.0);
    gardenWallGrp.add(mortarCore);

    var mortarFoot = new THREE.Mesh(makeRoundedSlabGeometry(5.20, 0.14, 0.46, 0.02, 0.01, 2.0, 0.3), matMortarPlinth);
    mortarFoot.position.set(0.05, 0.05, 0.0);
    gardenWallGrp.add(mortarFoot);

    var cleavedStoneGeos = [
      createCleavedNaturalStoneGeometry(101),
      createCleavedNaturalStoneGeometry(211),
      createCleavedNaturalStoneGeometry(307),
      createCleavedNaturalStoneGeometry(419),
      createCleavedNaturalStoneGeometry(523)
    ];

    for (var sb = 0; sb < 18; sb++) {
      var rowS = sb < 9 ? 0 : 1;
      var colS = sb % 9;
      var sx = -2.22 + colS * 0.54 + (rowS * 0.24) + (detRand(sb, 11) - 0.5) * 0.06;
      var sy = 0.22 + rowS * 0.35 + (detRand(sb, 17) - 0.5) * 0.025;
      var sz = (detRand(sb, 23) - 0.5) * 0.04;
      var stoneGeo = cleavedStoneGeos[(sb * 3 + rowS * 2) % 5];
      var stone = new THREE.Mesh(stoneGeo, matGardenStone);
      stone.position.set(sx, sy, sz);
      stone.scale.set(1.22 + detRand(sb, 29) * 0.36, 0.86 + detRand(sb, 31) * 0.24, 0.94 + detRand(sb, 37) * 0.20);
      stone.rotation.set((detRand(sb, 41) - 0.5) * 0.22, detRand(sb, 43) * Math.PI * 2.0, (detRand(sb, 47) - 0.5) * 0.20);
      gardenWallGrp.add(stone);
    }

    for (var cp = 0; cp < 6; cp++) {
      var capSlab = new THREE.Mesh(makeRoundedSlabGeometry(0.85, 0.085, 0.45, 0.025, 0.015, 0.9, 0.5), matGardenStone);
      capSlab.position.set(-2.05 + cp * 0.85, 0.81, 0.0);
      capSlab.rotation.y = (detRand(cp, 53) - 0.5) * 0.04;
      gardenWallGrp.add(capSlab);
    }
    this.scene.add(gardenWallGrp);

    // Garden tree trunk & arching sunlit boughs outside left side of window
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
    matNearFoliageMid.side = THREE.DoubleSide;
    matNearFoliageDeep.side = THREE.DoubleSide;
    for (var gl = 0; gl < 22; gl++) {
      var gt = gl / 21;
      var anchorX = lerp(-1.68, -0.84, gt) + (detRand(gl, 61) - 0.5) * 0.28;
      var anchorY = lerp(1.38, 2.85, Math.pow(gt, 0.78)) + (detRand(gl, 67) - 0.5) * 0.30;
      var anchorZ = -3.48 - detRand(gl, 71) * 0.42;
      var gLeafMat = gl % 3 === 0 ? matNearFoliageDeep : (gl % 3 === 1 ? matNearFoliageMid : matNearFoliageBright);
      var gLeaf = new THREE.Mesh(outBladeGeo, gLeafMat);
      gLeaf.position.set(anchorX, anchorY, anchorZ);
      gLeaf.rotation.set(0.25 + detRand(gl, 73) * 0.7, -0.8 + detRand(gl, 79) * 2.2, (detRand(gl, 83) - 0.5) * 0.6);
      gLeaf.scale.setScalar(0.85 + detRand(gl, 89) * 0.45);
      gardenTreeGrp.add(gLeaf);
    }
    this.scene.add(gardenTreeGrp);

    // Undulating Green Lawn Slope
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

    // Organic Non-Spherical Foliage Cluster Geometry for Shrubs, Hedges & Trees
    var makeOrganicCanopyLobeGeo = function (seedOff) {
      var geo = new THREE.IcosahedronGeometry(0.55, 2);
      var pos = geo.attributes.position;
      for (var i = 0; i < pos.count; i++) {
        var vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
        var disp = 0.85 + 0.25 * Math.sin(vx * 5.4 + seedOff) * Math.cos(vy * 4.9 - seedOff) + 0.13 * Math.sin(vz * 6.6 + seedOff * 0.7);
        pos.setXYZ(i, vx * disp, vy * disp * 0.82, vz * disp);
      }
      geo.computeVertexNormals();
      return geo;
    };
    var lobeGeos = [makeOrganicCanopyLobeGeo(1.1), makeOrganicCanopyLobeGeo(2.7), makeOrganicCanopyLobeGeo(4.3)];

    // Section 7.3: Multi-Height Garden Hedge & Shrub Clusters (3 luminance/chroma tiers between stone wall & cottage)
    var shrubSpecs = [
      { x: -1.35, y: 0.92, z: -4.65, sx: 0.78, sy: 0.56, sz: 0.55, mat: matNearFoliageMid },
      { x: -0.92, y: 1.05, z: -4.55, sx: 0.62, sy: 0.48, sz: 0.50, mat: matNearFoliageBright },
      { x: 0.48, y: 0.88, z: -4.75, sx: 0.82, sy: 0.52, sz: 0.58, mat: matNearFoliageDeep },
      { x: 0.88, y: 1.02, z: -4.60, sx: 0.66, sy: 0.54, sz: 0.52, mat: matNearFoliageBright },
      { x: -0.58, y: 1.06, z: -7.85, sx: 0.92, sy: 0.65, sz: 0.68, mat: matNearFoliageMid },
      { x: -0.25, y: 1.18, z: -8.10, sx: 0.68, sy: 0.58, sz: 0.58, mat: matNearFoliageBright },
      { x: 1.28, y: 1.12, z: -8.45, sx: 0.88, sy: 0.64, sz: 0.65, mat: matNearFoliageDeep }
    ];
    for (var sh = 0; sh < shrubSpecs.length; sh++) {
      var ss = shrubSpecs[sh];
      var shrub = new THREE.Mesh(lobeGeos[sh % 3], ss.mat);
      shrub.position.set(ss.x, ss.y, ss.z);
      shrub.scale.set(ss.sx, ss.sy, ss.sz);
      shrub.rotation.set(sh * 0.3, sh * 1.15, 0);
      this.scene.add(shrub);
    }

    // Neighbor's Cream-Stucco Cottage (Section 5.2.4 & 7.3: 7 Stepped Half-Round Ridge Tiles + 4 Louvered Shutters + Flower Boxes + Entrance Awning)
    var cottage = new THREE.Group();
    cottage.position.set(0.28, 1.02, -9.60);
    cottage.rotation.y = -0.26;

    var cotW = 1.95, cotH = 1.32, cotD = 1.45;
    var cotBody = new THREE.Mesh(makeRoundedSlabGeometry(cotW, cotH, cotD, 0.03, 0.01, 2.0, 2.0), matCottageStucco);
    cotBody.position.y = cotH * 0.5;
    cottage.add(cotBody);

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

    // Section 5.2.4: 7 Overlapping Half-Round Terracotta Ridge Tiles (冠瓦) — replaces raw CylinderGeometry!
    var ridgeSpan = cotW + 0.24;
    var ridgeTileCount = 7;
    var ridgeTileLen = (ridgeSpan / ridgeTileCount) * 1.16;
    var halfRoundShape = new THREE.Shape();
    halfRoundShape.absarc(0, 0, 0.064, 0, Math.PI, false);
    halfRoundShape.absarc(0, 0, 0.044, Math.PI, 0, true);
    halfRoundShape.closePath();
    var singleRidgeGeo = new THREE.ExtrudeGeometry(halfRoundShape, {
      depth: ridgeTileLen,
      bevelEnabled: true,
      bevelSegments: 2,
      bevelSize: 0.004,
      bevelThickness: 0.004,
      curveSegments: 12
    });
    singleRidgeGeo.rotateY(Math.PI * 0.5);
    singleRidgeGeo.translate(-ridgeTileLen * 0.5, 0, 0);
    applyWorldMeterUVs(singleRidgeGeo, 0.4, 0.4, 0, 0);

    for (var rt = 0; rt < ridgeTileCount; rt++) {
      var rtMesh = new THREE.Mesh(singleRidgeGeo, matCottageRoof);
      var rxPos = -ridgeSpan * 0.5 + (rt + 0.5) * (ridgeSpan / ridgeTileCount);
      rtMesh.position.set(rxPos, cotH + 0.685 + (rt % 2) * 0.004, 0);
      rtMesh.rotation.z = -0.025; // slight overlap pitch from one tile onto the next
      cottage.add(rtMesh);
    }

    var chimney = new THREE.Mesh(makeRoundedSlabGeometry(0.28, 0.68, 0.28, 0.02, 0.01, 0.6, 0.8), matGardenStone);
    chimney.position.set(0.52, cotH + 0.68, 0.22);
    cottage.add(chimney);
    var chimCap = new THREE.Mesh(makeRoundedSlabGeometry(0.35, 0.055, 0.35, 0.015, 0.008, 0.5, 0.5), matGardenStone);
    chimCap.position.set(0.52, cotH + 1.03, 0.22);
    cottage.add(chimCap);

    // 2 Cottage Windows + 4 Slate-Green Louvered Wooden Shutters + 2 Terracotta Planter Boxes with Foliage & Flowers
    var matCotPane = new THREE.MeshBasicMaterial({ name: 'mat_cottage_pane', color: 0x324455, fog: false });
    MATERIAL_REGISTRY.mat_cottage_pane = matCotPane;
    var winXs = [-0.52, 0.48];

    var buildLouveredShutter = function () {
      var sGrp = new THREE.Group();
      var frame = new THREE.Mesh(makeRoundedSlabGeometry(0.15, 0.42, 0.022, 0.006, 0.003, 0.3, 0.5), matCottageShutter);
      sGrp.add(frame);
      for (var lv = 0; lv < 5; lv++) {
        var slat = new THREE.Mesh(makeRoundedSlabGeometry(0.115, 0.036, 0.014, 0.002, 0.001, 0.2, 0.1), matCottageShutter);
        slat.position.set(0, -0.13 + lv * 0.065, 0.008);
        slat.rotation.x = 0.42;
        sGrp.add(slat);
      }
      return sGrp;
    };

    for (var wi = 0; wi < 2; wi++) {
      var wGrp = new THREE.Group();
      wGrp.position.set(winXs[wi], 0.80, cotD * 0.5 + 0.015);

      var wFrame = new THREE.Mesh(makeRoundedSlabGeometry(0.32, 0.42, 0.04, 0.01, 0.005, 0.5, 0.5), MATERIAL_REGISTRY.mat_wood_furniture);
      wGrp.add(wFrame);
      var wPane = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.33), matCotPane);
      wPane.position.z = 0.024;
      wGrp.add(wPane);
      var wCrossV = new THREE.Mesh(makeRoundedSlabGeometry(0.020, 0.34, 0.02, 0.003, 0.001, 0.2, 0.4), MATERIAL_REGISTRY.mat_wood_furniture);
      wCrossV.position.z = 0.026;
      wGrp.add(wCrossV);
      var wCrossH = new THREE.Mesh(makeRoundedSlabGeometry(0.25, 0.020, 0.02, 0.003, 0.001, 0.4, 0.2), MATERIAL_REGISTRY.mat_wood_furniture);
      wCrossH.position.z = 0.026;
      wGrp.add(wCrossH);

      // Left & right open louvered wooden shutters
      var shutL = buildLouveredShutter();
      shutL.position.set(-0.245, 0.0, 0.014);
      shutL.rotation.y = 0.14;
      wGrp.add(shutL);

      var shutR = buildLouveredShutter();
      shutR.position.set(0.245, 0.0, 0.014);
      shutR.rotation.y = -0.14;
      wGrp.add(shutR);

      // Terracotta window planter box + green foliage & warm flower clusters
      var planterBox = new THREE.Mesh(makeRoundedSlabGeometry(0.36, 0.10, 0.12, 0.012, 0.006, 0.4, 0.2), MATERIAL_REGISTRY.mat_terracotta_pot);
      planterBox.position.set(0, -0.255, 0.055);
      wGrp.add(planterBox);

      for (var fb = 0; fb < 3; fb++) {
        var bush = new THREE.Mesh(lobeGeos[fb % 3], fb === 1 ? matNearFoliageBright : matNearFoliageMid);
        bush.position.set((fb - 1) * 0.10, -0.185, 0.065);
        bush.scale.set(0.14, 0.11, 0.11);
        wGrp.add(bush);

        var bloom = new THREE.Mesh(lobeGeos[(fb + 1) % 3], matCottageFlower);
        bloom.position.set((fb - 1) * 0.09 + 0.02, -0.145, 0.085);
        bloom.scale.set(0.065, 0.055, 0.055);
        wGrp.add(bloom);
      }

      cottage.add(wGrp);
    }

    // Small Cottage Entrance Door & Sloped Tile Porch Awning Canopy between the windows
    var cotDoor = new THREE.Mesh(makeRoundedSlabGeometry(0.32, 0.68, 0.035, 0.01, 0.004, 0.4, 0.8), MATERIAL_REGISTRY.mat_wood_furniture);
    cotDoor.position.set(-0.02, 0.36, cotD * 0.5 + 0.01);
    cottage.add(cotDoor);

    var awningRoof = new THREE.Mesh(makeRoundedSlabGeometry(0.48, 0.04, 0.26, 0.01, 0.005, 0.5, 0.3), matCottageRoof);
    awningRoof.position.set(-0.02, 0.78, cotD * 0.5 + 0.12);
    awningRoof.rotation.x = 0.34;
    cottage.add(awningRoof);

    [-0.20, 0.16].forEach(function (bx) {
      var bracket = new THREE.Mesh(makeRoundedSlabGeometry(0.03, 0.18, 0.03, 0.004, 0.002, 0.1, 0.2), MATERIAL_REGISTRY.mat_wood_furniture);
      bracket.position.set(bx, 0.69, cotD * 0.5 + 0.07);
      bracket.rotation.x = -0.62;
      cottage.add(bracket);
    });

    this.scene.add(cottage);

    // 4 Multi-Lobed 3D Midground Trees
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

    // Layer 3: 3 Overlapping Atmospheric-Perspective Rolling Hill Ridges
    var hillLayers = [
      { z: -17.5, hex: 0x5D7F5E, treeHex: 0x4C6C4F, baseH: 2.55, amp: 0.58, spanX: 16.0, phase: 0.4 },
      { z: -21.5, hex: 0x739288, treeHex: 0x628179, baseH: 3.38, amp: 0.72, spanX: 20.0, phase: 1.9 },
      { z: -25.5, hex: 0x94AFC0, treeHex: 0x86A1B3, baseH: 4.35, amp: 0.92, spanX: 24.0, phase: 3.3 }
    ];

    for (var hl = 0; hl < hillLayers.length; hl++) {
      var spec = hillLayers[hl];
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
        var vz2 = hz / hSegZ;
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

      if (hl < 2) {
        var silMat = new THREE.MeshStandardMaterial({
          name: 'mat_hill_treeline_' + hl,
          map: canopyBaseTex.map,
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
   * Left Potted Ficus Houseplant (x = -1.56, z = -0.62)
   */
  AtelierGameApp.prototype._buildPottedFicusTree = function () {
    var plantX = -1.56, plantZ = -0.62;
    var plantGrp = new THREE.Group();
    plantGrp.position.set(plantX, 0.0, plantZ);
    this.scene.add(plantGrp);
    this._addContactAO(this.scene, plantX, 0.004, plantZ, 0.72, 0.72);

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

    var sAngs = 24, sRings = 6;
    var sPos = [0, 0.402, 0];
    var sUv = [0.5, 0.5];
    var sCol = [0.42, 0.42, 0.42];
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
        var aoS = lerp(0.42, 0.96, smoothstep(0.0, 0.48, rf)) * lerp(1.0, 0.50, smoothstep(0.72, 1.0, rf));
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

    var trunkPaths = [
      [
        new THREE.Vector3(-0.015, 0.37, -0.010),
        new THREE.Vector3(-0.045, 0.60, -0.032),
        new THREE.Vector3(-0.018, 0.84, -0.012),
        new THREE.Vector3(0.022, 1.06, 0.018)
      ],
      [
        new THREE.Vector3(0.018, 0.37, 0.012),
        new THREE.Vector3(0.068, 0.56, 0.048),
        new THREE.Vector3(0.115, 0.74, 0.082),
        new THREE.Vector3(0.135, 0.88, 0.095)
      ],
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
      [new THREE.Vector3(-0.036, 0.66, -0.026), new THREE.Vector3(-0.115, 0.76, -0.095), new THREE.Vector3(-0.185, 0.83, -0.145)],
      [new THREE.Vector3(-0.024, 0.80, -0.018), new THREE.Vector3(0.055, 0.90, -0.088), new THREE.Vector3(0.125, 0.97, -0.135)],
      [new THREE.Vector3(0.005, 0.95, 0.004), new THREE.Vector3(-0.075, 1.06, 0.062), new THREE.Vector3(-0.125, 1.14, 0.095)],
      [new THREE.Vector3(0.078, 0.60, 0.055), new THREE.Vector3(0.165, 0.66, -0.015), new THREE.Vector3(0.225, 0.70, -0.055)],
      [new THREE.Vector3(0.105, 0.72, 0.075), new THREE.Vector3(0.065, 0.81, 0.155), new THREE.Vector3(0.038, 0.87, 0.205)],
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

    var allWoodCurves = [
      branchCurves[5], branchCurves[3], trunkCurves[2],
      branchCurves[0], branchCurves[4], trunkCurves[1], branchCurves[1],
      branchCurves[2], trunkCurves[0]
    ];

    var leafNodes = [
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
    var leafCount = leafNodes.length;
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
   * Solid-Wood Tailor's Worktable (Turned Entasis H-Stretchers) & Full Sewing Prop Suite
   * + Organic 3-Cluster Wall-Shelf Bobbins with Contact AO + 2 Rolled Linen/Wool Shelf Bolts
   */
  AtelierGameApp.prototype._buildTailorWorktableAndProps = function () {
    var tblX = 1.12, tblZ = 0.68, tblRotY = -0.24;
    var topSurfaceY = 0.722;

    var tblGrp = new THREE.Group();
    tblGrp.position.set(tblX, 0.0, tblZ);
    tblGrp.rotation.y = tblRotY;
    this.scene.add(tblGrp);
    this.worktableGroup = tblGrp;

    var topGeo = makeRoundedSlabGeometry(1.26, 0.70, 0.034, 0.024, 0.004, 1.26, 0.70);
    topGeo.rotateX(-Math.PI * 0.5);
    applyWorldMeterUVs(topGeo, 1.26, 0.70, 0.5, 0.5);
    var tblTop = new THREE.Mesh(topGeo, MATERIAL_REGISTRY.mat_wood_furniture);
    tblTop.position.set(0, 0.701, 0);
    tblTop.castShadow = true;
    tblTop.receiveShadow = true;
    tblGrp.add(tblTop);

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

    // 4 Turned Solid-Wood Tapered Legs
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
      this._addContactAO(this.scene, legWorld.x, 0.004, legWorld.z, 0.22, 0.22);
    }
    this._addContactAO(this.scene, tblX, 0.003, tblZ, 1.46, 0.96, tblRotY);

    // Section 5.2.4: Turned Spindle H-Stretcher Frame with Central Entasis Swell & End Ring Beads (LatheGeometry 20 segs, zero raw Cylinder!)
    var buildTurnedSpindleGeo = function (spanLen, maxR) {
      var hSpan = spanLen * 0.5;
      var sPts = [
        new THREE.Vector2(0.001, -hSpan),
        new THREE.Vector2(maxR * 0.78, -hSpan),
        new THREE.Vector2(maxR * 0.80, -hSpan + 0.025),
        new THREE.Vector2(maxR * 1.12, -hSpan + 0.036),
        new THREE.Vector2(maxR * 0.72, -hSpan + 0.048),
        new THREE.Vector2(maxR * 0.94, -hSpan + 0.062),
        new THREE.Vector2(maxR * 0.86, -hSpan * 0.52),
        new THREE.Vector2(maxR * 1.06, 0.0), // central entasis swell
        new THREE.Vector2(maxR * 0.86, hSpan * 0.52),
        new THREE.Vector2(maxR * 0.94, hSpan - 0.062),
        new THREE.Vector2(maxR * 0.72, hSpan - 0.048),
        new THREE.Vector2(maxR * 1.12, hSpan - 0.036),
        new THREE.Vector2(maxR * 0.80, hSpan - 0.025),
        new THREE.Vector2(maxR * 0.78, hSpan),
        new THREE.Vector2(0.001, hSpan)
      ];
      return new THREE.LatheGeometry(sPts, 20);
    };

    var sideStretchGeo = buildTurnedSpindleGeo(0.53, 0.0165);
    sideStretchGeo.rotateX(Math.PI * 0.5);
    var stL = new THREE.Mesh(sideStretchGeo, MATERIAL_REGISTRY.mat_wood_furniture);
    stL.position.set(-0.53, 0.162, 0);
    stL.castShadow = true;
    tblGrp.add(stL);
    var stR = stL.clone();
    stR.position.x = 0.53;
    tblGrp.add(stR);

    var crossStretchGeo = buildTurnedSpindleGeo(1.06, 0.018);
    crossStretchGeo.rotateZ(Math.PI * 0.5);
    var stCross = new THREE.Mesh(crossStretchGeo, MATERIAL_REGISTRY.mat_wood_furniture);
    stCross.position.set(0, 0.162, 0);
    stCross.castShadow = true;
    tblGrp.add(stCross);

    // --- Tabletop Sewing Props ---

    // Wordless Deep-Green Cutting Mat
    var matX = -0.42, matZ = 0.135;
    var cutMatGeo = makeRoundedSlabGeometry(0.44, 0.30, 0.004, 0.010, 0.0008, 0.44, 0.30);
    cutMatGeo.rotateX(-Math.PI * 0.5);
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

    // 3D Tailor's Shears (gleaming mat_shear_steel + turned brass pivot screw)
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

    var halfOpen = (8.0 * Math.PI) / 180.0;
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

    var screwPts = [
      new THREE.Vector2(0.001, -0.001),
      new THREE.Vector2(0.0046, -0.001),
      new THREE.Vector2(0.0052, 0.0055),
      new THREE.Vector2(0.0036, 0.0076),
      new THREE.Vector2(0.001, 0.0080)
    ];
    var pivotScrew = new THREE.Mesh(new THREE.LatheGeometry(screwPts, 18), MATERIAL_REGISTRY.mat_brushed_brass);
    shearsGrp.add(pivotScrew);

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

    // Turned Wood-Cup Pincushion + 7 Turned Glass-Drop Pins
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
    var needlePts = [
      new THREE.Vector2(0.0002, -0.006),
      new THREE.Vector2(0.0007, 0.018),
      new THREE.Vector2(0.0011, 0.020)
    ];
    var pinShaftGeo = new THREE.LatheGeometry(needlePts, 8);
    var tearHeadPts = [
      new THREE.Vector2(0.0004, 0.019),
      new THREE.Vector2(0.0028, 0.0205),
      new THREE.Vector2(0.0034, 0.0225),
      new THREE.Vector2(0.0026, 0.0248),
      new THREE.Vector2(0.0004, 0.0256)
    ];
    var pinHeadGeo = new THREE.LatheGeometry(tearHeadPts, 14);

    for (var pn = 0; pn < 7; pn++) {
      var pAng = pn * 0.92 + 0.35;
      var pRad = pn === 0 ? 0.003 : (0.010 + (pn % 3) * 0.006);
      var singlePin = new THREE.Group();
      singlePin.position.set(Math.cos(pAng) * pRad, 0.041 - pRad * 0.25, Math.sin(pAng) * pRad);
      singlePin.rotation.set(Math.sin(pAng) * 0.38, 0, -Math.cos(pAng) * 0.38);

      singlePin.add(new THREE.Mesh(pinShaftGeo, MATERIAL_REGISTRY.mat_shear_steel));

      var headMat = new THREE.MeshStandardMaterial({
        name: 'mat_pin_glass_head',
        map: MATERIAL_REGISTRY.mat_ceramic_pot.map,
        color: pinHeadColors[pn],
        roughness: 0.12,
        metalness: 0.05,
        envMapIntensity: 1.32
      });
      MATERIAL_REGISTRY.mat_pin_glass_head = headMat;
      var head = new THREE.Mesh(pinHeadGeo, headMat);
      head.castShadow = true;
      singlePin.add(head);
      pinGrp.add(singlePin);
    }
    tblGrp.add(pinGrp);
    this._addContactAO(tblGrp, pinX, topSurfaceY + 0.0006, pinZ, 0.105, 0.105);

    // Turned Wooden Button Tray + 26 Nacreous Shell/Horn 4-Hole Buttons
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
      var rNorm = Math.sqrt((b + 0.4) / btnCount) * 0.047 * (0.78 + 0.25 * detRand(b, 401));
      var thetaB = detRand(b, 419) * Math.PI * 2.0 + b * 1.17;
      var stackLayer = b > 17 ? 1 : 0;
      var bx2 = trayX + Math.cos(thetaB) * rNorm;
      var bz2 = trayZ + Math.sin(thetaB) * rNorm;
      var by2 = topSurfaceY + 0.0058 + stackLayer * 0.0038 + detRand(b, 431) * 0.0014;

      dummy.position.set(bx2, by2, bz2);
      dummy.rotation.set(
        (detRand(b, 443) - 0.5) * (stackLayer ? 0.24 : 0.09),
        detRand(b, 457) * Math.PI * 2.0,
        (detRand(b, 463) - 0.5) * (stackLayer ? 0.24 : 0.09)
      );
      dummy.scale.setScalar(0.76 + detRand(b, 479) * 0.34);
      dummy.updateMatrix();
      btnInst.setMatrixAt(b, dummy.matrix);

      bCol.setHex(b % 3 === 0 ? 0xA68460 : (b % 3 === 1 ? 0xF5EEE2 : 0xDFD0B8));
      btnInst.setColorAt(b, bCol);
    }
    btnInst.instanceMatrix.needsUpdate = true;
    if (btnInst.instanceColor) btnInst.instanceColor.needsUpdate = true;
    tblGrp.add(btnInst);

    // 3 Folded Sweatshirt Fabric Swatches
    var swX = -0.145, swZ = -0.225;
    var swatchPalettes = [
      { body: 0x354C6B },
      { body: 0x4E6E58 },
      { body: 0xDFD5C5 }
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
        roughness: 0.92,
        metalness: 0.00,
        envMapIntensity: 0.14,
        vertexColors: true
      });
      applyClothSheenShader(swMat, 0.16, 0.06);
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

    // Section 5.3.3 & 6.3.2: 24 Thread Bobbins
    // - 16 on right-wall shelf grouped organically into 3 clusters (5 + 6 + 3 upright + 2 lying on side) + shelf Contact AO!
    // - 2 Rolled Linen/Wool Fabric Bolts resting on the right end of the shelf!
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

    // 16 organic shelf bobbin placements (clusters of 5, 6, and 3 upright + 2 lying on side, leaving x=2.36..2.68 for 2 rolled bolts!)
    var shelfSpoolPlacements = [
      // Cluster 1 (5 upright bobbins, left side of shelf x = 1.25..1.52)
      { x: 1.25, z: -2.16, lie: false },
      { x: 1.33, z: -2.24, lie: false },
      { x: 1.38, z: -2.14, lie: false },
      { x: 1.46, z: -2.22, lie: false },
      { x: 1.51, z: -2.15, lie: false },
      // Cluster 2 (6 upright bobbins, middle of shelf x = 1.66..1.98)
      { x: 1.66, z: -2.23, lie: false },
      { x: 1.72, z: -2.14, lie: false },
      { x: 1.79, z: -2.25, lie: false },
      { x: 1.85, z: -2.16, lie: false },
      { x: 1.92, z: -2.23, lie: false },
      { x: 1.97, z: -2.14, lie: false },
      // Cluster 3 (3 upright + 2 resting on their sides, x = 2.09..2.29)
      { x: 2.09, z: -2.23, lie: false },
      { x: 2.16, z: -2.25, lie: false },
      { x: 2.24, z: -2.22, lie: false },
      { x: 2.13, z: -2.14, lie: true, ry: 0.42 },
      { x: 2.25, z: -2.13, lie: true, ry: -0.65 }
    ];

    var spoolPalette = [0xCE533A, 0xCF9128, 0x297D7E, 0x2A4775, 0xBE5B26, 0x2B6E51, 0x803461, 0x617339, 0xEDE2CF];
    var tCol = new THREE.Color();

    for (var sp = 0; sp < spoolCount; sp++) {
      var spSize = 0.90 + (sp % 4) * 0.055;
      var threadFillXZ = lerp(0.72, 1.08, detRand(sp, 733));

      if (sp < 16) {
        var pl = shelfSpoolPlacements[sp];
        if (pl.lie) {
          dummy.position.set(pl.x, 2.102 + 0.034 * spSize, pl.z);
          dummy.rotation.set(Math.PI * 0.5, pl.ry, 0.35);
          this._addContactAO(this.scene, pl.x, 2.103, pl.z, 0.11, 0.075, pl.ry);
        } else {
          dummy.position.set(pl.x, 2.102, pl.z);
          dummy.rotation.set(0, sp * 0.95, 0);
          this._addContactAO(this.scene, pl.x, 2.103, pl.z, 0.085, 0.085);
        }
      } else {
        var k = sp - 16;
        var localSpool = new THREE.Vector3(
          0.04 + (k % 4) * 0.078 + (detRand(sp, 761) - 0.5) * 0.018,
          topSurfaceY + (k === 6 ? 0.034 * spSize : 0.0),
          -0.165 + Math.floor(k / 4) * 0.088 + (detRand(sp, 769) - 0.5) * 0.018
        );
        tblGrp.localToWorld(localSpool);
        dummy.position.copy(localSpool);
        if (k === 6) {
          dummy.rotation.set(Math.PI * 0.5, 0.4, 0.55);
          this._addContactAO(this.scene, localSpool.x, topSurfaceY + 0.0008, localSpool.z, 0.11, 0.075, 0.4);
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

    // 2 Rolled Linen & Wool Fabric Bolts resting horizontally on the right end of the wall shelf (Section 5.3.3)
    var shelfBoltMatA = new THREE.MeshStandardMaterial({
      name: 'mat_shelf_bolt_linen',
      map: MATERIAL_REGISTRY.mat_navy_linen.map,
      normalMap: MATERIAL_REGISTRY.mat_navy_linen.normalMap,
      roughnessMap: MATERIAL_REGISTRY.mat_navy_linen.roughnessMap,
      color: 0xD8CCB8,
      roughness: 0.92,
      metalness: 0.00,
      envMapIntensity: 0.15,
      vertexColors: true,
      side: THREE.DoubleSide
    });
    applyClothSheenShader(shelfBoltMatA, 0.15, 0.05);
    MATERIAL_REGISTRY.mat_shelf_bolt_linen = shelfBoltMatA;

    var shelfBoltMatB = new THREE.MeshStandardMaterial({
      name: 'mat_shelf_bolt_wool',
      map: MATERIAL_REGISTRY.mat_helper_glove.map,
      normalMap: MATERIAL_REGISTRY.mat_helper_glove.normalMap,
      roughnessMap: MATERIAL_REGISTRY.mat_helper_glove.roughnessMap,
      color: 0x6B4B3E,
      roughness: 0.93,
      metalness: 0.00,
      envMapIntensity: 0.14,
      vertexColors: true,
      side: THREE.DoubleSide
    });
    applyClothSheenShader(shelfBoltMatB, 0.16, 0.05);
    MATERIAL_REGISTRY.mat_shelf_bolt_wool = shelfBoltMatB;

    var shelfRoll1 = createFabricBoltRollGroup(0.22, 0.044, shelfBoltMatA);
    shelfRoll1.position.set(2.43, 2.102 + 0.044, -2.20);
    shelfRoll1.rotation.set(Math.PI * 0.5, 0.12, 0.20);
    this.scene.add(shelfRoll1);
    this._addContactAO(this.scene, 2.43, 2.103, -2.20, 0.11, 0.24, 0.18);

    var shelfRoll2 = createFabricBoltRollGroup(0.21, 0.040, shelfBoltMatB);
    shelfRoll2.position.set(2.56, 2.102 + 0.040, -2.21);
    shelfRoll2.rotation.set(Math.PI * 0.5, -0.08, 0.14);
    this.scene.add(shelfRoll2);
    this._addContactAO(this.scene, 2.56, 2.103, -2.21, 0.10, 0.23, 0.08);
  };

  /**
   * Section 5.2.4, 5.3.1 & 6.1.1: 3-Bay Garment Rack (Forged T-Sockets, Brass Finials, Sculpted Saddle Hooks, Zero-Float Suspension)
   * & Worktable Paired-Knot Display Easel (Turned Brass Pegs)
   */
  AtelierGameApp.prototype._buildAccumulationStructures = function () {
    // --- Structure 1: 3-Bay Garment Rack ---
    var rackGroup = new THREE.Group();
    rackGroup.position.set(1.28, 0.0, -0.78);
    rackGroup.rotation.y = -0.52;
    this.scene.add(rackGroup);
    this.rackGroup = rackGroup;

    var railHalfW = 0.96;
    var railH = 1.68;

    // Tapered Lathe Forged-Iron Upright Posts + Forged T-Socket Joint + Turned Brass Finial Ball + Arched Feet & Floor Disc Pads
    var postLathePts = [
      new THREE.Vector2(0.036, 0.055),
      new THREE.Vector2(0.030, 0.085),
      new THREE.Vector2(0.025, 0.160),
      new THREE.Vector2(0.023, 0.820),
      new THREE.Vector2(0.028, 0.850),
      new THREE.Vector2(0.022, 0.880),
      new THREE.Vector2(0.021, railH - 0.045),
      new THREE.Vector2(0.030, railH - 0.035),
      new THREE.Vector2(0.032, railH + 0.035),
      new THREE.Vector2(0.024, railH + 0.042)
    ];
    var postGeo = new THREE.LatheGeometry(postLathePts, 22);

    var finialPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.022, 0.0),
      new THREE.Vector2(0.014, 0.012),
      new THREE.Vector2(0.028, 0.034),
      new THREE.Vector2(0.025, 0.052),
      new THREE.Vector2(0.010, 0.064),
      new THREE.Vector2(0.001, 0.070)
    ];
    var finialGeo = new THREE.LatheGeometry(finialPts, 24);

    var footPadPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.044, 0.0),
      new THREE.Vector2(0.042, 0.012),
      new THREE.Vector2(0.026, 0.024),
      new THREE.Vector2(0.001, 0.026)
    ];
    var footPadGeo = new THREE.LatheGeometry(footPadPts, 20);

    // Forged-iron horizontal T-socket sleeve clasping the brass crossbar at each post head
    var tSleevePts = [
      new THREE.Vector2(0.023, -0.055),
      new THREE.Vector2(0.031, -0.052),
      new THREE.Vector2(0.030, 0.052),
      new THREE.Vector2(0.023, 0.055)
    ];
    var tSleeveGeo = new THREE.LatheGeometry(tSleevePts, 20);
    tSleeveGeo.rotateZ(Math.PI * 0.5);

    var postXs = [-railHalfW, railHalfW];
    for (var pi = 0; pi < 2; pi++) {
      var px = postXs[pi];
      var post = new THREE.Mesh(postGeo, MATERIAL_REGISTRY.mat_dark_iron);
      post.position.set(px, 0, 0);
      post.castShadow = true;
      rackGroup.add(post);

      var tSocket = new THREE.Mesh(tSleeveGeo, MATERIAL_REGISTRY.mat_dark_iron);
      tSocket.position.set(px, railH, 0);
      tSocket.castShadow = true;
      rackGroup.add(tSocket);

      var finial = new THREE.Mesh(finialGeo, MATERIAL_REGISTRY.mat_brushed_brass);
      finial.position.set(px, railH + 0.040, 0);
      finial.castShadow = true;
      rackGroup.add(finial);

      var footCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(px, 0.018, -0.34),
        new THREE.Vector3(px, 0.082, 0.0),
        new THREE.Vector3(px, 0.018, 0.34)
      ]);
      var foot = new THREE.Mesh(new THREE.TubeGeometry(footCurve, 26, 0.021, 12, false), MATERIAL_REGISTRY.mat_dark_iron);
      foot.castShadow = true;
      rackGroup.add(foot);

      [-0.34, 0.34].forEach(function (fz) {
        var pad = new THREE.Mesh(footPadGeo, MATERIAL_REGISTRY.mat_dark_iron);
        pad.position.set(px, 0.0, fz);
        pad.castShadow = true;
        rackGroup.add(pad);
      });

      var footWorld = new THREE.Vector3(px, 0.004, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), -0.52);
      this._addContactAO(this.scene, 1.28 + footWorld.x, 0.004, -0.78 + footWorld.z, 0.46, 0.88, -0.52);
    }

    // Turned-End Solid-Brass Crossbar (LatheGeometry 24 segs, zero raw Cylinder!)
    var barHalf = railHalfW * 1.045;
    var barPts = [
      new THREE.Vector2(0.001, -barHalf - 0.016),
      new THREE.Vector2(0.026, -barHalf - 0.006),
      new THREE.Vector2(0.0215, -barHalf + 0.004),
      new THREE.Vector2(0.0215, barHalf - 0.004),
      new THREE.Vector2(0.026, barHalf + 0.006),
      new THREE.Vector2(0.001, barHalf + 0.016)
    ];
    var barGeo = new THREE.LatheGeometry(barPts, 24);
    barGeo.rotateZ(Math.PI * 0.5);
    var bar = new THREE.Mesh(barGeo, MATERIAL_REGISTRY.mat_brushed_brass);
    bar.position.set(0, railH, 0);
    bar.castShadow = true;
    rackGroup.add(bar);

    // Turned Walnut Bay-Divider Spool Collars (replaces raw TorusGeometry!)
    var divPts = [
      new THREE.Vector2(0.022, -0.022),
      new THREE.Vector2(0.038, -0.016),
      new THREE.Vector2(0.030, 0.0),
      new THREE.Vector2(0.038, 0.016),
      new THREE.Vector2(0.022, 0.022)
    ];
    var divCollarGeo = new THREE.LatheGeometry(divPts, 24);
    divCollarGeo.rotateZ(Math.PI * 0.5);
    var divXs = [-0.32, 0.32];
    for (var di = 0; di < 2; di++) {
      var divCollar = new THREE.Mesh(divCollarGeo, MATERIAL_REGISTRY.mat_wood_furniture);
      divCollar.position.set(divXs[di], railH, 0);
      divCollar.castShadow = true;
      rackGroup.add(divCollar);
    }

    // 9 Sculpted 3D Brass Saddle-Ring Hooks clasping over the y=1.68m crossbar with lower inner bearing rim at exact y = 1.650m!
    // In local saddle coordinates (centered at y = railH = 1.680m):
    // Upper saddle arch wraps r = 0.025m over the r = 0.0215m crossbar; lower closed loop bottom centerline is at dy = -0.0345m
    // with wire radius 0.0045m => inner bottom bearing surface of the brass loop is at railH - 0.0345 + 0.0045 = 1.650m!
    var saddleCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.026, 0.0),
      new THREE.Vector3(0, 0.010, 0.025),
      new THREE.Vector3(0, -0.014, 0.017),
      new THREE.Vector3(0, -0.0345, 0.0),  // bottom of suspension eyelet!
      new THREE.Vector3(0, -0.014, -0.017),
      new THREE.Vector3(0, 0.010, -0.025)
    ], true);
    var saddleGeo = new THREE.TubeGeometry(saddleCurve, 32, 0.0045, 10, true);

    // Note: Do NOT call setColorAt on ringInst so mat_brushed_brass stays shared safely in Three.js r128
    var ringInst = new THREE.InstancedMesh(saddleGeo, MATERIAL_REGISTRY.mat_brushed_brass, TOTAL_CORE_HOODIES);
    ringInst.castShadow = true;
    var dummy = new THREE.Object3D();
    this.rackSlots = [];
    rackGroup.updateMatrixWorld(true);

    var rackRingBottomWorldY = railH - 0.030; // exact 1.650m inner bearing rim!

    for (var bay = 0; bay < 3; bay++) {
      var bayCenter = (bay - 1) * 0.64;
      for (var hIdx = 0; hIdx < 3; hIdx++) {
        var slotIdx = bay * 3 + hIdx;
        var sx = bayCenter + (hIdx - 1) * 0.185;
        dummy.position.set(sx, railH, 0);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        ringInst.setMatrixAt(slotIdx, dummy.matrix);

        // Exact XZ center of the ring (z = 0, no forward 2cm floating offset!)
        var ringCenterWorld = new THREE.Vector3(sx, rackRingBottomWorldY, 0.0);
        rackGroup.localToWorld(ringCenterWorld);

        this.rackSlots.push({
          slotIdx: slotIdx,
          ringBottomWorldY: rackRingBottomWorldY,
          ringWorldXZ: new THREE.Vector2(ringCenterWorld.x, ringCenterWorld.z),
          baseWorldRotY: -0.52 + 0.34
        });
      }
    }
    ringInst.instanceMatrix.needsUpdate = true;
    rackGroup.add(ringInst);

    // --- Structure 2: Foreground Paired-Knot Display Easel on Worktable ---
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

    var boardGrp = new THREE.Group();
    boardGrp.position.set(0, 0.132, 0.012);
    boardGrp.rotation.x = -0.56;

    var woodBack = new THREE.Mesh(makeRoundedSlabGeometry(0.49, 0.24, 0.018, 0.016, 0.004, 0.55, 0.30), MATERIAL_REGISTRY.mat_wood_furniture);
    woodBack.castShadow = true;
    woodBack.receiveShadow = true;
    boardGrp.add(woodBack);

    var linenPanel = new THREE.Mesh(makeRoundedSlabGeometry(0.445, 0.195, 0.006, 0.010, 0.002, 0.45, 0.20), MATERIAL_REGISTRY.mat_navy_linen);
    linenPanel.position.z = 0.010;
    linenPanel.receiveShadow = true;
    boardGrp.add(linenPanel);
    standGroup.add(boardGrp);

    var easelLeg = new THREE.Mesh(makeRoundedSlabGeometry(0.036, 0.20, 0.016, 0.004, 0.002, 0.2, 0.3), MATERIAL_REGISTRY.mat_wood_furniture);
    easelLeg.position.set(0, 0.095, -0.068);
    easelLeg.rotation.x = 0.44;
    easelLeg.castShadow = true;
    standGroup.add(easelLeg);

    // 9 Turned Brass Pegs with collared groove & finial head (LatheGeometry 18 segs, zero raw Cylinder!)
    var pegLathePts = [
      new THREE.Vector2(0.001, -0.016),
      new THREE.Vector2(0.0075, -0.016),
      new THREE.Vector2(0.0052, -0.008),
      new THREE.Vector2(0.0048, 0.010),
      new THREE.Vector2(0.0072, 0.014),
      new THREE.Vector2(0.0058, 0.017),
      new THREE.Vector2(0.001, 0.018)
    ];
    var pegInst = new THREE.InstancedMesh(
      new THREE.LatheGeometry(pegLathePts, 18),
      MATERIAL_REGISTRY.mat_brushed_brass,
      TOTAL_CORE_HOODIES
    );
    this.knotDisplaySlots = [];
    standGroup.updateMatrixWorld(true);

    for (var sCol = 0; sCol < 3; sCol++) {
      for (var sRow = 0; sRow < 3; sRow++) {
        var idx = sCol * 3 + sRow;
        var bx = (sCol - 1) * 0.145;
        var by = (1 - sRow) * 0.056;
        var pegLocal = new THREE.Vector3(bx, by, 0.022);
        pegLocal.applyAxisAngle(new THREE.Vector3(1, 0, 0), -0.56);
        pegLocal.add(boardGrp.position);

        dummy.position.copy(pegLocal);
        dummy.rotation.set(Math.PI * 0.5 - 0.56, 0, 0);
        dummy.updateMatrix();
        pegInst.setMatrixAt(idx, dummy.matrix);

        var charmAnchor = new THREE.Vector3(bx, by, 0.028);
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

  /**
   * Section 5.2.2: Sculpted Paired-Knot Charm (Zero SphereGeometry, Zero CylinderGeometry!)
   * Braided hitch loop over brass peg + folded fabric keeper collar + 2 gently bowed catenary cords
   * + 12-pt 3D overhand knots + 2-groove turned brass aglets + cotton fringe tufts.
   */
  AtelierGameApp.prototype._createPairedKnotCharm = function (palette) {
    var grp = new THREE.Group();
    var mats = getHoodieMaterialSet(palette);

    // 1. Folded braided hitch loop hooking snugly around the brass easel peg (TubeGeometry 20x8, r=0.0036)
    var hitchPts = [
      new THREE.Vector3(-0.0055, -0.006, 0.003),
      new THREE.Vector3(-0.0085, 0.003, -0.002),
      new THREE.Vector3(0.0, 0.010, -0.005),
      new THREE.Vector3(0.0085, 0.003, -0.002),
      new THREE.Vector3(0.0055, -0.006, 0.003)
    ];
    var hitchGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hitchPts), 20, 0.0036, 8, false);
    var hitchMesh = new THREE.Mesh(hitchGeo, MATERIAL_REGISTRY.mat_braided_cord);
    hitchMesh.castShadow = true;
    grp.add(hitchMesh);

    // 2. Folded hoodie-fleece cinch keeper band binding the twin cords (20x8 custom saddle wrap, zero SphereGeometry!)
    var kSegU = 20, kSegV = 8;
    var kPos = [], kUv = [], kCol = [], kIdx = [];
    for (var kv = 0; kv <= kSegV; kv++) {
      var vf = kv / kSegV;
      var ky = lerp(-0.011, -0.001, vf);
      var edgeRoll = Math.sin(vf * Math.PI);
      var rx = 0.0115 + 0.0016 * edgeRoll;
      var rz = 0.0068 + 0.0012 * edgeRoll;
      for (var ku = 0; ku <= kSegU; ku++) {
        var uf = ku / kSegU;
        var ka = uf * Math.PI * 2.0;
        var pinchMid = 1.0 - 0.14 * Math.pow(Math.abs(Math.sin(ka)), 3.0);
        kPos.push(Math.cos(ka) * rx, ky, Math.sin(ka) * rz * pinchMid + 0.003);
        kUv.push(uf, vf * 0.4);
        var kAo = clamp(0.76 + 0.24 * edgeRoll, 0.72, 1.0);
        kCol.push(kAo, kAo, kAo);
      }
    }
    for (var kr = 0; kr < kSegV; kr++) {
      for (var kc = 0; kc < kSegU; kc++) {
        var ka0 = kr * (kSegU + 1) + kc;
        var kb0 = ka0 + 1;
        var kd0 = (kr + 1) * (kSegU + 1) + kc;
        var ke0 = kd0 + 1;
        kIdx.push(ka0, kd0, kb0, kb0, kd0, ke0);
      }
    }
    var keeperGeo = new THREE.BufferGeometry();
    keeperGeo.setAttribute('position', new THREE.Float32BufferAttribute(kPos, 3));
    keeperGeo.setAttribute('uv', new THREE.Float32BufferAttribute(kUv, 2));
    keeperGeo.setAttribute('color', new THREE.Float32BufferAttribute(kCol, 3));
    keeperGeo.setIndex(kIdx);
    keeperGeo.computeVertexNormals();
    var keeperMesh = new THREE.Mesh(keeperGeo, mats.fleece);
    keeperMesh.castShadow = true;
    grp.add(keeperMesh);

    // 3. 12-Point 3D Overhand Knot Geometry
    var miniKnotCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.000, 0.0085, 0.000),
      new THREE.Vector3(0.002, 0.0042, 0.0035),
      new THREE.Vector3(0.0062, 0.000, 0.0046),
      new THREE.Vector3(0.0058, -0.0046, 0.0004),
      new THREE.Vector3(0.0008, -0.0054, -0.0050),
      new THREE.Vector3(-0.0058, -0.0015, -0.0042),
      new THREE.Vector3(-0.0065, 0.0035, 0.0008),
      new THREE.Vector3(-0.0020, 0.0050, 0.0054),
      new THREE.Vector3(0.0027, 0.0015, 0.0023),
      new THREE.Vector3(0.0008, -0.0015, -0.0008),
      new THREE.Vector3(0.000, -0.0050, 0.000),
      new THREE.Vector3(0.000, -0.0082, 0.000)
    ]);
    var miniKnotGeo = new THREE.TubeGeometry(miniKnotCurve, 32, 0.0037, 10, false);

    // 4. 2-Groove Turned Brass Aglet (LatheGeometry 10-pt x 20-seg) + Cotton Fringe Tuft (LatheGeometry 12-seg)
    var miniAgletPts = [
      new THREE.Vector2(0.0016, -0.0155),
      new THREE.Vector2(0.0028, -0.0148),
      new THREE.Vector2(0.0030, -0.0080),
      new THREE.Vector2(0.0025, -0.0068),
      new THREE.Vector2(0.0031, -0.0056),
      new THREE.Vector2(0.0031, -0.0040),
      new THREE.Vector2(0.0025, -0.0028),
      new THREE.Vector2(0.0032, -0.0016),
      new THREE.Vector2(0.0026, 0.000),
      new THREE.Vector2(0.0008, 0.000)
    ];
    var miniAgletGeo = new THREE.LatheGeometry(miniAgletPts, 20);

    var miniTuftPts = [
      new THREE.Vector2(0.0003, -0.0185),
      new THREE.Vector2(0.0023, -0.0178),
      new THREE.Vector2(0.0018, -0.0162),
      new THREE.Vector2(0.0014, -0.0152)
    ];
    var miniTuftGeo = new THREE.LatheGeometry(miniTuftPts, 12);

    [-1, 1].forEach(function (sgn) {
      // Gently splayed gravity-catenary cord (TubeGeometry 16x10, r=0.0038)
      var cordCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sgn * 0.0052, -0.008, 0.0035),
        new THREE.Vector3(sgn * 0.0095, -0.017, 0.0050),
        new THREE.Vector3(sgn * 0.0132, -0.027, 0.0058),
        new THREE.Vector3(sgn * 0.0145, -0.035, 0.0060)
      ]);
      var cordMesh = new THREE.Mesh(new THREE.TubeGeometry(cordCurve, 16, 0.0038, 10, false), MATERIAL_REGISTRY.mat_braided_cord);
      cordMesh.castShadow = true;
      grp.add(cordMesh);

      var tipGrp = new THREE.Group();
      tipGrp.position.set(sgn * 0.0148, -0.041, 0.0060);
      tipGrp.rotation.z = sgn * 0.07;

      var knot = new THREE.Mesh(miniKnotGeo, MATERIAL_REGISTRY.mat_braided_cord);
      knot.castShadow = true;
      tipGrp.add(knot);

      var aglet = new THREE.Mesh(miniAgletGeo, MATERIAL_REGISTRY.mat_brushed_brass);
      aglet.position.y = -0.0072;
      aglet.castShadow = true;
      tipGrp.add(aglet);

      var tuft = new THREE.Mesh(miniTuftGeo, MATERIAL_REGISTRY.mat_braided_cord);
      tuft.position.y = -0.0072;
      tipGrp.add(tuft);

      grp.add(tipGrp);
    });

    return grp;
  };

  /**
   * Section 6.1.2: Normalized Stage-Aware Hook-to-Eyelet Suspension on Foreground Work Stand
   * targetAnchorY = 1.782 - 0.515 * rig.scale (Stage 0: 1.267m, Stage 1: 1.154m, Stage 2: 1.216m)
   */
  AtelierGameApp.prototype._spawnHoodie = function (catalogIdx, isFirst) {
    var palette = HOODIE_CATALOG[catalogIdx % HOODIE_CATALOG.length];
    var rig = new LiveHoodieRig(palette, palette.stage);

    var targetAnchorY = this.workStandBearingY - HOOK_SADDLE_LOCAL_Y * rig.scale;
    this.workStandAnchor.set(this.workStandEyeletPos.x, targetAnchorY, this.workStandEyeletPos.z);

    rig.root.position.copy(this.workStandAnchor);
    if (!isFirst) {
      rig.root.position.x -= 1.35;
      rig.root.position.y += 0.12;
    }
    rig.root.rotation.set(0, 0.14, 0);
    this.scene.add(rig.root);
    this.activeRig = rig;
  };

  /**
   * Section 5.3.1 & 6.1.1: Zero-Float Physical Rack Suspension + Stage/Slot Individual Variation
   */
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

    // Deterministic stage & per-slot variation (effective world scale: Stage 0 = 0.46, Stage 1 = 0.51, Stage 2 = 0.48)
    var baseWorldScale = finishedRig.stageIndex === 1 ? 0.51 : (finishedRig.stageIndex === 2 ? 0.48 : 0.46);
    var slotScaleJitter = (detRand(slotIdx, 809) - 0.5) * 0.016;
    var targetWorldScale = baseWorldScale + slotScaleJitter;
    var finalRootScale = targetWorldScale / finishedRig.scale;

    // Exact hook-to-ring physical engagement: hookSaddleWorldY = endPos.y + 0.515 * rig.scale * finalRootScale === ringBottomWorldY + 0.003
    var exactEndY = rackSlot.ringBottomWorldY - (HOOK_SADDLE_LOCAL_Y * finishedRig.scale * finalRootScale) + 0.003;
    var exactEndPos = new THREE.Vector3(rackSlot.ringWorldXZ.x, exactEndY, rackSlot.ringWorldXZ.y);

    var endRotY = rackSlot.baseWorldRotY + (detRand(slotIdx, 811) - 0.5) * 0.18;
    var endRotX = (detRand(slotIdx, 823) - 0.5) * 0.06;

    this.transitionAnim = {
      rig: finishedRig,
      charm: charm,
      slotIdx: slotIdx,
      startPos: finishedRig.root.position.clone(),
      endPos: exactEndPos,
      startRotY: finishedRig.root.rotation.y,
      endRotY: endRotY,
      startRotX: finishedRig.root.rotation.x,
      endRotX: endRotX,
      startScale: 1.0,
      endScale: finalRootScale,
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
          self.activeRig.physics.strokeHood({ x: 0, y: 0.38 * self.activeRig.scale, z: 0.06 }, strokeMag * 0.65);
        }
        self.audio.playHoodBrush(strokeMag * 12.0);
        self.camState.pullOffsetY = 0.12;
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
      lerp(-0.15, 0.96, rackW) + cs.pullOffsetX * 0.45,
      lerp(1.29, 1.34, rackW) + cs.pullOffsetY * 0.55,
      lerp(0.22, -0.52, rackW)
    );

    var dist = lerp(2.66, 2.30, rackW) + cs.pullZoom;
    var yaw = cs.userYaw + lerp(0.0, -0.28, rackW) + cs.pullOffsetX * 0.16;
    var pitch = cs.userPitch + cs.pullOffsetY * 0.12;

    this._camDesiredPos.set(
      this._camBaseTarget.x + Math.sin(yaw) * Math.cos(pitch) * dist,
      this._camBaseTarget.y + Math.sin(pitch) * dist + 0.11,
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
      tr.rig.root.position.y += Math.sin(u * Math.PI) * 0.20;
      tr.rig.root.rotation.y = lerp(tr.startRotY, tr.endRotY, ease);
      tr.rig.root.rotation.x = lerp(tr.startRotX, tr.endRotX, ease);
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
        hRig.root.rotation.z = Math.sin(this.elapsed * 1.35 + r * 1.1) * 0.011;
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
   * Deterministic Interactive State & Scene Integrity Verification Suite
   * 1. Evaluates 3 concrete pull inputs [0.06, 0.25, 0.56] into 3 distinct exclusive terminal state IDs.
   * 2. Audits live Three.js r128 scene graph for vertexColors attribute completeness, InstancedMesh setColorAt isolation,
   *    and zero-float physical hook-to-eyelet / hook-to-ring suspension alignment.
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

    // Scene-graph r128 audit when live app is mounted
    var sceneAudit = { checkedMeshes: 0, hookEngagementErrorMm: 0 };
    if (root.__hoodieApp && root.__hoodieApp.scene) {
      var app = root.__hoodieApp;
      var instColorMats = new Set();
      var regularMats = new Set();

      app.scene.traverse(function (obj) {
        if (!obj.isMesh) return;
        sceneAudit.checkedMeshes++;
        var mat = obj.material;
        if (mat && mat.vertexColors && (!obj.geometry || !obj.geometry.attributes.color)) {
          throw new Error('Missing geometry color attribute for vertexColors material: ' + (mat.name || 'unnamed'));
        }
        if (obj.isInstancedMesh && obj.instanceColor) {
          instColorMats.add(mat);
        } else if (mat) {
          regularMats.add(mat);
        }
      });

      instColorMats.forEach(function (m) {
        if (regularMats.has(m)) {
          throw new Error('Three.js r128 violation: setColorAt material shared with non-colored mesh: ' + (m.name || 'unnamed'));
        }
      });

      if (app.activeRig) {
        var hookWorldY = app.workStandAnchor.y + HOOK_SADDLE_LOCAL_Y * app.activeRig.scale;
        sceneAudit.hookEngagementErrorMm = Math.abs(hookWorldY - app.workStandBearingY) * 1000.0;
        if (sceneAudit.hookEngagementErrorMm > 2.0) {
          throw new Error('Stand hook floating error > 2mm: ' + sceneAudit.hookEngagementErrorMm);
        }
      }
    }

    return {
      passed: true,
      distinctStateCount: Object.keys(uniqueStates).length,
      registeredMaterials: Object.keys(MATERIAL_REGISTRY),
      sceneAudit: sceneAudit,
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
