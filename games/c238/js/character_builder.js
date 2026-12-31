/**
 * character_builder.js
 * 主人公・乗客6名・巡回車掌1名の解剖学的3D造形＆連続衣服・自然な乗車姿勢・多層瞳・接地AO構築モジュール
 * - 首・襟元の構造改革：upperTorso上端に僧帽筋・鎖骨スロープと立体台襟リング（内側暗色裏地付き）を固定し、
 *   headPivot を upperTorso 子階層の2段首リグ（neckPivot 0.45×追従 ＋ headPivot）へ移行して首の断面露出を完全根絶
 * - 肩・肘・手首・膝の連続造形：全キャラクターに楕円袖山キャップ・肘関節包み球＋内曲げシワ・折り返し厚み5mmの立体袖口カフス
 *   （スーツ/ブレザー/制服/コートには1cm覗く白シャツ内袖カフスリング）・主人公2段ロールアップ袖＆ベスト肩口リブを標準装備
 * - 着席連続脚階層＆着席ドレープスカート：骨盤を座席奥へ0.05m深く座らせ、thighPivot -> kneePivot(膝頭造形) -> calfMesh -> 靴下足首 -> 靴
 *   を連続接続し、スカート着用着席乗客には腰から膝頭を経て重力方向へ垂れる28×12分割ドレープスカートを適用
 * - 多層構造の瞳（白目球＋eyeIrisDetail虹彩ドーム＋角膜クリアコート層＋大小2点キャッチライト＋立体上まぶた縁）
 * - 左右個別の靴底接地AOパッド2枚＋足元アンビエントAOの2層構成、および着席乗客の座面＆背もたれ接触AOデカールを完備
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.CharacterBuilderModule = factory();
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

  function mergeStaticSubgroupByMaterial(THREE, group) {
    group.updateMatrixWorld(true);
    var rootInv = new THREE.Matrix4().copy(group.matrixWorld).invert();
    var meshes = [];
    function walk(n) {
      if (n.isMesh && n.geometry && n.material && !Array.isArray(n.material)) meshes.push(n);
      if (n.children) {
        for (var i = 0; i < n.children.length; i++) walk(n.children[i]);
      }
    }
    walk(group);
    if (meshes.length <= 1) return group;

    var buckets = {};
    var rel = new THREE.Matrix4();
    for (var mIdx = 0; mIdx < meshes.length; mIdx++) {
      var m = meshes[mIdx];
      var key = m.material.uuid;
      if (!buckets[key]) buckets[key] = { mat: m.material, cast: false, receive: false, geos: [] };
      if (m.castShadow) buckets[key].cast = true;
      if (m.receiveShadow) buckets[key].receive = true;
      var gc = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      rel.multiplyMatrices(rootInv, m.matrixWorld);
      gc.applyMatrix4(rel);
      if (!gc.attributes.normal) gc.computeVertexNormals();
      buckets[key].geos.push(gc);
    }

    while (group.children.length > 0) group.remove(group.children[0]);

    var keys = Object.keys(buckets);
    for (var k = 0; k < keys.length; k++) {
      var b = buckets[keys[k]];
      var total = 0;
      for (var gi = 0; gi < b.geos.length; gi++) total += b.geos[gi].attributes.position.count;
      var posArr = new Float32Array(total * 3);
      var normArr = new Float32Array(total * 3);
      var uvArr = new Float32Array(total * 2);
      var off = 0;
      for (var gj = 0; gj < b.geos.length; gj++) {
        var sg = b.geos[gj];
        var cnt = sg.attributes.position.count;
        posArr.set(sg.attributes.position.array, off * 3);
        normArr.set(sg.attributes.normal.array, off * 3);
        if (sg.attributes.uv) uvArr.set(sg.attributes.uv.array, off * 2);
        off += cnt;
      }
      var merged = new THREE.BufferGeometry();
      merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
      merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
      merged.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
      var outMesh = new THREE.Mesh(merged, b.mat);
      outMesh.castShadow = b.cast;
      outMesh.receiveShadow = b.receive;
      group.add(outMesh);
    }
    return group;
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
      bevelSegments: 2,
      steps: 1,
      bevelSize: bevel || 0.008,
      bevelThickness: bevel || 0.008
    });
    geo.center();
    return geo;
  }

  /**
   * 解剖学的頭部ジオメトリ（32×24分割球から頂点変形）
   * - こめかみ引き締め(0.91x)・頬骨・顎先テーパー・後頭部丸み
   * - 顎下後部(ny < -0.65)を半球状に閉じず首柱へ滑らかに溶け込む顎下〜首根元ラインに整形
   */
  function createSculptedHeadGeometry(THREE, radius, jawWidthFactor, cheekFullness) {
    var geo = new THREE.SphereGeometry(radius, 32, 24);
    var pos = geo.attributes.position;
    var jawF = jawWidthFactor !== undefined ? jawWidthFactor : 1.0;
    var cheekF = cheekFullness !== undefined ? cheekFullness : 1.0;

    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);

      var ny = y / radius; // -1(顎下) .. +1(頭頂)
      var nz = z / radius; // -1(後頭) .. +1(顔正面)

      var sx = 0.91;
      var sy = 1.05;
      var sz = 1.02;

      if (ny > 0.15) {
        var crownT = (ny - 0.15) / 0.85;
        sx *= (1.0 - 0.05 * crownT * crownT);
        if (nz < 0) {
          sz *= (1.0 + 0.08 * Math.sin(crownT * Math.PI));
        }
      }

      var cheekBand = Math.exp(-Math.pow((ny + 0.10) / 0.24, 2)) * clamp(nz + 0.2, 0, 1);
      sx *= (1.0 + 0.045 * cheekBand * cheekF);

      if (ny < -0.05) {
        var jawT = clamp((-ny - 0.05) / 0.95, 0, 1);
        var frontMask = clamp(nz * 0.5 + 0.5, 0, 1);
        sx *= (1.0 - (0.26 / jawF) * Math.pow(jawT, 1.32));
        sz *= (1.0 - 0.11 * Math.pow(jawT, 1.45));
        z += radius * 0.078 * frontMask * Math.sin(jawT * Math.PI * 0.85);
        if (nz < 0.05) {
          z += radius * 0.055 * jawT * (0.05 - nz);
        }
      }

      if (nz > 0.35 && Math.abs(ny) < 0.55) {
        z -= radius * 0.035 * (nz - 0.35);
      }

      var px = x * sx;
      var py = y * sy;
      var pz = z * sz;

      // 顎下〜後頸部（ny < -0.65）を急激な球面収束させず、首柱（半径 ~0.046m）へなだらかに繋ぐ
      if (ny < -0.65) {
        var neckBlend = smoothstep(-0.65, -0.96, ny);
        var neckColMask = 1.0 - smoothstep(0.15, 0.72, nz); // 顎先先端はシャープさを残し顎下〜うなじを首へ繋ぐ
        var blendW = neckBlend * (0.45 + 0.55 * neckColMask);
        var radXZ = Math.hypot(px, pz - (-0.008));
        var targetNeckR = radius * 0.355 * (1.0 - 0.18 * smoothstep(-0.92, -1.0, ny));
        if (radXZ > 1e-5 && radXZ < targetNeckR) {
          var expand = (radXZ + (targetNeckR - radXZ) * blendW) / radXZ;
          px *= expand;
          pz = -0.008 + (pz + 0.008) * expand;
        }
        py -= radius * 0.055 * blendW;
      }

      pos.setXYZ(i, px, py, pz);
    }

    geo.computeVertexNormals();
    return geo;
  }

  /**
   * 連続感のある上腕・前腕 LatheGeometry（両端絞り率を 0.62 -> 0.86 へ引き上げ、丸みのあるオーバーラップ端キャップを付与）
   */
  function createSculptedLimbLathe(THREE, length, rBase, bulgePeak, radialSegs, axialSegs, flatCuffEnd) {
    var pts = [];
    var segs = axialSegs || 18;
    // 下端（袖口または手首側）
    if (flatCuffEnd) {
      pts.push(new THREE.Vector2(0.004, -length));
      pts.push(new THREE.Vector2(rBase * 0.88, -length));
    } else {
      pts.push(new THREE.Vector2(0.004, -length - rBase * 0.28));
      pts.push(new THREE.Vector2(rBase * 0.62, -length - rBase * 0.14));
    }

    for (var i = segs; i >= 0; i--) {
      var t = i / segs;
      var y = -t * length;
      var midBell = Math.sin(clamp(t, 0.0, 1.0) * Math.PI);
      var muscleBell = Math.exp(-Math.pow((t - 0.40) / 0.28, 2));
      var wristTaper = 1.0 - 0.12 * Math.pow(t, 1.35);
      var r = rBase * wristTaper * (0.90 + 0.10 * midBell) + bulgePeak * muscleBell;
      if (i === 0) r = Math.max(r, rBase * 0.88);
      if (i === segs) r = flatCuffEnd ? Math.max(r, rBase * 0.88) : Math.max(r, rBase * 0.86);
      pts.push(new THREE.Vector2(Math.max(0.005, r), y));
    }

    // 上端（肩・肘関節内部にオーバーラップして隙間を塞ぐドームキャップ）
    pts.push(new THREE.Vector2(rBase * 0.68, rBase * 0.24));
    pts.push(new THREE.Vector2(0.004, rBase * 0.38));

    return new THREE.LatheGeometry(pts, radialSegs || 16);
  }

  /**
   * 立体折り返し袖口カフス（外径 outerR=0.039m、折り返し厚み 5mm、袖口内側の暗い開口空間付き）
   */
  function createFoldedSleeveCuffGroup(THREE, outerMat, darkInnerMat, outerR, cuffLen, innerShirtMat) {
    var g = new THREE.Group();
    var rOut = outerR || 0.039;
    var wallT = 0.0055;
    var rIn = rOut - wallT;
    var len = cuffLen || 0.028;

    // 外側折り返しカフスリング（LatheGeometry CCW外形 -> リップ折り返し -> 内壁）
    var cuffPts = [
      new THREE.Vector2(rIn * 0.85, -len + 0.012),
      new THREE.Vector2(rIn, -len + 0.012),
      new THREE.Vector2(rIn, -len + 0.002),
      new THREE.Vector2(rIn + wallT * 0.45, -len),
      new THREE.Vector2(rOut, -len + 0.002),
      new THREE.Vector2(rOut + 0.001, -len * 0.48),
      new THREE.Vector2(rOut * 0.96, 0.0)
    ];
    var outerCuff = new THREE.Mesh(new THREE.LatheGeometry(cuffPts, 20), outerMat);
    outerCuff.castShadow = true;
    g.add(outerCuff);

    // 袖口内部の暗い開口遮蔽ディスク（肌と服の間の奥行き陰影 RGB 0.35x）
    var cavityDisc = new THREE.Mesh(new THREE.CylinderGeometry(rIn * 0.98, rIn * 0.98, 0.006, 16), darkInnerMat);
    cavityDisc.position.y = -len + 0.007;
    g.add(cavityDisc);

    // スーツ・ブレザー・制服・コートから1.0cm覗く白シャツ内袖カフスリング
    if (innerShirtMat) {
      var sOut = 0.0325;
      var sIn = 0.0265;
      var shirtPts = [
        new THREE.Vector2(sIn * 0.9, -len - 0.002),
        new THREE.Vector2(sIn, -len - 0.002),
        new THREE.Vector2(sIn, -len - 0.010),
        new THREE.Vector2(sOut, -len - 0.010),
        new THREE.Vector2(sOut, -len + 0.005)
      ];
      var innerCuff = new THREE.Mesh(new THREE.LatheGeometry(shirtPts, 18), innerShirtMat);
      innerCuff.castShadow = true;
      var innerCavity = new THREE.Mesh(new THREE.CylinderGeometry(sIn * 0.97, sIn * 0.97, 0.004, 14), darkInnerMat);
      innerCavity.position.y = -len - 0.007;
      g.add(innerCuff, innerCavity);
    }

    return g;
  }

  /**
   * 主人公用の2段ロールアップシャツ袖（上腕包み布＋2段折り返しロールカフス＋袖口内側の陰）
   */
  function createProtagonistRolledSleeveGroup(THREE, shirtMat, darkInnerMat) {
    var g = new THREE.Group();
    // 肩口を滑らかに包む楕円シャツ袖山キャップ
    var capGeo = new THREE.SphereGeometry(0.055, 18, 14);
    capGeo.scale(0.98, 1.12, 0.94);
    var capMesh = new THREE.Mesh(capGeo, shirtMat);
    capMesh.position.set(0, -0.004, 0);
    capMesh.castShadow = true;
    capMesh.receiveShadow = true;
    g.add(capMesh);

    var pts = [
      new THREE.Vector2(0.043, -0.062),
      new THREE.Vector2(0.048, -0.064),
      new THREE.Vector2(0.059, -0.059),
      new THREE.Vector2(0.060, -0.046),
      new THREE.Vector2(0.054, -0.040), // 1段目と2段目の折り返し溝
      new THREE.Vector2(0.061, -0.033),
      new THREE.Vector2(0.059, -0.018),
      new THREE.Vector2(0.053, 0.004),
      new THREE.Vector2(0.046, 0.024),
      new THREE.Vector2(0.010, 0.034)
    ];
    var sleeveMesh = new THREE.Mesh(new THREE.LatheGeometry(pts, 24), shirtMat);
    sleeveMesh.castShadow = true;
    sleeveMesh.receiveShadow = true;
    g.add(sleeveMesh);

    var innerShadowRing = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.0062, 10, 22), darkInnerMat);
    innerShadowRing.rotation.x = Math.PI * 0.5;
    innerShadowRing.position.y = -0.062;
    g.add(innerShadowRing);

    return g;
  }

  /**
   * 肘関節包み球＋内曲げシワ造形（半径 0.038m、16×12分割）
   */
  function createElbowJointWrapMesh(THREE, mat) {
    var geo = new THREE.SphereGeometry(0.038, 16, 12);
    var pos = geo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);
      // 肘頭(-Z)をわずかにシャープに出し、内曲げ側(+Z)に布の寄せシワ凹凸を付与
      var crease = z > 0 ? Math.sin(y * 165.0) * 0.0025 * (z / 0.038) : 0.0;
      pos.setXYZ(i, x * 0.96, y * 1.18, z * 1.02 + crease);
    }
    geo.computeVertexNormals();
    var m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    return m;
  }

  /**
   * 首元・襟ぐりの僧帽筋スロープ＋立体台襟／ネックカラーリング＋内側暗色裏地を構築
   */
  function attachCollarAndTrapeziusBase(THREE, MAT, torsoGroup, torsoH, collarMat, skinMat, darkInnerMat) {
    // 1. 僧帽筋・鎖骨スロープメッシュ（LatheGeometry 18分割、前後扁平 0.78）
    var trapPts = [
      new THREE.Vector2(0.122, -0.032),
      new THREE.Vector2(0.104, -0.012),
      new THREE.Vector2(0.078, 0.006),
      new THREE.Vector2(0.059, 0.022),
      new THREE.Vector2(0.046, 0.026)
    ];
    var trapGeo = new THREE.LatheGeometry(trapPts, 18);
    trapGeo.scale(1.0, 1.0, 0.78);
    var trapMesh = new THREE.Mesh(trapGeo, collarMat);
    trapMesh.position.set(0, torsoH, 0.004);
    trapMesh.castShadow = true;
    trapMesh.receiveShadow = true;
    torsoGroup.add(trapMesh);

    // 2. 首全周を包む立体台襟／ネックカラーリング（TorusGeometry(0.064, 0.016, 12, 24) 前後変形）
    var collarGeo = new THREE.TorusGeometry(0.064, 0.016, 12, 24);
    var cPos = collarGeo.attributes.position;
    for (var i = 0; i < cPos.count; i++) {
      var cx = cPos.getX(i);
      var cy = cPos.getY(i); // Torus XY平面 -> 回転後に前後Z軸となる
      var cz = cPos.getZ(i);
      // 前襟元を僅かに下げてV字に馴染ませ、後ろ襟を高くホールドさせる
      var frontDrop = cy > 0 ? -0.007 * (cy / 0.08) : 0.005 * (-cy / 0.08);
      cPos.setXYZ(i, cx * 0.94, cy * 0.85, cz + frontDrop);
    }
    collarGeo.computeVertexNormals();
    var collarRing = new THREE.Mesh(collarGeo, collarMat);
    collarRing.rotation.x = Math.PI * 0.5 + 0.08;
    collarRing.position.set(0, torsoH + 0.018, 0.006);
    collarRing.castShadow = true;
    torsoGroup.add(collarRing);

    // 3. 襟内側の暗色裏地＆肌色首根元ソケット（どんな角度から覗いても空洞・断面ゼロ）
    var socketLining = new THREE.Mesh(
      new THREE.CylinderGeometry(0.057, 0.062, 0.032, 18),
      darkInnerMat
    );
    socketLining.scale.set(0.92, 1.0, 0.82);
    socketLining.position.set(0, torsoH + 0.010, 0.006);

    var skinRootBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.053, 0.057, 0.036, 18),
      skinMat
    );
    skinRootBase.scale.set(0.92, 1.0, 0.86);
    skinRootBase.position.set(0, torsoH + 0.016, 0.006);
    torsoGroup.add(socketLining, skinRootBase);
  }

  /**
   * 2段首リグ用の連続首柱ジオメトリ（下部半径 0.056m -> 上部 0.047m、下端3.5cmを台襟内部へ深く差し込む）
   */
  function createContinuousNeckGeometry(THREE) {
    var pts = [
      new THREE.Vector2(0.005, -0.038),
      new THREE.Vector2(0.056, -0.035),
      new THREE.Vector2(0.054, -0.010),
      new THREE.Vector2(0.050, 0.022),
      new THREE.Vector2(0.047, 0.056),
      new THREE.Vector2(0.048, 0.082),
      new THREE.Vector2(0.005, 0.092)
    ];
    var geo = new THREE.LatheGeometry(pts, 20);
    geo.scale(0.96, 1.0, 0.92);
    return geo;
  }

  /**
   * 大腿四頭筋・ふくらはぎの膨らみと膝・足首の連続性を持つ脚 LatheGeometry（縦16段×周22分割）
   */
  function createSculptedLegLathe(THREE, length, rTop, rBottom, bellyPeak, bellyT) {
    var pts = [];
    var segs = 16;
    var peakPos = bellyT !== undefined ? bellyT : 0.38;
    pts.push(new THREE.Vector2(0.005, -length - rBottom * 0.22));
    pts.push(new THREE.Vector2(rBottom * 0.72, -length - rBottom * 0.10));
    for (var i = segs; i >= 0; i--) {
      var t = i / segs;
      var y = -t * length;
      var baseR = rTop + (rBottom - rTop) * Math.pow(t, 0.92);
      var muscle = bellyPeak * Math.exp(-Math.pow((t - peakPos) / 0.26, 2));
      var anklePinch = t > 0.78 ? -rBottom * 0.08 * Math.sin(((t - 0.78) / 0.22) * Math.PI) : 0.0;
      var r = baseR + muscle + anklePinch;
      if (i === 0) r = Math.max(r, rTop * 0.92);
      if (i === segs) r = Math.max(r, rBottom * 0.88);
      pts.push(new THREE.Vector2(Math.max(0.006, r), y));
    }
    pts.push(new THREE.Vector2(rTop * 0.72, rTop * 0.22));
    pts.push(new THREE.Vector2(0.005, rTop * 0.34));
    return new THREE.LatheGeometry(pts, 22);
  }

  /**
   * 胴体用の回転＋前後扁平変形ジオメトリ（上端を急収束させず僧帽筋・台襟と滑らかに接続）
   */
  function createTailoredTorsoGeometry(THREE, height, bottomR, waistR, chestR, shoulderR, depthRatio) {
    var pts = [];
    var segs = 18;
    pts.push(new THREE.Vector2(0.005, -0.012));
    for (var i = 0; i <= segs; i++) {
      var t = i / segs;
      var y = t * height;
      var r;
      if (t < 0.34) {
        var u1 = t / 0.34;
        r = bottomR + (waistR - bottomR) * Math.sin(u1 * Math.PI * 0.5);
      } else if (t < 0.78) {
        var u2 = (t - 0.34) / 0.44;
        r = waistR + (chestR - waistR) * (u2 * u2 * (3 - 2 * u2));
      } else {
        var u3 = (t - 0.78) / 0.22;
        r = chestR + (shoulderR - chestR) * Math.sin(u3 * Math.PI * 0.5);
        if (t > 0.88) {
          var st = (t - 0.88) / 0.12;
          r = r * (1.0 - 0.34 * st * st);
        }
      }
      pts.push(new THREE.Vector2(Math.max(0.008, r), y));
    }
    pts.push(new THREE.Vector2(0.045, height + 0.008));
    pts.push(new THREE.Vector2(0.005, height + 0.010));
    var geo = new THREE.LatheGeometry(pts, 26);
    var dRatio = depthRatio || 0.74;
    var pos = geo.attributes.position;
    for (var k = 0; k < pos.count; k++) {
      var vx = pos.getX(k);
      var vy = pos.getY(k);
      var vz = pos.getZ(k) * dRatio;
      var ht = clamp(vy / Math.max(0.01, height), 0, 1);
      vz += 0.012 * Math.sin(ht * Math.PI);
      pos.setXYZ(k, vx, vy, vz);
    }
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * 立位コート裾用のプリーツフレア造形ジオメトリ
   */
  function createPleatedSkirtGeometry(THREE, height, topR, bottomR, pleatCount, depthRatio) {
    var geo = new THREE.CylinderGeometry(topR, bottomR, height, 36, 8, false);
    var pos = geo.attributes.position;
    var dRatio = depthRatio || 0.78;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);
      var t = clamp((0.5 - y / height), 0, 1);
      var ang = Math.atan2(z, x);
      var pleat = pleatCount > 0 ? (Math.cos(ang * pleatCount) * 0.009 * t) : 0.0;
      var rad = Math.hypot(x, z) + pleat;
      pos.setXYZ(i, Math.cos(ang) * rad, y, Math.sin(ang) * rad * dRatio);
    }
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * 着席乗客専用の28×12分割ドレープスカートジオメトリ
   * 腰(z=-0.05)から太腿上面・側面を一体で覆い、膝頭(z=+0.32)から裾が重力方向(-Y)へ自然に垂れる（太腿貫通ゼロ）
   */
  function createSeatedDrapeSkirtGeometry(THREE, seatHipY, seatZ, isLongSkirt, pleatCount) {
    var radialSegs = 28;
    var axialSegs = 12;
    var verts = [];
    var uvs = [];
    var indices = [];

    var hemY = isLongSkirt ? (seatHipY - 0.31) : (seatHipY - 0.175);
    var kneeZ = seatZ + 0.405;

    for (var iv = 0; iv <= axialSegs; iv++) {
      var v = iv / axialSegs; // 0(ウエスト) -> 0.54(膝頭上端) -> 1.0(重力で垂れる裾)
      var cy, cz, rx, rzFront, rzBack;

      if (v <= 0.54) {
        var lt = v / 0.54;
        var easeL = lt * lt * (3.0 - 2.0 * lt);
        cy = (seatHipY + 0.068) + ((seatHipY + 0.046) - (seatHipY + 0.068)) * easeL;
        cz = seatZ + (kneeZ - 0.145 - seatZ) * lt;
        rx = 0.142 + 0.038 * Math.sin(lt * Math.PI * 0.65);
        rzFront = 0.112 + 0.058 * lt;
        rzBack = 0.104 * (1.0 - 0.42 * lt);
      } else {
        var dt = (v - 0.54) / 0.46; // 膝頭の丸み -> 垂直ドレープ落ち
        var kneeCurve = Math.sin(Math.min(1.0, dt * 1.55) * Math.PI * 0.5);
        cy = (seatHipY + 0.046) + (hemY - (seatHipY + 0.046)) * Math.pow(dt, 1.08);
        cz = (kneeZ - 0.145) + 0.052 * kneeCurve;
        rx = 0.178 + (isLongSkirt ? 0.020 : 0.012) * dt;
        rzFront = 0.170 + 0.018 * Math.sin(dt * Math.PI * 0.85);
        rzBack = 0.060 + 0.042 * dt;
      }

      for (var iu = 0; iu <= radialSegs; iu++) {
        var u = iu / radialSegs;
        var ang = u * Math.PI * 2.0; // 0 = +Z(膝正面), ±π/2 = 左右側面, π = -Z(臀部背面)
        var sinA = Math.sin(ang);
        var cosA = Math.cos(ang);

        var pleatAmp = (pleatCount || 14) > 0
          ? Math.cos(ang * (pleatCount || 14)) * 0.0075 * smoothstep(0.22, 0.95, v)
          : 0.0;

        var px = sinA * (rx + pleatAmp);
        var pz = cz + (cosA >= 0 ? cosA * (rzFront + pleatAmp) : cosA * rzBack);
        var py = cy;

        // 背面側(cosA < 0)は座面クッション上面(seatHipY - 0.045)より下に潜らないよう座面に沿わせる
        if (cosA < 0) {
          var backWeight = -cosA;
          var seatSurfaceY = seatHipY - 0.044;
          if (py < seatSurfaceY) {
            py = py * (1.0 - backWeight) + seatSurfaceY * backWeight;
          }
          pz = pz * (1.0 - 0.55 * backWeight * smoothstep(0.35, 1.0, v)) + (seatZ - 0.095) * (0.55 * backWeight * smoothstep(0.35, 1.0, v));
        } else {
          // 両膝の間の自然な布のたわみドレープ凹み
          var betweenKnees = Math.pow(cosA, 4.0) * smoothstep(0.25, 0.85, v);
          py -= 0.006 * betweenKnees;
        }

        verts.push(px, py, pz);
        uvs.push(u * 2.0, v);
      }
    }

    var stride = radialSegs + 1;
    for (var r = 0; r < axialSegs; r++) {
      for (var c = 0; c < radialSegs; c++) {
        var a = r * stride + c;
        var b = a + stride;
        var d = a + 1;
        var e = b + 1;
        indices.push(a, b, d);
        indices.push(b, e, d);
      }
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * コバ（靴底縁）とヒール付きの立体靴メッシュ
   */
  function createWeltedShoeGroup(THREE, upperMat, soleMat, length, width, height) {
    var g = new THREE.Group();
    var vamp = new THREE.Mesh(
      createBeveledExtrude(THREE, width * 0.88, height * 0.72, length * 0.86, width * 0.34, 0.010),
      upperMat
    );
    vamp.position.set(0, height * 0.44, length * 0.06);
    vamp.castShadow = true;

    var ankleCollar = new THREE.Mesh(
      createBeveledExtrude(THREE, width * 0.80, height * 0.46, length * 0.46, width * 0.28, 0.007),
      upperMat
    );
    ankleCollar.position.set(0, height * 0.74, -length * 0.16);
    ankleCollar.castShadow = true;

    var welt = new THREE.Mesh(
      createBeveledExtrude(THREE, width * 1.0, height * 0.20, length * 0.98, width * 0.38, 0.004),
      soleMat
    );
    welt.position.set(0, height * 0.11, length * 0.05);
    welt.castShadow = true;

    var heel = new THREE.Mesh(
      createBeveledExtrude(THREE, width * 0.84, height * 0.16, length * 0.30, width * 0.18, 0.003),
      soleMat
    );
    heel.position.set(0, height * 0.04, -length * 0.27);

    g.add(vamp, ankleCollar, welt, heel);
    return mergeStaticSubgroupByMaterial(THREE, g);
  }

  /**
   * 手首柱（r=0.025m）＋掌の厚み・4本指・親指を備えた立体手メッシュ
   */
  function createSculptedHandGroup(THREE, handMat, side, scale, mode, includeWristStem) {
    var s = scale || 1.0;
    var sgn = side || 1;
    var hand = new THREE.Group();

    if (includeWristStem !== false) {
      // 袖口カフス内部から伸びる r=0.025m の手首柱
      var wristStem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.024 * s, 0.026 * s, 0.036 * s, 16),
        handMat
      );
      wristStem.scale.set(1.0, 1.0, 0.78);
      wristStem.position.set(0, 0.012 * s, 0);
      wristStem.castShadow = true;
      hand.add(wristStem);
    }

    var palm = new THREE.Mesh(
      createBeveledExtrude(THREE, 0.048 * s, 0.052 * s, 0.026 * s, 0.012 * s, 0.005 * s),
      handMat
    );
    palm.position.set(0, -0.024 * s, 0.002 * s);
    palm.castShadow = true;
    hand.add(palm);

    if (mode === 'grip') {
      for (var f = 0; f < 4; f++) {
        var fx = (-0.0165 + f * 0.011) * s;
        var fingerProx = new THREE.Mesh(
          createBeveledExtrude(THREE, 0.0105 * s, 0.028 * s, 0.016 * s, 0.004 * s, 0.0025 * s),
          handMat
        );
        fingerProx.position.set(fx, -0.046 * s, 0.013 * s);
        fingerProx.rotation.x = -0.95;
        fingerProx.castShadow = true;

        var fingerTip = new THREE.Mesh(
          createBeveledExtrude(THREE, 0.0098 * s, 0.024 * s, 0.014 * s, 0.004 * s, 0.002 * s),
          handMat
        );
        fingerTip.position.set(fx, -0.036 * s, 0.027 * s);
        fingerTip.rotation.x = -2.25;
        fingerTip.castShadow = true;
        hand.add(fingerProx, fingerTip);
      }
      var thumb = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.014 * s, 0.032 * s, 0.015 * s, 0.005 * s, 0.0025 * s),
        handMat
      );
      thumb.position.set(-sgn * 0.024 * s, -0.028 * s, 0.016 * s);
      thumb.rotation.set(-0.72, 0, sgn * 0.65);
      thumb.castShadow = true;
      hand.add(thumb);
    } else {
      var fingersBlock = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.043 * s, 0.038 * s, 0.020 * s, 0.010 * s, 0.004 * s),
        handMat
      );
      fingersBlock.position.set(0, -0.052 * s, 0.010 * s);
      fingersBlock.rotation.x = -0.45;
      fingersBlock.castShadow = true;

      var thumbRelax = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.014 * s, 0.030 * s, 0.015 * s, 0.005 * s, 0.0025 * s),
        handMat
      );
      thumbRelax.position.set(-sgn * 0.025 * s, -0.024 * s, 0.010 * s);
      thumbRelax.rotation.set(-0.32, 0, sgn * 0.48);
      thumbRelax.castShadow = true;
      hand.add(fingersBlock, thumbRelax);
    }

    return mergeStaticSubgroupByMaterial(THREE, hand);
  }

  /**
   * 虹彩テクスチャ（eyeIrisDetail）のUV中心(0.5, 0.5)と完全一致する凸ドーム虹彩ジオメトリ
   */
  function createDomedIrisGeometry(THREE, radius, bulgeZ) {
    var geo = new THREE.CircleGeometry(radius, 22);
    var pos = geo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var nr2 = Math.min(1.0, (x * x + y * y) / (radius * radius));
      pos.setZ(i, bulgeZ * (1.0 - nr2));
    }
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * 多層構造の瞳（白目球＋虹彩・瞳孔ドーム＋クリアコート角膜レンズ層＋大小2点キャッチライト＋立体上まぶた縁）を含む表情パーツ構築
   */
  function attachAnatomicalFace(THREE, MAT, headPivot, radius, skinMat, browMat, includeBlush) {
    var faceRoot = new THREE.Group();
    faceRoot.position.set(0, 0.098, 0);
    headPivot.add(faceRoot);

    // 1. 左右の立体耳メッシュ
    for (var es = -1; es <= 1; es += 2) {
      var earGroup = new THREE.Group();
      earGroup.position.set(es * radius * 0.89, -0.005, -0.012);
      earGroup.rotation.y = es * 0.24;
      earGroup.rotation.z = -es * 0.08;

      var earOuter = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.016, 0.044, 0.026, 0.008, 0.004),
        skinMat
      );
      earOuter.castShadow = true;
      earGroup.add(earOuter);
      faceRoot.add(earGroup);
    }

    // 2. 鼻梁の立体隆起
    var noseBridge = new THREE.Mesh(
      createBeveledExtrude(THREE, 0.015, 0.036, 0.024, 0.006, 0.0035),
      skinMat
    );
    noseBridge.position.set(0, -0.003, radius * 0.94);
    noseBridge.rotation.x = -0.24;
    faceRoot.add(noseBridge);

    // 3. 多層瞳（白目＋eyeIrisDetail虹彩ドーム＋角膜レンズ＋大小2点キャッチライト＋上まぶたアイリッドフォールド）＋可動立体眉
    var irisDomeGeo = createDomedIrisGeometry(THREE, 0.0124, 0.0036);
    var corneaDomeGeo = createDomedIrisGeometry(THREE, 0.0132, 0.0052);
    var eyes = [];
    var brows = [];

    for (var s = -1; s <= 1; s += 2) {
      var eyeGroup = new THREE.Group();
      eyeGroup.position.set(s * radius * 0.34, 0.014, radius * 0.88);
      eyeGroup.rotation.y = s * 0.14;

      var sclera = new THREE.Mesh(new THREE.SphereGeometry(0.0205, 18, 14), MAT.eyeSclera);
      sclera.scale.set(1.02, 0.94, 0.62);

      var irisMesh = new THREE.Mesh(irisDomeGeo, MAT.eyeIris || MAT.eyePupil);
      irisMesh.position.z = 0.0122;

      var corneaMesh = new THREE.Mesh(corneaDomeGeo, MAT.corneaLens || MAT.eyeglassLens);
      corneaMesh.position.z = 0.0128;

      // 大小2点のキャッチライト（生命感あふれる瞳の輝き）
      var catchMain = new THREE.Mesh(new THREE.SphereGeometry(0.0031, 8, 6), MAT.eyeCatchlight);
      catchMain.position.set(-0.0036, 0.0042, 0.0172);
      var catchSub = new THREE.Mesh(new THREE.SphereGeometry(0.0017, 6, 5), MAT.eyeCatchlight);
      catchSub.position.set(0.0034, -0.0030, 0.0166);

      // 上まぶたの薄い立体縁（アイリッドフォールド：人形のような空き目を解消）
      var lidPts = [
        new THREE.Vector3(-0.019, -0.002, 0.008),
        new THREE.Vector3(-0.009, 0.012, 0.0145),
        new THREE.Vector3(0.009, 0.012, 0.0145),
        new THREE.Vector3(0.019, -0.002, 0.008)
      ];
      var upperLid = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(lidPts), 12, 0.0034, 8, false),
        skinMat
      );
      upperLid.scale.set(1.0, 0.82, 0.92);

      eyeGroup.add(sclera, irisMesh, corneaMesh, catchMain, catchSub, upperLid);
      faceRoot.add(eyeGroup);
      eyes.push({ group: eyeGroup, sclera: sclera, pupil: irisMesh, upperLid: upperLid });

      var browPivot = new THREE.Group();
      browPivot.position.set(s * radius * 0.35, 0.041, radius * 0.89);
      browPivot.rotation.y = s * 0.16;
      var browBar = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.036, 0.0075, 0.010, 0.003, 0.002),
        browMat || MAT.hairDark
      );
      browPivot.add(browBar);
      faceRoot.add(browPivot);
      brows.push({ pivot: browPivot, side: s, baseY: 0.041 });
    }

    // 4. 立体口メッシュ
    var mouth = new THREE.Mesh(
      createBeveledExtrude(THREE, 0.025, 0.0085, 0.010, 0.004, 0.002),
      MAT.mouthInner
    );
    mouth.position.set(0, -0.042, radius * 0.89);
    faceRoot.add(mouth);

    // 5. 照れ赤面ほっぺ（主人公用）
    var cheeks = [];
    if (includeBlush) {
      for (var cs = -1; cs <= 1; cs += 2) {
        var cheek = new THREE.Mesh(new THREE.SphereGeometry(0.020, 12, 10), MAT.cheekBlush);
        cheek.position.set(cs * radius * 0.52, -0.016, radius * 0.81);
        cheek.scale.set(1.15, 0.68, 0.32);
        cheek.visible = false;
        faceRoot.add(cheek);
        cheeks.push(cheek);
      }
    }

    return { root: faceRoot, eyes: eyes, brows: brows, mouth: mouth, cheeks: cheeks };
  }

  /**
   * 髪型プロシージャルビルダー
   */
  function buildHairstyleOrHeadwear(THREE, MAT, headPivot, styleId, hairMat) {
    var g = new THREE.Group();
    g.position.set(0, 0.098, 0);
    headPivot.add(g);

    function makeSculptedHairBase(r, backDrop, sideCover) {
      var geo = new THREE.SphereGeometry(r, 24, 18);
      var pos = geo.attributes.position;
      for (var i = 0; i < pos.count; i++) {
        var x = pos.getX(i);
        var y = pos.getY(i);
        var z = pos.getZ(i);
        var ny = y / r;
        var nz = z / r;
        if (nz > 0.05 && ny < 0.42) {
          z -= r * 0.55 * (nz - 0.05) * clamp(0.45 - ny, 0, 1);
        }
        if (ny < -0.25 && nz > -0.2) {
          y = -r * 0.25;
        }
        if (nz < -0.1 && ny < 0) {
          y -= backDrop * (-nz) * (-ny);
        }
        x *= (0.93 * sideCover);
        y *= 1.05;
        pos.setXYZ(i, x, y, z);
      }
      geo.computeVertexNormals();
      var m = new THREE.Mesh(geo, hairMat);
      m.position.set(0, 0.015, -0.012);
      m.castShadow = true;
      return m;
    }

    function makeHairLock(points, rStart, rEnd) {
      var curve = new THREE.CatmullRomCurve3(points);
      var geo = new THREE.TubeGeometry(curve, 14, rStart, 10, false);
      var pos = geo.attributes.position;
      var count = pos.count;
      for (var i = 0; i < count; i++) {
        var ringIdx = Math.floor(i / 11);
        var t = clamp(ringIdx / 14, 0, 1);
        var center = curve.getPointAt(t);
        var taper = 1.0 - (1.0 - (rEnd / rStart)) * Math.pow(t, 1.3);
        pos.setXYZ(
          i,
          center.x + (pos.getX(i) - center.x) * taper,
          center.y + (pos.getY(i) - center.y) * taper,
          center.z + (pos.getZ(i) - center.z) * taper
        );
      }
      geo.computeVertexNormals();
      var mesh = new THREE.Mesh(geo, hairMat);
      mesh.castShadow = true;
      return mesh;
    }

    if (styleId === 'protagonist_active') {
      g.add(makeSculptedHairBase(0.146, 0.025, 1.0));
      g.add(makeHairLock([
        new THREE.Vector3(-0.04, 0.145, 0.04),
        new THREE.Vector3(-0.01, 0.132, 0.115),
        new THREE.Vector3(0.035, 0.090, 0.132)
      ], 0.028, 0.007));
      g.add(makeHairLock([
        new THREE.Vector3(-0.075, 0.130, 0.03),
        new THREE.Vector3(-0.088, 0.092, 0.105),
        new THREE.Vector3(-0.065, 0.058, 0.118)
      ], 0.022, 0.006));
      g.add(makeHairLock([
        new THREE.Vector3(0.01, 0.148, -0.02),
        new THREE.Vector3(0.035, 0.185, -0.06),
        new THREE.Vector3(0.045, 0.172, -0.11)
      ], 0.022, 0.006));
    } else if (styleId === 'parted_wave') {
      g.add(makeSculptedHairBase(0.138, 0.055, 1.02));
      g.add(makeHairLock([
        new THREE.Vector3(-0.058, 0.128, 0.06),
        new THREE.Vector3(0.010, 0.122, 0.118),
        new THREE.Vector3(0.078, 0.078, 0.110),
        new THREE.Vector3(0.108, 0.022, 0.065)
      ], 0.030, 0.009));
      g.add(makeHairLock([
        new THREE.Vector3(-0.062, 0.125, 0.055),
        new THREE.Vector3(-0.108, 0.072, 0.075),
        new THREE.Vector3(-0.115, 0.005, 0.038)
      ], 0.023, 0.008));
      for (var nw = -1; nw <= 1; nw++) {
        g.add(makeHairLock([
          new THREE.Vector3(nw * 0.048, 0.00, -0.105),
          new THREE.Vector3(nw * 0.056, -0.058, -0.122),
          new THREE.Vector3(nw * 0.064, -0.095, -0.112)
        ], 0.024, 0.008));
      }
    } else if (styleId === 'tweed_flat_cap') {
      g.add(makeSculptedHairBase(0.134, 0.028, 0.99));
      var capGroup = new THREE.Group();
      capGroup.position.set(0, 0.078, 0.008);
      capGroup.rotation.x = 0.08;

      var crownGeo = new THREE.SphereGeometry(0.142, 24, 16);
      var cPos = crownGeo.attributes.position;
      for (var ci = 0; ci < cPos.count; ci++) {
        var cx = cPos.getX(ci) * 0.98;
        var cy = cPos.getY(ci);
        var cz = cPos.getZ(ci) * 1.14;
        cy = cy < 0 ? cy * 0.32 : cy * 0.54;
        if (cz > 0) cy -= cz * 0.14;
        cPos.setXYZ(ci, cx, cy, cz);
      }
      crownGeo.computeVertexNormals();
      var crownMesh = new THREE.Mesh(crownGeo, MAT.tweedCapBrown);
      crownMesh.castShadow = true;

      var brim = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.178, 0.015, 0.102, 0.040, 0.005),
        MAT.leatherDarkShoe
      );
      brim.position.set(0, -0.024, 0.122);
      brim.rotation.x = 0.18;
      brim.castShadow = true;

      var topButton = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 8), MAT.leatherDarkShoe);
      topButton.scale.set(1.0, 0.55, 1.0);
      topButton.position.set(0, 0.076, -0.005);

      var capBand = new THREE.Mesh(new THREE.TorusGeometry(0.132, 0.006, 8, 24), MAT.leatherDarkShoe);
      capBand.rotation.x = Math.PI * 0.5 + 0.05;
      capBand.scale.set(0.96, 1.08, 1.0);
      capBand.position.set(0, -0.018, 0.004);

      capGroup.add(crownMesh, brim, topButton, capBand);
      g.add(capGroup);
    } else if (styleId === 'inward_bob') {
      g.add(makeSculptedHairBase(0.140, 0.075, 1.05));
      var bangs = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.162, 0.056, 0.042, 0.018, 0.008),
        hairMat
      );
      bangs.position.set(0, 0.086, 0.104);
      bangs.rotation.x = -0.22;
      bangs.castShadow = true;
      g.add(bangs);

      for (var bs = -1; bs <= 1; bs += 2) {
        g.add(makeHairLock([
          new THREE.Vector3(bs * 0.098, 0.095, 0.045),
          new THREE.Vector3(bs * 0.124, 0.015, 0.052),
          new THREE.Vector3(bs * 0.112, -0.068, 0.048),
          new THREE.Vector3(bs * 0.074, -0.105, 0.058)
        ], 0.034, 0.014));
        g.add(makeHairLock([
          new THREE.Vector3(bs * 0.105, 0.065, -0.030),
          new THREE.Vector3(bs * 0.122, -0.025, -0.035),
          new THREE.Vector3(bs * 0.095, -0.098, -0.025)
        ], 0.036, 0.016));
      }
    } else if (styleId === 'spiky_short') {
      g.add(makeSculptedHairBase(0.136, 0.020, 0.98));
      var spikeDefs = [
        [[-0.02, 0.13, 0.04], [-0.04, 0.195, 0.06], [-0.05, 0.215, 0.09]],
        [[0.03, 0.135, 0.02], [0.065, 0.198, 0.03], [0.088, 0.212, 0.01]],
        [[-0.06, 0.12, -0.01], [-0.11, 0.175, -0.02], [-0.13, 0.182, -0.05]],
        [[0.01, 0.13, -0.05], [0.02, 0.192, -0.10], [0.03, 0.188, -0.145]],
        [[-0.05, 0.115, 0.08], [-0.02, 0.095, 0.132], [0.01, 0.068, 0.142]],
        [[0.055, 0.112, 0.075], [0.085, 0.088, 0.118], [0.095, 0.058, 0.122]]
      ];
      for (var sp = 0; sp < spikeDefs.length; sp++) {
        var sd = spikeDefs[sp];
        g.add(makeHairLock([
          new THREE.Vector3(sd[0][0], sd[0][1], sd[0][2]),
          new THREE.Vector3(sd[1][0], sd[1][1], sd[1][2]),
          new THREE.Vector3(sd[2][0], sd[2][1], sd[2][2])
        ], 0.026, 0.005));
      }
    } else if (styleId === 'silver_bun') {
      g.add(makeSculptedHairBase(0.138, 0.022, 1.02));
      var bunPivot = new THREE.Group();
      bunPivot.position.set(0, 0.048, -0.142);
      var bunCore = new THREE.Mesh(new THREE.TorusGeometry(0.038, 0.024, 14, 22), hairMat);
      var bunCap = new THREE.Mesh(new THREE.SphereGeometry(0.042, 16, 14), hairMat);
      bunCap.scale.set(1.0, 0.95, 0.78);
      bunCap.position.z = -0.008;
      var hairPin = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.125, 10), MAT.metalBrass);
      hairPin.rotation.z = 0.52;
      bunCore.castShadow = true;
      bunPivot.add(bunCore, bunCap, hairPin);
      g.add(bunPivot);

      g.add(makeHairLock([
        new THREE.Vector3(-0.03, 0.125, 0.075),
        new THREE.Vector3(0.045, 0.108, 0.115),
        new THREE.Vector3(0.098, 0.062, 0.088)
      ], 0.026, 0.009));
      g.add(makeHairLock([
        new THREE.Vector3(-0.042, 0.122, 0.072),
        new THREE.Vector3(-0.092, 0.078, 0.094),
        new THREE.Vector3(-0.108, 0.032, 0.062)
      ], 0.023, 0.008));
    } else if (styleId === 'exec_crop') {
      g.add(makeSculptedHairBase(0.134, 0.010, 0.95));
      var topPompadour = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.138, 0.042, 0.145, 0.035, 0.010),
        hairMat
      );
      topPompadour.position.set(0, 0.128, 0.012);
      topPompadour.rotation.x = -0.14;
      topPompadour.castShadow = true;
      g.add(topPompadour);
    } else if (styleId === 'conductor_cap') {
      g.add(makeSculptedHairBase(0.132, 0.012, 0.95));
      var capPts = [
        new THREE.Vector2(0.001, 0.0),
        new THREE.Vector2(0.118, 0.0),
        new THREE.Vector2(0.121, 0.038),
        new THREE.Vector2(0.138, 0.080),
        new THREE.Vector2(0.126, 0.096),
        new THREE.Vector2(0.001, 0.104)
      ];
      var capCrown = new THREE.Mesh(new THREE.LatheGeometry(capPts, 28), MAT.conductorUniform);
      capCrown.position.set(0, 0.082, 0);
      capCrown.castShadow = true;

      var goldBand = new THREE.Mesh(new THREE.TorusGeometry(0.120, 0.0085, 10, 28), MAT.metalBrass);
      goldBand.rotation.x = Math.PI * 0.5;
      goldBand.position.set(0, 0.098, 0);

      var badgeCore = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.008, 16), MAT.metalBrass);
      badgeCore.rotation.x = Math.PI * 0.5;
      badgeCore.position.set(0, 0.122, 0.126);
      var badgeWing = new THREE.Mesh(createBeveledExtrude(THREE, 0.052, 0.012, 0.006, 0.004, 0.002), MAT.metalBrass);
      badgeWing.position.set(0, 0.122, 0.124);

      var visor = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.184, 0.014, 0.096, 0.034, 0.004),
        MAT.leatherBlackShoe
      );
      visor.position.set(0, 0.084, 0.114);
      visor.rotation.x = 0.22;
      visor.castShadow = true;

      g.add(capCrown, goldBand, badgeCore, badgeWing, visor);
    }

    return mergeStaticSubgroupByMaterial(THREE, g);
  }

  /**
   * 主人公の多関節3Dモデル構築（2段ロール袖・ベスト肩口リブ・台襟＆僧帽筋・靴下足首・左右個別靴底AO＋アンビエントAO）
   */
  function buildProtagonist(THREE, MAT, game) {
    game.protagonistBasePos = new THREE.Vector3(-0.56, 0.0, 1.14);
    game.protagonistRoot = new THREE.Group();
    game.protagonistRoot.position.copy(game.protagonistBasePos);
    game.protagonistRoot.rotation.y = 0.38;
    game.carriageGroup.add(game.protagonistRoot);

    var darkInnerMat = MAT.cuffInnerDark || MAT.rubberGasket;

    // 1. 足元2層接地AO：柔らかいアンビエント遮蔽（0.52m×0.44m, opacity:0.36）＋左右個別の靴底接地AOパッド2枚（0.14m×0.25m, opacity:0.86）
    var ambientFootMat = (MAT.footAmbientAO || MAT.contactAO).clone();
    ambientFootMat.opacity = 0.36;
    ambientFootMat.toneMapped = false;
    ambientFootMat.depthWrite = false;

    game.protagonistShadowDisc = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.44), ambientFootMat);
    game.protagonistShadowDisc.rotation.x = -Math.PI * 0.5;
    game.protagonistShadowDisc.position.set(game.protagonistBasePos.x, 0.0038, game.protagonistBasePos.z);
    game.carriageGroup.add(game.protagonistShadowDisc);

    game.protagonistShoeAOs = [];
    for (var sa = -1; sa <= 1; sa += 2) {
      var soleMat = (MAT.shoeSoleAO || MAT.contactAO).clone();
      soleMat.opacity = 0.86;
      soleMat.toneMapped = false;
      soleMat.depthWrite = false;
      var solePad = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.25), soleMat);
      solePad.rotation.x = -Math.PI * 0.5;
      solePad.position.set(game.protagonistBasePos.x + sa * 0.095, 0.0048, game.protagonistBasePos.z);
      game.carriageGroup.add(solePad);
      game.protagonistShoeAOs.push(solePad);
    }

    // 骨盤ピボット＋スラックス腰部＋革ベルト＆真鍮バックル
    game.pelvisGroup = new THREE.Group();
    game.pelvisGroup.position.set(0, 0.84, 0);
    game.protagonistRoot.add(game.pelvisGroup);

    var pelvisGeo = createTailoredTorsoGeometry(THREE, 0.17, 0.125, 0.146, 0.142, 0.138, 0.78);
    var hipMesh = new THREE.Mesh(pelvisGeo, MAT.protagonistTrousers);
    hipMesh.position.y = -0.10;
    hipMesh.castShadow = true;
    hipMesh.receiveShadow = true;
    game.pelvisGroup.add(hipMesh);

    var beltRing = new THREE.Mesh(
      createTailoredTorsoGeometry(THREE, 0.036, 0.143, 0.144, 0.144, 0.143, 0.80),
      MAT.leatherStrap
    );
    beltRing.position.y = 0.012;
    var beltBuckle = new THREE.Mesh(
      createBeveledExtrude(THREE, 0.046, 0.038, 0.018, 0.006, 0.003),
      MAT.metalBrass
    );
    beltBuckle.position.set(0, 0.030, 0.116);
    game.pelvisGroup.add(beltRing, beltBuckle);

    // 左右の解剖学的脚（膝頭球＋センタークリース＋靴下足首＋コバ付き革靴）
    var thighGeo = createSculptedLegLathe(THREE, 0.40, 0.072, 0.056, 0.011, 0.42);
    var calfGeo = createSculptedLegLathe(THREE, 0.37, 0.056, 0.042, 0.009, 0.34);

    game.legs = [];
    for (var side = -1; side <= 1; side += 2) {
      var hipJoint = new THREE.Group();
      hipJoint.position.set(side * 0.095, -0.02, 0);
      game.pelvisGroup.add(hipJoint);

      var thigh = new THREE.Mesh(thighGeo, MAT.protagonistTrousers);
      thigh.castShadow = true;
      thigh.receiveShadow = true;
      var thighCrease = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.008, 0.34, 0.022, 0.003, 0.0015),
        MAT.protagonistTrousers
      );
      thighCrease.position.set(0, -0.20, 0.058);
      hipJoint.add(thigh, thighCrease);

      var kneeJoint = new THREE.Group();
      kneeJoint.position.set(0, -0.40, 0);
      hipJoint.add(kneeJoint);

      var kneeSculpt = new THREE.Mesh(new THREE.SphereGeometry(0.054, 16, 12), MAT.protagonistTrousers);
      kneeSculpt.scale.set(0.95, 1.04, 1.05);
      kneeSculpt.castShadow = true;

      var calf = new THREE.Mesh(calfGeo, MAT.protagonistTrousers);
      calf.castShadow = true;
      calf.receiveShadow = true;
      var calfCrease = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.007, 0.31, 0.018, 0.0025, 0.0015),
        MAT.protagonistTrousers
      );
      calfCrease.position.set(0, -0.18, 0.046);

      // ズボン裾と革靴を繋ぐ靴下メッシュ（足首の隙間ゼロ）
      var sockMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.036, 0.033, 0.072, 16),
        MAT.tightsDark
      );
      sockMesh.position.set(0, -0.382, 0.006);
      sockMesh.castShadow = true;

      kneeJoint.add(kneeSculpt, calf, calfCrease, sockMesh);

      var shoe = createWeltedShoeGroup(THREE, MAT.leatherDarkShoe, MAT.rubberDark, 0.21, 0.094, 0.074);
      shoe.position.set(0, -0.42, 0.035);
      kneeJoint.add(shoe);

      game.legs.push({ hip: hipJoint, knee: kneeJoint, shoe: shoe, side: side });
    }

    // 胴体（シャツ＋Vネックニットベストの裾リブ・V襟リブ・肩口アームホールリブ＋台襟＆僧帽筋）
    game.torsoGroup = new THREE.Group();
    game.pelvisGroup.add(game.torsoGroup);

    var shirtTorso = new THREE.Mesh(
      createTailoredTorsoGeometry(THREE, 0.53, 0.136, 0.142, 0.176, 0.184, 0.75),
      MAT.protagonistShirt
    );
    shirtTorso.castShadow = true;
    shirtTorso.receiveShadow = true;

    var vestOverlay = new THREE.Mesh(
      createTailoredTorsoGeometry(THREE, 0.45, 0.141, 0.146, 0.180, 0.176, 0.77),
      MAT.protagonistVest
    );
    vestOverlay.position.y = 0.025;
    vestOverlay.castShadow = true;
    vestOverlay.receiveShadow = true;

    var vestHemRib = new THREE.Mesh(
      createTailoredTorsoGeometry(THREE, 0.048, 0.140, 0.143, 0.143, 0.142, 0.79),
      MAT.protagonistVest
    );
    vestHemRib.position.y = 0.022;

    var shirtVZone = new THREE.Mesh(
      createBeveledExtrude(THREE, 0.088, 0.14, 0.024, 0.016, 0.005),
      MAT.protagonistShirt
    );
    shirtVZone.position.set(0, 0.44, 0.128);
    shirtVZone.rotation.x = -0.12;

    for (var cs = -1; cs <= 1; cs += 2) {
      var collarWing = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.056, 0.036, 0.018, 0.008, 0.003),
        MAT.protagonistShirt
      );
      collarWing.position.set(cs * 0.042, 0.535, 0.072);
      collarWing.rotation.set(0.28, -cs * 0.36, -cs * 0.34);
      game.torsoGroup.add(collarWing);

      var vRib = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.018, 0.14, 0.016, 0.005, 0.003),
        MAT.protagonistVest
      );
      vRib.position.set(cs * 0.034, 0.43, 0.136);
      vRib.rotation.z = cs * 0.30;

      // ベストの肩口（アームホール）厚みリブ縁（ベスト肩端に沿って密着させ白シャツ袖へ浮き出さない）
      var armholeRib = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.0085, 10, 22), MAT.protagonistVest);
      armholeRib.rotation.y = Math.PI * 0.5;
      armholeRib.rotation.z = cs * 0.24;
      armholeRib.scale.set(0.82, 1.12, 1.0);
      armholeRib.position.set(cs * 0.134, 0.432, 0.004);
      armholeRib.castShadow = true;

      game.torsoGroup.add(vRib, armholeRib);
    }

    game.torsoGroup.add(shirtTorso, vestOverlay, vestHemRib, shirtVZone);
    attachCollarAndTrapeziusBase(THREE, MAT, game.torsoGroup, 0.525, MAT.protagonistShirt, MAT.skinWarm, darkInnerMat);

    // 首と解剖学的頭部
    game.headGroup = new THREE.Group();
    game.headGroup.position.set(0, 0.57, 0.006);
    game.torsoGroup.add(game.headGroup);

    var neck = new THREE.Mesh(createContinuousNeckGeometry(THREE), MAT.skinWarm);
    neck.position.y = -0.042;
    var headMesh = new THREE.Mesh(createSculptedHeadGeometry(THREE, 0.138, 1.0, 1.0), MAT.skinWarm);
    headMesh.position.y = 0.098;
    headMesh.castShadow = true;
    headMesh.receiveShadow = true;
    game.headGroup.add(neck, headMesh);

    buildHairstyleOrHeadwear(THREE, MAT, game.headGroup, 'protagonist_active', MAT.hairDark);
    game.protagonistFace = attachAnatomicalFace(THREE, MAT, game.headGroup, 0.138, MAT.skinWarm, MAT.hairDark, true);

    // 左右の腕（2ボーンIK＋2段ロールアップシャツ袖＋肥大化上腕・前腕＋肘包み＋握り拳）
    game.upperArmLen = 0.28;
    game.foreArmLen = 0.27;
    game.arms = [];

    var upperGeo = createSculptedLimbLathe(THREE, game.upperArmLen, 0.043, 0.021, 22, 18, false);
    var foreGeo = createSculptedLimbLathe(THREE, game.foreArmLen, 0.037, 0.015, 22, 18, false);
    var deltoidGeo = createTailoredTorsoGeometry(THREE, 0.095, 0.044, 0.056, 0.054, 0.044, 0.95);

    for (var aSide = -1; aSide <= 1; aSide += 2) {
      var shoulderPivot = new THREE.Group();
      shoulderPivot.position.set(aSide * 0.172, 0.458, 0.0);
      game.torsoGroup.add(shoulderPivot);

      // シャツ肩包み袖山キャップ＋2段折り返しロールカフス＋内側の陰
      var rolledCuff = createProtagonistRolledSleeveGroup(THREE, MAT.protagonistShirt, darkInnerMat);
      shoulderPivot.add(rolledCuff);

      var deltoidMesh = new THREE.Mesh(deltoidGeo, MAT.skinWarm);
      deltoidMesh.position.y = -0.065;
      deltoidMesh.castShadow = true;
      var bicepsMesh = new THREE.Mesh(upperGeo, MAT.skinWarm);
      bicepsMesh.castShadow = true;
      shoulderPivot.add(deltoidMesh, bicepsMesh);

      var elbowPivot = new THREE.Group();
      elbowPivot.position.set(0, -game.upperArmLen, 0);
      shoulderPivot.add(elbowPivot);

      var elbowJointMesh = createElbowJointWrapMesh(THREE, MAT.skinWarm);

      var forearmMesh = new THREE.Mesh(foreGeo, MAT.skinWarm);
      forearmMesh.castShadow = true;

      var fistGroup = createSculptedHandGroup(THREE, MAT.skinWarm, aSide, 1.02, 'grip', false);
      fistGroup.position.y = -game.foreArmLen + 0.006;
      elbowPivot.add(elbowJointMesh, forearmMesh, fistGroup);

      game.arms.push({
        side: aSide,
        shoulder: shoulderPivot,
        elbow: elbowPivot,
        deltoid: deltoidMesh,
        cuff: rolledCuff,
        biceps: bicepsMesh,
        forearm: forearmMesh,
        fist: fistGroup
      });
    }

    // 尻もち復帰操作用の透明ヒットコライダー（半径 0.45m 完全維持）
    game.protagonistCollider = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8), MAT.effectRipple);
    game.protagonistCollider.position.set(0, 0.72, 0);
    game.protagonistRoot.add(game.protagonistCollider);
  }

  /**
   * 目の高さから3D視線ベクトル方向に伸びるピッチ連動3D視線フラスタムメッシュ群を生成
   */
  function create3DGazeFrustum(THREE, TEX, isConductor) {
    var len = isConductor ? 1.95 : 1.45;
    var endHalfW = isConductor ? 0.56 : 0.40;
    var startHalfW = 0.045;

    function makeTrapezoidPlane(rotZ) {
      var geo = new THREE.PlaneGeometry(1, 1, 1, 1);
      var pos = geo.attributes.position;
      pos.setXYZ(0, -endHalfW, 0, len);
      pos.setXYZ(1, endHalfW, 0, len);
      pos.setXYZ(2, -startHalfW, 0, 0.08);
      pos.setXYZ(3, startHalfW, 0, 0.08);
      geo.rotateZ(rotZ);
      geo.computeVertexNormals();
      return geo;
    }

    var mat = new THREE.MeshBasicMaterial({
      map: TEX.gazeBeam,
      color: 0x8ec8dc,
      transparent: true,
      opacity: 0.07,
      side: THREE.DoubleSide,
      depthWrite: false,
      fog: false
    });

    var pivot = new THREE.Group();
    var bladeH = new THREE.Mesh(makeTrapezoidPlane(0), mat);
    var bladeV = new THREE.Mesh(makeTrapezoidPlane(Math.PI * 0.5), mat);
    bladeH.renderOrder = 4;
    bladeV.renderOrder = 4;
    pivot.add(bladeH, bladeV);

    return { pivot: pivot, material: mat, length: len };
  }

  /**
   * 乗客6名＋巡回車掌1名の完全個別3Dリグ構築
   */
  function createBespokeObserverRig(THREE, MAT, TEX, spec, isConductor) {
    var id = spec.id;
    var profiles = {
      pax_stage1_window: {
        heightScale: 1.07, widthScale: 0.91, jawScale: 0.93,
        skinMat: MAT.skinFair, hairStyle: 'parted_wave', hairMat: MAT.hairDark,
        upperMat: MAT.coatTealCotton, lowerMat: MAT.slacksCharcoalTwill, shoeMat: MAT.leatherBlackShoe,
        handMat: MAT.skinFair, coatSkirt: true, pleatedSkirt: false, hasInnerShirtCuff: true,
        poseType: 'window_strap_tote', breathPeriod: 4.1, breathPhase: 0.4
      },
      pax_stage1_sleeper: {
        heightScale: 0.98, widthScale: 1.18, jawScale: 1.14,
        skinMat: MAT.skinWarm, hairStyle: 'tweed_flat_cap', hairMat: MAT.hairChestnut,
        upperMat: MAT.cardiganOchreKnit, lowerMat: MAT.corduroyBrownTwill, shoeMat: MAT.leatherDarkShoe,
        handMat: MAT.skinWarm, coatSkirt: false, pleatedSkirt: false, hasInnerShirtCuff: false,
        poseType: 'sleeper_arms_crossed', breathPeriod: 4.7, breathPhase: 1.8
      },
      pax_stage2_reader_right: {
        heightScale: 0.92, widthScale: 0.89, jawScale: 0.92,
        skinMat: MAT.skinFair, hairStyle: 'inward_bob', hairMat: MAT.hairChestnut,
        upperMat: MAT.blazerPlumCotton, lowerMat: MAT.skirtNavyPleated, shoeMat: MAT.leatherDarkShoe,
        handMat: MAT.skinFair, coatSkirt: false, pleatedSkirt: true, hasInnerShirtCuff: true,
        poseType: 'reader_glasses_book', breathPeriod: 3.8, breathPhase: 2.9
      },
      pax_stage2_stand_near: {
        heightScale: 1.02, widthScale: 1.00, jawScale: 0.98,
        skinMat: MAT.skinTan, hairStyle: 'spiky_short', hairMat: MAT.hairDark,
        upperMat: MAT.parkaOliveCotton, lowerMat: MAT.denimIndigoTwill, shoeMat: MAT.sneakerUpperNavy,
        handMat: MAT.skinTan, coatSkirt: false, pleatedSkirt: false, hasInnerShirtCuff: false,
        poseType: 'youth_parka_notebook', breathPeriod: 3.6, breathPhase: 4.1
      },
      pax_stage2_seat_left_near: {
        heightScale: 0.90, widthScale: 0.96, jawScale: 0.96,
        skinMat: MAT.skinWarm, hairStyle: 'silver_bun', hairMat: MAT.hairSilver,
        upperMat: MAT.coatForestHerringbone, lowerMat: MAT.skirtBrownLong, shoeMat: MAT.leatherDarkShoe,
        handMat: MAT.skinWarm, coatSkirt: false, pleatedSkirt: true, longSkirt: true, hasInnerShirtCuff: false,
        poseType: 'elder_muffler_handbag', breathPeriod: 4.5, breathPhase: 5.2
      },
      pax_stage2_stand_mid: {
        heightScale: 1.05, widthScale: 1.08, jawScale: 1.05,
        skinMat: MAT.skinTan, hairStyle: 'exec_crop', hairMat: MAT.hairDark,
        upperMat: MAT.suitCharcoalHerringbone, lowerMat: MAT.slacksCharcoalTwill, shoeMat: MAT.leatherBlackShoe,
        handMat: MAT.skinTan, coatSkirt: false, pleatedSkirt: false, hasInnerShirtCuff: true,
        poseType: 'businessman_suit_briefcase', breathPeriod: 4.0, breathPhase: 0.9
      },
      conductor_patrol: {
        heightScale: 1.03, widthScale: 1.02, jawScale: 1.0,
        skinMat: MAT.skinWarm, hairStyle: 'conductor_cap', hairMat: MAT.hairDark,
        upperMat: MAT.conductorUniform, lowerMat: MAT.conductorUniform, shoeMat: MAT.leatherBlackShoe,
        handMat: MAT.gloveWhiteCloth, coatSkirt: false, pleatedSkirt: false, hasInnerShirtCuff: true,
        poseType: 'conductor_patrol', breathPeriod: 3.7, breathPhase: 2.2
      }
    };

    var pf = profiles[id] || profiles.pax_stage1_window;
    var scaleZ = pf.widthScale * 0.65 + 0.35;
    var darkInnerMat = MAT.cuffInnerDark || MAT.rubberGasket;

    var root = new THREE.Group();
    root.position.set(spec.pos.x, 0, spec.pos.z);

    var seatSign = spec.pos.x < 0 ? 1 : -1;
    var baseBodyYaw = 0.0;
    if (spec.seated) {
      baseBodyYaw = seatSign > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
    } else if (!isConductor) {
      if (id === 'pax_stage1_window') baseBodyYaw = Math.PI * 0.44;
      else if (id === 'pax_stage2_stand_near') baseBodyYaw = Math.PI * 0.62;
      else if (id === 'pax_stage2_stand_mid') baseBodyYaw = -Math.PI * 0.55;
    }

    // 体格スケールグループ
    var scaleGroup = new THREE.Group();
    scaleGroup.scale.set(pf.widthScale, pf.heightScale, scaleZ);
    root.add(scaleGroup);

    var bodyGroup = new THREE.Group();
    bodyGroup.rotation.y = baseBodyYaw;
    scaleGroup.add(bodyGroup);

    // -------------------------------------------------------------------------
    // 1. 下半身（着席連続階層＆ドレープスカート / 立位コントラポスト連続膝＆靴下足首）
    // -------------------------------------------------------------------------
    var seatZOffset = spec.seated ? -0.05 : 0.0; // 着席乗客の骨盤を座席奥へ0.05m深く座らせる
    var baseTorsoPitch = 0.0;
    var shoeRefs = [];

    if (spec.seated) {
      if (id === 'pax_stage1_sleeper') baseTorsoPitch = -0.13;
      else if (id === 'pax_stage2_reader_right') baseTorsoPitch = 0.07;
      else if (id === 'pax_stage2_seat_left_near') baseTorsoPitch = -0.06;

      var seatHipY = 0.482 / pf.heightScale;
      var seatHip = new THREE.Mesh(
        createTailoredTorsoGeometry(THREE, 0.145, 0.118, 0.138, 0.136, 0.130, 0.80),
        pf.lowerMat
      );
      seatHip.position.set(0, seatHipY - 0.055, seatZOffset);
      seatHip.castShadow = true;
      bodyGroup.add(seatHip);

      // スカート着用の着席乗客には腰から膝頭を経て重力方向へ垂れる28×12分割ドレープスカートを適用
      if (pf.pleatedSkirt) {
        var seatedSkirt = new THREE.Mesh(
          createSeatedDrapeSkirtGeometry(THREE, seatHipY, seatZOffset, !!pf.longSkirt, pf.longSkirt ? 12 : 18),
          pf.lowerMat
        );
        seatedSkirt.castShadow = true;
        seatedSkirt.receiveShadow = true;
        bodyGroup.add(seatedSkirt);
      }

      var thighLen = 0.35;
      var kneeWorldY = (seatHipY - 0.015) * pf.heightScale;
      var shinToFloorLocal = Math.max(0.36, (kneeWorldY - 0.002) / pf.heightScale);
      var calfLen = shinToFloorLocal - 0.055;

      var sThighGeo = createSculptedLegLathe(THREE, thighLen, 0.063, 0.052, 0.008, 0.40);
      var sCalfGeo = createSculptedLegLathe(THREE, calfLen, 0.051, 0.037, 0.008, 0.34);

      for (var ls = -1; ls <= 1; ls += 2) {
        var hipSpreadX = pf.pleatedSkirt ? 0.056 : 0.082;
        var legSplayY = 0.0;
        var shinSlantZ = 0.0;
        var shinPitchAdjust = 0.0;

        if (id === 'pax_stage1_sleeper') {
          // 居眠り男性：膝を少し開いたリラックス脚角（左右 ±0.11 rad 外開き、足先非対称）
          legSplayY = ls * 0.11;
          shinPitchAdjust = ls < 0 ? 0.06 : -0.03;
        } else if (id === 'pax_stage2_reader_right') {
          // 読書女性：膝を揃えて足首を僅かに斜め（+0.08 rad）に揃えた上品な座り姿
          hipSpreadX = 0.050;
          shinSlantZ = 0.08;
          shinPitchAdjust = -0.04;
        } else if (id === 'pax_stage2_seat_left_near') {
          hipSpreadX = 0.055;
          shinPitchAdjust = -0.02;
        }

        var thighPivot = new THREE.Group();
        thighPivot.position.set(ls * hipSpreadX, seatHipY + (pf.pleatedSkirt ? -0.008 : 0.005), seatZOffset + 0.02);
        var thighPitch = pf.pleatedSkirt ? (-Math.PI * 0.458) : (-Math.PI * 0.482);
        thighPivot.rotation.set(thighPitch, legSplayY, 0);
        bodyGroup.add(thighPivot);

        var legClothMat = pf.pleatedSkirt ? MAT.tightsDark : pf.lowerMat;
        var sThigh = new THREE.Mesh(sThighGeo, pf.pleatedSkirt ? pf.lowerMat : legClothMat);
        if (pf.pleatedSkirt) sThigh.scale.set(0.84, 1.0, 0.84);
        sThigh.castShadow = true;
        sThigh.receiveShadow = true;
        thighPivot.add(sThigh);

        // 連続膝ピボット（SphereGeometry(0.052, 16, 12) ベースの膝頭・折り目メッシュ付き）
        var kneePivot = new THREE.Group();
        kneePivot.position.set(0, -thighLen, 0);
        kneePivot.rotation.set(-thighPitch + shinPitchAdjust, 0, shinSlantZ);
        thighPivot.add(kneePivot);

        var kneeCap = new THREE.Mesh(
          new THREE.SphereGeometry(pf.pleatedSkirt ? 0.037 : 0.052, 16, 12),
          pf.pleatedSkirt ? MAT.tightsDark : pf.lowerMat
        );
        kneeCap.scale.set(0.94, 1.02, 1.06);
        kneeCap.castShadow = true;

        var sCalf = new THREE.Mesh(sCalfGeo, legClothMat);
        sCalf.castShadow = true;
        sCalf.receiveShadow = true;

        // 靴下／タイツ足首メッシュ（長さ 0.07m）
        var sAnkleSock = new THREE.Mesh(
          new THREE.CylinderGeometry(0.034, 0.031, 0.072, 14),
          MAT.tightsDark
        );
        sAnkleSock.position.set(0, -calfLen - 0.015, 0.004);
        sAnkleSock.castShadow = true;

        var sShoe = createWeltedShoeGroup(THREE, pf.shoeMat, MAT.rubberDark, 0.185, 0.078, 0.058);
        sShoe.position.set(0, -shinToFloorLocal, 0.036);
        if (id === 'pax_stage1_sleeper') {
          sShoe.rotation.y = ls * 0.09 + 0.03;
        }

        kneePivot.add(kneeCap, sCalf, sAnkleSock, sShoe);
        shoeRefs.push(sShoe);
      }
    } else {
      // 立位乗客・車掌：片足重心コントラポスト（骨盤ロール 0.035 rad、遊脚膝曲げ 0.09 rad、つま先外開き 0.10..0.16 rad）
      var contraSign = (id === 'pax_stage2_stand_mid') ? -1 : 1;
      var useContra = !isConductor;
      var pelvisRoll = useContra ? (contraSign * 0.035) : 0.0;

      var standHip = new THREE.Mesh(
        createTailoredTorsoGeometry(THREE, 0.16, 0.118, 0.138, 0.136, 0.132, 0.78),
        pf.lowerMat
      );
      standHip.position.set(0, 0.69, 0);
      standHip.rotation.z = pelvisRoll;
      standHip.castShadow = true;
      bodyGroup.add(standHip);

      if (pf.coatSkirt) {
        var coatHem = new THREE.Mesh(
          createPleatedSkirtGeometry(THREE, 0.44, 0.148, 0.198, 6, 0.78),
          pf.upperMat
        );
        coatHem.position.set(0, 0.58, 0);
        coatHem.rotation.z = pelvisRoll * 0.5;
        coatHem.castShadow = true;
        bodyGroup.add(coatHem);
      }

      var legPivots = [];
      var stThighGeo = createSculptedLegLathe(THREE, 0.38, 0.064, 0.052, 0.009, 0.40);
      var stCalfGeo = createSculptedLegLathe(THREE, 0.35, 0.052, 0.039, 0.008, 0.34);

      for (var s = -1; s <= 1; s += 2) {
        var isFreeLeg = useContra && (s === contraSign);
        var legPivot = new THREE.Group();
        legPivot.position.set(s * 0.088, 0.77, isFreeLeg ? 0.018 : -0.008);

        var lThigh = new THREE.Mesh(stThighGeo, pf.lowerMat);
        lThigh.castShadow = true;

        var stKneePivot = new THREE.Group();
        stKneePivot.position.set(0, -0.38, 0);
        legPivot.add(lThigh, stKneePivot);

        var stKneeCap = new THREE.Mesh(new THREE.SphereGeometry(0.051, 14, 10), pf.lowerMat);
        stKneeCap.scale.set(0.95, 1.02, 1.04);

        var lCalf = new THREE.Mesh(stCalfGeo, pf.lowerMat);
        lCalf.castShadow = true;

        var stSock = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.032, 0.072, 14), MAT.tightsDark);
        stSock.position.set(0, -0.352, 0.004);
        stSock.castShadow = true;

        var soleMat = (id === 'pax_stage2_stand_near') ? MAT.sneakerSoleWhite : MAT.rubberDark;
        var stShoe = createWeltedShoeGroup(THREE, pf.shoeMat, soleMat, 0.195, 0.084, 0.065);
        stShoe.position.set(0, -0.39, 0.035);
        // 自然なつま先外開き（0.10..0.16 rad）
        stShoe.rotation.y = s * (isFreeLeg ? 0.155 : 0.105);

        if (isFreeLeg) {
          legPivot.rotation.x = -0.055;
          stKneePivot.rotation.x = 0.095;
          stShoe.rotation.x = -0.04;
        }

        stKneePivot.add(stKneeCap, lCalf, stSock, stShoe);
        bodyGroup.add(legPivot);
        legPivots.push(legPivot);
        shoeRefs.push(stShoe);
      }
      bodyGroup.userData.legPivots = legPivots;
    }

    // -------------------------------------------------------------------------
    // 2. 上半身（テーラード胴体＋僧帽筋・立体台襟＋個別衣装ディテール）
    // -------------------------------------------------------------------------
    var torsoBaseY = spec.seated ? (0.49 / pf.heightScale) : 0.77;
    var torsoH = spec.seated ? 0.47 : 0.50;
    var upperTorso = new THREE.Group();
    upperTorso.position.set(0, torsoBaseY, seatZOffset);
    upperTorso.rotation.x = baseTorsoPitch;
    if (!spec.seated && !isConductor) {
      upperTorso.rotation.z = ((id === 'pax_stage2_stand_mid') ? 1 : -1) * 0.018;
    }
    bodyGroup.add(upperTorso);

    var torsoMesh = new THREE.Mesh(
      createTailoredTorsoGeometry(THREE, torsoH, 0.134, 0.138, 0.168, 0.172, 0.76),
      pf.upperMat
    );
    torsoMesh.castShadow = true;
    torsoMesh.receiveShadow = true;
    upperTorso.add(torsoMesh);

    // 襟ぐり・僧帽筋スロープ＆立体台襟リングを胴体上端へ一体装着
    var standCollarMat = (id === 'pax_stage2_stand_mid' || id === 'pax_stage2_reader_right')
      ? MAT.protagonistShirt
      : (id === 'pax_stage2_seat_left_near' ? MAT.mufflerMustardKnit : pf.upperMat);
    attachCollarAndTrapeziusBase(THREE, MAT, upperTorso, torsoH, standCollarMat, pf.skinMat, darkInnerMat);

    if (id === 'pax_stage1_window') {
      for (var cw = -1; cw <= 1; cw += 2) {
        var coatCollar = new THREE.Mesh(
          createBeveledExtrude(THREE, 0.062, 0.045, 0.022, 0.010, 0.004),
          pf.upperMat
        );
        coatCollar.position.set(cw * 0.048, torsoH - 0.008, 0.082);
        coatCollar.rotation.set(0.25, -cw * 0.35, -cw * 0.28);
        upperTorso.add(coatCollar);
      }
      for (var cb = 0; cb < 4; cb++) {
        var cBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.007, 12), MAT.leatherDarkShoe);
        cBtn.rotation.x = Math.PI * 0.5;
        cBtn.position.set(0.008, 0.08 + cb * 0.10, 0.128);
        upperTorso.add(cBtn);
      }
    } else if (id === 'pax_stage1_sleeper') {
      var innerShirt = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.085, 0.18, 0.024, 0.014, 0.005),
        MAT.protagonistShirt
      );
      innerShirt.position.set(0, torsoH - 0.11, 0.116);
      upperTorso.add(innerShirt);
      for (var scs = -1; scs <= 1; scs += 2) {
        var shawlRib = new THREE.Mesh(
          createBeveledExtrude(THREE, 0.036, 0.26, 0.030, 0.012, 0.006),
          pf.upperMat
        );
        shawlRib.position.set(scs * 0.044, torsoH - 0.14, 0.126);
        shawlRib.rotation.z = scs * 0.20;
        upperTorso.add(shawlRib);
      }
    } else if (id === 'pax_stage2_reader_right') {
      var blouseV = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.076, 0.16, 0.022, 0.012, 0.004),
        MAT.protagonistShirt
      );
      blouseV.position.set(0, torsoH - 0.10, 0.114);
      upperTorso.add(blouseV);
      for (var lp = -1; lp <= 1; lp += 2) {
        var lapel = new THREE.Mesh(
          createBeveledExtrude(THREE, 0.038, 0.18, 0.018, 0.008, 0.004),
          pf.upperMat
        );
        lapel.position.set(lp * 0.044, torsoH - 0.11, 0.124);
        lapel.rotation.z = lp * 0.24;
        upperTorso.add(lapel);
      }
    } else if (id === 'pax_stage2_stand_near') {
      var hoodOuter = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.038, 12, 20, Math.PI * 1.25), pf.upperMat);
      hoodOuter.position.set(0, torsoH - 0.02, -0.052);
      hoodOuter.rotation.set(1.15, 0, -Math.PI * 0.125);
      hoodOuter.castShadow = true;
      var zipFlap = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.028, torsoH * 0.88, 0.016, 0.006, 0.003),
        pf.upperMat
      );
      zipFlap.position.set(0, torsoH * 0.48, 0.126);
      upperTorso.add(hoodOuter, zipFlap);
    } else if (id === 'pax_stage2_seat_left_near') {
      var mufflerLoopA = new THREE.Mesh(new THREE.TorusGeometry(0.090, 0.028, 12, 24), MAT.mufflerMustardKnit);
      mufflerLoopA.rotation.x = Math.PI * 0.5 + 0.12;
      mufflerLoopA.position.set(0, torsoH + 0.004, 0.01);
      mufflerLoopA.castShadow = true;
      var mufflerTail = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.054, 0.16, 0.024, 0.012, 0.005),
        MAT.mufflerMustardKnit
      );
      mufflerTail.position.set(0.032, torsoH - 0.10, 0.128);
      mufflerTail.rotation.z = -0.14;
      mufflerTail.castShadow = true;
      upperTorso.add(mufflerLoopA, mufflerTail);
    } else if (id === 'pax_stage2_stand_mid') {
      var suitShirt = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.082, 0.19, 0.022, 0.012, 0.004),
        MAT.protagonistShirt
      );
      suitShirt.position.set(0, torsoH - 0.11, 0.118);
      var tieKnot = new THREE.Mesh(createBeveledExtrude(THREE, 0.024, 0.026, 0.018, 0.006, 0.003), MAT.tieBurgundy);
      tieKnot.position.set(0, torsoH - 0.028, 0.128);
      var tieBlade = new THREE.Mesh(createBeveledExtrude(THREE, 0.030, 0.18, 0.014, 0.006, 0.003), MAT.tieBurgundy);
      tieBlade.position.set(0, torsoH - 0.13, 0.132);
      upperTorso.add(suitShirt, tieKnot, tieBlade);
      for (var sl = -1; sl <= 1; sl += 2) {
        var suitLapel = new THREE.Mesh(
          createBeveledExtrude(THREE, 0.036, 0.21, 0.018, 0.007, 0.003),
          pf.upperMat
        );
        suitLapel.position.set(sl * 0.045, torsoH - 0.12, 0.126);
        suitLapel.rotation.z = sl * 0.22;
        upperTorso.add(suitLapel);
      }
    } else if (isConductor) {
      for (var b = 0; b < 3; b++) {
        var btn = new THREE.Mesh(new THREE.SphereGeometry(0.012, 12, 10), MAT.metalBrass);
        btn.position.set(0, 0.16 + b * 0.105, 0.132);
        upperTorso.add(btn);
      }
      for (var ep = -1; ep <= 1; ep += 2) {
        var epaulet = new THREE.Mesh(
          createBeveledExtrude(THREE, 0.068, 0.014, 0.034, 0.006, 0.002),
          MAT.metalBrass
        );
        epaulet.position.set(ep * 0.135, torsoH - 0.012, 0);
        epaulet.rotation.z = -ep * 0.16;
        upperTorso.add(epaulet);
      }
      var bagStrap = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.026, 0.56, 0.016, 0.005, 0.002),
        MAT.leatherStrap
      );
      bagStrap.position.set(0, torsoH * 0.50, 0.128);
      bagStrap.rotation.z = 0.56;
      var bagStrapBack = bagStrap.clone();
      bagStrapBack.position.z = -0.105;
      bagStrapBack.rotation.z = -0.56;
      var condBag = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.085, 0.15, 0.18, 0.022, 0.008),
        MAT.leatherDarkShoe
      );
      condBag.position.set(-0.165, 0.02, 0.02);
      condBag.castShadow = true;
      var bagClasp = new THREE.Mesh(new THREE.SphereGeometry(0.011, 10, 8), MAT.metalBrass);
      bagClasp.position.set(-0.212, 0.03, 0.02);
      upperTorso.add(bagStrap, bagStrapBack, condBag, bagClasp);
    }

    // -------------------------------------------------------------------------
    // 3. 連続衣服造形の2関節腕（袖山キャップ＋上腕0.86端＋肘包み球＋立体袖口カフス＆白シャツ内袖＋手首柱＆手）
    // -------------------------------------------------------------------------
    var uArmLen = 0.24;
    var fArmSleeveLen = 0.215; // 前腕衣服メッシュ下端 y = -0.215 で立体袖口カフスに接続
    var uArmGeo = createSculptedLimbLathe(THREE, uArmLen, 0.041, 0.006, 16, 18, false);
    var fArmGeo = createSculptedLimbLathe(THREE, fArmSleeveLen, 0.036, 0.005, 16, 16, true);

    var sleeveCapGeo = new THREE.SphereGeometry(0.052, 18, 14);
    sleeveCapGeo.scale(0.96, 1.12, 0.92);

    var armRigs = {};
    var propRefs = {};
    var shoulderDropExtra = (id === 'pax_stage1_sleeper') ? 0.010 : 0.0;

    for (var as = -1; as <= 1; as += 2) {
      var shPivot = new THREE.Group();
      shPivot.position.set(as * 0.162, torsoH - 0.048 - shoulderDropExtra, 0.0);
      upperTorso.add(shPivot);

      // 胴体肩口と上腕を滑らかに橋渡しする楕円袖山キャップ
      var sleeveCap = new THREE.Mesh(sleeveCapGeo, pf.upperMat);
      sleeveCap.position.set(-as * 0.004, -0.006, 0.0);
      sleeveCap.castShadow = true;
      shPivot.add(sleeveCap);

      var uArm = new THREE.Mesh(uArmGeo, pf.upperMat);
      uArm.castShadow = true;
      shPivot.add(uArm);

      var elPivot = new THREE.Group();
      elPivot.position.set(0, -uArmLen, 0);
      shPivot.add(elPivot);

      // 肘関節包み球＋内曲げシワ造形（半径 0.038m、16×12分割）
      var elbowWrap = createElbowJointWrapMesh(THREE, pf.upperMat);
      elPivot.add(elbowWrap);

      var fArm = new THREE.Mesh(fArmGeo, pf.upperMat);
      fArm.castShadow = true;
      elPivot.add(fArm);

      // 立体袖口カフス（外径 0.039m、折り返し厚み 5mm、暗い内側開口部＋スーツ/制服の1cm覗く白シャツ内袖）
      var cuffGroup = createFoldedSleeveCuffGroup(
        THREE,
        pf.upperMat,
        darkInnerMat,
        0.039,
        0.028,
        pf.hasInnerShirtCuff ? MAT.protagonistShirt : null
      );
      cuffGroup.position.y = -(fArmSleeveLen - 0.026);
      elPivot.add(cuffGroup);

      if (isConductor) {
        var cuffGold = new THREE.Mesh(new THREE.TorusGeometry(0.0385, 0.0038, 8, 18), MAT.metalBrass);
        cuffGold.rotation.x = Math.PI * 0.5;
        cuffGold.position.y = -0.192;
        elPivot.add(cuffGold);
      }

      var handMode = (
        (id === 'pax_stage1_window' && as === 1) ||
        (id === 'pax_stage2_stand_mid' && as === -1)
      ) ? 'grip' : 'relaxed';
      var handGroup = createSculptedHandGroup(THREE, pf.handMat, as, 0.90, handMode, true);
      handGroup.position.y = pf.hasInnerShirtCuff ? -0.236 : -0.228;
      elPivot.add(handGroup);

      if (as < 0) armRigs.left = { shoulder: shPivot, elbow: elPivot, hand: handGroup, uLen: uArmLen, fLen: 0.242 };
      else armRigs.right = { shoulder: shPivot, elbow: elPivot, hand: handGroup, uLen: uArmLen, fLen: 0.242 };
    }

    // キャラクターごとの腕ポーズと固有持ち物配置
    var strapGripArm = null;
    if (pf.poseType === 'window_strap_tote') {
      // 右手は実在する背景つり革リングのワールド座標へ毎フレーム solveTwoBoneArmIK で正確に解決する
      strapGripArm = 'right';
      armRigs.right.shoulder.rotation.set(-2.52, 0.15, -0.26);
      armRigs.right.elbow.rotation.set(-0.55, 0, 0.12);
      armRigs.left.shoulder.rotation.set(-0.24, 0.05, -0.10);
      armRigs.left.elbow.rotation.set(-0.68, 0, 0.18);

      var toteGroup = new THREE.Group();
      var toteBody = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.09, 0.24, 0.28, 0.020, 0.008),
        MAT.leatherStrap
      );
      toteBody.position.set(-0.185, 0.06, -0.02);
      toteBody.castShadow = true;
      var toteHandle = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.010, 8, 22, Math.PI), MAT.leatherDarkShoe);
      toteHandle.rotation.y = Math.PI * 0.5;
      toteHandle.position.set(-0.168, 0.22, -0.02);
      toteHandle.scale.set(0.55, 1.35, 1.0);
      toteGroup.add(toteBody, toteHandle);
      upperTorso.add(toteGroup);
    } else if (pf.poseType === 'sleeper_arms_crossed') {
      armRigs.left.shoulder.rotation.set(-0.74, 0.22, 0.34);
      armRigs.left.elbow.rotation.set(-1.36, 0.25, 0.90);
      armRigs.right.shoulder.rotation.set(-0.78, -0.22, -0.34);
      armRigs.right.elbow.rotation.set(-1.32, -0.25, -0.90);
    } else if (pf.poseType === 'reader_glasses_book') {
      armRigs.left.shoulder.rotation.set(-0.58, 0.14, 0.20);
      armRigs.left.elbow.rotation.set(-1.08, 0.18, 0.34);
      armRigs.right.shoulder.rotation.set(-0.58, -0.14, -0.20);
      armRigs.right.elbow.rotation.set(-1.08, -0.18, -0.34);

      var bookGroup = new THREE.Group();
      bookGroup.position.set(0, 0.12, 0.27);
      bookGroup.rotation.x = -0.58;
      for (var pg = -1; pg <= 1; pg += 2) {
        var coverSide = new THREE.Mesh(
          createBeveledExtrude(THREE, 0.115, 0.155, 0.008, 0.008, 0.002),
          MAT.leatherStrap
        );
        coverSide.position.set(pg * 0.058, 0, 0);
        coverSide.rotation.y = -pg * 0.26;
        coverSide.castShadow = true;

        var pageBlock = new THREE.Mesh(
          createBeveledExtrude(THREE, 0.106, 0.146, 0.016, 0.005, 0.003),
          MAT.bookPageCream
        );
        pageBlock.position.set(pg * 0.054, 0, 0.010);
        pageBlock.rotation.y = -pg * 0.26;
        bookGroup.add(coverSide, pageBlock);
      }
      var spine = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.158, 12), MAT.leatherDarkShoe);
      spine.position.set(0, 0, -0.006);
      bookGroup.add(spine);
      upperTorso.add(bookGroup);
      propRefs.book = bookGroup;
    } else if (pf.poseType === 'youth_parka_notebook') {
      // 片手（右手）で手元の手帳を見つつ、左手は腰ポケット／ポール近傍に自然に添えるコントラポスト立ち姿
      var packGroup = new THREE.Group();
      var packBody = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.25, 0.33, 0.13, 0.045, 0.015),
        MAT.backpackCanvas
      );
      packBody.position.set(0, 0.22, -0.16);
      packBody.castShadow = true;
      var packPocket = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.20, 0.15, 0.05, 0.025, 0.010),
        MAT.backpackCanvas
      );
      packPocket.position.set(0, 0.15, -0.23);
      packGroup.add(packBody, packPocket);
      for (var ps = -1; ps <= 1; ps += 2) {
        var pStrap = new THREE.Mesh(
          createBeveledExtrude(THREE, 0.032, 0.38, 0.022, 0.006, 0.003),
          MAT.leatherDarkShoe
        );
        pStrap.position.set(ps * 0.105, 0.28, 0.118);
        packGroup.add(pStrap);
      }
      upperTorso.add(packGroup);

      armRigs.right.shoulder.rotation.set(-0.56, -0.16, -0.18);
      armRigs.right.elbow.rotation.set(-1.14, -0.22, -0.28);
      armRigs.left.shoulder.rotation.set(0.14, 0.10, -0.18);
      armRigs.left.elbow.rotation.set(-0.52, 0.12, 0.36);

      var notebook = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.095, 0.145, 0.016, 0.010, 0.004),
        MAT.leatherDarkShoe
      );
      notebook.position.set(0.035, 0.145, 0.245);
      notebook.rotation.set(-0.74, -0.12, 0.05);
      notebook.castShadow = true;
      upperTorso.add(notebook);
      propRefs.notebook = notebook;
    } else if (pf.poseType === 'elder_muffler_handbag') {
      // ハンドバッグの上面（y ≈ 0.11, z ≈ 0.22）に左右の手が実際に重なって触れる肘・手首角
      armRigs.left.shoulder.rotation.set(-0.50, 0.18, 0.26);
      armRigs.left.elbow.rotation.set(-0.96, 0.24, 0.56);
      armRigs.left.hand.rotation.set(0.45, 0.15, -0.35);

      armRigs.right.shoulder.rotation.set(-0.52, -0.18, -0.26);
      armRigs.right.elbow.rotation.set(-0.98, -0.24, -0.58);
      armRigs.right.hand.rotation.set(0.48, -0.15, 0.38);

      var handbag = new THREE.Group();
      handbag.position.set(0, 0.038, 0.215);
      var hbBody = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.19, 0.125, 0.088, 0.025, 0.010),
        MAT.leatherDarkShoe
      );
      hbBody.castShadow = true;
      var hbClasp = new THREE.Mesh(new THREE.SphereGeometry(0.011, 10, 8), MAT.metalBrass);
      hbClasp.position.set(0, 0.068, 0);
      var hbHandle = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.007, 8, 18, Math.PI), MAT.leatherDarkShoe);
      hbHandle.position.set(0, 0.064, 0);
      hbHandle.rotation.x = 0.35;
      handbag.add(hbBody, hbClasp, hbHandle);
      upperTorso.add(handbag);
    } else if (pf.poseType === 'businessman_suit_briefcase') {
      // 左手は実在する背景つり革リングのワールド座標へ毎フレーム solveTwoBoneArmIK で正確に解決する
      strapGripArm = 'left';
      armRigs.left.shoulder.rotation.set(-2.38, -0.12, 0.24);
      armRigs.left.elbow.rotation.set(-0.62, 0, -0.10);
      armRigs.right.shoulder.rotation.set(-0.05, 0, 0.07);
      armRigs.right.elbow.rotation.set(-0.16, 0, 0);

      var bcase = new THREE.Group();
      bcase.position.set(0.02, -0.18, 0.0);
      var bcBody = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.075, 0.27, 0.37, 0.018, 0.008),
        MAT.leatherBlackShoe
      );
      bcBody.castShadow = true;
      var bcHandle = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.008, 8, 16, Math.PI), MAT.leatherBlackShoe);
      bcHandle.rotation.y = Math.PI * 0.5;
      bcHandle.position.y = 0.145;
      var bcLatchA = new THREE.Mesh(createBeveledExtrude(THREE, 0.082, 0.018, 0.022, 0.004, 0.002), MAT.metalBrass);
      bcLatchA.position.set(0, 0.12, 0.10);
      var bcLatchB = bcLatchA.clone();
      bcLatchB.position.z = -0.10;
      bcase.add(bcBody, bcHandle, bcLatchA, bcLatchB);
      armRigs.right.hand.add(bcase);
    } else if (pf.poseType === 'conductor_patrol') {
      armRigs.left.shoulder.rotation.set(0, 0, -0.09);
      armRigs.left.elbow.rotation.set(-0.22, 0, 0);
      armRigs.right.shoulder.rotation.set(0, 0, 0.09);
      armRigs.right.elbow.rotation.set(-0.22, 0, 0);
    }

    // -------------------------------------------------------------------------
    // 4. 2段首リグ（upperTorso 子階層の neckMount -> neckPivot [0.45×追従] & headPivot）
    // -------------------------------------------------------------------------
    var neckMount = new THREE.Group();
    neckMount.position.set(0, torsoH + 0.045, 0.008);
    // scaleGroup の非等方スケールを打ち消して頭部の球面・顎形状を歪ませない
    neckMount.scale.set(1.0 / pf.widthScale, 1.0 / pf.heightScale, 1.0 / scaleZ);
    upperTorso.add(neckMount);

    var neckPivot = new THREE.Group();
    neckPivot.position.set(0, -0.042, 0);
    neckMount.add(neckPivot);

    var neckMesh = new THREE.Mesh(createContinuousNeckGeometry(THREE), pf.skinMat);
    neckMesh.castShadow = true;
    neckPivot.add(neckMesh);

    var headPivot = new THREE.Group();
    headPivot.position.set(0, 0.0, 0);
    neckMount.add(headPivot);

    var headBall = new THREE.Mesh(
      createSculptedHeadGeometry(THREE, 0.128, pf.jawScale, pf.widthScale),
      pf.skinMat
    );
    headBall.position.y = 0.096;
    headBall.castShadow = true;
    headBall.receiveShadow = true;
    headPivot.add(headBall);

    buildHairstyleOrHeadwear(THREE, MAT, headPivot, pf.hairStyle, pf.hairMat);
    var face = attachAnatomicalFace(THREE, MAT, headPivot, 0.128, pf.skinMat, pf.hairMat, false);

    if (id === 'pax_stage2_reader_right') {
      var glasses = new THREE.Group();
      glasses.position.set(0, 0.112, 0.118);
      for (var gs = -1; gs <= 1; gs += 2) {
        var rim = new THREE.Mesh(new THREE.TorusGeometry(0.025, 0.0026, 10, 24), MAT.metalBrass);
        rim.position.set(gs * 0.043, 0, 0);
        rim.scale.set(1.08, 0.88, 1.0);
        var lens = new THREE.Mesh(new THREE.CircleGeometry(0.023, 18), MAT.eyeglassLens);
        lens.position.set(gs * 0.043, 0, 0.001);
        lens.scale.set(1.08, 0.88, 1.0);
        var temple = new THREE.Mesh(new THREE.CylinderGeometry(0.002, 0.002, 0.098, 8), MAT.metalBrass);
        temple.rotation.x = Math.PI * 0.5;
        temple.position.set(gs * 0.068, 0.002, -0.048);
        glasses.add(rim, lens, temple);
      }
      var bridge = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0022, 0.032, 8), MAT.metalBrass);
      bridge.rotation.z = Math.PI * 0.5;
      bridge.position.set(0, 0.003, 0);
      glasses.add(bridge);
      headPivot.add(glasses);
    }

    // -------------------------------------------------------------------------
    // 5. 徹底した接地接触AO（左右個別靴底AOパッド2枚＋足元アンビエント遮蔽＋着席乗客の座面＆背もたれ接触AO）
    // -------------------------------------------------------------------------
    root.updateMatrixWorld(true);
    var rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    var shoeAOMeshes = [];
    var sumShoeX = 0, sumShoeZ = 0;

    for (var shIdx = 0; shIdx < shoeRefs.length; shIdx++) {
      var shObj = shoeRefs[shIdx];
      var wPos = new THREE.Vector3();
      var wQuat = new THREE.Quaternion();
      shObj.getWorldPosition(wPos);
      shObj.getWorldQuaternion(wQuat);
      wPos.applyMatrix4(rootInv);

      var fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(wQuat);
      var shoeYaw = Math.atan2(fwd.x, fwd.z);

      var sPadMat = (MAT.shoeSoleAO || MAT.contactAO).clone();
      sPadMat.opacity = 0.86;
      sPadMat.toneMapped = false;
      sPadMat.depthWrite = false;

      var sPad = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.25), sPadMat);
      sPad.rotation.order = 'YXZ';
      sPad.rotation.set(-Math.PI * 0.5, shoeYaw, 0);
      sPad.position.set(wPos.x, 0.0048, wPos.z);
      root.add(sPad);
      shoeAOMeshes.push({ mesh: sPad, shoe: shObj });

      sumShoeX += wPos.x;
      sumShoeZ += wPos.z;
    }

    var ambFootMat = (MAT.footAmbientAO || MAT.contactAO).clone();
    ambFootMat.opacity = 0.36;
    ambFootMat.toneMapped = false;
    ambFootMat.depthWrite = false;
    var ambFootPool = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.44), ambFootMat);
    ambFootPool.rotation.x = -Math.PI * 0.5;
    ambFootPool.position.set(
      shoeRefs.length > 0 ? (sumShoeX / shoeRefs.length) : 0,
      0.0036,
      shoeRefs.length > 0 ? (sumShoeZ / shoeRefs.length) : 0
    );
    root.add(ambFootPool);

    if (spec.seated) {
      // モケット座面上の臀部〜太腿接触AOデカール（0.44m × 0.38m, y = 0.493m, opacity: 0.82）
      var seatAOMat = (MAT.seatContactAO || MAT.contactAO).clone();
      seatAOMat.opacity = 0.82;
      seatAOMat.toneMapped = false;
      seatAOMat.depthWrite = false;
      var seatCushionAO = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.38), seatAOMat);
      seatCushionAO.rotation.x = -Math.PI * 0.5;
      // root基準で通路側(+seatSign)へ少し伸びる臀部〜太腿直下に配置
      seatCushionAO.position.set(seatSign * 0.05, 0.493, 0);
      root.add(seatCushionAO);

      // 背中と背もたれ接触面の背面AOデカール（0.36m × 0.34m, opacity: 0.78）
      var backAOMat = (MAT.seatContactAO || MAT.contactAO).clone();
      backAOMat.opacity = 0.78;
      backAOMat.toneMapped = false;
      backAOMat.depthWrite = false;
      var backrestAO = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.34), backAOMat);
      // 左座席(spec.pos.x = -1.24)の背もたれ内面は x_world ≈ -1.432 (dx = -0.192)、右座席(+1.24)は dx = +0.192
      backrestAO.position.set(-seatSign * 0.192, 0.71, 0);
      backrestAO.rotation.order = 'YXZ';
      backrestAO.rotation.y = seatSign > 0 ? (Math.PI * 0.5) : (-Math.PI * 0.5);
      backrestAO.rotation.x = -0.08;
      root.add(backrestAO);
    }

    // -------------------------------------------------------------------------
    // 6. 目の高さから伸びる3Dピッチ連動視線フラスタム ＋ 床面の補助視線扇形
    // -------------------------------------------------------------------------
    var headWorldY = (torsoBaseY + torsoH + 0.045) * pf.heightScale;
    var gazeFrustum = create3DGazeFrustum(THREE, TEX, isConductor);
    gazeFrustum.pivot.position.set(0, headWorldY + 0.102, 0);
    root.add(gazeFrustum.pivot);

    var coneShape = new THREE.Shape();
    coneShape.moveTo(0, 0);
    var fanRadius = isConductor ? 2.05 : 1.58;
    var fanHalf = isConductor ? 0.48 : 0.40;
    for (var fi = 0; fi <= 18; fi++) {
      var fa = -fanHalf + (fi / 18) * (fanHalf * 2);
      coneShape.lineTo(Math.sin(fa) * fanRadius, Math.cos(fa) * fanRadius);
    }
    coneShape.closePath();
    var coneGeo = new THREE.ShapeGeometry(coneShape);

    var cUv = coneGeo.attributes.uv;
    var cPos = coneGeo.attributes.position;
    var maxW = Math.sin(fanHalf) * fanRadius;
    for (var ui = 0; ui < cUv.count; ui++) {
      var px = cPos.getX(ui);
      var py = cPos.getY(ui);
      var uNorm = clamp(0.5 + px / Math.max(0.01, maxW * 2.0), 0, 1);
      var vNorm = clamp(py / fanRadius, 0, 1);
      cUv.setXY(ui, uNorm, vNorm);
    }
    coneGeo.rotateX(-Math.PI * 0.5);
    coneGeo.rotateY(Math.PI);

    var gazeConeSafeMesh = new THREE.Mesh(coneGeo, MAT.gazeConeSafe);
    var gazeConeWarnMesh = new THREE.Mesh(coneGeo, MAT.gazeConeWarn);
    gazeConeWarnMesh.visible = false;

    var gazeConePivot = new THREE.Group();
    gazeConePivot.position.set(0, 0.016, 0);
    gazeConePivot.add(gazeConeSafeMesh, gazeConeWarnMesh);
    root.add(gazeConePivot);

    return {
      id: id,
      root: root,
      scaleGroup: scaleGroup,
      body: bodyGroup,
      upperTorso: upperTorso,
      baseTorsoY: torsoBaseY,
      baseTorsoPitch: baseTorsoPitch,
      baseTorsoRoll: upperTorso.rotation.z,
      armRigs: armRigs,
      strapGripArm: strapGripArm,
      grippedStrapIndex: -1,
      propRefs: propRefs,
      shoeAOMeshes: shoeAOMeshes,
      ambFootPool: ambFootPool,
      baseBodyYaw: baseBodyYaw,
      headBaseY: 0.0,
      headWorldBaseY: headWorldY,
      neckMount: neckMount,
      neckPivot: neckPivot,
      headPivot: headPivot,
      face: face,
      gazeFrustum: gazeFrustum,
      gazeConePivot: gazeConePivot,
      gazeConeSafeMesh: gazeConeSafeMesh,
      gazeConeWarnMesh: gazeConeWarnMesh,
      isConductor: isConductor,
      seated: spec.seated,
      poseType: pf.poseType,
      breathPeriod: pf.breathPeriod,
      breathPhase: pf.breathPhase
    };
  }

  return {
    buildProtagonist: buildProtagonist,
    createBespokeObserverRig: createBespokeObserverRig,
    createSculptedHeadGeometry: createSculptedHeadGeometry,
    createSculptedLimbLathe: createSculptedLimbLathe
  };
});
