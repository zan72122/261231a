/**
 * main.js
 * 「あみだに せんを かきたす」3D本編モジュール
 * - Three.js 透視投影カメラ＋ユーザー操作連動の動的カメラ遠近変化
 * - amidaGraph.js によるリアルタイム全員経路・到達先グラフ探索再計算
 * - textures.js による8種プロシージャルテクスチャ＋36種マップ付きマテリアル
 * - 3段階＋継続ウェーブ（1:短いあみだ → 2:トゲ玉が流れるあみだ → 3:景品がたくさんのあみだ）
 * - 2種類の物理的蓄積（①あみだ織物架台への描き足し線の蓄積、②コレクション飾り棚への実物景品・ガラクタ蓄積）
 * - 2系統の状態伝播連鎖（①描き足し線→トゲ玉進路変更→ハズレ台座粉砕＆共鳴灯点灯、②トゲ玉同士の弾き合い速度スワップ）
 * - 完全非言語（文字・数字・記号・看板ゼロ）、操作はタップとドラッグのみ
 */
(function () {
  'use strict';

  var AmidaGraph = window.AmidaGraph;
  var AmidaTextures = window.AmidaTextures;

  // =========================================================================
  // ステージ定義（核の指示文の3段階・物量をそのまま反映）
  // =========================================================================
  var STAGE_CONFIGS = [
    // 第1段階：短いあみだ（縦線3本・短距離・トゲ玉0個・横線1〜2本でハズレ回避→景品到達）
    {
      stageNumber: 1,
      numCols: 3,
      boardLength: 12.0,
      railSpacing: 2.15,
      heroStart: { col: 1, z: 0.6, speed: 2.15 },
      initialRungs: [
        { id: 's1_r0', colA: 1, colB: 0, z: 4.0 },
        { id: 's1_r1', colA: 2, colB: 1, z: 6.0 },
        { id: 's1_r2', colA: 0, colB: 1, z: 8.2 }
      ],
      spikes: [],
      goals: [
        { col: 0, category: 'prize', tier: 'standard', kind: 'fruit' },
        { col: 1, category: 'junk', tier: 'none', kind: 'tinCan' },
        { col: 2, category: 'prize', tier: 'grand', kind: 'crown' }
      ]
    },
    // 第2段階：トゲ玉が流れるあみだ（縦線4本・中距離・コミカルな丸いトゲ玉2個）
    {
      stageNumber: 2,
      numCols: 4,
      boardLength: 18.0,
      railSpacing: 1.95,
      heroStart: { col: 1, z: 0.6, speed: 2.1 },
      initialRungs: [
        { id: 's2_r3', colA: 3, colB: 2, z: 2.0 },
        { id: 's2_r0', colA: 1, colB: 2, z: 3.8 },
        { id: 's2_r1', colA: 0, colB: 1, z: 9.2 },
        { id: 's2_r2', colA: 0, colB: 1, z: 14.6 }
      ],
      spikes: [
        { col: 2, z: 8.0, speed: 1.02 },
        { col: 3, z: 0.4, speed: 1.25 }
      ],
      goals: [
        { col: 0, category: 'junk', tier: 'none', kind: 'pebble' },
        { col: 1, category: 'prize', tier: 'standard', kind: 'toy' },
        { col: 2, category: 'junk', tier: 'none', kind: 'paperBall' },
        { col: 3, category: 'prize', tier: 'grand', kind: 'gem' }
      ]
    },
    // 第3段階：景品がたくさんのあみだ（縦線6本・長距離・複数のトゲ玉4個・多彩な景品とハズレ）
    {
      stageNumber: 3,
      numCols: 6,
      boardLength: 24.0,
      railSpacing: 1.56,
      heroStart: { col: 2, z: 0.6, speed: 2.05 },
      initialRungs: [
        { id: 's3_r0', colA: 2, colB: 3, z: 3.8 },
        { id: 's3_r1', colA: 0, colB: 1, z: 5.5 },
        { id: 's3_r2', colA: 3, colB: 4, z: 7.6 },
        { id: 's3_r3', colA: 1, colB: 2, z: 10.4 },
        { id: 's3_r4', colA: 4, colB: 5, z: 13.0 },
        { id: 's3_r5', colA: 2, colB: 3, z: 16.2 },
        { id: 's3_r6', colA: 0, colB: 1, z: 19.0 },
        { id: 's3_r7', colA: 3, colB: 4, z: 20.8 }
      ],
      spikes: [
        { col: 3, z: 5.0, speed: 0.96 },
        { col: 1, z: 6.4, speed: 1.08 },
        { col: 4, z: 9.2, speed: 0.94 },
        { col: 2, z: 12.0, speed: 0.9 }
      ],
      goals: [
        { col: 0, category: 'prize', tier: 'standard', kind: 'fruit' },
        { col: 1, category: 'junk', tier: 'none', kind: 'tinCan' },
        { col: 2, category: 'prize', tier: 'grand', kind: 'crown' },
        { col: 3, category: 'junk', tier: 'none', kind: 'pebble' },
        { col: 4, category: 'prize', tier: 'standard', kind: 'toy' },
        { col: 5, category: 'prize', tier: 'grand', kind: 'gem' }
      ]
    }
  ];

  // 第3段階クリア後の継続ウェーブ生成（縦線6本・景品たくさんの盤面バリエーション）
  function createEndlessStageConfig(waveNumber) {
    var seed = waveNumber * 131 + 17;
    function rnd(n) {
      var x = Math.sin(seed++ * 12.9898) * 43758.5453;
      return (x - Math.floor(x)) * (n || 1);
    }
    var numCols = 6;
    var boardLength = 24.0;
    var rungs = [];
    for (var i = 0; i < 8; i++) {
      var z = 3.2 + i * 2.35 + (rnd(0.5) - 0.25);
      var c = Math.min(numCols - 2, Math.floor(rnd(numCols - 1)));
      rungs.push({
        id: 'sw' + waveNumber + '_r' + i,
        colA: c,
        colB: c + 1,
        z: Number(z.toFixed(2))
      });
    }
    var prizePool = [
      { category: 'prize', tier: 'grand', kind: 'crown' },
      { category: 'junk', tier: 'none', kind: 'tinCan' },
      { category: 'prize', tier: 'standard', kind: 'fruit' },
      { category: 'junk', tier: 'none', kind: 'pebble' },
      { category: 'prize', tier: 'grand', kind: 'gem' },
      { category: 'prize', tier: 'standard', kind: 'toy' }
    ];
    var shift = waveNumber % numCols;
    var goals = [];
    for (var g = 0; g < numCols; g++) {
      var item = prizePool[(g + shift) % numCols];
      goals.push({
        col: g,
        category: item.category,
        tier: item.tier,
        kind: item.kind
      });
    }
    var startCol = (2 + waveNumber) % numCols;
    var spikes = [
      { col: (startCol + 1) % numCols, z: 4.8, speed: 0.94 },
      { col: (startCol + 3) % numCols, z: 6.6, speed: 1.06 },
      { col: (startCol + 4) % numCols, z: 9.4, speed: 0.92 },
      { col: (startCol + 2) % numCols, z: 12.6, speed: 0.9 }
    ];
    return {
      stageNumber: waveNumber,
      numCols: numCols,
      boardLength: boardLength,
      railSpacing: 1.56,
      heroStart: { col: startCol, z: 0.6, speed: 2.08 },
      initialRungs: rungs,
      spikes: spikes,
      goals: goals
    };
  }

  // =========================================================================
  // Web Audio 合成サウンド（外部音源なし・文字なし3Dベルでミュート切替可能）
  // =========================================================================
  var SoundEngine = (function () {
    var ctx = null;
    var muted = false;

    function ensure() {
      if (muted) return null;
      if (!ctx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (AC) {
          try {
            ctx = new AC();
          } catch (e) {
            ctx = null;
          }
        }
      }
      if (ctx && ctx.state === 'suspended') {
        ctx.resume().catch(function () {});
      }
      return ctx;
    }

    function playTone(freq, endFreq, dur, type, gainVal, delaySec) {
      var ac = ensure();
      if (!ac) return;
      var t0 = ac.currentTime + (delaySec || 0);
      var osc = ac.createOscillator();
      var g = ac.createGain();
      osc.type = type || 'triangle';
      osc.frequency.setValueAtTime(Math.max(40, freq), t0);
      if (endFreq && endFreq !== freq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t0 + dur);
      }
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(gainVal || 0.14, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(ac.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
    }

    return {
      unlock: function () {
        ensure();
      },
      toggleMute: function () {
        muted = !muted;
        if (!muted) {
          playTone(660, 880, 0.18, 'sine', 0.14, 0);
        }
        return muted;
      },
      isMuted: function () {
        return muted;
      },
      playWoodBridge: function (span) {
        var base = 392 + Math.min(4, span) * 74;
        playTone(base, base * 1.18, 0.13, 'triangle', 0.16, 0);
        if (span >= 2) {
          playTone(base * 1.25, base * 1.5, 0.18, 'sine', 0.13, 0.06);
          playTone(base * 1.5, base * 2.0, 0.22, 'sine', 0.11, 0.12);
        }
      },
      playTurnTick: function (isHero) {
        playTone(isHero ? 587 : 330, isHero ? 659 : 294, 0.08, 'sine', isHero ? 0.09 : 0.05, 0);
      },
      playBoing: function () {
        playTone(190, 460, 0.22, 'sine', 0.18, 0);
        playTone(460, 150, 0.26, 'triangle', 0.14, 0.14);
      },
      playJunkSmash: function () {
        playTone(260, 520, 0.14, 'triangle', 0.15, 0);
        playTone(784, 1046, 0.22, 'sine', 0.13, 0.08);
      },
      playJunkStall: function () {
        playTone(240, 165, 0.28, 'sawtooth', 0.08, 0);
        playTone(185, 130, 0.34, 'triangle', 0.11, 0.18);
      },
      playPrizeWin: function (isGrand) {
        var notes = isGrand ? [523.25, 659.25, 783.99, 1046.5, 1318.5] : [523.25, 659.25, 783.99];
        for (var i = 0; i < notes.length; i++) {
          playTone(notes[i], notes[i] * 1.01, 0.32, 'sine', 0.14, i * 0.075);
        }
      }
    };
  })();

  // =========================================================================
  // 滑らかな立体ジオメトリビルダー（素の直方体・低分割球を主役に使わない）
  // =========================================================================
  var GeoBuilders = (function () {
    function createRoundedRectShape(w, h, r) {
      var shape = new THREE.Shape();
      var hw = w * 0.5;
      var hh = h * 0.5;
      var rad = Math.min(r, hw * 0.48, hh * 0.48);
      shape.moveTo(-hw + rad, -hh);
      shape.lineTo(hw - rad, -hh);
      shape.quadraticCurveTo(hw, -hh, hw, -hh + rad);
      shape.lineTo(hw, hh - rad);
      shape.quadraticCurveTo(hw, hh, hw - rad, hh);
      shape.lineTo(-hw + rad, hh);
      shape.quadraticCurveTo(-hw, hh, -hw, hh - rad);
      shape.lineTo(-hw, -hh + rad);
      shape.quadraticCurveTo(-hw, -hh, -hw + rad, -hh);
      return shape;
    }

    function createChamferedBeam(w, h, length, bevel) {
      var b = bevel || Math.min(w, h) * 0.16;
      var shape = createRoundedRectShape(Math.max(0.04, w - b * 1.5), Math.max(0.04, h - b * 1.5), b);
      var geo = new THREE.ExtrudeGeometry(shape, {
        depth: Math.max(0.04, length - b * 2),
        bevelEnabled: true,
        bevelSegments: 4,
        steps: 1,
        bevelSize: b,
        bevelThickness: b
      });
      geo.center();
      return geo;
    }

    // U字溝付きの縦線木工レール断面を押し出し生成
    function createGroovedRailGeo(length) {
      var shape = new THREE.Shape();
      shape.moveTo(-0.22, -0.11);
      shape.lineTo(0.22, -0.11);
      shape.quadraticCurveTo(0.26, -0.11, 0.26, -0.06);
      shape.lineTo(0.26, 0.09);
      shape.quadraticCurveTo(0.26, 0.14, 0.2, 0.14);
      shape.lineTo(0.14, 0.14);
      shape.quadraticCurveTo(0.11, 0.02, 0.0, 0.02);
      shape.quadraticCurveTo(-0.11, 0.02, -0.14, 0.14);
      shape.lineTo(-0.2, 0.14);
      shape.quadraticCurveTo(-0.26, 0.14, -0.26, 0.09);
      shape.lineTo(-0.26, -0.06);
      shape.quadraticCurveTo(-0.26, -0.11, -0.22, -0.11);

      var geo = new THREE.ExtrudeGeometry(shape, {
        depth: length,
        bevelEnabled: true,
        bevelSegments: 3,
        steps: 1,
        bevelSize: 0.022,
        bevelThickness: 0.022
      });
      geo.translate(0, 0, 0);
      return geo;
    }

    // 回転体（LatheGeometry）による木製ピン／擬宝珠
    function createTurnedPostGeo(radius, height) {
      var pts = [];
      var segs = 14;
      for (var i = 0; i <= segs; i++) {
        var t = i / segs;
        var y = t * height;
        var profile =
          radius *
          (0.75 +
            0.25 * Math.sin(t * Math.PI * 2.5) +
            (t > 0.78 ? Math.sin(((t - 0.78) / 0.22) * Math.PI) * 0.35 : 0));
        if (i === segs) profile = 0.001;
        pts.push(new THREE.Vector2(Math.max(0.002, profile), y));
      }
      return new THREE.LatheGeometry(pts, 24);
    }

    // 接触影（Contact AO）ディスクメッシュ
    function createContactAO(MATS, radiusX, radiusZ, opacityScale) {
      var geo = new THREE.PlaneGeometry(radiusX * 2, (radiusZ || radiusX) * 2);
      var mesh = new THREE.Mesh(geo, MATS.contactAoShadowMat);
      mesh.rotation.x = -Math.PI * 0.5;
      mesh.position.y = 0.012;
      mesh.renderOrder = 1;
      if (opacityScale) {
        mesh.scale.setScalar(opacityScale);
      }
      return mesh;
    }

    // 主人公（からくり姫だるま玉）メッシュ構築
    function createHeroCharacter(MATS) {
      var root = new THREE.Group();

      var ao = createContactAO(MATS, 0.54, 0.54);
      root.add(ao);

      var bodyGroup = new THREE.Group();
      root.add(bodyGroup);

      // 回転体（36分割）によるぷっくりした姫だるまシルエット
      var pts = [];
      for (var i = 0; i <= 24; i++) {
        var t = i / 24;
        var ang = t * Math.PI;
        var r = Math.sin(ang) * (0.39 - 0.06 * Math.sin(t * Math.PI * 2));
        var y = (1 - Math.cos(ang)) * 0.41;
        pts.push(new THREE.Vector2(Math.max(0.002, r), y));
      }
      var bodyGeo = new THREE.LatheGeometry(pts, 36);
      var bodyMesh = new THREE.Mesh(bodyGeo, MATS.heroBodyLacquerMat);
      bodyMesh.castShadow = true;
      bodyMesh.receiveShadow = true;
      bodyGroup.add(bodyMesh);

      // 顔の白磁ドーム（28×22高分割球）
      var faceGeo = new THREE.SphereGeometry(0.24, 28, 22);
      var faceMesh = new THREE.Mesh(faceGeo, MATS.heroFaceIvoryMat);
      faceMesh.scale.set(0.95, 0.82, 0.65);
      faceMesh.position.set(0, 0.49, 0.19);
      faceMesh.castShadow = true;
      bodyGroup.add(faceMesh);

      // つぶらな黒目＋にっこり弧の口
      var eyeGeo = new THREE.SphereGeometry(0.044, 20, 16);
      var leftEye = new THREE.Mesh(eyeGeo, MATS.eyePupilObsidianMat);
      leftEye.position.set(-0.085, 0.51, 0.33);
      var rightEye = new THREE.Mesh(eyeGeo, MATS.eyePupilObsidianMat);
      rightEye.position.set(0.085, 0.51, 0.33);
      bodyGroup.add(leftEye, rightEye);

      var smileGeo = new THREE.TorusGeometry(0.046, 0.013, 12, 22, Math.PI * 0.82);
      var smileMesh = new THREE.Mesh(smileGeo, MATS.heroBodyLacquerMat);
      smileMesh.position.set(0, 0.46, 0.332);
      smileMesh.rotation.z = Math.PI * 1.09;
      bodyGroup.add(smileMesh);

      // 頭上の黄金ミニ王冠
      var crownPts = [
        new THREE.Vector2(0.01, 0),
        new THREE.Vector2(0.16, 0),
        new THREE.Vector2(0.19, 0.12),
        new THREE.Vector2(0.14, 0.14),
        new THREE.Vector2(0.01, 0.08)
      ];
      var crownGeo = new THREE.LatheGeometry(crownPts, 24);
      var crownMesh = new THREE.Mesh(crownGeo, MATS.brassGoldMetalMat);
      crownMesh.position.set(0, 0.78, 0);
      crownMesh.castShadow = true;
      bodyGroup.add(crownMesh);

      var crownGem = new THREE.Mesh(new THREE.SphereGeometry(0.048, 20, 16), MATS.rubyGemMat);
      crownGem.position.set(0, 0.88, 0.14);
      bodyGroup.add(crownGem);

      var goldCollar = new THREE.Mesh(
        new THREE.TorusGeometry(0.31, 0.028, 14, 32),
        MATS.brassGoldMetalMat
      );
      goldCollar.rotation.x = Math.PI * 0.5;
      goldCollar.position.y = 0.31;
      bodyGroup.add(goldCollar);

      return { root: root, bodyGroup: bodyGroup, ao: ao };
    }

    // コミカルでぷにっと丸いトゲ玉メッシュ（痛々しさゼロ・丸い突起＋キョロ目）
    function createComicalSpikeBall(MATS) {
      var root = new THREE.Group();
      var ao = createContactAO(MATS, 0.56, 0.56);
      root.add(ao);

      var spinGroup = new THREE.Group();
      spinGroup.position.y = 0.42;
      root.add(spinGroup);

      var coreGeo = new THREE.SphereGeometry(0.36, 36, 28);
      var coreMesh = new THREE.Mesh(coreGeo, MATS.spikeBodyPlumMat);
      coreMesh.castShadow = true;
      coreMesh.receiveShadow = true;
      spinGroup.add(coreMesh);

      // ぷにっと丸い先端のコミカル突起（回転体 20分割）
      var nubPts = [];
      for (var i = 0; i <= 12; i++) {
        var t = i / 12;
        var r = 0.105 * Math.cos(t * Math.PI * 0.48) * (1 + 0.18 * Math.sin(t * Math.PI));
        if (i === 12) r = 0.002;
        nubPts.push(new THREE.Vector2(Math.max(0.002, r), t * 0.17));
      }
      var nubGeo = new THREE.LatheGeometry(nubPts, 20);

      var goldenAngle = Math.PI * (3 - Math.sqrt(5));
      var nubCount = 14;
      for (var k = 0; k < nubCount; k++) {
        var ny = 1 - (k / (nubCount - 1)) * 1.75;
        var radiusAtY = Math.sqrt(Math.max(0, 1 - ny * ny));
        var theta = goldenAngle * k;
        var dir = new THREE.Vector3(
          Math.cos(theta) * radiusAtY,
          ny,
          Math.sin(theta) * radiusAtY
        ).normalize();
        // 正面の目の位置は空ける
        if (dir.z > 0.62 && Math.abs(dir.y) < 0.48) continue;

        var nub = new THREE.Mesh(nubGeo, MATS.spikeNubCreamMat);
        nub.position.copy(dir).multiplyScalar(0.33);
        nub.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        nub.castShadow = true;
        spinGroup.add(nub);
      }

      // 表情用の非回転アイグループ（進行方向をキョロキョロ見る大きな目玉）
      var eyeGroup = new THREE.Group();
      eyeGroup.position.y = 0.44;
      root.add(eyeGroup);

      var scleraGeo = new THREE.SphereGeometry(0.105, 24, 18);
      var pupilGeo = new THREE.SphereGeometry(0.056, 18, 14);

      var leftSclera = new THREE.Mesh(scleraGeo, MATS.heroFaceIvoryMat);
      leftSclera.position.set(-0.12, 0.05, 0.3);
      var rightSclera = new THREE.Mesh(scleraGeo, MATS.heroFaceIvoryMat);
      rightSclera.position.set(0.12, 0.05, 0.3);

      var leftPupil = new THREE.Mesh(pupilGeo, MATS.eyePupilObsidianMat);
      leftPupil.position.set(-0.115, 0.05, 0.38);
      var rightPupil = new THREE.Mesh(pupilGeo, MATS.eyePupilObsidianMat);
      rightPupil.position.set(0.115, 0.05, 0.38);

      eyeGroup.add(leftSclera, rightSclera, leftPupil, rightPupil);

      return {
        root: root,
        spinGroup: spinGroup,
        eyeGroup: eyeGroup,
        ao: ao,
        leftPupil: leftPupil,
        rightPupil: rightPupil
      };
    }

    // 景品4種＆コミカルなガラクタ3種の立体造形生成
    function createGoalItemMesh(MATS, kind) {
      var group = new THREE.Group();

      if (kind === 'crown') {
        var basePts = [
          new THREE.Vector2(0.01, 0),
          new THREE.Vector2(0.34, 0),
          new THREE.Vector2(0.38, 0.14),
          new THREE.Vector2(0.43, 0.34),
          new THREE.Vector2(0.35, 0.36),
          new THREE.Vector2(0.28, 0.16),
          new THREE.Vector2(0.01, 0.14)
        ];
        var crownBody = new THREE.Mesh(new THREE.LatheGeometry(basePts, 32), MATS.brassGoldMetalMat);
        crownBody.castShadow = true;
        group.add(crownBody);

        var velvet = new THREE.Mesh(
          new THREE.SphereGeometry(0.27, 24, 18),
          MATS.heroBodyLacquerMat
        );
        velvet.scale.set(1, 0.72, 1);
        velvet.position.y = 0.2;
        group.add(velvet);

        for (var i = 0; i < 6; i++) {
          var a = (i / 6) * Math.PI * 2;
          var orb = new THREE.Mesh(
            new THREE.SphereGeometry(0.062, 18, 14),
            i % 2 === 0 ? MATS.rubyGemMat : MATS.emeraldJadeMat
          );
          orb.position.set(Math.cos(a) * 0.39, 0.39, Math.sin(a) * 0.39);
          group.add(orb);
        }
        var topJewel = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 1), MATS.rubyGemMat);
        topJewel.position.y = 0.46;
        group.add(topJewel);
      } else if (kind === 'gem') {
        // 真鍮の台杯＋ブリリアントカット大宝石
        var cupPts = [
          new THREE.Vector2(0.01, 0),
          new THREE.Vector2(0.24, 0),
          new THREE.Vector2(0.12, 0.08),
          new THREE.Vector2(0.11, 0.2),
          new THREE.Vector2(0.28, 0.28),
          new THREE.Vector2(0.01, 0.24)
        ];
        var cup = new THREE.Mesh(new THREE.LatheGeometry(cupPts, 28), MATS.brassGoldMetalMat);
        cup.castShadow = true;
        group.add(cup);

        var gemPts = [
          new THREE.Vector2(0.005, 0.18),
          new THREE.Vector2(0.34, 0.44),
          new THREE.Vector2(0.24, 0.6),
          new THREE.Vector2(0.005, 0.62)
        ];
        var gemMesh = new THREE.Mesh(new THREE.LatheGeometry(gemPts, 10), MATS.rubyGemMat);
        gemMesh.castShadow = true;
        group.add(gemMesh);
      } else if (kind === 'fruit') {
        // 艶やかな完熟リンゴ（くぼみ付き回転体＋茎＋葉）
        var applePts = [];
        for (var j = 0; j <= 20; j++) {
          var t = j / 20;
          var th = t * Math.PI;
          var r = Math.sin(th) * (0.34 + 0.07 * Math.sin(t * Math.PI * 1.8));
          var y = (1 - Math.cos(th)) * 0.28 - 0.04 * Math.pow(Math.sin(t * Math.PI), 4);
          applePts.push(new THREE.Vector2(Math.max(0.004, r), Math.max(0, y)));
        }
        var apple = new THREE.Mesh(new THREE.LatheGeometry(applePts, 32), MATS.fruitCrimsonMat);
        apple.castShadow = true;
        group.add(apple);

        var stemCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 0.48, 0),
          new THREE.Vector3(0.03, 0.58, 0.02),
          new THREE.Vector3(0.09, 0.64, 0.04)
        ]);
        var stem = new THREE.Mesh(
          new THREE.TubeGeometry(stemCurve, 12, 0.024, 10, false),
          MATS.fixedRungTimberMat
        );
        group.add(stem);

        var leafShape = new THREE.Shape();
        leafShape.moveTo(0, 0);
        leafShape.quadraticCurveTo(0.12, 0.1, 0.24, 0.02);
        leafShape.quadraticCurveTo(0.12, -0.07, 0, 0);
        var leafGeo = new THREE.ExtrudeGeometry(leafShape, {
          depth: 0.018,
          bevelEnabled: true,
          bevelSegments: 2,
          bevelSize: 0.01,
          bevelThickness: 0.01
        });
        var leaf = new THREE.Mesh(leafGeo, MATS.emeraldJadeMat);
        leaf.position.set(0.02, 0.54, 0);
        leaf.rotation.set(0.5, 0.3, 0.25);
        group.add(leaf);
      } else if (kind === 'toy') {
        // 伝統木製独楽（コマ）おもちゃ
        var komaPts = [
          new THREE.Vector2(0.005, 0),
          new THREE.Vector2(0.04, 0.08),
          new THREE.Vector2(0.35, 0.28),
          new THREE.Vector2(0.36, 0.38),
          new THREE.Vector2(0.18, 0.46),
          new THREE.Vector2(0.055, 0.48),
          new THREE.Vector2(0.055, 0.64),
          new THREE.Vector2(0.005, 0.66)
        ];
        var koma = new THREE.Mesh(new THREE.LatheGeometry(komaPts, 32), MATS.toyTopWoodMat);
        koma.castShadow = true;
        group.add(koma);

        var belt = new THREE.Mesh(
          new THREE.TorusGeometry(0.355, 0.028, 14, 32),
          MATS.brassGoldMetalMat
        );
        belt.rotation.x = Math.PI * 0.5;
        belt.position.y = 0.33;
        group.add(belt);
      } else if (kind === 'tinCan') {
        // コミカルにへこんだ空き缶（ハズレ）
        var canPts = [];
        for (var c = 0; c <= 18; c++) {
          var tc = c / 18;
          var rib = Math.sin(tc * Math.PI * 10) * 0.014;
          var rCan = 0.23 + rib;
          if (c === 0) rCan = 0.01;
          canPts.push(new THREE.Vector2(rCan, tc * 0.46));
        }
        var canGeo = new THREE.LatheGeometry(canPts, 28);
        var posAttr = canGeo.attributes.position;
        for (var vi = 0; vi < posAttr.count; vi++) {
          var vx = posAttr.getX(vi);
          var vy = posAttr.getY(vi);
          var vz = posAttr.getZ(vi);
          var dent = Math.exp(-Math.pow((vy - 0.24) * 7.5, 2)) * (vx > 0 ? -0.085 : 0.03);
          posAttr.setX(vi, vx + dent);
          posAttr.setZ(vi, vz * (1 + dent * 0.4));
        }
        canGeo.computeVertexNormals();
        var canMesh = new THREE.Mesh(canGeo, MATS.junkTinMetalMat);
        canMesh.rotation.z = 0.18;
        canMesh.castShadow = true;
        group.add(canMesh);

        var openLid = new THREE.Mesh(
          new THREE.CylinderGeometry(0.21, 0.21, 0.018, 24),
          MATS.junkTinMetalMat
        );
        openLid.position.set(-0.08, 0.53, 0);
        openLid.rotation.z = 0.72;
        group.add(openLid);
      } else if (kind === 'pebble') {
        // ごつごつ丸い河原の石ころ（ハズレ）
        var rockGeo = new THREE.SphereGeometry(0.28, 28, 22);
        var rp = rockGeo.attributes.position;
        for (var ri = 0; ri < rp.count; ri++) {
          var rx = rp.getX(ri);
          var ry = rp.getY(ri);
          var rz = rp.getZ(ri);
          var lump =
            1 +
            0.14 * Math.sin(rx * 7.2 + ry * 5.1) +
            0.1 * Math.cos(rz * 8.4 - rx * 4.3);
          rp.setXYZ(ri, rx * lump * 1.12, (ry * 0.72 + 0.2) * lump, rz * lump * 0.94);
        }
        rockGeo.computeVertexNormals();
        var rockMesh = new THREE.Mesh(rockGeo, MATS.junkPebbleStoneMat);
        rockMesh.castShadow = true;
        group.add(rockMesh);
      } else {
        // くしゃくしゃの和紙くず玉（ハズレ）
        var paperGeo = new THREE.IcosahedronGeometry(0.28, 3);
        var pp = paperGeo.attributes.position;
        for (var pi = 0; pi < pp.count; pi++) {
          var px = pp.getX(pi);
          var py = pp.getY(pi);
          var pz = pp.getZ(pi);
          var crease =
            0.84 +
            0.22 * Math.abs(Math.sin(px * 11.0 + pz * 9.0)) +
            0.1 * Math.cos(py * 13.0);
          pp.setXYZ(pi, px * crease, py * crease + 0.26, pz * crease);
        }
        paperGeo.computeVertexNormals();
        var paperMesh = new THREE.Mesh(paperGeo, MATS.junkWashiPaperMat);
        paperMesh.castShadow = true;
        group.add(paperMesh);
      }

      return group;
    }

    // 横線（短横木 span===1 または 立体太鼓橋 span>=2）メッシュ構築
    function createBridgeMeshGroup(MATS, xA, xB, z, span, archHeight, kind) {
      var group = new THREE.Group();
      var minX = Math.min(xA, xB);
      var maxX = Math.max(xA, xB);
      var midX = (xA + xB) * 0.5;
      var width = Math.max(0.4, maxX - minX);

      var mat =
        kind === 'preview'
          ? MATS.previewBridgeMat
          : kind === 'fixed'
            ? MATS.fixedRungTimberMat
            : span >= 2
              ? MATS.playerArchBridgeMat
              : MATS.playerShortRungMat;

      if (span <= 1) {
        // 1区間の面取り横木＋両端の回転体ピン＋接触影
        var beamGeo = createChamferedBeam(width, 0.16, 0.24, 0.032);
        var beam = new THREE.Mesh(beamGeo, mat);
        beam.position.set(midX, 0.13, z);
        beam.castShadow = kind !== 'preview';
        beam.receiveShadow = true;
        group.add(beam);

        var postGeo = createTurnedPostGeo(0.085, 0.26);
        var postL = new THREE.Mesh(postGeo, kind === 'fixed' ? MATS.fixedRungTimberMat : MATS.brassGoldMetalMat);
        postL.position.set(minX, 0.04, z);
        var postR = new THREE.Mesh(postGeo, kind === 'fixed' ? MATS.fixedRungTimberMat : MATS.brassGoldMetalMat);
        postR.position.set(maxX, 0.04, z);
        group.add(postL, postR);

        if (kind !== 'preview') {
          var ao = createContactAO(MATS, width * 0.52, 0.24);
          ao.position.set(midX, 0.015, z);
          group.add(ao);
        }
      } else {
        // 複数の縦線をまたぐ真の3D立体太鼓橋（途中の縦線とトゲ玉の上空を飛び越える！）
        var ptsFront = [];
        var ptsBack = [];
        var steps = 20;
        for (var i = 0; i <= steps; i++) {
          var t = i / steps;
          var x = minX + width * t;
          var y = 0.12 + Math.sin(Math.PI * t) * archHeight;
          ptsFront.push(new THREE.Vector3(x, y + 0.13, z + 0.15));
          ptsBack.push(new THREE.Vector3(x, y + 0.13, z - 0.15));
        }
        var curveF = new THREE.CatmullRomCurve3(ptsFront);
        var curveB = new THREE.CatmullRomCurve3(ptsBack);

        var railF = new THREE.Mesh(new THREE.TubeGeometry(curveF, 28, 0.045, 12, false), mat);
        var railB = new THREE.Mesh(new THREE.TubeGeometry(curveB, 28, 0.045, 12, false), mat);
        railF.castShadow = kind !== 'preview';
        railB.castShadow = kind !== 'preview';
        group.add(railF, railB);

        // アーチに沿う曲面踏み板ステップ
        var slatGeo = createChamferedBeam(0.24, 0.07, 0.34, 0.016);
        var slatCount = Math.max(8, span * 6);
        for (var s = 0; s <= slatCount; s++) {
          var ts = s / slatCount;
          var sx = minX + width * ts;
          var sy = 0.11 + Math.sin(Math.PI * ts) * archHeight;
          var slope = (Math.PI * archHeight * Math.cos(Math.PI * ts)) / width;
          var slat = new THREE.Mesh(slatGeo, mat);
          slat.position.set(sx, sy, z);
          slat.rotation.z = Math.atan(slope);
          slat.castShadow = kind !== 'preview';
          slat.receiveShadow = true;
          group.add(slat);
        }

        // 橋脚の擬宝珠柱と接触影
        var pierGeo = createTurnedPostGeo(0.11, 0.36);
        var pierMat = kind === 'preview' ? mat : MATS.brassGoldMetalMat;
        var pierL = new THREE.Mesh(pierGeo, pierMat);
        pierL.position.set(minX, 0.03, z);
        var pierR = new THREE.Mesh(pierGeo, pierMat);
        pierR.position.set(maxX, 0.03, z);
        var apexFinial = new THREE.Mesh(
          createTurnedPostGeo(0.075, 0.22),
          pierMat
        );
        apexFinial.position.set(midX, 0.14 + archHeight, z + 0.15);
        var apexFinialB = apexFinial.clone();
        apexFinialB.position.z = z - 0.15;
        group.add(pierL, pierR, apexFinial, apexFinialB);

        if (kind !== 'preview') {
          var aoL = createContactAO(MATS, 0.34, 0.34);
          aoL.position.set(minX, 0.015, z);
          var aoR = createContactAO(MATS, 0.34, 0.34);
          aoR.position.set(maxX, 0.015, z);
          group.add(aoL, aoR);
        }
      }

      return group;
    }

    return {
      createChamferedBeam: createChamferedBeam,
      createGroovedRailGeo: createGroovedRailGeo,
      createTurnedPostGeo: createTurnedPostGeo,
      createContactAO: createContactAO,
      createHeroCharacter: createHeroCharacter,
      createComicalSpikeBall: createComicalSpikeBall,
      createGoalItemMesh: createGoalItemMesh,
      createBridgeMeshGroup: createBridgeMeshGroup
    };
  })();

  // =========================================================================
  // ゲームメイン状態・3Dシーン構築
  // =========================================================================
  function initGame() {
    var container = document.getElementById('canvas-container');
    if (!container) return;

    var renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if ('outputEncoding' in renderer && 'sRGBEncoding' in THREE) {
      renderer.outputEncoding = THREE.sRGBEncoding;
    }
    if ('ACESFilmicToneMapping' in THREE) {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.04;
    }
    container.appendChild(renderer.domElement);

    var scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0xb87e5c, 0.0135);

    var camera = new THREE.PerspectiveCamera(
      44,
      (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight),
      0.1,
      190
    );

    var texBundle = AmidaTextures.createMaterialLibrary(THREE);
    var MATS = texBundle.mats;
    var waterTexSet = texBundle.waterTextures;

    // -----------------------------------------------------------------------
    // 照明（白飛ばしを防ぎつつ立体的な陰影・素材反射差を作る）
    // -----------------------------------------------------------------------
    var hemiLight = new THREE.HemisphereLight(0xbad4f5, 0x4c3724, 0.62);
    scene.add(hemiLight);

    var sunLight = new THREE.DirectionalLight(0xffdfad, 1.18);
    sunLight.position.set(14, 22, -8);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 68;
    sunLight.shadow.camera.left = -16;
    sunLight.shadow.camera.right = 16;
    sunLight.shadow.camera.top = 24;
    sunLight.shadow.camera.bottom = -16;
    sunLight.shadow.bias = -0.0005;
    scene.add(sunLight);
    scene.add(sunLight.target);

    var warmShelfLight = new THREE.PointLight(0xffb45c, 0.65, 22);
    warmShelfLight.position.set(7.5, 4.2, 10);
    scene.add(warmShelfLight);

    var loomAccentLight = new THREE.PointLight(0xff9f68, 0.55, 22);
    loomAccentLight.position.set(-7.5, 4.2, 10);
    scene.add(loomAccentLight);

    // -----------------------------------------------------------------------
    // 空グラデーションドーム・庭園地面・流れる水路・InstancedMesh 群
    // -----------------------------------------------------------------------
    var skyDome = new THREE.Mesh(new THREE.SphereGeometry(145, 32, 20), MATS.skyGradientDomeMat);
    scene.add(skyDome);

    // 苔芝と石畳の庭園大地（水路部分を掘り下げ）
    var groundLeft = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(44, 1.2, 86, 0.14),
      MATS.groundGrassCobbleMat
    );
    groundLeft.position.set(-27.8, -0.82, 14);
    groundLeft.receiveShadow = true;
    scene.add(groundLeft);

    var groundRight = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(44, 1.2, 86, 0.14),
      MATS.groundGrassCobbleMat
    );
    groundRight.position.set(27.8, -0.82, 14);
    groundRight.receiveShadow = true;
    scene.add(groundRight);

    var canalBed = new THREE.Mesh(new THREE.PlaneGeometry(14, 92), MATS.canalStoneWallMat);
    canalBed.rotation.x = -Math.PI * 0.5;
    canalBed.position.set(0, -1.35, 14);
    canalBed.receiveShadow = true;
    scene.add(canalBed);

    var canalWaterMesh = new THREE.Mesh(new THREE.PlaneGeometry(12.2, 92, 24, 64), MATS.canalWaterMat);
    canalWaterMesh.rotation.x = -Math.PI * 0.5;
    canalWaterMesh.position.set(0, -0.76, 14);
    canalWaterMesh.receiveShadow = true;
    scene.add(canalWaterMesh);

    // 遠景の丘陵シルエット（フォグと溶け合う立体地形）
    for (var hi = 0; hi < 7; hi++) {
      var hillGeo = new THREE.SphereGeometry(12 + (hi % 3) * 5, 24, 16);
      var hill = new THREE.Mesh(hillGeo, MATS.groundGrassCobbleMat);
      var hAng = -Math.PI * 0.15 + (hi / 6) * Math.PI * 1.3;
      hill.position.set(Math.cos(hAng) * 54, -4.5, 18 + Math.sin(hAng) * 44);
      hill.scale.set(1.5, 0.65, 1.2);
      scene.add(hill);
    }

    // InstancedMesh 1: 水路両岸の護岸縁石（104個）
    var borderStoneGeo = GeoBuilders.createChamferedBeam(0.75, 0.62, 0.92, 0.09);
    var cobbleBorderInstanced = new THREE.InstancedMesh(borderStoneGeo, MATS.canalStoneWallMat, 104);
    cobbleBorderInstanced.castShadow = true;
    cobbleBorderInstanced.receiveShadow = true;
    var dummy = new THREE.Object3D();
    for (var bi = 0; bi < 104; bi++) {
      var side = bi < 52 ? -1 : 1;
      var slot = bi % 52;
      dummy.position.set(side * 5.85 + Math.sin(slot * 1.7) * 0.06, -0.46, -14 + slot * 1.1);
      dummy.rotation.set(0, Math.sin(bi * 2.3) * 0.07, 0);
      dummy.scale.set(1, 0.92 + (bi % 3) * 0.08, 1);
      dummy.updateMatrix();
      cobbleBorderInstanced.setMatrixAt(bi, dummy.matrix);
    }
    cobbleBorderInstanced.instanceMatrix.needsUpdate = true;
    scene.add(cobbleBorderInstanced);

    // InstancedMesh 2: 庭園の木々（幹32本＋葉冠64個＋接地AO影32枚）
    var trunkGeo = GeoBuilders.createTurnedPostGeo(0.24, 1.85);
    var crownFoliageGeo = new THREE.SphereGeometry(0.95, 20, 16);
    var treeAoGeo = new THREE.PlaneGeometry(2.4, 2.4);
    var treeTrunksInst = new THREE.InstancedMesh(trunkGeo, MATS.treeTrunkBarkMat, 32);
    var treeCrownsInst = new THREE.InstancedMesh(crownFoliageGeo, MATS.treeFoliageMossMat, 64);
    var treeAoInst = new THREE.InstancedMesh(treeAoGeo, MATS.contactAoShadowMat, 32);
    treeTrunksInst.castShadow = true;
    treeCrownsInst.castShadow = true;
    treeCrownsInst.receiveShadow = true;

    for (var ti = 0; ti < 32; ti++) {
      var tSide = ti % 2 === 0 ? -1 : 1;
      var rowT = Math.floor(ti / 2);
      var tx = tSide * (11.2 + (rowT % 3) * 3.4 + Math.sin(ti * 3.1) * 0.9);
      var tz = -8 + rowT * 3.2;
      var tScale = 0.85 + (ti % 4) * 0.16;

      dummy.position.set(tx, -0.22, tz);
      dummy.rotation.set(0, ti * 0.8, 0);
      dummy.scale.set(tScale, tScale, tScale);
      dummy.updateMatrix();
      treeTrunksInst.setMatrixAt(ti, dummy.matrix);

      dummy.position.set(tx, -0.2, tz);
      dummy.rotation.set(-Math.PI * 0.5, 0, 0);
      dummy.scale.set(tScale, tScale, 1);
      dummy.updateMatrix();
      treeAoInst.setMatrixAt(ti, dummy.matrix);

      for (var layer = 0; layer < 2; layer++) {
        dummy.position.set(
          tx + (layer === 1 ? 0.18 * tSide : 0),
          (1.45 + layer * 0.72) * tScale - 0.2,
          tz
        );
        dummy.rotation.set(0, ti, 0);
        var cs = tScale * (layer === 0 ? 1.15 : 0.82);
        dummy.scale.set(cs * 1.1, cs * 0.78, cs * 1.1);
        dummy.updateMatrix();
        treeCrownsInst.setMatrixAt(ti * 2 + layer, dummy.matrix);
      }
    }
    treeTrunksInst.instanceMatrix.needsUpdate = true;
    treeCrownsInst.instanceMatrix.needsUpdate = true;
    treeAoInst.instanceMatrix.needsUpdate = true;
    scene.add(treeTrunksInst, treeCrownsInst, treeAoInst);

    // InstancedMesh 3: 水路を流れる花びら・祝祭パーティクル（64枚）
    var petalShape = new THREE.Shape();
    petalShape.moveTo(0, 0);
    petalShape.quadraticCurveTo(0.11, 0.09, 0.2, 0);
    petalShape.quadraticCurveTo(0.11, -0.09, 0, 0);
    var petalGeo = new THREE.ShapeGeometry(petalShape);
    var floatingPetalsInst = new THREE.InstancedMesh(petalGeo, MATS.petalBlossomMat, 64);
    var petalStates = [];
    for (var pi = 0; pi < 64; pi++) {
      petalStates.push({
        x: (Math.random() - 0.5) * 10.6,
        z: -10 + Math.random() * 52,
        y: -0.73,
        rot: Math.random() * Math.PI * 2,
        speed: 1.4 + Math.random() * 0.9,
        celebrateT: 0
      });
    }
    floatingPetalsInst.frustumCulled = false;
    scene.add(floatingPetalsInst);

    // -----------------------------------------------------------------------
    // 蓄積1（左側）：「あみだ織物架台（Tapestry Loom）」— 描き足した横線が消えず層状に蓄積
    // -----------------------------------------------------------------------
    var loomGroup = new THREE.Group();
    loomGroup.position.set(-7.55, -0.2, 9.5);
    loomGroup.rotation.y = -0.28;
    scene.add(loomGroup);

    var loomBase = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(1.2, 0.28, 6.4, 0.05),
      MATS.boardDeckWalnutMat
    );
    loomBase.position.y = 0.14;
    loomBase.castShadow = true;
    loomBase.receiveShadow = true;
    loomGroup.add(loomBase);
    loomGroup.add(GeoBuilders.createContactAO(MATS, 0.85, 3.35));

    var loomPillarL = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(0.28, 4.8, 0.28, 0.045),
      MATS.boardDeckWalnutMat
    );
    loomPillarL.position.set(0, 2.5, -2.85);
    loomPillarL.castShadow = true;
    var loomPillarR = loomPillarL.clone();
    loomPillarR.position.z = 2.85;
    var loomTopBar = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(0.36, 0.3, 6.2, 0.05),
      MATS.boardDeckWalnutMat
    );
    loomTopBar.position.set(0, 4.92, 0);
    loomTopBar.castShadow = true;
    loomGroup.add(loomPillarL, loomPillarR, loomTopBar);

    var loomBackdrop = new THREE.Mesh(
      new THREE.PlaneGeometry(5.3, 4.35),
      MATS.tapestryClothIndigoMat
    );
    loomBackdrop.rotation.y = Math.PI * 0.5;
    loomBackdrop.position.set(-0.08, 2.55, 0);
    loomBackdrop.receiveShadow = true;
    loomGroup.add(loomBackdrop);

    // 織物架台の縦糸レール6本
    for (var lw = 0; lw < 6; lw++) {
      var lz = -2.25 + lw * 0.9;
      var warpRod = new THREE.Mesh(
        new THREE.CylinderGeometry(0.028, 0.028, 4.35, 12),
        MATS.verticalRailHinokiMat
      );
      warpRod.position.set(0.05, 2.55, lz);
      loomGroup.add(warpRod);
    }

    // 連鎖達成時に灯る共鳴金珠（上梁に並ぶ宝珠）
    var loomResonanceOrbs = [];
    for (var ro = 0; ro < 6; ro++) {
      var rOrb = new THREE.Mesh(
        new THREE.SphereGeometry(0.12, 20, 16),
        MATS.lanternOffPaperMat
      );
      rOrb.position.set(0.12, 5.16, -2.1 + ro * 0.84);
      loomGroup.add(rOrb);
      loomResonanceOrbs.push(rOrb);
    }
    var accumulatedLinesGroup = new THREE.Group();
    loomGroup.add(accumulatedLinesGroup);

    // -----------------------------------------------------------------------
    // 蓄積2（右側）：「実物コレクション飾り棚＆脇ガラクタ籠」— 到達した景品と結果が実物蓄積
    // -----------------------------------------------------------------------
    var shelfGroup = new THREE.Group();
    shelfGroup.position.set(7.55, -0.2, 9.5);
    shelfGroup.rotation.y = 0.28;
    scene.add(shelfGroup);

    var shelfBack = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(0.22, 4.6, 6.2, 0.04),
      MATS.boardDeckWalnutMat
    );
    shelfBack.position.set(0.45, 2.35, 0);
    shelfBack.castShadow = true;
    shelfBack.receiveShadow = true;
    shelfGroup.add(shelfBack);

    var shelfAo = GeoBuilders.createContactAO(MATS, 0.95, 3.4);
    shelfGroup.add(shelfAo);

    var shelfTierHeights = [0.28, 1.58, 2.88, 4.12];
    for (var st = 0; st < shelfTierHeights.length; st++) {
      var plank = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(1.18, 0.16, 6.2, 0.035),
        MATS.boardDeckWalnutMat
      );
      plank.position.set(0, shelfTierHeights[st], 0);
      plank.castShadow = true;
      plank.receiveShadow = true;
      shelfGroup.add(plank);

      var runner = new THREE.Mesh(
        new THREE.PlaneGeometry(0.86, 5.8),
        st === 3 ? MATS.cushionCoralClothMat : MATS.tapestryClothIndigoMat
      );
      runner.rotation.x = -Math.PI * 0.5;
      runner.position.set(-0.04, shelfTierHeights[st] + 0.085, 0);
      shelfGroup.add(runner);
    }

    // 飾り棚の足元に置くガラクタ木箱（ハズレ到達時に実物ガラクタがちょこんと貯まる）
    var junkCrateGroup = new THREE.Group();
    junkCrateGroup.position.set(-0.55, 0.05, -3.75);
    shelfGroup.add(junkCrateGroup);
    var crateRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.68, 0.09, 14, 24),
      MATS.fixedRungTimberMat
    );
    crateRim.rotation.x = Math.PI * 0.5;
    crateRim.position.y = 0.36;
    var crateBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.68, 0.54, 0.38, 24),
      MATS.boardDeckWalnutMat
    );
    crateBase.position.y = 0.19;
    crateBase.castShadow = true;
    junkCrateGroup.add(crateBase, crateRim, GeoBuilders.createContactAO(MATS, 0.78, 0.78));

    var accumulatedPrizesGroup = new THREE.Group();
    shelfGroup.add(accumulatedPrizesGroup);
    var accumulatedJunkGroup = new THREE.Group();
    junkCrateGroup.add(accumulatedJunkGroup);

    // InstancedMesh 4: 真鍮飾り鋲（飾り棚・織物架台に打ち込まれた80個の真鍮ピン）
    var brassStudGeo = new THREE.SphereGeometry(0.052, 14, 12);
    var brassPegsInstanced = new THREE.InstancedMesh(brassStudGeo, MATS.brassGoldMetalMat, 80);
    shelfGroup.updateMatrixWorld(true);
    loomGroup.updateMatrixWorld(true);
    var studIdx = 0;
    var tmpWorldPos = new THREE.Vector3();
    for (var si = 0; si < 40; si++) {
      var sz = -2.75 + (si % 10) * 0.61;
      var sy = shelfTierHeights[Math.floor(si / 10)];
      tmpWorldPos.set(-0.59, sy, sz).applyMatrix4(shelfGroup.matrixWorld);
      dummy.position.copy(tmpWorldPos);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      brassPegsInstanced.setMatrixAt(studIdx++, dummy.matrix);
    }
    for (var li = 0; li < 40; li++) {
      var lzz = -2.65 + (li % 20) * 0.28;
      var lyy = li < 20 ? 0.16 : 4.92;
      tmpWorldPos.set(0.19, lyy, lzz).applyMatrix4(loomGroup.matrixWorld);
      dummy.position.copy(tmpWorldPos);
      dummy.updateMatrix();
      brassPegsInstanced.setMatrixAt(studIdx++, dummy.matrix);
    }
    brassPegsInstanced.instanceMatrix.needsUpdate = true;
    scene.add(brassPegsInstanced);

    // -----------------------------------------------------------------------
    // 段階灯籠3基（文字や数字を使わず1段・2段・3段の進行を示し、タップで段階移動も可能）
    // ＆ 右手前の3D音響ベル（タップでミュート切替）
    // -----------------------------------------------------------------------
    var stageLanterns = [];
    for (var sl = 0; sl < 3; sl++) {
      var lGrp = new THREE.Group();
      lGrp.position.set(-5.15, -0.18, 1.2 + sl * 2.1);
      var postH = 0.72 + sl * 0.28;
      var lPost = new THREE.Mesh(
        GeoBuilders.createTurnedPostGeo(0.18, postH),
        MATS.pedestalStoneMat
      );
      lPost.castShadow = true;
      var firebox = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(0.38, 0.42, 0.38, 0.05),
        sl === 0 ? MATS.lanternGlowAmberMat : MATS.lanternOffPaperMat
      );
      firebox.position.y = postH + 0.2;
      firebox.castShadow = true;
      var roofPts = [
        new THREE.Vector2(0.01, 0.22),
        new THREE.Vector2(0.34, 0.04),
        new THREE.Vector2(0.38, 0),
        new THREE.Vector2(0.01, 0)
      ];
      var roof = new THREE.Mesh(new THREE.LatheGeometry(roofPts, 6), MATS.pedestalStoneMat);
      roof.position.y = postH + 0.42;
      roof.castShadow = true;
      lGrp.add(lPost, firebox, roof, GeoBuilders.createContactAO(MATS, 0.38, 0.38));
      lGrp.userData = { interactiveKind: 'stageLantern', stageIdx: sl };
      firebox.userData = lGrp.userData;
      roof.userData = lGrp.userData;
      lPost.userData = lGrp.userData;
      scene.add(lGrp);
      stageLanterns.push({ group: lGrp, firebox: firebox, unlocked: sl === 0 });
    }

    // 祝祭灯籠（特等ジャックポット達成時に黄金点灯）
    var festivalLanterns = [];
    for (var fl = 0; fl < 4; fl++) {
      var fSide = fl < 2 ? -1 : 1;
      var fGrp = new THREE.Group();
      fGrp.position.set(fSide * 5.2, -0.18, 12.0 + (fl % 2) * 5.5);
      var fPost = new THREE.Mesh(GeoBuilders.createTurnedPostGeo(0.2, 1.15), MATS.pedestalStoneMat);
      var fBox = new THREE.Mesh(
        new THREE.SphereGeometry(0.25, 20, 16),
        MATS.lanternOffPaperMat
      );
      fBox.position.y = 1.32;
      fGrp.add(fPost, fBox, GeoBuilders.createContactAO(MATS, 0.42, 0.42));
      scene.add(fGrp);
      festivalLanterns.push(fBox);
    }

    // 右手前の3D真鍮シンギングベル（文字・記号ゼロのサウンドON/OFFオブジェクト）
    var soundBellGroup = new THREE.Group();
    soundBellGroup.position.set(5.15, -0.15, 0.9);
    var bellStand = new THREE.Mesh(
      GeoBuilders.createTurnedPostGeo(0.22, 0.95),
      MATS.boardDeckWalnutMat
    );
    var bellPts = [
      new THREE.Vector2(0.24, 0),
      new THREE.Vector2(0.2, 0.14),
      new THREE.Vector2(0.14, 0.28),
      new THREE.Vector2(0.02, 0.34)
    ];
    var bellDome = new THREE.Mesh(new THREE.LatheGeometry(bellPts, 24), MATS.brassGoldMetalMat);
    bellDome.position.y = 0.88;
    bellDome.castShadow = true;
    var bellHalo = new THREE.Mesh(
      new THREE.TorusGeometry(0.32, 0.024, 12, 28),
      MATS.pedestalGlowHeroMat
    );
    bellHalo.rotation.x = Math.PI * 0.5;
    bellHalo.position.y = 0.92;
    soundBellGroup.add(bellStand, bellDome, bellHalo, GeoBuilders.createContactAO(MATS, 0.4, 0.4));
    bellDome.userData = { interactiveKind: 'soundBell' };
    bellStand.userData = { interactiveKind: 'soundBell' };
    bellHalo.userData = { interactiveKind: 'soundBell' };
    scene.add(soundBellGroup);

    // -----------------------------------------------------------------------
    // 盤面コンテナと対話3Dコントロール（再挑戦バネ太鼓／次へ進む翡翠ベル／脇クッション皿）
    // -----------------------------------------------------------------------
    var boardGroup = new THREE.Group();
    scene.add(boardGroup);

    var dynamicRungsGroup = new THREE.Group();
    boardGroup.add(dynamicRungsGroup);

    var routeRibbonGroup = new THREE.Group();
    boardGroup.add(routeRibbonGroup);

    var previewGroup = new THREE.Group();
    boardGroup.add(previewGroup);

    // 脇のクッション受け皿（トゲ玉衝突時にコミカルに弾き出されて着地する皿）
    var sideCushionTray = new THREE.Group();
    sideCushionTray.position.set(-4.6, 0.08, 6.0);
    var cushionRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.76, 0.14, 16, 28),
      MATS.boardDeckWalnutMat
    );
    cushionRim.rotation.x = Math.PI * 0.5;
    cushionRim.position.y = 0.16;
    var cushionPad = new THREE.Mesh(
      new THREE.SphereGeometry(0.72, 24, 18),
      MATS.cushionCoralClothMat
    );
    cushionPad.scale.set(1, 0.28, 1);
    cushionPad.position.y = 0.14;
    cushionPad.receiveShadow = true;
    sideCushionTray.add(cushionRim, cushionPad, GeoBuilders.createContactAO(MATS, 0.9, 0.9));
    boardGroup.add(sideCushionTray);

    // 目標不成立時にせり上がる「3D赤珊瑚バネ太鼓（再挑戦トリガー・文字なし）」
    var retryDrumGroup = new THREE.Group();
    retryDrumGroup.visible = false;
    var springCoilPts = [];
    for (var sc = 0; sc <= 36; sc++) {
      var stt = sc / 36;
      springCoilPts.push(
        new THREE.Vector3(
          Math.cos(stt * Math.PI * 6) * 0.28,
          stt * 0.36,
          Math.sin(stt * Math.PI * 6) * 0.28
        )
      );
    }
    var springMesh = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(springCoilPts), 36, 0.038, 10, false),
      MATS.brassGoldMetalMat
    );
    var drumBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.58, 0.5, 0.32, 32),
      MATS.boardDeckWalnutMat
    );
    drumBody.position.y = 0.5;
    drumBody.castShadow = true;
    var drumSkin = new THREE.Mesh(
      new THREE.SphereGeometry(0.55, 28, 18),
      MATS.cushionCoralClothMat
    );
    drumSkin.scale.set(1, 0.24, 1);
    drumSkin.position.y = 0.64;
    var drumRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.57, 0.04, 12, 28),
      MATS.brassGoldMetalMat
    );
    drumRing.rotation.x = Math.PI * 0.5;
    drumRing.position.y = 0.63;
    retryDrumGroup.add(
      springMesh,
      drumBody,
      drumSkin,
      drumRing,
      GeoBuilders.createContactAO(MATS, 0.72, 0.72)
    );
    drumBody.userData = { interactiveKind: 'retryDrum' };
    drumSkin.userData = { interactiveKind: 'retryDrum' };
    drumRing.userData = { interactiveKind: 'retryDrum' };
    scene.add(retryDrumGroup);

    // 目標成立時にせり上がる「3D翡翠ロータス踏み石ベル（次段階進行トリガー・文字なし）」
    var nextBellGroup = new THREE.Group();
    nextBellGroup.visible = false;
    var lotusBase = new THREE.Mesh(
      GeoBuilders.createTurnedPostGeo(0.62, 0.34),
      MATS.pedestalStoneMat
    );
    var jadeButton = new THREE.Mesh(
      new THREE.SphereGeometry(0.48, 28, 20),
      MATS.emeraldJadeMat
    );
    jadeButton.scale.set(1, 0.52, 1);
    jadeButton.position.y = 0.38;
    jadeButton.castShadow = true;
    var goldCrownRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.56, 0.045, 14, 32),
      MATS.brassGoldMetalMat
    );
    goldCrownRing.rotation.x = Math.PI * 0.5;
    goldCrownRing.position.y = 0.36;
    nextBellGroup.add(
      lotusBase,
      jadeButton,
      goldCrownRing,
      GeoBuilders.createContactAO(MATS, 0.78, 0.78)
    );
    lotusBase.userData = { interactiveKind: 'nextBell' };
    jadeButton.userData = { interactiveKind: 'nextBell' };
    goldCrownRing.userData = { interactiveKind: 'nextBell' };
    scene.add(nextBellGroup);

    // パーティクルプール（木片・星華エフェクト）
    var burstParticles = [];
    var burstGeo = new THREE.OctahedronGeometry(0.09, 1);
    for (var bp = 0; bp < 28; bp++) {
      var bMesh = new THREE.Mesh(
        burstGeo,
        bp % 2 === 0 ? MATS.brassGoldMetalMat : MATS.petalBlossomMat
      );
      bMesh.visible = false;
      scene.add(bMesh);
      burstParticles.push({
        mesh: bMesh,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0
      });
    }

    function spawnBurst(x, y, z, count) {
      var spawned = 0;
      for (var i = 0; i < burstParticles.length && spawned < count; i++) {
        var p = burstParticles[i];
        if (p.life <= 0) {
          p.life = 0.85 + Math.random() * 0.35;
          p.mesh.visible = true;
          p.mesh.position.set(x, y, z);
          var ang = (spawned / count) * Math.PI * 2 + Math.random() * 0.3;
          var spd = 1.6 + Math.random() * 2.2;
          p.vx = Math.cos(ang) * spd;
          p.vy = 2.4 + Math.random() * 2.0;
          p.vz = Math.sin(ang) * spd;
          spawned++;
        }
      }
    }

    // -----------------------------------------------------------------------
    // ゲーム状態変数
    // -----------------------------------------------------------------------
    var state = {
      stageIndex: 0, // 0=第1段階, 1=第2段階, 2=第3段階, 3+=継続ウェーブ
      maxUnlockedStage: 0,
      config: null,
      phase: 'READY_GATE', // READY_GATE | FLOWING | STATE_JUNK_STALL | STATE_SPIKE_BONK_OUT | STATE_PRIZE_SHORT_CLEAR | STATE_ARCH_CROWN_JACKPOT
      canDrawBridge: true,
      canAdvanceStage: false,
      rungs: [],
      rungCounter: 0,
      graphCalc: null,
      hero: null,
      spikes: [],
      goalPedestals: [],
      startGateBar: null,
      invitePulseBeam: null,
      // 蓄積データ（ステージを跨いで永続蓄積）
      accumulatedLineCount: 0,
      accumulatedPrizes: [],
      accumulatedJunkCount: 0,
      resonanceCount: 0,
      flyingTransfers: [],
      // ユーザー操作連動の透視投影カメラ状態
      camOrbitYaw: 0.0,
      camOrbitPitch: 0.44,
      camZoomOffset: 0.0,
      camDragLeanX: 0.0,
      camDragLeanY: 0.0,
      camDragLeanZ: 0.0,
      camFocusZ: 4.0,
      camLookX: 0.0,
      clockTime: 0
    };

    function colToWorldX(col) {
      var cfg = state.config;
      return (col - (cfg.numCols - 1) * 0.5) * cfg.railSpacing;
    }

    function worldXToNearestCol(wx) {
      var cfg = state.config;
      var raw = wx / cfg.railSpacing + (cfg.numCols - 1) * 0.5;
      return Math.max(0, Math.min(cfg.numCols - 1, Math.round(raw)));
    }

    // -----------------------------------------------------------------------
    // 蓄積1：描き足した横線を「あみだ織物架台」へ物理メッシュとして編み込み蓄積
    // -----------------------------------------------------------------------
    function recordLineOnTapestryLoom(colA, colB, numCols, span) {
      var idx = state.accumulatedLineCount;
      state.accumulatedLineCount++;

      var normA = numCols <= 1 ? 0 : (colA / (numCols - 1)) * 5;
      var normB = numCols <= 1 ? 5 : (colB / (numCols - 1)) * 5;
      var zA = -2.25 + normA * 0.9;
      var zB = -2.25 + normB * 0.9;
      var midZ = (zA + zB) * 0.5;
      var lenZ = Math.max(0.42, Math.abs(zB - zA));
      var layerRow = idx % 22;
      var layerDepth = Math.floor(idx / 22);
      var yPos = 0.45 + layerRow * 0.195;
      var xOffset = 0.09 + (layerDepth % 3) * 0.08;

      if (span >= 2) {
        var pts = [];
        for (var i = 0; i <= 12; i++) {
          var t = i / 12;
          pts.push(
            new THREE.Vector3(
              xOffset + Math.sin(Math.PI * t) * 0.34,
              yPos + Math.sin(Math.PI * t) * 0.12,
              Math.min(zA, zB) + lenZ * t
            )
          );
        }
        var archTube = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.042, 10, false),
          MATS.playerArchBridgeMat
        );
        archTube.castShadow = true;
        accumulatedLinesGroup.add(archTube);
      } else {
        var bar = new THREE.Mesh(
          GeoBuilders.createChamferedBeam(0.085, 0.085, lenZ, 0.016),
          MATS.playerShortRungMat
        );
        bar.position.set(xOffset, yPos, midZ);
        bar.castShadow = true;
        accumulatedLinesGroup.add(bar);
      }
    }

    // -----------------------------------------------------------------------
    // 蓄積2：手に入れた景品（またはガラクタ）を実物として飾り棚／木箱へ物理移送＆蓄積
    // -----------------------------------------------------------------------
    function accumulateGoalObjectToShelf(kind, category, tier, startWorldPos) {
      var mesh = GeoBuilders.createGoalItemMesh(MATS, kind);
      mesh.userData = { interactiveKind: 'shelfPrize', tier: tier, bounceT: 0 };

      var targetLocal = new THREE.Vector3();
      var destParent = null;

      if (category === 'prize') {
        var pIdx = state.accumulatedPrizes.length;
        var shelfRow = tier === 'grand' ? 3 : pIdx % 3;
        var slotInRow =
          tier === 'grand'
            ? state.accumulatedPrizes.filter(function (p) {
                return p.tier === 'grand';
              }).length
            : Math.floor(pIdx / 3);
        var zSlot = -2.35 + (slotInRow % 6) * 0.94;
        var xJitter = Math.floor(slotInRow / 6) * -0.24;
        targetLocal.set(-0.08 + xJitter, shelfTierHeights[shelfRow] + 0.09, zSlot);
        destParent = accumulatedPrizesGroup;
        state.accumulatedPrizes.push({ mesh: mesh, tier: tier, kind: kind });
      } else {
        var jIdx = state.accumulatedJunkCount;
        state.accumulatedJunkCount++;
        var ang = jIdx * 2.15;
        var rad = Math.min(0.4, 0.14 + (jIdx % 4) * 0.08);
        targetLocal.set(Math.cos(ang) * rad, 0.36 + Math.floor(jIdx / 5) * 0.22, Math.sin(ang) * rad);
        destParent = accumulatedJunkGroup;
      }

      destParent.updateMatrixWorld(true);
      var startLocal = destParent.worldToLocal(startWorldPos.clone());
      mesh.position.copy(startLocal);
      destParent.add(mesh);

      state.flyingTransfers.push({
        mesh: mesh,
        from: startLocal,
        to: targetLocal,
        t: 0
      });
    }

    // -----------------------------------------------------------------------
    // グラフ探索再計算と予測ルートリボン＆到達先ゴール台座フィードバック更新
    // -----------------------------------------------------------------------
    function clearGroupChildren(grp) {
      while (grp.children.length > 0) {
        grp.remove(grp.children[0]);
      }
    }

    function rebuildGraphAndVisualRoutes() {
      var entities = [state.hero].concat(state.spikes);
      var calc = AmidaGraph.recalculateAllDestinations(
        state.config.numCols,
        state.config.boardLength,
        state.rungs,
        entities
      );
      state.graphCalc = calc;

      // 予測ルートの発光リボン再構築（矢印や文字を使わず色の脈動だけで道筋のねじれを可視化）
      clearGroupChildren(routeRibbonGroup);

      var heroRoute = calc.routesById[state.hero.id];
      if (heroRoute && !state.hero.finished && state.phase !== 'STATE_SPIKE_BONK_OUT') {
        buildRouteRibbonForEntity(heroRoute, MATS.routePulseHeroMat, 0.15, 0.12);
      }

      for (var s = 0; s < state.spikes.length; s++) {
        var sp = state.spikes[s];
        if (sp.finished) continue;
        var spRoute = calc.routesById[sp.id];
        if (spRoute) {
          buildRouteRibbonForEntity(spRoute, MATS.routePulseSpikeMat, 0.085, 0.095);
        }
      }

      // 到達予定のゴール台座リングと景品のぷるん揺れトリガー更新
      for (var g = 0; g < state.goalPedestals.length; g++) {
        var ped = state.goalPedestals[g];
        var wasHeroTarget = ped.isHeroTarget;
        ped.isHeroTarget = calc.targetedByHero === ped.col;
        ped.isSpikeTarget = !!calc.targetedBySpikes[ped.col];

        ped.heroRing.visible = ped.isHeroTarget;
        ped.spikeRing.visible = ped.isSpikeTarget;

        if (ped.isHeroTarget && !wasHeroTarget) {
          ped.bounceImpulse = 1.0;
        }
      }
    }

    function buildRouteRibbonForEntity(route, mat, width, yBase) {
      var segs = route.segments || [];
      for (var i = 0; i < segs.length; i++) {
        var seg = segs[i];
        if (seg.type === 'vertical') {
          var len = seg.toZ - seg.fromZ;
          if (len <= 0.04) continue;
          var vBar = new THREE.Mesh(new THREE.PlaneGeometry(width, len), mat);
          vBar.rotation.x = -Math.PI * 0.5;
          vBar.position.set(colToWorldX(seg.col), yBase, (seg.fromZ + seg.toZ) * 0.5);
          routeRibbonGroup.add(vBar);
        } else if (seg.type === 'horizontal') {
          var xA = colToWorldX(seg.fromCol);
          var xB = colToWorldX(seg.toCol);
          if (seg.span >= 2) {
            var pts = [];
            for (var k = 0; k <= 14; k++) {
              var t = k / 14;
              pts.push(
                new THREE.Vector3(
                  xA + (xB - xA) * t,
                  yBase + 0.08 + Math.sin(Math.PI * t) * seg.archHeight,
                  seg.z
                )
              );
            }
            var archRibbon = new THREE.Mesh(
              new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, width * 0.35, 8, false),
              mat
            );
            routeRibbonGroup.add(archRibbon);
          } else {
            var hLen = Math.abs(xB - xA);
            var hBar = new THREE.Mesh(new THREE.PlaneGeometry(hLen, width), mat);
            hBar.rotation.x = -Math.PI * 0.5;
            hBar.position.set((xA + xB) * 0.5, yBase + 0.05, seg.z);
            routeRibbonGroup.add(hBar);
          }
        }
      }
    }

    // -----------------------------------------------------------------------
    // ステージ構築
    // -----------------------------------------------------------------------
    function loadStage(stageIndex) {
      state.stageIndex = stageIndex;
      if (stageIndex > state.maxUnlockedStage && stageIndex < 3) {
        state.maxUnlockedStage = stageIndex;
      }
      for (var li = 0; li < stageLanterns.length; li++) {
        var unlocked = li <= Math.min(2, state.maxUnlockedStage);
        stageLanterns[li].unlocked = unlocked;
        stageLanterns[li].firebox.material =
          li === Math.min(2, stageIndex) || unlocked
            ? MATS.lanternGlowAmberMat
            : MATS.lanternOffPaperMat;
      }

      var cfg =
        stageIndex < STAGE_CONFIGS.length
          ? STAGE_CONFIGS[stageIndex]
          : createEndlessStageConfig(stageIndex + 1);
      state.config = cfg;
      state.phase = 'READY_GATE';
      state.canDrawBridge = true;
      state.canAdvanceStage = false;
      state.rungs = [];
      state.rungCounter = 0;
      state.goalPedestals = [];
      state.spikes = [];

      retryDrumGroup.visible = false;
      nextBellGroup.visible = false;

      // boardGroup 内の既存ステージ要素を再構築（sideCushionTray 等は保持）
      var keepSet = [dynamicRungsGroup, routeRibbonGroup, previewGroup, sideCushionTray];
      for (var ci = boardGroup.children.length - 1; ci >= 0; ci--) {
        var ch = boardGroup.children[ci];
        if (keepSet.indexOf(ch) === -1) {
          boardGroup.remove(ch);
        }
      }
      clearGroupChildren(dynamicRungsGroup);
      clearGroupChildren(routeRibbonGroup);
      clearGroupChildren(previewGroup);

      var totalBoardW = (cfg.numCols - 1) * cfg.railSpacing + 1.85;
      sideCushionTray.position.set(-(totalBoardW * 0.5 + 0.95), 0.04, Math.min(8.0, cfg.boardLength * 0.45));

      // 木工からくり盤デッキ（水路の上に架かる透かし桟橋構造）
      var crossTieCount = Math.floor(cfg.boardLength / 2.2) + 1;
      for (var ti = 0; ti <= crossTieCount; ti++) {
        var tz = (ti / crossTieCount) * cfg.boardLength;
        var tieBeam = new THREE.Mesh(
          GeoBuilders.createChamferedBeam(totalBoardW, 0.18, 0.42, 0.035),
          MATS.boardDeckWalnutMat
        );
        tieBeam.position.set(0, -0.08, tz);
        tieBeam.castShadow = true;
        tieBeam.receiveShadow = true;
        boardGroup.add(tieBeam);
      }

      // 両脇の木枠縦梁と橋脚柱
      for (var sideIdx = -1; sideIdx <= 1; sideIdx += 2) {
        var rimX = sideIdx * (totalBoardW * 0.5 - 0.16);
        var sideRim = new THREE.Mesh(
          GeoBuilders.createChamferedBeam(0.28, 0.28, cfg.boardLength + 1.0, 0.045),
          MATS.boardDeckWalnutMat
        );
        sideRim.position.set(rimX, 0.02, cfg.boardLength * 0.5);
        sideRim.castShadow = true;
        sideRim.receiveShadow = true;
        boardGroup.add(sideRim);

        for (var p = 0; p <= 3; p++) {
          var pz = (p / 3) * cfg.boardLength;
          var leg = new THREE.Mesh(
            GeoBuilders.createChamferedBeam(0.32, 0.9, 0.32, 0.04),
            MATS.boardDeckWalnutMat
          );
          leg.position.set(rimX, -0.45, pz);
          boardGroup.add(leg);
        }
      }

      // 縦線U字溝レール構築
      var railGeo = GeoBuilders.createGroovedRailGeo(cfg.boardLength);
      for (var c = 0; c < cfg.numCols; c++) {
        var rx = colToWorldX(c);
        var railMesh = new THREE.Mesh(railGeo, MATS.verticalRailHinokiMat);
        railMesh.position.set(rx, 0.03, 0);
        railMesh.castShadow = true;
        railMesh.receiveShadow = true;
        boardGroup.add(railMesh);
      }

      // スタートゲート遮断棒（最初の横線を描くかタップすると開く）
      var startGateBar = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(totalBoardW - 0.4, 0.11, 0.11, 0.022),
        MATS.brassGoldMetalMat
      );
      startGateBar.position.set(0, 0.38, 1.15);
      startGateBar.userData = { interactiveKind: 'startGate' };
      boardGroup.add(startGateBar);
      state.startGateBar = startGateBar;

      // 第1段階のみ、言葉なしで「ここに線を引けるよ」と誘う淡い光のガイド糸を表示
      if (stageIndex === 0) {
        var invX0 = colToWorldX(1);
        var invX1 = colToWorldX(2);
        var invBeam = GeoBuilders.createBridgeMeshGroup(MATS, invX0, invX1, 2.3, 1, 0, 'preview');
        boardGroup.add(invBeam);
        state.invitePulseBeam = invBeam;
      } else {
        state.invitePulseBeam = null;
      }

      // 初期配置の固定横線
      for (var r = 0; r < cfg.initialRungs.length; r++) {
        var ir = cfg.initialRungs[r];
        var span = Math.abs(ir.colB - ir.colA);
        var archH = span >= 2 ? 0.68 + (span - 1) * 0.24 : 0;
        var fixedMesh = GeoBuilders.createBridgeMeshGroup(
          MATS,
          colToWorldX(ir.colA),
          colToWorldX(ir.colB),
          ir.z,
          span,
          archH,
          'fixed'
        );
        dynamicRungsGroup.add(fixedMesh);
        state.rungs.push({
          id: ir.id,
          colA: ir.colA,
          colB: ir.colB,
          z: ir.z,
          isPlayerDrawn: false,
          mesh: fixedMesh
        });
      }

      // ゴール台座＋景品／ハズレ立体メッシュ配置
      for (var g = 0; g < cfg.goals.length; g++) {
        var gDef = cfg.goals[g];
        var gx = colToWorldX(gDef.col);
        var gz = cfg.boardLength + 0.55;

        var pedGrp = new THREE.Group();
        pedGrp.position.set(gx, -0.05, gz);

        var pedPts = [
          new THREE.Vector2(0.01, 0),
          new THREE.Vector2(0.58, 0),
          new THREE.Vector2(0.5, 0.14),
          new THREE.Vector2(0.44, 0.34),
          new THREE.Vector2(0.54, 0.42),
          new THREE.Vector2(0.01, 0.42)
        ];
        var pedStone = new THREE.Mesh(new THREE.LatheGeometry(pedPts, 28), MATS.pedestalStoneMat);
        pedStone.castShadow = true;
        pedStone.receiveShadow = true;
        pedGrp.add(pedStone);
        pedGrp.add(GeoBuilders.createContactAO(MATS, 0.66, 0.66));

        var heroRing = new THREE.Mesh(
          new THREE.TorusGeometry(0.6, 0.052, 14, 32),
          MATS.pedestalGlowHeroMat
        );
        heroRing.rotation.x = Math.PI * 0.5;
        heroRing.position.y = 0.43;
        heroRing.visible = false;
        pedGrp.add(heroRing);

        var spikeRing = new THREE.Mesh(
          new THREE.TorusGeometry(0.68, 0.036, 12, 28),
          MATS.pedestalGlowSpikeMat
        );
        spikeRing.rotation.x = Math.PI * 0.5;
        spikeRing.position.y = 0.22;
        spikeRing.visible = false;
        pedGrp.add(spikeRing);

        var itemMesh = GeoBuilders.createGoalItemMesh(MATS, gDef.kind);
        itemMesh.position.y = 0.44;
        var itemAo = GeoBuilders.createContactAO(MATS, 0.38, 0.38);
        itemAo.position.y = 0.432;
        pedGrp.add(itemAo);
        pedGrp.add(itemMesh);

        boardGroup.add(pedGrp);
        state.goalPedestals.push({
          col: gDef.col,
          category: gDef.category,
          tier: gDef.tier,
          kind: gDef.kind,
          status: 'ACTIVE',
          group: pedGrp,
          itemMesh: itemMesh,
          itemAo: itemAo,
          heroRing: heroRing,
          spikeRing: spikeRing,
          isHeroTarget: false,
          isSpikeTarget: false,
          bounceImpulse: 0,
          knockVelocity: null
        });
      }

      // 主人公の生成
      var heroVisual = GeoBuilders.createHeroCharacter(MATS);
      var hx = colToWorldX(cfg.heroStart.col);
      heroVisual.root.position.set(hx, 0.11, cfg.heroStart.z);
      heroVisual.bodyGroup.userData = { interactiveKind: 'startGate' };
      heroVisual.bodyGroup.traverse(function (child) {
        if (child.isMesh) child.userData = { interactiveKind: 'startGate' };
      });
      boardGroup.add(heroVisual.root);

      state.hero = {
        id: 'hero',
        role: 'hero',
        col: cfg.heroStart.col,
        z: cfg.heroStart.z,
        x: hx,
        y: 0,
        speed: cfg.heroStart.speed,
        radius: 0.42,
        mode: 'vertical',
        activeBridge: null,
        bridgeProgress: 0,
        lastCrossedRungId: null,
        maxSpanUsed: 0,
        status: 'READY',
        finished: false,
        visual: heroVisual,
        bonkAnim: null
      };

      // コミカルな丸いトゲ玉の生成
      for (var s = 0; s < cfg.spikes.length; s++) {
        var sDef = cfg.spikes[s];
        var spVis = GeoBuilders.createComicalSpikeBall(MATS);
        var sx = colToWorldX(sDef.col);
        spVis.root.position.set(sx, 0.11, sDef.z);
        boardGroup.add(spVis.root);

        state.spikes.push({
          id: 'spike_' + s,
          role: 'spike',
          col: sDef.col,
          z: sDef.z,
          x: sx,
          y: 0,
          speed: sDef.speed,
          radius: 0.44,
          mode: 'vertical',
          activeBridge: null,
          bridgeProgress: 0,
          lastCrossedRungId: null,
          divertedByPlayer: false,
          bounceCooldown: 0,
          squashImpulse: 0,
          finished: false,
          visual: spVis
        });
      }

      // 対話ドラム／次段階ベルを盤面手前に配置
      retryDrumGroup.position.set(0, -0.02, -1.05);
      nextBellGroup.position.set(0, -0.02, -1.05);

      state.camFocusZ = 3.2;
      state.camLookX = 0;

      rebuildGraphAndVisualRoutes();
    }

    // -----------------------------------------------------------------------
    // プレイヤーによる横線描き足し＆スタート開放
    // -----------------------------------------------------------------------
    function openStartGateIfReady() {
      if (state.phase === 'READY_GATE') {
        state.phase = 'FLOWING';
        if (state.invitePulseBeam) {
          state.invitePulseBeam.visible = false;
        }
      }
    }

    function tryAddPlayerBridge(colA, colB, z) {
      if (!state.canDrawBridge) return false;
      var minZ = Math.max(1.1, state.hero.z + 0.42);
      var check = AmidaGraph.canPlaceRung(
        state.config.numCols,
        state.config.boardLength,
        state.rungs,
        colA,
        colB,
        z,
        minZ
      );
      if (!check.ok) return false;

      var span = Math.abs(colB - colA);
      var archH = span >= 2 ? 0.68 + (span - 1) * 0.24 : 0;
      var xA = colToWorldX(colA);
      var xB = colToWorldX(colB);
      var mesh = GeoBuilders.createBridgeMeshGroup(MATS, xA, xB, z, span, archH, 'player');
      mesh.scale.y = 0.2;
      dynamicRungsGroup.add(mesh);

      var rungId = 'player_' + ++state.rungCounter;
      state.rungs.push({
        id: rungId,
        colA: colA,
        colB: colB,
        z: z,
        isPlayerDrawn: true,
        span: span,
        mesh: mesh,
        popT: 0
      });

      // ① 蓄積1：描き足した横線を即座にあみだ織物架台へ編み込み蓄積
      recordLineOnTapestryLoom(colA, colB, state.config.numCols, span);

      // ② 全員（主人公＋全トゲ玉）の到達先をグラフ探索で即座に再計算
      rebuildGraphAndVisualRoutes();

      // ③ 最初の1本を描き足した瞬間にゲートが開放されて流れ出す
      openStartGateIfReady();

      SoundEngine.playWoodBridge(span);
      spawnBurst((xA + xB) * 0.5, 0.35 + archH * 0.5, z, span >= 2 ? 10 : 5);
      return true;
    }

    // -----------------------------------------------------------------------
    // ポインタ入力（タップ＆ドラッグのみ：橋工作＋3Dカメラ遠近操作）
    // -----------------------------------------------------------------------
    var raycaster = new THREE.Raycaster();
    var pointerNDC = new THREE.Vector2();
    var boardPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.14);
    var planeHit = new THREE.Vector3();

    var pointerState = {
      active: false,
      pointerId: null,
      mode: 'none', // 'bridge' | 'camera' | 'ui3d'
      downClientX: 0,
      downClientY: 0,
      lastClientX: 0,
      lastClientY: 0,
      startCol: -1,
      currentEndCol: -1,
      bridgeZ: 0,
      startWorldX: 0,
      startWorldZ: 0,
      clickedInteractive: null
    };

    function updatePointerRay(clientX, clientY) {
      var rect = renderer.domElement.getBoundingClientRect();
      pointerNDC.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      pointerNDC.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
      raycaster.setFromCamera(pointerNDC, camera);
    }

    function getBoardIntersection(clientX, clientY) {
      updatePointerRay(clientX, clientY);
      var hit = raycaster.ray.intersectPlane(boardPlane, planeHit);
      return hit ? planeHit.clone() : null;
    }

    function findInteractiveHit(clientX, clientY) {
      updatePointerRay(clientX, clientY);
      var candidates = [soundBellGroup];
      if (retryDrumGroup.visible) candidates.push(retryDrumGroup);
      if (nextBellGroup.visible) candidates.push(nextBellGroup);
      for (var i = 0; i < stageLanterns.length; i++) {
        candidates.push(stageLanterns[i].group);
      }
      if (state.phase === 'READY_GATE' && state.startGateBar) {
        candidates.push(state.startGateBar, state.hero.visual.bodyGroup);
      }
      if (state.phase === 'STATE_ARCH_CROWN_JACKPOT') {
        candidates.push(accumulatedPrizesGroup);
      }
      var hits = raycaster.intersectObjects(candidates, true);
      for (var h = 0; h < hits.length; h++) {
        var obj = hits[h].object;
        while (obj) {
          if (obj.userData && obj.userData.interactiveKind) {
            return obj.userData;
          }
          obj = obj.parent;
        }
      }
      return null;
    }

    function updateBridgePreview() {
      clearGroupChildren(previewGroup);
      if (pointerState.mode !== 'bridge' || !state.canDrawBridge) return;
      var colA = pointerState.startCol;
      var colB = pointerState.currentEndCol;
      var z = pointerState.bridgeZ;
      if (colA < 0 || colB < 0 || colA === colB) return;

      var minZ = Math.max(1.1, state.hero.z + 0.42);
      var valid = AmidaGraph.canPlaceRung(
        state.config.numCols,
        state.config.boardLength,
        state.rungs,
        colA,
        colB,
        z,
        minZ
      );
      if (!valid.ok) return;

      var span = Math.abs(colB - colA);
      var archH = span >= 2 ? 0.68 + (span - 1) * 0.24 : 0;
      var pMesh = GeoBuilders.createBridgeMeshGroup(
        MATS,
        colToWorldX(colA),
        colToWorldX(colB),
        z,
        span,
        archH,
        'preview'
      );
      previewGroup.add(pMesh);

      // ドラッグ中も仮グラフ探索でリアルタイムに到達先予測とカメラ遠近傾斜を更新
      var tempRungs = state.rungs.concat([
        { id: '__preview__', colA: colA, colB: colB, z: z, isPlayerDrawn: true }
      ]);
      var entities = [state.hero].concat(state.spikes);
      var previewCalc = AmidaGraph.recalculateAllDestinations(
        state.config.numCols,
        state.config.boardLength,
        tempRungs,
        entities
      );
      clearGroupChildren(routeRibbonGroup);
      var hRoute = previewCalc.routesById[state.hero.id];
      if (hRoute) {
        buildRouteRibbonForEntity(hRoute, MATS.routePulseHeroMat, 0.17, 0.125);
      }
      for (var g = 0; g < state.goalPedestals.length; g++) {
        var ped = state.goalPedestals[g];
        ped.heroRing.visible = previewCalc.targetedByHero === ped.col;
      }

      // 操作に応じたカメラ遠近変化（橋の中央と立体高さへ視点が寄り・傾く）
      var midX = (colToWorldX(colA) + colToWorldX(colB)) * 0.5;
      state.camDragLeanX = midX * 0.42;
      state.camDragLeanY = -0.55 - span * 0.24;
      state.camDragLeanZ = -1.35;
    }

    function onPointerDown(e) {
      if (pointerState.active) return;
      SoundEngine.unlock();

      pointerState.active = true;
      pointerState.pointerId = e.pointerId;
      pointerState.downClientX = e.clientX;
      pointerState.downClientY = e.clientY;
      pointerState.lastClientX = e.clientX;
      pointerState.lastClientY = e.clientY;
      pointerState.clickedInteractive = findInteractiveHit(e.clientX, e.clientY);

      if (pointerState.clickedInteractive) {
        pointerState.mode = 'ui3d';
        return;
      }

      var hit = getBoardIntersection(e.clientX, e.clientY);
      var halfBoardW = ((state.config.numCols - 1) * state.config.railSpacing) * 0.5 + 0.95;
      var inBoardArea =
        hit &&
        state.canDrawBridge &&
        Math.abs(hit.x) <= halfBoardW &&
        hit.z >= 0.6 &&
        hit.z <= state.config.boardLength - 0.7;

      if (inBoardArea) {
        pointerState.mode = 'bridge';
        pointerState.startWorldX = hit.x;
        pointerState.startWorldZ = hit.z;
        pointerState.bridgeZ = Math.max(
          Math.max(1.15, state.hero.z + 0.5),
          Math.min(state.config.boardLength - 1.25, hit.z)
        );
        pointerState.startCol = worldXToNearestCol(hit.x);
        pointerState.currentEndCol = pointerState.startCol;
        state.camDragLeanX = hit.x * 0.25;
        state.camDragLeanY = -0.35;
        state.camDragLeanZ = -0.8;
      } else {
        // 盤面外（水路・庭園・空・終了後画面）のドラッグで3Dカメラ視点を自由にオービット回転
        pointerState.mode = 'camera';
      }
    }

    function onPointerMove(e) {
      if (!pointerState.active || e.pointerId !== pointerState.pointerId) return;

      var dx = e.clientX - pointerState.lastClientX;
      var dy = e.clientY - pointerState.lastClientY;
      pointerState.lastClientX = e.clientX;
      pointerState.lastClientY = e.clientY;

      if (pointerState.mode === 'camera') {
        state.camOrbitYaw = Math.max(-0.92, Math.min(0.92, state.camOrbitYaw - dx * 0.0055));
        state.camOrbitPitch = Math.max(0.28, Math.min(1.12, state.camOrbitPitch + dy * 0.0045));
      } else if (pointerState.mode === 'bridge') {
        var hit = getBoardIntersection(e.clientX, e.clientY);
        if (!hit) return;
        pointerState.bridgeZ = Math.max(
          Math.max(1.15, state.hero.z + 0.5),
          Math.min(state.config.boardLength - 1.25, pointerState.startWorldZ * 0.4 + hit.z * 0.6)
        );
        var nearest = worldXToNearestCol(hit.x);
        if (nearest === pointerState.startCol && Math.abs(hit.x - colToWorldX(nearest)) > 0.22) {
          var dir = hit.x > colToWorldX(nearest) ? 1 : -1;
          var neighbor = nearest + dir;
          if (neighbor >= 0 && neighbor < state.config.numCols) {
            nearest = neighbor;
          }
        }
        pointerState.currentEndCol = nearest;
        updateBridgePreview();
      }
    }

    function onPointerUp(e) {
      if (!pointerState.active || e.pointerId !== pointerState.pointerId) return;
      var totalMove = Math.hypot(
        e.clientX - pointerState.downClientX,
        e.clientY - pointerState.downClientY
      );

      if (pointerState.mode === 'ui3d' && pointerState.clickedInteractive && totalMove < 26) {
        var act = pointerState.clickedInteractive;
        if (act.interactiveKind === 'soundBell') {
          var isMuted = SoundEngine.toggleMute();
          bellHalo.visible = !isMuted;
        } else if (act.interactiveKind === 'retryDrum') {
          SoundEngine.playBoing();
          loadStage(state.stageIndex);
        } else if (act.interactiveKind === 'nextBell') {
          SoundEngine.playWoodBridge(2);
          loadStage(state.stageIndex + 1);
        } else if (act.interactiveKind === 'stageLantern') {
          if (stageLanterns[act.stageIdx] && stageLanterns[act.stageIdx].unlocked) {
            SoundEngine.playWoodBridge(1);
            loadStage(act.stageIdx);
          }
        } else if (act.interactiveKind === 'startGate') {
          // 線を描き足さずにスタートゲートをタップした場合は無操作のまま進行開始
          SoundEngine.playTurnTick(true);
          openStartGateIfReady();
        } else if (act.interactiveKind === 'shelfPrize') {
          SoundEngine.playPrizeWin(act.tier === 'grand');
        }
      } else if (pointerState.mode === 'bridge') {
        clearGroupChildren(previewGroup);
        var colA = pointerState.startCol;
        var colB = pointerState.currentEndCol;
        var z = pointerState.bridgeZ;

        // 隣り合う縦線のあいだを短くタップした場合は、その区間に1区間分の短い横線を即座に掛ける
        if (colA === colB && totalMove < 22) {
          var railX = colToWorldX(colA);
          var dirSign = pointerState.startWorldX >= railX ? 1 : -1;
          var adjCol = colA + dirSign;
          if (adjCol < 0 || adjCol >= state.config.numCols) {
            adjCol = colA - dirSign;
          }
          if (adjCol >= 0 && adjCol < state.config.numCols) {
            colB = adjCol;
          }
        }

        if (colA !== colB && colA >= 0 && colB >= 0) {
          var placed = tryAddPlayerBridge(colA, colB, z);
          if (!placed) {
            rebuildGraphAndVisualRoutes();
          }
        } else {
          rebuildGraphAndVisualRoutes();
        }
      } else if (pointerState.mode === 'camera' && totalMove < 14) {
        // 盤面外を軽くタップするとカメラ角度のわずかなシフトで遠近確認できる
        state.camZoomOffset = state.camZoomOffset < -0.5 ? 0.0 : -1.1;
      }

      state.camDragLeanX = 0;
      state.camDragLeanY = 0;
      state.camDragLeanZ = 0;
      pointerState.active = false;
      pointerState.pointerId = null;
      pointerState.mode = 'none';
      pointerState.clickedInteractive = null;
    }

    var domEl = renderer.domElement;
    domEl.style.touchAction = 'none';
    domEl.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);

    // -----------------------------------------------------------------------
    // 物理・グラフ遷移ステップ更新（固定タイマー消化禁止・毎フレーム状態変数評価）
    // -----------------------------------------------------------------------
    function stepEntityOnGraph(ent, dt) {
      if (ent.finished || !state.graphCalc) return;
      var graph = state.graphCalc.graph;
      if (ent.bounceCooldown > 0) {
        ent.bounceCooldown = Math.max(0, ent.bounceCooldown - dt);
      }

      if (ent.mode === 'vertical') {
        var nextNode = AmidaGraph.findNextVerticalTargetNode(
          graph,
          ent.col,
          ent.z,
          ent.lastCrossedRungId
        );
        var nextZ = ent.z + ent.speed * dt;

        if (nextNode && nextZ >= nextNode.z) {
          ent.z = nextNode.z;
          ent.x = colToWorldX(ent.col);
          ent.y = 0;
          if (nextNode.kind === 'goal') {
            ent.finished = true;
            return;
          }
          var edges = graph.adj[nextNode.id] || [];
          var hEdge = null;
          for (var i = 0; i < edges.length; i++) {
            if (edges[i].type === 'horizontal') {
              hEdge = edges[i];
              break;
            }
          }
          if (hEdge) {
            ent.mode = 'crossing';
            ent.activeBridge = hEdge;
            ent.bridgeProgress = 0;
            if (hEdge.isPlayerDrawn) {
              ent.divertedByPlayer = true;
            }
            if (ent.role === 'hero' && hEdge.span > ent.maxSpanUsed) {
              ent.maxSpanUsed = hEdge.span;
            }
            SoundEngine.playTurnTick(ent.role === 'hero');
          }
        } else {
          ent.z = nextZ;
          ent.x = colToWorldX(ent.col);
          ent.y = 0;
        }
      } else if (ent.mode === 'crossing' && ent.activeBridge) {
        var br = ent.activeBridge;
        var worldDist = Math.max(0.5, Math.abs(br.toCol - br.fromCol) * state.config.railSpacing);
        var crossSpeed = (ent.speed * 1.12) / worldDist;
        ent.bridgeProgress += crossSpeed * dt;

        if (ent.bridgeProgress >= 1.0) {
          ent.col = br.toCol;
          ent.z = br.z;
          ent.x = colToWorldX(ent.col);
          ent.y = 0;
          ent.lastCrossedRungId = br.rungId;
          ent.mode = 'vertical';
          ent.activeBridge = null;
          ent.bridgeProgress = 0;
          rebuildGraphAndVisualRoutes();
        } else {
          var t = ent.bridgeProgress;
          var xA = colToWorldX(br.fromCol);
          var xB = colToWorldX(br.toCol);
          ent.x = xA + (xB - xA) * t;
          ent.z = br.z;
          ent.y = br.span >= 2 ? Math.sin(Math.PI * t) * br.archHeight : 0.04;
        }
      }
    }

    function enterTerminalState(nextPhase) {
      state.phase = nextPhase;
      state.canDrawBridge = false;
      clearGroupChildren(previewGroup);

      if (nextPhase === 'STATE_SPIKE_BONK_OUT') {
        // 目標不成立B：コミカルに弾き飛ばされて脇クッション受け皿へ落下（自動補正なし）
        state.hero.status = 'BONKED_OFF_BOARD';
        state.canAdvanceStage = false;
        clearGroupChildren(routeRibbonGroup);
        retryDrumGroup.position.set(0, -0.02, Math.max(-1.0, state.hero.z - 2.6));
        retryDrumGroup.visible = true;
        nextBellGroup.visible = false;
        state.hero.bonkAnim = {
          from: state.hero.visual.root.position.clone(),
          to: new THREE.Vector3(
            sideCushionTray.position.x,
            sideCushionTray.position.y + 0.24,
            sideCushionTray.position.z
          ),
          t: 0
        };
        sideCushionTray.position.z = Math.max(2.0, Math.min(state.config.boardLength - 1.5, state.hero.z));
        state.hero.bonkAnim.to.z = sideCushionTray.position.z;
        SoundEngine.playBoing();
        spawnBurst(state.hero.x, 0.55 + state.hero.y, state.hero.z, 12);
      } else if (nextPhase === 'STATE_JUNK_STALL') {
        // 目標不成立A：ハズレ台座に到達してガラクタが木箱へ混ざり進行停止（自動補正なし）
        state.hero.status = 'STALLED_DIZZY';
        state.canAdvanceStage = false;
        retryDrumGroup.position.set(0, -0.02, state.config.boardLength - 3.6);
        retryDrumGroup.visible = true;
        nextBellGroup.visible = false;

        var junkPed = state.goalPedestals[state.hero.col];
        if (junkPed) {
          junkPed.itemMesh.visible = false;
          junkPed.itemAo.visible = false;
          var wPosJ = new THREE.Vector3();
          junkPed.itemMesh.getWorldPosition(wPosJ);
          accumulateGoalObjectToShelf(junkPed.kind, 'junk', 'none', wPosJ);
        }
        SoundEngine.playJunkStall();
      } else if (nextPhase === 'STATE_PRIZE_SHORT_CLEAR' || nextPhase === 'STATE_ARCH_CROWN_JACKPOT') {
        // 目標成立A（通常クリア）または 目標成立B（長橋立体交差・特等ジャックポット）
        var isGrand = nextPhase === 'STATE_ARCH_CROWN_JACKPOT';
        state.hero.status = isGrand ? 'CELEBRATING_GRAND' : 'CELEBRATING_STANDARD';
        state.canAdvanceStage = true;
        if (state.stageIndex + 1 > state.maxUnlockedStage && state.stageIndex + 1 <= 2) {
          state.maxUnlockedStage = state.stageIndex + 1;
          stageLanterns[state.maxUnlockedStage].unlocked = true;
          stageLanterns[state.maxUnlockedStage].firebox.material = MATS.lanternGlowAmberMat;
        }

        retryDrumGroup.visible = false;
        nextBellGroup.position.set(0, -0.02, state.config.boardLength - 3.6);
        nextBellGroup.visible = true;

        var prizePed = state.goalPedestals[state.hero.col];
        if (prizePed) {
          prizePed.itemMesh.visible = false;
          prizePed.itemAo.visible = false;
          var wPosP = new THREE.Vector3();
          prizePed.itemMesh.getWorldPosition(wPosP);
          accumulateGoalObjectToShelf(
            prizePed.kind,
            'prize',
            isGrand ? 'grand' : 'standard',
            wPosP
          );
          spawnBurst(wPosP.x, wPosP.y + 0.4, wPosP.z, isGrand ? 22 : 12);
        }

        if (isGrand) {
          for (var fli = 0; fli < festivalLanterns.length; fli++) {
            festivalLanterns[fli].material = MATS.lanternGlowAmberMat;
          }
          for (var psi = 0; psi < petalStates.length; psi++) {
            petalStates[psi].celebrateT = 1.0;
          }
        }
        SoundEngine.playPrizeWin(isGrand);
      }
    }

    function updateSimulation(dt) {
      state.clockTime += dt;

      // 水路のUVスクロールと浮遊花びら更新
      waterTexSet.map.offset.y -= dt * 0.24;
      waterTexSet.bumpMap.offset.y -= dt * 0.24;

      for (var pi = 0; pi < petalStates.length; pi++) {
        var ps = petalStates[pi];
        ps.z += ps.speed * dt;
        ps.rot += dt * 1.4;
        if (ps.z > 38) ps.z = -12;
        if (ps.celebrateT > 0) {
          ps.celebrateT = Math.max(0, ps.celebrateT - dt * 0.35);
        }
        var py = -0.73 + (ps.celebrateT > 0 ? Math.sin(ps.celebrateT * Math.PI) * (2.2 + (pi % 5) * 0.45) : 0);
        dummy.position.set(ps.x + Math.sin(state.clockTime + pi) * 0.12, py, ps.z);
        dummy.rotation.set(-Math.PI * 0.5 + ps.celebrateT * 0.8, ps.rot, 0);
        dummy.scale.setScalar(0.9 + (pi % 3) * 0.2);
        dummy.updateMatrix();
        floatingPetalsInst.setMatrixAt(pi, dummy.matrix);
      }
      floatingPetalsInst.instanceMatrix.needsUpdate = true;

      // パーティクル更新
      for (var bi = 0; bi < burstParticles.length; bi++) {
        var bp = burstParticles[bi];
        if (bp.life > 0) {
          bp.life -= dt;
          bp.vy -= 6.8 * dt;
          bp.mesh.position.x += bp.vx * dt;
          bp.mesh.position.y += bp.vy * dt;
          bp.mesh.position.z += bp.vz * dt;
          bp.mesh.rotation.x += dt * 5;
          bp.mesh.rotation.y += dt * 4;
          bp.mesh.scale.setScalar(Math.max(0.01, bp.life));
          if (bp.life <= 0) bp.mesh.visible = false;
        }
      }

      // 描き足し橋のバネ出現アニメーション
      for (var ri = 0; ri < state.rungs.length; ri++) {
        var rg = state.rungs[ri];
        if (rg.isPlayerDrawn && rg.popT < 1) {
          rg.popT = Math.min(1, rg.popT + dt * 5.5);
          var springS = 1 + Math.sin(rg.popT * Math.PI * 1.5) * (1 - rg.popT) * 0.35;
          rg.mesh.scale.set(1, rg.popT * springS, 1);
        }
      }

      // 飾り棚・木箱へ飛んでいく蓄積オブジェクトの放物線アニメーション
      for (var fi = state.flyingTransfers.length - 1; fi >= 0; fi--) {
        var tr = state.flyingTransfers[fi];
        tr.t = Math.min(1, tr.t + dt * 1.35);
        var ease = 1 - Math.pow(1 - tr.t, 3);
        tr.mesh.position.lerpVectors(tr.from, tr.to, ease);
        tr.mesh.position.y += Math.sin(Math.PI * tr.t) * 2.6;
        tr.mesh.rotation.y += dt * 3.2;
        if (tr.t >= 1) {
          tr.mesh.position.copy(tr.to);
          tr.mesh.rotation.y = 0;
          state.flyingTransfers.splice(fi, 1);
        }
      }

      // スタートゲート開放バーと導入ガイド糸の脈動
      if (state.startGateBar) {
        var targetGateY = state.phase === 'READY_GATE' ? 0.38 : -0.15;
        state.startGateBar.position.y += (targetGateY - state.startGateBar.position.y) * Math.min(1, dt * 8);
      }
      if (state.invitePulseBeam && state.invitePulseBeam.visible) {
        var sPulse = 0.92 + Math.sin(state.clockTime * 4.2) * 0.1;
        state.invitePulseBeam.scale.set(1, sPulse, 1);
      }

      // ゴール台座のぷるん揺れ＆連鎖で弾き飛んだガラクタ演出
      for (var gi = 0; gi < state.goalPedestals.length; gi++) {
        var ped = state.goalPedestals[gi];
        if (ped.bounceImpulse > 0) {
          ped.bounceImpulse = Math.max(0, ped.bounceImpulse - dt * 2.4);
        }
        if (ped.knockVelocity) {
          ped.itemMesh.position.addScaledVector(ped.knockVelocity, dt);
          ped.knockVelocity.y -= 9.2 * dt;
          ped.itemMesh.rotation.x += dt * 7;
          ped.itemMesh.rotation.z += dt * 5;
          if (ped.itemMesh.position.y < -1.5) {
            ped.itemMesh.visible = false;
            ped.knockVelocity = null;
          }
        } else if (ped.itemMesh.visible) {
          var idleBob = ped.isHeroTarget ? Math.sin(state.clockTime * 5.2) * 0.065 : 0;
          var popS = 1 + Math.sin(ped.bounceImpulse * Math.PI * 3) * ped.bounceImpulse * 0.32;
          ped.itemMesh.position.y = 0.44 + idleBob + ped.bounceImpulse * 0.16;
          ped.itemMesh.scale.set(popS, 2 - popS, popS);
          if (ped.category === 'prize') {
            ped.itemMesh.rotation.y += dt * (ped.isHeroTarget ? 1.8 : 0.65);
          }
        }
      }

      // 予測ルートリボンの発光脈動
      MATS.routePulseHeroMat.emissiveIntensity = 0.48 + Math.sin(state.clockTime * 5.0) * 0.2;

      // ---------------------------------------------------------------------
      // FLOWING フェーズ中のグラフ歩行・連鎖・衝突判定
      // ---------------------------------------------------------------------
      if (state.phase === 'READY_GATE') {
        state.hero.visual.bodyGroup.position.y = Math.abs(Math.sin(state.clockTime * 3.8)) * 0.08;
        state.hero.visual.bodyGroup.rotation.y = Math.PI + Math.sin(state.clockTime * 2.2) * 0.22;
      } else if (state.phase === 'FLOWING') {
        stepEntityOnGraph(state.hero, dt);

        for (var si = 0; si < state.spikes.length; si++) {
          var sp = state.spikes[si];
          var wasDone = sp.finished;
          stepEntityOnGraph(sp, dt);

          // 連鎖1：プレイヤーの横線で進路が変わったトゲ玉がハズレ台座に到達 → ガラクタ粉砕＆織物架台の共鳴灯が点灯！
          if (!wasDone && sp.finished) {
            var spGoal = state.goalPedestals[sp.col];
            if (spGoal && spGoal.category === 'junk' && spGoal.status === 'ACTIVE') {
              spGoal.status = 'JUNK_CLEARED_SAFE';
              spGoal.itemAo.visible = false;
              spGoal.knockVelocity = new THREE.Vector3((sp.col % 2 === 0 ? -1 : 1) * 2.2, 4.4, 2.5);
              if (state.resonanceCount < loomResonanceOrbs.length) {
                loomResonanceOrbs[state.resonanceCount].material = MATS.lanternGlowAmberMat;
                state.resonanceCount++;
              }
              SoundEngine.playJunkSmash();
              spawnBurst(colToWorldX(sp.col), 0.7, state.config.boardLength + 0.5, 10);
            }
          }
        }

        // 連鎖2：トゲ玉同士の接近弾き合い（ぷにっと伸縮して速度スワップ）
        for (var a = 0; a < state.spikes.length; a++) {
          for (var b = a + 1; b < state.spikes.length; b++) {
            var sa = state.spikes[a];
            var sb = state.spikes[b];
            if (sa.finished || sb.finished) continue;
            if (sa.bounceCooldown > 0 || sb.bounceCooldown > 0) continue;
            var dxs = sa.x - sb.x;
            var dys = sa.y - sb.y;
            var dzs = sa.z - sb.z;
            var hitRS = sa.radius + sb.radius;
            if (dxs * dxs + dys * dys + dzs * dzs < hitRS * hitRS && Math.abs(dys) < 0.48) {
              var tmpV = sa.speed;
              sa.speed = Math.max(0.75, sb.speed * 0.95);
              sb.speed = Math.max(0.75, tmpV * 1.05);
              sa.bounceCooldown = 0.6;
              sb.bounceCooldown = 0.6;
              sa.squashImpulse = 1.0;
              sb.squashImpulse = 1.0;
              SoundEngine.playBoing();
            }
          }
        }

        // 主人公の3D座標と傾き更新
        state.hero.visual.root.position.set(state.hero.x, 0.11 + state.hero.y, state.hero.z);
        state.hero.visual.ao.position.y = Math.max(-state.hero.y + 0.015, -1.2);
        var heroAoScale = Math.max(0.45, 1 - state.hero.y * 0.42);
        state.hero.visual.ao.scale.setScalar(heroAoScale);
        state.hero.visual.bodyGroup.position.y = Math.abs(Math.sin(state.clockTime * 8.5)) * 0.05;
        var targetYaw =
          state.hero.mode === 'crossing'
            ? (state.hero.activeBridge.toCol > state.hero.activeBridge.fromCol ? -Math.PI * 0.45 : Math.PI * 0.45)
            : 0;
        state.hero.visual.bodyGroup.rotation.y += (targetYaw - state.hero.visual.bodyGroup.rotation.y) * Math.min(1, dt * 8);
        state.hero.visual.bodyGroup.rotation.z =
          state.hero.mode === 'crossing'
            ? (state.hero.activeBridge.toCol > state.hero.activeBridge.fromCol ? -0.14 : 0.14)
            : 0;

        // トゲ玉の3D転がり・ぷにぷに伸縮・キョロ目更新
        for (var k = 0; k < state.spikes.length; k++) {
          var spk = state.spikes[k];
          spk.visual.root.position.set(spk.x, 0.11 + spk.y, spk.z);
          spk.visual.spinGroup.rotation.x += spk.speed * dt * 2.5;
          if (spk.squashImpulse > 0) {
            spk.squashImpulse = Math.max(0, spk.squashImpulse - dt * 3.0);
          }
          var puni = 1 + Math.sin(state.clockTime * 7 + k * 1.7) * 0.055 + spk.squashImpulse * 0.24;
          spk.visual.spinGroup.scale.set(puni, 2 - puni, puni);
          var blink = Math.sin(state.clockTime * 1.9 + k * 2.3) > 0.96 ? 0.15 : 1.0;
          spk.visual.eyeGroup.scale.y = blink;
          spk.visual.ao.position.y = Math.max(-spk.y + 0.015, -1.2);
        }

        // 主人公 vs トゲ玉の真の3D衝突判定（立体アーチ橋で上空を通過中は y 差により安全に回避！）
        for (var hc = 0; hc < state.spikes.length; hc++) {
          var hzSpike = state.spikes[hc];
          if (hzSpike.finished) continue;
          var dx = state.hero.x - hzSpike.x;
          var dy = state.hero.y - hzSpike.y;
          var dz = state.hero.z - hzSpike.z;
          var hitR = state.hero.radius + hzSpike.radius - 0.06;
          if (dx * dx + dz * dz < hitR * hitR && Math.abs(dy) < 0.52) {
            hzSpike.squashImpulse = 1.0;
            enterTerminalState('STATE_SPIKE_BONK_OUT');
            break;
          }
        }

        // 主人公がゴール到達した場合の到達状態分岐評価
        if (state.phase === 'FLOWING' && state.hero.finished) {
          var goalPed = state.goalPedestals[state.hero.col];
          state.hero.visual.root.position.set(
            colToWorldX(state.hero.col),
            0.42,
            state.config.boardLength + 0.55
          );
          if (goalPed.category === 'junk' && goalPed.status !== 'JUNK_CLEARED_SAFE') {
            enterTerminalState('STATE_JUNK_STALL');
          } else if (goalPed.tier === 'grand' && state.hero.maxSpanUsed >= 2) {
            enterTerminalState('STATE_ARCH_CROWN_JACKPOT');
          } else {
            enterTerminalState('STATE_PRIZE_SHORT_CLEAR');
          }
        }
      } else {
        // 終了到達状態ごとの固有アニメーション（自動リセット・自動進行は一切行わない）
        if (state.phase === 'STATE_SPIKE_BONK_OUT' && state.hero.bonkAnim) {
          var ba = state.hero.bonkAnim;
          ba.t = Math.min(1, ba.t + dt * 1.9);
          state.hero.visual.root.position.lerpVectors(ba.from, ba.to, ba.t);
          state.hero.visual.root.position.y += Math.sin(Math.PI * ba.t) * 2.1;
          state.hero.visual.bodyGroup.rotation.z = Math.sin(state.clockTime * 6) * 0.42;
        } else if (state.phase === 'STATE_JUNK_STALL') {
          state.hero.visual.bodyGroup.rotation.z = Math.sin(state.clockTime * 7.5) * 0.28;
          state.hero.visual.bodyGroup.position.y = 0;
        } else if (
          state.phase === 'STATE_PRIZE_SHORT_CLEAR' ||
          state.phase === 'STATE_ARCH_CROWN_JACKPOT'
        ) {
          var jumpAmp = state.phase === 'STATE_ARCH_CROWN_JACKPOT' ? 0.34 : 0.18;
          state.hero.visual.bodyGroup.position.y = Math.abs(Math.sin(state.clockTime * 6.5)) * jumpAmp;
          state.hero.visual.bodyGroup.rotation.y += dt * 2.4;
        }

        if (retryDrumGroup.visible) {
          var dPulse = 1 + Math.sin(state.clockTime * 5.5) * 0.06;
          retryDrumGroup.scale.set(dPulse, 2 - dPulse, dPulse);
        }
        if (nextBellGroup.visible) {
          goldCrownRing.rotation.z += dt * 1.5;
          jadeButton.position.y = 0.38 + Math.sin(state.clockTime * 4.8) * 0.045;
        }
      }

      // ---------------------------------------------------------------------
      // 透視投影カメラの動的追従（進行・橋ドラッグ時の寄り傾斜・オービット視点変化）
      // ---------------------------------------------------------------------
      var targetFocusZ = Math.min(
        state.config.boardLength - 1.5,
        Math.max(3.2, state.hero.z + 3.4)
      );
      if (
        state.phase === 'STATE_PRIZE_SHORT_CLEAR' ||
        state.phase === 'STATE_ARCH_CROWN_JACKPOT' ||
        state.phase === 'STATE_JUNK_STALL'
      ) {
        targetFocusZ = state.config.boardLength - 1.8;
      }
      state.camFocusZ += (targetFocusZ - state.camFocusZ) * Math.min(1, dt * 3.8);

      var targetLookX =
        state.phase === 'STATE_PRIZE_SHORT_CLEAR' || state.phase === 'STATE_ARCH_CROWN_JACKPOT'
          ? 1.35
          : state.hero.x * 0.25 + state.camDragLeanX * 0.5;
      state.camLookX += (targetLookX - state.camLookX) * Math.min(1, dt * 4.5);

      var baseDist = 10.6 + (state.config.numCols - 3) * 0.95 + state.camZoomOffset + state.camDragLeanZ;
      var horizR = Math.cos(state.camOrbitPitch) * baseDist;
      var camY = Math.max(2.2, Math.sin(state.camOrbitPitch) * baseDist + state.camDragLeanY);
      var desiredCamX = state.camLookX + Math.sin(state.camOrbitYaw) * horizR + state.camDragLeanX;
      var desiredCamZ = state.camFocusZ - Math.cos(state.camOrbitYaw) * horizR;

      camera.position.x += (desiredCamX - camera.position.x) * Math.min(1, dt * 6.0);
      camera.position.y += (camY - camera.position.y) * Math.min(1, dt * 6.0);
      camera.position.z += (desiredCamZ - camera.position.z) * Math.min(1, dt * 6.0);
      camera.lookAt(state.camLookX, 0.65, state.camFocusZ + 2.4);

      sunLight.position.set(14, 22, state.camFocusZ - 8);
      sunLight.target.position.set(0, 0, state.camFocusZ + 2);
      sunLight.target.updateMatrixWorld();
    }

    // リサイズ対応
    function onResize() {
      var w = container.clientWidth || window.innerWidth;
      var h = Math.max(1, container.clientHeight || window.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    }
    window.addEventListener('resize', onResize);

    // 初期ステージ（第1段階：短いあみだ）開始
    loadStage(0);
    state.hero.visual.bodyGroup.rotation.y = Math.PI;
    camera.position.set(0, 5.1, -6.4);
    camera.lookAt(0, 0.65, 5.4);

    var prevTime = performance.now();
    var animReqId = null;
    function loop(now) {
      animReqId = requestAnimationFrame(loop);
      var dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
      prevTime = now;
      updateSimulation(dt);
      renderer.render(scene, camera);
    }
    animReqId = requestAnimationFrame(loop);

    // =======================================================================
    // 【インタラクティブ実装の完了条件 4】プログラム検証用アサーション関数
    // 有効入力範囲内の異なる具体的入力値を代入し、排他的な到達状態ID（4種）と
    // 2段階状態伝播連鎖への遷移を決定論的に検証して返す。
    // =======================================================================
    window.__verifyInteractiveStates = function () {
      var stage2 = STAGE_CONFIGS[1];

      // ケース1（無操作 / 入力0本）：トゲ玉と同一縦線で衝突 → STATE_SPIKE_BONK_OUT（目標不成立B）
      var case1 = AmidaGraph.simulateDeterministicOutcome(stage2, []);

      // ケース2（左端区間への短線1本 colA=0, colB=1, z=2.6）：ハズレ石ころ台座へ到達 → STATE_JUNK_STALL（目標不成立A）
      var case2 = AmidaGraph.simulateDeterministicOutcome(stage2, [
        { colA: 0, colB: 1, z: 2.6 }
      ]);

      // ケース3（範囲中央への短線1本 colA=1, colB=2, z=5.2）：トゲ玉を回避し木製コマ景品へ到達 → STATE_PRIZE_SHORT_CLEAR（目標成立A）
      var case3 = AmidaGraph.simulateDeterministicOutcome(stage2, [
        { colA: 1, colB: 2, z: 5.2 }
      ]);

      // ケース4（縦線2を飛び越える長橋ドラッグ colA=1, colB=3, z=2.6, span=2）：立体交差で大宝石景品へ到達 → STATE_ARCH_CROWN_JACKPOT（目標成立B）
      var case4 = AmidaGraph.simulateDeterministicOutcome(stage2, [
        { colA: 1, colB: 3, z: 2.6 }
      ]);

      // 連鎖検証（描き足し線A → トゲ玉Bの進路変更 → ハズレ台座C粉砕 SPIKE_CLEARED_JUNK）
      var chainCase = AmidaGraph.simulateDeterministicOutcome(stage2, [
        { colA: 1, colB: 2, z: 5.2 },
        { colA: 1, colB: 0, z: 7.0 },
        { colA: 0, colB: 1, z: 11.4 },
        { colA: 2, colB: 3, z: 9.8 },
        { colA: 3, colB: 2, z: 11.4 }
      ]);

      var distinctStates = {};
      distinctStates[case1.stateId] = true;
      distinctStates[case2.stateId] = true;
      distinctStates[case3.stateId] = true;
      distinctStates[case4.stateId] = true;

      var allPassed =
        case1.stateId === 'STATE_SPIKE_BONK_OUT' &&
        case2.stateId === 'STATE_JUNK_STALL' &&
        case3.stateId === 'STATE_PRIZE_SHORT_CLEAR' &&
        case4.stateId === 'STATE_ARCH_CROWN_JACKPOT' &&
        Object.keys(distinctStates).length === 4 &&
        chainCase.chainEvents.some(function (ev) {
          return ev.type === 'SPIKE_CLEARED_JUNK' && ev.divertedByPlayer === true;
        });

      return {
        passed: allPassed,
        distinctTerminalStateCount: Object.keys(distinctStates).length,
        cases: [
          { input: [], result: case1 },
          { input: [{ colA: 0, colB: 1, z: 2.6 }], result: case2 },
          { input: [{ colA: 1, colB: 2, z: 5.2 }], result: case3 },
          { input: [{ colA: 1, colB: 3, z: 2.6 }], result: case4 }
        ],
        chainPropagationVerified: chainCase.chainEvents
      };
    };

    return {
      dispose: function () {
        if (animReqId) cancelAnimationFrame(animReqId);
      }
    };
  }

  if (document.readyState === 'loading') {
    window.addEventListener('load', initGame);
  } else {
    initGame();
  }
})();
