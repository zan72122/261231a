/**
 * js/models.js
 * Three.js 真の3Dシーン・実在メッシュ造形・InstancedMesh群・接触影（AO）・全マテリアル管理モジュール
 * - 主役オブジェクトに素の直方体や低分割球を使わず、LatheGeometry（回転体）、ExtrudeGeometry（面取り）、
 *   TubeGeometry（曲線管）、高分割球・多面結晶クラスターで構成。
 * - 繰り返し物（天びん吊り鎖リンク、飾り棚の真鍮台座・飾り鋲、工房壁面の錬金薬瓶、窓外の針葉樹・石群）に
 *   THREE.InstancedMesh を使用。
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

  function createBeveledSlabGeometry(w, d, thickness, cornerR, bevelSize) {
    var shape = makeRoundedRectShape(w, d, cornerR || 0.14);
    var geo = new THREE.ExtrudeGeometry(shape, {
      depth: thickness,
      bevelEnabled: true,
      bevelSegments: 4,
      steps: 1,
      bevelSize: bevelSize || 0.035,
      bevelThickness: bevelSize || 0.035,
      curveSegments: 16
    });
    geo.rotateX(-Math.PI * 0.5);
    geo.computeVertexNormals();
    return geo;
  }

  function setInstanceTransform(instMesh, index, pos, rotEuler, scaleVec) {
    var m = new THREE.Matrix4();
    var q = new THREE.Quaternion();
    if (rotEuler) q.setFromEuler(rotEuler);
    var sc = scaleVec || new THREE.Vector3(1, 1, 1);
    // 負スケール禁止（法線反転防止）
    var safeScale = new THREE.Vector3(
      Math.max(0.001, Math.abs(sc.x)),
      Math.max(0.001, Math.abs(sc.y)),
      Math.max(0.001, Math.abs(sc.z))
    );
    m.compose(pos, q, safeScale);
    instMesh.setMatrixAt(index, m);
  }

  function createWorldModels(scene, textures) {
    var registry = [];
    function regMat(name, mat, mapDesc) {
      registry.push({ materialName: name, maps: mapDesc });
      return mat;
    }

    // ===== 全主要マテリアル定義（すべてプロシージャルテクスチャ＋凹凸/粗さマップ適用） =====
    var mats = {
      stoneFloor: regMat('mat_workshop_stone_floor', new THREE.MeshStandardMaterial({
        map: textures.stoneFloor.map,
        bumpMap: textures.stoneFloor.bumpMap,
        bumpScale: 0.045,
        roughnessMap: textures.stoneFloor.roughnessMap,
        roughness: 0.86,
        metalness: 0.06
      }), 'stoneFloor(1024x1024): map, bumpMap, roughnessMap'),

      walnutWood: regMat('mat_workbench_walnut_wood', new THREE.MeshStandardMaterial({
        map: textures.walnutWood.map,
        bumpMap: textures.walnutWood.bumpMap,
        bumpScale: 0.028,
        roughnessMap: textures.walnutWood.roughnessMap,
        roughness: 0.62,
        metalness: 0.08
      }), 'walnutWood(1024x1024): map, bumpMap, roughnessMap'),

      darkWalnutShelf: regMat('mat_collector_shelf_wood', new THREE.MeshStandardMaterial({
        color: 0xd8bea8,
        map: textures.walnutWood.map,
        bumpMap: textures.walnutWood.bumpMap,
        bumpScale: 0.024,
        roughnessMap: textures.walnutWood.roughnessMap,
        roughness: 0.56,
        metalness: 0.10
      }), 'walnutWood(1024x1024): map, bumpMap, roughnessMap'),

      hammeredBrass: regMat('mat_scale_hammered_brass', new THREE.MeshStandardMaterial({
        map: textures.hammeredBrass.map,
        bumpMap: textures.hammeredBrass.bumpMap,
        bumpScale: 0.018,
        roughnessMap: textures.hammeredBrass.roughnessMap,
        roughness: 0.34,
        metalness: 0.84
      }), 'hammeredBrass(512x512): map, bumpMap, roughnessMap'),

      brightGoldBrass: regMat('mat_ornate_gold_brass', new THREE.MeshStandardMaterial({
        color: 0xffe49c,
        map: textures.hammeredBrass.map,
        bumpMap: textures.hammeredBrass.bumpMap,
        bumpScale: 0.014,
        roughnessMap: textures.hammeredBrass.roughnessMap,
        roughness: 0.25,
        metalness: 0.90
      }), 'hammeredBrass(512x512): map, bumpMap, roughnessMap'),

      forgedIron: regMat('mat_forged_black_iron', new THREE.MeshStandardMaterial({
        map: textures.forgedIron.map,
        bumpMap: textures.forgedIron.bumpMap,
        bumpScale: 0.025,
        roughnessMap: textures.forgedIron.roughnessMap,
        roughness: 0.58,
        metalness: 0.76
      }), 'forgedIron(512x512): map, bumpMap, roughnessMap'),

      velvetCloth: regMat('mat_crimson_velvet_cloth', new THREE.MeshStandardMaterial({
        map: textures.velvetCloth.map,
        bumpMap: textures.velvetCloth.bumpMap,
        bumpScale: 0.022,
        roughnessMap: textures.velvetCloth.roughnessMap,
        roughness: 0.88,
        metalness: 0.05
      }), 'velvetCloth(512x512): map, bumpMap, roughnessMap'),

      masonryWall: regMat('mat_arch_masonry_wall', new THREE.MeshStandardMaterial({
        map: textures.masonryWall.map,
        bumpMap: textures.masonryWall.bumpMap,
        bumpScale: 0.05,
        roughnessMap: textures.masonryWall.roughnessMap,
        roughness: 0.90,
        metalness: 0.04
      }), 'masonryWall(512x512): map, bumpMap, roughnessMap'),

      eggShell: regMat('mat_philosopher_egg_shell', new THREE.MeshStandardMaterial({
        color: 0xfff5e4,
        map: textures.eggShell.map,
        bumpMap: textures.eggShell.bumpMap,
        bumpScale: 0.020,
        roughnessMap: textures.eggShell.roughnessMap,
        roughness: 0.36,
        metalness: 0.12,
        emissive: 0x2a180c,
        emissiveIntensity: 0.25
      }), 'eggShell(512x512): map, bumpMap, roughnessMap'),

      waterSurface: regMat('mat_basin_water_surface', new THREE.MeshStandardMaterial({
        map: textures.waterBasin.map,
        bumpMap: textures.waterBasin.bumpMap,
        bumpScale: 0.022,
        roughnessMap: textures.waterBasin.roughnessMap,
        roughness: 0.14,
        metalness: 0.22,
        transparent: true,
        opacity: 0.88
      }), 'waterBasin(512x512): map, bumpMap, roughnessMap'),

      hourglassGlass: regMat('mat_hourglass_clear_glass', new THREE.MeshStandardMaterial({
        color: 0xdff2ff,
        map: textures.crystalStone.map,
        roughnessMap: textures.crystalStone.roughnessMap,
        roughness: 0.12,
        metalness: 0.15,
        transparent: true,
        opacity: 0.42
      }), 'crystalStone(512x512): map, roughnessMap (transparent glass)'),

      courtyardGrass: regMat('mat_courtyard_moss_hills', new THREE.MeshStandardMaterial({
        map: textures.mossGrass.map,
        bumpMap: textures.mossGrass.bumpMap,
        bumpScale: 0.04,
        roughnessMap: textures.mossGrass.roughnessMap,
        roughness: 0.92,
        metalness: 0.02
      }), 'mossGrass(512x512): map, bumpMap, roughnessMap'),

      cypressFoliage: regMat('mat_courtyard_tree_foliage', new THREE.MeshStandardMaterial({
        color: 0x5c8f68,
        map: textures.mossGrass.map,
        bumpMap: textures.mossGrass.bumpMap,
        bumpScale: 0.03,
        roughnessMap: textures.mossGrass.roughnessMap,
        roughness: 0.85,
        metalness: 0.04
      }), 'mossGrass(512x512): map, bumpMap, roughnessMap'),

      alignmentJewel: regMat('mat_level_alignment_jewel', new THREE.MeshStandardMaterial({
        color: 0xfff8e8,
        map: textures.crystalStone.map,
        bumpMap: textures.crystalStone.bumpMap,
        bumpScale: 0.015,
        roughnessMap: textures.crystalStone.roughnessMap,
        roughness: 0.18,
        metalness: 0.20,
        emissive: 0x33281e,
        emissiveIntensity: 0.3
      }), 'crystalStone(512x512): map, bumpMap, roughnessMap'),

      contactAO: regMat('mat_contact_ao_shadow', new THREE.MeshBasicMaterial({
        map: textures.contactAO,
        transparent: true,
        opacity: 0.78,
        depthWrite: false
      }), 'contactAO(256x256): radial soft alpha map'),

      orbMaterials: {},
      orbCoreMaterials: {},
      crystalMaterials: {}
    };

    var colorKeys = ['red', 'blue', 'yellow', 'green', 'purple'];
    for (var ci = 0; ci < colorKeys.length; ci++) {
      var ck = colorKeys[ci];
      var pal = COLOR_PALETTE[ck];
      var oTex = textures.orbGlass[ck];
      mats.orbMaterials[ck] = regMat('mat_orb_glass_' + ck, new THREE.MeshStandardMaterial({
        map: oTex.map,
        bumpMap: oTex.bumpMap,
        bumpScale: 0.012,
        roughnessMap: oTex.roughnessMap,
        roughness: 0.16,
        metalness: 0.14,
        emissive: pal.emissive,
        emissiveIntensity: 0.28
      }), 'orbGlass_' + ck + '(512x512): map, bumpMap, roughnessMap');

      mats.orbCoreMaterials[ck] = regMat('mat_orb_inner_core_' + ck, new THREE.MeshStandardMaterial({
        color: pal.lightHex,
        map: textures.crystalStone.map,
        roughnessMap: textures.crystalStone.roughnessMap,
        roughness: 0.20,
        metalness: 0.10,
        emissive: pal.hex,
        emissiveIntensity: 0.85
      }), 'crystalStone(512x512): map, roughnessMap + emissive');

      mats.crystalMaterials[ck] = regMat('mat_philosopher_stone_' + ck, new THREE.MeshStandardMaterial({
        color: pal.lightHex,
        map: textures.crystalStone.map,
        bumpMap: textures.crystalStone.bumpMap,
        bumpScale: 0.024,
        roughnessMap: textures.crystalStone.roughnessMap,
        roughness: 0.18,
        metalness: 0.24,
        emissive: pal.hex,
        emissiveIntensity: 0.52
      }), 'crystalStone(512x512): map, bumpMap, roughnessMap + emissive');
    }

    global.MATERIAL_MAP_REGISTRY = registry;

    function makeContactAODisc(radiusX, radiusZ, yPos, opacity) {
      var geo = new THREE.PlaneGeometry(radiusX * 2.0, radiusZ * 2.0);
      geo.rotateX(-Math.PI * 0.5);
      var m = mats.contactAO;
      if (opacity !== undefined && opacity !== 0.78) {
        m = mats.contactAO.clone();
        m.opacity = opacity;
      }
      var mesh = new THREE.Mesh(geo, m);
      mesh.position.y = yPos;
      mesh.renderOrder = 1;
      return mesh;
    }

    // ===== 1. グラデーション空スカイドーム ＋ 屋外中庭の丘・木立・石群 =====
    var skyGeo = new THREE.SphereGeometry(88, 40, 28);
    var posAttr = skyGeo.attributes.position;
    var skyColors = new Float32Array(posAttr.count * 3);
    var cZenith = new THREE.Color(0x11152c);
    var cMid = new THREE.Color(0x2c2246);
    var cHorizon = new THREE.Color(0x9b543f);
    var cGround = new THREE.Color(0x15111c);
    var tmpColor = new THREE.Color();
    for (var vi = 0; vi < posAttr.count; vi++) {
      var ny = posAttr.getY(vi) / 88.0;
      if (ny >= 0.0) {
        if (ny < 0.28) {
          tmpColor.copy(cHorizon).lerp(cMid, ny / 0.28);
        } else {
          tmpColor.copy(cMid).lerp(cZenith, Math.min(1.0, (ny - 0.28) / 0.72));
        }
      } else {
        tmpColor.copy(cHorizon).lerp(cGround, Math.min(1.0, -ny * 3.0));
      }
      skyColors[vi * 3] = tmpColor.r;
      skyColors[vi * 3 + 1] = tmpColor.g;
      skyColors[vi * 3 + 2] = tmpColor.b;
    }
    skyGeo.setAttribute('color', new THREE.BufferAttribute(skyColors, 3));
    var skyMat = regMat('mat_gradient_skydome', new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      fog: false
    }), 'vertexColors(zenith-violet-amber horizon gradient)');
    var skyDome = new THREE.Mesh(skyGeo, skyMat);
    scene.add(skyDome);

    // 屋外の地面・緩やかな丘
    var hillGroup = new THREE.Group();
    var courtyardGround = new THREE.Mesh(new THREE.CylinderGeometry(58, 60, 1.2, 48), mats.courtyardGrass);
    courtyardGround.position.set(0, -3.6, -24);
    courtyardGround.receiveShadow = true;
    hillGroup.add(courtyardGround);

    for (var hi = 0; hi < 5; hi++) {
      var hMesh = new THREE.Mesh(new THREE.SphereGeometry(9 + hi * 2.4, 32, 20), mats.courtyardGrass);
      hMesh.scale.set(1.7, 0.36, 1.1);
      hMesh.position.set(-22 + hi * 11.2, -3.4, -18 - (hi % 2) * 8);
      hMesh.receiveShadow = true;
      hillGroup.add(hMesh);
    }
    scene.add(hillGroup);

    // InstancedMesh 1: 窓外の針葉樹群（36本：幹＋樹冠）
    var treeCount = 36;
    var trunkInst = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.12, 0.22, 1.6, 12),
      mats.walnutWood,
      treeCount
    );
    var crownInst = new THREE.InstancedMesh(
      new THREE.ConeGeometry(0.92, 3.4, 16),
      mats.cypressFoliage,
      treeCount
    );
    for (var ti = 0; ti < treeCount; ti++) {
      var angle = -Math.PI * 0.82 + (ti / (treeCount - 1)) * Math.PI * 0.64;
      var dist = 14.5 + ((ti * 7) % 11) * 1.65;
      var tx = Math.cos(angle) * dist * 1.15;
      var tz = -7.0 + Math.sin(angle) * dist;
      var sc = 0.78 + ((ti * 13) % 7) * 0.14;
      setInstanceTransform(trunkInst, ti, new THREE.Vector3(tx, -2.3, tz), null, new THREE.Vector3(sc, sc, sc));
      setInstanceTransform(crownInst, ti, new THREE.Vector3(tx, -0.5 + sc * 0.5, tz), null, new THREE.Vector3(sc, sc * 1.12, sc));
    }
    trunkInst.instanceMatrix.needsUpdate = true;
    crownInst.instanceMatrix.needsUpdate = true;
    scene.add(trunkInst);
    scene.add(crownInst);

    // InstancedMesh 2: 中庭の石積み・庭石群（44個）
    var rockCount = 44;
    var rockInst = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(0.45, 1),
      mats.masonryWall,
      rockCount
    );
    for (var ri = 0; ri < rockCount; ri++) {
      var rx = -18.0 + (ri * 0.84) + ((ri * 5) % 3) * 0.3;
      var rz = -10.5 - ((ri * 11) % 14) * 1.15;
      var rsc = 0.55 + (ri % 5) * 0.24;
      setInstanceTransform(
        rockInst,
        ri,
        new THREE.Vector3(rx, -2.85, rz),
        new THREE.Euler(ri * 0.4, ri * 0.7, 0),
        new THREE.Vector3(rsc * 1.25, rsc * 0.72, rsc)
      );
    }
    rockInst.instanceMatrix.needsUpdate = true;
    scene.add(rockInst);

    // ===== 2. 錬金工房の石畳床・三連アーチ石壁・柱 =====
    var workshopGroup = new THREE.Group();

    // 工房石畳床（1024x1024 プロシージャルテクスチャ）
    var floorMesh = new THREE.Mesh(createBeveledSlabGeometry(24, 16, 0.4, 0.3, 0.04), mats.stoneFloor);
    floorMesh.position.set(0, -3.1, -1.2);
    floorMesh.receiveShadow = true;
    workshopGroup.add(floorMesh);

    // 背面の三連アーチ石壁（窓開口から夕暮れの空と木立が見える）
    var wallZ = -5.6;
    // 腰壁（窓台より下）
    var wainscot = new THREE.Mesh(createBeveledSlabGeometry(22, 0.75, 2.5, 0.12, 0.04), mats.masonryWall);
    wainscot.position.set(0, -3.0, wallZ);
    wainscot.receiveShadow = true;
    workshopGroup.add(wainscot);

    // 石柱4本（三連アーチを形成）
    var pillarXs = [-6.9, -2.3, 2.3, 6.9];
    var pillarProfile = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.58, 0.0),
      new THREE.Vector2(0.54, 0.25),
      new THREE.Vector2(0.42, 0.35),
      new THREE.Vector2(0.40, 4.2),
      new THREE.Vector2(0.54, 4.35),
      new THREE.Vector2(0.60, 4.55),
      new THREE.Vector2(0.0, 4.55)
    ];
    var wallPillarGeo = new THREE.LatheGeometry(pillarProfile, 24);
    for (var pi = 0; pi < pillarXs.length; pi++) {
      var wp = new THREE.Mesh(wallPillarGeo, mats.masonryWall);
      wp.position.set(pillarXs[pi], -0.55, wallZ);
      wp.castShadow = true;
      wp.receiveShadow = true;
      workshopGroup.add(wp);
      workshopGroup.add(makeContactAODisc(0.75, 0.75, -0.53, 0.65));
    }

    // 三連半円アーチ梁
    var archSpans = [-4.6, 0.0, 4.6];
    for (var ai = 0; ai < archSpans.length; ai++) {
      var archGeo = new THREE.TorusGeometry(2.3, 0.36, 16, 36, Math.PI);
      var archMesh = new THREE.Mesh(archGeo, mats.masonryWall);
      archMesh.position.set(archSpans[ai], 3.95, wallZ);
      archMesh.castShadow = true;
      workshopGroup.add(archMesh);
    }

    // 左右袖壁＋サイド薬瓶棚
    var sideWallL = new THREE.Mesh(createBeveledSlabGeometry(4.6, 0.8, 7.2, 0.14, 0.04), mats.masonryWall);
    sideWallL.position.set(-9.4, -3.0, wallZ);
    workshopGroup.add(sideWallL);
    var sideWallR = new THREE.Mesh(createBeveledSlabGeometry(4.6, 0.8, 7.2, 0.14, 0.04), mats.masonryWall);
    sideWallR.position.set(9.4, -3.0, wallZ);
    workshopGroup.add(sideWallR);

    // InstancedMesh 3: 左右の壁棚に並ぶ錬金ガラス薬瓶群（24本）
    var phialCount = 24;
    var phialProfile = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.14, 0.0),
      new THREE.Vector2(0.18, 0.14),
      new THREE.Vector2(0.16, 0.30),
      new THREE.Vector2(0.06, 0.38),
      new THREE.Vector2(0.06, 0.50),
      new THREE.Vector2(0.09, 0.53),
      new THREE.Vector2(0.0, 0.53)
    ];
    var phialInst = new THREE.InstancedMesh(
      new THREE.LatheGeometry(phialProfile, 18),
      mats.hourglassGlass,
      phialCount
    );
    var rackL1 = new THREE.Mesh(createBeveledSlabGeometry(3.2, 0.55, 0.10, 0.06, 0.02), mats.walnutWood);
    rackL1.position.set(-8.6, 1.1, wallZ + 0.55);
    workshopGroup.add(rackL1);
    var rackR1 = new THREE.Mesh(createBeveledSlabGeometry(3.2, 0.55, 0.10, 0.06, 0.02), mats.walnutWood);
    rackR1.position.set(8.6, 1.1, wallZ + 0.55);
    workshopGroup.add(rackR1);

    for (var phi = 0; phi < phialCount; phi++) {
      var isRight = phi >= 12;
      var localIdx = phi % 12;
      var baseX = isRight ? 7.35 : -9.85;
      var px = baseX + localIdx * 0.22;
      var psc = 0.82 + (phi % 4) * 0.14;
      setInstanceTransform(phialInst, phi, new THREE.Vector3(px, 1.22, wallZ + 0.58), null, new THREE.Vector3(psc, psc, psc));
    }
    phialInst.instanceMatrix.needsUpdate = true;
    workshopGroup.add(phialInst);

    scene.add(workshopGroup);

    // ===== 3. 錬金作業机（面取り古木天板＋挽物脚＋深紅ビロード敷布） =====
    var tableGroup = new THREE.Group();
    var tableSlab = new THREE.Mesh(createBeveledSlabGeometry(10.6, 5.4, 0.34, 0.26, 0.045), mats.walnutWood);
    tableSlab.position.set(0, -0.375, -0.20);
    tableSlab.receiveShadow = true;
    tableSlab.castShadow = true;
    tableGroup.add(tableSlab);

    // 挽物脚4本
    var legProfile = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.24, 0.0),
      new THREE.Vector2(0.18, 0.35),
      new THREE.Vector2(0.28, 0.85),
      new THREE.Vector2(0.20, 1.85),
      new THREE.Vector2(0.30, 2.35),
      new THREE.Vector2(0.28, 2.65),
      new THREE.Vector2(0.0, 2.65)
    ];
    var legGeo = new THREE.LatheGeometry(legProfile, 24);
    var legCoords = [[-4.5, -2.3], [4.5, -2.3], [-4.5, 1.9], [4.5, 1.9]];
    for (var li = 0; li < legCoords.length; li++) {
      var leg = new THREE.Mesh(legGeo, mats.walnutWood);
      leg.position.set(legCoords[li][0], -3.02, legCoords[li][1]);
      leg.castShadow = true;
      tableGroup.add(leg);
      var legAO = makeContactAODisc(0.55, 0.55, -2.69, 0.82);
      legAO.position.x = legCoords[li][0];
      legAO.position.z = legCoords[li][1];
      workshopGroup.add(legAO);
    }

    // 机中央の深紅ビロード敷布（金糸織り模様入り）
    var runnerMesh = new THREE.Mesh(createBeveledSlabGeometry(5.6, 4.5, 0.025, 0.16, 0.014), mats.velvetCloth);
    runnerMesh.position.set(0, -0.018, -0.15);
    runnerMesh.receiveShadow = true;
    tableGroup.add(runnerMesh);

    scene.add(tableGroup);

    // ===== 4. 手前の控え玉置き場（面取り古木トレイ＋6つの真鍮窪みソケット） =====
    var trayGroup = new THREE.Group();
    trayGroup.position.set(0, 0.0, 1.68);

    var trayBody = new THREE.Mesh(createBeveledSlabGeometry(4.55, 0.92, 0.14, 0.18, 0.028), mats.walnutWood);
    trayBody.position.y = 0.01;
    trayBody.castShadow = true;
    trayBody.receiveShadow = true;
    trayGroup.add(trayBody);
    trayGroup.add(makeContactAODisc(2.45, 0.62, 0.004, 0.85));

    var traySlotXs = [-1.75, -1.05, -0.35, 0.35, 1.05, 1.75];
    var socketRingGeo = new THREE.TorusGeometry(0.24, 0.036, 14, 28);
    socketRingGeo.rotateX(Math.PI * 0.5);
    var traySocketPositions = [];
    for (var si = 0; si < traySlotXs.length; si++) {
      var ring = new THREE.Mesh(socketRingGeo, mats.hammeredBrass);
      ring.position.set(traySlotXs[si], 0.185, 0);
      ring.castShadow = true;
      ring.receiveShadow = true;
      trayGroup.add(ring);

      var cupAO = makeContactAODisc(0.23, 0.23, 0.182, 0.72);
      cupAO.position.x = traySlotXs[si];
      trayGroup.add(cupAO);

      traySocketPositions.push(new THREE.Vector3(traySlotXs[si], 0.39, 1.68));
    }
    scene.add(trayGroup);

    // ===== 5. 奥の「けんじゃの石の棚」（3段・全18枠：下段4枠・中段6枠・上段8枠） =====
    // 中央の天びん支柱と重ならないよう左右シンメトリーの劇場段構造で全18枠が正面から一望できる設計
    var shelfGroup = new THREE.Group();
    shelfGroup.position.set(0, 0.0, -2.12);

    var shelfBackArchL = new THREE.Mesh(createBeveledSlabGeometry(2.35, 0.22, 2.35, 0.12, 0.025), mats.darkWalnutShelf);
    shelfBackArchL.position.set(-1.68, 0.02, -0.26);
    shelfBackArchL.castShadow = true;
    shelfBackArchL.receiveShadow = true;
    shelfGroup.add(shelfBackArchL);

    var shelfBackArchR = new THREE.Mesh(createBeveledSlabGeometry(2.35, 0.22, 2.35, 0.12, 0.025), mats.darkWalnutShelf);
    shelfBackArchR.position.set(1.68, 0.02, -0.26);
    shelfBackArchR.castShadow = true;
    shelfBackArchR.receiveShadow = true;
    shelfGroup.add(shelfBackArchR);

    var shelfAO_L = makeContactAODisc(1.35, 0.48, 0.005, 0.82);
    shelfAO_L.position.x = -1.68;
    shelfGroup.add(shelfAO_L);
    var shelfAO_R = makeContactAODisc(1.35, 0.48, 0.005, 0.82);
    shelfAO_R.position.x = 1.68;
    shelfGroup.add(shelfAO_R);

    // 3段の棚板と全18枠の座標（下段4枠：左2+右2、中段6枠：左3+右3、上段8枠：左4+右4）
    var shelfRows = [
      { y: 0.42, z: 0.12, xs: [-2.12, -1.24, 1.24, 2.12] },
      { y: 1.16, z: 0.04, xs: [-2.36, -1.68, -1.00, 1.00, 1.68, 2.36] },
      { y: 1.90, z: -0.04, xs: [-2.54, -1.96, -1.38, -0.80, 0.80, 1.38, 1.96, 2.54] }
    ];

    for (var sri = 0; sri < shelfRows.length; sri++) {
      var sr = shelfRows[sri];
      var wingW = sri === 0 ? 1.85 : (sri === 1 ? 2.18 : 2.52);
      var wingCenter = sri === 0 ? 1.68 : 1.68;
      var plankL = new THREE.Mesh(createBeveledSlabGeometry(wingW, 0.56, 0.09, 0.08, 0.02), mats.darkWalnutShelf);
      plankL.position.set(-wingCenter, sr.y - 0.11, sr.z);
      plankL.castShadow = true;
      plankL.receiveShadow = true;
      shelfGroup.add(plankL);

      var plankR = new THREE.Mesh(createBeveledSlabGeometry(wingW, 0.56, 0.09, 0.08, 0.02), mats.darkWalnutShelf);
      plankR.position.set(wingCenter, sr.y - 0.11, sr.z);
      plankR.castShadow = true;
      plankR.receiveShadow = true;
      shelfGroup.add(plankR);

      // 鍛鉄ブラケット腕
      var brL = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.34, 12), mats.forgedIron);
      brL.rotation.x = Math.PI * 0.25;
      brL.position.set(-wingCenter, sr.y - 0.22, sr.z - 0.10);
      shelfGroup.add(brL);
      var brR = brL.clone();
      brR.position.x = wingCenter;
      shelfGroup.add(brR);
    }

    // InstancedMesh 4: 全18枠の真鍮石座ゴブレット台＋36個の真鍮飾り鋲
    var cupProfile = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.15, 0.0),
      new THREE.Vector2(0.11, 0.04),
      new THREE.Vector2(0.07, 0.08),
      new THREE.Vector2(0.16, 0.13),
      new THREE.Vector2(0.13, 0.135),
      new THREE.Vector2(0.05, 0.10),
      new THREE.Vector2(0.0, 0.10)
    ];
    var shelfCupInst = new THREE.InstancedMesh(
      new THREE.LatheGeometry(cupProfile, 24),
      mats.hammeredBrass,
      18
    );
    var shelfStudInst = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.032, 14, 12),
      mats.brightGoldBrass,
      36
    );
    var shelfSlotWorldPositions = [];
    var cupIdx = 0;
    var studIdx = 0;
    for (var r = 0; r < shelfRows.length; r++) {
      var row = shelfRows[r];
      for (var c = 0; c < row.xs.length; c++) {
        var sx = row.xs[c];
        setInstanceTransform(shelfCupInst, cupIdx, new THREE.Vector3(sx, row.y, row.z), null, new THREE.Vector3(1, 1, 1));
        setInstanceTransform(shelfStudInst, studIdx++, new THREE.Vector3(sx - 0.16, row.y - 0.04, row.z + 0.28), null, new THREE.Vector3(1, 1, 1));
        setInstanceTransform(shelfStudInst, studIdx++, new THREE.Vector3(sx + 0.16, row.y - 0.04, row.z + 0.28), null, new THREE.Vector3(1, 1, 1));
        shelfSlotWorldPositions.push(new THREE.Vector3(sx, row.y + 0.24, -2.12 + row.z));
        cupIdx++;
      }
    }
    shelfCupInst.instanceMatrix.needsUpdate = true;
    shelfStudInst.instanceMatrix.needsUpdate = true;
    shelfCupInst.castShadow = true;
    shelfGroup.add(shelfCupInst);
    shelfGroup.add(shelfStudInst);
    scene.add(shelfGroup);

    // ===== 6. 天びん（3段階：小さな天びん → 大きな天びん → 玉の色が増えた装飾大天びん） =====
    var scaleRoot = new THREE.Group();
    scaleRoot.position.set(0, 0.0, 0.12);
    scene.add(scaleRoot);

    var scaleContactAO = makeContactAODisc(1.05, 0.85, 0.005, 0.88);
    scaleRoot.add(scaleContactAO);

    // 台座（段階2・3で外側鍛鉄リングが拡張）
    var baseProfile = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.76, 0.0),
      new THREE.Vector2(0.72, 0.09),
      new THREE.Vector2(0.56, 0.15),
      new THREE.Vector2(0.48, 0.24),
      new THREE.Vector2(0.26, 0.30),
      new THREE.Vector2(0.0, 0.30)
    ];
    var scaleBaseMesh = new THREE.Mesh(new THREE.LatheGeometry(baseProfile, 36), mats.hammeredBrass);
    scaleBaseMesh.castShadow = true;
    scaleBaseMesh.receiveShadow = true;
    scaleRoot.add(scaleBaseMesh);

    var ironOuterPedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.86, 0.98, 0.12, 36),
      mats.forgedIron
    );
    ironOuterPedestal.position.y = 0.06;
    ironOuterPedestal.castShadow = true;
    ironOuterPedestal.receiveShadow = true;
    ironOuterPedestal.visible = false;
    scaleRoot.add(ironOuterPedestal);

    // 支柱中央下の「結晶座（けんじゃの石が育つ聖杯座）」
    var crystalSeatGroup = new THREE.Group();
    crystalSeatGroup.position.set(0, 0.72, 0.18);
    scaleRoot.add(crystalSeatGroup);

    var chaliceProfile = [
      new THREE.Vector2(0.0, -0.34),
      new THREE.Vector2(0.18, -0.34),
      new THREE.Vector2(0.08, -0.16),
      new THREE.Vector2(0.10, -0.04),
      new THREE.Vector2(0.30, 0.06),
      new THREE.Vector2(0.34, 0.13),
      new THREE.Vector2(0.28, 0.13),
      new THREE.Vector2(0.20, 0.03),
      new THREE.Vector2(0.0, 0.01)
    ];
    var crystalChalice = new THREE.Mesh(new THREE.LatheGeometry(chaliceProfile, 32), mats.forgedIron);
    crystalChalice.castShadow = true;
    crystalSeatGroup.add(crystalChalice);

    // 結晶を抱える3本の真鍮爪
    for (var pri = 0; pri < 3; pri++) {
      var pAng = (pri / 3) * Math.PI * 2.0 + Math.PI * 0.5;
      var prongCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(Math.cos(pAng) * 0.24, 0.05, Math.sin(pAng) * 0.24),
        new THREE.Vector3(Math.cos(pAng) * 0.34, 0.22, Math.sin(pAng) * 0.34),
        new THREE.Vector3(Math.cos(pAng) * 0.25, 0.42, Math.sin(pAng) * 0.25)
      ]);
      var prongMesh = new THREE.Mesh(new THREE.TubeGeometry(prongCurve, 16, 0.024, 10, false), mats.brightGoldBrass);
      crystalSeatGroup.add(prongMesh);
    }

    var crystalCoreAnchor = new THREE.Group();
    crystalCoreAnchor.position.set(0, 0.30, 0);
    crystalSeatGroup.add(crystalCoreAnchor);

    var crystalGlowLight = new THREE.PointLight(0xffd060, 0.0, 4.5);
    crystalGlowLight.position.set(0, 0.35, 0.2);
    crystalSeatGroup.add(crystalGlowLight);

    // 結晶座周囲を回る育成エネルギーリング
    var growthOrbitRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.42, 0.016, 12, 36),
      mats.alignmentJewel.clone()
    );
    growthOrbitRing.rotation.x = Math.PI * 0.42;
    growthOrbitRing.visible = false;
    crystalCoreAnchor.add(growthOrbitRing);

    // 中心支柱（回転体）
    var pillarCurveProfile = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.16, 0.0),
      new THREE.Vector2(0.12, 0.28),
      new THREE.Vector2(0.15, 0.55),
      new THREE.Vector2(0.095, 1.35),
      new THREE.Vector2(0.14, 1.75),
      new THREE.Vector2(0.085, 2.15),
      new THREE.Vector2(0.13, 2.35),
      new THREE.Vector2(0.0, 2.40)
    ];
    var centerPillar = new THREE.Mesh(new THREE.LatheGeometry(pillarCurveProfile, 32), mats.hammeredBrass);
    centerPillar.position.set(0, 0.26, -0.05);
    centerPillar.castShadow = true;
    scaleRoot.add(centerPillar);

    // 段階3専用の天球儀装飾リング（Armillary Rings）
    var stage3ArmillaryGroup = new THREE.Group();
    var armRing1 = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.026, 14, 44), mats.brightGoldBrass);
    var armRing2 = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.020, 12, 40), mats.forgedIron);
    armRing2.rotation.y = Math.PI * 0.35;
    stage3ArmillaryGroup.add(armRing1);
    stage3ArmillaryGroup.add(armRing2);
    stage3ArmillaryGroup.visible = false;
    scaleRoot.add(stage3ArmillaryGroup);

    // 支点（Fulcrum）と固定側の上部釣り合い突起＋水平宝珠
    var fulcrumGroup = new THREE.Group();
    fulcrumGroup.position.set(0, 2.52, 0.0);
    scaleRoot.add(fulcrumGroup);

    var upperBracket = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.032, 14, 32, Math.PI), mats.hammeredBrass);
    upperBracket.position.y = 0.05;
    fulcrumGroup.add(upperBracket);

    // 固定側の上向き基準突起（下向き）
    var fixedPointer = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.19, 16), mats.brightGoldBrass);
    fixedPointer.rotation.x = Math.PI;
    fixedPointer.position.set(0, 0.23, 0.06);
    fulcrumGroup.add(fixedPointer);

    // 水平一致で白く輝く宝珠（文字・記号なしで「水平一致」を伝える構造）
    var levelJewelMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 1), mats.alignmentJewel);
    levelJewelMesh.position.set(0, 0.35, 0.06);
    fulcrumGroup.add(levelJewelMesh);

    // 回転する天びんの竿（BeamPivot）
    var beamPivot = new THREE.Group();
    fulcrumGroup.add(beamPivot);

    // 竿に固定された可動側の釣り合い針（水平のとき fixedPointer の先端とピタリ重なる）
    var movingPointer = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.22, 16), mats.brightGoldBrass);
    movingPointer.position.set(0, 0.03, 0.06);
    beamPivot.add(movingPointer);

    var fulcrumHub = new THREE.Mesh(new THREE.SphereGeometry(0.11, 24, 20), mats.brightGoldBrass);
    beamPivot.add(fulcrumHub);

    var beamVisualHolder = new THREE.Group();
    beamPivot.add(beamVisualHolder);

    // 左右吊り皿グループ（竿の先端に追従しつつ常に重力鉛直下向き＋二次振り子揺れ）
    var panLeftGroup = new THREE.Group();
    var panRightGroup = new THREE.Group();
    scaleRoot.add(panLeftGroup);
    scaleRoot.add(panRightGroup);

    function buildPanVisual(panRadius, panDepth, isOrnate) {
      var g = new THREE.Group();
      var pts = [];
      var segs = 14;
      for (var i = 0; i <= segs; i++) {
        var t = i / segs;
        var r = t * panRadius;
        var y = -panDepth * (1.0 - t * t);
        pts.push(new THREE.Vector2(r, y));
      }
      // 折り返し縁厚み
      pts.push(new THREE.Vector2(panRadius + 0.045, 0.035));
      pts.push(new THREE.Vector2(panRadius - 0.02, 0.045));
      for (var j = segs; j >= 0; j--) {
        var t2 = j / segs;
        var r2 = t2 * (panRadius - 0.025);
        var y2 = -panDepth * (1.0 - t2 * t2) + 0.035;
        pts.push(new THREE.Vector2(r2, y2));
      }
      var bowlGeo = new THREE.LatheGeometry(pts, 40);
      var bowl = new THREE.Mesh(bowlGeo, isOrnate ? mats.brightGoldBrass : mats.hammeredBrass);
      bowl.castShadow = true;
      bowl.receiveShadow = true;
      g.add(bowl);

      // 吊りフック環（上部の集合リング）
      var topHook = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.022, 12, 24), mats.brightGoldBrass);
      topHook.position.y = 1.18;
      g.add(topHook);

      // InstancedMesh 5: 皿を吊る3本の真鍮鎖リンク（3本 × 8リンク = 24リンク）
      var chainLinksPerStrand = 8;
      var totalLinks = 3 * chainLinksPerStrand;
      var linkGeo = new THREE.TorusGeometry(0.042, 0.013, 10, 18);
      var chainInst = new THREE.InstancedMesh(linkGeo, mats.hammeredBrass, totalLinks);
      var liIdx = 0;
      for (var st = 0; st < 3; st++) {
        var ang = (st / 3) * Math.PI * 2.0;
        var bx = Math.cos(ang) * (panRadius * 0.94);
        var bz = Math.sin(ang) * (panRadius * 0.94);
        for (var lk = 0; lk < chainLinksPerStrand; lk++) {
          var frac = (lk + 0.5) / chainLinksPerStrand;
          var lx = bx * (1.0 - frac);
          var lz = bz * (1.0 - frac);
          var ly = 0.04 + frac * 1.12;
          var rot = new THREE.Euler(0.22 * (1 - frac), ang + (lk % 2) * (Math.PI * 0.5), 0);
          setInstanceTransform(chainInst, liIdx++, new THREE.Vector3(lx, ly, lz), rot, new THREE.Vector3(1, 1.3, 1));
        }
      }
      chainInst.instanceMatrix.needsUpdate = true;
      g.add(chainInst);

      return g;
    }

    var currentVisualArmSpan = 1.56;
    var currentPanRadius = 0.62;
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
        // 第1段階：小さな天びん
        armSpan = 1.54;
        panR = 0.58;
        panD = 0.13;
        pillarScaleY = 0.94;
        fulcrumY = 2.42;
        ironOuterPedestal.visible = false;
        stage3ArmillaryGroup.visible = false;
        scaleContactAO.scale.set(0.95, 1, 0.95);
      } else if (stageIndex === 1) {
        // 第2段階：大きな天びん
        armSpan = 1.98;
        panR = 0.72;
        panD = 0.17;
        pillarScaleY = 1.08;
        fulcrumY = 2.74;
        ironOuterPedestal.visible = true;
        stage3ArmillaryGroup.visible = false;
        scaleContactAO.scale.set(1.22, 1, 1.22);
      } else {
        // 第3段階：玉の色が増えた装飾大天びん
        armSpan = 2.22;
        panR = 0.78;
        panD = 0.19;
        pillarScaleY = 1.14;
        fulcrumY = 2.88;
        ironOuterPedestal.visible = true;
        stage3ArmillaryGroup.visible = true;
        stage3ArmillaryGroup.position.set(0, fulcrumY, -0.02);
        scaleContactAO.scale.set(1.32, 1, 1.32);
      }

      currentVisualArmSpan = armSpan;
      currentPanRadius = panR;
      centerPillar.scale.set(1 + stageIndex * 0.12, pillarScaleY, 1 + stageIndex * 0.12);
      fulcrumGroup.position.y = fulcrumY;

      // 優美なS字曲線竿（TubeGeometry）
      var archLift = 0.08 + stageIndex * 0.04;
      var beamCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-armSpan, 0.0, 0),
        new THREE.Vector3(-armSpan * 0.55, archLift, 0),
        new THREE.Vector3(0, 0.02, 0),
        new THREE.Vector3(armSpan * 0.55, archLift, 0),
        new THREE.Vector3(armSpan, 0.0, 0)
      ]);
      var beamTube = new THREE.Mesh(
        new THREE.TubeGeometry(beamCurve, 44, 0.048 + stageIndex * 0.008, 16, false),
        stageIndex === 2 ? mats.brightGoldBrass : mats.hammeredBrass
      );
      beamTube.castShadow = true;
      beamVisualHolder.add(beamTube);

      if (stageIndex >= 1) {
        // 段階2・3の下部補強アーチリブ
        var lowerCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-armSpan * 0.85, -0.03, 0),
          new THREE.Vector3(-armSpan * 0.35, -0.14, 0),
          new THREE.Vector3(0, -0.04, 0),
          new THREE.Vector3(armSpan * 0.35, -0.14, 0),
          new THREE.Vector3(armSpan * 0.85, -0.03, 0)
        ]);
        var lowerRib = new THREE.Mesh(
          new THREE.TubeGeometry(lowerCurve, 32, 0.024, 12, false),
          mats.forgedIron
        );
        beamVisualHolder.add(lowerRib);
      }

      // 竿両端の宝珠フィニアル
      var tipGeo = new THREE.SphereGeometry(0.085 + stageIndex * 0.012, 24, 18);
      var tipL = new THREE.Mesh(tipGeo, mats.brightGoldBrass);
      tipL.position.set(-armSpan, 0, 0);
      var tipR = new THREE.Mesh(tipGeo, mats.brightGoldBrass);
      tipR.position.set(armSpan, 0, 0);
      beamVisualHolder.add(tipL);
      beamVisualHolder.add(tipR);

      var panVisualL = buildPanVisual(panR, panD, stageIndex === 2);
      var panVisualR = buildPanVisual(panR, panD, stageIndex === 2);
      panLeftGroup.add(panVisualL);
      panRightGroup.add(panVisualR);

      panLeftGroup.userData.orbHolder = new THREE.Group();
      panRightGroup.userData.orbHolder = new THREE.Group();
      panLeftGroup.add(panLeftGroup.userData.orbHolder);
      panRightGroup.add(panRightGroup.userData.orbHolder);
    }

    rebuildScaleForStage(0);

    // ===== 7. 右脇の「育ったタマゴそのもの」と彫刻巣座 =====
    var eggAltarGroup = new THREE.Group();
    eggAltarGroup.position.set(3.85, 0.0, -0.68);
    scene.add(eggAltarGroup);

    eggAltarGroup.add(makeContactAODisc(0.88, 0.88, 0.005, 0.88));

    var nestProfile = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.72, 0.0),
      new THREE.Vector2(0.66, 0.11),
      new THREE.Vector2(0.42, 0.22),
      new THREE.Vector2(0.36, 0.44),
      new THREE.Vector2(0.62, 0.62),
      new THREE.Vector2(0.68, 0.74),
      new THREE.Vector2(0.56, 0.75),
      new THREE.Vector2(0.38, 0.56),
      new THREE.Vector2(0.0, 0.52)
    ];
    var nestPedestal = new THREE.Mesh(new THREE.LatheGeometry(nestProfile, 40), mats.forgedIron);
    nestPedestal.castShadow = true;
    nestPedestal.receiveShadow = true;
    eggAltarGroup.add(nestPedestal);

    var nestBrassRim = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.042, 16, 40), mats.brightGoldBrass);
    nestBrassRim.rotation.x = Math.PI * 0.5;
    nestBrassRim.position.y = 0.74;
    eggAltarGroup.add(nestBrassRim);

    var nestVelvetCushion = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.14, 18, 36), mats.velvetCloth);
    nestVelvetCushion.rotation.x = Math.PI * 0.5;
    nestVelvetCushion.position.y = 0.66;
    nestVelvetCushion.receiveShadow = true;
    eggAltarGroup.add(nestVelvetCushion);

    // 高分割卵形回転体（LatheGeometry: 48プロファイル × 56分割）
    var eggPivot = new THREE.Group();
    eggPivot.position.set(0, 0.72, 0);
    eggAltarGroup.add(eggPivot);

    var eggPts = [];
    var eggH = 1.18;
    var eggR = 0.46;
    for (var ei = 0; ei <= 48; ei++) {
      var et = ei / 48;
      var thetaE = et * Math.PI;
      var radE = eggR * Math.sin(thetaE) * (1.0 + 0.18 * Math.cos(thetaE));
      var yE = (1.0 - Math.cos(thetaE)) * 0.5 * eggH;
      eggPts.push(new THREE.Vector2(Math.max(0.0, radE), yE));
    }
    var eggMesh = new THREE.Mesh(new THREE.LatheGeometry(eggPts, 56), mats.eggShell);
    eggMesh.castShadow = true;
    eggMesh.receiveShadow = true;
    eggMesh.userData.isEgg = true;
    eggPivot.add(eggMesh);

    var eggPointLight = new THREE.PointLight(0xffdfb0, 0.55, 5.2);
    eggPointLight.position.set(0, 1.35, 0.45);
    eggAltarGroup.add(eggPointLight);

    // タマゴ分岐形態A（穏やか丸石・中粒ルート）：真珠オーラリング＆真珠粒群
    var eggPearlHaloGroup = new THREE.Group();
    eggPearlHaloGroup.position.y = 0.56;
    eggPearlHaloGroup.visible = false;
    var haloRing1 = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.020, 14, 48), mats.brightGoldBrass);
    haloRing1.rotation.x = Math.PI * 0.42;
    eggPearlHaloGroup.add(haloRing1);
    var haloPearls = [];
    for (var hpi = 0; hpi < 8; hpi++) {
      var hpAng = (hpi / 8) * Math.PI * 2.0;
      var pearl = new THREE.Mesh(new THREE.SphereGeometry(0.058, 20, 16), mats.alignmentJewel);
      pearl.position.set(Math.cos(hpAng) * 0.62, Math.sin(hpAng) * 0.12, Math.sin(hpAng) * 0.62);
      eggPearlHaloGroup.add(pearl);
      haloPearls.push(pearl);
    }
    eggPivot.add(eggPearlHaloGroup);

    // タマゴ分岐形態B（深い傾き・大粒結晶ルート）：殻から隆起する立体鉱石稜線＆頂部クリスタル・クラウン
    var eggCrystalCrownGroup = new THREE.Group();
    eggCrystalCrownGroup.visible = false;
    eggPivot.add(eggCrystalCrownGroup);

    var crownSpireMeshes = [];
    // 頂部5連結晶冠
    for (var csi = 0; csi < 5; csi++) {
      var cAng = (csi / 5) * Math.PI * 2.0;
      var spireGroup = new THREE.Group();
      var spireH = csi === 0 ? 0.42 : 0.30;
      var spireR = csi === 0 ? 0.085 : 0.064;
      var bodyCyl = new THREE.Mesh(new THREE.CylinderGeometry(spireR, spireR * 0.82, spireH * 0.65, 6), mats.crystalMaterials.yellow);
      var tipCone = new THREE.Mesh(new THREE.ConeGeometry(spireR, spireH * 0.45, 6), mats.crystalMaterials.yellow);
      tipCone.position.y = spireH * 0.54;
      spireGroup.add(bodyCyl);
      spireGroup.add(tipCone);
      if (csi === 0) {
        spireGroup.position.set(0, eggH + 0.04, 0);
      } else {
        spireGroup.position.set(Math.cos(cAng) * 0.17, eggH - 0.06, Math.sin(cAng) * 0.17);
        spireGroup.rotation.z = -Math.cos(cAng) * 0.42;
        spireGroup.rotation.x = Math.sin(cAng) * 0.42;
      }
      eggCrystalCrownGroup.add(spireGroup);
      crownSpireMeshes.push(bodyCyl, tipCone);
    }

    // 殻の側面から突き出す結晶稜線クラスター（6箇所）
    var flankCrystalGroups = [];
    for (var fci = 0; fci < 6; fci++) {
      var fAng = (fci / 6) * Math.PI * 2.0 + 0.3;
      var fg = new THREE.Group();
      var fcCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.04, 0.22, 6), mats.crystalMaterials.purple);
      var fcTip = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.15, 6), mats.crystalMaterials.purple);
      fcTip.position.y = 0.18;
      fg.add(fcCyl);
      fg.add(fcTip);
      fg.position.set(Math.cos(fAng) * 0.42, 0.48 + (fci % 2) * 0.22, Math.sin(fAng) * 0.42);
      fg.rotation.z = -Math.cos(fAng) * 0.85;
      fg.rotation.x = Math.sin(fAng) * 0.85;
      fg.visible = false;
      eggCrystalCrownGroup.add(fg);
      flankCrystalGroups.push({ group: fg, meshes: [fcCyl, fcTip] });
    }

    // ===== 8. 左脇の錬金水盤（水面テクスチャ付き）と真鍮砂時計（非文字リセット置物） =====
    var basinGroup = new THREE.Group();
    basinGroup.position.set(-3.88, 0.0, -0.82);
    basinGroup.add(makeContactAODisc(0.76, 0.76, 0.005, 0.84));

    var basinPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.56, 0.0),
      new THREE.Vector2(0.48, 0.10),
      new THREE.Vector2(0.68, 0.30),
      new THREE.Vector2(0.72, 0.40),
      new THREE.Vector2(0.64, 0.41),
      new THREE.Vector2(0.54, 0.22),
      new THREE.Vector2(0.0, 0.18)
    ];
    var stoneBasin = new THREE.Mesh(new THREE.LatheGeometry(basinPts, 36), mats.masonryWall);
    stoneBasin.castShadow = true;
    stoneBasin.receiveShadow = true;
    basinGroup.add(stoneBasin);

    var waterDisc = new THREE.Mesh(new THREE.CircleGeometry(0.61, 36), mats.waterSurface);
    waterDisc.rotation.x = -Math.PI * 0.5;
    waterDisc.position.y = 0.35;
    basinGroup.add(waterDisc);
    scene.add(basinGroup);

    // 真鍮砂時計（タップで180度反転して最初からやり直せる非文字・非記号の実在3D器具）
    var hourglassRoot = new THREE.Group();
    hourglassRoot.position.set(-3.72, 0.0, 1.08);
    hourglassRoot.add(makeContactAODisc(0.42, 0.42, 0.005, 0.82));

    var hourglassFlipPivot = new THREE.Group();
    hourglassFlipPivot.position.y = 0.46;
    hourglassRoot.add(hourglassFlipPivot);

    var hgCapGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.06, 28);
    var hgTopCap = new THREE.Mesh(hgCapGeo, mats.hammeredBrass);
    hgTopCap.position.y = 0.42;
    hgTopCap.castShadow = true;
    var hgBotCap = new THREE.Mesh(hgCapGeo, mats.hammeredBrass);
    hgBotCap.position.y = -0.42;
    hgBotCap.castShadow = true;
    hourglassFlipPivot.add(hgTopCap);
    hourglassFlipPivot.add(hgBotCap);

    for (var hsi = 0; hsi < 3; hsi++) {
      var hsAng = (hsi / 3) * Math.PI * 2.0;
      var rod = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.82, 12), mats.brightGoldBrass);
      rod.position.set(Math.cos(hsAng) * 0.23, 0, Math.sin(hsAng) * 0.23);
      hourglassFlipPivot.add(rod);
    }

    var bulbPts = [
      new THREE.Vector2(0.0, -0.39),
      new THREE.Vector2(0.18, -0.35),
      new THREE.Vector2(0.19, -0.18),
      new THREE.Vector2(0.032, 0.0),
      new THREE.Vector2(0.19, 0.18),
      new THREE.Vector2(0.18, 0.35),
      new THREE.Vector2(0.0, 0.39)
    ];
    var hgGlass = new THREE.Mesh(new THREE.LatheGeometry(bulbPts, 28), mats.hourglassGlass);
    hgGlass.userData.isHourglass = true;
    hgTopCap.userData.isHourglass = true;
    hgBotCap.userData.isHourglass = true;
    hourglassFlipPivot.add(hgGlass);

    var sandCone = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.22, 20), mats.crystalMaterials.yellow);
    sandCone.position.y = -0.26;
    hourglassFlipPivot.add(sandCone);
    scene.add(hourglassRoot);

    // ===== 9. 色玉と3段階けんじゃの石のメッシュ生成ファクトリ =====
    var sharedOrbGeo = new THREE.SphereGeometry(0.225, 36, 28);
    var sharedOrbCoreGeo = new THREE.OctahedronGeometry(0.10, 1);

    function createOrbMesh(colorId) {
      var g = new THREE.Group();
      var outer = new THREE.Mesh(sharedOrbGeo, mats.orbMaterials[colorId]);
      outer.castShadow = true;
      outer.receiveShadow = true;
      var core = new THREE.Mesh(sharedOrbCoreGeo, mats.orbCoreMaterials[colorId]);
      var ao = makeContactAODisc(0.23, 0.23, -0.215, 0.62);
      g.add(outer);
      g.add(core);
      g.add(ao);
      g.userData.colorId = colorId;
      g.userData.outerMesh = outer;
      g.userData.coreMesh = core;
      g.userData.aoMesh = ao;
      return g;
    }

    // けんじゃの石（tier 1: 小粒の丸石 / tier 2: 中粒の多面石 / tier 3: 大粒の輝く結晶石）
    function createPhilosopherStoneMesh(tier, colorId) {
      var cid = COLOR_PALETTE[colorId] ? colorId : 'yellow';
      var cMat = mats.crystalMaterials[cid];
      var g = new THREE.Group();

      if (tier <= 1) {
        // 第1成長：小粒の滑らかな丸石（カボション回転楕円体＋真鍮座環）
        var pebble = new THREE.Mesh(new THREE.SphereGeometry(0.155, 32, 24), cMat);
        pebble.scale.set(1.0, 0.82, 1.0);
        pebble.castShadow = true;
        var ringlet = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.020, 12, 24), mats.hammeredBrass);
        ringlet.rotation.x = Math.PI * 0.5;
        ringlet.position.y = -0.08;
        g.add(pebble);
        g.add(ringlet);
      } else if (tier === 2) {
        // 第2成長：中粒の多面カット石（8角ブリリアント両錐体）
        var gemPts = [
          new THREE.Vector2(0.0, -0.20),
          new THREE.Vector2(0.18, -0.03),
          new THREE.Vector2(0.21, 0.06),
          new THREE.Vector2(0.13, 0.19),
          new THREE.Vector2(0.0, 0.21)
        ];
        var gem = new THREE.Mesh(new THREE.LatheGeometry(gemPts, 8), cMat);
        gem.castShadow = true;
        var innerCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), mats.orbCoreMaterials[cid]);
        var collar = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.022, 12, 24), mats.brightGoldBrass);
        collar.rotation.x = Math.PI * 0.5;
        collar.position.y = -0.10;
        g.add(gem);
        g.add(innerCore);
        g.add(collar);
      } else {
        // 第3成長：大粒の輝く複合結晶石（主六角両錐柱＋4本の副結晶スピア＋金線台座）
        var mainShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.105, 0.30, 6), cMat);
        mainShaft.position.y = 0.04;
        mainShaft.castShadow = true;
        var topPyr = new THREE.Mesh(new THREE.ConeGeometry(0.125, 0.19, 6), cMat);
        topPyr.position.y = 0.285;
        var botPyr = new THREE.Mesh(new THREE.ConeGeometry(0.105, 0.12, 6), cMat);
        botPyr.rotation.x = Math.PI;
        botPyr.position.y = -0.17;
        g.add(mainShaft);
        g.add(topPyr);
        g.add(botPyr);

        for (var si2 = 0; si2 < 4; si2++) {
          var sAng = (si2 / 4) * Math.PI * 2.0 + 0.4;
          var sub = new THREE.Group();
          var subCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.048, 0.19, 6), cMat);
          var subTip = new THREE.Mesh(new THREE.ConeGeometry(0.062, 0.12, 6), cMat);
          subTip.position.y = 0.155;
          sub.add(subCyl);
          sub.add(subTip);
          sub.position.set(Math.cos(sAng) * 0.12, -0.02, Math.sin(sAng) * 0.12);
          sub.rotation.z = -Math.cos(sAng) * 0.58;
          sub.rotation.x = Math.sin(sAng) * 0.58;
          g.add(sub);
        }

        var crownSetting = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.024, 12, 24), mats.brightGoldBrass);
        crownSetting.rotation.x = Math.PI * 0.5;
        crownSetting.position.y = -0.13;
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
    createWorldModels: createWorldModels
  };
})(typeof window !== 'undefined' ? window : globalThis);

/*
================================================================================
【完了条件：全マテリアルと使用プロシージャルマップの1対1対応表】
--------------------------------------------------------------------------------
1.  mat_workshop_stone_floor    | stoneFloor (1024x1024)     : map, bumpMap, roughnessMap
2.  mat_workbench_walnut_wood   | walnutWood (1024x1024)     : map, bumpMap, roughnessMap
3.  mat_collector_shelf_wood    | walnutWood (1024x1024)     : map, bumpMap, roughnessMap
4.  mat_scale_hammered_brass    | hammeredBrass (512x512)    : map, bumpMap, roughnessMap
5.  mat_ornate_gold_brass       | hammeredBrass (512x512)    : map, bumpMap, roughnessMap
6.  mat_forged_black_iron       | forgedIron (512x512)       : map, bumpMap, roughnessMap
7.  mat_crimson_velvet_cloth    | velvetCloth (512x512)      : map, bumpMap, roughnessMap
8.  mat_arch_masonry_wall       | masonryWall (512x512)      : map, bumpMap, roughnessMap
9.  mat_philosopher_egg_shell   | eggShell (512x512)         : map, bumpMap, roughnessMap
10. mat_basin_water_surface     | waterBasin (512x512)       : map, bumpMap, roughnessMap
11. mat_hourglass_clear_glass   | crystalStone (512x512)     : map, roughnessMap (transparent)
12. mat_courtyard_moss_hills    | mossGrass (512x512)        : map, bumpMap, roughnessMap
13. mat_courtyard_tree_foliage  | mossGrass (512x512)        : map, bumpMap, roughnessMap
14. mat_level_alignment_jewel   | crystalStone (512x512)     : map, bumpMap, roughnessMap
15. mat_contact_ao_shadow       | contactAO (256x256)        : radial soft alpha map
16. mat_gradient_skydome        | skyDome vertexColors       : 3-stop zenith/twilight/horizon gradient
17. mat_orb_glass_red           | orbGlass.red (512x512)     : map, bumpMap, roughnessMap
18. mat_orb_glass_blue          | orbGlass.blue (512x512)    : map, bumpMap, roughnessMap
19. mat_orb_glass_yellow        | orbGlass.yellow (512x512)  : map, bumpMap, roughnessMap
20. mat_orb_glass_green         | orbGlass.green (512x512)   : map, bumpMap, roughnessMap
21. mat_orb_glass_purple        | orbGlass.purple (512x512)  : map, bumpMap, roughnessMap
22. mat_orb_inner_core_red      | crystalStone (512x512)     : map, roughnessMap, emissive
23. mat_orb_inner_core_blue     | crystalStone (512x512)     : map, roughnessMap, emissive
24. mat_orb_inner_core_yellow   | crystalStone (512x512)     : map, roughnessMap, emissive
25. mat_orb_inner_core_green    | crystalStone (512x512)     : map, roughnessMap, emissive
26. mat_orb_inner_core_purple   | crystalStone (512x512)     : map, roughnessMap, emissive
27. mat_philosopher_stone_red   | crystalStone (512x512)     : map, bumpMap, roughnessMap, emissive
28. mat_philosopher_stone_blue  | crystalStone (512x512)     : map, bumpMap, roughnessMap, emissive
29. mat_philosopher_stone_yellow| crystalStone (512x512)     : map, bumpMap, roughnessMap, emissive
30. mat_philosopher_stone_green | crystalStone (512x512)     : map, bumpMap, roughnessMap, emissive
31. mat_philosopher_stone_purple| crystalStone (512x512)     : map, bumpMap, roughnessMap, emissive
================================================================================
*/
