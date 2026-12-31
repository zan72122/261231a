/**
 * game.js
 * ちょい足し ピンポン — Three.js 真の3D実装・連鎖状態伝播・非言語蓄積システム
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
  // ジオメトリUV正規化＆滑らかな立体造形ヘルパー（素のBox/低分割球の排除）
  // =========================================================================
  function projectBoxLikeUVs(geom, scaleU, scaleV) {
    geom.computeBoundingBox();
    const bb = geom.boundingBox;
    const dx = Math.max(0.001, bb.max.x - bb.min.x);
    const dy = Math.max(0.001, bb.max.y - bb.min.y);
    const dz = Math.max(0.001, bb.max.z - bb.min.z);
    const pos = geom.attributes.position;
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

  function createRoundedRectShape(width, height, radius) {
    const hw = width * 0.5;
    const hh = height * 0.5;
    const r = Math.min(radius, hw * 0.9, hh * 0.9);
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

  function createBladeTeardropShape(rx, ry) {
    const s = new THREE.Shape();
    const steps = 40;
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

  /**
   * 6種類の魔改造パーツ3Dメッシュビルダー（面取りExtrude・回転体Lathe・螺旋Tubeコイル等）
   */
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
        depth: 0.032, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 4, curveSegments: 20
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
      const padFront = new THREE.Mesh(padGeom, materials.rubberCobalt);
      padFront.position.z = 0.022;
      padFront.castShadow = true;
      group.add(padFront);

      const padBack = new THREE.Mesh(padGeom, materials.rubberCobalt);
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
        depth: 0.030, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.010, bevelSegments: 4, curveSegments: 18
      });
      flapGeom.center();
      projectBoxLikeUVs(flapGeom, 1.2, 1.2);
      const flap = new THREE.Mesh(flapGeom, materials.partPlasticAmber);
      flap.castShadow = true;
      flap.receiveShadow = true;
      group.add(flap);

      const barCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.13, -0.08, 0),
        new THREE.Vector3(0.04, 0.0, 0.028),
        new THREE.Vector3(0.15, 0.08, 0)
      ]);
      const brace = new THREE.Mesh(new THREE.TubeGeometry(barCurve, 20, 0.018, 14, false), materials.steelFrame);
      brace.castShadow = true;
      group.add(brace);
    } else if (partId === 'curve_cup') {
      const pts = [];
      for (let i = 0; i <= 14; i++) {
        const t = i / 14;
        const r = 0.015 + t * 0.175;
        const y = Math.pow(t, 1.85) * 0.085;
        pts.push(new THREE.Vector2(r, y));
      }
      for (let i = 14; i >= 0; i--) {
        const t = i / 14;
        const r = 0.012 + t * 0.175;
        const y = Math.pow(t, 1.85) * 0.085 - 0.024;
        pts.push(new THREE.Vector2(r, y));
      }
      const dishGeom = new THREE.LatheGeometry(pts, 32);
      const dish = new THREE.Mesh(dishGeom, materials.rubberEmerald);
      dish.rotation.x = Math.PI * 0.5;
      dish.castShadow = true;
      dish.receiveShadow = true;
      group.add(dish);

      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.016, 16, 32), materials.brassMetal);
      rim.position.z = 0.075;
      rim.castShadow = true;
      group.add(rim);
    } else if (partId === 'spin_roller') {
      const frameCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.14, -0.13, -0.01),
        new THREE.Vector3(-0.14, 0.13, -0.01),
        new THREE.Vector3(0.14, 0.13, -0.01),
        new THREE.Vector3(0.14, -0.13, -0.01)
      ]);
      const frame = new THREE.Mesh(new THREE.TubeGeometry(frameCurve, 24, 0.018, 14, false), materials.steelFrame);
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

      const strikerPts = [
        new THREE.Vector2(0.0, 0.024),
        new THREE.Vector2(0.135, 0.022),
        new THREE.Vector2(0.15, 0.008),
        new THREE.Vector2(0.145, -0.014),
        new THREE.Vector2(0.0, -0.014)
      ];
      const striker = new THREE.Mesh(new THREE.LatheGeometry(strikerPts, 32), materials.partPlasticMagenta);
      striker.rotation.x = Math.PI * 0.5;
      striker.position.z = 0.115;
      striker.castShadow = true;
      springHolder.add(striker);

      group.add(springHolder);
      group.userData.springGroup = springHolder;
    }

    return group;
  }

  /**
   * ベースラケット3Dメッシュ構築（面取りティアドロップブレード＋回転体フレアグリップ＋両面ディンプルラバー）
   */
  function buildBaseRacketMesh(THREE, materials, rubberMaterialFront, rubberMaterialBack) {
    const root = new THREE.Group();

    const bladeShape = createBladeTeardropShape(0.30, 0.34);
    const bladeGeom = new THREE.ExtrudeGeometry(bladeShape, {
      depth: 0.026, bevelEnabled: true, bevelThickness: 0.009, bevelSize: 0.009, bevelSegments: 4, curveSegments: 32
    });
    bladeGeom.translate(0, 0, -0.013);
    projectBoxLikeUVs(bladeGeom, 1.0, 1.0);
    const bladeMesh = new THREE.Mesh(bladeGeom, materials.racketBladeWood);
    bladeMesh.castShadow = true;
    bladeMesh.receiveShadow = true;
    root.add(bladeMesh);

    const padShape = createBladeTeardropShape(0.275, 0.312);
    const padGeom = new THREE.ExtrudeGeometry(padShape, {
      depth: 0.008, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 3, curveSegments: 28
    });
    projectBoxLikeUVs(padGeom, 1.6, 1.6);

    const frontPad = new THREE.Mesh(padGeom, rubberMaterialFront || materials.rubberCrimson);
    frontPad.position.z = 0.015;
    frontPad.castShadow = true;
    frontPad.receiveShadow = true;
    root.add(frontPad);

    const backPad = new THREE.Mesh(padGeom, rubberMaterialBack || materials.rubberCobalt);
    backPad.position.z = -0.023;
    backPad.castShadow = true;
    backPad.receiveShadow = true;
    root.add(backPad);

    const gripProfile = [];
    const gripSteps = 18;
    for (let i = 0; i <= gripSteps; i++) {
      const t = i / gripSteps;
      const flare = 0.046 + 0.020 * Math.pow(1 - t, 1.7) - 0.006 * Math.sin(t * Math.PI);
      gripProfile.push(new THREE.Vector2(flare, -0.45 + t * 0.28));
    }
    gripProfile.push(new THREE.Vector2(0.0, -0.17));
    const gripGeom = new THREE.LatheGeometry(gripProfile, 28);
    const gripMesh = new THREE.Mesh(gripGeom, materials.racketHandleWood);
    gripMesh.scale.set(1.15, 1.0, 0.72);
    gripMesh.castShadow = true;
    gripMesh.receiveShadow = true;
    root.add(gripMesh);

    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.048, 0.024, 24), materials.brassMetal);
    cap.scale.set(1.15, 1.0, 0.72);
    cap.position.y = -0.455;
    cap.castShadow = true;
    root.add(cap);

    const partsMount = new THREE.Group();
    root.add(partsMount);
    root.userData.partsMount = partsMount;

    return root;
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
      this.scene.fog = new THREE.FogExp2(0x2d3f58, 0.026);

      this.camera = new THREE.PerspectiveCamera(44, this.width / this.height, 0.1, 110);
      this.cameraTarget = new THREE.Vector3(0, 0.86, -0.35);
      this.cameraDesiredPos = new THREE.Vector3(0, 3.05, 5.25);
      this.cameraDesiredTarget = new THREE.Vector3(0, 0.86, -0.35);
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
        this.renderer.toneMappingExposure = 1.05;
      }
      container.appendChild(this.renderer.domElement);

      this.materials = TexLib.createMaterialLibrary(THREE);

      // ゲーム状態変数（核の指示文の物量：全3段階・計6試合・各試合3本先取・最大6パーツ蓄積・隅に最大6本相手ラケット蓄積）
      this.phase = 'PHASE_SERVE_READY';
      this.matchIndex = 0;
      this.pointsToWinMatch = 3;
      this.playerPoints = 0;
      this.opponentPoints = 0;

      this.playerAttachedParts = [];
      this.playerParams = Parts.synthesizeRacketParams([]);
      this.defeatedCornerRackets = [];

      this.activeBalls = [];
      this.spinTrailRings = [];
      this.playerTrayBallMeshes = [];
      this.opponentTrayBallMeshes = [];

      // ポインタ・スイング入力変数（初期位置はサーブ球を遮らないようわずかに左オフセット）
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
      this.opponentPos = new THREE.Vector3(0, 1.02, -2.18);
      this.opponentSwingTimer = 0;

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
    // 照明（影・明暗比）・空グラデーション・遠景フォグ
    // -----------------------------------------------------------------------
    buildLightingAndSky() {
      const skySphere = new THREE.Mesh(new THREE.SphereGeometry(68, 32, 24), this.materials.skyDome);
      this.scene.add(skySphere);

      const hemi = new THREE.HemisphereLight(0xd9e8ff, 0x4a3322, 0.58);
      this.scene.add(hemi);

      const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.32);
      keyLight.position.set(4.6, 8.8, 5.4);
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.width = 2048;
      keyLight.shadow.mapSize.height = 2048;
      keyLight.shadow.camera.near = 1.0;
      keyLight.shadow.camera.far = 24.0;
      keyLight.shadow.camera.left = -5.8;
      keyLight.shadow.camera.right = 5.8;
      keyLight.shadow.camera.top = 5.8;
      keyLight.shadow.camera.bottom = -5.8;
      keyLight.shadow.bias = -0.0005;
      this.scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight(0x7fb3ff, 0.44);
      rimLight.position.set(-5.5, 4.2, -6.0);
      this.scene.add(rimLight);
    }

    addContactAO(x, y, z, radiusX, radiusZ, opacityScale) {
      const disc = new THREE.Mesh(new THREE.CircleGeometry(1.0, 28), this.materials.contactAO);
      disc.rotation.x = -Math.PI * 0.5;
      disc.position.set(x, y, z);
      disc.scale.set(radiusX, radiusZ, 1);
      if (opacityScale && opacityScale !== 1) {
        disc.scale.multiplyScalar(opacityScale);
      }
      this.scene.add(disc);
      return disc;
    }

    // -----------------------------------------------------------------------
    // 体育館フロア・ローレンガ壁（上方に空グラデーション開放）・卓球台・トレー・隅マット
    // -----------------------------------------------------------------------
    buildArenaAndTable() {
      const floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(30, 32, 1, 1), this.materials.gymFloor);
      floorMesh.rotation.x = -Math.PI * 0.5;
      floorMesh.receiveShadow = true;
      this.scene.add(floorMesh);

      // アリーナ外周の腰高レンガ壁（上方に夕暮れ空のグラデーションと遠景フォグが見える高さ）
      const wallRadius = 11.8;
      const wallHeight = 1.55;
      const wallGeom = new THREE.CylinderGeometry(wallRadius, wallRadius, wallHeight, 48, 1, true);
      const wallMesh = new THREE.Mesh(wallGeom, this.materials.arenaWall);
      wallMesh.position.y = wallHeight * 0.5;
      wallMesh.material.side = THREE.DoubleSide;
      wallMesh.receiveShadow = true;
      this.scene.add(wallMesh);

      const copingRing = new THREE.Mesh(new THREE.TorusGeometry(wallRadius, 0.09, 14, 64), this.materials.racketHandleWood);
      copingRing.rotation.x = Math.PI * 0.5;
      copingRing.position.y = wallHeight;
      this.scene.add(copingRing);

      // 卓球台天板（面取りExtrudeGeometry + 平面UV投影）
      const tableW = 2.70;
      const tableL = 4.60;
      const tableShape = createRoundedRectShape(tableW, tableL, 0.06);
      const tableGeom = new THREE.ExtrudeGeometry(tableShape, {
        depth: 0.075, bevelEnabled: true, bevelThickness: 0.014, bevelSize: 0.014, bevelSegments: 4
      });
      tableGeom.rotateX(Math.PI * 0.5);
      tableGeom.computeBoundingBox();
      {
        const bb = tableGeom.boundingBox;
        const pos = tableGeom.attributes.position;
        const uv = new Float32Array(pos.count * 2);
        for (let i = 0; i < pos.count; i++) {
          const u = (pos.getX(i) - bb.min.x) / (bb.max.x - bb.min.x);
          const v = (pos.getZ(i) - bb.min.z) / (bb.max.z - bb.min.z);
          uv[i * 2] = u;
          uv[i * 2 + 1] = v;
        }
        tableGeom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      }
      const tableMesh = new THREE.Mesh(tableGeom, this.materials.tableTop);
      tableMesh.position.y = 0.76;
      tableMesh.castShadow = true;
      tableMesh.receiveShadow = true;
      this.scene.add(tableMesh);

      const apronShape = createRoundedRectShape(2.54, 4.42, 0.05);
      const apronHole = createRoundedRectShape(2.34, 4.22, 0.04);
      apronShape.holes.push(apronHole);
      const apronGeom = new THREE.ExtrudeGeometry(apronShape, {
        depth: 0.08, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 3
      });
      apronGeom.rotateX(Math.PI * 0.5);
      projectBoxLikeUVs(apronGeom, 2, 2);
      const apronMesh = new THREE.Mesh(apronGeom, this.materials.tableApronWood);
      apronMesh.position.y = 0.67;
      apronMesh.castShadow = true;
      this.scene.add(apronMesh);

      const legCoords = [
        [-1.02, -1.72], [1.02, -1.72],
        [-1.02, 1.72], [1.02, 1.72]
      ];
      for (let i = 0; i < legCoords.length; i++) {
        const lx = legCoords[i][0];
        const lz = legCoords[i][1];
        const legCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(lx * 0.92, 0.66, lz * 0.95),
          new THREE.Vector3(lx, 0.34, lz),
          new THREE.Vector3(lx, 0.02, lz)
        ]);
        const legMesh = new THREE.Mesh(new THREE.TubeGeometry(legCurve, 16, 0.042, 16, false), this.materials.steelFrame);
        legMesh.castShadow = true;
        legMesh.receiveShadow = true;
        this.scene.add(legMesh);

        const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.072, 0.032, 24), this.materials.rubberCobalt);
        foot.position.set(lx, 0.016, lz);
        foot.castShadow = true;
        this.scene.add(foot);

        this.addContactAO(lx, 0.003, lz, 0.24, 0.24, 1.0);
      }
      this.addContactAO(0, 0.002, 0, 1.75, 2.65, 1.0);

      // 立体ネット＆回転体ポスト
      const netCloth = new THREE.Mesh(new THREE.PlaneGeometry(2.92, 0.20, 20, 4), this.materials.netMesh);
      const netPos = netCloth.geometry.attributes.position;
      for (let i = 0; i < netPos.count; i++) {
        const nx = netPos.getX(i) / 1.46;
        const sag = (1 - nx * nx) * -0.008;
        netPos.setY(i, netPos.getY(i) + sag);
        netPos.setZ(i, Math.sin(nx * Math.PI) * 0.012);
      }
      netCloth.geometry.computeVertexNormals();
      netCloth.position.set(0, 0.865, 0);
      netCloth.castShadow = true;
      this.scene.add(netCloth);

      const cordCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-1.47, 0.968, 0),
        new THREE.Vector3(0, 0.960, 0.012),
        new THREE.Vector3(1.47, 0.968, 0)
      ]);
      const topCord = new THREE.Mesh(new THREE.TubeGeometry(cordCurve, 24, 0.012, 12, false), this.materials.pingPongBall);
      topCord.castShadow = true;
      this.scene.add(topCord);

      for (let side = -1; side <= 1; side += 2) {
        const postPts = [
          new THREE.Vector2(0.036, 0.0),
          new THREE.Vector2(0.036, 0.06),
          new THREE.Vector2(0.022, 0.08),
          new THREE.Vector2(0.020, 0.24),
          new THREE.Vector2(0.030, 0.26),
          new THREE.Vector2(0.0, 0.27)
        ];
        const post = new THREE.Mesh(new THREE.LatheGeometry(postPts, 24), this.materials.steelFrame);
        post.position.set(side * 1.47, 0.72, 0);
        post.castShadow = true;
        this.scene.add(post);
      }

      // サーブ待機ボールの下で脈動する真鍮リング（文字・記号ゼロの視覚誘導）
      this.serveCueRing = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.012, 14, 28), this.materials.socketGlowRing);
      this.serveCueRing.rotation.x = Math.PI * 0.5;
      this.serveCueRing.position.set(0.24, 0.768, 1.38);
      this.scene.add(this.serveCueRing);

      // 卓球台右脇の「3本先取 実物ピンポン玉トレー」
      this.playerTraySlots = [];
      this.opponentTraySlots = [];
      this.buildScoreBallTray(1.53, 1.05, true);
      this.buildScoreBallTray(1.53, -1.05, false);

      // コート左奥隅の「負けて小さくなった相手ラケット蓄積マット＆木製スタンド枠」
      const matShape = createRoundedRectShape(0.95, 2.95, 0.14);
      const matGeom = new THREE.ExtrudeGeometry(matShape, {
        depth: 0.022, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 3
      });
      matGeom.rotateX(Math.PI * 0.5);
      projectBoxLikeUVs(matGeom, 2, 4);
      const cornerMat = new THREE.Mesh(matGeom, this.materials.cornerMatFabric);
      cornerMat.position.set(-2.02, 0.024, -0.82);
      cornerMat.receiveShadow = true;
      cornerMat.castShadow = true;
      this.scene.add(cornerMat);
      this.addContactAO(-2.02, 0.003, -0.82, 0.65, 1.65, 1.0);

      const railCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-2.22, 0.04, -2.18),
        new THREE.Vector3(-2.22, 0.22, -2.12),
        new THREE.Vector3(-2.22, 0.22, 0.52),
        new THREE.Vector3(-2.22, 0.04, 0.58)
      ]);
      const rackRail = new THREE.Mesh(new THREE.TubeGeometry(railCurve, 32, 0.028, 14, false), this.materials.racketBladeWood);
      rackRail.castShadow = true;
      this.scene.add(rackRail);

      this.buildArenaInstancedProps();
    }

    buildScoreBallTray(x, centerZ, isPlayerSide) {
      const trayShape = createRoundedRectShape(0.24, 1.04, 0.08);
      const trayGeom = new THREE.ExtrudeGeometry(trayShape, {
        depth: 0.045, bevelEnabled: true, bevelThickness: 0.010, bevelSize: 0.010, bevelSegments: 3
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
        new THREE.Vector3(1.32, 0.71, centerZ),
        new THREE.Vector3(x, 0.71, centerZ)
      ]);
      const arm = new THREE.Mesh(new THREE.TubeGeometry(armCurve, 8, 0.018, 12, false), this.materials.steelFrame);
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

        this.addContactAO(x, 0.748, sz, 0.065, 0.065, 1.0);

        const slotVec = new THREE.Vector3(x, 0.805, sz);
        if (isPlayerSide) this.playerTraySlots.push(slotVec);
        else this.opponentTraySlots.push(slotVec);
      }
    }

    buildArenaInstancedProps() {
      const dummy = new THREE.Object3D();

      // (A) 周囲を取り囲む木製観客ベンチ座面＋スチール脚群 (InstancedMesh: 座面28基 + 脚56本)
      const benchShape = createRoundedRectShape(1.35, 0.36, 0.06);
      const benchGeom = new THREE.ExtrudeGeometry(benchShape, {
        depth: 0.048, bevelEnabled: true, bevelThickness: 0.010, bevelSize: 0.010, bevelSegments: 3
      });
      benchGeom.rotateX(Math.PI * 0.5);
      projectBoxLikeUVs(benchGeom, 1.5, 0.6);

      const benchCount = 28;
      const benchInst = new THREE.InstancedMesh(benchGeom, this.materials.racketBladeWood, benchCount);
      benchInst.castShadow = true;
      benchInst.receiveShadow = true;

      const benchLegGeom = new THREE.CylinderGeometry(0.032, 0.038, 1.0, 14);
      const benchLegInst = new THREE.InstancedMesh(benchLegGeom, this.materials.steelFrame, benchCount * 2);
      benchLegInst.castShadow = true;
      benchLegInst.receiveShadow = true;

      for (let i = 0; i < benchCount; i++) {
        const tier = i % 2;
        const idx = Math.floor(i / 2);
        const angle = -Math.PI * 0.82 + (idx / 13) * Math.PI * 1.64;
        const rad = 6.6 + tier * 0.92;
        const seatY = 0.38 + tier * 0.28;
        const cx = Math.sin(angle) * rad;
        const cz = -Math.cos(angle) * rad - 0.5;

        dummy.position.set(cx, seatY, cz);
        dummy.rotation.set(0, -angle, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        benchInst.setMatrixAt(i, dummy.matrix);

        // 各ベンチの左右接地脚
        const tangentX = Math.cos(angle) * 0.48;
        const tangentZ = Math.sin(angle) * 0.48;
        for (let side = -1; side <= 1; side += 2) {
          const legIdx = i * 2 + (side < 0 ? 0 : 1);
          dummy.position.set(cx + tangentX * side, (seatY - 0.04) * 0.5, cz + tangentZ * side);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, seatY - 0.04, 1);
          dummy.updateMatrix();
          benchLegInst.setMatrixAt(legIdx, dummy.matrix);
        }
      }
      benchInst.instanceMatrix.needsUpdate = true;
      benchLegInst.instanceMatrix.needsUpdate = true;
      this.scene.add(benchInst);
      this.scene.add(benchLegInst);

      // (B) コートフェンス支柱群 (InstancedMesh: 36本)
      const postGeom = new THREE.CylinderGeometry(0.036, 0.044, 0.64, 18);
      const postCount = 36;
      const postInst = new THREE.InstancedMesh(postGeom, this.materials.steelFrame, postCount);
      postInst.castShadow = true;
      postInst.receiveShadow = true;
      for (let i = 0; i < postCount; i++) {
        const angle = (i / postCount) * Math.PI * 2;
        const rx = 4.75;
        const rz = 5.65;
        dummy.position.set(Math.cos(angle) * rx, 0.32, Math.sin(angle) * rz - 0.25);
        dummy.rotation.set(0, -angle, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        postInst.setMatrixAt(i, dummy.matrix);
      }
      postInst.instanceMatrix.needsUpdate = true;
      this.scene.add(postInst);

      // (C) コート脇ボールカゴ内の大量予備ピンポン玉 (InstancedMesh: 48球)
      const basketPts = [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.22, 0.0),
        new THREE.Vector2(0.28, 0.34),
        new THREE.Vector2(0.26, 0.35),
        new THREE.Vector2(0.20, 0.03),
        new THREE.Vector2(0.0, 0.03)
      ];
      const basketGeom = new THREE.LatheGeometry(basketPts, 24);
      const basketPositions = [[2.35, -2.35], [-2.55, -2.65]];
      for (let b = 0; b < basketPositions.length; b++) {
        const bx = basketPositions[b][0];
        const bz = basketPositions[b][1];
        const basket = new THREE.Mesh(basketGeom, this.materials.steelFrame);
        basket.position.set(bx, 0.0, bz);
        basket.castShadow = true;
        this.scene.add(basket);
        this.addContactAO(bx, 0.003, bz, 0.32, 0.32, 1.0);
      }

      const ballGeom = new THREE.SphereGeometry(0.048, 20, 16);
      const ballInstCount = 48;
      const ballInst = new THREE.InstancedMesh(ballGeom, this.materials.pingPongBall, ballInstCount);
      ballInst.castShadow = true;
      for (let i = 0; i < ballInstCount; i++) {
        const bIdx = i % 2;
        const localIdx = Math.floor(i / 2);
        const layer = Math.floor(localIdx / 8);
        const ringIdx = localIdx % 8;
        const ang = ringIdx * 0.78 + layer * 0.4;
        const r = (ringIdx === 0 ? 0.0 : 0.11 + (ringIdx % 2) * 0.06);
        dummy.position.set(
          basketPositions[bIdx][0] + Math.cos(ang) * r,
          0.07 + layer * 0.082,
          basketPositions[bIdx][1] + Math.sin(ang) * r
        );
        dummy.rotation.set(ang, layer, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        ballInst.setMatrixAt(i, dummy.matrix);
      }
      ballInst.instanceMatrix.needsUpdate = true;
      this.scene.add(ballInst);

      // (D) フロア境界の真鍮インレイ鋲 (InstancedMesh: 36個)
      const studGeom = new THREE.CylinderGeometry(0.042, 0.050, 0.012, 18);
      const studInst = new THREE.InstancedMesh(studGeom, this.materials.brassMetal, postCount);
      for (let i = 0; i < postCount; i++) {
        const angle = (i / postCount) * Math.PI * 2;
        dummy.position.set(Math.cos(angle) * 4.75, 0.006, Math.sin(angle) * 5.65 - 0.25);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        studInst.setMatrixAt(i, dummy.matrix);
      }
      studInst.instanceMatrix.needsUpdate = true;
      this.scene.add(studInst);
    }

    // -----------------------------------------------------------------------
    // 自分のラケット（永久蓄積①）と相手ラケット（敗北時に部品が抜けて縮小し隅へ蓄積②）
    // -----------------------------------------------------------------------
    buildPlayerRacket() {
      this.playerRacketGroup = new THREE.Group();
      this.playerBaseMesh = buildBaseRacketMesh(
        THREE,
        this.materials,
        this.materials.rubberCrimson,
        this.materials.rubberCobalt
      );
      this.playerRacketGroup.add(this.playerBaseMesh);
      this.playerRacketGroup.position.copy(this.playerRacketPos);
      this.scene.add(this.playerRacketGroup);

      this.playerRacketShadow = this.addContactAO(-0.28, 0.764, 2.10, 0.28, 0.16, 1.0);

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

    spawnOpponentForMatch(matchIdx) {
      if (this.opponentRacketMesh) {
        this.scene.remove(this.opponentRacketMesh);
        this.opponentRacketMesh = null;
      }

      this.opponentLoadout = Parts.buildOpponentLoadout(matchIdx);
      const stageRubbers = [
        this.materials.rubberCobalt,
        this.materials.rubberEmerald,
        this.materials.rubberTangerine
      ];
      const stageMat = stageRubbers[(this.opponentLoadout.stage - 1) % stageRubbers.length];
      const oppGroup = new THREE.Group();
      // カメラ側を向く打球面にもステージ色ラバーを貼り、どの段階の相手か一目で伝わるようにする
      const base = buildBaseRacketMesh(THREE, this.materials, stageMat, stageMat);
      oppGroup.add(base);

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

      this.opponentPos.set(0, 1.04, -2.18);
      oppGroup.position.copy(this.opponentPos);
      oppGroup.rotation.y = Math.PI;
      this.scene.add(oppGroup);
      this.opponentRacketMesh = oppGroup;
    }

    archiveDefeatedOpponentToCorner() {
      if (!this.opponentRacketMesh || !this.opponentLoadout) return;

      const strippedInfo = Parts.stripOpponentPart(this.opponentLoadout);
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
        archivedMesh.userData.targetCornerPos = new THREE.Vector3(targetX, 0.28, targetZ);
        archivedMesh.userData.targetScale = strippedInfo.shrunkScale;
        archivedMesh.userData.targetRot = new THREE.Euler(-0.48, Math.PI * 0.36, 0.18);
        archivedMesh.userData.lerpProgress = 0;

        this.addContactAO(targetX, 0.036, targetZ, 0.22, 0.16, 1.0);
        this.defeatedCornerRackets.push(archivedMesh);
      } else {
        this.scene.remove(this.opponentRacketMesh);
        this.opponentRacketMesh = null;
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

      const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.070, 20), this.materials.contactAO);
      shadow.rotation.x = -Math.PI * 0.5;
      shadow.position.set(x, 0.764, z);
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
    // 核の計算：入力変数と合成パラメータ表に基づく打球判定＆連鎖状態伝播
    // （「打てば必ず相手コートへ返る」保証 ＋ 3種以上の排他的到達状態分岐）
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

      // 2. 外周に装着されたパーツ部位への直撃判定（側面・外翼パーツで捉えた場合に特性発火）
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
        : new THREE.Vector3(0, 1.1, -2.0);
      this.archiveDefeatedOpponentToCorner();

      this.floatingPrizePart = buildPartMesh(THREE, this.materials, prizePartId);
      this.floatingPrizePart.position.copy(oppWorldPos);
      this.floatingPrizePart.scale.set(1.22, 1.22, 1.22);
      this.floatingPrizePart.userData.restPos = new THREE.Vector3(0, 1.56, 2.18);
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

      // 【手法指定】データ表から自分のラケットへパラメータを永久合成！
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
    // ポインタ入力処理（タップとドラッグのみ）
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
        this.camera.fov = 44;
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
    // 毎フレーム更新：物理軌道・相手AI・カメラ遠近追従・パーツ可動演出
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
          const py = Math.max(0.054, b.bouncePos.y + b.postBounceVel.y * postT - 0.5 * 9.2 * postT * postT);
          b.mesh.position.set(px, py, pz);
        }

        const onTable = Math.abs(b.mesh.position.x) <= 1.34 && Math.abs(b.mesh.position.z) <= 2.28;
        const groundY = onTable ? 0.764 : 0.004;
        b.shadow.position.set(b.mesh.position.x, groundY, b.mesh.position.z);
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
      this.opponentRacketMesh.position.set(
        this.opponentPos.x,
        1.02 + Math.sin(elapsedSec * 3.1) * 0.025,
        -2.18 + swingForward
      );
      this.opponentRacketMesh.rotation.z = -diff * 0.35;
      this.opponentRacketMesh.rotation.x = -0.14 - swingForward * 1.4;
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

        // 【3D必須仕様】操作によって透視投影カメラ位置と注視点がリアルタイム追従し、実際の遠近パースが変化する
        const depthOffset = (this.playerRacketPos.z - 2.22);
        this.cameraDesiredPos.set(
          this.playerRacketPos.x * 0.42,
          3.05 + depthOffset * 0.36,
          5.25 + depthOffset * 0.78
        );
        this.cameraDesiredTarget.set(
          this.playerRacketPos.x * 0.15,
          0.86,
          -0.35 + depthOffset * 0.25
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
          const sc = 1.0 + (dr.userData.targetScale - 1.0) * ease;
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
            structuralChange: '単一ボール（1球）が相手コート中央安全圏へ返球され、相手ラケットAIが追従捕球して打ち返しラリー継続（連続ドラッグスイング操作が継続有効）'
          },
          {
            input: case3Input,
            condition: 'Math.abs(ballX - racketX) <= captureHalfWidth && (Math.abs(dragVelX) >= 0.35 || swingSpeed >= 1.75 || hitOuterPart || Math.abs(ballX - racketX) >= 0.19)',
            stateId: res3.stateId,
            structuralChange: 'パーツ連鎖発火により実体ボールが3球へ分裂＋横カーブ＋ターボバネ伸縮加速して相手守備を突破、自分側トレーに玉追加＆3球到達で相手パーツ分離浮上・相手縮小隅蓄積・PHASE_PART_GRAFT（ソケット合体操作）へ遷移'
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
