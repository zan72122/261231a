/**
 * app.js
 * Three.js 真の3D実装：山盛り麻辣湯と会計の戦慄
 * - 独立状態表モジュール MalatangStateTable (stateTable.js) 駆動
 * - プロシージャルPBRテクスチャモジュール MalatangTextures (textures.js) 駆動
 * - 文字・数字・記号・看板 完全不使用／グロテスク・寄生虫表現 完全不使用／タップ＆ドラッグ操作のみ
 */
(function () {
  'use strict';

  var ST = window.MalatangStateTable;
  function lerpVal(a, b, t) { return a + (b - a) * t; }
  var TX = window.MalatangTextures;

  // ============================================================================
  // 1. WebAudio プロシージャル効果音シンセサイザー（外部音源不使用・初回操作で起動）
  // ============================================================================
  var SoundFX = (function () {
    var actx = null;

    function ensureAudio() {
      if (!actx) {
        var Ctor = window.AudioContext || window.webkitAudioContext;
        if (Ctor) {
          try {
            actx = new Ctor();
          } catch (_e) {
            actx = null;
          }
        }
      }
      if (actx && actx.state === 'suspended') {
        actx.resume().catch(function () {});
      }
      return actx;
    }

    function playPlop(isHeavy, massRatio) {
      var c = ensureAudio();
      if (!c) return;
      var now = c.currentTime;
      var osc = c.createOscillator();
      var gain = c.createGain();
      osc.type = isHeavy ? 'triangle' : 'sine';
      var baseF = isHeavy ? Math.max(95, 185 - massRatio * 55) : Math.max(210, 340 - massRatio * 40);
      osc.frequency.setValueAtTime(baseF * 0.78, now);
      osc.frequency.exponentialRampToValueAtTime(baseF * 1.45, now + 0.055);
      osc.frequency.exponentialRampToValueAtTime(baseF * 0.62, now + 0.14);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(isHeavy ? 0.20 : 0.14, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(now);
      osc.stop(now + 0.16);
    }

    function playMissThud() {
      var c = ensureAudio();
      if (!c) return;
      var now = c.currentTime;
      var osc = c.createOscillator();
      var gain = c.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(58, now + 0.12);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(now);
      osc.stop(now + 0.14);
    }

    function playSlideBowl() {
      var c = ensureAudio();
      if (!c) return;
      var now = c.currentTime;
      var osc = c.createOscillator();
      var gain = c.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(330, now + 0.14);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.09, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(now);
      osc.stop(now + 0.17);
    }

    function playScaleClunk(mass) {
      var c = ensureAudio();
      if (!c) return;
      var now = c.currentTime;
      var osc = c.createOscillator();
      var gain = c.createGain();
      osc.type = 'triangle';
      var f = Math.max(72, 145 - mass * 1.4);
      osc.frequency.setValueAtTime(f * 1.5, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.55, now + 0.24);
      gain.gain.setValueAtTime(0.22, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(now);
      osc.stop(now + 0.27);
    }

    function playCoinClink(coinIndex) {
      var c = ensureAudio();
      if (!c) return;
      var now = c.currentTime;
      var osc1 = c.createOscillator();
      var osc2 = c.createOscillator();
      var gain = c.createGain();
      var pitchBoost = Math.min(620, coinIndex * 6.5);
      osc1.type = 'sine';
      osc2.type = 'triangle';
      osc1.frequency.setValueAtTime(1320 + pitchBoost, now);
      osc2.frequency.setValueAtTime(2680 + pitchBoost * 1.35, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.085, now + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(c.destination);
      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + 0.10);
      osc2.stop(now + 0.10);
    }

    function playCollapseCrash() {
      var c = ensureAudio();
      if (!c) return;
      var now = c.currentTime;
      for (var i = 0; i < 5; i++) {
        var osc = c.createOscillator();
        var g = c.createGain();
        osc.type = i % 2 === 0 ? 'sawtooth' : 'triangle';
        var t0 = now + i * 0.055;
        osc.frequency.setValueAtTime(210 - i * 26, t0);
        osc.frequency.exponentialRampToValueAtTime(52, t0 + 0.18);
        g.gain.setValueAtTime(0.14, t0);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.19);
        osc.connect(g);
        g.connect(c.destination);
        osc.start(t0);
        osc.stop(t0 + 0.20);
      }
    }

    function playSoupFinish(isDread) {
      var c = ensureAudio();
      if (!c) return;
      var now = c.currentTime;
      var freqs = isDread ? [146.8, 155.6, 207.6] : [392.0, 493.9, 587.3];
      for (var i = 0; i < freqs.length; i++) {
        var osc = c.createOscillator();
        var g = c.createGain();
        osc.type = isDread ? 'sawtooth' : 'sine';
        osc.frequency.setValueAtTime(freqs[i], now + i * 0.05);
        g.gain.setValueAtTime(0.001, now + i * 0.05);
        g.gain.linearRampToValueAtTime(isDread ? 0.08 : 0.10, now + i * 0.05 + 0.03);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
        osc.connect(g);
        g.connect(c.destination);
        osc.start(now + i * 0.05);
        osc.stop(now + 0.68);
      }
    }

    return {
      ensureAudio: ensureAudio,
      playPlop: playPlop,
      playMissThud: playMissThud,
      playSlideBowl: playSlideBowl,
      playScaleClunk: playScaleClunk,
      playCoinClink: playCoinClink,
      playCollapseCrash: playCollapseCrash,
      playSoupFinish: playSoupFinish
    };
  })();

  // ============================================================================
  // 2. 全マテリアル一括生成（全33マテリアルにプロシージャルテクスチャ適用＆名前付与）
  //    ※ファイル末尾コメントの対応表と1対1で完全一致
  // ============================================================================
  function createAllMaterials(tex) {
    function stdMat(name, set, opts) {
      var cfg = Object.assign(
        {
          map: set.map,
          bumpMap: set.bumpMap,
          bumpScale: 0.025,
          roughnessMap: set.roughnessMap,
          roughness: 0.7,
          metalness: 0.05
        },
        opts || {}
      );
      var m = new THREE.MeshStandardMaterial(cfg);
      m.name = name;
      return m;
    }

    var mats = {
      MAT_FLOOR_TERRAZZO: stdMat('MAT_FLOOR_TERRAZZO', tex.floorTerrazzo, { roughness: 0.58, metalness: 0.06, bumpScale: 0.032 }),
      MAT_WOOD_WALNUT: stdMat('MAT_WOOD_WALNUT', tex.woodWalnut, { roughness: 0.42, metalness: 0.06, bumpScale: 0.028 }),
      MAT_WOOD_BAMBOO: stdMat('MAT_WOOD_BAMBOO', tex.woodBamboo, { roughness: 0.50, metalness: 0.04, bumpScale: 0.022 }),
      MAT_WALL_BRICK: stdMat('MAT_WALL_BRICK', tex.wallBrick, { roughness: 0.84, metalness: 0.03, bumpScale: 0.055 }),
      MAT_FABRIC_APRON: stdMat('MAT_FABRIC_APRON', tex.fabricApron, { roughness: 0.86, metalness: 0.02, bumpScale: 0.030 }),
      MAT_FABRIC_TUNIC: stdMat('MAT_FABRIC_TUNIC', tex.fabricTunic, { roughness: 0.84, metalness: 0.02, bumpScale: 0.028 }),
      MAT_FABRIC_MAT: stdMat('MAT_FABRIC_MAT', tex.fabricMat, { roughness: 0.88, metalness: 0.02, bumpScale: 0.032 }),
      MAT_FABRIC_LANTERN: stdMat('MAT_FABRIC_LANTERN', tex.fabricLantern, {
        roughness: 0.55,
        metalness: 0.02,
        bumpScale: 0.018,
        emissive: new THREE.Color(0xd94e1f),
        emissiveMap: tex.fabricLantern.map,
        emissiveIntensity: 0.72
      }),
      MAT_METAL_STAINLESS: stdMat('MAT_METAL_STAINLESS', tex.metalStainless, { roughness: 0.28, metalness: 0.84, bumpScale: 0.014 }),
      MAT_METAL_BRASS: stdMat('MAT_METAL_BRASS', tex.metalBrass, { roughness: 0.30, metalness: 0.86, bumpScale: 0.018 }),
      MAT_METAL_GOLD_COIN: stdMat('MAT_METAL_GOLD_COIN', tex.metalGoldCoin, { roughness: 0.24, metalness: 0.90, bumpScale: 0.026 }),
      MAT_METAL_COPPER: stdMat('MAT_METAL_COPPER', tex.metalCopper, { roughness: 0.32, metalness: 0.85, bumpScale: 0.032 }),
      MAT_CERAMIC_MAIN_BOWL: stdMat('MAT_CERAMIC_MAIN_BOWL', tex.ceramicMainBowl, { roughness: 0.22, metalness: 0.08, bumpScale: 0.016 }),
      MAT_CERAMIC_IVORY: stdMat('MAT_CERAMIC_IVORY', tex.ceramicIvory, { roughness: 0.24, metalness: 0.06, bumpScale: 0.014 }),
      MAT_LIQUID_SPICY_SOUP: stdMat('MAT_LIQUID_SPICY_SOUP', tex.liquidSpicySoup, {
        roughness: 0.14,
        metalness: 0.08,
        bumpScale: 0.022,
        transparent: true,
        opacity: 0.95
      }),
      MAT_LIQUID_CHILLED_ICE: stdMat('MAT_LIQUID_CHILLED_ICE', tex.liquidChilledIce, {
        roughness: 0.16,
        metalness: 0.10,
        bumpScale: 0.034,
        transparent: true,
        opacity: 0.88
      }),
      MAT_ORGANIC_LEAF: stdMat('MAT_ORGANIC_LEAF', tex.organicLeaf, { roughness: 0.48, metalness: 0.03, bumpScale: 0.026 }),
      MAT_ORGANIC_STALK: stdMat('MAT_ORGANIC_STALK', tex.organicStalk, { roughness: 0.40, metalness: 0.03, bumpScale: 0.020 }),
      MAT_ORGANIC_CABBAGE: stdMat('MAT_ORGANIC_CABBAGE', tex.organicCabbage, { roughness: 0.52, metalness: 0.03, bumpScale: 0.035 }),
      MAT_ORGANIC_MUSHROOM: stdMat('MAT_ORGANIC_MUSHROOM', tex.organicMushroom, { roughness: 0.60, metalness: 0.02, bumpScale: 0.028 }),
      MAT_ORGANIC_LOTUS_TOFU: stdMat('MAT_ORGANIC_LOTUS_TOFU', tex.organicLotusTofu, { roughness: 0.54, metalness: 0.02, bumpScale: 0.024 }),
      MAT_ORGANIC_NOODLE_GLASS: stdMat('MAT_ORGANIC_NOODLE_GLASS', tex.organicNoodleGlass, {
        roughness: 0.20,
        metalness: 0.06,
        bumpScale: 0.022,
        transparent: true,
        opacity: 0.88
      }),
      MAT_ORGANIC_NOODLE_GOLD: stdMat('MAT_ORGANIC_NOODLE_GOLD', tex.organicNoodleGold, { roughness: 0.40, metalness: 0.04, bumpScale: 0.026 }),
      MAT_ORGANIC_MEAT: stdMat('MAT_ORGANIC_MEAT', tex.organicMeat, { roughness: 0.38, metalness: 0.04, bumpScale: 0.024 }),
      MAT_ORGANIC_MEATBALL: stdMat('MAT_ORGANIC_MEATBALL', tex.organicMeatball, { roughness: 0.48, metalness: 0.04, bumpScale: 0.036 }),
      MAT_ORGANIC_SHRIMP: stdMat('MAT_ORGANIC_SHRIMP', tex.organicShrimp, { roughness: 0.32, metalness: 0.05, bumpScale: 0.024 }),
      MAT_ORGANIC_YUBA: stdMat('MAT_ORGANIC_YUBA', tex.organicYuba, { roughness: 0.46, metalness: 0.03, bumpScale: 0.028 }),
      MAT_PROTAGONIST_SKIN: stdMat('MAT_PROTAGONIST_SKIN', tex.organicSkin, {
        color: new THREE.Color(0xffceb4),
        roughness: 0.56,
        metalness: 0.02,
        bumpScale: 0.010
      }),
      MAT_PROTAGONIST_HAIR: stdMat('MAT_PROTAGONIST_HAIR', tex.woodWalnut, {
        color: new THREE.Color(0x36282e),
        roughness: 0.62,
        metalness: 0.05,
        bumpScale: 0.016
      }),
      MAT_PROTAGONIST_EYE_WHITE: stdMat('MAT_PROTAGONIST_EYE_WHITE', tex.liquidChilledIce, {
        color: new THREE.Color(0xf4faff),
        roughness: 0.14,
        metalness: 0.08,
        bumpScale: 0.008
      })
    };

    var skyMat = new THREE.MeshBasicMaterial({
      map: tex.skyGradientMap,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false
    });
    skyMat.name = 'MAT_SKY_GRADIENT';
    mats.MAT_SKY_GRADIENT = skyMat;

    var aoMat = new THREE.MeshBasicMaterial({
      map: tex.contactAOMap,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });
    aoMat.name = 'MAT_CONTACT_AO';
    mats.MAT_CONTACT_AO = aoMat;

    var steamMat = new THREE.MeshBasicMaterial({
      map: tex.steamPuffMap,
      transparent: true,
      opacity: 0.34,
      depthWrite: false
    });
    steamMat.name = 'MAT_STEAM_PUFF';
    mats.MAT_STEAM_PUFF = steamMat;

    return mats;
  }

  // ============================================================================
  // 3. 滑らかな面取り・回転体・曲面ジオメトリビルダー群（素の直方体・低分割球の排除）
  // ============================================================================
  function createRoundedRectShape(w, h, r) {
    var s = new THREE.Shape();
    var hw = w * 0.5;
    var hh = h * 0.5;
    var cr = Math.min(r, hw * 0.48, hh * 0.48);
    s.moveTo(-hw + cr, -hh);
    s.lineTo(hw - cr, -hh);
    s.quadraticCurveTo(hw, -hh, hw, -hh + cr);
    s.lineTo(hw, hh - cr);
    s.quadraticCurveTo(hw, hh, hw - cr, hh);
    s.lineTo(-hw + cr, hh);
    s.quadraticCurveTo(-hw, hh, -hw, hh - cr);
    s.lineTo(-hw, -hh + cr);
    s.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);
    return s;
  }

  function createBeveledSlabGeometry(width, height, depth, cornerRadius, bevelSize) {
    var b = bevelSize || Math.min(0.025, Math.min(width, height, depth) * 0.16);
    var innerW = Math.max(0.02, width - b * 2);
    var innerD = Math.max(0.02, depth - b * 2);
    var extrudeLen = Math.max(0.01, height - b * 2);
    var shape = createRoundedRectShape(innerW, innerD, cornerRadius || b * 1.5);
    var geo = new THREE.ExtrudeGeometry(shape, {
      depth: extrudeLen,
      bevelEnabled: true,
      bevelSegments: 4,
      steps: 1,
      bevelSize: b,
      bevelThickness: b,
      curveSegments: 12
    });
    geo.rotateX(-Math.PI * 0.5);
    geo.computeBoundingBox();
    var bb = geo.boundingBox;
    geo.translate(
      -(bb.min.x + bb.max.x) * 0.5,
      -(bb.min.y + bb.max.y) * 0.5,
      -(bb.min.z + bb.max.z) * 0.5
    );
    return geo;
  }

  /**
   * 肉スライスや湯葉のための厚み付き3D波打ちリボン多様体ジオメトリ
   */
  function createWavyRibbonGeometry(len, wid, thick, waveCount, waveAmp, segsX) {
    var nx = segsX || 24;
    var nz = 6;
    var positions = [];
    var uvs = [];
    var indices = [];

    function pushGrid(ySign) {
      var baseIdx = positions.length / 3;
      for (var iz = 0; iz <= nz; iz++) {
        var vz = iz / nz;
        var z = (vz - 0.5) * wid;
        for (var ix = 0; ix <= nx; ix++) {
          var ux = ix / nx;
          var x = (ux - 0.5) * len;
          var wave = Math.sin(ux * Math.PI * 2 * waveCount + vz * 0.8) * waveAmp;
          var arch = Math.sin(ux * Math.PI) * (waveAmp * 0.45);
          var y = wave + arch + ySign * (thick * 0.5);
          positions.push(x, y, z);
          uvs.push(ux, vz);
        }
      }
      return baseIdx;
    }

    var topBase = pushGrid(1);
    var botBase = pushGrid(-1);
    var rowStride = nx + 1;

    for (var iz = 0; iz < nz; iz++) {
      for (var ix = 0; ix < nx; ix++) {
        var a = topBase + iz * rowStride + ix;
        var b = a + 1;
        var c = a + rowStride;
        var d = c + 1;
        indices.push(a, c, b, b, c, d);

        var ba = botBase + iz * rowStride + ix;
        var bb = ba + 1;
        var bc = ba + rowStride;
        var bd = bc + 1;
        indices.push(ba, bb, bc, bb, bd, bc);
      }
    }

    // 側面の縫い合わせ
    for (var ix2 = 0; ix2 < nx; ix2++) {
      var t0 = topBase + ix2;
      var t1 = t0 + 1;
      var b0 = botBase + ix2;
      var b1 = b0 + 1;
      indices.push(t0, t1, b0, t1, b1, b0);

      var tz0 = topBase + nz * rowStride + ix2;
      var tz1 = tz0 + 1;
      var bz0 = botBase + nz * rowStride + ix2;
      var bz1 = bz0 + 1;
      indices.push(tz0, bz0, tz1, tz1, bz0, bz1);
    }
    for (var iz2 = 0; iz2 < nz; iz2++) {
      var lt0 = topBase + iz2 * rowStride;
      var lt1 = lt0 + rowStride;
      var lb0 = botBase + iz2 * rowStride;
      var lb1 = lb0 + rowStride;
      indices.push(lt0, lb0, lt1, lt1, lb0, lb1);

      var rt0 = topBase + iz2 * rowStride + nx;
      var rt1 = rt0 + rowStride;
      var rb0 = botBase + iz2 * rowStride + nx;
      var rb1 = rb0 + rowStride;
      indices.push(rt0, rt1, rb0, rt1, rb1, rb0);
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * 回転体による主役お椀ジオメトリ（高台付き・48分割滑らか断面）
   */
  function createCeramicBowlGroup(mats, isMainBowl, scaleFactor) {
    var s = scaleFactor || 1.0;
    var group = new THREE.Group();

    var outerPts = [
      new THREE.Vector2(0.00 * s, 0.00 * s),
      new THREE.Vector2(0.32 * s, 0.00 * s),
      new THREE.Vector2(0.33 * s, 0.06 * s),
      new THREE.Vector2(0.37 * s, 0.10 * s),
      new THREE.Vector2(0.54 * s, 0.22 * s),
      new THREE.Vector2(0.68 * s, 0.38 * s),
      new THREE.Vector2(0.75 * s, 0.52 * s),
      new THREE.Vector2(0.76 * s, 0.55 * s),
      new THREE.Vector2(0.72 * s, 0.55 * s)
    ];
    var innerPts = [
      new THREE.Vector2(0.72 * s, 0.55 * s),
      new THREE.Vector2(0.63 * s, 0.38 * s),
      new THREE.Vector2(0.48 * s, 0.22 * s),
      new THREE.Vector2(0.28 * s, 0.10 * s),
      new THREE.Vector2(0.00 * s, 0.08 * s)
    ];

    var outerGeo = new THREE.LatheGeometry(outerPts, 48);
    var innerGeo = new THREE.LatheGeometry(innerPts, 48);

    var outerMesh = new THREE.Mesh(outerGeo, isMainBowl ? mats.MAT_CERAMIC_MAIN_BOWL : mats.MAT_CERAMIC_IVORY);
    var innerMesh = new THREE.Mesh(innerGeo, mats.MAT_CERAMIC_IVORY);
    outerMesh.castShadow = true;
    outerMesh.receiveShadow = true;
    innerMesh.receiveShadow = true;

    group.add(outerMesh);
    group.add(innerMesh);
    return group;
  }

  /**
   * 11種具材の専用3Dメッシュ生成ファクトリ（キャッシュした高分割ジオメトリを使用）
   */
  function createIngredientMeshFactory(mats) {
    var cache = {};

    // レンコン穴あき輪切りジオメトリ
    (function buildLotusGeo() {
      var lotusShape = new THREE.Shape();
      lotusShape.absarc(0, 0, 0.155, 0, Math.PI * 2, false);
      var centerHole = new THREE.Path();
      centerHole.absarc(0, 0, 0.024, 0, Math.PI * 2, true);
      lotusShape.holes.push(centerHole);
      for (var h = 0; h < 7; h++) {
        var ang = (h / 7) * Math.PI * 2;
        var hole = new THREE.Path();
        hole.absarc(Math.cos(ang) * 0.086, Math.sin(ang) * 0.086, 0.021, 0, Math.PI * 2, true);
        lotusShape.holes.push(hole);
      }
      var geo = new THREE.ExtrudeGeometry(lotusShape, {
        depth: 0.032,
        bevelEnabled: true,
        bevelSegments: 3,
        bevelSize: 0.008,
        bevelThickness: 0.008,
        curveSegments: 24
      });
      geo.rotateX(-Math.PI * 0.5);
      cache.renkonGeo = geo;
    })();

    // 豆腐面取りブロック
    cache.tofuGeo = createBeveledSlabGeometry(0.22, 0.13, 0.20, 0.032, 0.024);

    // きのこ（椎茸傘＋軸）
    (function buildMushroomGeo() {
      var capPts = [
        new THREE.Vector2(0.00, 0.11),
        new THREE.Vector2(0.08, 0.105),
        new THREE.Vector2(0.145, 0.075),
        new THREE.Vector2(0.165, 0.035),
        new THREE.Vector2(0.145, 0.015),
        new THREE.Vector2(0.05, 0.025),
        new THREE.Vector2(0.00, 0.025)
      ];
      cache.mushroomCapGeo = new THREE.LatheGeometry(capPts, 32);
      // 上面からのUV投影にして十字飾り切り模様を傘中央に綺麗に出す
      var pos = cache.mushroomCapGeo.attributes.position;
      var uv = cache.mushroomCapGeo.attributes.uv;
      for (var i = 0; i < pos.count; i++) {
        uv.setXY(i, 0.5 + pos.getX(i) * 2.6, 0.5 + pos.getZ(i) * 2.6);
      }
      uv.needsUpdate = true;

      var stemPts = [
        new THREE.Vector2(0.00, -0.055),
        new THREE.Vector2(0.036, -0.05),
        new THREE.Vector2(0.032, 0.03),
        new THREE.Vector2(0.00, 0.03)
      ];
      cache.mushroomStemGeo = new THREE.LatheGeometry(stemPts, 20);
    })();

    // 手ごね肉団子（有機凹凸付き高分割球）
    (function buildMeatballGeo() {
      var geo = new THREE.SphereGeometry(0.112, 28, 22);
      var pos = geo.attributes.position;
      for (var i = 0; i < pos.count; i++) {
        var x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        var bump = 1.0 + 0.06 * Math.sin(x * 32 + y * 24) * Math.cos(z * 28 - x * 18);
        pos.setXYZ(i, x * bump, y * bump * 0.94, z * bump);
      }
      geo.computeVertexNormals();
      cache.meatballGeo = geo;
    })();

    // 薄切り肉＆湯葉リボン
    cache.meatRibbonGeo = createWavyRibbonGeometry(0.34, 0.18, 0.026, 2.5, 0.032, 26);
    cache.yubaRibbonGeo = createWavyRibbonGeometry(0.30, 0.16, 0.024, 3.0, 0.028, 24);

    // 春雨＆中華麺ループ束
    (function buildNoodleGeos() {
      function makeLoopGeo(radius, waviness, tubeR, loops) {
        var pts = [];
        var steps = 44;
        for (var i = 0; i < steps; i++) {
          var t = (i / steps) * Math.PI * 2;
          var r = radius * (0.82 + 0.24 * Math.sin(t * loops));
          pts.push(
            new THREE.Vector3(
              Math.cos(t) * r,
              Math.sin(t * (loops + 2)) * waviness,
              Math.sin(t) * r * 0.82
            )
          );
        }
        var curve = new THREE.CatmullRomCurve3(pts, true);
        return new THREE.TubeGeometry(curve, 52, tubeR, 10, true);
      }
      cache.harusameGeoA = makeLoopGeo(0.15, 0.032, 0.015, 3);
      cache.harusameGeoB = makeLoopGeo(0.11, 0.038, 0.014, 4);
      cache.chukamenGeoA = makeLoopGeo(0.16, 0.036, 0.021, 5);
      cache.chukamenGeoB = makeLoopGeo(0.11, 0.042, 0.020, 4);
    })();

    // 青菜・白菜・エビ
    (function buildBotanicalAndShrimpGeos() {
      var stalkCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.12, -0.01, 0),
        new THREE.Vector3(-0.03, 0.02, 0.01),
        new THREE.Vector3(0.06, 0.05, 0)
      ]);
      cache.bokStalkGeo = new THREE.TubeGeometry(stalkCurve, 18, 0.028, 12, false);

      var leafGeo = new THREE.SphereGeometry(0.11, 20, 16);
      leafGeo.scale(1.25, 0.22, 0.82);
      cache.bokLeafGeo = leafGeo;

      var cabGeo = new THREE.SphereGeometry(0.13, 22, 18);
      var cPos = cabGeo.attributes.position;
      for (var i = 0; i < cPos.count; i++) {
        var cx = cPos.getX(i), cy = cPos.getY(i), cz = cPos.getZ(i);
        var cr = 1 + 0.12 * Math.sin(cx * 36) * Math.sin(cz * 36);
        cPos.setXYZ(i, cx * 1.25 * cr, cy * 0.55 * cr, cz * 0.95 * cr);
      }
      cabGeo.computeVertexNormals();
      cache.cabbageTopGeo = cabGeo;

      // エビのC字カーブ胴体
      var shrimpPts = [];
      for (var s = 0; s <= 14; s++) {
        var st = s / 14;
        var ang = st * Math.PI * 1.28;
        var rad = 0.11 - st * 0.035;
        shrimpPts.push(new THREE.Vector3(Math.cos(ang) * rad, Math.sin(st * Math.PI) * 0.02, Math.sin(ang) * rad));
      }
      var shrimpCurve = new THREE.CatmullRomCurve3(shrimpPts, false);
      var shrimpBody = new THREE.TubeGeometry(shrimpCurve, 28, 0.036, 14, false);
      // 尻尾側を細くテーパー変形
      var sPos = shrimpBody.attributes.position;
      var sUv = shrimpBody.attributes.uv;
      for (var k = 0; k < sPos.count; k++) {
        var u = sUv.getX(k);
        var center = shrimpCurve.getPointAt(Math.min(1, Math.max(0, u)));
        var taper = 1.0 - u * 0.58;
        sPos.setXYZ(
          k,
          center.x + (sPos.getX(k) - center.x) * taper,
          center.y + (sPos.getY(k) - center.y) * taper,
          center.z + (sPos.getZ(k) - center.z) * taper
        );
      }
      shrimpBody.computeVertexNormals();
      cache.shrimpBodyGeo = shrimpBody;

      var tailFin = new THREE.SphereGeometry(0.036, 14, 10);
      tailFin.scale(1.4, 0.22, 0.65);
      cache.shrimpTailGeo = tailFin;
    })();

    return function buildIngredient(id) {
      var g = new THREE.Group();
      if (id === 'qingcai') {
        for (var i = 0; i < 2; i++) {
          var sub = new THREE.Group();
          var stalk = new THREE.Mesh(cache.bokStalkGeo, mats.MAT_ORGANIC_STALK);
          var leaf = new THREE.Mesh(cache.bokLeafGeo, mats.MAT_ORGANIC_LEAF);
          leaf.position.set(0.12, 0.06, 0);
          leaf.rotation.z = 0.22;
          stalk.castShadow = true;
          leaf.castShadow = true;
          leaf.receiveShadow = true;
          sub.add(stalk, leaf);
          sub.rotation.y = i * 0.55 - 0.25;
          sub.position.z = (i - 0.5) * 0.055;
          g.add(sub);
        }
      } else if (id === 'hakusai') {
        var base = new THREE.Mesh(cache.bokStalkGeo, mats.MAT_ORGANIC_STALK);
        base.scale.set(1.2, 1.35, 1.9);
        base.position.set(-0.03, -0.01, 0);
        var crown = new THREE.Mesh(cache.cabbageTopGeo, mats.MAT_ORGANIC_CABBAGE);
        crown.position.set(0.07, 0.03, 0);
        base.castShadow = true;
        crown.castShadow = true;
        crown.receiveShadow = true;
        g.add(base, crown);
      } else if (id === 'kinoko') {
        var cap = new THREE.Mesh(cache.mushroomCapGeo, mats.MAT_ORGANIC_MUSHROOM);
        var stem = new THREE.Mesh(cache.mushroomStemGeo, mats.MAT_ORGANIC_STALK);
        cap.castShadow = true;
        cap.receiveShadow = true;
        stem.castShadow = true;
        g.add(cap, stem);
      } else if (id === 'renkon') {
        var lotus = new THREE.Mesh(cache.renkonGeo, mats.MAT_ORGANIC_LOTUS_TOFU);
        lotus.castShadow = true;
        lotus.receiveShadow = true;
        g.add(lotus);
      } else if (id === 'tofu') {
        var tofu = new THREE.Mesh(cache.tofuGeo, mats.MAT_ORGANIC_LOTUS_TOFU);
        tofu.castShadow = true;
        tofu.receiveShadow = true;
        g.add(tofu);
      } else if (id === 'harusame') {
        var h1 = new THREE.Mesh(cache.harusameGeoA, mats.MAT_ORGANIC_NOODLE_GLASS);
        var h2 = new THREE.Mesh(cache.harusameGeoB, mats.MAT_ORGANIC_NOODLE_GLASS);
        h2.rotation.y = 1.1;
        h2.position.y = 0.025;
        h1.castShadow = true;
        h2.castShadow = true;
        g.add(h1, h2);
      } else if (id === 'chukamen') {
        var c1 = new THREE.Mesh(cache.chukamenGeoA, mats.MAT_ORGANIC_NOODLE_GOLD);
        var c2 = new THREE.Mesh(cache.chukamenGeoB, mats.MAT_ORGANIC_NOODLE_GOLD);
        c2.rotation.y = 0.9;
        c2.position.y = 0.03;
        c1.castShadow = true;
        c2.castShadow = true;
        c1.receiveShadow = true;
        g.add(c1, c2);
      } else if (id === 'sliced_meat') {
        var m1 = new THREE.Mesh(cache.meatRibbonGeo, mats.MAT_ORGANIC_MEAT);
        var m2 = new THREE.Mesh(cache.meatRibbonGeo, mats.MAT_ORGANIC_MEAT);
        m2.rotation.y = 0.42;
        m2.position.set(0.02, 0.028, 0.02);
        m2.scale.set(0.88, 1, 0.88);
        m1.castShadow = true;
        m2.castShadow = true;
        m1.receiveShadow = true;
        g.add(m1, m2);
      } else if (id === 'meatball') {
        var mb = new THREE.Mesh(cache.meatballGeo, mats.MAT_ORGANIC_MEATBALL);
        mb.castShadow = true;
        mb.receiveShadow = true;
        g.add(mb);
      } else if (id === 'shrimp') {
        var sb = new THREE.Mesh(cache.shrimpBodyGeo, mats.MAT_ORGANIC_SHRIMP);
        var st1 = new THREE.Mesh(cache.shrimpTailGeo, mats.MAT_ORGANIC_MEAT);
        var st2 = new THREE.Mesh(cache.shrimpTailGeo, mats.MAT_ORGANIC_MEAT);
        st1.position.set(-0.055, 0.005, -0.055);
        st1.rotation.y = 0.45;
        st2.position.set(-0.048, 0.008, -0.068);
        st2.rotation.y = -0.35;
        sb.castShadow = true;
        sb.receiveShadow = true;
        g.add(sb, st1, st2);
      } else if (id === 'yuba') {
        var y1 = new THREE.Mesh(cache.yubaRibbonGeo, mats.MAT_ORGANIC_YUBA);
        var y2 = new THREE.Mesh(cache.yubaRibbonGeo, mats.MAT_ORGANIC_YUBA);
        y2.rotation.y = 1.15;
        y2.position.y = 0.024;
        y1.castShadow = true;
        y2.castShadow = true;
        y1.receiveShadow = true;
        g.add(y1, y2);
      }
      g.userData.ingredientId = id;
      return g;
    };
  }

  // ============================================================================
  // 4. 主人公3Dキャラクターリグ（取る快感の笑顔 ⇔ 会計で青ざめ冷や汗激震 ⇔ 崩落時頭抱え）
  // ============================================================================
  function createProtagonistRig(mats) {
    var root = new THREE.Group();

    var bodyPivot = new THREE.Group();
    root.add(bodyPivot);

    // 胴体（紺色シャツ＋臙脂エプロン、回転体で滑らかなシルエット）
    var torsoPts = [
      new THREE.Vector2(0.00, 0.00),
      new THREE.Vector2(0.36, 0.00),
      new THREE.Vector2(0.38, 0.32),
      new THREE.Vector2(0.33, 0.68),
      new THREE.Vector2(0.20, 0.86),
      new THREE.Vector2(0.00, 0.88)
    ];
    var torsoGeo = new THREE.LatheGeometry(torsoPts, 32);
    var torsoMesh = new THREE.Mesh(torsoGeo, mats.MAT_FABRIC_TUNIC);
    torsoMesh.castShadow = true;
    torsoMesh.receiveShadow = true;
    bodyPivot.add(torsoMesh);

    var apronGeo = new THREE.CylinderGeometry(0.345, 0.39, 0.64, 28, 1, false, -Math.PI * 0.38, Math.PI * 0.76);
    var apronMesh = new THREE.Mesh(apronGeo, mats.MAT_FABRIC_APRON);
    apronMesh.position.y = 0.33;
    apronMesh.rotation.y = -Math.PI * 0.5;
    apronMesh.castShadow = true;
    bodyPivot.add(apronMesh);

    // 頭部ピボット
    var headPivot = new THREE.Group();
    headPivot.position.set(0, 1.14, 0);
    bodyPivot.add(headPivot);

    var headGeo = new THREE.SphereGeometry(0.285, 32, 26);
    headGeo.scale(1.02, 1.06, 0.98);
    var headMesh = new THREE.Mesh(headGeo, mats.MAT_PROTAGONIST_SKIN);
    headMesh.castShadow = true;
    headMesh.receiveShadow = true;
    headPivot.add(headMesh);

    // 髪ドーム
    var hairGeo = new THREE.SphereGeometry(0.30, 32, 24, 0, Math.PI * 2, 0, Math.PI * 0.62);
    var hairMesh = new THREE.Mesh(hairGeo, mats.MAT_PROTAGONIST_HAIR);
    hairMesh.rotation.x = -0.22;
    hairMesh.position.set(0, 0.03, -0.02);
    hairMesh.castShadow = true;
    headPivot.add(hairMesh);

    // 目・瞳・眉（非言語で感情落差を鮮明に見せる）
    var eyeWhiteGeo = new THREE.SphereGeometry(0.056, 20, 16);
    eyeWhiteGeo.scale(1.0, 1.15, 0.55);
    var pupilGeo = new THREE.SphereGeometry(0.030, 16, 14);
    pupilGeo.scale(1.0, 1.08, 0.5);
    var browGeo = createBeveledSlabGeometry(0.11, 0.024, 0.03, 0.01, 0.006);

    var leftEye = new THREE.Mesh(eyeWhiteGeo, mats.MAT_PROTAGONIST_EYE_WHITE);
    var rightEye = new THREE.Mesh(eyeWhiteGeo, mats.MAT_PROTAGONIST_EYE_WHITE);
    leftEye.position.set(-0.105, 0.03, 0.255);
    rightEye.position.set(0.105, 0.03, 0.255);

    var leftPupil = new THREE.Mesh(pupilGeo, mats.MAT_PROTAGONIST_HAIR);
    var rightPupil = new THREE.Mesh(pupilGeo, mats.MAT_PROTAGONIST_HAIR);
    leftPupil.position.set(-0.105, 0.03, 0.282);
    rightPupil.position.set(0.105, 0.03, 0.282);

    var leftBrow = new THREE.Mesh(browGeo, mats.MAT_PROTAGONIST_HAIR);
    var rightBrow = new THREE.Mesh(browGeo, mats.MAT_PROTAGONIST_HAIR);
    leftBrow.position.set(-0.108, 0.125, 0.262);
    rightBrow.position.set(0.108, 0.125, 0.262);

    headPivot.add(leftEye, rightEye, leftPupil, rightPupil, leftBrow, rightBrow);

    // 口（幸せな微笑みアーク ⇔ 凍りつき ⇔ 戦慄の開き口へ変形）
    var mouthCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.075, 0.02, 0),
      new THREE.Vector3(0.0, -0.028, 0.01),
      new THREE.Vector3(0.075, 0.02, 0)
    ]);
    var mouthGeo = new THREE.TubeGeometry(mouthCurve, 18, 0.016, 10, false);
    var mouthMesh = new THREE.Mesh(mouthGeo, mats.MAT_PROTAGONIST_HAIR);
    mouthMesh.position.set(0, -0.088, 0.266);
    headPivot.add(mouthMesh);

    // 冷や汗粒メッシュ（最大7粒、青ざめ段階に応じて出現し伝い落ちる）
    var sweatDrops = [];
    var sweatPts = [
      new THREE.Vector2(0.00, -0.028),
      new THREE.Vector2(0.018, -0.012),
      new THREE.Vector2(0.012, 0.014),
      new THREE.Vector2(0.00, 0.034)
    ];
    var sweatGeo = new THREE.LatheGeometry(sweatPts, 16);
    var sweatAnchors = [
      [-0.22, 0.11, 0.18],
      [0.21, 0.13, 0.18],
      [-0.24, 0.01, 0.16],
      [0.23, -0.01, 0.17],
      [-0.17, 0.17, 0.21],
      [0.16, 0.16, 0.21],
      [-0.20, -0.08, 0.19]
    ];
    for (var sw = 0; sw < 7; sw++) {
      var drop = new THREE.Mesh(sweatGeo, mats.MAT_PROTAGONIST_EYE_WHITE);
      drop.position.set(sweatAnchors[sw][0], sweatAnchors[sw][1], sweatAnchors[sw][2]);
      drop.visible = false;
      headPivot.add(drop);
      sweatDrops.push({ mesh: drop, basePos: sweatAnchors[sw].slice(), phase: sw * 0.9 });
    }

    // 両腕・手ピボット
    function makeArm(sideSign) {
      var shoulder = new THREE.Group();
      shoulder.position.set(sideSign * 0.36, 0.72, 0.02);
      var sleeveGeo = new THREE.CylinderGeometry(0.075, 0.068, 0.36, 18);
      var sleeve = new THREE.Mesh(sleeveGeo, mats.MAT_FABRIC_TUNIC);
      sleeve.position.y = -0.16;
      sleeve.castShadow = true;
      var handGeo = new THREE.SphereGeometry(0.072, 20, 16);
      var hand = new THREE.Mesh(handGeo, mats.MAT_PROTAGONIST_SKIN);
      hand.position.y = -0.36;
      hand.castShadow = true;
      shoulder.add(sleeve, hand);
      bodyPivot.add(shoulder);
      return shoulder;
    }

    var leftArm = makeArm(-1);
    var rightArm = makeArm(1);

    var warmSkin = new THREE.Color(0xffceb4);
    var paleSkin = new THREE.Color(0x8fb5d8);
    var tmpColor = new THREE.Color();

    function updateRig(timeSec, protagonistElem, joyPulse) {
      var pallor = protagonistElem.pallorBlend || 0;
      tmpColor.copy(warmSkin).lerp(paleSkin, pallor);
      mats.MAT_PROTAGONIST_SKIN.color.copy(tmpColor);

      // 震え計算
      var tAmp = protagonistElem.tremorAmp || 0;
      var tFreq = protagonistElem.tremorFreq || 0;
      var jx = tAmp > 0 ? Math.sin(timeSec * tFreq * 2.1) * tAmp : 0;
      var jy = tAmp > 0 ? Math.cos(timeSec * tFreq * 2.7) * tAmp * 0.45 : 0;
      var jz = tAmp > 0 ? Math.sin(timeSec * tFreq * 1.9 + 1.2) * tAmp * 0.65 : 0;

      var status = protagonistElem.status;
      var bounce = Math.sin(timeSec * 3.2) * 0.018 + joyPulse * 0.07;

      if (status === 'STUNNED_HEAD_CLUTCH') {
        // 崩落破綻時：頭を抱えて前かがみに硬直
        bodyPivot.position.set(jx * 0.4, -0.10, 0);
        bodyPivot.rotation.set(0.28, -0.32, jx * 0.5);
        headPivot.rotation.set(0.32, 0, Math.sin(timeSec * 12) * 0.02);
        leftArm.rotation.set(-2.35, 0.2, -0.45);
        rightArm.rotation.set(-2.35, -0.2, 0.45);
        leftBrow.rotation.z = 0.36;
        rightBrow.rotation.z = -0.36;
        mouthMesh.rotation.z = Math.PI;
        mouthMesh.scale.set(0.9, 1.3, 1);
        leftPupil.scale.set(0.65, 0.65, 1);
        rightPupil.scale.set(0.65, 0.65, 1);
      } else if (status === 'EXTREME_QUAKE' || status === 'EXTREME_TREMOR_PALE') {
        // 欲望限界の超山盛り会計：真っ青になって全身ガタガタ激震
        bodyPivot.position.set(jx, jy - 0.04, jz);
        bodyPivot.rotation.set(-0.10 + jy * 0.8, -0.42 + jx * 0.9, jx * 1.1);
        headPivot.rotation.set(-0.08 + jy, jx * 1.2, jx * 0.8);
        leftArm.rotation.set(-1.35 + jy * 2, 0.15, -0.25 + jx * 2);
        rightArm.rotation.set(-1.35 - jy * 2, -0.15, 0.25 - jx * 2);
        leftBrow.rotation.z = 0.42;
        rightBrow.rotation.z = -0.42;
        mouthMesh.rotation.z = Math.PI;
        mouthMesh.scale.set(1.15, 1.85, 1.2);
        leftEye.scale.set(1.22, 1.32, 0.55);
        rightEye.scale.set(1.22, 1.32, 0.55);
        leftPupil.scale.set(0.48, 0.48, 1);
        rightPupil.scale.set(0.48, 0.48, 1);
      } else if (status === 'PALE_SHIVER' || status === 'PALE_SHIVERING' || status === 'FROZEN_SMILE') {
        // 中程度の山盛り会計：笑顔が凍りつき青ざめ小刻みに震える
        bodyPivot.position.set(jx, jy, jz);
        bodyPivot.rotation.set(-0.03, -0.38 + jx * 0.6, jx * 0.7);
        headPivot.rotation.set(0.02, -0.05 + jx * 0.7, jx * 0.5);
        leftArm.rotation.set(-0.75 + jx, 0.1, -0.12);
        rightArm.rotation.set(-0.75 - jx, -0.1, 0.12);
        leftBrow.rotation.z = 0.25;
        rightBrow.rotation.z = -0.25;
        mouthMesh.rotation.z = status === 'FROZEN_SMILE' ? 0 : Math.PI;
        mouthMesh.scale.set(0.85, status === 'FROZEN_SMILE' ? 0.35 : 0.95, 1);
        leftEye.scale.set(1.10, 1.18, 0.55);
        rightEye.scale.set(1.10, 1.18, 0.55);
        leftPupil.scale.set(0.68, 0.68, 1);
        rightPupil.scale.set(0.68, 0.68, 1);
      } else {
        // 取る快感中（HAPPY_EXPECTANT）または控えめ安堵（RELIEVED_SMILE）
        bodyPivot.position.set(0, bounce, 0);
        bodyPivot.rotation.set(0.03, -0.36, Math.sin(timeSec * 2.1) * 0.025);
        headPivot.rotation.set(-joyPulse * 0.18, Math.sin(timeSec * 1.6) * 0.06, 0);
        leftArm.rotation.set(-0.45 - joyPulse * 0.45, 0.1, 0.14);
        rightArm.rotation.set(-0.45 - joyPulse * 0.45, -0.1, -0.14);
        leftBrow.rotation.z = -0.10;
        rightBrow.rotation.z = 0.10;
        mouthMesh.rotation.z = 0;
        mouthMesh.scale.set(1.0 + joyPulse * 0.18, 1.0 + joyPulse * 0.25, 1);
        leftEye.scale.set(1.0, 1.15 - joyPulse * 0.25, 0.55);
        rightEye.scale.set(1.0, 1.15 - joyPulse * 0.25, 0.55);
        leftPupil.scale.set(1.0, 1.08, 1);
        rightPupil.scale.set(1.0, 1.08, 1);
      }

      var activeSweat = protagonistElem.sweatDrops || 0;
      for (var i = 0; i < sweatDrops.length; i++) {
        var sd = sweatDrops[i];
        sd.mesh.visible = i < activeSweat;
        if (sd.mesh.visible) {
          var slide = ((timeSec * 0.65 + sd.phase) % 1.0) * 0.09;
          sd.mesh.position.y = sd.basePos[1] - slide;
        }
      }
    }

    return {
      group: root,
      update: updateRig
    };
  }

  // ============================================================================
  // 5. メイン3Dシーン構築・インタラクション・レンダリングループ
  // ============================================================================
  function initApp() {
    var container = document.getElementById('game-root');
    if (!container) return;

    var scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x211822, 0.032);

    var camera = new THREE.PerspectiveCamera(44, window.innerWidth / window.innerHeight, 0.1, 70);
    camera.position.set(-2.05, 2.55, 4.55);

    var renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if ('outputColorSpace' in renderer && THREE.SRGBColorSpace) {
      renderer.outputColorSpace = THREE.SRGBColorSpace;
    } else if ('outputEncoding' in renderer && THREE.sRGBEncoding) {
      renderer.outputEncoding = THREE.sRGBEncoding;
    }
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    container.appendChild(renderer.domElement);

    // テクスチャ＆マテリアル生成
    var texSets = TX.createAllTextureSets();
    var mats = createAllMaterials(texSets);
    var buildIngredientMesh = createIngredientMeshFactory(mats);

    // 1. 夕暮れグラデーション空ドーム
    var skyDome = new THREE.Mesh(new THREE.SphereGeometry(46, 32, 24), mats.MAT_SKY_GRADIENT);
    scene.add(skyDome);

    // 2. 光源設計（白飛ばしを防ぎつつ素材ごとの粗さ・反射・影の差を際立たせる）
    var hemiLight = new THREE.HemisphereLight(0xffdfc2, 0x2c2338, 0.58);
    scene.add(hemiLight);

    var keyLight = new THREE.DirectionalLight(0xffe7c8, 1.32);
    keyLight.position.set(3.8, 7.6, 5.4);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.camera.near = 1.0;
    keyLight.shadow.camera.far = 22.0;
    keyLight.shadow.camera.left = -6.5;
    keyLight.shadow.camera.right = 6.5;
    keyLight.shadow.camera.top = 5.5;
    keyLight.shadow.camera.bottom = -4.5;
    keyLight.shadow.bias = -0.0006;
    scene.add(keyLight);

    var coolCaseLight = new THREE.PointLight(0xbbe6ff, 0.72, 7.5);
    coolCaseLight.position.set(-1.0, 2.35, -0.15);
    scene.add(coolCaseLight);

    var lanternWarmLight = new THREE.PointLight(0xff8c42, 0.85, 11.0);
    lanternWarmLight.position.set(2.4, 3.1, 1.5);
    scene.add(lanternWarmLight);

    // 非言語ナビゲーション用の誘導スポットライト（次に操作可能な棚・秤・空ボウルを温かく照らす）
    var affordanceGlowLight = new THREE.PointLight(0xffcb6b, 0.9, 3.2);
    affordanceGlowLight.position.set(0.15, 1.75, 0.72);
    scene.add(affordanceGlowLight);

    // 3. 地面（1024×1024 テラゾー石材タイル床）と店舗建築・遠景
    var floorGeo = new THREE.PlaneGeometry(34, 28, 1, 1);
    floorGeo.rotateX(-Math.PI * 0.5);
    var floorMesh = new THREE.Mesh(floorGeo, mats.MAT_FLOOR_TERRAZZO);
    floorMesh.position.y = -0.95;
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    // 接触影（AO）一括管理リスト（InstancedMesh で接地暗がりを描画）
    var staticAORecords = [];
    function queueStaticAO(x, y, z, rx, rz) {
      staticAORecords.push({ x: x, y: y, z: z, rx: rx, rz: rz });
    }

    // 店舗メインカウンター（面取りウォールナット材）
    var mainCounterMesh = new THREE.Mesh(
      createBeveledSlabGeometry(8.8, 0.98, 2.05, 0.08, 0.04),
      mats.MAT_WOOD_WALNUT
    );
    mainCounterMesh.position.set(0.15, -0.46, 0.18);
    mainCounterMesh.castShadow = true;
    mainCounterMesh.receiveShadow = true;
    scene.add(mainCounterMesh);
    queueStaticAO(0.15, -0.945, 0.18, 4.6, 1.25);

    // 店舗奥のレンガ漆喰壁（右側を開口アーチにして夕暮れ空と遠景街並みのフォグ奥行きを見せる）
    var backWallLeft = new THREE.Mesh(
      createBeveledSlabGeometry(7.2, 4.6, 0.36, 0.04, 0.025),
      mats.MAT_WALL_BRICK
    );
    backWallLeft.position.set(-1.7, 1.32, -2.55);
    backWallLeft.receiveShadow = true;
    scene.add(backWallLeft);
    queueStaticAO(-1.7, -0.945, -2.42, 3.8, 0.5);

    // 木の柱と天井梁（遠近変化が強く出る建築フレーム）
    var pillarPositions = [
      [-4.9, 1.35, -2.2],
      [1.8, 1.35, -2.2],
      [5.2, 1.35, -2.2],
      [6.4, 1.35, -6.2],
      [3.2, 1.35, -8.8],
      [-2.5, 1.35, -7.8]
    ];
    var pillarGeo = createBeveledSlabGeometry(0.34, 4.65, 0.34, 0.04, 0.02);
    for (var p = 0; p < pillarPositions.length; p++) {
      var pil = new THREE.Mesh(pillarGeo, mats.MAT_WOOD_WALNUT);
      pil.position.set(pillarPositions[p][0], pillarPositions[p][1], pillarPositions[p][2]);
      pil.castShadow = true;
      pil.receiveShadow = true;
      scene.add(pil);
      queueStaticAO(pillarPositions[p][0], -0.945, pillarPositions[p][2], 0.42, 0.42);
    }

    var ceilingBeam = new THREE.Mesh(
      createBeveledSlabGeometry(12.2, 0.28, 0.36, 0.03, 0.02),
      mats.MAT_WOOD_WALNUT
    );
    ceilingBeam.position.set(0.5, 3.55, -1.5);
    scene.add(ceilingBeam);

    // 遠景の客席丸テーブル＆丸椅子（InstancedMesh で場面密度と奥行きを増強）
    var bgTablePositions = [
      [4.2, -0.32, -4.4],
      [6.6, -0.32, -8.2],
      [1.6, -0.32, -6.6]
    ];
    var roundTableGeo = new THREE.CylinderGeometry(0.68, 0.64, 0.08, 32);
    var tablePedestalGeo = new THREE.CylinderGeometry(0.09, 0.26, 1.18, 20);
    for (var tb = 0; tb < bgTablePositions.length; tb++) {
      var txp = bgTablePositions[tb][0], tzp = bgTablePositions[tb][2];
      var tTop = new THREE.Mesh(roundTableGeo, mats.MAT_WOOD_WALNUT);
      tTop.position.set(txp, 0.26, tzp);
      tTop.castShadow = true;
      var tLeg = new THREE.Mesh(tablePedestalGeo, mats.MAT_WOOD_WALNUT);
      tLeg.position.set(txp, -0.35, tzp);
      scene.add(tTop, tLeg);
      queueStaticAO(txp, -0.945, tzp, 0.55, 0.55);
    }

    var stoolSeatGeo = new THREE.CylinderGeometry(0.22, 0.20, 0.09, 24);
    var stoolInstanced = new THREE.InstancedMesh(stoolSeatGeo, mats.MAT_FABRIC_APRON, 12);
    stoolInstanced.castShadow = true;
    var dummy = new THREE.Object3D();
    var stoolIdx = 0;
    for (var tb2 = 0; tb2 < bgTablePositions.length; tb2++) {
      for (var sc = 0; sc < 4; sc++) {
        var angS = (sc / 4) * Math.PI * 2 + 0.4;
        var sx = bgTablePositions[tb2][0] + Math.cos(angS) * 0.92;
        var sz = bgTablePositions[tb2][2] + Math.sin(angS) * 0.92;
        dummy.position.set(sx, -0.18, sz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        stoolInstanced.setMatrixAt(stoolIdx++, dummy.matrix);
        queueStaticAO(sx, -0.945, sz, 0.28, 0.28);
      }
    }
    stoolInstanced.instanceMatrix.needsUpdate = true;
    scene.add(stoolInstanced);

    // 提灯 InstancedMesh（文字・記号ゼロの純粋な絹シェード）
    var lanternPts = [
      new THREE.Vector2(0.00, -0.24),
      new THREE.Vector2(0.14, -0.22),
      new THREE.Vector2(0.24, -0.08),
      new THREE.Vector2(0.25, 0.06),
      new THREE.Vector2(0.16, 0.21),
      new THREE.Vector2(0.00, 0.24)
    ];
    var lanternGeo = new THREE.LatheGeometry(lanternPts, 28);
    var lanternCoords = [
      [-3.4, 2.95, -0.8], [-1.2, 3.02, -0.8], [1.0, 2.98, -0.8], [3.1, 2.94, -0.8],
      [4.5, 2.85, -3.2], [5.4, 2.80, -5.6], [6.2, 2.75, -8.2],
      [2.8, 2.82, -4.8], [1.5, 2.78, -7.5], [-0.8, 2.85, -5.8],
      [-3.8, 2.80, -1.9], [0.2, 2.85, -1.9], [3.8, 2.72, -1.9], [5.0, 2.68, -10.5]
    ];
    var lanternInstanced = new THREE.InstancedMesh(lanternGeo, mats.MAT_FABRIC_LANTERN, lanternCoords.length);
    for (var li = 0; li < lanternCoords.length; li++) {
      dummy.position.set(lanternCoords[li][0], lanternCoords[li][1], lanternCoords[li][2]);
      dummy.rotation.set(0, li * 0.5, 0);
      dummy.scale.setScalar(li < 4 ? 1.0 : 0.85);
      dummy.updateMatrix();
      lanternInstanced.setMatrixAt(li, dummy.matrix);
    }
    lanternInstanced.instanceMatrix.needsUpdate = true;
    scene.add(lanternInstanced);

    // 厨房の槌目銅製麻辣湯寸胴鍋（回転体、湯気が立ち上る）
    var cauldronPts = [
      new THREE.Vector2(0.00, 0.00),
      new THREE.Vector2(0.46, 0.00),
      new THREE.Vector2(0.54, 0.22),
      new THREE.Vector2(0.52, 0.52),
      new THREE.Vector2(0.57, 0.57),
      new THREE.Vector2(0.48, 0.57)
    ];
    var cauldronGroup = new THREE.Group();
    cauldronGroup.position.set(1.65, 0.03, -1.35);
    var cauldronMesh = new THREE.Mesh(new THREE.LatheGeometry(cauldronPts, 36), mats.MAT_METAL_COPPER);
    cauldronMesh.castShadow = true;
    var cauldronSoup = new THREE.Mesh(new THREE.CircleGeometry(0.49, 32), mats.MAT_LIQUID_SPICY_SOUP);
    cauldronSoup.rotation.x = -Math.PI * 0.5;
    cauldronSoup.position.y = 0.49;
    cauldronGroup.add(cauldronMesh, cauldronSoup);
    scene.add(cauldronGroup);
    queueStaticAO(1.65, 0.035, -1.35, 0.62, 0.62);

    // ========================================================================
    // 4. カウンター上の各ステーション構築
    //    左端：空ボウル置き場（リプレイ用）
    //    第1段階：野菜・きのこ冷蔵棚（5バット）
    //    第2段階：麺・肉・団子冷蔵棚（6バット）
    //    第3段階：レジ台の真鍮秤とコイン積算トレイ
    // ========================================================================
    var counterTopY = 0.03;

    // 左端：空ボウル置き場（タップでいつでも最初から新しいボウルで遊べる）
    var resetStackGroup = new THREE.Group();
    resetStackGroup.position.set(-3.55, counterTopY, 0.55);
    var resetMatMesh = new THREE.Mesh(
      createBeveledSlabGeometry(0.95, 0.025, 0.95, 0.08, 0.01),
      mats.MAT_FABRIC_MAT
    );
    resetMatMesh.receiveShadow = true;
    resetStackGroup.add(resetMatMesh);

    var spareBowls = [];
    for (var sb = 0; sb < 4; sb++) {
      var bClone = createCeramicBowlGroup(mats, false, 0.56);
      bClone.position.y = 0.02 + sb * 0.115;
      resetStackGroup.add(bClone);
      spareBowls.push(bClone);
    }
    scene.add(resetStackGroup);
    queueStaticAO(-3.55, counterTopY + 0.005, 0.55, 0.56, 0.56);

    // 冷蔵ショーケースと具材バットの構築
    var interactivePans = []; // raycast targets for ingredients
    var stageTransferTargets = []; // raycast targets for moving bowl by tap

    function buildChilledCase(centerX, width, stageNumber, itemIds) {
      var caseGroup = new THREE.Group();
      caseGroup.position.set(centerX, counterTopY, -0.32);

      // ステンレス傾斜ケース枠
      var frame = new THREE.Mesh(
        createBeveledSlabGeometry(width, 0.24, 1.04, 0.05, 0.024),
        mats.MAT_METAL_STAINLESS
      );
      frame.position.y = 0.12;
      frame.rotation.x = 0.14;
      frame.castShadow = true;
      frame.receiveShadow = true;
      caseGroup.add(frame);

      // 敷き氷水面ベース
      var iceBed = new THREE.Mesh(
        createBeveledSlabGeometry(width - 0.14, 0.05, 0.88, 0.04, 0.015),
        mats.MAT_LIQUID_CHILLED_ICE
      );
      iceBed.position.set(0, 0.23, 0);
      iceBed.rotation.x = 0.14;
      caseGroup.add(iceBed);

      // バット配置（2列または3列×2段）
      var cols = itemIds.length <= 5 ? 3 : 3;
      var panW = (width - 0.28) / cols;
      var panD = 0.38;
      var panRimGeo = createBeveledSlabGeometry(panW - 0.04, 0.09, panD, 0.035, 0.014);

      for (var i = 0; i < itemIds.length; i++) {
        var id = itemIds[i];
        var row = Math.floor(i / cols);
        var col = i % cols;
        var rowCols = row === 1 && itemIds.length === 5 ? 2 : cols;
        var localX = (col - (rowCols - 1) * 0.5) * panW;
        var localZ = (row - 0.5) * (panD + 0.05);
        var localY = 0.255 - localZ * Math.tan(0.14);

        var panGroup = new THREE.Group();
        panGroup.position.set(localX, localY, localZ);
        panGroup.rotation.x = 0.14;

        var panMesh = new THREE.Mesh(panRimGeo, mats.MAT_METAL_STAINLESS);
        panMesh.castShadow = true;
        panMesh.receiveShadow = true;
        panMesh.userData = { hitKind: 'INGREDIENT_PAN', ingredientId: id, stage: stageNumber };
        panGroup.add(panMesh);

        // バット内に具材サンプルを豊かに盛り付ける（4〜5個ずつ立体配置）
        for (var sample = 0; sample < 4; sample++) {
          var ing = buildIngredientMesh(id);
          var sx = ((sample % 2) - 0.5) * (panW * 0.34);
          var sz = (Math.floor(sample / 2) - 0.5) * 0.13;
          ing.position.set(sx, 0.075 + (sample === 3 ? 0.045 : 0), sz);
          ing.rotation.set(0.08 * sample, sample * 1.3, 0.05);
          ing.scale.setScalar(0.82);
          ing.traverse(function (ch) {
            if (ch.isMesh) {
              ch.userData = { hitKind: 'INGREDIENT_PAN', ingredientId: id, stage: stageNumber };
            }
          });
          panGroup.add(ing);
        }

        caseGroup.add(panGroup);
        interactivePans.push({ id: id, stage: stageNumber, group: panGroup, baseY: localY });
      }

      // 手前のボウル置きランチョン麻マット（タップでの段階移動先にもなる）
      var stationMat = new THREE.Mesh(
        createBeveledSlabGeometry(1.18, 0.022, 0.84, 0.07, 0.01),
        mats.MAT_FABRIC_MAT
      );
      stationMat.position.set(0, 0.011, 1.04);
      stationMat.receiveShadow = true;
      stationMat.userData = { hitKind: 'STATION_TARGET', targetStage: stageNumber };
      caseGroup.add(stationMat);
      stageTransferTargets.push(stationMat);

      scene.add(caseGroup);
      queueStaticAO(centerX, counterTopY + 0.004, -0.32, width * 0.54, 0.62);
      return { caseGroup: caseGroup, stationMat: stationMat };
    }

    var stage1Station = buildChilledCase(-2.15, 2.15, 1, ['qingcai', 'hakusai', 'kinoko', 'renkon', 'tofu']);
    var stage2Station = buildChilledCase(0.15, 2.25, 2, ['harusame', 'chukamen', 'sliced_meat', 'meatball', 'shrimp', 'yuba']);

    // 冷蔵ケース上のクラッシュアイス結晶 InstancedMesh（260粒で密度向上）
    var iceCrystalGeo = new THREE.DodecahedronGeometry(0.032, 0);
    var iceInstanced = new THREE.InstancedMesh(iceCrystalGeo, mats.MAT_LIQUID_CHILLED_ICE, 260);
    for (var ic = 0; ic < 260; ic++) {
      var isCase2 = ic >= 130;
      var cx = (isCase2 ? 0.15 : -2.15) + (((ic * 73) % 100) / 100 - 0.5) * 1.92;
      var cz = -0.32 + (((ic * 41) % 100) / 100 - 0.5) * 0.82;
      var cy = counterTopY + 0.26 - (cz + 0.32) * Math.tan(0.14);
      dummy.position.set(cx, cy, cz);
      dummy.rotation.set(ic * 0.7, ic * 1.1, ic * 0.5);
      dummy.scale.set(0.8 + (ic % 5) * 0.14, 0.55 + (ic % 3) * 0.15, 0.8 + (ic % 4) * 0.12);
      dummy.updateMatrix();
      iceInstanced.setMatrixAt(ic, dummy.matrix);
    }
    iceInstanced.instanceMatrix.needsUpdate = true;
    scene.add(iceInstanced);

    // 第3段階：レジ台の真鍮秤＆コイントレイ＆コイン射出口（文字・数字・目盛り記号ゼロ！）
    var checkoutGroup = new THREE.Group();
    checkoutGroup.position.set(2.85, counterTopY, 0.45);
    scene.add(checkoutGroup);

    // 秤の台座（ウォールナット＋真鍮リング）
    var scaleBaseMesh = new THREE.Mesh(
      createBeveledSlabGeometry(1.06, 0.20, 0.96, 0.09, 0.03),
      mats.MAT_WOOD_WALNUT
    );
    scaleBaseMesh.position.set(-0.47, 0.10, 0.11);
    scaleBaseMesh.castShadow = true;
    scaleBaseMesh.receiveShadow = true;
    scaleBaseMesh.userData = { hitKind: 'STATION_TARGET', targetStage: 3 };
    checkoutGroup.add(scaleBaseMesh);
    stageTransferTargets.push(scaleBaseMesh);
    queueStaticAO(2.38, counterTopY + 0.004, 0.56, 0.65, 0.60);

    // 秤の圧縮ピストン支柱と真鍮計量皿（LatheGeometry 回転体）
    var scaleShaftMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.14, 0.26, 28),
      mats.MAT_METAL_STAINLESS
    );
    scaleShaftMesh.position.set(-0.47, 0.24, 0.11);
    checkoutGroup.add(scaleShaftMesh);

    var scalePanPts = [
      new THREE.Vector2(0.00, 0.00),
      new THREE.Vector2(0.46, 0.00),
      new THREE.Vector2(0.54, 0.05),
      new THREE.Vector2(0.52, 0.07),
      new THREE.Vector2(0.44, 0.025),
      new THREE.Vector2(0.00, 0.025)
    ];
    var scalePanMesh = new THREE.Mesh(new THREE.LatheGeometry(scalePanPts, 40), mats.MAT_METAL_BRASS);
    scalePanMesh.position.set(-0.47, 0.36, 0.11);
    scalePanMesh.castShadow = true;
    scalePanMesh.receiveShadow = true;
    scalePanMesh.userData = { hitKind: 'STATION_TARGET', targetStage: 3 };
    checkoutGroup.add(scalePanMesh);
    stageTransferTargets.push(scalePanMesh);

    // 会計コインが積み上がる真鍮トレイ（主トレイ＋超山盛り時に出現する拡張トレイ）
    var trayPts = [
      new THREE.Vector2(0.00, 0.00),
      new THREE.Vector2(0.48, 0.00),
      new THREE.Vector2(0.54, 0.045),
      new THREE.Vector2(0.51, 0.055),
      new THREE.Vector2(0.45, 0.02),
      new THREE.Vector2(0.00, 0.02)
    ];
    var mainCoinTray = new THREE.Mesh(new THREE.LatheGeometry(trayPts, 40), mats.MAT_METAL_BRASS);
    mainCoinTray.position.set(0.58, 0.01, 0.08);
    mainCoinTray.castShadow = true;
    mainCoinTray.receiveShadow = true;
    mainCoinTray.userData = { hitKind: 'COIN_TOWER' };
    checkoutGroup.add(mainCoinTray);
    queueStaticAO(3.43, counterTopY + 0.004, 0.53, 0.62, 0.62);

    var extraCoinTray = new THREE.Mesh(new THREE.LatheGeometry(trayPts, 40), mats.MAT_METAL_BRASS);
    extraCoinTray.scale.set(0.85, 1, 0.85);
    extraCoinTray.position.set(0.58, 0.01, -0.68);
    extraCoinTray.visible = false;
    extraCoinTray.castShadow = true;
    extraCoinTray.receiveShadow = true;
    extraCoinTray.userData = { hitKind: 'COIN_TOWER' };
    checkoutGroup.add(extraCoinTray);

    // 真鍮コイン射出ホッパー（文字・数字ゼロのクラシカルな金属筐体）
    var registerBody = new THREE.Mesh(
      createBeveledSlabGeometry(0.68, 0.66, 0.58, 0.08, 0.035),
      mats.MAT_WOOD_WALNUT
    );
    registerBody.position.set(1.22, 0.33, -0.24);
    registerBody.castShadow = true;
    registerBody.receiveShadow = true;
    var registerDome = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.28, 0.22, 28),
      mats.MAT_METAL_BRASS
    );
    registerDome.position.set(1.22, 0.74, -0.24);
    var coinChutePipe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.065, 0.085, 0.52, 20),
      mats.MAT_METAL_BRASS
    );
    coinChutePipe.position.set(0.92, 0.68, -0.08);
    coinChutePipe.rotation.z = 0.78;
    checkoutGroup.add(registerBody, registerDome, coinChutePipe);
    queueStaticAO(4.07, counterTopY + 0.004, 0.21, 0.48, 0.44);

    // 会計の金貨コイン InstancedMesh（最大180枚・回転体面取りコイン）
    var MAX_COINS = 180;
    var coinPts = [
      new THREE.Vector2(0.00, 0.00),
      new THREE.Vector2(0.115, 0.00),
      new THREE.Vector2(0.125, 0.008),
      new THREE.Vector2(0.125, 0.030),
      new THREE.Vector2(0.112, 0.038),
      new THREE.Vector2(0.095, 0.032),
      new THREE.Vector2(0.00, 0.032)
    ];
    var coinGeo = new THREE.LatheGeometry(coinPts, 32);
    // 上下面にコインテクスチャが綺麗に投影されるよう平面UVを設定
    var cPosAttr = coinGeo.attributes.position;
    var cUvAttr = coinGeo.attributes.uv;
    for (var ci = 0; ci < cPosAttr.count; ci++) {
      cUvAttr.setXY(ci, 0.5 + cPosAttr.getX(ci) * 3.9, 0.5 + cPosAttr.getZ(ci) * 3.9);
    }
    cUvAttr.needsUpdate = true;

    var coinInstanced = new THREE.InstancedMesh(coinGeo, mats.MAT_METAL_GOLD_COIN, MAX_COINS);
    coinInstanced.castShadow = true;
    coinInstanced.receiveShadow = true;
    coinInstanced.count = 0;
    coinInstanced.userData = { hitKind: 'COIN_TOWER' };
    scene.add(coinInstanced);

    // 11列分のコイン積層スロット座標（主トレイ7列＋拡張トレイ4列）
    var coinColumnSlots = [
      [3.43, 0.53],
      [3.21, 0.47],
      [3.65, 0.49],
      [3.34, 0.72],
      [3.56, 0.71],
      [3.31, 0.31],
      [3.57, 0.32],
      [3.43, -0.23],
      [3.24, -0.28],
      [3.62, -0.26],
      [3.43, -0.42]
    ];
    var coinVisualList = []; // { col, stackIndex, dropAnim, rotY, tiltX, tiltZ }

    // ========================================================================
    // 5. 主役のお椀キャリア・山盛り具材グループ・スープ水面・箸レンゲ・散乱破片・主人公
    // ========================================================================
    var bowlCarrierGroup = new THREE.Group();
    bowlCarrierGroup.position.set(-2.15, counterTopY, 0.72);
    scene.add(bowlCarrierGroup);

    // お椀を載せる竹木盆
    var woodenTrayMesh = new THREE.Mesh(
      createBeveledSlabGeometry(1.06, 0.045, 0.92, 0.12, 0.016),
      mats.MAT_WOOD_BAMBOO
    );
    woodenTrayMesh.position.y = 0.024;
    woodenTrayMesh.castShadow = true;
    woodenTrayMesh.receiveShadow = true;
    woodenTrayMesh.userData = { hitKind: 'ACTIVE_BOWL' };
    bowlCarrierGroup.add(woodenTrayMesh);

    // お椀の動的接触影（AOデカール）
    var bowlAOGeo = new THREE.PlaneGeometry(1.38, 1.24);
    bowlAOGeo.rotateX(-Math.PI * 0.5);
    var bowlContactAO = new THREE.Mesh(bowlAOGeo, mats.MAT_CONTACT_AO);
    bowlContactAO.position.set(-2.15, counterTopY + 0.004, 0.72);
    scene.add(bowlContactAO);

    // 主役のお椀ピボット（過負荷時の揺れや崩落時の横転を担う）
    var bowlTiltPivot = new THREE.Group();
    bowlTiltPivot.position.y = 0.046;
    bowlCarrierGroup.add(bowlTiltPivot);

    var mainBowlMeshGroup = createCeramicBowlGroup(mats, true, 0.88);
    mainBowlMeshGroup.traverse(function (ch) {
      if (ch.isMesh) ch.userData = { hitKind: 'ACTIVE_BOWL' };
    });
    bowlTiltPivot.add(mainBowlMeshGroup);

    // お椀内の具材の山グループ
    var bowlIngredientsGroup = new THREE.Group();
    bowlTiltPivot.add(bowlIngredientsGroup);

    // 完成時に注がれる赤い麻辣スープ水面
    var soupDiscGeo = new THREE.CircleGeometry(0.61, 40);
    soupDiscGeo.rotateX(-Math.PI * 0.5);
    var soupSurfaceMesh = new THREE.Mesh(soupDiscGeo, mats.MAT_LIQUID_SPICY_SOUP);
    soupSurfaceMesh.position.y = 0.42;
    soupSurfaceMesh.visible = false;
    soupSurfaceMesh.userData = { hitKind: 'ACTIVE_BOWL' };
    bowlTiltPivot.add(soupSurfaceMesh);

    // 控えめ成立時（STATE_END_MODEST_RELIEF）のみ添えられる白磁レンゲと竹箸
    var utensilsGroup = new THREE.Group();
    utensilsGroup.visible = false;
    var chopstickGeo = new THREE.CylinderGeometry(0.011, 0.007, 0.92, 12);
    chopstickGeo.rotateZ(Math.PI * 0.5);
    var chop1 = new THREE.Mesh(chopstickGeo, mats.MAT_WOOD_BAMBOO);
    var chop2 = new THREE.Mesh(chopstickGeo, mats.MAT_WOOD_BAMBOO);
    chop1.position.set(0.05, 0.51, 0.42);
    chop2.position.set(0.05, 0.51, 0.46);
    chop1.rotation.y = 0.04;
    chop2.rotation.y = -0.02;
    var spoonBowlGeo = new THREE.SphereGeometry(0.085, 20, 14, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5);
    spoonBowlGeo.scale(1.35, 0.55, 0.95);
    var spoonBowl = new THREE.Mesh(spoonBowlGeo, mats.MAT_CERAMIC_IVORY);
    spoonBowl.position.set(-0.22, 0.47, 0.24);
    var spoonHandleGeo = createBeveledSlabGeometry(0.28, 0.022, 0.042, 0.012, 0.006);
    var spoonHandle = new THREE.Mesh(spoonHandleGeo, mats.MAT_CERAMIC_IVORY);
    spoonHandle.position.set(-0.40, 0.55, 0.30);
    spoonHandle.rotation.z = -0.45;
    spoonHandle.rotation.y = -0.25;
    utensilsGroup.add(chop1, chop2, spoonBowl, spoonHandle);
    bowlTiltPivot.add(utensilsGroup);

    // 飛翔中／ドラッグ中／散乱落下中の具材グループ
    var activeFlyingGroup = new THREE.Group();
    scene.add(activeFlyingGroup);
    var spilledDebrisGroup = new THREE.Group();
    scene.add(spilledDebrisGroup);

    // ドラッグ中の落下予測影リング（文字・記号ではなく自然な丸い接触影）
    var dropShadowIndicator = new THREE.Mesh(
      new THREE.PlaneGeometry(0.44, 0.44).rotateX(-Math.PI * 0.5),
      mats.MAT_CONTACT_AO
    );
    dropShadowIndicator.visible = false;
    scene.add(dropShadowIndicator);

    // 主人公をレジ右手前に配置（カウンター越しにお椀とコインの山を見つめる）
    var protagonistRig = createProtagonistRig(mats);
    protagonistRig.group.position.set(4.12, -0.32, 1.48);
    protagonistRig.group.rotation.y = -0.52;
    scene.add(protagonistRig.group);
    queueStaticAO(4.12, -0.945, 1.48, 0.58, 0.58);

    // 静的接触影（AO）InstancedMesh の確定生成
    var aoPlaneGeo = new THREE.PlaneGeometry(2.0, 2.0);
    aoPlaneGeo.rotateX(-Math.PI * 0.5);
    var staticAOInstanced = new THREE.InstancedMesh(aoPlaneGeo, mats.MAT_CONTACT_AO, staticAORecords.length);
    for (var ai = 0; ai < staticAORecords.length; ai++) {
      var rec = staticAORecords[ai];
      dummy.position.set(rec.x, rec.y, rec.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(rec.rx, 1, rec.rz);
      dummy.updateMatrix();
      staticAOInstanced.setMatrixAt(ai, dummy.matrix);
    }
    staticAOInstanced.instanceMatrix.needsUpdate = true;
    scene.add(staticAOInstanced);

    // 湯気パーティクル InstancedMesh（厨房の銅鍋18個＋完成お椀18個＝36個）
    var STEAM_COUNT = 36;
    var steamGeo = new THREE.PlaneGeometry(0.42, 0.42);
    var steamInstanced = new THREE.InstancedMesh(steamGeo, mats.MAT_STEAM_PUFF, STEAM_COUNT);
    var steamParticles = [];
    for (var sp = 0; sp < STEAM_COUNT; sp++) {
      steamParticles.push({
        isBowlSteam: sp >= 18,
        phase: (sp % 18) / 18,
        offsetX: (((sp * 37) % 100) / 100 - 0.5) * 0.42,
        offsetZ: (((sp * 61) % 100) / 100 - 0.5) * 0.42,
        speed: 0.26 + (sp % 5) * 0.045
      });
    }
    scene.add(steamInstanced);

    // ========================================================================
    // 6. ゲーム状態管理・山盛りレイアウト計算・物理アニメーション状態
    // ========================================================================
    var fsmCtx = ST.createInitialContext();
    var checkoutTimerRef = { ms: 0 };

    var bowlPos = new THREE.Vector3(
      ST.FSM_STATES.STAGE_1_VEG.bowlAnchorX,
      counterTopY,
      ST.FSM_STATES.STAGE_1_VEG.bowlAnchorZ
    );
    var bowlTargetPos = bowlPos.clone();

    var flyingItems = []; // タップ投入の放物線アニメーション
    var debrisItems = []; // 空振り落下または過負荷崩壊で散乱する物理メッシュ
    var joyPulse = 0;
    var coinTowerQuakePulse = 0;
    var sipAnimPulse = 0;
    var soupPourAnim = 0;

    // ユーザー操作による3D透視カメラのオービット・ドリー遠近制御
    var camOrbitYaw = 0;
    var camOrbitPitch = 0;
    var camDollyOffset = 0;
    var smoothCamPos = new THREE.Vector3(-2.05, 2.55, 4.55);
    var smoothCamLook = new THREE.Vector3(-1.85, 0.92, 0.10);

    /**
     * データ表の lookup 結果（heightScale, crownSpread, pileShape）に従ってお椀内の具材山の3D位置を計算
     */
    function computePieceLocalTransform(pieceIndex, totalPieces, dropOffsetX, dropOffsetZ, lookupSpec, itemId) {
      var itemSpec = ST.INGREDIENT_CATALOG[itemId];
      // 層ごとにらせん充填＋ユーザー投入座標オフセットを反映し、データ表の heightScale で山の高さを決定
      var layer = Math.floor(pieceIndex / 4);
      var slotInLayer = pieceIndex % 4;
      var goldenAngle = pieceIndex * 2.39996;
      var baseRingR = Math.min(0.42, (0.10 + slotInLayer * 0.085) * (lookupSpec.crownSpread || 0.8));
      var taper = Math.max(0.32, 1.0 - layer * 0.11);
      var lx = dropOffsetX * 0.52 + Math.cos(goldenAngle) * baseRingR * taper;
      var lz = dropOffsetZ * 0.52 + Math.sin(goldenAngle) * baseRingR * taper;
      var clampR = Math.hypot(lx, lz);
      var maxR = 0.48 * taper + 0.08;
      if (clampR > maxR) {
        lx = (lx / clampR) * maxR;
        lz = (lz / clampR) * maxR;
      }
      var heightBoost = 0.72 + (lookupSpec.heightScale || 0.5) * 0.42;
      var ly = 0.17 + pieceIndex * 0.056 * heightBoost + (itemSpec.pieceHeight * 0.25);
      return {
        x: lx,
        y: ly,
        z: lz,
        rotX: (dropOffsetZ * 0.5) + Math.sin(pieceIndex * 1.7) * 0.18,
        rotY: goldenAngle,
        rotZ: (-dropOffsetX * 0.5) + Math.cos(pieceIndex * 1.3) * 0.18
      };
    }

    function rebuildPileLayout() {
      var lookup = ST.lookupPileAndCheckoutSpec(fsmCtx.countsById, fsmCtx.eccentricityAccum);
      var children = bowlIngredientsGroup.children;
      for (var i = 0; i < children.length; i++) {
        var mesh = children[i];
        var pieceRec = fsmCtx.placedPieces[i];
        if (!pieceRec) continue;
        var tf = computePieceLocalTransform(
          i,
          children.length,
          pieceRec.offsetX,
          pieceRec.offsetZ,
          lookup,
          pieceRec.id
        );
        mesh.userData.targetLocal = tf;
      }
    }

    function triggerOverloadExplosion() {
      SoundFX.playCollapseCrash();
      // お椀に積まれていた具材をすべてワールド空間の物理散乱破片へ変換（自動補正せず崩落したまま停止）
      var worldPos = new THREE.Vector3();
      var worldQuat = new THREE.Quaternion();
      while (bowlIngredientsGroup.children.length > 0) {
        var ch = bowlIngredientsGroup.children[0];
        ch.getWorldPosition(worldPos);
        ch.getWorldQuaternion(worldQuat);
        bowlIngredientsGroup.remove(ch);
        ch.position.copy(worldPos);
        ch.quaternion.copy(worldQuat);
        spilledDebrisGroup.add(ch);
        var ang = Math.random() * Math.PI * 2;
        var spd = 1.1 + Math.random() * 1.9;
        debrisItems.push({
          mesh: ch,
          vx: Math.cos(ang) * spd + 0.35,
          vy: 1.2 + Math.random() * 1.6,
          vz: Math.sin(ang) * spd + 0.25,
          vrx: (Math.random() - 0.5) * 7,
          vrz: (Math.random() - 0.5) * 7,
          floorY: counterTopY + 0.06,
          settled: false
        });
      }
    }

    function commitIngredientToState(ingredientId, dropOffsetX, dropOffsetZ, visualMesh) {
      var prevState = fsmCtx.currentState;
      var res = ST.applyIngredientDropInput(fsmCtx, {
        ingredientId: ingredientId,
        dropOffsetX: dropOffsetX,
        dropOffsetZ: dropOffsetZ
      });

      if (!res.accepted) {
        // ボウル外へ落とした場合は自動補正せず空振り落下
        SoundFX.playMissThud();
        spilledDebrisGroup.add(visualMesh);
        debrisItems.push({
          mesh: visualMesh,
          vx: dropOffsetX * 1.4,
          vy: 0.4,
          vz: dropOffsetZ * 1.4 + 0.5,
          vrx: 4.2,
          vrz: -3.5,
          floorY: counterTopY + 0.05,
          settled: false
        });
        return;
      }

      var spec = ST.INGREDIENT_CATALOG[ingredientId];
      SoundFX.playPlop(spec.category === 'MEAT_NOODLE', res.lookup.overloadRatio);
      joyPulse = 1.0;

      // ワールド座標からボウル内ローカル座標へ引き継ぎ
      var localPos = bowlIngredientsGroup.worldToLocal(visualMesh.position.clone());
      visualMesh.position.copy(localPos);
      visualMesh.traverse(function (c) {
        if (c.isMesh) c.userData = { hitKind: 'ACTIVE_BOWL' };
      });
      bowlIngredientsGroup.add(visualMesh);
      rebuildPileLayout();

      if (prevState !== 'STATE_FAIL_OVERLOAD_COLLAPSE' && fsmCtx.currentState === 'STATE_FAIL_OVERLOAD_COLLAPSE') {
        triggerOverloadExplosion();
      }
    }

    function resetWholeGame() {
      SoundFX.playSlideBowl();
      ST.dispatchTransition(fsmCtx, 'RESET_NEW_BOWL', { hitResetStack: true });
      checkoutTimerRef.ms = 0;

      while (bowlIngredientsGroup.children.length > 0) {
        bowlIngredientsGroup.remove(bowlIngredientsGroup.children[0]);
      }
      while (activeFlyingGroup.children.length > 0) {
        activeFlyingGroup.remove(activeFlyingGroup.children[0]);
      }
      while (spilledDebrisGroup.children.length > 0) {
        spilledDebrisGroup.remove(spilledDebrisGroup.children[0]);
      }
      flyingItems.length = 0;
      debrisItems.length = 0;
      coinVisualList.length = 0;
      coinInstanced.count = 0;
      coinInstanced.instanceMatrix.needsUpdate = true;

      soupSurfaceMesh.visible = false;
      utensilsGroup.visible = false;
      extraCoinTray.visible = false;
      woodenTrayMesh.visible = true;
      soupPourAnim = 0;
      joyPulse = 0.5;
      coinTowerQuakePulse = 0;
      sipAnimPulse = 0;

      bowlTiltPivot.rotation.set(0, 0, 0);
      bowlTiltPivot.position.set(0, 0.046, 0);
      scalePanMesh.position.y = 0.36;

      var st1 = ST.FSM_STATES.STAGE_1_VEG;
      bowlTargetPos.set(st1.bowlAnchorX, counterTopY, st1.bowlAnchorZ);
      bowlPos.copy(bowlTargetPos);
    }

    function spawnNewVisualCoin(coinIndex, totalColumns) {
      if (coinVisualList.length >= MAX_COINS) return;
      var activeCols = Math.max(1, Math.min(coinColumnSlots.length, totalColumns || 3));
      var colIdx = coinIndex % activeCols;
      var stackIdx = Math.floor(coinIndex / activeCols);
      coinVisualList.push({
        col: colIdx,
        stackIndex: stackIdx,
        dropProgress: 0,
        rotY: (coinIndex * 0.67) % (Math.PI * 2),
        offsetJitterX: Math.sin(coinIndex * 3.1) * 0.008,
        offsetJitterZ: Math.cos(coinIndex * 2.7) * 0.008
      });
      SoundFX.playCoinClink(coinIndex);
    }

    // ========================================================================
    // 7. ポインタ操作（タップ＆ドラッグのみ・3Dレイキャスト＆平面投影）
    // ========================================================================
    var raycaster = new THREE.Raycaster();
    var pointerNDC = new THREE.Vector2();
    var dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.75);
    var planeIntersect = new THREE.Vector3();

    var dragState = {
      mode: 'NONE', // 'NONE' | 'DRAG_INGREDIENT' | 'DRAG_BOWL' | 'ORBIT_CAMERA'
      pointerId: null,
      startClientX: 0,
      startClientY: 0,
      lastClientX: 0,
      lastClientY: 0,
      movedDistPx: 0,
      startTimeMs: 0,
      ingredientId: null,
      panHitOffset: { x: 0, z: 0 },
      dragMesh: null,
      bowlStartX: 0,
      bowlStartZ: 0,
      lastWorldX: 0,
      worldSpeed: 0
    };

    function updatePointerNDC(clientX, clientY) {
      var rect = renderer.domElement.getBoundingClientRect();
      pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    }

    function projectToHorizontalPlane(yHeight, outVec) {
      dragPlane.constant = -yHeight;
      raycaster.setFromCamera(pointerNDC, camera);
      return raycaster.ray.intersectPlane(dragPlane, outVec);
    }

    function collectRaycastTargets() {
      var targets = [];
      resetStackGroup.traverse(function (c) {
        if (c.isMesh) {
          c.userData.hitKind = 'RESET_STACK';
          targets.push(c);
        }
      });
      for (var i = 0; i < interactivePans.length; i++) {
        interactivePans[i].group.traverse(function (c) {
          if (c.isMesh) targets.push(c);
        });
      }
      for (var s = 0; s < stageTransferTargets.length; s++) {
        targets.push(stageTransferTargets[s]);
      }
      bowlCarrierGroup.traverse(function (c) {
        if (c.isMesh) targets.push(c);
      });
      targets.push(mainCoinTray, extraCoinTray, coinInstanced);
      return targets;
    }

    function onPointerDown(ev) {
      SoundFX.ensureAudio();
      if (dragState.mode !== 'NONE') return;

      updatePointerNDC(ev.clientX, ev.clientY);
      raycaster.setFromCamera(pointerNDC, camera);
      var hits = raycaster.intersectObjects(collectRaycastTargets(), false);

      dragState.pointerId = ev.pointerId;
      dragState.startClientX = ev.clientX;
      dragState.startClientY = ev.clientY;
      dragState.lastClientX = ev.clientX;
      dragState.lastClientY = ev.clientY;
      dragState.movedDistPx = 0;
      dragState.startTimeMs = performance.now();

      if (hits.length > 0) {
        var topHit = hits[0];
        var uData = topHit.object.userData || {};

        // 1) 空ボウル置き場タップ準備
        if (uData.hitKind === 'RESET_STACK') {
          dragState.mode = 'TAP_RESET_CANDIDATE';
          return;
        }

        // 2) 現在有効な段階の具材バットからのタップ／ドラッグ開始
        if (uData.hitKind === 'INGREDIENT_PAN') {
          var curPhase = ST.FSM_STATES[fsmCtx.currentState].phaseOrder;
          if (uData.stage === curPhase) {
            dragState.mode = 'DRAG_INGREDIENT';
            dragState.ingredientId = uData.ingredientId;
            // バット内のどこを触ったかを記録し、タップ時にも実入力座標オフセットとして状態遷移式に渡す
            var panObj = null;
            for (var pi = 0; pi < interactivePans.length; pi++) {
              if (interactivePans[pi].id === uData.ingredientId) {
                panObj = interactivePans[pi];
                break;
              }
            }
            var panWorld = new THREE.Vector3();
            if (panObj) panObj.group.getWorldPosition(panWorld);
            dragState.panHitOffset = {
              x: Math.max(-0.42, Math.min(0.42, (topHit.point.x - panWorld.x) * 1.15)),
              z: Math.max(-0.42, Math.min(0.42, (topHit.point.z - panWorld.z) * 1.15))
            };

            var dragMesh = buildIngredientMesh(uData.ingredientId);
            dragMesh.position.copy(topHit.point);
            dragMesh.position.y += 0.18;
            activeFlyingGroup.add(dragMesh);
            dragState.dragMesh = dragMesh;
            return;
          } else if (
            (fsmCtx.currentState === 'STAGE_1_VEG' && uData.stage === 2) ||
            (fsmCtx.currentState === 'STAGE_2_MEAT_NOODLE' && uData.stage === 1)
          ) {
            // 隣の棚をタップした場合もスムーズにお椀を移動できる
            dragState.mode = 'TAP_STATION_CANDIDATE';
            dragState.targetStage = uData.stage;
            return;
          }
        }

        // 3) お椀自体のドラッグ移動（または終端状態での摂食タップ）
        if (uData.hitKind === 'ACTIVE_BOWL') {
          if (fsmCtx.currentState === 'STAGE_1_VEG' || fsmCtx.currentState === 'STAGE_2_MEAT_NOODLE') {
            dragState.mode = 'DRAG_BOWL';
            dragState.bowlStartX = bowlPos.x;
            dragState.bowlStartZ = bowlPos.z;
            dragState.lastWorldX = bowlPos.x;
            dragState.worldSpeed = 0;
            return;
          } else if (fsmCtx.currentState === 'STATE_END_MODEST_RELIEF') {
            dragState.mode = 'TAP_SIP_CANDIDATE';
            return;
          }
        }

        // 4) 次のステーションマットまたはレジ秤のタップ候補
        if (uData.hitKind === 'STATION_TARGET') {
          dragState.mode = 'TAP_STATION_CANDIDATE';
          dragState.targetStage = uData.targetStage;
          return;
        }

        // 5) 終端状態でのコイン山タップ候補
        if (uData.hitKind === 'COIN_TOWER') {
          dragState.mode = 'TAP_COIN_CANDIDATE';
          return;
        }
      }

      // 背景ドラッグ：透視投影カメラをオービット／チルトさせて3D遠近を自在に変化させる
      dragState.mode = 'ORBIT_CAMERA';
    }

    function onPointerMove(ev) {
      if (dragState.mode === 'NONE' || ev.pointerId !== dragState.pointerId) return;

      var dxPx = ev.clientX - dragState.lastClientX;
      var dyPx = ev.clientY - dragState.lastClientY;
      dragState.movedDistPx += Math.hypot(dxPx, dyPx);
      dragState.lastClientX = ev.clientX;
      dragState.lastClientY = ev.clientY;

      updatePointerNDC(ev.clientX, ev.clientY);

      if (dragState.mode === 'DRAG_INGREDIENT' && dragState.dragMesh) {
        var pileHoverY = counterTopY + 0.68 + fsmCtx.elements.bowlPile.heightScale * 0.48;
        if (projectToHorizontalPlane(pileHoverY, planeIntersect)) {
          dragState.dragMesh.position.set(planeIntersect.x, pileHoverY, planeIntersect.z);
          dragState.dragMesh.rotation.y += dxPx * 0.015;
          dropShadowIndicator.visible = true;
          dropShadowIndicator.position.set(
            planeIntersect.x,
            counterTopY + 0.52 + fsmCtx.elements.bowlPile.heightScale * 0.36,
            planeIntersect.z
          );
        }
      } else if (dragState.mode === 'DRAG_BOWL') {
        if (projectToHorizontalPlane(counterTopY + 0.25, planeIntersect)) {
          var clampedX = Math.max(-2.75, Math.min(2.65, planeIntersect.x));
          var clampedZ = Math.max(0.32, Math.min(0.95, planeIntersect.z));
          var instSpeed = Math.abs(clampedX - dragState.lastWorldX) * 18;
          dragState.worldSpeed = dragState.worldSpeed * 0.65 + instSpeed * 0.35;
          dragState.lastWorldX = clampedX;
          bowlPos.x = clampedX;
          bowlPos.z = clampedZ;
          bowlTargetPos.copy(bowlPos);
        }
      } else if (dragState.mode === 'ORBIT_CAMERA') {
        camOrbitYaw = Math.max(-0.62, Math.min(0.62, camOrbitYaw - dxPx * 0.0042));
        camOrbitPitch = Math.max(-0.22, Math.min(0.36, camOrbitPitch + dyPx * 0.0034));
      }
    }

    function moveBowlToStationIfAllowed(targetStage, dropDist, dragSpeed) {
      var prev = fsmCtx.currentState;
      var tr = ST.dispatchTransition(fsmCtx, 'MOVE_STATION', {
        targetStage: targetStage,
        dropDistance: dropDist,
        dragSpeed: dragSpeed
      });
      if (tr.transitioned) {
        if (fsmCtx.currentState === 'STATE_FAIL_OVERLOAD_COLLAPSE') {
          triggerOverloadExplosion();
          return;
        }
        var stDef = ST.FSM_STATES[fsmCtx.currentState];
        bowlTargetPos.set(stDef.bowlAnchorX, counterTopY, stDef.bowlAnchorZ);
        if (fsmCtx.currentState === 'STAGE_3_CHECKOUT' && prev !== 'STAGE_3_CHECKOUT') {
          woodenTrayMesh.visible = false;
          SoundFX.playScaleClunk(fsmCtx.elements.bowlPile.totalMass);
        } else {
          SoundFX.playSlideBowl();
        }
      } else {
        // 遷移条件不成立（空のお椀で会計しようとした等）の場合は元のステーション位置へ戻る
        var curDef = ST.FSM_STATES[fsmCtx.currentState];
        bowlTargetPos.set(curDef.bowlAnchorX, counterTopY, curDef.bowlAnchorZ);
      }
    }

    function onPointerUp(ev) {
      if (dragState.mode === 'NONE' || ev.pointerId !== dragState.pointerId) return;
      dropShadowIndicator.visible = false;
      var isTap = dragState.movedDistPx < 14;

      if (dragState.mode === 'TAP_RESET_CANDIDATE' && isTap) {
        resetWholeGame();
      } else if (dragState.mode === 'DRAG_INGREDIENT' && dragState.dragMesh) {
        var mesh = dragState.dragMesh;
        var ingId = dragState.ingredientId;
        dragState.dragMesh = null;

        if (isTap) {
          // タップ投入：バット上のタップ位置オフセットを反映したボウル内座標へ放物線飛行させる
          var targetOffX = dragState.panHitOffset.x * 0.55;
          var targetOffZ = dragState.panHitOffset.z * 0.55;
          flyingItems.push({
            mesh: mesh,
            ingredientId: ingId,
            startPos: mesh.position.clone(),
            offsetX: targetOffX,
            offsetZ: targetOffZ,
            progress: 0
          });
        } else {
          // ドラッグ＆ドロップ投入：実際の3Dドロップ座標とボウル中心の距離を直接評価（外れれば空振り落下！）
          var offX = mesh.position.x - bowlPos.x;
          var offZ = mesh.position.z - bowlPos.z;
          activeFlyingGroup.remove(mesh);
          commitIngredientToState(ingId, offX, offZ, mesh);
        }
      } else if (dragState.mode === 'DRAG_BOWL') {
        // ドロップされた3D座標から最も近いステーションとの距離とドラッグ速度を評価
        var stationAnchors = [
          { stage: 1, x: ST.FSM_STATES.STAGE_1_VEG.bowlAnchorX, z: ST.FSM_STATES.STAGE_1_VEG.bowlAnchorZ },
          { stage: 2, x: ST.FSM_STATES.STAGE_2_MEAT_NOODLE.bowlAnchorX, z: ST.FSM_STATES.STAGE_2_MEAT_NOODLE.bowlAnchorZ },
          { stage: 3, x: ST.FSM_STATES.STAGE_3_CHECKOUT.bowlAnchorX, z: ST.FSM_STATES.STAGE_3_CHECKOUT.bowlAnchorZ }
        ];
        var best = stationAnchors[0];
        var bestDist = 999;
        for (var sa = 0; sa < stationAnchors.length; sa++) {
          var d = Math.hypot(bowlPos.x - stationAnchors[sa].x, bowlPos.z - stationAnchors[sa].z);
          if (d < bestDist) {
            bestDist = d;
            best = stationAnchors[sa];
          }
        }
        moveBowlToStationIfAllowed(best.stage, bestDist, dragState.worldSpeed);
      } else if (dragState.mode === 'TAP_STATION_CANDIDATE' && isTap) {
        moveBowlToStationIfAllowed(dragState.targetStage, 0.20, 0.75);
      } else if (dragState.mode === 'TAP_SIP_CANDIDATE' && isTap) {
        var sipRes = ST.applyTerminalAction(fsmCtx, 'SIP_SOUP');
        if (sipRes.executed) {
          sipAnimPulse = 1.0;
          joyPulse = 0.85;
          SoundFX.playPlop(false, 0.2);
        }
      } else if (dragState.mode === 'TAP_COIN_CANDIDATE' && isTap) {
        var actionId = fsmCtx.currentState === 'STATE_END_EXTREME_TREMOR' ? 'QUAKE_COIN_TOWER' : 'POKE_COIN_STACK';
        var pokeRes = ST.applyTerminalAction(fsmCtx, actionId);
        if (pokeRes.executed) {
          coinTowerQuakePulse = 1.0;
          SoundFX.playCoinClink(fsmCtx.elements.coinStacker.spawnedCoins + 8);
        }
      }

      dragState.mode = 'NONE';
      dragState.pointerId = null;
    }

    var dom = renderer.domElement;
    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    dom.addEventListener(
      'wheel',
      function (ev) {
        ev.preventDefault();
        camDollyOffset = Math.max(-1.05, Math.min(1.25, camDollyOffset + ev.deltaY * 0.0014));
      },
      { passive: false }
    );

    window.addEventListener('resize', function () {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    });

    // ========================================================================
    // 8. 毎フレーム更新ループ（伝播ルール実行・メッシュ同期・透視カメラ遠近追従）
    // ========================================================================
    var prevTime = performance.now();

    function animate(nowMs) {
      requestAnimationFrame(animate);
      var dtSec = Math.min(0.05, Math.max(0.001, (nowMs - prevTime) / 1000));
      var dtMs = dtSec * 1000;
      prevTime = nowMs;
      var timeSec = nowMs * 0.001;

      joyPulse = Math.max(0, joyPulse - dtSec * 2.2);
      coinTowerQuakePulse = Math.max(0, coinTowerQuakePulse - dtSec * 2.4);
      sipAnimPulse = Math.max(0, sipAnimPulse - dtSec * 2.0);

      // 1) 放物線飛行中のタップ具材更新
      for (var fi = flyingItems.length - 1; fi >= 0; fi--) {
        var fItem = flyingItems[fi];
        fItem.progress += dtSec * 3.1;
        var t = Math.min(1, fItem.progress);
        var destY = counterTopY + 0.36 + fsmCtx.elements.bowlPile.heightScale * 0.42;
        var destX = bowlPos.x + fItem.offsetX;
        var destZ = bowlPos.z + fItem.offsetZ;
        fItem.mesh.position.x = fItem.startPos.x + (destX - fItem.startPos.x) * t;
        fItem.mesh.position.z = fItem.startPos.z + (destZ - fItem.startPos.z) * t;
        fItem.mesh.position.y =
          fItem.startPos.y + (destY - fItem.startPos.y) * t + Math.sin(t * Math.PI) * 0.55;
        fItem.mesh.rotation.y += dtSec * 5.0;
        if (t >= 1) {
          activeFlyingGroup.remove(fItem.mesh);
          flyingItems.splice(fi, 1);
          commitIngredientToState(fItem.ingredientId, fItem.offsetX, fItem.offsetZ, fItem.mesh);
        }
      }

      // 2) 第3段階：会計計量〜コイン積算〜主人公戦慄＆麻辣湯完成の状態伝播
      if (fsmCtx.currentState === 'STAGE_3_CHECKOUT') {
        var stepRes = ST.stepCheckoutPropagation(fsmCtx, dtMs, checkoutTimerRef);
        for (var sc = 0; sc < stepRes.spawnedThisTick; sc++) {
          var idxToSpawn = fsmCtx.elements.coinStacker.spawnedCoins - stepRes.spawnedThisTick + sc;
          spawnNewVisualCoin(idxToSpawn, fsmCtx.elements.coinStacker.coinColumns);
        }
        if (stepRes.stateChanged) {
          var isDreadEnd = fsmCtx.currentState === 'STATE_END_EXTREME_TREMOR' || fsmCtx.currentState === 'STATE_END_MID_SHIVER';
          SoundFX.playSoupFinish(isDreadEnd);
        }
      }

      // 3) お椀のスライド追従・沈み込み・過負荷揺れ／横転
      if (dragState.mode !== 'DRAG_BOWL') {
        bowlPos.lerp(bowlTargetPos, Math.min(1, dtSec * 8.5));
      }

      var scaleCompression = fsmCtx.elements.weighingScale.compression || 0;
      scalePanMesh.position.y = 0.36 - scaleCompression;

      var onScale =
        fsmCtx.currentState === 'STAGE_3_CHECKOUT' ||
        fsmCtx.currentState === 'STATE_END_MODEST_RELIEF' ||
        fsmCtx.currentState === 'STATE_END_MID_SHIVER' ||
        fsmCtx.currentState === 'STATE_END_EXTREME_TREMOR';

      var carrierBaseY = onScale
        ? counterTopY + 0.35 - scaleCompression
        : counterTopY - fsmCtx.elements.bowlPile.bowlSink * 0.16;

      bowlCarrierGroup.position.set(bowlPos.x, carrierBaseY, bowlPos.z);
      bowlContactAO.position.set(bowlPos.x, (onScale ? counterTopY + 0.365 - scaleCompression : counterTopY + 0.005), bowlPos.z);
      bowlContactAO.visible = fsmCtx.currentState !== 'STATE_FAIL_OVERLOAD_COLLAPSE';

      if (fsmCtx.currentState === 'STATE_FAIL_OVERLOAD_COLLAPSE') {
        // 自動補正を行わず横転したまま静止
        bowlTiltPivot.rotation.z = lerpVal(bowlTiltPivot.rotation.z, 1.32, Math.min(1, dtSec * 9));
        bowlTiltPivot.rotation.x = lerpVal(bowlTiltPivot.rotation.x, 0.35, Math.min(1, dtSec * 9));
        bowlTiltPivot.position.y = lerpVal(bowlTiltPivot.position.y, 0.34, Math.min(1, dtSec * 9));
      } else {
        var swayAmp = fsmCtx.elements.bowlCarrier.swayAngle || 0.015;
        var swaySpeed = fsmCtx.elements.bowlCarrier.status === 'PRECARIOUS_TILT' ? 11.5 : 2.6;
        bowlTiltPivot.rotation.z = Math.sin(timeSec * swaySpeed) * swayAmp;
        bowlTiltPivot.rotation.x = Math.cos(timeSec * swaySpeed * 0.85) * swayAmp * 0.7;
        bowlTiltPivot.position.y = 0.046;
      }

      // お椀内の各具材メッシュをデータ表の山形状へ滑らかに整列
      var stackedChildren = bowlIngredientsGroup.children;
      for (var bi = 0; bi < stackedChildren.length; bi++) {
        var sMesh = stackedChildren[bi];
        var tf = sMesh.userData.targetLocal;
        if (tf) {
          sMesh.position.x = lerpVal(sMesh.position.x, tf.x, Math.min(1, dtSec * 12));
          sMesh.position.y = lerpVal(sMesh.position.y, tf.y - sipAnimPulse * 0.03, Math.min(1, dtSec * 12));
          sMesh.position.z = lerpVal(sMesh.position.z, tf.z, Math.min(1, dtSec * 12));
          sMesh.rotation.set(tf.rotX, tf.rotY, tf.rotZ);
        }
      }

      // 4) 散乱落下具材（過負荷破綻またはボウル外空振り）の物理シミュレーション
      for (var di = 0; di < debrisItems.length; di++) {
        var deb = debrisItems[di];
        if (deb.settled) continue;
        deb.vy -= 9.2 * dtSec;
        deb.mesh.position.x += deb.vx * dtSec;
        deb.mesh.position.y += deb.vy * dtSec;
        deb.mesh.position.z += deb.vz * dtSec;
        deb.mesh.rotation.x += deb.vrx * dtSec;
        deb.mesh.rotation.z += deb.vrz * dtSec;

        var overCounter = Math.abs(deb.mesh.position.x) < 4.2 && deb.mesh.position.z > -0.8 && deb.mesh.position.z < 1.18;
        var groundLevel = overCounter ? deb.floorY : -0.88;
        if (deb.mesh.position.y <= groundLevel) {
          deb.mesh.position.y = groundLevel;
          deb.vy = -deb.vy * 0.32;
          deb.vx *= 0.62;
          deb.vz *= 0.62;
          deb.vrx *= 0.55;
          deb.vrz *= 0.55;
          if (Math.abs(deb.vy) < 0.14 && Math.hypot(deb.vx, deb.vz) < 0.08) {
            deb.settled = true;
          }
        }
      }

      // 5) 会計コインの山のアニメーション更新（InstancedMesh）
      extraCoinTray.visible = Boolean(fsmCtx.elements.coinStacker.extraTrayActive);
      coinInstanced.count = coinVisualList.length;
      var chuteWorldPos = new THREE.Vector3(3.77, counterTopY + 0.68, 0.37);
      for (var cvi = 0; cvi < coinVisualList.length; cvi++) {
        var cv = coinVisualList[cvi];
        cv.dropProgress = Math.min(1, cv.dropProgress + dtSec * 5.6);
        var slotXY = coinColumnSlots[cv.col];
        var targetY = counterTopY + 0.032 + cv.stackIndex * 0.034;
        var towerSway =
          cv.stackIndex *
          0.0022 *
          Math.sin(timeSec * 9.0 + cv.col) *
          (1 + coinTowerQuakePulse * 4.5 + (fsmCtx.elements.protagonist.tremorAmp > 0.05 ? 1.8 : 0.2));

        var p = cv.dropProgress;
        var ease = 1 - Math.pow(1 - p, 3);
        var cxPos = lerpVal(chuteWorldPos.x, slotXY[0] + cv.offsetJitterX + towerSway, ease);
        var czPos = lerpVal(chuteWorldPos.z, slotXY[1] + cv.offsetJitterZ, ease);
        var cyPos =
          lerpVal(chuteWorldPos.y, targetY, ease) +
          (p < 1 ? Math.sin(p * Math.PI) * 0.18 : 0) +
          coinTowerQuakePulse * 0.025 * Math.sin(cvi * 0.9 + timeSec * 30);

        dummy.position.set(cxPos, cyPos, czPos);
        dummy.rotation.set((1 - ease) * 1.4, cv.rotY, towerSway * 1.8);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        coinInstanced.setMatrixAt(cvi, dummy.matrix);
      }
      if (coinVisualList.length > 0) {
        coinInstanced.instanceMatrix.needsUpdate = true;
      }

      // 6) 完成麻辣湯の赤いスープ水面・レンゲと箸・湯気更新
      var soupReady = fsmCtx.elements.soupStation.status === 'POURED';
      soupSurfaceMesh.visible = soupReady;
      if (soupReady) {
        soupPourAnim = Math.min(1, soupPourAnim + dtSec * 2.2);
        var sLvl = fsmCtx.elements.soupStation.soupLevel;
        soupSurfaceMesh.position.y = 0.24 + 0.21 * soupPourAnim * sLvl;
        var sScale = 0.78 + 0.22 * soupPourAnim * sLvl;
        soupSurfaceMesh.scale.set(sScale, 1, sScale);
        soupSurfaceMesh.rotation.y = timeSec * 0.18;
      }
      utensilsGroup.visible = Boolean(fsmCtx.elements.soupStation.utensilsPlaced);
      if (utensilsGroup.visible) {
        utensilsGroup.position.y = -sipAnimPulse * 0.07;
        utensilsGroup.rotation.z = sipAnimPulse * 0.14;
      }

      // 湯気ビルボード更新
      for (var spi = 0; spi < STEAM_COUNT; spi++) {
        var spRec = steamParticles[spi];
        spRec.phase = (spRec.phase + dtSec * spRec.speed) % 1.0;
        var activeSteam = !spRec.isBowlSteam || soupReady;
        if (!activeSteam) {
          dummy.scale.set(0.0001, 0.0001, 0.0001);
          dummy.position.set(0, -10, 0);
        } else {
          var baseX = spRec.isBowlSteam ? bowlPos.x : 1.65;
          var baseY = spRec.isBowlSteam ? carrierBaseY + 0.56 + fsmCtx.elements.bowlPile.heightScale * 0.35 : 0.58;
          var baseZ = spRec.isBowlSteam ? bowlPos.z : -1.35;
          var life = spRec.phase;
          var drift = Math.sin(timeSec * 1.8 + spi) * 0.08 * life;
          dummy.position.set(baseX + spRec.offsetX + drift, baseY + life * 0.95, baseZ + spRec.offsetZ);
          dummy.quaternion.copy(camera.quaternion);
          var puffScale = (0.38 + life * 0.85) * Math.sin(life * Math.PI);
          dummy.scale.setScalar(Math.max(0.001, puffScale));
        }
        dummy.updateMatrix();
        steamInstanced.setMatrixAt(spi, dummy.matrix);
      }
      steamInstanced.instanceMatrix.needsUpdate = true;

      // 7) 非言語誘導ライト＆空ボウルスタックの呼吸アニメーション
      var pulse = 0.5 + 0.5 * Math.sin(timeSec * 4.2);
      if (fsmCtx.currentState === 'STAGE_1_VEG') {
        affordanceGlowLight.position.set(0.15, 1.35, 0.72);
        affordanceGlowLight.intensity = fsmCtx.elements.bowlPile.totalCount > 0 ? 0.65 + pulse * 0.55 : 0.35;
      } else if (fsmCtx.currentState === 'STAGE_2_MEAT_NOODLE') {
        affordanceGlowLight.position.set(2.38, 1.35, 0.56);
        affordanceGlowLight.intensity = fsmCtx.elements.bowlPile.totalCount > 0 ? 0.75 + pulse * 0.65 : 0.3;
      } else if (ST.FSM_STATES[fsmCtx.currentState].isTerminal) {
        affordanceGlowLight.position.set(-3.55, 1.25, 0.55);
        affordanceGlowLight.intensity = 0.85 + pulse * 0.75;
        spareBowls[3].position.y = 0.02 + 3 * 0.115 + pulse * 0.035;
      }

      // 8) 主人公リグの感情・青ざめ・冷や汗・震え更新
      protagonistRig.update(timeSec, fsmCtx.elements.protagonist, joyPulse);

      // 9) 透視投影カメラの動的追従（ステージ進行＋お椀ドラッグ視差＋ユーザー3Dオービット＋激震シェイク）
      var preset = ST.FSM_STATES[fsmCtx.currentState].cameraPreset;
      var pileTallZoom = Math.min(0.85, fsmCtx.elements.bowlPile.heightScale * 0.22 + (coinVisualList.length > 50 ? 0.38 : 0));
      var baseOffsetX = preset.posX - preset.lookX;
      var baseOffsetY = preset.posY - preset.lookY + pileTallZoom * 0.35;
      var baseOffsetZ = preset.posZ - preset.lookZ + camDollyOffset + pileTallZoom * 0.55;

      // お椀をドラッグしている間はカメラ注視点もお椀の実3D位置へ追従して遠近が滑らかに変化する
      var dragTrackWeight = dragState.mode === 'DRAG_BOWL' ? 0.68 : 0.18;
      var targetLookX = lerpVal(preset.lookX, bowlPos.x, dragTrackWeight);
      var targetLookY = preset.lookY + pileTallZoom * 0.18;
      var targetLookZ = lerpVal(preset.lookZ, bowlPos.z * 0.45, dragTrackWeight);

      var radiusXZ = Math.hypot(baseOffsetX, baseOffsetZ);
      var baseAngle = Math.atan2(baseOffsetX, baseOffsetZ) + camOrbitYaw;
      var desiredCamX = targetLookX + Math.sin(baseAngle) * radiusXZ;
      var desiredCamZ = targetLookZ + Math.cos(baseAngle) * radiusXZ;
      var desiredCamY = Math.max(0.65, targetLookY + baseOffsetY + camOrbitPitch * 2.1);

      smoothCamPos.lerp(new THREE.Vector3(desiredCamX, desiredCamY, desiredCamZ), Math.min(1, dtSec * 5.2));
      smoothCamLook.lerp(new THREE.Vector3(targetLookX, targetLookY, targetLookZ), Math.min(1, dtSec * 6.0));

      var camShake = fsmCtx.elements.protagonist.cameraShakeAmp + coinTowerQuakePulse * 0.015;
      var shakeX = camShake > 0 ? Math.sin(timeSec * 53) * camShake : 0;
      var shakeY = camShake > 0 ? Math.cos(timeSec * 61) * camShake * 0.8 : 0;

      camera.position.set(smoothCamPos.x + shakeX, smoothCamPos.y + shakeY, smoothCamPos.z);
      camera.lookAt(smoothCamLook.x + shakeX * 0.4, smoothCamLook.y + shakeY * 0.4, smoothCamLook.z);
      if (Math.abs(camera.fov - preset.fov) > 0.05) {
        camera.fov = lerpVal(camera.fov, preset.fov, Math.min(1, dtSec * 4));
        camera.updateProjectionMatrix();
      }

      renderer.render(scene, camera);
    }

    requestAnimationFrame(animate);

    // 自動検証およびデバッグ検査フックを公開
    window.__verifyInteractiveStates = ST.verifyInteractiveStates;
    window.__malatangRuntime = {
      getStateContext: function () { return fsmCtx; },
      getMaterialNames: function () { return Object.keys(mats); },
      resetGame: resetWholeGame
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
  } else {
    initApp();
  }
})();

/* =============================================================================
 * 【3D品質仕様 完了条件5】全マテリアルと使用マップ（map / bumpMap / roughnessMap 等）の対応表
 * シーン内の主要物・背景・キャラクター・エフェクトを構成する全33マテリアルの完全一覧：
 *
 *  1. MAT_FLOOR_TERRAZZO      (地面・石材テラゾー床タイル, 1024×1024) : map, bumpMap, roughnessMap
 *  2. MAT_WOOD_WALNUT         (濃色ウォールナット天板・梁・柱・レジ筐体・丸卓, 512×512) : map, bumpMap, roughnessMap
 *  3. MAT_WOOD_BAMBOO         (お椀スライド竹木盆・竹箸, 512×512) : map, bumpMap, roughnessMap
 *  4. MAT_WALL_BRICK          (店舗奥の石・レンガ漆喰壁, 512×512) : map, bumpMap, roughnessMap
 *  5. MAT_FABRIC_APRON        (主人公の臙脂色織布エプロン・客席丸椅子座面, 512×512) : map, bumpMap, roughnessMap
 *  6. MAT_FABRIC_TUNIC        (主人公の紺色織布シャツ・袖, 512×512) : map, bumpMap, roughnessMap
 *  7. MAT_FABRIC_MAT          (各段階のボウル置き麻織ランチョンマット, 512×512) : map, bumpMap, roughnessMap
 *  8. MAT_FABRIC_LANTERN      (天井吊り提灯の絹布シェード, 512×512) : map, bumpMap, roughnessMap, emissiveMap
 *  9. MAT_METAL_STAINLESS     (冷蔵ショーケース枠・具材バット・秤ピストン支柱, 512×512) : map, bumpMap, roughnessMap
 * 10. MAT_METAL_BRASS         (レジ真鍮計量皿・コイントレイ・拡張トレイ・射出管, 512×512) : map, bumpMap, roughnessMap
 * 11. MAT_METAL_GOLD_COIN     (会計で積み上がる面取り金貨コイン InstancedMesh, 512×512) : map, bumpMap, roughnessMap
 * 12. MAT_METAL_COPPER        (厨房の槌目銅製麻辣湯寸胴鍋, 512×512) : map, bumpMap, roughnessMap
 * 13. MAT_CERAMIC_MAIN_BOWL   (主役の大ぶり釉薬お椀外面, 512×512) : map, bumpMap, roughnessMap
 * 14. MAT_CERAMIC_IVORY       (お椀見込み内面・空ボウルスタック・白磁レンゲ, 512×512) : map, bumpMap, roughnessMap
 * 15. MAT_LIQUID_SPICY_SOUP   (完成麻辣湯および銅鍋の紅油ラー油スープ水面, 512×512) : map, bumpMap, roughnessMap
 * 16. MAT_LIQUID_CHILLED_ICE  (冷蔵ケース敷き氷水面・クラッシュアイス結晶 InstancedMesh, 512×512) : map, bumpMap, roughnessMap
 * 17. MAT_ORGANIC_LEAF        (青菜の翡翠葉脈表面, 512×512) : map, bumpMap, roughnessMap
 * 18. MAT_ORGANIC_STALK       (青菜の白茎・白菜芯・きのこ軸, 512×512) : map, bumpMap, roughnessMap
 * 19. MAT_ORGANIC_CABBAGE     (白菜の縮れ黄緑葉表面, 512×512) : map, bumpMap, roughnessMap
 * 20. MAT_ORGANIC_MUSHROOM    (飾り切り椎茸きのこ傘表面, 512×512) : map, bumpMap, roughnessMap
 * 21. MAT_ORGANIC_LOTUS_TOFU  (穴あきレンコン輪切り・面取り木綿豆腐表面, 512×512) : map, bumpMap, roughnessMap
 * 22. MAT_ORGANIC_NOODLE_GLASS(春雨ループ束表面, 512×512) : map, bumpMap, roughnessMap
 * 23. MAT_ORGANIC_NOODLE_GOLD (中華ちぢれ麺束表面, 512×512) : map, bumpMap, roughnessMap
 * 24. MAT_ORGANIC_MEAT        (霜降り薄切り肉リボン・エビ尾ヒレ表面, 512×512) : map, bumpMap, roughnessMap
 * 25. MAT_ORGANIC_MEATBALL    (手ごね肉団子表面, 512×512) : map, bumpMap, roughnessMap
 * 26. MAT_ORGANIC_SHRIMP      (C字むきエビ胴体表面, 512×512) : map, bumpMap, roughnessMap
 * 27. MAT_ORGANIC_YUBA        (折り湯葉リボン表面, 512×512) : map, bumpMap, roughnessMap
 * 28. MAT_PROTAGONIST_SKIN    (主人公の頭部・手肌表面［暖色⇔青ざめ色調補間］, 512×512) : map, bumpMap, roughnessMap
 * 29. MAT_PROTAGONIST_HAIR    (主人公の髪・眉・瞳・口部, 512×512) : map, bumpMap, roughnessMap
 * 30. MAT_PROTAGONIST_EYE_WHITE(主人公の白目・額と頬の冷や汗水滴粒, 512×512) : map, bumpMap, roughnessMap
 * 31. MAT_SKY_GRADIENT        (夕暮れグラデーション空天球ドーム, 512×512) : map
 * 32. MAT_CONTACT_AO          (全接地物の接触影AOデカール InstancedMesh/動的ボウル影, 512×512) : map (RGBA alpha)
 * 33. MAT_STEAM_PUFF          (熱々麻辣湯および銅鍋の湯気雲 InstancedMesh, 512×512) : map (RGBA alpha)
 *
 * =============================================================================
 * 【連鎖と蓄積・2段階以上の状態伝播ルール明示】
 * - 溜まるもの（2種類以上の蓄積）：
 *   (1) 蓄積1：お椀の具材の山 (bowlPile.totalMass / heightScale / overloadRatio)
 *       野菜・きのこ（土台安定度を高めつつ嵩を増す）と、麺・肉・団子（高密度・高単価で質量と過負荷を急増させる）が実メッシュとしてお椀に積層。
 *   (2) 蓄積2：レジ台に積み上がるコインの山 (coinStacker.spawnedCoins / towerTier)
 *       データ表 PILE_AND_COIN_MATRIX[vegBucket][meatBucket] から引かれた枚数が真鍮トレイ上に金貨タワーとして蓄積。
 *
 * - 状態伝播系統1（盛り付け過負荷連鎖）：
 *   入力（具材ID選択＋お椀上のドロップ3D偏心座標 offsetX, offsetZ）
 *   → 要素A `bowlPile` の蓄積質量・偏心過負荷度 `overloadRatio` が更新（ボウル捕獲半径外 `radialRatio > 1.0` は自動補正せず空振り落下）
 *   → 要素B `bowlCarrier` が `overloadRatio >= 0.72` で動揺警告 `PRECARIOUS_TILT`、`>= 1.0` で支持破断 `TIPPING_RUPTURE` を条件発火
 *   → 要素C `FSM` と具材群・主人公が `TIPPING_RUPTURE` を参照して `STATE_FAIL_OVERLOAD_COLLAPSE` へ遷移（お椀横転・具材散乱・主人公頭抱え硬直）。
 *
 * - 状態伝播系統2（会計計量〜コイン山積層〜戦慄＆麻辣湯完成連鎖）：
 *   入力（山盛りお椀のレジ秤へのドラッグ配置 `dropDistance <= 1.25`）
 *   → 要素A `weighingScale` の皿がお椀の `totalMass` に応じて沈み込み `WEIGH_LOCKED` を発火
 *   → 要素B `coinStacker` が `WEIGH_LOCKED` を参照してコインを1枚ずつ射出積層し `spawnedCoins` と `towerTier` を更新、完了時に `DISPENSE_COMPLETE` を発火
 *   → 要素C `protagonist` が `spawnedCoins` を毎フレーム参照して肌色・冷や汗・震え振幅を4段階遷移させ、`DISPENSE_COMPLETE` で `soupStation` の赤い麻辣スープ注入と3種の排他的成立到達状態が発火。
 *
 * =============================================================================
 * 【インタラクティブ実装完了条件4】有効入力範囲内の3つの具体的入力値による排他的到達状態検証（window.__verifyInteractiveStates() 実行結果と一致）
 *
 * 1. [ケース1：控えめ最小側入力]
 *    - 具体的入力値：第1段階で qingcai×1 (offset 0.06, 0.04), hakusai×1 (offset -0.05, 0.06) を投入 → 第2段階へ移動(targetStage=2, dropDistance=0.25) → harusame×1 (offset 0.04, -0.03) を投入 → 第3段階レジ秤へ移動(targetStage=3, dropDistance=0.30, dragSpeed=0.8)
 *    - 発火条件式：`coinStacker.status === "DISPENSE_COMPLETE" && spawnedCoins >= 1 && spawnedCoins <= 18` （実測 `spawnedCoins = 11`, `overloadRatio = 0.2304 < 1.0`）
 *    - 到達状態ID：`STATE_END_MODEST_RELIEF` （目標成立状態①）
 *    - 発生する構造変化：お椀に赤い麻辣スープ面と湯気が出現し、お椀縁に白磁レンゲと竹箸メッシュが追加配置される。レジ台には2列11枚の小山コインのみ配置。主人公は `RELIEVED_SMILE`（暖色肌・冷や汗0・震え0）。次操作としてお椀タップによる摂食アクション `SIP_SOUP` および空ボウル置き場リセット `RESET_NEW_BOWL` が有効。
 *
 * 2. [ケース2：範囲中央〜高めの山盛り入力]
 *    - 具体的入力値：第1段階で野菜6個（qingcai×2, hakusai×1, kinoko×1, renkon×1, tofu×1, offset≤0.12）を投入して土台を形成 → 第2段階へ移動 → 麺・肉・団子・エビ・湯葉を計10個投入 → 第3段階レジ秤へ移動(targetStage=3, dropDistance=0.30, dragSpeed=0.9)
 *    - 発火条件式：`coinStacker.status === "DISPENSE_COMPLETE" && spawnedCoins >= 45` （実測 `spawnedCoins = 108`, `overloadRatio = 0.6466 < 1.0`）
 *    - 到達状態ID：`STATE_END_EXTREME_TREMOR` （目標成立状態③ ※中間入力の野菜3＋麺肉3＝36枚では `19 <= spawnedCoins <= 44` により `STATE_END_MID_SHIVER` へ分岐）
 *    - 発生する構造変化：拡張真鍮コイントレイが追加出現し9列108枚の巨大コイン塔がそびえ立つ。赤い麻辣スープは注がれるがレンゲ・竹箸は非表示。主人公は `EXTREME_TREMOR_PALE`（真っ青な肌 `pallorBlend=1.0`、冷や汗7粒メッシュ出現、全身激震 `tremorAmp=0.082`＋カメラ微振動 `cameraShakeAmp=0.025`）。摂食操作 `SIP_SOUP` は不可となり、巨大コイン塔タップ共鳴アクション `QUAKE_COIN_TOWER` と空ボウルリセットのみ有効。
 *
 * 3. [ケース3：土台無視・偏心過負荷の最大側入力]
 *    - 具体的入力値：第1段階で野菜0個（土台なし）のまま第2段階へ移動 → 重い meatball / sliced_meat / shrimp 計7個をお椀の縁寄り座標（`offsetX = 0.41..0.45, offsetZ = 0.35..0.39`, `radialRatio ≈ 0.79`）へ連続投入
 *    - 発火条件式：`bowlCarrier.status === "TIPPING_RUPTURE" && bowlPile.overloadRatio >= 1.0` （実測 `overloadRatio = 1.0069 >= 1.0`）
 *    - 到達状態ID：`STATE_FAIL_OVERLOAD_COLLAPSE` （自動補正を行わない目標不成立状態）
 *    - 発生する構造変化：自動補正を行わず主役のお椀が物理横転（`TIPPED_COLLAPSED`）し、積まれた具材メッシュ群がカウンター上へ重力バウンド散乱する。スープ面は未注入・コイン積算0枚・レジ秤はロック状態（`LOCKED_UNWEIGHED`）となり、主人公は頭を抱えて硬直（`STUNNED_HEAD_CLUTCH`）。具材追加・会計・摂食すべて無効化され、左端の空ボウル置き場タップ `RESET_NEW_BOWL` による再挑戦のみ実行可能。
 * ============================================================================= */
