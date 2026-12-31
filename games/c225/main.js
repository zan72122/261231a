/**
 * main.js
 * 「あみだに せんを かきたす 3D」本編モジュール（Three.js r128 完全対応・3D視覚設計全面改修版）
 * - 主役あみだの図地分離：下部横桁(y=-0.34m)・耳桁(y=-0.26m)の暗色沈下、鳩目廃止、小型発進ゲート、
 *   高明度木曽檜縦棒(幅0.38m, 上面y=0.22m)＋白木象牙ガイドインレイ、面一白木固定横棒、手すり無し鏡面朱漆反り橋、
 *   埋没ゼロの一筆書き連続3Dフィレット予測光路チューブ、0.35m水面ギャップ＋真鍮渡り樋のゴール台座
 * - 川の水深と流れ：流心y=-2.18mのBeer-Lambert水深吸収＋橋下水影0.32、onBeforeCompile 2層異方性法線合成＆
 *   橋下空反射抑制(0.38)、流速差のある湾曲水流リボン80本、下流へ34°で開くV字ケルビン航跡32基
 * - 樹種別骨格と枝透け：しだれ柳8本(3型・交差柳簾240房)、川辺の棚枝モミジ8本(2型・水平葉層)、
 *   箒立ち大ケヤキ14本(3型・枝先葉房148個)、里山裾の杉・檜32本(3型・非対称針葉枝棚、円錐・球塊ゼロ)
 * - 建築・石・光・3層空間：照り反りいぶし銀本瓦屋根4棟、6スパン懸垂紅白幕、軒下落ち影Linear AO、
 *   角丸矩形Contact AO(fog:false)、蕨手＆格子和紙火袋付き石灯籠、3階層野面積み護岸212個、
 *   斜め横前方太陽光(-22, 13.5, camFocusZ+4.5)、実画角内の左右下隅前景＆左上柳枝先、上流S字蛇行と里の家並み・川霧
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
  // Web Audio 合成サウンド（無変更で完全維持）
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
  // 決定論ノイズ・上流S字蛇行・水深断面・川岸地形高さ関数
  // =========================================================================
  function detRand(seed) {
    var s = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
  }

  function smooth01(t) {
    var c = t < 0 ? 0 : t > 1 ? 1 : t;
    return c * c * (3 - 2 * c);
  }

  function clampVal(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  // 3-6-2. z > 27m の上流領域で左奥（-X側）山あいの谷へ優雅にカーブするS字蛇行オフセット（z <= 27m は厳密に 0）
  function upstreamBendX(z) {
    if (z <= 27.0) return 0.0;
    return -smooth01((z - 27.0) / 38.0) * 14.5;
  }

  // 水際ラインの自然な微細蛇行オフセット（±0.22m 以内）
  function bankMeanderOffset(sideSign, z) {
    return (
      0.15 * Math.sin(z * 0.22 + (sideSign > 0 ? 0.5 : 2.3)) +
      0.07 * Math.cos(z * 0.49 - (sideSign > 0 ? 1.1 : 0.4))
    );
  }

  // 3-2-1. 川底断面高さ：水面 y=-0.76m に対し岸際 |lx|=5.3m で y=-0.85m（水深0.09m）、流心 lx=0 で y=-2.18m（水深1.42m）
  function riverbedHeightAt(x, z) {
    var lx = x - upstreamBendX(z);
    var ax = Math.abs(lx);
    if (ax >= 5.75) return -0.78;
    if (ax >= 5.3) {
      var edgeT = (ax - 5.3) / 0.45;
      return -0.85 + 0.07 * edgeT;
    }
    var t = 1 - Math.pow(ax / 5.3, 1.72);
    var micro =
      (0.025 * Math.sin(lx * 1.9 + z * 0.75) + 0.015 * Math.cos(lx * 3.3 - z * 1.4)) * t;
    return -0.85 - 1.33 * t + micro;
  }

  // 左右岸の連続ハイトフィールド高さ（上流の川蛇行に完全同期）
  function terrainHeightAt(x, z) {
    var lx = x - upstreamBendX(z);
    var sideSign = lx >= 0 ? 1 : -1;
    var ax = Math.abs(lx);
    var meander = bankMeanderOffset(sideSign, z);
    var waterToe = 5.3 + meander * 0.45;
    var terraceStart = 5.85 + meander;

    if (ax <= waterToe) {
      return -0.85;
    }
    if (ax < terraceStart) {
      var st = smooth01((ax - waterToe) / Math.max(0.2, terraceStart - waterToe));
      return -0.85 + 0.87 * st;
    }
    if (ax <= 10.5) {
      var tt = (ax - terraceStart) / Math.max(1.0, 10.5 - terraceStart);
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
      0.18 * Math.sin((lx + z) * 0.31);
    return 0.11 + 4.25 * Math.pow(ht, 1.32) + hillRidge * (0.22 + 1.15 * ht);
  }

  // =========================================================================
  // 立体ジオメトリビルダー（縦棒・反り橋・本瓦屋根・懸垂幕・蕨手灯籠・樹種別骨格＆葉叢・V字航跡）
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
        Math.max(0.02, w - b * 1.5),
        Math.max(0.02, h - b * 1.5),
        b
      );
      var geo = new THREE.ExtrudeGeometry(shape, {
        depth: Math.max(0.02, length - b * 2),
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

    // 3-1-2. あみだ縦棒断面（幅 0.38m、U字溝内幅 0.14m、bevelSegments: 5, bevelSize: 0.024m）
    // y=+0.06m 配置時に上面が厳密に y=+0.22m になるようローカル上端を +0.16m に設計
    function createGroovedRailGeo(length) {
      var shape = new THREE.Shape();
      shape.moveTo(-0.142, -0.096);
      shape.lineTo(0.142, -0.096);
      shape.quadraticCurveTo(0.166, -0.096, 0.166, -0.062);
      shape.lineTo(0.166, 0.106);
      shape.quadraticCurveTo(0.166, 0.136, 0.132, 0.136);
      shape.lineTo(0.092, 0.136);
      shape.quadraticCurveTo(0.072, 0.026, 0.0, 0.026);
      shape.quadraticCurveTo(-0.072, 0.026, -0.092, 0.136);
      shape.lineTo(-0.132, 0.136);
      shape.quadraticCurveTo(-0.166, 0.136, -0.166, 0.106);
      shape.lineTo(-0.166, -0.062);
      shape.quadraticCurveTo(-0.166, -0.096, -0.142, -0.096);

      var geo = new THREE.ExtrudeGeometry(shape, {
        depth: Math.max(0.1, length - 0.048),
        bevelEnabled: true,
        bevelSegments: 5,
        steps: 1,
        bevelSize: 0.024,
        bevelThickness: 0.024
      });
      geo.translate(0, 0, 0.024);

      if (geo.index !== null) {
        var nonIdx = geo.toNonIndexed();
        geo.setIndex(null);
        geo.setAttribute('position', nonIdx.attributes.position);
      }
      geo.computeVertexNormals();

      // 上面・溝内のみ u=0.5 中心の溝・象牙肩プロファイルへ投影し、外側面は明るい木曽檜柾目域へ投影
      var pos = geo.attributes.position;
      var norm = geo.attributes.normal;
      var uvs = new Float32Array(pos.count * 2);
      for (var i = 0; i < pos.count; i += 3) {
        var ny = (norm.getY(i) + norm.getY(i + 1) + norm.getY(i + 2)) / 3;
        var anz = Math.abs((norm.getZ(i) + norm.getZ(i + 1) + norm.getZ(i + 2)) / 3);
        for (var k = 0; k < 3; k++) {
          var vi = i + k;
          var px = pos.getX(vi);
          var py = pos.getY(vi);
          var pz = pos.getZ(vi);
          var u, v;
          if (anz > 0.75) {
            u = clampVal(0.04 + (px + 0.19) * 0.45, 0.02, 0.24);
            v = py * 0.8 + 0.5;
          } else if (ny > 0.18 || Math.abs(px) < 0.125) {
            u = clampVal(px / 0.38 + 0.5, 0.01, 0.99);
            v = pz * 0.34;
          } else {
            var sideBand = clampVal((py + 0.12) * 0.55, 0.02, 0.20);
            u = px >= 0 ? 0.98 - sideBand : 0.02 + sideBand;
            v = pz * 0.34;
          }
          uvs[vi * 2] = u;
          uvs[vi * 2 + 1] = v;
        }
      }
      geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      return geo;
    }

    // 外向き法線（y単調増加 CCW）厳守の回転体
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

    // バッファジオメトリ結合（vertexColors 属性がある場合も欠落なく結合）
    function mergeGeometries(geos) {
      var totalVerts = 0;
      var hasColors = false;
      var nonIndexedList = [];
      for (var i = 0; i < geos.length; i++) {
        var g = geos[i].index ? geos[i].toNonIndexed() : geos[i];
        if (g.attributes.color) hasColors = true;
        nonIndexedList.push(g);
        totalVerts += g.attributes.position.count;
      }
      var posArr = new Float32Array(totalVerts * 3);
      var normArr = new Float32Array(totalVerts * 3);
      var uvArr = new Float32Array(totalVerts * 2);
      var colArr = hasColors ? new Float32Array(totalVerts * 3) : null;
      var offset = 0;

      for (var k = 0; k < nonIndexedList.length; k++) {
        var ng = nonIndexedList[k];
        if (!ng.attributes.normal) {
          ng.computeVertexNormals();
        }
        var p = ng.attributes.position;
        var n = ng.attributes.normal;
        var u = ng.attributes.uv;
        var c = ng.attributes.color;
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
          if (colArr) {
            colArr[o3] = c ? c.getX(v) : 1.0;
            colArr[o3 + 1] = c ? c.getY(v) : 1.0;
            colArr[o3 + 2] = c ? c.getZ(v) : 1.0;
          }
        }
        offset += p.count;
      }

      var out = new THREE.BufferGeometry();
      out.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
      out.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
      out.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
      if (colArr) {
        out.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
      }
      return out;
    }

    // 3-4-2. 6隅に巻き上がる蕨手（わらびて）彫刻を備えた六角灯籠笠屋根ジオメトリ
    function createHexLanternRoofGeo(radius, height, withWarabite) {
      var pts = [
        new THREE.Vector2(0.004, 0),
        new THREE.Vector2(radius, 0),
        new THREE.Vector2(radius * 1.05, height * 0.12),
        new THREE.Vector2(radius * 0.70, height * 0.42),
        new THREE.Vector2(radius * 0.30, height * 0.70),
        new THREE.Vector2(radius * 0.13, height * 0.78),
        new THREE.Vector2(radius * 0.21, height * 0.89),
        new THREE.Vector2(0.003, height * 1.06)
      ];
      var baseRoof = new THREE.LatheGeometry(pts, 6);
      if (!withWarabite) return baseRoof;

      var parts = [baseRoof];
      for (var k = 0; k < 6; k++) {
        var ang = (k / 6) * Math.PI * 2 + Math.PI * 0.5;
        var ca = Math.cos(ang);
        var sa = Math.sin(ang);
        var r0 = radius * 0.84;
        var r1 = radius * 1.08;
        var r2 = radius * 1.18;
        var r3 = radius * 1.09;
        var wCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(ca * r0, height * 0.15, sa * r0),
          new THREE.Vector3(ca * r1, height * 0.08, sa * r1),
          new THREE.Vector3(ca * r2, height * 0.20, sa * r2),
          new THREE.Vector3(ca * r3, height * 0.30, sa * r3)
        ]);
        parts.push(new THREE.TubeGeometry(wCurve, 8, radius * 0.068, 6, false));
      }
      return mergeGeometries(parts);
    }

    // 3-3. 先細り＆根張り対応の樹木曲幹・枝スイープチューブ生成（配管のような等径円柱を排除）
    function createTaperedCurveTubeGeo(curve, tubularSegs, radialSegs, rStart, rEnd, rootFlare) {
      var pts = curve.getSpacedPoints(tubularSegs);
      var rings = [];
      var prevUp = new THREE.Vector3(0, 0, 1);

      for (var i = 0; i <= tubularSegs; i++) {
        var t = i / tubularSegs;
        var p = pts[i];
        var tan = curve.getTangent(t).normalize();
        if (i === 0 && Math.abs(tan.dot(prevUp)) > 0.92) {
          prevUp.set(1, 0, 0);
        }
        var binorm = new THREE.Vector3().crossVectors(tan, prevUp);
        if (binorm.lengthSq() < 1e-6) {
          binorm.set(1, 0, 0);
        } else {
          binorm.normalize();
        }
        var norm = new THREE.Vector3().crossVectors(binorm, tan).normalize();
        prevUp.copy(norm);

        var radBase = lerp(rStart, rEnd, Math.pow(t, 0.82));
        var ringVerts = [];
        for (var j = 0; j <= radialSegs; j++) {
          var theta = (j / radialSegs) * Math.PI * 2;
          var flare = 1.0;
          if (rootFlare && t < 0.24) {
            var ft = 1 - t / 0.24;
            flare = 1 + ft * ft * (0.28 + 0.24 * Math.cos(theta * 5));
          }
          var rr = Math.max(0.004, radBase * flare);
          var vx = p.x + (norm.x * Math.cos(theta) + binorm.x * Math.sin(theta)) * rr;
          var vy = p.y + (norm.y * Math.cos(theta) + binorm.y * Math.sin(theta)) * rr;
          var vz = p.z + (norm.z * Math.cos(theta) + binorm.z * Math.sin(theta)) * rr;
          ringVerts.push(vx, vy, vz, j / radialSegs, t * 2.5);
        }
        rings.push(ringVerts);
      }

      var quadCount = tubularSegs * radialSegs;
      var posArr = new Float32Array(quadCount * 6 * 3);
      var uvArr = new Float32Array(quadCount * 6 * 2);
      var ptr3 = 0;
      var ptr2 = 0;

      function pushRV(rv, idx) {
        var b = idx * 5;
        posArr[ptr3++] = rv[b];
        posArr[ptr3++] = rv[b + 1];
        posArr[ptr3++] = rv[b + 2];
        uvArr[ptr2++] = rv[b + 3];
        uvArr[ptr2++] = rv[b + 4];
      }

      for (var ti = 0; ti < tubularSegs; ti++) {
        var rA = rings[ti];
        var rB = rings[ti + 1];
        for (var ri = 0; ri < radialSegs; ri++) {
          pushRV(rA, ri);
          pushRV(rA, ri + 1);
          pushRV(rB, ri + 1);

          pushRV(rA, ri);
          pushRV(rB, ri + 1);
          pushRV(rB, ri);
        }
      }

      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
      geo.computeVertexNormals();
      return geo;
    }

    // 3-4-3. 角張りと割れ面を持つ野面積み自然石ジオメトリ
    function createNaturalBoulderGeo(radius, detail, seedOffset) {
      var geo = new THREE.IcosahedronGeometry(radius, detail || 1);
      var pos = geo.attributes.position;
      for (var i = 0; i < pos.count; i++) {
        var x = pos.getX(i);
        var y = pos.getY(i);
        var z = pos.getZ(i);
        var n1 = Math.sin(x * 3.9 + seedOffset) * Math.cos(z * 3.6 - seedOffset * 0.7);
        var n2 = Math.cos((y * 1.4 - x) * 5.2 + seedOffset * 1.7);
        // 平面的な割れ面・角張りを残す非線形クランプ
        var facet = Math.sign(n1) * Math.pow(Math.abs(n1), 0.58) * 0.24 + n2 * 0.09;
        var flatten = y < 0 ? 0.64 : 0.84;
        var scale = 1.0 + facet;
        var cutX = Math.max(-radius * 1.08, Math.min(radius * 1.08, x * scale * 1.15));
        pos.setXYZ(i, cutX, y * scale * flatten, z * scale * 0.96);
      }
      AmidaTextures.applyBoxProjectedUV(geo, 0.85, 0.85, 'z');
      return geo;
    }

    // 3-4-1. 12分割の照り反り曲面本瓦屋根スロープ＋軒先丸瓦小口列ジオメトリ
    function createCurvedKawaraRoofSlopeGeo(width, depthSpan, riseH, sagAmt, thickness, uTiles) {
      var segs = 12;
      var hw = width * 0.5;
      var ht = (thickness || 0.075) * 0.5;
      var tileRepU = uTiles || Math.max(1, width / 1.15);
      var tileRepV = Math.max(0.6, depthSpan / 1.25);

      var topPts = [];
      var botPts = [];
      for (var i = 0; i <= segs; i++) {
        var t = i / segs; // 0=棟側, 1=軒先側
        var z = t * depthSpan;
        var y = riseH * (1 - t) - sagAmt * Math.sin(t * Math.PI);
        topPts.push({ y: y + ht, z: z, v: t * tileRepV });
        botPts.push({ y: y - ht, z: z, v: t * tileRepV });
      }

      var tris = [];
      var uvs = [];
      function addQuad(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, u0, v0, u1, v1) {
        tris.push(ax, ay, az, bx, by, bz, cx, cy, cz);
        uvs.push(u0, v0, u1, v0, u1, v1);
        tris.push(ax, ay, az, cx, cy, cz, dx, dy, dz);
        uvs.push(u0, v0, u1, v1, u0, v1);
      }

      for (var s = 0; s < segs; s++) {
        var t0 = topPts[s];
        var t1 = topPts[s + 1];
        var b0 = botPts[s];
        var b1 = botPts[s + 1];
        // 上面
        addQuad(-hw, t0.y, t0.z, -hw, t1.y, t1.z, hw, t1.y, t1.z, hw, t0.y, t0.z, 0, t0.v, tileRepU, t1.v);
        // 下面
        addQuad(hw, b0.y, b0.z, hw, b1.y, b1.z, -hw, b1.y, b1.z, -hw, b0.y, b0.z, 0, b0.v, tileRepU, b1.v);
        // 左右破風側面
        addQuad(-hw, b0.y, b0.z, -hw, b1.y, b1.z, -hw, t1.y, t1.z, -hw, t0.y, t0.z, t0.v, 0, t1.v, 0.2);
        addQuad(hw, t0.y, t0.z, hw, t1.y, t1.z, hw, b1.y, b1.z, hw, b0.y, b0.z, t0.v, 0, t1.v, 0.2);
      }
      // 棟端・軒先端
      addQuad(-hw, topPts[segs].y, topPts[segs].z, -hw, botPts[segs].y, botPts[segs].z, hw, botPts[segs].y, botPts[segs].z, hw, topPts[segs].y, topPts[segs].z, 0, 0, tileRepU, 0.15);
      addQuad(hw, topPts[0].y, topPts[0].z, hw, botPts[0].y, botPts[0].z, -hw, botPts[0].y, botPts[0].z, -hw, topPts[0].y, topPts[0].z, 0, 0, tileRepU, 0.15);

      var slabGeo = new THREE.BufferGeometry();
      slabGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tris), 3));
      slabGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
      slabGeo.computeVertexNormals();

      // 軒先の丸瓦小口列（16本マージ）
      var eaveCount = Math.max(10, Math.min(18, Math.round(width / 0.28)));
      var parts = [slabGeo];
      var eaveY = topPts[segs].y - ht * 0.25;
      var eaveZ = topPts[segs].z - 0.05;
      for (var e = 0; e < eaveCount; e++) {
        var ex = -hw + 0.14 + (e / Math.max(1, eaveCount - 1)) * (width - 0.28);
        var cyl = new THREE.CylinderGeometry(0.046, 0.046, 0.22, 8);
        cyl.rotateX(Math.PI * 0.5 + 0.28);
        cyl.translate(ex, eaveY + 0.02, eaveZ);
        parts.push(cyl);
      }
      return mergeGeometries(parts);
    }

    // 3-4-1. 6スパンの懸垂線（花飾り留め垂れ）と縦ドレープ波を持つ紅白飾り幕ジオメトリ
    function createDrapedValanceGeo(width, height) {
      var geo = new THREE.PlaneGeometry(width, height, 48, 8);
      var pos = geo.attributes.position;
      var cols = new Float32Array(pos.count * 3);
      var redC = new THREE.Color(0xc93838);
      var whiteC = new THREE.Color(0xf4ead8);

      for (var i = 0; i < pos.count; i++) {
        var x = pos.getX(i);
        var y = pos.getY(i); // +height/2 (上端) .. -height/2 (下端)
        var u = (x + width * 0.5) / width; // 0..1
        var vDown = (height * 0.5 - y) / height; // 0=上端留め口, 1=下端裾

        // 6スパンの懸垂垂れ（花留め位置でキュッと持ち上がり、中間で優美に垂れる）
        var spanPhase = Math.abs(Math.sin(u * Math.PI * 6));
        var catenaryDrop = spanPhase * spanPhase * 0.13 * (0.25 + 0.75 * vDown);
        // 縦ドレープひだ波
        var drapeZ =
          Math.sin(u * Math.PI * 30) * 0.028 * (0.2 + 0.8 * vDown) +
          spanPhase * 0.045 * Math.sin(vDown * Math.PI * 0.85);
        var hemScallop = Math.sin(u * Math.PI * 30) * 0.012 * vDown;

        pos.setXYZ(i, x, y - catenaryDrop + hemScallop, drapeZ);

        // 12パネルの紅白塗り分け＋ひだ谷の自然な陰影
        var panelIdx = Math.min(11, Math.floor(u * 12));
        var baseC = panelIdx % 2 === 0 ? redC : whiteC;
        var foldShade = 0.84 + 0.16 * Math.sin(u * Math.PI * 30);
        cols[i * 3] = baseC.r * foldShade;
        cols[i * 3 + 1] = baseC.g * foldShade;
        cols[i * 3 + 2] = baseC.b * foldShade;
      }

      geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      geo.computeVertexNormals();
      return geo;
    }

    // 3-2-3. 流速感を生む細長テーパー湾曲水流リボン（分割 2×10）
    function createTaperedStreamRibbonGeo() {
      var geo = new THREE.PlaneGeometry(0.15, 1.0, 2, 10);
      geo.rotateX(-Math.PI * 0.5);
      var pos = geo.attributes.position;
      for (var i = 0; i < pos.count; i++) {
        var x = pos.getX(i);
        var z = pos.getZ(i); // -0.5 .. +0.5
        var vn = z + 0.5; // 0..1
        var taper = Math.sin(vn * Math.PI);
        var curveX = Math.sin(vn * Math.PI * 1.5) * 0.035;
        pos.setX(i, x * (0.25 + 0.85 * taper) + curveX);
      }
      geo.computeVertexNormals();
      return geo;
    }

    // 3-2-3. 橋脚・石台座から下流（+Z）へ開き角34°で二股に伸びるV字ケルビン航跡リボン（分割 12×8）
    function createKelvinWakeGeo() {
      var segU = 6; // 片腕6分割 × 左右2腕 = 12分割
      var segV = 8; // 上流先頭→下流 8分割
      var halfAngleTan = Math.tan((17 * Math.PI) / 180); // 開き角 34° = ±17°
      var wakeLen = 2.2;

      var tris = [];
      var uvs = [];

      function buildArm(sideSign) {
        var grid = [];
        for (var iv = 0; iv <= segV; iv++) {
          var v = iv / segV;
          var zCenter = -0.08 * (1 - v) + v * wakeLen;
          var xCenter = sideSign * (0.13 + halfAngleTan * (v * wakeLen) + 0.07 * Math.sqrt(v));
          var halfRibW = 0.085 + v * 0.145;
          var row = [];
          for (var iu = 0; iu <= segU; iu++) {
            var u = iu / segU; // 0=内側, 1=外側
            var off = (u - 0.5) * 2 * halfRibW;
            var nx = sideSign * 0.94;
            var nz = -0.34;
            row.push({
              x: xCenter + nx * off,
              y: 0,
              z: zCenter + nz * off,
              u: u,
              v: v
            });
          }
          grid.push(row);
        }

        for (var jv = 0; jv < segV; jv++) {
          for (var ju = 0; ju < segU; ju++) {
            var a = grid[jv][ju];
            var b = grid[jv + 1][ju];
            var c = grid[jv + 1][ju + 1];
            var d = grid[jv][ju + 1];
            if (sideSign > 0) {
              tris.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
              uvs.push(a.u, a.v, b.u, b.v, c.u, c.v);
              tris.push(a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z);
              uvs.push(a.u, a.v, c.u, c.v, d.u, d.v);
            } else {
              tris.push(a.x, a.y, a.z, c.x, c.y, c.z, b.x, b.y, b.z);
              uvs.push(a.u, a.v, c.u, c.v, b.u, b.v);
              tris.push(a.x, a.y, a.z, d.x, d.y, d.z, c.x, c.y, c.z);
              uvs.push(a.u, a.v, d.u, d.v, c.u, c.v);
            }
          }
        }
      }

      buildArm(-1);
      buildArm(1);

      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tris), 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
      geo.computeVertexNormals();
      return geo;
    }

    // 3-3-1. しだれ柳の交差曲面柳簾カード（幅 0.48m × 長さ 2.8m、2×10分割を弓なりに反らせて直交クロス結合）
    function createWillowCurtainCardGeo() {
      var parts = [];
      var angles = [0, Math.PI * 0.46];
      for (var a = 0; a < 2; a++) {
        var pg = new THREE.PlaneGeometry(0.66, 2.85, 2, 10);
        // 上端を y=0 支点にして下方向（-2.8m）へ滝のように垂らす
        pg.translate(0, -1.4, 0);
        var pos = pg.attributes.position;
        var ca = Math.cos(angles[a]);
        var sa = Math.sin(angles[a]);
        for (var i = 0; i < pos.count; i++) {
          var lx = pos.getX(i);
          var ly = pos.getY(i); // 0 .. -2.8
          var t = Math.min(1, Math.max(0, -ly / 2.8));
          var bow = Math.sin(t * Math.PI * 0.78) * 0.16 * (a === 0 ? 1 : -0.8);
          var rx = lx * ca - bow * sa;
          var rz = lx * sa + bow * ca;
          pos.setXYZ(i, rx, ly, rz);
        }
        pg.computeVertexNormals();
        parts.push(pg);
      }
      return mergeGeometries(parts);
    }

    // 3-3-2. モミジの水平棚枝（たなえだ）葉層パッド（厚み 0.28m × 広がり 1.55m、アルファ葉カード10枚積層マージ）
    function createMapleShelfPadGeo(variantSeed) {
      var parts = [];
      for (var i = 0; i < 10; i++) {
        var ang = i * 2.39996 + variantSeed * 1.7;
        var ringR = i === 0 ? 0.05 : 0.22 + Math.sqrt(i / 10) * 0.46;
        var cardW = 0.82 + (i % 3) * 0.12;
        var pg = new THREE.PlaneGeometry(cardW, cardW, 2, 2);
        pg.rotateX(-Math.PI * 0.5);

        var pos = pg.attributes.position;
        var cols = new Float32Array(pos.count * 3);
        var layerH = ((i / 9) - 0.5) * 0.22;
        var tiltX = Math.sin(ang) * 0.24;
        var tiltZ = Math.cos(ang) * 0.24;
        var rotY = ang + variantSeed;
        var cy = Math.cos(rotY);
        var sy = Math.sin(rotY);

        for (var v = 0; v < pos.count; v++) {
          var vx = pos.getX(v);
          var vz = pos.getZ(v);
          var arch = (1 - (vx * vx + vz * vz) / (cardW * cardW * 0.5)) * 0.055;
          var rx = vx * cy - vz * sy;
          var rz = vx * sy + vz * cy;
          var wy = layerH + arch + rx * tiltX + rz * tiltZ;
          pos.setXYZ(v, Math.cos(ang) * ringR + rx, wy, Math.sin(ang) * ringR + rz);

          var shade = 0.62 + 0.46 * smooth01((wy + 0.14) / 0.28);
          cols[v * 3] = shade;
          cols[v * 3 + 1] = shade;
          cols[v * 3 + 2] = shade;
        }
        pg.setAttribute('color', new THREE.BufferAttribute(cols, 3));
        pg.computeVertexNormals();
        parts.push(pg);
      }
      return mergeGeometries(parts);
    }

    // 3-3-3. 大ケヤキの枝先葉房クラスタ（球塊を使わず、外周アルファ葉カード8枚を傘状に立体交差）
    function createKeyakiFoliageClusterGeo(variantSeed) {
      var parts = [];
      for (var i = 0; i < 8; i++) {
        var az = (i / 8) * Math.PI * 2 + variantSeed * 1.1;
        var rad = i < 2 ? 0.10 : 0.30 + (i % 2) * 0.14;
        var pg = new THREE.PlaneGeometry(1.06, 0.98, 2, 2);
        // 葉房の根元から外側へ扇状に開く角度
        pg.rotateX(-Math.PI * 0.34 - (i % 3) * 0.12);
        pg.rotateY(az);

        var pos = pg.attributes.position;
        var cols = new Float32Array(pos.count * 3);
        var yOff = (i < 2 ? 0.16 : -0.04 + (i % 3) * 0.08);
        for (var v = 0; v < pos.count; v++) {
          var px = pos.getX(v) + Math.cos(az) * rad;
          var py = pos.getY(v) + yOff;
          var pz = pos.getZ(v) + Math.sin(az) * rad;
          pos.setXYZ(v, px, py, pz);

          var sunT = smooth01((py + 0.36) / 0.82);
          var shade = 0.46 + 0.64 * sunT;
          cols[v * 3] = shade;
          cols[v * 3 + 1] = shade;
          cols[v * 3 + 2] = shade * 0.96;
        }
        pg.setAttribute('color', new THREE.BufferAttribute(cols, 3));
        pg.computeVertexNormals();
        parts.push(pg);
      }
      return mergeGeometries(parts);
    }

    // 3-3-4. 杉・檜の非対称な反り垂れ扇形針葉ブレード群（7〜9段・枝間の隙間付き・ConeGeometry完全廃止）
    function createCedarCrownGeo(variantIdx) {
      var parts = [];
      var numTiers = 7 + (variantIdx % 3); // 7, 8, 9段
      var baseH = 0.88;
      var topH = 5.35 + variantIdx * 0.32;

      for (var tier = 0; tier < numTiers; tier++) {
        var t = tier / (numTiers - 1);
        var yTier = lerp(baseH, topH, Math.pow(t, 0.92));
        var spread = lerp(1.58, 0.38, Math.pow(t, 0.86)) * (0.9 + detRand(variantIdx * 31 + tier) * 0.22);
        var bladesInTier = tier === numTiers - 1 ? 3 : 3 + ((tier + variantIdx) % 3); // 3〜5枚

        for (var b = 0; b < bladesInTier; b++) {
          // 非対称な回転角と自然な枝欠け（隙間）
          var az =
            (b / bladesInTier) * Math.PI * 2 +
            tier * 1.95 +
            variantIdx * 0.8 +
            (detRand(tier * 13 + b + variantIdx * 7) - 0.5) * 0.45;
          var bladeLen = spread * (0.86 + detRand(tier * 17 + b) * 0.28);
          var bladeW = bladeLen * 0.96;

          var ca = Math.cos(az);
          var sa = Math.sin(az);
          var droopPitch = 0.24 + (1 - t) * 0.24;
          for (var rollIdx = 0; rollIdx < 2; rollIdx++) {
            var rollAng = rollIdx === 0 ? 0.34 : -0.34;
            var cRoll = Math.cos(rollAng), sRoll = Math.sin(rollAng);
            var pg = new THREE.PlaneGeometry(bladeW, bladeLen, 2, 4);
            pg.rotateX(-Math.PI * 0.5);
            pg.translate(0, 0, bladeLen * 0.48);
            var pos = pg.attributes.position;
            var cols = new Float32Array(pos.count * 3);
            for (var v = 0; v < pos.count; v++) {
              var lx0 = pos.getX(v);
              var lz = pos.getZ(v);
              var lx = lx0 * cRoll;
              var rollY = Math.abs(lx0) * sRoll * (rollIdx === 0 ? 0.55 : -0.45);
              var rn = clampVal(lz / Math.max(0.1, bladeLen), 0, 1);
              var archY =
                Math.sin(rn * Math.PI * 0.65) * 0.14 -
                rn * rn * bladeLen * droopPitch +
                rollY;
              var wx = lx * ca - lz * sa;
              var wz = lx * sa + lz * ca;
              var wy = yTier + archY;
              pos.setXYZ(v, wx, wy, wz);
              var shade = (0.46 + 0.44 * t) * (0.66 + 0.44 * rn) * (rollIdx === 0 ? 1.04 : 0.88);
              cols[v * 3] = shade; cols[v * 3 + 1] = shade; cols[v * 3 + 2] = shade;
            }
            pg.setAttribute('color', new THREE.BufferAttribute(cols, 3));
            pg.computeVertexNormals();
            parts.push(pg);
          }
        }
      }
      // 梢（こずえ）頂部の立ち上がり針葉房（幹先端が裸棒として突き出ないよう包む）
      for (var ka = 0; ka < 3; ka++) {
        var kPg = new THREE.PlaneGeometry(0.68, 0.86, 2, 2);
        kPg.translate(0, topH + 0.08, 0);
        kPg.rotateY((ka / 3) * Math.PI);
        var kp = kPg.attributes.position;
        var kc = new Float32Array(kp.count * 3);
        for (var kv = 0; kv < kp.count; kv++) {
          kc[kv * 3] = 0.88; kc[kv * 3 + 1] = 0.94; kc[kv * 3 + 2] = 0.88;
        }
        kPg.setAttribute('color', new THREE.BufferAttribute(kc, 3));
        kPg.computeVertexNormals();
        parts.push(kPg);
      }
      return mergeGeometries(parts);
    }

    // 低木・シダ用の自然な葉房クラスタ（アルファ切り抜きカード交差・Icosahedron団子廃止）
    function createShrubClusterGeo() {
      var parts = [];
      for (var i = 0; i < 6; i++) {
        var az = (i / 6) * Math.PI * 2 + 0.35;
        var pg = new THREE.PlaneGeometry(0.84, 0.72, 2, 2);
        pg.translate(0, 0.28, 0);
        pg.rotateX(-0.52 - (i % 2) * 0.18);
        pg.rotateY(az);
        var pos = pg.attributes.position;
        var cols = new Float32Array(pos.count * 3);
        for (var v = 0; v < pos.count; v++) {
          var py = pos.getY(v);
          var sh = 0.52 + 0.56 * smooth01(py / 0.65);
          cols[v * 3] = sh;
          cols[v * 3 + 1] = sh;
          cols[v * 3 + 2] = sh;
        }
        pg.setAttribute('color', new THREE.BufferAttribute(cols, 3));
        pg.computeVertexNormals();
        parts.push(pg);
      }
      return mergeGeometries(parts);
    }

    // 水際のアシ・菖蒲5枚ブレード束ジオメトリ
    function createReedClumpGeo() {
      var parts = [];
      var bladeConfigs = [
        { ang: 0.0, lean: 0.16, h: 0.82, w: 0.048 },
        { ang: 1.25, lean: 0.28, h: 0.68, w: 0.044 },
        { ang: 2.45, lean: 0.24, h: 0.74, w: 0.046 },
        { ang: 3.75, lean: 0.34, h: 0.58, w: 0.042 },
        { ang: 5.05, lean: 0.26, h: 0.64, w: 0.044 }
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

    // 円形乗算 Contact AO（fog: false 適用済マテリアル使用）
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

    // 2-5 & 3-4-1. 建築基壇・橋詰・角柱用の角丸矩形 Contact AO
    function createRectContactAO(MATS, halfW, halfD) {
      var geo = new THREE.PlaneGeometry(halfW * 2, halfD * 2);
      var mesh = new THREE.Mesh(geo, MATS.rectContactAoShadowMat);
      mesh.rotation.x = -Math.PI * 0.5;
      mesh.position.y = 0.014;
      mesh.renderOrder = 1;
      return mesh;
    }

    // 主人公（からくり姫だるま玉）
    function createHeroCharacter(MATS) {
      var root = new THREE.Group();
      var ao = createContactAO(MATS, 0.48, 0.48);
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

      var crownGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 1), MATS.rubyGemMat);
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
      var ao = createContactAO(MATS, 0.50, 0.50);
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

    // 景品4種＆ガラクタ3種（多面カット宝石・完熟リンゴ果皮・本漆王冠）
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
            new THREE.OctahedronGeometry(0.068, 1),
            i % 2 === 0 ? MATS.rubyGemMat : MATS.emeraldJadeMat
          );
          orb.position.set(Math.cos(a) * 0.39, 0.39, Math.sin(a) * 0.39);
          group.add(orb);
        }
        var topJewel = new THREE.Mesh(new THREE.OctahedronGeometry(0.115, 1), MATS.rubyGemMat);
        topJewel.position.y = 0.49;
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

        // ブリリアント多面カット宝石（flatShading: true でシャープなファセット反射）
        var gemPts = [
          new THREE.Vector2(0.004, 0.16),
          new THREE.Vector2(0.22, 0.32),
          new THREE.Vector2(0.36, 0.45),
          new THREE.Vector2(0.23, 0.61),
          new THREE.Vector2(0.004, 0.62)
        ];
        var gemGeo = new THREE.LatheGeometry(gemPts, 10).toNonIndexed();
        gemGeo.computeVertexNormals();
        var gemMesh = new THREE.Mesh(gemGeo, MATS.rubyGemMat);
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
          new THREE.TubeGeometry(stemCurve, 12, 0.022, 10, false),
          MATS.fixedRungTimberMat
        );
        group.add(stem);

        var leafShape = new THREE.Shape();
        leafShape.moveTo(0, 0);
        leafShape.quadraticCurveTo(0.12, 0.1, 0.24, 0.02);
        leafShape.quadraticCurveTo(0.12, -0.07, 0, 0);
        var leafGeo = new THREE.ExtrudeGeometry(leafShape, {
          depth: 0.016,
          bevelEnabled: true,
          bevelSegments: 2,
          bevelSize: 0.008,
          bevelThickness: 0.008
        });
        var leaf = new THREE.Mesh(leafGeo, MATS.fruitLeafGreenMat);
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
        var rockGeo = createNaturalBoulderGeo(0.27, 2, 2.4);
        var rockMesh = new THREE.Mesh(rockGeo, MATS.junkPebbleStoneMat);
        rockMesh.position.y = 0.18;
        rockMesh.castShadow = true;
        group.add(rockMesh);
      } else {
        var paperGeo = new THREE.IcosahedronGeometry(0.28, 2);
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

    // 3-1-2. 高い手すりと真鍮柱を全廃した一体型朱塗反り橋桁ジオメトリ（32分割リボン押出し、奥行0.26m、厚み0.09m）
    function createArchBridgeRibbonGeo(minX, width, archHeight, zCenter, depth, thickness, segs) {
      var nSeg = segs || 32;
      var hz = depth * 0.5;
      var ht = thickness * 0.5;
      var topArr = [];
      var botArr = [];

      for (var i = 0; i <= nSeg; i++) {
        var t = i / nSeg;
        var x = minX + width * t;
        // 上面が両端で y=0.220m に面一接合し、中央で +archHeight 反り上がる
        var yTop = 0.220 + Math.sin(Math.PI * t) * archHeight;
        var slope = (Math.PI * archHeight * Math.cos(Math.PI * t)) / width;
        var invL = 1 / Math.sqrt(1 + slope * slope);
        var nx = -slope * invL;
        var ny = invL;

        topArr.push({ x: x, y: yTop, u: t * Math.max(1.5, width * 0.7) });
        botArr.push({
          x: x - nx * thickness,
          y: yTop - ny * thickness,
          u: t * Math.max(1.5, width * 0.7)
        });
      }

      var tris = [];
      var uvs = [];
      function pushQ(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, u0, v0, u1, v1) {
        tris.push(ax, ay, az, bx, by, bz, cx, cy, cz);
        uvs.push(u0, v0, u1, v0, u1, v1);
        tris.push(ax, ay, az, cx, cy, cz, dx, dy, dz);
        uvs.push(u0, v0, u1, v1, u0, v1);
      }

      for (var s = 0; s < nSeg; s++) {
        var t0 = topArr[s];
        var t1 = topArr[s + 1];
        var b0 = botArr[s];
        var b1 = botArr[s + 1];
        var zF = zCenter + hz;
        var zB = zCenter - hz;

        // 上面（甲板）
        pushQ(t0.x, t0.y, zF, t1.x, t1.y, zF, t1.x, t1.y, zB, t0.x, t0.y, zB, t0.u, 0, t1.u, 1);
        // 下面
        pushQ(b0.x, b0.y, zB, b1.x, b1.y, zB, b1.x, b1.y, zF, b0.x, b0.y, zF, t0.u, 0, t1.u, 1);
        // 手前側面 (+Z)
        pushQ(b0.x, b0.y, zF, b1.x, b1.y, zF, t1.x, t1.y, zF, t0.x, t0.y, zF, t0.u, 0, t1.u, 0.35);
        // 奥側面 (-Z)
        pushQ(t0.x, t0.y, zB, t1.x, t1.y, zB, b1.x, b1.y, zB, b0.x, b0.y, zB, t0.u, 0, t1.u, 0.35);
      }

      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tris), 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
      geo.computeVertexNormals();
      return geo;
    }

    // 3-1-2. 横線（面一白木固定横棒 / 描き足し短横線 / 背後の縦棒を隠さない一体型朱塗反り橋）構築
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
            ? MATS.fixedRungHinokiMat
            : span >= 2
              ? MATS.playerArchBridgeMat
              : MATS.playerShortRungMat;

      if (span <= 1) {
        // 中心 y=0.155m・高さ 0.13m・奥行 0.19m → 上面 y=0.220m で縦棒肩と完全面一（U字溝を塞がない内法幅）
        var clearSpan = Math.max(0.24, width - 0.15);
        var beamGeo = createChamferedBeam(clearSpan, 0.13, 0.19, 0.022, 'x');
        var beam = new THREE.Mesh(beamGeo, mat);
        beam.position.set(midX, 0.155, z);
        beam.castShadow = kind !== 'preview';
        beam.receiveShadow = true;
        group.add(beam);

        // 上面中央に幅 0.062m の明るい象牙インレイ道筋を走らせる
        if (kind !== 'preview') {
          var inlayGeo = createChamferedBeam(clearSpan + 0.05, 0.012, 0.062, 0.003, 'x');
          var inlay = new THREE.Mesh(inlayGeo, MATS.railInlayIvoryMat);
          inlay.position.set(midX, 0.217, z);
          group.add(inlay);
        }

        // 両端のT字接続部：縦棒に噛み合う黒漆ほぞカラー (0.11×0.16×0.24m) ＋ 真鍮目釘ピン（半径0.034m, 16分割）
        var collarGeo = createChamferedBeam(0.11, 0.16, 0.24, 0.016, 'x');
        var collarMat = kind === 'preview' ? mat : MATS.blackJoineryCollarMat;
        var pinGeo = new THREE.CylinderGeometry(0.034, 0.034, 0.036, 16);
        var pinMat = kind === 'preview' ? mat : MATS.brassGoldMetalMat;

        var cOffL = minX + 0.135;
        var cOffR = maxX - 0.135;
        var collarL = new THREE.Mesh(collarGeo, collarMat);
        collarL.position.set(cOffL, 0.142, z);
        var collarR = new THREE.Mesh(collarGeo, collarMat);
        collarR.position.set(cOffR, 0.142, z);
        collarL.castShadow = kind !== 'preview';
        collarR.castShadow = kind !== 'preview';
        group.add(collarL, collarR);

        var pinL = new THREE.Mesh(pinGeo, pinMat);
        pinL.position.set(cOffL, 0.214, z);
        var pinR = new THREE.Mesh(pinGeo, pinMat);
        pinR.position.set(cOffR, 0.214, z);
        group.add(pinL, pinR);

        if (kind !== 'preview') {
          var aoL = createRectContactAO(MATS, 0.11, 0.14);
          aoL.position.set(cOffL, 0.222, z);
          var aoR = createRectContactAO(MATS, 0.11, 0.14);
          aoR.position.set(cOffR, 0.222, z);
          group.add(aoL, aoR);
        }
      } else {
        // 32分割一体型朱塗反り橋桁（手すり・高い真鍮柱ゼロ、奥行 0.26m、厚み 0.09m）
        var archGirderGeo = createArchBridgeRibbonGeo(minX, width, archHeight, z, 0.26, 0.09, 32);
        var archGirder = new THREE.Mesh(archGirderGeo, mat);
        archGirder.castShadow = kind !== 'preview';
        archGirder.receiveShadow = true;
        group.add(archGirder);

        // 両縁の細い金蒔絵側帯（幅 0.025m 相当＝半径 0.013m チューブ）
        var trimPtsF = [];
        var trimPtsB = [];
        for (var i = 0; i <= 28; i++) {
          var t = i / 28;
          var tx = minX + width * t;
          var ty = 0.216 + Math.sin(Math.PI * t) * archHeight;
          trimPtsF.push(new THREE.Vector3(tx, ty, z + 0.132));
          trimPtsB.push(new THREE.Vector3(tx, ty, z - 0.132));
        }
        var trimMat = kind === 'preview' ? mat : MATS.brassGoldMetalMat;
        var trimF = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(trimPtsF), 32, 0.013, 8, false),
          trimMat
        );
        var trimB = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(trimPtsB), 32, 0.013, 8, false),
          trimMat
        );
        group.add(trimF, trimB);

        // 両端の低い真鍮沓金具（高さわずか 0.048m で視界を一切遮らない）
        var shoeGeo = createChamferedBeam(0.14, 0.048, 0.28, 0.01, 'x');
        var shoeL = new THREE.Mesh(shoeGeo, trimMat);
        shoeL.position.set(minX + 0.05, 0.218, z);
        var shoeR = new THREE.Mesh(shoeGeo, trimMat);
        shoeR.position.set(maxX - 0.05, 0.218, z);
        group.add(shoeL, shoeR);

        if (kind !== 'preview') {
          var aoLA = createRectContactAO(MATS, 0.13, 0.16);
          aoLA.position.set(minX + 0.05, 0.222, z);
          var aoRA = createRectContactAO(MATS, 0.13, 0.16);
          aoRA.position.set(maxX - 0.05, 0.222, z);
          group.add(aoLA, aoRA);
        }
      }

      return group;
    }

    // 対話トリガー（再挑戦太鼓・次段階翡翠ベル）の鞍型マウント台座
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
          MATS.structuralSubTimberMat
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
        MATS.structuralSubTimberMat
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
      createTaperedCurveTubeGeo: createTaperedCurveTubeGeo,
      mergeGeometries: mergeGeometries,
      createNaturalBoulderGeo: createNaturalBoulderGeo,
      createCurvedKawaraRoofSlopeGeo: createCurvedKawaraRoofSlopeGeo,
      createDrapedValanceGeo: createDrapedValanceGeo,
      createTaperedStreamRibbonGeo: createTaperedStreamRibbonGeo,
      createKelvinWakeGeo: createKelvinWakeGeo,
      createWillowCurtainCardGeo: createWillowCurtainCardGeo,
      createMapleShelfPadGeo: createMapleShelfPadGeo,
      createKeyakiFoliageClusterGeo: createKeyakiFoliageClusterGeo,
      createCedarCrownGeo: createCedarCrownGeo,
      createShrubClusterGeo: createShrubClusterGeo,
      createReedClumpGeo: createReedClumpGeo,
      createContactAO: createContactAO,
      createRectContactAO: createRectContactAO,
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
      renderer.toneMappingExposure = 1.04;
    }
    container.appendChild(renderer.domElement);

    var scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0xbaa996, 30, 122);

    // 3-5-2. PMREMGenerator によるプロシージャル IBL（下半球を 0x09110e に引き締め自然な下向き暗部を作る）
    if (typeof THREE.PMREMGenerator === 'function') {
      var pmrem = new THREE.PMREMGenerator(renderer);
      if (pmrem.compileEquirectangularShader) {
        pmrem.compileEquirectangularShader();
      }
      var envScene = new THREE.Scene();
      var envSphereGeo = new THREE.SphereGeometry(42, 32, 24);
      var ePos = envSphereGeo.attributes.position;
      var eCols = new Float32Array(ePos.count * 3);
      var cZenith = new THREE.Color(0x162c52);
      var cMidSky = new THREE.Color(0x4e7ea8);
      var cHorizon = new THREE.Color(0xe29d62);
      var cGround = new THREE.Color(0x09110e);
      var tmpEnvCol = new THREE.Color();

      for (var ei = 0; ei < ePos.count; ei++) {
        var ny = ePos.getY(ei) / 42;
        if (ny >= 0.35) {
          tmpEnvCol.copy(cMidSky).lerp(cZenith, smooth01((ny - 0.35) / 0.65));
        } else if (ny >= -0.02) {
          tmpEnvCol.copy(cHorizon).lerp(cMidSky, smooth01((ny + 0.02) / 0.37));
        } else {
          tmpEnvCol.copy(cGround).lerp(cHorizon, smooth01((ny + 0.36) / 0.34));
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
        new THREE.MeshBasicMaterial({ color: 0xffe8bc, side: THREE.DoubleSide })
      );
      sunDisc.position.set(-22, 13.5, 4.5);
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
    window.__amidaTextureGenMs = texBundle.generationTimeMs;

    // -----------------------------------------------------------------------
    // 3-5. 光と色のダイナミックレンジ刷新（斜め横前方低め斜光＋深い暗部と斜め影の確立）
    // -----------------------------------------------------------------------
    var hemiLight = new THREE.HemisphereLight(0x8cb6e2, 0x0d0a08, 0.19);
    scene.add(hemiLight);

    var sunLight = new THREE.DirectionalLight(0xffd89c, 1.64);
    sunLight.position.set(-22, 13.5, 7.7);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 1.5;
    sunLight.shadow.camera.far = 88;
    sunLight.shadow.camera.left = -25;
    sunLight.shadow.camera.right = 25;
    sunLight.shadow.camera.top = 28;
    sunLight.shadow.camera.bottom = -18;
    sunLight.shadow.bias = -0.00028;
    if ('normalBias' in sunLight.shadow) {
      sunLight.shadow.normalBias = 0.018;
    }
    scene.add(sunLight);
    scene.add(sunLight.target);

    var rimLight = new THREE.DirectionalLight(0x7caae8, 0.18);
    rimLight.position.set(16, 8, 24);
    scene.add(rimLight);

    var stallEaveLight = new THREE.PointLight(0xffa444, 0.46, 4.4, 2.0);
    stallEaveLight.position.set(6.35, 1.92, 9.5);
    scene.add(stallEaveLight);

    var workshopEaveLight = new THREE.PointLight(0xffa444, 0.46, 4.4, 2.0);
    workshopEaveLight.position.set(-6.35, 2.05, 9.5);
    scene.add(workshopEaveLight);

    // 空ドーム
    var skyDome = new THREE.Mesh(new THREE.SphereGeometry(155, 40, 24), MATS.skyGradientDomeMat);
    scene.add(skyDome);

    var dummy = new THREE.Object3D();
    var tmpColor = new THREE.Color();

    // -----------------------------------------------------------------------
    // 3-2-1. 川底断面（流心 y=-2.18m）と水深吸収（Beer-Lambert 減衰＋橋下水影 0.32）
    // -----------------------------------------------------------------------
    var canalBedGeo = new THREE.PlaneGeometry(16.0, 112, 48, 128);
    canalBedGeo.rotateX(-Math.PI * 0.5);
    canalBedGeo.translate(0, 0, 38);
    var bedPos = canalBedGeo.attributes.position;
    var bedColors = new Float32Array(bedPos.count * 3);
    var colShallowPebble = new THREE.Color(0xb4a48c);
    var colAbyssalDeep = new THREE.Color(0x041116);
    var colAbyssalMid = new THREE.Color(0x071c22);

    for (var bvi = 0; bvi < bedPos.count; bvi++) {
      var localBx = bedPos.getX(bvi);
      var bz = bedPos.getZ(bvi);
      var bx = localBx + upstreamBendX(bz);
      var by = riverbedHeightAt(bx, bz);
      bedPos.setX(bvi, bx);
      bedPos.setY(bvi, by);

      var depthD = Math.max(0, -0.76 - by);
      var atten = Math.exp(-depthD * 1.45);
      // あみだ橋直下領域 (|lx| < 4.6m, z ∈ [-1.5, 25.5]) に橋影減衰係数 0.32 を乗算
      var bridgeMaskBed =
        smooth01((4.6 - Math.abs(localBx)) / 1.15) *
        smooth01((bz + 1.5) / 1.5) *
        smooth01((25.5 - bz) / 1.6);
      var totalAtten = atten * lerp(1.0, 0.32, bridgeMaskBed);

      tmpColor.copy(colAbyssalDeep).lerp(colAbyssalMid, clampVal(atten * 1.6, 0, 1));
      tmpColor.lerp(colShallowPebble, clampVal(totalAtten, 0, 1));
      bedColors[bvi * 3] = tmpColor.r;
      bedColors[bvi * 3 + 1] = tmpColor.g;
      bedColors[bvi * 3 + 2] = tmpColor.b;
    }
    canalBedGeo.setAttribute('color', new THREE.BufferAttribute(bedColors, 3));
    canalBedGeo.computeVertexNormals();

    var canalBed = new THREE.Mesh(canalBedGeo, MATS.riverbedPebbleMat);
    canalBed.receiveShadow = true;
    scene.add(canalBed);

    // 川底散布玉石 InstancedMesh（110個：主に浅瀬〜中深部 |lx|=2.6〜5.2m に集め水深減衰ティント）
    var riverCobbleGeo = GeoBuilders.createNaturalBoulderGeo(0.24, 1, 3.1);
    var riverbedCobbleMat = MATS.canalStoneWallMat.clone();
    riverbedCobbleMat.color.setHex(0xffffff);
    var riverbedCobblesInst = new THREE.InstancedMesh(riverCobbleGeo, riverbedCobbleMat, 110);
    riverbedCobblesInst.receiveShadow = true;
    var cobblePalette = [0x786e60, 0x5d6e72, 0x526958, 0x8a7e6e, 0x475c63];

    for (var cbi = 0; cbi < 110; cbi++) {
      var cbSide = cbi % 2 === 0 ? -1 : 1;
      var cbLocalX = cbSide * (2.6 + detRand(cbi * 7 + 1) * 2.6);
      var cbz = -11 + (cbi / 110) * 66 + (detRand(cbi * 7 + 2) - 0.5) * 1.4;
      var cbx = cbLocalX + upstreamBendX(cbz);
      var cby = riverbedHeightAt(cbx, cbz) + 0.04;
      var cbs = 0.65 + detRand(cbi * 7 + 3) * 1.15;

      dummy.position.set(cbx, cby, cbz);
      dummy.rotation.set(
        (detRand(cbi * 7 + 4) - 0.5) * 0.35,
        detRand(cbi * 7 + 5) * Math.PI * 2,
        (detRand(cbi * 7 + 6) - 0.5) * 0.35
      );
      dummy.scale.set(cbs * 1.1, cbs * (0.58 + detRand(cbi + 99) * 0.3), cbs * 0.94);
      dummy.updateMatrix();
      riverbedCobblesInst.setMatrixAt(cbi, dummy.matrix);

      var cbDepth = Math.max(0, -0.76 - cby);
      var cbAtten = Math.max(0.10, Math.exp(-cbDepth * 1.45));
      var underBridgeCb =
        Math.abs(cbLocalX) < 4.5 && cbz > -1.5 && cbz < 25.5 ? 0.36 : 1.0;
      tmpColor
        .setHex(cobblePalette[cbi % cobblePalette.length])
        .multiplyScalar(cbAtten * underBridgeCb);
      riverbedCobblesInst.setColorAt(cbi, tmpColor);
    }
    riverbedCobblesInst.instanceMatrix.needsUpdate = true;
    if (riverbedCobblesInst.instanceColor) riverbedCobblesInst.instanceColor.needsUpdate = true;
    scene.add(riverbedCobblesInst);

    // -----------------------------------------------------------------------
    // 3-2-2. 水面メッシュ（64×192分割・2層法線合成・水深アルファ aWaterAlpha・橋下反射抑制 aBridgeShade）
    // -----------------------------------------------------------------------
    var waterGeo = new THREE.PlaneGeometry(12.6, 112, 64, 192);
    waterGeo.rotateX(-Math.PI * 0.5);
    waterGeo.translate(0, 0, 38);
    var waterPos = waterGeo.attributes.position;
    var waterBaseLXZ = new Float32Array(waterPos.count * 3); // [localX, worldX, worldZ]
    var waterCols = new Float32Array(waterPos.count * 3);
    var waterAlphaAttr = new Float32Array(waterPos.count);
    var bridgeShadeAttr = new Float32Array(waterPos.count);

    var colShoreWater = new THREE.Color(0x1f5250);
    var colMidChannel = new THREE.Color(0x0c313a);
    var colDeepChannel = new THREE.Color(0x061b23);

    for (var wvi = 0; wvi < waterPos.count; wvi++) {
      var lwx = waterPos.getX(wvi);
      var wz = waterPos.getZ(wvi);
      var wx = lwx + upstreamBendX(wz);
      waterPos.setX(wvi, wx);

      waterBaseLXZ[wvi * 3] = lwx;
      waterBaseLXZ[wvi * 3 + 1] = wx;
      waterBaseLXZ[wvi * 3 + 2] = wz;

      var wBedY = riverbedHeightAt(wx, wz);
      var wDepth = Math.max(0, -0.76 - wBedY);
      var depthT = smooth01((wDepth - 0.09) / 1.32);

      // 橋桁直下で 1.0、外側で 0.0 に滑らかに遷移
      var bShade =
        smooth01((4.45 - Math.abs(lwx)) / 1.15) *
        smooth01((wz + 1.4) / 1.5) *
        smooth01((25.6 - wz) / 1.6);
      bridgeShadeAttr[wvi] = bShade;

      // 岸際水深 0.1m で 0.34 → 流心水深 1.4m で 0.94
      waterAlphaAttr[wvi] = clampVal(lerp(0.34, 0.94, Math.pow(depthT, 0.78)) + bShade * 0.04, 0.32, 0.96);

      if (depthT < 0.5) {
        tmpColor.copy(colShoreWater).lerp(colMidChannel, depthT * 2.0);
      } else {
        tmpColor.copy(colMidChannel).lerp(colDeepChannel, (depthT - 0.5) * 2.0);
      }
      tmpColor.multiplyScalar(lerp(1.0, 0.62, bShade));
      waterCols[wvi * 3] = tmpColor.r;
      waterCols[wvi * 3 + 1] = tmpColor.g;
      waterCols[wvi * 3 + 2] = tmpColor.b;
    }
    waterGeo.setAttribute('color', new THREE.BufferAttribute(waterCols, 3));
    waterGeo.setAttribute('aWaterAlpha', new THREE.BufferAttribute(waterAlphaAttr, 1));
    waterGeo.setAttribute('aBridgeShade', new THREE.BufferAttribute(bridgeShadeAttr, 1));

    // Three.js r128 MeshPhysicalMaterial への onBeforeCompile 2層法線＆橋下反射抑制シェーダ注入
    var waterUniforms = {
      uFlowNormalB: { value: waterTexSet.flowNormalB },
      uFlowOffsetA: { value: new THREE.Vector2(0, 0) },
      uFlowOffsetB: { value: new THREE.Vector2(0, 0) }
    };
    MATS.canalWaterMat.customProgramCacheKey = function () {
      return 'canalWater2LayerBridgeShadeV3';
    };
    MATS.canalWaterMat.onBeforeCompile = function (shader) {
      shader.uniforms.uFlowNormalB = waterUniforms.uFlowNormalB;
      shader.uniforms.uFlowOffsetA = waterUniforms.uFlowOffsetA;
      shader.uniforms.uFlowOffsetB = waterUniforms.uFlowOffsetB;

      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        '#include <common>\n' +
          'attribute float aWaterAlpha;\n' +
          'attribute float aBridgeShade;\n' +
          'varying float vWaterAlpha;\n' +
          'varying float vBridgeShade;\n' +
          'varying vec2 vUvA;\n' +
          'varying vec2 vUvB;\n' +
          'uniform vec2 uFlowOffsetA;\n' +
          'uniform vec2 uFlowOffsetB;'
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n' +
          'vec4 waterWorldPos = modelMatrix * vec4( transformed, 1.0 );\n' +
          'vUvA = waterWorldPos.xz * vec2( 0.16, 0.09 ) + uFlowOffsetA;\n' +
          'vUvB = waterWorldPos.xz * vec2( 0.27, 0.17 ) + uFlowOffsetB;\n' +
          'vWaterAlpha = aWaterAlpha;\n' +
          'vBridgeShade = aBridgeShade;'
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <common>',
        '#include <common>\n' +
          'varying float vWaterAlpha;\n' +
          'varying float vBridgeShade;\n' +
          'varying vec2 vUvA;\n' +
          'varying vec2 vUvB;\n' +
          'uniform sampler2D uFlowNormalB;'
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        '#include <color_fragment>\n' + 'diffuseColor.a = vWaterAlpha;'
      );

      var rghChunk = THREE.ShaderChunk.roughnessmap_fragment.replace('vUv', 'vUvA');
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        rghChunk
      );

      var normChunk = THREE.ShaderChunk.normal_fragment_maps.replace(
        /vec3\s+mapN\s*=\s*texture2D\(\s*normalMap\s*,\s*vUv\s*\)\.xyz\s*\*\s*2\.0\s*-\s*1\.0\s*;/,
        'vec3 mapNA = texture2D( normalMap, vUvA ).xyz * 2.0 - 1.0;\n' +
          'vec3 mapNB = texture2D( uFlowNormalB, vUvB ).xyz * 2.0 - 1.0;\n' +
          'vec3 mapN = normalize( vec3( mapNA.xy + mapNB.xy * 0.78, mapNA.z * mapNB.z ) );'
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        normChunk
      );

      if (
        shader.fragmentShader.indexOf('gl_FragColor = vec4( outgoingLight, diffuseColor.a );') !==
        -1
      ) {
        shader.fragmentShader = shader.fragmentShader.replace(
          'gl_FragColor = vec4( outgoingLight, diffuseColor.a );',
          'outgoingLight *= mix( 1.0, 0.38, vBridgeShade );\n' +
            'gl_FragColor = vec4( outgoingLight, diffuseColor.a );'
        );
      } else {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <tonemapping_fragment>',
          'gl_FragColor.rgb *= mix( 1.0, 0.38, vBridgeShade );\n#include <tonemapping_fragment>'
        );
      }
    };

    var canalWaterMesh = new THREE.Mesh(waterGeo, MATS.canalWaterMat);
    canalWaterMesh.position.y = -0.76;
    canalWaterMesh.receiveShadow = true;
    scene.add(canalWaterMesh);

    // 3-2-3. 水流リボン80本（流心 2.8〜3.6 m/s vs 岸際 0.9〜1.4 m/s の明確な流速差）
    var streakRibbonGeo = GeoBuilders.createTaperedStreamRibbonGeo();
    var streakMat = MATS.waterFoamStreakMat.clone();
    streakMat.color.setHex(0xffffff);
    var waterStreaksInst = new THREE.InstancedMesh(streakRibbonGeo, streakMat, 80);
    waterStreaksInst.frustumCulled = false;
    var waterStreakStates = [];

    for (var wsi = 0; wsi < 80; wsi++) {
      var wsLocalX = (detRand(wsi * 5 + 11) - 0.5) * 9.8;
      var absLX = Math.abs(wsLocalX);
      var wsSpeed =
        absLX < 2.2
          ? 2.8 + detRand(wsi * 5 + 14) * 0.8
          : absLX > 3.8
            ? 0.9 + detRand(wsi * 5 + 14) * 0.5
            : 1.65 + detRand(wsi * 5 + 14) * 0.85;
      var wsWidthScale = (0.09 + detRand(wsi * 5 + 16) * 0.11) / 0.15;
      waterStreakStates.push({
        localX: wsLocalX,
        z: -14 + detRand(wsi * 5 + 12) * 76,
        len: 2.4 + detRand(wsi * 5 + 13) * 2.2,
        wScale: wsWidthScale,
        speed: wsSpeed,
        phase: detRand(wsi * 5 + 15) * Math.PI * 2
      });
      var streakLum = absLX < 2.2 ? 0.95 : 0.72;
      tmpColor.setRGB(0.88 * streakLum, 0.96 * streakLum, 1.0 * streakLum);
      waterStreaksInst.setColorAt(wsi, tmpColor);
    }
    if (waterStreaksInst.instanceColor) waterStreaksInst.instanceColor.needsUpdate = true;
    scene.add(waterStreaksInst);

    // 3-2-3. 橋脚・石台座・小堰岩から下流（+Z）へ開くV字ケルビン航跡32基（foamWakeMask UVスクロール）
    var kelvinWakeGeo = GeoBuilders.createKelvinWakeGeo();
    var wakeUniforms = { uWakeScroll: { value: 0 } };
    var wakeMat = MATS.waterFoamStreakMat.clone();
    wakeMat.opacity = 0.64;
    wakeMat.customProgramCacheKey = function () {
      return 'kelvinWakeScrollV3';
    };
    wakeMat.onBeforeCompile = function (shader) {
      shader.uniforms.uWakeScroll = wakeUniforms.uWakeScroll;
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <common>',
        '#include <common>\nuniform float uWakeScroll;'
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        'float wPhA = fract( vUv.y * 1.15 - uWakeScroll );\n' +
          'float wPhB = fract( wPhA + 0.5 );\n' +
          'float wBlend = sin( wPhA * 3.14159265 );\n' +
          'wBlend = wBlend * wBlend;\n' +
          'vec4 texA = texture2D( map, vec2( vUv.x, 0.08 + wPhA * 0.78 ) );\n' +
          'vec4 texB = texture2D( map, vec2( vUv.x, 0.08 + wPhB * 0.78 ) );\n' +
          'vec4 sampledDiffuseColor = mix( texB, texA, wBlend );\n' +
          'float bowEnv = smoothstep( 0.0, 0.09, vUv.y ) * pow( max( 0.0, 1.0 - vUv.y ), 0.85 );\n' +
          'sampledDiffuseColor.a *= bowEnv;\n' +
          'diffuseColor *= sampledDiffuseColor;'
      );
    };

    var pierWakesInst = new THREE.InstancedMesh(kelvinWakeGeo, wakeMat, 32);
    pierWakesInst.frustumCulled = false;
    var pierWakeAnchors = [];
    var staticWakeRocks = [];
    for (var pwi = 0; pwi < 32; pwi++) {
      pierWakeAnchors.push({ x: 0, z: -999, active: false, radiusScale: 1.0, yaw: 0 });
    }
    scene.add(pierWakesInst);

    // -----------------------------------------------------------------------
    // 3-4-3 & 3-6. 左右の有機的ハイトフィールド川岸地形＆3階層粒度の野面積み護岸（計212個）
    // -----------------------------------------------------------------------
    function buildRiverbankMesh(sideSign) {
      var geo = new THREE.PlaneGeometry(46, 112, 42, 112);
      geo.rotateX(-Math.PI * 0.5);
      geo.translate(sideSign * 28.3, 0, 38);

      var pos = geo.attributes.position;
      var uvs = new Float32Array(pos.count * 2);
      var cols = new Float32Array(pos.count * 3);

      var colWetEdge = new THREE.Color(0x2a3627);
      var colTerraceMoss = new THREE.Color(0xacb898);
      var colStonePath = new THREE.Color(0x908578);
      var colForestSlope = new THREE.Color(0x66825f);

      for (var i = 0; i < pos.count; i++) {
        var lx = pos.getX(i);
        var z = pos.getZ(i);
        var wx = lx + upstreamBendX(z);
        var y = terrainHeightAt(wx, z);
        pos.setX(i, wx);
        pos.setY(i, y);

        uvs[i * 2] = wx / 4.2;
        uvs[i * 2 + 1] = z / 4.2;

        var ax = Math.abs(lx);
        if (y < -0.02 || ax < 6.0) {
          var wetT = smooth01((y + 0.55) / 0.58);
          tmpColor.copy(colWetEdge).lerp(colTerraceMoss, wetT * 0.85);
        } else {
          var hillT = smooth01((ax - 9.8) / 18.0);
          tmpColor.copy(colTerraceMoss).lerp(colForestSlope, hillT);
          var pathDist =
            Math.abs(ax - 7.1) + Math.max(0, -1.5 - z) * 0.8 + Math.max(0, z - 12.2) * 0.16;
          var pathT = smooth01(1 - pathDist / 1.45) * 0.52;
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

    scene.add(buildRiverbankMesh(-1), buildRiverbankMesh(1));

    // 3-4-3. 3階層粒度の自然石積み護岸（大据え石 0.72m×36個、中噛み石 0.42m×96個、水際小ぐり石 0.20m×80個＝計212個）
    var rockGeoLarge = GeoBuilders.createNaturalBoulderGeo(0.72, 2, 1.3);
    var rockGeoMed = GeoBuilders.createNaturalBoulderGeo(0.42, 1, 4.7);
    var rockGeoSmall = GeoBuilders.createNaturalBoulderGeo(0.20, 1, 8.1);

    var embMatLarge = MATS.canalStoneWallMat.clone();
    embMatLarge.color.setHex(0xffffff);
    var embMatMed = MATS.canalStoneWallMat.clone();
    embMatMed.color.setHex(0xffffff);
    var embMatSmall = MATS.wetWaterlineStoneMat.clone();
    embMatSmall.color.setHex(0xffffff);

    var embLargeInst = new THREE.InstancedMesh(rockGeoLarge, embMatLarge, 36);
    var embMedInst = new THREE.InstancedMesh(rockGeoMed, embMatMed, 96);
    var embSmallInst = new THREE.InstancedMesh(rockGeoSmall, embMatSmall, 80);
    embLargeInst.castShadow = true;
    embLargeInst.receiveShadow = true;
    embMedInst.castShadow = true;
    embMedInst.receiveShadow = true;
    embSmallInst.receiveShadow = true;

    // 橋台脇や川岸張り出し部に大据え石36個を粗密配置
    var largeAnchorZBase = [
      -10.2, -5.8, -1.8, 0.4, 3.8, 8.4, 11.8, 15.6, 19.8, 24.4, 28.2, 32.8, 37.6, 41.8, 44.6, 49.5,
      54.2, 59.0
    ];
    for (var eli = 0; eli < 36; eli++) {
      var lSide = eli < 18 ? -1 : 1;
      var slotL = eli % 18;
      var lz = largeAnchorZBase[slotL] + (detRand(eli * 5 + 1) - 0.5) * 1.15;
      var lMeander = bankMeanderOffset(lSide, lz);
      var lLocalX = lSide * (5.52 + lMeander + (detRand(eli * 5 + 2) - 0.5) * 0.22);
      var lxW = lLocalX + upstreamBendX(lz);
      var lyW = -0.46 + (detRand(eli * 5 + 3) - 0.5) * 0.16;

      dummy.position.set(lxW, lyW, lz);
      dummy.rotation.set(
        (detRand(eli * 5 + 4) - 0.5) * 0.28,
        detRand(eli * 5 + 5) * Math.PI * 2,
        (detRand(eli * 5 + 6) - 0.5) * 0.28
      );
      dummy.scale.set(
        0.85 + detRand(eli * 3 + 1) * 0.36,
        0.78 + detRand(eli * 3 + 2) * 0.32,
        0.88 + detRand(eli * 3 + 3) * 0.40
      );
      dummy.updateMatrix();
      embLargeInst.setMatrixAt(eli, dummy.matrix);

      var lTone = 0.46 + detRand(eli + 301) * 0.24;
      tmpColor.setRGB(lTone * 0.98, lTone * 1.0, lTone * 0.92);
      embLargeInst.setColorAt(eli, tmpColor);
    }

    // 大石の間を噛み合わせる中石96個（上段・下段非均等ピッチ）
    for (var emi = 0; emi < 96; emi++) {
      var mSide = emi < 48 ? -1 : 1;
      var mIdx = emi % 48;
      var mUpper = mIdx % 2 === 0;
      var mProg = mIdx / 48;
      var mz =
        -11.5 +
        mProg * 73.0 +
        Math.sin(mIdx * 1.7) * 0.55 +
        (detRand(emi * 4 + 1) - 0.5) * 0.45;
      var mMeander = bankMeanderOffset(mSide, mz);
      var mLocalX =
        mSide *
        ((mUpper ? 5.68 : 5.36) + mMeander + (detRand(emi * 4 + 2) - 0.5) * 0.20);
      var mxW = mLocalX + upstreamBendX(mz);
      var myW = mUpper
        ? -0.22 + (detRand(emi * 4 + 3) - 0.5) * 0.12
        : -0.62 + (detRand(emi * 4 + 3) - 0.5) * 0.10;

      dummy.position.set(mxW, myW, mz);
      dummy.rotation.set(
        (detRand(emi * 6 + 1) - 0.5) * 0.36,
        detRand(emi * 6 + 2) * Math.PI * 2,
        (detRand(emi * 6 + 3) - 0.5) * 0.36
      );
      dummy.scale.set(
        0.78 + detRand(emi * 6 + 4) * 0.52,
        0.72 + detRand(emi * 6 + 5) * 0.44,
        0.82 + detRand(emi * 6 + 6) * 0.56
      );
      dummy.updateMatrix();
      embMedInst.setMatrixAt(emi, dummy.matrix);

      if (mUpper) {
        var dMix = detRand(emi + 401);
        tmpColor.setRGB(0.54 + dMix * 0.22, 0.56 + dMix * 0.20, 0.50 + dMix * 0.18);
      } else {
        // 水面下の濡れ黒光り（明度 0.18〜0.26）
        var wMix = detRand(emi + 501);
        var wLum = 0.18 + wMix * 0.08;
        tmpColor.setRGB(wLum * 0.96, wLum * 1.04, wLum * 1.0);
      }
      embMedInst.setColorAt(emi, tmpColor);
    }

    // 水際の隙間を埋める濡れ黒光り小ぐり石80個
    for (var esi = 0; esi < 80; esi++) {
      var sSide = esi < 40 ? -1 : 1;
      var sIdx = esi % 40;
      var sz = -10.8 + (sIdx / 40) * 68.0 + (detRand(esi * 5 + 1) - 0.5) * 0.95;
      var sMeander = bankMeanderOffset(sSide, sz);
      var sLocalX = sSide * (5.16 + sMeander + (detRand(esi * 5 + 2) - 0.5) * 0.32);
      var sxW = sLocalX + upstreamBendX(sz);
      var syW = -0.71 + (detRand(esi * 5 + 3) - 0.5) * 0.12;

      dummy.position.set(sxW, syW, sz);
      dummy.rotation.set(
        detRand(esi * 5 + 4) * 0.5,
        detRand(esi * 5 + 5) * Math.PI * 2,
        detRand(esi * 3 + 2) * 0.5
      );
      var ss = 0.78 + detRand(esi + 601) * 0.65;
      dummy.scale.set(ss * 1.15, ss * 0.75, ss);
      dummy.updateMatrix();
      embSmallInst.setMatrixAt(esi, dummy.matrix);

      var sLum = 0.62 + detRand(esi + 701) * 0.28; // wetWaterlineStoneMat(#2c342f) 乗算で明度0.18〜0.25へ
      tmpColor.setRGB(sLum, sLum * 1.04, sLum);
      embSmallInst.setColorAt(esi, tmpColor);
    }

    embLargeInst.instanceMatrix.needsUpdate = true;
    embMedInst.instanceMatrix.needsUpdate = true;
    embSmallInst.instanceMatrix.needsUpdate = true;
    if (embLargeInst.instanceColor) embLargeInst.instanceColor.needsUpdate = true;
    if (embMedInst.instanceColor) embMedInst.instanceColor.needsUpdate = true;
    if (embSmallInst.instanceColor) embSmallInst.instanceColor.needsUpdate = true;
    scene.add(embLargeInst, embMedInst, embSmallInst);

    // 水際のアシ・菖蒲群落 InstancedMesh（160株：専用平行脈ブレードマテリアル reedBladeMat）
    var reedClumpGeo = GeoBuilders.createReedClumpGeo();
    var reedMat = MATS.reedBladeMat.clone();
    reedMat.color.setHex(0xffffff);
    var watersideReedsInst = new THREE.InstancedMesh(reedClumpGeo, reedMat, 160);
    watersideReedsInst.castShadow = true;
    watersideReedsInst.receiveShadow = true;

    var reedPatches = [
      { side: 1, z: -1.4 },
      { side: -1, z: -1.2 },
      { side: 1, z: 3.4 },
      { side: -1, z: 7.2 },
      { side: 1, z: 12.8 },
      { side: -1, z: 15.6 },
      { side: 1, z: 20.4 },
      { side: -1, z: 23.8 },
      { side: 1, z: 30.5 },
      { side: -1, z: 35.5 }
    ];

    for (var rdi = 0; rdi < 160; rdi++) {
      var patch = reedPatches[rdi % reedPatches.length];
      var rz = patch.z + (detRand(rdi * 4 + 1) - 0.5) * 3.6;
      var rMeander = bankMeanderOffset(patch.side, rz);
      var rLocalX = patch.side * (5.08 + rMeander + detRand(rdi * 4 + 2) * 0.88);
      var rx = rLocalX + upstreamBendX(rz);
      var ry = Math.max(-0.78, terrainHeightAt(rx, rz) - 0.04);
      var rScale = 0.74 + detRand(rdi * 4 + 3) * 0.66;

      dummy.position.set(rx, ry, rz);
      dummy.rotation.set(0, detRand(rdi * 4 + 4) * Math.PI * 2, (detRand(rdi + 9) - 0.5) * 0.14);
      dummy.scale.set(rScale, rScale * (0.85 + detRand(rdi + 21) * 0.45), rScale);
      dummy.updateMatrix();
      watersideReedsInst.setMatrixAt(rdi, dummy.matrix);

      var gTint = detRand(rdi + 501);
      tmpColor.setRGB(0.24 + gTint * 0.20, 0.44 + gTint * 0.24, 0.18 + gTint * 0.12);
      watersideReedsInst.setColorAt(rdi, tmpColor);
    }
    watersideReedsInst.instanceMatrix.needsUpdate = true;
    if (watersideReedsInst.instanceColor) watersideReedsInst.instanceColor.needsUpdate = true;
    scene.add(watersideReedsInst);

    // -----------------------------------------------------------------------
    // 3-6-1. 実カメラ画角（(0, 5.1, -6.4) → (0, 0.65, 5.4)）の左右下隅に確実に映る前景レイヤー
    // 中央のあみだ盤面操作エリア（|x| <= 3.3m）と視線・レイキャストは1ミリも遮らない
    // -----------------------------------------------------------------------
    var foregroundGroup = new THREE.Group();
    scene.add(foregroundGroup);

    // 【画面左下隅（+X左岸水際：x = +3.65〜+4.55m, z = -1.15〜+0.2m）】自然石段・苔岩3個＋アシ穂群＋竹竿吊り小丸提灯
    var fgLeftRocks = [
      { x: 3.92, y: -0.44, z: -1.05, sx: 1.08, sy: 0.72, sz: 0.92, rot: 0.4 },
      { x: 4.48, y: -0.18, z: -0.78, sx: 1.25, sy: 0.88, sz: 1.08, rot: 1.5 },
      { x: 3.74, y: -0.58, z: -0.32, sx: 0.82, sy: 0.62, sz: 0.78, rot: 2.3 }
    ];
    for (var flr = 0; flr < fgLeftRocks.length; flr++) {
      var lrSpec = fgLeftRocks[flr];
      var lrMesh = new THREE.Mesh(
        flr % 2 === 0 ? rockGeoLarge : rockGeoMed,
        MATS.canalStoneWallMat
      );
      lrMesh.position.set(lrSpec.x, lrSpec.y, lrSpec.z);
      lrMesh.scale.set(lrSpec.sx, lrSpec.sy, lrSpec.sz);
      lrMesh.rotation.y = lrSpec.rot;
      lrMesh.castShadow = true;
      lrMesh.receiveShadow = true;
      foregroundGroup.add(lrMesh);
    }
    staticWakeRocks.push({ x: 3.72, z: -0.22, scale: 0.72, yaw: 0 });

    // 左下前景のアシ穂クラスタ
    for (var flReed = 0; flReed < 5; flReed++) {
      var fgReedM = new THREE.Mesh(reedClumpGeo, MATS.reedBladeMat);
      fgReedM.position.set(3.85 + flReed * 0.16, -0.52 + (flReed % 2) * 0.12, -0.95 + flReed * 0.24);
      fgReedM.scale.setScalar(1.08 + (flReed % 3) * 0.16);
      fgReedM.rotation.y = flReed * 1.1;
      fgReedM.castShadow = true;
      foregroundGroup.add(fgReedM);
    }

    // 竹竿に吊るした前景小丸提灯1基（x ≈ +3.65m, y ≈ +1.08m, z = -0.68m で左下隅を暖かくフレーミング）
    var bambooPoleCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(4.52, -0.15, -0.82),
      new THREE.Vector3(4.12, 0.68, -0.74),
      new THREE.Vector3(3.66, 1.32, -0.66)
    ]);
    var bambooPole = new THREE.Mesh(
      GeoBuilders.createTaperedCurveTubeGeo(bambooPoleCurve, 12, 8, 0.036, 0.018, false),
      MATS.architecturalHinokiMat
    );
    bambooPole.castShadow = true;
    foregroundGroup.add(bambooPole);

    var fgLanternHolder = new THREE.Group();
    fgLanternHolder.position.set(3.67, 0.96, -0.66);
    var fgChochinPts = [];
    for (var fci = 0; fci <= 14; fci++) {
      var fct = fci / 14;
      fgChochinPts.push(new THREE.Vector2(0.04 + Math.sin(fct * Math.PI) * 0.125, fct * 0.30));
    }
    var fgChochinBody = new THREE.Mesh(
      new THREE.LatheGeometry(fgChochinPts, 18),
      MATS.washiLanternLitMat
    );
    var fgCapB = new THREE.Mesh(
      new THREE.CylinderGeometry(0.065, 0.058, 0.035, 14),
      MATS.blackLacquerPlateMat
    );
    var fgCapT = fgCapB.clone();
    fgCapT.position.y = 0.30;
    var fgCord = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.008, 0.10, 6),
      MATS.brassGoldMetalMat
    );
    fgCord.position.y = 0.35;
    fgLanternHolder.add(fgChochinBody, fgCapB, fgCapT, fgCord);
    foregroundGroup.add(fgLanternHolder);

    // 【画面右下隅（-X右岸水際：x = -3.68〜-4.55m, z = -0.95〜+0.25m）】水際石組＋係留木杭2本ともやい綱
    var fgRightRocks = [
      { x: -3.96, y: -0.46, z: -0.94, sx: 1.12, sy: 0.74, sz: 0.94, rot: 0.9 },
      { x: -4.52, y: -0.20, z: -0.66, sx: 1.22, sy: 0.85, sz: 1.04, rot: 2.1 },
      { x: -3.76, y: -0.60, z: -0.18, sx: 0.78, sy: 0.58, sz: 0.76, rot: 0.3 }
    ];
    for (var frr = 0; frr < fgRightRocks.length; frr++) {
      var rrSpec = fgRightRocks[frr];
      var rrMesh = new THREE.Mesh(
        frr % 2 === 0 ? rockGeoLarge : rockGeoMed,
        MATS.canalStoneWallMat
      );
      rrMesh.position.set(rrSpec.x, rrSpec.y, rrSpec.z);
      rrMesh.scale.set(rrSpec.sx, rrSpec.sy, rrSpec.sz);
      rrMesh.rotation.y = rrSpec.rot;
      rrMesh.castShadow = true;
      rrMesh.receiveShadow = true;
      foregroundGroup.add(rrMesh);
    }
    staticWakeRocks.push({ x: -3.74, z: -0.08, scale: 0.72, yaw: 0 });

    // 係留木杭（2本）と垂れ下がる麻のもやい綱
    var mooringPosts = [
      { x: -3.74, y: 0.16, z: -0.72, h: 1.22, tiltZ: -0.08 },
      { x: -4.28, y: 0.12, z: 0.12, h: 1.08, tiltZ: -0.05 }
    ];
    for (var mpi = 0; mpi < mooringPosts.length; mpi++) {
      var mp = mooringPosts[mpi];
      var postMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.072, 0.092, mp.h, 10),
        MATS.boardDeckWalnutMat
      );
      postMesh.position.set(mp.x, mp.y, mp.z);
      postMesh.rotation.z = mp.tiltZ;
      postMesh.castShadow = true;
      postMesh.receiveShadow = true;
      foregroundGroup.add(postMesh);

      // 木杭上部に3重に巻かれた麻綱コイル
      for (var rc = 0; rc < 3; rc++) {
        var coil = new THREE.Mesh(
          new THREE.TorusGeometry(0.082, 0.018, 8, 16),
          MATS.architecturalHinokiMat
        );
        coil.rotation.x = Math.PI * 0.5;
        coil.position.set(mp.x - mp.tiltZ * 0.35, mp.y + mp.h * 0.32 + rc * 0.032, mp.z);
        foregroundGroup.add(coil);
      }
    }
    var mooringRopeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-3.72, 0.56, -0.72),
      new THREE.Vector3(-3.98, 0.24, -0.30),
      new THREE.Vector3(-4.26, 0.48, 0.12),
      new THREE.Vector3(-3.92, -0.18, 0.38),
      new THREE.Vector3(-3.66, -0.68, 0.55)
    ]);
    var mooringRope = new THREE.Mesh(
      new THREE.TubeGeometry(mooringRopeCurve, 24, 0.020, 8, false),
      MATS.architecturalHinokiMat
    );
    mooringRope.castShadow = true;
    foregroundGroup.add(mooringRope);

    // -----------------------------------------------------------------------
    // 3-3. 4樹種の骨格・シルエット・枝透けの完全差別化（柳8本・モミジ8本・ケヤキ14本・杉32本＝計62本）
    // -----------------------------------------------------------------------
    var treeGroundAoMat = MATS.contactAoShadowMat.clone();
    var treeGroundAoInst = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(2.8, 2.8),
      treeGroundAoMat,
      62
    );
    var aoTreeCounter = 0;

    function registerTreeAO(tx, ty, tz, radScale) {
      if (aoTreeCounter >= 62) return;
      dummy.position.set(tx, ty + 0.022, tz);
      dummy.rotation.set(-Math.PI * 0.5, 0, 0);
      dummy.scale.set(radScale, radScale, 1);
      dummy.updateMatrix();
      treeGroundAoInst.setMatrixAt(aoTreeCounter++, dummy.matrix);
    }

    // 【1】水辺のしだれ柳（8本、3バリアント、交差曲面柳簾カード 8×30 = 240房、1本目は左上隅前景 x=+5.1, z=0.4）
    var willowSpecs = [
      { lx: 5.25, z: 0.4, lean: -1, s: 1.06, variant: 0, isFgCorner: true },
      { lx: 7.4, z: 4.2, lean: -1, s: 1.02, variant: 1, isFgCorner: false },
      { lx: 8.5, z: 16.2, lean: -1, s: 1.12, variant: 2, isFgCorner: false },
      { lx: 7.7, z: 23.2, lean: -1, s: 0.98, variant: 0, isFgCorner: false },
      { lx: 8.2, z: 29.5, lean: -1, s: 1.08, variant: 1, isFgCorner: false },
      { lx: -8.0, z: 15.6, lean: 1, s: 1.08, variant: 2, isFgCorner: false },
      { lx: -7.5, z: 21.8, lean: 1, s: 0.96, variant: 0, isFgCorner: false },
      { lx: -8.3, z: 27.6, lean: 1, s: 1.12, variant: 1, isFgCorner: false }
    ];

    var willowCurtainCardGeo = GeoBuilders.createWillowCurtainCardGeo();
    var willowCurtainInstMat = MATS.willowCurtainMat.clone();
    var willowCurtainInst = new THREE.InstancedMesh(
      willowCurtainCardGeo,
      willowCurtainInstMat,
      240
    );
    willowCurtainInst.castShadow = true;
    willowCurtainInst.receiveShadow = true;
    var willowCurtainAnchors = [];

    for (var wi = 0; wi < willowSpecs.length; wi++) {
      var ws = willowSpecs[wi];
      var wxTree = ws.lx + upstreamBendX(ws.z);
      var wyBase = terrainHeightAt(wxTree, ws.z);
      var vOff = (ws.variant - 1) * 0.22;

      var wGrp = new THREE.Group();
      wGrp.position.set(wxTree, wyBase - 0.08, ws.z);

      var leanReach = ws.isFgCorner ? 1.15 : 1.05 + ws.variant * 0.14;
      var trunkH = (ws.isFgCorner ? 3.55 : 2.95 + (ws.variant % 2) * 0.28) * ws.s;
      var wTrunkCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(ws.lean * 0.34 * ws.s, trunkH * 0.38, vOff * 0.4),
        new THREE.Vector3(ws.lean * 0.82 * leanReach * ws.s, trunkH * 0.78, -vOff * 0.3),
        new THREE.Vector3(ws.lean * 1.08 * leanReach * ws.s, trunkH, vOff * 0.5)
      ]);
      var wTrunkMesh = new THREE.Mesh(
        GeoBuilders.createTaperedCurveTubeGeo(wTrunkCurve, 20, 10, 0.25 * ws.s, 0.08 * ws.s, true),
        MATS.keyakiBarkMat
      );
      wTrunkMesh.castShadow = true;
      wTrunkMesh.receiveShadow = true;
      wGrp.add(wTrunkMesh);

      // 上方へ弓なりに伸びて先端が垂れる主枝6本（14×7分割）＋1枝あたり5房＝30房の柳簾カード配置
      for (var wb = 0; wb < 6; wb++) {
        var bAz = (wb / 6) * Math.PI * 2 + ws.variant * 0.65;
        // 前景左上柳はカメラ画角左上隅（x=+3.85〜+4.8m, y=2.6〜4.6m）へ枝先が覗きつつ盤面(|x|<=3.3)には絶対入らないよう制御
        var bRad = (ws.isFgCorner ? 0.82 : 1.15 + (wb % 2) * 0.32) * ws.s;
        var startPt = wTrunkCurve.getPoint(0.76 + (wb % 3) * 0.09);
        var midPt = new THREE.Vector3(
          startPt.x + Math.cos(bAz) * bRad * 0.58 + ws.lean * 0.24 * ws.s,
          startPt.y + (0.32 + (wb % 2) * 0.16) * ws.s,
          startPt.z + Math.sin(bAz) * bRad * 0.58
        );
        var tipPt = new THREE.Vector3(
          startPt.x + Math.cos(bAz) * bRad + ws.lean * 0.32 * ws.s,
          startPt.y + (0.05 + (wb % 3) * 0.10) * ws.s,
          startPt.z + Math.sin(bAz) * bRad
        );
        if (ws.isFgCorner) {
          midPt.x = Math.max(3.92 - wxTree, midPt.x);
          tipPt.x = Math.max(3.86 - wxTree, tipPt.x);
          midPt.y += 0.55;
          tipPt.y += 0.62;
        }

        var bCurve = new THREE.CatmullRomCurve3([startPt, midPt, tipPt]);
        var brMesh = new THREE.Mesh(
          GeoBuilders.createTaperedCurveTubeGeo(bCurve, 14, 7, 0.076 * ws.s, 0.022 * ws.s, false),
          MATS.keyakiBarkMat
        );
        brMesh.castShadow = true;
        wGrp.add(brMesh);

        for (var cf = 0; cf < 5; cf++) {
          var ctFrac = 0.08 + (cf / 4) * 0.88;
          var attachLocal = bCurve.getPoint(ctFrac);
          var worldX = wxTree + attachLocal.x;
          var worldY = wyBase - 0.08 + attachLocal.y;
          var worldZ = ws.z + attachLocal.z;
          if (ws.isFgCorner && worldX < 3.85) {
            worldX = 3.85 + cf * 0.12;
          }

          // 水面近く（y = -0.20〜+0.50m）まで垂れる長さ（前景左上柳は上隅のみ優しく覗く長さ 0.72〜0.88）
          var lenScale = ws.isFgCorner
            ? 0.68 + (cf % 3) * 0.09
            : clampVal((worldY - (-0.18 + (cf % 3) * 0.22)) / 2.8, 0.82, 1.18);

          var cIdx = wi * 30 + wb * 5 + cf;
          var yawC = bAz + cf * 0.7;
          willowCurtainAnchors.push({
            x: worldX,
            y: worldY,
            z: worldZ,
            yaw: yawC,
            sx: (0.88 + (cf % 2) * 0.22) * ws.s,
            sy: lenScale,
            phase: cIdx * 0.63
          });

          // 爽やかな銀萌黄（#588248 〜 #82a860）
          var wHue = detRand(cIdx + 701);
          tmpColor.setRGB(
            0.35 + wHue * 0.16,
            0.51 + wHue * 0.15,
            0.28 + wHue * 0.10
          );
          willowCurtainInst.setColorAt(cIdx, tmpColor);
        }
      }

      scene.add(wGrp);
      registerTreeAO(wxTree, wyBase, ws.z, ws.s * 1.12);
    }
    if (willowCurtainInst.instanceColor) willowCurtainInst.instanceColor.needsUpdate = true;
    scene.add(willowCurtainInst);

    // 【2】川辺の棚枝モミジ（8本、2バリアント、水際〜中景テラス |lx| = 6.4〜11.5m、段違い水平棚枝5層×8＝40パッド）
    var mapleSpecs = [
      { lx: 6.75, z: 1.6, lean: -1, s: 0.96, variant: 0, hueType: 0 },
      { lx: -6.85, z: 2.2, lean: 1, s: 1.02, variant: 1, hueType: 1 },
      { lx: 8.95, z: 6.4, lean: -1, s: 1.06, variant: 1, hueType: 2 },
      { lx: -9.1, z: 5.8, lean: 1, s: 0.98, variant: 0, hueType: 0 },
      { lx: 7.25, z: 14.2, lean: -1, s: 1.04, variant: 0, hueType: 1 },
      { lx: -7.35, z: 14.0, lean: 1, s: 1.0, variant: 1, hueType: 2 },
      { lx: 9.8, z: 20.6, lean: -1, s: 1.10, variant: 1, hueType: 0 },
      { lx: -9.4, z: 22.4, lean: 1, s: 1.05, variant: 0, hueType: 1 }
    ];

    var maplePadGeoA = GeoBuilders.createMapleShelfPadGeo(0.2);
    var maplePadGeoB = GeoBuilders.createMapleShelfPadGeo(1.9);
    var mapleInstA = new THREE.InstancedMesh(maplePadGeoA, MATS.mapleFoliageMat.clone(), 20);
    var mapleInstB = new THREE.InstancedMesh(maplePadGeoB, MATS.mapleFoliageMat.clone(), 20);
    mapleInstA.castShadow = true;
    mapleInstA.receiveShadow = true;
    mapleInstB.castShadow = true;
    mapleInstB.receiveShadow = true;
    var mCountA = 0;
    var mCountB = 0;

    // 深紅 (#a82c1d)・朱橙 (#d65a24)・山吹紅葉 (#cf8c28)
    var maplePalette = [0xa82c1d, 0xd65a24, 0xcf8c28];

    for (var mi = 0; mi < mapleSpecs.length; mi++) {
      var ms = mapleSpecs[mi];
      var mxTree = ms.lx + upstreamBendX(ms.z);
      var myBase = terrainHeightAt(mxTree, ms.z);
      var mGrp = new THREE.Group();
      mGrp.position.set(mxTree, myBase - 0.06, ms.z);

      var mSway = ms.variant === 0 ? 0.28 : -0.24;
      var mTrunkCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(ms.lean * 0.35 * ms.s, 1.05 * ms.s, mSway),
        new THREE.Vector3(ms.lean * 0.18 * ms.s, 2.15 * ms.s, -mSway * 0.7),
        new THREE.Vector3(ms.lean * 0.56 * ms.s, 3.12 * ms.s, mSway * 0.5)
      ]);
      var mTrunk = new THREE.Mesh(
        GeoBuilders.createTaperedCurveTubeGeo(mTrunkCurve, 18, 9, 0.18 * ms.s, 0.04 * ms.s, true),
        MATS.keyakiBarkMat
      );
      mTrunk.castShadow = true;
      mGrp.add(mTrunk);

      // 高さ y = 1.5m, 2.05m, 2.55m, 3.05m, 3.45m に段違いで水平に張り出す5本の棚枝（段間 0.40〜0.55m の明確な空間抜け）
      var shelfHeights = [1.48, 2.02, 2.54, 3.04, 3.46];
      var shelfSpreads = [1.05, 1.18, 1.12, 0.96, 0.78];
      var baseMapleCol = new THREE.Color(maplePalette[ms.hueType]);

      for (var sh = 0; sh < 5; sh++) {
        var bAng =
          (ms.lean > 0 ? 0 : Math.PI) +
          (sh - 2) * 0.92 +
          ms.variant * 0.55;
        var attachT = 0.42 + sh * 0.135;
        var attachP = mTrunkCurve.getPoint(Math.min(0.98, attachT));
        var reachR = (0.78 + (sh < 3 ? 0.38 : 0.14)) * ms.s;
        var padLocalX = attachP.x + Math.cos(bAng) * reachR;
        var padLocalY = shelfHeights[sh] * ms.s;
        var padLocalZ = attachP.z + Math.sin(bAng) * reachR;

        var shelfBough = new THREE.CatmullRomCurve3([
          attachP,
          new THREE.Vector3(
            (attachP.x + padLocalX) * 0.5,
            padLocalY - 0.08 * ms.s,
            (attachP.z + padLocalZ) * 0.5
          ),
          new THREE.Vector3(padLocalX, padLocalY - 0.02 * ms.s, padLocalZ)
        ]);
        var sBranchMesh = new THREE.Mesh(
          GeoBuilders.createTaperedCurveTubeGeo(shelfBough, 10, 6, 0.058 * ms.s, 0.018 * ms.s, false),
          MATS.keyakiBarkMat
        );
        sBranchMesh.castShadow = true;
        mGrp.add(sBranchMesh);

        dummy.position.set(mxTree + padLocalX, myBase - 0.06 + padLocalY, ms.z + padLocalZ);
        dummy.rotation.set(
          (detRand(mi * 7 + sh) - 0.5) * 0.08,
          bAng + sh * 0.6,
          (detRand(mi * 11 + sh) - 0.5) * 0.08
        );
        var padScale = shelfSpreads[sh] * ms.s;
        dummy.scale.set(padScale, ms.s, padScale * 0.92);
        dummy.updateMatrix();

        var tierBright = 0.86 + (sh / 4) * 0.24;
        tmpColor.copy(baseMapleCol).multiplyScalar(tierBright);

        if ((mi + sh) % 2 === 0 && mCountA < 20) {
          mapleInstA.setMatrixAt(mCountA, dummy.matrix);
          mapleInstA.setColorAt(mCountA, tmpColor);
          mCountA++;
        } else {
          mapleInstB.setMatrixAt(mCountB, dummy.matrix);
          mapleInstB.setColorAt(mCountB, tmpColor);
          mCountB++;
        }
      }

      scene.add(mGrp);
      registerTreeAO(mxTree, myBase, ms.z, ms.s * 0.96);
    }
    mapleInstA.instanceMatrix.needsUpdate = true;
    mapleInstB.instanceMatrix.needsUpdate = true;
    if (mapleInstA.instanceColor) mapleInstA.instanceColor.needsUpdate = true;
    if (mapleInstB.instanceColor) mapleInstB.instanceColor.needsUpdate = true;
    scene.add(mapleInstA, mapleInstB);

    // 【3】庭園の大ケヤキ（14本、3バリアント、中景 |lx|=10.5〜21.0m、5条根張り＋箒立ち骨格＋枝先葉房148個）
    var keyakiTrunkVariants = [];
    var keyakiTipAnchorsByVariant = [];

    for (var kv = 0; kv < 3; kv++) {
      var ktParts = [];
      var tips = [];
      var forkY = 1.85 + kv * 0.20;
      var mainTrunkC = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3((kv - 1) * 0.06, forkY * 0.55, 0.04),
        new THREE.Vector3((kv - 1) * 0.09, forkY, 0)
      ]);
      ktParts.push(
        GeoBuilders.createTaperedCurveTubeGeo(mainTrunkC, 12, 10, 0.36, 0.22, true)
      );

      var primaryCount = 4 + (kv % 2); // 4〜5本の太枝
      var forkTop = mainTrunkC.getPoint(0.95);
      for (var pb = 0; pb < primaryCount; pb++) {
        var pAz = (pb / primaryCount) * Math.PI * 2 + kv * 0.7;
        var pSpread = 1.05 + (pb % 2) * 0.26;
        var pTop = new THREE.Vector3(
          forkTop.x + Math.cos(pAz) * pSpread,
          forkY + 1.15 + (pb % 2) * 0.25,
          forkTop.z + Math.sin(pAz) * pSpread
        );
        var pCurve = new THREE.CatmullRomCurve3([
          forkTop,
          new THREE.Vector3(
            forkTop.x + Math.cos(pAz) * pSpread * 0.45,
            forkY + 0.55,
            forkTop.z + Math.sin(pAz) * pSpread * 0.45
          ),
          pTop
        ]);
        ktParts.push(
          GeoBuilders.createTaperedCurveTubeGeo(pCurve, 8, 7, 0.135, 0.072, false)
        );

        // 各太枝の先で2本の二次枝へ箒状に分岐（計8〜10本）
        for (var sb = -1; sb <= 1; sb += 2) {
          var sAz = pAz + sb * 0.42;
          var sSpread = pSpread + 0.75 + (sb > 0 ? 0.18 : 0.05);
          var sTopY = 3.45 + ((pb + (sb > 0 ? 1 : 0)) % 3) * 0.42 + kv * 0.15;
          var sTip = new THREE.Vector3(
            Math.cos(sAz) * sSpread,
            sTopY,
            Math.sin(sAz) * sSpread
          );
          var sCurve = new THREE.CatmullRomCurve3([
            pTop,
            pTop.clone().lerp(sTip, 0.55).add(new THREE.Vector3(0, 0.22, 0)),
            sTip
          ]);
          ktParts.push(
            GeoBuilders.createTaperedCurveTubeGeo(sCurve, 7, 6, 0.068, 0.026, false)
          );
          tips.push(sTip);
        }
      }
      // 中央頂冠の枝先アンカー追加（1本あたり10〜11クラスタ用）
      tips.push(new THREE.Vector3(0.18, 4.55 + kv * 0.16, -0.15));
      tips.push(new THREE.Vector3(-0.22, 4.35 + kv * 0.14, 0.24));

      keyakiTrunkVariants.push(GeoBuilders.mergeGeometries(ktParts));
      keyakiTipAnchorsByVariant.push(tips);
    }

    var keyakiClusterGeo = GeoBuilders.createKeyakiFoliageClusterGeo(0.5);
    var keyakiClusterMat = MATS.keyakiFoliageMat.clone();
    var keyakiCrownsInst = new THREE.InstancedMesh(keyakiClusterGeo, keyakiClusterMat, 148);
    keyakiCrownsInst.castShadow = true;
    keyakiCrownsInst.receiveShadow = true;

    var keyakiTrunksByVar = [[], [], []];
    var kcCursor = 0;

    for (var kti = 0; kti < 14; kti++) {
      var kSide = kti % 2 === 0 ? -1 : 1;
      var kRow = (kti / 2) | 0;
      var kLocalX = kSide * (10.8 + detRand(kti * 9 + 1) * 9.8);
      var kz = -2.5 + kRow * 6.4 + (detRand(kti * 9 + 2) - 0.5) * 2.4;
      var kx = kLocalX + upstreamBendX(kz);
      var ky = terrainHeightAt(kx, kz);
      var kScale = 0.92 + detRand(kti * 9 + 3) * 0.36;
      var kYaw = detRand(kti * 9 + 4) * Math.PI * 2;
      var kVar = kti % 3;

      dummy.position.set(kx, ky - 0.08, kz);
      dummy.rotation.set(0, kYaw, 0);
      dummy.scale.setScalar(kScale);
      dummy.updateMatrix();
      keyakiTrunksByVar[kVar].push(dummy.matrix.clone());

      registerTreeAO(kx, ky, kz, kScale * 1.32);

      var tipList = keyakiTipAnchorsByVariant[kVar];
      var targetClusters = kti < 8 ? 11 : 10; // 8×11 + 6×10 = 148 インスタンス厳密一致
      var cosKY = Math.cos(kYaw);
      var sinKY = Math.sin(kYaw);

      for (var ci = 0; ci < targetClusters && kcCursor < 148; ci++) {
        var tp = tipList[ci % tipList.length];
        var rxK = (tp.x * cosKY - tp.z * sinKY) * kScale;
        var rzK = (tp.x * sinKY + tp.z * cosKY) * kScale;
        var wyK = ky - 0.08 + tp.y * kScale;

        dummy.position.set(kx + rxK, wyK, kz + rzK);
        dummy.rotation.set(
          (detRand(kcCursor + 11) - 0.5) * 0.22,
          kYaw + ci * 0.85,
          (detRand(kcCursor + 23) - 0.5) * 0.22
        );
        var csK = kScale * (0.88 + detRand(kcCursor + 37) * 0.28);
        dummy.scale.set(csK, csK * 0.84, csK);
        dummy.updateMatrix();
        keyakiCrownsInst.setMatrixAt(kcCursor, dummy.matrix);

        // 樹冠下部の深い木陰色 (#0e2414) から天頂の陽だまり色 (#528238) までの強い立体明暗
        var hRatio = smooth01((tp.y - 3.1) / 1.65);
        var vJit = (detRand(kcCursor + 901) - 0.5) * 0.06;
        tmpColor.setRGB(
          clampVal(lerp(0.08, 0.34, hRatio) + vJit, 0.05, 0.45),
          clampVal(lerp(0.18, 0.53, hRatio) + vJit, 0.12, 0.62),
          clampVal(lerp(0.10, 0.23, hRatio) + vJit * 0.5, 0.07, 0.32)
        );
        keyakiCrownsInst.setColorAt(kcCursor, tmpColor);
        kcCursor++;
      }
    }
    keyakiCrownsInst.instanceMatrix.needsUpdate = true;
    if (keyakiCrownsInst.instanceColor) keyakiCrownsInst.instanceColor.needsUpdate = true;
    scene.add(keyakiCrownsInst);

    for (var kv2 = 0; kv2 < 3; kv2++) {
      var matsListK = keyakiTrunksByVar[kv2];
      if (matsListK.length > 0) {
        var ktInst = new THREE.InstancedMesh(
          keyakiTrunkVariants[kv2],
          MATS.keyakiBarkMat.clone(),
          matsListK.length
        );
        ktInst.castShadow = true;
        ktInst.receiveShadow = true;
        for (var kmi = 0; kmi < matsListK.length; kmi++) {
          ktInst.setMatrixAt(kmi, matsListK[kmi]);
          var bTint = 0.86 + detRand(kv2 * 20 + kmi) * 0.26;
          tmpColor.setRGB(bTint, bTint * 0.98, bTint * 0.95);
          ktInst.setColorAt(kmi, tmpColor);
        }
        ktInst.instanceMatrix.needsUpdate = true;
        if (ktInst.instanceColor) ktInst.instanceColor.needsUpdate = true;
        scene.add(ktInst);
      }
    }

    // 【4】里山裾の杉・檜（32本：中景16本＋遠景山裾16本、3バリアント、先細り赤褐曲幹＋反り垂れ針葉枝棚、ConeGeometryゼロ）
    var cedarTrunkVariants = [];
    var cedarCrownVariants = [];
    for (var cv = 0; cv < 3; cv++) {
      var cTopH = 5.22 + cv * 0.32;
      var cLeanX = (cv - 1) * 0.14;
      var cCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(cLeanX * 0.4, cTopH * 0.35, 0.05),
        new THREE.Vector3(cLeanX * 0.85, cTopH * 0.72, -0.04),
        new THREE.Vector3(cLeanX, cTopH, 0.02)
      ]);
      cedarTrunkVariants.push(
        GeoBuilders.createTaperedCurveTubeGeo(cCurve, 16, 9, 0.26, 0.025, true)
      );
      cedarCrownVariants.push(GeoBuilders.createCedarCrownGeo(cv));
    }

    var cedarMatsByVar = [[], [], []];
    var cedarScalesByVar = [[], [], []];

    for (var cni = 0; cni < 32; cni++) {
      var isMidCedar = cni < 16;
      var cnSide = cni % 2 === 0 ? -1 : 1;
      var cnLocalX = isMidCedar
        ? cnSide * (11.2 + detRand(cni * 6 + 1) * 6.4)
        : cnSide * (9.4 + detRand(cni * 6 + 1) * 5.2);
      var cnz = isMidCedar
        ? 9.0 + (cni / 16) * 28.0 + (detRand(cni * 6 + 2) - 0.5) * 2.8
        : 35.0 + ((cni - 16) / 16) * 28.0 + (detRand(cni * 6 + 2) - 0.5) * 3.4;
      var cnx = cnLocalX + upstreamBendX(cnz);
      var cny = terrainHeightAt(cnx, cnz);
      var cns = (0.76 + detRand(cni * 6 + 3) * 0.34) * clampVal(1.08 - Math.max(0, cny - 1.2) * 0.11, 0.56, 1.0);
      var cnVar = cni % 3;

      dummy.position.set(cnx, cny - 0.08, cnz);
      dummy.rotation.set(
        (detRand(cni * 5 + 1) - 0.5) * 0.05,
        detRand(cni * 5 + 2) * Math.PI * 2,
        (detRand(cni * 5 + 3) - 0.5) * 0.05
      );
      dummy.scale.set(cns, cns * (0.94 + detRand(cni + 44) * 0.24), cns);
      dummy.updateMatrix();
      cedarMatsByVar[cnVar].push(dummy.matrix.clone());
      cedarScalesByVar[cnVar].push(cni);

      registerTreeAO(cnx, cny, cnz, cns * 1.05);
    }

    for (var cv2 = 0; cv2 < 3; cv2++) {
      var cList = cedarMatsByVar[cv2];
      if (cList.length > 0) {
        var ctInst = new THREE.InstancedMesh(
          cedarTrunkVariants[cv2],
          MATS.cedarBarkMat.clone(),
          cList.length
        );
        var ccInst = new THREE.InstancedMesh(
          cedarCrownVariants[cv2],
          MATS.coniferNeedleMat.clone(),
          cList.length
        );
        ctInst.castShadow = true;
        ccInst.castShadow = true;
        ccInst.receiveShadow = true;

        for (var cmi = 0; cmi < cList.length; cmi++) {
          var origIdx = cedarScalesByVar[cv2][cmi];
          ctInst.setMatrixAt(cmi, cList[cmi]);
          ccInst.setMatrixAt(cmi, cList[cmi]);

          var tb = 0.85 + detRand(origIdx + 1201) * 0.28;
          tmpColor.setRGB(tb, tb * 0.96, tb * 0.94);
          ctInst.setColorAt(cmi, tmpColor);

          // 黒みを帯びた深杉色（暗部 #091a12 〜 明部 #234532）
          var cnTone = detRand(origIdx + 1001);
          tmpColor.setRGB(
            0.09 + cnTone * 0.06,
            0.22 + cnTone * 0.09,
            0.15 + cnTone * 0.07
          );
          ccInst.setColorAt(cmi, tmpColor);
        }
        ctInst.instanceMatrix.needsUpdate = true;
        ccInst.instanceMatrix.needsUpdate = true;
        if (ctInst.instanceColor) ctInst.instanceColor.needsUpdate = true;
        if (ccInst.instanceColor) ccInst.instanceColor.needsUpdate = true;
        scene.add(ctInst, ccInst);
      }
    }

    // 未使用スロットがあれば画面外へ安全退避
    while (aoTreeCounter < 62) {
      dummy.position.set(0, -99, 0);
      dummy.scale.setScalar(0.001);
      dummy.updateMatrix();
      treeGroundAoInst.setMatrixAt(aoTreeCounter++, dummy.matrix);
    }
    treeGroundAoInst.instanceMatrix.needsUpdate = true;
    scene.add(treeGroundAoInst);

    // 岸辺・木陰の低木68株（アルファ切り抜き小葉クラスタ keyakiFoliageMat 使用）
    var shrubGeo = GeoBuilders.createShrubClusterGeo();
    var shrubMat = MATS.keyakiFoliageMat.clone();
    var understoryShrubsInst = new THREE.InstancedMesh(shrubGeo, shrubMat, 68);
    understoryShrubsInst.castShadow = true;
    understoryShrubsInst.receiveShadow = true;

    for (var sbi = 0; sbi < 68; sbi++) {
      var sbSide = sbi % 2 === 0 ? -1 : 1;
      var sbLocalX = sbSide * (6.45 + detRand(sbi * 5 + 1) * 11.5);
      var sbz = -3.5 + (sbi / 68) * 48.0 + (detRand(sbi * 5 + 2) - 0.5) * 1.8;
      if (Math.abs(Math.abs(sbLocalX) - 7.4) < 2.3 && sbz > 6.4 && sbz < 12.8) {
        sbLocalX = sbSide * (10.2 + detRand(sbi + 77) * 2.2);
      }
      var sbx = sbLocalX + upstreamBendX(sbz);
      var sby = terrainHeightAt(sbx, sbz);
      var sbs = 0.72 + detRand(sbi * 5 + 3) * 0.62;

      dummy.position.set(sbx, sby - 0.04, sbz);
      dummy.rotation.set(0, detRand(sbi * 5 + 4) * Math.PI * 2, 0);
      dummy.scale.set(sbs, sbs * (0.8 + detRand(sbi + 15) * 0.35), sbs);
      dummy.updateMatrix();
      understoryShrubsInst.setMatrixAt(sbi, dummy.matrix);

      var sbHue = detRand(sbi + 1101);
      tmpColor.setRGB(0.14 + sbHue * 0.14, 0.31 + sbHue * 0.17, 0.13 + sbHue * 0.09);
      understoryShrubsInst.setColorAt(sbi, tmpColor);
    }
    understoryShrubsInst.instanceMatrix.needsUpdate = true;
    if (understoryShrubsInst.instanceColor) understoryShrubsInst.instanceColor.needsUpdate = true;
    scene.add(understoryShrubsInst);

    // -----------------------------------------------------------------------
    // 3-6-2. 中遠景〜背景レイヤー（軸線オフセット太鼓橋・水車小屋本瓦・里の家並み4棟・参道提灯10基・川霧4層・里山連山）
    // -----------------------------------------------------------------------
    // ①-A 上流の古色ベンガラ太鼓橋（正面軸 x=0 を避け x = -3.8m, z = 43.0m, rotation.y = 0.24 へ配置、weatheredBengaraBridgeMat）
    var upstreamBridgeGroup = new THREE.Group();
    upstreamBridgeGroup.position.set(-3.8, -0.15, 43.0);
    upstreamBridgeGroup.rotation.y = 0.24;
    scene.add(upstreamBridgeGroup);

    var ubSpan = 16.0;
    var ubArchH = 2.45;
    for (var ubSide = -1; ubSide <= 1; ubSide += 2) {
      var ubAbut = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(2.6, 2.2, 2.8, 0.12, 'x'),
        MATS.canalStoneWallMat
      );
      ubAbut.position.set(ubSide * 8.0, -0.55, 0);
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
      ubRailPtsF.push(new THREE.Vector3(ubx, uby + 0.68, -0.85));
      ubRailPtsB.push(new THREE.Vector3(ubx, uby + 0.68, 0.85));
    }
    upstreamBridgeGroup.add(
      new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ubDeckPtsF), 28, 0.14, 10, false),
        MATS.weatheredBengaraBridgeMat
      ),
      new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ubDeckPtsB), 28, 0.14, 10, false),
        MATS.weatheredBengaraBridgeMat
      ),
      new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ubRailPtsF), 28, 0.08, 8, false),
        MATS.weatheredBengaraBridgeMat
      ),
      new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ubRailPtsB), 28, 0.08, 8, false),
        MATS.weatheredBengaraBridgeMat
      )
    );

    var ubPlankGeo = GeoBuilders.createChamferedBeam(0.62, 0.11, 1.72, 0.02, 'z');
    var ubPostGeo = GeoBuilders.createTurnedPostGeo(0.085, 0.82);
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
          var giboshi = new THREE.Mesh(ubPostGeo, MATS.weatheredBengaraBridgeMat);
          giboshi.position.set(usx, usy, rSide * 0.85);
          var capB = new THREE.Mesh(
            new THREE.SphereGeometry(0.10, 10, 8),
            MATS.brassGoldMetalMat
          );
          capB.position.set(usx, usy + 0.84, rSide * 0.85);
          upstreamBridgeGroup.add(giboshi, capB);
        }
      }
    }

    // ①-B 左岸奥の木造水車小屋（照り反り本瓦屋根 kawaraRoofMat ＋ 風化檜水車羽根 architecturalHinokiMat）
    var watermillSite = new THREE.Group();
    var millZ = 33.0;
    var millX = 6.85 + upstreamBendX(millZ);
    watermillSite.position.set(millX, -0.1, millZ);
    watermillSite.rotation.y = 0.26;
    scene.add(watermillSite);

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
    watermillSite.add(millHutBody);

    // 水車小屋の暖かく灯る障子小窓
    var millShoji = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.42), MATS.washiLanternLitMat);
    millShoji.position.set(1.85, 1.56, -1.41);
    millShoji.rotation.y = Math.PI;
    watermillSite.add(millShoji);

    // 水車小屋の照り反り本瓦切妻屋根＋棟瓦
    var millSlopeGeo = GeoBuilders.createCurvedKawaraRoofSlopeGeo(3.4, 1.52, 0.68, 0.07, 0.07, 3);
    var millRoofW = new THREE.Mesh(millSlopeGeo, MATS.kawaraRoofMat);
    millRoofW.rotation.y = -Math.PI * 0.5;
    millRoofW.position.set(1.85, 2.34, 0);
    millRoofW.castShadow = true;
    var millRoofE = new THREE.Mesh(millSlopeGeo, MATS.kawaraRoofMat);
    millRoofE.rotation.y = Math.PI * 0.5;
    millRoofE.position.set(1.85, 2.34, 0);
    millRoofE.castShadow = true;
    var millRidge = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(0.18, 0.18, 3.52, 0.03, 'z'),
      MATS.kawaraRoofMat
    );
    millRidge.position.set(1.85, 3.05, 0);
    watermillSite.add(millRoofW, millRoofE, millRidge);

    watermillSite.updateMatrixWorld(true);
    for (var wri = 0; wri < 7; wri++) {
      var weirRock = new THREE.Mesh(rockGeoMed, MATS.wetWaterlineStoneMat);
      weirRock.position.set(-0.2 - wri * 0.62, -0.64 + (wri % 2) * 0.06, -1.5 + wri * 0.22);
      weirRock.scale.set(1.25, 0.78, 1.02);
      watermillSite.add(weirRock);
      if (wri % 2 === 0) {
        var wrWorld = new THREE.Vector3(
          -0.2 - wri * 0.62,
          -0.73,
          -1.5 + wri * 0.22
        ).applyMatrix4(watermillSite.matrixWorld);
        staticWakeRocks.push({ x: wrWorld.x, z: wrWorld.z + 0.12, scale: 0.86, yaw: 0.12 });
      }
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
      MATS.structuralSubTimberMat
    );
    wheelAxle.rotation.z = Math.PI * 0.5;
    waterwheelRotor.add(wheelAxle);

    for (var spkI = 0; spkI < 6; spkI++) {
      var sAng = (spkI / 6) * Math.PI;
      for (var spSide = -1; spSide <= 1; spSide += 2) {
        var spoke = new THREE.Mesh(
          GeoBuilders.createChamferedBeam(0.08, wheelRadius * 2, 0.08, 0.015, 'z'),
          MATS.architecturalHinokiMat
        );
        spoke.position.x = spSide * 0.34;
        spoke.rotation.x = sAng;
        waterwheelRotor.add(spoke);
      }
    }

    // 2-2. 水車羽根12枚は playerShortRungMat 流用を禁止し architecturalHinokiMat を使用
    var paddleGeo = GeoBuilders.createChamferedBeam(0.66, 0.07, 0.36, 0.014, 'x');
    for (var pdi = 0; pdi < 12; pdi++) {
      var pAng = (pdi / 12) * Math.PI * 2;
      var paddle = new THREE.Mesh(paddleGeo, MATS.architecturalHinokiMat);
      paddle.position.set(0, Math.sin(pAng) * wheelRadius, Math.cos(pAng) * wheelRadius);
      paddle.rotation.x = -pAng;
      paddle.castShadow = true;
      waterwheelRotor.add(paddle);
    }

    var millSplashPuffs = [];
    for (var msi = 0; msi < 6; msi++) {
      var spPuff = new THREE.Mesh(
        new THREE.PlaneGeometry(0.95, 0.55),
        MATS.waterFoamStreakMat
      );
      spPuff.rotation.x = -Math.PI * 0.38;
      spPuff.position.set(0.15 + ((msi % 2) - 0.5) * 0.4, -0.64, -0.9 + msi * 0.45);
      watermillSite.add(spPuff);
      millSplashPuffs.push(spPuff);
    }

    // ①-C 上流両岸木立の中腹（z = 30〜54m, |lx| = 9.5〜18.5m）に佇む川辺の里の家並み・社殿シルエット4棟
    var villageSpecs = [
      { lx: -11.4, z: 31.8, rotY: -0.45, w: 3.4, d: 2.5, h: 2.1, irimoya: true },
      { lx: 12.6, z: 38.6, rotY: 0.52, w: 3.8, d: 2.6, h: 2.2, irimoya: false },
      { lx: -13.2, z: 46.5, rotY: -0.35, w: 4.2, d: 3.0, h: 2.5, irimoya: true },
      { lx: 11.2, z: 51.8, rotY: 0.42, w: 3.5, d: 2.4, h: 2.0, irimoya: false }
    ];
    for (var vhi = 0; vhi < villageSpecs.length; vhi++) {
      var vs = villageSpecs[vhi];
      var vx = vs.lx + upstreamBendX(vs.z);
      var vy = terrainHeightAt(vx, vs.z);
      var hGrp = new THREE.Group();
      hGrp.position.set(vx, vy - 0.12, vs.z);
      hGrp.rotation.y = vs.rotY;

      var wallBody = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(vs.w, vs.h, vs.d, 0.05, 'x'),
        MATS.structuralSubTimberMat
      );
      wallBody.position.y = vs.h * 0.5;
      wallBody.castShadow = true;
      hGrp.add(wallBody);

      // 暖かく灯る小さな障子窓 2面
      for (var swi = -1; swi <= 1; swi += 2) {
        var shoji = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.46), MATS.washiLanternLitMat);
        shoji.position.set(swi * vs.w * 0.24, vs.h * 0.54, -vs.d * 0.5 - 0.02);
        shoji.rotation.y = Math.PI;
        var mullion = new THREE.Mesh(
          GeoBuilders.createChamferedBeam(0.04, 0.48, 0.04, 0.006, 'z'),
          MATS.structuralSubTimberMat
        );
        mullion.position.set(swi * vs.w * 0.24, vs.h * 0.54, -vs.d * 0.5 - 0.03);
        hGrp.add(shoji, mullion);
      }

      // 照り反り本瓦屋根（切妻／入母屋下庇付き）
      var vRoofGeo = GeoBuilders.createCurvedKawaraRoofSlopeGeo(
        vs.w + 0.85,
        vs.d * 0.68,
        0.92,
        0.09,
        0.08,
        4
      );
      var vRoofF = new THREE.Mesh(vRoofGeo, MATS.kawaraRoofMat);
      vRoofF.rotation.y = Math.PI;
      vRoofF.position.set(0, vs.h - 0.05, 0);
      vRoofF.castShadow = true;
      var vRoofB = new THREE.Mesh(vRoofGeo, MATS.kawaraRoofMat);
      vRoofB.position.set(0, vs.h - 0.05, 0);
      var vRidge = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(vs.w + 0.96, 0.18, 0.20, 0.03, 'x'),
        MATS.kawaraRoofMat
      );
      vRidge.position.set(0, vs.h + 0.90, 0);
      hGrp.add(vRoofF, vRoofB, vRidge);

      if (vs.irimoya) {
        for (var hipS = -1; hipS <= 1; hipS += 2) {
          var hipSkirt = new THREE.Mesh(
            GeoBuilders.createChamferedBeam(0.75, 0.08, vs.d + 0.72, 0.02, 'z'),
            MATS.kawaraRoofMat
          );
          hipSkirt.position.set(hipS * (vs.w * 0.5 + 0.26), vs.h + 0.06, 0);
          hipSkirt.rotation.z = -hipS * 0.42;
          hGrp.add(hipSkirt);
        }
      }

      var hAo = GeoBuilders.createRectContactAO(MATS, vs.w * 0.58, vs.d * 0.58);
      hAo.position.y = 0.14;
      hGrp.add(hAo);
      scene.add(hGrp);
    }

    // ①-D 川沿いの参道に連なる小さな祭り提灯列（10基、InstancedMesh）
    var promPostGeo = GeoBuilders.mergeGeometries([
      new THREE.CylinderGeometry(0.045, 0.055, 1.65, 8),
      (function () {
        var arm = new THREE.CylinderGeometry(0.03, 0.03, 0.46, 6);
        arm.rotateZ(Math.PI * 0.5);
        arm.translate(0.20, 0.76, 0);
        return arm;
      })()
    ]);
    var promLanternPts = [];
    for (var pli2 = 0; pli2 <= 12; pli2++) {
      var plt = pli2 / 12;
      promLanternPts.push(new THREE.Vector2(0.04 + Math.sin(plt * Math.PI) * 0.13, plt * 0.32));
    }
    var promLanternGeo = new THREE.LatheGeometry(promLanternPts, 14);

    var promPostsInst = new THREE.InstancedMesh(
      promPostGeo,
      MATS.structuralSubTimberMat.clone(),
      10
    );
    var promGlowInst = new THREE.InstancedMesh(
      promLanternGeo,
      MATS.washiLanternLitMat.clone(),
      10
    );
    for (var pmi = 0; pmi < 10; pmi++) {
      var pmSide = pmi % 2 === 0 ? -1 : 1;
      var pmz = 26.8 + pmi * 2.45;
      var pmLocalX = pmSide * (6.35 + bankMeanderOffset(pmSide, pmz));
      var pmx = pmLocalX + upstreamBendX(pmz);
      var pmy = terrainHeightAt(pmx, pmz);

      dummy.position.set(pmx, pmy + 0.75, pmz);
      dummy.rotation.set(0, pmSide < 0 ? 0 : Math.PI, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      promPostsInst.setMatrixAt(pmi, dummy.matrix);

      dummy.position.set(pmx - pmSide * 0.36, pmy + 1.16, pmz);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      promGlowInst.setMatrixAt(pmi, dummy.matrix);
    }
    promPostsInst.instanceMatrix.needsUpdate = true;
    promGlowInst.instanceMatrix.needsUpdate = true;
    scene.add(promPostsInst, promGlowInst);

    // ①-E 山裾と水面上にたなびく半透明の夕霧・川霧レイヤー4枚（opacity: 0.16〜0.24, depthWrite: false）
    var riverMistLayers = [];
    var mistConfigs = [
      { z: 36.0, xOff: -1.5, y: 0.65, w: 26.0, h: 3.4, op: 0.17, spd: 0.22 },
      { z: 45.5, xOff: -5.5, y: 1.25, w: 34.0, h: 4.5, op: 0.21, spd: -0.18 },
      { z: 56.0, xOff: -9.5, y: 2.05, w: 44.0, h: 5.8, op: 0.23, spd: 0.15 },
      { z: 68.0, xOff: -6.0, y: 3.15, w: 58.0, h: 7.2, op: 0.20, spd: -0.12 }
    ];
    for (var mli = 0; mli < mistConfigs.length; mli++) {
      var mc = mistConfigs[mli];
      var mMat = MATS.riverMistMat.clone();
      mMat.opacity = mc.op;
      var mMesh = new THREE.Mesh(new THREE.PlaneGeometry(mc.w, mc.h), mMat);
      mMesh.position.set(mc.xOff, mc.y, mc.z);
      mMesh.renderOrder = 2;
      scene.add(mMesh);
      riverMistLayers.push({ mesh: mMesh, baseX: mc.xOff, speed: mc.spd, phase: mli * 1.6 });
    }

    // ② 中遠景の里山連続地形（z = 34〜72m：上流の川蛇行谷筋 upstreamBendX(z) に沿って渓谷が開く）
    function buildSatoyamaMassif(sideSign) {
      var geo = new THREE.PlaneGeometry(64, 42, 48, 28);
      geo.rotateX(-Math.PI * 0.5);
      geo.translate(sideSign * 36.5, 0, 53.0);

      var pos = geo.attributes.position;
      var cols = new Float32Array(pos.count * 3);
      var colValley = new THREE.Color(0x182e1e);
      var colMidForest = new THREE.Color(0x27452b);
      var colSunRidge = new THREE.Color(0x3e6037);

      for (var i = 0; i < pos.count; i++) {
        var lx = pos.getX(i);
        var z = pos.getZ(i);
        var wx = lx + upstreamBendX(z);
        pos.setX(i, wx);

        var ax = Math.abs(lx);
        var valleyEnv = smooth01((ax - 6.0) / 14.0);
        var frontBlend = smooth01((z - 33.0) / 10.0);
        var backTaper = smooth01((73.5 - z) / 6.5);

        var ridgeWave =
          0.55 * Math.abs(Math.sin(wx * 0.085 + z * 0.065 + sideSign)) +
          0.3 * Math.sin(wx * 0.19 - z * 0.14) +
          0.18 * Math.cos(wx * 0.33 + z * 0.27);
        var h =
          -0.6 +
          valleyEnv *
            frontBlend *
            backTaper *
            (2.8 + ridgeWave * 4.4 + smooth01((ax - 12) / 36) * 2.4);
        pos.setY(i, h);

        var hNorm = smooth01((h - 0.8) / 13.5);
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

    // ③ 遠景の重畳山脈シルエット2層（渓谷鞍部を蛇行先 x = -14m に同期）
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
        var valleyNotch = 0.64 + 0.36 * smooth01(Math.abs(x + 13.5) / 20.0);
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

    scene.add(
      buildDistantMountainRange(78.0, 185, 22, 4.4, 7.8, 0x243b44, 0x3e5b68, 1.2),
      buildDistantMountainRange(104.0, 230, 28, 6.8, 10.8, 0x455a6e, 0x677e94, 3.8)
    );

    // 水路を流れる桜花びら・祝祭吹雪 InstancedMesh（64枚）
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
        localX: (detRand(pi * 3 + 1) - 0.5) * 9.6,
        z: -10 + detRand(pi * 3 + 2) * 56,
        y: -0.73,
        rot: detRand(pi * 3 + 3) * Math.PI * 2,
        speed: 1.4 + detRand(pi * 3 + 4) * 0.9,
        celebrateT: 0
      });
    }
    floatingPetalsInst.frustumCulled = false;
    scene.add(floatingPetalsInst);

    // -----------------------------------------------------------------------
    // 3-4-1. 画面右（x = -7.25, z = 10.2）：
    // 「橋大工の組木工房・あみだ記録架台」（照り反り本瓦片流れ屋根・軒下落ち影・角丸矩形AO・風化建築檜分離）
    // -----------------------------------------------------------------------
    var loomGroup = new THREE.Group();
    var loomGroundY = terrainHeightAt(-7.25, 10.2);
    loomGroup.position.set(-7.25, loomGroundY, 10.2);
    loomGroup.rotation.y = -0.54;
    scene.add(loomGroup);

    var loomSill = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(4.6, 0.2, 1.0, 0.04, 'x'),
      MATS.boardDeckWalnutMat
    );
    loomSill.position.set(0, 0.08, 0.12);
    loomSill.castShadow = true;
    loomSill.receiveShadow = true;
    loomGroup.add(loomSill);

    // 基壇 4.6m × 1.0m に角丸矩形 Contact AO を密着配置
    var loomGroundAo = GeoBuilders.createRectContactAO(MATS, 2.52, 0.72);
    loomGroundAo.position.set(0, 0.015, 0.10);
    loomGroup.add(loomGroundAo);

    for (var lpx = -1; lpx <= 1; lpx += 2) {
      var mainDaikoku = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(0.24, 2.45, 0.24, 0.04, 'z'),
        MATS.boardDeckWalnutMat
      );
      mainDaikoku.position.set(lpx * 2.14, 1.24, 0.14);
      mainDaikoku.castShadow = true;
      mainDaikoku.receiveShadow = true;
      loomGroup.add(mainDaikoku);

      var stoneFoot = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(0.38, 0.18, 0.38, 0.04, 'x'),
        MATS.pedestalStoneMat
      );
      stoneFoot.position.set(lpx * 2.14, 0.03, 0.14);
      loomGroup.add(stoneFoot);

      var frontBrace = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(0.13, 0.65, 0.13, 0.02, 'z'),
        MATS.architecturalHinokiMat
      );
      frontBrace.position.set(lpx * 2.14, 2.12, -0.18);
      frontBrace.rotation.x = 0.68;
      loomGroup.add(frontBrace);
    }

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

    // 照り反り曲面本瓦の片流れ屋根＋棟瓦・鬼瓦・破風板
    var workshopRoofGeo = GeoBuilders.createCurvedKawaraRoofSlopeGeo(4.92, 1.62, 0.44, 0.06, 0.08, 4.5);
    var workshopRoof = new THREE.Mesh(workshopRoofGeo, MATS.kawaraRoofMat);
    workshopRoof.position.set(0, 2.30, -0.78);
    workshopRoof.castShadow = true;
    loomGroup.add(workshopRoof);

    var workshopRidge = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(5.02, 0.18, 0.20, 0.03, 'x'),
      MATS.kawaraRoofMat
    );
    workshopRidge.position.set(0, 2.77, -0.78);
    loomGroup.add(workshopRidge);

    for (var wgSide = -1; wgSide <= 1; wgSide += 2) {
      var wOnigawara = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(0.14, 0.26, 0.24, 0.03, 'x'),
        MATS.kawaraRoofMat
      );
      wOnigawara.position.set(wgSide * 2.50, 2.82, -0.78);
      var wHafaita = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(0.06, 0.16, 1.68, 0.015, 'z'),
        MATS.boardDeckWalnutMat
      );
      wHafaita.position.set(wgSide * 2.46, 2.48, 0.02);
      wHafaita.rotation.x = 0.265;
      loomGroup.add(wOnigawara, wHafaita);
    }

    for (var wri2 = 0; wri2 < 9; wri2++) {
      var rafterX = -2.16 + wri2 * 0.54;
      var wRafter = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(0.075, 0.085, 1.60, 0.014, 'z'),
        MATS.architecturalHinokiMat
      );
      wRafter.position.set(rafterX, 2.43, 0.02);
      wRafter.rotation.x = 0.265;
      loomGroup.add(wRafter);
    }

    var frontEaveBeam = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(4.68, 0.11, 0.11, 0.02, 'x'),
      MATS.boardDeckWalnutMat
    );
    frontEaveBeam.position.set(0, 2.54, -0.60);
    loomGroup.add(frontEaveBeam);

    // 焼杉背板＋軒下落ち影（乗算 Linear AO グラデーション帯で内部に明度 8〜15% の深い暗部を形成）
    var loomBackdrop = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(4.12, 1.92, 0.08, 0.018, 'x'),
      MATS.charredCedarMat
    );
    loomBackdrop.position.set(0, 1.32, 0.19);
    loomBackdrop.receiveShadow = true;
    loomGroup.add(loomBackdrop);

    var loomEaveShade = new THREE.Mesh(
      new THREE.PlaneGeometry(4.10, 1.15),
      MATS.eaveShadeAoMat
    );
    loomEaveShade.position.set(0, 1.68, 0.142);
    loomEaveShade.rotation.y = Math.PI;
    loomEaveShade.renderOrder = 1;
    loomGroup.add(loomEaveShade);

    // 組木架台の縦桟6本（architecturalHinokiMat に分離し、蓄積する明るい描き足し横桟を際立たせる）
    for (var lw = 0; lw < 6; lw++) {
      var lxSlat = -1.7 + lw * 0.68;
      var kumikiSlat = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(0.09, 1.88, 0.07, 0.016, 'z'),
        MATS.architecturalHinokiMat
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

    // 軒桁の六角釣灯籠6基（楮和紙 washiLanternOffMat → 連鎖達成時に washiLanternLitMat 点灯）
    var loomResonanceOrbs = [];
    var hexLanternCapGeo = GeoBuilders.createHexLanternRoofGeo(0.17, 0.12, true);
    for (var ro = 0; ro < 6; ro++) {
      var hLanternGrp = new THREE.Group();
      hLanternGrp.position.set(-1.65 + ro * 0.66, 2.34, -0.58);

      var cord = new THREE.Mesh(
        new THREE.CylinderGeometry(0.014, 0.014, 0.18, 8),
        MATS.brassGoldMetalMat
      );
      cord.position.y = 0.12;
      var hexCap = new THREE.Mesh(hexLanternCapGeo, MATS.brassGoldMetalMat);
      hexCap.position.y = 0.03;
      var hexCore = new THREE.Mesh(
        new THREE.CylinderGeometry(0.105, 0.095, 0.19, 6),
        MATS.washiLanternOffMat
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

    // 大工仕事場の文脈小道具（architecturalHinokiMat & weatheredBengaraBridgeMat を使用し主役色を温存）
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
          MATS.architecturalHinokiMat
        );
        horseLeg.position.set(hlSide * 0.44, 0.3, hlFB * 0.14);
        horseLeg.rotation.x = -hlFB * 0.24;
        horseLeg.rotation.z = hlSide * 0.1;
        horseLeg.castShadow = true;
        workbenchSubGroup.add(horseLeg);
      }
    }
    workbenchSubGroup.add(GeoBuilders.createRectContactAO(MATS, 0.66, 0.34));

    var sampleArchPts = [];
    for (var sai = 0; sai <= 10; sai++) {
      var sat = sai / 10;
      sampleArchPts.push(
        new THREE.Vector3(-0.38 + sat * 0.76, 0.65 + Math.sin(Math.PI * sat) * 0.22, 0)
      );
    }
    var sampleArchMesh = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(sampleArchPts), 14, 0.042, 10, false),
      MATS.weatheredBengaraBridgeMat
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
      MATS.architecturalHinokiMat
    );
    malletHandle.rotation.z = Math.PI * 0.5;
    malletHandle.position.x = -0.18;
    malletGrp.add(malletHead, malletHandle);
    workbenchSubGroup.add(malletGrp);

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
      var spTimber = new THREE.Mesh(spareBeamGeo, MATS.architecturalHinokiMat);
      spTimber.position.set(0, spareCoords[spb].y, spareCoords[spb].z);
      spTimber.castShadow = true;
      timberStackGrp.add(spTimber);
    }
    timberStackGrp.add(GeoBuilders.createRectContactAO(MATS, 0.56, 0.26));
    loomGroup.add(timberStackGrp);

    // -----------------------------------------------------------------------
    // 3-4-1. 画面左（x = +7.25, z = 10.2）：
    // 「川辺の景品屋台（お宝飾り東屋）＆拾い物木桶」（照り反り本瓦切妻屋根・懸垂紅白幕・軒下落ち影・角丸矩形AO）
    // -----------------------------------------------------------------------
    var shelfGroup = new THREE.Group();
    var shelfGroundY = terrainHeightAt(7.25, 10.2);
    shelfGroup.position.set(7.25, shelfGroundY, 10.2);
    shelfGroup.rotation.y = 0.54;
    scene.add(shelfGroup);

    var stallFloor = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(4.8, 0.18, 1.6, 0.035, 'x'),
      MATS.boardDeckWalnutMat
    );
    stallFloor.position.set(0, 0.07, 0);
    stallFloor.castShadow = true;
    stallFloor.receiveShadow = true;
    shelfGroup.add(stallFloor);

    // 屋台基壇 4.8m × 1.6m に角丸矩形AOを密着
    var stallGroundAo = GeoBuilders.createRectContactAO(MATS, 2.65, 1.02);
    stallGroundAo.position.set(0, 0.015, 0);
    shelfGroup.add(stallGroundAo);

    // 4本の面取り檜角柱（architecturalHinokiMat）
    var stallPostCoords = [
      { x: -2.2, z: -0.64 },
      { x: 2.2, z: -0.64 },
      { x: -2.2, z: 0.64 },
      { x: 2.2, z: 0.64 }
    ];
    var stallPostGeo = GeoBuilders.createChamferedBeam(0.16, 2.05, 0.16, 0.028, 'z');
    for (var spi = 0; spi < stallPostCoords.length; spi++) {
      var spc = stallPostCoords[spi];
      var sPost = new THREE.Mesh(stallPostGeo, MATS.architecturalHinokiMat);
      sPost.position.set(spc.x, 1.12, spc.z);
      sPost.castShadow = true;
      sPost.receiveShadow = true;
      shelfGroup.add(sPost);
    }

    // 濃色背面腰板＋軒下落ち影 Linear AO（内部に明度 8〜15% の深い暗部を作り獲得景品を劇的に浮かび上がらせる）
    var stallBackWall = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(4.44, 1.82, 0.1, 0.02, 'x'),
      MATS.structuralSubTimberMat
    );
    stallBackWall.position.set(0, 1.06, 0.68);
    stallBackWall.castShadow = true;
    stallBackWall.receiveShadow = true;
    shelfGroup.add(stallBackWall);

    var stallEaveShade = new THREE.Mesh(
      new THREE.PlaneGeometry(4.40, 1.18),
      MATS.eaveShadeAoMat
    );
    stallEaveShade.position.set(0, 1.42, 0.625);
    stallEaveShade.rotation.y = Math.PI;
    stallEaveShade.renderOrder = 1;
    shelfGroup.add(stallEaveShade);

    // 12分割照り反り曲面本瓦の切妻屋根＋段積み棟瓦＋両端鬼瓦＋反り破風板＋軒先丸瓦小口
    var stallRoofSlopeGeo = GeoBuilders.createCurvedKawaraRoofSlopeGeo(5.12, 1.14, 0.68, 0.075, 0.08, 4.5);
    var frontRoofSlope = new THREE.Mesh(stallRoofSlopeGeo, MATS.kawaraRoofMat);
    frontRoofSlope.rotation.y = Math.PI;
    frontRoofSlope.position.set(0, 2.18, 0);
    frontRoofSlope.castShadow = true;

    var rearRoofSlope = new THREE.Mesh(stallRoofSlopeGeo, MATS.kawaraRoofMat);
    rearRoofSlope.position.set(0, 2.18, 0);
    rearRoofSlope.castShadow = true;

    var ridgeStackLow = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(5.20, 0.11, 0.22, 0.025, 'x'),
      MATS.kawaraRoofMat
    );
    ridgeStackLow.position.set(0, 2.90, 0);
    var ridgeStackHigh = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(5.26, 0.10, 0.15, 0.025, 'x'),
      MATS.kawaraRoofMat
    );
    ridgeStackHigh.position.set(0, 2.99, 0);
    shelfGroup.add(frontRoofSlope, rearRoofSlope, ridgeStackLow, ridgeStackHigh);

    for (var geSide = -1; geSide <= 1; geSide += 2) {
      var onigawara = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(0.14, 0.28, 0.26, 0.03, 'x'),
        MATS.kawaraRoofMat
      );
      onigawara.position.set(geSide * 2.60, 3.02, 0);
      var oniCrest = new THREE.Mesh(
        new THREE.SphereGeometry(0.065, 10, 8),
        MATS.brassGoldMetalMat
      );
      oniCrest.position.set(geSide * 2.63, 3.05, 0);

      // 反り破風板（厚さ 0.06m）
      for (var hfFB = -1; hfFB <= 1; hfFB += 2) {
        var hafuCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(geSide * 2.55, 2.86, 0),
          new THREE.Vector3(geSide * 2.55, 2.45, hfFB * 0.56),
          new THREE.Vector3(geSide * 2.55, 2.16, hfFB * 1.12)
        ]);
        var hafuBoard = new THREE.Mesh(
          new THREE.TubeGeometry(hafuCurve, 12, 0.042, 6, false),
          MATS.boardDeckWalnutMat
        );
        shelfGroup.add(hafuBoard);
      }
      shelfGroup.add(onigawara, oniCrest);
    }

    for (var rfI = 0; rfI < 10; rfI++) {
      var rfX = -2.2 + (rfI / 9) * 4.4;
      var rafterF = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(0.07, 0.08, 1.14, 0.014, 'z'),
        MATS.architecturalHinokiMat
      );
      rafterF.position.set(rfX, 2.42, -0.52);
      rafterF.rotation.x = 0.54;
      shelfGroup.add(rafterF);
    }

    // 3-4-1. 屋台軒下の6スパン懸垂ドレープ紅白幕（半円柱12個を廃止し布暖簾メッシュ＋真鍮花留め7個に置換）
    var valanceGeo = GeoBuilders.createDrapedValanceGeo(4.4, 0.38);
    var valanceMesh = new THREE.Mesh(valanceGeo, MATS.buntingClothMat);
    valanceMesh.position.set(0, 2.04, -0.76);
    valanceMesh.castShadow = true;
    shelfGroup.add(valanceMesh);

    for (var rosI = 0; rosI <= 6; rosI++) {
      var rosX = -2.2 + (rosI / 6) * 4.4;
      var rosette = new THREE.Mesh(
        new THREE.CylinderGeometry(0.042, 0.042, 0.026, 10),
        MATS.brassGoldMetalMat
      );
      rosette.rotation.x = Math.PI * 0.5;
      rosette.position.set(rosX, 2.19, -0.78);
      shelfGroup.add(rosette);
    }

    // 軒中央の立体お宝紋章（文字ゼロ）
    var emblemCrown = GeoBuilders.createGoalItemMesh(MATS, 'crown');
    emblemCrown.scale.setScalar(0.46);
    emblemCrown.position.set(-0.22, 2.22, -0.82);
    var emblemApple = GeoBuilders.createGoalItemMesh(MATS, 'fruit');
    emblemApple.scale.setScalar(0.44);
    emblemApple.position.set(0.24, 2.22, -0.82);
    shelfGroup.add(emblemCrown, emblemApple);

    // 軒先左右の楮和紙丸提灯2基（火袋炎グラデーション washiLanternLitMat）
    var chochinPts = [];
    for (var chi = 0; chi <= 16; chi++) {
      var cht = chi / 16;
      var chr = 0.05 + Math.sin(cht * Math.PI) * 0.165;
      chochinPts.push(new THREE.Vector2(chr, cht * 0.44));
    }
    var chochinBodyGeo = new THREE.LatheGeometry(chochinPts, 20);
    for (var chSide = -1; chSide <= 1; chSide += 2) {
      var chGrp = new THREE.Group();
      chGrp.position.set(chSide * 2.08, 1.54, -0.84);

      var chBody = new THREE.Mesh(chochinBodyGeo, MATS.washiLanternLitMat);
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
          new THREE.TorusGeometry(ribR, 0.007, 8, 20),
          MATS.blackLacquerPlateMat
        );
        bambooRib.rotation.x = Math.PI * 0.5;
        bambooRib.position.y = ribT * 0.44;
        chGrp.add(bambooRib);
      }
      shelfGroup.add(chGrp);
    }

    // 3段ひな壇＋最上段特等席＋鏡面黒漆丸飾り皿14枚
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

    var saucerPts = [
      new THREE.Vector2(0.005, 0),
      new THREE.Vector2(0.16, 0),
      new THREE.Vector2(0.214, 0.028),
      new THREE.Vector2(0.198, 0.030),
      new THREE.Vector2(0.005, 0.030)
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

    // 拾い物木桶
    var junkCrateGroup = new THREE.Group();
    junkCrateGroup.position.set(0.86, 0, -1.08);
    shelfGroup.add(junkCrateGroup);

    var tubOuterPts = [
      new THREE.Vector2(0.005, 0),
      new THREE.Vector2(0.45, 0),
      new THREE.Vector2(0.525, 0.41)
    ];
    var tubOuterGeo = new THREE.LatheGeometry(tubOuterPts, 24);
    var tubRimGeo = new THREE.TorusGeometry(0.496, 0.030, 10, 24);
    tubRimGeo.rotateX(Math.PI * 0.5);
    tubRimGeo.translate(0, 0.41, 0);
    var tubFloorGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.06, 24);
    tubFloorGeo.translate(0, 0.03, 0);
    var tubMesh = new THREE.Mesh(
      GeoBuilders.mergeGeometries([tubOuterGeo, tubRimGeo, tubFloorGeo]),
      MATS.boardDeckWalnutMat
    );
    var tubInnerLiner = new THREE.Mesh(
      new THREE.CylinderGeometry(0.47, 0.41, 0.35, 24, 1, true),
      new THREE.MeshStandardMaterial({
        color: 0x26180f,
        roughness: 0.88,
        side: THREE.BackSide
      })
    );
    tubInnerLiner.position.y = 0.235;
    tubMesh.castShadow = true;
    tubMesh.receiveShadow = true;
    junkCrateGroup.add(tubMesh, tubInnerLiner);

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

    // 真鍮飾り鋲 InstancedMesh（64個）
    var brassStudGeo = new THREE.SphereGeometry(0.042, 12, 10);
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
    // 3-4-2. 段階灯籠3基・祝祭灯籠4基（蕨手6隅笠屋根＋格子桟和紙火袋＋個体差・苔添え石）・本瓦半鐘櫓
    // -----------------------------------------------------------------------
    var warabiteRoofGeo = GeoBuilders.createHexLanternRoofGeo(0.39, 0.29, true);

    function createHexWoodFirebox(MATS, lit) {
      var fbGrp = new THREE.Group();
      var paperCore = new THREE.Mesh(
        new THREE.CylinderGeometry(0.172, 0.162, 0.38, 6),
        lit ? MATS.washiLanternLitMat : MATS.washiLanternOffMat
      );
      paperCore.castShadow = true;
      fbGrp.add(paperCore);

      // 6本の縦桟＋上下・中央の横格子桟（木枠格子ディテール）
      for (var hc = 0; hc < 6; hc++) {
        var hang = (hc / 6) * Math.PI * 2 + Math.PI / 6;
        var ribBar = new THREE.Mesh(
          new THREE.CylinderGeometry(0.017, 0.017, 0.40, 6),
          MATS.structuralSubTimberMat
        );
        ribBar.position.set(Math.cos(hang) * 0.178, 0, Math.sin(hang) * 0.178);
        fbGrp.add(ribBar);
      }
      for (var hrIdx = -1; hrIdx <= 1; hrIdx++) {
        var hRing = new THREE.Mesh(
          new THREE.TorusGeometry(0.176, 0.012, 6, 6),
          MATS.structuralSubTimberMat
        );
        hRing.rotation.x = Math.PI * 0.5;
        hRing.rotation.z = Math.PI / 6;
        hRing.position.y = hrIdx * 0.11;
        fbGrp.add(hRing);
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
      lGrp.rotation.y = (sl - 1) * 0.08;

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
        new THREE.CylinderGeometry(0.29, 0.22, 0.08, 6),
        MATS.pedestalStoneMat
      );
      middleTable.position.y = postH + 0.11;

      var fbObj = createHexWoodFirebox(MATS, sl === 0);
      fbObj.group.position.y = postH + 0.34;

      var roof = new THREE.Mesh(warabiteRoofGeo, MATS.pedestalStoneMat);
      roof.position.y = postH + 0.53;
      roof.castShadow = true;

      var slAo = GeoBuilders.createRectContactAO(MATS, 0.44, 0.44);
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

    // 祝祭灯籠4基（±0.14 rad 回転差、0.94〜1.07 スケール差、礎石周りの苔添え石2〜3個でコピペ感を根絶）
    var festivalLanterns = [];
    var festSpecs = [
      { x: -6.28, z: 13.5, rot: 0.13, scale: 1.05, rocks: 3 },
      { x: -6.18, z: 18.9, rot: -0.11, scale: 0.95, rocks: 2 },
      { x: 6.24, z: 13.6, rot: -0.14, scale: 0.98, rocks: 3 },
      { x: 6.32, z: 18.7, rot: 0.10, scale: 1.07, rocks: 2 }
    ];
    for (var fl = 0; fl < festSpecs.length; fl++) {
      var fc = festSpecs[fl];
      var fyGround = terrainHeightAt(fc.x, fc.z);
      var fGrp = new THREE.Group();
      fGrp.position.set(fc.x, fyGround, fc.z);
      fGrp.rotation.y = fc.rot;
      fGrp.scale.setScalar(fc.scale);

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
        new THREE.CylinderGeometry(0.29, 0.22, 0.08, 6),
        MATS.pedestalStoneMat
      );
      fTable.position.y = 1.16;

      var fBoxObj = createHexWoodFirebox(MATS, false);
      fBoxObj.group.position.y = 1.38;

      var fRoof = new THREE.Mesh(warabiteRoofGeo, MATS.pedestalStoneMat);
      fRoof.position.y = 1.57;
      fRoof.castShadow = true;

      var fAo = GeoBuilders.createRectContactAO(MATS, 0.46, 0.46);
      fAo.position.y = 0.015;
      fGrp.add(fPlinth, fPost, fTable, fBoxObj.group, fRoof, fAo);

      // 礎石周りの苔・小石添え石（2〜3個）
      for (var cri = 0; cri < fc.rocks; cri++) {
        var cAng = fl * 1.7 + cri * 2.15;
        var cDist = 0.36 + (cri % 2) * 0.10;
        var compStone = new THREE.Mesh(rockGeoSmall, MATS.canalStoneWallMat);
        compStone.position.set(Math.cos(cAng) * cDist, 0.05, Math.sin(cAng) * cDist);
        var csScale = 0.75 + detRand(fl * 7 + cri) * 0.55;
        compStone.scale.set(csScale * 1.2, csScale * 0.75, csScale);
        compStone.rotation.y = cAng;
        compStone.castShadow = true;
        fGrp.add(compStone);
      }

      scene.add(fGrp);
      festivalLanterns.push(fBoxObj.core);
    }

    // 音響四脚半鐘櫓（照り反り本瓦屋根 kawaraRoofMat ＋ 角丸矩形AO）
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

    var belfryRoofGeo = GeoBuilders.createCurvedKawaraRoofSlopeGeo(1.04, 0.48, 0.24, 0.035, 0.055, 2);
    var belfryCapF = new THREE.Mesh(belfryRoofGeo, MATS.kawaraRoofMat);
    belfryCapF.rotation.y = Math.PI;
    belfryCapF.position.set(0, 1.38, 0);
    belfryCapF.castShadow = true;
    var belfryCapB = new THREE.Mesh(belfryRoofGeo, MATS.kawaraRoofMat);
    belfryCapB.position.set(0, 1.38, 0);
    belfryCapB.castShadow = true;
    var belfryRidge = new THREE.Mesh(
      GeoBuilders.createChamferedBeam(1.10, 0.10, 0.11, 0.02, 'x'),
      MATS.kawaraRoofMat
    );
    belfryRidge.position.set(0, 1.64, 0);
    soundBellGroup.add(belfryBeam, belfryCapF, belfryCapB, belfryRidge);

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

    var bellAo = GeoBuilders.createRectContactAO(MATS, 0.54, 0.54);
    bellAo.position.y = 0.015;
    soundBellGroup.add(bellDome, bellHalo, bellAo);
    soundBellGroup.traverse(function (ch) {
      if (ch.isMesh) ch.userData = { interactiveKind: 'soundBell' };
    });
    scene.add(soundBellGroup);

    // -----------------------------------------------------------------------
    // 盤面コンテナと対話3Dコントロール
    // -----------------------------------------------------------------------
    var boardGroup = new THREE.Group();
    scene.add(boardGroup);

    var dynamicRungsGroup = new THREE.Group();
    boardGroup.add(dynamicRungsGroup);

    var routeRibbonGroup = new THREE.Group();
    boardGroup.add(routeRibbonGroup);

    var previewGroup = new THREE.Group();
    boardGroup.add(previewGroup);

    // 脇クッション受け皿（下部耳桁 sideRim y=-0.26m へしっかり腕木・方杖を連結）
    var sideCushionTray = new THREE.Group();
    sideCushionTray.position.set(-4.6, 0.04, 6.0);

    var basketPts = [
      new THREE.Vector2(0.005, -0.04),
      new THREE.Vector2(0.56, -0.04),
      new THREE.Vector2(0.76, 0.16),
      new THREE.Vector2(0.72, 0.18),
      new THREE.Vector2(0.005, 0.18)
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

    for (var brZ = -1; brZ <= 1; brZ += 2) {
      var cantileverArm = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(1.24, 0.10, 0.12, 0.02, 'x'),
        MATS.structuralSubTimberMat
      );
      cantileverArm.position.set(0.54, -0.18, brZ * 0.34);
      cantileverArm.rotation.z = -0.18;
      cantileverArm.castShadow = true;
      sideCushionTray.add(cantileverArm);

      var kneeStrutCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.08, -0.06, brZ * 0.34),
        new THREE.Vector3(1.11, -0.62, brZ * 0.34)
      ]);
      var kneeStrut = new THREE.Mesh(
        new THREE.TubeGeometry(kneeStrutCurve, 6, 0.055, 8, false),
        MATS.structuralSubTimberMat
      );
      kneeStrut.castShadow = true;
      sideCushionTray.add(kneeStrut);
    }
    boardGroup.add(sideCushionTray);

    // 目標不成立時「3D赤珊瑚バネ太鼓」
    var retryDrumGroup = new THREE.Group();
    retryDrumGroup.visible = false;
    retryDrumGroup.add(GeoBuilders.createBridgeSaddleMount(MATS));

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

    // 目標成立時「3D翡翠ロータス踏み石ベル」
    var nextBellGroup = new THREE.Group();
    nextBellGroup.visible = false;
    nextBellGroup.add(GeoBuilders.createBridgeSaddleMount(MATS));

    var lotusBase = new THREE.Mesh(
      GeoBuilders.createTurnedPostGeo(0.6, 0.32),
      MATS.pedestalStoneMat
    );
    lotusBase.position.y = 0.04;
    var jadeButton = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.48, 2),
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
    // 3-1-3. 予測ルートリボンの埋没修正と一筆書き連続フィレット光路化（buildRouteRibbonForEntity 全面改修）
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
        // 主人公ルート：上面 0.22m より明確に 3.5cm 高い y=0.255m、半径 0.046m の連続光路チューブ
        buildRouteRibbonForEntity(heroRoute, MATS.routePulseHeroMat, 0.046, 0.255, 0.0, true);
      }

      for (var s = 0; s < state.spikes.length; s++) {
        var sp = state.spikes[s];
        if (sp.finished) continue;
        var spRoute = calc.routesById[sp.id];
        if (spRoute) {
          // トゲ玉ルート：半径 0.024m、y=0.242m、縦棒中心から x に +0.045m オフセットした細径紫紺チューブ
          var xOffSpike = s % 2 === 0 ? 0.045 : -0.045;
          buildRouteRibbonForEntity(spRoute, MATS.routePulseSpikeMat, 0.024, 0.242, xOffSpike, false);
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

    function buildRouteRibbonForEntity(route, mat, tubeRadius, yBase, xOffset, extendToPedestal) {
      var segs = route.segments || [];
      if (segs.length === 0) return;

      // 折れ点と長橋アーチ区間を収集し、T字コーナー前後 0.18m を2次ベジェでフィレット補間した単一連続3Dパスを構築
      var rawPolylines = [];
      for (var i = 0; i < segs.length; i++) {
        var seg = segs[i];
        if (seg.type === 'vertical') {
          if (seg.toZ - seg.fromZ <= 0.02) continue;
          var vx = colToWorldX(seg.col) + xOffset;
          rawPolylines.push({
            kind: 'line',
            p0: new THREE.Vector3(vx, yBase, seg.fromZ),
            p1: new THREE.Vector3(vx, yBase, seg.toZ)
          });
        } else if (seg.type === 'horizontal') {
          var xA = colToWorldX(seg.fromCol) + xOffset;
          var xB = colToWorldX(seg.toCol) + xOffset;
          var pStart = typeof seg.progressStart === 'number' ? seg.progressStart : 0;
          if (seg.span >= 2) {
            var archPts = [];
            var archSteps = 16;
            for (var k = 0; k <= archSteps; k++) {
              var t = pStart + (1 - pStart) * (k / archSteps);
              // 長橋区間は反り橋上面 (0.220 + sin*archHeight) の +0.05m 上空を滑らかに追従
              var ay = 0.220 + Math.sin(Math.PI * t) * seg.archHeight + (extendToPedestal ? 0.050 : 0.036);
              archPts.push(new THREE.Vector3(xA + (xB - xA) * t, ay, seg.z));
            }
            rawPolylines.push({ kind: 'arch', pts: archPts });
          } else {
            var sx = xA + (xB - xA) * pStart;
            rawPolylines.push({
              kind: 'line',
              p0: new THREE.Vector3(sx, yBase, seg.z),
              p1: new THREE.Vector3(xB, yBase, seg.z)
            });
          }
        }
      }

      if (rawPolylines.length === 0) return;

      // ゴール渡り樋を通って台座手前まで自然に伸ばす
      var lastItem = rawPolylines[rawPolylines.length - 1];
      if (extendToPedestal && lastItem.kind === 'line') {
        if (Math.abs(lastItem.p1.z - state.config.boardLength) < 0.08) {
          lastItem.p1.z = state.config.boardLength + 0.36;
        }
      }

      var curvePts = [];
      function pushUniquePt(pt) {
        if (curvePts.length === 0) {
          curvePts.push(pt.clone());
          return;
        }
        var prev = curvePts[curvePts.length - 1];
        if (prev.distanceToSquared(pt) > 0.0004) {
          curvePts.push(pt.clone());
        }
      }

      for (var idx = 0; idx < rawPolylines.length; idx++) {
        var cur = rawPolylines[idx];
        var prevSeg = idx > 0 ? rawPolylines[idx - 1] : null;
        var nextSeg = idx < rawPolylines.length - 1 ? rawPolylines[idx + 1] : null;

        if (cur.kind === 'arch') {
          for (var ap = 0; ap < cur.pts.length; ap++) {
            pushUniquePt(cur.pts[ap]);
          }
        } else {
          var len = cur.p0.distanceTo(cur.p1);
          var dir = cur.p1.clone().sub(cur.p0);
          if (len > 1e-5) dir.divideScalar(len);

          var trimStart = prevSeg && prevSeg.kind === 'line' ? Math.min(0.18, len * 0.38) : 0;
          var trimEnd = nextSeg && nextSeg.kind === 'line' ? Math.min(0.18, len * 0.38) : 0;

          var sPt = cur.p0.clone().addScaledVector(dir, trimStart);
          var ePt = cur.p1.clone().addScaledVector(dir, -trimEnd);

          // 直線区間の途中に補助制御点を入れて CatmullRom のオーバーシュートを完全防止
          pushUniquePt(sPt);
          var midSpan = sPt.distanceTo(ePt);
          var subDivs = Math.max(1, Math.ceil(midSpan / 0.85));
          for (var sd = 1; sd < subDivs; sd++) {
            pushUniquePt(sPt.clone().lerp(ePt, sd / subDivs));
          }
          pushUniquePt(ePt);

          // 次の直線区間とのT字コーナーを半径 0.18m の滑らかな4点ベジェ曲線でフィレット結合
          if (nextSeg && nextSeg.kind === 'line') {
            var nextLen = nextSeg.p0.distanceTo(nextSeg.p1);
            var nextDir = nextSeg.p1.clone().sub(nextSeg.p0);
            if (nextLen > 1e-5) nextDir.divideScalar(nextLen);
            var nextTrim = Math.min(0.18, nextLen * 0.38);
            var cornerAnchor = cur.p1;
            var filletEnd = nextSeg.p0.clone().addScaledVector(nextDir, nextTrim);

            for (var fb = 1; fb <= 4; fb++) {
              var bt = fb / 5;
              var omt = 1 - bt;
              var bx = omt * omt * ePt.x + 2 * omt * bt * cornerAnchor.x + bt * bt * filletEnd.x;
              var by = omt * omt * ePt.y + 2 * omt * bt * cornerAnchor.y + bt * bt * filletEnd.y;
              var bz = omt * omt * ePt.z + 2 * omt * bt * cornerAnchor.z + bt * bt * filletEnd.z;
              pushUniquePt(new THREE.Vector3(bx, by, bz));
            }
          }
        }
      }

      if (curvePts.length < 2) return;

      var routeCurve = new THREE.CatmullRomCurve3(curvePts, false, 'centripetal', 0.15);
      var tubularSegments = Math.max(48, segs.length * 18);
      var tubeGeo = new THREE.TubeGeometry(routeCurve, tubularSegments, tubeRadius, 10, false);
      var tubeMesh = new THREE.Mesh(tubeGeo, mat);
      routeRibbonGroup.add(tubeMesh);
    }

    // -----------------------------------------------------------------------
    // 3-1. ステージ構築（擬似横線ノイズ撤去・0.38m高明度縦棒＋象牙ガイド筋・小型発進ゲート・ゴール渡り樋）
    // -----------------------------------------------------------------------
    var mortiseNotchGeo = new THREE.CylinderGeometry(0.024, 0.024, 0.026, 10);
    var railBrassCapGeo = GeoBuilders.createChamferedBeam(0.41, 0.25, 0.11, 0.02, 'x');
    var pierTimberGeo = new THREE.CylinderGeometry(0.125, 0.145, 1.56, 14);
    var pierFoundationStoneGeo = new THREE.CylinderGeometry(0.24, 0.36, 0.92, 10);

    // 3-1-4. ゴール石台座（台座リング径 0.48m に合わせ上部径 0.46m へ引き締め、川底まで貫通）
    var goalPedestalFullPts = [
      new THREE.Vector2(0.01, -1.85),
      new THREE.Vector2(0.45, -1.85),
      new THREE.Vector2(0.39, -0.76),
      new THREE.Vector2(0.31, -0.04),
      new THREE.Vector2(0.49, 0.03),
      new THREE.Vector2(0.44, 0.15),
      new THREE.Vector2(0.39, 0.34),
      new THREE.Vector2(0.465, 0.42),
      new THREE.Vector2(0.01, 0.42)
    ];
    var goalPedestalFullGeo = new THREE.LatheGeometry(goalPedestalFullPts, 28);
    var goalWetBandGeo = new THREE.CylinderGeometry(0.402, 0.416, 0.24, 24);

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
            ? MATS.washiLanternLitMat
            : MATS.washiLanternOffMat;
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

      var totalBoardW = (cfg.numCols - 1) * cfg.railSpacing + 1.45;
      sideCushionTray.position.set(
        -(totalBoardW * 0.5 + 0.95),
        0.04,
        Math.min(8.0, cfg.boardLength * 0.45)
      );

      for (var pwi = 0; pwi < pierWakeAnchors.length; pwi++) {
        pierWakeAnchors[pwi].active = false;
        pierWakeAnchors[pwi].yaw = 0;
      }
      var wakeSlot = 0;

      // 固定の河原岩・小堰岩のV字航跡を登録
      for (var swr = 0; swr < staticWakeRocks.length && wakeSlot < pierWakeAnchors.length; swr++) {
        pierWakeAnchors[wakeSlot].x = staticWakeRocks[swr].x;
        pierWakeAnchors[wakeSlot].z = staticWakeRocks[swr].z;
        pierWakeAnchors[wakeSlot].radiusScale = staticWakeRocks[swr].scale;
        pierWakeAnchors[wakeSlot].yaw = staticWakeRocks[swr].yaw || 0;
        pierWakeAnchors[wakeSlot].active = true;
        wakeSlot++;
      }

      // 3-1-1 & 3-4-1. 手前の橋詰石舞台（z = -1.95 .. -0.15m）＋角丸矩形 Contact AO
      var abutmentW = totalBoardW + 0.85;
      var stoneAbutment = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(abutmentW, 1.52, 1.75, 0.08, 'x'),
        MATS.canalStoneWallMat
      );
      stoneAbutment.position.set(0, -0.88, -1.05);
      stoneAbutment.castShadow = true;
      stoneAbutment.receiveShadow = true;
      boardGroup.add(stoneAbutment);

      var approachDeck = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(abutmentW - 0.1, 0.12, 1.62, 0.028, 'x'),
        MATS.boardDeckWalnutMat
      );
      approachDeck.position.set(0, -0.07, -1.02);
      approachDeck.castShadow = true;
      approachDeck.receiveShadow = true;
      boardGroup.add(approachDeck);

      var approachAo = GeoBuilders.createRectContactAO(MATS, (abutmentW - 0.1) * 0.5, 0.81);
      approachAo.position.set(0, -0.008, -1.02);
      boardGroup.add(approachAo);

      // 両岸アプローチ渡り板＋盤面外岸寄りの低い自然石束親柱（x = ±(totalBoardW*0.5 + 0.92m), z = -1.05m, 高さ 0.52m）
      var wingSpan = Math.max(0.6, 6.05 - abutmentW * 0.5);
      for (var wSide = -1; wSide <= 1; wSide += 2) {
        var wingWalk = new THREE.Mesh(
          GeoBuilders.createChamferedBeam(wingSpan + 0.35, 0.12, 1.16, 0.024, 'x'),
          MATS.boardDeckWalnutMat
        );
        wingWalk.position.set(wSide * (abutmentW * 0.5 + wingSpan * 0.5 - 0.08), -0.04, -0.98);
        wingWalk.rotation.z = wSide * 0.04;
        wingWalk.castShadow = true;
        wingWalk.receiveShadow = true;
        boardGroup.add(wingWalk);

        var oyabashiraX = wSide * (totalBoardW * 0.5 + 0.92);
        var oyaStone = new THREE.Mesh(rockGeoMed, MATS.pedestalStoneMat);
        oyaStone.position.set(oyabashiraX, 0.21, -1.05);
        oyaStone.scale.set(0.68, 0.72, 0.68);
        oyaStone.castShadow = true;
        oyaStone.receiveShadow = true;
        var oyaCap = new THREE.Mesh(
          GeoBuilders.createNaturalBoulderGeo(0.20, 1, wSide * 2.1),
          MATS.canalStoneWallMat
        );
        oyaCap.position.set(oyabashiraX, 0.46, -1.05);
        oyaCap.scale.set(1.15, 0.52, 1.15);
        var oyaAo = GeoBuilders.createContactAO(MATS, 0.34, 0.34);
        oyaAo.position.set(oyabashiraX, 0.01, -1.05);
        boardGroup.add(oyaStone, oyaCap, oyaAo);
      }

      // 3-1-1. 桟橋下横梁 tieBeam：y = -0.34m・高さ 0.18m・奥行 0.20m の暗色下部桁（偽横棒ノイズ根絶）
      var crossTieCount = Math.max(4, Math.round(cfg.boardLength / 2.4));
      var tieZPositions = [];
      for (var ti = 0; ti <= crossTieCount; ti++) {
        var tz = (ti / crossTieCount) * cfg.boardLength;
        tieZPositions.push(tz);
        var tieBeam = new THREE.Mesh(
          GeoBuilders.createChamferedBeam(totalBoardW, 0.18, 0.20, 0.025, 'x'),
          MATS.structuralSubTimberMat
        );
        tieBeam.position.set(0, -0.34, tz);
        tieBeam.castShadow = true;
        tieBeam.receiveShadow = true;
        boardGroup.add(tieBeam);
      }

      // 3-1-1. 両脇の外枠縦梁 sideRim：y = -0.26m の暗色下部耳桁へ沈め、縦棒との並走競合を解消
      var pierIntervals = Math.max(3, Math.round(cfg.boardLength / 3.8));
      for (var sideIdx = -1; sideIdx <= 1; sideIdx += 2) {
        var rimX = sideIdx * (totalBoardW * 0.5 - 0.14);
        var sideRim = new THREE.Mesh(
          GeoBuilders.createChamferedBeam(0.22, 0.20, cfg.boardLength + 0.6, 0.032, 'z'),
          MATS.structuralSubTimberMat
        );
        sideRim.position.set(rimX, -0.26, cfg.boardLength * 0.5);
        sideRim.castShadow = true;
        sideRim.receiveShadow = true;
        boardGroup.add(sideRim);

        for (var p = 0; p <= pierIntervals; p++) {
          var pz = (p / pierIntervals) * cfg.boardLength;
          var pierLog = new THREE.Mesh(pierTimberGeo, MATS.structuralSubTimberMat);
          pierLog.position.set(rimX, -1.04, pz);
          pierLog.castShadow = true;
          boardGroup.add(pierLog);

          var kutsuIshi = new THREE.Mesh(pierFoundationStoneGeo, MATS.wetWaterlineStoneMat);
          kutsuIshi.position.set(rimX, -1.32, pz);
          boardGroup.add(kutsuIshi);

          if (p > 0 && wakeSlot < pierWakeAnchors.length) {
            pierWakeAnchors[wakeSlot].x = rimX;
            pierWakeAnchors[wakeSlot].z = pz - 0.04;
            pierWakeAnchors[wakeSlot].radiusScale = 0.88;
            pierWakeAnchors[wakeSlot].yaw = 0;
            pierWakeAnchors[wakeSlot].active = true;
            wakeSlot++;
          }
        }
      }

      // 3-1-2. 高明度木曽檜縦棒（幅0.38m、y=+0.06m、上面y=+0.22m）＋暗色焼杉縦フレーム台座＋白木象牙ガイドインレイ2本
      var railGeo = GeoBuilders.createGroovedRailGeo(cfg.boardLength);
      var railSleeperGeo = GeoBuilders.createChamferedBeam(0.24, 0.18, cfg.boardLength, 0.02, 'z');
      var grooveLinerGeo = GeoBuilders.createChamferedBeam(
        0.132,
        0.020,
        cfg.boardLength - 0.05,
        0.004,
        'z'
      );
      var inlayGuideGeo = GeoBuilders.createChamferedBeam(
        0.026,
        0.010,
        cfg.boardLength - 0.04,
        0.002,
        'z'
      );

      var railTieAoCoords = [];

      for (var c = 0; c < cfg.numCols; c++) {
        var rx = colToWorldX(c);

        // 縦棒直下の暗い焼杉縦フレーム台座（y = -0.14m、列間は暗い橋下水面がそのまま抜けて見える）
        var darkSleeper = new THREE.Mesh(railSleeperGeo, MATS.charredCedarMat);
        darkSleeper.position.set(rx, -0.15, cfg.boardLength * 0.5);
        darkSleeper.castShadow = true;
        boardGroup.add(darkSleeper);

        var railMesh = new THREE.Mesh(railGeo, MATS.verticalRailHinokiMat);
        railMesh.position.set(rx, 0.06, 0);
        railMesh.castShadow = true;
        railMesh.receiveShadow = true;
        boardGroup.add(railMesh);

        var grooveLiner = new THREE.Mesh(grooveLinerGeo, MATS.railGrooveLinerMat);
        grooveLiner.position.set(rx, 0.088, cfg.boardLength * 0.5);
        grooveLiner.receiveShadow = true;
        boardGroup.add(grooveLiner);

        // U字溝両肩に通す白木象牙ガイド筋メッシュ（幅0.026m × 厚さ0.010m、先頭から終端まで連続）
        for (var shSide = -1; shSide <= 1; shSide += 2) {
          var inlayStrip = new THREE.Mesh(inlayGuideGeo, MATS.railInlayIvoryMat);
          inlayStrip.position.set(rx + shSide * 0.106, 0.221, cfg.boardLength * 0.5);
          boardGroup.add(inlayStrip);
        }

        for (var endIdx = 0; endIdx < 2; endIdx++) {
          var capZ = endIdx === 0 ? -0.02 : cfg.boardLength + 0.02;
          var brassCap = new THREE.Mesh(railBrassCapGeo, MATS.brassGoldMetalMat);
          brassCap.position.set(rx, 0.075, capZ);
          brassCap.castShadow = true;
          boardGroup.add(brassCap);
        }

        for (var tzi = 0; tzi < tieZPositions.length; tzi++) {
          railTieAoCoords.push({ x: rx, z: tieZPositions[tzi] });
        }
      }

      // 縦棒台座と下部横桁の交点に小径の角丸矩形 Contact AO を配置
      if (railTieAoCoords.length > 0) {
        var tieJoinAoInst = new THREE.InstancedMesh(
          new THREE.PlaneGeometry(0.36, 0.20),
          MATS.rectContactAoShadowMat.clone(),
          railTieAoCoords.length
        );
        tieJoinAoInst.renderOrder = 1;
        for (var rti = 0; rti < railTieAoCoords.length; rti++) {
          dummy.position.set(railTieAoCoords[rti].x, -0.246, railTieAoCoords[rti].z);
          dummy.rotation.set(-Math.PI * 0.5, 0, 0);
          dummy.scale.setScalar(1);
          dummy.updateMatrix();
          tieJoinAoInst.setMatrixAt(rti, dummy.matrix);
        }
        tieJoinAoInst.instanceMatrix.needsUpdate = true;
        boardGroup.add(tieJoinAoInst);
      }

      // 3-1-1. 真鍮鳩目リング 80〜140個 (grommetInst) を廃止し、控えめな暗色ほぞ刻み（半径0.024m, #1c1109）のみ表示
      var socketCoords = [];
      for (var sz2 = 1.2; sz2 <= cfg.boardLength - 1.19; sz2 += 0.95) {
        for (var scCol = 0; scCol < cfg.numCols; scCol++) {
          var srx = colToWorldX(scCol);
          if (scCol > 0) {
            socketCoords.push({ x: srx - 0.155, z: sz2 });
          }
          if (scCol < cfg.numCols - 1) {
            socketCoords.push({ x: srx + 0.155, z: sz2 });
          }
        }
      }
      if (socketCoords.length > 0) {
        var mortiseMat = MATS.railGrooveLinerMat.clone();
        mortiseMat.color.setHex(0x1c1109);
        var mortiseInst = new THREE.InstancedMesh(
          mortiseNotchGeo,
          mortiseMat,
          socketCoords.length
        );
        for (var sci = 0; sci < socketCoords.length; sci++) {
          var scP = socketCoords[sci];
          dummy.position.set(scP.x, 0.210, scP.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.setScalar(1);
          dummy.updateMatrix();
          mortiseInst.setMatrixAt(sci, dummy.matrix);
        }
        mortiseInst.instanceMatrix.needsUpdate = true;
        boardGroup.add(mortiseInst);
      }

      // 3-1-1. 主人公の初期列のみを跨ぐ幅 0.76m・高さ 0.24m の小型真鍮発進ゲート（z = 1.08m、全幅横棒ノイズ解消）
      var heroStartX = colToWorldX(cfg.heroStart.col);
      var startGateFrame = new THREE.Group();
      startGateFrame.position.set(heroStartX, 0.19, 1.08);
      for (var gpSide = -1; gpSide <= 1; gpSide += 2) {
        var gatePillar = new THREE.Mesh(
          GeoBuilders.createTurnedPostGeo(0.044, 0.25),
          MATS.brassGoldMetalMat
        );
        gatePillar.position.set(gpSide * 0.34, 0, 0);
        gatePillar.castShadow = true;
        startGateFrame.add(gatePillar);
      }
      var startGateBarSub = new THREE.Group();
      startGateBarSub.position.y = 0.03;
      var gateCrossBar = new THREE.Mesh(
        GeoBuilders.createChamferedBeam(0.76, 0.068, 0.068, 0.015, 'x'),
        MATS.brassGoldMetalMat
      );
      gateCrossBar.position.y = 0.18;
      gateCrossBar.castShadow = true;
      var gateEmblem = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.055, 1),
        MATS.emeraldJadeMat
      );
      gateEmblem.position.y = 0.24;
      startGateBarSub.add(gateCrossBar, gateEmblem);
      startGateFrame.add(startGateBarSub);
      startGateFrame.userData = { interactiveKind: 'startGate' };
      startGateFrame.traverse(function (ch) {
        if (ch.isMesh) ch.userData = { interactiveKind: 'startGate' };
      });
      boardGroup.add(startGateFrame);
      state.startGateBar = startGateFrame;
      state.startGateDropSub = startGateBarSub;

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

      // 初期配置の固定横線（fixedRungHinokiMat ＋ 中央象牙インレイ ＋ 黒漆ほぞカラー＆真鍮目釘）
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

      // 3-1-4. ゴール石台座（gz = cfg.boardLength + 0.82m で 0.35m の水面ギャップ＋幅0.18mの真鍮渡り樋＋リング径0.48m）
      var chuteGeo = GeoBuilders.createChamferedBeam(0.18, 0.036, 0.42, 0.008, 'z');
      for (var g = 0; g < cfg.goals.length; g++) {
        var gDef = cfg.goals[g];
        var gx = colToWorldX(gDef.col);
        var gz = cfg.boardLength + 0.82;

        // 縦棒終端から台座へ渡る短い真鍮渡り樋（幅 0.18m）
        var crossingChute = new THREE.Mesh(chuteGeo, MATS.brassGoldMetalMat);
        crossingChute.position.set(gx, 0.195, cfg.boardLength + 0.20);
        crossingChute.castShadow = true;
        boardGroup.add(crossingChute);

        var pedGrp = new THREE.Group();
        pedGrp.position.set(gx, -0.02, gz);

        var pedStone = new THREE.Mesh(goalPedestalFullGeo, MATS.pedestalStoneMat);
        pedStone.castShadow = true;
        pedStone.receiveShadow = true;
        pedGrp.add(pedStone);

        var wetRing = new THREE.Mesh(goalWetBandGeo, MATS.wetWaterlineStoneMat);
        wetRing.position.y = -0.74;
        pedGrp.add(wetRing);

        if (wakeSlot < pierWakeAnchors.length) {
          pierWakeAnchors[wakeSlot].x = gx;
          pierWakeAnchors[wakeSlot].z = gz - 0.05;
          pierWakeAnchors[wakeSlot].radiusScale = 1.12;
          pierWakeAnchors[wakeSlot].yaw = 0;
          pierWakeAnchors[wakeSlot].active = true;
          wakeSlot++;
        }

        // 台座リング径 0.48m（管径 0.032m）へ引き締め
        var heroRing = new THREE.Mesh(
          new THREE.TorusGeometry(0.48, 0.032, 14, 32),
          MATS.pedestalGlowHeroMat
        );
        heroRing.rotation.x = Math.PI * 0.5;
        heroRing.position.y = 0.43;
        heroRing.visible = false;
        pedGrp.add(heroRing);

        var spikeRing = new THREE.Mesh(
          new THREE.TorusGeometry(0.53, 0.024, 12, 28),
          MATS.pedestalGlowSpikeMat
        );
        spikeRing.rotation.x = Math.PI * 0.5;
        spikeRing.position.y = 0.24;
        spikeRing.visible = false;
        pedGrp.add(spikeRing);

        var itemMesh = GeoBuilders.createGoalItemMesh(MATS, gDef.kind);
        itemMesh.position.y = 0.44;
        var itemAo = GeoBuilders.createContactAO(MATS, 0.33, 0.33);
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

      // 残りの航跡スロットも上流橋・川中岩で有効活用（計32基）
      var extraWakeCoords = [
        { x: -3.8 - 4.2, z: 43.2, s: 1.15, yaw: -0.22 },
        { x: -3.8 + 3.6, z: 41.6, s: 1.15, yaw: -0.22 },
        { x: -2.2, z: 29.5, s: 0.72, yaw: -0.10 },
        { x: 2.4, z: 26.8, s: 0.68, yaw: 0.0 }
      ];
      for (var ewi = 0; ewi < extraWakeCoords.length && wakeSlot < pierWakeAnchors.length; ewi++) {
        pierWakeAnchors[wakeSlot].x = extraWakeCoords[ewi].x;
        pierWakeAnchors[wakeSlot].z = extraWakeCoords[ewi].z;
        pierWakeAnchors[wakeSlot].radiusScale = extraWakeCoords[ewi].s;
        pierWakeAnchors[wakeSlot].yaw = extraWakeCoords[ewi].yaw;
        pierWakeAnchors[wakeSlot].active = true;
        wakeSlot++;
      }

      // 3-1-2. 主人公・トゲ玉の走行基準Yを +0.03m 同期（0.11 → 0.14）して新縦棒上面と完全接地
      var heroVisual = GeoBuilders.createHeroCharacter(MATS);
      var hx = colToWorldX(cfg.heroStart.col);
      heroVisual.root.position.set(hx, 0.14, cfg.heroStart.z);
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

      for (var s = 0; s < cfg.spikes.length; s++) {
        var sDef = cfg.spikes[s];
        var spVis = GeoBuilders.createComicalSpikeBall(MATS);
        var sx = colToWorldX(sDef.col);
        spVis.root.position.set(sx, 0.14, sDef.z);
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
    // プレイヤーによる横線描き足し＆スタート開放（完全維持）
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
      spawnBurst((xA + xB) * 0.5, 0.38 + archH * 0.5, z, span >= 2 ? 10 : 5);
      return true;
    }

    // -----------------------------------------------------------------------
    // ポインタ入力（レイキャスト平面 y=0.20m に同期・操作仕様完全維持）
    // -----------------------------------------------------------------------
    var raycaster = new THREE.Raycaster();
    var pointerNDC = new THREE.Vector2();
    var boardPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.20);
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

      var ringGeo = valid.ok ? validSocketRingGeo : invalidSocketRingGeo;
      var ringMat = valid.ok ? MATS.previewBridgeMat : MATS.socketInvalidCopperMat;
      var ringA = new THREE.Mesh(ringGeo, ringMat);
      ringA.position.set(xA, 0.23, z);
      var ringB = new THREE.Mesh(ringGeo, ringMat);
      ringB.position.set(xB, 0.23, z);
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
        buildRouteRibbonForEntity(hRoute, MATS.routePulseHeroMat, 0.050, 0.258, 0.0, true);
      }
      for (var s = 0; s < state.spikes.length; s++) {
        var sp = state.spikes[s];
        if (sp.finished) continue;
        var spRoute = previewCalc.routesById[sp.id];
        if (spRoute) {
          buildRouteRibbonForEntity(
            spRoute,
            MATS.routePulseSpikeMat,
            0.024,
            0.242,
            s % 2 === 0 ? 0.045 : -0.045,
            false
          );
        }
      }
      for (var g = 0; g < state.goalPedestals.length; g++) {
        var ped = state.goalPedestals[g];
        ped.heroRing.visible = previewCalc.targetedByHero === ped.col;
        ped.spikeRing.visible = !!previewCalc.targetedBySpikes[ped.col];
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
    // 物理・グラフ遷移ステップ更新（無変更で完全維持）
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
        spawnBurst(state.hero.x, 0.58 + state.hero.y, state.hero.z, 12);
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
          stageLanterns[state.maxUnlockedStage].firebox.material = MATS.washiLanternLitMat;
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
            festivalLanterns[fli].material = MATS.washiLanternLitMat;
          }
          for (var psi = 0; psi < petalStates.length; psi++) {
            petalStates[psi].celebrateT = 1.0;
          }
        }
        SoundEngine.playPrizeWin(isGrand);
      }
    }

    // -----------------------------------------------------------------------
    // 毎フレーム更新（2層水面フロー・非整数3波・水流80本・V字航跡32基・柳簾揺れ・光路UVスクロール）
    // -----------------------------------------------------------------------
    function updateSimulation(dt) {
      state.clockTime += dt;
      var ct = state.clockTime;

      // 3-2-2. 2層水面法線UVスクロール（非周期比で規則リピートを完全に消去）
      waterUniforms.uFlowOffsetA.value.y -= dt * 0.11;
      waterUniforms.uFlowOffsetA.value.x = Math.sin(ct * 0.23) * 0.024;
      waterUniforms.uFlowOffsetB.value.y -= dt * 0.185;
      waterUniforms.uFlowOffsetB.value.x = Math.cos(ct * 0.31) * 0.019;

      // 3-2-2. 岸際で振幅0に減衰するエンベロープ × 非整数周期3波合成（交差格子サイン波廃止）
      var waterNorm = waterGeo.attributes.normal;
      for (var wvi2 = 0; wvi2 < waterPos.count; wvi2++) {
        var b3 = wvi2 * 3;
        var lwxB = waterBaseLXZ[b3];
        var wzB = waterBaseLXZ[b3 + 2];
        var shoreEnv = smooth01((5.1 - Math.abs(lwxB)) / 2.2);

        var ph1 = wzB * 0.73 - ct * 2.35 + Math.sin(lwxB * 0.41) * 0.75;
        var ph2 = wzB * 1.49 - ct * 3.15 + lwxB * 0.27;
        var ph3 = wzB * 2.63 - ct * 4.10 - lwxB * 0.33;

        var wy =
          (0.016 * Math.sin(ph1) + 0.009 * Math.sin(ph2) + 0.005 * Math.cos(ph3)) * shoreEnv;
        waterPos.setY(wvi2, wy);

        var dwdx =
          (0.016 * Math.cos(ph1) * 0.3075 * Math.cos(lwxB * 0.41) +
            0.009 * 0.27 * Math.cos(ph2) +
            0.005 * 0.33 * Math.sin(ph3)) *
          shoreEnv;
        var dwdz =
          (0.016 * 0.73 * Math.cos(ph1) +
            0.009 * 1.49 * Math.cos(ph2) -
            0.005 * 2.63 * Math.sin(ph3)) *
          shoreEnv;
        var invWn = 1.0 / Math.sqrt(dwdx * dwdx + 1.0 + dwdz * dwdz);
        waterNorm.setXYZ(wvi2, -dwdx * invWn, invWn, -dwdz * invWn);
      }
      waterPos.needsUpdate = true;
      waterNorm.needsUpdate = true;

      // 3-2-3. 水流リボン80本（流心は速く、上流蛇行に沿って+Zへ流れる）
      for (var wsi2 = 0; wsi2 < waterStreakStates.length; wsi2++) {
        var wsObj = waterStreakStates[wsi2];
        wsObj.z += wsObj.speed * dt;
        if (wsObj.z > 62) wsObj.z = -14;
        var bendNow = upstreamBendX(wsObj.z);
        var bendNext = upstreamBendX(wsObj.z + 1.0);
        var streamYaw = Math.atan2(bendNext - bendNow, 1.0);

        dummy.position.set(
          wsObj.localX + bendNow + Math.sin(ct * 0.95 + wsObj.phase) * 0.07,
          -0.738,
          wsObj.z
        );
        dummy.rotation.set(0, streamYaw, 0);
        dummy.scale.set(
          wsObj.wScale * (0.9 + Math.sin(ct * 2.1 + wsObj.phase) * 0.14),
          1,
          wsObj.len
        );
        dummy.updateMatrix();
        waterStreaksInst.setMatrixAt(wsi2, dummy.matrix);
      }
      waterStreaksInst.instanceMatrix.needsUpdate = true;

      // 3-2-3. V字ケルビン航跡32基（foamWakeMask のUVを毎フレーム下流へスクロール）
      wakeUniforms.uWakeScroll.value += dt * 0.72;
      for (var pwi2 = 0; pwi2 < pierWakeAnchors.length; pwi2++) {
        var pw = pierWakeAnchors[pwi2];
        if (!pw.active) {
          dummy.position.set(0, -99, 0);
          dummy.scale.setScalar(0.001);
        } else {
          var pulseW = 1 + Math.sin(ct * 2.8 + pwi2 * 1.1) * 0.06;
          dummy.position.set(pw.x, -0.736, pw.z);
          dummy.rotation.set(0, pw.yaw || 0, 0);
          dummy.scale.set(pw.radiusScale * pulseW, 1, pw.radiusScale);
        }
        dummy.updateMatrix();
        pierWakesInst.setMatrixAt(pwi2, dummy.matrix);
      }
      pierWakesInst.instanceMatrix.needsUpdate = true;

      // 3-3-1. しだれ柳の柳簾カード240房のそよ風揺れ（±0.035 rad）
      for (var wci = 0; wci < willowCurtainAnchors.length; wci++) {
        var wca = willowCurtainAnchors[wci];
        var sway = Math.sin(ct * 1.45 + wca.phase) * 0.035;
        dummy.position.set(wca.x, wca.y, wca.z);
        dummy.rotation.set(sway * 0.6, wca.yaw, sway);
        dummy.scale.set(wca.sx, wca.sy, wca.sx);
        dummy.updateMatrix();
        willowCurtainInst.setMatrixAt(wci, dummy.matrix);
      }
      willowCurtainInst.instanceMatrix.needsUpdate = true;

      // 3-6-1. 左下前景の小丸提灯の微かな風揺れ
      fgLanternHolder.rotation.z = Math.sin(ct * 1.6) * 0.045;

      // 3-6-2. 川霧レイヤーの緩やかなたなびき
      for (var mli2 = 0; mli2 < riverMistLayers.length; mli2++) {
        var ml = riverMistLayers[mli2];
        ml.mesh.position.x = ml.baseX + Math.sin(ct * 0.18 + ml.phase) * 1.6;
      }

      // 上流木造水車の回転と水しぶき
      waterwheelRotor.rotation.x += dt * 0.65;
      for (var msi2 = 0; msi2 < millSplashPuffs.length; msi2++) {
        var spM = millSplashPuffs[msi2];
        var spScale = 0.78 + Math.sin(ct * 6.5 + msi2 * 1.4) * 0.28;
        spM.scale.set(spScale, spScale, 1);
      }

      // ドラッグ中プレビュー接合ソケットリング脈動
      if (state.previewSocketRings.length > 0) {
        var ringPulse = 1 + Math.sin(ct * 7.5) * 0.16;
        for (var psr = 0; psr < state.previewSocketRings.length; psr++) {
          state.previewSocketRings[psr].scale.setScalar(ringPulse);
        }
      }

      // 浮遊花びら更新（上流蛇行に沿って+Zへ）
      for (var pi2 = 0; pi2 < petalStates.length; pi2++) {
        var ps = petalStates[pi2];
        ps.z += ps.speed * dt;
        ps.rot += dt * 1.4;
        if (ps.z > 46) ps.z = -12;
        if (ps.celebrateT > 0) {
          ps.celebrateT = Math.max(0, ps.celebrateT - dt * 0.35);
        }
        var py =
          -0.725 +
          (ps.celebrateT > 0
            ? Math.sin(ps.celebrateT * Math.PI) * (2.2 + (pi2 % 5) * 0.45)
            : 0);
        var pxPetal = ps.localX + upstreamBendX(ps.z) + Math.sin(ct + pi2) * 0.12;
        dummy.position.set(pxPetal, py, ps.z);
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

      // 景品屋台・木桶への放物線移送アニメーション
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

      // 小型発進ゲートと導入ガイドの脈動
      if (state.startGateDropSub) {
        var targetGateY = state.phase === 'READY_GATE' ? 0.03 : -0.36;
        state.startGateDropSub.position.y +=
          (targetGateY - state.startGateDropSub.position.y) * Math.min(1, dt * 8);
      }
      if (state.invitePulseBeam && state.invitePulseBeam.visible) {
        var sPulse = 0.92 + Math.sin(ct * 4.2) * 0.1;
        state.invitePulseBeam.scale.set(1, sPulse, 1);
      }

      // 3-1-4. ゴール台座景品（非ターゲット台座の回転は 0.25 rad/s に抑制、ターゲットのみ軽快バウンス）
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
            ped.itemMesh.rotation.y += dt * (ped.isHeroTarget ? 1.8 : 0.25);
          }
        }
      }

      // 3-1-3. 予測ルートチューブのUV進行方向スクロール＆発光脈動
      if (MATS.routePulseHeroMat.map) {
        MATS.routePulseHeroMat.map.offset.x -= dt * 1.45;
      }
      MATS.routePulseHeroMat.emissiveIntensity = 0.62 + Math.sin(ct * 4.8) * 0.18;

      // ---------------------------------------------------------------------
      // FLOWING フェーズ中のグラフ歩行・連鎖・衝突判定（論理座標・閾値完全維持）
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
                loomResonanceOrbs[state.resonanceCount].material = MATS.washiLanternLitMat;
                state.resonanceCount++;
              }
              SoundEngine.playJunkSmash();
              spawnBurst(colToWorldX(sp.col), 0.72, state.config.boardLength + 0.82, 10);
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

        state.hero.visual.root.position.set(state.hero.x, 0.14 + state.hero.y, state.hero.z);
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
          spk.visual.root.position.set(spk.x, 0.14 + spk.y, spk.z);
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

        // 主人公 vs トゲ玉の真の3D衝突判定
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
            0.44,
            state.config.boardLength + 0.82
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
      // 3-5-1. 透視投影カメラ追従と斜め横前方低め斜光 (-22, 13.5, camFocusZ + 4.5) 追従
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

      sunLight.position.set(-22, 13.5, state.camFocusZ + 4.5);
      sunLight.target.position.set(0, 0, state.camFocusZ + 2.5);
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
