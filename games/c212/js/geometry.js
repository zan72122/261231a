/**
 * js/geometry.js
 * 高精細3D鍛冶・旋削・建築小道具ジオメトリ生成モジュール（Three.js r128完全準拠）
 * - 素の円柱・直方体・球・正多面体・Torusベタ並びを完全根絶
 * - 黒皮[luma<0.52] vs 白銀切削面[luma>0.88]の頂点カラー分離（onBeforeCompile ラフネス分離と完全連動）
 * - 床貫通タガ締めオーク丸太切り株、一体ロフトシルエットのロンドンアンビル、螺合六角ナット、真鍮ノギス、
 *   28山鋸歯ブレード＆挽物柄、3種非対称スラグ/コークス塊、ねじり破断シャフト、4ゾーン立体工房道具群
 */

function clampVal(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerpVal(a, b, t) {
  return a + (b - a) * t;
}

/**
 * 複数のBufferGeometryを単一BufferGeometryに結合（color属性がある場合も完全保持）
 */
export function mergeGeometries(THREE, geometries) {
  const valid = geometries.filter(Boolean);
  const nonIndexed = valid.map((g) => (g.index ? g.toNonIndexed() : g));
  let totalVerts = 0;
  let hasAnyColor = false;
  for (const g of nonIndexed) {
    totalVerts += g.attributes.position.count;
    if (g.attributes.color) hasAnyColor = true;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = hasAnyColor ? new Float32Array(totalVerts * 3) : null;

  let offset3 = 0;
  let offset2 = 0;
  for (const g of nonIndexed) {
    const count = g.attributes.position.count;
    positions.set(g.attributes.position.array, offset3);

    if (!g.attributes.normal) g.computeVertexNormals();
    normals.set(g.attributes.normal.array, offset3);

    if (g.attributes.uv) {
      uvs.set(g.attributes.uv.array, offset2);
    }

    if (colors) {
      if (g.attributes.color) {
        colors.set(g.attributes.color.array, offset3);
      } else {
        colors.fill(1.0, offset3, offset3 + count * 3);
      }
    }

    offset3 += count * 3;
    offset2 += count * 2;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  if (colors) {
    merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  return merged;
}

/**
 * 法線基準ワールドスケール直交Box UV投影
 */
export function applyNormalWorldBoxUV(THREE, geom, uvScale = 1.0, uvOffsetU = 0.0, uvOffsetV = 0.0) {
  if (!geom.attributes.normal) {
    geom.computeVertexNormals();
  }
  const pos = geom.attributes.position;
  const norm = geom.attributes.normal;
  let uv = geom.attributes.uv;
  if (!uv || uv.count !== pos.count) {
    uv = new THREE.Float32BufferAttribute(new Float32Array(pos.count * 2), 2);
    geom.setAttribute('uv', uv);
  }

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ax = Math.abs(norm.getX(i));
    const ay = Math.abs(norm.getY(i));
    const az = Math.abs(norm.getZ(i));

    let u, v;
    if (ay >= ax && ay >= az) {
      u = x * uvScale + uvOffsetU;
      v = z * uvScale + uvOffsetV;
    } else if (az >= ax) {
      u = x * uvScale + uvOffsetU;
      v = y * uvScale + uvOffsetV;
    } else {
      u = z * uvScale + uvOffsetU;
      v = y * uvScale + uvOffsetV;
    }
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
  return geom;
}

/**
 * 面取り付きボックス形状（法線基準ワールドスケールBox UV対応）
 */
export function createBeveledBoxGeometry(
  THREE,
  width,
  height,
  depth,
  bevel = 0.015,
  bevelSegs = 3,
  uvScale = 1.0,
  uvOffsetU = 0.0,
  uvOffsetV = 0.0
) {
  const b = Math.min(bevel, width * 0.22, height * 0.22, depth * 0.22);
  const w = Math.max(0.003, width - b * 2);
  const h = Math.max(0.003, height - b * 2);
  const d = Math.max(0.003, depth - b * 2);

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
  geom.computeVertexNormals();
  applyNormalWorldBoxUV(THREE, geom, uvScale, uvOffsetU, uvOffsetV);
  return geom;
}

/**
 * 大域汚し頂点カラー用の分割面取りボックス生成関数
 */
export function createSubdividedBoxGeometry(
  THREE,
  width,
  height,
  depth,
  segsX = 12,
  segsY = 12,
  segsZ = 2,
  uvScale = 1.0,
  colorFn = null,
  uvOffsetU = 0.0,
  uvOffsetV = 0.0
) {
  const geom = new THREE.BoxGeometry(width, height, depth, segsX, segsY, segsZ);
  const pos = geom.attributes.position;

  const r = Math.min(0.011, width * 0.14, height * 0.14, depth * 0.14);
  const cx = Math.max(0, width * 0.5 - r);
  const cy = Math.max(0, height * 0.5 - r);
  const cz = Math.max(0, depth * 0.5 - r);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const qx = clampVal(x, -cx, cx);
    const qy = clampVal(y, -cy, cy);
    const qz = clampVal(z, -cz, cz);
    const dx = x - qx;
    const dy = y - qy;
    const dz = z - qz;
    const len = Math.hypot(dx, dy, dz);
    if (len > 1e-6) {
      const s = r / len;
      pos.setXYZ(i, qx + dx * s, qy + dy * s, qz + dz * s);
    }
  }

  geom.computeVertexNormals();
  applyNormalWorldBoxUV(THREE, geom, uvScale, uvOffsetU, uvOffsetV);

  const norm = geom.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = norm.getX(i);
    const ny = norm.getY(i);
    const nz = norm.getZ(i);
    if (colorFn) {
      const rgb = colorFn(x, y, z, nx, ny, nz);
      colors[i * 3] = rgb[0];
      colors[i * 3 + 1] = rgb[1];
      colors[i * 3 + 2] = rgb[2];
    } else {
      colors[i * 3] = 1.0;
      colors[i * 3 + 1] = 1.0;
      colors[i * 3 + 2] = 1.0;
    }
  }
  geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geom;
}

/**
 * 上部テーパー煙突胸壁用 台形プリズムジオメトリ（チムニーブレスト上部の絞り込み用）
 */
export function createTaperedChimneyFlueGeometry(
  THREE,
  botW,
  topW,
  height,
  botDepth,
  topDepth,
  uvScale = 0.45,
  colorFn = null,
  uvOffsetU = 0.0,
  uvOffsetV = 0.0
) {
  const geom = new THREE.BoxGeometry(1.0, height, 1.0, 14, 16, 4);
  const pos = geom.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const nx = pos.getX(i); // -0.5 .. 0.5
    const y = pos.getY(i); // -height/2 .. +height/2
    const nz = pos.getZ(i); // -0.5 .. 0.5
    const t = clampVal((y + height * 0.5) / Math.max(0.01, height), 0.0, 1.0);
    const w = lerpVal(botW, topW, t);
    const d = lerpVal(botDepth, topDepth, t);
    // 背面(nz = -0.5)は壁面に密着固定し、前面(nz = +0.5)が上へ向かってテーパー後退する
    const zBack = -botDepth * 0.5;
    const z = zBack + (nz + 0.5) * d;
    pos.setXYZ(i, nx * w, y, z);
  }
  geom.computeVertexNormals();
  applyNormalWorldBoxUV(THREE, geom, uvScale, uvOffsetU, uvOffsetV);

  if (colorFn) {
    const norm = geom.attributes.normal;
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const rgb = colorFn(
        pos.getX(i),
        pos.getY(i),
        pos.getZ(i),
        norm.getX(i),
        norm.getY(i),
        norm.getZ(i)
      );
      colors[i * 3] = rgb[0];
      colors[i * 3 + 1] = rgb[1];
      colors[i * 3 + 2] = rgb[2];
    }
    geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  }
  return geom;
}

/**
 * 本物の面取り鍛造六角ボルト頭部（60分割×10段リング＋首下Rフィレット＋天面皿状ディンプル）
 * 黒皮鍛造平面 [luma ~ 0.43 -> roughness 0.58] と 30度円錐チャンファー・六角稜線 [luma > 0.90 -> 鏡面白銀] を分離
 */
export function createChamferedHexHeadGeometry(
  THREE,
  headRadius = 0.09,
  headHeight = 0.06,
  hexCrispness = 1.0
) {
  const radialSegs = 60;
  const rings = [
    { t: 0.00, flange: 0.80, coneScale: 0.80, edgeBoost: 0.06 },
    { t: 0.05, flange: 0.90, coneScale: 0.91, edgeBoost: 0.14 },
    { t: 0.11, flange: 0.97, coneScale: 0.99, edgeBoost: 0.44 },
    { t: 0.17, flange: 1.00, coneScale: 1.06, edgeBoost: 0.58 },
    { t: 0.45, flange: 1.00, coneScale: 1.13, edgeBoost: 0.18 },
    { t: 0.74, flange: 1.00, coneScale: 1.09, edgeBoost: 0.82 },
    { t: 0.85, flange: 1.00, coneScale: 0.96, edgeBoost: 1.00 },
    { t: 0.94, flange: 1.00, coneScale: 0.81, edgeBoost: 0.96 },
    { t: 1.00, flange: 0.88, coneScale: 0.62, edgeBoost: 0.68 },
    { t: 0.991, flange: 0.44, coneScale: 0.34, edgeBoost: 0.05 }
  ];

  const verts = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  const sector = Math.PI / 3;
  const halfSector = Math.PI / 6;

  for (let rIdx = 0; rIdx < rings.length; rIdx++) {
    const ring = rings[rIdx];
    const y = ring.t * headHeight;

    for (let s = 0; s <= radialSegs; s++) {
      const u = s / radialSegs;
      const theta = u * Math.PI * 2;

      const localAngle = ((theta % sector) + sector) % sector - halfSector;
      const cornerRatio = Math.abs(localAngle) / halfSector;
      const rawHex = headRadius / Math.cos(localAngle);
      const cornerSoftHex = headRadius * 1.144 - (headRadius * 1.1547 - rawHex) * 0.96;
      const blendedPolyR = headRadius * (1.0 - hexCrispness) + cornerSoftHex * hexCrispness;

      const coneLimit = headRadius * ring.coneScale;
      const finalR =
        rIdx <= 2 || rIdx === 9
          ? headRadius * ring.flange
          : Math.min(blendedPolyR * ring.flange, coneLimit);

      verts.push(Math.cos(theta) * finalR, y, Math.sin(theta) * finalR);
      uvs.push(u * 2.0, Math.min(1.0, ring.t));

      // 鍛造黒皮平面 [0.38, 0.44, 0.52] (luma 0.43) vs 30度面取り＆六角稜線 [0.95, 0.98, 1.00] (luma 0.97)
      const rawHi = ring.edgeBoost * 0.72 + Math.pow(cornerRatio, 2.0) * 0.56;
      const highlight = clampVal(rawHi * (0.18 + 0.82 * hexCrispness), 0.0, 1.0);
      colors.push(
        lerpVal(0.38, 0.96, highlight),
        lerpVal(0.44, 0.98, highlight),
        lerpVal(0.52, 1.00, highlight)
      );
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

  const bottomCenterIdx = verts.length / 3;
  verts.push(0, 0, 0);
  uvs.push(0.5, 0.0);
  colors.push(0.40, 0.45, 0.53);
  for (let s = 0; s < radialSegs; s++) {
    indices.push(bottomCenterIdx, s, s + 1);
  }

  const topRingStart = (rings.length - 1) * stride;
  const topCenterIdx = verts.length / 3;
  verts.push(0, headHeight * 0.985, 0);
  uvs.push(0.5, 1.0);
  colors.push(0.37, 0.43, 0.50);
  for (let s = 0; s < radialSegs; s++) {
    indices.push(topCenterIdx, topRingStart + s + 1, topRingStart + s);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();

  // 6面のスパナ掛け垂直フラット面（rIdx 3..5）の法線を各セクタ平面法線へブレンドし、鍛造・面取り六角頭の平面性を鮮明化
  if (hexCrispness > 0.05) {
    const nAttr = geom.attributes.normal;
    for (let rIdx = 3; rIdx <= 5; rIdx++) {
      const ringWeight = rIdx === 4 ? 0.94 : 0.72;
      for (let s = 0; s <= radialSegs; s++) {
        const theta = (s / radialSegs) * Math.PI * 2;
        const sectorIdx = Math.floor(((theta % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) / sector);
        const faceCenterTheta = sectorIdx * sector + halfSector;
        const localAngle = ((theta % sector) + sector) % sector - halfSector;
        const cornerRatio = Math.abs(localAngle) / halfSector;
        const edgeRound = cornerRatio > 0.86 ? (cornerRatio - 0.86) / 0.14 : 0.0;
        const flatBlend = hexCrispness * ringWeight * (1.0 - edgeRound * 0.82);

        const idx = rIdx * stride + s;
        const fx = Math.cos(faceCenterTheta);
        const fz = Math.sin(faceCenterTheta);
        const nx = lerpVal(nAttr.getX(idx), fx, flatBlend);
        const ny = lerpVal(nAttr.getY(idx), 0.0, flatBlend * 0.92);
        const nz = lerpVal(nAttr.getZ(idx), fz, flatBlend);
        const invL = 1.0 / Math.max(1e-6, Math.hypot(nx, ny, nz));
        nAttr.setXYZ(idx, nx * invL, ny * invL, nz * invL);
      }
    }
    nAttr.needsUpdate = true;
  }
  return geom;
}

/**
 * 螺旋（ヘリカル）ねじ山の真の3D実メッシュ生成（7点断面プロファイル）
 * 未切削シャンク黒皮 [0.38, 0.44, 0.52] (roughness 0.58) vs 切削ねじ山フランク・谷底 [0.96, 0.98, 1.0] (roughness 0.10..0.20)
 */
export function createHelicalThreadGeometry(THREE, opts = {}) {
  const shaftRadius = opts.shaftRadius || 0.062;
  const shaftLength = opts.shaftLength || 0.36;
  const pitch = Math.max(0.016, opts.pitch || 0.028);
  const grooveDepth = Math.max(0.0, Math.min(shaftRadius * 0.42, opts.grooveDepth ?? 0.014));
  const carvedRatio = Math.max(0.0, Math.min(1.0, opts.carvedRatio ?? 1.0));
  const radialSegs = opts.radialSegs || 48;

  const maxThreadZone = shaftLength * 0.86;
  const carvedLength = maxThreadZone * carvedRatio;

  const totalTurns = Math.ceil(shaftLength / pitch) + 2;
  const totalSteps = totalTurns * radialSegs;

  const profileOffsets = [
    { dp: 0.00, depthFactor: 1.00 },
    { dp: 0.10, depthFactor: 0.96 },
    { dp: 0.18, depthFactor: 0.82 },
    { dp: 0.42, depthFactor: 0.00 },
    { dp: 0.58, depthFactor: 0.00 },
    { dp: 0.82, depthFactor: 0.82 },
    { dp: 0.90, depthFactor: 0.96 }
  ];
  const profCount = profileOffsets.length;

  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  function evalRadiusAt(yRaw, depthFactor) {
    const y = Math.max(0, Math.min(shaftLength, yRaw));
    const tipChamferLen = Math.min(0.032, shaftLength * 0.12);
    let baseR = shaftRadius;
    let tipHighlight = 0.0;
    if (y < tipChamferLen) {
      const t = y / tipChamferLen;
      baseR = shaftRadius * (0.68 + 0.32 * Math.sin(t * Math.PI * 0.5));
      tipHighlight = (1.0 - t) * 0.92;
    }

    if (carvedLength <= 0.001 || grooveDepth <= 0.0002) {
      return { y, r: baseR, env: 0.0, tipHighlight: tipHighlight * 0.45 };
    }

    const leadIn = Math.min(1.0, Math.max(0.0, (y - 0.004) / (pitch * 0.55)));
    const runOut = Math.min(1.0, Math.max(0.0, (carvedLength - y) / (pitch * 0.65)));
    const env = leadIn * runOut;
    const r = Math.max(0.012, baseR - grooveDepth * depthFactor * env);
    return { y, r, env, tipHighlight };
  }

  for (let i = 0; i <= totalSteps; i++) {
    const turnFrac = i / radialSegs - 1.0;
    const phi = turnFrac * Math.PI * 2.0;
    const cosP = Math.cos(phi);
    const sinP = Math.sin(phi);

    for (let m = 0; m < profCount; m++) {
      const prof = profileOffsets[m];
      const yRaw = (turnFrac + prof.dp) * pitch;
      const { y, r, env, tipHighlight } = evalRadiusAt(yRaw, prof.depthFactor);

      positions.push(cosP * r, y, sinP * r);
      uvs.push((i % radialSegs) / radialSegs, y / Math.max(0.1, shaftLength));

      // 切削済みのねじ山ゾーンは山頂も旋削バイトで一皮剥けた銀肌、未切削根元シャンクは青黒い鍛造黒皮のまま残る
      const cutFlank = env * prof.depthFactor;
      const crestTurned = env > 0.25 ? env * 0.78 : 0.0;
      const silver =
        cutFlank > 0.03
          ? clampVal(0.84 + cutFlank * 0.85, 0.84, 1.0)
          : Math.max(tipHighlight, crestTurned);

      colors.push(
        lerpVal(0.38, 0.97, silver),
        lerpVal(0.44, 0.99, silver),
        lerpVal(0.52, 1.00, silver)
      );
    }
  }

  for (let i = 0; i < totalSteps; i++) {
    const baseA = i * profCount;
    const baseB = (i + 1) * profCount;

    for (let m = 0; m < profCount - 1; m++) {
      const a = baseA + m;
      const b = baseB + m;
      const c = baseA + m + 1;
      const d = baseB + m + 1;
      indices.push(a, b, c, c, b, d);
    }

    if (i + radialSegs < totalSteps) {
      const valleyCurrA = baseA + (profCount - 1);
      const valleyCurrB = baseB + (profCount - 1);
      const valleyNextA = (i + radialSegs) * profCount;
      const valleyNextB = (i + radialSegs + 1) * profCount;
      indices.push(valleyCurrA, valleyCurrB, valleyNextA, valleyNextA, valleyCurrB, valleyNextB);
    }
  }

  // 先端キャップ（切断・面取り新生面なので白銀寄り）
  const capSilver = carvedRatio > 0.05 ? 0.94 : 0.82;
  const tipCapCenter = positions.length / 3;
  positions.push(0, 0, 0);
  uvs.push(0.5, 0.0);
  colors.push(capSilver, capSilver * 1.01, Math.min(1.0, capSilver * 1.04));
  const tipR = shaftRadius * 0.68;
  const tipRingStart = positions.length / 3;
  for (let s = 0; s <= radialSegs; s++) {
    const th = (s / radialSegs) * Math.PI * 2;
    positions.push(Math.cos(th) * tipR, 0, Math.sin(th) * tipR);
    uvs.push(s / radialSegs, 0);
    colors.push(capSilver, capSilver * 1.01, Math.min(1.0, capSilver * 1.04));
  }
  for (let s = 0; s < radialSegs; s++) {
    indices.push(tipCapCenter, tipRingStart + s, tipRingStart + s + 1);
  }

  // 首下端キャップ
  const topCapCenter = positions.length / 3;
  positions.push(0, shaftLength, 0);
  uvs.push(0.5, 1.0);
  colors.push(0.38, 0.44, 0.52);
  const topRingStart = positions.length / 3;
  for (let s = 0; s <= radialSegs; s++) {
    const th = (s / radialSegs) * Math.PI * 2;
    positions.push(Math.cos(th) * shaftRadius, shaftLength, Math.sin(th) * shaftRadius);
    uvs.push(s / radialSegs, 1.0);
    colors.push(0.38, 0.44, 0.52);
  }
  for (let s = 0; s < radialSegs; s++) {
    indices.push(topCapCenter, topRingStart + s + 1, topRingStart + s);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * 【新設】両面30度円錐チャンファー付き＆螺旋内ねじ山5ターン貫通ボアを備えた完全閉立体六角ナット
 */
export function createThreadedHexNutGeometry(
  THREE,
  outerR = 0.146,
  height = 0.066,
  boreR = 0.074,
  turns = 5
) {
  const radialSegs = 60;
  const sector = Math.PI / 3;
  const halfSector = Math.PI / 6;

  // 外周7段リング（下端30度円錐面取り → 六角胴 → 上端30度円錐面取り）
  const outerRings = [
    { t: 0.00, coneScale: 0.86, edgeHi: 0.94 },
    { t: 0.08, coneScale: 0.98, edgeHi: 0.98 },
    { t: 0.18, coneScale: 1.09, edgeHi: 0.78 },
    { t: 0.50, coneScale: 1.14, edgeHi: 0.20 },
    { t: 0.82, coneScale: 1.09, edgeHi: 0.78 },
    { t: 0.92, coneScale: 0.98, edgeHi: 0.98 },
    { t: 1.00, coneScale: 0.86, edgeHi: 0.94 }
  ];

  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];
  const stride = radialSegs + 1;

  for (let rIdx = 0; rIdx < outerRings.length; rIdx++) {
    const rg = outerRings[rIdx];
    const y = rg.t * height;
    for (let s = 0; s <= radialSegs; s++) {
      const u = s / radialSegs;
      const theta = u * Math.PI * 2.0;
      const localAng = ((theta % sector) + sector) % sector - halfSector;
      const cornerRatio = Math.abs(localAng) / halfSector;
      const rawHex = outerR / Math.cos(localAng);
      const softHex = outerR * 1.145 - (outerR * 1.1547 - rawHex) * 0.96;
      const r = Math.min(softHex, outerR * rg.coneScale);

      positions.push(Math.cos(theta) * r, y, Math.sin(theta) * r);
      uvs.push(u * 2.0, rg.t);

      const hi = clampVal(rg.edgeHi * 0.74 + Math.pow(cornerRatio, 2.0) * 0.52, 0.0, 1.0);
      colors.push(
        lerpVal(0.40, 0.96, hi),
        lerpVal(0.46, 0.98, hi),
        lerpVal(0.54, 1.00, hi)
      );
    }
  }

  for (let rIdx = 0; rIdx < outerRings.length - 1; rIdx++) {
    for (let s = 0; s < radialSegs; s++) {
      const a = rIdx * stride + s;
      const b = a + 1;
      const c = (rIdx + 1) * stride + s;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  // 内周ボア：螺旋内ねじ山（turns ターン × 1ターン5段 = 25段）
  const boreRows = Math.max(12, Math.round(turns * 5));
  const threadDepth = Math.min(0.018, (outerR - boreR) * 0.28);
  const boreBaseIdx = positions.length / 3;

  for (let br = 0; br <= boreRows; br++) {
    const t = br / boreRows;
    const y = t * height;
    const chamferEnv = Math.min(1.0, Math.min(t, 1.0 - t) / 0.12);
    for (let s = 0; s <= radialSegs; s++) {
      const u = s / radialSegs;
      const theta = u * Math.PI * 2.0;
      // 螺旋位相：theta + t * turns * 2π で真のヘリカル雌ねじ溝を形成
      const helixWave = 0.5 + 0.5 * Math.sin(theta + t * turns * Math.PI * 2.0);
      const sharpV = Math.pow(helixWave, 0.75);
      const rBore =
        boreR +
        threadDepth * sharpV * chamferEnv +
        (1.0 - chamferEnv) * threadDepth * 0.95;

      positions.push(Math.cos(theta) * rBore, y, Math.sin(theta) * rBore);
      uvs.push(u * 1.5, t);
      // 切削済みの雌ねじ内面は高輝度白銀
      const vBright = 0.88 + sharpV * 0.12;
      colors.push(vBright * 0.97, vBright * 0.99, vBright);
    }
  }

  // 内周ボアのインデックス（中心軸向き＝内向き法線）
  for (let br = 0; br < boreRows; br++) {
    for (let s = 0; s < radialSegs; s++) {
      const a = boreBaseIdx + br * stride + s;
      const b = a + 1;
      const c = boreBaseIdx + (br + 1) * stride + s;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  // 下端環状座面キャップ (y = 0: outer ring 0 と bore ring 0 を結合、-Y法線)
  for (let s = 0; s < radialSegs; s++) {
    const o0 = s;
    const o1 = s + 1;
    const i0 = boreBaseIdx + s;
    const i1 = boreBaseIdx + s + 1;
    indices.push(o0, o1, i0, o1, i1, i0);
  }

  // 上端環状座面キャップ (y = height: outer top ring と bore top ring を結合、+Y法線)
  const outerTopOff = (outerRings.length - 1) * stride;
  const boreTopOff = boreBaseIdx + boreRows * stride;
  for (let s = 0; s < radialSegs; s++) {
    const o0 = outerTopOff + s;
    const o1 = o0 + 1;
    const i0 = boreTopOff + s;
    const i1 = i0 + 1;
    indices.push(o0, i0, o1, o1, i0, i1);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  {
    const nAttr = geom.attributes.normal;
    for (let rIdx = 2; rIdx <= 4; rIdx++) {
      const ringWeight = rIdx === 3 ? 0.95 : 0.74;
      for (let s = 0; s <= radialSegs; s++) {
        const theta = (s / radialSegs) * Math.PI * 2.0;
        const sectorIdx = Math.floor(((theta % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) / sector);
        const faceCenterTheta = sectorIdx * sector + halfSector;
        const localAng = ((theta % sector) + sector) % sector - halfSector;
        const cornerRatio = Math.abs(localAng) / halfSector;
        const edgeRound = cornerRatio > 0.86 ? (cornerRatio - 0.86) / 0.14 : 0.0;
        const flatBlend = ringWeight * (1.0 - edgeRound * 0.82);

        const idx = rIdx * stride + s;
        const fx = Math.cos(faceCenterTheta);
        const fz = Math.sin(faceCenterTheta);
        const nx = lerpVal(nAttr.getX(idx), fx, flatBlend);
        const ny = lerpVal(nAttr.getY(idx), 0.0, flatBlend * 0.92);
        const nz = lerpVal(nAttr.getZ(idx), fz, flatBlend);
        const invL = 1.0 / Math.max(1e-6, Math.hypot(nx, ny, nz));
        nAttr.setXYZ(idx, nx * invL, ny * invL, nz * invL);
      }
    }
    nAttr.needsUpdate = true;
  }
  return geom;
}

/**
 * 【新設】真鍮製バーニアノギス（全長0.31m：本尺ビーム＋目盛りバンプ＋外測定ジョウ＋内測定クチバシ＋スライドバーニア枠＋固定ローレット摘み）
 * XZ平面に寝かせた一体メッシュ（ローカルX: -0.155 .. +0.155, Y: 0 .. 0.018）
 */
export function createVernierCaliperGeometry(THREE) {
  const parts = [];

  // 1. 本尺メインビーム（長さ0.31m × 幅0.018m × 厚さ0.0042m）
  const mainBeam = createBeveledBoxGeometry(THREE, 0.31, 0.0042, 0.018, 0.0008, 1, 4.0);
  mainBeam.translate(0.0, 0.0032, -0.010);
  parts.push(mainBeam);

  // デプスバー（後端から僅かに覗く深さ測定ロッド）
  const depthRod = createBeveledBoxGeometry(THREE, 0.042, 0.0020, 0.004, 0.0004, 1, 4.0);
  depthRod.translate(0.162, 0.0030, -0.010);
  parts.push(depthRod);

  // 本尺上面の目盛り刻みリブ（26本）
  for (let i = 0; i < 26; i++) {
    const isMajor = i % 5 === 0;
    const tickLen = isMajor ? 0.0075 : 0.0045;
    const tick = new THREE.BoxGeometry(0.0012, 0.0009, tickLen);
    tick.translate(-0.115 + i * 0.0095, 0.0056, -0.003 - tickLen * 0.5);
    parts.push(tick);
  }

  // 2. 固定側 外測定ジョウ（左端 X = -0.146、手前 +Z へ伸び先細るナイフエッジ顎）＋ 内測定クチバシ（奥 -Z へ伸びる小顎）
  {
    const fj = new THREE.Shape();
    fj.moveTo(-0.155, -0.019);
    fj.lineTo(-0.134, -0.019);
    fj.lineTo(-0.134, 0.036);
    fj.lineTo(-0.145, 0.066);
    fj.lineTo(-0.149, 0.066);
    fj.lineTo(-0.155, 0.024);
    fj.closePath();

    // 内測定上クチバシ
    const fb = new THREE.Shape();
    fb.moveTo(-0.149, -0.018);
    fb.lineTo(-0.137, -0.018);
    fb.lineTo(-0.146, -0.046);
    fb.lineTo(-0.149, -0.046);
    fb.closePath();

    for (const sh of [fj, fb]) {
      const g = new THREE.ExtrudeGeometry(sh, {
        depth: 0.0036,
        bevelEnabled: true,
        bevelThickness: 0.0006,
        bevelSize: 0.0006,
        bevelSegments: 1
      });
      g.rotateX(Math.PI * 0.5);
      g.translate(0, 0.0050, 0);
      parts.push(g);
    }
  }

  // 3. スライドバーニア枠＋可動ジョウ（開口幅 ~ 0.092m でマスターボルト寸法に合わせた位置 X = -0.042）
  const slideX = -0.042;
  {
    const sliderTop = createBeveledBoxGeometry(THREE, 0.064, 0.0068, 0.025, 0.001, 2, 4.0);
    sliderTop.translate(slideX + 0.018, 0.0042, -0.010);
    parts.push(sliderTop);

    // バーニア傾斜読み取り窓エッジ
    const vernierLip = createBeveledBoxGeometry(THREE, 0.048, 0.0022, 0.006, 0.0005, 1, 4.0);
    vernierLip.rotateX(0.35);
    vernierLip.translate(slideX + 0.020, 0.0072, -0.001);
    parts.push(vernierLip);

    const mj = new THREE.Shape();
    mj.moveTo(slideX, -0.019);
    mj.lineTo(slideX + 0.022, -0.019);
    mj.lineTo(slideX + 0.022, 0.024);
    mj.lineTo(slideX + 0.005, 0.066);
    mj.lineTo(slideX, 0.066);
    mj.closePath();

    const mb = new THREE.Shape();
    mb.moveTo(slideX, -0.018);
    mb.lineTo(slideX + 0.013, -0.018);
    mb.lineTo(slideX + 0.003, -0.046);
    mb.lineTo(slideX, -0.046);
    mb.closePath();

    for (const sh of [mj, mb]) {
      const g = new THREE.ExtrudeGeometry(sh, {
        depth: 0.0036,
        bevelEnabled: true,
        bevelThickness: 0.0006,
        bevelSize: 0.0006,
        bevelSegments: 1
      });
      g.rotateX(Math.PI * 0.5);
      g.translate(0, 0.0050, 0);
      parts.push(g);
    }

    // 親指送りローラー＆上部ロック用ローレット摘みネジ
    const thumbRollerPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.0065, 0.0),
      new THREE.Vector2(0.0072, 0.002),
      new THREE.Vector2(0.0072, 0.005),
      new THREE.Vector2(0.0, 0.005)
    ];
    const roller = new THREE.LatheGeometry(thumbRollerPts, 18);
    roller.translate(slideX + 0.042, 0.0018, 0.004);
    parts.push(roller);

    const lockScrewPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.0032, 0.0),
      new THREE.Vector2(0.0032, 0.006),
      new THREE.Vector2(0.0062, 0.007),
      new THREE.Vector2(0.0062, 0.012),
      new THREE.Vector2(0.0, 0.0125)
    ];
    const lockScrew = new THREE.LatheGeometry(lockScrewPts, 18);
    lockScrew.rotateX(-Math.PI * 0.5);
    lockScrew.translate(slideX + 0.022, 0.0055, -0.022);
    parts.push(lockScrew);
  }

  const merged = mergeGeometries(THREE, parts);
  merged.computeVertexNormals();
  return merged;
}

/**
 * 【新設】砂型鋳鉄製の六角穴スウェージダイスブロック（0.19m × 0.062m × 0.13m、上面に六角凹み型穴2個＋側面半丸溝）
 */
export function createSwageBlockGeometry(THREE) {
  const hw = 0.095 - 0.005;
  const hd = 0.065 - 0.005;
  const s = new THREE.Shape();
  // 前後側面に半円形スウェージ鍛造溝を切り欠いた本格輪郭
  s.moveTo(-hw, -hd);
  s.lineTo(-0.032, -hd);
  s.absarc(-0.016, -hd, 0.016, Math.PI, 0, true);
  s.lineTo(0.022, -hd);
  s.absarc(0.042, -hd, 0.020, Math.PI, 0, true);
  s.lineTo(hw, -hd);
  s.lineTo(hw, hd);
  s.lineTo(0.056, hd);
  s.absarc(0.038, hd, 0.018, 0, Math.PI, true);
  s.lineTo(-0.018, hd);
  s.absarc(-0.038, hd, 0.020, 0, Math.PI, true);
  s.lineTo(-hw, hd);
  s.closePath();

  // 上面を貫く2種類の六角ボルト頭据え込みダイス穴
  const hexCenters = [
    { cx: -0.044, cz: 0.002, r: 0.028 },
    { cx: 0.042, cz: -0.002, r: 0.022 }
  ];
  for (const hc of hexCenters) {
    const hp = new THREE.Path();
    for (let k = 0; k < 6; k++) {
      const ang = (k / 6) * Math.PI * 2.0 + Math.PI / 6;
      // Shape hole は時計回り (CW)
      const px = hc.cx + Math.cos(-ang) * hc.r;
      const pz = hc.cz + Math.sin(-ang) * hc.r;
      if (k === 0) hp.moveTo(px, pz);
      else hp.lineTo(px, pz);
    }
    hp.closePath();
    s.holes.push(hp);
  }

  const body = new THREE.ExtrudeGeometry(s, {
    depth: 0.052,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.005,
    bevelSegments: 2,
    curveSegments: 14
  });
  body.rotateX(Math.PI * 0.5);
  body.translate(0, 0.057, 0);

  // ダイス穴を有底の型穴にする底板（高さ 0.018m）
  const floorPlate = createBeveledBoxGeometry(THREE, 0.165, 0.018, 0.102, 0.003, 1, 1.8);
  floorPlate.translate(0, 0.011, 0);

  const merged = mergeGeometries(THREE, [body, floorPlate]);
  applyNormalWorldBoxUV(THREE, merged, 1.8);
  return merged;
}

/**
 * 【新設】切断直後の黒皮丸棒ビレット見本（外周はざらつく黒皮、両端切断面のみ白銀鏡面）
 */
export function createCutBilletSampleGeometry(THREE, radius = 0.056, length = 0.24) {
  const radialSegs = 40;
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  const cScale = [0.38, 0.43, 0.50];
  const cCutRim = [0.88, 0.92, 0.97];
  const cCutFace = [0.96, 0.98, 1.00];
  const bev = 0.0045;

  const rings = [
    { x: 0.0, r: radius * 0.92, col: cCutFace },
    { x: bev, r: radius, col: cCutRim },
    { x: bev * 2.2, r: radius, col: cScale },
    { x: length * 0.5, r: radius, col: cScale },
    { x: length - bev * 2.2, r: radius, col: cScale },
    { x: length - bev, r: radius, col: cCutRim },
    { x: length, r: radius * 0.92, col: cCutFace }
  ];

  for (let i = 0; i < rings.length; i++) {
    const rg = rings[i];
    for (let s = 0; s <= radialSegs; s++) {
      const v = s / radialSegs;
      const th = v * Math.PI * 2.0;
      positions.push(rg.x, Math.cos(th) * rg.r, Math.sin(th) * rg.r);
      uvs.push(rg.x / length, v);
      colors.push(rg.col[0], rg.col[1], rg.col[2]);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < rings.length - 1; i++) {
    for (let s = 0; s < radialSegs; s++) {
      const a = i * stride + s;
      const b = a + 1;
      const c = (i + 1) * stride + s;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  // 左端切断面キャップ（鋸目微細白銀）
  const lc = positions.length / 3;
  positions.push(0, 0, 0);
  uvs.push(0.5, 0.5);
  colors.push(cCutFace[0], cCutFace[1], cCutFace[2]);
  const lRing = positions.length / 3;
  for (let s = 0; s <= radialSegs; s++) {
    const th = (s / radialSegs) * Math.PI * 2.0;
    positions.push(0, Math.cos(th) * radius * 0.92, Math.sin(th) * radius * 0.92);
    uvs.push(0.5 + Math.cos(th) * 0.45, 0.5 + Math.sin(th) * 0.45);
    colors.push(cCutFace[0], cCutFace[1], cCutFace[2]);
  }
  for (let s = 0; s < radialSegs; s++) {
    indices.push(lc, lRing + s + 1, lRing + s);
  }

  // 右端切断面キャップ
  const rc = positions.length / 3;
  positions.push(length, 0, 0);
  uvs.push(0.5, 0.5);
  colors.push(cCutFace[0], cCutFace[1], cCutFace[2]);
  const rRing = positions.length / 3;
  for (let s = 0; s <= radialSegs; s++) {
    const th = (s / radialSegs) * Math.PI * 2.0;
    positions.push(length, Math.cos(th) * radius * 0.92, Math.sin(th) * radius * 0.92);
    uvs.push(0.5 + Math.cos(th) * 0.45, 0.5 + Math.sin(th) * 0.45);
    colors.push(cCutFace[0], cCutFace[1], cCutFace[2]);
  }
  for (let s = 0; s < radialSegs; s++) {
    indices.push(rc, rRing + s, rRing + s + 1);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * 第1段階：切断Vノッチがリアルタイムに刻まれる丸棒ジオメトリ（黒皮[luma 0.42] vs 白銀Vノッチ[luma 0.98]）
 */
export function createNotchedRawBarGeometry(
  THREE,
  totalLength = 1.35,
  radius = 0.086,
  notchNormPos = 0.54,
  cutProgress = 0.0
) {
  const radialSegs = 56;
  const notchX = totalLength * (0.12 + notchNormPos * 0.78);
  const kerfHalfWidth = 0.014 + cutProgress * 0.020;
  const grooveR = Math.max(0.005, radius * (1.0 - cutProgress * 0.94));

  const cScale = [0.38, 0.43, 0.50];
  const cChamfer = [0.76, 0.80, 0.86];
  const cMidChamfer = [0.48, 0.53, 0.60];
  const mixSilver = (t) => [
    lerpVal(cScale[0], 1.0, t),
    lerpVal(cScale[1], 1.0, t),
    lerpVal(cScale[2], 1.0, t)
  ];

  const rings = [];
  const chLen = Math.min(0.024, radius * 0.28);

  rings.push({ x: 0.0, r: radius * 0.58, col: cChamfer });
  rings.push({ x: chLen * 0.28, r: radius * 0.80, col: cChamfer });
  rings.push({ x: chLen * 0.65, r: radius * 0.94, col: cMidChamfer });
  rings.push({ x: chLen, r: radius, col: cScale });

  if (cutProgress > 0.004) {
    const preX = Math.max(chLen + 0.015, notchX - kerfHalfWidth);
    const postX = Math.min(totalLength - chLen - 0.015, notchX + kerfHalfWidth);
    const lipSilver = clampVal(0.60 + cutProgress * 0.40, 0.60, 0.95);
    const wallSilver = clampVal(0.86 + cutProgress * 0.14, 0.86, 1.0);
    const rootSilver = clampVal(0.94 + cutProgress * 0.06, 0.94, 1.0);

    rings.push({ x: Math.max(chLen + 0.005, preX - 0.006), r: radius, col: cScale });
    rings.push({ x: preX, r: radius * 0.985, col: mixSilver(lipSilver) });
    rings.push({
      x: lerpVal(preX, notchX, 0.52),
      r: lerpVal(radius, grooveR, 0.54),
      col: mixSilver(wallSilver)
    });
    rings.push({ x: notchX, r: grooveR, col: mixSilver(rootSilver) });
    rings.push({
      x: lerpVal(notchX, postX, 0.48),
      r: lerpVal(grooveR, radius, 0.46),
      col: mixSilver(wallSilver)
    });
    rings.push({ x: postX, r: radius * 0.985, col: mixSilver(lipSilver) });
    rings.push({ x: Math.min(totalLength - chLen - 0.005, postX + 0.006), r: radius, col: cScale });
  } else {
    rings.push({ x: totalLength * 0.35, r: radius, col: cScale });
    rings.push({ x: totalLength * 0.70, r: radius, col: cScale });
  }

  rings.push({ x: totalLength - chLen, r: radius, col: cScale });
  rings.push({ x: totalLength - chLen * 0.65, r: radius * 0.94, col: cMidChamfer });
  rings.push({ x: totalLength - chLen * 0.28, r: radius * 0.80, col: cChamfer });
  rings.push({ x: totalLength, r: radius * 0.58, col: cChamfer });

  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  for (let i = 0; i < rings.length; i++) {
    const rg = rings[i];
    const uCoord = rg.x / totalLength;
    for (let s = 0; s <= radialSegs; s++) {
      const vCoord = s / radialSegs;
      const th = vCoord * Math.PI * 2.0;
      // 黒皮部分のみ長手・周方向の微細な圧延酸化ムラを付与
      const isScale = rg.col === cScale;
      const mottle = isScale
        ? 0.94 + 0.07 * Math.sin(uCoord * 19.0 + th * 2.0) * Math.cos(th * 3.0 - uCoord * 11.0)
        : 1.0;
      positions.push(rg.x, Math.cos(th) * rg.r, Math.sin(th) * rg.r);
      uvs.push(uCoord * 2.2, vCoord);
      colors.push(rg.col[0] * mottle, rg.col[1] * mottle, rg.col[2] * mottle);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < rings.length - 1; i++) {
    for (let s = 0; s < radialSegs; s++) {
      const a = i * stride + s;
      const b = a + 1;
      const c = (i + 1) * stride + s;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const leftCenter = positions.length / 3;
  positions.push(0.0, 0.0, 0.0);
  uvs.push(0.0, 0.5);
  colors.push(cChamfer[0], cChamfer[1], cChamfer[2]);
  for (let s = 0; s < radialSegs; s++) {
    indices.push(leftCenter, s + 1, s);
  }

  const rightRingStart = (rings.length - 1) * stride;
  const rightCenter = positions.length / 3;
  positions.push(totalLength, 0.0, 0.0);
  uvs.push(1.0, 0.5);
  colors.push(cChamfer[0], cChamfer[1], cChamfer[2]);
  for (let s = 0; s < radialSegs; s++) {
    indices.push(rightCenter, rightRingStart + s, rightRingStart + s + 1);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * 【新設】予備丸棒ラック用 両端3段面取り丸棒ジオメトリ（24分割、素のCylinderGeometryを廃止）
 */
export function createChamferedSpareBarGeometry(THREE, totalLength = 1.44, radius = 0.048) {
  const radialSegs = 24;
  const ch = 0.016;
  const rings = [
    { x: -totalLength * 0.5, r: radius * 0.56 },
    { x: -totalLength * 0.5 + ch * 0.35, r: radius * 0.80 },
    { x: -totalLength * 0.5 + ch * 0.72, r: radius * 0.94 },
    { x: -totalLength * 0.5 + ch, r: radius },
    { x: -totalLength * 0.16, r: radius },
    { x: totalLength * 0.16, r: radius },
    { x: totalLength * 0.5 - ch, r: radius },
    { x: totalLength * 0.5 - ch * 0.72, r: radius * 0.94 },
    { x: totalLength * 0.5 - ch * 0.35, r: radius * 0.80 },
    { x: totalLength * 0.5, r: radius * 0.56 }
  ];

  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i < rings.length; i++) {
    const rg = rings[i];
    const u = (rg.x + totalLength * 0.5) / totalLength;
    for (let s = 0; s <= radialSegs; s++) {
      const v = s / radialSegs;
      const th = v * Math.PI * 2.0;
      positions.push(rg.x, Math.cos(th) * rg.r, Math.sin(th) * rg.r);
      uvs.push(u * 2.5, v);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < rings.length - 1; i++) {
    for (let s = 0; s < radialSegs; s++) {
      const a = i * stride + s;
      const b = a + 1;
      const c = (i + 1) * stride + s;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const lc = positions.length / 3;
  positions.push(-totalLength * 0.5, 0, 0);
  uvs.push(0, 0.5);
  for (let s = 0; s < radialSegs; s++) indices.push(lc, s + 1, s);

  const rStart = (rings.length - 1) * stride;
  const rc = positions.length / 3;
  positions.push(totalLength * 0.5, 0, 0);
  uvs.push(1, 0.5);
  for (let s = 0; s < radialSegs; s++) indices.push(rc, rStart + s, rStart + s + 1);

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * 90度V溝付き鋳鉄Vブロック
 */
export function createCastVBlockGeometry(THREE) {
  const bevel = 0.008;
  const zOuter = 0.13 - bevel;
  const zBody = 0.104 - bevel;
  const yBot = bevel;
  const yFlange = 0.028 - bevel;
  const yTop = 0.165 - bevel;
  const yApex = 0.0934 - bevel * Math.SQRT2;
  const vHalfSpan = yTop - yApex;

  const shape = new THREE.Shape();
  shape.moveTo(-zOuter, yBot);
  shape.lineTo(zOuter, yBot);
  shape.lineTo(zOuter, yFlange);
  shape.lineTo(zBody, yFlange + 0.006);
  shape.lineTo(zBody, yTop);
  shape.lineTo(vHalfSpan, yTop);
  shape.lineTo(0.0, yApex);
  shape.lineTo(-vHalfSpan, yTop);
  shape.lineTo(-zBody, yTop);
  shape.lineTo(-zBody, yFlange + 0.006);
  shape.lineTo(-zOuter, yFlange);
  shape.closePath();

  const reliefHole = new THREE.Path();
  reliefHole.absarc(0.0, 0.044, 0.019, 0, Math.PI * 2, true);
  shape.holes.push(reliefHole);

  const depthX = 0.18 - bevel * 2;
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: depthX,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 16
  });
  geom.translate(0, 0, -depthX * 0.5);
  geom.rotateY(Math.PI * 0.5);
  geom.computeVertexNormals();
  applyNormalWorldBoxUV(THREE, geom, 1.8);
  return geom;
}

/**
 * 【新設】床貫通・鉄タガ締めオーク丸太切り株（Y = 0.0 .. 0.960m、周36分割×高さ14分割）
 * 根張り5条の畝、樹皮剥ぎ縦溝、乾燥ヒビ、年輪木口頂点カラー、鍛鉄フープ帯2本＋リベット16個＋天板貫通縁枠
 */
export function createBoundOakAnvilStumpGeometry(THREE, benchY = 0.92) {
  const height = 0.960;
  const radialSegs = 36;
  const heightSegs = 14;

  const crackAngles = [0.62, 2.58, 4.75];

  function evalStumpRadius(theta, y) {
    const t = clampVal(y / height, 0.0, 1.0);
    // 根元 Y=0 で R=0.295m（直径0.59m）、上部 Y=0.96m で R=0.252m（直径0.504m）へ根張りテーパー
    const rootFlare = Math.pow(1.0 - t, 2.35);
    const baseR = 0.252 + rootFlare * 0.042;
    // 周期高調波による5条の根張り畝と樹皮剥ぎ手斧ファセット
    const buttress =
      Math.sin(5.0 * theta + 0.3) * (0.006 + rootFlare * 0.014) +
      Math.cos(9.0 * theta + 1.1) * 0.0055 +
      Math.sin(14.0 * theta - y * 2.2) * 0.0024;

    // 乾燥ヒビ縦溝（3条）
    let crackIndent = 0.0;
    for (let k = 0; k < crackAngles.length; k++) {
      let dAng = Math.abs(theta - crackAngles[k]);
      if (dAng > Math.PI) dAng = Math.PI * 2.0 - dAng;
      const yWindow = Math.sin(clampVal((t - 0.08 * k) * 1.15, 0.0, 1.0) * Math.PI);
      crackIndent += Math.exp(-(dAng * dAng) / (0.048 * 0.048)) * 0.016 * yWindow;
    }

    return baseR + buttress - crackIndent;
  }

  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  for (let iy = 0; iy <= heightSegs; iy++) {
    const t = iy / heightSegs;
    const y = t * height;
    for (let s = 0; s <= radialSegs; s++) {
      const u = s / radialSegs;
      const theta = u * Math.PI * 2.0;
      const r = evalStumpRadius(theta, y);
      positions.push(Math.cos(theta) * r, y, Math.sin(theta) * r);
      uvs.push(u * 2.2, y * 1.1);

      let crackDark = 1.0;
      for (let k = 0; k < crackAngles.length; k++) {
        let dAng = Math.abs(theta - crackAngles[k]);
        if (dAng > Math.PI) dAng = Math.PI * 2.0 - dAng;
        if (dAng < 0.08) {
          crackDark *= 1.0 - Math.exp(-(dAng * dAng) / (0.042 * 0.042)) * 0.58;
        }
      }
      // 床際の湿気暗化＆タガ締め跡・アンビル直下の煤油染み
      const floorDamp = 0.48 + 0.52 * clampVal(y / 0.28, 0.0, 1.0);
      const underBench = y < benchY - 0.04 ? 0.76 : 1.0;
      const shade = floorDamp * underBench * crackDark;
      colors.push(shade * 0.96, shade * 0.92, shade * 0.88);
    }
  }

  const stride = radialSegs + 1;
  for (let iy = 0; iy < heightSegs; iy++) {
    for (let s = 0; s < radialSegs; s++) {
      const a = iy * stride + s;
      const b = a + 1;
      const c = (iy + 1) * stride + s;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  // 天面木口キャップ（6段の同心リングで年輪・心材・割れ目を頂点カラー表現）
  const topRings = 6;
  const topBaseIdx = positions.length / 3;
  for (let tr = 0; tr <= topRings; tr++) {
    const rf = tr / topRings; // 0(center) .. 1(outer)
    for (let s = 0; s <= radialSegs; s++) {
      const u = s / radialSegs;
      const theta = u * Math.PI * 2.0;
      const rOuter = evalStumpRadius(theta, height);
      const r = rOuter * rf;
      const dishY = height - (1.0 - rf) * 0.003;
      positions.push(Math.cos(theta) * r, dishY, Math.sin(theta) * r);
      uvs.push(0.5 + Math.cos(theta) * rf * 0.48, 0.5 + Math.sin(theta) * rf * 0.48);

      // 年輪明暗とアンビル底面の黒油圧痕
      const ringTone = 0.76 + 0.18 * Math.sin(rf * Math.PI * 10.0);
      const sapwood = rf > 0.80 ? 1.12 : 0.86;
      const anvilSeat = rf < 0.74 ? 0.58 : 1.0;
      const c = ringTone * sapwood * anvilSeat;
      colors.push(c * 1.04, c * 0.94, c * 0.82);
    }
  }
  for (let tr = 0; tr < topRings; tr++) {
    for (let s = 0; s < radialSegs; s++) {
      const a = topBaseIdx + tr * stride + s;
      const b = a + 1;
      const c = topBaseIdx + (tr + 1) * stride + s;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  // 底面キャップ
  const botCenter = positions.length / 3;
  positions.push(0, 0, 0);
  uvs.push(0.5, 0.5);
  colors.push(0.35, 0.32, 0.30);
  for (let s = 0; s < radialSegs; s++) {
    indices.push(botCenter, s + 1, s);
  }

  const stumpWoodGeom = new THREE.BufferGeometry();
  stumpWoodGeom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  stumpWoodGeom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  stumpWoodGeom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  stumpWoodGeom.setIndex(indices);
  stumpWoodGeom.computeVertexNormals();

  // 上下2本の黒皮鍛鉄タガ帯（Y = 0.24m, 0.78m、幅0.040m × 厚さ0.009m）＋ 角リベット各8個 ＋ 天板貫通カラー縁枠
  const ironParts = [];
  for (const hy of [0.24, 0.78]) {
    const bandThick = 0.009;
    const bandHalfH = 0.020;
    const bPos = [];
    const bUvs = [];
    const bIdx = [];

    const prof = [
      { dy: -bandHalfH, dr: -0.002 },
      { dy: -bandHalfH, dr: bandThick },
      { dy: bandHalfH, dr: bandThick },
      { dy: bandHalfH, dr: -0.002 }
    ];

    for (let p = 0; p < 4; p++) {
      const py = hy + prof[p].dy;
      for (let s = 0; s <= radialSegs; s++) {
        const u = s / radialSegs;
        const th = u * Math.PI * 2.0;
        const rWood = evalStumpRadius(th, py);
        // 割れ目の上はタガが橋渡しするよう滑らか包絡半径で締める
        const rSmooth = 0.254 + Math.pow(1.0 - py / height, 2.35) * 0.042 + Math.sin(5.0 * th + 0.3) * 0.006;
        const r = Math.max(rWood, rSmooth) + prof[p].dr;
        bPos.push(Math.cos(th) * r, py, Math.sin(th) * r);
        bUvs.push(u * 3.0, p / 3);
      }
    }
    for (let p = 0; p < 3; p++) {
      for (let s = 0; s < radialSegs; s++) {
        const a = p * stride + s;
        const b = a + 1;
        const c = (p + 1) * stride + s;
        const d = c + 1;
        bIdx.push(a, b, c, b, d, c);
      }
    }
    const bandGeom = new THREE.BufferGeometry();
    bandGeom.setAttribute('position', new THREE.Float32BufferAttribute(bPos, 3));
    bandGeom.setAttribute('uv', new THREE.Float32BufferAttribute(bUvs, 2));
    bandGeom.setIndex(bIdx);
    bandGeom.computeVertexNormals();
    ironParts.push(bandGeom);

    // 各タガに8個ずつの鍛造角リベット頭（計16個）
    for (let rv = 0; rv < 8; rv++) {
      const th = (rv / 8) * Math.PI * 2.0 + (hy > 0.5 ? 0.22 : 0.0);
      const rBase = Math.max(evalStumpRadius(th, hy), 0.256 + Math.pow(1.0 - hy / height, 2.35) * 0.042) + bandThick;
      const rivet = createBeveledBoxGeometry(THREE, 0.014, 0.016, 0.016, 0.003, 1, 3.0);
      rivet.rotateY(-th);
      rivet.translate(Math.cos(th) * (rBase + 0.004), hy, Math.sin(th) * (rBase + 0.004));
      ironParts.push(rivet);
    }
  }

  // 作業台天板貫通部の鍛鉄アングルカラー縁枠（Y = benchY）＋固定コーチボルト6個
  {
    const colOuter = 0.296;
    const colInner = 0.250;
    const cs = new THREE.Shape();
    cs.absarc(0, 0, colOuter, 0, Math.PI * 2.0, false);
    const ch = new THREE.Path();
    ch.absarc(0, 0, colInner, 0, Math.PI * 2.0, true);
    cs.holes.push(ch);

    const collarPlate = new THREE.ExtrudeGeometry(cs, {
      depth: 0.012,
      bevelEnabled: true,
      bevelThickness: 0.0025,
      bevelSize: 0.0025,
      bevelSegments: 2,
      curveSegments: 36
    });
    collarPlate.rotateX(Math.PI * 0.5);
    collarPlate.translate(0, benchY + 0.013, 0);
    ironParts.push(collarPlate);

    for (let b = 0; b < 6; b++) {
      const ang = (b / 6) * Math.PI * 2.0 + 0.35;
      const hex = createChamferedHexHeadGeometry(THREE, 0.011, 0.009, 1.0);
      hex.translate(Math.cos(ang) * 0.278, benchY + 0.014, Math.sin(ang) * 0.278);
      ironParts.push(hex);
    }

    // アンビル底脚を丸太上面へ噛み留める鍛鉄ドッグクランプ爪4基
    for (const [cx, cz] of [
      [-0.16, 0.095],
      [0.16, 0.095],
      [-0.16, -0.095],
      [0.16, -0.095]
    ]) {
      const clampSpike = createBeveledBoxGeometry(THREE, 0.034, 0.028, 0.024, 0.003, 1, 2.5);
      clampSpike.translate(cx, height + 0.010, cz);
      ironParts.push(clampSpike);
    }
  }

  const ironBindingsGeom = mergeGeometries(THREE, ironParts);
  applyNormalWorldBoxUV(THREE, ironBindingsGeom, 2.0);
  return { stumpWoodGeom, ironBindingsGeom };
}

/**
 * ロンドンアンビルの2素材分離ジオメトリ生成（一体ロフトシルエット刷新版）
 * - castBodyGeom: アーチ脚・くびれ腰・反り上がるヒール下面・カッティングステップから水平ホーンへ滑らかにロフト接合する鍛造胴体
 * - polishedFaceGeom: 作業天面(y = 0.375m厳守、ハーディ角穴＋プリッチェル丸穴)・ステップ面・先端丸めR=0.011mの36分割水平円錐ホーン
 */
export function createLondonAnvilParts(THREE) {
  const s = new THREE.Shape();
  s.moveTo(-0.22, 0.004);
  s.lineTo(-0.082, 0.004);
  s.absarc(0.0, 0.004, 0.078, Math.PI, 0, true);
  s.lineTo(0.22, 0.004);
  s.lineTo(0.195, 0.068);
  s.quadraticCurveTo(0.122, 0.125, 0.124, 0.195);
  // 右側ヒール（尾）下面が本物のロンドンパターン同様に緩やかに反り上がる曲線
  s.quadraticCurveTo(0.132, 0.278, 0.282, 0.318);
  s.lineTo(0.282, 0.351);
  // 作業天面直下 (-0.185 .. +0.282) から左胸のカッティングステップ (-0.185 .. -0.242, y=0.330) へ段落ち
  s.lineTo(-0.185, 0.351);
  s.lineTo(-0.192, 0.330);
  s.lineTo(-0.244, 0.330);
  // 左胸（ブレスト）から腰へ滑らかに引き締まる曲線
  s.quadraticCurveTo(-0.238, 0.252, -0.132, 0.205);
  s.quadraticCurveTo(-0.124, 0.125, -0.195, 0.068);
  s.closePath();

  const bodyCore = new THREE.ExtrudeGeometry(s, {
    depth: 0.156,
    bevelEnabled: true,
    bevelThickness: 0.011,
    bevelSize: 0.011,
    bevelSegments: 3,
    curveSegments: 16
  });
  bodyCore.translate(0, 0, -0.078);

  // 胴体左胸(x = -0.225)からホーン先端(x = -0.450, 先端丸め半径0.011m)へ一切折れのない連続ロフトホーンを生成
  // x = -0.225 .. -0.330 を castBodyGeom (鋳鉄/鍛鉄肌)、x = -0.330 .. -0.450 を polishedFaceGeom (研磨鋼先端) に分割
  const radialSegs = 36;
  function buildLoftedHornSegment(tStart, tEnd, slices) {
    const pos = [];
    const uvs = [];
    const idx = [];
    const x0 = -0.222;
    const x1 = -0.450;

    for (let i = 0; i <= slices; i++) {
      const t = lerpVal(tStart, tEnd, i / slices); // 0(胸根元) .. 1(先端)
      const x = lerpVal(x0, x1, t);
      // 中心高さは胸(0.292)から先端(0.326)へ緩やかに持ち上がりつつ水平に伸びる英国ロンドンホーン形状
      const cy = 0.292 + 0.034 * Math.pow(t, 0.85);
      // 根元はカッティングステップ下を抱く楕円寄り(ry=0.044, rz=0.076) → 先端は真円円錐＋半球丸め(r=0.011)
      let ry, rz;
      if (t > 0.94) {
        const tipFrac = (t - 0.94) / 0.06; // 0..1
        const dome = Math.sqrt(Math.max(0.0, 1.0 - tipFrac * tipFrac * 0.92));
        ry = 0.0135 * dome;
        rz = 0.0135 * dome;
      } else {
        const tn = t / 0.94;
        ry = lerpVal(0.043, 0.0135, Math.pow(tn, 0.82));
        rz = lerpVal(0.076, 0.0135, Math.pow(tn, 0.74));
      }

      for (let k = 0; k <= radialSegs; k++) {
        const u = k / radialSegs;
        const th = u * Math.PI * 2.0;
        // 根元上面のみややフラットにしてカッティングステップと段差なく融合
        const sinT = Math.sin(th);
        const flatTop = sinT > 0 ? 1.0 - (1.0 - t) * 0.16 * sinT : 1.0;
        const py = cy + sinT * ry * flatTop;
        const pz = Math.cos(th) * rz;
        pos.push(x, py, pz);
        uvs.push(t * 1.4, u);
      }
    }

    const stride = radialSegs + 1;
    for (let i = 0; i < slices; i++) {
      for (let k = 0; k < radialSegs; k++) {
        const a = i * stride + k;
        const b = a + 1;
        const c = (i + 1) * stride + k;
        const d = c + 1;
        // x が負方向へ進むため外向き法線ワインディングは (a, c, b), (b, c, d)
        idx.push(a, c, b, b, c, d);
      }
    }

    // 先端キャップ閉鎖 (tEnd === 1.0 のとき)
    if (tEnd >= 0.999) {
      const tipRingOff = slices * stride;
      const tipCenter = pos.length / 3;
      pos.push(-0.453, 0.326, 0.0);
      uvs.push(1.0, 0.5);
      for (let k = 0; k < radialSegs; k++) {
        idx.push(tipCenter, tipRingOff + k + 1, tipRingOff + k);
      }
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  const hornBaseLoft = buildLoftedHornSegment(0.0, 0.46, 8);
  const hornTipLoft = buildLoftedHornSegment(0.455, 1.0, 10);

  const castBodyGeom = mergeGeometries(THREE, [bodyCore, hornBaseLoft]);
  applyNormalWorldBoxUV(THREE, castBodyGeom, 1.4);

  // 研磨鋼天面プレート (x = -0.188 .. +0.286, 天面高さ y = 0.375m 厳守！角穴ハーディ＋丸穴プリッチェル貫通)
  const plateBevel = 0.0035;
  const xMinP = -0.188 + plateBevel;
  const xMaxP = 0.286 - plateBevel;
  const hd = 0.089 - plateBevel;
  const plateShape = new THREE.Shape();
  plateShape.moveTo(xMinP, -hd);
  plateShape.lineTo(xMaxP, -hd);
  plateShape.lineTo(xMaxP, hd);
  plateShape.lineTo(xMinP, hd);
  plateShape.closePath();

  const hardy = new THREE.Path();
  const hx = 0.178;
  const hr = 0.017;
  hardy.moveTo(hx - hr, -hr);
  hardy.lineTo(hx - hr, hr);
  hardy.lineTo(hx + hr, hr);
  hardy.lineTo(hx + hr, -hr);
  hardy.closePath();
  plateShape.holes.push(hardy);

  const pritchel = new THREE.Path();
  pritchel.absarc(0.232, 0.022, 0.0085, 0, Math.PI * 2, true);
  plateShape.holes.push(pritchel);

  const facePlate = new THREE.ExtrudeGeometry(plateShape, {
    depth: 0.024 - plateBevel * 2,
    bevelEnabled: true,
    bevelThickness: plateBevel,
    bevelSize: plateBevel,
    bevelSegments: 2
  });
  facePlate.rotateX(Math.PI * 0.5);
  facePlate.translate(0.0, 0.375 - plateBevel, 0.0);

  // カッティングステップ天面の小鋼板 (x = -0.244 .. -0.188, y = 0.341)
  const stepPlate = createBeveledBoxGeometry(THREE, 0.056, 0.012, 0.168, 0.002, 1, 1.8);
  stepPlate.translate(-0.216, 0.336, 0.0);

  const polishedFaceGeom = mergeGeometries(THREE, [facePlate, stepPlate, hornTipLoft]);
  applyNormalWorldBoxUV(THREE, polishedFaceGeom, 1.6);

  return { castBodyGeom, polishedFaceGeom };
}

export function createLondonAnvilGeometry(THREE) {
  const { castBodyGeom, polishedFaceGeom } = createLondonAnvilParts(THREE);
  return mergeGeometries(THREE, [castBodyGeom, polishedFaceGeom]);
}

/**
 * 【新設】下縁に28山の三角形鋸歯（ピッチ0.013m, 歯高0.0045m）と両端ピン留め穴ボスを持つ実鋸刃（全長0.42m）
 */
export function createToothedSawBladeGeometry(THREE) {
  const totalLen = 0.42;
  const halfLen = totalLen * 0.5;
  const toothCount = 28;
  const pitch = 0.013; // 28 * 0.013 = 0.364m 鋸歯有効域
  const toothH = 0.0045;
  const teethStart = -toothCount * pitch * 0.5;
  const spineTopY = 0.022;
  const gulletY = -0.014;

  const s = new THREE.Shape();
  // 左端丸ボス耳 (-halfLen .. teethStart)
  s.moveTo(-halfLen, 0.004);
  s.absarc(-halfLen + 0.014, 0.004, 0.014, Math.PI, Math.PI * 1.5, false);
  s.lineTo(teethStart, gulletY);

  // 下縁に28山の鋭い三角形鋸歯を刻む
  for (let i = 0; i < toothCount; i++) {
    const z0 = teethStart + i * pitch;
    // 前傾レーキ角を持つリアルな金切鋸歯プロファイル
    s.lineTo(z0 + pitch * 0.28, gulletY - toothH);
    s.lineTo(z0 + pitch * 0.92, gulletY);
  }

  // 右端丸ボス耳
  s.lineTo(halfLen - 0.014, -0.010);
  s.absarc(halfLen - 0.014, 0.004, 0.014, -Math.PI * 0.5, 0.0, false);
  s.lineTo(halfLen - 0.002, spineTopY - 0.004);
  s.lineTo(-halfLen + 0.002, spineTopY - 0.004);
  s.closePath();

  // 両端ピン留め丸穴2箇所
  for (const hz of [-halfLen + 0.016, halfLen - 0.016]) {
    const pinHole = new THREE.Path();
    pinHole.absarc(hz, 0.004, 0.0042, 0, Math.PI * 2, true);
    s.holes.push(pinHole);
  }

  const blade = new THREE.ExtrudeGeometry(s, {
    depth: 0.0042,
    bevelEnabled: true,
    bevelThickness: 0.0006,
    bevelSize: 0.0005,
    bevelSegments: 1,
    curveSegments: 10
  });
  // Shape(x=Z, y=Y), Extrude(z=X) → Y軸-90度回転して X=刃厚, Y=刃高, Z=全長(-0.21..+0.21) に揃える
  blade.translate(0, 0, -0.0021);
  blade.rotateY(Math.PI * 0.5);
  blade.computeVertexNormals();
  applyNormalWorldBoxUV(THREE, blade, 2.6);
  return blade;
}

/**
 * 【新設】弓ノコの挽物オーク木柄（周24分割×軸12点）＋真鍮口金フェルール（0.028m）＋テンション調整真鍮蝶ネジ
 */
export function createTurnedSawHandleParts(THREE) {
  // 1. 段付き真鍮口金フェルール（長さ0.028m）＋後端真鍮エンドキャップ＋前端テンション蝶ネジ
  const ferrulePts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.018, 0.0),
    new THREE.Vector2(0.021, 0.004),
    new THREE.Vector2(0.021, 0.018),
    new THREE.Vector2(0.0235, 0.022),
    new THREE.Vector2(0.0235, 0.028),
    new THREE.Vector2(0.017, 0.028)
  ];
  const ferrule = new THREE.LatheGeometry(ferrulePts, 24);
  ferrule.rotateX(Math.PI * 0.5);
  ferrule.translate(0, 0.11, 0.195);

  const pommelPts = [
    new THREE.Vector2(0.015, 0.0),
    new THREE.Vector2(0.020, 0.004),
    new THREE.Vector2(0.014, 0.011),
    new THREE.Vector2(0.0, 0.012)
  ];
  const pommel = new THREE.LatheGeometry(pommelPts, 24);
  pommel.rotateX(Math.PI * 0.5);
  pommel.translate(0, 0.11, 0.388);

  // フレーム奥端(-Z = -0.255)から突き出すテンション調整ねじ棒＆真鍮蝶ネジ（ウィングナット）
  const tensionRod = new THREE.CylinderGeometry(0.006, 0.006, 0.062, 14);
  tensionRod.rotateX(Math.PI * 0.5);
  tensionRod.translate(0, 0.01, -0.255);

  const wingShape = new THREE.Shape();
  wingShape.moveTo(-0.009, -0.009);
  wingShape.lineTo(0.009, -0.009);
  wingShape.quadraticCurveTo(0.032, -0.004, 0.034, 0.016);
  wingShape.quadraticCurveTo(0.022, 0.024, 0.009, 0.009);
  wingShape.lineTo(-0.009, 0.009);
  wingShape.quadraticCurveTo(-0.022, 0.024, -0.034, 0.016);
  wingShape.quadraticCurveTo(-0.032, -0.004, -0.009, -0.009);
  wingShape.closePath();

  const wingNut = new THREE.ExtrudeGeometry(wingShape, {
    depth: 0.008,
    bevelEnabled: true,
    bevelThickness: 0.0015,
    bevelSize: 0.0015,
    bevelSegments: 2
  });
  wingNut.translate(0, 0.01, -0.278);

  const brassGeom = mergeGeometries(THREE, [ferrule, pommel, tensionRod, wingNut]);

  // 2. 中央が豊かに膨らみ首がくびれた挽物オーク木柄（周24分割×軸12点）
  const gripPts = [
    new THREE.Vector2(0.017, 0.000),
    new THREE.Vector2(0.022, 0.008),
    new THREE.Vector2(0.016, 0.026), // 首のくびれ
    new THREE.Vector2(0.019, 0.044),
    new THREE.Vector2(0.027, 0.068),
    new THREE.Vector2(0.032, 0.095), // 掌に馴染む中央の膨らみ
    new THREE.Vector2(0.031, 0.118),
    new THREE.Vector2(0.026, 0.138),
    new THREE.Vector2(0.022, 0.150), // 後端くびれ溝
    new THREE.Vector2(0.025, 0.158),
    new THREE.Vector2(0.020, 0.165),
    new THREE.Vector2(0.000, 0.166)
  ];
  const woodGripGeom = new THREE.LatheGeometry(gripPts, 24);
  woodGripGeom.rotateX(Math.PI * 0.5);
  woodGripGeom.translate(0, 0.11, 0.223);

  return { brassGeom, woodGripGeom };
}

/**
 * 【新設】完成ボルト陳列棚のS字スクロール肉抜き鋳鉄サイドブラケット支柱
 */
export function createCastScrollBracketGeometry(THREE) {
  const s = new THREE.Shape();
  s.moveTo(-0.27, -0.26);
  s.lineTo(0.24, -0.26);
  s.lineTo(0.24, -0.20);
  // 3段の傾斜棚板に沿う段付きS字フロントプロファイル
  s.quadraticCurveTo(0.21, -0.10, 0.10, -0.05);
  s.quadraticCurveTo(0.05, 0.06, -0.05, 0.12);
  s.quadraticCurveTo(-0.12, 0.24, -0.19, 0.42);
  s.lineTo(-0.27, 0.42);
  s.closePath();

  // S字スクロール肉抜き丸窓2箇所
  const h1 = new THREE.Path();
  h1.absarc(-0.08, -0.13, 0.068, 0, Math.PI * 2, true);
  s.holes.push(h1);

  const h2 = new THREE.Path();
  h2.absarc(-0.16, 0.08, 0.050, 0, Math.PI * 2, true);
  s.holes.push(h2);

  const plate = new THREE.ExtrudeGeometry(s, {
    depth: 0.032,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.005,
    bevelSegments: 2,
    curveSegments: 18
  });
  plate.translate(0, 0, -0.016);
  plate.rotateY(Math.PI * 0.5);

  const footFlange = createBeveledBoxGeometry(THREE, 0.082, 0.024, 0.52, 0.004, 1, 1.8);
  footFlange.translate(0, -0.252, -0.015);

  const merged = mergeGeometries(THREE, [plate, footFlange]);
  applyNormalWorldBoxUV(THREE, merged, 1.8);
  return merged;
}

/**
 * 【新設】完成ボルト陳列棚の面取り座ぐり穴付き真鍮ソケットベゼル（TorusGeometryドーナツを完全廃止）
 * isHeavyTier=true（下段）は大径面取りフランジ＋リベット4個、中上段は標準精密ベゼル＋リベット2個
 */
export function createBeveledBrassSocketGeometry(THREE, isHeavyTier = false) {
  const outerR = isHeavyTier ? 0.106 : 0.092;
  const boreR = isHeavyTier ? 0.068 : 0.058;
  const h = isHeavyTier ? 0.022 : 0.017;

  const pts = [
    new THREE.Vector2(boreR, 0.0),
    new THREE.Vector2(outerR, 0.0),
    new THREE.Vector2(outerR, h * 0.36),
    new THREE.Vector2(outerR * 0.87, h * 0.52),
    new THREE.Vector2(outerR * 0.84, h),
    new THREE.Vector2(outerR * 0.72, h),
    // 深い円錐面取り座ぐり（カウンターボア）
    new THREE.Vector2(boreR, h * 0.32),
    new THREE.Vector2(boreR, 0.0)
  ];
  const bezel = new THREE.LatheGeometry(pts, isHeavyTier ? 8 : 28);
  if (isHeavyTier) {
    bezel.rotateY(Math.PI / 8); // 八角フランジベゼル
  }

  const parts = [bezel];
  const rivetCount = isHeavyTier ? 4 : 2;
  const rivetTemplate = new THREE.SphereGeometry(0.0055, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.55);
  for (let i = 0; i < rivetCount; i++) {
    const ang = (i / rivetCount) * Math.PI * 2.0;
    const rv = rivetTemplate.clone();
    rv.translate(Math.cos(ang) * (outerR * 0.91), h * 0.38, Math.sin(ang) * (outerR * 0.91));
    parts.push(rv);
  }
  rivetTemplate.dispose();

  return mergeGeometries(THREE, parts);
}

/**
 * 【新設】3種類の非対称ノイズ変位塊ジオメトリ（床スラグ72個＆火床コークス56個のDodecahedron単純複製を完全廃止）
 * variant 0: 扁平割石スレート型 / variant 1: 角張りクリンカースラグ型 / variant 2: 多孔コークス塊型
 */
export function createIrregularLumpGeometry(THREE, baseRadius = 0.038, variant = 0) {
  const segsW = variant === 1 ? 7 : 10;
  const segsH = variant === 1 ? 5 : 7;
  const geom = new THREE.SphereGeometry(baseRadius, segsW, segsH);
  const pos = geom.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) / baseRadius;
    const y = pos.getY(i) / baseRadius;
    const z = pos.getZ(i) / baseRadius;

    let sx = 1.0,
      sy = 1.0,
      sz = 1.0,
      disp = 1.0;
    if (variant === 0) {
      // 扁平割石型：横広で薄く、鋭い層状エッジ
      sx = 1.32;
      sy = 0.46;
      sz = 0.94;
      const n = Math.sin(x * 3.8 + z * 2.6) * 0.24 + Math.cos(y * 5.4 - x * 2.9) * 0.16;
      disp = 1.0 + n;
    } else if (variant === 1) {
      // 角張りスラグ型：非対称に尖った破砕岩片
      sx = 1.08 + (x > 0 ? 0.18 : -0.08);
      sy = 0.78;
      sz = 0.96 + (z < 0 ? 0.16 : -0.06);
      const crag = Math.abs(Math.sin(x * 3.1 - y * 2.7 + z * 3.5)) * 0.38 - 0.14;
      disp = 1.0 + crag;
    } else {
      // 多孔コークス塊型：ゴツゴツした気泡窪み付き塊
      sx = 1.05;
      sy = 0.86;
      sz = 1.12;
      const pore =
        Math.sin(x * 5.2 + y * 4.7) * Math.cos(z * 5.5 - x * 3.4) * 0.28 +
        Math.sin(z * 8.1 + y * 7.3) * 0.12;
      disp = 1.0 + pore;
    }

    // 底面は少し平らにして床・火床へ自然に落ち着かせる
    const py = y * baseRadius * sy * disp;
    pos.setXYZ(
      i,
      x * baseRadius * sx * disp,
      py < -baseRadius * 0.38 ? -baseRadius * 0.38 : py,
      z * baseRadius * sz * disp
    );
  }

  geom.computeVertexNormals();
  return geom;
}

/**
 * 【新設】カールした三日月断面マイクロ切粉（10頂点カスタムメッシュ：素のTetrahedronGeometryを廃止）
 */
export function createCrescentSawChipGeometry(THREE) {
  const segs = 4; // 5断面 × 2頂点 = 10頂点
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const ang = (t - 0.5) * Math.PI * 1.15; // 三日月カール
    const r = 0.011;
    const cx = Math.cos(ang) * r;
    const cy = Math.sin(ang) * r;
    const halfW = 0.0042 * (1.0 - Math.abs(t - 0.5) * 0.75);
    positions.push(cx, cy, -halfW);
    positions.push(cx * 1.18, cy * 1.18 + 0.0012, halfW);
    uvs.push(t, 0);
    uvs.push(t, 1);
  }

  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, c, b, b, c, d);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * 【新設】進行方向（+Z）へ伸びた涙滴スピンドル形状火花（素のOctahedronGeometryを廃止）
 */
export function createTeardropSparkGeometry(THREE) {
  const pts = [
    new THREE.Vector2(0.0, -0.026), // 鋭く尾を引く後端
    new THREE.Vector2(0.0022, -0.014),
    new THREE.Vector2(0.0048, -0.002),
    new THREE.Vector2(0.0062, 0.006), // 白熱した丸い先端部
    new THREE.Vector2(0.0042, 0.011),
    new THREE.Vector2(0.0, 0.013)
  ];
  const geom = new THREE.LatheGeometry(pts, 8);
  geom.rotateX(Math.PI * 0.5); // +Z を進行方向先端に揃える
  geom.computeVertexNormals();
  return geom;
}

/**
 * 【新設】ねじり破断した斜めギザギザ破断面と曲がり軸を持つ専用破綻スクラップジオメトリ（素のCylinderGeometryを廃止）
 */
export function createFracturedShaftGeometry(THREE, radius = 0.078, length = 0.24) {
  const radialSegs = 28;
  const axialSegs = 12;
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  function evalRingPoint(t, u) {
    const theta = u * Math.PI * 2.0 + t * 0.65; // ねじり塑性変形角
    // 上端(t=1)が斜めに傾きつつギザギザに引きちぎれた破断面プロファイル
    const jag =
      Math.sin(u * Math.PI * 2.0 * 3.0 + 0.4) * 0.016 +
      Math.cos(u * Math.PI * 2.0 * 7.0 - 0.9) * 0.009 +
      Math.sin(u * Math.PI * 2.0) * 0.024;
    const yMax = length + jag;
    const y = -length * 0.5 + t * yMax;
    // 過負荷でくの字に曲がった軸中心線
    const bendX = Math.pow(t, 1.7) * 0.032;
    const bendZ = Math.sin(t * Math.PI) * 0.014;
    const neck = t > 0.78 ? 1.0 - ((t - 0.78) / 0.22) * 0.16 : 1.0;
    const r = radius * neck * (0.94 + 0.06 * Math.cos(theta * 2.0));
    return {
      x: bendX + Math.cos(theta) * r,
      y,
      z: bendZ + Math.sin(theta) * r,
      jag
    };
  }

  for (let iy = 0; iy <= axialSegs; iy++) {
    const t = iy / axialSegs;
    for (let s = 0; s <= radialSegs; s++) {
      const u = s / radialSegs;
      const pt = evalRingPoint(t, u);
      positions.push(pt.x, pt.y, pt.z);
      uvs.push(u, t);
      const isTearLip = t > 0.92;
      colors.push(
        isTearLip ? 0.78 : 0.36,
        isTearLip ? 0.80 : 0.34,
        isTearLip ? 0.85 : 0.35
      );
    }
  }

  const stride = radialSegs + 1;
  for (let iy = 0; iy < axialSegs; iy++) {
    for (let s = 0; s < radialSegs; s++) {
      const a = iy * stride + s;
      const b = a + 1;
      const c = (iy + 1) * stride + s;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  // 上端ギザギザ破断面キャップ（鈍い銀灰のせん断粒状面）
  const topRingOff = axialSegs * stride;
  const topCenter = positions.length / 3;
  positions.push(0.032, length * 0.5 + 0.008, 0.0);
  uvs.push(0.5, 0.5);
  colors.push(0.86, 0.88, 0.92);
  for (let s = 0; s < radialSegs; s++) {
    indices.push(topCenter, topRingOff + s + 1, topRingOff + s);
  }

  // 下端キャップ
  const botCenter = positions.length / 3;
  positions.push(0, -length * 0.5, 0);
  uvs.push(0.5, 0.5);
  colors.push(0.38, 0.36, 0.36);
  for (let s = 0; s < radialSegs; s++) {
    indices.push(botCenter, s, s + 1);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * 鍛冶炉の中空板金リベットフード＆3節クリンプ煙突アセンブリ
 */
export function createForgeHoodAssembly(THREE, materials) {
  const hoodGroup = new THREE.Group();
  const matCast = materials.MAT_CAST_IRON_ROUGH;
  const matIron = materials.MAT_FORGED_IRON;
  const matBrass = materials.MAT_MACHINED_BRASS;

  const matCanopyHollow = matCast.clone();
  matCanopyHollow.name = 'MAT_CAST_IRON_ROUGH';
  matCanopyHollow.vertexColors = true;

  const ringSegs = 32;
  function evalRoundedRectPoint(idx, w, d, cornerR) {
    const r = Math.min(cornerR, w * 0.42, d * 0.42);
    const cx = w * 0.5 - r;
    const cz = d * 0.5 - r;
    const quadrant = Math.floor((idx % ringSegs) / (ringSegs / 4));
    const localT = ((idx % ringSegs) % (ringSegs / 4)) / (ringSegs / 4);
    const ang = (quadrant + localT) * (Math.PI * 0.5);
    const signX = quadrant === 0 || quadrant === 3 ? 1 : -1;
    const signZ = quadrant === 0 || quadrant === 1 ? 1 : -1;
    return {
      x: signX * cx + Math.cos(ang) * r,
      z: signZ * cz + Math.sin(ang) * r
    };
  }

  {
    const baseY = 0.60;
    const skirtH = 0.11;
    const canopyH = 0.54;
    const centerZ = -0.05;

    const levels = [];
    levels.push({ y: baseY, w: 0.96, d: 0.80, thick: 0.022, archFront: 0.045 });
    levels.push({ y: baseY + skirtH, w: 0.945, d: 0.785, thick: 0.021, archFront: 0.0 });

    const loftSteps = 8;
    for (let k = 1; k <= loftSteps; k++) {
      const t = k / loftSteps;
      const sc = 1.0 - 0.70 * Math.pow(t, 0.82);
      const w = lerpVal(0.28, 0.94, (sc - 0.30) / 0.70);
      const d = lerpVal(0.28, 0.78, (sc - 0.30) / 0.70);
      levels.push({
        y: baseY + skirtH + t * canopyH,
        w,
        d,
        thick: 0.020,
        archFront: 0.0
      });
    }

    const positions = [];
    const uvs = [];
    const colors = [];
    const indices = [];
    const L = levels.length;
    const stride = ringSegs + 1;

    for (let l = 0; l < L; l++) {
      const lv = levels[l];
      const cr = Math.min(0.045, lv.w * 0.22);
      for (let s = 0; s <= ringSegs; s++) {
        const pt = evalRoundedRectPoint(s, lv.w, lv.d, cr);
        let archLift = 0.0;
        if (lv.archFront > 0.0 && pt.z > lv.d * 0.32 && Math.abs(pt.x) < lv.w * 0.38) {
          const nx = pt.x / (lv.w * 0.38);
          archLift = lv.archFront * Math.cos(nx * Math.PI * 0.5);
        }
        const py = lv.y + archLift;
        positions.push(pt.x, py, centerZ + pt.z);
        uvs.push((s / ringSegs) * 2.4, (py - baseY) * 1.4);
        const outerShade = 0.82 + (l / L) * 0.18;
        colors.push(outerShade, outerShade, outerShade * 1.02);
      }
    }

    const innerBaseIdx = positions.length / 3;
    for (let l = 0; l < L; l++) {
      const lv = levels[l];
      const iw = Math.max(0.18, lv.w - lv.thick * 2.0);
      const id = Math.max(0.18, lv.d - lv.thick * 2.0);
      const cr = Math.min(0.036, iw * 0.22);
      for (let s = 0; s <= ringSegs; s++) {
        const pt = evalRoundedRectPoint(s, iw, id, cr);
        let archLift = 0.0;
        if (lv.archFront > 0.0 && pt.z > id * 0.30 && Math.abs(pt.x) < iw * 0.40) {
          const nx = pt.x / (iw * 0.40);
          archLift = lv.archFront * Math.cos(nx * Math.PI * 0.5);
        }
        const py = lv.y + archLift;
        positions.push(pt.x, py, centerZ + pt.z);
        uvs.push((s / ringSegs) * 2.4, (py - baseY) * 1.4);
        colors.push(0.20, 0.17, 0.15);
      }
    }

    for (let l = 0; l < L - 1; l++) {
      for (let s = 0; s < ringSegs; s++) {
        const a = l * stride + s;
        const b = a + 1;
        const c = (l + 1) * stride + s;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }

    for (let l = 0; l < L - 1; l++) {
      for (let s = 0; s < ringSegs; s++) {
        const a = innerBaseIdx + l * stride + s;
        const b = a + 1;
        const c = innerBaseIdx + (l + 1) * stride + s;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }

    for (let s = 0; s < ringSegs; s++) {
      const o0 = s;
      const o1 = s + 1;
      const i0 = innerBaseIdx + s;
      const i1 = innerBaseIdx + s + 1;
      indices.push(o0, o1, i0, o1, i1, i0);

      const topOff = (L - 1) * stride;
      const to0 = topOff + s;
      const to1 = topOff + s + 1;
      const ti0 = innerBaseIdx + topOff + s;
      const ti1 = innerBaseIdx + topOff + s + 1;
      indices.push(to0, ti0, to1, to1, ti0, ti1);
    }

    const canopyGeom = new THREE.BufferGeometry();
    canopyGeom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    canopyGeom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    canopyGeom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    canopyGeom.setIndex(indices);
    canopyGeom.computeVertexNormals();

    const canopyMesh = new THREE.Mesh(canopyGeom, matCanopyHollow);
    canopyMesh.castShadow = true;
    canopyMesh.receiveShadow = true;
    hoodGroup.add(canopyMesh);

    const rimParts = [];
    const leftRim = createBeveledBoxGeometry(THREE, 0.030, 0.022, 0.82, 0.004, 2, 1.5);
    leftRim.translate(-0.485, baseY + 0.011, centerZ);
    rimParts.push(leftRim);

    const rightRim = createBeveledBoxGeometry(THREE, 0.030, 0.022, 0.82, 0.004, 2, 1.5);
    rightRim.translate(0.485, baseY + 0.011, centerZ);
    rimParts.push(rightRim);

    const backRim = createBeveledBoxGeometry(THREE, 0.99, 0.022, 0.030, 0.004, 2, 1.5);
    backRim.translate(0.0, baseY + 0.011, centerZ - 0.405);
    rimParts.push(backRim);

    for (const side of [-1, 1]) {
      const frontCornerRim = createBeveledBoxGeometry(THREE, 0.16, 0.022, 0.030, 0.004, 2, 1.5);
      frontCornerRim.translate(side * 0.41, baseY + 0.011, centerZ + 0.405);
      rimParts.push(frontCornerRim);
    }

    const beltFB1 = createBeveledBoxGeometry(THREE, 0.97, 0.020, 0.018, 0.003, 2, 1.5);
    beltFB1.translate(0, baseY + skirtH, centerZ + 0.395);
    const beltFB2 = createBeveledBoxGeometry(THREE, 0.97, 0.020, 0.018, 0.003, 2, 1.5);
    beltFB2.translate(0, baseY + skirtH, centerZ - 0.395);
    const beltLR1 = createBeveledBoxGeometry(THREE, 0.018, 0.020, 0.80, 0.003, 2, 1.5);
    beltLR1.translate(-0.478, baseY + skirtH, centerZ);
    const beltLR2 = createBeveledBoxGeometry(THREE, 0.018, 0.020, 0.80, 0.003, 2, 1.5);
    beltLR2.translate(0.478, baseY + skirtH, centerZ);
    rimParts.push(beltFB1, beltFB2, beltLR1, beltLR2);

    const rimMesh = new THREE.Mesh(mergeGeometries(THREE, rimParts), matIron);
    rimMesh.castShadow = true;
    hoodGroup.add(rimMesh);

    const cornerSigns = [
      [1, 1],
      [-1, 1],
      [-1, -1],
      [1, -1]
    ];
    const ribGeoms = [];
    const rivetGeoms = [];
    const rivetTemplate = new THREE.SphereGeometry(0.011, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
    const dummyObj = new THREE.Object3D();
    const upAxis = new THREE.Vector3(0, 1, 0);

    for (const [sx, sz] of cornerSigns) {
      const cornerPts = [];
      for (let k = 0; k <= 7; k++) {
        const t = k / 7;
        const sc = 1.0 - 0.70 * Math.pow(t, 0.82);
        const w = lerpVal(0.28, 0.94, (sc - 0.30) / 0.70);
        const d = lerpVal(0.28, 0.78, (sc - 0.30) / 0.70);
        cornerPts.push(
          new THREE.Vector3(
            sx * (w * 0.5 - 0.010),
            baseY + skirtH + t * canopyH,
            centerZ + sz * (d * 0.5 - 0.010)
          )
        );
      }

      for (let k = 0; k < cornerPts.length - 1; k++) {
        const p0 = cornerPts[k];
        const p1 = cornerPts[k + 1];
        const segVec = p1.clone().sub(p0);
        const segLen = segVec.length() + 0.008;
        const mid = p0.clone().add(p1).multiplyScalar(0.5);

        const segBox = createBeveledBoxGeometry(THREE, 0.038, segLen, 0.012, 0.003, 1, 2.0);
        dummyObj.position.copy(mid);
        dummyObj.quaternion.setFromUnitVectors(upAxis, segVec.clone().normalize());
        const outAngle = Math.atan2(sx, sz);
        dummyObj.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(upAxis, outAngle));
        dummyObj.updateMatrix();
        segBox.applyMatrix4(dummyObj.matrix);
        ribGeoms.push(segBox);
      }

      for (let r = 0; r < 6; r++) {
        const rt = 0.08 + (r / 5) * 0.84;
        const sc = 1.0 - 0.70 * Math.pow(rt, 0.82);
        const w = lerpVal(0.28, 0.94, (sc - 0.30) / 0.70);
        const d = lerpVal(0.28, 0.78, (sc - 0.30) / 0.70);
        const rx = sx * (w * 0.5 + 0.002);
        const ry = baseY + skirtH + rt * canopyH;
        const rz = centerZ + sz * (d * 0.5 + 0.002);

        const outNorm = new THREE.Vector3(sx * 0.72, 0.34, sz * 0.72).normalize();
        const rv = rivetTemplate.clone();
        dummyObj.position.set(rx, ry, rz);
        dummyObj.quaternion.setFromUnitVectors(upAxis, outNorm);
        dummyObj.updateMatrix();
        rv.applyMatrix4(dummyObj.matrix);
        rivetGeoms.push(rv);
      }
    }
    rivetTemplate.dispose();

    const ribsAndRivetsMesh = new THREE.Mesh(
      mergeGeometries(THREE, [...ribGeoms, ...rivetGeoms]),
      matIron
    );
    ribsAndRivetsMesh.castShadow = true;
    hoodGroup.add(ribsAndRivetsMesh);

    const collarY = baseY + skirtH + canopyH - 0.01;
    const collarPts = [
      new THREE.Vector2(0.135, 0.0),
      new THREE.Vector2(0.185, 0.0),
      new THREE.Vector2(0.185, 0.026),
      new THREE.Vector2(0.162, 0.038),
      new THREE.Vector2(0.162, 0.072),
      new THREE.Vector2(0.174, 0.082),
      new THREE.Vector2(0.174, 0.092),
      new THREE.Vector2(0.138, 0.092)
    ];
    const collarGeom = new THREE.LatheGeometry(collarPts, 32);
    const collarMesh = new THREE.Mesh(collarGeom, matCast);
    collarMesh.position.set(0, collarY, centerZ);
    collarMesh.castShadow = true;
    hoodGroup.add(collarMesh);

    const damperShaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.009, 0.009, 0.24, 14),
      matIron
    );
    damperShaft.rotation.z = Math.PI * 0.5;
    damperShaft.position.set(0.19, collarY + 0.052, centerZ);
    damperShaft.castShadow = true;
    hoodGroup.add(damperShaft);

    const damperRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.028, 0.0065, 10, 22),
      matBrass
    );
    damperRing.scale.set(1.35, 0.82, 1.0);
    damperRing.position.set(0.325, collarY + 0.052, centerZ);
    damperRing.castShadow = true;
    hoodGroup.add(damperRing);

    const flueStartY = collarY + 0.085;
    const flueParts = [];
    for (let sec = 0; sec < 3; sec++) {
      const rBot = 0.145 - sec * 0.003;
      const rTop = 0.142 - sec * 0.003;
      const cyl = new THREE.CylinderGeometry(rTop, rBot, 0.525, 32, 1, false);
      cyl.translate(0, flueStartY + sec * 0.52 + 0.26, centerZ);
      flueParts.push(cyl);

      if (sec > 0) {
        const bead = new THREE.TorusGeometry(0.150 - sec * 0.002, 0.011, 12, 32);
        bead.rotateX(Math.PI * 0.5);
        bead.translate(0, flueStartY + sec * 0.52, centerZ);
        flueParts.push(bead);
      }
    }
    const flueMesh = new THREE.Mesh(mergeGeometries(THREE, flueParts), matCast);
    flueMesh.castShadow = true;
    flueMesh.receiveShadow = true;
    hoodGroup.add(flueMesh);

    // 背面チムニーブレスト前面（Z = -1.98 -> local Z = -1.78）へ固定する鉄バンド＆ステー金具2組
    const bracketParts = [];
    for (const by of [flueStartY + 0.52, flueStartY + 1.16]) {
      const band = new THREE.TorusGeometry(0.153, 0.009, 10, 32);
      band.rotateX(Math.PI * 0.5);
      band.translate(0, by, centerZ);
      bracketParts.push(band);

      for (const sx of [-0.13, 0.13]) {
        const stayLen = 1.62;
        const stay = new THREE.CylinderGeometry(0.010, 0.010, stayLen, 10);
        stay.rotateX(Math.PI * 0.5);
        stay.translate(sx, by, centerZ - stayLen * 0.5 - 0.10);
        bracketParts.push(stay);

        const wallPlate = createBeveledBoxGeometry(THREE, 0.08, 0.11, 0.022, 0.004, 1, 1.5);
        wallPlate.translate(sx, by, centerZ - stayLen - 0.10);
        bracketParts.push(wallPlate);
      }
    }
    const flueBracketsMesh = new THREE.Mesh(mergeGeometries(THREE, bracketParts), matIron);
    flueBracketsMesh.castShadow = true;
    hoodGroup.add(flueBracketsMesh);
  }

  return hoodGroup;
}

/**
 * 複合旋盤ベッド・研磨Vウェイ・親ねじ・段付き主軸台・心押台・60度超硬バイト台アセンブリ
 */
export function createLatheMachineAssembly(THREE, materials, cfg = {}) {
  const benchY = cfg.benchY ?? 0.92;
  const chuckX = cfg.chuckX ?? 1.18;
  const axisY = cfg.axisY ?? benchY + 0.41;
  const axisZ = cfg.axisZ ?? 0.08;

  const matCast = materials.MAT_CAST_IRON_ROUGH;
  const matWays = materials.MAT_POLISHED_STEEL_WAYS;
  const matIron = materials.MAT_FORGED_IRON;
  const matBrass = materials.MAT_MACHINED_BRASS;

  const rootGroup = new THREE.Group();

  const bedBotY = benchY + 0.125;
  const bedHeight = 0.16;
  const bedTopY = bedBotY + bedHeight;
  const bedCenterX = 1.57;
  const bedLen = 1.34;
  const bedDepth = 0.35;

  {
    const b = 0.010;
    const xL = bedCenterX - bedLen * 0.5 + b;
    const xR = bedCenterX + bedLen * 0.5 - b;

    const bedShape = new THREE.Shape();
    bedShape.moveTo(xL, benchY + b);
    bedShape.lineTo(xL + 0.20, benchY + b);
    bedShape.lineTo(xL + 0.22, bedBotY);
    bedShape.lineTo(xR - 0.22, bedBotY);
    bedShape.lineTo(xR - 0.20, benchY + b);
    bedShape.lineTo(xR, benchY + b);
    bedShape.lineTo(xR, bedTopY - b);
    bedShape.lineTo(xL, bedTopY - b);
    bedShape.closePath();

    const windowCenters = [1.29, 1.57, 1.85];
    for (const wx of windowCenters) {
      const hole = new THREE.Path();
      const hw = 0.095;
      const hBot = bedBotY + 0.026;
      const hArchY = bedTopY - 0.068;
      hole.moveTo(wx - hw, hBot);
      hole.lineTo(wx - hw, hArchY);
      hole.absarc(wx, hArchY, hw, Math.PI, 0, true);
      hole.lineTo(wx + hw, hBot);
      hole.closePath();
      bedShape.holes.push(hole);
    }

    const bedCore = new THREE.ExtrudeGeometry(bedShape, {
      depth: bedDepth - b * 2,
      bevelEnabled: true,
      bevelThickness: b,
      bevelSize: b,
      bevelSegments: 3,
      curveSegments: 14
    });
    bedCore.translate(0, 0, axisZ - (bedDepth - b * 2) * 0.5);

    const leftFlange = createBeveledBoxGeometry(THREE, 0.22, 0.045, 0.42, 0.008, 2, 1.4);
    leftFlange.translate(xL + 0.10, benchY + 0.0225, axisZ);
    const rightFlange = createBeveledBoxGeometry(THREE, 0.22, 0.045, 0.42, 0.008, 2, 1.4);
    rightFlange.translate(xR - 0.10, benchY + 0.0225, axisZ);

    const bedMesh = new THREE.Mesh(mergeGeometries(THREE, [bedCore, leftFlange, rightFlange]), matCast);
    bedMesh.castShadow = true;
    bedMesh.receiveShadow = true;
    rootGroup.add(bedMesh);

    const anchorGeoms = [];
    for (const fx of [xL + 0.10, xR - 0.10]) {
      for (const ox of [-0.072, 0.072]) {
        for (const oz of [-0.172, 0.172]) {
          const hex = createChamferedHexHeadGeometry(THREE, 0.014, 0.013, 1.0);
          hex.translate(fx + ox, benchY + 0.045, axisZ + oz);
          anchorGeoms.push(hex);
        }
      }
    }
    const anchorBoltsMesh = new THREE.Mesh(mergeGeometries(THREE, anchorGeoms), matIron);
    anchorBoltsMesh.castShadow = true;
    rootGroup.add(anchorBoltsMesh);
  }

  {
    const wayGeoms = [];
    for (const side of [-1, 1]) {
      const ws = new THREE.Shape();
      ws.moveTo(-0.026, 0.0);
      ws.lineTo(0.026, 0.0);
      ws.lineTo(0.026, 0.011);
      ws.lineTo(0.016, 0.011);
      ws.lineTo(0.003, 0.028);
      ws.lineTo(-0.003, 0.028);
      ws.lineTo(-0.016, 0.011);
      ws.lineTo(-0.026, 0.011);
      ws.closePath();

      const wg = new THREE.ExtrudeGeometry(ws, {
        depth: 1.30,
        bevelEnabled: true,
        bevelThickness: 0.002,
        bevelSize: 0.0015,
        bevelSegments: 2
      });
      wg.translate(0, 0, -0.65);
      wg.rotateY(Math.PI * 0.5);
      wg.translate(bedCenterX, bedTopY - 0.002, axisZ + side * 0.115);
      wayGeoms.push(wg);
    }
    const vWaysMesh = new THREE.Mesh(mergeGeometries(THREE, wayGeoms), matWays);
    vWaysMesh.castShadow = true;
    vWaysMesh.receiveShadow = true;
    rootGroup.add(vWaysMesh);
  }

  const screwY = bedTopY - 0.048;
  const screwZ = axisZ + 0.19;
  let leadscrewMesh = null;
  {
    const screwLen = 1.16;
    const rings = 88;
    const pts = [new THREE.Vector2(0.0, 0.0)];
    for (let i = 0; i <= rings; i++) {
      const t = i / rings;
      const y = t * screwLen;
      const wave = Math.sin(t * Math.PI * 2.0 * 44.0);
      const r = t < 0.04 || t > 0.96 ? 0.0135 : 0.0152 + (wave > 0 ? 0.0022 : -0.0024);
      pts.push(new THREE.Vector2(r, y));
    }
    pts.push(new THREE.Vector2(0.0, screwLen));

    const screwGeom = new THREE.LatheGeometry(pts, 24);
    screwGeom.translate(0, -screwLen * 0.5, 0);
    screwGeom.rotateZ(-Math.PI * 0.5);
    leadscrewMesh = new THREE.Mesh(screwGeom, matWays);
    leadscrewMesh.position.set(bedCenterX + 0.02, screwY, screwZ);
    leadscrewMesh.castShadow = true;
    rootGroup.add(leadscrewMesh);

    const pillowGeoms = [];
    const bushingGeoms = [];
    for (const bx of [bedCenterX - 0.54, bedCenterX + 0.58]) {
      const blk = createBeveledBoxGeometry(THREE, 0.046, 0.056, 0.052, 0.006, 2, 2.0);
      blk.translate(bx, screwY, screwZ - 0.008);
      pillowGeoms.push(blk);

      const bush = new THREE.CylinderGeometry(0.021, 0.021, 0.054, 20);
      bush.rotateZ(Math.PI * 0.5);
      bush.translate(bx, screwY, screwZ);
      bushingGeoms.push(bush);
    }
    const pillowMesh = new THREE.Mesh(mergeGeometries(THREE, pillowGeoms), matCast);
    pillowMesh.castShadow = true;
    rootGroup.add(pillowMesh);

    const bushMesh = new THREE.Mesh(mergeGeometries(THREE, bushingGeoms), matBrass);
    rootGroup.add(bushMesh);
  }

  {
    const hsX = chuckX - 0.16;
    const waySeatY = bedTopY + 0.012;

    const lowerBase = createBeveledBoxGeometry(THREE, 0.30, 0.11, 0.34, 0.014, 3, 1.4);
    lowerBase.translate(hsX, waySeatY + 0.045, axisZ);

    const archBevel = 0.022;
    const hwZ = 0.145 - archBevel;
    const y0 = waySeatY + 0.085;
    const yShoulder = axisY + 0.015;
    const coverShape = new THREE.Shape();
    coverShape.moveTo(-hwZ, y0);
    coverShape.lineTo(hwZ, y0);
    coverShape.lineTo(hwZ * 0.92, yShoulder);
    coverShape.absarc(0.0, yShoulder, hwZ * 0.92, 0, Math.PI, false);
    coverShape.closePath();

    const archCover = new THREE.ExtrudeGeometry(coverShape, {
      depth: 0.27 - archBevel * 2,
      bevelEnabled: true,
      bevelThickness: archBevel,
      bevelSize: archBevel,
      bevelSegments: 4,
      curveSegments: 20
    });
    archCover.translate(0, 0, -(0.27 - archBevel * 2) * 0.5);
    archCover.rotateY(Math.PI * 0.5);
    archCover.translate(hsX, 0, axisZ);

    const headstockCasting = new THREE.Mesh(mergeGeometries(THREE, [lowerBase, archCover]), matCast);
    headstockCasting.castShadow = true;
    headstockCasting.receiveShadow = true;
    rootGroup.add(headstockCasting);

    const nameplate = createBeveledBoxGeometry(THREE, 0.12, 0.052, 0.012, 0.003, 2, 2.5);
    nameplate.translate(hsX, axisY - 0.015, axisZ + 0.152);
    const oilCupPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.011, 0.0),
      new THREE.Vector2(0.014, 0.016),
      new THREE.Vector2(0.015, 0.024),
      new THREE.Vector2(0.0, 0.026)
    ];
    const oilCup = new THREE.LatheGeometry(oilCupPts, 16);
    oilCup.translate(hsX + 0.06, axisY + 0.142, axisZ);

    const flangePts = [
      new THREE.Vector2(0.075, 0.0),
      new THREE.Vector2(0.128, 0.0),
      new THREE.Vector2(0.128, 0.018),
      new THREE.Vector2(0.108, 0.026),
      new THREE.Vector2(0.108, 0.044),
      new THREE.Vector2(0.075, 0.044)
    ];
    const bearingFlange = new THREE.LatheGeometry(flangePts, 36);
    bearingFlange.rotateZ(-Math.PI * 0.5);
    bearingFlange.translate(hsX + 0.132, axisY, axisZ);

    const hsBrassMesh = new THREE.Mesh(mergeGeometries(THREE, [nameplate, oilCup]), matBrass);
    hsBrassMesh.castShadow = true;
    rootGroup.add(hsBrassMesh);

    const flangeMesh = new THREE.Mesh(bearingFlange, matWays);
    flangeMesh.castShadow = true;
    rootGroup.add(flangeMesh);
  }

  {
    const tsX = 2.16;
    const wayTop = bedTopY + 0.022;

    const tsBase = createBeveledBoxGeometry(THREE, 0.16, 0.055, 0.28, 0.008, 2, 1.6);
    tsBase.translate(tsX, wayTop + 0.022, axisZ);

    const tsRiserH = Math.max(0.06, axisY - (wayTop + 0.045));
    const tsRiser = createBeveledBoxGeometry(THREE, 0.13, tsRiserH, 0.14, 0.010, 2, 1.6);
    tsRiser.translate(tsX, wayTop + 0.045 + tsRiserH * 0.5, axisZ);

    const barrelPts = [
      new THREE.Vector2(0.046, -0.092),
      new THREE.Vector2(0.058, -0.088),
      new THREE.Vector2(0.055, -0.070),
      new THREE.Vector2(0.055, 0.070),
      new THREE.Vector2(0.058, 0.088),
      new THREE.Vector2(0.046, 0.092)
    ];
    const tsBarrel = new THREE.LatheGeometry(barrelPts, 28);
    tsBarrel.rotateZ(Math.PI * 0.5);
    tsBarrel.translate(tsX, axisY, axisZ);

    const tsCastMesh = new THREE.Mesh(mergeGeometries(THREE, [tsBase, tsRiser, tsBarrel]), matCast);
    tsCastMesh.castShadow = true;
    tsCastMesh.receiveShadow = true;
    rootGroup.add(tsCastMesh);

    const quillSpindle = new THREE.CylinderGeometry(0.026, 0.026, 0.045, 24);
    quillSpindle.rotateZ(Math.PI * 0.5);
    quillSpindle.translate(tsX - 0.105, axisY, axisZ);

    const liveCenterPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.022, 0.032),
      new THREE.Vector2(0.022, 0.042),
      new THREE.Vector2(0.0, 0.042)
    ];
    const centerTip = new THREE.LatheGeometry(liveCenterPts, 24);
    centerTip.rotateZ(-Math.PI * 0.5);
    centerTip.translate(tsX - 0.155, axisY, axisZ);

    const wheelX = tsX + 0.125;
    const wheelRim = new THREE.TorusGeometry(0.068, 0.010, 12, 28);
    wheelRim.rotateY(Math.PI * 0.5);
    wheelRim.translate(wheelX, axisY, axisZ);

    const wheelParts = [quillSpindle, centerTip, wheelRim];
    const hub = new THREE.CylinderGeometry(0.018, 0.018, 0.05, 18);
    hub.rotateZ(Math.PI * 0.5);
    hub.translate(wheelX - 0.018, axisY, axisZ);
    wheelParts.push(hub);

    for (let sp = 0; sp < 3; sp++) {
      const ang = (sp / 3) * Math.PI * 2.0;
      const spoke = new THREE.CylinderGeometry(0.0055, 0.0055, 0.065, 10);
      spoke.translate(0, 0.0325, 0);
      spoke.rotateX(ang);
      spoke.translate(wheelX, axisY, axisZ);
      wheelParts.push(spoke);
    }

    const gripPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.006, 0.004),
      new THREE.Vector2(0.010, 0.024),
      new THREE.Vector2(0.007, 0.040),
      new THREE.Vector2(0.0, 0.042)
    ];
    const wheelGrip = new THREE.LatheGeometry(gripPts, 14);
    wheelGrip.rotateZ(-Math.PI * 0.5);
    wheelGrip.translate(wheelX + 0.004, axisY + 0.066, axisZ);
    wheelParts.push(wheelGrip);

    const tsSteelMesh = new THREE.Mesh(mergeGeometries(THREE, wheelParts), matWays);
    tsSteelMesh.castShadow = true;
    rootGroup.add(tsSteelMesh);
  }

  const carriageVisualGroup = new THREE.Group();
  {
    const dropToWays = axisY - (bedTopY + 0.026);

    const saddleBase = createBeveledBoxGeometry(THREE, 0.16, 0.036, 0.24, 0.006, 2, 1.8);
    saddleBase.translate(0, -dropToWays + 0.012, -0.09);

    const crossSlide = createBeveledBoxGeometry(THREE, 0.125, dropToWays - 0.015, 0.175, 0.007, 2, 1.8);
    crossSlide.translate(0, -dropToWays * 0.5 + 0.005, -0.02);

    const apronPlate = createBeveledBoxGeometry(THREE, 0.15, 0.095, 0.026, 0.005, 2, 1.8);
    apronPlate.translate(0, -dropToWays - 0.028, 0.025);

    const saddleMesh = new THREE.Mesh(
      mergeGeometries(THREE, [saddleBase, crossSlide, apronPlate]),
      matCast
    );
    saddleMesh.castShadow = true;
    saddleMesh.receiveShadow = true;
    carriageVisualGroup.add(saddleMesh);

    const toolPost = createBeveledBoxGeometry(THREE, 0.076, 0.068, 0.088, 0.006, 2, 2.2);
    toolPost.translate(0, 0.008, -0.018);
    const clampScrewHead = createChamferedHexHeadGeometry(THREE, 0.015, 0.018, 1.0);
    clampScrewHead.translate(0, 0.042, -0.018);

    const insertClampScrew = new THREE.CylinderGeometry(0.0045, 0.0045, 0.008, 14);
    insertClampScrew.translate(0, 0.014, -0.105);

    const postBrassMesh = new THREE.Mesh(
      mergeGeometries(THREE, [toolPost, clampScrewHead, insertClampScrew]),
      matBrass
    );
    postBrassMesh.castShadow = true;
    carriageVisualGroup.add(postBrassMesh);

    const hwZ = 0.092;
    const hwY = -0.048;
    const hwRim = new THREE.TorusGeometry(0.046, 0.0075, 10, 26);
    hwRim.translate(0, hwY, hwZ);
    const hwHub = new THREE.CylinderGeometry(0.014, 0.014, 0.036, 16);
    hwHub.rotateX(Math.PI * 0.5);
    hwHub.translate(0, hwY, hwZ - 0.014);
    const hwParts = [hwRim, hwHub];
    for (let s = 0; s < 3; s++) {
      const a = (s / 3) * Math.PI * 2.0;
      const spk = new THREE.CylinderGeometry(0.0045, 0.0045, 0.044, 8);
      spk.translate(0, 0.022, 0);
      spk.rotateZ(a);
      spk.translate(0, hwY, hwZ);
      hwParts.push(spk);
    }
    const knobPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.0055, 0.004),
      new THREE.Vector2(0.0088, 0.022),
      new THREE.Vector2(0.0065, 0.034),
      new THREE.Vector2(0.0, 0.036)
    ];
    const hwKnob = new THREE.LatheGeometry(knobPts, 12);
    hwKnob.rotateX(Math.PI * 0.5);
    hwKnob.translate(0.0, hwY + 0.044, hwZ + 0.002);
    hwParts.push(hwKnob);

    const tipHalfAngle = Math.PI / 6;
    const tipLen = 0.034;
    const baseHalfW = Math.tan(tipHalfAngle) * tipLen;
    const vTip2D = new THREE.Shape();
    vTip2D.moveTo(0.0, 0.128);
    vTip2D.lineTo(baseHalfW, 0.128 - tipLen);
    vTip2D.lineTo(-baseHalfW, 0.128 - tipLen);
    vTip2D.closePath();
    const carbideInsert = new THREE.ExtrudeGeometry(vTip2D, {
      depth: 0.010,
      bevelEnabled: true,
      bevelThickness: 0.0012,
      bevelSize: 0.0012,
      bevelSegments: 2
    });
    carbideInsert.rotateX(-Math.PI * 0.5);
    carbideInsert.translate(0, 0.003, 0);
    hwParts.push(carbideInsert);

    const carriageSteelMesh = new THREE.Mesh(mergeGeometries(THREE, hwParts), matWays);
    carriageSteelMesh.castShadow = true;
    carriageVisualGroup.add(carriageSteelMesh);

    const toolShank = createBeveledBoxGeometry(THREE, 0.026, 0.026, 0.13, 0.0025, 2, 2.5);
    toolShank.translate(0, 0.0, -0.042);
    const shankMesh = new THREE.Mesh(toolShank, matIron);
    shankMesh.castShadow = true;
    carriageVisualGroup.add(shankMesh);
  }

  return {
    rootGroup,
    leadscrewMesh,
    carriageVisualGroup,
    bedTopY
  };
}

/**
 * 実3D螺旋コイルばね
 */
export function createHelicalCoilSpringGeometry(
  THREE,
  coilRadius = 0.022,
  wireRadius = 0.0046,
  turns = 4.5,
  freeLength = 0.062,
  pathSegs = 54,
  radialSegs = 10
) {
  const positions = [];
  const uvs = [];
  const indices = [];

  const centers = [];
  for (let i = 0; i <= pathSegs; i++) {
    const t = i / pathSegs;
    const ang = t * turns * Math.PI * 2.0;
    const endEase =
      t < 0.08 ? t * 0.35 : t > 0.92 ? 0.08 * 0.35 + 0.84 + (t - 0.92) * 0.35 : 0.08 * 0.35 + (t - 0.08);
    const normY = endEase / (0.84 + 0.16 * 0.35);
    centers.push(
      new THREE.Vector3(
        Math.cos(ang) * coilRadius,
        normY * freeLength,
        Math.sin(ang) * coilRadius
      )
    );
  }

  const tangent = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const binormal = new THREE.Vector3();

  for (let i = 0; i <= pathSegs; i++) {
    const pPrev = centers[Math.max(0, i - 1)];
    const pNext = centers[Math.min(pathSegs, i + 1)];
    tangent.subVectors(pNext, pPrev).normalize();

    const c = centers[i];
    normal.set(c.x, 0, c.z).normalize();
    binormal.crossVectors(tangent, normal).normalize();
    normal.crossVectors(binormal, tangent).normalize();

    for (let j = 0; j <= radialSegs; j++) {
      const th = (j / radialSegs) * Math.PI * 2.0;
      const cosT = Math.cos(th);
      const sinT = Math.sin(th);
      positions.push(
        c.x + (normal.x * cosT + binormal.x * sinT) * wireRadius,
        c.y + (normal.y * cosT + binormal.y * sinT) * wireRadius,
        c.z + (normal.z * cosT + binormal.z * sinT) * wireRadius
      );
      uvs.push((i / pathSegs) * turns, j / radialSegs);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < pathSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = (i + 1) * stride + j;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const startCenterIdx = positions.length / 3;
  positions.push(centers[0].x, centers[0].y, centers[0].z);
  uvs.push(0, 0.5);
  for (let j = 0; j < radialSegs; j++) {
    indices.push(startCenterIdx, j, j + 1);
  }

  const endRingOff = pathSegs * stride;
  const endCenterIdx = positions.length / 3;
  const cEnd = centers[pathSegs];
  positions.push(cEnd.x, cEnd.y, cEnd.z);
  uvs.push(1, 0.5);
  for (let j = 0; j < radialSegs; j++) {
    indices.push(endCenterIdx, endRingOff + j + 1, endRingOff + j);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * 不規則凹凸マウンド
 */
export function createIrregularMoundGeometry(
  THREE,
  rx = 0.30,
  ry = 0.11,
  rz = 0.26,
  segsW = 36,
  segsH = 20,
  amp = 0.24
) {
  const geom = new THREE.SphereGeometry(1.0, segsW, segsH, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const pos = geom.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    const nx = pos.getX(i);
    const ny = pos.getY(i);
    const nz = pos.getZ(i);

    const n1 = Math.sin(nx * 5.3 + nz * 4.1 + 0.7) * Math.cos(ny * 6.2 - nx * 3.7 + 1.4);
    const n2 =
      Math.sin(nx * 11.7 - ny * 8.9 + nz * 9.3) * 0.52 +
      Math.cos(nz * 15.1 + nx * 12.4 - ny * 7.3) * 0.34;
    const lump = (n1 * 0.62 + n2 * 0.38) * amp;

    const heightWeight = clampVal((ny + 0.12) / 0.65, 0.15, 1.0);
    const disp = 1.0 + lump * heightWeight;

    pos.setXYZ(
      i,
      nx * rx * disp,
      Math.max(-0.01 * ry, ny * ry * (1.0 + lump * 0.85)),
      nz * rz * disp
    );
  }

  geom.computeVertexNormals();
  return geom;
}

/**
 * 鍛冶ハンマーヘッドと曲線オーク柄
 */
export function createHammerPartsGeometry(THREE) {
  const headPts = [
    new THREE.Vector2(0.0, -0.105),
    new THREE.Vector2(0.038, -0.100),
    new THREE.Vector2(0.047, -0.084),
    new THREE.Vector2(0.047, -0.036),
    new THREE.Vector2(0.036, -0.018),
    new THREE.Vector2(0.045, 0.0),
    new THREE.Vector2(0.036, 0.022),
    new THREE.Vector2(0.044, 0.050),
    new THREE.Vector2(0.024, 0.102),
    new THREE.Vector2(0.0, 0.106)
  ];
  const headGeom = new THREE.LatheGeometry(headPts, 16);
  headGeom.rotateX(Math.PI * 0.5);

  const handlePts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.023, 0.015),
    new THREE.Vector2(0.025, 0.09),
    new THREE.Vector2(0.019, 0.24),
    new THREE.Vector2(0.022, 0.39),
    new THREE.Vector2(0.017, 0.45),
    new THREE.Vector2(0.0, 0.46)
  ];
  const handleGeom = new THREE.LatheGeometry(handlePts, 24);
  handleGeom.rotateZ(Math.PI * 0.5);

  return { headGeom, handleGeom };
}

/**
 * 真鍮の旋削切粉受け皿
 */
export function createBrassChipTrayGeometry(THREE) {
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.24, 0.0),
    new THREE.Vector2(0.275, 0.016),
    new THREE.Vector2(0.305, 0.068),
    new THREE.Vector2(0.332, 0.076),
    new THREE.Vector2(0.332, 0.085),
    new THREE.Vector2(0.296, 0.076),
    new THREE.Vector2(0.265, 0.026),
    new THREE.Vector2(0.225, 0.013),
    new THREE.Vector2(0.0, 0.013)
  ];
  const geom = new THREE.LatheGeometry(pts, 48);
  geom.scale(1.32, 1.0, 0.90);
  geom.computeVertexNormals();
  return geom;
}

/**
 * 金属旋削スパイラルリボン切粉
 */
export function createMetalRibbonCoilGeometry(THREE) {
  const steps = 26;
  const turns = 1.85;
  const ribbonWidth = 0.015;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const ang = t * turns * Math.PI * 2.0;
    const r = 0.013 + t * 0.011;
    const zBase = (t - 0.5) * 0.044;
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
 * 焼き入れ冷却水桶の樽形状（内底高さ Y = 0.10m で水面下の深さと沈殿スケールが透けて見える2層水深設計）
 */
export function createWoodenBarrelGeometry(THREE) {
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.29, 0.0),
    new THREE.Vector2(0.34, 0.22),
    new THREE.Vector2(0.35, 0.45),
    new THREE.Vector2(0.32, 0.68),
    new THREE.Vector2(0.292, 0.68),
    new THREE.Vector2(0.312, 0.45),
    new THREE.Vector2(0.268, 0.10),
    new THREE.Vector2(0.0, 0.10)
  ];
  const geom = new THREE.LatheGeometry(pts, 40);
  geom.computeVertexNormals();
  return geom;
}

// ============================================================================
// 4ゾーン工房道具群の非素図形ジオメトリ生成ヘルパー（素の細いCylinder/Torus棒を完全廃止）
// ============================================================================

/**
 * カシメ鋲ボス（厚さ0.022m）と肉厚鍛造顎を持つ鍛冶ヤットコ3種（'bolt' | 'box' | 'flat'）
 */
export function createBlacksmithTongsGeometry(THREE, jawStyle = 'bolt', totalLength = 0.50) {
  const parts = [];
  const bossY = totalLength * 0.34;
  const reinLen = totalLength - (totalLength - bossY);

  // カシメ鋲ヒンジボス（厚さ0.022m の重厚な平丸鍛造ボス＋半球リベット頭）
  const boss = createBeveledBoxGeometry(THREE, 0.036, 0.042, 0.022, 0.006, 2, 3.0);
  boss.translate(0, bossY, 0);
  parts.push(boss);

  const rivetPts = [
    new THREE.Vector2(0.0, -0.015),
    new THREE.Vector2(0.010, -0.014),
    new THREE.Vector2(0.010, 0.014),
    new THREE.Vector2(0.0, 0.015)
  ];
  const rivet = new THREE.LatheGeometry(rivetPts, 14);
  rivet.rotateX(Math.PI * 0.5);
  rivet.translate(0, bossY, 0);
  parts.push(rivet);

  // 左右非対称に交差して伸びるテーパー鍛造レイン（握り柄2本、末端は小さな球状返し）
  for (const side of [-1, 1]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.008, bossY - 0.01, side * 0.004),
      new THREE.Vector3(side * 0.024, bossY * 0.52, side * 0.002),
      new THREE.Vector3(side * 0.032, 0.04, 0),
      new THREE.Vector3(side * 0.026, 0.0, 0)
    ]);
    const rein = new THREE.TubeGeometry(curve, 14, 0.0068, 8, false);
    parts.push(rein);

    const endKnob = new THREE.SphereGeometry(0.009, 10, 8);
    endKnob.translate(side * 0.026, 0.0, 0);
    parts.push(endKnob);
  }

  // 種類別に明確にシルエットが異なる肉厚鍛造顎（bossY から上端 totalLength へ）
  const jawLen = totalLength - bossY;
  if (jawStyle === 'bolt') {
    // 丸棒・ボルト軸抱え用の湾曲ダイヤモンド顎
    for (const side of [-1, 1]) {
      const jc = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.009, bossY + 0.015, 0),
        new THREE.Vector3(side * 0.038, bossY + jawLen * 0.48, 0),
        new THREE.Vector3(side * 0.016, bossY + jawLen * 0.92, 0)
      ]);
      parts.push(new THREE.TubeGeometry(jc, 12, 0.0095, 8, false));
    }
  } else if (jawStyle === 'box') {
    // 六角頭を抱え込むL字フランジ付きボックス顎
    for (const side of [-1, 1]) {
      const cheek = createBeveledBoxGeometry(THREE, 0.014, jawLen * 0.88, 0.024, 0.0025, 1, 3.0);
      cheek.rotateZ(-side * 0.06);
      cheek.translate(side * 0.020, bossY + jawLen * 0.48, 0);
      parts.push(cheek);

      const lip = createBeveledBoxGeometry(THREE, 0.018, 0.022, 0.028, 0.0025, 1, 3.0);
      lip.translate(side * 0.014, bossY + jawLen * 0.88, 0);
      parts.push(lip);
    }
  } else {
    // 肉厚テーパー平口顎
    for (const side of [-1, 1]) {
      const flatJaw = createBeveledBoxGeometry(THREE, 0.013, jawLen * 0.86, 0.026, 0.0025, 1, 3.0);
      flatJaw.translate(side * 0.008, bossY + jawLen * 0.46, 0);
      parts.push(flatJaw);
    }
  }

  // 原点を顎首付近(吊り下げフック点)に合わせる
  const merged = mergeGeometries(THREE, parts);
  merged.translate(0, -bossY - 0.02, 0);
  return merged;
}

/**
 * 先端L字鈎＋ねじり角軸＋吊り輪を持つ火かき棒（ポーカー 0.58m）
 */
export function createFirePokerGeometry(THREE, length = 0.58) {
  const parts = [];
  // ねじり角鋼シャフト（8角断面でツイスト）
  const shaft = new THREE.CylinderGeometry(0.0075, 0.0085, length - 0.08, 6, 16);
  const pos = shaft.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const tw = y * 16.0;
    const c = Math.cos(tw);
    const s = Math.sin(tw);
    pos.setXYZ(i, x * c - z * s, y, x * s + z * c);
  }
  shaft.computeVertexNormals();
  shaft.translate(0, -(length - 0.08) * 0.5 - 0.03, 0);
  parts.push(shaft);

  // 上端の鍛造アイリング持ち手
  const ring = new THREE.TorusGeometry(0.026, 0.007, 10, 20);
  ring.translate(0, 0.0, 0);
  parts.push(ring);

  // 下端のL字火かき爪＋槍先スパイク
  const rakeHook = createBeveledBoxGeometry(THREE, 0.075, 0.014, 0.016, 0.003, 1, 3.0);
  rakeHook.rotateZ(-0.18);
  rakeHook.translate(0.034, -(length - 0.045), 0);
  parts.push(rakeHook);

  const spike = new THREE.ConeGeometry(0.009, 0.042, 6);
  spike.rotateX(Math.PI);
  spike.translate(0, -length + 0.01, 0);
  parts.push(spike);

  return mergeGeometries(THREE, parts);
}

/**
 * 切り株脇ホルダ用の八角胴ホットチゼル（タガネ）＆片手ボールピーンハンマー
 */
export function createStumpSideToolsParts(THREE) {
  // 1. 八角胴ホットチゼル（頭部に打撃マッシュルーム膨らみ、下端に扁平刃先）
  const chiselPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.019, 0.004),
    new THREE.Vector2(0.015, 0.018),
    new THREE.Vector2(0.016, 0.16),
    new THREE.Vector2(0.012, 0.24),
    new THREE.Vector2(0.0, 0.245)
  ];
  const chiselBody = new THREE.LatheGeometry(chiselPts, 8);
  chiselBody.rotateX(Math.PI); // 頭を上に、先端を下に
  const chiselBit = createBeveledBoxGeometry(THREE, 0.032, 0.065, 0.009, 0.002, 1, 3.0);
  chiselBit.translate(0, -0.24, 0);
  const chiselGeom = mergeGeometries(THREE, [chiselBody, chiselBit]);

  // 2. 片手ボールピーンハンマー（LatheGeometry 球頭＋くびれ首＋平打面、曲線木柄）
  const bpHeadPts = [
    new THREE.Vector2(0.0, -0.058),
    new THREE.Vector2(0.015, -0.055),
    new THREE.Vector2(0.020, -0.042), // ボールピーン半球
    new THREE.Vector2(0.014, -0.024), // くびれ首
    new THREE.Vector2(0.022, -0.008),
    new THREE.Vector2(0.022, 0.016),
    new THREE.Vector2(0.016, 0.028),
    new THREE.Vector2(0.022, 0.048), // 平打面
    new THREE.Vector2(0.019, 0.054),
    new THREE.Vector2(0.0, 0.055)
  ];
  const bpHeadGeom = new THREE.LatheGeometry(bpHeadPts, 18);
  bpHeadGeom.rotateZ(Math.PI * 0.5);

  const bpHandlePts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.016, 0.010),
    new THREE.Vector2(0.018, 0.065),
    new THREE.Vector2(0.013, 0.195),
    new THREE.Vector2(0.015, 0.295),
    new THREE.Vector2(0.0, 0.310)
  ];
  const bpHandleGeom = new THREE.LatheGeometry(bpHandlePts, 18);
  bpHandleGeom.translate(0, -0.285, 0);

  return { chiselGeom, bpHeadGeom, bpHandleGeom };
}

/**
 * ゾーン1（切断・計測ラック）用：鋼製直角曲尺、真鍮ヒンジ大型ディバイダ、ケガキ針、木柄ヤスリ2種
 */
export function createMeasuringRackToolsParts(THREE) {
  const steelParts = [];
  const brassParts = [];
  const woodParts = [];

  // 1. 鋼製直角曲尺（L字フレーミングスクエア 0.34m × 0.22m, x = -0.32）
  {
    const sq = new THREE.Shape();
    sq.moveTo(0, 0);
    sq.lineTo(0.22, 0);
    sq.lineTo(0.22, -0.032);
    sq.lineTo(0.036, -0.032);
    sq.lineTo(0.036, -0.34);
    sq.lineTo(0, -0.34);
    sq.closePath();

    const hangHole = new THREE.Path();
    hangHole.absarc(0.018, -0.018, 0.006, 0, Math.PI * 2, true);
    sq.holes.push(hangHole);

    const sqGeom = new THREE.ExtrudeGeometry(sq, {
      depth: 0.004,
      bevelEnabled: true,
      bevelThickness: 0.0007,
      bevelSize: 0.0007,
      bevelSegments: 1
    });
    sqGeom.rotateZ(-0.08);
    sqGeom.translate(-0.35, 0.16, 0.028);
    steelParts.push(sqGeom);
  }

  // 2. 真鍮ヒンジ付き大型ディバイダコンパス（長さ0.36m, x = -0.04）
  {
    const cx = -0.04;
    const cy = 0.16;
    for (const side of [-1, 1]) {
      const legShape = new THREE.Shape();
      legShape.moveTo(-0.011, 0);
      legShape.lineTo(0.011, 0);
      legShape.lineTo(0.0022, -0.35);
      legShape.lineTo(-0.0015, -0.35);
      legShape.closePath();
      const leg = new THREE.ExtrudeGeometry(legShape, {
        depth: 0.006,
        bevelEnabled: true,
        bevelThickness: 0.001,
        bevelSize: 0.001,
        bevelSegments: 1
      });
      leg.rotateZ(side * 0.15);
      leg.translate(cx, cy, 0.028);
      steelParts.push(leg);
    }

    const hingePts = [
      new THREE.Vector2(0.0, -0.010),
      new THREE.Vector2(0.022, -0.009),
      new THREE.Vector2(0.022, 0.009),
      new THREE.Vector2(0.0, 0.010)
    ];
    const hinge = new THREE.LatheGeometry(hingePts, 18);
    hinge.rotateX(Math.PI * 0.5);
    hinge.translate(cx, cy, 0.031);
    brassParts.push(hinge);

    const wingArc = new THREE.TorusGeometry(0.11, 0.0045, 8, 20, 0.58);
    wingArc.rotateZ(-Math.PI * 0.5 - 0.29);
    wingArc.translate(cx, cy - 0.02, 0.034);
    brassParts.push(wingArc);
  }

  // 3. ケガキ針（木球柄＋真鍮口金＋鋭利テーパー鋼針, x = +0.14）
  {
    const sx = 0.14;
    const needlePts = [
      new THREE.Vector2(0.0008, -0.19),
      new THREE.Vector2(0.0042, -0.04),
      new THREE.Vector2(0.0048, 0.0)
    ];
    const needle = new THREE.LatheGeometry(needlePts, 12);
    needle.translate(sx, 0.07, 0.030);
    steelParts.push(needle);

    const fer = new THREE.CylinderGeometry(0.0075, 0.0065, 0.018, 14);
    fer.translate(sx, 0.079, 0.030);
    brassParts.push(fer);

    const bulbPts = [
      new THREE.Vector2(0.007, 0.0),
      new THREE.Vector2(0.016, 0.024),
      new THREE.Vector2(0.019, 0.052),
      new THREE.Vector2(0.012, 0.072),
      new THREE.Vector2(0.0, 0.076)
    ];
    const bulb = new THREE.LatheGeometry(bulbPts, 16);
    bulb.translate(sx, 0.088, 0.030);
    woodParts.push(bulb);
  }

  // 4. 木柄ヤスリ2本（平ヤスリ x = +0.25、丸ヤスリ x = +0.34、異なる柄長・傾き）
  const fileSpecs = [
    { x: 0.25, isRound: false, bladeL: 0.27, gripL: 0.115, tilt: 0.03 },
    { x: 0.34, isRound: true, bladeL: 0.23, gripL: 0.098, tilt: -0.04 }
  ];
  for (const fs of fileSpecs) {
    let blade;
    if (fs.isRound) {
      const rPts = [
        new THREE.Vector2(0.0025, -fs.bladeL),
        new THREE.Vector2(0.0075, -0.03),
        new THREE.Vector2(0.0065, 0.0)
      ];
      blade = new THREE.LatheGeometry(rPts, 14);
    } else {
      blade = createBeveledBoxGeometry(THREE, 0.026, fs.bladeL, 0.0065, 0.0012, 1, 3.0);
      blade.translate(0, -fs.bladeL * 0.5, 0);
    }
    blade.rotateZ(fs.tilt);
    blade.translate(fs.x, 0.06, 0.030);
    steelParts.push(blade);

    const fer = new THREE.CylinderGeometry(0.010, 0.009, 0.018, 14);
    fer.rotateZ(fs.tilt);
    fer.translate(fs.x, 0.069, 0.030);
    brassParts.push(fer);

    const gPts = [
      new THREE.Vector2(0.009, 0.0),
      new THREE.Vector2(0.015, fs.gripL * 0.25),
      new THREE.Vector2(0.018, fs.gripL * 0.62),
      new THREE.Vector2(0.013, fs.gripL * 0.92),
      new THREE.Vector2(0.0, fs.gripL)
    ];
    const grip = new THREE.LatheGeometry(gPts, 16);
    grip.rotateZ(fs.tilt);
    grip.translate(fs.x, 0.078, 0.030);
    woodParts.push(grip);
  }

  return {
    steelGeom: mergeGeometries(THREE, steelParts),
    brassGeom: mergeGeometries(THREE, brassParts),
    woodGeom: mergeGeometries(THREE, woodParts)
  };
}

/**
 * ゾーン3（窓台）用：真鍮製長口オイラー（油差し）＋ 扇形に開いたねじピッチゲージ束
 */
export function createBrassThumbOilerParts(THREE) {
  // ドーム胴（半径0.048m）＋口金ネジ首
  const canPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.048, 0.0),
    new THREE.Vector2(0.049, 0.010),
    new THREE.Vector2(0.045, 0.032),
    new THREE.Vector2(0.028, 0.052),
    new THREE.Vector2(0.013, 0.058),
    new THREE.Vector2(0.015, 0.070),
    new THREE.Vector2(0.009, 0.072)
  ];
  const canBody = new THREE.LatheGeometry(canPts, 28);

  // 湾曲細口ノズル（長さ0.15m）
  const spoutCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.0, 0.070, 0.0),
    new THREE.Vector3(0.018, 0.118, 0.0),
    new THREE.Vector3(0.058, 0.165, 0.0),
    new THREE.Vector3(0.104, 0.192, 0.0)
  ]);
  const spout = new THREE.TubeGeometry(spoutCurve, 16, 0.0038, 10, false);

  // 親指プッシュレバー＆取っ手リング
  const handleLoop = new THREE.TorusGeometry(0.022, 0.0038, 8, 18, Math.PI * 1.35);
  handleLoop.rotateZ(-Math.PI * 0.65);
  handleLoop.translate(-0.048, 0.028, 0);

  const thumbLever = createBeveledBoxGeometry(THREE, 0.036, 0.004, 0.014, 0.001, 1, 4.0);
  thumbLever.rotateZ(-0.28);
  thumbLever.translate(-0.032, 0.054, 0);

  return mergeGeometries(THREE, [canBody, spout, handleLoop, thumbLever]);
}

/**
 * 窓台用：2層透過の切削油ガラス瓶（角瓶 / 丸瓶、内部琥珀オイル液柱＋コルク栓）
 */
export function createOilGlassBottleParts(THREE, isSquare = true, height = 0.19) {
  const bodyH = height * 0.68;
  const rOuter = isSquare ? 0.037 : 0.035;
  const segs = isSquare ? 4 : 26;

  const glassPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(rOuter * 0.94, 0.0),
    new THREE.Vector2(rOuter, 0.012),
    new THREE.Vector2(rOuter, bodyH * 0.86),
    new THREE.Vector2(rOuter * 0.42, bodyH + height * 0.12),
    new THREE.Vector2(rOuter * 0.36, height * 0.94),
    new THREE.Vector2(rOuter * 0.45, height * 0.97),
    new THREE.Vector2(rOuter * 0.45, height),
    new THREE.Vector2(rOuter * 0.28, height)
  ];
  const glassGeom = new THREE.LatheGeometry(glassPts, segs);
  if (isSquare) glassGeom.rotateY(Math.PI * 0.25);

  // 7割の高さまで満たされた内部の琥珀色オイル液柱
  const oilTop = bodyH * 0.78;
  const rOil = rOuter * 0.83;
  const oilPts = [
    new THREE.Vector2(0.0, 0.008),
    new THREE.Vector2(rOil, 0.010),
    new THREE.Vector2(rOil, oilTop),
    new THREE.Vector2(0.0, oilTop)
  ];
  const oilGeom = new THREE.LatheGeometry(oilPts, segs);
  if (isSquare) oilGeom.rotateY(Math.PI * 0.25);

  // テーパーコルク栓
  const corkPts = [
    new THREE.Vector2(0.0, height * 0.88),
    new THREE.Vector2(rOuter * 0.27, height * 0.88),
    new THREE.Vector2(rOuter * 0.35, height + 0.022),
    new THREE.Vector2(0.0, height + 0.023)
  ];
  const corkGeom = new THREE.LatheGeometry(corkPts, 16);

  return { glassGeom, oilGeom, corkGeom };
}

/**
 * 窓台用：真鍮ケースから5枚の鋸歯ゲージ刃が扇状に開いた立体ねじピッチゲージ束
 */
export function createScrewPitchGaugeParts(THREE) {
  const caseParts = [];
  const leafParts = [];

  for (const sy of [0.0, 0.014]) {
    const plate = createBeveledBoxGeometry(THREE, 0.072, 0.003, 0.022, 0.0007, 1, 4.0);
    plate.translate(0, sy + 0.0015, 0);
    caseParts.push(plate);
  }
  const pivotPin = new THREE.CylinderGeometry(0.004, 0.004, 0.020, 12);
  pivotPin.translate(0.028, 0.0085, 0);
  caseParts.push(pivotPin);

  // 5枚の鋸歯ピッチゲージリーフを扇形に展開
  for (let i = 0; i < 5; i++) {
    const ang = 0.32 + i * 0.24;
    const ls = new THREE.Shape();
    ls.moveTo(0, -0.007);
    ls.lineTo(0.056, -0.006);
    ls.lineTo(0.058, 0.004);
    for (let t = 0; t < 6; t++) {
      const lx = 0.054 - t * 0.007;
      ls.lineTo(lx - 0.0035, 0.0085);
      ls.lineTo(lx - 0.007, 0.0045);
    }
    ls.lineTo(0, 0.007);
    ls.closePath();

    const leaf = new THREE.ExtrudeGeometry(ls, {
      depth: 0.0014,
      bevelEnabled: false
    });
    leaf.rotateX(Math.PI * 0.5);
    leaf.rotateY(ang);
    leaf.translate(0.028, 0.004 + i * 0.0020, 0);
    leafParts.push(leaf);
  }

  return {
    brassCaseGeom: mergeGeometries(THREE, caseParts),
    steelLeavesGeom: mergeGeometries(THREE, leafParts)
  };
}

/**
 * ゾーン4（右袖壁木棚）用：T字タップハンドル＆丸ダイスホルダー（全長0.34m）＋ 革の鍛冶エプロン曲面メッシュ
 */
export function createTapDieStockGeometry(THREE) {
  const parts = [];
  // 中央丸ダイスホルダー枠（貫通丸ボア付き）
  const ds = new THREE.Shape();
  ds.absarc(0, 0, 0.036, 0, Math.PI * 2, false);
  const dh = new THREE.Path();
  dh.absarc(0, 0, 0.016, 0, Math.PI * 2, true);
  ds.holes.push(dh);

  const dieRing = new THREE.ExtrudeGeometry(ds, {
    depth: 0.018,
    bevelEnabled: true,
    bevelThickness: 0.0025,
    bevelSize: 0.0025,
    bevelSegments: 2,
    curveSegments: 24
  });
  dieRing.rotateX(Math.PI * 0.5);
  dieRing.translate(0, 0.020, 0);
  parts.push(dieRing);

  // 両側の段付きローレット握り棒（全長0.34m）
  for (const side of [-1, 1]) {
    const armPts = [
      new THREE.Vector2(0.008, 0.034),
      new THREE.Vector2(0.007, 0.075),
      new THREE.Vector2(0.011, 0.085),
      new THREE.Vector2(0.011, 0.162),
      new THREE.Vector2(0.008, 0.168),
      new THREE.Vector2(0.0, 0.170)
    ];
    const arm = new THREE.LatheGeometry(armPts, 16);
    arm.rotateZ(-side * Math.PI * 0.5);
    arm.translate(0, 0.011, 0);
    parts.push(arm);
  }

  return mergeGeometries(THREE, parts);
}

/**
 * 棚下の木釘に掛けられた革の鍛冶エプロン（胸当て＋裾ドレープ襞＋首掛け紐の緩やかな曲面立体）
 */
export function createDrapedLeatherApronGeometry(THREE) {
  const segsU = 16;
  const segsV = 22;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let iv = 0; iv <= segsV; iv++) {
    const v = iv / segsV; // 0(胸当て上端) .. 1(裾下端)
    // 上部の胸当ては幅0.22m、腰から裾は幅0.44mへ自然に広がる鍛冶エプロン輪郭
    const halfW = v < 0.34 ? lerpVal(0.11, 0.21, v / 0.34) : lerpVal(0.21, 0.23, (v - 0.34) / 0.66);
    const y = -v * 0.78;

    for (let iu = 0; iu <= segsU; iu++) {
      const u = iu / segsU;
      const sn = (u - 0.5) * 2.0; // -1 .. +1
      const z = sn * halfW;
      // 重力で中央と縦ドレープ襞が緩やかに膨らむ厚み曲面 (-X 室内側へ浮く)
      const drapeFold =
        Math.cos(sn * Math.PI * 0.5) * (0.024 + 0.022 * Math.sin(v * Math.PI)) +
        Math.sin(sn * Math.PI * 2.5) * 0.009 * v;
      positions.push(-drapeFold, y, z);
      uvs.push(u, 1.0 - v);
    }
  }

  const stride = segsU + 1;
  // 裏表の板厚 0.0045m を持つ閉曲面または両面対応オフセット層
  const backOffset = positions.length / 3;
  for (let i = 0; i < backOffset; i++) {
    positions.push(positions[i * 3] + 0.0045, positions[i * 3 + 1], positions[i * 3 + 2]);
    uvs.push(uvs[i * 2], uvs[i * 2 + 1]);
  }

  for (let iv = 0; iv < segsV; iv++) {
    for (let iu = 0; iu < segsU; iu++) {
      const a = iv * stride + iu;
      const b = a + 1;
      const c = (iv + 1) * stride + iu;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);

      const ba = backOffset + a;
      const bb = backOffset + b;
      const bc = backOffset + c;
      const bd = backOffset + d;
      indices.push(ba, bc, bb, bb, bc, bd);
    }
  }

  const bodyGeom = new THREE.BufferGeometry();
  bodyGeom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  bodyGeom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  bodyGeom.setIndex(indices);
  bodyGeom.computeVertexNormals();

  // 木釘に掛かる首ストラップループ
  const strapCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.015, -0.01, -0.095),
    new THREE.Vector3(-0.022, 0.09, -0.055),
    new THREE.Vector3(-0.012, 0.145, 0.0),
    new THREE.Vector3(-0.022, 0.09, 0.055),
    new THREE.Vector3(-0.015, -0.01, 0.095)
  ]);
  const strapGeom = new THREE.TubeGeometry(strapCurve, 18, 0.0065, 8, false);

  return mergeGeometries(THREE, [bodyGeom, strapGeom]);
}
