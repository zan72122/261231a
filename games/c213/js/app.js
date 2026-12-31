/**
 * app.js
 * Three.js (r128) 真の3D夜市屋台実装：『マーラータンの ぐを とりすぎる』 (v3)
 * - 独立状態表モジュール MalatangStateTable (stateTable.js) 1バイト無改変・完全駆動
 * - 高解像度プロシージャルPBR＋Sobel接空間normalMap＆屋台IBL環境マップモジュール MalatangTextures (textures.js) 駆動
 * - 有機食材Wrap-Diffuse＋逆光リム透過シェーダ (applyOrganicSubsurfaceShader)・大ぶり具材造形・夜市外周路地3層空間・アスペクト適応構図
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
  // 2. 有機食材サブサーフェス透過シェーダ注入＆全41マテリアル一括生成
  //    接空間 normalMap 標準適用・流用ゼロ・Wrap-Diffuse＋逆光リム透過
  // ============================================================================
  function applyOrganicSubsurfaceShader(mat, sssColorHex, wrapAmount, rimPower, rimStrength) {
    var sssCol = new THREE.Color(sssColorHex);
    var rPow = rimPower || 2.35;
    var cacheKey =
      'malatang_sss_' +
      sssColorHex.toString(16) +
      '_' +
      wrapAmount.toFixed(2) +
      '_' +
      rPow.toFixed(2) +
      '_' +
      rimStrength.toFixed(2) +
      '_' +
      (mat.type || 'std');

    mat.customProgramCacheKey = function () {
      return cacheKey;
    };

    mat.onBeforeCompile = function (shader) {
      shader.uniforms.uSssColor = { value: sssCol };
      shader.uniforms.uSssWrap = { value: wrapAmount };
      shader.uniforms.uSssRimPower = { value: rPow };
      shader.uniforms.uSssRimStrength = { value: rimStrength };

      shader.fragmentShader =
        'uniform vec3 uSssColor;\n' +
        'uniform float uSssWrap;\n' +
        'uniform float uSssRimPower;\n' +
        'uniform float uSssRimStrength;\n' +
        shader.fragmentShader;

      var physPars = THREE.ShaderChunk && THREE.ShaderChunk.lights_physical_pars_fragment;
      if (physPars && physPars.indexOf('vec3 irradiance = dotNL * directLight.color;') !== -1) {
        var patchedPars = physPars.replace(
          'vec3 irradiance = dotNL * directLight.color;',
          'vec3 irradiance = dotNL * directLight.color;\n' +
            '\tfloat wrapNL = saturate( ( dot( geometry.normal, directLight.direction ) + uSssWrap ) / ( 1.0 + uSssWrap ) );\n' +
            '\tfloat sssBand = max( 0.0, wrapNL - dotNL );\n' +
            '\treflectedLight.directDiffuse += sssBand * directLight.color * ( uSssColor * 0.68 + material.diffuseColor * 0.42 );'
        );
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <lights_physical_pars_fragment>',
          patchedPars
        );
      }

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_fragment_end>',
        '#include <lights_fragment_end>\n' +
          '\t{\n' +
          '\t\tfloat ndv = saturate( abs( dot( geometry.normal, geometry.viewDir ) ) );\n' +
          '\t\tfloat rimFactor = pow( 1.0 - ndv, uSssRimPower );\n' +
          '\t\tvec3 lightEnergy = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + vec3( 0.16 );\n' +
          '\t\treflectedLight.indirectDiffuse += uSssColor * ( diffuseColor.rgb * 0.62 + vec3( 0.38 ) ) * rimFactor * uSssRimStrength * lightEnergy;\n' +
          '\t}'
      );
    };
    mat.needsUpdate = true;
    return mat;
  }

  function createAllMaterials(tex) {
    function stdMat(name, set, opts) {
      var o = opts || {};
      var ns = typeof o.nScale === 'number' ? o.nScale : 1.0;
      delete o.nScale;
      var cfg = Object.assign(
        {
          map: set ? set.map : null,
          normalMap: set && set.normalMap ? set.normalMap : null,
          normalScale: new THREE.Vector2(ns, ns),
          roughnessMap: set ? set.roughnessMap : null,
          roughness: 1.0,
          metalness: 0.0,
          envMapIntensity: 0.55
        },
        o
      );
      var m = new THREE.MeshStandardMaterial(cfg);
      m.name = name;
      return m;
    }

    function physMat(name, set, opts) {
      var o = opts || {};
      var ns = typeof o.nScale === 'number' ? o.nScale : 1.0;
      delete o.nScale;
      var cfg = Object.assign(
        {
          map: set ? set.map : null,
          normalMap: set && set.normalMap ? set.normalMap : null,
          normalScale: new THREE.Vector2(ns, ns),
          roughnessMap: set ? set.roughnessMap : null,
          roughness: 1.0,
          metalness: 0.0,
          envMapIntensity: 1.0
        },
        o
      );
      var m = new THREE.MeshPhysicalMaterial(cfg);
      m.name = name;
      return m;
    }

    var mats = {
      // --- 既存マテリアル群（接空間 normalMap ＋ 実物物理パラメータ較正） ---
      MAT_FLOOR_TERRAZZO: stdMat('MAT_FLOOR_TERRAZZO', tex.floorTerrazzo, {
        roughness: 1.0,
        metalness: 0.05,
        envMapIntensity: 0.65,
        nScale: 1.15
      }),
      MAT_WOOD_WALNUT: stdMat('MAT_WOOD_WALNUT', tex.woodWalnut, {
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.52,
        nScale: 0.95
      }),
      MAT_WOOD_BAMBOO: stdMat('MAT_WOOD_BAMBOO', tex.woodBamboo, {
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.38,
        nScale: 1.05
      }),
      MAT_WALL_BRICK: stdMat('MAT_WALL_BRICK', tex.wallBrick, {
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.24,
        nScale: 1.35
      }),
      MAT_FABRIC_APRON: stdMat('MAT_FABRIC_APRON', tex.fabricApron, {
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.25,
        nScale: 1.10
      }),
      MAT_FABRIC_TUNIC: stdMat('MAT_FABRIC_TUNIC', tex.fabricTunic, {
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.25,
        nScale: 1.05
      }),
      MAT_FABRIC_MAT: stdMat('MAT_FABRIC_MAT', tex.fabricMat, {
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.26,
        nScale: 1.15
      }),
      MAT_FABRIC_LANTERN: stdMat('MAT_FABRIC_LANTERN', tex.fabricLantern, {
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.28,
        nScale: 0.85,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: tex.fabricLantern.emissiveMap || tex.fabricLantern.map,
        emissiveIntensity: 0.96
      }),
      MAT_METAL_STAINLESS: stdMat('MAT_METAL_STAINLESS', tex.metalStainless, {
        roughness: 1.0,
        metalness: 0.90,
        envMapIntensity: 1.28,
        nScale: 0.72
      }),
      MAT_METAL_BRASS: stdMat('MAT_METAL_BRASS', tex.metalBrass, {
        roughness: 1.0,
        metalness: 0.92,
        envMapIntensity: 1.32,
        nScale: 0.88
      }),
      MAT_METAL_GOLD_COIN: stdMat('MAT_METAL_GOLD_COIN', tex.metalGoldCoin, {
        roughness: 1.0,
        metalness: 0.95,
        envMapIntensity: 1.38,
        nScale: 1.22
      }),
      MAT_METAL_COPPER: stdMat('MAT_METAL_COPPER', tex.metalCopper, {
        roughness: 1.0,
        metalness: 0.88,
        envMapIntensity: 1.32,
        nScale: 1.45
      }),
      MAT_CERAMIC_MAIN_BOWL: physMat('MAT_CERAMIC_MAIN_BOWL', tex.ceramicMainBowl, {
        roughness: 1.0,
        metalness: 0.02,
        clearcoat: 0.90,
        clearcoatRoughness: 0.09,
        envMapIntensity: 1.20,
        nScale: 0.70
      }),
      MAT_CERAMIC_IVORY: physMat('MAT_CERAMIC_IVORY', tex.ceramicIvory, {
        roughness: 1.0,
        metalness: 0.02,
        clearcoat: 0.88,
        clearcoatRoughness: 0.10,
        envMapIntensity: 1.18,
        nScale: 0.65
      }),
      MAT_LIQUID_SPICY_SOUP: physMat('MAT_LIQUID_SPICY_SOUP', tex.liquidSpicySoup, {
        roughness: 1.0,
        metalness: 0.04,
        clearcoat: 0.95,
        clearcoatRoughness: 0.05,
        envMapIntensity: 1.36,
        nScale: 0.90,
        transparent: true,
        opacity: 0.96
      }),
      MAT_LIQUID_CHILLED_ICE: physMat('MAT_LIQUID_CHILLED_ICE', tex.liquidChilledIce, {
        roughness: 1.0,
        metalness: 0.0,
        transmission: 0.48,
        ior: 1.31,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
        envMapIntensity: 1.42,
        nScale: 1.25,
        transparent: true,
        opacity: 0.88
      }),
      MAT_ORGANIC_LEAF: stdMat('MAT_ORGANIC_LEAF', tex.organicLeaf, {
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.66,
        nScale: 1.15,
        vertexColors: true,
        side: THREE.DoubleSide
      }),
      MAT_ORGANIC_STALK: physMat('MAT_ORGANIC_STALK', tex.organicStalk, {
        roughness: 1.0,
        metalness: 0.0,
        clearcoat: 0.38,
        clearcoatRoughness: 0.22,
        envMapIntensity: 0.78,
        nScale: 0.95,
        vertexColors: true
      }),
      MAT_ORGANIC_CABBAGE: stdMat('MAT_ORGANIC_CABBAGE', tex.organicCabbage, {
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.60,
        nScale: 1.25,
        vertexColors: true,
        side: THREE.DoubleSide
      }),
      MAT_ORGANIC_MUSHROOM: stdMat('MAT_ORGANIC_MUSHROOM', tex.organicMushroom, {
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.44,
        nScale: 1.35,
        vertexColors: true
      }),
      MAT_ORGANIC_LOTUS_TOFU: physMat('MAT_ORGANIC_LOTUS_TOFU', tex.organicLotusTofu, {
        roughness: 1.0,
        metalness: 0.0,
        clearcoat: 0.38,
        clearcoatRoughness: 0.22,
        envMapIntensity: 0.72,
        nScale: 0.95,
        vertexColors: true
      }),
      MAT_ORGANIC_NOODLE_GLASS: physMat('MAT_ORGANIC_NOODLE_GLASS', tex.organicNoodleGlass, {
        roughness: 0.88,
        metalness: 0.0,
        transmission: 0.56,
        ior: 1.45,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
        envMapIntensity: 1.28,
        nScale: 0.85,
        vertexColors: true,
        transparent: true,
        opacity: 0.88
      }),
      MAT_ORGANIC_NOODLE_GOLD: physMat('MAT_ORGANIC_NOODLE_GOLD', tex.organicNoodleGold, {
        roughness: 1.0,
        metalness: 0.0,
        clearcoat: 0.52,
        clearcoatRoughness: 0.20,
        envMapIntensity: 0.88,
        nScale: 1.05,
        vertexColors: true
      }),
      MAT_ORGANIC_MEAT: physMat('MAT_ORGANIC_MEAT', tex.organicMeat, {
        roughness: 1.0,
        metalness: 0.0,
        clearcoat: 0.68,
        clearcoatRoughness: 0.16,
        envMapIntensity: 1.05,
        nScale: 1.18,
        vertexColors: true,
        side: THREE.DoubleSide
      }),
      MAT_ORGANIC_MEATBALL: physMat('MAT_ORGANIC_MEATBALL', tex.organicMeatball, {
        roughness: 1.0,
        metalness: 0.0,
        clearcoat: 0.44,
        clearcoatRoughness: 0.24,
        envMapIntensity: 0.82,
        nScale: 1.40,
        vertexColors: true
      }),
      MAT_ORGANIC_SHRIMP: physMat('MAT_ORGANIC_SHRIMP', tex.organicShrimp, {
        roughness: 0.84,
        metalness: 0.0,
        transmission: 0.32,
        ior: 1.38,
        clearcoat: 0.96,
        clearcoatRoughness: 0.08,
        envMapIntensity: 1.24,
        nScale: 1.05,
        vertexColors: true
      }),
      MAT_ORGANIC_YUBA: stdMat('MAT_ORGANIC_YUBA', tex.organicYuba, {
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.46,
        nScale: 1.15,
        vertexColors: true,
        side: THREE.DoubleSide
      }),
      MAT_PROTAGONIST_SKIN: stdMat('MAT_PROTAGONIST_SKIN', tex.organicSkin, {
        color: new THREE.Color(0xffceb4),
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.40,
        nScale: 0.55
      }),
      // 髪・眉・瞳専用（鋳鉄五徳や提灯口金への流用を完全廃止）
      MAT_PROTAGONIST_HAIR: stdMat('MAT_PROTAGONIST_HAIR', tex.fabricTunic, {
        color: new THREE.Color(0x281e24),
        roughness: 0.72,
        metalness: 0.02,
        envMapIntensity: 0.36,
        nScale: 0.45
      }),
      MAT_PROTAGONIST_EYE_WHITE: physMat('MAT_PROTAGONIST_EYE_WHITE', tex.glassClear, {
        color: new THREE.Color(0xf4faff),
        map: null,
        roughness: 0.12,
        roughnessMap: tex.glassClear.roughnessMap,
        clearcoat: 0.92,
        clearcoatRoughness: 0.06,
        envMapIntensity: 1.05,
        nScale: 0.20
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

    // 接触AO：fog: false を徹底し遠景AOデカールのフォグ白浮きを完全防止
    var aoMat = new THREE.MeshBasicMaterial({
      map: tex.contactAOMap,
      transparent: true,
      opacity: 0.88,
      fog: false,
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

    mats.MAT_ORGANIC_TOFU = stdMat('MAT_ORGANIC_TOFU', tex.organicTofu, {
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 0.38,
      nScale: 1.20,
      vertexColors: true
    });

    mats.MAT_FABRIC_NOREN = stdMat('MAT_FABRIC_NOREN', tex.fabricNoren, {
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 0.26,
      nScale: 1.15,
      side: THREE.DoubleSide
    });

    // 防風ガラス：氷ボロノイ模様流用を廃止し専用 glassClear の拭き跡・結露ミストのみ適用
    var glassMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xe6f5ff),
      map: null,
      normalMap: tex.glassClear.normalMap,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughnessMap: tex.glassClear.roughnessMap,
      transparent: true,
      opacity: 0.18,
      roughness: 1.0,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.40,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    glassMat.name = 'MAT_GLASS_SNEEZEGUARD';
    mats.MAT_GLASS_SNEEZEGUARD = glassMat;

    var linearAoMat = new THREE.MeshBasicMaterial({
      map: tex.linearAOMap,
      transparent: true,
      opacity: 0.86,
      fog: false,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });
    linearAoMat.name = 'MAT_LINEAR_AO';
    mats.MAT_LINEAR_AO = linearAoMat;

    // --- v3 新規追加4マテリアル（38〜41：流用根絶＆屋台外側路面用） ---
    mats.MAT_ALLEY_FLAGSTONE = stdMat('MAT_ALLEY_FLAGSTONE', tex.alleyFlagstone, {
      roughness: 1.0,
      metalness: 0.06,
      envMapIntensity: 0.96,
      nScale: 1.38
    });

    mats.MAT_METAL_CAST_IRON = stdMat('MAT_METAL_CAST_IRON', tex.metalCastIron, {
      roughness: 1.0,
      metalness: 0.68,
      envMapIntensity: 0.92,
      nScale: 1.30
    });

    mats.MAT_GLASS_AMBER_BOTTLE = physMat('MAT_GLASS_AMBER_BOTTLE', tex.glassClear, {
      color: new THREE.Color(0x3b1d0e),
      map: null,
      roughness: 0.08,
      roughnessMap: tex.glassClear.roughnessMap,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      transmission: 0.42,
      ior: 1.51,
      transparent: true,
      opacity: 0.88,
      envMapIntensity: 1.35,
      nScale: 0.25
    });

    mats.MAT_ORGANIC_SHRIMP_TAIL = physMat('MAT_ORGANIC_SHRIMP_TAIL', tex.organicShrimpTail, {
      roughness: 0.82,
      metalness: 0.0,
      transmission: 0.28,
      ior: 1.38,
      clearcoat: 0.94,
      clearcoatRoughness: 0.09,
      transparent: true,
      opacity: 0.92,
      envMapIntensity: 1.18,
      nScale: 1.25,
      vertexColors: true,
      side: THREE.DoubleSide
    });

    // 有機食材へのサブサーフェス透過（Wrap-Diffuse ＋ 逆光リム透過）適用
    applyOrganicSubsurfaceShader(mats.MAT_ORGANIC_MEAT, 0xd92b2b, 0.42, 2.30, 0.36);
    applyOrganicSubsurfaceShader(mats.MAT_ORGANIC_SHRIMP, 0xff6a45, 0.48, 2.20, 0.44);
    applyOrganicSubsurfaceShader(mats.MAT_ORGANIC_SHRIMP_TAIL, 0xff6a45, 0.48, 2.10, 0.44);
    applyOrganicSubsurfaceShader(mats.MAT_ORGANIC_NOODLE_GLASS, 0xdff4ff, 0.52, 2.20, 0.42);
    applyOrganicSubsurfaceShader(mats.MAT_ORGANIC_NOODLE_GOLD, 0xf2a822, 0.34, 2.40, 0.26);
    applyOrganicSubsurfaceShader(mats.MAT_ORGANIC_LEAF, 0x7cd435, 0.35, 2.40, 0.28);
    applyOrganicSubsurfaceShader(mats.MAT_ORGANIC_CABBAGE, 0x7cd435, 0.35, 2.40, 0.28);
    applyOrganicSubsurfaceShader(mats.MAT_ORGANIC_STALK, 0x7cd435, 0.35, 2.45, 0.28);
    applyOrganicSubsurfaceShader(mats.MAT_ORGANIC_TOFU, 0xf5deb0, 0.30, 2.50, 0.20);
    applyOrganicSubsurfaceShader(mats.MAT_ORGANIC_LOTUS_TOFU, 0xf5deb0, 0.30, 2.50, 0.20);
    applyOrganicSubsurfaceShader(mats.MAT_ORGANIC_YUBA, 0xf5deb0, 0.30, 2.50, 0.20);
    applyOrganicSubsurfaceShader(mats.MAT_ORGANIC_MUSHROOM, 0xc97b42, 0.22, 2.50, 0.16);
    applyOrganicSubsurfaceShader(mats.MAT_ORGANIC_MEATBALL, 0xc85438, 0.25, 2.40, 0.18);

    return mats;
  }

  // ============================================================================
  // 3. 頂点カラーAO・実寸ボックスUV投影・建築＆器ジオメトリビルダー群
  // ============================================================================
  function fillUniformVertexColor(geo, r, g, b) {
    var count = geo.attributes.position.count;
    var cols = new Float32Array(count * 3);
    for (var i = 0; i < count; i++) {
      cols[i * 3] = r;
      cols[i * 3 + 1] = g;
      cols[i * 3 + 2] = b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    return geo;
  }

  /**
   * 具材ジオメトリへ下部〜内層ほど深まる頂点カラー自己遮蔽（Vertex Color AO）＋バリアント明度揺らぎを焼き込む
   */
  function bakeVertexColorAO(geo, minAO, maxAO, radialWeight, variantGain, shadowTintRGB) {
    geo.computeBoundingBox();
    var bb = geo.boundingBox;
    var pos = geo.attributes.position;
    var existing = geo.attributes.color;
    var cols = existing ? existing.array : new Float32Array(pos.count * 3);

    var cx = (bb.min.x + bb.max.x) * 0.5;
    var cz = (bb.min.z + bb.max.z) * 0.5;
    var spanY = Math.max(0.001, bb.max.y - bb.min.y);
    var maxR = Math.max(0.001, Math.hypot((bb.max.x - bb.min.x) * 0.5, (bb.max.z - bb.min.z) * 0.5));
    var rw = typeof radialWeight === 'number' ? radialWeight : 0.32;
    var gain = typeof variantGain === 'number' ? variantGain : 1.0;
    var stR = shadowTintRGB ? shadowTintRGB[0] : 1.0;
    var stG = shadowTintRGB ? shadowTintRGB[1] : 0.96;
    var stB = shadowTintRGB ? shadowTintRGB[2] : 0.91;

    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);
      var yNorm = clampVal((y - bb.min.y) / spanY, 0, 1);
      var rNorm = clampVal(Math.hypot(x - cx, z - cz) / maxR, 0, 1);
      var occT = clampVal(yNorm * (1.0 - rw) + rNorm * rw, 0, 1);
      var ao = lerpVal(minAO, maxAO, occT) * gain;
      var shMix = 1.0 - occT;

      var cr = ao * lerpVal(1.0, stR, shMix * 0.65);
      var cg = ao * lerpVal(1.0, stG, shMix * 0.65);
      var cb = ao * lerpVal(1.0, stB, shMix * 0.65);

      if (existing) {
        cols[i * 3] *= cr;
        cols[i * 3 + 1] *= cg;
        cols[i * 3 + 2] *= cb;
      } else {
        cols[i * 3] = cr;
        cols[i * 3 + 1] = cg;
        cols[i * 3 + 2] = cb;
      }
    }
    if (!existing) {
      geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    } else {
      existing.needsUpdate = true;
    }
    return geo;
  }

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
        u = x * scaleX;
        v = z * scaleY;
      } else if (az >= ax) {
        u = x * scaleX;
        v = y * scaleY;
      } else {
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

  function createHalfBambooSlatGeometry(radius, height) {
    var rSegs = 14;
    var ySegs = 28;
    var positions = [];
    var uvs = [];
    var indices = [];

    for (var iy = 0; iy <= ySegs; iy++) {
      var v = iy / ySegs;
      var y = (v - 0.5) * height;
      var tipBevel = 1.0;
      if (v < 0.04) tipBevel = 0.72 + (v / 0.04) * 0.28;
      else if (v > 0.96) tipBevel = 0.72 + ((1.0 - v) / 0.04) * 0.28;
      var d1 = Math.abs(v - 0.28);
      var d2 = Math.abs(v - 0.74);
      var nodeBump = 1.0 + 0.095 * Math.exp(-Math.min(d1 * d1, d2 * d2) / (0.016 * 0.016));
      var rad = radius * tipBevel * nodeBump;

      for (var ir = 0; ir <= rSegs; ir++) {
        var u = ir / rSegs;
        var theta = (u - 0.5) * Math.PI;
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

  function createRecessedHotelPanGeometry(outerW, outerD, depth, flangeW, cornerR) {
    var rings = [
      { w: outerW, d: outerD, y: -0.012, r: cornerR, ao: 0.85 },
      { w: outerW, d: outerD, y: 0.008, r: cornerR, ao: 1.00 },
      { w: outerW - flangeW * 2, d: outerD - flangeW * 2, y: 0.010, r: Math.max(0.012, cornerR - flangeW * 0.6), ao: 0.96 },
      { w: outerW - flangeW * 2.5, d: outerD - flangeW * 2.5, y: -depth * 0.55, r: Math.max(0.010, cornerR - flangeW * 0.8), ao: 0.70 },
      { w: outerW - flangeW * 3.1, d: outerD - flangeW * 3.1, y: -depth, r: Math.max(0.008, cornerR - flangeW), ao: 0.52 },
      { w: 0.004, d: 0.004, y: -depth, r: 0.001, ao: 0.50 }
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
        uvs.push(pt.x / outerW + 0.5, pt.z / outerD + 0.5);
      }
    }

    for (var ri2 = 0; ri2 < rings.length - 1; ri2++) {
      for (var pi2 = 0; pi2 < ptsPerRing - 1; pi2++) {
        var a = ri2 * ptsPerRing + pi2;
        var b = a + 1;
        var c = a + ptsPerRing;
        var d2 = c + 1;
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
   * 48×24分割の起伏付き敷き氷ハイトフィールド曲面（バット縁に沿って氷が盛り上がる立体ベッド）
   */
  function createUndulatingIceBedGeometry(bedW, bedD, panCenters, panW, panD) {
    var segX = 48;
    var segZ = 24;
    var geo = new THREE.PlaneGeometry(bedW, bedD, segX, segZ);
    geo.rotateX(-Math.PI * 0.5);
    var pos = geo.attributes.position;
    var hw = bedW * 0.5;
    var hd = bedD * 0.5;

    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var z = pos.getZ(i);
      var edgeX = clampVal((hw - Math.abs(x)) / 0.08, 0, 1);
      var edgeZ = clampVal((hd - Math.abs(z)) / 0.08, 0, 1);
      var borderSkirt = Math.min(edgeX, edgeZ);

      // 各バット境界に沿った氷の自然な盛り上がりリッジ
      var ridgeBoost = 0;
      for (var p = 0; p < panCenters.length; p++) {
        var dx = Math.abs(x - panCenters[p].x) / (panW * 0.50);
        var dz = Math.abs(z - panCenters[p].z) / (panD * 0.50);
        var boxDist = Math.max(dx, dz);
        // バット縁 (boxDist ≈ 0.92..1.25) で氷が高く寄り添い、内部はバット底へ沈む
        if (boxDist < 0.85) {
          ridgeBoost -= (0.85 - boxDist) * 0.042;
        } else if (boxDist < 1.32) {
          var collar = 1.0 - Math.abs(boxDist - 1.05) / 0.27;
          ridgeBoost += Math.max(0, collar) * 0.028;
        }
      }

      var crystalWave =
        0.011 * Math.sin(x * 15.3 + z * 11.7) * Math.cos(z * 19.1 - x * 8.4) +
        0.006 * Math.sin(x * 33.0 - z * 27.0);

      var y = -0.022 + borderSkirt * (0.046 + ridgeBoost + crystalWave);
      pos.setY(i, y);
    }
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * 結晶劈開面（平面スライス＋非等方ファセット変位）を持つ不規則クラッシュアイス結晶ジオメトリ（素の正十二面体を廃止）
   */
  function createCleavedRockIceGeometry(seedOffset) {
    var geo = new THREE.IcosahedronGeometry(0.036, 1);
    var planes = [
      { nx: 0.78, ny: 0.56, nz: 0.28, cut: 0.024 },
      { nx: -0.64, ny: 0.72, nz: -0.26, cut: 0.025 },
      { nx: 0.22, ny: -0.86, nz: 0.46, cut: 0.021 },
      { nx: -0.45, ny: -0.32, nz: 0.83, cut: 0.027 },
      { nx: 0.52, ny: 0.18, nz: -0.83, cut: 0.026 }
    ];
    var pos = geo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i) * 1.16;
      var y = pos.getY(i) * 0.82;
      var z = pos.getZ(i) * 1.06;
      var crag = 1.0 + 0.14 * Math.sin(x * 85 + y * 71 + seedOffset) * Math.cos(z * 93 - x * 61);
      x *= crag;
      y *= crag;
      z *= crag;
      for (var p = 0; p < planes.length; p++) {
        var pl = planes[p];
        var dot = x * pl.nx + y * pl.ny + z * pl.nz;
        if (dot > pl.cut) {
          var excess = dot - pl.cut;
          x -= pl.nx * excess * 0.86;
          y -= pl.ny * excess * 0.86;
          z -= pl.nz * excess * 0.86;
        }
      }
      pos.setXYZ(i, x, y, z);
    }
    var flatGeo = geo.toNonIndexed();
    flatGeo.computeVertexNormals();
    return flatGeo;
  }

  function createCeramicBowlGroup(mats, isMainBowl, scaleFactor, innerAoMat) {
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

    var iPos = innerGeo.attributes.position;
    var iCols = new Float32Array(iPos.count * 3);
    var minY = 0.08 * s;
    var maxY = 0.55 * s;
    for (var i = 0; i < iPos.count; i++) {
      var tY = clampVal((iPos.getY(i) - minY) / Math.max(0.001, maxY - minY), 0, 1);
      var shade = 0.64 + 0.36 * Math.pow(tY, 0.75);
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
   * 表面張力メニスカス付き麻辣スープ水面＋薬味浮遊ディテール（輪切り唐辛子専用果皮マテリアル適用・お椀流用ゼロ）
   */
  function createMeniscusSoupAssembly(radius, mats, chiliMat, hitUserData) {
    var root = new THREE.Group();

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
        uvs.push(0.5 + x / (radius * 2), 0.5 + z / (radius * 2));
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

    // 輪切り赤唐辛子（専用果皮艶＆果肉透けマテリアル chiliMat）
    var chiliGeo = fillUniformVertexColor(new THREE.TorusGeometry(0.024, 0.0075, 8, 16), 1.0, 1.0, 1.0);
    chiliGeo.rotateX(Math.PI * 0.5);
    for (var ch = 0; ch < 6; ch++) {
      var ca = ch * 1.05 + 0.3;
      var cr = radius * (0.28 + (ch % 3) * 0.21);
      var chili = new THREE.Mesh(chiliGeo, chiliMat);
      chili.position.set(Math.cos(ca) * cr, 0.005, Math.sin(ca) * cr);
      chili.rotation.set(0.08 * Math.sin(ch), ch * 0.7, 0.06 * Math.cos(ch));
      if (hitUserData) chili.userData = Object.assign({}, hitUserData);
      root.add(chili);
    }

    // 刻み青ネギ輪切り（vertexColors 属性付与必須）
    var scallionGeo = fillUniformVertexColor(new THREE.TorusGeometry(0.019, 0.0055, 8, 14), 0.96, 1.0, 0.95);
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

    // 白ごま粒（vertexColors 属性付与必須）
    var sesameGeo = fillUniformVertexColor(new THREE.SphereGeometry(0.0085, 8, 6), 1.0, 0.98, 0.92);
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
          var eps = 0.014;
          var x0 = ptOut.x, y0 = ptOut.y, z0 = ptOut.z;
          var cr = ptOut.r, cg = ptOut.g, cb = ptOut.b;

          evalFn(Math.min(1, u + eps), v, ptOut);
          var tx = ptOut.x - x0, ty = ptOut.y - y0, tz = ptOut.z - z0;
          evalFn(u, Math.min(1, v + eps), ptOut);
          var bx = ptOut.x - x0, by = ptOut.y - y0, bz = ptOut.z - z0;

          var nxv = ty * bz - tz * by;
          var nyv = tz * bx - tx * bz;
          var nzv = tx * by - ty * bx;
          var nLen = Math.hypot(nxv, nyv, nzv) || 1.0;
          nxv /= nLen; nyv /= nLen; nzv /= nLen;

          var edgeTaper = Math.sin(clampVal(u, 0.04, 0.96) * Math.PI) * Math.sin(clampVal(v, 0.04, 0.96) * Math.PI);
          var th = halfThick * (0.46 + 0.54 * Math.sqrt(Math.max(0, edgeTaper))) * normalOffsetSign;

          positions.push(x0 + nxv * th, y0 + nyv * th, z0 + nzv * th);
          uvs.push(u, v);
          if (withVertexColor) {
            var undersideDim = normalOffsetSign < 0 ? 0.93 : 1.0;
            colors.push(cr * undersideDim, cg * undersideDim, cb * undersideDim);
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
  // 4. 全11種具材の大型化・高密度造形・頂点カラーAOファクトリ（各具材3バリアント事前キャッシュ）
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
      shrimpFinL: null,
      shrimpFinR: null,
      shrimpTelson: null,
      yubaSheet: [],
      yubaBand: []
    };

    var variantGains = [0.94, 1.00, 1.06]; // バリアント間で ±6% の自然な個体色調差

    // --- (1) 青梗菜（全長 ~0.38m、肉厚瓢箪スプーン白茎＋主脈付き翡翠フリル葉＋頂点AO） ---
    (function buildQingcaiVariants() {
      for (var v = 0; v < 3; v++) {
        var lenS = 0.195 + v * 0.012;
        var flare = 1.05 + (v - 1) * 0.08;
        var stalkGeo = buildThickParametricSurface(12, 18, 0.0108, function (u, s, out) {
          var widthProfile = (0.056 * Math.sin(s * Math.PI * 0.85 + 0.35) + 0.028 * Math.exp(-Math.pow((s - 0.22) / 0.18, 2))) * flare;
          var cupDepth = 0.021 * (1.0 - Math.pow((u - 0.5) * 2, 2)) * (1.0 - s * 0.32);
          out.x = -0.185 + s * lenS;
          out.y = -0.018 + Math.sin(s * Math.PI * 0.72) * 0.028 - cupDepth;
          out.z = (u - 0.5) * 2 * widthProfile;
        }, false);
        bakeVertexColorAO(stalkGeo, 0.58, 1.03, 0.28, variantGains[v], [0.92, 1.0, 0.88]);
        cache.qingcaiStalk.push(stalkGeo);

        var leafLen = 0.195 + (2 - v) * 0.012;
        var rufflePhase = v * 1.4;
        var leafGeo = buildThickParametricSurface(14, 16, 0.0052, function (u, s, out) {
          var leafW = 0.116 * Math.sin(Math.pow(s, 0.68) * Math.PI * 0.94 + 0.12);
          var edgeDist = Math.abs(u - 0.5) * 2;
          var midrib = Math.exp(-Math.pow(edgeDist / 0.18, 2)) * 0.013 * (1.0 - s * 0.5);
          var frill = Math.sin(s * Math.PI * 5.2 + rufflePhase + u * 3.2) * 0.017 * Math.pow(edgeDist, 1.35);
          var curlDown = -Math.pow(s, 1.8) * 0.030;
          out.x = 0.005 + s * leafLen;
          out.y = 0.012 + midrib + frill + curlDown + (1.0 - edgeDist) * 0.012;
          out.z = (u - 0.5) * 2 * leafW;
        }, false);
        bakeVertexColorAO(leafGeo, 0.54, 1.04, 0.34, variantGains[v], [0.78, 0.98, 0.80]);
        cache.qingcaiLeaf.push(leafGeo);
      }
    })();

    // --- (2) 白菜（全長 ~0.36m、肉厚白芯〜扇状1.3倍高周波フリル縮れ葉＋頂点AO） ---
    (function buildHakusaiVariants() {
      function smoothstepLocal(e0, e1, x) {
        var t = clampVal((x - e0) / (e1 - e0), 0, 1);
        return t * t * (3 - 2 * t);
      }
      for (var v = 0; v < 3; v++) {
        var totalL = 0.35 + v * 0.016;
        var ph = v * 1.9;
        var cabGeo = buildThickParametricSurface(16, 20, 0.0092, function (u, s, out) {
          var fanW = lerpVal(0.068, 0.172 + v * 0.012, smoothstepLocal(0.24, 0.95, s));
          var edge = Math.abs(u - 0.5) * 2;
          var coreArch = (1.0 - edge * edge) * 0.019 * (1.0 - s * 0.48);
          var crinkleAmp = smoothstepLocal(0.30, 0.95, s) * (0.013 + 0.024 * edge);
          var crinkle =
            Math.sin(s * 22.0 + u * 11.5 + ph) * crinkleAmp +
            Math.cos(u * 19.5 - s * 14.5 + ph) * crinkleAmp * 0.58;

          out.x = (s - 0.48) * totalL;
          out.y = coreArch + crinkle + Math.sin(s * Math.PI) * 0.022;
          out.z = (u - 0.5) * 2 * fanW;

          var greenT = smoothstepLocal(0.34, 0.88, s + edge * 0.14);
          out.r = lerpVal(0.98, 0.70, greenT);
          out.g = lerpVal(0.97, 0.88, greenT);
          out.b = lerpVal(0.92, 0.25, greenT);
        }, true);
        bakeVertexColorAO(cabGeo, 0.58, 1.04, 0.30, variantGains[v], [0.92, 0.98, 0.84]);
        cache.hakusaiSheet.push(cabGeo);
      }
    })();

    // --- (3) 飾り切り椎茸（傘半径 0.21m・十字飾り切りV字白果肉溝深さ 0.028m ＋ 頂点AO） ---
    (function buildKinokoVariants() {
      var gillPts = [
        new THREE.Vector2(0.032, 0.038),
        new THREE.Vector2(0.174, 0.028),
        new THREE.Vector2(0.178, 0.036),
        new THREE.Vector2(0.034, 0.052)
      ];
      var gillGeo = new THREE.LatheGeometry(gillPts, 34);
      bakeVertexColorAO(gillGeo, 0.55, 0.98, 0.45, 1.0, [0.95, 0.90, 0.82]);
      cache.kinokoGills = gillGeo;

      for (var v = 0; v < 3; v++) {
        var rScale = 0.210 * (0.95 + v * 0.045);
        var hScale = 0.132 * (0.95 + (2 - v) * 0.045);
        var capPts = [
          new THREE.Vector2(0.000, hScale),
          new THREE.Vector2(rScale * 0.34, hScale * 0.98),
          new THREE.Vector2(rScale * 0.68, hScale * 0.83),
          new THREE.Vector2(rScale * 0.93, hScale * 0.50),
          new THREE.Vector2(rScale * 1.00, hScale * 0.24),
          new THREE.Vector2(rScale * 0.90, hScale * 0.10),
          new THREE.Vector2(rScale * 0.76, hScale * 0.18)
        ];
        var capGeo = new THREE.LatheGeometry(capPts, 40);
        var pos = capGeo.attributes.position;
        var uv = capGeo.attributes.uv;
        var rotCut = v * 0.34;
        var cosR = Math.cos(rotCut), sinR = Math.sin(rotCut);

        for (var i = 0; i < pos.count; i++) {
          var px = pos.getX(i);
          var py = pos.getY(i);
          var pz = pos.getZ(i);
          var asym = 1.0 + 0.055 * Math.sin(Math.atan2(pz, px) * 3 + v * 1.7);
          px *= asym;
          pz *= asym;

          var rx = px * cosR - pz * sinR;
          var rz = px * sinR + pz * cosR;
          var cutLen = rScale * 0.64;
          var cutHalfW = rScale * 0.125;
          if (py > hScale * 0.34) {
            var cutA = (Math.abs(rx) < cutHalfW && Math.abs(rz) < cutLen)
              ? (1.0 - Math.abs(rx) / cutHalfW) * (1.0 - Math.pow(Math.abs(rz) / cutLen, 3))
              : 0;
            var cutB = (Math.abs(rz) < cutHalfW && Math.abs(rx) < cutLen)
              ? (1.0 - Math.abs(rz) / cutHalfW) * (1.0 - Math.pow(Math.abs(rx) / cutLen, 3))
              : 0;
            var groove = Math.max(cutA, cutB);
            py -= groove * 0.028;
          }
          pos.setXYZ(i, px, py, pz);
          uv.setXY(i, 0.5 + rx / (rScale * 2.04), 0.5 + rz / (rScale * 2.04));
        }
        capGeo.computeVertexNormals();
        uv.needsUpdate = true;
        bakeVertexColorAO(capGeo, 0.56, 1.04, 0.25, variantGains[v], [0.96, 0.88, 0.80]);
        cache.kinokoCap.push(capGeo);

        var bend = (v - 1) * 0.014;
        var stemPts = [
          new THREE.Vector2(0.000, -0.060),
          new THREE.Vector2(0.040, -0.056),
          new THREE.Vector2(0.047, -0.018),
          new THREE.Vector2(0.039, 0.040),
          new THREE.Vector2(0.000, 0.042)
        ];
        var stemGeo = new THREE.LatheGeometry(stemPts, 20);
        var sPos = stemGeo.attributes.position;
        for (var k = 0; k < sPos.count; k++) {
          var sy = sPos.getY(k);
          sPos.setX(k, sPos.getX(k) + bend * (0.045 - sy) * 7.5);
        }
        stemGeo.computeVertexNormals();
        bakeVertexColorAO(stemGeo, 0.56, 0.96, 0.20, variantGains[v], [0.95, 0.90, 0.82]);
        cache.kinokoStem.push(stemGeo);
      }
    })();

    // --- (4) レンコン（外径 0.36m [半径0.18m] × 厚さ 0.052m、9節くびれ＋穴あき＋頂点AO） ---
    (function buildRenkonVariants() {
      for (var v = 0; v < 3; v++) {
        var holeCount = v === 1 ? 8 : 9;
        var baseR = 0.178 + (v - 1) * 0.006;
        var shape = new THREE.Shape();
        var outerSteps = 72;
        for (var s = 0; s <= outerSteps; s++) {
          var a = (s / outerSteps) * Math.PI * 2;
          var indent = 1.0 - 0.040 * Math.cos(a * holeCount + v * 0.6) + 0.022 * Math.sin(a * 2 + v);
          var rr = baseR * indent;
          var x = Math.cos(a) * rr;
          var y = Math.sin(a) * rr;
          if (s === 0) shape.moveTo(x, y);
          else shape.lineTo(x, y);
        }

        var cHole = new THREE.Path();
        cHole.absarc(0, 0, 0.026 + v * 0.001, 0, Math.PI * 2, true);
        shape.holes.push(cHole);

        for (var h = 0; h < holeCount; h++) {
          var ha = (h / holeCount) * Math.PI * 2 + v * 0.2;
          var ringDist = baseR * 0.56;
          var cx = Math.cos(ha) * ringDist;
          var cy = Math.sin(ha) * ringDist;
          var rx = 0.029 + ((h + v) % 3) * 0.0022;
          var ry = 0.022 + (h % 2) * 0.0022;
          var hPath = new THREE.Path();
          var hSegs = 18;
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
          depth: 0.034,
          bevelEnabled: true,
          bevelSegments: 3,
          bevelSize: 0.009,
          bevelThickness: 0.009,
          curveSegments: 28
        });
        geo.rotateX(-Math.PI * 0.5);
        geo.computeBoundingBox();
        var bb = geo.boundingBox;
        geo.translate(0, -(bb.min.y + bb.max.y) * 0.5, 0);

        var gPos = geo.attributes.position;
        var gUv = geo.attributes.uv;
        for (var ui = 0; ui < gPos.count; ui++) {
          gUv.setXY(ui, 0.5 + gPos.getX(ui) / (baseR * 2.14), 0.5 + gPos.getZ(ui) / (baseR * 2.14));
        }
        gUv.needsUpdate = true;
        bakeVertexColorAO(geo, 0.62, 1.03, 0.25, variantGains[v], [0.96, 0.91, 0.84]);
        cache.renkon.push(geo);
      }
    })();

    // --- (5) 木綿豆腐（0.26 × 0.17 × 0.23m、崩し木綿断面の凹凸強化＋頂点AO） ---
    (function buildTofuVariants() {
      for (var v = 0; v < 3; v++) {
        var geo = createBeveledSlabGeometry(
          0.26 * (0.96 + v * 0.04),
          0.17 * (0.95 + (2 - v) * 0.04),
          0.23 * (0.96 + ((v * 2) % 3) * 0.03),
          0.032,
          0.022,
          0.28,
          0.28
        );
        var pos = geo.attributes.position;
        for (var i = 0; i < pos.count; i++) {
          var x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
          var disp =
            0.0068 * Math.sin(x * 34 + y * 27 + v * 2.1) * Math.cos(z * 32 - y * 22 + v) +
            0.0032 * Math.sin(z * 62 + x * 48);
          pos.setXYZ(i, x + disp, y + disp * 0.85, z - disp);
        }
        geo.computeVertexNormals();
        bakeVertexColorAO(geo, 0.58, 1.03, 0.30, variantGains[v], [0.97, 0.93, 0.84]);
        cache.tofu.push(geo);
      }
    })();

    // --- (6) 半透明春雨（18〜22本極細艶ストランドの8の字絞り束 0.37×0.27×0.15m ＋ 氷青コア頂点AO 0.68→1.02） ---
    // --- (7) 黄金ちぢれ中華麺（18〜20本高密度ちぢれ折り畳み麺玉 0.38×0.30×0.17m ＋ 琥珀コア頂点AO 0.48→1.04） ---
    (function buildNoodleNestVariants() {
      for (var v = 0; v < 3; v++) {
        // 春雨：18, 20, 22本、管半径 0.0074m、中央が軽く絞られた8の字春雨束シルエット
        var glassParts = [];
        var glassStrands = 18 + v * 2;
        for (var s = 0; s < glassStrands; s++) {
          var pts = [];
          var pSteps = 28;
          var phase = (s / glassStrands) * Math.PI * 2 + v * 0.8;
          var sFrac = s / (glassStrands - 1);
          var layerY = -0.058 + sFrac * 0.118;
          var spreadZ = (sFrac - 0.5) * 0.085;
          var rotA = (s % 5 - 2) * 0.19 + (v - 1) * 0.14;
          for (var p = 0; p < pSteps; p++) {
            var t = (p / pSteps) * Math.PI * 2;
            var rx = (0.168 - (s % 4) * 0.011) * Math.cos(t + phase * 0.25) + 0.016 * Math.sin(t * 3 + s);
            var waist = 0.52 + 0.48 * Math.pow(Math.cos(t + phase * 0.25), 2);
            var rz = ((0.112 - (s % 3) * 0.010) * Math.sin(t * 2 + phase * 0.35) + spreadZ) * waist;
            var ry = layerY + Math.sin(t * 3 + s * 1.1) * 0.024;
            pts.push(
              new THREE.Vector3(
                rx * Math.cos(rotA) - rz * Math.sin(rotA),
                ry,
                rx * Math.sin(rotA) + rz * Math.cos(rotA)
              )
            );
          }
          var curve = new THREE.CatmullRomCurve3(pts, true);
          glassParts.push(new THREE.TubeGeometry(curve, 60, 0.0074, 8, true));
        }
        var mergedGlass = mergeBufferGeometriesSimple(glassParts);
        mergedGlass.computeBoundingBox();
        var gbb = mergedGlass.boundingBox;
        var gPos = mergedGlass.attributes.position;
        var gCols = new Float32Array(gPos.count * 3);
        var gMaxR = Math.max(0.01, Math.hypot((gbb.max.x - gbb.min.x) * 0.5, (gbb.max.z - gbb.min.z) * 0.5));
        var gSpanY = Math.max(0.01, gbb.max.y - gbb.min.y);
        for (var gi = 0; gi < gPos.count; gi++) {
          var grNorm = clampVal(Math.hypot(gPos.getX(gi), gPos.getZ(gi)) / gMaxR, 0, 1);
          var gyNorm = clampVal((gPos.getY(gi) - gbb.min.y) / gSpanY, 0, 1);
          var gAo = clampVal(0.68 + 0.20 * grNorm + 0.16 * gyNorm, 0.68, 1.02) * variantGains[v];
          var coreFade = 1.0 - grNorm;
          gCols[gi * 3] = gAo * (1.0 - coreFade * 0.09);
          gCols[gi * 3 + 1] = gAo * (1.0 - coreFade * 0.03);
          gCols[gi * 3 + 2] = gAo * (1.0 + coreFade * 0.04);
        }
        mergedGlass.setAttribute('color', new THREE.BufferAttribute(gCols, 3));
        cache.harusame.push(mergedGlass);

        // 黄金ちぢれ中華麺：18〜20本、管半径 0.0118m、13〜16周期の3Dちぢれ波（振幅0.016m）、外寸 0.38×0.30×0.17m
        var goldParts = [];
        var goldStrands = 18 + v; // 18, 19, 20本
        for (var gs = 0; gs < goldStrands; gs++) {
          var gPts = [];
          var gSteps = 48;
          var crimps = 13 + ((gs + v) % 4); // 13〜16周期
          var gPhase = (gs / goldStrands) * Math.PI * 2 + v * 1.1;
          var gsFrac = gs / (goldStrands - 1);
          var gLayerY = -0.064 + gsFrac * 0.130;
          var shellScale = 0.64 + 0.36 * Math.sin(gsFrac * Math.PI * 0.85 + 0.2);
          var yaw = gs * 0.82 + v * 0.45;
          for (var gp = 0; gp < gSteps; gp++) {
            var gt = (gp / gSteps) * Math.PI * 2;
            var foldWave = 0.022 * Math.sin(gt * 3 + gs);
            var baseRx = (0.168 * shellScale - (gs % 3) * 0.012) * Math.cos(gt) + 0.016 * Math.cos(gt * crimps + gPhase) + foldWave;
            var baseRz = (0.132 * shellScale - ((gs + 1) % 3) * 0.010) * Math.sin(gt) + 0.016 * Math.sin(gt * crimps + gPhase);
            var baseRy = gLayerY + Math.sin(gt * 2 + gPhase) * 0.026 + Math.cos(gt * crimps + gs) * 0.012;
            gPts.push(
              new THREE.Vector3(
                baseRx * Math.cos(yaw) - baseRz * Math.sin(yaw),
                baseRy,
                baseRx * Math.sin(yaw) + baseRz * Math.cos(yaw)
              )
            );
          }
          var gCurve = new THREE.CatmullRomCurve3(gPts, true);
          goldParts.push(new THREE.TubeGeometry(gCurve, 68, 0.0118, 8, true));
        }
        var mergedGold = mergeBufferGeometriesSimple(goldParts);
        mergedGold.computeBoundingBox();
        var mbb = mergedGold.boundingBox;
        var mPos = mergedGold.attributes.position;
        var mCols = new Float32Array(mPos.count * 3);
        var mMaxR = Math.max(0.01, Math.hypot((mbb.max.x - mbb.min.x) * 0.5, (mbb.max.z - mbb.min.z) * 0.5));
        var mSpanY = Math.max(0.01, mbb.max.y - mbb.min.y);
        for (var mi = 0; mi < mPos.count; mi++) {
          var rNorm = clampVal(Math.hypot(mPos.getX(mi), mPos.getZ(mi)) / mMaxR, 0, 1);
          var yNorm = clampVal((mPos.getY(mi) - mbb.min.y) / mSpanY, 0, 1);
          // 仕様式: ao = clamp(0.48 + 0.34 * rNorm + 0.24 * yNorm, 0.48, 1.04)
          var ao = clampVal(0.48 + 0.34 * rNorm + 0.24 * yNorm, 0.48, 1.04) * variantGains[v];
          var innerWarm = 1.0 - clampVal(rNorm * 0.6 + yNorm * 0.4, 0, 1);
          mCols[mi * 3] = ao;
          mCols[mi * 3 + 1] = ao * (1.0 - innerWarm * 0.10);
          mCols[mi * 3 + 2] = ao * (1.0 - innerWarm * 0.22);
        }
        mergedGold.setAttribute('color', new THREE.BufferAttribute(mCols, 3));
        cache.chukamen.push(mergedGold);
      }
    })();

    // --- (8) 霜降り薄切り肉（大判しゃぶしゃぶロール 38×16分割・長さ0.39〜0.43m・1.35回転スパイラル径0.135〜0.155m・脂身フリル波＋内巻きAO） ---
    (function buildCurledMeatVariants() {
      for (var v = 0; v < 3; v++) {
        var sliceLen = 0.39 + v * 0.02;
        var outerCurlR = 0.068 + v * 0.005; // カール径 0.136〜0.156m
        var ph = v * 1.5;
        var meatGeo = buildThickParametricSurface(38, 16, 0.0052, function (u, s, out) {
          // u: 長手方向 (0.39〜0.43m), s: 1.35回転スパイラルロール (内巻き r=0.52*R -> 外巻き r=1.06*R)
          var xBase = (u - 0.5) * sliceLen;
          var spiralTurns = Math.PI * 2.0 * (1.30 + 0.08 * Math.sin(u * Math.PI + ph));
          var theta = (s - 0.35) * spiralTurns + Math.sin(u * Math.PI * 2.0 + ph) * 0.28;
          var spiralR = outerCurlR * lerpVal(0.48, 1.04, s) * (0.88 + 0.18 * Math.sin(u * Math.PI));
          // 脂身リボン縁 (s > 0.72) のフリル波（振幅 0.012m）
          var edgeFrill = s > 0.65 ? Math.pow((s - 0.65) / 0.35, 1.3) * 0.012 * Math.sin(u * 26.0 + ph) : 0;
          var localR = spiralR + edgeFrill + Math.sin(u * 18.0 + s * 8.0 + ph) * 0.004;
          var archY = Math.sin(u * Math.PI) * 0.018 + Math.sin(u * Math.PI * 2.4 + ph) * 0.014;
          var swayZ = Math.cos(u * Math.PI * 1.7 + ph) * 0.018;

          out.x = xBase + edgeFrill * 0.6;
          out.y = Math.cos(theta) * localR - outerCurlR * 0.22 + archY;
          out.z = Math.sin(theta) * localR + swayZ;

          // 内巻き部分ほど深いミオグロビン陰影 AO (0.56 -> 1.02)
          var wrapAo = lerpVal(0.56, 1.02, clampVal(s * 0.78 + Math.sin(u * Math.PI) * 0.22, 0, 1)) * variantGains[v];
          var innerTint = 1.0 - s;
          out.r = wrapAo;
          out.g = wrapAo * (1.0 - innerTint * 0.12);
          out.b = wrapAo * (1.0 - innerTint * 0.10);
        }, true);
        cache.slicedMeat.push(meatGeo);
      }
    })();

    // --- (9) 粗挽き手ごね肉団子（半径 0.162m、粗挽き凹凸強化＋立体刻み青ネギ粒＋頂点AO） ---
    (function buildMeatballVariants() {
      var scallionBitGeo = fillUniformVertexColor(new THREE.BoxGeometry(0.026, 0.012, 0.020), 0.36, 0.92, 0.32);
      for (var v = 0; v < 3; v++) {
        var geo = new THREE.SphereGeometry(0.162, 34, 26);
        var pos = geo.attributes.position;
        var seedOff = v * 9.7;
        for (var i = 0; i < pos.count; i++) {
          var x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
          var oct1 = Math.sin(x * 18 + y * 16 + seedOff) * Math.cos(z * 20 - x * 14 + seedOff);
          var oct2 = Math.sin(z * 36 - y * 31 + seedOff * 1.7) * 0.55;
          var oct3 = Math.cos(x * 68 + z * 64 - seedOff) * 0.28;
          var disp = 1.0 + 0.115 * ((oct1 + oct2 + oct3) / 1.83);
          pos.setXYZ(i, x * disp, y * disp * 0.93, z * disp);
        }
        geo.computeVertexNormals();
        bakeVertexColorAO(geo, 0.54, 1.04, 0.28, variantGains[v], [0.95, 0.84, 0.76]);

        // 表面に埋め込まれた立体刻みネギ粒5個をマージ
        var parts = [geo];
        for (var sb = 0; sb < 5; sb++) {
          var bit = scallionBitGeo.clone();
          var phi = 0.55 + sb * 0.38 + v * 0.2;
          var th = sb * 2.25 + v * 1.1;
          var rr = 0.154;
          bit.rotateY(th);
          bit.rotateX(phi);
          bit.translate(
            Math.sin(phi) * Math.cos(th) * rr,
            Math.cos(phi) * rr * 0.92,
            Math.sin(phi) * Math.sin(th) * rr
          );
          parts.push(bit);
        }
        cache.meatball.push(mergeBufferGeometriesSimple(parts));
      }
    })();

    // --- (10) むき海老（現行比1.38倍：弧半径0.145〜0.155m、頭径0.076→尾0.028m強テーパー、腹節6段深溝0.145＋5条扇状透け尾扇） ---
    (function buildShrimpVariants() {
      // 5本の放射鰭条（きじょう）リブを持つ扇形二股尾扇曲面（各枚 0.092 × 0.046 × 0.006m, 12×8分割）
      function buildRibbedTailFanLobe(sideSign) {
        var lobe = buildThickParametricSurface(12, 8, 0.0030, function (u, s, out) {
          // u: 0(根元) -> 1(先端 0.092m), s: 0..1(扇幅 0.046m)
          var fanW = lerpVal(0.014, 0.046, Math.pow(u, 0.72));
          var tipRound = Math.sin(clampVal(s, 0.03, 0.97) * Math.PI) * 0.014 * u;
          var fiveRibs = Math.sin(s * Math.PI * 5.0);
          var ribArch = fiveRibs * fiveRibs * 0.0032 * (0.35 + 0.65 * u);
          var cupLift = Math.pow(u, 1.4) * 0.010;

          out.x = u * 0.082 + tipRound;
          out.y = ribArch + cupLift + (s - 0.5) * sideSign * 0.006 * u;
          out.z = sideSign * (0.005 + s * fanW + u * 0.016);

          var ao = lerpVal(0.76, 1.04, u);
          out.r = ao;
          out.g = ao * lerpVal(0.95, 0.88, u);
          out.b = ao * lerpVal(0.94, 0.86, u);
        }, true);
        return lobe;
      }
      cache.shrimpFinL = buildRibbedTailFanLobe(1);
      cache.shrimpFinR = buildRibbedTailFanLobe(-1);

      var telsonGeo = new THREE.ConeGeometry(0.012, 0.052, 10);
      telsonGeo.rotateZ(-Math.PI * 0.5);
      bakeVertexColorAO(telsonGeo, 0.72, 1.02, 0.3, 1.0, [1.0, 0.85, 0.82]);
      cache.shrimpTelson = telsonGeo;

      for (var v = 0; v < 3; v++) {
        var curlTotal = Math.PI * (1.28 + v * 0.07); // 1.28π 〜 1.42π
        var arcR = 0.145 + (2 - v) * 0.005; // 0.145 〜 0.155m
        var curvePts = [];
        for (var s = 0; s <= 20; s++) {
          var st = s / 20;
          var ang = st * curlTotal;
          var r = arcR * (1.0 - st * 0.36);
          curvePts.push(
            new THREE.Vector3(
              Math.cos(ang) * r,
              Math.sin(st * Math.PI) * 0.024,
              Math.sin(ang) * r
            )
          );
        }
        var curve = new THREE.CatmullRomCurve3(curvePts, false);
        var bodyGeo = new THREE.TubeGeometry(curve, 44, 0.076, 20, false);
        var sPos = bodyGeo.attributes.position;
        var sUv = bodyGeo.attributes.uv;
        var sCols = new Float32Array(sPos.count * 3);

        for (var k = 0; k < sPos.count; k++) {
          var u = clampVal(sUv.getX(k), 0, 1);
          var center = curve.getPointAt(u);
          var tangent = curve.getTangentAt(u);
          var dx = sPos.getX(k) - center.x;
          var dy = sPos.getY(k) - center.y;
          var dz = sPos.getZ(k) - center.z;

          // 背側単位ベクトル（カーブ外周方向）と側面軸（tangent × dorsal）を構築して解剖学UV vを厳密一致させる
          var outLen = Math.hypot(center.x, center.z) || 1.0;
          var ox = center.x / outLen, oz = center.z / outLen;
          // 接線直交化
          var tDotO = ox * tangent.x + oz * tangent.z;
          var dox = ox - tangent.x * tDotO;
          var doy = -tangent.y * tDotO;
          var doz = oz - tangent.z * tDotO;
          var dLen = Math.hypot(dox, doy, doz) || 1.0;
          dox /= dLen; doy /= dLen; doz /= dLen;

          var sx = tangent.y * doz - tangent.z * doy;
          var sy = tangent.z * dox - tangent.x * doz;
          var sz = tangent.x * doy - tangent.y * dox;

          var vLen = Math.hypot(dx, dy, dz) || 1.0;
          var dorsalDot = clampVal((dx * dox + dy * doy + dz * doz) / vLen, -1, 1);
          var sideDot = clampVal((dx * sx + dy * sy + dz * sz) / vLen, -1, 1);

          // v=0,1 が背側 (dorsalDot=+1)、v=0.5 が腹側 (dorsalDot=-1)
          var anatomicalAng = Math.atan2(sideDot, dorsalDot);
          var vAnat = anatomicalAng / (Math.PI * 2);
          if (vAnat < 0) vAnat += 1.0;
          sUv.setXY(k, u, vAnat);

          // 頭側半径 0.076m -> 尾側 0.028m の肉厚強テーパー + 頭端・尾端丸め
          var headRound = u < 0.075 ? Math.sin((u / 0.075) * Math.PI * 0.5) : 1.0;
          var taper = ((0.076 * (1.0 - u) + 0.028 * u) / 0.076) * (0.36 + 0.64 * headRound);

          // 6節の深い腹節くびれ溝（深さ 0.145）
          var segWave = Math.abs(Math.sin(u * Math.PI * 6.0));
          var segBulge = 1.0 - 0.145 * (1.0 - segWave) + 0.045 * segWave;

          // 背わた溝（深さ 0.16）および腹側のわずかな凹み
          var dorsalGroove = dorsalDot > 0.60 ? (1.0 - 0.16 * Math.pow((dorsalDot - 0.60) / 0.40, 2)) : 1.0;
          var ventralConcave = dorsalDot < -0.62 ? (1.0 - 0.07 * Math.pow((-dorsalDot - 0.62) / 0.38, 2)) : 1.0;

          var scaleF = taper * segBulge * dorsalGroove * ventralConcave;
          sPos.setXYZ(
            k,
            center.x + dx * scaleF,
            center.y + dy * scaleF * 1.08,
            center.z + dz * scaleF
          );

          // 腹節くびれ溝底と腹面下部に頂点カラーAO (0.68 -> 1.03) を焼き込み弾力を強調
          var grooveAo = lerpVal(0.68, 1.03, clampVal(segWave * 0.62 + (sideDot * 0.5 + 0.5) * 0.22 + (dorsalDot * 0.5 + 0.5) * 0.16, 0, 1)) * variantGains[v];
          sCols[k * 3] = grooveAo;
          sCols[k * 3 + 1] = grooveAo * lerpVal(0.90, 1.0, segWave);
          sCols[k * 3 + 2] = grooveAo * lerpVal(0.88, 1.0, segWave);
        }
        sUv.needsUpdate = true;
        bodyGeo.setAttribute('color', new THREE.BufferAttribute(sCols, 3));
        bodyGeo.computeVertexNormals();

        var tailEnd = curve.getPointAt(1.0);
        var tailTan = curve.getTangentAt(1.0);
        bodyGeo.userData = { tailEnd: tailEnd, tailYaw: Math.atan2(-tailTan.z, tailTan.x) };
        cache.shrimpBody.push(bodyGeo);
      }
    })();

    // --- (11) 折り湯葉（0.32 × 0.20 × 0.13m、4段アコーディオン蛇腹折り畳み＋中央湯葉帯＋頂点AO） ---
    (function buildYubaVariants() {
      for (var v = 0; v < 3; v++) {
        var bandGeo = createBeveledSlabGeometry(0.056, 0.134, 0.212, 0.018, 0.009, 0.34, 0.34);
        bakeVertexColorAO(bandGeo, 0.60, 1.02, 0.25, variantGains[v], [0.97, 0.91, 0.80]);
        cache.yubaBand.push(bandGeo);

        var w = 0.318 + (v - 1) * 0.012;
        var d = 0.200 + (2 - v) * 0.008;
        var h = 0.124 + v * 0.006;
        var yubaGeo = buildThickParametricSurface(44, 12, 0.0052, function (u, s, out) {
          var folds = 4.0; // 4段アコーディオンひだ
          var phaseT = u * folds * Math.PI;
          var waistPinch = 1.0 - 0.19 * Math.exp(-Math.pow(Math.cos(phaseT) / 0.45, 2));
          var xFold = Math.cos(phaseT) * (w * 0.47) * (0.90 + 0.10 * Math.sin(s * Math.PI));
          var yFold = (u - 0.5) * h + Math.sin(phaseT * 2) * 0.007;
          var zFold = (s - 0.5) * d * waistPinch + Math.sin(u * 18 + v) * 0.007;

          out.x = xFold;
          out.y = yFold;
          out.z = zFold;
        }, false);
        bakeVertexColorAO(yubaGeo, 0.56, 1.03, 0.28, variantGains[v], [0.97, 0.90, 0.78]);
        cache.yubaSheet.push(yubaGeo);
      }
    })();

    var variantCounter = 0;

    return function buildIngredient(id, explicitVariant) {
      var v = typeof explicitVariant === 'number' ? (Math.abs(explicitVariant) % 3) : ((variantCounter++) % 3);
      var g = new THREE.Group();

      if (id === 'qingcai') {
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
          sub.rotation.z = i === 1 ? 0.09 : -0.04;
          sub.position.set(i === 1 ? -0.014 : 0, i === 1 ? 0.016 : 0, (i - 1) * 0.028);
          g.add(sub);
        }
      } else if (id === 'hakusai') {
        for (var hc = 0; hc < 3; hc++) {
          var sheet = new THREE.Mesh(cache.hakusaiSheet[(v + hc) % 3], mats.MAT_ORGANIC_CABBAGE);
          sheet.position.set(hc * 0.010 - 0.012, hc * 0.022 - 0.018, (hc - 1) * 0.016);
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
        // 2〜3枚の太巻き霜降りロール肉が斜めに抱き合う大ぶり塊（外寸約 0.42 × 0.26 × 0.16m）
        var sliceCount = v === 1 ? 2 : 3;
        for (var sm = 0; sm < sliceCount; sm++) {
          var mSlice = new THREE.Mesh(cache.slicedMeat[(v + sm) % 3], mats.MAT_ORGANIC_MEAT);
          var cOff = sm - (sliceCount - 1) * 0.5;
          mSlice.position.set(cOff * 0.024, sm * 0.028 - 0.014, cOff * 0.056);
          mSlice.rotation.set(sm * 0.16 - 0.08, cOff * 0.28 + (v - 1) * 0.08, sm * 0.08);
          mSlice.scale.setScalar(1.0 - sm * 0.05);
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

        // 尾端の5条放射鰭条リブ付き透け尾扇（専用 MAT_ORGANIC_SHRIMP_TAIL・肉流用ゼロ）
        var tailInfo = sGeo.userData;
        var tailGroup = new THREE.Group();
        tailGroup.position.copy(tailInfo.tailEnd);
        tailGroup.rotation.y = tailInfo.tailYaw;

        var finL = new THREE.Mesh(cache.shrimpFinL, mats.MAT_ORGANIC_SHRIMP_TAIL);
        finL.position.set(-0.004, 0.001, 0.002);
        finL.castShadow = true;

        var finR = new THREE.Mesh(cache.shrimpFinR, mats.MAT_ORGANIC_SHRIMP_TAIL);
        finR.position.set(-0.004, 0.001, -0.002);
        finR.castShadow = true;

        var telson = new THREE.Mesh(cache.shrimpTelson, mats.MAT_ORGANIC_SHRIMP_TAIL);
        telson.position.set(0.022, 0.004, 0);

        tailGroup.add(finL, finR, telson);
        g.add(tailGroup);
      } else if (id === 'yuba') {
        var ySheet = new THREE.Mesh(cache.yubaSheet[v], mats.MAT_ORGANIC_YUBA);
        var yBand = new THREE.Mesh(cache.yubaBand[v], mats.MAT_ORGANIC_YUBA);
        yBand.scale.set(0.95, 0.93, 0.93);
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
  // 5. 主人公3Dキャラクターリグ
  // ============================================================================
  function createProtagonistRig(mats) {
    var root = new THREE.Group();
    var bodyPivot = new THREE.Group();
    root.add(bodyPivot);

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

    var apronSkirtGeo = new THREE.CylinderGeometry(0.348, 0.395, 0.56, 28, 1, false, -Math.PI * 0.42, Math.PI * 0.84);
    var apronSkirt = new THREE.Mesh(apronSkirtGeo, mats.MAT_FABRIC_APRON);
    apronSkirt.position.y = 0.29;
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

    var headPivot = new THREE.Group();
    headPivot.position.set(0, 1.14, 0);
    bodyPivot.add(headPivot);

    var headGeo = new THREE.SphereGeometry(0.285, 32, 26);
    headGeo.scale(1.02, 1.06, 0.98);
    var headMesh = new THREE.Mesh(headGeo, mats.MAT_PROTAGONIST_SKIN);
    headMesh.castShadow = true;
    headMesh.receiveShadow = true;
    headPivot.add(headMesh);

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

    var mouthCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.075, 0.02, 0),
      new THREE.Vector3(0.0, -0.028, 0.01),
      new THREE.Vector3(0.075, 0.02, 0)
    ]);
    var mouthMesh = new THREE.Mesh(new THREE.TubeGeometry(mouthCurve, 18, 0.016, 10, false), mats.MAT_PROTAGONIST_HAIR);
    mouthMesh.position.set(0, -0.092, 0.266);
    headPivot.add(mouthMesh);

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

    var sleevePts = [
      new THREE.Vector2(0.000, -0.33),
      new THREE.Vector2(0.068, -0.33),
      new THREE.Vector2(0.074, -0.30),
      new THREE.Vector2(0.074, -0.255),
      new THREE.Vector2(0.064, -0.245),
      new THREE.Vector2(0.084, -0.15),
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
  // 6. 視覚構図補正カメラフレーミング表（stateTable.js 無改変のまま全画面比率で右端切れ解消）
  // ============================================================================
  var VISUAL_CAMERA_FRAMING = {
    STAGE_1_VEG: { posX: -1.18, posY: 2.66, posZ: 5.18, lookX: -1.02, lookY: 0.92, lookZ: -0.06, fov: 45 },
    STAGE_2_MEAT_NOODLE: { posX: 0.22, posY: 2.70, posZ: 5.15, lookX: 0.20, lookY: 0.96, lookZ: -0.04, fov: 45 },
    STAGE_3_CHECKOUT: { posX: 2.15, posY: 2.60, posZ: 5.05, lookX: 2.38, lookY: 1.04, lookZ: 0.08, fov: 44 },
    STATE_END_MODEST_RELIEF: { posX: 2.08, posY: 2.48, posZ: 4.78, lookX: 2.32, lookY: 0.98, lookZ: 0.12, fov: 43 },
    STATE_END_MID_SHIVER: { posX: 2.12, posY: 2.58, posZ: 4.98, lookX: 2.36, lookY: 1.06, lookZ: 0.10, fov: 44 },
    STATE_END_EXTREME_TREMOR: { posX: 1.98, posY: 2.78, posZ: 5.42, lookX: 2.22, lookY: 1.15, lookZ: 0.08, fov: 45 },
    STATE_FAIL_OVERLOAD_COLLAPSE: { posX: 0.22, posY: 2.60, posZ: 4.65, lookX: 0.16, lookY: 0.72, lookZ: 0.35, fov: 44 }
  };

  // ============================================================================
  // 7. メイン3Dシーン構築・夜市外周ウィング・インタラクション・レンダリングループ
  // ============================================================================
  function initApp() {
    var container = document.getElementById('game-root');
    if (!container) return;

    var scene = new THREE.Scene();
    // 0〜12.5m の屋台本体・左右夜市ウィング・客席は一切霞ませず、12.5〜36.0m の遠景屋台列のみ夜の空気遠近へ溶け込ませる
    scene.fog = new THREE.Fog(0x141b30, 12.5, 36.0);

    var initAspect = window.innerWidth / Math.max(1, window.innerHeight);
    var camera = new THREE.PerspectiveCamera(45, initAspect, 0.1, 75);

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
    renderer.toneMappingExposure = 1.08;
    container.appendChild(renderer.domElement);

    var tCold0 = performance.now();
    var texSets = TX.createAllTextureSets();

    var pmremGenerator = new THREE.PMREMGenerator(renderer);
    if (pmremGenerator.compileEquirectangularShader) {
      pmremGenerator.compileEquirectangularShader();
    }
    var envRT = pmremGenerator.fromEquirectangular(texSets.stallEnvEquirect);
    scene.environment = envRT.texture;
    renderer.setRenderTarget(null);
    pmremGenerator.dispose();
    texSets.stallEnvEquirect.dispose();
    var coldStartMs = performance.now() - tCold0;

    var mats = createAllMaterials(texSets);

    // InstancedMesh / 頂点カラーAO対応クローンマテリアル群（シェーダ #ifdef USE_INSTANCING 競合を完全回避）
    var bowlInnerAoMat = mats.MAT_CERAMIC_IVORY.clone();
    bowlInnerAoMat.vertexColors = true;
    bowlInnerAoMat.name = 'MAT_CERAMIC_IVORY_INNER_AO';

    var recessedPanMat = mats.MAT_METAL_STAINLESS.clone();
    recessedPanMat.vertexColors = true;
    recessedPanMat.side = THREE.DoubleSide;
    recessedPanMat.name = 'MAT_METAL_STAINLESS_PAN_AO';

    var bambooLouverInstMat = mats.MAT_WOOD_BAMBOO.clone();
    bambooLouverInstMat.name = 'MAT_WOOD_BAMBOO_LOUVER_INST';

    var chiliSliceMat = mats.MAT_ORGANIC_SHRIMP_TAIL.clone();
    chiliSliceMat.color = new THREE.Color(0xc82214);
    chiliSliceMat.opacity = 0.98;
    chiliSliceMat.transmission = 0.16;
    chiliSliceMat.name = 'MAT_ORGANIC_CHILI_SLICE';
    applyOrganicSubsurfaceShader(chiliSliceMat, 0xff3b1f, 0.42, 2.2, 0.36);

    var panInnerAoMat = mats.MAT_CONTACT_AO.clone();
    panInnerAoMat.opacity = 0.62;
    panInnerAoMat.fog = false;
    panInnerAoMat.toneMapped = false;
    panInnerAoMat.name = 'MAT_PAN_INNER_AO';

    var buildIngredientMesh = createIngredientMeshFactory(mats);
    var dummy = new THREE.Object3D();

    // 1. 夜空ドーム（天頂は深い群青 #060a16 を維持しつつ、遠景屋台列の背後に夜市の温かな宵色ほの明かりが覗く）
    var skyDome = new THREE.Mesh(new THREE.SphereGeometry(48, 32, 24), mats.MAT_SKY_GRADIENT);
    skyDome.scale.set(1.0, 0.36, 1.0);
    skyDome.position.y = 2.2;
    scene.add(skyDome);

    // 2. 光源設計（暗部 5%〜12% の締まりを維持しながら、画面左右端と屋台外周の黒潰れを解消）
    var hemiLight = new THREE.HemisphereLight(0xc6d8f6, 0x2c201c, 0.38);
    scene.add(hemiLight);

    var keyLight = new THREE.DirectionalLight(0xffe2be, 1.62);
    keyLight.position.set(-2.4, 6.1, 2.5);
    keyLight.target.position.set(0.15, 0.0, 0.10);
    scene.add(keyLight.target);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.camera.near = 0.8;
    keyLight.shadow.camera.far = 15.5;
    keyLight.shadow.camera.left = -6.0;
    keyLight.shadow.camera.right = 6.2;
    keyLight.shadow.camera.top = 4.0;
    keyLight.shadow.camera.bottom = -3.0;
    keyLight.shadow.bias = -0.00008;
    if ('normalBias' in keyLight.shadow) {
      keyLight.shadow.normalBias = 0.0045; // ピーターパン影浮き解消
    }
    scene.add(keyLight);

    // 夜空月光リムライト（背面斜め上から屋台外郭・垂木・隣屋台の庇・銅鍋の輪郭を夜空から分離）
    var skyRimLight = new THREE.DirectionalLight(0x7aa4e8, 0.44);
    skyRimLight.position.set(4.8, 6.5, -6.0);
    scene.add(skyRimLight);

    // 会計・厨房側を照らす第2シャドウ付き暖色スポットライト
    var checkoutWarmSpot = new THREE.SpotLight(0xff9c44, 1.36, 12.0, 0.70, 0.65, 1.45);
    checkoutWarmSpot.position.set(2.35, 3.45, 1.25);
    checkoutWarmSpot.target.position.set(2.30, 0.05, 0.20);
    scene.add(checkoutWarmSpot.target);
    checkoutWarmSpot.castShadow = true;
    checkoutWarmSpot.shadow.mapSize.width = 1024;
    checkoutWarmSpot.shadow.mapSize.height = 1024;
    checkoutWarmSpot.shadow.camera.near = 0.5;
    checkoutWarmSpot.shadow.camera.far = 9.0;
    checkoutWarmSpot.shadow.bias = -0.00012;
    if ('normalBias' in checkoutWarmSpot.shadow) {
      checkoutWarmSpot.shadow.normalBias = 0.005;
    }
    scene.add(checkoutWarmSpot);

    // 屋台外側左右の夜市提灯プールライト2基（画面左右端・石畳・木箱・隣屋台・竹籠を温かく照らす）
    var leftExteriorWarmLight = new THREE.PointLight(0xffa44e, 1.15, 13.5, 1.4);
    leftExteriorWarmLight.position.set(-5.65, 2.35, -1.65);
    scene.add(leftExteriorWarmLight);

    var rightExteriorWarmLight = new THREE.PointLight(0xff9e46, 1.12, 13.5, 1.4);
    rightExteriorWarmLight.position.set(5.75, 2.35, -1.65);
    scene.add(rightExteriorWarmLight);

    // 冷蔵ショーケース冷光ハイライト（距離・減衰改善）
    var coolCaseLight1 = new THREE.PointLight(0xc8ebff, 0.66, 3.6, 1.5);
    coolCaseLight1.position.set(-2.15, 0.94, -0.25);
    scene.add(coolCaseLight1);

    var coolCaseLight2 = new THREE.PointLight(0xc8ebff, 0.66, 3.6, 1.5);
    coolCaseLight2.position.set(0.14, 0.94, -0.25);
    scene.add(coolCaseLight2);

    // 銅鍋コンロ下の赤熱炭火グロウ（鍋の新座標 (0.66, -1.46) に同期）
    var stoveEmberLight = new THREE.PointLight(0xff4d1a, 0.68, 1.7, 1.8);
    stoveEmberLight.position.set(0.66, -0.22, -1.46);
    scene.add(stoveEmberLight);

    // 路地奥客席の提灯バウンス灯
    var alleyLanternGlow = new THREE.PointLight(0xff9438, 0.96, 15.0, 1.4);
    alleyLanternGlow.position.set(-0.3, 2.35, -5.2);
    scene.add(alleyLanternGlow);

    // 非言語ナビゲーション用誘導ライト
    var affordanceGlowLight = new THREE.PointLight(0xffcb6b, 0.72, 2.8, 1.8);
    affordanceGlowLight.position.set(0.15, 1.55, 0.72);
    scene.add(affordanceGlowLight);

    // ========================================================================
    // 3. 地面2層分離：屋台内テラゾー土間スラブ（縁石付き y_top=-0.90）＋外周の濡れた夜市石畳通り（y=-0.96）
    // ========================================================================
    var stallFloorY = -0.90;
    var alleyFloorY = -0.96;

    var alleyStreetGeo = new THREE.PlaneGeometry(42, 34, 1, 1);
    alleyStreetGeo.rotateX(-Math.PI * 0.5);
    var alleyStreetMesh = new THREE.Mesh(alleyStreetGeo, mats.MAT_ALLEY_FLAGSTONE);
    alleyStreetMesh.position.set(0.10, alleyFloorY, -4.20);
    alleyStreetMesh.receiveShadow = true;
    scene.add(alleyStreetMesh);

    var stallTerrazzoSlab = new THREE.Mesh(
      createBeveledSlabGeometry(10.5, 0.06, 4.6, 0.10, 0.016, 3.2, 2.3),
      mats.MAT_FLOOR_TERRAZZO
    );
    stallTerrazzoSlab.position.set(0.10, -0.93, -0.65);
    stallTerrazzoSlab.receiveShadow = true;
    scene.add(stallTerrazzoSlab);

    // 土間外周の面取り御影石縁石（curb）
    var curbGraniteMat = mats.MAT_FLOOR_TERRAZZO.clone();
    curbGraniteMat.color = new THREE.Color(0xc8c4be);
    curbGraniteMat.name = 'MAT_GRANITE_CURB';

    var curbFBGeo = createBeveledSlabGeometry(10.66, 0.072, 0.14, 0.03, 0.014, 2.4, 0.6);
    var curbFront = new THREE.Mesh(curbFBGeo, curbGraniteMat);
    curbFront.position.set(0.10, -0.924, 1.66);
    curbFront.receiveShadow = true;
    var curbBack = new THREE.Mesh(curbFBGeo, curbGraniteMat);
    curbBack.position.set(0.10, -0.924, -2.96);
    curbBack.receiveShadow = true;

    var curbLRGeo = createBeveledSlabGeometry(0.14, 0.072, 4.50, 0.03, 0.014, 0.6, 2.4);
    var curbLeft = new THREE.Mesh(curbLRGeo, curbGraniteMat);
    curbLeft.position.set(-5.16, -0.924, -0.65);
    curbLeft.receiveShadow = true;
    var curbRight = new THREE.Mesh(curbLRGeo, curbGraniteMat);
    curbRight.position.set(5.36, -0.924, -0.65);
    curbRight.receiveShadow = true;
    scene.add(curbFront, curbBack, curbLeft, curbRight);

    var staticAORecords = [];
    function queueStaticAO(x, y, z, rx, rz) {
      staticAORecords.push({ x: x, y: y, z: z, rx: rx, rz: rz });
    }

    // ========================================================================
    // 3-A. カウンター本体（天板上面 counterTopY = 0.03 完全維持）
    // ========================================================================
    var counterTopY = 0.03;

    var counterSlabTop = new THREE.Mesh(
      createBeveledSlabGeometry(8.92, 0.085, 2.16, 0.06, 0.020, 2.20, 1.15),
      mats.MAT_WOOD_WALNUT
    );
    counterSlabTop.position.set(0.15, -0.0125, 0.22);
    counterSlabTop.castShadow = true;
    counterSlabTop.receiveShadow = true;
    scene.add(counterSlabTop);

    var darkFrameWoodMat = mats.MAT_WOOD_WALNUT.clone();
    darkFrameWoodMat.color = new THREE.Color(0x6e5444);
    darkFrameWoodMat.name = 'MAT_WOOD_WALNUT_DARK_FRAME';

    var counterApronCore = new THREE.Mesh(
      createBeveledSlabGeometry(8.72, 0.78, 1.96, 0.04, 0.018, 1.80, 1.20),
      darkFrameWoodMat
    );
    counterApronCore.position.set(0.15, -0.445, 0.13);
    counterApronCore.castShadow = true;
    counterApronCore.receiveShadow = true;
    scene.add(counterApronCore);

    var bambooSlatCount = 30;
    var bambooSlatGeo = createHalfBambooSlatGeometry(0.048, 0.72);
    var bambooLouvers = new THREE.InstancedMesh(bambooSlatGeo, bambooLouverInstMat, bambooSlatCount);
    bambooLouvers.castShadow = true;
    bambooLouvers.receiveShadow = true;
    var tmpSlatColor = new THREE.Color();

    for (var bl = 0; bl < bambooSlatCount; bl++) {
      var lx = -4.10 + bl * ((4.40 - -4.10) / (bambooSlatCount - 1));
      var seedA = Math.sin(bl * 12.9898) * 43758.5453;
      var fracA = seedA - Math.floor(seedA);
      var seedB = Math.sin(bl * 78.233 + 1.7) * 29431.135;
      var fracB = seedB - Math.floor(seedB);

      dummy.position.set(lx, -0.44 + (fracB - 0.5) * 0.012, 1.115);
      dummy.rotation.set(0, (fracA - 0.5) * 0.10, bl % 2 === 0 ? 0 : Math.PI);
      dummy.scale.set(1.0 + (fracB - 0.5) * 0.06, 1.0, 1.0);
      dummy.updateMatrix();
      bambooLouvers.setMatrixAt(bl, dummy.matrix);

      var lum = 0.91 + fracA * 0.18;
      var warm = (fracB - 0.5) * 0.08;
      tmpSlatColor.setRGB(
        clampVal(lum + warm, 0.78, 1.12),
        clampVal(lum, 0.78, 1.10),
        clampVal(lum - warm * 1.1, 0.72, 1.08)
      );
      bambooLouvers.setColorAt(bl, tmpSlatColor);
    }
    bambooLouvers.instanceMatrix.needsUpdate = true;
    if (bambooLouvers.instanceColor) bambooLouvers.instanceColor.needsUpdate = true;
    scene.add(bambooLouvers);

    var kamachiGeo = createBeveledSlabGeometry(8.78, 0.055, 0.075, 0.016, 0.010, 1.80, 0.80);
    var topKamachi = new THREE.Mesh(kamachiGeo, darkFrameWoodMat);
    topKamachi.position.set(0.15, -0.08, 1.125);
    topKamachi.castShadow = true;
    topKamachi.receiveShadow = true;

    var botKamachi = new THREE.Mesh(kamachiGeo, darkFrameWoodMat);
    botKamachi.position.set(0.15, -0.79, 1.125);
    botKamachi.castShadow = true;
    botKamachi.receiveShadow = true;
    scene.add(topKamachi, botKamachi);

    var stonePlinth = new THREE.Mesh(
      createBeveledSlabGeometry(8.80, 0.10, 2.02, 0.03, 0.014, 1.60, 1.60),
      mats.MAT_FLOOR_TERRAZZO
    );
    stonePlinth.position.set(0.15, -0.85, 0.16);
    stonePlinth.castShadow = true;
    stonePlinth.receiveShadow = true;
    scene.add(stonePlinth);
    queueStaticAO(0.15, stallFloorY + 0.004, 0.18, 4.55, 1.18);

    // カウンター天板直下の帯状AOストリップ（引き締まった暗部を担保）
    var overhangAoGeo = new THREE.PlaneGeometry(8.76, 0.21);
    var overhangAoStrip = new THREE.Mesh(overhangAoGeo, mats.MAT_LINEAR_AO);
    overhangAoStrip.position.set(0.15, -0.15, 1.166);
    scene.add(overhangAoStrip);

    // ========================================================================
    // 3-B. 半開放屋台＋左右夜市路地ウィング＋奥の客席＋向かい屋台5棟の3層空間
    // ========================================================================
    var lowPlasterWall = new THREE.Mesh(
      createBeveledSlabGeometry(10.1, 1.74, 0.28, 0.03, 0.018, 10.1, 1.74),
      mats.MAT_WALL_BRICK
    );
    lowPlasterWall.position.set(0.05, -0.03, -2.35);
    lowPlasterWall.castShadow = true;
    lowPlasterWall.receiveShadow = true;
    scene.add(lowPlasterWall);

    var wallCopingBoard = new THREE.Mesh(
      createBeveledSlabGeometry(10.24, 0.06, 0.35, 0.02, 0.012, 2.2, 0.8),
      mats.MAT_WOOD_WALNUT
    );
    wallCopingBoard.position.set(0.05, 0.855, -2.35);
    wallCopingBoard.castShadow = true;
    wallCopingBoard.receiveShadow = true;
    scene.add(wallCopingBoard);
    queueStaticAO(0.05, stallFloorY + 0.004, -2.35, 5.12, 0.32);

    var stallPillarXs = [-4.85, -1.55, 1.75, 4.95];
    var stallPillarGeo = createBeveledSlabGeometry(0.28, 3.60, 0.28, 0.03, 0.016, 0.8, 1.8);
    var plinthBaseGeo = createBeveledSlabGeometry(0.40, 0.16, 0.40, 0.03, 0.015, 0.8, 0.8);
    for (var spx = 0; spx < stallPillarXs.length; spx++) {
      var pxVal = stallPillarXs[spx];
      var pMesh = new THREE.Mesh(stallPillarGeo, darkFrameWoodMat);
      pMesh.position.set(pxVal, 0.90, -2.35);
      pMesh.castShadow = true;
      pMesh.receiveShadow = true;
      var pStone = new THREE.Mesh(plinthBaseGeo, mats.MAT_FLOOR_TERRAZZO);
      pStone.position.set(pxVal, -0.82, -2.35);
      pStone.receiveShadow = true;
      scene.add(pMesh, pStone);
      queueStaticAO(pxVal, stallFloorY + 0.005, -2.35, 0.36, 0.36);
    }

    var backMainBeam = new THREE.Mesh(
      createBeveledSlabGeometry(10.6, 0.24, 0.32, 0.03, 0.016, 2.4, 0.8),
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

    // 左端調理木棚（小鉢スタックの自然なズレ＆黒酢瓶に琥珀ガラス MAT_GLASS_AMBER_BOTTLE 適用）
    var prepShelfGroup = new THREE.Group();
    prepShelfGroup.position.set(-4.12, 0, -2.20);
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

    for (var bst = 0; bst < 3; bst++) {
      for (var bi2 = 0; bi2 < 3; bi2++) {
        var miniBowl = createCeramicBowlGroup(mats, bst === 1, 0.19, bowlInnerAoMat);
        var jxB = Math.sin(bst * 5.1 + bi2 * 2.7) * 0.007;
        var jzB = Math.cos(bst * 3.3 + bi2 * 4.1) * 0.007;
        miniBowl.position.set(-0.44 + bst * 0.22 + jxB, 1.24 + bi2 * 0.042, 0.06 + jzB);
        miniBowl.rotation.y = bst * 1.1 + bi2 * 0.85;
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
      chiliJar.position.set(0.20 + jr * 0.26, 1.24, 0.05 + (jr - 0.5) * 0.015);
      chiliJar.rotation.y = jr * 1.7 + 0.4;
      chiliJar.castShadow = true;
      prepShelfGroup.add(chiliJar);
    }
    var bottlePts = [
      new THREE.Vector2(0.00, 0.00),
      new THREE.Vector2(0.042, 0.00),
      new THREE.Vector2(0.046, 0.15),
      new THREE.Vector2(0.020, 0.21),
      new THREE.Vector2(0.022, 0.26),
      new THREE.Vector2(0.018, 0.275),
      new THREE.Vector2(0.00, 0.275)
    ];
    var bottleGeo = new THREE.LatheGeometry(bottlePts, 20);
    var corkGeo = new THREE.CylinderGeometry(0.015, 0.013, 0.026, 12);
    for (var bt = 0; bt < 3; bt++) {
      var bottle = new THREE.Mesh(bottleGeo, mats.MAT_GLASS_AMBER_BOTTLE);
      var bxPos = -0.44 + bt * 0.145 + Math.sin(bt * 2.3) * 0.008;
      var bzPos = 0.06 + Math.cos(bt * 3.1) * 0.012;
      bottle.position.set(bxPos, 1.74, bzPos);
      bottle.rotation.y = bt * 1.3;
      bottle.castShadow = true;
      var cork = new THREE.Mesh(corkGeo, mats.MAT_WOOD_BAMBOO);
      cork.position.set(bxPos, 2.02, bzPos);
      prepShelfGroup.add(bottle, cork);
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

    // 軒先木梁・フロント端柱・6連割れ藍染めのれん
    var frontEaveBeam = new THREE.Mesh(
      createBeveledSlabGeometry(10.0, 0.18, 0.22, 0.025, 0.014, 2.2, 0.6),
      darkFrameWoodMat
    );
    frontEaveBeam.position.set(0.05, 2.58, -0.95);
    frontEaveBeam.castShadow = true;
    scene.add(frontEaveBeam);

    // 左右軒先を支えるサイド隅柱（x = -4.85, +4.95, z = -0.95）
    var frontCornerPostGeo = createBeveledSlabGeometry(0.20, 3.52, 0.20, 0.025, 0.014, 0.6, 1.8);
    var leftFrontPost = new THREE.Mesh(frontCornerPostGeo, darkFrameWoodMat);
    leftFrontPost.position.set(-4.85, 0.86, -0.95);
    leftFrontPost.castShadow = true;
    leftFrontPost.receiveShadow = true;
    var rightFrontPost = new THREE.Mesh(frontCornerPostGeo, darkFrameWoodMat);
    rightFrontPost.position.set(4.95, 0.86, -0.95);
    rightFrontPost.castShadow = true;
    rightFrontPost.receiveShadow = true;
    scene.add(leftFrontPost, rightFrontPost);
    queueStaticAO(-4.85, stallFloorY + 0.005, -0.95, 0.28, 0.28);
    queueStaticAO(4.95, stallFloorY + 0.005, -0.95, 0.28, 0.28);

    var norenBambooRodGeo = new THREE.CylinderGeometry(0.030, 0.030, 8.8, 16);
    norenBambooRodGeo.rotateZ(Math.PI * 0.5);
    var norenBambooRod = new THREE.Mesh(norenBambooRodGeo, mats.MAT_WOOD_BAMBOO);
    norenBambooRod.position.set(-0.15, 2.47, -0.95);
    norenBambooRod.castShadow = true;
    scene.add(norenBambooRod);

    function createDrapedNorenPanelGeometry(w, h) {
      var geo = new THREE.PlaneGeometry(w, h, 10, 12);
      geo.translate(0, -h * 0.5, 0);
      var pos = geo.attributes.position;
      for (var i = 0; i < pos.count; i++) {
        var x = pos.getX(i);
        var y = pos.getY(i);
        var dropT = -y / h;
        var bellyZ = Math.sin(dropT * Math.PI) * 0.028 + Math.cos((x / w) * Math.PI * 2.0) * 0.012 * dropT;
        pos.setZ(i, bellyZ);
      }
      geo.computeVertexNormals();
      return geo;
    }

    var norenPanelGeo = createDrapedNorenPanelGeometry(0.65, 0.60);
    var norenPivots = [];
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

    // ========================================================================
    // 3-B2. 屋台外側左右ウィングの夜市路地ディテール（すべてレイキャスト対象外）
    // ========================================================================
    var warmCounterGlowMat = new THREE.MeshBasicMaterial({ color: 0xffba68 });
    var bulbGlassGlowMat = new THREE.MeshBasicMaterial({ color: 0xffe29a, fog: false });

    // (1) 屋台左脇の木製サイド格子袖壁 (x = -4.90, z = -1.65)
    var leftWingScreen = new THREE.Group();
    leftWingScreen.position.set(-4.90, 0, -1.65);
    var wingRailGeo = createBeveledSlabGeometry(0.06, 0.07, 1.32, 0.012, 0.008, 0.4, 1.3);
    var wingRailBot = new THREE.Mesh(wingRailGeo, darkFrameWoodMat);
    wingRailBot.position.y = 0.02;
    var wingRailMid = new THREE.Mesh(wingRailGeo, darkFrameWoodMat);
    wingRailMid.position.y = 0.86;
    var wingRailTop = new THREE.Mesh(wingRailGeo, darkFrameWoodMat);
    wingRailTop.position.y = 1.92;
    leftWingScreen.add(wingRailBot, wingRailMid, wingRailTop);

    var wingBarGeo = createBeveledSlabGeometry(0.036, 1.88, 0.042, 0.008, 0.006, 0.3, 1.4);
    for (var wb = 0; wb < 7; wb++) {
      var wBar = new THREE.Mesh(wingBarGeo, mats.MAT_WOOD_BAMBOO);
      wBar.position.set(0, 0.97, -0.54 + wb * 0.18);
      wBar.castShadow = true;
      leftWingScreen.add(wBar);
    }
    scene.add(leftWingScreen);

    // (2) 左足元の木製通い箱（飲料木箱3個・2段角度ずらし積み x = -5.42, z = -1.35）
    function createSlattedWoodenCrateGeometry() {
      var parts = [];
      var postG = createBeveledSlabGeometry(0.045, 0.30, 0.045, 0.008, 0.005, 0.4, 0.4);
      for (var sx = -1; sx <= 1; sx += 2) {
        for (var sz = -1; sz <= 1; sz += 2) {
          var cp = postG.clone();
          cp.translate(sx * 0.21, 0.15, sz * 0.155);
          parts.push(cp);
        }
      }
      var botG = createBeveledSlabGeometry(0.45, 0.026, 0.34, 0.01, 0.005, 0.5, 0.5);
      botG.translate(0, 0.016, 0);
      parts.push(botG);

      var slatLong = createBeveledSlabGeometry(0.47, 0.068, 0.024, 0.008, 0.004, 0.6, 0.3);
      var slatShort = createBeveledSlabGeometry(0.024, 0.068, 0.36, 0.008, 0.004, 0.3, 0.5);
      for (var tier = 0; tier < 3; tier++) {
        var ty = 0.065 + tier * 0.095;
        var fS = slatLong.clone(); fS.translate(0, ty, 0.165);
        var bS = slatLong.clone(); bS.translate(0, ty, -0.165);
        var lS = slatShort.clone(); lS.translate(-0.225, ty, 0);
        var rS = slatShort.clone(); rS.translate(0.225, ty, 0);
        parts.push(fS, bS, lS, rS);
      }
      return mergeBufferGeometriesSimple(parts);
    }
    var woodenCrateGeo = createSlattedWoodenCrateGeometry();
    var crateSpecs = [
      { x: -5.45, y: alleyFloorY, z: -1.28, ry: 0.18 },
      { x: -5.52, y: alleyFloorY, z: -1.70, ry: -0.24 },
      { x: -5.47, y: alleyFloorY + 0.30, z: -1.46, ry: 0.42 }
    ];
    for (var crI = 0; crI < crateSpecs.length; crI++) {
      var cs = crateSpecs[crI];
      var crateM = new THREE.Mesh(woodenCrateGeo, mats.MAT_WOOD_WALNUT);
      crateM.position.set(cs.x, cs.y, cs.z);
      crateM.rotation.y = cs.ry;
      crateM.castShadow = true;
      crateM.receiveShadow = true;
      scene.add(crateM);
    }
    queueStaticAO(-5.48, alleyFloorY + 0.004, -1.48, 0.55, 0.58);

    // (3) 大ぶりの施釉水甕（LatheGeometry, x = -5.55, z = -2.18）
    var waterJarPts = [
      new THREE.Vector2(0.00, 0.00),
      new THREE.Vector2(0.19, 0.00),
      new THREE.Vector2(0.29, 0.24),
      new THREE.Vector2(0.31, 0.46),
      new THREE.Vector2(0.24, 0.62),
      new THREE.Vector2(0.27, 0.67),
      new THREE.Vector2(0.25, 0.69),
      new THREE.Vector2(0.20, 0.64),
      new THREE.Vector2(0.00, 0.62)
    ];
    var bigWaterJar = new THREE.Mesh(new THREE.LatheGeometry(waterJarPts, 28), mats.MAT_CERAMIC_MAIN_BOWL);
    bigWaterJar.position.set(-5.55, alleyFloorY, -2.18);
    bigWaterJar.castShadow = true;
    bigWaterJar.receiveShadow = true;
    scene.add(bigWaterJar);
    queueStaticAO(-5.55, alleyFloorY + 0.004, -2.18, 0.36, 0.36);

    // (4) 竹鉢植えの緑葉（x = -5.22, z = -0.58）
    var bambooPlanterGroup = new THREE.Group();
    bambooPlanterGroup.position.set(-5.22, alleyFloorY, -0.58);
    var planterPotPts = [
      new THREE.Vector2(0.00, 0.00),
      new THREE.Vector2(0.17, 0.00),
      new THREE.Vector2(0.23, 0.34),
      new THREE.Vector2(0.25, 0.38),
      new THREE.Vector2(0.21, 0.38),
      new THREE.Vector2(0.00, 0.33)
    ];
    var planterPot = new THREE.Mesh(new THREE.LatheGeometry(planterPotPts, 22), mats.MAT_CERAMIC_IVORY);
    planterPot.castShadow = true;
    planterPot.receiveShadow = true;
    bambooPlanterGroup.add(planterPot);

    var plantLeafGeo = buildThickParametricSurface(6, 4, 0.003, function (u, v, out) {
      var wL = 0.032 * Math.sin(u * Math.PI);
      out.x = u * 0.24;
      out.y = Math.sin(u * Math.PI * 0.75) * 0.045 - u * u * 0.06;
      out.z = (v - 0.5) * 2 * wL;
    }, false);
    bakeVertexColorAO(plantLeafGeo, 0.65, 1.04, 0.3, 1.0, [0.8, 1.0, 0.8]);

    for (var bcI = 0; bcI < 3; bcI++) {
      var culmH = 1.05 + bcI * 0.22;
      var culmMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.021, culmH, 10), mats.MAT_WOOD_BAMBOO);
      culmMesh.position.set((bcI - 1) * 0.06, 0.34 + culmH * 0.5, (bcI % 2 - 0.5) * 0.05);
      culmMesh.rotation.z = (bcI - 1) * 0.07;
      culmMesh.castShadow = true;
      bambooPlanterGroup.add(culmMesh);

      for (var lfI = 0; lfI < 5; lfI++) {
        var lfMesh = new THREE.Mesh(plantLeafGeo, mats.MAT_ORGANIC_LEAF);
        lfMesh.position.set((bcI - 1) * 0.07, 0.72 + lfI * 0.16 + bcI * 0.08, 0);
        lfMesh.rotation.y = bcI * 2.1 + lfI * 1.25;
        lfMesh.rotation.z = 0.22 - (lfI % 2) * 0.15;
        lfMesh.castShadow = true;
        bambooPlanterGroup.add(lfMesh);
      }
    }
    scene.add(bambooPlanterGroup);
    queueStaticAO(-5.22, alleyFloorY + 0.004, -0.58, 0.30, 0.30);

    // 竹編み蒸籠（せいろ）の段差タガ＆編み胴くびれ回転体ジオメトリ（素の円柱を廃止、厨房＆左隣点心屋台で共用）
    function createWovenSeiroTierGeometry(radius, height) {
      var pts = [
        new THREE.Vector2(radius * 0.92, 0.000),
        new THREE.Vector2(radius * 1.02, 0.004),
        new THREE.Vector2(radius * 1.02, 0.022), // 下段竹皮タガ
        new THREE.Vector2(radius * 0.985, 0.026),
        new THREE.Vector2(radius * 0.978, height * 0.50), // 編み胴の微細なくびれ
        new THREE.Vector2(radius * 0.985, height - 0.026),
        new THREE.Vector2(radius * 1.025, height - 0.022), // 上段竹皮タガ
        new THREE.Vector2(radius * 1.025, height),
        new THREE.Vector2(radius * 0.93, height),
        new THREE.Vector2(radius * 0.93, 0.014),
        new THREE.Vector2(0.00, 0.014)
      ];
      return new THREE.LatheGeometry(pts, 36);
    }

    // (5) 左隣の点心・茶屋台（x = -7.35, z = -3.10）
    var leftNeighborStall = new THREE.Group();
    leftNeighborStall.position.set(-7.35, alleyFloorY, -3.10);
    var lnCounter = new THREE.Mesh(
      createBeveledSlabGeometry(2.55, 0.90, 1.18, 0.05, 0.02, 1.6, 1.0),
      mats.MAT_WOOD_WALNUT
    );
    lnCounter.position.y = 0.45;
    lnCounter.castShadow = true;
    lnCounter.receiveShadow = true;
    leftNeighborStall.add(lnCounter);

    var lnPostGeo = createBeveledSlabGeometry(0.16, 2.86, 0.16, 0.02, 0.012, 0.6, 1.6);
    for (var lnp = -1; lnp <= 1; lnp += 2) {
      var lnPost = new THREE.Mesh(lnPostGeo, darkFrameWoodMat);
      lnPost.position.set(lnp * 1.16, 1.43, 0.44);
      lnPost.castShadow = true;
      leftNeighborStall.add(lnPost);
    }
    var lnAwning = new THREE.Mesh(
      createBeveledSlabGeometry(2.86, 0.08, 1.72, 0.03, 0.015, 1.8, 1.2),
      mats.MAT_FABRIC_NOREN
    );
    lnAwning.position.set(0, 2.78, 0.22);
    lnAwning.rotation.x = 0.25;
    lnAwning.castShadow = true;
    leftNeighborStall.add(lnAwning);

    var lnGlowBoard = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.62), warmCounterGlowMat);
    lnGlowBoard.position.set(0, 1.38, -0.36);
    leftNeighborStall.add(lnGlowBoard);

    // 点心屋台の大蒸籠2段
    var bigSeiroTierGeo = createWovenSeiroTierGeometry(0.28, 0.12);
    for (var bsr = 0; bsr < 2; bsr++) {
      var bTier = new THREE.Mesh(bigSeiroTierGeo, mats.MAT_WOOD_BAMBOO);
      bTier.position.set(0.38, 0.90 + bsr * 0.118, 0.10);
      bTier.rotation.y = bsr * 0.7;
      leftNeighborStall.add(bTier);
    }
    var teapotJar = new THREE.Mesh(jarGeo, mats.MAT_CERAMIC_IVORY);
    teapotJar.position.set(-0.48, 0.90, 0.14);
    leftNeighborStall.add(teapotJar);
    scene.add(leftNeighborStall);
    queueStaticAO(-7.35, alleyFloorY + 0.004, -3.10, 1.45, 0.76);

    // (6) 右脇の竹編み丸籠スタック3個＆予備丸椅子2脚（x = +5.42, z = -1.45）
    var basketPts = [
      new THREE.Vector2(0.00, 0.00),
      new THREE.Vector2(0.18, 0.00),
      new THREE.Vector2(0.26, 0.12),
      new THREE.Vector2(0.29, 0.26),
      new THREE.Vector2(0.31, 0.28),
      new THREE.Vector2(0.27, 0.28),
      new THREE.Vector2(0.24, 0.13),
      new THREE.Vector2(0.16, 0.02),
      new THREE.Vector2(0.00, 0.02)
    ];
    var wovenBasketGeo = new THREE.LatheGeometry(basketPts, 26);
    for (var bk = 0; bk < 3; bk++) {
      var bsk = new THREE.Mesh(wovenBasketGeo, mats.MAT_WOOD_BAMBOO);
      bsk.position.set(5.40 + (bk % 2) * 0.03, alleyFloorY + bk * 0.15, -1.28 + (bk - 1) * 0.02);
      bsk.rotation.set(bk === 2 ? 0.12 : 0.02, bk * 1.1, bk === 2 ? -0.09 : 0);
      bsk.castShadow = true;
      bsk.receiveShadow = true;
      scene.add(bsk);
    }
    queueStaticAO(5.41, alleyFloorY + 0.004, -1.28, 0.38, 0.38);

    // (7) 右隣の串焼き・麺屋台（x = +7.55, z = -3.25）
    var rightNeighborStall = new THREE.Group();
    rightNeighborStall.position.set(7.55, alleyFloorY, -3.25);
    var rnCounter = new THREE.Mesh(
      createBeveledSlabGeometry(2.60, 0.90, 1.18, 0.05, 0.02, 1.6, 1.0),
      darkFrameWoodMat
    );
    rnCounter.position.y = 0.45;
    rnCounter.castShadow = true;
    rnCounter.receiveShadow = true;
    rightNeighborStall.add(rnCounter);

    for (var rnp = -1; rnp <= 1; rnp += 2) {
      var rnPost = new THREE.Mesh(lnPostGeo, darkFrameWoodMat);
      rnPost.position.set(rnp * 1.18, 1.43, 0.44);
      rnPost.castShadow = true;
      rightNeighborStall.add(rnPost);
    }
    var rnAwning = new THREE.Mesh(
      createBeveledSlabGeometry(2.90, 0.08, 1.72, 0.03, 0.015, 1.8, 1.2),
      mats.MAT_FABRIC_APRON
    );
    rnAwning.position.set(0, 2.78, 0.22);
    rnAwning.rotation.x = 0.25;
    rightNeighborStall.add(rnAwning);

    var rnGlowBoard = new THREE.Mesh(new THREE.PlaneGeometry(2.15, 0.60), warmCounterGlowMat);
    rnGlowBoard.position.set(0, 1.36, -0.36);
    rightNeighborStall.add(rnGlowBoard);

    var rnBrazier = new THREE.Mesh(createBeveledSlabGeometry(0.88, 0.22, 0.44, 0.03, 0.012, 0.8, 0.5), mats.MAT_METAL_CAST_IRON);
    rnBrazier.position.set(-0.35, 1.01, 0.12);
    rightNeighborStall.add(rnBrazier);
    scene.add(rightNeighborStall);
    queueStaticAO(7.55, alleyFloorY + 0.004, -3.25, 1.48, 0.76);

    // (8) 左右路地の鋳鉄外灯柱＋カテナリー懸垂線の夜市電球ガーランドコード（左右各6灯）
    var lampPolePts = [
      new THREE.Vector2(0.00, 0.00),
      new THREE.Vector2(0.18, 0.00),
      new THREE.Vector2(0.16, 0.12),
      new THREE.Vector2(0.10, 0.24),
      new THREE.Vector2(0.075, 0.75),
      new THREE.Vector2(0.095, 0.80),
      new THREE.Vector2(0.056, 0.86),
      new THREE.Vector2(0.044, 3.62),
      new THREE.Vector2(0.082, 3.68),
      new THREE.Vector2(0.030, 3.76),
      new THREE.Vector2(0.00, 3.80)
    ];
    var castIronPoleGeo = new THREE.LatheGeometry(lampPolePts, 20);
    var bulbPts = [
      new THREE.Vector2(0.00, -0.055),
      new THREE.Vector2(0.030, -0.042),
      new THREE.Vector2(0.038, -0.012),
      new THREE.Vector2(0.022, 0.024),
      new THREE.Vector2(0.016, 0.042),
      new THREE.Vector2(0.00, 0.044)
    ];
    var bulbGlassGeo = new THREE.LatheGeometry(bulbPts, 14);
    var bulbSocketGeo = new THREE.CylinderGeometry(0.017, 0.020, 0.034, 10);

    function buildExteriorGarlandWing(poleX, poleZ, anchorX, anchorY, anchorZ) {
      var poleMesh = new THREE.Mesh(castIronPoleGeo, mats.MAT_METAL_CAST_IRON);
      poleMesh.position.set(poleX, alleyFloorY, poleZ);
      poleMesh.castShadow = true;
      scene.add(poleMesh);
      queueStaticAO(poleX, alleyFloorY + 0.004, poleZ, 0.26, 0.26);

      var poleTopY = alleyFloorY + 3.61; // ~2.65
      var cPts = [];
      for (var cs2 = 0; cs2 <= 12; cs2++) {
        var t = cs2 / 12;
        var sag = Math.sin(t * Math.PI) * 0.34;
        cPts.push(
          new THREE.Vector3(
            lerpVal(anchorX, poleX, t),
            lerpVal(anchorY, poleTopY, t) - sag,
            lerpVal(anchorZ, poleZ, t)
          )
        );
      }
      var catCurve = new THREE.CatmullRomCurve3(cPts, false);
      var cordMesh = new THREE.Mesh(new THREE.TubeGeometry(catCurve, 24, 0.011, 8, false), mats.MAT_METAL_CAST_IRON);
      scene.add(cordMesh);

      for (var bIdx = 1; bIdx <= 6; bIdx++) {
        var bt2 = bIdx / 7;
        var bPos = catCurve.getPointAt(bt2);
        var sock = new THREE.Mesh(bulbSocketGeo, mats.MAT_METAL_CAST_IRON);
        sock.position.set(bPos.x, bPos.y - 0.018, bPos.z);
        var bulb = new THREE.Mesh(bulbGlassGeo, bulbGlassGlowMat);
        bulb.position.set(bPos.x, bPos.y - 0.056, bPos.z);
        scene.add(sock, bulb);
      }
    }

    buildExteriorGarlandWing(-7.85, -1.55, -4.85, 2.52, -0.95);
    buildExteriorGarlandWing(8.05, -1.55, 4.95, 2.52, -0.95);

    // ========================================================================
    // 3-B3. 吊り提灯22灯（朱赤 #ff5832・琥珀金 #ffb042・茜橙 #ff7838 の3色揺らぎ、口金は鋳鉄）
    // ========================================================================
    var lanternShadePts = [
      new THREE.Vector2(0.00, -0.22),
      new THREE.Vector2(0.13, -0.20),
      new THREE.Vector2(0.22, -0.08),
      new THREE.Vector2(0.23, 0.05),
      new THREE.Vector2(0.14, 0.19),
      new THREE.Vector2(0.00, 0.22)
    ];
    var lanternShadeGeo = new THREE.LatheGeometry(lanternShadePts, 28);

    var capTopGeo = new THREE.CylinderGeometry(0.095, 0.115, 0.042, 20);
    capTopGeo.translate(0, 0.225, 0);
    var capBotGeo = new THREE.CylinderGeometry(0.110, 0.090, 0.042, 20);
    capBotGeo.translate(0, -0.225, 0);
    var cordGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.42, 8);
    cordGeo.translate(0, 0.44, 0);
    var lanternHardwareGeo = mergeBufferGeometriesSimple([capTopGeo, capBotGeo, cordGeo]);

    var knotBeadGeo = new THREE.SphereGeometry(0.026, 12, 10);
    knotBeadGeo.translate(0, -0.265, 0);
    var tasselConeGeo = new THREE.ConeGeometry(0.034, 0.14, 14);
    tasselConeGeo.translate(0, -0.35, 0);
    var lanternTasselGeo = mergeBufferGeometriesSimple([knotBeadGeo, tasselConeGeo]);

    var lanternCoords = [
      // 軒先4灯
      [-3.45, 2.08, -0.86],
      [-0.92, 2.12, -0.86],
      [1.05, 2.10, -0.86],
      [3.05, 2.06, -0.86],
      // 左右外ウィング各3灯（計6灯追加）
      [-5.35, 2.08, -1.12],
      [-6.55, 2.14, -2.40],
      [-7.20, 2.18, -4.45],
      [5.45, 2.08, -1.12],
      [6.75, 2.14, -2.50],
      [7.35, 2.18, -4.55],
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

    var lanternShadeInstMat = mats.MAT_FABRIC_LANTERN.clone();
    lanternShadeInstMat.name = 'MAT_FABRIC_LANTERN_INST';
    lanternShadeInstMat.customProgramCacheKey = function () {
      return 'malatang_lantern_inst_tint';
    };
    lanternShadeInstMat.onBeforeCompile = function (shader) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n#ifdef USE_COLOR\n\ttotalEmissiveRadiance *= vColor;\n#endif'
      );
    };

    var lanternShadeInst = new THREE.InstancedMesh(lanternShadeGeo, lanternShadeInstMat, lanternCoords.length);
    var lanternCapInst = new THREE.InstancedMesh(lanternHardwareGeo, mats.MAT_METAL_CAST_IRON.clone(), lanternCoords.length);
    var lanternTasselInst = new THREE.InstancedMesh(lanternTasselGeo, mats.MAT_FABRIC_APRON.clone(), lanternCoords.length);

    var lanternPalette = [
      new THREE.Color(0xff5832), // 朱赤
      new THREE.Color(0xffb042), // 琥珀金
      new THREE.Color(0xff7838)  // 茜橙
    ];
    var tmpLanternCol = new THREE.Color();
    for (var lci = 0; lci < lanternCoords.length; lci++) {
      var baseCol = lanternPalette[(lci * 2 + (lci > 4 ? 1 : 0)) % 3];
      var brightJitter = 0.94 + ((lci * 37) % 13) * 0.01;
      tmpLanternCol.copy(baseCol).multiplyScalar(brightJitter);
      lanternShadeInst.setColorAt(lci, tmpLanternCol);
    }
    if (lanternShadeInst.instanceColor) lanternShadeInst.instanceColor.needsUpdate = true;

    function updateLanternInstances(timeSec) {
      for (var li = 0; li < lanternCoords.length; li++) {
        var lc = lanternCoords[li];
        var baseSc = li < 4 ? 0.96 : li < 10 ? 0.88 : li < 17 ? 0.84 : 0.75;
        var scJitter = 1.0 + ((li % 3) - 1) * 0.05;
        var swayZ = Math.sin(timeSec * 1.45 + li * 0.8) * 0.032;
        var swayX = Math.cos(timeSec * 1.15 + li * 1.1) * 0.020;
        dummy.position.set(lc[0], lc[1], lc[2]);
        dummy.rotation.set(swayX, li * 0.55, swayZ);
        dummy.scale.setScalar(baseSc * scJitter);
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

    // ========================================================================
    // 3-B4. 路地客席エリア（4卓・丸椅子16脚＋予備2脚・肉厚竹筒＋竹箸6本入り箸立て）＆向かい屋台5棟
    // ========================================================================
    var bgTableCoords = [
      [-2.45, -4.75],
      [-0.25, -5.75],
      [2.25, -4.85],
      [4.55, -6.70]
    ];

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

    // 肉厚口縁を持つ中空竹筒 LatheGeometry(20) ＋ 角度・高さをばらけさせたテーパー竹箸6本（素の空14角柱を完全排除）
    var holderCupPts = [
      new THREE.Vector2(0.000, 0.000),
      new THREE.Vector2(0.044, 0.000),
      new THREE.Vector2(0.047, 0.042), // 竹節膨らみ
      new THREE.Vector2(0.045, 0.126),
      new THREE.Vector2(0.046, 0.134),
      new THREE.Vector2(0.038, 0.134),
      new THREE.Vector2(0.036, 0.018),
      new THREE.Vector2(0.000, 0.018)
    ];
    var holderParts = [new THREE.LatheGeometry(holderCupPts, 20)];
    var tableStickGeo = new THREE.CylinderGeometry(0.0052, 0.0032, 0.215, 8);
    for (var hcS = 0; hcS < 6; hcS++) {
      var stClone = tableStickGeo.clone();
      var sAng = (hcS / 6) * Math.PI * 2 + 0.35;
      var sTilt = 0.13 + (hcS % 3) * 0.045;
      stClone.rotateZ(sTilt);
      stClone.rotateY(sAng);
      stClone.translate(
        Math.cos(sAng) * 0.014,
        0.125 + (hcS % 2) * 0.010,
        Math.sin(sAng) * 0.014
      );
      holderParts.push(stClone);
    }
    var fullChopstickHolderGeo = mergeBufferGeometriesSimple(holderParts);

    for (var tb = 0; tb < bgTableCoords.length; tb++) {
      var txp = bgTableCoords[tb][0];
      var tzp = bgTableCoords[tb][1];
      var tblMesh = new THREE.Mesh(fullTableGeo, mats.MAT_WOOD_WALNUT);
      tblMesh.position.set(txp, alleyFloorY, tzp);
      tblMesh.castShadow = true;
      tblMesh.receiveShadow = true;
      scene.add(tblMesh);
      queueStaticAO(txp, alleyFloorY + 0.004, tzp, 0.68, 0.68);

      var bowlCountOnTbl = 2 + (tb % 2);
      for (var tbi = 0; tbi < bowlCountOnTbl; tbi++) {
        var bAng = tbi * 2.1 + tb * 0.8;
        var guestBowl = createCeramicBowlGroup(mats, tbi === 0, 0.21, bowlInnerAoMat);
        guestBowl.position.set(txp + Math.cos(bAng) * 0.32, alleyFloorY + 0.745, tzp + Math.sin(bAng) * 0.32);
        guestBowl.rotation.y = bAng;
        scene.add(guestBowl);
      }
      var holderCup = new THREE.Mesh(fullChopstickHolderGeo, mats.MAT_WOOD_BAMBOO);
      holderCup.position.set(txp + 0.04, alleyFloorY + 0.745, tzp - 0.05);
      holderCup.rotation.y = tb * 1.2;
      holderCup.castShadow = true;
      scene.add(holderCup);
    }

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

    // 客席16脚＋屋台右外脇の予備丸椅子2脚＝計18脚
    var totalStools = bgTableCoords.length * 4 + 2;
    var stoolSeatsInst = new THREE.InstancedMesh(stoolSeatLathe, mats.MAT_FABRIC_APRON.clone(), totalStools);
    var stoolLegsInst = new THREE.InstancedMesh(stoolWoodFrameGeo, mats.MAT_WOOD_BAMBOO.clone(), totalStools);
    stoolSeatsInst.castShadow = true;
    stoolSeatsInst.receiveShadow = true;
    stoolLegsInst.castShadow = true;
    stoolLegsInst.receiveShadow = true;

    var stIdx = 0;
    for (var tb2 = 0; tb2 < bgTableCoords.length; tb2++) {
      for (var sc = 0; sc < 4; sc++) {
        var jitterAng = Math.sin(tb2 * 3.7 + sc * 2.3) * 0.16;
        var pullDist = 0.88 + Math.cos(tb2 * 5.1 + sc * 1.9) * 0.09;
        var angS = (sc / 4) * Math.PI * 2 + 0.38 + jitterAng;
        var sx = bgTableCoords[tb2][0] + Math.cos(angS) * pullDist;
        var sz = bgTableCoords[tb2][1] + Math.sin(angS) * pullDist;
        dummy.position.set(sx, alleyFloorY, sz);
        dummy.rotation.set(0, -angS + jitterAng * 0.8, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        stoolSeatsInst.setMatrixAt(stIdx, dummy.matrix);
        stoolLegsInst.setMatrixAt(stIdx, dummy.matrix);
        stIdx++;
        queueStaticAO(sx, alleyFloorY + 0.004, sz, 0.25, 0.25);
      }
    }
    // 屋台右外脇の予備丸椅子2脚（x = +5.48, z = -1.92）
    for (var exS = 0; exS < 2; exS++) {
      dummy.position.set(5.48 + exS * 0.04, alleyFloorY + exS * 0.49, -1.92 + exS * 0.03);
      dummy.rotation.set(0, 0.35 + exS * 0.65, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      stoolSeatsInst.setMatrixAt(stIdx, dummy.matrix);
      stoolLegsInst.setMatrixAt(stIdx, dummy.matrix);
      stIdx++;
    }
    queueStaticAO(5.49, alleyFloorY + 0.004, -1.91, 0.28, 0.28);

    stoolSeatsInst.instanceMatrix.needsUpdate = true;
    stoolLegsInst.instanceMatrix.needsUpdate = true;
    scene.add(stoolSeatsInst, stoolLegsInst);

    // 遠景：向かい側屋台列 5棟（x = -7.6, -3.8, +0.3, +4.4, +8.1）＋軒下の淡いアンバー内照カウンター面
    var farStallSpecs = [
      { x: -7.6, z: -11.4, w: 3.3 },
      { x: -3.8, z: -10.9, w: 3.4 },
      { x: 0.3, z: -12.0, w: 3.8 },
      { x: 4.4, z: -11.1, w: 3.5 },
      { x: 8.1, z: -11.7, w: 3.3 }
    ];
    var farWarmGlowMat = new THREE.MeshBasicMaterial({ color: 0xffb664 });
    for (var fs = 0; fs < farStallSpecs.length; fs++) {
      var fsp = farStallSpecs[fs];
      var fGroup = new THREE.Group();
      fGroup.position.set(fsp.x, alleyFloorY, fsp.z);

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
        fs % 2 === 0 ? mats.MAT_FABRIC_NOREN : mats.MAT_FABRIC_APRON
      );
      fAwning.position.set(0, 2.82, 0.20);
      fAwning.rotation.x = 0.26;

      var fInnerGlow = new THREE.Mesh(new THREE.PlaneGeometry(fsp.w * 0.80, 0.72), farWarmGlowMat);
      fInnerGlow.position.set(0, 1.42, -0.25);

      fGroup.add(fCounter, fPostL, fPostR, fAwning, fInnerGlow);
      scene.add(fGroup);
    }

    // ========================================================================
    // 3-C. 厨房中景（構図最適化：コンロ台 x=0.24、銅鍋＆鋳鉄五徳 x=0.66,z=-1.46、竹蒸籠 x=-0.28,z=-1.50）
    // ========================================================================
    var stoveCabinet = new THREE.Mesh(
      createBeveledSlabGeometry(1.96, 0.82, 0.96, 0.04, 0.02, 1.96, 0.96),
      mats.MAT_WALL_BRICK
    );
    stoveCabinet.position.set(0.24, -0.50, -1.48);
    stoveCabinet.castShadow = true;
    stoveCabinet.receiveShadow = true;

    var stoveStoneTop = new THREE.Mesh(
      createBeveledSlabGeometry(2.04, 0.08, 1.02, 0.035, 0.016, 1.4, 1.0),
      mats.MAT_FLOOR_TERRAZZO
    );
    stoveStoneTop.position.set(0.24, -0.07, -1.48);
    stoveStoneTop.castShadow = true;
    stoveStoneTop.receiveShadow = true;
    scene.add(stoveCabinet, stoveStoneTop);
    queueStaticAO(0.24, stallFloorY + 0.004, -1.48, 1.08, 0.58);

    // 鋳鉄五徳（専用砂型鋳鉄マテリアル MAT_METAL_CAST_IRON 適用、リング＋4本爪）
    var trivetParts = [];
    var trivetRingGeo = new THREE.TorusGeometry(0.35, 0.022, 10, 28);
    trivetRingGeo.rotateX(Math.PI * 0.5);
    trivetParts.push(trivetRingGeo);
    for (var tv = 0; tv < 4; tv++) {
      var tvAng = (tv / 4) * Math.PI * 2 + 0.4;
      var claw = createBeveledSlabGeometry(0.11, 0.032, 0.036, 0.008, 0.005, 0.3, 0.3);
      claw.rotateY(-tvAng);
      claw.translate(Math.cos(tvAng) * 0.33, 0.010, Math.sin(tvAng) * 0.33);
      trivetParts.push(claw);
    }
    var trivetMesh = new THREE.Mesh(mergeBufferGeometriesSimple(trivetParts), mats.MAT_METAL_CAST_IRON);
    trivetMesh.position.set(0.66, -0.01, -1.46);
    trivetMesh.castShadow = true;
    scene.add(trivetMesh);

    // 槌目銅製寸胴鍋（位置 (0.66, -0.02, -1.46)：両取っ手 X範囲 0.17〜1.15 で4:3/iPadでも余裕の収まり）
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
    cauldronGroup.position.set(0.66, -0.02, -1.46);

    var cauldronMesh = new THREE.Mesh(new THREE.LatheGeometry(cauldronPts, 44), mats.MAT_METAL_COPPER);
    cauldronMesh.castShadow = true;
    cauldronMesh.receiveShadow = true;
    cauldronGroup.add(cauldronMesh);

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

    var cauldronSoupGroup = createMeniscusSoupAssembly(0.39, mats, chiliSliceMat, null);
    cauldronSoupGroup.position.y = 0.42;
    cauldronGroup.add(cauldronSoupGroup);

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
    queueStaticAO(0.66, -0.025, -1.46, 0.48, 0.48);

    // 竹編み蒸籠2段（段差竹皮タガ付き LatheGeometry(36)、位置 (-0.28, -0.03, -1.50)）
    var seiroGroup = new THREE.Group();
    seiroGroup.position.set(-0.28, -0.03, -1.50);
    var seiroTierLatheGeo = createWovenSeiroTierGeometry(0.238, 0.112);
    for (var sr = 0; sr < 2; sr++) {
      var tierY = sr * 0.112;
      var seiroTier = new THREE.Mesh(seiroTierLatheGeo, mats.MAT_WOOD_BAMBOO);
      seiroTier.position.y = tierY;
      seiroTier.rotation.y = sr * 0.85 + 0.2;
      seiroTier.castShadow = true;
      seiroTier.receiveShadow = true;
      var rimBand = new THREE.Mesh(new THREE.TorusGeometry(0.242, 0.009, 8, 32).rotateX(Math.PI * 0.5), darkFrameWoodMat);
      rimBand.position.y = tierY + 0.104;
      seiroGroup.add(seiroTier, rimBand);
    }
    var lidPts = [
      new THREE.Vector2(0.00, 0.292),
      new THREE.Vector2(0.14, 0.280),
      new THREE.Vector2(0.244, 0.238),
      new THREE.Vector2(0.244, 0.218),
      new THREE.Vector2(0.00, 0.218)
    ];
    var seiroLid = new THREE.Mesh(new THREE.LatheGeometry(lidPts, 36), mats.MAT_WOOD_BAMBOO);
    seiroLid.castShadow = true;
    seiroLid.receiveShadow = true;
    var lidHandle = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.009, 8, 16), mats.MAT_WOOD_BAMBOO);
    lidHandle.position.y = 0.298;
    seiroGroup.add(seiroLid, lidHandle);
    scene.add(seiroGroup);
    queueStaticAO(-0.28, -0.026, -1.50, 0.28, 0.28);

    // 薬味小壺2個（(-0.56, -0.03, -1.18)・(-0.40, -0.03, -1.18)）
    for (var spj = 0; spj < 2; spj++) {
      var spicePot = new THREE.Mesh(jarGeo, spj === 0 ? mats.MAT_CERAMIC_IVORY : mats.MAT_CERAMIC_MAIN_BOWL);
      spicePot.scale.setScalar(0.68);
      spicePot.position.set(-0.56 + spj * 0.16, -0.03, -1.18);
      spicePot.rotation.y = spj * 1.4;
      spicePot.castShadow = true;
      spicePot.receiveShadow = true;
      scene.add(spicePot);
    }

    // ========================================================================
    // 4. カウンター上の各ステーション構築
    // ========================================================================
    var resetStackGroup = new THREE.Group();
    resetStackGroup.position.set(-3.36, counterTopY, 0.42);
    var resetMatMesh = new THREE.Mesh(
      createBeveledSlabGeometry(0.92, 0.025, 0.90, 0.08, 0.01, 0.92, 0.90),
      mats.MAT_FABRIC_MAT
    );
    resetMatMesh.receiveShadow = true;
    resetStackGroup.add(resetMatMesh);

    // 人の手で積まれた自然な水平ズレ (±0.008m) とランダムY回転を持つ空ボウルスタック
    var spareBowls = [];
    for (var sb = 0; sb < 4; sb++) {
      var bClone = createCeramicBowlGroup(mats, false, 0.56, bowlInnerAoMat);
      var jxS = Math.sin(sb * 2.9 + 0.7) * 0.008;
      var jzS = Math.cos(sb * 3.7 + 1.1) * 0.008;
      bClone.position.set(jxS, 0.02 + sb * 0.115, jzS);
      bClone.rotation.y = sb * 1.25 + 0.35;
      bClone.rotation.z = (sb % 2 - 0.5) * 0.018;
      resetStackGroup.add(bClone);
      spareBowls.push(bClone);
    }
    scene.add(resetStackGroup);
    queueStaticAO(-3.36, counterTopY + 0.004, 0.42, 0.55, 0.54);

    var interactivePans = [];
    var stageTransferTargets = [];

    /**
     * バット開口の約80〜86%を満たす大ぶり山盛り陳列（5〜6個、瓦状・ドーム状配置＋バット内接触AO）
     */
    function populatePanIngredients(panGroup, id, panW, panD, stageNumber) {
      // バット内接触影AOデカール（具材が氷とバットに深く沈み込んで見える接地陰影）
      var inPanAoMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(panW * 0.82, panD * 0.78).rotateX(-Math.PI * 0.5),
        panInnerAoMat
      );
      inPanAoMesh.position.y = 0.012;
      inPanAoMesh.userData = { hitKind: 'INGREDIENT_PAN', ingredientId: id, stage: stageNumber };
      panGroup.add(inPanAoMesh);

      var isSixCount =
        id === 'renkon' || id === 'shrimp' || id === 'sliced_meat' || id === 'meatball' || id === 'kinoko';
      var count = isSixCount ? 6 : 5;

      // 5個配置スロット（4隅瓦重ね＋中央冠ドーム）と 6個配置スロット（前後2列×3個の豊かな瓦状山盛り）
      var slots5 = [
        [-0.145, 0.032, -0.088],
        [0.148, 0.035, -0.084],
        [-0.142, 0.040, 0.092],
        [0.146, 0.044, 0.088],
        [0.005, 0.104, 0.008]
      ];
      var slots6 = [
        [-0.175, 0.032, -0.096],
        [0.004, 0.042, -0.102],
        [0.178, 0.034, -0.092],
        [-0.162, 0.056, 0.094],
        [0.012, 0.098, 0.046],
        [0.168, 0.058, 0.090]
      ];

      var widthRatio = panW / 0.65;

      for (var k = 0; k < count; k++) {
        var variantIdx = (k * 2 + id.length) % 3;
        var ing = buildIngredientMesh(id, variantIdx);
        var baseSlot = isSixCount ? slots6[k] : slots5[k];

        var seed1 = Math.sin((k + 1) * 19.37 + id.charCodeAt(0)) * 15731.7;
        var j1 = seed1 - Math.floor(seed1) - 0.5;
        var seed2 = Math.cos((k + 2) * 31.13 + id.charCodeAt(1)) * 24593.3;
        var j2 = seed2 - Math.floor(seed2) - 0.5;

        var sx = baseSlot[0] * widthRatio + j1 * 0.022;
        var sy = baseSlot[1] + Math.abs(j2) * 0.016;
        var sz = baseSlot[2] + j2 * 0.018;
        var rx = 0.18 + j1 * 0.24;
        var ry = k * 1.08 + j2 * 0.45;
        var rz = j2 * 0.22;
        var sc = 1.14 + ((k + id.length) % 3) * 0.06 + (j1 + 0.5) * 0.04; // 1.14 〜 1.30

        if (id === 'renkon') {
          // 斜め 28°〜38° に立て掛けて瓦状に重ね、穴と肉厚断面を正面カメラへ見せる
          rx = 0.56 + j1 * 0.16;
          ry = (k % 3 - 1) * 0.28 + j2 * 0.30;
          rz = (k % 3 - 1) * 0.16 + k * 0.25;
          sy = 0.052 + Math.floor(k / 3) * 0.028 + (k === 4 ? 0.024 : 0);
          sc = 1.14 + (k % 3) * 0.05;
        } else if (id === 'sliced_meat') {
          // 太巻き霜降りロールの渦断面とサシが正面〜斜め上へ美しく並ぶ瓦盛り
          rx = 0.26 + j1 * 0.18;
          ry = (k % 2 === 0 ? 0.32 : -0.28) + j2 * 0.35;
          rz = (k % 3 - 1) * 0.14;
          sy = baseSlot[1] + 0.016;
          sc = 1.14 + (k % 3) * 0.05;
        } else if (id === 'shrimp') {
          // 大ぶりC字むき海老の珊瑚朱と透け尾扇が立体的に絡み合う山盛り
          rx = 0.34 + j1 * 0.22;
          ry = k * 1.12 + 0.4;
          rz = 0.16 + j2 * 0.26;
          sy = baseSlot[1] + 0.018;
          sc = 1.18 + (k % 3) * 0.06;
        } else if (id === 'chukamen' || id === 'harusame') {
          // 大ぶり高密度麺玉・春雨束がバット開口いっぱいに重なる盛り付け
          sx = baseSlot[0] * 0.88 * widthRatio + j1 * 0.018;
          sz = baseSlot[2] * 0.90 + j2 * 0.016;
          sy = baseSlot[1] + 0.014;
          rx = 0.16 + j1 * 0.18;
          ry = k * 1.25;
          rz = j2 * 0.16;
          sc = 1.14 + (k % 3) * 0.04;
        } else if (id === 'qingcai' || id === 'hakusai') {
          sx = baseSlot[0] * 0.92 * widthRatio + j1 * 0.018;
          sy = baseSlot[1] + 0.014;
          rx = 0.24 + j1 * 0.18;
          ry = k * 1.18 + 0.5;
          rz = -0.15 + j2 * 0.20;
          sc = 1.15 + (k % 3) * 0.05;
        } else if (id === 'kinoko') {
          // 十字飾り切りが正面カメラへはっきり見える角度
          rx = 0.28 + j1 * 0.16;
          ry = k * 1.05;
          rz = (k % 3 - 1) * 0.16;
          sy = baseSlot[1] + 0.008;
          sc = 1.14 + (k % 3) * 0.05;
        } else if (id === 'meatball') {
          sy = baseSlot[1] + 0.022;
          sc = 1.16 + (k % 3) * 0.05;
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

    var iceScatterSpecs = [];

    function buildChilledCase(centerX, width, stageNumber, itemIds) {
      var caseGroup = new THREE.Group();
      caseGroup.position.set(centerX, counterTopY, -0.32);

      var frameBase = new THREE.Mesh(
        createBeveledSlabGeometry(width, 0.22, 1.08, 0.05, 0.022, 1.2, 1.0),
        mats.MAT_METAL_STAINLESS
      );
      frameBase.position.y = 0.11;
      frameBase.rotation.x = 0.14;
      frameBase.castShadow = true;
      frameBase.receiveShadow = true;
      caseGroup.add(frameBase);

      // バット開口最大化：横幅 (width - 0.14)/3 (約0.65〜0.67m)、奥行 panD = 0.43m
      var cols = 3;
      var panW = (width - 0.14) / cols;
      var panD = 0.43;
      var panCenters = [];
      for (var pci = 0; pci < itemIds.length; pci++) {
        var r0 = Math.floor(pci / cols);
        var c0 = pci % cols;
        var rc0 = r0 === 1 && itemIds.length === 5 ? 2 : cols;
        panCenters.push({
          x: (c0 - (rc0 - 1) * 0.5) * panW,
          z: (r0 - 0.5) * (panD + 0.044)
        });
      }

      // 48×24分割の起伏付き敷き氷ハイトフィールド曲面
      var iceBed = new THREE.Mesh(
        createUndulatingIceBedGeometry(width - 0.08, 0.98, panCenters, panW - 0.02, panD),
        mats.MAT_LIQUID_CHILLED_ICE
      );
      iceBed.position.set(0, 0.252, 0);
      iceBed.rotation.x = 0.14;
      iceBed.receiveShadow = true;
      caseGroup.add(iceBed);

      // クリア防風ガラスフード（専用 MAT_GLASS_SNEEZEGUARD・レイキャスト対象外）
      var hoodGroup = new THREE.Group();
      var postCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.20, -0.48),
        new THREE.Vector3(0, 0.56, -0.47),
        new THREE.Vector3(0, 0.72, -0.23)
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
      rearCrossBar.position.set(0, 0.56, -0.47);
      var frontLipBar = new THREE.Mesh(topCrossBarGeo, mats.MAT_METAL_STAINLESS);
      frontLipBar.position.set(0, 0.72, -0.23);
      hoodGroup.add(rearCrossBar, frontLipBar);

      var backGlass = new THREE.Mesh(new THREE.PlaneGeometry(width * 0.93, 0.36), mats.MAT_GLASS_SNEEZEGUARD);
      backGlass.position.set(0, 0.38, -0.475);
      var canopyGlass = new THREE.Mesh(new THREE.PlaneGeometry(width * 0.93, 0.28), mats.MAT_GLASS_SNEEZEGUARD);
      canopyGlass.position.set(0, 0.64, -0.35);
      canopyGlass.rotation.x = -0.96;
      hoodGroup.add(backGlass, canopyGlass);
      caseGroup.add(hoodGroup);

      var recessedPanGeo = createRecessedHotelPanGeometry(panW - 0.022, panD, 0.075, 0.020, 0.034);

      for (var i = 0; i < itemIds.length; i++) {
        var id = itemIds[i];
        var localX = panCenters[i].x;
        var localZ = panCenters[i].z;
        var localY = 0.278 - localZ * Math.tan(0.14);

        var panGroup = new THREE.Group();
        panGroup.position.set(localX, localY, localZ);
        panGroup.rotation.x = 0.14;

        var panMesh = new THREE.Mesh(recessedPanGeo, recessedPanMat);
        panMesh.castShadow = true;
        panMesh.receiveShadow = true;
        panMesh.userData = { hitKind: 'INGREDIENT_PAN', ingredientId: id, stage: stageNumber };
        panGroup.add(panMesh);

        populatePanIngredients(panGroup, id, panW, panD, stageNumber);

        caseGroup.add(panGroup);
        interactivePans.push({ id: id, stage: stageNumber, group: panGroup, baseY: localY });
      }

      iceScatterSpecs.push({ centerX: centerX, width: width, panCenters: panCenters, panW: panW, panD: panD });

      // 手前のボウル置きランチョン麻マット（ボウルアンカー -2.15 / +0.15 に完全整合）
      var stationMat = new THREE.Mesh(
        createBeveledSlabGeometry(1.16, 0.022, 0.84, 0.07, 0.01, 1.16, 0.84),
        mats.MAT_FABRIC_MAT
      );
      stationMat.position.set(stageNumber === 2 ? 0.01 : 0, 0.011, 1.04);
      stationMat.receiveShadow = true;
      stationMat.userData = { hitKind: 'STATION_TARGET', targetStage: stageNumber };
      caseGroup.add(stationMat);
      stageTransferTargets.push(stationMat);

      scene.add(caseGroup);
      queueStaticAO(centerX, counterTopY + 0.004, -0.32, width * 0.54, 0.64);
      return { caseGroup: caseGroup, stationMat: stationMat };
    }

    buildChilledCase(-2.15, 2.08, 1, ['qingcai', 'hakusai', 'kinoko', 'renkon', 'tofu']);
    buildChilledCase(0.14, 2.16, 2, ['harusame', 'chukamen', 'sliced_meat', 'meatball', 'shrimp', 'yuba']);

    // 不規則ロックアイス結晶 InstancedMesh（合計360粒＝120粒×3種劈開ジオメトリ、全インスタンス setColorAt #ffffff〜#dff6ff）
    var totalIceCrystals = 360;
    var crystalsPerVariant = 120;
    var iceInstMat = mats.MAT_LIQUID_CHILLED_ICE.clone();
    iceInstMat.name = 'MAT_LIQUID_CHILLED_ICE_INST';
    var tmpIceCol = new THREE.Color();

    for (var iv = 0; iv < 3; iv++) {
      var rockIceGeo = createCleavedRockIceGeometry(iv * 4.3 + 1.2);
      var iceInst = new THREE.InstancedMesh(rockIceGeo, iceInstMat, crystalsPerVariant);
      iceInst.receiveShadow = true;
      for (var ic = 0; ic < crystalsPerVariant; ic++) {
        var globalIdx = iv * crystalsPerVariant + ic;
        var cSpec = iceScatterSpecs[globalIdx >= 180 ? 1 : 0];
        var pList = cSpec.panCenters;
        var anchorPan = pList[globalIdx % pList.length];
        var perimSide = (globalIdx * 7) % 4;
        var along = (((globalIdx * 53) % 100) / 100 - 0.5) * 2.0;
        var jitterOut = 0.94 + ((globalIdx * 29) % 18) * 0.012;
        var lxIce = anchorPan.x + (perimSide < 2 ? along * cSpec.panW * 0.48 : (perimSide === 2 ? -1 : 1) * cSpec.panW * 0.48 * jitterOut);
        var lzIce = anchorPan.z + (perimSide >= 2 ? along * cSpec.panD * 0.48 : (perimSide === 0 ? -1 : 1) * cSpec.panD * 0.48 * jitterOut);
        lxIce = clampVal(lxIce, -cSpec.width * 0.46, cSpec.width * 0.46);
        lzIce = clampVal(lzIce, -0.46, 0.46);

        var wxIce = cSpec.centerX + lxIce;
        var wzIce = -0.32 + lzIce;
        var wyIce = counterTopY + 0.285 - lzIce * Math.tan(0.14) + (globalIdx % 3) * 0.007;

        dummy.position.set(wxIce, wyIce, wzIce);
        dummy.rotation.set(globalIdx * 0.73, globalIdx * 1.19, globalIdx * 0.51);
        dummy.scale.set(0.84 + (globalIdx % 5) * 0.13, 0.62 + (globalIdx % 3) * 0.15, 0.82 + (globalIdx % 4) * 0.12);
        dummy.updateMatrix();
        iceInst.setMatrixAt(ic, dummy.matrix);

        var blueMix = ((globalIdx * 31) % 100) / 100;
        tmpIceCol.setRGB(lerpVal(1.0, 0.875, blueMix), lerpVal(1.0, 0.965, blueMix), 1.0);
        iceInst.setColorAt(ic, tmpIceCol);
      }
      iceInst.instanceMatrix.needsUpdate = true;
      if (iceInst.instanceColor) iceInst.instanceColor.needsUpdate = true;
      scene.add(iceInst);
    }

    // ========================================================================
    // 第3段階：レジ台の真鍮秤・コイントレイ・ベルマウスホッパー＆湾曲コイン樋
    // ========================================================================
    var checkoutGroup = new THREE.Group();
    checkoutGroup.position.set(2.85, counterTopY, 0.45);
    scene.add(checkoutGroup);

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
      var bt3 = bw / 16;
      var br = 0.105 + 0.024 * Math.sin(bt3 * Math.PI * 6);
      bellowsPts.push(new THREE.Vector2(br, bt3 * 0.16));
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

    var footRingAoMat = mats.MAT_CONTACT_AO.clone();
    footRingAoMat.opacity = 0.96;
    footRingAoMat.fog = false;
    footRingAoMat.toneMapped = false;
    footRingAoMat.name = 'MAT_BOWL_FOOT_AO';
    var bowlFootRingAO = new THREE.Mesh(
      new THREE.PlaneGeometry(0.80, 0.80).rotateX(-Math.PI * 0.5),
      footRingAoMat
    );
    bowlFootRingAO.position.y = 0.047;
    bowlCarrierGroup.add(bowlFootRingAO);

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

    var bowlIngredientsGroup = new THREE.Group();
    bowlTiltPivot.add(bowlIngredientsGroup);
    var pieceInterAoGeo = new THREE.PlaneGeometry(0.36, 0.36).rotateX(-Math.PI * 0.5);
    var pieceInterAoMat = mats.MAT_CONTACT_AO.clone();
    pieceInterAoMat.opacity = 0.46;
    pieceInterAoMat.fog = false;
    pieceInterAoMat.toneMapped = false;
    pieceInterAoMat.name = 'MAT_PIECE_STACK_AO';

    var soupSurfaceMesh = createMeniscusSoupAssembly(0.60, mats, chiliSliceMat, { hitKind: 'ACTIVE_BOWL' });
    soupSurfaceMesh.position.y = 0.42;
    soupSurfaceMesh.visible = false;
    bowlTiltPivot.add(soupSurfaceMesh);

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
      new THREE.PlaneGeometry(0.46, 0.46).rotateX(-Math.PI * 0.5),
      mats.MAT_CONTACT_AO
    );
    dropShadowIndicator.visible = false;
    scene.add(dropShadowIndicator);

    var protagonistRig = createProtagonistRig(mats);
    protagonistRig.group.position.set(4.12, -0.28, 1.38);
    protagonistRig.group.rotation.y = -0.52;
    scene.add(protagonistRig.group);
    queueStaticAO(4.12, stallFloorY + 0.005, 1.38, 0.58, 0.58);

    // 静的接触影（AO）InstancedMesh（fog: false 明示設定）
    var staticAoInstMat = mats.MAT_CONTACT_AO.clone();
    staticAoInstMat.fog = false;
    staticAoInstMat.toneMapped = false;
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

    // 湯気パーティクル InstancedMesh（銅鍋の新座標 (0.66, 0.50, -1.46) に完全同期）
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

    // 安全検証：vertexColors: true の全メッシュに color 属性が存在することを保証
    scene.traverse(function (obj) {
      if (obj.isMesh && obj.material && obj.material.vertexColors && obj.geometry && !obj.geometry.attributes.color) {
        fillUniformVertexColor(obj.geometry, 1.0, 1.0, 1.0);
      }
    });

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

    var initFraming = VISUAL_CAMERA_FRAMING.STAGE_1_VEG;
    var initExtraZ = Math.max(0, (1.65 - camera.aspect) * 1.45);
    var smoothCamPos = new THREE.Vector3(
      initFraming.posX,
      initFraming.posY + initExtraZ * 0.16,
      initFraming.posZ + initExtraZ
    );
    var smoothCamLook = new THREE.Vector3(initFraming.lookX, initFraming.lookY, initFraming.lookZ);
    camera.position.copy(smoothCamPos);
    camera.lookAt(smoothCamLook);

    function computePieceLocalTransform(pieceIndex, totalPieces, dropOffsetX, dropOffsetZ, lookupSpec, itemId) {
      var itemSpec = ST.INGREDIENT_CATALOG[itemId];
      var layer = Math.floor(pieceIndex / 4);
      var slotInLayer = pieceIndex % 4;
      var goldenAngle = pieceIndex * 2.39996;
      var baseRingR = Math.min(0.45, (0.11 + slotInLayer * 0.092) * (lookupSpec.crownSpread || 0.8));
      var taper = Math.max(0.34, 1.0 - layer * 0.105);
      var lx = dropOffsetX * 0.54 + Math.cos(goldenAngle) * baseRingR * taper;
      var lz = dropOffsetZ * 0.54 + Math.sin(goldenAngle) * baseRingR * taper;
      var clampR = Math.hypot(lx, lz);
      var maxR = 0.52 * taper + 0.08;
      if (clampR > maxR) {
        lx = (lx / clampR) * maxR;
        lz = (lz / clampR) * maxR;
      }
      var heightBoost = 0.74 + (lookupSpec.heightScale || 0.5) * 0.42;
      var ly = 0.175 + pieceIndex * 0.064 * heightBoost + itemSpec.pieceHeight * 0.25;
      var extraTilt = itemId === 'renkon' ? 0.44 : 0.0;
      return {
        x: lx,
        y: ly,
        z: lz,
        rotX: dropOffsetZ * 0.5 + Math.sin(pieceIndex * 1.7) * 0.18 + extraTilt,
        rotY: goldenAngle,
        rotZ: -dropOffsetX * 0.5 + Math.cos(pieceIndex * 1.3) * 0.18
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

      if (!visualMesh.userData.interAoDisc) {
        var aoDisc = new THREE.Mesh(pieceInterAoGeo, pieceInterAoMat);
        aoDisc.position.y = -0.030;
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
      bowlContactAO.scale.set(1, 1, 1);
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
            var scaleJitter = 1.12 + ((fsmCtx.elements.bowlPile.totalCount * 7) % 5) * 0.02; // 1.12 〜 1.20
            dragMesh.scale.setScalar(scaleJitter);
            dragMesh.position.copy(topHit.point);
            dragMesh.position.y += 0.20;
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
        var pileHoverY = counterTopY + 0.72 + fsmCtx.elements.bowlPile.heightScale * 0.50;
        if (projectToHorizontalPlane(pileHoverY, planeIntersect)) {
          dragState.dragMesh.position.set(planeIntersect.x, pileHoverY, planeIntersect.z);
          dragState.dragMesh.rotation.y += dxPx * 0.015;
          dropShadowIndicator.visible = true;
          dropShadowIndicator.position.set(
            planeIntersect.x,
            counterTopY + 0.54 + fsmCtx.elements.bowlPile.heightScale * 0.38,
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
      camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    });

    // ========================================================================
    // 9. 毎フレーム更新ループ（状態伝播・のれん＆提灯揺れ・湯気・計量皿AOスケール・アスペクト適応カメラ）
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
        var destY = counterTopY + 0.38 + fsmCtx.elements.bowlPile.heightScale * 0.44;
        var destX = bowlPos.x + fItem.offsetX;
        var destZ = bowlPos.z + fItem.offsetZ;
        fItem.mesh.position.x = fItem.startPos.x + (destX - fItem.startPos.x) * t;
        fItem.mesh.position.z = fItem.startPos.z + (destZ - fItem.startPos.z) * t;
        fItem.mesh.position.y =
          fItem.startPos.y + (destY - fItem.startPos.y) * t + Math.sin(t * Math.PI) * 0.56;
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
          var isDreadEnd =
            fsmCtx.currentState === 'STATE_END_EXTREME_TREMOR' || fsmCtx.currentState === 'STATE_END_MID_SHIVER';
          SoundFX.playSoupFinish(isDreadEnd);
        }
      }

      // 3) お椀のスライド追従・沈み込み・過負荷揺れ／横転・計量皿上の接触AOはみ出し防止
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
      bowlContactAO.position.set(
        bowlPos.x,
        onScale ? counterTopY + 0.365 - scaleCompression : counterTopY + 0.005,
        bowlPos.z
      );
      // 丸い真鍮計量皿の上では 0.60 スケールに絞り、皿外の空中へ四角い影が浮き出るバグを解消
      if (onScale) {
        bowlContactAO.scale.set(0.60, 1, 0.60);
      } else {
        bowlContactAO.scale.set(1, 1, 1);
      }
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
        var groundLevel = overCounter ? deb.floorY : stallFloorY + 0.06;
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

      // 5) 会計コインの山のアニメーション更新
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

      // 湯気ビルボード更新（鍋側発生源座標を新位置 (0.66, 0.50, -1.46) に完全同期）
      for (var spi = 0; spi < STEAM_COUNT; spi++) {
        var spRec = steamParticles[spi];
        spRec.phase = (spRec.phase + dtSec * spRec.speed) % 1.0;
        var activeSteam = !spRec.isBowlSteam || soupReady;
        if (!activeSteam) {
          dummy.scale.set(0.0001, 0.0001, 0.0001);
          dummy.position.set(0, -10, 0);
        } else {
          var baseX = spRec.isBowlSteam ? bowlPos.x : 0.66;
          var baseY = spRec.isBowlSteam ? carrierBaseY + 0.58 + fsmCtx.elements.bowlPile.heightScale * 0.36 : 0.50;
          var baseZ = spRec.isBowlSteam ? bowlPos.z : -1.46;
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

      // 7) 非言語誘導ライト＆空ボウルスタック（新座標 (-3.36, 1.15, 0.42) に同期）
      var pulse = 0.5 + 0.5 * Math.sin(timeSec * 4.2);
      if (fsmCtx.currentState === 'STAGE_1_VEG') {
        affordanceGlowLight.position.set(0.15, 1.25, 0.72);
        affordanceGlowLight.intensity = fsmCtx.elements.bowlPile.totalCount > 0 ? 0.55 + pulse * 0.45 : 0.25;
      } else if (fsmCtx.currentState === 'STAGE_2_MEAT_NOODLE') {
        affordanceGlowLight.position.set(2.38, 1.25, 0.56);
        affordanceGlowLight.intensity = fsmCtx.elements.bowlPile.totalCount > 0 ? 0.65 + pulse * 0.55 : 0.22;
      } else if (ST.FSM_STATES[fsmCtx.currentState].isTerminal) {
        affordanceGlowLight.position.set(-3.36, 1.15, 0.42);
        affordanceGlowLight.intensity = 0.75 + pulse * 0.65;
        spareBowls[3].position.y = 0.02 + 3 * 0.115 + pulse * 0.035;
      }

      // 8) 主人公リグ更新
      protagonistRig.update(timeSec, fsmCtx.elements.protagonist, joyPulse);

      // 9) アスペクト適応＆視覚構図補正カメラ追従（非ドラッグ時の左偏りを廃止）
      var preset = VISUAL_CAMERA_FRAMING[fsmCtx.currentState] || ST.FSM_STATES[fsmCtx.currentState].cameraPreset;
      var aspectExtraZ = Math.max(0, (1.65 - camera.aspect) * 1.45);
      var pileTallZoom = Math.min(0.85, fsmCtx.elements.bowlPile.heightScale * 0.22 + (coinVisualList.length > 50 ? 0.38 : 0));

      var baseOffsetX = preset.posX - preset.lookX;
      var baseOffsetY = preset.posY - preset.lookY + pileTallZoom * 0.35 + aspectExtraZ * 0.16;
      var baseOffsetZ = preset.posZ - preset.lookZ + camDollyOffset + pileTallZoom * 0.55 + aspectExtraZ;

      var dragTrackWeight = dragState.mode === 'DRAG_BOWL' ? 0.60 : 0.0;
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
      getColdStartMs: function () { return coldStartMs; },
      projectWorldNDC: function (x, y, z) {
        camera.updateMatrixWorld(true);
        var v = new THREE.Vector3(x, y, z).project(camera);
        return { x: Number(v.x.toFixed(4)), y: Number(v.y.toFixed(4)), z: Number(v.z.toFixed(4)) };
      },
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
 * 【3D品質仕様 完了条件5】全マテリアルと使用マップ（map / normalMap / roughnessMap 等）の対応表
 * シーン内の主要物・背景・キャラクター・エフェクトを構成する全41マテリアルの完全一覧（流用ゼロ）：
 *
 *  1. MAT_FLOOR_TERRAZZO      (屋台内テラゾー土間スラブ・面取り御影石縁石・巾木・石礎盤, 1024×1024) : map, normalMap, roughnessMap
 *  2. MAT_WOOD_WALNUT         (無垢一枚板カウンター天板・笠木・調理棚・レジ筐体・丸卓・木箱, 1024×512) : map, normalMap, roughnessMap
 *  3. MAT_WOOD_BAMBOO         (縦割り竹ルーバー・竹盆・竹箸・竹筒箸立て・竹竿・段差タガ竹蒸籠・丸籠・丸椅子脚, 512×512) : map, normalMap, roughnessMap
 *  4. MAT_WALL_BRICK          (手塗りコテむら漆喰腰壁・コンロ台壁面, 1024×1024) : map, normalMap, roughnessMap
 *  5. MAT_FABRIC_APRON        (主人公の臙脂色織布エプロン・客席丸椅子座面・提灯房飾り・隣屋台庇布, 512×512) : map, normalMap, roughnessMap
 *  6. MAT_FABRIC_TUNIC        (主人公の紺色織布シャツ・カフス袖, 512×512) : map, normalMap, roughnessMap
 *  7. MAT_FABRIC_MAT          (各段階のボウル置き麻織ランチョンマット, 512×512) : map, normalMap, roughnessMap
 *  8. MAT_FABRIC_LANTERN      (軒先・左右外ウィング・夜市路地22灯の竹骨絹和紙シェード［3色揺らぎ］, 512×512) : map, normalMap, roughnessMap, emissiveMap
 *  9. MAT_METAL_STAINLESS     (冷蔵ショーケース枠・凹型具材バット・蛇腹支柱・防風支柱・大お玉, 512×512) : map, normalMap, roughnessMap
 * 10. MAT_METAL_BRASS         (段付きフランジ・真鍮計量皿・コイントレイ・ベルマウスホッパー・湾曲コイン樋・鍋丸環取っ手, 512×512) : map, normalMap, roughnessMap
 * 11. MAT_METAL_GOLD_COIN     (会計で積み上がる面取り金貨コイン InstancedMesh, 512×512) : map, normalMap, roughnessMap
 * 12. MAT_METAL_COPPER        (厨房の丸槌目ディンプル＆火炙り煤け銅製寸胴鍋, 512×512) : map, normalMap, roughnessMap
 * 13. MAT_CERAMIC_MAIN_BOWL   (主役の深紅辰砂釉〜口縁鉄釉垂れ＆高台露胎お椀外面・薬味甕・大水甕, 512×512, MeshPhysicalMaterial clearcoat) : map, normalMap, roughnessMap
 * 14. MAT_CERAMIC_IVORY       (お椀見込み白磁内面・空ボウルスタック・白磁レンゲ・客席小鉢・植木鉢, 512×512, MeshPhysicalMaterial clearcoat) : map, normalMap, roughnessMap
 * 15. MAT_LIQUID_SPICY_SOUP   (メニスカス付き牛骨白湯＆紅油ラー油スープ水面, 512×512, MeshPhysicalMaterial clearcoat) : map, normalMap, roughnessMap
 * 16. MAT_LIQUID_CHILLED_ICE  (48×24起伏敷き氷ベッド・劈開ロックアイス結晶360粒, 512×512, MeshPhysicalMaterial transmission/clearcoat) : map, normalMap, roughnessMap
 * 17. MAT_ORGANIC_LEAF        (青梗菜の翡翠濃緑葉・刻み青ネギ・竹鉢植え緑葉, 512×512, SSS透過 + vertexColors) : map, normalMap, roughnessMap
 * 18. MAT_ORGANIC_STALK       (青梗菜の肉厚瓢箪スプーン白緑茎・きのこ軸と裏ひだ・白ごま粒, 512×512, MeshPhysicalMaterial clearcoat + SSS透過 + vertexColors) : map, normalMap, roughnessMap
 * 19. MAT_ORGANIC_CABBAGE     (白菜の3層高周波フリル縮れ黄緑葉, 512×512, SSS透過 + vertexColors) : map, normalMap, roughnessMap
 * 20. MAT_ORGANIC_MUSHROOM    (深いV字十字飾り切り彫り込み椎茸傘表面, 512×512, SSS透過 + vertexColors) : map, normalMap, roughnessMap
 * 21. MAT_ORGANIC_LOTUS_TOFU  (9節くびれ＆楕円穴あき大判レンコン輪切り表面, 512×512, MeshPhysicalMaterial clearcoat + SSS透過 + vertexColors) : map, normalMap, roughnessMap
 * 22. MAT_ORGANIC_NOODLE_GLASS(18〜22本極細8の字半透明春雨ストランド束, 512×512ネイティブ, MeshPhysicalMaterial transmission/clearcoat + SSS透過 + vertexColors) : map, normalMap, roughnessMap
 * 23. MAT_ORGANIC_NOODLE_GOLD (18〜20本高密度3Dちぢれ黄金中華麺玉, 512×512ネイティブ, MeshPhysicalMaterial clearcoat + SSS透過 + vertexColors) : map, normalMap, roughnessMap
 * 24. MAT_ORGANIC_MEAT        (大判1.35回転スパイラル霜降り薄切りロール肉, 512×512ネイティブ, MeshPhysicalMaterial clearcoat + SSS透過 + vertexColors) : map, normalMap, roughnessMap
 * 25. MAT_ORGANIC_MEATBALL    (立体刻み青ネギ入り粗挽き手ごね肉団子, 512×512, MeshPhysicalMaterial clearcoat + SSS透過 + vertexColors) : map, normalMap, roughnessMap
 * 26. MAT_ORGANIC_SHRIMP      (深い6節腹節リング＆解剖学2D珊瑚朱斑点C字むきエビ胴体, 512×512ネイティブ, MeshPhysicalMaterial transmission/clearcoat + SSS透過 + vertexColors) : map, normalMap, roughnessMap
 * 27. MAT_ORGANIC_YUBA        (4段アコーディオン蛇腹折り湯葉シート＆帯, 512×512, SSS透過 + vertexColors) : map, normalMap, roughnessMap
 * 28. MAT_PROTAGONIST_SKIN    (主人公の頭部・首・耳・鼻・ミトン手肌［暖色⇔青ざめ色調補間］, 512×512) : map, normalMap, roughnessMap
 * 29. MAT_PROTAGONIST_HAIR    (主人公の髪・立体前髪房・眉・瞳・口専用, 512×512) : map, normalMap, roughnessMap
 * 30. MAT_PROTAGONIST_EYE_WHITE(主人公の白目・冷や汗水滴粒, 256×256, MeshPhysicalMaterial clearcoat) : normalMap, roughnessMap
 * 31. MAT_SKY_GRADIENT        (群青夜空〜夜市地平宵色グラデーション天球ドーム, 512×512) : map
 * 32. MAT_CONTACT_AO          (全接地物・バット内・お椀高台・具材層間の接触影AOデカール［fog:false］, 512×512) : map (RGBA alpha)
 * 33. MAT_STEAM_PUFF          (熱々麻辣湯および槌目銅鍋の湯気雲 InstancedMesh, 512×512) : map (RGBA alpha)
 * 34. MAT_ORGANIC_TOFU        (崩し木綿断面・布目気泡孔付き木綿豆腐専用表面, 512×512, SSS透過 + vertexColors) : map, normalMap, roughnessMap
 * 35. MAT_FABRIC_NOREN        (屋台軒先の6連割れ藍染め麻織のれん・隣屋台＆向かい屋台庇布, 512×512) : map, normalMap, roughnessMap
 * 36. MAT_GLASS_SNEEZEGUARD   (冷蔵ショーケース上部のクリア防風ガラスフード［微細拭き跡ミストのみ］, 256×256, MeshPhysicalMaterial clearcoat) : normalMap, roughnessMap
 * 37. MAT_LINEAR_AO           (カウンター無垢天板オーバーハング直下の帯状接触影AOストリップ［fog:false］, 256×256) : map (RGBA alpha)
 * 38. MAT_ALLEY_FLAGSTONE     (屋台外周〜夜市路地の打ち水濡れ玄武岩・御影石石畳路面, 1024×1024) : map, normalMap, roughnessMap
 * 39. MAT_METAL_CAST_IRON     (厨房五徳・提灯上下口金・左右外灯柱・電球ガーランド用の砂型鋳鉄肌, 512×512) : map, normalMap, roughnessMap
 * 40. MAT_GLASS_AMBER_BOTTLE  (調理棚の琥珀色黒酢ガラス瓶3本専用, 256×256, MeshPhysicalMaterial transmission/clearcoat) : normalMap, roughnessMap
 * 41. MAT_ORGANIC_SHRIMP_TAIL (むき海老の5条放射鰭条リブ付き半透明紅珊瑚尾扇＆スープ輪切り赤唐辛子クローン元, 512×512, MeshPhysicalMaterial transmission/clearcoat + SSS透過 + vertexColors) : map, normalMap, roughnessMap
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
