/**
 * game.js
 * ちょい足し ピンポン — Three.js (r128) 屋上PBR空間・立体打ち手アスリート・連鎖状態伝播・非言語蓄積システム
 */
(function () {
  'use strict';

  const Parts = window.ChoitashiParts;
  const TexLib = window.ChoitashiTextures;

  // =========================================================================
  // Web Audio プロシージャル効果音シンセサイザ（外部音声ファイル不使用・完全非言語）
  // =========================================================================
  class SoundSynth {
    constructor() {
      this.ctx = null;
      this.enabled = true;
    }

    unlock() {
      if (!this.enabled) return;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume();
      }
    }

    playTone(freqStart, freqEnd, duration, type, gainPeak, delaySec) {
      if (!this.ctx || !this.enabled) return;
      const now = this.ctx.currentTime + (delaySec || 0);
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(Math.max(30, freqStart), now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), now + duration);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainPeak || 0.14, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    playTableBounce() {
      this.playTone(620, 390, 0.055, 'triangle', 0.12, 0);
    }

    playPaddleHit(partCount, isChain) {
      this.playTone(330 + partCount * 28, 540 + partCount * 45, 0.08, 'triangle', 0.16, 0);
      if (isChain) {
        this.playTone(520, 980, 0.14, 'sine', 0.13, 0.02);
      }
    }

    playSplitBurst(ballCount) {
      for (let i = 0; i < ballCount; i++) {
        this.playTone(580 + i * 170, 880 + i * 190, 0.11, 'sine', 0.11, i * 0.035);
      }
    }

    playSpringTurbo() {
      this.playTone(210, 760, 0.18, 'sawtooth', 0.09, 0);
    }

    playPointWon() {
      this.playTone(523.25, 659.25, 0.13, 'triangle', 0.14, 0);
      this.playTone(659.25, 783.99, 0.18, 'triangle', 0.14, 0.09);
    }

    playPointLost() {
      this.playTone(310, 185, 0.22, 'sine', 0.12, 0);
    }

    playPartSnap() {
      this.playTone(440, 880, 0.10, 'triangle', 0.18, 0);
      this.playTone(660, 1174.66, 0.18, 'sine', 0.16, 0.07);
    }

    playMatchWinFanfare() {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      for (let i = 0; i < notes.length; i++) {
        this.playTone(notes[i], notes[i] * 1.02, 0.18, 'triangle', 0.13, i * 0.085);
      }
    }
  }

  // =========================================================================
  // ジオメトリUV正規化・外向き法線保証Lathe・面取り立体造形・テーパーTube・ロゼット葉群ヘルパー
  // =========================================================================
  function projectBoxLikeUVs(geom, scaleU, scaleV) {
    geom.computeBoundingBox();
    const bb = geom.boundingBox;
    const dx = Math.max(0.001, bb.max.x - bb.min.x);
    const dy = Math.max(0.001, bb.max.y - bb.min.y);
    const dz = Math.max(0.001, bb.max.z - bb.min.z);
    const pos = geom.attributes.position;
    if (!geom.attributes.normal) {
      geom.computeVertexNormals();
    }
    const norm = geom.attributes.normal;
    const uv = new Float32Array(pos.count * 2);
    const su = scaleU || 1;
    const sv = scaleV || 1;

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const nx = Math.abs(norm.getX(i));
      const ny = Math.abs(norm.getY(i));
      const nz = Math.abs(norm.getZ(i));
      let u, v;
      if (ny >= nx && ny >= nz) {
        u = (x - bb.min.x) / dx;
        v = (z - bb.min.z) / dz;
      } else if (nz >= nx) {
        u = (x - bb.min.x) / dx;
        v = (y - bb.min.y) / dy;
      } else {
        u = (z - bb.min.z) / dz;
        v = (y - bb.min.y) / dy;
      }
      uv[i * 2] = u * su;
      uv[i * 2 + 1] = v * sv;
    }
    geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return geom;
  }

  /**
   * 物理メートル単位でタイル密度を統一するボックスUV投影（建築物・パラペット・床スラブ用）
   */
  function projectMetricBoxUVs(geom, metersPerTileU, metersPerTileV) {
    geom.computeBoundingBox();
    const bb = geom.boundingBox;
    const pos = geom.attributes.position;
    if (!geom.attributes.normal) {
      geom.computeVertexNormals();
    }
    const norm = geom.attributes.normal;
    const uv = new Float32Array(pos.count * 2);
    const invU = 1.0 / Math.max(0.05, metersPerTileU || 2.0);
    const invV = 1.0 / Math.max(0.05, metersPerTileV || 2.0);

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) - bb.min.x;
      const y = pos.getY(i) - bb.min.y;
      const z = pos.getZ(i) - bb.min.z;
      const nx = Math.abs(norm.getX(i));
      const ny = Math.abs(norm.getY(i));
      const nz = Math.abs(norm.getZ(i));
      let u, v;
      if (ny >= nx && ny >= nz) {
        u = x * invU;
        v = z * invV;
      } else if (nz >= nx) {
        u = x * invU;
        v = y * invV;
      } else {
        u = z * invU;
        v = y * invV;
      }
      uv[i * 2] = u;
      uv[i * 2 + 1] = v;
    }
    geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return geom;
  }

  function createRoundedRectShape(width, height, radius) {
    const hw = width * 0.5;
    const hh = height * 0.5;
    const r = Math.min(radius, hw * 0.92, hh * 0.92);
    const s = new THREE.Shape();
    s.moveTo(-hw + r, -hh);
    s.lineTo(hw - r, -hh);
    s.quadraticCurveTo(hw, -hh, hw, -hh + r);
    s.lineTo(hw, hh - r);
    s.quadraticCurveTo(hw, hh, hw - r, hh);
    s.lineTo(-hw + r, hh);
    s.quadraticCurveTo(-hw, hh, -hw, hh - r);
    s.lineTo(-hw, -hh + r);
    s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
    return s;
  }

  /**
   * シャドウマップ範囲外の周辺ビル群にも鮮烈な日向面(1.00)・中間面(0.76)・日陰面(0.50)・下面(0.38)と
   * 都市キャニオン下部→上部(0.70→1.00)の立体陰影を与える頂点カラー付き建築ソリッド
   */
  function createSkylineBlockGeometry(width, height, depth, radius, bevel, metricUVScale) {
    const b = Math.min(bevel || 0.03, width * 0.18, height * 0.18, depth * 0.18);
    const innerW = Math.max(0.01, width - b * 2);
    const innerD = Math.max(0.01, depth - b * 2);
    const extDepth = Math.max(0.01, height - b * 2);
    const shape = createRoundedRectShape(innerW, innerD, Math.max(0.005, radius || b * 1.2));
    const geom = new THREE.ExtrudeGeometry(shape, {
      depth: extDepth,
      bevelEnabled: true,
      bevelThickness: b,
      bevelSize: b,
      bevelSegments: 1,
      curveSegments: 3
    });
    geom.rotateX(-Math.PI * 0.5);
    geom.computeBoundingBox();
    geom.translate(0, -geom.boundingBox.min.y, 0);
    geom.computeVertexNormals();
    if (metricUVScale) {
      projectMetricBoxUVs(geom, metricUVScale[0], metricUVScale[1]);
    } else {
      projectBoxLikeUVs(geom, 1, 1);
    }

    // 太陽方向 (-0.79, 0.48, 0.36) に基づく方向別陰影＋都市キャニオン高さ遮蔽頂点カラー
    const pos = geom.attributes.position;
    const norm = geom.attributes.normal;
    const colors = new Float32Array(pos.count * 3);
    const applyCanyonGrad = height >= 3.2;
    const invH = 1.0 / Math.max(0.5, height);

    for (let i = 0; i < pos.count; i++) {
      const nx = norm.getX(i);
      const ny = norm.getY(i);
      const nz = norm.getZ(i);
      let dirShade;
      if (ny < -0.55) {
        dirShade = 0.38;
      } else if (ny > 0.65) {
        dirShade = 0.90;
      } else {
        // 西向き(-X) = 1.00、南向き(+Z正面) = 0.78〜0.84、北向き(-Z) = 0.54、東向き(+X日陰) = 0.50
        const hDot = nx * (-0.79) + nz * 0.36;
        const t = Math.max(0, Math.min(1, (hDot + 0.79) / 1.58));
        dirShade = 0.50 + 0.50 * t;
      }
      const canyon = applyCanyonGrad
        ? (0.70 + 0.30 * Math.max(0, Math.min(1, pos.getY(i) * invH)))
        : 1.0;
      const v = dirShade * canyon;
      colors[i * 3] = v;
      colors[i * 3 + 1] = v;
      colors[i * 3 + 2] = v;
    }
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geom;
  }

  function createBeveledBlockGeometry(width, height, depth, radius, bevel, metricUVScale) {
    const b = Math.min(bevel || 0.012, width * 0.2, height * 0.2, depth * 0.2);
    const innerW = Math.max(0.004, width - b * 2);
    const innerD = Math.max(0.004, depth - b * 2);
    const extDepth = Math.max(0.004, height - b * 2);
    const shape = createRoundedRectShape(innerW, innerD, Math.max(0.002, radius || b * 1.4));
    const geom = new THREE.ExtrudeGeometry(shape, {
      depth: extDepth,
      bevelEnabled: true,
      bevelThickness: b,
      bevelSize: b,
      bevelSegments: 3,
      curveSegments: 10
    });
    geom.rotateX(-Math.PI * 0.5);
    geom.computeBoundingBox();
    geom.translate(0, -geom.boundingBox.min.y, 0);
    geom.computeVertexNormals();
    if (metricUVScale) {
      projectMetricBoxUVs(geom, metricUVScale[0], metricUVScale[1]);
    } else {
      projectBoxLikeUVs(geom, 1, 1);
    }
    return geom;
  }

  /**
   * Three.js r128 LatheGeometry 外向き法線保証ヘルパー
   */
  function createSolidLatheGeometry(profilePairs, segments) {
    let pairs = profilePairs.slice();
    if (pairs.length >= 2 && pairs[0][1] > pairs[pairs.length - 1][1]) {
      pairs.reverse();
    }
    const pts = [];
    for (let i = 0; i < pairs.length; i++) {
      pts.push(new THREE.Vector2(Math.max(0, pairs[i][0]), pairs[i][1]));
    }
    const geom = new THREE.LatheGeometry(pts, segments || 24);
    geom.computeVertexNormals();

    const pos = geom.attributes.position;
    const norm = geom.attributes.normal;
    let radialDotSum = 0;
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i);
      const pz = pos.getZ(i);
      const rLen = Math.hypot(px, pz);
      if (rLen > 0.005) {
        radialDotSum += (px * norm.getX(i) + pz * norm.getZ(i)) / rLen;
      }
    }
    if (radialDotSum < 0 && geom.index) {
      const idxArr = geom.index.array;
      for (let i = 0; i < idxArr.length; i += 3) {
        const tmp = idxArr[i + 1];
        idxArr[i + 1] = idxArr[i + 2];
        idxArr[i + 2] = tmp;
      }
      geom.index.needsUpdate = true;
      geom.computeVertexNormals();
    }
    return geom;
  }

  /**
   * 曲線に沿って根元半径 rStart から先端半径 rEnd へ滑らかに絞られるテーパーTubeジオメトリ（前髪房・植栽幹枝用）
   */
  function createTaperedCurveTubeGeometry(curve, tubularSegments, rStart, rEnd, radialSegments) {
    const tSegs = tubularSegments || 12;
    const rSegs = radialSegments || 8;
    const geom = new THREE.TubeGeometry(curve, tSegs, 1.0, rSegs, false);
    const pos = geom.attributes.position;
    const ringStride = rSegs + 1;

    if (pos.count === (tSegs + 1) * ringStride) {
      const centerPt = new THREE.Vector3();
      for (let i = 0; i <= tSegs; i++) {
        const u = i / tSegs;
        curve.getPointAt(u, centerPt);
        const r = Math.max(0.0004, rStart + (rEnd - rStart) * Math.pow(u, 0.9));
        const base = i * ringStride;
        for (let j = 0; j < ringStride; j++) {
          const idx = base + j;
          pos.setXYZ(
            idx,
            centerPt.x + (pos.getX(idx) - centerPt.x) * r,
            centerPt.y + (pos.getY(idx) - centerPt.y) * r,
            centerPt.z + (pos.getZ(idx) - centerPt.z) * r
          );
        }
      }
      pos.needsUpdate = true;
      geom.computeVertexNormals();
    }
    return geom;
  }

  /**
   * 素の球体を完全排除した複合ボタニカル・ロゼット葉群ジオメトリ（先端が尖り中央脈に沿って反る立体葉5枚束、外径約0.24m）
   */
  function createBotanicalRosetteGeometry() {
    const positions = [];
    const uvs = [];
    const indices = [];

    const bladeCount = 5;
    const segsU = 6;

    for (let b = 0; b < bladeCount; b++) {
      const isUpperTier = (b % 2) === 1;
      const az = (b / bladeCount) * Math.PI * 2 + (isUpperTier ? 0.24 : 0.0);
      const cosA = Math.cos(az);
      const sinA = Math.sin(az);

      const bladeLen = isUpperTier ? 0.112 : 0.132;
      const maxHalfW = isUpperTier ? 0.028 : 0.034;
      const liftGain = isUpperTier ? 0.072 : 0.044;
      const droopGain = isUpperTier ? 0.022 : 0.040;
      const baseY = isUpperTier ? 0.018 : 0.0;

      const vOffset = positions.length / 3;

      for (let i = 0; i <= segsU; i++) {
        const t = i / segsU;
        // 葉身の輪郭：根元葉柄から膨らみ、先端(t=1)で鋭く尖る
        const widthProfile = Math.sin(Math.pow(t, 0.72) * Math.PI) * (1.0 - 0.18 * t);
        const hw = Math.max(0.0008, maxHalfW * widthProfile);
        const thick = Math.max(0.0006, 0.0075 * (1.0 - t * 0.72));
        const vFold = hw * 0.26; // 中央脈に沿ったV字の立体反り

        const radialDist = 0.008 + t * bladeLen;
        const archY = baseY + Math.sin(t * Math.PI * 0.68) * liftGain - t * t * droopGain;

        // 断面4頂点：0=左縁, 1=上面中央脈, 2=右縁, 3=下面中央脈竜骨
        const localPts = [
          [-hw, archY + vFold, radialDist, 0.0],
          [0.0, archY + thick * 0.5, radialDist, 0.5],
          [hw, archY + vFold, radialDist, 1.0],
          [0.0, archY - thick * 0.65, radialDist, 0.5]
        ];

        for (let k = 0; k < 4; k++) {
          const lx = localPts[k][0];
          const ly = localPts[k][1];
          const lz = localPts[k][2];
          const wx = lx * cosA + lz * sinA;
          const wz = -lx * sinA + lz * cosA;
          positions.push(wx, ly, wz);
          uvs.push(localPts[k][3], t);
        }
      }

      for (let i = 0; i < segsU; i++) {
        const r0 = vOffset + i * 4;
        const r1 = vOffset + (i + 1) * 4;
        // 上面左・上面右（外向き +Y 法線）
        indices.push(r0 + 0, r0 + 1, r1 + 1);
        indices.push(r0 + 0, r1 + 1, r1 + 0);
        indices.push(r0 + 1, r0 + 2, r1 + 2);
        indices.push(r0 + 1, r1 + 2, r1 + 1);
        // 下面右・下面左（外向き -Y 法線）
        indices.push(r0 + 2, r0 + 3, r1 + 3);
        indices.push(r0 + 2, r1 + 3, r1 + 2);
        indices.push(r0 + 3, r0 + 0, r1 + 0);
        indices.push(r0 + 3, r1 + 0, r1 + 3);
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    return geom;
  }

  /**
   * Z軸正方向 (0 → length) に伸びるテーパー回転体リム（2ボーンIK腕・脚用）
   */
  function createZAlignedLimbGeometry(rStart, rMid, rEnd, length, segments) {
    const profile = [
      [0.0, 0.0],
      [rStart * 0.86, 0.005],
      [rStart, length * 0.14],
      [rMid, length * 0.50],
      [rEnd, length * 0.88],
      [rEnd * 0.84, length * 0.99],
      [0.0, length]
    ];
    const geom = createSolidLatheGeometry(profile, segments || 18);
    geom.rotateX(Math.PI * 0.5);
    return geom;
  }

  function createBladeTeardropShape(rx, ry) {
    const s = new THREE.Shape();
    const steps = 44;
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * Math.PI * 2;
      const sinT = Math.sin(t);
      const cosT = Math.cos(t);
      const taper = sinT < 0 ? (1.0 - 0.18 * Math.pow(-sinT, 1.4)) : 1.0;
      const x = cosT * rx * taper;
      const y = (sinT * ry) + 0.12;
      if (i === 0) s.moveTo(x, y);
      else s.lineTo(x, y);
    }
    return s;
  }

  // =========================================================================
  // 6種類の魔改造パーツ3Dメッシュビルダー（外向き法線検証済みLathe・面取りExtrude・螺旋Tube）
  // =========================================================================
  function buildPartMesh(THREE, materials, partId) {
    const group = new THREE.Group();
    group.userData.partId = partId;
    group.userData.rollers = [];
    group.userData.springGroup = null;

    if (partId === 'wide_plate') {
      const wingShape = new THREE.Shape();
      wingShape.moveTo(-0.08, -0.17);
      wingShape.quadraticCurveTo(0.16, -0.22, 0.24, -0.10);
      wingShape.quadraticCurveTo(0.28, 0.04, 0.22, 0.18);
      wingShape.quadraticCurveTo(0.10, 0.24, -0.08, 0.16);
      wingShape.quadraticCurveTo(-0.12, 0.0, -0.08, -0.17);

      const wingGeom = new THREE.ExtrudeGeometry(wingShape, {
        depth: 0.032, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 4, curveSegments: 22
      });
      wingGeom.center();
      projectBoxLikeUVs(wingGeom, 1.2, 1.2);
      const wingMesh = new THREE.Mesh(wingGeom, materials.partPlasticCobalt);
      wingMesh.castShadow = true;
      wingMesh.receiveShadow = true;
      group.add(wingMesh);

      const padGeom = new THREE.ExtrudeGeometry(createRoundedRectShape(0.22, 0.26, 0.07), {
        depth: 0.016, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 3
      });
      padGeom.center();
      projectBoxLikeUVs(padGeom, 1.5, 1.5);
      const dimpleCobalt = materials.rubberDimpleCobalt || materials.rubberCobalt;
      const padFront = new THREE.Mesh(padGeom, dimpleCobalt);
      padFront.position.z = 0.022;
      padFront.castShadow = true;
      group.add(padFront);

      const padBack = new THREE.Mesh(padGeom, dimpleCobalt);
      padBack.position.z = -0.022;
      padBack.castShadow = true;
      group.add(padBack);

      for (let i = -1; i <= 1; i += 2) {
        const rivet = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.068, 20), materials.brassMetal);
        rivet.rotation.x = Math.PI * 0.5;
        rivet.position.set(-0.07, i * 0.09, 0);
        rivet.castShadow = true;
        group.add(rivet);
      }
    } else if (partId === 'side_wing') {
      const flapShape = new THREE.Shape();
      flapShape.moveTo(-0.10, -0.19);
      flapShape.lineTo(0.18, -0.24);
      flapShape.quadraticCurveTo(0.30, -0.08, 0.27, 0.12);
      flapShape.quadraticCurveTo(0.21, 0.26, -0.06, 0.20);
      flapShape.closePath();

      const flapGeom = new THREE.ExtrudeGeometry(flapShape, {
        depth: 0.030, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.010, bevelSegments: 4, curveSegments: 20
      });
      flapGeom.center();
      projectBoxLikeUVs(flapGeom, 1.2, 1.2);
      const flap = new THREE.Mesh(flapGeom, materials.partPlasticAmber);
      flap.castShadow = true;
      flap.receiveShadow = true;
      group.add(flap);

      const barCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.13, -0.08, 0),
        new THREE.Vector3(0.04, 0.0, 0.030),
        new THREE.Vector3(0.15, 0.08, 0)
      ]);
      const brace = new THREE.Mesh(new THREE.TubeGeometry(barCurve, 20, 0.018, 14, false), materials.steelFrame);
      brace.castShadow = true;
      group.add(brace);
    } else if (partId === 'curve_cup') {
      const pts = [];
      pts.push(new THREE.Vector2(0.0, -0.024));
      for (let i = 0; i <= 14; i++) {
        const t = i / 14;
        const r = 0.014 + t * 0.176;
        const y = Math.pow(t, 1.85) * 0.085 - 0.024;
        pts.push(new THREE.Vector2(r, y));
      }
      for (let i = 14; i >= 0; i--) {
        const t = i / 14;
        const r = 0.012 + t * 0.174;
        const y = Math.pow(t, 1.85) * 0.085;
        pts.push(new THREE.Vector2(r, y));
      }
      pts.push(new THREE.Vector2(0.0, 0.0));

      const dishGeom = new THREE.LatheGeometry(pts, 32);
      dishGeom.computeVertexNormals();
      const dish = new THREE.Mesh(dishGeom, materials.rubberEmerald);
      dish.rotation.x = Math.PI * 0.5;
      dish.castShadow = true;
      dish.receiveShadow = true;
      group.add(dish);

      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.184, 0.016, 16, 32), materials.brassMetal);
      rim.position.z = 0.076;
      rim.castShadow = true;
      group.add(rim);
    } else if (partId === 'spin_roller') {
      const frameCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.14, -0.13, -0.01),
        new THREE.Vector3(-0.14, 0.13, -0.01),
        new THREE.Vector3(0.14, 0.13, -0.01),
        new THREE.Vector3(0.14, -0.13, -0.01)
      ], true);
      const frame = new THREE.Mesh(new THREE.TubeGeometry(frameCurve, 28, 0.017, 14, true), materials.steelFrame);
      frame.castShadow = true;
      group.add(frame);

      for (let idx = 0; idx < 2; idx++) {
        const ry = idx === 0 ? -0.055 : 0.055;
        const rollerGroup = new THREE.Group();
        rollerGroup.position.set(0, ry, 0.025);

        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.23, 28), materials.rubberTangerine);
        cyl.rotation.z = Math.PI * 0.5;
        cyl.castShadow = true;
        rollerGroup.add(cyl);

        for (let g = -1; g <= 1; g++) {
          const ring = new THREE.Mesh(new THREE.TorusGeometry(0.043, 0.007, 12, 24), materials.brassMetal);
          ring.rotation.y = Math.PI * 0.5;
          ring.position.x = g * 0.065;
          rollerGroup.add(ring);
        }
        group.add(rollerGroup);
        group.userData.rollers.push(rollerGroup);
      }
    } else if (partId === 'split_frame') {
      const prongs = [-0.15, 0.0, 0.15];
      for (let i = 0; i < prongs.length; i++) {
        const px = prongs[i];
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, -0.12, 0),
          new THREE.Vector3(px * 0.55, 0.0, 0.02),
          new THREE.Vector3(px, 0.14, 0.03)
        ]);
        const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 18, 0.020, 14, false), materials.partPlasticCyan);
        tube.castShadow = true;
        group.add(tube);

        const tip = new THREE.Mesh(new THREE.SphereGeometry(0.038, 24, 18), materials.brassMetal);
        tip.position.set(px, 0.145, 0.03);
        tip.castShadow = true;
        group.add(tip);
      }
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.054, 0.045, 24), materials.steelFrame);
      hub.rotation.x = Math.PI * 0.5;
      hub.position.set(0, -0.11, 0);
      hub.castShadow = true;
      group.add(hub);
    } else if (partId === 'turbo_spring') {
      const baseDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.14, 0.024, 28), materials.steelFrame);
      baseDisc.rotation.x = Math.PI * 0.5;
      baseDisc.castShadow = true;
      group.add(baseDisc);

      const springHolder = new THREE.Group();
      const offsets = [-0.058, 0.058];
      for (let s = 0; s < offsets.length; s++) {
        const helixPts = [];
        const turns = 3.5;
        const segs = 44;
        for (let i = 0; i <= segs; i++) {
          const t = i / segs;
          const ang = t * turns * Math.PI * 2;
          helixPts.push(new THREE.Vector3(
            offsets[s] + Math.cos(ang) * 0.036,
            Math.sin(ang) * 0.036,
            0.012 + t * 0.095
          ));
        }
        const coilCurve = new THREE.CatmullRomCurve3(helixPts);
        const coil = new THREE.Mesh(new THREE.TubeGeometry(coilCurve, 48, 0.0095, 10, false), materials.brassMetal);
        coil.castShadow = true;
        springHolder.add(coil);
      }

      const strikerGeom = createSolidLatheGeometry([
        [0.0, -0.014],
        [0.145, -0.014],
        [0.152, 0.006],
        [0.136, 0.022],
        [0.0, 0.025]
      ], 32);
      const striker = new THREE.Mesh(strikerGeom, materials.partPlasticMagenta);
      striker.rotation.x = Math.PI * 0.5;
      striker.position.z = 0.115;
      striker.castShadow = true;
      springHolder.add(striker);

      group.add(springHolder);
      group.userData.springGroup = springHolder;
    }

    return group;
  }

  // =========================================================================
  // ベースラケット3Dメッシュ（5枚合板ウォルナット芯層積層断面＋保護ヘッドテープ＋粘着裏ソフト両面ラバー）
  // =========================================================================
  function buildBaseRacketMesh(THREE, materials, rubberMaterialFront, rubberMaterialBack) {
    const root = new THREE.Group();

    // 表板・添芯を含むメイプル外層ブレード
    const bladeShape = createBladeTeardropShape(0.30, 0.34);
    const bladeGeom = new THREE.ExtrudeGeometry(bladeShape, {
      depth: 0.024, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 4, curveSegments: 36
    });
    bladeGeom.translate(0, 0, -0.012);
    projectBoxLikeUVs(bladeGeom, 1.0, 1.0);
    const bladeMesh = new THREE.Mesh(bladeGeom, materials.racketBladeWood);
    bladeMesh.castShadow = true;
    bladeMesh.receiveShadow = true;
    root.add(bladeMesh);

    // 木口（側面）に5枚合板の積層感をつくる中央ウォルナット中芯層（厚み 0.006m）
    const coreShape = createBladeTeardropShape(0.3084, 0.3484);
    const coreGeom = new THREE.ExtrudeGeometry(coreShape, {
      depth: 0.006, bevelEnabled: false, curveSegments: 36
    });
    coreGeom.translate(0, 0, -0.003);
    projectBoxLikeUVs(coreGeom, 1.0, 1.0);
    const corePlyMesh = new THREE.Mesh(coreGeom, materials.racketHandleWood);
    corePlyMesh.castShadow = true;
    root.add(corePlyMesh);

    // 添芯の極薄ダークライン2層（表板と中芯の間の積層コントラスト）
    const subPlyShape = createBladeTeardropShape(0.3065, 0.3465);
    const subPlyGeom = new THREE.ExtrudeGeometry(subPlyShape, {
      depth: 0.0018, bevelEnabled: false, curveSegments: 32
    });
    subPlyGeom.translate(0, 0, -0.0009);
    for (let sz = -1; sz <= 1; sz += 2) {
      const subPly = new THREE.Mesh(subPlyGeom, materials.racketHandleWood);
      subPly.position.z = sz * 0.0095;
      root.add(subPly);
    }

    // ブレード先端クラウン部の保護サイドテープ（木口のエラ〜スロート部の5枚合板積層を見せつつ先端を保護）
    const arcPts = [];
    for (let i = 0; i <= 32; i++) {
      const t = -Math.PI * 0.08 + (i / 32) * (Math.PI * 1.16);
      const sinT = Math.sin(t);
      const cosT = Math.cos(t);
      const taper = sinT < 0 ? (1.0 - 0.18 * Math.pow(-sinT, 1.4)) : 1.0;
      arcPts.push(new THREE.Vector3(cosT * 0.308 * taper, sinT * 0.348 + 0.12, 0));
    }
    const tapeCurve = new THREE.CatmullRomCurve3(arcPts);
    const sideTape = new THREE.Mesh(
      new THREE.TubeGeometry(tapeCurve, 36, 0.0105, 10, false),
      materials.darkCastMetal
    );
    sideTape.scale.set(1, 1, 1.12);
    sideTape.castShadow = true;
    root.add(sideTape);

    // 粘着裏ソフトトップシートラバー（濃紅 tackyRubberCrimson / 濃青 tackyRubberCobalt）
    const padShape = createBladeTeardropShape(0.278, 0.315);
    const padGeom = new THREE.ExtrudeGeometry(padShape, {
      depth: 0.008, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 3, curveSegments: 32
    });
    projectBoxLikeUVs(padGeom, 1.0, 1.0);

    const frontPad = new THREE.Mesh(
      padGeom,
      rubberMaterialFront || materials.tackyRubberCrimson || materials.rubberCrimson
    );
    frontPad.position.z = 0.014;
    frontPad.castShadow = true;
    frontPad.receiveShadow = true;
    root.add(frontPad);

    const backPad = new THREE.Mesh(
      padGeom,
      rubberMaterialBack || materials.tackyRubberCobalt || materials.rubberCobalt
    );
    backPad.position.z = -0.022;
    backPad.castShadow = true;
    backPad.receiveShadow = true;
    root.add(backPad);

    // 無塗装マット導管仕上げのフレアグリップ回転体
    const gripPairs = [[0.0, -0.45]];
    const gripSteps = 18;
    for (let i = 0; i <= gripSteps; i++) {
      const t = i / gripSteps;
      const flare = 0.046 + 0.021 * Math.pow(1 - t, 1.7) - 0.006 * Math.sin(t * Math.PI);
      gripPairs.push([flare, -0.45 + t * 0.29]);
    }
    gripPairs.push([0.0, -0.16]);
    const gripGeom = createSolidLatheGeometry(gripPairs, 28);
    const gripMesh = new THREE.Mesh(gripGeom, materials.racketHandleWood);
    gripMesh.scale.set(1.16, 1.0, 0.74);
    gripMesh.castShadow = true;
    gripMesh.receiveShadow = true;
    root.add(gripMesh);

    // グリップ根元の楕円真鍮メダリオンインレイ（金属反射との対比、文字なし）
    for (let side = -1; side <= 1; side += 2) {
      const inlay = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.008, 20), materials.brassMetal);
      inlay.rotation.x = Math.PI * 0.5;
      inlay.scale.set(1.35, 1.0, 0.82);
      inlay.position.set(0, -0.245, side * 0.033);
      root.add(inlay);
    }

    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.048, 0.024, 24), materials.brassMetal);
    cap.scale.set(1.16, 1.0, 0.74);
    cap.position.y = -0.455;
    cap.castShadow = true;
    root.add(cap);

    const gripAnchor = new THREE.Object3D();
    gripAnchor.position.set(0, -0.30, 0);
    root.add(gripAnchor);
    root.userData.gripAnchor = gripAnchor;

    const partsMount = new THREE.Group();
    root.add(partsMount);
    root.userData.partsMount = partsMount;

    return root;
  }

  // =========================================================================
  // 全6試合（matchIndex 0..5）の相手打ち手アスリート外観プロファイル表（白飛び防止オフホワイトグレー調整済み）
  // =========================================================================
  const MATCH_ATHLETE_PROFILES = [
    {
      // 第1試合 (wide_plate): コバルトポロ＋オフホワイトサンバイザー＆ショーツ
      jerseyHex: 0x1b56c2,
      trimHex: 0xd8e0ea,
      shortsHex: 0xd8e0ea,
      shoeHex: 0x1b56c2,
      hairHex: 0x222834,
      headgear: 'sun_visor',
      visorHex: 0xd8e0ea,
      heightScale: 0.97,
      browAngle: 0.10
    },
    {
      // 第2試合 (side_wing): アンバーイエロー×赤トリムジャージ＋後ろ被りキャップ
      jerseyHex: 0xd98e14,
      trimHex: 0xb83324,
      shortsHex: 0x1e2938,
      shoeHex: 0xb83324,
      hairHex: 0x362418,
      headgear: 'backwards_cap',
      visorHex: 0xb83324,
      heightScale: 1.00,
      browAngle: 0.16
    },
    {
      // 第3試合 (curve_cup): エメラルドユニフォーム＋黄色ヘアバンド＋丸フレームゴーグル
      jerseyHex: 0x12875b,
      trimHex: 0xe6b828,
      shortsHex: 0x19302c,
      shoeHex: 0x12875b,
      hairHex: 0x1a2029,
      headgear: 'headband_goggles',
      visorHex: 0xe6b828,
      heightScale: 0.98,
      browAngle: 0.18
    },
    {
      // 第4試合 (spin_roller): タンジェリンオレンジ×濃紺トラックジャケット＋バンダナ＆ツインお団子
      jerseyHex: 0xcf5215,
      trimHex: 0x1a2f46,
      shortsHex: 0x182638,
      shoeHex: 0xcf5215,
      hairHex: 0x291b15,
      headgear: 'bandana_buns',
      visorHex: 0x1a2f46,
      heightScale: 1.02,
      browAngle: 0.22
    },
    {
      // 第5試合 (split_frame): シアンテックジャージ＋オーバーイヤーヘッドホン＋クリアバイザー
      jerseyHex: 0x0b89a1,
      trimHex: 0xf0b126,
      shortsHex: 0x1a222e,
      shoeHex: 0x0b89a1,
      hairHex: 0x171e2b,
      headgear: 'headphones_visor',
      visorHex: 0xf0b126,
      heightScale: 1.05,
      browAngle: 0.26
    },
    {
      // 第6試合以降 (turbo_spring / エキシビション): マゼンタ×ゴールド王冠バイザーチャンピオン
      jerseyHex: 0xb5225d,
      trimHex: 0xebae00,
      shortsHex: 0xd8e0ea,
      shoeHex: 0xb5225d,
      hairHex: 0x1a1624,
      headgear: 'crown_visor',
      visorHex: 0xebae00,
      heightScale: 1.07,
      browAngle: 0.30
    }
  ];

  // =========================================================================
  // 関節構造付き3D相手打ち手キャラクタービルダー（身長約1.74m基準・白目＆虹彩＆口元＆前髪房・衣装ディテール強化）
  // =========================================================================
  function buildOpponentAthleteMesh(THREE, materials, matchIdx) {
    const clampedMatch = Math.min(MATCH_ATHLETE_PROFILES.length - 1, Math.max(0, matchIdx));
    const profile = MATCH_ATHLETE_PROFILES[clampedMatch];
    const s = profile.heightScale * 1.08;

    const jerseyMat = materials.athleteFabric.clone();
    jerseyMat.color.setHex(profile.jerseyHex);

    const trimMat = materials.athleteFabric.clone();
    trimMat.color.setHex(profile.trimHex);

    const shortsMat = materials.athleteFabric.clone();
    shortsMat.color.setHex(profile.shortsHex);

    const shoeUpperMat = materials.athleteFabric.clone();
    shoeUpperMat.color.setHex(profile.shoeHex);

    const hairMat = materials.athleteDark.clone();
    hairMat.color.setHex(profile.hairHex);

    const lipMat = materials.athleteDark.clone();
    lipMat.color.setHex(0x522522);

    const visorMat = (profile.headgear === 'crown_visor')
      ? materials.brassMetal
      : materials.athleteFabric.clone();
    if (profile.headgear !== 'crown_visor') {
      visorMat.color.setHex(profile.visorHex);
    }

    const root = new THREE.Group();
    root.scale.setScalar(s);

    // --- 1. 左右スニーカー（2層アウトソール＋アッパー＋ベロ(タン)＋ヒールカウンター）＆前傾クラウチ脚 ---
    const outsoleBottomGeom = createBeveledBlockGeometry(0.116, 0.012, 0.272, 0.046, 0.004);
    const midsoleGeom = createBeveledBlockGeometry(0.113, 0.016, 0.266, 0.045, 0.005);
    const shoeGeom = createBeveledBlockGeometry(0.106, 0.058, 0.248, 0.040, 0.013);
    const tongueGeom = createBeveledBlockGeometry(0.058, 0.044, 0.022, 0.012, 0.005);
    const heelCounterGeom = createBeveledBlockGeometry(0.108, 0.044, 0.068, 0.036, 0.008);

    const calfGeom = createSolidLatheGeometry([
      [0.0, 0.0],
      [0.036, 0.01],
      [0.038, 0.10],
      [0.052, 0.25],
      [0.047, 0.34],
      [0.0, 0.35]
    ], 20);
    const thighGeom = createSolidLatheGeometry([
      [0.0, 0.0],
      [0.049, 0.01],
      [0.058, 0.17],
      [0.068, 0.31],
      [0.0, 0.33]
    ], 20);
    const shortCuffGeom = createSolidLatheGeometry([
      [0.0, 0.0],
      [0.080, 0.005],
      [0.084, 0.05],
      [0.092, 0.18],
      [0.0, 0.19]
    ], 22);

    const feetAnchors = [];
    for (let side = -1; side <= 1; side += 2) {
      const footGroup = new THREE.Group();
      footGroup.position.set(side * 0.215, 0.0, side > 0 ? 0.035 : -0.025);
      footGroup.rotation.y = side * 0.15;

      // 2層アウトソール（濃色グリップラバー底＋オフホワイトミッドソール）
      const tread = new THREE.Mesh(outsoleBottomGeom, materials.athleteDark);
      tread.position.set(0, 0.0, 0.035);
      tread.castShadow = true;
      footGroup.add(tread);

      const midsole = new THREE.Mesh(midsoleGeom, trimMat);
      midsole.position.set(0, 0.011, 0.034);
      midsole.castShadow = true;
      midsole.receiveShadow = true;
      footGroup.add(midsole);

      const upper = new THREE.Mesh(shoeGeom, shoeUpperMat);
      upper.position.set(0, 0.024, 0.026);
      upper.castShadow = true;
      upper.receiveShadow = true;
      footGroup.add(upper);

      // シュータン（ベロ）
      const tongue = new THREE.Mesh(tongueGeom, trimMat);
      tongue.position.set(0, 0.064, 0.044);
      tongue.rotation.x = -0.46;
      tongue.castShadow = true;
      footGroup.add(tongue);

      // ヒールカウンター（踵ホールド補強カップ）
      const heelCup = new THREE.Mesh(heelCounterGeom, materials.darkCastMetal);
      heelCup.position.set(0, 0.025, -0.068);
      heelCup.castShadow = true;
      footGroup.add(heelCup);

      // ソックス足首リブ
      const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.040, 0.043, 0.058, 18), trimMat);
      sock.position.set(0, 0.088, -0.016);
      sock.castShadow = true;
      footGroup.add(sock);

      root.add(footGroup);
      feetAnchors.push(footGroup);

      const legGroup = new THREE.Group();
      legGroup.position.set(side * 0.205, 0.086, side > 0 ? 0.02 : -0.03);

      const calf = new THREE.Mesh(calfGeom, materials.athleteSkin);
      calf.rotation.x = 0.16;
      calf.castShadow = true;
      calf.receiveShadow = true;
      legGroup.add(calf);

      const kneePos = new THREE.Vector3(0, 0.335, 0.054);
      const knee = new THREE.Mesh(new THREE.SphereGeometry(0.048, 16, 14), materials.athleteSkin);
      knee.position.copy(kneePos);
      knee.castShadow = true;
      legGroup.add(knee);

      const thigh = new THREE.Mesh(thighGeom, materials.athleteSkin);
      thigh.position.copy(kneePos);
      thigh.rotation.x = -0.24;
      thigh.rotation.z = side * 0.11;
      thigh.castShadow = true;
      legGroup.add(thigh);

      const shortLeg = new THREE.Mesh(shortCuffGeom, shortsMat);
      shortLeg.position.set(-side * 0.022, 0.465, 0.01);
      shortLeg.rotation.x = -0.18;
      shortLeg.rotation.z = side * 0.10;
      shortLeg.castShadow = true;
      shortLeg.receiveShadow = true;
      legGroup.add(shortLeg);

      root.add(legGroup);
    }

    // --- 2. 骨盤ショーツ＆前傾ユニフォーム胴体（シャツ裾リブ・Vガゼット・ラグランライン付き） ---
    const hipGroup = new THREE.Group();
    hipGroup.position.set(0, 0.755, -0.02);
    root.add(hipGroup);

    const pelvisGeom = createSolidLatheGeometry([
      [0.0, -0.06],
      [0.145, -0.05],
      [0.175, 0.02],
      [0.165, 0.10],
      [0.145, 0.15],
      [0.0, 0.16]
    ], 24);
    const pelvis = new THREE.Mesh(pelvisGeom, shortsMat);
    pelvis.scale.set(1.0, 1.0, 0.72);
    pelvis.castShadow = true;
    pelvis.receiveShadow = true;
    hipGroup.add(pelvis);

    const torsoPivot = new THREE.Group();
    torsoPivot.position.set(0, 0.10, 0.0);
    torsoPivot.rotation.x = 0.20;
    hipGroup.add(torsoPivot);

    const torsoCurvePts = [
      [0.000, 0.000],
      [0.134, 0.006],
      [0.146, 0.045],
      [0.142, 0.095],
      [0.144, 0.145],
      [0.154, 0.195],
      [0.170, 0.245],
      [0.188, 0.295],
      [0.202, 0.340],
      [0.208, 0.378],
      [0.198, 0.408],
      [0.172, 0.432],
      [0.132, 0.448],
      [0.092, 0.456],
      [0.062, 0.460],
      [0.000, 0.462]
    ];
    const torsoGeom = createSolidLatheGeometry(torsoCurvePts, 28);
    const torsoMesh = new THREE.Mesh(torsoGeom, jerseyMat);
    torsoMesh.scale.set(1.0, 1.0, 0.68);
    torsoMesh.castShadow = true;
    torsoMesh.receiveShadow = true;
    torsoPivot.add(torsoMesh);

    // シャツ裾リブ
    const hemRib = new THREE.Mesh(new THREE.TorusGeometry(0.142, 0.014, 10, 26), trimMat);
    hemRib.rotation.x = Math.PI * 0.5;
    hemRib.scale.set(1.0, 0.69, 1.0);
    hemRib.position.set(0, 0.016, 0);
    hemRib.castShadow = true;
    torsoPivot.add(hemRib);

    // 胸元アクセント帯（文字・記号ゼロ）
    const chestStripe = new THREE.Mesh(
      createBeveledBlockGeometry(0.24, 0.036, 0.024, 0.010, 0.005),
      trimMat
    );
    chestStripe.position.set(0, 0.295, 0.126);
    torsoPivot.add(chestStripe);

    // 襟リブ＆襟元の立体Vガゼット切り替え
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.018, 12, 24), trimMat);
    collar.rotation.x = Math.PI * 0.52;
    collar.scale.set(1.0, 0.84, 1.0);
    collar.position.set(0, 0.456, 0.008);
    collar.castShadow = true;
    torsoPivot.add(collar);

    const vGussetShape = new THREE.Shape();
    vGussetShape.moveTo(-0.036, 0.026);
    vGussetShape.lineTo(0.036, 0.026);
    vGussetShape.lineTo(0.0, -0.042);
    vGussetShape.closePath();
    const vGussetGeom = new THREE.ExtrudeGeometry(vGussetShape, {
      depth: 0.014, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 2
    });
    vGussetGeom.center();
    const vGusset = new THREE.Mesh(vGussetGeom, trimMat);
    vGusset.position.set(0, 0.415, 0.096);
    vGusset.rotation.x = -0.32;
    torsoPivot.add(vGusset);

    // 左右の半袖スリーブキャップ＋袖口リブ＋肩から袖口へ走るラグランライン帯
    const sleeveGeom = createSolidLatheGeometry([
      [0.0, 0.0],
      [0.066, 0.005],
      [0.068, 0.055],
      [0.060, 0.120],
      [0.0, 0.130]
    ], 18);

    for (let side = -1; side <= 1; side += 2) {
      const sleeve = new THREE.Mesh(sleeveGeom, jerseyMat);
      sleeve.position.set(side * 0.200, 0.382, 0.012);
      sleeve.rotation.z = side * 1.18;
      sleeve.castShadow = true;
      torsoPivot.add(sleeve);

      const cuffTrim = new THREE.Mesh(new THREE.TorusGeometry(0.063, 0.011, 10, 20), trimMat);
      cuffTrim.position.set(side * 0.248, 0.356, 0.012);
      cuffTrim.rotation.y = Math.PI * 0.5;
      cuffTrim.rotation.x = side * 0.32;
      torsoPivot.add(cuffTrim);

      const raglanCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.082, 0.452, 0.022),
        new THREE.Vector3(side * 0.168, 0.430, 0.024),
        new THREE.Vector3(side * 0.246, 0.398, 0.018)
      ]);
      const raglanBand = new THREE.Mesh(new THREE.TubeGeometry(raglanCurve, 12, 0.0095, 8, false), trimMat);
      raglanBand.castShadow = true;
      torsoPivot.add(raglanBand);
    }

    // 肩幅アンカー ±0.215m
    const racketShoulderAnchor = new THREE.Object3D();
    racketShoulderAnchor.position.set(0.215, 0.372, 0.022);
    torsoPivot.add(racketShoulderAnchor);

    // バランス側（-X側）の関節付き腕
    const offArmShoulder = new THREE.Group();
    offArmShoulder.position.set(-0.215, 0.372, 0.022);
    torsoPivot.add(offArmShoulder);

    const offUpperGeom = createSolidLatheGeometry([
      [0.0, -0.24],
      [0.041, -0.23],
      [0.045, -0.11],
      [0.049, -0.01],
      [0.0, 0.0]
    ], 18);
    const offUpper = new THREE.Mesh(offUpperGeom, materials.athleteSkin);
    offUpper.rotation.z = -0.36;
    offUpper.rotation.x = 0.24;
    offUpper.castShadow = true;
    offArmShoulder.add(offUpper);

    const offElbowPivot = new THREE.Group();
    offElbowPivot.position.set(-0.082, -0.21, 0.058);
    offElbowPivot.rotation.x = -0.98;
    offElbowPivot.rotation.y = 0.36;
    offArmShoulder.add(offElbowPivot);

    const offForearmGeom = createSolidLatheGeometry([
      [0.0, -0.22],
      [0.033, -0.21],
      [0.040, -0.09],
      [0.043, -0.01],
      [0.0, 0.0]
    ], 18);
    const offForearm = new THREE.Mesh(offForearmGeom, materials.athleteSkin);
    offForearm.castShadow = true;
    offElbowPivot.add(offForearm);

    const offWristband = new THREE.Mesh(new THREE.CylinderGeometry(0.039, 0.040, 0.046, 18), trimMat);
    offWristband.position.y = -0.172;
    offElbowPivot.add(offWristband);

    const offHand = new THREE.Mesh(new THREE.SphereGeometry(0.043, 16, 14), materials.athleteSkin);
    offHand.scale.set(0.88, 1.08, 0.72);
    offHand.position.y = -0.228;
    offHand.castShadow = true;
    offElbowPivot.add(offHand);

    // --- 3. 首・頭部・白目＋虹彩＋キャッチライト・鼻梁・口元カーブ・前髪＆もみあげ立体房5本 ---
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.056, 0.088, 18), materials.athleteSkin);
    neck.position.set(0, 0.492, 0.012);
    neck.castShadow = true;
    torsoPivot.add(neck);

    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.628, 0.026);
    headGroup.rotation.x = -0.16;
    torsoPivot.add(headGroup);

    const headGeom = new THREE.SphereGeometry(0.148, 28, 22);
    const hPos = headGeom.attributes.position;
    for (let i = 0; i < hPos.count; i++) {
      const py = hPos.getY(i);
      if (py < 0) {
        const taper = 1.0 + (py / 0.148) * 0.16;
        hPos.setX(i, hPos.getX(i) * taper);
        hPos.setZ(i, hPos.getZ(i) * (0.96 + (py / 0.148) * 0.08));
      }
    }
    headGeom.computeVertexNormals();
    const headMesh = new THREE.Mesh(headGeom, materials.athleteSkin);
    headMesh.castShadow = true;
    headMesh.receiveShadow = true;
    headGroup.add(headMesh);

    // 後頭部〜側頭部のベースヘアキャップ
    const hairCapGeom = new THREE.SphereGeometry(0.153, 26, 20, 0, Math.PI * 2, 0, Math.PI * 0.62);
    const hairCap = new THREE.Mesh(hairCapGeom, hairMat);
    hairCap.rotation.x = -0.32;
    hairCap.position.set(0, 0.012, -0.008);
    hairCap.castShadow = true;
    headGroup.add(hairCap);

    // ヘッドギアの下から覗く前髪3房＋左右もみあげ2房（計5本の立体テーパー髪房）
    const hairLockSpecs = [
      // 前髪左・中央・右の3房（眉と白目・虹彩を隠さず額を立体的に縁取る高さ）
      [
        new THREE.Vector3(-0.060, 0.084, 0.120),
        new THREE.Vector3(-0.048, 0.066, 0.142),
        new THREE.Vector3(-0.032, 0.050, 0.146)
      ],
      [
        new THREE.Vector3(-0.006, 0.088, 0.124),
        new THREE.Vector3(0.008, 0.068, 0.145),
        new THREE.Vector3(0.020, 0.050, 0.148)
      ],
      [
        new THREE.Vector3(0.052, 0.084, 0.120),
        new THREE.Vector3(0.068, 0.064, 0.140),
        new THREE.Vector3(0.080, 0.048, 0.142)
      ],
      // 左もみあげ房
      [
        new THREE.Vector3(-0.132, 0.052, 0.052),
        new THREE.Vector3(-0.144, 0.018, 0.062),
        new THREE.Vector3(-0.138, -0.022, 0.068)
      ],
      // 右もみあげ房
      [
        new THREE.Vector3(0.132, 0.052, 0.052),
        new THREE.Vector3(0.144, 0.018, 0.062),
        new THREE.Vector3(0.138, -0.022, 0.068)
      ]
    ];
    for (let lk = 0; lk < hairLockSpecs.length; lk++) {
      const lockCurve = new THREE.CatmullRomCurve3(hairLockSpecs[lk]);
      const lockGeom = createTaperedCurveTubeGeometry(lockCurve, 10, 0.018, 0.003, 8);
      const lockMesh = new THREE.Mesh(lockGeom, hairMat);
      lockMesh.castShadow = true;
      headGroup.add(lockMesh);
    }

    // 左右の耳・白目（強膜）＋黒目虹彩＋キャッチライト・眉
    const scleraGeom = new THREE.SphereGeometry(0.024, 16, 12);
    const irisGeom = new THREE.SphereGeometry(0.015, 14, 10);
    const sparkGeom = new THREE.SphereGeometry(0.0055, 10, 8);

    for (let side = -1; side <= 1; side += 2) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.033, 14, 12), materials.athleteSkin);
      ear.scale.set(0.58, 1.06, 0.75);
      ear.position.set(side * 0.144, -0.008, -0.005);
      ear.castShadow = true;
      headGroup.add(ear);

      // 白目（強膜）
      const sclera = new THREE.Mesh(scleraGeom, materials.pingPongBall);
      sclera.scale.set(0.95, 1.12, 0.55);
      sclera.position.set(side * 0.053, 0.008, 0.134);
      headGroup.add(sclera);

      // 黒目虹彩
      const iris = new THREE.Mesh(irisGeom, materials.athleteDark);
      iris.scale.set(0.92, 1.08, 0.62);
      iris.position.set(side * 0.052, 0.008, 0.142);
      headGroup.add(iris);

      // キャッチライト白点
      const spark = new THREE.Mesh(sparkGeom, materials.pingPongBall);
      spark.position.set(side * 0.052 - 0.0045, 0.015, 0.150);
      headGroup.add(spark);

      const brow = new THREE.Mesh(
        createBeveledBlockGeometry(0.048, 0.012, 0.015, 0.005, 0.003),
        hairMat
      );
      brow.position.set(side * 0.054, 0.040, 0.140);
      brow.rotation.z = -side * profile.browAngle;
      headGroup.add(brow);
    }

    // 立体的な鼻梁＋鼻先
    const noseBridge = new THREE.Mesh(
      createBeveledBlockGeometry(0.017, 0.036, 0.022, 0.006, 0.003),
      materials.athleteSkin
    );
    noseBridge.position.set(0, -0.016, 0.138);
    noseBridge.rotation.x = -0.28;
    headGroup.add(noseBridge);

    const noseTip = new THREE.Mesh(new THREE.SphereGeometry(0.017, 14, 12), materials.athleteSkin);
    noseTip.scale.set(0.82, 0.92, 1.08);
    noseTip.position.set(0, -0.020, 0.151);
    headGroup.add(noseTip);

    // 試合段階に応じて引き締まる口元の立体3点ベジェカーブ（半径 0.0045m）
    const smileArch = 0.010 - clampedMatch * 0.0022;
    const mouthCurve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-0.028, -0.054, 0.133),
      new THREE.Vector3(0.0, -0.054 - smileArch, 0.143),
      new THREE.Vector3(0.028, -0.054, 0.133)
    );
    const mouthMesh = new THREE.Mesh(new THREE.TubeGeometry(mouthCurve, 14, 0.0045, 8, false), lipMat);
    headGroup.add(mouthMesh);

    // --- 4. 試合ごとの特徴的な頭部アクセサリー（6種） ---
    buildAthleteHeadgear(THREE, headGroup, profile, materials, visorMat, trimMat, hairMat);

    // --- 5. ラケットを握る2ボーンIK利き腕（upperLen = 0.33*s, forearmLen = 0.31*s） ---
    const ikArmRoot = new THREE.Group();
    const upperLen = 0.33 * s;
    const forearmLen = 0.31 * s;

    const upperLimbGroup = new THREE.Group();
    const upperSleeveMesh = new THREE.Mesh(
      createZAlignedLimbGeometry(0.058 * s, 0.054 * s, 0.048 * s, 0.12 * s, 18),
      jerseyMat
    );
    upperSleeveMesh.castShadow = true;
    upperLimbGroup.add(upperSleeveMesh);

    const upperSkinMesh = new THREE.Mesh(
      createZAlignedLimbGeometry(0.047 * s, 0.045 * s, 0.040 * s, upperLen, 18),
      materials.athleteSkin
    );
    upperSkinMesh.castShadow = true;
    upperLimbGroup.add(upperSkinMesh);
    ikArmRoot.add(upperLimbGroup);

    const forearmLimbGroup = new THREE.Group();
    const elbowJoint = new THREE.Mesh(new THREE.SphereGeometry(0.041 * s, 16, 12), materials.athleteSkin);
    elbowJoint.castShadow = true;
    forearmLimbGroup.add(elbowJoint);

    const forearmSkinMesh = new THREE.Mesh(
      createZAlignedLimbGeometry(0.041 * s, 0.038 * s, 0.032 * s, forearmLen, 18),
      materials.athleteSkin
    );
    forearmSkinMesh.castShadow = true;
    forearmLimbGroup.add(forearmSkinMesh);

    const wristBand = new THREE.Mesh(
      new THREE.CylinderGeometry(0.038 * s, 0.039 * s, 0.046 * s, 18),
      trimMat
    );
    wristBand.rotation.x = Math.PI * 0.5;
    wristBand.position.z = 0.235 * s;
    wristBand.castShadow = true;
    forearmLimbGroup.add(wristBand);
    ikArmRoot.add(forearmLimbGroup);

    const handGroup = new THREE.Group();
    const palm = new THREE.Mesh(
      createBeveledBlockGeometry(0.064 * s, 0.068 * s, 0.044 * s, 0.018 * s, 0.007 * s),
      materials.athleteSkin
    );
    palm.position.set(0, -0.032 * s, -0.014 * s);
    palm.castShadow = true;
    handGroup.add(palm);

    const fingers = new THREE.Mesh(
      createBeveledBlockGeometry(0.062 * s, 0.054 * s, 0.046 * s, 0.018 * s, 0.007 * s),
      materials.athleteSkin
    );
    fingers.position.set(0, -0.028 * s, 0.020 * s);
    fingers.castShadow = true;
    handGroup.add(fingers);

    const thumb = new THREE.Mesh(new THREE.SphereGeometry(0.021 * s, 14, 10), materials.athleteSkin);
    thumb.scale.set(0.85, 1.35, 0.85);
    thumb.position.set(-0.030 * s, 0.012 * s, 0.016 * s);
    thumb.rotation.z = -0.45;
    thumb.castShadow = true;
    handGroup.add(thumb);
    ikArmRoot.add(handGroup);

    root.userData = {
      profile: profile,
      heightScale: s,
      torsoPivot: torsoPivot,
      headGroup: headGroup,
      offArmShoulder: offArmShoulder,
      racketShoulderAnchor: racketShoulderAnchor,
      feetAnchors: feetAnchors,
      ikArmRoot: ikArmRoot,
      upperLimbGroup: upperLimbGroup,
      forearmLimbGroup: forearmLimbGroup,
      handGroup: handGroup,
      upperLen: upperLen,
      forearmLen: forearmLen,
      footAOs: [],
      torsoAO: null
    };

    return root;
  }

  function buildAthleteHeadgear(THREE, headGroup, profile, materials, visorMat, trimMat, hairMat) {
    const kind = profile.headgear;

    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.153, 0.154, 0.038, 28, 1, true), visorMat);
    band.position.set(0, 0.074, 0);
    band.material = visorMat.clone();
    band.material.side = THREE.DoubleSide;
    band.castShadow = true;
    headGroup.add(band);

    const makeCurvedBrim = function (mat, isFront) {
      const brimGeom = new THREE.CylinderGeometry(
        0.192, 0.153, 0.014, 24, 1, false,
        isFront ? -Math.PI * 0.36 : Math.PI * 0.64,
        Math.PI * 0.72
      );
      const brim = new THREE.Mesh(brimGeom, mat);
      brim.rotation.y = 0;
      brim.rotation.x = isFront ? 0.02 : -0.18;
      brim.position.set(0, 0.076, isFront ? 0.024 : -0.032);
      brim.castShadow = true;
      return brim;
    };

    if (kind === 'sun_visor') {
      const brim = new THREE.Mesh(
        new THREE.CylinderGeometry(0.196, 0.153, 0.013, 24, 1, false, -Math.PI * 0.36, Math.PI * 0.72),
        visorMat
      );
      brim.rotation.x = 0.02;
      brim.position.set(0, 0.076, 0.022);
      brim.castShadow = true;
      headGroup.add(brim);
    } else if (kind === 'backwards_cap') {
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(0.156, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.48),
        visorMat
      );
      dome.position.y = 0.026;
      dome.castShadow = true;
      headGroup.add(dome);

      const rearBrim = new THREE.Mesh(
        new THREE.CylinderGeometry(0.20, 0.152, 0.014, 20, 1, false, Math.PI * 0.68, Math.PI * 0.64),
        visorMat
      );
      rearBrim.rotation.x = -0.16;
      rearBrim.position.set(0, 0.048, -0.02);
      rearBrim.castShadow = true;
      headGroup.add(rearBrim);
    } else if (kind === 'headband_goggles') {
      for (let side = -1; side <= 1; side += 2) {
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.008, 12, 22), materials.darkCastMetal);
        rim.position.set(side * 0.054, 0.076, 0.140);
        rim.rotation.x = -0.22;
        headGroup.add(rim);

        const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.033, 0.008, 20), materials.windbreakGlass);
        lens.rotation.x = Math.PI * 0.5 - 0.22;
        lens.position.set(side * 0.054, 0.076, 0.142);
        headGroup.add(lens);
      }
    } else if (kind === 'bandana_buns') {
      for (let side = -1; side <= 1; side += 2) {
        const bun = new THREE.Mesh(new THREE.SphereGeometry(0.060, 18, 14), hairMat);
        bun.position.set(side * 0.146, 0.096, -0.035);
        bun.castShadow = true;
        headGroup.add(bun);

        const tie = new THREE.Mesh(new THREE.TorusGeometry(0.038, 0.009, 10, 18), trimMat);
        tie.position.set(side * 0.126, 0.084, -0.030);
        tie.rotation.y = side * 0.8;
        headGroup.add(tie);
      }
    } else if (kind === 'headphones_visor') {
      const archCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.160, 0.005, 0.0),
        new THREE.Vector3(-0.138, 0.138, 0.0),
        new THREE.Vector3(0.0, 0.180, 0.0),
        new THREE.Vector3(0.138, 0.138, 0.0),
        new THREE.Vector3(0.160, 0.005, 0.0)
      ]);
      const arch = new THREE.Mesh(new THREE.TubeGeometry(archCurve, 24, 0.014, 12, false), materials.darkCastMetal);
      arch.castShadow = true;
      headGroup.add(arch);

      for (let side = -1; side <= 1; side += 2) {
        const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.044, 0.036, 20), visorMat);
        cup.rotation.z = Math.PI * 0.5;
        cup.position.set(side * 0.160, -0.004, 0.0);
        cup.castShadow = true;
        headGroup.add(cup);
      }

      const clearBrim = new THREE.Mesh(
        new THREE.CylinderGeometry(0.204, 0.154, 0.012, 24, 1, false, -Math.PI * 0.36, Math.PI * 0.72),
        materials.windbreakGlass
      );
      clearBrim.rotation.x = 0.02;
      clearBrim.position.set(0, 0.076, 0.022);
      headGroup.add(clearBrim);
    } else if (kind === 'crown_visor') {
      const goldBrim = makeCurvedBrim(materials.brassMetal, true);
      headGroup.add(goldBrim);

      for (let p = -1; p <= 1; p++) {
        const peak = new THREE.Mesh(
          new THREE.ConeGeometry(0.026, p === 0 ? 0.082 : 0.064, 16),
          materials.brassMetal
        );
        peak.position.set(p * 0.056, 0.106, 0.130 - Math.abs(p) * 0.014);
        peak.rotation.x = 0.15;
        peak.rotation.z = -p * 0.18;
        peak.castShadow = true;
        headGroup.add(peak);
      }
    }
  }

  // =========================================================================
  // メイン3Dゲームクラス
  // =========================================================================
  class ChoitashiPingPongGame {
    constructor(container) {
      this.container = container;
      this.sound = new SoundSynth();

      this.width = Math.max(320, container.clientWidth || window.innerWidth);
      this.height = Math.max(240, container.clientHeight || window.innerHeight);

      this.scene = new THREE.Scene();
      // 26m以内のコート・相手選手・塔屋・隣接低層屋上はフォグ0%で鮮明に描き、26m〜104mの遠景ビル群のみ空気遠近へ溶け込ませる
      this.scene.fog = new THREE.Fog(0x56769e, 26.0, 104.0);

      this.camera = new THREE.PerspectiveCamera(46, this.width / this.height, 0.1, 175);
      this.cameraTarget = new THREE.Vector3(0, 0.98, -0.50);
      this.cameraDesiredPos = new THREE.Vector3(0, 2.92, 5.38);
      this.cameraDesiredTarget = new THREE.Vector3(0, 0.98, -0.50);
      this.camera.position.copy(this.cameraDesiredPos);
      this.camera.lookAt(this.cameraTarget);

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
      if ('toneMapping' in this.renderer && THREE.ACESFilmicToneMapping) {
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 0.92;
      }
      container.appendChild(this.renderer.domElement);

      this.materials = TexLib.createMaterialLibrary(THREE);
      this.envMap = TexLib.createRooftopEnvironment(THREE, this.renderer);
      if (this.envMap) {
        this.scene.environment = this.envMap;
      }

      this.phase = 'PHASE_SERVE_READY';
      this.matchIndex = 0;
      this.pointsToWinMatch = 3;
      this.playerPoints = 0;
      this.opponentPoints = 0;

      this.playerAttachedParts = [];
      this.playerParams = Parts.synthesizeRacketParams([]);
      this.defeatedCornerRackets = [];
      this.retiringAthletes = [];

      this.activeBalls = [];
      this.spinTrailRings = [];
      this.playerTrayBallMeshes = [];
      this.opponentTrayBallMeshes = [];

      this.pointerDown = false;
      this.pointerNDC = new THREE.Vector2(0, 0);
      this.raycaster = new THREE.Raycaster();
      this.courtPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.96);
      this.graftPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -2.25);

      this.playerRacketPos = new THREE.Vector3(-0.28, 1.02, 2.24);
      this.playerRacketTargetPos = new THREE.Vector3(-0.28, 1.02, 2.24);
      this.dragVelX = 0;
      this.dragVelZ = 0;
      this.swingSpeed = 0;
      this.swingAnimTimer = 0;
      this.springCompressTimer = 0;
      this.lastPointerWorld = new THREE.Vector3(-0.28, 0.96, 2.24);
      this.lastMoveTimestamp = performance.now();

      this.opponentLoadout = null;
      this.opponentRacketMesh = null;
      this.opponentCharacterGroup = null;
      this.opponentBodyX = -0.50;
      this.opponentPos = new THREE.Vector3(0, 0.93, -2.18);
      this.opponentSwingTimer = 0;

      this._ikShoulderWorld = new THREE.Vector3();
      this._ikGripWorld = new THREE.Vector3();
      this._ikDelta = new THREE.Vector3();
      this._ikDir = new THREE.Vector3();
      this._ikPole = new THREE.Vector3();
      this._ikPerp = new THREE.Vector3();
      this._ikElbow = new THREE.Vector3();
      this._ikWrist = new THREE.Vector3();
      this._tmpWorldPos = new THREE.Vector3();

      this.floatingPrizePart = null;
      this.floatingPrizePartId = null;
      this.draggingPrize = false;
      this.socketRingMeshes = [];
      this.highlightedSlotId = null;
      this.graftCelebrationTimer = 0;
      this.serveCueRing = null;

      this.lastTransitionRecord = {
        stateId: 'STATE_IDLE_SERVE',
        chainLog: [],
        inputSnapshot: null
      };

      this.buildLightingAndSky();
      this.buildArenaAndTable();
      this.buildRooftopArchitectureAndSkyline();
      this.buildPlayerRacket();
      this.spawnOpponentForMatch(0);
      this.prepareServeBall();

      this.bindEvents();
      this.updateCameraFramingForAspect();

      this.clock = new THREE.Clock();
      this.rafId = 0;
      this.animate = this.animate.bind(this);
      this.rafId = requestAnimationFrame(this.animate);
    }

    // -----------------------------------------------------------------------
    // 午後遅めの低い斜光太陽（コントラスト比 4.5:1 以上）・スカイリムライト・空ドーム
    // -----------------------------------------------------------------------
    buildLightingAndSky() {
      const skySphere = new THREE.Mesh(new THREE.SphereGeometry(132, 40, 28), this.materials.skyDome);
      this.scene.add(skySphere);

      // 環境半球光を強度 0.22 に引き締め、地面反射色を暗褐色 0x1c1510 に設定
      const hemi = new THREE.HemisphereLight(0x6ea4e8, 0x1c1510, 0.22);
      this.scene.add(hemi);

      // 主光源：午後遅めの低い斜光 (-9.2, 5.6, 4.2)（仰角約28.5°）→ 長い斜め影で空間の立体感を構築
      const keyLight = new THREE.DirectionalLight(0xffdfa8, 1.86);
      keyLight.position.set(-9.2, 5.6, 4.2);
      keyLight.target.position.set(0, 0, -2.0);
      this.scene.add(keyLight.target);

      keyLight.castShadow = true;
      keyLight.shadow.mapSize.width = 2048;
      keyLight.shadow.mapSize.height = 2048;
      keyLight.shadow.camera.near = 0.8;
      keyLight.shadow.camera.far = 42.0;
      keyLight.shadow.camera.left = -13.6;
      keyLight.shadow.camera.right = 13.6;
      keyLight.shadow.camera.top = 13.6;
      keyLight.shadow.camera.bottom = -13.6;
      keyLight.shadow.bias = -0.00025;
      keyLight.shadow.normalBias = 0.014;
      this.scene.add(keyLight);

      // 逆光スカイリムライト：暗部を潰さず相手打ち手や魔改造パーツの輪郭のみを分離
      const rimLight = new THREE.DirectionalLight(0x4a7fd4, 0.24);
      rimLight.position.set(6.4, 3.6, -6.8);
      this.scene.add(rimLight);
    }

    addContactAO(x, y, z, radiusX, radiusZ, rotY) {
      const disc = new THREE.Mesh(new THREE.CircleGeometry(1.0, 28), this.materials.contactAO);
      disc.rotation.x = -Math.PI * 0.5;
      if (rotY) disc.rotation.z = rotY;
      disc.position.set(x, y, z);
      disc.scale.set(radiusX, radiusZ, 1);
      disc.renderOrder = 1;
      this.scene.add(disc);
      return disc;
    }

    addLinearAOStrip(x, y, z, length, falloffWidth, yawRad) {
      const hw = length * 0.5;
      const geom = new THREE.BufferGeometry();
      const positions = new Float32Array([
        -hw, 0, 0,
         hw, 0, 0,
         hw, 0, falloffWidth,
        -hw, 0, falloffWidth
      ]);
      const normals = new Float32Array([
        0, 1, 0,
        0, 1, 0,
        0, 1, 0,
        0, 1, 0
      ]);
      const uvs = new Float32Array([
        0, 1,
        1, 1,
        1, 0,
        0, 0
      ]);
      geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
      geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      geom.setIndex([0, 2, 1, 0, 3, 2]);

      const mesh = new THREE.Mesh(geom, this.materials.linearAO);
      mesh.position.set(x, y, z);
      mesh.rotation.y = yawRad || 0;
      mesh.renderOrder = 1;
      this.scene.add(mesh);
      return mesh;
    }

    // -----------------------------------------------------------------------
    // 屋上2層フロア（暗灰色防水モルタル＋非周期木製デッキ）・スパン枠付きスモーク防風柵・高密度卓球台
    // -----------------------------------------------------------------------
    buildArenaAndTable() {
      // 1. 屋上防水モルタル床スラブ (26.0m × 24.0m, 中心 (0, 0, -1.2))
      const slabGeom = new THREE.PlaneGeometry(26.0, 24.0, 24, 24);
      const slabMesh = new THREE.Mesh(slabGeom, this.materials.rooftopConcrete);
      slabMesh.rotation.x = -Math.PI * 0.5;
      slabMesh.position.set(0, 0.0, -1.2);
      slabMesh.receiveShadow = true;
      this.scene.add(slabMesh);

      // 外周パラペット内縁の暗色排水溝チャネル＋鋳鉄グレーチング格子蓋4箇所
      const recessDarkMat = this.materials.athleteDark;
      const northGutter = new THREE.Mesh(new THREE.PlaneGeometry(25.6, 0.24), recessDarkMat);
      northGutter.rotation.x = -Math.PI * 0.5;
      northGutter.position.set(0, 0.0012, -12.92);
      northGutter.receiveShadow = true;
      this.scene.add(northGutter);

      const southGutter = new THREE.Mesh(new THREE.PlaneGeometry(25.6, 0.24), recessDarkMat);
      southGutter.rotation.x = -Math.PI * 0.5;
      southGutter.position.set(0, 0.0012, 10.52);
      southGutter.receiveShadow = true;
      this.scene.add(southGutter);

      for (let side = -1; side <= 1; side += 2) {
        const sideGutter = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 23.6), recessDarkMat);
        sideGutter.rotation.x = -Math.PI * 0.5;
        sideGutter.position.set(side * 12.72, 0.0012, -1.2);
        sideGutter.receiveShadow = true;
        this.scene.add(sideGutter);
      }

      // 外周排水溝内の立体鋳鉄グレーチング格子蓋4箇所
      this.buildPerimeterDrainGratings();

      // パラペット壁際全周の Linear AO
      this.addLinearAOStrip(0, 0.003, -13.06, 25.8, 0.72, 0);
      this.addLinearAOStrip(0, 0.003, 10.66, 25.8, 0.72, Math.PI);
      this.addLinearAOStrip(-12.86, 0.003, -1.2, 23.8, 0.72, Math.PI * 0.5);
      this.addLinearAOStrip(12.86, 0.003, -1.2, 23.8, 0.72, -Math.PI * 0.5);

      // 2. 中央インレイ木製コートデッキ (幅 6.20m × 奥行 7.80m × 上面高 y = 0.026m, repeat 1×1 非周期一枚割り)
      const deckW = 6.20;
      const deckL = 7.80;
      const deckCenterZ = -0.15;
      const deckShape = createRoundedRectShape(deckW - 0.02, deckL - 0.02, 0.18);
      const deckGeom = new THREE.ExtrudeGeometry(deckShape, {
        depth: 0.018, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.008, bevelSegments: 3
      });
      deckGeom.rotateX(-Math.PI * 0.5);
      deckGeom.computeBoundingBox();
      deckGeom.translate(0, 0.026 - deckGeom.boundingBox.max.y, 0);
      projectBoxLikeUVs(deckGeom, 1.0, 1.0);
      const deckMesh = new THREE.Mesh(deckGeom, this.materials.courtWoodDeck);
      deckMesh.position.set(0, 0, deckCenterZ);
      deckMesh.receiveShadow = true;
      deckMesh.castShadow = true;
      this.scene.add(deckMesh);

      // デッキ外周の濃色アルミ見切り縁枠
      const trimOuter = createRoundedRectShape(deckW + 0.14, deckL + 0.14, 0.22);
      const trimInner = createRoundedRectShape(deckW - 0.01, deckL - 0.01, 0.18);
      trimOuter.holes.push(trimInner);
      const deckTrimGeom = new THREE.ExtrudeGeometry(trimOuter, {
        depth: 0.020, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2
      });
      deckTrimGeom.rotateX(-Math.PI * 0.5);
      deckTrimGeom.computeBoundingBox();
      deckTrimGeom.translate(0, 0.027 - deckTrimGeom.boundingBox.max.y, 0);
      projectBoxLikeUVs(deckTrimGeom, 2, 2);
      const deckTrim = new THREE.Mesh(deckTrimGeom, this.materials.darkCastMetal);
      deckTrim.position.set(0, 0, deckCenterZ);
      deckTrim.receiveShadow = true;
      this.scene.add(deckTrim);

      // デッキ外周からモルタル床へ落ちる段差Linear AO
      this.addLinearAOStrip(0, 0.003, deckCenterZ - deckL * 0.5 - 0.07, deckW + 0.2, 0.34, Math.PI);
      this.addLinearAOStrip(0, 0.003, deckCenterZ + deckL * 0.5 + 0.07, deckW + 0.2, 0.34, 0);
      this.addLinearAOStrip(-deckW * 0.5 - 0.07, 0.003, deckCenterZ, deckL + 0.2, 0.34, -Math.PI * 0.5);
      this.addLinearAOStrip(deckW * 0.5 + 0.07, 0.003, deckCenterZ, deckL + 0.2, 0.34, Math.PI * 0.5);

      // 3. 矩形コンクリートパラペット壁＋亜鉛メッキ笠木＋スパン別フレーム付きスモーク防風安全柵
      this.buildRooftopParapetAndSafetyFence();

      // 4. 高密度卓球台（濃紺インディゴ2分割天板 + 暗色裏面遮蔽板 + H脚キャスター + Cクランプ透かしネット）
      this.buildDetailedPingPongTable();

      // 5. サーブ待機ボールの下で脈動する真鍮リング
      this.serveCueRing = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.012, 14, 28), this.materials.socketGlowRing);
      this.serveCueRing.rotation.x = Math.PI * 0.5;
      this.serveCueRing.position.set(0.24, 0.768, 1.38);
      this.scene.add(this.serveCueRing);

      // 6. 卓球台右脇の「3本先取 実物ピンポン玉トレー」
      this.playerTraySlots = [];
      this.opponentTraySlots = [];
      this.buildScoreBallTray(1.53, 1.05, true);
      this.buildScoreBallTray(1.53, -1.05, false);

      // 7. コート左奥隅の「負けて小さくなった相手ラケット蓄積マット＆木製スタンド枠」
      const matShape = createRoundedRectShape(0.95, 2.95, 0.14);
      const matGeom = new THREE.ExtrudeGeometry(matShape, {
        depth: 0.020, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 3
      });
      matGeom.rotateX(-Math.PI * 0.5);
      matGeom.computeBoundingBox();
      matGeom.translate(0, 0.026 - matGeom.boundingBox.min.y, 0);
      projectBoxLikeUVs(matGeom, 2, 4);
      const cornerMat = new THREE.Mesh(matGeom, this.materials.cornerMatFabric);
      cornerMat.position.set(-2.02, 0.0, -0.82);
      cornerMat.receiveShadow = true;
      cornerMat.castShadow = true;
      this.scene.add(cornerMat);
      this.addContactAO(-2.02, 0.029, -0.82, 0.68, 1.68);

      const railCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-2.22, 0.055, -2.18),
        new THREE.Vector3(-2.22, 0.245, -2.12),
        new THREE.Vector3(-2.22, 0.245, 0.52),
        new THREE.Vector3(-2.22, 0.055, 0.58)
      ]);
      const rackRail = new THREE.Mesh(new THREE.TubeGeometry(railCurve, 32, 0.026, 14, false), this.materials.racketBladeWood);
      rackRail.castShadow = true;
      this.scene.add(rackRail);

      // 8. コート周辺備品・ボタニカルプランター植栽・手前左右端前景フレーミング設備
      this.buildArenaInstancedProps();
      this.buildForegroundFramingProps();
    }

    buildPerimeterDrainGratings() {
      const grateSpecs = [
        { x: -3.20, z: -12.92, yaw: 0 },
        { x: 3.20,  z: -12.92, yaw: 0 },
        { x: -12.72, z: -4.20, yaw: Math.PI * 0.5 },
        { x: 12.72,  z: -4.20, yaw: Math.PI * 0.5 }
      ];
      const barCountPerGrate = 11;
      const barGeom = createBeveledBlockGeometry(0.028, 0.014, 0.22, 0.004, 0.003);
      const railGeom = createBeveledBlockGeometry(0.86, 0.016, 0.024, 0.004, 0.003);

      const barInst = new THREE.InstancedMesh(
        barGeom,
        this.materials.steelFrame.clone(),
        grateSpecs.length * barCountPerGrate
      );
      const railInst = new THREE.InstancedMesh(
        railGeom,
        this.materials.darkCastMetal.clone(),
        grateSpecs.length * 2
      );
      barInst.receiveShadow = true;
      railInst.receiveShadow = true;

      const dummy = new THREE.Object3D();
      let bIdx = 0;
      let rIdx = 0;

      for (let g = 0; g < grateSpecs.length; g++) {
        const gs = grateSpecs[g];
        const cosY = Math.cos(gs.yaw);
        const sinY = Math.sin(gs.yaw);

        for (let s = -1; s <= 1; s += 2) {
          const lz = s * 0.105;
          dummy.position.set(gs.x + lz * sinY, 0.002, gs.z + lz * cosY);
          dummy.rotation.set(0, gs.yaw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          railInst.setMatrixAt(rIdx++, dummy.matrix);
        }

        for (let k = 0; k < barCountPerGrate; k++) {
          const lx = -0.38 + (k / (barCountPerGrate - 1)) * 0.76;
          dummy.position.set(gs.x + lx * cosY, 0.002, gs.z - lx * sinY);
          dummy.rotation.set(0, gs.yaw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          barInst.setMatrixAt(bIdx++, dummy.matrix);
        }
      }
      barInst.instanceMatrix.needsUpdate = true;
      railInst.instanceMatrix.needsUpdate = true;
      this.scene.add(barInst);
      this.scene.add(railInst);
    }

    buildRooftopParapetAndSafetyFence() {
      const wallH = 1.06;
      const wallT = 0.28;

      const wallSpecs = [
        { x: 0, z: -13.2, w: 26.28, d: wallT },
        { x: 0, z: 10.8, w: 26.28, d: wallT },
        { x: -13.0, z: -1.2, w: wallT, d: 23.72 },
        { x: 13.0, z: -1.2, w: wallT, d: 23.72 }
      ];

      for (let i = 0; i < wallSpecs.length; i++) {
        const ws = wallSpecs[i];
        const wGeom = createBeveledBlockGeometry(ws.w, wallH, ws.d, 0.02, 0.015, [4.8, 4.8]);
        const wMesh = new THREE.Mesh(wGeom, this.materials.rooftopConcrete);
        wMesh.position.set(ws.x, 0, ws.z);
        wMesh.castShadow = true;
        wMesh.receiveShadow = true;
        this.scene.add(wMesh);

        const capW = ws.w > ws.d ? ws.w + 0.04 : 0.34;
        const capD = ws.d > ws.w ? ws.d + 0.04 : 0.34;
        const capGeom = createBeveledBlockGeometry(capW, 0.048, capD, 0.012, 0.008);
        const capMesh = new THREE.Mesh(capGeom, this.materials.steelFrame);
        capMesh.position.set(ws.x, wallH, ws.z);
        capMesh.castShadow = true;
        capMesh.receiveShadow = true;
        this.scene.add(capMesh);
      }

      // パラペット笠木上の転落防止スチール支柱（北11スパン12本、西東各10スパン11本）
      const postPositions = [];
      const northSpans = 11;
      for (let i = 0; i <= northSpans; i++) {
        const px = -12.6 + (25.2 * i) / northSpans;
        postPositions.push({ x: px, z: -13.2 });
      }
      const sideSpans = 10;
      for (let i = 0; i <= sideSpans; i++) {
        const pz = -12.8 + (22.4 * i) / sideSpans;
        postPositions.push({ x: -13.0, z: pz });
        postPositions.push({ x: 13.0, z: pz });
      }

      const fenceH = 1.12;
      const postGeom = new THREE.CylinderGeometry(0.028, 0.030, fenceH, 16);
      const postInst = new THREE.InstancedMesh(postGeom, this.materials.steelFrame.clone(), postPositions.length);
      postInst.castShadow = true;
      postInst.receiveShadow = true;

      const flangeGeom = createBeveledBlockGeometry(0.12, 0.024, 0.12, 0.02, 0.005);
      const flangeInst = new THREE.InstancedMesh(flangeGeom, this.materials.darkCastMetal.clone(), postPositions.length);

      const dummy = new THREE.Object3D();
      for (let i = 0; i < postPositions.length; i++) {
        const p = postPositions[i];
        dummy.position.set(p.x, wallH + 0.048 + fenceH * 0.5, p.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        postInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(p.x, wallH + 0.046, p.z);
        dummy.updateMatrix();
        flangeInst.setMatrixAt(i, dummy.matrix);
      }
      postInst.instanceMatrix.needsUpdate = true;
      flangeInst.instanceMatrix.needsUpdate = true;
      this.scene.add(postInst);
      this.scene.add(flangeInst);

      // 上下2段の横桟パイプ
      const railHeights = [wallH + 0.20, wallH + fenceH - 0.02];
      for (let r = 0; r < railHeights.length; r++) {
        const ry = railHeights[r];
        const northRail = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 25.8, 14), this.materials.steelFrame);
        northRail.rotation.z = Math.PI * 0.5;
        northRail.position.set(0, ry, -13.2);
        northRail.castShadow = true;
        this.scene.add(northRail);

        for (let side = -1; side <= 1; side += 2) {
          const sideRail = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 22.8, 14), this.materials.steelFrame);
          sideRail.rotation.x = Math.PI * 0.5;
          sideRail.position.set(side * 13.0, ry, -1.6);
          sideRail.castShadow = true;
          this.scene.add(sideRail);
        }
      }

      // スパン別独立スモーク防風ポリカパネル（北11スパン: 2.18×0.82m、東西各10スパン: 2.14×0.82m）＋上下濃色Uチャンネル枠＋支柱クランプ金具
      const panelCenterY = wallH + 0.66;
      const panelH = 0.82;
      const northPanelGeom = new THREE.PlaneGeometry(2.18, panelH);
      const sidePanelGeom = new THREE.PlaneGeometry(2.14, panelH);

      const totalSpans = northSpans + sideSpans * 2; // 31スパン
      const uChannelGeom = createBeveledBlockGeometry(1.0, 0.032, 0.036, 0.005, 0.004);
      const uChannelInst = new THREE.InstancedMesh(uChannelGeom, this.materials.darkCastMetal.clone(), totalSpans * 2);
      uChannelInst.castShadow = true;

      const clampGeom = createBeveledBlockGeometry(0.068, 0.042, 0.056, 0.008, 0.004);
      const clampInst = new THREE.InstancedMesh(clampGeom, this.materials.darkCastMetal.clone(), totalSpans * 4);

      let uIdx = 0;
      let cIdx = 0;

      // 北面 11スパン
      const northStep = 25.2 / northSpans;
      for (let i = 0; i < northSpans; i++) {
        const cx = -12.6 + (i + 0.5) * northStep;
        const pMesh = new THREE.Mesh(northPanelGeom, this.materials.windbreakGlass);
        pMesh.position.set(cx, panelCenterY, -13.2);
        this.scene.add(pMesh);

        for (let tb = -1; tb <= 1; tb += 2) {
          const uy = panelCenterY + tb * (panelH * 0.5) - 0.016;
          dummy.position.set(cx, uy, -13.2);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(2.20, 1, 1);
          dummy.updateMatrix();
          uChannelInst.setMatrixAt(uIdx++, dummy.matrix);
        }

        for (let lr = -1; lr <= 1; lr += 2) {
          for (let tb = -1; tb <= 1; tb += 2) {
            dummy.position.set(cx + lr * 1.11, panelCenterY + tb * 0.28, -13.2);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            clampInst.setMatrixAt(cIdx++, dummy.matrix);
          }
        }
      }

      // 西面・東面 各10スパン
      const sideStep = 22.4 / sideSpans;
      for (let side = -1; side <= 1; side += 2) {
        const sx = side * 13.0;
        const rotY = -side * Math.PI * 0.5;
        for (let i = 0; i < sideSpans; i++) {
          const cz = -12.8 + (i + 0.5) * sideStep;
          const pMesh = new THREE.Mesh(sidePanelGeom, this.materials.windbreakGlass);
          pMesh.rotation.y = rotY;
          pMesh.position.set(sx, panelCenterY, cz);
          this.scene.add(pMesh);

          for (let tb = -1; tb <= 1; tb += 2) {
            const uy = panelCenterY + tb * (panelH * 0.5) - 0.016;
            dummy.position.set(sx, uy, cz);
            dummy.rotation.set(0, Math.PI * 0.5, 0);
            dummy.scale.set(2.16, 1, 1);
            dummy.updateMatrix();
            uChannelInst.setMatrixAt(uIdx++, dummy.matrix);
          }

          for (let lr = -1; lr <= 1; lr += 2) {
            for (let tb = -1; tb <= 1; tb += 2) {
              dummy.position.set(sx, panelCenterY + tb * 0.28, cz + lr * 1.09);
              dummy.rotation.set(0, Math.PI * 0.5, 0);
              dummy.scale.set(1, 1, 1);
              dummy.updateMatrix();
              clampInst.setMatrixAt(cIdx++, dummy.matrix);
            }
          }
        }
      }

      uChannelInst.instanceMatrix.needsUpdate = true;
      clampInst.instanceMatrix.needsUpdate = true;
      this.scene.add(uChannelInst);
      this.scene.add(clampInst);
    }

    buildDetailedPingPongTable() {
      const halfW = 2.70;
      const halfL = 2.296;
      const bevel = 0.006;

      for (let hIdx = 0; hIdx < 2; hIdx++) {
        const isNear = hIdx === 1;
        const centerZ = isNear ? 1.152 : -1.152;
        const shape = createRoundedRectShape(halfW - bevel * 2, halfL - bevel * 2, 0.024);
        const geom = new THREE.ExtrudeGeometry(shape, {
          depth: 0.032,
          bevelEnabled: true,
          bevelThickness: bevel,
          bevelSize: bevel,
          bevelSegments: 4
        });
        geom.rotateX(-Math.PI * 0.5);
        geom.computeBoundingBox();
        geom.translate(0, 0.760 - geom.boundingBox.max.y, centerZ);
        geom.computeVertexNormals();

        const pos = geom.attributes.position;
        const norm = geom.attributes.normal;
        const uv = new Float32Array(pos.count * 2);
        for (let i = 0; i < pos.count; i++) {
          const wx = pos.getX(i);
          const wz = pos.getZ(i);
          const ny = norm.getY(i);
          if (ny > 0.35) {
            uv[i * 2] = Math.max(0, Math.min(1, (wx + 1.35) / 2.70));
            uv[i * 2 + 1] = Math.max(0, Math.min(1, 1.0 - (wz + 2.30) / 4.60));
          } else {
            uv[i * 2] = 0.008;
            uv[i * 2 + 1] = 0.5;
          }
        }
        geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));

        const halfMesh = new THREE.Mesh(geom, this.materials.tableTop);
        halfMesh.castShadow = true;
        halfMesh.receiveShadow = true;
        this.scene.add(halfMesh);
      }

      // 天板裏面のエプロン枠内側に暗色裏板（2.50m × 4.40m, y = 0.722 下向き）を貼り、照り返しを遮断して台下の濃い影溜まりを形成
      const underBaffle = new THREE.Mesh(new THREE.PlaneGeometry(2.50, 4.40), this.materials.athleteDark);
      underBaffle.rotation.x = Math.PI * 0.5;
      underBaffle.position.set(0, 0.722, 0);
      underBaffle.castShadow = true;
      this.scene.add(underBaffle);

      // 天板外縁から 0.04m セットバックした濃色スチールエプロン枠
      const apronOuter = createRoundedRectShape(2.62, 4.52, 0.04);
      const apronInner = createRoundedRectShape(2.55, 4.45, 0.03);
      apronOuter.holes.push(apronInner);
      const apronGeom = new THREE.ExtrudeGeometry(apronOuter, {
        depth: 0.056, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.005, bevelSegments: 2
      });
      apronGeom.rotateX(-Math.PI * 0.5);
      apronGeom.computeBoundingBox();
      apronGeom.translate(0, 0.716 - apronGeom.boundingBox.max.y, 0);
      projectBoxLikeUVs(apronGeom, 2, 3);
      const apronMesh = new THREE.Mesh(apronGeom, this.materials.darkCastMetal);
      apronMesh.castShadow = true;
      apronMesh.receiveShadow = true;
      this.scene.add(apronMesh);

      const deckY = 0.026;
      const outerLegGeom = createBeveledBlockGeometry(0.054, 0.65, 0.054, 0.010, 0.006);
      const adjusterGeom = createSolidLatheGeometry([
        [0.0, 0.0],
        [0.044, 0.004],
        [0.040, 0.022],
        [0.018, 0.028],
        [0.018, 0.052],
        [0.0, 0.054]
      ], 24);

      const legCoords = [
        [-1.04, -1.74], [1.04, -1.74],
        [-1.04, 1.74], [1.04, 1.74]
      ];
      for (let i = 0; i < legCoords.length; i++) {
        const lx = legCoords[i][0];
        const lz = legCoords[i][1];

        const leg = new THREE.Mesh(outerLegGeom, this.materials.darkCastMetal);
        leg.position.set(lx, deckY + 0.048, lz);
        leg.castShadow = true;
        leg.receiveShadow = true;
        this.scene.add(leg);

        const foot = new THREE.Mesh(adjusterGeom, this.materials.athleteDark);
        foot.position.set(lx, deckY, lz);
        foot.castShadow = true;
        this.scene.add(foot);

        const braceZ = lz > 0 ? lz - 0.52 : lz + 0.52;
        const braceCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(lx, deckY + 0.24, lz),
          new THREE.Vector3(lx * 0.92, 0.70, braceZ)
        ]);
        const brace = new THREE.Mesh(new THREE.TubeGeometry(braceCurve, 8, 0.014, 12, false), this.materials.steelFrame);
        brace.castShadow = true;
        this.scene.add(brace);

        this.addContactAO(lx, deckY + 0.003, lz, 0.22, 0.22);
      }

      for (let sz = -1; sz <= 1; sz += 2) {
        const crossTie = new THREE.Mesh(
          createBeveledBlockGeometry(2.04, 0.036, 0.036, 0.008, 0.005),
          this.materials.darkCastMetal
        );
        crossTie.position.set(0, deckY + 0.48, sz * 1.74);
        crossTie.castShadow = true;
        this.scene.add(crossTie);
      }

      const hPostGeom = createBeveledBlockGeometry(0.048, 0.55, 0.048, 0.010, 0.005);
      const hBeamGeom = createBeveledBlockGeometry(1.76, 0.044, 0.044, 0.008, 0.005);
      const wheelGeom = new THREE.CylinderGeometry(0.052, 0.052, 0.038, 24);
      wheelGeom.rotateZ(Math.PI * 0.5);

      const hZList = [-0.54, 0.54];
      for (let hi = 0; hi < hZList.length; hi++) {
        const hz = hZList[hi];
        const zSign = hz < 0 ? -1 : 1;

        const lowBeam = new THREE.Mesh(hBeamGeom, this.materials.darkCastMetal);
        lowBeam.position.set(0, deckY + 0.135, hz);
        lowBeam.castShadow = true;
        this.scene.add(lowBeam);

        const highBeam = new THREE.Mesh(hBeamGeom, this.materials.darkCastMetal);
        highBeam.position.set(0, deckY + 0.56, hz);
        highBeam.castShadow = true;
        this.scene.add(highBeam);

        for (let sx = -1; sx <= 1; sx += 2) {
          const hx = sx * 0.86;
          const vPost = new THREE.Mesh(hPostGeom, this.materials.darkCastMetal);
          vPost.position.set(hx, deckY + 0.135, hz);
          vPost.castShadow = true;
          this.scene.add(vPost);

          const fork = new THREE.Mesh(
            createBeveledBlockGeometry(0.054, 0.072, 0.068, 0.012, 0.005),
            this.materials.steelFrame
          );
          fork.position.set(hx, deckY + 0.066, hz);
          fork.castShadow = true;
          this.scene.add(fork);

          const wheel = new THREE.Mesh(wheelGeom, this.materials.athleteDark);
          wheel.position.set(hx, deckY + 0.052, hz + zSign * 0.012);
          wheel.castShadow = true;
          this.scene.add(wheel);

          const hubCap = new THREE.Mesh(
            new THREE.CylinderGeometry(0.020, 0.020, 0.042, 16).rotateZ(Math.PI * 0.5),
            this.materials.steelFrame
          );
          hubCap.position.copy(wheel.position);
          this.scene.add(hubCap);

          const linkCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(hx, deckY + 0.24, hz),
            new THREE.Vector3(hx * 0.96, 0.69, hz + zSign * 0.68)
          ]);
          const linkTube = new THREE.Mesh(new THREE.TubeGeometry(linkCurve, 10, 0.015, 14, false), this.materials.steelFrame);
          linkTube.castShadow = true;
          this.scene.add(linkTube);

          this.addContactAO(hx, deckY + 0.003, hz, 0.20, 0.20);
        }
      }

      // 台下全体を強く引き締める大判乗算 Contact AO (1.96m × 2.86m)
      this.addContactAO(0, deckY + 0.002, 0, 1.96, 2.86);

      // 重厚なCクランプ式ネット支柱＋実透過ネット
      const clampShape = new THREE.Shape();
      clampShape.moveTo(0.0, 0.690);
      clampShape.lineTo(0.115, 0.690);
      clampShape.lineTo(0.115, 0.772);
      clampShape.lineTo(0.020, 0.772);
      clampShape.lineTo(0.020, 0.756);
      clampShape.lineTo(0.088, 0.756);
      clampShape.lineTo(0.088, 0.712);
      clampShape.lineTo(0.0, 0.712);
      clampShape.closePath();

      const clampGeom = new THREE.ExtrudeGeometry(clampShape, {
        depth: 0.048, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.005, bevelSegments: 2
      });
      clampGeom.translate(0, 0, -0.024);
      projectBoxLikeUVs(clampGeom, 1, 1);

      const screwGeom = createSolidLatheGeometry([
        [0.0, 0.0],
        [0.026, 0.003],
        [0.026, 0.016],
        [0.010, 0.020],
        [0.010, 0.056],
        [0.0, 0.058]
      ], 20);

      const postGeom = createSolidLatheGeometry([
        [0.0, 0.0],
        [0.022, 0.004],
        [0.021, 0.215],
        [0.026, 0.225],
        [0.014, 0.238],
        [0.0, 0.240]
      ], 24);

      for (let side = -1; side <= 1; side += 2) {
        const clampGroup = new THREE.Group();
        clampGroup.position.set(side * 1.335, 0, 0);
        if (side < 0) clampGroup.scale.x = -1;

        const cBracket = new THREE.Mesh(clampGeom, this.materials.darkCastMetal);
        cBracket.castShadow = true;
        clampGroup.add(cBracket);

        const thumbScrew = new THREE.Mesh(screwGeom, this.materials.brassMetal);
        thumbScrew.position.set(0.048, 0.642, 0);
        thumbScrew.castShadow = true;
        clampGroup.add(thumbScrew);

        const vPost = new THREE.Mesh(postGeom, this.materials.steelFrame);
        vPost.position.set(0.105, 0.735, 0);
        vPost.castShadow = true;
        clampGroup.add(vPost);

        this.scene.add(clampGroup);
      }

      const netCloth = new THREE.Mesh(new THREE.PlaneGeometry(2.86, 0.176, 32, 6), this.materials.netMesh);
      const netPos = netCloth.geometry.attributes.position;
      for (let i = 0; i < netPos.count; i++) {
        const nx = netPos.getX(i) / 1.43;
        const sag = (1 - nx * nx) * -0.008;
        netPos.setY(i, netPos.getY(i) + sag);
        netPos.setZ(i, Math.sin(nx * Math.PI * 0.5) * 0.006);
      }
      netCloth.geometry.computeVertexNormals();
      netCloth.position.set(0, 0.858, 0);
      netCloth.castShadow = true;
      netCloth.receiveShadow = true;
      if (THREE.MeshDepthMaterial && THREE.RGBADepthPacking) {
        netCloth.customDepthMaterial = new THREE.MeshDepthMaterial({
          depthPacking: THREE.RGBADepthPacking,
          map: this.materials.netMesh.map,
          alphaTest: 0.42
        });
      }
      this.scene.add(netCloth);

      const tapeGeom = createBeveledBlockGeometry(2.87, 0.022, 0.008, 0.002, 0.002);
      const tPos = tapeGeom.attributes.position;
      for (let i = 0; i < tPos.count; i++) {
        const nx = tPos.getX(i) / 1.435;
        tPos.setY(i, tPos.getY(i) + (1 - Math.min(1, nx * nx)) * -0.008);
      }
      tapeGeom.computeVertexNormals();
      const topTape = new THREE.Mesh(tapeGeom, this.materials.pingPongBall);
      topTape.position.set(0, 0.942, 0);
      topTape.castShadow = true;
      this.scene.add(topTape);
    }

    buildScoreBallTray(x, centerZ, isPlayerSide) {
      const trayShape = createRoundedRectShape(0.24, 1.04, 0.08);
      const trayGeom = new THREE.ExtrudeGeometry(trayShape, {
        depth: 0.042, bevelEnabled: true, bevelThickness: 0.009, bevelSize: 0.009, bevelSegments: 3
      });
      trayGeom.rotateX(Math.PI * 0.5);
      projectBoxLikeUVs(trayGeom, 1, 2);
      const trayMat = isPlayerSide ? this.materials.racketBladeWood : this.materials.tableApronWood;
      const tray = new THREE.Mesh(trayGeom, trayMat);
      tray.position.set(x, 0.745, centerZ);
      tray.castShadow = true;
      tray.receiveShadow = true;
      this.scene.add(tray);

      const armCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(1.30, 0.708, centerZ),
        new THREE.Vector3(x, 0.708, centerZ)
      ]);
      const arm = new THREE.Mesh(new THREE.TubeGeometry(armCurve, 8, 0.017, 12, false), this.materials.darkCastMetal);
      this.scene.add(arm);

      for (let i = 0; i < 3; i++) {
        const sz = centerZ + (i - 1) * 0.31;
        const cupRing = new THREE.Mesh(
          new THREE.TorusGeometry(0.068, 0.013, 14, 24),
          isPlayerSide ? this.materials.brassMetal : this.materials.steelFrame
        );
        cupRing.rotation.x = Math.PI * 0.5;
        cupRing.position.set(x, 0.752, sz);
        this.scene.add(cupRing);

        this.addContactAO(x, 0.749, sz, 0.068, 0.068);

        const slotVec = new THREE.Vector3(x, 0.805, sz);
        if (isPlayerSide) this.playerTraySlots.push(slotVec);
        else this.opponentTraySlots.push(slotVec);
      }
    }

    // -----------------------------------------------------------------------
    // 前景レイヤー（操作領域 x∈[-1.65,+1.65], z∈[1.62,2.55] 外の左右コート脇フレーミング設備）
    // -----------------------------------------------------------------------
    buildForegroundFramingProps() {
      // ① 左手前コート脇設備：予備ラケット・タオル掛けスタンド（屋上外縁 (-3.55, 3.55) ＆ 開始画角下左端 (-2.08, 2.56)）
      const buildTowelStand = (px, py, pz, yaw, heightM) => {
        const g = new THREE.Group();
        g.position.set(px, py, pz);
        g.rotation.y = yaw;

        const baseFootGeom = createBeveledBlockGeometry(0.044, 0.028, 0.36, 0.010, 0.004);
        for (let sx = -1; sx <= 1; sx += 2) {
          const foot = new THREE.Mesh(baseFootGeom, this.materials.darkCastMetal);
          foot.position.set(sx * 0.24, 0, 0);
          foot.castShadow = true;
          g.add(foot);
        }

        const standArch = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.24, 0.02, 0),
          new THREE.Vector3(-0.24, heightM, 0),
          new THREE.Vector3(0.24, heightM, 0),
          new THREE.Vector3(0.24, 0.02, 0)
        ]);
        const frame = new THREE.Mesh(new THREE.TubeGeometry(standArch, 22, 0.016, 10, false), this.materials.darkCastMetal);
        frame.castShadow = true;
        g.add(frame);

        const midBar = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.46, 10), this.materials.steelFrame);
        midBar.rotation.z = Math.PI * 0.5;
        midBar.position.set(0, heightM * 0.52, 0);
        g.add(midBar);

        // 掛けられた濃紺＆ティールのスポーツタオル
        const towelMat = this.materials.athleteFabric.clone();
        towelMat.color.setHex(0x1f497d);
        const towel = new THREE.Mesh(
          createBeveledBlockGeometry(0.24, 0.26, 0.042, 0.016, 0.007),
          towelMat
        );
        towel.position.set(-0.08, heightM - 0.14, 0.005);
        towel.castShadow = true;
        g.add(towel);

        // 下段ラックに立て掛けた予備ラケット
        const spareRacket = buildBaseRacketMesh(
          THREE,
          this.materials,
          this.materials.tackyRubberCrimson,
          this.materials.tackyRubberCobalt
        );
        spareRacket.scale.setScalar(0.46);
        spareRacket.position.set(0.11, 0.24, 0.06);
        spareRacket.rotation.set(-0.34, 0.22, -0.18);
        g.add(spareRacket);

        this.scene.add(g);
        this.addContactAO(px, py + 0.003, pz, 0.36, 0.24, -yaw);
      };

      // ② 右手前コート脇設備：濃色ラバーマット上のクーラージャグ＆折りたたみ審判スツール
      const buildCoolerAndStool = (px, py, pz, yaw) => {
        const g = new THREE.Group();
        g.position.set(px, py, pz);
        g.rotation.y = yaw;

        // 濃色ラバーマット
        const mat = new THREE.Mesh(
          createBeveledBlockGeometry(0.68, 0.016, 0.44, 0.04, 0.005),
          this.materials.athleteDark
        );
        mat.receiveShadow = true;
        g.add(mat);

        // 折りたたみX脚スツール（高さ 0.38m）
        const seatMat = this.materials.barrierFabric.clone();
        seatMat.color.setHex(0x1b334d);
        const seat = new THREE.Mesh(
          createBeveledBlockGeometry(0.30, 0.024, 0.26, 0.02, 0.006),
          seatMat
        );
        seat.position.set(-0.14, 0.36, 0);
        seat.castShadow = true;
        g.add(seat);

        const xPairs = [
          [[-0.25, 0.02, -0.10], [-0.03, 0.36, -0.10]],
          [[-0.03, 0.02, -0.10], [-0.25, 0.36, -0.10]],
          [[-0.25, 0.02,  0.10], [-0.03, 0.36,  0.10]],
          [[-0.03, 0.02,  0.10], [-0.25, 0.36,  0.10]]
        ];
        for (let i = 0; i < xPairs.length; i++) {
          const lc = new THREE.CatmullRomCurve3([
            new THREE.Vector3(xPairs[i][0][0], xPairs[i][0][1], xPairs[i][0][2]),
            new THREE.Vector3(xPairs[i][1][0], xPairs[i][1][1], xPairs[i][1][2])
          ]);
          const leg = new THREE.Mesh(new THREE.TubeGeometry(lc, 6, 0.011, 8, false), this.materials.steelFrame);
          leg.castShadow = true;
          g.add(leg);
        }

        // スツール上の保温クーラージャグ（全高 0.68m）
        const jugGeom = createSolidLatheGeometry([
          [0.0, 0.0],
          [0.115, 0.006],
          [0.122, 0.24],
          [0.116, 0.27],
          [0.0, 0.275]
        ], 22);
        const jugBody = new THREE.Mesh(jugGeom, this.materials.partPlasticCobalt);
        jugBody.position.set(-0.14, 0.382, 0);
        jugBody.castShadow = true;
        g.add(jugBody);

        const jugLid = new THREE.Mesh(new THREE.CylinderGeometry(0.126, 0.126, 0.036, 22), this.materials.athleteDark);
        jugLid.position.set(-0.14, 0.655, 0);
        jugLid.castShadow = true;
        g.add(jugLid);

        const handleArch = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.23, 0.66, 0),
          new THREE.Vector3(-0.14, 0.73, 0),
          new THREE.Vector3(-0.05, 0.66, 0)
        ]);
        const jugHandle = new THREE.Mesh(new THREE.TubeGeometry(handleArch, 12, 0.010, 8, false), this.materials.athleteDark);
        g.add(jugHandle);

        // 脇に置いたスペアボトル
        const subBottle = new THREE.Mesh(
          createSolidLatheGeometry([[0, 0], [0.042, 0.004], [0.044, 0.19], [0.024, 0.24], [0, 0.25]], 18),
          this.materials.partPlasticAmber
        );
        subBottle.position.set(0.18, 0.016, 0.04);
        subBottle.castShadow = true;
        g.add(subBottle);

        this.scene.add(g);
        this.addContactAO(px, py + 0.003, pz, 0.44, 0.30, -yaw);
      };

      // 外側屋上スラブ上のコート脇ステーション（仕様座標 (-3.55, 3.55) / (3.65, 3.45)）
      buildTowelStand(-3.55, 0.0, 3.55, 0.38, 0.74);
      buildCoolerAndStool(3.65, 0.0, 3.45, -0.36);

      // 開始画面 (1194×834) の下左右端を逆光シルエットで締めるデッキ端フレーミング（操作領域外 |x|>2.04）
      buildTowelStand(-2.08, 0.026, 2.58, 0.42, 0.66);
      buildCoolerAndStool(2.12, 0.026, 2.52, -0.38);
    }

    // -----------------------------------------------------------------------
    // コート周辺備品（バリケード8基・専用一枚板木目ベンチ5基・脱球体ロゼット植栽6基・ボールキャディ2基）
    // -----------------------------------------------------------------------
    buildArenaInstancedProps() {
      const barrierOuterCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.71, 0.04, 0),
        new THREE.Vector3(-0.71, 0.68, 0),
        new THREE.Vector3(0.71, 0.68, 0),
        new THREE.Vector3(0.71, 0.04, 0)
      ], true);
      const barrierFrameGeom = new THREE.TubeGeometry(barrierOuterCurve, 32, 0.017, 12, true);
      const barrierFootGeom = createBeveledBlockGeometry(0.036, 0.032, 0.34, 0.012, 0.005);

      const clothGeom = new THREE.PlaneGeometry(1.34, 0.48, 12, 5);
      const cPos = clothGeom.attributes.position;
      for (let i = 0; i < cPos.count; i++) {
        const u = cPos.getX(i) / 0.67;
        const v = cPos.getY(i) / 0.24;
        const sag = (1 - u * u) * (1 - v * v) * 0.022;
        cPos.setZ(i, sag);
        cPos.setY(i, cPos.getY(i) - (1 - u * u) * 0.010);
      }
      clothGeom.computeVertexNormals();

      const barrierSpecs = [
        { x: 3.48, z: -1.92, yaw: -Math.PI * 0.5 + 0.032, tint: 0x152b44 },
        { x: 3.50, z: -0.10, yaw: -Math.PI * 0.5 - 0.024, tint: 0x13273e },
        { x: 3.46, z: 1.72, yaw: -Math.PI * 0.5 + 0.041, tint: 0x162e48 },
        { x: -3.48, z: -2.35, yaw: Math.PI * 0.5 - 0.036, tint: 0x142940 },
        { x: -3.46, z: -0.55, yaw: Math.PI * 0.5 + 0.028, tint: 0x152c45 },
        { x: -2.28, z: -5.05, yaw: 0.042, tint: 0x13273e },
        { x: 0.00, z: -5.12, yaw: -0.024, tint: 0x162d46 },
        { x: 2.28, z: -5.02, yaw: -0.038, tint: 0x14283f }
      ];

      for (let i = 0; i < barrierSpecs.length; i++) {
        const bs = barrierSpecs[i];
        const bGroup = new THREE.Group();
        bGroup.position.set(bs.x, 0, bs.z);
        bGroup.rotation.y = bs.yaw;

        const frame = new THREE.Mesh(barrierFrameGeom, this.materials.steelFrame);
        frame.castShadow = true;
        bGroup.add(frame);

        for (let sx = -1; sx <= 1; sx += 2) {
          const foot = new THREE.Mesh(barrierFootGeom, this.materials.darkCastMetal);
          foot.position.set(sx * 0.71, 0.0, 0);
          foot.castShadow = true;
          bGroup.add(foot);
        }

        const clothMat = this.materials.barrierFabric.clone();
        clothMat.color.setHex(bs.tint);
        const cloth = new THREE.Mesh(clothGeom, clothMat);
        cloth.position.set(0, 0.38, 0);
        cloth.castShadow = true;
        cloth.receiveShadow = true;
        bGroup.add(cloth);

        this.scene.add(bGroup);
        this.addContactAO(bs.x, 0.003, bs.z, 0.84, 0.26, -bs.yaw);
      }

      // ② 背もたれ・鋳鉄フレーム付き木製屋上ベンチ5基（専用一枚板 benchSlatWood ＋ 中〜濃色ウッド染色）
      const benchSpecs = [
        { x: 4.46, z: -2.45, yaw: -Math.PI * 0.5 - 0.14, woodTint: 0xd49b6a, prop: 'crate_bottles' },
        { x: 4.62, z: -0.20, yaw: -Math.PI * 0.5 + 0.06, woodTint: 0xb87b4b, prop: 'towel_flask' },
        { x: 4.38, z: 1.95, yaw: -Math.PI * 0.5 + 0.18, woodTint: 0x965b34, prop: 'none' },
        { x: -4.46, z: -2.65, yaw: Math.PI * 0.5 + 0.15, woodTint: 0xa86b40, prop: 'sports_bag' },
        { x: -4.52, z: 0.60, yaw: Math.PI * 0.5 - 0.09, woodTint: 0xc48a5a, prop: 'draped_towel' }
      ];

      const slatGeom = createBeveledBlockGeometry(1.52, 0.028, 0.088, 0.012, 0.005);
      const castLegCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.02, 0.22),
        new THREE.Vector3(0, 0.41, 0.20),
        new THREE.Vector3(0, 0.41, -0.18),
        new THREE.Vector3(0, 0.77, -0.26)
      ]);
      const castFrameGeom = new THREE.TubeGeometry(castLegCurve, 24, 0.024, 12, false);
      const rearLegGeom = createBeveledBlockGeometry(0.044, 0.42, 0.048, 0.010, 0.004);
      const armCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.42, 0.19),
        new THREE.Vector3(0, 0.57, 0.15),
        new THREE.Vector3(0, 0.58, -0.21)
      ]);
      const armRestGeom = new THREE.TubeGeometry(armCurve, 18, 0.019, 10, false);

      for (let i = 0; i < benchSpecs.length; i++) {
        const b = benchSpecs[i];
        const bg = new THREE.Group();
        bg.position.set(b.x, 0, b.z);
        bg.rotation.y = b.yaw;

        const woodMat = this.materials.benchSlatWood.clone();
        woodMat.color.setHex(b.woodTint);

        for (let s = 0; s < 4; s++) {
          const slat = new THREE.Mesh(slatGeom, woodMat);
          slat.position.set(0, 0.405, 0.15 - s * 0.105);
          slat.castShadow = true;
          slat.receiveShadow = true;
          bg.add(slat);
        }
        for (let s = 0; s < 3; s++) {
          const bSlat = new THREE.Mesh(slatGeom, woodMat);
          bSlat.position.set(0, 0.52 + s * 0.105, -0.205 - s * 0.022);
          bSlat.rotation.x = 1.36;
          bSlat.castShadow = true;
          bSlat.receiveShadow = true;
          bg.add(bSlat);
        }

        for (let sx = -1; sx <= 1; sx += 2) {
          const lx = sx * 0.64;
          const cFrame = new THREE.Mesh(castFrameGeom, this.materials.darkCastMetal);
          cFrame.position.x = lx;
          cFrame.castShadow = true;
          bg.add(cFrame);

          const rLeg = new THREE.Mesh(rearLegGeom, this.materials.darkCastMetal);
          rLeg.position.set(lx, 0, -0.18);
          rLeg.castShadow = true;
          bg.add(rLeg);

          const arm = new THREE.Mesh(armRestGeom, this.materials.darkCastMetal);
          arm.position.x = lx;
          arm.castShadow = true;
          bg.add(arm);
        }

        this.attachBenchLifestyleProps(bg, b.prop);

        this.scene.add(bg);
        this.addContactAO(b.x, 0.003, b.z, 0.94, 0.44, -b.yaw);
      }

      this.buildRooftopPlanters();
      this.buildWheeledBallCaddies();
    }

    attachBenchLifestyleProps(benchGroup, propKind) {
      if (propKind === 'towel_flask') {
        const towelMat = this.materials.athleteFabric.clone();
        towelMat.color.setHex(0xd45646);
        const foldBottom = new THREE.Mesh(
          createBeveledBlockGeometry(0.32, 0.026, 0.22, 0.03, 0.008),
          towelMat
        );
        foldBottom.position.set(-0.26, 0.432, 0.02);
        foldBottom.rotation.y = 0.14;
        foldBottom.castShadow = true;
        benchGroup.add(foldBottom);

        const foldTop = new THREE.Mesh(
          createBeveledBlockGeometry(0.29, 0.024, 0.19, 0.03, 0.008),
          towelMat
        );
        foldTop.position.set(-0.25, 0.455, 0.025);
        foldTop.rotation.y = 0.08;
        foldTop.castShadow = true;
        benchGroup.add(foldTop);

        const flaskGeom = createSolidLatheGeometry([
          [0.0, 0.0],
          [0.042, 0.004],
          [0.043, 0.16],
          [0.026, 0.20],
          [0.028, 0.24],
          [0.0, 0.245]
        ], 20);
        const flask = new THREE.Mesh(flaskGeom, this.materials.partPlasticCyan);
        flask.position.set(0.06, 0.432, 0.04);
        flask.castShadow = true;
        benchGroup.add(flask);
      } else if (propKind === 'crate_bottles') {
        const crateGroup = new THREE.Group();
        crateGroup.position.set(0.98, 0.0, 0.06);
        crateGroup.rotation.y = 0.24;

        const crateBase = new THREE.Mesh(
          createBeveledBlockGeometry(0.36, 0.16, 0.28, 0.025, 0.008),
          this.materials.partPlasticAmber
        );
        crateBase.castShadow = true;
        crateBase.receiveShadow = true;
        crateGroup.add(crateBase);

        const bottleGeom = createSolidLatheGeometry([
          [0.0, 0.0],
          [0.036, 0.004],
          [0.037, 0.15],
          [0.018, 0.20],
          [0.019, 0.23],
          [0.0, 0.235]
        ], 18);
        const offsets = [[-0.08, -0.055], [0.08, -0.055], [-0.08, 0.055], [0.08, 0.055]];
        const capMat = this.materials.rubberDimpleCobalt || this.materials.rubberCobalt;
        for (let i = 0; i < offsets.length; i++) {
          const btl = new THREE.Mesh(bottleGeom, this.materials.windbreakGlass);
          btl.position.set(offsets[i][0], 0.08, offsets[i][1]);
          crateGroup.add(btl);

          const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.022, 14), capMat);
          cap.position.set(offsets[i][0], 0.31, offsets[i][1]);
          crateGroup.add(cap);
        }
        benchGroup.add(crateGroup);
      } else if (propKind === 'sports_bag') {
        const bagGroup = new THREE.Group();
        bagGroup.position.set(-1.02, 0.0, 0.10);
        bagGroup.rotation.y = -0.32;

        const bagMat = this.materials.athleteFabric.clone();
        bagMat.color.setHex(0x1f3654);
        const body = new THREE.Mesh(
          createBeveledBlockGeometry(0.50, 0.25, 0.26, 0.085, 0.024),
          bagMat
        );
        body.castShadow = true;
        body.receiveShadow = true;
        bagGroup.add(body);

        const pocket = new THREE.Mesh(
          createBeveledBlockGeometry(0.32, 0.15, 0.04, 0.04, 0.01),
          this.materials.partPlasticAmber
        );
        pocket.position.set(0, 0.05, 0.13);
        bagGroup.add(pocket);

        const strapCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.14, 0.22, 0.06),
          new THREE.Vector3(0, 0.33, 0.02),
          new THREE.Vector3(0.14, 0.22, 0.06)
        ]);
        const strap = new THREE.Mesh(new THREE.TubeGeometry(strapCurve, 16, 0.014, 10, false), this.materials.athleteDark);
        strap.castShadow = true;
        bagGroup.add(strap);

        benchGroup.add(bagGroup);
      } else if (propKind === 'draped_towel') {
        const towelMat = this.materials.athleteFabric.clone();
        towelMat.color.setHex(0x2f6fba);
        const draped = new THREE.Mesh(
          createBeveledBlockGeometry(0.28, 0.22, 0.045, 0.02, 0.008),
          towelMat
        );
        draped.position.set(0.34, 0.62, -0.22);
        draped.rotation.x = -0.18;
        draped.castShadow = true;
        benchGroup.add(draped);
      }
    }

    buildRooftopPlanters() {
      const planterSpecs = [
        { x: -5.65, z: -5.85, yaw: 0.22 },
        { x: 5.65, z: -5.85, yaw: -0.20 },
        { x: -7.15, z: -1.85, yaw: 1.48 },
        { x: 7.05, z: -3.65, yaw: -1.42 },
        { x: 6.85, z: 1.25, yaw: -1.62 },
        { x: -6.65, z: 2.20, yaw: 1.54 }
      ];

      const bodyGeom = createBeveledBlockGeometry(1.12, 0.42, 0.46, 0.035, 0.012);
      const rimGeom = createBeveledBlockGeometry(1.18, 0.055, 0.52, 0.040, 0.010);
      const soilGeom = createBeveledBlockGeometry(1.04, 0.03, 0.38, 0.02, 0.005);

      // 素の球体を完全廃止：5枚束複合ボタニカル・ロゼット葉群 24クラスター/鉢 × 6鉢 = 144インスタンス
      const clustersPerPlanter = 24;
      const totalClusters = planterSpecs.length * clustersPerPlanter;
      const rosetteGeom = createBotanicalRosetteGeometry();
      const leafInstMat = this.materials.foliageLeaf.clone();
      leafInstMat.color.setHex(0xffffff);
      leafInstMat.side = THREE.DoubleSide;
      const foliageInst = new THREE.InstancedMesh(rosetteGeom, leafInstMat, totalClusters);
      foliageInst.castShadow = true;
      foliageInst.receiveShadow = true;

      // 内部遮蔽影から日向新芽までの5階調ボタニカルパレット
      const palette5 = [
        new THREE.Color(0x163018), // 0: 下層内奥の深い遮蔽影
        new THREE.Color(0x234820), // 1: 中層影
        new THREE.Color(0x35662c), // 2: 標準葉
        new THREE.Color(0x4e863a), // 3: 日向葉
        new THREE.Color(0x6da84a)  // 4: 頂部新芽
      ];
      const dummy = new THREE.Object3D();
      const tmpCol = new THREE.Color();
      let leafIdx = 0;

      for (let i = 0; i < planterSpecs.length; i++) {
        const ps = planterSpecs[i];
        const pg = new THREE.Group();
        pg.position.set(ps.x, 0, ps.z);
        pg.rotation.y = ps.yaw;

        const box = new THREE.Mesh(bodyGeom, this.materials.terracottaPlanter);
        box.castShadow = true;
        box.receiveShadow = true;
        pg.add(box);

        const rim = new THREE.Mesh(rimGeom, this.materials.terracottaPlanter);
        rim.position.y = 0.41;
        rim.castShadow = true;
        rim.receiveShadow = true;
        pg.add(rim);

        const soil = new THREE.Mesh(soilGeom, this.materials.athleteDark);
        soil.position.y = 0.415;
        pg.add(soil);

        // 各鉢3本（計18本）の木質幹・枝（テーパー曲線TubeGeometry）
        const stemSeeds = [-0.30, 0.0, 0.30];
        for (let st = 0; st < 3; st++) {
          const bx = stemSeeds[st] + ((i + st) % 2 === 0 ? 0.02 : -0.02);
          const leanX = (st - 1) * 0.08;
          const leanZ = ((st + i) % 2 === 0 ? 1 : -1) * 0.05;
          const stemCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(bx, 0.42, 0.0),
            new THREE.Vector3(bx + leanX * 0.5, 0.54, leanZ * 0.6),
            new THREE.Vector3(bx + leanX, 0.66 + (st === 1 ? 0.05 : 0.0), leanZ)
          ]);
          const stemGeom = createTaperedCurveTubeGeometry(stemCurve, 8, 0.022, 0.008, 7);
          const stemMesh = new THREE.Mesh(stemGeom, this.materials.racketHandleWood);
          stemMesh.castShadow = true;
          pg.add(stemMesh);
        }

        this.scene.add(pg);
        this.addContactAO(ps.x, 0.003, ps.z, 0.74, 0.40, -ps.yaw);

        const cosY = Math.cos(ps.yaw);
        const sinY = Math.sin(ps.yaw);

        for (let k = 0; k < clustersPerPlanter; k++) {
          const colSlot = k % 8;
          const tier = Math.floor(k / 8); // 0=下層, 1=中層, 2=上層頂部
          const uSpan = (colSlot / 7.0) * 2.0 - 1.0; // -1..+1
          const lx = uSpan * (0.44 - tier * 0.05) + (((k * 37 + i * 11) % 7) - 3) * 0.015;
          const lz = ((((k * 53 + i * 17) % 9) - 4) * 0.026) * (1.0 - tier * 0.2);
          const ly = 0.47 + tier * 0.105 + ((k * 19) % 5) * 0.014;

          const wx = ps.x + lx * cosY + lz * sinY;
          const wz = ps.z - lx * sinY + lz * cosY;

          dummy.position.set(wx, ly, wz);
          dummy.rotation.set(
            (((k * 23) % 7) - 3) * 0.11,
            ps.yaw + k * 1.15 + i * 0.5,
            (((k * 29) % 7) - 3) * 0.11
          );
          const sc = (1.05 - tier * 0.08) * (0.88 + (k % 4) * 0.08);
          dummy.scale.set(sc, sc * (0.92 + (k % 3) * 0.10), sc);
          dummy.updateMatrix();
          foliageInst.setMatrixAt(leafIdx, dummy.matrix);

          // 太陽方向 (-X, +Y, +Z) に対する露出度と層高から5階調を割り当て
          const dxLocal = wx - ps.x;
          const dzLocal = wz - ps.z;
          const sunExposure = (-dxLocal * 0.79 + dzLocal * 0.36) * 0.8 + tier * 0.55;
          let palIdx;
          if (tier === 0 && Math.abs(lz) < 0.045) {
            palIdx = 0;
          } else if (sunExposure < 0.10) {
            palIdx = 1;
          } else if (sunExposure < 0.55) {
            palIdx = 2;
          } else if (tier < 2 || sunExposure < 0.95) {
            palIdx = 3;
          } else {
            palIdx = 4;
          }
          tmpCol.copy(palette5[palIdx]);
          foliageInst.setColorAt(leafIdx, tmpCol);
          leafIdx++;
        }
      }

      foliageInst.instanceMatrix.needsUpdate = true;
      if (foliageInst.instanceColor) {
        foliageInst.instanceColor.needsUpdate = true;
      }
      this.scene.add(foliageInst);
    }

    buildWheeledBallCaddies() {
      const deckY = 0.026;
      const caddyPositions = [[2.35, -2.35], [-2.55, -2.65]];

      const basketPts = [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.20, 0.0),
        new THREE.Vector2(0.26, 0.24),
        new THREE.Vector2(0.245, 0.245),
        new THREE.Vector2(0.185, 0.022),
        new THREE.Vector2(0.0, 0.022)
      ];
      const basketGeom = new THREE.LatheGeometry(basketPts, 24);
      basketGeom.computeVertexNormals();

      const wheelGeom = new THREE.CylinderGeometry(0.024, 0.024, 0.018, 16);
      wheelGeom.rotateZ(Math.PI * 0.5);

      for (let b = 0; b < caddyPositions.length; b++) {
        const bx = caddyPositions[b][0];
        const bz = caddyPositions[b][1];
        const cg = new THREE.Group();
        cg.position.set(bx, deckY, bz);

        const basket = new THREE.Mesh(basketGeom, this.materials.barrierFabric);
        basket.position.y = 0.38;
        basket.castShadow = true;
        basket.receiveShadow = true;
        cg.add(basket);

        const topRim = new THREE.Mesh(new THREE.TorusGeometry(0.252, 0.011, 12, 24), this.materials.steelFrame);
        topRim.rotation.x = Math.PI * 0.5;
        topRim.position.y = 0.622;
        topRim.castShadow = true;
        cg.add(topRim);

        for (let c = 0; c < 4; c++) {
          const ang = Math.PI * 0.25 + c * Math.PI * 0.5;
          const fx = Math.cos(ang) * 0.22;
          const fz = Math.sin(ang) * 0.22;
          const tx = Math.cos(ang) * 0.17;
          const tz = Math.sin(ang) * 0.17;

          const legCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(fx, 0.03, fz),
            new THREE.Vector3(tx * 0.55, 0.21, tz * 0.55),
            new THREE.Vector3(tx, 0.39, tz)
          ]);
          const leg = new THREE.Mesh(new THREE.TubeGeometry(legCurve, 10, 0.010, 10, false), this.materials.steelFrame);
          leg.castShadow = true;
          cg.add(leg);

          const wh = new THREE.Mesh(wheelGeom, this.materials.athleteDark);
          wh.position.set(fx, 0.024, fz);
          wh.rotation.y = ang;
          cg.add(wh);
        }

        this.scene.add(cg);
        this.addContactAO(bx, deckY + 0.003, bz, 0.36, 0.36);
      }

      const ballGeom = new THREE.SphereGeometry(0.044, 18, 14);
      const ballInstCount = 48;
      const ballInst = new THREE.InstancedMesh(ballGeom, this.materials.pingPongBall.clone(), ballInstCount);
      ballInst.castShadow = true;
      const dummy = new THREE.Object3D();

      for (let i = 0; i < ballInstCount; i++) {
        const bIdx = i % 2;
        const localIdx = Math.floor(i / 2);
        const layer = Math.floor(localIdx / 8);
        const ringIdx = localIdx % 8;
        const ang = ringIdx * 0.78 + layer * 0.45;
        const r = (ringIdx === 0 ? 0.0 : 0.095 + (ringIdx % 2) * 0.055);
        dummy.position.set(
          caddyPositions[bIdx][0] + Math.cos(ang) * r,
          deckY + 0.435 + layer * 0.068,
          caddyPositions[bIdx][1] + Math.sin(ang) * r
        );
        dummy.rotation.set(ang, layer, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        ballInst.setMatrixAt(i, dummy.matrix);
      }
      ballInst.instanceMatrix.needsUpdate = true;
      this.scene.add(ballInst);
    }

    // -----------------------------------------------------------------------
    // 屋上建築設備（塔屋・高架水槽・室外機・床這い配管3系統）＋ 方向別陰影付き周辺都市ビル群（22棟＋遠景8棟）＋ FBM積雲8群
    // -----------------------------------------------------------------------
    buildRooftopArchitectureAndSkyline() {
      const phX = -7.45;
      const phZ = -9.35;
      const phW = 4.40;
      const phD = 3.80;
      const phH = 3.35;
      const penthouse = new THREE.Group();
      penthouse.position.set(phX, 0, phZ);

      const phBody = new THREE.Mesh(
        createBeveledBlockGeometry(phW, phH, phD, 0.05, 0.025, [4.6, 4.6]),
        this.materials.rooftopConcrete
      );
      phBody.castShadow = true;
      phBody.receiveShadow = true;
      penthouse.add(phBody);

      const phRoof = new THREE.Mesh(
        createBeveledBlockGeometry(phW + 0.48, 0.18, phD + 0.48, 0.04, 0.018, [4.6, 4.6]),
        this.materials.rooftopConcrete
      );
      phRoof.position.y = phH;
      phRoof.castShadow = true;
      phRoof.receiveShadow = true;
      penthouse.add(phRoof);

      const phFlashing = new THREE.Mesh(
        createBeveledBlockGeometry(phW + 0.54, 0.055, phD + 0.54, 0.03, 0.010),
        this.materials.steelFrame
      );
      phFlashing.position.y = phH + 0.17;
      phFlashing.castShadow = true;
      penthouse.add(phFlashing);

      const doorX = 0.85;
      const doorZ = phD * 0.5;
      const doorFrame = new THREE.Mesh(
        createBeveledBlockGeometry(1.14, 2.14, 0.10, 0.02, 0.01),
        this.materials.darkCastMetal
      );
      doorFrame.position.set(doorX, 0.0, doorZ - 0.02);
      doorFrame.castShadow = true;
      penthouse.add(doorFrame);

      const doorPanelMat = this.materials.darkCastMetal.clone();
      doorPanelMat.color.setHex(0x233042);
      const doorPanel = new THREE.Mesh(
        createBeveledBlockGeometry(0.96, 2.02, 0.06, 0.015, 0.008),
        doorPanelMat
      );
      doorPanel.position.set(doorX, 0.04, doorZ + 0.01);
      penthouse.add(doorPanel);

      const portholeRim = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.022, 12, 24), this.materials.steelFrame);
      portholeRim.position.set(doorX, 1.48, doorZ + 0.045);
      penthouse.add(portholeRim);

      const portholeGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.02, 20), this.materials.windbreakGlass);
      portholeGlass.rotation.x = Math.PI * 0.5;
      portholeGlass.position.set(doorX, 1.48, doorZ + 0.04);
      penthouse.add(portholeGlass);

      const leverHandle = new THREE.Mesh(
        createBeveledBlockGeometry(0.14, 0.028, 0.06, 0.008, 0.004),
        this.materials.steelFrame
      );
      leverHandle.position.set(doorX - 0.34, 1.02, doorZ + 0.05);
      penthouse.add(leverHandle);

      const doorCanopy = new THREE.Mesh(
        createBeveledBlockGeometry(1.42, 0.08, 0.46, 0.02, 0.01),
        this.materials.steelFrame
      );
      doorCanopy.position.set(doorX, 2.22, doorZ + 0.18);
      doorCanopy.castShadow = true;
      penthouse.add(doorCanopy);

      const lampArm = new THREE.Mesh(
        createBeveledBlockGeometry(0.06, 0.06, 0.18, 0.01, 0.005),
        this.materials.darkCastMetal
      );
      lampArm.position.set(doorX, 2.52, doorZ + 0.06);
      penthouse.add(lampArm);

      const lampMat = new THREE.MeshStandardMaterial({
        color: 0xffe8b5,
        emissive: new THREE.Color(0xffb442),
        emissiveIntensity: 0.90,
        roughness: 0.25
      });
      const lampBulb = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 14), lampMat);
      lampBulb.position.set(doorX, 2.48, doorZ + 0.15);
      penthouse.add(lampBulb);

      const louverFrame = new THREE.Mesh(
        createBeveledBlockGeometry(0.08, 0.76, 1.06, 0.02, 0.008),
        this.materials.darkCastMetal
      );
      louverFrame.position.set(phW * 0.5 - 0.01, 1.85, 0.35);
      penthouse.add(louverFrame);
      for (let lv = 0; lv < 5; lv++) {
        const blade = new THREE.Mesh(
          createBeveledBlockGeometry(0.09, 0.03, 0.94, 0.005, 0.003),
          this.materials.steelFrame
        );
        blade.position.set(phW * 0.5 + 0.01, 1.96 + lv * 0.12, 0.35);
        blade.rotation.z = -0.35;
        penthouse.add(blade);
      }

      this.scene.add(penthouse);
      this.addLinearAOStrip(phX, 0.0035, phZ + phD * 0.5, phW + 0.1, 0.62, 0);
      this.addLinearAOStrip(phX + phW * 0.5, 0.0035, phZ, phD + 0.1, 0.62, Math.PI * 0.5);
      this.addLinearAOStrip(phX - phW * 0.5, 0.0035, phZ, phD + 0.1, 0.62, -Math.PI * 0.5);
      this.addLinearAOStrip(phX, 0.0035, phZ - phD * 0.5, phW + 0.1, 0.62, Math.PI);

      this.buildWaterTankAndHVAC();
      this.buildSurroundingSkyline();
      this.buildVolumetricClouds();
    }

    buildWaterTankAndHVAC() {
      const wtX = 7.45;
      const wtZ = -9.50;
      const wtGroup = new THREE.Group();
      wtGroup.position.set(wtX, 0, wtZ);

      const towerH = 1.35;
      const span = 0.84;
      const colGeom = createBeveledBlockGeometry(0.11, towerH, 0.11, 0.015, 0.006);

      const corners = [[-span, -span], [span, -span], [span, span], [-span, span]];
      for (let i = 0; i < 4; i++) {
        const cx = corners[i][0];
        const cz = corners[i][1];
        const col = new THREE.Mesh(colGeom, this.materials.darkCastMetal);
        col.position.set(cx, 0, cz);
        col.castShadow = true;
        wtGroup.add(col);
        this.addContactAO(wtX + cx, 0.0035, wtZ + cz, 0.30, 0.30);

        const nx = corners[(i + 1) % 4][0];
        const nz = corners[(i + 1) % 4][1];
        const beamCurveTop = new THREE.CatmullRomCurve3([
          new THREE.Vector3(cx, towerH - 0.04, cz),
          new THREE.Vector3(nx, towerH - 0.04, nz)
        ]);
        wtGroup.add(new THREE.Mesh(new THREE.TubeGeometry(beamCurveTop, 4, 0.042, 8, false), this.materials.darkCastMetal));

        const diagA = new THREE.CatmullRomCurve3([
          new THREE.Vector3(cx, 0.12, cz),
          new THREE.Vector3(nx, towerH - 0.10, nz)
        ]);
        const braceA = new THREE.Mesh(new THREE.TubeGeometry(diagA, 6, 0.018, 8, false), this.materials.steelFrame);
        braceA.castShadow = true;
        wtGroup.add(braceA);
      }

      const tankGeom = createSolidLatheGeometry([
        [0.0, 0.0],
        [0.52, 0.03],
        [0.96, 0.13],
        [1.10, 0.24],
        [1.10, 0.72],
        [1.135, 0.74],
        [1.10, 0.76],
        [1.10, 1.32],
        [1.135, 1.34],
        [1.10, 1.36],
        [1.10, 1.82],
        [0.96, 1.94],
        [0.52, 2.02],
        [0.24, 2.05],
        [0.24, 2.16],
        [0.0, 2.17]
      ], 28);
      const tankMat = this.materials.rooftopConcrete.clone();
      tankMat.color.setHex(0xb8c0c8);
      tankMat.roughness = 0.48;
      const tankMesh = new THREE.Mesh(tankGeom, tankMat);
      tankMesh.position.y = towerH;
      tankMesh.castShadow = true;
      tankMesh.receiveShadow = true;
      wtGroup.add(tankMesh);

      for (let s = -1; s <= 1; s += 2) {
        const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 3.32, 10), this.materials.steelFrame);
        rail.position.set(-0.88 + s * 0.12, 1.72, 0.86 + s * 0.12);
        rail.castShadow = true;
        wtGroup.add(rail);
      }
      for (let r = 0; r < 9; r++) {
        const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.36, 8), this.materials.steelFrame);
        rung.position.set(-0.88, 0.38 + r * 0.36, 0.86);
        rung.rotation.z = Math.PI * 0.5;
        rung.rotation.y = Math.PI * 0.25;
        wtGroup.add(rung);
      }

      const pipeCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.45, 0.0, 0.92),
        new THREE.Vector3(0.45, 1.25, 0.92),
        new THREE.Vector3(0.32, 1.42, 0.65)
      ]);
      const supplyPipe = new THREE.Mesh(new THREE.TubeGeometry(pipeCurve, 16, 0.044, 12, false), this.materials.steelFrame);
      supplyPipe.castShadow = true;
      wtGroup.add(supplyPipe);

      this.scene.add(wtGroup);
      this.addContactAO(wtX, 0.003, wtZ, 1.50, 1.50);

      // 業務用空調室外機2台
      const hvacPositions = [[5.55, -8.70], [6.78, -8.70]];
      const hvacBodyGeom = createBeveledBlockGeometry(1.05, 0.82, 0.44, 0.03, 0.014);
      const hvacMat = this.materials.rooftopConcrete.clone();
      hvacMat.color.setHex(0xb4bbc4);
      hvacMat.roughness = 0.54;

      for (let i = 0; i < hvacPositions.length; i++) {
        const hx = hvacPositions[i][0];
        const hz = hvacPositions[i][1];
        const hg = new THREE.Group();
        hg.position.set(hx, 0, hz);

        for (let sx = -1; sx <= 1; sx += 2) {
          const pad = new THREE.Mesh(
            createBeveledBlockGeometry(0.12, 0.045, 0.48, 0.01, 0.005),
            this.materials.athleteDark
          );
          pad.position.x = sx * 0.38;
          hg.add(pad);
        }

        const cabinet = new THREE.Mesh(hvacBodyGeom, hvacMat);
        cabinet.position.y = 0.045;
        cabinet.castShadow = true;
        cabinet.receiveShadow = true;
        hg.add(cabinet);

        const fanDark = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.03, 24), this.materials.athleteDark);
        fanDark.rotation.x = Math.PI * 0.5;
        fanDark.position.set(-0.14, 0.48, 0.215);
        hg.add(fanDark);

        for (let gr = 1; gr <= 3; gr++) {
          const gRing = new THREE.Mesh(new THREE.TorusGeometry(gr * 0.088, 0.007, 8, 22), this.materials.darkCastMetal);
          gRing.position.set(-0.14, 0.48, 0.228);
          hg.add(gRing);
        }

        const ductCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0.53, 0.28, 0.0),
          new THREE.Vector3(0.66, 0.24, -0.05),
          new THREE.Vector3(0.68, 0.02, -0.18)
        ]);
        const duct = new THREE.Mesh(new THREE.TubeGeometry(ductCurve, 12, 0.028, 10, false), this.materials.darkCastMetal);
        hg.add(duct);

        this.scene.add(hg);
        this.addContactAO(hx, 0.003, hz, 0.70, 0.38);
      }

      // モルタル床面（y = 0.035m）を這う亜鉛メッキ電線管・給水配管ライン3系統（半径 0.022m）＋サドル留め金具12個＋細いlinearAO
      const conduitPaths = [
        // 系統1：室外機2台 → 北パラペット脇トレンチ → 塔屋東壁へ横断する電線・冷媒管
        [
          new THREE.Vector3(6.85, 0.035, -8.88),
          new THREE.Vector3(6.85, 0.035, -11.95),
          new THREE.Vector3(1.20, 0.035, -11.95),
          new THREE.Vector3(-5.25, 0.035, -11.95),
          new THREE.Vector3(-5.25, 0.035, -9.60)
        ],
        // 系統2：高架水槽給水立ち下がり → 東パラペット沿い南下ライン
        [
          new THREE.Vector3(7.90, 0.035, -8.58),
          new THREE.Vector3(11.65, 0.035, -8.58),
          new THREE.Vector3(11.65, 0.035, -1.50),
          new THREE.Vector3(11.65, 0.035, 4.80)
        ],
        // 系統3：塔屋背面 → 西パラペット沿い配電コンジットライン
        [
          new THREE.Vector3(-9.65, 0.035, -9.50),
          new THREE.Vector3(-11.65, 0.035, -9.50),
          new THREE.Vector3(-11.65, 0.035, -2.40),
          new THREE.Vector3(-11.65, 0.035, 4.40)
        ]
      ];

      const saddleGeom = createBeveledBlockGeometry(0.11, 0.056, 0.048, 0.012, 0.004);
      const saddleInst = new THREE.InstancedMesh(saddleGeom, this.materials.darkCastMetal.clone(), 12);
      saddleInst.castShadow = true;
      const dummy = new THREE.Object3D();
      const tangent = new THREE.Vector3();
      const pt = new THREE.Vector3();
      let sIdx = 0;

      for (let p = 0; p < conduitPaths.length; p++) {
        const curve = new THREE.CatmullRomCurve3(conduitPaths[p]);
        const pipeMesh = new THREE.Mesh(
          new THREE.TubeGeometry(curve, 36, 0.022, 10, false),
          this.materials.steelFrame
        );
        pipeMesh.castShadow = true;
        pipeMesh.receiveShadow = true;
        this.scene.add(pipeMesh);

        // 各系統に4個ずつ（計12個）のサドル留め金具を配置
        for (let k = 0; k < 4; k++) {
          const u = 0.14 + k * 0.24;
          curve.getPointAt(u, pt);
          curve.getTangentAt(u, tangent);
          dummy.position.set(pt.x, 0.002, pt.z);
          dummy.rotation.set(0, Math.atan2(tangent.x, tangent.z), 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          saddleInst.setMatrixAt(sIdx++, dummy.matrix);
        }
      }
      saddleInst.instanceMatrix.needsUpdate = true;
      this.scene.add(saddleInst);

      // 配管ライン直下の細い乗算 Linear AO
      this.addLinearAOStrip(0.80, 0.0025, -11.95, 12.1, 0.14, 0);
      this.addLinearAOStrip(11.65, 0.0025, -1.85, 13.3, 0.14, -Math.PI * 0.5);
      this.addLinearAOStrip(-11.65, 0.0025, -2.55, 13.8, 0.14, Math.PI * 0.5);
    }

    buildSurroundingSkyline() {
      // 重厚な都市建築6色パレット（vertexColors: true で方向別日向/日陰＆キャニオン陰影を乗算）
      const facadeColors = [
        0x7d4232, // 0: 深赤褐色ブリックタイル
        0x3d4b5c, // 1: チャコールスレート・カーテンウォール
        0x82684e, // 2: ウォームアンバー砂岩パネル
        0x4e5957, // 3: ダークオリーブグレー打ち放し
        0x2f435c, // 4: ディープネイビー鋼板＆ガラス
        0x695044  // 5: 焦げ茶テラコッタタイル
      ];
      const facadeMats = [];
      for (let i = 0; i < facadeColors.length; i++) {
        const m = this.materials.buildingFacade.clone();
        m.color.setHex(facadeColors[i]);
        facadeMats.push(m);
      }

      // 隣接低層屋上用の太陽光パネル材質・FRP受水槽材質
      const solarPanelMat = new THREE.MeshStandardMaterial({
        color: 0x13284c,
        roughness: 0.20,
        metalness: 0.38,
        envMapIntensity: 0.85
      });
      const frpTankMat = this.materials.rooftopConcrete.clone();
      frpTankMat.color.setHex(0x889199);
      frpTankMat.roughness = 0.48;

      // 周辺都市ビル22棟（手前隣接低層7棟のうち4棟は topY = -0.30m 〜 +0.45m で屋上設備を立体的に見下ろせる）
      const bSpecs = [
        // 低層隣接ビル群（7棟：パラペット笠木上・スモーク防風柵越しに屋上設備が立体的に見下ろせる高さ）
        { x: -15.6, z: -18.2, w: 6.6, d: 6.2, topY: 0.78,  pal: 0, kind: 'low_roof', roofEquip: 'solar_hvac',  yaw: 0.04 },
        { x: -5.4,  z: -18.8, w: 6.8, d: 6.2, topY: 0.68,  pal: 2, kind: 'low_roof', roofEquip: 'frp_antenna', yaw: -0.03 },
        { x: 4.4,   z: -18.5, w: 6.6, d: 6.0, topY: 0.84,  pal: 3, kind: 'low_roof', roofEquip: 'solar_only',  yaw: 0.03 },
        { x: 14.0,  z: -19.0, w: 6.8, d: 6.2, topY: 0.96,  pal: 5, kind: 'low_roof', roofEquip: 'cubicle_ant', yaw: -0.04 },
        { x: 22.4,  z: -19.6, w: 6.8, d: 6.2, topY: -0.85, pal: 1, kind: 'low_roof', roofEquip: 'none',        yaw: 0.04 },
        { x: -19.5, z: -9.5,  w: 6.6, d: 8.2, topY: -0.55, pal: 4, kind: 'low_roof', roofEquip: 'none',        yaw: -0.02 },
        { x: 19.8,  z: -8.8,  w: 6.8, d: 8.4, topY: -1.05, pal: 2, kind: 'low_roof', roofEquip: 'none',        yaw: 0.02 },

        // 中層〜高層ビル群（15棟）
        { x: -25.5, z: -28.0, w: 7.4, d: 7.0, topY: 4.4,  pal: 1, kind: 'setback',   yaw: 0.06 },
        { x: -14.8, z: -31.0, w: 7.2, d: 7.2, topY: 2.5,  pal: 5, kind: 'balcony',   yaw: -0.04 },
        { x: -3.6,  z: -34.0, w: 6.6, d: 6.8, topY: 3.3,  pal: 4, kind: 'penthouse', yaw: 0.03 },
        { x: 7.8,   z: -32.5, w: 6.8, d: 7.0, topY: 2.1,  pal: 0, kind: 'balcony',   yaw: -0.03 },
        { x: 18.2,  z: -29.5, w: 7.2, d: 7.0, topY: 4.8,  pal: 2, kind: 'setback',   yaw: 0.05 },
        { x: 28.5,  z: -27.5, w: 7.8, d: 7.4, topY: 3.6,  pal: 3, kind: 'penthouse', yaw: -0.05 },

        { x: -36.5, z: -40.0, w: 9.2, d: 8.4, topY: 7.6,  pal: 4, kind: 'setback',   yaw: 0.06 },
        { x: -21.5, z: -45.5, w: 8.4, d: 8.2, topY: 8.0,  pal: 1, kind: 'penthouse', yaw: -0.04 },
        { x: -9.6,  z: -49.0, w: 7.8, d: 8.0, topY: 5.0,  pal: 0, kind: 'balcony',   yaw: 0.02 },
        { x: 2.2,   z: -53.0, w: 7.6, d: 8.0, topY: 6.4,  pal: 4, kind: 'setback',   yaw: -0.03 },
        { x: 13.8,  z: -48.0, w: 8.2, d: 8.2, topY: 5.3,  pal: 3, kind: 'penthouse', yaw: 0.04 },
        { x: 25.8,  z: -45.0, w: 8.6, d: 8.2, topY: 8.6,  pal: 5, kind: 'setback',   yaw: -0.05 },
        { x: 38.5,  z: -40.0, w: 9.6, d: 8.8, topY: 7.0,  pal: 1, kind: 'balcony',   yaw: -0.06 },
        { x: -30.5, z: -16.5, w: 7.6, d: 8.6, topY: 2.9,  pal: 0, kind: 'penthouse', yaw: 0.04 },
        { x: 31.0,  z: -15.8, w: 7.8, d: 8.6, topY: 3.6,  pal: 2, kind: 'balcony',   yaw: -0.03 }
      ];

      const baseBottomY = -18.0;
      const tarMat = this.materials.rooftopTar;

      for (let i = 0; i < bSpecs.length; i++) {
        const b = bSpecs[i];
        const totalH = Math.max(4.0, b.topY - baseBottomY);
        const bg = new THREE.Group();
        bg.position.set(b.x, baseBottomY, b.z);
        bg.rotation.y = b.yaw;

        const bodyGeom = createSkylineBlockGeometry(b.w, totalH, b.d, 0.08, 0.04, [17.6, 51.2]);
        const bodyMesh = new THREE.Mesh(bodyGeom, facadeMats[b.pal]);
        bg.add(bodyMesh);

        // 暗灰色タール防水の屋上スラブ＆パラペット立ち上がり縁
        const roofSlab = new THREE.Mesh(
          createSkylineBlockGeometry(b.w - 0.5, 0.16, b.d - 0.5, 0.04, 0.02, [5.0, 5.0]),
          tarMat
        );
        roofSlab.position.y = totalH - 0.06;
        bg.add(roofSlab);

        const rimT = 0.28;
        const rimH = 0.44;
        const pFront = new THREE.Mesh(
          createSkylineBlockGeometry(b.w + 0.06, rimH, rimT, 0.03, 0.015, [5.0, 5.0]),
          tarMat
        );
        pFront.position.set(0, totalH - 0.05, b.d * 0.5 - rimT * 0.5);
        bg.add(pFront);

        const pBack = pFront.clone();
        pBack.position.z = -b.d * 0.5 + rimT * 0.5;
        bg.add(pBack);

        for (let sx = -1; sx <= 1; sx += 2) {
          const pSide = new THREE.Mesh(
            createSkylineBlockGeometry(rimT, rimH, b.d, 0.03, 0.015, [5.0, 5.0]),
            tarMat
          );
          pSide.position.set(sx * (b.w * 0.5 - rimT * 0.5), totalH - 0.05, 0);
          bg.add(pSide);
        }

        if (b.kind === 'setback') {
          const upperH = 2.6 + (i % 3) * 0.9;
          const upper = new THREE.Mesh(
            createSkylineBlockGeometry(b.w * 0.66, upperH, b.d * 0.64, 0.06, 0.03, [17.6, 51.2]),
            facadeMats[b.pal]
          );
          upper.position.set(-b.w * 0.06, totalH, -b.d * 0.05);
          bg.add(upper);

          const crown = new THREE.Mesh(
            createSkylineBlockGeometry(b.w * 0.70, 0.22, b.d * 0.68, 0.04, 0.02),
            tarMat
          );
          crown.position.set(-b.w * 0.06, totalH + upperH, -b.d * 0.05);
          bg.add(crown);
        } else if (b.kind === 'penthouse' || b.kind === 'low_roof') {
          const hutW = b.kind === 'low_roof' ? 1.65 : 2.8;
          const hutH = b.kind === 'low_roof' ? 1.15 : 2.1;
          const hut = new THREE.Mesh(
            createSkylineBlockGeometry(hutW, hutH, hutW * 0.88, 0.04, 0.02, [4.5, 4.5]),
            tarMat
          );
          hut.position.set((i % 2 === 0 ? -1 : 1) * b.w * 0.25, totalH + 0.05, -b.d * 0.20);
          bg.add(hut);

          // 手前隣接低層ビル4棟の屋上設備（傾斜25°の2列×3枚太陽光パネル架台・小型FRP受水槽・空調キュービクル・通信ポールアンテナ）
          if (b.roofEquip && b.roofEquip !== 'none') {
            this.populateAdjacentLowRoofEquipment(bg, totalH + 0.10, b.roofEquip, solarPanelMat, frpTankMat);
          }
        } else if (b.kind === 'balcony') {
          const bandCount = Math.min(4, Math.max(2, Math.floor((b.topY + 4) / 3.2)));
          for (let k = 0; k < bandCount; k++) {
            const by = totalH - 1.6 - k * 3.2;
            if (by < 4.0) break;
            const slabBand = new THREE.Mesh(
              createSkylineBlockGeometry(b.w + 0.36, 0.24, b.d + 0.36, 0.04, 0.015),
              tarMat
            );
            slabBand.position.y = by;
            bg.add(slabBand);
          }
        }

        this.scene.add(bg);
      }

      // 最遠景（z = -68m 〜 -84m, x = -52m 〜 +52m）：地平線の隙間を締める遠方都市シルエット層8棟（濃紺スレート 0x3a5273）
      const distantMat = this.materials.buildingFacade.clone();
      distantMat.color.setHex(0x3a5273);
      distantMat.envMapIntensity = 0.30;

      const horizonTowers = [
        { x: -49.0, z: -72.0, w: 11.5, d: 9.5, topY: 9.2,  setback: true },
        { x: -34.5, z: -78.0, w: 10.5, d: 9.0, topY: 5.8,  setback: false },
        { x: -20.5, z: -74.0, w: 9.8,  d: 8.8, topY: 11.2, setback: true },
        { x: -7.5,  z: -82.0, w: 10.2, d: 9.2, topY: 4.2,  setback: false },
        { x: 6.8,   z: -79.0, w: 10.8, d: 9.4, topY: 8.8,  setback: true },
        { x: 20.4,  z: -75.0, w: 9.6,  d: 8.8, topY: 3.8,  setback: false },
        { x: 34.0,  z: -81.0, w: 11.2, d: 9.6, topY: 10.6, setback: true },
        { x: 48.5,  z: -71.0, w: 11.8, d: 9.8, topY: 6.4,  setback: false }
      ];

      for (let i = 0; i < horizonTowers.length; i++) {
        const ht = horizonTowers[i];
        const hTotal = ht.topY - baseBottomY;
        const tg = new THREE.Group();
        tg.position.set(ht.x, baseBottomY, ht.z);

        const mainTower = new THREE.Mesh(
          createSkylineBlockGeometry(ht.w, hTotal, ht.d, 0.10, 0.05, [19.2, 54.0]),
          distantMat
        );
        tg.add(mainTower);

        if (ht.setback) {
          const spireBlock = new THREE.Mesh(
            createSkylineBlockGeometry(ht.w * 0.62, 2.8, ht.d * 0.62, 0.08, 0.04, [19.2, 54.0]),
            distantMat
          );
          spireBlock.position.y = hTotal;
          tg.add(spireBlock);
        }
        this.scene.add(tg);
      }
    }

    populateAdjacentLowRoofEquipment(buildingGroup, roofY, equipKind, solarPanelMat, frpTankMat) {
      if (!this._sharedLowRoofGeoms) {
        this._sharedLowRoofGeoms = {
          panelGeom: createSkylineBlockGeometry(1.02, 0.045, 0.72, 0.012, 0.005),
          frameGeom: createSkylineBlockGeometry(1.06, 0.032, 0.76, 0.012, 0.004),
          legGeom: new THREE.CylinderGeometry(0.025, 0.025, 0.42, 8),
          sectorGeom: createSkylineBlockGeometry(0.16, 0.68, 0.09, 0.015, 0.006),
          skidGeom: createSkylineBlockGeometry(1.56, 0.18, 1.26, 0.02, 0.01)
        };
      }
      const sg = this._sharedLowRoofGeoms;
      const addSolarArray = (ox, oz) => {
        // 傾斜角 25° (0.436 rad)、2列×3枚 = 6枚の太陽光パネル架台
        const tiltRad = 25 * Math.PI / 180;
        const panelGeom = sg.panelGeom;
        const frameGeom = sg.frameGeom;
        const legGeom = sg.legGeom;

        for (let row = 0; row < 2; row++) {
          const rz = oz + (row - 0.5) * 1.18;
          for (let col = 0; col < 3; col++) {
            const cx = ox + (col - 1) * 1.12;
            const unit = new THREE.Group();
            unit.position.set(cx, roofY + 0.26, rz);
            unit.rotation.x = tiltRad;

            const backing = new THREE.Mesh(frameGeom, this.materials.steelFrame);
            unit.add(backing);

            const cell = new THREE.Mesh(panelGeom, solarPanelMat);
            cell.position.y = 0.020;
            unit.add(cell);
            buildingGroup.add(unit);

            const strut = new THREE.Mesh(legGeom, this.materials.steelFrame);
            strut.position.set(cx, roofY + 0.20, rz - 0.16);
            buildingGroup.add(strut);
          }
        }
      };

      const addTelecomAntenna = (ox, oz) => {
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.058, 2.85, 10), this.materials.steelFrame);
        mast.position.set(ox, roofY + 1.42, oz);
        buildingGroup.add(mast);

        // 3方向のセクタアンテナパネル
        const sectorGeom = sg.sectorGeom;
        for (let a = 0; a < 3; a++) {
          const ang = (a / 3) * Math.PI * 2 + 0.3;
          const sec = new THREE.Mesh(sectorGeom, frpTankMat);
          sec.position.set(ox + Math.sin(ang) * 0.13, roofY + 2.38, oz + Math.cos(ang) * 0.13);
          sec.rotation.y = ang;
          buildingGroup.add(sec);
        }
      };

      const addHvacCubicle = (ox, oz) => {
        const cub = new THREE.Mesh(
          createSkylineBlockGeometry(1.45, 1.05, 0.92, 0.04, 0.02),
          this.materials.darkCastMetal
        );
        cub.position.set(ox, roofY, oz);
        buildingGroup.add(cub);

        const topFan = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.14, 16), this.materials.steelFrame);
        topFan.position.set(ox - 0.26, roofY + 1.08, oz);
        buildingGroup.add(topFan);
      };

      const addFrpWaterTank = (ox, oz) => {
        const skid = new THREE.Mesh(
          sg.skidGeom,
          this.materials.darkCastMetal
        );
        skid.position.set(ox, roofY, oz);
        buildingGroup.add(skid);

        const tank = new THREE.Mesh(
          createSkylineBlockGeometry(1.42, 1.18, 1.12, 0.06, 0.03),
          frpTankMat
        );
        tank.position.set(ox, roofY + 0.18, oz);
        buildingGroup.add(tank);
      };

      if (equipKind === 'solar_hvac') {
        addSolarArray(0.55, 0.85);
        addHvacCubicle(1.85, -1.25);
      } else if (equipKind === 'frp_antenna') {
        addFrpWaterTank(-1.15, 0.95);
        addHvacCubicle(1.25, 0.85);
        addTelecomAntenna(2.15, -1.55);
      } else if (equipKind === 'solar_only') {
        addSolarArray(-0.45, 0.80);
        addTelecomAntenna(-2.10, -1.60);
      } else if (equipKind === 'cubicle_ant') {
        addSolarArray(0.45, 0.90);
        addFrpWaterTank(-1.75, -0.95);
        addTelecomAntenna(2.20, -1.45);
      }
    }

    buildVolumetricClouds() {
      // 3D決定論FBMノイズ（3オクターブ）で球体輪郭を ±22% 崩し、下部 y < -0.15 をフラットな雲底（アンビルベース）に成形
      const noise3D = function (x, y, z, seed) {
        const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
        const xf = x - xi, yf = y - yi, zf = z - zi;
        const u = xf * xf * (3 - 2 * xf);
        const v = yf * yf * (3 - 2 * yf);
        const w = zf * zf * (3 - 2 * zf);

        const h3 = function (ix, iy, iz) {
          return TexLib.hash2i(ix + iz * 131, iy + iz * 257, seed);
        };
        const c000 = h3(xi, yi, zi),     c100 = h3(xi + 1, yi, zi);
        const c010 = h3(xi, yi + 1, zi), c110 = h3(xi + 1, yi + 1, zi);
        const c001 = h3(xi, yi, zi + 1), c101 = h3(xi + 1, yi, zi + 1);
        const c011 = h3(xi, yi + 1, zi + 1), c111 = h3(xi + 1, yi + 1, zi + 1);

        const x00 = c000 + (c100 - c000) * u;
        const x10 = c010 + (c110 - c010) * u;
        const x01 = c001 + (c101 - c001) * u;
        const x11 = c011 + (c111 - c011) * u;
        const y0 = x00 + (x10 - x00) * v;
        const y1 = x01 + (x11 - x01) * v;
        return y0 + (y1 - y0) * w;
      };

      const createCloudPuffGeometry = function (seedOffset) {
        const geom = new THREE.SphereGeometry(1.0, 28, 20);
        const pos = geom.attributes.position;
        const sd = 409 + seedOffset * 173;

        for (let i = 0; i < pos.count; i++) {
          const px = pos.getX(i);
          const py = pos.getY(i);
          const pz = pos.getZ(i);

          const fbm =
            noise3D(px * 1.9, py * 1.9, pz * 1.9, sd) * 0.56 +
            noise3D(px * 3.8, py * 3.8, pz * 3.8, sd + 59) * 0.29 +
            noise3D(px * 7.6, py * 7.6, pz * 7.6, sd + 127) * 0.15;

          const disp = 1.0 + (fbm - 0.5) * 0.44; // ±22% 放射方向変位
          let nx = px * disp;
          let ny = py * disp;
          let nz = pz * disp;

          // y < -0.15 の下部を緩やかに平らに潰して積雲特有のアンビルベースを形成
          if (ny < -0.15) {
            ny = -0.15 + (ny + 0.15) * 0.30;
          }
          pos.setXYZ(i, nx, ny, nz);
        }
        geom.computeVertexNormals();

        // 太陽側雲頂 0xfff2d6（ウォームクリーム）〜 中間 0xc4d0e2 〜 雲底影 0x4e6282（深いスレートインディゴ）
        const norm = geom.attributes.normal;
        const colors = new Float32Array(pos.count * 3);
        const cLit = new THREE.Color(0xfff2d6);
        const cMid = new THREE.Color(0xc4d0e2);
        const cShade = new THREE.Color(0x4e6282);
        const sunVec = new THREE.Vector3(-9.2, 5.6, 4.2).normalize();
        const tmp = new THREE.Color();
        const nVec = new THREE.Vector3();

        for (let i = 0; i < pos.count; i++) {
          nVec.set(norm.getX(i), norm.getY(i), norm.getZ(i)).normalize();
          const vy = pos.getY(i);
          const sunFactor = Math.max(0, Math.min(1, nVec.dot(sunVec) * 0.46 + vy * 0.44 + 0.46));
          if (sunFactor > 0.50) {
            tmp.copy(cMid).lerp(cLit, (sunFactor - 0.50) * 2.0);
          } else {
            tmp.copy(cShade).lerp(cMid, sunFactor * 2.0);
          }
          colors[i * 3] = tmp.r;
          colors[i * 3 + 1] = tmp.g;
          colors[i * 3 + 2] = tmp.b;
        }
        geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        return geom;
      };

      // 4種類の異なるFBM造形パフを組み合わせて有機的積雲8群を構成
      const puffVariants = [
        createCloudPuffGeometry(0),
        createCloudPuffGeometry(1),
        createCloudPuffGeometry(2),
        createCloudPuffGeometry(3)
      ];

      const clusters = [
        { x: -29.0, y: 6.4,  z: -55.0, s: 1.25 },
        { x: -15.2, y: 5.7,  z: -60.0, s: 1.20 },
        { x: -3.8,  y: 6.3,  z: -58.0, s: 1.28 },
        { x: 8.2,   y: 5.6,  z: -60.0, s: 1.22 },
        { x: 19.8,  y: 6.7,  z: -57.0, s: 1.26 },
        { x: 31.5,  y: 6.1,  z: -54.0, s: 1.18 },
        { x: -12.0, y: 11.8, z: -64.0, s: 1.48 },
        { x: 13.5,  y: 12.6, z: -66.0, s: 1.52 }
      ];

      const subPuffs = [
        { ox: 0.0,   oy: 0.42, oz: 0.0,  sx: 2.85, sy: 1.55, sz: 1.75 },
        { ox: -2.05, oy: -0.06, oz: 0.25, sx: 2.15, sy: 1.18, sz: 1.42 },
        { ox: 2.10,  oy: -0.08, oz: 0.20, sx: 2.22, sy: 1.16, sz: 1.42 },
        { ox: -0.95, oy: 0.86, oz: -0.20, sx: 1.88, sy: 1.38, sz: 1.32 },
        { ox: 1.05,  oy: 0.68, oz: 0.15, sx: 1.78, sy: 1.28, sz: 1.32 }
      ];

      for (let i = 0; i < clusters.length; i++) {
        const cl = clusters[i];
        const cg = new THREE.Group();
        cg.position.set(cl.x, cl.y, cl.z);

        for (let p = 0; p < subPuffs.length; p++) {
          const sp = subPuffs[p];
          const geom = puffVariants[(i + p) % puffVariants.length];
          const mesh = new THREE.Mesh(geom, this.materials.cloudPuff);
          mesh.position.set(sp.ox * cl.s, sp.oy * cl.s, sp.oz * cl.s);
          mesh.rotation.y = ((i * 3 + p) % 5) * 0.42;
          mesh.scale.set(sp.sx * cl.s, sp.sy * cl.s, sp.sz * cl.s);
          cg.add(mesh);
        }
        this.scene.add(cg);
      }
    }

    // -----------------------------------------------------------------------
    // 自分のラケット（永久蓄積①）と相手打ち手＆相手ラケット（0.62スケール＆フォアハンド構え・縮小0.42隅蓄積②）
    // -----------------------------------------------------------------------
    buildPlayerRacket() {
      this.playerRacketGroup = new THREE.Group();
      this.playerBaseMesh = buildBaseRacketMesh(
        THREE,
        this.materials,
        this.materials.tackyRubberCrimson,
        this.materials.tackyRubberCobalt
      );
      this.playerRacketGroup.add(this.playerBaseMesh);
      this.playerRacketGroup.position.copy(this.playerRacketPos);
      this.scene.add(this.playerRacketGroup);

      this.playerRacketShadow = this.addContactAO(-0.28, 0.764, 2.10, 0.28, 0.16);

      this.socketRingMeshes = [];
      for (let i = 0; i < Parts.RACKET_SLOTS.length; i++) {
        const slot = Parts.RACKET_SLOTS[i];
        const ringGroup = new THREE.Group();
        ringGroup.position.set(slot.localPos[0], slot.localPos[1], slot.localPos[2] + 0.03);
        const torus = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.016, 16, 28), this.materials.socketGlowRing);
        const core = new THREE.Mesh(new THREE.SphereGeometry(0.036, 18, 14), this.materials.goldenBall);
        ringGroup.add(torus);
        ringGroup.add(core);
        ringGroup.visible = false;
        ringGroup.userData.slotId = slot.id;
        this.playerBaseMesh.add(ringGroup);
        this.socketRingMeshes.push(ringGroup);
      }
    }

    removeOpponentCharacterImmediate() {
      if (!this.opponentCharacterGroup) return;
      const ud = this.opponentCharacterGroup.userData;
      if (ud && ud.ikArmRoot) {
        this.scene.remove(ud.ikArmRoot);
      }
      if (ud && ud.footAOs) {
        for (let i = 0; i < ud.footAOs.length; i++) {
          this.scene.remove(ud.footAOs[i]);
        }
      }
      if (ud && ud.torsoAO) {
        this.scene.remove(ud.torsoAO);
      }
      this.scene.remove(this.opponentCharacterGroup);
      this.opponentCharacterGroup = null;
    }

    spawnOpponentForMatch(matchIdx) {
      if (this.opponentRacketMesh) {
        this.scene.remove(this.opponentRacketMesh);
        this.opponentRacketMesh = null;
      }
      this.removeOpponentCharacterImmediate();

      this.opponentLoadout = Parts.buildOpponentLoadout(matchIdx);
      const isStageOne = this.opponentLoadout.stage === 1;
      const frontRubber = isStageOne ? this.materials.tackyRubberCobalt : this.materials.tackyRubberCrimson;
      const backRubber = isStageOne ? this.materials.tackyRubberCrimson : this.materials.tackyRubberCobalt;

      const oppGroup = new THREE.Group();
      oppGroup.scale.setScalar(0.62);
      const base = buildBaseRacketMesh(THREE, this.materials, frontRubber, backRubber);
      oppGroup.add(base);
      oppGroup.userData.gripAnchor = base.userData.gripAnchor;

      const eq = this.opponentLoadout.equippedParts;
      for (let i = 0; i < eq.length; i++) {
        const item = eq[i];
        const slot = Parts.getSlotById(item.slotId);
        const pMesh = buildPartMesh(THREE, this.materials, item.partId);
        pMesh.position.set(slot.localPos[0], slot.localPos[1], slot.localPos[2]);
        pMesh.rotation.set(slot.localRot[0], slot.localRot[1], slot.localRot[2]);
        if (slot.localPos[0] < -0.1 && (item.partId === 'wide_plate' || item.partId === 'side_wing')) {
          pMesh.rotation.y = Math.PI;
        }
        pMesh.userData.isPrimaryPrize = item.isPrimaryPrize;
        base.userData.partsMount.add(pMesh);
      }

      this.opponentPos.set(0, 0.93, -2.18);
      oppGroup.position.set(this.opponentPos.x + 0.06, 0.93, -2.18);
      oppGroup.rotation.set(0.38, Math.PI - 0.18, 0.40);
      this.scene.add(oppGroup);
      this.opponentRacketMesh = oppGroup;

      // 相手打ち手アスリートをラケット基準から -0.50m 左側のフォアハンド構え位置 (z = -2.42) に配置し、顔・胴体を100%露出
      const athlete = buildOpponentAthleteMesh(THREE, this.materials, matchIdx);
      this.opponentBodyX = this.opponentPos.x - 0.50;
      athlete.position.set(this.opponentBodyX, 0.026, -2.42);
      this.scene.add(athlete);
      this.scene.add(athlete.userData.ikArmRoot);

      // 左右足裏AO ＋ 体幹直下接地AO
      const leftAO = this.addContactAO(this.opponentBodyX - 0.22, 0.0285, -2.45, 0.17, 0.24);
      const rightAO = this.addContactAO(this.opponentBodyX + 0.22, 0.0285, -2.39, 0.17, 0.24);
      const torsoAO = this.addContactAO(this.opponentBodyX, 0.0285, -2.42, 0.36, 0.25);
      athlete.userData.footAOs = [leftAO, rightAO];
      athlete.userData.torsoAO = torsoAO;

      this.opponentCharacterGroup = athlete;
      this.syncOpponentAthleteIK(0, 0, 0);
    }

    /**
     * 相手ラケットのグリップワールド座標へ向けて、打ち手の肩→肘→手首の3D 2ボーンIKを厳密に解く
     */
    syncOpponentAthleteIK(diffX, swingForward, elapsedSec) {
      const charGroup = this.opponentCharacterGroup;
      const racket = this.opponentRacketMesh;
      if (!charGroup || !racket) return;

      const ud = charGroup.userData;
      const bob = Math.sin(elapsedSec * 6.2) * 0.011;
      const bodyZ = -2.42 + swingForward * 0.30;

      charGroup.position.set(this.opponentBodyX, 0.026 + Math.max(0, bob * 0.4), bodyZ);
      charGroup.rotation.y = Math.max(-0.24, Math.min(0.24, -0.06 - diffX * 0.22));

      // フォアハンド構えの前傾・右肩のわずかな落としとスイングひねり
      ud.torsoPivot.rotation.x = 0.20 + swingForward * 0.40;
      ud.torsoPivot.rotation.y = -0.10 - swingForward * 0.62 - diffX * 0.12;
      ud.torsoPivot.rotation.z = -0.05;
      ud.headGroup.rotation.y = -ud.torsoPivot.rotation.y * 0.72;
      ud.offArmShoulder.rotation.x = -swingForward * 1.05;
      ud.offArmShoulder.rotation.z = -0.14 - Math.abs(diffX) * 0.18;

      charGroup.updateMatrixWorld(true);
      racket.updateMatrixWorld(true);

      for (let f = 0; f < ud.feetAnchors.length; f++) {
        ud.feetAnchors[f].getWorldPosition(this._tmpWorldPos);
        ud.footAOs[f].position.set(this._tmpWorldPos.x, 0.0285, this._tmpWorldPos.z + 0.02);
      }
      if (ud.torsoAO) {
        ud.torsoAO.position.set(this.opponentBodyX, 0.0285, bodyZ);
      }

      ud.racketShoulderAnchor.getWorldPosition(this._ikShoulderWorld);
      if (racket.userData.gripAnchor) {
        racket.userData.gripAnchor.getWorldPosition(this._ikGripWorld);
      } else {
        this._ikGripWorld.copy(racket.position).add(new THREE.Vector3(-0.06, -0.16, -0.06));
      }

      const l1 = ud.upperLen;
      const l2 = ud.forearmLen;
      this._ikDelta.subVectors(this._ikGripWorld, this._ikShoulderWorld);
      const rawDist = this._ikDelta.length();
      const minReach = Math.abs(l1 - l2) + 0.025;
      const maxReach = (l1 + l2) - 0.015;
      const d = Math.max(minReach, Math.min(maxReach, rawDist));

      if (rawDist > 1e-5) {
        this._ikDir.copy(this._ikDelta).divideScalar(rawDist);
      } else {
        this._ikDir.set(0.3, -0.7, 0.6);
      }

      // 卓球フォアハンド構えの自然な脇の開きと肘ポール方向（外側+X・下側-Y・後方-Z）
      this._ikPole.set(0.56, -0.74, -0.37).normalize();
      const proj = this._ikPole.dot(this._ikDir);
      this._ikPerp.copy(this._ikPole).addScaledVector(this._ikDir, -proj);
      if (this._ikPerp.lengthSq() < 1e-5) {
        this._ikPerp.set(0.5, -0.866, 0);
      } else {
        this._ikPerp.normalize();
      }

      const cosAlpha = Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)));
      const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

      this._ikElbow.copy(this._ikShoulderWorld)
        .addScaledVector(this._ikDir, l1 * cosAlpha)
        .addScaledVector(this._ikPerp, l1 * sinAlpha);

      this._ikWrist.copy(this._ikGripWorld);

      ud.upperLimbGroup.position.copy(this._ikShoulderWorld);
      ud.upperLimbGroup.lookAt(this._ikElbow);

      ud.forearmLimbGroup.position.copy(this._ikElbow);
      ud.forearmLimbGroup.lookAt(this._ikWrist);

      ud.handGroup.position.copy(this._ikWrist);
      ud.handGroup.quaternion.copy(racket.quaternion);
    }

    archiveDefeatedOpponentToCorner() {
      if (!this.opponentRacketMesh || !this.opponentLoadout) return;

      // stripOpponentPart() の核データ連携を維持しつつ、視覚蓄積スケールを 0.42（現役0.62より小さい戦利品サイズ）に設定
      Parts.stripOpponentPart(this.opponentLoadout);
      const base = this.opponentRacketMesh.children[0];
      const mount = base.userData.partsMount;

      for (let i = mount.children.length - 1; i >= 0; i--) {
        const child = mount.children[i];
        if (child.userData.isPrimaryPrize) {
          const notch = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.012, 12, 20), this.materials.steelFrame);
          notch.position.copy(child.position);
          mount.remove(child);
          mount.add(notch);
        }
      }

      const slotIdx = this.defeatedCornerRackets.length;
      if (slotIdx < 6) {
        const archivedMesh = this.opponentRacketMesh;
        this.opponentRacketMesh = null;

        const targetZ = -2.02 + slotIdx * 0.46;
        const targetX = -1.96 + (slotIdx % 2) * 0.08;
        archivedMesh.userData.startScale = archivedMesh.scale.x || 0.62;
        archivedMesh.userData.targetCornerPos = new THREE.Vector3(targetX, 0.25, targetZ);
        archivedMesh.userData.targetScale = 0.42;
        archivedMesh.userData.targetRot = new THREE.Euler(-0.48, Math.PI * 0.36, 0.18);
        archivedMesh.userData.lerpProgress = 0;

        this.addContactAO(targetX, 0.050, targetZ, 0.20, 0.15);
        this.defeatedCornerRackets.push(archivedMesh);
      } else {
        this.scene.remove(this.opponentRacketMesh);
        this.opponentRacketMesh = null;
      }

      if (this.opponentCharacterGroup) {
        const retiring = this.opponentCharacterGroup;
        this.opponentCharacterGroup = null;
        retiring.userData.retireTimer = 0;
        this.retiringAthletes.push(retiring);
      }
    }

    updateRetiringAthletes(dt) {
      for (let i = this.retiringAthletes.length - 1; i >= 0; i--) {
        const ch = this.retiringAthletes[i];
        const ud = ch.userData;
        ud.retireTimer += dt;
        const t = Math.min(1, ud.retireTimer / 0.80);

        ud.torsoPivot.rotation.x = 0.20 + Math.sin(Math.min(1, t * 1.6) * Math.PI * 0.5) * 0.55;
        ch.position.z = -2.42 - t * 1.05;
        const fadeRatio = 1.0 - Math.max(0, (t - 0.55) / 0.45);
        const fadeScale = ud.heightScale * fadeRatio;
        ch.scale.setScalar(Math.max(0.001, fadeScale));

        ch.updateMatrixWorld(true);
        ud.racketShoulderAnchor.getWorldPosition(this._ikShoulderWorld);
        this._ikElbow.copy(this._ikShoulderWorld).add(new THREE.Vector3(0.06, -0.26, 0.05));
        this._ikWrist.copy(this._ikElbow).add(new THREE.Vector3(-0.02, -0.24, 0.08));
        ud.upperLimbGroup.position.copy(this._ikShoulderWorld);
        ud.upperLimbGroup.lookAt(this._ikElbow);
        ud.forearmLimbGroup.position.copy(this._ikElbow);
        ud.forearmLimbGroup.lookAt(this._ikWrist);
        ud.handGroup.position.copy(this._ikWrist);
        ud.ikArmRoot.scale.setScalar(Math.max(0.001, fadeRatio));

        for (let f = 0; f < ud.footAOs.length; f++) {
          ud.feetAnchors[f].getWorldPosition(this._tmpWorldPos);
          ud.footAOs[f].position.set(this._tmpWorldPos.x, 0.0285, this._tmpWorldPos.z);
        }
        if (ud.torsoAO) {
          ud.torsoAO.position.set(ch.position.x, 0.0285, ch.position.z);
        }

        if (t >= 1) {
          this.scene.remove(ud.ikArmRoot);
          for (let f = 0; f < ud.footAOs.length; f++) {
            this.scene.remove(ud.footAOs[f]);
          }
          if (ud.torsoAO) {
            this.scene.remove(ud.torsoAO);
          }
          this.scene.remove(ch);
          this.retiringAthletes.splice(i, 1);
        }
      }
    }

    // -----------------------------------------------------------------------
    // ボール生成・トレー蓄積・サーブ待機
    // -----------------------------------------------------------------------
    clearActiveBalls() {
      for (let i = 0; i < this.activeBalls.length; i++) {
        this.scene.remove(this.activeBalls[i].mesh);
        this.scene.remove(this.activeBalls[i].shadow);
      }
      this.activeBalls.length = 0;
    }

    createBallEntity(x, y, z, isGolden) {
      const mat = isGolden ? this.materials.goldenBall : this.materials.pingPongBall;
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.054, 32, 24), mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      this.scene.add(mesh);

      const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.074, 20), this.materials.contactAO);
      shadow.rotation.x = -Math.PI * 0.5;
      shadow.position.set(x, 0.764, z);
      shadow.renderOrder = 2;
      this.scene.add(shadow);

      return {
        mesh: mesh,
        shadow: shadow,
        owner: 'serve_wait',
        elapsed: 0,
        flightDuration: 0.65,
        startPos: new THREE.Vector3(x, y, z),
        bouncePos: new THREE.Vector3(x, 0.814, z),
        arcHeight: 0.32,
        curveBow: 0,
        wobbleAmp: 0,
        postBounceVel: new THREE.Vector3(0, 0, 0),
        hasBouncedOnTarget: false,
        resolved: false,
        isChainShot: false
      };
    }

    prepareServeBall() {
      this.clearActiveBalls();
      const isExhibition = this.matchIndex >= Parts.PARTS_TABLE.length;
      const serveBall = this.createBallEntity(0.24, 0.98, 1.38, isExhibition);
      this.activeBalls.push(serveBall);
      this.phase = 'PHASE_SERVE_READY';
    }

    addPointBallToTray(isPlayerPoint) {
      const slots = isPlayerPoint ? this.playerTraySlots : this.opponentTraySlots;
      const list = isPlayerPoint ? this.playerTrayBallMeshes : this.opponentTrayBallMeshes;
      const idx = list.length;
      if (idx < slots.length) {
        const mat = isPlayerPoint ? this.materials.goldenBall : this.materials.pingPongBall;
        const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(0.054, 28, 20), mat);
        ballMesh.position.copy(slots[idx]);
        ballMesh.position.y += 0.25;
        ballMesh.userData.restY = slots[idx].y;
        ballMesh.castShadow = true;
        this.scene.add(ballMesh);
        list.push(ballMesh);
      }
    }

    resetMatchScoreTrays() {
      for (let i = 0; i < this.playerTrayBallMeshes.length; i++) {
        this.scene.remove(this.playerTrayBallMeshes[i]);
      }
      for (let i = 0; i < this.opponentTrayBallMeshes.length; i++) {
        this.scene.remove(this.opponentTrayBallMeshes[i]);
      }
      this.playerTrayBallMeshes.length = 0;
      this.opponentTrayBallMeshes.length = 0;
      this.playerPoints = 0;
      this.opponentPoints = 0;
    }

    // -----------------------------------------------------------------------
    // 核の計算（変更禁止）：入力変数と合成パラメータ表に基づく打球判定＆連鎖状態伝播
    // -----------------------------------------------------------------------
    evaluatePlayerStrike(ball, inputState, dryRunContext) {
      const params = dryRunContext ? dryRunContext.playerParams : this.playerParams;
      const attached = dryRunContext ? dryRunContext.attachedParts : this.playerAttachedParts;

      const racketX = inputState.racketX;
      const dragVelX = inputState.dragVelX;
      const swingSpeed = inputState.swingSpeed;
      const dx = ball.startPos ? (inputState.ballX - racketX) : 0;
      const absDx = Math.abs(dx);

      // 1. 空振り判定（自動補正を行わない目標不成立状態）
      if (absDx > params.captureHalfWidth) {
        return {
          hit: false,
          stateId: 'STATE_RALLY_MISS_LOST',
          isChainShot: false,
          spawnCount: 0,
          trajectories: [],
          chainStagesTriggered: ['MISS_NO_CONTACT']
        };
      }

      // 2. 外周に装着されたパーツ部位への直撃判定
      let hitOuterPart = false;
      let localCurveDir = 0;
      for (let i = 0; i < attached.length; i++) {
        const slot = Parts.getSlotById(attached[i].slotId);
        const partOffsetX = slot.localPos[0];
        if (Math.abs(partOffsetX) > 0.16 && Math.abs(dx - partOffsetX) <= 0.19 && absDx >= 0.17) {
          hitOuterPart = true;
          localCurveDir += (slot.sideBias || (dx >= 0 ? 1 : -1));
        }
      }

      // 3. スイング入力変数による標準返球 vs 魔改造連鎖ショット分岐
      const activeSwipe = (Math.abs(dragVelX) >= 0.35) || (swingSpeed >= 1.75) || hitOuterPart || (absDx >= 0.19);

      if (!activeSwipe) {
        const safeTargetX = Math.max(-0.42, Math.min(0.42, dx * 0.65));
        return {
          hit: true,
          stateId: 'STATE_RETURN_STANDARD_RALLY',
          isChainShot: false,
          spawnCount: 1,
          trajectories: [{
            targetX: safeTargetX,
            targetZ: -1.35,
            flightDuration: 0.68 / Math.max(1.0, params.speedMultiplier * 0.92),
            arcHeight: 0.34,
            curveBow: 0.04 * (dx >= 0 ? 1 : -1),
            wobbleAmp: 0
          }],
          chainStagesTriggered: ['BASE_SAFE_RETURN']
        };
      }

      // 4. 魔改造連鎖ショット発火（目標成立状態への駆動）
      const spinSign = Math.abs(dragVelX) > 0.12
        ? (dragVelX >= 0 ? 1 : -1)
        : (localCurveDir !== 0 ? Math.sign(localCurveDir) : (dx >= 0 ? 1 : -1));

      let totalBalls = 1 + params.extraBalls;
      if (params.activeStages.splitMechanism && totalBalls < 3 && (swingSpeed >= 2.5 || hitOuterPart)) {
        totalBalls = 3;
      }
      totalBalls = Math.min(3, Math.max(1, totalBalls));

      const baseTargetX = Math.max(-1.08, Math.min(1.08,
        spinSign * (0.68 + Math.min(0.38, params.curveForce * 0.28)) + params.curveSideBias * 0.18
      ));

      const effSpeed = params.speedMultiplier * (1.08 + Math.min(0.32, swingSpeed * 0.08));
      const flightDuration = Math.max(0.33, 0.64 / effSpeed);
      const curveBow = spinSign * (0.16 + params.curveForce * 0.42);
      const wobble = params.wobbleAmp * (0.85 + Math.min(0.4, swingSpeed * 0.1));

      const trajectories = [];
      for (let k = 0; k < totalBalls; k++) {
        let offsetRatio = 0;
        if (totalBalls === 2) offsetRatio = (k === 0 ? -0.5 : 0.5);
        else if (totalBalls === 3) offsetRatio = (k - 1) * 0.82;

        const spreadX = offsetRatio * Math.max(0.48, params.spreadAngle * 1.45);
        let tx = baseTargetX + spreadX;
        if (totalBalls > 1) {
          tx = (k - (totalBalls - 1) * 0.5) * 0.96 + spinSign * 0.14;
        }
        tx = Math.max(-1.14, Math.min(1.14, tx));
        const tz = Math.max(-2.06, Math.min(-0.85, -1.62 - k * 0.14 - Math.min(0.25, (effSpeed - 1) * 0.3)));

        trajectories.push({
          targetX: tx,
          targetZ: tz,
          flightDuration: flightDuration * (1 + k * 0.04),
          arcHeight: 0.27 + k * 0.03,
          curveBow: curveBow * (k % 2 === 0 ? 1 : -0.85),
          wobbleAmp: wobble
        });
      }

      const chainStages = ['RACKET_CONTACT_WIDE'];
      if (params.curveForce > 0.15 || Math.abs(dragVelX) >= 0.35) chainStages.push('CURVE_ORBIT_MODULATION');
      if (totalBalls > 1) chainStages.push('MULTI_BALL_SPLIT_' + totalBalls);
      if (params.activeStages.turboMechanism || effSpeed > 1.35) chainStages.push('TURBO_SPRING_ACCELERATION');

      return {
        hit: true,
        stateId: 'STATE_CHAIN_WINNER_GRAFT',
        isChainShot: true,
        spawnCount: totalBalls,
        trajectories: trajectories,
        chainStagesTriggered: chainStages
      };
    }

    launchPlayerReturnFromEvaluation(sourceBall, evalResult) {
      const origin = sourceBall.mesh.position.clone();
      origin.y = Math.max(0.90, Math.min(1.12, origin.y));
      this.clearActiveBalls();

      this.swingAnimTimer = 0.24;
      if (this.playerParams.activeStages.turboMechanism) {
        this.springCompressTimer = 0.30;
        this.sound.playSpringTurbo();
      }
      this.sound.playPaddleHit(this.playerParams.partCount, evalResult.isChainShot);
      if (evalResult.spawnCount > 1) {
        this.sound.playSplitBurst(evalResult.spawnCount);
      }

      const isGolden = this.matchIndex >= Parts.PARTS_TABLE.length;
      for (let i = 0; i < evalResult.trajectories.length; i++) {
        const tr = evalResult.trajectories[i];
        const b = this.createBallEntity(origin.x, origin.y, origin.z, isGolden || evalResult.spawnCount > 1);
        b.owner = 'player';
        b.elapsed = 0;
        b.flightDuration = tr.flightDuration;
        b.startPos.copy(origin);
        b.bouncePos.set(tr.targetX, 0.814, tr.targetZ);
        b.arcHeight = tr.arcHeight;
        b.curveBow = tr.curveBow;
        b.wobbleAmp = tr.wobbleAmp;
        b.isChainShot = evalResult.isChainShot;

        const dz = (tr.targetZ - origin.z) / tr.flightDuration;
        const lateralKick = ((tr.targetX - origin.x) / tr.flightDuration) - (Math.PI * tr.curveBow / tr.flightDuration) * 0.45;
        b.postBounceVel.set(lateralKick, 1.35, dz * 0.92);
        this.activeBalls.push(b);
      }

      this.lastTransitionRecord = {
        stateId: evalResult.stateId,
        chainLog: evalResult.chainStagesTriggered,
        spawnedBalls: evalResult.spawnCount
      };
    }

    launchOpponentShot(fromX, fromZ) {
      this.clearActiveBalls();
      const oppParams = this.opponentLoadout ? this.opponentLoadout.synthesizedParams : Parts.BASE_RACKET_PARAMS;
      const isGolden = this.matchIndex >= Parts.PARTS_TABLE.length;
      const b = this.createBallEntity(fromX, 1.00, fromZ, isGolden);
      b.owner = 'opponent';
      b.elapsed = 0;

      const targetX = Math.max(-0.92, Math.min(0.92, (Math.random() - 0.5) * 1.45));
      const targetZ = 1.15 + Math.random() * 0.42;
      const speed = this.opponentLoadout ? this.opponentLoadout.aiProfile.returnSpeed : 1.0;

      b.flightDuration = 0.76 / speed;
      b.startPos.set(fromX, 1.00, fromZ);
      b.bouncePos.set(targetX, 0.814, targetZ);
      b.arcHeight = 0.34;
      b.curveBow = (oppParams.curveForce > 0.3 ? 0.22 : 0.04) * (targetX >= 0 ? -1 : 1);
      b.wobbleAmp = oppParams.wobbleAmp * 0.35;

      const dz = (targetZ - fromZ) / b.flightDuration;
      const dx = (targetX - fromX) / b.flightDuration;
      b.postBounceVel.set(dx * 0.72, 1.28, dz * 0.82);

      this.opponentSwingTimer = 0.22;
      this.sound.playPaddleHit(1, false);
      this.activeBalls.push(b);
    }

    // -----------------------------------------------------------------------
    // 勝利時のパーツ分離 → ちょい足し合体ワークベンチフェーズ
    // -----------------------------------------------------------------------
    enterPartGraftPhase() {
      this.clearActiveBalls();
      this.sound.playMatchWinFanfare();

      const completedAllSix = this.matchIndex >= Parts.PARTS_TABLE.length;
      const usedSlots = new Set(this.playerAttachedParts.map(function (p) { return p.slotId; }));

      if (completedAllSix || usedSlots.size >= Parts.RACKET_SLOTS.length) {
        this.archiveDefeatedOpponentToCorner();
        this.matchIndex += 1;
        this.resetMatchScoreTrays();
        this.spawnOpponentForMatch(this.matchIndex);
        this.prepareServeBall();
        return;
      }

      const prizePartId = this.opponentLoadout.primaryPartId;
      this.floatingPrizePartId = prizePartId;

      const oppWorldPos = this.opponentRacketMesh
        ? this.opponentRacketMesh.position.clone()
        : new THREE.Vector3(0, 1.0, -2.0);
      this.archiveDefeatedOpponentToCorner();

      this.floatingPrizePart = buildPartMesh(THREE, this.materials, prizePartId);
      this.floatingPrizePart.position.copy(oppWorldPos);
      this.floatingPrizePart.scale.set(1.22, 1.22, 1.22);
      this.floatingPrizePart.userData.restPos = new THREE.Vector3(0.56, 1.48, 2.22);
      this.scene.add(this.floatingPrizePart);

      this.playerRacketTargetPos.set(0, 1.12, 2.32);
      const partDef = Parts.getPartById(prizePartId);
      this.highlightedSlotId = null;

      for (let i = 0; i < this.socketRingMeshes.length; i++) {
        const ring = this.socketRingMeshes[i];
        const isFree = !usedSlots.has(ring.userData.slotId);
        ring.visible = isFree;
        if (isFree && (!this.highlightedSlotId || (partDef && ring.userData.slotId === partDef.preferredSlot))) {
          this.highlightedSlotId = ring.userData.slotId;
        }
      }

      this.phase = 'PHASE_PART_GRAFT';
    }

    attachPrizePartToSlot(slotId) {
      if (!this.floatingPrizePartId) return;
      const usedSlots = new Set(this.playerAttachedParts.map(function (p) { return p.slotId; }));
      let finalSlotId = slotId;
      if (!finalSlotId || usedSlots.has(finalSlotId)) {
        for (let i = 0; i < Parts.RACKET_SLOTS.length; i++) {
          if (!usedSlots.has(Parts.RACKET_SLOTS[i].id)) {
            finalSlotId = Parts.RACKET_SLOTS[i].id;
            break;
          }
        }
      }
      if (!finalSlotId) return;

      if (this.floatingPrizePart) {
        this.scene.remove(this.floatingPrizePart);
        this.floatingPrizePart = null;
      }
      for (let i = 0; i < this.socketRingMeshes.length; i++) {
        this.socketRingMeshes[i].visible = false;
      }

      const slot = Parts.getSlotById(finalSlotId);
      const mountedMesh = buildPartMesh(THREE, this.materials, this.floatingPrizePartId);
      mountedMesh.position.set(slot.localPos[0], slot.localPos[1], slot.localPos[2]);
      mountedMesh.rotation.set(slot.localRot[0], slot.localRot[1], slot.localRot[2]);
      if (slot.localPos[0] < -0.1 && (this.floatingPrizePartId === 'wide_plate' || this.floatingPrizePartId === 'side_wing')) {
        mountedMesh.rotation.y = Math.PI;
      }
      this.playerBaseMesh.userData.partsMount.add(mountedMesh);

      this.playerAttachedParts.push({
        partId: this.floatingPrizePartId,
        slotId: finalSlotId,
        mesh: mountedMesh
      });

      this.playerParams = Parts.synthesizeRacketParams(this.playerAttachedParts);
      const s = 1.0 + this.playerParams.visualScaleBonus * 0.45;
      this.playerBaseMesh.scale.set(s, s, 1.0);

      this.floatingPrizePartId = null;
      this.draggingPrize = false;
      this.sound.playPartSnap();

      this.phase = 'PHASE_GRAFT_CELEBRATE';
      this.graftCelebrationTimer = 0.85;
    }

    // -----------------------------------------------------------------------
    // ポインタ入力処理（タップとドラッグのみ・完全維持）
    // -----------------------------------------------------------------------
    bindEvents() {
      const dom = this.renderer.domElement;
      dom.style.touchAction = 'none';

      const updateNDC = (clientX, clientY) => {
        const rect = dom.getBoundingClientRect();
        this.pointerNDC.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
        this.pointerNDC.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
      };

      const projectToPlane = (plane, targetVec) => {
        this.raycaster.setFromCamera(this.pointerNDC, this.camera);
        return this.raycaster.ray.intersectPlane(plane, targetVec);
      };

      dom.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.sound.unlock();
        this.pointerDown = true;
        updateNDC(e.clientX, e.clientY);

        if (this.phase === 'PHASE_PART_GRAFT') {
          this.handleGraftPointerDown(projectToPlane);
          return;
        }

        const hitPt = new THREE.Vector3();
        if (projectToPlane(this.courtPlane, hitPt)) {
          const clampedX = Math.max(-1.65, Math.min(1.65, hitPt.x));
          const clampedZ = Math.max(1.62, Math.min(2.55, hitPt.z));
          const tapJump = clampedX - this.playerRacketTargetPos.x;
          this.playerRacketTargetPos.set(clampedX, 1.02, clampedZ);
          this.dragVelX = tapJump * 2.2;
          this.swingSpeed = Math.max(1.9, Math.abs(tapJump) * 3.0);
          this.lastPointerWorld.set(clampedX, 0.96, clampedZ);
          this.lastMoveTimestamp = performance.now();
        }

        if (this.phase === 'PHASE_SERVE_READY') {
          this.executeOpeningServe();
        } else if (this.phase === 'PHASE_MATCH_RETRY') {
          this.resetMatchScoreTrays();
          this.prepareServeBall();
          this.executeOpeningServe();
        }
      });

      dom.addEventListener('pointermove', (e) => {
        e.preventDefault();
        updateNDC(e.clientX, e.clientY);

        if (this.phase === 'PHASE_PART_GRAFT') {
          if (this.pointerDown) {
            this.handleGraftPointerMove(projectToPlane);
          }
          return;
        }

        const hitPt = new THREE.Vector3();
        if (projectToPlane(this.courtPlane, hitPt)) {
          const now = performance.now();
          const dt = Math.max(0.008, (now - this.lastMoveTimestamp) / 1000);
          const clampedX = Math.max(-1.65, Math.min(1.65, hitPt.x));
          const clampedZ = Math.max(1.62, Math.min(2.55, hitPt.z));

          if (this.pointerDown) {
            const vx = (clampedX - this.lastPointerWorld.x) / dt;
            const vz = (clampedZ - this.lastPointerWorld.z) / dt;
            this.dragVelX = this.dragVelX * 0.45 + Math.max(-4.5, Math.min(4.5, vx * 0.38)) * 0.55;
            this.dragVelZ = this.dragVelZ * 0.45 + Math.max(-4.5, Math.min(4.5, vz * 0.38)) * 0.55;
            this.swingSpeed = Math.min(5.0, Math.hypot(this.dragVelX, this.dragVelZ));
            this.playerRacketTargetPos.set(clampedX, 1.02, clampedZ);

            if (this.phase === 'PHASE_SERVE_READY' && this.swingSpeed > 0.8) {
              this.executeOpeningServe();
            }
          } else {
            this.playerRacketTargetPos.x = this.playerRacketTargetPos.x * 0.82 + clampedX * 0.18;
          }

          this.lastPointerWorld.set(clampedX, 0.96, clampedZ);
          this.lastMoveTimestamp = now;
        }
      });

      const endPointer = () => {
        if (this.phase === 'PHASE_PART_GRAFT' && this.draggingPrize) {
          this.attachPrizePartToSlot(this.highlightedSlotId);
        }
        this.pointerDown = false;
        this.draggingPrize = false;
      };

      dom.addEventListener('pointerup', endPointer);
      dom.addEventListener('pointercancel', endPointer);

      window.addEventListener('resize', () => this.onResize());
    }

    handleGraftPointerDown(projectToPlane) {
      this.raycaster.setFromCamera(this.pointerNDC, this.camera);
      const visibleRings = this.socketRingMeshes.filter(function (r) { return r.visible; });
      const hits = this.raycaster.intersectObjects(visibleRings, true);
      if (hits.length > 0) {
        let obj = hits[0].object;
        while (obj && !obj.userData.slotId) obj = obj.parent;
        if (obj && obj.userData.slotId) {
          this.attachPrizePartToSlot(obj.userData.slotId);
          return;
        }
      }

      const pt = new THREE.Vector3();
      if (projectToPlane(this.graftPlane, pt)) {
        this.draggingPrize = true;
        this.updateNearestGraftSlot(pt);
      }
    }

    handleGraftPointerMove(projectToPlane) {
      if (!this.floatingPrizePart) return;
      const pt = new THREE.Vector3();
      if (projectToPlane(this.graftPlane, pt)) {
        this.floatingPrizePart.position.set(
          Math.max(-1.1, Math.min(1.1, pt.x)),
          Math.max(0.75, Math.min(1.95, pt.y)),
          2.26
        );
        this.updateNearestGraftSlot(this.floatingPrizePart.position);
      }
    }

    updateNearestGraftSlot(worldPt) {
      let bestId = this.highlightedSlotId;
      let bestDist = Infinity;
      const worldSlotPos = new THREE.Vector3();

      for (let i = 0; i < this.socketRingMeshes.length; i++) {
        const ring = this.socketRingMeshes[i];
        if (!ring.visible) continue;
        ring.getWorldPosition(worldSlotPos);
        const d = worldSlotPos.distanceTo(worldPt);
        if (d < bestDist) {
          bestDist = d;
          bestId = ring.userData.slotId;
        }
      }
      this.highlightedSlotId = bestId;
    }

    executeOpeningServe() {
      if (this.activeBalls.length === 0) {
        this.prepareServeBall();
      }
      const serveBall = this.activeBalls[0];
      this.phase = 'PHASE_RALLY';
      const evalRes = this.evaluatePlayerStrike(serveBall, {
        racketX: this.playerRacketTargetPos.x,
        ballX: this.playerRacketTargetPos.x * 0.6,
        dragVelX: this.dragVelX,
        swingSpeed: Math.max(1.4, this.swingSpeed)
      });
      this.launchPlayerReturnFromEvaluation(serveBall, evalRes);
    }

    updateCameraFramingForAspect() {
      const aspect = this.width / Math.max(1, this.height);
      if (aspect < 1.0) {
        this.camera.fov = Math.min(64, 44 / Math.max(0.62, aspect * 0.88));
      } else {
        this.camera.fov = 46;
      }
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }

    onResize() {
      this.width = Math.max(320, this.container.clientWidth || window.innerWidth);
      this.height = Math.max(240, this.container.clientHeight || window.innerHeight);
      this.renderer.setSize(this.width, this.height);
      this.updateCameraFramingForAspect();
    }

    // -----------------------------------------------------------------------
    // 毎フレーム更新：物理軌道・相手打ち手AI＆IK・カメラ追従・パーツ可動演出
    // -----------------------------------------------------------------------
    spawnSpinRing(pos, isTurbo) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.075, 0.009, 10, 20),
        isTurbo ? this.materials.partPlasticMagenta : this.materials.socketGlowRing
      );
      ring.position.copy(pos);
      ring.userData.life = 0.32;
      this.scene.add(ring);
      this.spinTrailRings.push(ring);
    }

    updateBalls(dt, elapsedSec) {
      const isServeWait = (this.phase === 'PHASE_SERVE_READY' || this.phase === 'PHASE_MATCH_RETRY');
      if (this.serveCueRing) {
        this.serveCueRing.visible = isServeWait;
        if (isServeWait) {
          const pulse = 1.0 + Math.sin(elapsedSec * 5.0) * 0.18;
          this.serveCueRing.scale.set(pulse, pulse, 1);
        }
      }

      if (isServeWait) {
        if (this.activeBalls.length > 0) {
          const sb = this.activeBalls[0];
          const bob = Math.abs(Math.sin(elapsedSec * 3.4)) * 0.22;
          sb.mesh.position.set(0.24, 0.83 + bob, 1.38);
          sb.shadow.position.set(0.24, 0.764, 1.38);
          const s = 1.05 - bob * 0.8;
          sb.shadow.scale.set(s, s, 1);
        }
        return;
      }

      if (this.phase !== 'PHASE_RALLY') return;

      let opponentInterceptedOne = false;
      let playerScoredThisWave = false;

      for (let i = this.activeBalls.length - 1; i >= 0; i--) {
        const b = this.activeBalls[i];
        b.elapsed += dt;
        const u = b.elapsed / b.flightDuration;

        if (u <= 1.0) {
          const xLin = b.startPos.x + (b.bouncePos.x - b.startPos.x) * u;
          const zLin = b.startPos.z + (b.bouncePos.z - b.startPos.z) * u;
          const yArc = b.startPos.y * (1 - u) + b.bouncePos.y * u + 4 * b.arcHeight * u * (1 - u);
          const bow = b.curveBow * Math.sin(Math.PI * u);
          const wob = b.wobbleAmp * Math.sin(Math.PI * 2 * u);

          b.mesh.position.set(xLin + bow + wob, yArc, zLin);
          b.mesh.rotation.x += dt * 14;
          b.mesh.rotation.y += dt * (b.curveBow * 18);

          if (b.isChainShot && Math.random() < 0.34) {
            this.spawnSpinRing(b.mesh.position, this.playerParams.activeStages.turboMechanism);
          }
        } else {
          if (!b.hasBouncedOnTarget) {
            b.hasBouncedOnTarget = true;
            this.sound.playTableBounce();
          }
          const postT = b.elapsed - b.flightDuration;
          const px = b.bouncePos.x + b.postBounceVel.x * postT;
          const pz = b.bouncePos.z + b.postBounceVel.z * postT;
          const py = Math.max(0.080, b.bouncePos.y + b.postBounceVel.y * postT - 0.5 * 9.2 * postT * postT);
          b.mesh.position.set(px, py, pz);
        }

        const bx = b.mesh.position.x;
        const bz = b.mesh.position.z;
        const onTable = Math.abs(bx) <= 1.34 && Math.abs(bz) <= 2.29;
        const onDeck = Math.abs(bx) <= 3.10 && bz >= -4.05 && bz <= 3.75;
        const groundY = onTable ? 0.764 : (onDeck ? 0.029 : 0.004);
        b.shadow.position.set(bx, groundY, bz);
        const hDiff = Math.max(0, b.mesh.position.y - groundY);
        const sc = Math.max(0.35, 1.05 - hDiff * 0.45);
        b.shadow.scale.set(sc, sc, 1);

        if (b.owner === 'player' && !b.resolved && b.mesh.position.z <= -2.14) {
          const ai = this.opponentLoadout ? this.opponentLoadout.aiProfile : { guardReach: 0.55 };
          const distToOpp = Math.abs(b.mesh.position.x - this.opponentPos.x);
          const effectiveGuard = Math.max(0.28, ai.guardReach - this.playerParams.powerPush * 0.22);

          if (!opponentInterceptedOne && distToOpp <= effectiveGuard && this.activeBalls.length === 1) {
            b.resolved = true;
            opponentInterceptedOne = true;
            this.launchOpponentShot(b.mesh.position.x, -2.14);
            return;
          } else if (b.mesh.position.z <= -2.44) {
            b.resolved = true;
            playerScoredThisWave = true;
          }
        }

        if (b.owner === 'opponent' && !b.resolved) {
          const hitPlaneZ = this.playerRacketPos.z - this.playerParams.captureHalfDepth * 0.55;
          if (b.mesh.position.z >= hitPlaneZ && b.mesh.position.z <= this.playerRacketPos.z + 0.34) {
            const evalRes = this.evaluatePlayerStrike(b, {
              racketX: this.playerRacketPos.x,
              ballX: b.mesh.position.x,
              dragVelX: this.dragVelX,
              swingSpeed: this.swingSpeed
            });
            if (evalRes.hit) {
              b.resolved = true;
              this.launchPlayerReturnFromEvaluation(b, evalRes);
              return;
            }
          }

          if (b.mesh.position.z > 2.68) {
            b.resolved = true;
            const missEval = this.evaluatePlayerStrike(b, {
              racketX: this.playerRacketPos.x,
              ballX: b.mesh.position.x + this.playerParams.captureHalfWidth + 1.0,
              dragVelX: 0,
              swingSpeed: 0
            });
            this.lastTransitionRecord = {
              stateId: missEval.stateId,
              chainLog: missEval.chainStagesTriggered,
              spawnedBalls: 0
            };
            this.onOpponentScoresPoint();
            return;
          }
        }
      }

      if (playerScoredThisWave) {
        this.onPlayerScoresPoint();
      }
    }

    onPlayerScoresPoint() {
      this.clearActiveBalls();
      this.playerPoints += 1;
      this.addPointBallToTray(true);
      this.sound.playPointWon();

      if (this.playerPoints >= this.pointsToWinMatch) {
        this.enterPartGraftPhase();
      } else {
        this.prepareServeBall();
      }
    }

    onOpponentScoresPoint() {
      this.clearActiveBalls();
      this.opponentPoints += 1;
      this.addPointBallToTray(false);
      this.sound.playPointLost();

      if (this.opponentPoints >= this.pointsToWinMatch) {
        this.phase = 'PHASE_MATCH_RETRY';
        const retryBall = this.createBallEntity(0.24, 0.98, 1.38, false);
        this.activeBalls.push(retryBall);
      } else {
        this.prepareServeBall();
      }
    }

    updateOpponentAI(dt, elapsedSec) {
      this.updateRetiringAthletes(dt);
      if (!this.opponentRacketMesh) return;

      let targetX = Math.sin(elapsedSec * 1.5) * 0.22;
      let nearestZ = Infinity;
      for (let i = 0; i < this.activeBalls.length; i++) {
        const b = this.activeBalls[i];
        if (b.owner === 'player' && b.mesh.position.z < nearestZ) {
          nearestZ = b.mesh.position.z;
          targetX = b.mesh.position.x;
        }
      }

      const ai = this.opponentLoadout ? this.opponentLoadout.aiProfile : { moveSpeed: 2.4 };
      const maxStep = ai.moveSpeed * dt;
      const diff = targetX - this.opponentPos.x;
      if (Math.abs(diff) <= maxStep) this.opponentPos.x = targetX;
      else this.opponentPos.x += Math.sign(diff) * maxStep;
      this.opponentPos.x = Math.max(-1.42, Math.min(1.42, this.opponentPos.x));

      if (this.opponentSwingTimer > 0) {
        this.opponentSwingTimer = Math.max(0, this.opponentSwingTimer - dt);
      }
      const swingForward = Math.sin((this.opponentSwingTimer / 0.22) * Math.PI) * 0.24;

      // 顔・胴体を隠さないウエスト〜フォアハンド高さ＆'XYZ'オイラー順でネット側(+Z)へ正しく前傾するスイング姿勢
      this.opponentRacketMesh.position.set(
        this.opponentPos.x + 0.06,
        0.93 + Math.sin(elapsedSec * 3.1) * 0.02,
        -2.18 + swingForward
      );
      this.opponentRacketMesh.rotation.set(
        0.38 + swingForward * 1.15,
        Math.PI - 0.18,
        0.40 - diff * 0.28
      );

      // 打ち手アスリートの胴体Xをラケット基準から -0.50m 左側に維持し、2ボーンIKでグリップを握らせる
      const desiredBodyX = Math.max(-1.72, Math.min(1.08, this.opponentPos.x - 0.50));
      this.opponentBodyX += (desiredBodyX - this.opponentBodyX) * Math.min(1, dt * 14.0);
      this.syncOpponentAthleteIK(diff, swingForward, elapsedSec);
    }

    updateRacketsAndCamera(dt, elapsedSec) {
      this.dragVelX *= Math.pow(0.08, dt);
      this.dragVelZ *= Math.pow(0.08, dt);
      this.swingSpeed *= Math.pow(0.12, dt);

      this.playerRacketPos.lerp(this.playerRacketTargetPos, Math.min(1, dt * 16));

      if (this.swingAnimTimer > 0) {
        this.swingAnimTimer = Math.max(0, this.swingAnimTimer - dt);
      }
      const swingThrust = Math.sin((this.swingAnimTimer / 0.24) * Math.PI) * 0.26;

      if (this.phase === 'PHASE_PART_GRAFT') {
        this.playerRacketGroup.position.set(0, 1.18 + Math.sin(elapsedSec * 2.5) * 0.02, 2.34);
        this.playerRacketGroup.rotation.set(-0.18, Math.sin(elapsedSec * 1.4) * 0.12, 0);

        for (let i = 0; i < this.socketRingMeshes.length; i++) {
          const ring = this.socketRingMeshes[i];
          if (!ring.visible) continue;
          const isSel = ring.userData.slotId === this.highlightedSlotId;
          const pulse = (isSel ? 1.26 : 0.96) + Math.sin(elapsedSec * 6 + i) * 0.12;
          ring.scale.set(pulse, pulse, pulse);
          ring.rotation.z = elapsedSec * 2.2;
        }

        if (this.floatingPrizePart && !this.draggingPrize) {
          const rp = this.floatingPrizePart.userData.restPos;
          this.floatingPrizePart.position.lerp(
            new THREE.Vector3(rp.x, rp.y + Math.sin(elapsedSec * 3.6) * 0.05, rp.z),
            Math.min(1, dt * 6.5)
          );
          this.floatingPrizePart.rotation.y = Math.sin(elapsedSec * 2.2) * 0.35;
        }

        this.cameraDesiredPos.set(0, 1.92, 4.02);
        this.cameraDesiredTarget.set(0, 1.28, 2.25);
      } else if (this.phase === 'PHASE_GRAFT_CELEBRATE') {
        this.graftCelebrationTimer -= dt;
        const t = Math.max(0, this.graftCelebrationTimer / 0.85);
        this.playerRacketGroup.position.set(0, 1.22 + Math.sin((1 - t) * Math.PI) * 0.18, 2.30);
        this.playerRacketGroup.rotation.set(-0.12, Math.sin((1 - t) * Math.PI * 2) * 0.48, 0);

        this.cameraDesiredPos.set(0, 2.25, 4.35);
        this.cameraDesiredTarget.set(0, 1.15, 1.80);

        if (this.graftCelebrationTimer <= 0) {
          this.matchIndex += 1;
          this.resetMatchScoreTrays();
          this.spawnOpponentForMatch(this.matchIndex);
          this.prepareServeBall();
        }
      } else {
        const retryTilt = this.phase === 'PHASE_MATCH_RETRY' ? 0.55 : 0;
        this.playerRacketGroup.position.set(
          this.playerRacketPos.x,
          this.playerRacketPos.y + Math.sin(elapsedSec * 2.8) * 0.018,
          this.playerRacketPos.z - swingThrust
        );
        this.playerRacketGroup.rotation.set(
          0.22 + swingThrust * 1.35 + retryTilt,
          -this.dragVelX * 0.09,
          -this.dragVelX * 0.11 + retryTilt * 0.4
        );

        const depthOffset = (this.playerRacketPos.z - 2.22);
        this.cameraDesiredPos.set(
          this.playerRacketPos.x * 0.42,
          2.92 + depthOffset * 0.36,
          5.38 + depthOffset * 0.78
        );
        this.cameraDesiredTarget.set(
          this.playerRacketPos.x * 0.15,
          0.98,
          -0.50 + depthOffset * 0.25
        );
      }

      if (this.springCompressTimer > 0) {
        this.springCompressTimer = Math.max(0, this.springCompressTimer - dt);
      }
      for (let i = 0; i < this.playerAttachedParts.length; i++) {
        const pm = this.playerAttachedParts[i].mesh;
        if (pm.userData.rollers && pm.userData.rollers.length > 0) {
          const spinRate = 4.5 + this.swingSpeed * 4.0;
          for (let r = 0; r < pm.userData.rollers.length; r++) {
            pm.userData.rollers[r].rotation.x += dt * spinRate * (r % 2 === 0 ? 1 : -1);
          }
        }
        if (pm.userData.springGroup) {
          const recoil = this.springCompressTimer > 0
            ? 1.0 + Math.sin((this.springCompressTimer / 0.30) * Math.PI * 3) * 0.38
            : 1.0;
          pm.userData.springGroup.scale.set(1, 1, Math.max(0.55, recoil));
        }
      }

      const rx = Math.max(-1.28, Math.min(1.28, this.playerRacketGroup.position.x));
      const rz = Math.max(-2.22, Math.min(2.24, this.playerRacketGroup.position.z - 0.12));
      this.playerRacketShadow.position.set(rx, 0.764, rz);
      const shadowW = 0.26 + this.playerParams.visualScaleBonus * 0.45;
      this.playerRacketShadow.scale.set(shadowW, 0.16, 1);

      for (let i = 0; i < this.defeatedCornerRackets.length; i++) {
        const dr = this.defeatedCornerRackets[i];
        if (dr.userData.lerpProgress < 1) {
          dr.userData.lerpProgress = Math.min(1, dr.userData.lerpProgress + dt * 1.8);
          const p = dr.userData.lerpProgress;
          const ease = 1 - Math.pow(1 - p, 3);
          dr.position.lerp(dr.userData.targetCornerPos, ease);
          const s0 = dr.userData.startScale || 0.62;
          const sc = s0 + (dr.userData.targetScale - s0) * ease;
          dr.scale.set(sc, sc, sc);
          dr.rotation.set(
            dr.rotation.x + (dr.userData.targetRot.x - dr.rotation.x) * ease,
            dr.rotation.y + (dr.userData.targetRot.y - dr.rotation.y) * ease,
            dr.rotation.z + (dr.userData.targetRot.z - dr.rotation.z) * ease
          );
        }
      }

      const allTrayBalls = this.playerTrayBallMeshes.concat(this.opponentTrayBallMeshes);
      for (let i = 0; i < allTrayBalls.length; i++) {
        const tb = allTrayBalls[i];
        if (tb.position.y > tb.userData.restY) {
          tb.position.y = Math.max(tb.userData.restY, tb.position.y - dt * 1.6);
        }
      }

      for (let i = this.spinTrailRings.length - 1; i >= 0; i--) {
        const tr = this.spinTrailRings[i];
        tr.userData.life -= dt;
        const k = Math.max(0.01, tr.userData.life / 0.32);
        tr.scale.set(1.4 - k * 0.4, 1.4 - k * 0.4, 1);
        if (tr.userData.life <= 0) {
          this.scene.remove(tr);
          this.spinTrailRings.splice(i, 1);
        }
      }

      this.camera.position.lerp(this.cameraDesiredPos, Math.min(1, dt * 6.0));
      this.cameraTarget.lerp(this.cameraDesiredTarget, Math.min(1, dt * 7.5));
      this.camera.lookAt(this.cameraTarget);
    }

    animate() {
      this.rafId = requestAnimationFrame(this.animate);
      const dt = Math.min(0.05, this.clock.getDelta());
      const elapsed = this.clock.elapsedTime;

      this.updateOpponentAI(dt, elapsed);
      this.updateBalls(dt, elapsed);
      this.updateRacketsAndCamera(dt, elapsed);

      this.renderer.render(this.scene, this.camera);
    }

    // -----------------------------------------------------------------------
    // 【インタラクティブ実装の完了条件4】
    // 有効入力範囲内の3つの異なる具体的入力値を条件式に代入し、
    // 3種類の排他的な到達状態IDと構造変化へ遷移することを検証するアサーション関数
    // -----------------------------------------------------------------------
    verifyInteractiveStates() {
      const sampleAttached = [
        { partId: 'wide_plate', slotId: 'slot_left_wing' },
        { partId: 'curve_cup', slotId: 'slot_left_upper' },
        { partId: 'split_frame', slotId: 'slot_top_crown' },
        { partId: 'turbo_spring', slotId: 'slot_center_core' }
      ];
      const synth = Parts.synthesizeRacketParams(sampleAttached);
      const ctx = { playerParams: synth, attachedParts: sampleAttached };
      const dummyBall = { startPos: new THREE.Vector3(0, 0.96, 1.8) };

      // 入力1：左端へ大きく外した位置（inputX = -1.60, ballX = 0.0, dragVelX = 0.0, swingSpeed = 0.0）→ 目標不成立（空振り失点）
      const case1Input = { racketX: -1.60, ballX: 0.0, dragVelX: 0.0, swingSpeed: 0.0 };
      const res1 = this.evaluatePlayerStrike(dummyBall, case1Input, ctx);

      // 入力2：範囲中央・緩やかな正面ブロック（inputX = 0.0, ballX = 0.02, dragVelX = 0.05, swingSpeed = 0.30）→ 標準返球ラリー継続
      const case2Input = { racketX: 0.0, ballX: 0.02, dragVelX: 0.05, swingSpeed: 0.30 };
      const res2 = this.evaluatePlayerStrike(dummyBall, case2Input, ctx);

      // 入力3：装着パーツ面＋右方向への鋭いドラッグスイング（inputX = -0.24, ballX = 0.0, dragVelX = 1.85, swingSpeed = 3.10）→ 魔改造連鎖ショット決定（目標成立）
      const case3Input = { racketX: -0.24, ballX: 0.0, dragVelX: 1.85, swingSpeed: 3.10 };
      const res3 = this.evaluatePlayerStrike(dummyBall, case3Input, ctx);

      const distinctIds = new Set([res1.stateId, res2.stateId, res3.stateId]);
      const passed = (
        distinctIds.size === 3 &&
        res1.stateId === 'STATE_RALLY_MISS_LOST' && res1.hit === false &&
        res2.stateId === 'STATE_RETURN_STANDARD_RALLY' && res2.spawnCount === 1 &&
        res3.stateId === 'STATE_CHAIN_WINNER_GRAFT' && res3.spawnCount === 3 && res3.isChainShot === true
      );

      if (!passed) {
        throw new Error('Interactive state verification failed');
      }

      return {
        passed: passed,
        synthesizedCaptureHalfWidth: synth.captureHalfWidth,
        cases: [
          {
            input: case1Input,
            condition: 'Math.abs(ballX - racketX) > synthesizedParams.captureHalfWidth',
            stateId: res1.stateId,
            structuralChange: '自動補正なしでボールが後方通過してactiveBallsが消滅、相手側3玉トレーに実物玉メッシュ追加（3球時はPHASE_MATCH_RETRYでラケット傾斜・再挑戦待機操作へ限定）'
          },
          {
            input: case2Input,
            condition: 'Math.abs(ballX - racketX) <= captureHalfWidth && Math.abs(dragVelX) < 0.35 && swingSpeed < 1.75 && !hitOuterPart && Math.abs(ballX - racketX) < 0.19',
            stateId: res2.stateId,
            structuralChange: '単一ボール（1球）が相手コート中央安全圏へ返球され、相手打ち手AIが追従捕球して打ち返しラリー継続（連続ドラッグスイング操作が継続有効）'
          },
          {
            input: case3Input,
            condition: 'Math.abs(ballX - racketX) <= captureHalfWidth && (Math.abs(dragVelX) >= 0.35 || swingSpeed >= 1.75 || hitOuterPart || Math.abs(ballX - racketX) >= 0.19)',
            stateId: res3.stateId,
            structuralChange: 'パーツ連鎖発火により実体ボールが3球へ分裂＋横カーブ＋ターボバネ伸縮加速して相手守備を突破、自分側トレーに玉追加＆3球到達で相手パーツ分離浮上・相手ラケット0.42倍縮小隅蓄積・PHASE_PART_GRAFT（ソケット合体操作）へ遷移'
          }
        ]
      };
    }
  }

  window.addEventListener('load', function () {
    const mount = document.getElementById('game-root');
    if (!mount) return;
    const game = new ChoitashiPingPongGame(mount);
    window.__choitashiGame = game;
    window.__verifyInteractiveStates = function () {
      return game.verifyInteractiveStates();
    };
  });
})();
