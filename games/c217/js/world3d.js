/**
 * UmatobiWorld3D - Three.js 真の3D空間・形状・プロシージャルPBR質感・接触影AO・カメラ制御モジュール
 */
(function (root, factory) {
  root.UmatobiWorld3D = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var JERSEY_PALETTE = [
    0x2b6cb0, // 群青コバルト
    0xd97706, // 琥珀アンバー
    0x2f855a, // 深翠フォレスト
    0xb83280, // 茜マゼンタ
    0x0987a0, // 青碧ティール
    0xc05621, // 柿テラコッタ
    0x5a67d8, // 桔梗インディゴ
    0x975a16  // 黄土オーカー
  ];

  var RUG_PALETTE = [
    0xc53030, 0xdd6b20, 0xd69e2e, 0x2f855a, 0x2c7a7b,
    0x2b6cb0, 0x5a67d8, 0x805ad5, 0xb83280, 0x9c4221
  ];

  function createSmoothCapsuleGeometry(THREE, rTop, rBottom, len, radialSegs, capSegs) {
    var pts = [];
    var half = len * 0.5;
    var cSeg = capSegs || 8;
    var rSeg = radialSegs || 20;

    for (var i = 0; i <= cSeg; i++) {
      var a = -Math.PI * 0.5 + (i / cSeg) * (Math.PI * 0.5);
      pts.push(new THREE.Vector2(Math.max(0.0001, Math.cos(a) * rBottom), -half + Math.sin(a) * rBottom));
    }
    for (var j = 0; j <= cSeg; j++) {
      var b = (j / cSeg) * (Math.PI * 0.5);
      pts.push(new THREE.Vector2(Math.max(0.0001, Math.cos(b) * rTop), half + Math.sin(b) * rTop));
    }
    var geo = new THREE.LatheGeometry(pts, rSeg);
    geo.computeVertexNormals();
    return geo;
  }

  function createTorsoLatheGeometry(THREE) {
    var profile = [
      [0.001, -0.26],
      [0.135, -0.25],
      [0.165, -0.18],
      [0.155, -0.06],
      [0.185, 0.08],
      [0.205, 0.19],
      [0.175, 0.27],
      [0.095, 0.31],
      [0.001, 0.32]
    ];
    var pts = profile.map(function (p) { return new THREE.Vector2(p[0], p[1]); });
    var geo = new THREE.LatheGeometry(pts, 26);
    geo.scale(1.08, 1.0, 0.78);
    geo.computeVertexNormals();
    return geo;
  }

  function createCapLatheGeometry(THREE) {
    var profile = [
      [0.195, -0.02],
      [0.205, 0.03],
      [0.185, 0.11],
      [0.120, 0.17],
      [0.045, 0.195],
      [0.001, 0.20]
    ];
    var pts = profile.map(function (p) { return new THREE.Vector2(p[0], p[1]); });
    var geo = new THREE.LatheGeometry(pts, 24);
    geo.computeVertexNormals();
    return geo;
  }

  function createBeveledMatGeometry(THREE, w, d, thickness, radius) {
    var shape = new THREE.Shape();
    var hw = w * 0.5 - radius;
    var hd = d * 0.5 - radius;
    shape.moveTo(-hw, -hd - radius);
    shape.lineTo(hw, -hd - radius);
    shape.absarc(hw, -hd, radius, -Math.PI * 0.5, 0, false);
    shape.lineTo(hw + radius, hd);
    shape.absarc(hw, hd, radius, 0, Math.PI * 0.5, false);
    shape.lineTo(-hw, hd + radius);
    shape.absarc(-hw, hd, radius, Math.PI * 0.5, Math.PI, false);
    shape.lineTo(-hw - radius, -hd);
    shape.absarc(-hw, -hd, radius, Math.PI, Math.PI * 1.5, false);

    var extrudeSettings = {
      depth: thickness,
      bevelEnabled: true,
      bevelSegments: 5,
      steps: 1,
      bevelSize: Math.min(0.06, thickness * 0.45),
      bevelThickness: Math.min(0.055, thickness * 0.42),
      curveSegments: 14
    };
    var geo = new THREE.ExtrudeGeometry(shape, extrudeSettings);
    geo.rotateX(-Math.PI * 0.5);
    geo.translate(0, thickness * 0.42, 0);
    geo.computeVertexNormals();
    return geo;
  }

  function createShoeGeometry(THREE) {
    var shape = new THREE.Shape();
    shape.moveTo(-0.055, -0.10);
    shape.lineTo(0.055, -0.10);
    shape.quadraticCurveTo(0.072, 0.02, 0.052, 0.12);
    shape.quadraticCurveTo(0.0, 0.155, -0.052, 0.12);
    shape.quadraticCurveTo(-0.072, 0.02, -0.055, -0.10);

    var geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.055,
      bevelEnabled: true,
      bevelSegments: 4,
      steps: 1,
      bevelSize: 0.024,
      bevelThickness: 0.024,
      curveSegments: 12
    });
    geo.rotateX(-Math.PI * 0.5);
    geo.translate(0, 0.025, 0.02);
    geo.computeVertexNormals();
    return geo;
  }

  function createNaturalStoneGeometry(THREE, radius) {
    var geo = new THREE.IcosahedronGeometry(radius, 3);
    var pos = geo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var vx = pos.getX(i);
      var vy = pos.getY(i);
      var vz = pos.getZ(i);
      var n = 0.86 + 0.18 * Math.sin(vx * 5.2 + vz * 4.1) * Math.cos(vy * 6.3);
      pos.setXYZ(i, vx * n, vy * n * 0.72, vz * n);
    }
    geo.computeVertexNormals();
    return geo;
  }

  function createPinwheelRotorGeometry(THREE) {
    // 4枚の花びら型立体風車ブレード（看板に一切見えない有機的な花風車形状）
    var shape = new THREE.Shape();
    shape.moveTo(0, 0);
    for (var b = 0; b < 4; b++) {
      var a0 = (b / 4) * Math.PI * 2;
      var aMid = a0 + 0.36;
      var aTip = a0 + 0.62;
      var aBack = a0 + 0.92;
      shape.quadraticCurveTo(
        Math.cos(aMid) * 0.24, Math.sin(aMid) * 0.24,
        Math.cos(aTip) * 0.34, Math.sin(aTip) * 0.34
      );
      shape.quadraticCurveTo(
        Math.cos(aBack) * 0.16, Math.sin(aBack) * 0.16,
        0, 0
      );
    }
    var geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.026,
      bevelEnabled: true,
      bevelSegments: 3,
      steps: 1,
      bevelSize: 0.014,
      bevelThickness: 0.014,
      curveSegments: 10
    });
    geo.translate(0, 0, -0.013);
    geo.computeVertexNormals();
    return geo;
  }

  function World3D(container, mechanismModule) {
    this.container = container;
    this.M = mechanismModule;
    this.THREE = window.THREE;
    this.dummy = new this.THREE.Object3D();
    this.tempVec = new this.THREE.Vector3();
    this.tempColor = new this.THREE.Color();

    this.camPos = new this.THREE.Vector3(46, 3.2, -6.5);
    this.camLook = new this.THREE.Vector3(41, 1.05, 4.8);
    this.userYawOffset = 0.0;
    this.userPitchOffset = 0.0;

    this.ribbonNodes = [];
    for (var i = 0; i < 16; i++) {
      this.ribbonNodes.push(new this.THREE.Vector3(42, 1.1, 0));
    }

    this.petalParticles = [];

    this._initEngine();
    this._initMaterials();
    this._buildEnvironment();
    this._buildRunnerRig();
    this._buildInstancedHorsesAndMats();
    this._buildAccumulationProps();
  }

  World3D.prototype._initEngine = function () {
    var THREE = this.THREE;
    var w = Math.max(320, this.container.clientWidth || window.innerWidth);
    var h = Math.max(240, this.container.clientHeight || window.innerHeight);

    this.scene = new THREE.Scene();
    this.fogColor = new THREE.Color(0xc8d9e6);
    this.scene.fog = new THREE.FogExp2(this.fogColor.getHex(), 0.0068);

    this.camera = new THREE.PerspectiveCamera(48, w / h, 0.25, 260);
    this.camera.position.copy(this.camPos);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    if ('outputColorSpace' in this.renderer && THREE.SRGBColorSpace) {
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    } else if ('outputEncoding' in this.renderer && THREE.sRGBEncoding) {
      this.renderer.outputEncoding = THREE.sRGBEncoding;
    }
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;

    this.container.appendChild(this.renderer.domElement);

    this.hemiLight = new THREE.HemisphereLight(0x8ec5f8, 0x3b4d2b, 0.54);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff0d4, 1.26);
    this.sunLight.position.set(55, 38, 25);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.camera.near = 4;
    this.sunLight.shadow.camera.far = 110;
    var d = 22;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight(0x6ba6e8, 0.30);
    this.rimLight.position.set(-30, 14, -25);
    this.scene.add(this.rimLight);
  };

  World3D.prototype._initMaterials = function () {
    var THREE = this.THREE;
    this.tex = window.UmatobiTextures.createAllTextures(THREE);

    this.mats = {
      MAT_SKY_DOME: new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          topColor: { value: new THREE.Color(0x1b5699) },
          midColor: { value: new THREE.Color(0x5599d6) },
          horizonColor: { value: new THREE.Color(0xe8c79c) }
        },
        vertexShader: [
          'varying vec3 vWorldPos;',
          'void main() {',
          '  vec4 wp = modelMatrix * vec4(position, 1.0);',
          '  vWorldPos = wp.xyz;',
          '  gl_Position = projectionMatrix * viewMatrix * wp;',
          '}'
        ].join('\n'),
        fragmentShader: [
          'uniform vec3 topColor;',
          'uniform vec3 midColor;',
          'uniform vec3 horizonColor;',
          'varying vec3 vWorldPos;',
          'void main() {',
          '  float h = normalize(vWorldPos).y;',
          '  float t1 = smoothstep(-0.04, 0.24, h);',
          '  float t2 = smoothstep(0.22, 0.78, h);',
          '  vec3 col = mix(horizonColor, midColor, t1);',
          '  col = mix(col, topColor, t2);',
          '  gl_FragColor = vec4(col, 1.0);',
          '}'
        ].join('\n')
      }),

      MAT_TRACK_CLAY: new THREE.MeshStandardMaterial({
        color: 0xd99b78,
        map: this.tex.clayTrack.map,
        bumpMap: this.tex.clayTrack.bumpMap,
        bumpScale: 0.035,
        roughnessMap: this.tex.clayTrack.roughnessMap,
        roughness: 0.88,
        metalness: 0.02
      }),

      MAT_MEADOW_GRASS: new THREE.MeshStandardMaterial({
        color: 0x7cb368,
        map: this.tex.meadowGrass.map,
        bumpMap: this.tex.meadowGrass.bumpMap,
        bumpScale: 0.045,
        roughnessMap: this.tex.meadowGrass.roughnessMap,
        roughness: 0.92,
        metalness: 0.02
      }),

      MAT_BRICK_CURB: new THREE.MeshStandardMaterial({
        color: 0xc98a70,
        map: this.tex.brickStone.map,
        bumpMap: this.tex.brickStone.bumpMap,
        bumpScale: 0.04,
        roughnessMap: this.tex.brickStone.roughnessMap,
        roughness: 0.82,
        metalness: 0.04
      }),

      MAT_NATURAL_STONE: new THREE.MeshStandardMaterial({
        color: 0xb5aba0,
        map: this.tex.naturalRock.map,
        bumpMap: this.tex.naturalRock.bumpMap,
        bumpScale: 0.045,
        roughnessMap: this.tex.naturalRock.roughnessMap,
        roughness: 0.84,
        metalness: 0.05
      }),

      MAT_CEDAR_WOOD: new THREE.MeshStandardMaterial({
        color: 0xb87d4b,
        map: this.tex.woodGrain.map,
        bumpMap: this.tex.woodGrain.bumpMap,
        bumpScale: 0.035,
        roughnessMap: this.tex.woodGrain.roughnessMap,
        roughness: 0.76,
        metalness: 0.03
      }),

      MAT_TREE_FOLIAGE: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.tex.foliage.map,
        bumpMap: this.tex.foliage.bumpMap,
        bumpScale: 0.06,
        roughnessMap: this.tex.foliage.roughnessMap,
        roughness: 0.80,
        metalness: 0.02
      }),

      MAT_POND_WATER: new THREE.MeshStandardMaterial({
        color: 0x7fd4ee,
        map: this.tex.rippledWater.map,
        bumpMap: this.tex.rippledWater.bumpMap,
        bumpScale: 0.028,
        roughnessMap: this.tex.rippledWater.roughnessMap,
        roughness: 0.16,
        metalness: 0.30
      }),

      MAT_GYM_MAT_BLUE: new THREE.MeshStandardMaterial({
        color: 0x2563af,
        map: this.tex.gymMatCanvas.map,
        bumpMap: this.tex.gymMatCanvas.bumpMap,
        bumpScale: 0.026,
        roughnessMap: this.tex.gymMatCanvas.roughnessMap,
        roughness: 0.62,
        metalness: 0.05
      }),

      MAT_PLAZA_RUG_WOVEN: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.tex.gymMatCanvas.map,
        bumpMap: this.tex.gymMatCanvas.bumpMap,
        bumpScale: 0.03,
        roughnessMap: this.tex.gymMatCanvas.roughnessMap,
        roughness: 0.76,
        metalness: 0.03
      }),

      MAT_BRUSHED_METAL: new THREE.MeshStandardMaterial({
        color: 0xd5dde6,
        map: this.tex.brushedMetal.map,
        bumpMap: this.tex.brushedMetal.bumpMap,
        bumpScale: 0.015,
        roughnessMap: this.tex.brushedMetal.roughnessMap,
        roughness: 0.34,
        metalness: 0.78
      }),

      MAT_RUNNER_JERSEY: new THREE.MeshStandardMaterial({
        color: 0xd93829,
        map: this.tex.wovenFabric.map,
        bumpMap: this.tex.wovenFabric.bumpMap,
        bumpScale: 0.022,
        roughnessMap: this.tex.wovenFabric.roughnessMap,
        roughness: 0.78,
        metalness: 0.02
      }),

      MAT_ATHLETIC_SHORTS: new THREE.MeshStandardMaterial({
        color: 0x1d3158,
        map: this.tex.wovenFabric.map,
        bumpMap: this.tex.wovenFabric.bumpMap,
        bumpScale: 0.02,
        roughnessMap: this.tex.wovenFabric.roughnessMap,
        roughness: 0.82,
        metalness: 0.02
      }),

      MAT_HORSE_JERSEY_INSTANCED: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.tex.wovenFabric.map,
        bumpMap: this.tex.wovenFabric.bumpMap,
        bumpScale: 0.022,
        roughnessMap: this.tex.wovenFabric.roughnessMap,
        roughness: 0.78,
        metalness: 0.02
      }),

      MAT_CHARACTER_SKIN: new THREE.MeshStandardMaterial({
        color: 0xe6a67e,
        map: this.tex.skinLeather.map,
        bumpMap: this.tex.skinLeather.bumpMap,
        bumpScale: 0.01,
        roughnessMap: this.tex.skinLeather.roughnessMap,
        roughness: 0.66,
        metalness: 0.02
      }),

      MAT_CHARACTER_HAIR: new THREE.MeshStandardMaterial({
        color: 0x2b1b14,
        map: this.tex.woodGrain.map,
        bumpMap: this.tex.woodGrain.bumpMap,
        bumpScale: 0.018,
        roughnessMap: this.tex.woodGrain.roughnessMap,
        roughness: 0.62,
        metalness: 0.05
      }),

      MAT_ATHLETIC_SHOE: new THREE.MeshStandardMaterial({
        color: 0xf2eadc,
        map: this.tex.skinLeather.map,
        bumpMap: this.tex.skinLeather.bumpMap,
        bumpScale: 0.016,
        roughnessMap: this.tex.skinLeather.roughnessMap,
        roughness: 0.52,
        metalness: 0.08
      }),

      MAT_WIND_RIBBON_SCARF: new THREE.MeshStandardMaterial({
        color: 0xf4ae2a,
        emissive: 0x4a2600,
        emissiveIntensity: 0.35,
        map: this.tex.wovenFabric.map,
        bumpMap: this.tex.wovenFabric.bumpMap,
        bumpScale: 0.018,
        roughnessMap: this.tex.wovenFabric.roughnessMap,
        roughness: 0.55,
        metalness: 0.12
      }),

      MAT_CONTACT_AO: new THREE.MeshBasicMaterial({
        map: this.tex.contactAO,
        transparent: true,
        opacity: 0.86,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2
      })
    };
  };

  World3D.prototype._buildEnvironment = function () {
    var THREE = this.THREE;
    var R = this.M.TRACK_RADIUS;

    var skyGeo = new THREE.SphereGeometry(210, 32, 20);
    this.skyMesh = new THREE.Mesh(skyGeo, this.mats.MAT_SKY_DOME);
    this.scene.add(this.skyMesh);

    var groundGeo = new THREE.CircleGeometry(185, 72);
    groundGeo.rotateX(-Math.PI * 0.5);
    var groundMesh = new THREE.Mesh(groundGeo, this.mats.MAT_MEADOW_GRASS);
    groundMesh.position.y = -0.02;
    groundMesh.receiveShadow = true;
    this.scene.add(groundMesh);

    var trackInner = R - 2.55;
    var trackOuter = R + 2.55;
    var trackGeo = new THREE.RingGeometry(trackInner, trackOuter, 128, 3);
    trackGeo.rotateX(-Math.PI * 0.5);
    var uv = trackGeo.attributes.uv;
    var pos = trackGeo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var px = pos.getX(i);
      var pz = pos.getZ(i);
      var ang = Math.atan2(pz, px);
      var rad = Math.sqrt(px * px + pz * pz);
      uv.setXY(i, (ang / (Math.PI * 2) + 0.5) * 8.0, (rad - trackInner) / (trackOuter - trackInner));
    }
    var trackMesh = new THREE.Mesh(trackGeo, this.mats.MAT_TRACK_CLAY);
    trackMesh.position.y = 0.0;
    trackMesh.receiveShadow = true;
    this.scene.add(trackMesh);

    var wallGeo = new THREE.TorusGeometry(R + 9.2, 0.52, 14, 96);
    wallGeo.rotateX(Math.PI * 0.5);
    wallGeo.scale(1, 1.35, 1);
    var wallMesh = new THREE.Mesh(wallGeo, this.mats.MAT_BRICK_CURB);
    wallMesh.position.y = 0.36;
    wallMesh.castShadow = true;
    wallMesh.receiveShadow = true;
    this.scene.add(wallMesh);

    var pondRadius = 12.2;
    var pondGeo = new THREE.CircleGeometry(pondRadius, 48);
    pondGeo.rotateX(-Math.PI * 0.5);
    this.pondMesh = new THREE.Mesh(pondGeo, this.mats.MAT_POND_WATER);
    this.pondMesh.position.set(0, 0.03, 0);
    this.pondMesh.receiveShadow = true;
    this.scene.add(this.pondMesh);

    var pondRimGeo = new THREE.TorusGeometry(pondRadius + 0.32, 0.38, 14, 56);
    pondRimGeo.rotateX(Math.PI * 0.5);
    var pondRimMesh = new THREE.Mesh(pondRimGeo, this.mats.MAT_BRICK_CURB);
    pondRimMesh.position.set(0, 0.12, 0);
    pondRimMesh.castShadow = true;
    pondRimMesh.receiveShadow = true;
    this.scene.add(pondRimMesh);

    // 中央広場・100人整列用の10枚の織りラグマット (InstancedMesh)
    var rugGeo = createBeveledMatGeometry(THREE, 7.6, 4.4, 0.08, 0.45);
    this.rugInst = new THREE.InstancedMesh(rugGeo, this.mats.MAT_PLAZA_RUG_WOVEN, 10);
    this.rugInst.receiveShadow = true;
    for (var g = 0; g < 10; g++) {
      var angG = (g / 10) * Math.PI * 2 + 0.18;
      var radG = 26.4;
      this.dummy.position.set(Math.cos(angG) * radG, 0.01, Math.sin(angG) * radG);
      this.dummy.rotation.set(0, -angG + Math.PI * 0.5, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.rugInst.setMatrixAt(g, this.dummy.matrix);
      this.tempColor.setHex(RUG_PALETTE[g % RUG_PALETTE.length]);
      this.rugInst.setColorAt(g, this.tempColor);
    }
    this.rugInst.instanceColor.needsUpdate = true;
    this.scene.add(this.rugInst);

    // 樹木48本
    var treeCount = 48;
    var trunkGeo = createSmoothCapsuleGeometry(THREE, 0.24, 0.38, 2.5, 16, 6);
    var canopyGeo = new THREE.SphereGeometry(1.55, 22, 18);
    var aoDiscGeo = new THREE.PlaneGeometry(1, 1);
    aoDiscGeo.rotateX(-Math.PI * 0.5);

    this.treeTrunkInst = new THREE.InstancedMesh(trunkGeo, this.mats.MAT_CEDAR_WOOD, treeCount);
    this.treeCanopyInst = new THREE.InstancedMesh(canopyGeo, this.mats.MAT_TREE_FOLIAGE, treeCount * 2);
    this.treeAOInst = new THREE.InstancedMesh(aoDiscGeo, this.mats.MAT_CONTACT_AO, treeCount);
    this.treeTrunkInst.castShadow = true;
    this.treeCanopyInst.castShadow = true;
    this.treeCanopyInst.receiveShadow = true;

    var foliageTints = [0x4c8c42, 0x3b7a38, 0x629c44, 0x7ea63e, 0xd48b35];
    for (var t = 0; t < treeCount; t++) {
      var ta = (t / treeCount) * Math.PI * 2 + (t % 3) * 0.04;
      var tr = (t % 4 === 0) ? (16.8 + (t % 3) * 1.4) : (R + 11.8 + (t % 5) * 2.6);
      var tx = Math.cos(ta) * tr;
      var tz = Math.sin(ta) * tr;
      var sc = 0.85 + (t % 5) * 0.14;

      this.dummy.position.set(tx, 1.2 * sc, tz);
      this.dummy.rotation.set(0, ta, 0);
      this.dummy.scale.set(sc, sc, sc);
      this.dummy.updateMatrix();
      this.treeTrunkInst.setMatrixAt(t, this.dummy.matrix);

      this.dummy.position.set(tx, 0.015, tz);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(3.4 * sc, 1, 3.4 * sc);
      this.dummy.updateMatrix();
      this.treeAOInst.setMatrixAt(t, this.dummy.matrix);

      for (var lobe = 0; lobe < 2; lobe++) {
        var idxC = t * 2 + lobe;
        var ly = (2.65 + lobe * 1.05) * sc;
        var lScale = (1.12 - lobe * 0.24) * sc;
        this.dummy.position.set(tx + (lobe ? 0.32 : -0.15), ly, tz + (lobe ? -0.25 : 0.15));
        this.dummy.scale.set(lScale * 1.12, lScale * 0.88, lScale * 1.08);
        this.dummy.updateMatrix();
        this.treeCanopyInst.setMatrixAt(idxC, this.dummy.matrix);
        this.tempColor.setHex(foliageTints[(t + lobe) % foliageTints.length]);
        this.treeCanopyInst.setColorAt(idxC, this.tempColor);
      }
    }
    this.treeCanopyInst.instanceColor.needsUpdate = true;
    this.scene.add(this.treeTrunkInst);
    this.scene.add(this.treeCanopyInst);
    this.scene.add(this.treeAOInst);

    // 自然花崗岩・縁石 160個（専用 MAT_NATURAL_STONE 使用）
    var stoneCount = 160;
    var stoneGeo = createNaturalStoneGeometry(THREE, 0.40);
    this.stoneInst = new THREE.InstancedMesh(stoneGeo, this.mats.MAT_NATURAL_STONE, stoneCount);
    this.stoneInst.castShadow = true;
    this.stoneInst.receiveShadow = true;
    for (var st = 0; st < stoneCount; st++) {
      var sa = (st / stoneCount) * Math.PI * 2;
      var sr = (st % 2 === 0) ? (R - 2.82) : (R + 2.82);
      this.dummy.position.set(Math.cos(sa) * sr, 0.09, Math.sin(sa) * sr);
      this.dummy.rotation.set(0, sa * 2.1, (st % 3) * 0.2);
      this.dummy.scale.set(0.82, 0.52, 1.12);
      this.dummy.updateMatrix();
      this.stoneInst.setMatrixAt(st, this.dummy.matrix);
    }
    this.scene.add(this.stoneInst);

    // 木柵ポスト 90本
    var postCount = 90;
    var postGeo = createSmoothCapsuleGeometry(THREE, 0.09, 0.10, 0.85, 14, 5);
    this.fenceInst = new THREE.InstancedMesh(postGeo, this.mats.MAT_CEDAR_WOOD, postCount);
    this.fenceInst.castShadow = true;
    for (var fp = 0; fp < postCount; fp++) {
      var fa = (fp / postCount) * Math.PI * 2;
      var fr = R + 5.8;
      this.dummy.position.set(Math.cos(fa) * fr, 0.42, Math.sin(fa) * fr);
      this.dummy.rotation.set(0, -fa, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.fenceInst.setMatrixAt(fp, this.dummy.matrix);
    }
    this.scene.add(this.fenceInst);

    // 芝生の立体草花株 320株
    var tuftCount = 320;
    var tuftGeo = new THREE.ConeGeometry(0.18, 0.42, 7);
    tuftGeo.translate(0, 0.20, 0);
    this.tuftInst = new THREE.InstancedMesh(tuftGeo, this.mats.MAT_TREE_FOLIAGE, tuftCount);
    for (var tf = 0; tf < tuftCount; tf++) {
      var tfa = ((tf * 137.5) % 360) * (Math.PI / 180);
      var tfr = (tf % 3 === 0) ? (13.6 + (tf % 11) * 1.1) : (R + 3.4 + (tf % 9) * 0.9);
      this.dummy.position.set(Math.cos(tfa) * tfr, 0, Math.sin(tfa) * tfr);
      this.dummy.rotation.set(0.08, tfa, -0.06);
      var tsc = 0.7 + (tf % 5) * 0.16;
      this.dummy.scale.set(tsc, tsc, tsc);
      this.dummy.updateMatrix();
      this.tuftInst.setMatrixAt(tf, this.dummy.matrix);
      this.tempColor.setHex(tf % 7 === 0 ? 0xeab308 : (tf % 11 === 0 ? 0xf56565 : 0x489c46));
      this.tuftInst.setColorAt(tf, this.tempColor);
    }
    this.tuftInst.instanceColor.needsUpdate = true;
    this.scene.add(this.tuftInst);
  };

  World3D.prototype._buildRunnerRig = function () {
    var THREE = this.THREE;

    this.runnerRoot = new THREE.Group();
    this.runnerBodyPivot = new THREE.Group();
    this.runnerRoot.add(this.runnerBodyPivot);

    var torsoMesh = new THREE.Mesh(createTorsoLatheGeometry(THREE), this.mats.MAT_RUNNER_JERSEY);
    torsoMesh.position.y = 0.76;
    torsoMesh.castShadow = true;
    this.runnerBodyPivot.add(torsoMesh);

    var hipsGeo = createSmoothCapsuleGeometry(THREE, 0.16, 0.15, 0.14, 22, 6);
    hipsGeo.scale(1.14, 0.52, 0.86);
    var hipsMesh = new THREE.Mesh(hipsGeo, this.mats.MAT_ATHLETIC_SHORTS);
    hipsMesh.position.y = 0.53;
    hipsMesh.castShadow = true;
    this.runnerBodyPivot.add(hipsMesh);

    this.runnerHeadPivot = new THREE.Group();
    this.runnerHeadPivot.position.set(0, 1.16, 0.02);
    var headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.185, 28, 22), this.mats.MAT_CHARACTER_SKIN);
    headMesh.castShadow = true;
    this.runnerHeadPivot.add(headMesh);

    var capMesh = new THREE.Mesh(createCapLatheGeometry(THREE), this.mats.MAT_RUNNER_JERSEY);
    capMesh.position.y = 0.03;
    capMesh.rotation.x = -0.14;
    capMesh.castShadow = true;
    this.runnerHeadPivot.add(capMesh);

    var eyeGeo = new THREE.SphereGeometry(0.026, 12, 10);
    var eyeL = new THREE.Mesh(eyeGeo, this.mats.MAT_CHARACTER_HAIR);
    var eyeR = new THREE.Mesh(eyeGeo, this.mats.MAT_CHARACTER_HAIR);
    eyeL.position.set(0.068, 0.01, 0.165);
    eyeR.position.set(-0.068, 0.01, 0.165);
    this.runnerHeadPivot.add(eyeL);
    this.runnerHeadPivot.add(eyeR);
    this.runnerBodyPivot.add(this.runnerHeadPivot);

    var armGeo = createSmoothCapsuleGeometry(THREE, 0.052, 0.044, 0.36, 18, 6);
    armGeo.translate(0, -0.18, 0);
    this.runnerArmL = new THREE.Mesh(armGeo, this.mats.MAT_CHARACTER_SKIN);
    this.runnerArmR = new THREE.Mesh(armGeo, this.mats.MAT_CHARACTER_SKIN);
    this.runnerArmL.position.set(0.22, 0.96, 0);
    this.runnerArmR.position.set(-0.22, 0.96, 0);
    this.runnerArmL.castShadow = true;
    this.runnerArmR.castShadow = true;
    this.runnerBodyPivot.add(this.runnerArmL);
    this.runnerBodyPivot.add(this.runnerArmR);

    var legGeo = createSmoothCapsuleGeometry(THREE, 0.068, 0.052, 0.38, 18, 6);
    legGeo.translate(0, -0.19, 0);
    var shoeGeo = createShoeGeometry(THREE);

    this.runnerLegL = new THREE.Group();
    this.runnerLegR = new THREE.Group();
    this.runnerLegL.position.set(0.10, 0.46, 0);
    this.runnerLegR.position.set(-0.10, 0.46, 0);

    var legMeshL = new THREE.Mesh(legGeo, this.mats.MAT_CHARACTER_SKIN);
    var legMeshR = new THREE.Mesh(legGeo, this.mats.MAT_CHARACTER_SKIN);
    legMeshL.castShadow = true;
    legMeshR.castShadow = true;

    var shoeL = new THREE.Mesh(shoeGeo, this.mats.MAT_ATHLETIC_SHOE);
    var shoeR = new THREE.Mesh(shoeGeo, this.mats.MAT_ATHLETIC_SHOE);
    shoeL.position.set(0, -0.40, 0.03);
    shoeR.position.set(0, -0.40, 0.03);
    shoeL.castShadow = true;
    shoeR.castShadow = true;

    this.runnerLegL.add(legMeshL);
    this.runnerLegL.add(shoeL);
    this.runnerLegR.add(legMeshR);
    this.runnerLegR.add(shoeR);
    this.runnerBodyPivot.add(this.runnerLegL);
    this.runnerBodyPivot.add(this.runnerLegR);

    var aoGeo = new THREE.PlaneGeometry(1.25, 1.25);
    aoGeo.rotateX(-Math.PI * 0.5);
    this.runnerContactAO = new THREE.Mesh(aoGeo, this.mats.MAT_CONTACT_AO);
    this.runnerContactAO.position.y = 0.018;
    this.scene.add(this.runnerContactAO);

    this.dizzyGroup = new THREE.Group();
    var orbGeo = new THREE.SphereGeometry(0.065, 16, 12);
    for (var d = 0; d < 3; d++) {
      var orb = new THREE.Mesh(orbGeo, this.mats.MAT_WIND_RIBBON_SCARF);
      var ang = (d / 3) * Math.PI * 2;
      orb.position.set(Math.cos(ang) * 0.34, 0, Math.sin(ang) * 0.34);
      this.dizzyGroup.add(orb);
    }
    this.dizzyGroup.visible = false;
    this.scene.add(this.dizzyGroup);

    this.scene.add(this.runnerRoot);

    var segGeo = createSmoothCapsuleGeometry(THREE, 0.048, 0.038, 0.28, 12, 4);
    segGeo.rotateX(Math.PI * 0.5);
    this.ribbonInst = new THREE.InstancedMesh(segGeo, this.mats.MAT_WIND_RIBBON_SCARF, 15);
    this.ribbonInst.castShadow = true;
    this.ribbonInst.frustumCulled = false;
    this.scene.add(this.ribbonInst);
  };

  World3D.prototype._buildInstancedHorsesAndMats = function () {
    var THREE = this.THREE;
    var N = this.M.TOTAL_HORSES;

    var torsoGeo = createTorsoLatheGeometry(THREE);
    var hipsGeo = createSmoothCapsuleGeometry(THREE, 0.16, 0.15, 0.14, 18, 5);
    hipsGeo.scale(1.14, 0.52, 0.86);
    var headGeo = new THREE.SphereGeometry(0.18, 22, 18);
    var capGeo = createCapLatheGeometry(THREE);
    var limbGeo = createSmoothCapsuleGeometry(THREE, 0.056, 0.046, 0.38, 14, 5);
    var aoGeo = new THREE.PlaneGeometry(1.35, 1.35);
    aoGeo.rotateX(-Math.PI * 0.5);

    this.hTorsoInst = new THREE.InstancedMesh(torsoGeo, this.mats.MAT_HORSE_JERSEY_INSTANCED, N);
    this.hHipsInst = new THREE.InstancedMesh(hipsGeo, this.mats.MAT_ATHLETIC_SHORTS, N);
    this.hHeadInst = new THREE.InstancedMesh(headGeo, this.mats.MAT_CHARACTER_SKIN, N);
    this.hCapInst = new THREE.InstancedMesh(capGeo, this.mats.MAT_HORSE_JERSEY_INSTANCED, N);
    this.hLimbInst = new THREE.InstancedMesh(limbGeo, this.mats.MAT_CHARACTER_SKIN, N * 4);
    this.hAOInst = new THREE.InstancedMesh(aoGeo, this.mats.MAT_CONTACT_AO, N);

    this.hTorsoInst.castShadow = true;
    this.hTorsoInst.receiveShadow = true;
    this.hHipsInst.castShadow = true;
    this.hHeadInst.castShadow = true;
    this.hCapInst.castShadow = true;
    this.hLimbInst.castShadow = true;

    var allInst = [this.hTorsoInst, this.hHipsInst, this.hHeadInst, this.hCapInst, this.hLimbInst, this.hAOInst];
    for (var k = 0; k < allInst.length; k++) {
      allInst[k].frustumCulled = false;
      this.scene.add(allInst[k]);
    }

    for (var i = 0; i < N; i++) {
      var colHex = JERSEY_PALETTE[i % JERSEY_PALETTE.length];
      this.tempColor.setHex(colHex);
      this.hTorsoInst.setColorAt(i, this.tempColor);
      this.hCapInst.setColorAt(i, this.tempColor);
    }
    this.hTorsoInst.instanceColor.needsUpdate = true;
    this.hCapInst.instanceColor.needsUpdate = true;

    var matGeo = createBeveledMatGeometry(THREE, 2.2, 1.85, 0.14, 0.28);
    this.gymMatInst = new THREE.InstancedMesh(matGeo, this.mats.MAT_GYM_MAT_BLUE, N);
    this.gymMatInst.receiveShadow = true;
    this.gymMatInst.castShadow = true;
    this.gymMatInst.frustumCulled = false;
    this.scene.add(this.gymMatInst);

    var matAOGeo = new THREE.PlaneGeometry(2.6, 2.25);
    matAOGeo.rotateX(-Math.PI * 0.5);
    this.matAOInst = new THREE.InstancedMesh(matAOGeo, this.mats.MAT_CONTACT_AO, N);
    this.matAOInst.frustumCulled = false;
    this.scene.add(this.matAOInst);
  };

  World3D.prototype._buildAccumulationProps = function () {
    var THREE = this.THREE;
    var R = this.M.TRACK_RADIUS;

    this.pinwheelCount = 40;
    var poleGeo = createSmoothCapsuleGeometry(THREE, 0.032, 0.04, 1.15, 12, 4);
    var rotorGeo = createPinwheelRotorGeometry(THREE);

    this.pinPoleInst = new THREE.InstancedMesh(poleGeo, this.mats.MAT_BRUSHED_METAL, this.pinwheelCount);
    this.pinRotorInst = new THREE.InstancedMesh(rotorGeo, this.mats.MAT_WIND_RIBBON_SCARF, this.pinwheelCount);
    this.pinPoleInst.castShadow = true;
    this.pinRotorInst.castShadow = true;
    this.pinRotorInst.frustumCulled = false;

    this.pinwheelAngles = new Float32Array(this.pinwheelCount);
    for (var i = 0; i < this.pinwheelCount; i++) {
      var a = (i / this.pinwheelCount) * Math.PI * 2;
      var pr = R - 3.25;
      this.dummy.position.set(Math.cos(a) * pr, 0.58, Math.sin(a) * pr);
      this.dummy.rotation.set(0, -a, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.pinPoleInst.setMatrixAt(i, this.dummy.matrix);
    }
    this.scene.add(this.pinPoleInst);
    this.scene.add(this.pinRotorInst);

    // 蓄積③：踏み切り花びら＆白線跡（r128 共有マテリアル互換のため初期時点で全インスタンスに instanceColor を初期化）
    this.maxFootsteps = 240;
    var stepMarkGeo = createBeveledMatGeometry(THREE, 0.42, 0.28, 0.018, 0.10);
    this.footstepInst = new THREE.InstancedMesh(stepMarkGeo, this.mats.MAT_PLAZA_RUG_WOVEN, this.maxFootsteps);
    this.footstepInst.frustumCulled = false;
    this.dummy.scale.set(0, 0, 0);
    this.dummy.updateMatrix();
    this.tempColor.setHex(0xffffff);
    for (var f = 0; f < this.maxFootsteps; f++) {
      this.footstepInst.setMatrixAt(f, this.dummy.matrix);
      this.footstepInst.setColorAt(f, this.tempColor);
    }
    this.footstepInst.instanceColor.needsUpdate = true;
    this.scene.add(this.footstepInst);

    // 舞い散る立体花びらパーティクル
    this.maxPetals = 120;
    var petalGeo = new THREE.SphereGeometry(0.075, 10, 8);
    petalGeo.scale(1.0, 0.25, 1.5);
    this.petalInst = new THREE.InstancedMesh(petalGeo, this.mats.MAT_WIND_RIBBON_SCARF, this.maxPetals);
    this.petalInst.frustumCulled = false;
    for (var p = 0; p < this.maxPetals; p++) {
      this.petalParticles.push({
        active: false,
        x: 0, y: -10, z: 0,
        vx: 0, vy: 0, vz: 0,
        life: 0, maxLife: 1.5,
        rot: p * 0.5
      });
      this.petalInst.setMatrixAt(p, this.dummy.matrix);
    }
    this.scene.add(this.petalInst);
  };

  World3D.prototype.spawnPetalBurst = function (worldX, worldY, worldZ, count) {
    var spawned = 0;
    for (var i = 0; i < this.petalParticles.length && spawned < count; i++) {
      var pt = this.petalParticles[i];
      if (!pt.active) {
        var ang = (spawned / count) * Math.PI * 2 + Math.random() * 0.5;
        var spd = 1.6 + Math.random() * 2.8;
        pt.active = true;
        pt.x = worldX;
        pt.y = worldY;
        pt.z = worldZ;
        pt.vx = Math.cos(ang) * spd;
        pt.vy = 2.4 + Math.random() * 2.6;
        pt.vz = Math.sin(ang) * spd;
        pt.life = 0;
        pt.maxLife = 1.1 + Math.random() * 0.8;
        spawned++;
      }
    }
  };

  World3D.prototype.addCameraOrbit = function (deltaYaw, deltaPitch) {
    this.userYawOffset = Math.max(-1.15, Math.min(1.15, this.userYawOffset + deltaYaw));
    this.userPitchOffset = Math.max(-0.28, Math.min(0.55, this.userPitchOffset + deltaPitch));
  };

  World3D.prototype.syncAndRender = function (sim, dt) {
    var M = this.M.MechanismSimulator;
    var r = sim.runner;
    var t = sim.time;

    this.tex.rippledWater.map.offset.x = (t * 0.025) % 1;
    this.tex.rippledWater.map.offset.y = (t * 0.018) % 1;
    this.tex.rippledWater.bumpMap.offset.x = (-t * 0.02) % 1;

    var stg = this.M.getStageForHorse(Math.min(99, sim.currentHorseIndex));
    var warmMix = (stg.id - 1) / 3.0;
    this.mats.MAT_SKY_DOME.uniforms.horizonColor.value.setRGB(
      0.90 + warmMix * 0.06,
      0.78 - warmMix * 0.11,
      0.62 - warmMix * 0.14
    );

    var rw = M.trackToWorld(r.s, r.l, r.y);
    this.runnerRoot.position.set(rw.x, rw.y, rw.z);
    this.runnerRoot.rotation.set(0, rw.heading, 0);

    var crouchOffset = -r.crouchDepth * 0.16;
    this.runnerBodyPivot.position.y = crouchOffset;
    this.runnerBodyPivot.rotation.set(r.pitch + r.crouchDepth * 0.24, 0, r.roll);

    this.dizzyGroup.visible = false;

    if (r.phase === 'RUNNING_CHARGE') {
      var sw = Math.sin(r.strideCycle);
      this.runnerLegL.rotation.set(sw * 0.85, 0, 0);
      this.runnerLegR.rotation.set(-sw * 0.85, 0, 0);
      this.runnerArmL.rotation.set(-sw * 0.78 - 0.2, 0, 0.12);
      this.runnerArmR.rotation.set(sw * 0.78 - 0.2, 0, -0.12);
    } else if (r.phase === 'AIR_APPROACH' || r.phase === 'HAND_PLANTED') {
      var reachAngle = -1.35 - r.armReach * 0.55;
      this.runnerArmL.rotation.set(reachAngle, 0, 0.16);
      this.runnerArmR.rotation.set(reachAngle, 0, -0.16);
      this.runnerLegL.rotation.set(0.25, 0, r.legSpread * 0.78);
      this.runnerLegR.rotation.set(0.25, 0, -r.legSpread * 0.78);
    } else if (r.phase === 'VAULT_FLIGHT' || r.phase === 'MAT_BOUNCE_FLIGHT') {
      var spread = Math.max(0.35, r.legSpread * 0.95);
      this.runnerLegL.rotation.set(-0.22, 0, spread);
      this.runnerLegR.rotation.set(-0.22, 0, -spread);
      this.runnerArmL.rotation.set(-0.85, 0, 0.65);
      this.runnerArmR.rotation.set(-0.85, 0, -0.65);
    } else if (r.phase === 'FAIL_SKID_STOP') {
      var kick = Math.sin(r.comicalTimer * 14.0) * 0.45;
      this.runnerBodyPivot.position.y = -0.32;
      this.runnerBodyPivot.rotation.set(Math.PI * 0.46, 0, Math.sin(r.comicalTimer * 6) * 0.08);
      this.runnerLegL.rotation.set(0.3 + kick, 0, 0.18);
      this.runnerLegR.rotation.set(0.3 - kick, 0, -0.18);
      this.runnerArmL.rotation.set(-2.2, 0, 0.4);
      this.runnerArmR.rotation.set(-2.2, 0, -0.4);
      this.dizzyGroup.visible = true;
      this.dizzyGroup.position.set(rw.x, 0.85, rw.z);
      this.dizzyGroup.rotation.y = t * 4.5;
    } else if (r.phase === 'FAIL_PERCH_STOP') {
      if (r.vaultStyle === 'BELLY_SEESAW') {
        var seesaw = Math.sin(r.comicalTimer * 5.5) * 0.28;
        this.runnerBodyPivot.position.y = -0.38;
        this.runnerBodyPivot.rotation.set(Math.PI * 0.48 + seesaw, 0, 0);
        this.runnerLegL.rotation.set(0.2, 0, 0.35);
        this.runnerLegR.rotation.set(0.2, 0, -0.35);
        this.runnerArmL.rotation.set(-1.4, 0, 0.55);
        this.runnerArmR.rotation.set(-1.4, 0, -0.55);
      } else {
        var wiggle = Math.sin(r.comicalTimer * 15.0) * 0.52;
        this.runnerBodyPivot.position.y = 0.55;
        this.runnerBodyPivot.rotation.set(Math.PI * 0.88, 0, Math.sin(r.comicalTimer * 5) * 0.15);
        this.runnerLegL.rotation.set(wiggle, 0, 0.24);
        this.runnerLegR.rotation.set(-wiggle, 0, -0.24);
        this.runnerArmL.rotation.set(-0.4, 0, 0.3);
        this.runnerArmR.rotation.set(-0.4, 0, -0.3);
      }
      this.dizzyGroup.visible = true;
      this.dizzyGroup.position.set(rw.x, 1.48, rw.z);
      this.dizzyGroup.rotation.y = t * 4.5;
    } else if (r.phase === 'CELEBRATE_100') {
      var jumpJoy = Math.abs(Math.sin(t * 5.2)) * 0.45;
      this.runnerRoot.position.y = jumpJoy;
      this.runnerBodyPivot.rotation.set(0, t * 1.8, 0);
      this.runnerArmL.rotation.set(-2.6, 0, 0.38);
      this.runnerArmR.rotation.set(-2.6, 0, -0.38);
      this.runnerLegL.rotation.set(0, 0, 0.22);
      this.runnerLegR.rotation.set(0, 0, -0.22);
    } else {
      var breath = Math.sin(t * 3.8) * 0.03;
      this.runnerBodyPivot.position.y = breath;
      this.runnerLegL.rotation.set(0.08, 0, 0.06);
      this.runnerLegR.rotation.set(-0.08, 0, -0.06);
      this.runnerArmL.rotation.set(-0.25, 0, 0.14);
      this.runnerArmR.rotation.set(0.15, 0, -0.14);
    }

    var aoScale = Math.max(0.45, 1.15 - r.y * 0.22);
    this.runnerContactAO.position.set(rw.x, 0.02, rw.z);
    this.runnerContactAO.scale.set(aoScale, 1, aoScale);

    this.sunLight.position.set(rw.x + 24, 34 - warmMix * 9, rw.z + 18);
    this.sunLight.target.position.set(rw.x, 0, rw.z);
    this.sunLight.target.updateMatrixWorld();

    var activeSegs = Math.min(15, 2 + sim.chainCount);
    this.ribbonNodes[0].set(
      rw.x - Math.sin(rw.heading) * 0.14,
      rw.y + 0.98 + crouchOffset,
      rw.z - Math.cos(rw.heading) * 0.14
    );
    for (var rn = 1; rn < this.ribbonNodes.length; rn++) {
      var prev = this.ribbonNodes[rn - 1];
      var cur = this.ribbonNodes[rn];
      cur.x += (prev.x - cur.x) * Math.min(1, dt * 18);
      cur.y += (prev.y + Math.sin(t * 9 + rn * 0.6) * 0.035 - cur.y) * Math.min(1, dt * 16);
      cur.z += (prev.z - cur.z) * Math.min(1, dt * 18);

      if (rn <= activeSegs) {
        this.dummy.position.copy(cur);
        this.dummy.lookAt(prev);
        var tap = 1.0 - (rn / 18) * 0.45;
        this.dummy.scale.set(tap, tap, 1.05);
      } else {
        this.dummy.scale.set(0, 0, 0);
      }
      this.dummy.updateMatrix();
      this.ribbonInst.setMatrixAt(rn - 1, this.dummy.matrix);
    }
    this.ribbonInst.instanceMatrix.needsUpdate = true;

    this._updateAll100Horses(sim, t);
    this._updateAccumulationVisuals(sim, dt, t);
    this._updateDynamicCamera(sim, rw, dt, t);

    this.renderer.render(this.scene, this.camera);
  };

  World3D.prototype._updateAll100Horses = function (sim, t) {
    var M = this.M.MechanismSimulator;
    var horses = sim.horses;
    var curIdx = sim.currentHorseIndex;
    var chainWave = Math.min(1.0, sim.chainCount / 8.0);
    var celebrateAll = (sim.runner.phase === 'CELEBRATE_100');

    for (var i = 0; i < horses.length; i++) {
      var h = horses[i];
      var wx, wy, wz, heading, bentMode, bounceY, duck, compress, tumble;

      if (h.state === 'PARADE_CHEER') {
        var trk = M.trackToWorld(h.s, h.l, 0);
        var slot = M.getParadeWorldSlot(h.paradeSlot);
        var p = h.paradeProgress;
        var ease = p * p * (3 - 2 * p);

        wx = trk.x + (slot.x - trk.x) * ease;
        wz = trk.z + (slot.z - trk.z) * ease;
        var cheerAmp = celebrateAll ? 0.42 : (0.10 + chainWave * 0.22);
        var cheerFreq = celebrateAll ? 6.2 : (4.2 + chainWave * 2.5);
        bounceY = (p < 1.0)
          ? Math.abs(Math.sin(p * Math.PI * 4)) * 0.22
          : Math.max(0, Math.sin(t * cheerFreq + h.cheerPhase)) * cheerAmp;
        wy = bounceY;
        heading = celebrateAll ? (slot.facingAngle + Math.sin(t * 2 + i) * 0.3) : slot.facingAngle;
        bentMode = false;
        duck = 0;
        compress = 0;
        tumble = false;

        this.dummy.scale.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.gymMatInst.setMatrixAt(i, this.dummy.matrix);
        this.matAOInst.setMatrixAt(i, this.dummy.matrix);
      } else if (i < curIdx + 22) {
        var hw = M.trackToWorld(h.s + h.leanOffsetS, h.l, 0);
        wx = hw.x;
        wy = 0;
        wz = hw.z;
        heading = hw.heading;
        bentMode = (h.state !== 'TUMBLE_LAUGH');
        duck = h.duckAmount;
        compress = h.backCompression;
        tumble = (h.state === 'TUMBLE_LAUGH');

        var mw = M.trackToWorld(h.s + h.mat.offsetS, h.l, 0);
        var mComp = h.mat.compression;
        this.dummy.position.set(mw.x, 0.01, mw.z);
        this.dummy.rotation.set(0, mw.heading, 0);
        this.dummy.scale.set(1.0 + mComp * 0.14, Math.max(0.38, 1.0 - mComp * 0.55), 1.0 + mComp * 0.14);
        this.dummy.updateMatrix();
        this.gymMatInst.setMatrixAt(i, this.dummy.matrix);

        this.dummy.position.set(mw.x, 0.008, mw.z);
        this.dummy.scale.set(1.05, 1, 1.05);
        this.dummy.updateMatrix();
        this.matAOInst.setMatrixAt(i, this.dummy.matrix);
      } else {
        var waitAngle = ((i - 22) / 78) * Math.PI * 2 + 0.35;
        var waitRad = this.M.TRACK_RADIUS + 4.35 + (i % 2) * 0.85;
        wx = Math.cos(waitAngle) * waitRad;
        wz = Math.sin(waitAngle) * waitRad;
        wy = Math.max(0, Math.sin(t * 2.6 + h.cheerPhase)) * 0.06;
        heading = -waitAngle - Math.PI * 0.5;
        bentMode = false;
        duck = 0;
        compress = 0;
        tumble = false;

        this.dummy.scale.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.gymMatInst.setMatrixAt(i, this.dummy.matrix);
        this.matAOInst.setMatrixAt(i, this.dummy.matrix);
      }

      var sc = h.bodyScale * (h.baseBackHeight / 0.94);
      var sinH = Math.sin(heading);
      var cosH = Math.cos(heading);

      this.dummy.position.set(wx, 0.016, wz);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(1.15 * sc, 1, 1.15 * sc);
      this.dummy.updateMatrix();
      this.hAOInst.setMatrixAt(i, this.dummy.matrix);

      if (tumble) {
        var rock = Math.sin(t * 7.0) * 0.22;
        this.dummy.position.set(wx, 0.32 * sc, wz);
        this.dummy.rotation.set(-0.65 + rock, heading + 0.4, 0.25);
        this.dummy.scale.set(sc, sc, sc);
        this.dummy.updateMatrix();
        this.hTorsoInst.setMatrixAt(i, this.dummy.matrix);

        this.dummy.position.set(wx, 0.16 * sc, wz);
        this.dummy.updateMatrix();
        this.hHipsInst.setMatrixAt(i, this.dummy.matrix);

        this.dummy.position.set(wx + sinH * 0.12, 0.66 * sc, wz + cosH * 0.12);
        this.dummy.rotation.set(rock, heading, 0);
        this.dummy.updateMatrix();
        this.hHeadInst.setMatrixAt(i, this.dummy.matrix);
        this.hCapInst.setMatrixAt(i, this.dummy.matrix);

        for (var lb = 0; lb < 4; lb++) {
          var side = (lb & 1) ? 0.22 : -0.22;
          this.dummy.position.set(wx + cosH * side, 0.36 * sc, wz - sinH * side);
          this.dummy.rotation.set(-0.9 + Math.sin(t * 10 + lb) * 0.4, heading, side);
          this.dummy.scale.set(sc, sc, sc);
          this.dummy.updateMatrix();
          this.hLimbInst.setMatrixAt(i * 4 + lb, this.dummy.matrix);
        }
      } else if (bentMode) {
        var hipY = Math.max(0.42, (0.72 - duck * 0.42 - compress * 0.20) * sc);
        var backY = Math.max(0.46, (0.80 - duck * 0.48 - compress * 0.24) * sc);
        var fwdX = sinH * 0.22 * sc;
        var fwdZ = cosH * 0.22 * sc;

        this.dummy.position.set(wx - fwdX * 0.7, hipY, wz - fwdZ * 0.7);
        this.dummy.rotation.set(0.35, heading, 0);
        this.dummy.scale.set(sc * 1.06, sc, sc * 1.06);
        this.dummy.updateMatrix();
        this.hHipsInst.setMatrixAt(i, this.dummy.matrix);

        this.dummy.position.set(wx + fwdX * 0.2, backY, wz + fwdZ * 0.2);
        this.dummy.rotation.set(Math.PI * 0.46 + duck * 0.22, heading, 0);
        this.dummy.scale.set(sc * 1.12, sc * 1.08, sc * 1.05);
        this.dummy.updateMatrix();
        this.hTorsoInst.setMatrixAt(i, this.dummy.matrix);

        var headY = Math.max(0.32, backY - (0.12 + duck * 0.22) * sc);
        this.dummy.position.set(wx + fwdX * 1.55, headY, wz + fwdZ * 1.55);
        this.dummy.rotation.set(0.65 + duck * 0.4, heading, 0);
        this.dummy.scale.set(sc * 0.95, sc * 0.95, sc * 0.95);
        this.dummy.updateMatrix();
        this.hHeadInst.setMatrixAt(i, this.dummy.matrix);
        this.hCapInst.setMatrixAt(i, this.dummy.matrix);

        for (var lIdx = 0; lIdx < 4; lIdx++) {
          var lr = (lIdx & 1) ? 0.16 * sc : -0.16 * sc;
          var isArm = lIdx >= 2;
          var offF = isArm ? 0.22 * sc : -0.16 * sc;
          var px = wx + sinH * offF + cosH * lr;
          var pz = wz + cosH * offF - sinH * lr;
          this.dummy.position.set(px, hipY * 0.52, pz);
          this.dummy.rotation.set(isArm ? -0.18 : 0.16, heading, (lIdx & 1) ? -0.14 : 0.14);
          this.dummy.scale.set(sc, sc * (hipY / 0.68), sc);
          this.dummy.updateMatrix();
          this.hLimbInst.setMatrixAt(i * 4 + lIdx, this.dummy.matrix);
        }
      } else {
        this.dummy.position.set(wx, wy + 0.50 * sc, wz);
        this.dummy.rotation.set(0, heading, 0);
        this.dummy.scale.set(sc, sc, sc);
        this.dummy.updateMatrix();
        this.hHipsInst.setMatrixAt(i, this.dummy.matrix);

        this.dummy.position.set(wx, wy + 0.78 * sc, wz);
        this.dummy.updateMatrix();
        this.hTorsoInst.setMatrixAt(i, this.dummy.matrix);

        this.dummy.position.set(wx, wy + 1.16 * sc, wz);
        this.dummy.updateMatrix();
        this.hHeadInst.setMatrixAt(i, this.dummy.matrix);
        this.hCapInst.setMatrixAt(i, this.dummy.matrix);

        var wave = Math.sin(t * 6.5 + h.cheerPhase) * 0.32;
        for (var u = 0; u < 4; u++) {
          var sideU = (u & 1) ? 0.26 * sc : -0.26 * sc;
          var armU = u >= 2;
          var ux = wx + cosH * sideU;
          var uz = wz - sinH * sideU;
          if (armU) {
            this.dummy.position.set(ux, wy + 1.12 * sc, uz);
            this.dummy.rotation.set(0, heading, ((u & 1) ? -2.55 : 2.55) + wave);
          } else {
            this.dummy.position.set(wx + cosH * sideU * 0.42, wy + 0.25 * sc, wz - sinH * sideU * 0.42);
            this.dummy.rotation.set(0, heading, 0);
          }
          this.dummy.scale.set(sc, sc, sc);
          this.dummy.updateMatrix();
          this.hLimbInst.setMatrixAt(i * 4 + u, this.dummy.matrix);
        }
      }
    }

    this.hTorsoInst.instanceMatrix.needsUpdate = true;
    this.hHipsInst.instanceMatrix.needsUpdate = true;
    this.hHeadInst.instanceMatrix.needsUpdate = true;
    this.hCapInst.instanceMatrix.needsUpdate = true;
    this.hLimbInst.instanceMatrix.needsUpdate = true;
    this.hAOInst.instanceMatrix.needsUpdate = true;
    this.gymMatInst.instanceMatrix.needsUpdate = true;
    this.matAOInst.instanceMatrix.needsUpdate = true;
  };

  World3D.prototype._updateAccumulationVisuals = function (sim, dt, t) {
    var R = this.M.TRACK_RADIUS;
    var M = this.M.MechanismSimulator;

    var activePins = Math.min(this.pinwheelCount, sim.chainCount * 3 + Math.floor(sim.clearedParade.length * 0.4));
    for (var i = 0; i < this.pinwheelCount; i++) {
      var a = (i / this.pinwheelCount) * Math.PI * 2;
      var pr = R - 3.25;
      var energized = i < activePins;
      var speed = energized ? (3.5 + sim.chainCount * 1.35) : 0.45;
      this.pinwheelAngles[i] += dt * speed;

      this.dummy.position.set(Math.cos(a) * pr, 1.15, Math.sin(a) * pr);
      this.dummy.rotation.set(0, -a + Math.PI * 0.5, this.pinwheelAngles[i]);
      var sc = energized ? 1.18 : 0.78;
      this.dummy.scale.set(sc, sc, sc);
      this.dummy.updateMatrix();
      this.pinRotorInst.setMatrixAt(i, this.dummy.matrix);
    }
    this.pinRotorInst.instanceMatrix.needsUpdate = true;

    var marks = sim.footstepMarks;
    for (var f = 0; f < this.maxFootsteps; f++) {
      if (f < marks.length) {
        var mk = marks[f];
        var mw = M.trackToWorld(mk.s, mk.l, 0.012);
        var sPower = 0.75 + mk.power * 0.65;
        this.dummy.position.set(mw.x, 0.012, mw.z);
        this.dummy.rotation.set(0, mw.heading, 0);
        this.dummy.scale.set(sPower, 1, sPower);
        this.dummy.updateMatrix();
        this.footstepInst.setMatrixAt(f, this.dummy.matrix);
        this.tempColor.setHex(RUG_PALETTE[mk.hueIndex % RUG_PALETTE.length]);
        this.footstepInst.setColorAt(f, this.tempColor);
      } else {
        this.dummy.scale.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.footstepInst.setMatrixAt(f, this.dummy.matrix);
      }
    }
    this.footstepInst.instanceMatrix.needsUpdate = true;
    if (this.footstepInst.instanceColor) this.footstepInst.instanceColor.needsUpdate = true;

    for (var p = 0; p < this.maxPetals; p++) {
      var pt = this.petalParticles[p];
      if (pt.active) {
        pt.life += dt;
        if (pt.life >= pt.maxLife) {
          pt.active = false;
          this.dummy.scale.set(0, 0, 0);
        } else {
          pt.x += pt.vx * dt;
          pt.y += pt.vy * dt;
          pt.z += pt.vz * dt;
          pt.vy -= 5.8 * dt;
          var fade = 1.0 - pt.life / pt.maxLife;
          this.dummy.position.set(pt.x, Math.max(0.03, pt.y), pt.z);
          this.dummy.rotation.set(t * 4 + p, t * 3, pt.rot);
          this.dummy.scale.set(fade, fade, fade);
        }
        this.dummy.updateMatrix();
        this.petalInst.setMatrixAt(p, this.dummy.matrix);
      }
    }
    this.petalInst.instanceMatrix.needsUpdate = true;
  };

  World3D.prototype._updateDynamicCamera = function (sim, rw, dt, t) {
    var M = this.M.MechanismSimulator;
    var r = sim.runner;

    this.userYawOffset *= Math.exp(-dt * 0.85);
    this.userPitchOffset *= Math.exp(-dt * 0.85);

    if (r.phase === 'CELEBRATE_100') {
      var orbAng = t * 0.42;
      var targetPos = this.tempVec.set(
        Math.cos(orbAng) * 44,
        10.5 + Math.sin(t * 0.7) * 1.8,
        Math.sin(orbAng) * 44
      );
      this.camPos.lerp(targetPos, Math.min(1, dt * 2.2));
      this.camLook.lerp(new this.THREE.Vector3(0, 1.2, 0), Math.min(1, dt * 2.4));
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
      return;
    }

    var targetFov = 47 + Math.min(8.5, r.vs * 0.95) + r.y * 1.6;
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 6);
    this.camera.updateProjectionMatrix();

    var backDist = 5.6 + r.vs * 0.20 + r.y * 0.42;
    var camTrack = M.trackToWorld(r.s - backDist, r.l + 3.45, 0);
    var yaw = this.userYawOffset;
    var cosY = Math.cos(yaw);
    var sinY = Math.sin(yaw);

    var dx = camTrack.x - rw.x;
    var dz = camTrack.z - rw.z;
    var rotX = rw.x + dx * cosY - dz * sinY;
    var rotZ = rw.z + dx * sinY + dz * cosY;
    var camY = 2.65 + r.y * 0.60 + this.userPitchOffset * 4.2 + (sim.stageId - 1) * 0.20;

    this.camPos.x += (rotX - this.camPos.x) * Math.min(1, dt * 7.5);
    this.camPos.y += (camY - this.camPos.y) * Math.min(1, dt * 7.5);
    this.camPos.z += (rotZ - this.camPos.z) * Math.min(1, dt * 7.5);

    var lookAhead = M.trackToWorld(r.s + 4.8 + r.vs * 0.26, r.l - 1.45, 0);
    var lookY = 1.02 + r.y * 0.42;
    this.camLook.x += (lookAhead.x - this.camLook.x) * Math.min(1, dt * 9.0);
    this.camLook.y += (lookY - this.camLook.y) * Math.min(1, dt * 9.0);
    this.camLook.z += (lookAhead.z - this.camLook.z) * Math.min(1, dt * 9.0);

    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
  };

  World3D.prototype.resize = function () {
    var w = Math.max(320, this.container.clientWidth || window.innerWidth);
    var h = Math.max(240, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  return {
    World3D: World3D
  };
});
