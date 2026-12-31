/**
 * environment_builder.js
 * PMREM環境マップ（IBL）・電車車内建築ディテール・走行感あふれる車窓外風景の構築モジュール
 * - 車内仕上げ：実寸メートル基準（横1.05m×縦1.0m）の化粧鋼板UV投影、背景つり革37本（0.60mピッチ相当＋乗客グリップ連携）、
 *   ドア足元の細溝ステンレス沓摺りプレート2枚、鴨居上の完全無文字カラー路線図フレーム4枚、荷物棚鞄5個の接触AOプレート
 * - 車窓地形刷新：初期カメラから左窓下1/3に広く映る河道水面(y=-0.74m, x=-5.2..-23.5m)・対岸県道アスファルト(y=-0.45m)・
 *   3段石垣段々畑と起伏丘陵(y=-0.45..+4.2m)・右窓の石積み擁壁(上端y=+1.18m)、および前後2タイル連結のシームレスZスクロール地形
 *   （近中景コリドー 1.0× ＋ 対岸・里山丘陵 0.48×）とバラスト／擁壁／県道の完全同期UVスクロール
 * - 窓際近景オプティカルフロー（1.0×）：線路脇古レール防護柵96本＋ケーブル、影を落とすトラス架線柱12基＋カテナリー弛み架線束、
 *   2灯式鉄道信号機3基、リレー機器箱6基、逆光で穂先が揺れる川岸ススキ・竹笹ブッシュ84株、木漏れ日を落とす左岸近景樹木
 * - 4種の日本沿線建築バリエーション計28棟（伝統二階民家8・平屋農家＋土蔵ペア7・錆トタン町工場6・段違い屋根住宅7、窓点灯約40%、生垣・電柱付き）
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

  function smoothstep(edge0, edge1, x) {
    var t = (x - edge0) / (edge1 - edge0);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return t * t * (3.0 - 2.0 * t);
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
   * 頂点法線の主軸に応じたボックス投影UV生成ヘルパー
   * - meterPerRepeatU / meterPerRepeatV 指定時は、[0..1]正規化ではなくワールド実寸メートル基準でUV投影し、
   *   長い腰壁でも短い妻壁・幕板でもパネル目地ピッチと凹凸スケールを完全一致させる
   */
  function normalizeArchitecturalUVs(geo, meterPerRepeatU, meterPerRepeatV) {
    geo.computeBoundingBox();
    geo.computeVertexNormals();
    var bb = geo.boundingBox;
    var dx = Math.max(1e-4, bb.max.x - bb.min.x);
    var dy = Math.max(1e-4, bb.max.y - bb.min.y);
    var dz = Math.max(1e-4, bb.max.z - bb.min.z);

    var useWorldMeters = (meterPerRepeatU !== undefined && meterPerRepeatU > 0);
    var scaleU = useWorldMeters ? meterPerRepeatU : 1.0;
    var scaleV = (meterPerRepeatV !== undefined && meterPerRepeatV > 0) ? meterPerRepeatV : scaleU;

    var pos = geo.attributes.position;
    var norm = geo.attributes.normal;
    var uvArr = new Float32Array(pos.count * 2);

    for (var i = 0; i < pos.count; i++) {
      var lx = pos.getX(i) - bb.min.x;
      var ly = pos.getY(i) - bb.min.y;
      var lz = pos.getZ(i) - bb.min.z;
      var nx = Math.abs(norm.getX(i));
      var ny = Math.abs(norm.getY(i));
      var nz = Math.abs(norm.getZ(i));

      var u, v;
      if (nx >= ny && nx >= nz) {
        u = useWorldMeters ? (lz / scaleU) : (lz / dz);
        v = useWorldMeters ? (ly / scaleV) : (ly / dy);
      } else if (ny >= nx && ny >= nz) {
        if (dz >= dx) {
          u = useWorldMeters ? (lz / scaleU) : (lz / dz);
          v = useWorldMeters ? (lx / scaleV) : (lx / dx);
        } else {
          u = useWorldMeters ? (lx / scaleU) : (lx / dx);
          v = useWorldMeters ? (lz / scaleV) : (lz / dz);
        }
      } else {
        u = useWorldMeters ? (lx / scaleU) : (lx / dx);
        v = useWorldMeters ? (ly / scaleV) : (ly / dy);
      }
      uvArr[i * 2] = u;
      uvArr[i * 2 + 1] = v;
    }
    geo.setAttribute('uv', new (geo.attributes.position.constructor)(uvArr, 2));
    return geo;
  }

  function createBeveledExtrudeNorm(THREE, w, h, depth, radius, bevel, meterU, meterV) {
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
    return normalizeArchitecturalUVs(geo, meterU, meterV);
  }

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
   * プロシージャルPMREM環境マップ（scene.environment）生成
   */
  function buildProceduralPMREM(THREE, renderer) {
    var pmremGenerator = new THREE.PMREMGenerator(renderer);
    var envScene = new THREE.Scene();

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

    var sunCardMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.35, 1.82, 1.22),
      side: THREE.DoubleSide
    });
    var sunCard = new THREE.Mesh(new THREE.PlaneGeometry(14, 7.5), sunCardMat);
    sunCard.position.set(-18, 6.2, 3.8);
    sunCard.lookAt(0, 1.2, 0);
    envScene.add(sunCard);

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
   * 1人幅ごとの座面くぼみとパイピングリブを持つロングシートクッション造形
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

      var uMod = ((z + halfL) / totalLen) * moduleCount;
      var bayPhase = uMod - Math.floor(uMod);
      var wNorm = (x + halfW) / width;

      var ex = Math.abs(x) / halfW;
      var ez = Math.abs(z) / halfL;
      var cornerRound = Math.max(0, ex - 0.78) * 0.14 + Math.max(0, ez - 0.96) * 0.16;

      if (!isBackrest) {
        if (y > 0) {
          var bayDip = Math.sin(bayPhase * Math.PI);
          var seamPinch = bayDip < 0.16 ? -0.008 * (1.0 - bayDip / 0.16) : 0.0;
          var ergonomicScoop = -0.014 * bayDip * Math.sin(wNorm * Math.PI);
          var bolsterRoll = -0.022 * Math.pow(Math.max(0, ex - 0.55) / 0.45, 2);
          y += ergonomicScoop + seamPinch + bolsterRoll - cornerRound * height;
        }
      } else {
        var hNorm = (y + halfH) / height;
        var lumbar = 0.016 * Math.sin(hNorm * Math.PI * 0.85);
        var bayIndent = Math.sin(bayPhase * Math.PI);
        if (Math.abs(norm.getX(i)) > 0.5) {
          x += (x > 0 ? 1 : -1) * (lumbar - 0.009 * bayIndent);
        }
        y -= cornerRound * height * 0.5;
      }

      pos.setXYZ(i, x, y, z);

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

  function createLuggageRackBracketGeo(THREE, sideSign) {
    var s = sideSign;
    var shape = new THREE.Shape();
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
   * 荷物棚上の5種の立体荷物 ＋ 棚網パイプとの間の接触AO陰影プレート
   */
  function buildOverheadLuggageItems(THREE, MAT, car) {
    var rackBagAOMat = (MAT.seatContactAO || MAT.contactAO).clone();
    rackBagAOMat.opacity = 0.78;
    rackBagAOMat.toneMapped = false;
    rackBagAOMat.depthWrite = false;
    rackBagAOMat.fog = false;

    function addRackContactAO(x, y, z, w, len, rotY) {
      var aoPlane = new THREE.Mesh(new THREE.PlaneGeometry(w, len), rackBagAOMat);
      aoPlane.rotation.order = 'YXZ';
      aoPlane.rotation.set(-Math.PI * 0.5, rotY || 0, 0);
      aoPlane.position.set(x, y, z);
      aoPlane.userData.dynamicArch = true;
      car.add(aoPlane);
    }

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
    addRackContactAO(-1.34, 2.150, -1.85, 0.30, 0.52, 0.09);

    // 2. 布風呂敷包み（右棚 z = -1.55）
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
    addRackContactAO(1.35, 2.148, -1.55, 0.32, 0.36, -0.18);

    // 3. ビジネスブリーフケース（右棚手前 z = 1.55）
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
    addRackContactAO(1.34, 2.148, 1.55, 0.33, 0.46, 0.06);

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
    addRackContactAO(-1.36, 2.148, -4.25, 0.18, 0.64, -0.05);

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
    addRackContactAO(1.34, 2.148, -3.75, 0.31, 0.42, 0.11);
  }

  /**
   * 鴨居上の完全無文字カラー路線図フレーム構築（アルミ細枠＋色分け路線ライン＆丸駅ドット列＋ガラスカバー）
   */
  function buildWordlessRouteMapFrames(THREE, MAT, car) {
    var placements = [
      { side: -1, z: 0.05 },
      { side: 1, z: 0.05 },
      { side: -1, z: -3.65 },
      { side: 1, z: -3.65 }
    ];

    for (var idx = 0; idx < placements.length; idx++) {
      var pl = placements[idx];
      var s = pl.side;
      var frameGroup = new THREE.Group();
      frameGroup.position.set(s * 1.576, 2.155, pl.z);
      frameGroup.rotation.y = s < 0 ? (Math.PI * 0.5) : (-Math.PI * 0.5);

      // アルミ細枠ベゼル（0.92m × 0.19m）
      var frameBack = setShadowBoth(new THREE.Mesh(
        createBeveledExtrudeNorm(THREE, 0.92, 0.19, 0.014, 0.010, 0.003),
        MAT.castAluminum
      ));
      var board = new THREE.Mesh(new THREE.BoxGeometry(0.87, 0.145, 0.005), MAT.bookPageCream);
      board.position.z = 0.007;
      frameGroup.add(frameBack, board);

      // 色分け路線ライン3系統（朱色本線・青川沿い線・緑支線：文字・記号ゼロ）
      var mainLine = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.013, 0.004), MAT.flagClothSun);
      mainLine.position.set(0.0, 0.012, 0.010);

      var blueLineA = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.011, 0.004), MAT.flagClothOcean);
      blueLineA.position.set(-0.14, -0.028, 0.010);
      var blueDiag = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.011, 0.004), MAT.flagClothOcean);
      blueDiag.position.set(0.15, -0.008, 0.010);
      blueDiag.rotation.z = 0.26;
      var blueLineB = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.011, 0.004), MAT.flagClothOcean);
      blueLineB.position.set(0.29, 0.012, 0.0105);

      var greenBranch = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.010, 0.004), MAT.flagClothMountain);
      greenBranch.position.set(0.08, 0.042, 0.010);
      var greenConnect = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.010, 0.004), MAT.flagClothMountain);
      greenConnect.position.set(-0.10, 0.027, 0.010);
      greenConnect.rotation.z = 0.34;

      frameGroup.add(mainLine, blueLineA, blueDiag, blueLineB, greenBranch, greenConnect);

      // 丸い駅ドット列（乗換駅は真鍮リング）
      var dotGeo = new THREE.CylinderGeometry(0.010, 0.010, 0.005, 12);
      dotGeo.rotateX(Math.PI * 0.5);
      var hubGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.006, 14);
      hubGeo.rotateX(Math.PI * 0.5);

      for (var st = 0; st < 8; st++) {
        var sx = -0.35 + st * 0.10;
        var isHub = (st === 2 || st === 5);
        var stDot = new THREE.Mesh(isHub ? hubGeo : dotGeo, isHub ? MAT.metalBrass : MAT.protagonistShirt);
        stDot.position.set(sx, 0.012, 0.0115);
        frameGroup.add(stDot);
      }
      for (var sb = 0; sb < 4; sb++) {
        var bx = -0.33 + sb * 0.11;
        var bDot = new THREE.Mesh(dotGeo, MAT.protagonistShirt);
        bDot.position.set(bx, -0.028, 0.0115);
        frameGroup.add(bDot);
      }
      for (var sg = 0; sg < 3; sg++) {
        var gx = -0.02 + sg * 0.11;
        var gDot = new THREE.Mesh(dotGeo, MAT.protagonistShirt);
        gDot.position.set(gx, 0.042, 0.0115);
        frameGroup.add(gDot);
      }

      // ガラスカバー
      var coverGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.88, 0.15), MAT.windowGlass);
      coverGlass.position.z = 0.014;
      coverGlass.userData.dynamicArch = true;
      frameGroup.add(coverGlass);

      car.add(frameGroup);
    }
  }

  /**
   * 電車車両内部の建築ディテール＋遮光シャドウ＋座席下暗部＋荷物棚＋背景つり革37本構築
   */
  function buildCarriageInterior(THREE, MAT, TEX, game, createRoundedTriangleRingGeometry) {
    var car = game.carriageGroup;

    // 1. 重歩行長尺塩ビ車両床（車体幅 3.36m に u ∈ [0,1] を1対1整合）
    var floorTopGeo = new THREE.PlaneGeometry(3.36, 12.8, 28, 32);
    floorTopGeo.rotateX(-Math.PI * 0.5);
    var floorTopMesh = new THREE.Mesh(floorTopGeo, MAT.floorLinoleum);
    floorTopMesh.position.set(0, 0.0, -1.0);
    floorTopMesh.receiveShadow = true;
    floorTopMesh.castShadow = true;
    car.add(floorTopMesh);

    var subFloor = setShadowBoth(new THREE.Mesh(
      new THREE.BoxGeometry(3.52, 0.16, 13.0),
      MAT.metalPerforatedDark
    ));
    subFloor.position.set(0, -0.082, -1.0);
    car.add(subFloor);

    // ドア足元の細溝付きステンレス沓摺りプレート（計2箇所：x = ±1.53m, y = 0.003m, z = 0.05m、0.14m×0.006m×1.08m）
    for (var ts = -1; ts <= 1; ts += 2) {
      var threshBase = setShadowBoth(new THREE.Mesh(
        createBeveledExtrudeNorm(THREE, 0.14, 0.006, 1.08, 0.004, 0.0015),
        MAT.metalStainless
      ));
      threshBase.position.set(ts * 1.53, 0.003, 0.05);
      car.add(threshBase);

      for (var gr = -1.5; gr <= 1.5; gr += 1.0) {
        var treadRib = new THREE.Mesh(
          new THREE.BoxGeometry(0.012, 0.0025, 1.05),
          MAT.castAluminum
        );
        treadRib.position.set(ts * 1.53 + gr * 0.028, 0.0068, 0.05);
        treadRib.receiveShadow = true;
        car.add(treadRib);
      }
    }

    // 2. アーチ天井＋天井リブ7本＋中央空調ダクト＋実体天井照明器具3基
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
    var ribGeo = normalizeArchitecturalUVs(new THREE.ExtrudeGeometry(ribShape, { depth: 0.065, bevelEnabled: false }), 2.5, 2.5);
    for (var rb = 0; rb < 7; rb++) {
      var ribMesh = setShadowBoth(new THREE.Mesh(ribGeo, MAT.ceilingEnamel));
      ribMesh.position.set(0, 0, -6.95 + rb * 2.0);
      car.add(ribMesh);
    }

    var acDuct = setShadowBoth(new THREE.Mesh(
      createBeveledExtrudeNorm(THREE, 0.44, 0.045, 12.4, 0.014, 0.006),
      MAT.ceilingEnamel
    ));
    acDuct.position.set(0, 2.71, -1.0);
    car.add(acDuct);

    // 車内天井灯3基（PointLight(0xffe4bc, 0.34, 5.8, 2.0)）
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

      var ptLight = new THREE.PointLight(0xffe4bc, 0.34, 5.8, 2.0);
      ptLight.position.set(0, 2.54, lz);
      car.add(ptLight);
    }

    // 3. 左右の腰壁（実寸メートル基準 1.05m×1.0m UV投影）・ステンレス巾木・ウォルナット窓枠・ロールブラインド
    var pillarZList = [-6.8, -4.7, -2.6, -0.55, 0.65, 2.65, 4.65];
    var windowBays = [
      { z0: -6.8, z1: -4.7 },
      { z0: -4.7, z1: -2.6 },
      { z0: -2.6, z1: -0.55 },
      { z0: 0.65, z1: 2.65 },
      { z0: 2.65, z1: 4.65 }
    ];
    var blindDropsLeft = [0.0, 0.14, 0.0, 0.08, 0.0];
    var blindDropsRight = [0.0, 0.0, 0.22, 0.0, 0.0];

    for (var s = -1; s <= 1; s += 2) {
      var wx = s * 1.65;
      var wallSegs = [
        { zCenter: -3.98, len: 6.96 },
        { zCenter: 2.98, len: 4.76 }
      ];
      for (var ws = 0; ws < wallSegs.length; ws++) {
        var seg = wallSegs[ws];
        var lowerWall = setShadowBoth(new THREE.Mesh(
          createBeveledExtrudeNorm(THREE, 0.12, 0.94, seg.len, 0.015, 0.008, 1.05, 1.0),
          MAT.wallWainscotPanel
        ));
        lowerWall.position.set(wx, 0.47, seg.zCenter);
        car.add(lowerWall);

        var kickPlate = setShadowBoth(new THREE.Mesh(
          createBeveledExtrudeNorm(THREE, 0.025, 0.09, seg.len, 0.005, 0.003),
          MAT.metalStainless
        ));
        kickPlate.position.set(s * 1.582, 0.045, seg.zCenter);
        car.add(kickPlate);

        var sill = setShadowBoth(new THREE.Mesh(
          createBeveledExtrudeNorm(THREE, 0.16, 0.068, seg.len, 0.016, 0.008),
          MAT.woodWalnutTrimH
        ));
        sill.position.set(s * 1.59, 0.95, seg.zCenter);
        car.add(sill);
      }

      var headerTrim = setShadowBoth(new THREE.Mesh(
        createBeveledExtrudeNorm(THREE, 0.15, 0.14, 12.8, 0.018, 0.008),
        MAT.woodWalnutTrimH
      ));
      headerTrim.position.set(s * 1.59, 2.02, -1.0);
      car.add(headerTrim);

      var upperWall = setShadowBoth(new THREE.Mesh(
        createBeveledExtrudeNorm(THREE, 0.13, 0.38, 12.8, 0.015, 0.008, 1.05, 1.0),
        MAT.wallWainscotPanel
      ));
      upperWall.position.set(wx, 2.26, -1.0);
      car.add(upperWall);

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

      for (var wb = 0; wb < windowBays.length; wb++) {
        var bay = windowBays[wb];
        var bayZ = (bay.z0 + bay.z1) * 0.5;
        var baySpan = (bay.z1 - bay.z0) - 0.18;
        var gx = s * 1.605;

        var gTop = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.024, baySpan), MAT.rubberGasket);
        gTop.position.set(gx, 1.94, bayZ);
        var gBot = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.024, baySpan), MAT.rubberGasket);
        gBot.position.set(gx, 0.995, bayZ);
        var gLeft = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.96, 0.024), MAT.rubberGasket);
        gLeft.position.set(gx, 1.47, bay.z0 + 0.10);
        var gRight = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.96, 0.024), MAT.rubberGasket);
        gRight.position.set(gx, 1.47, bay.z1 - 0.10);

        var transomBar = setShadowBoth(new THREE.Mesh(
          createBeveledExtrudeNorm(THREE, 0.032, 0.028, baySpan, 0.005, 0.002),
          MAT.metalStainless
        ));
        transomBar.position.set(s * 1.60, 1.74, bayZ);

        car.add(gTop, gBot, gLeft, gRight, transomBar);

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

      var glassPaneA = new THREE.Mesh(new THREE.PlaneGeometry(6.15, 0.98), MAT.windowGlass);
      glassPaneA.position.set(s * 1.62, 1.47, -3.68);
      glassPaneA.rotation.y = s < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      glassPaneA.userData.dynamicArch = true;
      var glassPaneB = new THREE.Mesh(new THREE.PlaneGeometry(3.95, 0.98), MAT.windowGlass);
      glassPaneB.position.set(s * 1.62, 1.47, 2.65);
      glassPaneB.rotation.y = s < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      glassPaneB.userData.dynamicArch = true;
      car.add(glassPaneA, glassPaneB);
    }

    // 鴨居上の完全無文字カラー路線図フレーム（計4枚）
    buildWordlessRouteMapFrames(THREE, MAT, car);

    // 4. 両開きスライドドア
    game.slidingDoors = [];
    for (var ds = -1; ds <= 1; ds += 2) {
      for (var leaf = -1; leaf <= 1; leaf += 2) {
        var doorGroup = new THREE.Group();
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

    // 5. 奥の貫通妻壁（実寸 1.05m×1.0m UV投影）＋貫通扉＋連結幌＆次車両シルエット
    var endWallL = setShadowBoth(new THREE.Mesh(
      createBeveledExtrudeNorm(THREE, 1.12, 2.46, 0.14, 0.02, 0.01, 1.05, 1.0),
      MAT.wallWainscotPanel
    ));
    endWallL.position.set(-1.12, 1.23, -7.1);
    var endWallR = setShadowBoth(new THREE.Mesh(
      createBeveledExtrudeNorm(THREE, 1.12, 2.46, 0.14, 0.02, 0.01, 1.05, 1.0),
      MAT.wallWainscotPanel
    ));
    endWallR.position.set(1.12, 1.23, -7.1);
    var endHeader = setShadowBoth(new THREE.Mesh(
      createBeveledExtrudeNorm(THREE, 1.30, 0.62, 0.14, 0.02, 0.01, 1.05, 1.0),
      MAT.wallWainscotPanel
    ));
    endHeader.position.set(0, 2.38, -7.1);
    car.add(endWallL, endWallR, endHeader);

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
    vGlass.userData.dynamicArch = true;
    car.add(vDoorLower, vDoorUpper, vWindowRubber, vWindowRubberR, vGlass);

    // 連結幌（蛇腹アーチ #141518 深い暗部、fog: false）＋次車両シルエット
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

    var nextCarShell = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 2.35, 2.8),
      new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.92, side: THREE.BackSide, fog: false })
    );
    nextCarShell.position.set(0, 1.18, -9.2);
    gangwayGroup.add(nextCarShell);

    var nextCarWindowMat = new THREE.MeshBasicMaterial({ color: 0xd99b5e, transparent: true, opacity: 0.42, fog: false });
    for (var ncw = -1; ncw <= 1; ncw += 2) {
      var ncWin = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.62), nextCarWindowMat);
      ncWin.position.set(ncw * 1.24, 1.45, -8.9);
      ncWin.rotation.y = -ncw * Math.PI * 0.5;
      gangwayGroup.add(ncWin);
    }
    var nextCarCeilingGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.18, 0.75),
      new THREE.MeshBasicMaterial({ color: 0xd6b58a, fog: false })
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

    // 6. ロングシート座席＋蹴込み箱＋鋳鉄脚＋直線端AO
    var benchZones = [
      { z: -3.65, len: 5.2, modules: 10 },
      { z: 2.55, len: 3.1, modules: 6 }
    ];
    for (var bSide = -1; bSide <= 1; bSide += 2) {
      for (var bz = 0; bz < benchZones.length; bz++) {
        var zone = benchZones[bz];

        var seatCushion = setShadowBoth(new THREE.Mesh(
          createSegmentedSeatCushionGeo(THREE, zone.modules, zone.len, 0.56, 0.145, false),
          MAT.seatMoquetteCrimson
        ));
        seatCushion.position.set(bSide * 1.31, 0.425, zone.z);

        var backCushion = setShadowBoth(new THREE.Mesh(
          createSegmentedSeatCushionGeo(THREE, zone.modules, zone.len, 0.14, 0.48, true),
          MAT.seatMoquetteCrimson
        ));
        backCushion.position.set(bSide * 1.51, 0.73, zone.z);
        backCushion.rotation.z = bSide * 0.08;

        var seatApron = setShadowBoth(new THREE.Mesh(
          createBeveledExtrudeNorm(THREE, 0.04, 0.045, zone.len, 0.008, 0.004),
          MAT.metalPerforatedDark
        ));
        seatApron.position.set(bSide * 1.07, 0.345, zone.z);

        var heaterKickbox = setShadowBoth(new THREE.Mesh(
          createBeveledExtrudeNorm(THREE, 0.42, 0.33, zone.len * 0.96, 0.015, 0.006),
          MAT.metalPerforatedDark
        ));
        heaterKickbox.position.set(bSide * 1.41, 0.165, zone.z);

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

        var linearAOGeo = new THREE.PlaneGeometry(0.86, zone.len * 1.06);
        linearAOGeo.rotateX(-Math.PI * 0.5);
        if (bSide > 0) linearAOGeo.rotateY(Math.PI);
        var underSeatAO = new THREE.Mesh(linearAOGeo, MAT.linearAO);
        underSeatAO.position.set(bSide * 1.21, 0.0032, zone.z);
        underSeatAO.userData.dynamicArch = true;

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
        poleFootAO.position.set(bSide * 1.04, 0.0042, dividerZ);
        poleFootAO.userData.dynamicArch = true;

        car.add(seatCushion, backCushion, seatApron, heaterKickbox, underSeatAO, woodPartition, poleMesh, poleFootFlange, poleFootAO);
      }

      var doorStepAO = new THREE.PlaneGeometry(0.42, 1.18);
      doorStepAO.rotateX(-Math.PI * 0.5);
      if (bSide > 0) doorStepAO.rotateY(Math.PI);
      var doorAOMesh = new THREE.Mesh(doorStepAO, MAT.linearAO);
      doorAOMesh.position.set(bSide * 1.42, 0.0026, 0.05);
      doorAOMesh.userData.dynamicArch = true;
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

    // 8. 立体荷物棚＋載せ荷物5個＆接触AOプレート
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

      var bracketGeo = createLuggageRackBracketGeo(THREE, -rs);
      for (var bp = 0; bp < pillarZList.length; bp++) {
        var brk = setShadowBoth(new THREE.Mesh(bracketGeo, MAT.castAluminum));
        brk.position.set(rs * 1.56, 2.055, pillarZList[bp]);
        car.add(brk);
      }
    }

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

    buildOverheadLuggageItems(THREE, MAT, car);

    // 9. 背景つり革37本（z = -5.80 .. +4.40、約0.60mピッチ：左側18本［主役つり革 z=1.12 近傍を除外］＋右側19本）
    game.bgStrapAnchors = [];
    for (var bs = -1; bs <= 1; bs += 2) {
      for (var bi = 0; bi < 19; bi++) {
        var sz = -5.80 + bi * (10.20 / 18.0);
        if (bs === -1 && Math.abs(sz - 1.12) < 0.28) continue;
        var idxSeed = (bs > 0 ? 100 : 0) + bi;
        var lenJitter = (hash1(idxSeed * 3.1) - 0.5) * 0.034;
        var tiltJitter = (hash1(idxSeed * 7.3) - 0.5) * 0.064;
        var yawJitter = (hash1(idxSeed * 11.7) - 0.5) * 0.22;
        game.bgStrapAnchors.push({
          side: bs,
          x: bs * 0.56,
          y: 2.24,
          z: sz,
          phase: bi * 0.52 + (bs > 0 ? 1.2 : 0),
          lenJitter: lenJitter,
          tiltJitter: tiltJitter,
          yawJitter: yawJitter,
          colorLerp: hash1(idxSeed * 17.9),
          grippedBy: null,
          gripPullX: 0.0,
          gripPullZ: 0.0,
          localRingBottom: new THREE.Vector3(bs * 0.56, 1.86, sz)
        });
      }
    }

    var bgCount = game.bgStrapAnchors.length; // 18 + 19 = 37
    var bgClampGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.052, 14);
    bgClampGeo.rotateX(Math.PI * 0.5);
    var bgBeltGeo = createBeveledExtrudeNorm(THREE, 0.032, 0.25, 0.012, 0.006, 0.003);
    var bgBuckleGeo = createBeveledExtrudeNorm(THREE, 0.044, 0.036, 0.022, 0.008, 0.003);
    var bgRingGeo = createRoundedTriangleRingGeometry(THREE, 0.88, 0.0135);

    var bgRingInstancedMat = MAT.strapRingIvory.clone();
    game.bgStrapClampInstanced = new THREE.InstancedMesh(bgClampGeo, MAT.metalBrass.clone(), bgCount);
    game.bgStrapBeltInstanced = new THREE.InstancedMesh(bgBeltGeo, MAT.leatherStrap.clone(), bgCount);
    game.bgStrapBuckleInstanced = new THREE.InstancedMesh(bgBuckleGeo, MAT.metalBrass.clone(), bgCount);
    game.bgStrapRingInstanced = new THREE.InstancedMesh(bgRingGeo, bgRingInstancedMat, bgCount);

    game.bgStrapBeltInstanced.castShadow = true;
    game.bgStrapRingInstanced.castShadow = true;

    var colYoung = new THREE.Color(0xf2e6cc);
    var colAged = new THREE.Color(0xe1cea6);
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

    // 静的車内建築メッシュの一括マージ（半透明ガラス・AOデカール等は dynamicArch で保護）
    car.updateMatrixWorld(true);
    var carInv = new THREE.Matrix4().copy(car.matrixWorld).invert();
    var staticMeshes = [];
    function collectStatic(node) {
      if (node.userData && node.userData.dynamicArch) return;
      if (node.isLight || node.isPoints || node.isInstancedMesh) return;
      if (node.isMesh && node.geometry && node.material && !Array.isArray(node.material) && !node.material.transparent) {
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
  // 車窓外風景：新横断プロファイル・2タイルZスクロール地形・近景沿線オブジェクト・4種日本家屋
  // ===========================================================================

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
        var disp = 1.0 + ((n1 * 0.68 + n2 * 0.32) - 0.5) * 0.44;

        var px = vx * disp * rx;
        var py = vy * disp * ry;
        var pz = vz * disp * rz;

        if (coneFactor) {
          var ht = clamp((vy + 1.0) * 0.5, 0, 1);
          var coneTaper = 1.25 - 0.92 * Math.pow(ht, 0.85);
          px *= coneTaper;
          pz *= coneTaper;
          if (vy < 0) py *= 0.62;
        } else if (vy < 0) {
          py *= 0.76;
        }

        pos.setXYZ(i, cx + px, cy + py, cz + pz);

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
   * 窓高さまで穂先が揺れて逆光に輝くススキ・竹笹ブッシュジオメトリ（高さ ~1.52m）
   */
  function createRiverbankBushGeometry(THREE) {
    var parts = [];
    // 下部の竹笹・草株ベース
    for (var b = 0; b < 5; b++) {
      var ang = (b / 5) * Math.PI * 2 + 0.25;
      var g = new THREE.ConeGeometry(0.16, 0.95, 6, 3);
      var pos = g.attributes.position;
      var col = new Float32Array(pos.count * 3);
      for (var i = 0; i < pos.count; i++) {
        var x = pos.getX(i);
        var y = pos.getY(i) + 0.475;
        var z = pos.getZ(i);
        var t = clamp(y / 0.95, 0, 1);
        var bend = Math.pow(t, 1.7) * 0.32;
        pos.setXYZ(i, x + Math.cos(ang) * (0.07 + bend), y, z + Math.sin(ang) * (0.07 + bend));
        var c = 0.42 + 0.55 * t;
        col[i * 3] = c * 0.96;
        col[i * 3 + 1] = c * 1.04;
        col[i * 3 + 2] = c * 0.72;
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.computeVertexNormals();
      parts.push(g);
    }

    // 逆光で黄金色に透ける背の高いススキ穂先4本（y = 0.45 .. 1.56m）
    for (var p = 0; p < 4; p++) {
      var pAng = (p / 4) * Math.PI * 2 + 0.62;
      var plume = new THREE.ConeGeometry(0.095, 1.16, 5, 4);
      var pPos = plume.attributes.position;
      var pCol = new Float32Array(pPos.count * 3);
      for (var pi = 0; pi < pPos.count; pi++) {
        var px = pPos.getX(pi);
        var py = pPos.getY(pi) + 0.98;
        var pz = pPos.getZ(pi);
        var pt = clamp((py - 0.40) / 1.16, 0, 1);
        var arch = Math.pow(pt, 1.85) * 0.44;
        pPos.setXYZ(pi, px * (0.55 + 0.75 * Math.sin(pt * Math.PI)) + Math.cos(pAng) * (0.05 + arch), py, pz * (0.55 + 0.75 * Math.sin(pt * Math.PI)) + Math.sin(pAng) * (0.05 + arch));
        var gold = 0.62 + 0.72 * pt;
        pCol[pi * 3] = gold * 1.24;
        pCol[pi * 3 + 1] = gold * 1.08;
        pCol[pi * 3 + 2] = gold * 0.74;
      }
      plume.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
      plume.computeVertexNormals();
      parts.push(plume);
    }
    return mergeBufferGeometries(THREE, parts, true);
  }

  /**
   * トラス鉄骨架線柱ジオメトリ
   */
  function createCatenaryPoleGeometry(THREE) {
    var parts = [];
    function boxPart(w, h, d, x, y, z, rz) {
      var g = new THREE.BoxGeometry(w, h, d);
      if (rz) g.rotateZ(rz);
      g.translate(x, y, z);
      parts.push(g);
    }
    boxPart(0.075, 5.0, 0.095, -0.09, 1.80, 0, 0);
    boxPart(0.075, 5.0, 0.095, 0.09, 1.80, 0, 0);
    for (var lv = 0; lv < 7; lv++) {
      var ly = -0.30 + lv * 0.65;
      boxPart(0.22, 0.038, 0.042, 0, ly, 0, (lv % 2 === 0) ? 0.58 : -0.58);
    }
    boxPart(0.34, 0.52, 0.34, 0, -0.54, 0, 0);
    boxPart(2.65, 0.068, 0.068, 1.32, 3.88, 0, 0);
    boxPart(2.55, 0.042, 0.042, 1.24, 3.56, 0, 0.14);
    var ins = new THREE.CylinderGeometry(0.048, 0.048, 0.24, 10);
    ins.translate(2.35, 3.44, 0);
    parts.push(ins);
    var feederArm = new THREE.BoxGeometry(0.46, 0.05, 0.05);
    feederArm.translate(-0.26, 3.56, 0);
    parts.push(feederArm);

    return mergeBufferGeometries(THREE, parts, false);
  }

  /**
   * 架線柱1スパン（9.6m）分のカテナリー弛み架線・き電線・通信ケーブル束ジオメトリ
   */
  function createCatenaryWireSpanGeometry(THREE, spanLen) {
    var parts = [];
    function addSagCable(x0, yEnd, yMid, radius) {
      var curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(x0, yEnd, 0),
        new THREE.Vector3(x0, yEnd - (yEnd - yMid) * 0.75, spanLen * 0.25),
        new THREE.Vector3(x0, yMid, spanLen * 0.50),
        new THREE.Vector3(x0, yEnd - (yEnd - yMid) * 0.75, spanLen * 0.75),
        new THREE.Vector3(x0, yEnd, spanLen)
      ]);
      parts.push(new THREE.TubeGeometry(curve, 14, radius, 5, false));
    }
    // 線路脇き電線・通信太ケーブル（左窓上部から弛みがはっきり見える高さ y = 2.35m 〜 3.55m）
    addSagCable(-2.58, 3.54, 3.30, 0.015);
    addSagCable(-2.42, 2.52, 2.30, 0.018);
    addSagCable(-2.42, 2.22, 2.04, 0.013);
    // 線路中央の吊架線（メッセンジャーワイヤー）＋ハンガードロッパー3本
    addSagCable(0.0, 3.86, 3.56, 0.011);
    var dropFracs = [0.22, 0.50, 0.78];
    for (var df = 0; df < dropFracs.length; df++) {
      var f = dropFracs[df];
      var sagY = 3.86 - 0.30 * Math.sin(f * Math.PI);
      var hLen = Math.max(0.08, sagY - 3.32);
      var dropper = new THREE.CylinderGeometry(0.004, 0.004, hLen, 5);
      dropper.translate(0.0, 3.32 + hLen * 0.5, spanLen * f);
      parts.push(dropper);
    }
    return mergeBufferGeometries(THREE, parts, false);
  }

  /**
   * 4種の異なる日本沿線建築バリエーション（単色Box＋四角錐の完全廃止、深い軒0.32m・破風・棟瓦・サッシ・玄関庇・基礎スカート完備）
   * typeId: 0=伝統木造二階建て民家, 1=切妻平屋農家＋白壁土蔵ペア, 2=錆トタン切妻屋根の町工場・倉庫, 3=段違い屋根の郊外住宅
   */
  function createJapaneseHouseTypeGeometries(THREE, typeId) {
    var wallParts = [];
    var roofParts = [];
    var darkParts = [];   // 基礎スカート・破風・窓サッシ枠・手すり
    var winSlots = [];    // { x, y, z, w, h, rotY }

    // 切妻屋根（厚さ・0.32m軒の出・棟瓦・破風板付き）を構築するヘルパー
    function addGableRoof(cx, baseY, cz, widthX, ridgeRise, lenZ, eavesOverhang, addRidgeTile) {
      var hw = widthX * 0.5 + eavesOverhang;
      var hl = lenZ * 0.5 + eavesOverhang;
      var thick = 0.14;
      var pitch = Math.atan2(ridgeRise, hw);
      var slopeLen = Math.hypot(hw, ridgeRise);

      for (var side = -1; side <= 1; side += 2) {
        var slopeGeo = normalizeArchitecturalUVs(new THREE.BoxGeometry(slopeLen + 0.04, thick, hl * 2.0), 3.2, 3.2);
        slopeGeo.rotateZ(-side * pitch);
        slopeGeo.translate(cx + side * (hw * 0.5), baseY + ridgeRise * 0.5, cz);
        roofParts.push(slopeGeo);

        // 前後の破風板（はふいた）
        for (var gf = -1; gf <= 1; gf += 2) {
          var barge = new THREE.BoxGeometry(slopeLen + 0.06, 0.13, 0.07);
          barge.rotateZ(-side * pitch);
          barge.translate(cx + side * (hw * 0.5), baseY + ridgeRise * 0.5 - 0.02, cz + gf * (hl - 0.02));
          darkParts.push(barge);
        }
      }

      // 妻面三角壁（矢切）を壁パーツでしっかり塞ぐ（屋根下の隙間ゼロ）
      var gableShape = new THREE.Shape();
      gableShape.moveTo(-widthX * 0.5, 0);
      gableShape.lineTo(widthX * 0.5, 0);
      gableShape.lineTo(0, ridgeRise - 0.02);
      gableShape.closePath();
      var gableGeo = normalizeArchitecturalUVs(new THREE.ExtrudeGeometry(gableShape, { depth: lenZ, bevelEnabled: false }), 3.6, 3.6);
      gableGeo.translate(cx, baseY - 0.02, cz - lenZ * 0.5);
      wallParts.push(gableGeo);

      // 棟瓦（むねがわら）
      if (addRidgeTile !== false) {
        var ridgeBar = normalizeArchitecturalUVs(new THREE.BoxGeometry(0.26, 0.18, hl * 2.04), 2.0, 2.0);
        ridgeBar.translate(cx, baseY + ridgeRise + 0.06, cz);
        roofParts.push(ridgeBar);
      }
    }

    // 片流れ下屋庇（ひさし）ヘルパー
    function addLeanToCanopy(cx, topY, cz, dropX, spanX, lenZ, dirX) {
      var pitch = Math.atan2(0.32, spanX);
      var sLen = Math.hypot(spanX, 0.32);
      var hisashi = normalizeArchitecturalUVs(new THREE.BoxGeometry(sLen, 0.09, lenZ), 2.4, 2.4);
      hisashi.rotateZ(-dirX * pitch);
      hisashi.translate(cx + dirX * (spanX * 0.5), topY - 0.16, cz);
      roofParts.push(hisashi);

      // 庇持ち送り腕木2本
      for (var bz = -1; bz <= 1; bz += 2) {
        var post = new THREE.BoxGeometry(0.08, 0.32, 0.08);
        post.rotateZ(dirX * 0.55);
        post.translate(cx + dirX * 0.22, topY - 0.26, cz + bz * (lenZ * 0.36));
        darkParts.push(post);
      }
    }

    // サッシ枠付き窓スロット登録ヘルパー
    function addFramedWindow(x, y, z, w, h, faceDirX) {
      var frame = new THREE.BoxGeometry(0.08, h + 0.12, w + 0.12);
      frame.translate(x, y, z);
      darkParts.push(frame);
      var mullion = new THREE.BoxGeometry(0.09, h + 0.04, 0.045);
      mullion.translate(x, y, z);
      darkParts.push(mullion);
      winSlots.push({
        x: x + faceDirX * 0.046,
        y: y,
        z: z,
        w: w,
        h: h,
        rotY: faceDirX > 0 ? (Math.PI * 0.5) : (-Math.PI * 0.5)
      });
    }

    // 斜面浮きを完全防止する暗色基礎スカート
    function addFoundationPlinth(cx, cz, w, len) {
      var fnd = new THREE.BoxGeometry(w + 0.14, 0.95, len + 0.14);
      fnd.translate(cx, -0.36, cz);
      darkParts.push(fnd);
    }

    if (typeId === 0) {
      // 1. 伝統木造二階建て民家（焼杉腰壁＋漆喰2階壁＋切妻和瓦屋根＋1階下屋庇＋格子窓枠）
      addFoundationPlinth(0, 0, 3.8, 5.2);
      var body2F = normalizeArchitecturalUVs(new THREE.BoxGeometry(3.7, 4.1, 5.1), 3.8, 4.1);
      body2F.translate(0, 2.05, 0);
      wallParts.push(body2F);

      addGableRoof(0, 4.08, 0, 3.7, 1.32, 5.1, 0.36, true);
      // 1階下屋庇（線路側・反対側の両方に対応）
      addLeanToCanopy(1.82, 2.25, 0.2, 0.32, 0.72, 4.4, 1);
      addLeanToCanopy(-1.82, 2.25, -0.3, 0.32, 0.62, 3.6, -1);

      addFramedWindow(1.86, 1.25, -1.05, 1.05, 0.86, 1);
      addFramedWindow(1.86, 3.05, -0.95, 0.92, 0.76, 1);
      addFramedWindow(1.86, 3.05, 1.05, 0.92, 0.76, 1);
      addFramedWindow(-1.86, 1.25, 0.85, 1.02, 0.84, -1);
      addFramedWindow(-1.86, 3.05, -0.80, 0.90, 0.74, -1);
    } else if (typeId === 1) {
      // 2. 切妻平屋農家（低く広い切妻瓦屋根の母屋）＋厚い鉢巻庇を持つ白壁小型土蔵ペア
      addFoundationPlinth(0.2, -1.0, 4.1, 5.2);
      var omoya = normalizeArchitecturalUVs(new THREE.BoxGeometry(4.0, 2.55, 5.0), 4.0, 2.55);
      omoya.translate(0.2, 1.27, -1.0);
      wallParts.push(omoya);
      addGableRoof(0.2, 2.52, -1.0, 4.0, 1.28, 5.0, 0.38, true);
      addLeanToCanopy(2.18, 2.12, -0.8, 0.28, 0.68, 3.8, 1);

      addFramedWindow(2.21, 1.22, -1.85, 1.20, 0.88, 1);
      addFramedWindow(2.21, 1.22, 0.20, 0.96, 0.84, 1);
      addFramedWindow(-1.81, 1.22, -1.10, 1.15, 0.86, -1);

      // 隣り合う小型土蔵（z = +2.85m、厚い鉢巻段差コーニス＋急勾配置屋根＋小高窓）
      addFoundationPlinth(-0.25, 2.85, 2.65, 2.85);
      var kuraBody = normalizeArchitecturalUVs(new THREE.BoxGeometry(2.55, 3.35, 2.75), 2.55, 6.5); // 上半分の白漆喰領域を大きく使う
      kuraBody.translate(-0.25, 1.67, 2.85);
      wallParts.push(kuraBody);
      var kuraCornice = new THREE.BoxGeometry(2.82, 0.22, 3.02);
      kuraCornice.translate(-0.25, 3.28, 2.85);
      darkParts.push(kuraCornice);
      addGableRoof(-0.25, 3.38, 2.85, 2.60, 1.18, 2.80, 0.34, true);
      addFramedWindow(1.03, 2.45, 2.85, 0.46, 0.38, 1);
    } else if (typeId === 2) {
      // 3. 錆トタン切妻屋根の町工場・沿線倉庫（モルタル壁＋波板トタン屋根＋高窓＋軒下裸電球フード）
      addFoundationPlinth(0, 0, 4.3, 6.0);
      var factoryWall = normalizeArchitecturalUVs(new THREE.BoxGeometry(4.2, 3.15, 5.8), 4.2, 3.15);
      factoryWall.translate(0, 1.57, 0);
      wallParts.push(factoryWall);
      addGableRoof(0, 3.12, 0, 4.2, 1.05, 5.8, 0.32, false);

      // 搬入引き戸＆庇
      var cargoDoor = new THREE.BoxGeometry(0.10, 2.15, 1.85);
      cargoDoor.translate(2.10, 1.08, -0.95);
      darkParts.push(cargoDoor);
      addLeanToCanopy(2.08, 2.42, -0.95, 0.24, 0.58, 2.35, 1);

      // 工場特有の連装高窓（クレレストーリー）
      addFramedWindow(2.11, 2.42, 1.15, 1.55, 0.52, 1);
      addFramedWindow(-2.11, 2.42, 0.0, 2.40, 0.52, -1);
      // 軒下裸電球相当の小発光スポット面
      winSlots.push({ x: 2.32, y: 2.18, z: -0.95, w: 0.22, h: 0.22, rotY: Math.PI * 0.5, alwaysLit: true });
    } else {
      // 4. 段違い屋根（差し掛け屋根）の郊外住宅（落ち着いたアースカラー外壁＋段違い切妻＋ベランダ手すり）
      addFoundationPlinth(0, 0, 3.9, 5.0);
      // 左半分（高段ブロック）と右半分（低段ブロック）による非対称段違いシルエット
      var highWing = normalizeArchitecturalUVs(new THREE.BoxGeometry(2.15, 3.95, 4.8), 3.9, 3.95);
      highWing.translate(-0.85, 1.97, 0);
      var lowWing = normalizeArchitecturalUVs(new THREE.BoxGeometry(2.05, 3.25, 4.5), 3.9, 3.25);
      lowWing.translate(0.95, 1.62, -0.1);
      wallParts.push(highWing, lowWing);

      // 段違い片流れ屋根2枚（0.34m 軒オーバーハング）
      var roofHigh = normalizeArchitecturalUVs(new THREE.BoxGeometry(2.75, 0.14, 5.45), 2.8, 2.8);
      roofHigh.rotateZ(0.32);
      roofHigh.translate(-0.82, 4.18, 0);
      var roofLow = normalizeArchitecturalUVs(new THREE.BoxGeometry(2.65, 0.14, 5.15), 2.8, 2.8);
      roofLow.rotateZ(-0.30);
      roofLow.translate(1.02, 3.42, -0.1);
      roofParts.push(roofHigh, roofLow);

      // 2階張り出しベランダ＆手すりバー
      var balconyDeck = new THREE.BoxGeometry(0.68, 0.14, 2.45);
      balconyDeck.translate(2.18, 1.98, 0.55);
      var balconyRail = new THREE.BoxGeometry(0.66, 0.78, 2.42);
      balconyRail.translate(2.20, 2.44, 0.55);
      darkParts.push(balconyDeck, balconyRail);

      addLeanToCanopy(1.95, 1.92, -1.35, 0.22, 0.56, 1.35, 1);
      addFramedWindow(1.98, 1.15, 0.55, 1.15, 0.85, 1);
      addFramedWindow(1.98, 2.75, -1.10, 0.84, 0.72, 1);
      addFramedWindow(-1.93, 2.85, 0.35, 1.10, 0.76, -1);
      addFramedWindow(-1.93, 1.18, -0.85, 0.96, 0.78, -1);
    }

    // 窓ガラスを「点灯グループ（約40%）」と「消灯夕景反射グループ（約60%）」に分離可能な単一ジオメトリおよび個別配列として構築
    var litGeosA = [];
    var darkGeosA = [];
    for (var wi = 0; wi < winSlots.length; wi++) {
      var ws = winSlots[wi];
      var pg = new THREE.PlaneGeometry(ws.w, ws.h);
      pg.rotateY(ws.rotY);
      pg.translate(ws.x, ws.y, ws.z);
      if (ws.alwaysLit || (wi % 2 === 0)) {
        litGeosA.push(pg);
      } else {
        darkGeosA.push(pg);
      }
    }
    if (litGeosA.length === 0) {
      var dummyP = new THREE.PlaneGeometry(0.01, 0.01);
      dummyP.translate(0, -2.0, 0);
      litGeosA.push(dummyP);
    }
    if (darkGeosA.length === 0) {
      var dummyD = new THREE.PlaneGeometry(0.01, 0.01);
      dummyD.translate(0, -2.0, 0);
      darkGeosA.push(dummyD);
    }

    var allWinGeos = litGeosA.concat(darkGeosA);

    return {
      wallGeo: mergeBufferGeometries(THREE, wallParts, false),
      roofGeo: mergeBufferGeometries(THREE, roofParts, false),
      darkGeo: mergeBufferGeometries(THREE, darkParts, false),
      partialLitWinGeo: mergeBufferGeometries(THREE, litGeosA, false),
      partialDarkWinGeo: mergeBufferGeometries(THREE, darkGeosA, false),
      allDarkWinGeo: mergeBufferGeometries(THREE, allWinGeos, false)
    };
  }

  function createMountainRidgeMesh(THREE, xPos, lengthZ, minH, maxH, baseHex, rimHex, seed) {
    var segs = 64;
    var shape = new THREE.Shape();
    var halfZ = lengthZ * 0.5;
    shape.moveTo(-halfZ, -2.5);

    for (var i = 0; i <= segs; i++) {
      var t = i / segs;
      var pz = -halfZ + t * lengthZ;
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
   * 新横断プロファイル（初期カメラ (0.61, 1.65, 3.53) から左窓下1/3に河道水面と護岸・県道・段々畑が鮮明に映る設計）
   * - 線路道床 (x ∈ [-1.8, +1.8], y = -0.50m)
   * - 左岸石積み護岸 (x = -2.4 .. -5.2m, y = -0.52m -> -0.85m)
   * - 広い河川水面 (x ∈ [-5.2m, -23.5m], 水面 y = -0.74m, 川底 y = -1.62m)
   * - 対岸護岸と川沿い県道 (x ∈ [-23.5m, -27.5m], y = -0.45m)
   * - 3段の石垣・畦道付き段々畑と起伏丘陵 (x ∈ [-27.5m, -66.0m], y = -0.45m -> +4.5m + Z周期起伏 0.8〜2.6m)
   * - 右側：側溝 -> 石積み擁壁(上端 y = +1.18m) -> 段々畑と雑木林丘陵 (y = +1.18m -> +4.6m + Z周期起伏)
   */
  function evaluateNearCorridorY(x, zLocal, spanLen) {
    var ang = ((zLocal / spanLen) * Math.PI * 2.0);
    if (x >= -1.8 && x <= 1.8) {
      return -0.50;
    }
    if (x < -1.8 && x >= -2.4) {
      var ts = (-1.8 - x) / 0.6;
      return -0.50 - 0.02 * ts;
    }
    if (x < -2.4 && x >= -5.2) {
      var bt = (-2.4 - x) / 2.8;
      var bankS = bt * bt * (3.0 - 2.0 * bt);
      var shoulderWave = (1.0 - bt) * 0.08 * Math.sin(ang * 3.0);
      return -0.52 + (-0.85 - (-0.52)) * bankS + shoulderWave;
    }
    if (x < -5.2 && x > -23.5) {
      var rNorm = (-5.2 - x) / 18.3;
      var ch = Math.sin(clamp(rNorm, 0, 1) * Math.PI);
      return -0.85 - 0.77 * Math.pow(ch, 0.58); // 川底 y = -1.62m（水面 y = -0.74m）
    }
    if (x <= -23.5) {
      var revT = clamp((-23.5 - x) / 0.55, 0, 1);
      return -0.85 + (-0.45 - (-0.85)) * revT; // 対岸県道 y = -0.45m
    }
    // 右側（x > +1.8m）
    if (x > 1.8 && x < 2.8) {
      var dt = (x - 1.8) / 1.0;
      return -0.50 - 0.18 * Math.sin(dt * Math.PI); // 側溝 y = -0.68m
    }
    if (x >= 2.8 && x < 3.6) {
      var wt = (x - 2.8) / 0.8;
      return -0.52 + (1.18 - (-0.52)) * wt; // 右石積み擁壁上端 y = +1.18m
    }
    // x ∈ [3.6 .. 16.0]：擁壁上の段々畑下段と周期起伏
    var rt = clamp((x - 3.6) / 12.4, 0, 1);
    var rStep = Math.floor(rt * 2.0) * 0.42 + smoothstep(0.0, 0.25, (rt * 2.0) % 1.0) * 0.42;
    var rUndul = (0.28 * Math.sin(ang * 2.0 + 0.8) + 0.18 * Math.cos(ang * 5.0 - 0.4)) * smoothstep(0.0, 0.45, rt);
    return 1.18 + rStep + rt * 0.35 + rUndul;
  }

  function evaluateMidFarHillsideY(x, zLocal, spanLen) {
    var ang = ((zLocal / spanLen) * Math.PI * 2.0);
    if (x < 0) {
      // 対岸 x ∈ [-27.2 .. -66.0]：3段の石垣・畦道付き段々畑 ＋ 尾根と谷の複合周期起伏（振幅 0.8m〜2.6m）＋ 小支流の切れ込み
      var dist = clamp((-27.2 - x) / 38.8, 0, 1);
      // 3段の石垣テラス（x = -27.5..-42.5m）
      var terraceZone = clamp((-27.4 - x) / 15.0, 0, 1);
      var tScaled = terraceZone * 3.0;
      var tIdx = Math.min(2, Math.floor(tScaled));
      var tFrac = tScaled - tIdx;
      var riser = smoothstep(0.0, 0.22, tFrac); // 急勾配の石垣立ち上がり -> 平坦な田畑面
      var terraceH = (tIdx + riser) * 0.72;     // 0 -> +2.16m の3段テラス

      // 背後里山丘陵の上昇（x < -42m -> +4.2m〜+6.2m）
      var hillZone = clamp((-41.0 - x) / 25.0, 0, 1);
      var hillBase = Math.pow(hillZone, 1.12) * 2.45;

      // 周期 sin(2πz / 115.2 * k) 複合波（尾根と谷のうねり 0.8m〜2.6m ＋ 小支流の切れ込み谷）
      var gully = -0.85 * Math.pow(Math.max(0, Math.sin(ang * 1.0 - 0.9)), 6.0) * smoothstep(0.02, 0.35, dist);
      var ridgeWave = (
        0.95 * Math.sin(ang * 2.0 + dist * 1.4) +
        0.62 * Math.cos(ang * 3.0 - dist * 1.9 + 0.7) +
        0.38 * Math.sin(ang * 5.0 + 1.3)
      ) * (0.28 + 1.05 * smoothstep(0.18, 0.88, dist));

      return -0.45 + terraceH + hillBase + ridgeWave + gully;
    } else {
      // 右窓側里山丘陵 x ∈ [+15.5 .. +62.0]
      var rDist = clamp((x - 15.5) / 46.5, 0, 1);
      var rTerrace = smoothstep(0.0, 0.16, rDist) * 0.55 + smoothstep(0.22, 0.36, rDist) * 0.65;
      var rHill = Math.pow(rDist, 1.05) * 2.35;
      var rWave = (
        0.88 * Math.cos(ang * 2.0 + rDist * 1.6) +
        0.54 * Math.sin(ang * 4.0 - rDist * 1.2) +
        0.32 * Math.cos(ang * 7.0 + 0.5)
      ) * (0.35 + 0.95 * rDist);
      return 2.22 + rTerrace + rHill + rWave;
    }
  }

  function evaluateTerrainCrossSectionY(x, zOpt) {
    var z = zOpt || 0.0;
    if (x < -27.3 || x > 15.8) {
      return evaluateMidFarHillsideY(x, z, 115.2);
    }
    return evaluateNearCorridorY(x, z, 115.2);
  }

  /**
   * 周期 span = 115.2m でZ方向にシームレス接続する1タイル分のスクロール地形ジオメトリ生成
   */
  function createScrollingTerrainTileGeo(THREE, xMin, xMax, spanZ, segX, segZ, mode) {
    var widthX = xMax - xMin;
    var centerX = (xMin + xMax) * 0.5;
    var geo = new THREE.PlaneGeometry(widthX, spanZ, segX, segZ);
    geo.rotateX(-Math.PI * 0.5);
    geo.translate(centerX, 0, 0);

    var pos = geo.attributes.position;
    var uv = geo.attributes.uv;
    var col = new Float32Array(pos.count * 3);

    for (var i = 0; i < pos.count; i++) {
      var tx = pos.getX(i);
      var tz = pos.getZ(i); // -spanZ/2 .. +spanZ/2
      var ang = (tz / spanZ) * Math.PI * 2.0;

      var y = mode === 'near'
        ? evaluateNearCorridorY(tx, tz, spanZ)
        : evaluateMidFarHillsideY(tx, tz, spanZ);
      pos.setY(i, y);

      // シームレス周期UV（タイル境界 -spanZ/2 と +spanZ/2 で整数リピート一致）
      uv.setXY(i, (tx - xMin) / 14.0, ((tz + spanZ * 0.5) / spanZ) * 16.0);

      var cr = 0.92, cg = 0.95, cb = 0.84;
      if (mode === 'near') {
        if (Math.abs(tx) <= 2.15) {
          cr = 0.70; cg = 0.66; cb = 0.62; // バラスト砕石道床
        } else if ((tx < -2.4 && tx >= -5.35) || (tx <= -23.3 && tx >= -24.1)) {
          // 湿った石積み護岸グレー
          var wet = smoothstep(-0.55, -0.85, y);
          cr = 0.62 - 0.22 * wet;
          cg = 0.61 - 0.20 * wet;
          cb = 0.58 - 0.18 * wet;
        } else if (tx < -5.35 && tx > -23.3) {
          // 河道川底の暗緑褐色
          var dT = clamp((-0.74 - y) / 0.90, 0, 1);
          cr = 0.50 - 0.30 * dT;
          cg = 0.56 - 0.28 * dT;
          cb = 0.46 - 0.24 * dT;
        } else if (tx < -24.1) {
          cr = 0.62; cg = 0.62; cb = 0.60; // 県道脇路肩
        } else {
          // 右側黄金秋草＆畦緑ブレンド
          var goldMix = 0.5 + 0.5 * Math.sin(ang * 4.0 + tx * 0.4);
          cr = 0.84 + 0.22 * goldMix;
          cg = 0.92 + 0.04 * goldMix;
          cb = 0.70 - 0.08 * goldMix;
        }
      } else {
        // 中遠景段々畑・里山丘陵：石垣段差グレー・刈り田の黄金土色・濃い畦道緑・小支流暗色の焼き込み
        var fieldPatch = Math.sin(ang * 6.0) * Math.cos((tx * 0.32));
        var isTerraceRiser = false;
        if (tx < 0 && tx > -42.5) {
          var tScaled = clamp((-27.4 - tx) / 15.0, 0, 1) * 3.0;
          var tFrac = tScaled - Math.floor(tScaled);
          if (tFrac < 0.20) isTerraceRiser = true;
        }
        if (isTerraceRiser) {
          // 段々畑の石垣・濃い畦草ライン
          cr = 0.52; cg = 0.55; cb = 0.48;
        } else if (fieldPatch > 0.22 && Math.abs(tx) < 44.0) {
          // 刈り田・秋草の黄金オークル色
          cr = 1.16; cg = 0.98; cb = 0.66;
        } else if (fieldPatch < -0.28 && Math.abs(tx) < 42.0) {
          // 耕起した畑の温かい土褐色
          cr = 0.94; cg = 0.78; cb = 0.58;
        } else {
          // 里山雑木・濃い畦草緑（標高による日向の暖かみ）
          var elev = clamp(y / 5.5, 0, 1);
          cr = 0.76 + 0.24 * elev;
          cg = 0.88 + 0.10 * elev;
          cb = 0.68 + 0.06 * elev;
        }
      }

      col[i * 3] = cr;
      col[i * 3 + 1] = cg;
      col[i * 3 + 2] = cb;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * 車窓外3層空間の構築
   */
  function buildExteriorLandscape(THREE, MAT, TEX, game) {
    game.exteriorGroup = new THREE.Group();
    game.scene.add(game.exteriorGroup);

    var dummy = new THREE.Object3D();
    var span = 115.2;

    // =========================================================================
    // 前景層：左窓から差し込む斜めの日差し領域内に漂う光の微粒子（36個）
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
      depthWrite: false,
      fog: false
    });
    game.sunbeamDustPoints = new THREE.Points(dustGeo, dustMat);
    game.carriageGroup.add(game.sunbeamDustPoints);

    // =========================================================================
    // 1. シームレスZスクロール2タイル地形（近〜中景コリドー 1.0× ＋ 対岸・里山中遠景丘陵 0.48×）
    // =========================================================================
    var nearCorridorGeo = createScrollingTerrainTileGeo(THREE, -27.5, 16.0, span, 48, 64, 'near');
    game.nearTerrainScrollGroup = new THREE.Group();
    for (var nt = -1; nt <= 0; nt++) {
      var nearTile = new THREE.Mesh(nearCorridorGeo, MAT.exteriorTerrain);
      nearTile.position.z = (nt + 0.5) * span - 12.0;
      nearTile.receiveShadow = true;
      game.nearTerrainScrollGroup.add(nearTile);
    }
    game.exteriorGroup.add(game.nearTerrainScrollGroup);

    var farLeftHillGeo = createScrollingTerrainTileGeo(THREE, -66.0, -27.1, span, 36, 48, 'far');
    var farRightHillGeo = createScrollingTerrainTileGeo(THREE, 15.5, 62.0, span, 36, 48, 'far');
    game.midHillTerrainScrollGroup = new THREE.Group();
    for (var ft = -1; ft <= 0; ft++) {
      var fzOff = (ft + 0.5) * span - 12.0;
      var farTileL = new THREE.Mesh(farLeftHillGeo, MAT.exteriorTerrain);
      farTileL.position.z = fzOff;
      farTileL.receiveShadow = true;
      var farTileR = new THREE.Mesh(farRightHillGeo, MAT.exteriorTerrain);
      farTileR.position.z = fzOff;
      farTileR.receiveShadow = true;
      game.midHillTerrainScrollGroup.add(farTileL, farTileR);
    }
    game.exteriorGroup.add(game.midHillTerrainScrollGroup);

    // 線路バラスト道床帯（専用クローンテクスチャで 1.0× 実速度に完全同期UVスクロール）
    var ballastTexSet = window.ProceduralTextures.clonePbrSetWithRepeat(THREE, TEX.ballastGravel, 4, 39);
    game.ballastScrollTextures = ballastTexSet;
    var ballastScrollMat = MAT.ballastBed.clone();
    ballastScrollMat.map = ballastTexSet.map;
    ballastScrollMat.normalMap = ballastTexSet.normalMap;
    ballastScrollMat.roughnessMap = ballastTexSet.roughnessMap;

    var ballastStrip = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 156, 4, 24), ballastScrollMat);
    ballastStrip.rotation.x = -Math.PI * 0.5;
    ballastStrip.position.set(0, -0.492, -14);
    ballastStrip.receiveShadow = true;
    game.exteriorGroup.add(ballastStrip);

    // 左岸・対岸の石積み護岸帯＆右窓側の高い石積み擁壁（上端 y = +1.18m、1.0× 完全同期UVスクロール）
    var masonryScrollTex = window.ProceduralTextures.clonePbrSetWithRepeat(THREE, TEX.stoneBrick, 39, 2);
    game.retainingWallScrollTextures = masonryScrollTex;
    var retainingScrollMat = MAT.stoneMasonry.clone();
    retainingScrollMat.map = masonryScrollTex.map;
    retainingScrollMat.normalMap = masonryScrollTex.normalMap;
    retainingScrollMat.roughnessMap = masonryScrollTex.roughnessMap;

    var masonryWallGeo = createBeveledExtrudeNorm(THREE, 0.95, 1.86, 156, 0.06, 0.03);
    var rightRetainingWall = new THREE.Mesh(masonryWallGeo, retainingScrollMat);
    rightRetainingWall.position.set(3.35, 0.25, -14); // 上端 y = 0.25 + 0.93 = +1.18m！
    rightRetainingWall.receiveShadow = true;
    game.exteriorGroup.add(rightRetainingWall);

    var leftRevetmentGeo = createBeveledExtrudeNorm(THREE, 2.75, 0.42, 156, 0.05, 0.025);
    var leftRevetmentMesh = new THREE.Mesh(leftRevetmentGeo, retainingScrollMat);
    leftRevetmentMesh.position.set(-3.85, -0.78, -14);
    leftRevetmentMesh.rotation.z = 0.13;
    leftRevetmentMesh.receiveShadow = true;
    game.exteriorGroup.add(leftRevetmentMesh);

    // 対岸の川沿い県道アスファルト路面（x = -25.6m, y = -0.432m、0.48× パララックス同期UVスクロール）＋白いガードレール支柱
    if (MAT.countryRoadAsphalt) {
      var roadStrip = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 168, 4, 28), MAT.countryRoadAsphalt);
      roadStrip.rotation.x = -Math.PI * 0.5;
      roadStrip.position.set(-25.65, -0.432, -14);
      roadStrip.receiveShadow = true;
      game.exteriorGroup.add(roadStrip);

      var grBeam = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.22, 168),
        new THREE.MeshStandardMaterial({ color: 0xdad6cc, roughness: 0.55, metalness: 0.25 })
      );
      grBeam.position.set(-23.92, -0.02, -14);
      game.exteriorGroup.add(grBeam);
    }

    // 2. 広い河道水面（x ∈ [-5.2m, -23.5m], 水面高さ y = -0.74m：初期カメラから左窓下1/3に大きくきらめく）
    var riverGeo = new THREE.PlaneGeometry(18.6, 156, 26, 48);
    riverGeo.rotateX(-Math.PI * 0.5);
    game.riverMesh = new THREE.Mesh(riverGeo, MAT.waterRiver);
    game.riverMesh.position.set(-14.35, -0.74, -14);
    game.exteriorGroup.add(game.riverMesh);

    // 水際の白波エッジ帯2本（手前岸 x = -5.42m, 対岸 x = -23.28m, y = -0.728m）
    var foamMat = new THREE.MeshBasicMaterial({
      color: 0xf4ece0,
      transparent: true,
      opacity: 0.36,
      depthWrite: false
    });
    for (var fb = 0; fb < 2; fb++) {
      var fx = fb === 0 ? -5.42 : -23.28;
      var foamStrip = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 156, 2, 32), foamMat);
      foamStrip.rotation.x = -Math.PI * 0.5;
      foamStrip.position.set(fx, -0.728, -14);
      game.exteriorGroup.add(foamStrip);
    }

    // 浅瀬の小石州（中州メッシュ8個、y = -0.75m）
    var shoalGeo = new THREE.ConeGeometry(1.55, 0.26, 12, 1);
    shoalGeo.scale(0.62, 1.0, 2.45);
    game.shoalInstanced = new THREE.InstancedMesh(shoalGeo, MAT.ballastBed.clone(), 8);
    game.shoalTransformList = [];
    for (var sh = 0; sh < 8; sh++) {
      var sx = (sh % 2 === 0) ? (-6.8 - (sh % 3) * 0.65) : (-21.5 + (sh % 3) * 0.55);
      var sz = -56 + sh * 14.4;
      var ssc = 0.85 + (sh % 3) * 0.24;
      game.shoalTransformList.push({ x: sx, z: sz, scale: ssc, rot: (sh % 2) * 0.14 - 0.07 });
    }
    game.exteriorGroup.add(game.shoalInstanced);

    // 3. I型レール断面 ExtrudeGeometry 2本 ＋ 枕木72本 ＋ タイプレート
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
    railL.position.set(-0.55, -0.46, 0);
    var railR = new THREE.Mesh(railGeo, MAT.metalStainless);
    railR.position.set(0.55, -0.46, 0);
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
      dummy.position.set(0, -0.51, slz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      game.sleeperInstanced.setMatrixAt(sl, dummy.matrix);
      game.tiePlateInstanced.setMatrixAt(sl, dummy.matrix);
    }
    game.exteriorGroup.add(game.sleeperInstanced, game.tiePlateInstanced);

    // =========================================================================
    // 4. 圧倒的な走行感（オプティカルフロー）を生む窓際近景レイヤー（1.0× 実速度スクロール）
    // =========================================================================

    // 4a. 線路脇防護柵・古レール柵（片側48本＝計96本、間隔 2.4m、y = -0.50m -> +1.16m：窓下縁から18cm上まで先端が覗き高速通過）
    var fencePostParts = [];
    var postStem = new THREE.BoxGeometry(0.055, 1.68, 0.065);
    postStem.translate(0, 0.33, 0);
    var postFlange = new THREE.BoxGeometry(0.085, 1.66, 0.022);
    postFlange.translate(0, 0.33, 0);
    var postCap = new THREE.BoxGeometry(0.095, 0.04, 0.085);
    postCap.translate(0, 1.16, 0);
    fencePostParts.push(postStem, postFlange, postCap);
    var fencePostGeo = mergeBufferGeometries(THREE, fencePostParts, false);
    var rustyFenceMat = new THREE.MeshStandardMaterial({
      color: 0x5e463a,
      roughness: 0.78,
      metalness: 0.48,
      envMapIntensity: 0.55
    });
    game.fencePostInstanced = new THREE.InstancedMesh(fencePostGeo, rustyFenceMat, 96);
    game.fencePostList = [];
    for (var fSide = -1; fSide <= 1; fSide += 2) {
      for (var fp = 0; fp < 48; fp++) {
        game.fencePostList.push({
          x: fSide * 2.18,
          z: -58.0 + fp * 2.4
        });
      }
      // 横ケーブル2本（y = 0.76m, y = 1.06m）
      for (var cw = 0; cw < 2; cw++) {
        var cableGeo = new THREE.CylinderGeometry(0.007, 0.007, 152, 6);
        cableGeo.rotateX(Math.PI * 0.5);
        var cableMesh = new THREE.Mesh(cableGeo, new THREE.MeshStandardMaterial({ color: 0x454a50, roughness: 0.55, metalness: 0.65 }));
        cableMesh.position.set(fSide * 2.18, cw === 0 ? 0.76 : 1.06, -14);
        game.exteriorGroup.add(cableMesh);
      }
    }
    game.exteriorGroup.add(game.fencePostInstanced);

    // 4b. トラス鉄骨架線柱12基（間隔 9.6m、castShadow = true で車内にリズミカルな通過影を落とす）＋カテナリー弛み架線束
    var catPoleGeo = createCatenaryPoleGeometry(THREE);
    game.catenaryPoleInstanced = new THREE.InstancedMesh(catPoleGeo, MAT.catenarySteel.clone(), 12);
    game.catenaryPoleInstanced.castShadow = true;
    game.catenaryPoleInstanced.receiveShadow = true;

    var catWireSpanGeo = createCatenaryWireSpanGeometry(THREE, 9.6);
    var wireMat = new THREE.MeshBasicMaterial({ color: 0x262c32 });
    game.catenaryWireSpanInstanced = new THREE.InstancedMesh(catWireSpanGeo, wireMat.clone(), 12);

    game.catenaryBaseZ = [];
    for (var cp = 0; cp < 12; cp++) {
      game.catenaryBaseZ.push(-58.0 + cp * 9.6);
    }
    game.exteriorGroup.add(game.catenaryPoleInstanced, game.catenaryWireSpanInstanced);

    var contactWireGeo = new THREE.CylinderGeometry(0.009, 0.009, 152, 6);
    contactWireGeo.rotateX(Math.PI * 0.5);
    var contactWire = new THREE.Mesh(contactWireGeo, wireMat);
    contactWire.position.set(0, 3.32, -14);
    game.exteriorGroup.add(contactWire);

    // 4c. 2灯式鉄道信号機マスト（3基、高さ 2.45m、遮光フード付き青緑 #38e89c ／橙 #ff9e32 発光レンズ）
    var sigBodyParts = [];
    var sigMast = new THREE.CylinderGeometry(0.065, 0.075, 3.05, 12);
    sigMast.translate(0, 1.00, 0);
    var sigBase = new THREE.BoxGeometry(0.34, 0.35, 0.34);
    sigBase.translate(0, -0.38, 0);
    var sigHead = createBeveledExtrudeNorm(THREE, 0.32, 0.68, 0.14, 0.14, 0.015);
    sigHead.translate(0, 2.22, 0.08);
    // 黒い遮光サンバイザーフード2個
    var hoodTop = new THREE.CylinderGeometry(0.095, 0.095, 0.22, 12, 1, true, 0, Math.PI);
    hoodTop.rotateZ(Math.PI * 0.5);
    hoodTop.rotateX(Math.PI * 0.5);
    hoodTop.translate(0, 2.38, 0.20);
    var hoodBot = hoodTop.clone();
    hoodBot.translate(0, -0.30, 0);
    sigBodyParts.push(sigMast, sigBase, sigHead, hoodTop, hoodBot);
    for (var rung = 0; rung < 7; rung++) {
      var ladderRung = new THREE.BoxGeometry(0.20, 0.02, 0.12);
      ladderRung.translate(0, 0.05 + rung * 0.32, -0.09);
      sigBodyParts.push(ladderRung);
    }
    var signalMastGeo = mergeBufferGeometries(THREE, sigBodyParts, false);
    var signalDarkMat = new THREE.MeshStandardMaterial({ color: 0x22262b, roughness: 0.64, metalness: 0.45 });
    var lensGeo = new THREE.CircleGeometry(0.078, 16);
    var greenLensMat = new THREE.MeshBasicMaterial({ color: 0x38e89c });
    var amberLensMat = new THREE.MeshBasicMaterial({ color: 0xff9e32 });

    game.signalMastGroups = [];
    var signalBaseZs = [-42.0, -4.0, 34.0];
    for (var sg = 0; sg < 3; sg++) {
      var sigGrp = new THREE.Group();
      var sBodyMesh = new THREE.Mesh(signalMastGeo, signalDarkMat);
      sBodyMesh.castShadow = true;
      var lensTop = new THREE.Mesh(lensGeo, sg === 1 ? amberLensMat : new THREE.MeshBasicMaterial({ color: 0x161a18 }));
      lensTop.position.set(0, 2.38, 0.165);
      var lensBot = new THREE.Mesh(lensGeo, sg === 1 ? new THREE.MeshBasicMaterial({ color: 0x161a18 }) : greenLensMat);
      lensBot.position.set(0, 2.08, 0.165);
      sigGrp.add(sBodyMesh, lensTop, lensBot);
      game.exteriorGroup.add(sigGrp);
      game.signalMastGroups.push({ group: sigGrp, x: -2.48, baseZ: signalBaseZs[sg] });
    }

    // 4d. 線路脇リレー機器箱（6基、塗装鋼板 高さ y = -0.50 -> +1.35m）
    var relayParts = [];
    var relayLegs = new THREE.BoxGeometry(0.56, 0.62, 0.38);
    relayLegs.translate(0, -0.20, 0);
    var relayBox = createBeveledExtrudeNorm(THREE, 0.72, 1.16, 0.46, 0.025, 0.01);
    relayBox.translate(0, 0.68, 0);
    var relayRoof = createBeveledExtrudeNorm(THREE, 0.80, 0.08, 0.54, 0.02, 0.01);
    relayRoof.rotateZ(0.06);
    relayRoof.translate(0, 1.30, 0);
    relayParts.push(relayLegs, relayBox, relayRoof);
    var relayGeo = mergeBufferGeometries(THREE, relayParts, false);
    var relaySteelMat = new THREE.MeshStandardMaterial({
      color: 0x9aa69e,
      roughness: 0.54,
      metalness: 0.32,
      envMapIntensity: 0.65
    });
    game.relayBoxInstanced = new THREE.InstancedMesh(relayGeo, relaySteelMat, 6);
    game.relayBoxList = [];
    for (var rb2 = 0; rb2 < 6; rb2++) {
      var rbLeft = (rb2 % 3 !== 2);
      game.relayBoxList.push({
        x: rbLeft ? -2.46 : 2.44,
        z: -51.0 + rb2 * 19.2,
        rotY: rbLeft ? (Math.PI * 0.5) : (-Math.PI * 0.5)
      });
    }
    game.exteriorGroup.add(game.relayBoxInstanced);

    // =========================================================================
    // 5. 非球体3樹種・多房クラスタ樹木（左岸近景樹木 x > -6.5m に castShadow = true を付与して動く木漏れ日を生成！）
    // =========================================================================
    var spAGeo = createTreeSpeciesGeometries(THREE, 'A');
    var spBGeo = createTreeSpeciesGeometries(THREE, 'B');
    var spCGeo = createTreeSpeciesGeometries(THREE, 'C');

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

    game.treeSpeciesGroups = [];
    var tmpColor = new THREE.Color();

    // 5a. 左岸近景の木漏れ日シャドウ投影樹木（x ∈ [-4.9m, -3.3m]、計12本：Aケヤキ7本 ＋ B紅葉モミジ5本、castShadow = true）
    var shadowTreeConfigs = [
      { geo: spAGeo, count: 7, offset: 0.0, colors: [0x2d5e32, 0x3f7538, 0x4e823c] },
      { geo: spBGeo, count: 5, offset: 4.8, colors: [0xd9822b, 0xc96428, 0xe09634] }
    ];
    for (var stc = 0; stc < shadowTreeConfigs.length; stc++) {
      var scfg = shadowTreeConfigs[stc];
      var sTrunk = new THREE.InstancedMesh(scfg.geo.trunkGeo, MAT.woodSleeper.clone(), scfg.count);
      var sCanopy = new THREE.InstancedMesh(scfg.geo.canopyGeo, makeFoliageInstancedMat(), scfg.count);
      sTrunk.castShadow = true;
      sCanopy.castShadow = true;
      sCanopy.receiveShadow = true;

      var sItems = [];
      for (var sti = 0; sti < scfg.count; sti++) {
        var stSeed = stc * 50 + sti + 1;
        var stx = -3.45 - hash1(stSeed * 5.3) * 1.45;
        var stz = -56.0 + scfg.offset + (sti / scfg.count) * span;
        var sty = evaluateNearCorridorY(stx, stz, span) - 0.08;
        sItems.push({
          x: stx, y: sty, z: stz,
          sx: 0.90 + hash1(stSeed * 11.7) * 0.36,
          sy: 0.94 + hash1(stSeed * 17.1) * 0.34,
          sz: 0.90 + hash1(stSeed * 23.3) * 0.36,
          rotY: hash1(stSeed * 29.9) * Math.PI * 2.0,
          tiltZ: (hash1(stSeed * 37.1) - 0.5) * 0.10,
          speedMul: 1.0
        });
        tmpColor.setHex(scfg.colors[sti % scfg.colors.length]);
        sCanopy.setColorAt(sti, tmpColor);
      }
      if (sCanopy.instanceColor) sCanopy.instanceColor.needsUpdate = true;
      game.exteriorGroup.add(sTrunk, sCanopy);
      game.treeSpeciesGroups.push({ trunkInst: sTrunk, canopyInst: sCanopy, items: sItems });
    }

    // 5b. 対岸段丘・右側里山の樹木群（計54本、0.48× パララックス地形と完全同期して地面から滑らない）
    var hillTreeConfigs = [
      { key: 'A', count: 18, geo: spAGeo, colors: [0x2d5e32, 0x3f7538, 0x4e823c, 0x34663a] },
      { key: 'B', count: 18, geo: spBGeo, colors: [0xd9822b, 0xc96428, 0xb84a2e, 0xe09634] },
      { key: 'C', count: 18, geo: spCGeo, colors: [0x1d3b28, 0x244530, 0x1a3424, 0x284b34] }
    ];
    var globalTreeIdx = 100;
    for (var tc = 0; tc < hillTreeConfigs.length; tc++) {
      var cfg = hillTreeConfigs[tc];
      var trunkInst = new THREE.InstancedMesh(cfg.geo.trunkGeo, MAT.woodSleeper.clone(), cfg.count);
      var canopyInst = new THREE.InstancedMesh(cfg.geo.canopyGeo, makeFoliageInstancedMat(), cfg.count);
      trunkInst.castShadow = false;
      canopyInst.castShadow = false;
      canopyInst.receiveShadow = true;

      var items = [];
      for (var ti2 = 0; ti2 < cfg.count; ti2++) {
        globalTreeIdx++;
        var isLeft = (globalTreeIdx % 3 !== 0);
        var tx2 = isLeft
          ? (-28.2 - hash1(globalTreeIdx * 7.7) * 28.0)
          : (16.5 + hash1(globalTreeIdx * 9.3) * 26.0);
        var tz2 = -57.6 + (ti2 / cfg.count) * span + (hash1(globalTreeIdx * 13.1) - 0.5) * 3.0;
        var ty2 = evaluateMidFarHillsideY(tx2, tz2 + 12.0, span) - 0.12;

        items.push({
          x: tx2, y: ty2, z: tz2,
          sx: 0.80 + hash1(globalTreeIdx * 17.3) * 0.58,
          sy: 0.82 + hash1(globalTreeIdx * 23.7) * 0.56,
          sz: 0.80 + hash1(globalTreeIdx * 29.1) * 0.58,
          rotY: hash1(globalTreeIdx * 31.9) * Math.PI * 2.0,
          tiltZ: (hash1(globalTreeIdx * 37.3) - 0.5) * 0.10,
          speedMul: 0.48
        });

        tmpColor.setHex(cfg.colors[ti2 % cfg.colors.length]);
        canopyInst.setColorAt(ti2, tmpColor);
      }
      if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
      game.exteriorGroup.add(trunkInst, canopyInst);
      game.treeSpeciesGroups.push({ trunkInst: trunkInst, canopyInst: canopyInst, items: items });
    }

    // 6. 窓高さまで穂先が揺れる川岸ススキ・竹笹ブッシュ帯（48株 -> 84株：うち36株を高い土手肩 x=-2.55..-3.9m に配置し穂先 y=1.05..1.65m へ到達）
    var bushCount = 84;
    var bushGeo = createRiverbankBushGeometry(THREE);
    var bushMat = makeFoliageInstancedMat();
    game.bushInstanced = new THREE.InstancedMesh(bushGeo, bushMat, bushCount);
    game.bushTransformList = [];
    var bushPalette = [0xc8a456, 0x8e9448, 0xd8b262, 0x6e8240];

    for (var bi = 0; bi < bushCount; bi++) {
      var bx2, bsy;
      if (bi < 36) {
        // 窓すぐ外の高い土手肩（穂先が y = 1.05 .. 1.65m に達し逆光で車窓下部を高速通過）
        bx2 = -2.55 - hash1(bi * 4.3 + 200) * 1.35;
        bsy = 1.04 + hash1(bi * 15.7) * 0.42;
      } else if (bi < 68) {
        bx2 = -3.9 - hash1(bi * 5.1 + 310) * 1.45;
        bsy = 0.85 + hash1(bi * 15.7) * 0.48;
      } else {
        // 右窓の擁壁上端肩（y = +1.18m 上に茂るススキ）
        bx2 = 3.85 + hash1(bi * 6.7 + 420) * 2.4;
        bsy = 0.82 + hash1(bi * 15.7) * 0.44;
      }
      var bz2 = -57.6 + (bi / bushCount) * span + (hash1(bi * 8.9) - 0.5) * 1.2;
      var by2 = evaluateNearCorridorY(bx2, bz2 + 12.0, span) - 0.05;
      var bsx = 0.78 + hash1(bi * 12.1) * 0.56;
      var brot = hash1(bi * 19.3) * Math.PI * 2.0;
      var btilt = (hash1(bi * 22.9) - 0.5) * 0.14;
      game.bushTransformList.push({ x: bx2, y: by2, z: bz2, sx: bsx, sy: bsy, rotY: brot, tiltZ: btilt });

      tmpColor.setHex(bushPalette[bi % bushPalette.length]);
      game.bushInstanced.setColorAt(bi, tmpColor);
    }
    if (game.bushInstanced.instanceColor) game.bushInstanced.instanceColor.needsUpdate = true;
    game.exteriorGroup.add(game.bushInstanced);

    // 7. 川岸自然岩（56個）
    var rockCount = 56;
    var rockGeo = new THREE.DodecahedronGeometry(0.36, 1);
    game.rockInstanced = new THREE.InstancedMesh(rockGeo, MAT.stoneMasonry.clone(), rockCount);
    game.rockTransformList = [];
    for (var r = 0; r < rockCount; r++) {
      var rx = (r % 3 !== 0) ? (-4.85 - (r % 4) * 0.28) : (2.35 + (r % 3) * 0.18);
      var rz = -56 + r * 2.05;
      var ry = evaluateNearCorridorY(rx, rz + 12.0, span) + 0.05;
      var rsc = 0.52 + ((r * 19) % 9) * 0.11;
      game.rockTransformList.push({ x: rx, y: ry, z: rz, scale: rsc, rot: r * 0.7 });
    }
    game.exteriorGroup.add(game.rockInstanced);

    // 8. 駅到着時の立体駅ホーム
    game.stationPlatformGroup = new THREE.Group();
    var platDeck = new THREE.Mesh(createBeveledExtrudeNorm(THREE, 2.5, 0.82, 15.0, 0.06, 0.03), MAT.stoneMasonry);
    platDeck.position.set(-3.35, -0.22, 0);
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
    // 9. 4種の日本沿線建築バリエーション計28棟（0.48× パララックス、中遠景スクロール丘陵と完全同期固定）
    //    Type0:伝統二階民家(8棟), Type1:切妻平屋農家＋土蔵ペア(7組), Type2:錆トタン町工場・倉庫(6棟), Type3:段違い屋根郊外住宅(7棟)
    //    夕暮れ窓明かり(#ffb85c)は全窓の約40%のみにランダム点灯、周囲に生垣・電柱を配置
    // =========================================================================
    var houseCounts = [8, 7, 6, 7]; // 合計 28棟
    var houseSlots = [];
    for (var hSlot = 0; hSlot < 28; hSlot++) {
      var hLeft = (hSlot % 4 !== 3); // 左側対岸 21棟、右側里山 7棟
      var hx = hLeft
        ? (-29.0 - hash1(hSlot * 6.7 + 11) * 21.5)
        : (18.2 + hash1(hSlot * 9.1 + 37) * 21.0);
      var hz = -57.6 + (hSlot / 28.0) * span + (hash1(hSlot * 13.7) - 0.5) * 2.2;
      var hy = evaluateMidFarHillsideY(hx, hz + 12.0, span) - 0.08;
      var hsc = 0.78 + hash1(hSlot * 17.3) * 0.34;
      var hrot = (hLeft ? 0.0 : Math.PI) + (hash1(hSlot * 21.7) - 0.5) * 0.42;
      houseSlots.push({ x: hx, y: hy, z: hz, scale: hsc, rotY: hrot, seed: hSlot });
    }

    var darkTrimMat = new THREE.MeshStandardMaterial({ color: 0x302925, roughness: 0.84, metalness: 0.08 });
    var litWindowMat = new THREE.MeshBasicMaterial({ color: 0xffb85c });
    var darkWindowMat = new THREE.MeshStandardMaterial({ color: 0x1e252e, roughness: 0.25, metalness: 0.35, envMapIntensity: 0.85 });

    game.houseTypeBatches = [];
    var slotCursor = 0;

    for (var tId = 0; tId < 4; tId++) {
      var cnt = houseCounts[tId];
      var hGeos = createJapaneseHouseTypeGeometries(THREE, tId);

      // 壁マテリアル（Type 0,1 は漆喰×焼杉PBR、Type 2,3 はアースカラーモルタル/板壁で真っ白を完全禁止）
      var wallMat;
      if (tId === 0 || tId === 1) {
        wallMat = (MAT.houseWallTimberPlaster || MAT.stoneMasonry).clone();
      } else {
        wallMat = new THREE.MeshStandardMaterial({
          map: TEX.wallWainscotPanel.map,
          normalMap: TEX.wallWainscotPanel.normalMap,
          normalScale: new THREE.Vector2(0.75, 0.75),
          roughness: 0.88,
          metalness: 0.02
        });
      }

      // 屋根マテリアル（Type 2 は波板錆トタン、他は和瓦 roofKawaraTile）
      var roofMat = (tId === 2 && MAT.corrugatedRustRoof)
        ? MAT.corrugatedRustRoof.clone()
        : (MAT.roofKawaraTile || MAT.stoneMasonry).clone();

      var wallInst = new THREE.InstancedMesh(hGeos.wallGeo, wallMat, cnt);
      var roofInst = new THREE.InstancedMesh(hGeos.roofGeo, roofMat, cnt);
      var darkInst = new THREE.InstancedMesh(hGeos.darkGeo, darkTrimMat.clone(), cnt);
      wallInst.receiveShadow = true;
      roofInst.receiveShadow = true;

      // 約80%の家に「約半分の窓だけ点灯（80% × 50% = 全体窓の約40%点灯）」、残り20%の家は完全消灯にして自然な生活感を演出
      var litSubset = [];
      var unlitSubset = [];
      var transforms = [];

      var wallPalette = tId === 2
        ? [0xa6a298, 0x969a94, 0xb0a696]
        : (tId === 3 ? [0xc2b298, 0x9aa392, 0xa89478, 0xb8a88e] : [0xffffff, 0xf5efe6, 0xebe3d5]);
      var roofPalette = tId === 2
        ? [0x8f4b38, 0x466862, 0x7a4436] // 赤錆トタン／青緑トタン
        : [0xffffff, 0xe8edf2, 0xdce2e8];

      for (var ci = 0; ci < cnt; ci++) {
        var slObj = houseSlots[(slotCursor * 3 + tId * 5) % houseSlots.length];
        slotCursor++;
        var hasLights = (ci % 5 !== 3); // 80%の棟で半分の窓が点灯 => 全窓の約40%点灯
        var item = {
          x: slObj.x,
          y: slObj.y,
          z: slObj.z,
          scale: slObj.scale,
          rotY: slObj.rotY,
          hasLights: hasLights
        };
        transforms.push(item);
        if (hasLights) litSubset.push(item);
        else unlitSubset.push(item);

        tmpColor.setHex(wallPalette[ci % wallPalette.length]);
        wallInst.setColorAt(ci, tmpColor);
        tmpColor.setHex(roofPalette[ci % roofPalette.length]);
        roofInst.setColorAt(ci, tmpColor);
      }
      if (wallInst.instanceColor) wallInst.instanceColor.needsUpdate = true;
      if (roofInst.instanceColor) roofInst.instanceColor.needsUpdate = true;

      var litWinInst = litSubset.length > 0
        ? new THREE.InstancedMesh(hGeos.partialLitWinGeo, litWindowMat.clone(), litSubset.length)
        : null;
      var partialDarkWinInst = litSubset.length > 0
        ? new THREE.InstancedMesh(hGeos.partialDarkWinGeo, darkWindowMat.clone(), litSubset.length)
        : null;
      var fullDarkWinInst = unlitSubset.length > 0
        ? new THREE.InstancedMesh(hGeos.allDarkWinGeo, darkWindowMat.clone(), unlitSubset.length)
        : null;

      game.exteriorGroup.add(wallInst, roofInst, darkInst);
      if (litWinInst) game.exteriorGroup.add(litWinInst);
      if (partialDarkWinInst) game.exteriorGroup.add(partialDarkWinInst);
      if (fullDarkWinInst) game.exteriorGroup.add(fullDarkWinInst);

      game.houseTypeBatches.push({
        wallInst: wallInst,
        roofInst: roofInst,
        darkInst: darkInst,
        litWinInst: litWinInst,
        partialDarkWinInst: partialDarkWinInst,
        fullDarkWinInst: fullDarkWinInst,
        transforms: transforms,
        litSubset: litSubset,
        unlitSubset: unlitSubset
      });
    }

    // 家屋周辺の生垣（18基）と木製電柱（16本、0.48× パララックス）
    var hedgeGeo = createBeveledExtrudeNorm(THREE, 0.75, 1.15, 3.6, 0.22, 0.08);
    hedgeGeo.translate(0, 0.45, 0);
    var hedgeMat = new THREE.MeshStandardMaterial({
      map: TEX.foliageTree.map,
      normalMap: TEX.foliageTree.normalMap,
      color: 0x2d4f2e,
      roughness: 0.90
    });
    game.hedgeInstanced = new THREE.InstancedMesh(hedgeGeo, hedgeMat, 18);
    game.hedgeList = [];
    for (var hg = 0; hg < 18; hg++) {
      var refH = houseSlots[hg];
      game.hedgeList.push({
        x: refH.x + (refH.x < 0 ? 2.45 : -2.45),
        y: refH.y,
        z: refH.z + 0.4,
        rotY: refH.rotY
      });
    }
    game.exteriorGroup.add(game.hedgeInstanced);

    var uPoleParts = [];
    var uShaft = new THREE.CylinderGeometry(0.11, 0.16, 7.2, 8);
    uShaft.translate(0, 3.4, 0);
    var uArmA = new THREE.BoxGeometry(1.35, 0.09, 0.09);
    uArmA.translate(0, 6.45, 0);
    var uArmB = new THREE.BoxGeometry(1.10, 0.08, 0.08);
    uArmB.translate(0, 5.85, 0);
    uPoleParts.push(uShaft, uArmA, uArmB);
    var utilityPoleGeo = mergeBufferGeometries(THREE, uPoleParts, false);
    game.utilityPoleInstanced = new THREE.InstancedMesh(utilityPoleGeo, MAT.woodSleeper.clone(), 16);
    game.utilityPoleList = [];
    for (var up = 0; up < 16; up++) {
      var upZ = -56.0 + (up / 16.0) * span;
      var upX = (up % 4 !== 3) ? -27.2 : 17.0;
      var upY = evaluateMidFarHillsideY(upX, upZ + 12.0, span) - 0.25;
      game.utilityPoleList.push({ x: upX, y: upY, z: upZ });
    }
    game.exteriorGroup.add(game.utilityPoleInstanced);

    // 10. 対岸のワーレントラス鉄橋（新河道幅 x = -5.2 .. -23.5m・水面 y = -0.74m に整合）
    game.distantBridgeGroup = new THREE.Group();
    var bridgeTrussParts = [];
    function addTrussBox(w, h, d, x, y, z, rz) {
      var g = new THREE.BoxGeometry(w, h, d);
      if (rz) g.rotateZ(rz);
      g.translate(x, y, z);
      bridgeTrussParts.push(g);
    }
    for (var sideZ = -1.2; sideZ <= 1.2; sideZ += 2.4) {
      addTrussBox(20.6, 0.24, 0.22, -14.4, 1.45, sideZ, 0);
      addTrussBox(18.8, 0.22, 0.22, -14.4, 3.55, sideZ, 0);
      for (var dIdx = 0; dIdx < 8; dIdx++) {
        var dx = -23.2 + dIdx * 2.48;
        addTrussBox(2.95, 0.16, 0.16, dx, 2.50, sideZ, (dIdx % 2 === 0) ? 0.72 : -0.72);
      }
    }
    for (var cb2 = -22; cb2 <= -7; cb2 += 3.0) {
      addTrussBox(0.18, 0.16, 2.5, cb2, 3.55, 0, 0);
      addTrussBox(0.24, 0.20, 2.6, cb2, 1.42, 0, 0);
    }
    var bridgeSteelMat = new THREE.MeshStandardMaterial({ color: 0x3b5249, roughness: 0.58, metalness: 0.55 });
    var bridgeSteelMesh = new THREE.Mesh(mergeBufferGeometries(THREE, bridgeTrussParts, false), bridgeSteelMat);
    game.distantBridgeGroup.add(bridgeSteelMesh);

    for (var bp2 = 0; bp2 < 2; bp2++) {
      var pier = new THREE.Mesh(createBeveledExtrudeNorm(THREE, 1.1, 3.6, 3.0, 0.16, 0.06), MAT.stoneMasonry);
      pier.position.set(bp2 === 0 ? -9.5 : -19.5, -0.30, 0);
      game.distantBridgeGroup.add(pier);
    }
    game.distantBridgeBaseZ = -52.0;
    game.distantBridgeGroup.position.set(0, 0, game.distantBridgeBaseZ);
    game.exteriorGroup.add(game.distantBridgeGroup);

    // 11. 遠景の山並み2層（第1稜線 0.16× ／ 第2遠山脈 0.05×）
    var ridgeSpan = 220;
    game.nearRidgeGroup = new THREE.Group();
    game.farMountainGroup = new THREE.Group();

    for (var tile = -1; tile <= 0; tile++) {
      var zOff = (tile + 0.5) * ridgeSpan;
      var nrL = createMountainRidgeMesh(THREE, -68, ridgeSpan, 6.5, 15.8, 0x24383d, 0x3d5857, 1.4);
      nrL.position.z = zOff;
      var nrR = createMountainRidgeMesh(THREE, 64, ridgeSpan, 5.5, 13.4, 0x263a40, 0x3a5256, 3.9);
      nrR.position.z = zOff;
      game.nearRidgeGroup.add(nrL, nrR);

      var fmL = createMountainRidgeMesh(THREE, -112, ridgeSpan, 13.5, 28.5, 0x384963, 0xe29760, 2.7);
      fmL.position.z = zOff;
      var fmR = createMountainRidgeMesh(THREE, 106, ridgeSpan, 12.0, 24.0, 0x3a4b66, 0xc98862, 5.2);
      fmR.position.z = zOff;
      game.farMountainGroup.add(fmL, fmR);
    }
    game.exteriorGroup.add(game.nearRidgeGroup, game.farMountainGroup);

    updateExteriorScroll(game, 0.0);
  }

  /**
   * 毎フレームの車窓外スクロール＆背景つり革37本更新
   */
  function updateExteriorScroll(game, dt) {
    var THREE = game.THREE;
    var scrollSpeed = 12.5 * game.state.trainSpeed;
    game.state.worldScrollZ += scrollSpeed * dt;
    var wz = game.state.worldScrollZ;
    var span = 115.2;

    // 1. 前景ダスト粒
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

    // 2. 前後2タイルのシームレスZスクロール地形（近中景コリドー 1.0×、対岸・里山丘陵 0.48×）
    //    オブジェクト群は z = baseZ - wz (-Z方向) へ移動するため、タイルも -(wz % span) + span 方向へスクロール＆ラップ
    if (game.nearTerrainScrollGroup) {
      var nearShift = wz % span;
      if (nearShift < 0) nearShift += span;
      game.nearTerrainScrollGroup.position.z = span - nearShift;
    }
    if (game.midHillTerrainScrollGroup) {
      var hillShift = (wz * 0.48) % span;
      if (hillShift < 0) hillShift += span;
      game.midHillTerrainScrollGroup.position.z = span - hillShift;
    }

    // 3. バラスト道床・右石積み擁壁・対岸県道・水面の完全同期UVスクロール
    if (game.ballastScrollTextures) {
      var bOff = -(wz / 4.0) % 1.0;
      game.ballastScrollTextures.map.offset.y = bOff;
      game.ballastScrollTextures.normalMap.offset.y = bOff;
      game.ballastScrollTextures.roughnessMap.offset.y = bOff;
    }
    if (game.retainingWallScrollTextures) {
      var wOff = -(wz / 4.0) % 1.0;
      game.retainingWallScrollTextures.map.offset.x = wOff;
      game.retainingWallScrollTextures.normalMap.offset.x = wOff;
      game.retainingWallScrollTextures.roughnessMap.offset.x = wOff;
    }
    if (game.TEX && game.TEX.countryRoadAsphalt) {
      var rOff = -((wz * 0.48) / 12.0) % 1.0;
      game.TEX.countryRoadAsphalt.map.offset.y = rOff;
      game.TEX.countryRoadAsphalt.normalMap.offset.y = rOff;
      game.TEX.countryRoadAsphalt.roughnessMap.offset.y = rOff;
    }
    if (game.TEX && game.TEX.waterRiver) {
      game.TEX.waterRiver.map.offset.y -= dt * 0.85 * game.state.trainSpeed;
      game.TEX.waterRiver.normalMap.offset.y -= dt * 0.92 * game.state.trainSpeed;
      game.TEX.waterRiver.normalMap.offset.x = Math.sin(game.elapsed * 0.35) * 0.04;
      if (game.TEX.waterWaveSecondary) {
        game.TEX.waterWaveSecondary.normalMap.offset.y -= dt * 1.28 * game.state.trainSpeed;
        game.TEX.waterWaveSecondary.normalMap.offset.x = -Math.cos(game.elapsed * 0.48) * 0.06;
      }
    }

    if (game.stationPlatformGroup.position.z > -45) {
      game.stationPlatformGroup.position.z -= scrollSpeed * dt;
    }

    var dummy = new THREE.Object3D();

    function wrapZ(baseZ, scrollAmount, spanLen, centerOffset) {
      var z = ((baseZ - scrollAmount + centerOffset) % spanLen);
      if (z < 0) z += spanLen;
      return z - centerOffset;
    }

    // 枕木＆犬釘プレート（1.0×）
    for (var i = 0; i < game.sleeperBaseZ.length; i++) {
      var sz = wrapZ(game.sleeperBaseZ[i], wz, span, 64);
      dummy.position.set(0, -0.51, sz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      game.sleeperInstanced.setMatrixAt(i, dummy.matrix);
      game.tiePlateInstanced.setMatrixAt(i, dummy.matrix);
    }
    game.sleeperInstanced.instanceMatrix.needsUpdate = true;
    game.tiePlateInstanced.instanceMatrix.needsUpdate = true;

    // 線路脇古レール防護柵96本（1.0×）
    if (game.fencePostInstanced) {
      for (var fp = 0; fp < game.fencePostList.length; fp++) {
        var fItem = game.fencePostList[fp];
        var fz = wrapZ(fItem.z, wz, span, 58);
        dummy.position.set(fItem.x, -0.50, fz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        game.fencePostInstanced.setMatrixAt(fp, dummy.matrix);
      }
      game.fencePostInstanced.instanceMatrix.needsUpdate = true;
    }

    // トラス架線柱12基 ＋ 柱間カテナリー弛み架線12スパン（1.0×）
    for (var cp = 0; cp < game.catenaryBaseZ.length; cp++) {
      var cz = wrapZ(game.catenaryBaseZ[cp], wz, span, 58);
      dummy.position.set(-2.35, 0.08, cz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      game.catenaryPoleInstanced.setMatrixAt(cp, dummy.matrix);

      if (game.catenaryWireSpanInstanced) {
        dummy.position.set(0, 0.08, cz);
        dummy.updateMatrix();
        game.catenaryWireSpanInstanced.setMatrixAt(cp, dummy.matrix);
      }
    }
    game.catenaryPoleInstanced.instanceMatrix.needsUpdate = true;
    if (game.catenaryWireSpanInstanced) {
      game.catenaryWireSpanInstanced.instanceMatrix.needsUpdate = true;
    }

    // 鉄道信号機マスト3基 ＆ リレー機器箱6基（1.0×）
    if (game.signalMastGroups) {
      for (var sg = 0; sg < game.signalMastGroups.length; sg++) {
        var smObj = game.signalMastGroups[sg];
        smObj.group.position.set(smObj.x, 0.0, wrapZ(smObj.baseZ, wz, span, 58));
      }
    }
    if (game.relayBoxInstanced) {
      for (var rbi = 0; rbi < game.relayBoxList.length; rbi++) {
        var rItem = game.relayBoxList[rbi];
        dummy.position.set(rItem.x, 0.0, wrapZ(rItem.z, wz, span, 58));
        dummy.rotation.set(0, rItem.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        game.relayBoxInstanced.setMatrixAt(rbi, dummy.matrix);
      }
      game.relayBoxInstanced.instanceMatrix.needsUpdate = true;
    }

    // 中州8個（1.0×）
    for (var sh = 0; sh < game.shoalTransformList.length; sh++) {
      var shoal = game.shoalTransformList[sh];
      var shz = wrapZ(shoal.z, wz, span, 58);
      dummy.position.set(shoal.x, -0.75, shz);
      dummy.rotation.set(0, shoal.rot, 0);
      dummy.scale.set(shoal.scale, 1.0, shoal.scale);
      dummy.updateMatrix();
      game.shoalInstanced.setMatrixAt(sh, dummy.matrix);
    }
    game.shoalInstanced.instanceMatrix.needsUpdate = true;

    // 3樹種樹木群（近景木漏れ日樹木は 1.0×、対岸・里山樹木は 0.48×）
    for (var tg = 0; tg < game.treeSpeciesGroups.length; tg++) {
      var grp = game.treeSpeciesGroups[tg];
      for (var ti = 0; ti < grp.items.length; ti++) {
        var tr = grp.items[ti];
        var tz = wrapZ(tr.z, wz * (tr.speedMul || 1.0), span, 58);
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

    // 川岸ススキ・竹笹ブッシュ84株（1.0×＋列車風によるしなり揺れ）
    for (var bi = 0; bi < game.bushTransformList.length; bi++) {
      var bsh = game.bushTransformList[bi];
      var bz = wrapZ(bsh.z, wz, span, 58);
      var breeze = Math.sin(game.elapsed * 3.4 + bi * 0.7) * 0.065 * (0.4 + 0.6 * game.state.trainSpeed);
      dummy.position.set(bsh.x, bsh.y, bz);
      dummy.rotation.set(breeze, bsh.rotY, bsh.tiltZ + breeze);
      dummy.scale.set(bsh.sx, bsh.sy, bsh.sx);
      dummy.updateMatrix();
      game.bushInstanced.setMatrixAt(bi, dummy.matrix);
    }
    game.bushInstanced.instanceMatrix.needsUpdate = true;

    // 川岸の岩（1.0×）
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

    // 4種日本沿線建築28棟 ＋ 生垣18基 ＋ 電柱16本（0.48× パララックス、スクロール丘陵と完全一致固定）
    var wzHill = wz * 0.48;
    if (game.houseTypeBatches) {
      for (var hb = 0; hb < game.houseTypeBatches.length; hb++) {
        var batch = game.houseTypeBatches[hb];
        for (var hi = 0; hi < batch.transforms.length; hi++) {
          var hs = batch.transforms[hi];
          var hz = wrapZ(hs.z, wzHill, span, 58);
          dummy.position.set(hs.x, hs.y, hz);
          dummy.rotation.set(0, hs.rotY, 0);
          dummy.scale.set(hs.scale, hs.scale, hs.scale);
          dummy.updateMatrix();
          batch.wallInst.setMatrixAt(hi, dummy.matrix);
          batch.roofInst.setMatrixAt(hi, dummy.matrix);
          batch.darkInst.setMatrixAt(hi, dummy.matrix);
        }
        batch.wallInst.instanceMatrix.needsUpdate = true;
        batch.roofInst.instanceMatrix.needsUpdate = true;
        batch.darkInst.instanceMatrix.needsUpdate = true;

        if (batch.litWinInst) {
          for (var li2 = 0; li2 < batch.litSubset.length; li2++) {
            var lsItem = batch.litSubset[li2];
            dummy.position.set(lsItem.x, lsItem.y, wrapZ(lsItem.z, wzHill, span, 58));
            dummy.rotation.set(0, lsItem.rotY, 0);
            dummy.scale.set(lsItem.scale, lsItem.scale, lsItem.scale);
            dummy.updateMatrix();
            batch.litWinInst.setMatrixAt(li2, dummy.matrix);
            batch.partialDarkWinInst.setMatrixAt(li2, dummy.matrix);
          }
          batch.litWinInst.instanceMatrix.needsUpdate = true;
          batch.partialDarkWinInst.instanceMatrix.needsUpdate = true;
        }
        if (batch.fullDarkWinInst) {
          for (var ui2 = 0; ui2 < batch.unlitSubset.length; ui2++) {
            var usItem = batch.unlitSubset[ui2];
            dummy.position.set(usItem.x, usItem.y, wrapZ(usItem.z, wzHill, span, 58));
            dummy.rotation.set(0, usItem.rotY, 0);
            dummy.scale.set(usItem.scale, usItem.scale, usItem.scale);
            dummy.updateMatrix();
            batch.fullDarkWinInst.setMatrixAt(ui2, dummy.matrix);
          }
          batch.fullDarkWinInst.instanceMatrix.needsUpdate = true;
        }
      }
    }

    if (game.hedgeInstanced) {
      for (var hg2 = 0; hg2 < game.hedgeList.length; hg2++) {
        var hgItem = game.hedgeList[hg2];
        dummy.position.set(hgItem.x, hgItem.y, wrapZ(hgItem.z, wzHill, span, 58));
        dummy.rotation.set(0, hgItem.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        game.hedgeInstanced.setMatrixAt(hg2, dummy.matrix);
      }
      game.hedgeInstanced.instanceMatrix.needsUpdate = true;
    }

    if (game.utilityPoleInstanced) {
      for (var up2 = 0; up2 < game.utilityPoleList.length; up2++) {
        var upItem = game.utilityPoleList[up2];
        dummy.position.set(upItem.x, upItem.y, wrapZ(upItem.z, wzHill, span, 58));
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        game.utilityPoleInstanced.setMatrixAt(up2, dummy.matrix);
      }
      game.utilityPoleInstanced.instanceMatrix.needsUpdate = true;
    }

    if (game.distantBridgeGroup) {
      game.distantBridgeGroup.position.z = wrapZ(game.distantBridgeBaseZ, wz * 0.55, 190.0, 95.0);
    }

    // 遠山2層（0.16× ＆ 0.05×）
    var ridgeSpan = 220.0;
    if (game.nearRidgeGroup) {
      var nrShift = (wz * 0.16) % ridgeSpan;
      if (nrShift < 0) nrShift += ridgeSpan;
      game.nearRidgeGroup.position.z = ridgeSpan - nrShift;
    }
    if (game.farMountainGroup) {
      var fmShift = (wz * 0.05) % ridgeSpan;
      if (fmShift < 0) fmShift += ridgeSpan;
      game.farMountainGroup.position.z = ridgeSpan - fmShift;
    }

    // 背景つり革37本の揺れ更新（立位乗客が握っているつり革は手元側へ引き寄せ角を与え、リング下端座標を正確に算出）
    if (game.bgStrapAnchors && game.bgStrapBeltInstanced) {
      for (var b = 0; b < game.bgStrapAnchors.length; b++) {
        var anc = game.bgStrapAnchors[b];
        var isGripped = !!anc.grippedBy;
        var swayAmp = isGripped ? 0.014 : 0.056;
        var swayAngleZ = (isGripped ? anc.gripPullX : anc.tiltJitter) + Math.sin(game.elapsed * 2.5 + anc.phase) * swayAmp * game.state.trainSpeed;
        var swayAngleX = isGripped ? anc.gripPullZ : 0.0;

        var beltLenScale = isGripped ? 1.12 : (1.0 + anc.lenJitter * 2.8);
        var dropBelt = 0.130 * beltLenScale;
        var dropBuckle = 0.245 * beltLenScale;
        var dropRing = 0.338 * beltLenScale;

        var sinZ = Math.sin(swayAngleZ), cosZ = Math.cos(swayAngleZ);
        var sinX = Math.sin(swayAngleX);

        dummy.position.set(anc.x + sinZ * dropBelt, anc.y - cosZ * dropBelt, anc.z + sinX * dropBelt);
        dummy.rotation.set(-swayAngleX, isGripped ? 0.0 : anc.yawJitter, swayAngleZ);
        dummy.scale.set(1, beltLenScale, 1);
        dummy.updateMatrix();
        game.bgStrapBeltInstanced.setMatrixAt(b, dummy.matrix);

        dummy.position.set(anc.x + sinZ * dropBuckle, anc.y - cosZ * dropBuckle, anc.z + sinX * dropBuckle);
        dummy.rotation.set(-swayAngleX, isGripped ? 0.0 : anc.yawJitter, swayAngleZ * 1.05);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        game.bgStrapBuckleInstanced.setMatrixAt(b, dummy.matrix);

        var ringCenterX = anc.x + sinZ * dropRing;
        var ringCenterY = anc.y - cosZ * dropRing;
        var ringCenterZ = anc.z + sinX * dropRing;
        dummy.position.set(ringCenterX, ringCenterY, ringCenterZ);
        dummy.rotation.set(-swayAngleX, isGripped ? 0.0 : anc.yawJitter, swayAngleZ * 1.10);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        game.bgStrapRingInstanced.setMatrixAt(b, dummy.matrix);

        // 三角リング下端バー（scale=0.88 -> -0.082 * 0.88 = -0.072m）の車両ローカル座標を記録（IKターゲット用）
        anc.localRingBottom.set(
          ringCenterX + Math.sin(swayAngleZ * 1.10) * 0.072,
          ringCenterY - Math.cos(swayAngleZ * 1.10) * 0.072,
          ringCenterZ + sinX * 0.072
        );
      }
      game.bgStrapBeltInstanced.instanceMatrix.needsUpdate = true;
      game.bgStrapBuckleInstanced.instanceMatrix.needsUpdate = true;
      game.bgStrapRingInstanced.instanceMatrix.needsUpdate = true;
    }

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
