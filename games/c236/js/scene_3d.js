/**
 * js/scene_3d.js
 * Three.js (r128) 工芸庭園工房ワールド v2全面改善版
 * - 不等幅8枚剥ぎウォールナット無垢天板・不規則ランニングボンド切石壁（42石＋ノミ欠け＋目地苔）
 * - 広口・手前迎え口浅籠3種＋内外2マテリアル分離（明るい天然白竹上げ底クッション＆生成り麻＆六つ目貫通透かし）＋キャビティ補助光
 * - 5樹種アーキタイプ森林（箒立ちケヤキ・川辺の棚作りモミジ・丸冠コナラ・曲幹赤松・遠景細身杉）＋RGBA枝葉カード＆ドーム法線転写＆葉透けシェーダ
 * - 左右異形の前景木工ろくろ台（ほぞ付き削りかけ木地・丸鑿・半透明薄鉋屑リボン7本）＆丸花台（素焼き鉢・葉脈葉・5弁立体花6輪）
 * - 二層透け構造の琥珀共鳴珠・中背景まで届くシャドウフラスタム＋地形追従の環境乗算接地AO・二重丘陵と空ドーム完全収容カメラ
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KorokoroScene3D = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function clamp(v, min, max) {
    return v < min ? min : (v > max ? max : v);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(t) {
    var c = t < 0 ? 0 : (t > 1 ? 1 : t);
    return c * c * (3 - 2 * c);
  }

  function seededRand(idx, salt) {
    var h = Math.imul((idx | 0) + 374761393, 668265263) ^ Math.imul((salt | 0) + 1274126177, 2246822519);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function createRoundedRectShape(THREE, width, height, radius) {
    var s = new THREE.Shape();
    var x = -width / 2;
    var y = -height / 2;
    var r = Math.min(radius, width * 0.46, height * 0.46);
    s.moveTo(x + r, y);
    s.lineTo(x + width - r, y);
    s.quadraticCurveTo(x + width, y, x + width, y + r);
    s.lineTo(x + width, y + height - r);
    s.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    s.lineTo(x + r, y + height);
    s.quadraticCurveTo(x, y + height, x, y + height - r);
    s.lineTo(x, y + r);
    s.quadraticCurveTo(x, y, x + r, y);
    return s;
  }

  // 不規則五角〜六角の角丸自然平石Shape生成（テラス敷石の均一コピー解消用）
  function createIrregularPolygonStoneShape(THREE, rx, rz, sides, seedBase) {
    var pts = [];
    for (var i = 0; i < sides; i++) {
      var baseAng = (i / sides) * Math.PI * 2.0 + (seededRand(i, seedBase) - 0.5) * 0.34;
      var radScale = 0.78 + seededRand(i, seedBase + 19) * 0.34;
      pts.push({
        x: Math.cos(baseAng) * rx * radScale,
        y: Math.sin(baseAng) * rz * radScale
      });
    }
    var s = new THREE.Shape();
    var cornerR = Math.min(rx, rz) * 0.22;
    for (var k = 0; k < sides; k++) {
      var prev = pts[(k + sides - 1) % sides];
      var curr = pts[k];
      var next = pts[(k + 1) % sides];
      var v1x = prev.x - curr.x, v1y = prev.y - curr.y;
      var l1 = Math.hypot(v1x, v1y) || 1;
      var v2x = next.x - curr.x, v2y = next.y - curr.y;
      var l2 = Math.hypot(v2x, v2y) || 1;
      var cr = Math.min(cornerR, l1 * 0.35, l2 * 0.35);
      var ax = curr.x + (v1x / l1) * cr;
      var ay = curr.y + (v1y / l1) * cr;
      var bx = curr.x + (v2x / l2) * cr;
      var by = curr.y + (v2y / l2) * cr;
      if (k === 0) s.moveTo(ax, ay);
      else s.lineTo(ax, ay);
      s.quadraticCurveTo(curr.x, curr.y, bx, by);
    }
    s.closePath();
    return s;
  }

  function createRoundedTrapezoidShape(THREE, topHalfW, botHalfW, zTop, zBot, cornerR) {
    var s = new THREE.Shape();
    var r = cornerR;
    var pts = [
      { x: -topHalfW, y: zTop },
      { x: topHalfW, y: zTop },
      { x: botHalfW, y: zBot },
      { x: -botHalfW, y: zBot }
    ];
    for (var i = 0; i < 4; i++) {
      var prev = pts[(i + 3) % 4];
      var curr = pts[i];
      var next = pts[(i + 1) % 4];
      var v1x = prev.x - curr.x, v1y = prev.y - curr.y;
      var l1 = Math.hypot(v1x, v1y) || 1;
      var v2x = next.x - curr.x, v2y = next.y - curr.y;
      var l2 = Math.hypot(v2x, v2y) || 1;
      var aX = curr.x + (v1x / l1) * r, aY = curr.y + (v1y / l1) * r;
      var bX = curr.x + (v2x / l2) * r, bY = curr.y + (v2y / l2) * r;
      if (i === 0) s.moveTo(aX, aY);
      else s.lineTo(aX, aY);
      s.quadraticCurveTo(curr.x, curr.y, bX, bY);
    }
    s.closePath();
    return s;
  }

  function assignBoxProjectedUVs(geometry, longAxis, scaleU, scaleV) {
    geometry.computeVertexNormals();
    var pos = geometry.attributes.position;
    var norm = geometry.attributes.normal;
    var uvs = new Float32Array(pos.count * 2);
    var sU = scaleU || 1.0;
    var sV = scaleV || 1.0;

    for (var i = 0; i < pos.count; i++) {
      var px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
      var nx = Math.abs(norm.getX(i)), ny = Math.abs(norm.getY(i)), nz = Math.abs(norm.getZ(i));
      var u, v;
      if (longAxis === 'z') {
        u = pz * sU;
        v = (ny >= nx ? px : py) * sV;
      } else if (longAxis === 'y') {
        u = py * sU;
        v = (nx >= nz ? pz : px) * sV;
      } else {
        if (ny >= nx && ny >= nz) { u = px * sU; v = pz * sV; }
        else if (nz >= nx)        { u = px * sU; v = py * sV; }
        else                      { u = pz * sU; v = py * sV; }
      }
      uvs[i * 2] = u;
      uvs[i * 2 + 1] = v;
    }
    geometry.setAttribute('uv', new window.THREE.BufferAttribute(uvs, 2));
  }

  function mergeBufferGeometries(THREE, geometries) {
    var totalVerts = 0;
    var totalIndices = 0;
    var hasColor = false;

    for (var i = 0; i < geometries.length; i++) {
      var g = geometries[i];
      if (!g.attributes.normal) g.computeVertexNormals();
      if (g.attributes.color) hasColor = true;
      totalVerts += g.attributes.position.count;
      totalIndices += g.index ? g.index.count : g.attributes.position.count;
    }

    var posArr = new Float32Array(totalVerts * 3);
    var normArr = new Float32Array(totalVerts * 3);
    var uvArr = new Float32Array(totalVerts * 2);
    var colArr = hasColor ? new Float32Array(totalVerts * 3) : null;
    var idxArr = totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

    var vOffset = 0;
    var iOffset = 0;

    for (var j = 0; j < geometries.length; j++) {
      var geo = geometries[j];
      var p = geo.attributes.position;
      var n = geo.attributes.normal;
      var uv = geo.attributes.uv;
      var c = geo.attributes.color;
      var count = p.count;

      posArr.set(p.array, vOffset * 3);
      normArr.set(n.array, vOffset * 3);
      if (uv) uvArr.set(uv.array, vOffset * 2);
      if (hasColor) {
        if (c) {
          colArr.set(c.array, vOffset * 3);
        } else {
          for (var k = 0; k < count * 3; k++) colArr[vOffset * 3 + k] = 1.0;
        }
      }
      if (geo.index) {
        var gIdx = geo.index.array;
        for (var ii = 0; ii < gIdx.length; ii++) idxArr[iOffset + ii] = gIdx[ii] + vOffset;
        iOffset += gIdx.length;
      } else {
        for (var vi = 0; vi < count; vi++) idxArr[iOffset + vi] = vOffset + vi;
        iOffset += count;
      }
      vOffset += count;
    }

    var merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
    merged.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    if (hasColor) merged.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    merged.setIndex(new THREE.BufferAttribute(idxArr, 1));
    return merged;
  }

  function setGeometryUniformVertexColor(THREE, geo, r, g, b) {
    var count = geo.attributes.position.count;
    var arr = new Float32Array(count * 3);
    for (var i = 0; i < count; i++) {
      arr[i * 3] = r;
      arr[i * 3 + 1] = g;
      arr[i * 3 + 2] = b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  }

  function transformGeometry(geo, mat4) {
    geo.applyMatrix4(mat4);
    return geo;
  }

  function createTaperedPhalanxGeometry(THREE, rBase, rTip, len, radialSegs) {
    var pts = [];
    var capSteps = 6;
    for (var i = 0; i <= capSteps; i++) {
      var a = -Math.PI * 0.5 + (i / capSteps) * (Math.PI * 0.5);
      pts.push(new THREE.Vector2(Math.max(0.0005, Math.cos(a) * rBase), Math.sin(a) * rBase * 0.75));
    }
    pts.push(new THREE.Vector2(lerp(rBase, rTip, 0.5), len * 0.5));
    for (var j = 0; j <= capSteps; j++) {
      var b = (j / capSteps) * (Math.PI * 0.5);
      pts.push(new THREE.Vector2(Math.max(0.0005, Math.cos(b) * rTip), len + Math.sin(b) * rTip * 0.85));
    }
    return new THREE.LatheGeometry(pts, radialSegs || 18);
  }

  /**
   * 3種異形の手編み浅籠ジオメトリ（円周56分割×高さ20分割＋手前迎え口傾斜＋内外2マテリアル分離）
   * - Group 0: 外底〜外壁〜口縁折返し（染め竹・染め柳マテリアル）
   * - Group 1: 内壁（openInnerWall時は省略し別ライナーを透かす）＋ ふっくらした皿状上げ底クッション編み床 (中央 y=0.195m, 壁際 y=0.160m)
   */
  function createParametricWovenBasketGeometry(THREE, evalFn, options) {
    options = options || {};
    var openInnerWall = !!options.openInnerWall;
    var segTheta = 56;
    var segH = 20;

    // Group 0 リング列: 外底中心(1) + 外底角(1) + 外壁(segH+1) + 口縁丸み折返し(2) = segH + 5 リング
    var outerRings = segH + 5;
    // Group 1 リング列: (openInnerWallでない場合 内壁(segH+1)) + 上げ底クッション床(5: 壁際 y=0.160 -> 中央 y=0.195)
    var innerWallRings = openInnerWall ? 0 : (segH + 1);
    var floorRings = 5;
    var innerRings = innerWallRings + floorRings;

    var totalRings = outerRings + innerRings;
    var stride = segTheta + 1;
    var vertCount = totalRings * stride;
    var positions = new Float32Array(vertCount * 3);
    var uvs = new Float32Array(vertCount * 2);
    var indices = [];

    for (var j = 0; j <= segTheta; j++) {
      var u = j / segTheta;
      var theta = u * Math.PI * 2.0;
      var cosT = Math.cos(theta);
      var sinT = Math.sin(theta);

      var baseSpec = evalFn(theta, 0.0);
      var topSpec = evalFn(theta, 1.0);
      var wallT = topSpec.thickness || 0.062;
      var baseFloorR = Math.max(0.20, (baseSpec.r - (baseSpec.thickness || wallT)));

      var ringList = [];

      // --- Group 0: 外面〜口縁折返し（円筒UV） ---
      ringList.push({ r: 0.002, y: 0.022, u: u, v: 0.0 });
      ringList.push({ r: baseSpec.r * 0.90, y: 0.022, u: u, v: 0.03 });
      for (var ih = 0; ih <= segH; ih++) {
        var h = ih / segH;
        var sp = evalFn(theta, h);
        ringList.push({ r: sp.r, y: sp.y, u: u, v: 0.05 + h * 0.90 });
      }
      ringList.push({ r: topSpec.r - wallT * 0.34, y: topSpec.y + 0.018, u: u, v: 0.98 });
      ringList.push({ r: topSpec.r - wallT * 0.86, y: topSpec.y + 0.005, u: u, v: 1.00 });

      // --- Group 1: 内壁〜天然白竹上げ底クッション床（極座標平面UVで中心ピンチ歪みゼロ＆皿状AO一致） ---
      var maxInnerR = Math.max(0.40, topSpec.r - wallT * 0.86);
      if (!openInnerWall) {
        for (var ih2 = segH; ih2 >= 0; ih2--) {
          var h2 = ih2 / segH;
          var sp2 = evalFn(theta, h2);
          var th2 = sp2.thickness || wallT;
          var ir = Math.max(0.10, sp2.r - th2 * 0.90);
          var iy = lerp(0.160, sp2.y + 0.004, Math.pow(h2, 0.92));
          var uvRadW = clamp(ir / maxInnerR, 0.0, 1.0) * 0.49;
          ringList.push({
            r: ir,
            y: iy,
            u: 0.5 + cosT * uvRadW,
            v: 0.5 + sinT * uvRadW
          });
        }
      }

      // ふっくらした皿状の上げ底編みクッション床 (壁際 r=baseFloorR, y=0.160m -> 中央 r=0, y=0.195m)
      var floorFracs = [1.0, 0.78, 0.52, 0.25, 0.002];
      for (var fi = 0; fi < floorRings; fi++) {
        var fr = floorFracs[fi];
        var radF = baseFloorR * fr;
        // 中央付近 (fr < 0.55) は y=0.190〜0.195m で穏やかに盛り上がり、壁際に向かって y=0.160m へ落ちるクッション形状
        var dome = Math.cos(fr * Math.PI * 0.5);
        var fy = 0.160 + 0.035 * Math.pow(dome, 0.75);
        var uvRadF = (radF / maxInnerR) * 0.46;
        ringList.push({
          r: radF,
          y: fy,
          u: 0.5 + cosT * uvRadF,
          v: 0.5 + sinT * uvRadF
        });
      }

      for (var pi = 0; pi < totalRings; pi++) {
        var pt = ringList[pi];
        var vIdx = pi * stride + j;
        positions[vIdx * 3] = cosT * pt.r;
        positions[vIdx * 3 + 1] = pt.y;
        positions[vIdx * 3 + 2] = sinT * pt.r;
        uvs[vIdx * 2] = pt.u;
        uvs[vIdx * 2 + 1] = pt.v;
      }
    }

    // Group 0 インデックス (リング 0 .. outerRings - 2)
    for (var r0 = 0; r0 < outerRings - 1; r0++) {
      for (var c0 = 0; c0 < segTheta; c0++) {
        var a0 = r0 * stride + c0;
        var b0 = (r0 + 1) * stride + c0;
        var d0 = r0 * stride + (c0 + 1);
        var e0 = (r0 + 1) * stride + (c0 + 1);
        indices.push(a0, d0, b0, d0, e0, b0);
      }
    }
    var outerIndexCount = indices.length;

    // Group 1 インデックス (リング outerRings .. totalRings - 2)
    for (var r1 = outerRings; r1 < totalRings - 1; r1++) {
      for (var c1 = 0; c1 < segTheta; c1++) {
        var a1 = r1 * stride + c1;
        var b1 = (r1 + 1) * stride + c1;
        var d1 = r1 * stride + (c1 + 1);
        var e1 = (r1 + 1) * stride + (c1 + 1);
        indices.push(a1, d1, b1, d1, e1, b1);
      }
    }
    var innerIndexCount = indices.length - outerIndexCount;

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.clearGroups();
    geo.addGroup(0, outerIndexCount, 0);
    geo.addGroup(outerIndexCount, innerIndexCount, 1);
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * 葉の逆光・斜光サブサーフェス透過シェーダ＆両面ドーム法線保持付き MeshStandardMaterial 生成
   */
  function createFoliageSprayMaterial(THREE, texSet, colorHex, roughnessVal, cacheKeySuffix) {
    var mat = new THREE.MeshStandardMaterial({
      map: texSet.map,
      normalMap: texSet.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: texSet.roughnessMap,
      color: colorHex,
      roughness: roughnessVal,
      metalness: 0.01,
      alphaTest: 0.46,
      side: THREE.DoubleSide,
      vertexColors: true
    });

    mat.onBeforeCompile = function (shader) {
      // DoubleSide時に裏面カードで球面ドーム法線が反転して黒くなるのを防止（normalMapの接空間凹凸はそのまま機能）
      shader.fragmentShader = shader.fragmentShader.replace(
        'normal = normal * faceDirection;',
        '// preserve spherical dome normal across double-sided spray cards'
      );
      // 葉の逆光・斜光サブサーフェス透過項を注入
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_fragment_end>',
        [
          '#include <lights_fragment_end>',
          '#if NUM_DIR_LIGHTS > 0',
          '  vec3 leafSunL = normalize( directionalLights[ 0 ].direction );',
          '  float backLit = pow( clamp( dot( normalize( vViewPosition ), leafSunL ), 0.0, 1.0 ), 2.2 );',
          '  float wrapLit = clamp( ( dot( normal, leafSunL ) + 0.45 ) / 1.45, 0.0, 1.0 );',
          '  #if NUM_DIR_LIGHTS > 1',
          '    vec3 leafRimL = normalize( directionalLights[ 1 ].direction );',
          '    backLit = max( backLit, pow( clamp( dot( normalize( vViewPosition ), -leafRimL ), 0.0, 1.0 ), 2.0 ) * 0.72 );',
          '  #endif',
          '  outgoingLight += diffuseColor.rgb * vec3( 1.15, 1.28, 0.55 ) * ( backLit * 0.34 + wrapLit * 0.14 );',
          '#endif'
        ].join('\n')
      );
    };
    mat.customProgramCacheKey = function () {
      return 'foliage_subsurface_v3_' + cacheKeySuffix;
    };
    return mat;
  }

  /**
   * 湾曲枝葉スプレーカード（2×2分割 0.85m×0.85m）を3次元ドーム状に20〜26枚結合し、
   * 球面ドーム法線転写（ブレンド比率0.78）を施した葉房クラスタージオメトリを生成
   */
  function createCanopySprayClusterGeometry(THREE, cardCount, rx, ry, rz, seedSalt) {
    var baseCard = new THREE.PlaneGeometry(0.86, 0.86, 2, 2);
    var bPos = baseCard.attributes.position;
    for (var vi = 0; vi < bPos.count; vi++) {
      var cx = bPos.getX(vi) / 0.43;
      var cy = bPos.getY(vi) / 0.43;
      // 自然な葉枝のしなり膨らみ
      var camber = (1.0 - (cx * cx * 0.55 + cy * cy * 0.45)) * 0.11;
      bPos.setZ(vi, camber);
    }
    baseCard.computeVertexNormals();

    var cardGeos = [];
    var dummy = new THREE.Object3D();
    var goldenAngle = Math.PI * (3.0 - Math.sqrt(5.0));

    for (var i = 0; i < cardCount; i++) {
      var t = (i + 0.5) / cardCount;
      // 下部から頂部ドームまで立体的に分布
      var yNorm = -0.42 + t * 1.34;
      var rHoriz = Math.sqrt(Math.max(0.08, 1.0 - Math.pow(clamp(yNorm, -0.95, 0.95), 2)));
      var theta = i * goldenAngle + seededRand(i, seedSalt) * 0.45;
      var radJitter = 0.72 + seededRand(i, seedSalt + 17) * 0.36;

      var px = Math.cos(theta) * rHoriz * rx * radJitter;
      var py = yNorm * ry * (0.85 + seededRand(i, seedSalt + 31) * 0.24);
      var pz = Math.sin(theta) * rHoriz * rz * radJitter;

      dummy.position.set(px, py, pz);
      // 外向き放射方向を向かせた上で自然な枝葉の傾き・ロール角を付与
      dummy.lookAt(px * 2.2, py * 2.2 + 0.42 * ry, pz * 2.2);
      dummy.rotateX((seededRand(i, seedSalt + 47) - 0.5) * 0.68);
      dummy.rotateY((seededRand(i, seedSalt + 61) - 0.5) * 0.68);
      dummy.rotateZ((seededRand(i, seedSalt + 79) - 0.5) * 0.85);
      var sc = 0.82 + seededRand(i, seedSalt + 97) * 0.38;
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();

      var cGeo = baseCard.clone();
      cGeo.applyMatrix4(dummy.matrix);

      // 房の上部・外周は明るく、下懐・内側は落ち着いた陰影頂点カラーを付与
      var shadeT = clamp((yNorm + 0.45) / 1.35, 0.0, 1.0);
      var vTone = lerp(0.62, 1.08, shadeT) * (0.92 + seededRand(i, seedSalt + 113) * 0.16);
      setGeometryUniformVertexColor(THREE, cGeo, vTone, vTone, vTone);
      cardGeos.push(cGeo);
    }

    var merged = mergeBufferGeometries(THREE, cardGeos);
    // 球面ドーム法線転写：平面カード法線から normalize((vx, vy + 0.38, vz)) へ比率 0.78 でブレンド
    var mPos = merged.attributes.position;
    var mNorm = merged.attributes.normal;
    for (var k = 0; k < mPos.count; k++) {
      var vx = mPos.getX(k);
      var vy = mPos.getY(k) + 0.38;
      var vz = mPos.getZ(k);
      var dLen = Math.hypot(vx, vy, vz) || 1.0;
      var dnx = vx / dLen, dny = vy / dLen, dnz = vz / dLen;

      var nx = lerp(mNorm.getX(k), dnx, 0.78);
      var ny = lerp(mNorm.getY(k), dny, 0.78);
      var nz = lerp(mNorm.getZ(k), dnz, 0.78);
      var nLen = Math.hypot(nx, ny, nz) || 1.0;
      mNorm.setXYZ(k, nx / nLen, ny / nLen, nz / nLen);
    }
    return merged;
  }

  /**
   * 5枚花弁＋黄色花芯を持つ立体草花ジオメトリ（素のSphereGeometry花を完全廃止）
   */
  function createFivePetalFlowerGeometry(THREE, radius, petalR, petalG, petalB) {
    var parts = [];
    // 1枚のお椀状に反った花弁ジオメトリ
    var pShape = new THREE.Shape();
    pShape.moveTo(0, 0);
    pShape.quadraticCurveTo(radius * 0.48, radius * 0.42, radius * 0.36, radius * 0.88);
    pShape.quadraticCurveTo(0, radius * 1.08, -radius * 0.36, radius * 0.88);
    pShape.quadraticCurveTo(-radius * 0.48, radius * 0.42, 0, 0);
    var basePetal = new THREE.ExtrudeGeometry(pShape, {
      depth: radius * 0.08,
      bevelEnabled: true,
      bevelThickness: radius * 0.03,
      bevelSize: radius * 0.03,
      bevelSegments: 1,
      curveSegments: 6
    });
    basePetal.rotateX(-Math.PI * 0.42);
    assignBoxProjectedUVs(basePetal, 'x', 6.0, 6.0);

    var dummy = new THREE.Object3D();
    for (var i = 0; i < 5; i++) {
      var ang = (i / 5) * Math.PI * 2.0;
      var pg = basePetal.clone();
      dummy.position.set(0, 0, 0);
      dummy.rotation.set(0, ang, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      pg.applyMatrix4(dummy.matrix);
      setGeometryUniformVertexColor(THREE, pg, petalR, petalG, petalB);
      parts.push(pg);
    }

    // 中央の立体花芯（おしべドーム LatheGeometry）
    var stPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(radius * 0.28, 0.01 * radius),
      new THREE.Vector2(radius * 0.24, 0.18 * radius),
      new THREE.Vector2(0.001, 0.24 * radius)
    ];
    var stamen = new THREE.LatheGeometry(stPts, 10);
    setGeometryUniformVertexColor(THREE, stamen, 1.0, 0.78, 0.16);
    parts.push(stamen);

    return mergeBufferGeometries(THREE, parts);
  }

  /**
   * 石工の段付き面取り・反り花（蓮弁風）意匠を持つ八角／円形切石台座ジオメトリ（素のCylinderGeometry廃止）
   */
  function createCarvedStonePedestalGeometry(THREE, rTop, rBot, height, segments) {
    var pts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(rBot, 0.0),
      new THREE.Vector2(rBot, height * 0.22),
      new THREE.Vector2(rBot * 0.91, height * 0.34),
      new THREE.Vector2(lerp(rBot, rTop, 0.55) * 0.88, height * 0.56),
      new THREE.Vector2(rTop * 1.04, height * 0.78),
      new THREE.Vector2(rTop * 1.04, height * 0.90),
      new THREE.Vector2(rTop * 0.95, height),
      new THREE.Vector2(0.001, height)
    ];
    var geo = new THREE.LatheGeometry(pts, segments || 8);
    assignBoxProjectedUVs(geo, 'x', 0.95, 0.95);
    return geo;
  }

  function KorokoroApp(containerEl, soundButtonEl) {
    this.container = containerEl;
    this.soundButton = soundButtonEl;
    this.sound = new window.SoundSynth();
    this.sim = new window.TabletopSim({ seed: 20261231 });

    this.width = Math.max(320, containerEl.clientWidth || window.innerWidth);
    this.height = Math.max(240, containerEl.clientHeight || window.innerHeight);

    this.materials = {};
    this.aoMatCache = {};
    this.basketVisuals = {};
    this.activeBallMeshes = {};
    this.bowlBeadMeshes = [];
    this.crystalBeadMeshes = [];
    this.harvestBallMeshes = [];
    this.pulseParticles = [];
    this.travelingBeadArcs = [];

    this.queueBallMeshes = [];
    this.hopperBallMeshes = [];
    this.queueSlideOffset = 0.0;
    this.supplyRailCurve = null;

    // 3.3.A カメラ基準構図（テーブル前端〜かご内底〜小川・太鼓橋〜樹冠頂部〜二重丘陵〜空ドームを完全収容）
    this.userOrbitAzimuth = 0.0;
    this.userOrbitElevation = 6.72;
    this.baseOrbitRadius = 9.75;
    this.camPosCurrent = { x: 0.0, y: 6.72, z: 9.75 };
    this.camLookCurrent = { x: 0.0, y: 0.38, z: -1.18 };
    this.camFovCurrent = 46.8;

    this.pointerState = {
      active: false,
      pointerId: null,
      mode: 'NONE',
      downTime: 0,
      startClientX: 0,
      startClientY: 0,
      lastClientX: 0,
      lastClientY: 0,
      totalMovePx: 0,
      grabWorldX: 0,
      grabWorldZ: 2.22,
      candidateBallId: null,
      hasInteractedOnce: false
    };

    this.elapsedTime = 0.0;
    this.textureBuildTimeMs = 0.0;
    this.rafId = null;

    this.initRendererAndScene();
    this.initMaterials();
    this.buildSkyAndEnvironment();
    this.buildDappledSunlightGobo();
    this.buildForegroundWorkshopProps();
    this.buildTableAndWalls();
    this.buildHopperAndSupplyRails();
    this.buildResonanceBowlAndRails();
    this.buildFlexibleRodAndHands();
    this.buildAimDewPearls();
    this.syncStageBaskets();
    this.syncSupplyQueueVisuals(0);
    this.bindEvents();
    this.exposeVerificationHarness();

    this.lastFrameTime = performance.now();
    this.animate = this.animate.bind(this);
    this.rafId = requestAnimationFrame(this.animate);
  }

  KorokoroApp.prototype.initRendererAndScene = function () {
    var THREE = window.THREE;
    this.scene = new THREE.Scene();
    // 3.3.E.2 空気遠近フォグ（台上の緑玉・緑かごと背景樹林を明快に空間分離）
    this.scene.fog = new THREE.FogExp2(0x9bb8c9, 0.0115);

    this.camera = new THREE.PerspectiveCamera(this.camFovCurrent, this.width / this.height, 0.15, 180);
    this.camera.position.set(this.camPosCurrent.x, this.camPosCurrent.y, this.camPosCurrent.z);
    this.camera.lookAt(this.camLookCurrent.x, this.camLookCurrent.y, this.camLookCurrent.z);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(this.width, this.height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    if ('outputColorSpace' in this.renderer && THREE.SRGBColorSpace) {
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    } else if ('outputEncoding' in this.renderer && THREE.sRGBEncoding) {
      this.renderer.outputEncoding = THREE.sRGBEncoding;
    }
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.99;

    this.container.appendChild(this.renderer.domElement);

    // 1. 引き締めた環境光（台下懐・切石入隅・橋桁下・樹冠下層コアに深い暗部を残す）
    var hemiLight = new THREE.HemisphereLight(0xd4e8ff, 0x182014, 0.34);
    hemiLight.position.set(0, 24, 0);
    this.scene.add(hemiLight);

    // 2. 中景・背景（前景スツール〜木柵〜太鼓橋〜対岸第1樹林列）まで届く拡大シャドウフラスタム主光源
    var sunLight = new THREE.DirectionalLight(0xffe6ba, 2.12);
    sunLight.position.set(-11.5, 8.8, 4.6);
    sunLight.target.position.set(0.0, -0.4, -2.6);
    this.scene.add(sunLight.target);

    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.left = -9.8;
    sunLight.shadow.camera.right = 9.8;
    sunLight.shadow.camera.top = 10.4;
    sunLight.shadow.camera.bottom = -9.2;
    sunLight.shadow.camera.near = 1.5;
    sunLight.shadow.camera.far = 40.0;
    sunLight.shadow.bias = -0.00035;
    if ('normalBias' in sunLight.shadow) {
      sunLight.shadow.normalBias = 0.018;
    }
    this.sunLight = sunLight;
    this.scene.add(sunLight);

    // 3. 逆光リムライト（枝葉のサブサーフェス透過とかご編み縁の立体輪郭を引き立てる）
    var rimFillLight = new THREE.DirectionalLight(0x88bef8, 0.32);
    rimFillLight.position.set(9.5, 5.4, -10.5);
    this.scene.add(rimFillLight);

    var tEnv0 = performance.now();
    this.envMap = window.ProceduralTextures.createStudioGardenEnvMap(THREE, this.renderer);
    if (this.envMap) {
      this.scene.environment = this.envMap;
    }
    this.textureBuildTimeMs += (performance.now() - tEnv0);

    this.raycaster = new THREE.Raycaster();
    this.tablePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.30);
  };

  /**
   * 全素材 Sobel normalMap ＋ roughnessMap 対応PBRマテリアル初期化
   */
  KorokoroApp.prototype.initMaterials = function () {
    var THREE = window.THREE;
    var PT = window.ProceduralTextures;
    var t0 = performance.now();

    var texField = PT.createPlankedWalnutFieldTextures(THREE);
    var texFrameWood = PT.createFrameStraightWoodTextures(THREE);
    var texFelt = PT.createWoolFeltRunwayTextures(THREE);
    var texLeather = PT.createSaddleLeatherPadTextures(THREE);
    var texRush = PT.createCoiledRushPadTextures(THREE);

    var texBasketRed = PT.createDistinctBasketTextures(THREE, 'red_twill');
    var texBasketBlue = PT.createDistinctBasketTextures(THREE, 'blue_coiled');
    var texBasketGreen = PT.createDistinctBasketTextures(THREE, 'green_hex');
    var texRattanNat = PT.createDistinctBasketTextures(THREE, 'natural_rattan');
    var texBambooCushion = PT.createNaturalBambooCushionTextures(THREE);
    var texNaturalHemp = PT.createNaturalHempLinerTextures(THREE);

    var texStone = PT.createCutSandstoneBlockTextures(THREE);
    var texRod = PT.createBambooRubberRodTextures(THREE);
    var texBrass = PT.createHammeredBrassTextures(THREE);
    var texGloveCanvas = PT.createGloveCanvasTextures(THREE);
    var texGloveSuede = PT.createGloveSuedeTextures(THREE);

    var texBallRed = PT.createUrushiLacquerTextures(THREE, [232, 36, 44]);
    var texBallBlue = PT.createUrushiLacquerTextures(THREE, [24, 118, 212]);
    var texBallGreen = PT.createUrushiLacquerTextures(THREE, [26, 168, 88]);
    var texAmberShell = PT.createAmberGemTextures(THREE, false);
    var texAmberCore = PT.createAmberGemTextures(THREE, true);

    var texGround = PT.createMeadowGroundTextures(THREE);
    var texBroadSpray = PT.createBroadleafSprayTextures(THREE);
    var texMapleSpray = PT.createMapleSprayTextures(THREE);
    var texNeedleSpray = PT.createConiferNeedleSprayTextures(THREE);
    var texBark = PT.createTreeBarkTextures(THREE);
    var texPineBark = PT.createPineRedBarkTextures(THREE);
    var texRawWood = PT.createRawTurnedWoodTextures(THREE);
    var texTerracotta = PT.createTerracottaPotTextures(THREE);
    var texWater = PT.createGardenWaterTextures(THREE);
    var texAO = PT.createMultiplyContactAOTexture(THREE);

    this.textureBuildTimeMs += (performance.now() - t0);
    this.waterTexSet = texWater;
    this.aoTexture = texAO;

    // 1. 空ドーム＆庭園地形・清流・樹皮
    this.materials.matSkyGradient = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      fog: false
    });

    this.materials.matMeadowGround = new THREE.MeshStandardMaterial({
      map: texGround.map,
      normalMap: texGround.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: texGround.roughnessMap,
      roughness: 0.92,
      metalness: 0.01,
      vertexColors: true
    });

    this.materials.matGardenWater = new THREE.MeshPhysicalMaterial({
      map: texWater.map,
      normalMap: texWater.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: texWater.roughnessMap,
      roughness: 0.06,
      metalness: 0.04,
      clearcoat: 0.92,
      clearcoatRoughness: 0.07,
      reflectivity: 0.94,
      envMap: this.envMap,
      envMapIntensity: 1.35,
      transparent: true,
      opacity: 0.78,
      depthWrite: false
    });

    this.materials.matTreeBark = new THREE.MeshStandardMaterial({
      map: texBark.map,
      normalMap: texBark.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: texBark.roughnessMap,
      roughness: 0.92,
      metalness: 0.01,
      vertexColors: true
    });

    this.materials.matPineRedBark = new THREE.MeshStandardMaterial({
      map: texPineBark.map,
      normalMap: texPineBark.normalMap,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughnessMap: texPineBark.roughnessMap,
      color: 0xb87658,
      roughness: 0.90,
      metalness: 0.01
    });

    // 2. 5樹種別アルファ抜き枝葉スプレーマテリアル（サブサーフェス透過シェーダ注入・背景彩度抑制で台上緑と完全分離）
    this.materials.matFoliageZelkova = createFoliageSprayMaterial(THREE, texBroadSpray, 0x9ec86c, 0.76, 'zelkova');
    this.materials.matFoliageOak = createFoliageSprayMaterial(THREE, texBroadSpray, 0x76a256, 0.80, 'oak');
    this.materials.matFoliageMaple = createFoliageSprayMaterial(THREE, texMapleSpray, 0xa8cc78, 0.75, 'maple');
    this.materials.matFoliagePine = createFoliageSprayMaterial(THREE, texNeedleSpray, 0x5c8c62, 0.78, 'pine');
    this.materials.matFoliageCedar = createFoliageSprayMaterial(THREE, texNeedleSpray, 0x527f70, 0.82, 'cedar');

    this.materials.matFoliageCoreDark = new THREE.MeshStandardMaterial({
      map: texBroadSpray.map,
      normalMap: texBroadSpray.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: texBroadSpray.roughnessMap,
      color: 0x264428,
      roughness: 0.92,
      metalness: 0.0,
      alphaTest: 0.36,
      side: THREE.DoubleSide
    });

    this.materials.matBotanicalLeaf = new THREE.MeshStandardMaterial({
      map: texGround.map,
      normalMap: texGround.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: texGround.roughnessMap,
      color: 0x74a454,
      roughness: 0.66,
      metalness: 0.01,
      side: THREE.DoubleSide,
      vertexColors: true
    });

    this.materials.matFlowerBlossom = new THREE.MeshStandardMaterial({
      map: texGloveCanvas.map,
      normalMap: texGloveCanvas.normalMap,
      normalScale: new THREE.Vector2(0.25, 0.25),
      roughnessMap: texGloveCanvas.roughnessMap,
      color: 0xfff6e8,
      roughness: 0.64,
      metalness: 0.0,
      side: THREE.DoubleSide,
      vertexColors: true
    });

    // 3. 仕分け台8枚剥ぎ天板・外枠・フェルト・サドルレザー・い草座・切石壁
    this.materials.matPlankedWalnutField = new THREE.MeshPhysicalMaterial({
      map: texField.map,
      normalMap: texField.normalMap,
      normalScale: new THREE.Vector2(0.72, 0.72),
      roughnessMap: texField.roughnessMap,
      roughness: 0.42,
      metalness: 0.02,
      clearcoat: 0.24,
      clearcoatRoughness: 0.34,
      envMap: this.envMap,
      envMapIntensity: 0.56
    });

    this.materials.matFrameWood = new THREE.MeshPhysicalMaterial({
      map: texFrameWood.map,
      normalMap: texFrameWood.normalMap,
      normalScale: new THREE.Vector2(0.62, 0.62),
      roughnessMap: texFrameWood.roughnessMap,
      roughness: 0.30,
      metalness: 0.03,
      clearcoat: 0.30,
      clearcoatRoughness: 0.26,
      envMap: this.envMap,
      envMapIntensity: 0.60
    });

    this.materials.matWoolFeltRunway = new THREE.MeshStandardMaterial({
      map: texFelt.map,
      normalMap: texFelt.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: texFelt.roughnessMap,
      roughness: 0.90,
      metalness: 0.0
    });

    this.materials.matSaddleLeather = new THREE.MeshStandardMaterial({
      map: texLeather.map,
      normalMap: texLeather.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: texLeather.roughnessMap,
      roughness: 0.52,
      metalness: 0.02,
      envMap: this.envMap,
      envMapIntensity: 0.34
    });

    this.materials.matCoiledRushPad = new THREE.MeshStandardMaterial({
      map: texRush.map,
      normalMap: texRush.normalMap,
      normalScale: new THREE.Vector2(0.90, 0.90),
      roughnessMap: texRush.roughnessMap,
      roughness: 0.84,
      metalness: 0.0
    });

    this.materials.matSandstoneWall = new THREE.MeshStandardMaterial({
      map: texStone.map,
      normalMap: texStone.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: texStone.roughnessMap,
      roughness: 0.86,
      metalness: 0.02,
      vertexColors: true
    });

    this.materials.matSandstonePlain = new THREE.MeshStandardMaterial({
      map: texStone.map,
      normalMap: texStone.normalMap,
      normalScale: new THREE.Vector2(0.88, 0.88),
      roughnessMap: texStone.roughnessMap,
      roughness: 0.86,
      metalness: 0.02
    });

    this.materials.matMortarDark = new THREE.MeshStandardMaterial({
      map: texStone.map,
      normalMap: texStone.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: texStone.roughnessMap,
      color: 0x2c251d,
      roughness: 0.95,
      metalness: 0.0
    });

    this.materials.matMossTuft = new THREE.MeshStandardMaterial({
      map: texFelt.map,
      normalMap: texFelt.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: texFelt.roughnessMap,
      color: 0x5c7d3e,
      roughness: 0.92,
      metalness: 0.0
    });

    // 4. しなり棒・作業手袋・槌目真鍮・丸鑿鋼刃
    this.materials.matBambooRubberRod = new THREE.MeshPhysicalMaterial({
      map: texRod.map,
      normalMap: texRod.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: texRod.roughnessMap,
      roughness: 0.32,
      metalness: 0.04,
      clearcoat: 0.36,
      clearcoatRoughness: 0.24,
      envMap: this.envMap,
      envMapIntensity: 0.74
    });

    this.materials.matGloveCanvas = new THREE.MeshStandardMaterial({
      map: texGloveCanvas.map,
      normalMap: texGloveCanvas.normalMap,
      normalScale: new THREE.Vector2(0.70, 0.70),
      roughnessMap: texGloveCanvas.roughnessMap,
      roughness: 0.88,
      metalness: 0.01
    });

    this.materials.matGloveSuede = new THREE.MeshStandardMaterial({
      map: texGloveSuede.map,
      normalMap: texGloveSuede.normalMap,
      normalScale: new THREE.Vector2(0.60, 0.60),
      roughnessMap: texGloveSuede.roughnessMap,
      roughness: 0.72,
      metalness: 0.01
    });

    this.materials.matHammeredBrass = new THREE.MeshStandardMaterial({
      map: texBrass.map,
      normalMap: texBrass.normalMap,
      normalScale: new THREE.Vector2(0.88, 0.88),
      roughnessMap: texBrass.roughnessMap,
      roughness: 0.22,
      metalness: 0.90,
      envMap: this.envMap,
      envMapIntensity: 1.60
    });

    this.materials.matChiselSteel = new THREE.MeshStandardMaterial({
      map: texBrass.map,
      normalMap: texBrass.normalMap,
      normalScale: new THREE.Vector2(0.28, 0.28),
      roughnessMap: texBrass.roughnessMap,
      color: 0xcfd8e2,
      roughness: 0.18,
      metalness: 0.92,
      envMap: this.envMap,
      envMapIntensity: 1.45
    });

    // 5. 3種異形手編み浅籠（外壁3種 ＋ 明るい天然白竹内底クッション ＋ 明るい生成りナチュラルヘンプ内張り）
    this.materials.matRattanNatural = new THREE.MeshStandardMaterial({
      map: texRattanNat.map,
      normalMap: texRattanNat.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: texRattanNat.roughnessMap,
      roughness: 0.70,
      metalness: 0.02
    });

    this.materials.matBasketRed = new THREE.MeshStandardMaterial({
      map: texBasketRed.map,
      normalMap: texBasketRed.normalMap,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughnessMap: texBasketRed.roughnessMap,
      roughness: 0.50,
      metalness: 0.03,
      envMap: this.envMap,
      envMapIntensity: 0.55,
      side: THREE.DoubleSide
    });

    this.materials.matBasketBlue = new THREE.MeshStandardMaterial({
      map: texBasketBlue.map,
      normalMap: texBasketBlue.normalMap,
      normalScale: new THREE.Vector2(1.08, 1.08),
      roughnessMap: texBasketBlue.roughnessMap,
      roughness: 0.68,
      metalness: 0.02,
      envMap: this.envMap,
      envMapIntensity: 0.45,
      side: THREE.DoubleSide
    });

    this.materials.matBasketGreen = new THREE.MeshStandardMaterial({
      map: texBasketGreen.map,
      normalMap: texBasketGreen.normalMap,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughnessMap: texBasketGreen.roughnessMap,
      roughness: 0.48,
      metalness: 0.03,
      alphaTest: 0.5,
      envMap: this.envMap,
      envMapIntensity: 0.55,
      side: THREE.DoubleSide
    });

    this.materials.matBasketInnerNatural = new THREE.MeshStandardMaterial({
      map: texBambooCushion.map,
      normalMap: texBambooCushion.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: texBambooCushion.roughnessMap,
      color: 0xfff8eb,
      roughness: 0.62,
      metalness: 0.01,
      envMap: this.envMap,
      envMapIntensity: 0.48,
      side: THREE.DoubleSide
    });

    this.materials.matGreenLinenLiner = new THREE.MeshStandardMaterial({
      map: texNaturalHemp.map,
      normalMap: texNaturalHemp.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: texNaturalHemp.roughnessMap,
      roughness: 0.86,
      metalness: 0.0,
      envMap: this.envMap,
      envMapIntensity: 0.35,
      side: THREE.DoubleSide
    });

    // 6. 色彩の主役：鏡面透き漆ろくろ木球3色 ＆ 二層透け構造の琥珀共鳴珠
    this.materials.matBallRed = new THREE.MeshPhysicalMaterial({
      map: texBallRed.map,
      normalMap: texBallRed.normalMap,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughnessMap: texBallRed.roughnessMap,
      roughness: 0.08,
      metalness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.038,
      reflectivity: 0.96,
      envMap: this.envMap,
      envMapIntensity: 1.55
    });

    this.materials.matBallBlue = new THREE.MeshPhysicalMaterial({
      map: texBallBlue.map,
      normalMap: texBallBlue.normalMap,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughnessMap: texBallBlue.roughnessMap,
      roughness: 0.08,
      metalness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.038,
      reflectivity: 0.96,
      envMap: this.envMap,
      envMapIntensity: 1.55
    });

    this.materials.matBallGreen = new THREE.MeshPhysicalMaterial({
      map: texBallGreen.map,
      normalMap: texBallGreen.normalMap,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughnessMap: texBallGreen.roughnessMap,
      roughness: 0.08,
      metalness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.038,
      reflectivity: 0.96,
      envMap: this.envMap,
      envMapIntensity: 1.55
    });

    this.materials.matAmberBead = new THREE.MeshPhysicalMaterial({
      map: texAmberShell.map,
      normalMap: texAmberShell.normalMap,
      normalScale: new THREE.Vector2(0.16, 0.16),
      roughnessMap: texAmberShell.roughnessMap,
      roughness: 0.04,
      metalness: 0.02,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      reflectivity: 1.0,
      envMap: this.envMap,
      envMapIntensity: 1.65,
      transparent: true,
      opacity: 0.84
    });

    this.materials.matAmberCore = new THREE.MeshStandardMaterial({
      map: texAmberCore.map,
      normalMap: texAmberCore.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: texAmberCore.roughnessMap,
      roughness: 0.24,
      metalness: 0.08,
      emissive: 0x8a4800,
      emissiveIntensity: 0.45
    });

    // 7. 前景木工工房小物（削りかけろくろ木地・半透明薄鉋屑リボン・素焼き鉢）
    this.materials.matRawTurnedWood = new THREE.MeshStandardMaterial({
      map: texRawWood.map,
      normalMap: texRawWood.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: texRawWood.roughnessMap,
      roughness: 0.66,
      metalness: 0.01
    });

    this.materials.matWoodShaving = new THREE.MeshPhysicalMaterial({
      map: texRawWood.map,
      normalMap: texRawWood.normalMap,
      normalScale: new THREE.Vector2(0.38, 0.38),
      roughnessMap: texRawWood.roughnessMap,
      color: 0xfff7e6,
      roughness: 0.48,
      metalness: 0.0,
      emissive: 0x3b2914,
      emissiveIntensity: 0.16,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide
    });

    this.materials.matTerracotta = new THREE.MeshStandardMaterial({
      map: texTerracotta.map,
      normalMap: texTerracotta.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: texTerracotta.roughnessMap,
      roughness: 0.84,
      metalness: 0.01
    });

    // 8. 乗算接地AO影（toneMapped: false, fog: false）＆非言語弾道光滴
    this.materials.matContactAO = this.getContactAOMaterial(0.85);

    this.materials.matAimDewPearl = new THREE.MeshPhysicalMaterial({
      map: texAmberShell.map,
      roughnessMap: texAmberShell.roughnessMap,
      roughness: 0.12,
      metalness: 0.05,
      clearcoat: 0.90,
      emissive: 0x8f5600,
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.80
    });

    this.ballGeo = new THREE.SphereGeometry(this.sim.ballRadius, 36, 28);
    this.queueBallGeo = new THREE.SphereGeometry(0.245, 30, 22);
    this.hopperBallGeo = new THREE.SphereGeometry(0.142, 24, 18);
    this.beadShellGeo = new THREE.SphereGeometry(0.155, 28, 22);
    this.beadCoreGeo = new THREE.SphereGeometry(0.102, 20, 16);
    this.aoPlaneGeo = new THREE.PlaneGeometry(1, 1);
    this.aoPlaneGeo.rotateX(-Math.PI / 2);

    this.basketGeoCache = {};
  };

  /**
   * 3.3.E.3 二層透け構造の琥珀共鳴珠メッシュ生成（外側半透明シェル r=0.155m ＋ 内側黄金クラック・気泡コア球 r=0.102m）
   */
  KorokoroApp.prototype.createTranslucentAmberBeadMesh = function () {
    var THREE = window.THREE;
    var grp = new THREE.Group();

    var core = new THREE.Mesh(this.beadCoreGeo, this.materials.matAmberCore);
    core.rotation.set(Math.random() * 3.1, Math.random() * 3.1, 0);
    grp.add(core);

    var shell = new THREE.Mesh(this.beadShellGeo, this.materials.matAmberBead);
    shell.castShadow = true;
    shell.renderOrder = 2;
    grp.add(shell);

    return grp;
  };

  KorokoroApp.prototype.getContactAOMaterial = function (intensity, uniqueInstance) {
    var THREE = window.THREE;
    var clamped = clamp(intensity === undefined ? 0.80 : intensity, 0.0, 1.0);
    var key = Math.round(clamped * 20);
    if (!uniqueInstance && this.aoMatCache[key]) {
      return this.aoMatCache[key];
    }
    var mat = new THREE.MeshBasicMaterial({
      map: this.aoTexture,
      transparent: true,
      opacity: clamped,
      premultipliedAlpha: true,
      depthWrite: false,
      toneMapped: false,
      fog: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor
    });
    if (!uniqueInstance) {
      this.aoMatCache[key] = mat;
    }
    return mat;
  };

  KorokoroApp.prototype.createAOMesh = function (scaleX, scaleZ, yPos, intensity, dynamicOpacity) {
    var mat = this.getContactAOMaterial(intensity === undefined ? 0.78 : intensity, !!dynamicOpacity);
    var mesh = new window.THREE.Mesh(this.aoPlaneGeo, mat);
    mesh.scale.set(scaleX, 1, scaleZ);
    mesh.position.y = yPos;
    mesh.renderOrder = 1;
    return mesh;
  };

  // 起伏のある庭園地形・川床・丘陵斜面にぴたりと沿う乗算接地AOメッシュ生成
  KorokoroApp.prototype.createTerrainAOGeometry = function (cx, cz, rx, rz, evalYFn, yOffset) {
    var THREE = window.THREE;
    var g = new THREE.PlaneGeometry(rx * 2.0, rz * 2.0, 4, 4);
    g.rotateX(-Math.PI / 2);
    g.translate(cx, 0, cz);
    var pos = g.attributes.position;
    var off = yOffset === undefined ? 0.020 : yOffset;
    for (var i = 0; i < pos.count; i++) {
      pos.setY(i, evalYFn(pos.getX(i), pos.getZ(i)) + off);
    }
    g.computeVertexNormals();
    return g;
  };

  KorokoroApp.prototype.getBallMaterial = function (colorId) {
    if (colorId === 'red') return this.materials.matBallRed;
    if (colorId === 'blue') return this.materials.matBallBlue;
    return this.materials.matBallGreen;
  };

  KorokoroApp.prototype.getBasketMaterial = function (colorId) {
    if (colorId === 'red') return this.materials.matBasketRed;
    if (colorId === 'blue') return this.materials.matBasketBlue;
    return this.materials.matBasketGreen;
  };

  /**
   * 左上空から繊細な葉影ゴボ（木漏れ日）を落とす枝葉カードキャノピー（中央転走レーンとかご上空は日向として完全開放）
   */
  KorokoroApp.prototype.buildDappledSunlightGobo = function () {
    var THREE = window.THREE;
    this.goboGroup = new THREE.Group();
    this.scene.add(this.goboGroup);

    var goboCardGeo = new THREE.PlaneGeometry(1.55, 1.55, 1, 1);
    goboCardGeo.rotateX(-Math.PI * 0.35);

    var shadowTargets = [
      { px: -5.4, pz: -3.6, gy: 5.4, s: 1.15 },
      { px: -4.8, pz: -2.4, gy: 5.6, s: 0.95 },
      { px: -5.6, pz: -1.0, gy: 5.2, s: 1.25 },
      { px: -4.7, pz: 0.5,  gy: 5.5, s: 0.92 },
      { px: -5.5, pz: 1.9,  gy: 5.3, s: 1.20 },
      { px: -4.8, pz: 3.2,  gy: 5.7, s: 1.05 },
      { px: -5.8, pz: 4.2,  gy: 5.1, s: 1.30 },
      { px: -6.9, pz: -1.8, gy: 5.4, s: 1.45 },
      { px: -7.1, pz: 0.9,  gy: 5.2, s: 1.45 },
      { px: -3.6, pz: -4.3, gy: 5.8, s: 0.92 },
      { px: 5.0,  pz: -4.5, gy: 6.0, s: 1.10 }
    ];

    for (var i = 0; i < shadowTargets.length; i++) {
      var st = shadowTargets[i];
      var t = st.gy / 8.8;
      var gx = st.px - 11.5 * t;
      var gz = st.pz + 4.6 * t;
      var leaf = new THREE.Mesh(goboCardGeo, this.materials.matFoliageCoreDark);
      leaf.position.set(gx, st.gy, gz);
      leaf.rotation.set(0.25 * Math.sin(i * 1.7), i * 1.1, 0.25 * Math.cos(i * 1.3));
      leaf.scale.setScalar(st.s);
      leaf.castShadow = true;
      leaf.receiveShadow = false;
      this.goboGroup.add(leaf);
    }
  };

  /**
   * 空間構成（中景テラス不規則平石・木柵・5弁花ブッシュ・太鼓木橋 ＆ 背景清流・5樹種24本森林・二重遠景丘陵・空ドーム）
   */
  KorokoroApp.prototype.buildSkyAndEnvironment = function () {
    var THREE = window.THREE;
    var groundY = -2.45;
    this.groundY = groundY;

    function streamCenterZ(x) {
      return -11.5 + Math.sin(x * 0.16) * 1.55;
    }

    // 工房テラスから小川対岸を抜け、緩やかに谷へ下りながら二重丘陵稜線 (z=-27.5, -37.5) が立ち上がり上端13%に空ドームが抜ける地形関数
    function evalTerrainY(gx, gz) {
      var r = Math.hypot(gx, gz);
      var scZ = streamCenterZ(gx);
      var dStream = Math.abs(gz - scZ);
      var trench = dStream < 2.55 ? -Math.cos((dStream / 2.55) * Math.PI * 0.5) * 0.88 : 0.0;

      var hill = 0.0;
      if (gz < -14.8) {
        // 対岸樹林奥から谷間へ緩やかに下がり、二重稜線と上空13%の空ドームを美しくフレーミングする高台地形
        var valleyDrop = -smoothstep((-gz - 14.8) / 25.0) * 5.15;
        var ridge1 = Math.exp(-Math.pow((gz + 27.5) / 4.6, 2)) * (2.45 + 0.85 * Math.sin(gx * 0.15 - 1.05));
        var ridge2 = Math.exp(-Math.pow((gz + 37.5) / 6.0, 2)) * (5.35 + 1.10 * Math.cos(gx * 0.11 + 0.75));
        var centralSaddle = 1.0 - 0.34 * Math.exp(-Math.pow((gx + 0.6) / 8.5, 2));
        var rearCliffDrop = gz < -41.5 ? -smoothstep((-gz - 41.5) / 6.5) * 7.5 : 0.0;
        hill = valleyDrop + (ridge1 + ridge2) * centralSaddle + rearCliffDrop;
      } else if (r > 9.4) {
        hill = smoothstep((r - 9.4) / 14.0) * (0.42 + 0.25 * Math.sin(gx * 0.15) * Math.cos(gz * 0.14));
      }
      return groundY + hill + trench;
    }
    this.evalTerrainY = evalTerrainY;

    // 1. グラデーション空ドーム（地平の淡い白青霞〜上空の澄んだ群青まで滑らかに遷移）
    var skyGeo = new THREE.SphereGeometry(116, 32, 24);
    var skyPos = skyGeo.attributes.position;
    var skyColors = [];
    for (var i = 0; i < skyPos.count; i++) {
      var ny = clamp(skyPos.getY(i) / 116, -1, 1);
      // カメラ俯角でも遠景丘陵直上 (ny ≈ -0.18 .. +0.15) に美しい地平霞〜青空グラデーションが現れるよう設計
      var skyT = clamp((ny + 0.20) / 0.58, 0.0, 1.0);
      var curveT = Math.pow(skyT, 0.68);
      skyColors.push(
        lerp(0.84, 0.18, curveT),
        lerp(0.90, 0.46, curveT),
        lerp(0.94, 0.80, curveT)
      );
    }
    skyGeo.setAttribute('color', new THREE.Float32BufferAttribute(skyColors, 3));
    this.scene.add(new THREE.Mesh(skyGeo, this.materials.matSkyGradient));

    // 2. 起伏のある庭園地面（川床の湿潤暗色砂利・対岸〜二重丘陵の空気遠近霞ブレンド）
    var groundGeo = new THREE.PlaneGeometry(122, 86, 96, 86);
    groundGeo.rotateX(-Math.PI / 2);
    groundGeo.translate(0, 0, -9.0); // z ∈ [-52, +34]
    var gPos = groundGeo.attributes.position;
    var gCols = new Float32Array(gPos.count * 3);

    for (var g = 0; g < gPos.count; g++) {
      var gx = gPos.getX(g);
      var gz = gPos.getZ(g);
      var gy = evalTerrainY(gx, gz);
      gPos.setY(g, gy);

      var dStr = Math.abs(gz - streamCenterZ(gx));
      var bedFactor = dStr < 2.45 ? (1.0 - smoothstep(dStr / 2.45)) : 0.0;
      var bankDamp = (dStr >= 2.1 && dStr < 3.5) ? (1.0 - Math.abs(dStr - 2.65) / 0.85) * 0.34 : 0.0;
      var hillMist1 = gz < -19.0 ? smoothstep((-gz - 19.0) / 11.0) * 0.46 : 0.0;
      var hillMist2 = gz < -31.0 ? smoothstep((-gz - 31.0) / 10.0) * 0.36 : 0.0;
      var totalMist = clamp(hillMist1 + hillMist2, 0.0, 0.78);

      var cr = lerp(1.0, 0.22, bedFactor) * (1.0 - bankDamp);
      var cg = lerp(1.0, 0.26, bedFactor) * (1.0 - bankDamp * 0.85);
      var cb = lerp(1.0, 0.23, bedFactor) * (1.0 - bankDamp * 0.75);

      // 第1丘陵は穏やかな青翠霞、第2遠景丘陵は涼やかな青霞へ溶け込ませる
      cr = lerp(cr, 0.56, totalMist);
      cg = lerp(cg, 0.72, totalMist);
      cb = lerp(cb, 0.82, totalMist);

      gCols[g * 3] = cr;
      gCols[g * 3 + 1] = cg;
      gCols[g * 3 + 2] = cb;
    }
    groundGeo.setAttribute('color', new THREE.BufferAttribute(gCols, 3));
    groundGeo.computeVertexNormals();
    var groundMesh = new THREE.Mesh(groundGeo, this.materials.matMeadowGround);
    groundMesh.receiveShadow = true;
    this.scene.add(groundMesh);

    // 3. 川底が透ける清流水面
    var waterGeo = new THREE.PlaneGeometry(88, 4.8, 64, 8);
    waterGeo.rotateX(-Math.PI / 2);
    var wPos = waterGeo.attributes.position;
    for (var w = 0; w < wPos.count; w++) {
      var wx = wPos.getX(w);
      var wz = wPos.getZ(w);
      wPos.setZ(w, wz + streamCenterZ(wx));
      wPos.setY(w, groundY - 0.19);
    }
    waterGeo.computeVertexNormals();
    this.waterMesh = new THREE.Mesh(waterGeo, this.materials.matGardenWater);
    this.scene.add(this.waterMesh);

    // 4. 中景テラス：輪郭の異なる4種類の不規則五角〜六角自然平石ジオメトリ＋外周欠け抜けによる芝・苔への自然な溶け込み
    var terraceBaseGeo = new THREE.CylinderGeometry(7.65, 8.15, 0.28, 48);
    var terraceBaseMesh = new THREE.Mesh(terraceBaseGeo, this.materials.matMortarDark);
    terraceBaseMesh.position.set(0, groundY + 0.09, 0.15);
    terraceBaseMesh.receiveShadow = true;
    this.scene.add(terraceBaseMesh);

    var flagstoneVariants = [
      createIrregularPolygonStoneShape(THREE, 0.76, 0.64, 5, 1103),
      createIrregularPolygonStoneShape(THREE, 0.82, 0.60, 6, 1217),
      createIrregularPolygonStoneShape(THREE, 0.70, 0.68, 5, 1327),
      createIrregularPolygonStoneShape(THREE, 0.78, 0.66, 6, 1439)
    ];
    var flagGeos = [];
    for (var fv = 0; fv < 4; fv++) {
      var fg = new THREE.ExtrudeGeometry(flagstoneVariants[fv], {
        depth: 0.068,
        bevelEnabled: true,
        bevelThickness: 0.022,
        bevelSize: 0.024,
        bevelSegments: 2,
        curveSegments: 5
      });
      fg.rotateX(Math.PI / 2);
      assignBoxProjectedUVs(fg, 'x', 0.70, 0.70);
      flagGeos.push(fg);
    }

    var variantBuckets = [[], [], [], []];
    var ringDefs = [
      { n: 11, rad: 3.10, dropProb: 0.0 },
      { n: 19, rad: 5.05, dropProb: 0.08 },
      { n: 26, rad: 6.95, dropProb: 0.28 } // 外周リングの一部を抜いて苔・野芝へ自然に溶け込ませる
    ];
    var dummy = new THREE.Object3D();
    var stSeed = 0;
    for (var ri = 0; ri < ringDefs.length; ri++) {
      var rg = ringDefs[ri];
      for (var k = 0; k < rg.n; k++) {
        stSeed++;
        if (rg.dropProb > 0 && seededRand(stSeed, 17) < rg.dropProb) continue;
        var ang = (k / rg.n) * Math.PI * 2.0 + ri * 0.31 + (seededRand(stSeed, 29) - 0.5) * 0.12;
        var jitR = rg.rad + (seededRand(stSeed, 41) - 0.5) * 0.38;
        var jitY = groundY + 0.295 + (seededRand(stSeed, 53) - 0.5) * 0.024;
        dummy.position.set(Math.cos(ang) * jitR, jitY, Math.sin(ang) * jitR + 0.15);
        dummy.rotation.set(0, seededRand(stSeed, 67) * Math.PI * 2.0, 0);
        var sx = 0.88 + seededRand(stSeed, 79) * 0.36;
        var sz = 0.88 + seededRand(stSeed, 89) * 0.36;
        dummy.scale.set(sx, 1.0, sz);
        dummy.updateMatrix();
        var vChoice = (stSeed + k) & 3;
        variantBuckets[vChoice].push({ matrix: dummy.matrix.clone(), seed: stSeed });
      }
    }

    // 太鼓木橋へ向かう不規則飛び石7枚も同じ4種自然平石バケットへ合流
    for (var sp = 0; sp < 7; sp++) {
      var spT = sp / 6;
      var spX = lerp(0.0, -0.78, spT) + Math.sin(sp * 2.1) * 0.20;
      var spZ = lerp(-6.5, -8.95, spT);
      dummy.position.set(spX, evalTerrainY(spX, spZ) + 0.065, spZ);
      dummy.rotation.set(0, seededRand(sp + 200, 97) * Math.PI * 2.0, 0);
      dummy.scale.set(0.68, 0.92, 0.56);
      dummy.updateMatrix();
      variantBuckets[sp & 3].push({ matrix: dummy.matrix.clone(), seed: 300 + sp });
    }

    var matFlagstoneInst = this.materials.matSandstonePlain.clone();
    var tmpColor = new THREE.Color();
    for (var vb = 0; vb < 4; vb++) {
      var list = variantBuckets[vb];
      if (list.length === 0) continue;
      var inst = new THREE.InstancedMesh(flagGeos[vb], matFlagstoneInst, list.length);
      inst.receiveShadow = true;
      inst.castShadow = true;
      for (var m = 0; m < list.length; m++) {
        inst.setMatrixAt(m, list[m].matrix);
        var sd = list[m].seed;
        var sh = 0.82 + seededRand(sd, 107) * 0.30;
        var warm = (seededRand(sd, 113) - 0.5) * 0.07;
        var mossT = seededRand(sd, 127) > 0.66 ? 0.09 : 0.0;
        tmpColor.setRGB(sh * (1.0 + warm - mossT), sh, sh * (0.95 - warm - mossT * 0.5));
        inst.setColorAt(m, tmpColor);
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      this.scene.add(inst);
    }

    // 環境乗算接地AOメッシュ収集リスト（全樹木24・全低木22・木柵支柱10・橋桁下を一括統合して1ドローコール化）
    this.envAOGeos = [];

    // 5. テラス奥縁の木柵（支柱10本＋根元AO）＆ アルファ抜き枝葉＋5弁花ブッシュ22株（＋株元AO）
    this.buildTerraceFenceAndShrubs(groundY, evalTerrainY);

    // 6. 太鼓木橋（石工反り花八角礎石4基＋橋桁直下の水面・両岸接地AO）
    this.buildArchedWoodenBridge(groundY, streamCenterZ(-0.8), evalTerrainY);

    // 7. 水中丸石45個・両岸苔岩110個・水辺葦シダ56株
    this.buildStreamStonesAndReeds(groundY, streamCenterZ, evalTerrainY);

    // 8. 5樹種別アーキタイプ森林24本（ケヤキ5・川辺モミジ4・コナラ5・赤松4・遠景杉6 ＋ 全24本根元AO）
    this.buildGardenForestTrees(groundY, streamCenterZ, evalTerrainY);

    if (this.envAOGeos.length > 0) {
      var mergedEnvAO = mergeBufferGeometries(THREE, this.envAOGeos);
      var envAOMesh = new THREE.Mesh(mergedEnvAO, this.getContactAOMaterial(0.66));
      envAOMesh.renderOrder = 1;
      this.scene.add(envAOMesh);
    }
  };

  KorokoroApp.prototype.buildTerraceFenceAndShrubs = function (groundY, evalTerrainY) {
    var THREE = window.THREE;
    var fenceGroup = new THREE.Group();
    this.scene.add(fenceGroup);

    var postPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.115, 0.0),
      new THREE.Vector2(0.105, 0.86),
      new THREE.Vector2(0.115, 0.91),
      new THREE.Vector2(0.082, 1.00),
      new THREE.Vector2(0.001, 1.03)
    ];
    var postGeo = new THREE.LatheGeometry(postPts, 16);
    setGeometryUniformVertexColor(THREE, postGeo, 1.0, 1.0, 1.0);

    var railShape = createRoundedRectShape(THREE, 1.72, 0.09, 0.03);
    var railGeo = new THREE.ExtrudeGeometry(railShape, {
      depth: 0.07,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2
    });
    assignBoxProjectedUVs(railGeo, 'x', 0.6, 1.0);

    var sides = [-1, 1];
    for (var s = 0; s < sides.length; s++) {
      var dir = sides[s];
      var postPositions = [];
      for (var p = 0; p < 5; p++) {
        var px = dir * (2.05 + p * 1.56);
        var pz = -6.95 + Math.pow(Math.abs(px) / 8.5, 1.8) * 1.35;
        var py = Math.max(groundY + 0.24, evalTerrainY(px, pz));
        postPositions.push({ x: px, y: py, z: pz });

        var post = new THREE.Mesh(postGeo, this.materials.matTreeBark);
        post.position.set(px, py, pz);
        post.rotation.y = p * 0.8;
        post.castShadow = true;
        post.receiveShadow = true;
        fenceGroup.add(post);

        // 丸太支柱10本の根元接地AO (半径0.38m)
        this.envAOGeos.push(this.createTerrainAOGeometry(px, pz, 0.38, 0.38, function () { return py; }, 0.016));
      }

      for (var r = 0; r < 4; r++) {
        var a = postPositions[r];
        var b = postPositions[r + 1];
        var mx = (a.x + b.x) * 0.5;
        var mz = (a.z + b.z) * 0.5;
        var my = (a.y + b.y) * 0.5;
        var yaw = Math.atan2(b.x - a.x, b.z - a.z) - Math.PI * 0.5;

        for (var tier = 0; tier < 2; tier++) {
          var rail = new THREE.Mesh(railGeo, this.materials.matFrameWood);
          rail.position.set(mx, my + (tier === 0 ? 0.35 : 0.72), mz - 0.035);
          rail.rotation.y = -yaw;
          rail.castShadow = true;
          rail.receiveShadow = true;
          fenceGroup.add(rail);
        }
      }
    }

    // 中景の低木ブッシュ22株：不透明迷彩球を廃止し、小ぶりな暗色コア＋12枚のアルファ抜き広葉スプレーカード＋5弁小花メッシュに刷新
    var shrubSprayGeo = createCanopySprayClusterGeometry(THREE, 12, 0.44, 0.36, 0.44, 809);
    var shrubCoreGeo = new THREE.IcosahedronGeometry(0.24, 1);
    shrubCoreGeo.scale(1.1, 0.75, 1.1);
    var blossomGeoWhite = createFivePetalFlowerGeometry(THREE, 0.078, 1.0, 0.97, 0.88);
    var blossomGeoCream = createFivePetalFlowerGeometry(THREE, 0.074, 1.0, 0.92, 0.74);

    var shrubSprayParts = [];
    var shrubCoreParts = [];
    var shrubFlowerParts = [];
    var dummy = new THREE.Object3D();

    for (var bIdx = 0; bIdx < 22; bIdx++) {
      var isLeft = (bIdx % 2 === 0);
      var idxHalf = Math.floor(bIdx / 2);
      var bx = (isLeft ? -1 : 1) * (1.85 + idxHalf * 0.72 + (seededRand(bIdx, 101) - 0.5) * 0.35);
      var bz = -6.55 - (idxHalf % 3) * 0.65 + Math.pow(Math.abs(bx) / 8.8, 1.7) * 1.25;
      var by = Math.max(groundY + 0.24, evalTerrainY(bx, bz));
      var bushScale = 0.82 + seededRand(bIdx, 113) * 0.46;

      // 株元乗算接地AO (半径0.75m)
      this.envAOGeos.push(this.createTerrainAOGeometry(bx, bz, 0.75 * bushScale, 0.75 * bushScale, function () { return by; }, 0.016));

      dummy.position.set(bx, by + 0.22 * bushScale, bz);
      dummy.rotation.set(0, bIdx * 1.1, 0);
      dummy.scale.set(bushScale, bushScale * 0.85, bushScale);
      dummy.updateMatrix();
      shrubCoreParts.push(transformGeometry(shrubCoreGeo.clone(), dummy.matrix));

      dummy.position.set(bx, by + 0.30 * bushScale, bz);
      dummy.rotation.set((seededRand(bIdx, 131) - 0.5) * 0.2, bIdx * 1.7, 0);
      dummy.scale.set(bushScale, bushScale, bushScale);
      dummy.updateMatrix();
      shrubSprayParts.push(transformGeometry(shrubSprayGeo.clone(), dummy.matrix));

      if (bIdx % 3 !== 2) {
        var fBase = (bIdx % 2 === 0) ? blossomGeoWhite : blossomGeoCream;
        for (var fl = 0; fl < 4; fl++) {
          var fa = fl * 1.65 + bIdx;
          var fr = (0.16 + (fl % 2) * 0.14) * bushScale;
          dummy.position.set(bx + Math.cos(fa) * fr, by + (0.48 + (fl % 2) * 0.09) * bushScale, bz + Math.sin(fa) * fr);
          dummy.rotation.set(0.35 * Math.sin(fa), -fa, 0.25 * Math.cos(fa));
          dummy.scale.setScalar(0.85 + (fl % 2) * 0.2);
          dummy.updateMatrix();
          shrubFlowerParts.push(transformGeometry(fBase.clone(), dummy.matrix));
        }
      }
    }

    var shrubCoreMesh = new THREE.Mesh(mergeBufferGeometries(THREE, shrubCoreParts), this.materials.matFoliageCoreDark);
    shrubCoreMesh.castShadow = true;
    fenceGroup.add(shrubCoreMesh);

    var shrubSprayMesh = new THREE.Mesh(mergeBufferGeometries(THREE, shrubSprayParts), this.materials.matFoliageOak);
    shrubSprayMesh.castShadow = true;
    shrubSprayMesh.receiveShadow = true;
    fenceGroup.add(shrubSprayMesh);

    if (shrubFlowerParts.length > 0) {
      var shrubFlMesh = new THREE.Mesh(mergeBufferGeometries(THREE, shrubFlowerParts), this.materials.matFlowerBlossom);
      shrubFlMesh.castShadow = true;
      fenceGroup.add(shrubFlMesh);
    }
  };

  KorokoroApp.prototype.buildArchedWoodenBridge = function (groundY, centerZ, evalTerrainY) {
    var THREE = window.THREE;
    var bridgeX = -0.8;
    var bridgeGroup = new THREE.Group();
    bridgeGroup.position.set(bridgeX, groundY, centerZ);
    this.scene.add(bridgeGroup);

    var spanLen = 5.2;
    var halfSpan = spanLen * 0.5;
    var bridgeW = 1.62;
    var archRise = 0.86;

    function archY(zLocal) {
      var n = clamp(zLocal / halfSpan, -1, 1);
      return 0.18 + (1.0 - n * n) * archRise;
    }

    var girderSides = [-0.64, 0.64];
    for (var gs = 0; gs < girderSides.length; gs++) {
      var gx = girderSides[gs];
      var gPts = [];
      for (var gi = 0; gi <= 16; gi++) {
        var gz = -halfSpan + (gi / 16) * spanLen;
        gPts.push(new THREE.Vector3(gx, archY(gz) - 0.08, gz));
      }
      var girderGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(gPts), 24, 0.085, 8, false);
      var girder = new THREE.Mesh(girderGeo, this.materials.matFrameWood);
      girder.castShadow = true;
      girder.receiveShadow = true;
      bridgeGroup.add(girder);
    }

    var plankShape = createRoundedRectShape(THREE, bridgeW, 0.32, 0.04);
    var plankGeo = new THREE.ExtrudeGeometry(plankShape, {
      depth: 0.055,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2
    });
    plankGeo.rotateX(Math.PI / 2);
    assignBoxProjectedUVs(plankGeo, 'x', 0.55, 0.8);

    for (var p = 0; p < 14; p++) {
      var t = (p + 0.5) / 14;
      var pz = -halfSpan + t * spanLen;
      var py = archY(pz) + 0.04;
      var slope = (-2.0 * pz / (halfSpan * halfSpan)) * archRise;
      var plank = new THREE.Mesh(plankGeo, this.materials.matFrameWood);
      plank.position.set(0, py, pz);
      plank.rotation.x = -Math.atan(slope);
      plank.castShadow = true;
      plank.receiveShadow = true;
      bridgeGroup.add(plank);
    }

    // 欄干親柱・束柱（面取り角柱Lathe）＋真鍮擬宝珠
    var newelPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.078, 0.0),
      new THREE.Vector2(0.070, 0.08),
      new THREE.Vector2(0.066, 0.68),
      new THREE.Vector2(0.074, 0.74),
      new THREE.Vector2(0.001, 0.76)
    ];
    var newelGeo = new THREE.LatheGeometry(newelPts, 8);
    var giboshiPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.082, 0.01),
      new THREE.Vector2(0.068, 0.05),
      new THREE.Vector2(0.092, 0.11),
      new THREE.Vector2(0.045, 0.19),
      new THREE.Vector2(0.001, 0.24)
    ];
    var giboshiGeo = new THREE.LatheGeometry(giboshiPts, 16);

    var postZs = [-halfSpan + 0.24, -halfSpan * 0.34, halfSpan * 0.34, halfSpan - 0.24];
    for (var hs = 0; hs < 2; hs++) {
      var hx = hs === 0 ? -0.74 : 0.74;
      for (var pzIdx = 0; pzIdx < postZs.length; pzIdx++) {
        var zPos = postZs[pzIdx];
        var isMainNewel = (pzIdx === 0 || pzIdx === postZs.length - 1);
        var pH = isMainNewel ? 0.76 : 0.64;
        var baseY = archY(zPos);

        var post = new THREE.Mesh(newelGeo, this.materials.matFrameWood);
        post.scale.set(isMainNewel ? 1.0 : 0.78, pH / 0.76, isMainNewel ? 1.0 : 0.78);
        post.position.set(hx, baseY, zPos);
        post.rotation.y = Math.PI * 0.125;
        post.castShadow = true;
        bridgeGroup.add(post);

        if (isMainNewel) {
          var cap = new THREE.Mesh(giboshiGeo, this.materials.matHammeredBrass);
          cap.position.set(hx, baseY + pH, zPos);
          cap.castShadow = true;
          bridgeGroup.add(cap);
        }
      }

      for (var railLv = 0; railLv < 2; railLv++) {
        var hOffset = railLv === 0 ? 0.62 : 0.34;
        var rRadius = railLv === 0 ? 0.044 : 0.028;
        var rPts = [];
        for (var ri = 0; ri <= 16; ri++) {
          var rz = (-halfSpan + 0.18) + (ri / 16) * (spanLen - 0.36);
          rPts.push(new THREE.Vector3(hx, archY(rz) + hOffset, rz));
        }
        var handrail = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rPts), 24, rRadius, 10, false),
          this.materials.matFrameWood
        );
        handrail.castShadow = true;
        bridgeGroup.add(handrail);
      }
    }

    // 3.3.D.3 橋詰4隅の礎石を素のCylinderから段付き面取り・反り花意匠の八角切石台座に変更
    var abutGeo = createCarvedStonePedestalGeometry(THREE, 0.40, 0.54, 0.42, 8);
    var abutCoords = [[-0.65, -halfSpan], [0.65, -halfSpan], [-0.65, halfSpan], [0.65, halfSpan]];
    for (var ab = 0; ab < abutCoords.length; ab++) {
      var ax = abutCoords[ab][0];
      var az = abutCoords[ab][1];
      var am = new THREE.Mesh(abutGeo, this.materials.matSandstonePlain);
      am.position.set(ax, -0.14, az);
      am.rotation.y = Math.PI * 0.125;
      am.receiveShadow = true;
      am.castShadow = true;
      bridgeGroup.add(am);

      // 両岸橋礎石の接地AO
      this.envAOGeos.push(this.createTerrainAOGeometry(bridgeX + ax, centerZ + az, 0.82, 0.82, evalTerrainY, 0.022));
    }

    // 橋桁直下の川床・両岸を締める濃い乗算落ち影AO（橋が水面から浮いて見える現象を根絶）
    this.envAOGeos.push(this.createTerrainAOGeometry(bridgeX, centerZ, 1.35, 2.95, evalTerrainY, 0.032));
  };

  KorokoroApp.prototype.buildStreamStonesAndReeds = function (groundY, streamCenterZ, evalTerrainY) {
    var THREE = window.THREE;
    var dummy = new THREE.Object3D();
    var tmpColor = new THREE.Color();

    var rockGeo = new THREE.IcosahedronGeometry(0.40, 2);
    var rPos = rockGeo.attributes.position;
    for (var rv = 0; rv < rPos.count; rv++) {
      var rx = rPos.getX(rv), ry = rPos.getY(rv), rz = rPos.getZ(rv);
      var n = 1.0 + 0.18 * Math.sin(rx * 8.5 + 0.7) * Math.cos(ry * 7.2 - 0.4) + 0.10 * Math.sin(rz * 11.0);
      rPos.setXYZ(rv, rx * n, ry * n * 0.68, rz * n);
    }
    rockGeo.computeVertexNormals();

    var matSubmerged = this.materials.matSandstonePlain.clone();
    var subCount = 45;
    var subInst = new THREE.InstancedMesh(rockGeo, matSubmerged, subCount);
    for (var i = 0; i < subCount; i++) {
      var sx = -20.0 + (i / (subCount - 1)) * 40.0 + (seededRand(i, 201) - 0.5) * 0.8;
      var sz = streamCenterZ(sx) + (seededRand(i, 211) - 0.5) * 3.1;
      var sy = evalTerrainY(sx, sz) + 0.04;
      dummy.position.set(sx, sy, sz);
      dummy.rotation.set(0, seededRand(i, 223) * Math.PI * 2, 0);
      dummy.scale.set(0.65 + seededRand(i, 227) * 0.55, 0.42, 0.55 + seededRand(i, 233) * 0.50);
      dummy.updateMatrix();
      subInst.setMatrixAt(i, dummy.matrix);

      var sh = 0.34 + seededRand(i, 239) * 0.26;
      tmpColor.setRGB(sh * 0.82, sh * 0.96, sh * 0.88);
      subInst.setColorAt(i, tmpColor);
    }
    subInst.instanceMatrix.needsUpdate = true;
    if (subInst.instanceColor) subInst.instanceColor.needsUpdate = true;
    this.scene.add(subInst);

    var matBankRock = this.materials.matSandstonePlain.clone();
    var bankCount = 110;
    var bankInst = new THREE.InstancedMesh(rockGeo, matBankRock, bankCount);
    bankInst.castShadow = true;
    bankInst.receiveShadow = true;

    for (var b = 0; b < bankCount; b++) {
      var bx = -24.0 + (b / (bankCount - 1)) * 48.0 + (seededRand(b, 307) - 0.5) * 0.7;
      var side = (b % 2 === 0) ? -1 : 1;
      if (Math.abs(bx + 0.8) < 0.95) bx += 1.65;
      var bz = streamCenterZ(bx) + side * (2.15 + seededRand(b, 311) * 0.95);
      var by = evalTerrainY(bx, bz) + 0.08;

      dummy.position.set(bx, by, bz);
      dummy.rotation.set((seededRand(b, 347) - 0.5) * 0.3, seededRand(b, 353) * Math.PI * 2, 0);
      dummy.scale.set(0.58 + seededRand(b, 317) * 1.15, 0.45 + seededRand(b, 331) * 0.65, 0.55 + seededRand(b, 337) * 1.05);
      dummy.updateMatrix();
      bankInst.setMatrixAt(b, dummy.matrix);

      var bTone = 0.66 + seededRand(b, 359) * 0.36;
      var moss = seededRand(b, 367) > 0.45 ? 0.20 : 0.0;
      tmpColor.setRGB(bTone * (1.0 - moss * 0.8), bTone * (1.0 + moss * 0.22), bTone * (0.94 - moss * 0.7));
      bankInst.setColorAt(b, tmpColor);
    }
    bankInst.instanceMatrix.needsUpdate = true;
    if (bankInst.instanceColor) bankInst.instanceColor.needsUpdate = true;
    this.scene.add(bankInst);

    var bladeGeos = [];
    for (var bl = 0; bl < 5; bl++) {
      var bAng = (bl / 5) * Math.PI * 2.0 + 0.3;
      var lean = 0.26 + (bl % 3) * 0.14;
      var hBlade = 0.68 + (bl % 2) * 0.22;
      var segs = 6;
      var bPositions = [], bUvs = [], bIndices = [];
      for (var s = 0; s <= segs; s++) {
        var st = s / segs;
        var w = (1.0 - st * 0.88) * 0.055;
        var rOut = lean * st * st;
        var yOut = hBlade * st * (1.0 - 0.14 * st * st);
        var cx = Math.cos(bAng) * rOut, cz = Math.sin(bAng) * rOut;
        var px = -Math.sin(bAng) * w, pz = Math.cos(bAng) * w;
        bPositions.push(cx - px, yOut, cz - pz, cx + px, yOut, cz + pz);
        bUvs.push(0, st, 1, st);
        if (s < segs) {
          var row0 = s * 2;
          bIndices.push(row0, row0 + 1, row0 + 2, row0 + 1, row0 + 3, row0 + 2);
        }
      }
      var bg = new THREE.BufferGeometry();
      bg.setAttribute('position', new THREE.Float32BufferAttribute(bPositions, 3));
      bg.setAttribute('uv', new THREE.Float32BufferAttribute(bUvs, 2));
      bg.setIndex(bIndices);
      bg.computeVertexNormals();
      bladeGeos.push(bg);
    }
    var tuftGeo = mergeBufferGeometries(THREE, bladeGeos);
    setGeometryUniformVertexColor(THREE, tuftGeo, 1.0, 1.0, 1.0);
    var matReeds = this.materials.matBotanicalLeaf.clone();

    var reedCount = 56;
    var reedInst = new THREE.InstancedMesh(tuftGeo, matReeds, reedCount);
    reedInst.castShadow = true;
    for (var rc = 0; rc < reedCount; rc++) {
      var rxPos = -21.0 + (rc / (reedCount - 1)) * 42.0 + (seededRand(rc, 401) - 0.5) * 0.6;
      if (Math.abs(rxPos + 0.8) < 1.15) rxPos -= 1.85;
      var rSide = (rc % 2 === 0) ? -1 : 1;
      var rzPos = streamCenterZ(rxPos) + rSide * (2.05 + seededRand(rc, 409) * 0.85);
      var ryPos = evalTerrainY(rxPos, rzPos);
      var rScale = 0.75 + seededRand(rc, 419) * 0.65;

      dummy.position.set(rxPos, ryPos, rzPos);
      dummy.rotation.set(0, seededRand(rc, 431) * Math.PI * 2, 0);
      dummy.scale.set(rScale, rScale, rScale);
      dummy.updateMatrix();
      reedInst.setMatrixAt(rc, dummy.matrix);

      var gTint = 0.72 + seededRand(rc, 439) * 0.36;
      tmpColor.setRGB(gTint * 0.90, gTint * 1.02, gTint * 0.82);
      reedInst.setColorAt(rc, tmpColor);
    }
    reedInst.instanceMatrix.needsUpdate = true;
    if (reedInst.instanceColor) reedInst.instanceColor.needsUpdate = true;
    this.scene.add(reedInst);
  };

  /**
   * 3.3.C 明確に形・幹・枝ぶり・色が異なる5樹種アーキタイプ森林（計24本）＋全樹根元の地形追従乗算接地AO
   * 1. 箒立ちケヤキ大樹（5本）：4方向バットレス根張り＋急角度扇状5本太枝＋逆三角形9房（空抜け窓あり）
   * 2. 川辺の斜め差し枝モミジ（4本）：水面へ20〜26°傾くS字曲幹＋水平5段の扁平「棚作り」葉棚（紅差し掌状葉）
   * 3. 丸冠クヌギ・コナラ雑木（5本）：地上0.85mで太く二股・三股にうねる古木幹＋非対称6房の重厚丸冠
   * 4. 庭仕立ての赤松（4本）：赤褐色亀甲樹皮(#7e442c)の大きくうねる肘見せ曲幹＋水平円盤状の松葉雲パッド6段
   * 5. 遠景の細身杉・檜（6本）：高さ4.4〜5.5m直幹＋7〜8段の非対称垂れ枝ティア（片側下枝抜け個体差＋青緑空気遠近）
   */
  KorokoroApp.prototype.buildGardenForestTrees = function (groundY, streamCenterZ, evalTerrainY) {
    var THREE = window.THREE;
    var dummy = new THREE.Object3D();

    function makeTaperedBranchTube(pts, rStart, rEnd, tubularSegs, radialSegs) {
      var curve = new THREE.CatmullRomCurve3(pts);
      var frames = curve.computeFrenetFrames(tubularSegs, false);
      var pos = [], uvs = [], idx = [];
      for (var i = 0; i <= tubularSegs; i++) {
        var u = i / tubularSegs;
        var p = curve.getPointAt(u);
        var N = frames.normals[i];
        var B = frames.binormals[i];
        var rad = lerp(rStart, rEnd, Math.pow(u, 0.78));
        for (var j = 0; j <= radialSegs; j++) {
          var v = j / radialSegs;
          var th = v * Math.PI * 2.0;
          var c = Math.cos(th), s = Math.sin(th);
          pos.push(
            p.x + rad * (c * N.x + s * B.x),
            p.y + rad * (c * N.y + s * B.y),
            p.z + rad * (c * N.z + s * B.z)
          );
          uvs.push(v, u * 2.5);
        }
      }
      for (var ri = 0; ri < tubularSegs; ri++) {
        for (var ci = 0; ci < radialSegs; ci++) {
          var a = ri * (radialSegs + 1) + ci;
          var b = (ri + 1) * (radialSegs + 1) + ci;
          var d = ri * (radialSegs + 1) + (ci + 1);
          var e = (ri + 1) * (radialSegs + 1) + (ci + 1);
          idx.push(a, b, d, b, e, d);
        }
      }
      var g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      setGeometryUniformVertexColor(THREE, g, 1.0, 1.0, 1.0);
      return g;
    }

    function makeButtressBaseTrunk(hTop, rBase, rTop, flareAmp, leanX, leanZ) {
      var segs = 10, rads = 14;
      var pos = [], uvs = [], idx = [];
      for (var i = 0; i <= segs; i++) {
        var h = i / segs;
        var cx = Math.sin(h * Math.PI * 0.65) * leanX;
        var cz = Math.sin(h * Math.PI * 0.65) * leanZ;
        var r = lerp(rBase, rTop, Math.pow(h, 0.68));
        for (var j = 0; j <= rads; j++) {
          var u = j / rads;
          var th = u * Math.PI * 2.0;
          var flare = (1.0 - smoothstep(h / 0.34)) * flareAmp * Math.max(0.0, Math.cos(th * 4.0));
          var rr = r + flare;
          pos.push(cx + Math.cos(th) * rr, h * hTop, cz + Math.sin(th) * rr);
          uvs.push(u, h * 1.8);
        }
      }
      for (var ri = 0; ri < segs; ri++) {
        for (var rj = 0; rj < rads; rj++) {
          var a = ri * (rads + 1) + rj;
          var b = (ri + 1) * (rads + 1) + rj;
          var d = ri * (rads + 1) + (rj + 1);
          var e = (ri + 1) * (rads + 1) + (rj + 1);
          idx.push(a, d, b, d, e, b);
        }
      }
      var g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      setGeometryUniformVertexColor(THREE, g, 1.0, 1.0, 1.0);
      return g;
    }

    // 樹種ごとの専用スプレー房プロトタイプ（20〜24枚湾曲カード＋球面ドーム法線転写）
    var zelkovaClusterGeo = createCanopySprayClusterGeometry(THREE, 22, 0.68, 0.56, 0.68, 1511);
    var maplePadGeo = createCanopySprayClusterGeometry(THREE, 20, 0.88, 0.33, 0.84, 2417); // sy=0.38 扁平棚作り
    var oakClusterGeo = createCanopySprayClusterGeometry(THREE, 24, 0.86, 0.68, 0.84, 3319);
    var pineCloudPadGeo = createCanopySprayClusterGeometry(THREE, 22, 0.84, 0.26, 0.80, 4211); // 水平円盤松葉雲パッド
    var cedarDroopTierGeo = createCanopySprayClusterGeometry(THREE, 18, 0.78, 0.42, 0.78, 5113);

    var darkCoreSmall = new THREE.IcosahedronGeometry(0.38, 1);
    darkCoreSmall.scale(1.0, 0.65, 1.0);

    var generalBarkParts = [];
    var pineRedBarkParts = [];
    var darkCoreParts = [];
    var zelkovaLeafParts = [];
    var mapleLeafParts = [];
    var oakLeafParts = [];
    var pineLeafParts = [];
    var cedarLeafParts = [];

    function pushTransformed(targetList, srcGeo, px, py, pz, rx, ry, rz, sx, sy, sz, tintR, tintG, tintB) {
      dummy.position.set(px, py, pz);
      dummy.rotation.set(rx, ry, rz);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      var g = srcGeo.clone();
      g.applyMatrix4(dummy.matrix);
      if (tintR !== undefined) {
        var colAttr = g.attributes.color;
        if (colAttr) {
          for (var c = 0; c < colAttr.count; c++) {
            colAttr.setXYZ(c, colAttr.getX(c) * tintR, colAttr.getY(c) * tintG, colAttr.getZ(c) * tintB);
          }
        } else {
          setGeometryUniformVertexColor(THREE, g, tintR, tintG, tintB);
        }
      }
      targetList.push(g);
    }

    var that = this;
    function addTreeRootAO(tx, tz, rad, intensityScale) {
      that.envAOGeos.push(that.createTerrainAOGeometry(tx, tz, rad * intensityScale, rad * intensityScale, evalTerrainY, 0.022));
    }

    // =========================================================================
    // 【樹種1：箒立ちケヤキ大樹（5本）】逆三角形の扇状5本太枝＋9房の空抜け樹冠（幅3.4m×高さ3.9m）
    // =========================================================================
    var zelkovaTrees = [
      { x: -9.4,  z: -8.6,  s: 0.96, yaw: 0.25 },
      { x: 9.6,   z: -8.8,  s: 0.94, yaw: -0.35 },
      { x: -8.2,  z: -15.3, s: 1.04, yaw: 0.80 },
      { x: 10.4,  z: -15.8, s: 1.02, yaw: -0.70 },
      { x: -5.8,  z: -20.4, s: 1.08, yaw: 0.42 }
    ];
    var zelkovaFanLimbs = [
      { dx: -1.32, dy: 2.95, dz: 0.28 },
      { dx: -0.58, dy: 3.32, dz: -0.62 },
      { dx: 0.06,  dy: 3.48, dz: 0.52 },
      { dx: 0.72,  dy: 3.28, dz: -0.52 },
      { dx: 1.36,  dy: 2.92, dz: 0.24 }
    ];
    var zelkovaClusters = [
      { x: -1.42, y: 2.88, z: 0.30,  s: 0.95, shade: 0.86 },
      { x: 1.44,  y: 2.85, z: 0.26,  s: 0.95, shade: 0.88 },
      { x: -0.78, y: 2.68, z: -0.64, s: 0.88, shade: 0.72 },
      { x: 0.84,  y: 2.72, z: -0.56, s: 0.88, shade: 0.74 },
      { x: -0.96, y: 3.44, z: 0.08,  s: 1.04, shade: 1.02 },
      { x: 0.98,  y: 3.40, z: 0.06,  s: 1.02, shade: 1.00 },
      { x: -0.32, y: 3.68, z: -0.36, s: 1.06, shade: 1.08 },
      { x: 0.38,  y: 3.64, z: 0.34,  s: 1.04, shade: 1.06 },
      { x: 0.02,  y: 3.22, z: 0.56,  s: 0.90, shade: 0.94 }
    ];

    for (var zi = 0; zi < zelkovaTrees.length; zi++) {
      var zt = zelkovaTrees[zi];
      var zy = evalTerrainY(zt.x, zt.z) - 0.06;
      var cY = Math.cos(zt.yaw), sY = Math.sin(zt.yaw);
      addTreeRootAO(zt.x, zt.z, 2.05, zt.s);

      var zBase = makeButtressBaseTrunk(1.42, 0.33, 0.21, 0.17, 0.04, -0.03);
      pushTransformed(generalBarkParts, zBase, zt.x, zy, zt.z, 0, zt.yaw, 0, zt.s, zt.s, zt.s);

      for (var zl = 0; zl < zelkovaFanLimbs.length; zl++) {
        var lb = zelkovaFanLimbs[zl];
        var limbTube = makeTaperedBranchTube([
          new THREE.Vector3(0, 1.28, 0),
          new THREE.Vector3(lb.dx * 0.48, lerp(1.28, lb.dy, 0.54), lb.dz * 0.48),
          new THREE.Vector3(lb.dx, lb.dy, lb.dz)
        ], 0.115, 0.038, 8, 7);
        pushTransformed(generalBarkParts, limbTube, zt.x, zy, zt.z, 0, zt.yaw, 0, zt.s, zt.s, zt.s);
      }

      for (var zc = 0; zc < zelkovaClusters.length; zc++) {
        var cl = zelkovaClusters[zc];
        var wx = zt.x + (cl.x * cY - cl.z * sY) * zt.s;
        var wz = zt.z + (cl.x * sY + cl.z * cY) * zt.s;
        var wy = zy + cl.y * zt.s;
        if (zc < 4) {
          pushTransformed(darkCoreParts, darkCoreSmall, wx, wy - 0.08, wz, 0, zt.yaw + zc, 0, zt.s * 0.85, zt.s * 0.75, zt.s * 0.85);
        }
        pushTransformed(
          zelkovaLeafParts, zelkovaClusterGeo,
          wx, wy, wz,
          0.08 * Math.sin(zc), zt.yaw + zc * 1.1, 0,
          cl.s * zt.s, cl.s * zt.s * 0.92, cl.s * zt.s,
          cl.shade, cl.shade * 1.02, cl.shade * 0.92
        );
      }
    }

    // =========================================================================
    // 【樹種2：川辺の斜め差し枝モミジ（4本）】水面へ20〜26°傾くS字曲幹＋水平5段扁平「棚作り」葉棚
    // =========================================================================
    var mapleTrees = [
      { x: -4.3, z: -13.8, s: 0.95, leanX: 0.85,  leanZ: 0.72,  yaw: 0.15 },
      { x: 3.0,  z: -13.6, s: 0.93, leanX: -0.82, leanZ: 0.70,  yaw: -0.22 },
      { x: -7.2, z: -10.2, s: 0.90, leanX: 0.78,  leanZ: -0.58, yaw: 0.35 },
      { x: 6.8,  z: -10.4, s: 0.92, leanX: -0.76, leanZ: -0.56, yaw: -0.30 }
    ];

    for (var mi = 0; mi < mapleTrees.length; mi++) {
      var mt = mapleTrees[mi];
      var my = evalTerrainY(mt.x, mt.z) - 0.05;
      addTreeRootAO(mt.x, mt.z, 1.75, mt.s);

      // 水面側へ優美に傾くS字曲幹
      var mTrunkPts = [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(mt.leanX * 0.38, 0.88, mt.leanZ * 0.38),
        new THREE.Vector3(mt.leanX * 0.86, 1.78, mt.leanZ * 0.86),
        new THREE.Vector3(mt.leanX * 1.12, 2.68, mt.leanZ * 1.05)
      ];
      var mTrunk = makeTaperedBranchTube(mTrunkPts, 0.19, 0.052, 12, 8);
      pushTransformed(generalBarkParts, mTrunk, mt.x, my, mt.z, 0, 0, 0, mt.s, mt.s, mt.s, 0.82, 0.76, 0.74);

      // 5段の水平差し枝＋扁平葉棚（sy=0.38、棚と棚の間に細い黒褐色枝がくっきり露出）
      var shelfSpecs = [
        { ox: mt.leanX * 1.38, oy: 1.52, oz: mt.leanZ * 1.25, bx: mt.leanX * 0.62, by: 1.28, bz: mt.leanZ * 0.62, sx: 0.96, sh: 0.86 },
        { ox: mt.leanX * 0.42 - 0.78, oy: 1.88, oz: mt.leanZ * 0.55, bx: mt.leanX * 0.68, by: 1.58, bz: mt.leanZ * 0.66, sx: 0.92, sh: 0.92 },
        { ox: mt.leanX * 0.95 + 0.76, oy: 2.18, oz: mt.leanZ * 0.82, bx: mt.leanX * 0.86, by: 1.86, bz: mt.leanZ * 0.84, sx: 0.98, sh: 0.98 },
        { ox: mt.leanX * 1.48 - 0.25, oy: 2.52, oz: mt.leanZ * 1.22, bx: mt.leanX * 1.02, by: 2.25, bz: mt.leanZ * 0.98, sx: 0.94, sh: 1.04 },
        { ox: mt.leanX * 1.05, oy: 2.94, oz: mt.leanZ * 0.96, bx: mt.leanX * 1.08, by: 2.58, bz: mt.leanZ * 1.02, sx: 0.86, sh: 1.08 }
      ];
      for (var ms = 0; ms < shelfSpecs.length; ms++) {
        var sp = shelfSpecs[ms];
        var subBough = makeTaperedBranchTube([
          new THREE.Vector3(sp.bx, sp.by, sp.bz),
          new THREE.Vector3(lerp(sp.bx, sp.ox, 0.55), lerp(sp.by, sp.oy, 0.68), lerp(sp.bz, sp.oz, 0.55)),
          new THREE.Vector3(sp.ox, sp.oy - 0.04, sp.oz)
        ], 0.064, 0.024, 6, 6);
        pushTransformed(generalBarkParts, subBough, mt.x, my, mt.z, 0, 0, 0, mt.s, mt.s, mt.s, 0.78, 0.72, 0.70);

        pushTransformed(
          mapleLeafParts, maplePadGeo,
          mt.x + sp.ox * mt.s, my + sp.oy * mt.s, mt.z + sp.oz * mt.s,
          0, mt.yaw + ms * 0.9, 0,
          sp.sx * mt.s, sp.sx * mt.s, sp.sx * mt.s,
          sp.sh, sp.sh, sp.sh
        );
      }
    }

    // =========================================================================
    // 【樹種3：丸冠クヌギ・コナラ雑木（5本）】地上0.85mで太く二股・三股にうねる古木幹＋非対称6房丸冠
    // =========================================================================
    var oakTrees = [
      { x: -12.2, z: -15.6, s: 1.06, yaw: 0.55 },
      { x: 13.8,  z: -16.2, s: 1.04, yaw: -0.85 },
      { x: -2.9,  z: -18.8, s: 1.00, yaw: 1.25 },
      { x: 5.8,   z: -19.8, s: 1.05, yaw: -0.45 },
      { x: 9.8,   z: -21.2, s: 1.08, yaw: 2.10 }
    ];
    var oakLimbs = [
      { x1: -0.96, y1: 2.15, z1: 0.34,  r0: 0.17, r1: 0.065 },
      { x1: 0.92,  y1: 2.24, z1: -0.28, r0: 0.16, r1: 0.062 },
      { x1: 0.08,  y1: 2.38, z1: -0.86, r0: 0.15, r1: 0.058 }
    ];
    var oakClusters = [
      { x: -1.04, y: 2.18, z: 0.38,  sx: 1.04, sy: 0.86, sh: 0.78 },
      { x: 0.98,  y: 2.26, z: -0.30, sx: 1.02, sy: 0.84, sh: 0.82 },
      { x: 0.10,  y: 2.34, z: -0.92, sx: 0.98, sy: 0.82, sh: 0.76 },
      { x: -0.56, y: 2.82, z: -0.14, sx: 1.10, sy: 0.92, sh: 0.98 },
      { x: 0.58,  y: 2.78, z: 0.24,  sx: 1.06, sy: 0.90, sh: 0.96 },
      { x: 0.04,  y: 3.16, z: 0.04,  sx: 1.08, sy: 0.88, sh: 1.06 }
    ];

    for (var oi = 0; oi < oakTrees.length; oi++) {
      var ot = oakTrees[oi];
      var oy = evalTerrainY(ot.x, ot.z) - 0.06;
      var ocY = Math.cos(ot.yaw), osY = Math.sin(ot.yaw);
      addTreeRootAO(ot.x, ot.z, 2.15, ot.s);

      // 地上0.85mまでの太い古木主幹
      var oBase = makeButtressBaseTrunk(1.02, 0.38, 0.26, 0.18, 0.08, 0.04);
      pushTransformed(generalBarkParts, oBase, ot.x, oy, ot.z, 0, ot.yaw, 0, ot.s, ot.s, ot.s);

      for (var ol = 0; ol < oakLimbs.length; ol++) {
        var olm = oakLimbs[ol];
        var oTube = makeTaperedBranchTube([
          new THREE.Vector3(0.04, 0.85, 0.02),
          new THREE.Vector3(olm.x1 * 0.62, lerp(0.85, olm.y1, 0.52), olm.z1 * 0.62),
          new THREE.Vector3(olm.x1, olm.y1, olm.z1)
        ], olm.r0, olm.r1, 8, 8);
        pushTransformed(generalBarkParts, oTube, ot.x, oy, ot.z, 0, ot.yaw, 0, ot.s, ot.s, ot.s);
      }

      for (var oc = 0; oc < oakClusters.length; oc++) {
        var ocl = oakClusters[oc];
        var owx = ot.x + (ocl.x * ocY - ocl.z * osY) * ot.s;
        var owz = ot.z + (ocl.x * osY + ocl.z * ocY) * ot.s;
        var owy = oy + ocl.y * ot.s;
        if (oc < 3) {
          pushTransformed(darkCoreParts, darkCoreSmall, owx, owy - 0.06, owz, 0, ot.yaw + oc, 0, ot.s, ot.s * 0.8, ot.s);
        }
        pushTransformed(
          oakLeafParts, oakClusterGeo,
          owx, owy, owz,
          0, ot.yaw + oc * 1.3, 0,
          ocl.sx * ot.s, ocl.sy * ot.s, ocl.sx * ot.s,
          ocl.sh, ocl.sh, ocl.sh
        );
      }
    }

    // =========================================================================
    // 【樹種4：庭仕立ての赤松・アカマツ（4本）】赤褐色亀甲樹皮(#7e442c)の肘見せ曲幹＋水平松葉雲パッド6段
    // =========================================================================
    var pineTrees = [
      { x: -11.4, z: -9.6,  s: 0.98, flip: 1 },
      { x: 11.6,  z: -9.8,  s: 0.96, flip: -1 },
      { x: 6.4,   z: -15.1, s: 1.04, flip: -1 },
      { x: -14.8, z: -16.4, s: 1.08, flip: 1 }
    ];

    for (var pi = 0; pi < pineTrees.length; pi++) {
      var pt = pineTrees[pi];
      var py = evalTerrainY(pt.x, pt.z) - 0.06;
      var fl = pt.flip;
      addTreeRootAO(pt.x, pt.z, 1.95, pt.s);

      // 大きくうねって幹の赤い肘を見せる日本庭園仕立ての赤松主幹
      var pTrunkPts = [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(fl * 0.58, 0.92, 0.16),
        new THREE.Vector3(-fl * 0.36, 1.86, -0.18),
        new THREE.Vector3(fl * 0.42, 2.74, 0.10),
        new THREE.Vector3(fl * 0.08, 3.36, -0.05)
      ];
      var pTrunk = makeTaperedBranchTube(pTrunkPts, 0.26, 0.065, 16, 9);
      pushTransformed(pineRedBarkParts, pTrunk, pt.x, py, pt.z, 0, 0, 0, pt.s, pt.s, pt.s);

      // 肘から水平に張り出す枝＋段違いに浮かぶ6枚の円盤状松葉雲パッド
      var cloudSpecs = [
        { bx: fl * 0.45, by: 1.08, bz: 0.14, px: fl * 1.32, py: 1.32, pz: 0.28,  rad: 0.96, sh: 0.86 },
        { bx: -fl * 0.22, by: 1.62, bz: -0.12, px: -fl * 1.18, py: 1.78, pz: -0.22, rad: 0.94, sh: 0.90 },
        { bx: -fl * 0.32, by: 1.98, bz: -0.15, px: fl * 0.15,  py: 2.18, pz: 0.78,  rad: 0.88, sh: 0.94 },
        { bx: fl * 0.28, by: 2.48, bz: 0.08, px: fl * 1.14, py: 2.64, pz: -0.14, rad: 0.92, sh: 1.00 },
        { bx: fl * 0.32, by: 2.86, bz: 0.06, px: -fl * 0.76, py: 3.04, pz: 0.18, rad: 0.86, sh: 1.04 },
        { bx: fl * 0.08, by: 3.24, bz: -0.04, px: fl * 0.12, py: 3.52, pz: -0.06, rad: 1.02, sh: 1.08 }
      ];
      for (var pc = 0; pc < cloudSpecs.length; pc++) {
        var cs = cloudSpecs[pc];
        var arm = makeTaperedBranchTube([
          new THREE.Vector3(cs.bx, cs.by, cs.bz),
          new THREE.Vector3(lerp(cs.bx, cs.px, 0.58), cs.by + 0.05, lerp(cs.bz, cs.pz, 0.58)),
          new THREE.Vector3(cs.px, cs.py - 0.04, cs.pz)
        ], 0.082, 0.030, 7, 6);
        pushTransformed(pineRedBarkParts, arm, pt.x, py, pt.z, 0, 0, 0, pt.s, pt.s, pt.s);

        pushTransformed(
          pineLeafParts, pineCloudPadGeo,
          pt.x + cs.px * pt.s, py + cs.py * pt.s, pt.z + cs.pz * pt.s,
          0, pc * 1.05 + pi, 0,
          cs.rad * pt.s, cs.rad * pt.s, cs.rad * pt.s,
          cs.sh, cs.sh, cs.sh
        );
      }
    }

    // =========================================================================
    // 【樹種5：遠景の細身杉・檜（6本、第2樹林帯 z = -18.5〜-25.0m）】
    // 高さ4.4〜5.5m直幹＋7〜8段の非対称垂れ枝ティア（片側の下枝抜けで幹が覗く個体差＋冷涼青緑トーン）
    // =========================================================================
    var cedarTrees = [
      { x: 2.1,   z: -19.2, h: 4.55, s: 0.94, tilt: 0.025, skipMask: 2 },
      { x: -10.2, z: -20.8, h: 4.95, s: 1.00, tilt: -0.020, skipMask: 5 },
      { x: 14.0,  z: -21.6, h: 5.10, s: 1.02, tilt: 0.018, skipMask: 3 },
      { x: -16.8, z: -22.4, h: 5.35, s: 1.05, tilt: -0.022, skipMask: 6 },
      { x: -4.6,  z: -24.2, h: 4.85, s: 0.98, tilt: 0.015, skipMask: 4 },
      { x: 4.5,   z: -24.6, h: 5.20, s: 1.02, tilt: -0.018, skipMask: 1 }
    ];

    for (var ci = 0; ci < cedarTrees.length; ci++) {
      var ct = cedarTrees[ci];
      var cy = evalTerrainY(ct.x, ct.z) - 0.08;
      addTreeRootAO(ct.x, ct.z, 1.85, ct.s);

      // 真っ直ぐ天へ伸びる縦割れ赤茶幹
      var cTrunk = makeButtressBaseTrunk(ct.h, 0.25, 0.045, 0.08, ct.tilt * 2.0, 0.0);
      pushTransformed(generalBarkParts, cTrunk, ct.x, cy, ct.z, 0, ci * 0.9, ct.tilt, ct.s, 1.0, ct.s, 0.95, 0.78, 0.72);

      var tierCount = 7 + (ci % 2);
      for (var ti = 0; ti < tierCount; ti++) {
        var frac = ti / (tierCount - 1);
        var ty = lerp(1.35, ct.h - 0.18, frac);
        var tRad = lerp(1.18, 0.34, Math.pow(frac, 0.85)) * ct.s;
        var shC = lerp(0.74, 1.08, frac);

        // 下〜中段で左右非対称に1〜2枝を抜いて直幹を覗かせる自然造形
        var omitLeft = (ti === (ct.skipMask % 3) + 1);
        var omitRight = (ti === ((ct.skipMask + 2) % 4));
        var offX = omitLeft ? (0.24 * tRad) : (omitRight ? (-0.24 * tRad) : ((seededRand(ci * 9 + ti, 911) - 0.5) * 0.18));
        var widthScale = (omitLeft || omitRight) ? 0.78 : 1.0;

        pushTransformed(
          cedarLeafParts, cedarDroopTierGeo,
          ct.x + offX + ct.tilt * ty * 0.5, cy + ty, ct.z + (seededRand(ti, 929) - 0.5) * 0.14,
          0.06, ci * 1.4 + ti * 0.85, ct.tilt,
          tRad * widthScale, tRad * 0.74, tRad,
          shC * 0.92, shC, shC * 1.02
        );
      }
    }

    // 樹種別バッチMesh生成（合計8ドローコールで全24本の豊かな5樹種森林を高速描画）
    function addForestBatch(geoList, material, castShad) {
      if (geoList.length === 0) return;
      var m = new THREE.Mesh(mergeBufferGeometries(THREE, geoList), material);
      m.castShadow = castShad !== false;
      m.receiveShadow = true;
      that.scene.add(m);
    }

    addForestBatch(generalBarkParts, this.materials.matTreeBark, true);
    addForestBatch(pineRedBarkParts, this.materials.matPineRedBark, true);
    addForestBatch(darkCoreParts, this.materials.matFoliageCoreDark, true);
    addForestBatch(zelkovaLeafParts, this.materials.matFoliageZelkova, true);
    addForestBatch(mapleLeafParts, this.materials.matFoliageMaple, true);
    addForestBatch(oakLeafParts, this.materials.matFoliageOak, true);
    addForestBatch(pineLeafParts, this.materials.matFoliagePine, true);
    addForestBatch(cedarLeafParts, this.materials.matFoliageCedar, true);
  };

  /**
   * 3.3.D.2 左右異形の前景木工工房エリア（同一スツールの複製を完全廃止）
   * - 左前景：角面取り4本脚の木工ろくろ作業台 ＋ 両端チャックほぞ軸付き八角〜丸遷移削りかけ木地2個 ＋ 丸鑿1本 ＋ 薄カール半透明カンナ屑リボン7本
   * - 右前景：3本脚ろくろ丸花台スツール ＋ 受け皿付きろくろ素焼き鉢 ＋ 葉脈湾曲葉10枚 ＋ 5弁立体草花6輪
   */
  KorokoroApp.prototype.buildForegroundWorkshopProps = function () {
    var THREE = window.THREE;
    var floorY = -2.06;

    // =========================================================================
    // 1. 左前景：角面取り4本脚と厚板天板の木工ろくろ作業台（台外枠 x=-5.85 と干渉せず iPad 1194×834 画角手前左隅に豊かに収まる位置）
    // =========================================================================
    var leftBench = new THREE.Group();
    leftBench.position.set(-6.34, floorY, 0.92);
    leftBench.rotation.y = 0.14;
    this.scene.add(leftBench);

    var benchTopShape = createRoundedRectShape(THREE, 0.82, 0.98, 0.055);
    var benchTopGeo = new THREE.ExtrudeGeometry(benchTopShape, {
      depth: 0.11,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.018,
      bevelSegments: 2
    });
    benchTopGeo.rotateX(Math.PI / 2);
    assignBoxProjectedUVs(benchTopGeo, 'z', 0.85, 0.85);
    var benchTop = new THREE.Mesh(benchTopGeo, this.materials.matFrameWood);
    benchTop.position.y = 2.18;
    benchTop.castShadow = true;
    benchTop.receiveShadow = true;
    leftBench.add(benchTop);

    // 角面取り4本脚＋H貫＋4脚それぞれの乗算接地AO
    var sqLegShape = createRoundedRectShape(THREE, 0.088, 0.088, 0.018);
    var sqLegGeo = new THREE.ExtrudeGeometry(sqLegShape, { depth: 2.10, bevelEnabled: false });
    sqLegGeo.rotateX(-Math.PI / 2);
    assignBoxProjectedUVs(sqLegGeo, 'y', 0.8, 1.2);

    var legOffsets = [[-0.28, -0.34], [0.28, -0.34], [-0.28, 0.34], [0.28, 0.34]];
    for (var bl = 0; bl < 4; bl++) {
      var lx = legOffsets[bl][0], lz = legOffsets[bl][1];
      var bLeg = new THREE.Mesh(sqLegGeo, this.materials.matFrameWood);
      bLeg.position.set(lx, 0.0, lz);
      bLeg.rotation.z = -lx * 0.11;
      bLeg.rotation.x = lz * 0.09;
      bLeg.castShadow = true;
      bLeg.receiveShadow = true;
      leftBench.add(bLeg);

      var bLegAO = this.createAOMesh(0.46, 0.46, 0.015, 0.78);
      bLegAO.position.set(lx * 1.12, 0.015, lz * 1.10);
      leftBench.add(bLegAO);
    }
    var benchUnderAO = this.createAOMesh(1.28, 1.42, 0.012, 0.52);
    leftBench.add(benchUnderAO);

    var stretcherShape = createRoundedRectShape(THREE, 0.62, 0.055, 0.012);
    var stretcherGeo = new THREE.ExtrudeGeometry(stretcherShape, { depth: 0.055, bevelEnabled: false });
    assignBoxProjectedUVs(stretcherGeo, 'x', 0.9, 0.9);
    for (var stZ = -1; stZ <= 1; stZ += 2) {
      var strM = new THREE.Mesh(stretcherGeo, this.materials.matFrameWood);
      strM.position.set(0, 0.72, stZ * 0.34 - 0.027);
      strM.castShadow = true;
      leftBench.add(strM);
    }

    // (a) 削りかけの八角〜丸遷移ろくろ木地（両端に旋盤チャック用円柱ほぞ軸付き LatheGeometry）2個
    var blankPts = [
      new THREE.Vector2(0.001, -0.22),
      new THREE.Vector2(0.044, -0.22), // 左チャック円柱ほぞ軸
      new THREE.Vector2(0.044, -0.15),
      new THREE.Vector2(0.092, -0.14), // 段付き肩
      new THREE.Vector2(0.142, -0.07),
      new THREE.Vector2(0.162, 0.0),   // 丸挽き胴部
      new THREE.Vector2(0.142, 0.07),
      new THREE.Vector2(0.092, 0.14),
      new THREE.Vector2(0.044, 0.15),
      new THREE.Vector2(0.044, 0.22),  // 右チャック円柱ほぞ軸
      new THREE.Vector2(0.001, 0.22)
    ];
    // 1個目は八角粗挽き面が残る10分割、2個目は滑らかに丸挽きが進んだ20分割
    var blankOctGeo = new THREE.LatheGeometry(blankPts, 8);
    blankOctGeo.rotateZ(Math.PI * 0.5);
    var blankSmoothGeo = new THREE.LatheGeometry(blankPts, 22);
    blankSmoothGeo.rotateZ(Math.PI * 0.5);

    var blank1 = new THREE.Mesh(blankOctGeo, this.materials.matRawTurnedWood);
    blank1.position.set(-0.11, 2.34, -0.16);
    blank1.rotation.y = 0.42;
    blank1.castShadow = true;
    blank1.receiveShadow = true;
    leftBench.add(blank1);

    var blank2 = new THREE.Mesh(blankSmoothGeo, this.materials.matRawTurnedWood);
    blank2.position.set(0.14, 2.33, 0.12);
    blank2.rotation.y = -0.68;
    blank2.scale.setScalar(0.92);
    blank2.castShadow = true;
    blank2.receiveShadow = true;
    leftBench.add(blank2);

    // (b) 木柄・槌目真鍮口金・湾曲U溝鋼刃を持つ丸鑿（まるのみ）1本
    var chiselGroup = new THREE.Group();
    chiselGroup.position.set(-0.04, 2.22, 0.30);
    chiselGroup.rotation.y = 0.32;

    var handlePts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.028, 0.01),
      new THREE.Vector2(0.035, 0.10),
      new THREE.Vector2(0.027, 0.21),
      new THREE.Vector2(0.024, 0.24)
    ];
    var cHandle = new THREE.Mesh(new THREE.LatheGeometry(handlePts, 16), this.materials.matFrameWood);
    cHandle.rotation.z = -Math.PI * 0.5;
    cHandle.castShadow = true;
    chiselGroup.add(cHandle);

    var ferrulePts = [
      new THREE.Vector2(0.025, 0.24),
      new THREE.Vector2(0.027, 0.25),
      new THREE.Vector2(0.023, 0.285),
      new THREE.Vector2(0.001, 0.285)
    ];
    var cFerrule = new THREE.Mesh(new THREE.LatheGeometry(ferrulePts, 16), this.materials.matHammeredBrass);
    cFerrule.rotation.z = -Math.PI * 0.5;
    cFerrule.castShadow = true;
    chiselGroup.add(cFerrule);

    // U字断面丸鑿鋼刃（ExtrudeGeometry）
    var gougeShape = new THREE.Shape();
    for (var ga = 0; ga <= 10; ga++) {
      var angG = Math.PI + (ga / 10) * Math.PI;
      var gx = Math.cos(angG) * 0.020, gy = Math.sin(angG) * 0.020;
      if (ga === 0) gougeShape.moveTo(gx, gy); else gougeShape.lineTo(gx, gy);
    }
    for (var gb = 10; gb >= 0; gb--) {
      var angIn = Math.PI + (gb / 10) * Math.PI;
      gougeShape.lineTo(Math.cos(angIn) * 0.014, Math.sin(angIn) * 0.014);
    }
    gougeShape.closePath();
    var gougeGeo = new THREE.ExtrudeGeometry(gougeShape, { depth: 0.16, bevelEnabled: false });
    gougeGeo.rotateY(Math.PI * 0.5);
    gougeGeo.translate(0.28, 0.006, 0);
    var cBlade = new THREE.Mesh(gougeGeo, this.materials.matChiselSteel);
    cBlade.castShadow = true;
    chiselGroup.add(cBlade);
    leftBench.add(chiselGroup);

    // (c) マカロニチューブを完全廃止した厚み0.002m・幅0.042mの薄くカールした半透明白木カンナ屑リボン7本
    function createCurledWoodShavingRibbon(seedIdx) {
      var segs = 22;
      var width = 0.042;
      var thick = 0.002;
      var pos = [], uvs = [], idx = [];
      var turns = 1.65 + seededRand(seedIdx, 701) * 0.85;
      var rStart = 0.075 + seededRand(seedIdx, 709) * 0.025;

      // 表裏＋極薄エッジを持つ薄いリボン帯メッシュ
      for (var i = 0; i <= segs; i++) {
        var t = i / segs;
        var theta = t * Math.PI * 2.0 * turns;
        var rad = rStart * (1.0 - t * 0.52);
        var cx = Math.cos(theta) * rad + t * 0.055;
        var cz = Math.sin(theta) * rad;
        var cy = 0.022 + t * 0.045 + Math.sin(t * 9.0) * 0.004;
        var nx = Math.cos(theta);
        var nz = Math.sin(theta);
        var wHalf = (width * 0.5) * (1.0 - 0.15 * Math.sin(t * 14.0));
        // 緩やかに傾いたカールリボン断面
        pos.push(
          cx - nx * thick, cy - wHalf * 0.85, cz - nz * thick,
          cx + nx * thick, cy + wHalf * 0.85, cz + nz * thick
        );
        uvs.push(t * 2.0, 0.0, t * 2.0, 1.0);
        if (i < segs) {
          var b = i * 2;
          idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        }
      }
      var g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    }

    var shavingCoords = [
      [-0.24, 0.02], [-0.18, -0.32], [0.06, -0.28], [0.24, -0.10],
      [-0.22, 0.24], [0.22, 0.28], [0.02, 0.04]
    ];
    for (var sh = 0; sh < 7; sh++) {
      var shMesh = new THREE.Mesh(createCurledWoodShavingRibbon(sh), this.materials.matWoodShaving);
      shMesh.position.set(shavingCoords[sh][0], 2.20, shavingCoords[sh][1]);
      shMesh.rotation.set(0.35 * Math.sin(sh * 1.9), sh * 1.15, 0.28 * Math.cos(sh * 1.4));
      shMesh.castShadow = true;
      leftBench.add(shMesh);
    }

    // =========================================================================
    // 2. 右前景：3本ろくろ挽き脚・スカラップ丸座面の花台スツール（左作業台と明確に異なる家具造形）
    // =========================================================================
    var rightStand = new THREE.Group();
    rightStand.position.set(6.36, floorY, 0.88);
    rightStand.rotation.y = -0.18;
    this.scene.add(rightStand);

    var roundTopPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.42, 0.0),
      new THREE.Vector2(0.47, 0.03),
      new THREE.Vector2(0.45, 0.07),
      new THREE.Vector2(0.48, 0.10),
      new THREE.Vector2(0.44, 0.13),
      new THREE.Vector2(0.001, 0.13)
    ];
    var roundTop = new THREE.Mesh(new THREE.LatheGeometry(roundTopPts, 28), this.materials.matFrameWood);
    roundTop.position.y = 2.08;
    roundTop.castShadow = true;
    roundTop.receiveShadow = true;
    rightStand.add(roundTop);

    // 下段の飾り丸棚板＋3本ろくろスピンドル脚＋接地AO
    var shelfDisk = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.26, 0.04, 24), this.materials.matFrameWood);
    shelfDisk.position.y = 0.78;
    shelfDisk.castShadow = true;
    rightStand.add(shelfDisk);

    var spindlePts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.038, 0.02),
      new THREE.Vector2(0.028, 0.35),
      new THREE.Vector2(0.052, 0.78),
      new THREE.Vector2(0.034, 1.35),
      new THREE.Vector2(0.050, 1.85),
      new THREE.Vector2(0.044, 2.10)
    ];
    var spindleGeo = new THREE.LatheGeometry(spindlePts, 16);
    for (var tl = 0; tl < 3; tl++) {
      var ta = (tl / 3) * Math.PI * 2.0 + 0.35;
      var tLeg = new THREE.Mesh(spindleGeo, this.materials.matFrameWood);
      var tx = Math.cos(ta) * 0.29, tz = Math.sin(ta) * 0.29;
      tLeg.position.set(tx, 0.0, tz);
      tLeg.rotation.z = Math.cos(ta) * 0.07;
      tLeg.rotation.x = -Math.sin(ta) * 0.07;
      tLeg.castShadow = true;
      rightStand.add(tLeg);

      var rLegAO = this.createAOMesh(0.46, 0.46, 0.015, 0.76);
      rLegAO.position.set(tx * 1.15, 0.015, tz * 1.15);
      rightStand.add(rLegAO);
    }
    rightStand.add(this.createAOMesh(1.18, 1.18, 0.012, 0.50));

    // 受け皿付きろくろ挽き素焼き鉢
    var saucerPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.22, 0.0),
      new THREE.Vector2(0.255, 0.045),
      new THREE.Vector2(0.235, 0.050),
      new THREE.Vector2(0.20, 0.018),
      new THREE.Vector2(0.001, 0.018)
    ];
    var saucerMesh = new THREE.Mesh(new THREE.LatheGeometry(saucerPts, 24), this.materials.matTerracotta);
    saucerMesh.position.y = 2.21;
    saucerMesh.castShadow = true;
    saucerMesh.receiveShadow = true;
    rightStand.add(saucerMesh);

    var potPts = [
      new THREE.Vector2(0.001, 0.018),
      new THREE.Vector2(0.165, 0.018),
      new THREE.Vector2(0.235, 0.28),
      new THREE.Vector2(0.262, 0.295),
      new THREE.Vector2(0.262, 0.345),
      new THREE.Vector2(0.222, 0.345),
      new THREE.Vector2(0.198, 0.26),
      new THREE.Vector2(0.001, 0.26)
    ];
    var potMesh = new THREE.Mesh(new THREE.LatheGeometry(potPts, 24), this.materials.matTerracotta);
    potMesh.position.y = 2.21;
    potMesh.castShadow = true;
    potMesh.receiveShadow = true;
    rightStand.add(potMesh);

    var soilDome = new THREE.Mesh(new THREE.SphereGeometry(0.205, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.4), this.materials.matMortarDark);
    soilDome.position.y = 2.48;
    soilDome.scale.y = 0.28;
    rightStand.add(soilDome);

    // 主脈折り目付きの立体湾曲葉ブレード10枚（丸チューブを廃止）
    function createVeinedArchedLeafBlade(len, wid, archH) {
      var segs = 7;
      var pos = [], uvs = [], idx = [];
      for (var i = 0; i <= segs; i++) {
        var t = i / segs;
        var env = Math.sin(Math.pow(t, 0.72) * Math.PI) * wid;
        var zOut = len * t;
        var yArch = Math.sin(t * Math.PI * 0.82) * archH - t * t * archH * 0.42;
        // 左縁 - 主脈谷 - 右縁 の3列頂点で自然なV字葉脈断面を構成
        pos.push(
          -env, yArch + env * 0.18, zOut,
          0.0,  yArch,              zOut,
          env,  yArch + env * 0.18, zOut
        );
        uvs.push(0.0, t, 0.5, t, 1.0, t);
        if (i < segs) {
          var r = i * 3;
          idx.push(r, r + 1, r + 3, r + 1, r + 4, r + 3);
          idx.push(r + 1, r + 2, r + 4, r + 2, r + 5, r + 4);
        }
      }
      var g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      setGeometryUniformVertexColor(THREE, g, 1.0, 1.0, 1.0);
      return g;
    }

    var plantGroup = new THREE.Group();
    plantGroup.position.y = 2.51;
    rightStand.add(plantGroup);

    var leafBladeA = createVeinedArchedLeafBlade(0.36, 0.072, 0.16);
    var leafBladeB = createVeinedArchedLeafBlade(0.29, 0.062, 0.19);
    for (var lf = 0; lf < 10; lf++) {
      var lAng = (lf / 10) * Math.PI * 2.0 + 0.18;
      var lm = new THREE.Mesh(lf % 2 === 0 ? leafBladeA : leafBladeB, this.materials.matBotanicalLeaf);
      lm.rotation.y = lAng;
      lm.rotation.x = -0.15 - (lf % 3) * 0.10;
      lm.castShadow = true;
      plantGroup.add(lm);
    }

    // 5枚花弁＋黄色花芯の立体草花6輪（素のSphere花を廃止）
    var potFlowerGeoA = createFivePetalFlowerGeometry(THREE, 0.074, 1.0, 0.94, 0.86);
    var potFlowerGeoB = createFivePetalFlowerGeometry(THREE, 0.068, 1.0, 0.86, 0.82);
    for (var fl = 0; fl < 6; fl++) {
      var fa = (fl / 5) * Math.PI * 2.0 + 0.4;
      var isCenter = (fl === 5);
      var fr = isCenter ? 0.02 : (0.13 + (fl % 2) * 0.04);
      var fy = isCenter ? 0.27 : (0.19 + (fl % 2) * 0.04);
      // 細い花茎
      var stemPts = [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(Math.cos(fa) * fr * 0.6, fy * 0.6, Math.sin(fa) * fr * 0.6),
        new THREE.Vector3(Math.cos(fa) * fr, fy, Math.sin(fa) * fr)
      ];
      var stem = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(stemPts), 6, 0.008, 5, false), this.materials.matBotanicalLeaf);
      plantGroup.add(stem);

      var blm = new THREE.Mesh(fl % 2 === 0 ? potFlowerGeoA : potFlowerGeoB, this.materials.matFlowerBlossom);
      blm.position.set(Math.cos(fa) * fr, fy, Math.sin(fa) * fr);
      blm.rotation.set(isCenter ? 0.08 : 0.32 * Math.sin(fa), -fa, isCenter ? 0.0 : -0.28 * Math.cos(fa));
      blm.castShadow = true;
      plantGroup.add(blm);
    }
  };

  /**
   * 仕分け台（不等幅8枚剥ぎウォールナット天板＋留め継ぎ外枠＋真鍮隅金具＋フェルト転走レーン＋サドルレザー打撃パッド）
   */
  KorokoroApp.prototype.buildTableAndWalls = function () {
    var THREE = window.THREE;
    this.tableGroup = new THREE.Group();
    this.scene.add(this.tableGroup);

    var fieldGeo = new THREE.PlaneGeometry(10.30, 8.20, 1, 1);
    fieldGeo.rotateX(-Math.PI / 2);
    var fieldMesh = new THREE.Mesh(fieldGeo, this.materials.matPlankedWalnutField);
    fieldMesh.position.set(0.0, 0.0, -0.05);
    fieldMesh.receiveShadow = true;
    this.tableGroup.add(fieldMesh);

    var apronShape = createRoundedRectShape(THREE, 10.60, 8.50, 0.18);
    var apronGeo = new THREE.ExtrudeGeometry(apronShape, { depth: 0.34, bevelEnabled: false });
    apronGeo.rotateX(Math.PI / 2);
    assignBoxProjectedUVs(apronGeo, 'x', 0.3, 0.3);
    var apronMesh = new THREE.Mesh(apronGeo, this.materials.matFrameWood);
    apronMesh.position.set(0.0, -0.015, -0.05);
    apronMesh.castShadow = true;
    apronMesh.receiveShadow = true;
    this.tableGroup.add(apronMesh);

    function makeFrameRail(lenX, lenZ, thick, longAxis) {
      var rs = createRoundedRectShape(THREE, lenX, lenZ, 0.05);
      var rg = new THREE.ExtrudeGeometry(rs, {
        depth: thick,
        bevelEnabled: true,
        bevelThickness: 0.036,
        bevelSize: 0.036,
        bevelSegments: 3
      });
      rg.rotateX(Math.PI / 2);
      assignBoxProjectedUVs(rg, longAxis, 0.28, 0.55);
      return rg;
    }

    var fbRailGeo = makeFrameRail(11.66, 0.68, 0.32, 'x');
    var backFrame = new THREE.Mesh(fbRailGeo, this.materials.matFrameWood);
    backFrame.position.set(0.0, -0.025, -4.51);
    backFrame.castShadow = true;
    backFrame.receiveShadow = true;
    this.tableGroup.add(backFrame);

    var frontFrame = new THREE.Mesh(fbRailGeo, this.materials.matFrameWood);
    frontFrame.position.set(0.0, -0.025, 4.41);
    frontFrame.castShadow = true;
    frontFrame.receiveShadow = true;
    this.tableGroup.add(frontFrame);

    var lrRailGeo = makeFrameRail(0.68, 8.20, 0.32, 'z');
    var leftFrame = new THREE.Mesh(lrRailGeo, this.materials.matFrameWood);
    leftFrame.position.set(-5.51, -0.025, -0.05);
    leftFrame.castShadow = true;
    leftFrame.receiveShadow = true;
    this.tableGroup.add(leftFrame);

    var rightFrame = new THREE.Mesh(lrRailGeo, this.materials.matFrameWood);
    rightFrame.position.set(5.51, -0.025, -0.05);
    rightFrame.castShadow = true;
    rightFrame.receiveShadow = true;
    this.tableGroup.add(rightFrame);

    // 四隅の槌目真鍮L字コーナー金具＋旋盤鋲
    var lBracketShape = new THREE.Shape();
    lBracketShape.moveTo(0, 0);
    lBracketShape.lineTo(0.56, 0);
    lBracketShape.lineTo(0.56, 0.13);
    lBracketShape.lineTo(0.13, 0.13);
    lBracketShape.lineTo(0.13, 0.56);
    lBracketShape.lineTo(0, 0.56);
    lBracketShape.closePath();
    var lBracketGeo = new THREE.ExtrudeGeometry(lBracketShape, {
      depth: 0.37,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2
    });
    lBracketGeo.rotateX(Math.PI / 2);
    assignBoxProjectedUVs(lBracketGeo, 'x', 1.2, 1.2);
    var rivetPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.032, 0.002),
      new THREE.Vector2(0.026, 0.014),
      new THREE.Vector2(0.001, 0.019)
    ];
    var rivetGeo = new THREE.LatheGeometry(rivetPts, 12);

    var frameCorners = [
      { x: -5.88, z: -4.88, rotY: 0 },
      { x: 5.88,  z: -4.88, rotY: -Math.PI * 0.5 },
      { x: 5.88,  z: 4.78,  rotY: Math.PI },
      { x: -5.88, z: 4.78,  rotY: Math.PI * 0.5 }
    ];
    for (var fc = 0; fc < frameCorners.length; fc++) {
      var cSpec = frameCorners[fc];
      var cg = new THREE.Group();
      cg.position.set(cSpec.x, 0.022, cSpec.z);
      cg.rotation.y = cSpec.rotY;

      var brk = new THREE.Mesh(lBracketGeo, this.materials.matHammeredBrass);
      brk.castShadow = true;
      cg.add(brk);

      var rivetOffsets = [[0.07, 0.07], [0.42, 0.065], [0.065, 0.42]];
      for (var rv = 0; rv < rivetOffsets.length; rv++) {
        var rMesh = new THREE.Mesh(rivetGeo, this.materials.matHammeredBrass);
        rMesh.position.set(rivetOffsets[rv][0], 0.012, rivetOffsets[rv][1]);
        cg.add(rMesh);
      }
      this.tableGroup.add(cg);
    }

    var legPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.24, 0.02),
      new THREE.Vector2(0.18, 0.22),
      new THREE.Vector2(0.26, 0.55),
      new THREE.Vector2(0.19, 1.35),
      new THREE.Vector2(0.29, 1.78),
      new THREE.Vector2(0.32, 2.02)
    ];
    var legGeo = new THREE.LatheGeometry(legPts, 24);
    var legCoords = [[-4.65, -3.65], [4.65, -3.65], [-4.65, 3.55], [4.65, 3.55]];
    for (var l = 0; l < legCoords.length; l++) {
      var leg = new THREE.Mesh(legGeo, this.materials.matFrameWood);
      leg.position.set(legCoords[l][0], -2.16, legCoords[l][1]);
      leg.castShadow = true;
      leg.receiveShadow = true;
      this.tableGroup.add(leg);

      var legAO = this.createAOMesh(1.48, 1.48, -2.14, 0.86);
      legAO.position.x = legCoords[l][0];
      legAO.position.z = legCoords[l][1];
      this.tableGroup.add(legAO);
    }
    this.tableGroup.add(this.createAOMesh(12.4, 10.4, -2.142, 0.66));

    // フェルト転走レーン＋木製モールディング縁枠
    var zRunTop = -1.68, zRunBot = 2.18, topHalfW = 0.68, botHalfW = 1.32;
    var feltShape = createRoundedTrapezoidShape(THREE, topHalfW, botHalfW, zRunTop, zRunBot, 0.16);
    var feltGeo = new THREE.ExtrudeGeometry(feltShape, { depth: 0.006, bevelEnabled: false, curveSegments: 10 });
    feltGeo.rotateX(Math.PI / 2);
    var fPos = feltGeo.attributes.position;
    var fUvs = new Float32Array(fPos.count * 2);
    for (var fi = 0; fi < fPos.count; fi++) {
      var fx = fPos.getX(fi), fz = fPos.getZ(fi);
      var fv = clamp((fz - zRunTop) / (zRunBot - zRunTop), 0.0, 1.0);
      var hwAtZ = lerp(topHalfW, botHalfW, fv);
      fUvs[fi * 2] = clamp(0.5 + fx / (2.0 * hwAtZ), 0.0, 1.0);
      fUvs[fi * 2 + 1] = 1.0 - fv;
    }
    feltGeo.setAttribute('uv', new THREE.BufferAttribute(fUvs, 2));
    var feltMesh = new THREE.Mesh(feltGeo, this.materials.matWoolFeltRunway);
    feltMesh.position.y = 0.007;
    feltMesh.receiveShadow = true;
    this.tableGroup.add(feltMesh);

    var moldOuter = createRoundedTrapezoidShape(THREE, topHalfW + 0.042, botHalfW + 0.042, zRunTop - 0.042, zRunBot + 0.042, 0.19);
    var moldHole = createRoundedTrapezoidShape(THREE, topHalfW - 0.002, botHalfW - 0.002, zRunTop + 0.002, zRunBot - 0.002, 0.16);
    moldOuter.holes.push(moldHole);
    var moldGeo = new THREE.ExtrudeGeometry(moldOuter, {
      depth: 0.008,
      bevelEnabled: true,
      bevelThickness: 0.002,
      bevelSize: 0.002,
      bevelSegments: 1,
      curveSegments: 10
    });
    moldGeo.rotateX(Math.PI / 2);
    assignBoxProjectedUVs(moldGeo, 'z', 0.45, 0.45);
    var moldMesh = new THREE.Mesh(moldGeo, this.materials.matFrameWood);
    moldMesh.position.y = 0.009;
    moldMesh.receiveShadow = true;
    this.tableGroup.add(moldMesh);

    // サドルレザー打撃パッド＋旋盤真鍮鋲
    var padShape = new THREE.Shape();
    padShape.moveTo(-1.46, 1.44);
    padShape.quadraticCurveTo(0.0, 1.30, 1.46, 1.44);
    padShape.quadraticCurveTo(1.72, 1.48, 1.72, 1.74);
    padShape.lineTo(1.66, 2.46);
    padShape.quadraticCurveTo(1.64, 2.70, 1.38, 2.72);
    padShape.quadraticCurveTo(0.0, 2.80, -1.38, 2.72);
    padShape.quadraticCurveTo(-1.64, 2.70, -1.66, 2.46);
    padShape.lineTo(-1.72, 1.74);
    padShape.quadraticCurveTo(-1.72, 1.48, -1.46, 1.44);

    var padGeo = new THREE.ExtrudeGeometry(padShape, {
      depth: 0.008,
      bevelEnabled: true,
      bevelThickness: 0.0025,
      bevelSize: 0.003,
      bevelSegments: 2,
      curveSegments: 14
    });
    padGeo.rotateX(Math.PI / 2);
    var pPos = padGeo.attributes.position;
    var pUvs = new Float32Array(pPos.count * 2);
    for (var pi = 0; pi < pPos.count; pi++) {
      pUvs[pi * 2] = clamp((pPos.getX(pi) + 1.74) / 3.48, 0.0, 1.0);
      pUvs[pi * 2 + 1] = 1.0 - clamp((pPos.getZ(pi) - 1.32) / 1.48, 0.0, 1.0);
    }
    padGeo.setAttribute('uv', new THREE.BufferAttribute(pUvs, 2));
    var padMesh = new THREE.Mesh(padGeo, this.materials.matSaddleLeather);
    padMesh.position.y = 0.0105;
    padMesh.receiveShadow = true;
    this.tableGroup.add(padMesh);

    var tackCoords = [[-1.50, 1.58], [1.50, 1.58], [-1.46, 2.56], [1.46, 2.56]];
    for (var tk = 0; tk < tackCoords.length; tk++) {
      var tack = new THREE.Mesh(rivetGeo, this.materials.matHammeredBrass);
      tack.position.set(tackCoords[tk][0], 0.013, tackCoords[tk][1]);
      tack.scale.setScalar(0.82);
      this.tableGroup.add(tack);
    }

    // 3.3.D.1 不規則ランニングボンド切石反発壁（長短12石/9石割り＋ノミ欠け変位＋凹凸モルタル＋目地苔6箇所）
    this.buildSegmentedSandstoneWalls();

    // 明るい白竹網代底の角型指物収穫木箱
    this.buildRectangularHarvestCrate();
  };

  KorokoroApp.prototype.buildSegmentedSandstoneWalls = function () {
    var THREE = window.THREE;
    var blockGeos = [];
    var blockIdx = 0;

    function addCutStoneBlock(w, d, hBase, cx, cz, innerNormalAxis, innerSign) {
      var hVar = (seededRand(blockIdx, 601) - 0.5) * 0.056; // ±0.028m の自然な高さ個体差
      var yawVar = (seededRand(blockIdx, 613) - 0.5) * 0.022;
      var tone = 0.85 + seededRand(blockIdx, 619) * 0.28;
      var warmShift = (seededRand(blockIdx, 631) - 0.5) * 0.07;
      var mossTint = seededRand(blockIdx, 643) > 0.72 ? 0.07 : 0.0;
      var curSeed = blockIdx;
      blockIdx++;

      var h = hBase + hVar;
      var bevel = 0.026;
      var shape = createRoundedRectShape(THREE, w - bevel * 1.8, d - bevel * 1.8, 0.042);
      var geo = new THREE.ExtrudeGeometry(shape, {
        depth: h - bevel,
        bevelEnabled: true,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 2,
        curveSegments: 5
      });
      geo.rotateX(-Math.PI / 2);

      // ノミ削りの面取りゆらぎと上面・外面稜線の微小欠け変位（±0.012〜0.024m、物理反発内面は平滑維持）
      var pos = geo.attributes.position;
      for (var vi = 0; vi < pos.count; vi++) {
        var vx = pos.getX(vi), vy = pos.getY(vi), vz = pos.getZ(vi);
        var isUpper = vy > h * 0.52;
        var isInnerFace = (innerNormalAxis === 'z')
          ? (vz * innerSign > d * 0.30)
          : (vx * innerSign > w * 0.30);
        var nChip = Math.sin(vx * 17.3 + curSeed * 2.7) * Math.cos(vz * 19.1 - curSeed * 1.9);
        if (isUpper) {
          vy += nChip * 0.016 + Math.cos(vx * 9.2 + vz * 8.4 + curSeed) * 0.008;
        }
        if (!isInnerFace) {
          vx += nChip * 0.014;
          vz += Math.sin(vy * 14.0 + vx * 11.0 + curSeed) * 0.014;
        }
        pos.setXYZ(vi, vx, vy, vz);
      }

      assignBoxProjectedUVs(geo, 'x', 0.95, 0.95);
      geo.rotateY(yawVar);
      geo.translate(cx, bevel * 0.85, cz);
      setGeometryUniformVertexColor(
        THREE, geo,
        tone * (1.0 + warmShift - mossTint),
        tone * (1.0 + mossTint * 0.35),
        tone * (0.98 - warmShift * 0.7 - mossTint * 0.6)
      );
      blockGeos.push(geo);
    }

    // 与えられた比率配列を全長 totalSpan（目地隙間 gap 込み）へ厳密正規化して配置するヘルパー
    function computeRunningBondSpans(weights, totalSpan, gap) {
      var sumW = 0;
      for (var i = 0; i < weights.length; i++) sumW += weights[i];
      var usable = totalSpan - gap * (weights.length - 1);
      var lens = [];
      for (var j = 0; j < weights.length; j++) lens.push((weights[j] / sumW) * usable);
      return lens;
    }

    var gap = 0.018;
    // 奥壁12石（全長 10.30m, 物理内面 z = -4.15, 奥行 0.46 -> 中心 z = -4.38）
    var backWeights = [1.18, 0.66, 0.94, 0.58, 1.24, 0.76, 0.88, 0.62, 1.14, 0.72, 0.96, 0.62];
    var backLens = computeRunningBondSpans(backWeights, 10.30, gap);
    var curX = -5.15;
    var backJointXs = [];
    for (var bi = 0; bi < backLens.length; bi++) {
      var bw = backLens[bi];
      addCutStoneBlock(bw, 0.46, 0.46, curX + bw * 0.5, -4.38, 'z', 1);
      curX += bw;
      if (bi < backLens.length - 1) backJointXs.push(curX + gap * 0.5);
      curX += gap;
    }

    // 手前壁12石（全長 10.30m, 物理内面 z = +4.05, 奥行 0.42 -> 中心 z = +4.26、逆順＋シフトで目地位置をずらす）
    var frontWeights = [0.76, 1.14, 0.62, 0.96, 1.24, 0.58, 0.94, 0.72, 1.18, 0.62, 0.88, 0.66];
    var frontLens = computeRunningBondSpans(frontWeights, 10.30, gap);
    curX = -5.15;
    var frontJointXs = [];
    for (var fi = 0; fi < frontLens.length; fi++) {
      var fw = frontLens[fi];
      addCutStoneBlock(fw, 0.42, 0.35, curX + fw * 0.5, 4.26, 'z', -1);
      curX += fw;
      if (fi < frontLens.length - 1) frontJointXs.push(curX + gap * 0.5);
      curX += gap;
    }

    // 左壁・右壁各9石（全長 8.20m, z ∈ [-4.15, +4.05], 物理内面 x = ±5.15, 幅 0.46 -> 中心 x = ±5.38）
    var leftWeights = [1.12, 0.64, 0.96, 0.72, 1.22, 0.68, 1.04, 0.62, 1.20];
    var rightWeights = [0.72, 1.20, 0.64, 1.12, 0.68, 1.22, 0.62, 1.04, 0.96];
    var leftLens = computeRunningBondSpans(leftWeights, 8.20, gap);
    var rightLens = computeRunningBondSpans(rightWeights, 8.20, gap);

    var curZL = -4.15;
    var leftJointZs = [];
    for (var li = 0; li < leftLens.length; li++) {
      var ld = leftLens[li];
      addCutStoneBlock(0.46, ld, 0.44, -5.38, curZL + ld * 0.5, 'x', 1);
      curZL += ld;
      if (li < leftLens.length - 1) leftJointZs.push(curZL + gap * 0.5);
      curZL += gap;
    }

    var curZR = -4.15;
    var rightJointZs = [];
    for (var ri = 0; ri < rightLens.length; ri++) {
      var rd = rightLens[ri];
      addCutStoneBlock(0.46, rd, 0.44, 5.38, curZR + rd * 0.5, 'x', -1);
      curZR += rd;
      if (ri < rightLens.length - 1) rightJointZs.push(curZR + gap * 0.5);
      curZR += gap;
    }

    var wallsMesh = new THREE.Mesh(mergeBufferGeometries(THREE, blockGeos), this.materials.matSandstoneWall);
    wallsMesh.castShadow = true;
    wallsMesh.receiveShadow = true;
    this.tableGroup.add(wallsMesh);

    // 素のBoxGeometryを排した凹凸面取りモルタル目地ベッド
    var mortarSpecs = [
      { w: 10.32, d: 0.31, h: 0.36, x: 0.0,   z: -4.38, axis: 'x' },
      { w: 10.32, d: 0.28, h: 0.26, x: 0.0,   z: 4.26,  axis: 'x' },
      { w: 0.31,  d: 8.24, h: 0.34, x: -5.38, z: -0.05, axis: 'z' },
      { w: 0.31,  d: 8.24, h: 0.34, x: 5.38,  z: -0.05, axis: 'z' }
    ];
    var mortarGeos = [];
    for (var ms = 0; ms < mortarSpecs.length; ms++) {
      var sp = mortarSpecs[ms];
      var mShape = createRoundedRectShape(THREE, sp.w, sp.d, 0.035);
      var mg = new THREE.ExtrudeGeometry(mShape, {
        depth: sp.h,
        bevelEnabled: true,
        bevelThickness: 0.015,
        bevelSize: 0.015,
        bevelSegments: 1
      });
      mg.rotateX(-Math.PI / 2);
      var mPos = mg.attributes.position;
      for (var mv = 0; mv < mPos.count; mv++) {
        if (mPos.getY(mv) > sp.h * 0.4) {
          mPos.setY(mv, mPos.getY(mv) + Math.sin(mPos.getX(mv) * 11.0 + mPos.getZ(mv) * 13.0) * 0.012);
        }
      }
      assignBoxProjectedUVs(mg, sp.axis, 1.1, 1.1);
      mg.translate(sp.x, 0.005, sp.z);
      mortarGeos.push(mg);
    }
    var mortarMesh = new THREE.Mesh(mergeBufferGeometries(THREE, mortarGeos), this.materials.matMortarDark);
    mortarMesh.receiveShadow = true;
    this.tableGroup.add(mortarMesh);

    // 切石の継ぎ目6箇所に宿る小さな立体苔房クッション
    var mossBaseGeo = new THREE.IcosahedronGeometry(0.068, 2);
    var msPos = mossBaseGeo.attributes.position;
    for (var mi = 0; mi < msPos.count; mi++) {
      var mx = msPos.getX(mi), my = msPos.getY(mi), mz = msPos.getZ(mi);
      var mMod = 1.0 + 0.22 * Math.sin(mx * 35.0) * Math.cos(mz * 33.0);
      msPos.setXYZ(mi, mx * mMod, Math.max(0.0, my * 0.65 * mMod), mz * mMod);
    }
    mossBaseGeo.computeVertexNormals();

    var mossPlacements = [
      { x: backJointXs[2],  y: 0.44, z: -4.24, sx: 0.85, sz: 1.45 },
      { x: backJointXs[8],  y: 0.43, z: -4.25, sx: 0.90, sz: 1.40 },
      { x: frontJointXs[3], y: 0.34, z: 4.14,  sx: 0.82, sz: 1.35 },
      { x: frontJointXs[9], y: 0.33, z: 4.15,  sx: 0.85, sz: 1.35 },
      { x: -5.24, y: 0.42, z: leftJointZs[3],  sx: 1.40, sz: 0.85 },
      { x: 5.24,  y: 0.42, z: rightJointZs[5], sx: 1.40, sz: 0.85 }
    ];
    var mossParts = [];
    var mDummy = new THREE.Object3D();
    for (var mp = 0; mp < mossPlacements.length; mp++) {
      var mpl = mossPlacements[mp];
      mDummy.position.set(mpl.x, mpl.y, mpl.z);
      mDummy.rotation.set(0, mp * 0.9, 0);
      mDummy.scale.set(mpl.sx, 0.85, mpl.sz);
      mDummy.updateMatrix();
      mossParts.push(transformGeometry(mossBaseGeo.clone(), mDummy.matrix));
    }
    var mossMesh = new THREE.Mesh(mergeBufferGeometries(THREE, mossParts), this.materials.matMossTuft);
    mossMesh.castShadow = true;
    mossMesh.receiveShadow = true;
    this.tableGroup.add(mossMesh);

    // 四隅を留める段付き隅石ピラー4基＋旋盤真鍮擬宝珠鋲
    var quoinShape = createRoundedRectShape(THREE, 0.46, 0.46, 0.075);
    var quoinGeo = new THREE.ExtrudeGeometry(quoinShape, {
      depth: 0.46,
      bevelEnabled: true,
      bevelThickness: 0.026,
      bevelSize: 0.026,
      bevelSegments: 2
    });
    quoinGeo.rotateX(-Math.PI / 2);
    assignBoxProjectedUVs(quoinGeo, 'x', 0.95, 0.95);

    var finialPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.115, 0.0),
      new THREE.Vector2(0.096, 0.028),
      new THREE.Vector2(0.055, 0.055),
      new THREE.Vector2(0.001, 0.064)
    ];
    var capFinialGeo = new THREE.LatheGeometry(finialPts, 18);

    var wallCorners = [
      { x: -5.38, z: -4.38, sy: 1.02 },
      { x: 5.38,  z: -4.38, sy: 1.02 },
      { x: -5.38, z: 4.26,  sy: 0.80 },
      { x: 5.38,  z: 4.26,  sy: 0.80 }
    ];
    for (var wc = 0; wc < wallCorners.length; wc++) {
      var wcp = wallCorners[wc];
      var qm = new THREE.Mesh(quoinGeo, this.materials.matSandstonePlain);
      qm.position.set(wcp.x, 0.01, wcp.z);
      qm.scale.y = wcp.sy;
      qm.castShadow = true;
      qm.receiveShadow = true;
      this.tableGroup.add(qm);

      var brassCap = new THREE.Mesh(capFinialGeo, this.materials.matHammeredBrass);
      brassCap.position.set(wcp.x, 0.48 * wcp.sy, wcp.z);
      brassCap.castShadow = true;
      this.tableGroup.add(brassCap);
    }

    var aoBack = this.createAOMesh(10.8, 0.95, 0.003, 0.82);
    aoBack.position.set(0, 0.003, -4.18);
    this.tableGroup.add(aoBack);

    var aoFront = this.createAOMesh(10.8, 0.90, 0.003, 0.78);
    aoFront.position.set(0, 0.003, 4.08);
    this.tableGroup.add(aoFront);

    var aoLeft = this.createAOMesh(0.95, 8.8, 0.003, 0.82);
    aoLeft.position.set(-5.18, 0.003, -0.05);
    this.tableGroup.add(aoLeft);

    var aoRight = this.createAOMesh(0.95, 8.8, 0.003, 0.80);
    aoRight.position.set(5.18, 0.003, -0.05);
    this.tableGroup.add(aoRight);
  };

  /**
   * 右奥 (4.30, 0.0, -3.32) の角型指物仕切り付き収穫木箱（底板を明るい白竹網代 matBasketInnerNatural に刷新）
   */
  KorokoroApp.prototype.buildRectangularHarvestCrate = function () {
    var THREE = window.THREE;
    this.harvestCrateGroup = new THREE.Group();
    this.harvestCrateGroup.position.set(4.30, 0.0, -3.32);

    var W = 1.24, D = 0.92, H = 0.30, T = 0.06;

    function makeBoard(bw, bd, bh, longAxis, normalizedTopUV) {
      var bs = createRoundedRectShape(THREE, bw, bd, 0.015);
      var bg = new THREE.ExtrudeGeometry(bs, {
        depth: bh,
        bevelEnabled: true,
        bevelThickness: 0.008,
        bevelSize: 0.008,
        bevelSegments: 2
      });
      bg.rotateX(-Math.PI / 2);
      if (normalizedTopUV) {
        var pos = bg.attributes.position;
        var uvs = new Float32Array(pos.count * 2);
        for (var i = 0; i < pos.count; i++) {
          uvs[i * 2] = clamp((pos.getX(i) / bw) + 0.5, 0.0, 1.0);
          uvs[i * 2 + 1] = clamp((pos.getZ(i) / bd) + 0.5, 0.0, 1.0);
        }
        bg.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      } else {
        assignBoxProjectedUVs(bg, longAxis, 0.85, 0.85);
      }
      return bg;
    }

    // 明るい天然白竹網代底敷き（収穫玉が黒潰れせずくっきり見渡せる）
    var floorMesh = new THREE.Mesh(makeBoard(W - 0.04, D - 0.04, 0.055, 'x', true), this.materials.matBasketInnerNatural);
    floorMesh.position.y = 0.012;
    floorMesh.receiveShadow = true;
    this.harvestCrateGroup.add(floorMesh);

    var fbGeo = makeBoard(W, T, H, 'x', false);
    var backWall = new THREE.Mesh(fbGeo, this.materials.matFrameWood);
    backWall.position.set(0, 0.008, -(D - T) * 0.5);
    backWall.castShadow = true;
    backWall.receiveShadow = true;
    this.harvestCrateGroup.add(backWall);

    var frontWall = new THREE.Mesh(fbGeo, this.materials.matFrameWood);
    frontWall.position.set(0, 0.008, (D - T) * 0.5);
    frontWall.castShadow = true;
    frontWall.receiveShadow = true;
    this.harvestCrateGroup.add(frontWall);

    var lrGeo = makeBoard(T, D - T * 1.8, H, 'z', false);
    var leftWall = new THREE.Mesh(lrGeo, this.materials.matFrameWood);
    leftWall.position.set(-(W - T) * 0.5, 0.008, 0);
    leftWall.castShadow = true;
    leftWall.receiveShadow = true;
    this.harvestCrateGroup.add(leftWall);

    var rightWall = new THREE.Mesh(lrGeo, this.materials.matFrameWood);
    rightWall.position.set((W - T) * 0.5, 0.008, 0);
    rightWall.castShadow = true;
    rightWall.receiveShadow = true;
    this.harvestCrateGroup.add(rightWall);

    var divider = new THREE.Mesh(makeBoard(0.046, D - T * 1.9, 0.22, 'z', false), this.materials.matFrameWood);
    divider.position.set(0, 0.02, 0);
    divider.castShadow = true;
    divider.receiveShadow = true;
    this.harvestCrateGroup.add(divider);

    var handleRingGeo = new THREE.TorusGeometry(0.088, 0.018, 12, 24);
    var mountPts = [
      new THREE.Vector2(0.001, -0.01),
      new THREE.Vector2(0.056, -0.01),
      new THREE.Vector2(0.052, 0.01),
      new THREE.Vector2(0.001, 0.014)
    ];
    var mountPlateGeo = new THREE.LatheGeometry(mountPts, 16);
    mountPlateGeo.rotateZ(Math.PI * 0.5);

    for (var s = -1; s <= 1; s += 2) {
      var plate = new THREE.Mesh(mountPlateGeo, this.materials.matHammeredBrass);
      plate.position.set(s * (W * 0.5 + 0.012), 0.18, 0);
      plate.scale.x = s;
      this.harvestCrateGroup.add(plate);

      var ring = new THREE.Mesh(handleRingGeo, this.materials.matHammeredBrass);
      ring.position.set(s * (W * 0.5 + 0.028), 0.14, 0);
      ring.rotation.y = Math.PI * 0.5;
      ring.rotation.x = s * 0.22;
      ring.castShadow = true;
      this.harvestCrateGroup.add(ring);
    }

    this.harvestCrateGroup.add(this.createAOMesh(1.68, 1.36, 0.004, 0.85));
    this.tableGroup.add(this.harvestCrateGroup);
  };

  /**
   * 立体供給機構：鞍型彫刻石台座（素のBoxGeometry廃止）付きU字無垢供給樋 ＋ S字真鍮レール（5球） ＋ 八角木製ホッパー（9球）
   */
  KorokoroApp.prototype.buildHopperAndSupplyRails = function () {
    var THREE = window.THREE;

    this.chuteGroup = new THREE.Group();
    this.chuteGroup.position.set(0.0, 0.02, -1.44);

    var rOut = 0.33, rIn = 0.265;
    var uShape = new THREE.Shape();
    var arcSegs = 22;
    for (var i = 0; i <= arcSegs; i++) {
      var a = Math.PI + (i / arcSegs) * Math.PI;
      var px = Math.cos(a) * rOut, py = Math.sin(a) * rOut;
      if (i === 0) uShape.moveTo(px, py); else uShape.lineTo(px, py);
    }
    uShape.lineTo(rOut, 0.06);
    uShape.quadraticCurveTo(rOut, 0.09, (rOut + rIn) * 0.5, 0.09);
    uShape.quadraticCurveTo(rIn, 0.09, rIn, 0.06);
    for (var j = arcSegs; j >= 0; j--) {
      var b = Math.PI + (j / arcSegs) * Math.PI;
      uShape.lineTo(Math.cos(b) * rIn, Math.sin(b) * rIn);
    }
    uShape.lineTo(-rIn, 0.06);
    uShape.quadraticCurveTo(-rIn, 0.09, -(rOut + rIn) * 0.5, 0.09);
    uShape.quadraticCurveTo(-rOut, 0.09, -rOut, 0.06);
    uShape.closePath();

    var chuteLen = 0.76;
    var troughGeo = new THREE.ExtrudeGeometry(uShape, {
      depth: chuteLen,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2
    });
    troughGeo.translate(0, 0, -chuteLen * 0.5);
    assignBoxProjectedUVs(troughGeo, 'z', 0.85, 0.85);

    var troughMesh = new THREE.Mesh(troughGeo, this.materials.matFrameWood);
    troughMesh.position.set(0, 0.36, 0);
    troughMesh.castShadow = true;
    troughMesh.receiveShadow = true;
    this.chuteGroup.add(troughMesh);

    // 3.3.D.3 上部がU字樋の外面円弧(r=0.335m)に沿う鞍型に彫り込まれた段付き面取り砂岩受け台（素のBoxGeometry完全廃止）
    var saddleShape = new THREE.Shape();
    saddleShape.moveTo(-0.34, 0.0);
    saddleShape.lineTo(0.34, 0.0);
    saddleShape.lineTo(0.34, 0.055);
    saddleShape.lineTo(0.30, 0.085);
    saddleShape.lineTo(0.28, 0.21);
    var sArcSegs = 18;
    for (var sa = 0; sa <= sArcSegs; sa++) {
      // 右上端からU字底を回って左上端へ凹円弧を彫り込む (中心 y = 0.36, 半径 0.338)
      var angS = -0.36 - (sa / sArcSegs) * (Math.PI - 0.72);
      saddleShape.lineTo(Math.cos(angS) * 0.338, 0.36 + Math.sin(angS) * 0.338);
    }
    saddleShape.lineTo(-0.28, 0.21);
    saddleShape.lineTo(-0.30, 0.085);
    saddleShape.lineTo(-0.34, 0.055);
    saddleShape.closePath();

    var cradleGeo = new THREE.ExtrudeGeometry(saddleShape, {
      depth: 0.58,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.018,
      bevelSegments: 2
    });
    cradleGeo.translate(0, -0.015, -0.31);
    assignBoxProjectedUVs(cradleGeo, 'x', 0.95, 0.95);
    var cradleStone = new THREE.Mesh(cradleGeo, this.materials.matSandstonePlain);
    cradleStone.castShadow = true;
    cradleStone.receiveShadow = true;
    this.chuteGroup.add(cradleStone);

    var archGeo = new THREE.TorusGeometry(0.345, 0.036, 14, 28, Math.PI);
    var archFront = new THREE.Mesh(archGeo, this.materials.matHammeredBrass);
    archFront.position.set(0, 0.34, 0.34);
    archFront.castShadow = true;
    this.chuteGroup.add(archFront);

    var archBack = new THREE.Mesh(archGeo, this.materials.matHammeredBrass);
    archBack.position.set(0, 0.37, -0.34);
    archBack.castShadow = true;
    this.chuteGroup.add(archBack);

    this.chuteGroup.add(this.createAOMesh(1.08, 1.26, 0.004, 0.84));
    this.tableGroup.add(this.chuteGroup);

    // 2. S字傾斜待機ガイドレール
    this.supplyRailCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(1.24, 0.90, -2.18),
      new THREE.Vector3(1.42, 0.78, -2.56),
      new THREE.Vector3(0.86, 0.65, -2.54),
      new THREE.Vector3(0.24, 0.50, -2.22),
      new THREE.Vector3(0.00, 0.37, -1.76)
    ]);

    var railSampleN = 36;
    var leftPts = [], rightPts = [];
    var halfGauge = 0.15;
    for (var rs = 0; rs <= railSampleN; rs++) {
      var rt = rs / railSampleN;
      var cPt = this.supplyRailCurve.getPoint(rt);
      var tan = this.supplyRailCurve.getTangent(rt);
      var hLen = Math.hypot(tan.x, tan.z) || 1.0;
      var nx = -tan.z / hLen, nz = tan.x / hLen;
      leftPts.push(new THREE.Vector3(cPt.x - nx * halfGauge, cPt.y, cPt.z - nz * halfGauge));
      rightPts.push(new THREE.Vector3(cPt.x + nx * halfGauge, cPt.y, cPt.z + nz * halfGauge));
    }

    var leftRailMesh = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(leftPts), 36, 0.015, 10, false), this.materials.matHammeredBrass);
    var rightRailMesh = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rightPts), 36, 0.015, 10, false), this.materials.matHammeredBrass);
    leftRailMesh.castShadow = true;
    rightRailMesh.castShadow = true;
    this.tableGroup.add(leftRailMesh);
    this.tableGroup.add(rightRailMesh);

    // 真鍮旋盤横ヨーク受け金具（素のCylinderを段付きLatheへ）
    var yokePts = [
      new THREE.Vector2(0.001, -0.175),
      new THREE.Vector2(0.028, -0.172),
      new THREE.Vector2(0.020, -0.13),
      new THREE.Vector2(0.026, 0.0),
      new THREE.Vector2(0.020, 0.13),
      new THREE.Vector2(0.028, 0.172),
      new THREE.Vector2(0.001, 0.175)
    ];
    var yokeGeo = new THREE.LatheGeometry(yokePts, 12);
    yokeGeo.rotateZ(Math.PI * 0.5);

    var pillarTs = [0.22, 0.54, 0.80];
    for (var pi = 0; pi < pillarTs.length; pi++) {
      var ptT = pillarTs[pi];
      var pPos = this.supplyRailCurve.getPoint(ptT);
      var pTan = this.supplyRailCurve.getTangent(ptT);
      var pYaw = Math.atan2(pTan.x, pTan.z);
      var pH = pPos.y - 0.02;

      var pilPts = [
        new THREE.Vector2(0.001, 0.0),
        new THREE.Vector2(0.085, 0.0),
        new THREE.Vector2(0.062, 0.08),
        new THREE.Vector2(0.048, pH * 0.55),
        new THREE.Vector2(0.064, pH * 0.88),
        new THREE.Vector2(0.052, pH),
        new THREE.Vector2(0.001, pH)
      ];
      var pillar = new THREE.Mesh(new THREE.LatheGeometry(pilPts, 16), this.materials.matFrameWood);
      pillar.position.set(pPos.x, 0.0, pPos.z);
      pillar.castShadow = true;
      pillar.receiveShadow = true;
      this.tableGroup.add(pillar);

      var yoke = new THREE.Mesh(yokeGeo, this.materials.matHammeredBrass);
      yoke.position.set(pPos.x, pPos.y - 0.015, pPos.z);
      yoke.rotation.y = pYaw;
      yoke.castShadow = true;
      this.tableGroup.add(yoke);

      var pAO = this.createAOMesh(0.42, 0.42, 0.003, 0.78);
      pAO.position.set(pPos.x, 0.003, pPos.z);
      this.tableGroup.add(pAO);
    }

    // 3. 木製スリットホッパー（ろくろ4本脚柱＋12本縦木桟＋真鍮タガ）
    this.hopperGroup = new THREE.Group();
    this.hopperGroup.position.set(1.16, 0.0, -2.24);
    this.tableGroup.add(this.hopperGroup);

    var hLegPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.056, 0.01),
      new THREE.Vector2(0.042, 0.14),
      new THREE.Vector2(0.050, 0.48),
      new THREE.Vector2(0.038, 0.82),
      new THREE.Vector2(0.046, 0.96)
    ];
    var hLegGeo = new THREE.LatheGeometry(hLegPts, 14);
    for (var hl = 0; hl < 4; hl++) {
      var la = (hl / 4) * Math.PI * 2.0 + Math.PI * 0.25;
      var legM = new THREE.Mesh(hLegGeo, this.materials.matFrameWood);
      legM.position.set(Math.cos(la) * 0.24, 0.0, Math.sin(la) * 0.24);
      legM.rotation.z = Math.cos(la) * 0.05;
      legM.rotation.x = -Math.sin(la) * 0.05;
      legM.castShadow = true;
      legM.receiveShadow = true;
      this.hopperGroup.add(legM);
    }
    this.hopperGroup.add(this.createAOMesh(0.96, 0.96, 0.003, 0.85));

    var funnelPts = [
      new THREE.Vector2(0.001, 0.88),
      new THREE.Vector2(0.18, 0.88),
      new THREE.Vector2(0.25, 0.95),
      new THREE.Vector2(0.22, 0.96),
      new THREE.Vector2(0.001, 0.92)
    ];
    var funnelMesh = new THREE.Mesh(new THREE.LatheGeometry(funnelPts, 16), this.materials.matFrameWood);
    funnelMesh.castShadow = true;
    funnelMesh.receiveShadow = true;
    this.hopperGroup.add(funnelMesh);

    var slatShape = createRoundedRectShape(THREE, 0.044, 0.028, 0.008);
    var slatGeo = new THREE.ExtrudeGeometry(slatShape, { depth: 0.54, bevelEnabled: false });
    slatGeo.rotateX(-Math.PI / 2);
    assignBoxProjectedUVs(slatGeo, 'y', 1.2, 1.2);

    var rBot = 0.245, rTop = 0.345;
    var tiltAng = Math.atan2(rTop - rBot, 0.52);
    for (var sl = 0; sl < 12; sl++) {
      var sa = (sl / 12) * Math.PI * 2.0;
      var slatWrap = new THREE.Group();
      slatWrap.rotation.y = -sa;
      var slat = new THREE.Mesh(slatGeo, this.materials.matFrameWood);
      slat.position.set(rBot, 0.94, 0);
      slat.rotation.z = -tiltAng;
      slat.castShadow = true;
      slat.receiveShadow = true;
      slatWrap.add(slat);
      this.hopperGroup.add(slatWrap);
    }

    var lowerHoop = new THREE.Mesh(new THREE.TorusGeometry(rBot + 0.016, 0.018, 10, 28), this.materials.matHammeredBrass);
    lowerHoop.rotation.x = Math.PI * 0.5;
    lowerHoop.position.y = 0.97;
    lowerHoop.castShadow = true;
    this.hopperGroup.add(lowerHoop);

    var upperHoop = new THREE.Mesh(new THREE.TorusGeometry(rTop + 0.014, 0.020, 10, 32), this.materials.matHammeredBrass);
    upperHoop.rotation.x = Math.PI * 0.5;
    upperHoop.position.y = 1.45;
    upperHoop.castShadow = true;
    this.hopperGroup.add(upperHoop);

    this.queueBallMeshes = [];
    for (var q = 0; q < 5; q++) {
      var qm = new THREE.Mesh(this.queueBallGeo, this.materials.matBallRed);
      qm.castShadow = true;
      qm.receiveShadow = true;
      this.tableGroup.add(qm);
      this.queueBallMeshes.push(qm);
    }

    var hopperSlots = [
      { x: 0.115,  y: 1.04, z: 0.02 },
      { x: -0.075, y: 1.04, z: 0.105 },
      { x: -0.065, y: 1.04, z: -0.105 },
      { x: 0.155,  y: 1.23, z: 0.115 },
      { x: -0.145, y: 1.23, z: 0.125 },
      { x: -0.135, y: 1.23, z: -0.135 },
      { x: 0.145,  y: 1.23, z: -0.125 },
      { x: -0.085, y: 1.41, z: 0.035 },
      { x: 0.095,  y: 1.42, z: -0.035 }
    ];
    this.hopperBallMeshes = [];
    for (var hb = 0; hb < hopperSlots.length; hb++) {
      var hs = hopperSlots[hb];
      var hm = new THREE.Mesh(this.hopperBallGeo, this.materials.matBallRed);
      hm.position.set(hs.x, hs.y, hs.z);
      hm.castShadow = true;
      hm.receiveShadow = true;
      this.hopperGroup.add(hm);
      this.hopperBallMeshes.push(hm);
    }
  };

  KorokoroApp.prototype.syncSupplyQueueVisuals = function (dt) {
    if (!this.supplyRailCurve || this.queueBallMeshes.length === 0) return;

    if (this.queueSlideOffset > 0) {
      this.queueSlideOffset = Math.max(0.0, this.queueSlideOffset - dt / 0.35);
    }

    var totalCap = 0, totalStored = 0;
    for (var i = 0; i < this.sim.baskets.length; i++) {
      totalCap += this.sim.baskets[i].capacity;
      totalStored += this.sim.baskets[i].storedBalls.length;
    }
    var playableOnTable = 0;
    for (var a = 0; a < this.sim.activeBalls.length; a++) {
      if (this.sim.activeBalls[a].canBeStruck) playableOnTable++;
    }

    var stageRemaining = Math.max(0, totalCap - totalStored - playableOnTable);
    var stageReserve = this.sim.stage === 1 ? 7 : (this.sim.stage === 2 ? 3 : 0);
    var totalSupplyVisible = clamp(stageRemaining + stageReserve, 0, 14);

    var railVisibleCount = Math.min(5, totalSupplyVisible);
    var hopperVisibleCount = Math.max(0, totalSupplyVisible - 5);

    var stage1Palette = ['red', 'blue'];
    var multiPalette = ['red', 'blue', 'green'];
    var railPalette = this.sim.stage === 1 ? stage1Palette : multiPalette;
    var colorShift = this.sim.nextBallId;
    var rideHeight = 0.198;
    var slotStepT = 0.20;

    for (var q = 0; q < 5; q++) {
      var qMesh = this.queueBallMeshes[q];
      if (q >= railVisibleCount) {
        qMesh.visible = false;
        continue;
      }
      qMesh.visible = true;
      qMesh.material = this.getBallMaterial(railPalette[(colorShift + q) % railPalette.length]);

      var effSlot = q + this.queueSlideOffset;
      var curveT = clamp(0.89 - effSlot * slotStepT, 0.03, 0.96);
      var pt = this.supplyRailCurve.getPoint(curveT);
      qMesh.position.set(pt.x, pt.y + rideHeight, pt.z);
      qMesh.rotation.x = -curveT * 9.5;
      qMesh.rotation.z = curveT * 4.2;
    }

    var hopperPalette = this.sim.stage === 1 ? ['red', 'blue', 'red', 'blue', 'green', 'red', 'blue', 'green', 'red'] : multiPalette;
    for (var h = 0; h < this.hopperBallMeshes.length; h++) {
      var hMesh = this.hopperBallMeshes[h];
      if (h >= hopperVisibleCount) {
        hMesh.visible = false;
        continue;
      }
      hMesh.visible = true;
      hMesh.material = this.getBallMaterial(hopperPalette[(colorShift + h) % hopperPalette.length]);
    }
  };

  /**
   * 蓄積種別B：中央奥の槌目真鍮「共鳴ボウル」（段付き反り花石工台座付き）と脇の「祝祭結晶皿」
   */
  KorokoroApp.prototype.buildResonanceBowlAndRails = function () {
    var THREE = window.THREE;
    var bx = this.sim.resonanceBowl.x;
    var bz = this.sim.resonanceBowl.z;

    this.bowlGroup = new THREE.Group();
    this.bowlGroup.position.set(bx, 0, bz);

    // 3.3.D.3 共鳴ボウル下の素のCylinderを段付き面取り・反り花意匠の十二角切石台座に変更
    var baseGeo = createCarvedStonePedestalGeometry(THREE, 0.56, 0.68, 0.20, 12);
    var baseMesh = new THREE.Mesh(baseGeo, this.materials.matSandstonePlain);
    baseMesh.castShadow = true;
    baseMesh.receiveShadow = true;
    this.bowlGroup.add(baseMesh);

    var bowlPts = [
      new THREE.Vector2(0.001, 0.19),
      new THREE.Vector2(0.32, 0.19),
      new THREE.Vector2(0.24, 0.28),
      new THREE.Vector2(0.56, 0.52),
      new THREE.Vector2(0.62, 0.72),
      new THREE.Vector2(0.55, 0.74),
      new THREE.Vector2(0.47, 0.50),
      new THREE.Vector2(0.28, 0.34),
      new THREE.Vector2(0.001, 0.33)
    ];
    this.brassBowlMesh = new THREE.Mesh(new THREE.LatheGeometry(bowlPts, 36), this.materials.matHammeredBrass);
    this.brassBowlMesh.castShadow = true;
    this.brassBowlMesh.receiveShadow = true;
    this.bowlGroup.add(this.brassBowlMesh);

    this.bowlGroup.add(this.createAOMesh(1.78, 1.78, 0.004, 0.88));
    this.tableGroup.add(this.bowlGroup);

    this.crystalDishGroup = new THREE.Group();
    this.crystalDishGroup.position.set(bx + 1.38, 0, bz - 0.12);
    var dishPts = [
      new THREE.Vector2(0.001, 0.02),
      new THREE.Vector2(0.44, 0.02),
      new THREE.Vector2(0.58, 0.24),
      new THREE.Vector2(0.52, 0.26),
      new THREE.Vector2(0.38, 0.09),
      new THREE.Vector2(0.001, 0.08)
    ];
    var dishMesh = new THREE.Mesh(new THREE.LatheGeometry(dishPts, 32), this.materials.matHammeredBrass);
    dishMesh.castShadow = true;
    dishMesh.receiveShadow = true;
    this.crystalDishGroup.add(dishMesh);
    this.crystalDishGroup.add(this.createAOMesh(1.42, 1.42, 0.004, 0.82));
    this.tableGroup.add(this.crystalDishGroup);

    var ringGeo = new THREE.RingGeometry(0.55, 0.76, 48);
    ringGeo.rotateX(-Math.PI / 2);
    this.materials.matCascadeWave = this.materials.matAimDewPearl.clone();
    this.cascadeWaveMesh = new THREE.Mesh(ringGeo, this.materials.matCascadeWave);
    this.cascadeWaveMesh.position.set(bx, 0.04, bz);
    this.cascadeWaveMesh.visible = false;
    this.tableGroup.add(this.cascadeWaveMesh);
  };

  KorokoroApp.prototype.buildFlexibleRodAndHands = function () {
    var THREE = window.THREE;
    var rings = 48;
    var radialSegs = 24;
    this.rodRings = rings;
    this.rodRadialSegs = radialSegs;

    this.rodCurvePts = [];
    for (var n = 0; n < this.sim.rod.nodes.length; n++) {
      this.rodCurvePts.push(new THREE.Vector3(0, 0.30, 2.22));
    }
    this.rodSpline = new THREE.CatmullRomCurve3(this.rodCurvePts, false, 'centripetal', 0.5);
    this._tmpSplinePt = new THREE.Vector3();
    this._tmpSplinePrev = new THREE.Vector3();
    this._tmpSplineNext = new THREE.Vector3();

    var vertCount = rings * (radialSegs + 1);
    var positions = new Float32Array(vertCount * 3);
    var normals = new Float32Array(vertCount * 3);
    var uvs = new Float32Array(vertCount * 2);
    var indices = [];

    for (var i = 0; i < rings; i++) {
      var u = i / (rings - 1);
      for (var j = 0; j <= radialSegs; j++) {
        var idx2 = (i * (radialSegs + 1) + j) * 2;
        uvs[idx2] = u;
        uvs[idx2 + 1] = j / radialSegs;
      }
    }
    for (var ri = 0; ri < rings - 1; ri++) {
      for (var rj = 0; rj < radialSegs; rj++) {
        var a = ri * (radialSegs + 1) + rj;
        var b = (ri + 1) * (radialSegs + 1) + rj;
        var c = (ri + 1) * (radialSegs + 1) + (rj + 1);
        var d = ri * (radialSegs + 1) + (rj + 1);
        indices.push(a, b, d, b, c, d);
      }
    }

    this.rodGeo = new THREE.BufferGeometry();
    this.rodGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.rodGeo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    this.rodGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.rodGeo.setIndex(indices);

    this.rodMesh = new THREE.Mesh(this.rodGeo, this.materials.matBambooRubberRod);
    this.rodMesh.castShadow = true;
    this.rodMesh.receiveShadow = true;
    this.scene.add(this.rodMesh);

    var rWrap = this.sim.rod.rodRadius * 1.18;
    var wrapPts = [
      new THREE.Vector2(rWrap * 0.90, -0.032),
      new THREE.Vector2(rWrap * 1.04, -0.022),
      new THREE.Vector2(rWrap * 0.98, -0.008),
      new THREE.Vector2(rWrap * 1.05, 0.0),
      new THREE.Vector2(rWrap * 0.98, 0.008),
      new THREE.Vector2(rWrap * 1.04, 0.022),
      new THREE.Vector2(rWrap * 0.90, 0.032)
    ];
    var wrapGeo = new THREE.LatheGeometry(wrapPts, 20);
    wrapGeo.rotateZ(Math.PI * 0.5);

    this.rodWrapSpecs = [
      { u: 0.16, mat: this.materials.matRattanNatural },
      { u: 0.33, mat: this.materials.matSaddleLeather },
      { u: 0.67, mat: this.materials.matSaddleLeather },
      { u: 0.84, mat: this.materials.matRattanNatural }
    ];
    this.rodWrapMeshes = [];
    for (var w = 0; w < this.rodWrapSpecs.length; w++) {
      var wm = new THREE.Mesh(wrapGeo, this.rodWrapSpecs[w].mat);
      wm.castShadow = true;
      this.scene.add(wm);
      this.rodWrapMeshes.push(wm);
    }

    this.leftHandGroup = this.createSculptedHandGroup(-1);
    this.rightHandGroup = this.createSculptedHandGroup(1);
    this.scene.add(this.leftHandGroup);
    this.scene.add(this.rightHandGroup);

    this.leftHandAO = this.createAOMesh(1.05, 1.05, 0.012, 0.76);
    this.rightHandAO = this.createAOMesh(1.05, 1.05, 0.012, 0.76);
    this.scene.add(this.leftHandAO);
    this.scene.add(this.rightHandAO);

    var inviteGeo = new THREE.RingGeometry(0.24, 0.34, 36);
    inviteGeo.rotateX(-Math.PI / 2);
    this.materials.matInviteRing = this.materials.matAimDewPearl.clone();
    this.inviteRingMesh = new THREE.Mesh(inviteGeo, this.materials.matInviteRing);
    this.inviteRingMesh.position.set(0, 0.016, 2.22);
    this.scene.add(this.inviteRingMesh);

    this.updateFlexibleRodGeometry();
  };

  KorokoroApp.prototype.createSculptedHandGroup = function (sideSign) {
    var THREE = window.THREE;
    var g = new THREE.Group();

    var ferPts = [
      new THREE.Vector2(0.001, -0.17),
      new THREE.Vector2(0.118, -0.17),
      new THREE.Vector2(0.128, -0.14),
      new THREE.Vector2(0.112, -0.10),
      new THREE.Vector2(0.110, 0.09),
      new THREE.Vector2(0.126, 0.12),
      new THREE.Vector2(0.104, 0.16),
      new THREE.Vector2(0.092, 0.18)
    ];
    var ferruleGeo = new THREE.LatheGeometry(ferPts, 24);
    ferruleGeo.rotateZ(sideSign < 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
    var ferrule = new THREE.Mesh(ferruleGeo, this.materials.matHammeredBrass);
    ferrule.castShadow = true;
    ferrule.receiveShadow = true;
    g.add(ferrule);

    var backShellShape = createRoundedRectShape(THREE, 0.30, 0.25, 0.09);
    var backShellGeo = new THREE.ExtrudeGeometry(backShellShape, {
      depth: 0.105,
      bevelEnabled: true,
      bevelThickness: 0.042,
      bevelSize: 0.038,
      bevelSegments: 4,
      curveSegments: 10
    });
    backShellGeo.rotateX(Math.PI * 0.5);
    assignBoxProjectedUVs(backShellGeo, 'z', 2.2, 2.2);

    var backShell = new THREE.Mesh(backShellGeo, this.materials.matGloveCanvas);
    backShell.position.set(sideSign * 0.02, 0.068, 0.145);
    backShell.rotation.x = -0.20;
    backShell.rotation.z = -sideSign * 0.08;
    backShell.castShadow = true;
    backShell.receiveShadow = true;
    g.add(backShell);

    var palmShape = createRoundedRectShape(THREE, 0.27, 0.22, 0.08);
    var palmGeo = new THREE.ExtrudeGeometry(palmShape, {
      depth: 0.068,
      bevelEnabled: true,
      bevelThickness: 0.028,
      bevelSize: 0.026,
      bevelSegments: 3
    });
    palmGeo.rotateX(Math.PI * 0.5);
    assignBoxProjectedUVs(palmGeo, 'z', 2.5, 2.5);

    var suedePalm = new THREE.Mesh(palmGeo, this.materials.matGloveSuede);
    suedePalm.position.set(sideSign * 0.02, -0.055, 0.085);
    suedePalm.rotation.x = 0.18;
    suedePalm.castShadow = true;
    suedePalm.receiveShadow = true;
    g.add(suedePalm);

    var fingerSpecs = [
      { xOff: -0.105, r0: 0.038, r1: 0.032, r2: 0.026, l1: 0.115, l2: 0.095 },
      { xOff: -0.036, r0: 0.041, r1: 0.034, r2: 0.028, l1: 0.128, l2: 0.105 },
      { xOff: 0.034,  r0: 0.040, r1: 0.033, r2: 0.027, l1: 0.124, l2: 0.100 },
      { xOff: 0.102,  r0: 0.035, r1: 0.029, r2: 0.024, l1: 0.102, l2: 0.084 }
    ];

    for (var fi = 0; fi < 4; fi++) {
      var specIdx = sideSign < 0 ? (3 - fi) : fi;
      var fs = fingerSpecs[specIdx];
      var fx = -0.105 + fi * 0.070 + sideSign * 0.015;

      var knucklePivot = new THREE.Group();
      knucklePivot.position.set(fx, 0.092, 0.028);
      knucklePivot.rotation.x = -Math.PI * 0.44;

      var proxMesh = new THREE.Mesh(createTaperedPhalanxGeometry(THREE, fs.r0, fs.r1, fs.l1, 16), this.materials.matGloveCanvas);
      proxMesh.castShadow = true;
      knucklePivot.add(proxMesh);

      var pipPivot = new THREE.Group();
      pipPivot.position.set(0, fs.l1 * 0.94, 0);
      pipPivot.rotation.x = -Math.PI * 0.48;

      var distMesh = new THREE.Mesh(createTaperedPhalanxGeometry(THREE, fs.r1, fs.r2, fs.l2, 16), this.materials.matGloveCanvas);
      distMesh.castShadow = true;
      pipPivot.add(distMesh);

      var padTip = new THREE.Mesh(createTaperedPhalanxGeometry(THREE, fs.r2 * 0.85, fs.r2 * 0.65, fs.l2 * 0.45, 12), this.materials.matGloveSuede);
      padTip.position.set(0, fs.l2 * 0.42, -fs.r2 * 0.32);
      padTip.scale.set(0.95, 1.0, 0.55);
      pipPivot.add(padTip);

      knucklePivot.add(pipPivot);
      g.add(knucklePivot);
    }

    var thumbBase = new THREE.Group();
    thumbBase.position.set(-sideSign * 0.115, -0.015, 0.135);
    thumbBase.rotation.set(-0.55, sideSign * 0.52, sideSign * 0.48);

    var thumbProx = new THREE.Mesh(createTaperedPhalanxGeometry(THREE, 0.052, 0.042, 0.115, 16), this.materials.matGloveCanvas);
    thumbProx.castShadow = true;
    thumbBase.add(thumbProx);

    var thumbIp = new THREE.Group();
    thumbIp.position.set(0, 0.105, 0);
    thumbIp.rotation.z = -sideSign * 0.58;
    thumbIp.rotation.x = -0.32;
    var thumbDist = new THREE.Mesh(createTaperedPhalanxGeometry(THREE, 0.041, 0.033, 0.095, 16), this.materials.matGloveSuede);
    thumbDist.castShadow = true;
    thumbIp.add(thumbDist);
    thumbBase.add(thumbIp);
    g.add(thumbBase);

    var cuffSegTheta = 36, cuffSegH = 10;
    var cPos = [], cUv = [], cIdx = [];
    for (var ch = 0; ch <= cuffSegH; ch++) {
      var ht = ch / cuffSegH;
      var baseR = lerp(0.145, 0.195, smoothstep(ht / 0.65)) - (ht > 0.85 ? (ht - 0.85) * 0.18 : 0.0);
      for (var ct = 0; ct <= cuffSegTheta; ct++) {
        var u = ct / cuffSegTheta;
        var th = u * Math.PI * 2.0;
        var rib = 1.0 + 0.045 * Math.sin(th * 18.0) * Math.sin(ht * Math.PI);
        var r = baseR * rib;
        cPos.push(Math.cos(th) * r * 1.08, ht * 0.24, Math.sin(th) * r * 0.90);
        cUv.push(u * 2.0, ht);
      }
    }
    for (var cri = 0; cri < cuffSegH; cri++) {
      for (var cti = 0; cti < cuffSegTheta; cti++) {
        var a = cri * (cuffSegTheta + 1) + cti;
        var b = (cri + 1) * (cuffSegTheta + 1) + cti;
        var d = cri * (cuffSegTheta + 1) + (cti + 1);
        var e = (cri + 1) * (cuffSegTheta + 1) + (cti + 1);
        cIdx.push(a, d, b, d, e, b);
      }
    }
    var cuffGeo = new THREE.BufferGeometry();
    cuffGeo.setAttribute('position', new THREE.Float32BufferAttribute(cPos, 3));
    cuffGeo.setAttribute('uv', new THREE.Float32BufferAttribute(cUv, 2));
    cuffGeo.setIndex(cIdx);
    cuffGeo.computeVertexNormals();

    var cuffGroup = new THREE.Group();
    cuffGroup.position.set(sideSign * 0.035, 0.015, 0.245);
    cuffGroup.rotation.x = Math.PI * 0.48;
    cuffGroup.rotation.z = -sideSign * 0.10;

    var cuffMesh = new THREE.Mesh(cuffGeo, this.materials.matGloveCanvas);
    cuffMesh.castShadow = true;
    cuffMesh.receiveShadow = true;
    cuffGroup.add(cuffMesh);

    var capPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.165, 0.005),
      new THREE.Vector2(0.145, 0.028),
      new THREE.Vector2(0.001, 0.034)
    ];
    var cuffCap = new THREE.Mesh(new THREE.LatheGeometry(capPts, 18), this.materials.matGloveSuede);
    cuffCap.position.y = 0.21;
    cuffCap.scale.set(1.05, 1.0, 0.88);
    cuffGroup.add(cuffCap);

    var strap = new THREE.Mesh(new THREE.TorusGeometry(0.162, 0.024, 10, 28), this.materials.matSaddleLeather);
    strap.rotation.x = Math.PI * 0.5;
    strap.scale.set(1.08, 0.92, 1.0);
    strap.position.y = 0.045;
    strap.castShadow = true;
    cuffGroup.add(strap);

    var snapPts = [
      new THREE.Vector2(0.001, -0.01),
      new THREE.Vector2(0.034, -0.01),
      new THREE.Vector2(0.031, 0.010),
      new THREE.Vector2(0.018, 0.016),
      new THREE.Vector2(0.001, 0.018)
    ];
    var snapBtn = new THREE.Mesh(new THREE.LatheGeometry(snapPts, 16), this.materials.matHammeredBrass);
    snapBtn.rotation.x = -Math.PI * 0.5;
    snapBtn.position.set(sideSign * 0.04, 0.048, -0.158);
    snapBtn.castShadow = true;
    cuffGroup.add(snapBtn);

    g.add(cuffGroup);
    return g;
  };

  KorokoroApp.prototype.updateFlexibleRodGeometry = function () {
    var nodes = this.sim.rod.nodes;
    for (var n = 0; n < nodes.length; n++) {
      this.rodCurvePts[n].set(nodes[n].x, nodes[n].y, nodes[n].z);
    }

    var rings = this.rodRings;
    var radialSegs = this.rodRadialSegs;
    var posArr = this.rodGeo.attributes.position.array;
    var normArr = this.rodGeo.attributes.normal.array;
    var pt = this._tmpSplinePt;
    var prevPt = this._tmpSplinePrev;
    var nextPt = this._tmpSplineNext;
    var eps = 1.0 / (rings - 1);

    for (var i = 0; i < rings; i++) {
      var u = i / (rings - 1);
      this.rodSpline.getPoint(u, pt);
      this.rodSpline.getPoint(Math.max(0.0, u - eps), prevPt);
      this.rodSpline.getPoint(Math.min(1.0, u + eps), nextPt);

      var tx = nextPt.x - prevPt.x;
      var tz = nextPt.z - prevPt.z;
      var tLen = Math.hypot(tx, tz) || 1.0;
      tx /= tLen;
      tz /= tLen;

      var nx = -tz;
      var nz = tx;
      var r = this.sim.rod.rodRadius * (1.0 + 0.16 * Math.sin(u * Math.PI));

      for (var j = 0; j <= radialSegs; j++) {
        var phi = (j / radialSegs) * Math.PI * 2.0;
        var cosP = Math.cos(phi);
        var sinP = Math.sin(phi);

        var vnx = cosP * nx;
        var vny = sinP;
        var vnz = cosP * nz;

        var baseIdx = (i * (radialSegs + 1) + j) * 3;
        posArr[baseIdx] = pt.x + r * vnx;
        posArr[baseIdx + 1] = pt.y + r * vny;
        posArr[baseIdx + 2] = pt.z + r * vnz;

        normArr[baseIdx] = vnx;
        normArr[baseIdx + 1] = vny;
        normArr[baseIdx + 2] = vnz;
      }
    }

    this.rodGeo.attributes.position.needsUpdate = true;
    this.rodGeo.attributes.normal.needsUpdate = true;

    for (var w = 0; w < this.rodWrapSpecs.length; w++) {
      var wu = this.rodWrapSpecs[w].u;
      this.rodSpline.getPoint(wu, pt);
      this.rodSpline.getPoint(Math.max(0, wu - 0.02), prevPt);
      this.rodSpline.getPoint(Math.min(1, wu + 0.02), nextPt);
      var wAng = Math.atan2(nextPt.z - prevPt.z, nextPt.x - prevPt.x);
      var wScale = 1.0 + 0.16 * Math.sin(wu * Math.PI);
      var wm = this.rodWrapMeshes[w];
      wm.position.set(pt.x, pt.y, pt.z);
      wm.rotation.y = -wAng;
      wm.scale.set(1.0, wScale, wScale);
    }

    this.rodSpline.getPoint(0.0, pt);
    this.rodSpline.getPoint(0.05, nextPt);
    var leftAngle = Math.atan2(nextPt.z - pt.z, nextPt.x - pt.x);
    this.leftHandGroup.position.set(pt.x, pt.y, pt.z);
    this.leftHandGroup.rotation.y = -leftAngle;
    this.leftHandAO.position.set(pt.x, 0.012, pt.z + 0.12);

    this.rodSpline.getPoint(1.0, pt);
    this.rodSpline.getPoint(0.95, prevPt);
    var rightAngle = Math.atan2(pt.z - prevPt.z, pt.x - prevPt.x);
    this.rightHandGroup.position.set(pt.x, pt.y, pt.z);
    this.rightHandGroup.rotation.y = -rightAngle;
    this.rightHandAO.position.set(pt.x, 0.012, pt.z + 0.12);
  };

  KorokoroApp.prototype.buildAimDewPearls = function () {
    var THREE = window.THREE;
    this.aimPearls = [];
    var pearlGeo = new THREE.SphereGeometry(0.068, 16, 12);
    for (var i = 0; i < 4; i++) {
      var m = new THREE.Mesh(pearlGeo, this.materials.matAimDewPearl);
      m.visible = false;
      this.scene.add(m);
      this.aimPearls.push(m);
    }
  };

  /**
   * 3.3.B 【最重要完了条件】浅鉢・手前迎え口プロファイル3種異形かご ＋ 内外2素材分離（明るい天然白竹上げ底クッション＆生成り亜麻内張り）
   * - 従来の漆黒 matBasketInnerShadow / shadowLiner / innerBottomAO (0.92) を完全撤去
   * - 手前 (+Z, theta=+π/2) リムが奥 (-Z, theta=-π/2) より約0.096m低い迎え口傾斜で、0秒時点から内底クッションと1球目〜満杯の全堆積玉が100%視認可能
   */
  KorokoroApp.prototype.createDistinctBasketAssembly = function (colorId) {
    var THREE = window.THREE;
    var holder = new THREE.Group();

    if (!this.basketGeoCache.coasterRingGeo) {
      var ringPts = [
        new THREE.Vector2(1.00, 0.001),
        new THREE.Vector2(1.16, 0.001),
        new THREE.Vector2(1.16, 0.020),
        new THREE.Vector2(1.13, 0.026),
        new THREE.Vector2(1.03, 0.026),
        new THREE.Vector2(1.01, 0.015)
      ];
      this.basketGeoCache.coasterRingGeo = new THREE.LatheGeometry(ringPts, 48);

      // 渦巻きい草受け座ディスク（上面UVを [0..1] 極座標中心 (0.5, 0.5) に正確合致）
      var rDisk = new THREE.CylinderGeometry(1.02, 1.02, 0.014, 44);
      var rdPos = rDisk.attributes.position;
      var rdUv = new Float32Array(rdPos.count * 2);
      for (var di = 0; di < rdPos.count; di++) {
        rdUv[di * 2] = 0.5 + (rdPos.getX(di) / 2.06);
        rdUv[di * 2 + 1] = 0.5 + (rdPos.getZ(di) / 2.06);
      }
      rDisk.setAttribute('uv', new THREE.BufferAttribute(rdUv, 2));
      this.basketGeoCache.rushDiskGeo = rDisk;

      var pinPts = [
        new THREE.Vector2(0.001, 0.0),
        new THREE.Vector2(0.032, 0.002),
        new THREE.Vector2(0.026, 0.015),
        new THREE.Vector2(0.001, 0.020)
      ];
      this.basketGeoCache.pinGeo = new THREE.LatheGeometry(pinPts, 12);
    }

    var coasterRing = new THREE.Mesh(this.basketGeoCache.coasterRingGeo, this.materials.matFrameWood);
    coasterRing.receiveShadow = true;
    coasterRing.castShadow = true;
    holder.add(coasterRing);

    var rushMatDisk = new THREE.Mesh(this.basketGeoCache.rushDiskGeo, this.materials.matCoiledRushPad);
    rushMatDisk.position.y = 0.008;
    rushMatDisk.receiveShadow = true;
    holder.add(rushMatDisk);

    for (var kp = 0; kp < 3; kp++) {
      var pa = (kp / 3) * Math.PI * 2.0 + Math.PI * 0.5;
      var pin = new THREE.Mesh(this.basketGeoCache.pinGeo, this.materials.matHammeredBrass);
      pin.position.set(Math.cos(pa) * 1.09, 0.022, Math.sin(pa) * 1.09);
      holder.add(pin);
    }

    // 迎え口プロファイルに沿う真鍮共鳴ベルリング生成ヘルパー
    function makeTiltedBellRing(THREE, evalFn, targetH, radiusOffset) {
      var pts = [];
      for (var bi = 0; bi < 56; bi++) {
        var th = (bi / 56) * Math.PI * 2.0;
        var sp = evalFn(th, targetH);
        pts.push(new THREE.Vector3(Math.cos(th) * (sp.r + radiusOffset), sp.y, Math.sin(th) * (sp.r + radiusOffset)));
      }
      return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 60, 0.023, 10, true);
    }

    var bodyMesh, bellMesh;
    var bellBaseY = 0.0; // TubeGeometry頂点に高さ込みのためローカルYオフセット基準 0.0

    if (colorId === 'red') {
      // 【赤かご：茜染め丸胴・耳取っ手付き網代浅平籠（手前 y=0.432m, 奥 y=0.528m の迎え口）】
      function redProfile(theta, h) {
        var rimY = 0.48 - 0.048 * Math.sin(theta);
        var baseR = lerp(0.68, 0.95, Math.pow(h, 0.68)) + Math.sin(h * Math.PI) * 0.11;
        var wobble = Math.sin(3.0 * theta + 0.6) * 0.008 * Math.sin(h * Math.PI);
        return {
          r: baseR + wobble,
          y: 0.024 + h * (rimY - 0.024),
          thickness: 0.062
        };
      }

      if (!this.basketGeoCache.redBody) {
        this.basketGeoCache.redBody = createParametricWovenBasketGeometry(THREE, redProfile, { openInnerWall: false });
      }
      bodyMesh = new THREE.Mesh(this.basketGeoCache.redBody, [this.materials.matBasketRed, this.materials.matBasketInnerNatural]);
      bodyMesh.castShadow = true;
      bodyMesh.receiveShadow = true;
      holder.add(bodyMesh);

      // 外周の立体縦竹ヒゴリブ 20本
      var ribGeos = [];
      for (var rb = 0; rb < 20; rb++) {
        var rTh = (rb / 20) * Math.PI * 2.0;
        var rPts = [];
        for (var rs = 0; rs <= 10; rs++) {
          var rh = 0.03 + (rs / 10) * 0.93;
          var sp = redProfile(rTh, rh);
          rPts.push(new THREE.Vector3(Math.cos(rTh) * (sp.r + 0.007), sp.y, Math.sin(rTh) * (sp.r + 0.007)));
        }
        ribGeos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rPts), 12, 0.014, 6, false));
      }
      var mergedRedRibs = new THREE.Mesh(mergeBufferGeometries(THREE, ribGeos), this.materials.matBasketRed);
      mergedRedRibs.castShadow = true;
      holder.add(mergedRedRibs);

      // 傾斜 rimY(theta) に完全追従する天然籐二重巻きチューブ＋藤かがり結び目12個
      for (var rl = 0; rl < 2; rl++) {
        var rimPts = [];
        var rOff = rl === 0 ? 0.008 : -0.025;
        var yAdd = rl === 0 ? -0.002 : 0.022;
        for (var rj = 0; rj < 56; rj++) {
          var th = (rj / 56) * Math.PI * 2.0;
          var spTop = redProfile(th, 1.0);
          rimPts.push(new THREE.Vector3(Math.cos(th) * (spTop.r + rOff), spTop.y + yAdd, Math.sin(th) * (spTop.r + rOff)));
        }
        var rimTube = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rimPts, true), 60, rl === 0 ? 0.036 : 0.029, 10, true),
          this.materials.matRattanNatural
        );
        rimTube.castShadow = true;
        holder.add(rimTube);
      }

      var knotGeo = new THREE.TorusGeometry(0.046, 0.015, 8, 14);
      for (var kn = 0; kn < 12; kn++) {
        var ka = (kn / 12) * Math.PI * 2.0;
        var kSp = redProfile(ka, 1.0);
        var knot = new THREE.Mesh(knotGeo, this.materials.matRattanNatural);
        knot.position.set(Math.cos(ka) * (kSp.r - 0.006), kSp.y + 0.010, Math.sin(ka) * (kSp.r - 0.006));
        knot.rotation.y = -ka + Math.PI * 0.5;
        knot.castShadow = true;
        holder.add(knot);
      }

      // 左右の縄編み輪取っ手 (y = 0.28〜0.42m)
      for (var hs = -1; hs <= 1; hs += 2) {
        var sideTh = hs > 0 ? 0.0 : Math.PI;
        var spLow = redProfile(sideTh, 0.54);
        var spHigh = redProfile(sideTh, 0.84);
        var earPts = [
          new THREE.Vector3(hs * (spLow.r - 0.01), 0.28, -0.09),
          new THREE.Vector3(hs * (spLow.r + 0.14), 0.31, -0.07),
          new THREE.Vector3(hs * (spLow.r + 0.18), 0.35, 0.0),
          new THREE.Vector3(hs * (spHigh.r + 0.14), 0.40, 0.07),
          new THREE.Vector3(hs * (spHigh.r - 0.01), 0.42, 0.09)
        ];
        var earMesh = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(earPts), 20, 0.030, 10, false),
          this.materials.matRattanNatural
        );
        earMesh.castShadow = true;
        holder.add(earMesh);

        for (var eb = 0; eb < 2; eb++) {
          var cuff = new THREE.Mesh(new THREE.TorusGeometry(0.038, 0.014, 8, 12), this.materials.matRattanNatural);
          cuff.position.set(hs * (eb === 0 ? spLow.r : spHigh.r), eb === 0 ? 0.285 : 0.415, eb === 0 ? -0.085 : 0.085);
          cuff.rotation.y = Math.PI * 0.5;
          holder.add(cuff);
        }
      }

      // 真鍮共鳴ベルリング (平均 y ≈ 0.36m)
      bellMesh = new THREE.Mesh(makeTiltedBellRing(THREE, redProfile, 0.72, 0.022), this.materials.matHammeredBrass);
      bellMesh.castShadow = true;
      holder.add(bellMesh);

    } else if (colorId === 'blue') {
      // 【青かご：藍染め朝顔フレア・8周期波縁の横柳編み浅籠（手前平均 y=0.442m, 奥平均 y=0.538m）】
      function blueProfile(theta, h) {
        var rimY = 0.49 - 0.048 * Math.sin(theta) + 0.022 * Math.sin(8.0 * theta);
        var flareR = 0.64 + 0.18 * smoothstep(h / 0.35) + 0.20 * Math.pow(h, 1.25);
        return {
          r: flareR,
          y: 0.024 + h * (rimY - 0.024),
          thickness: 0.060
        };
      }

      if (!this.basketGeoCache.blueBody) {
        this.basketGeoCache.blueBody = createParametricWovenBasketGeometry(THREE, blueProfile, { openInnerWall: false });
      }
      bodyMesh = new THREE.Mesh(this.basketGeoCache.blueBody, [this.materials.matBasketBlue, this.materials.matBasketInnerNatural]);
      bodyMesh.castShadow = true;
      bodyMesh.receiveShadow = true;
      holder.add(bodyMesh);

      // 外周の太い縦芯柳 16本
      var stakeGeos = [];
      for (var st = 0; st < 16; st++) {
        var sTh = (st / 16) * Math.PI * 2.0;
        var sPts = [];
        for (var ss = 0; ss <= 10; ss++) {
          var sh = 0.02 + (ss / 10) * 0.96;
          var bsp = blueProfile(sTh, sh);
          sPts.push(new THREE.Vector3(Math.cos(sTh) * (bsp.r + 0.009), bsp.y, Math.sin(sTh) * (bsp.r + 0.009)));
        }
        stakeGeos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(sPts), 12, 0.019, 7, false));
      }
      var mergedStakes = new THREE.Mesh(mergeBufferGeometries(THREE, stakeGeos), this.materials.matBasketBlue);
      mergedStakes.castShadow = true;
      holder.add(mergedStakes);

      // 胴中段 (y ≈ 0.27m) の天然麻縄二重締め帯＋左右の低い横握りループ2箇所
      var midSp = blueProfile(0, 0.50);
      for (var wb = 0; wb < 2; wb++) {
        var band = new THREE.Mesh(
          new THREE.TorusGeometry(midSp.r + 0.014, 0.022, 10, 48),
          this.materials.matRattanNatural
        );
        band.rotation.x = Math.PI * 0.5;
        band.position.y = 0.25 + wb * 0.038;
        band.castShadow = true;
        holder.add(band);
      }

      for (var gl = -1; gl <= 1; gl += 2) {
        var gripPts = [
          new THREE.Vector3(gl * (midSp.r + 0.01), 0.265, -0.17),
          new THREE.Vector3(gl * (midSp.r + 0.11), 0.285, -0.10),
          new THREE.Vector3(gl * (midSp.r + 0.13), 0.295, 0.0),
          new THREE.Vector3(gl * (midSp.r + 0.11), 0.285, 0.10),
          new THREE.Vector3(gl * (midSp.r + 0.01), 0.265, 0.17)
        ];
        var gripMesh = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(gripPts), 16, 0.025, 8, false),
          this.materials.matRattanNatural
        );
        gripMesh.castShadow = true;
        holder.add(gripMesh);
      }

      // 波縁に沿う72分割三つ編みリム
      var waveRimPts = [];
      for (var wr = 0; wr < 72; wr++) {
        var wTh = (wr / 72) * Math.PI * 2.0;
        var wsp = blueProfile(wTh, 1.0);
        var braidMod = 0.008 * Math.sin(wTh * 24.0);
        waveRimPts.push(new THREE.Vector3(
          Math.cos(wTh) * (wsp.r - 0.016 + braidMod),
          wsp.y + 0.016,
          Math.sin(wTh) * (wsp.r - 0.016 + braidMod)
        ));
      }
      var waveRim = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(waveRimPts, true), 72, 0.042, 12, true),
        this.materials.matRattanNatural
      );
      waveRim.castShadow = true;
      holder.add(waveRim);

      // 真鍮共鳴ベルリング (平均 y ≈ 0.35m)
      bellMesh = new THREE.Mesh(makeTiltedBellRing(THREE, blueProfile, 0.70, 0.020), this.materials.matHammeredBrass);
      bellMesh.castShadow = true;
      holder.add(bellMesh);

    } else {
      // 【緑かご：翠染め角丸四角底〜円口・六つ目貫通透かし浅籠（alphaTest:0.5）＋0.038m内側の明るい生成り亜麻内張り】
      function greenProfile(theta, h) {
        var rimY = 0.50 - 0.048 * Math.sin(theta);
        var rProf = lerp(0.68, 0.97, Math.pow(h, 0.72));
        var sqFactor = 1.0 - Math.pow(1.0 - h, 1.15) * 0.09 * Math.cos(4.0 * theta);
        return {
          r: rProf * sqFactor,
          y: 0.024 + h * (rimY - 0.024),
          thickness: 0.056
        };
      }

      if (!this.basketGeoCache.greenBody) {
        // openInnerWall: true により六つ目の貫通六角穴から 0.038m 内側の生成り亜麻ライナーが実視差で透けて見え、底は白竹クッション床
        this.basketGeoCache.greenBody = createParametricWovenBasketGeometry(THREE, greenProfile, { openInnerWall: true });
      }
      bodyMesh = new THREE.Mesh(this.basketGeoCache.greenBody, [this.materials.matBasketGreen, this.materials.matBasketInnerNatural]);
      bodyMesh.castShadow = true;
      bodyMesh.receiveShadow = true;
      holder.add(bodyMesh);

      // 外壁の 0.038m 内側に張られた明るい生成り亜麻布（ナチュラルヘンプ）ライナー (y = 0.165m -> rimY(theta) - 0.035m)
      if (!this.basketGeoCache.greenHempLiner) {
        var lSegT = 56, lSegH = 10;
        var lPos = [], lUv = [], lIdx = [];
        for (var lh = 0; lh <= lSegH; lh++) {
          var hv = lh / lSegH;
          for (var lt = 0; lt <= lSegT; lt++) {
            var lu = lt / lSegT;
            var lTh = lu * Math.PI * 2.0;
            var spWall = greenProfile(lTh, 0.28 + hv * 0.66);
            var spTopG = greenProfile(lTh, 1.0);
            var ly = lerp(0.165, spTopG.y - 0.035, hv);
            var lr = spWall.r - 0.038;
            lPos.push(Math.cos(lTh) * lr, ly, Math.sin(lTh) * lr);
            lUv.push(lu, hv);
          }
        }
        for (var rL = 0; rL < lSegH; rL++) {
          for (var cL = 0; cL < lSegT; cL++) {
            var aL = rL * (lSegT + 1) + cL;
            var bL = (rL + 1) * (lSegT + 1) + cL;
            var dL = rL * (lSegT + 1) + (cL + 1);
            var eL = (rL + 1) * (lSegT + 1) + (cL + 1);
            lIdx.push(aL, dL, bL, dL, eL, bL);
          }
        }
        var hempGeo = new THREE.BufferGeometry();
        hempGeo.setAttribute('position', new THREE.Float32BufferAttribute(lPos, 3));
        hempGeo.setAttribute('uv', new THREE.Float32BufferAttribute(lUv, 2));
        hempGeo.setIndex(lIdx);
        hempGeo.computeVertexNormals();
        this.basketGeoCache.greenHempLiner = hempGeo;
      }
      var hempLinerMesh = new THREE.Mesh(this.basketGeoCache.greenHempLiner, this.materials.matGreenLinenLiner);
      hempLinerMesh.receiveShadow = true;
      holder.add(hempLinerMesh);

      // 四隅の竹縦補強桟4本＋黒檀・槌目真鍮コンビ口縁留め具4基
      var cornerAngles = [Math.PI * 0.25, Math.PI * 0.75, -Math.PI * 0.75, -Math.PI * 0.25];
      var lugShape = createRoundedRectShape(THREE, 0.12, 0.10, 0.022);
      var lugGeo = new THREE.ExtrudeGeometry(lugShape, {
        depth: 0.082,
        bevelEnabled: true,
        bevelThickness: 0.010,
        bevelSize: 0.010,
        bevelSegments: 2
      });
      lugGeo.translate(0, 0, -0.041);
      assignBoxProjectedUVs(lugGeo, 'x', 2.0, 2.0);

      for (var ca = 0; ca < cornerAngles.length; ca++) {
        var cAng = cornerAngles[ca];
        var cPts = [];
        for (var cs = 0; cs <= 10; cs++) {
          var ch = cs / 10;
          var gsp = greenProfile(cAng, ch);
          cPts.push(new THREE.Vector3(Math.cos(cAng) * (gsp.r + 0.015), gsp.y, Math.sin(cAng) * (gsp.r + 0.015)));
        }
        var postTube = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cPts), 14, 0.022, 8, false),
          this.materials.matRattanNatural
        );
        postTube.castShadow = true;
        holder.add(postTube);

        var topSp = greenProfile(cAng, 1.0);
        var lugGroup = new THREE.Group();
        lugGroup.position.set(Math.cos(cAng) * (topSp.r - 0.012), topSp.y + 0.008, Math.sin(cAng) * (topSp.r - 0.012));
        lugGroup.rotation.y = -cAng + Math.PI * 0.5;

        var ebonyBlock = new THREE.Mesh(lugGeo, this.materials.matFrameWood);
        ebonyBlock.scale.set(0.85, 0.76, 1.0);
        ebonyBlock.castShadow = true;
        lugGroup.add(ebonyBlock);

        var brassClamp = new THREE.Mesh(lugGeo, this.materials.matHammeredBrass);
        brassClamp.scale.set(0.50, 0.84, 1.12);
        brassClamp.castShadow = true;
        lugGroup.add(brassClamp);

        holder.add(lugGroup);
      }

      // 傾斜迎え口に沿う二重竹輪リム（内外挟み込み）
      for (var gr = 0; gr < 2; gr++) {
        var gRimPts = [];
        var grOff = gr === 0 ? 0.012 : -0.052;
        for (var gj = 0; gj < 56; gj++) {
          var gTh = (gj / 56) * Math.PI * 2.0;
          var gTop = greenProfile(gTh, 1.0);
          gRimPts.push(new THREE.Vector3(Math.cos(gTh) * (gTop.r + grOff), gTop.y + 0.010, Math.sin(gTh) * (gTop.r + grOff)));
        }
        var gRimMesh = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(gRimPts, true), 60, gr === 0 ? 0.026 : 0.024, 10, true),
          this.materials.matRattanNatural
        );
        gRimMesh.castShadow = true;
        holder.add(gRimMesh);
      }

      bellMesh = new THREE.Mesh(makeTiltedBellRing(THREE, greenProfile, 0.68, 0.020), this.materials.matHammeredBrass);
      bellMesh.castShadow = true;
      holder.add(bellMesh);
    }

    // 外底の濃い乗算接地AO影（かご内底の黒いAOは撤廃）
    holder.add(this.createAOMesh(2.55, 2.55, 0.004, 0.88));

    return {
      holder: holder,
      bodyMesh: bodyMesh,
      bellMesh: bellMesh,
      bellBaseY: bellBaseY
    };
  };

  /**
   * 段階に応じた3種異形かご＆キャビティ暖色バウンス補助光＆真鍮共鳴レールの生成・同期
   */
  KorokoroApp.prototype.syncStageBaskets = function () {
    var THREE = window.THREE;
    var oldKeys = Object.keys(this.basketVisuals);
    for (var i = 0; i < oldKeys.length; i++) {
      this.scene.remove(this.basketVisuals[oldKeys[i]].group);
    }
    this.basketVisuals = {};
    if (this.railsGroup) {
      this.scene.remove(this.railsGroup);
    }
    this.railsGroup = new THREE.Group();
    this.scene.add(this.railsGroup);

    for (var b = 0; b < this.sim.baskets.length; b++) {
      var bk = this.sim.baskets[b];
      var grp = new THREE.Group();
      grp.position.set(bk.x, 0, bk.z);

      var built = this.createDistinctBasketAssembly(bk.colorId);
      grp.add(built.holder);

      // 3.3.B.3 各かご内部のローカル座標 (0.0, 1.15, 0.22) に暖色キャビティバウンス補助光を追加
      var cavityBounceLight = new THREE.PointLight(0xfff2d6, 0.45, 3.8, 1.8);
      cavityBounceLight.position.set(0.0, 1.15, 0.22);
      cavityBounceLight.castShadow = false;
      grp.add(cavityBounceLight);

      var storedGroup = new THREE.Group();
      grp.add(storedGroup);

      var dxRail = this.sim.resonanceBowl.x - bk.x;
      var dzRail = this.sim.resonanceBowl.z - bk.z;
      var distTotal = Math.hypot(dxRail, dzRail);
      var railLen = distTotal - 1.82;
      if (railLen > 0.2) {
        var railShape = createRoundedRectShape(THREE, 0.068, railLen, 0.028);
        var railGeo = new THREE.ExtrudeGeometry(railShape, { depth: 0.012, bevelEnabled: false });
        railGeo.rotateX(Math.PI / 2);
        assignBoxProjectedUVs(railGeo, 'z', 1.2, 1.2);
        var railMesh = new THREE.Mesh(railGeo, this.materials.matHammeredBrass);
        var dirX = dxRail / distTotal;
        var dirZ = dzRail / distTotal;
        railMesh.position.set(
          bk.x + dirX * (1.16 + railLen * 0.5),
          0.015,
          bk.z + dirZ * (1.16 + railLen * 0.5)
        );
        railMesh.rotation.y = Math.atan2(dirX, dirZ);
        this.railsGroup.add(railMesh);
      }

      this.scene.add(grp);
      this.basketVisuals[bk.id] = {
        group: grp,
        bodyMesh: built.bodyMesh,
        bellMesh: built.bellMesh,
        bellBaseY: built.bellBaseY,
        storedGroup: storedGroup,
        renderedStoredCount: 0,
        appearScale: this.elapsedTime === 0 ? 1.0 : 0.08
      };
    }

    if (this.chuteGroup) {
      this.chuteGroup.rotation.x = this.sim.stage >= 3 ? 0.14 : 0.04;
    }
    this.syncSupplyQueueVisuals(0);
  };

  KorokoroApp.prototype.screenToTablePoint = function (clientX, clientY) {
    var rect = this.renderer.domElement.getBoundingClientRect();
    var ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    var ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera({ x: ndcX, y: ndcY }, this.camera);
    var target = new window.THREE.Vector3();
    var hit = this.raycaster.ray.intersectPlane(this.tablePlane, target);
    return hit || new window.THREE.Vector3(0, 0.30, 2.22);
  };

  KorokoroApp.prototype.bindEvents = function () {
    var that = this;
    var dom = this.renderer.domElement;

    if (this.soundButton) {
      this.soundButton.addEventListener('click', function (e) {
        e.stopPropagation();
        var muted = that.sound.toggleMute();
        that.soundButton.classList.toggle('is-muted', muted);
      });
    }

    dom.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      that.sound.unlock();
      if (that.pointerState.active) return;

      var worldPt = that.screenToTablePoint(e.clientX, e.clientY);
      var rect = dom.getBoundingClientRect();
      var relY = (e.clientY - rect.top) / Math.max(1, rect.height);

      var nearBallId = null;
      var bestBallDist = 0.82;
      for (var i = 0; i < that.sim.activeBalls.length; i++) {
        var b = that.sim.activeBalls[i];
        if (!b.canBeStruck) continue;
        var d = Math.hypot(worldPt.x - b.x, worldPt.z - b.z);
        if (d < bestBallDist) {
          bestBallDist = d;
          nearBallId = b.id;
        }
      }

      that.pointerState.active = true;
      that.pointerState.pointerId = e.pointerId;
      that.pointerState.downTime = performance.now();
      that.pointerState.startClientX = e.clientX;
      that.pointerState.startClientY = e.clientY;
      that.pointerState.lastClientX = e.clientX;
      that.pointerState.lastClientY = e.clientY;
      that.pointerState.totalMovePx = 0;
      that.pointerState.candidateBallId = nearBallId;
      that.pointerState.hasInteractedOnce = true;

      if (relY < 0.30 && worldPt.z < -1.2 && nearBallId === null) {
        that.pointerState.mode = 'CAMERA_ORBIT';
      } else {
        that.pointerState.mode = 'ROD_DRAG';
        that.pointerState.grabWorldX = clamp(worldPt.x, -1.6, 1.6);
        that.pointerState.grabWorldZ = clamp(worldPt.z, 1.1, 2.7);
      }

      if (dom.setPointerCapture) {
        try { dom.setPointerCapture(e.pointerId); } catch (err) {}
      }
    }, { passive: false });

    dom.addEventListener('pointermove', function (e) {
      if (!that.pointerState.active || e.pointerId !== that.pointerState.pointerId) return;
      e.preventDefault();

      var moveDx = e.clientX - that.pointerState.lastClientX;
      var moveDy = e.clientY - that.pointerState.lastClientY;
      that.pointerState.lastClientX = e.clientX;
      that.pointerState.lastClientY = e.clientY;
      that.pointerState.totalMovePx += Math.hypot(moveDx, moveDy);

      if (that.pointerState.mode === 'CAMERA_ORBIT') {
        that.userOrbitAzimuth = clamp(that.userOrbitAzimuth - moveDx * 0.0045, -0.62, 0.62);
        that.userOrbitElevation = clamp(that.userOrbitElevation + moveDy * 0.016, 5.1, 9.6);
        return;
      }

      var pt = that.screenToTablePoint(e.clientX, e.clientY);
      var dx = pt.x - that.pointerState.grabWorldX;
      var dz = pt.z - that.pointerState.grabWorldZ;
      var dragMag = Math.hypot(dx, dz);

      if (dragMag > 0.04) {
        var pullDist, aimAngle;
        if (dz >= -0.06) {
          pullDist = clamp(Math.hypot(dx * 0.72, Math.max(0.02, dz)) * 0.56, 0.0, 0.96);
          aimAngle = clamp(Math.atan2(-dx, Math.max(0.24, dz)), -0.94, 0.94);
        } else {
          pullDist = clamp(Math.hypot(dx * 0.72, -dz) * 0.50, 0.0, 0.96);
          aimAngle = clamp(Math.atan2(dx, Math.max(0.24, -dz)), -0.94, 0.94);
        }
        var lateral = clamp(that.pointerState.grabWorldX / 1.5, -0.5, 0.5);
        var shiftX = clamp(that.pointerState.grabWorldX * 0.28, -0.65, 0.65);
        that.sim.rod.setDragInput(pullDist, aimAngle, lateral, shiftX);
      }
    }, { passive: false });

    function finishPointer(e) {
      if (!that.pointerState.active || (e && e.pointerId !== undefined && e.pointerId !== that.pointerState.pointerId)) {
        return;
      }
      var elapsed = performance.now() - that.pointerState.downTime;
      var wasShortTap = that.pointerState.totalMovePx < 14 && elapsed < 320;

      if (that.pointerState.mode === 'ROD_DRAG') {
        if (wasShortTap) {
          that.sim.rod.release();
          var nudged = that.sim.nudgeBallToStrikeZone(that.pointerState.candidateBallId || undefined);
          if (nudged) {
            that.sound.playBallStrike(1.6);
          }
        } else if (that.sim.rod.isDragging) {
          var energy = that.sim.rod.getNormalizedBendEnergy();
          that.sim.rod.release();
          if (energy > 0.04) {
            that.sound.playRodSnap(energy);
          }
        }
      }

      that.pointerState.active = false;
      that.pointerState.pointerId = null;
      that.pointerState.mode = 'NONE';
    }

    dom.addEventListener('pointerup', finishPointer);
    dom.addEventListener('pointercancel', finishPointer);

    window.addEventListener('resize', function () {
      that.onResize();
    });
  };

  KorokoroApp.prototype.onResize = function () {
    this.width = Math.max(320, this.container.clientWidth || window.innerWidth);
    this.height = Math.max(240, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(this.width, this.height);
  };

  KorokoroApp.prototype.processSimEvents = function () {
    var events = this.sim.consumeEvents();
    for (var i = 0; i < events.length; i++) {
      var ev = events[i];
      var p = ev.payload;
      if (ev.type === 'stage_setup') {
        this.syncStageBaskets();
        this.syncHarvestedBalls();
      } else if (ev.type === 'ball_spawned') {
        this.queueSlideOffset = 1.0;
      } else if (ev.type === 'rod_struck_ball') {
        this.sound.playBallStrike(p.launchSpeed);
        this.spawnImpactSparks(p.contactX, 0.30, p.contactZ, 4);
      } else if (ev.type === 'ball_wall_bounce') {
        this.sound.playWallBounce(p.isFrontWall);
        this.spawnImpactSparks(p.x, 0.28, p.z, 5);
      } else if (ev.type === 'ball_captured') {
        this.sound.playBasketCapture(p.chainStreak);
      } else if (ev.type === 'amber_bead_accumulated') {
        this.sound.playAmberBeadClink(p.bowlCount);
        this.spawnTravelingAmberArc(p.sourceBasketX, p.sourceBasketZ);
      } else if (ev.type === 'resonance_cascade_triggered') {
        this.sound.playResonanceCascade();
      } else if (ev.type === 'wrong_basket_repelled') {
        this.sound.playWrongBasketRepel();
      } else if (ev.type === 'stage_completed') {
        this.sound.playStageClear();
      }
    }
  };

  KorokoroApp.prototype.spawnImpactSparks = function (x, y, z, count) {
    var THREE = window.THREE;
    var geo = new THREE.SphereGeometry(0.048, 10, 8);
    for (var i = 0; i < count; i++) {
      var m = new THREE.Mesh(geo, this.materials.matAimDewPearl);
      m.position.set(x, y, z);
      var ang = (i / count) * Math.PI * 2 + Math.random() * 0.6;
      var spd = 1.1 + Math.random() * 1.4;
      this.scene.add(m);
      this.pulseParticles.push({
        mesh: m,
        vx: Math.cos(ang) * spd,
        vy: 1.4 + Math.random() * 1.2,
        vz: Math.sin(ang) * spd,
        life: 0.38
      });
    }
  };

  KorokoroApp.prototype.spawnTravelingAmberArc = function (srcX, srcZ) {
    var m = this.createTranslucentAmberBeadMesh();
    m.position.set(srcX, 0.55, srcZ);
    this.scene.add(m);
    this.travelingBeadArcs.push({
      mesh: m,
      sx: srcX,
      sz: srcZ,
      tx: this.sim.resonanceBowl.x,
      tz: this.sim.resonanceBowl.z,
      progress: 0.0
    });
  };

  KorokoroApp.prototype.syncHarvestedBalls = function () {
    while (this.harvestBallMeshes.length < this.sim.harvestedBalls.length && this.harvestBallMeshes.length < 28) {
      var idx = this.harvestBallMeshes.length;
      var rec = this.sim.harvestedBalls[idx];
      var m = new window.THREE.Mesh(this.ballGeo, this.getBallMaterial(rec.colorId));
      m.scale.set(0.56, 0.56, 0.56);

      var compartment = (idx % 2 === 0) ? -1 : 1;
      var compIdx = Math.floor(idx / 2);
      var layer = Math.floor(compIdx / 4);
      var cell = compIdx % 4;
      var col = cell % 2;
      var row = Math.floor(cell / 2);

      var localX = compartment * (0.28 + (col - 0.5) * 0.24) + (layer % 2) * 0.03;
      var localZ = (row - 0.5) * 0.34 + (layer % 2) * 0.04;
      var localY = 0.21 + layer * 0.24;

      m.position.set(
        this.harvestCrateGroup.position.x + localX,
        localY,
        this.harvestCrateGroup.position.z + localZ
      );
      m.castShadow = true;
      m.receiveShadow = true;
      this.scene.add(m);
      this.harvestBallMeshes.push(m);
    }
  };

  KorokoroApp.prototype.updateVisuals = function (dt) {
    var THREE = window.THREE;
    this.elapsedTime += dt;

    if (this.waterTexSet) {
      this.waterTexSet.map.offset.x = (this.elapsedTime * 0.038) % 1;
      if (this.waterTexSet.normalMap) {
        this.waterTexSet.normalMap.offset.x = (this.elapsedTime * 0.048) % 1;
        this.waterTexSet.normalMap.offset.y = Math.sin(this.elapsedTime * 0.35) * 0.025;
      }
    }

    if (this.goboGroup) {
      this.goboGroup.position.x = Math.sin(this.elapsedTime * 0.85) * 0.09;
      this.goboGroup.position.z = Math.cos(this.elapsedTime * 0.65) * 0.06;
    }

    if (!this.pointerState.hasInteractedOnce && !this.sim.rod.isDragging) {
      var pulse = 0.5 + 0.5 * Math.sin(this.elapsedTime * 3.2);
      this.inviteRingMesh.visible = true;
      var s = 0.85 + pulse * 0.65;
      this.inviteRingMesh.scale.set(s, s, 1);
    } else {
      this.inviteRingMesh.visible = false;
    }

    this.updateFlexibleRodGeometry();
    if (this.sim.rodResonanceBoostTimer > 0) {
      var boostPulse = 0.25 + 0.20 * Math.sin(this.elapsedTime * 8.0);
      this.materials.matBambooRubberRod.emissive.setHex(0x6e4200);
      this.materials.matBambooRubberRod.emissiveIntensity = boostPulse;
    } else {
      this.materials.matBambooRubberRod.emissive.setHex(0x000000);
      this.materials.matBambooRubberRod.emissiveIntensity = 0.0;
    }

    this.syncSupplyQueueVisuals(dt);

    if (this.sim.rod.isDragging && this.sim.rod.pullDistance > 0.05) {
      var apex = this.sim.rod.nodes[6];
      var fx = Math.sin(this.sim.rod.aimAngle);
      var fz = -Math.cos(this.sim.rod.aimAngle);
      var reach = 0.75 + this.sim.rod.pullDistance * 2.8;
      for (var p = 0; p < this.aimPearls.length; p++) {
        var frac = (p + 1) / (this.aimPearls.length + 0.4);
        var pearl = this.aimPearls[p];
        pearl.visible = true;
        pearl.position.set(
          apex.x + fx * reach * frac,
          0.26 + Math.sin(frac * Math.PI) * (0.18 + this.sim.rod.pullDistance * 0.35),
          apex.z + fz * reach * frac
        );
        var pScale = 1.12 - frac * 0.42;
        pearl.scale.set(pScale, pScale, pScale);
      }
    } else {
      for (var hp = 0; hp < this.aimPearls.length; hp++) {
        this.aimPearls[hp].visible = false;
      }
    }

    var seenIds = {};
    for (var b = 0; b < this.sim.activeBalls.length; b++) {
      var ball = this.sim.activeBalls[b];
      seenIds[ball.id] = true;
      var entry = this.activeBallMeshes[ball.id];
      if (!entry) {
        var mesh = new THREE.Mesh(this.ballGeo, this.getBallMaterial(ball.colorId));
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        var ao = this.createAOMesh(0.84, 0.84, 0.012, 0.90, true);
        this.scene.add(mesh);
        this.scene.add(ao);
        entry = { mesh: mesh, ao: ao };
        this.activeBallMeshes[ball.id] = entry;
      }
      entry.mesh.position.set(ball.x, ball.y, ball.z);
      entry.mesh.rotation.x += ball.spinX * dt;
      entry.mesh.rotation.z += ball.spinZ * dt;

      var hAbove = Math.max(0, ball.y - ball.radius);
      var aoScale = clamp(0.86 - hAbove * 0.24, 0.30, 0.86);
      var aoIntensity = clamp(0.90 - hAbove * 0.55, 0.22, 0.90);
      entry.ao.position.set(ball.x, 0.012, ball.z);
      entry.ao.scale.set(aoScale, 1, aoScale);
      entry.ao.material.opacity = aoIntensity;
    }

    var activeKeys = Object.keys(this.activeBallMeshes);
    for (var ak = 0; ak < activeKeys.length; ak++) {
      var kId = activeKeys[ak];
      if (!seenIds[kId]) {
        this.scene.remove(this.activeBallMeshes[kId].mesh);
        this.scene.remove(this.activeBallMeshes[kId].ao);
        entry = this.activeBallMeshes[kId];
        if (entry && entry.ao && entry.ao.material) entry.ao.material.dispose();
        delete this.activeBallMeshes[kId];
      }
    }

    // 蓄積種別A：かご弾みアニメ ＆ 明るい白竹クッション床への堆積玉＋下段玉の乗算接地AO影配置
    for (var bi = 0; bi < this.sim.baskets.length; bi++) {
      var bk = this.sim.baskets[bi];
      var vis = this.basketVisuals[bk.id];
      if (!vis) continue;

      vis.appearScale = lerp(vis.appearScale, 1.0, Math.min(1, dt * 10));
      var bounce = Math.sin(bk.bounceAnim * Math.PI) * 0.14;
      var shake = Math.sin(bk.rejectShakeAnim * Math.PI * 5) * bk.rejectShakeAnim * 0.14;

      vis.group.position.x = bk.x + shake;
      vis.group.position.z = bk.z;
      vis.group.scale.set(
        vis.appearScale * (1.0 + bounce * 0.55),
        vis.appearScale * (1.0 - bounce * 0.35),
        vis.appearScale * (1.0 + bounce * 0.55)
      );

      if (bk.bellResonance > 0) {
        vis.bellMesh.position.y = vis.bellBaseY + Math.sin(this.elapsedTime * 38) * bk.bellResonance * 0.024;
      } else {
        vis.bellMesh.position.y = vis.bellBaseY;
      }

      while (vis.renderedStoredCount < bk.storedBalls.length) {
        var slotIdx = vis.renderedStoredCount;
        var sRec = bk.storedBalls[slotIdx];
        var lx = sRec.x - bk.x;
        var lz = sRec.z - bk.z;

        var sMesh = new THREE.Mesh(this.ballGeo, this.getBallMaterial(sRec.colorId));
        sMesh.position.set(lx, sRec.y, lz);
        sMesh.rotation.set(slotIdx * 0.8, slotIdx * 1.3, 0);
        sMesh.castShadow = true;
        sMesh.receiveShadow = true;
        vis.storedGroup.add(sMesh);

        // 下段の玉 (slotIdx < 3) の直下 (y = 0.198m) に直径 0.62m の乗算接地AOディスクを配置
        if (slotIdx < 3) {
          var ballCushionAO = this.createAOMesh(0.62, 0.62, 0.198, 0.58);
          ballCushionAO.position.set(lx, 0.198, lz);
          vis.storedGroup.add(ballCushionAO);
        }

        vis.renderedStoredCount += 1;
      }
    }

    // 蓄積種別B：二層透け構造の琥珀共鳴珠同期（視差の美しさを高める微回転付き）
    for (var ta = this.travelingBeadArcs.length - 1; ta >= 0; ta--) {
      var arc = this.travelingBeadArcs[ta];
      arc.progress += dt * 3.2;
      if (arc.progress >= 1.0) {
        this.scene.remove(arc.mesh);
        this.travelingBeadArcs.splice(ta, 1);
      } else {
        var ap = arc.progress;
        arc.mesh.position.set(
          lerp(arc.sx, arc.tx, ap),
          0.55 + Math.sin(ap * Math.PI) * 1.15,
          lerp(arc.sz, arc.tz, ap)
        );
        arc.mesh.rotation.x += dt * 5.2;
        arc.mesh.rotation.z += dt * 3.8;
      }
    }

    var bowlCount = this.sim.resonanceBowl.storedBeads.length;
    while (this.bowlBeadMeshes.length > bowlCount) {
      var remM = this.bowlBeadMeshes.pop();
      this.scene.remove(remM);
    }
    while (this.bowlBeadMeshes.length < bowlCount) {
      var bd = this.sim.resonanceBowl.storedBeads[this.bowlBeadMeshes.length];
      var bm = this.createTranslucentAmberBeadMesh();
      bm.position.set(bd.x, bd.y, bd.z);
      this.scene.add(bm);
      this.bowlBeadMeshes.push(bm);
    }

    var crysCount = this.sim.resonanceBowl.crystallizedBeads.length;
    while (this.crystalBeadMeshes.length < crysCount && this.crystalBeadMeshes.length < 30) {
      var ci = this.crystalBeadMeshes.length;
      var cm = this.createTranslucentAmberBeadMesh();
      var cLayer = Math.floor(ci / 6);
      var cSlot = ci % 6;
      var cAng = (cSlot / 6) * Math.PI * 2 + cLayer * 0.6;
      var cRad = cSlot === 5 ? 0.0 : 0.23;
      cm.position.set(
        this.crystalDishGroup.position.x + Math.cos(cAng) * cRad,
        0.18 + cLayer * 0.19,
        this.crystalDishGroup.position.z + Math.sin(cAng) * cRad
      );
      this.scene.add(cm);
      this.crystalBeadMeshes.push(cm);
    }

    if (this.sim.resonanceBowl.cascadeActiveTimer > 0) {
      this.cascadeWaveMesh.visible = true;
      var wavePhase = 1.0 - (this.sim.resonanceBowl.cascadeActiveTimer / 2.6);
      var wScale = 1.0 + wavePhase * 7.5;
      this.cascadeWaveMesh.scale.set(wScale, wScale, 1);
      this.cascadeWaveMesh.material.opacity = Math.max(0, (1.0 - wavePhase) * 0.78);
    } else {
      this.cascadeWaveMesh.visible = false;
    }

    for (var pi = this.pulseParticles.length - 1; pi >= 0; pi--) {
      var pt = this.pulseParticles[pi];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.scene.remove(pt.mesh);
        this.pulseParticles.splice(pi, 1);
      } else {
        pt.vy -= 9.8 * dt;
        pt.mesh.position.x += pt.vx * dt;
        pt.mesh.position.y = Math.max(0.05, pt.mesh.position.y + pt.vy * dt);
        pt.mesh.position.z += pt.vz * dt;
        var ps = pt.life / 0.38;
        pt.mesh.scale.set(ps, ps, ps);
      }
    }

    // 3.3.A 動的透視投影カメラ更新（基準 (0, 6.72, 9.75), 注視点 (0, 0.38, -1.18), fov 46.8°）
    var pull = this.sim.rod.isDragging ? this.sim.rod.pullDistance : 0.0;
    var aim = this.sim.rod.aimAngle;

    var activeFocusX = 0.0;
    var activeFocusZ = 0.0;
    if (this.sim.activeBalls.length > 0) {
      activeFocusX = this.sim.activeBalls[0].x * 0.15;
      activeFocusZ = this.sim.activeBalls[0].z * 0.10;
    }

    var orbitRadius = this.baseOrbitRadius + pull * 1.15;
    var targetCamX = Math.sin(this.userOrbitAzimuth) * orbitRadius - Math.sin(aim) * pull * 1.55 + activeFocusX;
    var targetCamY = this.userOrbitElevation - pull * 1.28;
    var targetCamZ = Math.cos(this.userOrbitAzimuth) * orbitRadius + activeFocusZ * 0.35;

    var targetLookX = Math.sin(aim) * pull * 0.85 + activeFocusX;
    var targetLookY = 0.38;
    var targetLookZ = -1.18 - pull * 0.45 + activeFocusZ;

    var camSmooth = Math.min(1.0, dt * 7.5);
    this.camPosCurrent.x = lerp(this.camPosCurrent.x, targetCamX, camSmooth);
    this.camPosCurrent.y = lerp(this.camPosCurrent.y, targetCamY, camSmooth);
    this.camPosCurrent.z = lerp(this.camPosCurrent.z, targetCamZ, camSmooth);

    this.camLookCurrent.x = lerp(this.camLookCurrent.x, targetLookX, camSmooth);
    this.camLookCurrent.y = lerp(this.camLookCurrent.y, targetLookY, camSmooth);
    this.camLookCurrent.z = lerp(this.camLookCurrent.z, targetLookZ, camSmooth);

    var targetFov = 46.8 - pull * 3.0;
    if (Math.abs(targetFov - this.camFovCurrent) > 0.02) {
      this.camFovCurrent = lerp(this.camFovCurrent, targetFov, camSmooth);
      this.camera.fov = this.camFovCurrent;
      this.camera.updateProjectionMatrix();
    }

    this.camera.position.set(this.camPosCurrent.x, this.camPosCurrent.y, this.camPosCurrent.z);
    this.camera.lookAt(this.camLookCurrent.x, this.camLookCurrent.y, this.camLookCurrent.z);
  };

  KorokoroApp.prototype.animate = function (now) {
    this.rafId = requestAnimationFrame(this.animate);
    var dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;

    this.sim.update(dt);
    this.processSimEvents();
    this.updateVisuals(dt);
    this.renderer.render(this.scene, this.camera);
  };

  /**
   * ブラウザコンソール・自動検証用アサーション関数（インタラクティブ完了条件1〜4 ＆ 3D仕様・性能検証）
   */
  KorokoroApp.prototype.exposeVerificationHarness = function () {
    var that = this;
    window.__verifyInteractiveStates = function () {
      var simCheck = window.TabletopSim.runDeterministicVerification();

      var baseCamPos = that.camera.position.clone();
      var baseFov = that.camera.fov;
      that.sim.rod.setDragInput(0.65, -0.55, 0, 0);
      that.updateVisuals(0.12);
      var shiftedCamPos = that.camera.position.clone();
      var shiftedFov = that.camera.fov;
      that.sim.rod.release();
      that.updateVisuals(0.12);

      var cameraMovedDist = baseCamPos.distanceTo(shiftedCamPos);
      var visibleText = (document.body.innerText || '').trim();

      var visibleQueueCount = 0;
      for (var q = 0; q < that.queueBallMeshes.length; q++) {
        if (that.queueBallMeshes[q].visible) visibleQueueCount++;
      }
      var visibleHopperCount = 0;
      for (var h = 0; h < that.hopperBallMeshes.length; h++) {
        if (that.hopperBallMeshes[h].visible) visibleHopperCount++;
      }

      var assertions = {
        allThreePlusDistinctOutcomes:
          simCheck.case1Weak.outcomeStateId === 'STATE_SHORT_STALL' &&
          simCheck.case2Match.outcomeStateId === 'STATE_MATCH_CAPTURED' &&
          simCheck.case3Overshoot.outcomeStateId === 'STATE_OVERSHOOT_WALL_REBOUND' &&
          simCheck.case4WrongDir.outcomeStateId === 'STATE_WRONG_COLOR_REPELLED',
        twoStageChainCascadeVerified:
          simCheck.cascadePropagation.crystallizedBeads === 3 &&
          simCheck.cascadePropagation.blueBasketAutoCapturedByCascade === 1 &&
          simCheck.cascadePropagation.rodBoostActive === true,
        isTruePerspectiveCameraMoving:
          that.camera.isPerspectiveCamera === true &&
          cameraMovedDist > 0.15 &&
          Math.abs(shiftedFov - baseFov) > 0.1,
        zeroTextOrNumbersInDOM: visibleText === '',
        initialSupplyPreviewReady: (visibleQueueCount + visibleHopperCount) >= 14 || that.sim.stage > 1,
        textureBuildTimeMs: Number(that.textureBuildTimeMs.toFixed(1)),
        supplyPreviewVisibleBalls: visibleQueueCount + visibleHopperCount,
        materialCountRegistered: Object.keys(that.materials).length
      };

      if (!assertions.allThreePlusDistinctOutcomes) {
        throw new Error('Outcome state branching assertion failed: ' + JSON.stringify(simCheck));
      }
      if (!assertions.twoStageChainCascadeVerified) {
        throw new Error('2-stage state propagation cascade assertion failed');
      }
      if (!assertions.isTruePerspectiveCameraMoving) {
        throw new Error('Perspective camera dynamic response assertion failed');
      }
      if (!assertions.zeroTextOrNumbersInDOM) {
        throw new Error('Wordless constraint violated, found text: ' + visibleText);
      }

      return {
        passed: true,
        assertions: assertions,
        deterministicCases: simCheck
      };
    };
  };

  return KorokoroApp;
});
