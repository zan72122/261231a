/**
 * js/models.js
 * 「けんじゃの たまご」実在建築空間・多素材工芸ディテール・有機自然地形3D造形モジュール
 * - ExtrudeGeometry の正規化ボックス投影UV (applyNormalizedBoxUVs) によりテクスチャ過剰反復を根絶
 * - 色玉5色を「吹きガラス（内部フィラメント・気泡・ファントム結晶＋集光コースティクス）・ラピス鉱石・鍛金古金・半透光翡翠」へ分化
 * - 机上4ゾーン（古木オーク引き出し机・前垂れ付き金襴深紅クロス＆黒粘板岩基準台・実凹6穴スエード玉トレイ・蛇紋岩タマゴ祭壇・古銅受け皿と透明水盤＆真鍮燭台）
 * - 多素材工芸天秤（獣脚青銅台座・黒檀挽物軸・透かしランセット枠・酸化暗色皿内面）と背板アルコーブ付き双翼キュリオ飾り戸棚（3段別造形石座）
 * - 石造観測ロッジア（机高さ窓台・楔形迫石三連アーチ・天井梁・吊りランタン・斜め袖壁錬金棚）→外テラス欄干→下り傾斜の段々谷間と有機3種樹木→遠景3層山稜→夕暮れ空・立体雲層・三日月と星々
 */
(function (global) {
  'use strict';

  var COLOR_PALETTE = {
    red:    { hex: 0xe02848, emissive: 0x6e0b1e, lightHex: 0xff4d6d },
    blue:   { hex: 0x2674eb, emissive: 0x0b2e78, lightHex: 0x5ca0ff },
    yellow: { hex: 0xf2b71d, emissive: 0x7a4f05, lightHex: 0xffd454 },
    green:  { hex: 0x1fc472, emissive: 0x095c31, lightHex: 0x52f2a0 },
    purple: { hex: 0xa93ef0, emissive: 0x471175, lightHex: 0xc97aff }
  };

  function hashSeedInt(strOrNum) {
    if (typeof strOrNum === 'number') return (strOrNum * 2654435761) >>> 0;
    var s = String(strOrNum || '');
    var h = 2166136261 >>> 0;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  function seededUnit(seed, salt) {
    var h = Math.imul((seed ^ Math.imul(salt + 11, 374761393)) >>> 0, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 2246822519);
    h = (h ^ (h >>> 16)) >>> 0;
    return h / 4294967296.0;
  }

  /**
   * ExtrudeGeometry 等のワールド実寸UVをバウンディングボックス基準の正規化ボックス投影UVへ変換
   * - 上下面は [0..scaleU] × [0..scaleV]、側面は長辺スケール基準のアスペクト維持UVを割り当てて斑模様崩壊を防ぐ
   */
  function applyNormalizedBoxUVs(geometry, scaleU, scaleV) {
    geometry.computeBoundingBox();
    geometry.computeVertexNormals();
    var bb = geometry.boundingBox;
    var minX = bb.min.x, minY = bb.min.y, minZ = bb.min.z;
    var spanX = Math.max(0.0001, bb.max.x - minX);
    var spanY = Math.max(0.0001, bb.max.y - minY);
    var spanZ = Math.max(0.0001, bb.max.z - minZ);
    var su = scaleU !== undefined ? scaleU : 1.0;
    var sv = scaleV !== undefined ? scaleV : 1.0;

    var pos = geometry.attributes.position;
    var norm = geometry.attributes.normal;
    var count = pos.count;
    var uvs = new Float32Array(count * 2);

    for (var i = 0; i < count; i++) {
      var x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      var ax = Math.abs(norm.getX(i));
      var ay = Math.abs(norm.getY(i));
      var az = Math.abs(norm.getZ(i));
      var u, v;
      if (ay >= ax && ay >= az) {
        u = ((x - minX) / spanX) * su;
        v = ((z - minZ) / spanZ) * sv;
      } else if (az >= ax) {
        u = ((x - minX) / spanX) * su;
        v = ((y - minY) / Math.max(spanX, spanY)) * su;
      } else {
        u = ((z - minZ) / spanZ) * sv;
        v = ((y - minY) / Math.max(spanZ, spanY)) * sv;
      }
      uvs[i * 2] = u;
      uvs[i * 2 + 1] = v;
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    return geometry;
  }

  function makeRoundedRectShape(w, h, r) {
    var s = new THREE.Shape();
    var hw = w * 0.5;
    var hh = h * 0.5;
    var cr = Math.min(r, hw * 0.45, hh * 0.45);
    s.moveTo(-hw + cr, -hh);
    s.lineTo(hw - cr, -hh);
    s.quadraticCurveTo(hw, -hh, hw, -hh + cr);
    s.lineTo(hw, hh - cr);
    s.quadraticCurveTo(hw, hh, hw - cr, hh);
    s.lineTo(-hw + cr, hh);
    s.quadraticCurveTo(-hw, hh, -hw, hh - cr);
    s.lineTo(-hw, -hh + cr);
    s.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);
    return s;
  }

  function createBeveledSlabGeometry(w, d, thickness, cornerR, bevelSize, scaleU, scaleV, holes) {
    var shape = makeRoundedRectShape(w, d, cornerR || 0.14);
    if (holes && holes.length) {
      for (var i = 0; i < holes.length; i++) shape.holes.push(holes[i]);
    }
    var bSize = bevelSize !== undefined ? bevelSize : 0.032;
    var geo = new THREE.ExtrudeGeometry(shape, {
      depth: thickness,
      bevelEnabled: bSize > 0.0005,
      bevelSegments: 4,
      steps: 1,
      bevelSize: bSize,
      bevelThickness: bSize,
      curveSegments: 18
    });
    geo.rotateX(-Math.PI * 0.5);
    return applyNormalizedBoxUVs(geo, scaleU || 1.0, scaleV || 1.0);
  }

  function setInstanceTransform(instMesh, index, pos, rotEuler, scaleVec) {
    var m = new THREE.Matrix4();
    var q = new THREE.Quaternion();
    if (rotEuler) q.setFromEuler(rotEuler);
    var sc = scaleVec || new THREE.Vector3(1, 1, 1);
    var safeScale = new THREE.Vector3(
      Math.max(0.001, Math.abs(sc.x)),
      Math.max(0.001, Math.abs(sc.y)),
      Math.max(0.001, Math.abs(sc.z))
    );
    m.compose(pos, q, safeScale);
    instMesh.setMatrixAt(index, m);
  }

  function enableShadowProps(mesh, cast, receive) {
    mesh.castShadow = cast !== false;
    mesh.receiveShadow = receive !== false;
    return mesh;
  }

  /**
   * 天然水晶クラスター単結晶ジオメトリ（非対称六角柱面＋斜めカット菱面体頂点）
   */
  function createNaturalQuartzPrismGeometry(baseR, totalLen, seed, doubleTerminated) {
    var s = seed || 1;
    var sides = 6;
    var radii = [];
    for (var i = 0; i < sides; i++) {
      // 天然水晶特有の面幅個体差
      radii.push(baseR * (0.86 + 0.28 * seededUnit(s, i * 7 + 3)));
    }
    var tipLen = totalLen * (0.30 + 0.12 * seededUnit(s, 51));
    var botLen = doubleTerminated ? totalLen * 0.22 : 0.0;
    var shaftBot = -totalLen * 0.35 + botLen;
    var shaftTop = totalLen * 0.65 - tipLen;
    // 頂点のわずかな斜め偏心（菱面体R面・z面の非対称性）
    var apexX = (seededUnit(s, 71) - 0.5) * baseR * 0.36;
    var apexZ = (seededUnit(s, 79) - 0.5) * baseR * 0.36;
    var apexY = totalLen * 0.65;
    var nadirY = -totalLen * 0.35;

    var positions = [];
    var uvs = [];

    function pushTri(ax, ay, az, bx, by, bz, cx, cy, cz, ua, va, ub, vb, uc, vc) {
      positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
      uvs.push(ua, va, ub, vb, uc, vc);
    }

    var botRing = [];
    var topRing = [];
    for (var k = 0; k < sides; k++) {
      var ang = (k / sides) * Math.PI * 2.0 + (seededUnit(s, k + 91) - 0.5) * 0.08;
      var rk = radii[k];
      var taper = 0.88 + 0.08 * seededUnit(s, k + 113);
      // 交互に肩の高さを変えて菱面体カットを作る
      var shoulderOffset = ((k & 1) === 0 ? 0.045 : -0.045) * totalLen + (seededUnit(s, k + 131) - 0.5) * 0.03 * totalLen;
      botRing.push([Math.cos(ang) * rk * 0.94, shaftBot, Math.sin(ang) * rk * 0.94]);
      topRing.push([Math.cos(ang) * rk * taper, shaftTop + shoulderOffset, Math.sin(ang) * rk * taper]);
    }

    for (var f = 0; f < sides; f++) {
      var nf = (f + 1) % sides;
      var b0 = botRing[f], b1 = botRing[nf];
      var t0 = topRing[f], t1 = topRing[nf];
      var u0 = f / sides, u1 = (f + 1) / sides;

      // 柱面（2三角形）
      pushTri(b0[0], b0[1], b0[2], b1[0], b1[1], b1[2], t1[0], t1[1], t1[2], u0, 0.15, u1, 0.15, u1, 0.72);
      pushTri(b0[0], b0[1], b0[2], t1[0], t1[1], t1[2], t0[0], t0[1], t0[2], u0, 0.15, u1, 0.72, u0, 0.72);

      // 頂部菱面体ファセット
      pushTri(t0[0], t0[1], t0[2], t1[0], t1[1], t1[2], apexX, apexY, apexZ, u0, 0.72, u1, 0.72, (u0 + u1) * 0.5, 1.0);

      // 下部終端または底蓋
      if (doubleTerminated) {
        pushTri(b1[0], b1[1], b1[2], b0[0], b0[1], b0[2], -apexX * 0.5, nadirY, -apexZ * 0.5, u1, 0.15, u0, 0.15, (u0 + u1) * 0.5, 0.0);
      } else {
        pushTri(b1[0], b1[1], b1[2], b0[0], b0[1], b0[2], 0, shaftBot, 0, u1, 0.15, u0, 0.15, 0.5, 0.0);
      }
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * 眼下に下り傾斜する谷間地形の高さ関数 getValleyHeight(x, z)
   * テラス直下 z=-11 の y=-1.6m から奥 z=-52 の谷底 y=-9.4m へ自然に下り、アーチ越しに広い夕空を開く
   */
  function getValleyHeight(x, z) {
    var depthT = Math.max(0.0, Math.min(1.3, (-z - 11.0) / 41.0));
    var baseSlope = -1.6 - Math.pow(depthT, 0.88) * 7.8;

    // 2段の石積み段々畑テラス段差
    var terrace1 = 1.0 / (1.0 + Math.exp((z + 18.5 + Math.sin(x * 0.14) * 1.4) * 1.8));
    var terrace2 = 1.0 / (1.0 + Math.exp((z + 29.0 + Math.cos(x * 0.11) * 1.8) * 1.6));
    var terraceStep = -terrace1 * 0.75 - terrace2 * 0.85;

    // 左右両脇がなだらかにせり上がる谷地形＋うねり丘
    var valleyBowl = Math.min(5.2, (x * x) * 0.0028);
    var rolling = Math.sin(x * 0.11 + z * 0.08) * 0.55 + Math.cos(x * 0.23 - z * 0.15) * 0.28;

    return baseSlope + terraceStep + valleyBowl + rolling;
  }

  function createWorldModels(scene, textures) {
    var registry = [];
    function regMat(name, mat, mapDesc) {
      registry.push({ materialName: name, maps: mapDesc });
      return mat;
    }

    // ===== 全マテリアル定義（Sobel法線マップ＋素材別PBRパラメータ＋IBL反射対応） =====
    var mats = {
      stoneFloor: regMat('mat_workshop_stone_floor', new THREE.MeshStandardMaterial({
        map: textures.stoneFloor.map,
        normalMap: textures.stoneFloor.normalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughnessMap: textures.stoneFloor.roughnessMap,
        roughness: 0.88,
        metalness: 0.04,
        envMapIntensity: 0.55
      }), 'stoneFloor(1024x1024): map, normalMap, roughnessMap'),

      agedOakTable: regMat('mat_workbench_aged_oak_planks', new THREE.MeshStandardMaterial({
        map: textures.agedOakPlanks.map,
        normalMap: textures.agedOakPlanks.normalMap,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughnessMap: textures.agedOakPlanks.roughnessMap,
        roughness: 0.72,
        metalness: 0.04,
        envMapIntensity: 0.75
      }), 'agedOakPlanks(1024x1024): map, normalMap, roughnessMap'),

      agedOakTiled: regMat('mat_furniture_aged_oak_wood', new THREE.MeshStandardMaterial({
        color: 0xcab09a,
        map: textures.agedOakPlanks.tiledMap,
        normalMap: textures.agedOakPlanks.tiledNormal,
        normalScale: new THREE.Vector2(0.38, 0.38),
        roughnessMap: textures.agedOakPlanks.tiledRough,
        roughness: 0.68,
        metalness: 0.05,
        envMapIntensity: 0.70
      }), 'agedOakPlanks_tiled(1024x1024): map, normalMap, roughnessMap'),

      crimsonRunner: regMat('mat_crimson_brocade_runner', new THREE.MeshPhysicalMaterial({
        map: textures.crimsonWovenRunner.map,
        normalMap: textures.crimsonWovenRunner.normalMap,
        normalScale: new THREE.Vector2(0.38, 0.38),
        roughnessMap: textures.crimsonWovenRunner.roughnessMap,
        metalnessMap: textures.crimsonWovenRunner.metalnessMap,
        roughness: 0.94,
        metalness: 0.92,
        sheen: new THREE.Color(0x4a101d),
        envMapIntensity: 0.85
      }), 'crimsonWovenRunner(1024x1024 repeat 1,1): map, normalMap, roughnessMap, metalnessMap'),

      velvetCushion: regMat('mat_crimson_velvet_alcove', new THREE.MeshPhysicalMaterial({
        color: 0x6e1526,
        normalMap: textures.crimsonWovenRunner.normalMap,
        normalScale: new THREE.Vector2(0.32, 0.32),
        roughnessMap: textures.ebonizedOakSuede.suede.roughnessMap,
        roughness: 0.93,
        metalness: 0.03,
        sheen: new THREE.Color(0x5c1424),
        envMapIntensity: 0.45
      }), 'crimsonVelvetNap(512x512): normalMap, roughnessMap, sheen'),

      honedSlate: regMat('mat_honed_dark_slate', new THREE.MeshStandardMaterial({
        map: textures.honedDarkSlate.map,
        normalMap: textures.honedDarkSlate.normalMap,
        normalScale: new THREE.Vector2(0.35, 0.35),
        roughnessMap: textures.honedDarkSlate.roughnessMap,
        roughness: 0.48,
        metalness: 0.08,
        envMapIntensity: 0.95
      }), 'honedDarkSlate(512x512): map, normalMap, roughnessMap'),

      ebonizedOak: regMat('mat_ebonized_oak_wood', new THREE.MeshStandardMaterial({
        map: textures.ebonizedOakSuede.wood.map,
        normalMap: textures.ebonizedOakSuede.wood.normalMap,
        normalScale: new THREE.Vector2(0.36, 0.36),
        roughnessMap: textures.ebonizedOakSuede.wood.roughnessMap,
        roughness: 0.48,
        metalness: 0.06,
        envMapIntensity: 0.90
      }), 'ebonizedOakSuede.wood(512x512): map, normalMap, roughnessMap'),

      darkSuede: regMat('mat_tray_dark_suede_lining', new THREE.MeshStandardMaterial({
        map: textures.ebonizedOakSuede.suede.map,
        normalMap: textures.ebonizedOakSuede.suede.normalMap,
        normalScale: new THREE.Vector2(0.42, 0.42),
        roughnessMap: textures.ebonizedOakSuede.suede.roughnessMap,
        roughness: 0.94,
        metalness: 0.02,
        envMapIntensity: 0.30
      }), 'ebonizedOakSuede.suede(512x512): map, normalMap, roughnessMap'),

      serpentineMarble: regMat('mat_serpentine_marble_altar', new THREE.MeshPhysicalMaterial({
        map: textures.serpentineMarble.map,
        normalMap: textures.serpentineMarble.normalMap,
        normalScale: new THREE.Vector2(0.22, 0.22),
        roughnessMap: textures.serpentineMarble.roughnessMap,
        roughness: 0.20,
        metalness: 0.04,
        clearcoat: 0.55,
        clearcoatRoughness: 0.14,
        reflectivity: 0.82,
        envMapIntensity: 1.35
      }), 'serpentineMarble(512x512): map, normalMap, roughnessMap'),

      agedCopper: regMat('mat_aged_copper_tray', new THREE.MeshStandardMaterial({
        map: textures.agedCopperTray.map,
        normalMap: textures.agedCopperTray.normalMap,
        normalScale: new THREE.Vector2(0.38, 0.38),
        roughnessMap: textures.agedCopperTray.roughnessMap,
        roughness: 0.44,
        metalness: 0.86,
        envMapIntensity: 1.35
      }), 'agedCopperTray(512x512): map, normalMap, roughnessMap'),

      patinatedBronze: regMat('mat_patinated_cast_bronze', new THREE.MeshStandardMaterial({
        map: textures.patinatedCastBronze.map,
        normalMap: textures.patinatedCastBronze.normalMap,
        normalScale: new THREE.Vector2(0.36, 0.36),
        roughnessMap: textures.patinatedCastBronze.roughnessMap,
        roughness: 0.54,
        metalness: 0.82,
        envMapIntensity: 1.25
      }), 'patinatedCastBronze(512x512): map, normalMap, roughnessMap'),

      oxidizedPanInner: regMat('mat_scale_pan_oxidized_interior', new THREE.MeshStandardMaterial({
        color: 0x8f7a5e,
        map: textures.patinatedCastBronze.map,
        normalMap: textures.patinatedCastBronze.normalMap,
        normalScale: new THREE.Vector2(0.32, 0.32),
        roughnessMap: textures.patinatedCastBronze.roughnessMap,
        roughness: 0.62,
        metalness: 0.72,
        envMapIntensity: 0.85
      }), 'patinatedCastBronze_darkened(512x512): map, normalMap, roughnessMap'),

      burnishedBrass: regMat('mat_burnished_lathe_brass', new THREE.MeshStandardMaterial({
        map: textures.burnishedBrass.map,
        normalMap: textures.burnishedBrass.normalMap,
        normalScale: new THREE.Vector2(0.18, 0.18),
        roughnessMap: textures.burnishedBrass.roughnessMap,
        roughness: 0.24,
        metalness: 0.92,
        envMapIntensity: 1.65
      }), 'burnishedBrass(512x512): map, normalMap, roughnessMap'),

      chainBrassInstanced: regMat('mat_scale_chain_patina_brass', new THREE.MeshStandardMaterial({
        map: textures.burnishedBrass.map,
        normalMap: textures.burnishedBrass.normalMap,
        normalScale: new THREE.Vector2(0.20, 0.20),
        roughnessMap: textures.burnishedBrass.roughnessMap,
        roughness: 0.30,
        metalness: 0.88,
        envMapIntensity: 1.45
      }), 'burnishedBrass_instanced(512x512): map, normalMap, roughnessMap + instanceColor'),

      forgedIron: regMat('mat_forged_black_iron', new THREE.MeshStandardMaterial({
        map: textures.forgedBlackIron.map,
        normalMap: textures.forgedBlackIron.normalMap,
        normalScale: new THREE.Vector2(0.40, 0.40),
        roughnessMap: textures.forgedBlackIron.roughnessMap,
        roughness: 0.66,
        metalness: 0.78,
        envMapIntensity: 0.95
      }), 'forgedBlackIron(512x512): map, normalMap, roughnessMap'),

      weatheredLimestone: regMat('mat_loggia_weathered_limestone', new THREE.MeshStandardMaterial({
        map: textures.weatheredLimestone.map,
        normalMap: textures.weatheredLimestone.normalMap,
        normalScale: new THREE.Vector2(0.65, 0.65),
        roughnessMap: textures.weatheredLimestone.roughnessMap,
        roughness: 0.90,
        metalness: 0.03,
        envMapIntensity: 0.45
      }), 'weatheredLimestone(1024x1024): map, normalMap, roughnessMap'),

      limestoneBlockInst: regMat('mat_arch_voussoir_limestone', new THREE.MeshStandardMaterial({
        map: textures.weatheredLimestone.singleMap,
        normalMap: textures.weatheredLimestone.singleNormal,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughnessMap: textures.weatheredLimestone.singleRough,
        roughness: 0.88,
        metalness: 0.03,
        envMapIntensity: 0.48
      }), 'weatheredLimestone_single(1024x1024): map, normalMap, roughnessMap + instanceColor'),

      eggShell: regMat('mat_philosopher_egg_shell', new THREE.MeshStandardMaterial({
        color: 0xfff8ec,
        map: textures.calcifiedEggShell.map,
        normalMap: textures.calcifiedEggShell.normalMap,
        normalScale: new THREE.Vector2(0.38, 0.38),
        roughnessMap: textures.calcifiedEggShell.roughnessMap,
        metalnessMap: textures.calcifiedEggShell.metalnessMap,
        roughness: 0.52,
        metalness: 0.88,
        emissive: 0x180e06,
        emissiveIntensity: 0.08,
        envMapIntensity: 1.15
      }), 'calcifiedEggShell(1024x1024): map, normalMap, roughnessMap, metalnessMap'),

      waterSurface: regMat('mat_basin_refractive_water', new THREE.MeshPhysicalMaterial({
        color: 0xdff4f8,
        normalMap: textures.waterNormalAndBed.waterNormal,
        normalScale: new THREE.Vector2(0.22, 0.22),
        roughness: 0.04,
        metalness: 0.0,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        ior: 1.333,
        reflectivity: 0.95,
        envMapIntensity: 2.2,
        transparent: true,
        opacity: 0.36,
        depthWrite: false
      }), 'waterNormalAndBed.waterNormal(512x512): normalMap + IBL physical water'),

      wetStoneBed: regMat('mat_basin_submerged_stone_bed', new THREE.MeshStandardMaterial({
        map: textures.waterNormalAndBed.wetStoneBed.map,
        normalMap: textures.waterNormalAndBed.wetStoneBed.normalMap,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughnessMap: textures.waterNormalAndBed.wetStoneBed.roughnessMap,
        roughness: 0.32,
        metalness: 0.08,
        envMapIntensity: 0.85
      }), 'waterNormalAndBed.wetStoneBed(512x512): map, normalMap, roughnessMap'),

      hourglassGlass: regMat('mat_blown_clear_glass', new THREE.MeshPhysicalMaterial({
        color: 0xeef7ff,
        normalMap: textures.orbSets.red.normalMap,
        normalScale: new THREE.Vector2(0.03, 0.03),
        roughness: 0.05,
        metalness: 0.0,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        ior: 1.52,
        reflectivity: 0.95,
        envMapIntensity: 2.0,
        transparent: true,
        opacity: 0.32,
        depthWrite: false
      }), 'blownClearGlass(512x512): normalMap + IBL clearcoat glass'),

      goldenSand: regMat('mat_hourglass_golden_sand', new THREE.MeshStandardMaterial({
        color: 0xe8bd64,
        map: textures.patinatedCastBronze.map,
        normalMap: textures.patinatedCastBronze.normalMap,
        normalScale: new THREE.Vector2(0.28, 0.28),
        roughness: 0.58,
        metalness: 0.32,
        envMapIntensity: 0.90
      }), 'goldenSand(512x512): map, normalMap'),

      parchment: regMat('mat_alchemy_parchment_scroll', new THREE.MeshStandardMaterial({
        map: textures.parchmentAndWax.map,
        normalMap: textures.parchmentAndWax.normalMap,
        normalScale: new THREE.Vector2(0.24, 0.24),
        roughnessMap: textures.parchmentAndWax.roughnessMap,
        roughness: 0.78,
        metalness: 0.02,
        side: THREE.DoubleSide
      }), 'parchmentAndWax(512x512): map, normalMap, roughnessMap'),

      beeswax: regMat('mat_beeswax_candle', new THREE.MeshPhysicalMaterial({
        color: 0xf3e2be,
        map: textures.parchmentAndWax.map,
        normalMap: textures.parchmentAndWax.normalMap,
        normalScale: new THREE.Vector2(0.14, 0.14),
        roughness: 0.38,
        metalness: 0.0,
        clearcoat: 0.28,
        clearcoatRoughness: 0.35,
        emissive: 0x3b1b05,
        emissiveIntensity: 0.24
      }), 'parchmentAndWax(512x512): beeswax subsurface warm sheen'),

      valleyTerrain: regMat('mat_valley_terraced_hills', new THREE.MeshStandardMaterial({
        map: textures.barkAndFoliage.terrain.map,
        normalMap: textures.barkAndFoliage.terrain.normalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughnessMap: textures.barkAndFoliage.terrain.roughnessMap,
        vertexColors: true,
        roughness: 0.92,
        metalness: 0.02,
        envMapIntensity: 0.35
      }), 'barkAndFoliage.terrain(512x512): map, normalMap, roughnessMap + vertexColors'),

      treeBark: regMat('mat_mediterranean_tree_bark', new THREE.MeshStandardMaterial({
        map: textures.barkAndFoliage.bark.map,
        normalMap: textures.barkAndFoliage.bark.normalMap,
        normalScale: new THREE.Vector2(0.60, 0.60),
        roughnessMap: textures.barkAndFoliage.bark.roughnessMap,
        roughness: 0.88,
        metalness: 0.02,
        envMapIntensity: 0.30
      }), 'barkAndFoliage.bark(512x512): map, normalMap, roughnessMap'),

      cypressFoliageInst: regMat('mat_cypress_foliage_clusters', new THREE.MeshStandardMaterial({
        map: textures.barkAndFoliage.foliage.map,
        normalMap: textures.barkAndFoliage.foliage.normalMap,
        normalScale: new THREE.Vector2(0.52, 0.52),
        roughnessMap: textures.barkAndFoliage.foliage.roughnessMap,
        roughness: 0.84,
        metalness: 0.03,
        envMapIntensity: 0.38
      }), 'barkAndFoliage.foliage(512x512): map, normalMap, roughnessMap + instanceColor'),

      oliveFoliageInst: regMat('mat_olive_foliage_clusters', new THREE.MeshStandardMaterial({
        map: textures.barkAndFoliage.foliage.map,
        normalMap: textures.barkAndFoliage.foliage.normalMap,
        normalScale: new THREE.Vector2(0.48, 0.48),
        roughnessMap: textures.barkAndFoliage.foliage.roughnessMap,
        roughness: 0.82,
        metalness: 0.03,
        envMapIntensity: 0.40
      }), 'barkAndFoliage.foliage_olive(512x512): map, normalMap, roughnessMap + instanceColor'),

      alignmentJewel: regMat('mat_level_alignment_jewel', new THREE.MeshPhysicalMaterial({
        color: 0xfff8ea,
        map: textures.crystalStone.map,
        normalMap: textures.crystalStone.normalMap,
        normalScale: new THREE.Vector2(0.18, 0.18),
        roughnessMap: textures.crystalStone.roughnessMap,
        roughness: 0.12,
        metalness: 0.08,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
        envMapIntensity: 1.6,
        emissive: 0x2b2218,
        emissiveIntensity: 0.22
      }), 'crystalStone(512x512): map, normalMap, roughnessMap'),

      contactAO: regMat('mat_contact_ao_shadow', new THREE.MeshBasicMaterial({
        map: textures.contactAO,
        transparent: true,
        opacity: 0.82,
        depthWrite: false
      }), 'contactAO(256x256): radial soft contact occlusion'),

      cloudVeil: regMat('mat_twilight_cloud_veil', new THREE.MeshBasicMaterial({
        map: textures.twilightCloudVeil,
        transparent: true,
        opacity: 0.90,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false
      }), 'twilightCloudVeil(1024x512): FBM underlit twilight cloud layer'),

      orbMaterials: {},
      orbAbsorptionMaterials: {},
      orbCoreMaterials: {},
      crystalMaterials: {},
      causticDecalMaterials: {}
    };

    // 互換エイリアス（既存コード参照の安全性保証）
    mats.walnutWood = mats.agedOakTable;
    mats.darkWalnutShelf = mats.agedOakTiled;
    mats.hammeredBrass = mats.patinatedBronze;
    mats.brightGoldBrass = mats.burnishedBrass;
    mats.velvetCloth = mats.crimsonRunner;
    mats.masonryWall = mats.weatheredLimestone;

    // ===== 色玉5色の実在異素材マテリアル定義（常時 emissive = 0x000000） =====
    // 1. red: 深紅吹きガラス
    mats.orbMaterials.red = regMat('mat_orb_ruby_blown_glass', new THREE.MeshPhysicalMaterial({
      color: 0xff3658,
      map: textures.orbSets.red.map,
      normalMap: textures.orbSets.red.normalMap,
      normalScale: new THREE.Vector2(0.04, 0.04),
      roughnessMap: textures.orbSets.red.roughnessMap,
      roughness: 0.06,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      ior: 1.54,
      reflectivity: 0.95,
      envMapIntensity: 2.15,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
      emissive: 0x000000,
      emissiveIntensity: 0.0
    }), 'orbSets.red(512x512): blown glass map, normalMap, roughnessMap + clearcoat IBL');

    mats.orbAbsorptionMaterials.red = new THREE.MeshStandardMaterial({
      color: 0x5c0716,
      roughness: 0.14,
      metalness: 0.0,
      side: THREE.BackSide,
      transparent: true,
      opacity: 0.34,
      depthWrite: false
    });

    // 2. blue: 研磨ラピスラズリ鉱石（不透明鉱物＋パイライト金粉 metalnessMap）
    mats.orbMaterials.blue = regMat('mat_orb_polished_lapis_stone', new THREE.MeshStandardMaterial({
      map: textures.orbSets.blue.map,
      normalMap: textures.orbSets.blue.normalMap,
      normalScale: new THREE.Vector2(0.16, 0.16),
      roughnessMap: textures.orbSets.blue.roughnessMap,
      metalnessMap: textures.orbSets.blue.metalnessMap,
      roughness: 0.48,
      metalness: 0.96,
      envMapIntensity: 1.15,
      emissive: 0x000000,
      emissiveIntensity: 0.0
    }), 'orbSets.blue(512x512): 3D spherical lapis map, normalMap, roughnessMap, metalnessMap');

    // 3. yellow: 鍛金古金・オーリカルクム金属球
    mats.orbMaterials.yellow = regMat('mat_orb_burnished_antique_gold', new THREE.MeshStandardMaterial({
      map: textures.orbSets.yellow.map,
      normalMap: textures.orbSets.yellow.normalMap,
      normalScale: new THREE.Vector2(0.22, 0.22),
      roughnessMap: textures.orbSets.yellow.roughnessMap,
      roughness: 0.24,
      metalness: 0.94,
      envMapIntensity: 1.75,
      emissive: 0x000000,
      emissiveIntensity: 0.0
    }), 'orbSets.yellow(512x512): hammered gold map, normalMap, roughnessMap');

    // 4. green: 半透光翡翠・ジェダイト玉
    mats.orbMaterials.green = regMat('mat_orb_translucent_emerald_jade', new THREE.MeshPhysicalMaterial({
      map: textures.orbSets.green.map,
      normalMap: textures.orbSets.green.normalMap,
      normalScale: new THREE.Vector2(0.08, 0.08),
      roughnessMap: textures.orbSets.green.roughnessMap,
      roughness: 0.24,
      metalness: 0.02,
      clearcoat: 0.45,
      clearcoatRoughness: 0.22,
      reflectivity: 0.75,
      envMapIntensity: 1.32,
      transparent: true,
      opacity: 0.88,
      emissive: 0x000000,
      emissiveIntensity: 0.0
    }), 'orbSets.green(512x512): emerald jade map, normalMap, roughnessMap + waxy clearcoat');

    // 5. purple: 紫水晶クリスタルガラス玉
    mats.orbMaterials.purple = regMat('mat_orb_amethyst_crystal_glass', new THREE.MeshPhysicalMaterial({
      color: 0xb968ff,
      map: textures.orbSets.purple.map,
      normalMap: textures.orbSets.purple.normalMap,
      normalScale: new THREE.Vector2(0.05, 0.05),
      roughnessMap: textures.orbSets.purple.roughnessMap,
      roughness: 0.06,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      ior: 1.54,
      reflectivity: 0.95,
      envMapIntensity: 2.15,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
      emissive: 0x000000,
      emissiveIntensity: 0.0
    }), 'orbSets.purple(512x512): amethyst phantom map, normalMap, roughnessMap + clearcoat IBL');

    mats.orbAbsorptionMaterials.purple = new THREE.MeshStandardMaterial({
      color: 0x2e084d,
      roughness: 0.14,
      metalness: 0.0,
      side: THREE.BackSide,
      transparent: true,
      opacity: 0.34,
      depthWrite: false
    });

    var colorKeys = ['red', 'blue', 'yellow', 'green', 'purple'];
    for (var ci = 0; ci < colorKeys.length; ci++) {
      var ck = colorKeys[ci];
      var pal = COLOR_PALETTE[ck];

      // パーティクル・エッセンス雫用発光コアマテリアル
      mats.orbCoreMaterials[ck] = regMat('mat_orb_inner_core_' + ck, new THREE.MeshStandardMaterial({
        color: pal.lightHex,
        map: textures.crystalStone.map,
        roughnessMap: textures.crystalStone.roughnessMap,
        roughness: 0.18,
        metalness: 0.12,
        emissive: pal.hex,
        emissiveIntensity: 0.85
      }), 'crystalStone(512x512): map, roughnessMap + emissive');

      // けんじゃの石＆タマゴ結晶冠用の透光Physicalクリスタルマテリアル
      mats.crystalMaterials[ck] = regMat('mat_philosopher_stone_' + ck, new THREE.MeshPhysicalMaterial({
        color: pal.lightHex,
        map: textures.crystalStone.map,
        normalMap: textures.crystalStone.normalMap,
        normalScale: new THREE.Vector2(0.28, 0.28),
        roughnessMap: textures.crystalStone.roughnessMap,
        roughness: 0.10,
        metalness: 0.08,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
        ior: 1.58,
        reflectivity: 0.92,
        envMapIntensity: 1.85,
        transparent: true,
        opacity: 0.88,
        emissive: pal.emissive,
        emissiveIntensity: 0.42
      }), 'crystalStone(512x512): map, normalMap, roughnessMap + translucent crystal IBL');
    }

    var causticKeys = ['red', 'purple', 'green'];
    for (var cki = 0; cki < causticKeys.length; cki++) {
      var kC = causticKeys[cki];
      mats.causticDecalMaterials[kC] = regMat('mat_orb_caustic_shadow_' + kC, new THREE.MeshBasicMaterial({
        map: textures.causticShadows[kC],
        transparent: true,
        opacity: 0.92,
        depthWrite: false
      }), 'causticShadows.' + kC + '(256x256): contact shadow + refracted caustic spot');
    }

    global.MATERIAL_MAP_REGISTRY = registry;

    function makeContactAODisc(radiusX, radiusZ, yPos, opacity, customMat) {
      var geo = new THREE.PlaneGeometry(radiusX * 2.0, radiusZ * 2.0);
      geo.rotateX(-Math.PI * 0.5);
      var m = customMat || mats.contactAO;
      if (!customMat && opacity !== undefined && Math.abs(opacity - 0.82) > 0.01) {
        m = mats.contactAO.clone();
        m.opacity = opacity;
      }
      var mesh = new THREE.Mesh(geo, m);
      mesh.position.y = yPos;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.renderOrder = 1;
      return mesh;
    }

    // =========================================================================
    // LAYER 5: 豊かな夕暮れ空ドーム・立体雲層・三日月と宵の星 (R = 92)
    // =========================================================================
    var skyGeo = new THREE.SphereGeometry(92, 64, 40);
    var skyPos = skyGeo.attributes.position;
    var skyColors = new Float32Array(skyPos.count * 3);
    var cZenith = new THREE.Color(0x0a0d1e);
    var cUpper = new THREE.Color(0x1b1936);
    var cViolet = new THREE.Color(0x36264a);
    var cHorizonCool = new THREE.Color(0x593954);
    var cSunsetCore = new THREE.Color(0xe07b42);
    var cSunsetCrimson = new THREE.Color(0x9e3d48);
    var cNadir = new THREE.Color(0x110e18);
    // 丘の上の観測ロッジアから眼下の谷を見渡す光学地平線オフセット (ny = -0.065 が遠景山稜線)
    var sunDir = new THREE.Vector3(-0.56, -0.02, -0.828).normalize();
    var tmpCol = new THREE.Color();
    var vDir = new THREE.Vector3();

    for (var vi = 0; vi < skyPos.count; vi++) {
      vDir.set(skyPos.getX(vi), skyPos.getY(vi), skyPos.getZ(vi)).normalize();
      var ny = vDir.y + 0.065;
      var sunAlign = Math.max(0.0, vDir.dot(sunDir));

      if (ny >= 0.0) {
        if (ny < 0.055) {
          tmpCol.copy(cHorizonCool).lerp(cViolet, ny / 0.055);
        } else if (ny < 0.14) {
          tmpCol.copy(cViolet).lerp(cUpper, (ny - 0.055) / 0.085);
        } else {
          tmpCol.copy(cUpper).lerp(cZenith, Math.min(1.0, (ny - 0.14) / 0.32));
        }
        // 西側（左奥 x<0, z<0）地平線方位の夕陽残照グロー（アーチ開口の空に豊かな多段グラデーションを描く）
        var horizonBand = Math.exp(-ny * 13.5);
        var azGlow = Math.pow(sunAlign, 2.4) * horizonBand;
        var wideGlow = Math.pow(sunAlign, 1.25) * Math.exp(-ny * 7.5) * 0.54;
        tmpCol.lerp(cSunsetCrimson, Math.min(0.78, wideGlow));
        tmpCol.lerp(cSunsetCore, Math.min(0.90, azGlow * 0.96));
      } else {
        tmpCol.copy(cHorizonCool).lerp(cSunsetCrimson, Math.pow(sunAlign, 2.0) * 0.55);
        tmpCol.lerp(cNadir, Math.min(1.0, -ny * 5.0));
      }
      skyColors[vi * 3] = tmpCol.r;
      skyColors[vi * 3 + 1] = tmpCol.g;
      skyColors[vi * 3 + 2] = tmpCol.b;
    }
    skyGeo.setAttribute('color', new THREE.BufferAttribute(skyColors, 3));
    var skyMat = regMat('mat_gradient_twilight_skydome', new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false
    }), 'vertexColors(multi-stop twilight + western sunset azimuthal glow)');
    var skyDome = new THREE.Mesh(skyGeo, skyMat);
    skyDome.renderOrder = -10;
    scene.add(skyDome);

    // 立体夕暮れ雲レイヤードーム (R = 76)
    var cloudDomeGeo = new THREE.SphereGeometry(76, 48, 28, 0, Math.PI * 2.0, 0, Math.PI * 0.57);
    var cloudDome = new THREE.Mesh(cloudDomeGeo, mats.cloudVeil);
    cloudDome.position.y = -4.2;
    cloudDome.rotation.y = -0.35;
    cloudDome.renderOrder = -8;
    scene.add(cloudDome);

    // 三日月メッシュ（中央〜右アーチ越しの上空にシャープに輝く）
    var moonGroup = new THREE.Group();
    moonGroup.position.set(4.1, -0.15, -66.0);
    moonGroup.lookAt(0, 1.5, 8.0);
    var crescentShape = new THREE.Shape();
    var moonR = 1.28;
    crescentShape.absarc(0, 0, moonR, -Math.PI * 0.72, Math.PI * 0.72, false);
    var innerArcPts = [];
    for (var mi = 24; mi >= 0; mi--) {
      var ma = -Math.PI * 0.72 + (mi / 24) * Math.PI * 1.44;
      innerArcPts.push(new THREE.Vector2(0.54 + Math.cos(ma) * (moonR * 0.88), Math.sin(ma) * (moonR * 0.88)));
    }
    for (var mp = 0; mp < innerArcPts.length; mp++) {
      crescentShape.lineTo(innerArcPts[mp].x, innerArcPts[mp].y);
    }
    var moonMat = regMat('mat_crescent_moon_luminescence', new THREE.MeshBasicMaterial({
      color: 0xfff3d6,
      fog: false
    }), 'procedural crescent moon luminescence');
    var crescentGeo = applyNormalizedBoxUVs(new THREE.ShapeGeometry(crescentShape, 24), 1.0, 1.0);
    var crescentMesh = new THREE.Mesh(crescentGeo, moonMat);
    crescentMesh.rotation.z = -0.45;
    moonGroup.add(crescentMesh);

    var moonHaloMat = new THREE.SpriteMaterial({
      map: textures.starGlow,
      color: 0xffe6ba,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      fog: false
    });
    var moonHalo = new THREE.Sprite(moonHaloMat);
    moonHalo.scale.set(7.5, 7.5, 1.0);
    moonGroup.add(moonHalo);
    scene.add(moonGroup);

    // 一番星と宵の星々 (48個, 天頂〜中空)
    var starCount = 48;
    var starPositions = new Float32Array(starCount * 3);
    for (var sti = 0; sti < starCount; sti++) {
      var stAz = -Math.PI * 0.92 + seededUnit(sti + 10, 1) * Math.PI * 0.84;
      var stEl = -0.005 + seededUnit(sti + 10, 2) * 0.42;
      var stR = 84.0;
      starPositions[sti * 3] = Math.cos(stAz) * Math.cos(stEl) * stR;
      starPositions[sti * 3 + 1] = Math.sin(stEl) * stR;
      starPositions[sti * 3 + 2] = Math.sin(stAz) * Math.cos(stEl) * stR;
    }
    var starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    var starMat = regMat('mat_evening_stars_points', new THREE.PointsMaterial({
      map: textures.starGlow,
      color: 0xfff6e5,
      size: 0.95,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      fog: false
    }), 'starGlow(128x128): radial evening star sprite');
    var starPoints = new THREE.Points(starGeo, starMat);
    scene.add(starPoints);

    // =========================================================================
    // LAYER 4 & 3: 遠景3層山並みシルエット ＋ 下り傾斜の段々丘陵・有機的3種樹木
    // =========================================================================
    var outdoorGroup = new THREE.Group();

    // 遠景3層の山稜シルエット (z = -58, -70, -82、空気遠近の宵靄グラデーション)
    var ridgeSpecs = [
      { z: -58, width: 145, baseY: -13.5, peakBase: -7.4, amp: 1.9, color: 0x201e34, seed: 11 },
      { z: -70, width: 170, baseY: -13.5, peakBase: -6.1, amp: 2.3, color: 0x2b2443, seed: 23 },
      { z: -82, width: 196, baseY: -13.5, peakBase: -4.9, amp: 2.7, color: 0x3a2e4e, seed: 37 }
    ];
    for (var rgi = 0; rgi < ridgeSpecs.length; rgi++) {
      var rs = ridgeSpecs[rgi];
      var rShape = new THREE.Shape();
      var halfW = rs.width * 0.5;
      rShape.moveTo(-halfW, rs.baseY);
      var segsR = 64;
      for (var rsi = 0; rsi <= segsR; rsi++) {
        var fracR = rsi / segsR;
        var rx = -halfW + fracR * rs.width;
        var h1 = Math.sin(fracR * 13.0 + rs.seed) * 0.55 + Math.cos(fracR * 29.0 + rs.seed * 1.7) * 0.28;
        var h2 = Math.abs(Math.sin(fracR * 6.5 + rs.seed * 0.6)) * 0.75;
        // 中央谷間がやや開けて空と三日月を見せる山並み構成
        var valleyDip = 1.0 - 0.38 * Math.exp(-(rx * rx) / 520.0);
        var ry = rs.peakBase + (h1 + h2) * rs.amp * valleyDip;
        rShape.lineTo(rx, ry);
      }
      rShape.lineTo(halfW, rs.baseY);
      rShape.closePath();
      var rGeo = applyNormalizedBoxUVs(new THREE.ShapeGeometry(rShape), 1.0, 1.0);
      var rp = rGeo.attributes.position;
      var rc = new Float32Array(rp.count * 3);
      var cTop = new THREE.Color(rs.color);
      var cBase = new THREE.Color(0x161322).lerp(cTop, 0.35);
      for (var rvi2 = 0; rvi2 < rp.count; rvi2++) {
        var ht = Math.max(0.0, Math.min(1.0, (rp.getY(rvi2) - rs.baseY) / 12.0));
        tmpCol.copy(cBase).lerp(cTop, Math.sqrt(ht));
        rc[rvi2 * 3] = tmpCol.r;
        rc[rvi2 * 3 + 1] = tmpCol.g;
        rc[rvi2 * 3 + 2] = tmpCol.b;
      }
      rGeo.setAttribute('color', new THREE.BufferAttribute(rc, 3));
      var rMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
      var ridgeMesh = new THREE.Mesh(rGeo, rMat);
      ridgeMesh.position.z = rs.z;
      ridgeMesh.castShadow = false;
      ridgeMesh.receiveShadow = false;
      outdoorGroup.add(ridgeMesh);
    }

    // 下り傾斜の谷間地形 (PlaneGeometry(130, 72, 72, 48))
    var valleyGeo = new THREE.PlaneGeometry(130, 72, 72, 48);
    valleyGeo.rotateX(-Math.PI * 0.5);
    // z = -9.5..-81.5 に配置
    valleyGeo.translate(0, 0, -45.5);
    var vPos = valleyGeo.attributes.position;
    var vCols = new Float32Array(vPos.count * 3);
    var cGrassDark = new THREE.Color(0x3a4a34);
    var cGrassOlive = new THREE.Color(0x616c49);
    var cPathStone = new THREE.Color(0x7c7060);
    var cDeepHaze = new THREE.Color(0x28263b);

    for (var tvi = 0; tvi < vPos.count; tvi++) {
      var vx = vPos.getX(tvi);
      var vz = vPos.getZ(tvi);
      var vy = getValleyHeight(vx, vz);

      // 蛇行する石の小径のわずかな窪みと石色ブレンド
      var pathCenterX = Math.sin((vz + 10.0) * 0.11) * 4.2 - 1.2;
      var distPath = Math.abs(vx - pathCenterX);
      var pathMask = distPath < 1.35 ? (1.0 - distPath / 1.35) : 0.0;
      vy -= pathMask * 0.12;
      vPos.setY(tvi, vy);

      var ridgeFactor = Math.min(1.0, Math.max(0.0, (Math.sin(vx * 0.14 - vz * 0.12) + 1.0) * 0.5));
      tmpCol.copy(cGrassDark).lerp(cGrassOlive, ridgeFactor);
      if (pathMask > 0.05) {
        tmpCol.lerp(cPathStone, pathMask * 0.85);
      }
      var distFade = Math.min(0.75, Math.max(0.0, (-vz - 18.0) / 52.0));
      tmpCol.lerp(cDeepHaze, distFade);

      vCols[tvi * 3] = tmpCol.r;
      vCols[tvi * 3 + 1] = tmpCol.g;
      vCols[tvi * 3 + 2] = tmpCol.b;
    }
    valleyGeo.setAttribute('color', new THREE.BufferAttribute(vCols, 3));
    valleyGeo.computeVertexNormals();
    var valleyMesh = enableShadowProps(new THREE.Mesh(valleyGeo, mats.valleyTerrain), false, true);
    outdoorGroup.add(valleyMesh);

    // 段々畑の石積み擁壁2段（地形に沿って緩やかに湾曲）
    var terraceZs = [-18.5, -29.0];
    for (var twi = 0; twi < terraceZs.length; twi++) {
      var baseTz = terraceZs[twi];
      var wallPts = [];
      for (var wpi = 0; wpi <= 16; wpi++) {
        var wx = -24.0 + (wpi / 16) * 48.0;
        var wz = baseTz - (twi === 0 ? Math.sin(wx * 0.14) * 1.4 : Math.cos(wx * 0.11) * 1.8);
        var wy = getValleyHeight(wx, wz + 0.6) - 0.25;
        wallPts.push(new THREE.Vector3(wx, wy, wz));
      }
      var wallCurve = new THREE.CatmullRomCurve3(wallPts);
      var retainMesh = enableShadowProps(
        new THREE.Mesh(new THREE.TubeGeometry(wallCurve, 44, 0.44, 8, false), mats.weatheredLimestone),
        true,
        true
      );
      retainMesh.scale.y = 1.45;
      outdoorGroup.add(retainMesh);
    }

    // 有機的葉塊ジオメトリ生成（単一円錐を完全排除し、FBM変位させた多面体クラスターを使用）
    function makeOrganicFoliageClusterGeo(rx, ry, rz, detail, seedF) {
      var g = new THREE.IcosahedronGeometry(1.0, detail);
      var p = g.attributes.position;
      for (var i = 0; i < p.count; i++) {
        var px = p.getX(i), py = p.getY(i), pz = p.getZ(i);
        var bump = 0.82 + 0.34 * (
          0.5 + 0.5 * Math.sin(px * 4.3 + seedF) * Math.cos(py * 3.7 - seedF) +
          0.25 * Math.sin(pz * 6.1 + py * 4.9)
        );
        p.setXYZ(i, px * rx * bump, py * ry * bump, pz * rz * bump);
      }
      g.computeVertexNormals();
      return g;
    }

    // 樹種1：地中海糸杉 (Mediterranean Cypress, 14本 × 5段の有機変位楕円葉塊 + 根張り幹)
    var cypressCoords = [
      [-11.2, -13.2], [-7.4, -15.6], [-3.1, -17.8], [2.8, -16.4], [7.9, -14.2], [11.8, -13.5],
      [-15.5, -21.0], [-9.6, -24.5], [-4.4, -27.2], [1.4, -25.8], [6.2, -23.4], [13.6, -21.8],
      [-6.8, -34.5], [4.9, -33.0]
    ];
    var cypressCount = cypressCoords.length;
    var puffsPerCypress = 5;
    var cypressTrunkInst = enableShadowProps(new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.11, 0.24, 1.8, 10),
      mats.treeBark,
      cypressCount
    ), true, true);
    var cypressPuffInst = enableShadowProps(new THREE.InstancedMesh(
      makeOrganicFoliageClusterGeo(0.72, 1.08, 0.72, 1, 1.7),
      mats.cypressFoliageInst,
      cypressCount * puffsPerCypress
    ), true, true);

    var puffIdx = 0;
    for (var cyi = 0; cyi < cypressCount; cyi++) {
      var cx = cypressCoords[cyi][0];
      var cz = cypressCoords[cyi][1];
      var cyGround = getValleyHeight(cx, cz);
      var totalH = 3.5 + seededUnit(cyi + 30, 1) * 2.5; // 3.5〜6.0m
      var leanX = (seededUnit(cyi + 30, 2) - 0.5) * 0.13;
      var leanZ = (seededUnit(cyi + 30, 3) - 0.5) * 0.13;

      setInstanceTransform(
        cypressTrunkInst,
        cyi,
        new THREE.Vector3(cx, cyGround + 0.75, cz),
        new THREE.Euler(leanZ, seededUnit(cyi, 4) * 6.28, -leanX),
        new THREE.Vector3(1.0, totalH * 0.28, 1.0)
      );

      var baseHueCol = new THREE.Color().setHSL(
        0.36 + (seededUnit(cyi + 30, 5) - 0.5) * 0.06,
        0.32 + seededUnit(cyi + 30, 6) * 0.12,
        0.22 + seededUnit(cyi + 30, 7) * 0.10
      );

      for (var pfi = 0; pfi < puffsPerCypress; pfi++) {
        var fracP = pfi / (puffsPerCypress - 1);
        var py = cyGround + 1.05 + fracP * (totalH - 1.35);
        // 下膨れ〜中腹で太く、先端へ向かって細く締まる自然な糸杉シルエット
        var widthProfile = (1.0 - Math.pow(fracP, 1.45) * 0.68) * (0.85 + 0.22 * Math.sin(fracP * 3.14));
        var jx = cx + leanX * (py - cyGround) + (seededUnit(cyi * 11 + pfi, 8) - 0.5) * 0.16;
        var jz = cz + leanZ * (py - cyGround) + (seededUnit(cyi * 11 + pfi, 9) - 0.5) * 0.16;
        var scW = widthProfile * (0.72 + totalH * 0.08);
        var scH = (totalH / puffsPerCypress) * 0.76;

        setInstanceTransform(
          cypressPuffInst,
          puffIdx,
          new THREE.Vector3(jx, py, jz),
          new THREE.Euler(leanZ, seededUnit(cyi * 7 + pfi, 10) * 6.28, -leanX),
          new THREE.Vector3(scW, scH, scW)
        );
        var shadeCol = baseHueCol.clone().multiplyScalar(0.82 + fracP * 0.32);
        cypressPuffInst.setColorAt(puffIdx, shadeCol);
        puffIdx++;
      }
    }
    cypressTrunkInst.instanceMatrix.needsUpdate = true;
    cypressPuffInst.instanceMatrix.needsUpdate = true;
    if (cypressPuffInst.instanceColor) cypressPuffInst.instanceColor.needsUpdate = true;
    outdoorGroup.add(cypressTrunkInst);
    outdoorGroup.add(cypressPuffInst);

    // 樹種2：古木オリーブ・広葉樹 (12本：二股曲線幹枝 TubeGeometry ＋ 6個の変位二十面体葉叢クラスター)
    var oliveCoords = [
      [-4.8, -13.0], [5.1, -12.8], [-13.4, -16.8], [13.8, -17.4],
      [-0.8, -21.2], [9.4, -19.8], [-8.2, -20.4], [-12.0, -29.5],
      [-2.2, -31.0], [7.8, -28.6], [15.4, -27.2], [0.6, -38.5]
    ];
    var oliveCanopyPerTree = 6;
    var oliveLeafInst = enableShadowProps(new THREE.InstancedMesh(
      makeOrganicFoliageClusterGeo(0.95, 0.62, 0.92, 1, 4.2),
      mats.oliveFoliageInst,
      oliveCoords.length * oliveCanopyPerTree
    ), true, true);

    var oliveLeafIdx = 0;
    for (var oli = 0; oli < oliveCoords.length; oli++) {
      var ox = oliveCoords[oli][0];
      var oz = oliveCoords[oli][1];
      var oy = getValleyHeight(ox, oz);
      var oScale = 0.85 + seededUnit(oli + 70, 1) * 0.45;
      var yaw = seededUnit(oli + 70, 2) * Math.PI * 2.0;

      // 二股にうねる曲線幹と枝 (TubeGeometry)
      var mainFork1 = new THREE.CatmullRomCurve3([
        new THREE.Vector3(ox, oy - 0.1, oz),
        new THREE.Vector3(ox + Math.cos(yaw) * 0.18 * oScale, oy + 0.85 * oScale, oz + Math.sin(yaw) * 0.18 * oScale),
        new THREE.Vector3(ox + Math.cos(yaw) * 0.78 * oScale, oy + 1.75 * oScale, oz + Math.sin(yaw) * 0.72 * oScale)
      ]);
      var mainFork2 = new THREE.CatmullRomCurve3([
        new THREE.Vector3(ox + Math.cos(yaw) * 0.12 * oScale, oy + 0.68 * oScale, oz + Math.sin(yaw) * 0.12 * oScale),
        new THREE.Vector3(ox - Math.cos(yaw + 0.5) * 0.52 * oScale, oy + 1.45 * oScale, oz - Math.sin(yaw + 0.5) * 0.52 * oScale),
        new THREE.Vector3(ox - Math.cos(yaw + 0.4) * 0.92 * oScale, oy + 1.92 * oScale, oz - Math.sin(yaw + 0.4) * 0.88 * oScale)
      ]);
      var bough1 = enableShadowProps(new THREE.Mesh(new THREE.TubeGeometry(mainFork1, 10, 0.14 * oScale, 7, false), mats.treeBark), true, true);
      var bough2 = enableShadowProps(new THREE.Mesh(new THREE.TubeGeometry(mainFork2, 10, 0.11 * oScale, 7, false), mats.treeBark), true, true);
      outdoorGroup.add(bough1);
      outdoorGroup.add(bough2);

      var oliveCol = new THREE.Color().setHSL(
        0.27 + (seededUnit(oli + 70, 3) - 0.5) * 0.05,
        0.22 + seededUnit(oli + 70, 4) * 0.10,
        0.30 + seededUnit(oli + 70, 5) * 0.10
      );

      for (var oci = 0; oci < oliveCanopyPerTree; oci++) {
        var cAng = yaw + (oci / oliveCanopyPerTree) * Math.PI * 2.0;
        var radSpread = (oci === 0 ? 0.15 : (0.68 + seededUnit(oli * 9 + oci, 6) * 0.45)) * oScale;
        var lx = ox + Math.cos(cAng) * radSpread;
        var lz = oz + Math.sin(cAng) * radSpread;
        var ly = oy + (1.72 + (oci === 0 ? 0.42 : (seededUnit(oli * 9 + oci, 7) * 0.36))) * oScale;
        var cSc = (0.72 + seededUnit(oli * 9 + oci, 8) * 0.38) * oScale;

        setInstanceTransform(
          oliveLeafInst,
          oliveLeafIdx,
          new THREE.Vector3(lx, ly, lz),
          new THREE.Euler(seededUnit(oci, 9) * 0.4, cAng, seededUnit(oci, 10) * 0.4),
          new THREE.Vector3(cSc * 1.15, cSc * 0.85, cSc * 1.1)
        );
        oliveLeafInst.setColorAt(oliveLeafIdx, oliveCol.clone().multiplyScalar(0.86 + (oci % 3) * 0.10));
        oliveLeafIdx++;
      }
    }
    oliveLeafInst.instanceMatrix.needsUpdate = true;
    if (oliveLeafInst.instanceColor) oliveLeafInst.instanceColor.needsUpdate = true;
    outdoorGroup.add(oliveLeafInst);

    // 樹種3：テラス脇・斜面の低木 (18株) と苔むした頂点変位自然石 (32個) — すべて getValleyHeight に接地
    var shrubCount = 18;
    var shrubInst = enableShadowProps(new THREE.InstancedMesh(
      makeOrganicFoliageClusterGeo(0.62, 0.42, 0.58, 1, 7.9),
      mats.oliveFoliageInst,
      shrubCount
    ), true, true);
    for (var shi = 0; shi < shrubCount; shi++) {
      var shx = -14.0 + (shi / (shrubCount - 1)) * 28.0 + (seededUnit(shi + 120, 1) - 0.5) * 1.6;
      var shz = -10.8 - seededUnit(shi + 120, 2) * 15.0;
      var shy = getValleyHeight(shx, shz);
      var shSc = 0.65 + seededUnit(shi + 120, 3) * 0.65;
      setInstanceTransform(
        shrubInst,
        shi,
        new THREE.Vector3(shx, shy + 0.22 * shSc, shz),
        new THREE.Euler(0, seededUnit(shi, 4) * 6.28, 0),
        new THREE.Vector3(shSc * 1.2, shSc * 0.9, shSc)
      );
      shrubInst.setColorAt(shi, new THREE.Color().setHSL(0.31, 0.28, 0.23 + (shi % 3) * 0.04));
    }
    shrubInst.instanceMatrix.needsUpdate = true;
    if (shrubInst.instanceColor) shrubInst.instanceColor.needsUpdate = true;
    outdoorGroup.add(shrubInst);

    var rockCount = 32;
    var boulderGeo = makeOrganicFoliageClusterGeo(0.52, 0.36, 0.46, 1, 11.4);
    var rockInst = enableShadowProps(new THREE.InstancedMesh(boulderGeo, mats.limestoneBlockInst, rockCount), true, true);
    for (var rki = 0; rki < rockCount; rki++) {
      var rx = -17.0 + seededUnit(rki + 200, 1) * 34.0;
      var rz = -11.0 - seededUnit(rki + 200, 2) * 24.0;
      var ry = getValleyHeight(rx, rz);
      var rsc = 0.55 + seededUnit(rki + 200, 3) * 0.95;
      setInstanceTransform(
        rockInst,
        rki,
        new THREE.Vector3(rx, ry + 0.14 * rsc, rz),
        new THREE.Euler(seededUnit(rki, 4) * 1.2, seededUnit(rki, 5) * 6.28, seededUnit(rki, 6) * 0.8),
        new THREE.Vector3(rsc * 1.25, rsc * 0.82, rsc)
      );
      rockInst.setColorAt(rki, new THREE.Color().setRGB(0.68 + (rki % 4) * 0.06, 0.66 + (rki % 3) * 0.05, 0.60));
    }
    rockInst.instanceMatrix.needsUpdate = true;
    if (rockInst.instanceColor) rockInst.instanceColor.needsUpdate = true;
    outdoorGroup.add(rockInst);

    scene.add(outdoorGroup);

    // =========================================================================
    // LAYER 2: 屋外中景 — 石畳テラスと石造バラスター欄干 (z = -5.2..-9.2)
    // =========================================================================
    var terraceGroup = new THREE.Group();
    var terraceFloor = enableShadowProps(
      new THREE.Mesh(createBeveledSlabGeometry(17.6, 4.2, 0.45, 0.16, 0.03, 3.2, 1.0), mats.stoneFloor),
      true,
      true
    );
    terraceFloor.position.set(0, -1.30, -7.0); // 上面 y = -0.85m
    terraceGroup.add(terraceFloor);

    var balZ = -8.6;
    // 欄干下部基壇
    var balPlinth = enableShadowProps(
      new THREE.Mesh(createBeveledSlabGeometry(16.2, 0.46, 0.18, 0.06, 0.02, 4.0, 0.4), mats.weatheredLimestone),
      true,
      true
    );
    balPlinth.position.set(0, -0.85, balZ);
    terraceGroup.add(balPlinth);

    // 挽物石柱バラスター18本 + 角石柱4本 + 上部手すり笠石 (上端 y = +0.08m)
    var balusterProfile = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.11, 0.0),
      new THREE.Vector2(0.10, 0.07),
      new THREE.Vector2(0.065, 0.14),
      new THREE.Vector2(0.125, 0.28),
      new THREE.Vector2(0.095, 0.44),
      new THREE.Vector2(0.058, 0.54),
      new THREE.Vector2(0.105, 0.62),
      new THREE.Vector2(0.0, 0.62)
    ];
    var balusterInst = enableShadowProps(
      new THREE.InstancedMesh(new THREE.LatheGeometry(balusterProfile, 18), mats.limestoneBlockInst, 18),
      true,
      true
    );
    var balSpans = [-5.8, -1.95, 1.95, 5.8];
    var bIdx = 0;
    for (var bsi = 0; bsi < 3; bsi++) {
      var xStart = balSpans[bsi] + 0.52;
      var xEnd = balSpans[bsi + 1] - 0.52;
      for (var bi = 0; bi < 6; bi++) {
        var bx = xStart + (bi / 5) * (xEnd - xStart);
        setInstanceTransform(balusterInst, bIdx, new THREE.Vector3(bx, -0.66, balZ), null, new THREE.Vector3(1, 1, 1));
        balusterInst.setColorAt(bIdx, new THREE.Color().setScalar(0.90 + (bIdx % 3) * 0.06));
        bIdx++;
      }
    }
    balusterInst.instanceMatrix.needsUpdate = true;
    if (balusterInst.instanceColor) balusterInst.instanceColor.needsUpdate = true;
    terraceGroup.add(balusterInst);

    // 角石柱4本
    var newelGeo = createBeveledSlabGeometry(0.56, 0.56, 0.96, 0.05, 0.025, 0.6, 0.6);
    for (var nwi = 0; nwi < balSpans.length; nwi++) {
      var newel = enableShadowProps(new THREE.Mesh(newelGeo, mats.weatheredLimestone), true, true);
      newel.position.set(balSpans[nwi], -0.85, balZ);
      terraceGroup.add(newel);
    }

    // 手すり笠石 (上端 y = +0.08m)
    var copingRail = enableShadowProps(
      new THREE.Mesh(createBeveledSlabGeometry(16.4, 0.54, 0.12, 0.06, 0.022, 4.0, 0.5), mats.weatheredLimestone),
      true,
      true
    );
    copingRail.position.set(0, -0.04, balZ);
    terraceGroup.add(copingRail);

    // 欄干を這う蔦・苔クラスター
    var ivyInst = enableShadowProps(
      new THREE.InstancedMesh(makeOrganicFoliageClusterGeo(0.28, 0.18, 0.24, 1, 3.3), mats.cypressFoliageInst, 14),
      true,
      true
    );
    for (var ivi = 0; ivi < 14; ivi++) {
      var ivx = -5.6 + seededUnit(ivi + 310, 1) * 11.2;
      var ivyY = -0.35 + seededUnit(ivi + 310, 2) * 0.46;
      var ivSc = 0.65 + seededUnit(ivi + 310, 3) * 0.65;
      setInstanceTransform(
        ivyInst,
        ivi,
        new THREE.Vector3(ivx, ivyY, balZ + (ivi % 2 === 0 ? 0.22 : -0.20)),
        new THREE.Euler(seededUnit(ivi, 4), seededUnit(ivi, 5) * 6.28, 0),
        new THREE.Vector3(ivSc * 1.3, ivSc * 0.85, ivSc)
      );
      ivyInst.setColorAt(ivi, new THREE.Color().setHSL(0.33, 0.34, 0.22 + (ivi % 3) * 0.05));
    }
    ivyInst.instanceMatrix.needsUpdate = true;
    if (ivyInst.instanceColor) ivyInst.instanceColor.needsUpdate = true;
    terraceGroup.add(ivyInst);

    scene.add(terraceGroup);

    // =========================================================================
    // LAYER 1: 室内石造錬金観測ロッジア・三連迫石アーチ・天井梁・左右斜め袖壁棚
    // =========================================================================
    var workshopGroup = new THREE.Group();
    var wallZ = -4.85;

    // 室内石畳床
    var floorMesh = enableShadowProps(
      new THREE.Mesh(createBeveledSlabGeometry(22.0, 13.5, 0.42, 0.24, 0.035, 3.8, 2.4), mats.stoneFloor),
      false,
      true
    );
    floorMesh.position.set(0, -3.52, -0.5); // 床上面 y = -3.10m
    workshopGroup.add(floorMesh);

    // 机高さまで立ち上がる石造腰壁＋重厚な面取り石窓台 (上端 y = +0.28m, 奥行 0.85m)
    var parapetWall = enableShadowProps(
      new THREE.Mesh(createBeveledSlabGeometry(16.4, 0.72, 3.24, 0.08, 0.025, 4.0, 1.0), mats.weatheredLimestone),
      true,
      true
    );
    parapetWall.position.set(0, -3.10, wallZ);
    workshopGroup.add(parapetWall);

    var windowSillCap = enableShadowProps(
      new THREE.Mesh(createBeveledSlabGeometry(16.7, 0.90, 0.16, 0.08, 0.028, 4.2, 0.6), mats.weatheredLimestone),
      true,
      true
    );
    windowSillCap.position.set(0, 0.12, wallZ + 0.04); // 上端 y = +0.28m（机天板 y=0.0 としっかり噛み合う高さ）
    workshopGroup.add(windowSillCap);

    // 4本の複合石柱 (x = [-5.8, -1.95, 1.95, 5.8]、柱頭上端 y = +2.35m) ＋ 正確な足元AO配置
    var pillarXs = [-5.8, -1.95, 1.95, 5.8];
    var mainShaftGeo = new THREE.CylinderGeometry(0.25, 0.27, 1.62, 24);
    var colonnetteGeo = new THREE.CylinderGeometry(0.085, 0.092, 1.60, 14);
    var plinthBaseGeo = createBeveledSlabGeometry(0.84, 0.84, 0.22, 0.05, 0.02, 0.5, 0.5);
    var capitalLowerGeo = createBeveledSlabGeometry(0.76, 0.76, 0.13, 0.08, 0.025, 0.5, 0.5);
    var capitalAbacusGeo = createBeveledSlabGeometry(0.92, 0.92, 0.12, 0.05, 0.02, 0.5, 0.5);
    var pierBackingGeo = createBeveledSlabGeometry(0.90, 0.86, 3.38, 0.06, 0.02, 0.6, 1.0);

    for (var pi = 0; pi < pillarXs.length; pi++) {
      var px = pillarXs[pi];
      var colGrp = new THREE.Group();
      colGrp.position.set(px, 0, wallZ);

      // 床から窓台までの付け柱バットレス脚＋正確な床接地AO（旧バグ (0,-0.53,0) を完全解消）
      var pierLow = enableShadowProps(new THREE.Mesh(pierBackingGeo, mats.weatheredLimestone), true, true);
      pierLow.position.y = -3.10;
      colGrp.add(pierLow);

      var floorPillarAO = makeContactAODisc(0.78, 0.72, -3.085, 0.78);
      floorPillarAO.position.set(px, -3.085, wallZ + 0.12);
      workshopGroup.add(floorPillarAO);

      // 窓台上の角柱台座 (y = 0.28..0.50) + 窓台接触AO
      var sillAO = makeContactAODisc(0.56, 0.52, 0.286, 0.72);
      colGrp.add(sillAO);

      var pBase = enableShadowProps(new THREE.Mesh(plinthBaseGeo, mats.weatheredLimestone), true, true);
      pBase.position.y = 0.28;
      colGrp.add(pBase);

      // 束ね柱シャフト (主柱＋4本の従属細柱, y = 0.50..2.12)
      var shaft = enableShadowProps(new THREE.Mesh(mainShaftGeo, mats.weatheredLimestone), true, true);
      shaft.position.y = 1.31;
      colGrp.add(shaft);

      var colAngles = [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5];
      for (var cai = 0; cai < 4; cai++) {
        var cSub = enableShadowProps(new THREE.Mesh(colonnetteGeo, mats.weatheredLimestone), true, true);
        cSub.position.set(Math.cos(colAngles[cai]) * 0.24, 1.31, Math.sin(colAngles[cai]) * 0.24);
        colGrp.add(cSub);
      }

      // 彫刻柱頭 (y = 2.11..2.35)
      var capLow = enableShadowProps(new THREE.Mesh(capitalLowerGeo, mats.weatheredLimestone), true, true);
      capLow.position.y = 2.10;
      colGrp.add(capLow);

      var capTop = enableShadowProps(new THREE.Mesh(capitalAbacusGeo, mats.weatheredLimestone), true, true);
      capTop.position.y = 2.23;
      colGrp.add(capTop);

      workshopGroup.add(colGrp);
    }

    // 楔形迫石（Voussoir）組みの三連石アーチ（スパン中心 x = -3.875, 0.0, +3.875、起拱 y = 2.35m → 頂部 y = 4.25m）
    var archCenters = [-3.875, 0.0, 3.875];
    var archInnerR = 1.54;
    var archOuterR = 1.94;
    var voussoirCount = 13; // 奇数：中央 i=6 が要石（Keystone）
    var dTheta = Math.PI / voussoirCount;

    function buildWedgeGeo(rIn, rOut, halfAng, depthZ) {
      var ws = new THREE.Shape();
      var a0 = -halfAng * 0.96;
      var a1 = halfAng * 0.96;
      ws.moveTo(Math.cos(a0) * rIn, Math.sin(a0) * rIn);
      ws.lineTo(Math.cos(a0) * rOut, Math.sin(a0) * rOut);
      ws.lineTo(Math.cos(a1) * rOut, Math.sin(a1) * rOut);
      ws.lineTo(Math.cos(a1) * rIn, Math.sin(a1) * rIn);
      ws.closePath();
      var wg = new THREE.ExtrudeGeometry(ws, {
        depth: depthZ,
        bevelEnabled: true,
        bevelSegments: 2,
        steps: 1,
        bevelSize: 0.018,
        bevelThickness: 0.018
      });
      wg.translate(0, 0, -depthZ * 0.5);
      return applyNormalizedBoxUVs(wg, 0.45, 0.45);
    }

    var regularVoussoirGeo = buildWedgeGeo(archInnerR, archOuterR, dTheta * 0.5, 0.72);
    var keystoneGeo = buildWedgeGeo(archInnerR - 0.05, archOuterR + 0.14, dTheta * 0.58, 0.82);

    var regularVoussoirInst = enableShadowProps(
      new THREE.InstancedMesh(regularVoussoirGeo, mats.limestoneBlockInst, archCenters.length * (voussoirCount - 1)),
      true,
      true
    );
    var keystoneInst = enableShadowProps(
      new THREE.InstancedMesh(keystoneGeo, mats.limestoneBlockInst, archCenters.length),
      true,
      true
    );

    var vRegIdx = 0;
    var vKeyIdx = 0;
    for (var ai = 0; ai < archCenters.length; ai++) {
      var acx = archCenters[ai];
      for (var vi2 = 0; vi2 < voussoirCount; vi2++) {
        var midAng = (vi2 + 0.5) * dTheta; // 0..π
        var isKey = (vi2 === 6);
        if (isKey) {
          setInstanceTransform(
            keystoneInst,
            vKeyIdx,
            new THREE.Vector3(acx, 2.35, wallZ),
            new THREE.Euler(0, 0, midAng),
            new THREE.Vector3(1, 1, 1)
          );
          keystoneInst.setColorAt(vKeyIdx, new THREE.Color(0xb5aa99));
          vKeyIdx++;
        } else {
          setInstanceTransform(
            regularVoussoirInst,
            vRegIdx,
            new THREE.Vector3(acx, 2.35, wallZ),
            new THREE.Euler(0, 0, midAng),
            new THREE.Vector3(1, 1, 1)
          );
          var toneV = 0.84 + ((vi2 * 7 + ai * 3) % 5) * 0.06;
          regularVoussoirInst.setColorAt(vRegIdx, new THREE.Color().setRGB(toneV, toneV * 0.97, toneV * 0.93));
          vRegIdx++;
        }
      }
    }
    regularVoussoirInst.instanceMatrix.needsUpdate = true;
    if (regularVoussoirInst.instanceColor) regularVoussoirInst.instanceColor.needsUpdate = true;
    keystoneInst.instanceMatrix.needsUpdate = true;
    if (keystoneInst.instanceColor) keystoneInst.instanceColor.needsUpdate = true;
    workshopGroup.add(regularVoussoirInst);
    workshopGroup.add(keystoneInst);

    // アーチ上部の三角壁スパンドレル石積み壁 (y = 2.35..5.45m、3つの半円アーチ開口をくり抜いた一体石壁)
    var spandrelShape = new THREE.Shape();
    spandrelShape.moveTo(-6.35, 2.35);
    spandrelShape.lineTo(-5.78, 2.35);
    // 左・中・右の3アーチ外周に沿って波形に下縁をトレース
    for (var sai = 0; sai < archCenters.length; sai++) {
      var scx = archCenters[sai];
      var arcR = archOuterR - 0.05;
      spandrelShape.lineTo(scx - arcR, 2.35);
      for (var sStep = 0; sStep <= 20; sStep++) {
        var sang = Math.PI - (sStep / 20) * Math.PI;
        spandrelShape.lineTo(scx + Math.cos(sang) * arcR, 2.35 + Math.sin(sang) * arcR);
      }
    }
    spandrelShape.lineTo(6.35, 2.35);
    spandrelShape.lineTo(6.35, 5.55);
    spandrelShape.lineTo(-6.35, 5.55);
    spandrelShape.closePath();

    var spandrelGeo = new THREE.ExtrudeGeometry(spandrelShape, {
      depth: 0.64,
      bevelEnabled: false,
      steps: 1
    });
    spandrelGeo.translate(0, 0, -0.32);
    applyNormalizedBoxUVs(spandrelGeo, 3.6, 1.2);
    var spandrelWall = enableShadowProps(new THREE.Mesh(spandrelGeo, mats.weatheredLimestone), true, true);
    spandrelWall.position.z = wallZ;
    workshopGroup.add(spandrelWall);

    // スパンドレル上部の石造コーニス帯 (y = 4.44m)
    var archCornice = enableShadowProps(
      new THREE.Mesh(createBeveledSlabGeometry(13.2, 0.86, 0.16, 0.05, 0.025, 3.8, 0.4), mats.weatheredLimestone),
      true,
      true
    );
    archCornice.position.set(0, 4.42, wallZ + 0.06);
    workshopGroup.add(archCornice);

    // 室内ヴォールト古木天井梁（コーベル持ち送り付き梁4本：柱位置に合わせて y = 4.45..4.95m, z = -4.85..+2.2m）
    var beamXs = [-5.8, -1.95, 1.95, 5.8];
    var ceilingBeamGeo = createBeveledSlabGeometry(0.36, 7.2, 0.42, 0.04, 0.02, 0.4, 2.2);
    var corbelGeo = createBeveledSlabGeometry(0.42, 0.85, 0.26, 0.05, 0.02, 0.4, 0.5);
    for (var cbi = 0; cbi < beamXs.length; cbi++) {
      var cBeam = enableShadowProps(new THREE.Mesh(ceilingBeamGeo, mats.agedOakTiled), true, true);
      cBeam.position.set(beamXs[cbi], 4.52, -1.35);
      workshopGroup.add(cBeam);

      var corbel = enableShadowProps(new THREE.Mesh(corbelGeo, mats.agedOakTiled), true, true);
      corbel.position.set(beamXs[cbi], 4.26, wallZ + 0.62);
      workshopGroup.add(corbel);
    }
    // 横架梁（天井奥を引き締める母屋梁）
    var crossBeam = enableShadowProps(
      new THREE.Mesh(createBeveledSlabGeometry(13.6, 0.34, 0.32, 0.04, 0.02, 3.2, 0.4), mats.agedOakTiled),
      true,
      true
    );
    crossBeam.position.set(0, 4.62, -2.20);
    workshopGroup.add(crossBeam);

    // 右アーチ手前上部から鍛鉄鎖で吊るされた天球儀リング付きガラスランタン (x = 2.85, y = 3.55, z = -2.2)
    var hangingLanternPivot = new THREE.Group();
    hangingLanternPivot.position.set(2.85, 4.62, -2.20);
    workshopGroup.add(hangingLanternPivot);

    var lanternChainLinks = 7;
    var lChainInst = enableShadowProps(
      new THREE.InstancedMesh(new THREE.TorusGeometry(0.048, 0.014, 8, 16), mats.forgedIron, lanternChainLinks),
      true,
      true
    );
    for (var lci = 0; lci < lanternChainLinks; lci++) {
      setInstanceTransform(
        lChainInst,
        lci,
        new THREE.Vector3(0, -0.10 - lci * 0.12, 0),
        new THREE.Euler(0, (lci % 2) * (Math.PI * 0.5), 0),
        new THREE.Vector3(1, 1.35, 1)
      );
    }
    lChainInst.instanceMatrix.needsUpdate = true;
    hangingLanternPivot.add(lChainInst);

    var lanternBody = new THREE.Group();
    lanternBody.position.y = -1.07; // ワールド y ≈ 3.55m
    hangingLanternPivot.add(lanternBody);

    var lanOuterRing1 = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.018, 12, 36), mats.burnishedBrass), true, true);
    var lanOuterRing2 = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.015, 10, 32), mats.patinatedBronze), true, true);
    lanOuterRing2.rotation.y = Math.PI * 0.42;
    var lanCapTop = enableShadowProps(new THREE.Mesh(new THREE.ConeGeometry(0.20, 0.18, 6), mats.forgedIron), true, true);
    lanCapTop.position.y = 0.24;
    var lanCapBot = enableShadowProps(new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.08, 0.10, 6), mats.forgedIron), true, true);
    lanCapBot.position.y = -0.22;
    var lanGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.12, 0.34, 12), mats.hourglassGlass);
    var lanCoreMat = regMat('mat_lantern_amber_flame_core', new THREE.MeshStandardMaterial({
      color: 0xffdba0,
      emissive: 0xff9a38,
      emissiveIntensity: 1.65,
      roughness: 0.2
    }), 'warm lantern flame core');
    var lanCore = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 12), lanCoreMat);
    lanternBody.add(lanOuterRing1, lanOuterRing2, lanCapTop, lanCapBot, lanGlass, lanCore);

    // 画角内に自然に収まる左右斜め袖壁と非対称4種錬金器具棚 (x = ±5.65, z = -1.8..-4.6, 内側へ18°振り)
    function buildSideAlcoveAndProps(sideSign) {
      var sideGrp = new THREE.Group();
      // sideSign: -1 (左壁), +1 (右壁)
      sideGrp.position.set(sideSign * 6.05, 0, -2.65);
      sideGrp.rotation.y = -sideSign * (18.0 * Math.PI / 180.0);

      // 斜め石壁本体（16:9ワイド画角でも端が切れない十分な奥行き幅）
      var wingWall = enableShadowProps(
        new THREE.Mesh(createBeveledSlabGeometry(0.75, 5.6, 8.4, 0.08, 0.025, 0.6, 2.2), mats.weatheredLimestone),
        true,
        true
      );
      wingWall.position.set(sideSign * 0.36, -3.10, 0.15);
      sideGrp.add(wingWall);

      // 2段の古木壁棚 (y = 1.18m, y = 2.15m)
      var shelfHeights = [1.18, 2.15];
      for (var shi2 = 0; shi2 < shelfHeights.length; shi2++) {
        var sy = shelfHeights[shi2];
        var plank = enableShadowProps(
          new THREE.Mesh(createBeveledSlabGeometry(0.56, 2.55, 0.08, 0.05, 0.016, 0.4, 1.2), mats.agedOakTiled),
          true,
          true
        );
        plank.position.set(-sideSign * 0.24, sy, -0.15);
        sideGrp.add(plank);

        // S字鍛鉄棚受けブラケット2箇所
        for (var bri = -1; bri <= 1; bri += 2) {
          var brCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(-sideSign * 0.02, sy - 0.32, -0.15 + bri * 0.85),
            new THREE.Vector3(-sideSign * 0.20, sy - 0.18, -0.15 + bri * 0.85),
            new THREE.Vector3(-sideSign * 0.42, sy - 0.02, -0.15 + bri * 0.85)
          ]);
          var brMesh = enableShadowProps(
            new THREE.Mesh(new THREE.TubeGeometry(brCurve, 12, 0.022, 8, false), mats.forgedIron),
            true,
            true
          );
          sideGrp.add(brMesh);
        }
      }

      var pxIn = -sideSign * 0.25;

      // 小道具①：曲頸レトルト蒸留器 (Retort Alembic)
      var retortGrp = new THREE.Group();
      retortGrp.position.set(pxIn, shelfHeights[0] + 0.08, sideSign < 0 ? -0.78 : 0.62);
      var retortStand = enableShadowProps(
        new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.016, 8, 20), mats.forgedIron),
        true,
        true
      );
      retortStand.rotation.x = Math.PI * 0.5;
      retortStand.position.y = 0.12;
      retortGrp.add(retortStand);
      for (var rli = 0; rli < 3; rli++) {
        var rAng = (rli / 3) * Math.PI * 2.0;
        var rLeg = enableShadowProps(new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.14, 8), mats.forgedIron), true, true);
        rLeg.position.set(Math.cos(rAng) * 0.12, 0.06, Math.sin(rAng) * 0.12);
        retortGrp.add(rLeg);
      }
      var retortBelly = new THREE.Mesh(new THREE.SphereGeometry(0.16, 22, 18), mats.hourglassGlass);
      retortBelly.position.y = 0.24;
      var retortLiquid = enableShadowProps(
        new THREE.Mesh(new THREE.SphereGeometry(0.135, 18, 12, 0, Math.PI * 2, Math.PI * 0.48, Math.PI * 0.52), mats.crystalMaterials[sideSign < 0 ? 'yellow' : 'green']),
        false,
        false
      );
      retortLiquid.position.y = 0.23;
      var neckCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.36, 0),
        new THREE.Vector3(0, 0.48, 0.12),
        new THREE.Vector3(0, 0.34, 0.34),
        new THREE.Vector3(0, 0.14, 0.50)
      ]);
      var retortNeck = new THREE.Mesh(new THREE.TubeGeometry(neckCurve, 18, 0.036, 10, false), mats.hourglassGlass);
      retortGrp.add(retortBelly, retortLiquid, retortNeck);
      sideGrp.add(retortGrp);

      // 小道具②：色液入り丸底フラスコ (Florence Flask)
      var flaskGrp = new THREE.Group();
      flaskGrp.position.set(pxIn, shelfHeights[1] + 0.08, sideSign < 0 ? 0.55 : -0.72);
      var flaskPts = [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.13, 0.02),
        new THREE.Vector2(0.17, 0.14),
        new THREE.Vector2(0.14, 0.26),
        new THREE.Vector2(0.045, 0.34),
        new THREE.Vector2(0.045, 0.50),
        new THREE.Vector2(0.062, 0.52)
      ];
      var flaskGlass = new THREE.Mesh(new THREE.LatheGeometry(flaskPts, 20), mats.hourglassGlass);
      var elixirMat = mats.crystalMaterials[sideSign < 0 ? 'red' : 'blue'];
      var elixirFill = new THREE.Mesh(new THREE.SphereGeometry(0.142, 18, 14), elixirMat);
      elixirFill.scale.set(1.0, 0.72, 1.0);
      elixirFill.position.y = 0.13;
      var cork = enableShadowProps(new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.036, 0.07, 12), mats.agedOakTiled), true, true);
      cork.position.y = 0.53;
      flaskGrp.add(flaskGlass, elixirFill, cork);
      sideGrp.add(flaskGrp);

      // 小道具③：錫釉薬草壺アルバレロ (Tin-Glazed Albarello Jar, 2個非対称配置)
      var albMat = regMat('mat_albarello_ceramic_' + (sideSign < 0 ? 'L' : 'R'), new THREE.MeshPhysicalMaterial({
        color: sideSign < 0 ? 0xd8d0be : 0xc5d2d8,
        map: textures.parchmentAndWax.map,
        roughness: 0.22,
        metalness: 0.02,
        clearcoat: 0.75,
        clearcoatRoughness: 0.12
      }), 'parchmentAndWax(512x512): glazed ceramic jar');
      var albPts = [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.12, 0.0),
        new THREE.Vector2(0.14, 0.08),
        new THREE.Vector2(0.105, 0.22),
        new THREE.Vector2(0.14, 0.36),
        new THREE.Vector2(0.095, 0.42),
        new THREE.Vector2(0.11, 0.45),
        new THREE.Vector2(0.0, 0.45)
      ];
      var albGeo = new THREE.LatheGeometry(albPts, 22);
      var jar1 = enableShadowProps(new THREE.Mesh(albGeo, albMat), true, true);
      jar1.position.set(pxIn, shelfHeights[1] + 0.08, sideSign < 0 ? -0.62 : 0.48);
      var jar2 = enableShadowProps(new THREE.Mesh(albGeo, albMat), true, true);
      jar2.scale.set(0.84, 0.78, 0.84);
      jar2.position.set(pxIn + sideSign * 0.03, shelfHeights[0] + 0.08, sideSign < 0 ? 0.05 : -0.18);
      sideGrp.add(jar1, jar2);

      // 小道具④：傾いて積まれた革装古書束（平積み3冊＋斜め立て掛け2冊）
      var leatherColors = [0x3d1c16, 0x242c22, 0x3b2a1a, 0x2d1828];
      function makeTome(w, h, d, colHex) {
        var bMat = new THREE.MeshStandardMaterial({
          color: colHex,
          normalMap: textures.ebonizedOakSuede.suede.normalMap,
          roughness: 0.78,
          metalness: 0.08
        });
        var tome = enableShadowProps(
          new THREE.Mesh(createBeveledSlabGeometry(w, d, h, 0.02, 0.01, 0.5, 0.5), bMat),
          true,
          true
        );
        return tome;
      }
      // 下段の平積み3冊
      var stackZ = sideSign < 0 ? 0.62 : -0.78;
      for (var bki = 0; bki < 3; bki++) {
        var bk = makeTome(0.36, 0.085, 0.46 - bki * 0.03, leatherColors[(bki + (sideSign < 0 ? 0 : 1)) % 4]);
        bk.position.set(pxIn, shelfHeights[0] + 0.08 + bki * 0.09, stackZ);
        bk.rotation.y = (bki - 1) * 0.14;
        sideGrp.add(bk);
      }
      // 上段の斜め立て掛け2冊
      var leanZ = sideSign < 0 ? -0.10 : -0.08;
      var standBook1 = makeTome(0.34, 0.44, 0.085, leatherColors[0]);
      standBook1.position.set(pxIn, shelfHeights[1] + 0.08, leanZ);
      var standBook2 = makeTome(0.33, 0.41, 0.078, leatherColors[2]);
      standBook2.position.set(pxIn, shelfHeights[1] + 0.08, leanZ + 0.13);
      standBook2.rotation.x = 0.22;
      sideGrp.add(standBook1, standBook2);

      workshopGroup.add(sideGrp);
    }

    buildSideAlcoveAndProps(-1);
    buildSideAlcoveAndProps(1);

    scene.add(workshopGroup);

    // =========================================================================
    // 錬金作業机本体 ＋ 4ゾーン素材分化
    // =========================================================================
    var tableGroup = new THREE.Group();

    // 幅広オーク板目天板 (10.6 × 5.4 × 0.34m、上面 y ≈ 0.0)
    var tableSlab = enableShadowProps(
      new THREE.Mesh(createBeveledSlabGeometry(10.6, 5.4, 0.34, 0.22, 0.035, 1.0, 1.0), mats.agedOakTable),
      true,
      true
    );
    tableSlab.position.set(0, -0.375, -0.20);
    tableGroup.add(tableSlab);

    // 幕板フレーム (9.4 × 4.4 × 0.30m) ＋ 正面2杯の引き出し前板 ＋ 鋳造真鍮の吊り環取っ手
    var apronFrame = enableShadowProps(
      new THREE.Mesh(createBeveledSlabGeometry(9.35, 4.35, 0.30, 0.10, 0.02, 2.0, 1.0), mats.agedOakTiled),
      true,
      true
    );
    apronFrame.position.set(0, -0.68, -0.20);
    tableGroup.add(apronFrame);

    var drawerXs = [-2.25, 2.25];
    var drawerFrontGeo = createBeveledSlabGeometry(2.45, 0.08, 0.21, 0.03, 0.014, 0.8, 0.2);
    var ringPullGeo = new THREE.TorusGeometry(0.11, 0.020, 12, 24);
    var bossGeo = new THREE.SphereGeometry(0.055, 16, 12);
    for (var dri = 0; dri < drawerXs.length; dri++) {
      var dx = drawerXs[dri];
      var dFront = enableShadowProps(new THREE.Mesh(drawerFrontGeo, mats.ebonizedOak), true, true);
      dFront.position.set(dx, -0.64, 1.99);
      tableGroup.add(dFront);

      var dBoss = enableShadowProps(new THREE.Mesh(bossGeo, mats.patinatedBronze), true, true);
      dBoss.position.set(dx, -0.53, 2.04);
      tableGroup.add(dBoss);

      var dPull = enableShadowProps(new THREE.Mesh(ringPullGeo, mats.burnishedBrass), true, true);
      dPull.position.set(dx, -0.62, 2.065);
      dPull.rotation.x = 0.12;
      tableGroup.add(dPull);
    }

    // 四隅の鍛鉄L字隅金具（各3鋲付き）
    var cornerCoords = [[-5.18, -2.78, 1, 1], [5.18, -2.78, -1, 1], [-5.18, 2.38, 1, -1], [5.18, 2.38, -1, -1]];
    var strapXGeo = createBeveledSlabGeometry(0.46, 0.10, 0.28, 0.015, 0.008, 0.4, 0.3);
    var strapZGeo = createBeveledSlabGeometry(0.10, 0.46, 0.28, 0.015, 0.008, 0.3, 0.4);
    var rivetGeo = new THREE.SphereGeometry(0.024, 10, 8);
    for (var cci = 0; cci < cornerCoords.length; cci++) {
      var cc = cornerCoords[cci];
      var stX = enableShadowProps(new THREE.Mesh(strapXGeo, mats.forgedIron), true, true);
      stX.position.set(cc[0] + cc[2] * 0.14, -0.345, cc[1] - cc[3] * 0.02);
      var stZ = enableShadowProps(new THREE.Mesh(strapZGeo, mats.forgedIron), true, true);
      stZ.position.set(cc[0] - cc[2] * 0.02, -0.345, cc[1] + cc[3] * 0.14);
      tableGroup.add(stX, stZ);

      for (var rvi = 0; rvi < 3; rvi++) {
        var rv = enableShadowProps(new THREE.Mesh(rivetGeo, mats.forgedIron), true, true);
        if (rvi < 2) {
          rv.position.set(cc[0] + cc[2] * (0.10 + rvi * 0.18), -0.20, cc[1] - cc[3] * 0.06);
        } else {
          rv.position.set(cc[0] - cc[2] * 0.06, -0.20, cc[1] + cc[3] * 0.24);
        }
        tableGroup.add(rv);
      }
    }

    // 挽物脚4本 (LatheGeometry 32分割) ＋ 床接地AO
    var legProfile = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.25, 0.0),
      new THREE.Vector2(0.18, 0.32),
      new THREE.Vector2(0.30, 0.88),
      new THREE.Vector2(0.19, 1.75),
      new THREE.Vector2(0.31, 2.28),
      new THREE.Vector2(0.28, 2.66),
      new THREE.Vector2(0.0, 2.66)
    ];
    var legGeo = new THREE.LatheGeometry(legProfile, 32);
    var legCoords = [[-4.45, -2.25], [4.45, -2.25], [-4.45, 1.85], [4.45, 1.85]];
    for (var li = 0; li < legCoords.length; li++) {
      var leg = enableShadowProps(new THREE.Mesh(legGeo, mats.agedOakTiled), true, true);
      leg.position.set(legCoords[li][0], -3.10, legCoords[li][1]);
      tableGroup.add(leg);
      var legAO = makeContactAODisc(0.58, 0.58, -3.085, 0.84);
      legAO.position.x = legCoords[li][0];
      legAO.position.z = legCoords[li][1];
      workshopGroup.add(legAO);
    }

    // ----- ゾーン1：中央・深紅金襴敷布（前垂れドレープ付き）＋ 水磨き黒粘板岩の水平基準プレート -----
    var runnerW = 3.45;
    var runnerD = 4.96; // z = -2.46 .. +2.50
    var runnerTop = enableShadowProps(
      new THREE.Mesh(createBeveledSlabGeometry(runnerW, runnerD, 0.018, 0.08, 0.008, 1.0, 1.0), mats.crimsonRunner),
      true,
      true
    );
    runnerTop.position.set(0, -0.008, 0.02);
    tableGroup.add(runnerTop);

    // 机の手前縁 (z = +2.50) から自然に折れ垂れる布ドレープ部 (y = +0.016 .. -0.46) ＋ 金フリンジ房
    var drapeSegX = 44;
    var drapeSegY = 14;
    var drapeGeo = new THREE.PlaneGeometry(runnerW, 0.54, drapeSegX, drapeSegY);
    var dPos = drapeGeo.attributes.position;
    var dUv = drapeGeo.attributes.uv;
    for (var di = 0; di < dPos.count; di++) {
      var ux = dUv.getX(di);
      var vy2 = dUv.getY(di); // 1=上端(机縁), 0=下端(裾)
      var down = 1.0 - vy2;
      var xVal = (ux - 0.5) * runnerW;
      // 下へ行くほど自然なひだ（プリーツ）が深まる
      var pleat = Math.sin(ux * Math.PI * 11.0) * 0.026 * Math.pow(down, 0.85);
      var yWorld, zWorld;
      if (down < 0.16) {
        // 机手前角の丸みに沿って折れ曲がる肩部
        var bendA = (down / 0.16) * (Math.PI * 0.5);
        yWorld = 0.016 - (1.0 - Math.cos(bendA)) * 0.065;
        zWorld = 2.46 + Math.sin(bendA) * 0.085;
      } else {
        var hangT = (down - 0.16) / 0.84;
        yWorld = -0.049 - hangT * 0.41 + Math.cos(ux * Math.PI * 11.0) * 0.010 * hangT;
        zWorld = 2.545 + pleat + Math.sin(hangT * Math.PI) * 0.014;
      }
      dPos.setXYZ(di, xVal, yWorld, zWorld);
      // 裾に金襴縁模様が来るよう UV の V を 0.02..0.14 帯へマッピング
      dUv.setXY(di, ux, 0.025 + vy2 * 0.12);
    }
    drapeGeo.computeVertexNormals();
    var drapeMat = mats.crimsonRunner.clone();
    drapeMat.side = THREE.DoubleSide;
    var runnerDrape = enableShadowProps(new THREE.Mesh(drapeGeo, drapeMat), true, true);
    tableGroup.add(runnerDrape);

    // 前垂れ裾の金フリンジ房15個
    var tasselCount = 15;
    var tasselInst = enableShadowProps(
      new THREE.InstancedMesh(new THREE.ConeGeometry(0.022, 0.085, 10), mats.burnishedBrass, tasselCount),
      true,
      true
    );
    for (var tsi = 0; tsi < tasselCount; tsi++) {
      var tu = (tsi + 0.5) / tasselCount;
      var tx = (tu - 0.5) * (runnerW - 0.14);
      var tz = 2.545 + Math.sin(tu * Math.PI * 11.0) * 0.024;
      setInstanceTransform(tasselInst, tsi, new THREE.Vector3(tx, -0.49, tz), new THREE.Euler(Math.PI, 0, 0), new THREE.Vector3(1, 1, 1));
    }
    tasselInst.instanceMatrix.needsUpdate = true;
    tableGroup.add(tasselInst);

    // 水磨き黒粘板岩の水平基準プレート (2.35 × 1.55 × 0.055m) ＋ 四隅真鍮水平調整ネジ脚 ＋ 真鍮象嵌リング
    var slatePlateGroup = new THREE.Group();
    slatePlateGroup.position.set(0, 0.0, 0.12);
    slatePlateGroup.add(makeContactAODisc(1.32, 0.92, 0.012, 0.85));

    var slateSlab = enableShadowProps(
      new THREE.Mesh(createBeveledSlabGeometry(2.35, 1.55, 0.052, 0.12, 0.016, 1.0, 0.7), mats.honedSlate),
      true,
      true
    );
    slateSlab.position.y = 0.022; // 上面 y ≈ 0.09m ではなく薄く締まった y ≈ 0.078m
    slatePlateGroup.add(slateSlab);

    var screwFootProfile = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.075, 0.0),
      new THREE.Vector2(0.065, 0.022),
      new THREE.Vector2(0.042, 0.032),
      new THREE.Vector2(0.082, 0.052),
      new THREE.Vector2(0.075, 0.078),
      new THREE.Vector2(0.0, 0.078)
    ];
    var screwFootGeo = new THREE.LatheGeometry(screwFootProfile, 20);
    var screwCoords = [[-1.02, -0.62], [1.02, -0.62], [-1.02, 0.62], [1.02, 0.62]];
    for (var sfi = 0; sfi < 4; sfi++) {
      var sFoot = enableShadowProps(new THREE.Mesh(screwFootGeo, mats.burnishedBrass), true, true);
      sFoot.position.set(screwCoords[sfi][0], 0.010, screwCoords[sfi][1]);
      slatePlateGroup.add(sFoot);
    }

    var slateInlayRing = enableShadowProps(
      new THREE.Mesh(new THREE.TorusGeometry(0.86, 0.011, 10, 56), mats.burnishedBrass),
      false,
      true
    );
    slateInlayRing.rotation.x = Math.PI * 0.5;
    slateInlayRing.position.y = 0.091;
    slatePlateGroup.add(slateInlayRing);

    tableGroup.add(slatePlateGroup);
    scene.add(tableGroup);

    // ----- ゾーン2：手前・控え玉置き場（黒檀染め古木＋実際にくり抜かれた6つの半球状スエード革ソケット穴） -----
    var trayGroup = new THREE.Group();
    trayGroup.position.set(0, 0.0, 1.68);
    trayGroup.add(makeContactAODisc(2.52, 0.64, 0.012, 0.88));

    var traySlotXs = [-1.75, -1.05, -0.35, 0.35, 1.05, 1.75];
    var socketHoleRadius = 0.245;
    var trayHoles = [];
    for (var hi = 0; hi < traySlotXs.length; hi++) {
      var hPath = new THREE.Path();
      hPath.absarc(traySlotXs[hi], 0.0, socketHoleRadius, 0, Math.PI * 2.0, true);
      trayHoles.push(hPath);
    }

    // 6穴が物理的に貫通開口した黒檀木枠 (4.65 × 0.96 × 0.15m)
    var trayFrameGeo = createBeveledSlabGeometry(4.65, 0.96, 0.145, 0.16, 0.022, 1.6, 0.4, trayHoles);
    var trayBody = enableShadowProps(new THREE.Mesh(trayFrameGeo, mats.ebonizedOak), true, true);
    trayBody.position.y = 0.018; // 上面 y ≈ 0.185m
    trayGroup.add(trayBody);

    // トレイ底板（穴の底を支える薄板）
    var trayBottom = enableShadowProps(
      new THREE.Mesh(createBeveledSlabGeometry(4.58, 0.90, 0.025, 0.14, 0.008, 1.5, 0.35), mats.ebonizedOak),
      true,
      true
    );
    trayBottom.position.y = 0.012;
    trayGroup.add(trayBottom);

    // 左右両端の鍛鉄持ち手ハンドル
    for (var thi = -1; thi <= 1; thi += 2) {
      var hCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(thi * 2.31, 0.11, -0.22),
        new THREE.Vector3(thi * 2.47, 0.13, -0.14),
        new THREE.Vector3(thi * 2.47, 0.13, 0.14),
        new THREE.Vector3(thi * 2.31, 0.11, 0.22)
      ]);
      var trayHandle = enableShadowProps(new THREE.Mesh(new THREE.TubeGeometry(hCurve, 16, 0.022, 10, false), mats.forgedIron), true, true);
      trayGroup.add(trayHandle);
    }

    // 実際に凹んだ半球状ダークスエード内張りカップ（内径 0.245m, 深さ 0.095m, 32分割）＋ 古青銅ベゼル環
    var suedeCupPts = [];
    for (var sci = 0; sci <= 14; sci++) {
      var st = sci / 14;
      var angS = st * Math.PI * 0.5;
      suedeCupPts.push(new THREE.Vector2(Math.sin(angS) * 0.244, -Math.cos(angS) * 0.095));
    }
    var suedeCupGeo = new THREE.LatheGeometry(suedeCupPts, 32);
    // LatheGeometry の内面（上向き凹面）に正しい上向き法線を持たせるため DoubleSide 設定
    var suedeCupMat = mats.darkSuede.clone();
    suedeCupMat.side = THREE.DoubleSide;

    var bezelPts = [
      new THREE.Vector2(0.226, -0.012),
      new THREE.Vector2(0.246, 0.014),
      new THREE.Vector2(0.274, 0.016),
      new THREE.Vector2(0.282, 0.0),
      new THREE.Vector2(0.246, -0.016)
    ];
    var bezelGeo = new THREE.LatheGeometry(bezelPts, 32);

    var traySocketPositions = [];
    for (var si = 0; si < traySlotXs.length; si++) {
      var sx = traySlotXs[si];
      var cupMesh = enableShadowProps(new THREE.Mesh(suedeCupGeo, suedeCupMat), false, true);
      cupMesh.position.set(sx, 0.184, 0);
      trayGroup.add(cupMesh);

      var bezelMesh = enableShadowProps(new THREE.Mesh(bezelGeo, mats.patinatedBronze), true, true);
      bezelMesh.position.set(sx, 0.186, 0);
      trayGroup.add(bezelMesh);

      // 控え玉中心ワールド座標（絶対不変アンカー y = 0.39, z = 1.68）
      traySocketPositions.push(new THREE.Vector3(sx, 0.39, 1.68));
    }
    scene.add(trayGroup);

    // =========================================================================
    // 奥の18枠「けんじゃの石の棚」：背板アルコーブ付き双翼キュリオ飾り戸棚 ＋ 3段別造形石座
    // =========================================================================
    var shelfGroup = new THREE.Group();
    shelfGroup.position.set(0, 0.0, -2.12);

    var shelfRows = [
      { y: 0.42, z: 0.12, xs: [-2.12, -1.24, 1.24, 2.12] },
      { y: 1.16, z: 0.04, xs: [-2.36, -1.68, -1.00, 1.00, 1.68, 2.36] },
      { y: 1.90, z: -0.04, xs: [-2.54, -1.96, -1.38, -0.80, 0.80, 1.38, 1.96, 2.54] }
    ];

    // 左右シンメトリーのアーチ型キュリオ戸棚ケース（奥行き0.18mの暗いビロード/粘板岩アルコーブ背板付き）
    function buildCurioCabinetWing(wingSign) {
      var cx = wingSign * 1.68;
      var wGrp = new THREE.Group();
      wGrp.position.set(cx, 0, 0);

      var ao = makeContactAODisc(1.42, 0.52, 0.008, 0.86);
      wGrp.add(ao);

      // 台座プリンス
      var plinth = enableShadowProps(
        new THREE.Mesh(createBeveledSlabGeometry(2.42, 0.62, 0.10, 0.08, 0.018, 1.2, 0.4), mats.ebonizedOak),
        true,
        true
      );
      plinth.position.set(0, 0.0, -0.04);
      wGrp.add(plinth);

      // 暗い粘板岩＆深紅ビロード背板（アルコーブ奥 z = -0.26）
      var backSlate = enableShadowProps(
        new THREE.Mesh(createBeveledSlabGeometry(2.34, 0.09, 2.32, 0.08, 0.016, 1.0, 1.0), mats.honedSlate),
        true,
        true
      );
      backSlate.position.set(0, 0.08, -0.29);
      wGrp.add(backSlate);

      var alcoveVelvetPanel = enableShadowProps(
        new THREE.Mesh(createBeveledSlabGeometry(2.14, 0.03, 2.12, 0.06, 0.008, 1.0, 1.0), mats.velvetCushion),
        false,
        true
      );
      alcoveVelvetPanel.position.set(0, 0.16, -0.235);
      wGrp.add(alcoveVelvetPanel);

      // 左右の側板（奥行 0.24m のアルコーブ囲み壁）
      var sidePanelGeo = createBeveledSlabGeometry(0.11, 0.34, 2.28, 0.04, 0.014, 0.3, 1.1);
      var sideOuter = enableShadowProps(new THREE.Mesh(sidePanelGeo, mats.agedOakTiled), true, true);
      sideOuter.position.set(wingSign * 1.16, 0.08, -0.14);
      var sideInner = enableShadowProps(new THREE.Mesh(sidePanelGeo, mats.agedOakTiled), true, true);
      sideInner.position.set(-wingSign * 1.08, 0.08, -0.14);
      wGrp.add(sideOuter, sideInner);

      // アーチ型上部モールディング冠板 (y = 2.36..2.62m)
      var crownArchShape = new THREE.Shape();
      crownArchShape.moveTo(-1.26, 0.0);
      crownArchShape.lineTo(1.26, 0.0);
      crownArchShape.lineTo(1.26, 0.14);
      for (var cai2 = 0; cai2 <= 18; cai2++) {
        var ct = cai2 / 18;
        var cxA = 1.22 - ct * 2.44;
        var cyA = 0.14 + Math.sin(ct * Math.PI) * 0.22;
        crownArchShape.lineTo(cxA, cyA);
      }
      crownArchShape.lineTo(-1.26, 0.14);
      crownArchShape.closePath();
      var crownGeo = new THREE.ExtrudeGeometry(crownArchShape, {
        depth: 0.42,
        bevelEnabled: true,
        bevelSegments: 3,
        steps: 1,
        bevelSize: 0.02,
        bevelThickness: 0.02
      });
      crownGeo.translate(0, 0, -0.21);
      applyNormalizedBoxUVs(crownGeo, 1.2, 0.4);
      var crownMesh = enableShadowProps(new THREE.Mesh(crownGeo, mats.agedOakTiled), true, true);
      crownMesh.position.set(0.04 * wingSign, 2.34, -0.12);
      wGrp.add(crownMesh);

      // 冠頂部の古青銅フィニアル飾り
      var finial = enableShadowProps(
        new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 1), mats.patinatedBronze),
        true,
        true
      );
      finial.scale.set(0.8, 1.45, 0.8);
      finial.position.set(0.04 * wingSign, 2.76, -0.12);
      wGrp.add(finial);

      shelfGroup.add(wGrp);
    }

    buildCurioCabinetWing(-1);
    buildCurioCabinetWing(1);

    // 3段の棚板 ＋ S字スクロール鍛鉄ブラケット ＋ 棚板端部の鍛鉄隅金具（計8箇所、36個金球鋲は完全廃止）
    var cornerStrapShelfGeo = createBeveledSlabGeometry(0.09, 0.14, 0.095, 0.012, 0.006, 0.2, 0.2);
    for (var sri = 0; sri < shelfRows.length; sri++) {
      var sr = shelfRows[sri];
      var wingW = sri === 0 ? 1.92 : (sri === 1 ? 2.24 : 2.56);
      var wingCenter = 1.68;

      for (var wSide = -1; wSide <= 1; wSide += 2) {
        var plank = enableShadowProps(
          new THREE.Mesh(createBeveledSlabGeometry(wingW, 0.48, 0.082, 0.06, 0.016, 1.1, 0.35), mats.agedOakTiled),
          true,
          true
        );
        plank.position.set(wSide * wingCenter, sr.y - 0.10, sr.z - 0.02);
        shelfGroup.add(plank);

        // S字スクロール鍛鉄ブラケット (TubeGeometry)
        var sBrCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(wSide * wingCenter, sr.y - 0.34, -0.22),
          new THREE.Vector3(wSide * wingCenter, sr.y - 0.22, -0.06),
          new THREE.Vector3(wSide * wingCenter, sr.y - 0.12, sr.z + 0.12)
        ]);
        var sBracket = enableShadowProps(
          new THREE.Mesh(new THREE.TubeGeometry(sBrCurve, 14, 0.024, 8, false), mats.forgedIron),
          true,
          true
        );
        shelfGroup.add(sBracket);

        // 棚板外端・内端の鍛鉄隅金具（上段と下段の外端・内端 計8箇所）
        if (sri === 0 || sri === 2) {
          for (var eSign = -1; eSign <= 1; eSign += 2) {
            var cStrap = enableShadowProps(new THREE.Mesh(cornerStrapShelfGeo, mats.forgedIron), true, true);
            cStrap.position.set(wSide * wingCenter + eSign * (wingW * 0.5 - 0.05), sr.y - 0.102, sr.z + 0.16);
            shelfGroup.add(cStrap);
          }
        }
      }
    }

    // 3段それぞれの段階別石座造形（同型18個の金円盤を廃止し、3種異素材＋個体回転差）
    var tier1SlatePts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.155, 0.0),
      new THREE.Vector2(0.17, 0.055),
      new THREE.Vector2(0.135, 0.095),
      new THREE.Vector2(0.105, 0.095),
      new THREE.Vector2(0.065, 0.055),
      new THREE.Vector2(0.0, 0.048)
    ];
    var tier1SlateDishGeo = new THREE.LatheGeometry(tier1SlatePts, 28);
    var tier1IronCollarGeo = new THREE.TorusGeometry(0.152, 0.014, 10, 24);
    tier1IronCollarGeo.rotateX(Math.PI * 0.5);

    var tier2CrownBasePts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.135, 0.0),
      new THREE.Vector2(0.095, 0.045),
      new THREE.Vector2(0.125, 0.105),
      new THREE.Vector2(0.085, 0.11),
      new THREE.Vector2(0.0, 0.08)
    ];
    var tier2CrownBaseGeo = new THREE.LatheGeometry(tier2CrownBasePts, 8);

    // 上段用：ゴシック8弁スカラップ透かし真鍮ベゼル＋中央深紅ビロードパッド
    var gothicBezelShape = new THREE.Shape();
    for (var gbi = 0; gbi <= 48; gbi++) {
      var ga = (gbi / 48) * Math.PI * 2.0;
      var gr = 0.165 + 0.018 * Math.cos(ga * 8.0);
      if (gbi === 0) gothicBezelShape.moveTo(Math.cos(ga) * gr, Math.sin(ga) * gr);
      else gothicBezelShape.lineTo(Math.cos(ga) * gr, Math.sin(ga) * gr);
    }
    var bezelHole = new THREE.Path();
    bezelHole.absarc(0, 0, 0.118, 0, Math.PI * 2.0, true);
    gothicBezelShape.holes.push(bezelHole);
    var tier3BezelGeo = new THREE.ExtrudeGeometry(gothicBezelShape, {
      depth: 0.042,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.008,
      bevelThickness: 0.008
    });
    tier3BezelGeo.rotateX(-Math.PI * 0.5);
    applyNormalizedBoxUVs(tier3BezelGeo, 0.5, 0.5);
    var tier3VelvetPadGeo = new THREE.SphereGeometry(0.116, 20, 12);

    var shelfSlotWorldPositions = [];
    for (var r = 0; r < shelfRows.length; r++) {
      var row = shelfRows[r];
      for (var c = 0; c < row.xs.length; c++) {
        var sx2 = row.xs[c];
        var mountGrp = new THREE.Group();
        mountGrp.position.set(sx2, row.y, row.z);
        // スロットごとに微細な回転オフセットを付与
        var slotSeed = r * 17 + c * 31 + 5;
        mountGrp.rotation.y = (seededUnit(slotSeed, 1) - 0.5) * 0.42;

        if (r === 0) {
          // 下段4枠：黒粘板岩の彫り込み石皿＋細い黒鉄リング
          var dish = enableShadowProps(new THREE.Mesh(tier1SlateDishGeo, mats.honedSlate), true, true);
          var ironRim = enableShadowProps(new THREE.Mesh(tier1IronCollarGeo, mats.forgedIron), true, true);
          ironRim.position.y = 0.072;
          mountGrp.add(dish, ironRim);
        } else if (r === 1) {
          // 中段6枠：古色青銅の4本爪クラウン石留め台座
          var cBase = enableShadowProps(new THREE.Mesh(tier2CrownBaseGeo, mats.patinatedBronze), true, true);
          mountGrp.add(cBase);
          for (var cl = 0; cl < 4; cl++) {
            var clAng = (cl / 4) * Math.PI * 2.0 + Math.PI * 0.25;
            var clawCurve = new THREE.CatmullRomCurve3([
              new THREE.Vector3(Math.cos(clAng) * 0.10, 0.07, Math.sin(clAng) * 0.10),
              new THREE.Vector3(Math.cos(clAng) * 0.145, 0.135, Math.sin(clAng) * 0.145),
              new THREE.Vector3(Math.cos(clAng) * 0.125, 0.195, Math.sin(clAng) * 0.125)
            ]);
            var claw = enableShadowProps(
              new THREE.Mesh(new THREE.TubeGeometry(clawCurve, 10, 0.014, 7, false), mats.patinatedBronze),
              true,
              true
            );
            mountGrp.add(claw);
          }
        } else {
          // 上段8枠：深紅ビロード敷きパッド＋古真鍮ゴシック透かしベゼル座（中央は暗い深紅窪み）
          var bezel = enableShadowProps(new THREE.Mesh(tier3BezelGeo, mats.patinatedBronze), true, true);
          bezel.position.y = 0.015;
          var vPad = enableShadowProps(new THREE.Mesh(tier3VelvetPadGeo, mats.velvetCushion), false, true);
          vPad.scale.set(1.0, 0.36, 1.0);
          vPad.position.y = 0.042;
          mountGrp.add(bezel, vPad);
        }

        shelfGroup.add(mountGrp);
        // 絶対不変アンカー座標を維持
        shelfSlotWorldPositions.push(new THREE.Vector3(sx2, row.y + 0.24, -2.12 + row.z));
      }
    }
    scene.add(shelfGroup);

    // =========================================================================
    // 天びん：多素材工芸化（獣脚青銅台座・黒檀挽物支柱・透かしランセット枠・酸化暗色皿内面）
    // =========================================================================
    var scaleRoot = new THREE.Group();
    scaleRoot.position.set(0, 0.0, 0.12); // 絶対不変アンカー
    scene.add(scaleRoot);

    var scaleContactAO = makeContactAODisc(0.96, 0.80, 0.092, 0.86);
    scaleRoot.add(scaleContactAO);

    // 3本のスクロール獣脚（台座下に明確な暗がり隙間を作る）＋ 古色鋳造青銅の段付きベル台座
    var footShape = new THREE.Shape();
    footShape.moveTo(0.28, 0.08);
    footShape.quadraticCurveTo(0.55, 0.12, 0.74, 0.0);
    footShape.lineTo(0.84, 0.0);
    footShape.quadraticCurveTo(0.86, 0.08, 0.76, 0.11);
    footShape.quadraticCurveTo(0.58, 0.22, 0.34, 0.20);
    footShape.closePath();
    var beastFootGeo = new THREE.ExtrudeGeometry(footShape, {
      depth: 0.13,
      bevelEnabled: true,
      bevelSegments: 3,
      steps: 1,
      bevelSize: 0.018,
      bevelThickness: 0.018
    });
    beastFootGeo.translate(0, 0, -0.065);
    applyNormalizedBoxUVs(beastFootGeo, 0.6, 0.3);

    for (var bfi = 0; bfi < 3; bfi++) {
      var bfYaw = (bfi / 3) * Math.PI * 2.0 + Math.PI * 0.5;
      var bFoot = enableShadowProps(new THREE.Mesh(beastFootGeo, mats.patinatedBronze), true, true);
      bFoot.position.y = 0.088; // 粘板岩プレート上面に接地
      bFoot.rotation.y = bfYaw;
      scaleRoot.add(bFoot);
    }

    var baseProfile = [
      new THREE.Vector2(0.0, 0.13),
      new THREE.Vector2(0.62, 0.13),
      new THREE.Vector2(0.66, 0.18),
      new THREE.Vector2(0.50, 0.24),
      new THREE.Vector2(0.42, 0.32),
      new THREE.Vector2(0.24, 0.38),
      new THREE.Vector2(0.0, 0.38)
    ];
    var scaleBaseMesh = enableShadowProps(new THREE.Mesh(new THREE.LatheGeometry(baseProfile, 40), mats.patinatedBronze), true, true);
    scaleRoot.add(scaleBaseMesh);

    var baseBrassTrim = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.51, 0.018, 12, 40), mats.burnishedBrass), true, true);
    baseBrassTrim.rotation.x = Math.PI * 0.5;
    baseBrassTrim.position.y = 0.235;
    scaleRoot.add(baseBrassTrim);

    var ironOuterPedestal = enableShadowProps(
      new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.055, 14, 44), mats.forgedIron),
      true,
      true
    );
    ironOuterPedestal.rotation.x = Math.PI * 0.5;
    ironOuterPedestal.position.y = 0.125;
    ironOuterPedestal.visible = false;
    scaleRoot.add(ironOuterPedestal);

    // 支柱中央下の「結晶座（聖杯座）」
    var crystalSeatGroup = new THREE.Group();
    crystalSeatGroup.position.set(0, 0.72, 0.18);
    scaleRoot.add(crystalSeatGroup);

    var chaliceProfile = [
      new THREE.Vector2(0.0, -0.32),
      new THREE.Vector2(0.16, -0.32),
      new THREE.Vector2(0.075, -0.15),
      new THREE.Vector2(0.10, -0.04),
      new THREE.Vector2(0.29, 0.06),
      new THREE.Vector2(0.34, 0.13),
      new THREE.Vector2(0.28, 0.135),
      new THREE.Vector2(0.19, 0.03),
      new THREE.Vector2(0.0, 0.01)
    ];
    var crystalChalice = enableShadowProps(new THREE.Mesh(new THREE.LatheGeometry(chaliceProfile, 36), mats.forgedIron), true, true);
    crystalSeatGroup.add(crystalChalice);

    for (var pri = 0; pri < 3; pri++) {
      var pAng = (pri / 3) * Math.PI * 2.0 + Math.PI * 0.5;
      var prongCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(Math.cos(pAng) * 0.23, 0.05, Math.sin(pAng) * 0.23),
        new THREE.Vector3(Math.cos(pAng) * 0.34, 0.22, Math.sin(pAng) * 0.34),
        new THREE.Vector3(Math.cos(pAng) * 0.24, 0.42, Math.sin(pAng) * 0.24)
      ]);
      var prongMesh = enableShadowProps(
        new THREE.Mesh(new THREE.TubeGeometry(prongCurve, 18, 0.021, 10, false), mats.patinatedBronze),
        true,
        true
      );
      crystalSeatGroup.add(prongMesh);
    }

    var crystalCoreAnchor = new THREE.Group();
    crystalCoreAnchor.position.set(0, 0.30, 0);
    crystalSeatGroup.add(crystalCoreAnchor);

    var crystalGlowLight = new THREE.PointLight(0xffd060, 0.0, 4.5);
    crystalGlowLight.position.set(0, 0.35, 0.2);
    crystalSeatGroup.add(crystalGlowLight);

    var growthOrbitRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.42, 0.015, 12, 40),
      mats.alignmentJewel.clone()
    );
    growthOrbitRing.rotation.x = Math.PI * 0.42;
    growthOrbitRing.visible = false;
    crystalCoreAnchor.add(growthOrbitRing);

    // 3素材構成の中心支柱（下部・上部＝古色青銅、中央握り y=0.68..1.48 ＝黒檀挽物木軸、節リング＝旋盤磨き真鍮）
    var centerPillar = new THREE.Group();
    centerPillar.position.set(0, 0.34, -0.05);
    scaleRoot.add(centerPillar);

    var lowerBronzePts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.165, 0.0),
      new THREE.Vector2(0.115, 0.18),
      new THREE.Vector2(0.145, 0.34),
      new THREE.Vector2(0.0, 0.35)
    ];
    centerPillar.add(enableShadowProps(new THREE.Mesh(new THREE.LatheGeometry(lowerBronzePts, 32), mats.patinatedBronze), true, true));

    // 黒檀挽物木軸 (ローカル y = 0.34..1.16 → ワールド y = 0.68..1.50)
    var woodGripPts = [
      new THREE.Vector2(0.0, 0.34),
      new THREE.Vector2(0.11, 0.34),
      new THREE.Vector2(0.095, 0.50),
      new THREE.Vector2(0.132, 0.75),
      new THREE.Vector2(0.092, 1.02),
      new THREE.Vector2(0.11, 1.16),
      new THREE.Vector2(0.0, 1.16)
    ];
    centerPillar.add(enableShadowProps(new THREE.Mesh(new THREE.LatheGeometry(woodGripPts, 32), mats.ebonizedOak), true, true));

    // 上部古色青銅シャフト (ローカル y = 1.16..2.36)
    var upperBronzePts = [
      new THREE.Vector2(0.0, 1.16),
      new THREE.Vector2(0.125, 1.16),
      new THREE.Vector2(0.088, 1.55),
      new THREE.Vector2(0.122, 1.88),
      new THREE.Vector2(0.078, 2.18),
      new THREE.Vector2(0.125, 2.34),
      new THREE.Vector2(0.0, 2.36)
    ];
    centerPillar.add(enableShadowProps(new THREE.Mesh(new THREE.LatheGeometry(upperBronzePts, 32), mats.patinatedBronze), true, true));

    // 旋盤磨き真鍮の節リング4箇所
    var collarYs = [0.35, 0.75, 1.16, 1.88];
    var collarRadii = [0.138, 0.140, 0.134, 0.130];
    for (var cli = 0; cli < collarYs.length; cli++) {
      var colRing = enableShadowProps(
        new THREE.Mesh(new THREE.TorusGeometry(collarRadii[cli], 0.020, 12, 32), mats.burnishedBrass),
        true,
        true
      );
      colRing.rotation.x = Math.PI * 0.5;
      colRing.position.y = collarYs[cli];
      centerPillar.add(colRing);
    }

    // 段階3専用の天球儀装飾リング
    var stage3ArmillaryGroup = new THREE.Group();
    var armRing1 = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.024, 14, 48), mats.burnishedBrass), true, true);
    var armRing2 = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.019, 12, 44), mats.forgedIron), true, true);
    armRing2.rotation.y = Math.PI * 0.35;
    stage3ArmillaryGroup.add(armRing1, armRing2);
    stage3ArmillaryGroup.visible = false;
    scaleRoot.add(stage3ArmillaryGroup);

    // 支点（Fulcrum）：透かし彫りランセット枠 (ExtrudeGeometry) ＋ 菱形断面ベベル指針
    var fulcrumGroup = new THREE.Group();
    fulcrumGroup.position.set(0, 2.52, 0.0);
    scaleRoot.add(fulcrumGroup);

    var lancetShape = new THREE.Shape();
    lancetShape.moveTo(-0.24, -0.06);
    lancetShape.quadraticCurveTo(-0.28, 0.16, 0.0, 0.42);
    lancetShape.quadraticCurveTo(0.28, 0.16, 0.24, -0.06);
    lancetShape.lineTo(0.14, -0.10);
    lancetShape.lineTo(-0.14, -0.10);
    lancetShape.closePath();

    var lancetCut = new THREE.Path();
    lancetCut.moveTo(-0.14, -0.02);
    lancetCut.quadraticCurveTo(0.0, 0.26, 0.0, 0.28);
    lancetCut.quadraticCurveTo(0.0, 0.26, 0.14, -0.02);
    lancetCut.closePath();
    lancetShape.holes.push(lancetCut);

    var lancetGeo = new THREE.ExtrudeGeometry(lancetShape, {
      depth: 0.09,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.012,
      bevelThickness: 0.012
    });
    lancetGeo.translate(0, 0, -0.045);
    applyNormalizedBoxUVs(lancetGeo, 0.5, 0.5);
    var lancetBracket = enableShadowProps(new THREE.Mesh(lancetGeo, mats.patinatedBronze), true, true);
    fulcrumGroup.add(lancetBracket);

    // 菱形断面ベベル指針ジオメトリ生成
    function buildBeveledLozengeNeedleGeo(halfW, len) {
      var ns = new THREE.Shape();
      ns.moveTo(0, 0);
      ns.lineTo(halfW, len * 0.26);
      ns.lineTo(0, len);
      ns.lineTo(-halfW, len * 0.26);
      ns.closePath();
      var ng = new THREE.ExtrudeGeometry(ns, {
        depth: 0.014,
        bevelEnabled: true,
        bevelSegments: 2,
        steps: 1,
        bevelSize: 0.010,
        bevelThickness: 0.014
      });
      ng.translate(0, 0, -0.007);
      return applyNormalizedBoxUVs(ng, 0.3, 0.3);
    }

    var fixedPointer = enableShadowProps(new THREE.Mesh(buildBeveledLozengeNeedleGeo(0.036, 0.16), mats.burnishedBrass), true, true);
    fixedPointer.rotation.z = Math.PI;
    fixedPointer.position.set(0, 0.36, 0.062);
    fulcrumGroup.add(fixedPointer);

    var levelJewelMesh = enableShadowProps(new THREE.Mesh(new THREE.OctahedronGeometry(0.072, 1), mats.alignmentJewel), true, true);
    levelJewelMesh.position.set(0, 0.46, 0.05);
    fulcrumGroup.add(levelJewelMesh);

    var beamPivot = new THREE.Group();
    fulcrumGroup.add(beamPivot);

    var movingPointer = enableShadowProps(new THREE.Mesh(buildBeveledLozengeNeedleGeo(0.038, 0.21), mats.burnishedBrass), true, true);
    movingPointer.position.set(0, 0.0, 0.062);
    beamPivot.add(movingPointer);

    var fulcrumHub = enableShadowProps(new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.088, 0.15, 24), mats.burnishedBrass), true, true);
    fulcrumHub.rotation.x = Math.PI * 0.5;
    beamPivot.add(fulcrumHub);

    var beamVisualHolder = new THREE.Group();
    beamPivot.add(beamVisualHolder);

    var panLeftGroup = new THREE.Group();
    var panRightGroup = new THREE.Group();
    scaleRoot.add(panLeftGroup);
    scaleRoot.add(panRightGroup);

    // 吊り皿構築（外側＋折り返し縁＝磨き真鍮、内側凹面＝酸化暗色青銅、吊り鎖＝1リンクずつ古色明度差）
    function buildPanVisual(panRadius, panDepth) {
      var g = new THREE.Group();

      // 外側真鍮ボウル＆折り返しリム (48分割)
      var outerPts = [];
      var segs = 18;
      for (var i = 0; i <= segs; i++) {
        var t = i / segs;
        var r = t * panRadius;
        var y = -panDepth * (1.0 - t * t);
        outerPts.push(new THREE.Vector2(r, y));
      }
      outerPts.push(new THREE.Vector2(panRadius + 0.048, 0.034));
      outerPts.push(new THREE.Vector2(panRadius + 0.018, 0.052));
      outerPts.push(new THREE.Vector2(panRadius - 0.032, 0.042));
      outerPts.push(new THREE.Vector2(panRadius - 0.042, 0.015));
      var outerBowl = enableShadowProps(
        new THREE.Mesh(new THREE.LatheGeometry(outerPts, 48), mats.burnishedBrass),
        true,
        true
      );
      g.add(outerBowl);

      // 玉が乗る内側酸化暗色青銅ライナー（金色の照り返しを抑え、乗った色玉を鮮明に際立たせる）
      var innerPts = [];
      for (var j = 0; j <= segs; j++) {
        var t2 = j / segs;
        var r2 = t2 * (panRadius - 0.036);
        var y2 = -panDepth * (1.0 - t2 * t2) + 0.024;
        innerPts.push(new THREE.Vector2(r2, y2));
      }
      var innerLinerMat = mats.oxidizedPanInner.clone();
      innerLinerMat.side = THREE.DoubleSide;
      var innerLiner = enableShadowProps(
        new THREE.Mesh(new THREE.LatheGeometry(innerPts, 48), innerLinerMat),
        false,
        true
      );
      g.add(innerLiner);

      // 上部吊りフック集合リング＋鍛造S字フック (TubeGeometry)
      var topHookRing = enableShadowProps(
        new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.018, 12, 24), mats.patinatedBronze),
        true,
        true
      );
      topHookRing.position.y = 1.14;
      g.add(topHookRing);

      var sHookCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 1.12, -0.02),
        new THREE.Vector3(0.042, 1.15, 0),
        new THREE.Vector3(-0.038, 1.20, 0),
        new THREE.Vector3(0.01, 1.23, 0.01)
      ]);
      var sHookMesh = enableShadowProps(
        new THREE.Mesh(new THREE.TubeGeometry(sHookCurve, 16, 0.014, 8, false), mats.forgedIron),
        true,
        true
      );
      g.add(sHookMesh);

      // 3本×8リンク＝24リンクの鎖（setColorAt で1個ずつ 0.80〜1.05 の古色明度差を付与、castShadow 有効）
      var chainLinksPerStrand = 8;
      var totalLinks = 3 * chainLinksPerStrand;
      var linkGeo = new THREE.TorusGeometry(0.040, 0.012, 10, 18);
      var chainInst = enableShadowProps(new THREE.InstancedMesh(linkGeo, mats.chainBrassInstanced, totalLinks), true, true);
      var liIdx = 0;
      for (var st = 0; st < 3; st++) {
        var ang = (st / 3) * Math.PI * 2.0;
        var bx = Math.cos(ang) * (panRadius * 0.96);
        var bz = Math.sin(ang) * (panRadius * 0.96);
        for (var lk = 0; lk < chainLinksPerStrand; lk++) {
          var frac = (lk + 0.5) / chainLinksPerStrand;
          var lx = bx * (1.0 - frac);
          var lz = bz * (1.0 - frac);
          var ly = 0.045 + frac * 1.08;
          var rot = new THREE.Euler(0.22 * (1 - frac), ang + (lk % 2) * (Math.PI * 0.5), 0);
          setInstanceTransform(chainInst, liIdx, new THREE.Vector3(lx, ly, lz), rot, new THREE.Vector3(1, 1.32, 1));
          var patLum = 0.80 + seededUnit(st * 19 + lk * 7 + 3, 1) * 0.25;
          chainInst.setColorAt(liIdx, new THREE.Color().setRGB(patLum, patLum * 0.96, patLum * 0.88));
          liIdx++;
        }
      }
      chainInst.instanceMatrix.needsUpdate = true;
      if (chainInst.instanceColor) chainInst.instanceColor.needsUpdate = true;
      g.add(chainInst);

      return g;
    }

    var currentVisualArmSpan = 1.54;
    var currentPanRadius = 0.58;
    var currentHangHeight = 1.18;

    function rebuildScaleForStage(stageIndex) {
      while (beamVisualHolder.children.length > 0) {
        beamVisualHolder.remove(beamVisualHolder.children[0]);
      }
      while (panLeftGroup.children.length > 0) {
        panLeftGroup.remove(panLeftGroup.children[0]);
      }
      while (panRightGroup.children.length > 0) {
        panRightGroup.remove(panRightGroup.children[0]);
      }

      var armSpan, panR, panD, pillarScaleY, fulcrumY;
      if (stageIndex === 0) {
        armSpan = 1.54;
        panR = 0.58;
        panD = 0.13;
        pillarScaleY = 0.90;
        fulcrumY = 2.42;
        ironOuterPedestal.visible = false;
        stage3ArmillaryGroup.visible = false;
        scaleContactAO.scale.set(0.95, 1, 0.95);
      } else if (stageIndex === 1) {
        armSpan = 1.98;
        panR = 0.72;
        panD = 0.17;
        pillarScaleY = 1.04;
        fulcrumY = 2.74;
        ironOuterPedestal.visible = true;
        stage3ArmillaryGroup.visible = false;
        scaleContactAO.scale.set(1.20, 1, 1.20);
      } else {
        armSpan = 2.22;
        panR = 0.78;
        panD = 0.19;
        pillarScaleY = 1.10;
        fulcrumY = 2.88;
        ironOuterPedestal.visible = true;
        stage3ArmillaryGroup.visible = true;
        stage3ArmillaryGroup.position.set(0, fulcrumY, -0.02);
        scaleContactAO.scale.set(1.28, 1, 1.28);
      }

      currentVisualArmSpan = armSpan;
      currentPanRadius = panR;
      centerPillar.scale.set(1 + stageIndex * 0.10, pillarScaleY, 1 + stageIndex * 0.10);
      fulcrumGroup.position.y = fulcrumY;

      var archLift = 0.085 + stageIndex * 0.04;
      var beamCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-armSpan, 0.0, 0),
        new THREE.Vector3(-armSpan * 0.55, archLift, 0),
        new THREE.Vector3(0, 0.015, 0),
        new THREE.Vector3(armSpan * 0.55, archLift, 0),
        new THREE.Vector3(armSpan, 0.0, 0)
      ]);
      var beamTube = enableShadowProps(
        new THREE.Mesh(new THREE.TubeGeometry(beamCurve, 48, 0.044 + stageIndex * 0.007, 16, false), mats.burnishedBrass),
        true,
        true
      );
      beamVisualHolder.add(beamTube);

      // 竿の節カラー（青銅アクセント）
      for (var bci = -1; bci <= 1; bci += 2) {
        var bCollar = enableShadowProps(
          new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.016, 10, 20), mats.patinatedBronze),
          true,
          true
        );
        bCollar.rotation.y = Math.PI * 0.5;
        bCollar.position.set(bci * armSpan * 0.52, archLift * 0.96, 0);
        beamVisualHolder.add(bCollar);
      }

      // 下部トラス補強リブ（黒鉄コントラスト）
      var lowerCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-armSpan * 0.88, -0.02, 0),
        new THREE.Vector3(-armSpan * 0.36, -0.13 - stageIndex * 0.02, 0),
        new THREE.Vector3(0, -0.03, 0),
        new THREE.Vector3(armSpan * 0.36, -0.13 - stageIndex * 0.02, 0),
        new THREE.Vector3(armSpan * 0.88, -0.02, 0)
      ]);
      var lowerRib = enableShadowProps(
        new THREE.Mesh(new THREE.TubeGeometry(lowerCurve, 36, 0.020, 10, false), mats.forgedIron),
        true,
        true
      );
      beamVisualHolder.add(lowerRib);

      // 竿両端の青銅フィニアル＆鍛造吊り環アイレット
      var tipProfile = [
        new THREE.Vector2(0.0, -0.06),
        new THREE.Vector2(0.065, -0.02),
        new THREE.Vector2(0.082, 0.03),
        new THREE.Vector2(0.035, 0.09),
        new THREE.Vector2(0.0, 0.12)
      ];
      var tipGeo = new THREE.LatheGeometry(tipProfile, 24);
      var tipL = enableShadowProps(new THREE.Mesh(tipGeo, mats.patinatedBronze), true, true);
      tipL.position.set(-armSpan, 0, 0);
      var tipR = enableShadowProps(new THREE.Mesh(tipGeo, mats.patinatedBronze), true, true);
      tipR.position.set(armSpan, 0, 0);
      beamVisualHolder.add(tipL, tipR);

      var panVisualL = buildPanVisual(panR, panD);
      var panVisualR = buildPanVisual(panR, panD);
      panLeftGroup.add(panVisualL);
      panRightGroup.add(panVisualR);

      panLeftGroup.userData.orbHolder = new THREE.Group();
      panRightGroup.userData.orbHolder = new THREE.Group();
      panLeftGroup.add(panLeftGroup.userData.orbHolder);
      panRightGroup.add(panRightGroup.userData.orbHolder);
    }

    rebuildScaleForStage(0);

    // =========================================================================
    // ゾーン3：右脇・タマゴの聖域台座（蛇紋岩大理石段付き台座＋天文真鍮環＋3本猫脚ゴブレット＋天然水晶冠）
    // =========================================================================
    var eggAltarGroup = new THREE.Group();
    eggAltarGroup.position.set(3.85, 0.0, -0.68); // 絶対不変アンカー
    scene.add(eggAltarGroup);

    eggAltarGroup.add(makeContactAODisc(1.06, 1.06, 0.006, 0.88));

    // 研磨蛇紋岩大理石の段付き円形祭壇石 (LatheGeometry 48分割、外段半径0.94m/上段外径1.08m、高さ0.085m)
    var serpPlinthPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.95, 0.0),
      new THREE.Vector2(0.93, 0.042),
      new THREE.Vector2(0.58, 0.046),
      new THREE.Vector2(0.54, 0.085),
      new THREE.Vector2(0.0, 0.085)
    ];
    var serpPlinth = enableShadowProps(
      new THREE.Mesh(new THREE.LatheGeometry(serpPlinthPts, 48), mats.serpentineMarble),
      true,
      true
    );
    eggAltarGroup.add(serpPlinth);

    // 象嵌された天文目盛り真鍮リング (半径 0.90m ＋ 12方位目盛り)
    var astroRing = enableShadowProps(
      new THREE.Mesh(new THREE.TorusGeometry(0.90, 0.013, 10, 64), mats.burnishedBrass),
      false,
      true
    );
    astroRing.rotation.x = Math.PI * 0.5;
    astroRing.position.y = 0.045;
    eggAltarGroup.add(astroRing);

    var astroTickInst = enableShadowProps(
      new THREE.InstancedMesh(createBeveledSlabGeometry(0.024, 0.09, 0.008, 0.004, 0.002, 0.2, 0.2), mats.burnishedBrass, 12),
      false,
      true
    );
    for (var ati = 0; ati < 12; ati++) {
      var aAng = (ati / 12) * Math.PI * 2.0;
      setInstanceTransform(
        astroTickInst,
        ati,
        new THREE.Vector3(Math.cos(aAng) * 0.85, 0.044, Math.sin(aAng) * 0.85),
        new THREE.Euler(0, -aAng + Math.PI * 0.5, 0),
        new THREE.Vector3(1, 1, 1)
      );
    }
    astroTickInst.instanceMatrix.needsUpdate = true;
    eggAltarGroup.add(astroTickInst);

    // 3本猫脚の古青銅ゴブレット巣座
    var gobletCupPts = [
      new THREE.Vector2(0.0, 0.34),
      new THREE.Vector2(0.22, 0.36),
      new THREE.Vector2(0.48, 0.54),
      new THREE.Vector2(0.66, 0.74),
      new THREE.Vector2(0.56, 0.75),
      new THREE.Vector2(0.38, 0.56),
      new THREE.Vector2(0.0, 0.52)
    ];
    var nestPedestal = enableShadowProps(
      new THREE.Mesh(new THREE.LatheGeometry(gobletCupPts, 48), mats.patinatedBronze),
      true,
      true
    );
    eggAltarGroup.add(nestPedestal);

    for (var nli = 0; nli < 3; nli++) {
      var nlAng = (nli / 3) * Math.PI * 2.0 + 0.35;
      var cabCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(Math.cos(nlAng) * 0.48, 0.085, Math.sin(nlAng) * 0.48),
        new THREE.Vector3(Math.cos(nlAng) * 0.54, 0.20, Math.sin(nlAng) * 0.54),
        new THREE.Vector3(Math.cos(nlAng) * 0.32, 0.35, Math.sin(nlAng) * 0.32),
        new THREE.Vector3(Math.cos(nlAng) * 0.44, 0.54, Math.sin(nlAng) * 0.44)
      ]);
      var cabLeg = enableShadowProps(
        new THREE.Mesh(new THREE.TubeGeometry(cabCurve, 20, 0.052, 12, false), mats.patinatedBronze),
        true,
        true
      );
      eggAltarGroup.add(cabLeg);
    }

    var nestBrassRim = enableShadowProps(
      new THREE.Mesh(new THREE.TorusGeometry(0.63, 0.036, 16, 48), mats.burnishedBrass),
      true,
      true
    );
    nestBrassRim.rotation.x = Math.PI * 0.5;
    nestBrassRim.position.y = 0.745;
    eggAltarGroup.add(nestBrassRim);

    // ひだ折りプリーツ造形を施した深紅ビロードクッション (48 × 24分割 + 頂点変位)
    var cushionGeo = new THREE.TorusGeometry(0.43, 0.145, 24, 48);
    var cPos = cushionGeo.attributes.position;
    for (var cpi = 0; cpi < cPos.count; cpi++) {
      var cxp = cPos.getX(cpi), cyp = cPos.getY(cpi), czp = cPos.getZ(cpi);
      var cAngle = Math.atan2(cyp, cxp);
      var fold = 1.0 + 0.065 * Math.sin(cAngle * 16.0);
      cPos.setXYZ(cpi, cxp * fold, cyp * fold, czp * (0.86 + 0.12 * Math.cos(cAngle * 16.0)));
    }
    cushionGeo.computeVertexNormals();
    var nestVelvetCushion = enableShadowProps(new THREE.Mesh(cushionGeo, mats.velvetCushion), true, true);
    nestVelvetCushion.rotation.x = Math.PI * 0.5;
    nestVelvetCushion.position.y = 0.67;
    eggAltarGroup.add(nestVelvetCushion);

    // 高分割タマゴ回転体 (56プロファイル × 64分割)
    var eggPivot = new THREE.Group();
    eggPivot.position.set(0, 0.73, 0);
    eggAltarGroup.add(eggPivot);

    var eggPts = [];
    var eggH = 1.18;
    var eggR = 0.46;
    for (var ei = 0; ei <= 56; ei++) {
      var et = ei / 56;
      var thetaE = et * Math.PI;
      var radE = eggR * Math.sin(thetaE) * (1.0 + 0.18 * Math.cos(thetaE));
      var yE = (1.0 - Math.cos(thetaE)) * 0.5 * eggH;
      eggPts.push(new THREE.Vector2(Math.max(0.0, radE), yE));
    }
    var eggMesh = enableShadowProps(new THREE.Mesh(new THREE.LatheGeometry(eggPts, 64), mats.eggShell), true, true);
    eggMesh.userData.isEgg = true;
    eggPivot.add(eggMesh);

    var eggPointLight = new THREE.PointLight(0xffdfb0, 0.42, 5.0);
    eggPointLight.position.set(0, 1.35, 0.45);
    eggAltarGroup.add(eggPointLight);

    // タマゴ分岐形態A：真珠オーラリング＆8連真珠粒
    var eggPearlHaloGroup = new THREE.Group();
    eggPearlHaloGroup.position.y = 0.56;
    eggPearlHaloGroup.visible = false;
    var haloRing1 = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.018, 14, 48), mats.burnishedBrass), true, true);
    haloRing1.rotation.x = Math.PI * 0.42;
    eggPearlHaloGroup.add(haloRing1);
    var haloPearls = [];
    for (var hpi = 0; hpi < 8; hpi++) {
      var hpAng = (hpi / 8) * Math.PI * 2.0;
      var pearl = enableShadowProps(new THREE.Mesh(new THREE.SphereGeometry(0.056, 20, 16), mats.alignmentJewel), true, true);
      pearl.position.set(Math.cos(hpAng) * 0.62, Math.sin(hpAng) * 0.12, Math.sin(hpAng) * 0.62);
      eggPearlHaloGroup.add(pearl);
      haloPearls.push(pearl);
    }
    eggPivot.add(eggPearlHaloGroup);

    // タマゴ分岐形態B：非対称六角柱面・菱面体頂点を持つ天然水晶クラスター冠 (長さ 0.18〜0.46m の個体差、castShadow 有効)
    var eggCrystalCrownGroup = new THREE.Group();
    eggCrystalCrownGroup.visible = false;
    eggPivot.add(eggCrystalCrownGroup);

    var crownSpireMeshes = [];
    var crownSpecs = [
      { ang: 0.0,  rad: 0.0,  len: 0.46, r: 0.088, tilt: 0.06, seed: 501 },
      { ang: 0.35, rad: 0.15, len: 0.36, r: 0.068, tilt: 0.38, seed: 509 },
      { ang: 1.62, rad: 0.18, len: 0.28, r: 0.058, tilt: 0.46, seed: 521 },
      { ang: 2.85, rad: 0.16, len: 0.39, r: 0.072, tilt: 0.36, seed: 533 },
      { ang: 4.10, rad: 0.19, len: 0.23, r: 0.052, tilt: 0.52, seed: 547 },
      { ang: 5.25, rad: 0.16, len: 0.32, r: 0.062, tilt: 0.42, seed: 563 }
    ];
    for (var csi = 0; csi < crownSpecs.length; csi++) {
      var cs = crownSpecs[csi];
      var spireGrp = new THREE.Group();
      var qMesh = enableShadowProps(
        new THREE.Mesh(createNaturalQuartzPrismGeometry(cs.r, cs.len, cs.seed, false), mats.crystalMaterials.yellow),
        true,
        true
      );
      spireGrp.add(qMesh);
      if (csi === 0) {
        spireGrp.position.set(0, eggH + 0.05, 0);
        spireGrp.rotation.z = 0.06;
      } else {
        spireGrp.position.set(Math.cos(cs.ang) * cs.rad, eggH - 0.05, Math.sin(cs.ang) * cs.rad);
        spireGrp.rotation.z = -Math.cos(cs.ang) * cs.tilt;
        spireGrp.rotation.x = Math.sin(cs.ang) * cs.tilt;
      }
      eggCrystalCrownGroup.add(spireGrp);
      crownSpireMeshes.push(qMesh);
    }

    var flankCrystalGroups = [];
    for (var fci = 0; fci < 6; fci++) {
      var fAng = (fci / 6) * Math.PI * 2.0 + 0.32;
      var fg = new THREE.Group();
      var mainLen = 0.24 + (fci % 3) * 0.065; // 0.24〜0.37m
      var subLen = 0.18 + ((fci + 1) % 2) * 0.04; // 0.18〜0.22m
      var fcMain = enableShadowProps(
        new THREE.Mesh(createNaturalQuartzPrismGeometry(0.056, mainLen, 601 + fci * 13, false), mats.crystalMaterials.purple),
        true,
        true
      );
      var fcSub = enableShadowProps(
        new THREE.Mesh(createNaturalQuartzPrismGeometry(0.038, subLen, 701 + fci * 17, false), mats.crystalMaterials.purple),
        true,
        true
      );
      fcSub.position.set(0.035, -0.02, 0.025);
      fcSub.rotation.z = 0.38;
      fcSub.rotation.x = -0.24;
      fg.add(fcMain, fcSub);
      fg.position.set(Math.cos(fAng) * 0.41, 0.46 + (fci % 2) * 0.22, Math.sin(fAng) * 0.41);
      fg.rotation.z = -Math.cos(fAng) * 0.86;
      fg.rotation.x = Math.sin(fAng) * 0.86;
      fg.visible = false;
      eggCrystalCrownGroup.add(fg);
      flankCrystalGroups.push({ group: fg, meshes: [fcMain, fcSub] });
    }

    // =========================================================================
    // ゾーン4：左脇・鍛金古銅受け皿 ＋ 羊皮紙巻物 ＋ 透明屈折水盤 ＋ 挽物バラスター砂時計 ＋ 真鍮燭台
    // =========================================================================
    var leftUtilityGroup = new THREE.Group();

    // 鍛金古銅の縁付き受け皿トレイ (1.82 × 2.72 × 0.03m, 水盤と砂時計の下敷き)
    var copperTrayBase = enableShadowProps(
      new THREE.Mesh(createBeveledSlabGeometry(1.82, 2.72, 0.022, 0.18, 0.008, 1.0, 1.4), mats.agedCopper),
      true,
      true
    );
    copperTrayBase.position.set(-3.82, 0.002, 0.13);
    leftUtilityGroup.add(copperTrayBase);

    // 銅トレイ外周の立ち上がり縁リム
    var trayRimHole = makeRoundedRectShape(1.66, 2.56, 0.14);
    var copperRimGeo = createBeveledSlabGeometry(1.84, 2.74, 0.034, 0.18, 0.008, 1.0, 1.4, [trayRimHole]);
    var copperTrayRim = enableShadowProps(new THREE.Mesh(copperRimGeo, mats.agedCopper), true, true);
    copperTrayRim.position.set(-3.82, 0.012, 0.13);
    leftUtilityGroup.add(copperTrayRim);

    // 丸まった羊皮紙巻物 ＋ 深紅封蝋印（斜め配置）
    var scrollGrp = new THREE.Group();
    scrollGrp.position.set(-3.26, 0.058, 0.16);
    scrollGrp.rotation.y = 0.42;
    var scrollRoll1 = enableShadowProps(
      new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.56, 18, 1, true), mats.parchment),
      true,
      true
    );
    scrollRoll1.rotation.z = Math.PI * 0.5;
    var scrollSheet = enableShadowProps(
      new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.54, 18, 1, true, -0.45, 1.15), mats.parchment),
      true,
      true
    );
    scrollSheet.rotation.z = Math.PI * 0.5;
    scrollSheet.position.set(0, -0.11, 0.12);
    var waxSeal = enableShadowProps(
      new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.050, 0.016, 16), mats.crimsonRunner),
      true,
      true
    );
    waxSeal.position.set(0.04, 0.038, 0.10);
    scrollGrp.add(scrollRoll1, scrollSheet, waxSeal);
    leftUtilityGroup.add(scrollGrp);
    scene.add(leftUtilityGroup);

    // 水盤 (basinGroup at (-3.88, 0.0, -0.82) — 内側底面を y=0.07m まで深く抉り、底の小石が透明水面越しに透けて見える)
    var basinGroup = new THREE.Group();
    basinGroup.position.set(-3.88, 0.0, -0.82); // 絶対不変アンカー
    basinGroup.add(makeContactAODisc(0.76, 0.76, 0.032, 0.84));

    var basinPts = [
      new THREE.Vector2(0.0, 0.025),
      new THREE.Vector2(0.56, 0.025),
      new THREE.Vector2(0.49, 0.11),
      new THREE.Vector2(0.68, 0.29),
      new THREE.Vector2(0.73, 0.40),
      new THREE.Vector2(0.64, 0.415),
      new THREE.Vector2(0.58, 0.34),
      new THREE.Vector2(0.50, 0.12),
      new THREE.Vector2(0.36, 0.072),
      new THREE.Vector2(0.0, 0.070)
    ];
    var basinMat = mats.honedSlate.clone();
    basinMat.side = THREE.DoubleSide;
    var stoneBasin = enableShadowProps(new THREE.Mesh(new THREE.LatheGeometry(basinPts, 48), basinMat), true, true);
    basinGroup.add(stoneBasin);

    // 濡れた暗色石肌＋コースティクス底面 (y = 0.074m)
    var submergedBed = enableShadowProps(new THREE.Mesh(new THREE.CircleGeometry(0.46, 36), mats.wetStoneBed), false, true);
    submergedBed.rotation.x = -Math.PI * 0.5;
    submergedBed.position.y = 0.075;
    basinGroup.add(submergedBed);

    // 水底に沈んだ7個の小石・鉱石片（水面越しに明確に視認可能）
    var pebbleSpecs = [
      { x: -0.14, z: -0.08, rx: 0.085, ry: 0.048, rz: 0.068, mat: mats.orbMaterials.blue },
      { x: 0.16,  z: 0.06,  rx: 0.076, ry: 0.044, rz: 0.062, mat: mats.orbMaterials.green },
      { x: -0.03, z: 0.17,  rx: 0.064, ry: 0.042, rz: 0.055, mat: mats.serpentineMarble },
      { x: 0.08,  z: -0.16, rx: 0.070, ry: 0.052, rz: 0.058, mat: mats.crystalMaterials.yellow },
      { x: -0.22, z: 0.10,  rx: 0.058, ry: 0.036, rz: 0.048, mat: mats.weatheredLimestone },
      { x: 0.23,  z: -0.09, rx: 0.052, ry: 0.034, rz: 0.046, mat: mats.patinatedBronze },
      { x: 0.01,  z: -0.01, rx: 0.062, ry: 0.046, rz: 0.052, mat: mats.crystalMaterials.purple }
    ];
    var subPebbleGeo = new THREE.DodecahedronGeometry(1.0, 1);
    for (var pbi = 0; pbi < pebbleSpecs.length; pbi++) {
      var ps = pebbleSpecs[pbi];
      var pMesh = enableShadowProps(new THREE.Mesh(subPebbleGeo, ps.mat), true, true);
      pMesh.position.set(ps.x, 0.074 + ps.ry * 0.65, ps.z);
      pMesh.scale.set(ps.rx, ps.ry, ps.rz);
      pMesh.rotation.set(pbi * 0.7, pbi * 1.3, 0.2);
      basinGroup.add(pMesh);
    }

    // 真に透明な屈折水面メッシュ (y = 0.34m, castShadow = false)
    var waterDisc = new THREE.Mesh(new THREE.CircleGeometry(0.595, 48), mats.waterSurface);
    waterDisc.rotation.x = -Math.PI * 0.5;
    waterDisc.position.y = 0.34;
    waterDisc.castShadow = false;
    waterDisc.receiveShadow = true;
    waterDisc.renderOrder = 2;
    basinGroup.add(waterDisc);
    scene.add(basinGroup);

    // 砂時計 (hourglassRoot at (-3.72, 0.0, 1.08) — 面取り六角形古青銅上下板＋挽物装飾バラスター支柱3本＋透明吹きガラス＆落下金砂糸)
    var hourglassRoot = new THREE.Group();
    hourglassRoot.position.set(-3.72, 0.0, 1.08); // 絶対不変アンカー
    hourglassRoot.add(makeContactAODisc(0.44, 0.44, 0.032, 0.84));

    var hourglassFlipPivot = new THREE.Group();
    hourglassFlipPivot.position.y = 0.49;
    hourglassRoot.add(hourglassFlipPivot);

    // 面取り六角形の古青銅上下板
    var hexCapShape = new THREE.Shape();
    for (var hxi = 0; hxi < 6; hxi++) {
      var hxAng = (hxi / 6) * Math.PI * 2.0;
      var hxp = Math.cos(hxAng) * 0.30;
      var hyp = Math.sin(hxAng) * 0.30;
      if (hxi === 0) hexCapShape.moveTo(hxp, hyp);
      else hexCapShape.lineTo(hxp, hyp);
    }
    hexCapShape.closePath();
    var hexCapGeo = new THREE.ExtrudeGeometry(hexCapShape, {
      depth: 0.048,
      bevelEnabled: true,
      bevelSegments: 3,
      steps: 1,
      bevelSize: 0.014,
      bevelThickness: 0.014
    });
    hexCapGeo.rotateX(-Math.PI * 0.5);
    applyNormalizedBoxUVs(hexCapGeo, 0.6, 0.6);

    var hgTopCap = enableShadowProps(new THREE.Mesh(hexCapGeo, mats.patinatedBronze), true, true);
    hgTopCap.position.y = 0.40;
    var hgBotCap = enableShadowProps(new THREE.Mesh(hexCapGeo, mats.patinatedBronze), true, true);
    hgBotCap.position.y = -0.45;
    hourglassFlipPivot.add(hgTopCap, hgBotCap);

    // 挽物装飾バラスター支柱3本 (LatheGeometry 20分割)
    var hgBalusterPts = [
      new THREE.Vector2(0.0, -0.40),
      new THREE.Vector2(0.032, -0.40),
      new THREE.Vector2(0.020, -0.28),
      new THREE.Vector2(0.038, -0.14),
      new THREE.Vector2(0.022, 0.0),
      new THREE.Vector2(0.038, 0.14),
      new THREE.Vector2(0.020, 0.28),
      new THREE.Vector2(0.032, 0.40),
      new THREE.Vector2(0.0, 0.40)
    ];
    var hgBalusterGeo = new THREE.LatheGeometry(hgBalusterPts, 20);
    for (var hsi = 0; hsi < 3; hsi++) {
      var hsAng = (hsi / 3) * Math.PI * 2.0 + Math.PI / 6;
      var bPost = enableShadowProps(new THREE.Mesh(hgBalusterGeo, mats.burnishedBrass), true, true);
      bPost.position.set(Math.cos(hsAng) * 0.235, 0.0, Math.sin(hsAng) * 0.235);
      bPost.userData.isHourglass = true;
      hourglassFlipPivot.add(bPost);
    }

    // 内部の下部砂山・上部残砂・中央くびれを落ちる細い金砂の糸（ガラスより先に描画されるよう先に追加）
    var lowerSandPts = [
      new THREE.Vector2(0.0, -0.37),
      new THREE.Vector2(0.155, -0.37),
      new THREE.Vector2(0.145, -0.30),
      new THREE.Vector2(0.075, -0.21),
      new THREE.Vector2(0.014, -0.15),
      new THREE.Vector2(0.0, -0.145)
    ];
    var lowerSand = enableShadowProps(new THREE.Mesh(new THREE.LatheGeometry(lowerSandPts, 28), mats.goldenSand), true, true);
    var upperSandPts = [
      new THREE.Vector2(0.0, 0.02),
      new THREE.Vector2(0.022, 0.03),
      new THREE.Vector2(0.135, 0.15),
      new THREE.Vector2(0.11, 0.165),
      new THREE.Vector2(0.035, 0.12),
      new THREE.Vector2(0.0, 0.11)
    ];
    var upperSand = enableShadowProps(new THREE.Mesh(new THREE.LatheGeometry(upperSandPts, 28), mats.goldenSand), true, true);
    var sandStream = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0085, 0.18, 10), mats.goldenSand);
    sandStream.position.y = -0.065;
    hourglassFlipPivot.add(lowerSand, upperSand, sandStream);

    // 透明吹きガラス球 (LatheGeometry 40分割, castShadow = false)
    var bulbPts = [
      new THREE.Vector2(0.0, -0.385),
      new THREE.Vector2(0.175, -0.345),
      new THREE.Vector2(0.192, -0.19),
      new THREE.Vector2(0.028, 0.0),
      new THREE.Vector2(0.192, 0.19),
      new THREE.Vector2(0.175, 0.345),
      new THREE.Vector2(0.0, 0.385)
    ];
    var hgGlass = new THREE.Mesh(new THREE.LatheGeometry(bulbPts, 40), mats.hourglassGlass);
    hgGlass.castShadow = false;
    hgGlass.renderOrder = 3;
    hgGlass.userData.isHourglass = true;
    hgTopCap.userData.isHourglass = true;
    hgBotCap.userData.isHourglass = true;
    hourglassFlipPivot.add(hgGlass);

    scene.add(hourglassRoot);

    // 実在光源・真鍮燭台（新規追加 x = -4.55, y = 0.0, z = 0.18、炎位置 y ≈ 1.02m）
    var candlestickGroup = new THREE.Group();
    candlestickGroup.position.set(-4.55, 0.0, 0.18);
    candlestickGroup.add(makeContactAODisc(0.36, 0.36, 0.006, 0.85));

    var holderPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.24, 0.0),
      new THREE.Vector2(0.22, 0.045),
      new THREE.Vector2(0.11, 0.10),
      new THREE.Vector2(0.055, 0.18),
      new THREE.Vector2(0.095, 0.28),
      new THREE.Vector2(0.048, 0.42),
      new THREE.Vector2(0.155, 0.51),
      new THREE.Vector2(0.165, 0.54),
      new THREE.Vector2(0.092, 0.53),
      new THREE.Vector2(0.088, 0.58),
      new THREE.Vector2(0.068, 0.58),
      new THREE.Vector2(0.065, 0.54)
    ];
    var brassHolder = enableShadowProps(new THREE.Mesh(new THREE.LatheGeometry(holderPts, 32), mats.burnishedBrass), true, true);
    candlestickGroup.add(brassHolder);

    // 蜜蝋の蝋燭本体 (高さ 0.34m: y = 0.58..0.92m) ＋ 垂れた蝋ドリップ
    var candlePts = [
      new THREE.Vector2(0.0, 0.57),
      new THREE.Vector2(0.066, 0.57),
      new THREE.Vector2(0.064, 0.91),
      new THREE.Vector2(0.046, 0.922),
      new THREE.Vector2(0.018, 0.905),
      new THREE.Vector2(0.0, 0.902)
    ];
    var waxCandle = enableShadowProps(new THREE.Mesh(new THREE.LatheGeometry(candlePts, 28), mats.beeswax), true, true);
    candlestickGroup.add(waxCandle);

    for (var wdi = 0; wdi < 3; wdi++) {
      var wdAng = wdi * 2.1 + 0.4;
      var dripLen = 0.11 + wdi * 0.05;
      var dripCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(Math.cos(wdAng) * 0.062, 0.91, Math.sin(wdAng) * 0.062),
        new THREE.Vector3(Math.cos(wdAng) * 0.067, 0.91 - dripLen * 0.5, Math.sin(wdAng) * 0.067),
        new THREE.Vector3(Math.cos(wdAng) * 0.065, 0.91 - dripLen, Math.sin(wdAng) * 0.065)
      ]);
      var dripMesh = enableShadowProps(new THREE.Mesh(new THREE.TubeGeometry(dripCurve, 10, 0.0085, 7, false), mats.beeswax), true, true);
      candlestickGroup.add(dripMesh);
    }

    // 黒い芯
    var wickMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.005, 0.042, 8), mats.forgedIron);
    wickMesh.position.y = 0.925;
    candlestickGroup.add(wickMesh);

    // 揺らめく炎ティアドロップメッシュ (y ≈ 0.94..1.05m)
    var candleFlameGroup = new THREE.Group();
    candleFlameGroup.position.set(0, 0.945, 0);
    var flamePts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.024, 0.022),
      new THREE.Vector2(0.028, 0.048),
      new THREE.Vector2(0.016, 0.086),
      new THREE.Vector2(0.004, 0.112),
      new THREE.Vector2(0.0, 0.122)
    ];
    var flameGeo = new THREE.LatheGeometry(flamePts, 18);
    var outerFlameMat = regMat('mat_candle_flame_outer', new THREE.MeshBasicMaterial({
      color: 0xff9e32,
      transparent: true,
      opacity: 0.88,
      depthWrite: false
    }), 'procedural teardrop candle flame outer');
    var innerFlameMat = new THREE.MeshBasicMaterial({
      color: 0xfff8dc,
      transparent: true,
      opacity: 0.96
    });
    var candleOuterFlame = new THREE.Mesh(flameGeo, outerFlameMat);
    var candleInnerFlame = new THREE.Mesh(flameGeo, innerFlameMat);
    candleInnerFlame.scale.set(0.52, 0.58, 0.52);
    candleInnerFlame.position.y = 0.006;
    candleFlameGroup.add(candleOuterFlame, candleInnerFlame);

    var flameHalo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: textures.starGlow,
      color: 0xffa442,
      transparent: true,
      opacity: 0.48,
      depthWrite: false
    }));
    flameHalo.scale.set(0.46, 0.52, 1.0);
    flameHalo.position.y = 0.055;
    candleFlameGroup.add(flameHalo);

    candlestickGroup.add(candleFlameGroup);
    scene.add(candlestickGroup);

    // =========================================================================
    // 色玉ファクトリ（ガラス・石・金属の3物理素材＋内部封入構造＋コースティクス接地影）
    // =========================================================================
    var sharedGlassSphereGeo = new THREE.SphereGeometry(0.225, 48, 36);
    var sharedInnerAbsorbGeo = new THREE.SphereGeometry(0.208, 36, 28);
    var sharedJadeCoreGeo = new THREE.SphereGeometry(0.178, 28, 22);

    // ラピスラズリ鉱石用：極微小な有機研磨ゆらぎ（振幅0.003m）を加えた高分割球 (48x36)
    var lapisSphereGeo = new THREE.SphereGeometry(0.225, 48, 36);
    (function () {
      var lp = lapisSphereGeo.attributes.position;
      var vTmp = new THREE.Vector3();
      for (var i = 0; i < lp.count; i++) {
        vTmp.set(lp.getX(i), lp.getY(i), lp.getZ(i));
        var len = vTmp.length() || 0.225;
        var nx = vTmp.x / len, ny = vTmp.y / len, nz = vTmp.z / len;
        var und = Math.sin(nx * 5.2 + ny * 4.1) * Math.cos(nz * 4.8 - nx * 3.3) * 0.003;
        vTmp.multiplyScalar((0.225 + und) / len);
        lp.setXYZ(i, vTmp.x, vTmp.y, vTmp.z);
      }
      lapisSphereGeo.computeVertexNormals();
    })();

    // ラピス極部の古真鍮留め座金 (LatheGeometry, 半径 0.065m)
    var lapisPolarCapPts = [
      new THREE.Vector2(0.0, 0.228),
      new THREE.Vector2(0.024, 0.232),
      new THREE.Vector2(0.048, 0.223),
      new THREE.Vector2(0.065, 0.214),
      new THREE.Vector2(0.060, 0.210)
    ];
    var lapisPolarCapGeo = new THREE.LatheGeometry(lapisPolarCapPts, 24);

    // 鍛金古金・金属玉用：赤道に細い沈み彫り溝（0.007m窪み）を備えた LatheGeometry (48分割)
    var goldLathePts = [];
    for (var gli = 0; gli <= 44; gli++) {
      var gt = gli / 44;
      var phiG = gt * Math.PI;
      var eqDist = Math.abs(gt - 0.5);
      var groove = eqDist < 0.048 ? (1.0 - eqDist / 0.048) * 0.0075 : 0.0;
      var ridgeShoulder = (eqDist >= 0.048 && eqDist < 0.082) ? 0.0022 : 0.0;
      var rG = (0.225 - groove + ridgeShoulder) * Math.sin(phiG);
      var yG = -0.225 * Math.cos(phiG);
      goldLathePts.push(new THREE.Vector2(Math.max(0.0, rG), yG));
    }
    var goldGroovedSphereGeo = new THREE.LatheGeometry(goldLathePts, 48);

    // 赤吹きガラス内部の色ガラス捩れフィラメント (TubeGeometry 24分割)
    var rubySpiralPts = [];
    for (var rsi2 = 0; rsi2 <= 16; rsi2++) {
      var rt = rsi2 / 16;
      var rAng = rt * Math.PI * 3.2;
      var rEnv = Math.sin(rt * Math.PI) * 0.095;
      rubySpiralPts.push(new THREE.Vector3(
        Math.cos(rAng) * rEnv,
        -0.13 + rt * 0.26,
        Math.sin(rAng) * rEnv
      ));
    }
    var rubyFilamentGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rubySpiralPts), 24, 0.022, 10, false);
    var microBubbleGeo = new THREE.SphereGeometry(0.018, 12, 10);

    // 紫水晶ガラス内部の非対称六角ファントム結晶核 ＋ 古銀の赤道リング飾り
    var amethystPhantomGeo1 = createNaturalQuartzPrismGeometry(0.056, 0.23, 811, true);
    var amethystPhantomGeo2 = createNaturalQuartzPrismGeometry(0.038, 0.16, 827, true);
    var amethystSilverRingGeo = new THREE.TorusGeometry(0.226, 0.009, 10, 36);
    var antiqueSilverMat = regMat('mat_orb_antique_silver_ring', new THREE.MeshStandardMaterial({
      color: 0xc8ccd4,
      normalMap: textures.burnishedBrass.normalMap,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughness: 0.26,
      metalness: 0.92,
      envMapIntensity: 1.55
    }), 'burnishedBrass.normalMap(512x512): antique silver equatorial band');

    var orbAutoCounter = 1;

    function createOrbMesh(colorId, orbUidSeed) {
      var cid = COLOR_PALETTE[colorId] ? colorId : 'red';
      var pal = COLOR_PALETTE[cid];
      var seed = hashSeedInt(orbUidSeed !== undefined ? orbUidSeed : ('orb_auto_' + (orbAutoCounter++)));

      var g = new THREE.Group();
      // 決定論的シードによる微細スケール差 (0.985〜1.015) と初期3軸回転（接地AOは水平のまま維持）
      var scDiff = 0.985 + seededUnit(seed, 1) * 0.030;
      var shellPivot = new THREE.Group();
      shellPivot.scale.setScalar(scDiff);
      shellPivot.rotation.set(
        seededUnit(seed, 2) * Math.PI * 2.0,
        seededUnit(seed, 3) * Math.PI * 2.0,
        seededUnit(seed, 4) * Math.PI * 2.0
      );
      g.add(shellPivot);

      var outer;
      var coreGroup = new THREE.Group();
      var glowMat = new THREE.MeshStandardMaterial({
        color: pal.lightHex,
        roughness: 0.18,
        metalness: 0.15,
        emissive: pal.hex,
        emissiveIntensity: 0.0 // 常時は発光ゼロ（選択浮遊中または3個消滅直前のみ立ち上げる）
      });
      var ao;

      if (cid === 'red') {
        // 深紅吹きガラス：外殻Physicalガラス ＋ 内殻BackSide吸収層 ＋ 捩れフィラメント＆気泡粒4個 ＋ コースティクス影
        outer = new THREE.Mesh(sharedGlassSphereGeo, mats.orbMaterials.red);
        outer.castShadow = false;
        outer.receiveShadow = false;
        outer.renderOrder = 3;

        var innerAbsorbR = new THREE.Mesh(sharedInnerAbsorbGeo, mats.orbAbsorptionMaterials.red);
        innerAbsorbR.renderOrder = 2;
        shellPivot.add(innerAbsorbR);

        var filament = new THREE.Mesh(rubyFilamentGeo, glowMat);
        filament.color = undefined;
        glowMat.color.setHex(0xb8122e);
        coreGroup.add(filament);

        var bubbleOffsets = [
          [0.075, 0.055, -0.04, 1.15],
          [-0.065, -0.045, 0.065, 0.85],
          [0.035, -0.095, -0.055, 0.72],
          [-0.045, 0.088, 0.035, 0.95]
        ];
        for (var bi2 = 0; bi2 < 4; bi2++) {
          var bo = bubbleOffsets[bi2];
          var bub = new THREE.Mesh(microBubbleGeo, mats.hourglassGlass);
          bub.position.set(bo[0], bo[1], bo[2]);
          bub.scale.setScalar(bo[3]);
          coreGroup.add(bub);
        }
        shellPivot.add(coreGroup);
        shellPivot.add(outer);
        ao = makeContactAODisc(0.25, 0.25, -0.218, 0.92, mats.causticDecalMaterials.red);

      } else if (cid === 'purple') {
        // 紫水晶クリスタルガラス：外殻Physicalガラス ＋ 内殻BackSide吸収層 ＋ 六角ファントム結晶核 ＋ 古銀赤道リング
        outer = new THREE.Mesh(sharedGlassSphereGeo, mats.orbMaterials.purple);
        outer.castShadow = false;
        outer.receiveShadow = false;
        outer.renderOrder = 3;

        var innerAbsorbP = new THREE.Mesh(sharedInnerAbsorbGeo, mats.orbAbsorptionMaterials.purple);
        innerAbsorbP.renderOrder = 2;
        shellPivot.add(innerAbsorbP);

        glowMat.color.setHex(0x8e38d9);
        glowMat.transparent = true;
        glowMat.opacity = 0.86;
        var ph1 = new THREE.Mesh(amethystPhantomGeo1, glowMat);
        ph1.rotation.set(0.25, 0.4, -0.22);
        var ph2 = new THREE.Mesh(amethystPhantomGeo2, glowMat);
        ph2.position.set(0.035, -0.02, 0.025);
        ph2.rotation.set(-0.42, 1.1, 0.52);
        coreGroup.add(ph1, ph2);

        var silverBand = enableShadowProps(new THREE.Mesh(amethystSilverRingGeo, antiqueSilverMat), true, true);
        silverBand.rotation.x = Math.PI * 0.36;
        shellPivot.add(silverBand);
        shellPivot.add(coreGroup);
        shellPivot.add(outer);
        ao = makeContactAODisc(0.25, 0.25, -0.218, 0.92, mats.causticDecalMaterials.purple);

      } else if (cid === 'blue') {
        // 研磨ラピスラズリ鉱石：不透明3D鉱物球（有機研磨ゆらぎ頂点）＋ 極の古真鍮留め座金
        outer = enableShadowProps(new THREE.Mesh(lapisSphereGeo, mats.orbMaterials.blue), true, true);
        var brassCap = enableShadowProps(new THREE.Mesh(lapisPolarCapGeo, mats.patinatedBronze), true, true);
        // 選択・マッチ時に極座金脇の微細インレイ環のみ共鳴発光する仕組み
        var inlayRingB = new THREE.Mesh(new THREE.TorusGeometry(0.066, 0.006, 8, 24), glowMat);
        inlayRingB.rotation.x = Math.PI * 0.5;
        inlayRingB.position.y = 0.214;
        glowMat.color.setHex(0xc8a44d);
        coreGroup.add(brassCap, inlayRingB);
        shellPivot.add(outer);
        shellPivot.add(coreGroup);
        ao = makeContactAODisc(0.24, 0.24, -0.218, 0.80);

      } else if (cid === 'yellow') {
        // 鍛金古金・金属球：高金属槌目 ＋ 赤道の細い沈み彫り溝
        outer = enableShadowProps(new THREE.Mesh(goldGroovedSphereGeo, mats.orbMaterials.yellow), true, true);
        // 赤道溝の奥に選択時のみ温かく脈動する極細共鳴線
        var grooveWire = new THREE.Mesh(new THREE.TorusGeometry(0.2185, 0.0045, 8, 36), glowMat);
        grooveWire.rotation.x = Math.PI * 0.5;
        glowMat.color.setHex(0x8c5c18);
        coreGroup.add(grooveWire);
        shellPivot.add(outer);
        shellPivot.add(coreGroup);
        ao = makeContactAODisc(0.24, 0.24, -0.218, 0.82);

      } else {
        // green: 半透光翡翠石：蝋光沢クリアコート外層 ＋ わずかに透ける濃翠クラウディ内層
        outer = enableShadowProps(new THREE.Mesh(sharedGlassSphereGeo, mats.orbMaterials.green), true, true);
        glowMat.color.setHex(0x093822);
        glowMat.roughness = 0.42;
        var jadeCloudCore = new THREE.Mesh(sharedJadeCoreGeo, glowMat);
        coreGroup.add(jadeCloudCore);
        shellPivot.add(coreGroup);
        shellPivot.add(outer);
        ao = makeContactAODisc(0.24, 0.24, -0.218, 0.86, mats.causticDecalMaterials.green);
      }

      g.add(ao);
      // Raycaster から outer.parent.userData.orbId で逆引きできるよう shellPivot と g の双方をリンク
      outer.userData.orbRoot = g;
      g.userData.colorId = cid;
      g.userData.outerMesh = outer;
      g.userData.coreMesh = coreGroup;
      g.userData.aoMesh = ao;
      g.userData.glowMaterial = glowMat;
      g.userData.setGlowIntensity = function (val) {
        glowMat.emissiveIntensity = val;
      };
      return g;
    }

    // けんじゃの石（tier 1: 小粒カボション丸石 / tier 2: 中粒多面カット石 / tier 3: 天然非対称水晶クラスター）
    function createPhilosopherStoneMesh(tier, colorId) {
      var cid = COLOR_PALETTE[colorId] ? colorId : 'yellow';
      var cMat = mats.crystalMaterials[cid];
      var g = new THREE.Group();

      if (tier <= 1) {
        var pebble = enableShadowProps(new THREE.Mesh(new THREE.SphereGeometry(0.152, 32, 24), cMat), true, true);
        pebble.scale.set(1.0, 0.82, 1.0);
        var ringlet = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.132, 0.018, 12, 24), mats.patinatedBronze), true, true);
        ringlet.rotation.x = Math.PI * 0.5;
        ringlet.position.y = -0.078;
        g.add(pebble, ringlet);
      } else if (tier === 2) {
        var gemPts = [
          new THREE.Vector2(0.0, -0.19),
          new THREE.Vector2(0.175, -0.03),
          new THREE.Vector2(0.205, 0.06),
          new THREE.Vector2(0.125, 0.185),
          new THREE.Vector2(0.0, 0.205)
        ];
        var gem = enableShadowProps(new THREE.Mesh(new THREE.LatheGeometry(gemPts, 8), cMat), true, true);
        var innerCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), mats.orbCoreMaterials[cid]);
        var collar = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.020, 12, 24), mats.burnishedBrass), true, true);
        collar.rotation.x = Math.PI * 0.5;
        collar.position.y = -0.10;
        g.add(gem, innerCore, collar);
      } else {
        var mainQuartz = enableShadowProps(
          new THREE.Mesh(createNaturalQuartzPrismGeometry(0.118, 0.44, 907, true), cMat),
          true,
          true
        );
        mainQuartz.position.y = 0.05;
        g.add(mainQuartz);

        for (var si2 = 0; si2 < 4; si2++) {
          var sAng = (si2 / 4) * Math.PI * 2.0 + 0.42;
          var subLen = 0.22 + (si2 % 2) * 0.06;
          var subQ = enableShadowProps(
            new THREE.Mesh(createNaturalQuartzPrismGeometry(0.056, subLen, 931 + si2 * 19, false), cMat),
            true,
            true
          );
          subQ.position.set(Math.cos(sAng) * 0.115, -0.01, Math.sin(sAng) * 0.115);
          subQ.rotation.z = -Math.cos(sAng) * 0.60;
          subQ.rotation.x = Math.sin(sAng) * 0.60;
          g.add(subQ);
        }

        var crownSetting = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.172, 0.022, 12, 28), mats.burnishedBrass), true, true);
        crownSetting.rotation.x = Math.PI * 0.5;
        crownSetting.position.y = -0.125;
        g.add(crownSetting);
      }

      g.userData.tier = tier;
      g.userData.colorId = cid;
      return g;
    }

    return {
      COLOR_PALETTE: COLOR_PALETTE,
      mats: mats,
      registry: registry,
      scaleRoot: scaleRoot,
      fulcrumGroup: fulcrumGroup,
      beamPivot: beamPivot,
      levelJewelMesh: levelJewelMesh,
      stage3ArmillaryGroup: stage3ArmillaryGroup,
      panLeftGroup: panLeftGroup,
      panRightGroup: panRightGroup,
      crystalSeatGroup: crystalSeatGroup,
      crystalCoreAnchor: crystalCoreAnchor,
      crystalGlowLight: crystalGlowLight,
      growthOrbitRing: growthOrbitRing,
      trayGroup: trayGroup,
      traySocketPositions: traySocketPositions,
      shelfGroup: shelfGroup,
      shelfSlotWorldPositions: shelfSlotWorldPositions,
      eggAltarGroup: eggAltarGroup,
      eggPivot: eggPivot,
      eggMesh: eggMesh,
      eggPointLight: eggPointLight,
      eggPearlHaloGroup: eggPearlHaloGroup,
      haloPearls: haloPearls,
      eggCrystalCrownGroup: eggCrystalCrownGroup,
      crownSpireMeshes: crownSpireMeshes,
      flankCrystalGroups: flankCrystalGroups,
      waterDisc: waterDisc,
      hourglassRoot: hourglassRoot,
      hourglassFlipPivot: hourglassFlipPivot,
      candlestickGroup: candlestickGroup,
      candleFlameGroup: candleFlameGroup,
      cloudDome: cloudDome,
      hangingLanternPivot: hangingLanternPivot,
      getValleyHeight: getValleyHeight,
      applyNormalizedBoxUVs: applyNormalizedBoxUVs,
      rebuildScaleForStage: rebuildScaleForStage,
      getVisualArmSpan: function () { return currentVisualArmSpan; },
      getPanRadius: function () { return currentPanRadius; },
      getHangHeight: function () { return currentHangHeight; },
      createOrbMesh: createOrbMesh,
      createPhilosopherStoneMesh: createPhilosopherStoneMesh
    };
  }

  global.KenjaModels = {
    COLOR_PALETTE: COLOR_PALETTE,
    applyNormalizedBoxUVs: applyNormalizedBoxUVs,
    getValleyHeight: getValleyHeight,
    createWorldModels: createWorldModels
  };
})(typeof window !== 'undefined' ? window : globalThis);
