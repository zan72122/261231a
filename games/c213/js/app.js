/**
 * app.js
 * Three.js (r128) 真の3D夜市屋台実装：『マーラータンの ぐを とりすぎる』
 * - 独立状態表モジュール MalatangStateTable (stateTable.js) 完全未改変・駆動
 * - プロシージャルPBRテクスチャ＆屋台IBL環境マップモジュール MalatangTextures (textures.js) 駆動
 * - 文字・数字・記号・看板 完全不使用／グロテスク・不衛生表現 完全不使用／タップ＆ドラッグ操作のみ
 */
(function () {
  'use strict';

  var ST = window.MalatangStateTable;
  var TX = window.MalatangTextures;

  function lerpVal(a, b, t) {
    return a + (b - a) * t;
  }

  function clampVal(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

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
  // 2. 全マテリアル一括生成（既存33マテリアル完全保持＋新規4マテリアル＝全37種）
  //    material.roughness = 1.0 を基準に roughnessMap で実効粗さを直接制御
  // ============================================================================
  function createAllMaterials(tex) {
    function stdMat(name, set, opts) {
      var cfg = Object.assign(
        {
          map: set.map,
          bumpMap: set.bumpMap,
          bumpScale: 0.022,
          roughnessMap: set.roughnessMap,
          roughness: 1.0,
          metalness: 0.0,
          envMapIntensity: 0.45
        },
        opts || {}
      );
      var m = new THREE.MeshStandardMaterial(cfg);
      m.name = name;
      return m;
    }

    function physMat(name, set, opts) {
      var cfg = Object.assign(
        {
          map: set ? set.map : null,
          bumpMap: set ? set.bumpMap : null,
          bumpScale: 0.018,
          roughnessMap: set ? set.roughnessMap : null,
          roughness: 1.0,
          metalness: 0.0,
          envMapIntensity: 1.0
        },
        opts || {}
      );
      var m = new THREE.MeshPhysicalMaterial(cfg);
      m.name = name;
      return m;
    }

    var mats = {
      // --- 既存33マテリアル（名前100%維持・質感物理較正） ---
      MAT_FLOOR_TERRAZZO: stdMat('MAT_FLOOR_TERRAZZO', tex.floorTerrazzo, {
        roughness: 1.0,
        metalness: 0.04,
        envMapIntensity: 0.55,
        bumpScale: 0.030
      }),
      MAT_WOOD_WALNUT: stdMat('MAT_WOOD_WALNUT', tex.woodWalnut, {
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.45,
        bumpScale: 0.020
      }),
      MAT_WOOD_BAMBOO: stdMat('MAT_WOOD_BAMBOO', tex.woodBamboo, {
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.32,
        bumpScale: 0.024
      }),
      MAT_WALL_BRICK: stdMat('MAT_WALL_BRICK', tex.wallBrick, {
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.18,
        bumpScale: 0.042
      }),
      MAT_FABRIC_APRON: stdMat('MAT_FABRIC_APRON', tex.fabricApron, {
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.22,
        bumpScale: 0.032
      }),
      MAT_FABRIC_TUNIC: stdMat('MAT_FABRIC_TUNIC', tex.fabricTunic, {
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.22,
        bumpScale: 0.030
      }),
      MAT_FABRIC_MAT: stdMat('MAT_FABRIC_MAT', tex.fabricMat, {
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.22,
        bumpScale: 0.032
      }),
      MAT_FABRIC_LANTERN: stdMat('MAT_FABRIC_LANTERN', tex.fabricLantern, {
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.25,
        bumpScale: 0.018,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: tex.fabricLantern.emissiveMap || tex.fabricLantern.map,
        emissiveIntensity: 0.95
      }),
      MAT_METAL_STAINLESS: stdMat('MAT_METAL_STAINLESS', tex.metalStainless, {
        roughness: 1.0,
        metalness: 0.88,
        envMapIntensity: 1.22,
        bumpScale: 0.012
      }),
      MAT_METAL_BRASS: stdMat('MAT_METAL_BRASS', tex.metalBrass, {
        roughness: 1.0,
        metalness: 0.90,
        envMapIntensity: 1.25,
        bumpScale: 0.016
      }),
      MAT_METAL_GOLD_COIN: stdMat('MAT_METAL_GOLD_COIN', tex.metalGoldCoin, {
        roughness: 1.0,
        metalness: 0.92,
        envMapIntensity: 1.30,
        bumpScale: 0.024
      }),
      MAT_METAL_COPPER: stdMat('MAT_METAL_COPPER', tex.metalCopper, {
        roughness: 1.0,
        metalness: 0.88,
        envMapIntensity: 1.26,
        bumpScale: 0.036
      }),
      MAT_CERAMIC_MAIN_BOWL: physMat('MAT_CERAMIC_MAIN_BOWL', tex.ceramicMainBowl, {
        roughness: 1.0,
        metalness: 0.02,
        clearcoat: 0.86,
        clearcoatRoughness: 0.11,
        envMapIntensity: 1.15,
        bumpScale: 0.012
      }),
      MAT_CERAMIC_IVORY: physMat('MAT_CERAMIC_IVORY', tex.ceramicIvory, {
        roughness: 1.0,
        metalness: 0.02,
        clearcoat: 0.86,
        clearcoatRoughness: 0.11,
        envMapIntensity: 1.15,
        bumpScale: 0.012
      }),
      MAT_LIQUID_SPICY_SOUP: physMat('MAT_LIQUID_SPICY_SOUP', tex.liquidSpicySoup, {
        roughness: 1.0,
        metalness: 0.04,
        clearcoat: 0.92,
        clearcoatRoughness: 0.07,
        envMapIntensity: 1.30,
        bumpScale: 0.018,
        transparent: true,
        opacity: 0.96
      }),
      MAT_LIQUID_CHILLED_ICE: physMat('MAT_LIQUID_CHILLED_ICE', tex.liquidChilledIce, {
        roughness: 1.0,
        metalness: 0.0,
        transmission: 0.38,
        ior: 1.31,
        clearcoat: 0.95,
        clearcoatRoughness: 0.10,
        envMapIntensity: 1.35,
        bumpScale: 0.028,
        transparent: true,
        opacity: 0.86
      }),
      MAT_ORGANIC_LEAF: stdMat('MAT_ORGANIC_LEAF', tex.organicLeaf, {
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.55,
        bumpScale: 0.024,
        side: THREE.DoubleSide
      }),
      MAT_ORGANIC_STALK: physMat('MAT_ORGANIC_STALK', tex.organicStalk, {
        roughness: 1.0,
        metalness: 0.0,
        clearcoat: 0.35,
        clearcoatRoughness: 0.24,
        envMapIntensity: 0.72,
        bumpScale: 0.018
      }),
      MAT_ORGANIC_CABBAGE: stdMat('MAT_ORGANIC_CABBAGE', tex.organicCabbage, {
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.52,
        bumpScale: 0.032,
        vertexColors: true,
        side: THREE.DoubleSide
      }),
      MAT_ORGANIC_MUSHROOM: stdMat('MAT_ORGANIC_MUSHROOM', tex.organicMushroom, {
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.38,
        bumpScale: 0.028
      }),
      MAT_ORGANIC_LOTUS_TOFU: stdMat('MAT_ORGANIC_LOTUS_TOFU', tex.organicLotusTofu, {
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.55,
        bumpScale: 0.018
      }),
      MAT_ORGANIC_NOODLE_GLASS: physMat('MAT_ORGANIC_NOODLE_GLASS', tex.organicNoodleGlass, {
        roughness: 1.0,
        metalness: 0.0,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
        envMapIntensity: 1.15,
        bumpScale: 0.016,
        transparent: true,
        opacity: 0.78
      }),
      MAT_ORGANIC_NOODLE_GOLD: stdMat('MAT_ORGANIC_NOODLE_GOLD', tex.organicNoodleGold, {
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.56,
        bumpScale: 0.022
      }),
      MAT_ORGANIC_MEAT: physMat('MAT_ORGANIC_MEAT', tex.organicMeat, {
        roughness: 1.0,
        metalness: 0.0,
        clearcoat: 0.45,
        clearcoatRoughness: 0.22,
        envMapIntensity: 0.85,
        bumpScale: 0.022,
        side: THREE.DoubleSide
      }),
      MAT_ORGANIC_MEATBALL: physMat('MAT_ORGANIC_MEATBALL', tex.organicMeatball, {
        roughness: 1.0,
        metalness: 0.0,
        clearcoat: 0.35,
        clearcoatRoughness: 0.28,
        envMapIntensity: 0.72,
        bumpScale: 0.034
      }),
      MAT_ORGANIC_SHRIMP: physMat('MAT_ORGANIC_SHRIMP', tex.organicShrimp, {
        roughness: 1.0,
        metalness: 0.0,
        clearcoat: 0.85,
        clearcoatRoughness: 0.14,
        envMapIntensity: 1.05,
        bumpScale: 0.022
      }),
      MAT_ORGANIC_YUBA: stdMat('MAT_ORGANIC_YUBA', tex.organicYuba, {
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.48,
        bumpScale: 0.026,
        side: THREE.DoubleSide
      }),
      MAT_PROTAGONIST_SKIN: stdMat('MAT_PROTAGONIST_SKIN', tex.organicSkin, {
        color: new THREE.Color(0xffceb4),
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.36,
        bumpScale: 0.010
      }),
      MAT_PROTAGONIST_HAIR: stdMat('MAT_PROTAGONIST_HAIR', tex.woodWalnut, {
        color: new THREE.Color(0x2a1f24),
        roughness: 1.0,
        metalness: 0.02,
        envMapIntensity: 0.32,
        bumpScale: 0.016
      }),
      MAT_PROTAGONIST_EYE_WHITE: physMat('MAT_PROTAGONIST_EYE_WHITE', tex.liquidChilledIce, {
        color: new THREE.Color(0xf4faff),
        roughness: 0.14,
        roughnessMap: null,
        clearcoat: 0.9,
        clearcoatRoughness: 0.08,
        envMapIntensity: 1.0,
        bumpScale: 0.006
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
      opacity: 0.88,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });
    aoMat.name = 'MAT_CONTACT_AO';
    mats.MAT_CONTACT_AO = aoMat;

    var steamMat = new THREE.MeshBasicMaterial({
      map: tex.steamPuffMap,
      transparent: true,
      opacity: 0.32,
      depthWrite: false
    });
    steamMat.name = 'MAT_STEAM_PUFF';
    mats.MAT_STEAM_PUFF = steamMat;

    // --- 新規追加4マテリアル（34〜37：index.html および末尾コメントと完全一致） ---
    mats.MAT_ORGANIC_TOFU = stdMat('MAT_ORGANIC_TOFU', tex.organicTofu, {
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 0.34,
      bumpScale: 0.026
    });

    mats.MAT_FABRIC_NOREN = stdMat('MAT_FABRIC_NOREN', tex.fabricNoren, {
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 0.22,
      bumpScale: 0.032,
      side: THREE.DoubleSide
    });

    var glassMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xdff3ff),
      map: tex.liquidChilledIce.map,
      roughnessMap: tex.metalStainless.roughnessMap,
      transparent: true,
      opacity: 0.22,
      roughness: 0.08,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.35,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    glassMat.name = 'MAT_GLASS_SNEEZEGUARD';
    mats.MAT_GLASS_SNEEZEGUARD = glassMat;

    var linearAoMat = new THREE.MeshBasicMaterial({
      map: tex.linearAOMap,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });
    linearAoMat.name = 'MAT_LINEAR_AO';
    mats.MAT_LINEAR_AO = linearAoMat;

    return mats;
  }

  // ============================================================================
  // 3. 実寸ボックスUV投影・建築パーツ・凹型バット・器ジオメトリビルダー群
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

  /**
   * 法線最大成分軸に基づくワールド実寸基準のボックス投影UV（デフォルト 1.0 UV = 1.20m）
   */
  function applyBoxProjectedUVs(geo, metersPerUVX, metersPerUVY) {
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    var bb = geo.boundingBox;
    var pos = geo.attributes.position;
    var norm = geo.attributes.normal;
    var scaleX = 1.0 / (metersPerUVX || 1.20);
    var scaleY = 1.0 / (metersPerUVY || metersPerUVX || 1.20);
    var uvArr = new Float32Array(pos.count * 2);

    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i) - bb.min.x;
      var y = pos.getY(i) - bb.min.y;
      var z = pos.getZ(i) - bb.min.z;
      var ax = Math.abs(norm.getX(i));
      var ay = Math.abs(norm.getY(i));
      var az = Math.abs(norm.getZ(i));
      var u = 0, v = 0;
      if (ay >= ax && ay >= az) {
        // 上下面：X長手 × Z奥行
        u = x * scaleX;
        v = z * scaleY;
      } else if (az >= ax) {
        // 前後面：X長手 × Y高さ
        u = x * scaleX;
        v = y * scaleY;
      } else {
        // 左右側面：Z奥行 × Y高さ
        u = z * scaleX;
        v = y * scaleY;
      }
      uvArr[i * 2] = u;
      uvArr[i * 2 + 1] = v;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    return geo;
  }

  function createBeveledSlabGeometry(width, height, depth, cornerRadius, bevelSize, uvMetersX, uvMetersY) {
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
    applyBoxProjectedUVs(geo, uvMetersX || 1.20, uvMetersY || uvMetersX || 1.20);
    return geo;
  }

  /**
   * 複数 BufferGeometry を1つに結合する軽量マージヘルパ（Three.js r128 標準対応）
   */
  function mergeBufferGeometriesSimple(geos) {
    var totalVerts = 0;
    var hasColor = false;
    for (var i = 0; i < geos.length; i++) {
      var g = geos[i].index ? geos[i].toNonIndexed() : geos[i];
      geos[i] = g;
      totalVerts += g.attributes.position.count;
      if (g.attributes.color) hasColor = true;
    }
    var posArr = new Float32Array(totalVerts * 3);
    var normArr = new Float32Array(totalVerts * 3);
    var uvArr = new Float32Array(totalVerts * 2);
    var colArr = hasColor ? new Float32Array(totalVerts * 3) : null;

    var vOffset = 0;
    for (var j = 0; j < geos.length; j++) {
      var gj = geos[j];
      if (!gj.attributes.normal) gj.computeVertexNormals();
      var p = gj.attributes.position;
      var n = gj.attributes.normal;
      var u = gj.attributes.uv;
      var c = gj.attributes.color;
      for (var k = 0; k < p.count; k++) {
        var i3 = (vOffset + k) * 3;
        var i2 = (vOffset + k) * 2;
        posArr[i3] = p.getX(k);
        posArr[i3 + 1] = p.getY(k);
        posArr[i3 + 2] = p.getZ(k);
        normArr[i3] = n.getX(k);
        normArr[i3 + 1] = n.getY(k);
        normArr[i3 + 2] = n.getZ(k);
        uvArr[i2] = u ? u.getX(k) : 0;
        uvArr[i2 + 1] = u ? u.getY(k) : 0;
        if (hasColor) {
          colArr[i3] = c ? c.getX(k) : 1.0;
          colArr[i3 + 1] = c ? c.getY(k) : 1.0;
          colArr[i3 + 2] = c ? c.getZ(k) : 1.0;
        }
      }
      vOffset += p.count;
    }

    var merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
    merged.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    if (hasColor) {
      merged.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    }
    return merged;
  }

  /**
   * カウンター前面の縦割り竹かまぼこルーバー1本分ジオメトリ（半円筒＋上下端面取り＋竹節凸リング2箇所）
   */
  function createHalfBambooSlatGeometry(radius, height) {
    var rSegs = 14;
    var ySegs = 28;
    var positions = [];
    var uvs = [];
    var indices = [];

    for (var iy = 0; iy <= ySegs; iy++) {
      var v = iy / ySegs;
      var y = (v - 0.5) * height;
      // 上下端の面取り絞り + 2箇所の竹節リング隆起（v=0.28, v=0.74）
      var tipBevel = 1.0;
      if (v < 0.04) tipBevel = 0.72 + (v / 0.04) * 0.28;
      else if (v > 0.96) tipBevel = 0.72 + ((1.0 - v) / 0.04) * 0.28;
      var d1 = Math.abs(v - 0.28);
      var d2 = Math.abs(v - 0.74);
      var nodeBump = 1.0 + 0.095 * Math.exp(-Math.min(d1 * d1, d2 * d2) / (0.016 * 0.016));
      var rad = radius * tipBevel * nodeBump;

      for (var ir = 0; ir <= rSegs; ir++) {
        var u = ir / rSegs;
        var theta = (u - 0.5) * Math.PI; // -pi/2 .. +pi/2 -> Z >= 0 手前向き半円筒
        var x = Math.sin(theta) * rad;
        var z = Math.cos(theta) * rad;
        positions.push(x, y, z);
        uvs.push(u, v);
      }
    }

    var stride = rSegs + 1;
    for (var iy2 = 0; iy2 < ySegs; iy2++) {
      for (var ir2 = 0; ir2 < rSegs; ir2++) {
        var a = iy2 * stride + ir2;
        var b = a + 1;
        var c = a + stride;
        var d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * 5面凹型ガストロノーム・ステンレスバット（外周フランジ幅 0.022m・角R 0.035m・内深さ 0.075m・底面頂点カラーAO 0.55）
   */
  function createRecessedHotelPanGeometry(outerW, outerD, depth, flangeW, cornerR) {
    var rings = [
      // Ring 0: 外周下縁
      { w: outerW, d: outerD, y: -0.012, r: cornerR, ao: 0.85 },
      // Ring 1: 外周上フランジ外縁
      { w: outerW, d: outerD, y: 0.008, r: cornerR, ao: 1.00 },
      // Ring 2: フランジ内縁（開口上端）
      { w: outerW - flangeW * 2, d: outerD - flangeW * 2, y: 0.010, r: Math.max(0.012, cornerR - flangeW * 0.6), ao: 0.96 },
      // Ring 3: 内壁中段
      { w: outerW - flangeW * 2.5, d: outerD - flangeW * 2.5, y: -depth * 0.55, r: Math.max(0.010, cornerR - flangeW * 0.8), ao: 0.72 },
      // Ring 4: 内底外周アール
      { w: outerW - flangeW * 3.1, d: outerD - flangeW * 3.1, y: -depth, r: Math.max(0.008, cornerR - flangeW), ao: 0.56 },
      // Ring 5: 内底中心寄り
      { w: 0.004, d: 0.004, y: -depth, r: 0.001, ao: 0.54 }
    ];

    var segsPerCorner = 5;
    var ptsPerRing = segsPerCorner * 4 + 1;
    var positions = [];
    var colors = [];
    var uvs = [];
    var indices = [];

    function sampleRoundedPerimeter(w, d, r, stepIdx, totalSteps) {
      var t = (stepIdx % (totalSteps - 1)) / (totalSteps - 1);
      var ang = t * Math.PI * 2;
      var hw = Math.max(0.001, w * 0.5 - r);
      var hd = Math.max(0.001, d * 0.5 - r);
      var ca = Math.cos(ang);
      var sa = Math.sin(ang);
      var sx = ca >= 0 ? 1 : -1;
      var sz = sa >= 0 ? 1 : -1;
      return {
        x: sx * hw + ca * r,
        z: sz * hd + sa * r
      };
    }

    for (var ri = 0; ri < rings.length; ri++) {
      var rg = rings[ri];
      for (var pi = 0; pi < ptsPerRing; pi++) {
        var pt = sampleRoundedPerimeter(rg.w, rg.d, rg.r, pi, ptsPerRing);
        positions.push(pt.x, rg.y, pt.z);
        colors.push(rg.ao, rg.ao, rg.ao);
        uvs.push((pt.x / outerW) + 0.5, (pt.z / outerD) + 0.5);
      }
    }

    for (var ri2 = 0; ri2 < rings.length - 1; ri2++) {
      for (var pi2 = 0; pi2 < ptsPerRing - 1; pi2++) {
        var a = ri2 * ptsPerRing + pi2;
        var b = a + 1;
        var c = a + ptsPerRing;
        var d2 = c + 1;
        // 外側→内側で上向き法線になる巻順
        indices.push(a, c, b, b, c, d2);
      }
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * 回転体による主役お椀ジオメトリ（高台付き・48分割滑らか断面＋内面底の頂点カラーAO 0.66→1.00）
   */
  function createCeramicBowlGroup(mats, isMainBowl, scaleFactor, innerAoMat) {
    var s = scaleFactor || 1.0;
    var group = new THREE.Group();

    // 外面プロファイル（下→上で外向き法線になるよう確認）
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

    // 見込み内面底から口縁にかけて頂点カラーAO（底 0.66 → 口縁 1.00）を付与
    var iPos = innerGeo.attributes.position;
    var iCols = new Float32Array(iPos.count * 3);
    var minY = 0.08 * s;
    var maxY = 0.55 * s;
    for (var i = 0; i < iPos.count; i++) {
      var tY = clampVal((iPos.getY(i) - minY) / Math.max(0.001, maxY - minY), 0, 1);
      var shade = 0.66 + 0.34 * Math.pow(tY, 0.75);
      iCols[i * 3] = shade;
      iCols[i * 3 + 1] = shade * 0.99;
      iCols[i * 3 + 2] = shade * 0.97;
    }
    innerGeo.setAttribute('color', new THREE.BufferAttribute(iCols, 3));

    var outerMesh = new THREE.Mesh(outerGeo, isMainBowl ? mats.MAT_CERAMIC_MAIN_BOWL : mats.MAT_CERAMIC_IVORY);
    var innerMesh = new THREE.Mesh(innerGeo, innerAoMat || mats.MAT_CERAMIC_IVORY);
    outerMesh.castShadow = true;
    outerMesh.receiveShadow = true;
    innerMesh.receiveShadow = true;

    group.add(outerMesh);
    group.add(innerMesh);
    return group;
  }

  /**
   * 表面張力メニスカス付き麻辣スープ水面＋薬味浮遊ディテール（輪切り赤唐辛子6・青ネギ輪切り8・白ごま12）
   * ※文字・記号ゼロの純粋食材ディテールのみ
   */
  function createMeniscusSoupAssembly(radius, mats, hitUserData) {
    var root = new THREE.Group();

    // 同心円メッシュ（径8×周48分割、外周が表面張力で 0.012m せり上がる）
    var rSegs = 8;
    var cSegs = 48;
    var positions = [0, 0, 0];
    var uvs = [0.5, 0.5];
    var indices = [];

    for (var ir = 1; ir <= rSegs; ir++) {
      var tr = ir / rSegs;
      var rad = radius * tr;
      var meniscusY = tr > 0.78 ? Math.pow((tr - 0.78) / 0.22, 2.0) * 0.012 : 0.0;
      for (var ic = 0; ic <= cSegs; ic++) {
        var ang = (ic / cSegs) * Math.PI * 2;
        var x = Math.cos(ang) * rad;
        var z = Math.sin(ang) * rad;
        positions.push(x, meniscusY, z);
        uvs.push(0.5 + (x / (radius * 2)), 0.5 + (z / (radius * 2)));
      }
    }

    var ringStride = cSegs + 1;
    for (var ic0 = 0; ic0 < cSegs; ic0++) {
      indices.push(0, 1 + ic0 + 1, 1 + ic0);
    }
    for (var ir2 = 1; ir2 < rSegs; ir2++) {
      var baseA = 1 + (ir2 - 1) * ringStride;
      var baseB = 1 + ir2 * ringStride;
      for (var ic2 = 0; ic2 < cSegs; ic2++) {
        var a = baseA + ic2;
        var b = a + 1;
        var c = baseB + ic2;
        var d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }

    var discGeo = new THREE.BufferGeometry();
    discGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    discGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    discGeo.setIndex(indices);
    discGeo.computeVertexNormals();

    var liquidMesh = new THREE.Mesh(discGeo, mats.MAT_LIQUID_SPICY_SOUP);
    liquidMesh.receiveShadow = true;
    if (hitUserData) liquidMesh.userData = Object.assign({}, hitUserData);
    root.add(liquidMesh);

    // 輪切り赤唐辛子（小トーラス 6個）
    var chiliGeo = new THREE.TorusGeometry(0.024, 0.0075, 8, 16);
    chiliGeo.rotateX(Math.PI * 0.5);
    for (var ch = 0; ch < 6; ch++) {
      var ca = ch * 1.05 + 0.3;
      var cr = radius * (0.28 + (ch % 3) * 0.21);
      var chili = new THREE.Mesh(chiliGeo, mats.MAT_CERAMIC_MAIN_BOWL);
      chili.position.set(Math.cos(ca) * cr, 0.005, Math.sin(ca) * cr);
      chili.rotation.set(0.08 * Math.sin(ch), ch * 0.7, 0.06 * Math.cos(ch));
      if (hitUserData) chili.userData = Object.assign({}, hitUserData);
      root.add(chili);
    }

    // 刻み青ネギ輪切り（緑の小リング 8個）
    var scallionGeo = new THREE.TorusGeometry(0.019, 0.0055, 8, 14);
    scallionGeo.rotateX(Math.PI * 0.5);
    for (var sc = 0; sc < 8; sc++) {
      var sa = sc * 0.79 + 0.65;
      var sr = radius * (0.20 + ((sc * 3) % 4) * 0.17);
      var grn = new THREE.Mesh(scallionGeo, mats.MAT_ORGANIC_LEAF);
      grn.position.set(Math.cos(sa) * sr, 0.006, Math.sin(sa) * sr);
      grn.rotation.set(0.06, sc * 0.9, -0.05);
      if (hitUserData) grn.userData = Object.assign({}, hitUserData);
      root.add(grn);
    }

    // 白ごま粒（極小楕円体 12個）
    var sesameGeo = new THREE.SphereGeometry(0.0085, 8, 6);
    sesameGeo.scale(1.55, 0.55, 0.92);
    for (var ss = 0; ss < 12; ss++) {
      var ssa = ss * 2.39996;
      var ssr = radius * (0.16 + (ss / 12) * 0.68);
      var ses = new THREE.Mesh(sesameGeo, mats.MAT_ORGANIC_STALK);
      ses.position.set(Math.cos(ssa) * ssr, 0.004, Math.sin(ssa) * ssr);
      ses.rotation.y = ssa * 1.7;
      if (hitUserData) ses.userData = Object.assign({}, hitUserData);
      root.add(ses);
    }

    return root;
  }

  /**
   * 厚み付きパラメトリック曲面サーフェス生成ヘルパ（青梗菜スプーン茎・縮れ葉・カール霜降り肉・蛇腹折り湯葉用）
   */
  function buildThickParametricSurface(nx, nz, halfThick, evalFn, withVertexColor) {
    var positions = [];
    var uvs = [];
    var colors = withVertexColor ? [] : null;
    var indices = [];
    var ptOut = { x: 0, y: 0, z: 0, r: 1, g: 1, b: 1 };

    function pushLayer(normalOffsetSign) {
      var base = positions.length / 3;
      for (var iz = 0; iz <= nz; iz++) {
        var v = iz / nz;
        for (var ix = 0; ix <= nx; ix++) {
          var u = ix / nx;
          evalFn(u, v, ptOut);
          var eps = 0.015;
          var x0 = ptOut.x, y0 = ptOut.y, z0 = ptOut.z;
          var cr = ptOut.r, cg = ptOut.g, cb = ptOut.b;

          evalFn(Math.min(1, u + eps), v, ptOut);
          var tx = ptOut.x - x0, ty = ptOut.y - y0, tz = ptOut.z - z0;
          evalFn(u, Math.min(1, v + eps), ptOut);
          var bx = ptOut.x - x0, by = ptOut.y - y0, bz = ptOut.z - z0;

          // 法線 = B × T または T × B
          var nxv = ty * bz - tz * by;
          var nyv = tz * bx - tx * bz;
          var nzv = tx * by - ty * bx;
          var nLen = Math.hypot(nxv, nyv, nzv) || 1.0;
          nxv /= nLen; nyv /= nLen; nzv /= nLen;

          var edgeTaper = Math.sin(clampVal(u, 0.04, 0.96) * Math.PI) * Math.sin(clampVal(v, 0.04, 0.96) * Math.PI);
          var th = halfThick * (0.45 + 0.55 * Math.sqrt(Math.max(0, edgeTaper))) * normalOffsetSign;

          positions.push(x0 + nxv * th, y0 + nyv * th, z0 + nzv * th);
          uvs.push(u, v);
          if (withVertexColor) {
            colors.push(cr, cg, cb);
          }
        }
      }
      return base;
    }

    var topBase = pushLayer(1);
    var botBase = pushLayer(-1);
    var stride = nx + 1;

    for (var iz = 0; iz < nz; iz++) {
      for (var ix = 0; ix < nx; ix++) {
        var a = topBase + iz * stride + ix;
        var b = a + 1;
        var c = a + stride;
        var d = c + 1;
        indices.push(a, c, b, b, c, d);

        var ba = botBase + iz * stride + ix;
        var bb = ba + 1;
        var bc = ba + stride;
        var bd = bc + 1;
        indices.push(ba, bb, bc, bb, bd, bc);
      }
    }

    for (var ix2 = 0; ix2 < nx; ix2++) {
      var t0 = topBase + ix2, t1 = t0 + 1;
      var b0 = botBase + ix2, b1 = b0 + 1;
      indices.push(t0, t1, b0, t1, b1, b0);

      var tz0 = topBase + nz * stride + ix2, tz1 = tz0 + 1;
      var bz0 = botBase + nz * stride + ix2, bz1 = bz0 + 1;
      indices.push(tz0, bz0, tz1, tz1, bz0, bz1);
    }

    for (var iz2 = 0; iz2 < nz; iz2++) {
      var lt0 = topBase + iz2 * stride, lt1 = lt0 + stride;
      var lb0 = botBase + iz2 * stride, lb1 = lb0 + stride;
      indices.push(lt0, lb0, lt1, lt1, lb0, lb1);

      var rt0 = topBase + iz2 * stride + nx, rt1 = rt0 + stride;
      var rb0 = botBase + iz2 * stride + nx, rb1 = rb0 + stride;
      indices.push(rt0, rt1, rb0, rt1, rb1, rb0);
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    if (withVertexColor) {
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    }
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  // ============================================================================
  // 4. 全11種具材の専用3Dジオメトリファクトリ（各具材3バリアント事前キャッシュ）
  // ============================================================================
  function createIngredientMeshFactory(mats) {
    var cache = {
      qingcaiStalk: [],
      qingcaiLeaf: [],
      hakusaiSheet: [],
      kinokoCap: [],
      kinokoGills: null,
      kinokoStem: [],
      renkon: [],
      tofu: [],
      harusame: [],
      chukamen: [],
      slicedMeat: [],
      meatball: [],
      shrimpBody: [],
      shrimpFin: null,
      shrimpTelson: null,
      yubaSheet: [],
      yubaBand: null
    };

    // --- (1) 青梗菜（チンゲンサイ）：瓢箪型スプーン断面茎(10×16)3枚＋主脈リブ隆起フリル葉(12×14) ---
    (function buildQingcaiVariants() {
      for (var v = 0; v < 3; v++) {
        var lenS = 0.165 + v * 0.012;
        var flare = 1.0 + (v - 1) * 0.08;
        cache.qingcaiStalk.push(
          buildThickParametricSurface(10, 16, 0.0085, function (u, s, out) {
            // s: 0(根元) -> 1(葉元)。瓢箪型に根元がぷっくり膨らみ中央でくびれるスプーン曲面
            var widthProfile = (0.046 * Math.sin(s * Math.PI * 0.85 + 0.35) + 0.022 * Math.exp(-Math.pow((s - 0.22) / 0.18, 2))) * flare;
            var cupDepth = 0.016 * (1.0 - Math.pow((u - 0.5) * 2, 2)) * (1.0 - s * 0.35);
            out.x = -0.15 + s * lenS;
            out.y = -0.015 + Math.sin(s * Math.PI * 0.7) * 0.024 - cupDepth;
            out.z = (u - 0.5) * 2 * widthProfile;
          }, false)
        );

        var leafLen = 0.165 + (2 - v) * 0.012;
        var rufflePhase = v * 1.4;
        cache.qingcaiLeaf.push(
          buildThickParametricSurface(12, 14, 0.0045, function (u, s, out) {
            var leafW = 0.095 * Math.sin(Math.pow(s, 0.68) * Math.PI * 0.94 + 0.12);
            var edgeDist = Math.abs(u - 0.5) * 2;
            var midrib = Math.exp(-Math.pow(edgeDist / 0.18, 2)) * 0.010 * (1.0 - s * 0.5);
            var frill = Math.sin(s * Math.PI * 5.0 + rufflePhase + u * 3.0) * 0.013 * Math.pow(edgeDist, 1.4);
            var curlDown = -Math.pow(s, 1.8) * 0.026;
            out.x = 0.005 + s * leafLen;
            out.y = 0.010 + midrib + frill + curlDown + (1.0 - edgeDist) * 0.010;
            out.z = (u - 0.5) * 2 * leafW;
          }, false)
        );
      }
    })();

    // --- (2) 白菜：反り付き白芯から扇状に広がる3層黄緑縮れ葉（頂点カラー #f7f6eb → #b4de42） ---
    (function buildHakusaiVariants() {
      for (var v = 0; v < 3; v++) {
        var totalL = 0.29 + v * 0.018;
        var ph = v * 1.9;
        cache.hakusaiSheet.push(
          buildThickParametricSurface(14, 18, 0.0075, function (u, s, out) {
            // s=0..0.48: 厚みある白芯、s=0.48..1.0: 扇状に大きく広がる高周波3Dフリル縮れ葉
            var fanW = lerpVal(0.056, 0.142 + v * 0.01, smoothstepLocal(0.25, 0.95, s));
            var edge = Math.abs(u - 0.5) * 2;
            var coreArch = (1.0 - edge * edge) * 0.014 * (1.0 - s * 0.5);
            var crinkleAmp = smoothstepLocal(0.32, 0.95, s) * (0.010 + 0.018 * edge);
            var crinkle =
              Math.sin(s * 21.0 + u * 11.0 + ph) * crinkleAmp +
              Math.cos(u * 19.0 - s * 14.0 + ph) * crinkleAmp * 0.55;

            out.x = (s - 0.48) * totalL;
            out.y = coreArch + crinkle + Math.sin(s * Math.PI) * 0.018;
            out.z = (u - 0.5) * 2 * fanW;

            // 根元純白 (#f7f6eb) -> 葉先鮮黄緑 (#b4de42)
            var greenT = smoothstepLocal(0.34, 0.88, s + (edge * 0.14));
            out.r = lerpVal(0.97, 0.71, greenT);
            out.g = lerpVal(0.96, 0.87, greenT);
            out.b = lerpVal(0.92, 0.26, greenT);
          }, true)
        );
      }
      function smoothstepLocal(e0, e1, x) {
        var t = clampVal((x - e0) / (e1 - e0), 0, 1);
        return t * t * (3 - 2 * t);
      }
    })();

    // --- (3) 飾り切り椎茸：傘半径 0.175m・高さ 0.11m（36分割＋立体V字溝の十字飾り切り彫り込み）＋裏ひだ＋軸 ---
    (function buildKinokoVariants() {
      var gillPts = [
        new THREE.Vector2(0.028, 0.032),
        new THREE.Vector2(0.145, 0.024),
        new THREE.Vector2(0.148, 0.030),
        new THREE.Vector2(0.030, 0.044)
      ];
      cache.kinokoGills = new THREE.LatheGeometry(gillPts, 32);

      for (var v = 0; v < 3; v++) {
        var rScale = 0.175 * (0.94 + v * 0.05);
        var hScale = 0.110 * (0.95 + ((2 - v) * 0.05));
        var capPts = [
          new THREE.Vector2(0.000, hScale),
          new THREE.Vector2(rScale * 0.34, hScale * 0.98),
          new THREE.Vector2(rScale * 0.68, hScale * 0.82),
          new THREE.Vector2(rScale * 0.93, hScale * 0.50),
          new THREE.Vector2(rScale * 1.00, hScale * 0.24),
          new THREE.Vector2(rScale * 0.90, hScale * 0.10),
          new THREE.Vector2(rScale * 0.76, hScale * 0.17)
        ];
        var capGeo = new THREE.LatheGeometry(capPts, 36);
        var pos = capGeo.attributes.position;
        var uv = capGeo.attributes.uv;
        var rotCut = v * 0.32;
        var cosR = Math.cos(rotCut), sinR = Math.sin(rotCut);

        for (var i = 0; i < pos.count; i++) {
          var px = pos.getX(i);
          var py = pos.getY(i);
          var pz = pos.getZ(i);
          // 有機的な傘の非対称ゆらぎ
          var asym = 1.0 + 0.05 * Math.sin(Math.atan2(pz, px) * 3 + v * 1.7);
          px *= asym;
          pz *= asym;

          // 回転座標系での立体V字断面十字飾り切り（幅 0.036m = 半幅 0.018m, 長さ ±0.105m）
          var rx = px * cosR - pz * sinR;
          var rz = px * sinR + pz * cosR;
          if (py > hScale * 0.36) {
            var cutA = (Math.abs(rx) < 0.021 && Math.abs(rz) < 0.105) ? (1.0 - Math.abs(rx) / 0.021) * (1.0 - Math.pow(Math.abs(rz) / 0.105, 3)) : 0;
            var cutB = (Math.abs(rz) < 0.021 && Math.abs(rx) < 0.105) ? (1.0 - Math.abs(rz) / 0.021) * (1.0 - Math.pow(Math.abs(rx) / 0.105, 3)) : 0;
            var groove = Math.max(cutA, cutB);
            py -= groove * 0.022;
          }
          pos.setXYZ(i, px, py, pz);
          uv.setXY(i, 0.5 + rx / (rScale * 2.05), 0.5 + rz / (rScale * 2.05));
        }
        capGeo.computeVertexNormals();
        uv.needsUpdate = true;
        cache.kinokoCap.push(capGeo);

        var bend = (v - 1) * 0.012;
        var stemPts = [
          new THREE.Vector2(0.000, -0.052),
          new THREE.Vector2(0.034, -0.048),
          new THREE.Vector2(0.040, -0.015),
          new THREE.Vector2(0.033, 0.034),
          new THREE.Vector2(0.000, 0.036)
        ];
        var stemGeo = new THREE.LatheGeometry(stemPts, 20);
        var sPos = stemGeo.attributes.position;
        for (var k = 0; k < sPos.count; k++) {
          var sy = sPos.getY(k);
          sPos.setX(k, sPos.getX(k) + bend * (0.04 - sy) * 8.0);
        }
        stemGeo.computeVertexNormals();
        cache.kinokoStem.push(stemGeo);
      }
    })();

    // --- (4) レンコン：外径 0.32m（半径 0.16m）× 厚さ 0.046m、外周9節くびれ波形＋中央穴1＋外周楕円穴8〜9個 ---
    (function buildRenkonVariants() {
      for (var v = 0; v < 3; v++) {
        var holeCount = v === 1 ? 8 : 9;
        var baseR = 0.156 + (v - 1) * 0.006;
        var shape = new THREE.Shape();
        var outerSteps = 72;
        for (var s = 0; s <= outerSteps; s++) {
          var a = (s / outerSteps) * Math.PI * 2;
          // 蓮根特有の浅い9箇所の節くびれ波形
          var indent = 1.0 - 0.038 * Math.cos(a * holeCount + v * 0.6) + 0.022 * Math.sin(a * 2 + v);
          var rr = baseR * indent;
          var x = Math.cos(a) * rr;
          var y = Math.sin(a) * rr;
          if (s === 0) shape.moveTo(x, y);
          else shape.lineTo(x, y);
        }

        // 中央穴1個（半径 0.024m）
        var cHole = new THREE.Path();
        cHole.absarc(0, 0, 0.023 + v * 0.001, 0, Math.PI * 2, true);
        shape.holes.push(cHole);

        // 外周穴 8〜9個（半径 0.022〜0.027m、放射方向へ自然な涙滴〜楕円変形）
        for (var h = 0; h < holeCount; h++) {
          var ha = (h / holeCount) * Math.PI * 2 + v * 0.2;
          var ringDist = baseR * 0.56;
          var cx = Math.cos(ha) * ringDist;
          var cy = Math.sin(ha) * ringDist;
          var rx = 0.025 + ((h + v) % 3) * 0.002;
          var ry = 0.019 + (h % 2) * 0.002;
          var hPath = new THREE.Path();
          var hSegs = 18;
          // 時計回り(CW)で穴パスを作成
          for (var hs = hSegs; hs >= 0; hs--) {
            var theta = (hs / hSegs) * Math.PI * 2;
            var lx = Math.cos(theta) * rx;
            var ly = Math.sin(theta) * ry;
            var wx = cx + lx * Math.cos(ha) - ly * Math.sin(ha);
            var wy = cy + lx * Math.sin(ha) + ly * Math.cos(ha);
            if (hs === hSegs) hPath.moveTo(wx, wy);
            else hPath.lineTo(wx, wy);
          }
          shape.holes.push(hPath);
        }

        var geo = new THREE.ExtrudeGeometry(shape, {
          depth: 0.030,
          bevelEnabled: true,
          bevelSegments: 3,
          bevelSize: 0.008,
          bevelThickness: 0.008,
          curveSegments: 28
        });
        geo.rotateX(-Math.PI * 0.5);
        geo.computeBoundingBox();
        var bb = geo.boundingBox;
        geo.translate(0, -(bb.min.y + bb.max.y) * 0.5, 0);

        // 切り口上面にテクスチャ中心が一致するよう平面UV正規化
        var gPos = geo.attributes.position;
        var gUv = geo.attributes.uv;
        for (var ui = 0; ui < gPos.count; ui++) {
          gUv.setXY(ui, 0.5 + gPos.getX(ui) / (baseR * 2.15), 0.5 + gPos.getZ(ui) / (baseR * 2.15));
        }
        gUv.needsUpdate = true;
        cache.renkon.push(geo);
      }
    })();

    // --- (5) 木綿豆腐：0.22 × 0.145 × 0.20m 面取りブロック＋手切り木綿肌の有機変位(±0.005m) ---
    (function buildTofuVariants() {
      for (var v = 0; v < 3; v++) {
        var geo = createBeveledSlabGeometry(
          0.22 * (0.96 + v * 0.04),
          0.145 * (0.95 + ((2 - v) * 0.04)),
          0.20 * (0.96 + ((v * 2) % 3) * 0.03),
          0.028,
          0.020,
          0.24,
          0.24
        );
        var pos = geo.attributes.position;
        for (var i = 0; i < pos.count; i++) {
          var x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
          var disp =
            0.0045 * Math.sin(x * 38 + y * 29 + v * 2.1) * Math.cos(z * 35 - y * 24 + v) +
            0.0020 * Math.sin(z * 64 + x * 52);
          pos.setXYZ(i, x + disp, y + disp * 0.8, z - disp);
        }
        geo.computeVertexNormals();
        cache.tofu.push(geo);
      }
    })();

    // --- (6) 春雨：8の字・U字折り畳み半透明ストランド 7〜8本束（管半径 0.011m, 64×8分割, 0.30×0.22×0.13m） ---
    // --- (7) 中華ちぢれ麺：12〜15周期3Dちぢれ波ストランド 8〜9本束（管半径 0.017m, 72×10分割, 0.32×0.25×0.15m） ---
    (function buildNoodleNestVariants() {
      for (var v = 0; v < 3; v++) {
        var glassParts = [];
        var glassStrands = 7 + (v % 2); // 7〜8本
        for (var s = 0; s < glassStrands; s++) {
          var pts = [];
          var pSteps = 26;
          var phase = (s / glassStrands) * Math.PI * 2 + v * 0.8;
          var layerY = -0.038 + (s / (glassStrands - 1)) * 0.078;
          for (var p = 0; p <= pSteps; p++) {
            var t = (p / pSteps) * Math.PI * 2;
            // 8の字レムニスケート＋U字折り畳み軌道
            var rx = 0.128 * Math.cos(t + phase * 0.35) + 0.022 * Math.sin(t * 2 + s);
            var rz = 0.088 * Math.sin(t * 2 + phase * 0.5) * 0.72 + 0.034 * Math.sin(t + phase);
            var ry = layerY + Math.sin(t * 3 + s * 1.3) * 0.022;
            var rotA = s * 0.42 + v * 0.5;
            pts.push(new THREE.Vector3(
              rx * Math.cos(rotA) - rz * Math.sin(rotA),
              ry,
              rx * Math.sin(rotA) + rz * Math.cos(rotA)
            ));
          }
          var curve = new THREE.CatmullRomCurve3(pts, true);
          glassParts.push(new THREE.TubeGeometry(curve, 64, 0.011, 8, true));
        }
        cache.harusame.push(mergeBufferGeometriesSimple(glassParts));

        var goldParts = [];
        var goldStrands = 8 + (v % 2); // 8〜9本
        for (var gs = 0; gs < goldStrands; gs++) {
          var gPts = [];
          var gSteps = 44; // 12〜15周期の3Dちぢれ波を滑らかにサンプル
          var crimps = 12 + ((gs + v) % 4); // 12〜15周期
          var gPhase = (gs / goldStrands) * Math.PI * 2 + v * 1.1;
          var gLayerY = -0.045 + (gs / (goldStrands - 1)) * 0.092;
          var yaw = gs * 0.68 + v * 0.4;
          for (var gp = 0; gp < gSteps; gp++) {
            var gt = (gp / gSteps) * Math.PI * 2;
            var baseRx = (0.126 - (gs % 3) * 0.016) * Math.cos(gt) + 0.014 * Math.cos(gt * crimps + gPhase);
            var baseRz = (0.098 - ((gs + 1) % 3) * 0.014) * Math.sin(gt) + 0.014 * Math.sin(gt * crimps + gPhase);
            var baseRy = gLayerY + Math.sin(gt * 2 + gPhase) * 0.024 + Math.cos(gt * crimps) * 0.009;
            gPts.push(new THREE.Vector3(
              baseRx * Math.cos(yaw) - baseRz * Math.sin(yaw),
              baseRy,
              baseRx * Math.sin(yaw) + baseRz * Math.cos(yaw)
            ));
          }
          var gCurve = new THREE.CatmullRomCurve3(gPts, true);
          goldParts.push(new THREE.TubeGeometry(gCurve, 72, 0.017, 10, true));
        }
        cache.chukamen.push(mergeBufferGeometriesSimple(goldParts));
      }
    })();

    // --- (8) 霜降り薄切り肉：C字〜ゆるい筒状にカールしつつ波打つ3Dカール肉スライス(32×12分割, 長さ0.32m, カール半径0.055m) ---
    (function buildCurledMeatVariants() {
      for (var v = 0; v < 3; v++) {
        var curlR = 0.052 + v * 0.004;
        var ph = v * 1.5;
        cache.slicedMeat.push(
          buildThickParametricSurface(32, 12, 0.0042, function (u, s, out) {
            // u: 長手方向 (0.32m), s: 断面カール方向 (C字〜ゆるい筒状 215°〜250°)
            var xBase = (u - 0.5) * 0.32;
            var curlSpan = Math.PI * (1.22 + 0.12 * Math.sin(u * Math.PI + ph));
            var theta = (s - 0.5) * curlSpan + Math.sin(u * Math.PI * 2.2 + ph) * 0.35;
            var localR = curlR * (0.86 + 0.22 * Math.sin(u * Math.PI)) + Math.sin(u * 22.0 + s * 9.0 + ph) * 0.0055;
            var ribbonWaveY = Math.sin(u * Math.PI * 2.6 + ph) * 0.022;
            var ribbonWaveZ = Math.cos(u * Math.PI * 1.8 + ph) * 0.018;

            out.x = xBase;
            out.y = Math.cos(theta) * localR - curlR * 0.35 + ribbonWaveY;
            out.z = Math.sin(theta) * localR + ribbonWaveZ;
          }, false)
        );
      }
    })();

    // --- (9) 手ごね肉団子：SphereGeometry(0.135, 32, 24) + 3オクターブ3Dノイズ変位（振幅 ±9%） ---
    (function buildMeatballVariants() {
      for (var v = 0; v < 3; v++) {
        var geo = new THREE.SphereGeometry(0.135, 32, 24);
        var pos = geo.attributes.position;
        var seedOff = v * 9.7;
        for (var i = 0; i < pos.count; i++) {
          var x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
          var oct1 = Math.sin(x * 19 + y * 17 + seedOff) * Math.cos(z * 21 - x * 15 + seedOff);
          var oct2 = Math.sin(z * 39 - y * 33 + seedOff * 1.7) * 0.5;
          var oct3 = Math.cos(x * 71 + z * 67 - seedOff) * 0.25;
          var disp = 1.0 + 0.09 * ((oct1 + oct2 + oct3) / 1.75);
          pos.setXYZ(i, x * disp, y * disp * 0.93, z * disp);
        }
        geo.computeVertexNormals();
        cache.meatball.push(geo);
      }
    })();

    // --- (10) むきエビ：C字カーブ(36×16分割, 頭0.056m→尾0.022m強テーパー)＋6節腹節リング＋背わた溝＋二股立体尾扇 ---
    (function buildShrimpVariants() {
      var finShape = createRoundedRectShape(0.068, 0.032, 0.015);
      var finGeo = new THREE.ExtrudeGeometry(finShape, {
        depth: 0.005,
        bevelEnabled: true,
        bevelSegments: 2,
        bevelSize: 0.003,
        bevelThickness: 0.003,
        curveSegments: 10
      });
      finGeo.rotateX(-Math.PI * 0.5);
      cache.shrimpFin = finGeo;

      var telsonGeo = new THREE.ConeGeometry(0.009, 0.042, 8);
      telsonGeo.rotateZ(Math.PI * 0.5);
      cache.shrimpTelson = telsonGeo;

      for (var v = 0; v < 3; v++) {
        var curlTotal = Math.PI * (1.26 + v * 0.10);
        var arcR = 0.108 + (1 - v) * 0.006;
        var curvePts = [];
        for (var s = 0; s <= 18; s++) {
          var st = s / 18;
          var ang = st * curlTotal;
          var r = arcR * (1.0 - st * 0.34);
          curvePts.push(new THREE.Vector3(
            Math.cos(ang) * r,
            Math.sin(st * Math.PI) * 0.018,
            Math.sin(ang) * r
          ));
        }
        var curve = new THREE.CatmullRomCurve3(curvePts, false);
        var bodyGeo = new THREE.TubeGeometry(curve, 36, 0.056, 16, false);
        var sPos = bodyGeo.attributes.position;
        var sUv = bodyGeo.attributes.uv;

        for (var k = 0; k < sPos.count; k++) {
          var u = clampVal(sUv.getX(k), 0, 1);
          var center = curve.getPointAt(u);
          var dx = sPos.getX(k) - center.x;
          var dy = sPos.getY(k) - center.y;
          var dz = sPos.getZ(k) - center.z;

          // 頭側半径 0.056m -> 尾側 0.022m の強テーパー + 頭端・尾端の丸め
          var headRound = u < 0.07 ? Math.sin((u / 0.07) * Math.PI * 0.5) : 1.0;
          var taper = ((0.056 * (1.0 - u) + 0.022 * u) / 0.056) * (0.35 + 0.65 * headRound);

          // 6節のぷっくりした腹節リング膨らみ
          var segBulge = 1.0 + 0.085 * Math.abs(Math.sin(u * Math.PI * 6.0));

          // 背側（カーブ外周方向）の浅い背わた溝
          var outLen = Math.hypot(center.x, center.z) || 1.0;
          var ox = center.x / outLen, oz = center.z / outLen;
          var vLen = Math.hypot(dx, dy, dz) || 1.0;
          var dorsalDot = (dx * ox + dz * oz) / vLen;
          var dorsalGroove = dorsalDot > 0.62 ? (1.0 - 0.14 * Math.pow((dorsalDot - 0.62) / 0.38, 2)) : 1.0;

          var scaleF = taper * segBulge * dorsalGroove;
          sPos.setXYZ(
            k,
            center.x + dx * scaleF,
            center.y + dy * scaleF * 1.06,
            center.z + dz * scaleF
          );
        }
        bodyGeo.computeVertexNormals();

        var tailEnd = curve.getPointAt(1.0);
        var tailTan = curve.getTangentAt(1.0);
        bodyGeo.userData = { tailEnd: tailEnd, tailYaw: Math.atan2(-tailTan.z, tailTan.x) };
        cache.shrimpBody.push(bodyGeo);
      }
    })();

    // --- (11) 折り湯葉：3段アコーディオン蛇腹折り畳み形状(38×10分割 S字多層シート 0.27×0.17×0.11m)＋中央湯葉帯 ---
    (function buildYubaVariants() {
      cache.yubaBand = createBeveledSlabGeometry(0.048, 0.112, 0.178, 0.016, 0.008, 0.3, 0.3);

      for (var v = 0; v < 3; v++) {
        var w = 0.265 + (v - 1) * 0.012;
        var d = 0.168 + ((2 - v) * 0.008);
        var h = 0.095 + v * 0.006;
        cache.yubaSheet.push(
          buildThickParametricSurface(38, 10, 0.0048, function (u, s, out) {
            // 3段S字アコーディオン折り返し（t = u * 3 段）
            var folds = 3.0;
            var phaseT = u * folds * Math.PI;
            // 各段で前後に大きく往復しつつ上へ積層する蛇腹断面
            var waistPinch = 1.0 - 0.18 * Math.exp(-Math.pow((Math.cos(phaseT)) / 0.45, 2));
            var xFold = Math.cos(phaseT) * (w * 0.46) * (0.90 + 0.10 * Math.sin(s * Math.PI));
            var yFold = (u - 0.5) * h + Math.sin(phaseT * 2) * 0.007;
            var zFold = (s - 0.5) * d * waistPinch + Math.sin(u * 16 + v) * 0.006;

            out.x = xFold;
            out.y = yFold;
            out.z = zFold;
          }, false)
        );
      }
    })();

    var variantCounter = 0;

    return function buildIngredient(id, explicitVariant) {
      var v = typeof explicitVariant === 'number' ? (Math.abs(explicitVariant) % 3) : ((variantCounter++) % 3);
      var g = new THREE.Group();

      if (id === 'qingcai') {
        // 瓢箪型スプーン白緑茎3枚抱き合わせ＋主脈付き濃緑フリル葉3枚
        for (var i = 0; i < 3; i++) {
          var sub = new THREE.Group();
          var vi = (v + i) % 3;
          var stalk = new THREE.Mesh(cache.qingcaiStalk[vi], mats.MAT_ORGANIC_STALK);
          var leaf = new THREE.Mesh(cache.qingcaiLeaf[vi], mats.MAT_ORGANIC_LEAF);
          stalk.castShadow = true;
          stalk.receiveShadow = true;
          leaf.castShadow = true;
          leaf.receiveShadow = true;
          sub.add(stalk, leaf);
          var spreadAng = (i - 1) * 0.44 + (v - 1) * 0.06;
          sub.rotation.y = spreadAng;
          sub.rotation.x = (i - 1) * 0.10;
          sub.rotation.z = (i === 1 ? 0.09 : -0.04);
          sub.position.set(i === 1 ? -0.012 : 0, i === 1 ? 0.014 : 0, (i - 1) * 0.024);
          g.add(sub);
        }
      } else if (id === 'hakusai') {
        // 3層重ねの反り付き白芯〜扇状黄緑縮れ葉
        for (var hc = 0; hc < 3; hc++) {
          var sheet = new THREE.Mesh(cache.hakusaiSheet[(v + hc) % 3], mats.MAT_ORGANIC_CABBAGE);
          sheet.position.set(hc * 0.008 - 0.01, hc * 0.019 - 0.016, (hc - 1) * 0.014);
          sheet.rotation.set((hc - 1) * 0.07, (hc - 1) * 0.18 + (v - 1) * 0.06, hc * 0.05);
          sheet.scale.setScalar(1.0 - hc * 0.07);
          sheet.castShadow = true;
          sheet.receiveShadow = true;
          g.add(sheet);
        }
      } else if (id === 'kinoko') {
        var cap = new THREE.Mesh(cache.kinokoCap[v], mats.MAT_ORGANIC_MUSHROOM);
        var gills = new THREE.Mesh(cache.kinokoGills, mats.MAT_ORGANIC_STALK);
        var stem = new THREE.Mesh(cache.kinokoStem[v], mats.MAT_ORGANIC_STALK);
        cap.castShadow = true;
        cap.receiveShadow = true;
        gills.receiveShadow = true;
        stem.castShadow = true;
        stem.receiveShadow = true;
        g.add(cap, gills, stem);
      } else if (id === 'renkon') {
        var lotus = new THREE.Mesh(cache.renkon[v], mats.MAT_ORGANIC_LOTUS_TOFU);
        lotus.castShadow = true;
        lotus.receiveShadow = true;
        g.add(lotus);
      } else if (id === 'tofu') {
        var tofu = new THREE.Mesh(cache.tofu[v], mats.MAT_ORGANIC_TOFU);
        tofu.castShadow = true;
        tofu.receiveShadow = true;
        g.add(tofu);
      } else if (id === 'harusame') {
        var glassNest = new THREE.Mesh(cache.harusame[v], mats.MAT_ORGANIC_NOODLE_GLASS);
        glassNest.castShadow = true;
        glassNest.receiveShadow = true;
        g.add(glassNest);
      } else if (id === 'chukamen') {
        var goldNest = new THREE.Mesh(cache.chukamen[v], mats.MAT_ORGANIC_NOODLE_GOLD);
        goldNest.castShadow = true;
        goldNest.receiveShadow = true;
        g.add(goldNest);
      } else if (id === 'sliced_meat') {
        var sliceCount = v === 1 ? 2 : 3;
        for (var sm = 0; sm < sliceCount; sm++) {
          var mSlice = new THREE.Mesh(cache.slicedMeat[(v + sm) % 3], mats.MAT_ORGANIC_MEAT);
          mSlice.position.set((sm - 1) * 0.018, sm * 0.024 - 0.015, (sm - 0.8) * 0.028);
          mSlice.rotation.set(sm * 0.14 - 0.08, (sm - 1) * 0.34 + (v - 1) * 0.1, sm * 0.07);
          mSlice.scale.setScalar(1.0 - sm * 0.06);
          mSlice.castShadow = true;
          mSlice.receiveShadow = true;
          g.add(mSlice);
        }
      } else if (id === 'meatball') {
        var mb = new THREE.Mesh(cache.meatball[v], mats.MAT_ORGANIC_MEATBALL);
        mb.rotation.set(v * 0.9, v * 1.4, v * 0.5);
        mb.castShadow = true;
        mb.receiveShadow = true;
        g.add(mb);
      } else if (id === 'shrimp') {
        var sGeo = cache.shrimpBody[v];
        var sb = new THREE.Mesh(sGeo, mats.MAT_ORGANIC_SHRIMP);
        sb.castShadow = true;
        sb.receiveShadow = true;
        g.add(sb);

        // 尾端の鮮やかな二股立体尾扇＋中央尾突起
        var tailInfo = sGeo.userData;
        var tailGroup = new THREE.Group();
        tailGroup.position.copy(tailInfo.tailEnd);
        tailGroup.rotation.y = tailInfo.tailYaw;

        var finL = new THREE.Mesh(cache.shrimpFin, mats.MAT_ORGANIC_MEAT);
        finL.position.set(0.024, 0.002, 0.015);
        finL.rotation.y = -0.38;
        finL.rotation.x = 0.15;
        finL.castShadow = true;

        var finR = new THREE.Mesh(cache.shrimpFin, mats.MAT_ORGANIC_MEAT);
        finR.position.set(0.024, 0.002, -0.015);
        finR.rotation.y = 0.38;
        finR.rotation.x = -0.15;
        finR.castShadow = true;

        var telson = new THREE.Mesh(cache.shrimpTelson, mats.MAT_ORGANIC_MEAT);
        telson.position.set(0.022, 0.004, 0);

        tailGroup.add(finL, finR, telson);
        g.add(tailGroup);
      } else if (id === 'yuba') {
        var ySheet = new THREE.Mesh(cache.yubaSheet[v], mats.MAT_ORGANIC_YUBA);
        var yBand = new THREE.Mesh(cache.yubaBand, mats.MAT_ORGANIC_YUBA);
        yBand.scale.set(0.95, 0.92, 0.92);
        ySheet.castShadow = true;
        ySheet.receiveShadow = true;
        yBand.castShadow = true;
        yBand.receiveShadow = true;
        g.add(ySheet, yBand);
      }

      g.userData.ingredientId = id;
      g.userData.variant = v;
      return g;
    };
  }

  // ============================================================================
  // 5. 主人公3Dキャラクターリグ（首・耳・鼻・前髪房・胸当てストラップ・カフス袖＆親指付き手）
  // ============================================================================
  function createProtagonistRig(mats) {
    var root = new THREE.Group();
    var bodyPivot = new THREE.Group();
    root.add(bodyPivot);

    // 胴体（紺色シャツ、回転体）
    var torsoPts = [
      new THREE.Vector2(0.00, 0.00),
      new THREE.Vector2(0.36, 0.00),
      new THREE.Vector2(0.38, 0.32),
      new THREE.Vector2(0.33, 0.68),
      new THREE.Vector2(0.20, 0.86),
      new THREE.Vector2(0.00, 0.88)
    ];
    var torsoMesh = new THREE.Mesh(new THREE.LatheGeometry(torsoPts, 32), mats.MAT_FABRIC_TUNIC);
    torsoMesh.castShadow = true;
    torsoMesh.receiveShadow = true;
    bodyPivot.add(torsoMesh);

    // 首メッシュ（LatheGeometry 20分割）
    var neckPts = [
      new THREE.Vector2(0.00, 0.82),
      new THREE.Vector2(0.115, 0.82),
      new THREE.Vector2(0.095, 0.94),
      new THREE.Vector2(0.102, 1.03),
      new THREE.Vector2(0.00, 1.04)
    ];
    var neckMesh = new THREE.Mesh(new THREE.LatheGeometry(neckPts, 20), mats.MAT_PROTAGONIST_SKIN);
    neckMesh.castShadow = true;
    neckMesh.receiveShadow = true;
    bodyPivot.add(neckMesh);

    // エプロン下胴巻き＋胸当てビブ＋首掛けストラップ＋後ろ腰結び紐
    var apronSkirtGeo = new THREE.CylinderGeometry(0.348, 0.395, 0.56, 28, 1, false, -Math.PI * 0.42, Math.PI * 0.84);
    var apronSkirt = new THREE.Mesh(apronSkirtGeo, mats.MAT_FABRIC_APRON);
    apronSkirt.position.y = 0.29;
    apronSkirt.rotation.y = -Math.PI * 0.5; // +Z 前面へ向ける（Three.js Cylinder theta=0 は +Z なので補正）
    apronSkirt.rotation.y = 0;
    apronSkirt.castShadow = true;
    apronSkirt.receiveShadow = true;
    bodyPivot.add(apronSkirt);

    var bibMesh = new THREE.Mesh(
      createBeveledSlabGeometry(0.34, 0.28, 0.055, 0.035, 0.014, 0.6, 0.6),
      mats.MAT_FABRIC_APRON
    );
    bibMesh.position.set(0, 0.67, 0.305);
    bibMesh.rotation.x = -0.18;
    bibMesh.castShadow = true;
    bodyPivot.add(bibMesh);

    var neckStrapCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.13, 0.78, 0.25),
      new THREE.Vector3(-0.14, 0.90, 0.04),
      new THREE.Vector3(0.00, 0.91, -0.14),
      new THREE.Vector3(0.14, 0.90, 0.04),
      new THREE.Vector3(0.13, 0.78, 0.25)
    ]);
    var neckStrap = new THREE.Mesh(new THREE.TubeGeometry(neckStrapCurve, 24, 0.018, 8, false), mats.MAT_FABRIC_APRON);
    neckStrap.castShadow = true;
    bodyPivot.add(neckStrap);

    var waistTieGeo = new THREE.TorusGeometry(0.355, 0.018, 8, 28);
    waistTieGeo.rotateX(Math.PI * 0.5);
    var waistTie = new THREE.Mesh(waistTieGeo, mats.MAT_FABRIC_APRON);
    waistTie.position.y = 0.55;
    bodyPivot.add(waistTie);

    var knotGeo = createBeveledSlabGeometry(0.08, 0.14, 0.04, 0.016, 0.01, 0.4, 0.4);
    var tieL = new THREE.Mesh(knotGeo, mats.MAT_FABRIC_APRON);
    tieL.position.set(-0.05, 0.48, -0.37);
    tieL.rotation.z = 0.32;
    var tieR = new THREE.Mesh(knotGeo, mats.MAT_FABRIC_APRON);
    tieR.position.set(0.05, 0.48, -0.37);
    tieR.rotation.z = -0.32;
    bodyPivot.add(tieL, tieR);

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

    // 左右の丸耳＋立体的な小鼻
    var earGeo = new THREE.SphereGeometry(0.062, 16, 14);
    earGeo.scale(0.55, 1.05, 0.82);
    var leftEar = new THREE.Mesh(earGeo, mats.MAT_PROTAGONIST_SKIN);
    leftEar.position.set(-0.285, 0.01, 0.01);
    leftEar.rotation.y = -0.22;
    var rightEar = new THREE.Mesh(earGeo, mats.MAT_PROTAGONIST_SKIN);
    rightEar.position.set(0.285, 0.01, 0.01);
    rightEar.rotation.y = 0.22;

    var noseGeo = new THREE.SphereGeometry(0.036, 16, 14);
    noseGeo.scale(0.95, 0.88, 1.15);
    var noseMesh = new THREE.Mesh(noseGeo, mats.MAT_PROTAGONIST_SKIN);
    noseMesh.position.set(0, -0.018, 0.282);
    noseMesh.castShadow = true;
    headPivot.add(leftEar, rightEar, noseMesh);

    // 髪ドーム＋額にかかる立体前髪房（4房のテーパー曲面）＋後頭部の丸み束
    var hairGeo = new THREE.SphereGeometry(0.304, 32, 24, 0, Math.PI * 2, 0, Math.PI * 0.64);
    var hairMesh = new THREE.Mesh(hairGeo, mats.MAT_PROTAGONIST_HAIR);
    hairMesh.rotation.x = -0.24;
    hairMesh.position.set(0, 0.03, -0.02);
    hairMesh.castShadow = true;
    headPivot.add(hairMesh);

    var backBunPts = [
      new THREE.Vector2(0.00, -0.08),
      new THREE.Vector2(0.095, -0.05),
      new THREE.Vector2(0.11, 0.02),
      new THREE.Vector2(0.075, 0.08),
      new THREE.Vector2(0.00, 0.095)
    ];
    var backBun = new THREE.Mesh(new THREE.LatheGeometry(backBunPts, 20), mats.MAT_PROTAGONIST_HAIR);
    backBun.position.set(0, 0.05, -0.29);
    backBun.rotation.x = -1.35;
    backBun.castShadow = true;
    headPivot.add(backBun);

    var bangOffsets = [-0.145, -0.052, 0.048, 0.140];
    for (var bg = 0; bg < bangOffsets.length; bg++) {
      var bx = bangOffsets[bg];
      var bCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(bx * 0.85, 0.25, 0.16),
        new THREE.Vector3(bx, 0.19, 0.255),
        new THREE.Vector3(bx + (bg - 1.5) * 0.015, 0.125 + (bg % 2) * 0.012, 0.276)
      ]);
      var bangGeo = new THREE.TubeGeometry(bCurve, 12, 0.036, 10, false);
      var bp = bangGeo.attributes.position;
      var bu = bangGeo.attributes.uv;
      for (var bi = 0; bi < bp.count; bi++) {
        var bt = bu.getX(bi);
        var bc = bCurve.getPointAt(clampVal(bt, 0, 1));
        var tap = 1.0 - bt * 0.68;
        bp.setXYZ(bi, bc.x + (bp.getX(bi) - bc.x) * tap * 1.25, bc.y + (bp.getY(bi) - bc.y) * tap, bc.z + (bp.getZ(bi) - bc.z) * tap * 0.72);
      }
      bangGeo.computeVertexNormals();
      var bangMesh = new THREE.Mesh(bangGeo, mats.MAT_PROTAGONIST_HAIR);
      bangMesh.castShadow = true;
      headPivot.add(bangMesh);
    }

    // 目・瞳・眉
    var eyeWhiteGeo = new THREE.SphereGeometry(0.056, 20, 16);
    eyeWhiteGeo.scale(1.0, 1.15, 0.55);
    var pupilGeo = new THREE.SphereGeometry(0.030, 16, 14);
    pupilGeo.scale(1.0, 1.08, 0.5);
    var browGeo = createBeveledSlabGeometry(0.11, 0.024, 0.03, 0.01, 0.006, 0.3, 0.3);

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

    // 口
    var mouthCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.075, 0.02, 0),
      new THREE.Vector3(0.0, -0.028, 0.01),
      new THREE.Vector3(0.075, 0.02, 0)
    ]);
    var mouthMesh = new THREE.Mesh(new THREE.TubeGeometry(mouthCurve, 18, 0.016, 10, false), mats.MAT_PROTAGONIST_HAIR);
    mouthMesh.position.set(0, -0.092, 0.266);
    headPivot.add(mouthMesh);

    // 冷や汗粒メッシュ（最大7粒）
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

    // 袖の膨らみと折り返しカフス付き腕（LatheGeometry 20分割）＋親指が分かれたミトン型立体手メッシュ
    var sleevePts = [
      new THREE.Vector2(0.000, -0.33),
      new THREE.Vector2(0.068, -0.33),
      new THREE.Vector2(0.074, -0.30), // 折り返しカフス下段
      new THREE.Vector2(0.074, -0.255), // 折り返しカフス上段
      new THREE.Vector2(0.064, -0.245), // カフスくびれ
      new THREE.Vector2(0.084, -0.15), // 袖の自然な膨らみ
      new THREE.Vector2(0.078, -0.02),
      new THREE.Vector2(0.000, 0.01)
    ];
    var sleeveLatheGeo = new THREE.LatheGeometry(sleevePts, 20);
    var palmGeo = createBeveledSlabGeometry(0.095, 0.115, 0.056, 0.026, 0.014, 0.3, 0.3);
    var thumbGeo = createBeveledSlabGeometry(0.036, 0.066, 0.036, 0.014, 0.008, 0.3, 0.3);

    function makeArm(sideSign) {
      var shoulder = new THREE.Group();
      shoulder.position.set(sideSign * 0.36, 0.72, 0.02);

      var sleeve = new THREE.Mesh(sleeveLatheGeo, mats.MAT_FABRIC_TUNIC);
      sleeve.castShadow = true;
      sleeve.receiveShadow = true;

      var handGroup = new THREE.Group();
      handGroup.position.set(0, -0.375, 0.008);
      var palm = new THREE.Mesh(palmGeo, mats.MAT_PROTAGONIST_SKIN);
      palm.castShadow = true;
      var thumb = new THREE.Mesh(thumbGeo, mats.MAT_PROTAGONIST_SKIN);
      thumb.position.set(-sideSign * 0.046, 0.016, 0.018);
      thumb.rotation.z = sideSign * 0.52;
      thumb.rotation.x = 0.25;
      thumb.castShadow = true;
      handGroup.add(palm, thumb);

      shoulder.add(sleeve, handGroup);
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

      var tAmp = protagonistElem.tremorAmp || 0;
      var tFreq = protagonistElem.tremorFreq || 0;
      var jx = tAmp > 0 ? Math.sin(timeSec * tFreq * 2.1) * tAmp : 0;
      var jy = tAmp > 0 ? Math.cos(timeSec * tFreq * 2.7) * tAmp * 0.45 : 0;
      var jz = tAmp > 0 ? Math.sin(timeSec * tFreq * 1.9 + 1.2) * tAmp * 0.65 : 0;

      var status = protagonistElem.status;
      var bounce = Math.sin(timeSec * 3.2) * 0.018 + joyPulse * 0.07;

      if (status === 'STUNNED_HEAD_CLUTCH') {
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
  // 6. メイン3Dシーン構築・5側面刷新・インタラクション・レンダリングループ
  // ============================================================================
  function initApp() {
    var container = document.getElementById('game-root');
    if (!container) return;

    var scene = new THREE.Scene();
    // 近景(0〜5.5m)は一切霞ませず遠景(5.5〜21.0m)のみ夜の空気へ溶け込ませる線形フォグ
    scene.fog = new THREE.Fog(0x090c18, 5.5, 21.0);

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
    renderer.toneMappingExposure = 1.02;
    container.appendChild(renderer.domElement);

    // テクスチャ＆マテリアル生成
    var texSets = TX.createAllTextureSets();

    // 屋台IBL環境マップ（PMREMGenerator -> scene.environment）
    var pmremGenerator = new THREE.PMREMGenerator(renderer);
    if (pmremGenerator.compileEquirectangularShader) {
      pmremGenerator.compileEquirectangularShader();
    }
    var envRT = pmremGenerator.fromEquirectangular(texSets.stallEnvEquirect);
    scene.environment = envRT.texture;
    renderer.setRenderTarget(null);
    pmremGenerator.dispose();
    texSets.stallEnvEquirect.dispose();

    var mats = createAllMaterials(texSets);

    // 頂点カラーAO対応の専用クローンマテリアル（InstancedMeshと非共有にし r128 シェーダ競合を防止）
    var bowlInnerAoMat = mats.MAT_CERAMIC_IVORY.clone();
    bowlInnerAoMat.vertexColors = true;
    bowlInnerAoMat.name = 'MAT_CERAMIC_IVORY_INNER_AO';

    var recessedPanMat = mats.MAT_METAL_STAINLESS.clone();
    recessedPanMat.vertexColors = true;
    recessedPanMat.side = THREE.DoubleSide;
    recessedPanMat.name = 'MAT_METAL_STAINLESS_PAN_AO';

    var bambooLouverInstMat = mats.MAT_WOOD_BAMBOO.clone();
    bambooLouverInstMat.name = 'MAT_WOOD_BAMBOO_LOUVER_INST';

    var buildIngredientMesh = createIngredientMeshFactory(mats);
    var dummy = new THREE.Object3D();

    // 1. 夜空ドーム
    var skyDome = new THREE.Mesh(new THREE.SphereGeometry(46, 32, 24), mats.MAT_SKY_GRADIENT);
    scene.add(skyDome);

    // 2. 光源再設計（明暗の幅 5%〜95%、斜め逆光寄りキーライト、第2シャドウ付き暖色スポット、距離制限フィル）
    var hemiLight = new THREE.HemisphereLight(0xb8c8e8, 0x120c10, 0.22);
    scene.add(hemiLight);

    var keyLight = new THREE.DirectionalLight(0xffdfb8, 1.68);
    keyLight.position.set(-2.6, 5.9, 2.2);
    keyLight.target.position.set(0.25, 0.0, 0.15);
    scene.add(keyLight.target);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.camera.near = 0.8;
    keyLight.shadow.camera.far = 14.5;
    keyLight.shadow.camera.left = -4.8;
    keyLight.shadow.camera.right = 5.2;
    keyLight.shadow.camera.top = 3.5;
    keyLight.shadow.camera.bottom = -2.6;
    keyLight.shadow.bias = -0.00015;
    if ('normalBias' in keyLight.shadow) {
      keyLight.shadow.normalBias = 0.016;
    }
    scene.add(keyLight);

    // 会計・厨房側を照らす第2シャドウ付き暖色スポットライト
    var checkoutWarmSpot = new THREE.SpotLight(0xff9c44, 1.38, 11.0, 0.68, 0.65, 1.5);
    checkoutWarmSpot.position.set(2.35, 3.45, 1.25);
    checkoutWarmSpot.target.position.set(2.30, 0.05, 0.20);
    scene.add(checkoutWarmSpot.target);
    checkoutWarmSpot.castShadow = true;
    checkoutWarmSpot.shadow.mapSize.width = 1024;
    checkoutWarmSpot.shadow.mapSize.height = 1024;
    checkoutWarmSpot.shadow.camera.near = 0.5;
    checkoutWarmSpot.shadow.camera.far = 8.5;
    checkoutWarmSpot.shadow.bias = -0.0002;
    scene.add(checkoutWarmSpot);

    // 局所フィルライト（冷蔵ショーケース Stage 1 / Stage 2 各2.5m限定）
    var coolCaseLight1 = new THREE.PointLight(0xc8ebff, 0.52, 2.5, 2);
    coolCaseLight1.position.set(-2.15, 0.92, -0.25);
    scene.add(coolCaseLight1);

    var coolCaseLight2 = new THREE.PointLight(0xc8ebff, 0.52, 2.5, 2);
    coolCaseLight2.position.set(0.15, 0.92, -0.25);
    scene.add(coolCaseLight2);

    // 銅鍋コンロ下の赤熱炭火グロウ
    var stoveEmberLight = new THREE.PointLight(0xff4d1a, 0.65, 1.6, 2);
    stoveEmberLight.position.set(0.96, -0.22, -1.42);
    scene.add(stoveEmberLight);

    // 客席遠景の柔らかな提灯バウンス灯（近景暗部を潰さない遠距離配置）
    var alleyLanternGlow = new THREE.PointLight(0xff9438, 0.62, 7.5, 2);
    alleyLanternGlow.position.set(-0.6, 2.05, -5.0);
    scene.add(alleyLanternGlow);

    // 非言語ナビゲーション用誘導ライト
    var affordanceGlowLight = new THREE.PointLight(0xffcb6b, 0.72, 2.6, 2);
    affordanceGlowLight.position.set(0.15, 1.55, 0.72);
    scene.add(affordanceGlowLight);

    // 3. 地面（1024×1024 テラゾー石材スラブ床）
    var floorGeo = new THREE.PlaneGeometry(34, 28, 1, 1);
    floorGeo.rotateX(-Math.PI * 0.5);
    var floorMesh = new THREE.Mesh(floorGeo, mats.MAT_FLOOR_TERRAZZO);
    floorMesh.position.y = -0.95;
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    var staticAORecords = [];
    function queueStaticAO(x, y, z, rx, rz) {
      staticAORecords.push({ x: x, y: y, z: z, rx: rx, rz: rz });
    }

    // ========================================================================
    // 3-A. カウンター本体の建築的ディテール構築（無垢一枚板天板＋腰壁＋30本縦割り竹ルーバー＋横框＋石巾木）
    //      天板上面高さ counterTopY = 0.03 を完全維持
    // ========================================================================
    var counterTopY = 0.03;

    // 1) 無垢一枚板天板（幅 8.92m × 厚さ 0.085m × 奥行 2.16m、中心 (0.15, -0.0125, 0.22)、上面 y=+0.030）
    var counterSlabTop = new THREE.Mesh(
      createBeveledSlabGeometry(8.92, 0.085, 2.16, 0.06, 0.020, 2.20, 1.15),
      mats.MAT_WOOD_WALNUT
    );
    counterSlabTop.position.set(0.15, -0.0125, 0.22);
    counterSlabTop.castShadow = true;
    counterSlabTop.receiveShadow = true;
    scene.add(counterSlabTop);

    // 2) 腰壁コア（幅 8.72m × 高さ 0.80m × 奥行 1.96m、中心 (0.15, -0.455, 0.13)）
    var darkFrameWoodMat = mats.MAT_WOOD_WALNUT.clone();
    darkFrameWoodMat.color = new THREE.Color(0x6e5444);
    darkFrameWoodMat.name = 'MAT_WOOD_WALNUT_DARK_FRAME';

    var counterApronCore = new THREE.Mesh(
      createBeveledSlabGeometry(8.72, 0.80, 1.96, 0.04, 0.018, 1.80, 1.20),
      darkFrameWoodMat
    );
    counterApronCore.position.set(0.15, -0.455, 0.13);
    counterApronCore.castShadow = true;
    counterApronCore.receiveShadow = true;
    scene.add(counterApronCore);

    // 3) 前面の縦割り竹かまぼこルーバー列（30本 InstancedMesh、全インスタンス setColorAt で ±9% 揺らぎ）
    var bambooSlatCount = 30;
    var bambooSlatGeo = createHalfBambooSlatGeometry(0.048, 0.74);
    var bambooLouvers = new THREE.InstancedMesh(bambooSlatGeo, bambooLouverInstMat, bambooSlatCount);
    bambooLouvers.castShadow = true;
    bambooLouvers.receiveShadow = true;
    var tmpSlatColor = new THREE.Color();

    for (var bl = 0; bl < bambooSlatCount; bl++) {
      var lx = -4.10 + bl * ((4.40 - (-4.10)) / (bambooSlatCount - 1));
      var seedA = Math.sin(bl * 12.9898) * 43758.5453;
      var fracA = seedA - Math.floor(seedA);
      var seedB = Math.sin(bl * 78.233 + 1.7) * 29431.135;
      var fracB = seedB - Math.floor(seedB);

      dummy.position.set(lx, -0.45 + (fracB - 0.5) * 0.012, 1.115);
      dummy.rotation.set(0, (fracA - 0.5) * 0.10, (bl % 2 === 0 ? 0 : Math.PI));
      dummy.scale.set(1.0 + (fracB - 0.5) * 0.06, 1.0, 1.0);
      dummy.updateMatrix();
      bambooLouvers.setMatrixAt(bl, dummy.matrix);

      // ±9% の明度・黄味揺らぎ（必ず全30インスタンスに setColorAt を実行）
      var lum = 0.91 + fracA * 0.18;
      var warm = (fracB - 0.5) * 0.08;
      tmpSlatColor.setRGB(clampVal(lum + warm, 0.78, 1.12), clampVal(lum, 0.78, 1.10), clampVal(lum - warm * 1.1, 0.72, 1.08));
      bambooLouvers.setColorAt(bl, tmpSlatColor);
    }
    bambooLouvers.instanceMatrix.needsUpdate = true;
    if (bambooLouvers.instanceColor) bambooLouvers.instanceColor.needsUpdate = true;
    scene.add(bambooLouvers);

    // 4) 上下の横框（かまち）2本＋足元石巾木
    var kamachiGeo = createBeveledSlabGeometry(8.78, 0.055, 0.075, 0.016, 0.010, 1.80, 0.80);
    var topKamachi = new THREE.Mesh(kamachiGeo, darkFrameWoodMat);
    topKamachi.position.set(0.15, -0.08, 1.125);
    topKamachi.castShadow = true;
    topKamachi.receiveShadow = true;

    var botKamachi = new THREE.Mesh(kamachiGeo, darkFrameWoodMat);
    botKamachi.position.set(0.15, -0.82, 1.125);
    botKamachi.castShadow = true;
    botKamachi.receiveShadow = true;
    scene.add(topKamachi, botKamachi);

    var stonePlinth = new THREE.Mesh(
      createBeveledSlabGeometry(8.80, 0.11, 2.02, 0.03, 0.014, 1.60, 1.60),
      mats.MAT_FLOOR_TERRAZZO
    );
    stonePlinth.position.set(0.15, -0.895, 0.16);
    stonePlinth.castShadow = true;
    stonePlinth.receiveShadow = true;
    scene.add(stonePlinth);
    queueStaticAO(0.15, -0.946, 0.18, 4.55, 1.18);

    // カウンター天板オーバーハング直下の帯状AOストリップ（天板の重みと接地感）
    var overhangAoGeo = new THREE.PlaneGeometry(8.76, 0.19);
    var overhangAoStrip = new THREE.Mesh(overhangAoGeo, mats.MAT_LINEAR_AO);
    overhangAoStrip.position.set(0.15, -0.145, 1.166);
    scene.add(overhangAoStrip);

    // ========================================================================
    // 3-B. 半開放屋台＋奥の客席＋夜市路地の3層空間（旧 backWallLeft 7.2×4.6m を撤去）
    // ========================================================================
    // 1) 中景：低い手塗り漆喰腰壁（x = -5.2 〜 +5.2, 高さ 1.78m [y = -0.95 〜 +0.83], z = -2.35）＋濃色木笠木
    var lowPlasterWall = new THREE.Mesh(
      createBeveledSlabGeometry(10.4, 1.78, 0.28, 0.03, 0.018, 10.4, 1.78),
      mats.MAT_WALL_BRICK
    );
    lowPlasterWall.position.set(0.0, -0.06, -2.35);
    lowPlasterWall.castShadow = true;
    lowPlasterWall.receiveShadow = true;
    scene.add(lowPlasterWall);

    var wallCopingBoard = new THREE.Mesh(
      createBeveledSlabGeometry(10.52, 0.06, 0.35, 0.02, 0.012, 2.2, 0.8),
      mats.MAT_WOOD_WALNUT
    );
    wallCopingBoard.position.set(0.0, 0.855, -2.35);
    wallCopingBoard.castShadow = true;
    wallCopingBoard.receiveShadow = true;
    scene.add(wallCopingBoard);
    queueStaticAO(0.0, -0.946, -2.35, 5.25, 0.32);

    // 腰壁から天井梁へ立ち上がる太い木柱（x = -4.85, -1.55, +1.75, +4.95）＋柱脚石礎盤
    var stallPillarXs = [-4.85, -1.55, 1.75, 4.95];
    var stallPillarGeo = createBeveledSlabGeometry(0.28, 3.65, 0.28, 0.03, 0.016, 0.8, 1.8);
    var plinthBaseGeo = createBeveledSlabGeometry(0.40, 0.16, 0.40, 0.03, 0.015, 0.8, 0.8);
    for (var spx = 0; spx < stallPillarXs.length; spx++) {
      var pxVal = stallPillarXs[spx];
      var pMesh = new THREE.Mesh(stallPillarGeo, darkFrameWoodMat);
      pMesh.position.set(pxVal, 0.88, -2.35);
      pMesh.castShadow = true;
      pMesh.receiveShadow = true;
      var pStone = new THREE.Mesh(plinthBaseGeo, mats.MAT_FLOOR_TERRAZZO);
      pStone.position.set(pxVal, -0.87, -2.35);
      pStone.receiveShadow = true;
      scene.add(pMesh, pStone);
      queueStaticAO(pxVal, -0.945, -2.35, 0.36, 0.36);
    }

    // 奥天井梁（y = 2.65, z = -2.35）と垂木（たるき）列
    var backMainBeam = new THREE.Mesh(
      createBeveledSlabGeometry(10.8, 0.24, 0.32, 0.03, 0.016, 2.4, 0.8),
      darkFrameWoodMat
    );
    backMainBeam.position.set(0.05, 2.65, -2.35);
    backMainBeam.castShadow = true;
    scene.add(backMainBeam);

    var rafterGeo = createBeveledSlabGeometry(0.11, 0.13, 2.45, 0.018, 0.010, 0.6, 1.6);
    for (var rf = 0; rf < 9; rf++) {
      var rafter = new THREE.Mesh(rafterGeo, darkFrameWoodMat);
      rafter.position.set(-4.4 + rf * 1.12, 2.60, -1.55);
      rafter.rotation.x = 0.07;
      scene.add(rafter);
    }

    // 左端スパン（x = -4.85 〜 -3.45, z = -2.22）のみ木製格子パネル＋2段調理木棚＋小鉢・ラー油甕・黒酢瓶・竹ざる
    var prepShelfGroup = new THREE.Group();
    prepShelfGroup.position.set(-4.15, 0, -2.20);
    scene.add(prepShelfGroup);

    var latticeSlatGeo = createBeveledSlabGeometry(0.045, 1.68, 0.035, 0.008, 0.006, 0.4, 1.2);
    for (var ls = 0; ls < 9; ls++) {
      var lSlat = new THREE.Mesh(latticeSlatGeo, darkFrameWoodMat);
      lSlat.position.set(-0.56 + ls * 0.14, 1.72, -0.08);
      prepShelfGroup.add(lSlat);
    }
    var shelfBoardGeo = createBeveledSlabGeometry(1.28, 0.042, 0.32, 0.02, 0.010, 1.3, 0.5);
    var shelfLower = new THREE.Mesh(shelfBoardGeo, mats.MAT_WOOD_WALNUT);
    shelfLower.position.set(0, 1.22, 0.05);
    shelfLower.castShadow = true;
    shelfLower.receiveShadow = true;
    var shelfUpper = new THREE.Mesh(shelfBoardGeo, mats.MAT_WOOD_WALNUT);
    shelfUpper.position.set(0, 1.72, 0.05);
    shelfUpper.castShadow = true;
    shelfUpper.receiveShadow = true;
    prepShelfGroup.add(shelfLower, shelfUpper);

    // 棚上プロップ（文字・記号ゼロ）：予備小鉢スタック3組、陶器ラー油甕2個、黒酢ガラス瓶3本、竹ざる2枚
    for (var bst = 0; bst < 3; bst++) {
      for (var bi2 = 0; bi2 < 3; bi2++) {
        var miniBowl = createCeramicBowlGroup(mats, bst === 1, 0.19, bowlInnerAoMat);
        miniBowl.position.set(-0.44 + bst * 0.22, 1.24 + bi2 * 0.042, 0.06);
        prepShelfGroup.add(miniBowl);
      }
    }
    var jarPts = [
      new THREE.Vector2(0.00, 0.00),
      new THREE.Vector2(0.075, 0.00),
      new THREE.Vector2(0.115, 0.09),
      new THREE.Vector2(0.105, 0.18),
      new THREE.Vector2(0.065, 0.22),
      new THREE.Vector2(0.078, 0.245),
      new THREE.Vector2(0.00, 0.255)
    ];
    var jarGeo = new THREE.LatheGeometry(jarPts, 24);
    for (var jr = 0; jr < 2; jr++) {
      var chiliJar = new THREE.Mesh(jarGeo, mats.MAT_CERAMIC_MAIN_BOWL);
      chiliJar.position.set(0.20 + jr * 0.26, 1.24, 0.05);
      chiliJar.castShadow = true;
      prepShelfGroup.add(chiliJar);
    }
    var bottlePts = [
      new THREE.Vector2(0.00, 0.00),
      new THREE.Vector2(0.042, 0.00),
      new THREE.Vector2(0.046, 0.15),
      new THREE.Vector2(0.020, 0.21),
      new THREE.Vector2(0.022, 0.27),
      new THREE.Vector2(0.00, 0.275)
    ];
    var bottleGeo = new THREE.LatheGeometry(bottlePts, 18);
    for (var bt = 0; bt < 3; bt++) {
      var bottle = new THREE.Mesh(bottleGeo, darkFrameWoodMat);
      bottle.position.set(-0.44 + bt * 0.14, 1.74, 0.06);
      bottle.castShadow = true;
      prepShelfGroup.add(bottle);
    }
    var colanderPts = [
      new THREE.Vector2(0.00, 0.00),
      new THREE.Vector2(0.11, 0.015),
      new THREE.Vector2(0.17, 0.065),
      new THREE.Vector2(0.16, 0.070),
      new THREE.Vector2(0.00, 0.008)
    ];
    var colanderGeo = new THREE.LatheGeometry(colanderPts, 24);
    for (var cl = 0; cl < 2; cl++) {
      var zaru = new THREE.Mesh(colanderGeo, mats.MAT_WOOD_BAMBOO);
      zaru.position.set(0.12 + cl * 0.30, 1.82, 0.02);
      zaru.rotation.x = 0.85;
      zaru.rotation.z = (cl - 0.5) * 0.25;
      prepShelfGroup.add(zaru);
    }

    // 2) 中景上部：軒先木梁と竹竿＋「屋台のれん（6連割れ藍染め麻暖簾）」（z = -0.95, 下端 y=1.86〜上端 y=2.46）
    var frontEaveBeam = new THREE.Mesh(
      createBeveledSlabGeometry(9.6, 0.18, 0.22, 0.025, 0.014, 2.2, 0.6),
      darkFrameWoodMat
    );
    frontEaveBeam.position.set(0.10, 2.58, -0.95);
    frontEaveBeam.castShadow = true;
    scene.add(frontEaveBeam);

    var norenBambooRodGeo = new THREE.CylinderGeometry(0.030, 0.030, 8.6, 16);
    norenBambooRodGeo.rotateZ(Math.PI * 0.5);
    var norenBambooRod = new THREE.Mesh(norenBambooRodGeo, mats.MAT_WOOD_BAMBOO);
    norenBambooRod.position.set(-0.20, 2.47, -0.95);
    norenBambooRod.castShadow = true;
    scene.add(norenBambooRod);

    // 10×12分割の緩やかな反りドレープ曲面（上端 y=0 をピボットにして丈 0.60m 下がる）
    function createDrapedNorenPanelGeometry(w, h) {
      var geo = new THREE.PlaneGeometry(w, h, 10, 12);
      geo.translate(0, -h * 0.5, 0); // 上端 y=0 が竹竿ピボット
      var pos = geo.attributes.position;
      for (var i = 0; i < pos.count; i++) {
        var x = pos.getX(i);
        var y = pos.getY(i); // 0 .. -h
        var dropT = -y / h; // 0(上) .. 1(裾)
        var bellyZ = Math.sin(dropT * Math.PI) * 0.028 + Math.cos((x / w) * Math.PI * 2.0) * 0.012 * dropT;
        pos.setZ(i, bellyZ);
      }
      geo.computeVertexNormals();
      return geo;
    }

    var norenPanelGeo = createDrapedNorenPanelGeometry(0.65, 0.60);
    var norenPivots = [];
    // x = -3.40 〜 +0.85 にかけて 6枚（幅0.65m, 隙間0.06m => ピッチ0.71m, 中心 -3.075 〜 +0.475）
    for (var nr = 0; nr < 6; nr++) {
      var npiv = new THREE.Group();
      npiv.position.set(-3.075 + nr * 0.71, 2.46, -0.95);
      var nMesh = new THREE.Mesh(norenPanelGeo, mats.MAT_FABRIC_NOREN);
      nMesh.castShadow = true;
      nMesh.receiveShadow = true;
      npiv.add(nMesh);
      scene.add(npiv);
      norenPivots.push({ group: npiv, phase: nr * 0.95 });
    }

    // 3) 中景〜遠景：画面内に確実に収まる吊り提灯群（全16灯：シェード＋上下黒塗り口金リング＋吊り紐＋朱赤房飾り）
    var lanternShadePts = [
      new THREE.Vector2(0.00, -0.22),
      new THREE.Vector2(0.13, -0.20),
      new THREE.Vector2(0.22, -0.08),
      new THREE.Vector2(0.23, 0.05),
      new THREE.Vector2(0.14, 0.19),
      new THREE.Vector2(0.00, 0.22)
    ];
    var lanternShadeGeo = new THREE.LatheGeometry(lanternShadePts, 28);

    // 上下口金＋吊り紐を1ジオメトリ化
    var capTopGeo = new THREE.CylinderGeometry(0.095, 0.115, 0.042, 20);
    capTopGeo.translate(0, 0.225, 0);
    var capBotGeo = new THREE.CylinderGeometry(0.110, 0.090, 0.042, 20);
    capBotGeo.translate(0, -0.225, 0);
    var cordGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.42, 8);
    cordGeo.translate(0, 0.44, 0);
    var lanternHardwareGeo = mergeBufferGeometriesSimple([capTopGeo, capBotGeo, cordGeo]);

    // 下端から揺れる朱赤の房飾り（タッセル結び球＋円錐房）
    var knotBeadGeo = new THREE.SphereGeometry(0.026, 12, 10);
    knotBeadGeo.translate(0, -0.265, 0);
    var tasselConeGeo = new THREE.ConeGeometry(0.034, 0.14, 14);
    tasselConeGeo.translate(0, -0.35, 0);
    var lanternTasselGeo = mergeBufferGeometriesSimple([knotBeadGeo, tasselConeGeo]);

    // 軒先4灯（z=-0.86, y=2.06〜2.12：開始画面 NDC y ≈ +0.67 に確実に映る）＋中遠景12灯＝計16灯
    var lanternCoords = [
      // 軒先4灯
      [-3.45, 2.08, -0.86],
      [-0.92, 2.12, -0.86],
      [1.05, 2.10, -0.86],
      [3.05, 2.06, -0.86],
      // 厨房軒裏・客席上・夜市路地奥12灯
      [-2.35, 2.15, -2.30],
      [0.40, 2.18, -2.30],
      [3.25, 2.14, -2.30],
      [-2.55, 2.12, -4.55],
      [-0.20, 2.16, -4.85],
      [2.20, 2.14, -4.60],
      [4.45, 2.10, -5.20],
      [-3.40, 2.22, -6.85],
      [-0.85, 2.24, -7.10],
      [1.85, 2.20, -6.95],
      [-1.90, 2.28, -9.60],
      [1.40, 2.26, -9.65]
    ];

    var lanternShadeInst = new THREE.InstancedMesh(lanternShadeGeo, mats.MAT_FABRIC_LANTERN.clone(), lanternCoords.length);
    var lanternCapInst = new THREE.InstancedMesh(lanternHardwareGeo, mats.MAT_PROTAGONIST_HAIR.clone(), lanternCoords.length);
    var lanternTasselInst = new THREE.InstancedMesh(lanternTasselGeo, mats.MAT_FABRIC_APRON.clone(), lanternCoords.length);

    function updateLanternInstances(timeSec) {
      for (var li = 0; li < lanternCoords.length; li++) {
        var lc = lanternCoords[li];
        var sc = li < 4 ? 0.96 : li < 11 ? 0.84 : 0.74;
        var swayZ = Math.sin(timeSec * 1.45 + li * 0.8) * 0.032;
        var swayX = Math.cos(timeSec * 1.15 + li * 1.1) * 0.020;
        dummy.position.set(lc[0], lc[1], lc[2]);
        dummy.rotation.set(swayX, li * 0.55, swayZ);
        dummy.scale.setScalar(sc);
        dummy.updateMatrix();
        lanternShadeInst.setMatrixAt(li, dummy.matrix);
        lanternCapInst.setMatrixAt(li, dummy.matrix);
        lanternTasselInst.setMatrixAt(li, dummy.matrix);
      }
      lanternShadeInst.instanceMatrix.needsUpdate = true;
      lanternCapInst.instanceMatrix.needsUpdate = true;
      lanternTasselInst.instanceMatrix.needsUpdate = true;
    }
    updateLanternInstances(0);
    scene.add(lanternShadeInst, lanternCapInst, lanternTasselInst);

    // 4) 遠景：開始画面正面奥にも見える客席エリア（4卓・4本脚＋丸貫リング付き丸椅子16脚・卓上白磁小鉢＆箸立て）
    var bgTableCoords = [
      [-2.45, -4.75],
      [-0.25, -5.75],
      [2.25, -4.85],
      [4.55, -6.70]
    ];

    // 丸テーブル一体ジオメトリ（床 y=-0.95 基準：十字脚台座＋旋盤挽き脚柱＋面取り丸天板 半径0.66m 高さ0.73m => 天板 y=-0.22）
    var tblFootA = createBeveledSlabGeometry(0.76, 0.06, 0.11, 0.02, 0.012, 0.8, 0.8);
    tblFootA.translate(0, 0.03, 0);
    var tblFootB = createBeveledSlabGeometry(0.11, 0.06, 0.76, 0.02, 0.012, 0.8, 0.8);
    tblFootB.translate(0, 0.03, 0);
    var tblColPts = [
      new THREE.Vector2(0.00, 0.05),
      new THREE.Vector2(0.14, 0.05),
      new THREE.Vector2(0.09, 0.16),
      new THREE.Vector2(0.068, 0.42),
      new THREE.Vector2(0.095, 0.56),
      new THREE.Vector2(0.072, 0.68),
      new THREE.Vector2(0.22, 0.70),
      new THREE.Vector2(0.00, 0.70)
    ];
    var tblColGeo = new THREE.LatheGeometry(tblColPts, 20);
    var tblTopPts = [
      new THREE.Vector2(0.00, 0.69),
      new THREE.Vector2(0.63, 0.69),
      new THREE.Vector2(0.66, 0.715),
      new THREE.Vector2(0.65, 0.745),
      new THREE.Vector2(0.00, 0.745)
    ];
    var tblTopGeo = new THREE.LatheGeometry(tblTopPts, 32);
    var fullTableGeo = mergeBufferGeometriesSimple([tblFootA, tblFootB, tblColGeo, tblTopGeo]);

    for (var tb = 0; tb < bgTableCoords.length; tb++) {
      var txp = bgTableCoords[tb][0];
      var tzp = bgTableCoords[tb][1];
      var tblMesh = new THREE.Mesh(fullTableGeo, mats.MAT_WOOD_WALNUT);
      tblMesh.position.set(txp, -0.95, tzp);
      tblMesh.castShadow = true;
      tblMesh.receiveShadow = true;
      scene.add(tblMesh);
      queueStaticAO(txp, -0.946, tzp, 0.68, 0.68);

      // 卓上の白磁小鉢2〜3個＋竹製箸立て筒（人の気配と夜市屋台の密度）
      var bowlCountOnTbl = 2 + (tb % 2);
      for (var tbi = 0; tbi < bowlCountOnTbl; tbi++) {
        var bAng = tbi * 2.1 + tb * 0.8;
        var guestBowl = createCeramicBowlGroup(mats, tbi === 0, 0.21, bowlInnerAoMat);
        guestBowl.position.set(txp + Math.cos(bAng) * 0.32, -0.205, tzp + Math.sin(bAng) * 0.32);
        scene.add(guestBowl);
      }
      var holderCup = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.042, 0.13, 14), mats.MAT_WOOD_BAMBOO);
      holderCup.position.set(txp + 0.04, -0.14, tzp - 0.05);
      holderCup.castShadow = true;
      scene.add(holderCup);
    }

    // 浮遊バグ完全解消：床 y=-0.95 に確実に接地する4本ハの字テーパー木脚＋中段丸貫リング＋面取り丸座面（全16脚）
    var stoolSeatPts = [
      new THREE.Vector2(0.00, 0.445),
      new THREE.Vector2(0.175, 0.445),
      new THREE.Vector2(0.192, 0.468),
      new THREE.Vector2(0.190, 0.498),
      new THREE.Vector2(0.168, 0.510),
      new THREE.Vector2(0.00, 0.510)
    ];
    var stoolSeatLathe = new THREE.LatheGeometry(stoolSeatPts, 24);

    var legFrameParts = [];
    for (var sl = 0; sl < 4; sl++) {
      var la = (sl / 4) * Math.PI * 2 + Math.PI * 0.25;
      // 座面裏 (r=0.11, y=0.455) -> 床接地 (r=0.185, y=0.00) のハの字テーパー木脚（上径0.028m -> 下径0.019m）
      var legLen = 0.462;
      var legCyl = new THREE.CylinderGeometry(0.028, 0.019, legLen, 10);
      var splayTilt = 0.165;
      legCyl.rotateZ(-splayTilt);
      legCyl.rotateY(-la);
      legCyl.translate(Math.cos(la) * 0.148, 0.228, Math.sin(la) * 0.148);
      legFrameParts.push(legCyl);
    }
    var stretcherRing = new THREE.TorusGeometry(0.145, 0.014, 8, 22);
    stretcherRing.rotateX(Math.PI * 0.5);
    stretcherRing.translate(0, 0.175, 0);
    legFrameParts.push(stretcherRing);
    var stoolWoodFrameGeo = mergeBufferGeometriesSimple(legFrameParts);

    var totalStools = bgTableCoords.length * 4; // 16脚
    var stoolSeatsInst = new THREE.InstancedMesh(stoolSeatLathe, mats.MAT_FABRIC_APRON.clone(), totalStools);
    var stoolLegsInst = new THREE.InstancedMesh(stoolWoodFrameGeo, mats.MAT_WOOD_BAMBOO.clone(), totalStools);
    stoolSeatsInst.castShadow = true;
    stoolSeatsInst.receiveShadow = true;
    stoolLegsInst.castShadow = true;
    stoolLegsInst.receiveShadow = true;

    var stIdx = 0;
    for (var tb2 = 0; tb2 < bgTableCoords.length; tb2++) {
      for (var sc = 0; sc < 4; sc++) {
        // 角度や引き具合を少しずつばらけさせて自然な人の気配を出す
        var jitterAng = Math.sin(tb2 * 3.7 + sc * 2.3) * 0.16;
        var pullDist = 0.88 + Math.cos(tb2 * 5.1 + sc * 1.9) * 0.09;
        var angS = (sc / 4) * Math.PI * 2 + 0.38 + jitterAng;
        var sx = bgTableCoords[tb2][0] + Math.cos(angS) * pullDist;
        var sz = bgTableCoords[tb2][1] + Math.sin(angS) * pullDist;
        dummy.position.set(sx, -0.95, sz);
        dummy.rotation.set(0, -angS + jitterAng * 0.8, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        stoolSeatsInst.setMatrixAt(stIdx, dummy.matrix);
        stoolLegsInst.setMatrixAt(stIdx, dummy.matrix);
        stIdx++;
        queueStaticAO(sx, -0.946, sz, 0.25, 0.25);
      }
    }
    stoolSeatsInst.instanceMatrix.needsUpdate = true;
    stoolLegsInst.instanceMatrix.needsUpdate = true;
    scene.add(stoolSeatsInst, stoolLegsInst);

    // 遠景（z = -9.5 〜 -13.5）：夜市の向かい側屋台の傾斜庇シルエット3棟と街路柱（無地の虚空を完全排除）
    var farStallSpecs = [
      { x: -4.2, z: -10.8, w: 3.4 },
      { x: 0.2, z: -11.8, w: 3.8 },
      { x: 4.8, z: -11.2, w: 3.5 }
    ];
    for (var fs = 0; fs < farStallSpecs.length; fs++) {
      var fsp = farStallSpecs[fs];
      var fGroup = new THREE.Group();
      fGroup.position.set(fsp.x, -0.95, fsp.z);

      var fCounter = new THREE.Mesh(
        createBeveledSlabGeometry(fsp.w, 0.92, 1.1, 0.04, 0.02, 1.8, 1.0),
        darkFrameWoodMat
      );
      fCounter.position.y = 0.46;

      var fPostGeo = createBeveledSlabGeometry(0.14, 2.9, 0.14, 0.02, 0.01, 0.5, 1.5);
      var fPostL = new THREE.Mesh(fPostGeo, darkFrameWoodMat);
      fPostL.position.set(-fsp.w * 0.45, 1.45, 0.35);
      var fPostR = new THREE.Mesh(fPostGeo, darkFrameWoodMat);
      fPostR.position.set(fsp.w * 0.45, 1.45, 0.35);

      var fAwning = new THREE.Mesh(
        createBeveledSlabGeometry(fsp.w + 0.5, 0.09, 1.65, 0.03, 0.015, 1.8, 1.2),
        mats.MAT_FABRIC_NOREN
      );
      fAwning.position.set(0, 2.82, 0.20);
      fAwning.rotation.x = 0.26;

      fGroup.add(fCounter, fPostL, fPostR, fAwning);
      scene.add(fGroup);
    }

    // ========================================================================
    // 3-C. 厨房中景：専用コンロ台＋槌目銅製寸胴鍋（構図修正 x=0.96, z=-1.42）＋竹蒸籠2段重ね＋薬味小壺
    // ========================================================================
    // 1) 一段低い石天板＋鋳鉄五徳付き厨房コンロ台（中心 (0.52, -0.49, -1.45), 幅 1.95 × 高さ 0.92 × 奥行 0.98）
    var stoveCabinet = new THREE.Mesh(
      createBeveledSlabGeometry(1.95, 0.84, 0.96, 0.04, 0.02, 1.95, 0.96),
      mats.MAT_WALL_BRICK
    );
    stoveCabinet.position.set(0.52, -0.53, -1.45);
    stoveCabinet.castShadow = true;
    stoveCabinet.receiveShadow = true;

    var stoveStoneTop = new THREE.Mesh(
      createBeveledSlabGeometry(2.02, 0.08, 1.02, 0.035, 0.016, 1.4, 1.0),
      mats.MAT_FLOOR_TERRAZZO
    );
    stoveStoneTop.position.set(0.52, -0.07, -1.45);
    stoveStoneTop.castShadow = true;
    stoveStoneTop.receiveShadow = true;
    scene.add(stoveCabinet, stoveStoneTop);
    queueStaticAO(0.52, -0.946, -1.45, 1.08, 0.58);

    // 鋳鉄五徳リング（銅鍋下）
    var trivetRingGeo = new THREE.TorusGeometry(0.36, 0.022, 10, 28);
    trivetRingGeo.rotateX(Math.PI * 0.5);
    var trivetRing = new THREE.Mesh(trivetRingGeo, mats.MAT_PROTAGONIST_HAIR);
    trivetRing.position.set(0.96, -0.01, -1.42);
    scene.add(trivetRing);

    // 2) 槌目銅製寸胴鍋（位置 (0.96, -0.02, -1.42)：4:3/iPad/16:9 すべてで右端切れせず両取っ手まで構図内に収まる）
    var cauldronPts = [
      new THREE.Vector2(0.00, 0.00),
      new THREE.Vector2(0.35, 0.00),
      new THREE.Vector2(0.41, 0.16),
      new THREE.Vector2(0.40, 0.43),
      new THREE.Vector2(0.44, 0.475),
      new THREE.Vector2(0.43, 0.485),
      new THREE.Vector2(0.38, 0.475)
    ];
    var cauldronGroup = new THREE.Group();
    cauldronGroup.position.set(0.96, -0.02, -1.42);

    var cauldronMesh = new THREE.Mesh(new THREE.LatheGeometry(cauldronPts, 44), mats.MAT_METAL_COPPER);
    cauldronMesh.castShadow = true;
    cauldronMesh.receiveShadow = true;
    cauldronGroup.add(cauldronMesh);

    // 左右の真鍮リベット留め丸環取っ手（最大X範囲 0.96 ± 0.49 => x = 0.47 〜 1.45）
    var bracketGeo = createBeveledSlabGeometry(0.036, 0.09, 0.11, 0.01, 0.006, 0.3, 0.3);
    var ringHandleGeo = new THREE.TorusGeometry(0.062, 0.013, 10, 22);
    for (var hs = -1; hs <= 1; hs += 2) {
      var brk = new THREE.Mesh(bracketGeo, mats.MAT_METAL_BRASS);
      brk.position.set(hs * 0.41, 0.34, 0);
      brk.castShadow = true;
      var hRing = new THREE.Mesh(ringHandleGeo, mats.MAT_METAL_BRASS);
      hRing.position.set(hs * 0.445, 0.305, 0);
      hRing.rotation.y = Math.PI * 0.5;
      hRing.rotation.x = hs * 0.35;
      hRing.castShadow = true;
      cauldronGroup.add(brk, hRing);
    }

    // 銅鍋内のメニスカス＆薬味入り麻辣湯スープ面
    var cauldronSoupGroup = createMeniscusSoupAssembly(0.39, mats, null);
    cauldronSoupGroup.position.y = 0.42;
    cauldronGroup.add(cauldronSoupGroup);

    // 鍋縁に掛かるステンレス大お玉（半球皿＋湾曲フック柄）
    var ladleGroup = new THREE.Group();
    var ladleCupGeo = new THREE.SphereGeometry(0.075, 20, 14, 0, Math.PI * 2, Math.PI * 0.48, Math.PI * 0.52);
    var ladleCup = new THREE.Mesh(ladleCupGeo, mats.MAT_METAL_STAINLESS);
    ladleCup.position.set(-0.12, 0.41, 0.08);
    var ladleShaftCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.17, 0.42, 0.11),
      new THREE.Vector3(-0.30, 0.52, 0.22),
      new THREE.Vector3(-0.40, 0.62, 0.30),
      new THREE.Vector3(-0.44, 0.59, 0.33)
    ]);
    var ladleShaft = new THREE.Mesh(new THREE.TubeGeometry(ladleShaftCurve, 18, 0.011, 8, false), mats.MAT_METAL_STAINLESS);
    ladleShaft.castShadow = true;
    ladleGroup.add(ladleCup, ladleShaft);
    cauldronGroup.add(ladleGroup);

    scene.add(cauldronGroup);
    queueStaticAO(0.96, -0.025, -1.42, 0.48, 0.48);

    // 3) 鍋の左隣（x = -0.05, z = -1.48）：竹編み蒸籠（せいろ）2段重ね（半径0.24m＋ドーム蓋）＋薬味小壺2個
    var seiroGroup = new THREE.Group();
    seiroGroup.position.set(-0.05, -0.03, -1.48);
    for (var sr = 0; sr < 2; sr++) {
      var tierY = sr * 0.115;
      var bodyCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.238, 0.238, 0.105, 28), mats.MAT_WOOD_BAMBOO);
      bodyCyl.position.y = tierY + 0.055;
      bodyCyl.castShadow = true;
      bodyCyl.receiveShadow = true;
      var rimBand = new THREE.Mesh(new THREE.TorusGeometry(0.240, 0.011, 8, 28).rotateX(Math.PI * 0.5), darkFrameWoodMat);
      rimBand.position.y = tierY + 0.105;
      seiroGroup.add(bodyCyl, rimBand);
    }
    var lidPts = [
      new THREE.Vector2(0.00, 0.285),
      new THREE.Vector2(0.14, 0.275),
      new THREE.Vector2(0.242, 0.235),
      new THREE.Vector2(0.242, 0.215),
      new THREE.Vector2(0.00, 0.215)
    ];
    var seiroLid = new THREE.Mesh(new THREE.LatheGeometry(lidPts, 28), mats.MAT_WOOD_BAMBOO);
    seiroLid.castShadow = true;
    seiroLid.receiveShadow = true;
    var lidHandle = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.009, 8, 16), mats.MAT_WOOD_BAMBOO);
    lidHandle.position.y = 0.292;
    seiroGroup.add(seiroLid, lidHandle);
    scene.add(seiroGroup);
    queueStaticAO(-0.05, -0.026, -1.48, 0.28, 0.28);

    // コンロ台手前左端の薬味小壺2個
    for (var spj = 0; spj < 2; spj++) {
      var spicePot = new THREE.Mesh(jarGeo, spj === 0 ? mats.MAT_CERAMIC_IVORY : mats.MAT_CERAMIC_MAIN_BOWL);
      spicePot.scale.setScalar(0.68);
      spicePot.position.set(-0.34 + spj * 0.16, -0.03, -1.16);
      spicePot.castShadow = true;
      spicePot.receiveShadow = true;
      scene.add(spicePot);
    }

    // ========================================================================
    // 4. カウンター上の各ステーション構築
    //    左端：空ボウル置き場（リセット）
    //    第1段階：野菜・きのこ冷蔵ケース（凹型バット5個＋クリア防風ガラスフード＋具材7〜9個山盛り）
    //    第2段階：麺・肉・団子冷蔵ケース（凹型バット6個＋クリア防風ガラスフード＋具材7〜9個山盛り）
    //    第3段階：レジ台の段付き蛇腹支柱秤・コイントレイ・ベルマウス型真鍮ホッパー＆湾曲コイン樋
    // ========================================================================
    var resetStackGroup = new THREE.Group();
    resetStackGroup.position.set(-3.55, counterTopY, 0.55);
    var resetMatMesh = new THREE.Mesh(
      createBeveledSlabGeometry(0.95, 0.025, 0.95, 0.08, 0.01, 0.95, 0.95),
      mats.MAT_FABRIC_MAT
    );
    resetMatMesh.receiveShadow = true;
    resetStackGroup.add(resetMatMesh);

    var spareBowls = [];
    for (var sb = 0; sb < 4; sb++) {
      var bClone = createCeramicBowlGroup(mats, false, 0.56, bowlInnerAoMat);
      bClone.position.y = 0.02 + sb * 0.115;
      resetStackGroup.add(bClone);
      spareBowls.push(bClone);
    }
    scene.add(resetStackGroup);
    queueStaticAO(-3.55, counterTopY + 0.004, 0.55, 0.56, 0.56);

    var interactivePans = [];
    var stageTransferTargets = [];

    function populatePanIngredients(panGroup, id, panW, stageNumber) {
      // 具材ごとに最も見栄え・判別性の高い山盛りドーム配置（7〜9個、3バリアント＋3軸回転＋スケール 0.98〜1.18）
      var count = (id === 'renkon' || id === 'sliced_meat' || id === 'shrimp') ? 9 : (id === 'meatball' || id === 'kinoko') ? 8 : 7;

      for (var k = 0; k < count; k++) {
        var variantIdx = (k * 2 + id.length) % 3;
        var ing = buildIngredientMesh(id, variantIdx);
        var isUpper = k >= Math.ceil(count * 0.56);
        var ringCount = isUpper ? (count - Math.ceil(count * 0.56)) : Math.ceil(count * 0.56);
        var idxInLayer = isUpper ? (k - Math.ceil(count * 0.56)) : k;

        var seed1 = Math.sin((k + 1) * 19.37 + id.charCodeAt(0)) * 15731.7;
        var j1 = seed1 - Math.floor(seed1) - 0.5;
        var seed2 = Math.cos((k + 2) * 31.13 + id.charCodeAt(1)) * 24593.3;
        var j2 = seed2 - Math.floor(seed2) - 0.5;

        var sx = 0, sy = 0, sz = 0;
        var rx = 0, ry = 0, rz = 0;
        var sc = 1.02 + (j1 + 0.5) * 0.16; // 1.02 〜 1.18

        if (id === 'renkon') {
          // 水平に寝かせず 25°〜40° 斜めに立て掛けて瓦状に重ね、正面カメラから穴がくっきり見える配置
          var rCol = k % 3;
          var rRow = Math.floor(k / 3);
          sx = (rCol - 1) * (panW * 0.25) + j1 * 0.03;
          sz = (rRow - 1) * 0.088 + j2 * 0.02;
          sy = 0.042 + rRow * 0.024 + (rCol === 1 ? 0.015 : 0);
          rx = 0.52 + j1 * 0.18; // 約30°〜35°手前へ起こす
          ry = j2 * 0.45;
          rz = (rCol - 1) * 0.18 + k * 0.35;
          sc = 0.98 + (k % 3) * 0.06;
        } else if (id === 'tofu') {
          var angT = (idxInLayer / Math.max(1, ringCount)) * Math.PI * 2 + (isUpper ? 0.65 : 0.15);
          var radT = isUpper ? 0.055 : 0.095;
          sx = Math.cos(angT) * radT * (panW / 0.62) + j1 * 0.025;
          sz = Math.sin(angT) * 0.082 + j2 * 0.02;
          sy = (isUpper ? 0.105 : 0.028) + Math.abs(j1) * 0.018;
          rx = j1 * 0.28 + (isUpper ? 0.18 : 0.05);
          ry = angT * 0.7 + j2 * 0.8;
          rz = j2 * 0.25;
          sc = 0.98 + (k % 3) * 0.05;
        } else if (id === 'qingcai' || id === 'hakusai') {
          // 葉先と白い茎の対比が美しく見える放射ドーム盛り
          var angV = (idxInLayer / Math.max(1, ringCount)) * Math.PI * 2 + (isUpper ? 0.5 : 0.2);
          var radV = isUpper ? 0.05 : 0.09;
          sx = Math.cos(angV) * radV * (panW / 0.62) + j1 * 0.02;
          sz = Math.sin(angV) * 0.075 + j2 * 0.02;
          sy = (isUpper ? 0.088 : 0.032) + (idxInLayer % 2) * 0.016;
          rx = 0.22 + j1 * 0.20;
          ry = angV + 0.6 + j2 * 0.4;
          rz = -0.18 + j2 * 0.22;
          sc = 1.04 + (k % 3) * 0.06;
        } else if (id === 'kinoko') {
          // 立体十字飾り切りの傘が正面カメラへ向く山盛りドーム
          var angM = (idxInLayer / Math.max(1, ringCount)) * Math.PI * 2 + (isUpper ? 0.8 : 0.1);
          var radM = isUpper ? 0.052 : 0.102;
          sx = Math.cos(angM) * radM * (panW / 0.62) + j1 * 0.02;
          sz = Math.sin(angM) * 0.082 + j2 * 0.02;
          sy = (isUpper ? 0.092 : 0.026) + (k === count - 1 ? 0.028 : 0);
          rx = 0.24 + Math.sin(angM) * 0.22;
          ry = k * 1.15;
          rz = -Math.cos(angM) * 0.22;
          sc = 0.98 + (k % 3) * 0.06;
        } else {
          // 春雨・中華麺・カール霜降り肉・肉団子・むきエビ・蛇腹湯葉の豊かな2段ドーム盛り
          var angG = (idxInLayer / Math.max(1, ringCount)) * Math.PI * 2 + (isUpper ? 0.72 : 0.25);
          var radG = isUpper ? (ringCount <= 1 ? 0.0 : 0.055) : 0.098;
          sx = Math.cos(angG) * radG * (panW / 0.62) + j1 * 0.024;
          sz = Math.sin(angG) * (isUpper ? 0.055 : 0.086) + j2 * 0.022;
          sy = (isUpper ? 0.096 : 0.032) + (idxInLayer % 2) * 0.016;
          rx = 0.18 + j1 * 0.32;
          ry = angG + k * 0.85;
          rz = j2 * 0.28;
          sc = (id === 'harusame' || id === 'chukamen') ? (0.98 + (k % 3) * 0.05) : (1.02 + (k % 3) * 0.06);
        }

        ing.position.set(sx, sy, sz);
        ing.rotation.set(rx, ry, rz);
        ing.scale.setScalar(sc);
        ing.traverse(function (ch) {
          if (ch.isMesh) {
            ch.userData = { hitKind: 'INGREDIENT_PAN', ingredientId: id, stage: stageNumber };
          }
        });
        panGroup.add(ing);
      }
    }

    function buildChilledCase(centerX, width, stageNumber, itemIds) {
      var caseGroup = new THREE.Group();
      caseGroup.position.set(centerX, counterTopY, -0.32);

      // ステンレス傾斜ケース外枠（凹みベッド構造）
      var frameBase = new THREE.Mesh(
        createBeveledSlabGeometry(width, 0.22, 1.04, 0.05, 0.022, 1.2, 1.0),
        mats.MAT_METAL_STAINLESS
      );
      frameBase.position.y = 0.11;
      frameBase.rotation.x = 0.14;
      frameBase.castShadow = true;
      frameBase.receiveShadow = true;
      caseGroup.add(frameBase);

      // 敷き氷水面ベース（receiveShadow = true 必須修正）
      var iceBed = new THREE.Mesh(
        createBeveledSlabGeometry(width - 0.12, 0.055, 0.90, 0.04, 0.015, 0.9, 0.9),
        mats.MAT_LIQUID_CHILLED_ICE
      );
      iceBed.position.set(0, 0.225, 0);
      iceBed.rotation.x = 0.14;
      iceBed.receiveShadow = true;
      caseGroup.add(iceBed);

      // 屋台冷蔵ケースのクリア防風ガラスフード（背面 z=-0.46 から高さ 0.52m 立ち上がり手前へ 0.24m 庇状に張り出す・レイキャスト対象外）
      var hoodGroup = new THREE.Group();
      var postCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.20, -0.46),
        new THREE.Vector3(0, 0.56, -0.45),
        new THREE.Vector3(0, 0.72, -0.22)
      ]);
      var postTubeGeo = new THREE.TubeGeometry(postCurve, 16, 0.013, 10, false);
      for (var hp = 0; hp < 4; hp++) {
        var px = -width * 0.46 + (hp / 3) * (width * 0.92);
        var postMesh = new THREE.Mesh(postTubeGeo, mats.MAT_METAL_STAINLESS);
        postMesh.position.x = px;
        postMesh.castShadow = true;
        hoodGroup.add(postMesh);
      }

      var topCrossBarGeo = new THREE.CylinderGeometry(0.012, 0.012, width * 0.94, 12);
      topCrossBarGeo.rotateZ(Math.PI * 0.5);
      var rearCrossBar = new THREE.Mesh(topCrossBarGeo, mats.MAT_METAL_STAINLESS);
      rearCrossBar.position.set(0, 0.56, -0.45);
      var frontLipBar = new THREE.Mesh(topCrossBarGeo, mats.MAT_METAL_STAINLESS);
      frontLipBar.position.set(0, 0.72, -0.22);
      hoodGroup.add(rearCrossBar, frontLipBar);

      // 背面立ち上がりガラス＆上部庇ガラス
      var backGlass = new THREE.Mesh(new THREE.PlaneGeometry(width * 0.93, 0.36), mats.MAT_GLASS_SNEEZEGUARD);
      backGlass.position.set(0, 0.38, -0.455);
      var canopyGlass = new THREE.Mesh(new THREE.PlaneGeometry(width * 0.93, 0.28), mats.MAT_GLASS_SNEEZEGUARD);
      canopyGlass.position.set(0, 0.64, -0.335);
      canopyGlass.rotation.x = -0.96;
      hoodGroup.add(backGlass, canopyGlass);
      caseGroup.add(hoodGroup); // interactivePans に含めないためレイキャストを一切遮蔽しない

      // 凹型ガストロノームバット配置（外寸 panW-0.03 × 奥行 0.38m, フランジ幅 0.022m, 角R 0.035m, 深さ 0.075m）
      var cols = 3;
      var panW = (width - 0.24) / cols;
      var panD = 0.38;
      var recessedPanGeo = createRecessedHotelPanGeometry(panW - 0.03, panD, 0.075, 0.022, 0.035);

      for (var i = 0; i < itemIds.length; i++) {
        var id = itemIds[i];
        var row = Math.floor(i / cols);
        var col = i % cols;
        var rowCols = row === 1 && itemIds.length === 5 ? 2 : cols;
        var localX = (col - (rowCols - 1) * 0.5) * panW;
        var localZ = (row - 0.5) * (panD + 0.055);
        var localY = 0.275 - localZ * Math.tan(0.14);

        var panGroup = new THREE.Group();
        panGroup.position.set(localX, localY, localZ);
        panGroup.rotation.x = 0.14;

        var panMesh = new THREE.Mesh(recessedPanGeo, recessedPanMat);
        panMesh.castShadow = true;
        panMesh.receiveShadow = true;
        panMesh.userData = { hitKind: 'INGREDIENT_PAN', ingredientId: id, stage: stageNumber };
        panGroup.add(panMesh);

        populatePanIngredients(panGroup, id, panW, stageNumber);

        caseGroup.add(panGroup);
        interactivePans.push({ id: id, stage: stageNumber, group: panGroup, baseY: localY });
      }

      // 手前のボウル置きランチョン麻マット
      var stationMat = new THREE.Mesh(
        createBeveledSlabGeometry(1.18, 0.022, 0.84, 0.07, 0.01, 1.18, 0.84),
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

    buildChilledCase(-2.15, 2.15, 1, ['qingcai', 'hakusai', 'kinoko', 'renkon', 'tofu']);
    buildChilledCase(0.15, 2.25, 2, ['harusame', 'chukamen', 'sliced_meat', 'meatball', 'shrimp', 'yuba']);

    // 冷蔵ケース上のクラッシュアイス結晶 InstancedMesh（280粒、影受け対応）
    var iceCrystalGeo = new THREE.DodecahedronGeometry(0.030, 0);
    var iceInstanced = new THREE.InstancedMesh(iceCrystalGeo, mats.MAT_LIQUID_CHILLED_ICE.clone(), 280);
    iceInstanced.receiveShadow = true;
    for (var ic = 0; ic < 280; ic++) {
      var isCase2 = ic >= 140;
      var cx = (isCase2 ? 0.15 : -2.15) + (((ic * 73) % 100) / 100 - 0.5) * 1.94;
      var cz = -0.32 + (((ic * 41) % 100) / 100 - 0.5) * 0.84;
      var cy = counterTopY + 0.255 - (cz + 0.32) * Math.tan(0.14);
      dummy.position.set(cx, cy, cz);
      dummy.rotation.set(ic * 0.7, ic * 1.1, ic * 0.5);
      dummy.scale.set(0.8 + (ic % 5) * 0.14, 0.55 + (ic % 3) * 0.15, 0.8 + (ic % 4) * 0.12);
      dummy.updateMatrix();
      iceInstanced.setMatrixAt(ic, dummy.matrix);
    }
    iceInstanced.instanceMatrix.needsUpdate = true;
    scene.add(iceInstanced);

    // ========================================================================
    // 第3段階：レジ台の段付き真鍮フランジ＋蛇腹リング支柱秤＆ベルマウス型ホッパー＆湾曲コイン樋（文字・記号ゼロ）
    // ========================================================================
    var checkoutGroup = new THREE.Group();
    checkoutGroup.position.set(2.85, counterTopY, 0.45);
    scene.add(checkoutGroup);

    // 秤の木製台座＋上下モールディング枠
    var scaleBasePlinth = new THREE.Mesh(
      createBeveledSlabGeometry(1.12, 0.055, 1.02, 0.09, 0.018, 1.2, 1.0),
      darkFrameWoodMat
    );
    scaleBasePlinth.position.set(-0.47, 0.028, 0.11);
    scaleBasePlinth.castShadow = true;
    scaleBasePlinth.receiveShadow = true;
    scaleBasePlinth.userData = { hitKind: 'STATION_TARGET', targetStage: 3 };
    checkoutGroup.add(scaleBasePlinth);
    stageTransferTargets.push(scaleBasePlinth);

    var scaleBaseMesh = new THREE.Mesh(
      createBeveledSlabGeometry(1.02, 0.16, 0.92, 0.08, 0.026, 1.1, 1.0),
      mats.MAT_WOOD_WALNUT
    );
    scaleBaseMesh.position.set(-0.47, 0.12, 0.11);
    scaleBaseMesh.castShadow = true;
    scaleBaseMesh.receiveShadow = true;
    scaleBaseMesh.userData = { hitKind: 'STATION_TARGET', targetStage: 3 };
    checkoutGroup.add(scaleBaseMesh);
    stageTransferTargets.push(scaleBaseMesh);
    queueStaticAO(2.38, counterTopY + 0.004, 0.56, 0.66, 0.62);

    // 段付き真鍮フランジ台輪＋蛇腹リング支柱（LatheGeometry 32分割）
    var flangePts = [
      new THREE.Vector2(0.00, 0.195),
      new THREE.Vector2(0.24, 0.195),
      new THREE.Vector2(0.23, 0.218),
      new THREE.Vector2(0.17, 0.228),
      new THREE.Vector2(0.16, 0.245),
      new THREE.Vector2(0.00, 0.245)
    ];
    var scaleFlangeMesh = new THREE.Mesh(new THREE.LatheGeometry(flangePts, 32), mats.MAT_METAL_BRASS);
    scaleFlangeMesh.position.set(-0.47, 0, 0.11);
    scaleFlangeMesh.castShadow = true;
    scaleFlangeMesh.receiveShadow = true;
    scaleFlangeMesh.userData = { hitKind: 'STATION_TARGET', targetStage: 3 };
    checkoutGroup.add(scaleFlangeMesh);
    stageTransferTargets.push(scaleFlangeMesh);

    var bellowsPts = [new THREE.Vector2(0.00, 0.00)];
    for (var bw = 0; bw <= 16; bw++) {
      var bt2 = bw / 16;
      var br = 0.105 + 0.024 * Math.sin(bt2 * Math.PI * 6);
      bellowsPts.push(new THREE.Vector2(br, bt2 * 0.16));
    }
    bellowsPts.push(new THREE.Vector2(0.00, 0.16));
    var scaleShaftMesh = new THREE.Mesh(new THREE.LatheGeometry(bellowsPts, 32), mats.MAT_METAL_STAINLESS);
    scaleShaftMesh.position.set(-0.47, 0.22, 0.11);
    scaleShaftMesh.castShadow = true;
    checkoutGroup.add(scaleShaftMesh);

    var scalePanPts = [
      new THREE.Vector2(0.00, 0.00),
      new THREE.Vector2(0.46, 0.00),
      new THREE.Vector2(0.54, 0.05),
      new THREE.Vector2(0.52, 0.072),
      new THREE.Vector2(0.44, 0.026),
      new THREE.Vector2(0.00, 0.026)
    ];
    var scalePanMesh = new THREE.Mesh(new THREE.LatheGeometry(scalePanPts, 40), mats.MAT_METAL_BRASS);
    scalePanMesh.position.set(-0.47, 0.36, 0.11);
    scalePanMesh.castShadow = true;
    scalePanMesh.receiveShadow = true;
    scalePanMesh.userData = { hitKind: 'STATION_TARGET', targetStage: 3 };
    checkoutGroup.add(scalePanMesh);
    stageTransferTargets.push(scalePanMesh);

    // 会計コイン真鍮トレイ（主トレイ＋超山盛り時の拡張トレイ）
    var trayPts = [
      new THREE.Vector2(0.00, 0.00),
      new THREE.Vector2(0.48, 0.00),
      new THREE.Vector2(0.54, 0.045),
      new THREE.Vector2(0.51, 0.056),
      new THREE.Vector2(0.45, 0.020),
      new THREE.Vector2(0.00, 0.020)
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

    // クラシカル木製レジ筐体（上下モールディング枠＋真鍮コーナー飾り）＋ベルマウス型真鍮ホッパー（36分割）＋湾曲コイン樋（24×16分割）
    var regMoldingBot = new THREE.Mesh(
      createBeveledSlabGeometry(0.76, 0.07, 0.66, 0.07, 0.020, 0.9, 0.9),
      darkFrameWoodMat
    );
    regMoldingBot.position.set(1.22, 0.035, -0.24);
    regMoldingBot.castShadow = true;
    regMoldingBot.receiveShadow = true;

    var registerBody = new THREE.Mesh(
      createBeveledSlabGeometry(0.66, 0.56, 0.56, 0.06, 0.028, 0.9, 0.9),
      mats.MAT_WOOD_WALNUT
    );
    registerBody.position.set(1.22, 0.34, -0.24);
    registerBody.castShadow = true;
    registerBody.receiveShadow = true;

    var regMoldingTop = new THREE.Mesh(
      createBeveledSlabGeometry(0.74, 0.065, 0.64, 0.06, 0.018, 0.9, 0.9),
      darkFrameWoodMat
    );
    regMoldingTop.position.set(1.22, 0.635, -0.24);
    regMoldingTop.castShadow = true;
    regMoldingTop.receiveShadow = true;

    var regBrassTrim = new THREE.Mesh(
      createBeveledSlabGeometry(0.69, 0.032, 0.59, 0.06, 0.010, 0.6, 0.6),
      mats.MAT_METAL_BRASS
    );
    regBrassTrim.position.set(1.22, 0.48, -0.24);

    // ベルマウス型真鍮ホッパー（LatheGeometry 36分割）
    var hopperPts = [
      new THREE.Vector2(0.00, 0.66),
      new THREE.Vector2(0.18, 0.66),
      new THREE.Vector2(0.14, 0.72),
      new THREE.Vector2(0.15, 0.80),
      new THREE.Vector2(0.24, 0.91),
      new THREE.Vector2(0.31, 0.98),
      new THREE.Vector2(0.30, 1.00),
      new THREE.Vector2(0.22, 0.91),
      new THREE.Vector2(0.11, 0.79),
      new THREE.Vector2(0.00, 0.76)
    ];
    var registerHopper = new THREE.Mesh(new THREE.LatheGeometry(hopperPts, 36), mats.MAT_METAL_BRASS);
    registerHopper.position.set(1.22, 0, -0.24);
    registerHopper.castShadow = true;
    registerHopper.receiveShadow = true;

    // 滑らかに湾曲する真鍮コイン樋（TubeGeometry 24×16分割＋先端フレアカラー）
    var chuteCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(1.16, 0.73, -0.20),
      new THREE.Vector3(1.04, 0.71, -0.14),
      new THREE.Vector3(0.95, 0.67, -0.09),
      new THREE.Vector3(0.89, 0.63, -0.05)
    ]);
    var coinChutePipe = new THREE.Mesh(new THREE.TubeGeometry(chuteCurve, 24, 0.056, 16, false), mats.MAT_METAL_BRASS);
    coinChutePipe.castShadow = true;
    var chuteNozzleRing = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.014, 10, 20), mats.MAT_METAL_BRASS);
    chuteNozzleRing.position.set(0.89, 0.63, -0.05);
    chuteNozzleRing.rotation.y = 0.52;
    chuteNozzleRing.castShadow = true;

    checkoutGroup.add(regMoldingBot, registerBody, regMoldingTop, regBrassTrim, registerHopper, coinChutePipe, chuteNozzleRing);
    queueStaticAO(4.07, counterTopY + 0.004, 0.21, 0.50, 0.46);

    // 会計の金貨コイン InstancedMesh（最大180枚）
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
    var coinVisualList = [];

    // ========================================================================
    // 5. 主役のお椀キャリア・高台密着AO・山盛り具材グループ・メニスカス麻辣スープ・箸レンゲ・主人公
    // ========================================================================
    var bowlCarrierGroup = new THREE.Group();
    bowlCarrierGroup.position.set(-2.15, counterTopY, 0.72);
    scene.add(bowlCarrierGroup);

    // お椀を載せる竹木盆（立ち上がり縁リム付きの立体造形）
    var trayBedMesh = new THREE.Mesh(
      createBeveledSlabGeometry(1.06, 0.036, 0.92, 0.12, 0.014, 1.06, 0.92),
      mats.MAT_WOOD_BAMBOO
    );
    trayBedMesh.position.y = 0.020;
    trayBedMesh.castShadow = true;
    trayBedMesh.receiveShadow = true;
    trayBedMesh.userData = { hitKind: 'ACTIVE_BOWL' };

    var trayHandleL = new THREE.Mesh(
      createBeveledSlabGeometry(0.055, 0.032, 0.52, 0.018, 0.010, 0.5, 0.5),
      mats.MAT_WOOD_BAMBOO
    );
    trayHandleL.position.set(-0.50, 0.044, 0);
    trayHandleL.castShadow = true;
    trayHandleL.userData = { hitKind: 'ACTIVE_BOWL' };

    var trayHandleR = new THREE.Mesh(
      createBeveledSlabGeometry(0.055, 0.032, 0.52, 0.018, 0.010, 0.5, 0.5),
      mats.MAT_WOOD_BAMBOO
    );
    trayHandleR.position.set(0.50, 0.044, 0);
    trayHandleR.castShadow = true;
    trayHandleR.userData = { hitKind: 'ACTIVE_BOWL' };

    var woodenTrayMesh = new THREE.Group();
    woodenTrayMesh.add(trayBedMesh, trayHandleL, trayHandleR);
    bowlCarrierGroup.add(woodenTrayMesh);

    // お椀高台⇔竹盆上面の密着接触影デカール（y = 0.047, 直径 0.80m, 中心不透明度 0.82）
    var footRingAoMat = mats.MAT_CONTACT_AO.clone();
    footRingAoMat.opacity = 0.96;
    footRingAoMat.name = 'MAT_BOWL_FOOT_AO';
    var bowlFootRingAO = new THREE.Mesh(
      new THREE.PlaneGeometry(0.80, 0.80).rotateX(-Math.PI * 0.5),
      footRingAoMat
    );
    bowlFootRingAO.position.y = 0.047;
    bowlCarrierGroup.add(bowlFootRingAO);

    // 竹盆⇔カウンター天板／計量皿の動的接触影
    var bowlAOGeo = new THREE.PlaneGeometry(1.38, 1.24);
    bowlAOGeo.rotateX(-Math.PI * 0.5);
    var bowlContactAO = new THREE.Mesh(bowlAOGeo, mats.MAT_CONTACT_AO);
    bowlContactAO.position.set(-2.15, counterTopY + 0.004, 0.72);
    scene.add(bowlContactAO);

    var bowlTiltPivot = new THREE.Group();
    bowlTiltPivot.position.y = 0.046;
    bowlCarrierGroup.add(bowlTiltPivot);

    var mainBowlMeshGroup = createCeramicBowlGroup(mats, true, 0.88, bowlInnerAoMat);
    mainBowlMeshGroup.traverse(function (ch) {
      if (ch.isMesh) ch.userData = { hitKind: 'ACTIVE_BOWL' };
    });
    bowlTiltPivot.add(mainBowlMeshGroup);

    // お椀内の具材の山グループ（下層ピース接触影ディスク付き）
    var bowlIngredientsGroup = new THREE.Group();
    bowlTiltPivot.add(bowlIngredientsGroup);
    var pieceInterAoGeo = new THREE.PlaneGeometry(0.32, 0.32).rotateX(-Math.PI * 0.5);
    var pieceInterAoMat = mats.MAT_CONTACT_AO.clone();
    pieceInterAoMat.opacity = 0.44;
    pieceInterAoMat.name = 'MAT_PIECE_STACK_AO';

    // 完成時に注がれるメニスカス＆薬味ディテール付き麻辣スープ水面
    var soupSurfaceMesh = createMeniscusSoupAssembly(0.60, mats, { hitKind: 'ACTIVE_BOWL' });
    soupSurfaceMesh.position.y = 0.42;
    soupSurfaceMesh.visible = false;
    bowlTiltPivot.add(soupSurfaceMesh);

    // 控えめ成立時（STATE_END_MODEST_RELIEF）のみ添えられる白磁レンゲと竹箸
    var utensilsGroup = new THREE.Group();
    utensilsGroup.visible = false;
    var chopstickGeo = new THREE.CylinderGeometry(0.011, 0.0065, 0.92, 12);
    chopstickGeo.rotateZ(Math.PI * 0.5);
    var chop1 = new THREE.Mesh(chopstickGeo, mats.MAT_WOOD_BAMBOO);
    var chop2 = new THREE.Mesh(chopstickGeo, mats.MAT_WOOD_BAMBOO);
    chop1.position.set(0.05, 0.51, 0.42);
    chop2.position.set(0.05, 0.51, 0.46);
    chop1.rotation.y = 0.04;
    chop2.rotation.y = -0.02;
    chop1.castShadow = true;
    chop2.castShadow = true;

    var spoonBowlGeo = new THREE.SphereGeometry(0.085, 20, 14, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5);
    spoonBowlGeo.scale(1.35, 0.55, 0.95);
    var spoonBowl = new THREE.Mesh(spoonBowlGeo, mats.MAT_CERAMIC_IVORY);
    spoonBowl.position.set(-0.22, 0.47, 0.24);
    spoonBowl.castShadow = true;
    var spoonHandleGeo = createBeveledSlabGeometry(0.28, 0.022, 0.042, 0.012, 0.006, 0.3, 0.3);
    var spoonHandle = new THREE.Mesh(spoonHandleGeo, mats.MAT_CERAMIC_IVORY);
    spoonHandle.position.set(-0.40, 0.55, 0.30);
    spoonHandle.rotation.z = -0.45;
    spoonHandle.rotation.y = -0.25;
    spoonHandle.castShadow = true;
    utensilsGroup.add(chop1, chop2, spoonBowl, spoonHandle);
    bowlTiltPivot.add(utensilsGroup);

    var activeFlyingGroup = new THREE.Group();
    scene.add(activeFlyingGroup);
    var spilledDebrisGroup = new THREE.Group();
    scene.add(spilledDebrisGroup);

    var dropShadowIndicator = new THREE.Mesh(
      new THREE.PlaneGeometry(0.44, 0.44).rotateX(-Math.PI * 0.5),
      mats.MAT_CONTACT_AO
    );
    dropShadowIndicator.visible = false;
    scene.add(dropShadowIndicator);

    // 主人公
    var protagonistRig = createProtagonistRig(mats);
    protagonistRig.group.position.set(4.12, -0.32, 1.48);
    protagonistRig.group.rotation.y = -0.52;
    scene.add(protagonistRig.group);
    queueStaticAO(4.12, -0.945, 1.48, 0.58, 0.58);

    // 静的接触影（AO）InstancedMesh（専用クローンマテリアルで非Instancedメッシュと分離）
    var staticAoInstMat = mats.MAT_CONTACT_AO.clone();
    staticAoInstMat.name = 'MAT_CONTACT_AO_INST';
    var aoPlaneGeo = new THREE.PlaneGeometry(2.0, 2.0);
    aoPlaneGeo.rotateX(-Math.PI * 0.5);
    var staticAOInstanced = new THREE.InstancedMesh(aoPlaneGeo, staticAoInstMat, staticAORecords.length);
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

    // 湯気パーティクル InstancedMesh（銅鍋座標 (0.96, 0.50, -1.42) に完全同期＋完成お椀18個＝36個）
    var STEAM_COUNT = 36;
    var steamGeo = new THREE.PlaneGeometry(0.42, 0.42);
    var steamInstanced = new THREE.InstancedMesh(steamGeo, mats.MAT_STEAM_PUFF, STEAM_COUNT);
    var steamParticles = [];
    for (var sp = 0; sp < STEAM_COUNT; sp++) {
      steamParticles.push({
        isBowlSteam: sp >= 18,
        phase: (sp % 18) / 18,
        offsetX: (((sp * 37) % 100) / 100 - 0.5) * 0.36,
        offsetZ: (((sp * 61) % 100) / 100 - 0.5) * 0.36,
        speed: 0.25 + (sp % 5) * 0.042
      });
    }
    scene.add(steamInstanced);

    // ========================================================================
    // 7. ゲーム状態管理・山盛りレイアウト計算・物理アニメーション状態（stateTable完全準拠）
    // ========================================================================
    var fsmCtx = ST.createInitialContext();
    var checkoutTimerRef = { ms: 0 };

    var bowlPos = new THREE.Vector3(
      ST.FSM_STATES.STAGE_1_VEG.bowlAnchorX,
      counterTopY,
      ST.FSM_STATES.STAGE_1_VEG.bowlAnchorZ
    );
    var bowlTargetPos = bowlPos.clone();

    var flyingItems = [];
    var debrisItems = [];
    var joyPulse = 0;
    var coinTowerQuakePulse = 0;
    var sipAnimPulse = 0;
    var soupPourAnim = 0;

    var camOrbitYaw = 0;
    var camOrbitPitch = 0;
    var camDollyOffset = 0;
    var smoothCamPos = new THREE.Vector3(-2.05, 2.55, 4.55);
    var smoothCamLook = new THREE.Vector3(-1.85, 0.92, 0.10);

    function computePieceLocalTransform(pieceIndex, totalPieces, dropOffsetX, dropOffsetZ, lookupSpec, itemId) {
      var itemSpec = ST.INGREDIENT_CATALOG[itemId];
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
      var extraTilt = itemId === 'renkon' ? 0.42 : 0.0;
      return {
        x: lx,
        y: ly,
        z: lz,
        rotX: (dropOffsetZ * 0.5) + Math.sin(pieceIndex * 1.7) * 0.18 + extraTilt,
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
        // お椀内の具材間アンビエント減衰（上層が重なるほど下層ピースの接触影ディスクを有効化）
        if (mesh.userData.interAoDisc) {
          mesh.userData.interAoDisc.visible = (children.length - 1 - i) >= 2;
        }
      }
    }

    function triggerOverloadExplosion() {
      SoundFX.playCollapseCrash();
      var worldPos = new THREE.Vector3();
      var worldQuat = new THREE.Quaternion();
      while (bowlIngredientsGroup.children.length > 0) {
        var ch = bowlIngredientsGroup.children[0];
        if (ch.userData.interAoDisc) ch.userData.interAoDisc.visible = false;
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

      // 具材同士の重なり陰影を明瞭にする接触AOディスクを下部に添付
      if (!visualMesh.userData.interAoDisc) {
        var aoDisc = new THREE.Mesh(pieceInterAoGeo, pieceInterAoMat);
        aoDisc.position.y = -0.028;
        aoDisc.visible = false;
        visualMesh.add(aoDisc);
        visualMesh.userData.interAoDisc = aoDisc;
      }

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
      bowlFootRingAO.visible = true;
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
    // 8. ポインタ操作（タップ＆ドラッグ完全維持・背景装飾や防風ガラスはレイキャスト除外）
    // ========================================================================
    var raycaster = new THREE.Raycaster();
    var pointerNDC = new THREE.Vector2();
    var dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.75);
    var planeIntersect = new THREE.Vector3();

    var dragState = {
      mode: 'NONE',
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
        if (c.isMesh && c !== bowlFootRingAO && c.userData && c.userData.hitKind === 'ACTIVE_BOWL') {
          targets.push(c);
        }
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

        if (uData.hitKind === 'RESET_STACK') {
          dragState.mode = 'TAP_RESET_CANDIDATE';
          return;
        }

        if (uData.hitKind === 'INGREDIENT_PAN') {
          var curPhase = ST.FSM_STATES[fsmCtx.currentState].phaseOrder;
          if (uData.stage === curPhase) {
            dragState.mode = 'DRAG_INGREDIENT';
            dragState.ingredientId = uData.ingredientId;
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
            var scaleJitter = 0.94 + ((fsmCtx.elements.bowlPile.totalCount * 7) % 5) * 0.035;
            dragMesh.scale.setScalar(scaleJitter);
            dragMesh.position.copy(topHit.point);
            dragMesh.position.y += 0.18;
            activeFlyingGroup.add(dragMesh);
            dragState.dragMesh = dragMesh;
            return;
          } else if (
            (fsmCtx.currentState === 'STAGE_1_VEG' && uData.stage === 2) ||
            (fsmCtx.currentState === 'STAGE_2_MEAT_NOODLE' && uData.stage === 1)
          ) {
            dragState.mode = 'TAP_STATION_CANDIDATE';
            dragState.targetStage = uData.stage;
            return;
          }
        }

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

        if (uData.hitKind === 'STATION_TARGET') {
          dragState.mode = 'TAP_STATION_CANDIDATE';
          dragState.targetStage = uData.targetStage;
          return;
        }

        if (uData.hitKind === 'COIN_TOWER') {
          dragState.mode = 'TAP_COIN_CANDIDATE';
          return;
        }
      }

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
          var offX = mesh.position.x - bowlPos.x;
          var offZ = mesh.position.z - bowlPos.z;
          activeFlyingGroup.remove(mesh);
          commitIngredientToState(ingId, offX, offZ, mesh);
        }
      } else if (dragState.mode === 'DRAG_BOWL') {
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
    // 9. 毎フレーム更新ループ（状態伝播・のれん＆提灯微風揺れ・湯気・カメラ追従）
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

      // 屋台のれん6枚の位相ずらし微風揺れ（X回転 ±0.035 rad）＆提灯の穏やかな揺れ
      for (var np = 0; np < norenPivots.length; np++) {
        var nRec = norenPivots[np];
        nRec.group.rotation.x = Math.sin(timeSec * 1.65 + nRec.phase) * 0.035;
        nRec.group.rotation.z = Math.cos(timeSec * 1.20 + nRec.phase * 1.3) * 0.010;
      }
      updateLanternInstances(timeSec);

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
      scaleShaftMesh.scale.y = Math.max(0.45, 1.0 - scaleCompression * 1.6);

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
      var isCollapsedState = fsmCtx.currentState === 'STATE_FAIL_OVERLOAD_COLLAPSE';
      bowlContactAO.visible = !isCollapsedState;
      bowlFootRingAO.visible = !isCollapsedState;

      if (isCollapsedState) {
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

      // 4) 散乱落下具材の物理シミュレーション
      for (var di = 0; di < debrisItems.length; di++) {
        var deb = debrisItems[di];
        if (deb.settled) continue;
        deb.vy -= 9.2 * dtSec;
        deb.mesh.position.x += deb.vx * dtSec;
        deb.mesh.position.y += deb.vy * dtSec;
        deb.mesh.position.z += deb.vz * dtSec;
        deb.mesh.rotation.x += deb.vrx * dtSec;
        deb.mesh.rotation.z += deb.vrz * dtSec;

        var overCounter = Math.abs(deb.mesh.position.x) < 4.35 && deb.mesh.position.z > -0.82 && deb.mesh.position.z < 1.25;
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

      // 5) 会計コインの山のアニメーション更新（湾曲真鍮コイン樋先端 (3.74, counterTopY+0.63, 0.40) から射出）
      extraCoinTray.visible = Boolean(fsmCtx.elements.coinStacker.extraTrayActive);
      coinInstanced.count = coinVisualList.length;
      var chuteWorldPos = new THREE.Vector3(3.74, counterTopY + 0.63, 0.40);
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

      // 6) 完成麻辣湯のメニスカススープ面・レンゲと箸・湯気更新
      var soupReady = fsmCtx.elements.soupStation.status === 'POURED';
      soupSurfaceMesh.visible = soupReady;
      if (soupReady) {
        soupPourAnim = Math.min(1, soupPourAnim + dtSec * 2.2);
        var sLvl = fsmCtx.elements.soupStation.soupLevel;
        soupSurfaceMesh.position.y = 0.24 + 0.21 * soupPourAnim * sLvl;
        var sScale = 0.78 + 0.22 * soupPourAnim * sLvl;
        soupSurfaceMesh.scale.set(sScale, 1, sScale);
        soupSurfaceMesh.rotation.y = timeSec * 0.16;
      }
      cauldronSoupGroup.rotation.y = timeSec * 0.10;

      utensilsGroup.visible = Boolean(fsmCtx.elements.soupStation.utensilsPlaced);
      if (utensilsGroup.visible) {
        utensilsGroup.position.y = -sipAnimPulse * 0.07;
        utensilsGroup.rotation.z = sipAnimPulse * 0.14;
      }

      // 湯気ビルボード更新（鍋側発生源座標を (0.96, 0.50, -1.42) に完全同期）
      for (var spi = 0; spi < STEAM_COUNT; spi++) {
        var spRec = steamParticles[spi];
        spRec.phase = (spRec.phase + dtSec * spRec.speed) % 1.0;
        var activeSteam = !spRec.isBowlSteam || soupReady;
        if (!activeSteam) {
          dummy.scale.set(0.0001, 0.0001, 0.0001);
          dummy.position.set(0, -10, 0);
        } else {
          var baseX = spRec.isBowlSteam ? bowlPos.x : 0.96;
          var baseY = spRec.isBowlSteam ? carrierBaseY + 0.56 + fsmCtx.elements.bowlPile.heightScale * 0.35 : 0.50;
          var baseZ = spRec.isBowlSteam ? bowlPos.z : -1.42;
          var life = spRec.phase;
          var drift = Math.sin(timeSec * 1.8 + spi) * 0.075 * life;
          dummy.position.set(baseX + spRec.offsetX + drift, baseY + life * 0.92, baseZ + spRec.offsetZ);
          dummy.quaternion.copy(camera.quaternion);
          var puffScale = (0.36 + life * 0.82) * Math.sin(life * Math.PI);
          dummy.scale.setScalar(Math.max(0.001, puffScale));
        }
        dummy.updateMatrix();
        steamInstanced.setMatrixAt(spi, dummy.matrix);
      }
      steamInstanced.instanceMatrix.needsUpdate = true;

      // 7) 非言語誘導ライト＆空ボウルスタックの呼吸アニメーション
      var pulse = 0.5 + 0.5 * Math.sin(timeSec * 4.2);
      if (fsmCtx.currentState === 'STAGE_1_VEG') {
        affordanceGlowLight.position.set(0.15, 1.25, 0.72);
        affordanceGlowLight.intensity = fsmCtx.elements.bowlPile.totalCount > 0 ? 0.55 + pulse * 0.45 : 0.25;
      } else if (fsmCtx.currentState === 'STAGE_2_MEAT_NOODLE') {
        affordanceGlowLight.position.set(2.38, 1.25, 0.56);
        affordanceGlowLight.intensity = fsmCtx.elements.bowlPile.totalCount > 0 ? 0.65 + pulse * 0.55 : 0.22;
      } else if (ST.FSM_STATES[fsmCtx.currentState].isTerminal) {
        affordanceGlowLight.position.set(-3.55, 1.15, 0.55);
        affordanceGlowLight.intensity = 0.75 + pulse * 0.65;
        spareBowls[3].position.y = 0.02 + 3 * 0.115 + pulse * 0.035;
      }

      // 8) 主人公リグ更新
      protagonistRig.update(timeSec, fsmCtx.elements.protagonist, joyPulse);

      // 9) 透視投影カメラ追従
      var preset = ST.FSM_STATES[fsmCtx.currentState].cameraPreset;
      var pileTallZoom = Math.min(0.85, fsmCtx.elements.bowlPile.heightScale * 0.22 + (coinVisualList.length > 50 ? 0.38 : 0));
      var baseOffsetX = preset.posX - preset.lookX;
      var baseOffsetY = preset.posY - preset.lookY + pileTallZoom * 0.35;
      var baseOffsetZ = preset.posZ - preset.lookZ + camDollyOffset + pileTallZoom * 0.55;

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
 * シーン内の主要物・背景・キャラクター・エフェクトを構成する全37マテリアルの完全一覧（既存33種＋新設4種）：
 *
 *  1. MAT_FLOOR_TERRAZZO      (地面・石材テラゾー床スラブ・巾木・石礎盤, 1024×1024) : map, bumpMap, roughnessMap
 *  2. MAT_WOOD_WALNUT         (無垢一枚板カウンター天板・笠木・調理棚・レジ筐体・丸卓, 1024×512) : map, bumpMap, roughnessMap
 *  3. MAT_WOOD_BAMBOO         (縦割り竹かまぼこルーバー・竹盆・竹箸・竹竿・蒸籠・丸椅子脚, 512×512) : map, bumpMap, roughnessMap
 *  4. MAT_WALL_BRICK          (手塗りコテむら漆喰腰壁・コンロ台壁面, 1024×1024) : map, bumpMap, roughnessMap
 *  5. MAT_FABRIC_APRON        (主人公の臙脂色織布エプロン・客席丸椅子座面・提灯房飾り, 512×512) : map, bumpMap, roughnessMap
 *  6. MAT_FABRIC_TUNIC        (主人公の紺色織布シャツ・カフス袖, 512×512) : map, bumpMap, roughnessMap
 *  7. MAT_FABRIC_MAT          (各段階のボウル置き麻織ランチョンマット, 512×512) : map, bumpMap, roughnessMap
 *  8. MAT_FABRIC_LANTERN      (軒先・夜市路地提灯の竹骨絹和紙シェード, 512×512) : map, bumpMap, roughnessMap, emissiveMap
 *  9. MAT_METAL_STAINLESS     (冷蔵ショーケース枠・凹型具材バット・蛇腹支柱・防風支柱・大お玉, 512×512) : map, bumpMap, roughnessMap
 * 10. MAT_METAL_BRASS         (段付きフランジ・真鍮計量皿・コイントレイ・ベルマウスホッパー・湾曲コイン樋・鍋丸環取っ手, 512×512) : map, bumpMap, roughnessMap
 * 11. MAT_METAL_GOLD_COIN     (会計で積み上がる面取り金貨コイン InstancedMesh, 512×512) : map, bumpMap, roughnessMap
 * 12. MAT_METAL_COPPER        (厨房の丸槌目ディンプル＆火炙り煤け銅製寸胴鍋, 512×512) : map, bumpMap, roughnessMap
 * 13. MAT_CERAMIC_MAIN_BOWL   (主役の深紅辰砂釉〜口縁鉄釉垂れ＆高台露胎お椀外面・薬味甕, 512×512, MeshPhysicalMaterial clearcoat) : map, bumpMap, roughnessMap
 * 14. MAT_CERAMIC_IVORY       (お椀見込み白磁内面・空ボウルスタック・白磁レンゲ・客席小鉢, 512×512, MeshPhysicalMaterial clearcoat) : map, bumpMap, roughnessMap
 * 15. MAT_LIQUID_SPICY_SOUP   (メニスカス付き牛骨白湯＆紅油ラー油スープ水面, 512×512, MeshPhysicalMaterial clearcoat) : map, bumpMap, roughnessMap
 * 16. MAT_LIQUID_CHILLED_ICE  (冷蔵ケース結晶ファセット敷き氷・クラッシュアイス InstancedMesh, 512×512, MeshPhysicalMaterial transmission/clearcoat) : map, bumpMap, roughnessMap
 * 17. MAT_ORGANIC_LEAF        (青梗菜の主脈付き翡翠濃緑葉・刻み青ネギ輪切り, 512×512) : map, bumpMap, roughnessMap
 * 18. MAT_ORGANIC_STALK       (青梗菜の瓢箪型スプーン白緑茎・きのこ軸と裏ひだ・白ごま粒, 512×512, MeshPhysicalMaterial clearcoat) : map, bumpMap, roughnessMap
 * 19. MAT_ORGANIC_CABBAGE     (白菜の3層フリル縮れ黄緑葉［根元白→葉先黄緑頂点カラー］, 512×512) : map, bumpMap, roughnessMap
 * 20. MAT_ORGANIC_MUSHROOM    (立体十字飾り切り彫り込み椎茸傘表面, 512×512) : map, bumpMap, roughnessMap
 * 21. MAT_ORGANIC_LOTUS_TOFU  (9節くびれ＆楕円穴あきレンコン輪切り専用表面, 512×512) : map, bumpMap, roughnessMap
 * 22. MAT_ORGANIC_NOODLE_GLASS(8の字折り畳み半透明春雨ストランド束, 512×512, MeshPhysicalMaterial clearcoat) : map, bumpMap, roughnessMap
 * 23. MAT_ORGANIC_NOODLE_GOLD (12〜15周期3Dちぢれ黄金中華麺玉, 512×512) : map, bumpMap, roughnessMap
 * 24. MAT_ORGANIC_MEAT        (C字カール霜降り薄切り肉スライス・エビ立体二股尾扇, 512×512, MeshPhysicalMaterial clearcoat) : map, bumpMap, roughnessMap
 * 25. MAT_ORGANIC_MEATBALL    (刻み青ネギ入り粗挽き手ごね肉団子, 512×512, MeshPhysicalMaterial clearcoat) : map, bumpMap, roughnessMap
 * 26. MAT_ORGANIC_SHRIMP      (6節腹節リング＆背わた溝付きC字むきエビ胴体, 512×512, MeshPhysicalMaterial clearcoat) : map, bumpMap, roughnessMap
 * 27. MAT_ORGANIC_YUBA        (3段アコーディオン蛇腹折り湯葉シート＆帯, 512×512) : map, bumpMap, roughnessMap
 * 28. MAT_PROTAGONIST_SKIN    (主人公の頭部・首・耳・鼻・ミトン手肌［暖色⇔青ざめ色調補間］, 512×512) : map, bumpMap, roughnessMap
 * 29. MAT_PROTAGONIST_HAIR    (主人公の髪・立体前髪房・眉・瞳・口・提灯黒塗り口金・鋳鉄五徳, 512×512) : map, bumpMap, roughnessMap
 * 30. MAT_PROTAGONIST_EYE_WHITE(主人公の白目・冷や汗水滴粒, 512×512, MeshPhysicalMaterial clearcoat) : map, bumpMap
 * 31. MAT_SKY_GRADIENT        (群青夜空〜夜市地平ほの明かりグラデーション天球ドーム, 512×512) : map
 * 32. MAT_CONTACT_AO          (全接地物・お椀高台・具材層間の接触影AOデカール, 512×512) : map (RGBA alpha)
 * 33. MAT_STEAM_PUFF          (熱々麻辣湯および槌目銅鍋の湯気雲 InstancedMesh, 512×512) : map (RGBA alpha)
 * 34. MAT_ORGANIC_TOFU        (布目・気泡孔・淡い焼き目付き木綿豆腐専用表面, 512×512) : map, bumpMap, roughnessMap
 * 35. MAT_FABRIC_NOREN        (屋台軒先の6連割れ藍染め麻織のれん・向かい屋台庇布, 512×512) : map, bumpMap, roughnessMap
 * 36. MAT_GLASS_SNEEZEGUARD   (冷蔵ショーケース上部のクリア防風ガラスフード, 512×512, MeshPhysicalMaterial clearcoat) : map, roughnessMap
 * 37. MAT_LINEAR_AO           (カウンター無垢天板オーバーハング直下の帯状接触影AOストリップ, 256×256) : map (RGBA alpha)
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
