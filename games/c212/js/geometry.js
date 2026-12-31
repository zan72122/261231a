/**
 * js/geometry.js
 * 高精細3D鍛冶・旋削ジオメトリ生成モジュール（Three.js r128完全準拠）
 * - 法線基準ワールド実寸Box UV投影 & 大域汚し頂点カラー分割ボックス
 * - 黒皮 vs 白銀切削新生面の頂点カラー分離（丸棒Vノッチ・7点プロファイル螺旋ねじ山・鍛造六角頭）
 * - 脱・素図形の設備群（中空板金リベット炉フード、90度V溝鋳鉄Vブロック、2素材アンビル、
 *   肉抜き鋳鉄ベッド＋研磨Vウェイ＋親ねじ＋心押台＋60度超硬バイト旋盤、実3D螺旋コイルばね、不規則凹凸マウンド）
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
  const nonIndexed = geometries.map((g) => (g.index ? g.toNonIndexed() : g));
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
    const pos = g.attributes.position.array;
    positions.set(pos, offset3);

    if (!g.attributes.normal) g.computeVertexNormals();
    const norm = g.attributes.normal.array;
    normals.set(norm, offset3);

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
 * 法線基準ワールドスケール直交Box UV投影（斜め歪み (x+z)*0.85 を根絶）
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
      // 上下面：木目がX軸（長手方向）へ真っ直ぐ流れる
      u = x * uvScale + uvOffsetU;
      v = z * uvScale + uvOffsetV;
    } else if (az >= ax) {
      // 前後面
      u = x * uvScale + uvOffsetU;
      v = y * uvScale + uvOffsetV;
    } else {
      // 左右側面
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
  geom.computeVertexNormals();
  applyNormalWorldBoxUV(THREE, geom, uvScale, uvOffsetU, uvOffsetV);
  return geom;
}

/**
 * 大域汚し頂点カラー用の分割ボックス生成関数（壁面の煤・湿気や作業台4枚板の焦げ・油染み焼き込み用）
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

  // 角・稜線へのシームレスな微小面取り変形（座標値のみに依存させるため面境界の割れゼロ）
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
 * 本物の面取り鍛造六角ボルト頭部（60分割×10段リング＋首下Rフィレット＋天面皿状ディンプル＋稜線頂点カラー）
 */
export function createChamferedHexHeadGeometry(
  THREE,
  headRadius = 0.09,
  headHeight = 0.06,
  hexCrispness = 1.0
) {
  const radialSegs = 60;
  const rings = [
    { t: 0.00, flange: 0.80, coneScale: 0.80, edgeBoost: 0.15 }, // 1. 首下付け根R開始
    { t: 0.05, flange: 0.90, coneScale: 0.91, edgeBoost: 0.25 }, // 2. 首下Rフィレット中腹
    { t: 0.11, flange: 0.97, coneScale: 0.99, edgeBoost: 0.42 }, // 3. ワッシャーフランジ座面
    { t: 0.17, flange: 1.00, coneScale: 1.06, edgeBoost: 0.55 }, // 4. 六角下端ベベル
    { t: 0.45, flange: 1.00, coneScale: 1.13, edgeBoost: 0.28 }, // 5. 六角胴中央
    { t: 0.74, flange: 1.00, coneScale: 1.09, edgeBoost: 0.72 }, // 6. 上部チャンファー開始稜線
    { t: 0.85, flange: 1.00, coneScale: 0.96, edgeBoost: 1.00 }, // 7. 30度円錐面取り中腹
    { t: 0.94, flange: 1.00, coneScale: 0.81, edgeBoost: 0.95 }, // 8. チャンファー天面縁
    { t: 1.00, flange: 0.88, coneScale: 0.62, edgeBoost: 0.65 }, // 9. 天面クラウンリム
    { t: 0.991, flange: 0.44, coneScale: 0.34, edgeBoost: 0.18 } // 10. 天面鍛造ディンプル内輪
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
      const cornerRatio = Math.abs(localAngle) / halfSector; // 0:平面中央, 1:六角稜線
      const rawHex = headRadius / Math.cos(localAngle);
      const cornerSoftHex = headRadius * 1.125 - (headRadius * 1.1547 - rawHex) * 0.88;
      const blendedPolyR = headRadius * (1.0 - hexCrispness) + cornerSoftHex * hexCrispness;

      const coneLimit = headRadius * ring.coneScale;
      const finalR =
        rIdx <= 2 || rIdx === 9
          ? headRadius * ring.flange
          : Math.min(blendedPolyR * ring.flange, coneLimit);

      verts.push(Math.cos(theta) * finalR, y, Math.sin(theta) * finalR);
      uvs.push(u * 2.0, Math.min(1.0, ring.t));

      // 六角平面中央 [0.66, 0.70, 0.76] 〜 30度チャンファー・六角稜線 [0.92, 0.95, 1.0]
      const highlight = clampVal(
        (ring.edgeBoost * 0.68 + Math.pow(cornerRatio, 1.7) * 0.52) * (0.38 + 0.62 * hexCrispness),
        0.0,
        1.0
      );
      colors.push(
        lerpVal(0.66, 0.92, highlight),
        lerpVal(0.70, 0.95, highlight),
        lerpVal(0.76, 1.00, highlight)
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

  // 底面中心キャップ
  const bottomCenterIdx = verts.length / 3;
  verts.push(0, 0, 0);
  uvs.push(0.5, 0.0);
  colors.push(0.64, 0.68, 0.74);
  for (let s = 0; s < radialSegs; s++) {
    indices.push(bottomCenterIdx, s, s + 1);
  }

  // 天面中央の浅い皿状鍛造くぼみ（headHeight * 0.985）
  const topRingStart = (rings.length - 1) * stride;
  const topCenterIdx = verts.length / 3;
  verts.push(0, headHeight * 0.985, 0);
  uvs.push(0.5, 1.0);
  colors.push(0.63, 0.67, 0.73);
  for (let s = 0; s < radialSegs; s++) {
    indices.push(topCenterIdx, topRingStart + s + 1, topRingStart + s);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * 螺旋（ヘリカル）ねじ山の真の3D実メッシュ生成（7点断面プロファイル・谷底フィレット・山頂微小面取り・切削頂点カラー）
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

  // 1ピッチあたり7点プロファイル（谷底フィレット・60度フランク・山頂微小面取り）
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
      tipHighlight = (1.0 - t) * 0.35;
    }

    if (carvedLength <= 0.001 || grooveDepth <= 0.0002) {
      return { y, r: baseR, env: 0.0, tipHighlight };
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

      // 未切削シャンク・山頂外周 [0.62, 0.66, 0.72] vs フランク斜面〜谷底(env*depthFactor > 0.04) 高輝度切削銀面 [1.0, 1.0, 1.0]
      const cutMetric = env * prof.depthFactor;
      const silver =
        cutMetric > 0.04
          ? clampVal(0.65 + (cutMetric - 0.04) * 2.5, 0.65, 1.0)
          : tipHighlight;
      colors.push(
        lerpVal(0.62, 1.0, silver),
        lerpVal(0.66, 1.0, silver),
        lerpVal(0.72, 1.0, silver)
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

    // 隣接ターン結合：m = 6 (profCount - 1) と 1ターン先の m = 0 をステッチ
    if (i + radialSegs < totalSteps) {
      const valleyCurrA = baseA + (profCount - 1);
      const valleyCurrB = baseB + (profCount - 1);
      const valleyNextA = (i + radialSegs) * profCount;
      const valleyNextB = (i + radialSegs + 1) * profCount;
      indices.push(valleyCurrA, valleyCurrB, valleyNextA, valleyNextA, valleyCurrB, valleyNextB);
    }
  }

  // 先端キャップ (y = 0)
  const tipCapCenter = positions.length / 3;
  positions.push(0, 0, 0);
  uvs.push(0.5, 0.0);
  colors.push(0.78, 0.82, 0.88);
  const tipR = shaftRadius * 0.68;
  const tipRingStart = positions.length / 3;
  for (let s = 0; s <= radialSegs; s++) {
    const th = (s / radialSegs) * Math.PI * 2;
    positions.push(Math.cos(th) * tipR, 0, Math.sin(th) * tipR);
    uvs.push(s / radialSegs, 0);
    colors.push(0.76, 0.80, 0.86);
  }
  for (let s = 0; s < radialSegs; s++) {
    indices.push(tipCapCenter, tipRingStart + s, tipRingStart + s + 1);
  }

  // 首下端キャップ (y = shaftLength)
  const topCapCenter = positions.length / 3;
  positions.push(0, shaftLength, 0);
  uvs.push(0.5, 1.0);
  colors.push(0.62, 0.66, 0.72);
  const topRingStart = positions.length / 3;
  for (let s = 0; s <= radialSegs; s++) {
    const th = (s / radialSegs) * Math.PI * 2;
    positions.push(Math.cos(th) * shaftRadius, shaftLength, Math.sin(th) * shaftRadius);
    uvs.push(s / radialSegs, 1.0);
    colors.push(0.62, 0.66, 0.72);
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
 * 第1段階：切断Vノッチがリアルタイムに刻まれる丸棒ジオメトリ（56分割・両端3段面取り・黒皮vs白銀新生面頂点カラー）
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

  const cScale = [0.44, 0.48, 0.54];
  const cChamfer = [0.64, 0.68, 0.74];
  const cMidChamfer = [0.54, 0.58, 0.64];
  const mixSilver = (t) => [
    lerpVal(cScale[0], 1.0, t),
    lerpVal(cScale[1], 1.0, t),
    lerpVal(cScale[2], 1.0, t)
  ];

  const rings = [];
  const chLen = Math.min(0.024, radius * 0.28);

  // 左端3段滑らか面取りリング
  rings.push({ x: 0.0, r: radius * 0.58, col: cChamfer });
  rings.push({ x: chLen * 0.28, r: radius * 0.80, col: cChamfer });
  rings.push({ x: chLen * 0.65, r: radius * 0.94, col: cMidChamfer });
  rings.push({ x: chLen, r: radius, col: cScale });

  if (cutProgress > 0.004) {
    const preX = Math.max(chLen + 0.015, notchX - kerfHalfWidth);
    const postX = Math.min(totalLength - chLen - 0.015, notchX + kerfHalfWidth);
    const lipSilver = clampVal(cutProgress * 1.6, 0.18, 0.72);
    const wallSilver = clampVal(0.45 + cutProgress * 0.85, 0.45, 1.0);
    const rootSilver = clampVal(0.65 + cutProgress * 0.95, 0.65, 1.0);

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
    rings.push({ x: totalLength * 0.5, r: radius, col: cScale });
  }

  // 右端3段滑らか面取りリング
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
      positions.push(rg.x, Math.cos(th) * rg.r, Math.sin(th) * rg.r);
      uvs.push(uCoord * 2.2, vCoord);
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
      // 外向き法線ワインディング (T_theta × T_x)
      indices.push(a, b, c, b, d, c);
    }
  }

  // 左端面キャップ (-X向き法線)
  const leftCenter = positions.length / 3;
  positions.push(0.0, 0.0, 0.0);
  uvs.push(0.0, 0.5);
  colors.push(cChamfer[0], cChamfer[1], cChamfer[2]);
  for (let s = 0; s < radialSegs; s++) {
    indices.push(leftCenter, s + 1, s);
  }

  // 右端面キャップ (+X向き法線)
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
 * 本物の90度V溝付き鋳鉄Vブロック（幅0.18m × 高さ0.165m × 奥行0.26m、深さ0.072mの90度V字溝＋底面フランジ耳＋側面肉抜き凹み）
 * 丸棒（半径0.086m, 中心高さ BENCH_Y + 0.215）がV字斜面に隙間なくぴったり接する幾何設計。
 */
export function createCastVBlockGeometry(THREE) {
  const bevel = 0.008;
  // Extrude後実寸が 高さ0.165m (y=0..0.165), 奥行0.26m (z=-0.13..0.13), 幅0.18m (x=-0.09..0.09) になるよう2D断面(Z, Y)を設計
  // 90度V溝：実寸V底高さ y_apex = 0.165 - 0.072 = 0.093m (丸棒R=0.086で中心 0.093 + 0.086*√2 = 0.2146m ≈ 0.215m)
  // ベベル膨張分 bevel*√2 を差し引いた2D ShapeのV底は y = 0.093 - 0.0113 = 0.0817
  const zOuter = 0.13 - bevel; // 0.122 (フランジ耳)
  const zBody = 0.104 - bevel; // 0.096 (胴体幅)
  const yBot = bevel; // 0.008
  const yFlange = 0.028 - bevel; // 0.020
  const yTop = 0.165 - bevel; // 0.157
  const yApex = 0.0934 - bevel * Math.SQRT2; // 0.0821
  const vHalfSpan = yTop - yApex; // 0.0749 (45度斜面: dz = dy)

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

  // 鋳鉄特有の肉抜き貫通リブ穴（強度を保ちつつ脱・箱感を作る丸穴）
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
  // Shape(x=Z, y=Y), Extrude(z=X) → Y軸周りに+90度回転して X=幅(0.18), Y=高さ(0..0.165), Z=奥行(-0.13..0.13) に揃える
  geom.translate(0, 0, -depthX * 0.5);
  geom.rotateY(Math.PI * 0.5);
  geom.computeVertexNormals();
  applyNormalWorldBoxUV(THREE, geom, 1.8);
  return geom;
}

/**
 * ロンドンアンビルの2素材分離ジオメトリ生成
 * - castBodyGeom: 砂型鋳鉄・鍛造胴体・くびれ腰・脚・ホーン根元半分
 * - polishedFaceGeom: 叩き磨かれた鋼天面プレート(幅0.50m × 厚さ0.024m × 奥行0.185m、角穴ハーディホール付き)＋円錐ホーン先端半分
 * (y = 0.0 が台座上面、y = 0.375 が金床作業天面になるよう設計 → 台座高0.040mと合わせて ANVIL_FACE_Y = BENCH_Y + 0.415)
 */
export function createLondonAnvilParts(THREE) {
  const s = new THREE.Shape();
  s.moveTo(-0.23, 0.012);
  s.lineTo(-0.08, 0.012);
  // 脚部中央のアーチ切り欠き（本物のロンドンアンビル脚）
  s.absarc(0.0, 0.012, 0.075, Math.PI, 0, true);
  s.lineTo(0.23, 0.012);
  s.lineTo(0.20, 0.075);
  s.lineTo(0.125, 0.145);
  s.lineTo(0.135, 0.245);
  s.lineTo(0.255, 0.295);
  s.lineTo(0.255, 0.340);
  s.lineTo(-0.225, 0.340);
  s.lineTo(-0.205, 0.278);
  s.lineTo(-0.125, 0.232);
  s.lineTo(-0.125, 0.145);
  s.lineTo(-0.20, 0.075);
  s.closePath();

  const bodyCore = new THREE.ExtrudeGeometry(s, {
    depth: 0.156,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 3,
    curveSegments: 14
  });
  bodyCore.translate(0, 0, -0.078);

  // ホーン根元半分（鋳鉄肌側: Lathe y = 0.125 .. 0.26）
  const hornBasePts = [
    new THREE.Vector2(0.0, 0.125),
    new THREE.Vector2(0.050, 0.125),
    new THREE.Vector2(0.068, 0.190),
    new THREE.Vector2(0.082, 0.255),
    new THREE.Vector2(0.0, 0.260)
  ];
  const hornBase = new THREE.LatheGeometry(hornBasePts, 32);
  hornBase.rotateZ(Math.PI * 0.47);
  hornBase.translate(-0.44, 0.305, 0);

  const castBodyGeom = mergeGeometries(THREE, [bodyCore, hornBase]);
  applyNormalWorldBoxUV(THREE, castBodyGeom, 1.4);

  // 研磨鋼天面プレート (幅0.50m × 厚さ0.024m × 奥行0.185m、角穴ハーディホール＋丸穴プリッチェルホール貫通)
  const plateBevel = 0.004;
  const hw = 0.25 - plateBevel;
  const hd = 0.0925 - plateBevel;
  const plateShape = new THREE.Shape();
  plateShape.moveTo(-hw, -hd);
  plateShape.lineTo(hw, -hd);
  plateShape.lineTo(hw, hd);
  plateShape.lineTo(-hw, hd);
  plateShape.closePath();

  // 角穴ハーディホール (右ヒール寄り)
  const hardy = new THREE.Path();
  const hx = 0.165;
  const hr = 0.018;
  hardy.moveTo(hx - hr, -hr);
  hardy.lineTo(hx - hr, hr);
  hardy.lineTo(hx + hr, hr);
  hardy.lineTo(hx + hr, -hr);
  hardy.closePath();
  plateShape.holes.push(hardy);

  // 丸穴プリッチェルホール
  const pritchel = new THREE.Path();
  pritchel.absarc(0.212, 0.024, 0.0085, 0, Math.PI * 2, true);
  plateShape.holes.push(pritchel);

  const facePlate = new THREE.ExtrudeGeometry(plateShape, {
    depth: 0.024 - plateBevel * 2,
    bevelEnabled: true,
    bevelThickness: plateBevel,
    bevelSize: plateBevel,
    bevelSegments: 2
  });
  facePlate.rotateX(Math.PI * 0.5);
  facePlate.translate(0.015, 0.375 - plateBevel, 0.0);

  // ホーン先端半分（叩き磨かれた鋼光沢側: Lathe y = 0.0 .. 0.128）
  const hornTipPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.013, 0.014),
    new THREE.Vector2(0.032, 0.068),
    new THREE.Vector2(0.0505, 0.128),
    new THREE.Vector2(0.0, 0.128)
  ];
  const hornTip = new THREE.LatheGeometry(hornTipPts, 32);
  hornTip.rotateZ(Math.PI * 0.47);
  hornTip.translate(-0.44, 0.305, 0);

  const polishedFaceGeom = mergeGeometries(THREE, [facePlate, hornTip]);
  applyNormalWorldBoxUV(THREE, polishedFaceGeom, 1.6);

  return { castBodyGeom, polishedFaceGeom };
}

/**
 * 後方互換ラッパー（単一メッシュが必要な場合用）
 */
export function createLondonAnvilGeometry(THREE) {
  const { castBodyGeom, polishedFaceGeom } = createLondonAnvilParts(THREE);
  return mergeGeometries(THREE, [castBodyGeom, polishedFaceGeom]);
}

/**
 * 鍛冶炉の中空板金リベットフード＆3節クリンプ煙突アセンブリ（素の4角錐 ConeGeometry 完全廃止）
 */
export function createForgeHoodAssembly(THREE, materials) {
  const hoodGroup = new THREE.Group();
  const matCast = materials.MAT_CAST_IRON_ROUGH;
  const matIron = materials.MAT_FORGED_IRON;
  const matBrass = materials.MAT_MACHINED_BRASS;

  // 内壁の黒煤頂点カラーを反映するための中空キャノピー専用クローンマテリアル
  const matCanopyHollow = matCast.clone();
  matCanopyHollow.name = 'MAT_CAST_IRON_ROUGH';
  matCanopyHollow.vertexColors = true;

  // 角丸長方形断面リング頂点生成ヘルパー (周方向32分割)
  const ringSegs = 32;
  function evalRoundedRectPoint(idx, w, d, cornerR) {
    const r = Math.min(cornerR, w * 0.42, d * 0.42);
    const cx = w * 0.5 - r;
    const cz = d * 0.5 - r;
    // 4つの角に各8点（計32分割）を均等割り当てして角丸長方形を滑らかに一周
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

  // 1. 下部垂直エプロンスカート（幅0.96m × 奥行0.80m × 高さ0.11m、板厚0.022m中空枠、前面下端に高さ0.045mの緩やかなアーチ切り欠き）
  // ＋ 2. ベルカーブ中空四角錐台キャノピー本体（高さ0.54m、8段ロフト、板厚0.020m、外側＋内側の閉じた両面中空立体）
  {
    const baseY = 0.60;
    const skirtH = 0.11;
    const canopyH = 0.54;
    const centerZ = -0.05;

    // 断面プロファイル段定義：スカート下端(0) → スカート上端(1) → ベルカーブ8段(2..9)
    const levels = [];
    levels.push({ y: baseY, w: 0.96, d: 0.80, thick: 0.022, archFront: 0.045, soot: 0.18 });
    levels.push({ y: baseY + skirtH, w: 0.945, d: 0.785, thick: 0.021, archFront: 0.0, soot: 0.20 });

    const loftSteps = 8;
    for (let k = 1; k <= loftSteps; k++) {
      const t = k / loftSteps;
      // scale(t) = 1.0 - 0.70 * Math.pow(t, 0.82) で下端 0.94×0.78 から上端スロート 0.28×0.28 へ絞る
      const sc = 1.0 - 0.70 * Math.pow(t, 0.82);
      const w = lerpVal(0.28, 0.94, (sc - 0.30) / 0.70);
      const d = lerpVal(0.28, 0.78, (sc - 0.30) / 0.70);
      levels.push({
        y: baseY + skirtH + t * canopyH,
        w,
        d,
        thick: 0.020,
        archFront: 0.0,
        soot: 0.16
      });
    }

    const positions = [];
    const uvs = [];
    const colors = [];
    const indices = [];
    const L = levels.length;
    const stride = ringSegs + 1;

    // 外壁頂点 (0 .. L-1)
    for (let l = 0; l < L; l++) {
      const lv = levels[l];
      const cr = Math.min(0.045, lv.w * 0.22);
      for (let s = 0; s <= ringSegs; s++) {
        const pt = evalRoundedRectPoint(s, lv.w, lv.d, cr);
        // 前面 (pt.z > 0.25) 下端のアーチ切り欠き
        let archLift = 0.0;
        if (lv.archFront > 0.0 && pt.z > lv.d * 0.32 && Math.abs(pt.x) < lv.w * 0.38) {
          const nx = pt.x / (lv.w * 0.38);
          archLift = lv.archFront * Math.cos(nx * Math.PI * 0.5);
        }
        const py = lv.y + archLift;
        positions.push(pt.x, py, centerZ + pt.z);
        uvs.push((s / ringSegs) * 2.4, (py - baseY) * 1.4);
        // 外壁は鋳鉄地色（下縁にわずかな熱煤け）
        const outerShade = 0.84 + (l / L) * 0.16;
        colors.push(outerShade, outerShade, outerShade * 1.02);
      }
    }

    // 内壁頂点 (L .. 2L-1)：板厚分内側にオフセットし、煤けた暗色頂点カラー [0.22, 0.18, 0.16] を付与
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
        colors.push(0.22, 0.18, 0.16);
      }
    }

    // 外壁インデックス（外向き法線）
    for (let l = 0; l < L - 1; l++) {
      for (let s = 0; s < ringSegs; s++) {
        const a = l * stride + s;
        const b = a + 1;
        const c = (l + 1) * stride + s;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }

    // 内壁インデックス（内向き法線＝逆順）
    for (let l = 0; l < L - 1; l++) {
      for (let s = 0; s < ringSegs; s++) {
        const a = innerBaseIdx + l * stride + s;
        const b = a + 1;
        const c = innerBaseIdx + (l + 1) * stride + s;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }

    // 下端肉厚リムと上端スロート肉厚リムを閉じて完全な閉曲面板金立体にする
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

    // 下端折り返しリム枠（厚さ0.030m × 高さ0.022m：左右側面・背面・前面両脇コーナーを補強）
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
    const skirtBelt = createBeveledBoxGeometry(THREE, 0.98, 0.020, 0.82, 0.004, 2, 1.5);
    // スカート上端の外周補強帯（中空4本組み）
    skirtBelt.dispose();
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

    // 3. 4本の角アングル補強リブ（幅0.038m × 厚さ0.012m）＋ 24個の半球リベット頭（各リブ6個、半径0.011m, 12×8分割）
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

      // 折れ線に沿う補強アングルストラップセグメント
      for (let k = 0; k < cornerPts.length - 1; k++) {
        const p0 = cornerPts[k];
        const p1 = cornerPts[k + 1];
        const segVec = p1.clone().sub(p0);
        const segLen = segVec.length() + 0.008;
        const mid = p0.clone().add(p1).multiplyScalar(0.5);

        const segBox = createBeveledBoxGeometry(THREE, 0.038, segLen, 0.012, 0.003, 1, 2.0);
        dummyObj.position.copy(mid);
        dummyObj.quaternion.setFromUnitVectors(upAxis, segVec.clone().normalize());
        // 角の外向き方向へプレート面を向ける
        const outAngle = Math.atan2(sx, sz);
        const rotY = new THREE.Quaternion().setFromAxisAngle(upAxis, outAngle);
        dummyObj.quaternion.multiply(rotY);
        dummyObj.updateMatrix();
        segBox.applyMatrix4(dummyObj.matrix);
        ribGeoms.push(segBox);
      }

      // 各リブに6個ずつ（計24個）の半球リベット頭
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

    // 4. 鋳鉄スロートカラー（首輪：LatheGeometry 32分割、外径半径0.185m、高さ0.09m）＋ダンパー調整ハンドル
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

    // 右側面へ突き出す鉄製ダンパー軸（半径0.009m, 長さ0.22m）＋楕円リング取っ手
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

    // 5. 3節クリンプ継ぎ目付き煙突（高さ0.52m × 3節 = 1.56m、半径0.142m 32分割、上へ微細テーパー）＋ビードリング2本＋壁留めステー金具2本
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

    // 背面レンガ付け柱（Z ≈ -1.88 local）へ固定する鉄バンド＆ステー金具2組
    const bracketParts = [];
    for (const by of [flueStartY + 0.52, flueStartY + 1.18]) {
      const band = new THREE.TorusGeometry(0.153, 0.009, 10, 32);
      band.rotateX(Math.PI * 0.5);
      band.translate(0, by, centerZ);
      bracketParts.push(band);

      for (const sx of [-0.13, 0.13]) {
        const stayLen = 1.76;
        const stay = new THREE.CylinderGeometry(0.010, 0.010, stayLen, 10);
        stay.rotateX(Math.PI * 0.5);
        stay.translate(sx, by, centerZ - stayLen * 0.5 - 0.08);
        bracketParts.push(stay);

        const wallPlate = createBeveledBoxGeometry(THREE, 0.08, 0.11, 0.022, 0.004, 1, 1.5);
        wallPlate.translate(sx, by, centerZ - stayLen - 0.08);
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

  // ベッド高さレイアウト：下部の真鍮切粉受け皿と干渉せず切粉がアーチ窓から落ちるブリッジ構造
  const bedBotY = benchY + 0.125;
  const bedHeight = 0.16; // 全長1.34m × 高さ0.16m × 奥行0.35m
  const bedTopY = bedBotY + bedHeight; // benchY + 0.285
  const bedCenterX = 1.57;
  const bedLen = 1.34;
  const bedDepth = 0.35;

  // 1. 砂型鋳鉄ベッド本体（正面方向に3つのアーチ状肉抜き切粉落とし窓 ＋ 左右2基のフランジ脚台座＋六角固定ボルト）
  {
    const b = 0.010;
    const xL = bedCenterX - bedLen * 0.5 + b;
    const xR = bedCenterX + bedLen * 0.5 - b;

    const bedShape = new THREE.Shape();
    // 左脚台座からスタート
    bedShape.moveTo(xL, benchY + b);
    bedShape.lineTo(xL + 0.20, benchY + b);
    bedShape.lineTo(xL + 0.22, bedBotY);
    bedShape.lineTo(xR - 0.22, bedBotY);
    bedShape.lineTo(xR - 0.20, benchY + b);
    bedShape.lineTo(xR, benchY + b);
    bedShape.lineTo(xR, bedTopY - b);
    bedShape.lineTo(xL, bedTopY - b);
    bedShape.closePath();

    // 3つのアーチ状肉抜き窓（切粉落とし開口）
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

    // 左右2基のフランジ脚台座（各 幅0.22m × 高さ0.045m × 奥行0.42m）
    const leftFlange = createBeveledBoxGeometry(THREE, 0.22, 0.045, 0.42, 0.008, 2, 1.4);
    leftFlange.translate(xL + 0.10, benchY + 0.0225, axisZ);
    const rightFlange = createBeveledBoxGeometry(THREE, 0.22, 0.045, 0.42, 0.008, 2, 1.4);
    rightFlange.translate(xR - 0.10, benchY + 0.0225, axisZ);

    const bedMesh = new THREE.Mesh(mergeGeometries(THREE, [bedCore, leftFlange, rightFlange]), matCast);
    bedMesh.castShadow = true;
    bedMesh.receiveShadow = true;
    rootGroup.add(bedMesh);

    // フランジ脚固定用の六角ボルト（左右各4本＝計8本）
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

  // 2. 2本の精密研磨Vウェイ案内レール（MAT_POLISHED_STEEL_WAYS, 全長1.30m × 幅0.052m × 高さ0.028m, Z = axisZ ± 0.115m）
  {
    const wayGeoms = [];
    for (const side of [-1, 1]) {
      // 逆V字（山型プリズム）＋フラット肩断面の精密案内面 (Z-Y断面をXへ1.30m押出)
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

  // 3. 正面の親ねじ（リードスクリュー：全長1.16m, 半径0.017m, LatheGeometry 44段×24分割）＋左右ピローブロック軸受2基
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
      // 44山の環状台形ねじ溝プロファイル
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

    // 左右ピローブロック軸受ブラケット2基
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

  // 4. 段付き主軸台（ヘッドストック：下部鋳鉄ハウジング＋上部丸アーチベルトカバー胴＋真鍮銘板＋スピンドル軸受フランジリング）
  {
    const hsX = chuckX - 0.16; // 1.02
    const waySeatY = bedTopY + 0.012;

    // 下部段付き鋳鉄ハウジング
    const lowerBase = createBeveledBoxGeometry(THREE, 0.30, 0.11, 0.34, 0.014, 3, 1.4);
    lowerBase.translate(hsX, waySeatY + 0.045, axisZ);

    // 上部丸アーチ天面ベルトカバー胴 (Z-Y断面をX方向へ0.27m押出, bevel 0.022m, bevelSegments: 4)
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

    // 正面の真鍮製銘板プレート & オイルサイトキャップ
    const nameplate = createBeveledBoxGeometry(THREE, 0.12, 0.052, 0.012, 0.003, 2, 2.5);
    nameplate.translate(hsX, axisY - 0.015, axisZ + 0.152);
    const oilCup = new THREE.CylinderGeometry(0.013, 0.011, 0.026, 16);
    oilCup.translate(hsX + 0.06, axisY + 0.155, axisZ);

    // スピンドル軸受フランジリング（LatheGeometry 36分割）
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

  // 5. 右端の心押台（テールストック）フレーム（X = 2.16m、鋳鉄ベース＋円筒クイル胴＋後端スポーク付きハンドホイール）
  {
    const tsX = 2.16;
    const wayTop = bedTopY + 0.022;

    const tsBase = createBeveledBoxGeometry(THREE, 0.16, 0.055, 0.28, 0.008, 2, 1.6);
    tsBase.translate(tsX, wayTop + 0.022, axisZ);

    const tsRiserH = Math.max(0.06, axisY - (wayTop + 0.045));
    const tsRiser = createBeveledBoxGeometry(THREE, 0.13, tsRiserH, 0.14, 0.010, 2, 1.6);
    tsRiser.translate(tsX, wayTop + 0.045 + tsRiserH * 0.5, axisZ);

    // 円筒クイル外胴ハウジング（半径0.055m, 長さ0.18m）
    const tsBarrel = new THREE.CylinderGeometry(0.055, 0.055, 0.18, 28);
    tsBarrel.rotateZ(Math.PI * 0.5);
    tsBarrel.translate(tsX, axisY, axisZ);

    const tsCastMesh = new THREE.Mesh(mergeGeometries(THREE, [tsBase, tsRiser, tsBarrel]), matCast);
    tsCastMesh.castShadow = true;
    tsCastMesh.receiveShadow = true;
    rootGroup.add(tsCastMesh);

    // 研磨鋼クイルスピンドル＋60度デッドセンター先端（左方向へわずかに覗く）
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

    // 後端ハンドホイール（TorusGeometry(0.068, 0.010, 12, 28) ＋ スポーク3本）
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

    const wheelGrip = new THREE.CylinderGeometry(0.007, 0.009, 0.042, 12);
    wheelGrip.rotateZ(Math.PI * 0.5);
    wheelGrip.translate(wheelX + 0.024, axisY + 0.066, axisZ);
    wheelParts.push(wheelGrip);

    const tsSteelMesh = new THREE.Mesh(mergeGeometries(THREE, wheelParts), matWays);
    tsSteelMesh.castShadow = true;
    rootGroup.add(tsSteelMesh);
  }

  // 6. バイト台キャリッジと切削バイト刃アセンブリ（素の4角錐 ConeGeometry 完全廃止）
  // carriageGroup (world Y = axisY, world Z = axisZ + 0.30 - radialPush*0.135) に格納されるローカル構造
  const carriageVisualGroup = new THREE.Group();
  {
    const dropToWays = axisY - (bedTopY + 0.026); // 約0.10m

    // アリ溝クロススライドサドル台座＋エプロン前面板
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

    // 真鍮製刃物台（ツールポスト）＋クランプブロック
    const toolPost = createBeveledBoxGeometry(THREE, 0.076, 0.068, 0.088, 0.006, 2, 2.2);
    toolPost.translate(0, 0.008, -0.018);
    const clampScrewHead = createChamferedHexHeadGeometry(THREE, 0.015, 0.018, 1.0);
    clampScrewHead.translate(0, 0.042, -0.018);

    // 先端超硬チップ固定用の真鍮クランプねじ
    const insertClampScrew = new THREE.CylinderGeometry(0.0045, 0.0045, 0.008, 14);
    insertClampScrew.translate(0, 0.014, -0.105);

    const postBrassMesh = new THREE.Mesh(
      mergeGeometries(THREE, [toolPost, clampScrewHead, insertClampScrew]),
      matBrass
    );
    postBrassMesh.castShadow = true;
    carriageVisualGroup.add(postBrassMesh);

    // 手前送りハンドホイール（半径0.046m：リム＋スポーク3本＋握りハンドル）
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
    const hwKnob = new THREE.CylinderGeometry(0.006, 0.008, 0.036, 12);
    hwKnob.rotateX(Math.PI * 0.5);
    hwKnob.translate(0.0, hwY + 0.044, hwZ + 0.020);
    hwParts.push(hwKnob);

    // 先端60度V形超硬チップ（ExtrudeGeometry 台形60度プリズム、z = -0.090 .. -0.128 でボルト外周へ食い込む）
    const tipShape = new THREE.Shape();
    const tipHalfAngle = Math.PI / 6; // 片側30度＝頂角60度
    const tipLen = 0.034;
    const baseHalfW = Math.tan(tipHalfAngle) * tipLen;
    tipShape.moveTo(0.0, -0.126); // 60度鋭利先端 (-Z方向がボルト中心軸向き)
    tipShape.lineTo(baseHalfW, -0.126 + tipLen);
    tipShape.lineTo(-baseHalfW, -0.126 + tipLen);
    tipShape.closePath();

    const carbideTip = new THREE.ExtrudeGeometry(tipShape, {
      depth: 0.011,
      bevelEnabled: true,
      bevelThickness: 0.0012,
      bevelSize: 0.0012,
      bevelSegments: 2
    });
    carbideTip.rotateX(Math.PI * 0.5);
    // Shape(x=X, y=Z) をXZ平面に寝かせる：rotateX(-90) だと (x, y, z) -> (x, z, -y) になるため直接頂点変換でXZ平面に配置
    carbideTip.dispose();

    const vTip2D = new THREE.Shape();
    vTip2D.moveTo(0.0, 0.128); // ローカル +Y → rotateX(-PI/2) で ローカル -Z (-0.128) になる！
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

    // 角鋼シャンク（0.026m × 0.026m × 0.13m）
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
 * 実3D螺旋コイルばね（素の円柱を廃止：コイル半径0.022m、線径半径0.0046m、巻数4.5ターン、自由長0.062m、54×10分割閉立体）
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
    // 両端0.3ターンは座面に安定接地するようピッチを緩める（クローズドエンド研削ばね表現）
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
    // 中心軸からの外向き放射ベクトルを基準法線とする（ねじれゼロで安定）
    normal.set(c.x, 0, c.z).normalize();
    binormal.crossVectors(tangent, normal).normalize();
    normal.crossVectors(binormal, tangent).normalize();

    for (let j = 0; j <= radialSegs; j++) {
      const th = (j / radialSegs) * Math.PI * 2.0;
      const cosT = Math.cos(th);
      const sinT = Math.sin(th);
      const vx = c.x + (normal.x * cosT + binormal.x * sinT) * wireRadius;
      const vy = c.y + (normal.y * cosT + binormal.y * sinT) * wireRadius;
      const vz = c.z + (normal.z * cosT + binormal.z * sinT) * wireRadius;
      positions.push(vx, vy, vz);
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

  // 両端ワイヤ断面キャップ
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
 * 不規則凹凸マウンド（素の楕円半球を廃止：3D周期ノイズで頂点を法線方向へ凹凸変位させた火床・切粉堆積山）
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

    // 3D連続周期ノイズ（シームでの段差が一切発生しない3次元空間関数）
    const n1 =
      Math.sin(nx * 5.3 + nz * 4.1 + 0.7) *
      Math.cos(ny * 6.2 - nx * 3.7 + 1.4);
    const n2 =
      Math.sin(nx * 11.7 - ny * 8.9 + nz * 9.3) * 0.52 +
      Math.cos(nz * 15.1 + nx * 12.4 - ny * 7.3) * 0.34;
    const lump = (n1 * 0.62 + n2 * 0.38) * amp;

    // 裾野は接地が浮かないよう変位を抑え、中腹〜頂部に自然な塊感を作る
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
 * 鍛冶ハンマーヘッド（面取り八角断面＋くびれネック回転体）と曲線オーク柄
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
 * 真鍮の旋削切粉受け皿（フランジ縁付き回転体 LatheGeometry：旋盤左右フランジ脚の間にすっきり収まる寸法）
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
 * 無機質・硬質な金属旋削コイル切粉（フラット断面スパイラルリボン実メッシュ）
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
  const geom = new THREE.LatheGeometry(pts, 40);
  geom.computeVertexNormals();
  return geom;
}
