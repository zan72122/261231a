/**
 * character_builder.js
 * 主人公・乗客6名・巡回車掌1名の解剖学的3D造形＆個別衣装・持ち物・視線フラスタム構築モジュール
 * - 素の球体・円柱・カプセル流用を全面廃止
 * - 頭部：32×24分割球をベースにこめかみ引き締め(0.91x)・顎テーパー・後頭部丸みを頂点変形し、立体耳・鼻梁・可動立体眉・クリアコート瞳を付与
 * - 全員2関節腕（上腕＋肘＋前腕 LatheGeometry）＋親指と掌の厚みを持つ面取り立体手メッシュ
 * - 乗客6名＋車掌1名を体格・肌色・髪型/帽子・上下衣服布地・靴・持ち物・予備動作まで完全個別設計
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
   * 解剖学的頭部ジオメトリ（32×24分割球から頂点変形：こめかみ0.91x引き締め・頬骨・顎先テーパー・後頭部の丸み）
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

      // 全体横幅の基本引き締め（こめかみ基準 0.91x）
      var sx = 0.91;
      var sy = 1.05;
      var sz = 1.02;

      // こめかみ〜頭頂の自然な卵形テーパー
      if (ny > 0.15) {
        var crownT = (ny - 0.15) / 0.85;
        sx *= (1.0 - 0.05 * crownT * crownT);
        // 後頭部の奥行き丸み (-Z側を豊かに膨らませる)
        if (nz < 0) {
          sz *= (1.0 + 0.08 * Math.sin(crownT * Math.PI));
        }
      }

      // 頬骨のわずかな張り出し
      var cheekBand = Math.exp(-Math.pow((ny + 0.10) / 0.24, 2)) * clamp(nz + 0.2, 0, 1);
      sx *= (1.0 + 0.045 * cheekBand * cheekF);

      // 顎先へのテーパーと前下方への自然なオトガイ突出
      if (ny < -0.05) {
        var jawT = clamp((-ny - 0.05) / 0.95, 0, 1);
        var frontMask = clamp(nz * 0.5 + 0.5, 0, 1);
        sx *= (1.0 - (0.28 / jawF) * Math.pow(jawT, 1.35));
        sz *= (1.0 - 0.12 * Math.pow(jawT, 1.5));
        z += radius * 0.075 * frontMask * Math.sin(jawT * Math.PI * 0.85);
        // エラ〜首付け根の引き込み
        if (nz < 0.05) {
          z += radius * 0.06 * jawT * (0.05 - nz);
        }
      }

      // 顔正面のわずかな平面化（球面感を消す）
      if (nz > 0.35 && Math.abs(ny) < 0.55) {
        z -= radius * 0.035 * (nz - 0.35);
      }

      pos.setXYZ(i, x * sx, y * sy, z * sz);
    }

    geo.computeVertexNormals();
    return geo;
  }

  /**
   * 筋肉の抑揚と関節の絞りを持つ腕 LatheGeometry（18×14分割以上、上端0から下向き -length）
   */
  function createSculptedLimbLathe(THREE, length, rBase, bulgePeak, radialSegs, axialSegs) {
    var pts = [];
    var segs = axialSegs || 18;
    for (var i = segs; i >= 0; i--) {
      var t = i / segs;
      var y = -t * length;
      var cap = Math.sin(Math.pow(clamp(t, 0.001, 0.999), 0.78) * Math.PI);
      var muscleBell = Math.exp(-Math.pow((t - 0.42) / 0.25, 2));
      var wristTaper = 1.0 - 0.18 * Math.pow(t, 1.6);
      var r = rBase * wristTaper * (0.78 + 0.22 * Math.pow(cap, 0.45)) + bulgePeak * muscleBell;
      if (i === 0 || i === segs) r = rBase * 0.62;
      pts.push(new THREE.Vector2(Math.max(0.004, r), y));
    }
    return new THREE.LatheGeometry(pts, radialSegs || 16);
  }

  /**
   * 大腿四頭筋・ふくらはぎの膨らみと膝・足首の絞りを持つ脚 LatheGeometry（縦16段×周22分割）
   */
  function createSculptedLegLathe(THREE, length, rTop, rBottom, bellyPeak, bellyT) {
    var pts = [];
    var segs = 16;
    var peakPos = bellyT !== undefined ? bellyT : 0.38;
    for (var i = segs; i >= 0; i--) {
      var t = i / segs;
      var y = -t * length;
      var baseR = rTop + (rBottom - rTop) * Math.pow(t, 0.92);
      var muscle = bellyPeak * Math.exp(-Math.pow((t - peakPos) / 0.26, 2));
      var anklePinch = t > 0.78 ? -rBottom * 0.11 * Math.sin(((t - 0.78) / 0.22) * Math.PI) : 0.0;
      var r = baseR + muscle + anklePinch;
      if (i === 0) r = rTop * 0.88;
      if (i === segs) r = rBottom * 0.82;
      pts.push(new THREE.Vector2(Math.max(0.006, r), y));
    }
    return new THREE.LatheGeometry(pts, 22);
  }

  /**
   * 胴体・コート裾・スカート用の回転＋前後扁平変形ジオメトリ
   */
  function createTailoredTorsoGeometry(THREE, height, bottomR, waistR, chestR, shoulderR, depthRatio) {
    var pts = [];
    var segs = 18;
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
        if (t > 0.90) {
          r *= Math.cos(((t - 0.90) / 0.10) * Math.PI * 0.46);
        }
      }
      pts.push(new THREE.Vector2(Math.max(0.006, r), y));
    }
    var geo = new THREE.LatheGeometry(pts, 26);
    var dRatio = depthRatio || 0.74;
    var pos = geo.attributes.position;
    for (var k = 0; k < pos.count; k++) {
      var vx = pos.getX(k);
      var vy = pos.getY(k);
      var vz = pos.getZ(k) * dRatio;
      // 胸の自然な前傾ボリュームと背中のS字ライン
      var ht = vy / Math.max(0.01, height);
      vz += 0.012 * Math.sin(ht * Math.PI);
      pos.setXYZ(k, vx, vy, vz);
    }
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * プリーツスカート・コート裾のフレア造形ジオメトリ
   */
  function createPleatedSkirtGeometry(THREE, height, topR, bottomR, pleatCount, depthRatio) {
    var geo = new THREE.CylinderGeometry(topR, bottomR, height, 36, 8, false);
    var pos = geo.attributes.position;
    var dRatio = depthRatio || 0.78;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);
      var t = clamp((0.5 - y / height), 0, 1); // 0(腰) -> 1(裾)
      var ang = Math.atan2(z, x);
      var pleat = pleatCount > 0 ? (Math.cos(ang * pleatCount) * 0.009 * t) : 0.0;
      var rad = Math.hypot(x, z) + pleat;
      pos.setXYZ(i, Math.cos(ang) * rad, y, Math.sin(ang) * rad * dRatio);
    }
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * コバ（靴底縁）とヒール付きの立体靴メッシュ
   */
  function createWeltedShoeGroup(THREE, upperMat, soleMat, length, width, height) {
    var g = new THREE.Group();
    // アッパー（甲からつま先へ滑らかに丸めた形状）
    var vamp = new THREE.Mesh(
      createBeveledExtrude(THREE, width * 0.88, height * 0.72, length * 0.86, width * 0.34, 0.010),
      upperMat
    );
    vamp.position.set(0, height * 0.44, length * 0.06);
    vamp.castShadow = true;

    // 履き口カラー
    var ankleCollar = new THREE.Mesh(
      createBeveledExtrude(THREE, width * 0.80, height * 0.46, length * 0.46, width * 0.28, 0.007),
      upperMat
    );
    ankleCollar.position.set(0, height * 0.74, -length * 0.16);
    ankleCollar.castShadow = true;

    // コバ（アッパーよりわずかに張り出した靴底ウェルト）
    var welt = new THREE.Mesh(
      createBeveledExtrude(THREE, width * 1.0, height * 0.20, length * 0.98, width * 0.38, 0.004),
      soleMat
    );
    welt.position.set(0, height * 0.11, length * 0.05);
    welt.castShadow = true;

    // かかとヒールブロック
    var heel = new THREE.Mesh(
      createBeveledExtrude(THREE, width * 0.84, height * 0.16, length * 0.30, width * 0.18, 0.003),
      soleMat
    );
    heel.position.set(0, height * 0.04, -length * 0.27);

    g.add(vamp, ankleCollar, welt, heel);
    return mergeStaticSubgroupByMaterial(THREE, g);
  }

  /**
   * 掌の厚み・4本指のまとまり・親指を備えた立体手メッシュ（面取り ExtrudeGeometry）
   * mode: 'grip'（つり革握り拳） | 'relaxed'（添え手・持ち手）
   */
  function createSculptedHandGroup(THREE, handMat, side, scale, mode) {
    var s = scale || 1.0;
    var sgn = side || 1;
    var hand = new THREE.Group();

    // 掌（面取り立体）
    var palm = new THREE.Mesh(
      createBeveledExtrude(THREE, 0.048 * s, 0.052 * s, 0.026 * s, 0.012 * s, 0.005 * s),
      handMat
    );
    palm.position.set(0, -0.024 * s, 0.002 * s);
    palm.castShadow = true;
    hand.add(palm);

    if (mode === 'grip') {
      // つり革の三角リングを実際に包み込む4本指＋親指ロック造形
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
      // 親指（横から輪の手前を押さえる）
      var thumb = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.014 * s, 0.032 * s, 0.015 * s, 0.005 * s, 0.0025 * s),
        handMat
      );
      thumb.position.set(-sgn * 0.024 * s, -0.028 * s, 0.016 * s);
      thumb.rotation.set(-0.72, 0, sgn * 0.65);
      thumb.castShadow = true;
      hand.add(thumb);
    } else {
      // 自然に曲げた4本指ミトン造形＋独立親指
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
   * 立体耳・鼻梁隆起・感情連動の立体眉（左右2本）・クリアコートキャッチライト瞳を含む表情パーツ構築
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

    // 2. 鼻梁の立体隆起（眉間から鼻先へ滑らかに立ち上がる立体造形）
    var noseBridge = new THREE.Mesh(
      createBeveledExtrude(THREE, 0.015, 0.036, 0.024, 0.006, 0.0035),
      skinMat
    );
    noseBridge.position.set(0, -0.003, radius * 0.94);
    noseBridge.rotation.x = -0.24;
    faceRoot.add(noseBridge);

    // 3. 白目・黒目＋キャッチライト艶ハイライト＋左右立体眉
    var eyes = [];
    var brows = [];
    for (var s = -1; s <= 1; s += 2) {
      var eyeGroup = new THREE.Group();
      eyeGroup.position.set(s * radius * 0.34, 0.014, radius * 0.88);
      eyeGroup.rotation.y = s * 0.14;

      var sclera = new THREE.Mesh(new THREE.SphereGeometry(0.021, 18, 14), MAT.eyeSclera);
      sclera.scale.set(1.02, 0.96, 0.62);

      var pupil = new THREE.Mesh(new THREE.SphereGeometry(0.0115, 16, 12), MAT.eyePupil);
      pupil.position.z = 0.010;
      pupil.scale.set(1.0, 1.05, 0.68);

      // 瞳のキャッチライト小粒（生命感のある光の反射点）
      var catchlight = new THREE.Mesh(new THREE.SphereGeometry(0.0034, 8, 6), MAT.eyeCatchlight);
      catchlight.position.set(-0.0035, 0.0042, 0.0168);

      eyeGroup.add(sclera, pupil, catchlight);
      faceRoot.add(eyeGroup);
      eyes.push({ group: eyeGroup, sclera: sclera, pupil: pupil });

      // 感情・注意度に連動して角度と高さが変わる立体眉メッシュ
      var browPivot = new THREE.Group();
      browPivot.position.set(s * radius * 0.35, 0.042, radius * 0.89);
      browPivot.rotation.y = s * 0.16;
      var browBar = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.036, 0.0075, 0.010, 0.003, 0.002),
        browMat || MAT.hairDark
      );
      browPivot.add(browBar);
      faceRoot.add(browPivot);
      brows.push({ pivot: browPivot, side: s, baseY: 0.042 });
    }

    // 4. 立体口メッシュ
    var mouth = new THREE.Mesh(
      createBeveledExtrude(THREE, 0.026, 0.009, 0.010, 0.004, 0.002),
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
   * 髪型プロシージャルビルダー（半球キャップを廃止し、7キャラクターそれぞれの頭髪・帽子シルエットを造形）
   */
  function buildHairstyleOrHeadwear(THREE, MAT, headPivot, styleId, hairMat) {
    var g = new THREE.Group();
    g.position.set(0, 0.098, 0);
    headPivot.add(g);

    // 共通の後頭部〜側頭部ベース頭髪ボリューム（こめかみ・襟足を自然に覆う変形メッシュ）
    function makeSculptedHairBase(r, backDrop, sideCover) {
      var geo = new THREE.SphereGeometry(r, 24, 18);
      var pos = geo.attributes.position;
      for (var i = 0; i < pos.count; i++) {
        var x = pos.getX(i);
        var y = pos.getY(i);
        var z = pos.getZ(i);
        var ny = y / r;
        var nz = z / r;
        // 顔正面を切り欠くように後方へ押し戻す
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

    // 房状の立体毛束チューブを作るヘルパー
    function makeHairLock(points, rStart, rEnd) {
      var curve = new THREE.CatmullRomCurve3(points);
      var geo = new THREE.TubeGeometry(curve, 14, rStart, 10, false);
      var pos = geo.attributes.position;
      // 先端へ向かって細くテーパーさせる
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
      // 主人公：爽やかなショートレイヤー＋前髪束＋つむじ立ち上がり房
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
      // pax_stage1_window：黒髪の七三分けミディアムウェーブ（流れる前髪束＋襟足立体造形）
      g.add(makeSculptedHairBase(0.138, 0.055, 1.02));
      // 七三の右流し大ウェーブ前髪
      g.add(makeHairLock([
        new THREE.Vector3(-0.058, 0.128, 0.06),
        new THREE.Vector3(0.010, 0.122, 0.118),
        new THREE.Vector3(0.078, 0.078, 0.110),
        new THREE.Vector3(0.108, 0.022, 0.065)
      ], 0.030, 0.009));
      // 左分け目サイドウェーブ
      g.add(makeHairLock([
        new THREE.Vector3(-0.062, 0.125, 0.055),
        new THREE.Vector3(-0.108, 0.072, 0.075),
        new THREE.Vector3(-0.115, 0.005, 0.038)
      ], 0.023, 0.008));
      // 襟足ミディアム外ハネ束
      for (var nw = -1; nw <= 1; nw++) {
        g.add(makeHairLock([
          new THREE.Vector3(nw * 0.048, 0.00, -0.105),
          new THREE.Vector3(nw * 0.056, -0.058, -0.122),
          new THREE.Vector3(nw * 0.064, -0.095, -0.112)
        ], 0.024, 0.008));
      }
    } else if (styleId === 'tweed_flat_cap') {
      // pax_stage1_sleeper：栗茶の襟足・もみあげ＋ツイード製ハンチング帽（立体クラウン＋前つば）
      g.add(makeSculptedHairBase(0.134, 0.028, 0.99));
      var capGroup = new THREE.Group();
      capGroup.position.set(0, 0.078, 0.008);
      capGroup.rotation.x = 0.08;

      // ハンチング帽の前傾クラウン（変形楕円体）
      var crownGeo = new THREE.SphereGeometry(0.142, 24, 16);
      var cPos = crownGeo.attributes.position;
      for (var ci = 0; ci < cPos.count; ci++) {
        var cx = cPos.getX(ci) * 0.98;
        var cy = cPos.getY(ci);
        var cz = cPos.getZ(ci) * 1.14;
        cy = cy < 0 ? cy * 0.32 : cy * 0.54;
        if (cz > 0) cy -= cz * 0.14; // 前方へなだらかに傾斜するハンチングシルエット
        cPos.setXYZ(ci, cx, cy, cz);
      }
      crownGeo.computeVertexNormals();
      var crownMesh = new THREE.Mesh(crownGeo, MAT.tweedCapBrown);
      crownMesh.castShadow = true;

      // 前つば（スナップブリム）
      var brim = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.175, 0.015, 0.095, 0.038, 0.005),
        MAT.tweedCapBrown
      );
      brim.position.set(0, -0.022, 0.118);
      brim.rotation.x = 0.16;
      brim.castShadow = true;

      capGroup.add(crownMesh, brim);
      g.add(capGroup);
    } else if (styleId === 'inward_bob') {
      // pax_stage2_reader_right：濃栗色の内巻きボブヘア（ぱっつん前髪＋顎を包む左右サイド内巻き束）
      g.add(makeSculptedHairBase(0.140, 0.075, 1.05));
      // ぱっつん前髪アーチ
      var bangs = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.162, 0.056, 0.042, 0.018, 0.008),
        hairMat
      );
      bangs.position.set(0, 0.086, 0.104);
      bangs.rotation.x = -0.22;
      bangs.castShadow = true;
      g.add(bangs);

      // 左右の内巻きボブサイド房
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
      // pax_stage2_stand_near：無造作ツンツン短髪（複数房の非対称配置）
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
      // pax_stage2_seat_left_near：銀灰髪の後頭部立体お団子ヘア＋柔らかい流し前髪
      g.add(makeSculptedHairBase(0.138, 0.022, 1.02));
      // 後頭部の立体お団子（シニヨン＋簪ピン）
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

      // 柔らかいサイド流し前髪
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
      // pax_stage2_stand_mid：額を出した端正な黒髪ベリーショート（刈り上げシルエット）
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
      // conductor_patrol：濃紺制帽（金モール帯・真鍮徽章・黒革バイザー）＋襟足短髪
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

      // 真鍮制帽徽章（翼輪レリーフ、完全無文字）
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
   * 主人公の多関節3Dモデル構築（筋肉質な脚Lathe・襟＆ベストリブ＆ベルト・指付き握り拳・コバ付き革靴）
   */
  function buildProtagonist(THREE, MAT, game) {
    game.protagonistBasePos = new THREE.Vector3(-0.56, 0.0, 1.14);
    game.protagonistRoot = new THREE.Group();
    game.protagonistRoot.position.copy(game.protagonistBasePos);
    game.protagonistRoot.rotation.y = 0.38;
    game.carriageGroup.add(game.protagonistRoot);

    // 足元の円形接触影（懸垂で浮くほど縮小）
    game.protagonistShadowDisc = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.58), MAT.contactAO);
    game.protagonistShadowDisc.rotation.x = -Math.PI * 0.5;
    game.protagonistShadowDisc.position.set(game.protagonistBasePos.x, 0.006, game.protagonistBasePos.z);
    game.carriageGroup.add(game.protagonistShadowDisc);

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

    // 左右の解剖学的脚（LatheGeometry 16×22＋センタークリース折り目＋コバ付き革靴）
    var thighGeo = createSculptedLegLathe(THREE, 0.40, 0.072, 0.055, 0.011, 0.42);
    var calfGeo = createSculptedLegLathe(THREE, 0.38, 0.056, 0.041, 0.009, 0.34);

    game.legs = [];
    for (var side = -1; side <= 1; side += 2) {
      var hipJoint = new THREE.Group();
      hipJoint.position.set(side * 0.095, -0.02, 0);
      game.pelvisGroup.add(hipJoint);

      var thigh = new THREE.Mesh(thighGeo, MAT.protagonistTrousers);
      thigh.castShadow = true;
      thigh.receiveShadow = true;
      // ズボンのセンタークリース（折り目エッジ）
      var thighCrease = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.008, 0.34, 0.022, 0.003, 0.0015),
        MAT.protagonistTrousers
      );
      thighCrease.position.set(0, -0.20, 0.058);
      hipJoint.add(thigh, thighCrease);

      var kneeJoint = new THREE.Group();
      kneeJoint.position.set(0, -0.40, 0);
      hipJoint.add(kneeJoint);

      var kneeSculpt = new THREE.Mesh(
        createTailoredTorsoGeometry(THREE, 0.07, 0.050, 0.056, 0.055, 0.050, 0.92),
        MAT.protagonistTrousers
      );
      kneeSculpt.position.y = -0.035;
      var calf = new THREE.Mesh(calfGeo, MAT.protagonistTrousers);
      calf.castShadow = true;
      calf.receiveShadow = true;
      var calfCrease = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.007, 0.32, 0.018, 0.0025, 0.0015),
        MAT.protagonistTrousers
      );
      calfCrease.position.set(0, -0.19, 0.046);
      kneeJoint.add(kneeSculpt, calf, calfCrease);

      var shoe = createWeltedShoeGroup(THREE, MAT.leatherDarkShoe, MAT.rubberDark, 0.21, 0.094, 0.074);
      shoe.position.set(0, -0.42, 0.035);
      kneeJoint.add(shoe);

      game.legs.push({ hip: hipJoint, knee: kneeJoint, side: side });
    }

    // 胴体（シャツ＋Vネックニットベストの裾リブ・V襟リブ＋立体シャツ襟）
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

    // ベスト裾リブバンド
    var vestHemRib = new THREE.Mesh(
      createTailoredTorsoGeometry(THREE, 0.048, 0.140, 0.143, 0.143, 0.142, 0.79),
      MAT.protagonistVest
    );
    vestHemRib.position.y = 0.022;

    // Vネックのシャツ胸元インサート＆立体シャツ襟・ネクタイノット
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
      collarWing.position.set(cs * 0.042, 0.515, 0.088);
      collarWing.rotation.set(0.28, -cs * 0.36, -cs * 0.34);
      game.torsoGroup.add(collarWing);

      // Vネック縁リブ
      var vRib = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.018, 0.14, 0.016, 0.005, 0.003),
        MAT.protagonistVest
      );
      vRib.position.set(cs * 0.034, 0.43, 0.136);
      vRib.rotation.z = cs * 0.30;
      game.torsoGroup.add(vRib);
    }

    game.torsoGroup.add(shirtTorso, vestOverlay, vestHemRib, shirtVZone);

    // 首と解剖学的頭部
    game.headGroup = new THREE.Group();
    game.headGroup.position.set(0, 0.57, 0);
    game.torsoGroup.add(game.headGroup);

    var neck = new THREE.Mesh(
      createTailoredTorsoGeometry(THREE, 0.11, 0.058, 0.053, 0.051, 0.052, 0.94),
      MAT.skinWarm
    );
    neck.position.y = -0.06;
    var headMesh = new THREE.Mesh(createSculptedHeadGeometry(THREE, 0.138, 1.0, 1.0), MAT.skinWarm);
    headMesh.position.y = 0.098;
    headMesh.castShadow = true;
    headMesh.receiveShadow = true;
    game.headGroup.add(neck, headMesh);

    buildHairstyleOrHeadwear(THREE, MAT, game.headGroup, 'protagonist_active', MAT.hairDark);
    game.protagonistFace = attachAnatomicalFace(THREE, MAT, game.headGroup, 0.138, MAT.skinWarm, MAT.hairDark, true);

    // 左右の腕（2ボーンIK＋懸垂ごとに肥大化する上腕・前腕 LatheGeometry＋指・親指付き握り拳）
    game.upperArmLen = 0.28;
    game.foreArmLen = 0.27;
    game.arms = [];

    var upperGeo = createSculptedLimbLathe(THREE, game.upperArmLen, 0.043, 0.021, 22, 18);
    var foreGeo = createSculptedLimbLathe(THREE, game.foreArmLen, 0.037, 0.015, 22, 18);
    var deltoidGeo = createTailoredTorsoGeometry(THREE, 0.095, 0.044, 0.056, 0.054, 0.040, 0.95);

    for (var aSide = -1; aSide <= 1; aSide += 2) {
      var shoulderPivot = new THREE.Group();
      shoulderPivot.position.set(aSide * 0.196, 0.46, 0.0);
      game.torsoGroup.add(shoulderPivot);

      // ロールアップした立体シャツ袖カフス
      var rolledCuff = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.015, 14, 24), MAT.protagonistShirt);
      rolledCuff.rotation.x = Math.PI * 0.5;
      rolledCuff.position.y = -0.030;
      rolledCuff.castShadow = true;
      shoulderPivot.add(rolledCuff);

      var deltoidMesh = new THREE.Mesh(deltoidGeo, MAT.skinWarm);
      deltoidMesh.position.y = -0.055;
      deltoidMesh.castShadow = true;
      var bicepsMesh = new THREE.Mesh(upperGeo, MAT.skinWarm);
      bicepsMesh.castShadow = true;
      shoulderPivot.add(deltoidMesh, bicepsMesh);

      var elbowPivot = new THREE.Group();
      elbowPivot.position.set(0, -game.upperArmLen, 0);
      shoulderPivot.add(elbowPivot);

      var elbowJointMesh = new THREE.Mesh(
        createTailoredTorsoGeometry(THREE, 0.06, 0.036, 0.041, 0.041, 0.036, 0.94),
        MAT.skinWarm
      );
      elbowJointMesh.position.y = -0.03;

      var forearmMesh = new THREE.Mesh(foreGeo, MAT.skinWarm);
      forearmMesh.castShadow = true;

      var fistGroup = createSculptedHandGroup(THREE, MAT.skinWarm, aSide, 1.02, 'grip');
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

    // 尻もち復帰操作用の透明ヒットコライダー（半径 0.45m 維持）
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

    // 根元(z=0)から先端(z=+len)へ広がる台形リボン面2枚交差（縦・横ともにソフトエッジ減衰）
    function makeTrapezoidPlane(rotZ) {
      var geo = new THREE.PlaneGeometry(1, 1, 1, 1);
      var pos = geo.attributes.position;
      // PlaneGeometry頂点: 0(-0.5,+0.5), 1(+0.5,+0.5), 2(-0.5,-0.5), 3(+0.5,-0.5)
      // UV: y=0.5側が v=1(先端透明), y=-0.5側が v=0(根元不透明) → GazeBeamTextureはy=255(v=0)が根元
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
      depthWrite: false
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
   * 乗客6名＋巡回車掌1名の完全個別3Dリグ構築（体格・肌・髪型・上下服・靴・持ち物・予備動作ポーズ）
   */
  function createBespokeObserverRig(THREE, MAT, TEX, spec, isConductor) {
    var id = spec.id;
    var profiles = {
      pax_stage1_window: {
        heightScale: 1.07, widthScale: 0.91, jawScale: 0.93,
        skinMat: MAT.skinFair, hairStyle: 'parted_wave', hairMat: MAT.hairDark,
        upperMat: MAT.coatTealCotton, lowerMat: MAT.slacksCharcoalTwill, shoeMat: MAT.leatherBlackShoe,
        handMat: MAT.skinFair, coatSkirt: true, pleatedSkirt: false,
        poseType: 'window_strap_tote'
      },
      pax_stage1_sleeper: {
        heightScale: 0.98, widthScale: 1.18, jawScale: 1.14,
        skinMat: MAT.skinWarm, hairStyle: 'tweed_flat_cap', hairMat: MAT.hairChestnut,
        upperMat: MAT.cardiganOchreKnit, lowerMat: MAT.corduroyBrownTwill, shoeMat: MAT.leatherDarkShoe,
        handMat: MAT.skinWarm, coatSkirt: false, pleatedSkirt: false,
        poseType: 'sleeper_arms_crossed'
      },
      pax_stage2_reader_right: {
        heightScale: 0.92, widthScale: 0.89, jawScale: 0.92,
        skinMat: MAT.skinFair, hairStyle: 'inward_bob', hairMat: MAT.hairChestnut,
        upperMat: MAT.blazerPlumCotton, lowerMat: MAT.skirtNavyPleated, shoeMat: MAT.leatherDarkShoe,
        handMat: MAT.skinFair, coatSkirt: false, pleatedSkirt: true,
        poseType: 'reader_glasses_book'
      },
      pax_stage2_stand_near: {
        heightScale: 1.02, widthScale: 1.00, jawScale: 0.98,
        skinMat: MAT.skinTan, hairStyle: 'spiky_short', hairMat: MAT.hairDark,
        upperMat: MAT.parkaOliveCotton, lowerMat: MAT.denimIndigoTwill, shoeMat: MAT.sneakerUpperNavy,
        handMat: MAT.skinTan, coatSkirt: false, pleatedSkirt: false,
        poseType: 'youth_parka_notebook'
      },
      pax_stage2_seat_left_near: {
        heightScale: 0.90, widthScale: 0.96, jawScale: 0.96,
        skinMat: MAT.skinWarm, hairStyle: 'silver_bun', hairMat: MAT.hairSilver,
        upperMat: MAT.coatForestHerringbone, lowerMat: MAT.skirtBrownLong, shoeMat: MAT.leatherDarkShoe,
        handMat: MAT.skinWarm, coatSkirt: false, pleatedSkirt: true, longSkirt: true,
        poseType: 'elder_muffler_handbag'
      },
      pax_stage2_stand_mid: {
        heightScale: 1.05, widthScale: 1.08, jawScale: 1.05,
        skinMat: MAT.skinTan, hairStyle: 'exec_crop', hairMat: MAT.hairDark,
        upperMat: MAT.suitCharcoalHerringbone, lowerMat: MAT.slacksCharcoalTwill, shoeMat: MAT.leatherBlackShoe,
        handMat: MAT.skinTan, coatSkirt: false, pleatedSkirt: false,
        poseType: 'businessman_suit_briefcase'
      },
      conductor_patrol: {
        heightScale: 1.03, widthScale: 1.02, jawScale: 1.0,
        skinMat: MAT.skinWarm, hairStyle: 'conductor_cap', hairMat: MAT.hairDark,
        upperMat: MAT.conductorUniform, lowerMat: MAT.conductorUniform, shoeMat: MAT.leatherBlackShoe,
        handMat: MAT.gloveWhiteCloth, coatSkirt: false, pleatedSkirt: false,
        poseType: 'conductor_patrol'
      }
    };

    var pf = profiles[id] || profiles.pax_stage1_window;

    var root = new THREE.Group();
    root.position.set(spec.pos.x, 0, spec.pos.z);

    // 足元の円形接触影（AO）
    var aoDisc = new THREE.Mesh(new THREE.PlaneGeometry(0.58 * pf.widthScale, 0.52), MAT.contactAO);
    aoDisc.rotation.x = -Math.PI * 0.5;
    aoDisc.position.y = 0.005;
    if (spec.seated) {
      var seatFaceDir = spec.pos.x < 0 ? 1 : -1;
      aoDisc.position.x = seatFaceDir * 0.28;
    }
    root.add(aoDisc);

    // 体格スケールグループ（身長比・横幅比を適用しつつ、頭部は歪まないよう逆補正）
    var scaleGroup = new THREE.Group();
    scaleGroup.scale.set(pf.widthScale, pf.heightScale, (pf.widthScale * 0.65 + 0.35));
    root.add(scaleGroup);

    var bodyGroup = new THREE.Group();
    scaleGroup.add(bodyGroup);

    var seatSign = spec.pos.x < 0 ? 1 : -1;
    var baseBodyYaw = 0.0;
    if (spec.seated) {
      // 座席から通路側を向いて座る自然な向き（左席は+X=+π/2、右席は-X=-π/2）
      baseBodyYaw = seatSign > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
    } else if (!isConductor) {
      // 立位乗客それぞれの自然な立ち向き（窓向き・斜め通路向き）
      if (id === 'pax_stage1_window') baseBodyYaw = Math.PI * 0.44;     // 右窓を向いて立つ
      else if (id === 'pax_stage2_stand_near') baseBodyYaw = Math.PI * 0.62;
      else if (id === 'pax_stage2_stand_mid') baseBodyYaw = -Math.PI * 0.55; // 左窓向き
    }
    bodyGroup.rotation.y = baseBodyYaw;

    // -------------------------------------------------------------------------
    // 1. 下半身（着席 / 立位、ズボン / プリーツスカート / ロングスカート / スニーカー）
    // -------------------------------------------------------------------------
    var thighGeo = createSculptedLegLathe(THREE, 0.36, 0.062, 0.050, 0.008, 0.40);
    var calfGeo = createSculptedLegLathe(THREE, 0.37, 0.050, 0.038, 0.008, 0.34);

    if (spec.seated) {
      var seatHipY = 0.48 / pf.heightScale;
      var seatHip = new THREE.Mesh(
        createTailoredTorsoGeometry(THREE, 0.14, 0.118, 0.138, 0.136, 0.130, 0.80),
        pf.lowerMat
      );
      seatHip.position.set(0, seatHipY - 0.05, 0);
      seatHip.castShadow = true;
      bodyGroup.add(seatHip);

      if (pf.pleatedSkirt) {
        var skLen = pf.longSkirt ? 0.34 : 0.22;
        var seatedSkirt = new THREE.Mesh(
          createPleatedSkirtGeometry(THREE, skLen, 0.134, 0.178, pf.longSkirt ? 10 : 18, 0.92),
          pf.lowerMat
        );
        seatedSkirt.position.set(0, seatHipY - skLen * 0.38, 0.12);
        seatedSkirt.rotation.x = -0.62;
        seatedSkirt.castShadow = true;
        bodyGroup.add(seatedSkirt);
      }

      for (var ls = -1; ls <= 1; ls += 2) {
        var legMat = pf.pleatedSkirt ? (pf.longSkirt ? pf.lowerMat : MAT.tightsDark) : pf.lowerMat;
        var sThigh = new THREE.Mesh(thighGeo, pf.pleatedSkirt ? pf.lowerMat : legMat);
        sThigh.position.set(ls * 0.082, seatHipY + 0.01, 0.01);
        sThigh.rotation.x = Math.PI * 0.47;
        sThigh.castShadow = true;

        var sCalf = new THREE.Mesh(calfGeo, legMat);
        sCalf.position.set(ls * 0.082, seatHipY - 0.02, 0.34);
        sCalf.rotation.x = 0.06;
        sCalf.castShadow = true;

        var sShoe = createWeltedShoeGroup(THREE, pf.shoeMat, MAT.rubberDark, 0.18, 0.078, 0.058);
        sShoe.position.set(ls * 0.082, 0.01, 0.38);
        bodyGroup.add(sThigh, sCalf, sShoe);
      }
    } else {
      var standHip = new THREE.Mesh(
        createTailoredTorsoGeometry(THREE, 0.16, 0.118, 0.138, 0.136, 0.132, 0.78),
        pf.lowerMat
      );
      standHip.position.set(0, 0.69, 0);
      standHip.castShadow = true;
      bodyGroup.add(standHip);

      if (pf.coatSkirt) {
        // 膝丈ステンカラーコートの裾広がりフレア
        var coatHem = new THREE.Mesh(
          createPleatedSkirtGeometry(THREE, 0.44, 0.146, 0.196, 6, 0.78),
          pf.upperMat
        );
        coatHem.position.set(0, 0.58, 0);
        coatHem.castShadow = true;
        bodyGroup.add(coatHem);
      }

      var legPivots = [];
      var stThighGeo = createSculptedLegLathe(THREE, 0.38, 0.064, 0.051, 0.009, 0.40);
      var stCalfGeo = createSculptedLegLathe(THREE, 0.37, 0.051, 0.039, 0.008, 0.34);

      for (var s = -1; s <= 1; s += 2) {
        var legPivot = new THREE.Group();
        legPivot.position.set(s * 0.086, 0.77, 0);

        var lThigh = new THREE.Mesh(stThighGeo, pf.lowerMat);
        lThigh.castShadow = true;
        var lCalf = new THREE.Mesh(stCalfGeo, pf.lowerMat);
        lCalf.position.y = -0.37;
        lCalf.castShadow = true;

        var soleMat = (id === 'pax_stage2_stand_near') ? MAT.sneakerSoleWhite : MAT.rubberDark;
        var stShoe = createWeltedShoeGroup(THREE, pf.shoeMat, soleMat, 0.195, 0.084, 0.065);
        stShoe.position.set(0, -0.77, 0.035);

        legPivot.add(lThigh, lCalf, stShoe);
        bodyGroup.add(legPivot);
        legPivots.push(legPivot);
      }
      bodyGroup.userData.legPivots = legPivots;
    }

    // -------------------------------------------------------------------------
    // 2. 上半身（テーラード胴体＋個別襟・ラペル・フード・マフラー・ネクタイ・ボタン）
    // -------------------------------------------------------------------------
    var torsoBaseY = spec.seated ? (0.49 / pf.heightScale) : 0.77;
    var torsoH = spec.seated ? 0.47 : 0.50;
    var upperTorso = new THREE.Group();
    upperTorso.position.set(0, torsoBaseY, 0);
    bodyGroup.add(upperTorso);

    var torsoMesh = new THREE.Mesh(
      createTailoredTorsoGeometry(THREE, torsoH, 0.134, 0.138, 0.168, 0.172, 0.76),
      pf.upperMat
    );
    torsoMesh.castShadow = true;
    torsoMesh.receiveShadow = true;
    upperTorso.add(torsoMesh);

    // 個別の上着ディテール造形
    if (id === 'pax_stage1_window') {
      // ステンカラーコートの立体折り返し襟＋比翼前立てボタン4個
      for (var cw = -1; cw <= 1; cw += 2) {
        var coatCollar = new THREE.Mesh(
          createBeveledExtrude(THREE, 0.062, 0.045, 0.022, 0.010, 0.004),
          pf.upperMat
        );
        coatCollar.position.set(cw * 0.048, torsoH - 0.02, 0.085);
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
      // ケーブル編みカーディガンの太ショールリブ襟＋生成りシャツ胸元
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
        shawlRib.position.set(scs * 0.044, torsoH - 0.15, 0.126);
        shawlRib.rotation.z = scs * 0.20;
        upperTorso.add(shawlRib);
      }
    } else if (id === 'pax_stage2_reader_right') {
      // プラム色テーラードジャケットのラペル襟＋白ブラウス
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
      // オリーブ色マウンテンパーカの背面立体フード＋フロント比翼フラップ
      var hoodOuter = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.038, 12, 20, Math.PI * 1.25), pf.upperMat);
      hoodOuter.position.set(0, torsoH - 0.03, -0.055);
      hoodOuter.rotation.set(1.15, 0, -Math.PI * 0.125);
      hoodOuter.castShadow = true;
      var zipFlap = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.028, torsoH * 0.88, 0.016, 0.006, 0.003),
        pf.upperMat
      );
      zipFlap.position.set(0, torsoH * 0.48, 0.126);
      upperTorso.add(hoodOuter, zipFlap);
    } else if (id === 'pax_stage2_seat_left_near') {
      // 首元の立体マスタードマフラー巻き（二重トーラス＋垂れ端）
      var mufflerLoopA = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.028, 12, 24), MAT.mufflerMustardKnit);
      mufflerLoopA.rotation.x = Math.PI * 0.5 + 0.12;
      mufflerLoopA.position.set(0, torsoH - 0.015, 0.01);
      mufflerLoopA.castShadow = true;
      var mufflerTail = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.054, 0.16, 0.024, 0.012, 0.005),
        MAT.mufflerMustardKnit
      );
      mufflerTail.position.set(0.032, torsoH - 0.11, 0.128);
      mufflerTail.rotation.z = -0.14;
      mufflerTail.castShadow = true;
      upperTorso.add(mufflerLoopA, mufflerTail);
    } else if (id === 'pax_stage2_stand_mid') {
      // スーツジャケットのVゾーン＋白シャツ＋えんじ色立体ネクタイ
      var suitShirt = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.082, 0.19, 0.022, 0.012, 0.004),
        MAT.protagonistShirt
      );
      suitShirt.position.set(0, torsoH - 0.11, 0.118);
      var tieKnot = new THREE.Mesh(createBeveledExtrude(THREE, 0.024, 0.026, 0.018, 0.006, 0.003), MAT.tieBurgundy);
      tieKnot.position.set(0, torsoH - 0.035, 0.128);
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
      // 車掌制服：肩章＋真鍮3連ボタン＋斜め掛け革製車掌カバン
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
        epaulet.position.set(ep * 0.14, torsoH - 0.015, 0);
        epaulet.rotation.z = -ep * 0.16;
        upperTorso.add(epaulet);
      }
      // 斜め掛け車掌カバンベルト＆カバン本体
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
    // 3. 2関節腕（上腕＋肘＋前腕 LatheGeometry 18×14）＋立体手メッシュ＋固有持ち物
    // -------------------------------------------------------------------------
    var uArmGeo = createSculptedLimbLathe(THREE, 0.24, 0.040, 0.007, 14, 18);
    var fArmGeo = createSculptedLimbLathe(THREE, 0.23, 0.034, 0.005, 14, 18);
    var armRigs = {};
    var propRefs = {};

    for (var as = -1; as <= 1; as += 2) {
      var shPivot = new THREE.Group();
      shPivot.position.set(as * 0.178, torsoH - 0.055, 0.0);
      upperTorso.add(shPivot);

      var uArm = new THREE.Mesh(uArmGeo, pf.upperMat);
      uArm.castShadow = true;
      shPivot.add(uArm);

      var elPivot = new THREE.Group();
      elPivot.position.set(0, -0.24, 0);
      shPivot.add(elPivot);

      var fArm = new THREE.Mesh(fArmGeo, pf.upperMat);
      fArm.castShadow = true;
      elPivot.add(fArm);

      // 車掌の袖口金線
      if (isConductor) {
        var cuffGold = new THREE.Mesh(new THREE.TorusGeometry(0.031, 0.004, 8, 18), MAT.metalBrass);
        cuffGold.rotation.x = Math.PI * 0.5;
        cuffGold.position.y = -0.195;
        elPivot.add(cuffGold);
      }

      var handMode = (
        (id === 'pax_stage1_window' && as === 1) ||
        (id === 'pax_stage2_stand_mid' && as === -1)
      ) ? 'grip' : 'relaxed';
      var handGroup = createSculptedHandGroup(THREE, pf.handMat, as, 0.90, handMode);
      handGroup.position.y = -0.228;
      elPivot.add(handGroup);

      if (as < 0) armRigs.left = { shoulder: shPivot, elbow: elPivot, hand: handGroup };
      else armRigs.right = { shoulder: shPivot, elbow: elPivot, hand: handGroup };
    }

    // キャラクターごとの腕ポーズと固有持ち物メッシュ配置
    if (pf.poseType === 'window_strap_tote') {
      // 右手で頭上の背景つり革を実際に握り、左肩に革トートバッグを掛ける
      armRigs.right.shoulder.rotation.set(-2.52, 0.15, -0.26);
      armRigs.right.elbow.rotation.set(-0.55, 0, 0.12);
      armRigs.left.shoulder.rotation.set(-0.28, 0, -0.12);
      armRigs.left.elbow.rotation.set(-0.62, 0, 0.18);

      var toteGroup = new THREE.Group();
      var toteBody = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.09, 0.24, 0.28, 0.020, 0.008),
        MAT.leatherStrap
      );
      toteBody.position.set(-0.19, 0.06, -0.02);
      toteBody.castShadow = true;
      var toteHandle = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.010, 8, 22, Math.PI), MAT.leatherDarkShoe);
      toteHandle.rotation.y = Math.PI * 0.5;
      toteHandle.position.set(-0.175, 0.22, -0.02);
      toteHandle.scale.set(0.55, 1.35, 1.0);
      toteGroup.add(toteBody, toteHandle);
      upperTorso.add(toteGroup);
    } else if (pf.poseType === 'sleeper_arms_crossed') {
      // 大柄乗客の腕組み姿勢（2関節で胸前に綺麗に交差）
      armRigs.left.shoulder.rotation.set(-0.78, 0.22, 0.34);
      armRigs.left.elbow.rotation.set(-1.38, 0.25, 0.92);
      armRigs.right.shoulder.rotation.set(-0.82, -0.22, -0.34);
      armRigs.right.elbow.rotation.set(-1.34, -0.25, -0.92);
    } else if (pf.poseType === 'reader_glasses_book') {
      // 両手で見開きの立体ハードカバー本を保持
      armRigs.left.shoulder.rotation.set(-0.56, 0.12, 0.18);
      armRigs.left.elbow.rotation.set(-1.05, 0.15, 0.32);
      armRigs.right.shoulder.rotation.set(-0.56, -0.12, -0.18);
      armRigs.right.elbow.rotation.set(-1.05, -0.15, -0.32);

      var bookGroup = new THREE.Group();
      bookGroup.position.set(0, 0.12, 0.28);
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
      // キャンバスリュック（肩ベルト付き）＋手元の小手帳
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

      armRigs.left.shoulder.rotation.set(-0.52, 0.15, 0.16);
      armRigs.left.elbow.rotation.set(-1.12, 0.20, 0.28);
      armRigs.right.shoulder.rotation.set(-0.46, -0.10, -0.14);
      armRigs.right.elbow.rotation.set(-0.98, -0.15, -0.22);

      var notebook = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.11, 0.14, 0.018, 0.010, 0.004),
        MAT.leatherDarkShoe
      );
      notebook.position.set(0.01, 0.13, 0.26);
      notebook.rotation.set(-0.72, 0.08, 0);
      notebook.castShadow = true;
      upperTorso.add(notebook);
      propRefs.notebook = notebook;
    } else if (pf.poseType === 'elder_muffler_handbag') {
      // 膝の上の小ぶりな革ハンドバッグに両手を添える上品姿勢
      armRigs.left.shoulder.rotation.set(-0.42, 0.10, 0.16);
      armRigs.left.elbow.rotation.set(-0.88, 0.15, 0.38);
      armRigs.right.shoulder.rotation.set(-0.42, -0.10, -0.16);
      armRigs.right.elbow.rotation.set(-0.88, -0.15, -0.38);

      var handbag = new THREE.Group();
      handbag.position.set(0, 0.04, 0.24);
      var hbBody = new THREE.Mesh(
        createBeveledExtrude(THREE, 0.19, 0.13, 0.085, 0.025, 0.010),
        MAT.leatherDarkShoe
      );
      hbBody.castShadow = true;
      var hbClasp = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 8), MAT.metalBrass);
      hbClasp.position.set(0, 0.072, 0);
      var hbHandle = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.007, 8, 18, Math.PI), MAT.leatherDarkShoe);
      hbHandle.position.set(0, 0.068, 0);
      handbag.add(hbBody, hbClasp, hbHandle);
      upperTorso.add(handbag);
    } else if (pf.poseType === 'businessman_suit_briefcase') {
      // 右手に革ブリーフケースを下げ、左手でスタンションポール／つり革を保持
      armRigs.left.shoulder.rotation.set(-2.38, -0.12, 0.24);
      armRigs.left.elbow.rotation.set(-0.62, 0, -0.10);
      armRigs.right.shoulder.rotation.set(-0.06, 0, 0.08);
      armRigs.right.elbow.rotation.set(-0.18, 0, 0);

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
    // 4. 首と頭部（ワールド視線ベクトル gazeDir に同期させるため root 直下の headMount 経由で配置）
    // -------------------------------------------------------------------------
    var headWorldY = (torsoBaseY + torsoH + 0.055) * pf.heightScale;
    var headPivot = new THREE.Group();
    headPivot.position.set(0, headWorldY, 0);
    root.add(headPivot);

    var neckMesh = new THREE.Mesh(
      createTailoredTorsoGeometry(THREE, 0.095, 0.052, 0.048, 0.047, 0.048, 0.94),
      pf.skinMat
    );
    neckMesh.position.y = -0.05;
    var headBall = new THREE.Mesh(
      createSculptedHeadGeometry(THREE, 0.128, pf.jawScale, pf.widthScale),
      pf.skinMat
    );
    headBall.position.y = 0.096;
    headBall.castShadow = true;
    headBall.receiveShadow = true;
    headPivot.add(neckMesh, headBall);

    buildHairstyleOrHeadwear(THREE, MAT, headPivot, pf.hairStyle, pf.hairMat);
    var face = attachAnatomicalFace(THREE, MAT, headPivot, 0.128, pf.skinMat, pf.hairMat, false);

    // 読書女性（pax_stage2_reader_right）の真鍮細縁の立体眼鏡（光がキラリと反射）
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
    // 5. 目の高さから伸びる3Dピッチ連動視線フラスタム ＋ 床面の補助視線扇形（下向き時縮小連動）
    // -------------------------------------------------------------------------
    var gazeFrustum = create3DGazeFrustum(THREE, TEX, isConductor);
    gazeFrustum.pivot.position.set(0, headWorldY + 0.105, 0);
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
    // ShapeGeometry の UV を [0..1] に正規化してソフトエッジ GazeBeamTexture を綺麗に乗せる
    var cUv = coneGeo.attributes.uv;
    var cPos = coneGeo.attributes.position;
    var maxW = Math.sin(fanHalf) * fanRadius;
    for (var ui = 0; ui < cUv.count; ui++) {
      var px = cPos.getX(ui);
      var py = cPos.getY(ui);
      var uNorm = clamp(0.5 + px / Math.max(0.01, maxW * 2.0), 0, 1);
      var vNorm = clamp(py / fanRadius, 0, 1); // 0=根元, 1=先端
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
      armRigs: armRigs,
      propRefs: propRefs,
      baseBodyYaw: baseBodyYaw,
      headBaseY: headWorldY,
      headPivot: headPivot,
      face: face,
      gazeFrustum: gazeFrustum,
      gazeConePivot: gazeConePivot,
      gazeConeSafeMesh: gazeConeSafeMesh,
      gazeConeWarnMesh: gazeConeWarnMesh,
      isConductor: isConductor,
      seated: spec.seated,
      poseType: pf.poseType
    };
  }

  return {
    buildProtagonist: buildProtagonist,
    createBespokeObserverRig: createBespokeObserverRig,
    createSculptedHeadGeometry: createSculptedHeadGeometry,
    createSculptedLimbLathe: createSculptedLimbLathe
  };
});
