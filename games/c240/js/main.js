/**
 * js/main.js
 * Three.js 真の3Dレンダリング・InstancedMesh里山構築・透視投影追従カメラ・タップ＆ドラッグ操作制御
 */
(function () {
  'use strict';

  var Mech = window.MikanMechanism;
  var TexGen = window.MikanTextures;
  var AudioGen = window.MikanAudio;

  var container = document.getElementById('viewport');
  var canvas = document.getElementById('stage');
  var sound = AudioGen.createSoundEngine();

  // Renderer 初期化（影・トーンマッピング有効、白飛び防止の適正露出）
  var renderer = new THREE.WebGLRenderer({
    canvas: canvas,
    antialias: true,
    powerPreference: 'high-performance'
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  if ('outputColorSpace' in renderer && THREE.SRGBColorSpace) {
    renderer.outputColorSpace = THREE.SRGBColorSpace;
  } else if ('outputEncoding' in renderer && THREE.sRGBEncoding) {
    renderer.outputEncoding = THREE.sRGBEncoding;
  }
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;

  var scene = new THREE.Scene();
  // 遠景の奥行きを作る夕暮れ里山フォグ（パステルベタ塗りを避けた温かみのある琥珀霞）
  scene.fog = new THREE.FogExp2(0xd69664, 0.0062);

  // 真の3D透視投影カメラ
  var camera = new THREE.PerspectiveCamera(
    46,
    (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight),
    0.2,
    420
  );

  // =========================================================================
  // 1. 全プロシージャルテクスチャ & 全マテリアル生成（単色マテリアル禁止・全対応表明記）
  // =========================================================================
  var texGround = TexGen.createGroundEarthGrassTextures(THREE);
  var texWood = TexGen.createCedarWoodTextures(THREE);
  var texStone = TexGen.createStoneMasonryTextures(THREE);
  var texMikan = TexGen.createMikanPeelTextures(THREE);
  var texClothIndigo = TexGen.createKasuriFabricTextures(THREE, [36, 58, 96], [218, 224, 236]);
  var texClothPersimmon = TexGen.createKasuriFabricTextures(THREE, [178, 66, 42], [244, 214, 168]);
  var texBamboo = TexGen.createWovenBambooTextures(THREE);
  var texMetal = TexGen.createWroughtMetalTextures(THREE);
  var texWater = TexGen.createWaterRipplesTextures(THREE);
  var texFoliage = TexGen.createCitrusFoliageTextures(THREE);
  var texBark = TexGen.createTreeBarkTextures(THREE);
  var texSkin = TexGen.createOrganicDetailTextures(THREE, 'skin');
  var texHair = TexGen.createOrganicDetailTextures(THREE, 'hair');
  var texWashi = TexGen.createOrganicDetailTextures(THREE, 'washi');
  var texShadowAO = TexGen.createContactShadowTexture(THREE);
  var texRipple = TexGen.createRippleRingTexture(THREE);

  var materials = {
    matGroundRoadAndGrass: new THREE.MeshStandardMaterial({
      map: texGround.map,
      bumpMap: texGround.bumpMap,
      bumpScale: 0.085,
      roughnessMap: texGround.roughnessMap,
      roughness: 0.92,
      metalness: 0.03,
      vertexColors: true
    }),
    matCedarWood: new THREE.MeshStandardMaterial({
      map: texWood.map,
      bumpMap: texWood.bumpMap,
      bumpScale: 0.045,
      roughnessMap: texWood.roughnessMap,
      roughness: 0.76,
      metalness: 0.05
    }),
    matStoneMasonry: new THREE.MeshStandardMaterial({
      map: texStone.map,
      bumpMap: texStone.bumpMap,
      bumpScale: 0.075,
      roughnessMap: texStone.roughnessMap,
      roughness: 0.84,
      metalness: 0.06
    }),
    matMikanPeel: new THREE.MeshStandardMaterial({
      map: texMikan.map,
      bumpMap: texMikan.bumpMap,
      bumpScale: 0.022,
      roughnessMap: texMikan.roughnessMap,
      roughness: 0.34,
      metalness: 0.04
    }),
    matKasuriClothIndigo: new THREE.MeshStandardMaterial({
      map: texClothIndigo.map,
      bumpMap: texClothIndigo.bumpMap,
      bumpScale: 0.032,
      roughnessMap: texClothIndigo.roughnessMap,
      roughness: 0.90,
      metalness: 0.02
    }),
    matKasuriClothPersimmon: new THREE.MeshStandardMaterial({
      map: texClothPersimmon.map,
      bumpMap: texClothPersimmon.bumpMap,
      bumpScale: 0.032,
      roughnessMap: texClothPersimmon.roughnessMap,
      roughness: 0.88,
      metalness: 0.02,
      side: THREE.DoubleSide
    }),
    matWovenBamboo: new THREE.MeshStandardMaterial({
      map: texBamboo.map,
      bumpMap: texBamboo.bumpMap,
      bumpScale: 0.05,
      roughnessMap: texBamboo.roughnessMap,
      roughness: 0.64,
      metalness: 0.04,
      side: THREE.DoubleSide
    }),
    matWroughtIron: new THREE.MeshStandardMaterial({
      map: texMetal.map,
      bumpMap: texMetal.bumpMap,
      bumpScale: 0.035,
      roughnessMap: texMetal.roughnessMap,
      roughness: 0.42,
      metalness: 0.82
    }),
    matWaterSurface: new THREE.MeshStandardMaterial({
      map: texWater.map,
      bumpMap: texWater.bumpMap,
      bumpScale: 0.055,
      roughnessMap: texWater.roughnessMap,
      roughness: 0.16,
      metalness: 0.22
    }),
    matOrchardFoliage: new THREE.MeshStandardMaterial({
      map: texFoliage.map,
      bumpMap: texFoliage.bumpMap,
      bumpScale: 0.05,
      roughnessMap: texFoliage.roughnessMap,
      roughness: 0.66,
      metalness: 0.03,
      side: THREE.DoubleSide
    }),
    matTreeBark: new THREE.MeshStandardMaterial({
      map: texBark.map,
      bumpMap: texBark.bumpMap,
      bumpScale: 0.07,
      roughnessMap: texBark.roughnessMap,
      roughness: 0.90,
      metalness: 0.02
    }),
    matCharacterSkin: new THREE.MeshStandardMaterial({
      map: texSkin.map,
      bumpMap: texSkin.bumpMap,
      bumpScale: 0.012,
      roughnessMap: texSkin.roughnessMap,
      roughness: 0.68,
      metalness: 0.02
    }),
    matCharacterHair: new THREE.MeshStandardMaterial({
      map: texHair.map,
      bumpMap: texHair.bumpMap,
      bumpScale: 0.024,
      roughnessMap: texHair.roughnessMap,
      roughness: 0.56,
      metalness: 0.06
    }),
    matWashiLantern: new THREE.MeshStandardMaterial({
      map: texWashi.map,
      bumpMap: texWashi.bumpMap,
      bumpScale: 0.025,
      roughnessMap: texWashi.roughnessMap,
      roughness: 0.78,
      metalness: 0.02,
      emissive: new THREE.Color(0xff9428),
      emissiveMap: texWashi.map,
      emissiveIntensity: 0.0
    }),
    matContactShadowAO: new THREE.MeshBasicMaterial({
      map: texShadowAO.map,
      alphaMap: texShadowAO.alphaMap,
      transparent: true,
      opacity: 0.56,
      depthWrite: false
    }),
    matDiegeticRipple: new THREE.MeshBasicMaterial({
      map: texRipple.map,
      alphaMap: texRipple.alphaMap,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      side: THREE.DoubleSide
    }),
    matSkyDome: new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uSunDir: { value: new THREE.Vector3(0.52, 0.34, 0.78).normalize() }
      },
      vertexShader: [
        'varying vec3 vWorldDir;',
        'void main() {',
        '  vec4 wp = modelMatrix * vec4(position, 1.0);',
        '  vWorldDir = normalize(position);',
        '  gl_Position = projectionMatrix * viewMatrix * wp;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform vec3 uSunDir;',
        'varying vec3 vWorldDir;',
        'void main() {',
        '  vec3 d = normalize(vWorldDir);',
        '  float h = clamp(d.y, -0.15, 1.0);',
        '  vec3 zenith = vec3(0.11, 0.27, 0.52);',
        '  vec3 midSky = vec3(0.32, 0.56, 0.76);',
        '  vec3 horizon = vec3(0.91, 0.63, 0.39);',
        '  vec3 groundTint = vec3(0.52, 0.34, 0.24);',
        '  vec3 col = mix(horizon, midSky, smoothstep(0.0, 0.36, h));',
        '  col = mix(col, zenith, smoothstep(0.32, 0.88, h));',
        '  if (h < 0.0) col = mix(horizon, groundTint, clamp(-h * 5.0, 0.0, 1.0));',
        '  float sunAmt = max(0.0, dot(d, uSunDir));',
        '  col += vec3(1.0, 0.74, 0.42) * pow(sunAmt, 14.0) * 0.34;',
        '  col += vec3(1.0, 0.88, 0.68) * pow(sunAmt, 140.0) * 0.45;',
        '  gl_FragColor = vec4(col, 1.0);',
        '}'
      ].join('\n')
    })
  };

  // 空ドーム配置
  var skyDome = new THREE.Mesh(new THREE.SphereGeometry(340, 32, 20), materials.matSkyDome);
  scene.add(skyDome);

  // =========================================================================
  // 2. 光源設計（飽和した中間色と立体的な暗部を作る夕陽キーライト＋空地面バウンス光）
  // =========================================================================
  var hemiLight = new THREE.HemisphereLight(0x82b3dc, 0x4b311e, 0.62);
  scene.add(hemiLight);

  var sunLight = new THREE.DirectionalLight(0xffdfb0, 1.28);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.width = 2048;
  sunLight.shadow.mapSize.height = 2048;
  sunLight.shadow.camera.near = 1.0;
  sunLight.shadow.camera.far = 95.0;
  var dCam = 22.0;
  sunLight.shadow.camera.left = -dCam;
  sunLight.shadow.camera.right = dCam;
  sunLight.shadow.camera.top = dCam;
  sunLight.shadow.camera.bottom = -dCam;
  sunLight.shadow.bias = -0.0006;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // 集荷場祝い提灯の暖色ポイントライト
  var depotLanternLight = new THREE.PointLight(0xff9933, 0.0, 14.0, 2.0);
  scene.add(depotLanternLight);

  // =========================================================================
  // 3. 滑らかな高分割ジオメトリ生成ヘルパー（素の直方体・低分割球の排除）
  // =========================================================================

  /**
   * 温州みかん形状（扁平回転楕円体 + 8房の微かな膨らみ + ヘタ・花落ちのくぼみ）
   */
  function createSculptedMikanGeometry(radius) {
    var geom = new THREE.SphereGeometry(radius, 26, 18);
    var pos = geom.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);
      var ny = y / radius;
      var phi = Math.atan2(z, x);
      var eq = Math.sqrt(Math.max(0.0, 1.0 - ny * ny));
      // 8房の穏やかな凹凸
      var lobe = 1.0 + 0.024 * Math.cos(8.0 * phi) * eq;
      // 上下極のへこみ
      var poleDimple = 1.0 - 0.14 * Math.exp(-eq * eq * 14.0);
      pos.setXYZ(i, x * lobe, y * 0.80 * poleDimple, z * lobe);
    }
    geom.computeVertexNormals();
    return geom;
  }

  /**
   * 面取り木板ジオメトリ（ExtrudeGeometry bevel付き）
   */
  function createBeveledPlankGeometry(width, thickness, length, bevel) {
    var b = bevel || 0.014;
    var hw = Math.max(0.01, width * 0.5 - b);
    var ht = Math.max(0.008, thickness * 0.5 - b);
    var shape = new THREE.Shape();
    shape.moveTo(-hw, -ht);
    shape.lineTo(hw, -ht);
    shape.lineTo(hw, ht);
    shape.lineTo(-hw, ht);
    shape.closePath();

    var extrude = new THREE.ExtrudeGeometry(shape, {
      depth: Math.max(0.02, length - 2 * b),
      bevelEnabled: true,
      bevelSegments: 3,
      steps: 1,
      bevelSize: b,
      bevelThickness: b
    });
    extrude.center();
    return extrude;
  }

  /**
   * 回転体による丸みのある手足・胴体カプセル代替ジオメトリ（r128完全対応）
   */
  function createRoundedLimbGeometry(rTop, rBot, len, radialSegs) {
    var pts = [];
    var half = len * 0.5;
    var capSteps = 5;
    for (var i = 0; i <= capSteps; i++) {
      var a = (i / capSteps) * (Math.PI * 0.5);
      pts.push(new THREE.Vector2(Math.sin(a) * rBot, -half - Math.cos(a) * rBot * 0.75));
    }
    for (var j = 0; j <= capSteps; j++) {
      var b = (j / capSteps) * (Math.PI * 0.5);
      pts.push(new THREE.Vector2(Math.cos(b) * rTop, half + Math.sin(b) * rTop * 0.75));
    }
    var g = new THREE.LatheGeometry(pts, radialSegs || 16);
    g.computeVertexNormals();
    return g;
  }

  // =========================================================================
  // 4. 主役メッシュ構築：木の荷車（にぐるま）・押し手・後ろの子（背負いかご付き）
  // =========================================================================

  function buildSpokedWheel() {
    var wheel = new THREE.Group();
    // 木の車輪リム
    var woodRim = new THREE.Mesh(new THREE.TorusGeometry(0.282, 0.027, 14, 36), materials.matCedarWood);
    woodRim.castShadow = true;
    woodRim.receiveShadow = true;
    wheel.add(woodRim);

    // 外周の鍛造鉄箍（かなたが）
    var ironTire = new THREE.Mesh(new THREE.TorusGeometry(0.308, 0.011, 12, 36), materials.matWroughtIron);
    ironTire.castShadow = true;
    wheel.add(ironTire);

    // 回転体ハブ（轂）
    var hubPts = [
      new THREE.Vector2(0.022, -0.075),
      new THREE.Vector2(0.058, -0.065),
      new THREE.Vector2(0.072, 0.0),
      new THREE.Vector2(0.058, 0.065),
      new THREE.Vector2(0.022, 0.075)
    ];
    var hub = new THREE.Mesh(new THREE.LatheGeometry(hubPts, 20), materials.matCedarWood);
    hub.rotation.x = Math.PI * 0.5;
    hub.castShadow = true;
    wheel.add(hub);

    var ironBand = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.066, 0.045, 20), materials.matWroughtIron);
    ironBand.rotation.x = Math.PI * 0.5;
    wheel.add(ironBand);

    // 8本の丸削りスポーク
    var spokeGeom = new THREE.CylinderGeometry(0.013, 0.016, 0.54, 12);
    for (var s = 0; s < 4; s++) {
      var sp = new THREE.Mesh(spokeGeom, materials.matCedarWood);
      sp.rotation.z = (s * Math.PI) / 4.0;
      sp.castShadow = true;
      wheel.add(sp);
    }

    // Z軸回転で進む車輪をX軸車軸向きへ揃える
    wheel.rotation.y = Math.PI * 0.5;
    return wheel;
  }

  function buildHandcart() {
    var root = new THREE.Group();
    var chassis = new THREE.Group();
    chassis.position.y = 0.36;
    root.add(chassis);

    // 底板4枚の面取り杉板
    var bedPlankGeom = createBeveledPlankGeometry(0.205, 0.036, 1.06, 0.01);
    for (var i = 0; i < 4; i++) {
      var plank = new THREE.Mesh(bedPlankGeom, materials.matCedarWood);
      plank.position.set((i - 1.5) * 0.215, 0.14, 0.0);
      plank.castShadow = true;
      plank.receiveShadow = true;
      chassis.add(plank);
    }

    // 荷台に敷かれた茜色の緩衝木綿布
    var linerGeom = createBeveledPlankGeometry(0.76, 0.018, 0.92, 0.007);
    var liner = new THREE.Mesh(linerGeom, materials.matKasuriClothPersimmon);
    liner.position.set(0, 0.162, 0);
    liner.receiveShadow = true;
    chassis.add(liner);

    // 四方の面取り木枠柵（みかん下段を支える縁）
    var sideRailGeom = createBeveledPlankGeometry(0.042, 0.145, 1.04, 0.01);
    var railL = new THREE.Mesh(sideRailGeom, materials.matCedarWood);
    railL.position.set(-0.43, 0.225, 0);
    railL.castShadow = true;
    chassis.add(railL);

    var railR = new THREE.Mesh(sideRailGeom, materials.matCedarWood);
    railR.position.set(0.43, 0.225, 0);
    railR.castShadow = true;
    chassis.add(railR);

    var endRailGeom = createBeveledPlankGeometry(0.90, 0.145, 0.044, 0.01);
    var railF = new THREE.Mesh(endRailGeom, materials.matCedarWood);
    railF.position.set(0, 0.225, 0.51);
    railF.castShadow = true;
    chassis.add(railF);

    var railB = new THREE.Mesh(endRailGeom, materials.matCedarWood);
    railB.position.set(0, 0.225, -0.51);
    railB.castShadow = true;
    chassis.add(railB);

    // 四隅の金属補強隅金具と丸柱
    var postGeom = createRoundedLimbGeometry(0.026, 0.028, 0.20, 14);
    var bracketGeom = createBeveledPlankGeometry(0.056, 0.05, 0.056, 0.008);
    var corners = [[-0.43, -0.50], [0.43, -0.50], [-0.43, 0.50], [0.43, 0.50]];
    for (var c = 0; c < corners.length; c++) {
      var post = new THREE.Mesh(postGeom, materials.matCedarWood);
      post.position.set(corners[c][0], 0.24, corners[c][1]);
      post.castShadow = true;
      chassis.add(post);

      var brk = new THREE.Mesh(bracketGeom, materials.matWroughtIron);
      brk.position.set(corners[c][0], 0.16, corners[c][1]);
      chassis.add(brk);
    }

    // 曲げ木の押し柄（左右2本のCatmullRom TubeGeometry + 横握り棒）
    for (var side = -1; side <= 1; side += 2) {
      var curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.36, 0.11, 0.35),
        new THREE.Vector3(side * 0.36, 0.11, -0.46),
        new THREE.Vector3(side * 0.35, 0.24, -0.82),
        new THREE.Vector3(side * 0.33, 0.44, -1.12)
      ]);
      var shaftGeom = new THREE.TubeGeometry(curve, 26, 0.026, 12, false);
      var shaft = new THREE.Mesh(shaftGeom, materials.matCedarWood);
      shaft.castShadow = true;
      chassis.add(shaft);
    }

    var handleBar = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.74, 18), materials.matCedarWood);
    handleBar.rotation.z = Math.PI * 0.5;
    handleBar.position.set(0, 0.44, -1.12);
    handleBar.castShadow = true;
    chassis.add(handleBar);

    // 鍛造鉄の車軸と軸受け
    var axle = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 1.06, 16), materials.matWroughtIron);
    axle.rotation.z = Math.PI * 0.5;
    axle.position.set(0, -0.05, 0.04);
    chassis.add(axle);

    var wheelL = buildSpokedWheel();
    wheelL.position.set(-0.52, 0.31, 0.04);
    root.add(wheelL);

    var wheelR = buildSpokedWheel();
    wheelR.position.set(0.52, 0.31, 0.04);
    root.add(wheelR);

    return {
      root: root,
      chassis: chassis,
      wheelL: wheelL,
      wheelR: wheelR
    };
  }

  /**
   * 押し手・後ろの子の3Dキャラクター構築（回転体胴体・麦わら帽子・関節手足・背負いかご）
   */
  function buildChildCharacter(options) {
    var scale = options.scale || 1.0;
    var clothMat = options.clothMat;
    var withBasket = Boolean(options.withBasket);

    var group = new THREE.Group();
    group.scale.set(scale, scale, scale);

    var bodyPivot = new THREE.Group();
    bodyPivot.position.y = 0.42;
    group.add(bodyPivot);

    // 絣の半纏・仕事着（回転体）
    var tunicPts = [
      new THREE.Vector2(0.02, 0.0),
      new THREE.Vector2(0.20, 0.02),
      new THREE.Vector2(0.18, 0.22),
      new THREE.Vector2(0.145, 0.44),
      new THREE.Vector2(0.07, 0.48)
    ];
    var torso = new THREE.Mesh(new THREE.LatheGeometry(tunicPts, 22), clothMat);
    torso.castShadow = true;
    torso.receiveShadow = true;
    bodyPivot.add(torso);

    // 帯（別色の布アクセント）
    var sash = new THREE.Mesh(
      new THREE.TorusGeometry(0.168, 0.026, 10, 24),
      options.sashMat || materials.matKasuriClothPersimmon
    );
    sash.rotation.x = Math.PI * 0.5;
    sash.position.y = 0.19;
    bodyPivot.add(sash);

    // 頭部
    var headGroup = new THREE.Group();
    headGroup.position.set(0, 0.63, 0.02);
    bodyPivot.add(headGroup);

    var head = new THREE.Mesh(new THREE.SphereGeometry(0.158, 26, 20), materials.matCharacterSkin);
    head.castShadow = true;
    headGroup.add(head);

    // 髪（丸みのあるおかっぱボブ）
    var hair = new THREE.Mesh(
      new THREE.SphereGeometry(0.166, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.62),
      materials.matCharacterHair
    );
    hair.rotation.x = -0.18;
    hair.castShadow = true;
    headGroup.add(hair);

    // 編み麦わら帽子（回転体）
    var hatPts = [
      new THREE.Vector2(0.0, 0.14),
      new THREE.Vector2(0.11, 0.125),
      new THREE.Vector2(0.165, 0.04),
      new THREE.Vector2(0.285, 0.005),
      new THREE.Vector2(0.30, -0.01)
    ];
    var hat = new THREE.Mesh(new THREE.LatheGeometry(hatPts, 26), materials.matWovenBamboo);
    hat.position.set(0, 0.10, -0.02);
    hat.rotation.x = -0.16;
    hat.castShadow = true;
    headGroup.add(hat);

    // 瞳（文字・記号ではなく立体球パーツ）
    var eyeGeom = new THREE.SphereGeometry(0.018, 12, 10);
    var eyeL = new THREE.Mesh(eyeGeom, materials.matCharacterHair);
    eyeL.position.set(-0.052, -0.01, 0.146);
    var eyeR = new THREE.Mesh(eyeGeom, materials.matCharacterHair);
    eyeR.position.set(0.052, -0.01, 0.146);
    headGroup.add(eyeL);
    headGroup.add(eyeR);

    // 左右の腕
    var armGeom = createRoundedLimbGeometry(0.044, 0.038, 0.28, 14);
    var handGeom = new THREE.SphereGeometry(0.042, 14, 12);

    function makeArm(xOff) {
      var pivot = new THREE.Group();
      pivot.position.set(xOff, 0.41, 0.02);
      var sleeve = new THREE.Mesh(armGeom, clothMat);
      sleeve.position.y = -0.13;
      sleeve.castShadow = true;
      pivot.add(sleeve);
      var hand = new THREE.Mesh(handGeom, materials.matCharacterSkin);
      hand.position.y = -0.28;
      hand.castShadow = true;
      pivot.add(hand);
      bodyPivot.add(pivot);
      return pivot;
    }

    var armL = makeArm(-0.19);
    var armR = makeArm(0.19);

    // 左右の脚
    var legGeom = createRoundedLimbGeometry(0.052, 0.044, 0.28, 14);
    var shoeGeom = createRoundedLimbGeometry(0.045, 0.042, 0.12, 12);

    function makeLeg(xOff) {
      var pivot = new THREE.Group();
      pivot.position.set(xOff, 0.40, 0);
      var leg = new THREE.Mesh(legGeom, materials.matKasuriClothIndigo);
      leg.position.y = -0.17;
      leg.castShadow = true;
      pivot.add(leg);
      var shoe = new THREE.Mesh(shoeGeom, materials.matWovenBamboo);
      shoe.rotation.x = Math.PI * 0.5;
      shoe.position.set(0, -0.34, 0.03);
      shoe.castShadow = true;
      pivot.add(shoe);
      group.add(pivot);
      return pivot;
    }

    var legL = makeLeg(-0.085);
    var legR = makeLeg(0.085);

    // 後ろの子用の背負い竹かご（中が空洞の回転体＋中に積まれるみかんスロット）
    var basketGroup = null;
    var basketMikanMeshes = [];
    if (withBasket) {
      basketGroup = new THREE.Group();
      basketGroup.position.set(0, 0.28, -0.22);
      basketGroup.rotation.x = -0.14;
      var bPts = [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.12, 0.01),
        new THREE.Vector2(0.16, 0.15),
        new THREE.Vector2(0.20, 0.32),
        new THREE.Vector2(0.215, 0.35)
      ];
      var basketMesh = new THREE.Mesh(new THREE.LatheGeometry(bPts, 22), materials.matWovenBamboo);
      basketMesh.castShadow = true;
      basketMesh.receiveShadow = true;
      basketGroup.add(basketMesh);

      var mGeomSmall = createSculptedMikanGeometry(0.078);
      for (var bm = 0; bm < 10; bm++) {
        var bMk = new THREE.Mesh(mGeomSmall, materials.matMikanPeel);
        var ang = bm * 2.1;
        var rr = (bm < 3) ? 0.06 : 0.095;
        bMk.position.set(Math.cos(ang) * rr, 0.12 + Math.floor(bm / 3) * 0.085, Math.sin(ang) * rr);
        bMk.visible = false;
        bMk.castShadow = true;
        basketGroup.add(bMk);
        basketMikanMeshes.push(bMk);
      }
      bodyPivot.add(basketGroup);
    }

    return {
      group: group,
      bodyPivot: bodyPivot,
      headGroup: headGroup,
      armL: armL,
      armR: armR,
      legL: legL,
      legR: legR,
      basketMikanMeshes: basketMikanMeshes
    };
  }

  var cartObj = buildHandcart();
  scene.add(cartObj.root);

  var pusherChar = buildChildCharacter({
    scale: 1.0,
    clothMat: materials.matKasuriClothIndigo,
    sashMat: materials.matKasuriClothPersimmon,
    withBasket: false
  });
  scene.add(pusherChar.group);

  var followerChar = buildChildCharacter({
    scale: 0.86,
    clothMat: materials.matKasuriClothPersimmon,
    sashMat: materials.matKasuriClothIndigo,
    withBasket: true
  });
  scene.add(followerChar.group);

  // =========================================================================
  // 5. 地形（3段階の坂・コブ・くぼみ）・水路・入り江の海面・集荷場の構築
  // =========================================================================

  function buildTerrainAndEnvironment() {
    var sSegs = 280;
    var wSegs = 38;
    var sMin = -6.0;
    var sMax = Mech.MAX_ROAD_S + 10.0;
    var halfWidth = 15.0;

    var geom = new THREE.BufferGeometry();
    var positions = new Float32Array((sSegs + 1) * (wSegs + 1) * 3);
    var colors = new Float32Array((sSegs + 1) * (wSegs + 1) * 3);
    var uvs = new Float32Array((sSegs + 1) * (wSegs + 1) * 2);
    var indices = [];

    var ptr = 0;
    var uvPtr = 0;
    for (var is = 0; is <= sSegs; is++) {
      var s = sMin + (is / sSegs) * (sMax - sMin);
      var prof = Mech.getRoadProfile(s);
      var cosY = Math.cos(prof.yaw);
      var sinY = Math.sin(prof.yaw);

      // 段階ごとの微妙な土色・草色変化（頂点カラーでテクスチャに乗算）
      var stg = prof.stageIndex;
      var tintR = stg === 1 ? 0.94 : (stg === 2 ? 1.03 : (stg === 3 ? 0.96 : 1.0));
      var tintG = stg === 1 ? 0.93 : (stg === 2 ? 0.95 : (stg === 3 ? 0.96 : 1.02));
      var tintB = stg === 1 ? 0.95 : (stg === 2 ? 0.88 : (stg === 3 ? 0.96 : 0.95));

      for (var iw = 0; iw <= wSegs; iw++) {
        var u = iw / wSegs; // 0..1
        var lat = (u - 0.5) * 2.0 * halfWidth; // -15..+15 [m]
        var absLat = Math.abs(lat);

        // 道路断面: 幅3.2mのくぼんだ道、右路肩(lat ~ +2.6m)に石水路の溝、外側は段々畑の盛り上がり斜面
        var crossY = 0.0;
        if (absLat < 1.8) {
          // 道の中央がわずかに皿状に落ち着く
          crossY = 0.035 * Math.pow(absLat / 1.8, 2.0);
        } else if (lat > 1.8 && lat < 3.1 && s < Mech.GOAL_S - 2.0) {
          // 右脇の湧き水水路溝
          var brookT = (lat - 2.45) / 0.65;
          crossY = -0.26 * Math.max(0.0, 1.0 - brookT * brookT);
        } else {
          // 左右の里山段々畑テラス（左側が高く、右側が海側へ緩やかに開ける）
          var out = absLat - 1.8;
          if (lat < 0) {
            crossY = 0.35 * out + 0.42 * Math.sin(out * 1.15);
          } else {
            crossY = 0.14 * Math.min(out, 3.2) - 0.24 * Math.max(0.0, out - 3.6);
          }
        }

        // 集荷場広場(s >= GOAL_S - 2)では平坦な広場に広げる
        if (s > Mech.GOAL_S - 4.0) {
          var flatMix = Math.min(1.0, (s - (Mech.GOAL_S - 4.0)) / 6.0);
          var flatCross = absLat < 5.8 ? 0.0 : (lat < 0 ? (absLat - 5.8) * 0.32 : -(absLat - 5.8) * 0.18);
          crossY = crossY * (1.0 - flatMix) + flatCross * flatMix;
        }

        var wx = prof.x + lat * cosY;
        var wz = prof.z - lat * sinY;
        var wy = prof.y + crossY;

        positions[ptr] = wx;
        positions[ptr + 1] = wy;
        positions[ptr + 2] = wz;

        // くぼみ地点の土は少し湿った濃い色にして凹地を視覚的に読み取りやすくする
        var hollowDark = 1.0;
        if (absLat < 2.1) {
          for (var h = 0; h < Mech.HOLLOW_DEFS.length; h++) {
            var hd = Math.abs(s - Mech.HOLLOW_DEFS[h].s) / Mech.HOLLOW_DEFS[h].radius;
            if (hd < 1.0) {
              hollowDark -= 0.14 * (1.0 - hd * hd);
            }
          }
        }

        colors[ptr] = Math.min(1.0, tintR * hollowDark);
        colors[ptr + 1] = Math.min(1.0, tintG * hollowDark);
        colors[ptr + 2] = Math.min(1.0, tintB * hollowDark);
        ptr += 3;

        // テクスチャの中央(0.32..0.68)が土道になるようUVマッピング
        var roadUvU = 0.5 + clampVal(lat / 5.4, -0.48, 0.48);
        uvs[uvPtr] = roadUvU;
        uvs[uvPtr + 1] = (s - sMin) / 140.0;
        uvPtr += 2;
      }
    }

    for (var rs = 0; rs < sSegs; rs++) {
      for (var rw = 0; rw < wSegs; rw++) {
        var a = rs * (wSegs + 1) + rw;
        var b = a + 1;
        var c = a + (wSegs + 1);
        var d = c + 1;
        indices.push(a, c, b);
        indices.push(b, c, d);
      }
    }

    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geom.setIndex(indices);
    geom.computeVertexNormals();

    var terrainMesh = new THREE.Mesh(geom, materials.matGroundRoadAndGrass);
    terrainMesh.receiveShadow = true;
    scene.add(terrainMesh);

    // 路肩を流れる湧き水水路リボンメッシュ
    var brookSegs = 140;
    var brookGeom = new THREE.BufferGeometry();
    var bPos = new Float32Array((brookSegs + 1) * 2 * 3);
    var bUv = new Float32Array((brookSegs + 1) * 2 * 2);
    var bIdx = [];
    for (var bs = 0; bs <= brookSegs; bs++) {
      var sb = -4.0 + (bs / brookSegs) * (Mech.GOAL_S - 1.0);
      var bp = Mech.getRoadProfile(sb);
      var cy = Math.cos(bp.yaw);
      var sy = Math.sin(bp.yaw);
      var latIn = 2.02;
      var latOut = 2.86;
      var pBase = bs * 6;
      bPos[pBase] = bp.x + latIn * cy;
      bPos[pBase + 1] = bp.y - 0.12;
      bPos[pBase + 2] = bp.z - latIn * sy;
      bPos[pBase + 3] = bp.x + latOut * cy;
      bPos[pBase + 4] = bp.y - 0.12;
      bPos[pBase + 5] = bp.z - latOut * sy;

      var uBase = bs * 4;
      bUv[uBase] = 0;
      bUv[uBase + 1] = bs * 0.25;
      bUv[uBase + 2] = 1;
      bUv[uBase + 3] = bs * 0.25;

      if (bs < brookSegs) {
        var i0 = bs * 2;
        bIdx.push(i0, i0 + 2, i0 + 1, i0 + 1, i0 + 2, i0 + 3);
      }
    }
    brookGeom.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
    brookGeom.setAttribute('uv', new THREE.BufferAttribute(bUv, 2));
    brookGeom.setIndex(bIdx);
    brookGeom.computeVertexNormals();
    var brookMesh = new THREE.Mesh(brookGeom, materials.matWaterSurface);
    brookMesh.receiveShadow = true;
    scene.add(brookMesh);

    // 坂の下に広がる入り江の海面と小島（真の3D遠景）
    var seaBay = new THREE.Mesh(new THREE.PlaneGeometry(380, 340, 24, 24), materials.matWaterSurface);
    seaBay.rotation.x = -Math.PI * 0.5;
    seaBay.position.set(78, -6.5, 165);
    seaBay.receiveShadow = true;
    scene.add(seaBay);

    // 入り江に浮かぶ小島（回転体）
    var islandConfigs = [
      { x: 64, z: 188, r: 16, h: 7.5 },
      { x: 108, z: 225, r: 24, h: 11.0 },
      { x: 46, z: 248, r: 13, h: 5.5 }
    ];
    for (var ic = 0; ic < islandConfigs.length; ic++) {
      var cfg = islandConfigs[ic];
      var iPts = [
        new THREE.Vector2(0.0, cfg.h),
        new THREE.Vector2(cfg.r * 0.36, cfg.h * 0.86),
        new THREE.Vector2(cfg.r * 0.72, cfg.h * 0.42),
        new THREE.Vector2(cfg.r, -0.5)
      ];
      var isl = new THREE.Mesh(new THREE.LatheGeometry(iPts, 24), materials.matOrchardFoliage);
      isl.position.set(cfg.x, -6.4, cfg.z);
      scene.add(isl);
    }

    return terrainMesh;
  }

  function clampVal(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  buildTerrainAndEnvironment();

  // =========================================================================
  // 6. 集荷場（ゴール広場）：石畳・東屋・メイン収穫木枠・脇の回収大ざる・祝い提灯
  // =========================================================================
  function buildHarvestDepot() {
    var depotS = Mech.GOAL_S + 7.5;
    var dp = Mech.getRoadProfile(depotS);
    var group = new THREE.Group();
    group.position.set(dp.x, dp.y, dp.z);

    // 円みのある石畳ステージ（回転体）
    var padPts = [
      new THREE.Vector2(0.0, 0.09),
      new THREE.Vector2(4.8, 0.09),
      new THREE.Vector2(5.1, 0.04),
      new THREE.Vector2(5.2, -0.12)
    ];
    var stonePad = new THREE.Mesh(new THREE.LatheGeometry(padPts, 36), materials.matStoneMasonry);
    stonePad.receiveShadow = true;
    group.add(stonePad);

    // 木造集荷東屋（丸柱4本 + 面取り梁 + 茜布の日除け幕）
    var pavGroup = new THREE.Group();
    pavGroup.position.set(1.55, 0.08, 0.4);
    group.add(pavGroup);

    var pillarGeom = new THREE.CylinderGeometry(0.11, 0.13, 2.75, 18);
    var pCoords = [[-1.5, -1.4], [1.5, -1.4], [-1.5, 1.4], [1.5, 1.4]];
    for (var i = 0; i < pCoords.length; i++) {
      var pil = new THREE.Mesh(pillarGeom, materials.matCedarWood);
      pil.position.set(pCoords[i][0], 1.37, pCoords[i][1]);
      pil.castShadow = true;
      pil.receiveShadow = true;
      pavGroup.add(pil);

      var baseStone = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.16, 16), materials.matStoneMasonry);
      baseStone.position.set(pCoords[i][0], 0.08, pCoords[i][1]);
      pavGroup.add(baseStone);
    }

    var beamFB = createBeveledPlankGeometry(3.4, 0.16, 0.18, 0.02);
    var bFront = new THREE.Mesh(beamFB, materials.matCedarWood);
    bFront.position.set(0, 2.68, -1.4);
    bFront.castShadow = true;
    pavGroup.add(bFront);
    var bBack = new THREE.Mesh(beamFB, materials.matCedarWood);
    bBack.position.set(0, 2.68, 1.4);
    bBack.castShadow = true;
    pavGroup.add(bBack);

    var beamLR = createBeveledPlankGeometry(0.18, 0.16, 3.2, 0.02);
    var bLeft = new THREE.Mesh(beamLR, materials.matCedarWood);
    bLeft.position.set(-1.5, 2.68, 0);
    bLeft.castShadow = true;
    pavGroup.add(bLeft);
    var bRight = new THREE.Mesh(beamLR, materials.matCedarWood);
    bRight.position.set(1.5, 2.68, 0);
    bRight.castShadow = true;
    pavGroup.add(bRight);

    // 切妻屋根と布幕
    var roofPlank = createBeveledPlankGeometry(2.15, 0.08, 3.45, 0.018);
    var roofL = new THREE.Mesh(roofPlank, materials.matCedarWood);
    roofL.position.set(-0.92, 3.08, 0);
    roofL.rotation.z = 0.36;
    roofL.castShadow = true;
    pavGroup.add(roofL);

    var roofR = new THREE.Mesh(roofPlank, materials.matCedarWood);
    roofR.position.set(0.92, 3.08, 0);
    roofR.rotation.z = -0.36;
    roofR.castShadow = true;
    pavGroup.add(roofR);

    var awning = new THREE.Mesh(createBeveledPlankGeometry(3.1, 0.32, 0.03, 0.008), materials.matKasuriClothPersimmon);
    awning.position.set(0, 2.45, -1.42);
    pavGroup.add(awning);

    // 祝い和紙提灯4基（山盛り完走 STATE_FULL_HARVEST_DELIVERY で点灯！）
    var lanternPts = [
      new THREE.Vector2(0.0, -0.20),
      new THREE.Vector2(0.13, -0.17),
      new THREE.Vector2(0.19, 0.0),
      new THREE.Vector2(0.13, 0.17),
      new THREE.Vector2(0.0, 0.20)
    ];
    var lanternGeom = new THREE.LatheGeometry(lanternPts, 22);
    var capGeom = new THREE.CylinderGeometry(0.09, 0.10, 0.04, 16);
    var lanternOffsets = [[-1.05, -1.42], [1.05, -1.42], [-1.52, 0.0], [1.52, 0.0]];
    var lanternMeshes = [];
    for (var l = 0; l < lanternOffsets.length; l++) {
      var lGrp = new THREE.Group();
      lGrp.position.set(lanternOffsets[l][0], 2.28, lanternOffsets[l][1]);
      var body = new THREE.Mesh(lanternGeom, materials.matWashiLantern);
      lGrp.add(body);
      var capT = new THREE.Mesh(capGeom, materials.matWroughtIron);
      capT.position.y = 0.20;
      lGrp.add(capT);
      var capB = new THREE.Mesh(capGeom, materials.matWroughtIron);
      capB.position.y = -0.20;
      lGrp.add(capB);
      pavGroup.add(lGrp);
      lanternMeshes.push(lGrp);
    }

    depotLanternLight.position.set(dp.x + 1.55, dp.y + 2.1, dp.z + 0.2);

    // 【蓄積①の器】大型木枠（届けたみかんの山が積み上がる枡）
    var crateGroup = new THREE.Group();
    crateGroup.position.set(0, 0.08, 0);
    pavGroup.add(crateGroup);

    var crateFloor = new THREE.Mesh(createBeveledPlankGeometry(1.36, 0.08, 1.36, 0.015), materials.matCedarWood);
    crateFloor.position.y = 0.06;
    crateFloor.receiveShadow = true;
    crateGroup.add(crateFloor);

    var cratePad = new THREE.Mesh(createBeveledPlankGeometry(1.22, 0.03, 1.22, 0.008), materials.matKasuriClothPersimmon);
    cratePad.position.y = 0.11;
    cratePad.receiveShadow = true;
    crateGroup.add(cratePad);

    var wallLR = createBeveledPlankGeometry(0.07, 0.28, 1.38, 0.012);
    var wallFB = createBeveledPlankGeometry(1.38, 0.28, 0.07, 0.012);
    var w1 = new THREE.Mesh(wallLR, materials.matCedarWood); w1.position.set(-0.66, 0.20, 0); w1.castShadow = true; crateGroup.add(w1);
    var w2 = new THREE.Mesh(wallLR, materials.matCedarWood); w2.position.set(0.66, 0.20, 0); w2.castShadow = true; crateGroup.add(w2);
    var w3 = new THREE.Mesh(wallFB, materials.matCedarWood); w3.position.set(0, 0.20, -0.66); w3.castShadow = true; crateGroup.add(w3);
    var w4 = new THREE.Mesh(wallFB, materials.matCedarWood); w4.position.set(0, 0.20, 0.66); w4.castShadow = true; crateGroup.add(w4);

    // 【蓄積②-bの器】後ろの子の回収みかん大ざる（竹編み回転体）
    var zaruPts = [
      new THREE.Vector2(0.0, 0.02),
      new THREE.Vector2(0.42, 0.03),
      new THREE.Vector2(0.58, 0.18),
      new THREE.Vector2(0.64, 0.28)
    ];
    var zaruMesh = new THREE.Mesh(new THREE.LatheGeometry(zaruPts, 26), materials.matWovenBamboo);
    zaruMesh.position.set(-1.75, 0.09, -0.65);
    zaruMesh.castShadow = true;
    zaruMesh.receiveShadow = true;
    group.add(zaruMesh);

    scene.add(group);
    return {
      group: group,
      crateWorldCenter: new THREE.Vector3(dp.x + 1.55, dp.y + 0.24, dp.z + 0.4),
      zaruWorldCenter: new THREE.Vector3(dp.x - 1.75, dp.y + 0.16, dp.z - 0.65),
      lanternMeshes: lanternMeshes
    };
  }

  var depotObj = buildHarvestDepot();

  // =========================================================================
  // 7. InstancedMesh による里山の高密度配置（みかんの木・葉群・木成りみかん・石垣・草・接触影）
  // =========================================================================
  function populateOrchardInstancedMeshes() {
    var dummy = new THREE.Object3D();

    // 決定論的擬似乱数
    var seed = 48271;
    function rnd() {
      seed = (Math.imul(seed, 16807)) % 2147483647;
      return (seed & 0x7fffffff) / 2147483647;
    }

    // みかんの木 84本（樹幹84 + 葉塊252 + 木成り実336）
    var treeCount = 84;
    var trunkGeom = createRoundedLimbGeometry(0.11, 0.17, 1.35, 12);
    var canopyGeom = createSculptedMikanGeometry(0.95);
    var treeFruitGeom = new THREE.SphereGeometry(0.085, 12, 10);
    var aoDiscGeom = new THREE.PlaneGeometry(1.0, 1.0);
    aoDiscGeom.rotateX(-Math.PI * 0.5);

    var instTrunks = new THREE.InstancedMesh(trunkGeom, materials.matTreeBark, treeCount);
    var instCanopies = new THREE.InstancedMesh(canopyGeom, materials.matOrchardFoliage, treeCount * 3);
    var instTreeFruits = new THREE.InstancedMesh(treeFruitGeom, materials.matMikanPeel, treeCount * 4);

    instTrunks.castShadow = true;
    instCanopies.castShadow = true;
    instCanopies.receiveShadow = true;

    // 石垣・路肩石・段階境界の自然石ケルン（文字看板の代わりに1段・2段・3段の丸石積みで段階を表現！）
    var stoneGeom = createBeveledPlankGeometry(0.75, 0.44, 0.58, 0.11);
    var maxStones = 310;
    var instStones = new THREE.InstancedMesh(stoneGeom, materials.matStoneMasonry, maxStones);
    instStones.castShadow = true;
    instStones.receiveShadow = true;

    // 野草タフト
    var grassGeom = new THREE.ConeGeometry(0.18, 0.46, 5);
    var grassCount = 340;
    var instGrass = new THREE.InstancedMesh(grassGeom, materials.matOrchardFoliage, grassCount);

    // 静的接触影（AO相当の暗がり：木84 + 石120 + 東屋柱・木枠・ざる等 = 220枚）
    var maxStaticAO = 240;
    var instStaticAO = new THREE.InstancedMesh(aoDiscGeom, materials.matContactShadowAO, maxStaticAO);
    var aoIdx = 0;

    function addStaticAO(x, y, z, scaleX, scaleZ) {
      if (aoIdx >= maxStaticAO) return;
      dummy.position.set(x, y + 0.018, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(scaleX, 1.0, scaleZ);
      dummy.updateMatrix();
      instStaticAO.setMatrixAt(aoIdx++, dummy.matrix);
    }

    var cIdx = 0;
    var fIdx = 0;
    for (var t = 0; t < treeCount; t++) {
      var s = -2.0 + (t / treeCount) * (Mech.GOAL_S + 8.0) + (rnd() - 0.5) * 1.8;
      var p = Mech.getRoadProfile(s);
      var side = (t % 3 !== 0) ? -1 : 1; // 左の山側段々畑に多く、右の海側は見通し良く配置
      var dist = side < 0 ? (3.5 + rnd() * 7.5) : (4.2 + rnd() * 5.2);
      var lat = side * dist;
      var cosY = Math.cos(p.yaw);
      var sinY = Math.sin(p.yaw);
      var out = Math.abs(lat) - 1.8;
      var groundOff = lat < 0
        ? (0.35 * out + 0.42 * Math.sin(out * 1.15))
        : (0.14 * Math.min(out, 3.2) - 0.24 * Math.max(0.0, out - 3.6));

      var tx = p.x + lat * cosY;
      var tz = p.z - lat * sinY;
      var ty = p.y + groundOff;
      var sc = 0.85 + rnd() * 0.48;

      dummy.position.set(tx, ty + 0.62 * sc, tz);
      dummy.rotation.set((rnd() - 0.5) * 0.14, rnd() * 6.28, (rnd() - 0.5) * 0.14);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      instTrunks.setMatrixAt(t, dummy.matrix);

      addStaticAO(tx, ty, tz, 2.1 * sc, 2.1 * sc);

      for (var cl = 0; cl < 3; cl++) {
        var ca = cl * 2.1 + rnd() * 0.6;
        var cr = (cl === 0 ? 0.0 : 0.44) * sc;
        var cx = tx + Math.cos(ca) * cr;
        var cy = ty + (1.38 + (cl === 0 ? 0.28 : 0.0)) * sc;
        var cz = tz + Math.sin(ca) * cr;
        dummy.position.set(cx, cy, cz);
        dummy.rotation.set(0, rnd() * 6.28, 0);
        var cScale = (0.88 + rnd() * 0.28) * sc;
        dummy.scale.set(cScale, cScale * 0.88, cScale);
        dummy.updateMatrix();
        instCanopies.setMatrixAt(cIdx++, dummy.matrix);
      }

      for (var fr = 0; fr < 4; fr++) {
        var fa = fr * 1.57 + rnd() * 0.8;
        var fx = tx + Math.cos(fa) * 0.76 * sc;
        var fy = ty + (1.22 + rnd() * 0.45) * sc;
        var fz = tz + Math.sin(fa) * 0.76 * sc;
        dummy.position.set(fx, fy, fz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1.0, 0.85, 1.0);
        dummy.updateMatrix();
        instTreeFruits.setMatrixAt(fIdx++, dummy.matrix);
      }
    }

    // 左法面の段々畑石垣 & 3段階の入口を示す自然石積み（1段・2段・3段の丸石ケルン、記号・文字なし）
    var stIdx = 0;
    for (var ws = 0; ws < 135 && stIdx < maxStones - 20; ws++) {
      var sw = 1.0 + ws * 0.96;
      if (sw > Mech.GOAL_S - 2.0) break;
      var wp = Mech.getRoadProfile(sw);
      var cyW = Math.cos(wp.yaw);
      var syW = Math.sin(wp.yaw);
      var latW = -2.28;
      var sx = wp.x + latW * cyW;
      var sz = wp.z - latW * syW;
      var sy = wp.y + 0.22;

      dummy.position.set(sx, sy, sz);
      dummy.rotation.set(wp.slopeTheta * 0.6, wp.yaw + (rnd() - 0.5) * 0.12, 0);
      dummy.scale.set(0.75 + rnd() * 0.25, 0.85 + rnd() * 0.35, 1.35);
      dummy.updateMatrix();
      instStones.setMatrixAt(stIdx++, dummy.matrix);

      if (ws % 2 === 0 && stIdx < maxStones - 20) {
        dummy.position.set(sx - 0.12 * cyW, sy + 0.34, sz + 0.12 * syW);
        dummy.scale.set(0.68, 0.76, 1.25);
        dummy.updateMatrix();
        instStones.setMatrixAt(stIdx++, dummy.matrix);
      }
      if (ws % 3 === 0) {
        addStaticAO(sx + 0.18 * cyW, wp.y + 0.04, sz - 0.18 * syW, 1.1, 1.3);
      }
    }

    // 段階の切り替わり地点（Stage1: s=3, Stage2: s=40, Stage3: s=86）に自然石積みケルン配置
    var stageMarkers = [
      { s: 3.5, tiers: 1 },
      { s: Mech.STAGE_1_END, tiers: 2 },
      { s: Mech.STAGE_2_END, tiers: 3 }
    ];
    for (var sm = 0; sm < stageMarkers.length; sm++) {
      var mp = Mech.getRoadProfile(stageMarkers[sm].s);
      var mx = mp.x + 1.82 * Math.cos(mp.yaw);
      var mz = mp.z - 1.82 * Math.sin(mp.yaw);
      addStaticAO(mx, mp.y + 0.02, mz, 1.3, 1.3);
      for (var tr = 0; tr < stageMarkers[sm].tiers && stIdx < maxStones; tr++) {
        var tierScale = 0.88 - tr * 0.18;
        dummy.position.set(mx, mp.y + 0.20 + tr * 0.30, mz);
        dummy.rotation.set(0, tr * 0.7, 0);
        dummy.scale.set(tierScale, 0.72, tierScale);
        dummy.updateMatrix();
        instStones.setMatrixAt(stIdx++, dummy.matrix);
      }
    }
    instStones.count = stIdx;

    // 集荷場の東屋柱・木枠・ざるの接地接触影
    var depotP = Mech.getRoadProfile(Mech.GOAL_S + 7.5);
    addStaticAO(depotP.x + 1.55, depotP.y + 0.09, depotP.z + 0.4, 2.2, 2.2);
    addStaticAO(depotP.x - 1.75, depotP.y + 0.09, depotP.z - 0.65, 1.55, 1.55);
    instStaticAO.count = aoIdx;

    // 野草タフト配置
    for (var g = 0; g < grassCount; g++) {
      var sg = -2.0 + rnd() * (Mech.GOAL_S + 6.0);
      var gp = Mech.getRoadProfile(sg);
      var sideG = (g % 2 === 0) ? -1 : 1;
      var latG = sideG < 0 ? (-1.95 - rnd() * 3.8) : (3.15 + rnd() * 3.4);
      var outG = Math.abs(latG) - 1.8;
      var yOffG = latG < 0
        ? (0.35 * outG + 0.42 * Math.sin(outG * 1.15))
        : (0.14 * Math.min(outG, 3.2) - 0.24 * Math.max(0.0, outG - 3.6));
      dummy.position.set(
        gp.x + latG * Math.cos(gp.yaw),
        gp.y + yOffG + 0.16,
        gp.z - latG * Math.sin(gp.yaw)
      );
      dummy.rotation.set((rnd() - 0.5) * 0.25, rnd() * 6.28, (rnd() - 0.5) * 0.25);
      var gs = 0.7 + rnd() * 0.75;
      dummy.scale.set(gs, gs, gs);
      dummy.updateMatrix();
      instGrass.setMatrixAt(g, dummy.matrix);
    }

    instTrunks.instanceMatrix.needsUpdate = true;
    instCanopies.instanceMatrix.needsUpdate = true;
    instTreeFruits.instanceMatrix.needsUpdate = true;
    instStones.instanceMatrix.needsUpdate = true;
    instGrass.instanceMatrix.needsUpdate = true;
    instStaticAO.instanceMatrix.needsUpdate = true;

    scene.add(instTrunks);
    scene.add(instCanopies);
    scene.add(instTreeFruits);
    scene.add(instStones);
    scene.add(instGrass);
    scene.add(instStaticAO);
  }

  populateOrchardInstancedMeshes();

  // =========================================================================
  // 8. 動的みかんメッシュプール・集荷場蓄積山・動的接触影・非言語ガイド波紋
  // =========================================================================
  var primaryMikanGeom = createSculptedMikanGeometry(0.105);
  var calyxGeom = new THREE.ConeGeometry(0.028, 0.022, 5);

  function createDetailedMikanMesh() {
    var grp = new THREE.Group();
    var fruit = new THREE.Mesh(primaryMikanGeom, materials.matMikanPeel);
    fruit.castShadow = true;
    fruit.receiveShadow = true;
    grp.add(fruit);

    var calyx = new THREE.Mesh(calyxGeom, materials.matOrchardFoliage);
    calyx.rotation.x = Math.PI;
    calyx.position.y = 0.078;
    grp.add(calyx);
    grp.visible = false;
    scene.add(grp);
    return grp;
  }

  var MAX_ACTIVE_MIKAN_MESHES = 76;
  var activeMikanPool = [];
  for (var mp = 0; mp < MAX_ACTIVE_MIKAN_MESHES; mp++) {
    activeMikanPool.push(createDetailedMikanMesh());
  }

  // 集荷場メイン木枠の「届けたみかんの山」永続InstancedMesh（最大140個）
  var MAX_DEPOT_STACK = 140;
  var instDepotPile = new THREE.InstancedMesh(primaryMikanGeom, materials.matMikanPeel, MAX_DEPOT_STACK);
  instDepotPile.castShadow = true;
  instDepotPile.receiveShadow = true;
  instDepotPile.count = 0;
  scene.add(instDepotPile);

  // 集荷場脇ざるの「後ろの子が拾い集めた回収みかん山」永続InstancedMesh（最大90個）
  var MAX_RECOVERED_STACK = 90;
  var instRecoveredPile = new THREE.InstancedMesh(primaryMikanGeom, materials.matMikanPeel, MAX_RECOVERED_STACK);
  instRecoveredPile.castShadow = true;
  instRecoveredPile.receiveShadow = true;
  instRecoveredPile.count = 0;
  scene.add(instRecoveredPile);

  // 動的オブジェクト用の接地接触影（荷車車輪2 + 荷台1 + 子ども2 + 地面上みかん76 = 81枚）
  var MAX_DYN_AO = 84;
  var dynAoGeom = new THREE.PlaneGeometry(1.0, 1.0);
  dynAoGeom.rotateX(-Math.PI * 0.5);
  var instDynamicAO = new THREE.InstancedMesh(dynAoGeom, materials.matContactShadowAO, MAX_DYN_AO);
  instDynamicAO.count = 0;
  scene.add(instDynamicAO);

  // 非言語ガイド波紋リング（荷車出発可能時や回収待ちくぼみを文字なしで直感させる）
  var rippleGeom = new THREE.PlaneGeometry(1.0, 1.0);
  rippleGeom.rotateX(-Math.PI * 0.5);
  var cartGuideRipple = new THREE.Mesh(rippleGeom, materials.matDiegeticRipple);
  scene.add(cartGuideRipple);

  var hollowRipplePool = [];
  for (var hr = 0; hr < 6; hr++) {
    var rMesh = new THREE.Mesh(rippleGeom, materials.matDiegeticRipple);
    rMesh.visible = false;
    scene.add(rMesh);
    hollowRipplePool.push(rMesh);
  }

  // =========================================================================
  // 9. タップ＆ドラッグ入力状態と3Dレイキャスト・画面座標ピックアップ制御
  // =========================================================================
  var simState = Mech.createSimulationState();

  var pointerState = {
    active: false,
    pointerId: null,
    downTime: 0.0,
    holdDuration: 0.0,
    startX: 0,
    startY: 0,
    currX: 0,
    currY: 0,
    dragForward: 0.0,
    panDragAccumY: 0.0,
    swipedPickCount: 0
  };

  // 回収フェーズ・過負荷破綻フェーズ用のカメラ見渡し距離オフセット
  var cameraCtrl = {
    pos: new THREE.Vector3(),
    look: new THREE.Vector3(),
    initialized: false,
    overviewFocusS: 100.0,
    overviewFocusedOnce: false
  };

  var projVec = new THREE.Vector3();
  var roadScreenA = new THREE.Vector3();
  var roadScreenB = new THREE.Vector3();

  /**
   * 現在の3Dカメラ視点における「道路進行方向」の2Dスクリーン単位ベクトルを計算し、
   * プレイヤーのドラッグベクトルを道路方向へ正確に射影する
   */
  function computeDragForwardAlongRoad(dxPx, dyPx) {
    var p0 = Mech.getRoadProfile(simState.cart.s);
    var p1 = Mech.getRoadProfile(Math.min(Mech.MAX_ROAD_S, simState.cart.s + 3.0));
    roadScreenA.set(p0.x, p0.y + 0.5, p0.z).project(camera);
    roadScreenB.set(p1.x, p1.y + 0.5, p1.z).project(camera);

    var w = Math.max(1, container.clientWidth);
    var h = Math.max(1, container.clientHeight);
    var vx = (roadScreenB.x - roadScreenA.x) * 0.5 * w;
    var vy = -(roadScreenB.y - roadScreenA.y) * 0.5 * h;
    var len = Math.sqrt(vx * vx + vy * vy);
    if (len < 1.0) {
      vx = 0;
      vy = -1;
    } else {
      vx /= len;
      vy /= len;
    }
    var projectedPx = dxPx * vx + dyPx * vy;
    var dragScale = Math.min(w, h) * 0.22;
    return clampVal(projectedPx / Math.max(45, dragScale), -1.0, 1.0);
  }

  /**
   * 画面タップ／ドラッグ座標の近くにある「くぼみのこぼれみかん」を3D投影距離で検出して拾い上げる
   */
  function tryPickupMikanAtScreenPoint(clientX, clientY, radiusPx) {
    var rect = canvas.getBoundingClientRect();
    var w = Math.max(1, rect.width);
    var h = Math.max(1, rect.height);
    var sx = clientX - rect.left;
    var sy = clientY - rect.top;

    var bestId = -1;
    var bestDist = radiusPx || 44;

    for (var i = 0; i < simState.mikans.length; i++) {
      var m = simState.mikans[i];
      if (m.status !== 'SETTLED_IN_HOLLOW' && m.status !== 'ROLLING_TO_HOLLOW') continue;
      projVec.set(m.x, m.y + 0.08, m.z).project(camera);
      if (projVec.z < -1.0 || projVec.z > 1.0) continue;
      var mx = (projVec.x * 0.5 + 0.5) * w;
      var my = (-projVec.y * 0.5 + 0.5) * h;
      var dist = Math.hypot(mx - sx, my - sy);
      if (dist < bestDist) {
        bestDist = dist;
        bestId = m.id;
      }
    }

    if (bestId !== -1) {
      return Mech.pickupHollowMikanById(simState, bestId);
    }
    return false;
  }

  /**
   * 集荷場で停車中の荷車メッシュ付近をタップしたか判定（次周出発トリガー）
   */
  function isScreenPointNearCart(clientX, clientY) {
    var rect = canvas.getBoundingClientRect();
    var sx = clientX - rect.left;
    var sy = clientY - rect.top;
    projVec.set(simState.cart.x, simState.cart.y + 0.55, simState.cart.z).project(camera);
    if (projVec.z < -1.0 || projVec.z > 1.0) return false;
    var cx = (projVec.x * 0.5 + 0.5) * rect.width;
    var cy = (-projVec.y * 0.5 + 0.5) * rect.height;
    return Math.hypot(cx - sx, cy - sy) < Math.min(rect.width, rect.height) * 0.20;
  }

  function findRichestHollowS() {
    var bestS = 105.0;
    var maxC = 0;
    for (var i = 0; i < simState.hollows.length; i++) {
      var cnt = simState.hollows[i].mikanIds.length;
      if (cnt >= maxC) {
        maxC = cnt;
        bestS = simState.hollows[i].s;
      }
    }
    return bestS;
  }

  container.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    sound.unlock();
    if (pointerState.active) return;

    pointerState.active = true;
    pointerState.pointerId = e.pointerId;
    pointerState.downTime = performance.now();
    pointerState.holdDuration = 0.0;
    pointerState.startX = e.clientX;
    pointerState.startY = e.clientY;
    pointerState.currX = e.clientX;
    pointerState.currY = e.clientY;
    pointerState.dragForward = 0.0;
    pointerState.swipedPickCount = 0;
    container.classList.add('is-pressing');

    try {
      container.setPointerCapture(e.pointerId);
    } catch (err) {}

    // 1. まずタップ位置にくぼみのこぼれみかんがあれば直接拾い上げる
    var picked = tryPickupMikanAtScreenPoint(e.clientX, e.clientY, 46);
    if (picked) {
      pointerState.swipedPickCount += 1;
      return;
    }

    // 2. 集荷場到達後かつ次周出発ゲートが READY_TAP_CART のとき、荷車をタップしたら蓄積を引き継いで次周出発
    if (simState.outcomeState !== Mech.OUTCOME_STATES.RUNNING &&
        simState.outcomeState !== Mech.OUTCOME_STATES.MIDSLOPE_STALL &&
        simState.nextRunGate === 'READY_TAP_CART') {
      if (isScreenPointNearCart(e.clientX, e.clientY) ||
          simState.outcomeState === Mech.OUTCOME_STATES.FULL_HARVEST_DELIVERY) {
        var nextState = Mech.startNextRunWithAccumulation(simState);
        if (nextState) {
          simState = nextState;
          cameraCtrl.overviewFocusedOnce = false;
          pointerState.holdDuration = 0.0;
        }
      }
    }
  });

  container.addEventListener('pointermove', function (e) {
    if (!pointerState.active || e.pointerId !== pointerState.pointerId) return;
    e.preventDefault();

    var stepDy = e.clientY - pointerState.currY;
    pointerState.currX = e.clientX;
    pointerState.currY = e.clientY;

    var dx = pointerState.currX - pointerState.startX;
    var dy = pointerState.currY - pointerState.startY;
    pointerState.dragForward = computeDragForwardAlongRoad(dx, dy);

    // ドラッグなぞり中もくぼみのこぼれみかんに触れたら連続で拾い集められる
    if (tryPickupMikanAtScreenPoint(e.clientX, e.clientY, 42)) {
      pointerState.swipedPickCount += 1;
    }

    // 到着後の坂道見渡しモードでは上下ドラッグで坂のくぼみカメラ位置を自在にスライド可能
    if (simState.outcomeState === Mech.OUTCOME_STATES.SCATTERED_TRAIL_RECOVERY ||
        simState.outcomeState === Mech.OUTCOME_STATES.EMPTY_CART_OVERLOAD_BREAKDOWN) {
      cameraCtrl.overviewFocusS = clampVal(cameraCtrl.overviewFocusS + stepDy * 0.18, 16.0, Mech.GOAL_S + 6.0);
    }
  });

  function endPointer(e) {
    if (!pointerState.active) return;
    if (e && e.pointerId !== undefined && e.pointerId !== pointerState.pointerId) return;
    pointerState.active = false;
    pointerState.pointerId = null;
    pointerState.holdDuration = 0.0;
    pointerState.dragForward = 0.0;
    container.classList.remove('is-pressing');
  }

  container.addEventListener('pointerup', endPointer);
  container.addEventListener('pointercancel', endPointer);

  // =========================================================================
  // 10. 3Dシーン同期・接触影更新・カメラ遠近制御
  // =========================================================================
  var matHelper = new THREE.Matrix4();
  var posHelper = new THREE.Vector3();
  var quatHelper = new THREE.Quaternion();
  var eulerHelper = new THREE.Euler();
  var scaleHelper = new THREE.Vector3(1, 1, 1);

  function syncSceneFromSimulation(timeSec) {
    var cart = simState.cart;

    // 水面の穏やかな流れアニメーション
    texWater.map.offset.y = -timeSec * 0.18;
    texWater.bumpMap.offset.y = -timeSec * 0.18;

    // 1. 荷車の姿勢・車輪回転・危険時のガタつき
    cartObj.root.position.set(cart.x, cart.y, cart.z);
    cartObj.root.rotation.set(0, cart.yaw, 0);
    cartObj.chassis.rotation.x = cart.pitch;
    cartObj.chassis.rotation.z = cart.rollRattle;
    cartObj.chassis.position.y = 0.36 + Math.abs(cart.rollRattle) * 0.25;

    cartObj.wheelL.rotation.x = cart.wheelAngle;
    cartObj.wheelR.rotation.x = cart.wheelAngle;

    // 2. 押し手の姿勢（荷車の柄を握って前傾加速／減速踏ん張り／到着後の喜びまたは落胆）
    var cosY = Math.cos(cart.yaw);
    var sinY = Math.sin(cart.yaw);
    var pusherDistBack = 1.38;
    var pProf = Mech.getRoadProfile(Math.max(0, cart.s - pusherDistBack));
    pusherChar.group.position.set(
      cart.x - sinY * pusherDistBack,
      pProf.y,
      cart.z - cosY * pusherDistBack
    );
    pusherChar.group.rotation.y = cart.yaw;

    if (simState.outcomeState === Mech.OUTCOME_STATES.FULL_HARVEST_DELIVERY && cart.speed < 0.1) {
      // 山盛り達成のバンザイ喜びポーズ
      var cheer = Math.sin(timeSec * 7.0) * 0.12;
      pusherChar.bodyPivot.rotation.x = -0.06;
      pusherChar.bodyPivot.position.y = 0.43 + Math.max(0, cheer) * 0.35;
      pusherChar.armL.rotation.set(-2.55 + cheer, 0, -0.25);
      pusherChar.armR.rotation.set(-2.55 - cheer, 0, 0.25);
      pusherChar.legL.rotation.x = 0;
      pusherChar.legR.rotation.x = 0;
    } else if (simState.outcomeState === Mech.OUTCOME_STATES.EMPTY_CART_OVERLOAD_BREAKDOWN && cart.speed < 0.1) {
      // 空荷到着の肩落としポーズ
      pusherChar.bodyPivot.rotation.x = 0.38;
      pusherChar.bodyPivot.position.y = 0.40;
      pusherChar.headGroup.rotation.x = 0.32;
      pusherChar.armL.rotation.set(-0.35, 0, 0.1);
      pusherChar.armR.rotation.set(-0.35, 0, -0.1);
      pusherChar.legL.rotation.x = 0;
      pusherChar.legR.rotation.x = 0;
    } else {
      pusherChar.headGroup.rotation.x = 0.0;
      pusherChar.bodyPivot.rotation.x = cart.pusherLean;
      var stride = cart.speed > 0.05 ? Math.sin(cart.pusherStridePhase) : 0.0;
      pusherChar.bodyPivot.position.y = 0.42 + Math.abs(stride) * 0.035;
      pusherChar.legL.rotation.x = stride * 0.62;
      pusherChar.legR.rotation.x = -stride * 0.62;
      // 両手で荷車の横握り棒を保持
      pusherChar.armL.rotation.set(-1.22 - cart.pusherLean * 0.45, 0.12, 0);
      pusherChar.armR.rotation.set(-1.22 - cart.pusherLean * 0.45, -0.12, 0);
    }

    // 3. 後ろの子（追従・くぼみ拾い集め・背負いかごのみかん可視化）
    var fl = simState.follower;
    followerChar.group.position.set(fl.x, fl.y, fl.z);
    followerChar.group.rotation.y = fl.yaw;

    var flStride = fl.speed > 0.08 ? Math.sin(fl.stridePhase) : 0.0;
    if (fl.status === 'SCOOPING_HOLLOW') {
      // しゃがんでくぼみのみかんを拾う動作
      followerChar.bodyPivot.rotation.x = 0.68 * fl.scoopAnim;
      followerChar.bodyPivot.position.y = 0.42 - 0.10 * fl.scoopAnim;
      followerChar.armL.rotation.set(-1.15 * fl.scoopAnim, 0.2, 0);
      followerChar.armR.rotation.set(-1.35 * fl.scoopAnim, -0.2, 0);
      followerChar.legL.rotation.x = -0.25 * fl.scoopAnim;
      followerChar.legR.rotation.x = 0.25 * fl.scoopAnim;
    } else if (fl.status === 'OVERWHELMED_WAITING_HELP') {
      // 過負荷全こぼれ時にくぼみ前で助けを待つ身振り
      var wave = Math.sin(timeSec * 6.5);
      followerChar.bodyPivot.rotation.x = 0.08;
      followerChar.armL.rotation.set(-2.3 + wave * 0.35, 0, -0.3);
      followerChar.armR.rotation.set(-2.3 - wave * 0.35, 0, 0.3);
      followerChar.legL.rotation.x = 0;
      followerChar.legR.rotation.x = 0;
    } else if (simState.outcomeState === Mech.OUTCOME_STATES.FULL_HARVEST_DELIVERY && fl.speed < 0.1) {
      var cheerF = Math.sin(timeSec * 7.5 + 1.0) * 0.15;
      followerChar.bodyPivot.rotation.x = 0;
      followerChar.armL.rotation.set(-2.4 + cheerF, 0, -0.2);
      followerChar.armR.rotation.set(-2.4 - cheerF, 0, 0.2);
    } else {
      followerChar.bodyPivot.rotation.x = fl.speed > 0.1 ? 0.14 : 0.0;
      followerChar.bodyPivot.position.y = 0.42 + Math.abs(flStride) * 0.03;
      followerChar.legL.rotation.x = flStride * 0.65;
      followerChar.legR.rotation.x = -flStride * 0.65;
      followerChar.armL.rotation.set(-flStride * 0.45, 0, 0.12);
      followerChar.armR.rotation.set(flStride * 0.45, 0, -0.12);
    }

    var basketShowCount = (fl.status === 'ARRIVED_DEPOT') ? 0 : fl.basketMikanIds.length;
    for (var bm = 0; bm < followerChar.basketMikanMeshes.length; bm++) {
      followerChar.basketMikanMeshes[bm].visible = bm < basketShowCount;
    }

    // 4. 個別みかんメッシュ＆接地接触影の更新
    var poolIdx = 0;
    var aoCount = 0;

    function pushDynamicAO(x, groundY, z, radX, radZ) {
      if (aoCount >= MAX_DYN_AO) return;
      posHelper.set(x, groundY + 0.018, z);
      eulerHelper.set(0, 0, 0);
      quatHelper.setFromEuler(eulerHelper);
      scaleHelper.set(radX, 1.0, radZ);
      matHelper.compose(posHelper, quatHelper, scaleHelper);
      instDynamicAO.setMatrixAt(aoCount++, matHelper);
    }

    // 荷車・車輪・子ども2人の足元の接触影（AO）
    pushDynamicAO(cart.x - 0.50 * cosY, cart.y, cart.z + 0.50 * sinY, 0.36, 0.68);
    pushDynamicAO(cart.x + 0.50 * cosY, cart.y, cart.z - 0.50 * sinY, 0.36, 0.68);
    pushDynamicAO(cart.x, cart.y, cart.z, 1.05, 1.25);
    pushDynamicAO(pusherChar.group.position.x, pProf.y, pusherChar.group.position.z, 0.58, 0.58);
    pushDynamicAO(fl.x, fl.y, fl.z, 0.52, 0.52);

    for (var i = 0; i < simState.mikans.length; i++) {
      var mk = simState.mikans[i];
      if (mk.status === 'ON_CART' ||
          mk.status === 'SPILLING_AIRBORNE' ||
          mk.status === 'ROLLING_TO_HOLLOW' ||
          mk.status === 'SETTLED_IN_HOLLOW' ||
          mk.status === 'UNLOADING_ARC') {
        if (poolIdx < MAX_ACTIVE_MIKAN_MESHES) {
          var mesh = activeMikanPool[poolIdx++];
          mesh.visible = true;
          mesh.position.set(mk.x, mk.y, mk.z);
          mesh.rotation.set(mk.rotX, cart.yaw, mk.rotZ);

          if (mk.status === 'SETTLED_IN_HOLLOW' || mk.status === 'ROLLING_TO_HOLLOW' || mk.status === 'SPILLING_AIRBORNE') {
            var gp = Mech.getRoadProfile(mk.s);
            var hAbove = Math.max(0.0, mk.y - (gp.y + 0.10));
            var aoScale = 0.28 * Math.exp(-hAbove * 1.8);
            if (aoScale > 0.06) {
              pushDynamicAO(mk.x, gp.y, mk.z, aoScale, aoScale);
            }
          }
        }
      }
    }
    for (var rest = poolIdx; rest < MAX_ACTIVE_MIKAN_MESHES; rest++) {
      activeMikanPool[rest].visible = false;
    }

    instDynamicAO.count = aoCount;
    instDynamicAO.instanceMatrix.needsUpdate = true;

    // 5. 集荷場の2種類の永続山メッシュ更新（①メイン木枠の届けたみかん山、②脇ざるの回収みかん山）
    var stackedDelivered = 0;
    for (var dm = 0; dm < simState.mikans.length; dm++) {
      if (simState.mikans[dm].status === 'UNLOADING_ARC') {
        // まだ飛行中の分は着地後に山へ合流
        stackedDelivered -= 1;
      }
    }
    var visibleDepotCount = clampVal(simState.depot.deliveredTotalCount + stackedDelivered, 0, MAX_DEPOT_STACK);
    instDepotPile.count = visibleDepotCount;
    for (var dIdx = 0; dIdx < visibleDepotCount; dIdx++) {
      var off = Mech.computeDepotStackOffset(dIdx);
      posHelper.set(
        depotObj.crateWorldCenter.x + off.x,
        depotObj.crateWorldCenter.y + off.y,
        depotObj.crateWorldCenter.z + off.z
      );
      eulerHelper.set((dIdx * 0.37) % 0.5, (dIdx * 1.9) % 6.28, 0);
      quatHelper.setFromEuler(eulerHelper);
      scaleHelper.set(1, 1, 1);
      matHelper.compose(posHelper, quatHelper, scaleHelper);
      instDepotPile.setMatrixAt(dIdx, matHelper);
    }
    if (visibleDepotCount > 0) {
      instDepotPile.instanceMatrix.needsUpdate = true;
    }

    var visibleRecCount = clampVal(simState.depot.recoveredTotalCount, 0, MAX_RECOVERED_STACK);
    instRecoveredPile.count = visibleRecCount;
    for (var rIdx = 0; rIdx < visibleRecCount; rIdx++) {
      var rAng = rIdx * 2.39996;
      var rTier = Math.floor(rIdx / 12);
      var rRad = 0.11 * Math.sqrt(rIdx % 12) * Math.max(0.4, 1.0 - rTier * 0.18);
      posHelper.set(
        depotObj.zaruWorldCenter.x + Math.cos(rAng) * rRad,
        depotObj.zaruWorldCenter.y + rTier * 0.13,
        depotObj.zaruWorldCenter.z + Math.sin(rAng) * rRad
      );
      eulerHelper.set(0.1, rAng, 0);
      quatHelper.setFromEuler(eulerHelper);
      scaleHelper.set(0.95, 0.95, 0.95);
      matHelper.compose(posHelper, quatHelper, scaleHelper);
      instRecoveredPile.setMatrixAt(rIdx, matHelper);
    }
    if (visibleRecCount > 0) {
      instRecoveredPile.instanceMatrix.needsUpdate = true;
    }

    // 6. 集荷場祝い提灯の発光更新
    var targetGlow = simState.depot.lanternLit ? 1.45 : 0.0;
    materials.matWashiLantern.emissiveIntensity += (targetGlow - materials.matWashiLantern.emissiveIntensity) * 0.08;
    depotLanternLight.intensity = materials.matWashiLantern.emissiveIntensity * 1.15;

    // 7. 非言語ガイド波紋リング（文字・記号なしで次に触れる場所を示す）
    var pulse = (timeSec * 0.85) % 1.0;
    var showCartRipple =
      (!pointerState.active && simState.outcomeState === Mech.OUTCOME_STATES.RUNNING && cart.speed < 0.1) ||
      simState.outcomeState === Mech.OUTCOME_STATES.MIDSLOPE_STALL ||
      (simState.outcomeState !== Mech.OUTCOME_STATES.RUNNING && simState.nextRunGate === 'READY_TAP_CART');

    cartGuideRipple.visible = showCartRipple;
    if (showCartRipple) {
      var rScale = 1.45 + pulse * 1.15;
      cartGuideRipple.position.set(cart.x, cart.y + 0.035, cart.z);
      cartGuideRipple.scale.set(rScale, 1.0, rScale);
      materials.matDiegeticRipple.opacity = (1.0 - pulse) * 0.82;
    }

    var hrUsed = 0;
    if (simState.outcomeState === Mech.OUTCOME_STATES.SCATTERED_TRAIL_RECOVERY ||
        simState.outcomeState === Mech.OUTCOME_STATES.EMPTY_CART_OVERLOAD_BREAKDOWN) {
      for (var h = 0; h < simState.hollows.length && hrUsed < hollowRipplePool.length; h++) {
        if (simState.hollows[h].mikanIds.length > 0) {
          var hMesh = hollowRipplePool[hrUsed++];
          hMesh.visible = true;
          var hScale = 1.6 + ((pulse + h * 0.25) % 1.0) * 1.4;
          hMesh.position.set(simState.hollows[h].worldX, simState.hollows[h].worldY + 0.04, simState.hollows[h].worldZ);
          hMesh.scale.set(hScale, 1.0, hScale);
        }
      }
    }
    for (var remHr = hrUsed; remHr < hollowRipplePool.length; remHr++) {
      hollowRipplePool[remHr].visible = false;
    }

    // 8. 太陽シャドウカメラの追従
    sunLight.position.set(cart.x + 18.0, cart.y + 26.0, cart.z - 12.0);
    sunLight.target.position.set(cart.x, cart.y, cart.z + 4.0);
    sunLight.target.updateMatrixWorld();

    // 9. 透視投影カメラの動的3D追従（速度・ドラッグ・到達状態に応じて遠近が実変化）
    updatePerspectiveCamera(dtGlobal);
  }

  var dtGlobal = 0.016;
  var desiredCamPos = new THREE.Vector3();
  var desiredCamLook = new THREE.Vector3();

  function updatePerspectiveCamera(dt) {
    var cart = simState.cart;

    if (simState.outcomeState === Mech.OUTCOME_STATES.SCATTERED_TRAIL_RECOVERY ||
        simState.outcomeState === Mech.OUTCOME_STATES.EMPTY_CART_OVERLOAD_BREAKDOWN) {
      if (!cameraCtrl.overviewFocusedOnce) {
        cameraCtrl.overviewFocusedOnce = true;
        cameraCtrl.overviewFocusS = findRichestHollowS();
      }
      // 坂道のくぼみに転がったみかん列と後ろの子を見渡せる俯瞰3D視点（ドラッグで坂沿いに移動可能）
      var fp = Mech.getRoadProfile(cameraCtrl.overviewFocusS);
      desiredCamPos.set(fp.x - 6.8, fp.y + 5.8, fp.z - 6.5);
      desiredCamLook.set(fp.x + 0.4, fp.y + 0.25, fp.z + 3.2);
    } else if (simState.outcomeState === Mech.OUTCOME_STATES.FULL_HARVEST_DELIVERY) {
      // 集荷場の山盛り木枠と提灯、喜ぶ2人を収める祝祭アングル
      desiredCamPos.set(cart.x - 4.4, cart.y + 3.1, cart.z - 5.4);
      desiredCamLook.set(depotObj.crateWorldCenter.x * 0.65 + cart.x * 0.35, cart.y + 0.95, cart.z + 2.2);
    } else {
      // 走行中：荷車・押し手・後ろの子・前方の坂と入り江を一望し、加速で引き＋減速で寄る真の3D追従カメラ
      var spd = cart.speed;
      var cosY = Math.cos(cart.yaw);
      var sinY = Math.sin(cart.yaw);
      var distBack = 5.8 + spd * 0.30 + Math.max(0, pointerState.dragForward) * 0.65;
      var sideOff = -2.45;
      var heightUp = 3.15 + spd * 0.12;

      desiredCamPos.set(
        cart.x - sinY * distBack + cosY * sideOff,
        cart.y + heightUp,
        cart.z - cosY * distBack - sinY * sideOff
      );

      var lookAheadS = Math.min(Mech.MAX_ROAD_S, cart.s + 4.8 + spd * 0.45);
      var lp = Mech.getRoadProfile(lookAheadS);
      desiredCamLook.set(
        cart.x * 0.35 + lp.x * 0.65,
        cart.y * 0.45 + lp.y * 0.55 + 0.55,
        cart.z * 0.35 + lp.z * 0.65
      );
    }

    if (!cameraCtrl.initialized) {
      cameraCtrl.initialized = true;
      cameraCtrl.pos.copy(desiredCamPos);
      cameraCtrl.look.copy(desiredCamLook);
    } else {
      var lerpRate = Math.min(1.0, dt * 5.2);
      cameraCtrl.pos.lerp(desiredCamPos, lerpRate);
      cameraCtrl.look.lerp(desiredCamLook, lerpRate * 1.15);
    }

    camera.position.copy(cameraCtrl.pos);
    camera.lookAt(cameraCtrl.look);

    // 速度に応じたわずかなFOV変化で加速の伸びと遠近感を強調
    var targetFov = 45.0 + clampVal(simState.cart.speed * 0.9, 0.0, 9.5);
    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov += (targetFov - camera.fov) * Math.min(1.0, dt * 4.5);
      camera.updateProjectionMatrix();
    }
  }

  // =========================================================================
  // 11. リサイズ対応 & メインループ & 検証用グローバルアサーション公開
  // =========================================================================
  function onResize() {
    var w = container.clientWidth || window.innerWidth;
    var h = container.clientHeight || window.innerHeight;
    if (w <= 0 || h <= 0) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }

  window.addEventListener('resize', onResize);

  var rafId = null;
  var lastTime = performance.now();

  function animate(now) {
    rafId = requestAnimationFrame(animate);
    var dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000.0));
    lastTime = now;
    dtGlobal = dt;

    if (pointerState.active) {
      pointerState.holdDuration += dt;
    }

    Mech.stepSimulation(simState, {
      isPressed: pointerState.active,
      holdDuration: pointerState.holdDuration,
      dragForward: pointerState.dragForward
    }, dt);

    sound.updateContinuous(simState);
    sound.processEvents(simState.events);

    syncSceneFromSimulation(now / 1000.0);
    renderer.render(scene, camera);
  }

  // 完了条件4：ブラウザコンソールや自動テストから即時検証可能なアサーション関数を公開
  window.__verifyInteractiveStates = function () {
    return Mech.verifyInteractiveBranches();
  };

  window.addEventListener('load', function () {
    onResize();
    if (rafId !== null) cancelAnimationFrame(rafId);
    lastTime = performance.now();
    syncSceneFromSimulation(0);
    renderer.render(scene, camera);
    rafId = requestAnimationFrame(animate);
  });
})();

/*
================================================================================
【3D品質仕様 完了条件5：全マテリアル・使用マップ対応表】
シーン内の全主要・補助マテリアル（計17種）は以下の通りであり、対応表に無いマテリアルは存在しない。

1.  matGroundRoadAndGrass (MeshStandardMaterial / 地面1024x1024: createGroundEarthGrassTextures)
    - 対象: 3段階の坂道（ゆるい坂・くだりの長い坂・でこぼこの坂）、コブ・くぼみ地形、段々畑法面
    - 使用マップ: map (1024x1024), bumpMap (1024x1024), roughnessMap (1024x1024), vertexColors
2.  matCedarWood (MeshStandardMaterial / 木材512x512: createCedarWoodTextures)
    - 対象: 荷車の面取り杉板・木枠柵・曲げ木の押し柄・木製車輪リム＆スポーク・集荷場東屋の柱・梁・屋根・大型収穫木枠
    - 使用マップ: map (512x512), bumpMap (512x512), roughnessMap (512x512)
3.  matStoneMasonry (MeshStandardMaterial / 石垣・石畳512x512: createStoneMasonryTextures)
    - 対象: 段々畑の野面積み石垣(InstancedMesh)、段階境界の自然石積みケルン、集荷場の石畳ステージ、礎石
    - 使用マップ: map (512x512), bumpMap (512x512), roughnessMap (512x512)
4.  matMikanPeel (MeshStandardMaterial / みかん果皮512x512: createMikanPeelTextures)
    - 対象: 荷台の積み荷みかん、くぼみのこぼれみかん、集荷場木枠の届けたみかん山、回収ざるのみかん山、背負いかご内みかん、木成りみかん
    - 使用マップ: map (512x512), bumpMap (512x512 油胞ディンプル), roughnessMap (512x512 果皮ワックス艶)
5.  matKasuriClothIndigo (MeshStandardMaterial / 藍絣木綿布512x512: createKasuriFabricTextures)
    - 対象: 押し手の藍絣半纏・両脚仕事着、後ろの子の帯
    - 使用マップ: map (512x512), bumpMap (512x512), roughnessMap (512x512)
6.  matKasuriClothPersimmon (MeshStandardMaterial / 茜絣木綿布512x512: createKasuriFabricTextures)
    - 対象: 後ろの子の茜絣半纏、押し手の帯、荷台および集荷場木枠の緩衝敷き布、集荷場東屋の日除け布幕
    - 使用マップ: map (512x512), bumpMap (512x512), roughnessMap (512x512)
7.  matWovenBamboo (MeshStandardMaterial / 竹編み・麦わら編み512x512: createWovenBambooTextures)
    - 対象: 後ろの子の背負い竹かご、集荷場脇の回収大ざる、2人の子どもの麦わら帽子、草履
    - 使用マップ: map (512x512), bumpMap (512x512), roughnessMap (512x512)
8.  matWroughtIron (MeshStandardMaterial / 鍛造鉄512x512: createWroughtMetalTextures)
    - 対象: 荷車車輪の外周鉄箍（かなたが）・車軸・ハブ金具・荷台四隅の補強金具・和紙提灯の上下鉄枠
    - 使用マップ: map (512x512), bumpMap (512x512), roughnessMap (512x512), metalness=0.82
9.  matWaterSurface (MeshStandardMaterial / 水面512x512: createWaterRipplesTextures)
    - 対象: 坂道脇を流れる石水路の水面リボン、坂の下に広がる入り江の海面（UVスクロール波紋付き）
    - 使用マップ: map (512x512), bumpMap (512x512), roughnessMap (512x512)
10. matOrchardFoliage (MeshStandardMaterial / 柑橘葉群512x512: createCitrusFoliageTextures)
    - 対象: みかんの木の葉群クラスター(InstancedMesh)、路肩野草タフト(InstancedMesh)、みかんの緑ヘタ、遠景小島
    - 使用マップ: map (512x512), bumpMap (512x512), roughnessMap (512x512)
11. matTreeBark (MeshStandardMaterial / 樹皮512x512: createTreeBarkTextures)
    - 対象: みかんの木の樹幹(InstancedMesh)
    - 使用マップ: map (512x512), bumpMap (512x512), roughnessMap (512x512)
12. matCharacterSkin (MeshStandardMaterial / 肌質512x512: createOrganicDetailTextures('skin'))
    - 対象: 押し手と後ろの子の頭部・手
    - 使用マップ: map (512x512), bumpMap (512x512), roughnessMap (512x512)
13. matCharacterHair (MeshStandardMaterial / 髪束512x512: createOrganicDetailTextures('hair'))
    - 対象: 押し手と後ろの子の髪・瞳パーツ
    - 使用マップ: map (512x512), bumpMap (512x512), roughnessMap (512x512)
14. matWashiLantern (MeshStandardMaterial / 手漉き楮和紙512x512: createOrganicDetailTextures('washi'))
    - 対象: 集荷場東屋の祝い和紙提灯4基
    - 使用マップ: map (512x512), bumpMap (512x512), roughnessMap (512x512), emissiveMap (512x512)
15. matContactShadowAO (MeshBasicMaterial / 接地接触影AO 512x512: createContactShadowTexture)
    - 対象: 車輪・荷台・子ども2人の足元・地面上のみかん・樹木・石垣・木枠・ざるの接地暗がりデカール
    - 使用マップ: map (512x512), alphaMap (512x512)
16. matDiegeticRipple (MeshBasicMaterial / 非言語ガイド波紋512x512: createRippleRingTexture)
    - 対象: 出発・再押下可能な荷車足元および手動回収待ちくぼみを示す地面波紋リング
    - 使用マップ: map (512x512), alphaMap (512x512)
17. matSkyDome (ShaderMaterial / 大気グラデーション空ドーム)
    - 対象: 天頂の群青から地平線の夕映え琥珀・太陽ハローへ連続変化する全天スカイドーム
    - 使用シェーダ: 垂直高度＋太陽方位角プロシージャル大気グラデーション (uSunDir)

================================================================================
【インタラクティブ実装 完了条件4：具体的入力値・発火条件式・到達状態ID・構造変化の対応関係】
検証関数 window.__verifyInteractiveStates() (MikanMechanism.verifyInteractiveBranches()) により検証済み:

■ 対応1（最小値／短タップ後の無操作 → 推進不足による途中停車・目標不成立状態）
  - 具体的入力値: { holdSecPerCycle: 0.25, cycleSec: 2.0, singleTapOnly: true, dragForward: 0.0 }
  - 発火条件式:   cart.speed === 0.0 && cart.s < GOAL_S (132.0) && elapsedSinceLastPush >= 1.15
  - 到達状態ID:   STATE_MIDSLOPE_STALL (goalAchieved: false)
  - 発生する構造変化:
      * 表示要素の構成: 第1段階ゆるい坂(s=2.36m)で荷車が静止、集荷場木枠への追加みかん0個、祝い提灯消灯、足元に再押下波紋表示
      * 物理・論理ステータス: cart.status='STALLED_MIDSLOPE', nextRunGate='IN_PROGRESS'
      * 次に実行可能な操作: 現在位置からの再押下／前方ドラッグによる再加速操作が可能

■ 対応2（範囲中央の緩急リズム入力 → 山盛り完走納入・目標成立状態）
  - 具体的入力値: { holdSecPerCycle: 0.68, cycleSec: 1.50, singleTapOnly: false, dragForward: 0.0 }
  - 発火条件式:   cart.s >= GOAL_S (132.0) && cargo.onCartCount >= 12
  - 到達状態ID:   STATE_FULL_HARVEST_DELIVERY (goalAchieved: true)
  - 発生する構造変化:
      * 表示要素の構成: 集荷場メイン木枠に山盛りのみかん山メッシュ(15個)が新規積層、東屋の祝い和紙提灯4基と暖色ライトが点灯、2人がバンザイ姿勢
      * 物理・論理ステータス: cart.status='UNLOADED_AT_DEPOT', depot.lanternLit=true, nextRunGate='READY_TAP_CART'
      * 次に実行可能な操作: 集荷場の荷車タップ／ドラッグで、木枠の山とくぼみ蓄積を引き継いだ次周運搬を即開始可能

■ 対応3（やや欲張りな長押し入力 → 部分到達＆坂道くぼみ回収フェーズ）
  - 具体的入力値: { holdSecPerCycle: 0.95, cycleSec: 1.50, singleTapOnly: false, dragForward: 0.14 }
  - 発火条件式:   cart.s >= GOAL_S (132.0) && cargo.onCartCount >= 1 && cargo.onCartCount < 12
  - 到達状態ID:   STATE_SCATTERED_TRAIL_RECOVERY (goalAchieved: true)
  - 発生する構造変化:
      * 表示要素の構成: 集荷場木枠には小山(6個)のみ積層・提灯は非点灯、カメラが坂道くぼみのこぼれみかん列(12個)と後ろの子の拾い集め動作を見渡す俯瞰構図へ遷移、くぼみに回収波紋リング表示
      * 物理・論理ステータス: cart.status='WAITING_FOR_FOLLOWER_AT_DEPOT', follower.status='SCOOPING_HOLLOW', nextRunGate='READY_TAP_CART'
      * 次に実行可能な操作: 画面上下ドラッグで坂道を見渡しつつくぼみのこぼれみかんをタップ／なぞりドラッグして直接回収する操作が有効化、または荷車タップで残留みかんを坂に残したまま次周開始可能

■ 対応4（最大値・連続フル前方ドラッグ押下 → 過負荷全こぼれ空荷破綻・自動補正なしの目標不成立状態）
  - 具体的入力値: { holdSecPerCycle: 1.50, cycleSec: 1.50, singleTapOnly: false, dragForward: 1.00 }
  - 発火条件式:   cart.s >= GOAL_S (132.0) && cargo.onCartCount === 0
  - 到達状態ID:   STATE_EMPTY_CART_OVERLOAD_BREAKDOWN (goalAchieved: false)
  - 発生する構造変化:
      * 表示要素の構成: 全18個が坂道にこぼれ落ち、荷車が完全な空荷板のまま集荷場に到着。集荷場メイン木枠への追加は0個（自動補充なし）、押し手は肩を落とし、後ろの子が坂道途中で立ち往生し、荷車の次周出発波紋リングは消灯ロック
      * 物理・論理ステータス: cart.status='EMPTY_BREAKDOWN', follower.status='OVERWHELMED_WAITING_HELP', nextRunGate='LOCKED_REQUIRES_HOLLOW_RECOVERY'
      * 次に実行可能な操作: 次周出発操作はロック中。プレイヤーが画面ドラッグで坂道のくぼみを見渡し、くぼみに溜まったこぼれみかんをタップ／ドラッグで手動回収して初めてロックが解除される
================================================================================
*/
