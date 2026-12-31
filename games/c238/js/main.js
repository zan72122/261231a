/**
 * main.js
 * 『つり革で けんすい』 Three.js 真の3D実装
 * - 透視投影カメラ（ドラッグによる自由視点オービット＋懸垂連動ドリー＆チルトで遠近が実変化）
 * - 3段階進行：段階1（すいた車両）→ 段階2（混んだ車両：旗2本〜）→ 段階3（車掌さんが巡回する車両：旗4本〜）
 * - 2種類以上の蓄積：①懸垂するたび太くなる3D腕メッシュ（armBulkLevel） ②駅到達ごとに1本ずつ並ぶ3D駅の旗（stationFlags） ③連続成功コンボ光輪（repStreak）
 * - 独立モジュール AttentionSystemModule（js/attention_system.js）による視線方向・注意範囲・動きの大きさ・近隣乗客への注意伝播
 * - 入力変数（dragPullRatio, dragLateralRatio, holdSec, hitTarget）の直接評価による4種の排他的到達状態と2系統の多段状態伝播
 */
(function () {
  'use strict';

  var AttentionMod = window.AttentionSystemModule;
  var TexMod = window.ProceduralTextures;
  var AudioMod = window.AudioSynthModule;

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * clamp(t, 0, 1);
  }

  // ============================================================================
  // 全マテリアル一括生成（全主要素材に512²〜1024²のプロシージャルmap/bumpMap/roughnessMapを適用）
  // ※ファイル末尾コメントのマテリアル対応表と1対1で完全一致
  // ============================================================================
  function createMaterialRegistry(THREE, TEX) {
    return {
      floorLinoleum: new THREE.MeshStandardMaterial({
        map: TEX.floorLinoleum.map,
        bumpMap: TEX.floorLinoleum.bumpMap,
        bumpScale: 0.018,
        roughnessMap: TEX.floorLinoleum.roughnessMap,
        roughness: 0.74,
        metalness: 0.06
      }),
      exteriorGrassEarth: new THREE.MeshStandardMaterial({
        map: TEX.grassEarth.map,
        bumpMap: TEX.grassEarth.bumpMap,
        bumpScale: 0.055,
        roughnessMap: TEX.grassEarth.roughnessMap,
        roughness: 0.92,
        metalness: 0.0
      }),
      woodWalnut: new THREE.MeshStandardMaterial({
        map: TEX.woodWalnut.map,
        bumpMap: TEX.woodWalnut.bumpMap,
        bumpScale: 0.005,
        roughnessMap: TEX.woodWalnut.roughnessMap,
        roughness: 0.42,
        metalness: 0.07
      }),
      woodSleeper: new THREE.MeshStandardMaterial({
        map: TEX.woodSleeper.map,
        bumpMap: TEX.woodSleeper.bumpMap,
        bumpScale: 0.026,
        roughnessMap: TEX.woodSleeper.roughnessMap,
        roughness: 0.80,
        metalness: 0.03
      }),
      stoneMasonry: new THREE.MeshStandardMaterial({
        map: TEX.stoneBrick.map,
        bumpMap: TEX.stoneBrick.bumpMap,
        bumpScale: 0.045,
        roughnessMap: TEX.stoneBrick.roughnessMap,
        roughness: 0.85,
        metalness: 0.04
      }),
      seatMoquetteCrimson: new THREE.MeshStandardMaterial({
        map: TEX.fabricSeatCrimson.map,
        bumpMap: TEX.fabricSeatCrimson.bumpMap,
        bumpScale: 0.022,
        roughnessMap: TEX.fabricSeatCrimson.roughnessMap,
        roughness: 0.88,
        metalness: 0.02
      }),
      protagonistShirt: new THREE.MeshStandardMaterial({
        map: TEX.fabricClothLight.map,
        bumpMap: TEX.fabricClothLight.bumpMap,
        bumpScale: 0.014,
        roughnessMap: TEX.fabricClothLight.roughnessMap,
        color: 0xf7f3ea,
        roughness: 0.78,
        metalness: 0.02
      }),
      protagonistVest: new THREE.MeshStandardMaterial({
        map: TEX.fabricNavyUniform.map,
        bumpMap: TEX.fabricNavyUniform.bumpMap,
        bumpScale: 0.015,
        roughnessMap: TEX.fabricNavyUniform.roughnessMap,
        color: 0xb9cce6,
        roughness: 0.76,
        metalness: 0.04
      }),
      conductorUniform: new THREE.MeshStandardMaterial({
        map: TEX.fabricNavyUniform.map,
        bumpMap: TEX.fabricNavyUniform.bumpMap,
        bumpScale: 0.016,
        roughnessMap: TEX.fabricNavyUniform.roughnessMap,
        color: 0x8aa2d4,
        roughness: 0.70,
        metalness: 0.07
      }),
      passengerClothTeal: new THREE.MeshStandardMaterial({
        map: TEX.fabricClothLight.map,
        bumpMap: TEX.fabricClothLight.bumpMap,
        bumpScale: 0.015,
        roughnessMap: TEX.fabricClothLight.roughnessMap,
        color: 0x3b8a8c,
        roughness: 0.82,
        metalness: 0.02
      }),
      passengerClothOchre: new THREE.MeshStandardMaterial({
        map: TEX.fabricClothLight.map,
        bumpMap: TEX.fabricClothLight.bumpMap,
        bumpScale: 0.015,
        roughnessMap: TEX.fabricClothLight.roughnessMap,
        color: 0xc9833e,
        roughness: 0.82,
        metalness: 0.02
      }),
      passengerClothOlive: new THREE.MeshStandardMaterial({
        map: TEX.fabricClothLight.map,
        bumpMap: TEX.fabricClothLight.bumpMap,
        bumpScale: 0.015,
        roughnessMap: TEX.fabricClothLight.roughnessMap,
        color: 0x617d4c,
        roughness: 0.82,
        metalness: 0.02
      }),
      passengerClothPlum: new THREE.MeshStandardMaterial({
        map: TEX.fabricClothLight.map,
        bumpMap: TEX.fabricClothLight.bumpMap,
        bumpScale: 0.015,
        roughnessMap: TEX.fabricClothLight.roughnessMap,
        color: 0x8d4e72,
        roughness: 0.82,
        metalness: 0.02
      }),
      flagClothSun: new THREE.MeshStandardMaterial({
        map: TEX.fabricClothLight.map,
        bumpMap: TEX.fabricClothLight.bumpMap,
        bumpScale: 0.016,
        roughnessMap: TEX.fabricClothLight.roughnessMap,
        color: 0xd94f30,
        roughness: 0.74,
        metalness: 0.03,
        side: THREE.DoubleSide
      }),
      flagClothMountain: new THREE.MeshStandardMaterial({
        map: TEX.fabricClothLight.map,
        bumpMap: TEX.fabricClothLight.bumpMap,
        bumpScale: 0.016,
        roughnessMap: TEX.fabricClothLight.roughnessMap,
        color: 0x2d8659,
        roughness: 0.74,
        metalness: 0.03,
        side: THREE.DoubleSide
      }),
      flagClothOcean: new THREE.MeshStandardMaterial({
        map: TEX.fabricClothLight.map,
        bumpMap: TEX.fabricClothLight.bumpMap,
        bumpScale: 0.016,
        roughnessMap: TEX.fabricClothLight.roughnessMap,
        color: 0x2667a8,
        roughness: 0.74,
        metalness: 0.03,
        side: THREE.DoubleSide
      }),
      flagClothSakura: new THREE.MeshStandardMaterial({
        map: TEX.fabricClothLight.map,
        bumpMap: TEX.fabricClothLight.bumpMap,
        bumpScale: 0.016,
        roughnessMap: TEX.fabricClothLight.roughnessMap,
        color: 0xc9597e,
        roughness: 0.74,
        metalness: 0.03,
        side: THREE.DoubleSide
      }),
      flagClothGinkgo: new THREE.MeshStandardMaterial({
        map: TEX.fabricClothLight.map,
        bumpMap: TEX.fabricClothLight.bumpMap,
        bumpScale: 0.016,
        roughnessMap: TEX.fabricClothLight.roughnessMap,
        color: 0xd69629,
        roughness: 0.74,
        metalness: 0.03,
        side: THREE.DoubleSide
      }),
      flagClothStar: new THREE.MeshStandardMaterial({
        map: TEX.fabricClothLight.map,
        bumpMap: TEX.fabricClothLight.bumpMap,
        bumpScale: 0.016,
        roughnessMap: TEX.fabricClothLight.roughnessMap,
        color: 0x5d4696,
        roughness: 0.74,
        metalness: 0.03,
        side: THREE.DoubleSide
      }),
      metalStainless: new THREE.MeshStandardMaterial({
        map: TEX.metalStainless.map,
        bumpMap: TEX.metalStainless.bumpMap,
        bumpScale: 0.007,
        roughnessMap: TEX.metalStainless.roughnessMap,
        roughness: 0.25,
        metalness: 0.85
      }),
      metalBrass: new THREE.MeshStandardMaterial({
        map: TEX.metalBrass.map,
        bumpMap: TEX.metalBrass.bumpMap,
        bumpScale: 0.010,
        roughnessMap: TEX.metalBrass.roughnessMap,
        roughness: 0.28,
        metalness: 0.82
      }),
      strapRingIvory: new THREE.MeshStandardMaterial({
        map: TEX.wallCream.map,
        bumpMap: TEX.wallCream.bumpMap,
        bumpScale: 0.008,
        roughnessMap: TEX.metalStainless.roughnessMap,
        color: 0xf0e4cc,
        roughness: 0.34,
        metalness: 0.12
      }),
      heroStrapRing: new THREE.MeshStandardMaterial({
        map: TEX.wallCream.map,
        bumpMap: TEX.wallCream.bumpMap,
        bumpScale: 0.008,
        roughnessMap: TEX.metalStainless.roughnessMap,
        color: 0xfff3d6,
        emissive: 0xffb830,
        emissiveIntensity: 0.35,
        roughness: 0.28,
        metalness: 0.15
      }),
      leatherStrap: new THREE.MeshStandardMaterial({
        map: TEX.leatherStrap.map,
        bumpMap: TEX.leatherStrap.bumpMap,
        bumpScale: 0.024,
        roughnessMap: TEX.leatherStrap.roughnessMap,
        roughness: 0.54,
        metalness: 0.06
      }),
      leatherDarkShoe: new THREE.MeshStandardMaterial({
        map: TEX.leatherStrap.map,
        bumpMap: TEX.leatherStrap.bumpMap,
        bumpScale: 0.018,
        roughnessMap: TEX.leatherStrap.roughnessMap,
        color: 0x593e2e,
        roughness: 0.45,
        metalness: 0.10
      }),
      wallCreamInterior: new THREE.MeshStandardMaterial({
        map: TEX.wallCream.map,
        bumpMap: TEX.wallCream.bumpMap,
        bumpScale: 0.012,
        roughnessMap: TEX.wallCream.roughnessMap,
        roughness: 0.68,
        metalness: 0.03
      }),
      waterRiver: new THREE.MeshStandardMaterial({
        map: TEX.waterRiver.map,
        bumpMap: TEX.waterRiver.bumpMap,
        bumpScale: 0.040,
        roughnessMap: TEX.waterRiver.roughnessMap,
        roughness: 0.16,
        metalness: 0.38
      }),
      skinCharacter: new THREE.MeshStandardMaterial({
        map: TEX.skinWarm.map,
        bumpMap: TEX.skinWarm.bumpMap,
        bumpScale: 0.006,
        roughnessMap: TEX.skinWarm.roughnessMap,
        roughness: 0.62,
        metalness: 0.01
      }),
      hairDark: new THREE.MeshStandardMaterial({
        map: TEX.skinWarm.map,
        bumpMap: TEX.woodWalnut.bumpMap,
        bumpScale: 0.005,
        roughnessMap: TEX.skinWarm.roughnessMap,
        color: 0x342824,
        roughness: 0.72,
        metalness: 0.04
      }),
      hairChestnut: new THREE.MeshStandardMaterial({
        map: TEX.skinWarm.map,
        bumpMap: TEX.woodWalnut.bumpMap,
        bumpScale: 0.005,
        roughnessMap: TEX.skinWarm.roughnessMap,
        color: 0x6e432a,
        roughness: 0.70,
        metalness: 0.04
      }),
      treeFoliageLush: new THREE.MeshStandardMaterial({
        map: TEX.foliageTree.map,
        bumpMap: TEX.foliageTree.bumpMap,
        bumpScale: 0.042,
        roughnessMap: TEX.foliageTree.roughnessMap,
        roughness: 0.82,
        metalness: 0.01
      }),
      treeFoliageAutumn: new THREE.MeshStandardMaterial({
        map: TEX.foliageTree.map,
        bumpMap: TEX.foliageTree.bumpMap,
        bumpScale: 0.042,
        roughnessMap: TEX.foliageTree.roughnessMap,
        color: 0xe39e46,
        roughness: 0.82,
        metalness: 0.01
      }),
      windowGlass: new THREE.MeshStandardMaterial({
        roughnessMap: TEX.metalStainless.roughnessMap,
        color: 0xdff2ff,
        transparent: true,
        opacity: 0.14,
        roughness: 0.08,
        metalness: 0.25,
        depthWrite: false
      }),
      eyeSclera: new THREE.MeshStandardMaterial({
        roughnessMap: TEX.skinWarm.roughnessMap,
        color: 0xfcfaf5,
        roughness: 0.32,
        metalness: 0.02
      }),
      eyePupil: new THREE.MeshStandardMaterial({
        roughnessMap: TEX.skinWarm.roughnessMap,
        color: 0x1e1a1c,
        roughness: 0.26,
        metalness: 0.05
      }),
      cheekBlush: new THREE.MeshStandardMaterial({
        roughnessMap: TEX.skinWarm.roughnessMap,
        color: 0xe8646c,
        emissive: 0x802028,
        emissiveIntensity: 0.22,
        roughness: 0.60,
        metalness: 0.0
      }),
      skyDome: new THREE.MeshBasicMaterial({
        map: TEX.skyGradient,
        side: THREE.BackSide,
        fog: false
      }),
      contactAO: new THREE.MeshBasicMaterial({
        map: TEX.contactAO,
        transparent: true,
        opacity: 0.88,
        depthWrite: false
      }),
      safeHaloGlow: new THREE.MeshBasicMaterial({
        color: 0xffd15c,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
        depthWrite: false
      }),
      comboGoldRing: new THREE.MeshBasicMaterial({
        color: 0xffe066,
        transparent: true,
        opacity: 0.78,
        depthWrite: false
      }),
      effectRipple: new THREE.MeshBasicMaterial({
        color: 0xe8dfd0,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false
      }),
      gazeConeSafe: new THREE.MeshBasicMaterial({
        map: TEX.gazeCone,
        color: 0x8ad4e6,
        transparent: true,
        opacity: 0.14,
        side: THREE.DoubleSide,
        depthWrite: false
      }),
      gazeConeWarn: new THREE.MeshBasicMaterial({
        map: TEX.gazeCone,
        color: 0xff7b38,
        transparent: true,
        opacity: 0.34,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    };
  }

  // ============================================================================
  // 滑らかな3Dジオメトリ生成ヘルパー（素の直方体や低分割球を主役に使わない）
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

  function createBeveledRectShape(THREE, w, h, r) {
    var shape = new THREE.Shape();
    var hw = w * 0.5;
    var hh = h * 0.5;
    var cr = Math.min(r, hw * 0.48, hh * 0.48);
    shape.moveTo(-hw + cr, -hh);
    shape.lineTo(hw - cr, -hh);
    shape.quadraticCurveTo(hw, -hh, hw, -hh + cr);
    shape.lineTo(hw, hh - cr);
    shape.quadraticCurveTo(hw, hh, hw - cr, hh);
    shape.lineTo(-hw + cr, hh);
    shape.quadraticCurveTo(-hw, hh, -hw, hh - cr);
    shape.lineTo(-hw, -hh + cr);
    shape.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);
    return shape;
  }

  function createBeveledExtrude(THREE, w, h, depth, radius, bevel) {
    var shape = createBeveledRectShape(THREE, w, h, radius);
    var geo = new THREE.ExtrudeGeometry(shape, {
      depth: depth,
      bevelEnabled: true,
      bevelSegments: 4,
      steps: 1,
      bevelSize: bevel || 0.012,
      bevelThickness: bevel || 0.012
    });
    geo.center();
    return geo;
  }

  // 回転体による筋肉質な上腕・前腕ジオメトリ（上端原点0から下向き -length へ伸びる）
  function createSculptedLimbLathe(THREE, length, rBase, bulgePeak) {
    var pts = [];
    var segs = 16;
    for (var i = 0; i <= segs; i++) {
      var t = i / segs;
      var y = -t * length;
      // 端を丸め、中央やや上に滑らかな筋肉の膨らみを持たせる
      var cap = Math.sin(Math.pow(clamp(t, 0.001, 0.999), 0.78) * Math.PI);
      var muscleBell = Math.exp(-Math.pow((t - 0.44) / 0.25, 2));
      var r = rBase * (0.76 + 0.24 * Math.pow(cap, 0.45)) + bulgePeak * muscleBell;
      if (i === 0 || i === segs) r = rBase * 0.65;
      pts.push(new THREE.Vector2(r, y));
    }
    return new THREE.LatheGeometry(pts, 22);
  }

  // 回転体による胴体ジオメトリ（腰原点0から肩 +height まで）
  function createTorsoLathe(THREE, height, waistR, chestR) {
    var pts = [];
    var segs = 16;
    for (var i = 0; i <= segs; i++) {
      var t = i / segs;
      var y = t * height;
      var profile = waistR + (chestR - waistR) * Math.sin(t * Math.PI * 0.72);
      if (t > 0.88) {
        profile *= Math.cos(((t - 0.88) / 0.12) * Math.PI * 0.46);
      }
      if (t < 0.08) {
        profile *= 0.75 + 0.25 * (t / 0.08);
      }
      pts.push(new THREE.Vector2(Math.max(0.005, profile), y));
    }
    return new THREE.LatheGeometry(pts, 24);
  }

  // 車掌の制帽クラウン回転体
  function createConductorCapLathe(THREE) {
    var pts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.118, 0.0),
      new THREE.Vector2(0.120, 0.038),
      new THREE.Vector2(0.136, 0.078),
      new THREE.Vector2(0.125, 0.095),
      new THREE.Vector2(0.001, 0.102)
    ];
    return new THREE.LatheGeometry(pts, 26);
  }

  // 2関節の簡易3D腕IK（肩位置Sから手ターゲットHへ肘を自然に曲げて繋ぐ）
  function solveTwoBoneArmIK(THREE, shoulderGroup, elbowGroup, shoulderWorld, targetWorld, upperLen, foreLen, poleOutVec) {
    var dx = targetWorld.x - shoulderWorld.x;
    var dy = targetWorld.y - shoulderWorld.y;
    var dz = targetWorld.z - shoulderWorld.z;
    var dist = Math.hypot(dx, dy, dz);
    var maxReach = (upperLen + foreLen) * 0.992;
    var minReach = Math.abs(upperLen - foreLen) + 0.03;
    var clampedDist = clamp(dist, minReach, maxReach);

    // 余弦定理で肩角度と肘角度を算出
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

    // 肘のワールド座標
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

    // 基準軸 (0, -1, 0) を upperDir / foreDir に向けるクォータニオン
    var downAxis = new THREE.Vector3(0, -1, 0);
    var qUpperWorld = new THREE.Quaternion().setFromUnitVectors(downAxis, upperDir);
    var qParentWorld = new THREE.Quaternion();
    if (shoulderGroup.parent) {
      shoulderGroup.parent.getWorldQuaternion(qParentWorld);
    }
    shoulderGroup.quaternion.copy(qParentWorld.clone().invert().multiply(qUpperWorld));

    var qForeWorld = new THREE.Quaternion().setFromUnitVectors(downAxis, foreDir);
    elbowGroup.quaternion.copy(qUpperWorld.clone().invert().multiply(qForeWorld));
  }

  // ============================================================================
  // 駅の旗モチーフ生成（完全無文字・無記号の立体レリーフ図案6種）
  // ============================================================================
  function createFlagEmblemGroup(THREE, MAT, motifIndex) {
    var g = new THREE.Group();
    var kind = motifIndex % 6;
    if (kind === 0) {
      // 太陽：真鍮の丸円盤＋周囲の小粒リング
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
      // 双耳の山：面取りされた2つの立体峰
      var p1 = new THREE.Mesh(new THREE.ConeGeometry(0.048, 0.085, 18), MAT.protagonistShirt);
      p1.position.set(-0.022, -0.008, 0);
      p1.scale.set(1, 1, 0.35);
      var p2 = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.068, 18), MAT.metalBrass);
      p2.position.set(0.028, -0.016, 0.003);
      p2.scale.set(1, 1, 0.35);
      g.add(p1, p2);
    } else if (kind === 2) {
      // 海の波：2本の滑らかなアーチチューブ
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
      // 花びら：5枚の丸い花弁＋中心球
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
      // 扇イチョウ葉：3枚の重なる楕円葉
      for (var l = -1; l <= 1; l++) {
        var leaf = new THREE.Mesh(new THREE.SphereGeometry(0.028, 14, 12), MAT.protagonistShirt);
        leaf.scale.set(0.75, 1.35, 0.32);
        leaf.position.set(l * 0.022, 0.008 - Math.abs(l) * 0.008, 0);
        leaf.rotation.z = -l * 0.38;
        g.add(leaf);
      }
    } else {
      // 三日月と小星球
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

    // ゲーム進行・蓄積・状態遷移の主要状態変数
    this.state = {
      // 3段階進行：1 = すいた車両, 2 = 混んだ車両（旗2本〜）, 3 = 車掌さんが巡回する車両（旗4本〜）
      carStage: 1,
      // 溜まるもの①：懸垂成功回数と腕の太さレベル
      completedReps: 0,
      armBulkLevel: 0.0,
      // 溜まるもの②：到達した駅の旗の本数と次駅までの進行度
      flagsCount: 0,
      stationProgress: 0.55,
      // 連鎖ボーナス：見つからずに連続成功したコンボ数
      repStreak: 0,

      // 現在の到達状態ID（排他的な4状態 + 通常待機/引上げ中）
      // 'STATE_IDLE_READY' | 'STATE_PULLING' | 'STATE_REP_SUCCESS' | 'STATE_WHIFF_SLIP' | 'STATE_SPOTTED_BOING' | 'STATE_OVERLOAD_SWING_FALL'
      actionStateId: 'STATE_IDLE_READY',
      lastOutcomeStateId: 'NONE',

      // 物理・論理ステータスと次に実行可能な操作フラグ
      postureState: 'STANDING_CALM',    // 'STANDING_CALM' | 'HANGING_PULL' | 'STUMBLE_IDLE' | 'FLUSTERED_CROUCH' | 'FLOOR_SIT_FALL'
      strapPhysicsMode: 'CALM_HANG',    // 'CALM_HANG' | 'TAUT_GRIP' | 'PENDULUM_SWAY' | 'ELASTIC_BOING' | 'LATERAL_WHIP'
      canGrabStrap: true,
      canSteadyBouncingStrap: false,
      requiresStandUpInput: false,

      // 主人公とつり革の連続運動変数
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

      // つり革バネ物理
      strapBounceY: 0.0,
      strapBounceVelY: 0.0,
      strapSwingX: 0.0,
      strapSwingVelX: 0.0,
      strapSwingZ: 0.0,
      boingCooldown: 0.0,
      stumbleTimer: 0.0,

      // 車両走行・駅到着演出
      trainSpeed: 1.0,
      worldScrollZ: 0.0,
      stationStopTimer: 0.0,
      doorOpenAmount: 0.0,

      // 3D透視カメラ操作パラメータ（ドラッグで実際に遠近・回り込み角度が変化）
      camAzimuth: 0.34,
      camPitch: 0.08,
      camDistance: 2.85,
      targetAzimuth: 0.34,
      targetPitch: 0.08
    };

    // ポインタ入力状態
    this.input = {
      active: false,
      pointerId: null,
      mode: 'none', // 'strap' | 'standup' | 'steady' | 'orbit'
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
    this.scene.background = new THREE.Color(0xd9a875);
    this.scene.fog = new THREE.FogExp2(0xd8a676, 0.0145);

    // 真の3D透視投影カメラ
    this.camera = new THREE.PerspectiveCamera(46, w / h, 0.12, 190);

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
    this.renderer.toneMappingExposure = 1.04;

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

    // 1. 空ドーム（グラデーション）
    var skyMesh = new THREE.Mesh(new THREE.SphereGeometry(145, 32, 20), MAT.skyDome);
    this.scene.add(skyMesh);

    // 2. 光源設計（車窓から差し込む夕陽の主光源＋空の環境光＋車内暖色灯＋安全チャンススポット光）
    var hemiLight = new THREE.HemisphereLight(0xbfd8f8, 0x543e32, 0.62);
    this.scene.add(hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffcf8c, 1.55);
    this.sunLight.position.set(-7.5, 6.2, 3.2);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.camera.near = 1.0;
    this.sunLight.shadow.camera.far = 26.0;
    this.sunLight.shadow.camera.left = -6.5;
    this.sunLight.shadow.camera.right = 6.5;
    this.sunLight.shadow.camera.top = 6.5;
    this.sunLight.shadow.camera.bottom = -4.5;
    this.sunLight.shadow.bias = -0.0008;
    this.scene.add(this.sunLight);

    var interiorLightA = new THREE.PointLight(0xfff0d4, 0.55, 9.5);
    interiorLightA.position.set(0, 2.52, 1.4);
    var interiorLightB = new THREE.PointLight(0xfff0d4, 0.48, 9.5);
    interiorLightB.position.set(0, 2.52, -2.6);
    this.scene.add(interiorLightA, interiorLightB);

    this.safeOpportunityLight = new THREE.PointLight(0xffc94a, 0.9, 3.2);
    this.safeOpportunityLight.position.set(-0.44, 1.95, 1.15);
    this.scene.add(this.safeOpportunityLight);

    // 3. 車窓外の流れる3D風景（川・草土の土手・石積み擁壁・駅ホーム・InstancedMesh樹木＆岩＆枕木）
    this._buildExteriorLandscape();

    // 4. 電車車両の3D構造（揺れる車体グループ）
    this.carriageGroup = new THREE.Group();
    this.scene.add(this.carriageGroup);

    this._buildCarriageInterior();
    this._buildStationFlagGallery();
    this._buildHeroTsurikawa();
    this._buildProtagonist();
    this._buildPassengersAndConductor();
    this._buildFeedbackEffects();
  };

  // 車窓外の立体風景＋InstancedMesh群
  TsurikawaKensuiGame.prototype._buildExteriorLandscape = function () {
    var THREE = this.THREE;
    var MAT = this.MAT;
    this.exteriorGroup = new THREE.Group();
    this.scene.add(this.exteriorGroup);

    // 両側に広がる草と土の地面（1024×1024 プロシージャルテクスチャ）
    var groundGeo = new THREE.PlaneGeometry(110, 150, 12, 16);
    groundGeo.rotateX(-Math.PI * 0.5);
    var groundMesh = new THREE.Mesh(groundGeo, MAT.exteriorGrassEarth);
    groundMesh.position.set(0, -0.82, -12);
    groundMesh.receiveShadow = true;
    this.exteriorGroup.add(groundMesh);

    // 左車窓の外を並走する川の水面（512×512 水面テクスチャ、UVスクロール）
    var riverGeo = new THREE.PlaneGeometry(16, 150, 8, 20);
    riverGeo.rotateX(-Math.PI * 0.5);
    this.riverMesh = new THREE.Mesh(riverGeo, MAT.waterRiver);
    this.riverMesh.position.set(-13.5, -0.74, -12);
    this.exteriorGroup.add(this.riverMesh);

    // 石積み擁壁（右車窓側＆線路脇バラスト土台）
    var masonryWallGeo = createBeveledExtrude(THREE, 1.1, 1.65, 140, 0.08, 0.04);
    var rightRetainingWall = new THREE.Mesh(masonryWallGeo, MAT.stoneMasonry);
    rightRetainingWall.position.set(6.4, -0.05, -12);
    rightRetainingWall.receiveShadow = true;
    this.exteriorGroup.add(rightRetainingWall);

    // 線路の鉄レール2本
    var railGeo = new THREE.CylinderGeometry(0.045, 0.045, 140, 10);
    railGeo.rotateX(Math.PI * 0.5);
    var railL = new THREE.Mesh(railGeo, MAT.metalStainless);
    railL.position.set(-0.55, -0.62, -12);
    var railR = new THREE.Mesh(railGeo, MAT.metalStainless);
    railR.position.set(0.55, -0.62, -12);
    this.exteriorGroup.add(railL, railR);

    // InstancedMesh 1: 線路の枕木（72本）
    var sleeperCount = 72;
    var sleeperGeo = createBeveledExtrude(THREE, 1.9, 0.14, 0.24, 0.02, 0.015);
    this.sleeperInstanced = new THREE.InstancedMesh(sleeperGeo, MAT.woodSleeper, sleeperCount);
    this.sleeperBaseZ = [];
    var dummy = new THREE.Object3D();
    for (var i = 0; i < sleeperCount; i++) {
      var sz = -64 + i * 1.6;
      this.sleeperBaseZ.push(sz);
      dummy.position.set(0, -0.71, sz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      this.sleeperInstanced.setMatrixAt(i, dummy.matrix);
    }
    this.exteriorGroup.add(this.sleeperInstanced);

    // InstancedMesh 2 & 3 & 4: 車窓外の樹木（幹56本＋緑樹冠56個＋紅葉樹冠28個）
    var treeCount = 56;
    var trunkGeo = new THREE.CylinderGeometry(0.14, 0.24, 1.85, 12);
    var canopyGeo = new THREE.SphereGeometry(0.95, 16, 14);
    this.treeTrunkInstanced = new THREE.InstancedMesh(trunkGeo, MAT.woodSleeper, treeCount);
    this.treeLushInstanced = new THREE.InstancedMesh(canopyGeo, MAT.treeFoliageLush, treeCount);
    this.treeAutumnInstanced = new THREE.InstancedMesh(canopyGeo, MAT.treeFoliageAutumn, 28);
    this.treeTransformList = [];

    for (var t = 0; t < treeCount; t++) {
      var side = (t % 2 === 0) ? -1 : 1;
      var tx = side < 0 ? (-4.8 - (t % 4) * 1.55 - (t % 3) * 5.8) : (4.3 + (t % 5) * 1.45);
      // 川の中央(-13.5±6)を避けて川岸または対岸へ配置
      if (tx < -5.8 && tx > -21.5) tx = -22.5 - (t % 4) * 2.2;
      var tz = -58 + t * 2.05;
      var sc = 0.78 + ((t * 37) % 11) * 0.055;
      this.treeTransformList.push({ x: tx, z: tz, scale: sc });

      dummy.position.set(tx, -0.82 + 0.9 * sc, tz);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      this.treeTrunkInstanced.setMatrixAt(t, dummy.matrix);

      dummy.position.set(tx, -0.82 + 2.05 * sc, tz);
      dummy.scale.set(sc * 1.12, sc * 0.92, sc * 1.08);
      dummy.updateMatrix();
      this.treeLushInstanced.setMatrixAt(t, dummy.matrix);

      if (t < 28) {
        dummy.position.set(tx + 0.32 * sc, -0.82 + 1.72 * sc, tz + 0.25);
        dummy.scale.set(sc * 0.78, sc * 0.72, sc * 0.78);
        dummy.updateMatrix();
        this.treeAutumnInstanced.setMatrixAt(t, dummy.matrix);
      }
    }
    this.exteriorGroup.add(this.treeTrunkInstanced, this.treeLushInstanced, this.treeAutumnInstanced);

    // InstancedMesh 5: 川岸と土手の自然石（76個）
    var rockCount = 76;
    var rockGeo = new THREE.DodecahedronGeometry(0.36, 1);
    this.rockInstanced = new THREE.InstancedMesh(rockGeo, MAT.stoneMasonry, rockCount);
    this.rockTransformList = [];
    for (var r = 0; r < rockCount; r++) {
      var rx = (r % 3 === 0) ? (-4.9 - (r % 4) * 0.42) : (3.6 + (r % 5) * 0.52);
      var rz = -56 + r * 1.5;
      var rsc = 0.55 + ((r * 19) % 9) * 0.11;
      this.rockTransformList.push({ x: rx, z: rz, scale: rsc, rot: r * 0.7 });
      dummy.position.set(rx, -0.76 + rsc * 0.14, rz);
      dummy.rotation.set(r * 0.4, r * 0.7, r * 0.2);
      dummy.scale.set(rsc * 1.3, rsc * 0.75, rsc);
      dummy.updateMatrix();
      this.rockInstanced.setMatrixAt(r, dummy.matrix);
    }
    this.exteriorGroup.add(this.rockInstanced);

    // 駅到着時に車窓外へ滑り込んでくる立体駅ホーム（石積み＋木屋根柱）
    this.stationPlatformGroup = new THREE.Group();
    var platDeck = new THREE.Mesh(createBeveledExtrude(THREE, 2.5, 0.72, 15.0, 0.06, 0.03), MAT.stoneMasonry);
    platDeck.position.set(-3.35, -0.28, 0);
    platDeck.receiveShadow = true;
    this.stationPlatformGroup.add(platDeck);

    var canopyRoof = new THREE.Mesh(createBeveledExtrude(THREE, 2.6, 0.12, 14.2, 0.04, 0.02), MAT.woodWalnut);
    canopyRoof.position.set(-3.35, 2.38, 0);
    canopyRoof.rotation.z = 0.08;
    this.stationPlatformGroup.add(canopyRoof);

    for (var cp = -5; cp <= 5; cp += 2.5) {
      var pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.095, 2.4, 14), MAT.woodSleeper);
      pillar.position.set(-3.55, 1.12, cp);
      this.stationPlatformGroup.add(pillar);
    }
    this.stationPlatformGroup.position.set(0, 0, -48);
    this.exteriorGroup.add(this.stationPlatformGroup);
  };

  // 電車車両内部の3D建築メッシュ＋背景つり革・荷物棚のInstancedMesh
  TsurikawaKensuiGame.prototype._buildCarriageInterior = function () {
    var THREE = this.THREE;
    var MAT = this.MAT;
    var car = this.carriageGroup;

    // 車両床（1024×1024 テラゾー滑り止めリノリウム床）
    var floorGeo = createBeveledExtrude(THREE, 3.36, 0.14, 12.8, 0.05, 0.015);
    var floorMesh = new THREE.Mesh(floorGeo, MAT.floorLinoleum);
    floorMesh.position.set(0, -0.07, -1.0);
    floorMesh.receiveShadow = true;
    car.add(floorMesh);

    // アーチ天井（丸みのあるヴォールト天井）
    var roofPts = [];
    for (var i = 0; i <= 18; i++) {
      var ang = Math.PI - (i / 18) * Math.PI;
      roofPts.push(new THREE.Vector3(Math.cos(ang) * 1.68, 2.38 + Math.sin(ang) * 0.36, 0));
    }
    var roofShape = new THREE.Shape();
    roofShape.moveTo(roofPts[0].x, roofPts[0].y);
    for (var j = 1; j < roofPts.length; j++) roofShape.lineTo(roofPts[j].x, roofPts[j].y);
    for (var k = roofPts.length - 1; k >= 0; k--) {
      roofShape.lineTo(roofPts[k].x * 1.04, roofPts[k].y + 0.07);
    }
    roofShape.closePath();
    var roofGeo = new THREE.ExtrudeGeometry(roofShape, { depth: 12.8, bevelEnabled: false });
    var roofMesh = new THREE.Mesh(roofGeo, MAT.wallCreamInterior);
    roofMesh.position.set(0, 0, -7.4);
    car.add(roofMesh);

    // 左右の下壁腰板・上幕板・ウォルナット窓柱・窓ガラス
    for (var s = -1; s <= 1; s += 2) {
      var wx = s * 1.64;
      // 腰壁パネル
      var lowerWall = new THREE.Mesh(createBeveledExtrude(THREE, 0.10, 0.92, 12.6, 0.02, 0.01), MAT.wallCreamInterior);
      lowerWall.position.set(wx, 0.46, -1.0);
      lowerWall.receiveShadow = true;
      car.add(lowerWall);

      // 腰壁上のウォルナット窓台レール
      var sill = new THREE.Mesh(createBeveledExtrude(THREE, 0.15, 0.07, 12.6, 0.02, 0.01), MAT.woodWalnut);
      sill.position.set(s * 1.59, 0.94, -1.0);
      sill.castShadow = true;
      sill.receiveShadow = true;
      car.add(sill);

      // 窓上のウォルナット鴨居モール
      var headerTrim = new THREE.Mesh(createBeveledExtrude(THREE, 0.14, 0.14, 12.6, 0.02, 0.01), MAT.woodWalnut);
      headerTrim.position.set(s * 1.59, 2.02, -1.0);
      car.add(headerTrim);

      // 上幕板
      var upperWall = new THREE.Mesh(createBeveledExtrude(THREE, 0.10, 0.32, 12.6, 0.02, 0.01), MAT.wallCreamInterior);
      upperWall.position.set(wx, 2.24, -1.0);
      car.add(upperWall);

      // 窓柱とガラス（ドア開口 z = -0.35..0.55 を挟んで前後に大窓）
      var pillarZList = [-6.8, -4.7, -2.6, -0.55, 0.65, 2.65, 4.65];
      for (var p = 0; p < pillarZList.length; p++) {
        var pillar = new THREE.Mesh(createBeveledExtrude(THREE, 0.13, 1.08, 0.18, 0.02, 0.012), MAT.woodWalnut);
        pillar.position.set(s * 1.60, 1.48, pillarZList[p]);
        pillar.castShadow = true;
        car.add(pillar);
      }

      // 透明反射ガラス面
      var glassPaneA = new THREE.Mesh(new THREE.PlaneGeometry(6.1, 0.98), MAT.windowGlass);
      glassPaneA.position.set(s * 1.62, 1.48, -3.65);
      glassPaneA.rotation.y = s < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      var glassPaneB = new THREE.Mesh(new THREE.PlaneGeometry(3.9, 0.98), MAT.windowGlass);
      glassPaneB.position.set(s * 1.62, 1.48, 2.65);
      glassPaneB.rotation.y = s < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      car.add(glassPaneA, glassPaneB);

      // 壁際接地AO帯
      var wallAO = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 12.4), MAT.contactAO);
      wallAO.rotation.x = -Math.PI * 0.5;
      wallAO.position.set(s * 1.46, 0.003, -1.0);
      car.add(wallAO);
    }

    // 両開きスライドドア（駅到着・段階移行時に開閉アニメーション）
    this.slidingDoors = [];
    for (var ds = -1; ds <= 1; ds += 2) {
      for (var leaf = -1; leaf <= 1; leaf += 2) {
        var doorGroup = new THREE.Group();
        var doorBody = new THREE.Mesh(createBeveledExtrude(THREE, 0.07, 1.96, 0.54, 0.02, 0.01), MAT.metalStainless);
        doorBody.position.y = 0.99;
        var doorTrim = new THREE.Mesh(createBeveledExtrude(THREE, 0.085, 0.68, 0.36, 0.03, 0.01), MAT.woodWalnut);
        doorTrim.position.y = 1.42;
        doorGroup.add(doorBody, doorTrim);
        var baseZ = 0.05 + leaf * 0.28;
        doorGroup.position.set(ds * 1.61, 0, baseZ);
        car.add(doorGroup);
        this.slidingDoors.push({ mesh: doorGroup, baseZ: baseZ, dir: leaf });
      }
    }

    // 奥の貫通妻壁（木目と丸窓のある連結部妻面）
    var endWallL = new THREE.Mesh(createBeveledExtrude(THREE, 1.05, 2.42, 0.14, 0.03, 0.015), MAT.woodWalnut);
    endWallL.position.set(-1.12, 1.21, -7.1);
    var endWallR = new THREE.Mesh(createBeveledExtrude(THREE, 1.05, 2.42, 0.14, 0.03, 0.015), MAT.woodWalnut);
    endWallR.position.set(1.12, 1.21, -7.1);
    var endHeader = new THREE.Mesh(createBeveledExtrude(THREE, 1.30, 0.52, 0.14, 0.03, 0.015), MAT.woodWalnut);
    endHeader.position.set(0, 2.26, -7.1);
    var vestibuleDoor = new THREE.Mesh(createBeveledExtrude(THREE, 1.06, 2.02, 0.08, 0.02, 0.01), MAT.metalStainless);
    vestibuleDoor.position.set(0, 1.01, -7.12);
    var vestibuleFrame = new THREE.Mesh(createBeveledExtrude(THREE, 0.56, 0.76, 0.10, 0.03, 0.01), MAT.woodWalnut);
    vestibuleFrame.position.set(0, 1.46, -7.11);
    car.add(endWallL, endWallR, endHeader, vestibuleDoor, vestibuleFrame);

    // ロングシート座席（深紅モケット織りの丸みある座面＆背もたれ＋袖仕切り＋接地AO）
    var benchZones = [
      { z: -3.65, len: 5.2 },
      { z: 2.55, len: 3.1 }
    ];
    for (var bSide = -1; bSide <= 1; bSide += 2) {
      for (var bz = 0; bz < benchZones.length; bz++) {
        var zone = benchZones[bz];
        var seatCushion = new THREE.Mesh(
          createBeveledExtrude(THREE, 0.54, 0.15, zone.len, 0.05, 0.025),
          MAT.seatMoquetteCrimson
        );
        seatCushion.position.set(bSide * 1.30, 0.42, zone.z);
        seatCushion.castShadow = true;
        seatCushion.receiveShadow = true;

        var backCushion = new THREE.Mesh(
          createBeveledExtrude(THREE, 0.14, 0.48, zone.len, 0.05, 0.022),
          MAT.seatMoquetteCrimson
        );
        backCushion.position.set(bSide * 1.50, 0.72, zone.z);
        backCushion.rotation.z = bSide * 0.08;
        backCushion.castShadow = true;
        backCushion.receiveShadow = true;

        var seatBase = new THREE.Mesh(
          createBeveledExtrude(THREE, 0.46, 0.34, zone.len * 0.96, 0.02, 0.01),
          MAT.wallCreamInterior
        );
        seatBase.position.set(bSide * 1.34, 0.17, zone.z);
        seatBase.receiveShadow = true;

        // 座席足元の接触影（AO）
        var benchAO = new THREE.Mesh(new THREE.PlaneGeometry(0.68, zone.len * 1.02), MAT.contactAO);
        benchAO.rotation.x = -Math.PI * 0.5;
        benchAO.position.set(bSide * 1.28, 0.004, zone.z);

        // 木目袖仕切り＆曲線スタンションポール
        var dividerZ = zone.z > 0 ? (zone.z - zone.len * 0.5) : (zone.z + zone.len * 0.5);
        var woodPartition = new THREE.Mesh(
          createBeveledExtrude(THREE, 0.52, 0.62, 0.06, 0.04, 0.014),
          MAT.woodWalnut
        );
        woodPartition.position.set(bSide * 1.30, 0.56, dividerZ);
        woodPartition.castShadow = true;

        var poleCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(bSide * 1.04, 0.0, dividerZ),
          new THREE.Vector3(bSide * 1.00, 1.15, dividerZ),
          new THREE.Vector3(bSide * 0.64, 2.24, dividerZ)
        ]);
        var poleMesh = new THREE.Mesh(new THREE.TubeGeometry(poleCurve, 24, 0.022, 14, false), MAT.metalStainless);
        poleMesh.castShadow = true;

        var poleFootAO = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.24), MAT.contactAO);
        poleFootAO.rotation.x = -Math.PI * 0.5;
        poleFootAO.position.set(bSide * 1.04, 0.005, dividerZ);

        car.add(seatCushion, backCushion, seatBase, benchAO, woodPartition, poleMesh, poleFootAO);
      }
    }

    // 天井つり革パイプ2本（左右通路頭上 y = 2.24, x = ±0.56）
    for (var ps = -1; ps <= 1; ps += 2) {
      var pipeGeo = new THREE.CylinderGeometry(0.022, 0.022, 12.2, 16);
      pipeGeo.rotateX(Math.PI * 0.5);
      var pipeMesh = new THREE.Mesh(pipeGeo, MAT.metalStainless);
      pipeMesh.position.set(ps * 0.56, 2.24, -1.0);
      pipeMesh.castShadow = true;
      car.add(pipeMesh);
    }

    // InstancedMesh 6: 頭上荷物棚の金属パイプ群（左右各18本＝計36本）
    var rackRodGeo = new THREE.CylinderGeometry(0.009, 0.009, 12.0, 10);
    rackRodGeo.rotateX(Math.PI * 0.5);
    this.rackRodInstanced = new THREE.InstancedMesh(rackRodGeo, MAT.metalStainless, 12);
    var dummy = new THREE.Object3D();
    var rIdx = 0;
    for (var rs = -1; rs <= 1; rs += 2) {
      for (var ri = 0; ri < 6; ri++) {
        dummy.position.set(rs * (1.18 + ri * 0.065), 2.13 + ri * 0.008, -1.0);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        this.rackRodInstanced.setMatrixAt(rIdx++, dummy.matrix);
      }
    }
    car.add(this.rackRodInstanced);

    // InstancedMesh 7 & 8: 奥行きを作る背景つり革群（主役つり革位置を除く21個）
    this.bgStrapAnchors = [];
    for (var bs = -1; bs <= 1; bs += 2) {
      for (var bi = 0; bi < 11; bi++) {
        var sz = -5.8 + bi * 0.96;
        // 主役つり革の位置 (x = -0.56, z = 1.15 付近) は個別可動メッシュにするためスキップ
        if (bs === -1 && Math.abs(sz - 0.92) < 0.45) continue;
        this.bgStrapAnchors.push({ x: bs * 0.56, y: 2.24, z: sz, phase: bi * 0.55 + (bs > 0 ? 1.2 : 0) });
      }
    }
    var bgCount = this.bgStrapAnchors.length;
    var bgBeltGeo = createBeveledExtrude(THREE, 0.032, 0.24, 0.012, 0.006, 0.003);
    var bgRingGeo = createRoundedTriangleRingGeometry(THREE, 0.88, 0.0135);
    this.bgStrapBeltInstanced = new THREE.InstancedMesh(bgBeltGeo, MAT.leatherStrap, bgCount);
    this.bgStrapRingInstanced = new THREE.InstancedMesh(bgRingGeo, MAT.strapRingIvory, bgCount);
    this.bgStrapBeltInstanced.castShadow = true;
    this.bgStrapRingInstanced.castShadow = true;
    car.add(this.bgStrapBeltInstanced, this.bgStrapRingInstanced);
  };

  // 溜まるもの②：窓上の「進んだ駅の旗」ギャラリーレール＆ミニ真鍮列車インジケータ
  TsurikawaKensuiGame.prototype._buildStationFlagGallery = function () {
    var THREE = this.THREE;
    var MAT = this.MAT;

    this.flagGalleryGroup = new THREE.Group();
    // 左側鴨居の上（カメラから常に見やすい位置 x = -1.48, y = 2.04, z = 1.65 .. -2.6）
    this.flagGalleryGroup.position.set(-1.46, 2.05, 0.0);
    this.carriageGroup.add(this.flagGalleryGroup);

    // 真鍮のロング旗レールロッド
    var rodGeo = new THREE.CylinderGeometry(0.014, 0.014, 4.4, 14);
    rodGeo.rotateX(Math.PI * 0.5);
    var rodMesh = new THREE.Mesh(rodGeo, MAT.metalBrass);
    rodMesh.position.set(0.04, 0, -0.45);
    this.flagGalleryGroup.add(rodMesh);
    for (var fs = 0; fs < 8; fs++) {
      var sock = new THREE.Mesh(new THREE.TorusGeometry(0.020, 0.005, 10, 18), MAT.metalBrass);
      sock.position.set(0.05, 0, 1.52 - fs * 0.34);
      this.flagGalleryGroup.add(sock);
    }

    // 次駅までの進行を非言語で示す「小さな真鍮ミニ列車トークン」
    this.miniTrainToken = new THREE.Group();
    var locoBody = new THREE.Mesh(createBeveledExtrude(THREE, 0.055, 0.052, 0.11, 0.014, 0.006), MAT.metalBrass);
    var locoRoof = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.09, 14), MAT.woodWalnut);
    locoRoof.rotation.x = Math.PI * 0.5;
    locoRoof.position.y = 0.032;
    this.miniTrainToken.add(locoBody, locoRoof);
    this.miniTrainToken.position.set(0.06, 0.045, 1.55);
    this.flagGalleryGroup.add(this.miniTrainToken);
  };

  // 駅到着ごとに1本ずつ追加される3D駅の旗メッシュ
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

    // 真鍮の旗ブラケットと横向きミニ旗竿
    var bracket = new THREE.Mesh(new THREE.SphereGeometry(0.024, 14, 12), MAT.metalBrass);
    var mast = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.24, 12), MAT.woodWalnut);
    mast.rotation.z = -Math.PI * 0.42;
    mast.position.set(0.11, -0.02, 0);
    var finial = new THREE.Mesh(new THREE.SphereGeometry(0.015, 12, 10), MAT.metalBrass);
    finial.position.set(0.22, -0.05, 0);
    holder.add(bracket, mast, finial);

    // 垂れ下がる五角ペナント布（ベベル付き立体布メッシュ）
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

    // 無文字の立体モチーフ紋章
    var emblem = createFlagEmblemGroup(THREE, MAT, flagIndex);
    emblem.position.set(0.0, -0.145, 0.012);
    emblem.scale.set(0.85, 0.85, 0.85);
    clothGroup.add(emblem);

    holder.add(clothGroup);
    holder.scale.set(0.01, 0.01, 0.01); // 出現時にポップアップアニメーション
    this.flagGalleryGroup.add(holder);

    this.stationFlagMeshes.push({
      root: holder,
      cloth: clothGroup,
      appearProgress: 0.0,
      phase: flagIndex * 0.8
    });
  };

  // 主役つり革（多関節革ベルト＋面取り三角リング＋安全チャンス光オーラ）
  TsurikawaKensuiGame.prototype._buildHeroTsurikawa = function () {
    var THREE = this.THREE;
    var MAT = this.MAT;

    this.heroAnchorPos = new THREE.Vector3(-0.56, 2.24, 1.12);
    this.heroStrapRoot = new THREE.Group();
    this.heroStrapRoot.position.copy(this.heroAnchorPos);
    this.carriageGroup.add(this.heroStrapRoot);

    // パイプ留め具（旋盤金具）
    var clampMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.068, 20), MAT.metalBrass);
    clampMesh.rotation.x = Math.PI * 0.5;
    this.heroStrapRoot.add(clampMesh);

    // 4段連結の革ベルト（「ビヨン！」跳ね返り時に実際にしなって波打つ）
    this.strapBeltSegments = [];
    var parentNode = this.heroStrapRoot;
    for (var s = 0; s < 4; s++) {
      var segPivot = new THREE.Group();
      segPivot.position.set(0, s === 0 ? -0.02 : -0.068, 0);
      var segMesh = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.038, 0.074, 0.014, 0.007, 0.004),
        MAT.leatherStrap
      );
      segMesh.position.y = -0.034;
      segMesh.castShadow = true;
      segPivot.add(segMesh);
      parentNode.add(segPivot);
      this.strapBeltSegments.push(segPivot);
      parentNode = segPivot;
    }

    // つり革の三角握り輪と留めバックル
    this.heroRingGroup = new THREE.Group();
    this.heroRingGroup.position.set(0, -0.072, 0);
    parentNode.add(this.heroRingGroup);

    var buckleMesh = new THREE.Mesh(
      createBeveledExtrude(THREE, 0.052, 0.044, 0.028, 0.010, 0.005),
      MAT.metalBrass
    );
    buckleMesh.position.y = -0.005;
    this.heroRingGroup.add(buckleMesh);

    this.heroRingMesh = new THREE.Mesh(
      createRoundedTriangleRingGeometry(THREE, 1.16, 0.018),
      MAT.heroStrapRing
    );
    this.heroRingMesh.position.y = -0.105;
    this.heroRingMesh.castShadow = true;
    this.heroRingGroup.add(this.heroRingMesh);

    // 「乗客がこちらを見ていない間は大きく光って知らせる」立体光オーラリング群
    this.safeAuraGroup = new THREE.Group();
    this.safeAuraGroup.position.y = -0.115;
    this.heroRingGroup.add(this.safeAuraGroup);

    this.safeAuraInner = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.014, 16, 36), MAT.safeHaloGlow);
    this.safeAuraOuter = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.009, 14, 40), MAT.safeHaloGlow);
    this.safeAuraSphere = new THREE.Mesh(new THREE.SphereGeometry(0.18, 20, 16), MAT.safeHaloGlow);
    this.safeAuraGroup.add(this.safeAuraInner, this.safeAuraOuter, this.safeAuraSphere);

    // タッチ・ドラッグ判定用の透明ヒット球（指で触りやすい十分な大きさ）
    this.strapHitCollider = new THREE.Mesh(
      new THREE.SphereGeometry(0.36, 12, 10),
      MAT.effectRipple
    );
    this.strapHitCollider.position.y = -0.12;
    this.heroRingGroup.add(this.strapHitCollider);
  };

  // 主人公の多関節3Dモデル（懸垂するたび腕のLatheGeometryが太くたくましく育つ）
  TsurikawaKensuiGame.prototype._buildProtagonist = function () {
    var THREE = this.THREE;
    var MAT = this.MAT;

    this.protagonistBasePos = new THREE.Vector3(-0.56, 0.0, 1.14);
    this.protagonistRoot = new THREE.Group();
    this.protagonistRoot.position.copy(this.protagonistBasePos);
    this.protagonistRoot.rotation.y = 0.38;
    this.carriageGroup.add(this.protagonistRoot);

    // 足元の接触影（懸垂で体が浮くほど薄く小さくなり、3D高さを直感的に示す）
    this.protagonistShadowDisc = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.56), MAT.contactAO);
    this.protagonistShadowDisc.rotation.x = -Math.PI * 0.5;
    this.protagonistShadowDisc.position.set(this.protagonistBasePos.x, 0.006, this.protagonistBasePos.z);
    this.carriageGroup.add(this.protagonistShadowDisc);

    // 骨盤ピボット
    this.pelvisGroup = new THREE.Group();
    this.pelvisGroup.position.set(0, 0.84, 0);
    this.protagonistRoot.add(this.pelvisGroup);

    var hipMesh = new THREE.Mesh(new THREE.SphereGeometry(0.145, 22, 18), MAT.protagonistVest);
    hipMesh.scale.set(1.05, 0.82, 0.88);
    hipMesh.castShadow = true;
    this.pelvisGroup.add(hipMesh);

    // 左右の脚（太もも＋膝＋ふくらはぎ＋面取り革靴）
    this.legs = [];
    for (var side = -1; side <= 1; side += 2) {
      var hipJoint = new THREE.Group();
      hipJoint.position.set(side * 0.095, -0.02, 0);
      this.pelvisGroup.add(hipJoint);

      var thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.056, 0.40, 18), MAT.protagonistVest);
      thigh.position.y = -0.20;
      thigh.castShadow = true;
      hipJoint.add(thigh);

      var kneeJoint = new THREE.Group();
      kneeJoint.position.set(0, -0.40, 0);
      hipJoint.add(kneeJoint);

      var kneeCap = new THREE.Mesh(new THREE.SphereGeometry(0.056, 16, 12), MAT.protagonistVest);
      var calf = new THREE.Mesh(new THREE.CylinderGeometry(0.054, 0.044, 0.38, 18), MAT.protagonistVest);
      calf.position.y = -0.19;
      calf.castShadow = true;
      kneeJoint.add(kneeCap, calf);

      var shoe = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.095, 0.062, 0.185, 0.028, 0.012),
        MAT.leatherDarkShoe
      );
      shoe.position.set(0, -0.39, -0.035);
      shoe.castShadow = true;
      kneeJoint.add(shoe);

      this.legs.push({ hip: hipJoint, knee: kneeJoint, side: side });
    }

    // 胴体（旋盤Latheメッシュのシャツ＆通勤ベスト）
    this.torsoGroup = new THREE.Group();
    this.pelvisGroup.add(this.torsoGroup);

    var shirtTorso = new THREE.Mesh(createTorsoLathe(THREE, 0.52, 0.132, 0.172), MAT.protagonistShirt);
    shirtTorso.scale.set(1.08, 1.0, 0.80);
    shirtTorso.castShadow = true;

    var vestOverlay = new THREE.Mesh(createTorsoLathe(THREE, 0.45, 0.138, 0.176), MAT.protagonistVest);
    vestOverlay.scale.set(1.09, 1.0, 0.82);
    vestOverlay.position.y = 0.02;
    vestOverlay.castShadow = true;
    this.torsoGroup.add(shirtTorso, vestOverlay);

    // 首と頭部（丸みのある高分割球＋髪＋表情可動の目・眉・口・赤面ほっぺ）
    this.headGroup = new THREE.Group();
    this.headGroup.position.set(0, 0.58, 0);
    this.torsoGroup.add(this.headGroup);

    var neck = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.060, 0.10, 16), MAT.skinCharacter);
    neck.position.y = -0.03;
    var headSphere = new THREE.Mesh(new THREE.SphereGeometry(0.145, 28, 22), MAT.skinCharacter);
    headSphere.position.y = 0.095;
    headSphere.castShadow = true;

    var hairCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.152, 26, 20, 0, Math.PI * 2, 0, Math.PI * 0.58),
      MAT.hairDark
    );
    hairCap.position.set(0, 0.108, -0.018);
    hairCap.rotation.x = -0.34;
    hairCap.castShadow = true;

    var hairTuft = new THREE.Mesh(new THREE.SphereGeometry(0.058, 16, 12), MAT.hairDark);
    hairTuft.scale.set(1.3, 0.65, 1.1);
    hairTuft.position.set(0.02, 0.225, -0.08);
    this.headGroup.add(neck, headSphere, hairCap, hairTuft);

    // 顔パーツ（車内奥＝-Z / カメラ側＝+Z に向けて正面 +Z 側に配置し見やすくする）
    this.protagonistFace = this._attachExpressiveFace(this.headGroup, 0.142, true);

    // 左右の腕（2ボーンIK＋懸垂するたび太くなる上腕二頭筋＆前腕メッシュ！）
    this.upperArmLen = 0.28;
    this.foreArmLen = 0.27;
    this.arms = [];

    var upperGeo = createSculptedLimbLathe(THREE, this.upperArmLen, 0.044, 0.020);
    var foreGeo = createSculptedLimbLathe(THREE, this.foreArmLen, 0.038, 0.014);

    for (var aSide = -1; aSide <= 1; aSide += 2) {
      var shoulderPivot = new THREE.Group();
      shoulderPivot.position.set(aSide * 0.195, 0.46, 0.0);
      this.torsoGroup.add(shoulderPivot);

      // ロールアップしたシャツ袖カフス
      var rolledCuff = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.016, 14, 24), MAT.protagonistShirt);
      rolledCuff.rotation.x = Math.PI * 0.5;
      rolledCuff.position.y = -0.028;
      shoulderPivot.add(rolledCuff);

      var deltoidMesh = new THREE.Mesh(new THREE.SphereGeometry(0.055, 20, 16), MAT.skinCharacter);
      deltoidMesh.castShadow = true;
      var bicepsMesh = new THREE.Mesh(upperGeo, MAT.skinCharacter);
      bicepsMesh.castShadow = true;
      shoulderPivot.add(deltoidMesh, bicepsMesh);

      var elbowPivot = new THREE.Group();
      elbowPivot.position.set(0, -this.upperArmLen, 0);
      shoulderPivot.add(elbowPivot);

      var elbowSphere = new THREE.Mesh(new THREE.SphereGeometry(0.042, 16, 14), MAT.skinCharacter);
      var forearmMesh = new THREE.Mesh(foreGeo, MAT.skinCharacter);
      forearmMesh.castShadow = true;
      var fistMesh = new THREE.Mesh(new THREE.SphereGeometry(0.046, 18, 14), MAT.skinCharacter);
      fistMesh.position.y = -this.foreArmLen;
      fistMesh.scale.set(1.05, 0.92, 1.12);
      fistMesh.castShadow = true;
      elbowPivot.add(elbowSphere, forearmMesh, fistMesh);

      this.arms.push({
        side: aSide,
        shoulder: shoulderPivot,
        elbow: elbowPivot,
        deltoid: deltoidMesh,
        cuff: rolledCuff,
        biceps: bicepsMesh,
        forearm: forearmMesh,
        fist: fistMesh
      });
    }

    // 尻もち状態からタップで立ち上がるための主人公ヒットコライダー
    this.protagonistCollider = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8), MAT.effectRipple);
    this.protagonistCollider.position.set(0, 0.72, 0);
    this.protagonistRoot.add(this.protagonistCollider);
  };

  // キャラクター共通の非言語表情パーツ（白目・黒目・口・ほっぺ）
  TsurikawaKensuiGame.prototype._attachExpressiveFace = function (headGroup, radius, includeBlush) {
    var THREE = this.THREE;
    var MAT = this.MAT;
    var faceRoot = new THREE.Group();
    faceRoot.position.set(0, 0.095, 0);
    headGroup.add(faceRoot);

    var eyes = [];
    for (var s = -1; s <= 1; s += 2) {
      var eyeGroup = new THREE.Group();
      eyeGroup.position.set(s * 0.048, 0.015, radius * 0.92);
      var sclera = new THREE.Mesh(new THREE.SphereGeometry(0.022, 16, 14), MAT.eyeSclera);
      sclera.scale.set(1.0, 1.05, 0.65);
      var pupil = new THREE.Mesh(new THREE.SphereGeometry(0.012, 14, 12), MAT.eyePupil);
      pupil.position.z = 0.011;
      eyeGroup.add(sclera, pupil);
      faceRoot.add(eyeGroup);
      eyes.push({ group: eyeGroup, sclera: sclera, pupil: pupil });
    }

    // 鼻の小さな丸み
    var nose = new THREE.Mesh(new THREE.SphereGeometry(0.015, 12, 10), MAT.skinCharacter);
    nose.position.set(0, -0.006, radius * 1.01);
    faceRoot.add(nose);

    // 口（通常は穏やかな横長・驚いたときは丸く「あんぐり」開く）
    var mouth = new THREE.Mesh(new THREE.SphereGeometry(0.016, 14, 12), MAT.eyePupil);
    mouth.position.set(0, -0.044, radius * 0.93);
    mouth.scale.set(1.15, 0.35, 0.45);
    faceRoot.add(mouth);

    var cheeks = [];
    if (includeBlush) {
      for (var cs = -1; cs <= 1; cs += 2) {
        var cheek = new THREE.Mesh(new THREE.SphereGeometry(0.021, 12, 10), MAT.cheekBlush);
        cheek.position.set(cs * 0.078, -0.018, radius * 0.85);
        cheek.scale.set(1.1, 0.7, 0.35);
        cheek.visible = false;
        faceRoot.add(cheek);
        cheeks.push(cheek);
      }
    }

    return { root: faceRoot, eyes: eyes, mouth: mouth, cheeks: cheeks };
  };

  // 乗客6名（段階1で2名、段階2で6名）＋段階3の巡回車掌さんを構築し AttentionSystem に登録
  TsurikawaKensuiGame.prototype._buildPassengersAndConductor = function () {
    var MAT = this.MAT;

    // 核の指示文通りの段階設計：
    // 段階1（すいた車両）：2名（離れていてよそ見が長い）
    // 段階2（混んだ車両）：計6名（主人公の前後左右に立ち・座り、別々の周期でよそ見と振り向き）
    // 段階3（車掌さんが巡回する車両）：乗客6名 ＋ 通路を往復巡回する車掌さん1名
    var passengerSpecs = [
      {
        id: 'pax_stage1_window',
        minStage: 1,
        seated: false,
        pos: { x: 0.76, y: 0, z: -0.95 },
        clothMat: MAT.passengerClothTeal,
        hairMat: MAT.hairDark,
        hasBook: false,
        distractedDir: { x: 1.0, y: 0.05, z: -0.15 }, // 右の車窓の川・山を眺めている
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
        clothMat: MAT.passengerClothOchre,
        hairMat: MAT.hairChestnut,
        hasBook: false,
        distractedDir: { x: 0.25, y: -0.88, z: 0.35 }, // うとうと舟をこいで下を向いている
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
        clothMat: MAT.passengerClothPlum,
        hairMat: MAT.hairChestnut,
        hasBook: true,
        distractedDir: { x: -0.45, y: -0.82, z: -0.20 }, // 手元の本に目を落としている（主人公のすぐ近く！）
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
        clothMat: MAT.passengerClothOlive,
        hairMat: MAT.hairDark,
        hasBook: true,
        distractedDir: { x: 0.78, y: -0.55, z: -0.25 },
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
        clothMat: MAT.passengerClothTeal,
        hairMat: MAT.hairDark,
        hasBook: false,
        distractedDir: { x: 0.88, y: -0.35, z: 0.30 },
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
        clothMat: MAT.passengerClothOchre,
        hairMat: MAT.hairChestnut,
        hasBook: false,
        distractedDir: { x: -0.94, y: 0.06, z: -0.32 }, // 左車窓の川を見ている
        watchDir: { x: -0.08, y: 0.08, z: 0.99 },
        cyclePeriod: 7.9,
        cycleOffset: 2.0,
        watchDuty: 0.22,
        attentionRadius: 3.9
      }
    ];

    for (var i = 0; i < passengerSpecs.length; i++) {
      var spec = passengerSpecs[i];
      var eyeHeight = spec.seated ? 1.18 : 1.48;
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

      var rig = this._createObserverCharacterRig(spec, false);
      this.carriageGroup.add(rig.root);
      rig.observer = obs;
      this.passengerRigs.push(rig);
    }

    // 段階3：車掌さん（制帽＋濃紺制服＋通路巡回）
    var conductorSpec = {
      id: 'conductor_patrol',
      minStage: 3,
      seated: false,
      pos: { x: 0.04, y: 0, z: -4.4 },
      clothMat: MAT.conductorUniform,
      hairMat: MAT.hairDark,
      hasBook: false
    };
    var condObs = this.attention.addObserver({
      id: 'conductor_patrol',
      role: 'conductor',
      position: { x: 0.04, y: 1.52, z: -4.4 },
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

    this.conductorRig = this._createObserverCharacterRig(conductorSpec, true);
    this.conductorRig.observer = condObs;
    this.carriageGroup.add(this.conductorRig.root);
  };

  // 乗客・車掌の3Dメッシュ＋視線コーン扇形メッシュを構築
  TsurikawaKensuiGame.prototype._createObserverCharacterRig = function (spec, isConductor) {
    var THREE = this.THREE;
    var MAT = this.MAT;

    var root = new THREE.Group();
    root.position.set(spec.pos.x, 0, spec.pos.z);

    // 接地AO影
    var aoDisc = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.50), MAT.contactAO);
    aoDisc.rotation.x = -Math.PI * 0.5;
    aoDisc.position.y = 0.005;
    root.add(aoDisc);

    var bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    if (spec.seated) {
      // 着席姿勢
      var seatHip = new THREE.Mesh(new THREE.SphereGeometry(0.135, 18, 14), MAT.protagonistVest);
      seatHip.position.set(0, 0.52, 0);
      bodyGroup.add(seatHip);

      var seatSign = spec.pos.x < 0 ? 1 : -1;
      for (var ls = -1; ls <= 1; ls += 2) {
        var thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.052, 0.34, 14), MAT.protagonistVest);
        thigh.rotation.z = -seatSign * Math.PI * 0.46;
        thigh.position.set(seatSign * 0.14, 0.50, ls * 0.085);
        var calf = new THREE.Mesh(new THREE.CylinderGeometry(0.050, 0.042, 0.38, 14), MAT.protagonistVest);
        calf.position.set(seatSign * 0.30, 0.28, ls * 0.085);
        var shoe = new THREE.Mesh(createBeveledExtrude(THREE, 0.14, 0.055, 0.085, 0.02, 0.01), MAT.leatherDarkShoe);
        shoe.position.set(seatSign * 0.34, 0.05, ls * 0.085);
        bodyGroup.add(thigh, calf, shoe);
      }

      var seatedTorso = new THREE.Mesh(createTorsoLathe(THREE, 0.46, 0.125, 0.158), spec.clothMat);
      seatedTorso.position.y = 0.52;
      seatedTorso.castShadow = true;
      bodyGroup.add(seatedTorso);
    } else {
      // 立位・巡回姿勢
      var legPivots = [];
      for (var s = -1; s <= 1; s += 2) {
        var legPivot = new THREE.Group();
        legPivot.position.set(s * 0.085, 0.78, 0);
        var legCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.046, 0.72, 16), isConductor ? MAT.conductorUniform : MAT.protagonistVest);
        legCyl.position.y = -0.36;
        legCyl.castShadow = true;
        var stShoe = new THREE.Mesh(createBeveledExtrude(THREE, 0.088, 0.058, 0.17, 0.022, 0.01), MAT.leatherDarkShoe);
        stShoe.position.set(0, -0.74, 0.03);
        legPivot.add(legCyl, stShoe);
        bodyGroup.add(legPivot);
        legPivots.push(legPivot);
      }
      var standTorso = new THREE.Mesh(createTorsoLathe(THREE, 0.50, 0.128, 0.165), spec.clothMat);
      standTorso.position.y = 0.78;
      standTorso.scale.set(1.04, 1.0, 0.82);
      standTorso.castShadow = true;
      bodyGroup.add(standTorso);
      bodyGroup.userData.legPivots = legPivots;
    }

    var shoulderY = spec.seated ? 0.92 : 1.22;
    for (var as = -1; as <= 1; as += 2) {
      var armMesh = new THREE.Mesh(createSculptedLimbLathe(THREE, 0.42, 0.042, 0.008), spec.clothMat);
      armMesh.position.set(as * 0.175, shoulderY, 0);
      if (spec.hasBook) {
        armMesh.rotation.x = -0.55;
        armMesh.rotation.z = -as * 0.24;
      } else {
        armMesh.rotation.z = as * 0.08;
      }
      bodyGroup.add(armMesh);
    }

    // 読書中の乗客が持っている無文字の革装本
    if (spec.hasBook) {
      var book = new THREE.Mesh(createBeveledExtrude(THREE, 0.18, 0.14, 0.026, 0.012, 0.005), MAT.leatherStrap);
      book.position.set(0, shoulderY - 0.22, 0.22);
      book.rotation.x = -0.65;
      bodyGroup.add(book);
    }

    // 車掌さんの金ボタン装飾
    if (isConductor) {
      for (var b = 0; b < 3; b++) {
        var btn = new THREE.Mesh(new THREE.SphereGeometry(0.013, 10, 8), MAT.metalBrass);
        btn.position.set(0, 0.96 + b * 0.10, 0.135);
        bodyGroup.add(btn);
      }
    }

    // 首と頭部（視線ベクトル gazeDir に完全同期して3D回転する！）
    var headPivot = new THREE.Group();
    headPivot.position.set(0, spec.seated ? 1.04 : 1.34, 0);
    bodyGroup.add(headPivot);

    var headBall = new THREE.Mesh(new THREE.SphereGeometry(0.132, 24, 20), MAT.skinCharacter);
    headBall.position.y = 0.095;
    headBall.castShadow = true;
    headPivot.add(headBall);

    if (isConductor) {
      // 車掌さんの制帽（旋盤クラウン＋真鍮帯＋黒革バイザー）
      var capCrown = new THREE.Mesh(createConductorCapLathe(THREE), MAT.conductorUniform);
      capCrown.position.set(0, 0.175, 0);
      capCrown.castShadow = true;
      var goldBand = new THREE.Mesh(new THREE.TorusGeometry(0.119, 0.009, 10, 26), MAT.metalBrass);
      goldBand.rotation.x = Math.PI * 0.5;
      goldBand.position.set(0, 0.192, 0);
      var emblemPin = new THREE.Mesh(new THREE.SphereGeometry(0.017, 12, 10), MAT.metalBrass);
      emblemPin.position.set(0, 0.212, 0.122);
      var visor = new THREE.Mesh(createBeveledExtrude(THREE, 0.18, 0.016, 0.095, 0.03, 0.005), MAT.leatherDarkShoe);
      visor.position.set(0, 0.178, 0.115);
      visor.rotation.x = 0.22;
      headPivot.add(capCrown, goldBand, emblemPin, visor);
    } else {
      var paxHair = new THREE.Mesh(
        new THREE.SphereGeometry(0.139, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.58),
        spec.hairMat
      );
      paxHair.position.set(0, 0.105, -0.01);
      paxHair.rotation.x = -0.18;
      headPivot.add(paxHair);
    }

    var face = this._attachExpressiveFace(headPivot, 0.128, false);

    // 視線方向と注意範囲を非言語で可視化する半透明3D視線扇形コーン
    var coneShape = new THREE.Shape();
    coneShape.moveTo(0, 0);
    var fanRadius = isConductor ? 2.1 : 1.65;
    var fanHalf = isConductor ? 0.50 : 0.42;
    for (var fi = 0; fi <= 16; fi++) {
      var fa = -fanHalf + (fi / 16) * (fanHalf * 2);
      coneShape.lineTo(Math.sin(fa) * fanRadius, Math.cos(fa) * fanRadius);
    }
    coneShape.closePath();
    var coneGeo = new THREE.ShapeGeometry(coneShape);
    coneGeo.rotateX(-Math.PI * 0.5); // +Z 方向へ広がる水平扇形
    // ShapeGeometry の (x, y) -> rotateX(-90deg) で (x, 0, -y) になるので +Z に向けるため反転回転
    coneGeo.rotateY(Math.PI);

    var gazeConeSafeMesh = new THREE.Mesh(coneGeo, MAT.gazeConeSafe);
    var gazeConeWarnMesh = new THREE.Mesh(coneGeo, MAT.gazeConeWarn);
    gazeConeWarnMesh.visible = false;

    var gazeConePivot = new THREE.Group();
    gazeConePivot.position.set(0, 0.025, 0);
    gazeConePivot.add(gazeConeSafeMesh, gazeConeWarnMesh);
    root.add(gazeConePivot);

    return {
      root: root,
      body: bodyGroup,
      headPivot: headPivot,
      face: face,
      gazeConePivot: gazeConePivot,
      gazeConeSafeMesh: gazeConeSafeMesh,
      gazeConeWarnMesh: gazeConeWarnMesh,
      isConductor: isConductor,
      seated: spec.seated
    };
  };

  // コンボ光輪・空振り埃リング・尻もち衝撃波・注意伝播アークなどの非言語3Dエフェクト群
  TsurikawaKensuiGame.prototype._buildFeedbackEffects = function () {
    var THREE = this.THREE;
    var MAT = this.MAT;

    // 溜まるもの③（連鎖可視化）：連続成功コンボ数に応じてつり革周囲を公転する黄金リング群
    this.comboHaloGroup = new THREE.Group();
    this.comboHaloGroup.position.set(-0.56, 2.02, 1.12);
    this.carriageGroup.add(this.comboHaloGroup);

    for (var i = 0; i < 5; i++) {
      var ring = new THREE.Mesh(new THREE.TorusGeometry(0.24 + i * 0.055, 0.008, 12, 32), MAT.comboGoldRing);
      ring.visible = false;
      this.comboHaloGroup.add(ring);
      this.comboHaloMeshes.push(ring);
    }

    // 空振り（STATE_WHIFF_SLIP）時の足元ふわっと埃リング
    this.whiffDustRing = new THREE.Mesh(new THREE.RingGeometry(0.14, 0.28, 28), MAT.comboGoldRing);
    this.whiffDustRing.rotation.x = -Math.PI * 0.5;
    this.whiffDustRing.position.set(-0.56, 0.018, 1.14);
    this.whiffDustRing.visible = false;
    this.carriageGroup.add(this.whiffDustRing);
    this.whiffDustTimer = 0.0;

    // 横過負荷尻もち落下（STATE_OVERLOAD_SWING_FALL）時の床衝撃トーラス
    this.fallImpactRing = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.022, 14, 36), MAT.gazeConeWarn);
    this.fallImpactRing.rotation.x = Math.PI * 0.5;
    this.fallImpactRing.position.set(-0.56, 0.03, 1.14);
    this.fallImpactRing.visible = false;
    this.carriageGroup.add(this.fallImpactRing);
    this.fallImpactTimer = 0.0;

    // 目撃「ビヨン！」時のバネ残像リング
    this.boingCoilRing = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.012, 12, 32), MAT.gazeConeWarn);
    this.boingCoilRing.position.set(-0.56, 2.04, 1.12);
    this.boingCoilRing.visible = false;
    this.carriageGroup.add(this.boingCoilRing);

    // 近隣乗客への注意伝播を空間で示す半透明アンバー波紋リング（最大6本プール）
    for (var p = 0; p < 6; p++) {
      var arcBar = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.0, 10), MAT.gazeConeWarn);
      arcBar.visible = false;
      this.carriageGroup.add(arcBar);
      this.propagationArcs.push(arcBar);
    }
  };

  TsurikawaKensuiGame.prototype._syncStageActivation = function () {
    this.attention.setStageActivation(this.state.carStage);
    for (var i = 0; i < this.passengerRigs.length; i++) {
      var pr = this.passengerRigs[i];
      pr.root.visible = pr.observer.active;
    }
    if (this.conductorRig) {
      this.conductorRig.root.visible = this.conductorRig.observer.active;
    }
  };

  // ============================================================================
  // タップ＆ドラッグ操作イベントと直接変数評価による状態遷移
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

    // 状態ごとの「次に実行可能な操作」分岐
    if (this.state.requiresStandUpInput && (hit === 'protagonist' || hit === 'strap')) {
      this.input.mode = 'standup';
      return;
    }

    if (this.state.canSteadyBouncingStrap && hit === 'strap') {
      this.input.mode = 'steady';
      // 跳ねているつり革をタップで素早く押さえて鎮める専用操作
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
      // 背景ドラッグで透視カメラを3Dオービット回転させ、車掌や乗客の視線を立体的に確認できる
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
      // 下方向ドラッグ量と横方向ドラッグ量を連続正規化パラメータとして取得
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
      // 尻もち状態からタップまたは上ドラッグ（dy <= 24）で立ち上がり完了
      if (dy <= 24) {
        this._recoverFromFloorFall();
      }
    } else if (mode === 'strap' && this.state.actionStateId === 'STATE_PULLING') {
      // 離した瞬間の入力パラメータで到達状態を決定論的に評価する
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
   * 入力変数を直接評価し、4種の排他的到達状態へ分岐させる中核評価関数
   * 自動補正は一切行わず、表示要素構成・物理論理ステータス・次に実行可能な操作を変化させる
   */
  TsurikawaKensuiGame.prototype.evaluateAttemptOutcome = function (params) {
    var dragPull = params.dragPullRatio || 0;
    var dragLat = params.dragLateralRatio || 0;
    var holdSec = params.holdSec || 0;
    var lift = params.bodyLiftAtRelease || 0;
    var repsDone = params.repsInHold || 0;
    var peakDet = params.peakDetection || 0;

    // 合成引きインパルス（長押しまたは下方向ドラッグの大きい方）
    var pullImpulse = Math.max(dragPull, holdSec * 1.15);

    // 分岐1：過負荷横引きによるバランス破綻・尻もち落下（目標不成立状態・自動補正なし）
    if (Math.abs(dragLat) >= 0.75 && pullImpulse >= 0.35) {
      this._enterOverloadSwingFall(dragLat);
      return 'STATE_OVERLOAD_SWING_FALL';
    }

    // 分岐2：乗客・車掌の注意伝播による目撃発覚・「ビヨン！」跳ね返り（目標不成立状態・自動補正なし）
    if (peakDet >= 1.0 && (lift >= 0.15 || pullImpulse >= 0.35)) {
      this._enterSpottedBoing();
      return 'STATE_SPOTTED_BOING';
    }

    // 分岐3：適正な垂直引き／長押し＋見つかる前の安全な離しによる懸垂成功（目標成立状態）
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

    // 分岐4：浅引き・短タップによる未達空振り（目標不成立状態・自動補正なし）
    this._enterWhiffSlip();
    return 'STATE_WHIFF_SLIP';
  };

  // 懸垂1回成立時の蓄積＆多段連鎖（腕の肥大化 → コンボ光輪 → 駅進行加速 → 駅の旗掲揚 → 車両段階進行）
  TsurikawaKensuiGame.prototype._completeOneCleanRep = function () {
    this.state.completedReps += 1;
    this.state.repsInCurrentHold += 1;
    this.state.repStreak += 1;
    this.state.armBulkLevel = Math.min(12.0, this.state.armBulkLevel + 1.0);
    this.state.repPulseTimer = 0.28;

    this._refreshComboHalos();
    this.audio.playRepPump(this.state.repStreak);

    // 連続コンボ（repStreak）が高いほど駅への進行が大きく加速する連鎖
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

      // 駅ホーム到着＆ドア開閉演出
      this.state.stationStopTimer = 2.6;
      this.stationPlatformGroup.position.z = 8.5;

      // 旗の本数に応じた3段階車両進行（核の指示文通り：すいた車両 → 混んだ車両 → 車掌さんが巡回する車両）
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

    // つり革が「ビヨン！」と天井近くへ跳ね上がるため、落ち着くかタップで鎮めるまで次の懸垂掴みは不可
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

    // 床に尻もちをついた状態：主人公をタップ／上ドラッグして立ち上がらせるまでつり革は掴めない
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
  // 毎フレーム更新（物理・視線注意伝播・アニメーション・透視カメラ遠近更新）
  // ============================================================================
  TsurikawaKensuiGame.prototype.update = function (dt) {
    var safeDt = clamp(dt, 0.001, 0.065);
    this.elapsed += safeDt;
    var st = this.state;

    // 1. ポインタ押下中の連続入力評価（過負荷横引き破綻のリアルタイム検出と懸垂リフト更新）
    st.prevBodyLift = st.bodyLift;

    if (this.input.active && this.input.mode === 'strap' && st.actionStateId === 'STATE_PULLING') {
      this.input.holdSec += safeDt;
      st.lateralOffset = lerp(st.lateralOffset, this.input.dragLateralRatio * 0.65, clamp(12 * safeDt, 0, 1));

      // 横方向へ無理に引っ張りすぎた瞬間にリアルタイムでグリップ破綻 → 尻もち落下へ遷移
      var liveImpulse = Math.max(this.input.dragPullRatio, this.input.holdSec * 1.15);
      if (Math.abs(this.input.dragLateralRatio) >= 0.75 && liveImpulse >= 0.35) {
        this._enterOverloadSwingFall(this.input.dragLateralRatio);
      } else {
        // 押し続ける（ホールド）だけでもリズミカルに連続懸垂し、下ドラッグでさらに素早く深く引ける
        st.autoHoldCyclePhase += safeDt * 1.42;
        var holdWave = st.autoHoldCyclePhase < 0.72
          ? (st.autoHoldCyclePhase / 0.72)
          : (0.26 + 0.74 * (0.5 - 0.5 * Math.cos((st.autoHoldCyclePhase - 0.72) * Math.PI * 2.0)));
        var directDragLift = clamp(this.input.dragPullRatio * 1.12, 0, 1.0);
        var targetLift = Math.max(clamp(holdWave, 0, 1), directDragLift);

        st.bodyLift = lerp(st.bodyLift, targetLift, clamp(11.5 * safeDt, 0, 1));

        // 顎がつり革の高さ（>= 0.78）に達するたび懸垂1回成立、少し下がると次回のカウントが装填される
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

    // 2. 独立モジュール AttentionSystem による視線コーン・注意収集・近隣乗客への注意伝播ステップ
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
      // 懸垂中に誰かの気づきが1.0に達したら即座に目撃発覚 → つり革「ビヨン！」へ遷移
      if (attReport.maxNoticeLevel >= 1.0 && st.bodyLift >= 0.15) {
        this._enterSpottedBoing();
      }
    }

    // 3. 「ビヨン！」バネ跳ね物理と再掴み復帰の更新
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

    // つり革の減衰バネ振動
    var springK = 68.0;
    var dampY = 4.4;
    st.strapBounceVelY += (-springK * st.strapBounceY - dampY * st.strapBounceVelY) * safeDt;
    st.strapBounceY += st.strapBounceVelY * safeDt;

    st.strapSwingVelX += (-38.0 * st.strapSwingX - 3.6 * st.strapSwingVelX) * safeDt;
    st.strapSwingX += st.strapSwingVelX * safeDt;

    // 4. 電車の走行スクロール・揺れ・駅ホーム到着＆ドア開閉
    if (st.stationStopTimer > 0) {
      st.stationStopTimer = Math.max(0, st.stationStopTimer - safeDt);
      st.trainSpeed = lerp(st.trainSpeed, 0.15, clamp(4.0 * safeDt, 0, 1));
      var openTarget = (st.stationStopTimer > 0.55 && st.stationStopTimer < 2.15) ? 1.0 : 0.0;
      st.doorOpenAmount = lerp(st.doorOpenAmount, openTarget, clamp(6.5 * safeDt, 0, 1));
    } else {
      st.trainSpeed = lerp(st.trainSpeed, 1.0, clamp(2.5 * safeDt, 0, 1));
      st.doorOpenAmount = lerp(st.doorOpenAmount, 0.0, clamp(6.5 * safeDt, 0, 1));
      // 自然走行でも少しずつ駅へ進む
      this._advanceStationJourney(safeDt * 0.018 * st.trainSpeed);
    }

    for (var di = 0; di < this.slidingDoors.length; di++) {
      var dObj = this.slidingDoors[di];
      dObj.mesh.position.z = dObj.baseZ + dObj.dir * st.doorOpenAmount * 0.48;
    }

    this.audio.updateTrainClatter(safeDt, st.trainSpeed);
    this._updateExteriorScroll(safeDt);

    // 車両の心地よい3D揺れ
    var rollSway = Math.sin(this.elapsed * 2.3) * 0.008 * st.trainSpeed + Math.sin(this.elapsed * 5.7) * 0.003 * st.trainSpeed;
    var bobSway = Math.abs(Math.sin(this.elapsed * 6.4)) * 0.007 * st.trainSpeed;
    this.carriageGroup.rotation.z = rollSway;
    this.carriageGroup.position.y = bobSway;

    // 5. 主役つり革・安全光オーラ・主人公の筋肉肥大＆IK・乗客と車掌・透視カメラの更新
    this._updateHeroStrapAndGlow(safeDt, attReport);
    this._updateProtagonistRig(safeDt);
    this._updateObserversVisuals(safeDt);
    this._updateFlagsAndEffects(safeDt);
    this._updatePerspectiveCamera(safeDt);
  };

  TsurikawaKensuiGame.prototype._updateExteriorScroll = function (dt) {
    var scrollSpeed = 12.5 * this.state.trainSpeed;
    this.state.worldScrollZ += scrollSpeed * dt;

    // 水面の波スクロール
    if (this.TEX && this.TEX.waterRiver && this.TEX.waterRiver.map) {
      this.TEX.waterRiver.map.offset.y -= dt * 0.85 * this.state.trainSpeed;
      this.TEX.waterRiver.bumpMap.offset.y -= dt * 0.85 * this.state.trainSpeed;
    }

    if (this.stationPlatformGroup.position.z > -45) {
      this.stationPlatformGroup.position.z -= scrollSpeed * dt;
    }

    var dummy = new this.THREE.Object3D();
    var span = 115.2;

    for (var i = 0; i < this.sleeperBaseZ.length; i++) {
      var z = ((this.sleeperBaseZ[i] - this.state.worldScrollZ + 64) % span);
      if (z < 0) z += span;
      z -= 64;
      dummy.position.set(0, -0.71, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      this.sleeperInstanced.setMatrixAt(i, dummy.matrix);
    }
    this.sleeperInstanced.instanceMatrix.needsUpdate = true;

    for (var t = 0; t < this.treeTransformList.length; t++) {
      var tr = this.treeTransformList[t];
      var tz = ((tr.z - this.state.worldScrollZ + 58) % span);
      if (tz < 0) tz += span;
      tz -= 58;
      var sc = tr.scale;

      dummy.position.set(tr.x, -0.82 + 0.9 * sc, tz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      this.treeTrunkInstanced.setMatrixAt(t, dummy.matrix);

      dummy.position.set(tr.x, -0.82 + 2.05 * sc, tz);
      dummy.scale.set(sc * 1.12, sc * 0.92, sc * 1.08);
      dummy.updateMatrix();
      this.treeLushInstanced.setMatrixAt(t, dummy.matrix);

      if (t < 28) {
        dummy.position.set(tr.x + 0.32 * sc, -0.82 + 1.72 * sc, tz + 0.25);
        dummy.scale.set(sc * 0.78, sc * 0.72, sc * 0.78);
        dummy.updateMatrix();
        this.treeAutumnInstanced.setMatrixAt(t, dummy.matrix);
      }
    }
    this.treeTrunkInstanced.instanceMatrix.needsUpdate = true;
    this.treeLushInstanced.instanceMatrix.needsUpdate = true;
    this.treeAutumnInstanced.instanceMatrix.needsUpdate = true;

    for (var r = 0; r < this.rockTransformList.length; r++) {
      var rk = this.rockTransformList[r];
      var rz = ((rk.z - this.state.worldScrollZ + 56) % span);
      if (rz < 0) rz += span;
      rz -= 56;
      dummy.position.set(rk.x, -0.76 + rk.scale * 0.14, rz);
      dummy.rotation.set(rk.rot * 0.5, rk.rot, 0.2);
      dummy.scale.set(rk.scale * 1.3, rk.scale * 0.75, rk.scale);
      dummy.updateMatrix();
      this.rockInstanced.setMatrixAt(r, dummy.matrix);
    }
    this.rockInstanced.instanceMatrix.needsUpdate = true;

    // 背景21個のつり革の揺れ更新
    for (var b = 0; b < this.bgStrapAnchors.length; b++) {
      var anc = this.bgStrapAnchors[b];
      var swayAngle = Math.sin(this.elapsed * 2.5 + anc.phase) * 0.065 * this.state.trainSpeed;
      dummy.position.set(anc.x + Math.sin(swayAngle) * 0.11, anc.y - 0.12, anc.z);
      dummy.rotation.set(0, 0, swayAngle);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      this.bgStrapBeltInstanced.setMatrixAt(b, dummy.matrix);

      dummy.position.set(anc.x + Math.sin(swayAngle) * 0.28, anc.y - 0.31, anc.z);
      dummy.rotation.set(0, 0, swayAngle * 1.15);
      dummy.updateMatrix();
      this.bgStrapRingInstanced.setMatrixAt(b, dummy.matrix);
    }
    this.bgStrapBeltInstanced.instanceMatrix.needsUpdate = true;
    this.bgStrapRingInstanced.instanceMatrix.needsUpdate = true;
  };

  TsurikawaKensuiGame.prototype._updateHeroStrapAndGlow = function (dt, attReport) {
    var st = this.state;
    var trainSway = Math.sin(this.elapsed * 2.4) * 0.045 * st.trainSpeed;

    // 4段ベルトの曲がり＆伸縮（懸垂中はピンと張り、「ビヨン！」時は大きく跳ねて波打つ）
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

    // 「乗客がこちらを見ていない間は大きく光って知らせる」オーラ更新
    var safe = attReport.safeOpportunityLevel;
    var pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 4.6);
    var showSafeGlow = st.canGrabStrap && safe > 0.38;

    this.safeAuraGroup.visible = showSafeGlow;
    if (showSafeGlow) {
      var glowStrength = clamp((safe - 0.38) / 0.52, 0, 1);
      var sInner = 0.92 + 0.22 * glowStrength + 0.10 * pulse * glowStrength;
      var sOuter = 1.0 + 0.42 * glowStrength + 0.20 * pulse * glowStrength;
      this.safeAuraInner.scale.set(sInner, sInner, sInner);
      this.safeAuraOuter.scale.set(sOuter, sOuter, sOuter);
      this.safeAuraSphere.scale.set(sInner, sInner, sInner);
      this.MAT.safeHaloGlow.opacity = (0.14 + 0.36 * glowStrength) * (0.78 + 0.22 * pulse);

      // 誰かが振り向く予兆があるときは光が琥珀〜橙へ寄って収束する
      if (attReport.preTurnWarningLevel > 0.25) {
        this.MAT.safeHaloGlow.color.setHex(0xff9238);
      } else {
        this.MAT.safeHaloGlow.color.setHex(0xffdb66);
      }
      this.MAT.heroStrapRing.emissiveIntensity = 0.18 + 0.55 * glowStrength * (0.8 + 0.2 * pulse);
      this.safeOpportunityLight.intensity = 0.3 + 1.35 * glowStrength;
    } else {
      this.MAT.heroStrapRing.emissiveIntensity = 0.08;
      this.safeOpportunityLight.intensity = 0.15;
    }
  };

  TsurikawaKensuiGame.prototype._updateProtagonistRig = function (dt) {
    var THREE = this.THREE;
    var st = this.state;

    // 1. 懸垂回数（armBulkLevel）に応じた3D腕メッシュの太さ成長＋引き上げ中のパンプ膨張
    var permBulk = 1.0 + 0.135 * Math.min(st.armBulkLevel, 10) + (st.repPulseTimer > 0 ? 0.18 : 0.0);
    var activeFlex = 1.0 + 0.20 * st.bodyLift;
    var bicepRadial = permBulk * activeFlex;
    var foreRadial = (1.0 + 0.095 * Math.min(st.armBulkLevel, 10)) * (1.0 + 0.10 * st.bodyLift);
    var shoulderRadial = 1.0 + 0.085 * Math.min(st.armBulkLevel, 10);

    for (var a = 0; a < this.arms.length; a++) {
      var arm = this.arms[a];
      arm.biceps.scale.set(bicepRadial, 1.0, bicepRadial);
      arm.forearm.scale.set(foreRadial, 1.0, foreRadial);
      arm.deltoid.scale.set(shoulderRadial, shoulderRadial, shoulderRadial);
      arm.cuff.scale.set(shoulderRadial * 1.03, shoulderRadial * 1.03, 1.0);
    }

    // 2. 姿勢状態ごとの体位置・膝曲げ・表情・接触影スケール
    var liftHeight = st.bodyLift * 0.48;
    var rootX = this.protagonistBasePos.x + st.lateralOffset * 0.22;
    var rootY = liftHeight;

    if (st.postureState === 'FLOOR_SIT_FALL') {
      // 尻もち姿勢：床にぺたんと座り込み、両脚を前へ投げ出す
      this.protagonistRoot.position.set(rootX, 0.0, this.protagonistBasePos.z);
      this.pelvisGroup.position.set(0, 0.22, 0.04);
      this.torsoGroup.rotation.set(-0.22, 0, Math.sin(this.elapsed * 5.0) * 0.05);
      for (var lf = 0; lf < this.legs.length; lf++) {
        this.legs[lf].hip.rotation.set(-1.38, this.legs[lf].side * 0.26, 0);
        this.legs[lf].knee.rotation.set(0.28, 0, 0);
      }
    } else if (st.postureState === 'FLUSTERED_CROUCH') {
      // 目撃されて慌てて屈んだ照れ姿勢
      this.protagonistRoot.position.set(rootX, 0.0, this.protagonistBasePos.z);
      this.pelvisGroup.position.set(0, 0.70, 0);
      this.torsoGroup.rotation.set(0.18, Math.sin(this.elapsed * 14) * 0.08, 0);
      for (var lc = 0; lc < this.legs.length; lc++) {
        this.legs[lc].hip.rotation.set(-0.42, 0, 0);
        this.legs[lc].knee.rotation.set(0.76, 0, 0);
      }
    } else {
      // 通常立位または懸垂引き上げ姿勢
      var stumbleBob = st.stumbleTimer > 0 ? Math.sin(st.stumbleTimer * 26) * 0.035 : 0;
      this.protagonistRoot.position.set(rootX, rootY + stumbleBob, this.protagonistBasePos.z);
      this.pelvisGroup.position.set(0, 0.84, 0);
      this.torsoGroup.rotation.set(-0.14 * st.bodyLift, 0, -st.lateralOffset * 0.18);

      // 懸垂で体が浮くにつれて膝をキュッと曲げるアスレチックなフォーム
      var hipBend = -0.52 * st.bodyLift;
      var kneeBend = 1.08 * st.bodyLift;
      for (var lp = 0; lp < this.legs.length; lp++) {
        this.legs[lp].hip.rotation.set(hipBend, 0, this.legs[lp].side * 0.04);
        this.legs[lp].knee.rotation.set(kneeBend, 0, 0);
      }
    }

    // 接触影（AO）：足が床から浮くほど薄く小さくなる
    var shadowScale = clamp(1.0 - st.bodyLift * 0.48, 0.42, 1.15);
    if (st.postureState === 'FLOOR_SIT_FALL') shadowScale = 1.28;
    this.protagonistShadowDisc.position.x = rootX;
    this.protagonistShadowDisc.scale.set(shadowScale, shadowScale, 1);

    // 主人公の表情（照れ赤面ほっぺ・力み顔・涼しい顔）
    var showBlush = (st.postureState === 'FLUSTERED_CROUCH' || st.postureState === 'FLOOR_SIT_FALL');
    for (var ck = 0; ck < this.protagonistFace.cheeks.length; ck++) {
      this.protagonistFace.cheeks[ck].visible = showBlush;
    }
    if (showBlush) {
      this.protagonistFace.mouth.scale.set(0.85, 0.95, 0.5);
    } else if (st.bodyLift > 0.35) {
      this.protagonistFace.mouth.scale.set(1.35, 0.55, 0.5);
    } else {
      this.protagonistFace.mouth.scale.set(1.1, 0.32, 0.45);
    }

    // 3. 両腕の3D 2ボーンIK更新
    this.carriageGroup.updateMatrixWorld(true);
    var ringWorld = new THREE.Vector3();
    this.heroRingMesh.getWorldPosition(ringWorld);

    for (var idx = 0; idx < this.arms.length; idx++) {
      var armObj = this.arms[idx];
      var sSide = armObj.side;
      var shoulderWorld = new THREE.Vector3();
      armObj.shoulder.getWorldPosition(shoulderWorld);

      var handTarget = new THREE.Vector3();
      if (st.postureState === 'FLOOR_SIT_FALL') {
        // 尻もち時は床近くへ手をつく
        handTarget.set(shoulderWorld.x + sSide * 0.14, shoulderWorld.y - 0.38, shoulderWorld.z + 0.16);
      } else if (st.postureState === 'FLUSTERED_CROUCH') {
        // 見られた直後は慌てて胸の前で手を下ろす
        handTarget.set(shoulderWorld.x + sSide * 0.05, shoulderWorld.y - 0.24, shoulderWorld.z + 0.20);
      } else if (st.actionStateId === 'STATE_PULLING') {
        // 懸垂中は両手でつり革の三角リング左右をしっかり握る！
        handTarget.set(ringWorld.x + sSide * 0.068, ringWorld.y - 0.03, ringWorld.z);
      } else {
        // 何食わぬ顔で待機中：片手（左手 sSide = -1）はつり革に軽く添え、もう片手は自然に下ろす
        if (sSide === -1) {
          handTarget.set(ringWorld.x - 0.03, ringWorld.y - 0.04, ringWorld.z);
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

  // 乗客と巡回車掌の3D視線回転・予備動作・驚愕顔・注意伝播リングの更新
  TsurikawaKensuiGame.prototype._updateObserversVisuals = function (dt) {
    var allRigs = this.passengerRigs.slice();
    if (this.conductorRig) allRigs.push(this.conductorRig);

    for (var i = 0; i < allRigs.length; i++) {
      var rig = allRigs[i];
      var obs = rig.observer;
      if (!obs || !obs.active) continue;

      // 車掌の移動位置と歩行アニメーション同期
      if (rig.isConductor) {
        rig.root.position.set(obs.position.x, 0, obs.position.z);
        var legs = rig.body.userData.legPivots;
        if (legs && obs.patrolPauseTimer <= 0 && obs.shockTimer <= 0) {
          var stride = Math.sin(this.elapsed * 7.2) * 0.42;
          legs[0].rotation.x = stride;
          legs[1].rotation.x = -stride;
        } else if (legs) {
          legs[0].rotation.x = 0;
          legs[1].rotation.x = 0;
        }
      }

      // 視線ベクトル gazeDir に合わせて頭部と床視線コーンを回転
      var yaw = Math.atan2(obs.gazeDir.x, obs.gazeDir.z);
      var pitch = -Math.asin(clamp(obs.gazeDir.y, -0.85, 0.85));

      // 振り向く直前の予備動作（肩・頭のピクつき、記号なし！）
      var twitch = obs.status === 'PRE_TURN' ? Math.sin(this.elapsed * 28.0) * 0.065 : 0;
      rig.headPivot.rotation.set(pitch * 0.72, yaw + twitch, twitch * 0.6);
      rig.gazeConePivot.rotation.y = yaw;

      // 注意度に応じた視線コーンの色切替とコミカルな驚愕表情
      var isWarn = obs.noticeLevel >= 0.25 || obs.status === 'PRE_TURN' || obs.status === 'SPOTTED';
      rig.gazeConeSafeMesh.visible = !isWarn;
      rig.gazeConeWarnMesh.visible = isWarn;

      if (obs.status === 'SPOTTED' || obs.shockTimer > 0) {
        // コミカルに目玉が飛び出し口があんぐり開く驚きリアクション（失敗・ゲームオーバーにはしない）
        var pop = 1.68 + Math.sin(this.elapsed * 22.0) * 0.14;
        for (var e = 0; e < rig.face.eyes.length; e++) {
          rig.face.eyes[e].sclera.scale.set(pop, pop * 1.08, 1.15);
          rig.face.eyes[e].pupil.scale.set(0.72, 0.72, 0.8);
        }
        rig.face.mouth.scale.set(1.25, 1.55, 0.8);
        rig.body.rotation.x = -0.14;
      } else {
        var widen = 1.0 + obs.noticeLevel * 0.35;
        for (var e2 = 0; e2 < rig.face.eyes.length; e2++) {
          rig.face.eyes[e2].sclera.scale.set(widen, widen * 1.05, 0.65);
          rig.face.eyes[e2].pupil.scale.set(1.0, 1.0, 1.0);
        }
        rig.face.mouth.scale.set(1.1, 0.35 + obs.noticeLevel * 0.3, 0.45);
        rig.body.rotation.x = twitch * 0.4;
      }
    }

    // 近隣乗客への注意伝播リンクの3D可視化（乗客から乗客へ伝わるアンバー光バー）
    var links = this.attention.propagationLinks;
    for (var p = 0; p < this.propagationArcs.length; p++) {
      var bar = this.propagationArcs[p];
      if (p < links.length) {
        var lnk = links[p];
        var ax = lnk.fromPos.x, ay = lnk.fromPos.y + 0.12, az = lnk.fromPos.z;
        var bx = lnk.toPos.x, by = lnk.toPos.y + 0.12, bz = lnk.toPos.z;
        var mx = (ax + bx) * 0.5, my = (ay + by) * 0.5, mz = (az + bz) * 0.5;
        var dist = Math.hypot(bx - ax, by - ay, bz - az);

        bar.visible = true;
        bar.position.set(mx, my, mz);
        bar.scale.set(1 + lnk.strength, dist, 1 + lnk.strength);
        var dir = new this.THREE.Vector3(bx - ax, by - ay, bz - az).normalize();
        bar.quaternion.setFromUnitVectors(new this.THREE.Vector3(0, 1, 0), dir);
      } else {
        bar.visible = false;
      }
    }
  };

  TsurikawaKensuiGame.prototype._updateFlagsAndEffects = function (dt) {
    // 駅の旗レール上のミニ列車トークン進行位置更新
    var nextSlotZ = 1.52 - Math.min(this.state.flagsCount, 11) * 0.34;
    var segEndZ = nextSlotZ - 0.34;
    this.miniTrainToken.position.z = lerp(nextSlotZ, segEndZ, clamp(this.state.stationProgress, 0, 1));

    // 並んだ駅の旗の出現ポップ＆風揺れアニメーション
    for (var i = 0; i < this.stationFlagMeshes.length; i++) {
      var fm = this.stationFlagMeshes[i];
      if (fm.appearProgress < 1.0) {
        fm.appearProgress = Math.min(1.0, fm.appearProgress + dt * 3.8);
        var ease = 1 - Math.pow(1 - fm.appearProgress, 3);
        fm.root.scale.set(ease, ease, ease);
      }
      fm.cloth.rotation.z = Math.sin(this.elapsed * 3.6 + fm.phase) * 0.08;
    }

    // コンボ光輪の自転
    for (var c = 0; c < this.comboHaloMeshes.length; c++) {
      var ring = this.comboHaloMeshes[c];
      if (!ring.visible) continue;
      ring.rotation.x = Math.PI * 0.5 + Math.sin(this.elapsed * 3.2 + c) * 0.32;
      ring.rotation.y = this.elapsed * (1.5 + c * 0.35);
    }

    // 空振り埃リング減衰
    if (this.whiffDustTimer > 0) {
      this.whiffDustTimer = Math.max(0, this.whiffDustTimer - dt);
      var wp = 1.0 - this.whiffDustTimer / 0.45;
      var ws = 0.7 + wp * 1.1;
      this.whiffDustRing.scale.set(ws, ws, 1);
      if (this.whiffDustTimer <= 0) this.whiffDustRing.visible = false;
    }

    // 尻もち衝撃リング減衰
    if (this.fallImpactTimer > 0) {
      this.fallImpactTimer = Math.max(0, this.fallImpactTimer - dt);
      var fp = 1.0 - this.fallImpactTimer / 0.65;
      var fs = 0.65 + fp * 1.55;
      this.fallImpactRing.scale.set(fs, fs, 1);
      if (this.fallImpactTimer <= 0) this.fallImpactRing.visible = false;
    }

    // ビヨン！バネ残像リング
    if (this.boingCoilRing.visible) {
      var bs = 0.85 + Math.abs(Math.sin(this.elapsed * 20)) * 0.55;
      this.boingCoilRing.scale.set(bs, bs, bs);
    }
  };

  // 操作（背景オービットドラッグ＋懸垂引き上げ連動ドリー・チルト）によって実際に遠近が変化する3D透視カメラ
  TsurikawaKensuiGame.prototype._updatePerspectiveCamera = function (dt) {
    var st = this.state;
    st.camAzimuth = lerp(st.camAzimuth, st.targetAzimuth, clamp(7.5 * dt, 0, 1));
    st.camPitch = lerp(st.camPitch, st.targetPitch, clamp(7.5 * dt, 0, 1));

    // 懸垂で体を引き上げるほどカメラがグッと寄りながら見上げアングルへ変化し、立体的な遠近変化を生む
    var dynamicDist = st.camDistance - st.bodyLift * 0.52;
    var focusX = -0.34 + st.lateralOffset * 0.12;
    var focusY = 1.24 + st.bodyLift * 0.36;
    var focusZ = 0.85;

    var camX = focusX + Math.sin(st.camAzimuth) * Math.cos(st.camPitch) * dynamicDist;
    var camY = clamp(focusY + Math.sin(st.camPitch) * dynamicDist + 0.18, 0.45, 2.22);
    var camZ = focusZ + Math.cos(st.camAzimuth) * Math.cos(st.camPitch) * dynamicDist;

    // 車両内壁の外へカメラがめり込まないよう滑らかにクランプ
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
  // インタラクティブ実装の完了条件 検証用アサーション関数
  // 有効入力範囲内の異なる具体的入力値を条件式に代入し、排他的な到達状態ID・構造変化・2段階状態伝播を検証する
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
 * 【3D品質仕様 完了条件5：全マテリアル・素材名と使用マップの完全対応表】
 * -----------------------------------------------------------------------------
 * マテリアルキー           | 素材名・対象オブジェクト                 | 使用マップ・質感設定
 * -------------------------+------------------------------------------+-----------------------------------------------------------
 * floorLinoleum            | 車両床（テラゾー滑り止めリノリウム床）   | map(1024x1024), bumpMap(1024x1024), roughnessMap(1024x1024)
 * exteriorGrassEarth       | 車窓外の土手地面（草・土ブレンド）       | map(1024x1024), bumpMap(1024x1024), roughnessMap(1024x1024)
 * woodWalnut               | ウォルナット木目（窓枠・旗レール・袖板） | map(512x512), bumpMap(512x512), roughnessMap(512x512)
 * woodSleeper              | 濃色木材（線路の枕木・樹木幹・駅屋根柱） | map(512x512), bumpMap(512x512), roughnessMap(512x512)
 * stoneMasonry             | 石積み・岩（車窓外擁壁・駅ホーム・川岩） | map(512x512), bumpMap(512x512), roughnessMap(512x512)
 * seatMoquetteCrimson      | 深紅モケット織り布（ロングシート座席）   | map(512x512), bumpMap(512x512), roughnessMap(512x512)
 * protagonistShirt         | 織り綿布（主人公シャツ・旗モチーフ装飾） | map(512x512), bumpMap(512x512), roughnessMap(512x512)
 * protagonistVest          | 濃紺ウール混紡布（主人公ベスト・ズボン） | map(512x512), bumpMap(512x512), roughnessMap(512x512)
 * conductorUniform         | 車掌制服・制帽クロス布                   | map(512x512), bumpMap(512x512), roughnessMap(512x512)
 * passengerClothTeal       | 乗客衣服布（青緑織り布）                 | map(512x512), bumpMap(512x512), roughnessMap(512x512)
 * passengerClothOchre      | 乗客衣服布（黄土織り布）                 | map(512x512), bumpMap(512x512), roughnessMap(512x512)
 * passengerClothOlive      | 乗客衣服布（オリーブ織り布）             | map(512x512), bumpMap(512x512), roughnessMap(512x512)
 * passengerClothPlum       | 乗客衣服布（プラム織り布）               | map(512x512), bumpMap(512x512), roughnessMap(512x512)
 * flagClothSun             | 駅の旗ペナント布①（朱赤織り布）          | map(512x512), bumpMap(512x512), roughnessMap(512x512)
 * flagClothMountain        | 駅の旗ペナント布②（翠緑織り布）          | map(512x512), bumpMap(512x512), roughnessMap(512x512)
 * flagClothOcean           | 駅の旗ペナント布③（群青織り布）          | map(512x512), bumpMap(512x512), roughnessMap(512x512)
 * flagClothSakura          | 駅の旗ペナント布④（桜紅織り布）          | map(512x512), bumpMap(512x512), roughnessMap(512x512)
 * flagClothGinkgo          | 駅の旗ペナント布⑤（黄金銀杏織り布）      | map(512x512), bumpMap(512x512), roughnessMap(512x512)
 * flagClothStar            | 駅の旗ペナント布⑥（菫紫織り布）          | map(512x512), bumpMap(512x512), roughnessMap(512x512)
 * metalStainless           | ヘアライン金属（手すり・荷物棚・ドア）   | map(512x512), bumpMap(512x512), roughnessMap(512x512), metalness:0.85
 * metalBrass               | 真鍮金属（旗金具・ミニ列車・制帽徽章）   | map(512x512), bumpMap(512x512), roughnessMap(512x512), metalness:0.82
 * strapRingIvory           | 背景つり革のアイボリー樹脂輪             | map(512x512), bumpMap(512x512), roughnessMap(512x512)
 * heroStrapRing            | 主役つり革のアイボリー握り輪（発光対応） | map(512x512), bumpMap(512x512), roughnessMap(512x512), emissive
 * leatherStrap             | シボ革（つり革ベルト・読書中の本装丁）   | map(512x512), bumpMap(512x512), roughnessMap(512x512)
 * leatherDarkShoe          | 濃茶革（革靴・車掌制帽バイザー）         | map(512x512), bumpMap(512x512), roughnessMap(512x512)
 * wallCreamInterior        | 車内化粧壁パネル・アーチ天井             | map(512x512), bumpMap(512x512), roughnessMap(512x512)
 * waterRiver               | 車窓外の川の水面（波紋UVスクロール）     | map(512x512), bumpMap(512x512), roughnessMap(512x512), metalness:0.38
 * skinCharacter            | 主人公・乗客・車掌のマット肌             | map(512x512), bumpMap(512x512), roughnessMap(512x512)
 * hairDark                 | 黒茶髪                                   | map(512x512), bumpMap(512x512), roughnessMap(512x512)
 * hairChestnut             | 栗茶髪                                   | map(512x512), bumpMap(512x512), roughnessMap(512x512)
 * treeFoliageLush          | 車窓外の緑樹冠                           | map(512x512), bumpMap(512x512), roughnessMap(512x512)
 * treeFoliageAutumn        | 車窓外の紅葉樹冠                         | map(512x512), bumpMap(512x512), roughnessMap(512x512)
 * windowGlass              | 車窓の半透明反射ガラス                   | roughnessMap(512x512), transparent:true, metalness:0.25
 * eyeSclera                | キャラクター白目                         | roughnessMap(512x512), roughness:0.32
 * eyePupil                 | キャラクター黒目・口                     | roughnessMap(512x512), roughness:0.26
 * cheekBlush               | 主人公の照れ赤面ほっぺ                   | roughnessMap(512x512), emissive
 * skyDome                  | 夕暮れ〜青空グラデーション天球           | map(512x512 skyGradient)
 * contactAO                | 接地部の接触影（AO丸影・壁際・座席影）   | map(256x256 radial AO alpha)
 * safeHaloGlow             | 未注視時の安全チャンス発光オーラ         | translucent emissive aura (MeshBasicMaterial)
 * comboGoldRing            | 連続懸垂コンボ黄金リング・空振り埃リング | translucent ring effect (MeshBasicMaterial)
 * effectRipple             | 透明レイキャスト判定コライダー用         | transparent hit collider (MeshBasicMaterial, opacity:0)
 * gazeConeSafe             | 乗客・車掌の通常視線扇形コーン           | map(256x256 gazeCone gradient), alpha
 * gazeConeWarn             | 乗客・車掌の警戒視線扇形・伝播波・衝撃輪 | map(256x256 gazeCone gradient), alpha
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
