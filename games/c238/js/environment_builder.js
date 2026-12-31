/**
 * environment_builder.js
 * PMREM環境マップ（IBL）・電車車内建築ディテール・座席下オーバーハング暗部・車窓外3層パララックス風景の構築モジュール
 * - プロシージャルPMREM環境マップ（scene.environment）による金属・ガラス・ニス木枠・水面の環境反射
 * - 全構造部材 castShadow/receiveShadow 有効化による窓開口からの斜め夕陽日差しと遮光影
 * - 化粧鋼板腰壁・ステンレス巾木・ウォルナット窓枠・黒ゴムパッキン・二段窓横桟・非対称ロールブラインド・次車両連結幌シルエット
 * - S字鋳物ブラケット＋網パイプ＋5種の非対称載せ荷物を備えた立体荷物棚
 * - 1人幅ごとの座面くぼみ造形＋奥へ引っ込んだ暗色パンチングメタル蹴込み箱＋鋳鉄脚＋直線端AOによる深い座席下暗部
 * - 掘り込まれた河道ときらめく水面・中州・白波エッジ・I型レール・トラス架線柱・非球体3樹種多房樹木・ススキ低木・対岸家並み・鉄橋・2層遠山
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.EnvironmentBuilderModule = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function hash1(n) {
    var s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return s - Math.floor(s);
  }

  function noise3D(x, y, z) {
    var ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    var fx = x - ix, fy = y - iy, fz = z - iz;
    var ux = fx * fx * (3 - 2 * fx);
    var uy = fy * fy * (3 - 2 * fy);
    var uz = fz * fz * (3 - 2 * fz);
    function h(a, b, c) {
      var v = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
      return v - Math.floor(v);
    }
    var n000 = h(ix, iy, iz), n100 = h(ix + 1, iy, iz);
    var n010 = h(ix, iy + 1, iz), n110 = h(ix + 1, iy + 1, iz);
    var n001 = h(ix, iy, iz + 1), n101 = h(ix + 1, iy, iz + 1);
    var n011 = h(ix, iy + 1, iz + 1), n111 = h(ix + 1, iy + 1, iz + 1);
    var nx00 = n000 + (n100 - n000) * ux;
    var nx10 = n010 + (n110 - n010) * ux;
    var nx01 = n001 + (n101 - n001) * ux;
    var nx11 = n011 + (n111 - n011) * ux;
    var nxy0 = nx00 + (nx10 - nx00) * uy;
    var nxy1 = nx01 + (nx11 - nx01) * uy;
    return nxy0 + (nxy1 - nxy0) * uz;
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

  /**
   * ExtrudeGeometry の WorldUV による12.6m引き伸ばしを根絶するため、
   * 頂点法線の主軸に応じたボックス投影UV [0..1] に正規化するヘルパー
   */
  function normalizeArchitecturalUVs(geo) {
    geo.computeBoundingBox();
    geo.computeVertexNormals();
    var bb = geo.boundingBox;
    var dx = Math.max(1e-4, bb.max.x - bb.min.x);
    var dy = Math.max(1e-4, bb.max.y - bb.min.y);
    var dz = Math.max(1e-4, bb.max.z - bb.min.z);

    var pos = geo.attributes.position;
    var norm = geo.attributes.normal;
    var uvArr = new Float32Array(pos.count * 2);

    for (var i = 0; i < pos.count; i++) {
      var x = (pos.getX(i) - bb.min.x) / dx;
      var y = (pos.getY(i) - bb.min.y) / dy;
      var z = (pos.getZ(i) - bb.min.z) / dz;
      var nx = Math.abs(norm.getX(i));
      var ny = Math.abs(norm.getY(i));
      var nz = Math.abs(norm.getZ(i));

      var u, v;
      if (nx >= ny && nx >= nz) {
        // 左右壁・窓枠側面：長手 Z を U、高さ Y を V にマッピング
        u = z;
        v = y;
      } else if (ny >= nx && ny >= nz) {
        // 上下面：幅 X と長手 Z のうち長い方を U にマッピング
        if (dz >= dx) { u = z; v = x; }
        else { u = x; v = z; }
      } else {
        // 妻壁・前後面：幅 X を U、高さ Y を V にマッピング
        u = x;
        v = y;
      }
      uvArr[i * 2] = u;
      uvArr[i * 2 + 1] = v;
    }
    geo.setAttribute('uv', new (geo.attributes.position.constructor)(uvArr, 2));
    return geo;
  }

  function createBeveledExtrudeNorm(THREE, w, h, depth, radius, bevel) {
    var shape = createBeveledRectShape(THREE, w, h, radius);
    var geo = new THREE.ExtrudeGeometry(shape, {
      depth: depth,
      bevelEnabled: true,
      bevelSegments: 3,
      steps: 1,
      bevelSize: bevel || 0.010,
      bevelThickness: bevel || 0.010
    });
    geo.center();
    return normalizeArchitecturalUVs(geo);
  }

  /**
   * Three.js r128 互換の BufferGeometry マージヘルパー（非インデックス化して統合、頂点カラー対応）
   */
  function mergeBufferGeometries(THREE, geometries, ensureColor) {
    var nonIndexed = [];
    var totalVerts = 0;
    for (var i = 0; i < geometries.length; i++) {
      var g = geometries[i].index ? geometries[i].toNonIndexed() : geometries[i].clone();
      if (!g.attributes.normal) g.computeVertexNormals();
      nonIndexed.push(g);
      totalVerts += g.attributes.position.count;
    }

    var posOut = new Float32Array(totalVerts * 3);
    var normOut = new Float32Array(totalVerts * 3);
    var uvOut = new Float32Array(totalVerts * 2);
    var colOut = ensureColor ? new Float32Array(totalVerts * 3) : null;

    var offset = 0;
    for (var j = 0; j < nonIndexed.length; j++) {
      var src = nonIndexed[j];
      var cnt = src.attributes.position.count;
      posOut.set(src.attributes.position.array, offset * 3);
      normOut.set(src.attributes.normal.array, offset * 3);
      if (src.attributes.uv) {
        uvOut.set(src.attributes.uv.array, offset * 2);
      }
      if (colOut) {
        if (src.attributes.color) {
          colOut.set(src.attributes.color.array, offset * 3);
        } else {
          for (var c = 0; c < cnt * 3; c++) colOut[offset * 3 + c] = 1.0;
        }
      }
      offset += cnt;
    }

    var merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(posOut, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(normOut, 3));
    merged.setAttribute('uv', new THREE.BufferAttribute(uvOut, 2));
    if (colOut) {
      merged.setAttribute('color', new THREE.BufferAttribute(colOut, 3));
    }
    return merged;
  }

  function setShadowBoth(mesh) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  /**
   * 3.2.1 プロシージャルPMREM環境マップ（scene.environment）生成
   * 天頂 #163264・中空 #3d6fa6・夕焼け水平線 #f0a05e・地面反射 #1c1614 の天球＋天井灯暖色発光面4枚＋左窓夕陽カード
   */
  function buildProceduralPMREM(THREE, renderer) {
    var pmremGenerator = new THREE.PMREMGenerator(renderer);

    var envScene = new THREE.Scene();

    // 天球グラデーションキャンバス
    var envCanvas = document.createElement('canvas');
    envCanvas.width = 256;
    envCanvas.height = 128;
    var ctx = envCanvas.getContext('2d');
    var grad = ctx.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0.0, '#163264');
    grad.addColorStop(0.28, '#3d6fa6');
    grad.addColorStop(0.49, '#f0a05e');
    grad.addColorStop(0.55, '#ffd498');
    grad.addColorStop(0.62, '#4a382e');
    grad.addColorStop(1.0, '#1c1614');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 128);

    var skyTex = new THREE.CanvasTexture(envCanvas);
    if ('encoding' in skyTex && THREE.sRGBEncoding) skyTex.encoding = THREE.sRGBEncoding;
    var envDome = new THREE.Mesh(
      new THREE.SphereGeometry(36, 28, 18),
      new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide })
    );
    envScene.add(envDome);

    // 車内天井灯位置の暖色発光面4枚 (#fff0d4)
    var lampMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.45, 1.32, 1.12),
      side: THREE.DoubleSide
    });
    var lampZs = [-10, -3.4, 3.4, 10];
    for (var i = 0; i < lampZs.length; i++) {
      var lampCard = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 4.2), lampMat);
      lampCard.rotation.x = Math.PI * 0.5;
      lampCard.position.set(0, 7.5, lampZs[i]);
      envScene.add(lampCard);
    }

    // 左窓方向の高輝度夕陽カード (#ffdba8)
    var sunCardMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.35, 1.82, 1.22),
      side: THREE.DoubleSide
    });
    var sunCard = new THREE.Mesh(new THREE.PlaneGeometry(14, 7.5), sunCardMat);
    sunCard.position.set(-18, 6.2, 3.8);
    sunCard.lookAt(0, 1.2, 0);
    envScene.add(sunCard);

    // 右窓側の穏やかな空反射カード
    var skyCard = new THREE.Mesh(
      new THREE.PlaneGeometry(16, 6.5),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0.55, 0.72, 0.96), side: THREE.DoubleSide })
    );
    skyCard.position.set(18, 5.0, -2.0);
    skyCard.lookAt(0, 1.2, 0);
    envScene.add(skyCard);

    var envRT = pmremGenerator.fromScene(envScene);
    pmremGenerator.dispose();
    renderer.setRenderTarget(null);
    skyTex.dispose();
    return envRT.texture;
  }

  /**
   * 1人幅（約0.52m）ごとの緩やかな座面くぼみとパイピングリブを持つロングシートクッション造形
   */
  function createSegmentedSeatCushionGeo(THREE, moduleCount, totalLen, width, height, isBackrest) {
    var segX = isBackrest ? 6 : 8;
    var segZ = moduleCount * 4;
    var geo = new THREE.BoxGeometry(width, height, totalLen, segX, 3, segZ);
    var pos = geo.attributes.position;
    var uv = geo.attributes.uv;
    var norm = geo.attributes.normal;
    var halfW = width * 0.5;
    var halfH = height * 0.5;
    var halfL = totalLen * 0.5;

    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);

      var uMod = ((z + halfL) / totalLen) * moduleCount; // 0 .. moduleCount
      var bayPhase = uMod - Math.floor(uMod);             // 0..1 per seat bay
      var wNorm = (x + halfW) / width;                   // 0..1 across width

      // 角を滑らかに丸めるベベル変形
      var ex = Math.abs(x) / halfW;
      var ez = Math.abs(z) / halfL;
      var cornerRound = Math.max(0, ex - 0.78) * 0.14 + Math.max(0, ez - 0.96) * 0.16;

      if (!isBackrest) {
        // 座面上面の人間工学的くぼみ＋前端のウォーターフォール丸み＋座席間パイピング溝
        if (y > 0) {
          var bayDip = Math.sin(bayPhase * Math.PI);
          var seamPinch = bayDip < 0.16 ? -0.008 * (1.0 - bayDip / 0.16) : 0.0;
          var ergonomicScoop = -0.014 * bayDip * Math.sin(wNorm * Math.PI);
          var bolsterRoll = -0.022 * Math.pow(Math.max(0, ex - 0.55) / 0.45, 2);
          y += ergonomicScoop + seamPinch + bolsterRoll - cornerRound * height;
        }
      } else {
        // 背もたれの1人ごとの穏やかなホールドくぼみとランバーサポート膨らみ
        var hNorm = (y + halfH) / height;
        var lumbar = 0.016 * Math.sin(hNorm * Math.PI * 0.85);
        var bayIndent = Math.sin(bayPhase * Math.PI);
        if (Math.abs(norm.getX(i)) > 0.5) {
          x += (x > 0 ? 1 : -1) * (lumbar - 0.009 * bayIndent);
        }
        y -= cornerRound * height * 0.5;
      }

      pos.setXYZ(i, x, y, z);

      // UVを1座席モジュール単位に整列させ、パイピング縫い目テクスチャと完全一致させる
      var nx = Math.abs(norm.getX(i));
      var ny = Math.abs(norm.getY(i));
      if (!isBackrest && ny > 0.5) {
        uv.setXY(i, uMod, wNorm);
      } else if (isBackrest && nx > 0.5) {
        uv.setXY(i, uMod, (y + halfH) / height);
      } else {
        uv.setXY(i, uMod, (y + halfH) / height);
      }
    }

    geo.computeVertexNormals();
    return geo;
  }

  /**
   * 荷物棚のS字曲線鋳物アルミ受金具ブラケットジオメトリ
   */
  function createLuggageRackBracketGeo(THREE, sideSign) {
    var s = sideSign; // -1(左壁 x=-1.56 -> -1.14) or +1(右壁 x=+1.56 -> +1.14)
    var shape = new THREE.Shape();
    // XY平面上で壁側(0, 0)から通路側手前パイプ(s*0.44, 0.14)へS字に伸びる鋳物アーム
    shape.moveTo(0, -0.10);
    shape.bezierCurveTo(s * 0.12, -0.07, s * 0.22, 0.06, s * 0.44, 0.085);
    shape.lineTo(s * 0.45, 0.118);
    shape.bezierCurveTo(s * 0.24, 0.10, s * 0.12, 0.02, 0, 0.06);
    shape.closePath();

    var geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.022,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.003,
      bevelThickness: 0.003
    });
    geo.translate(0, 0, -0.011);
    return normalizeArchitecturalUVs(geo);
  }

  /**
   * 荷物棚に載せる5種の異なる立体荷物メッシュ構築（完全無文字・影投影対応）
   */
  function buildOverheadLuggageItems(THREE, MAT, car) {
    // 1. 革ボストンバッグ（左棚 z = -1.85）
    var boston = new THREE.Group();
    boston.position.set(-1.34, 2.24, -1.85);
    boston.rotation.y = 0.09;
    var bostonBody = setShadowBoth(new THREE.Mesh(
      createBeveledExtrudeNorm(THREE, 0.25, 0.19, 0.46, 0.075, 0.018),
      MAT.leatherStrap
    ));
    for (var bs = -1; bs <= 1; bs += 2) {
      var belt = setShadowBoth(new THREE.Mesh(
        createBeveledExtrudeNorm(THREE, 0.265, 0.20, 0.028, 0.075, 0.004),
        MAT.leatherDarkShoe
      ));
      belt.position.z = bs * 0.13;
      boston.add(belt);
    }
    var bHandle = new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.011, 8, 18, Math.PI), MAT.leatherDarkShoe);
    bHandle.rotation.y = Math.PI * 0.5;
    bHandle.position.y = 0.10;
    boston.add(bostonBody, bHandle);
    car.add(boston);

    // 2. 布風呂敷包み（右棚 z = -1.55：結び目耳付きの柔らかい包み造形）
    var furoshiki = new THREE.Group();
    furoshiki.position.set(1.35, 2.22, -1.55);
    furoshiki.rotation.y = -0.18;
    var parcel = setShadowBoth(new THREE.Mesh(
      createBeveledExtrudeNorm(THREE, 0.27, 0.16, 0.30, 0.065, 0.022),
      MAT.coatTealCotton
    ));
    for (var ke = -1; ke <= 1; ke += 2) {
      var knotEar = setShadowBoth(new THREE.Mesh(
        createBeveledExtrudeNorm(THREE, 0.085, 0.028, 0.042, 0.012, 0.006),
        MAT.coatTealCotton
      ));
      knotEar.position.set(ke * 0.048, 0.10, 0);
      knotEar.rotation.z = ke * 0.38;
      knotEar.rotation.y = ke * 0.25;
      furoshiki.add(knotEar);
    }
    furoshiki.add(parcel);
    car.add(furoshiki);

    // 3. ビジネスブリーフケース（右棚手前 z = 1.55：横倒し置き）
    var rackBrief = new THREE.Group();
    rackBrief.position.set(1.34, 2.19, 1.55);
    rackBrief.rotation.y = 0.06;
    var rbBody = setShadowBoth(new THREE.Mesh(
      createBeveledExtrudeNorm(THREE, 0.28, 0.085, 0.40, 0.022, 0.010),
      MAT.leatherBlackShoe
    ));
    var rbLatch = new THREE.Mesh(
      createBeveledExtrudeNorm(THREE, 0.02, 0.025, 0.14, 0.005, 0.002),
      MAT.metalBrass
    );
    rbLatch.position.set(-0.145, 0, 0);
    rackBrief.add(rbBody, rbLatch);
    car.add(rackBrief);

    // 4. 丸めた図面筒ケース＋革キャップ（左棚奥 z = -4.25）
    var tubeCase = new THREE.Group();
    tubeCase.position.set(-1.36, 2.21, -4.25);
    tubeCase.rotation.y = -0.05;
    var cylGeo = new THREE.CylinderGeometry(0.058, 0.058, 0.58, 18);
    cylGeo.rotateX(Math.PI * 0.5);
    var tubeBody = setShadowBoth(new THREE.Mesh(cylGeo, MAT.parkaOliveCotton));
    var capGeo = new THREE.CylinderGeometry(0.063, 0.063, 0.055, 18);
    capGeo.rotateX(Math.PI * 0.5);
    var capF = setShadowBoth(new THREE.Mesh(capGeo, MAT.leatherStrap));
    capF.position.z = 0.27;
    var capB = capF.clone();
    capB.position.z = -0.27;
    tubeCase.add(tubeBody, capF, capB);
    car.add(tubeCase);

    // 5. 革ベルト留めの旅行トランク小箱（右棚奥 z = -3.75）
    var valise = new THREE.Group();
    valise.position.set(1.34, 2.23, -3.75);
    valise.rotation.y = 0.11;
    var vBox = setShadowBoth(new THREE.Mesh(
      createBeveledExtrudeNorm(THREE, 0.26, 0.17, 0.36, 0.028, 0.012),
      MAT.backpackCanvas
    ));
    var vStrapA = setShadowBoth(new THREE.Mesh(
      createBeveledExtrudeNorm(THREE, 0.275, 0.182, 0.024, 0.026, 0.004),
      MAT.leatherStrap
    ));
    vStrapA.position.z = 0.10;
    var vStrapB = vStrapA.clone();
    vStrapB.position.z = -0.10;
    valise.add(vBox, vStrapA, vStrapB);
    car.add(valise);
  }

  /**
   * 3.3 電車車両内部の建築ディテール＋遮光シャドウ＋座席下暗部＋荷物棚＋背景つり革構築
   */
  function buildCarriageInterior(THREE, MAT, TEX, game, createRoundedTriangleRingGeometry) {
    var car = game.carriageGroup;

    // 1. 3ゾーン車両床（車体幅 3.36m に u ∈ [0,1] を1対1整合させた上面メッシュ＋床下スラブ）
    var floorTopGeo = new THREE.PlaneGeometry(3.36, 12.8, 28, 32);
    floorTopGeo.rotateX(-Math.PI * 0.5);
    var floorTopMesh = new THREE.Mesh(floorTopGeo, MAT.floorLinoleum);
    floorTopMesh.position.set(0, 0.0, -1.0);
    floorTopMesh.receiveShadow = true;
    floorTopMesh.castShadow = true;
    car.add(floorTopMesh);

    // 床下遮光ベーススラブ（隙間からの光漏れを完全防止）
    var subFloor = setShadowBoth(new THREE.Mesh(
      new THREE.BoxGeometry(3.52, 0.16, 13.0),
      MAT.metalPerforatedDark
    ));
    subFloor.position.set(0, -0.082, -1.0);
    car.add(subFloor);

    // 2. アーチ天井（ceilingEnamel＋天井リブ7本＋中央空調ダクト＋実体天井照明器具3基）
    var roofPts = [];
    for (var i = 0; i <= 22; i++) {
      var ang = Math.PI - (i / 22) * Math.PI;
      roofPts.push(new THREE.Vector3(Math.cos(ang) * 1.68, 2.38 + Math.sin(ang) * 0.36, 0));
    }
    var roofShape = new THREE.Shape();
    roofShape.moveTo(roofPts[0].x, roofPts[0].y);
    for (var j = 1; j < roofPts.length; j++) roofShape.lineTo(roofPts[j].x, roofPts[j].y);
    for (var k = roofPts.length - 1; k >= 0; k--) {
      roofShape.lineTo(roofPts[k].x * 1.05, roofPts[k].y + 0.085);
    }
    roofShape.closePath();
    var roofGeo = normalizeArchitecturalUVs(new THREE.ExtrudeGeometry(roofShape, { depth: 12.9, bevelEnabled: false }));
    var roofMesh = setShadowBoth(new THREE.Mesh(roofGeo, MAT.ceilingEnamel));
    roofMesh.position.set(0, 0, -7.45);
    car.add(roofMesh);

    // 横方向の天井アーチリブ7本（間隔 2.0m, 厚み 0.035m, 幅 0.065m）
    var ribShape = new THREE.Shape();
    for (var ri = 0; ri <= 20; ri++) {
      var rAng = Math.PI - (ri / 20) * Math.PI;
      var rx = Math.cos(rAng) * 1.675;
      var ry = 2.38 + Math.sin(rAng) * 0.355;
      if (ri === 0) ribShape.moveTo(rx, ry);
      else ribShape.lineTo(rx, ry);
    }
    for (var rk = 20; rk >= 0; rk--) {
      var rAng2 = Math.PI - (rk / 20) * Math.PI;
      ribShape.lineTo(Math.cos(rAng2) * 1.64, 2.38 + Math.sin(rAng2) * 0.32);
    }
    ribShape.closePath();
    var ribGeo = normalizeArchitecturalUVs(new THREE.ExtrudeGeometry(ribShape, { depth: 0.065, bevelEnabled: false }));
    for (var rb = 0; rb < 7; rb++) {
      var ribMesh = setShadowBoth(new THREE.Mesh(ribGeo, MAT.ceilingEnamel));
      ribMesh.position.set(0, 0, -6.95 + rb * 2.0);
      car.add(ribMesh);
    }

    // 中央空調ルーバーダクト
    var acDuct = setShadowBoth(new THREE.Mesh(
      createBeveledExtrudeNorm(THREE, 0.44, 0.045, 12.4, 0.014, 0.006),
      MAT.ceilingEnamel
    ));
    acDuct.position.set(0, 2.71, -1.0);
    car.add(acDuct);

    // 車内天井灯3基（z = 2.2, -1.0, -4.2, y = 2.66m：真鍮枠＋乳白アクリルカバー＋減衰点光源）
    var lampPositionsZ = [2.2, -1.0, -4.2];
    for (var li = 0; li < lampPositionsZ.length; li++) {
      var lz = lampPositionsZ[li];
      var fixtureGroup = new THREE.Group();
      fixtureGroup.position.set(0, 2.66, lz);

      var brassBezel = new THREE.Mesh(
        createBeveledExtrudeNorm(THREE, 0.18, 0.036, 0.88, 0.03, 0.006),
        MAT.metalBrass
      );
      var acrylicDiffuser = new THREE.Mesh(
        createBeveledExtrudeNorm(THREE, 0.14, 0.048, 0.82, 0.035, 0.010),
        MAT.ceilingLampAcrylic
      );
      acrylicDiffuser.position.y = -0.022;
      fixtureGroup.add(brassBezel, acrylicDiffuser);
      car.add(fixtureGroup);

      var ptLight = new THREE.PointLight(0xffe4bc, 0.32, 5.5, 2.0);
      ptLight.position.set(0, 2.54, lz);
      car.add(ptLight);
    }

    // 3. 左右の腰壁（化粧鋼板＋ステンレス巾木）・ウォルナット窓枠・黒ゴムパッキン・二段窓横桟・ロールブラインド
    var pillarZList = [-6.8, -4.7, -2.6, -0.55, 0.65, 2.65, 4.65];
    var windowBays = [
      { z0: -6.8, z1: -4.7 },
      { z0: -4.7, z1: -2.6 },
      { z0: -2.6, z1: -0.55 },
      { z0: 0.65, z1: 2.65 },
      { z0: 2.65, z1: 4.65 }
    ];
    // 左右計10区画のうち視界に入る3箇所に引き下げ量が異なるロールブラインド（0.08m, 0.22m, 0.14m）を配置
    var blindDropsLeft = [0.0, 0.14, 0.0, 0.08, 0.0];
    var blindDropsRight = [0.0, 0.0, 0.22, 0.0, 0.0];

    for (var s = -1; s <= 1; s += 2) {
      var wx = s * 1.65;

      // ドア開口（z = -0.49 .. +0.59）で分割した腰壁（wallWainscotPanel）とステンレス巾木（高さ0.09m）
      var wallSegs = [
        { zCenter: -3.98, len: 6.96 }, // z = -7.46 .. -0.50
        { zCenter: 2.98, len: 4.76 }   // z = +0.60 .. +5.36
      ];
      for (var ws = 0; ws < wallSegs.length; ws++) {
        var seg = wallSegs[ws];
        var lowerWall = setShadowBoth(new THREE.Mesh(
          createBeveledExtrudeNorm(THREE, 0.12, 0.94, seg.len, 0.015, 0.008),
          MAT.wallWainscotPanel
        ));
        lowerWall.position.set(wx, 0.47, seg.zCenter);
        car.add(lowerWall);

        // 腰壁下端のステンレス巾木（キックプレート、高さ0.09m）
        var kickPlate = setShadowBoth(new THREE.Mesh(
          createBeveledExtrudeNorm(THREE, 0.025, 0.09, seg.len, 0.005, 0.003),
          MAT.metalStainless
        ));
        kickPlate.position.set(s * 1.582, 0.045, seg.zCenter);
        car.add(kickPlate);

        // ウォルナット窓台（横長リピート woodWalnutTrimH）
        var sill = setShadowBoth(new THREE.Mesh(
          createBeveledExtrudeNorm(THREE, 0.16, 0.068, seg.len, 0.016, 0.008),
          MAT.woodWalnutTrimH
        ));
        sill.position.set(s * 1.59, 0.95, seg.zCenter);
        car.add(sill);
      }

      // 窓上のウォルナット鴨居モール＆上幕板（全長 12.8m、castShadow = true で上部からの太陽光を完全遮光）
      var headerTrim = setShadowBoth(new THREE.Mesh(
        createBeveledExtrudeNorm(THREE, 0.15, 0.14, 12.8, 0.018, 0.008),
        MAT.woodWalnutTrimH
      ));
      headerTrim.position.set(s * 1.59, 2.02, -1.0);
      car.add(headerTrim);

      var upperWall = setShadowBoth(new THREE.Mesh(
        createBeveledExtrudeNorm(THREE, 0.13, 0.38, 12.8, 0.015, 0.008),
        MAT.wallWainscotPanel
      ));
      upperWall.position.set(wx, 2.26, -1.0);
      car.add(upperWall);

      // 窓柱（縦木目 woodWalnutTrimV、全て castShadow / receiveShadow 有効）
      for (var p = 0; p < pillarZList.length; p++) {
        var isDoorFrame = (p === 3 || p === 4);
        var pHeight = isDoorFrame ? 1.98 : 1.08;
        var pY = isDoorFrame ? 0.99 : 1.48;
        var pillar = setShadowBoth(new THREE.Mesh(
          createBeveledExtrudeNorm(THREE, 0.14, pHeight, 0.18, 0.018, 0.010),
          MAT.woodWalnutTrimV
        ));
        pillar.position.set(s * 1.60, pY, pillarZList[p]);
        car.add(pillar);
      }

      // 各窓開口の黒ゴムサッシパッキン枠・上段二段窓横桟（y = 1.74m）・ロールブラインド
      for (var wb = 0; wb < windowBays.length; wb++) {
        var bay = windowBays[wb];
        var bayZ = (bay.z0 + bay.z1) * 0.5;
        var baySpan = (bay.z1 - bay.z0) - 0.18;
        var gx = s * 1.605;

        // 上下黒ゴムパッキン
        var gTop = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.024, baySpan), MAT.rubberGasket);
        gTop.position.set(gx, 1.94, bayZ);
        var gBot = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.024, baySpan), MAT.rubberGasket);
        gBot.position.set(gx, 0.995, bayZ);
        // 左右黒ゴムパッキン
        var gLeft = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.96, 0.024), MAT.rubberGasket);
        gLeft.position.set(gx, 1.47, bay.z0 + 0.10);
        var gRight = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.96, 0.024), MAT.rubberGasket);
        gRight.position.set(gx, 1.47, bay.z1 - 0.10);

        // 上段横桟（y = 1.74m の二段窓アルミ＆黒ゴムサッシバー）
        var transomBar = setShadowBoth(new THREE.Mesh(
          createBeveledExtrudeNorm(THREE, 0.032, 0.028, baySpan, 0.005, 0.002),
          MAT.metalStainless
        ));
        transomBar.position.set(s * 1.60, 1.74, bayZ);

        car.add(gTop, gBot, gLeft, gRight, transomBar);

        // 引き下げ量の異なる織り布ロールブラインド
        var drop = s < 0 ? blindDropsLeft[wb] : blindDropsRight[wb];
        if (drop > 0.01) {
          var blindSheet = setShadowBoth(new THREE.Mesh(
            new THREE.BoxGeometry(0.012, drop, baySpan - 0.02),
            MAT.rollBlindFabric
          ));
          blindSheet.position.set(s * 1.565, 1.94 - drop * 0.5, bayZ);

          var blindBottomBar = setShadowBoth(new THREE.Mesh(
            new THREE.BoxGeometry(0.020, 0.018, baySpan - 0.01),
            MAT.metalStainless
          ));
          blindBottomBar.position.set(s * 1.565, 1.94 - drop, bayZ);

          var pullRing = new THREE.Mesh(new THREE.TorusGeometry(0.013, 0.003, 8, 16), MAT.metalBrass);
          pullRing.rotation.y = Math.PI * 0.5;
          pullRing.position.set(s * 1.562, 1.94 - drop - 0.016, bayZ);

          car.add(blindSheet, blindBottomBar, pullRing);
        }
      }

      // 透明環境反射ガラス面
      var glassPaneA = new THREE.Mesh(new THREE.PlaneGeometry(6.15, 0.98), MAT.windowGlass);
      glassPaneA.position.set(s * 1.62, 1.47, -3.68);
      glassPaneA.rotation.y = s < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      var glassPaneB = new THREE.Mesh(new THREE.PlaneGeometry(3.95, 0.98), MAT.windowGlass);
      glassPaneB.position.set(s * 1.62, 1.47, 2.65);
      glassPaneB.rotation.y = s < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      car.add(glassPaneA, glassPaneB);
    }

    // 4. 両開きスライドドア（金属扉本体 castShadow / receiveShadow 有効＋ゴム戸当たり＋窓ガラス）
    game.slidingDoors = [];
    for (var ds = -1; ds <= 1; ds += 2) {
      for (var leaf = -1; leaf <= 1; leaf += 2) {
        var doorGroup = new THREE.Group();
        // 下半ステンレスパネル＋左右縦框（本物の窓開口を持つ立体構造）
        var doorLower = setShadowBoth(new THREE.Mesh(
          createBeveledExtrudeNorm(THREE, 0.068, 1.04, 0.54, 0.014, 0.007),
          MAT.metalStainless
        ));
        doorLower.position.y = 0.52;

        var doorTopRail = setShadowBoth(new THREE.Mesh(
          createBeveledExtrudeNorm(THREE, 0.068, 0.24, 0.54, 0.012, 0.006),
          MAT.metalStainless
        ));
        doorTopRail.position.y = 1.85;

        for (var st = -1; st <= 1; st += 2) {
          var stile = setShadowBoth(new THREE.Mesh(
            createBeveledExtrudeNorm(THREE, 0.068, 0.72, 0.095, 0.010, 0.005),
            MAT.metalStainless
          ));
          stile.position.set(0, 1.39, st * 0.22);
          doorGroup.add(stile);
        }

        // ドア窓周囲の黒ゴムHゴム枠＋反射ガラス
        var doorWindowFrame = new THREE.Mesh(
          createBeveledExtrudeNorm(THREE, 0.074, 0.03, 0.35, 0.008, 0.003),
          MAT.rubberGasket
        );
        doorWindowFrame.position.y = 1.05;
        var doorWindowTop = doorWindowFrame.clone();
        doorWindowTop.position.y = 1.72;

        var doorGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.35, 0.66), MAT.windowGlass);
        doorGlass.position.set(0, 1.39, 0);
        doorGlass.rotation.y = ds < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;

        // 戸当たり黒ゴムエッジ
        var centerRubber = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.96, 0.022), MAT.rubberGasket);
        centerRubber.position.set(0, 0.98, -leaf * 0.268);

        doorGroup.add(doorLower, doorTopRail, doorWindowFrame, doorWindowTop, doorGlass, centerRubber);
        var baseZ = 0.05 + leaf * 0.275;
        doorGroup.position.set(ds * 1.61, 0, baseZ);
        car.add(doorGroup);
        doorGroup.userData.dynamicArch = true;
        game.slidingDoors.push({ mesh: doorGroup, baseZ: baseZ, dir: leaf });
      }
    }

    // 5. 奥の貫通妻壁（z = -7.1m：化粧パネル壁＋ウォルナット額縁モール＋窓付きステンレス貫通扉＋連結幌＆次車両シルエット）
    var endWallL = setShadowBoth(new THREE.Mesh(
      createBeveledExtrudeNorm(THREE, 1.12, 2.46, 0.14, 0.02, 0.01),
      MAT.wallWainscotPanel
    ));
    endWallL.position.set(-1.12, 1.23, -7.1);
    var endWallR = setShadowBoth(new THREE.Mesh(
      createBeveledExtrudeNorm(THREE, 1.12, 2.46, 0.14, 0.02, 0.01),
      MAT.wallWainscotPanel
    ));
    endWallR.position.set(1.12, 1.23, -7.1);
    var endHeader = setShadowBoth(new THREE.Mesh(
      createBeveledExtrudeNorm(THREE, 1.30, 0.62, 0.14, 0.02, 0.01),
      MAT.wallWainscotPanel
    ));
    endHeader.position.set(0, 2.38, -7.1);
    car.add(endWallL, endWallR, endHeader);

    // 貫通口を囲むウォルナット額縁モール
    for (var em = -1; em <= 1; em += 2) {
      var jambTrim = setShadowBoth(new THREE.Mesh(
        createBeveledExtrudeNorm(THREE, 0.075, 2.08, 0.17, 0.012, 0.006),
        MAT.woodWalnutTrimV
      ));
      jambTrim.position.set(em * 0.56, 1.04, -7.1);
      car.add(jambTrim);
    }
    var lintelTrim = setShadowBoth(new THREE.Mesh(
      createBeveledExtrudeNorm(THREE, 1.20, 0.08, 0.17, 0.012, 0.006),
      MAT.woodWalnutTrimH
    ));
    lintelTrim.position.set(0, 2.07, -7.1);
    car.add(lintelTrim);

    // 本物の窓開口（0.44m × 0.64m）が開いたステンレス貫通扉
    var vDoorLower = setShadowBoth(new THREE.Mesh(
      createBeveledExtrudeNorm(THREE, 1.04, 1.12, 0.07, 0.012, 0.006),
      MAT.metalStainless
    ));
    vDoorLower.position.set(0, 0.56, -7.12);
    var vDoorUpper = setShadowBoth(new THREE.Mesh(
      createBeveledExtrudeNorm(THREE, 1.04, 0.28, 0.07, 0.012, 0.006),
      MAT.metalStainless
    ));
    vDoorUpper.position.set(0, 1.90, -7.12);
    for (var vs = -1; vs <= 1; vs += 2) {
      var vStile = setShadowBoth(new THREE.Mesh(
        createBeveledExtrudeNorm(THREE, 0.30, 0.66, 0.07, 0.010, 0.005),
        MAT.metalStainless
      ));
      vStile.position.set(vs * 0.37, 1.44, -7.12);
      car.add(vStile);
    }
    var vWindowRubber = new THREE.Mesh(
      createBeveledExtrudeNorm(THREE, 0.04, 0.66, 0.085, 0.006, 0.002),
      MAT.rubberGasket
    );
    vWindowRubber.position.set(-0.22, 1.44, -7.12);
    var vWindowRubberR = vWindowRubber.clone();
    vWindowRubberR.position.x = 0.22;
    var vGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.64), MAT.windowGlass);
    vGlass.position.set(0, 1.44, -7.11);
    car.add(vDoorLower, vDoorUpper, vWindowRubber, vWindowRubberR, vGlass);

    // 貫通扉の奥（z = -7.25 〜 -10.2m）：暗い連結幌（蛇腹アーチ3段 #1c1e22）＋次車両の薄暗い車内シルエット
    var gangwayGroup = new THREE.Group();
    for (var gw = 0; gw < 3; gw++) {
      var bellowArch = new THREE.Mesh(
        new THREE.TorusGeometry(0.66, 0.085, 10, 22, Math.PI),
        MAT.rubberGasket
      );
      bellowArch.position.set(0, 1.42, -7.28 - gw * 0.18);
      var bellowWallL = new THREE.Mesh(new THREE.BoxGeometry(0.15, 1.45, 0.15), MAT.rubberGasket);
      bellowWallL.position.set(-0.66, 0.72, -7.28 - gw * 0.18);
      var bellowWallR = bellowWallL.clone();
      bellowWallR.position.x = 0.66;
      gangwayGroup.add(bellowArch, bellowWallL, bellowWallR);
    }

    // 次車両の薄暗い車内ボックスシルエット＋窓明かり2つ＋揺れるつり革シルエット4本
    var nextCarShell = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 2.35, 2.8),
      new THREE.MeshStandardMaterial({ color: 0x1e2024, roughness: 0.9, side: THREE.BackSide })
    );
    nextCarShell.position.set(0, 1.18, -9.2);
    gangwayGroup.add(nextCarShell);

    var nextCarWindowMat = new THREE.MeshBasicMaterial({ color: 0xd99b5e, transparent: true, opacity: 0.42 });
    for (var ncw = -1; ncw <= 1; ncw += 2) {
      var ncWin = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.62), nextCarWindowMat);
      ncWin.position.set(ncw * 1.24, 1.45, -8.9);
      ncWin.rotation.y = -ncw * Math.PI * 0.5;
      gangwayGroup.add(ncWin);
    }
    var nextCarCeilingGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.18, 0.75),
      new THREE.MeshBasicMaterial({ color: 0xd6b58a })
    );
    nextCarCeilingGlow.rotation.x = Math.PI * 0.5;
    nextCarCeilingGlow.position.set(0, 2.28, -8.8);
    gangwayGroup.add(nextCarCeilingGlow);

    game.nextCarSilhouetteStraps = [];
    for (var ncs = 0; ncs < 4; ncs++) {
      var nsSide = (ncs % 2 === 0) ? -1 : 1;
      var nsGroup = new THREE.Group();
      nsGroup.position.set(nsSide * 0.36, 2.10, -8.3 - Math.floor(ncs / 2) * 0.85);
      var nsBelt = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.22, 0.01), MAT.rubberGasket);
      nsBelt.position.y = -0.11;
      var nsRing = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.010, 8, 14), MAT.rubberGasket);
      nsRing.position.y = -0.26;
      nsGroup.add(nsBelt, nsRing);
      gangwayGroup.add(nsGroup);
      nsGroup.userData.dynamicArch = true;
      game.nextCarSilhouetteStraps.push(nsGroup);
    }
    car.add(gangwayGroup);

    // 6. 分割造形ロングシート座席＋奥へ引っ込んだ暗色パンチングメタル蹴込み箱＋鋳鉄脚＋直線端AO
    var benchZones = [
      { z: -3.65, len: 5.2, modules: 10 },
      { z: 2.55, len: 3.1, modules: 6 }
    ];
    for (var bSide = -1; bSide <= 1; bSide += 2) {
      for (var bz = 0; bz < benchZones.length; bz++) {
        var zone = benchZones[bz];

        // 座面前端が x = ±1.03m（中心 ±1.31m, 幅 0.56m）
        var seatCushion = setShadowBoth(new THREE.Mesh(
          createSegmentedSeatCushionGeo(THREE, zone.modules, zone.len, 0.56, 0.145, false),
          MAT.seatMoquetteCrimson
        ));
        seatCushion.position.set(bSide * 1.31, 0.425, zone.z);

        // 背もたれクッション
        var backCushion = setShadowBoth(new THREE.Mesh(
          createSegmentedSeatCushionGeo(THREE, zone.modules, zone.len, 0.14, 0.48, true),
          MAT.seatMoquetteCrimson
        ));
        backCushion.position.set(bSide * 1.51, 0.73, zone.z);
        backCushion.rotation.z = bSide * 0.08;

        // 座面下木目フレーム幕板（控えめな前縁モール）
        var seatApron = setShadowBoth(new THREE.Mesh(
          createBeveledExtrudeNorm(THREE, 0.04, 0.045, zone.len, 0.008, 0.004),
          MAT.metalPerforatedDark
        ));
        seatApron.position.set(bSide * 1.07, 0.345, zone.z);

        // 座面前端(±1.03m)より 0.17m 奥へ引っ込めた位置(中心 x = ±1.41m, 前面 ±1.20m)の暗色パンチングメタル蹴込み箱
        var heaterKickbox = setShadowBoth(new THREE.Mesh(
          createBeveledExtrudeNorm(THREE, 0.42, 0.33, zone.len * 0.96, 0.015, 0.006),
          MAT.metalPerforatedDark
        ));
        heaterKickbox.position.set(bSide * 1.41, 0.165, zone.z);

        // 鋳鉄製脚柱（片側計4本：長ベンチに2〜3本、短ベンチに2本）
        var legCount = bz === 0 ? 3 : 2;
        for (var lg = 0; lg < legCount; lg++) {
          var legZ = zone.z - zone.len * 0.36 + (lg / Math.max(1, legCount - 1)) * (zone.len * 0.72);
          var castLeg = setShadowBoth(new THREE.Mesh(
            createBeveledExtrudeNorm(THREE, 0.09, 0.35, 0.048, 0.014, 0.005),
            MAT.castIronDark
          ));
          castLeg.position.set(bSide * 1.15, 0.175, legZ);
          car.add(castLeg);
        }

        // 座面下〜壁際の直線端接地遮蔽帯（generateLinearAOTexture, 幅 0.86m, y = 0.003m）
        // u=0（濃い遮蔽 alpha 0.84）を壁・座席奥側へ、u=1（alpha 0.0）を通路側へ向ける
        var linearAOGeo = new THREE.PlaneGeometry(0.86, zone.len * 1.06);
        linearAOGeo.rotateX(-Math.PI * 0.5);
        if (bSide > 0) {
          // 右座席では +X が壁側なので Y軸180度回転して u=0 を +X 側に向ける
          linearAOGeo.rotateY(Math.PI);
        }
        var underSeatAO = new THREE.Mesh(linearAOGeo, MAT.linearAO);
        underSeatAO.position.set(bSide * 1.21, 0.0035, zone.z);

        // ウォルナット袖仕切り＆曲線スタンションポール
        var dividerZ = zone.z > 0 ? (zone.z - zone.len * 0.5) : (zone.z + zone.len * 0.5);
        var woodPartition = setShadowBoth(new THREE.Mesh(
          createBeveledExtrudeNorm(THREE, 0.53, 0.63, 0.058, 0.038, 0.012),
          MAT.woodWalnutTrimV
        ));
        woodPartition.position.set(bSide * 1.30, 0.56, dividerZ);

        var poleCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(bSide * 1.04, 0.0, dividerZ),
          new THREE.Vector3(bSide * 1.00, 1.15, dividerZ),
          new THREE.Vector3(bSide * 0.62, 2.24, dividerZ)
        ]);
        var poleMesh = setShadowBoth(new THREE.Mesh(
          new THREE.TubeGeometry(poleCurve, 26, 0.022, 16, false),
          MAT.metalStainless
        ));

        var poleFootFlange = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.055, 0.022, 16), MAT.metalStainless);
        poleFootFlange.position.set(bSide * 1.04, 0.011, dividerZ);
        var poleFootAO = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.24), MAT.contactAO);
        poleFootAO.rotation.x = -Math.PI * 0.5;
        poleFootAO.position.set(bSide * 1.04, 0.005, dividerZ);

        car.add(seatCushion, backCushion, seatApron, heaterKickbox, underSeatAO, woodPartition, poleMesh, poleFootFlange, poleFootAO);
      }

      // ドア足元の壁際AOも補完
      var doorStepAO = new THREE.PlaneGeometry(0.46, 1.25);
      doorStepAO.rotateX(-Math.PI * 0.5);
      if (bSide > 0) doorStepAO.rotateY(Math.PI);
      var doorAOMesh = new THREE.Mesh(doorStepAO, MAT.linearAO);
      doorAOMesh.position.set(bSide * 1.40, 0.003, 0.05);
      car.add(doorAOMesh);
    }

    // 7. 天井つり革パイプ2本＋天井吊りブラケット
    for (var ps = -1; ps <= 1; ps += 2) {
      var pipeGeo = new THREE.CylinderGeometry(0.021, 0.021, 12.4, 18);
      pipeGeo.rotateX(Math.PI * 0.5);
      var pipeMesh = setShadowBoth(new THREE.Mesh(pipeGeo, MAT.metalStainless));
      pipeMesh.position.set(ps * 0.56, 2.24, -1.0);
      car.add(pipeMesh);

      for (var ph = -6.0; ph <= 4.0; ph += 2.5) {
        var hanger = setShadowBoth(new THREE.Mesh(
          new THREE.CylinderGeometry(0.012, 0.014, 0.34, 10),
          MAT.metalStainless
        ));
        hanger.position.set(ps * 0.56, 2.41, ph);
        car.add(hanger);
      }
    }

    // 8. 立体荷物棚（手前太パイプ r=0.018m＋奥受けレール r=0.013m＋縦網ロッド片側16本＝計32本＋S字鋳物ブラケット片側7個＝計14個＋載せ荷物5個）
    var dummy = new THREE.Object3D();
    for (var rs = -1; rs <= 1; rs += 2) {
      var frontPipeGeo = new THREE.CylinderGeometry(0.018, 0.018, 12.2, 14);
      frontPipeGeo.rotateX(Math.PI * 0.5);
      var frontPipe = setShadowBoth(new THREE.Mesh(frontPipeGeo, MAT.metalStainless));
      frontPipe.position.set(rs * 1.13, 2.155, -1.0);

      var rearRailGeo = new THREE.CylinderGeometry(0.013, 0.013, 12.2, 12);
      rearRailGeo.rotateX(Math.PI * 0.5);
      var rearRail = setShadowBoth(new THREE.Mesh(rearRailGeo, MAT.metalStainless));
      rearRail.position.set(rs * 1.54, 2.12, -1.0);
      car.add(frontPipe, rearRail);

      // S字鋳物アルミ受金具ブラケット片側7個
      var bracketGeo = createLuggageRackBracketGeo(THREE, -rs);
      for (var bp = 0; bp < pillarZList.length; bp++) {
        var brk = setShadowBoth(new THREE.Mesh(bracketGeo, MAT.castAluminum));
        brk.position.set(rs * 1.56, 2.055, pillarZList[bp]);
        car.add(brk);
      }
    }

    // 縦網ロッド計32本（片側16本、半径0.0065m、InstancedMesh）
    var rackRodGeo = new THREE.CylinderGeometry(0.0065, 0.0065, 12.1, 8);
    rackRodGeo.rotateX(Math.PI * 0.5);
    game.rackRodInstanced = new THREE.InstancedMesh(rackRodGeo, MAT.metalStainless.clone(), 32);
    game.rackRodInstanced.castShadow = true;
    var rIdx = 0;
    for (var rs2 = -1; rs2 <= 1; rs2 += 2) {
      for (var ri2 = 0; ri2 < 16; ri2++) {
        var tRack = (ri2 + 1) / 17;
        var rodX = rs2 * (1.13 + tRack * 0.40);
        var rodY = 2.155 - tRack * 0.033;
        dummy.position.set(rodX, rodY, -1.0);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        game.rackRodInstanced.setMatrixAt(rIdx++, dummy.matrix);
      }
    }
    game.rackRodInstanced.instanceMatrix.needsUpdate = true;
    car.add(game.rackRodInstanced);

    // 棚上の5種の非対称荷物
    buildOverheadLuggageItems(THREE, MAT, car);

    // 9. 背景つり革21個（真鍮パイプクランプ＋革ベルト＋真鍮バックル＋アイボリー輪の個体差ゆらぎ）
    game.bgStrapAnchors = [];
    for (var bs = -1; bs <= 1; bs += 2) {
      for (var bi = 0; bi < 11; bi++) {
        var sz = -5.8 + bi * 0.96;
        if (bs === -1 && Math.abs(sz - 0.92) < 0.45) continue;
        var idxSeed = (bs > 0 ? 100 : 0) + bi;
        // ベルト長 ±0.018m、静止傾き ±0.035 rad の個体別微差
        var lenJitter = (hash1(idxSeed * 3.1) - 0.5) * 0.036;
        var tiltJitter = (hash1(idxSeed * 7.3) - 0.5) * 0.070;
        var yawJitter = (hash1(idxSeed * 11.7) - 0.5) * 0.24;
        game.bgStrapAnchors.push({
          x: bs * 0.56,
          y: 2.24,
          z: sz,
          phase: bi * 0.55 + (bs > 0 ? 1.2 : 0),
          lenJitter: lenJitter,
          tiltJitter: tiltJitter,
          yawJitter: yawJitter,
          colorLerp: hash1(idxSeed * 17.9)
        });
      }
    }

    var bgCount = game.bgStrapAnchors.length;
    var bgClampGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.052, 14);
    bgClampGeo.rotateX(Math.PI * 0.5);
    var bgBeltGeo = createBeveledExtrudeNorm(THREE, 0.032, 0.22, 0.012, 0.006, 0.003);
    var bgBuckleGeo = createBeveledExtrudeNorm(THREE, 0.044, 0.036, 0.022, 0.008, 0.003);
    var bgRingGeo = createRoundedTriangleRingGeometry(THREE, 0.88, 0.0135);

    // r128互換：setColorAt を使う bgStrapRingInstanced は専用マテリアルを分離し全インスタンスに色を設定する
    var bgRingInstancedMat = MAT.strapRingIvory.clone();
    game.bgStrapClampInstanced = new THREE.InstancedMesh(bgClampGeo, MAT.metalBrass.clone(), bgCount);
    game.bgStrapBeltInstanced = new THREE.InstancedMesh(bgBeltGeo, MAT.leatherStrap.clone(), bgCount);
    game.bgStrapBuckleInstanced = new THREE.InstancedMesh(bgBuckleGeo, MAT.metalBrass.clone(), bgCount);
    game.bgStrapRingInstanced = new THREE.InstancedMesh(bgRingGeo, bgRingInstancedMat, bgCount);

    game.bgStrapBeltInstanced.castShadow = true;
    game.bgStrapRingInstanced.castShadow = true;

    var colYoung = new THREE.Color(0xefe2c6);
    var colAged = new THREE.Color(0xe3d0ab);
    var tmpCol = new THREE.Color();

    for (var bIdx = 0; bIdx < bgCount; bIdx++) {
      var anc = game.bgStrapAnchors[bIdx];
      dummy.position.set(anc.x, anc.y, anc.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      game.bgStrapClampInstanced.setMatrixAt(bIdx, dummy.matrix);

      tmpCol.copy(colYoung).lerp(colAged, anc.colorLerp);
      game.bgStrapRingInstanced.setColorAt(bIdx, tmpCol);
    }
    game.bgStrapClampInstanced.instanceMatrix.needsUpdate = true;
    if (game.bgStrapRingInstanced.instanceColor) {
      game.bgStrapRingInstanced.instanceColor.needsUpdate = true;
    }

    car.add(
      game.bgStrapClampInstanced,
      game.bgStrapBeltInstanced,
      game.bgStrapBuckleInstanced,
      game.bgStrapRingInstanced
    );

    // 静的車内建築メッシュをマテリアル＆シャドウ属性ごとに一括マージし、ドローコール数を約1/12に削減
    car.updateMatrixWorld(true);
    var carInv = new THREE.Matrix4().copy(car.matrixWorld).invert();
    var staticMeshes = [];
    function collectStatic(node) {
      if (node.userData && node.userData.dynamicArch) return;
      if (node.isLight || node.isPoints || node.isInstancedMesh) return;
      if (node.isMesh && node.geometry && node.material && !Array.isArray(node.material)) {
        staticMeshes.push(node);
      }
      if (node.children) {
        for (var c = 0; c < node.children.length; c++) collectStatic(node.children[c]);
      }
    }
    collectStatic(car);

    var buckets = {};
    var relMat = new THREE.Matrix4();
    for (var sm = 0; sm < staticMeshes.length; sm++) {
      var m = staticMeshes[sm];
      var key = m.material.uuid + '|' + (m.castShadow ? '1' : '0') + '|' + (m.receiveShadow ? '1' : '0');
      if (!buckets[key]) {
        buckets[key] = { material: m.material, cast: m.castShadow, receive: m.receiveShadow, geos: [] };
      }
      var gClone = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      relMat.multiplyMatrices(carInv, m.matrixWorld);
      gClone.applyMatrix4(relMat);
      buckets[key].geos.push(gClone);
      if (m.parent) m.parent.remove(m);
    }

    var bKeys = Object.keys(buckets);
    for (var bk = 0; bk < bKeys.length; bk++) {
      var bObj = buckets[bKeys[bk]];
      if (bObj.geos.length === 0) continue;
      var mergedGeo = bObj.geos.length === 1 ? bObj.geos[0] : mergeBufferGeometries(THREE, bObj.geos, false);
      var batchedMesh = new THREE.Mesh(mergedGeo, bObj.material);
      batchedMesh.castShadow = bObj.cast;
      batchedMesh.receiveShadow = bObj.receive;
      car.add(batchedMesh);
    }
  }

  // ===========================================================================
  // 3.6 車窓外の地形・掘り込み河道・3樹種多房樹木・架線柱・対岸家並み・2層遠山の構築
  // ===========================================================================

  /**
   * 球の木を完全廃止：頂点法線方向に3Dノイズ変位(±22%)＋下部0.42×自己遮蔽頂点カラーAOを持つ多房クラスタ樹冠＆分岐幹を生成
   */
  function createTreeSpeciesGeometries(THREE, speciesType) {
    var trunkParts = [];
    var clusterParts = [];

    function makeBranchTube(pts, r0, r1) {
      var curve = new THREE.CatmullRomCurve3(pts);
      var geo = new THREE.TubeGeometry(curve, 10, r0, 8, false);
      var pos = geo.attributes.position;
      for (var i = 0; i < pos.count; i++) {
        var ring = Math.floor(i / 9);
        var t = clamp(ring / 10, 0, 1);
        var c = curve.getPointAt(t);
        var sc = 1.0 - (1.0 - r1 / r0) * t;
        pos.setXYZ(i, c.x + (pos.getX(i) - c.x) * sc, c.y + (pos.getY(i) - c.y) * sc, c.z + (pos.getZ(i) - c.z) * sc);
      }
      geo.computeVertexNormals();
      return geo;
    }

    function makeOrganicFoliageCluster(cx, cy, cz, rx, ry, rz, seed, coneFactor) {
      var geo = new THREE.IcosahedronGeometry(1.0, 1);
      var pos = geo.attributes.position;
      var colArr = new Float32Array(pos.count * 3);

      for (var i = 0; i < pos.count; i++) {
        var vx = pos.getX(i);
        var vy = pos.getY(i);
        var vz = pos.getZ(i);
        var n1 = noise3D(vx * 2.1 + seed, vy * 2.1 + seed * 0.7, vz * 2.1);
        var n2 = noise3D(vx * 4.4 - seed, vy * 4.4, vz * 4.4 + seed * 1.3);
        var disp = 1.0 + ((n1 * 0.68 + n2 * 0.32) - 0.5) * 0.44; // ±22% 不規則法線変位

        var px = vx * disp * rx;
        var py = vy * disp * ry;
        var pz = vz * disp * rz;

        if (coneFactor) {
          // 針葉樹用の不規則円錐テーパーと枝先の垂れ
          var ht = clamp((vy + 1.0) * 0.5, 0, 1);
          var coneTaper = 1.25 - 0.92 * Math.pow(ht, 0.85);
          px *= coneTaper;
          pz *= coneTaper;
          if (vy < 0) py *= 0.62;
        } else if (vy < 0) {
          // 広葉樹の下側を少し平らに締める
          py *= 0.76;
        }

        pos.setXYZ(i, cx + px, cy + py, cz + pz);

        // 下部頂点に 0.42× の自己遮蔽暗色頂点カラーAOを焼き込み、上部に柔らかな日向明度を付与
        var aoT = clamp((vy + 0.95) / 1.9, 0, 1);
        var shade = 0.42 + 0.64 * Math.pow(aoT, 0.82) + (n2 - 0.5) * 0.10;
        colArr[i * 3] = shade;
        colArr[i * 3 + 1] = shade;
        colArr[i * 3 + 2] = shade * (0.96 + 0.04 * aoT);
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
      geo.computeVertexNormals();
      return geo;
    }

    if (speciesType === 'A') {
      // 樹種A（広葉樹ケヤキ型）：三股に枝張りした幹＋横に広がる5房の不規則樹冠
      trunkParts.push(makeBranchTube([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.02, 0.95, 0),
        new THREE.Vector3(-0.04, 1.55, 0.03)
      ], 0.19, 0.09));
      trunkParts.push(makeBranchTube([
        new THREE.Vector3(0.01, 0.92, 0),
        new THREE.Vector3(-0.42, 1.65, 0.16),
        new THREE.Vector3(-0.76, 2.15, 0.25)
      ], 0.095, 0.04));
      trunkParts.push(makeBranchTube([
        new THREE.Vector3(0.01, 0.98, 0),
        new THREE.Vector3(0.46, 1.68, -0.14),
        new THREE.Vector3(0.78, 2.20, -0.22)
      ], 0.095, 0.04));
      trunkParts.push(makeBranchTube([
        new THREE.Vector3(-0.02, 1.25, 0.02),
        new THREE.Vector3(0.10, 1.95, 0.36)
      ], 0.075, 0.035));

      clusterParts.push(makeOrganicFoliageCluster(-0.72, 2.32, 0.22, 0.84, 0.58, 0.78, 1.3, false));
      clusterParts.push(makeOrganicFoliageCluster(0.74, 2.36, -0.18, 0.86, 0.60, 0.80, 4.7, false));
      clusterParts.push(makeOrganicFoliageCluster(0.06, 2.78, 0.04, 0.98, 0.68, 0.92, 8.1, false));
      clusterParts.push(makeOrganicFoliageCluster(-0.22, 2.42, -0.54, 0.76, 0.54, 0.74, 11.5, false));
      clusterParts.push(makeOrganicFoliageCluster(0.24, 2.28, 0.56, 0.74, 0.52, 0.70, 15.2, false));
    } else if (speciesType === 'B') {
      // 樹種B（紅葉モミジ・ナラ型）：風情ある傾き二股幹＋4房の段状樹冠
      trunkParts.push(makeBranchTube([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.12, 0.85, 0.05),
        new THREE.Vector3(0.28, 1.62, 0.12),
        new THREE.Vector3(0.18, 2.22, 0.08)
      ], 0.16, 0.055));
      trunkParts.push(makeBranchTube([
        new THREE.Vector3(0.14, 0.92, 0.06),
        new THREE.Vector3(-0.36, 1.48, -0.15),
        new THREE.Vector3(-0.62, 1.82, -0.24)
      ], 0.085, 0.035));
      trunkParts.push(makeBranchTube([
        new THREE.Vector3(0.24, 1.42, 0.10),
        new THREE.Vector3(0.66, 1.88, 0.22)
      ], 0.070, 0.032));

      clusterParts.push(makeOrganicFoliageCluster(-0.58, 1.92, -0.22, 0.78, 0.44, 0.72, 21.4, false));
      clusterParts.push(makeOrganicFoliageCluster(0.68, 1.98, 0.20, 0.74, 0.42, 0.68, 25.8, false));
      clusterParts.push(makeOrganicFoliageCluster(0.14, 2.48, 0.08, 0.86, 0.52, 0.80, 29.1, false));
      clusterParts.push(makeOrganicFoliageCluster(-0.08, 2.15, 0.48, 0.66, 0.40, 0.62, 33.6, false));
    } else {
      // 樹種C（針葉樹スギ・マツ型）：真っ直ぐな幹＋4段の不規則円錐枝葉クラスタ
      trunkParts.push(makeBranchTube([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, 1.6, 0),
        new THREE.Vector3(0.01, 3.2, 0)
      ], 0.16, 0.035));

      clusterParts.push(makeOrganicFoliageCluster(0.0, 1.35, 0.0, 0.92, 0.62, 0.90, 41.2, true));
      clusterParts.push(makeOrganicFoliageCluster(0.02, 2.02, -0.02, 0.76, 0.58, 0.74, 46.5, true));
      clusterParts.push(makeOrganicFoliageCluster(-0.02, 2.64, 0.02, 0.58, 0.54, 0.56, 51.9, true));
      clusterParts.push(makeOrganicFoliageCluster(0.0, 3.18, 0.0, 0.38, 0.52, 0.38, 57.3, true));
    }

    return {
      trunkGeo: mergeBufferGeometries(THREE, trunkParts, false),
      canopyGeo: mergeBufferGeometries(THREE, clusterParts, true)
    };
  }

  /**
   * 川岸土手沿いのススキ・低木ブッシュ群ジオメトリ（逆光を拾う不規則草房クラスタ）
   */
  function createRiverbankBushGeometry(THREE) {
    var parts = [];
    for (var b = 0; b < 5; b++) {
      var ang = (b / 5) * Math.PI * 2 + 0.3;
      var g = new THREE.ConeGeometry(0.18, 0.78, 6, 3);
      var pos = g.attributes.position;
      var col = new Float32Array(pos.count * 3);
      for (var i = 0; i < pos.count; i++) {
        var x = pos.getX(i);
        var y = pos.getY(i) + 0.39;
        var z = pos.getZ(i);
        var bend = Math.pow(clamp(y / 0.78, 0, 1), 1.8) * 0.28;
        pos.setXYZ(i, x + Math.cos(ang) * (0.08 + bend), y, z + Math.sin(ang) * (0.08 + bend));
        var t = clamp(y / 0.78, 0, 1);
        var c = 0.45 + 0.65 * t;
        col[i * 3] = c * 1.06;
        col[i * 3 + 1] = c * 0.98;
        col[i * 3 + 2] = c * 0.76;
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.computeVertexNormals();
      parts.push(g);
    }
    return mergeBufferGeometries(THREE, parts, true);
  }

  /**
   * 鉄道実在感を決定づけるトラス鉄骨架線柱＋腕金ビーム＋碍子ジオメトリ
   */
  function createCatenaryPoleGeometry(THREE) {
    var parts = [];
    function boxPart(w, h, d, x, y, z, rz) {
      var g = new THREE.BoxGeometry(w, h, d);
      if (rz) g.rotateZ(rz);
      g.translate(x, y, z);
      parts.push(g);
    }
    // トラス主柱2本（x = -2.35m 基準のローカル座標）
    boxPart(0.07, 4.9, 0.09, -0.09, 1.75, 0, 0);
    boxPart(0.07, 4.9, 0.09, 0.09, 1.75, 0, 0);
    // トラス斜材ラチス
    for (var lv = 0; lv < 7; lv++) {
      var ly = -0.35 + lv * 0.65;
      boxPart(0.22, 0.035, 0.04, 0, ly, 0, (lv % 2 === 0) ? 0.58 : -0.58);
    }
    // コンクリート基礎根巻き
    boxPart(0.32, 0.45, 0.32, 0, -0.58, 0, 0);
    // 線路中央へ張り出す腕金カンチレバービーム＆斜めステー
    boxPart(2.65, 0.065, 0.065, 1.32, 3.88, 0, 0);
    boxPart(2.55, 0.040, 0.040, 1.24, 3.56, 0, 0.14);
    // 懸垂碍子
    var ins = new THREE.CylinderGeometry(0.045, 0.045, 0.24, 10);
    ins.translate(2.35, 3.44, 0);
    parts.push(ins);

    return mergeBufferGeometries(THREE, parts, false);
  }

  /**
   * 遠景稜線シルエット（64分割の不規則尾根＋頂点カラー夕霞リム）を生成
   */
  function createMountainRidgeMesh(THREE, xPos, lengthZ, minH, maxH, baseHex, rimHex, seed) {
    var segs = 64;
    var shape = new THREE.Shape();
    var halfZ = lengthZ * 0.5;
    shape.moveTo(-halfZ, -2.5);

    for (var i = 0; i <= segs; i++) {
      var t = i / segs;
      var pz = -halfZ + t * lengthZ;
      // 周期境界でシームレスに繋がる複合サイン山岳波形
      var a = t * Math.PI * 2.0;
      var wave = 0.50
        + 0.24 * Math.sin(a * 2.0 + seed)
        + 0.16 * Math.cos(a * 5.0 - seed * 1.7)
        + 0.09 * Math.sin(a * 11.0 + seed * 2.3)
        + 0.05 * Math.cos(a * 19.0 + seed * 3.1);
      var h = minH + clamp(wave, 0.05, 1.0) * (maxH - minH);
      shape.lineTo(pz, h);
    }
    shape.lineTo(halfZ, -2.5);
    shape.closePath();

    var geo = new THREE.ShapeGeometry(shape, 1);
    // XY平面のShape(x=pz, y=height) を YZ平面(x=xPos)へ回転配置
    geo.rotateY(xPos < 0 ? Math.PI * 0.5 : -Math.PI * 0.5);

    var pos = geo.attributes.position;
    var colArr = new Float32Array(pos.count * 3);
    var cBase = new THREE.Color(baseHex);
    var cRim = new THREE.Color(rimHex);
    var cTmp = new THREE.Color();

    for (var k = 0; k < pos.count; k++) {
      var py = pos.getY(k);
      var ht = clamp((py - minH * 0.4) / Math.max(1.0, maxH - minH * 0.4), 0, 1);
      var rimMix = Math.pow(ht, 2.2);
      cTmp.copy(cBase).lerp(cRim, rimMix);
      colArr[k * 3] = cTmp.r;
      colArr[k * 3 + 1] = cTmp.g;
      colArr[k * 3 + 2] = cTmp.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));

    var mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      fog: true
    });
    var mesh = new THREE.Mesh(geo, mat);
    mesh.position.x = xPos;
    return mesh;
  }

  /**
   * 横断地形高さ関数 y(x)：台形バラスト道床 → 草土手斜面 → 掘り込まれた河道(y=-2.35m) → 対岸段丘斜面
   */
  function evaluateTerrainCrossSectionY(x) {
    if (x >= -1.7 && x <= 1.7) {
      return -0.62; // 線路下の台形バラスト道床頂面
    }
    if (x > 1.7 && x < 2.4) {
      var tr = (x - 1.7) / 0.7;
      return -0.62 + (-0.82 - (-0.62)) * tr;
    }
    if (x >= 2.4) {
      // 右側側溝〜石積み土手〜緩やかな里山段丘
      var rt = clamp((x - 2.4) / 42.0, 0, 1);
      return -0.82 + rt * 1.65;
    }
    if (x < -1.7 && x >= -2.2) {
      var tl = (-1.7 - x) / 0.5;
      return -0.62 + (-0.75 - (-0.62)) * tl;
    }
    if (x < -2.2 && x >= -6.2) {
      // 左側の草土手斜面（y = -0.75m -> -1.85m へ下降）
      var bt = (-2.2 - x) / 4.0;
      var s = bt * bt * (3 - 2 * bt);
      return -0.75 + (-1.85 - (-0.75)) * s;
    }
    if (x < -6.2 && x >= -22.5) {
      // 実際に掘り込まれた河道（川底 y = -2.35m、両岸際で滑らかに立ち上がる）
      var rNorm = (-6.2 - x) / 16.3; // 0..1 across river
      var channelProfile = Math.sin(clamp(rNorm, 0, 1) * Math.PI);
      return -1.48 - 0.87 * Math.pow(channelProfile, 0.55);
    }
    // 対岸の段丘斜面（x = -22.5 -> -60m で y = -1.85m -> +1.85m へ上昇）
    var ft = clamp((-22.5 - x) / 37.5, 0, 1);
    var fs = Math.pow(ft, 0.72);
    return -1.52 + (1.85 - (-1.52)) * fs;
  }

  /**
   * 車窓外3層空間（前景ダスト粒・中景掘り込み河道＆3樹種樹木＆架線柱・背景家並み＆鉄橋＆2層遠山）の構築
   */
  function buildExteriorLandscape(THREE, MAT, TEX, game) {
    game.exteriorGroup = new THREE.Group();
    game.scene.add(game.exteriorGroup);

    var dummy = new THREE.Object3D();

    // =========================================================================
    // 前景層：左窓から差し込む斜めの日差し領域内だけに漂う光の微粒子（THREE.Points 36個）
    // =========================================================================
    var dustCount = 36;
    var dustPos = new Float32Array(dustCount * 3);
    game.dustMoteSeeds = [];
    for (var dm = 0; dm < dustCount; dm++) {
      var bx = -1.38 + hash1(dm * 3.7) * 1.85;
      var by = 0.36 + hash1(dm * 7.1) * 1.56;
      var bz = -3.8 + hash1(dm * 11.3) * 6.6;
      dustPos[dm * 3] = bx;
      dustPos[dm * 3 + 1] = by;
      dustPos[dm * 3 + 2] = bz;
      game.dustMoteSeeds.push({ x: bx, y: by, z: bz, phase: hash1(dm * 19.1) * Math.PI * 2 });
    }
    var dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    var dustMat = new THREE.PointsMaterial({
      size: 0.032,
      map: TEX.dustMote,
      color: 0xffe2ad,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    game.sunbeamDustPoints = new THREE.Points(dustGeo, dustMat);
    game.carriageGroup.add(game.sunbeamDustPoints);

    // =========================================================================
    // 中景層（実速度 12.5 * trainSpeed スクロール）
    // =========================================================================

    // 1. 立体横断地形 PlaneGeometry(120, 150, 56, 32) の頂点Y変位＋川底・バラスト頂点カラー
    var terrainGeo = new THREE.PlaneGeometry(120, 156, 60, 32);
    terrainGeo.rotateX(-Math.PI * 0.5);
    var tPos = terrainGeo.attributes.position;
    var tCol = new Float32Array(tPos.count * 3);

    for (var ti = 0; ti < tPos.count; ti++) {
      var tx = tPos.getX(ti);
      var tz = tPos.getZ(ti);
      var baseY = evaluateTerrainCrossSectionY(tx);

      // 岸辺・対岸に穏やかな周期起伏を付与
      var zWave = Math.sin((tz / 156.0) * Math.PI * 6.0) * 0.06;
      if (Math.abs(tx) > 2.4) baseY += zWave;
      tPos.setY(ti, baseY);

      // 領域別頂点カラー（バラスト砕石・草土手・暗緑褐色川底・対岸里山）
      var cr = 1.0, cg = 1.0, cb = 1.0;
      if (Math.abs(tx) <= 2.1) {
        // 砕石バラスト道床色
        cr = 0.72; cg = 0.68; cb = 0.64;
      } else if (tx < -5.9 && tx > -22.8) {
        // 掘り込まれた河道の暗緑褐色川底
        var depthT = clamp((-1.42 - baseY) / 0.95, 0, 1);
        cr = 0.58 - 0.36 * depthT;
        cg = 0.64 - 0.34 * depthT;
        cb = 0.52 - 0.30 * depthT;
      } else if (tx <= -22.8) {
        cr = 0.90; cg = 0.94; cb = 0.86;
      }
      tCol[ti * 3] = cr;
      tCol[ti * 3 + 1] = cg;
      tCol[ti * 3 + 2] = cb;
    }
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(tCol, 3));
    terrainGeo.computeVertexNormals();

    var terrainMesh = new THREE.Mesh(terrainGeo, MAT.exteriorTerrain);
    terrainMesh.position.set(0, 0, -14);
    terrainMesh.receiveShadow = true;
    game.exteriorGroup.add(terrainMesh);

    // 線路中央の砕石バラスト道床ディテール帯
    var ballastStrip = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 156, 4, 24), MAT.ballastBed);
    ballastStrip.rotation.x = -Math.PI * 0.5;
    ballastStrip.position.set(0, -0.612, -14);
    ballastStrip.receiveShadow = true;
    game.exteriorGroup.add(ballastStrip);

    // 2. 掘り込まれた河道内の水面（y = -1.42m, 24×48分割, MeshPhysicalMaterial 2層波法線スクロール）
    var riverGeo = new THREE.PlaneGeometry(16.8, 156, 24, 48);
    riverGeo.rotateX(-Math.PI * 0.5);
    game.riverMesh = new THREE.Mesh(riverGeo, MAT.waterRiver);
    game.riverMesh.position.set(-14.35, -1.42, -14);
    game.exteriorGroup.add(game.riverMesh);

    // 水際の白波エッジ帯2本（手前岸 x = -6.45m, 対岸 x = -22.15m）
    var foamMat = new THREE.MeshBasicMaterial({
      color: 0xf4ece0,
      transparent: true,
      opacity: 0.34,
      depthWrite: false
    });
    for (var fb = 0; fb < 2; fb++) {
      var fx = fb === 0 ? -6.48 : -22.12;
      var foamStrip = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 156, 2, 32), foamMat);
      foamStrip.rotation.x = -Math.PI * 0.5;
      foamStrip.position.set(fx, -1.406, -14);
      game.exteriorGroup.add(foamStrip);
    }

    // 浅瀬の小石州（中州メッシュ6個、スクロール連動）
    var shoalGeo = new THREE.ConeGeometry(1.45, 0.26, 12, 1);
    shoalGeo.scale(0.62, 1.0, 2.35);
    game.shoalInstanced = new THREE.InstancedMesh(shoalGeo, MAT.ballastBed.clone(), 6);
    game.shoalTransformList = [];
    for (var sh = 0; sh < 6; sh++) {
      var sx = (sh % 2 === 0) ? (-7.3 - (sh % 3) * 0.45) : (-20.9 + (sh % 3) * 0.45);
      var sz = -54 + sh * 19.2;
      var ssc = 0.85 + (sh % 3) * 0.22;
      game.shoalTransformList.push({ x: sx, z: sz, scale: ssc, rot: (sh % 2) * 0.14 - 0.07 });
    }
    game.exteriorGroup.add(game.shoalInstanced);

    // 3. 右車窓側の石積み擁壁
    var masonryWallGeo = createBeveledExtrudeNorm(THREE, 1.1, 1.55, 148, 0.08, 0.04);
    var rightRetainingWall = new THREE.Mesh(masonryWallGeo, MAT.stoneMasonry);
    rightRetainingWall.position.set(6.4, -0.02, -14);
    rightRetainingWall.receiveShadow = true;
    game.exteriorGroup.add(rightRetainingWall);

    // 4. I型／T型レール断面 ExtrudeGeometry 2本 ＋ 枕木72本 ＋ 犬釘タイプレート144個
    var railShape = new THREE.Shape();
    railShape.moveTo(-0.042, 0.0);
    railShape.lineTo(0.042, 0.0);
    railShape.lineTo(0.042, 0.014);
    railShape.lineTo(0.013, 0.022);
    railShape.lineTo(0.013, 0.068);
    railShape.lineTo(0.028, 0.074);
    railShape.lineTo(0.028, 0.098);
    railShape.lineTo(-0.028, 0.098);
    railShape.lineTo(-0.028, 0.074);
    railShape.lineTo(-0.013, 0.068);
    railShape.lineTo(-0.013, 0.022);
    railShape.lineTo(-0.042, 0.014);
    railShape.closePath();
    var railGeo = new THREE.ExtrudeGeometry(railShape, { depth: 152, bevelEnabled: false });
    railGeo.translate(0, 0, -90);

    var railL = new THREE.Mesh(railGeo, MAT.metalStainless);
    railL.position.set(-0.55, -0.58, 0);
    var railR = new THREE.Mesh(railGeo, MAT.metalStainless);
    railR.position.set(0.55, -0.58, 0);
    game.exteriorGroup.add(railL, railR);

    var sleeperCount = 72;
    var sleeperGeo = createBeveledExtrudeNorm(THREE, 2.05, 0.13, 0.23, 0.02, 0.012);
    var platePartL = new THREE.BoxGeometry(0.16, 0.022, 0.25);
    platePartL.translate(-0.55, 0.074, 0);
    var platePartR = new THREE.BoxGeometry(0.16, 0.022, 0.25);
    platePartR.translate(0.55, 0.074, 0);
    var tiePlateGeo = mergeBufferGeometries(THREE, [platePartL, platePartR], false);

    game.sleeperInstanced = new THREE.InstancedMesh(sleeperGeo, MAT.woodSleeper.clone(), sleeperCount);
    game.tiePlateInstanced = new THREE.InstancedMesh(tiePlateGeo, MAT.castIronDark.clone(), sleeperCount);
    game.sleeperBaseZ = [];
    for (var sl = 0; sl < sleeperCount; sl++) {
      var slz = -64 + sl * 1.6;
      game.sleeperBaseZ.push(slz);
      dummy.position.set(0, -0.63, slz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      game.sleeperInstanced.setMatrixAt(sl, dummy.matrix);
      game.tiePlateInstanced.setMatrixAt(sl, dummy.matrix);
    }
    game.exteriorGroup.add(game.sleeperInstanced, game.tiePlateInstanced);

    // 5. トラス鉄骨架線柱・腕金ビーム（8基、間隔 14.4m = スパン 115.2m）＋架線ワイヤー
    var catPoleGeo = createCatenaryPoleGeometry(THREE);
    game.catenaryPoleInstanced = new THREE.InstancedMesh(catPoleGeo, MAT.catenarySteel.clone(), 8);
    game.catenaryBaseZ = [];
    for (var cp = 0; cp < 8; cp++) {
      game.catenaryBaseZ.push(-58 + cp * 14.4);
    }
    game.exteriorGroup.add(game.catenaryPoleInstanced);

    var wireMat = new THREE.MeshBasicMaterial({ color: 0x2c3238 });
    var contactWireGeo = new THREE.CylinderGeometry(0.009, 0.009, 152, 6);
    contactWireGeo.rotateX(Math.PI * 0.5);
    var contactWire = new THREE.Mesh(contactWireGeo, wireMat);
    contactWire.position.set(0, 3.32, -14);
    var messengerWire = new THREE.Mesh(contactWireGeo, wireMat);
    messengerWire.position.set(0, 3.86, -14);
    game.exteriorGroup.add(contactWire, messengerWire);

    // 6. 非球体3樹種・多房クラスタ樹木（A:広葉樹ケヤキ24本, B:紅葉モミジ・ナラ18本, C:針葉樹スギ・マツ18本）
    var spAGeo = createTreeSpeciesGeometries(THREE, 'A');
    var spBGeo = createTreeSpeciesGeometries(THREE, 'B');
    var spCGeo = createTreeSpeciesGeometries(THREE, 'C');

    // r128互換：インスタンスカラーを使う各樹種樹冠にはそれぞれ独立したマテリアルインスタンスを割り当てる
    function makeFoliageInstancedMat() {
      return new THREE.MeshStandardMaterial({
        map: TEX.foliageTree.map,
        normalMap: TEX.foliageTree.normalMap,
        normalScale: new THREE.Vector2(0.95, 0.95),
        roughnessMap: TEX.foliageTree.roughnessMap,
        roughness: 0.86,
        metalness: 0.0,
        envMapIntensity: 0.38,
        vertexColors: true
      });
    }

    var treeConfigs = [
      { key: 'A', count: 24, geo: spAGeo, colors: [0x2d5e32, 0x3f7538, 0x4e823c, 0x34663a] },
      { key: 'B', count: 18, geo: spBGeo, colors: [0xd9822b, 0xc96428, 0xb84a2e, 0xe09634] },
      { key: 'C', count: 18, geo: spCGeo, colors: [0x1d3b28, 0x244530, 0x1a3424, 0x284b34] }
    ];

    game.treeSpeciesGroups = [];
    var tmpColor = new THREE.Color();
    var globalTreeIdx = 0;

    for (var tc = 0; tc < treeConfigs.length; tc++) {
      var cfg = treeConfigs[tc];
      var trunkInst = new THREE.InstancedMesh(cfg.geo.trunkGeo, MAT.woodSleeper.clone(), cfg.count);
      var canopyInst = new THREE.InstancedMesh(cfg.geo.canopyGeo, makeFoliageInstancedMat(), cfg.count);
      trunkInst.castShadow = false;
      canopyInst.castShadow = false;
      canopyInst.receiveShadow = true;

      var items = [];
      for (var ti2 = 0; ti2 < cfg.count; ti2++) {
        globalTreeIdx++;
        var isLeft = (globalTreeIdx % 3 !== 0);
        var tx2;
        if (isLeft) {
          // 川岸斜面(-3.4..-5.6m) または 対岸段丘(-23.2..-42m) に配置し、河道(-6.2..-22.5m)を避ける
          if (ti2 % 4 === 0) {
            tx2 = -3.8 - hash1(globalTreeIdx * 5.1) * 1.6;
          } else {
            tx2 = -23.4 - hash1(globalTreeIdx * 7.7) * 18.5;
          }
        } else {
          tx2 = 4.6 + hash1(globalTreeIdx * 9.3) * 12.5;
        }
        var ty2 = evaluateTerrainCrossSectionY(tx2) - 0.08;
        var tz2 = -58 + (ti2 / cfg.count) * 115.2 + (hash1(globalTreeIdx * 13.1) - 0.5) * 3.2;

        var scX = 0.76 + hash1(globalTreeIdx * 17.3) * 0.58;
        var scY = 0.78 + hash1(globalTreeIdx * 23.7) * 0.56;
        var scZ = 0.76 + hash1(globalTreeIdx * 29.1) * 0.58;
        var rotY = hash1(globalTreeIdx * 31.9) * Math.PI * 2.0;
        var tiltZ = (hash1(globalTreeIdx * 37.3) - 0.5) * 0.11;

        items.push({ x: tx2, y: ty2, z: tz2, sx: scX, sy: scY, sz: scZ, rotY: rotY, tiltZ: tiltZ });

        var cHex = cfg.colors[ti2 % cfg.colors.length];
        tmpColor.setHex(cHex);
        canopyInst.setColorAt(ti2, tmpColor);
      }
      if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;

      game.exteriorGroup.add(trunkInst, canopyInst);
      game.treeSpeciesGroups.push({ trunkInst: trunkInst, canopyInst: canopyInst, items: items });
    }

    // 7. 川岸土手沿い（x = -3.2 〜 -5.8m）のススキ・川辺低木ブッシュ群48株
    var bushCount = 48;
    var bushGeo = createRiverbankBushGeometry(THREE);
    var bushMat = makeFoliageInstancedMat();
    game.bushInstanced = new THREE.InstancedMesh(bushGeo, bushMat, bushCount);
    game.bushTransformList = [];
    var bushPalette = [0xa88e4c, 0x7c8744, 0xc29e58, 0x62783c];

    for (var bi = 0; bi < bushCount; bi++) {
      var bx2 = -3.2 - hash1(bi * 4.3 + 200) * 2.55;
      var by2 = evaluateTerrainCrossSectionY(bx2) - 0.04;
      var bz2 = -58 + (bi / bushCount) * 115.2 + (hash1(bi * 8.9) - 0.5) * 1.4;
      var bsx = 0.72 + hash1(bi * 12.1) * 0.66;
      var bsy = 0.74 + hash1(bi * 15.7) * 0.64;
      var brot = hash1(bi * 19.3) * Math.PI * 2.0;
      var btilt = (hash1(bi * 22.9) - 0.5) * 0.16;
      game.bushTransformList.push({ x: bx2, y: by2, z: bz2, sx: bsx, sy: bsy, rotY: brot, tiltZ: btilt });

      tmpColor.setHex(bushPalette[bi % bushPalette.length]);
      game.bushInstanced.setColorAt(bi, tmpColor);
    }
    if (game.bushInstanced.instanceColor) game.bushInstanced.instanceColor.needsUpdate = true;
    game.exteriorGroup.add(game.bushInstanced);

    // 8. 川岸と土手の自然岩（56個）
    var rockCount = 56;
    var rockGeo = new THREE.DodecahedronGeometry(0.36, 1);
    game.rockInstanced = new THREE.InstancedMesh(rockGeo, MAT.stoneMasonry.clone(), rockCount);
    game.rockTransformList = [];
    for (var r = 0; r < rockCount; r++) {
      var rx = (r % 3 !== 0) ? (-5.5 - (r % 4) * 0.36) : (3.4 + (r % 5) * 0.52);
      var ry = evaluateTerrainCrossSectionY(rx) + 0.06;
      var rz = -56 + r * 2.05;
      var rsc = 0.52 + ((r * 19) % 9) * 0.11;
      game.rockTransformList.push({ x: rx, y: ry, z: rz, scale: rsc, rot: r * 0.7 });
    }
    game.exteriorGroup.add(game.rockInstanced);

    // 9. 駅到着時に車窓外へ滑り込む立体駅ホーム（石積み＋木屋根柱）
    game.stationPlatformGroup = new THREE.Group();
    var platDeck = new THREE.Mesh(createBeveledExtrudeNorm(THREE, 2.5, 0.82, 15.0, 0.06, 0.03), MAT.stoneMasonry);
    platDeck.position.set(-3.35, -0.26, 0);
    platDeck.receiveShadow = true;
    game.stationPlatformGroup.add(platDeck);

    var canopyRoof = setShadowBoth(new THREE.Mesh(
      createBeveledExtrudeNorm(THREE, 2.6, 0.12, 14.2, 0.04, 0.02),
      MAT.woodWalnutTrimH
    ));
    canopyRoof.position.set(-3.35, 2.38, 0);
    canopyRoof.rotation.z = 0.08;
    game.stationPlatformGroup.add(canopyRoof);

    for (var pp = -5; pp <= 5; pp += 2.5) {
      var pPillar = setShadowBoth(new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.095, 2.4, 14), MAT.woodSleeper));
      pPillar.position.set(-3.55, 1.12, pp);
      game.stationPlatformGroup.add(pPillar);
    }
    game.stationPlatformGroup.position.set(0, 0, -48);
    game.exteriorGroup.add(game.stationPlatformGroup);

    // =========================================================================
    // 背景パララックス層（0.45× 集落・トラス鉄橋、0.16× 第1稜線、0.05× 第2遠山脈）
    // =========================================================================

    // 1. 対岸・里山の地方家屋24棟（切妻瓦屋根 #2b3038・漆喰板壁 #d8cebe・夕暮れの暖かい窓明かり #ffbe66）
    var houseCount = 24;
    var wallBox = new THREE.BoxGeometry(3.2, 2.3, 4.2);
    wallBox.translate(0, 1.15, 0);
    var roofPrism = new THREE.ConeGeometry(2.85, 1.35, 4);
    roofPrism.rotateY(Math.PI * 0.25);
    roofPrism.scale(0.92, 1.0, 1.18);
    roofPrism.translate(0, 2.95, 0);
    var winGlowA = new THREE.PlaneGeometry(0.62, 0.52);
    winGlowA.rotateY(Math.PI * 0.5);
    winGlowA.translate(1.62, 1.25, 0.85);
    var winGlowB = new THREE.PlaneGeometry(0.62, 0.52);
    winGlowB.rotateY(-Math.PI * 0.5);
    winGlowB.translate(-1.62, 1.25, -0.65);
    var houseWindowGeo = mergeBufferGeometries(THREE, [winGlowA, winGlowB], false);

    var houseWallMat = new THREE.MeshStandardMaterial({ color: 0xd8cebe, roughness: 0.88, metalness: 0.0 });
    var houseRoofMat = new THREE.MeshStandardMaterial({ color: 0x2b3038, roughness: 0.62, metalness: 0.12 });
    var houseWinMat = new THREE.MeshBasicMaterial({ color: 0xffbe66 });

    game.houseWallInstanced = new THREE.InstancedMesh(wallBox, houseWallMat, houseCount);
    game.houseRoofInstanced = new THREE.InstancedMesh(roofPrism, houseRoofMat, houseCount);
    game.houseWinInstanced = new THREE.InstancedMesh(houseWindowGeo, houseWinMat, houseCount);
    game.houseTransformList = [];

    for (var hi = 0; hi < houseCount; hi++) {
      var hLeft = (hi % 3 !== 2);
      var hx = hLeft ? (-28.5 - hash1(hi * 6.7) * 19.0) : (18.0 + hash1(hi * 9.1) * 19.0);
      var hy = evaluateTerrainCrossSectionY(hx) - 0.15;
      var hz = -80 + (hi / houseCount) * 160.0;
      var hsc = 0.78 + hash1(hi * 14.3) * 0.42;
      var hrot = (hash1(hi * 21.7) - 0.5) * 0.55;
      game.houseTransformList.push({ x: hx, y: hy, z: hz, scale: hsc, rotY: hrot });
    }
    game.exteriorGroup.add(game.houseWallInstanced, game.houseRoofInstanced, game.houseWinInstanced);

    // 2. 周期的に流れてくる対岸のワーレントラス鉄橋（石造橋脚＋赤錆緑鋼トラス桁）
    game.distantBridgeGroup = new THREE.Group();
    var bridgeTrussParts = [];
    // 上下弦材（川幅 x = -5.8 .. -24.2m を跨ぐ 19.5m スパン）
    function addTrussBox(w, h, d, x, y, z, rz) {
      var g = new THREE.BoxGeometry(w, h, d);
      if (rz) g.rotateZ(rz);
      g.translate(x, y, z);
      bridgeTrussParts.push(g);
    }
    for (var sideZ = -1.2; sideZ <= 1.2; sideZ += 2.4) {
      addTrussBox(20.0, 0.24, 0.22, -14.5, 1.05, sideZ, 0);
      addTrussBox(18.2, 0.22, 0.22, -14.5, 3.15, sideZ, 0);
      for (var dIdx = 0; dIdx < 8; dIdx++) {
        var dx = -23.0 + dIdx * 2.42;
        addTrussBox(2.9, 0.16, 0.16, dx, 2.10, sideZ, (dIdx % 2 === 0) ? 0.72 : -0.72);
      }
    }
    for (var cb2 = -22; cb2 <= -7; cb2 += 3.0) {
      addTrussBox(0.18, 0.16, 2.5, cb2, 3.15, 0, 0);
      addTrussBox(0.24, 0.20, 2.6, cb2, 1.02, 0, 0);
    }
    var bridgeSteelMat = new THREE.MeshStandardMaterial({ color: 0x3b5249, roughness: 0.58, metalness: 0.55 });
    var bridgeSteelMesh = new THREE.Mesh(mergeBufferGeometries(THREE, bridgeTrussParts, false), bridgeSteelMat);
    game.distantBridgeGroup.add(bridgeSteelMesh);

    // 石造橋脚2基
    for (var bp2 = 0; bp2 < 2; bp2++) {
      var pier = new THREE.Mesh(createBeveledExtrudeNorm(THREE, 1.1, 3.4, 3.0, 0.16, 0.06), MAT.stoneMasonry);
      pier.position.set(bp2 === 0 ? -9.5 : -19.5, -0.65, 0);
      game.distantBridgeGroup.add(pier);
    }
    game.distantBridgeBaseZ = -52.0;
    game.distantBridgeGroup.position.set(0, 0, game.distantBridgeBaseZ);
    game.exteriorGroup.add(game.distantBridgeGroup);

    // 3. 遠景の山並み2層（第1稜線 68m 速度0.16× #2a3f44 ／ 第2遠山脈 112m 速度0.05× #3e506c＋夕陽暖色リム）
    var ridgeSpan = 220;
    game.nearRidgeGroup = new THREE.Group();
    game.farMountainGroup = new THREE.Group();

    // シームレスループ用に前後2タイル連結配置
    for (var tile = -1; tile <= 0; tile++) {
      var zOff = (tile + 0.5) * ridgeSpan;
      var nrL = createMountainRidgeMesh(THREE, -68, ridgeSpan, 5.8, 15.2, 0x24383d, 0x3d5857, 1.4);
      nrL.position.z = zOff;
      var nrR = createMountainRidgeMesh(THREE, 64, ridgeSpan, 4.8, 12.8, 0x263a40, 0x3a5256, 3.9);
      nrR.position.z = zOff;
      game.nearRidgeGroup.add(nrL, nrR);

      var fmL = createMountainRidgeMesh(THREE, -112, ridgeSpan, 13.0, 28.0, 0x384963, 0xe29760, 2.7);
      fmL.position.z = zOff;
      var fmR = createMountainRidgeMesh(THREE, 106, ridgeSpan, 11.5, 23.5, 0x3a4b66, 0xc98862, 5.2);
      fmR.position.z = zOff;
      game.farMountainGroup.add(fmL, fmR);
    }
    game.exteriorGroup.add(game.nearRidgeGroup, game.farMountainGroup);

    // 初回マトリクス確定
    updateExteriorScroll(game, 0.0);
  }

  /**
   * 毎フレームの車窓外3層パララックススクロール＆背景つり革・次車両シルエット更新
   */
  function updateExteriorScroll(game, dt) {
    var THREE = game.THREE;
    var scrollSpeed = 12.5 * game.state.trainSpeed;
    game.state.worldScrollZ += scrollSpeed * dt;
    var wz = game.state.worldScrollZ;

    // 1. 前景の太陽光ダスト粒の緩やかな浮遊
    if (game.sunbeamDustPoints && game.dustMoteSeeds) {
      var dAttr = game.sunbeamDustPoints.geometry.attributes.position;
      for (var di = 0; di < game.dustMoteSeeds.length; di++) {
        var ds = game.dustMoteSeeds[di];
        var t = game.elapsed * 0.45 + ds.phase;
        dAttr.setXYZ(
          di,
          ds.x + Math.sin(t * 1.3) * 0.09,
          ds.y + Math.cos(t * 0.9) * 0.07,
          ds.z + Math.sin(t * 0.7 + 1.0) * 0.11
        );
      }
      dAttr.needsUpdate = true;
    }

    // 2. 掘り込み河道水面の異なる速度・スケールでの2層波法線UVスクロール
    if (game.TEX && game.TEX.waterRiver) {
      game.TEX.waterRiver.map.offset.y -= dt * 0.72 * game.state.trainSpeed;
      game.TEX.waterRiver.normalMap.offset.y -= dt * 0.78 * game.state.trainSpeed;
      game.TEX.waterRiver.normalMap.offset.x = Math.sin(game.elapsed * 0.35) * 0.04;
      if (game.TEX.waterWaveSecondary) {
        game.TEX.waterWaveSecondary.normalMap.offset.y -= dt * 1.18 * game.state.trainSpeed;
        game.TEX.waterWaveSecondary.normalMap.offset.x = -Math.cos(game.elapsed * 0.48) * 0.06;
      }
    }

    // 駅ホームスクロール
    if (game.stationPlatformGroup.position.z > -45) {
      game.stationPlatformGroup.position.z -= scrollSpeed * dt;
    }

    var dummy = new THREE.Object3D();
    var span = 115.2;

    function wrapZ(baseZ, scrollAmount, spanLen, centerOffset) {
      var z = ((baseZ - scrollAmount + centerOffset) % spanLen);
      if (z < 0) z += spanLen;
      return z - centerOffset;
    }

    // 枕木＆犬釘プレート
    for (var i = 0; i < game.sleeperBaseZ.length; i++) {
      var sz = wrapZ(game.sleeperBaseZ[i], wz, span, 64);
      dummy.position.set(0, -0.63, sz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      game.sleeperInstanced.setMatrixAt(i, dummy.matrix);
      game.tiePlateInstanced.setMatrixAt(i, dummy.matrix);
    }
    game.sleeperInstanced.instanceMatrix.needsUpdate = true;
    game.tiePlateInstanced.instanceMatrix.needsUpdate = true;

    // トラス架線柱8基
    for (var cp = 0; cp < game.catenaryBaseZ.length; cp++) {
      var cz = wrapZ(game.catenaryBaseZ[cp], wz, span, 58);
      dummy.position.set(-2.35, 0, cz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      game.catenaryPoleInstanced.setMatrixAt(cp, dummy.matrix);
    }
    game.catenaryPoleInstanced.instanceMatrix.needsUpdate = true;

    // 中州6個
    for (var sh = 0; sh < game.shoalTransformList.length; sh++) {
      var shoal = game.shoalTransformList[sh];
      var shz = wrapZ(shoal.z, wz, span, 58);
      dummy.position.set(shoal.x, -1.43, shz);
      dummy.rotation.set(0, shoal.rot, 0);
      dummy.scale.set(shoal.scale, 1.0, shoal.scale);
      dummy.updateMatrix();
      game.shoalInstanced.setMatrixAt(sh, dummy.matrix);
    }
    game.shoalInstanced.instanceMatrix.needsUpdate = true;

    // 3樹種多房クラスタ樹木
    for (var tg = 0; tg < game.treeSpeciesGroups.length; tg++) {
      var grp = game.treeSpeciesGroups[tg];
      for (var ti = 0; ti < grp.items.length; ti++) {
        var tr = grp.items[ti];
        var tz = wrapZ(tr.z, wz, span, 58);
        dummy.position.set(tr.x, tr.y, tz);
        dummy.rotation.set(0, tr.rotY, tr.tiltZ);
        dummy.scale.set(tr.sx, tr.sy, tr.sz);
        dummy.updateMatrix();
        grp.trunkInst.setMatrixAt(ti, dummy.matrix);
        grp.canopyInst.setMatrixAt(ti, dummy.matrix);
      }
      grp.trunkInst.instanceMatrix.needsUpdate = true;
      grp.canopyInst.instanceMatrix.needsUpdate = true;
    }

    // 川岸ススキ・低木ブッシュ群48株（風揺れ付き）
    for (var bi = 0; bi < game.bushTransformList.length; bi++) {
      var bsh = game.bushTransformList[bi];
      var bz = wrapZ(bsh.z, wz, span, 58);
      var breeze = Math.sin(game.elapsed * 2.8 + bi * 0.7) * 0.05;
      dummy.position.set(bsh.x, bsh.y, bz);
      dummy.rotation.set(breeze, bsh.rotY, bsh.tiltZ + breeze);
      dummy.scale.set(bsh.sx, bsh.sy, bsh.sx);
      dummy.updateMatrix();
      game.bushInstanced.setMatrixAt(bi, dummy.matrix);
    }
    game.bushInstanced.instanceMatrix.needsUpdate = true;

    // 川岸の岩
    for (var r = 0; r < game.rockTransformList.length; r++) {
      var rk = game.rockTransformList[r];
      var rz = wrapZ(rk.z, wz, span, 56);
      dummy.position.set(rk.x, rk.y, rz);
      dummy.rotation.set(rk.rot * 0.5, rk.rot, 0.2);
      dummy.scale.set(rk.scale * 1.3, rk.scale * 0.75, rk.scale);
      dummy.updateMatrix();
      game.rockInstanced.setMatrixAt(r, dummy.matrix);
    }
    game.rockInstanced.instanceMatrix.needsUpdate = true;

    // 背景パララックス層1：対岸の里山家屋24棟（速度 0.45×）＋トラス鉄橋（速度 0.55×）
    var houseSpan = 160.0;
    var wzHouse = wz * 0.45;
    for (var hi = 0; hi < game.houseTransformList.length; hi++) {
      var hs = game.houseTransformList[hi];
      var hz = wrapZ(hs.z, wzHouse, houseSpan, 80);
      dummy.position.set(hs.x, hs.y, hz);
      dummy.rotation.set(0, hs.rotY, 0);
      dummy.scale.set(hs.scale, hs.scale, hs.scale);
      dummy.updateMatrix();
      game.houseWallInstanced.setMatrixAt(hi, dummy.matrix);
      game.houseRoofInstanced.setMatrixAt(hi, dummy.matrix);
      game.houseWinInstanced.setMatrixAt(hi, dummy.matrix);
    }
    game.houseWallInstanced.instanceMatrix.needsUpdate = true;
    game.houseRoofInstanced.instanceMatrix.needsUpdate = true;
    game.houseWinInstanced.instanceMatrix.needsUpdate = true;

    if (game.distantBridgeGroup) {
      game.distantBridgeGroup.position.z = wrapZ(game.distantBridgeBaseZ, wz * 0.55, 190.0, 95.0);
    }

    // 背景パララックス層2＆3：第1稜線（0.16×）＆第2遠山脈（0.05×）
    var ridgeSpan = 220.0;
    if (game.nearRidgeGroup) {
      var nrOff = (wz * 0.16) % ridgeSpan;
      game.nearRidgeGroup.position.z = nrOff;
    }
    if (game.farMountainGroup) {
      var fmOff = (wz * 0.05) % ridgeSpan;
      game.farMountainGroup.position.z = fmOff;
    }

    // 背景21個のつり革の揺れ更新（個体別のベルト長・静止傾き・ヨー微差つき）
    if (game.bgStrapAnchors && game.bgStrapBeltInstanced) {
    for (var b = 0; b < game.bgStrapAnchors.length; b++) {
      var anc = game.bgStrapAnchors[b];
      var swayAngle = anc.tiltJitter + Math.sin(game.elapsed * 2.5 + anc.phase) * 0.058 * game.state.trainSpeed;
      var beltLenScale = 1.0 + anc.lenJitter * 3.5;
      var dropBelt = 0.115 * beltLenScale;
      var dropBuckle = 0.215 * beltLenScale;
      var dropRing = 0.305 * beltLenScale;

      dummy.position.set(anc.x + Math.sin(swayAngle) * dropBelt, anc.y - Math.cos(swayAngle) * dropBelt, anc.z);
      dummy.rotation.set(0, anc.yawJitter, swayAngle);
      dummy.scale.set(1, beltLenScale, 1);
      dummy.updateMatrix();
      game.bgStrapBeltInstanced.setMatrixAt(b, dummy.matrix);

      dummy.position.set(anc.x + Math.sin(swayAngle) * dropBuckle, anc.y - Math.cos(swayAngle) * dropBuckle, anc.z);
      dummy.rotation.set(0, anc.yawJitter, swayAngle * 1.06);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      game.bgStrapBuckleInstanced.setMatrixAt(b, dummy.matrix);

      dummy.position.set(anc.x + Math.sin(swayAngle) * dropRing, anc.y - Math.cos(swayAngle) * dropRing, anc.z);
      dummy.rotation.set(0, anc.yawJitter, swayAngle * 1.14);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      game.bgStrapRingInstanced.setMatrixAt(b, dummy.matrix);
    }
    game.bgStrapBeltInstanced.instanceMatrix.needsUpdate = true;
    game.bgStrapBuckleInstanced.instanceMatrix.needsUpdate = true;
    game.bgStrapRingInstanced.instanceMatrix.needsUpdate = true;
    }

    // 連結幌奥の次車両つり革シルエットの微揺れ
    if (game.nextCarSilhouetteStraps) {
      for (var ns = 0; ns < game.nextCarSilhouetteStraps.length; ns++) {
        game.nextCarSilhouetteStraps[ns].rotation.z = Math.sin(game.elapsed * 2.2 + ns * 1.3) * 0.08 * game.state.trainSpeed;
      }
    }
  }

  return {
    buildProceduralPMREM: buildProceduralPMREM,
    buildCarriageInterior: buildCarriageInterior,
    buildExteriorLandscape: buildExteriorLandscape,
    updateExteriorScroll: updateExteriorScroll,
    createBeveledExtrudeNorm: createBeveledExtrudeNorm
  };
});
