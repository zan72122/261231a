/**
 * main.js
 * 「あみだに せんを かきたす 3D」本編モジュール（Three.js r128 完全対応・3D表現全面刷新版）
 * - PMREMGenerator によるプロシージャル IBL（空・夕映え・川面森の照り返し環境マップ）
 * - 明暗コントラストのある太陽光・逆光リムライト・軒下局所提灯灯り・遠景線形フォグ
 * - 断面水深と川底玉石・2層進行波とIBL反射の澄んだ川・水流ストリーク＆橋脚水紋
 * - 蛇行する自然石積み護岸・水際アシ群落・起伏のある川岸苔芝テラス・全オブジェクト完全接地
 * - 画面左（+X）：切妻屋根と3段ひな壇・黒漆飾り皿14枚・特等席を持つ「川辺の景品屋台」＆拾い物木桶
 * - 画面右（-X）：木挽き馬・予備檜角材・焼杉背板・角面取り縦桟6本・釣灯籠6基を持つ「橋大工の組木架台」
 * - あみだ縦棒：Box投影UV木目・U字溝底濃色ライナー・真鍮沓キャップ・0.95mピッチほぞ穴＆真鍮鳩目ソケット
 * - 3樹種（しだれ柳8本・広葉樹22本・針葉樹16本）＋低木68株＋上流水車と遠景朱塗太鼓橋＋里山＋遠景連山
 * - ゲームの核（amidaGraph.js・全ステージ数値・操作・2系統連鎖・2系統蓄積・完全非言語・検証関数）完全維持
 */
(function () {
  'use strict';

  var AmidaGraph = window.AmidaGraph;
  var AmidaTextures = window.AmidaTextures;

  // =========================================================================
  // ステージ定義（無変更で完全維持）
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

  // 第3段階クリア後の継続ウェーブ生成（無変更で完全維持）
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
  // Web Audio 合成サウンド（外部音源なし・文字なし3D半鐘櫓でミュート切替可能）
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
  // 決定論ノイズ・川岸蛇行・地形高さ関数（全オブジェクトの完全接地に使用）
  // =========================================================================
  function detRand(seed) {
    var s = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
  }

  function smooth01(t) {
    var c = t < 0 ? 0 : t > 1 ? 1 : t;
    return c * c * (3 - 2 * c);
  }

  // Z方向に沿った自然な水際ラインの蛇行オフセット（±0.22m 以内）
  function bankMeanderOffset(sideSign, z) {
    return (
      0.15 * Math.sin(z * 0.22 + (sideSign > 0 ? 0.5 : 2.3)) +
      0.07 * Math.cos(z * 0.49 - (sideSign > 0 ? 1.1 : 0.4))
    );
  }

  // 川底断面高さ（流心 x=0 で y≈-1.74m、岸際 |x|=5.3m で y≈-0.94m、|x|>=5.6m で -0.82m）
  function riverbedHeightAt(x, z) {
    var ax = Math.abs(x);
    if (ax >= 5.6) return -0.82;
    var t = 1 - Math.pow(ax / 5.6, 1.85);
    var micro =
      0.032 * Math.sin(x * 1.9 + z * 0.75) + 0.018 * Math.cos(x * 3.3 - z * 1.4);
    return -0.88 - 0.86 * t + micro;
  }

  // 左右岸の連続ハイトフィールド高さ（水際 -0.82m → 護岸斜面 → 平坦テラス 0.0..0.14m → 里山裾 +4.2m）
  function terrainHeightAt(x, z) {
    var sideSign = x >= 0 ? 1 : -1;
    var ax = Math.abs(x);
    var meander = bankMeanderOffset(sideSign, z);
    var waterToe = 5.3 + meander * 0.45;
    var terraceStart = 5.85 + meander;

    if (ax <= waterToe) {
      return -0.82;
    }
    if (ax < terraceStart) {
      var st = smooth01((ax - waterToe) / Math.max(0.2, terraceStart - waterToe));
      return -0.82 + 0.84 * st;
    }
    if (ax <= 10.5) {
      var tt = (ax - terraceStart) / Math.max(1.0, 10.5 - terraceStart);
      // 屋台・組木架台周辺 (|x| 6.5..9.5, z 6.5..12.5) は整地された安定テラス y≈0.04m に落ち着かせる
      var padWeight =
        smooth01(1 - Math.abs(ax - 7.7) / 2.6) * smooth01(1 - Math.abs(z - 9.6) / 4.2);
      var undulation =
        (0.025 + 0.065 * smooth01(tt)) +
        0.028 * Math.sin(z * 0.24 + sideSign * 0.8) * (1 - padWeight * 0.85) +
        0.018 * Math.cos(ax * 0.9 - z * 0.31) * (1 - padWeight * 0.85);
      return undulation * (1 - padWeight) + 0.042 * padWeight;
    }

    var ht = Math.min(1, (ax - 10.5) / 36.8);
    var hillRidge =
      0.55 * Math.sin(z * 0.09 + ax * 0.11 + sideSign) +
      0.32 * Math.cos(z * 0.19 - ax * 0.15) +
      0.18 * Math.sin((x + z) * 0.31);
    return 0.11 + 4.15 * Math.pow(ht, 1.32) + hillRidge * (0.22 + 1.15 * ht);
  }

  // =========================================================================
  // 立体ジオメトリビルダー（Box投影UV正規化・面取り木工・外向きCCW回転体）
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

    function createChamferedBeam(w, h, length, bevel, primaryAxis) {
      var b = bevel || Math.min(w, h) * 0.16;
      var shape = createRoundedRectShape(
        Math.max(0.03, w - b * 1.5),
        Math.max(0.03, h - b * 1.5),
        b
      );
      var geo = new THREE.ExtrudeGeometry(shape, {
        depth: Math.max(0.03, length - b * 2),
        bevelEnabled: true,
        bevelSegments: 4,
        steps: 1,
        bevelSize: b,
        bevelThickness: b
      });
      geo.center();
      var axis = primaryAxis || (w >= length ? 'x' : 'z');
      AmidaTextures.applyBoxProjectedUV(geo, 0.9, 0.45, axis);
      return geo;
    }

    // U字溝付きの縦線木工レール断面（bevelSegments: 5, bevelSize: 0.028 + Box投影UV正規化）
    function createGroovedRailGeo(length) {
      var shape = new THREE.Shape();
      shape.moveTo(-0.22, -0.11);
      shape.lineTo(0.22, -0.11);
      shape.quadraticCurveTo(0.26, -0.11, 0.26, -0.06);
      shape.lineTo(0.26, 0.09);
      shape.quadraticCurveTo(0.26, 0.14, 0.2, 0.14);
      shape.lineTo(0.135, 0.14);
      shape.quadraticCurveTo(0.105, 0.018, 0.0, 0.018);
      shape.quadraticCurveTo(-0.105, 0.018, -0.135, 0.14);
      shape.lineTo(-0.2, 0.14);
      shape.quadraticCurveTo(-0.26, 0.14, -0.26, 0.09);
      shape.lineTo(-0.26, -0.06);
      shape.quadraticCurveTo(-0.26, -0.11, -0.22, -0.11);

      var geo = new THREE.ExtrudeGeometry(shape, {
        depth: length,
        bevelEnabled: true,
        bevelSegments: 5,
        steps: 1,
        bevelSize: 0.028,
        bevelThickness: 0.028
      });
      AmidaTextures.applyBoxProjectedUV(geo, 1.9, 0.32, 'z');
      return geo;
    }

    // 外向き法線（y単調増加）を厳守した回転体（LatheGeometry）による木製ピン／擬宝珠柱
    function createTurnedPostGeo(radius, height) {
      var pts = [new THREE.Vector2(0.002, 0)];
      var segs = 14;
      for (var i = 0; i <= segs; i++) {
        var t = i / segs;
        var y = t * height;
        var profile =
          radius *
          (0.75 +
            0.25 * Math.sin(t * Math.PI * 2.5) +
            (t > 0.78 ? Math.sin(((t - 0.78) / 0.22) * Math.PI) * 0.35 : 0));
        if (i === segs) profile = 0.002;
        pts.push(new THREE.Vector2(Math.max(0.002, profile), y));
      }
      return new THREE.LatheGeometry(pts, 24);
    }

    // 宝珠付き六角灯籠笠屋根（y単調増加で外向き法線保証）
    function createHexLanternRoofGeo(radius, height) {
      var pts = [
        new THREE.Vector2(0.004, 0),
        new THREE.Vector2(radius, 0),
        new THREE.Vector2(radius * 1.04, height * 0.12),
        new THREE.Vector2(radius * 0.72, height * 0.42),
        new THREE.Vector2(radius * 0.32, height * 0.7),
        new THREE.Vector2(radius * 0.14, height * 0.78),
        new THREE.Vector2(radius * 0.2, height * 0.88),
        new THREE.Vector2(0.003, height * 1.04)
      ];
      return new THREE.LatheGeometry(pts, 6);
    }

    // バッファジオメトリ簡易マージ（同一マテリアル複数パーツの結合）
    function mergeGeometries(geos) {
      var totalVerts = 0;
      var nonIndexedList = [];
      for (var i = 0; i < geos.length; i++) {
        var g = geos[i].index ? geos[i].toNonIndexed() : geos[i];
        nonIndexedList.push(g);
        totalVerts += g.attributes.position.count;
      }
      var posArr = new Float32Array(totalVerts * 3);
      var normArr = new Float32Array(totalVerts * 3);
      var uvArr = new Float32Array(totalVerts * 2);
      var offset = 0;

      for (var k = 0; k < nonIndexedList.length; k++) {
        var ng = nonIndexedList[k];
        ng.computeVertexNormals();
        var p = ng.attributes.position;
        var n = ng.attributes.normal;
        var u = ng.attributes.uv;
        for (var v = 0; v < p.count; v++) {
          var o3 = (offset + v) * 3;
          var o2 = (offset + v) * 2;
          posArr[o3] = p.getX(v);
          posArr[o3 + 1] = p.getY(v);
          posArr[o3 + 2] = p.getZ(v);
          normArr[o3] = n ? n.getX(v) : 0;
          normArr[o3 + 1] = n ? n.getY(v) : 1;
          normArr[o3 + 2] = n ? n.getZ(v) : 0;
          uvArr[o2] = u ? u.getX(v) : 0.5;
          uvArr[o2 + 1] = u ? u.getY(v) : 0.5;
        }
        offset += p.count;
      }

      var out = new THREE.BufferGeometry();
      out.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
      out.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
      out.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
      return out;
    }

    // ゴツゴツした自然河原岩・護岸石ジオメトリ生成
    function createNaturalBoulderGeo(radius, detail, seedOffset) {
      var geo = new THREE.IcosahedronGeometry(radius, detail || 2);
      var pos = geo.attributes.position;
      for (var i = 0; i < pos.count; i++) {
        var x = pos.getX(i);
        var y = pos.getY(i);
        var z = pos.getZ(i);
        var n1 = Math.sin(x * 3.7 + seedOffset) * Math.cos(z * 3.4 - seedOffset * 0.7);
        var n2 = Math.sin((x + y * 1.3) * 6.2 + seedOffset * 1.9);
        var flatten = y < 0 ? 0.68 : 0.86;
        var scale = 1.0 + n1 * 0.22 + n2 * 0.08;
        pos.setXYZ(i, x * scale * 1.12, y * scale * flatten, z * scale * 0.98);
      }
      AmidaTextures.applyBoxProjectedUV(geo, 0.85, 0.85, 'z');
      return geo;
    }

    // 水際のアシ・菖蒲5枚ブレード束ジオメトリ生成
    function createReedClumpGeo() {
      var parts = [];
      var bladeConfigs = [
        { ang: 0.0, lean: 0.16, h: 0.78, w: 0.048 },
        { ang: 1.25, lean: 0.28, h: 0.66, w: 0.044 },
        { ang: 2.45, lean: 0.24, h: 0.72, w: 0.046 },
        { ang: 3.75, lean: 0.34, h: 0.56, w: 0.042 },
        { ang: 5.05, lean: 0.26, h: 0.62, w: 0.044 }
      ];

      for (var b = 0; b < bladeConfigs.length; b++) {
        var cfg = bladeConfigs[b];
        var segs = 5;
        var bg = new THREE.PlaneGeometry(cfg.w, cfg.h, 1, segs);
        var pos = bg.attributes.position;
        for (var vi = 0; vi < pos.count; vi++) {
          var lx = pos.getX(vi);
          var ly = pos.getY(vi) + cfg.h * 0.5;
          var t = Math.max(0, Math.min(1, ly / cfg.h));
          var taper = 1 - Math.pow(t, 1.45) * 0.92;
          var bend = Math.pow(t, 1.85) * cfg.lean;
          var wx = lx * taper;
          var wz = bend;
          var rx = wx * Math.cos(cfg.ang) - wz * Math.sin(cfg.ang);
          var rz = wx * Math.sin(cfg.ang) + wz * Math.cos(cfg.ang);
          pos.setXYZ(vi, rx, ly * (1 - cfg.lean * 0.12 * t), rz);
        }
        parts.push(bg);
      }
      return mergeGeometries(parts);
    }

    // 乗算 Contact AO ディスクメッシュ
    function createContactAO(MATS, radiusX, radiusZ, scaleVal) {
      var geo = new THREE.PlaneGeometry(radiusX * 2, (radiusZ || radiusX) * 2);
      var mesh = new THREE.Mesh(geo, MATS.contactAoShadowMat);
      mesh.rotation.x = -Math.PI * 0.5;
      mesh.position.y = 0.012;
      mesh.renderOrder = 1;
      if (scaleVal) {
        mesh.scale.setScalar(scaleVal);
      }
      return mesh;
    }

    // 主人公（からくり姫だるま玉）
    function createHeroCharacter(MATS) {
      var root = new THREE.Group();
      var ao = createContactAO(MATS, 0.52, 0.52);
      root.add(ao);

      var bodyGroup = new THREE.Group();
      root.add(bodyGroup);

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

      var faceGeo = new THREE.SphereGeometry(0.24, 28, 22);
      var faceMesh = new THREE.Mesh(faceGeo, MATS.heroFaceIvoryMat);
      faceMesh.scale.set(0.95, 0.82, 0.65);
      faceMesh.position.set(0, 0.49, 0.19);
      faceMesh.castShadow = true;
      bodyGroup.add(faceMesh);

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

      var crownPts = [
        new THREE.Vector2(0.005, 0),
        new THREE.Vector2(0.16, 0),
        new THREE.Vector2(0.19, 0.12),
        new THREE.Vector2(0.14, 0.14),
        new THREE.Vector2(0.005, 0.14)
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

    // コミカルな丸いトゲ玉
    function createComicalSpikeBall(MATS) {
      var root = new THREE.Group();
      var ao = createContactAO(MATS, 0.54, 0.54);
      root.add(ao);

      var spinGroup = new THREE.Group();
      spinGroup.position.y = 0.42;
      root.add(spinGroup);

      var coreGeo = new THREE.SphereGeometry(0.36, 36, 28);
      var coreMesh = new THREE.Mesh(coreGeo, MATS.spikeBodyPlumMat);
      coreMesh.castShadow = true;
      coreMesh.receiveShadow = true;
      spinGroup.add(coreMesh);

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
        if (dir.z > 0.62 && Math.abs(dir.y) < 0.48) continue;

        var nub = new THREE.Mesh(nubGeo, MATS.spikeNubCreamMat);
        nub.position.copy(dir).multiplyScalar(0.33);
        nub.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        nub.castShadow = true;
        spinGroup.add(nub);
      }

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

    // 景品4種＆ガラクタ3種の立体造形
    function createGoalItemMesh(MATS, kind) {
      var group = new THREE.Group();

      if (kind === 'crown') {
        var basePts = [
          new THREE.Vector2(0.005, 0),
          new THREE.Vector2(0.34, 0),
          new THREE.Vector2(0.38, 0.14),
          new THREE.Vector2(0.43, 0.34),
          new THREE.Vector2(0.35, 0.36),
          new THREE.Vector2(0.005, 0.36)
        ];
        var crownBody = new THREE.Mesh(new THREE.LatheGeometry(basePts, 32), MATS.brassGoldMetalMat);
        crownBody.castShadow = true;
        group.add(crownBody);

        var velvet = new THREE.Mesh(new THREE.SphereGeometry(0.27, 24, 18), MATS.heroBodyLacquerMat);
        velvet.scale.set(1, 0.72, 1);
        velvet.position.y = 0.28;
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
        topJewel.position.y = 0.48;
        group.add(topJewel);
      } else if (kind === 'gem') {
        var cupPts = [
          new THREE.Vector2(0.005, 0),
          new THREE.Vector2(0.24, 0),
          new THREE.Vector2(0.12, 0.08),
          new THREE.Vector2(0.11, 0.2),
          new THREE.Vector2(0.28, 0.28),
          new THREE.Vector2(0.005, 0.28)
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
        var applePts = [];
        for (var j = 0; j <= 20; j++) {
          var t = j / 20;
          var th = t * Math.PI;
          var r = Math.sin(th) * (0.34 + 0.07 * Math.sin(t * Math.PI * 1.8));
          var y = (1 - Math.cos(th)) * 0.28;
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
        var beamGeo = createChamferedBeam(width, 0.16, 0.24, 0.032, 'x');
        var beam = new THREE.Mesh(beamGeo, mat);
        beam.position.set(midX, 0.145, z);
        beam.castShadow = kind !== 'preview';
        beam.receiveShadow = true;
        group.add(beam);

        var postGeo = createTurnedPostGeo(0.085, 0.27);
        var postMat = kind === 'fixed' ? MATS.fixedRungTimberMat : MATS.brassGoldMetalMat;
        var postL = new THREE.Mesh(postGeo, postMat);
        postL.position.set(minX, 0.04, z);
        var postR = new THREE.Mesh(postGeo, postMat);
        postR.position.set(maxX, 0.04, z);
        group.add(postL, postR);

        if (kind !== 'preview') {
          // 浮遊感を防ぐためレール上端面の接触位置のみに小径AOを配置
          var aoL = createContactAO(MATS, 0.22, 0.22);
          aoL.position.set(minX, 0.172, z);
          var aoR = createContactAO(MATS, 0.22, 0.22);
          aoR.position.set(maxX, 0.172, z);
          group.add(aoL, aoR);
        }
      } else {
        var ptsFront = [];
        var ptsBack = [];
        var steps = 20;
        for (var i = 0; i <= steps; i++) {
          var t = i / steps;
          var x = minX + width * t;
          var y = 0.13 + Math.sin(Math.PI * t) * archHeight;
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

        var slatGeo = createChamferedBeam(0.24, 0.07, 0.34, 0.016, 'z');
        var slatCount = Math.max(8, span * 6);
        for (var s = 0; s <= slatCount; s++) {
          var ts = s / slatCount;
          var sx = minX + width * ts;
          var sy = 0.12 + Math.sin(Math.PI * ts) * archHeight;
          var slope = (Math.PI * archHeight * Math.cos(Math.PI * ts)) / width;
          var slat = new THREE.Mesh(slatGeo, mat);
          slat.position.set(sx, sy, z);
          slat.rotation.z = Math.atan(slope);
          slat.castShadow = kind !== 'preview';
          slat.receiveShadow = true;
          group.add(slat);
        }

        var pierGeo = createTurnedPostGeo(0.11, 0.36);
        var pierMat = kind === 'preview' ? mat : MATS.brassGoldMetalMat;
        var pierL = new THREE.Mesh(pierGeo, pierMat);
        pierL.position.set(minX, 0.04, z);
        var pierR = new THREE.Mesh(pierGeo, pierMat);
        pierR.position.set(maxX, 0.04, z);
        var apexFinial = new THREE.Mesh(createTurnedPostGeo(0.075, 0.22), pierMat);
        apexFinial.position.set(midX, 0.15 + archHeight, z + 0.15);
        var apexFinialB = apexFinial.clone();
        apexFinialB.position.z = z - 0.15;
        group.add(pierL, pierR, apexFinial, apexFinialB);

        if (kind !== 'preview') {
          var aoLA = createContactAO(MATS, 0.25, 0.25);
          aoLA.position.set(minX, 0.172, z);
          var aoRA = createContactAO(MATS, 0.25, 0.25);
          aoRA.position.set(maxX, 0.172, z);
          group.add(aoLA, aoRA);
        }
      }

      return group;
    }

    // 対話トリガー（再挑戦太鼓・次段階翡翠ベル）を橋桁にガッチリ固定する木組み鞍型マウント台座
    function createBridgeSaddleMount(MATS) {
      var mount = new THREE.Group();
      var topDeck = new THREE.Mesh(
        createChamferedBeam(1.62, 0.11, 1.24, 0.025, 'x'),
        MATS.boardDeckWalnutMat
      );
      topDeck.position.y = -0.02;
      topDeck.castShadow = true;
      topDeck.receiveShadow = true;
      mount.add(topDeck);

      for (var sx = -1; sx <= 1; sx += 2) {
        var cheekLeg = new THREE.Mesh(
          createChamferedBeam(0.18, 0.28, 1.18, 0.025, 'z'),
          MATS.fixedRungTimberMat
        );
        cheekLeg.position.set(sx * 0.68, -0.14, 0);
        cheekLeg.castShadow = true;
        mount.add(cheekLeg);

        var brassClamp = new THREE.Mesh(
          createChamferedBeam(0.22, 0.08, 0.24, 0.015, 'x'),
          MATS.brassGoldMetalMat
        );
        brassClamp.position.set(sx * 0.68, 0.03, 0);
        mount.add(brassClamp);
      }

      var underCross = new THREE.Mesh(
        createChamferedBeam(1.52, 0.12, 0.22, 0.02, 'x'),
        MATS.fixedRungTimberMat
      );
      underCross.position.set(0, -0.21, 0);
      mount.add(underCross);

      return mount;
    }

    return {
      createChamferedBeam: createChamferedBeam,
      createGroovedRailGeo: createGroovedRailGeo,
      createTurnedPostGeo: createTurnedPostGeo,
      createHexLanternRoofGeo: createHexLanternRoofGeo,
      mergeGeometries: mergeGeometries,
      createNaturalBoulderGeo: createNaturalBoulderGeo,
      createReedClumpGeo: createReedClumpGeo,
      createContactAO: createContactAO,
      createHeroCharacter: createHeroCharacter,
      createComicalSpikeBall: createComicalSpikeBall,
      createGoalItemMesh: createGoalItemMesh,
      createBridgeMeshGroup: createBridgeMeshGroup,
      createBridgeSaddleMount: createBridgeSaddleMount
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
    renderer.setSize(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight
    );
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if ('outputEncoding' in renderer && 'sRGBEncoding' in THREE) {
      renderer.outputEncoding = THREE.sRGBEncoding;
    }
    if ('ACESFilmicToneMapping' in THREE) {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.02;
    }
    container.appendChild(renderer.domElement);

    var scene = new THREE.Scene();
    // 5-1-2. 中景(z<28m)のコントラストを一切濁らせず遠景山並みだけを霞ませる線形フォグ
    scene.fog = new THREE.Fog(0xc6b8a6, 28, 118);

    // 5-1-1. PMREMGenerator によるプロシージャル IBL（水面の空映り・漆・宝石・真鍮の環境反射）
    if (typeof THREE.PMREMGenerator === 'function') {
      var pmrem = new THREE.PMREMGenerator(renderer);
      if (pmrem.compileEquirectangularShader) {
        pmrem.compileEquirectangularShader();
      }
      var envScene = new THREE.Scene();
      var envSphereGeo = new THREE.SphereGeometry(42, 32, 24);
      var ePos = envSphereGeo.attributes.position;
      var eCols = new Float32Array(ePos.count * 3);
      var cZenith = new THREE.Color(0x1b3560);
      var cMidSky = new THREE.Color(0x5889b8);
      var cHorizon = new THREE.Color(0xe8a86e);
      var cGround = new THREE.Color(0x162822);
      var tmpEnvCol = new THREE.Color();

      for (var ei = 0; ei < ePos.count; ei++) {
        var ny = ePos.getY(ei) / 42;
        if (ny >= 0.35) {
          tmpEnvCol.copy(cMidSky).lerp(cZenith, smooth01((ny - 0.35) / 0.65));
        } else if (ny >= -0.02) {
          tmpEnvCol.copy(cHorizon).lerp(cMidSky, smooth01((ny + 0.02) / 0.37));
        } else {
          tmpEnvCol.copy(cGround).lerp(cHorizon, smooth01((ny + 0.42) / 0.4));
        }
        eCols[ei * 3] = tmpEnvCol.r;
        eCols[ei * 3 + 1] = tmpEnvCol.g;
        eCols[ei * 3 + 2] = tmpEnvCol.b;
      }
      envSphereGeo.setAttribute('color', new THREE.BufferAttribute(eCols, 3));
      var envDome = new THREE.Mesh(
        envSphereGeo,
        new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })
      );
      envScene.add(envDome);

      var sunDisc = new THREE.Mesh(
        new THREE.CircleGeometry(4.2, 24),
        new THREE.MeshBasicMaterial({ color: 0xfff0cc, side: THREE.DoubleSide })
      );
      sunDisc.position.set(18, 19, -10);
      sunDisc.lookAt(0, 0, 0);
      envScene.add(sunDisc);

      var envRT = pmrem.fromScene(envScene, 0.04);
      scene.environment = envRT.texture;
      renderer.setRenderTarget(null);
      pmrem.dispose();
    }

    var camera = new THREE.PerspectiveCamera(
      44,
      (container.clientWidth || window.innerWidth) /
        Math.max(1, container.clientHeight || window.innerHeight),
      0.1,
      195
    );

    var texBundle = AmidaTextures.createMaterialLibrary(THREE);
    var MATS = texBundle.mats;
    var waterTexSet = texBundle.waterTextures;

    // -----------------------------------------------------------------------
    // 5-1-2. 明暗差のあるライティング（暗部を残す環境光＋太陽斜光＋逆光リム＋軒下局所提灯灯り）
    // -----------------------------------------------------------------------
    var hemiLight = new THREE.HemisphereLight(0x9ec5f0, 0x1e1812, 0.36);
    scene.add(hemiLight);

    var sunLight = new THREE.DirectionalLight(0xffe2b5, 1.48);
    sunLight.position.set(18, 19, -5.8);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 72;
    sunLight.shadow.camera.left = -15;
    sunLight.shadow.camera.right = 15;
    sunLight.shadow.camera.top = 22;
    sunLight.shadow.camera.bottom = -14;
    sunLight.shadow.bias = -0.00035;
    if ('normalBias' in sunLight.shadow) {
      sunLight.shadow.normalBias = 0.02;
    }
    scene.add(sunLight);
    scene.add(sunLight.target);

    var rimLight = new THREE.DirectionalLight(0x7caae8, 0.34);
    rimLight.position.set(-15, 9, 22);
    scene.add(rimLight);

    var stallEaveLight = new THREE.PointLight(0xffa84c, 0.78, 8.5, 2.0);
    stallEaveLight.position.set(6.85, 2.35, 9.6);
    scene.add(stallEaveLight);

    var workshopEaveLight = new THREE.PointLight(0xffa84c, 0.78, 8.5, 2.0);
    workshopEaveLight.position.set(-6.85, 2.25, 9.6);
    scene.add(workshopEaveLight);

    // 空ドーム（半径150m、40×24分割）
    var skyDome = new THREE.Mesh(new THREE.SphereGeometry(150, 40, 24), MATS.skyGradientDomeMat);
    scene.add(skyDome);

    var dummy = new THREE.Object3D();
    var tmpColor = new THREE.Color();

    // -----------------------------------------------------------------------
    // 5-2-1. 断面水深と頂点カラーを持つ川底（PlaneGeometry 15.6×96）＆河原玉石96個
    // -----------------------------------------------------------------------
    var canalBedGeo = new THREE.PlaneGeometry(15.6, 96, 36, 96);
    canalBedGeo.rotateX(-Math.PI * 0.5);
    canalBedGeo.translate(0, 0, 16);
    var bedPos = canalBedGeo.attributes.position;
    var bedColors = new Float32Array(bedPos.count * 3);
    var colShallowSand = new THREE.Color(0x9e927e);
    var colMidBed = new THREE.Color(0x375654);
    var colDeepBed = new THREE.Color(0x0c242c);

    for (var bvi = 0; bvi < bedPos.count; bvi++) {
      var bx = bedPos.getX(bvi);
      var bz = bedPos.getZ(bvi);
      var by = riverbedHeightAt(bx, bz);
      bedPos.setY(bvi, by);

      var depthNorm = smooth01(Math.abs(bx) / 5.3);
      if (depthNorm < 0.5) {
        tmpColor.copy(colDeepBed).lerp(colMidBed, depthNorm * 2.0);
      } else {
        tmpColor.copy(colMidBed).lerp(colShallowSand, (depthNorm - 0.5) * 2.0);
      }
      bedColors[bvi * 3] = tmpColor.r;
      bedColors[bvi * 3 + 1] = tmpColor.g;
      bedColors[bvi * 3 + 2] = tmpColor.b;
    }
    canalBedGeo.setAttribute('color', new THREE.BufferAttribute(bedColors, 3));
    canalBedGeo.computeVertexNormals();

    var canalBed = new THREE.Mesh(canalBedGeo, MATS.riverbedPebbleMat);
    canalBed.receiveShadow = true;
    scene.add(canalBed);

    // 川底玉石 InstancedMesh（96個：浅瀬〜中深部の川底面に沿って自然な丸石を散布）
    var riverCobbleGeo = new THREE.SphereGeometry(0.26, 16, 12);
    var rcp = riverCobbleGeo.attributes.position;
    for (var rci = 0; rci < rcp.count; rci++) {
      var cx0 = rcp.getX(rci);
      var cy0 = rcp.getY(rci);
      var cz0 = rcp.getZ(rci);
      var warpC =
        1 + 0.16 * Math.sin(cx0 * 8.1 + cz0 * 6.4) + 0.11 * Math.cos(cy0 * 9.2 - cx0 * 5.3);
      rcp.setXYZ(rci, cx0 * warpC * 1.18, cy0 * warpC * 0.62, cz0 * warpC * 0.96);
    }
    riverCobbleGeo.computeVertexNormals();

    var riverbedCobbleMat = MATS.canalStoneWallMat.clone();
    riverbedCobbleMat.color.setHex(0xffffff);
    var riverbedCobblesInst = new THREE.InstancedMesh(riverCobbleGeo, riverbedCobbleMat, 96);
    riverbedCobblesInst.receiveShadow = true;
    var cobblePalette = [0x6e6559, 0x56686e, 0x4b6352, 0x82786a, 0x3f545c];

    for (var cbi = 0; cbi < 96; cbi++) {
      var cbSide = cbi % 2 === 0 ? -1 : 1;
      var cbx = cbSide * (2.15 + detRand(cbi * 7 + 1) * 3.15);
      var cbz = -10 + (cbi / 96) * 52 + (detRand(cbi * 7 + 2) - 0.5) * 1.4;
      var cby = riverbedHeightAt(cbx, cbz) + 0.05;
      var cbs = 0.7 + detRand(cbi * 7 + 3) * 1.2;

      dummy.position.set(cbx, cby, cbz);
      dummy.rotation.set(
        (detRand(cbi * 7 + 4) - 0.5) * 0.35,
        detRand(cbi * 7 + 5) * Math.PI * 2,
        (detRand(cbi * 7 + 6) - 0.5) * 0.35
      );
      dummy.scale.set(cbs, cbs * (0.65 + detRand(cbi + 99) * 0.35), cbs * 0.92);
      dummy.updateMatrix();
      riverbedCobblesInst.setMatrixAt(cbi, dummy.matrix);

      var depthTint = 0.52 + 0.48 * smooth01(Math.abs(cbx) / 5.2);
      tmpColor.setHex(cobblePalette[cbi % cobblePalette.length]).multiplyScalar(depthTint);
      riverbedCobblesInst.setColorAt(cbi, tmpColor);
    }
    riverbedCobblesInst.instanceMatrix.needsUpdate = true;
    if (riverbedCobblesInst.instanceColor) riverbedCobblesInst.instanceColor.needsUpdate = true;
    scene.add(riverbedCobblesInst);

    // -----------------------------------------------------------------------
    // 5-2-2. 川の水面（透明感・深さ頂点カラー・空映り・頂点進行波）＆水流ストリーク・橋脚水紋
    // -----------------------------------------------------------------------
    var waterGeo = new THREE.PlaneGeometry(11.6, 96, 40, 128);
    waterGeo.rotateX(-Math.PI * 0.5);
    waterGeo.translate(0, 0, 16);
    var waterPos = waterGeo.attributes.position;
    var waterBaseXZ = new Float32Array(waterPos.count * 2);
    var waterCols = new Float32Array(waterPos.count * 3);
    var colShallowWater = new THREE.Color(0x3b857c);
    var colMidWater = new THREE.Color(0x1b5964);
    var colDeepWater = new THREE.Color(0x103b47);

    for (var wvi = 0; wvi < waterPos.count; wvi++) {
      var wx = waterPos.getX(wvi);
      var wz = waterPos.getZ(wvi);
      waterBaseXZ[wvi * 2] = wx;
      waterBaseXZ[wvi * 2 + 1] = wz;

      var shoreT = smooth01((Math.abs(wx) - 1.6) / 3.4);
      if (shoreT < 0.5) {
        tmpColor.copy(colDeepWater).lerp(colMidWater, shoreT * 2.0);
      } else {
        tmpColor.copy(colMidWater).lerp(colShallowWater, (shoreT - 0.5) * 2.0);
      }
      waterCols[wvi * 3] = tmpColor.r;
      waterCols[wvi * 3 + 1] = tmpColor.g;
      waterCols[wvi * 3 + 2] = tmpColor.b;
    }
    waterGeo.setAttribute('color', new THREE.BufferAttribute(waterCols, 3));

    var canalWaterMesh = new THREE.Mesh(waterGeo, MATS.canalWaterMat);
    canalWaterMesh.position.y = -0.76;
    canalWaterMesh.receiveShadow = true;
    scene.add(canalWaterMesh);

    // 水流ストリーク36本（+Z下流方向へスクロール循環）＋橋脚水紋泡リング20個（計56個）
    var streakRibbonGeo = new THREE.PlaneGeometry(0.11, 1.0, 1, 4);
    streakRibbonGeo.rotateX(-Math.PI * 0.5);
    var waterStreaksInst = new THREE.InstancedMesh(
      streakRibbonGeo,
      MATS.waterFoamStreakMat.clone(),
      36
    );
    waterStreaksInst.frustumCulled = false;
    var waterStreakStates = [];
    for (var wsi = 0; wsi < 36; wsi++) {
      waterStreakStates.push({
        x: (detRand(wsi * 5 + 11) - 0.5) * 9.6,
        z: -12 + detRand(wsi * 5 + 12) * 54,
        len: 1.4 + detRand(wsi * 5 + 13) * 1.45,
        speed: 1.65 + detRand(wsi * 5 + 14) * 0.95,
        phase: detRand(wsi * 5 + 15) * Math.PI * 2
      });
    }
    scene.add(waterStreaksInst);

    // 橋脚・台座柱が水面を割る下流向きV字水紋リングジオメトリ（20個）
    var wakeShapeGeo = new THREE.RingGeometry(0.32, 0.62, 20, 1, -Math.PI * 0.25, Math.PI * 1.5);
    wakeShapeGeo.rotateX(-Math.PI * 0.5);
    wakeShapeGeo.rotateY(Math.PI);
    var wakeMat = MATS.waterFoamStreakMat.clone();
    wakeMat.opacity = 0.42;
    var pierWakesInst = new THREE.InstancedMesh(wakeShapeGeo, wakeMat, 20);
    pierWakesInst.frustumCulled = false;
    var pierWakeAnchors = [];
    for (var pwi = 0; pwi < 20; pwi++) {
      pierWakeAnchors.push({ x: 0, z: -999, active: false, radiusScale: 1.0 });
    }
    scene.add(pierWakesInst);

    // -----------------------------------------------------------------------
    // 5-2-3. 左右の有機的ハイトフィールド川岸地形・自然石積み護岸148個・水際アシ群160株
    // -----------------------------------------------------------------------
    function buildRiverbankMesh(sideSign) {
      var geo = new THREE.PlaneGeometry(42, 96, 36, 84);
      geo.rotateX(-Math.PI * 0.5);
      geo.translate(sideSign * 26.3, 0, 16);

      var pos = geo.attributes.position;
      var uvs = new Float32Array(pos.count * 2);
      var cols = new Float32Array(pos.count * 3);

      var colWetEdge = new THREE.Color(0x3a4736);
      var colTerraceMoss = new THREE.Color(0xb8c2a6);
      var colStonePath = new THREE.Color(0x9a8f82);
      var colForestSlope = new THREE.Color(0x7c9674);

      for (var i = 0; i < pos.count; i++) {
        var x = pos.getX(i);
        var z = pos.getZ(i);
        var y = terrainHeightAt(x, z);
        pos.setY(i, y);

        // 4.2m 周期で正規化UV設定（リピート潰れ完全解消）
        uvs[i * 2] = x / 4.2;
        uvs[i * 2 + 1] = z / 4.2;

        var ax = Math.abs(x);
        if (y < -0.02 || ax < 6.0) {
          var wetT = smooth01((y + 0.45) / 0.5);
          tmpColor.copy(colWetEdge).lerp(colTerraceMoss, wetT * 0.85);
        } else {
          var hillT = smooth01((ax - 9.8) / 18.0);
          tmpColor.copy(colTerraceMoss).lerp(colForestSlope, hillT);
          // 橋詰アプローチから屋台・工房へ続く踏み分け小道トーン
          var pathDist = Math.abs(ax - 7.1) + Math.max(0, -1.5 - z) * 0.8 + Math.max(0, z - 12.2) * 0.45;
          var pathT = smooth01(1 - pathDist / 1.45) * 0.55;
          if (pathT > 0.01) {
            tmpColor.lerp(colStonePath, pathT);
          }
        }
        cols[i * 3] = tmpColor.r;
        cols[i * 3 + 1] = tmpColor.g;
        cols[i * 3 + 2] = tmpColor.b;
      }

      geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      geo.computeVertexNormals();

      var mesh = new THREE.Mesh(geo, MATS.groundGrassCobbleMat);
      mesh.receiveShadow = true;
      return mesh;
    }

    var bankRightScreen = buildRiverbankMesh(-1);
    var bankLeftScreen = buildRiverbankMesh(1);
    scene.add(bankRightScreen, bankLeftScreen);

    // 自然石積み護岸 InstancedMesh（148個：2種類の変形自然河原岩×74個、蛇行水際2段噛み合わせ積み）
    var boulderGeoA = GeoBuilders.createNaturalBoulderGeo(0.46, 2, 1.3);
    var boulderGeoB = GeoBuilders.createNaturalBoulderGeo(0.44, 2, 4.7);
    var embMatA = MATS.canalStoneWallMat.clone();
    embMatA.color.setHex(0xffffff);
    var embMatB = MATS.canalStoneWallMat.clone();
    embMatB.color.setHex(0xffffff);
    var embankmentInstA = new THREE.InstancedMesh(boulderGeoA, embMatA, 74);
    var embankmentInstB = new THREE.InstancedMesh(boulderGeoB, embMatB, 74);
    embankmentInstA.castShadow = true;
    embankmentInstA.receiveShadow = true;
    embankmentInstB.castShadow = true;
    embankmentInstB.receiveShadow = true;

    for (var eri = 0; eri < 148; eri++) {
      var eSide = eri < 74 ? -1 : 1;
      var localIdx = eri % 74;
      var isUpperTier = localIdx >= 37;
      var slotIdx = localIdx % 37;
      var ez = -11.5 + slotIdx * 1.48 + (isUpperTier ? 0.72 : 0) + (detRand(eri * 3 + 1) - 0.5) * 0.25;
      var meanderE = bankMeanderOffset(eSide, ez);
      var ex =
        eSide *
        ((isUpperTier ? 5.66 : 5.36) + meanderE + (detRand(eri * 3 + 2) - 0.5) * 0.14);
      var ey = isUpperTier
        ? -0.24 + (detRand(eri * 3 + 3) - 0.5) * 0.08
        : -0.66 + (detRand(eri * 3 + 4) - 0.5) * 0.07;

      var sxE = 0.72 + detRand(eri * 5 + 1) * 0.68;
      var syE = 0.65 + detRand(eri * 5 + 2) * 0.52;
      var szE = 0.78 + detRand(eri * 5 + 3) * 0.65;

      dummy.position.set(ex, ey, ez);
      dummy.rotation.set(
        (detRand(eri * 5 + 4) - 0.5) * 0.35,
        detRand(eri * 5 + 5) * Math.PI * 2,
        (detRand(eri * 5 + 6) - 0.5) * 0.35
      );
      dummy.scale.set(sxE, syE, szE);
      dummy.updateMatrix();

      if (isUpperTier) {
        var dryMix = detRand(eri + 301);
        tmpColor.setRGB(
          0.56 + dryMix * 0.22,
          0.58 + dryMix * 0.2,
          0.52 + dryMix * 0.18
        );
      } else {
        // 水面に半分浸かる濡れた暗色岩
        var wetMix = detRand(eri + 401);
        tmpColor.setRGB(
          0.26 + wetMix * 0.12,
          0.29 + wetMix * 0.13,
          0.27 + wetMix * 0.11
        );
      }

      var targetInst = eri % 2 === 0 ? embankmentInstA : embankmentInstB;
      var subIdx = (eri / 2) | 0;
      targetInst.setMatrixAt(subIdx, dummy.matrix);
      targetInst.setColorAt(subIdx, tmpColor);
    }
    embankmentInstA.instanceMatrix.needsUpdate = true;
    embankmentInstB.instanceMatrix.needsUpdate = true;
    if (embankmentInstA.instanceColor) embankmentInstA.instanceColor.needsUpdate = true;
    if (embankmentInstB.instanceColor) embankmentInstB.instanceColor.needsUpdate = true;
    scene.add(embankmentInstA, embankmentInstB);

    // 水際のアシ・菖蒲・川草群落 InstancedMesh（160株：粗密のある群生クラスタ）
    var reedClumpGeo = GeoBuilders.createReedClumpGeo();
    var reedMat = MATS.treeFoliageMossMat.clone();
    reedMat.color.setHex(0xffffff);
    var watersideReedsInst = new THREE.InstancedMesh(reedClumpGeo, reedMat, 160);
    watersideReedsInst.castShadow = true;
    watersideReedsInst.receiveShadow = true;

    // 自然な粗密を作る群生パッチ中心リスト
    var reedPatches = [
      { side: 1, z: -2.2 },
      { side: -1, z: -1.8 },
      { side: 1, z: 3.4 },
      { side: -1, z: 7.2 },
      { side: 1, z: 12.8 },
      { side: -1, z: 15.6 },
      { side: 1, z: 20.4 },
      { side: -1, z: 23.8 },
      { side: 1, z: 29.5 },
      { side: -1, z: 31.5 }
    ];

    for (var rdi = 0; rdi < 160; rdi++) {
      var patch = reedPatches[rdi % reedPatches.length];
      var rz = patch.z + (detRand(rdi * 4 + 1) - 0.5) * 3.8;
      var rMeander = bankMeanderOffset(patch.side, rz);
      var rx = patch.side * (5.12 + rMeander + detRand(rdi * 4 + 2) * 0.96);
      var ry = Math.max(-0.78, terrainHeightAt(rx, rz) - 0.04);
      var rScale = 0.72 + detRand(rdi * 4 + 3) * 0.68;

      dummy.position.set(rx, ry, rz);
      dummy.rotation.set(0, detRand(rdi * 4 + 4) * Math.PI * 2, (detRand(rdi + 9) - 0.5) * 0.14);
      dummy.scale.set(rScale, rScale * (0.85 + detRand(rdi + 21) * 0.45), rScale);
      dummy.updateMatrix();
      watersideReedsInst.setMatrixAt(rdi, dummy.matrix);

      var gTint = detRand(rdi + 501);
      tmpColor.setRGB(
        0.22 + gTint * 0.2,
        0.42 + gTint * 0.24,
        0.19 + gTint * 0.12
      );
      watersideReedsInst.setColorAt(rdi, tmpColor);
    }
    watersideReedsInst.instanceMatrix.needsUpdate = true;
    if (watersideReedsInst.instanceColor) watersideReedsInst.instanceColor.needsUpdate = true;
    scene.add(watersideReedsInst);

    // 5-5-3. 前景フレーミング：手前両岸の自然巨石（初期カメラ視点の左右下隅を締める）
    var fgRockCoords = [
      { x: 7.25, z: -2.55, s: 1.45 },
      { x: 8.15, z: -1.65, s: 1.05 },
      { x: -7.35, z: -2.45, s: 1.4 },
      { x: -8.2, z: -1.55, s: 1.02 }
    ];
    for (var fri = 0; fri < fgRockCoords.length; fri++) {
      var frc = fgRockCoords[fri];
      var fgRock = new THREE.Mesh(
        fri % 2 === 0 ? boulderGeoA : boulderGeoB,
        MATS.canalStoneWallMat
      );
      var fry = terrainHeightAt(frc.x, frc.z);
      fgRock.position.set(frc.x, fry + 0.18, frc.z);
      fgRock.scale.set(frc.s * 1.25, frc.s * 0.85, frc.s);
      fgRock.rotation.y = fri * 1.3;
      fgRock.castShadow = true;
      fgRock.receiveShadow = true;
      scene.add(fgRock);

      var fgRockAo = GeoBuilders.createContactAO(MATS, frc.s * 0.72, frc.s * 0.62);
      fgRockAo.position.set(frc.x, fry + 0.02, frc.z);
      scene.add(fgRockAo);
    }

    // -----------------------------------------------------------------------
    // 5-5-1. 3樹種（しだれ柳8本・広葉樹22本・針葉樹16本＝計46本）＋低木68株
    // -----------------------------------------------------------------------
    var treeGroundAoMat = MATS.contactAoShadowMat.clone();
    var treeGroundAoInst = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(2.6, 2.6),
      treeGroundAoMat,
      46
    );
    var aoTreeCounter = 0;

    // 樹種1：水辺のしだれ柳（8本、屋台・組木架台の前後を優雅に縁取る水辺配置）
    var willowSpecs = [
      { x: 7.4, z: 3.2, lean: -1, s: 1.02 },
      { x: 8.6, z: 16.2, lean: -1, s: 1.12 },
      { x: 7.8, z: 22.8, lean: -1, s: 0.98 },
      { x: 8.4, z: 28.4, lean: -1, s: 1.08 },
      { x: -8.1, z: 15.6, lean: 1, s: 1.08 },
      { x: -7.5, z: 21.4, lean: 1, s: 0.96 },
      { x: -8.4, z: 26.8, lean: 1, s: 1.14 },
      { x: -7.6, z: -2.2, lean: 1, s: 0.92 }
    ];

    var willowTrunkMat = MATS.treeTrunkBarkMat.clone();
    willowTrunkMat.color.setHex(0x8c735a);

    // 柳の垂れ下がる細長い紡錘葉房ジオメトリ（8本×8房＝64インスタンス）
    var willowFrondGeo = new THREE.SphereGeometry(0.36, 12, 14);
    var wfp = willowFrondGeo.attributes.position;
    for (var wfi = 0; wfi < wfp.count; wfi++) {
      var wx0 = wfp.getX(wfi);
      var wy0 = wfp.getY(wfi);
      var wz0 = wfp.getZ(wfi);
      var normY = (wy0 + 0.36) / 0.72; // 0=下端, 1=上端
      var spindle = Math.sin(Math.pow(normY, 0.75) * Math.PI) * 1.05 + 0.08;
      var flutter = 0.08 * Math.sin(normY * 7.0);
      wfp.setXYZ(wfi, wx0 * spindle + flutter, (normY - 0.85) * 2.15, wz0 * spindle);
    }
    willowFrondGeo.computeVertexNormals();

    var willowFoliageMat = MATS.treeFoliageMossMat.clone();
    willowFoliageMat.color.setHex(0xffffff);
    var willowFoliageInst = new THREE.InstancedMesh(willowFrondGeo, willowFoliageMat, 64);
    willowFoliageInst.castShadow = true;
    willowFoliageInst.receiveShadow = true;

    for (var wi = 0; wi < willowSpecs.length; wi++) {
      var ws = willowSpecs[wi];
      var wyBase = terrainHeightAt(ws.x, ws.z);
      var wGrp = new THREE.Group();
      wGrp.position.set(ws.x, wyBase - 0.08, ws.z);

      var trunkCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(ws.lean * 0.32 * ws.s, 1.15 * ws.s, 0.08),
        new THREE.Vector3(ws.lean * 0.78 * ws.s, 2.35 * ws.s, -0.06),
        new THREE.Vector3(ws.lean * 1.08 * ws.s, 3.05 * ws.s, 0.1)
      ]);
      var wTrunk = new THREE.Mesh(
        new THREE.TubeGeometry(trunkCurve, 16, 0.17 * ws.s, 10, false),
        willowTrunkMat
      );
      wTrunk.castShadow = true;
      wGrp.add(wTrunk);

      var branchTips = [
        new THREE.Vector3(ws.lean * 1.65 * ws.s, 3.35 * ws.s, -0.65 * ws.s),
        new THREE.Vector3(ws.lean * 1.82 * ws.s, 3.45 * ws.s, 0.55 * ws.s),
        new THREE.Vector3(ws.lean * 0.55 * ws.s, 3.5 * ws.s, 0.75 * ws.s)
      ];
      for (var wb = 0; wb < 3; wb++) {
        var bCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(ws.lean * 0.72 * ws.s, 2.25 * ws.s, 0),
          branchTips[wb].clone().lerp(new THREE.Vector3(ws.lean * 0.9, 3.1, 0), 0.4),
          branchTips[wb]
        ]);
        var brMesh = new THREE.Mesh(
          new THREE.TubeGeometry(bCurve, 10, 0.085 * ws.s, 8, false),
          willowTrunkMat
        );
        brMesh.castShadow = true;
        wGrp.add(brMesh);
      }
      scene.add(wGrp);

      dummy.position.set(ws.x, wyBase + 0.025, ws.z);
      dummy.rotation.set(-Math.PI * 0.5, 0, 0);
      dummy.scale.set(ws.s * 1.15, ws.s * 1.15, 1);
      dummy.updateMatrix();
      treeGroundAoInst.setMatrixAt(aoTreeCounter++, dummy.matrix);

      for (var wf = 0; wf < 8; wf++) {
        var fAng = (wf / 8) * Math.PI * 2 + wi * 0.5;
        var fRad = (0.55 + (wf % 3) * 0.38) * ws.s;
        var fx = ws.x + ws.lean * 1.15 * ws.s + Math.cos(fAng) * fRad;
        var fz = ws.z + Math.sin(fAng) * fRad;
        var fy = wyBase + (3.15 + (wf % 2) * 0.35) * ws.s;

        dummy.position.set(fx, fy, fz);
        dummy.rotation.set(0, fAng, ws.lean * 0.08);
        dummy.scale.set(
          (0.85 + (wf % 3) * 0.18) * ws.s,
          (0.9 + detRand(wi * 11 + wf) * 0.35) * ws.s,
          (0.85 + (wf % 2) * 0.2) * ws.s
        );
        dummy.updateMatrix();
        var wfIdx = wi * 8 + wf;
        willowFoliageInst.setMatrixAt(wfIdx, dummy.matrix);

        var wHue = detRand(wfIdx + 701);
        tmpColor.setRGB(
          0.31 + wHue * 0.11,
          0.5 + wHue * 0.12,
          0.27 + wHue * 0.08
        );
        willowFoliageInst.setColorAt(wfIdx, tmpColor);
      }
    }
    willowFoliageInst.instanceMatrix.needsUpdate = true;
    if (willowFoliageInst.instanceColor) willowFoliageInst.instanceColor.needsUpdate = true;
    scene.add(willowFoliageInst);

    // 樹種2：庭園広葉樹・モミジ／ケヤキ（22本：根張り＋二股枝幹＋非対称葉塊6房×22＝132個）
    var forkTrunkParts = [];
    var mainStemPts = [
      new THREE.Vector2(0.01, 0),
      new THREE.Vector2(0.36, 0),
      new THREE.Vector2(0.22, 0.45),
      new THREE.Vector2(0.18, 1.55),
      new THREE.Vector2(0.01, 1.65)
    ];
    forkTrunkParts.push(new THREE.LatheGeometry(mainStemPts, 14));
    var forkCurveL = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 1.35, 0),
      new THREE.Vector3(-0.35, 1.95, 0.15),
      new THREE.Vector3(-0.72, 2.45, 0.28)
    ]);
    var forkCurveR = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 1.3, 0),
      new THREE.Vector3(0.38, 1.9, -0.18),
      new THREE.Vector3(0.75, 2.5, -0.25)
    ]);
    forkTrunkParts.push(new THREE.TubeGeometry(forkCurveL, 8, 0.105, 8, false));
    forkTrunkParts.push(new THREE.TubeGeometry(forkCurveR, 8, 0.1, 8, false));
    var broadleafTrunkGeo = GeoBuilders.mergeGeometries(forkTrunkParts);

    // 非対称ノイズ変形＋上下陰影頂点カラー付き広葉樹葉塊ジオメトリ
    var broadleafPuffGeo = new THREE.IcosahedronGeometry(0.92, 2);
    var bpp = broadleafPuffGeo.attributes.position;
    var bpCols = new Float32Array(bpp.count * 3);
    for (var bpi = 0; bpi < bpp.count; bpi++) {
      var px0 = bpp.getX(bpi);
      var py0 = bpp.getY(bpi);
      var pz0 = bpp.getZ(bpi);
      var puffWarp =
        1 +
        0.21 * Math.sin(px0 * 3.8 + py0 * 2.9) +
        0.15 * Math.cos(pz0 * 4.4 - px0 * 3.1);
      var finalY = py0 * puffWarp * 0.78;
      bpp.setXYZ(bpi, px0 * puffWarp * 1.15, finalY, pz0 * puffWarp * 1.08);

      // 葉塊の下側に深い日陰色、上側に陽だまりハイライトを乗せる
      var sunShade = 0.56 + 0.58 * smooth01((finalY + 0.75) / 1.5);
      bpCols[bpi * 3] = sunShade;
      bpCols[bpi * 3 + 1] = sunShade;
      bpCols[bpi * 3 + 2] = sunShade * 0.96;
    }
    broadleafPuffGeo.setAttribute('color', new THREE.BufferAttribute(bpCols, 3));
    broadleafPuffGeo.computeVertexNormals();

    var blTrunkMat = MATS.treeTrunkBarkMat.clone();
    blTrunkMat.color.setHex(0xffffff);
    var blCrownMat = MATS.treeFoliageMossMat.clone();
    blCrownMat.color.setHex(0xffffff);
    blCrownMat.vertexColors = true;

    var broadleafTrunksInst = new THREE.InstancedMesh(broadleafTrunkGeo, blTrunkMat, 22);
    var broadleafCrownsInst = new THREE.InstancedMesh(broadleafPuffGeo, blCrownMat, 132);
    broadleafTrunksInst.castShadow = true;
    broadleafCrownsInst.castShadow = true;
    broadleafCrownsInst.receiveShadow = true;

    var puffOffsets = [
      { x: -0.75, y: 2.45, z: 0.25, s: 1.05 },
      { x: 0.78, y: 2.52, z: -0.22, s: 1.02 },
      { x: 0.0, y: 2.98, z: 0.05, s: 1.16 },
      { x: -0.35, y: 2.68, z: -0.62, s: 0.9 },
      { x: 0.42, y: 2.62, z: 0.58, s: 0.92 },
      { x: 0.08, y: 2.25, z: -0.05, s: 0.88 }
    ];

    for (var bti = 0; bti < 22; bti++) {
      var btSide = bti % 2 === 0 ? -1 : 1;
      var clusterIdx = (bti / 2) | 0;
      var btx = btSide * (11.2 + detRand(bti * 9 + 1) * 10.6);
      var btz = -3.5 + clusterIdx * 3.8 + (detRand(bti * 9 + 2) - 0.5) * 2.6;
      var bty = terrainHeightAt(btx, btz);
      var btScale = 0.88 + detRand(bti * 9 + 3) * 0.48;
      var btYaw = detRand(bti * 9 + 4) * Math.PI * 2;

      dummy.position.set(btx, bty - 0.08, btz);
      dummy.rotation.set(0, btYaw, 0);
      dummy.scale.set(btScale, btScale, btScale);
      dummy.updateMatrix();
      broadleafTrunksInst.setMatrixAt(bti, dummy.matrix);

      var bkShade = 0.75 + detRand(bti + 811) * 0.35;
      tmpColor.setRGB(0.55 * bkShade, 0.42 * bkShade, 0.32 * bkShade);
      broadleafTrunksInst.setColorAt(bti, tmpColor);

      dummy.position.set(btx, bty + 0.025, btz);
      dummy.rotation.set(-Math.PI * 0.5, 0, 0);
      dummy.scale.set(btScale * 1.25, btScale * 1.25, 1);
      dummy.updateMatrix();
      treeGroundAoInst.setMatrixAt(aoTreeCounter++, dummy.matrix);

      // 約2割を紅葉モミジ差し色(#8f5328〜#a85f2c)、残りを深緑(#234827)〜若葉色(#497837)にする
      var isMapleAutumn = bti === 3 || bti === 8 || bti === 13 || bti === 17 || bti === 20;
      var cosY = Math.cos(btYaw);
      var sinY = Math.sin(btYaw);

      for (var pfi = 0; pfi < 6; pfi++) {
        var po = puffOffsets[pfi];
        var rxP = (po.x * cosY - po.z * sinY) * btScale;
        var rzP = (po.x * sinY + po.z * cosY) * btScale;
        var pIdx = bti * 6 + pfi;

        dummy.position.set(btx + rxP, bty + po.y * btScale, btz + rzP);
        dummy.rotation.set(
          (detRand(pIdx + 1) - 0.5) * 0.4,
          btYaw + pfi * 0.9,
          (detRand(pIdx + 2) - 0.5) * 0.4
        );
        var ps = btScale * po.s * (0.9 + detRand(pIdx + 3) * 0.24);
        dummy.scale.set(ps, ps * 0.86, ps);
        dummy.updateMatrix();
        broadleafCrownsInst.setMatrixAt(pIdx, dummy.matrix);

        var vRand = detRand(pIdx + 901);
        if (isMapleAutumn) {
          tmpColor.setRGB(
            0.58 + vRand * 0.16,
            0.3 + vRand * 0.12,
            0.14 + vRand * 0.06
          );
        } else if (bti % 3 === 0) {
          tmpColor.setRGB(
            0.15 + vRand * 0.08,
            0.31 + vRand * 0.1,
            0.16 + vRand * 0.06
          );
        } else {
          tmpColor.setRGB(
            0.26 + vRand * 0.11,
            0.46 + vRand * 0.12,
            0.2 + vRand * 0.07
          );
        }
        broadleafCrownsInst.setColorAt(pIdx, tmpColor);
      }
    }
    broadleafTrunksInst.instanceMatrix.needsUpdate = true;
    broadleafCrownsInst.instanceMatrix.needsUpdate = true;
    if (broadleafTrunksInst.instanceColor) broadleafTrunksInst.instanceColor.needsUpdate = true;
    if (broadleafCrownsInst.instanceColor) broadleafCrownsInst.instanceColor.needsUpdate = true;
    scene.add(broadleafTrunksInst, broadleafCrownsInst);

    // 樹種3：遠景の杉・檜針葉樹（16本：4段の傘状波打ちフリル葉層）
    var coniferTierParts = [];
    for (var cTier = 0; cTier < 4; cTier++) {
      var tierR = 1.35 - cTier * 0.24;
      var tierH = 1.35 - cTier * 0.12;
      var cone = new THREE.ConeGeometry(tierR, tierH, 16, 2, false);
      var cp = cone.attributes.position;
      for (var cvi = 0; cvi < cp.count; cvi++) {
        var cx1 = cp.getX(cvi);
        var cy1 = cp.getY(cvi);
        var cz1 = cp.getZ(cvi);
        var angC = Math.atan2(cz1, cx1);
        var frill = cy1 < 0 ? 1 + 0.16 * Math.sin(angC * 7 + cTier) : 1;
        cp.setXYZ(cvi, cx1 * frill, cy1 + 1.35 + cTier * 0.82, cz1 * frill);
      }
      coniferTierParts.push(cone);
    }
    var coniferCrownGeo = GeoBuilders.mergeGeometries(coniferTierParts);
    var ccp = coniferCrownGeo.attributes.position;
    var ccCols = new Float32Array(ccp.count * 3);
    for (var cci = 0; cci < ccp.count; cci++) {
      var cyShade = 0.58 + 0.46 * smooth01((ccp.getY(cci) - 0.7) / 3.8);
      ccCols[cci * 3] = cyShade;
      ccCols[cci * 3 + 1] = cyShade;
      ccCols[cci * 3 + 2] = cyShade;
    }
    coniferCrownGeo.setAttribute('color', new THREE.BufferAttribute(ccCols, 3));

    var coniferTrunkMat = MATS.treeTrunkBarkMat.clone();
    coniferTrunkMat.color.setHex(0x694e3b);
    var coniferCrownMat = MATS.treeFoliageMossMat.clone();
    coniferCrownMat.color.setHex(0xffffff);
    coniferCrownMat.vertexColors = true;

    var coniferTrunksInst = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.11, 0.24, 2.2, 10),
      coniferTrunkMat,
      16
    );
    var coniferCrownsInst = new THREE.InstancedMesh(coniferCrownGeo, coniferCrownMat, 16);
    coniferCrownsInst.castShadow = true;

    for (var cni = 0; cni < 16; cni++) {
      var cnSide = cni % 2 === 0 ? -1 : 1;
      var cnx = cnSide * (14.5 + detRand(cni * 6 + 1) * 19.5);
      var cnz = 22.0 + (cni / 16) * 34.0 + (detRand(cni * 6 + 2) - 0.5) * 4.0;
      var cny = terrainHeightAt(cnx, cnz);
      var cns = 1.05 + detRand(cni * 6 + 3) * 0.55;

      dummy.position.set(cnx, cny + 0.9 * cns, cnz);
      dummy.rotation.set(0, cni * 1.1, 0);
      dummy.scale.set(cns, cns, cns);
      dummy.updateMatrix();
      coniferTrunksInst.setMatrixAt(cni, dummy.matrix);

      dummy.position.set(cnx, cny, cnz);
      dummy.rotation.set(0, cni * 1.7, 0);
      dummy.scale.set(cns, cns * (1.0 + detRand(cni + 44) * 0.22), cns);
      dummy.updateMatrix();
      coniferCrownsInst.setMatrixAt(cni, dummy.matrix);

      var cnTone = detRand(cni + 1001);
      tmpColor.setRGB(
        0.11 + cnTone * 0.06,
        0.24 + cnTone * 0.09,
        0.18 + cnTone * 0.07
      );
      coniferCrownsInst.setColorAt(cni, tmpColor);

      dummy.position.set(cnx, cny + 0.025, cnz);
      dummy.rotation.set(-Math.PI * 0.5, 0, 0);
      dummy.scale.set(cns * 1.1, cns * 1.1, 1);
      dummy.updateMatrix();
      treeGroundAoInst.setMatrixAt(aoTreeCounter++, dummy.matrix);
    }
    coniferTrunksInst.instanceMatrix.needsUpdate = true;
    coniferCrownsInst.instanceMatrix.needsUpdate = true;
    if (coniferCrownsInst.instanceColor) coniferCrownsInst.instanceColor.needsUpdate = true;
    treeGroundAoInst.instanceMatrix.needsUpdate = true;
    scene.add(coniferTrunksInst, coniferCrownsInst, treeGroundAoInst);

    // 岸辺・木陰の低木＆シダ丸茂み InstancedMesh（68株）
    var shrubGeo = new THREE.IcosahedronGeometry(0.54, 2);
    var shp = shrubGeo.attributes.position;
    var shCols = new Float32Array(shp.count * 3);
    for (var shi = 0; shi < shp.count; shi++) {
      var sx0 = shp.getX(shi);
      var sy0 = shp.getY(shi);
      var sz0 = shp.getZ(shi);
      var lobe = 1 + 0.24 * Math.sin(sx0 * 6.5) * Math.cos(sz0 * 6.5);
      var sy1 = Math.max(-0.18, sy0 * 0.68) * lobe + 0.18;
      shp.setXYZ(shi, sx0 * lobe * 1.22, sy1, sz0 * lobe * 1.16);
      var shShade = 0.52 + 0.55 * smooth01(sy1 / 0.72);
      shCols[shi * 3] = shShade;
      shCols[shi * 3 + 1] = shShade;
      shCols[shi * 3 + 2] = shShade;
    }
    shrubGeo.setAttribute('color', new THREE.BufferAttribute(shCols, 3));
    shrubGeo.computeVertexNormals();

    var shrubMat = MATS.treeFoliageMossMat.clone();
    shrubMat.color.setHex(0xffffff);
    shrubMat.vertexColors = true;
    var understoryShrubsInst = new THREE.InstancedMesh(shrubGeo, shrubMat, 68);
    understoryShrubsInst.castShadow = true;
    understoryShrubsInst.receiveShadow = true;

    for (var sbi = 0; sbi < 68; sbi++) {
      var sbSide = sbi % 2 === 0 ? -1 : 1;
      var sbx = sbSide * (6.35 + detRand(sbi * 5 + 1) * 11.5);
      var sbz = -4.5 + (sbi / 68) * 42.0 + (detRand(sbi * 5 + 2) - 0.5) * 1.8;
      // 屋台・組木架台の正面は避けて背面・脇へ回す
      if (Math.abs(Math.abs(sbx) - 7.5) < 2.2 && sbz > 6.5 && sbz < 12.6) {
        sbx = sbSide * (10.1 + detRand(sbi + 77) * 2.2);
      }
      var sby = terrainHeightAt(sbx, sbz);
      var sbs = 0.65 + detRand(sbi * 5 + 3) * 0.65;

      dummy.position.set(sbx, sby - 0.04, sbz);
      dummy.rotation.set(0, detRand(sbi * 5 + 4) * Math.PI * 2, 0);
      dummy.scale.set(sbs, sbs * (0.75 + detRand(sbi + 15) * 0.35), sbs);
      dummy.updateMatrix();
      understoryShrubsInst.setMatrixAt(sbi, dummy.matrix);

      var sbHue = detRand(sbi + 1101);
      tmpColor.setRGB(
        0.16 + sbHue * 0.16,
        0.34 + sbHue * 0.18,
        0.15 + sbHue * 0.09
      );
      understoryShrubsInst.setColorAt(sbi, tmpColor);
    }
    understoryShrubsInst.instanceMatrix.needsUpdate = true;
    if (understoryShrubsInst.instanceColor) understoryShrubsInst.instanceColor.needsUpdate = true;
    scene.add(understoryShrubsInst);

    // -----------------------------------------------------------------------
    // 5-5-2. 背景の3層ランドスケープ（①上流水車と遠景朱塗太鼓橋 ②里山連続尾根 ③遠景2層山脈）
    // -----------------------------------------------------------------------
    // ①-A 上流正面の遠景朱塗り木造太鼓橋（z = 37m、スパン13m、アーチ高2.4m、擬宝珠欄干付き）
    var upstreamBridgeGroup = new THREE.Group();
    upstreamBridgeGroup.position.set(0, -0.15, 37.0);
    scene.add(upstreamBridgeGroup);

    var ubSpan = 13.2;
    var ubArchH = 2.4;
    for (var ubSide = -1; ubSide <= 1; ubSide += 2) {
      var ubAbut = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(2.4, 2.1, 2.6, 0.12, 'x'),
        MATS.canalStoneWallMat
      );
      ubAbut.position.set(ubSide * 6.5, -0.55, 0);
      upstreamBridgeGroup.add(ubAbut);
    }

    var ubDeckPtsF = [];
    var ubDeckPtsB = [];
    var ubRailPtsF = [];
    var ubRailPtsB = [];
    for (var ubi = 0; ubi <= 24; ubi++) {
      var ubt = ubi / 24;
      var ubx = -ubSpan * 0.5 + ubSpan * ubt;
      var uby = 0.25 + Math.sin(Math.PI * ubt) * ubArchH;
      ubDeckPtsF.push(new THREE.Vector3(ubx, uby, -0.85));
      ubDeckPtsB.push(new THREE.Vector3(ubx, uby, 0.85));
      ubRailPtsF.push(new THREE.Vector3(ubx, uby + 0.72, -0.85));
      ubRailPtsB.push(new THREE.Vector3(ubx, uby + 0.72, 0.85));
    }
    upstreamBridgeGroup.add(
      new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ubDeckPtsF), 28, 0.14, 10, false),
        MATS.playerArchBridgeMat
      ),
      new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ubDeckPtsB), 28, 0.14, 10, false),
        MATS.playerArchBridgeMat
      ),
      new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ubRailPtsF), 28, 0.08, 8, false),
        MATS.playerArchBridgeMat
      ),
      new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ubRailPtsB), 28, 0.08, 8, false),
        MATS.playerArchBridgeMat
      )
    );

    var ubPlankGeo = GeoBuilders.createChamferedBeam(0.56, 0.11, 1.72, 0.02, 'z');
    var ubPostGeo = GeoBuilders.createTurnedPostGeo(0.09, 0.86);
    for (var ubs = 0; ubs <= 20; ubs++) {
      var ust = ubs / 20;
      var usx = -ubSpan * 0.5 + ubSpan * ust;
      var usy = 0.25 + Math.sin(Math.PI * ust) * ubArchH;
      var usSlope = (Math.PI * ubArchH * Math.cos(Math.PI * ust)) / ubSpan;
      var uPlank = new THREE.Mesh(ubPlankGeo, MATS.boardDeckWalnutMat);
      uPlank.position.set(usx, usy, 0);
      uPlank.rotation.z = Math.atan(usSlope);
      upstreamBridgeGroup.add(uPlank);

      if (ubs % 4 === 0) {
        for (var rSide = -1; rSide <= 1; rSide += 2) {
          var giboshi = new THREE.Mesh(ubPostGeo, MATS.playerArchBridgeMat);
          giboshi.position.set(usx, usy, rSide * 0.85);
          var capB = new THREE.Mesh(
            new THREE.SphereGeometry(0.11, 12, 10),
            MATS.brassGoldMetalMat
          );
          capB.position.set(usx, usy + 0.88, rSide * 0.85);
          upstreamBridgeGroup.add(giboshi, capB);
        }
      }
    }

    // ①-B 左岸奥の木造水車と石組み小堰（x = +7.8m, z = 33.0m、直径3.2m・羽根12枚・毎フレーム回転）
    var watermillSite = new THREE.Group();
    watermillSite.position.set(6.85, -0.1, 33.0);
    watermillSite.rotation.y = 0.18;
    scene.add(watermillSite);

    // 水車小屋の石組み基礎＆小堰
    var millFoundation = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(2.8, 1.9, 3.8, 0.14, 'z'),
      MATS.canalStoneWallMat
    );
    millFoundation.position.set(1.65, -0.25, 0);
    millFoundation.castShadow = true;
    watermillSite.add(millFoundation);

    var millHutBody = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(2.2, 1.85, 2.8, 0.06, 'z'),
      MATS.boardDeckWalnutMat
    );
    millHutBody.position.set(1.85, 1.45, 0);
    millHutBody.castShadow = true;
    var millRoofL = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(1.65, 0.12, 3.3, 0.03, 'z'),
      MATS.darkRoofSlateLacquerMat
    );
    millRoofL.position.set(1.25, 2.62, 0);
    millRoofL.rotation.z = 0.46;
    var millRoofR = millRoofL.clone();
    millRoofR.position.x = 2.45;
    millRoofR.rotation.z = -0.46;
    watermillSite.add(millHutBody, millRoofL, millRoofR);

    // 川を一部せき止めて水車へ導水する石組み小堰
    for (var wri = 0; wri < 7; wri++) {
      var weirRock = new THREE.Mesh(boulderGeoA, MATS.wetWaterlineStoneMat);
      weirRock.position.set(-0.2 - wri * 0.62, -0.62 + (wri % 2) * 0.06, -1.5 + wri * 0.22);
      weirRock.scale.set(1.15, 0.72, 0.95);
      watermillSite.add(weirRock);
    }

    var waterwheelRotor = new THREE.Group();
    waterwheelRotor.position.set(0.15, 0.72, 0);
    watermillSite.add(waterwheelRotor);

    var wheelRadius = 1.6;
    for (var wrSide = -1; wrSide <= 1; wrSide += 2) {
      var rimRing = new THREE.Mesh(
        new THREE.TorusGeometry(wheelRadius, 0.075, 10, 28),
        MATS.boardDeckWalnutMat
      );
      rimRing.rotation.y = Math.PI * 0.5;
      rimRing.position.x = wrSide * 0.34;
      waterwheelRotor.add(rimRing);
    }
    var wheelAxle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.16, 1.45, 14),
      MATS.fixedRungTimberMat
    );
    wheelAxle.rotation.z = Math.PI * 0.5;
    waterwheelRotor.add(wheelAxle);

    for (var spkI = 0; spkI < 6; spkI++) {
      var sAng = (spkI / 6) * Math.PI;
      for (var spSide = -1; spSide <= 1; spSide += 2) {
        var spoke = new THREE.Mesh(
          GeoBuilders.createChamferedBeam(0.08, wheelRadius * 2, 0.08, 0.015, 'z'),
          MATS.fixedRungTimberMat
        );
        spoke.position.x = spSide * 0.34;
        spoke.rotation.x = sAng;
        waterwheelRotor.add(spoke);
      }
    }

    // 12枚の水車羽根板
    var paddleGeo = GeoBuilders.createChamferedBeam(0.66, 0.07, 0.36, 0.014, 'x');
    for (var pdi = 0; pdi < 12; pdi++) {
      var pAng = (pdi / 12) * Math.PI * 2;
      var paddle = new THREE.Mesh(paddleGeo, MATS.playerShortRungMat);
      paddle.position.set(0, Math.sin(pAng) * wheelRadius, Math.cos(pAng) * wheelRadius);
      paddle.rotation.x = -pAng;
      paddle.castShadow = true;
      waterwheelRotor.add(paddle);
    }

    // 水車足元の白い水しぶき
    var millSplashPuffs = [];
    for (var msi = 0; msi < 6; msi++) {
      var spPuff = new THREE.Mesh(
        new THREE.PlaneGeometry(0.95, 0.55),
        MATS.waterFoamStreakMat
      );
      spPuff.rotation.x = -Math.PI * 0.38;
      spPuff.position.set(0.15 + (msi % 2 - 0.5) * 0.4, -0.64, -0.9 + msi * 0.45);
      watermillSite.add(spPuff);
      millSplashPuffs.push(spPuff);
    }

    // ② 中遠景の里山連続地形（z = 36〜68m：左右から川の谷間を挟み込む2D FBM山塊）
    function buildSatoyamaMassif(sideSign) {
      var geo = new THREE.PlaneGeometry(58, 38, 48, 28);
      geo.rotateX(-Math.PI * 0.5);
      geo.translate(sideSign * 34.5, 0, 52.0);

      var pos = geo.attributes.position;
      var cols = new Float32Array(pos.count * 3);
      var colValley = new THREE.Color(0x213d27);
      var colMidForest = new THREE.Color(0x2d4e30);
      var colSunRidge = new THREE.Color(0x43663b);

      for (var i = 0; i < pos.count; i++) {
        var x = pos.getX(i);
        var z = pos.getZ(i);
        var ax = Math.abs(x);
        var valleyEnv = smooth01((ax - 5.8) / 14.0);
        var frontBlend = smooth01((z - 34.0) / 10.0);
        var backTaper = smooth01((71.5 - z) / 6.5);

        var ridgeWave =
          0.55 * Math.abs(Math.sin(x * 0.085 + z * 0.065 + sideSign)) +
          0.3 * Math.sin(x * 0.19 - z * 0.14) +
          0.18 * Math.cos(x * 0.33 + z * 0.27);
        var h =
          -0.6 +
          valleyEnv * frontBlend * backTaper * (2.6 + ridgeWave * 4.2 + smooth01((ax - 12) / 36) * 2.2);
        pos.setY(i, h);

        var hNorm = smooth01((h - 1.0) / 14.0);
        if (hNorm < 0.5) {
          tmpColor.copy(colValley).lerp(colMidForest, hNorm * 2.0);
        } else {
          tmpColor.copy(colMidForest).lerp(colSunRidge, (hNorm - 0.5) * 2.0);
        }
        cols[i * 3] = tmpColor.r;
        cols[i * 3 + 1] = tmpColor.g;
        cols[i * 3 + 2] = tmpColor.b;
      }

      geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      geo.computeVertexNormals();
      var mesh = new THREE.Mesh(geo, MATS.distantMountainMat);
      mesh.receiveShadow = true;
      return mesh;
    }

    scene.add(buildSatoyamaMassif(-1), buildSatoyamaMassif(1));

    // ③ 遠景の重畳山脈シルエット2層（第1山脈 z=76m #38535e、第2高峰連山 z=102m #5c7186、横64分割リッジ稜線）
    function buildDistantMountainRange(zCenter, widthM, depthM, minH, maxH, baseHex, topHex, seed) {
      var geo = new THREE.PlaneGeometry(widthM, depthM, 64, 10);
      geo.rotateX(-Math.PI * 0.5);
      geo.translate(0, 0, zCenter);

      var pos = geo.attributes.position;
      var cols = new Float32Array(pos.count * 3);
      var cBase = new THREE.Color(baseHex);
      var cTop = new THREE.Color(topHex);

      for (var i = 0; i < pos.count; i++) {
        var x = pos.getX(i);
        var z = pos.getZ(i);
        var dzNorm = 1 - Math.abs((z - zCenter) / (depthM * 0.5));
        var spineEnv = Math.pow(Math.max(0, dzNorm), 0.72);
        // 中央渓谷に自然な鞍部を作りつつ雄大な稜線を形成
        var valleyNotch = 0.68 + 0.32 * smooth01(Math.abs(x) / 18.0);
        var ridge =
          1 -
          Math.abs(Math.sin(x * 0.048 + seed)) * 0.55 +
          0.28 * Math.sin(x * 0.11 - seed * 1.7) +
          0.14 * Math.cos(x * 0.23 + z * 0.12);
        var peakH = (minH + clampVal(ridge, 0, 1.35) * (maxH - minH) * 0.78) * valleyNotch;
        var y = -1.5 + peakH * spineEnv;
        pos.setY(i, y);

        var tCol = smooth01(y / maxH);
        tmpColor.copy(cBase).lerp(cTop, tCol);
        cols[i * 3] = tmpColor.r;
        cols[i * 3 + 1] = tmpColor.g;
        cols[i * 3 + 2] = tmpColor.b;
      }

      geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      geo.computeVertexNormals();
      return new THREE.Mesh(geo, MATS.distantMountainMat);
    }

    function clampVal(v, lo, hi) {
      return v < lo ? lo : v > hi ? hi : v;
    }

    scene.add(
      buildDistantMountainRange(76.0, 175, 22, 4.4, 7.6, 0x2c454e, 0x43616d, 1.2),
      buildDistantMountainRange(102.0, 220, 28, 6.8, 10.4, 0x4e6378, 0x6c8298, 3.8)
    );

    // 水路を流れる桜花びら・祝祭パーティクル InstancedMesh（64枚）
    var petalShape = new THREE.Shape();
    petalShape.moveTo(0, 0);
    petalShape.quadraticCurveTo(0.11, 0.09, 0.2, 0);
    petalShape.quadraticCurveTo(0.11, -0.09, 0, 0);
    var petalGeo = new THREE.ShapeGeometry(petalShape);
    var floatingPetalsInst = new THREE.InstancedMesh(
      petalGeo,
      MATS.petalBlossomMat.clone(),
      64
    );
    var petalStates = [];
    for (var pi = 0; pi < 64; pi++) {
      petalStates.push({
        x: (detRand(pi * 3 + 1) - 0.5) * 9.8,
        z: -10 + detRand(pi * 3 + 2) * 50,
        y: -0.73,
        rot: detRand(pi * 3 + 3) * Math.PI * 2,
        speed: 1.4 + detRand(pi * 3 + 4) * 0.9,
        celebrateT: 0
      });
    }
    floatingPetalsInst.frustumCulled = false;
    scene.add(floatingPetalsInst);

    // -----------------------------------------------------------------------
    // 5-3-2. 画面右（x = -7.55, z = 9.6, rotation.y = -0.54）：
    // 「橋大工の組木工房・あみだ記録架台」— 描き足した横線と太鼓橋が組木として層状蓄積
    // ローカル -Z がカメラ正面方向を向く
    // -----------------------------------------------------------------------
    var loomGroup = new THREE.Group();
    var loomGroundY = terrainHeightAt(-7.25, 10.2);
    loomGroup.position.set(-7.25, loomGroundY, 10.2);
    loomGroup.rotation.y = -0.54;
    scene.add(loomGroup);

    // 土台礎石と地覆梁（幅4.6m × 奥行1.45m）
    var loomSill = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(4.56, 0.2, 0.92, 0.04, 'x'),
      MATS.boardDeckWalnutMat
    );
    loomSill.position.set(0, 0.08, 0.12);
    loomSill.castShadow = true;
    loomSill.receiveShadow = true;
    loomGroup.add(loomSill);

    var loomGroundAo = GeoBuilders.createContactAO(MATS, 2.55, 0.95);
    loomGroundAo.position.set(0, 0.015, 0.05);
    loomGroup.add(loomGroundAo);

    // ウォルナット大黒柱2本（0.24×2.45×0.24m）と上下の貫梁・控柱
    for (var lpx = -1; lpx <= 1; lpx += 2) {
      var mainDaikoku = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(0.24, 2.45, 0.24, 0.04, 'z'),
        MATS.boardDeckWalnutMat
      );
      mainDaikoku.position.set(lpx * 2.14, 1.24, 0.14);
      mainDaikoku.castShadow = true;
      mainDaikoku.receiveShadow = true;
      loomGroup.add(mainDaikoku);

      varstoneFoot = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(0.38, 0.18, 0.38, 0.04, 'x'),
        MATS.pedestalStoneMat
      );
      varstoneFoot.position.set(lpx * 2.14, 0.03, 0.14);
      loomGroup.add(varstoneFoot);

      var frontBrace = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(0.13, 0.65, 0.13, 0.02, 'z'),
        MATS.fixedRungTimberMat
      );
      frontBrace.position.set(lpx * 2.14, 2.12, -0.18);
      frontBrace.rotation.x = 0.68;
      loomGroup.add(frontBrace);
    }
    var varstoneFoot;

    var loomLowerNuki = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(4.42, 0.16, 0.18, 0.03, 'x'),
      MATS.boardDeckWalnutMat
    );
    loomLowerNuki.position.set(0, 0.32, 0.14);
    var loomUpperNuki = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(4.56, 0.2, 0.22, 0.035, 'x'),
      MATS.boardDeckWalnutMat
    );
    loomUpperNuki.position.set(0, 2.34, 0.14);
    loomUpperNuki.castShadow = true;
    loomGroup.add(loomLowerNuki, loomUpperNuki);

    // 片流れ屋根（カメラ側 -Z が高く手前が開けた工房屋根、全高 2.68m）＋垂木9本
    var workshopRoofSlope = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(4.86, 0.1, 1.56, 0.025, 'x'),
      MATS.darkRoofSlateLacquerMat
    );
    workshopRoofSlope.position.set(0, 2.52, -0.04);
    workshopRoofSlope.rotation.x = 0.26;
    workshopRoofSlope.castShadow = true;
    loomGroup.add(workshopRoofSlope);

    for (var wri2 = 0; wri2 < 9; wri2++) {
      var rafterX = -2.16 + wri2 * 0.54;
      var wRafter = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(0.075, 0.085, 1.58, 0.014, 'z'),
        MATS.fixedRungTimberMat
      );
      wRafter.position.set(rafterX, 2.44, -0.04);
      wRafter.rotation.x = 0.26;
      loomGroup.add(wRafter);
    }

    var frontEaveBeam = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(4.68, 0.11, 0.11, 0.02, 'x'),
      MATS.boardDeckWalnutMat
    );
    frontEaveBeam.position.set(0, 2.54, -0.58);
    loomGroup.add(frontEaveBeam);

    // 焼杉板の背板（幅 4.1m × 高さ 1.92m、蓄積する明るい檜短横木と朱塗太鼓橋を鮮烈に浮かび上がらせる）
    var loomBackdrop = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(4.12, 1.92, 0.08, 0.018, 'x'),
      MATS.charredCedarMat
    );
    loomBackdrop.position.set(0, 1.32, 0.19);
    loomBackdrop.receiveShadow = true;
    loomGroup.add(loomBackdrop);

    // あみだ本体の縦棒と同系統の角面取り檜縦桟6本（幅0.09×奥行0.07×高さ1.88m、間隔0.68m、上下真鍮金具）
    for (var lw = 0; lw < 6; lw++) {
      var lxSlat = -1.7 + lw * 0.68;
      var kumikiSlat = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(0.09, 1.88, 0.07, 0.016, 'z'),
        MATS.playerShortRungMat
      );
      kumikiSlat.position.set(lxSlat, 1.32, 0.08);
      kumikiSlat.castShadow = true;
      kumikiSlat.receiveShadow = true;
      loomGroup.add(kumikiSlat);

      for (var clampEnd = -1; clampEnd <= 1; clampEnd += 2) {
        var brassBracket = new THREE.Mesh(
          GeoBuilders.createChamferedBeam(0.12, 0.08, 0.095, 0.014, 'x'),
          MATS.brassGoldMetalMat
        );
        brassBracket.position.set(lxSlat, 1.32 + clampEnd * 0.91, 0.08);
        loomGroup.add(brassBracket);
      }
    }

    // 軒桁に吊るされた真鍮枠の六角釣灯籠6基（連鎖達成時に1基ずつ黄金点灯）
    var loomResonanceOrbs = [];
    var hexLanternCapGeo = GeoBuilders.createHexLanternRoofGeo(0.17, 0.12);
    for (var ro = 0; ro < 6; ro++) {
      var hLanternGrp = new THREE.Group();
      hLanternGrp.position.set(-1.65 + ro * 0.66, 2.34, -0.56);

      var cord = new THREE.Mesh(
        new THREE.CylinderGeometry(0.014, 0.014, 0.18, 8),
        MATS.brassGoldMetalMat
      );
      cord.position.y = 0.12;
      var hexCap = new THREE.Mesh(hexLanternCapGeo, MATS.brassGoldMetalMat);
      hexCap.position.y = 0.03;
      var hexCore = new THREE.Mesh(
        new THREE.CylinderGeometry(0.105, 0.095, 0.19, 6),
        MATS.lanternOffPaperMat
      );
      hexCore.position.y = -0.06;
      var hexBottom = new THREE.Mesh(
        new THREE.CylinderGeometry(0.115, 0.08, 0.035, 6),
        MATS.brassGoldMetalMat
      );
      hexBottom.position.y = -0.16;

      hLanternGrp.add(cord, hexCap, hexCore, hexBottom);
      loomGroup.add(hLanternGrp);
      loomResonanceOrbs.push(hexCore);
    }

    var accumulatedLinesGroup = new THREE.Group();
    loomGroup.add(accumulatedLinesGroup);

    // 大工仕事場の文脈小道具（木挽き馬・予備檜角材束5本・作りかけ朱塗アーチ見本・木槌）
    var workbenchSubGroup = new THREE.Group();
    workbenchSubGroup.position.set(-0.58, 0, -1.06);
    workbenchSubGroup.rotation.y = 0.22;
    loomGroup.add(workbenchSubGroup);

    var horseTopBeam = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(1.15, 0.12, 0.18, 0.022, 'x'),
      MATS.boardDeckWalnutMat
    );
    horseTopBeam.position.y = 0.58;
    horseTopBeam.castShadow = true;
    workbenchSubGroup.add(horseTopBeam);

    for (var hlSide = -1; hlSide <= 1; hlSide += 2) {
      for (var hlFB = -1; hlFB <= 1; hlFB += 2) {
        var horseLeg = new THREE.Mesh(
          GeoBuilders.createChamferedBeam(0.075, 0.64, 0.075, 0.014, 'z'),
          MATS.fixedRungTimberMat
        );
        horseLeg.position.set(hlSide * 0.44, 0.3, hlFB * 0.14);
        horseLeg.rotation.x = -hlFB * 0.24;
        horseLeg.rotation.z = hlSide * 0.1;
        horseLeg.castShadow = true;
        workbenchSubGroup.add(horseLeg);
      }
    }
    workbenchSubGroup.add(GeoBuilders.createContactAO(MATS, 0.72, 0.38));

    // 木挽き馬の上に乗る作りかけ朱塗太鼓橋アーチ見本と木槌
    var sampleArchPts = [];
    for (var sai = 0; sai <= 10; sai++) {
      var sat = sai / 10;
      sampleArchPts.push(
        new THREE.Vector3(-0.38 + sat * 0.76, 0.65 + Math.sin(Math.PI * sat) * 0.22, 0)
      );
    }
    var sampleArchMesh = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(sampleArchPts), 14, 0.042, 10, false),
      MATS.playerArchBridgeMat
    );
    sampleArchMesh.castShadow = true;
    workbenchSubGroup.add(sampleArchMesh);

    var malletGrp = new THREE.Group();
    malletGrp.position.set(0.36, 0.68, 0.04);
    malletGrp.rotation.set(0.25, 0.5, -0.35);
    var malletHead = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(0.14, 0.13, 0.24, 0.024, 'z'),
      MATS.boardDeckWalnutMat
    );
    var malletHandle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.026, 0.36, 12),
      MATS.playerShortRungMat
    );
    malletHandle.rotation.z = Math.PI * 0.5;
    malletHandle.position.x = -0.18;
    malletGrp.add(malletHead, malletHandle);
    workbenchSubGroup.add(malletGrp);

    // 予備の檜角材束（5本ピラミッド積み）
    var timberStackGrp = new THREE.Group();
    timberStackGrp.position.set(1.05, 0, -0.88);
    timberStackGrp.rotation.y = -0.15;
    var spareCoords = [
      { z: -0.12, y: 0.06 },
      { z: 0.0, y: 0.06 },
      { z: 0.12, y: 0.06 },
      { z: -0.06, y: 0.165 },
      { z: 0.06, y: 0.165 }
    ];
    var spareBeamGeo = GeoBuilders.createChamferedBeam(0.96, 0.105, 0.105, 0.018, 'x');
    for (var spb = 0; spb < spareCoords.length; spb++) {
      var spTimber = new THREE.Mesh(spareBeamGeo, MATS.playerShortRungMat);
      spTimber.position.set(0, spareCoords[spb].y, spareCoords[spb].z);
      spTimber.castShadow = true;
      timberStackGrp.add(spTimber);
    }
    timberStackGrp.add(GeoBuilders.createContactAO(MATS, 0.58, 0.28));
    loomGroup.add(timberStackGrp);

    // -----------------------------------------------------------------------
    // 5-3-1. 画面左（x = +7.55, z = 9.6, rotation.y = +0.54）：
    // 「川辺の景品屋台（お宝飾り東屋）＆拾い物木桶」— 獲得景品がひな壇飾り皿へ実物蓄積
    // ローカル -Z がカメラ正面方向を向く
    // -----------------------------------------------------------------------
    var shelfGroup = new THREE.Group();
    var shelfGroundY = terrainHeightAt(7.25, 10.2);
    shelfGroup.position.set(7.25, shelfGroundY, 10.2);
    shelfGroup.rotation.y = 0.54;
    scene.add(shelfGroup);

    // 屋台床基壇（幅4.8m × 奥行1.55m）＋接地AO
    var stallFloor = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(4.72, 0.18, 1.52, 0.035, 'x'),
      MATS.boardDeckWalnutMat
    );
    stallFloor.position.set(0, 0.07, 0);
    stallFloor.castShadow = true;
    stallFloor.receiveShadow = true;
    shelfGroup.add(stallFloor);

    var stallGroundAo = GeoBuilders.createContactAO(MATS, 2.65, 1.02);
    stallGroundAo.position.set(0, 0.015, 0);
    shelfGroup.add(stallGroundAo);

    // 4本の面取り檜角柱（0.16×2.05×0.16m）
    var stallPostCoords = [
      { x: -2.2, z: -0.64 },
      { x: 2.2, z: -0.64 },
      { x: -2.2, z: 0.64 },
      { x: 2.2, z: 0.64 }
    ];
    var stallPostGeo = GeoBuilders.createChamferedBeam(0.16, 2.05, 0.16, 0.028, 'z');
    for (var spi = 0; spi < stallPostCoords.length; spi++) {
      var spc = stallPostCoords[spi];
      var sPost = new THREE.Mesh(stallPostGeo, MATS.playerShortRungMat);
      sPost.position.set(spc.x, 1.12, spc.z);
      sPost.castShadow = true;
      sPost.receiveShadow = true;
      shelfGroup.add(sPost);
    }

    // 背面腰板スクリーン（景品のシルエットを引き立てる濃色格子腰壁）
    var stallBackWall = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(4.42, 1.68, 0.1, 0.02, 'x'),
      MATS.boardDeckWalnutMat
    );
    stallBackWall.position.set(0, 1.0, 0.68);
    stallBackWall.castShadow = true;
    stallBackWall.receiveShadow = true;
    shelfGroup.add(stallBackWall);

    // 反りを持つ切妻屋根（濃瓦色段葺き屋根＋棟木＋破風板＋垂木10本、棟高さ 2.85m）
    var frontRoofSlope = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(5.06, 0.11, 1.18, 0.025, 'x'),
      MATS.darkRoofSlateLacquerMat
    );
    frontRoofSlope.position.set(0, 2.46, -0.46);
    frontRoofSlope.rotation.x = 0.56;
    frontRoofSlope.castShadow = true;
    var rearRoofSlope = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(5.06, 0.11, 1.18, 0.025, 'x'),
      MATS.darkRoofSlateLacquerMat
    );
    rearRoofSlope.position.set(0, 2.46, 0.46);
    rearRoofSlope.rotation.x = -0.56;
    rearRoofSlope.castShadow = true;
    var ridgePole = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(5.16, 0.16, 0.18, 0.04, 'x'),
      MATS.darkRoofSlateLacquerMat
    );
    ridgePole.position.set(0, 2.81, 0);
    shelfGroup.add(frontRoofSlope, rearRoofSlope, ridgePole);

    // 棟両端の真鍮鬼瓦キャップと垂木10本
    for (var geSide = -1; geSide <= 1; geSide += 2) {
      var ridgeBrassCap = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(0.14, 0.2, 0.22, 0.03, 'x'),
        MATS.brassGoldMetalMat
      );
      ridgeBrassCap.position.set(geSide * 2.56, 2.82, 0);
      shelfGroup.add(ridgeBrassCap);
    }
    for (var rfI = 0; rfI < 10; rfI++) {
      var rfX = -2.2 + (rfI / 9) * 4.4;
      var rafterF = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(0.07, 0.08, 1.16, 0.014, 'z'),
        MATS.playerShortRungMat
      );
      rafterF.position.set(rfX, 2.38, -0.46);
      rafterF.rotation.x = 0.56;
      shelfGroup.add(rafterF);
    }

    // 屋台軒下の立体ひだ紅白飾り幕（文字・記号ゼロ）＋中央の小さな木彫り王冠＆リンゴ紋章オブジェ
    var pleatGeo = new THREE.CylinderGeometry(0.16, 0.19, 0.24, 12, 1, false, 0, Math.PI);
    for (var pli = 0; pli < 12; pli++) {
      var pleat = new THREE.Mesh(
        pleatGeo,
        pli % 2 === 0 ? MATS.cushionCoralClothMat : MATS.heroFaceIvoryMat
      );
      pleat.position.set(-1.98 + pli * 0.36, 2.02, -0.74);
      pleat.rotation.y = Math.PI;
      pleat.castShadow = true;
      shelfGroup.add(pleat);
    }

    // 軒中央のお宝屋台エンブレム（ミニ黄金王冠＋完熟リンゴの立体彫刻、文字なし）
    var emblemCrown = GeoBuilders.createGoalItemMesh(MATS, 'crown');
    emblemCrown.scale.setScalar(0.46);
    emblemCrown.position.set(-0.22, 2.18, -0.78);
    var emblemApple = GeoBuilders.createGoalItemMesh(MATS, 'fruit');
    emblemApple.scale.setScalar(0.44);
    emblemApple.position.set(0.24, 2.18, -0.78);
    shelfGroup.add(emblemCrown, emblemApple);

    // 軒先左右に暖色発光する丸提灯2基（LatheGeometry 20分割＋竹ひごリブリング付き）
    var chochinPts = [];
    for (var chi = 0; chi <= 16; chi++) {
      var cht = chi / 16;
      var chr = 0.05 + Math.sin(cht * Math.PI) * 0.165;
      chochinPts.push(new THREE.Vector2(chr, cht * 0.44));
    }
    var chochinBodyGeo = new THREE.LatheGeometry(chochinPts, 20);
    for (var chSide = -1; chSide <= 1; chSide += 2) {
      var chGrp = new THREE.Group();
      chGrp.position.set(chSide * 2.08, 1.54, -0.82);

      var chBody = new THREE.Mesh(chochinBodyGeo, MATS.lanternGlowAmberMat);
      var chCapB = new THREE.Mesh(
        new THREE.CylinderGeometry(0.085, 0.075, 0.05, 16),
        MATS.blackLacquerPlateMat
      );
      var chCapT = chCapB.clone();
      chCapT.position.y = 0.45;
      var chCord = new THREE.Mesh(
        new THREE.CylinderGeometry(0.014, 0.014, 0.18, 8),
        MATS.brassGoldMetalMat
      );
      chCord.position.y = 0.54;
      chGrp.add(chBody, chCapB, chCapT, chCord);

      for (var ribI = 1; ribI <= 3; ribI++) {
        var ribT = ribI / 4;
        var ribR = 0.052 + Math.sin(ribT * Math.PI) * 0.166;
        var bambooRib = new THREE.Mesh(
          new THREE.TorusGeometry(ribR, 0.008, 8, 20),
          MATS.darkRoofSlateLacquerMat
        );
        bambooRib.rotation.x = Math.PI * 0.5;
        bambooRib.position.y = ribT * 0.44;
        chGrp.add(bambooRib);
      }
      shelfGroup.add(chGrp);
    }

    // 3段ひな壇（y = 0.36, 0.82, 1.28、カメラ側 -Z へ階段状に下がる）＋最上段特等席（y = 1.74）
    var shelfTierHeights = [0.36, 0.82, 1.28, 1.74];
    var shelfTierZ = [-0.44, -0.04, 0.34, 0.46];
    var shelfTierWidths = [4.26, 4.26, 4.26, 1.92];

    for (var st = 0; st < 4; st++) {
      var tierW = shelfTierWidths[st];
      var tierStep = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(tierW, 0.14, 0.44, 0.025, 'x'),
        MATS.boardDeckWalnutMat
      );
      tierStep.position.set(0, shelfTierHeights[st] - 0.06, shelfTierZ[st]);
      tierStep.castShadow = true;
      tierStep.receiveShadow = true;
      shelfGroup.add(tierStep);

      var feltCloth = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(tierW - 0.12, 0.03, 0.4, 0.01, 'x'),
        st === 3 ? MATS.cushionCoralClothMat : MATS.tapestryClothIndigoMat
      );
      feltCloth.position.set(0, shelfTierHeights[st] + 0.015, shelfTierZ[st]);
      feltCloth.receiveShadow = true;
      shelfGroup.add(feltCloth);
    }

    // 最上段中央奥の金縁ミニ衝立（特等お宝アルコーブ）
    var byobuFrame = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(1.78, 0.62, 0.06, 0.016, 'x'),
      MATS.brassGoldMetalMat
    );
    byobuFrame.position.set(0, 2.04, 0.63);
    var byobuPanel = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(1.64, 0.5, 0.07, 0.012, 'x'),
      MATS.cushionCoralClothMat
    );
    byobuPanel.position.set(0, 2.04, 0.625);
    shelfGroup.add(byobuFrame, byobuPanel);

    // 開始時点から並んでいる黒漆の丸飾り皿（半径0.22m、計14枚：下段5＋中段4＋上段3＋特等席2）
    var saucerPts = [
      new THREE.Vector2(0.005, 0),
      new THREE.Vector2(0.16, 0),
      new THREE.Vector2(0.22, 0.038),
      new THREE.Vector2(0.195, 0.042),
      new THREE.Vector2(0.15, 0.018),
      new THREE.Vector2(0.005, 0.018)
    ];
    var blackPlateGeo = new THREE.LatheGeometry(saucerPts, 24);
    var plateGoldRimGeo = new THREE.TorusGeometry(0.208, 0.009, 8, 24);

    var standardPlateSlots = [];
    var grandPlateSlots = [];
    var tierXCoords = [
      [-1.56, -0.78, 0.0, 0.78, 1.56],
      [-1.18, -0.39, 0.39, 1.18],
      [-0.96, 0.0, 0.96],
      [-0.48, 0.48]
    ];

    for (var ptTier = 0; ptTier < 4; ptTier++) {
      var xs = tierXCoords[ptTier];
      for (var pxi = 0; pxi < xs.length; pxi++) {
        var pxSlot = xs[pxi];
        var pySlot = shelfTierHeights[ptTier] + 0.03;
        var pzSlot = shelfTierZ[ptTier];

        var plateMesh = new THREE.Mesh(blackPlateGeo, MATS.blackLacquerPlateMat);
        plateMesh.position.set(pxSlot, pySlot, pzSlot);
        plateMesh.receiveShadow = true;
        shelfGroup.add(plateMesh);

        var goldRim = new THREE.Mesh(plateGoldRimGeo, MATS.brassGoldMetalMat);
        goldRim.rotation.x = Math.PI * 0.5;
        goldRim.position.set(pxSlot, pySlot + 0.038, pzSlot);
        shelfGroup.add(goldRim);

        var landVec = new THREE.Vector3(pxSlot, pySlot + 0.024, pzSlot);
        if (ptTier === 3) {
          grandPlateSlots.push(landVec);
        } else {
          standardPlateSlots.push(landVec);
        }
      }
    }

    // 屋台手前脇の竹タガ2本巻き拾い物木桶（直径1.05m × 高さ0.42m、ガラクタ実物蓄積先）
    var junkCrateGroup = new THREE.Group();
    junkCrateGroup.position.set(0.86, 0, -1.08);
    shelfGroup.add(junkCrateGroup);

    var tubPts = [
      new THREE.Vector2(0.005, 0),
      new THREE.Vector2(0.45, 0),
      new THREE.Vector2(0.525, 0.42),
      new THREE.Vector2(0.47, 0.42),
      new THREE.Vector2(0.41, 0.06),
      new THREE.Vector2(0.005, 0.06)
    ];
    var tubMesh = new THREE.Mesh(new THREE.LatheGeometry(tubPts, 24), MATS.boardDeckWalnutMat);
    tubMesh.castShadow = true;
    tubMesh.receiveShadow = true;
    junkCrateGroup.add(tubMesh);

    for (var hoopI = 0; hoopI < 2; hoopI++) {
      var hy = hoopI === 0 ? 0.14 : 0.31;
      var hr = hoopI === 0 ? 0.478 : 0.508;
      var bambooHoop = new THREE.Mesh(
        new THREE.TorusGeometry(hr, 0.022, 10, 24),
        MATS.brassGoldMetalMat
      );
      bambooHoop.rotation.x = Math.PI * 0.5;
      bambooHoop.position.y = hy;
      junkCrateGroup.add(bambooHoop);
    }
    junkCrateGroup.add(GeoBuilders.createContactAO(MATS, 0.64, 0.64));

    var accumulatedPrizesGroup = new THREE.Group();
    shelfGroup.add(accumulatedPrizesGroup);
    var accumulatedJunkGroup = new THREE.Group();
    junkCrateGroup.add(accumulatedJunkGroup);

    // 真鍮飾り鋲 InstancedMesh（屋台と組木架台の梁を締める64個の鎚目真鍮鋲、クローンマテリアル使用）
    var brassStudGeo = new THREE.SphereGeometry(0.044, 12, 10);
    var brassPegsInstanced = new THREE.InstancedMesh(
      brassStudGeo,
      MATS.brassGoldMetalMat.clone(),
      64
    );
    shelfGroup.updateMatrixWorld(true);
    loomGroup.updateMatrixWorld(true);
    var studIdx = 0;
    var tmpWorldPos = new THREE.Vector3();
    for (var si = 0; si < 32; si++) {
      var sTier = si % 3;
      var sxStud = -1.95 + ((si / 3) | 0) * 0.39;
      tmpWorldPos
        .set(sxStud, shelfTierHeights[sTier] - 0.06, shelfTierZ[sTier] - 0.22)
        .applyMatrix4(shelfGroup.matrixWorld);
      dummy.position.copy(tmpWorldPos);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      brassPegsInstanced.setMatrixAt(studIdx++, dummy.matrix);
    }
    for (var li = 0; li < 32; li++) {
      var lxStud = -2.0 + (li % 16) * 0.266;
      var lyStud = li < 16 ? 0.32 : 2.34;
      tmpWorldPos.set(lxStud, lyStud, 0.02).applyMatrix4(loomGroup.matrixWorld);
      dummy.position.copy(tmpWorldPos);
      dummy.updateMatrix();
      brassPegsInstanced.setMatrixAt(studIdx++, dummy.matrix);
    }
    brassPegsInstanced.instanceMatrix.needsUpdate = true;
    scene.add(brassPegsInstanced);

    // -----------------------------------------------------------------------
    // 5-2-4. 段階灯籠3基・祝祭灯籠4基・音響四脚半鐘櫓の川岸テラス完全接地
    // -----------------------------------------------------------------------
    function createHexWoodFirebox(MATS, lit) {
      var fbGrp = new THREE.Group();
      var paperCore = new THREE.Mesh(
        new THREE.CylinderGeometry(0.175, 0.165, 0.38, 6),
        lit ? MATS.lanternGlowAmberMat : MATS.lanternOffPaperMat
      );
      paperCore.castShadow = true;
      fbGrp.add(paperCore);

      for (var hc = 0; hc < 6; hc++) {
        var hang = (hc / 6) * Math.PI * 2 + Math.PI / 6;
        var ribBar = new THREE.Mesh(
          new THREE.CylinderGeometry(0.018, 0.018, 0.4, 6),
          MATS.boardDeckWalnutMat
        );
        ribBar.position.set(Math.cos(hang) * 0.178, 0, Math.sin(hang) * 0.178);
        fbGrp.add(ribBar);
      }
      return { group: fbGrp, core: paperCore };
    }

    var stageLanterns = [];
    var stageLanternZs = [4.6, 5.8, 7.0];
    for (var sl = 0; sl < 3; sl++) {
      var slZ = stageLanternZs[sl];
      var slX = -5.95;
      var slY = terrainHeightAt(slX, slZ);

      var lGrp = new THREE.Group();
      lGrp.position.set(slX, slY, slZ);

      var plinth = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(0.64, 0.16, 0.64, 0.03, 'x'),
        MATS.pedestalStoneMat
      );
      plinth.position.y = 0.02;
      plinth.castShadow = true;
      plinth.receiveShadow = true;

      var postH = 0.68 + sl * 0.26;
      var lPost = new THREE.Mesh(
        GeoBuilders.createTurnedPostGeo(0.17, postH),
        MATS.pedestalStoneMat
      );
      lPost.position.y = 0.09;
      lPost.castShadow = true;

      var middleTable = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.22, 0.08, 6),
        MATS.pedestalStoneMat
      );
      middleTable.position.y = postH + 0.11;

      var fbObj = createHexWoodFirebox(MATS, sl === 0);
      fbObj.group.position.y = postH + 0.34;

      var roof = new THREE.Mesh(
        GeoBuilders.createHexLanternRoofGeo(0.38, 0.28),
        MATS.pedestalStoneMat
      );
      roof.position.y = postH + 0.53;
      roof.castShadow = true;

      var slAo = GeoBuilders.createContactAO(MATS, 0.54, 0.54);
      slAo.position.y = 0.015;

      lGrp.add(plinth, lPost, middleTable, fbObj.group, roof, slAo);
      var lUserData = { interactiveKind: 'stageLantern', stageIdx: sl };
      lGrp.userData = lUserData;
      lGrp.traverse(function (ch) {
        if (ch.isMesh) ch.userData = lUserData;
      });
      scene.add(lGrp);
      stageLanterns.push({ group: lGrp, firebox: fbObj.core, unlocked: sl === 0 });
    }

    // 祝祭灯籠4基（両岸テラス x = ±6.25, z = 13.0, 18.5 に完全接地、六角木枠和紙火袋＋宝珠笠屋根）
    var festivalLanterns = [];
    var festCoords = [
      { x: -6.25, z: 13.5 },
      { x: -6.25, z: 18.8 },
      { x: 6.25, z: 13.5 },
      { x: 6.25, z: 18.8 }
    ];
    for (var fl = 0; fl < festCoords.length; fl++) {
      var fc = festCoords[fl];
      var fyGround = terrainHeightAt(fc.x, fc.z);
      var fGrp = new THREE.Group();
      fGrp.position.set(fc.x, fyGround, fc.z);

      var fPlinth = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(0.62, 0.16, 0.62, 0.03, 'x'),
        MATS.pedestalStoneMat
      );
      fPlinth.position.y = 0.02;
      var fPost = new THREE.Mesh(
        GeoBuilders.createTurnedPostGeo(0.18, 1.05),
        MATS.pedestalStoneMat
      );
      fPost.position.y = 0.09;
      fPost.castShadow = true;

      var fTable = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.22, 0.08, 6),
        MATS.pedestalStoneMat
      );
      fTable.position.y = 1.16;

      var fBoxObj = createHexWoodFirebox(MATS, false);
      fBoxObj.group.position.y = 1.38;

      var fRoof = new THREE.Mesh(
        GeoBuilders.createHexLanternRoofGeo(0.38, 0.28),
        MATS.pedestalStoneMat
      );
      fRoof.position.y = 1.57;
      fRoof.castShadow = true;

      var fAo = GeoBuilders.createContactAO(MATS, 0.54, 0.54);
      fAo.position.y = 0.015;

      fGrp.add(fPlinth, fPost, fTable, fBoxObj.group, fRoof, fAo);
      scene.add(fGrp);
      festivalLanterns.push(fBoxObj.core);
    }

    // 画面左岸テラス手前（x = +6.15, z = 1.0）：木製四脚櫓フレームに吊るされた真鍮半鐘（サウンドON/OFF）
    var soundBellGroup = new THREE.Group();
    var bellGroundY = terrainHeightAt(5.95, 4.9);
    soundBellGroup.position.set(5.95, bellGroundY, 4.9);
    soundBellGroup.rotation.y = 0.35;

    var bellPlinth = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(0.84, 0.14, 0.84, 0.03, 'x'),
      MATS.pedestalStoneMat
    );
    bellPlinth.position.y = 0.02;
    bellPlinth.receiveShadow = true;
    soundBellGroup.add(bellPlinth);

    for (var blx = -1; blx <= 1; blx += 2) {
      for (var blz = -1; blz <= 1; blz += 2) {
        var belfryLeg = new THREE.Mesh(
          GeoBuilders.createChamferedBeam(0.085, 1.34, 0.085, 0.016, 'z'),
          MATS.boardDeckWalnutMat
        );
        belfryLeg.position.set(blx * 0.26, 0.72, blz * 0.24);
        belfryLeg.rotation.z = blx * 0.07;
        belfryLeg.rotation.x = -blz * 0.07;
        belfryLeg.castShadow = true;
        soundBellGroup.add(belfryLeg);
      }
    }
    var belfryBeam = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(0.76, 0.1, 0.12, 0.02, 'x'),
      MATS.boardDeckWalnutMat
    );
    belfryBeam.position.y = 1.36;
    var belfryCapL = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(0.92, 0.06, 0.46, 0.015, 'x'),
      MATS.darkRoofSlateLacquerMat
    );
    belfryCapL.position.set(0, 1.49, -0.18);
    belfryCapL.rotation.x = 0.42;
    var belfryCapR = belfryCapL.clone();
    belfryCapR.position.z = 0.18;
    belfryCapR.rotation.x = -0.42;
    soundBellGroup.add(belfryBeam, belfryCapL, belfryCapR);

    var hanshoPts = [
      new THREE.Vector2(0.24, 0),
      new THREE.Vector2(0.21, 0.05),
      new THREE.Vector2(0.19, 0.22),
      new THREE.Vector2(0.15, 0.34),
      new THREE.Vector2(0.05, 0.4),
      new THREE.Vector2(0.004, 0.42)
    ];
    var bellDome = new THREE.Mesh(
      new THREE.LatheGeometry(hanshoPts, 24),
      MATS.brassGoldMetalMat
    );
    bellDome.position.y = 0.84;
    bellDome.castShadow = true;

    var bellHalo = new THREE.Mesh(
      new THREE.TorusGeometry(0.32, 0.024, 12, 28),
      MATS.pedestalGlowHeroMat
    );
    bellHalo.rotation.x = Math.PI * 0.5;
    bellHalo.position.y = 0.94;

    var bellAo = GeoBuilders.createContactAO(MATS, 0.62, 0.62);
    bellAo.position.y = 0.015;
    soundBellGroup.add(bellDome, bellHalo, bellAo);
    soundBellGroup.traverse(function (ch) {
      if (ch.isMesh) ch.userData = { interactiveKind: 'soundBell' };
    });
    scene.add(soundBellGroup);

    // -----------------------------------------------------------------------
    // 盤面コンテナと対話3Dコントロール（腕木支持付き脇クッション皿／鞍型台座付き太鼓・ベル）
    // -----------------------------------------------------------------------
    var boardGroup = new THREE.Group();
    scene.add(boardGroup);

    var dynamicRungsGroup = new THREE.Group();
    boardGroup.add(dynamicRungsGroup);

    var routeRibbonGroup = new THREE.Group();
    boardGroup.add(routeRibbonGroup);

    var previewGroup = new THREE.Group();
    boardGroup.add(previewGroup);

    // 5-2-4. 脇クッション受け皿（橋の左外枠梁 rimX = local +1.11m から2本の腕木と方杖で構造支持、空中浮遊AO廃止）
    var sideCushionTray = new THREE.Group();
    sideCushionTray.position.set(-4.6, 0.04, 6.0);

    var basketPts = [
      new THREE.Vector2(0.005, -0.04),
      new THREE.Vector2(0.56, -0.04),
      new THREE.Vector2(0.76, 0.16),
      new THREE.Vector2(0.72, 0.18),
      new THREE.Vector2(0.52, 0.02),
      new THREE.Vector2(0.005, 0.02)
    ];
    var rattanBasket = new THREE.Mesh(
      new THREE.LatheGeometry(basketPts, 24),
      MATS.fixedRungTimberMat
    );
    rattanBasket.castShadow = true;
    rattanBasket.receiveShadow = true;

    var cushionRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.76, 0.085, 14, 28),
      MATS.boardDeckWalnutMat
    );
    cushionRim.rotation.x = Math.PI * 0.5;
    cushionRim.position.y = 0.16;
    cushionRim.castShadow = true;

    var cushionPad = new THREE.Mesh(
      new THREE.SphereGeometry(0.7, 24, 18),
      MATS.cushionCoralClothMat
    );
    cushionPad.scale.set(1, 0.28, 1);
    cushionPad.position.y = 0.14;
    cushionPad.receiveShadow = true;

    var cushionInnerAo = GeoBuilders.createContactAO(MATS, 0.62, 0.62);
    cushionInnerAo.position.y = 0.03;
    sideCushionTray.add(rattanBasket, cushionRim, cushionPad, cushionInnerAo);

    // 橋本体側枠（local x = +1.11m）へガッチリ結合する2本の木製腕木と方杖（斜め支柱）
    for (var brZ = -1; brZ <= 1; brZ += 2) {
      var cantileverArm = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(1.22, 0.11, 0.13, 0.02, 'x'),
        MATS.boardDeckWalnutMat
      );
      cantileverArm.position.set(0.52, -0.06, brZ * 0.34);
      cantileverArm.castShadow = true;
      sideCushionTray.add(cantileverArm);

      var kneeStrutCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.08, -0.06, brZ * 0.34),
        new THREE.Vector3(1.11, -0.56, brZ * 0.34)
      ]);
      var kneeStrut = new THREE.Mesh(
        new THREE.TubeGeometry(kneeStrutCurve, 6, 0.058, 8, false),
        MATS.fixedRungTimberMat
      );
      kneeStrut.castShadow = true;
      sideCushionTray.add(kneeStrut);
    }
    boardGroup.add(sideCushionTray);

    // 目標不成立時に出現する「3D赤珊瑚バネ太鼓」（木組み鞍型マウント台座一体化）
    var retryDrumGroup = new THREE.Group();
    retryDrumGroup.visible = false;
    var drumSaddle = GeoBuilders.createBridgeSaddleMount(MATS);
    retryDrumGroup.add(drumSaddle);

    var springCoilPts = [];
    for (var sc = 0; sc <= 36; sc++) {
      var stt = sc / 36;
      springCoilPts.push(
        new THREE.Vector3(
          Math.cos(stt * Math.PI * 6) * 0.28,
          0.04 + stt * 0.34,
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
    var drumAo = GeoBuilders.createContactAO(MATS, 0.56, 0.48);
    drumAo.position.y = 0.045;

    retryDrumGroup.add(springMesh, drumBody, drumSkin, drumRing, drumAo);
    retryDrumGroup.traverse(function (ch) {
      if (ch.isMesh) ch.userData = { interactiveKind: 'retryDrum' };
    });
    scene.add(retryDrumGroup);

    // 目標成立時に出現する「3D翡翠ロータス踏み石ベル」（木組み鞍型マウント台座一体化）
    var nextBellGroup = new THREE.Group();
    nextBellGroup.visible = false;
    var bellSaddle = GeoBuilders.createBridgeSaddleMount(MATS);
    nextBellGroup.add(bellSaddle);

    var lotusBase = new THREE.Mesh(
      GeoBuilders.createTurnedPostGeo(0.6, 0.32),
      MATS.pedestalStoneMat
    );
    lotusBase.position.y = 0.04;
    var jadeButton = new THREE.Mesh(
      new THREE.SphereGeometry(0.48, 28, 20),
      MATS.emeraldJadeMat
    );
    jadeButton.scale.set(1, 0.52, 1);
    jadeButton.position.y = 0.4;
    jadeButton.castShadow = true;
    var goldCrownRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.56, 0.045, 14, 32),
      MATS.brassGoldMetalMat
    );
    goldCrownRing.rotation.x = Math.PI * 0.5;
    goldCrownRing.position.y = 0.38;
    var nextBellAo = GeoBuilders.createContactAO(MATS, 0.58, 0.48);
    nextBellAo.position.y = 0.045;

    nextBellGroup.add(lotusBase, jadeButton, goldCrownRing, nextBellAo);
    nextBellGroup.traverse(function (ch) {
      if (ch.isMesh) ch.userData = { interactiveKind: 'nextBell' };
    });
    scene.add(nextBellGroup);

    // パーティクルプール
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
      stageIndex: 0,
      maxUnlockedStage: 0,
      config: null,
      phase: 'READY_GATE',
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
      previewSocketRings: [],
      accumulatedLineCount: 0,
      accumulatedPrizes: [],
      accumulatedJunkCount: 0,
      resonanceCount: 0,
      flyingTransfers: [],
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
    // 蓄積1：描き足した横線を画面右「橋大工の組木架台」へ物理メッシュとして嵌め込み蓄積
    // -----------------------------------------------------------------------
    function recordLineOnTapestryLoom(colA, colB, numCols, span) {
      var idx = state.accumulatedLineCount;
      state.accumulatedLineCount++;

      var normA = numCols <= 1 ? 0 : (colA / (numCols - 1)) * 5;
      var normB = numCols <= 1 ? 5 : (colB / (numCols - 1)) * 5;
      var xA = -1.7 + normA * 0.68;
      var xB = -1.7 + normB * 0.68;
      var midX = (xA + xB) * 0.5;
      var lenX = Math.max(0.36, Math.abs(xB - xA));

      var layerRow = idx % 16;
      var layerDepth = (idx / 16) | 0;
      var yPos = 0.42 + layerRow * 0.11;
      var zFrontOffset = 0.01 - (layerDepth % 4) * 0.075;

      if (span >= 2) {
        var pts = [];
        for (var i = 0; i <= 12; i++) {
          var t = i / 12;
          pts.push(
            new THREE.Vector3(
              Math.min(xA, xB) + lenX * t,
              yPos + Math.sin(Math.PI * t) * 0.14,
              zFrontOffset - Math.sin(Math.PI * t) * 0.28
            )
          );
        }
        var archTube = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.038, 10, false),
          MATS.playerArchBridgeMat
        );
        archTube.castShadow = true;
        accumulatedLinesGroup.add(archTube);
      } else {
        var bar = new THREE.Mesh(
          GeoBuilders.createChamferedBeam(lenX + 0.06, 0.076, 0.076, 0.014, 'x'),
          MATS.playerShortRungMat
        );
        bar.position.set(midX, yPos, zFrontOffset);
        bar.castShadow = true;
        accumulatedLinesGroup.add(bar);
      }
    }

    // -----------------------------------------------------------------------
    // 蓄積2：手に入れた景品（またはガラクタ）を画面左「川辺の景品屋台」の飾り皿／木桶へ物理移送蓄積
    // -----------------------------------------------------------------------
    function accumulateGoalObjectToShelf(kind, category, tier, startWorldPos) {
      var mesh = GeoBuilders.createGoalItemMesh(MATS, kind);
      mesh.userData = { interactiveKind: 'shelfPrize', tier: tier, bounceT: 0 };
      mesh.traverse(function (ch) {
        if (ch.isMesh) ch.userData = mesh.userData;
      });

      var targetLocal = new THREE.Vector3();
      var destParent = null;

      if (category === 'prize') {
        if (tier === 'grand') {
          var grandCount = state.accumulatedPrizes.filter(function (p) {
            return p.tier === 'grand';
          }).length;
          var baseGSlot = grandPlateSlots[grandCount % grandPlateSlots.length];
          var gCycle = (grandCount / grandPlateSlots.length) | 0;
          targetLocal.set(baseGSlot.x + gCycle * 0.16, baseGSlot.y, baseGSlot.z - gCycle * 0.08);
        } else {
          var stdCount = state.accumulatedPrizes.filter(function (p) {
            return p.tier !== 'grand';
          }).length;
          var baseSSlot = standardPlateSlots[stdCount % standardPlateSlots.length];
          var sCycle = (stdCount / standardPlateSlots.length) | 0;
          targetLocal.set(baseSSlot.x + sCycle * 0.14, baseSSlot.y, baseSSlot.z - sCycle * 0.06);
        }
        destParent = accumulatedPrizesGroup;
        state.accumulatedPrizes.push({ mesh: mesh, tier: tier, kind: kind });
      } else {
        var jIdx = state.accumulatedJunkCount;
        state.accumulatedJunkCount++;
        var ang = jIdx * 2.25;
        var rad = Math.min(0.28, 0.1 + (jIdx % 4) * 0.06);
        targetLocal.set(
          Math.cos(ang) * rad,
          0.12 + ((jIdx / 5) | 0) * 0.18,
          Math.sin(ang) * rad
        );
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
    // グラフ探索再計算と予測ルートリボン＆ゴール台座リング更新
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

      clearGroupChildren(routeRibbonGroup);

      var heroRoute = calc.routesById[state.hero.id];
      if (heroRoute && !state.hero.finished && state.phase !== 'STATE_SPIKE_BONK_OUT') {
        buildRouteRibbonForEntity(heroRoute, MATS.routePulseHeroMat, 0.14, 0.125);
      }

      for (var s = 0; s < state.spikes.length; s++) {
        var sp = state.spikes[s];
        if (sp.finished) continue;
        var spRoute = calc.routesById[sp.id];
        if (spRoute) {
          buildRouteRibbonForEntity(spRoute, MATS.routePulseSpikeMat, 0.085, 0.1);
        }
      }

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
                  yBase + 0.09 + Math.sin(Math.PI * t) * seg.archHeight,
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
            hBar.position.set((xA + xB) * 0.5, yBase + 0.06, seg.z);
            routeRibbonGroup.add(hBar);
          }
        }
      }
    }

    // -----------------------------------------------------------------------
    // ステージ構築（本格木工縦レール・真鍮鳩目ソケット・橋脚沓石・橋詰石舞台・親柱・台座基礎柱）
    // -----------------------------------------------------------------------
    var grommetRingGeo = new THREE.TorusGeometry(0.05, 0.016, 10, 18);
    grommetRingGeo.rotateX(Math.PI * 0.5);
    var mortiseHoleGeo = new THREE.CylinderGeometry(0.034, 0.034, 0.032, 12);
    var railBrassCapGeo = GeoBuilders.createChamferedBeam(0.56, 0.28, 0.14, 0.024, 'x');
    var pierTimberGeo = new THREE.CylinderGeometry(0.13, 0.145, 1.62, 16);
    var pierFoundationStoneGeo = new THREE.CylinderGeometry(0.24, 0.36, 0.88, 10);

    // ゴール石台座＋川底まで連続する裾広がり石造り橋脚ジオメトリ（y単調増加）
    var goalPedestalFullPts = [
      new THREE.Vector2(0.01, -1.55),
      new THREE.Vector2(0.46, -1.55),
      new THREE.Vector2(0.41, -0.76),
      new THREE.Vector2(0.34, -0.04),
      new THREE.Vector2(0.56, 0.03),
      new THREE.Vector2(0.5, 0.15),
      new THREE.Vector2(0.44, 0.34),
      new THREE.Vector2(0.54, 0.42),
      new THREE.Vector2(0.01, 0.42)
    ];
    var goalPedestalFullGeo = new THREE.LatheGeometry(goalPedestalFullPts, 28);
    var goalWetBandGeo = new THREE.CylinderGeometry(0.418, 0.432, 0.22, 24);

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
      state.previewSocketRings = [];

      retryDrumGroup.visible = false;
      nextBellGroup.visible = false;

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
      sideCushionTray.position.set(
        -(totalBoardW * 0.5 + 0.95),
        0.04,
        Math.min(8.0, cfg.boardLength * 0.45)
      );

      for (var pwi = 0; pwi < pierWakeAnchors.length; pwi++) {
        pierWakeAnchors[pwi].active = false;
      }
      var wakeSlot = 0;

      // 5-2-4 & 5-5-3. 手前の橋詰石舞台・両岸アプローチ渡り板（z = -1.75 .. +0.15m）＋石親柱2基
      var abutmentW = totalBoardW + 0.85;
      var stoneAbutment = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(abutmentW, 1.56, 1.85, 0.08, 'x'),
        MATS.canalStoneWallMat
      );
      stoneAbutment.position.set(0, -0.84, -0.85);
      stoneAbutment.castShadow = true;
      stoneAbutment.receiveShadow = true;
      boardGroup.add(stoneAbutment);

      var approachDeck = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(abutmentW - 0.1, 0.14, 1.72, 0.03, 'x'),
        MATS.boardDeckWalnutMat
      );
      approachDeck.position.set(0, -0.02, -0.82);
      approachDeck.castShadow = true;
      approachDeck.receiveShadow = true;
      boardGroup.add(approachDeck);

      // 両岸テラス（|x|≈6.0m）と橋詰舞台を結ぶ木組み渡り板アプローチ
      var wingSpan = Math.max(0.6, 6.05 - abutmentW * 0.5);
      for (var wSide = -1; wSide <= 1; wSide += 2) {
        var wingWalk = new THREE.Mesh(
          GeoBuilders.createChamferedBeam(wingSpan + 0.35, 0.13, 1.18, 0.025, 'x'),
          MATS.boardDeckWalnutMat
        );
        wingWalk.position.set(wSide * (abutmentW * 0.5 + wingSpan * 0.5 - 0.08), 0.0, -0.75);
        wingWalk.rotation.z = wSide * 0.04;
        wingWalk.castShadow = true;
        wingWalk.receiveShadow = true;
        boardGroup.add(wingWalk);

        // 前景フレーミング：橋詰の石親柱（高さ0.85m、擬宝珠頭付き）
        var oyabashiraX = wSide * (totalBoardW * 0.5 + 0.32);
        var oyaShaft = new THREE.Mesh(
          GeoBuilders.createChamferedBeam(0.28, 0.68, 0.28, 0.035, 'z'),
          MATS.pedestalStoneMat
        );
        oyaShaft.position.set(oyabashiraX, 0.36, -0.35);
        oyaShaft.castShadow = true;
        var oyaGiboshi = new THREE.Mesh(
          GeoBuilders.createTurnedPostGeo(0.145, 0.24),
          MATS.brassGoldMetalMat
        );
        oyaGiboshi.position.set(oyabashiraX, 0.7, -0.35);
        oyaGiboshi.castShadow = true;
        var oyaAo = GeoBuilders.createContactAO(MATS, 0.28, 0.28);
        oyaAo.position.set(oyabashiraX, 0.055, -0.35);
        boardGroup.add(oyaShaft, oyaGiboshi, oyaAo);
      }

      // 桟橋下横梁（約1.9m = 0.95m×2 ピッチで真鍮ソケット列とリズムを統一）
      var crossTieCount = Math.max(4, Math.round(cfg.boardLength / 1.9));
      for (var ti = 0; ti <= crossTieCount; ti++) {
        var tz = (ti / crossTieCount) * cfg.boardLength;
        var tieBeam = new THREE.Mesh(
          GeoBuilders.createChamferedBeam(totalBoardW, 0.18, 0.38, 0.032, 'x'),
          MATS.boardDeckWalnutMat
        );
        tieBeam.position.set(0, -0.08, tz);
        tieBeam.castShadow = true;
        tieBeam.receiveShadow = true;
        boardGroup.add(tieBeam);
      }

      // 両脇の木枠縦梁と約4.5mピッチの丸太橋脚＋川底沓石（合計8〜12本）
      var pierIntervals = Math.max(3, Math.round(cfg.boardLength / 4.5));
      for (var sideIdx = -1; sideIdx <= 1; sideIdx += 2) {
        var rimX = sideIdx * (totalBoardW * 0.5 - 0.16);
        var sideRim = new THREE.Mesh(
          GeoBuilders.createChamferedBeam(0.28, 0.28, cfg.boardLength + 0.8, 0.042, 'z'),
          MATS.boardDeckWalnutMat
        );
        sideRim.position.set(rimX, 0.02, cfg.boardLength * 0.5);
        sideRim.castShadow = true;
        sideRim.receiveShadow = true;
        boardGroup.add(sideRim);

        for (var p = 0; p <= pierIntervals; p++) {
          var pz = (p / pierIntervals) * cfg.boardLength;
          var pierLog = new THREE.Mesh(pierTimberGeo, MATS.fixedRungTimberMat);
          pierLog.position.set(rimX, -0.79, pz);
          pierLog.castShadow = true;
          boardGroup.add(pierLog);

          var kutsuIshi = new THREE.Mesh(pierFoundationStoneGeo, MATS.wetWaterlineStoneMat);
          kutsuIshi.position.set(rimX, -1.06, pz);
          boardGroup.add(kutsuIshi);

          if (p > 0 && wakeSlot < pierWakeAnchors.length) {
            pierWakeAnchors[wakeSlot].x = rimX;
            pierWakeAnchors[wakeSlot].z = pz + 0.06;
            pierWakeAnchors[wakeSlot].radiusScale = 0.78;
            pierWakeAnchors[wakeSlot].active = true;
            wakeSlot++;
          }
        }
      }

      // 5-4-1. 複層木工縦棒（主レール本体＋U字溝底濃色摺り木ライナー＋両端真鍮沓キャップ）
      var railGeo = GeoBuilders.createGroovedRailGeo(cfg.boardLength);
      var grooveLinerGeo = GeoBuilders.createChamferedBeam(
        0.165,
        0.024,
        cfg.boardLength - 0.06,
        0.006,
        'z'
      );

      for (var c = 0; c < cfg.numCols; c++) {
        var rx = colToWorldX(c);
        var railMesh = new THREE.Mesh(railGeo, MATS.verticalRailHinokiMat);
        railMesh.position.set(rx, 0.03, 0);
        railMesh.castShadow = true;
        railMesh.receiveShadow = true;
        boardGroup.add(railMesh);

        var grooveLiner = new THREE.Mesh(grooveLinerGeo, MATS.railGrooveLinerMat);
        grooveLiner.position.set(rx, 0.052, cfg.boardLength * 0.5);
        grooveLiner.receiveShadow = true;
        boardGroup.add(grooveLiner);

        for (var endIdx = 0; endIdx < 2; endIdx++) {
          var capZ = endIdx === 0 ? -0.02 : cfg.boardLength + 0.02;
          var brassCap = new THREE.Mesh(railBrassCapGeo, MATS.brassGoldMetalMat);
          brassCap.position.set(rx, 0.04, capZ);
          brassCap.castShadow = true;
          boardGroup.add(brassCap);
        }
      }

      // 5-4-2. 有効追加区間 z ∈ [1.2, boardLength - 1.2] の0.95mピッチ木組みほぞ穴＆真鍮鳩目ソケット列
      var socketCoords = [];
      for (var sz = 1.2; sz <= cfg.boardLength - 1.19; sz += 0.95) {
        for (var scCol = 0; scCol < cfg.numCols; scCol++) {
          var srx = colToWorldX(scCol);
          if (scCol > 0) {
            socketCoords.push({ x: srx - 0.205, z: sz });
          }
          if (scCol < cfg.numCols - 1) {
            socketCoords.push({ x: srx + 0.205, z: sz });
          }
        }
      }

      if (socketCoords.length > 0) {
        var grommetInst = new THREE.InstancedMesh(
          grommetRingGeo,
          MATS.brassGoldMetalMat.clone(),
          socketCoords.length
        );
        var mortiseMat = MATS.railGrooveLinerMat.clone();
        mortiseMat.color.setHex(0x1c1008);
        var mortiseInst = new THREE.InstancedMesh(
          mortiseHoleGeo,
          mortiseMat,
          socketCoords.length
        );

        for (var sci = 0; sci < socketCoords.length; sci++) {
          var scP = socketCoords[sci];
          dummy.position.set(scP.x, 0.176, scP.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.setScalar(1);
          dummy.updateMatrix();
          grommetInst.setMatrixAt(sci, dummy.matrix);

          dummy.position.set(scP.x, 0.165, scP.z);
          dummy.updateMatrix();
          mortiseInst.setMatrixAt(sci, dummy.matrix);
        }
        grommetInst.instanceMatrix.needsUpdate = true;
        mortiseInst.instanceMatrix.needsUpdate = true;
        boardGroup.add(grommetInst, mortiseInst);
      }

      // スタートゲート遮断棒
      var startGateBar = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(totalBoardW - 0.4, 0.11, 0.11, 0.022, 'x'),
        MATS.brassGoldMetalMat
      );
      startGateBar.position.set(0, 0.38, 1.15);
      startGateBar.userData = { interactiveKind: 'startGate' };
      boardGroup.add(startGateBar);
      state.startGateBar = startGateBar;

      // 第1段階の導入ガイド橋プレビュー
      if (stageIndex === 0) {
        var invX0 = colToWorldX(1);
        var invX1 = colToWorldX(2);
        var invBeam = GeoBuilders.createBridgeMeshGroup(
          MATS,
          invX0,
          invX1,
          2.3,
          1,
          0,
          'preview'
        );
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

      // ゴール石台座（川底まで貫通する裾広がり基礎石柱＋水面濡れ帯付き、浮遊外側AO廃止）
      for (var g = 0; g < cfg.goals.length; g++) {
        var gDef = cfg.goals[g];
        var gx = colToWorldX(gDef.col);
        var gz = cfg.boardLength + 0.55;

        var pedGrp = new THREE.Group();
        pedGrp.position.set(gx, -0.05, gz);

        var pedStone = new THREE.Mesh(goalPedestalFullGeo, MATS.pedestalStoneMat);
        pedStone.castShadow = true;
        pedStone.receiveShadow = true;
        pedGrp.add(pedStone);

        var wetRing = new THREE.Mesh(goalWetBandGeo, MATS.wetWaterlineStoneMat);
        wetRing.position.y = -0.71;
        pedGrp.add(wetRing);

        if (wakeSlot < pierWakeAnchors.length) {
          pierWakeAnchors[wakeSlot].x = gx;
          pierWakeAnchors[wakeSlot].z = gz + 0.12;
          pierWakeAnchors[wakeSlot].radiusScale = 1.15;
          pierWakeAnchors[wakeSlot].active = true;
          wakeSlot++;
        }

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
        var itemAo = GeoBuilders.createContactAO(MATS, 0.36, 0.36);
        itemAo.position.y = 0.432;
        pedGrp.add(itemAo, itemMesh);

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

      retryDrumGroup.position.set(0, 0.02, -0.95);
      nextBellGroup.position.set(0, 0.02, -0.95);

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

      recordLineOnTapestryLoom(colA, colB, state.config.numCols, span);
      rebuildGraphAndVisualRoutes();
      openStartGateIfReady();

      SoundEngine.playWoodBridge(span);
      spawnBurst((xA + xB) * 0.5, 0.35 + archH * 0.5, z, span >= 2 ? 10 : 5);
      return true;
    }

    // -----------------------------------------------------------------------
    // ポインタ入力（タップ＆ドラッグ：橋工作＋接合ソケット発光フィードバック＋カメラ操作）
    // -----------------------------------------------------------------------
    var raycaster = new THREE.Raycaster();
    var pointerNDC = new THREE.Vector2();
    var boardPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.14);
    var planeHit = new THREE.Vector3();

    var validSocketRingGeo = new THREE.TorusGeometry(0.14, 0.028, 12, 24);
    validSocketRingGeo.rotateX(Math.PI * 0.5);
    var invalidSocketRingGeo = new THREE.TorusGeometry(0.1, 0.022, 10, 20);
    invalidSocketRingGeo.rotateX(Math.PI * 0.5);

    var pointerState = {
      active: false,
      pointerId: null,
      mode: 'none',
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
      state.previewSocketRings = [];
      if (pointerState.mode !== 'bridge' || !state.canDrawBridge) return;
      var colA = pointerState.startCol;
      var colB = pointerState.currentEndCol;
      var z = pointerState.bridgeZ;
      if (colA < 0 || colB < 0 || colA === colB) return;

      var xA = colToWorldX(colA);
      var xB = colToWorldX(colB);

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

      // 5-4-2. 接合ソケット発光フィードバック（配置可＝脈動琥珀金リング、近接不可＝控えめな赤銅小リング）
      var ringGeo = valid.ok ? validSocketRingGeo : invalidSocketRingGeo;
      var ringMat = valid.ok ? MATS.previewBridgeMat : MATS.socketInvalidCopperMat;
      var ringA = new THREE.Mesh(ringGeo, ringMat);
      ringA.position.set(xA, 0.18, z);
      var ringB = new THREE.Mesh(ringGeo, ringMat);
      ringB.position.set(xB, 0.18, z);
      previewGroup.add(ringA, ringB);
      if (valid.ok) {
        state.previewSocketRings.push(ringA, ringB);
      }

      if (!valid.ok) {
        rebuildGraphAndVisualRoutes();
        return;
      }

      var span = Math.abs(colB - colA);
      var archH = span >= 2 ? 0.68 + (span - 1) * 0.24 : 0;
      var pMesh = GeoBuilders.createBridgeMeshGroup(
        MATS,
        xA,
        xB,
        z,
        span,
        archH,
        'preview'
      );
      previewGroup.add(pMesh);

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
        buildRouteRibbonForEntity(hRoute, MATS.routePulseHeroMat, 0.16, 0.13);
      }
      for (var g = 0; g < state.goalPedestals.length; g++) {
        var ped = state.goalPedestals[g];
        ped.heroRing.visible = previewCalc.targetedByHero === ped.col;
      }

      var midX = (xA + xB) * 0.5;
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
      var halfBoardW = (state.config.numCols - 1) * state.config.railSpacing * 0.5 + 0.95;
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
        if (
          nearest === pointerState.startCol &&
          Math.abs(hit.x - colToWorldX(nearest)) > 0.22
        ) {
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
          SoundEngine.playTurnTick(true);
          openStartGateIfReady();
        } else if (act.interactiveKind === 'shelfPrize') {
          SoundEngine.playPrizeWin(act.tier === 'grand');
        }
      } else if (pointerState.mode === 'bridge') {
        clearGroupChildren(previewGroup);
        state.previewSocketRings = [];
        var colA = pointerState.startCol;
        var colB = pointerState.currentEndCol;
        var z = pointerState.bridgeZ;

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
    // 物理・グラフ遷移ステップ更新（毎フレーム状態変数直接評価・無条件維持）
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
      state.previewSocketRings = [];

      if (nextPhase === 'STATE_SPIKE_BONK_OUT') {
        state.hero.status = 'BONKED_OFF_BOARD';
        state.canAdvanceStage = false;
        clearGroupChildren(routeRibbonGroup);
        retryDrumGroup.position.set(0, 0.02, Math.max(-0.95, state.hero.z - 2.6));
        retryDrumGroup.visible = true;
        nextBellGroup.visible = false;
        sideCushionTray.position.z = Math.max(
          2.0,
          Math.min(state.config.boardLength - 1.5, state.hero.z)
        );
        state.hero.bonkAnim = {
          from: state.hero.visual.root.position.clone(),
          to: new THREE.Vector3(
            sideCushionTray.position.x,
            sideCushionTray.position.y + 0.24,
            sideCushionTray.position.z
          ),
          t: 0
        };
        SoundEngine.playBoing();
        spawnBurst(state.hero.x, 0.55 + state.hero.y, state.hero.z, 12);
      } else if (nextPhase === 'STATE_JUNK_STALL') {
        state.hero.status = 'STALLED_DIZZY';
        state.canAdvanceStage = false;
        retryDrumGroup.position.set(0, 0.02, state.config.boardLength - 3.6);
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
      } else if (
        nextPhase === 'STATE_PRIZE_SHORT_CLEAR' ||
        nextPhase === 'STATE_ARCH_CROWN_JACKPOT'
      ) {
        var isGrand = nextPhase === 'STATE_ARCH_CROWN_JACKPOT';
        state.hero.status = isGrand ? 'CELEBRATING_GRAND' : 'CELEBRATING_STANDARD';
        state.canAdvanceStage = true;
        if (state.stageIndex + 1 > state.maxUnlockedStage && state.stageIndex + 1 <= 2) {
          state.maxUnlockedStage = state.stageIndex + 1;
          stageLanterns[state.maxUnlockedStage].unlocked = true;
          stageLanterns[state.maxUnlockedStage].firebox.material = MATS.lanternGlowAmberMat;
        }

        retryDrumGroup.visible = false;
        nextBellGroup.position.set(0, 0.02, state.config.boardLength - 3.6);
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

    // -----------------------------------------------------------------------
    // 毎フレーム更新（水面2層進行波・水流ストリーク・橋脚水紋・上流水車・物理進行・カメラ）
    // -----------------------------------------------------------------------
    function updateSimulation(dt) {
      state.clockTime += dt;
      var ct = state.clockTime;

      // 5-2-2. 水面法線マップのスクロール＋頂点2波進行揺らぎ
      waterTexSet.waveNormal.offset.y -= dt * 0.19;
      waterTexSet.waveNormal.offset.x = Math.sin(ct * 0.35) * 0.04;
      waterTexSet.roughnessMap.offset.y = waterTexSet.waveNormal.offset.y;

      var waterNorm = waterGeo.attributes.normal;
      for (var wvi2 = 0; wvi2 < waterPos.count; wvi2++) {
        var wxB = waterBaseXZ[wvi2 * 2];
        var wzB = waterBaseXZ[wvi2 * 2 + 1];
        var phA = wzB * 0.85 - ct * 2.6 + wxB * 0.5;
        var phB = wzB * 1.7 - ct * 3.4 - wxB * 0.9;
        var sinA = Math.sin(phA);
        var cosA = Math.cos(phA);
        var sinB = Math.sin(phB);
        var cosB = Math.cos(phB);
        waterPos.setY(wvi2, 0.024 * sinA + 0.014 * cosB);
        var dwdx = 0.012 * cosA + 0.0126 * sinB;
        var dwdz = 0.0204 * cosA - 0.0238 * sinB;
        var invWn = 1.0 / Math.sqrt(dwdx * dwdx + 1.0 + dwdz * dwdz);
        waterNorm.setXYZ(wvi2, -dwdx * invWn, invWn, -dwdz * invWn);
      }
      waterPos.needsUpdate = true;
      waterNorm.needsUpdate = true;

      // 水流ストリーク（花びらと同じ +Z 下流方向へ循環スクロール）
      for (var wsi2 = 0; wsi2 < waterStreakStates.length; wsi2++) {
        var wsObj = waterStreakStates[wsi2];
        wsObj.z += wsObj.speed * dt;
        if (wsObj.z > 40) wsObj.z = -13;
        dummy.position.set(
          wsObj.x + Math.sin(ct * 1.1 + wsObj.phase) * 0.08,
          -0.738,
          wsObj.z
        );
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(
          0.85 + Math.sin(ct * 2.2 + wsObj.phase) * 0.2,
          1,
          wsObj.len
        );
        dummy.updateMatrix();
        waterStreaksInst.setMatrixAt(wsi2, dummy.matrix);
      }
      waterStreaksInst.instanceMatrix.needsUpdate = true;

      // 橋脚・台座柱の水紋リング脈動更新
      for (var pwi2 = 0; pwi2 < pierWakeAnchors.length; pwi2++) {
        var pw = pierWakeAnchors[pwi2];
        if (!pw.active) {
          dummy.position.set(0, -99, 0);
          dummy.scale.setScalar(0.001);
        } else {
          var pulseW = 1 + Math.sin(ct * 3.2 + pwi2 * 1.3) * 0.14;
          dummy.position.set(pw.x, -0.735, pw.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(
            pw.radiusScale * pulseW,
            1,
            pw.radiusScale * (1.28 + Math.cos(ct * 2.7 + pwi2) * 0.18)
          );
        }
        dummy.updateMatrix();
        pierWakesInst.setMatrixAt(pwi2, dummy.matrix);
      }
      pierWakesInst.instanceMatrix.needsUpdate = true;

      // 上流木造水車の回転（dt * 0.65 rad）と足元の水しぶき脈動
      waterwheelRotor.rotation.x += dt * 0.65;
      for (var msi2 = 0; msi2 < millSplashPuffs.length; msi2++) {
        var spM = millSplashPuffs[msi2];
        var spScale = 0.78 + Math.sin(ct * 6.5 + msi2 * 1.4) * 0.28;
        spM.scale.set(spScale, spScale, 1);
      }

      // ドラッグ中プレビュー接合ソケットリングの脈動
      if (state.previewSocketRings.length > 0) {
        var ringPulse = 1 + Math.sin(ct * 7.5) * 0.16;
        for (var psr = 0; psr < state.previewSocketRings.length; psr++) {
          state.previewSocketRings[psr].scale.setScalar(ringPulse);
        }
      }

      // 浮遊花びら更新（+Z下流方向）
      for (var pi2 = 0; pi2 < petalStates.length; pi2++) {
        var ps = petalStates[pi2];
        ps.z += ps.speed * dt;
        ps.rot += dt * 1.4;
        if (ps.z > 38) ps.z = -12;
        if (ps.celebrateT > 0) {
          ps.celebrateT = Math.max(0, ps.celebrateT - dt * 0.35);
        }
        var py =
          -0.725 +
          (ps.celebrateT > 0
            ? Math.sin(ps.celebrateT * Math.PI) * (2.2 + (pi2 % 5) * 0.45)
            : 0);
        dummy.position.set(ps.x + Math.sin(ct + pi2) * 0.12, py, ps.z);
        dummy.rotation.set(-Math.PI * 0.5 + ps.celebrateT * 0.8, ps.rot, 0);
        dummy.scale.setScalar(0.9 + (pi2 % 3) * 0.2);
        dummy.updateMatrix();
        floatingPetalsInst.setMatrixAt(pi2, dummy.matrix);
      }
      floatingPetalsInst.instanceMatrix.needsUpdate = true;

      // パーティクル更新
      for (var bi = 0; bi < burstParticles.length; bi++) {
        var bpObj = burstParticles[bi];
        if (bpObj.life > 0) {
          bpObj.life -= dt;
          bpObj.vy -= 6.8 * dt;
          bpObj.mesh.position.x += bpObj.vx * dt;
          bpObj.mesh.position.y += bpObj.vy * dt;
          bpObj.mesh.position.z += bpObj.vz * dt;
          bpObj.mesh.rotation.x += dt * 5;
          bpObj.mesh.rotation.y += dt * 4;
          bpObj.mesh.scale.setScalar(Math.max(0.01, bpObj.life));
          if (bpObj.life <= 0) bpObj.mesh.visible = false;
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

      // 景品屋台・木桶へ飛んでいく蓄積オブジェクトの放物線アニメーション
      for (var fi = state.flyingTransfers.length - 1; fi >= 0; fi--) {
        var tr = state.flyingTransfers[fi];
        tr.t = Math.min(1, tr.t + dt * 1.35);
        var ease = 1 - Math.pow(1 - tr.t, 3);
        tr.mesh.position.lerpVectors(tr.from, tr.to, ease);
        tr.mesh.position.y += Math.sin(Math.PI * tr.t) * 2.5;
        tr.mesh.rotation.y += dt * 3.2;
        if (tr.t >= 1) {
          tr.mesh.position.copy(tr.to);
          tr.mesh.rotation.y = 0;
          state.flyingTransfers.splice(fi, 1);
        }
      }

      // スタートゲートバーと導入ガイドの脈動
      if (state.startGateBar) {
        var targetGateY = state.phase === 'READY_GATE' ? 0.38 : -0.14;
        state.startGateBar.position.y +=
          (targetGateY - state.startGateBar.position.y) * Math.min(1, dt * 8);
      }
      if (state.invitePulseBeam && state.invitePulseBeam.visible) {
        var sPulse = 0.92 + Math.sin(ct * 4.2) * 0.1;
        state.invitePulseBeam.scale.set(1, sPulse, 1);
      }

      // ゴール台座アイテムの揺れ＆連鎖粉砕ガラクタ飛散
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
          var idleBob = ped.isHeroTarget ? Math.sin(ct * 5.2) * 0.065 : 0;
          var popS = 1 + Math.sin(ped.bounceImpulse * Math.PI * 3) * ped.bounceImpulse * 0.32;
          ped.itemMesh.position.y = 0.44 + idleBob + ped.bounceImpulse * 0.16;
          ped.itemMesh.scale.set(popS, 2 - popS, popS);
          if (ped.category === 'prize') {
            ped.itemMesh.rotation.y += dt * (ped.isHeroTarget ? 1.8 : 0.65);
          }
        }
      }

      MATS.routePulseHeroMat.emissiveIntensity = 0.48 + Math.sin(ct * 5.0) * 0.2;

      // ---------------------------------------------------------------------
      // FLOWING フェーズ中のグラフ歩行・連鎖・衝突判定
      // ---------------------------------------------------------------------
      if (state.phase === 'READY_GATE') {
        state.hero.visual.bodyGroup.position.y = Math.abs(Math.sin(ct * 3.8)) * 0.08;
        state.hero.visual.bodyGroup.rotation.y = Math.PI + Math.sin(ct * 2.2) * 0.22;
      } else if (state.phase === 'FLOWING') {
        stepEntityOnGraph(state.hero, dt);

        for (var si2 = 0; si2 < state.spikes.length; si2++) {
          var sp = state.spikes[si2];
          var wasDone = sp.finished;
          stepEntityOnGraph(sp, dt);

          // 連鎖1：トゲ玉がハズレ台座到達 → ガラクタ弾き飛ばし＆組木架台の六角釣灯籠が黄金点灯
          if (!wasDone && sp.finished) {
            var spGoal = state.goalPedestals[sp.col];
            if (spGoal && spGoal.category === 'junk' && spGoal.status === 'ACTIVE') {
              spGoal.status = 'JUNK_CLEARED_SAFE';
              spGoal.itemAo.visible = false;
              spGoal.knockVelocity = new THREE.Vector3(
                (sp.col % 2 === 0 ? -1 : 1) * 2.2,
                4.4,
                2.5
              );
              if (state.resonanceCount < loomResonanceOrbs.length) {
                loomResonanceOrbs[state.resonanceCount].material = MATS.lanternGlowAmberMat;
                state.resonanceCount++;
              }
              SoundEngine.playJunkSmash();
              spawnBurst(colToWorldX(sp.col), 0.7, state.config.boardLength + 0.5, 10);
            }
          }
        }

        // 連鎖2：トゲ玉同士の接近弾き合い＆速度スワップ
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

        state.hero.visual.root.position.set(state.hero.x, 0.11 + state.hero.y, state.hero.z);
        state.hero.visual.ao.position.y = Math.max(-state.hero.y + 0.015, -1.2);
        var heroAoScale = Math.max(0.45, 1 - state.hero.y * 0.42);
        state.hero.visual.ao.scale.setScalar(heroAoScale);
        state.hero.visual.bodyGroup.position.y = Math.abs(Math.sin(ct * 8.5)) * 0.05;
        var targetYaw =
          state.hero.mode === 'crossing'
            ? state.hero.activeBridge.toCol > state.hero.activeBridge.fromCol
              ? -Math.PI * 0.45
              : Math.PI * 0.45
            : 0;
        state.hero.visual.bodyGroup.rotation.y +=
          (targetYaw - state.hero.visual.bodyGroup.rotation.y) * Math.min(1, dt * 8);
        state.hero.visual.bodyGroup.rotation.z =
          state.hero.mode === 'crossing'
            ? state.hero.activeBridge.toCol > state.hero.activeBridge.fromCol
              ? -0.14
              : 0.14
            : 0;

        for (var k = 0; k < state.spikes.length; k++) {
          var spk = state.spikes[k];
          spk.visual.root.position.set(spk.x, 0.11 + spk.y, spk.z);
          spk.visual.spinGroup.rotation.x += spk.speed * dt * 2.5;
          if (spk.squashImpulse > 0) {
            spk.squashImpulse = Math.max(0, spk.squashImpulse - dt * 3.0);
          }
          var puni = 1 + Math.sin(ct * 7 + k * 1.7) * 0.055 + spk.squashImpulse * 0.24;
          spk.visual.spinGroup.scale.set(puni, 2 - puni, puni);
          var blink = Math.sin(ct * 1.9 + k * 2.3) > 0.96 ? 0.15 : 1.0;
          spk.visual.eyeGroup.scale.y = blink;
          spk.visual.ao.position.y = Math.max(-spk.y + 0.015, -1.2);
        }

        // 主人公 vs トゲ玉の真の3D衝突判定（立体太鼓橋アーチ上空通過中は y 差により立体交差回避）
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
        if (state.phase === 'STATE_SPIKE_BONK_OUT' && state.hero.bonkAnim) {
          var ba = state.hero.bonkAnim;
          ba.t = Math.min(1, ba.t + dt * 1.9);
          state.hero.visual.root.position.lerpVectors(ba.from, ba.to, ba.t);
          state.hero.visual.root.position.y += Math.sin(Math.PI * ba.t) * 2.1;
          state.hero.visual.bodyGroup.rotation.z = Math.sin(ct * 6) * 0.42;
        } else if (state.phase === 'STATE_JUNK_STALL') {
          state.hero.visual.bodyGroup.rotation.z = Math.sin(ct * 7.5) * 0.28;
          state.hero.visual.bodyGroup.position.y = 0;
        } else if (
          state.phase === 'STATE_PRIZE_SHORT_CLEAR' ||
          state.phase === 'STATE_ARCH_CROWN_JACKPOT'
        ) {
          var jumpAmp = state.phase === 'STATE_ARCH_CROWN_JACKPOT' ? 0.34 : 0.18;
          state.hero.visual.bodyGroup.position.y = Math.abs(Math.sin(ct * 6.5)) * jumpAmp;
          state.hero.visual.bodyGroup.rotation.y += dt * 2.4;
        }

        if (retryDrumGroup.visible) {
          var dPulse = 1 + Math.sin(ct * 5.5) * 0.05;
          drumBody.scale.set(dPulse, 2 - dPulse, dPulse);
          drumSkin.scale.set(dPulse, 0.24 * (2 - dPulse), dPulse);
        }
        if (nextBellGroup.visible) {
          goldCrownRing.rotation.z += dt * 1.5;
          jadeButton.position.y = 0.4 + Math.sin(ct * 4.8) * 0.045;
        }
      }

      // ---------------------------------------------------------------------
      // 透視投影カメラ追従と太陽光シャドウ追従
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

      var baseDist =
        10.6 + (state.config.numCols - 3) * 0.95 + state.camZoomOffset + state.camDragLeanZ;
      var horizR = Math.cos(state.camOrbitPitch) * baseDist;
      var camY = Math.max(2.2, Math.sin(state.camOrbitPitch) * baseDist + state.camDragLeanY);
      var desiredCamX = state.camLookX + Math.sin(state.camOrbitYaw) * horizR + state.camDragLeanX;
      var desiredCamZ = state.camFocusZ - Math.cos(state.camOrbitYaw) * horizR;

      camera.position.x += (desiredCamX - camera.position.x) * Math.min(1, dt * 6.0);
      camera.position.y += (camY - camera.position.y) * Math.min(1, dt * 6.0);
      camera.position.z += (desiredCamZ - camera.position.z) * Math.min(1, dt * 6.0);
      camera.lookAt(state.camLookX, 0.65, state.camFocusZ + 2.4);

      sunLight.position.set(18, 19, state.camFocusZ - 9);
      sunLight.target.position.set(0, 0, state.camFocusZ + 2);
      sunLight.target.updateMatrixWorld();
    }

    function onResize() {
      var w = container.clientWidth || window.innerWidth;
      var h = Math.max(1, container.clientHeight || window.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    }
    window.addEventListener('resize', onResize);

    // 初期ステージ（第1段階）開始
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
    // 有効入力範囲内の異なる具体的入力値（4種＋連鎖ケース）を条件式に代入し、
    // 4種類の排他的到達状態IDと2段階状態伝播連鎖への遷移を決定論的に検証して返す。
    //
    // ■ 検証対応関係（対象盤面：第2段階 STAGE_CONFIGS[1], numCols=4, boardLength=18.0, spikes=2）
    // 1. 具体的入力値①（最小値／無操作）：playerInputs = []
    //    ・発火条件式：`dx*dx + dz*dz < hitR*hitR && Math.abs(dy) < 0.52`
    //    ・到達状態ID：`STATE_SPIKE_BONK_OUT`（目標不成立B・自動補正なし）
    //    ・構造変化：主人公が盤面外左脇の腕木支持クッション籠（sideCushionTray）へ落下（status='BONKED_OFF_BOARD'）、
    //      ルートリボン消灯、描き足し＆次段階進行ロック、鞍型台座付き再挑戦太鼓（retryDrumGroup）のみ出現。
    // 2. 具体的入力値②（左端区間短線タップ）：playerInputs = [{ colA: 0, colB: 1, z: 2.6 }]
    //    ・発火条件式：`hero.finished === true && goalPed.category === 'junk' && goalPed.status !== 'JUNK_CLEARED_SAFE'`
    //    ・到達状態ID：`STATE_JUNK_STALL`（目標不成立A・自動補正なし）
    //    ・構造変化：ハズレ石ころが画面左・景品屋台脇の拾い物木桶（accumulatedJunkGroup）へ放物線蓄積、
    //      主人公は台座上で目回し停止（status='STALLED_DIZZY'）、retryDrumGroup のみ出現。
    // 3. 具体的入力値③（範囲中央短線タップ）：playerInputs = [{ colA: 1, colB: 2, z: 5.2 }]
    //    ・発火条件式：`hero.finished === true && goalPed.category === 'prize' && !(goalPed.tier === 'grand' && hero.maxSpanUsed >= 2)`
    //    ・到達状態ID：`STATE_PRIZE_SHORT_CLEAR`（目標成立A）
    //    ・構造変化：木製コマ景品が画面左・景品屋台のひな壇黒漆飾り皿へ実物展示、画面右・橋大工の組木架台に短横桟が蓄積、
    //      次段階翡翠ベル（nextBellGroup）出現＆次段階灯籠アンロック。
    // 4. 具体的入力値④（複数縦線またぎ長橋ドラッグ）：playerInputs = [{ colA: 1, colB: 3, z: 2.6 }]（span = 2）
    //    ・発火条件式：`hero.finished === true && goalPed.tier === 'grand' && hero.maxSpanUsed >= 2`
    //    ・到達状態ID：`STATE_ARCH_CROWN_JACKPOT`（目標成立B）
    //    ・構造変化：大宝石景品が景品屋台最上段・朱毛氈特等席アルコーブの飾り皿へ展示、組木架台に朱塗ミニ太鼓橋が蓄積、
    //      両岸4基の祝祭灯籠が黄金点灯＆64枚の花びら吹雪が舞い、屋台の特等景品タップで祝祭チャイム演奏が解放。
    // =======================================================================
    window.__verifyInteractiveStates = function () {
      var stage2 = STAGE_CONFIGS[1];

      var case1 = AmidaGraph.simulateDeterministicOutcome(stage2, []);
      var case2 = AmidaGraph.simulateDeterministicOutcome(stage2, [
        { colA: 0, colB: 1, z: 2.6 }
      ]);
      var case3 = AmidaGraph.simulateDeterministicOutcome(stage2, [
        { colA: 1, colB: 2, z: 5.2 }
      ]);
      var case4 = AmidaGraph.simulateDeterministicOutcome(stage2, [
        { colA: 1, colB: 3, z: 2.6 }
      ]);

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
