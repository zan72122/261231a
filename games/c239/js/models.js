/**
 * js/models.js
 * 「けんじゃの たまご」実在建築空間・多素材工芸ディテール・立体山岳遠景3D造形モジュール (v3)
 * - Three.js r128 完全互換：InstancedMesh と通常 Mesh のマテリアル完全分離＆全インスタンス setColorAt 徹底
 * - Contact AO / コースティクス影の toneMapped:false + polygonOffset 適用、ランナー・銅トレイ上の正確な接地、玉の球面キャップAO
 * - 双翼キュリオ飾り戸棚の立体アルコーブ化（タフティング深紅ダマスクビロード・真鍮飾り鋲36個・黒檀挽物小柱16本・透かし小アーチ幕板18枠・棚下AO帯・1.35倍大型石座）
 * - 窓台の大型真鍮天球儀＆三連ガラス冷却管アランビック蒸留塔、机奥の見開き天体写本スタンド＆蛇紋岩乳鉢・真鍮乳棒
 * - 左右30度振り・大型2段袖壁棚の完全非対称化（左：金箔押し革装フォリオ古書5冊・ルビー試薬瓶・銅レトルト・マヨリカ薬壺・乾燥薬草束／右：真鍮屈折望遠鏡・ベルジャー紫水晶ジオード・平面アストロラーベ・霊薬フラスコ・写本と青銅ブックエンド）
 * - 机天板の留め継ぎ端框・千切り契り6個・真鍮秤量アーク象嵌・基準分銅4個セット・真鍮コンパス＆拡大鏡＆水晶欠片
 * - 視線開放テラス欄干 → U字谷と3段石垣・夕映え蛇行川・五連アーチ古代水道橋・円筒天文見張り塔 → 3層3D立体山岳メッシュ＆3層谷霧 → バンディングなし夕空＆二層雲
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
   * swapTopUV=true のとき上面UVを90度直交回転（留め継ぎ端框の木目直交表現用）
   */
  function applyNormalizedBoxUVs(geometry, scaleU, scaleV, swapTopUV) {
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
        if (swapTopUV) {
          u = ((z - minZ) / spanZ) * su;
          v = ((x - minX) / spanX) * sv;
        } else {
          u = ((x - minX) / spanX) * su;
          v = ((z - minZ) / spanZ) * sv;
        }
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

  function createBeveledSlabGeometry(w, d, thickness, cornerR, bevelSize, scaleU, scaleV, holes, swapTopUV) {
    var shape = makeRoundedRectShape(w, d, cornerR || 0.14);
    if (holes && holes.length) {
      for (var i = 0; i < holes.length; i++) shape.holes.push(holes[i]);
    }
    var bSize = bevelSize !== undefined ? bevelSize : 0.032;
    var maxDim = Math.max(w, d);
    var bevSegs = maxDim < 0.75 ? 2 : (maxDim < 2.5 ? 3 : 4);
    var curSegs = maxDim < 0.75 ? 6 : (maxDim < 2.5 ? 10 : 16);
    var geo = new THREE.ExtrudeGeometry(shape, {
      depth: thickness,
      bevelEnabled: bSize > 0.0005,
      bevelSegments: bevSegs,
      steps: 1,
      bevelSize: bSize,
      bevelThickness: bSize,
      curveSegments: curSegs
    });
    geo.rotateX(-Math.PI * 0.5);
    return applyNormalizedBoxUVs(geo, scaleU || 1.0, scaleV || 1.0, swapTopUV);
  }

  /**
   * 色玉用の凹面追従球面キャップAOジオメトリ（皿内面やスエード穴から四角い影板が飛び出すのを防ぐ多段同心円ドーム）
   */
  function createSphericalCapAOGeometry(radius, radialSegs, ringSegs, liftCoeff) {
    var rSeg = radialSegs || 24;
    var nRings = ringSegs || 4;
    var kLift = liftCoeff !== undefined ? liftCoeff : 0.42;
    var positions = [0, 0, 0];
    var uvs = [0.5, 0.5];
    var indices = [];

    for (var ri = 1; ri <= nRings; ri++) {
      var r = (ri / nRings) * radius;
      var yLift = (r * r) * kLift;
      for (var si = 0; si < rSeg; si++) {
        var ang = (si / rSeg) * Math.PI * 2.0;
        var px = Math.cos(ang) * r;
        var pz = Math.sin(ang) * r;
        positions.push(px, yLift, pz);
        uvs.push(0.5 + (px / (radius * 2.0)), 0.5 - (pz / (radius * 2.0)));
      }
    }

    for (var s0 = 0; s0 < rSeg; s0++) {
      var next0 = (s0 + 1) % rSeg;
      indices.push(0, 1 + next0, 1 + s0);
    }
    for (var rStep = 0; rStep < nRings - 1; rStep++) {
      var ringA = 1 + rStep * rSeg;
      var ringB = 1 + (rStep + 1) * rSeg;
      for (var s1 = 0; s1 < rSeg; s1++) {
        var n1 = (s1 + 1) % rSeg;
        indices.push(ringA + s1, ringA + n1, ringB + n1);
        indices.push(ringA + s1, ringB + n1, ringB + s1);
      }
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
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
      radii.push(baseR * (0.86 + 0.28 * seededUnit(s, i * 7 + 3)));
    }
    var tipLen = totalLen * (0.30 + 0.12 * seededUnit(s, 51));
    var botLen = doubleTerminated ? totalLen * 0.22 : 0.0;
    var shaftBot = -totalLen * 0.35 + botLen;
    var shaftTop = totalLen * 0.65 - tipLen;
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
      var shoulderOffset = ((k & 1) === 0 ? 0.045 : -0.045) * totalLen + (seededUnit(s, k + 131) - 0.5) * 0.03 * totalLen;
      botRing.push([Math.cos(ang) * rk * 0.94, shaftBot, Math.sin(ang) * rk * 0.94]);
      topRing.push([Math.cos(ang) * rk * taper, shaftTop + shoulderOffset, Math.sin(ang) * rk * taper]);
    }

    for (var f = 0; f < sides; f++) {
      var nf = (f + 1) % sides;
      var b0 = botRing[f], b1 = botRing[nf];
      var t0 = topRing[f], t1 = topRing[nf];
      var u0 = f / sides, u1 = (f + 1) / sides;

      pushTri(b0[0], b0[1], b0[2], b1[0], b1[1], b1[2], t1[0], t1[1], t1[2], u0, 0.15, u1, 0.15, u1, 0.72);
      pushTri(b0[0], b0[1], b0[2], t1[0], t1[1], t1[2], t0[0], t0[1], t0[2], u0, 0.15, u1, 0.72, u0, 0.72);
      pushTri(t0[0], t0[1], t0[2], t1[0], t1[1], t1[2], apexX, apexY, apexZ, u0, 0.72, u1, 0.72, (u0 + u1) * 0.5, 1.0);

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
   * 谷底を蛇行する川の中心線 Z(x)（左奥西側の夕陽方向から右中景へ緩やかに蛇行）
   */
  function getRiverCenterZ(x) {
    return -27.5 + x * 0.30 + Math.sin(x * 0.13 + 0.6) * 3.8;
  }

  /**
   * U字谷〜対岸3段石積み段丘〜対岸丘陵尾根を描く立体盆地地形 getValleyHeight(x, z)
   * テラス欄干 (z=-8.6, 上端 y=-0.22m) 越しに谷底の川・段々石垣・水道橋・石塔がくっきり開ける断面設計
   */
  function getValleyHeight(x, z) {
    var baseProfile;
    if (z >= -23.0) {
      // テラス直下 (z=-10, y=-1.65) から谷底最深部 (z=-23, y=-3.48) へ下る手前斜面
      var tDown = Math.max(0.0, Math.min(1.0, (-z - 10.0) / 13.0));
      baseProfile = -1.65 - Math.sin(tDown * Math.PI * 0.5) * 1.83;
    } else {
      // 谷底 (z=-23, y=-3.48) から対岸段々畑斜面を経て丘陵尾根 (z=-47) へ上がり、山稜手前の霧谷 (z<-49) へ緩やかに落ちる
      var tUp = Math.max(0.0, Math.min(1.0, (-z - 23.0) / 24.0));
      var farTrough = z < -48.0 ? Math.min(2.6, (-z - 48.0) * 0.22) : 0.0;
      baseProfile = -3.48 + Math.pow(tUp, 1.12) * 0.88 - farTrough;
    }

    // 対岸斜面の3段石積み段々畑ステップ (z ≈ -26m, -34m, -43m)
    var step1 = 1.0 / (1.0 + Math.exp((z + 26.0 + Math.sin(x * 0.13) * 1.5) * 2.2));
    var step2 = 1.0 / (1.0 + Math.exp((z + 34.0 + Math.cos(x * 0.11) * 1.8) * 2.0));
    var step3 = 1.0 / (1.0 + Math.exp((z + 43.0 + Math.sin(x * 0.09 + 1.1) * 2.0) * 1.8));
    var terraceRise = step1 * 0.36 + step2 * 0.42 + step3 * 0.46;

    // 左右両翼がせり上がるU字盆地プロファイル＋自然丘陵うねり
    var valleyBowl = Math.min(2.1, (x * x) * 0.0022);
    var rolling = Math.sin(x * 0.12 + z * 0.09) * 0.28 + Math.cos(x * 0.22 - z * 0.14) * 0.16;

    // 蛇行する川筋に沿った河床の掘り込み溝
    var rz = getRiverCenterZ(x);
    var dRiver = Math.abs(z - rz);
    var riverChannel = dRiver < 4.2 ? -0.52 * Math.pow(1.0 - dRiver / 4.2, 1.6) : 0.0;

    return baseProfile + terraceRise + valleyBowl + rolling + riverChannel;
  }

  function createWorldModels(scene, textures) {
    var registry = [];
    function regMat(name, mat, mapDesc) {
      registry.push({ materialName: name, maps: mapDesc });
      return mat;
    }

    // ===== 全マテリアル定義（Sobel法線＋素材別PBR＋InstancedMesh専用クローン完全分離） =====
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

      agedOakTable: regMat('mat_workbench_aged_oak_planks', new THREE.MeshPhysicalMaterial({
        map: textures.agedOakPlanks.map,
        normalMap: textures.agedOakPlanks.normalMap,
        normalScale: new THREE.Vector2(0.78, 0.78),
        roughnessMap: textures.agedOakPlanks.roughnessMap,
        roughness: 0.78,
        metalness: 0.04,
        clearcoat: 0.24,
        clearcoatRoughness: 0.38,
        envMapIntensity: 1.05
      }), 'agedOakPlanks(2048x2048): unequal 5-plank oak + medullary rays + live knots + beeswax wear sheen'),

      agedOakBreadboard: regMat('mat_workbench_breadboard_oak', new THREE.MeshPhysicalMaterial({
        map: textures.agedOakPlanks.map,
        normalMap: textures.agedOakPlanks.normalMap,
        normalScale: new THREE.Vector2(0.72, 0.72),
        roughnessMap: textures.agedOakPlanks.roughnessMap,
        roughness: 0.72,
        metalness: 0.04,
        clearcoat: 0.26,
        clearcoatRoughness: 0.36,
        envMapIntensity: 1.05
      }), 'agedOakPlanks(2048x2048 perpendicular UV): breadboard end rail joinery'),

      agedOakTiled: regMat('mat_furniture_aged_oak_wood', new THREE.MeshStandardMaterial({
        color: 0xd4bc9e,
        map: textures.agedOakPlanks.tiledMap,
        normalMap: textures.agedOakPlanks.tiledNormal,
        normalScale: new THREE.Vector2(0.52, 0.52),
        roughnessMap: textures.agedOakPlanks.tiledRough,
        roughness: 0.66,
        metalness: 0.05,
        envMapIntensity: 0.80
      }), 'agedOakPlanks_tiled(2048x2048 repeat 2,2): map, normalMap, roughnessMap'),

      crimsonRunner: regMat('mat_crimson_brocade_runner', new THREE.MeshPhysicalMaterial({
        map: textures.crimsonWovenRunner.map,
        normalMap: textures.crimsonWovenRunner.normalMap,
        normalScale: new THREE.Vector2(0.42, 0.42),
        roughnessMap: textures.crimsonWovenRunner.roughnessMap,
        metalnessMap: textures.crimsonWovenRunner.metalnessMap,
        roughness: 0.92,
        metalness: 0.92,
        sheen: new THREE.Color(0x541220),
        envMapIntensity: 0.90
      }), 'crimsonWovenRunner(1024x1024 repeat 1,1): map, normalMap, roughnessMap, metalnessMap'),

      velvetCushion: regMat('mat_tufted_damask_velvet_alcove', new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        map: textures.tuftedDamaskVelvet.map,
        normalMap: textures.tuftedDamaskVelvet.normalMap,
        normalScale: new THREE.Vector2(0.68, 0.68),
        roughnessMap: textures.tuftedDamaskVelvet.roughnessMap,
        roughness: 0.86,
        metalness: 0.04,
        sheen: new THREE.Color(0x7c1c30),
        envMapIntensity: 0.65
      }), 'tuftedDamaskVelvet(512x512 repeat 3,3): diamond tufting map, normalMap, roughnessMap'),

      honedSlate: regMat('mat_honed_dark_slate', new THREE.MeshStandardMaterial({
        map: textures.honedDarkSlate.map,
        normalMap: textures.honedDarkSlate.normalMap,
        normalScale: new THREE.Vector2(0.38, 0.38),
        roughnessMap: textures.honedDarkSlate.roughnessMap,
        roughness: 0.46,
        metalness: 0.08,
        envMapIntensity: 0.95
      }), 'honedDarkSlate(512x512): map, normalMap, roughnessMap'),

      ebonizedOak: regMat('mat_ebonized_oak_wood', new THREE.MeshStandardMaterial({
        map: textures.ebonizedOakSuede.wood.map,
        normalMap: textures.ebonizedOakSuede.wood.normalMap,
        normalScale: new THREE.Vector2(0.40, 0.40),
        roughnessMap: textures.ebonizedOakSuede.wood.roughnessMap,
        roughness: 0.46,
        metalness: 0.06,
        envMapIntensity: 0.95
      }), 'ebonizedOakSuede.wood(512x512): map, normalMap, roughnessMap'),

      darkSuede: regMat('mat_tray_dark_suede_lining', new THREE.MeshStandardMaterial({
        map: textures.ebonizedOakSuede.suede.map,
        normalMap: textures.ebonizedOakSuede.suede.normalMap,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughnessMap: textures.ebonizedOakSuede.suede.roughnessMap,
        roughness: 0.94,
        metalness: 0.02,
        envMapIntensity: 0.32
      }), 'ebonizedOakSuede.suede(512x512): map, normalMap, roughnessMap'),

      serpentineMarble: regMat('mat_serpentine_marble_altar', new THREE.MeshPhysicalMaterial({
        map: textures.serpentineMarble.map,
        normalMap: textures.serpentineMarble.normalMap,
        normalScale: new THREE.Vector2(0.24, 0.24),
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
        normalScale: new THREE.Vector2(0.40, 0.40),
        roughnessMap: textures.agedCopperTray.roughnessMap,
        roughness: 0.42,
        metalness: 0.86,
        envMapIntensity: 1.38
      }), 'agedCopperTray(512x512): map, normalMap, roughnessMap'),

      patinatedBronze: regMat('mat_patinated_cast_bronze', new THREE.MeshStandardMaterial({
        map: textures.patinatedCastBronze.map,
        normalMap: textures.patinatedCastBronze.normalMap,
        normalScale: new THREE.Vector2(0.36, 0.36),
        roughnessMap: textures.patinatedCastBronze.roughnessMap,
        roughness: 0.52,
        metalness: 0.82,
        envMapIntensity: 1.28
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
        roughness: 0.23,
        metalness: 0.92,
        envMapIntensity: 1.68
      }), 'burnishedBrass(512x512): map, normalMap, roughnessMap'),

      chainBrassInstanced: regMat('mat_scale_chain_patina_brass', new THREE.MeshStandardMaterial({
        map: textures.burnishedBrass.map,
        normalMap: textures.burnishedBrass.normalMap,
        normalScale: new THREE.Vector2(0.20, 0.20),
        roughnessMap: textures.burnishedBrass.roughnessMap,
        roughness: 0.30,
        metalness: 0.88,
        envMapIntensity: 1.45
      }), 'burnishedBrass_instanced_chain(512x512): map, normalMap, roughnessMap + instanceColor'),

      forgedIron: regMat('mat_forged_black_iron', new THREE.MeshStandardMaterial({
        map: textures.forgedBlackIron.map,
        normalMap: textures.forgedBlackIron.normalMap,
        normalScale: new THREE.Vector2(0.40, 0.40),
        roughnessMap: textures.forgedBlackIron.roughnessMap,
        roughness: 0.64,
        metalness: 0.78,
        envMapIntensity: 0.98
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

      riverWater: regMat('mat_valley_winding_river_water', new THREE.MeshPhysicalMaterial({
        color: 0xc29072,
        normalMap: textures.waterNormalAndBed.waterNormal,
        normalScale: new THREE.Vector2(0.34, 0.34),
        roughness: 0.07,
        metalness: 0.08,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
        reflectivity: 0.96,
        envMapIntensity: 2.65,
        emissive: 0x381d14,
        emissiveIntensity: 0.35,
        transparent: true,
        opacity: 0.82,
        depthWrite: false
      }), 'waterNormal(512x512): sunset-reflecting valley river surface'),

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
        opacity: 0.34,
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

      illuminatedPage: regMat('mat_illuminated_celestial_vellum', new THREE.MeshStandardMaterial({
        map: textures.illuminatedPage.map,
        normalMap: textures.illuminatedPage.normalMap,
        normalScale: new THREE.Vector2(0.32, 0.32),
        roughnessMap: textures.illuminatedPage.roughnessMap,
        roughness: 0.72,
        metalness: 0.14,
        envMapIntensity: 0.85,
        side: THREE.DoubleSide
      }), 'illuminatedPage(512x512): geometric celestial orbital diagram vellum (zero text)'),

      majolicaGlaze: regMat('mat_tin_glazed_majolica_ceramic', new THREE.MeshPhysicalMaterial({
        map: textures.majolicaGlaze.map,
        normalMap: textures.majolicaGlaze.normalMap,
        normalScale: new THREE.Vector2(0.34, 0.34),
        roughnessMap: textures.majolicaGlaze.roughnessMap,
        roughness: 0.20,
        metalness: 0.02,
        clearcoat: 0.82,
        clearcoatRoughness: 0.11,
        envMapIntensity: 1.30
      }), 'majolicaGlaze(512x512): crackle tin glaze + cobalt & ochre botanical scroll'),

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
        normalScale: new THREE.Vector2(0.58, 0.58),
        roughnessMap: textures.barkAndFoliage.terrain.roughnessMap,
        vertexColors: true,
        roughness: 0.90,
        metalness: 0.02,
        envMapIntensity: 0.38
      }), 'barkAndFoliage.terrain(512x512): map, normalMap, roughnessMap + vertexColors'),

      mountainRock: regMat('mat_distant_3d_mountain_rock', new THREE.MeshStandardMaterial({
        map: textures.mountainRock.map,
        normalMap: textures.mountainRock.normalMap,
        normalScale: new THREE.Vector2(0.65, 0.65),
        roughnessMap: textures.mountainRock.roughnessMap,
        vertexColors: true,
        roughness: 0.90,
        metalness: 0.02,
        envMapIntensity: 0.32
      }), 'mountainRock(512x512): 3D stratified mountain ridge PBR + directional vertexColors'),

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

      herbFoliage: regMat('mat_dried_herb_swag_foliage', new THREE.MeshStandardMaterial({
        color: 0x8f9c6e,
        map: textures.barkAndFoliage.foliage.map,
        normalMap: textures.barkAndFoliage.foliage.normalMap,
        normalScale: new THREE.Vector2(0.50, 0.50),
        roughnessMap: textures.barkAndFoliage.foliage.roughnessMap,
        roughness: 0.88,
        metalness: 0.02,
        envMapIntensity: 0.32
      }), 'barkAndFoliage.foliage(512x512): hanging dried botanical herb bundle'),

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
        opacity: 0.84,
        depthWrite: false,
        toneMapped: false,
        fog: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2
      }), 'contactAO(256x256): toneMapped:false + polygonOffset radial contact occlusion'),

      shelfLinearAO: regMat('mat_curio_under_shelf_ao', new THREE.MeshBasicMaterial({
        map: textures.shelfLinearAO,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
        toneMapped: false,
        fog: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2
      }), 'shelfLinearAO(32x128): under-shelf vertical shadow pooling gradient'),

      cloudVeil: regMat('mat_twilight_cloud_veil', new THREE.MeshBasicMaterial({
        map: textures.twilightCloudVeil,
        transparent: true,
        opacity: 0.92,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false
      }), 'twilightCloudVeil(1024x512): FBM underlit twilight cumulus cloud layer'),

      highCirrus: regMat('mat_twilight_high_cirrus', new THREE.MeshBasicMaterial({
        map: textures.highCirrus,
        transparent: true,
        opacity: 0.58,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false
      }), 'highCirrus(1024x512): high-altitude peach-gold windswept cirrus streaks'),

      orbMaterials: {},
      orbAbsorptionMaterials: {},
      orbCoreMaterials: {},
      crystalMaterials: {},
      causticDecalMaterials: {},
      leatherTomeMaterials: []
    };

    // Three.js r128 必須要件：InstancedMesh 専用マテリアルを通常 Mesh から完全分離
    mats.forgedIronInst = regMat('mat_forged_black_iron_instanced', mats.forgedIron.clone(), 'forgedBlackIron_instanced(512x512): dedicated InstancedMesh material');
    mats.burnishedBrassInst = regMat('mat_burnished_brass_instanced', mats.burnishedBrass.clone(), 'burnishedBrass_instanced(512x512): dedicated InstancedMesh material');
    mats.treeBarkInst = regMat('mat_tree_bark_instanced', mats.treeBark.clone(), 'barkAndFoliage.bark_instanced(512x512): dedicated InstancedMesh material');

    // 金箔押し革装古書の4色マテリアル（深紅革・濃緑革・焦茶革・群青革）
    var leatherTints = [
      { name: 'crimson', hex: 0x7c2228 },
      { name: 'emerald', hex: 0x224b36 },
      { name: 'umber',   hex: 0x5c3620 },
      { name: 'cobalt',  hex: 0x223b68 }
    ];
    for (var lti = 0; lti < leatherTints.length; lti++) {
      mats.leatherTomeMaterials.push(regMat('mat_tooled_leather_' + leatherTints[lti].name, new THREE.MeshStandardMaterial({
        color: leatherTints[lti].hex,
        map: textures.tooledLeather.map,
        normalMap: textures.tooledLeather.normalMap,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughnessMap: textures.tooledLeather.roughnessMap,
        metalnessMap: textures.tooledLeather.metalnessMap,
        roughness: 0.78,
        metalness: 0.88,
        envMapIntensity: 1.15
      }), 'tooledLeather(512x512): gold-leaf border + blind rosette leather (' + leatherTints[lti].name + ')'));
    }

    // 互換エイリアス
    mats.walnutWood = mats.agedOakTable;
    mats.darkWalnutShelf = mats.agedOakTiled;
    mats.hammeredBrass = mats.patinatedBronze;
    mats.brightGoldBrass = mats.burnishedBrass;
    mats.velvetCloth = mats.crimsonRunner;
    mats.masonryWall = mats.weatheredLimestone;

    // ===== 色玉5色の実在異素材マテリアル定義（常時 emissive = 0x000000） =====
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

      mats.orbCoreMaterials[ck] = regMat('mat_orb_inner_core_' + ck, new THREE.MeshStandardMaterial({
        color: pal.lightHex,
        map: textures.crystalStone.map,
        roughnessMap: textures.crystalStone.roughnessMap,
        roughness: 0.18,
        metalness: 0.12,
        emissive: pal.hex,
        emissiveIntensity: 0.85
      }), 'crystalStone(512x512): map, roughnessMap + emissive');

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
        depthWrite: false,
        toneMapped: false,
        fog: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2
      }), 'causticShadows.' + kC + '(256x256): toneMapped:false contact shadow + refracted caustic spot');
    }

    global.MATERIAL_MAP_REGISTRY = registry;

    function makeContactAODisc(radiusX, radiusZ, yPos, opacity, customMat) {
      var geo = new THREE.PlaneGeometry(radiusX * 2.0, radiusZ * 2.0);
      geo.rotateX(-Math.PI * 0.5);
      var m = customMat || mats.contactAO;
      if (!customMat && opacity !== undefined && Math.abs(opacity - 0.84) > 0.01) {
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

    // 共通の精巧な金箔押し革装大型古書ファクトリ（背表紙隆起バンド5本・真鍮隅金具・留め金・小口頁積層付き）
    var spineBandGeo = new THREE.CylinderGeometry(0.013, 0.013, 0.08, 10, 1, false, 0, Math.PI);
    var cornerBossBookGeo = createBeveledSlabGeometry(0.042, 0.042, 0.008, 0.005, 0.002, 0.2, 0.2);

    function createCraftedFolioTome(width, thickness, depth, leatherIdx) {
      var tomeGrp = new THREE.Group();
      var lMat = mats.leatherTomeMaterials[leatherIdx % mats.leatherTomeMaterials.length];
      var boardT = Math.max(0.012, thickness * 0.13);
      var blockT = Math.max(0.02, thickness - boardT * 2.0);

      // 下表紙・上表紙
      var boardGeo = createBeveledSlabGeometry(width, depth, boardT, 0.016, 0.004, 1.0, 1.0);
      var botBoard = enableShadowProps(new THREE.Mesh(boardGeo, lMat), true, true);
      botBoard.position.y = 0.004;
      var topBoard = enableShadowProps(new THREE.Mesh(boardGeo, lMat), true, true);
      topBoard.position.y = boardT + blockT + 0.006;
      tomeGrp.add(botBoard, topBoard);

      // ページ積層ブロック（小口にわずかな段差と古紙色）
      var pageBlock = enableShadowProps(
        new THREE.Mesh(createBeveledSlabGeometry(width - 0.028, depth - 0.024, blockT, 0.008, 0.003, 1.0, 1.0), mats.parchment),
        true,
        true
      );
      pageBlock.position.set(0.008, boardT + 0.005, 0);
      tomeGrp.add(pageBlock);

      // 丸背表紙（左端 -width*0.5 側）＋ 5本の立体隆起レイズドバンド
      var spineCyl = enableShadowProps(
        new THREE.Mesh(new THREE.CylinderGeometry(thickness * 0.52, thickness * 0.52, depth + 0.006, 14, 1, false, Math.PI, Math.PI), lMat),
        true,
        true
      );
      spineCyl.rotation.x = Math.PI * 0.5;
      spineCyl.position.set(-width * 0.49, thickness * 0.52, 0);
      tomeGrp.add(spineCyl);

      for (var bi = 0; bi < 5; bi++) {
        var bz = -depth * 0.36 + (bi / 4) * (depth * 0.72);
        var rib = enableShadowProps(
          new THREE.Mesh(new THREE.TorusGeometry(thickness * 0.53, 0.0085, 8, 14, Math.PI), lMat),
          true,
          true
        );
        rib.rotation.y = Math.PI * 0.5;
        rib.rotation.x = Math.PI * 0.5;
        rib.position.set(-width * 0.49, thickness * 0.52, bz);
        tomeGrp.add(rib);
      }

      // 真鍮の角金具2箇所と前小口留め金クラスプ2箇所
      var cornerZs = [-depth * 0.44, depth * 0.44];
      for (var ci2 = 0; ci2 < 2; ci2++) {
        var boss = enableShadowProps(new THREE.Mesh(cornerBossBookGeo, mats.burnishedBrass), true, true);
        boss.position.set(width * 0.43, thickness + 0.008, cornerZs[ci2]);
        tomeGrp.add(boss);

        var clasp = enableShadowProps(
          new THREE.Mesh(createBeveledSlabGeometry(0.022, 0.036, thickness * 0.84, 0.004, 0.002, 0.2, 0.2), mats.burnishedBrass),
          true,
          true
        );
        clasp.position.set(width * 0.50, thickness * 0.08, cornerZs[ci2] * 0.55);
        tomeGrp.add(clasp);
      }

      return tomeGrp;
    }

    // =========================================================================
    // LAYER 5: 連続大気グラデーション夕空ドーム (R=96)・二層立体雲・三日月と宵の星
    // =========================================================================
    var skyGeo = new THREE.SphereGeometry(96, 72, 48);
    var skyPos = skyGeo.attributes.position;
    var skyColors = new Float32Array(skyPos.count * 3);
    var cZenith = new THREE.Color(0x080b1c);
    var cMidIndigo = new THREE.Color(0x1f1d3d);
    var cHorizonTwilight = new THREE.Color(0x4b3252);
    var cSunsetAmber = new THREE.Color(0xe88348);
    var cSunsetRose = new THREE.Color(0xa64253);
    var cNadir = new THREE.Color(0x100d18);
    var sunDir = new THREE.Vector3(-0.60, 0.01, -0.80).normalize();
    var tmpCol = new THREE.Color();
    var vDir = new THREE.Vector3();

    for (var vi = 0; vi < skyPos.count; vi++) {
      vDir.set(skyPos.getX(vi), skyPos.getY(vi), skyPos.getZ(vi)).normalize();
      var ny = vDir.y + 0.068;
      var sunAlign = Math.max(0.0, vDir.dot(sunDir));
      // 水平バンディングを完全に消す2D周期ディザゆらぎ (±0.012)
      var dither = (Math.sin(vDir.x * 37.0 + vDir.y * 53.0) * Math.cos(vDir.z * 41.0 - vDir.y * 29.0)) * 0.011;

      if (ny >= 0.0) {
        // 区間分岐なしの連続べき乗カーブによる滑らかな大気光学遷移
        var altCurve = Math.min(1.0, Math.pow(Math.max(0.0, ny + dither * 0.35), 0.58));
        var lowerBlend = Math.min(1.0, Math.pow(altCurve, 0.72) * 1.45);
        var upperBlend = Math.max(0.0, Math.min(1.0, (altCurve - 0.22) / 0.78));
        tmpCol.copy(cHorizonTwilight).lerp(cMidIndigo, lowerBlend);
        tmpCol.lerp(cZenith, upperBlend * upperBlend * (3.0 - 2.0 * upperBlend));

        // 太陽方向ミー散乱の滑らかな方位×高度グロー
        var mieWide = Math.pow(sunAlign, 1.35) * Math.pow(Math.max(0.0, 1.0 - altCurve * 0.92), 2.1) * 0.68;
        var mieCore = Math.pow(sunAlign, 3.1) * Math.pow(Math.max(0.0, 1.0 - altCurve * 1.12), 3.4) * 0.94;
        tmpCol.lerp(cSunsetRose, Math.min(0.80, mieWide));
        tmpCol.lerp(cSunsetAmber, Math.min(0.92, mieCore));
      } else {
        tmpCol.copy(cHorizonTwilight)
          .lerp(cSunsetRose, Math.pow(sunAlign, 1.7) * 0.58)
          .lerp(cSunsetAmber, Math.pow(sunAlign, 3.2) * 0.42);
        tmpCol.lerp(cNadir, Math.min(1.0, Math.pow(-ny * 3.8, 0.85)));
      }
      skyColors[vi * 3] = Math.max(0.0, Math.min(1.0, tmpCol.r + dither * 0.35));
      skyColors[vi * 3 + 1] = Math.max(0.0, Math.min(1.0, tmpCol.g + dither * 0.28));
      skyColors[vi * 3 + 2] = Math.max(0.0, Math.min(1.0, tmpCol.b + dither * 0.40));
    }
    skyGeo.setAttribute('color', new THREE.BufferAttribute(skyColors, 3));
    var skyMat = regMat('mat_gradient_twilight_skydome', new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false
    }), 'vertexColors(continuous power-law twilight atmosphere + Mie sunset scattering)');
    var skyDome = new THREE.Mesh(skyGeo, skyMat);
    skyDome.renderOrder = -12;
    scene.add(skyDome);

    // 第2雲層：高空の繊細な巻雲ドーム (R = 84)
    var highCirrusGeo = new THREE.SphereGeometry(84, 48, 24, 0, Math.PI * 2.0, 0, Math.PI * 0.54);
    var highCirrusDome = new THREE.Mesh(highCirrusGeo, mats.highCirrus);
    highCirrusDome.position.y = -3.6;
    highCirrusDome.rotation.y = 0.18;
    highCirrusDome.renderOrder = -10;
    scene.add(highCirrusDome);

    // 第1雲層：アンバー下照りの中層積雲ドーム (R = 76)
    var cloudDomeGeo = new THREE.SphereGeometry(76, 48, 28, 0, Math.PI * 2.0, 0, Math.PI * 0.57);
    var cloudDome = new THREE.Mesh(cloudDomeGeo, mats.cloudVeil);
    cloudDome.position.y = -4.2;
    cloudDome.rotation.y = -0.35;
    cloudDome.renderOrder = -9;
    scene.add(cloudDome);

    // 三日月メッシュ（第3山稜の鞍部奥の上空 z=-90.5m にくっきり輝く）
    var moonGroup = new THREE.Group();
    moonGroup.position.set(0.38, -0.08, -90.5);
    moonGroup.lookAt(0, 1.5, 8.0);
    var crescentShape = new THREE.Shape();
    var moonR = 1.65;
    crescentShape.absarc(0, 0, moonR, -Math.PI * 0.72, Math.PI * 0.72, false);
    for (var mi = 24; mi >= 0; mi--) {
      var ma = -Math.PI * 0.72 + (mi / 24) * Math.PI * 1.44;
      crescentShape.lineTo(0.68 + Math.cos(ma) * (moonR * 0.88), Math.sin(ma) * (moonR * 0.88));
    }
    var moonMat = regMat('mat_crescent_moon_luminescence', new THREE.MeshBasicMaterial({
      color: 0xfff3d6,
      fog: false
    }), 'procedural crescent moon luminescence');
    var crescentGeo = applyNormalizedBoxUVs(new THREE.ShapeGeometry(crescentShape, 24), 1.0, 1.0);
    var crescentMesh = new THREE.Mesh(crescentGeo, moonMat);
    crescentMesh.rotation.z = -0.45;
    moonGroup.add(crescentMesh);

    var moonHalo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: textures.starGlow,
      color: 0xffe6ba,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      fog: false
    }));
    moonHalo.scale.set(9.6, 9.6, 1.0);
    moonGroup.add(moonHalo);
    scene.add(moonGroup);

    // 一番星と宵の星々 (54個, 3D山稜の奥 z ≈ -92m 以遠)
    var starCount = 54;
    var starPositions = new Float32Array(starCount * 3);
    for (var sti = 0; sti < starCount; sti++) {
      var stAz = -Math.PI * 0.90 + seededUnit(sti + 10, 1) * Math.PI * 0.80;
      var stEl = 0.015 + seededUnit(sti + 10, 2) * 0.42;
      var stR = 92.5;
      starPositions[sti * 3] = Math.cos(stAz) * Math.cos(stEl) * stR;
      starPositions[sti * 3 + 1] = Math.sin(stEl) * stR;
      starPositions[sti * 3 + 2] = Math.sin(stAz) * Math.cos(stEl) * stR;
    }
    var starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    var starMat = regMat('mat_evening_stars_points', new THREE.PointsMaterial({
      map: textures.starGlow,
      color: 0xfff6e5,
      size: 1.05,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      fog: false
    }), 'starGlow(128x128): radial evening star sprite');
    scene.add(new THREE.Points(starGeo, starMat));

    // =========================================================================
    // LAYER 4 & 3: 3層3D立体山岳地形 ＋ 3層谷霧ドリフト ＋ U字谷・川・五連水道橋・石塔・植生
    // =========================================================================
    var outdoorGroup = new THREE.Group();

    /**
     * 厚みのある3D山岳連峰メッシュ構築（2D書き割りを完全廃止し、主稜線・前後支尾根ガリー・西向き夕陽受光面＆東向き宵影面を造形）
     */
    function build3DMountainRange(spec) {
      var mGeo = new THREE.PlaneGeometry(spec.width, spec.depth, spec.segX, spec.segZ);
      mGeo.rotateX(-Math.PI * 0.5);
      mGeo.translate(0, 0, spec.centerZ);

      var pos = mGeo.attributes.position;
      var halfD = spec.depth * 0.5;

      for (var i = 0; i < pos.count; i++) {
        var mx = pos.getX(i);
        var mz = pos.getZ(i);
        var dzNorm = (mz - spec.centerZ) / halfD; // -1(奥) .. +1(手前)

        // 前後方向に尾根が張り出す支尾根蛇行
        var ridgeLineZ = Math.sin(mx * 0.055 + spec.seed) * 0.24 + Math.cos(mx * 0.13 - spec.seed * 0.7) * 0.14;
        var distFromCrest = Math.abs(dzNorm - ridgeLineZ);
        var crossEnv = Math.max(0.0, 1.0 - Math.pow(distFromCrest / 1.18, 1.32));

        // 鋭いリッジマルチフラクタル主稜線＋手前側ガリー谷筋
        var r1 = Math.pow(1.0 - Math.abs(Math.sin(mx * 0.052 + spec.seed * 1.1)), 1.55);
        var r2 = Math.pow(1.0 - Math.abs(Math.sin(mx * 0.128 - spec.seed * 1.9 + dzNorm * 0.65)), 1.65) * 0.52;
        var gully = Math.pow(1.0 - Math.abs(Math.sin(mx * 0.26 + dzNorm * 1.45 + spec.seed)), 1.8) * 0.26 * (1.0 - distFromCrest * 0.5);

        // 三日月と夕空を見せる鞍部ディップ＋両翼に向かって雄大にせり上がる連峰構成
        var saddleCenter = spec.saddleX !== undefined ? spec.saddleX : 3.2;
        var dxSaddle = mx - saddleCenter;
        var saddleDip = 1.0 - spec.saddleDepth * Math.exp(-(dxSaddle * dxSaddle) / 310.0);
        var flankRise = Math.min(2.2, (mx * mx) * 0.00055);

        var peakH = (spec.minCrestH + (r1 + r2 + gully) * spec.ampH) * saddleDip + flankRise;
        var vy = spec.baseY + (peakH - spec.baseY) * crossEnv;
        pos.setY(i, vy);
      }

      mGeo.computeVertexNormals();
      var norm = mGeo.attributes.normal;
      var cols = new Float32Array(pos.count * 3);
      var cShadow = new THREE.Color(spec.shadowHex);
      var cMid = new THREE.Color(spec.midHex);
      var cSunRim = new THREE.Color(spec.sunHex);
      var cMistBase = new THREE.Color(spec.baseMistHex);

      for (var j = 0; j < pos.count; j++) {
        var py = pos.getY(j);
        var nx = norm.getX(j);
        var ny2 = norm.getY(j);
        var nz = norm.getZ(j);

        var altT = Math.max(0.0, Math.min(1.0, (py - spec.baseY) / Math.max(1.0, spec.minCrestH + spec.ampH * 1.4 - spec.baseY)));
        // 西向き法線 (nx < 0) が夕陽の暖かいアンバー茜色を受け、東向き法線 (nx > 0) が深い藍紫の影に落ちる
        var westSun = Math.max(0.0, -nx * 0.82 + ny2 * 0.24 - nz * 0.14);
        var eastShade = Math.max(0.0, nx * 0.80 + (1.0 - ny2) * 0.25);

        tmpCol.copy(cMid).lerp(cShadow, Math.min(1.0, eastShade * 0.95));
        tmpCol.lerp(cSunRim, Math.min(0.92, Math.pow(westSun, 1.15) * (0.35 + 0.65 * altT)));
        // 麓は谷霧の大気色へ自然に溶け込む
        tmpCol.lerp(cMistBase, Math.pow(1.0 - altT, 1.8) * 0.72);

        cols[j * 3] = tmpCol.r;
        cols[j * 3 + 1] = tmpCol.g;
        cols[j * 3 + 2] = tmpCol.b;
      }
      mGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));

      var mesh = new THREE.Mesh(mGeo, mats.mountainRock);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      return mesh;
    }

    var mountainRangesSpec = [
      // 第1山稜（近遠山 z = -52..-66m）：岩肌と森林帯の彫りが深い前衛尾根
      {
        centerZ: -59.0, width: 156, depth: 14.5, segX: 96, segZ: 20,
        baseY: -6.8, minCrestH: -1.75, ampH: 1.35, saddleX: 0.4, saddleDepth: 0.28, seed: 11.4,
        shadowHex: 0x1a1a32, midHex: 0x2d2b46, sunHex: 0xc9734a, baseMistHex: 0x2c2742
      },
      // 第2山稜（中遠山 z = -65..-80m）：宵菫色の影と茜色の夕照稜線を持つ中景連峰
      {
        centerZ: -72.5, width: 182, depth: 15.5, segX: 96, segZ: 16,
        baseY: -6.8, minCrestH: -1.05, ampH: 1.55, saddleX: 0.8, saddleDepth: 0.36, seed: 24.7,
        shadowHex: 0x231f3d, midHex: 0x392f52, sunHex: 0xb85c58, baseMistHex: 0x352c4a
      },
      // 第3山稜（最遠高峰 z = -78..-94m）：薔薇金色と青紫の大気遠近アルプス連峰（三日月を見せる鞍部付き）
      {
        centerZ: -86.0, width: 212, depth: 16.0, segX: 96, segZ: 14,
        baseY: -6.8, minCrestH: -0.45, ampH: 1.85, saddleX: 0.38, saddleDepth: 0.55, seed: 39.2,
        shadowHex: 0x2d274b, midHex: 0x473860, sunHex: 0xd17e6b, baseMistHex: 0x3f3254
      }
    ];
    for (var mri = 0; mri < mountainRangesSpec.length; mri++) {
      outdoorGroup.add(build3DMountainRange(mountainRangesSpec[mri]));
    }

    // 立体谷霧・夕靄ドリフトレイヤー3層 (z = -24.5m, -46.5m, -64.5m)
    var mistSpecs = [
      { z: -24.5, w: 92,  h: 3.3, y: -2.55, opacity: 0.28, curveZ: 2.4 },
      { z: -46.5, w: 126, h: 4.5, y: -2.45, opacity: 0.36, curveZ: 3.6 },
      { z: -64.5, w: 158, h: 5.6, y: -2.20, opacity: 0.42, curveZ: 4.5 }
    ];
    var valleyMistLayers = [];
    var cMistWest = new THREE.Color(0xd98b6c);
    var cMistEast = new THREE.Color(0x2d2a4a);
    for (var msi = 0; msi < mistSpecs.length; msi++) {
      var ms = mistSpecs[msi];
      var mistGeo = new THREE.PlaneGeometry(ms.w, ms.h, 36, 4);
      var mPos = mistGeo.attributes.position;
      var mCols = new Float32Array(mPos.count * 3);
      for (var mvi = 0; mvi < mPos.count; mvi++) {
        var mxP = mPos.getX(mvi);
        var fracX = (mxP / ms.w) + 0.5; // 0(左西=夕陽側) .. 1(右東=宵側)
        mPos.setZ(mvi, -Math.cos((fracX - 0.5) * Math.PI) * ms.curveZ);
        tmpCol.copy(cMistWest).lerp(cMistEast, Math.min(1.0, Math.max(0.0, fracX * 1.08)));
        mCols[mvi * 3] = tmpCol.r;
        mCols[mvi * 3 + 1] = tmpCol.g;
        mCols[mvi * 3 + 2] = tmpCol.b;
      }
      mistGeo.setAttribute('color', new THREE.BufferAttribute(mCols, 3));
      var mistMat = regMat('mat_valley_mist_layer_' + msi, new THREE.MeshBasicMaterial({
        map: textures.valleyMist,
        vertexColors: true,
        transparent: true,
        opacity: ms.opacity,
        depthWrite: false,
        fog: false,
        side: THREE.DoubleSide
      }), 'valleyMist(512x256): western amber-rose to eastern twilight indigo mist veil');
      var mistMesh = new THREE.Mesh(mistGeo, mistMat);
      mistMesh.position.set(0, ms.y, ms.z);
      mistMesh.renderOrder = -4 + msi;
      outdoorGroup.add(mistMesh);
      valleyMistLayers.push(mistMesh);
    }

    // U字谷〜対岸段丘地形メッシュ (PlaneGeometry(140, 64, 96, 64), z = -9.5..-73.5m)
    var valleyGeo = new THREE.PlaneGeometry(140, 64, 96, 64);
    valleyGeo.rotateX(-Math.PI * 0.5);
    valleyGeo.translate(0, 0, -41.5);
    var vPos = valleyGeo.attributes.position;
    var vCols = new Float32Array(vPos.count * 3);
    var cGrassShadow = new THREE.Color(0x364630);
    var cGrassSunlit = new THREE.Color(0x757b4a);
    var cPathStone = new THREE.Color(0x887966);
    var cRiverBank = new THREE.Color(0x28252b);
    var cDeepHaze = new THREE.Color(0x2b2740);

    for (var tvi = 0; tvi < vPos.count; tvi++) {
      var vx = vPos.getX(tvi);
      var vz = vPos.getZ(tvi);
      var vy = getValleyHeight(vx, vz);

      // 対岸を登る蛇行石畳小径
      var pathCenterX = Math.sin((vz + 12.0) * 0.12) * 4.6 + 1.8;
      var distPath = Math.abs(vx - pathCenterX);
      var pathMask = distPath < 1.35 ? (1.0 - distPath / 1.35) : 0.0;
      vy -= pathMask * 0.10;
      vPos.setY(tvi, vy);

      var sunSlope = Math.min(1.0, Math.max(0.0, 0.45 + Math.sin(vx * 0.13 - vz * 0.11) * 0.35 + (-vx / 65.0) * 0.25));
      tmpCol.copy(cGrassShadow).lerp(cGrassSunlit, sunSlope);
      if (pathMask > 0.05) {
        tmpCol.lerp(cPathStone, pathMask * 0.86);
      }
      // 川岸の濡れた暗色砂利縁ブレンド
      var dRiv = Math.abs(vz - getRiverCenterZ(vx));
      if (dRiv < 3.5) {
        tmpCol.lerp(cRiverBank, (1.0 - dRiv / 3.5) * 0.88);
      }
      var distFade = Math.min(0.72, Math.max(0.0, (-vz - 20.0) / 48.0));
      tmpCol.lerp(cDeepHaze, distFade);

      vCols[tvi * 3] = tmpCol.r;
      vCols[tvi * 3 + 1] = tmpCol.g;
      vCols[tvi * 3 + 2] = tmpCol.b;
    }
    valleyGeo.setAttribute('color', new THREE.BufferAttribute(vCols, 3));
    valleyGeo.computeVertexNormals();
    outdoorGroup.add(enableShadowProps(new THREE.Mesh(valleyGeo, mats.valleyTerrain), false, true));

    // 中景ランドマーク①：谷底を蛇行する夕映えの川面リボン (64x6 分割)
    (function buildWindingRiver() {
      var segU = 64, segV = 6;
      var rPositions = [];
      var rUvs = [];
      var rIndices = [];
      for (var iu = 0; iu <= segU; iu++) {
        var fu = iu / segU;
        var rx = -34.0 + fu * 68.0;
        var rcz = getRiverCenterZ(rx);
        var halfW = 1.65 + 0.55 * Math.sin(fu * Math.PI * 3.0 + 0.4);
        var centerBedY = getValleyHeight(rx, rcz);
        var waterY = centerBedY + 0.34;

        for (var iv = 0; iv <= segV; iv++) {
          var fv = (iv / segV) * 2.0 - 1.0;
          var rz = rcz + fv * halfW;
          rPositions.push(rx, waterY, rz);
          rUvs.push(fu * 14.0, (iv / segV) * 2.0);
        }
      }
      var stride = segV + 1;
      for (var qu = 0; qu < segU; qu++) {
        for (var qv = 0; qv < segV; qv++) {
          var a = qu * stride + qv;
          var b = (qu + 1) * stride + qv;
          var c = (qu + 1) * stride + (qv + 1);
          var d = qu * stride + (qv + 1);
          rIndices.push(a, c, b, a, d, c);
        }
      }
      var rivGeo = new THREE.BufferGeometry();
      rivGeo.setAttribute('position', new THREE.Float32BufferAttribute(rPositions, 3));
      rivGeo.setAttribute('uv', new THREE.Float32BufferAttribute(rUvs, 2));
      rivGeo.setIndex(rIndices);
      rivGeo.computeVertexNormals();
      var riverMesh = new THREE.Mesh(rivGeo, mats.riverWater);
      riverMesh.renderOrder = 1;
      outdoorGroup.add(riverMesh);
    })();

    // 対岸の3段曲線石積み擁壁 (z = -26m, -34m, -43m)
    var terraceWallSpecs = [
      { z: -26.0, freq: 0.13, amp: 1.5, useCos: false },
      { z: -34.0, freq: 0.11, amp: 1.8, useCos: true },
      { z: -43.0, freq: 0.09, amp: 2.0, useCos: false, phase: 1.1 }
    ];
    for (var twi = 0; twi < terraceWallSpecs.length; twi++) {
      var tws = terraceWallSpecs[twi];
      var wallPts = [];
      for (var wpi = 0; wpi <= 20; wpi++) {
        var wx = -28.0 + (wpi / 20) * 56.0;
        var wave = tws.useCos ? Math.cos(wx * tws.freq) : Math.sin(wx * tws.freq + (tws.phase || 0));
        var wz = tws.z - wave * tws.amp;
        var wy = getValleyHeight(wx, wz - 0.5) - 0.22;
        wallPts.push(new THREE.Vector3(wx, wy, wz));
      }
      var wallCurve = new THREE.CatmullRomCurve3(wallPts);
      var retainMesh = enableShadowProps(
        new THREE.Mesh(new THREE.TubeGeometry(wallCurve, 52, 0.42, 8, false), mats.weatheredLimestone),
        true,
        true
      );
      retainMesh.scale.y = 1.48;
      outdoorGroup.add(retainMesh);
    }

    // 中景ランドマーク②：五連アーチの古代石造水道橋 (z = -31.5m, x = -14.5 .. +2.5m, 貫通アーチ ExtrudeGeometry)
    (function buildAncientAqueduct() {
      var aqGroup = new THREE.Group();
      aqGroup.position.set(-11.2, 0, -31.5); // ローカル x = -8.6 .. +8.6 -> ワールド x = -19.8 .. -2.6（左アーチ開口中央にフレーミング）
      var deckY = -1.35;
      var baseY = -5.0;
      var spanPitch = 3.20;
      var archR = 1.14;
      var springY = -2.62;

      var aqShape = new THREE.Shape();
      aqShape.moveTo(-8.6, baseY);
      for (var si = 0; si < 5; si++) {
        var cxA = (si - 2) * spanPitch;
        aqShape.lineTo(cxA - archR, baseY);
        aqShape.lineTo(cxA - archR, springY);
        for (var as = 0; as <= 18; as++) {
          var angA = Math.PI - (as / 18) * Math.PI;
          aqShape.lineTo(cxA + Math.cos(angA) * archR, springY + Math.sin(angA) * archR);
        }
        aqShape.lineTo(cxA + archR, baseY);
      }
      aqShape.lineTo(8.6, baseY);
      aqShape.lineTo(8.6, deckY);
      aqShape.lineTo(-8.6, deckY);
      aqShape.closePath();

      var aqGeo = new THREE.ExtrudeGeometry(aqShape, {
        depth: 1.18,
        bevelEnabled: true,
        bevelSegments: 2,
        steps: 1,
        bevelSize: 0.04,
        bevelThickness: 0.04
      });
      aqGeo.translate(0, 0, -0.59);
      applyNormalizedBoxUVs(aqGeo, 4.8, 1.4);
      var aqBody = enableShadowProps(new THREE.Mesh(aqGeo, mats.weatheredLimestone), true, true);
      aqGroup.add(aqBody);

      // 水道橋上部の笠石コーニスと水路胸壁
      var aqCornice = enableShadowProps(
        new THREE.Mesh(createBeveledSlabGeometry(17.5, 1.38, 0.22, 0.06, 0.025, 5.0, 0.5), mats.weatheredLimestone),
        true,
        true
      );
      aqCornice.position.y = deckY;
      aqGroup.add(aqCornice);

      // 各橋脚の水切りバットレス突起（斜光で縦の陰影リズムを強調）
      var buttressGeo = createBeveledSlabGeometry(0.48, 1.44, 2.45, 0.04, 0.02, 0.4, 0.9);
      for (var pi2 = 0; pi2 < 6; pi2++) {
        var bpx = -8.0 + pi2 * spanPitch;
        var gy = getValleyHeight(-11.2 + bpx, -31.5);
        var butt = enableShadowProps(new THREE.Mesh(buttressGeo, mats.weatheredLimestone), true, true);
        butt.position.set(bpx, gy - 0.3, 0);
        aqGroup.add(butt);
      }

      outdoorGroup.add(aqGroup);
    })();

    // 中景ランドマーク③：対岸尾根の円筒石造天文見張り塔 (x = +10.2m, z = -42.5m、右アーチ開口内にフレーミング)
    (function buildObservatoryWatchtower() {
      var tx = 14.2, tz = -41.5;
      var ty = getValleyHeight(tx, tz);
      var towerGrp = new THREE.Group();
      towerGrp.position.set(tx, ty - 0.35, tz);

      // テーパー切石円筒塔身 (高さ 4.4m)
      var shaft = enableShadowProps(
        new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.18, 4.4, 24), mats.weatheredLimestone),
        true,
        true
      );
      shaft.position.y = 2.20;
      towerGrp.add(shaft);

      // 持ち送りコーベル胸壁リング
      var machicolation = enableShadowProps(
        new THREE.Mesh(new THREE.CylinderGeometry(1.14, 0.98, 0.42, 24), mats.weatheredLimestone),
        true,
        true
      );
      machicolation.position.y = 4.46;
      towerGrp.add(machicolation);

      // 円錐スレート屋根＋真鍮風見尖塔
      var coneRoof = enableShadowProps(
        new THREE.Mesh(new THREE.ConeGeometry(1.22, 1.68, 24), mats.honedSlate),
        true,
        true
      );
      coneRoof.position.y = 5.48;
      towerGrp.add(coneRoof);

      var spire = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.045, 0.65, 8), mats.burnishedBrass);
      spire.position.y = 6.55;
      towerGrp.add(spire);

      // 琥珀色に灯る小さな天文観測アーチ窓
      var towerWinMat = regMat('mat_watchtower_amber_window', new THREE.MeshStandardMaterial({
        color: 0xffcf86,
        emissive: 0xff9d3b,
        emissiveIntensity: 1.85,
        roughness: 0.25
      }), 'warm illuminated observatory tower arch window');
      var winMesh = new THREE.Mesh(createBeveledSlabGeometry(0.32, 0.14, 0.62, 0.12, 0.02, 0.3, 0.3), towerWinMat);
      winMesh.position.set(-0.22, 3.15, 0.96);
      winMesh.rotation.y = -0.22;
      towerGrp.add(winMesh);

      outdoorGroup.add(towerGrp);
    })();

    // 有機的葉塊ジオメトリ生成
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

    // 樹種1：地中海糸杉 (18本、川筋中央を避けて岸辺・段丘・水道橋脇へ配置、専用 treeBarkInst + 全インスタンス setColorAt)
    var cypressCoords = [
      [-11.8, -13.5], [-9.8, -15.8], [-3.1, -17.6], [2.8, -16.4], [7.9, -14.2], [12.0, -13.8],
      [-16.2, -22.5], [-15.4, -25.2], [-4.8, -33.2], [1.6, -29.8], [6.4, -21.5], [13.8, -22.0],
      [-14.8, -34.8], [-8.2, -37.5], [-1.8, -39.0], [4.8, -36.5], [8.5, -43.2], [12.4, -40.5]
    ];
    var cypressCount = cypressCoords.length;
    var puffsPerCypress = 5;
    var cypressTrunkInst = enableShadowProps(new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.11, 0.24, 1.8, 10),
      mats.treeBarkInst,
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
      var totalH = 3.5 + seededUnit(cyi + 30, 1) * 2.5;
      var leanX = (seededUnit(cyi + 30, 2) - 0.5) * 0.13;
      var leanZ = (seededUnit(cyi + 30, 3) - 0.5) * 0.13;

      setInstanceTransform(
        cypressTrunkInst,
        cyi,
        new THREE.Vector3(cx, cyGround + 0.75, cz),
        new THREE.Euler(leanZ, seededUnit(cyi, 4) * 6.28, -leanX),
        new THREE.Vector3(1.0, totalH * 0.28, 1.0)
      );
      var barkTone = 0.78 + seededUnit(cyi + 30, 11) * 0.34;
      cypressTrunkInst.setColorAt(cyi, new THREE.Color().setRGB(barkTone, barkTone * 0.94, barkTone * 0.88));

      var baseHueCol = new THREE.Color().setHSL(
        0.35 + (seededUnit(cyi + 30, 5) - 0.5) * 0.06,
        0.32 + seededUnit(cyi + 30, 6) * 0.12,
        0.22 + seededUnit(cyi + 30, 7) * 0.10
      );

      for (var pfi = 0; pfi < puffsPerCypress; pfi++) {
        var fracP = pfi / (puffsPerCypress - 1);
        var py = cyGround + 1.05 + fracP * (totalH - 1.35);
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
        cypressPuffInst.setColorAt(puffIdx, baseHueCol.clone().multiplyScalar(0.82 + fracP * 0.34));
        puffIdx++;
      }
    }
    cypressTrunkInst.instanceMatrix.needsUpdate = true;
    if (cypressTrunkInst.instanceColor) cypressTrunkInst.instanceColor.needsUpdate = true;
    cypressPuffInst.instanceMatrix.needsUpdate = true;
    if (cypressPuffInst.instanceColor) cypressPuffInst.instanceColor.needsUpdate = true;
    outdoorGroup.add(cypressTrunkInst, cypressPuffInst);

    // 樹種2：古木オリーブ・広葉樹 (14本：二股曲線幹枝 TubeGeometry は通常 Mesh 用 mats.treeBark を使用)
    var oliveCoords = [
      [-4.8, -13.0], [5.1, -12.8], [-13.4, -16.8], [13.8, -17.4],
      [-0.8, -19.8], [9.4, -18.8], [-5.6, -20.4], [-16.4, -37.2],
      [-2.2, -34.8], [7.8, -32.2], [15.4, -29.2], [4.2, -42.0],
      [-6.2, -44.5], [13.2, -37.0]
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
      outdoorGroup.add(enableShadowProps(new THREE.Mesh(new THREE.TubeGeometry(mainFork1, 10, 0.14 * oScale, 7, false), mats.treeBark), true, true));
      outdoorGroup.add(enableShadowProps(new THREE.Mesh(new THREE.TubeGeometry(mainFork2, 10, 0.11 * oScale, 7, false), mats.treeBark), true, true));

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

    // 樹種3：斜面と川岸の低木 (24株) と自然石 (32個)
    var shrubCount = 24;
    var shrubInst = enableShadowProps(new THREE.InstancedMesh(
      makeOrganicFoliageClusterGeo(0.62, 0.42, 0.58, 1, 7.9),
      mats.oliveFoliageInst,
      shrubCount
    ), true, true);
    for (var shi = 0; shi < shrubCount; shi++) {
      var shx = -16.0 + (shi / (shrubCount - 1)) * 32.0 + (seededUnit(shi + 120, 1) - 0.5) * 1.8;
      var shz = -11.0 - seededUnit(shi + 120, 2) * 32.0;
      if (Math.abs(shz - getRiverCenterZ(shx)) < 2.3) shz -= 3.2;
      var shy = getValleyHeight(shx, shz);
      var shSc = 0.68 + seededUnit(shi + 120, 3) * 0.72;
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
      var rx2 = -18.0 + seededUnit(rki + 200, 1) * 36.0;
      var rz2 = -11.0 - seededUnit(rki + 200, 2) * 30.0;
      var ry2 = getValleyHeight(rx2, rz2);
      var rsc = 0.55 + seededUnit(rki + 200, 3) * 0.95;
      setInstanceTransform(
        rockInst,
        rki,
        new THREE.Vector3(rx2, ry2 + 0.14 * rsc, rz2),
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
    // LAYER 2: 屋外中景 — 視線開放テラスと石造バラスター欄干 (上端 y = -0.22m at z = -8.6m)
    // =========================================================================
    var terraceGroup = new THREE.Group();
    var terraceFloor = enableShadowProps(
      new THREE.Mesh(createBeveledSlabGeometry(17.6, 4.2, 0.41, 0.16, 0.02, 3.2, 1.0), mats.stoneFloor),
      true,
      true
    );
    terraceFloor.position.set(0, -1.58, -7.0); // 上面 y = -1.15m
    terraceGroup.add(terraceFloor);

    var balZ = -8.6;
    var balPlinth = enableShadowProps(
      new THREE.Mesh(createBeveledSlabGeometry(16.2, 0.46, 0.16, 0.06, 0.02, 4.0, 0.4), mats.weatheredLimestone),
      true,
      true
    );
    balPlinth.position.set(0, -1.15, balZ); // 上面 y = -0.97m
    terraceGroup.add(balPlinth);

    var balusterProfile = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.11, 0.0),
      new THREE.Vector2(0.10, 0.065),
      new THREE.Vector2(0.065, 0.13),
      new THREE.Vector2(0.125, 0.26),
      new THREE.Vector2(0.095, 0.41),
      new THREE.Vector2(0.058, 0.50),
      new THREE.Vector2(0.105, 0.58),
      new THREE.Vector2(0.0, 0.58)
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
      for (var bi2 = 0; bi2 < 6; bi2++) {
        var bx = xStart + (bi2 / 5) * (xEnd - xStart);
        setInstanceTransform(balusterInst, bIdx, new THREE.Vector3(bx, -0.97, balZ), null, new THREE.Vector3(1, 1, 1));
        balusterInst.setColorAt(bIdx, new THREE.Color().setScalar(0.90 + (bIdx % 3) * 0.06));
        bIdx++;
      }
    }
    balusterInst.instanceMatrix.needsUpdate = true;
    if (balusterInst.instanceColor) balusterInst.instanceColor.needsUpdate = true;
    terraceGroup.add(balusterInst);

    var newelGeo = createBeveledSlabGeometry(0.56, 0.56, 0.88, 0.05, 0.025, 0.6, 0.6);
    for (var nwi = 0; nwi < balSpans.length; nwi++) {
      var newel = enableShadowProps(new THREE.Mesh(newelGeo, mats.weatheredLimestone), true, true);
      newel.position.set(balSpans[nwi], -1.15, balZ);
      terraceGroup.add(newel);
    }

    // 手すり笠石（上端 y = -0.39 + 0.148 + 0.022 = -0.220m、谷と川の眺望を遮蔽しない高さ）
    var copingRail = enableShadowProps(
      new THREE.Mesh(createBeveledSlabGeometry(16.4, 0.54, 0.148, 0.06, 0.022, 4.0, 0.5), mats.weatheredLimestone),
      true,
      true
    );
    copingRail.position.set(0, -0.39, balZ);
    terraceGroup.add(copingRail);

    var ivyInst = enableShadowProps(
      new THREE.InstancedMesh(makeOrganicFoliageClusterGeo(0.28, 0.18, 0.24, 1, 3.3), mats.cypressFoliageInst, 14),
      true,
      true
    );
    for (var ivi = 0; ivi < 14; ivi++) {
      var ivx = -5.6 + seededUnit(ivi + 310, 1) * 11.2;
      var ivyY = -0.68 + seededUnit(ivi + 310, 2) * 0.42;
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
    // LAYER 1: 室内石造錬金観測ロッジア・三連迫石アーチ・窓台大型器具・左右30度非対称袖壁棚
    // =========================================================================
    var workshopGroup = new THREE.Group();
    var wallZ = -4.85;

    var floorMesh = enableShadowProps(
      new THREE.Mesh(createBeveledSlabGeometry(22.0, 13.5, 0.42, 0.24, 0.035, 3.8, 2.4), mats.stoneFloor),
      false,
      true
    );
    floorMesh.position.set(0, -3.52, -0.5);
    workshopGroup.add(floorMesh);

    var parapetWall = enableShadowProps(
      new THREE.Mesh(createBeveledSlabGeometry(16.4, 0.72, 3.24, 0.08, 0.025, 4.0, 1.0), mats.weatheredLimestone),
      true,
      true
    );
    parapetWall.position.set(0, -3.10, wallZ);
    workshopGroup.add(parapetWall);

    var windowSillCap = enableShadowProps(
      new THREE.Mesh(createBeveledSlabGeometry(16.7, 0.96, 0.16, 0.08, 0.028, 4.2, 0.6), mats.weatheredLimestone),
      true,
      true
    );
    windowSillCap.position.set(0, 0.092, wallZ + 0.07); // 上端 y = +0.280m, 室内側へ奥行を確保
    workshopGroup.add(windowSillCap);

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

      var pierLow = enableShadowProps(new THREE.Mesh(pierBackingGeo, mats.weatheredLimestone), true, true);
      pierLow.position.y = -3.10;
      colGrp.add(pierLow);

      var floorPillarAO = makeContactAODisc(0.78, 0.72, -3.062, 0.78);
      floorPillarAO.position.set(px, -3.062, wallZ + 0.12);
      workshopGroup.add(floorPillarAO);

      colGrp.add(makeContactAODisc(0.56, 0.52, 0.283, 0.74));

      var pBase = enableShadowProps(new THREE.Mesh(plinthBaseGeo, mats.weatheredLimestone), true, true);
      pBase.position.y = 0.28;
      colGrp.add(pBase);

      var shaft = enableShadowProps(new THREE.Mesh(mainShaftGeo, mats.weatheredLimestone), true, true);
      shaft.position.y = 1.31;
      colGrp.add(shaft);

      var colAngles = [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5];
      for (var cai = 0; cai < 4; cai++) {
        var cSub = enableShadowProps(new THREE.Mesh(colonnetteGeo, mats.weatheredLimestone), true, true);
        cSub.position.set(Math.cos(colAngles[cai]) * 0.24, 1.31, Math.sin(colAngles[cai]) * 0.24);
        colGrp.add(cSub);
      }

      var capLow = enableShadowProps(new THREE.Mesh(capitalLowerGeo, mats.weatheredLimestone), true, true);
      capLow.position.y = 2.10;
      colGrp.add(capLow);

      var capTop = enableShadowProps(new THREE.Mesh(capitalAbacusGeo, mats.weatheredLimestone), true, true);
      capTop.position.y = 2.23;
      colGrp.add(capTop);

      workshopGroup.add(colGrp);
    }

    var archCenters = [-3.875, 0.0, 3.875];
    var archInnerR = 1.54;
    var archOuterR = 1.94;
    var voussoirCount = 13;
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

    var regularVoussoirInst = enableShadowProps(
      new THREE.InstancedMesh(buildWedgeGeo(archInnerR, archOuterR, dTheta * 0.5, 0.72), mats.limestoneBlockInst, archCenters.length * (voussoirCount - 1)),
      true,
      true
    );
    var keystoneInst = enableShadowProps(
      new THREE.InstancedMesh(buildWedgeGeo(archInnerR - 0.05, archOuterR + 0.14, dTheta * 0.58, 0.82), mats.limestoneBlockInst, archCenters.length),
      true,
      true
    );

    var vRegIdx = 0, vKeyIdx = 0;
    for (var ai = 0; ai < archCenters.length; ai++) {
      var acx = archCenters[ai];
      for (var vi2 = 0; vi2 < voussoirCount; vi2++) {
        var midAng = (vi2 + 0.5) * dTheta;
        if (vi2 === 6) {
          setInstanceTransform(keystoneInst, vKeyIdx, new THREE.Vector3(acx, 2.35, wallZ), new THREE.Euler(0, 0, midAng), new THREE.Vector3(1, 1, 1));
          keystoneInst.setColorAt(vKeyIdx, new THREE.Color(0xb5aa99));
          vKeyIdx++;
        } else {
          setInstanceTransform(regularVoussoirInst, vRegIdx, new THREE.Vector3(acx, 2.35, wallZ), new THREE.Euler(0, 0, midAng), new THREE.Vector3(1, 1, 1));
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
    workshopGroup.add(regularVoussoirInst, keystoneInst);

    var spandrelShape = new THREE.Shape();
    spandrelShape.moveTo(-6.35, 2.35);
    spandrelShape.lineTo(-5.78, 2.35);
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

    var spandrelGeo = new THREE.ExtrudeGeometry(spandrelShape, { depth: 0.64, bevelEnabled: false, steps: 1 });
    spandrelGeo.translate(0, 0, -0.32);
    applyNormalizedBoxUVs(spandrelGeo, 3.6, 1.2);
    var spandrelWall = enableShadowProps(new THREE.Mesh(spandrelGeo, mats.weatheredLimestone), true, true);
    spandrelWall.position.z = wallZ;
    workshopGroup.add(spandrelWall);

    var archCornice = enableShadowProps(
      new THREE.Mesh(createBeveledSlabGeometry(13.2, 0.86, 0.16, 0.05, 0.025, 3.8, 0.4), mats.weatheredLimestone),
      true,
      true
    );
    archCornice.position.set(0, 4.42, wallZ + 0.06);
    workshopGroup.add(archCornice);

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
    var crossBeam = enableShadowProps(
      new THREE.Mesh(createBeveledSlabGeometry(13.6, 0.34, 0.32, 0.04, 0.02, 3.2, 0.4), mats.agedOakTiled),
      true,
      true
    );
    crossBeam.position.set(0, 4.62, -2.20);
    workshopGroup.add(crossBeam);

    // 吊りガラスランタン（InstancedMesh 鎖に mats.forgedIronInst + 全リンク setColorAt を適用）
    var hangingLanternPivot = new THREE.Group();
    hangingLanternPivot.position.set(2.55, 4.62, -1.85);
    workshopGroup.add(hangingLanternPivot);

    var lanternChainLinks = 7;
    var lChainInst = enableShadowProps(
      new THREE.InstancedMesh(new THREE.TorusGeometry(0.048, 0.014, 8, 16), mats.forgedIronInst, lanternChainLinks),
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
      var irLum = 0.82 + (lci % 3) * 0.12;
      lChainInst.setColorAt(lci, new THREE.Color().setScalar(irLum));
    }
    lChainInst.instanceMatrix.needsUpdate = true;
    if (lChainInst.instanceColor) lChainInst.instanceColor.needsUpdate = true;
    hangingLanternPivot.add(lChainInst);

    var lanternBody = new THREE.Group();
    lanternBody.position.y = -1.07;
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
      emissiveIntensity: 1.75,
      roughness: 0.2
    }), 'warm lantern flame core');
    var lanCore = new THREE.Mesh(new THREE.SphereGeometry(0.06, 14, 12), lanCoreMat);
    lanternBody.add(lanOuterRing1, lanOuterRing2, lanCapTop, lanCapBot, lanGlass, lanCore);

    // ----- 背面石窓台の主役級調度品①：左窓台・大型真鍮天球儀（アーミラリー・スフィア x=-3.95, y=0.28, z=-4.55） -----
    (function buildWindowArmillarySphere() {
      var armGrp = new THREE.Group();
      armGrp.position.set(-4.38, 0.28, -4.52); // 左アーチ開口の左柱脇に寄せ、谷間の水道橋・夕陽川の眺望を開く
      armGrp.rotation.y = 0.28;

      armGrp.add(makeContactAODisc(0.24, 0.24, 0.004, 0.82));

      // 段付き黒檀八角台座 (径 0.38m)
      var basePts = [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.19, 0.0),
        new THREE.Vector2(0.18, 0.045),
        new THREE.Vector2(0.12, 0.075),
        new THREE.Vector2(0.095, 0.115),
        new THREE.Vector2(0.0, 0.115)
      ];
      armGrp.add(enableShadowProps(new THREE.Mesh(new THREE.LatheGeometry(basePts, 8), mats.ebonizedOak), true, true));

      // 3本スクロール青銅支柱＋水平地平環
      for (var si = 0; si < 3; si++) {
        var sa = (si / 3) * Math.PI * 2.0 + 0.4;
        var sCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(Math.cos(sa) * 0.10, 0.10, Math.sin(sa) * 0.10),
          new THREE.Vector3(Math.cos(sa) * 0.22, 0.24, Math.sin(sa) * 0.22),
          new THREE.Vector3(Math.cos(sa) * 0.30, 0.56, Math.sin(sa) * 0.30)
        ]);
        armGrp.add(enableShadowProps(new THREE.Mesh(new THREE.TubeGeometry(sCurve, 16, 0.016, 8, false), mats.patinatedBronze), true, true));
      }

      var horizonRing = enableShadowProps(
        new THREE.Mesh(new THREE.TorusGeometry(0.305, 0.016, 10, 44), mats.patinatedBronze),
        true,
        true
      );
      horizonRing.rotation.x = Math.PI * 0.5;
      horizonRing.position.y = 0.56;
      armGrp.add(horizonRing);

      // 23.4° 傾斜した天球儀リング群（外子午環 径0.56m・赤道環・黄道幅広目盛り帯・極軸スピンドル）
      var sphereCage = new THREE.Group();
      sphereCage.position.y = 0.56;
      sphereCage.rotation.z = -23.4 * Math.PI / 180.0;
      armGrp.add(sphereCage);

      var meridian = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.016, 12, 48), mats.burnishedBrass), true, true);
      var colure1 = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.255, 0.012, 10, 44), mats.burnishedBrass), true, true);
      colure1.rotation.y = Math.PI * 0.5;
      var equator = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.262, 0.013, 10, 44), mats.burnishedBrass), true, true);
      equator.rotation.x = Math.PI * 0.5;

      var zodiacMat = mats.burnishedBrass.clone();
      zodiacMat.side = THREE.DoubleSide;
      var eclipticBand = enableShadowProps(
        new THREE.Mesh(new THREE.CylinderGeometry(0.258, 0.258, 0.056, 36, 1, true), zodiacMat),
        true,
        true
      );
      eclipticBand.rotation.z = 0.41;

      var polarAxis = enableShadowProps(new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.68, 10), mats.burnishedBrass), true, true);
      var finialApex = enableShadowProps(new THREE.Mesh(new THREE.OctahedronGeometry(0.032, 0), mats.burnishedBrass), true, true);
      finialApex.position.y = 0.35;

      // 中心のラピスラズリ地球球（径 0.13m）と鍛金金太陽球
      var earthGlobe = enableShadowProps(new THREE.Mesh(new THREE.SphereGeometry(0.065, 24, 18), mats.orbMaterials.blue), true, true);
      var sunBead = enableShadowProps(new THREE.Mesh(new THREE.SphereGeometry(0.026, 16, 12), mats.orbMaterials.yellow), true, true);
      sunBead.position.set(0.19, 0.07, 0.08);

      sphereCage.add(meridian, colure1, equator, eclipticBand, polarAxis, finialApex, earthGlobe, sunBead);
      workshopGroup.add(armGrp);
    })();

    // ----- 背面石窓台の主役級調度品②：右窓台・三連ガラス冷却管アランビック蒸留塔＆マヨリカ薬壺群 (x=+3.95, y=0.28, z=-4.52) -----
    (function buildWindowAlembicTower() {
      var alGrp = new THREE.Group();
      alGrp.position.set(4.12, 0.28, -4.50); // 右アーチ外寄りに配置し、内側からの天文見張り塔の視線を確保
      alGrp.rotation.y = -0.22;

      alGrp.add(makeContactAODisc(0.56, 0.28, 0.004, 0.82));

      // 鍛鉄三脚炉台 (径 0.36m)
      var ringStand = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.016, 10, 28), mats.forgedIron), true, true);
      ringStand.rotation.x = Math.PI * 0.5;
      ringStand.position.set(-0.22, 0.18, 0);
      alGrp.add(ringStand);
      for (var li = 0; li < 3; li++) {
        var la = (li / 3) * Math.PI * 2.0;
        var lCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.22 + Math.cos(la) * 0.19, 0.0, Math.sin(la) * 0.19),
          new THREE.Vector3(-0.22 + Math.cos(la) * 0.15, 0.10, Math.sin(la) * 0.15),
          new THREE.Vector3(-0.22 + Math.cos(la) * 0.17, 0.19, Math.sin(la) * 0.17)
        ]);
        alGrp.add(enableShadowProps(new THREE.Mesh(new THREE.TubeGeometry(lCurve, 12, 0.014, 8, false), mats.forgedIron), true, true));
      }

      // 鍛金古銅の玉ねぎ型蒸留釜 (径 0.40m, LatheGeometry 32分割) ＋ 真鍮リベットフランジ
      var boilerPts = [
        new THREE.Vector2(0.0, 0.14),
        new THREE.Vector2(0.13, 0.15),
        new THREE.Vector2(0.20, 0.26),
        new THREE.Vector2(0.18, 0.38),
        new THREE.Vector2(0.085, 0.46),
        new THREE.Vector2(0.095, 0.51),
        new THREE.Vector2(0.0, 0.51)
      ];
      var copperBoiler = enableShadowProps(new THREE.Mesh(new THREE.LatheGeometry(boilerPts, 32), mats.agedCopper), true, true);
      copperBoiler.position.x = -0.22;
      alGrp.add(copperBoiler);

      var brassFlange = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.096, 0.016, 10, 28), mats.burnishedBrass), true, true);
      brassFlange.rotation.x = Math.PI * 0.5;
      brassFlange.position.set(-0.22, 0.505, 0);
      alGrp.add(brassFlange);

      // 吹きガラスのアランビック兜頭 ＋ 三連螺旋ガラス冷却管 (TubeGeometry) ＋ 真鍮支柱
      var helmPts = [
        new THREE.Vector2(0.082, 0.51),
        new THREE.Vector2(0.135, 0.62),
        new THREE.Vector2(0.115, 0.74),
        new THREE.Vector2(0.038, 0.84),
        new THREE.Vector2(0.0, 0.86)
      ];
      var glassHelm = new THREE.Mesh(new THREE.LatheGeometry(helmPts, 26), mats.hourglassGlass);
      glassHelm.position.x = -0.22;
      alGrp.add(glassHelm);

      var coilPts = [
        new THREE.Vector3(-0.22, 0.81, 0.0),
        new THREE.Vector3(-0.10, 0.88, 0.04),
        new THREE.Vector3(0.05, 0.74, 0.09),
        new THREE.Vector3(0.14, 0.63, -0.07),
        new THREE.Vector3(0.04, 0.52, -0.08),
        new THREE.Vector3(0.15, 0.43, 0.08),
        new THREE.Vector3(0.24, 0.34, -0.04),
        new THREE.Vector3(0.25, 0.25, 0.0)
      ];
      var condenserCoil = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coilPts), 42, 0.028, 12, false), mats.hourglassGlass);
      alGrp.add(condenserCoil);

      var supportPost = enableShadowProps(new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.014, 0.72, 10), mats.burnishedBrass), true, true);
      supportPost.position.set(0.10, 0.36, -0.02);
      var postFoot = enableShadowProps(new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.03, 16), mats.ebonizedOak), true, true);
      postFoot.position.set(0.10, 0.015, -0.02);
      alGrp.add(supportPost, postFoot);

      // 琥珀色霊薬が半分入った大型受フラスコ (径 0.30m)
      var recvFlask = new THREE.Mesh(new THREE.SphereGeometry(0.15, 24, 18), mats.hourglassGlass);
      recvFlask.position.set(0.26, 0.16, 0);
      var recvNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.044, 0.14, 16), mats.hourglassGlass);
      recvNeck.position.set(0.26, 0.32, 0);
      var amberElixir = new THREE.Mesh(
        new THREE.SphereGeometry(0.136, 20, 14, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55),
        mats.crystalMaterials.yellow
      );
      amberElixir.position.set(0.26, 0.16, 0);
      var amberMeniscus = new THREE.Mesh(new THREE.CircleGeometry(0.134, 20), mats.crystalMaterials.yellow);
      amberMeniscus.rotation.x = -Math.PI * 0.5;
      amberMeniscus.position.set(0.26, 0.175, 0);
      alGrp.add(recvFlask, recvNeck, amberElixir, amberMeniscus);

      // 脇に並ぶ大小2本のコバルト絵付け錫釉マヨリカ薬壺 (高さ 0.46m, 0.34m)
      var majJarPts = [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.11, 0.0),
        new THREE.Vector2(0.135, 0.09),
        new THREE.Vector2(0.105, 0.24),
        new THREE.Vector2(0.138, 0.36),
        new THREE.Vector2(0.088, 0.42),
        new THREE.Vector2(0.104, 0.46),
        new THREE.Vector2(0.0, 0.46)
      ];
      var majGeo = new THREE.LatheGeometry(majJarPts, 24);
      var mJar1 = enableShadowProps(new THREE.Mesh(majGeo, mats.majolicaGlaze), true, true);
      mJar1.position.set(0.56, 0.0, -0.04);
      var mLid1 = enableShadowProps(new THREE.Mesh(new THREE.SphereGeometry(0.092, 16, 12), mats.parchment), true, true);
      mLid1.scale.set(1.0, 0.45, 1.0);
      mLid1.position.set(0.56, 0.46, -0.04);

      var mJar2 = enableShadowProps(new THREE.Mesh(majGeo, mats.majolicaGlaze), true, true);
      mJar2.scale.set(0.76, 0.74, 0.76);
      mJar2.position.set(0.78, 0.0, 0.08);
      alGrp.add(mJar1, mLid1, mJar2);

      workshopGroup.add(alGrp);
    })();

    // =========================================================================
    // 左右袖壁棚：内側30°振り・奥行0.68m×長さ2.75m大型2段棚・古オーク羽目板背板・左右完全非対称工芸器具
    // =========================================================================
    function buildSideAlcoveAndProps(sideSign) {
      var sideGrp = new THREE.Group();
      // sideSign: -1 (左袖壁：古書・写本・蒸留試薬棚), +1 (右袖壁：天体観測・鉱物標本・結晶器棚)
      sideGrp.position.set(sideSign * 5.68, 0, -2.48);
      sideGrp.rotation.y = -sideSign * (30.0 * Math.PI / 180.0);

      // 斜め石壁本体
      var wingWall = enableShadowProps(
        new THREE.Mesh(createBeveledSlabGeometry(0.78, 5.8, 8.4, 0.08, 0.025, 0.6, 2.2), mats.weatheredLimestone),
        true,
        true
      );
      wingWall.position.set(sideSign * 0.42, -3.10, 0.10);
      sideGrp.add(wingWall);

      // 棚背面の古オーク縦羽目板バックパネル（石壁との素材対比）
      var wainscot = enableShadowProps(
        new THREE.Mesh(createBeveledSlabGeometry(0.06, 2.86, 2.18, 0.04, 0.012, 0.2, 1.8), mats.ebonizedOak),
        true,
        true
      );
      wainscot.position.set(sideSign * 0.02, 0.86, -0.08);
      sideGrp.add(wainscot);

      // 2段の大型古木壁棚 (y = 1.12m, y = 2.12m, 長さ 2.75m × 奥行 0.68m × 厚さ 0.095m)
      var shelfHeights = [1.12, 2.12];
      var plankTopYs = [1.12 + 0.095 + 0.018, 2.12 + 0.095 + 0.018]; // ≈ 1.233m, 2.233m
      for (var shi2 = 0; shi2 < shelfHeights.length; shi2++) {
        var sy = shelfHeights[shi2];
        var plank = enableShadowProps(
          new THREE.Mesh(createBeveledSlabGeometry(0.68, 2.75, 0.095, 0.05, 0.018, 0.5, 1.4), mats.agedOakTiled),
          true,
          true
        );
        plank.position.set(-sideSign * 0.34, sy, -0.08);
        sideGrp.add(plank);

        // 重厚なS字鍛鉄棚受けブラケット3箇所
        var brZs = [-1.05, -0.08, 0.90];
        for (var bri = 0; bri < brZs.length; bri++) {
          var brCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(-sideSign * 0.02, sy - 0.38, brZs[bri]),
            new THREE.Vector3(-sideSign * 0.24, sy - 0.20, brZs[bri]),
            new THREE.Vector3(-sideSign * 0.56, sy - 0.02, brZs[bri])
          ]);
          sideGrp.add(enableShadowProps(
            new THREE.Mesh(new THREE.TubeGeometry(brCurve, 14, 0.026, 8, false), mats.forgedIron),
            true,
            true
          ));
        }
      }

      var pxIn = -sideSign * 0.34;

      if (sideSign < 0) {
        // ==================== 左袖壁（古書・写本・蒸留試薬棚） ====================
        // 下段①：金箔押し革装大型フォリオ古書 5冊（3冊平積み ＋ 2冊斜め立て掛け）
        var stackSpecs = [
          { w: 0.54, t: 0.13, d: 0.40, col: 0, rotY: 0.08 },
          { w: 0.50, t: 0.115, d: 0.38, col: 1, rotY: -0.14 },
          { w: 0.47, t: 0.105, d: 0.36, col: 2, rotY: 0.19 }
        ];
        var curBookY = plankTopYs[0];
        for (var bsi2 = 0; bsi2 < stackSpecs.length; bsi2++) {
          var spB = stackSpecs[bsi2];
          var bMesh = createCraftedFolioTome(spB.w, spB.t, spB.d, spB.col);
          bMesh.position.set(pxIn, curBookY, 0.68);
          bMesh.rotation.y = spB.rotY;
          sideGrp.add(bMesh);
          curBookY += spB.t + 0.012;
        }

        // 斜め立て掛けフォリオ古書2冊
        var lean1 = createCraftedFolioTome(0.50, 0.12, 0.39, 3);
        lean1.rotation.x = Math.PI * 0.5;
        lean1.rotation.z = Math.PI * 0.5;
        lean1.position.set(pxIn, plankTopYs[0] + 0.25, 0.06);
        var lean2 = createCraftedFolioTome(0.48, 0.11, 0.37, 0);
        lean2.rotation.x = Math.PI * 0.5 - 0.24;
        lean2.rotation.z = Math.PI * 0.5;
        lean2.position.set(pxIn, plankTopYs[0] + 0.24, -0.12);
        sideGrp.add(lean1, lean2);

        // 下段②：大型ルビー色ガラスデミジョン試薬瓶（胴径 0.34m, 高さ 0.58m、編み籠下部カバー・液面メニスカス・封蝋コルク栓）
        var demijohnGrp = new THREE.Group();
        demijohnGrp.position.set(pxIn, plankTopYs[0], -0.78);
        var basketPts = [
          new THREE.Vector2(0.0, 0.0),
          new THREE.Vector2(0.145, 0.0),
          new THREE.Vector2(0.178, 0.14),
          new THREE.Vector2(0.174, 0.26),
          new THREE.Vector2(0.155, 0.27)
        ];
        demijohnGrp.add(enableShadowProps(new THREE.Mesh(new THREE.LatheGeometry(basketPts, 24), mats.patinatedBronze), true, true));
        for (var wri = 0; wri < 4; wri++) {
          var wRing = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.174 - Math.abs(wri - 1.5) * 0.008, 0.011, 8, 24), mats.agedOakTiled), true, true);
          wRing.rotation.x = Math.PI * 0.5;
          wRing.position.y = 0.06 + wri * 0.062;
          demijohnGrp.add(wRing);
        }
        var carboyPts = [
          new THREE.Vector2(0.14, 0.02),
          new THREE.Vector2(0.172, 0.22),
          new THREE.Vector2(0.155, 0.38),
          new THREE.Vector2(0.052, 0.49),
          new THREE.Vector2(0.052, 0.56),
          new THREE.Vector2(0.068, 0.58)
        ];
        demijohnGrp.add(new THREE.Mesh(new THREE.LatheGeometry(carboyPts, 26), mats.orbMaterials.red));
        var rubyFill = new THREE.Mesh(new THREE.SphereGeometry(0.156, 20, 14), mats.crystalMaterials.red);
        rubyFill.scale.set(1.0, 1.15, 1.0);
        rubyFill.position.y = 0.21;
        var rubyMeniscus = new THREE.Mesh(new THREE.CircleGeometry(0.148, 20), mats.crystalMaterials.red);
        rubyMeniscus.rotation.x = -Math.PI * 0.5;
        rubyMeniscus.position.y = 0.32;
        var waxCork = enableShadowProps(new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.046, 0.075, 14), mats.crimsonRunner), true, true);
        waxCork.position.y = 0.59;
        demijohnGrp.add(rubyFill, rubyMeniscus, waxCork);
        sideGrp.add(demijohnGrp);

        // 上段①：大型鍛金銅レトルト蒸留器（球径 0.28m, 全高 0.58m、鍛鉄ゴシック五徳架台）
        var copperRetortGrp = new THREE.Group();
        copperRetortGrp.position.set(pxIn, plankTopYs[1], -0.68);
        var trivetRing = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.018, 10, 24), mats.forgedIron), true, true);
        trivetRing.rotation.x = Math.PI * 0.5;
        trivetRing.position.y = 0.16;
        copperRetortGrp.add(trivetRing);
        for (var tli = 0; tli < 3; tli++) {
          var tla = (tli / 3) * Math.PI * 2.0;
          var tLeg = enableShadowProps(new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.018, 0.18, 8), mats.forgedIron), true, true);
          tLeg.position.set(Math.cos(tla) * 0.155, 0.085, Math.sin(tla) * 0.155);
          copperRetortGrp.add(tLeg);
        }
        var retortCopperBelly = enableShadowProps(new THREE.Mesh(new THREE.SphereGeometry(0.165, 24, 18), mats.agedCopper), true, true);
        retortCopperBelly.position.y = 0.30;
        var swanCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 0.44, 0),
          new THREE.Vector3(0.04, 0.58, 0.14),
          new THREE.Vector3(0.08, 0.42, 0.38),
          new THREE.Vector3(0.10, 0.18, 0.56)
        ]);
        var swanNeck = new THREE.Mesh(new THREE.TubeGeometry(swanCurve, 22, 0.042, 12, false), mats.hourglassGlass);
        copperRetortGrp.add(retortCopperBelly, swanNeck);
        sideGrp.add(copperRetortGrp);

        // 上段②：コバルト唐草絵付け錫釉アルバレロ薬壺 2基（高さ 0.54m / 0.42m、羊皮紙被せ蓋と麻紐結び目）
        var albBigPts = [
          new THREE.Vector2(0.0, 0.0),
          new THREE.Vector2(0.135, 0.0),
          new THREE.Vector2(0.155, 0.10),
          new THREE.Vector2(0.118, 0.27),
          new THREE.Vector2(0.152, 0.43),
          new THREE.Vector2(0.105, 0.50),
          new THREE.Vector2(0.122, 0.54),
          new THREE.Vector2(0.0, 0.54)
        ];
        var albBigGeo = new THREE.LatheGeometry(albBigPts, 26);
        var albPositions = [
          { z: 0.24, sc: 1.0 },
          { z: 0.74, sc: 0.78 }
        ];
        for (var aji = 0; aji < 2; aji++) {
          var ajGrp = new THREE.Group();
          ajGrp.position.set(pxIn, plankTopYs[1], albPositions[aji].z);
          ajGrp.scale.setScalar(albPositions[aji].sc);
          var jarM = enableShadowProps(new THREE.Mesh(albBigGeo, mats.majolicaGlaze), true, true);
          var pCover = enableShadowProps(new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.132, 0.065, 18), mats.parchment), true, true);
          pCover.position.y = 0.545;
          var cordTie = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.112, 0.011, 8, 22), mats.agedOakTiled), true, true);
          cordTie.rotation.x = Math.PI * 0.5;
          cordTie.position.y = 0.515;
          ajGrp.add(jarM, pCover, cordTie);
          sideGrp.add(ajGrp);
        }

        // 棚板下から吊るされた乾燥薬草スワッグ 3束（長さ 0.42〜0.55m）
        var herbSpecs = [
          { y: shelfHeights[1] - 0.02, z: -0.35, len: 0.48, hue: 0x7d8f5e },
          { y: shelfHeights[1] - 0.02, z: 0.52,  len: 0.54, hue: 0x6f5e85 },
          { y: shelfHeights[0] - 0.02, z: -0.32, len: 0.44, hue: 0x947b4e }
        ];
        var herbClumpGeo = makeOrganicFoliageClusterGeo(0.11, 0.18, 0.10, 1, 5.4);
        for (var hbi = 0; hbi < herbSpecs.length; hbi++) {
          var hs = herbSpecs[hbi];
          var swagGrp = new THREE.Group();
          swagGrp.position.set(pxIn - 0.12, hs.y, hs.z);
          var stemBundle = enableShadowProps(new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.032, hs.len * 0.55, 8), mats.agedOakTiled), true, true);
          stemBundle.position.y = -hs.len * 0.24;
          var twineRing = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.007, 6, 14), mats.parchment);
          twineRing.rotation.x = Math.PI * 0.5;
          twineRing.position.y = -0.10;
          swagGrp.add(stemBundle, twineRing);

          var hMat = mats.herbFoliage.clone();
          hMat.color.setHex(hs.hue);
          for (var hci = 0; hci < 3; hci++) {
            var hcAng = (hci / 3) * Math.PI * 2.0;
            var hClump = enableShadowProps(new THREE.Mesh(herbClumpGeo, hMat), true, true);
            hClump.position.set(Math.cos(hcAng) * 0.04, -hs.len * (0.56 + hci * 0.08), Math.sin(hcAng) * 0.04);
            hClump.rotation.set(0.2 * hci, hcAng, -0.15);
            swagGrp.add(hClump);
          }
          sideGrp.add(swagGrp);
        }

      } else {
        // ==================== 右袖壁（天体観測・鉱物標本・結晶器棚） ====================
        // 下段①：三脚架台付き真鍮屈折望遠鏡（鏡筒長 0.82m, 口径 0.13m, 3段引き出し鏡筒 LatheGeometry 28分割）
        var teleGrp = new THREE.Group();
        teleGrp.position.set(pxIn, plankTopYs[0], 0.48);

        // 黒檀・真鍮三脚 (高さ 0.56m)
        var mountHead = enableShadowProps(new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.056, 0.09, 16), mats.burnishedBrass), true, true);
        mountHead.position.y = 0.50;
        teleGrp.add(mountHead);
        for (var tpi = 0; tpi < 3; tpi++) {
          var tpa = (tpi / 3) * Math.PI * 2.0 + 0.3;
          var legCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(Math.cos(tpa) * 0.04, 0.48, Math.sin(tpa) * 0.04),
            new THREE.Vector3(Math.cos(tpa) * 0.21, 0.0, Math.sin(tpa) * 0.21)
          ]);
          teleGrp.add(enableShadowProps(new THREE.Mesh(new THREE.TubeGeometry(legCurve, 8, 0.018, 8, false), mats.ebonizedOak), true, true));
          var ferrule = enableShadowProps(new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.014, 0.07, 10), mats.burnishedBrass), true, true);
          ferrule.position.set(Math.cos(tpa) * 0.195, 0.035, Math.sin(tpa) * 0.195);
          teleGrp.add(ferrule);
        }

        // U字経緯台フォーク＋仰角を付けた3段引き出し真鍮鏡筒
        var yoke = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.014, 8, 20, Math.PI), mats.patinatedBronze), true, true);
        yoke.rotation.z = Math.PI;
        yoke.position.y = 0.60;
        teleGrp.add(yoke);

        var barrelPivot = new THREE.Group();
        barrelPivot.position.y = 0.60;
        barrelPivot.rotation.y = -0.45;
        barrelPivot.rotation.x = -0.34; // 窓の夕空へ向けて仰角
        var telePts = [
          new THREE.Vector2(0.0, -0.42),
          new THREE.Vector2(0.024, -0.42),
          new THREE.Vector2(0.026, -0.26),
          new THREE.Vector2(0.042, -0.26),
          new THREE.Vector2(0.044, -0.06),
          new THREE.Vector2(0.060, -0.06),
          new THREE.Vector2(0.064, 0.28),
          new THREE.Vector2(0.072, 0.285),
          new THREE.Vector2(0.072, 0.40),
          new THREE.Vector2(0.064, 0.40),
          new THREE.Vector2(0.062, 0.37)
        ];
        var barrelMesh = enableShadowProps(new THREE.Mesh(new THREE.LatheGeometry(telePts, 28), mats.burnishedBrass), true, true);
        barrelMesh.rotation.x = -Math.PI * 0.5;
        var objLens = new THREE.Mesh(new THREE.SphereGeometry(0.063, 20, 14), mats.hourglassGlass);
        objLens.scale.set(1.0, 1.0, 0.28);
        objLens.position.z = -0.38;
        barrelPivot.add(barrelMesh, objLens);
        teleGrp.add(barrelPivot);
        sideGrp.add(teleGrp);

        // 下段②：ガラス鐘（ベルジャー）入り大型紫水晶ジオード標本（黒檀台座径 0.38m、ドーム高 0.48m、アメジスト結晶7本）
        var bellGrp = new THREE.Group();
        bellGrp.position.set(pxIn, plankTopYs[0], -0.68);
        var bellBase = enableShadowProps(new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.205, 0.055, 28), mats.ebonizedOak), true, true);
        bellBase.position.y = 0.028;
        var bellRim = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.172, 0.012, 8, 28), mats.burnishedBrass), true, true);
        bellRim.rotation.x = Math.PI * 0.5;
        bellRim.position.y = 0.056;
        var slateMatrix = enableShadowProps(new THREE.Mesh(makeOrganicFoliageClusterGeo(0.13, 0.065, 0.12, 1, 9.1), mats.honedSlate), true, true);
        slateMatrix.position.y = 0.085;
        bellGrp.add(bellBase, bellRim, slateMatrix);

        for (var qci = 0; qci < 7; qci++) {
          var qAng = (qci / 7) * Math.PI * 2.0;
          var qRad = qci === 0 ? 0.0 : (0.048 + (qci % 2) * 0.026);
          var qLen = qci === 0 ? 0.28 : (0.16 + (qci % 3) * 0.045);
          var qR = qci === 0 ? 0.044 : 0.028;
          var qCrystal = enableShadowProps(
            new THREE.Mesh(createNaturalQuartzPrismGeometry(qR, qLen, 1103 + qci * 17, false), mats.crystalMaterials.purple),
            true,
            true
          );
          qCrystal.position.set(Math.cos(qAng) * qRad, 0.13, Math.sin(qAng) * qRad);
          if (qci > 0) {
            qCrystal.rotation.z = -Math.cos(qAng) * 0.44;
            qCrystal.rotation.x = Math.sin(qAng) * 0.44;
          }
          bellGrp.add(qCrystal);
        }

        var domePts = [
          new THREE.Vector2(0.166, 0.056),
          new THREE.Vector2(0.166, 0.34),
          new THREE.Vector2(0.145, 0.43),
          new THREE.Vector2(0.085, 0.49),
          new THREE.Vector2(0.022, 0.515),
          new THREE.Vector2(0.032, 0.545),
          new THREE.Vector2(0.0, 0.555)
        ];
        var glassBell = new THREE.Mesh(new THREE.LatheGeometry(domePts, 28), mats.hourglassGlass);
        glassBell.renderOrder = 3;
        bellGrp.add(glassBell);
        sideGrp.add(bellGrp);

        // 上段①：真鍮製平面アストロラーベ（天体観測円盤）スタンド（円盤径 0.46m, 全高 0.60m）
        var astroGrp = new THREE.Group();
        astroGrp.position.set(pxIn, plankTopYs[1], 0.62);
        astroGrp.rotation.y = -0.35;
        var astBase = enableShadowProps(new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.05, 20), mats.ebonizedOak), true, true);
        astBase.position.y = 0.025;
        var astStem = enableShadowProps(new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.026, 0.12, 14), mats.patinatedBronze), true, true);
        astStem.position.y = 0.09;
        var materDisc = enableShadowProps(new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.018, 36), mats.patinatedBronze), true, true);
        materDisc.rotation.z = Math.PI * 0.5;
        materDisc.position.y = 0.36;
        var materRim = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.225, 0.018, 10, 40), mats.burnishedBrass), true, true);
        materRim.rotation.y = Math.PI * 0.5;
        materRim.position.y = 0.36;
        // 透かし彫りリート偏心黄道環＋アリダード指針＋頂部吊り環
        var reteRing1 = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.010, 8, 32), mats.burnishedBrass), true, true);
        reteRing1.rotation.y = Math.PI * 0.5;
        reteRing1.position.set(-0.016, 0.39, 0.03);
        var reteRing2 = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.009, 8, 26), mats.burnishedBrass), true, true);
        reteRing2.rotation.y = Math.PI * 0.5;
        reteRing2.position.set(-0.016, 0.33, -0.04);
        var alidade = enableShadowProps(
          new THREE.Mesh(createBeveledSlabGeometry(0.014, 0.44, 0.026, 0.004, 0.002, 0.2, 0.4), mats.burnishedBrass),
          true,
          true
        );
        alidade.position.set(-0.022, 0.36, 0);
        alidade.rotation.x = 0.62;
        var throneRing = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.009, 8, 20), mats.burnishedBrass), true, true);
        throneRing.rotation.y = Math.PI * 0.5;
        throneRing.position.y = 0.62;
        astroGrp.add(astBase, astStem, materDisc, materRim, reteRing1, reteRing2, alidade, throneRing);
        sideGrp.add(astroGrp);

        // 上段②：翠色・青色霊薬入り丸底大型フラスコ 2本（胴径 0.30m / 0.24m, 全高 0.60m / 0.48m、籐巻きリング台座）
        var flSpecs = [
          { z: 0.02,  sc: 1.0,  col: 'green' },
          { z: -0.38, sc: 0.80, col: 'blue' }
        ];
        var bigFlaskPts = [
          new THREE.Vector2(0.0, 0.03),
          new THREE.Vector2(0.135, 0.06),
          new THREE.Vector2(0.155, 0.19),
          new THREE.Vector2(0.125, 0.32),
          new THREE.Vector2(0.042, 0.41),
          new THREE.Vector2(0.042, 0.57),
          new THREE.Vector2(0.060, 0.60)
        ];
        var bigFlaskGeo = new THREE.LatheGeometry(bigFlaskPts, 24);
        for (var fli = 0; fli < 2; fli++) {
          var fs = flSpecs[fli];
          var flG = new THREE.Group();
          flG.position.set(pxIn, plankTopYs[1], fs.z);
          flG.scale.setScalar(fs.sc);
          var rattanBase = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.024, 10, 24), mats.agedOakTiled), true, true);
          rattanBase.rotation.x = Math.PI * 0.5;
          rattanBase.position.y = 0.024;
          var flGlass = new THREE.Mesh(bigFlaskGeo, mats.hourglassGlass);
          var liqSphere = new THREE.Mesh(new THREE.SphereGeometry(0.140, 20, 14), mats.crystalMaterials[fs.col]);
          liqSphere.scale.set(1.0, 0.88, 1.0);
          liqSphere.position.y = 0.18;
          var stopper = enableShadowProps(new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.032, 0.08, 12), mats.burnishedBrass), true, true);
          stopper.position.y = 0.61;
          flG.add(rattanBase, flGlass, liqSphere, stopper);
          sideGrp.add(flG);
        }

        // 上段③：大判革装写本3冊と青銅結晶型ブックエンド
        for (var rbi = 0; rbi < 3; rbi++) {
          var rBook = createCraftedFolioTome(0.46, 0.095, 0.36, (rbi + 1) % 4);
          rBook.rotation.x = Math.PI * 0.5;
          rBook.rotation.z = Math.PI * 0.5;
          rBook.position.set(pxIn, plankTopYs[1] + 0.23, -0.72 - rbi * 0.105);
          sideGrp.add(rBook);
        }
        var bookendGrp = new THREE.Group();
        bookendGrp.position.set(pxIn, plankTopYs[1], -1.08);
        var bePlinth = enableShadowProps(new THREE.Mesh(createBeveledSlabGeometry(0.24, 0.16, 0.04, 0.02, 0.008, 0.3, 0.3), mats.patinatedBronze), true, true);
        var beOwlBody = enableShadowProps(new THREE.Mesh(createNaturalQuartzPrismGeometry(0.075, 0.28, 1291, false), mats.patinatedBronze), true, true);
        beOwlBody.position.y = 0.14;
        var beRing = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.014, 8, 20), mats.burnishedBrass), true, true);
        beRing.position.y = 0.24;
        bookendGrp.add(bePlinth, beOwlBody, beRing);
        sideGrp.add(bookendGrp);
      }

      workshopGroup.add(sideGrp);
    }

    buildSideAlcoveAndProps(-1);
    buildSideAlcoveAndProps(1);

    scene.add(workshopGroup);

    // =========================================================================
    // 錬金作業机本体：2048pxオーク天板・留め継ぎ端框・千切り契り6個・真鍮秤量アーク象嵌・作業プロップ
    // =========================================================================
    var tableGroup = new THREE.Group();

    // 中央5枚板オーク主天板 (9.78 × 5.40 × 0.34m、上面 y = 0.000m)
    var tableSlab = enableShadowProps(
      new THREE.Mesh(createBeveledSlabGeometry(9.78, 5.40, 0.34, 0.08, 0.035, 1.0, 1.0), mats.agedOakTable),
      true,
      true
    );
    tableSlab.position.set(0, -0.375, -0.20);
    tableGroup.add(tableSlab);

    // 左右両端の留め継ぎ端框（ブレッドボードエンド：各幅 0.44m × 奥行 5.42m、木目90度直交＋真鍮角鋲4個ずつ）
    var breadboardGeo = createBeveledSlabGeometry(0.44, 5.42, 0.34, 0.12, 0.035, 1.0, 0.22, null, true);
    var brassPegGeo = createBeveledSlabGeometry(0.038, 0.038, 0.006, 0.006, 0.002, 0.2, 0.2);
    var pegZs = [-2.15, -0.85, 0.45, 1.75];
    for (var bbi = -1; bbi <= 1; bbi += 2) {
      var bbRail = enableShadowProps(new THREE.Mesh(breadboardGeo, mats.agedOakBreadboard), true, true);
      bbRail.position.set(bbi * 5.12, -0.375, -0.20);
      tableGroup.add(bbRail);

      for (var pgi = 0; pgi < pegZs.length; pgi++) {
        var peg = enableShadowProps(new THREE.Mesh(brassPegGeo, mats.burnishedBrass), false, true);
        peg.position.set(bbi * 5.10, 0.001, pegZs[pgi]);
        tableGroup.add(peg);
      }
    }

    // 板目地を跨ぐ千切り契り（バタフライキー／ダブテイルインレイ：長さ 0.18m × 幅 0.075m × 厚さ 0.003m、計6個）
    var butterflyShape = new THREE.Shape();
    butterflyShape.moveTo(-0.037, -0.090);
    butterflyShape.lineTo(0.037, -0.090);
    butterflyShape.lineTo(0.014, 0.0);
    butterflyShape.lineTo(0.037, 0.090);
    butterflyShape.lineTo(-0.037, 0.090);
    butterflyShape.lineTo(-0.014, 0.0);
    butterflyShape.closePath();
    var butterflyGeo = new THREE.ExtrudeGeometry(butterflyShape, { depth: 0.003, bevelEnabled: false, steps: 1 });
    butterflyGeo.rotateX(-Math.PI * 0.5);
    applyNormalizedBoxUVs(butterflyGeo, 0.25, 0.25);

    // 5枚板境界 [0.17, 0.39, 0.60, 0.83] に対応する机上Z座標 (-2.90 + v*5.40): z ≈ -1.98, -0.79, +0.34, +1.58
    var butterflyCoords = [
      { x: -2.28, z: -1.98, isBrass: true },
      { x: -2.55, z: 0.34,  isBrass: false },
      { x: -2.14, z: 1.58,  isBrass: true },
      { x: 2.32,  z: -1.98, isBrass: false },
      { x: 2.52,  z: -0.79, isBrass: true },
      { x: 2.22,  z: 1.58,  isBrass: false }
    ];
    for (var bki = 0; bki < butterflyCoords.length; bki++) {
      var bc = butterflyCoords[bki];
      var bfKey = enableShadowProps(
        new THREE.Mesh(butterflyGeo, bc.isBrass ? mats.burnishedBrass : mats.ebonizedOak),
        false,
        true
      );
      bfKey.position.set(bc.x, 0.0015, bc.z);
      tableGroup.add(bfKey);
    }

    // 左右天秤皿下方の真鍮秤量アーク象嵌（ランナー外側のオーク面に面一フラッシュ埋設、高さ <= 0.003m）
    var weighArcGeo = new THREE.TorusGeometry(0.62, 0.0055, 8, 36, Math.PI * 0.75);
    var arcTickInst = enableShadowProps(
      new THREE.InstancedMesh(createBeveledSlabGeometry(0.052, 0.011, 0.003, 0.002, 0.001, 0.2, 0.2), mats.burnishedBrassInst, 14),
      false,
      true
    );
    var arcTickIdx = 0;
    for (var asi = -1; asi <= 1; asi += 2) {
      var arcCenterX = asi * 1.62;
      var arcMesh = enableShadowProps(new THREE.Mesh(weighArcGeo, mats.burnishedBrass), false, true);
      arcMesh.rotation.x = Math.PI * 0.5;
      arcMesh.rotation.z = asi > 0 ? -Math.PI * 0.375 : (Math.PI - Math.PI * 0.375);
      arcMesh.position.set(arcCenterX, 0.002, 0.12);
      tableGroup.add(arcMesh);

      for (var tki = 0; tki < 7; tki++) {
        var tkAng = (-0.34 + (tki / 6) * 0.68) * Math.PI + (asi < 0 ? Math.PI : 0.0);
        var tkR = 0.648;
        setInstanceTransform(
          arcTickInst,
          arcTickIdx,
          new THREE.Vector3(arcCenterX + Math.cos(tkAng) * tkR, 0.0018, 0.12 + Math.sin(tkAng) * tkR),
          new THREE.Euler(0, -tkAng, 0),
          new THREE.Vector3(tki === 3 ? 1.45 : 1.0, 1.0, 1.0)
        );
        arcTickInst.setColorAt(arcTickIdx, new THREE.Color().setScalar(0.92 + (tki % 2) * 0.08));
        arcTickIdx++;
      }
    }
    arcTickInst.instanceMatrix.needsUpdate = true;
    if (arcTickInst.instanceColor) arcTickInst.instanceColor.needsUpdate = true;
    tableGroup.add(arcTickInst);

    // 幕板フレーム ＋ 引き出し前板2杯 ＋ 鍛鉄隅金具 ＋ 挽物脚4本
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
      var dBoss = enableShadowProps(new THREE.Mesh(bossGeo, mats.patinatedBronze), true, true);
      dBoss.position.set(dx, -0.53, 2.04);
      var dPull = enableShadowProps(new THREE.Mesh(ringPullGeo, mats.burnishedBrass), true, true);
      dPull.position.set(dx, -0.62, 2.065);
      dPull.rotation.x = 0.12;
      tableGroup.add(dFront, dBoss, dPull);
    }

    var cornerCoords = [[-5.21, -2.78, 1, 1], [5.21, -2.78, -1, 1], [-5.21, 2.38, 1, -1], [5.21, 2.38, -1, -1]];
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
        if (rvi < 2) rv.position.set(cc[0] + cc[2] * (0.10 + rvi * 0.18), -0.20, cc[1] - cc[3] * 0.06);
        else rv.position.set(cc[0] - cc[2] * 0.06, -0.20, cc[1] + cc[3] * 0.24);
        tableGroup.add(rv);
      }
    }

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
    for (var li2 = 0; li2 < legCoords.length; li2++) {
      var leg = enableShadowProps(new THREE.Mesh(legGeo, mats.agedOakTiled), true, true);
      leg.position.set(legCoords[li2][0], -3.10, legCoords[li2][1]);
      tableGroup.add(leg);
      var legAO = makeContactAODisc(0.58, 0.58, -3.062, 0.84);
      legAO.position.x = legCoords[li2][0];
      legAO.position.z = legCoords[li2][1];
      workshopGroup.add(legAO);
    }

    // ----- 机面作業プロップ①：基準分銅4個セット（左前外側 x=-2.84, y=0.0, z=1.68） -----
    (function buildCalibrationWeightsSet() {
      var wGrp = new THREE.Group();
      wGrp.position.set(-2.84, 0.0, 1.68);
      wGrp.add(makeContactAODisc(0.23, 0.23, 0.004, 0.84));

      var standDisc = enableShadowProps(new THREE.Mesh(new THREE.CylinderGeometry(0.188, 0.196, 0.032, 32), mats.ebonizedOak), true, true);
      standDisc.position.y = 0.016;
      wGrp.add(standDisc);

      var weightSpecs = [
        { x: -0.072, z: -0.055, r: 0.068, h: 0.140 },
        { x: 0.075,  z: -0.052, r: 0.054, h: 0.110 },
        { x: -0.055, z: 0.078,  r: 0.042, h: 0.085 },
        { x: 0.064,  z: 0.076,  r: 0.032, h: 0.065 }
      ];
      for (var wi = 0; wi < weightSpecs.length; wi++) {
        var ws = weightSpecs[wi];
        var wPts = [
          new THREE.Vector2(0.0, 0.0),
          new THREE.Vector2(ws.r * 0.96, 0.0),
          new THREE.Vector2(ws.r, ws.h * 0.08),
          new THREE.Vector2(ws.r * 0.98, ws.h * 0.66),
          new THREE.Vector2(ws.r * 0.78, ws.h * 0.73),
          new THREE.Vector2(ws.r * 0.26, ws.h * 0.76),
          new THREE.Vector2(ws.r * 0.22, ws.h * 0.86),
          new THREE.Vector2(ws.r * 0.42, ws.h * 0.94),
          new THREE.Vector2(ws.r * 0.34, ws.h),
          new THREE.Vector2(0.0, ws.h)
        ];
        var wMesh = enableShadowProps(new THREE.Mesh(new THREE.LatheGeometry(wPts, 24), mats.burnishedBrass), true, true);
        wMesh.position.set(ws.x, 0.032, ws.z);
        wGrp.add(wMesh);
      }
      tableGroup.add(wGrp);
    })();

    // ----- 机面作業プロップ②：真鍮ディバイダ・真鍮枠拡大鏡・水晶テスト欠片・羊皮紙図版断片（右前外側 x=+3.12, y=0.0, z=1.42） -----
    (function buildAlchemistDraftingTools() {
      var dtGrp = new THREE.Group();
      dtGrp.position.set(3.12, 0.0, 1.42);
      dtGrp.add(makeContactAODisc(0.30, 0.24, 0.003, 0.76));

      // 端が緩やかに反った羊皮紙図版シート (0.46 × 0.34m)
      var sheetGeo = new THREE.PlaneGeometry(0.46, 0.34, 14, 10);
      sheetGeo.rotateX(-Math.PI * 0.5);
      var sPos = sheetGeo.attributes.position;
      for (var spi = 0; spi < sPos.count; spi++) {
        var sx = sPos.getX(spi), sz = sPos.getZ(spi);
        var curl = Math.pow(Math.abs(sx) / 0.23, 2.6) * 0.018 + Math.pow(Math.abs(sz) / 0.17, 2.8) * 0.012;
        sPos.setY(spi, 0.005 + curl);
      }
      sheetGeo.computeVertexNormals();
      var vellumSheet = enableShadowProps(new THREE.Mesh(sheetGeo, mats.illuminatedPage), true, true);
      vellumSheet.rotation.y = -0.24;
      dtGrp.add(vellumSheet);

      // 二股に開いた真鍮ディバイダ（製図コンパス、脚長 0.42m）
      var compGrp = new THREE.Group();
      compGrp.position.set(-0.06, 0.024, -0.04);
      compGrp.rotation.y = 0.48;
      var hinge = enableShadowProps(new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.020, 18), mats.burnishedBrass), true, true);
      hinge.position.set(0, 0.012, -0.18);
      compGrp.add(hinge);
      for (var cli2 = -1; cli2 <= 1; cli2 += 2) {
        var legCone = enableShadowProps(new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.42, 6), mats.burnishedBrass), true, true);
        legCone.rotation.x = Math.PI * 0.5;
        legCone.rotation.y = cli2 * 0.24;
        legCone.position.set(cli2 * 0.052, 0.010, 0.02);
        compGrp.add(legCone);
      }
      dtGrp.add(compGrp);

      // 真鍮枠ガラス拡大鏡（レンズ径 0.15m、黒檀柄長 0.20m）
      var loupeGrp = new THREE.Group();
      loupeGrp.position.set(0.11, 0.028, 0.06);
      loupeGrp.rotation.y = -0.65;
      var loupeRim = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.010, 10, 28), mats.burnishedBrass), true, true);
      loupeRim.rotation.x = Math.PI * 0.5;
      var loupeLens = new THREE.Mesh(new THREE.SphereGeometry(0.073, 22, 14), mats.hourglassGlass);
      loupeLens.scale.set(1.0, 0.24, 1.0);
      var loupeHandle = enableShadowProps(new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.018, 0.20, 14), mats.ebonizedOak), true, true);
      loupeHandle.rotation.x = Math.PI * 0.5;
      loupeHandle.position.z = 0.175;
      var loupeCollar = enableShadowProps(new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.028, 14), mats.burnishedBrass), true, true);
      loupeCollar.rotation.x = Math.PI * 0.5;
      loupeCollar.position.z = 0.088;
      loupeGrp.add(loupeRim, loupeLens, loupeHandle, loupeCollar);
      dtGrp.add(loupeGrp);

      // 天然水晶テスト欠片 3粒
      var shardSpecs = [
        { x: -0.18, z: 0.12, len: 0.105, r: 0.022, col: 'yellow', rotY: 0.8 },
        { x: -0.12, z: 0.17, len: 0.082, r: 0.018, col: 'purple', rotY: 2.1 },
        { x: 0.21,  z: -0.11, len: 0.076, r: 0.017, col: 'red',   rotY: -0.6 }
      ];
      for (var shi3 = 0; shi3 < 3; shi3++) {
        var ss = shardSpecs[shi3];
        var shard = enableShadowProps(
          new THREE.Mesh(createNaturalQuartzPrismGeometry(ss.r, ss.len, 1451 + shi3 * 19, true), mats.crystalMaterials[ss.col]),
          true,
          true
        );
        shard.position.set(ss.x, 0.022, ss.z);
        shard.rotation.set(Math.PI * 0.46, ss.rotY, 0.25);
        dtGrp.add(shard);
      }

      tableGroup.add(dtGrp);
    })();

    // ----- 机奥右寄りの大型調度品：見開き錬金天体写本スタンド (x=+3.40, z=-2.06) ＆ 蛇紋岩乳鉢・真鍮乳棒 (x=+4.18, z=-2.12) -----
    (function buildCodexLecternAndMortar() {
      // 1) 黒檀製傾斜書見台＋S字膨らみ見開き天体図版写本
      var lecGrp = new THREE.Group();
      lecGrp.position.set(3.26, 0.0, -2.02);
      lecGrp.rotation.y = -0.32;
      lecGrp.add(makeContactAODisc(0.34, 0.26, 0.004, 0.85));

      var lecBase = enableShadowProps(
        new THREE.Mesh(createBeveledSlabGeometry(0.54, 0.36, 0.042, 0.05, 0.010, 0.6, 0.4), mats.ebonizedOak),
        true,
        true
      );
      lecBase.position.y = 0.010;
      lecGrp.add(lecBase);

      // 傾斜を支える左右の彫刻三角側板
      for (var lsi = -1; lsi <= 1; lsi += 2) {
        var wedge = enableShadowProps(
          new THREE.Mesh(createBeveledSlabGeometry(0.036, 0.30, 0.19, 0.015, 0.006, 0.2, 0.3), mats.ebonizedOak),
          true,
          true
        );
        wedge.position.set(lsi * 0.21, 0.05, -0.04);
        lecGrp.add(wedge);
      }

      var cradle = new THREE.Group();
      cradle.position.set(0, 0.165, 0.0);
      cradle.rotation.x = 0.46; // カメラに向けて見開き面を見せる傾斜角
      lecGrp.add(cradle);

      var deskBoard = enableShadowProps(
        new THREE.Mesh(createBeveledSlabGeometry(0.60, 0.42, 0.024, 0.03, 0.006, 0.6, 0.4), mats.ebonizedOak),
        true,
        true
      );
      var lipLedge = enableShadowProps(
        new THREE.Mesh(createBeveledSlabGeometry(0.60, 0.036, 0.048, 0.01, 0.004, 0.6, 0.1), mats.burnishedBrass),
        true,
        true
      );
      lipLedge.position.set(0, 0.016, 0.198);
      cradle.add(deskBoard, lipLedge);

      // 革表紙と厚い頁積層ブロック＋S字カーブ見開き羊皮紙ページ2枚
      var openCover = enableShadowProps(
        new THREE.Mesh(createBeveledSlabGeometry(0.56, 0.38, 0.016, 0.02, 0.004, 1.0, 1.0), mats.leatherTomeMaterials[0]),
        true,
        true
      );
      openCover.position.y = 0.028;
      cradle.add(openCover);

      for (var psi = -1; psi <= 1; psi += 2) {
        var pBlock = enableShadowProps(
          new THREE.Mesh(createBeveledSlabGeometry(0.265, 0.36, 0.042, 0.008, 0.003, 0.5, 0.5), mats.parchment),
          true,
          true
        );
        pBlock.position.set(psi * 0.136, 0.045, 0);
        cradle.add(pBlock);

        var pageGeo = new THREE.PlaneGeometry(0.265, 0.358, 16, 8);
        pageGeo.rotateX(-Math.PI * 0.5);
        var pgP = pageGeo.attributes.position;
        for (var pvi = 0; pvi < pgP.count; pvi++) {
          var lx = pgP.getX(pvi);
          // 綴じ目 (内側) から中央へふっくらS字に盛り上がるリアルな開本カーブ
          var spineT = (psi < 0) ? ((0.1325 - lx) / 0.265) : ((lx + 0.1325) / 0.265); // 0=綴じ目 .. 1=小口端
          var archY = Math.sin(spineT * Math.PI) * 0.028 - (1.0 - spineT) * 0.014;
          pgP.setY(pvi, archY);
        }
        pageGeo.computeVertexNormals();
        var pageMesh = enableShadowProps(new THREE.Mesh(pageGeo, mats.illuminatedPage), true, true);
        pageMesh.position.set(psi * 0.136, 0.092, 0);
        if (psi > 0) pageMesh.rotation.y = Math.PI; // 右ページは異なる天体軌道位相に見せる
        cradle.add(pageMesh);
      }

      // 前へ垂れる深紅と金の栞紐2本
      var rib1 = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.01, 0.075, 0.17),
        new THREE.Vector3(-0.03, 0.03, 0.24),
        new THREE.Vector3(-0.05, -0.07, 0.27)
      ]);
      var rib2 = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.015, 0.075, 0.17),
        new THREE.Vector3(0.04, 0.02, 0.25),
        new THREE.Vector3(0.06, -0.09, 0.28)
      ]);
      cradle.add(enableShadowProps(new THREE.Mesh(new THREE.TubeGeometry(rib1, 12, 0.007, 6, false), mats.crimsonRunner), true, true));
      cradle.add(enableShadowProps(new THREE.Mesh(new THREE.TubeGeometry(rib2, 12, 0.006, 6, false), mats.burnishedBrass), true, true));

      tableGroup.add(lecGrp);

      // 2) 蛇紋岩の重厚な乳鉢（外径 0.34m, 高さ 0.21m, 4箇所の注ぎ口耳突起付き）＋ 斜めに突き立った真鍮乳棒（長さ 0.32m）
      var morGrp = new THREE.Group();
      morGrp.position.set(3.04, 0.0, -1.36);
      morGrp.add(makeContactAODisc(0.22, 0.22, 0.004, 0.85));

      var mortarPts = [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.135, 0.0),
        new THREE.Vector2(0.125, 0.04),
        new THREE.Vector2(0.168, 0.15),
        new THREE.Vector2(0.174, 0.205),
        new THREE.Vector2(0.136, 0.210),
        new THREE.Vector2(0.118, 0.14),
        new THREE.Vector2(0.078, 0.065),
        new THREE.Vector2(0.0, 0.055)
      ];
      var morMat = mats.serpentineMarble.clone();
      morMat.side = THREE.DoubleSide;
      morGrp.add(enableShadowProps(new THREE.Mesh(new THREE.LatheGeometry(mortarPts, 32), morMat), true, true));

      // 4箇所の彫刻耳突起ラグ
      var lugGeo = createBeveledSlabGeometry(0.068, 0.058, 0.075, 0.014, 0.008, 0.2, 0.2);
      for (var lgi = 0; lgi < 4; lgi++) {
        var lgAng = (lgi / 4) * Math.PI * 2.0 + 0.35;
        var lug = enableShadowProps(new THREE.Mesh(lugGeo, mats.serpentineMarble), true, true);
        lug.position.set(Math.cos(lgAng) * 0.165, 0.13, Math.sin(lgAng) * 0.165);
        lug.rotation.y = -lgAng;
        morGrp.add(lug);
      }

      // 斜めに突き立った真鍮乳棒 (長さ 0.32m)
      var pestlePts = [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.036, 0.025),
        new THREE.Vector2(0.034, 0.08),
        new THREE.Vector2(0.019, 0.19),
        new THREE.Vector2(0.026, 0.29),
        new THREE.Vector2(0.020, 0.32),
        new THREE.Vector2(0.0, 0.32)
      ];
      var pestle = enableShadowProps(new THREE.Mesh(new THREE.LatheGeometry(pestlePts, 20), mats.burnishedBrass), true, true);
      pestle.position.set(-0.02, 0.06, 0.01);
      pestle.rotation.z = -0.46;
      pestle.rotation.x = 0.22;
      morGrp.add(pestle);

      tableGroup.add(morGrp);
    })();

    // ----- ゾーン1：中央・深紅金襴敷布（前垂れドレープ付き、上面 y=+0.018m）＋ 水磨き黒粘板岩プレート -----
    var runnerW = 3.45;
    var runnerD = 4.96;
    var runnerTop = enableShadowProps(
      new THREE.Mesh(createBeveledSlabGeometry(runnerW, runnerD, 0.018, 0.08, 0.008, 1.0, 1.0), mats.crimsonRunner),
      true,
      true
    );
    runnerTop.position.set(0, -0.008, 0.02); // 上面 y = +0.018m
    tableGroup.add(runnerTop);

    var drapeGeo = new THREE.PlaneGeometry(runnerW, 0.54, 44, 14);
    var dPos = drapeGeo.attributes.position;
    var dUv = drapeGeo.attributes.uv;
    for (var di = 0; di < dPos.count; di++) {
      var ux = dUv.getX(di);
      var vy2 = dUv.getY(di);
      var down = 1.0 - vy2;
      var xVal = (ux - 0.5) * runnerW;
      var pleat = Math.sin(ux * Math.PI * 11.0) * 0.026 * Math.pow(down, 0.85);
      var yWorld, zWorld;
      if (down < 0.16) {
        var bendA = (down / 0.16) * (Math.PI * 0.5);
        yWorld = 0.016 - (1.0 - Math.cos(bendA)) * 0.065;
        zWorld = 2.46 + Math.sin(bendA) * 0.085;
      } else {
        var hangT = (down - 0.16) / 0.84;
        yWorld = -0.049 - hangT * 0.41 + Math.cos(ux * Math.PI * 11.0) * 0.010 * hangT;
        zWorld = 2.545 + pleat + Math.sin(hangT * Math.PI) * 0.014;
      }
      dPos.setXYZ(di, xVal, yWorld, zWorld);
      dUv.setXY(di, ux, 0.025 + vy2 * 0.12);
    }
    drapeGeo.computeVertexNormals();
    var drapeMat = mats.crimsonRunner.clone();
    drapeMat.side = THREE.DoubleSide;
    tableGroup.add(enableShadowProps(new THREE.Mesh(drapeGeo, drapeMat), true, true));

    // 前垂れ裾の金フリンジ房15個（専用 burnishedBrassInst + 全インスタンス setColorAt）
    var tasselCount = 15;
    var tasselInst = enableShadowProps(
      new THREE.InstancedMesh(new THREE.ConeGeometry(0.022, 0.085, 10), mats.burnishedBrassInst, tasselCount),
      true,
      true
    );
    for (var tsi = 0; tsi < tasselCount; tsi++) {
      var tu = (tsi + 0.5) / tasselCount;
      var tx2 = (tu - 0.5) * (runnerW - 0.14);
      var tz2 = 2.545 + Math.sin(tu * Math.PI * 11.0) * 0.024;
      setInstanceTransform(tasselInst, tsi, new THREE.Vector3(tx2, -0.49, tz2), new THREE.Euler(Math.PI, 0, 0), new THREE.Vector3(1, 1, 1));
      var tGold = 0.85 + (tsi % 3) * 0.09;
      tasselInst.setColorAt(tsi, new THREE.Color().setRGB(tGold, tGold * 0.94, tGold * 0.82));
    }
    tasselInst.instanceMatrix.needsUpdate = true;
    if (tasselInst.instanceColor) tasselInst.instanceColor.needsUpdate = true;
    tableGroup.add(tasselInst);

    // 水磨き黒粘板岩の水平基準プレート（ランナー上面 +0.018m の直上 y = 0.021m に Contact AO 配置）
    var slatePlateGroup = new THREE.Group();
    slatePlateGroup.position.set(0, 0.0, 0.12);
    slatePlateGroup.add(makeContactAODisc(1.34, 0.94, 0.021, 0.86));

    var slateSlab = enableShadowProps(
      new THREE.Mesh(createBeveledSlabGeometry(2.35, 1.55, 0.052, 0.12, 0.016, 1.0, 0.7), mats.honedSlate),
      true,
      true
    );
    slateSlab.position.y = 0.022;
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
      sFoot.position.set(screwCoords[sfi][0], 0.018, screwCoords[sfi][1]);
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

    // ----- ゾーン2：手前・控え玉置き場（上面 y=0.214m、深さ0.050mのスエード凹座底 y=0.164m で玉底面 y=0.165m と完全密着） -----
    var trayGroup = new THREE.Group();
    trayGroup.position.set(0, 0.0, 1.68);
    trayGroup.add(makeContactAODisc(2.54, 0.66, 0.021, 0.88));

    var traySlotXs = [-1.75, -1.05, -0.35, 0.35, 1.05, 1.75];
    var socketHoleRadius = 0.245;
    var trayHoles = [];
    for (var hi = 0; hi < traySlotXs.length; hi++) {
      var hPath = new THREE.Path();
      hPath.absarc(traySlotXs[hi], 0.0, socketHoleRadius, 0, Math.PI * 2.0, true);
      trayHoles.push(hPath);
    }

    var trayFrameGeo = createBeveledSlabGeometry(4.65, 0.96, 0.174, 0.16, 0.022, 1.6, 0.4, trayHoles);
    var trayBody = enableShadowProps(new THREE.Mesh(trayFrameGeo, mats.ebonizedOak), true, true);
    trayBody.position.y = 0.018; // 上面 y = 0.018 + 0.174 + 0.022 = 0.214m
    trayGroup.add(trayBody);

    var trayBottom = enableShadowProps(
      new THREE.Mesh(createBeveledSlabGeometry(4.58, 0.90, 0.025, 0.14, 0.008, 1.5, 0.35), mats.ebonizedOak),
      true,
      true
    );
    trayBottom.position.y = 0.018;
    trayGroup.add(trayBottom);

    for (var thi = -1; thi <= 1; thi += 2) {
      var hCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(thi * 2.31, 0.128, -0.22),
        new THREE.Vector3(thi * 2.47, 0.150, -0.14),
        new THREE.Vector3(thi * 2.47, 0.150, 0.14),
        new THREE.Vector3(thi * 2.31, 0.128, 0.22)
      ]);
      trayGroup.add(enableShadowProps(new THREE.Mesh(new THREE.TubeGeometry(hCurve, 16, 0.024, 10, false), mats.forgedIron), true, true));
    }

    // 玉 (r=0.225, 中心 y=0.39 -> 底面 y=0.165) の曲率にぴたりと沿う深さ 0.050m のスエード球面座 (底 y=0.164m, 開口 y=0.214m)
    var suedeCupPts = [];
    for (var sci = 0; sci <= 14; sci++) {
      var st = sci / 14;
      var angS = st * Math.PI * 0.5;
      suedeCupPts.push(new THREE.Vector2(Math.sin(angS) * 0.244, -Math.cos(angS) * 0.050));
    }
    var suedeCupGeo = new THREE.LatheGeometry(suedeCupPts, 32);
    var suedeCupMat = mats.darkSuede.clone();
    suedeCupMat.side = THREE.DoubleSide;

    var bezelPts = [
      new THREE.Vector2(0.228, -0.010),
      new THREE.Vector2(0.246, 0.014),
      new THREE.Vector2(0.276, 0.016),
      new THREE.Vector2(0.284, 0.0),
      new THREE.Vector2(0.246, -0.014)
    ];
    var bezelGeo = new THREE.LatheGeometry(bezelPts, 32);

    var traySocketPositions = [];
    for (var si = 0; si < traySlotXs.length; si++) {
      var sx = traySlotXs[si];
      var cupMesh = enableShadowProps(new THREE.Mesh(suedeCupGeo, suedeCupMat), false, true);
      cupMesh.position.set(sx, 0.214, 0);
      trayGroup.add(cupMesh);

      var bezelMesh = enableShadowProps(new THREE.Mesh(bezelGeo, mats.patinatedBronze), true, true);
      bezelMesh.position.set(sx, 0.215, 0);
      trayGroup.add(bezelMesh);

      traySocketPositions.push(new THREE.Vector3(sx, 0.39, 1.68));
    }
    scene.add(trayGroup);

    // =========================================================================
    // 奥の18枠「けんじゃの石の棚」：タフティング背板・真鍮飾り鋲36個・小柱16本・小アーチ幕板18枠・1.35倍大型石座
    // =========================================================================
    var shelfGroup = new THREE.Group();
    shelfGroup.position.set(0, 0.0, -2.12);

    var shelfRows = [
      { y: 0.42, z: 0.12, xs: [-2.12, -1.24, 1.24, 2.12] },
      { y: 1.16, z: 0.04, xs: [-2.36, -1.68, -1.00, 1.00, 1.68, 2.36] },
      { y: 1.90, z: -0.04, xs: [-2.54, -1.96, -1.38, -0.80, 0.80, 1.38, 1.96, 2.54] }
    ];

    // 両翼計36個のタフティング真鍮飾り鋲 (片翼 6列 × 3行 = 18個、burnishedBrassInst + setColorAt)
    var curioStudInst = enableShadowProps(
      new THREE.InstancedMesh(new THREE.SphereGeometry(0.017, 10, 8), mats.burnishedBrassInst, 36),
      true,
      true
    );
    var studIdx = 0;

    function buildCurioCabinetWing(wingSign) {
      var cx = wingSign * 1.68;
      var wGrp = new THREE.Group();
      wGrp.position.set(cx, 0, 0);

      wGrp.add(makeContactAODisc(1.46, 0.56, 0.021, 0.88));

      // 奥行を拡大した黒檀台座プリンス
      var plinth = enableShadowProps(
        new THREE.Mesh(createBeveledSlabGeometry(2.46, 0.68, 0.10, 0.08, 0.018, 1.2, 0.45), mats.ebonizedOak),
        true,
        true
      );
      plinth.position.set(0, 0.0, -0.11);
      wGrp.add(plinth);

      // 粘板岩背板 (z = -0.38) ＋ ダイヤモンド・タフティング深紅ビロード背板 (z = -0.32, 2.22 × 0.045 × 2.18m)
      var backSlate = enableShadowProps(
        new THREE.Mesh(createBeveledSlabGeometry(2.38, 0.09, 2.34, 0.08, 0.016, 1.0, 1.0), mats.honedSlate),
        true,
        true
      );
      backSlate.position.set(0, 0.08, -0.38);
      wGrp.add(backSlate);

      var alcoveVelvetPanel = enableShadowProps(
        new THREE.Mesh(createBeveledSlabGeometry(2.22, 0.045, 2.18, 0.06, 0.008, 1.0, 1.0), mats.velvetCushion),
        false,
        true
      );
      alcoveVelvetPanel.position.set(0, 0.16, -0.32); // 前面 z ≈ -0.2895m
      wGrp.add(alcoveVelvetPanel);

      // タフティング菱形交点のアンティーク真鍮飾り鋲 18個（片翼 6列 × 3行）
      var studRowYs = [0.68, 1.42, 2.13];
      for (var sry = 0; sry < 3; sry++) {
        for (var scx2 = 0; scx2 < 6; scx2++) {
          var studLocalX = -0.88 + (scx2 / 5) * 1.76;
          setInstanceTransform(
            curioStudInst,
            studIdx,
            new THREE.Vector3(cx + studLocalX, studRowYs[sry], -0.286),
            null,
            new THREE.Vector3(1.0, 1.0, 0.65)
          );
          var patS = 0.72 + seededUnit(studIdx * 13 + 7, 1) * 0.34;
          curioStudInst.setColorAt(studIdx, new THREE.Color().setRGB(patS, patS * 0.94, patS * 0.80));
          studIdx++;
        }
      }

      // 棚板＆冠板直下の棚下アンビエント遮蔽グラデーション帯 3段（奥まった影溜まりを作る）
      var shadowBandYs = [0.94, 1.68, 2.26];
      for (var sbi = 0; sbi < 3; sbi++) {
        var shGeo = new THREE.PlaneGeometry(2.20, 0.21);
        var shBand = new THREE.Mesh(shGeo, mats.shelfLinearAO);
        shBand.position.set(0, shadowBandYs[sbi], -0.287);
        shBand.renderOrder = 1;
        wGrp.add(shBand);
      }

      // 左右側板（奥行 0.52m: z = -0.40 .. +0.12）
      var sidePanelGeo = createBeveledSlabGeometry(0.11, 0.52, 2.28, 0.04, 0.014, 0.35, 1.1);
      var sideOuter = enableShadowProps(new THREE.Mesh(sidePanelGeo, mats.agedOakTiled), true, true);
      sideOuter.position.set(wingSign * 1.18, 0.08, -0.14);
      var sideInner = enableShadowProps(new THREE.Mesh(sidePanelGeo, mats.agedOakTiled), true, true);
      sideInner.position.set(-wingSign * 1.10, 0.08, -0.14);
      wGrp.add(sideOuter, sideInner);

      // アーチ型上部モールディング冠板（奥行 0.56m で深い側板を覆う）
      var crownArchShape = new THREE.Shape();
      crownArchShape.moveTo(-1.28, 0.0);
      crownArchShape.lineTo(1.28, 0.0);
      crownArchShape.lineTo(1.28, 0.15);
      for (var cai2 = 0; cai2 <= 18; cai2++) {
        var ct = cai2 / 18;
        crownArchShape.lineTo(1.24 - ct * 2.48, 0.15 + Math.sin(ct * Math.PI) * 0.24);
      }
      crownArchShape.lineTo(-1.28, 0.15);
      crownArchShape.closePath();
      var crownGeo = new THREE.ExtrudeGeometry(crownArchShape, {
        depth: 0.54,
        bevelEnabled: true,
        bevelSegments: 3,
        steps: 1,
        bevelSize: 0.02,
        bevelThickness: 0.02
      });
      crownGeo.translate(0, 0, -0.27);
      applyNormalizedBoxUVs(crownGeo, 1.2, 0.4);
      var crownMesh = enableShadowProps(new THREE.Mesh(crownGeo, mats.agedOakTiled), true, true);
      crownMesh.position.set(0.04 * wingSign, 2.34, -0.13);
      wGrp.add(crownMesh);

      var finial = enableShadowProps(
        new THREE.Mesh(new THREE.OctahedronGeometry(0.082, 1), mats.patinatedBronze),
        true,
        true
      );
      finial.scale.set(0.82, 1.5, 0.82);
      finial.position.set(0.04 * wingSign, 2.79, -0.13);
      wGrp.add(finial);

      shelfGroup.add(wGrp);
    }

    buildCurioCabinetWing(-1);
    buildCurioCabinetWing(1);
    curioStudInst.instanceMatrix.needsUpdate = true;
    if (curioStudInst.instanceColor) curioStudInst.instanceColor.needsUpdate = true;
    shelfGroup.add(curioStudInst);

    // 3段の深い棚板 (奥行 0.54m) ＋ S字スクロール鍛鉄ブラケット ＋ 鍛鉄隅金具
    var cornerStrapShelfGeo = createBeveledSlabGeometry(0.09, 0.15, 0.095, 0.012, 0.006, 0.2, 0.2);
    for (var sri = 0; sri < shelfRows.length; sri++) {
      var sr = shelfRows[sri];
      var wingW = sri === 0 ? 1.98 : (sri === 1 ? 2.28 : 2.58);
      var wingCenter = 1.68;

      for (var wSide = -1; wSide <= 1; wSide += 2) {
        var plank = enableShadowProps(
          new THREE.Mesh(createBeveledSlabGeometry(wingW, 0.54, 0.082, 0.06, 0.016, 1.1, 0.4), mats.agedOakTiled),
          true,
          true
        );
        plank.position.set(wSide * wingCenter, sr.y - 0.10, sr.z - 0.06);
        shelfGroup.add(plank);

        var sBrCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(wSide * wingCenter, sr.y - 0.34, -0.28),
          new THREE.Vector3(wSide * wingCenter, sr.y - 0.22, -0.09),
          new THREE.Vector3(wSide * wingCenter, sr.y - 0.12, sr.z + 0.12)
        ]);
        shelfGroup.add(enableShadowProps(
          new THREE.Mesh(new THREE.TubeGeometry(sBrCurve, 14, 0.024, 8, false), mats.forgedIron),
          true,
          true
        ));

        if (sri === 0 || sri === 2) {
          for (var eSign = -1; eSign <= 1; eSign += 2) {
            var cStrap = enableShadowProps(new THREE.Mesh(cornerStrapShelfGeo, mats.forgedIron), true, true);
            cStrap.position.set(wSide * wingCenter + eSign * (wingW * 0.5 - 0.05), sr.y - 0.102, sr.z + 0.15);
            shelfGroup.add(cStrap);
          }
        }
      }
    }

    // 黒檀挽物スピンドル縦仕切り小柱（両翼合計 16本：下段3×2 + 中段2×2 + 上段3×2、真鍮リング節付き）
    var spindlePts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.040, 0.0),
      new THREE.Vector2(0.036, 0.06),
      new THREE.Vector2(0.024, 0.14),
      new THREE.Vector2(0.042, 0.31),
      new THREE.Vector2(0.024, 0.48),
      new THREE.Vector2(0.036, 0.56),
      new THREE.Vector2(0.040, 0.62),
      new THREE.Vector2(0.0, 0.62)
    ];
    var spindleGeo = new THREE.LatheGeometry(spindlePts, 18);
    var spindleCollarGeo = new THREE.TorusGeometry(0.043, 0.008, 8, 18);
    spindleCollarGeo.rotateX(Math.PI * 0.5);

    var dividerTiers = [
      { yBot: 0.415, hScale: 1.03, z: 0.12, absXs: [0.80, 1.68, 2.56] },
      { yBot: 1.155, hScale: 1.03, z: 0.04, absXs: [1.34, 2.02] },
      { yBot: 1.895, hScale: 0.74, z: -0.04, absXs: [1.09, 1.67, 2.25] }
    ];
    for (var dti = 0; dti < dividerTiers.length; dti++) {
      var dt = dividerTiers[dti];
      for (var dSide = -1; dSide <= 1; dSide += 2) {
        for (var dxi = 0; dxi < dt.absXs.length; dxi++) {
          var spGrp = new THREE.Group();
          spGrp.position.set(dSide * dt.absXs[dxi], dt.yBot, dt.z + 0.06);
          var spMesh = enableShadowProps(new THREE.Mesh(spindleGeo, mats.ebonizedOak), true, true);
          spMesh.scale.y = dt.hScale;
          var spRing = enableShadowProps(new THREE.Mesh(spindleCollarGeo, mats.burnishedBrass), true, true);
          spRing.position.y = 0.31 * dt.hScale;
          spGrp.add(spMesh, spRing);
          shelfGroup.add(spGrp);
        }
      }
    }

    // 18枠それぞれの上部を縁取る透かし彫りゴシック小アーチ幕板（スパンドレル飾り梁、厚さ 0.045m, 垂れ高さ 0.13m）
    function createGothicValanceGeo(spanW) {
      var hw = spanW * 0.5;
      var dropH = 0.135;
      var vs = new THREE.Shape();
      vs.moveTo(-hw, 0.0);
      vs.lineTo(-hw, -dropH);
      vs.lineTo(-hw + 0.045, -dropH);
      // 三葉ゴシック調の尖頭小アーチ輪郭
      for (var vi3 = 0; vi3 <= 16; vi3++) {
        var ft = vi3 / 16;
        var angV = Math.PI * (1.0 - ft);
        var archX = Math.cos(angV) * (hw - 0.045);
        var archY = -dropH + Math.pow(Math.sin(angV), 0.78) * 0.105;
        vs.lineTo(archX, archY);
      }
      vs.lineTo(hw, -dropH);
      vs.lineTo(hw, 0.0);
      vs.closePath();

      var vg = new THREE.ExtrudeGeometry(vs, {
        depth: 0.045,
        bevelEnabled: true,
        bevelSegments: 2,
        steps: 1,
        bevelSize: 0.006,
        bevelThickness: 0.006
      });
      vg.translate(0, 0, -0.0225);
      return applyNormalizedBoxUVs(vg, 0.5, 0.2);
    }

    var valanceGeos = [
      createGothicValanceGeo(0.84),
      createGothicValanceGeo(0.64),
      createGothicValanceGeo(0.55)
    ];
    var valanceTopYs = [1.045, 1.785, 2.355];

    // 約1.35倍に大型化・高密度化した3段別石座ジオメトリ
    // 下段4枠：直径 0.42m (r=0.21m)・高さ 0.125m の彫刻台座付き水磨き黒粘板岩チャリス皿＋鍛鉄カラーリング＋真鍮4本爪
    var tier1SlatePts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.185, 0.0),
      new THREE.Vector2(0.135, 0.035),
      new THREE.Vector2(0.210, 0.088),
      new THREE.Vector2(0.195, 0.125),
      new THREE.Vector2(0.145, 0.122),
      new THREE.Vector2(0.095, 0.072),
      new THREE.Vector2(0.0, 0.062)
    ];
    var tier1SlateDishGeo = new THREE.LatheGeometry(tier1SlatePts, 32);
    var tier1IronCollarGeo = new THREE.TorusGeometry(0.198, 0.018, 10, 28);
    tier1IronCollarGeo.rotateX(Math.PI * 0.5);
    var tier1BrassClawGeo = createBeveledSlabGeometry(0.028, 0.045, 0.052, 0.006, 0.004, 0.2, 0.2);

    // 中段6枠：直径 0.38m (r=0.19m)・高さ 0.23m の古色青銅八角台座＋太さ r=0.021m の獣爪クラウン4本＋蛇紋岩受け座
    var tier2CrownBasePts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.190, 0.0),
      new THREE.Vector2(0.175, 0.032),
      new THREE.Vector2(0.125, 0.062),
      new THREE.Vector2(0.165, 0.125),
      new THREE.Vector2(0.115, 0.132),
      new THREE.Vector2(0.0, 0.098)
    ];
    var tier2CrownBaseGeo = new THREE.LatheGeometry(tier2CrownBasePts, 8);
    var tier2SerpPadGeo = new THREE.CylinderGeometry(0.105, 0.115, 0.028, 20);

    // 上段8枠：直径 0.40m (r=0.20m)・厚さ 0.072m の8弁ゴシック透かし彫り青銅ベゼル台座＋盛り上がったタフティング深紅クッション (r=0.145m)
    var gothicBezelShape = new THREE.Shape();
    for (var gbi = 0; gbi <= 48; gbi++) {
      var ga = (gbi / 48) * Math.PI * 2.0;
      var gr = 0.198 + 0.022 * Math.cos(ga * 8.0);
      if (gbi === 0) gothicBezelShape.moveTo(Math.cos(ga) * gr, Math.sin(ga) * gr);
      else gothicBezelShape.lineTo(Math.cos(ga) * gr, Math.sin(ga) * gr);
    }
    var bezelHole = new THREE.Path();
    bezelHole.absarc(0, 0, 0.138, 0, Math.PI * 2.0, true);
    gothicBezelShape.holes.push(bezelHole);
    var tier3BezelGeo = new THREE.ExtrudeGeometry(gothicBezelShape, {
      depth: 0.056,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.010,
      bevelThickness: 0.010
    });
    tier3BezelGeo.rotateX(-Math.PI * 0.5);
    applyNormalizedBoxUVs(tier3BezelGeo, 0.55, 0.55);
    var tier3VelvetPadGeo = new THREE.SphereGeometry(0.145, 24, 14);

    var shelfSlotWorldPositions = [];
    for (var r = 0; r < shelfRows.length; r++) {
      var row = shelfRows[r];
      for (var c = 0; c < row.xs.length; c++) {
        var sx2 = row.xs[c];

        // スロット上部のゴシック小アーチ幕板
        var valMesh = enableShadowProps(new THREE.Mesh(valanceGeos[r], mats.agedOakTiled), true, true);
        valMesh.position.set(sx2, valanceTopYs[r], row.z + 0.09);
        shelfGroup.add(valMesh);

        var mountGrp = new THREE.Group();
        mountGrp.position.set(sx2, row.y, row.z);
        var slotSeed = r * 17 + c * 31 + 5;
        mountGrp.rotation.y = (seededUnit(slotSeed, 1) - 0.5) * 0.36;

        if (r === 0) {
          var dish = enableShadowProps(new THREE.Mesh(tier1SlateDishGeo, mats.honedSlate), true, true);
          var ironRim = enableShadowProps(new THREE.Mesh(tier1IronCollarGeo, mats.forgedIron), true, true);
          ironRim.position.y = 0.092;
          mountGrp.add(dish, ironRim);
          for (var bcl = 0; bcl < 4; bcl++) {
            var bAng = (bcl / 4) * Math.PI * 2.0;
            var bClaw = enableShadowProps(new THREE.Mesh(tier1BrassClawGeo, mats.burnishedBrass), true, true);
            bClaw.position.set(Math.cos(bAng) * 0.195, 0.095, Math.sin(bAng) * 0.195);
            bClaw.rotation.y = -bAng;
            mountGrp.add(bClaw);
          }
        } else if (r === 1) {
          var cBase = enableShadowProps(new THREE.Mesh(tier2CrownBaseGeo, mats.patinatedBronze), true, true);
          var sPad = enableShadowProps(new THREE.Mesh(tier2SerpPadGeo, mats.serpentineMarble), true, true);
          sPad.position.y = 0.118;
          mountGrp.add(cBase, sPad);
          for (var cl = 0; cl < 4; cl++) {
            var clAng = (cl / 4) * Math.PI * 2.0 + Math.PI * 0.25;
            var clawCurve = new THREE.CatmullRomCurve3([
              new THREE.Vector3(Math.cos(clAng) * 0.135, 0.085, Math.sin(clAng) * 0.135),
              new THREE.Vector3(Math.cos(clAng) * 0.192, 0.165, Math.sin(clAng) * 0.192),
              new THREE.Vector3(Math.cos(clAng) * 0.156, 0.232, Math.sin(clAng) * 0.156)
            ]);
            mountGrp.add(enableShadowProps(
              new THREE.Mesh(new THREE.TubeGeometry(clawCurve, 14, 0.021, 8, false), mats.patinatedBronze),
              true,
              true
            ));
          }
        } else {
          var bezel = enableShadowProps(new THREE.Mesh(tier3BezelGeo, mats.patinatedBronze), true, true);
          bezel.position.y = 0.012;
          var vPad = enableShadowProps(new THREE.Mesh(tier3VelvetPadGeo, mats.velvetCushion), false, true);
          vPad.scale.set(1.0, 0.42, 1.0);
          vPad.position.y = 0.052;
          mountGrp.add(bezel, vPad);
        }

        shelfGroup.add(mountGrp);
        // 18枠の順序（下段4→中段6→上段8）完全維持、大型化石座上面に密着する y = row.y + 0.25
        shelfSlotWorldPositions.push(new THREE.Vector3(sx2, row.y + 0.25, -2.12 + row.z));
      }
    }
    scene.add(shelfGroup);

    // =========================================================================
    // 天びん：多素材工芸化（獣脚青銅台座・黒檀挽物支柱・透かしランセット枠・酸化暗色皿内面）
    // =========================================================================
    var scaleRoot = new THREE.Group();
    scaleRoot.position.set(0, 0.0, 0.12);
    scene.add(scaleRoot);

    var scaleContactAO = makeContactAODisc(0.96, 0.80, 0.092, 0.86);
    scaleRoot.add(scaleContactAO);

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
      bFoot.position.y = 0.088;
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
    scaleRoot.add(enableShadowProps(new THREE.Mesh(new THREE.LatheGeometry(baseProfile, 40), mats.patinatedBronze), true, true));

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
    crystalSeatGroup.add(enableShadowProps(new THREE.Mesh(new THREE.LatheGeometry(chaliceProfile, 36), mats.forgedIron), true, true));

    for (var pri = 0; pri < 3; pri++) {
      var pAng = (pri / 3) * Math.PI * 2.0 + Math.PI * 0.5;
      var prongCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(Math.cos(pAng) * 0.23, 0.05, Math.sin(pAng) * 0.23),
        new THREE.Vector3(Math.cos(pAng) * 0.34, 0.22, Math.sin(pAng) * 0.34),
        new THREE.Vector3(Math.cos(pAng) * 0.24, 0.42, Math.sin(pAng) * 0.24)
      ]);
      crystalSeatGroup.add(enableShadowProps(
        new THREE.Mesh(new THREE.TubeGeometry(prongCurve, 18, 0.021, 10, false), mats.patinatedBronze),
        true,
        true
      ));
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

    var stage3ArmillaryGroup = new THREE.Group();
    var armRing1 = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.024, 14, 48), mats.burnishedBrass), true, true);
    var armRing2 = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.019, 12, 44), mats.forgedIron), true, true);
    armRing2.rotation.y = Math.PI * 0.35;
    stage3ArmillaryGroup.add(armRing1, armRing2);
    stage3ArmillaryGroup.visible = false;
    scaleRoot.add(stage3ArmillaryGroup);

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
    fulcrumGroup.add(enableShadowProps(new THREE.Mesh(lancetGeo, mats.patinatedBronze), true, true));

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

    function buildPanVisual(panRadius, panDepth) {
      var g = new THREE.Group();

      var outerPts = [];
      var segs = 18;
      for (var i = 0; i <= segs; i++) {
        var t = i / segs;
        outerPts.push(new THREE.Vector2(t * panRadius, -panDepth * (1.0 - t * t)));
      }
      outerPts.push(new THREE.Vector2(panRadius + 0.048, 0.034));
      outerPts.push(new THREE.Vector2(panRadius + 0.018, 0.052));
      outerPts.push(new THREE.Vector2(panRadius - 0.032, 0.042));
      outerPts.push(new THREE.Vector2(panRadius - 0.042, 0.015));
      g.add(enableShadowProps(new THREE.Mesh(new THREE.LatheGeometry(outerPts, 48), mats.burnishedBrass), true, true));

      var innerPts = [];
      for (var j = 0; j <= segs; j++) {
        var t2 = j / segs;
        innerPts.push(new THREE.Vector2(t2 * (panRadius - 0.036), -panDepth * (1.0 - t2 * t2) + 0.024));
      }
      var innerLinerMat = mats.oxidizedPanInner.clone();
      innerLinerMat.side = THREE.DoubleSide;
      g.add(enableShadowProps(new THREE.Mesh(new THREE.LatheGeometry(innerPts, 48), innerLinerMat), false, true));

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
      g.add(enableShadowProps(new THREE.Mesh(new THREE.TubeGeometry(sHookCurve, 16, 0.014, 8, false), mats.forgedIron), true, true));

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
          var rot = new THREE.Euler(0.22 * (1 - frac), ang + (lk % 2) * (Math.PI * 0.5), 0);
          setInstanceTransform(chainInst, liIdx, new THREE.Vector3(bx * (1.0 - frac), 0.045 + frac * 1.08, bz * (1.0 - frac)), rot, new THREE.Vector3(1, 1.32, 1));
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
    var currentPanDepth = 0.13;
    var currentHangHeight = 1.18;

    function rebuildScaleForStage(stageIndex) {
      while (beamVisualHolder.children.length > 0) beamVisualHolder.remove(beamVisualHolder.children[0]);
      while (panLeftGroup.children.length > 0) panLeftGroup.remove(panLeftGroup.children[0]);
      while (panRightGroup.children.length > 0) panRightGroup.remove(panRightGroup.children[0]);

      var armSpan, panR, panD, pillarScaleY, fulcrumY;
      if (stageIndex === 0) {
        armSpan = 1.54; panR = 0.58; panD = 0.13; pillarScaleY = 0.90; fulcrumY = 2.42;
        ironOuterPedestal.visible = false;
        stage3ArmillaryGroup.visible = false;
        scaleContactAO.scale.set(0.95, 1, 0.95);
      } else if (stageIndex === 1) {
        armSpan = 1.98; panR = 0.72; panD = 0.17; pillarScaleY = 1.04; fulcrumY = 2.74;
        ironOuterPedestal.visible = true;
        stage3ArmillaryGroup.visible = false;
        scaleContactAO.scale.set(1.20, 1, 1.20);
      } else {
        armSpan = 2.22; panR = 0.78; panD = 0.19; pillarScaleY = 1.10; fulcrumY = 2.88;
        ironOuterPedestal.visible = true;
        stage3ArmillaryGroup.visible = true;
        stage3ArmillaryGroup.position.set(0, fulcrumY, -0.02);
        scaleContactAO.scale.set(1.28, 1, 1.28);
      }

      currentVisualArmSpan = armSpan;
      currentPanRadius = panR;
      currentPanDepth = panD;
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
      beamVisualHolder.add(enableShadowProps(
        new THREE.Mesh(new THREE.TubeGeometry(beamCurve, 48, 0.044 + stageIndex * 0.007, 16, false), mats.burnishedBrass),
        true,
        true
      ));

      for (var bci = -1; bci <= 1; bci += 2) {
        var bCollar = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.016, 10, 20), mats.patinatedBronze), true, true);
        bCollar.rotation.y = Math.PI * 0.5;
        bCollar.position.set(bci * armSpan * 0.52, archLift * 0.96, 0);
        beamVisualHolder.add(bCollar);
      }

      var lowerCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-armSpan * 0.88, -0.02, 0),
        new THREE.Vector3(-armSpan * 0.36, -0.13 - stageIndex * 0.02, 0),
        new THREE.Vector3(0, -0.03, 0),
        new THREE.Vector3(armSpan * 0.36, -0.13 - stageIndex * 0.02, 0),
        new THREE.Vector3(armSpan * 0.88, -0.02, 0)
      ]);
      beamVisualHolder.add(enableShadowProps(new THREE.Mesh(new THREE.TubeGeometry(lowerCurve, 36, 0.020, 10, false), mats.forgedIron), true, true));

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

      panLeftGroup.add(buildPanVisual(panR, panD));
      panRightGroup.add(buildPanVisual(panR, panD));

      panLeftGroup.userData.orbHolder = new THREE.Group();
      panRightGroup.userData.orbHolder = new THREE.Group();
      panLeftGroup.add(panLeftGroup.userData.orbHolder);
      panRightGroup.add(panRightGroup.userData.orbHolder);
    }

    rebuildScaleForStage(0);

    // =========================================================================
    // ゾーン3：右脇・タマゴの聖域台座（astroTickInst に専用 burnishedBrassInst + setColorAt 適用）
    // =========================================================================
    var eggAltarGroup = new THREE.Group();
    eggAltarGroup.position.set(3.85, 0.0, -0.68);
    scene.add(eggAltarGroup);

    eggAltarGroup.add(makeContactAODisc(1.06, 1.06, 0.005, 0.88));

    var serpPlinthPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.95, 0.0),
      new THREE.Vector2(0.93, 0.042),
      new THREE.Vector2(0.58, 0.046),
      new THREE.Vector2(0.54, 0.085),
      new THREE.Vector2(0.0, 0.085)
    ];
    eggAltarGroup.add(enableShadowProps(new THREE.Mesh(new THREE.LatheGeometry(serpPlinthPts, 48), mats.serpentineMarble), true, true));

    var astroRing = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.90, 0.013, 10, 64), mats.burnishedBrass), false, true);
    astroRing.rotation.x = Math.PI * 0.5;
    astroRing.position.y = 0.045;
    eggAltarGroup.add(astroRing);

    var astroTickInst = enableShadowProps(
      new THREE.InstancedMesh(createBeveledSlabGeometry(0.024, 0.09, 0.008, 0.004, 0.002, 0.2, 0.2), mats.burnishedBrassInst, 12),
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
      astroTickInst.setColorAt(ati, new THREE.Color().setScalar(0.88 + (ati % 3) * 0.08));
    }
    astroTickInst.instanceMatrix.needsUpdate = true;
    if (astroTickInst.instanceColor) astroTickInst.instanceColor.needsUpdate = true;
    eggAltarGroup.add(astroTickInst);

    var gobletCupPts = [
      new THREE.Vector2(0.0, 0.34),
      new THREE.Vector2(0.22, 0.36),
      new THREE.Vector2(0.48, 0.54),
      new THREE.Vector2(0.66, 0.74),
      new THREE.Vector2(0.56, 0.75),
      new THREE.Vector2(0.38, 0.56),
      new THREE.Vector2(0.0, 0.52)
    ];
    eggAltarGroup.add(enableShadowProps(new THREE.Mesh(new THREE.LatheGeometry(gobletCupPts, 48), mats.patinatedBronze), true, true));

    for (var nli = 0; nli < 3; nli++) {
      var nlAng = (nli / 3) * Math.PI * 2.0 + 0.35;
      var cabCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(Math.cos(nlAng) * 0.48, 0.085, Math.sin(nlAng) * 0.48),
        new THREE.Vector3(Math.cos(nlAng) * 0.54, 0.20, Math.sin(nlAng) * 0.54),
        new THREE.Vector3(Math.cos(nlAng) * 0.32, 0.35, Math.sin(nlAng) * 0.32),
        new THREE.Vector3(Math.cos(nlAng) * 0.44, 0.54, Math.sin(nlAng) * 0.44)
      ]);
      eggAltarGroup.add(enableShadowProps(new THREE.Mesh(new THREE.TubeGeometry(cabCurve, 20, 0.052, 12, false), mats.patinatedBronze), true, true));
    }

    var nestBrassRim = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.63, 0.036, 16, 48), mats.burnishedBrass), true, true);
    nestBrassRim.rotation.x = Math.PI * 0.5;
    nestBrassRim.position.y = 0.745;
    eggAltarGroup.add(nestBrassRim);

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
      var mainLen = 0.24 + (fci % 3) * 0.065;
      var subLen = 0.18 + ((fci + 1) % 2) * 0.04;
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
    // ゾーン4：左脇・鍛金古銅受け皿 (上面 y=+0.032m) ＋ 水盤・砂時計（AO y=0.035m Zファイティング根絶）＋ 真鍮燭台
    // =========================================================================
    var leftUtilityGroup = new THREE.Group();

    var copperTrayBase = enableShadowProps(
      new THREE.Mesh(createBeveledSlabGeometry(1.82, 2.72, 0.022, 0.18, 0.008, 1.0, 1.4), mats.agedCopper),
      true,
      true
    );
    copperTrayBase.position.set(-3.82, 0.002, 0.13); // 上面 y = +0.032m
    leftUtilityGroup.add(copperTrayBase);

    var trayRimHole = makeRoundedRectShape(1.66, 2.56, 0.14);
    var copperRimGeo = createBeveledSlabGeometry(1.84, 2.74, 0.034, 0.18, 0.008, 1.0, 1.4, [trayRimHole]);
    var copperTrayRim = enableShadowProps(new THREE.Mesh(copperRimGeo, mats.agedCopper), true, true);
    copperTrayRim.position.set(-3.82, 0.012, 0.13);
    leftUtilityGroup.add(copperTrayRim);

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
      new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.54, 18, 1, true, -0.45, 1.15), mats.illuminatedPage),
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

    // 水盤 (basinGroup at (-3.88, 0.0, -0.82), AO y = 0.035m)
    var basinGroup = new THREE.Group();
    basinGroup.position.set(-3.88, 0.0, -0.82);
    basinGroup.add(makeContactAODisc(0.76, 0.76, 0.035, 0.85));

    var basinPts = [
      new THREE.Vector2(0.0, 0.032),
      new THREE.Vector2(0.56, 0.032),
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
    basinGroup.add(enableShadowProps(new THREE.Mesh(new THREE.LatheGeometry(basinPts, 48), basinMat), true, true));

    var submergedBed = enableShadowProps(new THREE.Mesh(new THREE.CircleGeometry(0.46, 36), mats.wetStoneBed), false, true);
    submergedBed.rotation.x = -Math.PI * 0.5;
    submergedBed.position.y = 0.075;
    basinGroup.add(submergedBed);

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

    var waterDisc = new THREE.Mesh(new THREE.CircleGeometry(0.595, 48), mats.waterSurface);
    waterDisc.rotation.x = -Math.PI * 0.5;
    waterDisc.position.y = 0.34;
    waterDisc.castShadow = false;
    waterDisc.receiveShadow = true;
    waterDisc.renderOrder = 2;
    basinGroup.add(waterDisc);
    scene.add(basinGroup);

    // 砂時計 (hourglassRoot at (-3.72, 0.0, 1.08), AO y = 0.035m, hourglassFlipPivot.position.y = 0.498m)
    var hourglassRoot = new THREE.Group();
    hourglassRoot.position.set(-3.72, 0.0, 1.08);
    hourglassRoot.add(makeContactAODisc(0.44, 0.44, 0.035, 0.85));

    var hourglassFlipPivot = new THREE.Group();
    hourglassFlipPivot.position.y = 0.498; // 下部六角キャップ底面 (-0.464m) が古銅トレイ上面 (+0.032m) の直上 +0.034m に正確接地
    hourglassRoot.add(hourglassFlipPivot);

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

    // 真鍮燭台 (x = -4.55, y = 0.0, z = 0.18, AO y = 0.035m on copper tray / oak edge)
    var candlestickGroup = new THREE.Group();
    candlestickGroup.position.set(-4.55, 0.0, 0.18);
    candlestickGroup.add(makeContactAODisc(0.36, 0.36, 0.035, 0.85));

    var holderPts = [
      new THREE.Vector2(0.0, 0.032),
      new THREE.Vector2(0.24, 0.032),
      new THREE.Vector2(0.22, 0.065),
      new THREE.Vector2(0.11, 0.115),
      new THREE.Vector2(0.055, 0.19),
      new THREE.Vector2(0.095, 0.29),
      new THREE.Vector2(0.048, 0.42),
      new THREE.Vector2(0.155, 0.51),
      new THREE.Vector2(0.165, 0.54),
      new THREE.Vector2(0.092, 0.53),
      new THREE.Vector2(0.088, 0.58),
      new THREE.Vector2(0.068, 0.58),
      new THREE.Vector2(0.065, 0.54)
    ];
    candlestickGroup.add(enableShadowProps(new THREE.Mesh(new THREE.LatheGeometry(holderPts, 32), mats.burnishedBrass), true, true));

    var candlePts = [
      new THREE.Vector2(0.0, 0.57),
      new THREE.Vector2(0.066, 0.57),
      new THREE.Vector2(0.064, 0.91),
      new THREE.Vector2(0.046, 0.922),
      new THREE.Vector2(0.018, 0.905),
      new THREE.Vector2(0.0, 0.902)
    ];
    candlestickGroup.add(enableShadowProps(new THREE.Mesh(new THREE.LatheGeometry(candlePts, 28), mats.beeswax), true, true));

    for (var wdi = 0; wdi < 3; wdi++) {
      var wdAng = wdi * 2.1 + 0.4;
      var dripLen = 0.11 + wdi * 0.05;
      var dripCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(Math.cos(wdAng) * 0.062, 0.91, Math.sin(wdAng) * 0.062),
        new THREE.Vector3(Math.cos(wdAng) * 0.067, 0.91 - dripLen * 0.5, Math.sin(wdAng) * 0.067),
        new THREE.Vector3(Math.cos(wdAng) * 0.065, 0.91 - dripLen, Math.sin(wdAng) * 0.065)
      ]);
      candlestickGroup.add(enableShadowProps(new THREE.Mesh(new THREE.TubeGeometry(dripCurve, 10, 0.0085, 7, false), mats.beeswax), true, true));
    }

    var wickMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.005, 0.042, 8), mats.forgedIron);
    wickMesh.position.y = 0.925;
    candlestickGroup.add(wickMesh);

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
      depthWrite: false,
      toneMapped: false
    }), 'procedural teardrop candle flame outer');
    var innerFlameMat = new THREE.MeshBasicMaterial({
      color: 0xfff8dc,
      transparent: true,
      opacity: 0.96,
      toneMapped: false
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
      depthWrite: false,
      toneMapped: false
    }));
    flameHalo.scale.set(0.46, 0.52, 1.0);
    flameHalo.position.y = 0.055;
    candleFlameGroup.add(flameHalo);

    candlestickGroup.add(candleFlameGroup);
    scene.add(candlestickGroup);

    // =========================================================================
    // 色玉ファクトリ（3物理素材＋内部封入構造＋凹面追従球面キャップ接地AO/コースティクス）
    // =========================================================================
    var sharedGlassSphereGeo = new THREE.SphereGeometry(0.225, 48, 36);
    var sharedInnerAbsorbGeo = new THREE.SphereGeometry(0.208, 36, 28);
    var sharedJadeCoreGeo = new THREE.SphereGeometry(0.178, 28, 22);
    var sharedOrbSphericalCapAOGeo = createSphericalCapAOGeometry(0.225, 24, 4, 0.42);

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

    var lapisPolarCapPts = [
      new THREE.Vector2(0.0, 0.228),
      new THREE.Vector2(0.024, 0.232),
      new THREE.Vector2(0.048, 0.223),
      new THREE.Vector2(0.065, 0.214),
      new THREE.Vector2(0.060, 0.210)
    ];
    var lapisPolarCapGeo = new THREE.LatheGeometry(lapisPolarCapPts, 24);

    var goldLathePts = [];
    for (var gli = 0; gli <= 44; gli++) {
      var gt = gli / 44;
      var phiG = gt * Math.PI;
      var eqDist = Math.abs(gt - 0.5);
      var groove = eqDist < 0.048 ? (1.0 - eqDist / 0.048) * 0.0075 : 0.0;
      var ridgeShoulder = (eqDist >= 0.048 && eqDist < 0.082) ? 0.0022 : 0.0;
      goldLathePts.push(new THREE.Vector2(Math.max(0.0, (0.225 - groove + ridgeShoulder) * Math.sin(phiG)), -0.225 * Math.cos(phiG)));
    }
    var goldGroovedSphereGeo = new THREE.LatheGeometry(goldLathePts, 48);

    var rubySpiralPts = [];
    for (var rsi2 = 0; rsi2 <= 16; rsi2++) {
      var rt = rsi2 / 16;
      var rAng = rt * Math.PI * 3.2;
      var rEnv = Math.sin(rt * Math.PI) * 0.095;
      rubySpiralPts.push(new THREE.Vector3(Math.cos(rAng) * rEnv, -0.13 + rt * 0.26, Math.sin(rAng) * rEnv));
    }
    var rubyFilamentGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rubySpiralPts), 24, 0.022, 10, false);
    var microBubbleGeo = new THREE.SphereGeometry(0.018, 12, 10);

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

    function makeOrbSphericalCapAO(customMat, opacity) {
      var m = customMat || mats.contactAO;
      if (!customMat && opacity !== undefined && Math.abs(opacity - 0.84) > 0.01) {
        m = mats.contactAO.clone();
        m.opacity = opacity;
      }
      var mesh = new THREE.Mesh(sharedOrbSphericalCapAOGeo, m);
      mesh.position.y = -0.221;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.renderOrder = 1;
      return mesh;
    }

    var orbAutoCounter = 1;

    function createOrbMesh(colorId, orbUidSeed) {
      var cid = COLOR_PALETTE[colorId] ? colorId : 'red';
      var pal = COLOR_PALETTE[cid];
      var seed = hashSeedInt(orbUidSeed !== undefined ? orbUidSeed : ('orb_auto_' + (orbAutoCounter++)));

      var g = new THREE.Group();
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
        emissiveIntensity: 0.0
      });
      var ao;

      if (cid === 'red') {
        outer = new THREE.Mesh(sharedGlassSphereGeo, mats.orbMaterials.red);
        outer.castShadow = false;
        outer.receiveShadow = false;
        outer.renderOrder = 3;

        var innerAbsorbR = new THREE.Mesh(sharedInnerAbsorbGeo, mats.orbAbsorptionMaterials.red);
        innerAbsorbR.renderOrder = 2;
        shellPivot.add(innerAbsorbR);

        var filament = new THREE.Mesh(rubyFilamentGeo, glowMat);
        glowMat.color.setHex(0xb8122e);
        coreGroup.add(filament);

        var bubbleOffsets = [
          [0.075, 0.055, -0.04, 1.15],
          [-0.065, -0.045, 0.065, 0.85],
          [0.035, -0.095, -0.055, 0.72],
          [-0.045, 0.088, 0.035, 0.95]
        ];
        for (var bi3 = 0; bi3 < 4; bi3++) {
          var bo = bubbleOffsets[bi3];
          var bub = new THREE.Mesh(microBubbleGeo, mats.hourglassGlass);
          bub.position.set(bo[0], bo[1], bo[2]);
          bub.scale.setScalar(bo[3]);
          coreGroup.add(bub);
        }
        shellPivot.add(coreGroup, outer);
        ao = makeOrbSphericalCapAO(mats.causticDecalMaterials.red);

      } else if (cid === 'purple') {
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
        shellPivot.add(silverBand, coreGroup, outer);
        ao = makeOrbSphericalCapAO(mats.causticDecalMaterials.purple);

      } else if (cid === 'blue') {
        outer = enableShadowProps(new THREE.Mesh(lapisSphereGeo, mats.orbMaterials.blue), true, true);
        var brassCap = enableShadowProps(new THREE.Mesh(lapisPolarCapGeo, mats.patinatedBronze), true, true);
        var inlayRingB = new THREE.Mesh(new THREE.TorusGeometry(0.066, 0.006, 8, 24), glowMat);
        inlayRingB.rotation.x = Math.PI * 0.5;
        inlayRingB.position.y = 0.214;
        glowMat.color.setHex(0xc8a44d);
        coreGroup.add(brassCap, inlayRingB);
        shellPivot.add(outer, coreGroup);
        ao = makeOrbSphericalCapAO(null, 0.82);

      } else if (cid === 'yellow') {
        outer = enableShadowProps(new THREE.Mesh(goldGroovedSphereGeo, mats.orbMaterials.yellow), true, true);
        var grooveWire = new THREE.Mesh(new THREE.TorusGeometry(0.2185, 0.0045, 8, 36), glowMat);
        grooveWire.rotation.x = Math.PI * 0.5;
        glowMat.color.setHex(0x8c5c18);
        coreGroup.add(grooveWire);
        shellPivot.add(outer, coreGroup);
        ao = makeOrbSphericalCapAO(null, 0.84);

      } else {
        outer = enableShadowProps(new THREE.Mesh(sharedGlassSphereGeo, mats.orbMaterials.green), true, true);
        glowMat.color.setHex(0x093822);
        glowMat.roughness = 0.42;
        var jadeCloudCore = new THREE.Mesh(sharedJadeCoreGeo, glowMat);
        coreGroup.add(jadeCloudCore);
        shellPivot.add(coreGroup, outer);
        ao = makeOrbSphericalCapAO(mats.causticDecalMaterials.green);
      }

      g.add(ao);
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

    function createPhilosopherStoneMesh(tier, colorId) {
      var cid = COLOR_PALETTE[colorId] ? colorId : 'yellow';
      var cMat = mats.crystalMaterials[cid];
      var g = new THREE.Group();

      if (tier <= 1) {
        var pebble = enableShadowProps(new THREE.Mesh(new THREE.SphereGeometry(0.158, 32, 24), cMat), true, true);
        pebble.scale.set(1.0, 0.84, 1.0);
        var ringlet = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.136, 0.018, 12, 24), mats.patinatedBronze), true, true);
        ringlet.rotation.x = Math.PI * 0.5;
        ringlet.position.y = -0.078;
        g.add(pebble, ringlet);
      } else if (tier === 2) {
        var gemPts = [
          new THREE.Vector2(0.0, -0.19),
          new THREE.Vector2(0.180, -0.03),
          new THREE.Vector2(0.210, 0.06),
          new THREE.Vector2(0.130, 0.19),
          new THREE.Vector2(0.0, 0.21)
        ];
        var gem = enableShadowProps(new THREE.Mesh(new THREE.LatheGeometry(gemPts, 8), cMat), true, true);
        var innerCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.088, 0), mats.orbCoreMaterials[cid]);
        var collar = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.160, 0.020, 12, 24), mats.burnishedBrass), true, true);
        collar.rotation.x = Math.PI * 0.5;
        collar.position.y = -0.10;
        g.add(gem, innerCore, collar);
      } else {
        var mainQuartz = enableShadowProps(
          new THREE.Mesh(createNaturalQuartzPrismGeometry(0.122, 0.45, 907, true), cMat),
          true,
          true
        );
        mainQuartz.position.y = 0.05;
        g.add(mainQuartz);

        for (var si2 = 0; si2 < 4; si2++) {
          var sAng = (si2 / 4) * Math.PI * 2.0 + 0.42;
          var subLen = 0.22 + (si2 % 2) * 0.06;
          var subQ = enableShadowProps(
            new THREE.Mesh(createNaturalQuartzPrismGeometry(0.058, subLen, 931 + si2 * 19, false), cMat),
            true,
            true
          );
          subQ.position.set(Math.cos(sAng) * 0.118, -0.01, Math.sin(sAng) * 0.118);
          subQ.rotation.z = -Math.cos(sAng) * 0.60;
          subQ.rotation.x = Math.sin(sAng) * 0.60;
          g.add(subQ);
        }

        var crownSetting = enableShadowProps(new THREE.Mesh(new THREE.TorusGeometry(0.176, 0.022, 12, 28), mats.burnishedBrass), true, true);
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
      highCirrusDome: highCirrusDome,
      valleyMistLayers: valleyMistLayers,
      hangingLanternPivot: hangingLanternPivot,
      getValleyHeight: getValleyHeight,
      applyNormalizedBoxUVs: applyNormalizedBoxUVs,
      rebuildScaleForStage: rebuildScaleForStage,
      getVisualArmSpan: function () { return currentVisualArmSpan; },
      getPanRadius: function () { return currentPanRadius; },
      getPanDepth: function () { return currentPanDepth; },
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
