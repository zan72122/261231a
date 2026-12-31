/**
 * UmatobiWorld3D - 『うまとび 100にん（c217 v2）』3D全面改善モジュール
 *
 * 改善要点（Three.js r128 単体互換・文字/数字/記号ゼロ厳守）：
 * 0. 【最優先：昼の校庭の自然な明るさ復旧】
 *    - 256×128 sRGB CanvasTexture + pmrem.fromEquirectangular による RGBE NaN 黒潰れの根絶
 *    - ACESFilmic exposure=1.18、順光〜3/4斜光太陽方位(sunAzim=-0.85, 高度48°→24°, 強度2.35→2.45)、
 *      HemisphereLight(0.78) + AmbientLight(0.18) + RimLight(0.36) + 素材別 envMapIntensity(0.48〜1.42)
 *    - トラック trackGeo のポリゴン表裏インデックス修正 (a0,b0,a1, a1,b0,b1) と轍・木陰頂点カラー追加
 * 1. 【r128描画バグ根絶】通常Mesh/InstancedMesh間のマテリアル完全分離、customProgramCacheKey固有化、
 *    草株・ゴール側面ネットの片面インデックス＋DoubleSide化
 * 2. 【表面】馬腕脚の肌マップ修正、144×48高密度芝生リング＋2オクターブ非周期マクロ芝シェーダ、
 *    綿布Sheen強化(0.30)、肌血色頂点カラー＋SSSラップ、モルタル雨垂れ、全コンタクトAOのMultiplyBlending＋fog:false化
 * 3. 【形】非真球頬張り子ども頭部・微笑み口元・上まぶた、主役の開いた5本指の手のひら、曲面ゼッケン、
 *    裾折り返しパンツ、立体5角星失敗エフェクト、馬100人の個体揺らぎ＆3種応援モーション、
 *    樹木3種×3バリエーション(計9種)＋空抜け＆先端小葉房、校舎30連窓の0.36mセットバック＋窓台水切り＋軒下建築AO、
 *    角丸ドーム先端カラーコーン、切れ込み入り桜花びらパーティクル4色
 * 4. 【空間】開始画面視錐台に「前景（ライン引き・石灰袋・玉入れ竹カゴ・予備マット・頭上ガーランド旗2条36枚）
 *    → 中景（右インフィールド朝礼台・掲揚塔3本旗・大ケヤキ・ベンチ、左外周鉄棒・ジャングルジム・タイヤ・ゴール）
 *    → 背景（彫りの深い3階建校舎・体育館・渡り廊下）→ 遠景（住宅28棟・2重里山・立体積雲14基）」の4層重なりを構築
 */
(function (root, factory) {
  root.UmatobiWorld3D = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var JERSEY_PALETTE = [
    0xa81610, // 茜赤（ACESFilmic+sRGB下で鮮やかな紅組赤に発色）
    0x0e3882, // 群青
    0xc47104, // 山吹
    0x145c2e, // 常盤緑
    0xa82252, // 珊瑚桃
    0x0b5870, // 浅葱
    0xad3a09, // 柿橙
    0x392e91  // 藤紫
  ];

  var RUG_PALETTE = [
    0xa81610, 0xad3a09, 0xc47104, 0x145c2e, 0x0b5870,
    0x0e3882, 0x392e91, 0x582980, 0xa82252, 0x6b3012
  ];

  var PETAL_PALETTE = [
    0xf7a8b8, // 桜桃
    0xf5be3b, // 山吹
    0xf2796b, // 珊瑚
    0xfff9f2  // 暖白
  ];

  var SKIN_TONES = [
    0xd6895c, // 標準の健康肌
    0xe39f76, // 明るい肌
    0xbf7248  // 元気な日焼け肌
  ];

  var HAIR_TONES = [
    0x181210, // 黒髪
    0x311e16, // 濃栗色
    0x462c1d  // 焦げ茶
  ];

  function seededHash(seed) {
    var h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296.0;
  }

  function ensureColorAttribute(THREE, geo) {
    if (!geo || !geo.attributes || !geo.attributes.position) return geo;
    if (!geo.attributes.color) {
      var count = geo.attributes.position.count;
      var arr = new Float32Array(count * 3);
      arr.fill(1.0);
      geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    }
    return geo;
  }

  function mergeBufferGeometriesSimple(THREE, geometries, forceColor) {
    if (!geometries || geometries.length === 0) return new THREE.BufferGeometry();

    var valid = [];
    var hasColor = !!forceColor;
    var hasPartCode = false;
    var i, g;

    for (i = 0; i < geometries.length; i++) {
      g = geometries[i];
      if (!g || !g.attributes || !g.attributes.position) continue;
      if (!g.attributes.normal) g.computeVertexNormals();
      if (!g.attributes.uv) applyBoxUV(THREE, g, 0.5);
      if (g.attributes.color) hasColor = true;
      if (g.attributes.aPartCode) hasPartCode = true;
      valid.push(g);
    }
    if (valid.length === 0) return new THREE.BufferGeometry();

    var totalVerts = 0;
    var totalIndices = 0;
    for (i = 0; i < valid.length; i++) {
      g = valid[i];
      var vc = g.attributes.position.count;
      totalVerts += vc;
      totalIndices += g.index ? g.index.count : vc;
    }

    var posArr = new Float32Array(totalVerts * 3);
    var normArr = new Float32Array(totalVerts * 3);
    var uvArr = new Float32Array(totalVerts * 2);
    var colArr = hasColor ? new Float32Array(totalVerts * 3) : null;
    var partArr = hasPartCode ? new Float32Array(totalVerts * 3) : null;
    var idxArr = totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

    var vOffset = 0;
    var iOffset = 0;

    for (i = 0; i < valid.length; i++) {
      g = valid[i];
      var pos = g.attributes.position;
      var norm = g.attributes.normal;
      var uv = g.attributes.uv;
      var col = g.attributes.color;
      var part = g.attributes.aPartCode;
      var count = pos.count;
      var j;

      posArr.set(pos.array, vOffset * 3);
      normArr.set(norm.array, vOffset * 3);
      uvArr.set(uv.array, vOffset * 2);

      if (colArr) {
        if (col) colArr.set(col.array, vOffset * 3);
        else colArr.fill(1.0, vOffset * 3, (vOffset + count) * 3);
      }
      if (partArr && part) {
        partArr.set(part.array, vOffset * 3);
      }

      if (g.index) {
        var srcIdx = g.index.array;
        var ic = srcIdx.length;
        for (j = 0; j < ic; j++) idxArr[iOffset + j] = srcIdx[j] + vOffset;
        iOffset += ic;
      } else {
        for (j = 0; j < count; j++) idxArr[iOffset + j] = vOffset + j;
        iOffset += count;
      }

      vOffset += count;
    }

    var merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
    merged.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    if (colArr) merged.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    if (partArr) merged.setAttribute('aPartCode', new THREE.BufferAttribute(partArr, 3));
    merged.setIndex(new THREE.BufferAttribute(idxArr, 1));
    return merged;
  }

  function applyBoxUV(THREE, geo, uvScale) {
    var s = uvScale || 0.35;
    var pArr = geo.attributes.position.array;
    var count = geo.attributes.position.count;
    if (!geo.attributes.normal) geo.computeVertexNormals();
    var nArr = geo.attributes.normal.array;
    var uvArr = new Float32Array(count * 2);
    for (var i = 0; i < count; i++) {
      var i3 = i * 3, i2 = i * 2;
      var x = pArr[i3], y = pArr[i3 + 1], z = pArr[i3 + 2];
      var nx = Math.abs(nArr[i3]), ny = Math.abs(nArr[i3 + 1]), nz = Math.abs(nArr[i3 + 2]);
      if (ny >= nx && ny >= nz) {
        uvArr[i2] = x * s; uvArr[i2 + 1] = z * s;
      } else if (nx >= nz) {
        uvArr[i2] = z * s; uvArr[i2 + 1] = y * s;
      } else {
        uvArr[i2] = x * s; uvArr[i2 + 1] = y * s;
      }
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    return geo;
  }

  var _paintCol = null;
  function paintGeometryColor(THREE, geo, hexColor, shadeBottom) {
    if (!_paintCol) _paintCol = new THREE.Color();
    _paintCol.setHex(hexColor);
    var cr = _paintCol.r, cg = _paintCol.g, cb = _paintCol.b;
    var pArr = geo.attributes.position.array;
    var count = geo.attributes.position.count;
    var arr = new Float32Array(count * 3);
    var i, i3;
    if (!shadeBottom) {
      for (i = 0; i < count; i++) {
        i3 = i * 3;
        arr[i3] = cr; arr[i3 + 1] = cg; arr[i3 + 2] = cb;
      }
    } else {
      var minY = Infinity, maxY = -Infinity;
      for (i = 0; i < count; i++) {
        var py = pArr[i * 3 + 1];
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
      var invSpan = 1.0 / Math.max(0.01, maxY - minY);
      for (i = 0; i < count; i++) {
        i3 = i * 3;
        var t = (pArr[i3 + 1] - minY) * invSpan;
        var mul = shadeBottom + (1.0 - shadeBottom) * (t < 1.0 ? Math.sqrt(Math.max(0.0, t)) : 1.0);
        arr[i3] = cr * mul; arr[i3 + 1] = cg * mul; arr[i3 + 2] = cb * mul;
      }
    }
    geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    return geo;
  }

  function tagPartCode(THREE, geo, teamMix, navyMix, skinOrShade) {
    var count = geo.attributes.position.count;
    var arr = new Float32Array(count * 3);
    for (var i = 0; i < count; i++) {
      arr[i * 3] = teamMix;
      arr[i * 3 + 1] = navyMix;
      arr[i * 3 + 2] = skinOrShade;
    }
    geo.setAttribute('aPartCode', new THREE.BufferAttribute(arr, 3));
    return geo;
  }

  function transformGeo(THREE, geo, px, py, pz, rx, ry, rz, sx, sy, sz) {
    if (sx !== undefined && (sx !== 1 || sy !== 1 || sz !== 1)) {
      geo.scale(sx, sy, sz);
    }
    if (rx || ry || rz) {
      var m = new THREE.Matrix4();
      var e = new THREE.Euler(rx || 0, ry || 0, rz || 0, 'YXZ');
      m.makeRotationFromEuler(e);
      geo.applyMatrix4(m);
    }
    if (px || py || pz) {
      geo.translate(px || 0, py || 0, pz || 0);
    }
    return geo;
  }

  function createSmoothCapsuleGeometry(THREE, rTop, rBottom, len, radialSegs, capSegs) {
    var pts = [];
    var half = len * 0.5;
    var cSeg = capSegs || 7;
    var rSeg = radialSegs || 18;
    var i, a, b;

    for (i = 0; i <= cSeg; i++) {
      a = -Math.PI * 0.5 + (i / cSeg) * (Math.PI * 0.5);
      pts.push(new THREE.Vector2(Math.max(0.0005, Math.cos(a) * rBottom), -half + Math.sin(a) * rBottom));
    }
    for (i = 0; i <= cSeg; i++) {
      b = (i / cSeg) * (Math.PI * 0.5);
      pts.push(new THREE.Vector2(Math.max(0.0005, Math.cos(b) * rTop), half + Math.sin(b) * rTop));
    }
    var geo = new THREE.LatheGeometry(pts, rSeg);
    geo.computeVertexNormals();
    return geo;
  }

  function createSegmentBetween(THREE, x0, y0, z0, x1, y1, z1, r0, r1, segs, closedCaps) {
    var dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
    var len = Math.max(0.001, Math.sqrt(dx * dx + dy * dy + dz * dz));
    var geo = closedCaps
      ? createSmoothCapsuleGeometry(THREE, r1, r0, len, segs || 12, 4)
      : new THREE.CylinderGeometry(r1, r0, len, segs || 12, 1, false);

    var dir = new THREE.Vector3(dx / len, dy / len, dz / len);
    var quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    var mat = new THREE.Matrix4().compose(
      new THREE.Vector3((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5),
      quat,
      new THREE.Vector3(1, 1, 1)
    );
    geo.applyMatrix4(mat);
    return geo;
  }

  function createBeveledMatGeometry(THREE, w, d, thickness, radius, bevSegs, curveSegs) {
    var shape = new THREE.Shape();
    var hw = Math.max(0.005, w * 0.5 - radius);
    var hd = Math.max(0.005, d * 0.5 - radius);
    shape.moveTo(-hw, -hd - radius);
    shape.lineTo(hw, -hd - radius);
    shape.absarc(hw, -hd, radius, -Math.PI * 0.5, 0, false);
    shape.lineTo(hw + radius, hd);
    shape.absarc(hw, hd, radius, 0, Math.PI * 0.5, false);
    shape.lineTo(-hw, hd + radius);
    shape.absarc(-hw, hd, radius, Math.PI * 0.5, Math.PI, false);
    shape.lineTo(-hw - radius, -hd);
    shape.absarc(-hw, -hd, radius, Math.PI, Math.PI * 1.5, false);

    var bev = Math.min(0.048, thickness * 0.38);
    var geo = new THREE.ExtrudeGeometry(shape, {
      depth: Math.max(0.006, thickness - bev * 1.4),
      bevelEnabled: true,
      bevelSegments: bevSegs || 2,
      steps: 1,
      bevelSize: bev,
      bevelThickness: bev,
      curveSegments: curveSegs || 7
    });
    geo.rotateX(-Math.PI * 0.5);
    geo.computeBoundingBox();
    var bb = geo.boundingBox;
    geo.translate(0, -bb.min.y, 0);

    var pos = geo.attributes.position;
    var uv = geo.attributes.uv;
    var spanX = Math.max(0.01, bb.max.x - bb.min.x);
    var spanZ = Math.max(0.01, bb.max.z - bb.min.z);
    for (var i = 0; i < pos.count; i++) {
      var u = (pos.getX(i) - bb.min.x) / spanX;
      var v = (pos.getZ(i) - bb.min.z) / spanZ;
      uv.setXY(i, u, v);
    }
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * 非真球の有機的子ども頭部ジオメトリ（ぷっくりした両頬の張り出し・丸い顎先・後頭部奥行き＋頬/鼻/耳の血色＆顎下陰影頂点カラー）
   */
  function createOrganicChildHeadSkinGeometry(THREE, baseR, segW, segH) {
    var head = new THREE.SphereGeometry(baseR, segW || 32, segH || 24);
    var pos = head.attributes.position;
    var headCol = new Float32Array(pos.count * 3);

    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);
      var nx = x / baseR;
      var ny = y / baseR;
      var nz = z / baseR;

      // ぷっくりした両頬の張り出し (ny ∈ [-0.42, +0.12], nz > 0.20 で横幅 +8.5%・前方 +5.5%)
      var cheekY = Math.exp(-Math.pow((ny + 0.14) / 0.24, 2.0));
      var cheekZ = nz > 0.15 ? Math.min(1.0, (nz - 0.15) / 0.55) : 0.0;
      var cheekLat = Math.exp(-Math.pow((Math.abs(nx) - 0.56) / 0.34, 2.0));
      var cheekFactor = cheekY * cheekZ * (0.45 + 0.55 * cheekLat);

      // 丸い顎先のテーパー＆自然な前出し
      var chinT = ny < -0.32 ? Math.min(1.0, (-ny - 0.32) / 0.68) : 0.0;
      var chinNarrow = 1.0 - chinT * 0.075;
      var chinFwd = chinT * (1.0 - chinT * 0.55) * (nz > 0 ? 0.036 : 0.0);

      // 後頭部の自然な頭蓋奥行き
      var occipT = (ny > -0.18 && nz < -0.15) ? Math.min(1.0, (-nz - 0.15) / 0.75) * Math.exp(-Math.pow((ny - 0.22) / 0.52, 2.0)) : 0.0;

      var sx = x * (1.0 + 0.086 * cheekFactor) * chinNarrow;
      var sy = y * (ny < -0.5 ? 0.97 : 1.0);
      var sz = z * (1.0 + 0.054 * cheekFactor + 0.055 * occipT) + baseR * chinFwd;
      pos.setXYZ(i, sx, sy, sz);

      // 頬・鼻先の自然な血色（RGB 1.04, 0.90, 0.88）＋顎下・首元の柔らかい陰（0.88倍）
      var blushCheek = Math.exp(-Math.pow((Math.abs(nx) - 0.44) / 0.22, 2.0)) * Math.exp(-Math.pow((ny + 0.13) / 0.16, 2.0)) * (nz > 0.45 ? Math.min(1.0, (nz - 0.45) * 2.2) : 0.0);
      var blushNose = Math.exp(-Math.pow(nx / 0.15, 2.0)) * Math.exp(-Math.pow((ny + 0.11) / 0.12, 2.0)) * (nz > 0.82 ? 1.0 : 0.0);
      var blush = Math.min(1.0, blushCheek + blushNose * 0.75);
      var underShade = ny < -0.42 ? (1.0 - Math.min(1.0, (-ny - 0.42) / 0.58) * 0.12) : 1.0;

      headCol[i * 3] = (1.0 + 0.045 * blush) * underShade;
      headCol[i * 3 + 1] = (1.0 - 0.105 * blush) * underShade;
      headCol[i * 3 + 2] = (1.0 - 0.125 * blush) * underShade;
    }
    head.computeVertexNormals();
    head.setAttribute('color', new THREE.BufferAttribute(headCol, 3));

    // 立体耳（耳たぶ血色付き）＋丸い子ども鼻
    var earR = baseR * 0.195;
    var earL = new THREE.SphereGeometry(earR, 12, 10);
    earL.scale(0.58, 1.05, 0.82);
    earL.translate(baseR * 1.01, -baseR * 0.05, -baseR * 0.02);
    paintGeometryColor(THREE, earL, 0xffffff, 0.90);
    var eColL = earL.attributes.color;
    for (var el = 0; el < eColL.count; el++) {
      eColL.setXYZ(el, eColL.getX(el) * 1.03, eColL.getY(el) * 0.91, eColL.getZ(el) * 0.89);
    }
    var earRight = earL.clone();
    earRight.translate(-baseR * 2.02, 0, 0);

    var nose = new THREE.SphereGeometry(baseR * 0.115, 10, 8);
    nose.scale(0.96, 0.86, 1.16);
    nose.translate(0, -baseR * 0.118, baseR * 1.015);
    paintGeometryColor(THREE, nose, 0xffffff, 0.94);
    var nCol = nose.attributes.color;
    for (var ni = 0; ni < nCol.count; ni++) {
      nCol.setXYZ(ni, 1.04, 0.90, 0.88);
    }

    return mergeBufferGeometriesSimple(THREE, [head, earL, earRight, nose], true);
  }

  /**
   * 胴体曲面にぴったり沿う湾曲ゼッケン布パッチ（平らなBoxGeometryの浮きを解消）
   */
  function createCurvedZekkenGeometry(THREE, w, h, thickness, zCenter, bendRadiusX, bendRadiusY, isBack, segX, segY) {
    var geo = new THREE.BoxGeometry(w, h, thickness, segX || 8, segY || 4, 1);
    var pos = geo.attributes.position;
    var sign = isBack ? 1.0 : -1.0;
    for (var i = 0; i < pos.count; i++) {
      var vx = pos.getX(i);
      var vy = pos.getY(i);
      var vz = pos.getZ(i);
      var dropZ = (vx * vx) / (2.0 * bendRadiusX) + (vy * vy) / (2.0 * bendRadiusY);
      pos.setZ(i, vz + zCenter + sign * dropZ);
    }
    geo.computeVertexNormals();
    applyBoxUV(THREE, geo, 2.2);
    return geo;
  }

  /**
   * 裾口に折り返し膨らみと軽い布シワを持つハーフパンツ裾 LatheGeometry（素のCylinderGeometry排除）
   */
  function createShortsHemLatheGeometry(THREE, rTop, rBottom, len, radialSegs) {
    var segs = radialSegs || 20;
    var profile = [
      [rBottom * 0.82, -len],
      [rBottom * 1.05, -len * 0.93], // 裾口リブの折り返し膨らみ
      [rBottom * 1.02, -len * 0.78],
      [rBottom * 0.97, -len * 0.56], // 軽い布のくびれシワ
      [(rTop + rBottom) * 0.51, -len * 0.30],
      [rTop, 0.0],
      [rTop * 0.72, len * 0.12]
    ];
    var pts = profile.map(function (p) { return new THREE.Vector2(p[0], p[1]); });
    var geo = new THREE.LatheGeometry(pts, segs);
    geo.computeVertexNormals();
    applyBoxUV(THREE, geo, 2.4);
    return geo;
  }

  /**
   * コミカル失敗時のぷっくりした立体5角星（Extrudeベベル付き）
   */
  function createPlumpStarGeometry(THREE, outerR, innerR) {
    var shape = new THREE.Shape();
    for (var i = 0; i < 10; i++) {
      var r = (i % 2 === 0) ? outerR : innerR;
      var a = (i / 10) * Math.PI * 2.0 - Math.PI * 0.5;
      var x = Math.cos(a) * r;
      var y = Math.sin(a) * r;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    shape.closePath();
    var geo = new THREE.ExtrudeGeometry(shape, {
      depth: outerR * 0.22,
      bevelEnabled: true,
      bevelSegments: 3,
      steps: 1,
      bevelSize: outerR * 0.14,
      bevelThickness: outerR * 0.16,
      curveSegments: 4
    });
    geo.translate(0, 0, -outerR * 0.11);
    geo.rotateX(Math.PI * 0.25);
    applyBoxUV(THREE, geo, 3.0);
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * 先端に切れ込みと緩やかな反りのある桜花びらジオメトリ（素の潰れ球排除）
   */
  function createSakuraPetalGeometry(THREE) {
    var shape = new THREE.Shape();
    shape.moveTo(0.0, -0.075);
    shape.quadraticCurveTo(0.062, -0.032, 0.056, 0.036);
    shape.quadraticCurveTo(0.044, 0.076, 0.016, 0.082);
    shape.lineTo(0.0, 0.058); // 花弁先端の切れ込みノッチ
    shape.lineTo(-0.016, 0.082);
    shape.quadraticCurveTo(-0.044, 0.076, -0.056, 0.036);
    shape.quadraticCurveTo(-0.062, -0.032, 0.0, -0.075);

    var geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.006,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.004,
      bevelThickness: 0.004,
      curveSegments: 7
    });
    geo.rotateX(-Math.PI * 0.5);
    var pos = geo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var vx = pos.getX(i);
      var vz = pos.getZ(i);
      var curlY = (vx * vx) * 2.8 + (vz * vz) * 1.1;
      pos.setY(i, pos.getY(i) + curlY);
    }
    applyBoxUV(THREE, geo, 4.0);
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * 角丸台座＋先端ドーム丸めテーパーカラーコーン（素のBox+Cylinder排除）
   */
  function createRoundedTrafficConeGeometry(THREE, scale) {
    var sc = scale || 1.0;
    var base = createBeveledMatGeometry(THREE, 0.29 * sc, 0.29 * sc, 0.030 * sc, 0.048 * sc, 1, 4);
    var coneProfile = [
      [0.106 * sc, 0.024 * sc],
      [0.086 * sc, 0.120 * sc],
      [0.060 * sc, 0.250 * sc],
      [0.036 * sc, 0.342 * sc],
      [0.024 * sc, 0.358 * sc],
      [0.001 * sc, 0.365 * sc]
    ];
    var coneBody = new THREE.LatheGeometry(coneProfile.map(function (p) { return new THREE.Vector2(p[0], p[1]); }), 14);
    applyBoxUV(THREE, coneBody, 1.8);
    coneBody.computeVertexNormals();
    return mergeBufferGeometriesSimple(THREE, [base, coneBody]);
  }

  // つば付き体操帽（ドーム＋前方湾曲立体バイザー）
  function createVisorCapGeometry(THREE, backward) {
    var profile = [
      [0.222, -0.015],
      [0.228, 0.036],
      [0.210, 0.108],
      [0.152, 0.168],
      [0.064, 0.205],
      [0.001, 0.215]
    ];
    var pts = profile.map(function (p) { return new THREE.Vector2(p[0], p[1]); });
    var dome = new THREE.LatheGeometry(pts, 24);

    var btn = new THREE.SphereGeometry(0.022, 10, 8);
    btn.scale(1.0, 0.55, 1.0);
    btn.translate(0, 0.217, 0);

    var vShape = new THREE.Shape();
    vShape.moveTo(-0.115, 0.0);
    vShape.quadraticCurveTo(-0.120, 0.076, -0.074, 0.114);
    vShape.quadraticCurveTo(0.0, 0.134, 0.074, 0.114);
    vShape.quadraticCurveTo(0.120, 0.076, 0.115, 0.0);
    vShape.quadraticCurveTo(0.0, 0.022, -0.115, 0.0);

    var visor = new THREE.ExtrudeGeometry(vShape, {
      depth: 0.012,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.005,
      bevelThickness: 0.005,
      curveSegments: 12
    });
    visor.rotateX(Math.PI * 0.5 + 0.16);
    var vPos = visor.attributes.position;
    for (var i = 0; i < vPos.count; i++) {
      var vx = vPos.getX(i);
      var archDrop = -(vx * vx) * 2.1;
      vPos.setY(i, vPos.getY(i) + archDrop);
    }
    visor.translate(0, 0.008, 0.168);
    visor.computeVertexNormals();

    var merged = mergeBufferGeometriesSimple(THREE, [dome, btn, visor]);
    if (backward) {
      merged.rotateY(Math.PI);
    }
    return merged;
  }

  function createCurvedHairTuft(THREE, len, rBase, rTip, bendZ, bendX) {
    var segs = 6;
    var radSegs = 8;
    var base = new THREE.CylinderGeometry(rTip, rBase, len, radSegs, segs, false);
    base.translate(0, -len * 0.5, 0);
    var pos = base.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var py = pos.getY(i);
      var t = Math.min(1.0, Math.max(0.0, -py / len));
      var curve = t * t;
      pos.setX(i, pos.getX(i) + (bendX || 0) * curve);
      pos.setZ(i, pos.getZ(i) + (bendZ || 0) * curve);
    }
    base.computeVertexNormals();
    return base;
  }

  function createDetailedShoeParts(THREE) {
    var soleShape = new THREE.Shape();
    soleShape.moveTo(-0.056, -0.105);
    soleShape.lineTo(0.056, -0.105);
    soleShape.quadraticCurveTo(0.072, 0.02, 0.054, 0.128);
    soleShape.quadraticCurveTo(0.0, 0.164, -0.054, 0.128);
    soleShape.quadraticCurveTo(-0.072, 0.02, -0.056, -0.105);

    var sole = new THREE.ExtrudeGeometry(soleShape, {
      depth: 0.024,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.008,
      bevelThickness: 0.007,
      curveSegments: 10
    });
    sole.rotateX(-Math.PI * 0.5);
    sole.translate(0, 0.010, 0.022);
    applyBoxUV(THREE, sole, 3.0);

    var upperShape = new THREE.Shape();
    upperShape.moveTo(-0.049, -0.095);
    upperShape.lineTo(0.049, -0.095);
    upperShape.quadraticCurveTo(0.062, 0.015, 0.046, 0.112);
    upperShape.quadraticCurveTo(0.0, 0.146, -0.046, 0.112);
    upperShape.quadraticCurveTo(-0.062, 0.015, -0.049, -0.095);

    var upper = new THREE.ExtrudeGeometry(upperShape, {
      depth: 0.040,
      bevelEnabled: true,
      bevelSegments: 3,
      steps: 1,
      bevelSize: 0.015,
      bevelThickness: 0.016,
      curveSegments: 10
    });
    upper.rotateX(-Math.PI * 0.5);
    upper.translate(0, 0.036, 0.020);
    applyBoxUV(THREE, upper, 3.5);

    var strap = createBeveledMatGeometry(THREE, 0.116, 0.038, 0.018, 0.008, 1, 4);
    transformGeo(THREE, strap, 0, 0.068, 0.046, 0.34, 0, 0);
    applyBoxUV(THREE, strap, 3.0);

    return { sole: sole, upper: upper, strap: strap };
  }

  var _icoCache = {};
  function getCachedIco(THREE, subdiv) {
    if (!_icoCache[subdiv]) {
      var base = new THREE.IcosahedronGeometry(1.0, subdiv);
      applyBoxUV(THREE, base, 0.45);
      _icoCache[subdiv] = base;
    }
    return _icoCache[subdiv].clone();
  }

  function createOrganicLeafLobe(THREE, rx, ry, rz, px, py, pz, seed, crownCenterY, crownSpanY, subdiv) {
    var geo = getCachedIco(THREE, subdiv !== undefined ? subdiv : 3);
    var pos = geo.attributes.position;
    var colArr = new Float32Array(pos.count * 3);
    var p1 = seed * 1.73 + 0.5;
    var p2 = seed * 2.91 + 1.3;

    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);

      var n =
        Math.sin(x * 3.5 + p1) * Math.cos(z * 3.3 + p2) * 0.19 +
        Math.sin(y * 5.2 - z * 4.4 + p1) * 0.11 +
        Math.cos((x - z) * 6.8 + y * 4.1 + p2) * 0.08;
      var disp = 1.0 + Math.max(-0.34, Math.min(0.34, n));

      var flatBottom = y < 0 ? (1.0 + y * 0.24) : 1.0;
      var wx = x * rx * disp + px;
      var wy = y * ry * disp * flatBottom + py;
      var wz = z * rz * disp + pz;
      pos.setXYZ(i, wx, wy, wz);

      // 樹冠懐・下部の深い葉陰アンカー (下限 RGB(0.18, 0.28, 0.16) -> #152918)
      var localUp = Math.max(0.0, Math.min(1.0, y * 0.5 + 0.5));
      var crownUp = Math.max(0.0, Math.min(1.0, (wy - (crownCenterY - crownSpanY * 0.5)) / Math.max(0.5, crownSpanY)));
      var radialOut = Math.min(1.0, Math.sqrt(wx * wx + wz * wz) / Math.max(0.55, (rx + rz) * 0.85));
      var occ = Math.min(1.0, localUp * 0.46 + crownUp * 0.36 + radialOut * 0.26);

      colArr[i * 3] = 0.18 + (1.0 - 0.18) * occ;
      colArr[i * 3 + 1] = 0.28 + (1.0 - 0.28) * occ;
      colArr[i * 3 + 2] = 0.16 + (1.0 - 0.16) * occ;
    }
    geo.computeVertexNormals();
    var nArr = geo.attributes.normal.array;
    var invRx2 = 1.0 / Math.max(0.02, rx * rx), invRy2 = 1.0 / Math.max(0.02, ry * ry), invRz2 = 1.0 / Math.max(0.02, rz * rz);
    for (var ni = 0; ni < pos.count; ni++) {
      var n3 = ni * 3;
      var dxN = (pos.getX(ni) - px) * invRx2;
      var dyN = (pos.getY(ni) - py) * invRy2;
      var dzN = (pos.getZ(ni) - pz) * invRz2;
      var dLen = 1.0 / Math.max(1e-4, Math.sqrt(dxN * dxN + dyN * dyN + dzN * dzN));
      var snx = nArr[n3] * 0.26 + (dxN * dLen) * 0.74;
      var sny = nArr[n3 + 1] * 0.26 + (dyN * dLen) * 0.74;
      var snz = nArr[n3 + 2] * 0.26 + (dzN * dLen) * 0.74;
      var nl = 1.0 / Math.max(1e-4, Math.sqrt(snx * snx + sny * sny + snz * snz));
      nArr[n3] = snx * nl; nArr[n3 + 1] = sny * nl; nArr[n3 + 2] = snz * nl;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    return geo;
  }

  function createBranchedTrunkGeometry(THREE, height, baseR, forkCount, bendX, bendZ, angleOffset) {
    var parts = [];
    var segs = 7;
    var radSegs = 12;
    var mainH = height * 0.58;
    var trunk = new THREE.CylinderGeometry(baseR * 0.50, baseR * 1.46, mainH, radSegs, segs, false);
    trunk.translate(0, mainH * 0.5, 0);

    var pos = trunk.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var y = pos.getY(i);
      var t = Math.max(0.0, Math.min(1.0, y / mainH));
      var flare = t < 0.22 ? (1.0 + Math.pow(1.0 - t / 0.22, 2.0) * 0.30) : 1.0;
      var cx = bendX * t * t;
      var cz = bendZ * t * t;
      pos.setX(i, pos.getX(i) * flare + cx);
      pos.setZ(i, pos.getZ(i) * flare + cz);
    }
    trunk.computeVertexNormals();
    applyBoxUV(THREE, trunk, 0.8);
    parts.push(trunk);

    var topX = bendX;
    var topY = mainH * 0.94;
    var topZ = bendZ;
    var baseAng = angleOffset || 0.45;
    for (var b = 0; b < forkCount; b++) {
      var ang = (b / forkCount) * Math.PI * 2.0 + baseAng + (b % 2) * 0.22;
      var spread = height * (0.27 + (b % 2) * 0.08);
      var bx1 = topX + Math.cos(ang) * spread;
      var bz1 = topZ + Math.sin(ang) * spread;
      var by1 = topY + height * (0.30 + (b % 3) * 0.06);
      var branch = createSegmentBetween(THREE, topX, topY, topZ, bx1, by1, bz1, baseR * 0.48, baseR * 0.19, 9, true);
      applyBoxUV(THREE, branch, 0.9);
      parts.push(branch);

      var subAng = ang + (b % 2 === 0 ? 0.62 : -0.58);
      var sx1 = (topX + bx1) * 0.5 + Math.cos(subAng) * spread * 0.72;
      var sz1 = (topZ + bz1) * 0.5 + Math.sin(subAng) * spread * 0.72;
      var sy1 = (topY + by1) * 0.5 + height * 0.18;
      var sub = createSegmentBetween(THREE, (topX + bx1) * 0.5, (topY + by1) * 0.5, (topZ + bz1) * 0.5, sx1, sy1, sz1, baseR * 0.28, baseR * 0.11, 7, true);
      applyBoxUV(THREE, sub, 0.9);
      parts.push(sub);
    }

    return mergeBufferGeometriesSimple(THREE, parts);
  }

  // 片面インデックスのみ格納して正しい外向き法線を計算（マテリアル側 DoubleSide 必須）
  function createGrassTuftGeometry(THREE, withFlowers) {
    var parts = [];
    for (var b = 0; b < 5; b++) {
      var yaw = (b / 5) * Math.PI * 2.0 + (b % 2) * 0.22;
      var h = 0.30 + (b % 3) * 0.07;
      var wBase = 0.042;
      var arch = 0.15 + (b % 2) * 0.05;

      var vArr = [];
      var idxArr = [];
      var segs = 4;
      for (var s = 0; s <= segs; s++) {
        var t = s / segs;
        var w = wBase * (1.0 - t * 0.92);
        var y = h * (t - 0.14 * t * t);
        var z = arch * t * t;
        vArr.push(-w, y, z, w, y, z);
        if (s < segs) {
          var r0 = s * 2;
          // 【修正】表裏同一頂点の逆向き重複三角形を廃止し、片面のみでゼロ法線バグを解消
          idxArr.push(r0, r0 + 1, r0 + 2, r0 + 1, r0 + 3, r0 + 2);
        }
      }
      var blade = new THREE.BufferGeometry();
      blade.setAttribute('position', new THREE.Float32BufferAttribute(vArr, 3));
      blade.setIndex(idxArr);
      blade.computeVertexNormals();
      applyBoxUV(THREE, blade, 2.0);
      paintGeometryColor(THREE, blade, 0x5f9648, 0.45);
      transformGeo(THREE, blade, Math.cos(yaw) * 0.03, 0, Math.sin(yaw) * 0.03, 0, yaw, 0);
      parts.push(blade);
    }

    if (withFlowers) {
      for (var f = 0; f < 3; f++) {
        var fa = (f / 3) * Math.PI * 2.0 + 0.3;
        var fx = Math.cos(fa) * 0.11;
        var fz = Math.sin(fa) * 0.11;
        var fy = 0.28 + (f % 2) * 0.06;
        var flower = new THREE.IcosahedronGeometry(0.038, 1);
        flower.scale(1.15, 0.72, 1.15);
        flower.translate(fx, fy, fz);
        paintGeometryColor(THREE, flower, 0xfffef6, 0.85);
        parts.push(flower);
      }
    }

    return mergeBufferGeometriesSimple(THREE, parts, true);
  }

  function createNaturalStoneGeometry(THREE, radius) {
    var geo = new THREE.IcosahedronGeometry(radius, 2);
    var pos = geo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
      var n = 0.85 + 0.20 * Math.sin(vx * 5.1 + vz * 4.3) * Math.cos(vy * 5.8);
      pos.setXYZ(i, vx * n, vy * n * 0.68, vz * n);
    }
    geo.computeVertexNormals();
    applyBoxUV(THREE, geo, 1.2);
    return geo;
  }

  function createPinwheelRotorGeometry(THREE) {
    var shape = new THREE.Shape();
    shape.moveTo(0, 0);
    for (var b = 0; b < 4; b++) {
      var a0 = (b / 4) * Math.PI * 2.0;
      shape.quadraticCurveTo(
        Math.cos(a0 + 0.36) * 0.24, Math.sin(a0 + 0.36) * 0.24,
        Math.cos(a0 + 0.62) * 0.34, Math.sin(a0 + 0.62) * 0.34
      );
      shape.quadraticCurveTo(
        Math.cos(a0 + 0.92) * 0.16, Math.sin(a0 + 0.92) * 0.16,
        0, 0
      );
    }
    var geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.024,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.012,
      bevelThickness: 0.012,
      curveSegments: 9
    });
    geo.translate(0, 0, -0.012);
    applyBoxUV(THREE, geo, 2.0);
    geo.computeVertexNormals();
    return geo;
  }

  // ==================== シェーダ拡張ヘルパー (Three.js r128 固有キャッシュキー厳密分離) ====================

  function attachCloudGoboShader(mat, sharedUniforms, keySuffix) {
    var suffix = keySuffix || 'default';
    mat.onBeforeCompile = function (shader) {
      shader.uniforms.uTime = sharedUniforms.uTime;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vWorldXZ;')
        .replace(
          '#include <worldpos_vertex>',
          '#include <worldpos_vertex>\nvec4 wpGobo = modelMatrix * vec4( transformed, 1.0 );\nvWorldXZ = wpGobo.xz;'
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec2 vWorldXZ;')
        .replace(
          '#include <lights_fragment_end>',
          [
            '#include <lights_fragment_end>',
            'vec2 cUv = vWorldXZ * 0.022 + vec2( uTime * 0.006, uTime * 0.003 );',
            'float cWave = sin( cUv.x * 1.8 + sin( cUv.y * 1.4 ) ) * 0.5 + cos( cUv.y * 2.1 - sin( cUv.x * 1.2 ) ) * 0.5;',
            'float cloudFactor = mix( 0.84, 1.04, clamp( cWave * 0.52 + 0.54, 0.0, 1.0 ) );',
            'reflectedLight.directDiffuse *= cloudFactor;',
            'reflectedLight.directSpecular *= cloudFactor;'
          ].join('\n')
        );
    };
    mat.customProgramCacheKey = function () { return 'umatobi_cloud_gobo_v3_' + suffix; };
  }

  /**
   * 校庭芝生専用：ワールド座標 2オクターブ非周期マクロ芝目・クローバー変調（タイリング格子縞完全消去）＋大域雲影ゴボ
   */
  function attachMeadowGrassShader(mat, sharedUniforms, keySuffix) {
    var suffix = keySuffix || 'meadow';
    mat.onBeforeCompile = function (shader) {
      shader.uniforms.uTime = sharedUniforms.uTime;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vWorldXZ;')
        .replace(
          '#include <worldpos_vertex>',
          '#include <worldpos_vertex>\nvec4 wpGobo = modelMatrix * vec4( transformed, 1.0 );\nvWorldXZ = wpGobo.xz;'
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec2 vWorldXZ;')
        .replace(
          '#include <map_fragment>',
          [
            '#include <map_fragment>',
            'vec2 mUv1 = vWorldXZ * 0.085;',
            'vec2 mUv2 = vWorldXZ * 0.021;',
            'float n1 = sin( mUv1.x * 1.7 + cos( mUv1.y * 1.9 ) ) * 0.5 + cos( mUv1.y * 2.3 - sin( mUv1.x * 1.4 ) ) * 0.5;',
            'float n2 = sin( mUv2.x * 2.1 - cos( mUv2.y * 1.6 ) ) * 0.5 + cos( mUv2.y * 1.8 + sin( mUv2.x * 2.2 ) ) * 0.5;',
            'float lushT = clamp( n1 * 0.35 + n2 * 0.45 + 0.50, 0.0, 1.0 );',
            'float dryT = clamp( -n2 * 0.55 + n1 * 0.25 + 0.22, 0.0, 1.0 );',
            // 若草(#72ad4c) 〜 深緑クローバー(#3d6e34) 〜 乾いた芝(#8f9652) の連続色相・明度変調
            'vec3 macroTint = mix( vec3( 1.08, 1.12, 0.94 ), vec3( 0.74, 0.92, 0.78 ), lushT );',
            'macroTint = mix( macroTint, vec3( 1.18, 1.06, 0.86 ), dryT * 0.62 );',
            'diffuseColor.rgb *= macroTint;'
          ].join('\n')
        )
        .replace(
          '#include <lights_fragment_end>',
          [
            '#include <lights_fragment_end>',
            'vec2 cUv = vWorldXZ * 0.022 + vec2( uTime * 0.006, uTime * 0.003 );',
            'float cWave = sin( cUv.x * 1.8 + sin( cUv.y * 1.4 ) ) * 0.5 + cos( cUv.y * 2.1 - sin( cUv.x * 1.2 ) ) * 0.5;',
            'float cloudFactor = mix( 0.84, 1.04, clamp( cWave * 0.52 + 0.54, 0.0, 1.0 ) );',
            'reflectedLight.directDiffuse *= cloudFactor;',
            'reflectedLight.directSpecular *= cloudFactor;'
          ].join('\n')
        );
    };
    mat.customProgramCacheKey = function () { return 'umatobi_meadow_macro_v3_' + suffix; };
  }

  function attachFabricSheenShader(mat, keySuffix) {
    var suffix = keySuffix || 'default';
    mat.onBeforeCompile = function (shader) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_fragment_end>',
        [
          '#include <lights_fragment_end>',
          'float fabSheen = pow( 1.0 - clamp( abs( dot( normal, geometry.viewDir ) ), 0.0, 1.0 ), 2.8 ) * 0.30;',
          'reflectedLight.indirectDiffuse += diffuseColor.rgb * fabSheen * 0.65 + vec3( fabSheen * 0.34 );'
        ].join('\n')
      );
    };
    mat.customProgramCacheKey = function () { return 'umatobi_fabric_sheen_v3_' + suffix; };
  }

  function attachFoliageTranslucencyShader(mat, sharedUniforms, keySuffix) {
    var suffix = keySuffix || 'default';
    mat.onBeforeCompile = function (shader) {
      shader.uniforms.uSunDir = sharedUniforms.uSunDir;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uSunDir;')
        .replace(
          '#include <lights_fragment_end>',
          [
            '#include <lights_fragment_end>',
            'vec3 sunView = normalize( ( viewMatrix * vec4( uSunDir, 0.0 ) ).xyz );',
            'float leafTrans = pow( clamp( dot( geometry.viewDir, -sunView ), 0.0, 1.0 ), 2.2 );',
            'float leafFwd = clamp( dot( normal, sunView ) * 0.5 + 0.5, 0.0, 1.0 );',
            'reflectedLight.directDiffuse += diffuseColor.rgb * ( leafTrans * vec3( 0.40, 0.58, 0.14 ) * 2.3 + leafFwd * vec3( 0.10, 0.15, 0.03 ) );'
          ].join('\n')
        );
    };
    mat.customProgramCacheKey = function () { return 'umatobi_foliage_trans_v3_' + suffix; };
  }

  function attachSkinWrapShader(mat, sharedUniforms, keySuffix) {
    var suffix = keySuffix || 'default';
    mat.onBeforeCompile = function (shader) {
      shader.uniforms.uSunDir = sharedUniforms.uSunDir;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uSunDir;')
        .replace(
          '#include <lights_fragment_end>',
          [
            '#include <lights_fragment_end>',
            'vec3 sView = normalize( ( viewMatrix * vec4( uSunDir, 0.0 ) ).xyz );',
            'float ndlSkin = dot( normal, sView );',
            'float wrapBand = smoothstep( -0.48, 0.04, ndlSkin ) * ( 1.0 - smoothstep( 0.04, 0.38, ndlSkin ) );',
            'reflectedLight.directDiffuse += vec3( 0.13, 0.042, 0.024 ) * ( 0.32 + 1.05 * wrapBand );'
          ].join('\n')
        );
    };
    mat.customProgramCacheKey = function () { return 'umatobi_skin_wrap_v3_' + suffix; };
  }

  function attachHorseTorsoGarmentShader(mat) {
    mat.onBeforeCompile = function (shader) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 aPartCode;\nvarying vec3 vPartCode;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPartCode = aPartCode;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vPartCode;')
        .replace(
          '#include <color_fragment>',
          [
            'vec3 teamTint = vec3( 0.85 );',
            '#ifdef USE_COLOR',
            '  teamTint = vColor;',
            '#elif defined( USE_INSTANCING_COLOR )',
            '  teamTint = vColor;',
            '#endif',
            'vec3 clothCol = mix( vec3( 0.955, 0.948, 0.928 ), teamTint, clamp( vPartCode.x, 0.0, 1.0 ) );',
            'clothCol = mix( clothCol, vec3( 0.032, 0.055, 0.135 ), clamp( vPartCode.y, 0.0, 1.0 ) );',
            'diffuseColor.rgb *= clothCol * vPartCode.z;'
          ].join('\n')
        )
        .replace(
          '#include <lights_fragment_end>',
          [
            '#include <lights_fragment_end>',
            'float fabSheen = pow( 1.0 - clamp( abs( dot( normal, geometry.viewDir ) ), 0.0, 1.0 ), 2.8 ) * 0.30;',
            'reflectedLight.indirectDiffuse += diffuseColor.rgb * fabSheen * 0.65 + vec3( fabSheen * 0.30 );'
          ].join('\n')
        );
    };
    mat.customProgramCacheKey = function () { return 'umatobi_horse_torso_garment_v3'; };
  }

  function attachHorseLimbShader(mat, sharedUniforms) {
    mat.onBeforeCompile = function (shader) {
      shader.uniforms.uSunDir = sharedUniforms.uSunDir;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute vec3 aPartCode;\nattribute vec3 aInstSkin;\nvarying vec3 vPartCode;\nvarying vec3 vInstSkin;'
        )
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvPartCode = aPartCode;\nvInstSkin = aInstSkin;'
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform vec3 uSunDir;\nvarying vec3 vPartCode;\nvarying vec3 vInstSkin;'
        )
        .replace(
          '#include <color_fragment>',
          [
            'vec3 teamColL = vec3( 0.8 );',
            '#if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )',
            '  teamColL = vColor;',
            '#endif',
            'vec3 limbCol = vec3( 0.95, 0.945, 0.925 );',
            'limbCol = mix( limbCol, teamColL, clamp( vPartCode.x, 0.0, 1.0 ) );',
            'limbCol = mix( limbCol, vec3( 0.032, 0.055, 0.135 ), clamp( vPartCode.y, 0.0, 1.0 ) );',
            'limbCol = mix( limbCol, vInstSkin, clamp( vPartCode.z, 0.0, 1.0 ) );',
            'diffuseColor.rgb *= limbCol;'
          ].join('\n')
        )
        .replace(
          '#include <lights_fragment_end>',
          [
            '#include <lights_fragment_end>',
            'float isSkinRegion = step( 0.5, vPartCode.z );',
            'vec3 sViewL = normalize( ( viewMatrix * vec4( uSunDir, 0.0 ) ).xyz );',
            'float ndlL = dot( normal, sViewL );',
            'float wrapBandL = smoothstep( -0.45, 0.05, ndlL ) * ( 1.0 - smoothstep( 0.05, 0.35, ndlL ) );',
            'reflectedLight.directDiffuse += vec3( 0.13, 0.042, 0.024 ) * ( 0.28 + 0.95 * wrapBandL ) * isSkinRegion;',
            'float sheenL = pow( 1.0 - clamp( abs( dot( normal, geometry.viewDir ) ), 0.0, 1.0 ), 2.8 ) * 0.28 * ( 1.0 - isSkinRegion );',
            'reflectedLight.indirectDiffuse += ( diffuseColor.rgb * 0.6 + vec3( 0.32 ) ) * sheenL;'
          ].join('\n')
        );
    };
    mat.customProgramCacheKey = function () { return 'umatobi_horse_limb_v3'; };
  }

  function attachRunnerAOFadeShader(mat, sharedUniforms) {
    mat.onBeforeCompile = function (shader) {
      shader.uniforms.uRunnerAOStrength = sharedUniforms.uRunnerAOStrength;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uRunnerAOStrength;')
        .replace(
          '#include <dithering_fragment>',
          '#include <dithering_fragment>\ngl_FragColor.rgb = mix( vec3( 1.0 ), gl_FragColor.rgb, clamp( uRunnerAOStrength, 0.0, 1.0 ) );\ngl_FragColor.a = 1.0;'
        );
    };
    mat.customProgramCacheKey = function () { return 'umatobi_runner_ao_mul_v3'; };
  }

  // ==================== World3D 本体 ====================

  function World3D(container, mechanismModule) {
    this.container = container;
    this.M = mechanismModule;
    this.THREE = window.THREE;
    this.dummy = new this.THREE.Object3D();
    this.dummy.rotation.order = 'YXZ';
    this.tempVec = new this.THREE.Vector3();
    this.tempColor = new this.THREE.Color();

    this.camPos = new this.THREE.Vector3(45.05, 2.68, -6.04);
    this.camLook = new this.THREE.Vector3(40.29, 1.08, 4.62);
    this.userYawOffset = 0.0;
    this.userPitchOffset = 0.0;

    // Stage1 初期太陽方向: sunAzim = -0.85 rad, sunElev = 48.0 deg -> (+0.442, +0.743, -0.502)
    this.sharedUniforms = {
      uSunDir: { value: new this.THREE.Vector3(0.442, 0.743, -0.502).normalize() },
      uTime: { value: 0.0 },
      uRunnerAOStrength: { value: 0.94 }
    };

    this.ribbonNodes = [];
    for (var i = 0; i < 16; i++) {
      this.ribbonNodes.push(new this.THREE.Vector3(42, 1.15, 0));
    }

    this.petalParticles = [];
    this.staticAOEntries = [];
    this.flagMeshes = [];
    this.garlandAnimMeta = [];

    var t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    this._initEngine();
    this._bakeProceduralEnvironment();
    this._initMaterials();
    this._buildEnvironment();
    this._buildSchoolCampusAndSurroundings();
    this._buildRunnerRig();
    this._buildInstancedHorsesAndMats();
    this._buildAccumulationProps();
    this._finalizeStaticAOInstances();
    this.initBuildMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
  }

  World3D.prototype._addStaticAO = function (x, z, w, d, rotY, yLift) {
    this.staticAOEntries.push({
      x: x,
      z: z,
      w: w,
      d: d,
      rotY: rotY || 0,
      y: yLift !== undefined ? yLift : 0.014
    });
  };

  World3D.prototype._initEngine = function () {
    var THREE = this.THREE;
    var w = Math.max(320, this.container.clientWidth || window.innerWidth);
    var h = Math.max(240, this.container.clientHeight || window.innerHeight);

    this.scene = new THREE.Scene();
    this.fogColor = new THREE.Color(0xf0dfc6);
    // 校舎の白壁と窓コントラストを鮮明に保ちつつ遠景を柔らかく抜く指数フォグ（密度 0.0018）
    this.scene.fog = new THREE.FogExp2(this.fogColor.getHex(), 0.0018);

    this.camera = new THREE.PerspectiveCamera(48, w / h, 0.25, 380);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    if ('outputColorSpace' in this.renderer && THREE.SRGBColorSpace) {
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    } else if ('outputEncoding' in this.renderer && THREE.sRGBEncoding) {
      this.renderer.outputEncoding = THREE.sRGBEncoding;
    }
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;

    this.container.appendChild(this.renderer.domElement);

    // ベース補助環境光（不自然な純黒落ちを防ぎつつ暗部アンカーを保つ）
    this.ambientLight = new THREE.AmbientLight(0xdce8f5, 0.18);
    this.scene.add(this.ambientLight);

    // 晴天の青空拡散光と真砂土・芝生の明るい照り返し半球環境光
    this.hemiLight = new THREE.HemisphereLight(0x92c8ff, 0x826b4e, 0.78);
    this.scene.add(this.hemiLight);

    // 太陽主光源（カメラ右後方斜め上からの順光〜3/4斜光、96m×96m 前方オフセットシャドウ）
    this.sunLight = new THREE.DirectionalLight(0xfff7e8, 2.35);
    this.sunLight.position.set(70.7, 48.3, -32.6);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 175;
    var d = 48;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0003;
    this.sunLight.shadow.normalBias = 0.022;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // 逆光リム／フィル補助光（target を主役 rw に同期）
    this.rimLight = new THREE.DirectionalLight(0x9fc9f7, 0.36);
    this.rimLight.position.set(23.4, 19.0, 21.1);
    this.scene.add(this.rimLight);
    this.scene.add(this.rimLight.target);
  };

  /**
   * 【筆頭原因①解消】256×128 sRGB CanvasTexture + pmrem.fromEquirectangular による安全なIBL生成
   * Three.js r128 の PMREMGenerator.fromScene() における ShaderMaterial RGBE alpha=1.0 オーバーフロー NaN 黒化を完全根絶
   */
  World3D.prototype._bakeProceduralEnvironment = function () {
    var THREE = this.THREE;
    if (!THREE.PMREMGenerator) return;

    var pmrem = new THREE.PMREMGenerator(this.renderer);
    if (pmrem.compileEquirectangularShader) {
      pmrem.compileEquirectangularShader();
    }

    var W = 256, H = 128;
    var eqCanvas = document.createElement('canvas');
    eqCanvas.width = W;
    eqCanvas.height = H;
    var ctx = eqCanvas.getContext('2d');

    // 上段（空ドーム：天頂 #2b6cb0 → 中空 #78b4eb → 地平 #f4e3c8）＋下段（地面バウンス #8a7356 → 直下 #5e4d38）
    var grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0.00, '#2b6cb0');
    grad.addColorStop(0.26, '#78b4eb');
    grad.addColorStop(0.49, '#f4e3c8');
    grad.addColorStop(0.52, '#cbb494');
    grad.addColorStop(0.68, '#8a7356');
    grad.addColorStop(1.00, '#5e4d38');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // ガラス・金属反射に自然な表情を生む淡い積雲ハイライト帯
    ctx.fillStyle = 'rgba(255, 253, 246, 0.24)';
    for (var ci = 0; ci < 7; ci++) {
      var cx = ((ci * 39 + 18) % W);
      var cy = 42 + (ci % 3) * 6;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 20 + (ci % 2) * 9, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 太陽方向 (sunAzim = -0.85 rad, sunElev = 48.0°) 対応 (U, V) 位置に半径14pxの暖白太陽ディスクを描画
    var sunUFrac = ((-0.85 / (Math.PI * 2.0)) + 1.5) % 1.0;
    var sunVFrac = 0.5 - (48.0 / 180.0);
    var sunPxX = sunUFrac * W;
    var sunPxY = sunVFrac * H;
    var sunGrad = ctx.createRadialGradient(sunPxX, sunPxY, 0.5, sunPxX, sunPxY, 14.0);
    sunGrad.addColorStop(0.0, 'rgba(255, 250, 232, 1.0)');
    sunGrad.addColorStop(0.42, 'rgba(255, 246, 220, 0.72)');
    sunGrad.addColorStop(1.0, 'rgba(255, 240, 205, 0.0)');
    ctx.fillStyle = sunGrad;
    ctx.beginPath();
    ctx.arc(sunPxX, sunPxY, 14.0, 0, Math.PI * 2.0);
    ctx.fill();

    var eqTex = new THREE.CanvasTexture(eqCanvas);
    eqTex.mapping = THREE.EquirectangularReflectionMapping;
    if ('colorSpace' in eqTex && THREE.SRGBColorSpace) {
      eqTex.colorSpace = THREE.SRGBColorSpace;
    } else if ('encoding' in eqTex && THREE.sRGBEncoding) {
      eqTex.encoding = THREE.sRGBEncoding;
    }
    eqTex.needsUpdate = true;

    var envRT = pmrem.fromEquirectangular(eqTex);
    this.scene.environment = envRT.texture;
    eqTex.dispose();
    pmrem.dispose();
    this.renderer.setRenderTarget(null);
  };

  World3D.prototype._initMaterials = function () {
    var THREE = this.THREE;
    var maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 4);
    this.tex = window.UmatobiTextures.createAllTextures(THREE, maxAniso);

    this.mats = {
      MAT_SKY_DOME: new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          topColor: { value: new THREE.Color(0x2362aa) },
          midColor: { value: new THREE.Color(0x76b4ec) },
          horizonColor: { value: new THREE.Color(0xf0dfc6) },
          sunDir: this.sharedUniforms.uSunDir
        },
        vertexShader: [
          'varying vec3 vWorldPos;',
          'void main() {',
          '  vec4 wp = modelMatrix * vec4( position, 1.0 );',
          '  vWorldPos = wp.xyz;',
          '  gl_Position = projectionMatrix * viewMatrix * wp;',
          '}'
        ].join('\n'),
        fragmentShader: [
          'uniform vec3 topColor;',
          'uniform vec3 midColor;',
          'uniform vec3 horizonColor;',
          'uniform vec3 sunDir;',
          'varying vec3 vWorldPos;',
          'void main() {',
          '  vec3 dir = normalize( vWorldPos );',
          '  float h = dir.y;',
          '  float t1 = smoothstep( 0.004, 0.28, h );',
          '  float t2 = smoothstep( 0.24, 0.82, h );',
          '  vec3 col = mix( horizonColor, midColor, t1 );',
          '  col = mix( col, topColor, t2 );',
          '  float sunGlow = pow( max( 0.0, dot( dir, normalize( sunDir ) ) ), 24.0 ) * smoothstep( 0.02, 0.18, h );',
          '  col += vec3( 0.26, 0.21, 0.12 ) * sunGlow;',
          '  gl_FragColor = vec4( col, 1.0 );',
          '}'
        ].join('\n')
      }),

      // 01. 校庭真砂土トラック (頂点カラー轍ムラ＋石英微光＋大域雲影ゴボ)
      MAT_TRACK_CLAY: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        map: this.tex.clayTrack.map,
        normalMap: this.tex.clayTrack.normalMap,
        normalScale: new THREE.Vector2(0.92, 0.92),
        roughnessMap: this.tex.clayTrack.roughnessMap,
        roughness: 0.99,
        metalness: 0.0,
        envMapIntensity: 0.50
      }),

      // 02. 校庭芝生・クローバー草地 (repeat 52×52 ＋ 144×48高密度頂点カラー ＋ 2オクターブ非周期マクロ芝変調)
      MAT_MEADOW_GRASS: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        map: this.tex.meadowGrass.map,
        normalMap: this.tex.meadowGrass.normalMap,
        normalScale: new THREE.Vector2(0.98, 0.98),
        roughnessMap: this.tex.meadowGrass.roughnessMap,
        roughness: 0.90,
        metalness: 0.0,
        envMapIntensity: 0.50
      }),

      // 03. 体育用エステル帆布マット（InstancedMesh 専用 / 前景静的マット用に MAT_GYM_MAT_STATIC を分離）
      MAT_GYM_MAT_BLUE: new THREE.MeshStandardMaterial({
        color: 0x0d3a84,
        map: this.tex.gymMatCanvas.map,
        normalMap: this.tex.gymMatCanvas.normalMap,
        normalScale: new THREE.Vector2(0.62, 0.62),
        roughnessMap: this.tex.gymMatCanvas.roughnessMap,
        roughness: 0.44,
        metalness: 0.04,
        envMapIntensity: 0.85
      }),

      MAT_GYM_MAT_STATIC: new THREE.MeshStandardMaterial({
        color: 0x0d3a84,
        map: this.tex.gymMatCanvas.map,
        normalMap: this.tex.gymMatCanvas.normalMap,
        normalScale: new THREE.Vector2(0.62, 0.62),
        roughnessMap: this.tex.gymMatCanvas.roughnessMap,
        roughness: 0.44,
        metalness: 0.04,
        envMapIntensity: 0.85
      }),

      // 04. 中央広場100人整列織りラグ専用 (InstancedMesh + instanceColor)
      MAT_PLAZA_RUG_INST: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.tex.wovenFabric.map,
        normalMap: this.tex.wovenFabric.normalMap,
        normalScale: new THREE.Vector2(0.65, 0.65),
        roughnessMap: this.tex.wovenFabric.roughnessMap,
        roughness: 0.94,
        metalness: 0.0,
        envMapIntensity: 0.50
      }),

      // 05. 踏み切り足跡チョーク花びら専用 (InstancedMesh + instanceColor)
      MAT_FOOTSTEP_INST: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.tex.wovenFabric.map,
        normalMap: this.tex.wovenFabric.normalMap,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughnessMap: this.tex.wovenFabric.roughnessMap,
        roughness: 0.96,
        metalness: 0.0,
        envMapIntensity: 0.48
      }),

      // 06. 主役Runner 綿ニット体操服・キャップ・濃紺ハーフパンツ（通常 Mesh 専用）
      MAT_RUNNER_WHITE_SHIRT: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        map: this.tex.wovenFabric.map,
        normalMap: this.tex.wovenFabric.normalMap,
        normalScale: new THREE.Vector2(0.62, 0.62),
        roughnessMap: this.tex.wovenFabric.roughnessMap,
        roughness: 0.96,
        metalness: 0.0,
        envMapIntensity: 0.52
      }),

      MAT_RUNNER_JERSEY: new THREE.MeshStandardMaterial({
        color: 0xb0140e,
        map: this.tex.wovenFabric.map,
        normalMap: this.tex.wovenFabric.normalMap,
        normalScale: new THREE.Vector2(0.62, 0.62),
        roughnessMap: this.tex.wovenFabric.roughnessMap,
        roughness: 0.96,
        metalness: 0.0,
        envMapIntensity: 0.52
      }),

      MAT_ATHLETIC_SHORTS: new THREE.MeshStandardMaterial({
        color: 0x09132b,
        map: this.tex.wovenFabric.map,
        normalMap: this.tex.wovenFabric.normalMap,
        normalScale: new THREE.Vector2(0.62, 0.62),
        roughnessMap: this.tex.wovenFabric.roughnessMap,
        roughness: 0.96,
        metalness: 0.0,
        envMapIntensity: 0.50
      }),

      // 【r128分離④】馬100人の骨盤ハーフパンツ専用 InstancedMesh マテリアル
      MAT_HORSE_SHORTS_INST: new THREE.MeshStandardMaterial({
        color: 0x09132b,
        map: this.tex.wovenFabric.map,
        normalMap: this.tex.wovenFabric.normalMap,
        normalScale: new THREE.Vector2(0.62, 0.62),
        roughnessMap: this.tex.wovenFabric.roughnessMap,
        roughness: 0.96,
        metalness: 0.0,
        envMapIntensity: 0.50
      }),

      // 07. 馬100人用 個体差マテリアル群 (すべて専用 InstancedMesh 分離)
      MAT_HORSE_TORSO_INST: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.tex.wovenFabric.map,
        normalMap: this.tex.wovenFabric.normalMap,
        normalScale: new THREE.Vector2(0.62, 0.62),
        roughnessMap: this.tex.wovenFabric.roughnessMap,
        roughness: 0.96,
        metalness: 0.0,
        envMapIntensity: 0.52
      }),

      MAT_HORSE_CAP_INST: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.tex.wovenFabric.map,
        normalMap: this.tex.wovenFabric.normalMap,
        normalScale: new THREE.Vector2(0.60, 0.60),
        roughnessMap: this.tex.wovenFabric.roughnessMap,
        roughness: 0.95,
        metalness: 0.0,
        envMapIntensity: 0.52
      }),

      MAT_HORSE_SKIN_INST: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        map: this.tex.characterSkin.map,
        normalMap: this.tex.characterSkin.normalMap,
        normalScale: new THREE.Vector2(0.22, 0.22),
        roughnessMap: this.tex.characterSkin.roughnessMap,
        roughness: 0.74,
        metalness: 0.0,
        envMapIntensity: 0.58
      }),

      MAT_HORSE_HAIR_INST: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.tex.woodGrain.map,
        normalMap: this.tex.woodGrain.normalMap,
        normalScale: new THREE.Vector2(0.32, 0.32),
        roughnessMap: this.tex.woodGrain.roughnessMap,
        roughness: 0.72,
        metalness: 0.02,
        envMapIntensity: 0.50
      }),

      // 【2-B.1修正】馬100人の腕脚マテリアルを shoeRubber 誤流用から characterSkin 肌専用マップへ修正
      MAT_HORSE_LIMB_INST: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.tex.characterSkin.map,
        normalMap: this.tex.characterSkin.normalMap,
        normalScale: new THREE.Vector2(0.22, 0.22),
        roughnessMap: this.tex.characterSkin.roughnessMap,
        roughness: 0.72,
        metalness: 0.0,
        envMapIntensity: 0.58
      }),

      // 08. 主役 肌・髪・運動靴（通常 Mesh 専用）
      MAT_CHARACTER_SKIN: new THREE.MeshStandardMaterial({
        color: 0xd6895c,
        vertexColors: true,
        map: this.tex.characterSkin.map,
        normalMap: this.tex.characterSkin.normalMap,
        normalScale: new THREE.Vector2(0.22, 0.22),
        roughnessMap: this.tex.characterSkin.roughnessMap,
        roughness: 0.74,
        metalness: 0.0,
        envMapIntensity: 0.58
      }),

      MAT_CHARACTER_HAIR: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        map: this.tex.woodGrain.map,
        normalMap: this.tex.woodGrain.normalMap,
        normalScale: new THREE.Vector2(0.32, 0.32),
        roughnessMap: this.tex.woodGrain.roughnessMap,
        roughness: 0.70,
        metalness: 0.02,
        envMapIntensity: 0.48
      }),

      MAT_ATHLETIC_SHOE: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        map: this.tex.shoeRubber.map,
        normalMap: this.tex.shoeRubber.normalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughnessMap: this.tex.shoeRubber.roughnessMap,
        roughness: 0.62,
        metalness: 0.02,
        envMapIntensity: 0.56
      }),

      // 09. 木材（【r128分離①】丸太ベンチ結合 Mesh 用 MAT_CEDAR_WOOD と 樹木幹 InstancedMesh 用 MAT_CEDAR_WOOD_INST を分離）
      MAT_CEDAR_WOOD: new THREE.MeshStandardMaterial({
        color: 0x946a47,
        vertexColors: true,
        map: this.tex.woodGrain.map,
        normalMap: this.tex.woodGrain.normalMap,
        normalScale: new THREE.Vector2(0.88, 0.88),
        roughnessMap: this.tex.woodGrain.roughnessMap,
        roughness: 0.88,
        metalness: 0.0,
        envMapIntensity: 0.50
      }),

      MAT_CEDAR_WOOD_INST: new THREE.MeshStandardMaterial({
        color: 0x8f6645,
        map: this.tex.woodGrain.map,
        normalMap: this.tex.woodGrain.normalMap,
        normalScale: new THREE.Vector2(0.88, 0.88),
        roughnessMap: this.tex.woodGrain.roughnessMap,
        roughness: 0.88,
        metalness: 0.0,
        envMapIntensity: 0.50
      }),

      MAT_TREE_FOLIAGE_INST: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        map: this.tex.foliage.map,
        normalMap: this.tex.foliage.normalMap,
        normalScale: new THREE.Vector2(1.38, 1.38),
        roughnessMap: this.tex.foliage.roughnessMap,
        roughness: 0.54,
        metalness: 0.0,
        envMapIntensity: 0.64
      }),

      // 【2-A.3修正】片面インデックス草葉を DoubleSide で両面正常法線描画
      MAT_GRASS_TUFT_INST: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        side: THREE.DoubleSide,
        map: this.tex.foliage.map,
        normalMap: this.tex.foliage.normalMap,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughnessMap: this.tex.foliage.roughnessMap,
        roughness: 0.64,
        metalness: 0.0,
        envMapIntensity: 0.58
      }),

      // 10. 建築・遊具・外構マテリアル群
      MAT_CONCRETE_WALL: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        map: this.tex.concreteWall.map,
        normalMap: this.tex.concreteWall.normalMap,
        normalScale: new THREE.Vector2(0.78, 0.78),
        roughnessMap: this.tex.concreteWall.roughnessMap,
        roughness: 0.94,
        metalness: 0.02,
        envMapIntensity: 0.54
      }),

      MAT_SCHOOL_WINDOW: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.tex.schoolWindow.map,
        normalMap: this.tex.schoolWindow.normalMap,
        normalScale: new THREE.Vector2(0.48, 0.48),
        roughnessMap: this.tex.schoolWindow.roughnessMap,
        roughness: 1.0,
        metalness: 0.18,
        envMapIntensity: 1.42
      }),

      MAT_SLATE_ROOF: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        map: this.tex.slateRoof.map,
        normalMap: this.tex.slateRoof.normalMap,
        normalScale: new THREE.Vector2(0.78, 0.78),
        roughnessMap: this.tex.slateRoof.roughnessMap,
        roughness: 0.60,
        metalness: 0.24,
        envMapIntensity: 0.78
      }),

      MAT_NATURAL_STONE: new THREE.MeshStandardMaterial({
        color: 0xc2bbb0,
        map: this.tex.naturalRock.map,
        normalMap: this.tex.naturalRock.normalMap,
        normalScale: new THREE.Vector2(0.88, 0.88),
        roughnessMap: this.tex.naturalRock.roughnessMap,
        roughness: 0.86,
        metalness: 0.03,
        envMapIntensity: 0.52
      }),

      MAT_CURB_CONCRETE: new THREE.MeshStandardMaterial({
        color: 0xd4cec3,
        map: this.tex.naturalRock.map,
        normalMap: this.tex.naturalRock.normalMap,
        normalScale: new THREE.Vector2(0.58, 0.58),
        roughnessMap: this.tex.naturalRock.roughnessMap,
        roughness: 0.88,
        metalness: 0.02,
        envMapIntensity: 0.50
      }),

      // 【r128分離②】静的結合 Mesh 用 MAT_BRUSHED_METAL と 風車支柱 InstancedMesh 用 MAT_BRUSHED_METAL_INST を分離
      MAT_BRUSHED_METAL: new THREE.MeshStandardMaterial({
        color: 0xe3eaf2,
        map: this.tex.brushedMetal.map,
        normalMap: this.tex.brushedMetal.normalMap,
        normalScale: new THREE.Vector2(0.35, 0.35),
        roughnessMap: this.tex.brushedMetal.roughnessMap,
        roughness: 0.22,
        metalness: 0.88,
        envMapIntensity: 1.20
      }),

      MAT_BRUSHED_METAL_INST: new THREE.MeshStandardMaterial({
        color: 0xe3eaf2,
        map: this.tex.brushedMetal.map,
        normalMap: this.tex.brushedMetal.normalMap,
        normalScale: new THREE.Vector2(0.35, 0.35),
        roughnessMap: this.tex.brushedMetal.roughnessMap,
        roughness: 0.22,
        metalness: 0.88,
        envMapIntensity: 1.20
      }),

      MAT_PAINTED_STEEL: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        map: this.tex.brushedMetal.map,
        normalMap: this.tex.brushedMetal.normalMap,
        normalScale: new THREE.Vector2(0.26, 0.26),
        roughnessMap: this.tex.brushedMetal.roughnessMap,
        roughness: 0.34,
        metalness: 0.30,
        envMapIntensity: 0.88
      }),

      MAT_WHITE_GUARDRAIL: new THREE.MeshStandardMaterial({
        color: 0xf2f4f7,
        map: this.tex.brushedMetal.map,
        normalMap: this.tex.brushedMetal.normalMap,
        normalScale: new THREE.Vector2(0.25, 0.25),
        roughnessMap: this.tex.brushedMetal.roughnessMap,
        roughness: 0.34,
        metalness: 0.28,
        envMapIntensity: 0.88
      }),

      MAT_NET_MESH: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        map: this.tex.netMesh,
        transparent: true,
        alphaTest: 0.18,
        side: THREE.DoubleSide,
        roughness: 0.76,
        metalness: 0.08,
        envMapIntensity: 0.52
      }),

      MAT_POND_WATER: new THREE.MeshStandardMaterial({
        color: 0x67b7c9,
        map: this.tex.rippledWater.map,
        normalMap: this.tex.rippledWater.normalMap,
        normalScale: new THREE.Vector2(0.65, 0.65),
        roughnessMap: this.tex.rippledWater.roughnessMap,
        roughness: 0.10,
        metalness: 0.24,
        envMapIntensity: 1.42
      }),

      // 昇降口ホール奥・体育館扉奥・タイヤ内穴の深い暗部アンカー (#0c121b)
      MAT_DARK_RECESS: new THREE.MeshBasicMaterial({
        color: 0x0c121b
      }),

      MAT_DISTANT_TERRAIN: new THREE.MeshLambertMaterial({
        color: 0xffffff,
        vertexColors: true
      }),

      MAT_CLOUD_VOLUME: new THREE.MeshBasicMaterial({
        color: 0xffffff,
        vertexColors: true,
        fog: true
      }),

      // 【r128分離③】失敗時頭上スター Mesh 用 / リボン＆風車 InstancedMesh 用 / 4色桜花びら setColorAt InstancedMesh 用を完全分離
      MAT_WIND_RIBBON_SCARF: new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        emissive: 0x5c3000,
        emissiveIntensity: 0.32,
        map: this.tex.wovenFabric.map,
        normalMap: this.tex.wovenFabric.normalMap,
        normalScale: new THREE.Vector2(0.35, 0.35),
        roughnessMap: this.tex.wovenFabric.roughnessMap,
        roughness: 0.46,
        metalness: 0.12,
        envMapIntensity: 0.72
      }),

      MAT_WIND_RIBBON_INST: new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0x4a2500,
        emissiveIntensity: 0.28,
        map: this.tex.wovenFabric.map,
        normalMap: this.tex.wovenFabric.normalMap,
        normalScale: new THREE.Vector2(0.35, 0.35),
        roughnessMap: this.tex.wovenFabric.roughnessMap,
        roughness: 0.54,
        metalness: 0.08,
        envMapIntensity: 0.62
      }),

      MAT_PETAL_INST: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0x2e1218,
        emissiveIntensity: 0.16,
        side: THREE.DoubleSide,
        map: this.tex.wovenFabric.map,
        normalMap: this.tex.wovenFabric.normalMap,
        normalScale: new THREE.Vector2(0.25, 0.25),
        roughness: 0.66,
        metalness: 0.02,
        envMapIntensity: 0.60
      }),

      MAT_HAND_CONTACT_RING: new THREE.MeshBasicMaterial({
        color: 0xfff4c2,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
        fog: false,
        toneMapped: false
      }),

      // 11. 乗算ブレンド＋fog:false＋toneMapped:false コンタクトAOマテリアル群（遠方フォグ白浮き完全解消）
      MAT_AO_RUNNER: new THREE.MeshBasicMaterial({
        map: this.tex.contactCharAO,
        transparent: true,
        blending: THREE.MultiplyBlending,
        fog: false,
        toneMapped: false,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2
      }),

      MAT_AO_CHAR_INST: new THREE.MeshBasicMaterial({
        map: this.tex.contactCharAO,
        transparent: true,
        blending: THREE.MultiplyBlending,
        fog: false,
        toneMapped: false,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2
      }),

      MAT_AO_MAT_INST: new THREE.MeshBasicMaterial({
        map: this.tex.contactMatAO,
        transparent: true,
        blending: THREE.MultiplyBlending,
        fog: false,
        toneMapped: false,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2
      }),

      MAT_AO_BOX_INST: new THREE.MeshBasicMaterial({
        map: this.tex.contactBoxAO,
        transparent: true,
        blending: THREE.MultiplyBlending,
        fog: false,
        toneMapped: false,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2
      })
    };

    // シェーダ拡張の装着（すべて一意の keySuffix を付与）
    attachCloudGoboShader(this.mats.MAT_TRACK_CLAY, this.sharedUniforms, 'track_clay_vc');
    attachMeadowGrassShader(this.mats.MAT_MEADOW_GRASS, this.sharedUniforms, 'meadow_grass_vc');

    attachFabricSheenShader(this.mats.MAT_RUNNER_WHITE_SHIRT, 'r_white_vc');
    attachFabricSheenShader(this.mats.MAT_RUNNER_JERSEY, 'r_red');
    attachFabricSheenShader(this.mats.MAT_ATHLETIC_SHORTS, 'r_shorts');
    attachFabricSheenShader(this.mats.MAT_HORSE_SHORTS_INST, 'h_shorts_inst');
    attachFabricSheenShader(this.mats.MAT_HORSE_CAP_INST, 'h_cap_inst');
    attachFabricSheenShader(this.mats.MAT_PLAZA_RUG_INST, 'rug_inst');

    attachFoliageTranslucencyShader(this.mats.MAT_TREE_FOLIAGE_INST, this.sharedUniforms, 'tree_foliage_inst');
    attachFoliageTranslucencyShader(this.mats.MAT_GRASS_TUFT_INST, this.sharedUniforms, 'grass_tuft_inst');

    attachSkinWrapShader(this.mats.MAT_CHARACTER_SKIN, this.sharedUniforms, 'runner_skin_vc');
    attachSkinWrapShader(this.mats.MAT_HORSE_SKIN_INST, this.sharedUniforms, 'horse_skin_inst_vc');

    attachHorseTorsoGarmentShader(this.mats.MAT_HORSE_TORSO_INST);
    attachHorseLimbShader(this.mats.MAT_HORSE_LIMB_INST, this.sharedUniforms);
    attachRunnerAOFadeShader(this.mats.MAT_AO_RUNNER, this.sharedUniforms);
  };

  // ==================== 地面・トラック・縁石・防護柵・樹木3種×3変種・草花株の構築 ====================

  World3D.prototype._buildEnvironment = function () {
    var THREE = this.THREE;
    var R = this.M.TRACK_RADIUS; // 42.0m

    // 天球ドーム (半径 320m)
    var skyGeo = new THREE.SphereGeometry(320, 32, 20);
    this.skyMesh = new THREE.Mesh(skyGeo, this.mats.MAT_SKY_DOME);
    this.scene.add(this.skyMesh);

    // 校庭芝生大地：非等間隔高密度同心円リング（円周144分割 × 径方向48リング：r=0〜75m に36リング集中配置）
    var gCSegs = 144;
    var gRRings = 48;
    var radii = new Float32Array(gRRings + 1);
    for (var rr = 0; rr <= gRRings; rr++) {
      if (rr <= 36) {
        // r = 0.08m 〜 75.0m を約 2.08m ピッチで高密度分割（トラック脇の土トランジションが滑らかに出る）
        radii[rr] = 0.08 + (rr / 36.0) * 74.92;
      } else {
        var outerT = (rr - 36) / 12.0;
        radii[rr] = 75.0 + Math.pow(outerT, 1.35) * 205.0;
      }
    }

    var gVertCount = (gRRings + 1) * (gCSegs + 1);
    var gPosArr = new Float32Array(gVertCount * 3);
    var gNormArr = new Float32Array(gVertCount * 3);
    var gUvArr = new Float32Array(gVertCount * 2);
    var gColArr = new Float32Array(gVertCount * 3);
    var gIdx = [];

    var gv = 0;
    for (var grI = 0; grI <= gRRings; grI++) {
      var gr = radii[grI];
      for (var gcI = 0; gcI <= gCSegs; gcI++) {
        var gTheta = (gcI / gCSegs) * Math.PI * 2.0;
        var gx = Math.cos(gTheta) * gr;
        var gz = Math.sin(gTheta) * gr;

        gPosArr[gv * 3] = gx;
        gPosArr[gv * 3 + 1] = 0.0;
        gPosArr[gv * 3 + 2] = gz;
        gNormArr[gv * 3] = 0.0;
        gNormArr[gv * 3 + 1] = 1.0;
        gNormArr[gv * 3 + 2] = 0.0;

        // repeat(52, 52) と組み合わせて近景草束が鮮明に出る平面UV
        gUvArr[gv * 2] = gx / 520.0 + 0.5;
        gUvArr[gv * 2 + 1] = gz / 520.0 + 0.5;

        var macroA = Math.sin(gx * 0.045 + gz * 0.038) * 0.5 + 0.5;
        var macroB = Math.cos(gx * 0.078 - gz * 0.062) * 0.5 + 0.5;
        var cr = 0.88 + macroA * 0.14;
        var cg = 0.92 + macroB * 0.12;
        var cb = 0.84 + macroA * 0.12;

        // トラック内縁(39.05m)・外縁(44.95m)から幅2.8m、および朝礼台・遊具下の自然な真砂土トランジション
        var edgeDist = gr < R ? (39.05 - gr) : (gr - 44.95);
        var dirtMix = 0.0;
        if (edgeDist < 0.0) {
          dirtMix = 0.75;
        } else if (edgeDist < 2.8) {
          var dt = 1.0 - edgeDist / 2.8;
          dirtMix = dt * dt * (0.58 + 0.16 * macroA);
        }
        // 朝礼台(15.5, 13.5)・掲揚塔(12.0, 17.5)・左中景遊具帯(theta=0.45..0.92, r=52..57m)周辺の踏み擦れ土パッチ
        var dPodium = Math.hypot(gx - 30.6, gz - 13.8);
        if (dPodium < 4.5) {
          dirtMix = Math.max(dirtMix, (1.0 - dPodium / 4.5) * 0.42);
        }
        var dPlay1 = Math.hypot(gx - Math.cos(0.45) * 52.0, gz - Math.sin(0.45) * 52.0);
        var dPlay2 = Math.hypot(gx - Math.cos(0.68) * 55.0, gz - Math.sin(0.68) * 55.0);
        var dPlayMin = Math.min(dPlay1, dPlay2);
        if (dPlayMin < 4.8) {
          dirtMix = Math.max(dirtMix, (1.0 - dPlayMin / 4.8) * 0.48);
        }

        if (dirtMix > 0.001) {
          cr = cr * (1.0 - dirtMix) + 1.18 * dirtMix;
          cg = cg * (1.0 - dirtMix) + 0.95 * dirtMix;
          cb = cb * (1.0 - dirtMix) + 0.74 * dirtMix;
        }

        // シンボル大ケヤキ(18.0, 7.5)・副シンボル樹(-12.0, -14.0)・外周並木帯の濃い木陰減衰
        var dMainZel = Math.hypot(gx - 31.8, gz - 8.2);
        var shadeMain = dMainZel < 7.6 ? (0.54 + 0.46 * (dMainZel / 7.6)) : 1.0;
        var dSubZel = Math.hypot(gx + 12.0, gz + 14.0);
        var shadeSub = dSubZel < 6.5 ? (0.58 + 0.42 * (dSubZel / 6.5)) : 1.0;
        var ringTreeBand = Math.exp(-Math.pow((gr - 69.5) / 7.2, 2.0));
        // 校舎正面中央視界 (theta 1.12〜1.62) は並木を開けているので木陰も抜く
        var clearFront = (gTheta > 1.12 && gTheta < 1.62) ? 0.15 : 1.0;
        var shadeRing = 1.0 - ringTreeBand * clearFront * (0.26 + 0.12 * macroB);
        var shade = Math.min(shadeMain, Math.min(shadeSub, shadeRing));

        gColArr[gv * 3] = cr * shade;
        gColArr[gv * 3 + 1] = cg * shade;
        gColArr[gv * 3 + 2] = cb * shade;
        gv++;
      }
    }

    var gStride = gCSegs + 1;
    for (var rri = 0; rri < gRRings; rri++) {
      for (var gci = 0; gci < gCSegs; gci++) {
        // r が内→外へ増え、theta が 0→2π へ増えるので (i0, i1, j0) で外積法線 (0, +1, 0) 上向き！
        var gi0 = rri * gStride + gci;
        var gi1 = gi0 + 1;
        var gj0 = gi0 + gStride;
        var gj1 = gj0 + 1;
        gIdx.push(gi0, gi1, gj0, gi1, gj1, gj0);
      }
    }
    var groundGeo = new THREE.BufferGeometry();
    groundGeo.setAttribute('position', new THREE.BufferAttribute(gPosArr, 3));
    groundGeo.setAttribute('normal', new THREE.BufferAttribute(gNormArr, 3));
    groundGeo.setAttribute('uv', new THREE.BufferAttribute(gUvArr, 2));
    groundGeo.setAttribute('color', new THREE.BufferAttribute(gColArr, 3));
    groundGeo.setIndex(gIdx);
    var groundMesh = new THREE.Mesh(groundGeo, this.mats.MAT_MEADOW_GRASS);
    groundMesh.position.y = -0.015;
    groundMesh.receiveShadow = true;
    this.scene.add(groundMesh);

    // 【筆頭原因②解消】真砂土トラック (R ± 2.95m = 全幅 5.90m, 円周180分割 × 径方向10分割, 法線上向き修正＋場所別頂点カラー)
    var trackInner = R - 2.95; // 39.05m
    var trackOuter = R + 2.95; // 44.95m
    var cSegs = 180;
    var rSegs = 10;
    var tVerts = [];
    var tNorms = [];
    var tUvs = [];
    var tCols = [];
    var tIdx = [];

    for (var ri = 0; ri <= rSegs; ri++) {
      var vFrac = ri / rSegs;
      var rad = trackOuter - vFrac * (trackOuter - trackInner);
      var crownY = Math.sin(vFrac * Math.PI) * 0.016;
      // インコース寄りの濃い走行轍 (vFrac = 0.62〜0.82 で明度 0.88 倍)
      var innerRut = Math.exp(-Math.pow((vFrac - 0.72) / 0.11, 2.0));
      var outerRut = Math.exp(-Math.pow((vFrac - 0.30) / 0.12, 2.0)) * 0.45;

      for (var ci = 0; ci <= cSegs; ci++) {
        var uFrac = ci / cSegs;
        var theta = uFrac * Math.PI * 2.0;
        tVerts.push(Math.cos(theta) * rad, crownY, Math.sin(theta) * rad);
        tNorms.push(0, 1, 0);
        tUvs.push(uFrac * 48.0, vFrac);

        // スタート〜第1コーナー付近の踏み固め跡 ＋ 円周方向の非周期湿り気・並木陰の揺らぎ
        var dStart = Math.min(Math.abs(theta - 0.25), Math.abs(theta - Math.PI * 2.0 - 0.25));
        var startTrample = dStart < 0.65 ? (1.0 - dStart / 0.65) * 0.08 : 0.0;
        var aroundVar = Math.sin(theta * 3.0 + 0.7) * 0.035 + Math.cos(theta * 7.0 - 1.2) * 0.025;
        var rutShade = 1.0 - innerRut * 0.12 - outerRut * 0.06 - startTrample + aroundVar;

        tCols.push(
          rutShade * (1.02 - innerRut * 0.02),
          rutShade * (1.00 - innerRut * 0.03),
          rutShade * (0.98 - innerRut * 0.04)
        );
      }
    }
    var stride = cSegs + 1;
    for (var rj = 0; rj < rSegs; rj++) {
      for (var cj = 0; cj < cSegs; cj++) {
        var a0 = rj * stride + cj;
        var a1 = a0 + 1;
        var b0 = a0 + stride;
        var b1 = b0 + 1;
        // rad が外→内へ減り theta が 0→2π へ増えるため (a0, b0, a1) で外積法線 (0, +1, 0) に厳密一致！
        tIdx.push(a0, b0, a1, a1, b0, b1);
      }
    }
    var trackGeo = new THREE.BufferGeometry();
    trackGeo.setAttribute('position', new THREE.Float32BufferAttribute(tVerts, 3));
    trackGeo.setAttribute('normal', new THREE.Float32BufferAttribute(tNorms, 3));
    trackGeo.setAttribute('uv', new THREE.Float32BufferAttribute(tUvs, 2));
    trackGeo.setAttribute('color', new THREE.Float32BufferAttribute(tCols, 3));
    trackGeo.setIndex(tIdx);
    var trackMesh = new THREE.Mesh(trackGeo, this.mats.MAT_TRACK_CLAY);
    trackMesh.position.y = 0.0;
    trackMesh.receiveShadow = true;
    this.scene.add(trackMesh);

    // トラック内外縁の面取りコンクリート縁石ブロック 220個 (内縁104個 r=38.85m ＋ 外縁116個 r=45.15m)
    var curbGeo = createBeveledMatGeometry(THREE, 0.28, 1.56, 0.20, 0.045, 1, 4);
    applyBoxUV(THREE, curbGeo, 1.2);
    this.curbInst = new THREE.InstancedMesh(curbGeo, this.mats.MAT_CURB_CONCRETE, 220);
    this.curbInst.castShadow = false;
    this.curbInst.receiveShadow = true;
    var cbIdx = 0;
    var k;
    for (k = 0; k < 104; k++) {
      var caIn = (k / 104) * Math.PI * 2.0;
      this.dummy.position.set(Math.cos(caIn) * 38.85, -0.02, Math.sin(caIn) * 38.85);
      this.dummy.rotation.set(0, -caIn, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.curbInst.setMatrixAt(cbIdx++, this.dummy.matrix);
    }
    for (k = 0; k < 116; k++) {
      var caOut = (k / 116) * Math.PI * 2.0;
      this.dummy.position.set(Math.cos(caOut) * 45.15, -0.02, Math.sin(caOut) * 45.15);
      this.dummy.rotation.set(0, -caOut, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.curbInst.setMatrixAt(cbIdx++, this.dummy.matrix);
    }
    this.scene.add(this.curbInst);

    // 外周校庭の白塗装スチール丸柱＋上下2段横桟パイプ防護柵 (r = 48.6m, 90スパン)
    var fenceSpanLen = (2.0 * Math.PI * 48.6) / 90.0;
    var fPost = createSmoothCapsuleGeometry(THREE, 0.048, 0.052, 0.96, 12, 4);
    fPost.translate(0, 0.46, 0);
    var fRailTop = createSmoothCapsuleGeometry(THREE, 0.032, 0.032, fenceSpanLen + 0.04, 10, 2);
    fRailTop.rotateX(Math.PI * 0.5);
    fRailTop.translate(0, 0.84, fenceSpanLen * 0.5);
    var fRailMid = createSmoothCapsuleGeometry(THREE, 0.028, 0.028, fenceSpanLen + 0.04, 10, 2);
    fRailMid.rotateX(Math.PI * 0.5);
    fRailMid.translate(0, 0.46, fenceSpanLen * 0.5);
    var fenceSpanGeo = mergeBufferGeometriesSimple(THREE, [fPost, fRailTop, fRailMid]);

    this.fenceInst = new THREE.InstancedMesh(fenceSpanGeo, this.mats.MAT_WHITE_GUARDRAIL, 90);
    this.fenceInst.castShadow = true;
    this.fenceInst.receiveShadow = true;
    for (var fp = 0; fp < 90; fp++) {
      var fa = (fp / 90) * Math.PI * 2.0;
      var nextFa = ((fp + 1) / 90) * Math.PI * 2.0;
      var fx0 = Math.cos(fa) * 48.6, fz0 = Math.sin(fa) * 48.6;
      var fx1 = Math.cos(nextFa) * 48.6, fz1 = Math.sin(nextFa) * 48.6;
      var chordYaw = Math.atan2(fx1 - fx0, fz1 - fz0);
      this.dummy.position.set(fx0, 0, fz0);
      this.dummy.rotation.set(0, chordYaw, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.fenceInst.setMatrixAt(fp, this.dummy.matrix);
    }
    this.scene.add(this.fenceInst);

    // 中央広場・100人整列用の10枚の織りラグマット (r = 26.4m, r<=21.5m の中央設備と完全非干渉)
    var rugGeo = createBeveledMatGeometry(THREE, 7.6, 4.4, 0.075, 0.42);
    this.rugInst = new THREE.InstancedMesh(rugGeo, this.mats.MAT_PLAZA_RUG_INST, 10);
    this.rugInst.receiveShadow = true;
    for (var g = 0; g < 10; g++) {
      var angG = (g / 10) * Math.PI * 2.0 + 0.18;
      var rx = Math.cos(angG) * 26.4;
      var rz = Math.sin(angG) * 26.4;
      this.dummy.position.set(rx, 0.006, rz);
      this.dummy.rotation.set(0, -angG + Math.PI * 0.5, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.rugInst.setMatrixAt(g, this.dummy.matrix);
      this.tempColor.setHex(RUG_PALETTE[g % RUG_PALETTE.length]);
      this.rugInst.setColorAt(g, this.tempColor);
      this._addStaticAO(rx, rz, 8.0, 4.8, -angG + Math.PI * 0.5, 0.004);
    }
    this.rugInst.instanceColor.needsUpdate = true;
    this.scene.add(this.rugInst);

    // 樹木3樹種×3バリエーション（計9種メッシュ定義・計56本）＋ツツジ生垣36株
    this._buildThreeSpeciesTreesAndHedges();

    // 5枚ブレード草花株 480株 (草株360 ＋ 花付き120、全インスタンス漏れなく setColorAt 初期化)
    var grassOnlyGeo = createGrassTuftGeometry(THREE, false);
    var flowerTuftGeo = createGrassTuftGeometry(THREE, true);
    this.grassTuftInst = new THREE.InstancedMesh(grassOnlyGeo, this.mats.MAT_GRASS_TUFT_INST, 360);
    this.flowerTuftInst = new THREE.InstancedMesh(flowerTuftGeo, this.mats.MAT_GRASS_TUFT_INST, 120);

    var gCount = 0, fCount = 0;
    for (var tf = 0; tf < 480; tf++) {
      var h1 = seededHash(tf * 19 + 7);
      var h2 = seededHash(tf * 37 + 13);
      var tfa = h1 * Math.PI * 2.0;
      var tfr;
      if (tf < 90) {
        // インフィールドの大ケヤキ(18.0, 7.5)＆副樹(-12.0, -14.0)周辺
        tfr = 3.0 + h2 * 18.2;
        var candX = Math.cos(tfa) * tfr;
        var candZ = Math.sin(tfa) * tfr;
        if (Math.hypot(candX - 30.6, candZ - 13.8) < 3.4) {
          tfr -= 4.5;
        }
      } else if (tf < 150) {
        var bioX = Math.cos(2.42) * 61.5 + Math.cos(tfa) * (3.3 + h2 * 2.6);
        var bioZ = Math.sin(2.42) * 61.5 + Math.sin(tfa) * (3.3 + h2 * 2.6);
        tfa = Math.atan2(bioZ, bioX);
        tfr = Math.hypot(bioX, bioZ);
      } else {
        tfr = 49.0 + h2 * 21.8;
      }

      var tx = Math.cos(tfa) * tfr;
      var tz = Math.sin(tfa) * tfr;
      var tsc = 0.72 + seededHash(tf * 53) * 0.60;
      this.dummy.position.set(tx, 0, tz);
      this.dummy.rotation.set((h1 - 0.5) * 0.14, tfa * 2.3, (h2 - 0.5) * 0.14);
      this.dummy.scale.set(tsc, tsc, tsc);
      this.dummy.updateMatrix();

      if (tf % 4 === 0 && fCount < 120) {
        this.flowerTuftInst.setMatrixAt(fCount, this.dummy.matrix);
        this.tempColor.setHex(fCount % 3 === 0 ? 0xf6d32d : 0xffffff);
        this.flowerTuftInst.setColorAt(fCount, this.tempColor);
        fCount++;
      } else if (gCount < 360) {
        this.grassTuftInst.setMatrixAt(gCount, this.dummy.matrix);
        this.tempColor.setRGB(0.84 + h1 * 0.26, 0.90 + h2 * 0.18, 0.82 + h1 * 0.18);
        this.grassTuftInst.setColorAt(gCount, this.tempColor);
        gCount++;
      }
    }
    this.grassTuftInst.instanceColor.needsUpdate = true;
    this.flowerTuftInst.instanceColor.needsUpdate = true;
    this.scene.add(this.grassTuftInst);
    this.scene.add(this.flowerTuftInst);

    // 自然花崗岩の景石 48個（ビオトープ池石縁28個 ＋ シンボル大ケヤキ(18.0, 7.5)根元12個 ＋ 校門脇8個）
    var stoneGeo = createNaturalStoneGeometry(THREE, 0.42);
    this.stoneInst = new THREE.InstancedMesh(stoneGeo, this.mats.MAT_NATURAL_STONE, 48);
    this.stoneInst.castShadow = false;
    this.stoneInst.receiveShadow = true;
    var bioCx = Math.cos(2.42) * 61.5;
    var bioCz = Math.sin(2.42) * 61.5;
    for (var st = 0; st < 48; st++) {
      var sh1 = seededHash(st * 23 + 5);
      var sh2 = seededHash(st * 41 + 9);
      var sx, sz, sScale;
      if (st < 28) {
        var bAng = (st / 28) * Math.PI * 2.0 + sh1 * 0.08;
        var bRad = 3.22 + (sh2 - 0.5) * 0.35;
        sx = bioCx + Math.cos(bAng) * bRad;
        sz = bioCz + Math.sin(bAng) * bRad;
        sScale = 0.85 + sh1 * 0.65;
      } else if (st < 40) {
        var zAng = ((st - 28) / 12) * Math.PI * 2.0;
        sx = 31.8 + Math.cos(zAng) * (1.80 + sh1 * 0.50);
        sz = 8.2 + Math.sin(zAng) * (1.80 + sh2 * 0.50);
        sScale = 0.75 + sh2 * 0.55;
      } else {
        var gSide = (st % 2 === 0 ? 1 : -1) * (2.8 + (st - 40) * 0.45);
        var gateA = 2.85 + gSide / 71.5;
        sx = Math.cos(gateA) * 70.2;
        sz = Math.sin(gateA) * 70.2;
        sScale = 0.9 + sh1 * 0.5;
      }
      this.dummy.position.set(sx, 0.08 * sScale, sz);
      this.dummy.rotation.set(sh1 * 0.4, sh2 * Math.PI * 2.0, (sh1 - 0.5) * 0.3);
      this.dummy.scale.set(sScale * (0.9 + sh1 * 0.4), sScale * 0.62, sScale * (0.85 + sh2 * 0.4));
      this.dummy.updateMatrix();
      this.stoneInst.setMatrixAt(st, this.dummy.matrix);
    }
    this.scene.add(this.stoneInst);
  };

  /**
   * 【2-C.3】樹木3樹種 × 各3バリエーション（計9種の非対称メッシュ定義、計56本）
   * 枝間の「空の抜け」と外周の先端小葉房（半径 0.55〜0.85m, subdiv=2）8〜11個により緑の団子＆同一クローン並びを完全解消
   */
  World3D.prototype._buildThreeSpeciesTreesAndHedges = function () {
    var THREE = this.THREE;
    var i, v;

    function buildZelkovaVariant(varIdx) {
      var bends = [[0.24, -0.14, 0.35], [-0.28, 0.20, 1.15], [0.15, 0.30, 2.05]][varIdx];
      var forks = varIdx === 1 ? 4 : 3;
      var trunk = createBranchedTrunkGeometry(THREE, 6.3 + varIdx * 0.25, 0.39, forks, bends[0], bends[1], bends[2]);

      // 主枝の間から青空と太枝が覗くよう間隔を開けた扁平主葉房 (ry/rx ≈ 0.42, 5〜6個)
      var lobes = [];
      var mainCount = 5 + (varIdx % 2);
      var crownCY = 5.05, crownSY = 2.7;
      lobes.push(createOrganicLeafLobe(THREE, 1.55, 0.72, 1.48, bends[0] * 1.1, 6.05 + varIdx * 0.14, bends[1] * 1.1, 1.3 + varIdx * 7.1, crownCY, crownSY, 2));
      for (var m = 0; m < mainCount; m++) {
        var ma = (m / mainCount) * Math.PI * 2.0 + bends[2] + (m % 2) * 0.32;
        var mr = 2.15 + seededHash(varIdx * 31 + m * 17) * 0.65;
        var mrx = 1.32 + seededHash(varIdx * 19 + m * 7) * 0.34;
        var mry = mrx * 0.45;
        var mrz = 1.26 + seededHash(varIdx * 23 + m * 11) * 0.34;
        var my = 4.42 + (m % 3) * 0.48;
        lobes.push(createOrganicLeafLobe(THREE, mrx, mry, mrz, bends[0] + Math.cos(ma) * mr, my, bends[1] + Math.sin(ma) * mr, 3.1 + varIdx * 11.0 + m * 2.3, crownCY, crownSY, 2));
      }
      // 外周・上部に立体的に散らす小〜中先端葉房 13個 (半径 0.58〜0.92m、空の抜けと複雑な葉房シルエットを形成)
      for (var tip = 0; tip < 13; tip++) {
        var ta = (tip / 13) * Math.PI * 2.0 + varIdx * 0.9 + seededHash(tip * 29 + varIdx) * 0.42;
        var tr = 1.45 + seededHash(tip * 43 + varIdx * 7) * 2.35;
        var trx = 0.58 + seededHash(tip * 13 + varIdx * 5) * 0.34;
        var tryH = trx * (0.50 + (tip % 3) * 0.08);
        var ty = 4.05 + seededHash(tip * 37 + varIdx * 11) * 2.15;
        lobes.push(createOrganicLeafLobe(THREE, trx, tryH, trx * 0.92, bends[0] + Math.cos(ta) * tr, ty, bends[1] + Math.sin(ta) * tr, 19.0 + varIdx * 13.0 + tip * 3.7, crownCY, crownSY, 2));
      }
      return { trunk: trunk, canopy: mergeBufferGeometriesSimple(THREE, lobes, true) };
    }

    function buildCherryVariant(varIdx) {
      var bends = [[0.34, 0.16, 0.20], [-0.30, -0.24, 1.40], [0.20, -0.32, 2.55]][varIdx];
      var forks = varIdx === 2 ? 3 : 2;
      var trunk = createBranchedTrunkGeometry(THREE, 4.45 + varIdx * 0.18, 0.25, forks, bends[0], bends[1], bends[2]);

      var lobes = [];
      var crownCY = 3.55, crownSY = 1.95;
      lobes.push(createOrganicLeafLobe(THREE, 1.48, 0.63, 1.42, bends[0] * 1.2, 4.15, bends[1] * 1.2, 41.2 + varIdx * 9.3, crownCY, crownSY, 2));
      for (var m = 0; m < 4; m++) {
        var ma = (m / 4) * Math.PI * 2.0 + bends[2] + (m % 2) * 0.35;
        var mr = 1.62 + seededHash(varIdx * 41 + m * 19) * 0.48;
        var mrx = 1.26 + seededHash(varIdx * 29 + m * 13) * 0.28;
        var mry = mrx * 0.43;
        var my = 3.18 + (m % 2) * 0.36;
        lobes.push(createOrganicLeafLobe(THREE, mrx, mry, mrx * 0.95, bends[0] + Math.cos(ma) * mr, my, bends[1] + Math.sin(ma) * mr, 51.0 + varIdx * 7.7 + m * 3.1, crownCY, crownSY, 2));
      }
      // 外周の軽やかな先端小葉房 9個 (半径 0.55〜0.78m, subdiv=2)
      for (var tip = 0; tip < 9; tip++) {
        var ta = (tip / 9) * Math.PI * 2.0 + varIdx * 1.15 + seededHash(tip * 31 + varIdx * 3) * 0.42;
        var tr = 2.15 + seededHash(tip * 53 + varIdx * 9) * 0.72;
        var trx = 0.55 + seededHash(tip * 17 + varIdx * 13) * 0.23;
        var ty = 2.95 + seededHash(tip * 47 + varIdx * 7) * 1.25;
        lobes.push(createOrganicLeafLobe(THREE, trx, trx * 0.50, trx * 0.92, bends[0] + Math.cos(ta) * tr, ty, bends[1] + Math.sin(ta) * tr, 68.0 + varIdx * 11.0 + tip * 2.9, crownCY, crownSY, 1));
      }
      return { trunk: trunk, canopy: mergeBufferGeometriesSimple(THREE, lobes, true) };
    }

    function buildConiferVariant(varIdx) {
      var leanX = [0.06, -0.11, 0.04][varIdx];
      var leanZ = [-0.05, 0.08, 0.10][varIdx];
      var trunk = createBranchedTrunkGeometry(THREE, 4.2, 0.24, 2, leanX, leanZ, varIdx * 1.1);
      var tiers = [];
      var tierCount = 4 + (varIdx === 2 ? 1 : 0);
      for (var tier = 0; tier < tierCount; tier++) {
        var tFrac = tier / (tierCount - 1);
        var rTier = (1.68 - varIdx * 0.10) * (1.0 - tFrac * 0.58);
        var hTier = 1.22 - tFrac * 0.20;
        var yTier = 2.25 + tier * (1.16 - varIdx * 0.08);
        var offX = leanX * tFrac + Math.sin(tier * 2.1 + varIdx) * 0.18;
        var offZ = leanZ * tFrac + Math.cos(tier * 1.9 + varIdx) * 0.18;
        var coneLobe = createOrganicLeafLobe(THREE, rTier, hTier, rTier * 0.94, offX, yTier, offZ, 85.0 + varIdx * 17.0 + tier * 3.3, 4.2, 4.9, 2);
        var kp = coneLobe.attributes.position;
        for (var kv = 0; kv < kp.count; kv++) {
          var dy = kp.getY(kv) - yTier;
          if (dy > 0) {
            var pinch = Math.max(0.24, 1.0 - (dy / (hTier * 1.35)) * 0.68);
            kp.setX(kv, offX + (kp.getX(kv) - offX) * pinch);
            kp.setZ(kv, offZ + (kp.getZ(kv) - offZ) * pinch);
          }
        }
        coneLobe.computeVertexNormals();
        var cnArr = coneLobe.attributes.normal.array;
        for (var cni = 0; cni < kp.count; cni++) {
          var cn3 = cni * 3;
          var cdx = kp.getX(cni) - offX, cdy = (kp.getY(cni) - yTier) * 0.55, cdz = kp.getZ(cni) - offZ;
          var cdl = 1.0 / Math.max(1e-4, Math.sqrt(cdx * cdx + cdy * cdy + cdz * cdz));
          var mxN = cnArr[cn3] * 0.42 + (cdx * cdl) * 0.58;
          var myN = cnArr[cn3 + 1] * 0.42 + (cdy * cdl) * 0.58;
          var mzN = cnArr[cn3 + 2] * 0.42 + (cdz * cdl) * 0.58;
          var mnl = 1.0 / Math.max(1e-4, Math.sqrt(mxN * mxN + myN * myN + mzN * mzN));
          cnArr[cn3] = mxN * mnl; cnArr[cn3 + 1] = myN * mnl; cnArr[cn3 + 2] = mzN * mnl;
        }
        tiers.push(coneLobe);

        // 側面から非対称に張り出す枝房（単調な円錐シルエットを崩す）
        if (tier < tierCount - 1) {
          for (var sb = 0; sb < 2; sb++) {
            var sa = tier * 1.85 + sb * Math.PI + varIdx * 0.95;
            var sr = rTier * 0.86;
            var sRad = 0.56 + (1.0 - tFrac) * 0.24;
            tiers.push(createOrganicLeafLobe(THREE, sRad, sRad * 0.54, sRad * 0.88, offX + Math.cos(sa) * sr, yTier - 0.12, offZ + Math.sin(sa) * sr, 102.0 + varIdx * 9.0 + tier * 5.0 + sb, 4.2, 4.9, 1));
          }
        }
      }
      return { trunk: trunk, canopy: mergeBufferGeometriesSimple(THREE, tiers, true) };
    }

    // 【樹種1】大ケヤキ 18本（A/B/C 各6本、右中景シンボル大ケヤキ (18.0, 7.5) ＋ 副シンボル樹 (-12.0, -14.0) ＋ 外周大木16本）
    this.zelkovaTrunkInsts = [];
    this.zelkovaCanopyInsts = [];
    var zPlacements = [[], [], []];
    for (i = 0; i < 18; i++) {
      var zx, zz, zSc, zYaw;
      if (i === 0) {
        // 開始画面の右中景(NDC x≈+0.70)に豊かな木陰の重なりを作るシンボル大ケヤキ (r=31.2m、ラグr=26.4m・風車r=38.2mと完全非干渉)
        zx = 31.8;
        zz = 8.2;
        zSc = 1.18;
        zYaw = 0.55;
      } else if (i === 1) {
        // 周回後半のインフィールド副シンボル大ケヤキ (r=18.4m)
        zx = -12.0;
        zz = -14.0;
        zSc = 1.12;
        zYaw = 2.15;
      } else {
        // 校舎正面視界 (theta 1.08〜1.66) を開けつつ校庭外周を囲む大木群
        var slot = (i - 2) / 16.0;
        var za = 2.16 + slot * (Math.PI * 2.0 - 1.22);
        var zr = 68.5 + (i % 3) * 4.2;
        zx = Math.cos(za) * zr;
        zz = Math.sin(za) * zr;
        zSc = 0.88 + seededHash(i * 29) * 0.36;
        zYaw = za + i * 0.85;
      }
      zPlacements[i % 3].push({ x: zx, z: zz, sc: zSc, yaw: zYaw, idx: i });
      this._addStaticAO(zx, zz, 5.4 * zSc, 5.4 * zSc, 0, 0.012);
    }

    var zTints = [0x3b6e28, 0x2f5e21, 0x4b7d31, 0x356424, 0x44752c];
    for (v = 0; v < 3; v++) {
      var zv = buildZelkovaVariant(v);
      var zList = zPlacements[v];
      var ztInst = new THREE.InstancedMesh(zv.trunk, this.mats.MAT_CEDAR_WOOD_INST, zList.length);
      var zcInst = new THREE.InstancedMesh(zv.canopy, this.mats.MAT_TREE_FOLIAGE_INST, zList.length);
      ztInst.castShadow = true;
      ztInst.receiveShadow = true;
      zcInst.castShadow = true;
      zcInst.receiveShadow = true;
      for (i = 0; i < zList.length; i++) {
        var zp = zList[i];
        this.dummy.position.set(zp.x, 0, zp.z);
        this.dummy.rotation.set(0, zp.yaw, 0);
        this.dummy.scale.set(zp.sc, zp.sc, zp.sc);
        this.dummy.updateMatrix();
        ztInst.setMatrixAt(i, this.dummy.matrix);
        zcInst.setMatrixAt(i, this.dummy.matrix);
        this.tempColor.setHex(zTints[zp.idx % zTints.length]);
        zcInst.setColorAt(i, this.tempColor);
      }
      zcInst.instanceColor.needsUpdate = true;
      this.scene.add(ztInst);
      this.scene.add(zcInst);
      this.zelkovaTrunkInsts.push(ztInst);
      this.zelkovaCanopyInsts.push(zcInst);
    }

    // 【樹種2】校庭サクラ・広葉中木 24本（A/B/C 各8本、新芽赤みオリーブ〜明るい若葉まで幅広い葉色個体差）
    this.cherryTrunkInsts = [];
    this.cherryCanopyInsts = [];
    var cPlacements = [[], [], []];
    for (i = 0; i < 24; i++) {
      var ca = 2.24 + (i / 24.0) * (Math.PI * 2.0 - 1.30);
      if (Math.abs(ca - 2.85) < 0.065) ca += 0.085;
      var cr = 68.6 + (i % 2) * 3.8;
      var cx = Math.cos(ca) * cr;
      var cz = Math.sin(ca) * cr;
      var cSc = 0.88 + seededHash(i * 43 + 2) * 0.34;
      cPlacements[i % 3].push({ x: cx, z: cz, sc: cSc, yaw: -ca + i * 1.1, idx: i });
      this._addStaticAO(cx, cz, 3.8 * cSc, 3.8 * cSc, 0, 0.012);
    }

    var cTints = [0x44782e, 0x356624, 0x548735, 0x5e752c, 0x2f5c20, 0x4c8032];
    for (v = 0; v < 3; v++) {
      var cv = buildCherryVariant(v);
      var cList = cPlacements[v];
      var ctInst = new THREE.InstancedMesh(cv.trunk, this.mats.MAT_CEDAR_WOOD_INST, cList.length);
      var ccInst = new THREE.InstancedMesh(cv.canopy, this.mats.MAT_TREE_FOLIAGE_INST, cList.length);
      ctInst.castShadow = true;
      ccInst.castShadow = true;
      ccInst.receiveShadow = true;
      for (i = 0; i < cList.length; i++) {
        var cp = cList[i];
        this.dummy.position.set(cp.x, 0, cp.z);
        this.dummy.rotation.set(0, cp.yaw, 0);
        this.dummy.scale.set(cp.sc, cp.sc, cp.sc);
        this.dummy.updateMatrix();
        ctInst.setMatrixAt(i, this.dummy.matrix);
        ccInst.setMatrixAt(i, this.dummy.matrix);
        this.tempColor.setHex(cTints[cp.idx % cTints.length]);
        ccInst.setColorAt(i, this.tempColor);
      }
      ccInst.instanceColor.needsUpdate = true;
      this.scene.add(ctInst);
      this.scene.add(ccInst);
      this.cherryTrunkInsts.push(ctInst);
      this.cherryCanopyInsts.push(ccInst);
    }

    // 【樹種3】針葉樹カイヅカイブキ／ヒマラヤスギ 14本（A:5本, B:5本, C:4本）
    this.coniferTrunkInsts = [];
    this.coniferCanopyInsts = [];
    var coniferAngles = [
      0.88, 0.95, 1.01, 1.73, 1.79, 2.18, 2.25,
      2.79, 2.91, 0.42, 3.85, 4.92, 5.55, 6.08
    ];
    var kPlacements = [[], [], []];
    for (i = 0; i < 14; i++) {
      var ka = coniferAngles[i];
      var kr = (i < 7) ? (76.2 + (i % 2) * 5.2) : (72.5 + (i % 3) * 3.0);
      var kx = Math.cos(ka) * kr;
      var kz = Math.sin(ka) * kr;
      var kSc = 0.90 + seededHash(i * 61 + 3) * 0.36;
      kPlacements[i % 3].push({ x: kx, z: kz, sc: kSc, yaw: i * 1.25, idx: i });
      this._addStaticAO(kx, kz, 2.9 * kSc, 2.9 * kSc, 0, 0.012);
    }

    var kTints = [0x1f4523, 0x285229, 0x1a3b1e, 0x2f5c2e];
    for (v = 0; v < 3; v++) {
      var kv = buildConiferVariant(v);
      var kList = kPlacements[v];
      var ktInst = new THREE.InstancedMesh(kv.trunk, this.mats.MAT_CEDAR_WOOD_INST, kList.length);
      var kcInst = new THREE.InstancedMesh(kv.canopy, this.mats.MAT_TREE_FOLIAGE_INST, kList.length);
      ktInst.castShadow = true;
      kcInst.castShadow = true;
      kcInst.receiveShadow = true;
      for (i = 0; i < kList.length; i++) {
        var kpObj = kList[i];
        this.dummy.position.set(kpObj.x, 0, kpObj.z);
        this.dummy.rotation.set(0, kpObj.yaw, 0);
        this.dummy.scale.set(kpObj.sc, kpObj.sc, kpObj.sc);
        this.dummy.updateMatrix();
        ktInst.setMatrixAt(i, this.dummy.matrix);
        kcInst.setMatrixAt(i, this.dummy.matrix);
        this.tempColor.setHex(kTints[kpObj.idx % kTints.length]);
        kcInst.setColorAt(i, this.tempColor);
      }
      kcInst.instanceColor.needsUpdate = true;
      this.scene.add(ktInst);
      this.scene.add(kcInst);
      this.coniferTrunkInsts.push(ktInst);
      this.coniferCanopyInsts.push(kcInst);
    }

    // 【低木生垣】ツツジ植え込み 36株
    var shrubGeo = mergeBufferGeometriesSimple(THREE, [
      createOrganicLeafLobe(THREE, 0.95, 0.48, 0.72, 0, 0.46, 0, 31.4, 0.48, 0.85, 2),
      createOrganicLeafLobe(THREE, 0.72, 0.42, 0.65, 0.55, 0.40, 0.08, 33.1, 0.48, 0.85, 2),
      createOrganicLeafLobe(THREE, 0.72, 0.42, 0.65, -0.55, 0.40, -0.06, 35.8, 0.48, 0.85, 2)
    ], true);
    this.hedgeInst = new THREE.InstancedMesh(shrubGeo, this.mats.MAT_TREE_FOLIAGE_INST, 36);
    this.hedgeInst.castShadow = true;
    this.hedgeInst.receiveShadow = true;

    var schoolYaw = -1.36 - Math.PI * 0.5;
    var scCx = Math.cos(1.36) * 80.0;
    var scCz = Math.sin(1.36) * 80.0;
    var fwdSx = -Math.cos(1.36), fwdSz = -Math.sin(1.36);
    var rightSx = -fwdSz, rightSz = fwdSx;

    for (i = 0; i < 36; i++) {
      var hx, hz, hYaw, hSc;
      if (i < 18) {
        var sideIdx = i < 9 ? (i - 8) : (i - 9);
        var along = (i < 9 ? -7.8 + sideIdx * 2.55 : 7.8 + sideIdx * 2.55);
        hx = scCx + fwdSx * 8.2 + rightSx * along;
        hz = scCz + fwdSz * 8.2 + rightSz * along;
        hYaw = schoolYaw;
        hSc = 0.92 + (i % 3) * 0.09;
      } else {
        var ha = 2.35 + ((i - 18) / 18.0) * 3.9;
        if (Math.abs(ha - 2.85) < 0.08) ha += 0.11;
        hx = Math.cos(ha) * 70.1;
        hz = Math.sin(ha) * 70.1;
        hYaw = -ha + Math.PI * 0.5;
        hSc = 0.85 + seededHash(i * 17) * 0.28;
      }
      this.dummy.position.set(hx, 0, hz);
      this.dummy.rotation.set(0, hYaw, 0);
      this.dummy.scale.set(hSc, hSc, hSc);
      this.dummy.updateMatrix();
      this.hedgeInst.setMatrixAt(i, this.dummy.matrix);
      this.tempColor.setHex(i % 3 === 0 ? 0x467a39 : (i % 3 === 1 ? 0x558a42 : 0x5e9246));
      this.hedgeInst.setColorAt(i, this.tempColor);
      this._addStaticAO(hx, hz, 2.3 * hSc, 1.45 * hSc, hYaw, 0.011);
    }
    this.hedgeInst.instanceColor.needsUpdate = true;
    this.scene.add(this.hedgeInst);
  };

  // ==================== 4層空間構成：前景フレーミング・中景遊具/設備・背景建築・遠景の構築 ====================

  World3D.prototype._buildSchoolCampusAndSurroundings = function () {
    var THREE = this.THREE;
    var R = this.M.TRACK_RADIUS;

    var startLineBox = createBeveledMatGeometry(THREE, 5.18, 0.15, 0.014, 0.02, 1, 3);
    applyBoxUV(THREE, startLineBox, 1.0);
    paintGeometryColor(THREE, startLineBox, 0xf5f3ed, 0);
    startLineBox.translate(R, 0.015, 0.0);

    var concreteGeos = [startLineBox];
    var windowGeos = [];
    var roofGeos = [];
    var brushedMetalGeos = [];
    var paintedSteelGeos = [];
    var netGeos = [];
    var woodPropGeos = [];
    var darkRecessGeos = [];
    var staticBlueMatGeos = [];

    var _unitBox = new THREE.BoxGeometry(1, 1, 1);
    function makeScaledBox(w, h, d) {
      var g = _unitBox.clone();
      g.scale(w, h, d);
      return g;
    }
    function pushBox(bucket, w, h, d, px, py, pz, rx, ry, rz, colorHex, shadeB, uvS) {
      var g = makeScaledBox(w, h, d);
      applyBoxUV(THREE, g, uvS || 0.35);
      if (colorHex !== null && colorHex !== undefined) {
        paintGeometryColor(THREE, g, colorHex, shadeB || 0);
      }
      transformGeo(THREE, g, px, py, pz, rx, ry, rz);
      bucket.push(g);
    }

    function pushCyl(bucket, rt, rb, h, segs, px, py, pz, rx, ry, rz, colorHex) {
      var g = new THREE.CylinderGeometry(rt, rb, h, segs || 12, 1, false);
      applyBoxUV(THREE, g, 0.6);
      if (colorHex !== null && colorHex !== undefined) {
        paintGeometryColor(THREE, g, colorHex, 0);
      }
      transformGeo(THREE, g, px, py, pz, rx, ry, rz);
      bucket.push(g);
    }

    function placeInFrame(cx, cz, yaw, g) {
      var mR = new THREE.Matrix4().makeRotationY(yaw);
      g.applyMatrix4(mR);
      g.translate(cx, 0, cz);
      return g;
    }

    function addFrameBox(bucket, cx, cz, yaw, w, h, d, lx, ly, lz, colorHex, shadeB, uvS) {
      var g = makeScaledBox(w, h, d);
      applyBoxUV(THREE, g, uvS || 0.32);
      if (colorHex !== null && colorHex !== undefined) {
        paintGeometryColor(THREE, g, colorHex, shadeB || 0);
      }
      g.translate(lx, ly, lz);
      placeInFrame(cx, cz, yaw, g);
      bucket.push(g);
    }

    var baseConeTemplate = createRoundedTrafficConeGeometry(THREE, 1.0);
    var miniConeTemplate = createRoundedTrafficConeGeometry(THREE, 0.82);

    // -------------------------------------------------------------------------
    // 【第1層：前景フレーミング（開始画面の左下・右下・上部天井を彩る運動会近景）】
    // -------------------------------------------------------------------------

    // 1-A. 左下前景 (s = +1.6m, l = +3.65m -> NDC ≈ (-0.79, -0.41))：石灰ライン引き手押し車 ＋ 石灰袋2袋 ＋ ミニコーン2個
    var lmWorld = this.M.MechanismSimulator.trackToWorld(1.6, 3.65, 0);
    var lmX = lmWorld.x, lmZ = lmWorld.z, lmYaw = lmWorld.heading + 0.42;
    this._addStaticAO(lmX, lmZ, 0.95, 1.05, lmYaw, 0.011);

    // 面取りホッパー本体＋石灰粉盛り面＋ゴムタイヤ車輪＋パイプ押し手
    var hopperBody = createBeveledMatGeometry(THREE, 0.32, 0.40, 0.34, 0.035, 1, 4);
    paintGeometryColor(THREE, hopperBody, 0x2563af, 0.78);
    hopperBody.translate(0, 0.13, 0);
    placeInFrame(lmX, lmZ, lmYaw, hopperBody);
    paintedSteelGeos.push(hopperBody);

    var limePowder = createOrganicLeafLobe(THREE, 0.13, 0.045, 0.16, 0, 0.46, 0, 4.2, 0.45, 0.12, 1);
    paintGeometryColor(THREE, limePowder, 0xf7f6f2, 0.92);
    placeInFrame(lmX, lmZ, lmYaw, limePowder);
    concreteGeos.push(limePowder);

    for (var ws = -1; ws <= 1; ws += 2) {
      var tireW = new THREE.TorusGeometry(0.115, 0.032, 10, 18);
      tireW.rotateY(Math.PI * 0.5);
      paintGeometryColor(THREE, tireW, 0x22272f, 0.7);
      tireW.translate(ws * 0.195, 0.145, 0.02);
      placeInFrame(lmX, lmZ, lmYaw, tireW);
      paintedSteelGeos.push(tireW);

      var hubW = createSmoothCapsuleGeometry(THREE, 0.085, 0.085, 0.03, 12, 2);
      hubW.rotateZ(Math.PI * 0.5);
      hubW.translate(ws * 0.195, 0.145, 0.02);
      placeInFrame(lmX, lmZ, lmYaw, hubW);
      brushedMetalGeos.push(hubW);
    }
    var hBarL = createSegmentBetween(THREE, -0.13, 0.38, -0.15, -0.13, 0.86, -0.54, 0.017, 0.017, 8, true);
    var hBarR = createSegmentBetween(THREE, 0.13, 0.38, -0.15, 0.13, 0.86, -0.54, 0.017, 0.017, 8, true);
    var hGrip = createSegmentBetween(THREE, -0.14, 0.86, -0.54, 0.14, 0.86, -0.54, 0.019, 0.019, 8, true);
    var hStand = createSegmentBetween(THREE, 0, 0.14, -0.16, 0, 0.01, -0.26, 0.015, 0.015, 8, true);
    var hCart = mergeBufferGeometriesSimple(THREE, [hBarL, hBarR, hGrip, hStand]);
    placeInFrame(lmX, lmZ, lmYaw, hCart);
    brushedMetalGeos.push(hCart);

    // 脇に置かれた白い石灰袋2袋（ぷっくりした枕型袋）＋ミニカラーコーン2個
    for (var sbI = 0; sbI < 2; sbI++) {
      var sack = createBeveledMatGeometry(THREE, 0.44, 0.30, 0.13, 0.075, 2, 5);
      paintGeometryColor(THREE, sack, sbI === 0 ? 0xf5f3ec : 0xebe7dc, 0.82);
      transformGeo(THREE, sack, -0.46 + sbI * 0.06, sbI * 0.115, 0.18 - sbI * 0.04, 0, 0.3 + sbI * 0.45, sbI * 0.06);
      placeInFrame(lmX, lmZ, lmYaw, sack);
      concreteGeos.push(sack);
    }
    var fgConeCols = [0xd93829, 0xeab308];
    for (var fcI = 0; fcI < 2; fcI++) {
      var fgCone = miniConeTemplate.clone();
      paintGeometryColor(THREE, fgCone, fgConeCols[fcI], 0.84);
      fgCone.translate(0.42 + fcI * 0.26, 0, 0.24 - fcI * 0.22);
      placeInFrame(lmX, lmZ, lmYaw, fgCone);
      paintedSteelGeos.push(fgCone);
    }

    // 1-B. 右前景 (s = +3.2m, l = -3.65m -> NDC ≈ (+0.36, -0.14))：竹編み玉入れカゴ（紅白玉山盛り）＋予備の二つ折り青体操マット2枚重ね
    var rfWorld = this.M.MechanismSimulator.trackToWorld(3.2, -3.65, 0);
    var rfX = rfWorld.x, rfZ = rfWorld.z, rfYaw = rfWorld.heading - 0.32;
    this._addStaticAO(rfX, rfZ, 1.95, 1.55, rfYaw, 0.011);

    // 予備の二つ折り青体操マット 2枚重ね（MAT_GYM_MAT_STATIC で InstancedMesh と競合ゼロ）
    for (var sm = 0; sm < 2; sm++) {
      var fMat = createBeveledMatGeometry(THREE, 1.18, 0.96, 0.15, 0.14, 2, 6);
      transformGeo(THREE, fMat, -0.34 + sm * 0.04, sm * 0.152, -0.18 + sm * 0.03, 0, sm * 0.09, 0);
      placeInFrame(rfX, rfZ, rfYaw, fMat);
      staticBlueMatGeos.push(fMat);
    }

    // 竹編み玉入れカゴ（ラッパ型編みカゴ＋縁輪）＋山盛りの紅白玉18個
    var basketProfile = [
      [0.01, 0.01],
      [0.21, 0.015],
      [0.25, 0.18],
      [0.31, 0.38],
      [0.33, 0.43],
      [0.29, 0.43],
      [0.23, 0.18],
      [0.19, 0.04],
      [0.01, 0.04]
    ];
    var bambooBasket = new THREE.LatheGeometry(basketProfile.map(function (p) { return new THREE.Vector2(p[0], p[1]); }), 18);
    applyBoxUV(THREE, bambooBasket, 2.2);
    paintGeometryColor(THREE, bambooBasket, 0xc89d5c, 0.72);
    bambooBasket.translate(0.54, 0, 0.32);
    placeInFrame(rfX, rfZ, rfYaw, bambooBasket);
    woodPropGeos.push(bambooBasket);

    var basketRim = new THREE.TorusGeometry(0.315, 0.024, 8, 20);
    basketRim.rotateX(Math.PI * 0.5);
    applyBoxUV(THREE, basketRim, 2.5);
    paintGeometryColor(THREE, basketRim, 0xb88b4a, 0.85);
    basketRim.translate(0.54, 0.43, 0.32);
    placeInFrame(rfX, rfZ, rfYaw, basketRim);
    woodPropGeos.push(basketRim);

    // カゴの中に山盛り＋芝生に2個こぼれた運動会の紅白玉（計18個）
    for (var tb = 0; tb < 18; tb++) {
      var ball = getCachedIco(THREE, 1);
      var bRad = 0.064;
      ball.scale(bRad, bRad * 0.90, bRad);
      var bxL, byL, bzL;
      if (tb < 16) {
        var layer = tb < 9 ? 0 : (tb < 14 ? 1 : 2);
        var ringIdx = layer === 0 ? tb : (layer === 1 ? tb - 9 : tb - 14);
        var ringCnt = layer === 0 ? 9 : (layer === 1 ? 5 : 2);
        var ba = (ringIdx / ringCnt) * Math.PI * 2.0 + layer * 0.7;
        var br = layer === 0 ? 0.19 : (layer === 1 ? 0.11 : 0.04);
        bxL = 0.54 + Math.cos(ba) * br;
        bzL = 0.32 + Math.sin(ba) * br;
        byL = 0.36 + layer * 0.072;
      } else {
        // カゴ脇の芝にコロンとこぼれた紅白玉2個
        bxL = 0.88 + (tb - 16) * 0.13;
        bzL = 0.52 - (tb - 16) * 0.16;
        byL = 0.056;
      }
      paintGeometryColor(THREE, ball, (tb % 2 === 0) ? 0xd93025 : 0xf6f4ee, 0.82);
      ball.translate(bxL, byL, bzL);
      placeInFrame(rfX, rfZ, rfYaw, ball);
      paintedSteelGeos.push(ball);
    }

    // 1-C. 上部前景〜中景オーバーヘッド：運動会の色無地三角ガーランドロープ 2条（計36枚の無地カラフル三角小旗、文字・国旗記号ゼロ）
    var pOut1 = this.M.MechanismSimulator.trackToWorld(1.2, 6.8, 0);
    var pOut2 = this.M.MechanismSimulator.trackToWorld(8.6, 6.8, 0);
    var garlandSpans = [
      { x0: pOut1.x, y0: 6.15, z0: pOut1.z, x1: 32.6, y1: 6.05, z1: 5.0, sag: 1.06, flags: 18 },
      { x0: pOut2.x, y0: 6.25, z0: pOut2.z, x1: 28.5, y1: 6.35, z1: 17.5, sag: 1.10, flags: 18 }
    ];

    // 外周・内周のガーランド支持スリムポール3本（掲揚塔アンカー以外の独立支柱）
    var garlandPoles = [
      [pOut1.x, pOut1.z, 6.25],
      [pOut2.x, pOut2.z, 6.35],
      [32.6, 5.0, 6.15]
    ];
    for (var gpi = 0; gpi < garlandPoles.length; gpi++) {
      var gpItem = garlandPoles[gpi];
      var gPole = new THREE.CylinderGeometry(0.030, 0.052, gpItem[2], 10);
      applyBoxUV(THREE, gPole, 0.8);
      gPole.translate(gpItem[0], gpItem[2] * 0.5, gpItem[1]);
      brushedMetalGeos.push(gPole);
      var gBall = new THREE.SphereGeometry(0.068, 10, 8);
      paintGeometryColor(THREE, gBall, 0xeab308, 0.82);
      gBall.translate(gpItem[0], gpItem[2] + 0.05, gpItem[1]);
      paintedSteelGeos.push(gBall);
      this._addStaticAO(gpItem[0], gpItem[1], 0.55, 0.55, 0, 0.011);
    }

    var garlandFlagGeos = [];
    var gVertCursor = 0;
    for (var gsI = 0; gsI < garlandSpans.length; gsI++) {
      var spn = garlandSpans[gsI];
      // カテナリー白ロープ (14分割)
      var ropeSegs = 14;
      for (var rs = 0; rs < ropeSegs; rs++) {
        var rt0 = rs / ropeSegs;
        var rt1 = (rs + 1) / ropeSegs;
        var rx0 = spn.x0 + (spn.x1 - spn.x0) * rt0;
        var rz0 = spn.z0 + (spn.z1 - spn.z0) * rt0;
        var ry0 = spn.y0 + (spn.y1 - spn.y0) * rt0 - Math.sin(rt0 * Math.PI) * spn.sag;
        var rx1 = spn.x0 + (spn.x1 - spn.x0) * rt1;
        var rz1 = spn.z0 + (spn.z1 - spn.z0) * rt1;
        var ry1 = spn.y0 + (spn.y1 - spn.y0) * rt1 - Math.sin(rt1 * Math.PI) * spn.sag;
        var rSeg = createSegmentBetween(THREE, rx0, ry0, rz0, rx1, ry1, rz1, 0.011, 0.011, 6, false);
        paintGeometryColor(THREE, rSeg, 0xf7f5ee, 0);
        paintedSteelGeos.push(rSeg);
      }

      var ropeYaw = Math.atan2(spn.x1 - spn.x0, spn.z1 - spn.z0);
      var cosRY = Math.cos(ropeYaw), sinRY = Math.sin(ropeYaw);

      for (var gf = 0; gf < spn.flags; gf++) {
        var ft = (gf + 0.8) / (spn.flags + 0.6);
        var ancX = spn.x0 + (spn.x1 - spn.x0) * ft;
        var ancZ = spn.z0 + (spn.z1 - spn.z0) * ft;
        var ancY = spn.y0 + (spn.y1 - spn.y0) * ft - Math.sin(ft * Math.PI) * spn.sag;

        // 無地カラフル二等辺三角旗（幅0.42m × 垂下長0.54m、片面インデックス＋DoubleSideで表裏正常法線）
        var triG = new THREE.BufferGeometry();
        var hwF = 0.21, dropF = 0.54;
        var localPos = new Float32Array([
          0, 0, -hwF,
          0, 0, hwF,
          0, -dropF * 0.5, -hwF * 0.5,
          0, -dropF * 0.5, hwF * 0.5,
          0, -dropF, 0
        ]);
        triG.setAttribute('position', new THREE.BufferAttribute(localPos.slice(), 3));
        triG.setAttribute('uv', new THREE.Float32BufferAttribute([
          0, 1, 1, 1, 0.25, 0.5, 0.75, 0.5, 0.5, 0
        ], 2));
        triG.setIndex([0, 2, 1, 1, 2, 3, 2, 4, 3]);
        triG.computeVertexNormals();
        var vividFlags = [0x9e1111, 0x0c3480, 0xc26e00, 0x115928, 0x9c1946, 0xa83208, 0x084f63, 0x322580];
        paintGeometryColor(THREE, triG, vividFlags[(gf + gsI * 3) % vividFlags.length], 0.88);

        transformGeo(THREE, triG, ancX, ancY, ancZ, 0, ropeYaw, 0);
        this.garlandAnimMeta.push({
          startVert: gVertCursor,
          count: 5,
          baseLocal: localPos,
          ox: ancX,
          oy: ancY,
          oz: ancZ,
          cosY: cosRY,
          sinY: sinRY,
          phase: gf * 0.65 + gsI * 1.9
        });
        gVertCursor += 5;
        garlandFlagGeos.push(triG);
      }
    }
    var garlandMergedGeo = mergeBufferGeometriesSimple(THREE, garlandFlagGeos, true);
    var garlandMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      map: this.tex.wovenFabric.map,
      normalMap: this.tex.wovenFabric.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.92,
      envMapIntensity: 0.54,
      side: THREE.DoubleSide
    });
        this.garlandMergedMesh = new THREE.Mesh(garlandMergedGeo, garlandMat);
    this.garlandMergedMesh.castShadow = false;
    this.scene.add(this.garlandMergedMesh);

    // -------------------------------------------------------------------------
    // 【第2層：中景の重なり（右インフィールド r<=21.5m ＆ 左外周 theta=0.42〜1.02 ＆ 周回後半遊具）】
    // -------------------------------------------------------------------------

    // 2-A1. 右中景：朝礼台 (位置 x:15.5, z:13.5, r=20.55m -> 開始画面 NDC x ≈ +0.58、スタート方向向き)
    var pCx = 30.6, pCz = 13.8, pYaw = Math.atan2(42.0 - pCx, 4.0 - pCz);
    this._addStaticAO(pCx, pCz, 4.1, 3.3, pYaw, 0.012);
    addFrameBox(brushedMetalGeos, pCx, pCz, pYaw, 3.52, 0.06, 2.32, 0, 0.93, 0, null, 0, 1.4);
    addFrameBox(paintedSteelGeos, pCx, pCz, pYaw, 3.62, 0.12, 2.42, 0, 0.88, 0, 0xf2f4f7);
    var legXs = [-1.68, 0.0, 1.68];
    var legZs = [-1.08, 1.08];
    var lxIdx, lzIdx;
    for (lxIdx = 0; lxIdx < 3; lxIdx++) {
      for (lzIdx = 0; lzIdx < 2; lzIdx++) {
        addFrameBox(paintedSteelGeos, pCx, pCz, pYaw, 0.09, 0.86, 0.09, legXs[lxIdx], 0.43, legZs[lzIdx], 0xe8edf2);
      }
    }
    addFrameBox(paintedSteelGeos, pCx, pCz, pYaw, 3.46, 0.06, 0.06, 0, 0.24, 1.08, 0xdde3ea);
    addFrameBox(paintedSteelGeos, pCx, pCz, pYaw, 3.46, 0.06, 0.06, 0, 0.24, -1.08, 0xdde3ea);
    for (var stp = 0; stp < 3; stp++) {
      var stH = 0.24 * (stp + 1);
      var stZ = -1.24 - (2 - stp) * 0.32;
      addFrameBox(brushedMetalGeos, pCx, pCz, pYaw, 1.45, 0.05, 0.30, 0, stH, stZ, null, 0, 1.2);
      addFrameBox(paintedSteelGeos, pCx, pCz, pYaw, 1.50, stH - 0.02, 0.28, 0, (stH - 0.02) * 0.5, stZ, 0xe4e9ef);
    }
    var sidesP = [-1.74, 1.74];
    for (var sp = 0; sp < 2; sp++) {
      var sxP = sidesP[sp];
      var rP1 = createSegmentBetween(THREE, sxP, 0.95, -1.08, sxP, 1.54, -1.08, 0.028, 0.028, 8, true);
      var rP2 = createSegmentBetween(THREE, sxP, 0.95, 0.85, sxP, 1.54, 0.85, 0.028, 0.028, 8, true);
      var rTopP = createSegmentBetween(THREE, sxP, 1.54, -1.08, sxP, 1.54, 0.85, 0.028, 0.028, 8, true);
      var rMidP = createSegmentBetween(THREE, sxP, 1.25, -1.08, sxP, 1.25, 0.85, 0.022, 0.022, 8, true);
      var railMerged = mergeBufferGeometriesSimple(THREE, [rP1, rP2, rTopP, rMidP]);
      paintGeometryColor(THREE, railMerged, 0xf2f5f8, 0);
      placeInFrame(pCx, pCz, pYaw, railMerged);
      paintedSteelGeos.push(railMerged);
    }

    // 2-A2. 右中景：掲揚塔（ポール3本組：位置 x:12.0, z:17.5, r=21.22m -> 青空と体育館手前で3色無地旗がはためく構図）
    var fCx = 28.5, fCz = 17.5, fYaw = pYaw;
    this._addStaticAO(fCx, fCz, 3.2, 1.35, fYaw, 0.012);
    addFrameBox(concreteGeos, fCx, fCz, fYaw, 2.8, 0.45, 0.9, 0, 0.225, 0, 0xd8d3c8, 0.78);
    addFrameBox(concreteGeos, fCx, fCz, fYaw, 2.96, 0.08, 1.06, 0, 0.04, 0, 0xc7c1b5, 0.82);

    var poleHeights = [9.5, 11.2, 9.5];
    var poleOffsets = [-0.92, 0.0, 0.92];
    var flagColors = [0x0c3480, 0xa3120c, 0xc26e00];
    for (var fpIdx = 0; fpIdx < 3; fpIdx++) {
      var ph = poleHeights[fpIdx];
      var po = poleOffsets[fpIdx];
      var poleG = new THREE.CylinderGeometry(0.032, 0.068, ph, 12, 1, false);
      applyBoxUV(THREE, poleG, 0.8);
      poleG.translate(po, 0.45 + ph * 0.5, 0);
      placeInFrame(fCx, fCz, fYaw, poleG);
      brushedMetalGeos.push(poleG);

      var finial = new THREE.SphereGeometry(0.085, 12, 10);
      paintGeometryColor(THREE, finial, 0xeab308, 0.8);
      finial.translate(po, 0.45 + ph + 0.06, 0);
      placeInFrame(fCx, fCz, fYaw, finial);
      paintedSteelGeos.push(finial);

      var flagGeo = new THREE.PlaneGeometry(1.36, 0.88, 8, 3);
      flagGeo.translate(0.70, 0, 0);
      paintGeometryColor(THREE, flagGeo, flagColors[fpIdx], 0);
      this.flagMeshes.push({
        geo: flagGeo,
        poleLocalX: po,
        poleY: 0.45 + ph - 0.58,
        phase: fpIdx * 1.4
      });
    }
    var flagSubGeos = [];
    this.flagAnimMeta = [];
    var fVertCursor = 0;
    for (var fmI = 0; fmI < this.flagMeshes.length; fmI++) {
      var fItem = this.flagMeshes[fmI];
      var fg = fItem.geo;
      var localOrigin = new THREE.Vector3(fItem.poleLocalX, fItem.poleY, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), fYaw);
      var flagYaw = fYaw + 0.42;
      var baseLocal = fg.attributes.position.array.slice();
      transformGeo(THREE, fg, fCx + localOrigin.x, localOrigin.y, fCz + localOrigin.z, 0, flagYaw, 0);
      this.flagAnimMeta.push({
        startVert: fVertCursor,
        count: fg.attributes.position.count,
        baseLocal: baseLocal,
        ox: fCx + localOrigin.x,
        oy: localOrigin.y,
        oz: fCz + localOrigin.z,
        cosY: Math.cos(flagYaw),
        sinY: Math.sin(flagYaw),
        phase: fItem.phase
      });
      fVertCursor += fg.attributes.position.count;
      flagSubGeos.push(fg);
    }
    var flagsMergedGeo = mergeBufferGeometriesSimple(THREE, flagSubGeos, true);
    var flagsMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      map: this.tex.wovenFabric.map,
      normalMap: this.tex.wovenFabric.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.88,
      envMapIntensity: 0.54,
      side: THREE.DoubleSide
    });
        this.flagsMergedMesh = new THREE.Mesh(flagsMergedGeo, flagsMat);
    this.flagsMergedMesh.castShadow = false;
    this.scene.add(this.flagsMergedMesh);

    // 2-A3. 右中景シンボル大ケヤキ(18.0, 7.5)を囲む丸太ベンチ4基 ＋ 副シンボル大樹(-12.0, -14.0)の丸太ベンチ2基 ＋ 紅白玉入れスタンド2基
    var benchClusters = [
      { cx: 31.8, cz: 8.2, count: 4, rad: 2.55 },
      { cx: -12.0, cz: -14.0, count: 2, rad: 3.1 }
    ];
    for (var bcI = 0; bcI < benchClusters.length; bcI++) {
      var bCl = benchClusters[bcI];
      for (var bn = 0; bn < bCl.count; bn++) {
        var bAng = (bn / bCl.count) * Math.PI * 2.0 + 0.38;
        var bx = bCl.cx + Math.cos(bAng) * bCl.rad;
        var bz = bCl.cz + Math.sin(bAng) * bCl.rad;
        var bYaw = -bAng + Math.PI * 0.5;
        this._addStaticAO(bx, bz, 1.85, 0.68, bYaw, 0.011);

        for (var pl = 0; pl < 2; pl++) {
          var seatPlank = createBeveledMatGeometry(THREE, 1.65, 0.20, 0.068, 0.025, 1, 3);
          applyBoxUV(THREE, seatPlank, 1.2);
          paintGeometryColor(THREE, seatPlank, 0xffffff, 0.85);
          seatPlank.translate(0, 0.40, (pl - 0.5) * 0.23);
          placeInFrame(bx, bz, bYaw, seatPlank);
          woodPropGeos.push(seatPlank);
        }
        addFrameBox(paintedSteelGeos, bx, bz, bYaw, 0.08, 0.40, 0.42, -0.62, 0.20, 0, 0x3f4a56);
        addFrameBox(paintedSteelGeos, bx, bz, bYaw, 0.08, 0.40, 0.42, 0.62, 0.20, 0, 0x3f4a56);
      }
    }

    // 開始画面の右中景に見える紅白玉入れカゴスタンド 2基 (14.2, 4.8 と 15.8, 2.8 -> r ≈ 15〜16m)
    var tamaPos = [[32.6, 10.8, 0xa81610], [32.1, 12.0, 0xf2f4f7]];
    for (var tm = 0; tm < 2; tm++) {
      var tx = tamaPos[tm][0], tz = tamaPos[tm][1], tCol = tamaPos[tm][2];
      this._addStaticAO(tx, tz, 1.15, 1.15, 0, 0.011);
      pushCyl(paintedSteelGeos, 0.030, 0.038, 2.55, 10, tx, 1.275, tz, 0, 0, 0, 0xf0f3f6);
      for (var tl = 0; tl < 3; tl++) {
        var tla = (tl / 3) * Math.PI * 2.0;
        var legT = createSegmentBetween(THREE, tx, 0.28, tz, tx + Math.cos(tla) * 0.48, 0.02, tz + Math.sin(tla) * 0.48, 0.024, 0.022, 8, true);
        paintGeometryColor(THREE, legT, 0xe2e7ec, 0);
        paintedSteelGeos.push(legT);
      }
      var hoop = new THREE.TorusGeometry(0.32, 0.026, 8, 18);
      hoop.rotateX(Math.PI * 0.5);
      paintGeometryColor(THREE, hoop, tCol, 0);
      hoop.translate(tx, 2.56, tz);
      paintedSteelGeos.push(hoop);

      var basket = new THREE.CylinderGeometry(0.31, 0.20, 0.42, 14, 1, true);
      paintGeometryColor(THREE, basket, tCol === 0xc93b2b ? 0xf5c2bc : 0xf7f8fa, 0);
      basket.translate(tx, 2.34, tz);
      netGeos.push(basket);
    }

    // トラック脇の角丸台座＆ドーム先端ミニカラーコーン 24個
    var coneColors = [0xd93829, 0xeab308, 0x2563eb];
    for (var cn = 0; cn < 24; cn++) {
      var cAng = (cn / 24) * Math.PI * 2.0 + 0.08;
      var cRad = (cn % 2 === 0) ? 38.42 : 45.58;
      var cnx = Math.cos(cAng) * cRad;
      var cnz = Math.sin(cAng) * cRad;
      var coneG = baseConeTemplate.clone();
      paintGeometryColor(THREE, coneG, coneColors[cn % 3], 0.84);
      transformGeo(THREE, coneG, cnx, 0, cnz, 0, -cAng, 0);
      paintedSteelGeos.push(coneG);
      this._addStaticAO(cnx, cnz, 0.38, 0.38, -cAng, 0.010);
    }

    // -------------------------------------------------------------------------
    // 【2-B：外周中景遊具群（開始画面左〜中央奥ゾーン theta=0.45/0.68/0.92 ＋ 周回後半ゾーン theta=3.85/4.25/4.64/5.06）】
    // -------------------------------------------------------------------------

    // C1. サッカーゴール 2基 (開始画面左奥 theta = 0.92 rad, r = 56.5m [NDC x ≈ -0.33] ＆ 反対側 theta = 3.85 rad, r = 56.5m)
    var goalThetas = [0.92, 3.85];
    for (var gi = 0; gi < 2; gi++) {
      var gt = goalThetas[gi];
      var gx = Math.cos(gt) * 56.5;
      var gz = Math.sin(gt) * 56.5;
      var gYaw = Math.atan2(-gx, -gz);
      this._addStaticAO(gx, gz, 5.5, 2.0, gYaw, 0.012);

      var gw = 2.50, gh = 2.15, gd = 1.55;
      var pL = createSegmentBetween(THREE, -gw, 0, 0, -gw, gh, 0, 0.055, 0.055, 12, true);
      var pR = createSegmentBetween(THREE, gw, 0, 0, gw, gh, 0, 0.055, 0.055, 12, true);
      var pCross = createSegmentBetween(THREE, -gw, gh, 0, gw, gh, 0, 0.055, 0.055, 12, true);
      var bL = createSegmentBetween(THREE, -gw, 0.04, 0, -gw, 0.04, -gd, 0.042, 0.042, 10, true);
      var bR = createSegmentBetween(THREE, gw, 0.04, 0, gw, 0.04, -gd, 0.042, 0.042, 10, true);
      var bBack = createSegmentBetween(THREE, -gw, 0.04, -gd, gw, 0.04, -gd, 0.042, 0.042, 10, true);
      var sL = createSegmentBetween(THREE, -gw, gh, 0, -gw, 0.04, -gd, 0.036, 0.036, 10, true);
      var sR = createSegmentBetween(THREE, gw, gh, 0, gw, 0.04, -gd, 0.036, 0.036, 10, true);
      var goalFrame = mergeBufferGeometriesSimple(THREE, [pL, pR, pCross, bL, bR, bBack, sL, sR]);
      paintGeometryColor(THREE, goalFrame, 0xf4f6f8, 0);
      placeInFrame(gx, gz, gYaw, goalFrame);
      paintedSteelGeos.push(goalFrame);

      var backNetLen = Math.hypot(gh, gd);
      var backNet = new THREE.PlaneGeometry(gw * 2.0, backNetLen);
      var bnUv = backNet.attributes.uv;
      for (var bu = 0; bu < bnUv.count; bu++) {
        bnUv.setXY(bu, bnUv.getX(bu) * 14.0, bnUv.getY(bu) * 7.0);
      }
      paintGeometryColor(THREE, backNet, 0xf2f5f8, 0);
      transformGeo(THREE, backNet, 0, gh * 0.5, -gd * 0.5, -Math.atan2(gd, gh), 0, 0);
      placeInFrame(gx, gz, gYaw, backNet);
      netGeos.push(backNet);

      for (var gs = -1; gs <= 1; gs += 2) {
        var triNet = new THREE.BufferGeometry();
        triNet.setAttribute('position', new THREE.Float32BufferAttribute([
          gs * gw, 0.04, 0,
          gs * gw, gh, 0,
          gs * gw, 0.04, -gd
        ], 3));
        triNet.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 6, 5, 0], 2));
        // 【2-A.3修正】片面インデックス [0, 1, 2] のみにしてゼロ法線バグを解消（MAT_NET_MESH は DoubleSide）
        triNet.setIndex([0, 1, 2]);
        triNet.computeVertexNormals();
        paintGeometryColor(THREE, triNet, 0xeef2f6, 0);
        placeInFrame(gx, gz, gYaw, triNet);
        netGeos.push(triNet);
      }
    }

    // C2. 3連高低鉄棒 × 2セット (開始画面左中景 theta = 0.45 rad, r = 52.0m [NDC x ≈ -0.82] ＆ 周回後半 theta = 4.25 rad, r = 54.5m)
    var barConfigs = [[0.45, 52.0], [4.25, 54.5]];
    var barHeights = [1.42, 1.16, 0.92];
    for (var bi = 0; bi < barConfigs.length; bi++) {
      var bt = barConfigs[bi][0];
      var bRad = barConfigs[bi][1];
      var hbx = Math.cos(bt) * bRad;
      var hbz = Math.sin(bt) * bRad;
      var hbYaw = -bt + 0.12;
      this._addStaticAO(hbx, hbz, 4.9, 1.6, hbYaw, 0.011);

      var sandMat = createBeveledMatGeometry(THREE, 4.55, 1.40, 0.036, 0.14, 1, 4);
      paintGeometryColor(THREE, sandMat, 0xd8c29e, 0.9);
      placeInFrame(hbx, hbz, hbYaw, sandMat);
      concreteGeos.push(sandMat);

      for (var bp = 0; bp < 4; bp++) {
        var pxB = (bp - 1.5) * 1.32;
        var postH = bp <= 1 ? 1.50 : (bp === 2 ? 1.24 : 1.00);
        var pGeo = createSmoothCapsuleGeometry(THREE, 0.045, 0.048, postH, 10, 3);
        paintGeometryColor(THREE, pGeo, bp % 2 === 0 ? 0x2574b8 : 0x3da5d9, 0);
        pGeo.translate(pxB, postH * 0.5, 0);
        placeInFrame(hbx, hbz, hbYaw, pGeo);
        paintedSteelGeos.push(pGeo);

        if (bp < 3) {
          var sBar = new THREE.CylinderGeometry(0.021, 0.021, 1.32, 10);
          sBar.rotateZ(Math.PI * 0.5);
          sBar.translate(pxB + 0.66, barHeights[bp], 0);
          placeInFrame(hbx, hbz, hbYaw, sBar);
          brushedMetalGeos.push(sBar);
        }
      }
    }

    // C3. 4色塗装スチール格子ジャングルジム（ピラミッド段差）× 2基 (開始画面左奥 theta = 0.68 rad, r = 55.0m [NDC x ≈ -0.60] ＆ 後半 theta = 4.64 rad, r = 58.0m)
    var jgColors = [0xd93829, 0xeab308, 0x2563eb, 0x2b8a4b];
    var jgTemplateParts = [];
    var ix, iy, iz;
    for (ix = 0; ix <= 4; ix++) {
      for (iz = 0; iz <= 4; iz++) {
        var isOuter = (ix === 0 || ix === 4) && (iz === 0 || iz === 4);
        var maxTier = isOuter ? 3 : 4;
        var vH = maxTier * 0.675;
        var vp = new THREE.CylinderGeometry(0.023, 0.023, vH, 7);
        paintGeometryColor(THREE, vp, jgColors[(ix + iz) % 4], 0);
        vp.translate((ix - 2) * 0.75, vH * 0.5, (iz - 2) * 0.75);
        jgTemplateParts.push(vp);
      }
    }
    for (iy = 1; iy <= 4; iy++) {
      var hy = iy * 0.675;
      var colH = jgColors[(iy - 1) % 4];
      var minI = (iy === 4) ? 1 : 0;
      var maxI = (iy === 4) ? 3 : 4;
      var barSpan = (maxI - minI) * 0.75;
      for (iz = minI; iz <= maxI; iz++) {
        var bxG = new THREE.CylinderGeometry(0.021, 0.021, barSpan, 7);
        bxG.rotateZ(Math.PI * 0.5);
        paintGeometryColor(THREE, bxG, colH, 0);
        bxG.translate(0, hy, (iz - 2) * 0.75);
        jgTemplateParts.push(bxG);

        var bzG = new THREE.CylinderGeometry(0.021, 0.021, barSpan, 7);
        bzG.rotateX(Math.PI * 0.5);
        paintGeometryColor(THREE, bzG, jgColors[(iy + iz) % 4], 0);
        bzG.translate((iz - 2) * 0.75, hy, 0);
        jgTemplateParts.push(bzG);
      }
    }
    var jgTemplate = mergeBufferGeometriesSimple(THREE, jgTemplateParts);
    var jgConfigs = [[0.68, 55.0], [4.64, 58.0]];
    for (var jgi = 0; jgi < jgConfigs.length; jgi++) {
      var jgTheta = jgConfigs[jgi][0];
      var jgRad = jgConfigs[jgi][1];
      var jgX = Math.cos(jgTheta) * jgRad;
      var jgZ = Math.sin(jgTheta) * jgRad;
      var jgYaw = -jgTheta + 0.25;
      this._addStaticAO(jgX, jgZ, 3.7, 3.7, jgYaw, 0.012);
      var jgClone = jgTemplate.clone();
      placeInFrame(jgX, jgZ, jgYaw, jgClone);
      paintedSteelGeos.push(jgClone);
    }

    // 開始画面左奥ジャングルジム脇の古タイヤ跳び列 8個 (theta = 0.75〜0.86 rad, r = 53.8m) ＋ 周回後半砂場脇 10個
    var tireColors = [0xc93b2b, 0xd99414, 0x255fa8];
    var tireRuns = [
      { startTheta: 0.745, step: 0.0145, count: 8, rad: 53.6 },
      { startTheta: 5.19, step: 0.017, count: 10, rad: 55.6 }
    ];
    for (var trI = 0; trI < tireRuns.length; trI++) {
      var trun = tireRuns[trI];
      for (var ti = 0; ti < trun.count; ti++) {
        var tTheta = trun.startTheta + ti * trun.step;
        var txT = Math.cos(tTheta) * trun.rad;
        var tzT = Math.sin(tTheta) * trun.rad;
        var tYaw = -tTheta + Math.PI * 0.5;
        var tire = new THREE.TorusGeometry(0.38, 0.13, 12, 20, Math.PI * 1.12);
        paintGeometryColor(THREE, tire, tireColors[ti % 3], 0.42);
        transformGeo(THREE, tire, 0, -0.02, 0, 0, 0, -0.06 * Math.PI);
        placeInFrame(txT, tzT, tYaw, tire);
        paintedSteelGeos.push(tire);

        var tireShadowHole = new THREE.BoxGeometry(0.16, 0.22, 0.48);
        transformGeo(THREE, tireShadowHole, 0, 0.09, 0, 0, Math.PI * 0.5, 0);
        placeInFrame(txT, tzT, tYaw, tireShadowHole);
        darkRecessGeos.push(tireShadowHole);
        this._addStaticAO(txT, tzT, 1.05, 0.48, tYaw, 0.010);
      }
    }

    // アーチ型雲梯 (theta = 4.78 rad, r = 58.0m) ＆ 砂場 (theta = 5.06 rad, r = 56.0m)
    var unTheta = 4.78;
    var unX = Math.cos(unTheta) * 58.0;
    var unZ = Math.sin(unTheta) * 58.0;
    var unYaw = -unTheta;
    this._addStaticAO(unX, unZ, 4.6, 1.3, unYaw, 0.012);
    var unParts = [];
    var sideZs = [-0.38, 0.38];
    for (var uz = 0; uz < 2; uz++) {
      var szU = sideZs[uz];
      unParts.push(createSegmentBetween(THREE, -2.1, 0, szU, -1.55, 1.85, szU, 0.036, 0.036, 9, true));
      unParts.push(createSegmentBetween(THREE, 2.1, 0, szU, 1.55, 1.85, szU, 0.036, 0.036, 9, true));
      var prevAx = -1.55, prevAy = 1.85;
      for (var as = 1; as <= 6; as++) {
        var at = as / 6.0;
        var curAx = -1.55 + at * 3.10;
        var curAy = 1.85 + Math.sin(at * Math.PI) * 0.28;
        unParts.push(createSegmentBetween(THREE, prevAx, prevAy, szU, curAx, curAy, szU, 0.034, 0.034, 9, true));
        prevAx = curAx;
        prevAy = curAy;
      }
    }
    for (var rg = 0; rg < 11; rg++) {
      var rt = rg / 10.0;
      var rxU = -1.50 + rt * 3.00;
      var ryU = 1.85 + Math.sin(rt * Math.PI) * 0.28;
      var rung = createSegmentBetween(THREE, rxU, ryU, -0.38, rxU, ryU, 0.38, 0.022, 0.022, 8, true);
      placeInFrame(unX, unZ, unYaw, rung);
      brushedMetalGeos.push(rung);
    }
    var unMerged = mergeBufferGeometriesSimple(THREE, unParts);
    paintGeometryColor(THREE, unMerged, 0x2b85c7, 0);
    placeInFrame(unX, unZ, unYaw, unMerged);
    paintedSteelGeos.push(unMerged);

    var sbTheta = 5.06;
    var sbX = Math.cos(sbTheta) * 56.0;
    var sbZ = Math.sin(sbTheta) * 56.0;
    var sbYaw = -sbTheta;
    this._addStaticAO(sbX, sbZ, 6.5, 4.3, sbYaw, 0.011);
    addFrameBox(concreteGeos, sbX, sbZ, sbYaw, 6.0, 0.22, 0.24, 0, 0.11, 1.78, 0xd4cfc4);
    addFrameBox(concreteGeos, sbX, sbZ, sbYaw, 6.0, 0.22, 0.24, 0, 0.11, -1.78, 0xd4cfc4);
    addFrameBox(concreteGeos, sbX, sbZ, sbYaw, 0.24, 0.22, 3.32, -2.88, 0.11, 0, 0xd4cfc4);
    addFrameBox(concreteGeos, sbX, sbZ, sbYaw, 0.24, 0.22, 3.32, 2.88, 0.11, 0, 0xd4cfc4);
    var sandPlane = new THREE.PlaneGeometry(5.54, 3.34, 12, 8);
    sandPlane.rotateX(-Math.PI * 0.5);
    var spPos = sandPlane.attributes.position;
    for (var spi = 0; spi < spPos.count; spi++) {
      var sxS = spPos.getX(spi) / 2.77;
      var szS = spPos.getZ(spi) / 1.67;
      var mound = Math.max(0.0, 1.0 - (sxS * sxS * 0.7 + szS * szS * 0.7)) * 0.12;
      spPos.setY(spi, 0.08 + mound);
    }
    sandPlane.computeVertexNormals();
    paintGeometryColor(THREE, sandPlane, 0xe4cda4, 0);
    placeInFrame(sbX, sbZ, sbYaw, sandPlane);
    concreteGeos.push(sandPlane);

    // ビオトープ観察池・水飲み場・切妻体育倉庫 (theta = 2.42〜2.74 rad)
    var bioX = Math.cos(2.42) * 61.5;
    var bioZ = Math.sin(2.42) * 61.5;
    var pondGeo = new THREE.CircleGeometry(3.2, 32);
    pondGeo.rotateX(-Math.PI * 0.5);
    this.pondMesh = new THREE.Mesh(pondGeo, this.mats.MAT_POND_WATER);
    this.pondMesh.position.set(bioX, 0.035, bioZ);
    this.pondMesh.receiveShadow = true;
    this.scene.add(this.pondMesh);

    var wfTheta = 2.58;
    var wfX = Math.cos(wfTheta) * 60.0;
    var wfZ = Math.sin(wfTheta) * 60.0;
    var wfYaw = Math.atan2(-wfX, -wfZ);
    this._addStaticAO(wfX, wfZ, 4.2, 1.15, wfYaw, 0.012);
    addFrameBox(concreteGeos, wfX, wfZ, wfYaw, 3.8, 0.48, 0.75, 0, 0.24, 0, 0xcfcac0, 0.78);
    addFrameBox(concreteGeos, wfX, wfZ, wfYaw, 3.8, 0.24, 0.12, 0, 0.60, 0.315, 0xd8d3c9);
    addFrameBox(concreteGeos, wfX, wfZ, wfYaw, 3.8, 0.32, 0.14, 0, 0.64, -0.305, 0xd8d3c9);
    addFrameBox(concreteGeos, wfX, wfZ, wfYaw, 0.12, 0.24, 0.50, -1.84, 0.60, 0, 0xd8d3c9);
    addFrameBox(concreteGeos, wfX, wfZ, wfYaw, 0.12, 0.24, 0.50, 1.84, 0.60, 0, 0xd8d3c9);
    addFrameBox(darkRecessGeos, wfX, wfZ, wfYaw, 3.54, 0.03, 0.48, 0, 0.49, 0.01, null);
    for (var fc = 0; fc < 6; fc++) {
      var fcx = (fc - 2.5) * 0.58;
      var tap1 = createSegmentBetween(THREE, fcx, 0.78, -0.26, fcx, 0.98, -0.26, 0.018, 0.018, 8, true);
      var tap2 = createSegmentBetween(THREE, fcx, 0.98, -0.26, fcx, 0.94, -0.10, 0.015, 0.014, 8, true);
      var tapM = mergeBufferGeometriesSimple(THREE, [tap1, tap2]);
      placeInFrame(wfX, wfZ, wfYaw, tapM);
      brushedMetalGeos.push(tapM);
    }

    var shTheta = 2.74;
    var shX = Math.cos(shTheta) * 63.8;
    var shZ = Math.sin(shTheta) * 63.8;
    var shYaw = Math.atan2(-shX, -shZ);
    this._addStaticAO(shX, shZ, 5.7, 4.3, shYaw, 0.013);
    addFrameBox(concreteGeos, shX, shZ, shYaw, 5.2, 2.65, 3.8, 0, 1.325, 0, 0xdad6cb, 0.80);
    // 倉庫軒下AO帯
    addFrameBox(concreteGeos, shX, shZ, shYaw, 5.22, 0.35, 3.82, 0, 2.46, 0, 0x8d887e, 0);
    var gableShape = new THREE.Shape();
    gableShape.moveTo(-2.6, 0);
    gableShape.lineTo(2.6, 0);
    gableShape.lineTo(0, 0.78);
    gableShape.closePath();
    var shGable = new THREE.ExtrudeGeometry(gableShape, { depth: 3.8, bevelEnabled: false });
    applyBoxUV(THREE, shGable, 0.35);
    paintGeometryColor(THREE, shGable, 0xd5d0c4, 0);
    shGable.translate(0, 2.65, -1.9);
    placeInFrame(shX, shZ, shYaw, shGable);
    concreteGeos.push(shGable);

    var slopeLen = Math.hypot(2.85, 0.84);
    var roofSlopeAng = Math.atan2(0.84, 2.85);
    var shRoofL = new THREE.BoxGeometry(slopeLen, 0.08, 4.15);
    applyBoxUV(THREE, shRoofL, 0.5);
    paintGeometryColor(THREE, shRoofL, 0x35694a, 0);
    transformGeo(THREE, shRoofL, -1.36, 3.04, 0, 0, 0, roofSlopeAng);
    placeInFrame(shX, shZ, shYaw, shRoofL);
    roofGeos.push(shRoofL);

    var shRoofR = new THREE.BoxGeometry(slopeLen, 0.08, 4.15);
    applyBoxUV(THREE, shRoofR, 0.5);
    paintGeometryColor(THREE, shRoofR, 0x35694a, 0);
    transformGeo(THREE, shRoofR, 1.36, 3.04, 0, 0, 0, -roofSlopeAng);
    placeInFrame(shX, shZ, shYaw, shRoofR);
    roofGeos.push(shRoofR);

    addFrameBox(darkRecessGeos, shX, shZ, shYaw, 2.65, 2.22, 0.06, 0, 1.12, 1.90, null);
    addFrameBox(paintedSteelGeos, shX, shZ, shYaw, 1.28, 2.18, 0.05, -0.60, 1.12, 1.94, 0x8ea0ab);
    addFrameBox(paintedSteelGeos, shX, shZ, shYaw, 1.28, 2.18, 0.05, 0.64, 1.12, 1.97, 0x98aab5);
    addFrameBox(brushedMetalGeos, shX, shZ, shYaw, 3.10, 0.07, 0.08, 0, 2.26, 1.96, null);

    // -------------------------------------------------------------------------
    // 【第3層：背景（彫りの深い3階建てRC校舎・0.36mセットバック連窓・軒下建築AO・体育館・渡り廊下）】
    // -------------------------------------------------------------------------

    var scTheta = 1.36;
    var scX = Math.cos(scTheta) * 80.0;
    var scZ = Math.sin(scTheta) * 80.0;
    var scYaw = Math.atan2(-scX, -scZ);
    this._addStaticAO(scX, scZ, 66.8, 16.8, scYaw, 0.015);

    // 奥壁コア躯体（正面 z = +6.10m にセットバック窓の受け面を置く、階高グラデーション 0.86 → 1.0）
    addFrameBox(concreteGeos, scX, scZ, scYaw, 64.0, 12.0, 12.2, 0, 6.0, 0.0, 0xe4dfd3, 0.86, 0.22);
    // 屋上パラペット壁
    addFrameBox(concreteGeos, scX, scZ, scYaw, 64.6, 0.85, 0.48, 0, 12.42, 6.26, 0xe9e4d9, 0, 0.25);
    addFrameBox(concreteGeos, scX, scZ, scYaw, 64.6, 0.85, 0.45, 0, 12.42, -6.05, 0xd8d2c6, 0, 0.25);
    addFrameBox(concreteGeos, scX, scZ, scYaw, 0.45, 0.85, 12.5, -32.05, 12.42, 0.1, 0xded8cc, 0, 0.25);
    addFrameBox(concreteGeos, scX, scZ, scYaw, 0.45, 0.85, 12.5, 32.05, 12.42, 0.1, 0xded8cc, 0, 0.25);

    // 正面11本の垂直柱型ピラスター（前面 z = +6.76m まで力強く張り出し、両脇にピラスター入隅AO暗帯を配置）
    for (var pi = 0; pi < 11; pi++) {
      var pilX = (pi - 5) * 6.2;
      addFrameBox(concreteGeos, scX, scZ, scYaw, 0.68, 12.2, 0.66, pilX, 6.1, 6.43, 0xebe6db, 0.86, 0.25);
      // ピラスター左右入隅の建築AO縦影スリット
      if (pi > 0) addFrameBox(concreteGeos, scX, scZ, scYaw, 0.24, 11.8, 0.06, pilX - 0.44, 5.95, 6.46, 0x8d887e, 0, 0.25);
      if (pi < 10) addFrameBox(concreteGeos, scX, scZ, scYaw, 0.24, 11.8, 0.06, pilX + 0.44, 5.95, 6.46, 0x8d887e, 0, 0.25);
    }

    // 各階開口フレーム(z=+6.48m)・軒下ソフトシャドウAO帯(高さ0.85m)・0.36mセットバック連窓(z=+6.12m)・窓台水切り・立体縦マリオン
    for (var fl = 0; fl < 3; fl++) {
      var floorBaseY = fl * 4.0;

      // 床スラブ大庇（前面 z = +7.36m、下面は濃い日陰色 0x7b776e）
      addFrameBox(concreteGeos, scX, scZ, scYaw, 64.4, 0.26, 1.32, 0, floorBaseY + 3.92, 6.72, 0xd8d2c6, 0.62, 0.25);
      addFrameBox(concreteGeos, scX, scZ, scYaw, 64.3, 0.05, 1.24, 0, floorBaseY + 3.78, 6.70, 0x757168, 0, 0.25);

      // 【2-D.2】遠景でも消えない軒下建築AOソフトシャドウ帯（スラブ庇直下 高さ0.85m：上端 0.48 → 下端 1.0 グラデーション）
      var eaveAO = makeScaledBox(63.8, 0.85, 0.40);
      applyBoxUV(THREE, eaveAO, 0.25);
      var ePos = eaveAO.attributes.position;
      var eCol = new Float32Array(ePos.count * 3);
      for (var ev = 0; ev < ePos.count; ev++) {
        var eyNorm = ePos.getY(ev) + 0.5; // 0(下端) .. 1(庇直下上端)
        var aoMul = 0.96 - eyNorm * 0.48; // 上端 0.48 〜 下端 0.96
        eCol[ev * 3] = 0.89 * aoMul;
        eCol[ev * 3 + 1] = 0.87 * aoMul;
        eCol[ev * 3 + 2] = 0.83 * aoMul;
      }
      eaveAO.setAttribute('color', new THREE.BufferAttribute(eCol, 3));
      eaveAO.translate(0, floorBaseY + 3.36, 6.28);
      placeInFrame(scX, scZ, scYaw, eaveAO);
      concreteGeos.push(eaveAO);

      if (fl > 0) {
        // 2・3階ベランダ手すり壁＋アルミ笠木
        addFrameBox(concreteGeos, scX, scZ, scYaw, 64.0, 1.04, 0.22, 0, floorBaseY + 0.52, 7.26, 0xe7e2d7, 0.88, 0.25);
        addFrameBox(paintedSteelGeos, scX, scZ, scYaw, 64.1, 0.07, 0.28, 0, floorBaseY + 1.07, 7.26, 0x8d9aa6);
      } else {
        // 1階犬走りテラス＋左右ベランダ腰壁
        addFrameBox(concreteGeos, scX, scZ, scYaw, 64.8, 0.22, 1.65, 0, 0.11, 6.88, 0xcac4b8);
        addFrameBox(concreteGeos, scX, scZ, scYaw, 26.2, 0.95, 0.22, -18.8, 0.58, 7.26, 0xe4dfd4);
        addFrameBox(concreteGeos, scX, scZ, scYaw, 26.2, 0.95, 0.22, 18.8, 0.58, 7.26, 0xe4dfd4);
      }

      // 横10スパン × 3階 ＝ 30区画の彫り込み開口フレーム (z=+6.48m) ＋ セットバック窓ガラス (z=+6.12m)
      for (var bay = 0; bay < 10; bay++) {
        if (fl === 0 && (bay === 4 || bay === 5)) continue;
        var bayX = (bay - 4.5) * 6.2;

        // 外壁腰壁フレーム（前面 z = +6.48m まで張り出し、窓面 z = +6.12m との間に 0.36m の彫りの深い奥行きを作る）
        addFrameBox(concreteGeos, scX, scZ, scYaw, 5.56, 1.18, 0.38, bayX, floorBaseY + 0.59, 6.29, 0xe2ddd1, 0.86, 0.25);
        // 窓開口左右の額縁リターン壁 (奥行 0.36m)
        addFrameBox(concreteGeos, scX, scZ, scYaw, 0.16, 2.38, 0.38, bayX - 2.70, floorBaseY + 2.36, 6.29, 0xc8c2b6, 0.84, 0.3);
        addFrameBox(concreteGeos, scX, scZ, scYaw, 0.16, 2.38, 0.38, bayX + 2.70, floorBaseY + 2.36, 6.29, 0xc8c2b6, 0.84, 0.3);

        // コンクリート窓台水切り（出幅 0.18m × 厚み 0.09m：z = 6.48 → 6.66m まで前へ突出し下に小影を落とす）
        addFrameBox(concreteGeos, scX, scZ, scYaw, 5.52, 0.09, 0.54, bayX, floorBaseY + 1.19, 6.39, 0xeee9df, 0.82, 0.4);

        // 奥へ 0.36m セットバックされた教室4連アルミサッシ窓面 (z = +6.12m)
        var winPlane = new THREE.PlaneGeometry(5.26, 2.30);
        winPlane.translate(bayX, floorBaseY + 2.38, 6.12);
        placeInFrame(scX, scZ, scYaw, winPlane);
        windowGeos.push(winPlane);

        // 中央縦マリオン立体アルミ枠＋中間無目枠
        addFrameBox(brushedMetalGeos, scX, scZ, scYaw, 0.08, 2.30, 0.10, bayX, floorBaseY + 2.38, 6.18, null);
        addFrameBox(brushedMetalGeos, scX, scZ, scYaw, 5.24, 0.06, 0.08, bayX, floorBaseY + 3.02, 6.17, null);
      }
    }

    // 校舎両側面の階段室セットバック窓
    for (var sf = 0; sf < 3; sf++) {
      var sideWinL = new THREE.PlaneGeometry(3.6, 2.1);
      transformGeo(THREE, sideWinL, -32.04, sf * 4.0 + 2.4, 0, 0, -Math.PI * 0.5, 0);
      placeInFrame(scX, scZ, scYaw, sideWinL);
      windowGeos.push(sideWinL);

      var sideWinR = new THREE.PlaneGeometry(3.6, 2.1);
      transformGeo(THREE, sideWinR, 32.04, sf * 4.0 + 2.4, 0, 0, Math.PI * 0.5, 0);
      placeInFrame(scX, scZ, scYaw, sideWinR);
      windowGeos.push(sideWinR);
    }

    // 1階中央の昇降口エントランスポーチ（大庇・丸柱4本・深い暗部アンカー #0c121b）
    this._addStaticAO(
      scX - Math.cos(scTheta) * 8.4,
      scZ - Math.sin(scTheta) * 8.4,
      11.4, 4.6, scYaw, 0.014
    );
    addFrameBox(concreteGeos, scX, scZ, scYaw, 10.6, 0.42, 3.85, 0, 3.72, 8.15, 0xeae5da);
    addFrameBox(concreteGeos, scX, scZ, scYaw, 10.5, 0.06, 3.75, 0, 3.50, 8.12, 0x6e6a62); // ポーチ天井裏陰
    addFrameBox(concreteGeos, scX, scZ, scYaw, 10.9, 0.14, 4.02, 0, 3.98, 8.18, 0xd4cec2);
    addFrameBox(concreteGeos, scX, scZ, scYaw, 10.8, 0.18, 4.10, 0, 0.09, 8.18, 0xcac4b8);
    addFrameBox(concreteGeos, scX, scZ, scYaw, 9.8, 0.18, 3.45, 0, 0.27, 7.85, 0xd3cdc2);
    var porchCols = [-4.6, -1.65, 1.65, 4.6];
    for (var pc = 0; pc < 4; pc++) {
      var pCol = new THREE.CylinderGeometry(0.24, 0.26, 3.35, 14);
      applyBoxUV(THREE, pCol, 0.5);
      paintGeometryColor(THREE, pCol, 0xebe6dc, 0.84);
      pCol.translate(porchCols[pc], 1.92, 9.68);
      placeInFrame(scX, scZ, scYaw, pCol);
      concreteGeos.push(pCol);
    }
    addFrameBox(darkRecessGeos, scX, scZ, scYaw, 9.6, 3.20, 0.45, 0, 1.86, 6.12, null);
    for (var ds = -3; ds <= 3; ds++) {
      addFrameBox(brushedMetalGeos, scX, scZ, scYaw, 0.08, 3.16, 0.09, ds * 1.32, 1.86, 6.38, null);
    }

    // 3階中央パラペット下の数字なし丸型校舎大時計（12個の丸ドット目盛りと長短針のみ）
    var clkY = 12.18, clkZ = 6.76;
    var bezel = new THREE.TorusGeometry(0.925, 0.075, 10, 28);
    bezel.translate(0, clkY, clkZ + 0.05);
    placeInFrame(scX, scZ, scYaw, bezel);
    brushedMetalGeos.push(bezel);

    var dial = new THREE.CylinderGeometry(0.90, 0.90, 0.08, 28);
    dial.rotateX(Math.PI * 0.5);
    paintGeometryColor(THREE, dial, 0xfaf9f5, 0);
    dial.translate(0, clkY, clkZ + 0.02);
    placeInFrame(scX, scZ, scYaw, dial);
    concreteGeos.push(dial);

    for (var mk = 0; mk < 12; mk++) {
      var mAng = (mk / 12) * Math.PI * 2.0;
      var dotR = (mk % 3 === 0) ? 0.058 : 0.038;
      var dot = new THREE.SphereGeometry(dotR, 8, 6);
      dot.scale(1, 1, 0.45);
      paintGeometryColor(THREE, dot, 0x1c2532, 0);
      dot.translate(Math.cos(mAng) * 0.72, clkY + Math.sin(mAng) * 0.72, clkZ + 0.075);
      placeInFrame(scX, scZ, scYaw, dot);
      paintedSteelGeos.push(dot);
    }
    var hourHand = new THREE.BoxGeometry(0.068, 0.46, 0.03);
    paintGeometryColor(THREE, hourHand, 0x18202c, 0);
    hourHand.translate(0, 0.18, 0);
    transformGeo(THREE, hourHand, 0, clkY, clkZ + 0.085, 0, 0, 0.85);
    placeInFrame(scX, scZ, scYaw, hourHand);
    paintedSteelGeos.push(hourHand);

    var minHand = new THREE.BoxGeometry(0.048, 0.66, 0.03);
    paintGeometryColor(THREE, minHand, 0x18202c, 0);
    minHand.translate(0, 0.28, 0);
    transformGeo(THREE, minHand, 0, clkY, clkZ + 0.095, 0, 0, -0.72);
    placeInFrame(scX, scZ, scYaw, minHand);
    paintedSteelGeos.push(minHand);

    var clkCap = new THREE.SphereGeometry(0.07, 10, 8);
    clkCap.translate(0, clkY, clkZ + 0.10);
    placeInFrame(scX, scZ, scYaw, clkCap);
    brushedMetalGeos.push(clkCap);

    // 屋上防球フェンス＆高架水槽塔
    var rfNetFront = new THREE.PlaneGeometry(63.4, 1.15);
    var rfUv = rfNetFront.attributes.uv;
    for (var ru = 0; ru < rfUv.count; ru++) {
      rfUv.setXY(ru, rfUv.getX(ru) * 64.0, rfUv.getY(ru) * 2.5);
    }
    paintGeometryColor(THREE, rfNetFront, 0x8a99a6, 0);
    rfNetFront.translate(0, 13.42, 6.26);
    placeInFrame(scX, scZ, scYaw, rfNetFront);
    netGeos.push(rfNetFront);

    for (var rp = -10; rp <= 10; rp++) {
      addFrameBox(brushedMetalGeos, scX, scZ, scYaw, 0.06, 1.20, 0.06, rp * 3.15, 13.42, 6.26, null);
    }
    addFrameBox(brushedMetalGeos, scX, scZ, scYaw, 63.6, 0.05, 0.05, 0, 14.0, 6.26, null);

    addFrameBox(concreteGeos, scX, scZ, scYaw, 4.4, 3.6, 3.4, 21.5, 13.8, -0.8, 0xe2dcd0, 0.85);
    addFrameBox(concreteGeos, scX, scZ, scYaw, 4.7, 0.22, 3.7, 21.5, 15.68, -0.8, 0xd1cbc0);
    addFrameBox(paintedSteelGeos, scX, scZ, scYaw, 2.8, 2.1, 2.3, 25.8, 13.65, -0.8, 0xdce2e8, 0.85);
    addFrameBox(paintedSteelGeos, scX, scZ, scYaw, 0.16, 0.9, 2.1, 24.6, 12.45, -0.8, 0x7c8a96);
    addFrameBox(paintedSteelGeos, scX, scZ, scYaw, 0.16, 0.9, 2.1, 27.0, 12.45, -0.8, 0x7c8a96);

    // D2. 体育館 (方位 theta = 1.98 rad, r = 79.0m, 24分割かまぼこ型鋼板屋根＋軒下・バットレス建築AO)
    var gmTheta = 1.98;
    var gmX = Math.cos(gmTheta) * 79.0;
    var gmZ = Math.sin(gmTheta) * 79.0;
    var gmYaw = Math.atan2(-gmX, -gmZ);
    this._addStaticAO(gmX, gmZ, 30.4, 22.6, gmYaw, 0.015);

    addFrameBox(concreteGeos, gmX, gmZ, gmYaw, 28.0, 8.6, 20.0, 0, 4.3, 0, 0xd2ccc0, 0.82, 0.22);
    // 体育館軒下建築AO帯（屋根張り出し直下 高さ0.85m）
    var gmEaveAO = makeScaledBox(28.06, 0.85, 20.06);
    applyBoxUV(THREE, gmEaveAO, 0.25);
    var gmePos = gmEaveAO.attributes.position;
    var gmeCol = new Float32Array(gmePos.count * 3);
    for (var gev = 0; gev < gmePos.count; gev++) {
      var gey = gmePos.getY(gev) + 0.5;
      var gmMul = 0.96 - gey * 0.48;
      gmeCol[gev * 3] = 0.88 * gmMul;
      gmeCol[gev * 3 + 1] = 0.86 * gmMul;
      gmeCol[gev * 3 + 2] = 0.82 * gmMul;
    }
    gmEaveAO.setAttribute('color', new THREE.BufferAttribute(gmeCol, 3));
    gmEaveAO.translate(0, 8.15, 0);
    placeInFrame(gmX, gmZ, gmYaw, gmEaveAO);
    concreteGeos.push(gmEaveAO);

    for (var gb = 0; gb < 7; gb++) {
      var gbx = (gb - 3) * 4.35;
      addFrameBox(concreteGeos, gmX, gmZ, gmYaw, 0.64, 8.7, 0.62, gbx, 4.35, 10.28, 0xeae4d9, 0.86);
      if (gb > 0) addFrameBox(concreteGeos, gmX, gmZ, gmYaw, 0.22, 8.4, 0.06, gbx - 0.40, 4.2, 10.04, 0x8a857b);
      if (gb < 6) {
        addFrameBox(concreteGeos, gmX, gmZ, gmYaw, 3.68, 0.10, 0.34, gbx + 2.175, 6.02, 10.14, 0xebe6dc);
        var gWin = new THREE.PlaneGeometry(3.55, 2.12);
        gWin.translate(gbx + 2.175, 7.14, 10.04);
        placeInFrame(gmX, gmZ, gmYaw, gWin);
        windowGeos.push(gWin);
      }
    }
    addFrameBox(concreteGeos, gmX, gmZ, gmYaw, 6.6, 0.34, 2.6, 0, 3.68, 11.20, 0xe8e2d7);
    addFrameBox(concreteGeos, gmX, gmZ, gmYaw, 6.5, 0.06, 2.5, 0, 3.49, 11.18, 0x6c6860);
    addFrameBox(darkRecessGeos, gmX, gmZ, gmYaw, 4.6, 3.28, 0.30, 0, 1.65, 10.02, null);
    addFrameBox(paintedSteelGeos, gmX, gmZ, gmYaw, 2.12, 3.18, 0.08, -1.12, 1.62, 10.14, 0x4b606c);
    addFrameBox(paintedSteelGeos, gmX, gmZ, gmYaw, 2.12, 3.18, 0.08, 1.12, 1.62, 10.14, 0x4b606c);

    var vaultR = 15.65;
    var vaultHalfSpan = 14.5;
    var vaultMaxAng = Math.asin(vaultHalfSpan / vaultR);
    var vaultSegs = 24;
    var vShape = new THREE.Shape();
    var vi, va;
    for (vi = 0; vi <= vaultSegs; vi++) {
      va = -vaultMaxAng + (vi / vaultSegs) * (vaultMaxAng * 2.0);
      var vxV = Math.sin(va) * vaultR;
      var vyV = (Math.cos(va) - Math.cos(vaultMaxAng)) * vaultR;
      if (vi === 0) vShape.moveTo(vxV, vyV);
      else vShape.lineTo(vxV, vyV);
    }
    for (vi = vaultSegs; vi >= 0; vi--) {
      va = -vaultMaxAng + (vi / vaultSegs) * (vaultMaxAng * 2.0);
      var vxIn = Math.sin(va) * (vaultR - 0.34);
      var vyIn = (Math.cos(va) - Math.cos(vaultMaxAng)) * vaultR - 0.30;
      vShape.lineTo(vxIn, vyIn);
    }
    vShape.closePath();

    var tympShape = new THREE.Shape();
    tympShape.moveTo(-14.0, 0);
    for (vi = 0; vi <= vaultSegs; vi++) {
      va = -vaultMaxAng + (vi / vaultSegs) * (vaultMaxAng * 2.0);
      var txV = Math.max(-14.0, Math.min(14.0, Math.sin(va) * (vaultR - 0.2)));
      var tyV = Math.max(0, (Math.cos(va) - Math.cos(vaultMaxAng)) * vaultR - 0.1);
      tympShape.lineTo(txV, tyV);
    }
    tympShape.lineTo(14.0, 0);
    tympShape.closePath();
    var gymTymp = new THREE.ExtrudeGeometry(tympShape, { depth: 20.0, bevelEnabled: false });
    applyBoxUV(THREE, gymTymp, 0.25);
    paintGeometryColor(THREE, gymTymp, 0xcfc9bd, 0.86);
    gymTymp.translate(0, 8.55, -10.0);
    placeInFrame(gmX, gmZ, gmYaw, gymTymp);
    concreteGeos.push(gymTymp);

    var gymVault = new THREE.ExtrudeGeometry(vShape, { depth: 21.6, bevelEnabled: false });
    applyBoxUV(THREE, gymVault, 0.28);
    paintGeometryColor(THREE, gymVault, 0x45636c, 0.86);
    gymVault.translate(0, 8.48, -10.8);
    placeInFrame(gmX, gmZ, gmYaw, gymVault);
    roofGeos.push(gymVault);

    // D3. 校舎と体育館を結ぶ屋根付き渡り廊下
    var scEndW = new THREE.Vector3(29.5, 0, 1.5).applyAxisAngle(new THREE.Vector3(0, 1, 0), scYaw).add(new THREE.Vector3(scX, 0, scZ));
    var gmEndE = new THREE.Vector3(-13.2, 0, 3.5).applyAxisAngle(new THREE.Vector3(0, 1, 0), gmYaw).add(new THREE.Vector3(gmX, 0, gmZ));
    var corLen = Math.max(10.0, scEndW.distanceTo(gmEndE) + 1.6);
    var corMidX = (scEndW.x + gmEndE.x) * 0.5;
    var corMidZ = (scEndW.z + gmEndE.z) * 0.5;
    var corYaw = Math.atan2(gmEndE.x - scEndW.x, gmEndE.z - scEndW.z) + Math.PI * 0.5;
    this._addStaticAO(corMidX, corMidZ, corLen, 3.9, corYaw, 0.014);

    addFrameBox(concreteGeos, corMidX, corMidZ, corYaw, corLen, 0.24, 3.4, 0, 0.12, 0, 0xcac4b8);
    addFrameBox(concreteGeos, corMidX, corMidZ, corYaw, corLen, 0.96, 0.18, 0, 0.68, 1.55, 0xe4dfd3);
    addFrameBox(concreteGeos, corMidX, corMidZ, corYaw, corLen, 0.96, 0.18, 0, 0.68, -1.55, 0xdad4c8);
    addFrameBox(roofGeos, corMidX, corMidZ, corYaw, corLen + 0.6, 0.26, 3.85, 0, 3.42, 0, 0x48646c);
    for (var cp = -2; cp <= 2; cp++) {
      var cpx = cp * (corLen * 0.21);
      addFrameBox(concreteGeos, corMidX, corMidZ, corYaw, 0.24, 3.25, 0.24, cpx, 1.72, 1.52, 0xe7e2d7);
      addFrameBox(concreteGeos, corMidX, corMidZ, corYaw, 0.24, 3.25, 0.24, cpx, 1.72, -1.52, 0xdad4c8);
    }

    // D4. 外周化粧ブロック塀＋緑ワイヤーメッシュ防球フェンス ＆ 石造り校門(theta=2.85)
    var fenceStartA = 2.25;
    var fenceEndA = Math.PI * 2.0 + 0.88;
    var fencePosts = 46;
    var fRad = 71.5;
    for (var fi = 0; fi < fencePosts; fi++) {
      var a0 = fenceStartA + (fi / fencePosts) * (fenceEndA - fenceStartA);
      var a1 = fenceStartA + ((fi + 1) / fencePosts) * (fenceEndA - fenceStartA);
      var aMid = (a0 + a1) * 0.5;
      var normMid = aMid % (Math.PI * 2.0);

      if (Math.abs(normMid - 2.85) < 0.052) continue;

      var x0 = Math.cos(a0) * fRad, z0 = Math.sin(a0) * fRad;
      var x1 = Math.cos(a1) * fRad, z1 = Math.sin(a1) * fRad;
      var segLen = Math.hypot(x1 - x0, z1 - z0);
      var segYaw = Math.atan2(x1 - x0, z1 - z0) + Math.PI * 0.5;
      var mx = (x0 + x1) * 0.5, mz = (z0 + z1) * 0.5;

      pushBox(concreteGeos, segLen + 0.06, 0.85, 0.26, mx, 0.425, mz, 0, segYaw, 0, 0xc9c4ba, 0.78, 0.5);
      pushBox(concreteGeos, segLen + 0.08, 0.08, 0.32, mx, 0.87, mz, 0, segYaw, 0, 0xd8d3c9, 0, 0.5);

      pushCyl(paintedSteelGeos, 0.042, 0.045, 2.62, 8, x0, 2.18, z0, 0, 0, 0, 0x2f5d3e);
      pushBox(paintedSteelGeos, segLen + 0.05, 0.05, 0.05, mx, 3.46, mz, 0, segYaw, 0, 0x2f5d3e);
      pushBox(paintedSteelGeos, segLen + 0.05, 0.04, 0.04, mx, 2.16, mz, 0, segYaw, 0, 0x2f5d3e);

      var fNet = new THREE.PlaneGeometry(segLen, 2.56);
      var fnUv = fNet.attributes.uv;
      for (var nu = 0; nu < fnUv.count; nu++) {
        fnUv.setXY(nu, fnUv.getX(nu) * Math.max(4.0, segLen * 2.2), fnUv.getY(nu) * 6.0);
      }
      paintGeometryColor(THREE, fNet, 0x2c5c3b, 0);
      transformGeo(THREE, fNet, mx, 2.16, mz, 0, segYaw, 0);
      netGeos.push(fNet);
    }

    var gateA = 2.85;
    var gateCx = Math.cos(gateA) * fRad;
    var gateCz = Math.sin(gateA) * fRad;
    var gateYaw = Math.atan2(-gateCx, -gateCz);
    for (var gp = -1; gp <= 1; gp += 2) {
      var gpX = gp * 3.15;
      addFrameBox(concreteGeos, gateCx, gateCz, gateYaw, 0.78, 1.85, 0.78, gpX, 0.925, 0, 0xcac3b6, 0.76, 0.6);
      addFrameBox(concreteGeos, gateCx, gateCz, gateYaw, 0.92, 0.14, 0.92, gpX, 1.90, 0, 0xdad4c8, 0, 0.6);
      var lamp = new THREE.SphereGeometry(0.18, 12, 10);
      paintGeometryColor(THREE, lamp, 0xfbf7ea, 0.9);
      lamp.translate(gpX, 2.12, 0);
      placeInFrame(gateCx, gateCz, gateYaw, lamp);
      paintedSteelGeos.push(lamp);

      var leafYaw = gp * 1.15;
      var leafParts = [];
      var leafW = 2.35;
      var frameTop = new THREE.BoxGeometry(leafW, 0.06, 0.06);
      frameTop.translate(-gp * leafW * 0.5, 1.32, 0);
      var frameBot = new THREE.BoxGeometry(leafW, 0.06, 0.06);
      frameBot.translate(-gp * leafW * 0.5, 0.22, 0);
      leafParts.push(frameTop, frameBot);
      for (var lb = 0; lb <= 8; lb++) {
        var barG = new THREE.BoxGeometry(0.04, 1.18, 0.04);
        barG.translate(-gp * (lb / 8) * leafW, 0.78, 0);
        leafParts.push(barG);
      }
      var leafMerged = mergeBufferGeometriesSimple(THREE, leafParts);
      paintGeometryColor(THREE, leafMerged, 0x34414e, 0);
      transformGeo(THREE, leafMerged, gp * 2.72, 0, 0, 0, leafYaw, 0);
      placeInFrame(gateCx, gateCz, gateYaw, leafMerged);
      paintedSteelGeos.push(leafMerged);
    }
    this._addStaticAO(gateCx, gateCz, 7.6, 1.6, gateYaw, 0.013);

    function addMergedStatic(scene, bucket, mat, castShad, recvShad, needColor) {
      if (bucket.length === 0) return null;
      var mGeo = mergeBufferGeometriesSimple(THREE, bucket, !!needColor);
      if (needColor) ensureColorAttribute(THREE, mGeo);
      var mesh = new THREE.Mesh(mGeo, mat);
      mesh.castShadow = !!castShad;
      mesh.receiveShadow = !!recvShad;
      scene.add(mesh);
      return mesh;
    }

    addMergedStatic(this.scene, concreteGeos, this.mats.MAT_CONCRETE_WALL, true, true, true);
    addMergedStatic(this.scene, windowGeos, this.mats.MAT_SCHOOL_WINDOW, false, true, false);
    addMergedStatic(this.scene, roofGeos, this.mats.MAT_SLATE_ROOF, true, true, true);
    addMergedStatic(this.scene, brushedMetalGeos, this.mats.MAT_BRUSHED_METAL, true, true, false);
    addMergedStatic(this.scene, paintedSteelGeos, this.mats.MAT_PAINTED_STEEL, true, true, true);
    addMergedStatic(this.scene, netGeos, this.mats.MAT_NET_MESH, false, false, true);
    addMergedStatic(this.scene, woodPropGeos, this.mats.MAT_CEDAR_WOOD, true, true, true);
    addMergedStatic(this.scene, darkRecessGeos, this.mats.MAT_DARK_RECESS, false, false, false);
    addMergedStatic(this.scene, staticBlueMatGeos, this.mats.MAT_GYM_MAT_STATIC, true, true, false);

    // -------------------------------------------------------------------------
    // 【第4層：遠景（周辺住宅街28棟・360度2重里山稜線リング・立体積雲14基）】
    // -------------------------------------------------------------------------
    this._buildNeighborhoodMountainsAndClouds();
  };

  World3D.prototype._buildNeighborhoodMountainsAndClouds = function () {
    var THREE = this.THREE;
    var houseWallGeos = [];
    var houseRoofGeos = [];
    var houseDarkGeos = [];

    var wallPalette = [0xeae4d8, 0xe1d9ca, 0xdad7d0, 0xe7dac7, 0xd6d1c7];
    var roofPalette = [0x38414c, 0x7d4738, 0x465768];

    // 28棟の周辺住宅（校舎脇・渡り廊下奥の隙間からも屋根並みが覗くよう配置）
    var houseCount = 28;
    for (var h = 0; h < houseCount; h++) {
      var h1 = seededHash(h * 31 + 11);
      var h2 = seededHash(h * 59 + 19);
      var h3 = seededHash(h * 83 + 23);
      var ha, hr;
      if (h < 4) {
        // 開始画面の校舎左脇・渡り廊下隙間・体育館右脇から確実に覗く屋根並みアンカー棟
        var gapAngles = [0.62, 0.86, 1.74, 2.28];
        ha = gapAngles[h];
        hr = (h === 2) ? 104.0 : 98.0 + h * 3.5;
      } else {
        ha = ((h - 4) / (houseCount - 4)) * Math.PI * 2.0 + (h1 - 0.5) * 0.13;
        hr = 98.0 + h2 * 36.0;
        if (ha > 1.08 && ha < 1.66 && hr < 110.0) hr += 16.0;
        if (ha > 1.84 && ha < 2.12 && hr < 108.0) hr += 14.0;
      }

      var hx = Math.cos(ha) * hr;
      var hz = Math.sin(ha) * hr;
      var hYaw = -ha + (h3 - 0.5) * 1.1;

      var hw = 7.2 + h1 * 4.0;
      var hd = 6.0 + h2 * 2.2;
      var hh = 5.5 + h3 * 1.4;

      var body = new THREE.BoxGeometry(hw, hh, hd);
      applyBoxUV(THREE, body, 0.3);
      paintGeometryColor(THREE, body, wallPalette[h % wallPalette.length], 0.76);
      transformGeo(THREE, body, hx, hh * 0.5, hz, 0, hYaw, 0);
      houseWallGeos.push(body);

      for (var wf = 0; wf < 2; wf++) {
        for (var wxI = -1; wxI <= 1; wxI += 2) {
          var wBox = new THREE.BoxGeometry(1.35, 1.05, hd + 0.14);
          transformGeo(THREE, wBox, hx, 1.65 + wf * 2.55, hz, 0, hYaw, 0);
          wBox.translate(Math.cos(hYaw) * wxI * (hw * 0.24), 0, -Math.sin(hYaw) * wxI * (hw * 0.24));
          houseDarkGeos.push(wBox);
        }
      }

      var roofH = 1.45 + h2 * 0.65;
      var rCol = roofPalette[h % 3];
      if (h % 2 === 0) {
        var hip = new THREE.CylinderGeometry(hw * 0.24, hw * 0.66, roofH, 4, 1);
        hip.rotateY(Math.PI * 0.25);
        hip.scale(1.0, 1.0, hd / hw);
        applyBoxUV(THREE, hip, 0.4);
        paintGeometryColor(THREE, hip, rCol, 0.84);
        transformGeo(THREE, hip, hx, hh + roofH * 0.5 - 0.05, hz, 0, hYaw, 0);
        houseRoofGeos.push(hip);
      } else {
        var gShape = new THREE.Shape();
        gShape.moveTo(-hw * 0.56, 0);
        gShape.lineTo(hw * 0.56, 0);
        gShape.lineTo(0, roofH);
        gShape.closePath();
        var gRoof = new THREE.ExtrudeGeometry(gShape, { depth: hd + 0.7, bevelEnabled: false });
        gRoof.translate(0, hh - 0.05, -(hd + 0.7) * 0.5);
        applyBoxUV(THREE, gRoof, 0.4);
        paintGeometryColor(THREE, gRoof, rCol, 0.84);
        transformGeo(THREE, gRoof, hx, 0, hz, 0, hYaw, 0);
        houseRoofGeos.push(gRoof);
      }
    }

    var hWallsMesh = new THREE.Mesh(mergeBufferGeometriesSimple(THREE, houseWallGeos, true), this.mats.MAT_CONCRETE_WALL);
    hWallsMesh.castShadow = false;
    hWallsMesh.receiveShadow = false;
    this.scene.add(hWallsMesh);

    var hRoofsMesh = new THREE.Mesh(mergeBufferGeometriesSimple(THREE, houseRoofGeos, true), this.mats.MAT_SLATE_ROOF);
    hRoofsMesh.castShadow = false;
    hRoofsMesh.receiveShadow = false;
    this.scene.add(hRoofsMesh);

    var hDarkMesh = new THREE.Mesh(mergeBufferGeometriesSimple(THREE, houseDarkGeos), this.mats.MAT_DARK_RECESS);
    this.scene.add(hDarkMesh);

    // 360度切れ目のない2重の里山・遠山稜線リング（内山 #35593b〜#4f7a53 / 外山 #4e6d75〜#688b92）
    function createRidgeRingGeometry(rInner, rCrest, rOuter, segs, hMin, hMax, baseHex, crestHex, phaseShift) {
      var vArr = [];
      var cArr = [];
      var idx = [];
      var colBase = new THREE.Color(baseHex);
      var colCrest = new THREE.Color(crestHex);

      for (var s = 0; s <= segs; s++) {
        var ang = (s / segs) * Math.PI * 2.0;
        var wave =
          Math.sin(ang * 5.0 + phaseShift) * 0.36 +
          Math.cos(ang * 9.0 - phaseShift * 1.7) * 0.28 +
          Math.sin(ang * 15.0 + 1.1) * 0.18 +
          Math.cos(ang * 3.0 + 0.4) * 0.18;
        var normW = Math.max(0.0, Math.min(1.0, wave * 0.5 + 0.52));
        var crestH = hMin + (hMax - hMin) * normW;
        var rMid = rCrest + Math.sin(ang * 7.0 + phaseShift) * 6.5;

        var ca = Math.cos(ang), sa = Math.sin(ang);
        vArr.push(ca * rInner, -0.5, sa * rInner);
        vArr.push(ca * rMid, crestH, sa * rMid);
        vArr.push(ca * rOuter, -0.5, sa * rOuter);

        cArr.push(colBase.r * 0.80, colBase.g * 0.80, colBase.b * 0.82);
        cArr.push(colCrest.r, colCrest.g, colCrest.b);
        cArr.push(colBase.r * 0.84, colBase.g * 0.84, colBase.b * 0.86);

        if (s < segs) {
          var b = s * 3;
          // 内側斜面・外側斜面ともに上向き法線になるよう頂点順を整合
          idx.push(b, b + 1, b + 3, b + 1, b + 4, b + 3);
          idx.push(b + 1, b + 2, b + 4, b + 2, b + 5, b + 4);
        }
      }
      var rg = new THREE.BufferGeometry();
      rg.setAttribute('position', new THREE.Float32BufferAttribute(vArr, 3));
      rg.setAttribute('color', new THREE.Float32BufferAttribute(cArr, 3));
      rg.setIndex(idx);
      rg.computeVertexNormals();
      return rg;
    }

    var innerHills = createRidgeRingGeometry(154.0, 171.0, 189.0, 96, 12.0, 27.0, 0x35593b, 0x4f7a53, 0.35);
    var outerMtns = createRidgeRingGeometry(208.0, 234.0, 262.0, 96, 23.0, 48.0, 0x4e6d75, 0x688b92, 1.85);
    var ridgesMesh = new THREE.Mesh(mergeBufferGeometriesSimple(THREE, [innerHills, outerMtns], true), this.mats.MAT_DISTANT_TERRAIN);
    ridgesMesh.castShadow = false;
    ridgesMesh.receiveShadow = false;
    this.scene.add(ridgesMesh);

    // 立体積雲 14基（上面暖白 #fffdf7 〜 平坦な雲底陰 #9eb5cc）
    var cloudParts = [];
    var colTop = new THREE.Color(0xfffdf7);
    var colBot = new THREE.Color(0x9eb5cc);

    for (var cl = 0; cl < 14; cl++) {
      var ca = (cl / 14) * Math.PI * 2.0 + seededHash(cl * 17) * 0.22;
      var cr = 132.0 + seededHash(cl * 29) * 92.0;
      var cy = 48.0 + seededHash(cl * 43) * 38.0;
      var cx = Math.cos(ca) * cr;
      var cz = Math.sin(ca) * cr;
      var puffCount = 5 + (cl % 3);
      var cScale = 0.92 + seededHash(cl * 71) * 0.55;

      for (var pf = 0; pf < puffCount; pf++) {
        var puff = getCachedIco(THREE, 2);
        var pFrac = (pf - (puffCount - 1) * 0.5);
        var prx = (9.6 - Math.abs(pFrac) * 1.6) * cScale;
        var pry = (5.2 + (pf === 2 ? 2.9 : 0.6) - Math.abs(pFrac) * 0.7) * cScale;
        var prz = (7.2 - Math.abs(pFrac) * 1.1) * cScale;

        var pPos = puff.attributes.position;
        var pCol = new Float32Array(pPos.count * 3);
        for (var pv = 0; pv < pPos.count; pv++) {
          var vx = pPos.getX(pv), vy = pPos.getY(pv), vz = pPos.getZ(pv);
          var n = 1.0 + 0.16 * Math.sin(vx * 3.4 + pf) * Math.cos(vz * 3.1 + cl);
          var flatB = vy < 0 ? 0.50 : 1.0;
          pPos.setXYZ(pv, vx * prx * n, vy * pry * n * flatB, vz * prz * n);

          var shadeT = Math.max(0.0, Math.min(1.0, vy * 0.60 + 0.46));
          pCol[pv * 3] = colBot.r + (colTop.r - colBot.r) * shadeT;
          pCol[pv * 3 + 1] = colBot.g + (colTop.g - colBot.g) * shadeT;
          pCol[pv * 3 + 2] = colBot.b + (colTop.b - colBot.b) * shadeT;
        }
        puff.setAttribute('color', new THREE.BufferAttribute(pCol, 3));

        var tangX = -Math.sin(ca) * pFrac * 6.8 * cScale;
        var tangZ = Math.cos(ca) * pFrac * 6.8 * cScale;
        var offY = (pf === 2 ? 2.2 : (pf % 2 === 0 ? 0.4 : 1.1)) * cScale;
        puff.translate(cx + tangX, cy + offY, cz + tangZ);
        cloudParts.push(puff);
      }
    }
    this.cloudMesh = new THREE.Mesh(mergeBufferGeometriesSimple(THREE, cloudParts, true), this.mats.MAT_CLOUD_VOLUME);
    this.scene.add(this.cloudMesh);
  };

  World3D.prototype._finalizeStaticAOInstances = function () {
    var THREE = this.THREE;
    var count = this.staticAOEntries.length;
    if (count === 0) return;

    var planeGeo = new THREE.PlaneGeometry(1.0, 1.0);
    planeGeo.rotateX(-Math.PI * 0.5);
    this.staticAOInst = new THREE.InstancedMesh(planeGeo, this.mats.MAT_AO_BOX_INST, count);
    for (var i = 0; i < count; i++) {
      var e = this.staticAOEntries[i];
      this.dummy.position.set(e.x, e.y, e.z);
      this.dummy.rotation.set(0, e.rotY, 0);
      this.dummy.scale.set(e.w, 1.0, e.d);
      this.dummy.updateMatrix();
      this.staticAOInst.setMatrixAt(i, this.dummy.matrix);
    }
    this.scene.add(this.staticAOInst);
  };

  // ==================== 主役 Runner（基準身長 1.52m・非真球頭部・微笑み顔・開いた5本指の手） ====================

  World3D.prototype._buildRunnerRig = function () {
    var THREE = this.THREE;

    this.runnerRoot = new THREE.Group();
    this.runnerBodyPivot = new THREE.Group();
    this.runnerRoot.add(this.runnerBodyPivot);

    // 1. 胴体（LatheGeometry 周分割28 ＋ 胸・背の曲面に沿う湾曲白ゼッケン布パッチ）
    var torsoProfile = [
      [0.001, -0.24],
      [0.156, -0.23],
      [0.182, -0.18],
      [0.166, -0.07],
      [0.196, 0.08],
      [0.214, 0.19],
      [0.182, 0.26],
      [0.092, 0.30],
      [0.001, 0.31]
    ];
    var torsoPts = torsoProfile.map(function (p) { return new THREE.Vector2(p[0], p[1]); });
    var shirtGeo = new THREE.LatheGeometry(torsoPts, 28);
    shirtGeo.scale(1.08, 1.0, 0.80);
    shirtGeo.translate(0, 0.81, 0);
    paintGeometryColor(THREE, shirtGeo, 0xf4f2ec, 0.94);

    // 胴体の曲率に沿わせて湾曲変形させた前後の無地白ゼッケン＆赤縁トリム（文字・数字ゼロ）
    var zekkenF = createCurvedZekkenGeometry(THREE, 0.180, 0.140, 0.007, 0.166, 0.32, 0.55, false);
    zekkenF.translate(0, 0.85, 0);
    paintGeometryColor(THREE, zekkenF, 0xf7f6f0, 0);

    var zFrameF = createCurvedZekkenGeometry(THREE, 0.196, 0.156, 0.005, 0.163, 0.32, 0.55, false);
    zFrameF.translate(0, 0.85, 0);
    paintGeometryColor(THREE, zFrameF, 0xb0140e, 0);

    var zekkenB = createCurvedZekkenGeometry(THREE, 0.180, 0.140, 0.007, -0.166, 0.32, 0.55, true);
    zekkenB.translate(0, 0.85, 0);
    paintGeometryColor(THREE, zekkenB, 0xf7f6f0, 0);

    var zFrameB = createCurvedZekkenGeometry(THREE, 0.196, 0.156, 0.005, -0.163, 0.32, 0.55, true);
    zFrameB.translate(0, 0.85, 0);
    paintGeometryColor(THREE, zFrameB, 0xb0140e, 0);

    var collarRing = new THREE.TorusGeometry(0.086, 0.018, 8, 18);
    collarRing.rotateX(Math.PI * 0.5 + 0.18);
    collarRing.scale(1.05, 0.92, 1.0);
    collarRing.translate(0, 1.095, 0.018);
    paintGeometryColor(THREE, collarRing, 0xb0140e, 0);

    var vNeck = createBeveledMatGeometry(THREE, 0.038, 0.030, 0.072, 0.008, 1, 3);
    transformGeo(THREE, vNeck, 0, 1.015, 0.112, -0.35, 0, 0);
    paintGeometryColor(THREE, vNeck, 0xb0140e, 0);

    var bowKnot = paintGeometryColor(THREE, transformGeo(THREE, createSmoothCapsuleGeometry(THREE, 0.038, 0.038, 0.03, 12, 4), 0, 0.98, -0.168), 0xf59e0b, 0);
    var bowLoopL = paintGeometryColor(THREE, transformGeo(THREE, createSmoothCapsuleGeometry(THREE, 0.036, 0.020, 0.09, 10, 3), 0.065, 0.995, -0.178, 0, 0, -1.15), 0xf59e0b, 0);
    var bowLoopR = paintGeometryColor(THREE, transformGeo(THREE, createSmoothCapsuleGeometry(THREE, 0.036, 0.020, 0.09, 10, 3), -0.065, 0.995, -0.178, 0, 0, 1.15), 0xf59e0b, 0);

    var hipsGeo = createSmoothCapsuleGeometry(THREE, 0.175, 0.165, 0.15, 22, 5);
    hipsGeo.scale(1.12, 0.62, 0.86);
    hipsGeo.translate(0, 0.56, 0);
    paintGeometryColor(THREE, hipsGeo, 0x09132b, 0.85);

    var neckGeo = createSmoothCapsuleGeometry(THREE, 0.060, 0.064, 0.09, 16, 4);
    neckGeo.translate(0, 1.13, 0.01);
    paintGeometryColor(THREE, neckGeo, 0xe8dedc, 0.88);
    var neckMesh = new THREE.Mesh(neckGeo, this.mats.MAT_CHARACTER_SKIN);
    neckMesh.castShadow = false;
    this.runnerBodyPivot.add(neckMesh);

    var torsoAllCloth = mergeBufferGeometriesSimple(THREE, [
      shirtGeo, zekkenF, zekkenB, collarRing, vNeck, zFrameF, zFrameB, bowKnot, bowLoopL, bowLoopR, hipsGeo
    ], true);
    var shirtMesh = new THREE.Mesh(torsoAllCloth, this.mats.MAT_RUNNER_WHITE_SHIRT);
    shirtMesh.castShadow = true;
    shirtMesh.receiveShadow = true;
    this.runnerBodyPivot.add(shirtMesh);

    // 2. 非真球の有機的子ども頭部・血色・上まぶた・キャッチライト付き瞳・元気に微笑む立体口元 (#b8564b)
    this.runnerHeadPivot = new THREE.Group();
    this.runnerHeadPivot.position.set(0, 1.265, 0.018);

    var headSkinMerged = createOrganicChildHeadSkinGeometry(THREE, 0.215, 32, 24);
    // 元気に微笑む立体口元アーク (#b8564b) を頭部メッシュへ結合（ドローコール増ゼロ）
    var smileMouth = new THREE.TorusGeometry(0.036, 0.0068, 7, 14, Math.PI * 0.72);
    smileMouth.rotateZ(Math.PI * 1.14);
    smileMouth.rotateX(0.18);
    smileMouth.translate(0, -0.056, 0.206);
    paintGeometryColor(THREE, smileMouth, 0xc95f54, 0);

    var headWithMouth = mergeBufferGeometriesSimple(THREE, [headSkinMerged, smileMouth], true);
    var headMesh = new THREE.Mesh(headWithMouth, this.mats.MAT_CHARACTER_SKIN);
    headMesh.castShadow = true;
    this.runnerHeadPivot.add(headMesh);

    // 前方湾曲バイザー付き赤体操帽＋白キャッチライト粒
    var capGeo = createVisorCapGeometry(THREE, false);
    transformGeo(THREE, capGeo, 0, 0.042, 0, -0.08, 0, 0);
    paintGeometryColor(THREE, capGeo, 0xb3150f, 0.88);
    var spL = paintGeometryColor(THREE, transformGeo(THREE, new THREE.SphereGeometry(0.0095, 8, 6), 0.085, 0.020, 0.220), 0xffffff, 0);
    var spR = paintGeometryColor(THREE, transformGeo(THREE, new THREE.SphereGeometry(0.0095, 8, 6), -0.069, 0.020, 0.220), 0xffffff, 0);
    var capMesh = new THREE.Mesh(mergeBufferGeometriesSimple(THREE, [capGeo, spL, spR], true), this.mats.MAT_RUNNER_WHITE_SHIRT);
    capMesh.castShadow = true;
    this.runnerHeadPivot.add(capMesh);

    // 立体前髪3房＋襟足4房＋立体アーチ眉＋上まぶたライン＋黒目(14×10分割)
    var browL = new THREE.TorusGeometry(0.032, 0.006, 6, 10, Math.PI * 0.65);
    transformGeo(THREE, browL, 0.078, 0.042, 0.203, -0.1, 0.22, 0.52);
    var browR = new THREE.TorusGeometry(0.032, 0.006, 6, 10, Math.PI * 0.65);
    transformGeo(THREE, browR, -0.078, 0.042, 0.203, -0.1, -0.22, 0.62);

    var lidL = new THREE.TorusGeometry(0.028, 0.0045, 6, 10, Math.PI * 0.72);
    transformGeo(THREE, lidL, 0.077, 0.010, 0.206, 0.05, 0.18, 0.42);
    var lidR = new THREE.TorusGeometry(0.028, 0.0045, 6, 10, Math.PI * 0.72);
    transformGeo(THREE, lidR, -0.077, 0.010, 0.206, 0.05, -0.18, 0.46);

    var hairParts = [
      transformGeo(THREE, createCurvedHairTuft(THREE, 0.105, 0.032, 0.008, 0.022, -0.012), 0.0, 0.125, 0.202, 0.18, 0, 0.08),
      transformGeo(THREE, createCurvedHairTuft(THREE, 0.098, 0.028, 0.008, 0.020, 0.015), 0.068, 0.120, 0.188, 0.16, 0.22, -0.14),
      transformGeo(THREE, createCurvedHairTuft(THREE, 0.098, 0.028, 0.008, 0.020, -0.015), -0.068, 0.120, 0.188, 0.16, -0.22, 0.14),
      transformGeo(THREE, createCurvedHairTuft(THREE, 0.115, 0.038, 0.012, -0.030, 0.018), 0.160, 0.04, -0.10, -0.15, 0.6, 0.16),
      transformGeo(THREE, createCurvedHairTuft(THREE, 0.115, 0.038, 0.012, -0.030, -0.018), -0.160, 0.04, -0.10, -0.15, -0.6, -0.16),
      transformGeo(THREE, createCurvedHairTuft(THREE, 0.125, 0.044, 0.014, -0.038, 0.010), 0.066, 0.02, -0.196, -0.24, 0.15, 0.08),
      transformGeo(THREE, createCurvedHairTuft(THREE, 0.125, 0.044, 0.014, -0.038, -0.010), -0.066, 0.02, -0.196, -0.24, -0.15, -0.08),
      browL, browR, lidL, lidR
    ];
    for (var hpI = 0; hpI < hairParts.length; hpI++) paintGeometryColor(THREE, hairParts[hpI], 0x1a110e, 0);
    hairParts.push(
      paintGeometryColor(THREE, transformGeo(THREE, new THREE.SphereGeometry(0.028, 14, 10), 0.077, 0.008, 0.204, 0, 0, 0, 0.92, 1.12, 0.65), 0x0c0c12, 0),
      paintGeometryColor(THREE, transformGeo(THREE, new THREE.SphereGeometry(0.028, 14, 10), -0.077, 0.008, 0.204, 0, 0, 0, 0.92, 1.12, 0.65), 0x0c0c12, 0)
    );
    var runnerHairMesh = new THREE.Mesh(mergeBufferGeometriesSimple(THREE, hairParts, true), this.mats.MAT_CHARACTER_HAIR);
    runnerHairMesh.castShadow = false;
    this.runnerHeadPivot.add(runnerHairMesh);

    this.runnerBodyPivot.add(this.runnerHeadPivot);

    // 3. 2段関節の腕・半袖カフス・【2-C.1】馬の背を押す「開いた5本指の手のひら」
    var sleeveProfile = [
      [0.088, -0.115],
      [0.092, -0.095],
      [0.083, -0.020],
      [0.072, 0.032],
      [0.001, 0.042]
    ];
    var sleeveGeoRaw = paintGeometryColor(THREE, new THREE.LatheGeometry(sleeveProfile.map(function (p) { return new THREE.Vector2(p[0], p[1]); }), 18), 0xf4f2ec, 0);
    var sleeveCuffGeo = new THREE.TorusGeometry(0.088, 0.012, 7, 18);
    sleeveCuffGeo.rotateX(Math.PI * 0.5);
    sleeveCuffGeo.translate(0, -0.112, 0);
    paintGeometryColor(THREE, sleeveCuffGeo, 0xb0140e, 0);
    var sleeveGeo = mergeBufferGeometriesSimple(THREE, [sleeveGeoRaw, sleeveCuffGeo], true);

    var upperArmGeo = createSmoothCapsuleGeometry(THREE, 0.060, 0.051, 0.19, 16, 5);
    upperArmGeo.translate(0, -0.095, 0);
    paintGeometryColor(THREE, upperArmGeo, 0xffffff, 0);

    var foreArmGeo = createSmoothCapsuleGeometry(THREE, 0.050, 0.041, 0.18, 16, 5);
    foreArmGeo.translate(0, -0.090, 0);
    paintGeometryColor(THREE, foreArmGeo, 0xffffff, 0);

    /**
     * 丸みのある手掌（幅 0.076m）＋ パーに開いた5本のテーパー指カプセル（各 8×3 分割）
     */
    function buildRunnerHandGeo(isLeft) {
      var sideSign = isLeft ? -1 : 1; // 内側（親指側）
      var handParts = [];

      // ふっくらした手掌パッド（幅 0.076m × 長さ 0.068m × 厚み 0.030m）
      var palm = createBeveledMatGeometry(THREE, 0.076, 0.030, 0.064, 0.014, 2, 5);
      palm.translate(0, -0.066, 0);
      handParts.push(palm);

      // 親指（外内側へパーに開く）
      var thumb = createSmoothCapsuleGeometry(THREE, 0.010, 0.014, 0.040, 8, 3);
      transformGeo(THREE, thumb, sideSign * 0.044, -0.044, 0.008, 0.18, 0, sideSign * 0.68);
      handParts.push(thumb);

      // 人差し指・中指・薬指・小指の4本テーパー指カプセル（少しパーに開いた角度）
      var fingerSpecs = [
        { x: sideSign * 0.025, len: 0.043, r0: 0.0105, r1: 0.0078, splay: sideSign * 0.24 },
        { x: sideSign * 0.008, len: 0.048, r0: 0.0110, r1: 0.0080, splay: sideSign * 0.07 },
        { x: -sideSign * 0.009, len: 0.044, r0: 0.0105, r1: 0.0078, splay: -sideSign * 0.09 },
        { x: -sideSign * 0.025, len: 0.036, r0: 0.0092, r1: 0.0068, splay: -sideSign * 0.25 }
      ];
      for (var fi = 0; fi < 4; fi++) {
        var fs = fingerSpecs[fi];
        var fg = createSmoothCapsuleGeometry(THREE, fs.r0, fs.r1, fs.len, 8, 3);
        fg.translate(0, -fs.len * 0.5, 0);
        transformGeo(THREE, fg, fs.x, -0.062, 0.002, -0.10, 0, fs.splay);
        handParts.push(fg);
      }

      var hm = mergeBufferGeometriesSimple(THREE, handParts);
      paintGeometryColor(THREE, hm, 0xfff5f2, 0.94);
      return hm;
    }

    var sideNames = ['L', 'R'];
    for (var sIdx = 0; sIdx < 2; sIdx++) {
      var isL = (sIdx === 0);
      var signX = isL ? 1 : -1;

      var armPivot = new THREE.Group();
      armPivot.position.set(signX * 0.232, 1.015, 0);

      var slMesh = new THREE.Mesh(sleeveGeo, this.mats.MAT_RUNNER_WHITE_SHIRT);
      slMesh.castShadow = false;
      armPivot.add(slMesh);

      var uaMesh = new THREE.Mesh(upperArmGeo, this.mats.MAT_CHARACTER_SKIN);
      uaMesh.castShadow = true;
      armPivot.add(uaMesh);

      var elbowPivot = new THREE.Group();
      elbowPivot.position.set(0, -0.19, 0);
      var faMesh = new THREE.Mesh(foreArmGeo, this.mats.MAT_CHARACTER_SKIN);
      faMesh.castShadow = true;
      elbowPivot.add(faMesh);

      var handPivot = new THREE.Group();
      handPivot.position.set(0, -0.18, 0);
      var handMesh = new THREE.Mesh(buildRunnerHandGeo(isL), this.mats.MAT_CHARACTER_SKIN);
      handMesh.castShadow = true;
      handPivot.add(handMesh);

      elbowPivot.add(handPivot);
      armPivot.add(elbowPivot);
      this.runnerBodyPivot.add(armPivot);

      this['runnerArm' + sideNames[sIdx]] = armPivot;
      this['runnerElbow' + sideNames[sIdx]] = elbowPivot;
      this['runnerHand' + sideNames[sIdx]] = handPivot;
    }

    // 4. 2段関節の脚・【2-C.1】裾折り返し膨らみと布シワを持つ LatheGeometry ハーフパンツ裾・ソックス・運動靴
    var shortLegGeo = createShortsHemLatheGeometry(THREE, 0.098, 0.107, 0.132, 20);
    var thighGeo = createSmoothCapsuleGeometry(THREE, 0.084, 0.068, 0.23, 16, 5);
    thighGeo.translate(0, -0.115, 0);
    paintGeometryColor(THREE, thighGeo, 0xffffff, 0);

    var shinSkinGeo = createSmoothCapsuleGeometry(THREE, 0.067, 0.056, 0.13, 16, 4);
    shinSkinGeo.translate(0, -0.065, 0);
    paintGeometryColor(THREE, shinSkinGeo, 0xffffff, 0);

    var sockTube = createShortsHemLatheGeometry(THREE, 0.059, 0.051, 0.118, 16);
    sockTube.translate(0, -0.114, 0);
    var sockRib = new THREE.TorusGeometry(0.058, 0.008, 7, 16);
    sockRib.rotateX(Math.PI * 0.5);
    sockRib.translate(0, -0.118, 0);
    var sockMerged = paintGeometryColor(THREE, mergeBufferGeometriesSimple(THREE, [sockTube, sockRib]), 0xf4f2ec, 0);

    var shoeParts = createDetailedShoeParts(THREE);
    paintGeometryColor(THREE, shoeParts.sole, 0xf5f2ea, 0);
    paintGeometryColor(THREE, shoeParts.upper, 0xb3150f, 0);
    paintGeometryColor(THREE, shoeParts.strap, 0xfaf9f5, 0);
    var runnerShoeGeo = mergeBufferGeometriesSimple(THREE, [shoeParts.sole, shoeParts.upper, shoeParts.strap], true);
    runnerShoeGeo.translate(0, -0.075, 0.015);

    for (var lIdx = 0; lIdx < 2; lIdx++) {
      var signLX = (lIdx === 0) ? 1 : -1;
      var legPivot = new THREE.Group();
      legPivot.position.set(signLX * 0.112, 0.535, 0);

      var shLegMesh = new THREE.Mesh(shortLegGeo, this.mats.MAT_ATHLETIC_SHORTS);
      shLegMesh.castShadow = false;
      legPivot.add(shLegMesh);

      var thMesh = new THREE.Mesh(thighGeo, this.mats.MAT_CHARACTER_SKIN);
      thMesh.castShadow = true;
      legPivot.add(thMesh);

      var kneePivot = new THREE.Group();
      kneePivot.position.set(0, -0.23, 0);

      var shnMesh = new THREE.Mesh(shinSkinGeo, this.mats.MAT_CHARACTER_SKIN);
      shnMesh.castShadow = true;
      kneePivot.add(shnMesh);

      var skMesh = new THREE.Mesh(sockMerged, this.mats.MAT_RUNNER_WHITE_SHIRT);
      skMesh.castShadow = false;
      kneePivot.add(skMesh);

      var anklePivot = new THREE.Group();
      anklePivot.position.set(0, -0.23, 0);
      var shoeMesh = new THREE.Mesh(runnerShoeGeo, this.mats.MAT_ATHLETIC_SHOE);
      shoeMesh.castShadow = true;
      anklePivot.add(shoeMesh);

      kneePivot.add(anklePivot);
      legPivot.add(kneePivot);
      this.runnerBodyPivot.add(legPivot);

      this['runnerLeg' + sideNames[lIdx]] = legPivot;
      this['runnerKnee' + sideNames[lIdx]] = kneePivot;
      this['runnerAnkle' + sideNames[lIdx]] = anklePivot;
    }

    // 乗算ブレンド 2点靴底コアContact AO
    var aoGeo = new THREE.PlaneGeometry(1.38, 1.38);
    aoGeo.rotateX(-Math.PI * 0.5);
    this.runnerContactAO = new THREE.Mesh(aoGeo, this.mats.MAT_AO_RUNNER);
    this.runnerContactAO.position.y = 0.018;
    this.scene.add(this.runnerContactAO);

    // 【2-D.3】手つき (HAND_PLANTED) 時の手のひら直下・接触クッションリングフィードバック
    var ringGeo = new THREE.RingGeometry(0.065, 0.135, 24);
    ringGeo.rotateX(-Math.PI * 0.5);
    this.handContactRing = new THREE.Mesh(ringGeo, this.mats.MAT_HAND_CONTACT_RING);
    this.handContactRing.visible = false;
    this.scene.add(this.handContactRing);

    // 【2-C.1】コミカル失敗時のぷっくりした立体5角星（Extrudeベベル付きスター3個＋小軌道リング）
    this.dizzyGroup = new THREE.Group();
    var starParts = [];
    var starTemplate = createPlumpStarGeometry(THREE, 0.088, 0.042);
    for (var d = 0; d < 3; d++) {
      var stG = starTemplate.clone();
      var ang = (d / 3) * Math.PI * 2.0;
      transformGeo(THREE, stG, Math.cos(ang) * 0.36, Math.sin(d * 2.1) * 0.03, Math.sin(ang) * 0.36, 0, -ang, 0);
      starParts.push(stG);
    }
    var orbitRing = new THREE.TorusGeometry(0.35, 0.011, 7, 28);
    orbitRing.rotateX(Math.PI * 0.5);
    starParts.push(orbitRing);
    this.dizzyGroup.add(new THREE.Mesh(mergeBufferGeometriesSimple(THREE, starParts), this.mats.MAT_WIND_RIBBON_SCARF));
    this.dizzyGroup.visible = false;
    this.scene.add(this.dizzyGroup);

    this.scene.add(this.runnerRoot);

    // 背中の連鎖風リボン 15節（専用 MAT_WIND_RIBBON_INST で通常 Mesh と完全分離）
    var segGeo = createSmoothCapsuleGeometry(THREE, 0.050, 0.038, 0.28, 12, 4);
    segGeo.rotateX(Math.PI * 0.5);
    this.ribbonInst = new THREE.InstancedMesh(segGeo, this.mats.MAT_WIND_RIBBON_INST, 15);
    this.ribbonInst.castShadow = true;
    this.ribbonInst.frustumCulled = false;
    this.scene.add(this.ribbonInst);
  };

  // ==================== 馬100人の脱マネキン個体差＆体操マット100枚の構築 ====================

  World3D.prototype._buildInstancedHorsesAndMats = function () {
    var THREE = this.THREE;
    var N = this.M.TOTAL_HORSES; // 100
    var i;

    var hairDeck = [];
    var uniDeck = [];
    for (i = 0; i < N; i++) {
      hairDeck.push(Math.floor(i / 20));
      uniDeck.push(i % 3);
    }
    for (i = N - 1; i > 0; i--) {
      var j1 = Math.floor(seededHash(i * 73 + 19) * (i + 1));
      var tmp1 = hairDeck[i]; hairDeck[i] = hairDeck[j1]; hairDeck[j1] = tmp1;
      var j2 = Math.floor(seededHash(i * 97 + 31) * (i + 1));
      var tmp2 = uniDeck[i]; uniDeck[i] = uniDeck[j2]; uniDeck[j2] = tmp2;
    }

    this.horseProfiles = [];
    this.hairBuckets = [[], [], [], [], []];
    this.uniBuckets = [[], [], []];
    this.cappedHorseIndices = [];

    for (i = 0; i < N; i++) {
      var h1 = seededHash(i * 19 + 5);
      var h2 = seededHash(i * 37 + 13);
      var h3 = seededHash(i * 61 + 29);
      var h4 = seededHash(i * 89 + 41);
      var hType = hairDeck[i];
      var uType = uniDeck[i];
      var prof = {
        widthScale: 0.86 + h1 * 0.32,
        headScale: 0.94 + h2 * 0.14,
        stanceSpread: 0.86 + h4 * 0.28,       // 足の左右開きスタンス幅 ±14% 個体差
        headTuckOffset: (h3 - 0.5) * 0.20,    // 頭を丸める角度差 ±0.10 rad
        cheerMotionType: (i + Math.floor(h4 * 3)) % 3, // 応援3パターン分散
        skinHex: SKIN_TONES[Math.floor(h3 * 3) % 3],
        hairHex: HAIR_TONES[(i + Math.floor(h1 * 3)) % 3],
        teamHex: JERSEY_PALETTE[i % JERSEY_PALETTE.length],
        hairType: hType,
        hairSubIdx: this.hairBuckets[hType].length,
        uniType: uType,
        uniSubIdx: this.uniBuckets[uType].length,
        underCapIdx: -1
      };
      this.hairBuckets[hType].push(i);
      this.uniBuckets[uType].push(i);
      if (hType === 0 || hType === 1) {
        prof.underCapIdx = this.cappedHorseIndices.length;
        this.cappedHorseIndices.push(i);
      }
      this.horseProfiles.push(prof);
    }

    this.TORSO_BACK_R = 0.205 * 0.78;

    function buildBaseTorsoLathe() {
      var profile = [
        [0.001, -0.26],
        [0.142, -0.25],
        [0.172, -0.18],
        [0.158, -0.06],
        [0.190, 0.08],
        [0.205, 0.17],
        [0.176, 0.26],
        [0.095, 0.30],
        [0.001, 0.31]
      ];
      var g = new THREE.LatheGeometry(profile.map(function (p) { return new THREE.Vector2(p[0], p[1]); }), 18);
      g.scale(1.08, 1.0, 0.78);
      return g;
    }

    function buildShortSleeves(teamMixBody, teamMixCuff) {
      var slProfile = [
        [0.086, -0.065],
        [0.080, 0.00],
        [0.068, 0.065]
      ];
      var slBase = new THREE.LatheGeometry(slProfile.map(function (p) { return new THREE.Vector2(p[0], p[1]); }), 12);
      applyBoxUV(THREE, slBase, 2.5);
      var slL = slBase.clone();
      transformGeo(THREE, slL, 0.215, 0.20, 0, 0, 0, 0.62);
      tagPartCode(THREE, slL, teamMixBody, 0, 1.0);
      var slR = slBase.clone();
      transformGeo(THREE, slR, -0.215, 0.20, 0, 0, 0, -0.62);
      tagPartCode(THREE, slR, teamMixBody, 0, 1.0);

      var cfL = new THREE.TorusGeometry(0.084, 0.012, 6, 12);
      cfL.rotateX(Math.PI * 0.5);
      transformGeo(THREE, cfL, 0.252, 0.15, 0, 0, 0, 0.62);
      tagPartCode(THREE, cfL, teamMixCuff, 0, 1.0);
      var cfR = new THREE.TorusGeometry(0.084, 0.012, 6, 12);
      cfR.rotateX(Math.PI * 0.5);
      transformGeo(THREE, cfR, -0.252, 0.15, 0, 0, 0, -0.62);
      tagPartCode(THREE, cfR, teamMixCuff, 0, 1.0);
      return [slL, slR, cfL, cfR];
    }

    // 服タイプ1：白ベース体操シャツ＋組カラー襟袖リブ＋曲面無地白ゼッケン組色縁
    var u1Body = tagPartCode(THREE, buildBaseTorsoLathe(), 0.0, 0.0, 1.0);
    var u1Collar = new THREE.TorusGeometry(0.085, 0.018, 7, 16);
    u1Collar.rotateX(Math.PI * 0.5);
    u1Collar.translate(0, 0.295, 0.01);
    tagPartCode(THREE, u1Collar, 1.0, 0.0, 1.0);
    var u1ZekFrame = createCurvedZekkenGeometry(THREE, 0.182, 0.132, 0.005, -0.156, 0.30, 0.52, true, 4, 2);
    u1ZekFrame.translate(0, 0.08, 0);
    tagPartCode(THREE, u1ZekFrame, 1.0, 0.0, 1.0);
    var u1ZekWhite = createCurvedZekkenGeometry(THREE, 0.162, 0.114, 0.007, -0.159, 0.30, 0.52, true, 4, 2);
    u1ZekWhite.translate(0, 0.08, 0);
    tagPartCode(THREE, u1ZekWhite, 0.0, 0.0, 1.0);
    var u1Geo = mergeBufferGeometriesSimple(THREE, [u1Body, u1Collar, u1ZekFrame, u1ZekWhite].concat(buildShortSleeves(0.0, 1.0)));

    // 服タイプ2：組カラー体操シャツ＋白襟リブ＆背中・胸の曲面無地白ゼッケン
    var u2Body = tagPartCode(THREE, buildBaseTorsoLathe(), 1.0, 0.0, 1.0);
    var u2Collar = new THREE.TorusGeometry(0.085, 0.018, 7, 16);
    u2Collar.rotateX(Math.PI * 0.5);
    u2Collar.translate(0, 0.295, 0.01);
    tagPartCode(THREE, u2Collar, 0.0, 0.0, 1.0);
    var u2ZekB = createCurvedZekkenGeometry(THREE, 0.175, 0.125, 0.007, -0.158, 0.30, 0.52, true, 4, 2);
    u2ZekB.translate(0, 0.08, 0);
    tagPartCode(THREE, u2ZekB, 0.0, 0.0, 1.0);
    var u2ZekF = createCurvedZekkenGeometry(THREE, 0.175, 0.125, 0.007, 0.158, 0.30, 0.52, false, 4, 2);
    u2ZekF.translate(0, 0.08, 0);
    tagPartCode(THREE, u2ZekF, 0.0, 0.0, 1.0);
    var u2Geo = mergeBufferGeometriesSimple(THREE, [u2Body, u2Collar, u2ZekB, u2ZekF].concat(buildShortSleeves(1.0, 0.0)));

    // 服タイプ3：裾リブ＆肩白ライン付きジャージ上着
    var u3Body = tagPartCode(THREE, buildBaseTorsoLathe(), 1.0, 0.0, 1.0);
    var u3HemRib = createShortsHemLatheGeometry(THREE, 0.178, 0.184, 0.068, 20);
    u3HemRib.scale(1.08, 1.0, 0.79);
    u3HemRib.translate(0, -0.180, 0);
    tagPartCode(THREE, u3HemRib, 0.0, 1.0, 1.0);
    var u3Stripe = new THREE.TorusGeometry(0.200, 0.016, 6, 20);
    u3Stripe.rotateX(Math.PI * 0.5);
    u3Stripe.scale(1.085, 0.785, 1.0);
    u3Stripe.translate(0, 0.135, 0);
    tagPartCode(THREE, u3Stripe, 0.0, 0.0, 1.0);
    var u3Collar = new THREE.TorusGeometry(0.088, 0.020, 7, 16);
    u3Collar.rotateX(Math.PI * 0.5);
    u3Collar.translate(0, 0.298, 0);
    tagPartCode(THREE, u3Collar, 0.0, 0.0, 1.0);
    var u3Geo = mergeBufferGeometriesSimple(THREE, [u3Body, u3HemRib, u3Stripe, u3Collar].concat(buildShortSleeves(1.0, 0.0)));

    var uniGeos = [u1Geo, u2Geo, u3Geo];
    this.hTorsoInsts = [];
    for (var ut = 0; ut < 3; ut++) {
      var uCount = this.uniBuckets[ut].length;
      var tInst = new THREE.InstancedMesh(uniGeos[ut], this.mats.MAT_HORSE_TORSO_INST, uCount);
      tInst.castShadow = true;
      tInst.receiveShadow = true;
      tInst.frustumCulled = false;
      for (var ui = 0; ui < uCount; ui++) {
        var hIdxU = this.uniBuckets[ut][ui];
        this.tempColor.setHex(this.horseProfiles[hIdxU].teamHex);
        tInst.setColorAt(ui, this.tempColor);
      }
      tInst.instanceColor.needsUpdate = true;
      this.scene.add(tInst);
      this.hTorsoInsts.push(tInst);
    }

    // 濃紺体操ハーフパンツ骨盤部（専用 MAT_HORSE_SHORTS_INST で Runner の MAT_ATHLETIC_SHORTS と分離）
    var hipsGeo = createSmoothCapsuleGeometry(THREE, 0.168, 0.158, 0.15, 18, 5);
    hipsGeo.scale(1.14, 0.56, 0.86);
    this.hHipsInst = new THREE.InstancedMesh(hipsGeo, this.mats.MAT_HORSE_SHORTS_INST, N);
    this.hHipsInst.castShadow = false;
    this.hHipsInst.frustumCulled = false;
    this.scene.add(this.hHipsInst);

    // 【2-C.2】馬100人の頭部：非真球頬張り変形＋頬血色頂点カラー＋黒目＋微笑み立体口元パーツ統合
    var hHeadSkin = createOrganicChildHeadSkinGeometry(THREE, 0.184, 18, 14);
    var hEyeL = new THREE.SphereGeometry(0.022, 10, 8);
    hEyeL.scale(0.92, 1.10, 0.68);
    hEyeL.translate(0.065, 0.010, 0.174);
    paintGeometryColor(THREE, hEyeL, 0x0c0c12, 0);
    var hEyeR = new THREE.SphereGeometry(0.022, 10, 8);
    hEyeR.scale(0.92, 1.10, 0.68);
    hEyeR.translate(-0.065, 0.010, 0.174);
    paintGeometryColor(THREE, hEyeR, 0x0c0c12, 0);

    var hSmile = new THREE.TorusGeometry(0.030, 0.0056, 6, 12, Math.PI * 0.70);
    hSmile.rotateZ(Math.PI * 1.15);
    hSmile.rotateX(0.18);
    hSmile.translate(0, -0.048, 0.176);
    paintGeometryColor(THREE, hSmile, 0x8f3830, 0); // skinHex 乗算時に自然な暖赤微笑み口元になる

    var headFullGeo = mergeBufferGeometriesSimple(THREE, [hHeadSkin, hEyeL, hEyeR, hSmile], true);
    this.hHeadInst = new THREE.InstancedMesh(headFullGeo, this.mats.MAT_HORSE_SKIN_INST, N);
    this.hHeadInst.castShadow = true;
    this.hHeadInst.frustumCulled = false;
    for (i = 0; i < N; i++) {
      this.tempColor.setHex(this.horseProfiles[i].skinHex);
      this.hHeadInst.setColorAt(i, this.tempColor);
    }
    this.hHeadInst.instanceColor.needsUpdate = true;
    this.scene.add(this.hHeadInst);

    // 髪型・帽子 5タイプ（各20人ずつ 5組の InstancedMesh）
    var capForwardGeo = createVisorCapGeometry(THREE, false);
    capForwardGeo.scale(0.88, 0.88, 0.88);
    capForwardGeo.translate(0, 0.032, 0);

    var capBackwardGeo = createVisorCapGeometry(THREE, true);
    capBackwardGeo.scale(0.88, 0.88, 0.88);
    capBackwardGeo.translate(0, 0.032, 0);

    var underCapHairGeo = mergeBufferGeometriesSimple(THREE, [
      transformGeo(THREE, createCurvedHairTuft(THREE, 0.095, 0.028, 0.008, 0.018, 0), 0, 0.105, 0.170, 0.16, 0, 0),
      transformGeo(THREE, createCurvedHairTuft(THREE, 0.088, 0.025, 0.008, 0.016, 0.012), 0.058, 0.10, 0.160, 0.14, 0.2, -0.1),
      transformGeo(THREE, createCurvedHairTuft(THREE, 0.088, 0.025, 0.008, 0.016, -0.012), -0.058, 0.10, 0.160, 0.14, -0.2, 0.1),
      transformGeo(THREE, createCurvedHairTuft(THREE, 0.105, 0.036, 0.012, -0.028, 0), 0.055, 0.02, -0.168, -0.22, 0.1, 0),
      transformGeo(THREE, createCurvedHairTuft(THREE, 0.105, 0.036, 0.012, -0.028, 0), -0.055, 0.02, -0.168, -0.22, -0.1, 0)
    ]);

    function buildHairCrownDome() {
      var d = new THREE.SphereGeometry(0.198, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.62);
      d.rotateX(-0.18);
      d.translate(0, 0.014, -0.008);
      return d;
    }

    var bobParts = [buildHairCrownDome()];
    var bobAngles = [-2.5, -1.75, -1.1, 1.1, 1.75, 2.5, 3.14];
    for (var ba = 0; ba < bobAngles.length; ba++) {
      var angB = bobAngles[ba];
      var bxH = Math.sin(angB) * 0.172;
      var bzH = Math.cos(angB) * 0.172;
      bobParts.push(transformGeo(THREE, createCurvedHairTuft(THREE, 0.165, 0.058, 0.026, -Math.cos(angB) * 0.025, -Math.sin(angB) * 0.025), bxH, 0.08, bzH, 0, angB, 0));
    }
    bobParts.push(transformGeo(THREE, createCurvedHairTuft(THREE, 0.085, 0.045, 0.014, 0.012, 0), 0, 0.12, 0.170, 0.12, 0, 0));
    var typeCBobGeo = mergeBufferGeometriesSimple(THREE, bobParts);

    var twinParts = [
      buildHairCrownDome(),
      transformGeo(THREE, createCurvedHairTuft(THREE, 0.085, 0.032, 0.010, 0.015, 0), 0.04, 0.115, 0.170, 0.15, 0.1, -0.1),
      transformGeo(THREE, createCurvedHairTuft(THREE, 0.085, 0.032, 0.010, 0.015, 0), -0.04, 0.115, 0.170, 0.15, -0.1, 0.1),
      transformGeo(THREE, new THREE.SphereGeometry(0.034, 8, 6), 0.190, 0.075, -0.045),
      transformGeo(THREE, new THREE.SphereGeometry(0.034, 8, 6), -0.190, 0.075, -0.045),
      transformGeo(THREE, createCurvedHairTuft(THREE, 0.21, 0.052, 0.014, -0.05, 0.09), 0.208, 0.075, -0.05, -0.25, 0, 0.58),
      transformGeo(THREE, createCurvedHairTuft(THREE, 0.21, 0.052, 0.014, -0.05, -0.09), -0.208, 0.075, -0.05, -0.25, 0, -0.58)
    ];
    var typeDTwinGeo = mergeBufferGeometriesSimple(THREE, twinParts);

    var ponyParts = [
      buildHairCrownDome(),
      transformGeo(THREE, new THREE.SphereGeometry(0.036, 8, 6), 0, 0.085, -0.194),
      transformGeo(THREE, createCurvedHairTuft(THREE, 0.23, 0.058, 0.014, -0.11, 0.015), 0, 0.095, -0.210, -0.68, 0, 0),
      transformGeo(THREE, createCurvedHairTuft(THREE, 0.095, 0.032, 0.009, 0.022, 0.018), 0.03, 0.125, 0.170, 0.2, 0, -0.18),
      transformGeo(THREE, createCurvedHairTuft(THREE, 0.088, 0.028, 0.009, 0.018, -0.020), -0.045, 0.120, 0.168, 0.18, 0, 0.22)
    ];
    var typeEPonyGeo = mergeBufferGeometriesSimple(THREE, ponyParts);

    var headStyleGeos = [capForwardGeo, capBackwardGeo, typeCBobGeo, typeDTwinGeo, typeEPonyGeo];
    this.hHeadStyleInsts = [];
    for (var ht = 0; ht < 5; ht++) {
      var isCap = (ht === 0 || ht === 1);
      var hMat = isCap ? this.mats.MAT_HORSE_CAP_INST : this.mats.MAT_HORSE_HAIR_INST;
      var hsCount = this.hairBuckets[ht].length;
      var hsInst = new THREE.InstancedMesh(headStyleGeos[ht], hMat, hsCount);
      hsInst.castShadow = true;
      hsInst.frustumCulled = false;
      for (var hi = 0; hi < hsCount; hi++) {
        var hIdxH = this.hairBuckets[ht][hi];
        var pH = this.horseProfiles[hIdxH];
        var cHex = isCap ? ((hIdxH % 5 === 0) ? 0xf5f4ef : pH.teamHex) : pH.hairHex;
        this.tempColor.setHex(cHex);
        hsInst.setColorAt(hi, this.tempColor);
      }
      hsInst.instanceColor.needsUpdate = true;
      this.scene.add(hsInst);
      this.hHeadStyleInsts.push(hsInst);
    }

    this.hUnderCapHairInst = new THREE.InstancedMesh(underCapHairGeo, this.mats.MAT_HORSE_HAIR_INST, this.cappedHorseIndices.length);
    this.hUnderCapHairInst.frustumCulled = false;
    for (var uc = 0; uc < this.cappedHorseIndices.length; uc++) {
      var cHorseIdx = this.cappedHorseIndices[uc];
      this.tempColor.setHex(this.horseProfiles[cHorseIdx].hairHex);
      this.hUnderCapHairInst.setColorAt(uc, this.tempColor);
    }
    this.hUnderCapHairInst.instanceColor.needsUpdate = true;
    this.scene.add(this.hUnderCapHairInst);

    // 関節屈曲四肢（裾折り返しパンツ Lathe ＋ 滑らか肌太もも/すね ＋ リブ白ソックス ＋ 体育館シューズ）
    var hShortCuff = tagPartCode(THREE, transformGeo(THREE, createShortsHemLatheGeometry(THREE, 0.078, 0.085, 0.098, 14), 0, 0.220, -0.01), 0, 1, 0);
    var hThigh = tagPartCode(THREE, createSegmentBetween(THREE, 0, 0.18, -0.01, 0, 0.01, 0.038, 0.070, 0.056, 12, true), 0, 0, 1);
    var hShinSkin = tagPartCode(THREE, createSegmentBetween(THREE, 0, 0.01, 0.038, 0, -0.085, 0.012, 0.054, 0.047, 12, true), 0, 0, 1);
    var hSock = tagPartCode(THREE, createSegmentBetween(THREE, 0, -0.082, 0.013, 0, -0.175, -0.010, 0.049, 0.042, 12, false), 0, 0, 0);
    var hSockRib = new THREE.TorusGeometry(0.048, 0.007, 6, 12);
    hSockRib.rotateX(Math.PI * 0.5);
    hSockRib.translate(0, -0.084, 0.012);
    tagPartCode(THREE, hSockRib, 0, 0, 0);
    var hShoeBody = createBeveledMatGeometry(THREE, 0.096, 0.155, 0.048, 0.022, 1, 4);
    applyBoxUV(THREE, hShoeBody, 3.0);
    hShoeBody.translate(0, -0.220, 0.018);
    tagPartCode(THREE, hShoeBody, 0, 0, 0);
    var hShoeToe = new THREE.SphereGeometry(0.049, 10, 8);
    hShoeToe.scale(0.96, 0.56, 1.05);
    hShoeToe.translate(0, -0.196, 0.086);
    tagPartCode(THREE, hShoeToe, 1, 0, 0);
    var horseBentLegGeo = mergeBufferGeometriesSimple(THREE, [hShortCuff, hThigh, hShinSkin, hSock, hSockRib, hShoeBody, hShoeToe]);

    // 腕ジオメトリ（ピボット原点 y=0 を肩関節中心に合わせた自然回転設計：肩口めり込み・浮き完全解消！）
    var hArmSleeve = tagPartCode(THREE, transformGeo(THREE, createShortsHemLatheGeometry(THREE, 0.062, 0.072, 0.105, 12), 0, 0.02, 0), 0, 0, 0);
    var hArmTrim = new THREE.TorusGeometry(0.071, 0.009, 6, 12);
    hArmTrim.rotateX(Math.PI * 0.5);
    hArmTrim.translate(0, -0.082, 0);
    tagPartCode(THREE, hArmTrim, 1, 0, 0);
    var hUpperA = tagPartCode(THREE, createSegmentBetween(THREE, 0, -0.05, 0, 0, -0.19, 0.030, 0.050, 0.043, 10, true), 0, 0, 1);
    var hForeA = tagPartCode(THREE, createSegmentBetween(THREE, 0, -0.19, 0.030, 0, -0.325, 0.006, 0.042, 0.036, 10, true), 0, 0, 1);
    var hPalm = createBeveledMatGeometry(THREE, 0.064, 0.026, 0.056, 0.014, 1, 4);
    hPalm.translate(0, -0.365, 0.008);
    tagPartCode(THREE, hPalm, 0, 0, 1);
    var hThumb = tagPartCode(THREE, transformGeo(THREE, createSmoothCapsuleGeometry(THREE, 0.009, 0.012, 0.030, 6, 2), 0.030, -0.342, 0.014, 0.2, 0, 0.55), 0, 0, 1);
    var horseBentArmGeo = mergeBufferGeometriesSimple(THREE, [hArmSleeve, hArmTrim, hUpperA, hForeA, hPalm, hThumb]);

    var skinArrLeg = new Float32Array(N * 2 * 3);
    var skinArrArm = new Float32Array(N * 2 * 3);
    for (i = 0; i < N; i++) {
      this.tempColor.setHex(this.horseProfiles[i].skinHex);
      for (var side = 0; side < 2; side++) {
        var idx2 = (i * 2 + side) * 3;
        skinArrLeg[idx2] = skinArrArm[idx2] = this.tempColor.r;
        skinArrLeg[idx2 + 1] = skinArrArm[idx2 + 1] = this.tempColor.g;
        skinArrLeg[idx2 + 2] = skinArrArm[idx2 + 2] = this.tempColor.b;
      }
    }
    horseBentLegGeo.setAttribute('aInstSkin', new THREE.InstancedBufferAttribute(skinArrLeg, 3));
    horseBentArmGeo.setAttribute('aInstSkin', new THREE.InstancedBufferAttribute(skinArrArm, 3));

    this.hLegInst = new THREE.InstancedMesh(horseBentLegGeo, this.mats.MAT_HORSE_LIMB_INST, N * 2);
    this.hArmInst = new THREE.InstancedMesh(horseBentArmGeo, this.mats.MAT_HORSE_LIMB_INST, N * 2);
    this.hLegInst.castShadow = true;
    this.hArmInst.castShadow = true;
    this.hLegInst.frustumCulled = false;
    this.hArmInst.frustumCulled = false;

    for (i = 0; i < N; i++) {
      this.tempColor.setHex(this.horseProfiles[i].teamHex);
      this.hLegInst.setColorAt(i * 2, this.tempColor);
      this.hLegInst.setColorAt(i * 2 + 1, this.tempColor);
      this.hArmInst.setColorAt(i * 2, this.tempColor);
      this.hArmInst.setColorAt(i * 2 + 1, this.tempColor);
    }
    this.hLegInst.instanceColor.needsUpdate = true;
    this.hArmInst.instanceColor.needsUpdate = true;
    this.scene.add(this.hLegInst);
    this.scene.add(this.hArmInst);

    var hAOGeo = new THREE.PlaneGeometry(1.42, 1.42);
    hAOGeo.rotateX(-Math.PI * 0.5);
    this.hAOInst = new THREE.InstancedMesh(hAOGeo, this.mats.MAT_AO_CHAR_INST, N);
    this.hAOInst.frustumCulled = false;
    this.scene.add(this.hAOInst);

    var matGeo = createBeveledMatGeometry(THREE, 2.24, 1.88, 0.14, 0.24);
    this.gymMatInst = new THREE.InstancedMesh(matGeo, this.mats.MAT_GYM_MAT_BLUE, N);
    this.gymMatInst.receiveShadow = true;
    this.gymMatInst.castShadow = false;
    this.gymMatInst.frustumCulled = false;
    this.scene.add(this.gymMatInst);

    var matAOGeo = new THREE.PlaneGeometry(2.68, 2.30);
    matAOGeo.rotateX(-Math.PI * 0.5);
    this.matAOInst = new THREE.InstancedMesh(matAOGeo, this.mats.MAT_AO_MAT_INST, N);
    this.matAOInst.frustumCulled = false;
    this.scene.add(this.matAOInst);
  };

  World3D.prototype._buildAccumulationProps = function () {
    var THREE = this.THREE;

    // トラック内縁 (r = 38.2m) の運動会風車ポール 40基（専用 MAT_BRUSHED_METAL_INST / MAT_WIND_RIBBON_INST 使用）
    this.pinwheelCount = 40;
    var poleGeo = createSmoothCapsuleGeometry(THREE, 0.028, 0.036, 1.16, 10, 4);
    var rotorGeo = createPinwheelRotorGeometry(THREE);

    this.pinPoleInst = new THREE.InstancedMesh(poleGeo, this.mats.MAT_BRUSHED_METAL_INST, this.pinwheelCount);
    this.pinRotorInst = new THREE.InstancedMesh(rotorGeo, this.mats.MAT_WIND_RIBBON_INST, this.pinwheelCount);
    this.pinPoleInst.castShadow = false;
    this.pinRotorInst.castShadow = false;
    this.pinRotorInst.frustumCulled = false;

    this.pinwheelAngles = new Float32Array(this.pinwheelCount);
    for (var i = 0; i < this.pinwheelCount; i++) {
      var a = (i / this.pinwheelCount) * Math.PI * 2.0;
      var pr = 38.20;
      var px = Math.cos(a) * pr, pz = Math.sin(a) * pr;
      this.dummy.position.set(px, 0.58, pz);
      this.dummy.rotation.set(0, -a, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.pinPoleInst.setMatrixAt(i, this.dummy.matrix);
      this._addStaticAO(px, pz, 0.34, 0.34, 0, 0.010);
    }
    this.scene.add(this.pinPoleInst);
    this.scene.add(this.pinRotorInst);

    // 蓄積③：踏み切り足跡花びら (MAT_FOOTSTEP_INST 全240インスタンス色初期化)
    this.maxFootsteps = 240;
    var stepMarkGeo = createBeveledMatGeometry(THREE, 0.42, 0.28, 0.018, 0.10, 1, 4);
    this.footstepInst = new THREE.InstancedMesh(stepMarkGeo, this.mats.MAT_FOOTSTEP_INST, this.maxFootsteps);
    this.footstepInst.frustumCulled = false;
    this.dummy.scale.set(0, 0, 0);
    this.dummy.updateMatrix();
    this.tempColor.setHex(0xffffff);
    for (var f = 0; f < this.maxFootsteps; f++) {
      this.footstepInst.setMatrixAt(f, this.dummy.matrix);
      this.footstepInst.setColorAt(f, this.tempColor);
    }
    this.footstepInst.instanceColor.needsUpdate = true;
    this.scene.add(this.footstepInst);

    // 【2-C.4】切れ込み＆反り付き桜花びらパーティクル 120枚（専用 MAT_PETAL_INST で桜桃・山吹・珊瑚・暖白の4色 setColorAt）
    this.maxPetals = 120;
    var petalGeo = createSakuraPetalGeometry(THREE);
    this.petalInst = new THREE.InstancedMesh(petalGeo, this.mats.MAT_PETAL_INST, this.maxPetals);
    this.petalInst.frustumCulled = false;
    for (var p = 0; p < this.maxPetals; p++) {
      this.petalParticles.push({
        active: false,
        x: 0, y: -10, z: 0,
        vx: 0, vy: 0, vz: 0,
        life: 0, maxLife: 1.5,
        rot: p * 0.5
      });
      this.petalInst.setMatrixAt(p, this.dummy.matrix);
      this.tempColor.setHex(PETAL_PALETTE[p % PETAL_PALETTE.length]);
      this.petalInst.setColorAt(p, this.tempColor);
    }
    this.petalInst.instanceColor.needsUpdate = true;
    this.scene.add(this.petalInst);
  };

  World3D.prototype.spawnPetalBurst = function (worldX, worldY, worldZ, count) {
    var spawned = 0;
    for (var i = 0; i < this.petalParticles.length && spawned < count; i++) {
      var pt = this.petalParticles[i];
      if (!pt.active) {
        var ang = (spawned / count) * Math.PI * 2.0 + Math.random() * 0.5;
        var spd = 1.6 + Math.random() * 2.8;
        pt.active = true;
        pt.x = worldX;
        pt.y = worldY;
        pt.z = worldZ;
        pt.vx = Math.cos(ang) * spd;
        pt.vy = 2.4 + Math.random() * 2.6;
        pt.vz = Math.sin(ang) * spd;
        pt.life = 0;
        pt.maxLife = 1.15 + Math.random() * 0.85;
        spawned++;
      }
    }
  };

  World3D.prototype.addCameraOrbit = function (deltaYaw, deltaPitch) {
    this.userYawOffset = Math.max(-1.15, Math.min(1.15, this.userYawOffset + deltaYaw));
    this.userPitchOffset = Math.max(-0.28, Math.min(0.55, this.userPitchOffset + deltaPitch));
  };

  // ==================== フレーム同期＆レンダリング ====================

  World3D.prototype.syncAndRender = function (sim, dt) {
    var M = this.M.MechanismSimulator;
    var r = sim.runner;
    var t = sim.time;

    this.sharedUniforms.uTime.value = t;

    // ビオトープ水面のさざ波流動
    this.tex.rippledWater.map.offset.x = (t * 0.022) % 1;
    this.tex.rippledWater.map.offset.y = (t * 0.016) % 1;
    this.tex.rippledWater.normalMap.offset.x = (-t * 0.018) % 1;

    // 立体積雲の緩やかな周回移動
    if (this.cloudMesh) {
      this.cloudMesh.rotation.y = t * 0.004;
    }

    // 掲揚塔の3枚結合旗の風なびき変形
    if (this.flagsMergedMesh && this.flagAnimMeta) {
      var fAttr = this.flagsMergedMesh.geometry.attributes.position;
      for (var fi = 0; fi < this.flagAnimMeta.length; fi++) {
        var fm = this.flagAnimMeta[fi];
        var baseArr = fm.baseLocal;
        for (var fv = 0; fv < fm.count; fv++) {
          var bx = baseArr[fv * 3];
          var by = baseArr[fv * 3 + 1] - Math.max(0.0, bx / 1.36) * 0.05;
          var bz = Math.sin(t * 4.2 - bx * 4.6 + fm.phase) * 0.14 * Math.max(0.0, bx / 1.36);
          var wxF = fm.ox + bx * fm.cosY + bz * fm.sinY;
          var wzF = fm.oz - bx * fm.sinY + bz * fm.cosY;
          fAttr.setXYZ(fm.startVert + fv, wxF, fm.oy + by, wzF);
        }
      }
      fAttr.needsUpdate = true;
    }

    // 頭上ガーランド三角小旗 36枚の軽やかなそよ風揺れ
    if (this.garlandMergedMesh && this.garlandAnimMeta) {
      var gAttr = this.garlandMergedMesh.geometry.attributes.position;
      for (var gi = 0; gi < this.garlandAnimMeta.length; gi++) {
        var gm = this.garlandAnimMeta[gi];
        var gBase = gm.baseLocal;
        var flutter = Math.sin(t * 3.6 + gm.phase) * 0.11 + Math.cos(t * 2.3 + gm.phase * 0.7) * 0.04;
        for (var gv = 0; gv < gm.count; gv++) {
          var ly = gBase[gv * 3 + 1];
          var lz = gBase[gv * 3 + 2];
          var dropFrac = Math.min(1.0, Math.max(0.0, -ly / 0.54));
          var lx = flutter * dropFrac * dropFrac;
          var wxG = gm.ox + lx * gm.cosY + lz * gm.sinY;
          var wzG = gm.oz - lx * gm.sinY + lz * gm.cosY;
          gAttr.setXYZ(gm.startVert + gv, wxG, gm.oy + ly + lx * lx * 0.25, wzG);
        }
      }
      gAttr.needsUpdate = true;
    }

    // 【筆頭仕様】段階1→4の太陽方位 (sunAzim = -0.85 rad)・高度 [48°, 40°, 32°, 24°]・強度 2.35→2.45・空フォグ同期
    var stg = this.M.getStageForHorse(Math.min(99, sim.currentHorseIndex));
    var warmMix = (stg.id - 1) / 3.0;

    this.mats.MAT_SKY_DOME.uniforms.horizonColor.value.setRGB(
      0.941 + warmMix * 0.035,
      0.875 - warmMix * 0.065,
      0.776 - warmMix * 0.115
    );
    this.mats.MAT_SKY_DOME.uniforms.midColor.value.setRGB(
      0.463 + warmMix * 0.10,
      0.706 - warmMix * 0.06,
      0.925 - warmMix * 0.11
    );
    this.scene.fog.color.copy(this.mats.MAT_SKY_DOME.uniforms.horizonColor.value);

    var sunElevDeg = [48.0, 40.0, 32.0, 24.0][Math.max(0, Math.min(3, stg.id - 1))];
    var sunElevRad = sunElevDeg * (Math.PI / 180.0);
    var sunAzim = -0.85; // 開始カメラの右後方斜め上からの順光〜3/4斜光（校舎・体育館・主役・トラック全面に昼の陽光）
    var sunHoriz = Math.cos(sunElevRad);
    var sunDirX = Math.cos(sunAzim) * sunHoriz;
    var sunDirY = Math.sin(sunElevRad);
    var sunDirZ = Math.sin(sunAzim) * sunHoriz;
    this.sharedUniforms.uSunDir.value.set(sunDirX, sunDirY, sunDirZ).normalize();

    this.sunLight.color.setRGB(
      1.0,
      0.965 - warmMix * 0.14,
      0.890 - warmMix * 0.26
    );
    this.sunLight.intensity = 2.35 + warmMix * 0.10;

    // 主役 Runner の2段関節フルリグ姿勢更新
    var rw = M.trackToWorld(r.s, r.l, r.y);
    this.runnerRoot.position.set(rw.x, rw.y, rw.z);
    this.runnerRoot.rotation.set(0, rw.heading, 0);

    var crouchOffset = -r.crouchDepth * 0.17;
    this.runnerBodyPivot.position.set(0, crouchOffset, 0);
    this.runnerBodyPivot.rotation.set(r.pitch + r.crouchDepth * 0.25, 0, r.roll);
    this.runnerHeadPivot.rotation.set(-r.crouchDepth * 0.18, 0, 0);

    this.dizzyGroup.visible = false;
    this.handContactRing.visible = false;

    if (r.phase === 'RUNNING_CHARGE') {
      var sw = Math.sin(r.strideCycle);
      var cw = Math.cos(r.strideCycle);
      this.runnerArmL.rotation.set(-sw * 0.88 + 0.18, 0, 0.10);
      this.runnerArmR.rotation.set(sw * 0.88 + 0.18, 0, -0.10);
      this.runnerElbowL.rotation.set(-1.05 - Math.max(0, sw) * 0.22, 0, 0);
      this.runnerElbowR.rotation.set(-1.05 - Math.max(0, -sw) * 0.22, 0, 0);
      this.runnerHandL.rotation.set(0.15, 0, 0);
      this.runnerHandR.rotation.set(0.15, 0, 0);

      var kneeBendL = Math.max(0.08, (-cw * 0.5 + 0.5) * 0.95);
      var kneeBendR = Math.max(0.08, (cw * 0.5 + 0.5) * 0.95);
      this.runnerLegL.rotation.set(-sw * 0.82 - kneeBendL * 0.32, 0, 0);
      this.runnerLegR.rotation.set(sw * 0.82 - kneeBendR * 0.32, 0, 0);
      this.runnerKneeL.rotation.set(kneeBendL, 0, 0);
      this.runnerKneeR.rotation.set(kneeBendR, 0, 0);
      this.runnerAnkleL.rotation.set(-sw * 0.25, 0, 0);
      this.runnerAnkleR.rotation.set(sw * 0.25, 0, 0);
    } else if (r.phase === 'AIR_APPROACH') {
      // 5本指を開いた両手を前方馬の背へ伸ばすアプローチ姿勢
      var reachA = -1.26 - r.armReach * 0.45;
      this.runnerArmL.rotation.set(reachA, 0, 0.14);
      this.runnerArmR.rotation.set(reachA, 0, -0.14);
      this.runnerElbowL.rotation.set(-0.22, 0, 0);
      this.runnerElbowR.rotation.set(-0.22, 0, 0);
      this.runnerHandL.rotation.set(0.48, 0, 0);
      this.runnerHandR.rotation.set(0.48, 0, 0);

      this.runnerLegL.rotation.set(0.18, 0, r.legSpread * 0.72);
      this.runnerLegR.rotation.set(0.18, 0, -r.legSpread * 0.72);
      this.runnerKneeL.rotation.set(0.38, 0, 0);
      this.runnerKneeR.rotation.set(0.38, 0, 0);
      this.runnerAnkleL.rotation.set(0.22, 0, 0);
      this.runnerAnkleR.rotation.set(0.22, 0, 0);
    } else if (r.phase === 'HAND_PLANTED') {
      // 開いた5本指の手のひらを馬の背中頂点 (effectiveBackHeight) にピタリと接地＆接触リング表示
      var pPitch = r.pitch;
      var activeH = sim.getActiveHorse();
      this.runnerBodyPivot.rotation.set(pPitch, 0, r.roll);
      this.runnerHeadPivot.rotation.set(-pPitch * 0.45, 0, 0);

      this.runnerArmL.rotation.set(-pPitch - 0.42, 0, 0.12);
      this.runnerArmR.rotation.set(-pPitch - 0.42, 0, -0.12);
      this.runnerElbowL.rotation.set(-0.24, 0, 0);
      this.runnerElbowR.rotation.set(-0.24, 0, 0);
      this.runnerHandL.rotation.set(0.76, 0, 0);
      this.runnerHandR.rotation.set(0.76, 0, 0);

      if (activeH) {
        var palmRelY = 1.015 * Math.cos(pPitch) - 0.358;
        this.runnerBodyPivot.position.y = (activeH.effectiveBackHeight - rw.y) - palmRelY;

        var ahw = M.trackToWorld(activeH.s + activeH.leanOffsetS, activeH.l, 0);
        var ringPulse = 0.95 + activeH.backCompression * 0.55;
        this.handContactRing.visible = true;
        this.handContactRing.position.set(ahw.x, activeH.effectiveBackHeight + 0.008, ahw.z);
        this.handContactRing.scale.set(ringPulse, 1.0, ringPulse);
        this.mats.MAT_HAND_CONTACT_RING.opacity = Math.max(0.25, 0.68 - sim.input.handHoldDuration * 0.75);
      }

      var plantSpread = Math.max(0.45, r.legSpread * 0.92);
      this.runnerLegL.rotation.set(-0.48, 0, plantSpread);
      this.runnerLegR.rotation.set(-0.48, 0, -plantSpread);
      this.runnerKneeL.rotation.set(0.14, 0, 0);
      this.runnerKneeR.rotation.set(0.14, 0, 0);
      this.runnerAnkleL.rotation.set(0.28, 0, 0);
      this.runnerAnkleR.rotation.set(0.28, 0, 0);
    } else if (r.phase === 'VAULT_FLIGHT' || r.phase === 'MAT_BOUNCE_FLIGHT') {
      var spread = Math.max(0.46, r.legSpread * 1.02);
      this.runnerLegL.rotation.set(-0.28, 0, spread);
      this.runnerLegR.rotation.set(-0.28, 0, -spread);
      this.runnerKneeL.rotation.set(0.05, 0, 0);
      this.runnerKneeR.rotation.set(0.05, 0, 0);
      this.runnerAnkleL.rotation.set(0.35, 0, 0);
      this.runnerAnkleR.rotation.set(0.35, 0, 0);

      this.runnerArmL.rotation.set(-0.92, 0, 0.72);
      this.runnerArmR.rotation.set(-0.92, 0, -0.72);
      this.runnerElbowL.rotation.set(-0.28, 0, 0);
      this.runnerElbowR.rotation.set(-0.28, 0, 0);
      this.runnerHandL.rotation.set(0.18, 0, 0);
      this.runnerHandR.rotation.set(0.18, 0, 0);
    } else if (r.phase === 'FAIL_SKID_STOP') {
      var kick = Math.sin(r.comicalTimer * 14.0) * 0.45;
      this.runnerBodyPivot.position.y = -0.34;
      this.runnerBodyPivot.rotation.set(Math.PI * 0.46, 0, Math.sin(r.comicalTimer * 6.0) * 0.08);
      this.runnerLegL.rotation.set(0.25, 0, 0.18);
      this.runnerLegR.rotation.set(0.25, 0, -0.18);
      this.runnerKneeL.rotation.set(0.55 + kick, 0, 0);
      this.runnerKneeR.rotation.set(0.55 - kick, 0, 0);
      this.runnerArmL.rotation.set(-2.1, 0, 0.42);
      this.runnerArmR.rotation.set(-2.1, 0, -0.42);
      this.runnerElbowL.rotation.set(-0.5, 0, 0);
      this.runnerElbowR.rotation.set(-0.5, 0, 0);
      this.dizzyGroup.visible = true;
      this.dizzyGroup.position.set(rw.x, 0.94, rw.z);
      this.dizzyGroup.rotation.y = t * 4.5;
    } else if (r.phase === 'FAIL_PERCH_STOP') {
      if (r.vaultStyle === 'BELLY_SEESAW') {
        var seesaw = Math.sin(r.comicalTimer * 5.5) * 0.26;
        this.runnerBodyPivot.position.y = -0.44;
        this.runnerBodyPivot.rotation.set(Math.PI * 0.48 + seesaw, 0, 0);
        this.runnerLegL.rotation.set(0.18, 0, 0.36);
        this.runnerLegR.rotation.set(0.18, 0, -0.36);
        this.runnerKneeL.rotation.set(0.35, 0, 0);
        this.runnerKneeR.rotation.set(0.35, 0, 0);
        this.runnerArmL.rotation.set(-1.35, 0, 0.55);
        this.runnerArmR.rotation.set(-1.35, 0, -0.55);
        this.runnerElbowL.rotation.set(-0.4, 0, 0);
        this.runnerElbowR.rotation.set(-0.4, 0, 0);
      } else {
        var wiggle = Math.sin(r.comicalTimer * 15.0) * 0.50;
        this.runnerBodyPivot.position.y = 0.62;
        this.runnerBodyPivot.rotation.set(Math.PI * 0.88, 0, Math.sin(r.comicalTimer * 5.0) * 0.15);
        this.runnerLegL.rotation.set(wiggle, 0, 0.24);
        this.runnerLegR.rotation.set(-wiggle, 0, -0.24);
        this.runnerKneeL.rotation.set(0.3, 0, 0);
        this.runnerKneeR.rotation.set(0.3, 0, 0);
        this.runnerArmL.rotation.set(-0.45, 0, 0.32);
        this.runnerArmR.rotation.set(-0.45, 0, -0.32);
      }
      this.dizzyGroup.visible = true;
      this.dizzyGroup.position.set(rw.x, 1.56, rw.z);
      this.dizzyGroup.rotation.y = t * 4.5;
    } else if (r.phase === 'CELEBRATE_100') {
      var jumpJoy = Math.abs(Math.sin(t * 5.2)) * 0.48;
      this.runnerRoot.position.y = jumpJoy;
      this.runnerBodyPivot.rotation.set(0, t * 1.8, 0);
      this.runnerArmL.rotation.set(-2.65, 0, 0.38);
      this.runnerArmR.rotation.set(-2.65, 0, -0.38);
      this.runnerElbowL.rotation.set(-0.25, 0, 0);
      this.runnerElbowR.rotation.set(-0.25, 0, 0);
      this.runnerLegL.rotation.set(0, 0, 0.22);
      this.runnerLegR.rotation.set(0, 0, -0.22);
      this.runnerKneeL.rotation.set(0.12, 0, 0);
      this.runnerKneeR.rotation.set(0.12, 0, 0);
    } else {
      var breath = Math.sin(t * 3.8) * 0.025;
      this.runnerBodyPivot.position.y = breath;
      this.runnerLegL.rotation.set(-0.06, 0, 0.05);
      this.runnerLegR.rotation.set(0.06, 0, -0.05);
      this.runnerKneeL.rotation.set(0.08, 0, 0);
      this.runnerKneeR.rotation.set(0.08, 0, 0);
      this.runnerAnkleL.rotation.set(0, 0, 0);
      this.runnerAnkleR.rotation.set(0, 0, 0);
      this.runnerArmL.rotation.set(0.18, 0, 0.12);
      this.runnerArmR.rotation.set(-0.12, 0, -0.12);
      this.runnerElbowL.rotation.set(-0.38, 0, 0);
      this.runnerElbowR.rotation.set(-0.38, 0, 0);
      this.runnerHandL.rotation.set(0.10, 0, 0);
      this.runnerHandR.rotation.set(0.10, 0, 0);
    }

    // 主役 乗算Contact AO：高度に応じた強度減衰 (uRunnerAOStrength)、半径拡大、太陽逆方向スライド
    var hAir = Math.max(0.0, this.runnerRoot.position.y);
    this.sharedUniforms.uRunnerAOStrength.value = 0.94 / (1.0 + hAir * 1.5);
    var aoRadius = 1.02 + hAir * 0.36;
    var slideDist = hAir * 0.45;
    var horizLen = Math.max(0.01, Math.hypot(sunDirX, sunDirZ));
    this.runnerContactAO.position.set(
      rw.x - (sunDirX / horizLen) * slideDist,
      0.018,
      rw.z - (sunDirZ / horizLen) * slideDist
    );
    this.runnerContactAO.rotation.set(0, rw.heading, 0);
    this.runnerContactAO.scale.set(aoRadius, 1.0, aoRadius);

    this._updateDynamicCamera(sim, rw, dt, t);

    // 【2-D.1】シャドウカメラ (96m×96m) のターゲットをカメラ視線前方へ 16m オフセットして近景〜中景遊具・朝礼台・樹木まで実シャドウを描画
    var camFwdX = this.camLook.x - this.camPos.x;
    var camFwdZ = this.camLook.z - this.camPos.z;
    var camFwdLen = Math.hypot(camFwdX, camFwdZ);
    if (camFwdLen > 1e-4) {
      camFwdX /= camFwdLen;
      camFwdZ /= camFwdLen;
    } else {
      camFwdX = 0.0;
      camFwdZ = 1.0;
    }
    var shadTx = rw.x + camFwdX * 16.0;
    var shadTz = rw.z + camFwdZ * 16.0;

    this.sunLight.position.set(
      shadTx + sunDirX * 78.0,
      sunDirY * 78.0,
      shadTz + sunDirZ * 78.0
    );
    this.sunLight.target.position.set(shadTx, 0, shadTz);
    this.sunLight.target.updateMatrixWorld();

    // 逆光リム／フィル補助光 (target を rw に同期)
    this.rimLight.position.set(
      rw.x - sunDirX * 42.0,
      19.0,
      rw.z - sunDirZ * 42.0
    );
    this.rimLight.target.position.set(rw.x, 1.0, rw.z);
    this.rimLight.target.updateMatrixWorld();

    // 背中の連鎖風リボン15節の物理追従
    var activeSegs = Math.min(15, 2 + sim.chainCount);
    this.ribbonNodes[0].set(
      rw.x - Math.sin(rw.heading) * 0.17,
      this.runnerRoot.position.y + this.runnerBodyPivot.position.y + 0.98,
      rw.z - Math.cos(rw.heading) * 0.17
    );
    for (var rn = 1; rn < this.ribbonNodes.length; rn++) {
      var prev = this.ribbonNodes[rn - 1];
      var cur = this.ribbonNodes[rn];
      cur.x += (prev.x - cur.x) * Math.min(1, dt * 18);
      cur.y += (prev.y + Math.sin(t * 9.0 + rn * 0.6) * 0.035 - cur.y) * Math.min(1, dt * 16);
      cur.z += (prev.z - cur.z) * Math.min(1, dt * 18);

      if (rn <= activeSegs) {
        this.dummy.position.copy(cur);
        this.dummy.lookAt(prev);
        var tap = 1.0 - (rn / 18.0) * 0.45;
        this.dummy.scale.set(tap, tap, 1.05);
      } else {
        this.dummy.scale.set(0, 0, 0);
      }
      this.dummy.updateMatrix();
      this.ribbonInst.setMatrixAt(rn - 1, this.dummy.matrix);
    }
    this.ribbonInst.instanceMatrix.needsUpdate = true;

    this._updateAll100Horses(sim, t);
    this._updateAccumulationVisuals(sim, dt, t);

    this.renderer.render(this.scene, this.camera);
  };

  World3D.prototype._updateAll100Horses = function (sim, t) {
    var M = this.M.MechanismSimulator;
    var horses = sim.horses;
    var curIdx = sim.currentHorseIndex;
    var chainWave = Math.min(1.0, sim.chainCount / 8.0);
    var celebrateAll = (sim.runner.phase === 'CELEBRATE_100');
    var handPlantedNow = (sim.runner.phase === 'HAND_PLANTED');

    for (var i = 0; i < horses.length; i++) {
      var h = horses[i];
      var prof = this.horseProfiles[i];
      var wx, wy, wz, heading, bentMode, bounceY, duck, tumble;

      if (h.state === 'PARADE_CHEER') {
        var trk = M.trackToWorld(h.s, h.l, 0);
        var slot = M.getParadeWorldSlot(h.paradeSlot);
        var p = h.paradeProgress;
        var ease = p * p * (3.0 - 2.0 * p);

        wx = trk.x + (slot.x - trk.x) * ease;
        wz = trk.z + (slot.z - trk.z) * ease;
        var cheerAmp = celebrateAll ? 0.42 : (prof.cheerMotionType === 2 ? 0.05 + chainWave * 0.12 : 0.10 + chainWave * 0.22);
        var cheerFreq = celebrateAll ? 6.2 : (3.9 + (i % 3) * 0.45 + chainWave * 2.4);
        bounceY = (p < 1.0)
          ? Math.abs(Math.sin(p * Math.PI * 4.0)) * 0.22
          : Math.max(0.0, Math.sin(t * cheerFreq + h.cheerPhase)) * cheerAmp;
        wy = bounceY;
        heading = celebrateAll ? (slot.facingAngle + Math.sin(t * 2.0 + i) * 0.3) : slot.facingAngle;
        bentMode = false;
        duck = 0;
        tumble = false;

        this.dummy.scale.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.gymMatInst.setMatrixAt(i, this.dummy.matrix);
        this.matAOInst.setMatrixAt(i, this.dummy.matrix);
      } else if (i < curIdx + 22) {
        var hw = M.trackToWorld(h.s + h.leanOffsetS, h.l, 0);
        wx = hw.x;
        wy = 0;
        wz = hw.z;
        heading = hw.heading;
        bentMode = (h.state !== 'TUMBLE_LAUGH');
        duck = h.duckAmount;
        tumble = (h.state === 'TUMBLE_LAUGH');

        var mw = M.trackToWorld(h.s + h.mat.offsetS, h.l, 0);
        var mComp = h.mat.compression;
        this.dummy.position.set(mw.x, 0.008, mw.z);
        this.dummy.rotation.set(0, mw.heading, 0);
        this.dummy.scale.set(1.0 + mComp * 0.14, Math.max(0.38, 1.0 - mComp * 0.55), 1.0 + mComp * 0.14);
        this.dummy.updateMatrix();
        this.gymMatInst.setMatrixAt(i, this.dummy.matrix);

        this.dummy.position.set(mw.x, 0.006, mw.z);
        this.dummy.rotation.set(0, mw.heading, 0);
        this.dummy.scale.set(1.02 + mComp * 0.12, 1.0, 1.02 + mComp * 0.12);
        this.dummy.updateMatrix();
        this.matAOInst.setMatrixAt(i, this.dummy.matrix);
      } else {
        var waitAngle = ((i - 22) / 78.0) * Math.PI * 2.0 + 0.35;
        var waitRad = this.M.TRACK_RADIUS + 4.35 + (i % 2) * 0.85;
        wx = Math.cos(waitAngle) * waitRad;
        wz = Math.sin(waitAngle) * waitRad;
        wy = (prof.cheerMotionType === 0)
          ? Math.max(0.0, Math.sin(t * 2.9 + h.cheerPhase)) * 0.07
          : Math.max(0.0, Math.sin(t * 2.4 + h.cheerPhase)) * 0.03;
        heading = -waitAngle - Math.PI * 0.5;
        bentMode = false;
        duck = 0;
        tumble = false;

        this.dummy.scale.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.gymMatInst.setMatrixAt(i, this.dummy.matrix);
        this.matAOInst.setMatrixAt(i, this.dummy.matrix);
      }

      var sc = h.bodyScale * (h.baseBackHeight / 0.94);
      var wSc = prof.widthScale;
      var hSc = prof.headScale;
      var sinH = Math.sin(heading);
      var cosH = Math.cos(heading);

      var aoSpread = sc * (1.02 + wy * 0.3);
      this.dummy.position.set(wx, 0.014, wz);
      this.dummy.rotation.set(0, heading, 0);
      this.dummy.scale.set(aoSpread * wSc, 1.0, aoSpread);
      this.dummy.updateMatrix();
      this.hAOInst.setMatrixAt(i, this.dummy.matrix);

      var torsoInst = this.hTorsoInsts[prof.uniType];
      var torsoSub = prof.uniSubIdx;
      var hairInst = this.hHeadStyleInsts[prof.hairType];
      var hairSub = prof.hairSubIdx;

      if (tumble) {
        var rock = Math.sin(t * 7.0) * 0.22;
        this.dummy.position.set(wx, 0.34 * sc, wz);
        this.dummy.rotation.set(-0.65 + rock, heading + 0.4, 0.25);
        this.dummy.scale.set(sc * wSc, sc, sc * wSc);
        this.dummy.updateMatrix();
        torsoInst.setMatrixAt(torsoSub, this.dummy.matrix);

        this.dummy.position.set(wx, 0.17 * sc, wz);
        this.dummy.updateMatrix();
        this.hHipsInst.setMatrixAt(i, this.dummy.matrix);

        this.dummy.position.set(wx + sinH * 0.14, 0.68 * sc, wz + cosH * 0.14);
        this.dummy.rotation.set(rock, heading, 0);
        this.dummy.scale.set(sc * hSc, sc * hSc, sc * hSc);
        this.dummy.updateMatrix();
        this.hHeadInst.setMatrixAt(i, this.dummy.matrix);
        hairInst.setMatrixAt(hairSub, this.dummy.matrix);
        if (prof.underCapIdx >= 0) this.hUnderCapHairInst.setMatrixAt(prof.underCapIdx, this.dummy.matrix);

        for (var tb = 0; tb < 2; tb++) {
          var tSide = tb ? 0.22 : -0.22;
          this.dummy.position.set(wx + cosH * tSide, 0.35 * sc, wz - sinH * tSide);
          this.dummy.rotation.set(-0.8 + Math.sin(t * 10 + tb) * 0.4, heading, tSide);
          this.dummy.scale.set(sc * wSc, sc, sc);
          this.dummy.updateMatrix();
          this.hLegInst.setMatrixAt(i * 2 + tb, this.dummy.matrix);
          this.hArmInst.setMatrixAt(i * 2 + tb, this.dummy.matrix);
        }
      } else if (bentMode) {
        // 【不変契約＆人間らしい呼吸揺れ】HAND_PLANTED 中のアクティブ馬は effectiveBackHeight に完全ロック、待機馬は ±7mm の微呼吸揺れ（誤差 1cm 以内厳守）
        var isLockedActive = (handPlantedNow && i === curIdx);
        var breathMicro = isLockedActive ? 0.0 : (Math.sin(t * 2.8 + h.cheerPhase) * 0.007);
        var pitchTorso = Math.PI * 0.475 + duck * 0.10;
        var torsoZScale = sc * wSc;
        var extraDuck = (h.state === 'DUCK_EVADE' && h.effectiveBackHeight >= h.baseBackHeight - 0.005) ? (duck * 0.28) : 0.0;
        var targetTopY = h.effectiveBackHeight - extraDuck + breathMicro;
        var backCenterY = targetTopY - this.TORSO_BACK_R * torsoZScale * Math.sin(pitchTorso);
        var hipY = Math.max(0.36, backCenterY - 0.05 * sc);

        var fwdX = sinH * 0.21 * sc;
        var fwdZ = cosH * 0.21 * sc;

        this.dummy.position.set(wx - fwdX * 0.85, hipY, wz - fwdZ * 0.85);
        this.dummy.rotation.set(0.38, heading, 0);
        this.dummy.scale.set(sc * wSc * 1.05, sc, sc * wSc);
        this.dummy.updateMatrix();
        this.hHipsInst.setMatrixAt(i, this.dummy.matrix);

        this.dummy.position.set(wx + fwdX * 0.10, backCenterY, wz + fwdZ * 0.10);
        this.dummy.rotation.set(pitchTorso, heading, 0);
        this.dummy.scale.set(sc * wSc * 1.04, sc * 1.04, torsoZScale);
        this.dummy.updateMatrix();
        torsoInst.setMatrixAt(torsoSub, this.dummy.matrix);

        // 個体ごとに頭を丸める角度差 (±0.10 rad) ＋ ごく小さな呼吸頷き
        var headNod = isLockedActive ? 0.0 : (Math.sin(t * 2.8 + h.cheerPhase + 0.8) * 0.025);
        var headY = Math.max(0.30, backCenterY - (0.14 + duck * 0.18) * sc);
        this.dummy.position.set(wx + fwdX * 1.62, headY, wz + fwdZ * 1.62);
        this.dummy.rotation.set(0.68 + prof.headTuckOffset + duck * 0.35 + headNod, heading, 0);
        this.dummy.scale.set(sc * hSc, sc * hSc, sc * hSc);
        this.dummy.updateMatrix();
        this.hHeadInst.setMatrixAt(i, this.dummy.matrix);
        hairInst.setMatrixAt(hairSub, this.dummy.matrix);
        if (prof.underCapIdx >= 0) this.hUnderCapHairInst.setMatrixAt(prof.underCapIdx, this.dummy.matrix);

        // 個体ごとのスタンス幅差 (stanceSpread: ±14%) で地面を踏みしめる左右脚
        var legSpanY = Math.max(0.32, hipY);
        var legScaleY = legSpanY / 0.44;
        for (var lg = 0; lg < 2; lg++) {
          var lrSign = lg ? 1 : -1;
          var latOff = lrSign * 0.145 * sc * wSc * prof.stanceSpread;
          var backOff = -0.17 * sc;
          this.dummy.position.set(
            wx + sinH * backOff + cosH * latOff,
            0.22 * legScaleY,
            wz + cosH * backOff - sinH * latOff
          );
          this.dummy.rotation.set(0.06, heading, lrSign * -0.08 * prof.stanceSpread);
          this.dummy.scale.set(sc * wSc, legScaleY, sc);
          this.dummy.updateMatrix();
          this.hLegInst.setMatrixAt(i * 2 + lg, this.dummy.matrix);
        }

        // 肩口から膝・すねをしっかり抱えて支える左右の腕（肩原点ジオメトリに合わせて位置整合）
        for (var ar = 0; ar < 2; ar++) {
          var arSign = ar ? 1 : -1;
          var arLat = arSign * 0.172 * sc * wSc;
          var arFwd = 0.22 * sc;
          this.dummy.position.set(
            wx + sinH * arFwd + cosH * arLat,
            backCenterY * 0.86,
            wz + cosH * arFwd - sinH * arLat
          );
          this.dummy.rotation.set(0.34, heading, arSign * -0.14);
          this.dummy.scale.set(sc * wSc, sc * 0.94, sc);
          this.dummy.updateMatrix();
          this.hArmInst.setMatrixAt(i * 2 + ar, this.dummy.matrix);
        }
      } else {
        // 【2-C.2】直立応援時：3パターンの応援モーション（①両手バンザイ、②片手交互ガッツポーズ、③手拍子リズム揺れ）＋肩口ピボット整合
        var mType = celebrateAll ? 0 : prof.cheerMotionType;
        var rhythm = t * 6.0 + h.cheerPhase;
        var bodySwayZ = (mType === 2) ? (Math.sin(rhythm * 0.5) * 0.08) : 0.0;
        var legStandScale = sc * 1.02;

        this.dummy.position.set(wx, wy + 0.48 * sc, wz);
        this.dummy.rotation.set(0, heading, bodySwayZ * 0.5);
        this.dummy.scale.set(sc * wSc, sc, sc * wSc);
        this.dummy.updateMatrix();
        this.hHipsInst.setMatrixAt(i, this.dummy.matrix);

        this.dummy.position.set(wx, wy + 0.77 * sc, wz);
        this.dummy.rotation.set(0, heading, bodySwayZ);
        this.dummy.scale.set(sc * wSc, sc, sc * wSc);
        this.dummy.updateMatrix();
        torsoInst.setMatrixAt(torsoSub, this.dummy.matrix);

        var headTiltX = (mType === 0) ? -0.12 : (Math.sin(rhythm) * 0.08);
        this.dummy.position.set(wx, wy + 1.18 * sc, wz);
        this.dummy.rotation.set(headTiltX, heading, bodySwayZ * 1.2);
        this.dummy.scale.set(sc * hSc, sc * hSc, sc * hSc);
        this.dummy.updateMatrix();
        this.hHeadInst.setMatrixAt(i, this.dummy.matrix);
        hairInst.setMatrixAt(hairSub, this.dummy.matrix);
        if (prof.underCapIdx >= 0) this.hUnderCapHairInst.setMatrixAt(prof.underCapIdx, this.dummy.matrix);

        for (var stSide = 0; stSide < 2; stSide++) {
          var sSign = stSide ? 1 : -1;
          var legX = wx + cosH * (sSign * 0.105 * sc * wSc * prof.stanceSpread);
          var legZ = wz - sinH * (sSign * 0.105 * sc * wSc * prof.stanceSpread);
          this.dummy.position.set(legX, wy + 0.22 * legStandScale, legZ);
          this.dummy.rotation.set(0, heading, 0);
          this.dummy.scale.set(sc * wSc, legStandScale, sc);
          this.dummy.updateMatrix();
          this.hLegInst.setMatrixAt(i * 2 + stSide, this.dummy.matrix);

          // 肩ピボットを胴体肩口 (y = wy + 0.96 * sc, 横 0.195 * sc * wSc) に正確に収め、浮き・めり込みをゼロに！
          var armX = wx + cosH * (sSign * 0.195 * sc * wSc);
          var armZ = wz - sinH * (sSign * 0.195 * sc * wSc);
          var armRotX = 0.0;
          var armRotZ = 0.0;
          if (mType === 0) {
            // ① 両手バンザイジャンプ
            var wave0 = Math.sin(rhythm) * 0.26;
            armRotX = -0.15;
            armRotZ = sSign * (-2.62 + wave0);
          } else if (mType === 1) {
            // ② 片手ずつ交互ガッツポーズ（片腕を高く突き上げ、反対腕は胸脇で構える）
            var pump = Math.sin(rhythm * 0.85 + (stSide ? Math.PI : 0.0));
            var upT = Math.max(0.0, pump);
            armRotX = -0.55 - upT * 2.15;
            armRotZ = sSign * (-0.22 - upT * 0.18);
          } else {
            // ③ 胸前での手拍子リズム揺れ
            var clap = Math.abs(Math.sin(rhythm * 1.15));
            armRotX = -1.28;
            armRotZ = sSign * (0.14 + clap * 0.34);
          }

          this.dummy.position.set(armX, wy + 0.96 * sc, armZ);
          this.dummy.rotation.set(armRotX, heading, armRotZ);
          this.dummy.scale.set(sc * wSc, sc, sc);
          this.dummy.updateMatrix();
          this.hArmInst.setMatrixAt(i * 2 + stSide, this.dummy.matrix);
        }
      }
    }

    for (var u = 0; u < 3; u++) this.hTorsoInsts[u].instanceMatrix.needsUpdate = true;
    for (var hs = 0; hs < 5; hs++) this.hHeadStyleInsts[hs].instanceMatrix.needsUpdate = true;
    this.hUnderCapHairInst.instanceMatrix.needsUpdate = true;
    this.hHipsInst.instanceMatrix.needsUpdate = true;
    this.hHeadInst.instanceMatrix.needsUpdate = true;
    this.hLegInst.instanceMatrix.needsUpdate = true;
    this.hArmInst.instanceMatrix.needsUpdate = true;
    this.hAOInst.instanceMatrix.needsUpdate = true;
    this.gymMatInst.instanceMatrix.needsUpdate = true;
    this.matAOInst.instanceMatrix.needsUpdate = true;
  };

  World3D.prototype._updateAccumulationVisuals = function (sim, dt, t) {
    var M = this.M.MechanismSimulator;

    var activePins = Math.min(this.pinwheelCount, sim.chainCount * 3 + Math.floor(sim.clearedParade.length * 0.4));
    for (var i = 0; i < this.pinwheelCount; i++) {
      var a = (i / this.pinwheelCount) * Math.PI * 2.0;
      var pr = 38.20;
      var energized = i < activePins;
      var speed = energized ? (3.5 + sim.chainCount * 1.35) : 0.45;
      this.pinwheelAngles[i] += dt * speed;

      this.dummy.position.set(Math.cos(a) * pr, 1.15, Math.sin(a) * pr);
      this.dummy.rotation.set(0, -a + Math.PI * 0.5, this.pinwheelAngles[i]);
      var sc = energized ? 1.16 : 0.78;
      this.dummy.scale.set(sc, sc, sc);
      this.dummy.updateMatrix();
      this.pinRotorInst.setMatrixAt(i, this.dummy.matrix);
    }
    this.pinRotorInst.instanceMatrix.needsUpdate = true;

    var marks = sim.footstepMarks;
    for (var f = 0; f < this.maxFootsteps; f++) {
      if (f < marks.length) {
        var mk = marks[f];
        var mw = M.trackToWorld(mk.s, mk.l, 0.018);
        var sPower = 0.75 + mk.power * 0.65;
        this.dummy.position.set(mw.x, 0.018, mw.z);
        this.dummy.rotation.set(0, mw.heading, 0);
        this.dummy.scale.set(sPower, 1, sPower);
        this.dummy.updateMatrix();
        this.footstepInst.setMatrixAt(f, this.dummy.matrix);
        this.tempColor.setHex(RUG_PALETTE[mk.hueIndex % RUG_PALETTE.length]);
        this.footstepInst.setColorAt(f, this.tempColor);
      } else {
        this.dummy.scale.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.footstepInst.setMatrixAt(f, this.dummy.matrix);
      }
    }
    this.footstepInst.instanceMatrix.needsUpdate = true;
    if (this.footstepInst.instanceColor) this.footstepInst.instanceColor.needsUpdate = true;

    for (var p = 0; p < this.maxPetals; p++) {
      var pt = this.petalParticles[p];
      if (pt.active) {
        pt.life += dt;
        if (pt.life >= pt.maxLife) {
          pt.active = false;
          this.dummy.scale.set(0, 0, 0);
        } else {
          pt.x += (pt.vx + Math.sin(t * 5.0 + p) * 0.45) * dt;
          pt.y += pt.vy * dt;
          pt.z += (pt.vz + Math.cos(t * 4.5 + p) * 0.45) * dt;
          pt.vy -= 5.2 * dt;
          var fade = 1.0 - pt.life / pt.maxLife;
          this.dummy.position.set(pt.x, Math.max(0.03, pt.y), pt.z);
          this.dummy.rotation.set(t * 4.2 + p, t * 3.1, pt.rot + t * 2.0);
          var pSc = 0.85 + fade * 0.45;
          this.dummy.scale.set(pSc * fade, pSc * fade, pSc * fade);
        }
        this.dummy.updateMatrix();
        this.petalInst.setMatrixAt(p, this.dummy.matrix);
      }
    }
    this.petalInst.instanceMatrix.needsUpdate = true;
  };

  World3D.prototype._updateDynamicCamera = function (sim, rw, dt, t) {
    var M = this.M.MechanismSimulator;
    var r = sim.runner;

    this.userYawOffset *= Math.exp(-dt * 0.85);
    this.userPitchOffset *= Math.exp(-dt * 0.85);

    if (r.phase === 'CELEBRATE_100') {
      var orbAng = t * 0.42;
      var targetPos = this.tempVec.set(
        Math.cos(orbAng) * 44.0,
        10.5 + Math.sin(t * 0.7) * 1.8,
        Math.sin(orbAng) * 44.0
      );
      this.camPos.lerp(targetPos, Math.min(1, dt * 2.2));
      this.camLook.lerp(new this.THREE.Vector3(0, 1.2, 0), Math.min(1, dt * 2.4));
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
      return;
    }

    var targetFov = 48 + Math.min(8.5, r.vs * 0.92) + r.y * 1.5;
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 6.0);
    this.camera.updateProjectionMatrix();

    var backDist = 5.6 + r.vs * 0.20 + r.y * 0.42;
    var camTrack = M.trackToWorld(r.s - backDist, r.l + 3.45, 0);
    var yaw = this.userYawOffset;
    var cosY = Math.cos(yaw);
    var sinY = Math.sin(yaw);

    var dx = camTrack.x - rw.x;
    var dz = camTrack.z - rw.z;
    var rotX = rw.x + dx * cosY - dz * sinY;
    var rotZ = rw.z + dx * sinY + dz * cosY;
    var camY = 2.68 + r.y * 0.60 + this.userPitchOffset * 4.2 + (sim.stageId - 1) * 0.20;

    this.camPos.x += (rotX - this.camPos.x) * Math.min(1, dt * 7.5);
    this.camPos.y += (camY - this.camPos.y) * Math.min(1, dt * 7.5);
    this.camPos.z += (rotZ - this.camPos.z) * Math.min(1, dt * 7.5);

    var lookAhead = M.trackToWorld(r.s + 4.8 + r.vs * 0.26, r.l - 1.45, 0);
    var lookY = 1.08 + r.y * 0.42;
    this.camLook.x += (lookAhead.x - this.camLook.x) * Math.min(1, dt * 9.0);
    this.camLook.y += (lookY - this.camLook.y) * Math.min(1, dt * 9.0);
    this.camLook.z += (lookAhead.z - this.camLook.z) * Math.min(1, dt * 9.0);

    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
  };

  World3D.prototype.resize = function () {
    var w = Math.max(320, this.container.clientWidth || window.innerWidth);
    var h = Math.max(240, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  return {
    World3D: World3D,
    mergeBufferGeometriesSimple: mergeBufferGeometriesSimple
  };
});
