/**
 * main.js
 * 『ばれなきゃ せこいもんがち』 True 3D WebGL (Three.js) メイン実装
 * - 文字・数字・記号・看板を一切使わない完全ノンバーバル3D広場
 * - 3段階進行（1: パン屋行列の先頭割り込み → 2: 傘立ての自分色置き傘への持ち替え → 3: エレベーター閉ボタン連打での先乗り）
 * - 2種類以上の蓄積（上階テラスの自席テーブルに積み上がる「焼き立てパン」＋真鍮スタンドに増える「自分色の立派な傘」）
 * - 独立モジュール GazePropagation による視線コーン判定と近隣大人への注意・怒り連鎖
 * - 操作：タップとドラッグのみ（透視投影カメラの遠近・視角が操作と進行でリアルタイムに変化）
 */
(function (root) {
  'use strict';

  var Gaze = root.GazePropagation;
  var Sound = root.PlazaSound;
  var Textures = root.PlazaTextures;

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * clamp(t, 0, 1);
  }

  // =========================================================================
  // 1. 滑らかな面取り・回転体ジオメトリ生成ヘルパー（素の直方体・低分割球の排除）
  // =========================================================================

  function createBeveledSlabGeometry(width, height, depth, cornerRadius, bevelSize) {
    var r = Math.min(cornerRadius || 0.08, width * 0.45, height * 0.45);
    var b = Math.min(bevelSize !== undefined ? bevelSize : 0.04, depth * 0.35, r * 0.8);
    var hw = Math.max(0.02, width * 0.5 - b);
    var hh = Math.max(0.02, height * 0.5 - b);
    var cr = Math.min(r, hw * 0.9, hh * 0.9);

    var shape = new THREE.Shape();
    shape.moveTo(-hw + cr, -hh);
    shape.lineTo(hw - cr, -hh);
    shape.quadraticCurveTo(hw, -hh, hw, -hh + cr);
    shape.lineTo(hw, hh - cr);
    shape.quadraticCurveTo(hw, hh, hw - cr, hh);
    shape.lineTo(-hw + cr, hh);
    shape.quadraticCurveTo(-hw, hh, -hw, hh - cr);
    shape.lineTo(-hw, -hh + cr);
    shape.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);

    var extrudeDepth = Math.max(0.01, depth - b * 2);
    var geo = new THREE.ExtrudeGeometry(shape, {
      depth: extrudeDepth,
      bevelEnabled: true,
      bevelSegments: 4,
      steps: 1,
      bevelSize: b,
      bevelThickness: b,
      curveSegments: 10
    });
    geo.translate(0, 0, -extrudeDepth * 0.5);
    geo.computeVertexNormals();

    // ExtrudeGeometry の UV スケールを実寸基準に正規化
    var uv = geo.attributes.uv;
    if (uv) {
      for (var i = 0; i < uv.count; i++) {
        uv.setXY(i, uv.getX(i) * 0.35, uv.getY(i) * 0.35);
      }
      uv.needsUpdate = true;
    }
    return geo;
  }

  function createCapsuleLatheGeometry(rBottom, rTop, cylinderLen, radialSegs, capSegs) {
    var segR = radialSegs || 24;
    var segC = capSegs || 7;
    var halfL = cylinderLen * 0.5;
    var pts = [];

    for (var i = 0; i <= segC; i++) {
      var phi = -Math.PI * 0.5 + (i / segC) * (Math.PI * 0.5);
      pts.push(new THREE.Vector2(Math.max(0.0005, Math.cos(phi) * rBottom), -halfL + Math.sin(phi) * rBottom));
    }
    for (var j = 0; j <= segC; j++) {
      var phi2 = (j / segC) * (Math.PI * 0.5);
      pts.push(new THREE.Vector2(Math.max(0.0005, Math.cos(phi2) * rTop), halfL + Math.sin(phi2) * rTop));
    }

    var geo = new THREE.LatheGeometry(pts, segR);
    geo.computeVertexNormals();
    return geo;
  }

  function createCoatLatheGeometry(rHem, rWaist, rShoulder, height) {
    var pts = [
      new THREE.Vector2(0.001, 0),
      new THREE.Vector2(rHem * 0.92, 0.01),
      new THREE.Vector2(rHem, height * 0.08),
      new THREE.Vector2(rHem * 0.88, height * 0.36),
      new THREE.Vector2(rWaist, height * 0.64),
      new THREE.Vector2(rShoulder, height * 0.88),
      new THREE.Vector2(rShoulder * 0.72, height * 0.98),
      new THREE.Vector2(0.001, height)
    ];
    var geo = new THREE.LatheGeometry(pts, 28);
    geo.computeVertexNormals();
    return geo;
  }

  function createUmbrellaCanopyGeometry(radius, height, isOpen, isBentShabby) {
    var pts = [];
    var steps = 12;
    for (var i = 0; i <= steps; i++) {
      var t = i / steps;
      var r = isOpen ? Math.sin(t * Math.PI * 0.52) * radius : (0.04 + Math.sin(t * Math.PI * 0.82) * radius * 0.24);
      var y = isOpen ? Math.cos(t * Math.PI * 0.52) * height : (1 - t) * height * 2.1;
      pts.push(new THREE.Vector2(Math.max(0.001, r), y));
    }
    var geo = new THREE.LatheGeometry(pts, 24);
    if (isBentShabby) {
      var pos = geo.attributes.position;
      for (var k = 0; k < pos.count; k++) {
        var vx = pos.getX(k);
        var vy = pos.getY(k);
        var vz = pos.getZ(k);
        var ang = Math.atan2(vz, vx);
        var warp = Math.sin(ang * 3) * 0.045 + (vx > 0 ? 0.06 : -0.02);
        pos.setXYZ(k, vx + warp, vy - (vx > 0.05 ? 0.07 : 0), vz * 0.88);
      }
    }
    geo.computeVertexNormals();
    return geo;
  }

  function createCroissantGeometry(scale) {
    var s = scale || 1;
    var curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.18 * s, 0.02 * s, 0.09 * s),
      new THREE.Vector3(-0.11 * s, 0.045 * s, -0.03 * s),
      new THREE.Vector3(0, 0.06 * s, -0.07 * s),
      new THREE.Vector3(0.11 * s, 0.045 * s, -0.03 * s),
      new THREE.Vector3(0.18 * s, 0.02 * s, 0.09 * s)
    ]);
    var geo = new THREE.TubeGeometry(curve, 22, 0.052 * s, 14, false);
    var pos = geo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var taper = 1.0 - Math.min(0.68, Math.abs(x) / (0.21 * s)) * 0.65;
      pos.setY(i, pos.getY(i) * taper);
    }
    geo.computeVertexNormals();
    return geo;
  }

  function createClassicalColumnGeometry(height, baseR) {
    var h = height || 2.8;
    var r = baseR || 0.34;
    var pts = [
      new THREE.Vector2(0.001, 0),
      new THREE.Vector2(r * 1.38, 0.02),
      new THREE.Vector2(r * 1.38, 0.16),
      new THREE.Vector2(r * 1.15, 0.24),
      new THREE.Vector2(r * 1.02, 0.34),
      new THREE.Vector2(r * 0.92, h * 0.55),
      new THREE.Vector2(r * 0.86, h - 0.32),
      new THREE.Vector2(r * 1.14, h - 0.20),
      new THREE.Vector2(r * 1.34, h - 0.12),
      new THREE.Vector2(r * 1.34, h),
      new THREE.Vector2(0.001, h)
    ];
    var geo = new THREE.LatheGeometry(pts, 28);
    geo.computeVertexNormals();
    return geo;
  }

  function createCeramicStandGeometry() {
    var pts = [
      new THREE.Vector2(0.001, 0.02),
      new THREE.Vector2(0.30, 0.02),
      new THREE.Vector2(0.35, 0.14),
      new THREE.Vector2(0.38, 0.44),
      new THREE.Vector2(0.33, 0.72),
      new THREE.Vector2(0.37, 0.82),
      new THREE.Vector2(0.31, 0.84),
      new THREE.Vector2(0.28, 0.74),
      new THREE.Vector2(0.28, 0.10),
      new THREE.Vector2(0.001, 0.10)
    ];
    var geo = new THREE.LatheGeometry(pts, 28);
    geo.computeVertexNormals();
    return geo;
  }

  // =========================================================================
  // 2. 全マテリアル一元登録レジストリ（末尾対応表と1対1で完全一致）
  // =========================================================================

  function buildMaterialRegistry(tex) {
    var registry = {};
    var manifest = [];

    function regStd(id, jpName, texPackName, params) {
      var mat = new THREE.MeshStandardMaterial(params);
      mat.name = id;
      registry[id] = mat;
      manifest.push({
        id: id,
        jpName: jpName,
        sourceGenerator: texPackName,
        hasMap: !!params.map,
        hasBump: !!params.bumpMap,
        hasRoughness: !!params.roughnessMap
      });
      return mat;
    }

    function regBasic(id, jpName, texPackName, params) {
      var mat = new THREE.MeshBasicMaterial(params);
      mat.name = id;
      registry[id] = mat;
      manifest.push({
        id: id,
        jpName: jpName,
        sourceGenerator: texPackName,
        hasMap: !!params.map,
        hasBump: false,
        hasRoughness: false
      });
      return mat;
    }

    // 地面・石材系
    regStd('plazaCobble', '広場石畳地面', 'cobbleGround (1024x1024)', {
      color: 0x9aa2ab,
      map: tex.cobbleGround.map,
      bumpMap: tex.cobbleGround.bumpMap,
      bumpScale: 0.045,
      roughnessMap: tex.cobbleGround.roughnessMap,
      roughness: 0.78,
      metalness: 0.06
    });
    regStd('terraceGranite', '上階テラス・石柱・縁石花崗岩', 'graniteStone (512x512)', {
      color: 0xd8d2c7,
      map: tex.graniteStone.map,
      bumpMap: tex.graniteStone.bumpMap,
      bumpScale: 0.028,
      roughnessMap: tex.graniteStone.roughnessMap,
      roughness: 0.68,
      metalness: 0.05
    });
    regStd('ceramicUmbrellaStand', '陶製傘立て本体', 'graniteStone (512x512)', {
      color: 0x3b596e,
      map: tex.graniteStone.map,
      bumpMap: tex.graniteStone.bumpMap,
      bumpScale: 0.018,
      roughnessMap: tex.graniteStone.roughnessMap,
      roughness: 0.34,
      metalness: 0.12
    });
    regStd('distantTownStone', '遠景街並み石壁・屋根', 'graniteStone (512x512)', {
      color: 0x627080,
      map: tex.graniteStone.map,
      bumpMap: tex.graniteStone.bumpMap,
      bumpScale: 0.02,
      roughnessMap: tex.graniteStone.roughnessMap,
      roughness: 0.85,
      metalness: 0.04
    });

    // レンガ壁系
    regStd('bakeryBrickWall', 'パン屋・エレベーター塔焼きレンガ壁', 'brickWall (512x512)', {
      map: tex.brickWall.map,
      bumpMap: tex.brickWall.bumpMap,
      bumpScale: 0.042,
      roughnessMap: tex.brickWall.roughnessMap,
      roughness: 0.82,
      metalness: 0.04
    });

    // 木材系
    regStd('walnutWood', 'ベンチ・荷車・陳列棚・テラス卓天然木', 'woodGrain (512x512)', {
      map: tex.woodGrain.map,
      bumpMap: tex.woodGrain.bumpMap,
      bumpScale: 0.03,
      roughnessMap: tex.woodGrain.roughnessMap,
      roughness: 0.56,
      metalness: 0.05
    });
    regStd('darkTimberFrame', '店舗窓枠・傘手元濃色木目', 'woodGrain (512x512)', {
      color: 0x5c3c24,
      map: tex.woodGrain.map,
      bumpMap: tex.woodGrain.bumpMap,
      bumpScale: 0.025,
      roughnessMap: tex.woodGrain.roughnessMap,
      roughness: 0.48,
      metalness: 0.06
    });

    // 布・衣装・傘・日除け系
    regStd('bakeryStripedAwning', 'パン屋ストライプ日除けテント布', 'stripedAwning (512x512)', {
      map: tex.stripedAwning.map,
      bumpMap: tex.stripedAwning.bumpMap,
      bumpScale: 0.022,
      roughnessMap: tex.stripedAwning.roughnessMap,
      roughness: 0.86,
      metalness: 0.02,
      side: THREE.DoubleSide
    });
    regStd('protagonistCoralCloth', '主人公の珊瑚朱色コート・自分色の立派な傘布', 'fabricWeave (512x512)', {
      color: 0xd63b2f,
      map: tex.fabricWeave.map,
      bumpMap: tex.fabricWeave.bumpMap,
      bumpScale: 0.02,
      roughnessMap: tex.fabricWeave.roughnessMap,
      roughness: 0.68,
      metalness: 0.04,
      side: THREE.DoubleSide
    });
    regStd('shabbyGreyUmbrellaCloth', '主人公初期の貧相な折れ傘布', 'fabricWeave (512x512)', {
      color: 0x6f767d,
      map: tex.fabricWeave.map,
      bumpMap: tex.fabricWeave.bumpMap,
      bumpScale: 0.025,
      roughnessMap: tex.fabricWeave.roughnessMap,
      roughness: 0.92,
      metalness: 0.01,
      side: THREE.DoubleSide
    });
    regStd('adultNavyCloth', '住人A・青紺コート＆置き傘布', 'fabricWeave (512x512)', {
      color: 0x2c4c78,
      map: tex.fabricWeave.map,
      bumpMap: tex.fabricWeave.bumpMap,
      bumpScale: 0.02,
      roughnessMap: tex.fabricWeave.roughnessMap,
      roughness: 0.78,
      metalness: 0.03,
      side: THREE.DoubleSide
    });
    regStd('adultOliveCloth', '住人B・深緑コート＆置き傘布', 'fabricWeave (512x512)', {
      color: 0x3b6647,
      map: tex.fabricWeave.map,
      bumpMap: tex.fabricWeave.bumpMap,
      bumpScale: 0.02,
      roughnessMap: tex.fabricWeave.roughnessMap,
      roughness: 0.78,
      metalness: 0.03,
      side: THREE.DoubleSide
    });
    regStd('adultMustardCloth', '住人C・辛子色コート＆置き傘布', 'fabricWeave (512x512)', {
      color: 0xc28b2c,
      map: tex.fabricWeave.map,
      bumpMap: tex.fabricWeave.bumpMap,
      bumpScale: 0.02,
      roughnessMap: tex.fabricWeave.roughnessMap,
      roughness: 0.78,
      metalness: 0.03,
      side: THREE.DoubleSide
    });
    regStd('adultPlumCloth', '住人D・葡萄色コート＆置き傘布', 'fabricWeave (512x512)', {
      color: 0x6c3d5e,
      map: tex.fabricWeave.map,
      bumpMap: tex.fabricWeave.bumpMap,
      bumpScale: 0.02,
      roughnessMap: tex.fabricWeave.roughnessMap,
      roughness: 0.78,
      metalness: 0.03,
      side: THREE.DoubleSide
    });
    regStd('adultTealCloth', 'エレベーター乗客・青緑コート布', 'fabricWeave (512x512)', {
      color: 0x2a6d73,
      map: tex.fabricWeave.map,
      bumpMap: tex.fabricWeave.bumpMap,
      bumpScale: 0.02,
      roughnessMap: tex.fabricWeave.roughnessMap,
      roughness: 0.76,
      metalness: 0.03,
      side: THREE.DoubleSide
    });
    regStd('charTrousersShoe', '登場人物の濃紺ズボン・革靴', 'fabricWeave (512x512)', {
      color: 0x262c36,
      map: tex.fabricWeave.map,
      bumpMap: tex.fabricWeave.bumpMap,
      bumpScale: 0.015,
      roughnessMap: tex.fabricWeave.roughnessMap,
      roughness: 0.62,
      metalness: 0.08
    });

    // 金属・ガラス系
    regStd('elevatorBrushedSteel', 'エレベーター開閉扉・かごヘアライン鋼', 'brushedMetal (512x512)', {
      color: 0xbcc6d0,
      map: tex.brushedMetal.map,
      bumpMap: tex.brushedMetal.bumpMap,
      bumpScale: 0.016,
      roughnessMap: tex.brushedMetal.roughnessMap,
      roughness: 0.30,
      metalness: 0.82
    });
    regStd('wroughtIronDark', 'エレベーター塔鉄骨・街灯鋳鉄', 'brushedMetal (512x512)', {
      color: 0x2d353e,
      map: tex.brushedMetal.map,
      bumpMap: tex.brushedMetal.bumpMap,
      bumpScale: 0.02,
      roughnessMap: tex.brushedMetal.roughnessMap,
      roughness: 0.42,
      metalness: 0.76
    });
    regStd('warmBrassMetal', '真鍮手すり・傘石突・テラス傘スタンド・ボタン台座', 'brushedMetal (512x512)', {
      color: 0xd9a84e,
      map: tex.brushedMetal.map,
      bumpMap: tex.brushedMetal.bumpMap,
      bumpScale: 0.014,
      roughnessMap: tex.brushedMetal.roughnessMap,
      roughness: 0.26,
      metalness: 0.86
    });
    regStd('elevatorCloseButtonCap', 'エレベーター内・物理丸閉ボタン本体', 'brushedMetal (512x512)', {
      color: 0xe6533c,
      emissive: 0x4d140c,
      map: tex.brushedMetal.map,
      bumpMap: tex.brushedMetal.bumpMap,
      bumpScale: 0.01,
      roughnessMap: tex.brushedMetal.roughnessMap,
      roughness: 0.24,
      metalness: 0.35
    });
    regStd('showcaseGlass', 'パン屋ショーケース・エレベーターシャフト透明ガラス', 'brushedMetal (512x512)', {
      color: 0xdff0fa,
      map: tex.brushedMetal.map,
      roughnessMap: tex.brushedMetal.roughnessMap,
      roughness: 0.08,
      metalness: 0.15,
      transparent: true,
      opacity: 0.34
    });

    // 植物・水面・パン系
    regStd('hedgeFoliage', '隠れ植え込み・街路樹の葉群', 'foliageLeaf (512x512)', {
      map: tex.foliageLeaf.map,
      bumpMap: tex.foliageLeaf.bumpMap,
      bumpScale: 0.038,
      roughnessMap: tex.foliageLeaf.roughnessMap,
      roughness: 0.72,
      metalness: 0.02
    });
    regStd('rainWaterPuddle', '広場石畳の雨水たまり水面', 'waterPuddle (512x512)', {
      map: tex.waterPuddle.map,
      bumpMap: tex.waterPuddle.bumpMap,
      bumpScale: 0.022,
      roughnessMap: tex.waterPuddle.roughnessMap,
      roughness: 0.09,
      metalness: 0.22,
      transparent: true,
      opacity: 0.84
    });
    regStd('raindropStreak', '小雨の雨粒メッシュ', 'waterPuddle (512x512)', {
      color: 0xcbe4f8,
      map: tex.waterPuddle.map,
      roughnessMap: tex.waterPuddle.roughnessMap,
      roughness: 0.12,
      metalness: 0.1,
      transparent: true,
      opacity: 0.48
    });
    regStd('bakedBreadCrust', '焼き立てバゲット・クロワッサン・ブール', 'breadCrust (512x512)', {
      map: tex.breadCrust.map,
      bumpMap: tex.breadCrust.bumpMap,
      bumpScale: 0.028,
      roughnessMap: tex.breadCrust.roughnessMap,
      roughness: 0.46,
      metalness: 0.03
    });
    regStd('bakeryOvenGlow', 'パン屋奥の暖炉オーブン発光面', 'breadCrust (512x512)', {
      color: 0xffb357,
      emissive: 0xd96b18,
      map: tex.breadCrust.map,
      roughnessMap: tex.breadCrust.roughnessMap,
      roughness: 0.5,
      metalness: 0.05
    });

    // キャラクター頭部・表情・小動物・湯気系
    regStd('charSkinWarm', '登場人物の肌', 'ceramicDoll (512x512)', {
      color: 0xf2c6a5,
      map: tex.ceramicDoll.map,
      bumpMap: tex.ceramicDoll.bumpMap,
      bumpScale: 0.008,
      roughnessMap: tex.ceramicDoll.roughnessMap,
      roughness: 0.58,
      metalness: 0.02
    });
    regStd('charHairChestnut', '登場人物の髪・眉', 'ceramicDoll (512x512)', {
      color: 0x3b2820,
      map: tex.ceramicDoll.map,
      bumpMap: tex.ceramicDoll.bumpMap,
      bumpScale: 0.012,
      roughnessMap: tex.ceramicDoll.roughnessMap,
      roughness: 0.66,
      metalness: 0.04
    });
    regStd('charEyeSclera', '登場人物の白目', 'ceramicDoll (512x512)', {
      color: 0xfaf7f2,
      map: tex.ceramicDoll.map,
      roughnessMap: tex.ceramicDoll.roughnessMap,
      roughness: 0.25,
      metalness: 0.02
    });
    regStd('charEyePupil', '登場人物の黒目（視線追従瞳）', 'ceramicDoll (512x512)', {
      color: 0x191d24,
      map: tex.ceramicDoll.map,
      roughnessMap: tex.ceramicDoll.roughnessMap,
      roughness: 0.16,
      metalness: 0.08
    });
    regStd('outrageRedCheek', '発覚・怒り時の膨らむ赤頬', 'ceramicDoll (512x512)', {
      color: 0xe83a30,
      emissive: 0x5c110d,
      map: tex.ceramicDoll.map,
      roughnessMap: tex.ceramicDoll.roughnessMap,
      roughness: 0.38,
      metalness: 0.02
    });
    regStd('pigeonFeather', 'パン屑をつつく広場の鳩・湯気粒', 'ceramicDoll (512x512)', {
      color: 0x9aa6b2,
      map: tex.ceramicDoll.map,
      bumpMap: tex.ceramicDoll.bumpMap,
      bumpScale: 0.01,
      roughnessMap: tex.ceramicDoll.roughnessMap,
      roughness: 0.64,
      metalness: 0.03
    });
    regStd('steamPuffMat', '焼き立てパンの白い湯気', 'ceramicDoll (512x512)', {
      color: 0xfaf6ef,
      map: tex.ceramicDoll.map,
      roughnessMap: tex.ceramicDoll.roughnessMap,
      roughness: 0.9,
      metalness: 0.0,
      transparent: true,
      opacity: 0.38
    });

    // 空・接触影（AO）・視線コーン・誘導リング（記号なしの自然な光輪）
    regBasic('skyDomeGrad', '雨上がりグラデーション空ドーム', 'skyGradient (512x512)', {
      map: tex.skyGradient,
      side: THREE.BackSide,
      fog: false
    });
    regBasic('contactShadowAO', '接地部ソフト接触影（AO）', 'contactAO (512x512)', {
      map: tex.contactAO,
      transparent: true,
      opacity: 0.85,
      depthWrite: false
    });
    regBasic('gazeConeCalm', '大人の通常視線コーン（淡い陽だまり色）', 'gazeCone (512x512)', {
      color: 0xffe8a3,
      map: tex.gazeCone,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    regBasic('gazeConeAlert', '大人の不審・注意伝播視線コーン（警戒琥珀色）', 'gazeCone (512x512)', {
      color: 0xff8c2b,
      map: tex.gazeCone,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    regBasic('gazeConeOutrage', '大人の発覚・怒り連鎖視線コーン（発覚朱赤色）', 'gazeCone (512x512)', {
      color: 0xf03226,
      map: tex.gazeCone,
      transparent: true,
      opacity: 0.76,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    regBasic('stageTargetGlow', '現在段階の狙い目スポット床面光輪', 'contactAO (512x512)', {
      color: 0xffd24d,
      map: tex.contactAO,
      transparent: true,
      opacity: 0.82,
      depthWrite: false
    });
    regBasic('coverSafeGlow', '物陰潜伏スポットの足元光輪', 'contactAO (512x512)', {
      color: 0x6ee094,
      map: tex.contactAO,
      transparent: true,
      opacity: 0.36,
      depthWrite: false
    });

    return { mats: registry, manifest: manifest };
  }

  // =========================================================================
  // 3. 3Dモデル構築（キャラクター・パン・傘・建物・エレベーター・テラス）
  // =========================================================================

  var SHARED_GEO = null;
  function ensureSharedGeometries() {
    if (SHARED_GEO) return SHARED_GEO;
    SHARED_GEO = {
      coat: createCoatLatheGeometry(0.30, 0.21, 0.23, 0.72),
      head: new THREE.SphereGeometry(0.205, 28, 22),
      limb: createCapsuleLatheGeometry(0.055, 0.062, 0.30, 20, 6),
      leg: createCapsuleLatheGeometry(0.062, 0.072, 0.32, 20, 6),
      shoe: createCapsuleLatheGeometry(0.058, 0.064, 0.14, 18, 5),
      eyeWhite: new THREE.SphereGeometry(0.038, 16, 14),
      eyePupil: new THREE.SphereGeometry(0.021, 14, 12),
      brow: createCapsuleLatheGeometry(0.013, 0.013, 0.065, 12, 4),
      cheek: new THREE.SphereGeometry(0.056, 16, 14),
      beret: createCapsuleLatheGeometry(0.19, 0.15, 0.06, 24, 5),
      baguette: createCapsuleLatheGeometry(0.055, 0.055, 0.44, 22, 7),
      croissant: createCroissantGeometry(1.0),
      boule: new THREE.SphereGeometry(0.13, 22, 16),
      closedUmbrella: createUmbrellaCanopyGeometry(0.46, 0.40, false, false),
      openUmbrella: createUmbrellaCanopyGeometry(0.56, 0.26, true, false),
      shabbyUmbrella: createUmbrellaCanopyGeometry(0.38, 0.23, true, true),
      shabbyClosed: createUmbrellaCanopyGeometry(0.38, 0.34, false, true),
      aoDisc: new THREE.CircleGeometry(0.55, 28)
    };
    SHARED_GEO.aoDisc.rotateX(-Math.PI * 0.5);

    // 傘のJ字ハンドル
    var jCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.72, 0),
      new THREE.Vector3(0, 0.10, 0),
      new THREE.Vector3(0.03, 0.02, 0),
      new THREE.Vector3(0.09, 0.01, 0),
      new THREE.Vector3(0.12, 0.07, 0)
    ]);
    SHARED_GEO.umbrellaShaft = new THREE.TubeGeometry(jCurve, 24, 0.016, 12, false);
    SHARED_GEO.umbrellaTip = new THREE.ConeGeometry(0.022, 0.09, 16);
    return SHARED_GEO;
  }

  function buildUmbrellaProp(mats, clothMat, isOpen, isShabby) {
    var g = ensureSharedGeometries();
    var group = new THREE.Group();

    var shaft = new THREE.Mesh(g.umbrellaShaft, mats.darkTimberFrame);
    shaft.castShadow = true;
    group.add(shaft);

    var canopyGeo = isShabby ? (isOpen ? g.shabbyUmbrella : g.shabbyClosed) : (isOpen ? g.openUmbrella : g.closedUmbrella);
    var canopy = new THREE.Mesh(canopyGeo, clothMat);
    canopy.position.y = isOpen ? 0.52 : 0.16;
    if (isShabby) canopy.rotation.z = 0.14;
    canopy.castShadow = true;
    canopy.receiveShadow = true;
    group.add(canopy);

    var tip = new THREE.Mesh(g.umbrellaTip, mats.warmBrassMetal);
    tip.position.y = isOpen ? 0.81 : 0.98;
    group.add(tip);

    return group;
  }

  function buildBreadLootProp(mats) {
    var g = ensureSharedGeometries();
    var group = new THREE.Group();

    var bag = new THREE.Mesh(g.baguette, mats.bakedBreadCrust);
    bag.rotation.z = Math.PI * 0.5;
    bag.rotation.y = 0.22;
    bag.scale.set(0.85, 0.85, 0.85);
    bag.castShadow = true;
    group.add(bag);

    var cro = new THREE.Mesh(g.croissant, mats.bakedBreadCrust);
    cro.position.set(0.03, 0.065, 0.06);
    cro.scale.set(0.82, 0.82, 0.82);
    cro.castShadow = true;
    group.add(cro);

    return group;
  }

  function buildCharacterRig(mats, coatMat, options) {
    var opts = options || {};
    var g = ensureSharedGeometries();
    var rootGroup = new THREE.Group();

    // 接地AO接触影
    var ao = new THREE.Mesh(g.aoDisc, mats.contactShadowAO);
    ao.position.y = 0.012;
    ao.scale.setScalar(opts.aoScale || 1.0);
    rootGroup.add(ao);

    var bodyPivot = new THREE.Group();
    rootGroup.add(bodyPivot);

    // 脚
    var legL = new THREE.Mesh(g.leg, mats.charTrousersShoe);
    legL.position.set(-0.10, 0.24, 0);
    legL.castShadow = true;
    bodyPivot.add(legL);

    var shoeL = new THREE.Mesh(g.shoe, mats.charTrousersShoe);
    shoeL.rotation.x = Math.PI * 0.5;
    shoeL.position.set(0, -0.15, 0.04);
    legL.add(shoeL);

    var legR = new THREE.Mesh(g.leg, mats.charTrousersShoe);
    legR.position.set(0.10, 0.24, 0);
    legR.castShadow = true;
    bodyPivot.add(legR);

    var shoeR = new THREE.Mesh(g.shoe, mats.charTrousersShoe);
    shoeR.rotation.x = Math.PI * 0.5;
    shoeR.position.set(0, -0.15, 0.04);
    legR.add(shoeR);

    // コート胴体（回転体）
    var coat = new THREE.Mesh(g.coat, coatMat);
    coat.position.y = 0.36;
    coat.castShadow = true;
    coat.receiveShadow = true;
    bodyPivot.add(coat);

    // 腕ピボット
    var armLPivot = new THREE.Group();
    armLPivot.position.set(-0.24, 0.96, 0);
    bodyPivot.add(armLPivot);
    var armL = new THREE.Mesh(g.limb, coatMat);
    armL.position.y = -0.16;
    armL.castShadow = true;
    armLPivot.add(armL);

    var armRPivot = new THREE.Group();
    armRPivot.position.set(0.24, 0.96, 0);
    bodyPivot.add(armRPivot);
    var armR = new THREE.Mesh(g.limb, coatMat);
    armR.position.y = -0.16;
    armR.castShadow = true;
    armRPivot.add(armR);

    // 頭部ピボット
    var headPivot = new THREE.Group();
    headPivot.position.set(0, 1.25, 0);
    bodyPivot.add(headPivot);

    var head = new THREE.Mesh(g.head, mats.charSkinWarm);
    head.castShadow = true;
    headPivot.add(head);

    var hair = new THREE.Mesh(g.beret, opts.hatMat || mats.charHairChestnut);
    hair.position.set(0, 0.14, -0.02);
    hair.rotation.x = -0.15;
    hair.castShadow = true;
    headPivot.add(hair);

    // 視線方向がはっきり分かる立体目と眉
    var eyeL = new THREE.Mesh(g.eyeWhite, mats.charEyeSclera);
    eyeL.position.set(-0.072, 0.02, 0.178);
    headPivot.add(eyeL);
    var pupilL = new THREE.Mesh(g.eyePupil, mats.charEyePupil);
    pupilL.position.set(0, 0, 0.024);
    eyeL.add(pupilL);

    var eyeR = new THREE.Mesh(g.eyeWhite, mats.charEyeSclera);
    eyeR.position.set(0.072, 0.02, 0.178);
    headPivot.add(eyeR);
    var pupilR = new THREE.Mesh(g.eyePupil, mats.charEyePupil);
    pupilR.position.set(0, 0, 0.024);
    eyeR.add(pupilR);

    var browL = new THREE.Mesh(g.brow, mats.charHairChestnut);
    browL.position.set(-0.075, 0.082, 0.185);
    browL.rotation.z = Math.PI * 0.5;
    headPivot.add(browL);

    var browR = new THREE.Mesh(g.brow, mats.charHairChestnut);
    browR.position.set(0.075, 0.082, 0.185);
    browR.rotation.z = Math.PI * 0.5;
    headPivot.add(browR);

    // コミカルな怒りでぷくっと膨らむ赤頬（記号を使わない感情表現）
    var cheekL = new THREE.Mesh(g.cheek, mats.outrageRedCheek);
    cheekL.position.set(-0.145, -0.035, 0.135);
    cheekL.scale.setScalar(0.01);
    cheekL.visible = false;
    headPivot.add(cheekL);

    var cheekR = new THREE.Mesh(g.cheek, mats.outrageRedCheek);
    cheekR.position.set(0.145, -0.035, 0.135);
    cheekR.scale.setScalar(0.01);
    cheekR.visible = false;
    headPivot.add(cheekR);

    return {
      root: rootGroup,
      bodyPivot: bodyPivot,
      headPivot: headPivot,
      armLPivot: armLPivot,
      armRPivot: armRPivot,
      legL: legL,
      legR: legR,
      browL: browL,
      browR: browR,
      cheekL: cheekL,
      cheekR: cheekR,
      pupilL: pupilL,
      pupilR: pupilR
    };
  }

  // 大人の足元に広がるソフトな視線扇形ジオメトリ
  function createGazeSectorGeometry(halfAngle, range) {
    var segs = 20;
    var geo = new THREE.BufferGeometry();
    var positions = [];
    var uvs = [];
    var indices = [];

    // 頂点0: 足元中心 (u=0.5, v=0)
    positions.push(0, 0.028, 0);
    uvs.push(0.5, 0);

    for (var i = 0; i <= segs; i++) {
      var t = i / segs;
      var ang = -halfAngle + t * halfAngle * 2;
      // local +Z を正面とする
      var x = Math.sin(ang) * range;
      var z = Math.cos(ang) * range;
      positions.push(x, 0.028, z);
      uvs.push(t, 1.0);
    }

    for (var j = 1; j <= segs; j++) {
      indices.push(0, j, j + 1);
    }

    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  // =========================================================================
  // 4. ゲームワールド＆インタラクティブ状態マシン構築
  // =========================================================================

  function initPlazaGame() {
    var canvas = document.getElementById('plaza-canvas');
    if (!canvas || typeof THREE === 'undefined') return;

    var renderer = new THREE.WebGLRenderer({
      canvas: canvas,
      antialias: true,
      powerPreference: 'high-performance'
    });
    renderer.setPixelRatio(Math.min(root.devicePixelRatio || 1, 2));
    renderer.setSize(root.innerWidth, root.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    if ('outputColorSpace' in renderer && THREE.SRGBColorSpace) {
      renderer.outputColorSpace = THREE.SRGBColorSpace;
    } else if ('outputEncoding' in renderer && THREE.sRGBEncoding) {
      renderer.outputEncoding = THREE.sRGBEncoding;
    }

    var scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x556677, 0.0135);

    var camera = new THREE.PerspectiveCamera(43, root.innerWidth / root.innerHeight, 0.25, 220);
    camera.position.set(-2.5, 11.2, 14.5);

    var texPacks = Textures.buildAll();
    var matPack = buildMaterialRegistry(texPacks);
    var MAT = matPack.mats;
    var gShared = ensureSharedGeometries();

    // 空ドーム（グラデーション）
    var skyDome = new THREE.Mesh(new THREE.SphereGeometry(130, 32, 20), MAT.skyDomeGrad);
    scene.add(skyDome);

    // ライティング（飽和した中間色と自然な陰影コントラスト、白飛ばしなし）
    var hemiLight = new THREE.HemisphereLight(0xb9cee6, 0x3a352f, 0.62);
    scene.add(hemiLight);

    var sunLight = new THREE.DirectionalLight(0xffe6c2, 1.28);
    sunLight.position.set(14, 24, 15);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 65;
    sunLight.shadow.camera.left = -18;
    sunLight.shadow.camera.right = 18;
    sunLight.shadow.camera.top = 18;
    sunLight.shadow.camera.bottom = -18;
    sunLight.shadow.bias = -0.0005;
    scene.add(sunLight);

    var bakeryWarmLight = new THREE.PointLight(0xff9e3d, 1.35, 9.5, 2);
    bakeryWarmLight.position.set(-5.5, 1.8, -4.2);
    scene.add(bakeryWarmLight);

    var elevatorInteriorLight = new THREE.PointLight(0xffe2ad, 0.95, 6.5, 2);
    elevatorInteriorLight.position.set(6.2, 2.1, -2.6);
    scene.add(elevatorInteriorLight);

    // -----------------------------------------------------------------------
    // 地面・水たまり・遠景シルエット・InstancedMesh 群
    // -----------------------------------------------------------------------
    var groundGeo = createBeveledSlabGeometry(30, 26, 0.5, 1.2, 0.08);
    groundGeo.rotateX(-Math.PI * 0.5);
    var groundMesh = new THREE.Mesh(groundGeo, MAT.plazaCobble);
    groundMesh.position.set(0, -0.25, 0.5);
    groundMesh.receiveShadow = true;
    scene.add(groundMesh);

    // レイキャスト用の水平地面プレーン
    var groundHitPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(34, 30),
      MAT.contactShadowAO
    );
    groundHitPlane.rotation.x = -Math.PI * 0.5;
    groundHitPlane.visible = false;
    scene.add(groundHitPlane);

    // 石畳の水たまり（3箇所、滑らかな楕円円盤）
    var puddles = [];
    var puddleSpecs = [
      { x: -2.0, z: 2.3, sx: 1.5, sz: 1.05, rot: 0.3 },
      { x: 2.8, z: 0.9, sx: 1.8, sz: 1.2, rot: -0.4 },
      { x: 5.5, z: 1.1, sx: 1.25, sz: 0.95, rot: 0.2 }
    ];
    var puddleBaseGeo = new THREE.CircleGeometry(1.0, 32);
    puddleBaseGeo.rotateX(-Math.PI * 0.5);
    for (var pi = 0; pi < puddleSpecs.length; pi++) {
      var ps = puddleSpecs[pi];
      var pm = new THREE.Mesh(puddleBaseGeo, MAT.rainWaterPuddle);
      pm.position.set(ps.x, 0.014, ps.z);
      pm.scale.set(ps.sx, 1, ps.sz);
      pm.rotation.y = ps.rot;
      pm.receiveShadow = true;
      scene.add(pm);
      puddles.push(pm);
    }

    // 外周遠景地面と街並みシルエット（グラデーション空とフォグの奥行きを引き立てる配置）
    var outerApron = new THREE.Mesh(
      new THREE.CircleGeometry(95, 40),
      MAT.distantTownStone
    );
    outerApron.rotation.x = -Math.PI * 0.5;
    outerApron.position.y = -0.28;
    scene.add(outerApron);

    var bgTownSpecs = [
      { x: -21, z: -22, w: 4.6, h: 6.2, d: 4.2 },
      { x: -14, z: -25, w: 4.8, h: 7.4, d: 4.5 },
      { x: -6.5, z: -27, w: 5.0, h: 6.5, d: 4.4 },
      { x: 1.5, z: -26, w: 4.4, h: 7.8, d: 4.4 },
      { x: 9.5, z: -25, w: 5.2, h: 6.8, d: 4.5 },
      { x: 17.5, z: -22, w: 4.6, h: 7.2, d: 4.2 },
      { x: -23, z: -11, w: 4.4, h: 5.8, d: 4.8 },
      { x: 23, z: -10, w: 4.4, h: 6.4, d: 4.8 }
    ];
    for (var bi = 0; bi < bgTownSpecs.length; bi++) {
      var bt = bgTownSpecs[bi];
      var bgMesh = new THREE.Mesh(
        createBeveledSlabGeometry(bt.w, bt.h, bt.d, 0.2, 0.1),
        MAT.distantTownStone
      );
      bgMesh.position.set(bt.x, bt.h * 0.5 - 0.25, bt.z);
      scene.add(bgMesh);
      var roofCone = new THREE.Mesh(
        new THREE.ConeGeometry(bt.w * 0.68, 2.1, 4),
        MAT.bakeryBrickWall
      );
      roofCone.position.set(bt.x, bt.h + 0.78, bt.z);
      roofCone.rotation.y = Math.PI * 0.25;
      scene.add(roofCone);
    }

    // InstancedMesh 1: 広場外周・花壇の面取り縁石 (96個)
    var curbStoneGeo = createBeveledSlabGeometry(0.68, 0.22, 0.36, 0.06, 0.035);
    var curbInst = new THREE.InstancedMesh(curbStoneGeo, MAT.terraceGranite, 96);
    curbInst.castShadow = true;
    curbInst.receiveShadow = true;
    var dummy = new THREE.Object3D();
    var cIdx = 0;
    for (var ci = 0; ci < 36 && cIdx < 96; ci++) {
      dummy.position.set(-12.2 + ci * 0.7, 0.09, -7.8);
      dummy.rotation.set(0, (ci % 3 - 1) * 0.03, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      curbInst.setMatrixAt(cIdx++, dummy.matrix);
    }
    for (var cj = 0; cj < 30 && cIdx < 96; cj++) {
      dummy.position.set(-12.6, 0.09, -7.2 + cj * 0.62);
      dummy.rotation.set(0, Math.PI * 0.5, 0);
      dummy.updateMatrix();
      curbInst.setMatrixAt(cIdx++, dummy.matrix);
    }
    for (var ck = 0; ck < 30 && cIdx < 96; ck++) {
      dummy.position.set(12.6, 0.09, -7.2 + ck * 0.62);
      dummy.rotation.set(0, Math.PI * 0.5, 0);
      dummy.updateMatrix();
      curbInst.setMatrixAt(cIdx++, dummy.matrix);
    }
    curbInst.count = cIdx;
    curbInst.instanceMatrix.needsUpdate = true;
    scene.add(curbInst);

    // -----------------------------------------------------------------------
    // 第1段階エリア：パン屋（看板・文字一切なし、ガラス越しのパン実物と湯気）
    // -----------------------------------------------------------------------
    var bakeryGroup = new THREE.Group();
    bakeryGroup.position.set(-5.5, 0, -5.0);
    scene.add(bakeryGroup);

    var bakeryBody = new THREE.Mesh(
      createBeveledSlabGeometry(5.2, 4.4, 3.0, 0.18, 0.08),
      MAT.bakeryBrickWall
    );
    bakeryBody.position.set(0, 2.2, -0.4);
    bakeryBody.castShadow = true;
    bakeryBody.receiveShadow = true;
    bakeryGroup.add(bakeryBody);

    var bakeryRoof = new THREE.Mesh(
      createBeveledSlabGeometry(5.6, 0.42, 3.4, 0.12, 0.06),
      MAT.terraceGranite
    );
    bakeryRoof.position.set(0, 4.5, -0.4);
    bakeryRoof.castShadow = true;
    bakeryGroup.add(bakeryRoof);

    // パン屋足元の長手AO接触影
    var bakeryAO = new THREE.Mesh(gShared.aoDisc, MAT.contactShadowAO);
    bakeryAO.position.set(0, 0.015, 0.9);
    bakeryAO.scale.set(5.4, 2.2, 1);
    bakeryGroup.add(bakeryAO);

    // ストライプ日除けオーニング（緩やかな曲面スラブ）
    var awningMesh = new THREE.Mesh(
      createBeveledSlabGeometry(4.8, 0.12, 1.65, 0.06, 0.03),
      MAT.bakeryStripedAwning
    );
    awningMesh.position.set(0, 2.85, 1.55);
    awningMesh.rotation.x = 0.34;
    awningMesh.castShadow = true;
    bakeryGroup.add(awningMesh);

    // 店内オーブンの暖かな光面と木製カウンター
    var ovenBackdrop = new THREE.Mesh(
      createBeveledSlabGeometry(3.6, 1.5, 0.2, 0.1, 0.03),
      MAT.bakeryOvenGlow
    );
    ovenBackdrop.position.set(0, 1.65, 0.85);
    bakeryGroup.add(ovenBackdrop);

    var bakeryCounter = new THREE.Mesh(
      createBeveledSlabGeometry(4.2, 1.02, 0.95, 0.08, 0.04),
      MAT.walnutWood
    );
    bakeryCounter.position.set(0, 0.51, 1.38);
    bakeryCounter.castShadow = true;
    bakeryCounter.receiveShadow = true;
    bakeryGroup.add(bakeryCounter);

    // InstancedMesh 2: ショーケース内にぎっしり並ぶ焼き立てパン (36個)
    var showcaseBreadInst = new THREE.InstancedMesh(gShared.baguette, MAT.bakedBreadCrust, 36);
    showcaseBreadInst.castShadow = true;
    var sbIdx = 0;
    for (var tier = 0; tier < 3; tier++) {
      for (var slot = 0; slot < 12; slot++) {
        dummy.position.set(-7.1 + slot * 0.29, 1.12 + tier * 0.32, -3.72 - tier * 0.16);
        dummy.rotation.set(0.25, 0.35 + (slot % 3) * 0.18, Math.PI * 0.44);
        var sc = 0.72 + (slot % 2) * 0.12;
        dummy.scale.set(sc, sc, sc);
        dummy.updateMatrix();
        showcaseBreadInst.setMatrixAt(sbIdx++, dummy.matrix);
      }
    }
    showcaseBreadInst.instanceMatrix.needsUpdate = true;
    scene.add(showcaseBreadInst);

    // ショーケース透明ガラスと木枠
    var glassCase = new THREE.Mesh(
      createBeveledSlabGeometry(4.0, 1.25, 0.12, 0.06, 0.02),
      MAT.showcaseGlass
    );
    glassCase.position.set(0, 1.62, 1.72);
    bakeryGroup.add(glassCase);

    // 先頭カウンター受け渡しトレイと「今まさに狙う焼き立てパン」
    var pickupBoard = new THREE.Mesh(
      createBeveledSlabGeometry(0.75, 0.06, 0.48, 0.08, 0.02),
      MAT.darkTimberFrame
    );
    pickupBoard.position.set(0.2, 1.05, 1.62);
    bakeryGroup.add(pickupBoard);

    var counterTargetBread = buildBreadLootProp(MAT);
    counterTargetBread.position.set(-5.3, 1.10, -3.38);
    scene.add(counterTargetBread);

    // パン屋から立ち上る白い湯気パフ（文字や看板の代わりに焼き立てを表現）
    var steamPuffs = [];
    var steamGeo = new THREE.SphereGeometry(0.12, 16, 12);
    for (var si = 0; si < 5; si++) {
      var sp = new THREE.Mesh(steamGeo, MAT.steamPuffMat);
      sp.position.set(-5.3 + (si - 2) * 0.22, 1.3 + si * 0.22, -3.35);
      scene.add(sp);
      steamPuffs.push({ mesh: sp, phase: si * 1.25, baseX: -5.3 + (si - 2) * 0.18 });
    }

    // 先頭客の気を引く広場の鳩（3Dメッシュ）
    var pigeonGroup = new THREE.Group();
    pigeonGroup.position.set(-7.8, 0, -2.1);
    var pBody = new THREE.Mesh(createCapsuleLatheGeometry(0.085, 0.065, 0.12, 18, 5), MAT.pigeonFeather);
    pBody.rotation.x = Math.PI * 0.42;
    pBody.position.y = 0.14;
    pBody.castShadow = true;
    pigeonGroup.add(pBody);
    var pHead = new THREE.Mesh(new THREE.SphereGeometry(0.058, 16, 12), MAT.pigeonFeather);
    pHead.position.set(0, 0.23, 0.09);
    pigeonGroup.add(pHead);
    var pAO = new THREE.Mesh(gShared.aoDisc, MAT.contactShadowAO);
    pAO.position.y = 0.01;
    pAO.scale.setScalar(0.32);
    pigeonGroup.add(pAO);
    scene.add(pigeonGroup);

    // -----------------------------------------------------------------------
    // 第2段階エリア：傘立てと置き傘（自分色の立派な傘＋他人の色傘）
    // -----------------------------------------------------------------------
    var umbrellaStandGroup = new THREE.Group();
    umbrellaStandGroup.position.set(0.4, 0, -2.4);
    scene.add(umbrellaStandGroup);

    var standAO = new THREE.Mesh(gShared.aoDisc, MAT.contactShadowAO);
    standAO.position.y = 0.012;
    standAO.scale.setScalar(0.95);
    umbrellaStandGroup.add(standAO);

    var standBody = new THREE.Mesh(createCeramicStandGeometry(), MAT.ceramicUmbrellaStand);
    standBody.castShadow = true;
    standBody.receiveShadow = true;
    umbrellaStandGroup.add(standBody);

    var standBrassRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.34, 0.024, 14, 28),
      MAT.warmBrassMetal
    );
    standBrassRim.rotation.x = Math.PI * 0.5;
    standBrassRim.position.y = 0.83;
    umbrellaStandGroup.add(standBrassRim);

    // 傘立てに入っている他人の色傘3本（常駐）
    var residentStandMats = [MAT.adultNavyCloth, MAT.adultOliveCloth, MAT.adultMustardCloth];
    for (var ui = 0; ui < residentStandMats.length; ui++) {
      var uProp = buildUmbrellaProp(MAT, residentStandMats[ui], false, false);
      var uAng = (ui / 3) * Math.PI * 1.4 - 0.9;
      uProp.position.set(Math.cos(uAng) * 0.11, 0.14, Math.sin(uAng) * 0.11);
      uProp.rotation.set(Math.sin(uAng) * 0.16, uAng, -Math.cos(uAng) * 0.16);
      umbrellaStandGroup.add(uProp);
    }

    // 狙い目の「主人公の服と同じ珊瑚朱色の立派な置き傘」
    var standTargetCrimsonUmbrella = buildUmbrellaProp(MAT, MAT.protagonistCoralCloth, false, false);
    standTargetCrimsonUmbrella.position.set(0.08, 0.18, 0.09);
    standTargetCrimsonUmbrella.rotation.set(0.18, 0.5, -0.14);
    umbrellaStandGroup.add(standTargetCrimsonUmbrella);

    // 持ち替えた後に傘立てに突っ込まれる「主人公の貧相な折れ傘」
    var standLeftBehindShabbyUmbrella = buildUmbrellaProp(MAT, MAT.shabbyGreyUmbrellaCloth, false, true);
    standLeftBehindShabbyUmbrella.position.set(0.08, 0.12, 0.09);
    standLeftBehindShabbyUmbrella.rotation.set(0.28, 0.4, -0.24);
    standLeftBehindShabbyUmbrella.visible = false;
    umbrellaStandGroup.add(standLeftBehindShabbyUmbrella);

    // -----------------------------------------------------------------------
    // 第3段階＆蓄積エリア：エレベーター塔（物理丸閉ボタン＆開閉扉）と2階テラス
    // -----------------------------------------------------------------------
    var towerGroup = new THREE.Group();
    towerGroup.position.set(6.2, 0, -2.6);
    scene.add(towerGroup);

    var towerAO = new THREE.Mesh(gShared.aoDisc, MAT.contactShadowAO);
    towerAO.position.set(-0.6, 0.014, 0);
    towerAO.scale.set(5.2, 3.2, 1);
    towerGroup.add(towerAO);

    // エレベーター背面レンガ壁と鉄骨ガラスシャフト
    var shaftBackWall = new THREE.Mesh(
      createBeveledSlabGeometry(2.5, 7.6, 0.36, 0.1, 0.04),
      MAT.bakeryBrickWall
    );
    shaftBackWall.position.set(0, 3.8, -1.12);
    shaftBackWall.castShadow = true;
    shaftBackWall.receiveShadow = true;
    towerGroup.add(shaftBackWall);

    var pillarOffsets = [
      [-1.12, -0.95],
      [1.12, -0.95],
      [-1.12, 0.95],
      [1.12, 0.95]
    ];
    for (var fi = 0; fi < pillarOffsets.length; fi++) {
      var ironPost = new THREE.Mesh(
        createBeveledSlabGeometry(0.16, 7.6, 0.16, 0.03, 0.02),
        MAT.wroughtIronDark
      );
      ironPost.position.set(pillarOffsets[fi][0], 3.8, pillarOffsets[fi][1]);
      ironPost.castShadow = true;
      towerGroup.add(ironPost);
    }

    var shaftSideGlassL = new THREE.Mesh(
      createBeveledSlabGeometry(0.08, 7.2, 1.75, 0.02, 0.01),
      MAT.showcaseGlass
    );
    shaftSideGlassL.position.set(-1.12, 3.7, 0);
    towerGroup.add(shaftSideGlassL);

    var shaftSideGlassR = new THREE.Mesh(
      createBeveledSlabGeometry(0.08, 7.2, 1.75, 0.02, 0.01),
      MAT.showcaseGlass
    );
    shaftSideGlassR.position.set(1.12, 3.7, 0);
    towerGroup.add(shaftSideGlassR);

    var shaftCrown = new THREE.Mesh(
      createBeveledSlabGeometry(2.75, 0.45, 2.35, 0.1, 0.05),
      MAT.wroughtIronDark
    );
    shaftCrown.position.set(0, 7.65, 0);
    shaftCrown.castShadow = true;
    towerGroup.add(shaftCrown);

    // 昇降するエレベーターかご本体
    var elevatorCab = new THREE.Group();
    elevatorCab.position.set(0, 0.08, 0);
    towerGroup.add(elevatorCab);

    var cabFloor = new THREE.Mesh(
      createBeveledSlabGeometry(2.12, 0.14, 1.82, 0.05, 0.02),
      MAT.walnutWood
    );
    cabFloor.receiveShadow = true;
    elevatorCab.add(cabFloor);

    var cabRoof = new THREE.Mesh(
      createBeveledSlabGeometry(2.14, 0.14, 1.84, 0.05, 0.02),
      MAT.wroughtIronDark
    );
    cabRoof.position.y = 2.42;
    cabRoof.castShadow = true;
    elevatorCab.add(cabRoof);

    // エレベーター左右開閉扉（ヘアライン鋼）
    var doorLeftMesh = new THREE.Mesh(
      createBeveledSlabGeometry(0.98, 2.26, 0.09, 0.03, 0.015),
      MAT.elevatorBrushedSteel
    );
    doorLeftMesh.position.set(-0.92, 1.2, 0.88);
    doorLeftMesh.castShadow = true;
    doorLeftMesh.receiveShadow = true;
    elevatorCab.add(doorLeftMesh);

    var doorRightMesh = new THREE.Mesh(
      createBeveledSlabGeometry(0.98, 2.26, 0.09, 0.03, 0.015),
      MAT.elevatorBrushedSteel
    );
    doorRightMesh.position.set(0.92, 1.2, 0.88);
    doorRightMesh.castShadow = true;
    doorRightMesh.receiveShadow = true;
    elevatorCab.add(doorRightMesh);

    // 記号ゼロの「物理丸閉ボタン」（真鍮台座＋押し込まれる珊瑚朱ブラス丸ボタン）
    var buttonPanelGroup = new THREE.Group();
    buttonPanelGroup.position.set(0.92, 1.15, 0.52);
    elevatorCab.add(buttonPanelGroup);

    var buttonBezel = new THREE.Mesh(
      createBeveledSlabGeometry(0.24, 0.34, 0.08, 0.05, 0.02),
      MAT.warmBrassMetal
    );
    buttonBezel.rotation.y = -Math.PI * 0.38;
    buttonPanelGroup.add(buttonBezel);

    var closeButtonCapMesh = new THREE.Mesh(
      createCapsuleLatheGeometry(0.075, 0.068, 0.06, 24, 6),
      MAT.elevatorCloseButtonCap
    );
    closeButtonCapMesh.rotation.z = Math.PI * 0.5;
    closeButtonCapMesh.rotation.y = -Math.PI * 0.38 + Math.PI * 0.5;
    closeButtonCapMesh.position.set(-0.04, 0, 0.02);
    buttonPanelGroup.add(closeButtonCapMesh);

    // 2階石造りテラス（y = 4.55、戦利品が実物として積み上がる拠点）
    var terraceGroup = new THREE.Group();
    terraceGroup.position.set(3.5, 4.55, -2.6);
    scene.add(terraceGroup);

    var terraceDeck = new THREE.Mesh(
      createBeveledSlabGeometry(4.4, 0.32, 3.6, 0.16, 0.06),
      MAT.terraceGranite
    );
    terraceDeck.position.set(-0.6, -0.16, 0);
    terraceDeck.castShadow = true;
    terraceDeck.receiveShadow = true;
    terraceGroup.add(terraceDeck);

    // テラスを支える1階古典石柱2本
    for (var tpi = 0; tpi < 2; tpi++) {
      var colZ = tpi === 0 ? -1.05 : -4.15;
      var supCol = new THREE.Mesh(createClassicalColumnGeometry(4.42, 0.28), MAT.terraceGranite);
      supCol.position.set(1.15, 0, colZ);
      supCol.castShadow = true;
      supCol.receiveShadow = true;
      scene.add(supCol);
      var supAO = new THREE.Mesh(gShared.aoDisc, MAT.contactShadowAO);
      supAO.position.set(1.15, 0.012, colZ);
      supAO.scale.setScalar(1.15);
      scene.add(supAO);
    }

    // InstancedMesh 3: 2階テラス欄干の回転体石スピンドル (34本)
    var balusterGeo = createCapsuleLatheGeometry(0.055, 0.045, 0.62, 16, 4);
    var balusterInst = new THREE.InstancedMesh(balusterGeo, MAT.terraceGranite, 34);
    balusterInst.castShadow = true;
    var bCount = 0;
    for (var bx = 0; bx < 13 && bCount < 34; bx++) {
      dummy.position.set(1.0 + bx * 0.31, 4.92, -0.92);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      balusterInst.setMatrixAt(bCount++, dummy.matrix);
    }
    for (var bx2 = 0; bx2 < 13 && bCount < 34; bx2++) {
      dummy.position.set(1.0 + bx2 * 0.31, 4.92, -4.28);
      dummy.updateMatrix();
      balusterInst.setMatrixAt(bCount++, dummy.matrix);
    }
    for (var bz = 0; bz < 8 && bCount < 34; bz++) {
      dummy.position.set(0.85, 4.92, -4.1 + bz * 0.43);
      dummy.updateMatrix();
      balusterInst.setMatrixAt(bCount++, dummy.matrix);
    }
    balusterInst.count = bCount;
    balusterInst.instanceMatrix.needsUpdate = true;
    scene.add(balusterInst);

    var terraceRailFront = new THREE.Mesh(
      createBeveledSlabGeometry(4.1, 0.10, 0.16, 0.03, 0.02),
      MAT.terraceGranite
    );
    terraceRailFront.position.set(-0.55, 0.74, 1.68);
    terraceGroup.add(terraceRailFront);

    var terraceRailSide = new THREE.Mesh(
      createBeveledSlabGeometry(0.16, 0.10, 3.45, 0.03, 0.02),
      MAT.terraceGranite
    );
    terraceRailSide.position.set(-2.64, 0.74, 0);
    terraceGroup.add(terraceRailSide);

    // テラス自席の丸テーブル（蓄積戦利品1：焼き立てパンが積み上がる）
    var terraceTableGroup = new THREE.Group();
    terraceTableGroup.position.set(-0.9, 0, 0.15);
    terraceGroup.add(terraceTableGroup);

    var tTableAO = new THREE.Mesh(gShared.aoDisc, MAT.contactShadowAO);
    tTableAO.position.y = 0.012;
    tTableAO.scale.setScalar(0.95);
    terraceTableGroup.add(tTableAO);

    var tTablePedestal = new THREE.Mesh(
      createClassicalColumnGeometry(0.72, 0.13),
      MAT.wroughtIronDark
    );
    tTablePedestal.castShadow = true;
    terraceTableGroup.add(tTablePedestal);

    var tTableTop = new THREE.Mesh(
      new THREE.CylinderGeometry(0.66, 0.64, 0.07, 32),
      MAT.walnutWood
    );
    tTableTop.position.y = 0.74;
    tTableTop.castShadow = true;
    tTableTop.receiveShadow = true;
    terraceTableGroup.add(tTableTop);

    // テラス自席の真鍮傘コレクションラック（蓄積戦利品2：自分色の傘が増えていく）
    var terraceRackGroup = new THREE.Group();
    terraceRackGroup.position.set(-1.85, 0, -0.85);
    terraceGroup.add(terraceRackGroup);

    var rackAO = new THREE.Mesh(gShared.aoDisc, MAT.contactShadowAO);
    rackAO.position.y = 0.012;
    rackAO.scale.setScalar(0.72);
    terraceRackGroup.add(rackAO);

    var rackBaseRing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.36, 0.40, 0.08, 28),
      MAT.warmBrassMetal
    );
    rackBaseRing.position.y = 0.04;
    rackBaseRing.castShadow = true;
    terraceRackGroup.add(rackBaseRing);

    var rackUpperRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.33, 0.025, 14, 28),
      MAT.warmBrassMetal
    );
    rackUpperRing.rotation.x = Math.PI * 0.5;
    rackUpperRing.position.y = 0.66;
    terraceRackGroup.add(rackUpperRing);

    for (var rpi = 0; rpi < 3; rpi++) {
      var rAng = (rpi / 3) * Math.PI * 2;
      var rPost = new THREE.Mesh(
        createCapsuleLatheGeometry(0.02, 0.02, 0.62, 12, 4),
        MAT.warmBrassMetal
      );
      rPost.position.set(Math.cos(rAng) * 0.33, 0.35, Math.sin(rAng) * 0.33);
      terraceRackGroup.add(rPost);
    }

    // 永続蓄積される3D戦利品コンテナ
    var bankedBreadGroup = new THREE.Group();
    bankedBreadGroup.position.set(0, 0.78, 0);
    terraceTableGroup.add(bankedBreadGroup);

    var bankedUmbrellaGroup = new THREE.Group();
    bankedUmbrellaGroup.position.set(0, 0.08, 0);
    terraceRackGroup.add(bankedUmbrellaGroup);

    // -----------------------------------------------------------------------
    // 物陰（隠れる場所：植え込み・荷車・石柱・木製ベンチ）＋ InstancedMesh 葉群
    // -----------------------------------------------------------------------
    var coverSpots = [
      { id: 'cover_hedge_queue_back', kind: 'hedge', x: -3.5, z: 3.3, radius: 1.38, blockRadius: 0.92 },
      { id: 'cover_bakery_cart', kind: 'cart', x: -3.1, z: 0.9, radius: 1.42, blockRadius: 0.96 },
      { id: 'cover_arcade_pillar', kind: 'pillar', x: -3.2, z: -1.5, radius: 1.34, blockRadius: 0.76 },
      { id: 'cover_outer_hedge', kind: 'hedge', x: -8.3, z: 1.3, radius: 1.38, blockRadius: 0.92 },
      { id: 'cover_center_bench', kind: 'bench', x: -1.3, z: -0.3, radius: 1.42, blockRadius: 0.88 },
      { id: 'cover_plaza_hedge', kind: 'hedge', x: 1.0, z: 1.9, radius: 1.42, blockRadius: 0.95 },
      { id: 'cover_elevator_hedge', kind: 'hedge', x: 3.9, z: -0.7, radius: 1.40, blockRadius: 0.92 }
    ];

    var occluders = [
      // パン屋建物の実体壁AABB
      { type: 'box', minX: -8.1, maxX: -2.9, minZ: -6.8, maxZ: -3.5 },
      // エレベーター背面壁AABB
      { type: 'box', minX: 5.0, maxX: 7.4, minZ: -3.9, maxZ: -3.3 }
    ];

    var hedgeCenters = [];
    var coverRingMeshes = [];

    for (var csi = 0; csi < coverSpots.length; csi++) {
      var cs = coverSpots[csi];
      occluders.push({ type: 'circle', id: cs.id, x: cs.x, z: cs.z, blockRadius: cs.blockRadius });

      // 物陰の接地AO
      var csAO = new THREE.Mesh(gShared.aoDisc, MAT.contactShadowAO);
      csAO.position.set(cs.x, 0.012, cs.z);
      csAO.scale.setScalar(1.45);
      scene.add(csAO);

      // 潜伏可能範囲のソフトな緑光輪（記号なし）
      var safeRing = new THREE.Mesh(gShared.aoDisc, MAT.coverSafeGlow);
      safeRing.position.set(cs.x, 0.018, cs.z);
      safeRing.scale.setScalar(cs.radius * 1.48);
      scene.add(safeRing);
      coverRingMeshes.push({ spot: cs, mesh: safeRing });

      if (cs.kind === 'hedge') {
        var planter = new THREE.Mesh(
          createBeveledSlabGeometry(1.45, 0.42, 1.15, 0.14, 0.05),
          MAT.terraceGranite
        );
        planter.position.set(cs.x, 0.21, cs.z);
        planter.castShadow = true;
        planter.receiveShadow = true;
        scene.add(planter);
        hedgeCenters.push({ x: cs.x, y: 0.66, z: cs.z, rx: 0.68, rz: 0.52 });
      } else if (cs.kind === 'cart') {
        var cartGroup = new THREE.Group();
        cartGroup.position.set(cs.x, 0, cs.z);
        var cartBed = new THREE.Mesh(
          createBeveledSlabGeometry(1.45, 0.68, 0.96, 0.08, 0.04),
          MAT.walnutWood
        );
        cartBed.position.y = 0.66;
        cartBed.castShadow = true;
        cartBed.receiveShadow = true;
        cartGroup.add(cartBed);
        var sack = new THREE.Mesh(
          createCapsuleLatheGeometry(0.28, 0.22, 0.34, 20, 6),
          MAT.adultMustardCloth
        );
        sack.position.set(-0.2, 1.14, 0);
        sack.rotation.z = 0.28;
        sack.castShadow = true;
        cartGroup.add(sack);
        for (var wi = 0; wi < 2; wi++) {
          var wheel = new THREE.Mesh(
            new THREE.TorusGeometry(0.32, 0.045, 14, 24),
            MAT.wroughtIronDark
          );
          wheel.position.set(0, 0.34, wi === 0 ? -0.52 : 0.52);
          wheel.castShadow = true;
          cartGroup.add(wheel);
        }
        scene.add(cartGroup);
      } else if (cs.kind === 'pillar') {
        var colMesh = new THREE.Mesh(
          createClassicalColumnGeometry(2.95, 0.34),
          MAT.terraceGranite
        );
        colMesh.position.set(cs.x, 0, cs.z);
        colMesh.castShadow = true;
        colMesh.receiveShadow = true;
        scene.add(colMesh);
      } else if (cs.kind === 'bench') {
        var benchGroup = new THREE.Group();
        benchGroup.position.set(cs.x, 0, cs.z);
        benchGroup.rotation.y = 0.35;
        var seat = new THREE.Mesh(
          createBeveledSlabGeometry(1.55, 0.10, 0.56, 0.04, 0.02),
          MAT.walnutWood
        );
        seat.position.y = 0.48;
        seat.castShadow = true;
        benchGroup.add(seat);
        var backrest = new THREE.Mesh(
          createBeveledSlabGeometry(1.55, 0.54, 0.09, 0.04, 0.02),
          MAT.walnutWood
        );
        backrest.position.set(0, 0.82, -0.22);
        backrest.rotation.x = -0.14;
        backrest.castShadow = true;
        benchGroup.add(backrest);
        for (var bli = -1; bli <= 1; bli += 2) {
          var bLeg = new THREE.Mesh(
            createBeveledSlabGeometry(0.12, 0.48, 0.52, 0.03, 0.02),
            MAT.wroughtIronDark
          );
          bLeg.position.set(bli * 0.62, 0.24, 0);
          bLeg.castShadow = true;
          benchGroup.add(bLeg);
        }
        scene.add(benchGroup);
      }
    }

    // 外周街路樹の葉冠も InstancedMesh に統合
    var treeTrunkPositions = [
      [-10.2, -5.2],
      [9.8, -5.6],
      [-10.5, 5.5],
      [9.6, 5.2]
    ];
    for (var ti = 0; ti < treeTrunkPositions.length; ti++) {
      var tx = treeTrunkPositions[ti][0];
      var tz = treeTrunkPositions[ti][1];
      var trunk = new THREE.Mesh(
        createCapsuleLatheGeometry(0.24, 0.16, 2.2, 18, 5),
        MAT.darkTimberFrame
      );
      trunk.position.set(tx, 1.1, tz);
      trunk.castShadow = true;
      scene.add(trunk);
      hedgeCenters.push({ x: tx, y: 2.65, z: tz, rx: 1.25, rz: 1.25, isTree: true });
    }

    // InstancedMesh 4: 植え込みと街路樹の高密度葉クラスター (192個)
    var leafClusterGeo = new THREE.SphereGeometry(0.32, 16, 12);
    var leafInst = new THREE.InstancedMesh(leafClusterGeo, MAT.hedgeFoliage, 192);
    leafInst.castShadow = true;
    leafInst.receiveShadow = true;
    var lfIdx = 0;
    for (var hi = 0; hi < hedgeCenters.length; hi++) {
      var hc = hedgeCenters[hi];
      var perSpot = hc.isTree ? 22 : 26;
      for (var lj = 0; lj < perSpot && lfIdx < 192; lj++) {
        var ang = (lj / perSpot) * Math.PI * 2 + lj * 1.7;
        var rad = ((lj % 5) / 4) * 0.85;
        var lx = hc.x + Math.cos(ang) * hc.rx * rad;
        var lz = hc.z + Math.sin(ang) * hc.rz * rad;
        var ly = hc.y + (hc.isTree ? Math.sin(lj * 0.9) * 0.55 : ((lj % 3) * 0.17));
        dummy.position.set(lx, ly, lz);
        dummy.rotation.set(lj * 0.4, lj * 0.8, 0);
        var lScale = hc.isTree ? 1.55 + (lj % 3) * 0.28 : 0.92 + (lj % 4) * 0.16;
        dummy.scale.set(lScale, lScale * 0.88, lScale);
        dummy.updateMatrix();
        leafInst.setMatrixAt(lfIdx++, dummy.matrix);
      }
    }
    leafInst.count = lfIdx;
    leafInst.instanceMatrix.needsUpdate = true;
    scene.add(leafInst);

    // InstancedMesh 5: 第2〜3段階で降る小雨の立体雨粒 (110個)
    var rainGeo = createCapsuleLatheGeometry(0.012, 0.008, 0.26, 8, 3);
    var rainInst = new THREE.InstancedMesh(rainGeo, MAT.raindropStreak, 110);
    var rainDrops = [];
    for (var ri = 0; ri < 110; ri++) {
      rainDrops.push({
        x: -11 + ((ri * 37) % 220) * 0.1,
        y: ((ri * 53) % 100) * 0.1,
        z: -6 + ((ri * 29) % 140) * 0.1,
        speed: 7.5 + (ri % 5) * 0.9
      });
    }
    rainInst.visible = false;
    scene.add(rainInst);

    // 現在段階の目標スポットを示す床面ソフト光輪（記号なし）
    var targetGlowMesh = new THREE.Mesh(gShared.aoDisc, MAT.stageTargetGlow);
    targetGlowMesh.position.set(-5.3, 0.024, -2.65);
    targetGlowMesh.scale.setScalar(1.55);
    scene.add(targetGlowMesh);

    // タップ／ドラッグ移動先の水紋リップル（記号なし）
    var moveRippleMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.28, 28),
      MAT.stageTargetGlow
    );
    moveRippleMesh.rotation.x = -Math.PI * 0.5;
    moveRippleMesh.position.y = 0.026;
    moveRippleMesh.visible = false;
    scene.add(moveRippleMesh);

    // -----------------------------------------------------------------------
    // 主人公（珊瑚朱色コート）と手持ち小道具（奪ったパン・貧相な傘・自分色の傘）
    // -----------------------------------------------------------------------
    var playerRig = buildCharacterRig(MAT, MAT.protagonistCoralCloth, {
      hatMat: MAT.protagonistCoralCloth,
      aoScale: 1.05
    });
    scene.add(playerRig.root);

    var playerCarriedBread = buildBreadLootProp(MAT);
    playerCarriedBread.position.set(-0.08, -0.22, 0.16);
    playerCarriedBread.visible = false;
    playerRig.armLPivot.add(playerCarriedBread);

    var playerShabbyUmbrella = buildUmbrellaProp(MAT, MAT.shabbyGreyUmbrellaCloth, true, true);
    playerShabbyUmbrella.position.set(0.05, -0.24, 0.14);
    playerShabbyUmbrella.visible = false;
    playerRig.armRPivot.add(playerShabbyUmbrella);

    var playerCrimsonUmbrella = buildUmbrellaProp(MAT, MAT.protagonistCoralCloth, true, false);
    playerCrimsonUmbrella.position.set(0.05, -0.22, 0.14);
    playerCrimsonUmbrella.visible = false;
    playerRig.armRPivot.add(playerCrimsonUmbrella);

    // -----------------------------------------------------------------------
    // 大人たち（視線コーン＋注意伝播の対象となる7人の住人）
    // -----------------------------------------------------------------------
    var adultConfigs = [
      // 行列の先頭客：定期的に左の鳩へよそ見をする（先頭割り込みスポットの主監視者）
      {
        id: 'queue_1_front',
        role: 'queue_front',
        x: -5.45,
        z: -1.75,
        coat: MAT.adultNavyCloth,
        baseRange: 3.8,
        baseHalfFov: 0.50,
        baseAngle: -Math.PI * 0.48,
        distractAngle: Math.PI * 0.92,
        cyclePeriod: 5.0,
        lookRatio: 0.48
      },
      // 行列2番目：パン屋正面と右脇通路を交互に見る
      {
        id: 'queue_2_mid',
        role: 'queue',
        x: -5.85,
        z: -0.05,
        coat: MAT.adultOliveCloth,
        baseRange: 3.2,
        baseHalfFov: 0.45,
        baseAngle: -Math.PI * 0.62,
        distractAngle: -0.15,
        cyclePeriod: 4.8,
        lookRatio: 0.42,
        phaseOffset: 1.4
      },
      // 行列3番目
      {
        id: 'queue_3_mid',
        role: 'queue',
        x: -6.15,
        z: 1.55,
        coat: MAT.adultMustardCloth,
        baseRange: 3.3,
        baseHalfFov: 0.45,
        baseAngle: -Math.PI * 0.58,
        distractAngle: 2.65,
        cyclePeriod: 5.2,
        lookRatio: 0.44,
        phaseOffset: 2.7
      },
      // 行列4番目（最後尾の一つ前）
      {
        id: 'queue_4_back',
        role: 'queue',
        x: -6.48,
        z: 3.15,
        coat: MAT.adultPlumCloth,
        baseRange: 3.2,
        baseHalfFov: 0.44,
        baseAngle: -Math.PI * 0.55,
        distractAngle: -Math.PI * 0.88,
        cyclePeriod: 4.6,
        lookRatio: 0.45,
        phaseOffset: 0.8
      },
      // 傘の持ち主（傘立ての近くで空模様と傘立てを交互に見る）
      {
        id: 'umbrella_owner',
        role: 'umbrella_watcher',
        x: 2.25,
        z: -1.55,
        coat: MAT.adultPlumCloth,
        baseRange: 5.1,
        baseHalfFov: 0.50,
        baseAngle: Math.PI * 1.12, // 傘立て方向
        distractAngle: 0.35,       // 東側の空・テラス方向へよそ見
        cyclePeriod: 5.0,
        lookRatio: 0.45,
        phaseOffset: 1.1
      },
      // 広場中央を散歩する大人
      {
        id: 'plaza_stroller',
        role: 'stroller',
        x: -0.6,
        z: 2.8,
        coat: MAT.adultNavyCloth,
        baseRange: 4.8,
        baseHalfFov: 0.48,
        baseAngle: 0,
        patrolA: { x: -1.4, z: 3.2 },
        patrolB: { x: 2.5, z: 2.4 }
      },
      // エレベーターへ乗り込もうと歩いてくる大人（第3段階の好敵手）
      {
        id: 'elevator_passenger',
        role: 'passenger',
        x: 3.6,
        z: 4.2,
        coat: MAT.adultTealCloth,
        baseRange: 6.4,
        baseHalfFov: 0.46,
        baseAngle: -0.8
      }
    ];

    var adults = [];
    for (var ai = 0; ai < adultConfigs.length; ai++) {
      var ac = adultConfigs[ai];
      var rig = buildCharacterRig(MAT, ac.coat, { aoScale: 1.0 });
      rig.root.position.set(ac.x, 0, ac.z);
      scene.add(rig.root);

      var coneGeo = createGazeSectorGeometry(ac.baseHalfFov, ac.baseRange);
      var coneMesh = new THREE.Mesh(coneGeo, MAT.gazeConeCalm);
      rig.root.add(coneMesh);

      adults.push({
        id: ac.id,
        role: ac.role,
        cfg: ac,
        rig: rig,
        coneMesh: coneMesh,
        x: ac.x,
        z: ac.z,
        gazeAngle: ac.baseAngle,
        scheduledGazeAngle: ac.baseAngle,
        baseRange: ac.baseRange,
        baseHalfFov: ac.baseHalfFov,
        sensitivity: 1.0,
        suspicion: 0,
        alertState: 'CALM',
        propagatedFromId: null,
        focusPoint: null,
        propagationTimer: 0,
        walkPhase: ai * 0.9,
        strollT: 0.25,
        strollDir: 1,
        lookingAtElevatorGap: false
      });
    }

    // -----------------------------------------------------------------------
    // 5. ゲーム状態モデル（単一真実源）
    // -----------------------------------------------------------------------
    var QUEUE_TAIL_POS = { x: -7.15, z: 4.95 };
    var STAGE_TARGETS = {
      1: { x: -5.30, z: -2.65, radius: 1.25 },
      2: { x: 0.40, z: -2.15, radius: 1.30 },
      3: { x: 6.20, z: -2.55, radius: 1.25 }
    };

    var gameState = {
      round: 1,
      stage: 1, // 1: パン割り込み, 2: 置き傘持ち替え, 3: エレベーター閉連打
      arrivalStateId: 'STATE_QUEUE_TAIL_READY',
      nextExecutableOps: ['DRAG_MOVE_OR_HIDE', 'TAP_COVER_OR_TARGET'],
      bankedBreadCount: 0,
      bankedUmbrellaCount: 0,
      timeElapsed: 0,
      penaltyTimer: 0,
      celebrationTimer: 0,
      sharedFailTimer: 0,
      rippleTimer: 0,
      player: {
        x: QUEUE_TAIL_POS.x,
        y: 0,
        z: QUEUE_TAIL_POS.z,
        facingYaw: -Math.PI * 0.5,
        targetX: QUEUE_TAIL_POS.x,
        targetZ: QUEUE_TAIL_POS.z,
        isMoving: false,
        pendingStageAction: false,
        isHidden: false,
        activeCoverId: null,
        isSafeTailZone: true,
        inElevator: false,
        carriedBread: false,
        hasMatchingUmbrella: false,
        actionMode: 'IDLE',
        actionPulseTimer: 0,
        buttonMashTimer: 0,
        crouchBlend: 0,
        walkCycle: 0
      },
      elevator: {
        doorCloseProgress: 0, // 0: 全開, 1: 完全閉鎖
        cabHeight: 0.08,
        buttonDepress: 0,
        tapCountThisAttempt: 0,
        passengerActive: false,
        passengerDist: 6.8
      },
      cameraCtrl: {
        userYaw: 0,
        userPitch: 0,
        lookAt: new THREE.Vector3(-3.8, 1.55, 0.8),
        pos: new THREE.Vector3(-5.2, 7.5, 14.8)
      }
    };

    function getElevatorPassenger() {
      for (var i = 0; i < adults.length; i++) {
        if (adults[i].id === 'elevator_passenger') return adults[i];
      }
      return adults[adults.length - 1];
    }

    function updatePlayerCoverStatus() {
      var p = gameState.player;
      if (p.inElevator) {
        p.isHidden = false;
        p.activeCoverId = null;
        p.isSafeTailZone = false;
        return;
      }

      var foundCover = null;
      for (var i = 0; i < coverSpots.length; i++) {
        var cs = coverSpots[i];
        var d = Math.hypot(p.x - cs.x, p.z - cs.z);
        if (d <= cs.radius * 0.86) {
          foundCover = cs;
          break;
        }
      }

      var wasHidden = p.isHidden;
      p.isHidden = !!foundCover;
      p.activeCoverId = foundCover ? foundCover.id : null;
      p.isSafeTailZone = Math.hypot(p.x - QUEUE_TAIL_POS.x, p.z - QUEUE_TAIL_POS.z) <= 1.25 && gameState.stage === 1;

      if (p.isHidden && !wasHidden) {
        gameState.arrivalStateId = 'STATE_COVER_CONCEALED';
        gameState.nextExecutableOps = ['DRAG_EMERGE_FROM_COVER', 'WAIT_FOR_GAZE_OPENING'];
        Sound.crouchHide();
      }
    }

    // 建物や遮蔽物めり込みを防ぐ移動座標クランプ
    function clampWalkablePosition(x, z) {
      var cx = clamp(x, -10.8, 8.2);
      var cz = clamp(z, -4.2, 6.6);
      // パン屋建物前面より奥へ入らない
      if (cx < -2.7 && cz < -2.92) {
        cz = -2.92;
      }
      // エレベーターが開いていない段階ではシャフト内部へ入らない
      if (gameState.stage < 3 && cx > 4.95 && cz < -1.55) {
        cx = 4.95;
      }
      return { x: cx, z: cz };
    }

    // テラスに物理的な3D戦利品メッシュを永続追加（2種類の蓄積：パン＋自分色の傘）
    function addBankedTrophiesToTerrace() {
      gameState.bankedBreadCount += 1;
      gameState.bankedUmbrellaCount += 1;

      var idxB = gameState.bankedBreadCount - 1;
      var breadTrophy = buildBreadLootProp(MAT);
      var ringR = Math.min(0.36, 0.14 * ((idxB % 5) ? 1 : 0) + (idxB % 5) * 0.04);
      var ringAng = idxB * 2.25;
      var stackLayer = Math.floor(idxB / 5);
      breadTrophy.position.set(
        Math.cos(ringAng) * ringR,
        0.04 + stackLayer * 0.11,
        Math.sin(ringAng) * ringR
      );
      breadTrophy.rotation.y = ringAng + 0.6;
      bankedBreadGroup.add(breadTrophy);

      var idxU = gameState.bankedUmbrellaCount - 1;
      var umbTrophy = buildUmbrellaProp(MAT, MAT.protagonistCoralCloth, false, false);
      var uAng = idxU * 1.95;
      var uRad = Math.min(0.22, 0.07 + (idxU % 6) * 0.025);
      umbTrophy.position.set(Math.cos(uAng) * uRad, 0.06, Math.sin(uAng) * uRad);
      umbTrophy.rotation.set(Math.sin(uAng) * 0.15, uAng, -Math.cos(uAng) * 0.15);
      bankedUmbrellaGroup.add(umbTrophy);
    }

    // 発覚時のペナルティリセット（未確定の戦利品を元の場所へ戻し、パン屋行列の最後尾へ強制送還）
    function triggerCaughtResetToQueueTail() {
      var p = gameState.player;
      gameState.arrivalStateId = 'STATE_CAUGHT_RETURNED_TO_TAIL';
      gameState.nextExecutableOps = ['WAIT_PENALTY_RETURN_THEN_STAGE1_STEALTH'];
      gameState.penaltyTimer = 1.65;

      // この周回でせしめた未確定のパンと傘は没収され元の場所へ戻る（テラスの過去蓄積分は残る）
      p.carriedBread = false;
      p.hasMatchingUmbrella = false;
      p.inElevator = false;
      p.isMoving = false;
      p.pendingStageAction = false;
      p.buttonMashTimer = 0;
      p.actionMode = 'CAUGHT_SHRUNK';

      playerCarriedBread.visible = false;
      playerCrimsonUmbrella.visible = false;
      playerShabbyUmbrella.visible = false;

      counterTargetBread.visible = true;
      standTargetCrimsonUmbrella.visible = true;
      standLeftBehindShabbyUmbrella.visible = false;

      gameState.elevator.doorCloseProgress = 0;
      gameState.elevator.cabHeight = 0.08;
      gameState.elevator.passengerActive = false;
      gameState.elevator.tapCountThisAttempt = 0;

      Sound.caughtComical();
    }

    function finishPenaltyReturnToTail() {
      var p = gameState.player;
      gameState.stage = 1;
      p.x = QUEUE_TAIL_POS.x;
      p.y = 0;
      p.z = QUEUE_TAIL_POS.z;
      p.targetX = QUEUE_TAIL_POS.x;
      p.targetZ = QUEUE_TAIL_POS.z;
      p.facingYaw = -Math.PI * 0.5;
      p.actionMode = 'IDLE';
      p.isHidden = false;
      p.activeCoverId = null;
      p.isSafeTailZone = true;
      rainInst.visible = false;

      for (var i = 0; i < adults.length; i++) {
        adults[i].suspicion = 0;
        adults[i].alertState = 'CALM';
        adults[i].propagatedFromId = null;
        adults[i].focusPoint = null;
        adults[i].propagationTimer = 0;
      }
      var pass = getElevatorPassenger();
      pass.x = 3.6;
      pass.z = 4.2;

      gameState.arrivalStateId = 'STATE_QUEUE_TAIL_READY';
      gameState.nextExecutableOps = ['DRAG_MOVE_OR_HIDE', 'TAP_COVER_OR_TARGET'];
    }

    // 第3段階でボタン連打が足りず乗客に相乗りされた場合の不成立処理（自動補正なし）
    function triggerSharedRideFailure() {
      var p = gameState.player;
      gameState.sharedFailTimer = 1.15;

      p.inElevator = false;
      p.x = 5.25;
      p.z = -0.35;
      p.targetX = 5.25;
      p.targetZ = -0.35;
      p.isMoving = false;
      p.buttonMashTimer = 0;
      p.actionMode = 'EXPOSED_STAND';
      updatePlayerCoverStatus();

      gameState.arrivalStateId = 'STATE_SHARED_RIDE_FAILED';
      gameState.nextExecutableOps = ['REENTER_ELEVATOR_AND_MASH_CLOSE'];

      gameState.elevator.doorCloseProgress = 0;
      gameState.elevator.tapCountThisAttempt = 0;
      gameState.elevator.passengerActive = false;

      var pass = getElevatorPassenger();
      pass.x = 3.6;
      pass.z = 4.2;
      pass.suspicion = 0;
      pass.alertState = 'CALM';

      Sound.sharedFail();
    }

    // テラス到達後の次周回スタート（蓄積したパンと傘はそのまま残り、住人の警戒が少し上がる）
    function startNextRoundFromQueueTail() {
      var p = gameState.player;
      gameState.round += 1;
      gameState.stage = 1;
      gameState.celebrationTimer = 0;

      p.x = QUEUE_TAIL_POS.x;
      p.y = 0;
      p.z = QUEUE_TAIL_POS.z;
      p.targetX = QUEUE_TAIL_POS.x;
      p.targetZ = QUEUE_TAIL_POS.z;
      p.facingYaw = -Math.PI * 0.5;
      p.inElevator = false;
      p.carriedBread = false;
      p.hasMatchingUmbrella = false;
      p.isMoving = false;
      p.pendingStageAction = false;
      p.buttonMashTimer = 0;
      p.actionMode = 'IDLE';
      p.isHidden = false;
      p.activeCoverId = null;
      p.isSafeTailZone = true;

      playerCarriedBread.visible = false;
      playerCrimsonUmbrella.visible = false;
      playerShabbyUmbrella.visible = false;

      counterTargetBread.visible = true;
      standTargetCrimsonUmbrella.visible = true;
      standLeftBehindShabbyUmbrella.visible = false;
      rainInst.visible = false;

      gameState.elevator.doorCloseProgress = 0;
      gameState.elevator.cabHeight = 0.08;
      gameState.elevator.passengerActive = false;
      gameState.elevator.tapCountThisAttempt = 0;

      for (var i = 0; i < adults.length; i++) {
        adults[i].suspicion = 0;
        adults[i].alertState = 'CALM';
        adults[i].focusPoint = null;
        adults[i].propagationTimer = 0;
      }
      var pass = getElevatorPassenger();
      pass.x = 3.6;
      pass.z = 4.2;

      gameState.arrivalStateId = 'STATE_QUEUE_TAIL_READY';
      gameState.nextExecutableOps = ['DRAG_MOVE_OR_HIDE', 'TAP_COVER_OR_TARGET'];
    }

    // -----------------------------------------------------------------------
    // 6. 入力変数を直接評価するインタラクティブ状態遷移関数
    // -----------------------------------------------------------------------
    function evaluateStageActionInput(inputVars) {
      // inputVars: { stage, worldX, worldZ, tapIncrement, checkExposureNow }
      if (gameState.penaltyTimer > 0) {
        return gameState.arrivalStateId;
      }
      if (gameState.celebrationTimer > 0) {
        if (gameState.celebrationTimer <= 2.6) {
          startNextRoundFromQueueTail();
        }
        return gameState.arrivalStateId;
      }

      var p = gameState.player;
      var envState = {
        playerInElevator: p.inElevator,
        doorCloseProgress: gameState.elevator.doorCloseProgress,
        roundAlertScale: 1.0 + Math.min(0.35, (gameState.round - 1) * 0.07),
        propagationRadius: 6.6
      };

      // 第1段階：パン屋行列の先頭へ割り込み
      if (gameState.stage === 1) {
        var t1 = STAGE_TARGETS[1];
        var distToSlot = Math.hypot(inputVars.worldX - t1.x, inputVars.worldZ - t1.z);
        if (distToSlot <= t1.radius + 0.55) {
          p.x = t1.x;
          p.z = t1.z;
          p.isHidden = false;
          p.isSafeTailZone = false;
          p.actionMode = 'CUTTING_QUEUE';

          var exp1 = Gaze.computeInstantExposure(p, adults, occluders, envState);
          if (exp1.maxIntensity >= 0.85) {
            // 先頭客または行列客が直視している最中に割り込んだ → 即座に発覚＆近隣怒り伝播
            for (var i = 0; i < adults.length; i++) {
              if (adults[i].id === exp1.primaryWitnessId) {
                adults[i].suspicion = 1.02;
                adults[i].alertState = 'CAUGHT';
                adults[i].focusPoint = { x: p.x, z: p.z };
              }
            }
            Gaze.propagateAttention(adults, occluders, 0.16, 6.6);
            triggerCaughtResetToQueueTail();
            return gameState.arrivalStateId;
          }

          // バレずに割り込み成立！ → 第2段階（小雨と置き傘持ち替え）へ連鎖
          p.carriedBread = true;
          p.actionPulseTimer = 0.45;
          p.actionMode = 'EXPOSED_STAND';
          counterTargetBread.visible = false;
          playerCarriedBread.visible = true;
          playerShabbyUmbrella.visible = true;
          rainInst.visible = true;

          gameState.stage = 2;
          gameState.arrivalStateId = 'STATE_STAGE1_BREAD_ACQUIRED';
          gameState.nextExecutableOps = ['DRAG_TO_PLAZA_COVER', 'TAP_UMBRELLA_STAND_SWAP'];
          Sound.snagBread();
          return gameState.arrivalStateId;
        }
      }

      // 第2段階：傘立ての自分色置き傘へ持ち替え
      if (gameState.stage === 2) {
        var t2 = STAGE_TARGETS[2];
        var distToStand = Math.hypot(inputVars.worldX - t2.x, inputVars.worldZ - t2.z);
        if (distToStand <= t2.radius + 0.55) {
          p.x = t2.x;
          p.z = t2.z + 0.42;
          p.isHidden = false;
          p.actionMode = 'SWAPPING_UMBRELLA';

          var exp2 = Gaze.computeInstantExposure(p, adults, occluders, envState);
          if (exp2.maxIntensity >= 0.85) {
            for (var j = 0; j < adults.length; j++) {
              if (adults[j].id === exp2.primaryWitnessId) {
                adults[j].suspicion = 1.02;
                adults[j].alertState = 'CAUGHT';
                adults[j].focusPoint = { x: p.x, z: p.z };
              }
            }
            Gaze.propagateAttention(adults, occluders, 0.16, 6.6);
            triggerCaughtResetToQueueTail();
            return gameState.arrivalStateId;
          }

          // バレずに自分色の傘へ持ち替え成立！ → エレベーター開放＆乗客接近へ連鎖
          p.hasMatchingUmbrella = true;
          p.actionPulseTimer = 0.45;
          p.actionMode = 'EXPOSED_STAND';
          playerShabbyUmbrella.visible = false;
          playerCrimsonUmbrella.visible = true;
          standTargetCrimsonUmbrella.visible = false;
          standLeftBehindShabbyUmbrella.visible = true;

          gameState.stage = 3;
          gameState.elevator.doorCloseProgress = 0.0;
          gameState.elevator.passengerActive = true;
          var pass = getElevatorPassenger();
          pass.x = 3.5;
          pass.z = 4.25;
          pass.suspicion = 0;
          pass.alertState = 'CALM';

          gameState.arrivalStateId = 'STATE_STAGE2_UMBRELLA_SWAPPED';
          gameState.nextExecutableOps = ['ENTER_ELEVATOR_CAB', 'MASH_CLOSE_BUTTON_WHEN_UNWATCHED'];
          Sound.swapUmbrella();
          return gameState.arrivalStateId;
        }
      }

      // 第3段階：エレベーター乗り込み ＆ 閉ボタン連打
      if (gameState.stage === 3) {
        var t3 = STAGE_TARGETS[3];
        if (!p.inElevator) {
          var distToCab = Math.hypot(inputVars.worldX - t3.x, inputVars.worldZ - t3.z);
          if (distToCab <= t3.radius + 0.65) {
            p.x = 6.35;
            p.z = -2.45;
            p.facingYaw = Math.PI * 0.5;
            p.inElevator = true;
            p.isMoving = false;
            p.isHidden = false;
            p.actionMode = 'INNOCENT_IDLE';
            gameState.elevator.passengerActive = true;
            gameState.arrivalStateId = 'STATE_ELEVATOR_BOARDED';
            gameState.nextExecutableOps = ['TAP_MASH_CLOSE_BUTTON', 'PAUSE_TAPS_WHEN_WATCHED'];
            return gameState.arrivalStateId;
          }
        } else if (inputVars.tapIncrement > 0) {
          // エレベーター内部で丸ボタンをタップ連打！
          var ev = gameState.elevator;
          ev.tapCountThisAttempt += 1;
          ev.buttonDepress = 1.0;
          p.buttonMashTimer = 0.40;
          p.actionMode = 'MASHING_BUTTON';
          ev.doorCloseProgress = clamp(ev.doorCloseProgress + inputVars.tapIncrement, 0, 1.0);
          Sound.buttonTap(ev.doorCloseProgress);

          // 乗客や周囲の大人が隙間からこちらを見ている瞬間に連打すると気づきが急上昇
          envState.playerInElevator = true;
          envState.doorCloseProgress = ev.doorCloseProgress;
          var exp3 = Gaze.computeInstantExposure(p, adults, occluders, envState);
          if (exp3.maxIntensity > 0) {
            for (var k = 0; k < adults.length; k++) {
              if (adults[k].id === exp3.primaryWitnessId) {
                adults[k].suspicion = clamp(adults[k].suspicion + 0.34 * exp3.maxIntensity * 0.45, 0, 1.05);
                adults[k].focusPoint = { x: p.x, z: p.z };
                if (adults[k].suspicion >= Gaze.CAUGHT_THRESHOLD) {
                  adults[k].alertState = 'CAUGHT';
                } else if (adults[k].suspicion >= Gaze.NOTICE_THRESHOLD) {
                  adults[k].alertState = 'NOTICE';
                }
              }
            }
            Gaze.propagateAttention(adults, occluders, 0.14, 6.6);
          }

          // 発覚閾値到達チェック
          var maxS = 0;
          for (var m = 0; m < adults.length; m++) {
            if (adults[m].suspicion > maxS) maxS = adults[m].suspicion;
          }
          if (maxS >= Gaze.CAUGHT_THRESHOLD) {
            triggerCaughtResetToQueueTail();
            return gameState.arrivalStateId;
          }

          // 乗客到着前に扉を完全閉鎖できたか判定
          if (ev.doorCloseProgress >= 1.0 && ev.passengerDist > 0.65 && maxS < Gaze.CAUGHT_THRESHOLD) {
            ev.doorCloseProgress = 1.0;
            p.actionMode = 'TERRACE_VICTORY';
            p.buttonMashTimer = 0;
            addBankedTrophiesToTerrace();
            gameState.celebrationTimer = 4.2;
            gameState.arrivalStateId = 'STATE_TERRACE_TROPHY_BANKED';
            gameState.nextExecutableOps = ['TAP_OR_DRAG_START_NEXT_ROUND'];
            Sound.terraceTriumph();
            return gameState.arrivalStateId;
          }
        }
      }

      return gameState.arrivalStateId;
    }

    // -----------------------------------------------------------------------
    // 7. ポインタ入力（タップ＆ドラッグのみ：移動・潜伏・実行・3D視点回転）
    // -----------------------------------------------------------------------
    var raycaster = new THREE.Raycaster();
    var pointerNDC = new THREE.Vector2();
    var pointerState = {
      active: false,
      pointerId: null,
      mode: 'NONE', // 'WORLD_MOVE' | 'CAMERA_ORBIT' | 'ELEVATOR_TAP'
      startX: 0,
      startY: 0,
      lastX: 0,
      lastY: 0,
      movedDist: 0,
      downWorld: null
    };

    function screenToGroundWorld(clientX, clientY) {
      var rect = canvas.getBoundingClientRect();
      pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNDC, camera);

      // エレベーター搭乗中はボタンパネルや扉へのタップを優先判定
      if (gameState.stage === 3 && gameState.player.inElevator) {
        var cabHits = raycaster.intersectObjects([closeButtonCapMesh, buttonBezel, doorLeftMesh, doorRightMesh, cabFloor], true);
        if (cabHits.length > 0) {
          return { hitKind: 'ELEVATOR_BUTTON', x: 6.35, z: -2.45 };
        }
      }

      var hits = raycaster.intersectObject(groundHitPlane, false);
      if (hits.length > 0) {
        var pt = hits[0].point;
        if (Math.abs(pt.x) <= 13.5 && pt.z >= -6.5 && pt.z <= 8.5) {
          return { hitKind: 'GROUND', x: pt.x, z: pt.z };
        }
      }
      return { hitKind: 'SKY_OR_OUTER', x: 0, z: 0 };
    }

    function assignMoveTarget(wx, wz, checkStageTarget) {
      var p = gameState.player;
      if (gameState.penaltyTimer > 0) return;
      if (gameState.celebrationTimer > 0) {
        if (gameState.celebrationTimer <= 2.6) {
          startNextRoundFromQueueTail();
        }
        return;
      }

      // 現在段階のターゲット付近へのタップ／ドラッグかチェック
      var stTarget = STAGE_TARGETS[gameState.stage];
      if (checkStageTarget && stTarget) {
        var dTarget = Math.hypot(wx - stTarget.x, wz - stTarget.z);
        if (dTarget <= stTarget.radius + 0.55) {
          var playerToTarget = Math.hypot(p.x - stTarget.x, p.z - stTarget.z);
          if (playerToTarget <= 2.75) {
            evaluateStageActionInput({
              stage: gameState.stage,
              worldX: stTarget.x,
              worldZ: stTarget.z,
              tapIncrement: 0.165
            });
            return;
          } else {
            var clampedT = clampWalkablePosition(stTarget.x, stTarget.z + (gameState.stage === 2 ? 0.42 : 0));
            p.targetX = clampedT.x;
            p.targetZ = clampedT.z;
            p.isMoving = true;
            p.pendingStageAction = true;
            moveRippleMesh.position.set(clampedT.x, 0.026, clampedT.z);
            moveRippleMesh.visible = true;
            gameState.rippleTimer = 0.45;
            return;
          }
        }
      }

      // 物陰スポット付近なら中心の安全な潜伏ポケットへスナップ補助
      for (var i = 0; i < coverSpots.length; i++) {
        var cs = coverSpots[i];
        if (Math.hypot(wx - cs.x, wz - cs.z) <= cs.radius * 0.95) {
          wx = lerp(wx, cs.x, 0.65);
          wz = lerp(wz, cs.z, 0.65);
          break;
        }
      }

      var clamped = clampWalkablePosition(wx, wz);
      p.targetX = clamped.x;
      p.targetZ = clamped.z;
      p.isMoving = true;
      p.pendingStageAction = false;
      if (p.inElevator && Math.hypot(clamped.x - 6.2, clamped.z + 2.5) > 1.6) {
        p.inElevator = false;
      }

      moveRippleMesh.position.set(clamped.x, 0.026, clamped.z);
      moveRippleMesh.visible = true;
      gameState.rippleTimer = 0.45;
    }

    canvas.addEventListener('pointerdown', function (ev) {
      ev.preventDefault();
      Sound.unlock();

      if (gameState.celebrationTimer > 0) {
        if (gameState.celebrationTimer <= 2.6) {
          startNextRoundFromQueueTail();
        }
        return;
      }
      if (gameState.penaltyTimer > 0) return;

      pointerState.active = true;
      pointerState.pointerId = ev.pointerId;
      pointerState.startX = pointerState.lastX = ev.clientX;
      pointerState.startY = pointerState.lastY = ev.clientY;
      pointerState.movedDist = 0;

      try {
        canvas.setPointerCapture(ev.pointerId);
      } catch (e) {}

      var hit = screenToGroundWorld(ev.clientX, ev.clientY);
      pointerState.downWorld = hit;

      if (gameState.stage === 3 && gameState.player.inElevator) {
        if (hit.hitKind === 'ELEVATOR_BUTTON' || (hit.hitKind === 'GROUND' && Math.hypot(hit.x - 6.2, hit.z + 2.4) < 2.5)) {
          pointerState.mode = 'ELEVATOR_TAP';
          evaluateStageActionInput({
            stage: 3,
            worldX: 6.35,
            worldZ: -2.45,
            tapIncrement: 0.165
          });
          return;
        }
      }

      var rect = canvas.getBoundingClientRect();
      var relY = (ev.clientY - rect.top) / Math.max(1, rect.height);
      if (hit.hitKind === 'SKY_OR_OUTER' || relY < 0.18) {
        pointerState.mode = 'CAMERA_ORBIT';
      } else {
        pointerState.mode = 'WORLD_MOVE';
        assignMoveTarget(hit.x, hit.z, false);
      }
    });

    canvas.addEventListener('pointermove', function (ev) {
      if (!pointerState.active || ev.pointerId !== pointerState.pointerId) return;
      ev.preventDefault();

      var dx = ev.clientX - pointerState.lastX;
      var dy = ev.clientY - pointerState.lastY;
      pointerState.lastX = ev.clientX;
      pointerState.lastY = ev.clientY;
      pointerState.movedDist += Math.hypot(dx, dy);

      if (pointerState.mode === 'CAMERA_ORBIT') {
        gameState.cameraCtrl.userYaw = clamp(gameState.cameraCtrl.userYaw - dx * 0.0055, -0.82, 0.82);
        gameState.cameraCtrl.userPitch = clamp(gameState.cameraCtrl.userPitch + dy * 0.0042, -0.22, 0.30);
      } else if (pointerState.mode === 'WORLD_MOVE' && pointerState.movedDist > 6) {
        var hit = screenToGroundWorld(ev.clientX, ev.clientY);
        if (hit.hitKind === 'GROUND') {
          assignMoveTarget(hit.x, hit.z, false);
        }
      } else if (pointerState.mode === 'ELEVATOR_TAP' && pointerState.movedDist > 26) {
        // エレベーター内でも大きくドラッグすればカメラ角度を振って外の乗客を覗き見られる
        gameState.cameraCtrl.userYaw = clamp(gameState.cameraCtrl.userYaw - dx * 0.0045, -0.65, 0.65);
      }
    });

    function handlePointerEnd(ev) {
      if (!pointerState.active || ev.pointerId !== pointerState.pointerId) return;
      pointerState.active = false;
      try {
        canvas.releasePointerCapture(ev.pointerId);
      } catch (e) {}

      // 短いタップだった場合は段階ターゲット実行判定を有効化
      if (pointerState.movedDist < 14 && pointerState.mode === 'WORLD_MOVE' && pointerState.downWorld && pointerState.downWorld.hitKind === 'GROUND') {
        assignMoveTarget(pointerState.downWorld.x, pointerState.downWorld.z, true);
      }
      pointerState.mode = 'NONE';
    }

    canvas.addEventListener('pointerup', handlePointerEnd);
    canvas.addEventListener('pointercancel', handlePointerEnd);

    // -----------------------------------------------------------------------
    // 8. フレーム更新ループ（大人の視線スケジュール・伝播・アニメーション・3Dカメラ）
    // -----------------------------------------------------------------------
    var stepSoundAccum = 0;

    function updateAdultsSchedule(dt, t) {
      for (var i = 0; i < adults.length; i++) {
        var a = adults[i];
        var cfg = a.cfg;

        if (a.role === 'queue_front' || a.role === 'queue' || a.role === 'umbrella_watcher') {
          var cyc = ((t + (cfg.phaseOffset || 0)) % cfg.cyclePeriod) / cfg.cyclePeriod;
          var distracted = cyc > (1.0 - cfg.lookRatio);
          a.scheduledGazeAngle = distracted ? cfg.distractAngle : cfg.baseAngle;

          // 先頭客がよそ見するタイミングに合わせて鳩が跳ねる
          if (a.role === 'queue_front') {
            pigeonGroup.position.y = distracted ? Math.abs(Math.sin(t * 9.5)) * 0.14 : 0;
            pigeonGroup.rotation.y = Math.sin(t * 2.2) * 0.8;
          }
        } else if (a.role === 'stroller') {
          if (a.alertState === 'CALM' && gameState.penaltyTimer <= 0) {
            a.strollT += a.strollDir * dt * 0.22;
            if (a.strollT >= 1) {
              a.strollT = 1;
              a.strollDir = -1;
            } else if (a.strollT <= 0) {
              a.strollT = 0;
              a.strollDir = 1;
            }
            var nx = lerp(cfg.patrolA.x, cfg.patrolB.x, a.strollT);
            var nz = lerp(cfg.patrolA.z, cfg.patrolB.z, a.strollT);
            a.scheduledGazeAngle = Math.atan2(nz - a.z, nx - a.x);
            a.x = nx;
            a.z = nz;
            a.walkPhase += dt * 6.5;
          }
        } else if (a.role === 'passenger') {
          var ev = gameState.elevator;
          if (gameState.stage === 3 && ev.passengerActive && gameState.celebrationTimer <= 0 && gameState.penaltyTimer <= 0) {
            var doorCenter = { x: 6.2, z: -1.45 };
            var dx = doorCenter.x - a.x;
            var dz = doorCenter.z - a.z;
            var dist = Math.hypot(dx, dz);
            ev.passengerDist = dist;

            // 扉が閉まり始めると乗客が焦って少し早足になる連鎖
            var hurry = 0.72 + ev.doorCloseProgress * 0.42;
            if (dist > 0.58) {
              a.x += (dx / dist) * hurry * dt;
              a.z += (dz / dist) * hurry * dt;
              a.walkPhase += dt * 8.0;
            }

            // 乗客は交互に「エレベーターの隙間を直視」と「足元の水たまり確認（よそ見）」を繰り返す
            var pCycle = (t % 2.8) / 2.8;
            var toCabAngle = Math.atan2(-2.45 - a.z, 6.35 - a.x);
            if (pCycle < 0.56) {
              // 水たまりを避けて斜め横を向いている（連打チャンス！）
              a.lookingAtElevatorGap = false;
              a.scheduledGazeAngle = toCabAngle + 1.12;
            } else {
              // エレベーターの扉隙間を真っ直ぐ見ている（手を止めてすまし顔にするタイミング！）
              a.lookingAtElevatorGap = true;
              a.scheduledGazeAngle = toCabAngle;
            }

            // 扉を閉め切る前に乗客が入口へ到達してしまった → 相乗り失敗（目標不成立状態）
            if (dist <= 0.64 && ev.doorCloseProgress < 1.0 && gameState.player.inElevator && a.suspicion < Gaze.CAUGHT_THRESHOLD) {
              triggerSharedRideFailure();
            }
          } else {
            a.lookingAtElevatorGap = false;
            a.scheduledGazeAngle = -0.9;
            ev.passengerDist = Math.hypot(6.2 - a.x, -1.45 - a.z);
          }
        }
      }
    }

    function updatePlayerAndWorld(dt) {
      gameState.timeElapsed += dt;
      var t = gameState.timeElapsed;
      var p = gameState.player;
      var ev = gameState.elevator;

      if (gameState.rippleTimer > 0) {
        gameState.rippleTimer = Math.max(0, gameState.rippleTimer - dt);
        var rs = 1 + (0.45 - gameState.rippleTimer) * 2.4;
        moveRippleMesh.scale.setScalar(rs);
        if (gameState.rippleTimer <= 0) moveRippleMesh.visible = false;
      }

      if (gameState.sharedFailTimer > 0) {
        gameState.sharedFailTimer = Math.max(0, gameState.sharedFailTimer - dt);
      }

      // 発覚ペナルティ演出中 → 行列最後尾へコミカルに戻される
      if (gameState.penaltyTimer > 0) {
        gameState.penaltyTimer -= dt;
        p.x = lerp(p.x, QUEUE_TAIL_POS.x, dt * 3.2);
        p.z = lerp(p.z, QUEUE_TAIL_POS.z, dt * 3.2);
        p.y = 0;
        if (gameState.penaltyTimer <= 0) {
          finishPenaltyReturnToTail();
        }
      } else if (gameState.celebrationTimer > 0) {
        // 第3段階達成：エレベーターが2階テラス(y = 4.55)へ物理上昇し、戦利品の前で得意げに弾む
        gameState.celebrationTimer -= dt;
        ev.cabHeight = lerp(ev.cabHeight, 4.55, dt * 3.0);
        p.y = ev.cabHeight;
        if (ev.cabHeight > 4.15) {
          p.x = lerp(p.x, 3.35, dt * 2.8);
          p.z = lerp(p.z, -2.35, dt * 2.8);
          p.facingYaw = lerp(p.facingYaw, 0.35, dt * 4.0);
        }
        if (gameState.celebrationTimer <= 0) {
          startNextRoundFromQueueTail();
        }
      } else {
        // 通常プレイ中
        if (p.actionPulseTimer > 0) {
          p.actionPulseTimer = Math.max(0, p.actionPulseTimer - dt);
        }

        if (p.inElevator) {
          // ボタン連打タイマーが減衰すると自動で「背中で手を組むすまし顔」に戻る
          if (p.buttonMashTimer > 0) {
            p.buttonMashTimer = Math.max(0, p.buttonMashTimer - dt);
            p.actionMode = 'MASHING_BUTTON';
          } else {
            p.actionMode = 'INNOCENT_IDLE';
          }
          // タップを止めている間はエレベーターの扉バネが少しずつ開き直そうとする
          if (ev.doorCloseProgress > 0 && ev.doorCloseProgress < 1.0) {
            ev.doorCloseProgress = Math.max(0, ev.doorCloseProgress - dt * 0.115);
          }
        } else if (p.isMoving) {
          var mdx = p.targetX - p.x;
          var mdz = p.targetZ - p.z;
          var mdist = Math.hypot(mdx, mdz);
          var speed = 4.35;
          if (mdist <= 0.10) {
            p.x = p.targetX;
            p.z = p.targetZ;
            p.isMoving = false;
            updatePlayerCoverStatus();

            if (p.pendingStageAction) {
              p.pendingStageAction = false;
              var st = STAGE_TARGETS[gameState.stage];
              if (st) {
                evaluateStageActionInput({
                  stage: gameState.stage,
                  worldX: st.x,
                  worldZ: st.z,
                  tapIncrement: 0.165
                });
              }
            }
          } else {
            var stepLen = Math.min(mdist, speed * dt);
            p.x += (mdx / mdist) * stepLen;
            p.z += (mdz / mdist) * stepLen;
            p.facingYaw = Gaze.lerpAngle(p.facingYaw, Math.atan2(mdz, mdx), dt * 12);
            p.walkCycle += dt * 11.5;
            updatePlayerCoverStatus();

            stepSoundAccum += stepLen;
            if (stepSoundAccum > 1.05) {
              stepSoundAccum = 0;
              Sound.step();
            }

            // ドラッグのまま段階ターゲット中心へ滑り込んだ場合も自然に発動
            var curTarget = STAGE_TARGETS[gameState.stage];
            if (curTarget && Math.hypot(p.x - curTarget.x, p.z - curTarget.z) <= 0.72) {
              p.isMoving = false;
              evaluateStageActionInput({
                stage: gameState.stage,
                worldX: curTarget.x,
                worldZ: curTarget.z,
                tapIncrement: 0.165
              });
            }
          }
          if (!p.inElevator && p.actionPulseTimer <= 0) {
            p.actionMode = p.isHidden ? 'IDLE' : (p.isMoving ? 'SNEAKING_MOVE' : (p.isSafeTailZone ? 'IDLE' : 'EXPOSED_STAND'));
          }
        } else {
          updatePlayerCoverStatus();
          if (p.actionPulseTimer <= 0) {
            p.actionMode = p.isHidden || p.isSafeTailZone ? 'IDLE' : 'EXPOSED_STAND';
          }
        }

        // 大人のスケジュール更新と独立モジュール GazePropagation による視線・注意伝播計算
        updateAdultsSchedule(dt, t);

        var gazeRes = Gaze.stepGazeSystem(
          adults,
          p,
          occluders,
          {
            playerInElevator: p.inElevator,
            doorCloseProgress: ev.doorCloseProgress,
            roundAlertScale: 1.0 + Math.min(0.35, (gameState.round - 1) * 0.07),
            propagationRadius: 6.6
          },
          dt
        );

        for (var ni = 0; ni < adults.length; ni++) {
          if (adults[ni].justAlerted) {
            Sound.noticePing();
            break;
          }
        }

        if (gazeRes.isCaught && gameState.penaltyTimer <= 0) {
          triggerCaughtResetToQueueTail();
        }
      }

      // ---------------------------------------------------------------------
      // 3Dメッシュ姿勢・表情・環境アニメーション反映
      // ---------------------------------------------------------------------
      p.crouchBlend = lerp(p.crouchBlend, p.isHidden ? 1.0 : 0.0, dt * 11);
      playerRig.root.position.set(p.x, p.y, p.z);
      // Three.js キャラクター正面(+Z)をワールド角度(atan2(dz,dx))に合わせる
      playerRig.root.rotation.y = Math.PI * 0.5 - p.facingYaw;

      var smugScale = Math.min(0.14, gameState.bankedBreadCount * 0.025);
      if (p.actionMode === 'CAUGHT_SHRUNK') {
        playerRig.bodyPivot.position.y = -0.14;
        playerRig.bodyPivot.scale.set(0.94, 0.86, 0.94);
        playerRig.headPivot.rotation.x = 0.35;
        playerRig.armLPivot.rotation.x = -0.4;
        playerRig.armRPivot.rotation.x = -0.4;
      } else if (p.actionMode === 'TERRACE_VICTORY') {
        var hop = Math.abs(Math.sin(t * 8.5)) * 0.18;
        playerRig.bodyPivot.position.y = hop;
        playerRig.bodyPivot.scale.set(1.03, 1.04, 1.03);
        playerRig.headPivot.rotation.x = -0.15;
        playerRig.armLPivot.rotation.x = -2.3 + Math.sin(t * 10) * 0.25;
        playerRig.armRPivot.rotation.x = -2.3 - Math.sin(t * 10) * 0.25;
      } else if (p.actionMode === 'MASHING_BUTTON') {
        playerRig.bodyPivot.position.y = 0;
        playerRig.bodyPivot.scale.set(1, 1, 1);
        playerRig.armRPivot.rotation.x = -1.35 + Math.sin(t * 36) * 0.45;
        playerRig.armLPivot.rotation.x = 0.2;
        playerRig.headPivot.rotation.y = -0.25;
      } else if (p.inElevator && p.actionMode === 'INNOCENT_IDLE') {
        // 背中で手を組んで口笛を吹くようなすまし顔ポーズ
        playerRig.bodyPivot.position.y = Math.sin(t * 3.2) * 0.02;
        playerRig.bodyPivot.scale.set(1, 1 + smugScale * 0.4, 1);
        playerRig.armLPivot.rotation.x = 0.48;
        playerRig.armLPivot.rotation.z = 0.22;
        playerRig.armRPivot.rotation.x = 0.48;
        playerRig.armRPivot.rotation.z = -0.22;
        playerRig.headPivot.rotation.x = -0.18;
        playerRig.headPivot.rotation.y = Math.sin(t * 2.4) * 0.22;
      } else {
        var swing = p.isMoving ? Math.sin(p.walkCycle) * 0.55 : 0;
        var bob = p.isMoving ? Math.abs(Math.cos(p.walkCycle)) * 0.055 : Math.sin(t * 2.6) * (0.015 + smugScale * 0.12);
        playerRig.bodyPivot.position.y = -p.crouchBlend * 0.22 + bob;
        playerRig.bodyPivot.scale.set(1 + p.crouchBlend * 0.05, 1 - p.crouchBlend * 0.18, 1 + p.crouchBlend * 0.05);
        playerRig.legL.rotation.x = swing;
        playerRig.legR.rotation.x = -swing;
        playerRig.armLPivot.rotation.x = p.carriedBread ? -0.65 : -swing * 0.7;
        playerRig.armLPivot.rotation.z = 0;
        playerRig.armRPivot.rotation.x = (gameState.stage >= 2) ? -0.78 : swing * 0.7;
        playerRig.armRPivot.rotation.z = 0;
        playerRig.headPivot.rotation.x = p.crouchBlend * -0.18 - smugScale;
        playerRig.headPivot.rotation.y = 0;
      }

      // エレベーター扉・ボタン・かご高さ反映
      elevatorCab.position.y = ev.cabHeight;
      var openOffset = lerp(0.94, 0.485, ev.doorCloseProgress);
      doorLeftMesh.position.x = -openOffset;
      doorRightMesh.position.x = openOffset;

      ev.buttonDepress = Math.max(0, ev.buttonDepress - dt * 5.5);
      closeButtonCapMesh.position.x = -0.04 + ev.buttonDepress * 0.032;

      // 大人たちの視線向き・赤頬・警戒コーン色更新
      for (var ai = 0; ai < adults.length; ai++) {
        var ad = adults[ai];
        var arig = ad.rig;
        arig.root.position.set(ad.x, 0, ad.z);
        arig.root.rotation.y = Math.PI * 0.5 - ad.gazeAngle;

        var isOutraged = ad.alertState === 'CAUGHT' || ad.alertState === 'OUTRAGED';
        var isAlert = ad.alertState === 'NOTICE' || ad.alertState === 'PROPAGATED';

        // 視線コーンの色と広がり
        if (isOutraged) {
          ad.coneMesh.material = MAT.gazeConeOutrage;
          ad.coneMesh.scale.set(1.18, 1, 1.15);
        } else if (isAlert || ad.lookingAtElevatorGap) {
          ad.coneMesh.material = MAT.gazeConeAlert;
          ad.coneMesh.scale.set(ad.alertState === 'PROPAGATED' ? 1.22 : 1.08, 1, 1.12);
        } else {
          ad.coneMesh.material = MAT.gazeConeCalm;
          ad.coneMesh.scale.set(1, 1, 1);
        }

        // コミカルな怒り（赤頬膨張＋両腕バタバタジャンプ）と不審（眉の傾き・背筋伸び）
        if (isOutraged) {
          arig.cheekL.visible = true;
          arig.cheekR.visible = true;
          var puff = 0.88 + Math.sin(t * 18 + ai) * 0.22;
          arig.cheekL.scale.setScalar(puff);
          arig.cheekR.scale.setScalar(puff);
          arig.bodyPivot.position.y = Math.abs(Math.sin(t * 11 + ai)) * 0.22;
          arig.armLPivot.rotation.x = -2.4 + Math.sin(t * 16 + ai) * 0.55;
          arig.armRPivot.rotation.x = -2.4 - Math.sin(t * 16 + ai) * 0.55;
          arig.browL.rotation.z = Math.PI * 0.5 - 0.38;
          arig.browR.rotation.z = Math.PI * 0.5 + 0.38;
        } else {
          arig.cheekL.visible = false;
          arig.cheekR.visible = false;
          var walkMoving = (ad.role === 'stroller' && ad.alertState === 'CALM') || (ad.role === 'passenger' && gameState.stage === 3 && ev.passengerActive && ev.passengerDist > 0.6);
          var aswing = walkMoving ? Math.sin(ad.walkPhase) * 0.48 : 0;
          arig.legL.rotation.x = aswing;
          arig.legR.rotation.x = -aswing;
          arig.armLPivot.rotation.x = isAlert ? -0.55 : -aswing * 0.6;
          arig.armRPivot.rotation.x = isAlert ? -0.55 : aswing * 0.6;
          arig.bodyPivot.position.y = isAlert ? 0.05 : (walkMoving ? Math.abs(Math.cos(ad.walkPhase)) * 0.04 : 0);
          arig.browL.rotation.z = Math.PI * 0.5 - (isAlert ? 0.24 : 0);
          arig.browR.rotation.z = Math.PI * 0.5 + (isAlert ? 0.24 : 0);
        }
      }

      // 湯気アニメーション
      for (var si = 0; si < steamPuffs.length; si++) {
        var sp = steamPuffs[si];
        var prog = ((t * 0.55 + sp.phase) % 1.8) / 1.8;
        sp.mesh.position.y = 1.25 + prog * 1.15;
        sp.mesh.position.x = sp.baseX + Math.sin(t * 2.1 + sp.phase) * 0.10;
        var sScale = 0.65 + Math.sin(prog * Math.PI) * 0.75;
        sp.mesh.scale.setScalar(sScale);
      }

      // 小雨の立体雨粒アニメーション (InstancedMesh)
      if (rainInst.visible) {
        for (var ri = 0; ri < rainDrops.length; ri++) {
          var rd = rainDrops[ri];
          rd.y -= rd.speed * dt;
          if (rd.y < 0.05) {
            rd.y = 9.2;
          }
          dummy.position.set(rd.x, rd.y, rd.z);
          dummy.rotation.set(0, 0, -0.08);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          rainInst.setMatrixAt(ri, dummy.matrix);
        }
        rainInst.instanceMatrix.needsUpdate = true;
      }

      // 目標スポット光輪と潜伏リングのパルス
      var stNow = STAGE_TARGETS[gameState.stage];
      if (stNow && gameState.celebrationTimer <= 0 && gameState.penaltyTimer <= 0) {
        targetGlowMesh.visible = !(gameState.stage === 3 && p.inElevator);
        targetGlowMesh.position.set(stNow.x, 0.024, stNow.z);
        var pulse = 1.35 + Math.sin(t * 4.5) * 0.18;
        targetGlowMesh.scale.setScalar(pulse);
      } else {
        targetGlowMesh.visible = false;
      }

      for (var cri = 0; cri < coverRingMeshes.length; cri++) {
        var cr = coverRingMeshes[cri];
        var isHere = p.activeCoverId === cr.spot.id;
        cr.mesh.scale.setScalar(cr.spot.radius * (isHere ? 1.65 : 1.36));
      }

      // ---------------------------------------------------------------------
      // 透視投影カメラ（操作と進行に応じて実遠近・視角がダイナミックに変化）
      // ---------------------------------------------------------------------
      var cam = gameState.cameraCtrl;
      var desiredLook = new THREE.Vector3();
      var baseDist = 13.8;
      var basePitch = 0.66;
      var baseYaw = 0.08;

      if (gameState.celebrationTimer > 0) {
        desiredLook.set(3.2, 5.1, -2.45);
        baseDist = 7.4;
        basePitch = 0.42;
        baseYaw = -0.36;
      } else if (gameState.stage === 3 && p.inElevator) {
        // エレベーター内部の丸ボタンと扉の向こうから迫る乗客を同時に遠近構図で捉える視点
        desiredLook.set(5.65, 1.32, -0.95);
        baseDist = 6.9;
        basePitch = 0.34;
        baseYaw = -0.46;
      } else if (gameState.stage === 1) {
        desiredLook.set(lerp(p.x, -1.6, 0.52), 1.55, lerp(p.z, -1.9, 0.48));
        baseDist = 15.2;
        basePitch = 0.40;
        baseYaw = -0.10;
      } else if (gameState.stage === 2) {
        desiredLook.set(lerp(p.x, 0.8, 0.50), 1.45, lerp(p.z, -1.9, 0.48));
        baseDist = 13.6;
        basePitch = 0.39;
        baseYaw = -0.04;
      } else {
        desiredLook.set(lerp(p.x, 4.8, 0.52), 1.65, lerp(p.z, -2.0, 0.50));
        baseDist = 12.6;
        basePitch = 0.37;
        baseYaw = -0.22;
      }

      var totalYaw = baseYaw + cam.userYaw;
      var totalPitch = clamp(basePitch + cam.userPitch, 0.20, 1.08);
      var horizDist = Math.cos(totalPitch) * baseDist;
      var desiredPos = new THREE.Vector3(
        desiredLook.x + Math.sin(totalYaw) * horizDist,
        desiredLook.y + Math.sin(totalPitch) * baseDist,
        desiredLook.z + Math.cos(totalYaw) * horizDist
      );

      cam.lookAt.lerp(desiredLook, clamp(dt * 4.6, 0, 1));
      cam.pos.lerp(desiredPos, clamp(dt * 4.2, 0, 1));
      camera.position.copy(cam.pos);
      camera.lookAt(cam.lookAt);
    }

    // リサイズ対応
    root.addEventListener('resize', function () {
      camera.aspect = root.innerWidth / Math.max(1, root.innerHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(root.innerWidth, root.innerHeight);
    });

    // -----------------------------------------------------------------------
    // 9. インタラクティブ実装完了条件の検証用アサーション関数
    //    有効入力範囲内の3つの具体的入力値を代入し、3種類の排他的到達状態IDと
    //    構造変化、ならびに2段階以上の注意伝播連鎖を検証して初期状態へ復元する
    // -----------------------------------------------------------------------
    root.__verifyInteractiveStates = function () {
      function setupStage3Baseline() {
        startNextRoundFromQueueTail();
        gameState.round = 1;
        gameState.stage = 3;
        gameState.player.carriedBread = true;
        gameState.player.hasMatchingUmbrella = true;
        playerCarriedBread.visible = true;
        playerCrimsonUmbrella.visible = true;
        counterTargetBread.visible = false;
        standTargetCrimsonUmbrella.visible = false;
        standLeftBehindShabbyUmbrella.visible = true;

        gameState.player.inElevator = true;
        gameState.player.x = 6.35;
        gameState.player.z = -2.45;
        gameState.player.actionMode = 'INNOCENT_IDLE';
        gameState.elevator.doorCloseProgress = 0.08;
        gameState.elevator.passengerActive = true;
        gameState.elevator.passengerDist = 2.4;

        for (var i = 0; i < adults.length; i++) {
          adults[i].suspicion = 0;
          adults[i].alertState = 'CALM';
          adults[i].propagatedFromId = null;
        }
      }

      // ケース1: 無操作（tapCount = 0）のまま乗客が入口閾値へ到達 → 相乗り不成立（自動補正なしの失敗状態1）
      setupStage3Baseline();
      var pass1 = getElevatorPassenger();
      pass1.x = 6.2;
      pass1.z = -0.88; // dist ≈ 0.57 <= 0.64
      gameState.timeElapsed = 0.4; // 水たまり確認中
      updateAdultsSchedule(0.05, 0.4);
      var case1Result = {
        inputValue: { tapCount: 0, tapIncrement: 0, passengerWatched: false },
        conditionExpr: 'doorCloseProgress < 1.0 && passengerDist <= 0.64 && maxSuspicion < 1.0',
        arrivalStateId: gameState.arrivalStateId,
        inElevator: gameState.player.inElevator,
        bankedBreads: gameState.bankedBreadCount,
        bankedUmbrellas: gameState.bankedUmbrellaCount,
        nextOps: gameState.nextExecutableOps.slice()
      };

      // ケース2: 乗客のよそ見タイミング中に丸ボタンを7回タップ（tapCount = 7, tapIncrement = 0.165）→ 扉閉鎖・テラス戦利品2種蓄積（目標成立状態）
      setupStage3Baseline();
      var pass2 = getElevatorPassenger();
      pass2.x = 4.6;
      pass2.z = 1.6;
      pass2.gazeAngle = 0.85; // エレベーターから逸れた方向
      for (var t2 = 0; t2 < 7; t2++) {
        evaluateStageActionInput({ stage: 3, worldX: 6.35, worldZ: -2.45, tapIncrement: 0.165 });
      }
      var case2Result = {
        inputValue: { tapCount: 7, tapIncrement: 0.165, passengerWatched: false },
        conditionExpr: 'doorCloseProgress >= 1.0 && passengerDist > 0.65 && maxSuspicion < 1.0',
        arrivalStateId: gameState.arrivalStateId,
        doorCloseProgress: gameState.elevator.doorCloseProgress,
        bankedBreads: gameState.bankedBreadCount,
        bankedUmbrellas: gameState.bankedUmbrellaCount,
        terraceBreadMeshes: bankedBreadGroup.children.length,
        terraceUmbrellaMeshes: bankedUmbrellaGroup.children.length,
        nextOps: gameState.nextExecutableOps.slice()
      };

      // ケース3: 乗客および近隣大人が扉の隙間を直視中に強引に連打（passengerWatched = true, tapCount = 6）
      // → 要素A(連打露見) → 要素B(乗客CAUGHT) → 要素C(近隣大人OUTRAGED連鎖＋戦利品没収・最後尾送還)（自動補正なしの失敗状態2）
      // ※ ケース2で蓄積したテラス戦利品は消えずに保持され、この周回の手持ちのみ没収されることも同時検証
      gameState.celebrationTimer = 0;
      startNextRoundFromQueueTail();
      gameState.stage = 3;
      gameState.player.carriedBread = true;
      gameState.player.hasMatchingUmbrella = true;
      playerCarriedBread.visible = true;
      playerCrimsonUmbrella.visible = true;
      gameState.player.inElevator = true;
      gameState.player.x = 6.35;
      gameState.player.z = -2.45;
      gameState.elevator.doorCloseProgress = 0.10;
      gameState.elevator.passengerActive = true;
      gameState.elevator.passengerDist = 2.1;

      var pass3 = getElevatorPassenger();
      pass3.x = 5.4;
      pass3.z = -0.8;
      pass3.gazeAngle = Math.atan2(-2.45 - pass3.z, 6.35 - pass3.x); // 隙間を直視
      var owner3 = null;
      for (var oi = 0; oi < adults.length; oi++) {
        if (adults[oi].id === 'umbrella_owner') owner3 = adults[oi];
      }
      if (owner3) {
        owner3.x = 2.3;
        owner3.z = -1.5;
        owner3.suspicion = 0;
        owner3.alertState = 'CALM';
      }

      for (var t3 = 0; t3 < 8; t3++) {
        if (gameState.arrivalStateId === 'STATE_CAUGHT_RETURNED_TO_TAIL') break;
        evaluateStageActionInput({ stage: 3, worldX: 6.35, worldZ: -2.45, tapIncrement: 0.08 });
      }
      var case3Result = {
        inputValue: { tapCount: 8, tapIncrement: 0.08, passengerWatched: true },
        conditionExpr: 'maxAdultSuspicion >= 1.0 (GazePropagation witness -> neighbor OUTRAGED chain)',
        arrivalStateId: gameState.arrivalStateId,
        carriedBreadAfterCatch: gameState.player.carriedBread,
        propagatedNeighborState: owner3 ? owner3.alertState : null,
        persistentBankedBreadsFromPrevRound: gameState.bankedBreadCount,
        nextOps: gameState.nextExecutableOps.slice()
      };

      // クリーンな初期プレイ状態へ完全復元
      while (bankedBreadGroup.children.length > 0) {
        bankedBreadGroup.remove(bankedBreadGroup.children[0]);
      }
      while (bankedUmbrellaGroup.children.length > 0) {
        bankedUmbrellaGroup.remove(bankedUmbrellaGroup.children[0]);
      }
      gameState.bankedBreadCount = 0;
      gameState.bankedUmbrellaCount = 0;
      gameState.round = 1;
      gameState.penaltyTimer = 0;
      gameState.celebrationTimer = 0;
      gameState.sharedFailTimer = 0;
      finishPenaltyReturnToTail();

      var distinctStates = [case1Result.arrivalStateId, case2Result.arrivalStateId, case3Result.arrivalStateId];
      var allDistinct =
        distinctStates[0] === 'STATE_SHARED_RIDE_FAILED' &&
        distinctStates[1] === 'STATE_TERRACE_TROPHY_BANKED' &&
        distinctStates[2] === 'STATE_CAUGHT_RETURNED_TO_TAIL';

      var chainVerified = case3Result.propagatedNeighborState === 'OUTRAGED';
      var accumulationVerified =
        case2Result.terraceBreadMeshes === 1 &&
        case2Result.terraceUmbrellaMeshes === 1 &&
        case3Result.carriedBreadAfterCatch === false &&
        case3Result.persistentBankedBreadsFromPrevRound === 1;

      if (!allDistinct || !chainVerified || !accumulationVerified) {
        throw new Error('Interactive state verification failed: ' + JSON.stringify({ distinctStates: distinctStates, chainVerified: chainVerified, accumulationVerified: accumulationVerified }));
      }

      return {
        ok: true,
        materialCount: matPack.manifest.length,
        materials: matPack.manifest,
        cases: [case1Result, case2Result, case3Result],
        chainVerified: chainVerified,
        accumulationVerified: accumulationVerified
      };
    };

    // メインアニメーションループ開始
    var prevTime = performance.now();
    function animate(now) {
      root.requestAnimationFrame(animate);
      var dt = Math.min(0.05, Math.max(0.001, (now - prevTime) * 0.001));
      prevTime = now;
      updatePlayerAndWorld(dt);
      renderer.render(scene, camera);
    }

    updatePlayerAndWorld(0.016);
    renderer.render(scene, camera);
    root.requestAnimationFrame(animate);
  }

  if (document.readyState === 'loading') {
    root.addEventListener('DOMContentLoaded', initPlazaGame);
  } else {
    initPlazaGame();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);

/*
================================================================================
【連鎖と蓄積の仕組みの明示】
1. 連鎖（2系統の多段階状態伝播）：
   - 視線と注意伝播の連鎖（独立モジュール js/gazePropagation.js）：
     [要素A: 主人公の物陰外での移動・割り込み・傘持ち替え・閉ボタン連打]
     → [要素B: 視線方向ベクトルと視野角コーン内に捉えた大人iの気づき値 suspicion が上昇し NOTICE / CAUGHT 状態へ発火]
     → [要素C: 伝播半径 6.6m 以内の近隣大人jへ propagateAttention() により注意・怒りが伝播し、大人jが PROPAGATED / OUTRAGED へ遷移して不審地点へ振り向き視野を拡大、CAUGHT 到達で赤頬膨張＆主人公を行列最後尾へ強制送還]。
   - 3段階環境連鎖：
     [第1段階: 先頭客が鳩によそ見した隙に割り込みパン奪取] → カウンター上のパン実物が減り主人公の脇に抱えられ、広場に小雨(InstancedMesh)が降り始める
     → [第2段階: 傘立てで自分の服と同色(珊瑚朱色)の立派な傘に持ち替え、自分の貧相な折れ傘を残す] → エレベーター扉が開放され、雨を避ける住人がエレベーターへ向かって歩き出す
     → [第3段階: エレベーター内で丸ボタンをタップ連打して扉を閉める] → 扉開度に応じて乗客の接近速度が変化し、乗客の視線が隙間を向いた瞬間に手を止めればすまし顔で回避、よそ見の隙に閉め切れば単身で2階テラスへ上昇。
2. 蓄積（2種類の物理的戦利品蓄積と周回保持）：
   - 第3段階までバレずに完遂して2階テラスへ到達するたび、(1)テラス自席の丸テーブル上に「焼き立てパン（バゲット＆クロワッサン）」メッシュ、(2)真鍮スタンドに「自分色の立派な傘」メッシュの2種類が実物として1つずつ積み上がっていく。
   - 途中で見つかった場合はその周回の未確定手持ち品のみ元の場所へ戻されて行列最後尾からやり直しとなり、「バレずに済ませたセコい成功（テラスに持ち帰ったパンの山と傘の束）」だけが永続的に溜まり続ける。

================================================================================
【インタラクティブ実装の完了条件：3件の具体的入力値・発火条件式・到達状態ID・構造変化の対応表】
（window.__verifyInteractiveStates() により実行時アサーション検証可能）

1. 具体的入力値1（最小値／無操作）：
   - 入力値：{ stage: 3, tapCount: 0, tapIncrement: 0, passengerWatched: false }（エレベーター搭乗後に丸ボタンを連打せず無操作）
   - 発火条件式：doorCloseProgress < 1.0 && passengerDist <= 0.64 && maxSuspicion < 1.0
   - 到達状態ID：'STATE_SHARED_RIDE_FAILED'（目標不成立状態①：自動補正なしの相乗り失敗）
   - 発生する構造変化：扉が閉まりきらず乗客が相乗りし、単独上昇が中止され主人公は1階広場エレベーター手前(5.25, -0.35)へ押し出される。テラス戦利品メッシュは増加せず、次に実行可能な操作は「エレベーターへの再搭乗と閉ボタン連打（REENTER_ELEVATOR_AND_MASH_CLOSE）」に切り替わる。

2. 具体的入力値2（適正タイミング連打）：
   - 入力値：{ stage: 3, tapCount: 7, tapIncrement: 0.165, passengerWatched: false }（乗客が足元の水たまりへ視線を逸らしている間に丸ボタンを7回タップ）
   - 発火条件式：doorCloseProgress >= 1.0 && passengerDist > 0.65 && maxSuspicion < 1.0
   - 到達状態ID：'STATE_TERRACE_TROPHY_BANKED'（目標成立状態：先乗り完遂＆2種戦利品蓄積）
   - 発生する構造変化：左右の金属扉メッシュが完全閉鎖し、かごメッシュが2階テラス(y = 4.55)へ物理上昇。テラスのテーブルにパン3Dメッシュ、真鍮スタンドに自分色傘3Dメッシュが新規追加・永続保持され、主人公が勝利ポーズへ遷移し、次に実行可能な操作は「次周回への開始タップ／ドラッグ（TAP_OR_DRAG_START_NEXT_ROUND）」に切り替わる。

3. 具体的入力値3（視線直撃中の強引連打）：
   - 入力値：{ stage: 3, tapCount: 8, tapIncrement: 0.08, passengerWatched: true }（乗客が扉の隙間から内部を直視している最中に強引にボタンを連打）
   - 発火条件式：maxAdultSuspicion >= 1.0（GazePropagation により目撃乗客が CAUGHT 発火 → 伝播半径 6.6m 内の近隣大人へ OUTRAGED 状態が連鎖）
   - 到達状態ID：'STATE_CAUGHT_RETURNED_TO_TAIL'（目標不成立状態②：自動補正なしの卑怯発覚・最後尾強制送還）
   - 発生する構造変化：乗客および伝播範囲内の近隣大人の赤頬球メッシュが膨張して腕振り怒り状態(OUTRAGED)に遷移。手持ちの未確定パン・傘メッシュが主人公から外れてパン屋カウンターと広場傘立てに復元され、進行段階が stage = 1・座標がパン屋行列最後尾(-7.15, 4.95)へ強制リセットされ、ペナルティ帰還完了までターゲット実行操作がロックされる。

================================================================================
【全マテリアル・プロシージャルテクスチャマップ対応表（全40マテリアル網羅）】
No. | マテリアルID              | 用途（素材名）                                     | 生成テクスチャ関数 (解像度)        | 使用マップ構成
----+---------------------------+----------------------------------------------------+------------------------------------+--------------------------------------
01  | plazaCobble               | 広場石畳地面                                       | cobbleGround (1024x1024)           | map, bumpMap, roughnessMap
02  | terraceGranite            | 上階テラス・石柱・縁石・プランター花崗岩           | graniteStone (512x512)             | map, bumpMap, roughnessMap
03  | ceramicUmbrellaStand      | 陶製傘立て本体                                     | graniteStone (512x512)             | map, bumpMap, roughnessMap
04  | distantTownStone          | 遠景街並み石壁・屋根                               | graniteStone (512x512)             | map, bumpMap, roughnessMap
05  | bakeryBrickWall           | パン屋・エレベーター塔焼きレンガ壁                 | brickWall (512x512)                | map, bumpMap, roughnessMap
06  | walnutWood                | ベンチ・荷車・陳列カウンター・テラス丸卓天然木     | woodGrain (512x512)                | map, bumpMap, roughnessMap
07  | darkTimberFrame           | 店舗受け渡し盤・傘J字手元・街路樹幹濃色木目        | woodGrain (512x512)                | map, bumpMap, roughnessMap
08  | bakeryStripedAwning       | パン屋ストライプ日除けテント布                     | stripedAwning (512x512)             | map, bumpMap, roughnessMap
09  | protagonistCoralCloth     | 主人公の珊瑚朱色コート・帽子・自分色の立派な傘布   | fabricWeave (512x512)              | map, bumpMap, roughnessMap
10  | shabbyGreyUmbrellaCloth   | 主人公初期の貧相な折れ傘布                         | fabricWeave (512x512)              | map, bumpMap, roughnessMap
11  | adultNavyCloth            | 住人A・青紺コート＆置き傘布                        | fabricWeave (512x512)              | map, bumpMap, roughnessMap
12  | adultOliveCloth           | 住人B・深緑コート＆置き傘布                        | fabricWeave (512x512)              | map, bumpMap, roughnessMap
13  | adultMustardCloth         | 住人C・辛子色コート＆荷車袋＆置き傘布              | fabricWeave (512x512)              | map, bumpMap, roughnessMap
14  | adultPlumCloth            | 住人D・葡萄色コート布                              | fabricWeave (512x512)              | map, bumpMap, roughnessMap
15  | adultTealCloth            | エレベーター乗客・青緑コート布                     | fabricWeave (512x512)              | map, bumpMap, roughnessMap
16  | charTrousersShoe          | 登場人物の濃紺ズボン・革靴                         | fabricWeave (512x512)              | map, bumpMap, roughnessMap
17  | elevatorBrushedSteel      | エレベーター左右開閉扉ヘアライン鋼                 | brushedMetal (512x512)             | map, bumpMap, roughnessMap
18  | wroughtIronDark           | エレベーター塔鉄骨・荷車車輪・ベンチ脚鋳鉄         | brushedMetal (512x512)             | map, bumpMap, roughnessMap
19  | warmBrassMetal            | 真鍮縁・傘石突・テラス傘スタンド・閉ボタン台座     | brushedMetal (512x512)             | map, bumpMap, roughnessMap
20  | elevatorCloseButtonCap    | エレベーター内・物理丸閉ボタン本体                 | brushedMetal (512x512)             | map, bumpMap, roughnessMap (emissive)
21  | showcaseGlass             | パン屋ショーケース・エレベーターシャフト透明ガラス | brushedMetal (512x512)             | map, roughnessMap (transparent)
22  | hedgeFoliage              | 隠れ植え込み・街路樹の葉群 (InstancedMesh)         | foliageLeaf (512x512)              | map, bumpMap, roughnessMap
23  | rainWaterPuddle           | 広場石畳の雨水たまり水面                           | waterPuddle (512x512)              | map, bumpMap, roughnessMap
24  | raindropStreak            | 小雨の立体雨粒メッシュ (InstancedMesh)             | waterPuddle (512x512)              | map, roughnessMap (transparent)
25  | bakedBreadCrust           | 焼き立てバゲット・クロワッサン (Instanced/戦利品)  | breadCrust (512x512)               | map, bumpMap, roughnessMap
26  | bakeryOvenGlow            | パン屋奥の暖炉オーブン発光面                       | breadCrust (512x512)               | map, roughnessMap (emissive)
27  | charSkinWarm              | 登場人物の頭部肌                                   | ceramicDoll (512x512)              | map, bumpMap, roughnessMap
28  | charHairChestnut          | 登場人物の髪・可動眉                               | ceramicDoll (512x512)              | map, bumpMap, roughnessMap
29  | charEyeSclera             | 登場人物の立体白目                                 | ceramicDoll (512x512)              | map, roughnessMap
30  | charEyePupil              | 登場人物の立体黒目                                 | ceramicDoll (512x512)              | map, roughnessMap
31  | outrageRedCheek           | 発覚・怒り連鎖時の膨らむ赤頬                       | ceramicDoll (512x512)              | map, roughnessMap (emissive)
32  | pigeonFeather             | 先頭客の気を引く広場の鳩                           | ceramicDoll (512x512)              | map, bumpMap, roughnessMap
33  | steamPuffMat              | 焼き立てパンから立ち上る白い湯気                   | ceramicDoll (512x512)              | map, roughnessMap (transparent)
34  | skyDomeGrad               | 雨上がり多段グラデーション空ドーム                 | skyGradient (512x512)              | map (BackSide)
35  | contactShadowAO           | 全オブジェクト接地部の接触影（AO）                 | contactAO (512x512)                | map (transparent alpha)
36  | gazeConeCalm              | 大人の通常視線コーン（淡い陽だまり色）             | gazeCone (512x512)                 | map (transparent alpha)
37  | gazeConeAlert             | 大人の不審・注意伝播視線コーン（警戒琥珀色）       | gazeCone (512x512)                 | map (transparent alpha)
38  | gazeConeOutrage           | 大人の発覚・怒り連鎖視線コーン（発覚朱赤色）       | gazeCone (512x512)                 | map (transparent alpha)
39  | stageTargetGlow           | 現在段階の狙い目スポット＆移動波紋の床面光輪       | contactAO (512x512)                | map (transparent alpha)
40  | coverSafeGlow             | 物陰潜伏スポットの足元光輪                         | contactAO (512x512)                | map (transparent alpha)
================================================================================
*/
