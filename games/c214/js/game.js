/**
 * game.js
 * Three.js (r128) 全面3D品質刷新版：
 * - PMREMGenerator によるプロシージャル室内IBL環境マップ（金属・エナメル・透明ガラス・布の反射差確立）
 * - 4倍細分化＋外周6リング垂れ下がりスカート一体布メッシュ＆天板・マットレス貫通ゼロ保証
 * - ラプラシアン凹谷AO＋マイクロファイバー・グレージングシーン＋逆光トランスルーセンシー
 * - 全長0.36m・10パーツ精密スカルプト大型スチームアイロン＋動的ティアドロップContact AO
 * - 全高0.285m フレネル透明ガラス製トリガー霧吹きボトル（内部水柱・メニスカス・吸い上げストロー・可動レバー）
 * - 全建築壁・窓枠・化粧梁の遮光シャドウ有効化、朝日キーライト(2.15)・低半球光(0.23)・遠景線形フォグ・入隅AO
 * - 三層サンルーム空間（前景ラタン洗濯カゴ、X脚キルティングアイロン台、ふっくら枕2個＆スローケット付きベッド、
 *   U字折りリネン束、インディゴ織りラグ、壁掛けペグ＆エプロン・真鍮ブラケット灯、非対称観葉植物2種、自然石垣・多房庭木・揺れる洗濯物）
 */
(function () {
  'use strict';

  var STATE_IDS = HeatClothSim.STATE_IDS;

  function clamp(v, a, b) {
    return v < a ? a : (v > b ? b : v);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(e0, e1, x) {
    var t = clamp((x - e0) / ((e1 - e0) || 1e-6), 0, 1);
    return t * t * (3 - 2 * t);
  }

  // BoxGeometry 等の建築部材に実寸ベースの均一UVスケールを適用
  function applyWorldBoxUV(geo, texScaleU, texScaleV) {
    var pos = geo.attributes.position;
    var norm = geo.attributes.normal;
    var uv = geo.attributes.uv;
    if (!pos || !norm || !uv) return geo;
    var su = texScaleU || 1.0;
    var sv = texScaleV || 1.0;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      var nx = Math.abs(norm.getX(i)), ny = Math.abs(norm.getY(i)), nz = Math.abs(norm.getZ(i));
      if (ny >= nx && ny >= nz) {
        uv.setXY(i, x * su, z * sv);
      } else if (nx >= nz) {
        uv.setXY(i, z * su, y * sv);
      } else {
        uv.setXY(i, x * su, y * sv);
      }
    }
    uv.needsUpdate = true;
    return geo;
  }

  // 最上面が厳密に local Y = 0 となる角丸スラブジオメトリ（ベベル厚による意図せぬ上面突出を完全排除）
  function createTopAlignedRoundedSlab(w, d, totalThickness, cornerRadius, bevelSize) {
    var bev = typeof bevelSize === 'number' ? bevelSize : 0.012;
    var hw = Math.max(0.02, w * 0.5 - bev);
    var hd = Math.max(0.02, d * 0.5 - bev);
    var r = Math.min(cornerRadius || Math.min(hw, hd) * 0.18, Math.min(hw, hd) * 0.92);
    var coreDepth = Math.max(0.004, totalThickness - bev * 2);

    var sh = new THREE.Shape();
    sh.moveTo(-hw + r, -hd);
    sh.lineTo(hw - r, -hd);
    sh.quadraticCurveTo(hw, -hd, hw, -hd + r);
    sh.lineTo(hw, hd - r);
    sh.quadraticCurveTo(hw, hd, hw - r, hd);
    sh.lineTo(-hw + r, hd);
    sh.quadraticCurveTo(-hw, hd, -hw, hd - r);
    sh.lineTo(-hw, -hd + r);
    sh.quadraticCurveTo(-hw, -hd, -hw + r, -hd);

    var geo = new THREE.ExtrudeGeometry(sh, {
      depth: coreDepth,
      bevelEnabled: true,
      bevelThickness: bev,
      bevelSize: bev,
      bevelSegments: 5,
      curveSegments: 24
    });
    geo.rotateX(Math.PI / 2);
    geo.computeBoundingBox();
    // 最上面を厳密に local Y = 0.0 に揃える
    geo.translate(0, -geo.boundingBox.max.y, 0);
    // 上面UVを 0..1 に正規化
    var pos = geo.attributes.position;
    var uv = geo.attributes.uv;
    var invW = 1 / Math.max(0.01, w);
    var invD = 1 / Math.max(0.01, d);
    for (var i = 0; i < pos.count; i++) {
      uv.setXY(i, pos.getX(i) * invW + 0.5, pos.getZ(i) * invD + 0.5);
    }
    uv.needsUpdate = true;
    return geo;
  }

  // アイロン台特有の左先端がテーパーで丸まったキルティング天板ジオメトリ（最上面 local Y = 0）
  function createIroningBoardPadGeometry(lenLeft, lenRight, halfDepth, totalThickness, bevelSize) {
    var bev = bevelSize || 0.013;
    var xL = -lenLeft + bev;
    var xR = lenRight - bev;
    var hd = halfDepth - bev;
    var rTail = 0.075;
    var taperStart = xL + 0.34;
    var coreDepth = Math.max(0.006, totalThickness - bev * 2);

    var sh = new THREE.Shape();
    sh.moveTo(taperStart, -hd);
    sh.lineTo(xR - rTail, -hd);
    sh.quadraticCurveTo(xR, -hd, xR, -hd + rTail);
    sh.lineTo(xR, hd - rTail);
    sh.quadraticCurveTo(xR, hd, xR - rTail, hd);
    sh.lineTo(taperStart, hd);
    // 左ノーズの滑らかなアイロン台テーパー曲線
    sh.bezierCurveTo(xL + 0.12, hd * 0.92, xL, hd * 0.42, xL, 0);
    sh.bezierCurveTo(xL, -hd * 0.42, xL + 0.12, -hd * 0.92, taperStart, -hd);

    var geo = new THREE.ExtrudeGeometry(sh, {
      depth: coreDepth,
      bevelEnabled: true,
      bevelThickness: bev,
      bevelSize: bev,
      bevelSegments: 5,
      curveSegments: 32
    });
    geo.rotateX(Math.PI / 2);
    geo.computeBoundingBox();
    geo.translate(0, -geo.boundingBox.max.y, 0);

    var pos = geo.attributes.position;
    var uv = geo.attributes.uv;
    var totalW = lenLeft + lenRight;
    var totalD = halfDepth * 2;
    for (var i = 0; i < pos.count; i++) {
      uv.setXY(i, (pos.getX(i) + lenLeft) / totalW, (pos.getZ(i) + halfDepth) / totalD);
    }
    uv.needsUpdate = true;
    return geo;
  }

  function startGame() {
    var container = document.getElementById('stage-root');
    if (!container || typeof THREE === 'undefined') return;

    var sim = new HeatClothSim({ stageIndex: 0 });
    var audio = new IronAudio();

    // WebGLRenderer 初期化（ACESFilmicToneMapping 露出 1.02・PCFSoftShadowMap）
    var renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if (THREE.sRGBEncoding) {
      renderer.outputEncoding = THREE.sRGBEncoding;
    }
    if (THREE.ACESFilmicToneMapping) {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.02;
    }
    container.appendChild(renderer.domElement);

    // シーン初期化（室内の白濁FogExp2を撤去し、9.5m〜38mの窓外遠景のみ朝靄に溶かす線形Fog）
    var scene = new THREE.Scene();
    scene.background = new THREE.Color(0xc8ddf0);
    scene.fog = new THREE.Fog(0xd9e7f4, 9.5, 38.0);

    // A. プロシージャル室内環境マップ（PMREMGenerator）の構築
    (function setupProceduralIBL() {
      if (!THREE.PMREMGenerator) return;
      var envScene = new THREE.Scene();
      var toDispose = [];

      // 天球ドーム（上空 0x9ec4eb 〜 地平 0xe8dcc8 〜 床下バウンス 0x4d3524）
      var domeGeo = new THREE.SphereGeometry(14, 32, 18);
      var dPos = domeGeo.attributes.position;
      var dCol = new Float32Array(dPos.count * 3);
      var cTop = new THREE.Color(0x9ec4eb);
      var cHor = new THREE.Color(0xe8dcc8);
      var cBot = new THREE.Color(0x4d3524);
      var cTmp = new THREE.Color();
      for (var i = 0; i < dPos.count; i++) {
        var ny = dPos.getY(i) / 14;
        if (ny >= 0) {
          cTmp.copy(cHor).lerp(cTop, Math.pow(ny, 0.75));
        } else {
          cTmp.copy(cHor).lerp(cBot, Math.min(1, -ny * 1.6));
        }
        dCol[i * 3] = cTmp.r;
        dCol[i * 3 + 1] = cTmp.g;
        dCol[i * 3 + 2] = cTmp.b;
      }
      domeGeo.setAttribute('color', new THREE.BufferAttribute(dCol, 3));
      var domeMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide });
      envScene.add(new THREE.Mesh(domeGeo, domeMat));
      toDispose.push(domeGeo, domeMat);

      // 窓方向の高輝度発光パネル (z = -6, y = 2.4, 6m x 4m) ＋ 窓桟の反射コントラスト
      var winGeo = new THREE.PlaneGeometry(6.0, 4.0);
      var winMat = new THREE.MeshBasicMaterial({ color: 0xfff8ea, side: THREE.DoubleSide });
      var winPanel = new THREE.Mesh(winGeo, winMat);
      winPanel.position.set(0.3, 2.4, -6.0);
      envScene.add(winPanel);
      toDispose.push(winGeo, winMat);

      var barMat = new THREE.MeshBasicMaterial({ color: 0x3b2a1e, side: THREE.DoubleSide });
      var vBarGeo = new THREE.PlaneGeometry(0.18, 4.1);
      var vBar = new THREE.Mesh(vBarGeo, barMat);
      vBar.position.set(0.3, 2.4, -5.85);
      envScene.add(vBar);
      var hBarGeo = new THREE.PlaneGeometry(6.1, 0.16);
      var hBar = new THREE.Mesh(hBarGeo, barMat);
      hBar.position.set(0.3, 2.4, -5.85);
      envScene.add(hBar);
      toDispose.push(barMat, vBarGeo, hBarGeo);

      // 反対側室内の暗色壁パネル (0x1c2026)
      var backGeo = new THREE.PlaneGeometry(9.0, 5.5);
      var backMat = new THREE.MeshBasicMaterial({ color: 0x1c2026, side: THREE.DoubleSide });
      var backPanel = new THREE.Mesh(backGeo, backMat);
      backPanel.position.set(0, 2.2, 6.5);
      envScene.add(backPanel);
      toDispose.push(backGeo, backMat);

      // 斜め上方の暖色室内灯パネル (0xffd9a0)
      var lampGeo = new THREE.PlaneGeometry(2.8, 2.2);
      var lampMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0, side: THREE.DoubleSide });
      var lampPanel = new THREE.Mesh(lampGeo, lampMat);
      lampPanel.position.set(-3.4, 4.4, 1.8);
      lampPanel.lookAt(0, 0.8, 0);
      envScene.add(lampPanel);
      toDispose.push(lampGeo, lampMat);

      var pmrem = new THREE.PMREMGenerator(renderer);
      if (pmrem.compileEquirectangularShader) pmrem.compileEquirectangularShader();
      var envRT = pmrem.fromScene(envScene, 0.035);
      scene.environment = envRT.texture;
      renderer.setRenderTarget(null);
      pmrem.dispose();
      for (var d = 0; d < toDispose.length; d++) {
        if (toDispose[d] && toDispose[d].dispose) toDispose[d].dispose();
      }
    })();

    // カメラ初期化 (fov = 46)
    var camera = new THREE.PerspectiveCamera(
      46,
      (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight),
      0.08,
      90
    );

    // 全プロシージャルテクスチャ生成＋最大異方性フィルタリング適用
    var tex = ProceduralTextures.buildAll(THREE);
    ProceduralTextures.applyMaxAnisotropy(renderer, tex);

    // 布マテリアル用のマイクロファイバー・グレージングシーン＆逆光トランスルーセンシー付与
    function attachLinenClothShader(material, sheenStrength, translucencyStrength, shaderKey) {
      material.onBeforeCompile = function (shader) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <tonemapping_fragment>',
          [
            '{',
            '  vec3 vView = normalize( vViewPosition );',
            '  float fresnelSheen = pow( 1.0 - clamp( abs( dot( normal, vView ) ), 0.0, 1.0 ), 3.2 ) * ' + sheenStrength.toFixed(3) + ';',
            '  vec3 backGlow = vec3( 0.0 );',
            '  #if NUM_DIR_LIGHTS > 0',
            '    vec3 sunL = normalize( directionalLights[ 0 ].direction );',
            '    float trans = pow( max( 0.0, dot( -sunL, vView ) ), 2.5 ) * ' + translucencyStrength.toFixed(3) + ';',
            '    backGlow = directionalLights[ 0 ].color * trans * vec3( 1.0, 0.94, 0.84 );',
            '  #endif',
            '  gl_FragColor.rgb += vec3( 0.98, 0.96, 0.92 ) * fresnelSheen + backGlow;',
            '}',
            '#include <tonemapping_fragment>'
          ].join('\n')
        );
      };
      material.customProgramCacheKey = function () {
        return shaderKey;
      };
      return material;
    }

    // ガラス霧吹き用フレネル透過・輪郭リム反射シェーダ（中央 opacity≈0.14、輪郭 opacity≈0.78）
    function attachFresnelClearGlassShader(material, baseAlpha, rimAlpha, shaderKey) {
      material.onBeforeCompile = function (shader) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <tonemapping_fragment>',
          [
            '{',
            '  vec3 vViewG = normalize( vViewPosition );',
            '  float ndv = clamp( abs( dot( normal, vViewG ) ), 0.0, 1.0 );',
            '  float rimF = pow( 1.0 - ndv, 2.6 );',
            '  gl_FragColor.rgb += vec3( 0.94, 0.98, 1.0 ) * ( rimF * 0.34 );',
            '  gl_FragColor.a = clamp( ' + baseAlpha.toFixed(3) + ' + ( ' + (rimAlpha - baseAlpha).toFixed(3) + ' ) * rimF, 0.05, 0.92 );',
            '}',
            '#include <tonemapping_fragment>'
          ].join('\n')
        );
      };
      material.customProgramCacheKey = function () {
        return shaderKey;
      };
      return material;
    }

    // =========================================================================
    // マテリアル定義（異素材完全分離・環境マップ反射最適化）
    // =========================================================================
    var mats = {
      oakWoodFloor: new THREE.MeshStandardMaterial({
        name: 'Mat_SmokedOakFloor',
        map: tex.woodFloor.map,
        bumpMap: tex.woodFloor.bumpMap,
        bumpScale: 0.015,
        roughnessMap: tex.woodFloor.roughnessMap,
        roughness: 0.72,
        metalness: 0.03,
        envMapIntensity: 0.85
      }),
      ironingPadCover: new THREE.MeshStandardMaterial({
        name: 'Mat_QuiltedIroningPad',
        map: tex.ironingPadCover.map,
        bumpMap: tex.ironingPadCover.bumpMap,
        bumpScale: 0.016,
        roughnessMap: tex.ironingPadCover.roughnessMap,
        roughness: 0.90,
        metalness: 0.0,
        envMapIntensity: 0.45
      }),
      darkWalnutTimber: new THREE.MeshStandardMaterial({
        name: 'Mat_DarkWalnutTimber',
        map: tex.timber.map,
        bumpMap: tex.timber.bumpMap,
        bumpScale: 0.010,
        roughnessMap: tex.timber.roughnessMap,
        roughness: 0.50,
        metalness: 0.04,
        envMapIntensity: 0.95
      }),
      ironGripWalnut: new THREE.MeshStandardMaterial({
        name: 'Mat_IronWalnutGrip',
        map: tex.timber.map,
        bumpMap: tex.timber.bumpMap,
        bumpScale: 0.006,
        roughnessMap: tex.timber.roughnessMap,
        color: 0x6e4b34,
        roughness: 0.36,
        metalness: 0.05,
        envMapIntensity: 1.15
      }),
      castIronFrame: new THREE.MeshStandardMaterial({
        name: 'Mat_CharcoalCastIron',
        bumpMap: tex.steelMetal.bumpMap,
        bumpScale: 0.004,
        roughnessMap: tex.steelMetal.roughnessMap,
        color: 0x23272c,
        roughness: 0.46,
        metalness: 0.72,
        envMapIntensity: 1.05
      }),
      linenSmall: attachLinenClothShader(new THREE.MeshStandardMaterial({
        name: 'Mat_LinenSmallSheet',
        map: tex.linenSmall.map,
        bumpMap: tex.linenSmall.bumpMap,
        bumpScale: 0.009,
        roughnessMap: tex.linenSmall.roughnessMap,
        roughness: 0.84,
        metalness: 0.0,
        envMapIntensity: 0.48,
        vertexColors: true,
        side: THREE.DoubleSide
      }), 0.15, 0.10, 'linen_small_v2'),
      linenBed: attachLinenClothShader(new THREE.MeshStandardMaterial({
        name: 'Mat_LinenBedSheet',
        map: tex.linenBed.map,
        bumpMap: tex.linenBed.bumpMap,
        bumpScale: 0.009,
        roughnessMap: tex.linenBed.roughnessMap,
        roughness: 0.82,
        metalness: 0.0,
        envMapIntensity: 0.50,
        vertexColors: true,
        side: THREE.DoubleSide
      }), 0.15, 0.10, 'linen_bed_v2'),
      linenCurtain: attachLinenClothShader(new THREE.MeshStandardMaterial({
        name: 'Mat_LinenCurtain',
        map: tex.linenCurtain.map,
        bumpMap: tex.linenCurtain.bumpMap,
        bumpScale: 0.010,
        roughnessMap: tex.linenCurtain.roughnessMap,
        roughness: 0.80,
        metalness: 0.0,
        envMapIntensity: 0.55,
        vertexColors: true,
        side: THREE.DoubleSide
      }), 0.16, 0.24, 'linen_curtain_v2'),
      mattressTicking: new THREE.MeshStandardMaterial({
        name: 'Mat_MattressLinen',
        map: tex.linenSmall.map,
        bumpMap: tex.linenSmall.bumpMap,
        bumpScale: 0.008,
        roughnessMap: tex.linenSmall.roughnessMap,
        color: 0xe9e2d5,
        roughness: 0.86,
        metalness: 0.0,
        envMapIntensity: 0.45
      }),
      pillowLinen: new THREE.MeshStandardMaterial({
        name: 'Mat_SculptedPillowLinen',
        map: tex.linenSmall.map,
        bumpMap: tex.linenSmall.bumpMap,
        bumpScale: 0.008,
        roughnessMap: tex.linenSmall.roughnessMap,
        color: 0xf4efe6,
        roughness: 0.82,
        metalness: 0.0,
        envMapIntensity: 0.50
      }),
      indigoThrow: new THREE.MeshStandardMaterial({
        name: 'Mat_IndigoWovenThrow',
        map: tex.linenBed.map,
        bumpMap: tex.wovenRug.bumpMap,
        bumpScale: 0.014,
        roughnessMap: tex.wovenRug.roughnessMap,
        color: 0x354c66,
        roughness: 0.88,
        metalness: 0.0,
        envMapIntensity: 0.42,
        side: THREE.DoubleSide
      }),
      soleplateChrome: new THREE.MeshStandardMaterial({
        name: 'Mat_IronSoleplateChrome',
        map: tex.steelMetal.map,
        bumpMap: tex.steelMetal.bumpMap,
        bumpScale: 0.0025,
        roughnessMap: tex.steelMetal.roughnessMap,
        color: 0xeef3f8,
        roughness: 0.11,
        metalness: 0.94,
        envMapIntensity: 1.45
      }),
      ironCobaltEnamel: new THREE.MeshPhysicalMaterial({
        name: 'Mat_IronCobaltEnamel',
        bumpMap: tex.steelMetal.bumpMap,
        bumpScale: 0.0015,
        color: 0x173753,
        roughness: 0.22,
        metalness: 0.42,
        clearcoat: 0.85,
        clearcoatRoughness: 0.12,
        envMapIntensity: 1.35
      }),
      ironTankWindow: new THREE.MeshPhysicalMaterial({
        name: 'Mat_IronWaterWindow',
        color: 0xe4f5fc,
        roughness: 0.08,
        metalness: 0.04,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        transparent: true,
        opacity: 0.38,
        depthWrite: false,
        envMapIntensity: 1.45
      }),
      satinBrass: new THREE.MeshStandardMaterial({
        name: 'Mat_SatinBrassHardware',
        map: tex.brassMetal.map,
        bumpMap: tex.brassMetal.bumpMap,
        bumpScale: 0.005,
        roughnessMap: tex.brassMetal.roughnessMap,
        color: 0xe4b862,
        roughness: 0.28,
        metalness: 0.86,
        envMapIntensity: 1.35
      }),
      ivoryButton: new THREE.MeshPhysicalMaterial({
        name: 'Mat_IvorySwitchCap',
        color: 0xf1eadc,
        roughness: 0.26,
        metalness: 0.02,
        clearcoat: 0.6,
        envMapIntensity: 0.9
      }),
      braidedCord: new THREE.MeshStandardMaterial({
        name: 'Mat_BraidedFabricCord',
        map: tex.wovenRug.map,
        bumpMap: tex.wovenRug.bumpMap,
        bumpScale: 0.008,
        color: 0x2c323a,
        roughness: 0.78,
        metalness: 0.05
      }),
      plasterWall: new THREE.MeshStandardMaterial({
        name: 'Mat_ChalkLimePlaster',
        map: tex.plasterWall.map,
        bumpMap: tex.plasterWall.bumpMap,
        bumpScale: 0.011,
        roughnessMap: tex.plasterWall.roughnessMap,
        color: 0xfaf7f2,
        roughness: 0.92,
        metalness: 0.0,
        envMapIntensity: 0.38
      }),
      paintedBeadboard: new THREE.MeshStandardMaterial({
        name: 'Mat_SlateSageBeadboard',
        map: tex.paintedBeadboard.map,
        bumpMap: tex.paintedBeadboard.bumpMap,
        bumpScale: 0.016,
        roughnessMap: tex.paintedBeadboard.roughnessMap,
        roughness: 0.62,
        metalness: 0.02,
        envMapIntensity: 0.62
      }),
      trimSagePaint: new THREE.MeshStandardMaterial({
        name: 'Mat_PaintedChairRailTrim',
        bumpMap: tex.timber.bumpMap,
        bumpScale: 0.004,
        color: 0x586b67,
        roughness: 0.52,
        metalness: 0.03,
        envMapIntensity: 0.70
      }),
      gardenStone: new THREE.MeshStandardMaterial({
        name: 'Mat_GardenNaturalStone',
        map: tex.stoneWainscot.map,
        bumpMap: tex.stoneWainscot.bumpMap,
        bumpScale: 0.026,
        roughnessMap: tex.stoneWainscot.roughnessMap,
        roughness: 0.88,
        metalness: 0.02,
        envMapIntensity: 0.45
      }),
      wickerRattan: new THREE.MeshStandardMaterial({
        name: 'Mat_WickerRattanBasket',
        map: tex.wickerRattan.map,
        bumpMap: tex.wickerRattan.bumpMap,
        bumpScale: 0.022,
        roughnessMap: tex.wickerRattan.roughnessMap,
        roughness: 0.54,
        metalness: 0.02,
        envMapIntensity: 0.80,
        side: THREE.DoubleSide
      }),
      wovenRug: new THREE.MeshStandardMaterial({
        name: 'Mat_FlatWeaveCottonRug',
        map: tex.wovenRug.map,
        bumpMap: tex.wovenRug.bumpMap,
        bumpScale: 0.015,
        roughnessMap: tex.wovenRug.roughnessMap,
        roughness: 0.90,
        metalness: 0.0,
        envMapIntensity: 0.40
      }),
      carafeGlass: attachFresnelClearGlassShader(new THREE.MeshPhysicalMaterial({
        name: 'Mat_FresnelClearGlassBottle',
        bumpMap: tex.clearGlassDroplets.bumpMap,
        bumpScale: 0.0022,
        roughnessMap: tex.clearGlassDroplets.roughnessMap,
        color: 0xffffff,
        roughness: 0.06,
        metalness: 0.04,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
        envMapIntensity: 1.65
      }), 0.14, 0.78, 'fresnel_glass_bottle_v2'),
      windowPaneGlass: attachFresnelClearGlassShader(new THREE.MeshPhysicalMaterial({
        name: 'Mat_WindowClearGlass',
        bumpMap: tex.clearGlassDroplets.bumpMap,
        bumpScale: 0.0018,
        roughnessMap: tex.clearGlassDroplets.roughnessMap,
        color: 0xffffff,
        roughness: 0.08,
        metalness: 0.04,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
        envMapIntensity: 1.25
      }), 0.06, 0.32, 'fresnel_window_glass_v2'),
      carafeWater: new THREE.MeshPhysicalMaterial({
        name: 'Mat_ClearMistWaterVolume',
        bumpMap: tex.clearGlassDroplets.bumpMap,
        bumpScale: 0.002,
        color: 0xd8f3fa,
        roughness: 0.08,
        metalness: 0.02,
        clearcoat: 0.9,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        envMapIntensity: 1.35
      }),
      dipTubePlastic: new THREE.MeshStandardMaterial({
        name: 'Mat_DipTubeStraw',
        color: 0xf3f8fb,
        roughness: 0.28,
        metalness: 0.0,
        transparent: true,
        opacity: 0.80
      }),
      opalLampShade: new THREE.MeshStandardMaterial({
        name: 'Mat_OpalMilkGlassShade',
        color: 0xfff8ec,
        emissive: 0xffd79a,
        emissiveIntensity: 0.38,
        roughness: 0.32,
        metalness: 0.0,
        side: THREE.DoubleSide
      }),
      ficusLeafInst: new THREE.MeshStandardMaterial({
        name: 'Mat_FicusFoliageInstanced',
        map: tex.leafFoliage.map,
        bumpMap: tex.leafFoliage.bumpMap,
        bumpScale: 0.010,
        roughnessMap: tex.leafFoliage.roughnessMap,
        roughness: 0.38,
        metalness: 0.03,
        envMapIntensity: 0.95,
        side: THREE.DoubleSide
      }),
      fernLeafInst: new THREE.MeshStandardMaterial({
        name: 'Mat_FernFoliageInstanced',
        map: tex.leafFoliage.map,
        bumpMap: tex.leafFoliage.bumpMap,
        bumpScale: 0.008,
        roughnessMap: tex.leafFoliage.roughnessMap,
        roughness: 0.46,
        metalness: 0.02,
        envMapIntensity: 0.80,
        side: THREE.DoubleSide
      }),
      gardenTreeFoliage: new THREE.MeshStandardMaterial({
        name: 'Mat_GardenTreeCanopy',
        map: tex.leafFoliage.map,
        bumpMap: tex.leafFoliage.bumpMap,
        bumpScale: 0.015,
        roughnessMap: tex.leafFoliage.roughnessMap,
        roughness: 0.68,
        metalness: 0.02,
        vertexColors: true
      }),
      terracottaPot: new THREE.MeshStandardMaterial({
        name: 'Mat_TerracottaPot',
        map: tex.terracotta.map,
        bumpMap: tex.terracotta.bumpMap,
        bumpScale: 0.014,
        roughnessMap: tex.terracotta.roughnessMap,
        roughness: 0.84,
        metalness: 0.02,
        envMapIntensity: 0.50,
        side: THREE.DoubleSide
      }),
      siliconeRestPad: new THREE.MeshStandardMaterial({
        name: 'Mat_HeatSiliconePad',
        color: 0x3b4046,
        roughness: 0.76,
        metalness: 0.05
      }),
      meadowEarth: new THREE.MeshStandardMaterial({
        name: 'Mat_OutdoorMeadowEarth',
        map: tex.meadowGround.map,
        bumpMap: tex.meadowGround.bumpMap,
        bumpScale: 0.028,
        roughnessMap: tex.meadowGround.roughnessMap,
        roughness: 0.90,
        metalness: 0.01,
        envMapIntensity: 0.40
      }),
      steamCloud: new THREE.MeshBasicMaterial({
        name: 'Mat_SoftSteamCloudPuff',
        alphaMap: tex.steamPuffAlpha,
        color: 0xfbf9f5,
        transparent: true,
        opacity: 0.30,
        depthWrite: false,
        side: THREE.DoubleSide
      }),
      skyGradient: new THREE.MeshBasicMaterial({
        name: 'Mat_SkyGradientDome',
        vertexColors: true,
        side: THREE.BackSide,
        fog: false
      }),
      sunbeamVolumetric: new THREE.MeshBasicMaterial({
        name: 'Mat_SunbeamVolumetricSoft',
        color: 0xffe4b5,
        vertexColors: true,
        transparent: true,
        opacity: 0.065,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false
      }),
      thermalWarning: new THREE.MeshStandardMaterial({
        name: 'Mat_ThermalWarningGlow',
        map: tex.brassMetal.map,
        roughnessMap: tex.brassMetal.roughnessMap,
        roughness: 0.35,
        metalness: 0.50,
        color: 0xe66b20,
        emissive: 0xc9410c,
        emissiveIntensity: 0.72,
        transparent: true,
        opacity: 0.88
      }),
      contactAO: new THREE.MeshBasicMaterial({
        name: 'Mat_ContactShadowAO',
        map: tex.contactAO,
        transparent: true,
        opacity: 0.76,
        depthWrite: false,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -2
      }),
      ironTeardropAO: new THREE.MeshBasicMaterial({
        name: 'Mat_IronTeardropAO',
        map: tex.teardropAO,
        transparent: true,
        opacity: 0.82,
        depthWrite: false,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -3
      }),
      cornerLinearAO: new THREE.MeshBasicMaterial({
        name: 'Mat_ArchitecturalCornerAO',
        map: tex.linearCornerAO,
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        side: THREE.DoubleSide
      })
    };

    // =========================================================================
    // E. 光・影・明暗幅の抜本刷新（壁の遮光・低角度朝日・引き締まった暗部）
    // =========================================================================
    var hemiLight = new THREE.HemisphereLight(0xd8e8ff, 0x22160e, 0.23);
    scene.add(hemiLight);

    var sunLight = new THREE.DirectionalLight(0xfff0d4, 2.15);
    sunLight.position.set(1.35, 2.75, -5.3);
    sunLight.target.position.set(-0.12, 0.74, 0.28);
    scene.add(sunLight.target);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 1.5;
    sunLight.shadow.camera.far = 13.5;
    sunLight.shadow.camera.left = -3.5;
    sunLight.shadow.camera.right = 3.5;
    sunLight.shadow.camera.top = 3.2;
    sunLight.shadow.camera.bottom = -2.6;
    sunLight.shadow.bias = -0.0003;
    if (sunLight.shadow.normalBias !== undefined) {
      sunLight.shadow.normalBias = 0.012;
    }
    scene.add(sunLight);

    var fillLight = new THREE.DirectionalLight(0xb8d4f0, 0.20);
    fillLight.position.set(-3.0, 2.0, 3.2);
    scene.add(fillLight);

    // 空間の湯気蓄積（蓄積2）および壁ブラケット灯からの柔らかな暖色散乱
    var steamScatterLight = new THREE.PointLight(0xffd29a, 0.20, 6.8);
    steamScatterLight.position.set(-0.4, 2.10, -0.5);
    scene.add(steamScatterLight);

    // 接地Contact AO ＆ 建築入隅リニアAOヘルパー
    function addContactAO(parent, x, y, z, rx, rz, opacityScale) {
      var g = new THREE.PlaneGeometry(rx * 2, rz * 2);
      g.rotateX(-Math.PI / 2);
      var m = mats.contactAO;
      if (typeof opacityScale === 'number' && Math.abs(opacityScale - 1) > 0.01) {
        m = mats.contactAO.clone();
        m.name = 'Mat_ContactShadowAO';
        m.opacity = 0.76 * opacityScale;
      }
      var mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, y, z);
      mesh.renderOrder = 1;
      parent.add(mesh);
      return mesh;
    }

    function addCornerAOStrip(parent, length, width, pos, rotX, rotY, rotZ, opacity) {
      var g = new THREE.PlaneGeometry(length, width);
      var m = mats.cornerLinearAO;
      if (typeof opacity === 'number' && Math.abs(opacity - 0.48) > 0.01) {
        m = mats.cornerLinearAO.clone();
        m.name = 'Mat_ArchitecturalCornerAO';
        m.opacity = opacity;
      }
      var mesh = new THREE.Mesh(g, m);
      mesh.rotation.set(rotX || 0, rotY || 0, rotZ || 0);
      mesh.position.set(pos[0], pos[1], pos[2]);
      mesh.renderOrder = 1;
      parent.add(mesh);
      return mesh;
    }

    // =========================================================================
    // 窓外の朝の庭・自然石積み石垣・多房枝分かれ庭木・朝風に揺れる物干し洗濯布
    // =========================================================================
    var outdoorLaundryMeshes = [];
    (function buildSkyAndOutdoorGarden() {
      var skyGeo = new THREE.SphereGeometry(44, 32, 24);
      var pos = skyGeo.attributes.position;
      var cols = new Float32Array(pos.count * 3);
      var cZenith = new THREE.Color(0x3b73b4);
      var cMid = new THREE.Color(0x8bbde0);
      var cHorizon = new THREE.Color(0xf2e4cf);
      var tmp = new THREE.Color();

      for (var i = 0; i < pos.count; i++) {
        var ny = clamp((pos.getY(i) + 4) / 38, 0, 1);
        if (ny < 0.32) {
          tmp.copy(cHorizon).lerp(cMid, ny / 0.32);
        } else {
          tmp.copy(cMid).lerp(cZenith, (ny - 0.32) / 0.68);
        }
        cols[i * 3] = tmp.r;
        cols[i * 3 + 1] = tmp.g;
        cols[i * 3 + 2] = tmp.b;
      }
      skyGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      scene.add(new THREE.Mesh(skyGeo, mats.skyGradient));

      // 窓外の芝生庭と緩やかな朝靄の丘陵
      var groundGeo = new THREE.PlaneGeometry(56, 46, 32, 24);
      groundGeo.rotateX(-Math.PI / 2);
      var gPos = groundGeo.attributes.position;
      for (var k = 0; k < gPos.count; k++) {
        var gx = gPos.getX(k);
        var gz = gPos.getZ(k);
        var dist = Math.max(0, -gz + 16);
        var hill = Math.sin(gx * 0.14 + 0.5) * Math.cos(gz * 0.12) * 0.75 * smoothstep(4, 18, dist);
        gPos.setY(k, -0.04 + hill);
      }
      groundGeo.computeVertexNormals();
      var outdoorGround = new THREE.Mesh(groundGeo, mats.meadowEarth);
      outdoorGround.position.set(0, 0, -22);
      outdoorGround.receiveShadow = true;
      scene.add(outdoorGround);

      // 自然石積みガーデンウォール（横倒し円柱を全廃：凹凸壁面＋張り出し笠木石、高さ 0.62m）
      var gardenWallGroup = new THREE.Group();
      gardenWallGroup.position.set(0.1, 0, -6.3);
      scene.add(gardenWallGroup);

      var wallBodyGeo = new THREE.BoxGeometry(7.6, 0.54, 0.36, 28, 4, 2);
      var wbPos = wallBodyGeo.attributes.position;
      for (var wi = 0; wi < wbPos.count; wi++) {
        var wx = wbPos.getX(wi), wy = wbPos.getY(wi), wz = wbPos.getZ(wi);
        var undul = Math.sin(wx * 3.7 + wy * 5.2) * 0.022 + Math.cos(wx * 7.3) * 0.014;
        wbPos.setXYZ(wi, wx, wy + Math.sin(wx * 1.9) * 0.008, wz + (wz > 0 ? undul : -undul));
      }
      wallBodyGeo.computeVertexNormals();
      applyWorldBoxUV(wallBodyGeo, 0.55, 0.9);
      var wallBody = new THREE.Mesh(wallBodyGeo, mats.gardenStone);
      wallBody.position.y = 0.27;
      wallBody.castShadow = true;
      wallBody.receiveShadow = true;
      gardenWallGroup.add(wallBody);

      // 不揃いな笠木石（コーピングストーン）11枚
      for (var cs = 0; cs < 11; cs++) {
        var cw = 0.64 + ((cs * 37) % 5) * 0.02;
        var capGeo = createTopAlignedRoundedSlab(cw, 0.43 + ((cs & 1) * 0.02), 0.085, 0.03, 0.014);
        var cap = new THREE.Mesh(capGeo, mats.gardenStone);
        cap.position.set(-3.4 + cs * 0.68, 0.62 + ((cs % 3) - 1) * 0.006, 0);
        cap.rotation.y = ((cs % 3) - 1) * 0.02;
        cap.castShadow = true;
        cap.receiveShadow = true;
        gardenWallGroup.add(cap);
      }

      // 庭木4本（ロリポップ単一球体を全廃：枝分かれ樹幹＋1本あたり5房の非球体葉塊クラスタ）
      var treeSpecs = [
        { x: -2.9, z: -8.2, h: 1.45, tint: [0.88, 1.04, 0.78] },
        { x: 2.65, z: -8.9, h: 1.62, tint: [0.76, 0.96, 0.80] },
        { x: -0.55, z: -12.8, h: 2.05, tint: [0.84, 1.00, 0.84] },
        { x: 4.6, z: -12.2, h: 1.85, tint: [0.94, 1.02, 0.74] }
      ];
      var clusterOffsets = [
        [0, 0.25, 0, 1.0, 0.76, 0.92],
        [-0.52, -0.05, 0.24, 0.78, 0.66, 0.80],
        [0.54, 0.04, -0.18, 0.82, 0.68, 0.76],
        [-0.20, 0.42, -0.32, 0.74, 0.64, 0.74],
        [0.24, -0.14, 0.40, 0.72, 0.60, 0.76]
      ];

      for (var t = 0; t < treeSpecs.length; t++) {
        var ts = treeSpecs[t];
        var tGroup = new THREE.Group();
        tGroup.position.set(ts.x, 0, ts.z);
        scene.add(tGroup);

        // 主幹＋二股枝（TubeGeometry）
        var trunkCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, -0.04, 0),
          new THREE.Vector3(0.05 * (t & 1 ? 1 : -1), ts.h * 0.55, 0.03),
          new THREE.Vector3(-0.08, ts.h * 1.18, -0.04)
        ]);
        var trunkMesh = new THREE.Mesh(new THREE.TubeGeometry(trunkCurve, 14, 0.11 * (ts.h / 1.5), 10, false), mats.darkWalnutTimber);
        trunkMesh.castShadow = true;
        tGroup.add(trunkMesh);

        for (var br = 0; br < 2; br++) {
          var sgn = br === 0 ? -1 : 1;
          var bCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(0, ts.h * 0.72, 0),
            new THREE.Vector3(sgn * 0.28 * ts.h * 0.6, ts.h * 1.05, sgn * 0.12),
            new THREE.Vector3(sgn * 0.48 * ts.h * 0.6, ts.h * 1.32, sgn * 0.20)
          ]);
          var bMesh = new THREE.Mesh(new THREE.TubeGeometry(bCurve, 10, 0.055 * (ts.h / 1.5), 8, false), mats.darkWalnutTimber);
          tGroup.add(bMesh);
        }

        // 5房の有機スカルプト葉塊クラスタ
        for (var cl = 0; cl < clusterOffsets.length; cl++) {
          var co = clusterOffsets[cl];
          var cGeo = new THREE.IcosahedronGeometry(0.66 * ts.h * 0.65, 2);
          var cp = cGeo.attributes.position;
          var cc = new Float32Array(cp.count * 3);
          for (var vi = 0; vi < cp.count; vi++) {
            var vx = cp.getX(vi), vy = cp.getY(vi), vz = cp.getZ(vi);
            var bumpN = 1.0 + 0.16 * Math.sin(vx * 4.5 + cl * 1.7) * Math.cos(vz * 4.1 + t);
            cp.setXYZ(vi, vx * co[3] * bumpN, vy * co[4] * bumpN, vz * co[5] * bumpN);
            var sunLit = 0.78 + 0.28 * clamp((vy + vx * 0.4) / (0.7 * ts.h), -0.4, 1.0);
            cc[vi * 3] = clamp(ts.tint[0] * sunLit, 0, 1);
            cc[vi * 3 + 1] = clamp(ts.tint[1] * sunLit, 0, 1);
            cc[vi * 3 + 2] = clamp(ts.tint[2] * sunLit, 0, 1);
          }
          cGeo.setAttribute('color', new THREE.BufferAttribute(cc, 3));
          cGeo.computeVertexNormals();
          var crownPart = new THREE.Mesh(cGeo, mats.gardenTreeFoliage);
          crownPart.position.set(co[0] * ts.h * 0.65, ts.h * 1.38 + co[1] * ts.h * 0.55, co[2] * ts.h * 0.65);
          tGroup.add(crownPart);
        }
      }

      // 中庭の物干しロープと朝風で微かに揺れる白い洗濯布3枚（z = -5.15m）
      var lineY = 1.84;
      var postX = [-2.25, 2.05];
      for (var px = 0; px < 2; px++) {
        var post = new THREE.Mesh(createTopAlignedRoundedSlab(0.09, 0.09, lineY + 0.16, 0.02, 0.01), mats.darkWalnutTimber);
        post.position.set(postX[px], lineY + 0.12, -5.15);
        scene.add(post);
      }
      var ropePts = [];
      for (var rp = 0; rp <= 16; rp++) {
        var rt = rp / 16;
        var sag = Math.sin(rt * Math.PI) * 0.11;
        ropePts.push(new THREE.Vector3(lerp(postX[0], postX[1], rt), lineY - sag, -5.15));
      }
      var ropeCurve = new THREE.CatmullRomCurve3(ropePts);
      scene.add(new THREE.Mesh(new THREE.TubeGeometry(ropeCurve, 24, 0.006, 8, false), mats.braidedCord));

      var laundrySpecs = [
        { t: 0.24, w: 0.78, h: 0.92, mat: mats.pillowLinen, phase: 0.0 },
        { t: 0.50, w: 0.92, h: 1.06, mat: mats.mattressTicking, phase: 1.8 },
        { t: 0.76, w: 0.66, h: 0.80, mat: mats.pillowLinen, phase: 3.4 }
      ];
      for (var ls = 0; ls < laundrySpecs.length; ls++) {
        var sp = laundrySpecs[ls];
        var anchor = ropeCurve.getPointAt(sp.t);
        var lGeo = new THREE.PlaneGeometry(sp.w, sp.h, 12, 14);
        // 上端を y=0 に置いてロープから下垂させる
        lGeo.translate(0, -sp.h * 0.5, 0);
        var lMat = sp.mat.clone();
        lMat.side = THREE.DoubleSide;
        var lMesh = new THREE.Mesh(lGeo, lMat);
        lMesh.position.copy(anchor);
        scene.add(lMesh);

        // 木製洗濯ばさみ2個
        for (var pin = -1; pin <= 1; pin += 2) {
          var peg = new THREE.Mesh(createTopAlignedRoundedSlab(0.022, 0.024, 0.065, 0.005, 0.004), mats.darkWalnutTimber);
          peg.position.set(anchor.x + pin * sp.w * 0.36, anchor.y + 0.03, anchor.z);
          scene.add(peg);
        }

        outdoorLaundryMeshes.push({
          mesh: lMesh,
          basePos: lGeo.attributes.position.array.slice(),
          height: sp.h,
          phase: sp.phase
        });
      }
    })();

    function updateOutdoorLaundryBreeze(elapsed) {
      for (var i = 0; i < outdoorLaundryMeshes.length; i++) {
        var item = outdoorLaundryMeshes[i];
        var pos = item.mesh.geometry.attributes.position;
        var base = item.basePos;
        for (var v = 0; v < pos.count; v++) {
          var bx = base[v * 3];
          var by = base[v * 3 + 1];
          var dropFrac = clamp(-by / item.height, 0, 1);
          var breeze = Math.sin(elapsed * 1.65 + item.phase + bx * 2.6 - dropFrac * 1.8) * 0.075 * Math.pow(dropFrac, 1.35)
                     + Math.cos(elapsed * 0.9 + item.phase * 1.3) * 0.045 * dropFrac;
          pos.setZ(v, breeze);
        }
        pos.needsUpdate = true;
        item.mesh.geometry.computeVertexNormals();
      }
    }

    // =========================================================================
    // 室内建築（スモークドオーク床・スレートセージ塗装ビーズボード腰壁・石灰砂漆喰上壁・化粧梁3本・木製格子窓・入隅AO）
    // =========================================================================
    var roomGroup = new THREE.Group();
    scene.add(roomGroup);

    (function buildSunroomArchitecture() {
      // 床 (8.4m x 7.6m)
      var floorGeo = new THREE.PlaneGeometry(8.4, 7.6);
      floorGeo.rotateX(-Math.PI / 2);
      var floor = new THREE.Mesh(floorGeo, mats.oakWoodFloor);
      floor.receiveShadow = true;
      roomGroup.add(floor);

      // 壁メッシュ作成ヘルパー（castShadow = true / receiveShadow = true 必須有効化）
      function addWallBox(w, h, d, x, y, z, mat, uvScaleX, uvScaleY) {
        var g = new THREE.BoxGeometry(w, h, d);
        applyWorldBoxUV(g, uvScaleX || 0.42, uvScaleY || 0.42);
        var m = new THREE.Mesh(g, mat);
        m.position.set(x, y, z);
        m.castShadow = true;
        m.receiveShadow = true;
        roomGroup.add(m);
        return m;
      }

      // 奥壁（Z = -2.15）：窓開口 X ∈ [-1.54, +1.54], Y ∈ [0.92, 2.94]
      // 1. 塗装ビーズボード腰壁（高さ 0.92m）
      addWallBox(8.4, 0.92, 0.26, 0, 0.46, -2.15, mats.paintedBeadboard, 0.42, 1.08);
      // 2. 上部石灰砂漆喰壁（左右袖壁＋鴨居上壁）
      addWallBox(2.66, 2.72, 0.24, -2.87, 2.28, -2.15, mats.plasterWall, 0.36, 0.36);
      addWallBox(2.66, 2.72, 0.24, 2.87, 2.28, -2.15, mats.plasterWall, 0.36, 0.36);
      addWallBox(3.08, 0.70, 0.24, 0, 3.29, -2.15, mats.plasterWall, 0.36, 0.36);

      // 左右側壁（X = ±4.1, Z = -2.28..+5.32）
      addWallBox(0.26, 0.92, 7.6, -4.1, 0.46, 1.52, mats.paintedBeadboard, 0.42, 1.08);
      addWallBox(0.24, 2.72, 7.6, -4.1, 2.28, 1.52, mats.plasterWall, 0.36, 0.36);
      addWallBox(0.26, 0.92, 7.6, 4.1, 0.46, 1.52, mats.paintedBeadboard, 0.42, 1.08);
      addWallBox(0.24, 2.72, 7.6, 4.1, 2.28, 1.52, mats.plasterWall, 0.36, 0.36);

      // 天井遮光スラブ（窓からのみ直射光が入り、室内に明確な明暗コントラストを生む）
      addWallBox(8.6, 0.22, 7.8, 0, 3.66, 1.52, mats.plasterWall, 0.3, 0.3);

      // 段付きチェアレール（腰見切り縁 Y = 0.92m）＆ 巾木（ベースボード 高さ 0.09m）
      // 奥壁見切り＆巾木
      var chairRailBack = new THREE.Mesh(createTopAlignedRoundedSlab(8.3, 0.31, 0.042, 0.01, 0.008), mats.trimSagePaint);
      chairRailBack.position.set(0, 0.935, -2.13);
      chairRailBack.castShadow = true;
      chairRailBack.receiveShadow = true;
      roomGroup.add(chairRailBack);

      var baseBack = new THREE.Mesh(createTopAlignedRoundedSlab(8.3, 0.29, 0.09, 0.008, 0.007), mats.trimSagePaint);
      baseBack.position.set(0, 0.09, -2.13);
      baseBack.receiveShadow = true;
      roomGroup.add(baseBack);

      // 左右壁の見切り＆巾木
      for (var s = -1; s <= 1; s += 2) {
        var crSide = new THREE.Mesh(createTopAlignedRoundedSlab(0.30, 7.55, 0.042, 0.01, 0.008), mats.trimSagePaint);
        crSide.position.set(s * 4.08, 0.935, 1.52);
        crSide.castShadow = true;
        crSide.receiveShadow = true;
        roomGroup.add(crSide);

        var bbSide = new THREE.Mesh(createTopAlignedRoundedSlab(0.29, 7.55, 0.09, 0.008, 0.007), mats.trimSagePaint);
        bbSide.position.set(s * 4.08, 0.09, 1.52);
        bbSide.receiveShadow = true;
        roomGroup.add(bbSide);
      }

      // 窓上部のダークウォールナット化粧まぐさ梁＆サンルーム勾配垂木5本（開始画面上端を引き締める暗部建築要素）
      var eaveBeam = new THREE.Mesh(createTopAlignedRoundedSlab(8.16, 0.22, 0.16, 0.016, 0.010), mats.darkWalnutTimber);
      eaveBeam.position.set(0, 2.34, -1.99);
      eaveBeam.castShadow = true;
      eaveBeam.receiveShadow = true;
      roomGroup.add(eaveBeam);

      var rafterXs = [-3.1, -1.62, 0.0, 1.62, 3.1];
      for (var rfi = 0; rfi < rafterXs.length; rfi++) {
        var rCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(rafterXs[rfi], 2.30, -1.98),
          new THREE.Vector3(rafterXs[rfi], 2.78, -0.75),
          new THREE.Vector3(rafterXs[rfi], 3.36, 0.45)
        ]);
        var rafter = new THREE.Mesh(new THREE.TubeGeometry(rCurve, 12, 0.048, 8, false), mats.darkWalnutTimber);
        rafter.scale.set(0.85, 1.0, 1.0);
        rafter.castShadow = true;
        roomGroup.add(rafter);
      }

      // 天井を渡るダークウォールナット化粧梁3本 (Z = -1.5, 0.0, +1.5, Y = 3.38m) ＋ 持ち送り肘木
      var beamZs = [-1.5, 0.0, 1.5];
      for (var bi = 0; bi < beamZs.length; bi++) {
        var bz = beamZs[bi];
        var beamGeo = createTopAlignedRoundedSlab(8.16, 0.19, 0.22, 0.018, 0.012);
        var beam = new THREE.Mesh(beamGeo, mats.darkWalnutTimber);
        beam.position.set(0, 3.55, bz);
        beam.castShadow = true;
        beam.receiveShadow = true;
        roomGroup.add(beam);

        for (var bs = -1; bs <= 1; bs += 2) {
          var corbel = new THREE.Mesh(createTopAlignedRoundedSlab(0.34, 0.22, 0.15, 0.02, 0.012), mats.darkWalnutTimber);
          corbel.position.set(bs * 3.84, 3.34, bz);
          corbel.castShadow = true;
          roomGroup.add(corbel);
        }
      }

      // 額縁ケーシングと角面取り組子桟を持つ両開き木製ガラス窓（生の円柱桟を全廃）
      var windowSill = new THREE.Mesh(createTopAlignedRoundedSlab(3.36, 0.36, 0.058, 0.022, 0.012), mats.darkWalnutTimber);
      windowSill.position.set(0, 0.955, -2.06);
      windowSill.castShadow = true;
      windowSill.receiveShadow = true;
      roomGroup.add(windowSill);

      // 窓上額縁（ヘッドケーシング）と左右縦額縁
      var headCasing = new THREE.Mesh(createTopAlignedRoundedSlab(3.34, 0.30, 0.095, 0.016, 0.010), mats.darkWalnutTimber);
      headCasing.position.set(0, 3.01, -2.11);
      headCasing.castShadow = true;
      headCasing.receiveShadow = true;
      roomGroup.add(headCasing);

      var jambXs = [-1.56, 0.0, 1.56];
      for (var jx = 0; jx < jambXs.length; jx++) {
        var isCenterStile = (jx === 1);
        var wStile = isCenterStile ? 0.088 : 0.105;
        var stile = new THREE.Mesh(createTopAlignedRoundedSlab(wStile, isCenterStile ? 0.11 : 0.28, 2.02, 0.012, 0.008), mats.darkWalnutTimber);
        stile.position.set(jambXs[jx], 2.94, -2.10);
        stile.castShadow = true;
        stile.receiveShadow = true;
        roomGroup.add(stile);
      }

      // 両開きサッシ内の細角面取り組子桟（左右各扉に縦1本・横2段）
      var subVertXs = [-0.78, 0.78];
      for (var sv = 0; sv < subVertXs.length; sv++) {
        var muntinV = new THREE.Mesh(createTopAlignedRoundedSlab(0.036, 0.052, 1.98, 0.006, 0.005), mats.darkWalnutTimber);
        muntinV.position.set(subVertXs[sv], 2.93, -2.09);
        muntinV.castShadow = true;
        roomGroup.add(muntinV);
      }
      var subHorizYs = [1.60, 2.27, 2.93];
      for (var sh = 0; sh < subHorizYs.length; sh++) {
        var isTopFrame = (sh === 2);
        var muntinH = new THREE.Mesh(createTopAlignedRoundedSlab(3.06, isTopFrame ? 0.09 : 0.052, isTopFrame ? 0.065 : 0.036, 0.006, 0.005), mats.darkWalnutTimber);
        muntinH.position.set(0, subHorizYs[sh], -2.09);
        muntinH.castShadow = true;
        roomGroup.add(muntinH);
      }

      // 中央召し合わせの真鍮クレモン錠ハンドル
      var latchPlate = new THREE.Mesh(createTopAlignedRoundedSlab(0.032, 0.035, 0.15, 0.008, 0.004), mats.satinBrass);
      latchPlate.position.set(0, 1.88, -2.03);
      roomGroup.add(latchPlate);
      var latchHandleCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 1.82, -2.01),
        new THREE.Vector3(0.015, 1.78, -1.97),
        new THREE.Vector3(0.018, 1.71, -1.965)
      ]);
      roomGroup.add(new THREE.Mesh(new THREE.TubeGeometry(latchHandleCurve, 12, 0.007, 8, false), mats.satinBrass));

      // 透明窓ガラス面（castShadow=false で朝日を遮らず、フレネル反射のみ付与）
      var glassPane = new THREE.Mesh(new THREE.PlaneGeometry(3.02, 1.98), mats.windowPaneGlass);
      glassPane.position.set(0, 1.93, -2.10);
      roomGroup.add(glassPane);

      // 壁と床の入隅全周＋壁同士の縦入隅ソフトAOグラデーション帯（幅 0.28m, opacity: 0.48）
      // 奥壁×床
      addCornerAOStrip(roomGroup, 8.2, 0.28, [0, 0.002, -1.88], -Math.PI / 2, 0, 0, 0.50);
      addCornerAOStrip(roomGroup, 8.2, 0.24, [0, 0.12, -2.015], 0, 0, 0, 0.36);
      // 左壁×床
      addCornerAOStrip(roomGroup, 7.5, 0.28, [-3.83, 0.002, 1.52], -Math.PI / 2, 0, -Math.PI / 2, 0.52);
      addCornerAOStrip(roomGroup, 7.5, 0.24, [-3.965, 0.12, 1.52], 0, Math.PI / 2, 0, 0.36);
      // 右壁×床
      addCornerAOStrip(roomGroup, 7.5, 0.28, [3.83, 0.002, 1.52], -Math.PI / 2, 0, Math.PI / 2, 0.52);
      addCornerAOStrip(roomGroup, 7.5, 0.24, [3.965, 0.12, 1.52], 0, -Math.PI / 2, 0, 0.36);
      // 左右奥の縦入隅（壁×壁）
      addCornerAOStrip(roomGroup, 3.5, 0.28, [-3.83, 1.78, -2.015], 0, 0, -Math.PI / 2, 0.46);
      addCornerAOStrip(roomGroup, 3.5, 0.28, [-3.965, 1.78, -1.88], 0, Math.PI / 2, Math.PI / 2, 0.46);
      addCornerAOStrip(roomGroup, 3.5, 0.28, [3.83, 1.78, -2.015], 0, 0, Math.PI / 2, 0.46);
      addCornerAOStrip(roomGroup, 3.5, 0.28, [3.965, 1.78, -1.88], 0, -Math.PI / 2, -Math.PI / 2, 0.46);
    })();

    // =========================================================================
    // 生活の手がかり小物：壁掛けペグレール（ハンガー2本＋ドレープリネンエプロン）＆ 真鍮ブラケット灯 ＆ 織りラグ ＆ 前景ラタン洗濯カゴ
    // =========================================================================
    (function buildSunroomDomesticProps() {
      // 1. 床の平織りコットンラグ（アイロン台とベッドの足元を繋ぐ x=0.35, y=0.003, z=0.38, 2.2m x 1.45m＋両端フリンジ房）
      var rugGroup = new THREE.Group();
      rugGroup.position.set(0.35, 0, 0.38);
      scene.add(rugGroup);

      var rugGeo = createTopAlignedRoundedSlab(2.20, 1.45, 0.0055, 0.025, 0.0025);
      var rugMesh = new THREE.Mesh(rugGeo, mats.wovenRug);
      rugMesh.position.y = 0.0055;
      rugMesh.receiveShadow = true;
      rugGroup.add(rugMesh);

      // 両端のフリンジ房装飾（InstancedMesh 38束×2端 = 76束、専用マテリアル）
      var tasselCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.004, 0),
        new THREE.Vector3(0.026, 0.003, 0.003),
        new THREE.Vector3(0.052, 0.0015, -0.002)
      ]);
      var tasselGeo = new THREE.TubeGeometry(tasselCurve, 6, 0.0045, 6, false);
      var tasselMat = mats.pillowLinen.clone();
      tasselMat.name = 'Mat_RugFringeInstanced';
      var fringeCount = 72;
      var instFringe = new THREE.InstancedMesh(tasselGeo, tasselMat, fringeCount);
      instFringe.receiveShadow = true;
      var fDummy = new THREE.Object3D();
      var fCol = new THREE.Color();
      for (var fi = 0; fi < fringeCount; fi++) {
        var side = fi < 36 ? -1 : 1;
        var idx = fi % 36;
        var fz = -0.68 + (idx / 35) * 1.36;
        fDummy.position.set(side * 1.095, 0, fz);
        fDummy.rotation.set(0, (side > 0 ? 0 : Math.PI) + (((idx * 17) % 5) - 2) * 0.06, 0);
        fDummy.scale.set(1, 1, 0.85 + ((idx * 13) % 4) * 0.1);
        fDummy.updateMatrix();
        instFringe.setMatrixAt(fi, fDummy.matrix);
        var cShade = 0.92 + ((idx * 7) % 5) * 0.02;
        fCol.setRGB(cShade, cShade * 0.97, cShade * 0.91);
        instFringe.setColorAt(fi, fCol);
      }
      instFringe.instanceMatrix.needsUpdate = true;
      instFringe.instanceColor.needsUpdate = true;
      rugGroup.add(instFringe);

      // 2. 前景左下のラタン（籐）編みランドリーバスケット (x = -1.42, y = 0, z = 1.46, 高さ0.46m, 上径0.38m)
      var basketGroup = new THREE.Group();
      basketGroup.position.set(-1.46, 0, 0.48);
      basketGroup.rotation.y = 0.28;
      scene.add(basketGroup);

      // 外壁下→上、内壁上→下のCCW外向き法線プロファイル
      var bPts = [
        new THREE.Vector2(0.001, 0.004),
        new THREE.Vector2(0.132, 0.004),
        new THREE.Vector2(0.148, 0.08),
        new THREE.Vector2(0.168, 0.24),
        new THREE.Vector2(0.186, 0.43),
        new THREE.Vector2(0.192, 0.455),
        new THREE.Vector2(0.176, 0.455),
        new THREE.Vector2(0.156, 0.24),
        new THREE.Vector2(0.136, 0.08),
        new THREE.Vector2(0.120, 0.018),
        new THREE.Vector2(0.001, 0.018)
      ];
      var basketBody = new THREE.Mesh(new THREE.LatheGeometry(bPts, 36), mats.wickerRattan);
      basketBody.castShadow = true;
      basketBody.receiveShadow = true;
      basketGroup.add(basketBody);

      // 編み込み太リムリング＋下部補強タガ
      var rimTorus = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.014, 14, 36), mats.wickerRattan);
      rimTorus.rotation.x = Math.PI / 2;
      rimTorus.position.y = 0.452;
      rimTorus.castShadow = true;
      basketGroup.add(rimTorus);

      // 左右のラタン持ち手ループ
      for (var hs = -1; hs <= 1; hs += 2) {
        var hCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(hs * 0.182, 0.445, -0.055),
          new THREE.Vector3(hs * 0.205, 0.505, -0.030),
          new THREE.Vector3(hs * 0.208, 0.515, 0.0),
          new THREE.Vector3(hs * 0.205, 0.505, 0.030),
          new THREE.Vector3(hs * 0.182, 0.445, 0.055)
        ]);
        var hMesh = new THREE.Mesh(new THREE.TubeGeometry(hCurve, 18, 0.0095, 10, false), mats.wickerRattan);
        hMesh.castShadow = true;
        basketGroup.add(hMesh);
      }

      // バスケット内部の洗濯物山＋縁から外へ柔らかく垂れ掛かる未アイロン生成りリネン布
      var innerPileGeo = new THREE.SphereGeometry(0.162, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.55);
      var ipPos = innerPileGeo.attributes.position;
      for (var ip = 0; ip < ipPos.count; ip++) {
        var ix = ipPos.getX(ip), iy = ipPos.getY(ip), iz = ipPos.getZ(ip);
        var lump = 1.0 + 0.12 * Math.sin(ix * 18 + iz * 14) + 0.08 * Math.cos(ix * 24 - iz * 19);
        ipPos.setXYZ(ip, ix * lump, iy * 0.58 * lump, iz * lump);
      }
      innerPileGeo.computeVertexNormals();
      var innerPile = new THREE.Mesh(innerPileGeo, mats.pillowLinen);
      innerPile.position.y = 0.36;
      innerPile.receiveShadow = true;
      basketGroup.add(innerPile);

      // 縁を越えて外側へ垂れ下がるドレープ布 (24x22 分割パラメトリック曲面)
      var drapeGeo = new THREE.PlaneGeometry(0.28, 0.38, 24, 22);
      var drPos = drapeGeo.attributes.position;
      for (var di = 0; di < drPos.count; di++) {
        var du = (drPos.getX(di) / 0.28) + 0.5; // 0..1 (幅方向)
        var dv = (drPos.getY(di) / 0.38) + 0.5; // 0..1 (0:内側から 1:外垂れ裾へ)
        var ang = (du - 0.5) * 1.18 + 0.55; // 右奥〜手前向きに垂らす
        var radR;
        var py;
        if (dv < 0.36) {
          var tIn = dv / 0.36;
          radR = lerp(0.06, 0.196, tIn);
          py = lerp(0.41, 0.470, Math.sin(tIn * Math.PI * 0.65));
        } else {
          var tOut = (dv - 0.36) / 0.64;
          var fold = Math.sin(du * Math.PI * 4.2 + tOut * 1.4) * 0.015 * (0.3 + 0.7 * tOut);
          radR = 0.196 + Math.sin(tOut * Math.PI * 0.6) * 0.022 + fold;
          py = 0.468 - Math.pow(tOut, 1.18) * 0.265;
        }
        drPos.setXYZ(di, Math.cos(ang) * radR, py, Math.sin(ang) * radR);
      }
      drapeGeo.computeVertexNormals();
      var drapeCloth = new THREE.Mesh(drapeGeo, mats.pillowLinen);
      drapeCloth.castShadow = true;
      drapeCloth.receiveShadow = true;
      basketGroup.add(drapeCloth);

      addContactAO(basketGroup, 0, 0.003, 0, 0.23, 0.23, 0.95);

      // 3. 左奥壁の木製ペグレール（壁掛けフック棚 x = -2.68, y = 1.72, z = -2.01）＋木製ハンガー2本＋リネンエプロン
      var pegRailGroup = new THREE.Group();
      pegRailGroup.position.set(-2.16, 1.62, -2.01);
      roomGroup.add(pegRailGroup);

      var railBoard = new THREE.Mesh(createTopAlignedRoundedSlab(0.96, 0.045, 0.095, 0.012, 0.008), mats.darkWalnutTimber);
      railBoard.position.y = 0.048;
      railBoard.castShadow = true;
      railBoard.receiveShadow = true;
      pegRailGroup.add(railBoard);

      var topLedge = new THREE.Mesh(createTopAlignedRoundedSlab(1.00, 0.11, 0.024, 0.010, 0.006), mats.darkWalnutTimber);
      topLedge.position.set(0, 0.062, 0.032);
      topLedge.castShadow = true;
      pegRailGroup.add(topLedge);

      // 旋削木製ペグ4本
      var pegPts = [
        new THREE.Vector2(0.001, 0),
        new THREE.Vector2(0.013, 0),
        new THREE.Vector2(0.010, 0.055),
        new THREE.Vector2(0.017, 0.072),
        new THREE.Vector2(0.001, 0.080)
      ];
      var pegLathe = new THREE.LatheGeometry(pegPts, 18);
      pegLathe.rotateX(Math.PI / 2);
      var pegXs = [-0.34, -0.11, 0.12, 0.35];
      for (var pi = 0; pi < 4; pi++) {
        var wPeg = new THREE.Mesh(pegLathe, mats.darkWalnutTimber);
        wPeg.position.set(pegXs[pi], 0.0, 0.022);
        wPeg.castShadow = true;
        pegRailGroup.add(wPeg);
      }

      // 木製ハンガー2本（ペグ0, ペグ1）
      for (var hg = 0; hg < 2; hg++) {
        var hGrp = new THREE.Group();
        hGrp.position.set(pegXs[hg], -0.01, 0.065 + hg * 0.012);
        hGrp.rotation.z = hg === 0 ? -0.04 : 0.05;
        hGrp.rotation.y = hg === 0 ? 0.08 : -0.06;
        pegRailGroup.add(hGrp);

        var hookCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.008, 0.022, 0),
          new THREE.Vector3(0, 0.036, 0),
          new THREE.Vector3(0.014, 0.018, 0),
          new THREE.Vector3(0, -0.018, 0),
          new THREE.Vector3(0, -0.045, 0)
        ]);
        hGrp.add(new THREE.Mesh(new THREE.TubeGeometry(hookCurve, 14, 0.0028, 8, false), mats.satinBrass));

        var armCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.17, -0.115, 0.012),
          new THREE.Vector3(-0.07, -0.058, 0.004),
          new THREE.Vector3(0, -0.044, 0),
          new THREE.Vector3(0.07, -0.058, 0.004),
          new THREE.Vector3(0.17, -0.115, 0.012)
        ]);
        var hArm = new THREE.Mesh(new THREE.TubeGeometry(armCurve, 20, 0.0095, 10, false), mats.darkWalnutTimber);
        hArm.castShadow = true;
        hGrp.add(hArm);
      }

      // ペグ2から柔らかく吊るされたプリーツドレープのリネンエプロン／クロス
      var apronGeo = new THREE.PlaneGeometry(0.28, 0.56, 18, 22);
      var apPos = apronGeo.attributes.position;
      for (var ai = 0; ai < apPos.count; ai++) {
        var au = (apPos.getX(ai) / 0.28); // -0.5..+0.5
        var av = 0.5 - (apPos.getY(ai) / 0.56); // 0(吊り元)..1(裾)
        var spread = 0.16 + 0.84 * Math.pow(av, 0.72);
        var pleatZ = Math.cos(au * Math.PI * 7.0) * 0.018 * av + Math.sin(av * Math.PI) * 0.016;
        apPos.setXYZ(ai, au * 0.30 * spread, -av * 0.56, pleatZ);
      }
      apronGeo.computeVertexNormals();
      var apronMesh = new THREE.Mesh(apronGeo, mats.mattressTicking);
      apronMesh.position.set(pegXs[2], -0.01, 0.068);
      apronMesh.castShadow = true;
      apronMesh.receiveShadow = true;
      pegRailGroup.add(apronMesh);

      // ペグ3に掛けられたインディゴ色リネンミトン／クロス
      var cloth2Geo = new THREE.PlaneGeometry(0.18, 0.38, 12, 16);
      var c2Pos = cloth2Geo.attributes.position;
      for (var ci = 0; ci < c2Pos.count; ci++) {
        var cu = c2Pos.getX(ci) / 0.18;
        var cv = 0.5 - (c2Pos.getY(ci) / 0.38);
        var sp2 = 0.18 + 0.82 * Math.pow(cv, 0.75);
        c2Pos.setXYZ(ci, cu * 0.18 * sp2, -cv * 0.38, Math.sin(cu * Math.PI * 5) * 0.014 * cv);
      }
      cloth2Geo.computeVertexNormals();
      var cloth2Mesh = new THREE.Mesh(cloth2Geo, mats.indigoThrow);
      cloth2Mesh.position.set(pegXs[3], -0.01, 0.064);
      cloth2Mesh.castShadow = true;
      pegRailGroup.add(cloth2Mesh);

      // 4. 窓左脇の真鍮スワンネックアーム＆乳白ガラスベルシェードのウォールランプ (x = -1.88, y = 2.16, z = -2.02)
      var sconceGroup = new THREE.Group();
      sconceGroup.position.set(-1.68, 1.86, -2.02);
      roomGroup.add(sconceGroup);

      var escutcheonPts = [
        new THREE.Vector2(0.001, 0),
        new THREE.Vector2(0.058, 0),
        new THREE.Vector2(0.054, 0.016),
        new THREE.Vector2(0.024, 0.028),
        new THREE.Vector2(0.001, 0.030)
      ];
      var backPlateGeo = new THREE.LatheGeometry(escutcheonPts, 24);
      backPlateGeo.rotateX(Math.PI / 2);
      sconceGroup.add(new THREE.Mesh(backPlateGeo, mats.satinBrass));

      var swanCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0.024),
        new THREE.Vector3(0, 0.065, 0.105),
        new THREE.Vector3(0, 0.082, 0.175),
        new THREE.Vector3(0, 0.015, 0.215)
      ]);
      var swanArm = new THREE.Mesh(new THREE.TubeGeometry(swanCurve, 20, 0.0085, 10, false), mats.satinBrass);
      swanArm.castShadow = true;
      sconceGroup.add(swanArm);

      var shadePts = [
        new THREE.Vector2(0.022, 0.015),
        new THREE.Vector2(0.038, -0.015),
        new THREE.Vector2(0.086, -0.085),
        new THREE.Vector2(0.102, -0.105),
        new THREE.Vector2(0.096, -0.105),
        new THREE.Vector2(0.080, -0.082),
        new THREE.Vector2(0.032, -0.015),
        new THREE.Vector2(0.018, 0.015)
      ];
      var shadeMesh = new THREE.Mesh(new THREE.LatheGeometry(shadePts, 28), mats.opalLampShade);
      shadeMesh.position.set(0, 0.008, 0.215);
      shadeMesh.castShadow = true;
      sconceGroup.add(shadeMesh);
    })();

    // =========================================================================
    // 非対称・個体差のある観葉植物2種（左奥：大型3幹フィカス46葉 / 右窓台：素焼き鉢シダ32葉）
    // =========================================================================
    (function buildDifferentiatedPlants() {
      // 1. 左奥コーナー：大型ろくろ目テラコッタ鉢＋3本曲線樹幹フィカス（高さ 1.25m, x = -1.96, z = -1.58）
      var ficusGroup = new THREE.Group();
      ficusGroup.position.set(-1.84, 0, -1.52);
      scene.add(ficusGroup);

      var bigPotPts = [
        new THREE.Vector2(0.001, 0),
        new THREE.Vector2(0.145, 0),
        new THREE.Vector2(0.198, 0.30),
        new THREE.Vector2(0.218, 0.32),
        new THREE.Vector2(0.218, 0.365),
        new THREE.Vector2(0.186, 0.365),
        new THREE.Vector2(0.170, 0.29),
        new THREE.Vector2(0.001, 0.29)
      ];
      var bigPot = new THREE.Mesh(new THREE.LatheGeometry(bigPotPts, 32), mats.terracottaPot);
      bigPot.castShadow = true;
      bigPot.receiveShadow = true;
      ficusGroup.add(bigPot);
      addContactAO(ficusGroup, 0, 0.003, 0, 0.26, 0.26, 0.96);

      // 鉢土マウンド
      var soilGeo = new THREE.SphereGeometry(0.172, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.45);
      soilGeo.scale(1, 0.28, 1);
      var soilMesh = new THREE.Mesh(soilGeo, mats.darkWalnutTimber);
      soilMesh.position.y = 0.295;
      ficusGroup.add(soilMesh);

      // 3本の有機的な曲線樹幹（高さ 1.22m まで伸びる）
      var stemCurves = [
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.02, 0.28, 0.01),
          new THREE.Vector3(-0.07, 0.62, 0.06),
          new THREE.Vector3(-0.03, 0.94, -0.02),
          new THREE.Vector3(-0.11, 1.21, 0.05)
        ]),
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(0.02, 0.28, -0.01),
          new THREE.Vector3(0.09, 0.56, -0.05),
          new THREE.Vector3(0.14, 0.86, 0.04),
          new THREE.Vector3(0.08, 1.12, 0.09)
        ]),
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(0.0, 0.28, 0.02),
          new THREE.Vector3(-0.04, 0.50, -0.08),
          new THREE.Vector3(0.03, 0.78, -0.13),
          new THREE.Vector3(0.02, 1.00, -0.08)
        ])
      ];
      for (var sc = 0; sc < stemCurves.length; sc++) {
        var stMesh = new THREE.Mesh(new THREE.TubeGeometry(stemCurves[sc], 20, 0.013 - sc * 0.0015, 8, false), mats.darkWalnutTimber);
        stMesh.castShadow = true;
        ficusGroup.add(stMesh);
      }

      // 反りのあるフィカス広葉ジオメトリ
      var fLeafGeo = new THREE.PlaneGeometry(0.13, 0.24, 6, 10);
      fLeafGeo.translate(0, 0.12, 0);
      var flp = fLeafGeo.attributes.position;
      for (var li = 0; li < flp.count; li++) {
        var lu = flp.getX(li) / 0.065; // -1..+1
        var lv = flp.getY(li) / 0.24;  // 0..1
        var widthProfile = Math.sin(Math.pow(lv, 0.72) * Math.PI);
        var archDrop = -Math.pow(lv, 1.9) * 0.055;
        var cupZ = (1 - lu * lu) * 0.012 * Math.sin(lv * Math.PI);
        flp.setXYZ(li, lu * 0.068 * widthProfile, lv * 0.23, archDrop + cupZ);
      }
      fLeafGeo.computeVertexNormals();

      var ficusCount = 46;
      var instFicus = new THREE.InstancedMesh(fLeafGeo, mats.ficusLeafInst, ficusCount);
      instFicus.castShadow = true;
      instFicus.receiveShadow = true;
      var dummy = new THREE.Object3D();
      var leafColor = new THREE.Color();
      for (var fi = 0; fi < ficusCount; fi++) {
        var stemIdx = fi % 3;
        var tAlong = 0.24 + 0.76 * ((fi / ficusCount) * 0.85 + ((fi * 7) % 5) * 0.03);
        tAlong = clamp(tAlong, 0.22, 0.99);
        var pt = stemCurves[stemIdx].getPointAt(tAlong);
        var azim = fi * 2.39996;
        dummy.position.set(
          pt.x + Math.cos(azim) * 0.022,
          pt.y,
          pt.z + Math.sin(azim) * 0.022
        );
        dummy.rotation.set(0, 0, 0);
        dummy.rotation.y = -azim + Math.PI * 0.5;
        dummy.rotation.x = 0.42 + (1 - tAlong) * 0.52 + ((fi % 4) * 0.07);
        var lScale = 0.68 + (1 - Math.abs(tAlong - 0.65)) * 0.52;
        dummy.scale.set(lScale, lScale * (0.9 + (fi % 3) * 0.1), lScale);
        dummy.updateMatrix();
        instFicus.setMatrixAt(fi, dummy.matrix);

        // 全46インスタンスを漏れなく setColorAt 初期化（上部の若い新芽ライム〜下部の深緑）
        var young = smoothstep(0.55, 0.98, tAlong);
        leafColor.setRGB(
          lerp(0.62, 1.18, young),
          lerp(0.76, 1.24, young),
          lerp(0.64, 0.82, young)
        );
        instFicus.setColorAt(fi, leafColor);
      }
      instFicus.instanceMatrix.needsUpdate = true;
      instFicus.instanceColor.needsUpdate = true;
      ficusGroup.add(instFicus);

      // 2. 右窓台（シル上 x = 1.14, y = 0.955, z = -1.96）：小ぶりな素焼き鉢のシダ／ハーブ株（32葉）
      var fernGroup = new THREE.Group();
      fernGroup.position.set(1.14, 0.955, -1.96);
      scene.add(fernGroup);

      var smallPotPts = [
        new THREE.Vector2(0.001, 0),
        new THREE.Vector2(0.068, 0),
        new THREE.Vector2(0.094, 0.145),
        new THREE.Vector2(0.104, 0.156),
        new THREE.Vector2(0.104, 0.176),
        new THREE.Vector2(0.088, 0.176),
        new THREE.Vector2(0.078, 0.140),
        new THREE.Vector2(0.001, 0.140)
      ];
      var smallPot = new THREE.Mesh(new THREE.LatheGeometry(smallPotPts, 26), mats.terracottaPot);
      smallPot.castShadow = true;
      smallPot.receiveShadow = true;
      fernGroup.add(smallPot);
      addContactAO(fernGroup, 0, 0.002, 0, 0.12, 0.11, 0.85);

      // 細長く弓なりに反るシダ葉ジオメトリ
      var fernGeo = new THREE.PlaneGeometry(0.075, 0.28, 4, 12);
      fernGeo.translate(0, 0.14, 0);
      var fnp = fernGeo.attributes.position;
      for (var ni = 0; ni < fnp.count; ni++) {
        var nu = fnp.getX(ni) / 0.0375;
        var nv = fnp.getY(ni) / 0.28;
        var serrate = 1.0 - 0.22 * Math.abs(Math.sin(nv * Math.PI * 9));
        var taperF = Math.sin(Math.pow(nv, 0.65) * Math.PI) * serrate;
        var droop = -Math.pow(nv, 2.0) * 0.11;
        fnp.setXYZ(ni, nu * 0.038 * taperF, nv * 0.25, droop);
      }
      fernGeo.computeVertexNormals();

      var fernCount = 32;
      var instFern = new THREE.InstancedMesh(fernGeo, mats.fernLeafInst, fernCount);
      instFern.castShadow = true;
      instFern.receiveShadow = true;
      for (var hi = 0; hi < fernCount; hi++) {
        var ringT = hi / fernCount;
        var angF = hi * 2.39996;
        dummy.position.set(Math.cos(angF) * (0.015 + ringT * 0.038), 0.155, Math.sin(angF) * (0.015 + ringT * 0.038));
        dummy.rotation.set(0, 0, 0);
        dummy.rotation.y = -angF + Math.PI * 0.5;
        dummy.rotation.x = 0.28 + ringT * 0.88;
        var fSc = 0.65 + ringT * 0.52;
        dummy.scale.set(fSc, fSc, fSc);
        dummy.updateMatrix();
        instFern.setMatrixAt(hi, dummy.matrix);

        var fresh = 1.0 - ringT;
        leafColor.setRGB(
          lerp(0.68, 1.15, fresh),
          lerp(0.84, 1.25, fresh),
          lerp(0.66, 0.84, fresh)
        );
        instFern.setColorAt(hi, leafColor);
      }
      instFern.instanceMatrix.needsUpdate = true;
      instFern.instanceColor.needsUpdate = true;
      fernGroup.add(instFern);
    })();

    // =========================================================================
    // 3段階の家具ステーション（天板上面定数の厳密化＆本格造形）
    // =========================================================================
    // 旋削脚ヘルパー（下→上のCCW外向き法線保証）
    function createTurnedLegGeometry(height, rBase, rMid) {
      var pts = [new THREE.Vector2(0.001, 0)];
      var segs = 20;
      for (var i = 0; i <= segs; i++) {
        var t = i / segs;
        var rad = rBase + Math.sin(t * Math.PI * 2.5) * (rMid - rBase) * 0.55 + (1 - t) * 0.006;
        pts.push(new THREE.Vector2(Math.max(0.014, rad), t * height));
      }
      pts.push(new THREE.Vector2(0.001, height));
      return new THREE.LatheGeometry(pts, 24);
    }

    // 厳密な支持面高さ定数
    var BOARD_POS_X = -0.60;
    var BOARD_POS_Z = 0.72;
    var BOARD_LEN_LEFT = 0.78;   // X: -1.38 まで左ノーズが伸びキルティングカバーが見える
    var BOARD_LEN_RIGHT = 0.74;  // X: +0.14 まで右端が伸びキルティングカバーが見える
    var BOARD_HALF_DEPTH = 0.425;// Z: 0.295 .. 1.145 (奥行0.85m < シーツ0.92m のため前後縁が美しく垂れ下がる)
    var BOARD_PAD_TOP_Y = 0.822;
    var BOARD_TRAY_TOP_Y = 0.804;

    // ステーション1：交差X字脚フレーム＆耐熱キルティングパッド天板＆引き出し式真鍮アイロンレストトレイ
    var tableStation = new THREE.Group();
    tableStation.position.set(BOARD_POS_X, 0, BOARD_POS_Z);
    scene.add(tableStation);

    (function buildAuthenticIroningBoard() {
      // 1. 厚み 0.052m の耐熱キルティング綿張りパッド天板（最上面 Y = 0.822m 厳密一致）
      var padGeo = createIroningBoardPadGeometry(BOARD_LEN_LEFT, BOARD_LEN_RIGHT, BOARD_HALF_DEPTH, 0.052, 0.014);
      var padMesh = new THREE.Mesh(padGeo, mats.ironingPadCover);
      padMesh.position.y = BOARD_PAD_TOP_Y;
      padMesh.castShadow = true;
      padMesh.receiveShadow = true;
      tableStation.add(padMesh);

      // 周囲を締める濃色パイピング縁（TubeGeometry）
      var pipePts = [];
      var pSegs = 40;
      for (var pi = 0; pi < pSegs; pi++) {
        var a = (pi / pSegs) * Math.PI * 2;
        var ca = Math.cos(a), sa = Math.sin(a);
        var px, pz;
        if (ca < -0.35) {
          // 左テーパーノーズ側
          var tNose = (-ca - 0.35) / 0.65;
          px = lerp(-0.44, -BOARD_LEN_LEFT + 0.004, Math.pow(tNose, 0.82));
          pz = sa * BOARD_HALF_DEPTH * (1 - 0.32 * tNose);
        } else {
          px = clamp(ca * 0.86, -0.44, BOARD_LEN_RIGHT - 0.005);
          pz = clamp(sa * 0.56, -BOARD_HALF_DEPTH + 0.004, BOARD_HALF_DEPTH - 0.004);
        }
        pipePts.push(new THREE.Vector3(px, BOARD_PAD_TOP_Y - 0.018, pz));
      }
      var pipeCurve = new THREE.CatmullRomCurve3(pipePts, true);
      var pipingMesh = new THREE.Mesh(new THREE.TubeGeometry(pipeCurve, 64, 0.0065, 10, true), mats.castIronFrame);
      tableStation.add(pipingMesh);

      // 天板裏アンダートレイ枠（ダークウォールナット）
      var underFrame = new THREE.Mesh(createTopAlignedRoundedSlab(1.24, 0.72, 0.028, 0.06, 0.008), mats.darkWalnutTimber);
      underFrame.position.set(0.03, BOARD_PAD_TOP_Y - 0.050, 0);
      underFrame.castShadow = true;
      tableStation.add(underFrame);

      // 2. 交差X字脚フレーム・補強貫・真鍮ピボット蝶番金具・滑り止めフットキャップ
      var legZs = [-0.28, 0.28];
      for (var side = 0; side < 2; side++) {
        var lz = legZs[side];
        // X字の2本の斜め脚（濃ウォールナット角丸材＋鋳鉄ヒンジカラー）
        var strutA = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.54, 0.022, lz - 0.016),
          new THREE.Vector3(0.0, 0.40, lz - 0.016),
          new THREE.Vector3(0.52, BOARD_PAD_TOP_Y - 0.068, lz - 0.016)
        ]);
        var strutB = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0.54, 0.022, lz + 0.016),
          new THREE.Vector3(0.0, 0.40, lz + 0.016),
          new THREE.Vector3(-0.52, BOARD_PAD_TOP_Y - 0.068, lz + 0.016)
        ]);
        var legA = new THREE.Mesh(new THREE.TubeGeometry(strutA, 16, 0.021, 12, false), mats.darkWalnutTimber);
        var legB = new THREE.Mesh(new THREE.TubeGeometry(strutB, 16, 0.021, 12, false), mats.darkWalnutTimber);
        legA.castShadow = true; legA.receiveShadow = true;
        legB.castShadow = true; legB.receiveShadow = true;
        tableStation.add(legA);
        tableStation.add(legB);

        // X交差部の鋳鉄ガセットプレートと真鍮ピボットボルト
        var hingeCollar = new THREE.Mesh(createTopAlignedRoundedSlab(0.075, 0.062, 0.075, 0.02, 0.008), mats.castIronFrame);
        hingeCollar.position.set(0, 0.438, lz);
        hingeCollar.castShadow = true;
        tableStation.add(hingeCollar);

        var bolt = new THREE.Mesh(createTopAlignedRoundedSlab(0.026, 0.072, 0.026, 0.01, 0.004), mats.satinBrass);
        bolt.position.set(0, 0.413, lz);
        tableStation.add(bolt);
      }

      // 前後X脚を繋ぐ接地横桟フットバー2本＋中央補強貫（ストレッチャー）
      var footXs = [-0.54, 0.54];
      for (var fx = 0; fx < 2; fx++) {
        var fBarCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(footXs[fx], 0.024, -0.35),
          new THREE.Vector3(footXs[fx], 0.024, 0.35)
        ]);
        var fBar = new THREE.Mesh(new THREE.TubeGeometry(fBarCurve, 10, 0.022, 12, false), mats.castIronFrame);
        fBar.castShadow = true;
        tableStation.add(fBar);

        for (var fz = -1; fz <= 1; fz += 2) {
          var cap = new THREE.Mesh(createTopAlignedRoundedSlab(0.058, 0.062, 0.036, 0.02, 0.008), mats.castIronFrame);
          cap.position.set(footXs[fx], 0.036, fz * 0.34);
          cap.castShadow = true;
          tableStation.add(cap);
          addContactAO(tableStation, footXs[fx], 0.003, fz * 0.34, 0.16, 0.16, 0.95);
        }
      }
      var centerPivotBar = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.40, -0.29),
        new THREE.Vector3(0, 0.40, 0.29)
      ]);
      var cBarMesh = new THREE.Mesh(new THREE.TubeGeometry(centerPivotBar, 8, 0.016, 10, false), mats.castIronFrame);
      cBarMesh.castShadow = true;
      tableStation.add(cBarMesh);

      addContactAO(tableStation, 0.02, 0.002, 0, 0.88, 0.48, 0.42);

      // 3. 右脇一体型の引き出し式アイロン＆霧吹きレストトレイ（真鍮スライドレール＋ウォールナット枠＋耐熱シリコンリブ）
      var trayCenterX = BOARD_LEN_RIGHT + 0.155; // local X = +0.895 -> world X = +0.295
      for (var rz = -1; rz <= 1; rz += 2) {
        var railCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(BOARD_LEN_RIGHT - 0.16, BOARD_TRAY_TOP_Y - 0.016, rz * 0.23),
          new THREE.Vector3(trayCenterX + 0.14, BOARD_TRAY_TOP_Y - 0.016, rz * 0.23)
        ]);
        var sRail = new THREE.Mesh(new THREE.TubeGeometry(railCurve, 10, 0.009, 10, false), mats.satinBrass);
        sRail.castShadow = true;
        tableStation.add(sRail);
      }

      var trayFrame = new THREE.Mesh(createTopAlignedRoundedSlab(0.31, 0.56, 0.022, 0.04, 0.006), mats.darkWalnutTimber);
      trayFrame.position.set(trayCenterX, BOARD_TRAY_TOP_Y - 0.003, 0);
      trayFrame.castShadow = true;
      trayFrame.receiveShadow = true;
      tableStation.add(trayFrame);

      var brassGuardCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(trayCenterX - 0.13, BOARD_TRAY_TOP_Y + 0.018, -0.25),
        new THREE.Vector3(trayCenterX + 0.13, BOARD_TRAY_TOP_Y + 0.018, -0.25),
        new THREE.Vector3(trayCenterX + 0.13, BOARD_TRAY_TOP_Y + 0.018, 0.25),
        new THREE.Vector3(trayCenterX - 0.13, BOARD_TRAY_TOP_Y + 0.018, 0.25)
      ]);
      var brassGuard = new THREE.Mesh(new THREE.TubeGeometry(brassGuardCurve, 28, 0.0055, 8, false), mats.satinBrass);
      brassGuard.castShadow = true;
      tableStation.add(brassGuard);

      var silPad = new THREE.Mesh(createTopAlignedRoundedSlab(0.25, 0.49, 0.008, 0.03, 0.003), mats.siliconeRestPad);
      silPad.position.set(trayCenterX, BOARD_TRAY_TOP_Y, 0);
      silPad.receiveShadow = true;
      tableStation.add(silPad);

      // 耐熱シリコンパッドのリブ突起5本
      for (var rb = 0; rb < 5; rb++) {
        var rib = new THREE.Mesh(createTopAlignedRoundedSlab(0.19, 0.012, 0.004, 0.004, 0.0015), mats.satinBrass);
        rib.position.set(trayCenterX, BOARD_TRAY_TOP_Y + 0.0025, 0.05 + rb * 0.042);
        tableStation.add(rib);
      }
    })();

    // ステーション2：ダークウォールナット木製ベッド（ふっくら非対称リネン枕2個＋インディゴスローケット＋額縁アーチヘッドボード）
    var BED_POS_X = 1.50;
    var BED_POS_Z = -0.08;
    var MATTRESS_WIDTH_X = 2.34;   // local X: -1.17 .. +1.17 (world X: 0.33 .. 2.67)
    var MATTRESS_DEPTH_Z = 1.48;   // local Z: -0.74 .. +0.74 (world Z: -0.82 .. +0.66)
    var MATTRESS_TOP_Y = 0.644;

    var bedStation = new THREE.Group();
    bedStation.position.set(BED_POS_X, 0, BED_POS_Z);
    scene.add(bedStation);

    (function buildRefreshedWoodenBed() {
      // ベッド木枠（ダークウォールナット）
      var frameGeo = createTopAlignedRoundedSlab(2.46, 1.60, 0.13, 0.05, 0.014);
      var frameMesh = new THREE.Mesh(frameGeo, mats.darkWalnutTimber);
      frameMesh.position.y = 0.50;
      frameMesh.castShadow = true;
      frameMesh.receiveShadow = true;
      bedStation.add(frameMesh);

      // マットレス（最上面 Y = MATTRESS_TOP_Y = 0.644m 厳密一致）
      var mattGeo = createTopAlignedRoundedSlab(MATTRESS_WIDTH_X, MATTRESS_DEPTH_Z, 0.175, 0.075, 0.022);
      var mattMesh = new THREE.Mesh(mattGeo, mats.mattressTicking);
      mattMesh.position.y = MATTRESS_TOP_Y;
      mattMesh.castShadow = true;
      mattMesh.receiveShadow = true;
      bedStation.add(mattMesh);

      // 額縁モールディング入りアーチヘッドボード（local X = +1.21）
      function makeArchHeadboardGeo(halfW, baseH, archH, depth, bev) {
        var sh = new THREE.Shape();
        sh.moveTo(-halfW, 0);
        sh.lineTo(halfW, 0);
        sh.lineTo(halfW, baseH);
        sh.bezierCurveTo(halfW * 0.55, archH, -halfW * 0.55, archH, -halfW, baseH);
        sh.closePath();
        var g = new THREE.ExtrudeGeometry(sh, {
          depth: depth,
          bevelEnabled: true,
          bevelThickness: bev,
          bevelSize: bev,
          bevelSegments: 4,
          curveSegments: 28
        });
        g.rotateY(-Math.PI / 2);
        return g;
      }

      var hbOuter = new THREE.Mesh(makeArchHeadboardGeo(0.79, 0.52, 0.78, 0.044, 0.014), mats.darkWalnutTimber);
      hbOuter.position.set(1.23, 0.48, 0);
      hbOuter.castShadow = true;
      hbOuter.receiveShadow = true;
      bedStation.add(hbOuter);

      // 2枚の彫り込み鏡板モールディングパネル
      for (var mp = -1; mp <= 1; mp += 2) {
        var panelMould = new THREE.Mesh(createTopAlignedRoundedSlab(0.022, 0.30, 0.36, 0.02, 0.008), mats.darkWalnutTimber);
        panelMould.position.set(1.175, 0.94, mp * 0.36);
        panelMould.castShadow = true;
        bedStation.add(panelMould);
      }

      // 低いフットボード横木レール（local X = -1.22）＋畳んで掛けられたインディゴ色スローケット
      var footRail = new THREE.Mesh(createTopAlignedRoundedSlab(0.055, 1.56, 0.085, 0.018, 0.010), mats.darkWalnutTimber);
      footRail.position.set(-1.22, 0.675, 0);
      footRail.castShadow = true;
      footRail.receiveShadow = true;
      bedStation.add(footRail);

      // U字に折り畳んでフットレールに掛けられたインディゴスローケット（Stage 1 シーツと一切干渉しない位置）
      var throwShape = new THREE.Shape();
      throwShape.moveTo(-0.058, -0.22);
      throwShape.lineTo(-0.058, 0.02);
      throwShape.quadraticCurveTo(-0.058, 0.068, 0.0, 0.068);
      throwShape.quadraticCurveTo(0.058, 0.068, 0.058, 0.02);
      throwShape.lineTo(0.058, -0.19);
      throwShape.lineTo(0.036, -0.19);
      throwShape.lineTo(0.036, 0.015);
      throwShape.quadraticCurveTo(0.036, 0.044, 0.0, 0.044);
      throwShape.quadraticCurveTo(-0.036, 0.044, -0.036, 0.015);
      throwShape.lineTo(-0.036, -0.22);
      throwShape.closePath();

      var throwGeo = new THREE.ExtrudeGeometry(throwShape, {
        depth: 0.92,
        bevelEnabled: true,
        bevelThickness: 0.012,
        bevelSize: 0.010,
        bevelSegments: 4,
        curveSegments: 20
      });
      throwGeo.translate(0, 0, -0.46);
      var throwMesh = new THREE.Mesh(throwGeo, mats.indigoThrow);
      throwMesh.position.set(-1.22, 0.635, -0.06);
      throwMesh.castShadow = true;
      throwMesh.receiveShadow = true;
      bedStation.add(throwMesh);

      // 角が摘ままれ中央がふっくら膨らんだ非対称スカルプトリネン枕2個（生の円柱ボルスターを全廃、±4°回転配置）
      function createSculptedPillowGeometry(seedShift) {
        var g = new THREE.SphereGeometry(1.0, 32, 24);
        var p = g.attributes.position;
        for (var i = 0; i < p.count; i++) {
          var sx = p.getX(i), sy = p.getY(i), sz = p.getZ(i);
          // 矩形マチと四隅のピンチ（耳張り）＋中央のふっくら感
          var ax = Math.abs(sx), az = Math.abs(sz);
          var boxExpand = 1.0 + 0.24 * Math.pow(ax * az, 0.85);
          var cornerEar = 1.0 + 0.14 * Math.pow(ax * az, 1.8);
          var centerBelly = 1.0 + 0.18 * (1 - 0.55 * (sx * sx + sz * sz));
          var crease = 0.012 * Math.sin(sz * 7.0 + seedShift) * (1 - Math.abs(sy));
          var px = sx * 0.175 * boxExpand * cornerEar + crease;
          var py = sy * 0.095 * centerBelly * (1 - 0.28 * Math.pow(Math.max(ax, az), 3.0));
          var pz = sz * 0.295 * boxExpand * cornerEar;
          p.setXYZ(i, px, py, pz);
        }
        g.computeVertexNormals();
        return g;
      }

      var pillowAngles = [-0.070, 0.078]; // 約 -4.0°, +4.5°
      var pillowZs = [-0.36, 0.36];
      for (var pi = 0; pi < 2; pi++) {
        var pMesh = new THREE.Mesh(createSculptedPillowGeometry(pi * 2.1), mats.pillowLinen);
        pMesh.position.set(1.03, MATTRESS_TOP_Y + 0.082, pillowZs[pi]);
        pMesh.rotation.y = pillowAngles[pi];
        pMesh.rotation.z = 0.22; // ヘッドボードに心地よく立て掛けた角度
        pMesh.castShadow = true;
        pMesh.receiveShadow = true;
        bedStation.add(pMesh);
      }

      // 旋削コーナー柱4本
      var postGeo = createTurnedLegGeometry(0.96, 0.042, 0.058);
      var bx = [-1.21, 1.21], bz = [-0.77, 0.77];
      for (var i = 0; i < 2; i++) {
        for (var j = 0; j < 2; j++) {
          var post = new THREE.Mesh(postGeo, mats.darkWalnutTimber);
          post.position.set(bx[i], 0, bz[j]);
          post.scale.y = (i === 1) ? 1.18 : 0.74;
          post.castShadow = true;
          post.receiveShadow = true;
          bedStation.add(post);
          addContactAO(bedStation, bx[i], 0.004, bz[j], 0.20, 0.20, 0.95);
        }
      }
      addContactAO(bedStation, 0, 0.002, 0, 1.28, 0.86, 0.50);
    })();

    // Stage 1 用ベッドサイド小型ウォールナットスタンド（ベッド手前左脇でレスト台と霧吹きを受ける）
    var bedSideCaddy = new THREE.Group();
    bedSideCaddy.position.set(0.06, 0, 0.86);
    scene.add(bedSideCaddy);
    (function buildBedSideCaddy() {
      var top = new THREE.Mesh(createTopAlignedRoundedSlab(0.52, 0.38, 0.032, 0.05, 0.008), mats.darkWalnutTimber);
      top.position.y = 0.642;
      top.castShadow = true;
      top.receiveShadow = true;
      bedSideCaddy.add(top);

      var legG = createTurnedLegGeometry(0.615, 0.020, 0.030);
      var lx = [-0.19, 0.19], lz = [-0.13, 0.13];
      for (var i = 0; i < 2; i++) {
        for (var j = 0; j < 2; j++) {
          var lg = new THREE.Mesh(legG, mats.darkWalnutTimber);
          lg.position.set(lx[i], 0, lz[j]);
          lg.castShadow = true;
          bedSideCaddy.add(lg);
          addContactAO(bedSideCaddy, lx[i], 0.003, lz[j], 0.10, 0.10, 0.82);
        }
      }
    })();

    // ステーション3（奥の窓辺）：真鍮カーテンレールと旋削フィニアル
    var curtainStation = new THREE.Group();
    curtainStation.position.set(0, 0, -1.76);
    scene.add(curtainStation);

    (function buildCurtainRod() {
      var rodCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-1.14, 2.72, 0),
        new THREE.Vector3(0, 2.72, 0),
        new THREE.Vector3(1.14, 2.72, 0)
      ]);
      var rod = new THREE.Mesh(new THREE.TubeGeometry(rodCurve, 24, 0.019, 18, false), mats.satinBrass);
      rod.castShadow = true;
      curtainStation.add(rod);

      // 壁受けブラケット2基
      for (var bk = -1; bk <= 1; bk += 2) {
        var brk = new THREE.Mesh(createTopAlignedRoundedSlab(0.038, 0.24, 0.048, 0.012, 0.006), mats.satinBrass);
        brk.position.set(bk * 0.98, 2.73, -0.11);
        brk.castShadow = true;
        curtainStation.add(brk);
      }

      var finialPts = [
        new THREE.Vector2(0.001, 0.0),
        new THREE.Vector2(0.024, 0.015),
        new THREE.Vector2(0.044, 0.050),
        new THREE.Vector2(0.020, 0.084),
        new THREE.Vector2(0.033, 0.108),
        new THREE.Vector2(0.001, 0.128)
      ];
      var finialGeo = new THREE.LatheGeometry(finialPts, 28);
      var finL = new THREE.Mesh(finialGeo, mats.satinBrass);
      finL.rotation.z = Math.PI / 2;
      finL.position.set(-1.14, 2.72, 0);
      curtainStation.add(finL);

      var finR = new THREE.Mesh(finialGeo, mats.satinBrass);
      finR.rotation.z = -Math.PI / 2;
      finR.position.set(1.14, 2.72, 0);
      curtainStation.add(finR);
    })();

    // 真鍮カーテンリング InstancedMesh (24個：専用クローンマテリアルで通常Meshとの共有を回避)
    var instCurtainRings = (function buildCurtainRings() {
      var ringGeo = new THREE.TorusGeometry(0.033, 0.0062, 14, 26);
      var ringMat = mats.satinBrass.clone();
      ringMat.name = 'Mat_BrassCurtainRingsInstanced';
      var count = 24;
      var inst = new THREE.InstancedMesh(ringGeo, ringMat, count);
      inst.castShadow = true;
      var dummy = new THREE.Object3D();
      var col = new THREE.Color(1, 1, 1);
      for (var i = 0; i < count; i++) {
        var u = i / (count - 1);
        dummy.position.set(-0.86 + u * 1.72, 2.715, -1.76);
        dummy.rotation.set(0, Math.PI * 0.42, 0);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        inst.setColorAt(i, col);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.instanceColor.needsUpdate = true;
      scene.add(inst);
      return inst;
    })();

    // 仕上がりリネン積み重ね用の木製サイドシェルフ（U字折りの背と重なり層が見える折り畳みリネン束3種）
    var linenShelfGroup = new THREE.Group();
    linenShelfGroup.position.set(-1.68, 0, -0.36);
    scene.add(linenShelfGroup);

    var foldedBundleMeshes = [];
    var shelfHitMesh = null;
    (function buildLinenShelfWithUFoldedBundles() {
      var stoolTop = new THREE.Mesh(createTopAlignedRoundedSlab(0.68, 0.54, 0.038, 0.06, 0.010), mats.darkWalnutTimber);
      stoolTop.position.y = 0.64;
      stoolTop.castShadow = true;
      stoolTop.receiveShadow = true;
      linenShelfGroup.add(stoolTop);

      var lowerShelf = new THREE.Mesh(createTopAlignedRoundedSlab(0.54, 0.40, 0.024, 0.04, 0.006), mats.darkWalnutTimber);
      lowerShelf.position.y = 0.22;
      lowerShelf.castShadow = true;
      lowerShelf.receiveShadow = true;
      linenShelfGroup.add(lowerShelf);

      var legGeo = createTurnedLegGeometry(0.61, 0.022, 0.032);
      var sx = [-0.25, 0.25], sz = [-0.19, 0.19];
      for (var i = 0; i < 2; i++) {
        for (var j = 0; j < 2; j++) {
          var l = new THREE.Mesh(legGeo, mats.darkWalnutTimber);
          l.position.set(sx[i], 0, sz[j]);
          l.castShadow = true;
          linenShelfGroup.add(l);
          addContactAO(linenShelfGroup, sx[i], 0.004, sz[j], 0.12, 0.12, 0.85);
        }
      }
      addContactAO(linenShelfGroup, 0, 0.641, 0, 0.25, 0.20, 0.62);

      // U字折りの丸い背と内部3層折り返し溝が見えるリアルな畳みリネン束ジオメトリ生成
      function createUFoldedBundleGeometry(width, depth, height) {
        var hw = width * 0.5;
        var r = height * 0.5;
        var slotW = width * 0.72;
        var sh = new THREE.Shape();
        // 左側の丸いU字折りの背 → 上面 → 右端の重なり段 → 折り層スリット → 下面
        sh.moveTo(-hw + r, 0);
        sh.absarc(-hw + r, r, r, -Math.PI * 0.5, Math.PI * 0.5, true);
        // Wait: absarc clockwise=true from -pi/2 to +pi/2 sweeps through -pi (left rounded spine)!
        sh.lineTo(hw - 0.012, height);
        sh.quadraticCurveTo(hw, height, hw, height * 0.76);
        sh.lineTo(-hw + width - slotW, height * 0.70);
        sh.lineTo(hw - 0.004, height * 0.64);
        sh.quadraticCurveTo(hw + 0.004, height * 0.50, hw - 0.004, height * 0.38);
        sh.lineTo(-hw + width - slotW * 0.92, height * 0.33);
        sh.lineTo(hw - 0.006, height * 0.27);
        sh.quadraticCurveTo(hw, 0, hw - 0.016, 0);
        sh.lineTo(-hw + r, 0);

        var bev = 0.007;
        var g = new THREE.ExtrudeGeometry(sh, {
          depth: Math.max(0.04, depth - bev * 2),
          bevelEnabled: true,
          bevelThickness: bev,
          bevelSize: bev,
          bevelSegments: 4,
          curveSegments: 20
        });
        g.computeBoundingBox();
        g.translate(
          -(g.boundingBox.min.x + g.boundingBox.max.x) * 0.5,
          -g.boundingBox.min.y,
          -(g.boundingBox.min.z + g.boundingBox.max.z) * 0.5
        );
        applyWorldBoxUV(g, 2.2, 2.2);

        // vertexColors 対応のため明るい白基準カラーを設定＋折り溝に微かなAOを付与
        var gp = g.attributes.position;
        var vc = new Float32Array(gp.count * 3);
        for (var q = 0; q < gp.count; q++) {
          var py = gp.getY(q) / Math.max(0.01, height);
          var grooveDark = 1.0 - 0.10 * Math.exp(-Math.pow((py - 0.68) * 14, 2)) - 0.10 * Math.exp(-Math.pow((py - 0.33) * 14, 2));
          vc[q * 3] = 0.97 * grooveDark;
          vc[q * 3 + 1] = 0.97 * grooveDark;
          vc[q * 3 + 2] = 0.98 * grooveDark;
        }
        g.setAttribute('color', new THREE.BufferAttribute(vc, 3));
        return g;
      }

      // 下段にあらかじめ置かれた予備リネン1束（生活の手がかり）
      var lowerBundle = new THREE.Mesh(createUFoldedBundleGeometry(0.34, 0.25, 0.052), mats.pillowLinen);
      lowerBundle.position.set(-0.02, 0.221, 0.01);
      lowerBundle.rotation.y = 0.08;
      lowerBundle.castShadow = true;
      linenShelfGroup.add(lowerBundle);

      // 段階クリアごとに上段に積み上がる3束（サイズ・色調・回転角 -3.5°, +2.8°, -1.8° で差別化）
      var bundleConfigs = [
        { w: 0.42, d: 0.31, h: 0.058, rotDeg: -3.5, mat: mats.linenSmall, dx: 0.0, dz: 0.0 },
        { w: 0.39, d: 0.285, h: 0.054, rotDeg: 2.8, mat: mats.linenBed, dx: 0.010, dz: -0.008 },
        { w: 0.36, d: 0.26, h: 0.050, rotDeg: -1.8, mat: mats.linenCurtain, dx: -0.008, dz: 0.006 }
      ];
      var curStackY = 0.640;
      for (var b = 0; b < 3; b++) {
        var bc = bundleConfigs[b];
        var bGeo = createUFoldedBundleGeometry(bc.w, bc.d, bc.h);
        var bundle = new THREE.Mesh(bGeo, bc.mat);
        bundle.position.set(bc.dx, curStackY, bc.dz);
        bundle.rotation.y = (bc.rotDeg * Math.PI) / 180;
        bundle.castShadow = true;
        bundle.receiveShadow = true;
        bundle.visible = false;
        linenShelfGroup.add(bundle);
        foldedBundleMeshes.push(bundle);
        curStackY += bc.h - 0.002;
      }

      shelfHitMesh = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 10), mats.windowPaneGlass);
      shelfHitMesh.position.set(0, 0.78, 0);
      shelfHitMesh.visible = false;
      linenShelfGroup.add(shelfHitMesh);
    })();

    // =========================================================================
    // C. 主役①：全長 0.36m・10パーツ精密曲面スカルプト大型スチームアイロン
    // =========================================================================
    var ironGroup = new THREE.Group();
    ironGroup.name = "HeroSteamIronGroup";
    scene.add(ironGroup);

    var safetyValvePlunger = null;
    var ironSteamButtons = [];
    var ironTankWaterMesh = null;
    var buttonPressAnim = 0;

    // ソールプレートと同形のティアドロップ型接地 Contact AO (0.40m x 0.23m)
    var ironContactAO = (function createIronAO() {
      var g = new THREE.PlaneGeometry(0.42, 0.24);
      g.rotateX(-Math.PI / 2);
      var m = new THREE.Mesh(g, mats.ironTeardropAO);
      m.renderOrder = 2;
      scene.add(m);
      return m;
    })();

    (function buildPrecisionSteamIron10Parts() {
      // 全長 0.36m (X: -0.174m ヒール 〜 +0.186m 鋭角ノーズ), 全幅 0.185m (Z: ±0.0925m), 全高 0.195m
      function makeSoleTeardropShape(scaleW, scaleL) {
        var sl = scaleL || 1.0;
        var sw = scaleW || 1.0;
        var xBack = -0.170 * sl;
        var xTip = 0.184 * sl;
        var hw = 0.090 * sw;
        var sh = new THREE.Shape();
        sh.moveTo(xBack + 0.016, -hw * 0.80);
        sh.quadraticCurveTo(xBack - 0.006, 0, xBack + 0.016, hw * 0.80);
        sh.bezierCurveTo(-0.07 * sl, hw * 1.04, 0.055 * sl, hw * 0.76, xTip, 0);
        sh.bezierCurveTo(0.055 * sl, -hw * 0.76, -0.07 * sl, -hw * 1.04, xBack + 0.016, -hw * 0.80);
        return sh;
      }

      // パーツ1：鏡面クロム鋼ソールプレート（上下2層＋ボタン逃げ溝スリット造形、底面厳密 local Y = 0.0）
      var lowerSoleGeo = new THREE.ExtrudeGeometry(makeSoleTeardropShape(1.0, 1.0), {
        depth: 0.0045,
        bevelEnabled: true,
        bevelThickness: 0.0022,
        bevelSize: 0.0025,
        bevelSegments: 6,
        curveSegments: 40
      });
      lowerSoleGeo.rotateX(Math.PI / 2);
      lowerSoleGeo.computeBoundingBox();
      lowerSoleGeo.translate(0, -lowerSoleGeo.boundingBox.min.y, 0); // 底面 = 0.000m, 上面 ≈ 0.0089m
      var lowerSole = new THREE.Mesh(lowerSoleGeo, mats.soleplateChrome);
      lowerSole.castShadow = true;
      lowerSole.receiveShadow = true;
      ironGroup.add(lowerSole);

      // ボタン逃げ溝（奥まった暗色スリットコア）
      var grooveCoreGeo = new THREE.ExtrudeGeometry(makeSoleTeardropShape(0.91, 0.94), {
        depth: 0.0032,
        bevelEnabled: false,
        curveSegments: 32
      });
      grooveCoreGeo.rotateX(Math.PI / 2);
      grooveCoreGeo.computeBoundingBox();
      grooveCoreGeo.translate(0, 0.0084 - grooveCoreGeo.boundingBox.min.y, 0);
      ironGroup.add(new THREE.Mesh(grooveCoreGeo, mats.castIronFrame));

      // ソール上層プレート（スリット上に張り出すクロムフランジ）
      var upperSoleGeo = new THREE.ExtrudeGeometry(makeSoleTeardropShape(0.965, 0.98), {
        depth: 0.005,
        bevelEnabled: true,
        bevelThickness: 0.0025,
        bevelSize: 0.0025,
        bevelSegments: 6,
        curveSegments: 40
      });
      upperSoleGeo.rotateX(Math.PI / 2);
      upperSoleGeo.computeBoundingBox();
      upperSoleGeo.translate(0, 0.0112 - upperSoleGeo.boundingBox.min.y, 0); // 上面 ≈ 0.021m
      var upperSole = new THREE.Mesh(upperSoleGeo, mats.soleplateChrome);
      upperSole.castShadow = true;
      ironGroup.add(upperSole);

      // パーツ2：サテン真鍮遮熱スカート（段付きベベルカラー）
      var skirtGeo = new THREE.ExtrudeGeometry(makeSoleTeardropShape(0.86, 0.89), {
        depth: 0.010,
        bevelEnabled: true,
        bevelThickness: 0.0045,
        bevelSize: 0.0045,
        bevelSegments: 5,
        curveSegments: 36
      });
      skirtGeo.rotateX(Math.PI / 2);
      skirtGeo.computeBoundingBox();
      skirtGeo.translate(-0.004, 0.0195 - skirtGeo.boundingBox.min.y, 0);
      var skirtMesh = new THREE.Mesh(skirtGeo, mats.satinBrass);
      skirtMesh.castShadow = true;
      ironGroup.add(skirtMesh);

      // パーツ3：ディープコバルト濃紺エナメル・メインカウル（48x32分割曲面を流線形＋後端ヒール立ち上げスカルプト）
      var cowlGeo = new THREE.SphereGeometry(1.0, 48, 32);
      var cp = cowlGeo.attributes.position;
      for (var i = 0; i < cp.count; i++) {
        var sx = cp.getX(i), sy = cp.getY(i), sz = cp.getZ(i);
        // 前後座標 tX ∈ [0(後端), 1(先端)]
        var tX = (sx + 1.0) * 0.5;
        var lenX = lerp(-0.148, 0.142, tX);
        // 前方へ向かって鋭く絞られるティアドロップ幅プロファイル
        var widthEnv = Math.sin(Math.pow(clamp(tX * 0.94 + 0.06, 0, 1), 0.62) * Math.PI) * (1.08 - 0.36 * tX);
        var halfZ = 0.078 * Math.max(0.08, widthEnv);
        // 下面は遮熱スカート上面に密着フラット化、上面は流線形アーチ＋後端ヒールフレア
        var yNorm = sy >= 0 ? Math.pow(sy, 0.82) : (sy * 0.18);
        var archH = 0.062 * (1.0 - 0.56 * Math.pow(tX, 1.35)) + (1 - tX) * (1 - tX) * 0.018;
        var baseLift = 0.033 + (1 - tX) * 0.004;
        // 側面のシャープなキャラクターライン稜線
        var chine = 1.0 + 0.06 * Math.exp(-Math.pow((sy - 0.18) * 4.5, 2));
        cp.setXYZ(i, lenX, baseLift + Math.max(-0.004, yNorm * archH), sz * halfZ * chine);
      }
      cowlGeo.computeVertexNormals();
      var cowlMesh = new THREE.Mesh(cowlGeo, mats.ironCobaltEnamel);
      cowlMesh.castShadow = true;
      cowlMesh.receiveShadow = true;
      ironGroup.add(cowlMesh);

      // パーツ4：半透明水タンクウィンドウ（前方左右側面のクリア樹脂窓）＋内部アクア水面メッシュ
      var winGeo = new THREE.SphereGeometry(1.0, 28, 18);
      var wp = winGeo.attributes.position;
      for (var wi = 0; wi < wp.count; wi++) {
        var wx = wp.getX(wi), wy = wp.getY(wi), wz = wp.getZ(wi);
        var wt = (wx + 1) * 0.5;
        var lx = lerp(0.005, 0.105, wt);
        var wzScale = 0.066 * (1.0 - 0.52 * wt);
        var wyPos = 0.044 + wy * 0.019 * (1 - 0.35 * wt);
        wp.setXYZ(wi, lx, wyPos, wz * wzScale);
      }
      winGeo.computeVertexNormals();
      var tankWindow = new THREE.Mesh(winGeo, mats.ironTankWindow);
      tankWindow.renderOrder = 3;
      ironGroup.add(tankWindow);

      var tankWaterGeo = createTopAlignedRoundedSlab(0.088, 0.106, 0.016, 0.025, 0.003);
      ironTankWaterMesh = new THREE.Mesh(tankWaterGeo, mats.carafeWater);
      ironTankWaterMesh.position.set(0.046, 0.048, 0);
      ironTankWaterMesh.renderOrder = 2;
      ironGroup.add(ironTankWaterMesh);

      // パーツ5：先端真鍮スプレーノズル（LatheGeometry 24分割、ノーズ正面）
      var nozPts = [
        new THREE.Vector2(0.001, 0),
        new THREE.Vector2(0.012, 0),
        new THREE.Vector2(0.013, 0.010),
        new THREE.Vector2(0.008, 0.018),
        new THREE.Vector2(0.009, 0.023),
        new THREE.Vector2(0.003, 0.024),
        new THREE.Vector2(0.002, 0.018),
        new THREE.Vector2(0.001, 0.018)
      ];
      var nozGeo = new THREE.LatheGeometry(nozPts, 24);
      nozGeo.rotateZ(-Math.PI / 2);
      var sprayNozzle = new THREE.Mesh(nozGeo, mats.satinBrass);
      sprayNozzle.position.set(0.118, 0.056, 0);
      sprayNozzle.rotation.z = -0.24;
      sprayNozzle.castShadow = true;
      ironGroup.add(sprayNozzle);

      // パーツ6：ダークウォールナット成形エルゴノミックグリップ（太さ変化付き 48x20 分割）＋前後2本の傾斜金属ライザー支柱
      var frontStrutCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.068, 0.064, 0),
        new THREE.Vector3(0.088, 0.104, 0),
        new THREE.Vector3(0.096, 0.140, 0)
      ]);
      var rearStrutCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.115, 0.072, 0),
        new THREE.Vector3(-0.132, 0.112, 0),
        new THREE.Vector3(-0.124, 0.148, 0)
      ]);
      var fStrutGeo = new THREE.TubeGeometry(frontStrutCurve, 18, 0.015, 14, false);
      fStrutGeo.scale(1.15, 1.0, 0.78);
      var rStrutGeo = new THREE.TubeGeometry(rearStrutCurve, 18, 0.016, 14, false);
      rStrutGeo.scale(1.18, 1.0, 0.80);
      var fStrut = new THREE.Mesh(fStrutGeo, mats.soleplateChrome);
      var rStrut = new THREE.Mesh(rStrutGeo, mats.soleplateChrome);
      fStrut.castShadow = true;
      rStrut.castShadow = true;
      ironGroup.add(fStrut);
      ironGroup.add(rStrut);

      // 支柱根元の真鍮フランジリング2基
      var collarPts = [
        new THREE.Vector2(0.001, 0),
        new THREE.Vector2(0.023, 0),
        new THREE.Vector2(0.020, 0.009),
        new THREE.Vector2(0.001, 0.009)
      ];
      var collarGeo = new THREE.LatheGeometry(collarPts, 24);
      var fCollar = new THREE.Mesh(collarGeo, mats.satinBrass);
      fCollar.position.set(0.068, 0.064, 0);
      fCollar.rotation.z = -0.22;
      ironGroup.add(fCollar);
      var rCollar = new THREE.Mesh(collarGeo, mats.satinBrass);
      rCollar.position.set(-0.115, 0.072, 0);
      rCollar.rotation.z = 0.25;
      ironGroup.add(rCollar);

      // 太さ変化（0.018m〜0.023m）と指なじみ膨らみを持つダークウォールナットグリップ (48x20分割)
      var gripCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.128, 0.148, 0),
        new THREE.Vector3(-0.072, 0.168, 0),
        new THREE.Vector3(-0.008, 0.173, 0),
        new THREE.Vector3(0.056, 0.164, 0),
        new THREE.Vector3(0.102, 0.141, 0)
      ]);
      var gripGeo = new THREE.TubeGeometry(gripCurve, 48, 0.020, 20, false);
      var gpPos = gripGeo.attributes.position;
      var gripCenter = new THREE.Vector3();
      for (var gi = 0; gi < gpPos.count; gi++) {
        var ringIdx = Math.floor(gi / 21);
        var gt = clamp(ringIdx / 48, 0, 1);
        gripCurve.getPointAt(gt, gripCenter);
        // 中央パームレストで太く(0.023m相当)、前後ネックで締まる(0.018m相当)エルゴノミック断面
        var palmSwell = 0.88 + 0.28 * Math.sin(gt * Math.PI);
        var vx = gpPos.getX(gi) - gripCenter.x;
        var vy = gpPos.getY(gi) - gripCenter.y;
        var vz = gpPos.getZ(gi) - gripCenter.z;
        gpPos.setXYZ(
          gi,
          gripCenter.x + vx * palmSwell,
          gripCenter.y + vy * palmSwell * 0.92,
          gripCenter.z + vz * palmSwell * 1.08
        );
      }
      gripGeo.computeVertexNormals();
      var gripMesh = new THREE.Mesh(gripGeo, mats.ironGripWalnut);
      gripMesh.castShadow = true;
      gripMesh.receiveShadow = true;
      ironGroup.add(gripMesh);

      // グリップ前後の真鍮フェルール（口金キャップ）
      var ferGeo = new THREE.SphereGeometry(0.020, 20, 14);
      ferGeo.scale(0.85, 0.92, 1.02);
      var ferF = new THREE.Mesh(ferGeo, mats.satinBrass);
      ferF.position.set(0.102, 0.141, 0);
      ironGroup.add(ferF);
      var ferR = new THREE.Mesh(ferGeo, mats.satinBrass);
      ferR.position.set(-0.128, 0.148, 0);
      ironGroup.add(ferR);

      // パーツ7：ローレット真鍮温度ダイヤル（半径 0.036m, LatheGeometry 36分割＋24山ローレット刻みリング＋指針突起）
      var dialGroup = new THREE.Group();
      dialGroup.position.set(-0.008, 0.088, 0);
      ironGroup.add(dialGroup);

      var dialBasePts = [
        new THREE.Vector2(0.001, 0),
        new THREE.Vector2(0.036, 0),
        new THREE.Vector2(0.036, 0.007),
        new THREE.Vector2(0.029, 0.015),
        new THREE.Vector2(0.024, 0.019),
        new THREE.Vector2(0.001, 0.020)
      ];
      var dialBase = new THREE.Mesh(new THREE.LatheGeometry(dialBasePts, 36), mats.satinBrass);
      dialBase.castShadow = true;
      dialGroup.add(dialBase);

      // 外周24山ローレット刻みリング
      var knurlShape = new THREE.Shape();
      var teeth = 24;
      for (var kt = 0; kt <= teeth * 2; kt++) {
        var ka = (kt / (teeth * 2)) * Math.PI * 2;
        var kr = (kt & 1) ? 0.0372 : 0.0346;
        var kx = Math.cos(ka) * kr, ky = Math.sin(ka) * kr;
        if (kt === 0) knurlShape.moveTo(kx, ky);
        else knurlShape.lineTo(kx, ky);
      }
      var knurlGeo = new THREE.ExtrudeGeometry(knurlShape, {
        depth: 0.008,
        bevelEnabled: true,
        bevelThickness: 0.0012,
        bevelSize: 0.001,
        bevelSegments: 2
      });
      knurlGeo.rotateX(Math.PI / 2);
      var knurlMesh = new THREE.Mesh(knurlGeo, mats.satinBrass);
      knurlMesh.position.y = 0.011;
      dialGroup.add(knurlMesh);

      // 指針プレート突起
      var pointerFin = new THREE.Mesh(createTopAlignedRoundedSlab(0.024, 0.007, 0.006, 0.003, 0.0015), mats.soleplateChrome);
      pointerFin.position.set(0.020, 0.022, 0);
      dialGroup.add(pointerFin);

      // パーツ8：ツインプッシュボタン（ハンドル前端上部のスチーム／ショット角丸真鍮・アイボリーボタン、タップ時4mm沈み込み）
      var btnBaseCollar = new THREE.Mesh(createTopAlignedRoundedSlab(0.048, 0.036, 0.010, 0.012, 0.003), mats.satinBrass);
      btnBaseCollar.position.set(0.072, 0.176, 0);
      btnBaseCollar.rotation.z = -0.32;
      ironGroup.add(btnBaseCollar);

      var btnMaterials = [mats.ivoryButton, mats.satinBrass];
      var btnZs = [-0.0085, 0.0085];
      for (var bi = 0; bi < 2; bi++) {
        var bCap = new THREE.Mesh(createTopAlignedRoundedSlab(0.024, 0.013, 0.013, 0.005, 0.0025), btnMaterials[bi]);
        bCap.position.set(0.074, 0.184, btnZs[bi]);
        bCap.rotation.z = -0.32;
        bCap.castShadow = true;
        ironGroup.add(bCap);
        ironSteamButtons.push(bCap);
      }

      // パーツ9：真鍮安全弁プランジャー（通常時カウル上面ベゼル内に収まり、STATE_THERMAL_OVERLOAD_LOCK 時に +0.055m 突出＋赤琥珀発光）
      var valveBezelPts = [
        new THREE.Vector2(0.001, 0),
        new THREE.Vector2(0.020, 0),
        new THREE.Vector2(0.017, 0.010),
        new THREE.Vector2(0.012, 0.010),
        new THREE.Vector2(0.012, 0.003),
        new THREE.Vector2(0.001, 0.003)
      ];
      var valveBezel = new THREE.Mesh(new THREE.LatheGeometry(valveBezelPts, 24), mats.satinBrass);
      valveBezel.position.set(-0.068, 0.086, 0);
      ironGroup.add(valveBezel);

      var valvePts = [
        new THREE.Vector2(0.001, 0),
        new THREE.Vector2(0.010, 0),
        new THREE.Vector2(0.010, 0.048),
        new THREE.Vector2(0.018, 0.053),
        new THREE.Vector2(0.018, 0.064),
        new THREE.Vector2(0.001, 0.068)
      ];
      safetyValvePlunger = new THREE.Mesh(new THREE.LatheGeometry(valvePts, 24), mats.satinBrass);
      safetyValvePlunger.position.set(-0.068, 0.036, 0); // 通常 0.036 (頭頂 0.104) -> 過負荷時 +0.055m -> 0.091 (頭頂 0.159)
      safetyValvePlunger.castShadow = true;
      ironGroup.add(safetyValvePlunger);

      // パーツ10：後部ヒールレストフランジ＋段付き蛇腹ラバーコードブーツ＋布巻き編み込み電源コード
      var heelFlange = new THREE.Mesh(createTopAlignedRoundedSlab(0.022, 0.128, 0.054, 0.018, 0.005), mats.soleplateChrome);
      heelFlange.position.set(-0.160, 0.072, 0);
      heelFlange.rotation.z = 0.22;
      heelFlange.castShadow = true;
      ironGroup.add(heelFlange);

      // 蛇腹コードブーツ（LatheGeometry 20分割）
      var bootPts = [new THREE.Vector2(0.001, 0)];
      for (var bp = 0; bp <= 14; bp++) {
        var bt = bp / 14;
        var ribWave = Math.sin(bp * Math.PI * 1.4) * 0.0022 * (1 - bt * 0.5);
        var bRad = lerp(0.015, 0.0085, bt) + ribWave;
        bootPts.push(new THREE.Vector2(bRad, bt * 0.052));
      }
      bootPts.push(new THREE.Vector2(0.001, 0.052));
      var bootGeo = new THREE.LatheGeometry(bootPts, 20);
      bootGeo.rotateZ(0.88);
      var cordBoot = new THREE.Mesh(bootGeo, mats.castIronFrame);
      cordBoot.position.set(-0.146, 0.088, 0);
      cordBoot.castShadow = true;
      ironGroup.add(cordBoot);

      // 上方へ自然な曲線で立ち上がる布巻き電源コード（TubeGeometry 36x14分割）
      var cordCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.178, 0.118, 0),
        new THREE.Vector3(-0.228, 0.162, -0.022),
        new THREE.Vector3(-0.275, 0.235, -0.055),
        new THREE.Vector3(-0.310, 0.335, -0.092)
      ]);
      var cordMesh = new THREE.Mesh(new THREE.TubeGeometry(cordCurve, 36, 0.0068, 14, false), mats.braidedCord);
      cordMesh.castShadow = true;
      ironGroup.add(cordMesh);
    })();

    // =========================================================================
    // D. 主役脇役②：全高 0.285m フレネル透明ガラス製トリガー霧吹きボトル（buildWaterCarafe 全面刷新）
    // =========================================================================
    var stationPropsGroup = new THREE.Group();
    scene.add(stationPropsGroup);

    var restStandGroup = new THREE.Group();
    stationPropsGroup.add(restStandGroup);
    var restStandHitMesh = null;

    (function buildIronRestStand() {
      // ティアドロップ対応の真鍮ベゼル＋耐熱シリコンリブトレイ
      var basePts = [
        new THREE.Vector2(0.001, 0),
        new THREE.Vector2(0.118, 0),
        new THREE.Vector2(0.112, 0.014),
        new THREE.Vector2(0.096, 0.017),
        new THREE.Vector2(0.001, 0.017)
      ];
      var ringGeo = new THREE.LatheGeometry(basePts, 32);
      ringGeo.scale(1.32, 1.0, 0.88);
      var ring = new THREE.Mesh(ringGeo, mats.satinBrass);
      ring.castShadow = true;
      ring.receiveShadow = true;
      restStandGroup.add(ring);

      var pad = new THREE.Mesh(createTopAlignedRoundedSlab(0.24, 0.155, 0.010, 0.045, 0.003), mats.siliconeRestPad);
      pad.position.y = 0.020;
      pad.receiveShadow = true;
      restStandGroup.add(pad);

      addContactAO(restStandGroup, 0, 0.001, 0, 0.19, 0.14, 0.78);

      restStandHitMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.09, 16), mats.windowPaneGlass);
      restStandHitMesh.position.y = 0.045;
      restStandHitMesh.visible = false;
      restStandGroup.add(restStandHitMesh);
    })();

    var carafeGroup = new THREE.Group();
    stationPropsGroup.add(carafeGroup);
    var carafeRippleRing = null;
    var carafeHitMesh = null;
    var carafeTriggerLever = null;
    var carafeTriggerAnim = 0;

    (function buildGlassTriggerMistBottle() {
      // 1. 内部ディップチューブ（吸い上げストロー：ガラスと水越しに透けて見え一目で霧吹きと認識できる）
      var strawCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.205, 0),
        new THREE.Vector3(0.004, 0.135, 0.003),
        new THREE.Vector3(0.018, 0.062, 0.010),
        new THREE.Vector3(0.044, 0.014, 0.022)
      ]);
      var strawMesh = new THREE.Mesh(new THREE.TubeGeometry(strawCurve, 20, 0.0036, 10, false), mats.dipTubePlastic);
      strawMesh.renderOrder = 1;
      carafeGroup.add(strawMesh);

      // 2. ボトル7分目（高さ 0.122m）の水柱と凹メニスカス水面リング（ガラス外壁より先に描画 renderOrder = 2）
      var waterPts = [
        new THREE.Vector2(0.001, 0.011),
        new THREE.Vector2(0.056, 0.011),
        new THREE.Vector2(0.068, 0.052),
        new THREE.Vector2(0.066, 0.095),
        new THREE.Vector2(0.054, 0.122),
        new THREE.Vector2(0.048, 0.119),
        new THREE.Vector2(0.001, 0.118)
      ];
      var waterBody = new THREE.Mesh(new THREE.LatheGeometry(waterPts, 36), mats.carafeWater);
      waterBody.renderOrder = 2;
      carafeGroup.add(waterBody);

      var meniscusRing = new THREE.Mesh(new THREE.TorusGeometry(0.053, 0.0022, 10, 32), mats.carafeWater);
      meniscusRing.rotation.x = Math.PI / 2;
      meniscusRing.position.y = 0.121;
      meniscusRing.renderOrder = 2;
      carafeGroup.add(meniscusRing);

      // 3. 透明ガラスボトル本体（高さ 0.195m、最大半径 0.074m、厚底＆くびれネックのバルブフラスコ形状、48分割）
      var flaskPts = [
        new THREE.Vector2(0.001, 0.0),
        new THREE.Vector2(0.062, 0.0),
        new THREE.Vector2(0.068, 0.014),
        new THREE.Vector2(0.074, 0.058),
        new THREE.Vector2(0.071, 0.102),
        new THREE.Vector2(0.050, 0.142),
        new THREE.Vector2(0.025, 0.168),
        new THREE.Vector2(0.023, 0.195),
        new THREE.Vector2(0.019, 0.195),
        new THREE.Vector2(0.020, 0.168),
        new THREE.Vector2(0.045, 0.140),
        new THREE.Vector2(0.066, 0.100),
        new THREE.Vector2(0.069, 0.058),
        new THREE.Vector2(0.058, 0.012),
        new THREE.Vector2(0.001, 0.010)
      ];
      var glassBottle = new THREE.Mesh(new THREE.LatheGeometry(flaskPts, 48), mats.carafeGlass);
      glassBottle.renderOrder = 4;
      glassBottle.castShadow = false; // 透明ガラスが真っ黒な不透明影を落とさないよう設定
      carafeGroup.add(glassBottle);

      // 4. 真鍮＆クロム製トリガースプレーヘッド（全高 0.285m、ノズル方向を左手前のシーツ側へ向ける）
      var headGroup = new THREE.Group();
      headGroup.rotation.y = -0.65;
      carafeGroup.add(headGroup);

      // ネジ込み真鍮ネックカラー (LatheGeometry 32分割)
      var neckCollarPts = [
        new THREE.Vector2(0.022, 0.186),
        new THREE.Vector2(0.028, 0.186),
        new THREE.Vector2(0.028, 0.214),
        new THREE.Vector2(0.022, 0.219),
        new THREE.Vector2(0.001, 0.219)
      ];
      var neckCollar = new THREE.Mesh(new THREE.LatheGeometry(neckCollarPts, 32), mats.satinBrass);
      neckCollar.castShadow = true;
      headGroup.add(neckCollar);

      // 流線形アッパーポンプハウジング（ベベル付き ExtrudeGeometry、高さ 0.216..0.285m）
      var shroudShape = new THREE.Shape();
      shroudShape.moveTo(-0.026, 0.216);
      shroudShape.lineTo(0.024, 0.216);
      shroudShape.lineTo(0.048, 0.242);
      shroudShape.lineTo(0.062, 0.246);
      shroudShape.lineTo(0.062, 0.270);
      shroudShape.quadraticCurveTo(0.030, 0.285, -0.014, 0.283);
      shroudShape.quadraticCurveTo(-0.034, 0.276, -0.032, 0.246);
      shroudShape.closePath();

      var shroudGeo = new THREE.ExtrudeGeometry(shroudShape, {
        depth: 0.024,
        bevelEnabled: true,
        bevelThickness: 0.007,
        bevelSize: 0.007,
        bevelSegments: 5,
        curveSegments: 24
      });
      shroudGeo.translate(0, 0, -0.012);
      var pumpShroud = new THREE.Mesh(shroudGeo, mats.soleplateChrome);
      pumpShroud.castShadow = true;
      headGroup.add(pumpShroud);

      // 前方へ突き出た旋削真鍮ミストノズルキャップ
      var mistNozPts = [
        new THREE.Vector2(0.001, 0),
        new THREE.Vector2(0.013, 0),
        new THREE.Vector2(0.013, 0.014),
        new THREE.Vector2(0.010, 0.022),
        new THREE.Vector2(0.011, 0.028),
        new THREE.Vector2(0.003, 0.029),
        new THREE.Vector2(0.001, 0.024)
      ];
      var mistNozGeo = new THREE.LatheGeometry(mistNozPts, 24);
      mistNozGeo.rotateZ(-Math.PI / 2);
      var mistNozzle = new THREE.Mesh(mistNozGeo, mats.satinBrass);
      mistNozzle.position.set(0.064, 0.258, 0);
      mistNozzle.castShadow = true;
      headGroup.add(mistNozzle);

      // 指掛けカーブ付きの可動トリガーレバー（タップ時に引くアニメーション）
      var trigShape = new THREE.Shape();
      trigShape.moveTo(0.0, 0.0);
      trigShape.lineTo(0.013, -0.004);
      trigShape.quadraticCurveTo(0.022, -0.036, 0.012, -0.068);
      trigShape.quadraticCurveTo(0.018, -0.084, 0.004, -0.090);
      trigShape.quadraticCurveTo(-0.004, -0.088, -0.002, -0.072);
      trigShape.quadraticCurveTo(0.008, -0.038, -0.002, -0.004);
      trigShape.closePath();

      var trigGeo = new THREE.ExtrudeGeometry(trigShape, {
        depth: 0.012,
        bevelEnabled: true,
        bevelThickness: 0.003,
        bevelSize: 0.003,
        bevelSegments: 3,
        curveSegments: 18
      });
      trigGeo.translate(0, 0, -0.006);
      carafeTriggerLever = new THREE.Mesh(trigGeo, mats.satinBrass);
      carafeTriggerLever.position.set(0.032, 0.244, 0);
      carafeTriggerLever.castShadow = true;
      headGroup.add(carafeTriggerLever);

      // 過負荷・二重折れジワ時に霧吹きタップを非言語誘導する波紋リング
      carafeRippleRing = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.0065, 14, 36), mats.carafeWater);
      carafeRippleRing.rotation.x = Math.PI / 2;
      carafeRippleRing.position.y = 0.016;
      carafeRippleRing.visible = false;
      carafeGroup.add(carafeRippleRing);

      addContactAO(carafeGroup, 0, 0.001, 0, 0.115, 0.115, 0.72);

      // タップ当たり判定メッシュ（十分なタップしやすさを維持）
      carafeHitMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.135, 0.32, 18), mats.windowPaneGlass);
      carafeHitMesh.position.y = 0.15;
      carafeHitMesh.visible = false;
      carafeGroup.add(carafeHitMesh);
    })();

    // Stage 2 カーテン段階用の小型ウォールナットサイドテーブル
    var curtainSideTable = new THREE.Group();
    curtainSideTable.position.set(1.24, 0, -1.24);
    scene.add(curtainSideTable);
    (function buildCurtainSideTable() {
      var top = new THREE.Mesh(createTopAlignedRoundedSlab(0.56, 0.48, 0.034, 0.22, 0.009), mats.darkWalnutTimber);
      top.position.y = 0.758;
      top.castShadow = true;
      top.receiveShadow = true;
      curtainSideTable.add(top);

      var stem = new THREE.Mesh(createTurnedLegGeometry(0.73, 0.035, 0.055), mats.darkWalnutTimber);
      stem.castShadow = true;
      curtainSideTable.add(stem);

      var basePts = [
        new THREE.Vector2(0.001, 0),
        new THREE.Vector2(0.22, 0),
        new THREE.Vector2(0.19, 0.032),
        new THREE.Vector2(0.001, 0.034)
      ];
      var base = new THREE.Mesh(new THREE.LatheGeometry(basePts, 28), mats.darkWalnutTimber);
      base.castShadow = true;
      curtainSideTable.add(base);
      addContactAO(curtainSideTable, 0, 0.003, 0, 0.26, 0.26, 0.90);
    })();

    // =========================================================================
    // B. 高密度ドレープシーツ描画メッシュ（4倍細分化＋外周6リング垂れ下がりスカート・天板貫通ゼロ保証）
    // =========================================================================
    var clothGroup = new THREE.Group();
    scene.add(clothGroup);

    var clothMesh = null;
    var clothGeo = null;
    var clothRimMesh = null;
    var clothMeshState = null;

    // 1. STATE_THERMAL_OVERLOAD_LOCK 用：過熱焦げハローリング
    var scorchHaloMesh = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.011, 16, 40), mats.thermalWarning);
    scorchHaloMesh.visible = false;
    scene.add(scorchHaloMesh);

    // 2. ボリュメトリック陽光シャフト（上下端を切り口ゼロでソフトフェードする頂点カラー円錐グラデーション）
    var sunbeamGroup = new THREE.Group();
    scene.add(sunbeamGroup);
    var sunbeamMeshes = [];
    var clearHaloRing = null;
    (function buildSoftSunbeams() {
      var beamConfigs = [
        { x: -0.68, y: 1.98, z: -1.18, rTop: 0.34, rBot: 0.86, len: 3.7 },
        { x: 0.08, y: 2.04, z: -1.08, rTop: 0.42, rBot: 1.02, len: 4.0 },
        { x: 0.82, y: 1.98, z: -1.18, rTop: 0.34, rBot: 0.86, len: 3.7 }
      ];
      for (var i = 0; i < beamConfigs.length; i++) {
        var bc = beamConfigs[i];
        var bGeo = new THREE.CylinderGeometry(bc.rTop, bc.rBot, bc.len, 28, 16, true);
        var bp = bGeo.attributes.position;
        var bCols = new Float32Array(bp.count * 3);
        for (var vi = 0; vi < bp.count; vi++) {
          var ny = (bp.getY(vi) / bc.len) + 0.5; // 0(下端) .. 1(上端窓側)
          var endFade = Math.sin(ny * Math.PI);
          var softFade = Math.pow(Math.max(0, endFade), 1.45) * (0.45 + 0.55 * ny);
          bCols[vi * 3] = softFade;
          bCols[vi * 3 + 1] = softFade * 0.94;
          bCols[vi * 3 + 2] = softFade * 0.80;
        }
        bGeo.setAttribute('color', new THREE.BufferAttribute(bCols, 3));
        var bm = new THREE.Mesh(bGeo, mats.sunbeamVolumetric);
        bm.position.set(bc.x, bc.y - 0.58, bc.z + 0.92);
        bm.rotation.x = 0.64;
        bm.rotation.z = -0.20;
        sunbeamGroup.add(bm);
        sunbeamMeshes.push(bm);
      }

      var haloGeo = new THREE.TorusGeometry(0.45, 0.016, 16, 48);
      var hCols = new Float32Array(haloGeo.attributes.position.count * 3);
      for (var hi = 0; hi < hCols.length; hi++) hCols[hi] = 1.0;
      haloGeo.setAttribute('color', new THREE.BufferAttribute(hCols, 3));
      clearHaloRing = new THREE.Mesh(haloGeo, mats.sunbeamVolumetric);
      clearHaloRing.visible = false;
      scene.add(clearHaloRing);
    })();

    // 3. 3D湯気ソフトクラウド粒子システム（麻布球体を廃止し steamPuffAlpha のカメラ向きソフトエッジ蒸気クラウドへ刷新）
    var STEAM_MAX = 220;
    var CANOPY_SLOTS = 64;
    var steamQuadGeo = new THREE.PlaneGeometry(1.0, 1.0);
    var instSteam = new THREE.InstancedMesh(steamQuadGeo, mats.steamCloud, STEAM_MAX);
    instSteam.frustumCulled = false;
    instSteam.renderOrder = 5;
    var whiteSteamCol = new THREE.Color(1, 1, 1);
    for (var sci = 0; sci < STEAM_MAX; sci++) {
      instSteam.setColorAt(sci, whiteSteamCol);
    }
    instSteam.instanceColor.needsUpdate = true;
    scene.add(instSteam);

    var steamParticles = [];
    for (var sp = 0; sp < STEAM_MAX; sp++) {
      steamParticles.push({
        active: sp < CANOPY_SLOTS,
        isCanopy: sp < CANOPY_SLOTS,
        x: (Math.random() - 0.5) * 4.2,
        y: 2.38 + Math.random() * 0.62,
        z: -1.4 + Math.random() * 2.4,
        vx: (Math.random() - 0.5) * 0.11,
        vy: 0.24 + Math.random() * 0.32,
        vz: (Math.random() - 0.5) * 0.11,
        age: Math.random() * 6.0,
        life: 1.55 + Math.random() * 1.15,
        roll: Math.random() * Math.PI * 2,
        baseScale: sp < CANOPY_SLOTS ? (0.34 + Math.random() * 0.36) : 0.085
      });
    }
    var nextDynamicSteamIdx = CANOPY_SLOTS;

    function spawnSteamWorld(wx, wy, wz, intensity, isBurst) {
      var p = steamParticles[nextDynamicSteamIdx];
      nextDynamicSteamIdx++;
      if (nextDynamicSteamIdx >= STEAM_MAX) nextDynamicSteamIdx = CANOPY_SLOTS;

      p.active = true;
      p.x = wx + (Math.random() - 0.5) * 0.05;
      p.y = wy + 0.018;
      p.z = wz + (Math.random() - 0.5) * 0.05;
      p.vx = (Math.random() - 0.5) * (isBurst ? 0.34 : 0.15);
      p.vy = (isBurst ? 0.52 : 0.30) + intensity * 0.38 + Math.random() * 0.16;
      p.vz = (Math.random() - 0.5) * (isBurst ? 0.34 : 0.15);
      p.age = 0;
      p.life = (isBurst ? 1.55 : 1.35) + Math.random() * 0.60;
      p.roll = Math.random() * Math.PI * 2;
      p.baseScale = (isBurst ? 0.125 : 0.085) * (0.75 + 0.55 * intensity);
    }

    // =========================================================================
    // F.1 各段階の三層カメラ構図と3D作業面レイアウト
    // =========================================================================
    var STAGE_LAYOUTS = [
      {
        // Stage 0：小さなシーツ（キルティング布張りアイロン台上、上面 Y = 0.822m）
        center: new THREE.Vector3(BOARD_POS_X, BOARD_PAD_TOP_Y + 0.0028, BOARD_POS_Z),
        supportTopY: BOARD_PAD_TOP_Y,
        skirtOut: 0.075,
        skirtDrop: 0.085,
        restPos: new THREE.Vector3(BOARD_POS_X + BOARD_LEN_RIGHT + 0.155, BOARD_TRAY_TOP_Y + 0.001, BOARD_POS_Z + 0.12),
        carafePos: new THREE.Vector3(BOARD_POS_X + BOARD_LEN_RIGHT + 0.155, BOARD_TRAY_TOP_Y + 0.001, BOARD_POS_Z - 0.15),
        camBase: new THREE.Vector3(-0.64, 1.52, 2.38),
        camLook: new THREE.Vector3(-0.38, 0.88, 0.16),
        mat: mats.linenSmall,
        baseTint: [0.99, 0.985, 0.975]
      },
      {
        // Stage 1：大きなベッドシーツ（木製ベッドマットレス上、上面 Y = 0.644m）
        center: new THREE.Vector3(BED_POS_X - 0.12, MATTRESS_TOP_Y + 0.0028, BED_POS_Z),
        supportTopY: MATTRESS_TOP_Y,
        skirtOut: 0.11,
        skirtDrop: 0.14,
        restPos: new THREE.Vector3(-0.04, 0.643, 0.88),
        carafePos: new THREE.Vector3(0.18, 0.643, 0.83),
        camBase: new THREE.Vector3(1.18, 1.72, 2.52),
        camLook: new THREE.Vector3(1.12, 0.74, -0.05),
        mat: mats.linenBed,
        baseTint: [0.985, 0.992, 1.0]
      },
      {
        // Stage 2：窓辺の縦吊りカーテン
        center: new THREE.Vector3(0.0, 1.62, -1.73),
        supportTopY: 0.0,
        skirtOut: 0.0,
        skirtDrop: 0.0,
        restPos: new THREE.Vector3(1.18, 0.759, -1.18),
        carafePos: new THREE.Vector3(1.34, 0.759, -1.32),
        camBase: new THREE.Vector3(0.06, 1.58, 1.18),
        camLook: new THREE.Vector3(0.02, 1.52, -1.68),
        mat: mats.linenCurtain,
        baseTint: [0.995, 0.98, 0.95]
      }
    ];

    // 台座・マットレスの水平外周からの符号付き距離（負:天板の上、正:天板の外側オーバーハング空間）
    function getSupportSignedDistanceOutside(stageIdx, wx, wz) {
      if (stageIdx === 0) {
        var lx = wx - BOARD_POS_X;
        var lz = Math.abs(wz - BOARD_POS_Z);
        // アイロン台天板（パイピング込み安全外周）からの符号付き外距離
        var halfDAtX = BOARD_HALF_DEPTH + 0.011;
        if (lx < -0.44) {
          var tN = clamp((-lx - 0.44) / (BOARD_LEN_LEFT - 0.44), 0, 1.2);
          halfDAtX *= Math.max(0.25, 1.0 - 0.35 * tN * tN);
        }
        var dxLeft = (-BOARD_LEN_LEFT - 0.010) - lx;
        var dxRight = lx - (BOARD_LEN_RIGHT + 0.010);
        var dx = Math.max(dxLeft, dxRight);
        var dz = lz - halfDAtX;
        if (dx > 0 && dz > 0) return Math.sqrt(dx * dx + dz * dz);
        return Math.max(dx, dz);
      } else if (stageIdx === 1) {
        var bx = Math.abs(wx - BED_POS_X) - (MATTRESS_WIDTH_X * 0.5 + 0.010);
        var bz = Math.abs(wz - BED_POS_Z) - (MATTRESS_DEPTH_Z * 0.5 + 0.010);
        if (bx > 0 && bz > 0) return Math.sqrt(bx * bx + bz * bz);
        return Math.max(bx, bz);
      }
      return 1.0;
    }

    function clothUVToWorld(u, v, heightOffset, outVec) {
      var st = sim.stageIndex;
      var cfg = sim.config;
      var lay = STAGE_LAYOUTS[st];
      var h = heightOffset || 0;
      if (!outVec) outVec = new THREE.Vector3();

      if (cfg.orientation === 'vertical') {
        var wx = lay.center.x + (u - 0.5) * cfg.worldWidth;
        var wy = lay.center.y + (0.5 - v) * cfg.worldHeight;
        var wz = lay.center.z + h;
        outVec.set(wx, wy, wz);
      } else {
        var hx = lay.center.x + (u - 0.5) * cfg.worldWidth;
        var hy = lay.supportTopY + 0.0028 + Math.max(0, h);
        var hz = lay.center.z + (v - 0.5) * cfg.worldHeight;
        outVec.set(hx, hy, hz);
      }
      return outVec;
    }

    // Smoothstep（エルミート）重み付きバイリニア補間で粗い物理格子の境界折れ線を完全除去
    function sampleSimFieldsSmooth(u, v, out) {
      var nx = sim.nx;
      var ny = sim.ny;
      var fx = clamp(u, 0, 1) * (nx - 1);
      var fy = clamp(v, 0, 1) * (ny - 1);
      var i0 = Math.min(nx - 2, fx | 0);
      var j0 = Math.min(ny - 2, fy | 0);
      var tx = fx - i0;
      var ty = fy - j0;
      var sx = tx * tx * (3 - 2 * tx);
      var sy = ty * ty * (3 - 2 * ty);

      var k00 = j0 * nx + i0;
      var k10 = k00 + 1;
      var k01 = k00 + nx;
      var k11 = k01 + 1;

      var w00 = (1 - sx) * (1 - sy);
      var w10 = sx * (1 - sy);
      var w01 = (1 - sx) * sy;
      var w11 = sx * sy;

      out.h = sim.height[k00] * w00 + sim.height[k10] * w10 + sim.height[k01] * w01 + sim.height[k11] * w11;
      out.temp = sim.temp[k00] * w00 + sim.temp[k10] * w10 + sim.temp[k01] * w01 + sim.temp[k11] * w11;
      out.moist = sim.moisture[k00] * w00 + sim.moisture[k10] * w10 + sim.moisture[k01] * w01 + sim.moisture[k11] * w11;
      out.crisp = sim.crisp[k00] * w00 + sim.crisp[k10] * w10 + sim.crisp[k01] * w01 + sim.crisp[k11] * w11;
      out.jam = sim.jammed[k00] * w00 + sim.jammed[k10] * w10 + sim.jammed[k01] * w01 + sim.jammed[k11] * w11;
      out.over = sim.overheated[k00] * w00 + sim.overheated[k10] * w10 + sim.overheated[k01] * w01 + sim.overheated[k11] * w11;
    }

    function rebuildStageClothMesh() {
      if (clothMesh) {
        clothGroup.remove(clothMesh);
        clothGeo.dispose();
        clothMesh = null;
      }
      if (clothRimMesh) {
        clothGroup.remove(clothRimMesh);
        clothRimMesh.geometry.dispose();
        clothRimMesh = null;
      }

      var cfg = sim.config;
      var lay = STAGE_LAYOUTS[sim.stageIndex];
      var isVert = (cfg.orientation === 'vertical');

      // 物理格子4倍細分化 ＋ 水平ステージは四辺外周6リングの垂れ下がりスカート一体構成
      // Stage 0: 133x101 + 12 = 145 x 113 頂点
      // Stage 1: 197x141 + 12 = 209 x 153 頂点
      // Stage 2: 165 x 197 頂点
      var activeCols = (sim.nx - 1) * 4 + 1;
      var activeRows = (sim.ny - 1) * 4 + 1;
      var skirtRings = isVert ? 0 : 6;
      var totalCols = activeCols + skirtRings * 2;
      var totalRows = activeRows + skirtRings * 2;

      clothGeo = new THREE.PlaneGeometry(1, 1, totalCols - 1, totalRows - 1);
      var vCount = clothGeo.attributes.position.count;
      var colors = new Float32Array(vCount * 3);
      for (var i = 0; i < vCount; i++) {
        colors[i * 3] = 0.98;
        colors[i * 3 + 1] = 0.98;
        colors[i * 3 + 2] = 0.98;
      }
      clothGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

      // UVをスカート込みの実寸比率に連続マッピング（織り目が縁まで自然に繋がる）
      var uvAttr = clothGeo.attributes.uv;
      var padU = isVert ? 0 : (lay.skirtOut / cfg.worldWidth);
      var padV = isVert ? 0 : (lay.skirtOut / cfg.worldHeight);

      clothMeshState = {
        activeCols: activeCols,
        activeRows: activeRows,
        skirtRings: skirtRings,
        totalCols: totalCols,
        totalRows: totalRows,
        heightBuf: new Float32Array(vCount),
        moistBuf: new Float32Array(vCount),
        tempBuf: new Float32Array(vCount),
        crispBuf: new Float32Array(vCount),
        jamBuf: new Float32Array(vCount),
        overBuf: new Float32Array(vCount),
        uParam: new Float32Array(vCount),
        vParam: new Float32Array(vCount)
      };

      for (var r = 0; r < totalRows; r++) {
        var rawV = (r - skirtRings) / (activeRows - 1);
        for (var c = 0; c < totalCols; c++) {
          var rawU = (c - skirtRings) / (activeCols - 1);
          var idx = r * totalCols + c;

          var uMapped, vMapped;
          if (rawU < 0) uMapped = rawU * (skirtRings > 0 ? ((activeCols - 1) / skirtRings) * padU : 0);
          else if (rawU > 1) uMapped = 1 + (rawU - 1) * (skirtRings > 0 ? ((activeCols - 1) / skirtRings) * padU : 0);
          else uMapped = rawU;

          if (rawV < 0) vMapped = rawV * (skirtRings > 0 ? ((activeRows - 1) / skirtRings) * padV : 0);
          else if (rawV > 1) vMapped = 1 + (rawV - 1) * (skirtRings > 0 ? ((activeRows - 1) / skirtRings) * padV : 0);
          else vMapped = rawV;

          clothMeshState.uParam[idx] = uMapped;
          clothMeshState.vParam[idx] = vMapped;
          uvAttr.setXY(idx, uMapped, 1 - vMapped);
        }
      }
      uvAttr.needsUpdate = true;

      clothMesh = new THREE.Mesh(clothGeo, lay.mat);
      clothMesh.castShadow = true;
      clothMesh.receiveShadow = true;
      clothGroup.add(clothMesh);

      // レスト台と霧吹きの位置更新
      restStandGroup.position.copy(lay.restPos);
      carafeGroup.position.copy(lay.carafePos);
      bedSideCaddy.visible = (sim.stageIndex === 1);
      curtainSideTable.visible = (sim.stageIndex === 2);
      instCurtainRings.visible = true;

      updateClothGeometryFromSim();
    }

    var sampleOut = { h: 0, temp: 0, moist: 0, crisp: 0, jam: 0, over: 0 };

    function updateClothGeometryFromSim() {
      if (!clothGeo || !clothMeshState) return;
      var pos = clothGeo.attributes.position;
      var col = clothGeo.attributes.color;
      var st = sim.stageIndex;
      var cfg = sim.config;
      var lay = STAGE_LAYOUTS[st];
      var bt = lay.baseTint;
      var isVert = (cfg.orientation === 'vertical');

      var totalCols = clothMeshState.totalCols;
      var totalRows = clothMeshState.totalRows;
      var skirtRings = clothMeshState.skirtRings;
      var activeCols = clothMeshState.activeCols;
      var activeRows = clothMeshState.activeRows;
      var hBuf = clothMeshState.heightBuf;
      var mBuf = clothMeshState.moistBuf;
      var tBuf = clothMeshState.tempBuf;
      var cBuf = clothMeshState.crispBuf;
      var jBuf = clothMeshState.jamBuf;
      var oBuf = clothMeshState.overBuf;

      var scorchSumX = 0, scorchSumY = 0, scorchSumZ = 0, scorchWeight = 0;
      var cosAng = Math.cos(sim.ironAngle);
      var sinAng = Math.sin(sim.ironAngle);

      // Pass 1：Smoothstep補間による頂点座標算出＋厳密な天板・マットレス貫通ゼロクランプ
      for (var r = 0; r < totalRows; r++) {
        for (var c = 0; c < totalCols; c++) {
          var idx = r * totalCols + c;
          var um = clothMeshState.uParam[idx];
          var vm = clothMeshState.vParam[idx];
          var uClamped = clamp(um, 0, 1);
          var vClamped = clamp(vm, 0, 1);

          sampleSimFieldsSmooth(uClamped, vClamped, sampleOut);
          var h = sampleOut.h;

          // 張力連鎖波による表面の心地よいさざ波リフト
          var waveLift = 0;
          for (var w = 0; w < sim.activeTensionWaves.length; w++) {
            var wv = sim.activeTensionWaves[w];
            var distW = Math.sqrt((uClamped - wv.u) * (uClamped - wv.u) + (vClamped - wv.v) * (vClamped - wv.v));
            waveLift += Math.exp(-Math.abs(distW - wv.radius) * 34) * 0.011 * wv.strength;
          }

          // 二重折れジワ破綻（STATE_CREASE_JAM_BREAKDOWN）時の鋭い布ヒダ三角屋根ピンチ隆起（オレンジ円柱を廃止）
          var pinchLift = 0;
          if (sampleOut.jam > 0.04) {
            var perpCoord = (-uClamped * sinAng + vClamped * cosAng) * 28.0;
            var saw = perpCoord - Math.floor(perpCoord);
            var triRoof = 1.0 - Math.abs(saw * 2.0 - 1.0);
            pinchLift = Math.pow(triRoof, 1.35) * 0.024 * sampleOut.jam;
          }

          mBuf[idx] = sampleOut.moist;
          tBuf[idx] = sampleOut.temp;
          cBuf[idx] = sampleOut.crisp;
          jBuf[idx] = sampleOut.jam;
          oBuf[idx] = sampleOut.over;

          if (isVert) {
            // Stage 2 カーテン：上端24個の真鍮リング直下のタックスヒダ絞り＋両脇・下裾の折り返しヘム厚み
            var wx = lay.center.x + (uClamped - 0.5) * cfg.worldWidth;
            var wy = lay.center.y + (0.5 - vClamped) * cfg.worldHeight;
            var ringTuck = (1 - smoothstep(0.0, 0.11, vClamped)) * Math.cos(uClamped * Math.PI * 24) * 0.012;
            var hemEdge = (uClamped < 0.018 || uClamped > 0.982 || vClamped > 0.982) ? 0.0045 : 0.0;
            var totalZ = h + waveLift + pinchLift + ringTuck + hemEdge;
            hBuf[idx] = totalZ;
            pos.setXYZ(idx, wx, wy, lay.center.z + totalZ);

            if (sampleOut.over > 0.25) {
              scorchSumX += wx * sampleOut.over;
              scorchSumY += wy * sampleOut.over;
              scorchSumZ += (lay.center.z + totalZ) * sampleOut.over;
              scorchWeight += sampleOut.over;
            }
          } else {
            // Stage 0 / Stage 1 水平シーツ：アクティブ域＋外周6リング垂れ下がりドレープスカート
            var ringOutX = c < skirtRings ? (skirtRings - c) / skirtRings : (c >= skirtRings + activeCols ? (c - (skirtRings + activeCols - 1)) / skirtRings : 0);
            var ringOutZ = r < skirtRings ? (skirtRings - r) / skirtRings : (r >= skirtRings + activeRows ? (r - (skirtRings + activeRows - 1)) / skirtRings : 0);
            var skirtT = Math.max(ringOutX, ringOutZ);

            // 四隅での自然な布の寄りと丸み
            var cornerBlend = (ringOutX > 0 && ringOutZ > 0) ? (1.0 - 0.16 * Math.min(ringOutX, ringOutZ)) : 1.0;
            var signX = um < 0.5 ? -1 : 1;
            var signZ = vm < 0.5 ? -1 : 1;
            var outExpand = lay.skirtOut * Math.pow(skirtT, 0.92) * cornerBlend;

            var baseX = lay.center.x + (uClamped - 0.5) * cfg.worldWidth + (ringOutX > 0 ? signX * lay.skirtOut * ringOutX * cornerBlend : 0);
            var baseZ = lay.center.z + (vClamped - 0.5) * cfg.worldHeight + (ringOutZ > 0 ? signZ * lay.skirtOut * ringOutZ * cornerBlend : 0);

            // 天板／マットレスの外側空間に出ている距離を厳密判定
            var outsideDist = getSupportSignedDistanceOutside(st, baseX, baseZ);
            var activeLift = Math.max(0, h + waveLift + pinchLift) * (1.0 - 0.65 * skirtT);

            var hy;
            if (outsideDist <= 0.002) {
              // 天板／マットレスの上にある全頂点は必ず supportTopY + 2.8mm 以上にクランプ（めり込み絶対ゼロ）
              var hemThick = skirtT > 0.82 ? 0.0022 : 0.0;
              hy = lay.supportTopY + 0.0028 + activeLift + hemThick;
            } else {
              // 天板／マットレス外縁を越えたオーバーハング領域のみ、滑らかな放物線ドレープで下方へ垂れ下がる
              var overhangRatio = clamp(outsideDist / Math.max(0.04, lay.skirtOut), 0, 1.25);
              var drapeRipple = Math.sin((uClamped * 9.0 + vClamped * 7.0) * Math.PI) * 0.0075 * overhangRatio * (1.0 - 0.6 * sampleOut.crisp);
              var dropY = lay.skirtDrop * Math.pow(overhangRatio, 1.55);
              // 垂れ下がるにつれて重力でわずかに内側ではなく真下〜外へ自然に落ち、側面ベベルとも絶対交差しない
              baseX += (ringOutX > 0 ? signX * 0.006 * overhangRatio : 0) + drapeRipple * 0.35;
              baseZ += (ringOutZ > 0 ? signZ * 0.006 * overhangRatio : 0) + drapeRipple * 0.35;
              hy = lay.supportTopY + 0.0028 + activeLift * (1.0 - 0.55 * clamp(overhangRatio, 0, 1)) - dropY + drapeRipple;
            }

            hBuf[idx] = hy - lay.supportTopY;
            pos.setXYZ(idx, baseX, hy, baseZ);

            if (sampleOut.over > 0.25 && skirtT === 0) {
              scorchSumX += baseX * sampleOut.over;
              scorchSumY += hy * sampleOut.over;
              scorchSumZ += baseZ * sampleOut.over;
              scorchWeight += sampleOut.over;
            }
          }
        }
      }

      // Pass 2：近傍ラプラシアン凹谷AO（山の頂部は 1.0 で明るく輝かせ、凹んだ谷底のみ最大12%の寒色リネンAO）
      for (var r2 = 0; r2 < totalRows; r2++) {
        var rD = r2 > 0 ? r2 - 1 : r2;
        var rU = r2 < totalRows - 1 ? r2 + 1 : r2;
        for (var c2 = 0; c2 < totalCols; c2++) {
          var cL = c2 > 0 ? c2 - 1 : c2;
          var cR = c2 < totalCols - 1 ? c2 + 1 : c2;
          var k = r2 * totalCols + c2;

          var hc = hBuf[k];
          var concavity = 0.25 * (hBuf[r2 * totalCols + cL] + hBuf[r2 * totalCols + cR] + hBuf[rD * totalCols + c2] + hBuf[rU * totalCols + c2]) - hc;
          // concavity > 0（凹んだ谷底）にのみ最大12%の寒色リネンAO [0.88, 0.90, 0.94] を適用
          var aoT = concavity > 0 ? Math.min(1.0, concavity * 260.0) : 0.0;
          var aoR = 1.0 - 0.12 * aoT;
          var aoG = 1.0 - 0.10 * aoT;
          var aoB = 1.0 - 0.06 * aoT;

          // 湿潤部（moisture > 0.45）は最大9%のしっとり色沈み
          var damp = mBuf[k] > 0.45 ? Math.min(0.09, (mBuf[k] - 0.45) * 0.18) : 0.0;
          var crispSheen = cBuf[k] * 0.025;
          var warmGlow = Math.min(0.035, tBuf[k] * 0.035);

          var vr = (bt[0] * aoR + crispSheen + warmGlow * 0.5) * (1.0 - damp);
          var vg = (bt[1] * aoG + crispSheen + warmGlow * 0.2) * (1.0 - damp);
          var vb = (bt[2] * aoB + crispSheen * 0.9) * (1.0 - damp * 0.85);

          // 二重折れジワ谷筋の微細な折り影
          if (jBuf[k] > 0.05) {
            var jShade = 1.0 - 0.10 * jBuf[k];
            vr *= jShade; vg *= jShade; vb *= jShade * 1.02;
          }

          // 過熱部（overheated）は中心から滑らかに広がる琥珀焦げグラデーション
          if (oBuf[k] > 0.01) {
            var ow = clamp(oBuf[k], 0, 1);
            vr = lerp(vr, 0.70, ow);
            vg = lerp(vg, 0.40, ow);
            vb = lerp(vb, 0.18, ow);
          }

          col.setXYZ(k, clamp(vr, 0, 1), clamp(vg, 0, 1), clamp(vb, 0, 1));
        }
      }

      if (scorchWeight > 0.05 && sim.structuralFlags.scorchHaloVisible) {
        scorchHaloMesh.visible = true;
        scorchHaloMesh.position.set(scorchSumX / scorchWeight, scorchSumY / scorchWeight, scorchSumZ / scorchWeight);
        if (isVert) {
          scorchHaloMesh.rotation.set(0, 0, 0);
          scorchHaloMesh.position.z += 0.014;
        } else {
          scorchHaloMesh.rotation.set(Math.PI / 2, 0, 0);
          scorchHaloMesh.position.y += 0.012;
        }
      } else {
        scorchHaloMesh.visible = false;
      }

      pos.needsUpdate = true;
      col.needsUpdate = true;
      clothGeo.computeVertexNormals();

      // ピシッと伸びた面積に応じてラフネスが滑らかに整い上品なリネン艶が出る
      lay.mat.roughness = lerp(0.85, 0.58, sim.stageCrispRatio);
    }

    rebuildStageClothMesh();

    // =========================================================================
    // カメラ視差制御・アイロン接地姿勢・湯気ソフトクラウド更新
    // =========================================================================
    var camPosCurrent = STAGE_LAYOUTS[0].camBase.clone();
    var camLookCurrent = STAGE_LAYOUTS[0].camLook.clone();
    var userOrbitYaw = 0;
    var userOrbitPitch = 0;

    var ironPosCurrent = new THREE.Vector3(BOARD_POS_X - 0.30, BOARD_PAD_TOP_Y + 0.02, BOARD_POS_Z);
    var completedStagesMask = [false, false, false];
    var prevCascadeCount = 0;
    var prevStateId = sim.stateId;
    var clearAutoTimer = 0;

    function updateIronAndCamera(dt, elapsed) {
      var lay = STAGE_LAYOUTS[sim.stageIndex];
      var cfg = sim.config;
      var flags = sim.structuralFlags;

      // アイロン目標座標（待機中も宙に2.8cm浮かせず、布面／レスト台の上 2.5mm〜3.5mm にしっかり接地させる）
      var targetPos = new THREE.Vector3();
      var groundSurfaceY = lay.supportTopY;
      if (flags.ironDockedOnStand) {
        targetPos.copy(lay.restPos);
        targetPos.y += 0.021;
        groundSurfaceY = lay.restPos.y + 0.020;
      } else {
        sampleSimFieldsSmooth(sim.ironU, sim.ironV, sampleOut);
        var contactClearance = sim.isPressing ? 0.0018 : 0.0032;
        if (cfg.orientation === 'vertical') {
          clothUVToWorld(sim.ironU, sim.ironV, sampleOut.h + contactClearance, targetPos);
        } else {
          var localSurfaceY = lay.supportTopY + 0.0028 + Math.max(0, sampleOut.h);
          groundSurfaceY = localSurfaceY;
          targetPos.set(
            lay.center.x + (sim.ironU - 0.5) * cfg.worldWidth,
            localSurfaceY + contactClearance,
            lay.center.z + (sim.ironV - 0.5) * cfg.worldHeight
          );
        }
      }

      ironPosCurrent.lerp(targetPos, Math.min(1, dt * 18));
      ironGroup.position.copy(ironPosCurrent);

      // アイロン3D姿勢とティアドロップ型動的Contact AO
      if (cfg.orientation === 'vertical' && !flags.ironDockedOnStand) {
        ironGroup.rotation.set(0, 0, 0);
        ironGroup.rotation.x = Math.PI * 0.5;
        ironGroup.rotation.y = -sim.ironAngle;
        ironContactAO.visible = false;
      } else {
        var tiltPitch = sim.isPressing ? clamp(sim.ironSpeed * 0.035, 0, 0.05) : -0.012;
        ironGroup.rotation.set(0, -sim.ironAngle, -tiltPitch);
        ironContactAO.visible = true;
        var hoverGap = Math.max(0, ironPosCurrent.y - groundSurfaceY);
        var gapFade = clamp(1.0 - hoverGap * 14.0, 0.28, 1.0);
        ironContactAO.position.set(ironPosCurrent.x, groundSurfaceY + 0.0015, ironPosCurrent.z);
        ironContactAO.rotation.set(-Math.PI / 2, 0, -sim.ironAngle);
        var aoScale = (flags.ironDockedOnStand ? 0.82 : 1.02) * (1.0 + hoverGap * 1.8);
        ironContactAO.scale.set(aoScale, aoScale, 1);
        mats.ironTeardropAO.opacity = 0.82 * gapFade;
      }

      if (ironTankWaterMesh) {
        ironTankWaterMesh.rotation.z = ironGroup.rotation.z * -0.65;
      }

      // スチームツインボタンの4mm沈み込みアニメーション
      if (buttonPressAnim > 0) {
        buttonPressAnim = Math.max(0, buttonPressAnim - dt * 4.5);
      }
      var btnSink = Math.sin(buttonPressAnim * Math.PI) * 0.0042;
      for (var bi = 0; bi < ironSteamButtons.length; bi++) {
        ironSteamButtons[bi].position.y = 0.184 - btnSink;
      }

      // 霧吹きトリガーレバーの引き込みアニメーション
      if (carafeTriggerAnim > 0) {
        carafeTriggerAnim = Math.max(0, carafeTriggerAnim - dt * 3.8);
      }
      if (carafeTriggerLever) {
        carafeTriggerLever.rotation.z = -Math.sin(carafeTriggerAnim * Math.PI) * 0.34;
      }

      // 安全弁プランジャーの構造変化（STATE_THERMAL_OVERLOAD_LOCK 時に上方 +0.055m 突出＋赤琥珀発光）
      var targetValveY = flags.safetyValvePopped ? 0.091 : 0.036;
      safetyValvePlunger.position.y = lerp(safetyValvePlunger.position.y, targetValveY, Math.min(1, dt * 14));
      safetyValvePlunger.material = flags.safetyValvePopped ? mats.thermalWarning : mats.satinBrass;

      // 霧吹き波紋リングの非言語誘導表示
      if (sim.stateId === STATE_IDS.THERMAL_OVERLOAD_LOCK || sim.stateId === STATE_IDS.CREASE_JAM_BREAKDOWN) {
        carafeRippleRing.visible = true;
        var pulse = 1.0 + 0.26 * Math.sin(elapsed * 5.2);
        carafeRippleRing.scale.set(pulse, pulse, 1);
      } else {
        carafeRippleRing.visible = false;
      }

      // 段階達成時のU字折りリネン束積層と陽光ハロー
      if (sim.stateId === STATE_IDS.STAGE_CLEAR_CASCADE) {
        completedStagesMask[sim.stageIndex] = true;
        clearHaloRing.visible = true;
        clearHaloRing.position.copy(lay.center);
        if (cfg.orientation === 'vertical') {
          clearHaloRing.rotation.set(0, 0, elapsed * 0.6);
          clearHaloRing.position.z += 0.06;
        } else {
          clearHaloRing.rotation.set(Math.PI / 2, 0, elapsed * 0.6);
          clearHaloRing.position.y += 0.06;
        }
        var hScale = 1.0 + 0.16 * Math.sin(elapsed * 3.2);
        clearHaloRing.scale.set(hScale, hScale, 1);
      } else {
        clearHaloRing.visible = false;
      }

      for (var b = 0; b < 3; b++) {
        foldedBundleMeshes[b].visible = completedStagesMask[b];
      }

      // 蓄積2（空間に満ちる湯気層）による陽光ボリュメトリックシャフトと散乱光の増幅
      var steamLevel = clamp(sim.roomSteamAccum, 0, 1.3);
      var beamBonus = flags.sunbeamHaloVisible ? 0.08 : 0.0;
      mats.sunbeamVolumetric.opacity = 0.042 + steamLevel * 0.085 + beamBonus;
      steamScatterLight.intensity = 0.18 + steamLevel * 0.70 + (flags.sunbeamHaloVisible ? 0.35 : 0);

      // 透視投影カメラの動的視差移動（アイロン位置オフセット＋背景ドラッグ自由オービット視差）
      var offU = (sim.ironU - 0.5) * 0.32;
      var offV = (sim.ironV - 0.5) * 0.24;
      var desiredCam = lay.camBase.clone();
      var desiredLook = lay.camLook.clone();

      if (cfg.orientation === 'vertical') {
        desiredCam.x += offU * 0.80;
        desiredCam.y -= offV * 0.55;
        desiredLook.x += offU * 0.50;
        desiredLook.y -= offV * 0.45;
      } else {
        desiredCam.x += offU * 0.75;
        desiredCam.z += offV * 0.55;
        desiredLook.x += offU * 0.45;
        desiredLook.z += offV * 0.35;
      }

      var rel = desiredCam.clone().sub(desiredLook);
      var radius = rel.length();
      var theta = Math.atan2(rel.x, rel.z) + userOrbitYaw;
      var phi = clamp(Math.asin(clamp(rel.y / Math.max(0.1, radius), -0.95, 0.95)) + userOrbitPitch, 0.12, 1.25);
      desiredCam.set(
        desiredLook.x + radius * Math.cos(phi) * Math.sin(theta),
        desiredLook.y + radius * Math.sin(phi),
        desiredLook.z + radius * Math.cos(phi) * Math.cos(theta)
      );

      camPosCurrent.lerp(desiredCam, Math.min(1, dt * 5.2));
      camLookCurrent.lerp(desiredLook, Math.min(1, dt * 6.5));
      camera.position.copy(camPosCurrent);
      camera.lookAt(camLookCurrent);
    }

    // 3D湯気ソフトクラウド InstancedMesh 更新（カメラ方向へ緩やかに向くビルボードパフ）
    var steamDummy = new THREE.Object3D();
    var tmpSteamVec = new THREE.Vector3();
    function updateSteamParticles(dt, elapsed) {
      var spawned = sim.consumeSteamParticles();
      for (var s = 0; s < spawned.length; s++) {
        var sp = spawned[s];
        clothUVToWorld(sp.u, sp.v, 0.022, tmpSteamVec);
        spawnSteamWorld(tmpSteamVec.x, tmpSteamVec.y, tmpSteamVec.z, sp.intensity, sp.burst);
      }

      if (!sim.structuralFlags.safetyValvePopped && Math.random() < dt * 6.5) {
        spawnSteamWorld(ironPosCurrent.x + 0.06, ironPosCurrent.y + 0.015, ironPosCurrent.z, 0.26, false);
      }

      var canopyDensity = clamp(sim.roomSteamAccum / 1.0, 0, 1);

      for (var i = 0; i < STEAM_MAX; i++) {
        var p = steamParticles[i];
        if (p.isCanopy) {
          p.age += dt;
          p.x += Math.sin(elapsed * 0.35 + i * 0.7) * 0.05 * dt;
          p.z += Math.cos(elapsed * 0.28 + i * 1.1) * 0.04 * dt;
          var visScale = p.baseScale * (0.02 + 1.40 * canopyDensity) * (0.88 + 0.12 * Math.sin(elapsed * 1.1 + i));
          if (canopyDensity < 0.03) {
            steamDummy.position.set(0, -15, 0);
            steamDummy.scale.set(0.0001, 0.0001, 0.0001);
          } else {
            steamDummy.position.set(p.x, p.y + Math.sin(elapsed * 0.6 + i) * 0.05, p.z);
            steamDummy.quaternion.copy(camera.quaternion);
            steamDummy.rotateZ(p.roll + elapsed * 0.08);
            steamDummy.scale.set(visScale * 1.9, visScale * 0.85, 1.0);
          }
        } else if (p.active) {
          p.age += dt;
          if (p.age >= p.life) {
            p.active = false;
            steamDummy.position.set(0, -15, 0);
            steamDummy.scale.set(0.0001, 0.0001, 0.0001);
          } else {
            var prog = p.age / p.life;
            p.x += (p.vx + Math.sin(elapsed * 2.2 + i) * 0.07) * dt;
            p.y += p.vy * (1 - prog * 0.35) * dt;
            p.z += (p.vz + Math.cos(elapsed * 2.0 + i) * 0.07) * dt;
            var bell = Math.sin(prog * Math.PI);
            var sc = p.baseScale * (0.65 + prog * 2.4) * Math.max(0.02, bell);
            steamDummy.position.set(p.x, p.y, p.z);
            steamDummy.quaternion.copy(camera.quaternion);
            steamDummy.rotateZ(p.roll + prog * 0.9);
            steamDummy.scale.set(sc * 1.15, sc, 1.0);
          }
        } else {
          steamDummy.position.set(0, -15, 0);
          steamDummy.scale.set(0.0001, 0.0001, 0.0001);
        }
        steamDummy.updateMatrix();
        instSteam.setMatrixAt(i, steamDummy.matrix);
      }
      instSteam.instanceMatrix.needsUpdate = true;
    }

    // =========================================================================
    // タップ＆ドラッグ操作制御（操作体系完全維持・文字UI一切なし）
    // =========================================================================
    var raycaster = new THREE.Raycaster();
    var pointerNDC = new THREE.Vector2();
    var dragPlane = new THREE.Plane();
    var planeHitPoint = new THREE.Vector3();

    var pointerState = {
      isDown: false,
      pointerId: null,
      mode: 'none',
      downTime: 0,
      downX: 0,
      downY: 0,
      lastX: 0,
      lastY: 0,
      movedDist: 0,
      hasDragged: false,
      lastU: 0.5,
      lastV: 0.5,
      currentU: 0.5,
      currentV: 0.5
    };

    function updateNDC(clientX, clientY) {
      var rect = renderer.domElement.getBoundingClientRect();
      pointerNDC.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      pointerNDC.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    }

    function projectToActiveClothUV() {
      var lay = STAGE_LAYOUTS[sim.stageIndex];
      var cfg = sim.config;
      if (cfg.orientation === 'vertical') {
        dragPlane.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 0, 1), lay.center);
      } else {
        dragPlane.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), lay.center);
      }
      raycaster.setFromCamera(pointerNDC, camera);
      var hit = raycaster.ray.intersectPlane(dragPlane, planeHitPoint);
      if (!hit) return null;

      var u, v;
      if (cfg.orientation === 'vertical') {
        u = (planeHitPoint.x - lay.center.x) / cfg.worldWidth + 0.5;
        v = 0.5 - (planeHitPoint.y - lay.center.y) / cfg.worldHeight;
      } else {
        u = (planeHitPoint.x - lay.center.x) / cfg.worldWidth + 0.5;
        v = (planeHitPoint.z - lay.center.z) / cfg.worldHeight + 0.5;
      }
      return { u: u, v: v, inBounds: (u >= -0.05 && u <= 1.05 && v >= -0.05 && v <= 1.05) };
    }

    function onPointerDown(ev) {
      if (pointerState.isDown) return;
      audio.unlock();
      updateNDC(ev.clientX, ev.clientY);
      raycaster.setFromCamera(pointerNDC, camera);

      pointerState.isDown = true;
      pointerState.pointerId = ev.pointerId;
      pointerState.downTime = performance.now();
      pointerState.downX = ev.clientX;
      pointerState.downY = ev.clientY;
      pointerState.lastX = ev.clientX;
      pointerState.lastY = ev.clientY;
      pointerState.movedDist = 0;
      pointerState.hasDragged = false;

      if (renderer.domElement.setPointerCapture && ev.pointerId !== undefined) {
        try { renderer.domElement.setPointerCapture(ev.pointerId); } catch (e) {}
      }

      // 1. ガラス霧吹きへのヒット判定（過負荷ロック解除・全体冷却ミスト補給）
      if (raycaster.intersectObject(carafeHitMesh, false).length > 0) {
        pointerState.mode = 'carafe';
        carafeTriggerAnim = 1.0;
        return;
      }

      // 2. 段階クリア状態なら布またはリネン棚のタップで次の段階へ進行
      if (sim.stateId === STATE_IDS.STAGE_CLEAR_CASCADE) {
        if (raycaster.intersectObjects([clothMesh, shelfHitMesh], false).length > 0) {
          pointerState.mode = 'next_stage';
          return;
        }
      }

      // 3. レスト台へのヒット判定
      if (raycaster.intersectObject(restStandHitMesh, false).length > 0) {
        pointerState.mode = 'rest';
        return;
      }

      // 4. 布メッシュまたはアイロンへのヒット判定
      var hitClothOrIron = raycaster.intersectObject(clothMesh, false).length > 0 ||
                           raycaster.intersectObjects(ironGroup.children, true).length > 0;
      var proj = projectToActiveClothUV();
      if ((hitClothOrIron || (proj && proj.inBounds)) && proj) {
        pointerState.mode = 'cloth';
        pointerState.currentU = clamp(proj.u, 0, 1);
        pointerState.currentV = clamp(proj.v, 0, 1);
        pointerState.lastU = pointerState.currentU;
        pointerState.lastV = pointerState.currentV;
        return;
      }

      // 5. 背景ドラッグ（オービット視差変化＋布外空振り状態）
      pointerState.mode = 'orbit';
    }

    function onPointerMove(ev) {
      if (!pointerState.isDown) return;
      var dx = ev.clientX - pointerState.lastX;
      var dy = ev.clientY - pointerState.lastY;
      pointerState.movedDist += Math.sqrt(dx * dx + dy * dy);
      pointerState.lastX = ev.clientX;
      pointerState.lastY = ev.clientY;

      if (pointerState.movedDist > 7) {
        pointerState.hasDragged = true;
      }

      updateNDC(ev.clientX, ev.clientY);

      if (pointerState.mode === 'cloth') {
        var proj = projectToActiveClothUV();
        if (proj) {
          if (proj.u < -0.09 || proj.u > 1.09 || proj.v < -0.09 || proj.v > 1.09) {
            sim.applyPointerInput({ onCloth: false, u: proj.u, v: proj.v, dt: 0.016, isDown: false });
          } else {
            pointerState.currentU = clamp(proj.u, 0, 1);
            pointerState.currentV = clamp(proj.v, 0, 1);
          }
        }
      } else if (pointerState.mode === 'orbit' && pointerState.hasDragged) {
        userOrbitYaw = clamp(userOrbitYaw - dx * 0.0045, -0.44, 0.44);
        userOrbitPitch = clamp(userOrbitPitch + dy * 0.0035, -0.22, 0.28);
      }
    }

    function advanceToNextStageSmooth() {
      clearAutoTimer = 0;
      userOrbitYaw *= 0.35;
      userOrbitPitch *= 0.35;
      sim.applyTapInput({ target: 'next_stage' });
      rebuildStageClothMesh();
    }

    function onPointerUp() {
      if (!pointerState.isDown) return;
      var duration = performance.now() - pointerState.downTime;
      var isTap = (!pointerState.hasDragged && duration < 280);

      if (pointerState.mode === 'carafe') {
        carafeTriggerAnim = 1.0;
        sim.applyTapInput({ target: 'carafe' });
        audio.playCarafeRefresh();
        var lay = STAGE_LAYOUTS[sim.stageIndex];
        for (var m = 0; m < 14; m++) {
          spawnSteamWorld(
            lay.center.x + (Math.random() - 0.5) * 0.85,
            lay.center.y + 0.08,
            lay.center.z + (Math.random() - 0.5) * 0.65,
            0.75,
            true
          );
        }
        updateClothGeometryFromSim();
      } else if (pointerState.mode === 'next_stage' && isTap) {
        advanceToNextStageSmooth();
      } else if (pointerState.mode === 'rest' && isTap) {
        sim.applyTapInput({ target: 'off_cloth', u: -0.25, v: 0.5 });
        audio.playSteamBurst();
        var rPos = STAGE_LAYOUTS[sim.stageIndex].restPos;
        for (var r = 0; r < 8; r++) {
          spawnSteamWorld(rPos.x, rPos.y + 0.06, rPos.z, 0.65, true);
        }
      } else if (pointerState.mode === 'cloth' && isTap) {
        if (sim.stateId === STATE_IDS.STAGE_CLEAR_CASCADE) {
          advanceToNextStageSmooth();
        } else {
          buttonPressAnim = 1.0;
          sim.applyTapInput({ target: 'cloth', u: pointerState.currentU, v: pointerState.currentV });
          audio.playSteamBurst();
          updateClothGeometryFromSim();
        }
      } else if (pointerState.mode === 'orbit' && isTap) {
        sim.applyTapInput({ target: 'off_cloth', u: -0.25, v: 0.5 });
      }

      sim.isPressing = false;
      sim.ironSpeed = 0;
      pointerState.isDown = false;
      pointerState.mode = 'none';
    }

    var domEl = renderer.domElement;
    domEl.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);

    function onResize() {
      var w = container.clientWidth || window.innerWidth;
      var h = Math.max(1, container.clientHeight || window.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    }
    window.addEventListener('resize', onResize);

    // =========================================================================
    // メインアニメーション＆熱伝導シミュレーションループ
    // =========================================================================
    var lastTime = performance.now();
    var elapsedTotal = 0;

    function animate(now) {
      requestAnimationFrame(animate);
      var dt = clamp((now - lastTime) * 0.001, 0.001, 0.05);
      lastTime = now;
      elapsedTotal += dt;

      if (pointerState.isDown && pointerState.mode === 'cloth') {
        var holdMs = now - pointerState.downTime;
        if (pointerState.hasDragged || holdMs >= 160) {
          var du = pointerState.currentU - pointerState.lastU;
          var dv = pointerState.currentV - pointerState.lastV;
          pointerState.lastU = pointerState.currentU;
          pointerState.lastV = pointerState.currentV;
          sim.applyPointerInput({
            onCloth: true,
            u: pointerState.currentU,
            v: pointerState.currentV,
            du: du,
            dv: dv,
            dt: dt,
            isDown: true
          });
        } else {
          sim.stepPhysics(dt, null);
        }
      } else {
        sim.stepPhysics(dt, null);
      }

      if (sim.chainCascadeCount > prevCascadeCount) {
        prevCascadeCount = sim.chainCascadeCount;
        audio.playCascadeShimmer(sim.stateId === STATE_IDS.STAGE_CLEAR_CASCADE);
      }
      if (sim.stateId !== prevStateId) {
        if (sim.stateId === STATE_IDS.STAGE_CLEAR_CASCADE) {
          audio.playCascadeShimmer(true);
          clearAutoTimer = 0;
        } else if (sim.stateId === STATE_IDS.THERMAL_OVERLOAD_LOCK) {
          audio.playSafetyTrip();
        }
        prevStateId = sim.stateId;
      }

      if (sim.stateId === STATE_IDS.STAGE_CLEAR_CASCADE) {
        clearAutoTimer += dt;
        if (clearAutoTimer >= 2.45 && sim.stageIndex < 2) {
          advanceToNextStageSmooth();
        }
      }

      var steamRateSum = 0;
      for (var i = 0; i < sim.count; i += 4) steamRateSum += sim.steamFlux[i];
      audio.updateContinuous(sim.isPressing, sim.ironSpeed, steamRateSum);

      updateClothGeometryFromSim();
      updateSteamParticles(dt, elapsedTotal);
      updateOutdoorLaundryBreeze(elapsedTotal);
      updateIronAndCamera(dt, elapsedTotal);

      renderer.render(scene, camera);
    }

    // 初期フレームでカメラとアイロン位置を即座に収束させる
    updateIronAndCamera(1.0, 0);
    camPosCurrent.copy(STAGE_LAYOUTS[0].camBase);
    camLookCurrent.copy(STAGE_LAYOUTS[0].camLook);
    camera.position.copy(camPosCurrent);
    camera.lookAt(camLookCurrent);
    renderer.render(scene, camera);

    // 公開検証フック（自動テスト・完了条件検証・段階切替検査用）
    window.__ironGameDebug = {
      sim: sim,
      materials: mats,
      scene: scene,
      camera: camera,
      renderer: renderer,
      setStageForInspection: function (idx) {
        sim.initStage(idx, true);
        rebuildStageClothMesh();
        var lay = STAGE_LAYOUTS[sim.stageIndex];
        camPosCurrent.copy(lay.camBase);
        camLookCurrent.copy(lay.camLook);
        camera.position.copy(camPosCurrent);
        camera.lookAt(camLookCurrent);
        updateIronAndCamera(1.0, elapsedTotal);
        renderer.render(scene, camera);
      },
      verifyInteractiveStates: function () {
        return HeatClothSim.verifyInteractiveStateTransitions();
      }
    };

    requestAnimationFrame(animate);
  }

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    startGame();
  } else {
    window.addEventListener('load', startGame);
  }
})();

/*
================================================================================
【インタラクティブ実装の完了条件4：3つの異なる具体的入力値と排他的到達状態の対応関係】
（HeatClothSim.verifyInteractiveStateTransitions() / window.__ironGameDebug.verifyInteractiveStates() にて検証済み）
--------------------------------------------------------------------------------
1. 範囲中央の心地よい外縁向きスイープ入力（目標成立状態）
   - 具体的入力値: onCloth=true, u: 0.50→1.00 / 0.52→0.00 (各行 v∈{0.08..0.92}), du=±0.028, dt=0.048s (speed ≈ 0.72 m/s)
   - 発火条件式  : overheatedCellCount === 0 && jammedCellCount === 0 && stageCrispRatio >= config.clearThreshold (0.91)
   - 到達状態ID  : STATE_STAGE_CLEAR_CASCADE
   - 発生する構造変化:
     (表示要素) 陽光達成ハローリング(clearHaloRing)出現、サイド棚にU字折りリネン束(foldedBundleMeshes)が新規積層、アイロンがレスト台へ自動帰還
     (物理・論理ステータス) ironStatus='STAGE_COMPLETE_REST', 全布格子が滑らかな高光沢張力面へ遷移
     (次に実行可能な操作) canDragCloth=false, canAdvanceStage=true（布または棚タップ／2.45秒経過で次段階へ移行）

2. 有効速度最小値（無移動連続押下）による局所熱過負荷入力（自動補正を行わない目標不成立状態①：過負荷破綻）
   - 具体的入力値: onCloth=true, u=0.50, v=0.50, du=0.0, dv=0.0, dt=0.05s × 65step (speed = 0.0 m/s の同一点連続押し付け)
   - 発火条件式  : speed < 0.04 && stationaryDwell >= 1.65 && nextTemp[k] >= 1.0 && moisture[k] < 0.08 → overheatedCellCount > 0
   - 到達状態ID  : STATE_THERMAL_OVERLOAD_LOCK
   - 発生する構造変化:
     (表示要素) アイロン上部の3D真鍮安全弁プランジャー(safetyValvePlunger)が上方+0.055m突出し赤琥珀発光、布上に過熱ハローリング(scorchHaloMesh)とガラス霧吹き波紋リング(carafeRippleRing)が出現
     (物理・論理ステータス) ironStatus='SAFETY_LOCKED'（時間経過による自動回復なし）
     (次に実行可能な操作) canDragCloth=false, canSteamTapCloth=false, canTapWaterCarafe=true（3D透明ガラス霧吹きのタップによる冷却ミスト解放のみ実行可能）

3. 高速逆方向押し込み入力による二重折れジワ制約違反（自動補正を行わない目標不成立状態②：折れ込み破綻）
   - 具体的入力値: onCloth=true, u: 0.96→0.56 (v=0.50), du=-0.04, dt=0.02s × 10step (speed = 2.48 m/s, inwardDot = +1.0)
   - 発火条件式  : speed > 1.85 && inwardDot > 0.55 && Math.abs(nextHeight[k]) >= config.wrinkleAmp * 1.32 → jammedCellCount > 0
   - 到達状態ID  : STATE_CREASE_JAM_BREAKDOWN
   - 発生する構造変化:
     (表示要素) 布頂点そのものが鋭い二重折れピンチ尾根（急峻な三角屋根断面）に物理隆起し、ガラス霧吹き誘導波紋リングが脈動
     (物理・論理ステータス) ironStatus='CREASE_BLOCKED', jammed[k]=1（時間経過や乾式ドラッグでは平滑化されない非自動補正状態）
     (次に実行可能な操作) 折れジワ箇所への直接タップによる高圧スチーム噴射（moisture[k] >= 0.42 で折れジワ解放）または霧吹きタップによる全体ミストリセットが必要
================================================================================
*/
