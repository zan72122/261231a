/**
 * js/geometry.js
 * 真の3D滑らか形状・面取り鍛造六角頭・螺旋ねじ山実メッシュ生成モジュール
 * 素の直方体や低分割球を主役に使わず、回転体・面取り押出・実ヘリカルスイープで構成する。
 */

/**
 * 複数の非インデックスまたはインデックス付きBufferGeometryを単一BufferGeometryに結合
 */
export function mergeGeometries(THREE, geometries) {
  const nonIndexed = geometries.map((g) => (g.index ? g.toNonIndexed() : g));
  let totalVerts = 0;
  for (const g of nonIndexed) {
    totalVerts += g.attributes.position.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);

  let offset3 = 0;
  let offset2 = 0;
  for (const g of nonIndexed) {
    const pos = g.attributes.position.array;
    positions.set(pos, offset3);

    if (!g.attributes.normal) g.computeVertexNormals();
    const norm = g.attributes.normal.array;
    normals.set(norm, offset3);

    if (g.attributes.uv) {
      uvs.set(g.attributes.uv.array, offset2);
    }
    offset3 += pos.length;
    offset2 += g.attributes.position.count * 2;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return merged;
}

/**
 * 面取り付きボックス形状（素のBoxGeometryを避け、全エッジに滑らかなベベルを付与）
 */
export function createBeveledBoxGeometry(THREE, width, height, depth, bevel = 0.015, bevelSegs = 3) {
  const b = Math.min(bevel, width * 0.22, height * 0.22, depth * 0.22);
  const w = Math.max(0.004, width - b * 2);
  const h = Math.max(0.004, height - b * 2);
  const d = Math.max(0.004, depth - b * 2);

  const hw = w * 0.5;
  const hh = h * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: d,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: bevelSegs,
    curveSegments: 8
  });
  geom.translate(0, 0, -d * 0.5);

  // UVスケールを実寸に合わせて正規化
  const pos = geom.attributes.position;
  const uv = geom.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    uv.setXY(i, (x + z) * 0.85 + 0.5, (y + z * 0.5) * 0.85 + 0.5);
  }
  geom.computeVertexNormals();
  return geom;
}

/**
 * 本物の面取り鍛造六角ボルト頭部（座面フランジ＋角丸6面＋30度円錐チャンファー天面）
 * @param {Object} THREE
 * @param {number} headRadius 対辺半径（鍛造で膨張）
 * @param {number} headHeight 頭高さ
 * @param {number} hexCrispness 0.0(丸素体)〜1.0(くっきり鍛造六角頭)
 */
export function createChamferedHexHeadGeometry(
  THREE,
  headRadius = 0.09,
  headHeight = 0.06,
  hexCrispness = 1.0
) {
  const radialSegs = 48;
  const rings = [
    { t: 0.0, flange: 0.84, coneScale: 0.84 }, // 首下付け根
    { t: 0.08, flange: 0.94, coneScale: 0.95 }, // ワッシャー座面段差
    { t: 0.14, flange: 1.0, coneScale: 1.04 }, // 六角下端ベベル
    { t: 0.45, flange: 1.0, coneScale: 1.12 }, // 六角胴中央
    { t: 0.76, flange: 1.0, coneScale: 1.08 }, // 上部チャンファー開始
    { t: 0.88, flange: 1.0, coneScale: 0.95 }, // 30度円錐面取り中腹
    { t: 0.96, flange: 1.0, coneScale: 0.80 }, // 天面エッジ丸み
    { t: 1.0, flange: 0.92, coneScale: 0.62 } // 天面クラウン外周
  ];

  const verts = [];
  const uvs = [];
  const indices = [];

  const sector = Math.PI / 3;
  const halfSector = Math.PI / 6;

  for (let rIdx = 0; rIdx < rings.length; rIdx++) {
    const ring = rings[rIdx];
    const y = ring.t * headHeight;

    for (let s = 0; s <= radialSegs; s++) {
      const u = s / radialSegs;
      const theta = u * Math.PI * 2;

      // 6角形断面半径（角をわずかに丸めた鍛造形状）
      const localAngle = ((theta % sector) + sector) % sector - halfSector;
      const rawHex = headRadius / Math.cos(localAngle);
      const cornerSoftHex = headRadius * 1.125 - (headRadius * 1.1547 - rawHex) * 0.88;

      // 素体円柱から六角頭への連続モーフィング
      const blendedPolyR = headRadius * (1 - hexCrispness) + cornerSoftHex * hexCrispness;

      // 円錐面取り（天面側で六角平面と円錐が交差する本物のボルト頭シルエット）
      const coneLimit = headRadius * ring.coneScale;
      const finalR =
        rIdx <= 1 ? headRadius * ring.flange : Math.min(blendedPolyR * ring.flange, coneLimit);

      verts.push(Math.cos(theta) * finalR, y, Math.sin(theta) * finalR);
      uvs.push(u * 2.0, ring.t);
    }
  }

  const stride = radialSegs + 1;
  for (let rIdx = 0; rIdx < rings.length - 1; rIdx++) {
    for (let s = 0; s < radialSegs; s++) {
      const a = rIdx * stride + s;
      const b = a + 1;
      const c = (rIdx + 1) * stride + s;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  // 底面中心キャップと天面中心キャップ
  const bottomCenterIdx = verts.length / 3;
  verts.push(0, 0, 0);
  uvs.push(0.5, 0.0);
  for (let s = 0; s < radialSegs; s++) {
    indices.push(bottomCenterIdx, s, s + 1);
  }

  const topRingStart = (rings.length - 1) * stride;
  const topCenterIdx = verts.length / 3;
  verts.push(0, headHeight * 1.015, 0);
  uvs.push(0.5, 1.0);
  for (let s = 0; s < radialSegs; s++) {
    indices.push(topCenterIdx, topRingStart + s + 1, topRingStart + s);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * 【手法指定必須】螺旋（ヘリカル）ねじ山の真の3D実メッシュ生成
 * テクスチャ表現ではなく、60度台形ねじ山断面が螺旋軌道 y = (phi / 2π) * pitch に沿って
 * 連続的に巻き上がる閉じた実体3Dポリゴンメッシュ（BufferGeometry）を生成する。
 *
 * 軸方向：y = 0（先端側）〜 y = shaftLength（頭部付け根側）
 * threadCarvedRatio (0.0〜1.0) に応じて先端 y=0 から螺旋溝がリアルタイムに刻まれていく。
 */
export function createHelicalThreadGeometry(THREE, opts = {}) {
  const shaftRadius = opts.shaftRadius || 0.062;
  const shaftLength = opts.shaftLength || 0.36;
  const pitch = Math.max(0.016, opts.pitch || 0.028);
  const grooveDepth = Math.max(0.0, Math.min(shaftRadius * 0.42, opts.grooveDepth ?? 0.014));
  const carvedRatio = Math.max(0.0, Math.min(1.0, opts.carvedRatio ?? 1.0));
  const radialSegs = opts.radialSegs || 32;

  // ねじ切り有効長さ（首下にわずかな円筒シャンク部を残す本物のボルト構造）
  const maxThreadZone = shaftLength * 0.86;
  const carvedLength = maxThreadZone * carvedRatio;

  // 螺旋ストリップが軸全長を完全に覆うよう前後に余裕ターンを持たせてクランプする
  const totalTurns = Math.ceil(shaftLength / pitch) + 2;
  const totalSteps = totalTurns * radialSegs;

  // 1ピッチ内のねじ山断面プロファイル（谷→登りフランク→山頂フラット→下りフランク→谷）
  const profileOffsets = [
    { dp: 0.0, depthFactor: 1.0, vOff: 0.0 },
    { dp: 0.16, depthFactor: 1.0, vOff: 0.16 },
    { dp: 0.43, depthFactor: 0.0, vOff: 0.43 },
    { dp: 0.57, depthFactor: 0.0, vOff: 0.57 },
    { dp: 0.84, depthFactor: 1.0, vOff: 0.84 }
  ];
  const profCount = profileOffsets.length;

  const positions = [];
  const uvs = [];
  const indices = [];

  // 先端45度面取りテーパー関数 + 螺旋有効区間エンベロープ
  function evalRadiusAt(yRaw, depthFactor) {
    const y = Math.max(0, Math.min(shaftLength, yRaw));
    // 先端面取り（ボルト先端の食いつきテーパー）
    const tipChamferLen = Math.min(0.026, shaftLength * 0.12);
    let baseR = shaftRadius;
    if (y < tipChamferLen) {
      const t = y / tipChamferLen;
      baseR = shaftRadius * (0.68 + 0.32 * Math.sin(t * Math.PI * 0.5));
    }

    if (carvedLength <= 0.001 || grooveDepth <= 0.0002) {
      return { y, r: baseR };
    }

    // 先端側から carvedLength まで螺旋溝が入る滑らかな立ち上がり・抜けエンベロープ
    const leadIn = Math.min(1.0, Math.max(0.0, (y - 0.004) / (pitch * 0.55)));
    const runOut = Math.min(1.0, Math.max(0.0, (carvedLength - y) / (pitch * 0.65)));
    const env = leadIn * runOut;

    const r = Math.max(0.012, baseR - grooveDepth * depthFactor * env);
    return { y, r };
  }

  // 螺旋頂点グリッド生成：(step i, profile m)
  for (let i = 0; i <= totalSteps; i++) {
    const turnFrac = i / radialSegs - 1.0; // -1ターンから開始して下端も隙間なくカバー
    const phi = turnFrac * Math.PI * 2.0;
    const cosP = Math.cos(phi);
    const sinP = Math.sin(phi);

    for (let m = 0; m < profCount; m++) {
      const prof = profileOffsets[m];
      const yRaw = (turnFrac + prof.dp) * pitch;
      const { y, r } = evalRadiusAt(yRaw, prof.depthFactor);

      positions.push(cosP * r, y, sinP * r);
      uvs.push((i % radialSegs) / radialSegs, y / Math.max(0.1, shaftLength));
    }
  }

  // 螺旋方向のクアッド結合 + 隣接ターン境界（m=4 と 1ターン先の m=0）のシームレス結合
  for (let i = 0; i < totalSteps; i++) {
    const baseA = i * profCount;
    const baseB = (i + 1) * profCount;

    // 同一ターン内の断面プロファイル側面
    for (let m = 0; m < profCount - 1; m++) {
      const a = baseA + m;
      const b = baseB + m;
      const c = baseA + m + 1;
      const d = baseB + m + 1;
      indices.push(a, b, c, c, b, d);
    }

    // 隣接ターンとの谷底ステッチ（i の m=4 と i+radialSegs の m=0 を結ぶ）
    if (i + radialSegs < totalSteps) {
      const valleyCurrA = baseA + (profCount - 1);
      const valleyCurrB = baseB + (profCount - 1);
      const valleyNextA = (i + radialSegs) * profCount;
      const valleyNextB = (i + radialSegs + 1) * profCount;
      indices.push(valleyCurrA, valleyCurrB, valleyNextA, valleyNextA, valleyCurrB, valleyNextB);
    }
  }

  // 先端キャップ（y = 0）と首下端キャップ（y = shaftLength）を追加して閉じた立体にする
  const tipCapCenter = positions.length / 3;
  positions.push(0, 0, 0);
  uvs.push(0.5, 0.0);
  const tipR = shaftRadius * 0.68;
  const tipRingStart = positions.length / 3;
  for (let s = 0; s <= radialSegs; s++) {
    const th = (s / radialSegs) * Math.PI * 2;
    positions.push(Math.cos(th) * tipR, 0, Math.sin(th) * tipR);
    uvs.push(s / radialSegs, 0);
  }
  for (let s = 0; s < radialSegs; s++) {
    indices.push(tipCapCenter, tipRingStart + s, tipRingStart + s + 1);
  }

  const topCapCenter = positions.length / 3;
  positions.push(0, shaftLength, 0);
  uvs.push(0.5, 1.0);
  const topRingStart = positions.length / 3;
  for (let s = 0; s <= radialSegs; s++) {
    const th = (s / radialSegs) * Math.PI * 2;
    positions.push(Math.cos(th) * shaftRadius, shaftLength, Math.sin(th) * shaftRadius);
    uvs.push(s / radialSegs, 1.0);
  }
  for (let s = 0; s < radialSegs; s++) {
    indices.push(topCapCenter, topRingStart + s + 1, topRingStart + s);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * 第1段階：切断溝（Vノッチ）がリアルタイムに刻まれる丸棒回転体ジオメトリ（LatheGeometry）
 */
export function createNotchedRawBarGeometry(
  THREE,
  totalLength = 1.35,
  radius = 0.052,
  notchNormPos = 0.54,
  cutProgress = 0.0
) {
  const notchY = totalLength * (0.12 + notchNormPos * 0.78);
  const kerfHalfWidth = 0.012 + cutProgress * 0.014;
  const grooveR = Math.max(0.004, radius * (1.0 - cutProgress * 0.94));

  const pts = [];
  pts.push(new THREE.Vector2(0.0, 0.0));
  pts.push(new THREE.Vector2(radius * 0.78, 0.0));
  pts.push(new THREE.Vector2(radius, 0.012));

  if (cutProgress > 0.005) {
    const preY = Math.max(0.02, notchY - kerfHalfWidth);
    const postY = Math.min(totalLength - 0.02, notchY + kerfHalfWidth);
    pts.push(new THREE.Vector2(radius, preY));
    pts.push(new THREE.Vector2(grooveR, notchY));
    pts.push(new THREE.Vector2(radius, postY));
  }

  pts.push(new THREE.Vector2(radius, totalLength - 0.012));
  pts.push(new THREE.Vector2(radius * 0.78, totalLength));
  pts.push(new THREE.Vector2(0.0, totalLength));

  const geom = new THREE.LatheGeometry(pts, 40);
  // X軸方向に横たわる丸棒にする（左端 x=0 → 右端 x=totalLength）
  geom.rotateZ(-Math.PI * 0.5);
  geom.computeVertexNormals();
  return geom;
}

/**
 * ロンドンパターン鍛冶金床（アンビル）の滑らか立体ジオメトリ（面取り胴体＋円錐ホーン）
 */
export function createLondonAnvilGeometry(THREE) {
  // くびれた腰と広いテーブル面をもつ断面を押し出しベベル成形
  const s = new THREE.Shape();
  s.moveTo(-0.24, 0.0);
  s.lineTo(0.24, 0.0);
  s.lineTo(0.21, 0.07);
  s.lineTo(0.13, 0.14);
  s.lineTo(0.14, 0.24);
  s.lineTo(0.28, 0.29);
  s.lineTo(0.28, 0.36);
  s.lineTo(-0.22, 0.36);
  s.lineTo(-0.20, 0.28);
  s.lineTo(-0.13, 0.23);
  s.lineTo(-0.13, 0.14);
  s.lineTo(-0.21, 0.07);
  s.closePath();

  const body = new THREE.ExtrudeGeometry(s, {
    depth: 0.18,
    bevelEnabled: true,
    bevelThickness: 0.016,
    bevelSize: 0.014,
    bevelSegments: 3
  });
  body.translate(0, 0, -0.09);

  // 左側へ伸びる滑らかな円錐ホーン（角）
  const hornPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.014, 0.02),
    new THREE.Vector2(0.048, 0.12),
    new THREE.Vector2(0.078, 0.24),
    new THREE.Vector2(0.0, 0.25)
  ];
  const horn = new THREE.LatheGeometry(hornPts, 32);
  horn.rotateZ(Math.PI * 0.47);
  horn.translate(-0.42, 0.30, 0);

  return mergeGeometries(THREE, [body, horn]);
}

/**
 * 鍛冶ハンマーヘッド（面取り八角断面＋くびれネック回転体）と曲線オーク柄
 */
export function createHammerPartsGeometry(THREE) {
  const headPts = [
    new THREE.Vector2(0.0, -0.10),
    new THREE.Vector2(0.036, -0.095),
    new THREE.Vector2(0.044, -0.08),
    new THREE.Vector2(0.044, -0.035),
    new THREE.Vector2(0.034, -0.018),
    new THREE.Vector2(0.042, 0.0),
    new THREE.Vector2(0.034, 0.022),
    new THREE.Vector2(0.042, 0.048),
    new THREE.Vector2(0.022, 0.098),
    new THREE.Vector2(0.0, 0.102)
  ];
  const headGeom = new THREE.LatheGeometry(headPts, 16);
  headGeom.rotateX(Math.PI * 0.5);

  const handlePts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.022, 0.015),
    new THREE.Vector2(0.024, 0.09),
    new THREE.Vector2(0.018, 0.24),
    new THREE.Vector2(0.021, 0.38),
    new THREE.Vector2(0.016, 0.44),
    new THREE.Vector2(0.0, 0.45)
  ];
  const handleGeom = new THREE.LatheGeometry(handlePts, 24);
  handleGeom.rotateZ(Math.PI * 0.5);

  return { headGeom, handleGeom };
}

/**
 * 真鍮の旋削切粉受け皿（フランジ縁付き回転体 LatheGeometry）
 */
export function createBrassChipTrayGeometry(THREE) {
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.30, 0.0),
    new THREE.Vector2(0.34, 0.02),
    new THREE.Vector2(0.37, 0.085),
    new THREE.Vector2(0.40, 0.095),
    new THREE.Vector2(0.40, 0.105),
    new THREE.Vector2(0.36, 0.095),
    new THREE.Vector2(0.325, 0.032),
    new THREE.Vector2(0.28, 0.016),
    new THREE.Vector2(0.0, 0.016)
  ];
  const geom = new THREE.LatheGeometry(pts, 44);
  geom.scale(1.35, 1.0, 0.92);
  geom.computeVertexNormals();
  return geom;
}

/**
 * 無機質・硬質な金属旋削コイル切粉（フラット断面スパイラルリボン実メッシュ）
 * 有機的な丸チューブではなく、鋭いエッジを持つ薄い金属板リボンを螺旋カールさせる
 */
export function createMetalRibbonCoilGeometry(THREE) {
  const steps = 26;
  const turns = 1.85;
  const ribbonWidth = 0.014;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const ang = t * turns * Math.PI * 2.0;
    const r = 0.012 + t * 0.010;
    const zBase = (t - 0.5) * 0.042;
    const x = Math.cos(ang) * r;
    const y = Math.sin(ang) * r;

    positions.push(x, y, zBase - ribbonWidth * 0.5);
    positions.push(x * 1.08, y * 1.08, zBase + ribbonWidth * 0.5);
    uvs.push(t, 0);
    uvs.push(t, 1);
  }

  for (let i = 0; i < steps; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, c, b, b, c, d);
    // 裏面も描画されるよう逆向き面を追加
    indices.push(a, b, c, c, d, b);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * 焼き入れ冷却水桶の樽形状（LatheGeometry）
 */
export function createWoodenBarrelGeometry(THREE) {
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.29, 0.0),
    new THREE.Vector2(0.34, 0.22),
    new THREE.Vector2(0.35, 0.45),
    new THREE.Vector2(0.32, 0.68),
    new THREE.Vector2(0.295, 0.68),
    new THREE.Vector2(0.315, 0.45),
    new THREE.Vector2(0.27, 0.08),
    new THREE.Vector2(0.0, 0.08)
  ];
  const geom = new THREE.LatheGeometry(pts, 36);
  geom.computeVertexNormals();
  return geom;
}
