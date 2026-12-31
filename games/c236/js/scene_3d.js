/**
 * js/scene_3d.js
 * Three.js (r128) 真の3D庭園木工工房ワールド・4ゾーン仕分け台・3種異形手編み籠・木製ホッパー待機玉列・
 * 48節スプラインしなり棒＆縫製作業手袋・斜光＆木漏れ日ライティング・3層（前景・中景・背景）空間構成
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KorokoroScene3D = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function clamp(v, min, max) {
    return v < min ? min : (v > max ? max : v);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(t) {
    var c = t < 0 ? 0 : (t > 1 ? 1 : t);
    return c * c * (3 - 2 * c);
  }

  // 決定論的シード乱数（切石個体差・木立・草花配置用）
  function seededRand(idx, salt) {
    var h = Math.imul((idx | 0) + 374761393, 668265263) ^ Math.imul((salt | 0) + 1274126177, 2246822519);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  // 角丸長方形のShape生成（面取りExtrudeGeometry用）
  function createRoundedRectShape(THREE, width, height, radius) {
    var s = new THREE.Shape();
    var x = -width / 2;
    var y = -height / 2;
    var r = Math.min(radius, width * 0.46, height * 0.46);
    s.moveTo(x + r, y);
    s.lineTo(x + width - r, y);
    s.quadraticCurveTo(x + width, y, x + width, y + r);
    s.lineTo(x + width, y + height - r);
    s.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    s.lineTo(x + r, y + height);
    s.quadraticCurveTo(x, y + height, x, y + height - r);
    s.lineTo(x, y + r);
    s.quadraticCurveTo(x, y, x + r, y);
    return s;
  }

  // 角丸台形のShape生成（玉の通り道フェルトインレイ＆外周木枠モールディング用）
  function createRoundedTrapezoidShape(THREE, topHalfW, botHalfW, zTop, zBot, cornerR) {
    // Shape平面(x, y) を rotateX(Math.PI/2) したとき world (x, z) = (shapeX, shapeY) となる向きで定義
    var s = new THREE.Shape();
    var r = cornerR;
    var p0 = { x: -topHalfW, y: zTop };
    var p1 = { x: topHalfW, y: zTop };
    var p2 = { x: botHalfW, y: zBot };
    var p3 = { x: -botHalfW, y: zBot };
    var pts = [p0, p1, p2, p3];

    for (var i = 0; i < 4; i++) {
      var prev = pts[(i + 3) % 4];
      var curr = pts[i];
      var next = pts[(i + 1) % 4];
      var v1x = prev.x - curr.x;
      var v1y = prev.y - curr.y;
      var l1 = Math.hypot(v1x, v1y) || 1;
      var v2x = next.x - curr.x;
      var v2y = next.y - curr.y;
      var l2 = Math.hypot(v2x, v2y) || 1;
      var aX = curr.x + (v1x / l1) * r;
      var aY = curr.y + (v1y / l1) * r;
      var bX = curr.x + (v2x / l2) * r;
      var bY = curr.y + (v2y / l2) * r;
      if (i === 0) {
        s.moveTo(aX, aY);
      } else {
        s.lineTo(aX, aY);
      }
      s.quadraticCurveTo(curr.x, curr.y, bX, bY);
    }
    s.closePath();
    return s;
  }

  // ExtrudeGeometry等のワールド寸法に応じた歪みのないBox投影UVの再計算（上面・側面で木目や石目が伸びない）
  function assignBoxProjectedUVs(geometry, longAxis, scaleU, scaleV) {
    geometry.computeVertexNormals();
    var pos = geometry.attributes.position;
    var norm = geometry.attributes.normal;
    var uvs = new Float32Array(pos.count * 2);
    var sU = scaleU || 1.0;
    var sV = scaleV || 1.0;

    for (var i = 0; i < pos.count; i++) {
      var px = pos.getX(i);
      var py = pos.getY(i);
      var pz = pos.getZ(i);
      var nx = Math.abs(norm.getX(i));
      var ny = Math.abs(norm.getY(i));
      var nz = Math.abs(norm.getZ(i));

      var u, v;
      if (longAxis === 'z') {
        // Z長手部材（左右の框レール・橋桁等）：常に u を Z 方向に揃えて柾目を通す
        u = pz * sU;
        v = (ny >= nx ? px : py) * sV;
      } else if (longAxis === 'y') {
        // Y長手部材（縦柱・ホッパー桟等）：u を Y 方向に揃える
        u = py * sU;
        v = (nx >= nz ? pz : px) * sV;
      } else {
        // X長手部材または汎用石ブロック
        if (ny >= nx && ny >= nz) {
          u = px * sU;
          v = pz * sV;
        } else if (nz >= nx) {
          u = px * sU;
          v = py * sV;
        } else {
          u = pz * sU;
          v = py * sV;
        }
      }
      uvs[i * 2] = u;
      uvs[i * 2 + 1] = v;
    }
    geometry.setAttribute('uv', new window.THREE.BufferAttribute(uvs, 2));
  }

  // 複数のBufferGeometryを1つに結合する軽量ヘルパー（Three.js r128 BufferGeometryUtils非依存）
  function mergeBufferGeometries(THREE, geometries) {
    var totalVerts = 0;
    var totalIndices = 0;
    var hasColor = false;
    var nonIndexedList = [];

    for (var i = 0; i < geometries.length; i++) {
      var g = geometries[i];
      if (!g.attributes.normal) g.computeVertexNormals();
      if (g.attributes.color) hasColor = true;
      totalVerts += g.attributes.position.count;
      if (g.index) {
        totalIndices += g.index.count;
      } else {
        totalIndices += g.attributes.position.count;
      }
      nonIndexedList.push(g);
    }

    var posArr = new Float32Array(totalVerts * 3);
    var normArr = new Float32Array(totalVerts * 3);
    var uvArr = new Float32Array(totalVerts * 2);
    var colArr = hasColor ? new Float32Array(totalVerts * 3) : null;
    var idxArr = totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

    var vOffset = 0;
    var iOffset = 0;

    for (var j = 0; j < nonIndexedList.length; j++) {
      var geo = nonIndexedList[j];
      var p = geo.attributes.position;
      var n = geo.attributes.normal;
      var uv = geo.attributes.uv;
      var c = geo.attributes.color;
      var count = p.count;

      posArr.set(p.array, vOffset * 3);
      normArr.set(n.array, vOffset * 3);
      if (uv) {
        uvArr.set(uv.array, vOffset * 2);
      }
      if (hasColor) {
        if (c) {
          colArr.set(c.array, vOffset * 3);
        } else {
          for (var k = 0; k < count * 3; k++) colArr[vOffset * 3 + k] = 1.0;
        }
      }

      if (geo.index) {
        var gIdx = geo.index.array;
        for (var ii = 0; ii < gIdx.length; ii++) {
          idxArr[iOffset + ii] = gIdx[ii] + vOffset;
        }
        iOffset += gIdx.length;
      } else {
        for (var vi = 0; vi < count; vi++) {
          idxArr[iOffset + vi] = vOffset + vi;
        }
        iOffset += count;
      }
      vOffset += count;
    }

    var merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
    merged.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    if (hasColor) {
      merged.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    }
    merged.setIndex(new THREE.BufferAttribute(idxArr, 1));
    return merged;
  }

  function setGeometryUniformVertexColor(THREE, geo, r, g, b) {
    var count = geo.attributes.position.count;
    var arr = new Float32Array(count * 3);
    for (var i = 0; i < count; i++) {
      arr[i * 3] = r;
      arr[i * 3 + 1] = g;
      arr[i * 3 + 2] = b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  }

  // r128互換のテーパー付き滑らか指節回転体（関節屈曲の立体作業手袋用）
  function createTaperedPhalanxGeometry(THREE, rBase, rTip, len, radialSegs) {
    var pts = [];
    var capSteps = 6;
    for (var i = 0; i <= capSteps; i++) {
      var a = -Math.PI * 0.5 + (i / capSteps) * (Math.PI * 0.5);
      pts.push(new THREE.Vector2(Math.max(0.0005, Math.cos(a) * rBase), Math.sin(a) * rBase * 0.75));
    }
    pts.push(new THREE.Vector2(lerp(rBase, rTip, 0.5), len * 0.5));
    for (var j = 0; j <= capSteps; j++) {
      var b = (j / capSteps) * (Math.PI * 0.5);
      pts.push(new THREE.Vector2(Math.max(0.0005, Math.cos(b) * rTip), len + Math.sin(b) * rTip * 0.85));
    }
    return new THREE.LatheGeometry(pts, radialSegs || 18);
  }

  // 3種異形の手編みかご本体用パラメトリック厚み付きメッシュ生成（円周48分割×高さ22分割＋口縁折返し＋内壁）
  function createParametricWovenBasketGeometry(THREE, evalFn) {
    var segTheta = 48;
    var segH = 22;
    // プロファイルステップ: 外底(0..3) + 外壁(0..segH) + 口縁丸み(3) + 内壁(segH..0) + 内底(2)
    var profileCount = 2 + (segH + 1) + 2 + (segH + 1) + 2;
    var vertCount = profileCount * (segTheta + 1);
    var positions = new Float32Array(vertCount * 3);
    var uvs = new Float32Array(vertCount * 2);
    var indices = [];

    for (var j = 0; j <= segTheta; j++) {
      var u = j / segTheta;
      var theta = u * Math.PI * 2.0;
      var cosT = Math.cos(theta);
      var sinT = Math.sin(theta);

      var baseSpec = evalFn(theta, 0.0);
      var topSpec = evalFn(theta, 1.0);
      var ringPts = [];

      // 外底中心〜外底角
      ringPts.push({ r: 0.002, y: 0.025, v: 0.0 });
      ringPts.push({ r: baseSpec.r * 0.88, y: 0.025, v: 0.02 });

      // 外壁下から口縁まで (segH + 1)
      for (var ih = 0; ih <= segH; ih++) {
        var h = ih / segH;
        var sp = evalFn(theta, h);
        ringPts.push({ r: sp.r, y: sp.y, v: 0.04 + h * 0.92 });
      }

      // 口縁の丸み折返し
      var wallT = topSpec.thickness || 0.068;
      ringPts.push({ r: topSpec.r - wallT * 0.32, y: topSpec.y + 0.018, v: 0.98 });
      ringPts.push({ r: topSpec.r - wallT * 0.82, y: topSpec.y + 0.008, v: 0.99 });

      // 内壁上から内底まで (segH + 1)
      for (var ih2 = segH; ih2 >= 0; ih2--) {
        var h2 = ih2 / segH;
        var sp2 = evalFn(theta, h2);
        var th2 = sp2.thickness || 0.068;
        ringPts.push({
          r: Math.max(0.05, sp2.r - th2),
          y: Math.max(0.085, sp2.y),
          v: 0.04 + h2 * 0.92
        });
      }

      // 内底
      ringPts.push({ r: Math.max(0.04, (baseSpec.r - wallT) * 0.65), y: 0.085, v: 0.02 });
      ringPts.push({ r: 0.002, y: 0.082, v: 0.0 });

      for (var pi = 0; pi < profileCount; pi++) {
        var pt = ringPts[pi];
        var vIdx = pi * (segTheta + 1) + j;
        positions[vIdx * 3] = cosT * pt.r;
        positions[vIdx * 3 + 1] = pt.y;
        positions[vIdx * 3 + 2] = sinT * pt.r;
        uvs[vIdx * 2] = u;
        uvs[vIdx * 2 + 1] = pt.v;
      }
    }

    for (var r = 0; r < profileCount - 1; r++) {
      for (var c = 0; c < segTheta; c++) {
        var a = r * (segTheta + 1) + c;
        var b = (r + 1) * (segTheta + 1) + c;
        var d = r * (segTheta + 1) + (c + 1);
        var e = (r + 1) * (segTheta + 1) + (c + 1);
        // Three.js LatheGeometryと同じCCW外向きワインディング (a, d, b), (d, e, b)
        indices.push(a, d, b, d, e, b);
      }
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  function KorokoroApp(containerEl, soundButtonEl) {
    this.container = containerEl;
    this.soundButton = soundButtonEl;
    this.sound = new window.SoundSynth();
    this.sim = new window.TabletopSim({ seed: 20261231 });

    this.width = Math.max(320, containerEl.clientWidth || window.innerWidth);
    this.height = Math.max(240, containerEl.clientHeight || window.innerHeight);

    this.materials = {};
    this.aoMatCache = {};
    this.basketVisuals = {};
    this.activeBallMeshes = {};
    this.bowlBeadMeshes = [];
    this.crystalBeadMeshes = [];
    this.harvestBallMeshes = [];
    this.pulseParticles = [];
    this.travelingBeadArcs = [];

    // 待機レール＆木製スリットホッパーの玉管理
    this.queueBallMeshes = [];
    this.hopperBallMeshes = [];
    this.queueSlideOffset = 0.0;
    this.supplyRailCurve = null;

    // 透視投影カメラの動的基準パラメータ（テーブル全貌＋上部28%の3層庭園空間を両立）
    this.userOrbitAzimuth = 0.0;
    this.userOrbitElevation = 7.05;
    this.baseOrbitRadius = 8.85;
    this.camPosCurrent = { x: 0.0, y: 7.05, z: 8.85 };
    this.camLookCurrent = { x: 0.0, y: 0.14, z: -0.62 };
    this.camFovCurrent = 44.5;

    // ポインタ入力状態（タップ＆ドラッグ完全維持）
    this.pointerState = {
      active: false,
      pointerId: null,
      mode: 'NONE', // 'ROD_DRAG' | 'CAMERA_ORBIT'
      downTime: 0,
      startClientX: 0,
      startClientY: 0,
      lastClientX: 0,
      lastClientY: 0,
      totalMovePx: 0,
      grabWorldX: 0,
      grabWorldZ: 2.22,
      candidateBallId: null,
      hasInteractedOnce: false
    };

    this.elapsedTime = 0.0;
    this.textureBuildTimeMs = 0.0;
    this.rafId = null;

    this.initRendererAndScene();
    this.initMaterials();
    this.buildSkyAndEnvironment();
    this.buildDappledSunlightGobo();
    this.buildForegroundWorkshopProps();
    this.buildTableAndWalls();
    this.buildHopperAndSupplyRails();
    this.buildResonanceBowlAndRails();
    this.buildFlexibleRodAndHands();
    this.buildAimDewPearls();
    this.syncStageBaskets();
    this.syncSupplyQueueVisuals(0);
    this.bindEvents();
    this.exposeVerificationHarness();

    this.lastFrameTime = performance.now();
    this.animate = this.animate.bind(this);
    this.rafId = requestAnimationFrame(this.animate);
  }

  KorokoroApp.prototype.initRendererAndScene = function () {
    var THREE = window.THREE;
    this.scene = new THREE.Scene();
    // 遠景丘陵と空ドームを滑らかに繋ぐ大気フォグ
    this.scene.fog = new THREE.FogExp2(0x8fb0c4, 0.0135);

    this.camera = new THREE.PerspectiveCamera(this.camFovCurrent, this.width / this.height, 0.15, 170);
    this.camera.position.set(this.camPosCurrent.x, this.camPosCurrent.y, this.camPosCurrent.z);
    this.camera.lookAt(this.camLookCurrent.x, this.camLookCurrent.y, this.camLookCurrent.z);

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
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.98;

    this.container.appendChild(this.renderer.domElement);

    // 1. 引き締めた環境光（影の中をしっかり暗く沈ませる）
    var hemiLight = new THREE.HemisphereLight(0xcbe2ff, 0x1b2416, 0.35);
    hemiLight.position.set(0, 24, 0);
    this.scene.add(hemiLight);

    // 2. 左斜め手前上空・仰角約35°からの斜光主光源（長い立体落ち影で台上の明暗差を作る）
    var sunLight = new THREE.DirectionalLight(0xffe4b5, 2.05);
    sunLight.position.set(-11.5, 8.6, 4.4);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 2.0;
    sunLight.shadow.camera.far = 34.0;
    var d = 8.2;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0004;
    if ('normalBias' in sunLight.shadow) {
      sunLight.shadow.normalBias = 0.018;
    }
    this.sunLight = sunLight;
    this.scene.add(sunLight);

    // 3. 逆光リムライト（かごの編み縁と樹木の輪郭に涼やかな空気感を与える）
    var rimFillLight = new THREE.DirectionalLight(0x7eb6f5, 0.30);
    rimFillLight.position.set(9.5, 5.2, -9.5);
    this.scene.add(rimFillLight);

    var tEnv0 = performance.now();
    this.envMap = window.ProceduralTextures.createStudioGardenEnvMap(THREE, this.renderer);
    if (this.envMap) {
      this.scene.environment = this.envMap;
    }
    this.textureBuildTimeMs += (performance.now() - tEnv0);

    this.raycaster = new THREE.Raycaster();
    this.tablePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.30);
  };

  /**
   * 全素材ごとに光の返り方（clearcoat / roughness / metalness / bumpScale）を差別化したマテリアル初期化
   */
  KorokoroApp.prototype.initMaterials = function () {
    var THREE = window.THREE;
    var PT = window.ProceduralTextures;
    var t0 = performance.now();

    var texField = PT.createPlankedWalnutFieldTextures(THREE);
    var texFrameWood = PT.createFrameStraightWoodTextures(THREE);
    var texFelt = PT.createWoolFeltRunwayTextures(THREE);
    var texLeather = PT.createSaddleLeatherPadTextures(THREE);
    var texRush = PT.createCoiledRushPadTextures(THREE);

    var texBasketRed = PT.createDistinctBasketTextures(THREE, 'red_twill');
    var texBasketBlue = PT.createDistinctBasketTextures(THREE, 'blue_coiled');
    var texBasketGreen = PT.createDistinctBasketTextures(THREE, 'green_hex');
    var texRattanNat = PT.createDistinctBasketTextures(THREE, 'natural_rattan');
    var texDarkLinen = PT.createDarkLinenLinerTextures(THREE);

    var texStone = PT.createCutSandstoneBlockTextures(THREE);
    var texRod = PT.createBambooRubberRodTextures(THREE);
    var texBrass = PT.createHammeredBrassTextures(THREE);
    var texGloveCanvas = PT.createGloveCanvasTextures(THREE);
    var texGloveSuede = PT.createGloveSuedeTextures(THREE);

    var texBallRed = PT.createUrushiLacquerTextures(THREE, [224, 38, 48]);
    var texBallBlue = PT.createUrushiLacquerTextures(THREE, [26, 114, 198]);
    var texBallGreen = PT.createUrushiLacquerTextures(THREE, [30, 162, 88]);
    var texAmberBead = PT.createAmberGemTextures(THREE);

    var texGround = PT.createMeadowGroundTextures(THREE);
    var texFoliage = PT.createFoliageClusterTextures(THREE);
    var texBark = PT.createTreeBarkTextures(THREE);
    var texRawWood = PT.createRawTurnedWoodTextures(THREE);
    var texTerracotta = PT.createTerracottaPotTextures(THREE);
    var texWater = PT.createGardenWaterTextures(THREE);
    var texAO = PT.createMultiplyContactAOTexture(THREE);

    this.textureBuildTimeMs += (performance.now() - t0);
    this.waterTexSet = texWater;
    this.aoTexture = texAO;

    // 1. 空ドーム＆庭園環境系
    this.materials.matSkyGradient = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      fog: false
    });

    this.materials.matMeadowGround = new THREE.MeshStandardMaterial({
      map: texGround.map,
      bumpMap: texGround.bumpMap,
      bumpScale: 0.065,
      roughnessMap: texGround.roughnessMap,
      roughness: 0.92,
      metalness: 0.01,
      vertexColors: true
    });

    this.materials.matGardenWater = new THREE.MeshPhysicalMaterial({
      map: texWater.map,
      bumpMap: texWater.bumpMap,
      bumpScale: 0.032,
      roughnessMap: texWater.roughnessMap,
      roughness: 0.06,
      metalness: 0.04,
      clearcoat: 0.90,
      clearcoatRoughness: 0.08,
      reflectivity: 0.92,
      envMap: this.envMap,
      envMapIntensity: 1.32,
      transparent: true,
      opacity: 0.78,
      depthWrite: false
    });

    this.materials.matTreeBark = new THREE.MeshStandardMaterial({
      map: texBark.map,
      bumpMap: texBark.bumpMap,
      bumpScale: 0.055,
      roughnessMap: texBark.roughnessMap,
      roughness: 0.92,
      metalness: 0.01
    });

    // 葉叢3階層マテリアル（日向の上層冠・中間層・日陰の下層懐）
    this.materials.matFoliageSun = new THREE.MeshStandardMaterial({
      map: texFoliage.map,
      bumpMap: texFoliage.bumpMap,
      bumpScale: 0.042,
      roughnessMap: texFoliage.roughnessMap,
      color: 0xa4dc78,
      roughness: 0.74,
      metalness: 0.01
    });

    this.materials.matFoliageMid = new THREE.MeshStandardMaterial({
      map: texFoliage.map,
      bumpMap: texFoliage.bumpMap,
      bumpScale: 0.042,
      roughnessMap: texFoliage.roughnessMap,
      color: 0x62a14c,
      roughness: 0.80,
      metalness: 0.01
    });

    this.materials.matFoliageShade = new THREE.MeshStandardMaterial({
      map: texFoliage.map,
      bumpMap: texFoliage.bumpMap,
      bumpScale: 0.042,
      roughnessMap: texFoliage.roughnessMap,
      color: 0x29522e,
      roughness: 0.88,
      metalness: 0.01
    });

    this.materials.matFlowerBlossom = new THREE.MeshStandardMaterial({
      map: texGloveCanvas.map,
      bumpMap: texGloveCanvas.bumpMap,
      bumpScale: 0.012,
      roughnessMap: texGloveCanvas.roughnessMap,
      color: 0xffefd2,
      roughness: 0.70,
      metalness: 0.0
    });

    // 2. 仕分け台4ゾーン＆家具・石壁系
    this.materials.matPlankedWalnutField = new THREE.MeshPhysicalMaterial({
      map: texField.map,
      bumpMap: texField.bumpMap,
      bumpScale: 0.018,
      roughnessMap: texField.roughnessMap,
      roughness: 0.38,
      metalness: 0.02,
      clearcoat: 0.22,
      clearcoatRoughness: 0.35,
      envMap: this.envMap,
      envMapIntensity: 0.52
    });

    this.materials.matFrameWood = new THREE.MeshPhysicalMaterial({
      map: texFrameWood.map,
      bumpMap: texFrameWood.bumpMap,
      bumpScale: 0.016,
      roughnessMap: texFrameWood.roughnessMap,
      roughness: 0.28,
      metalness: 0.03,
      clearcoat: 0.30,
      clearcoatRoughness: 0.28,
      envMap: this.envMap,
      envMapIntensity: 0.58
    });

    this.materials.matWoolFeltRunway = new THREE.MeshStandardMaterial({
      map: texFelt.map,
      bumpMap: texFelt.bumpMap,
      bumpScale: 0.032,
      roughnessMap: texFelt.roughnessMap,
      roughness: 0.90,
      metalness: 0.0
    });

    this.materials.matSaddleLeather = new THREE.MeshStandardMaterial({
      map: texLeather.map,
      bumpMap: texLeather.bumpMap,
      bumpScale: 0.020,
      roughnessMap: texLeather.roughnessMap,
      roughness: 0.52,
      metalness: 0.02,
      envMap: this.envMap,
      envMapIntensity: 0.32
    });

    this.materials.matCoiledRushPad = new THREE.MeshStandardMaterial({
      map: texRush.map,
      bumpMap: texRush.bumpMap,
      bumpScale: 0.042,
      roughnessMap: texRush.roughnessMap,
      roughness: 0.84,
      metalness: 0.0
    });

    this.materials.matSandstoneWall = new THREE.MeshStandardMaterial({
      map: texStone.map,
      bumpMap: texStone.bumpMap,
      bumpScale: 0.048,
      roughnessMap: texStone.roughnessMap,
      roughness: 0.86,
      metalness: 0.02,
      vertexColors: true
    });

    this.materials.matSandstonePlain = new THREE.MeshStandardMaterial({
      map: texStone.map,
      bumpMap: texStone.bumpMap,
      bumpScale: 0.044,
      roughnessMap: texStone.roughnessMap,
      roughness: 0.86,
      metalness: 0.02
    });

    this.materials.matMortarDark = new THREE.MeshStandardMaterial({
      map: texStone.map,
      bumpMap: texStone.bumpMap,
      bumpScale: 0.030,
      roughnessMap: texStone.roughnessMap,
      color: 0x2a231c,
      roughness: 0.95,
      metalness: 0.0
    });

    // 3. しなり棒・作業手袋・槌目真鍮系
    this.materials.matBambooRubberRod = new THREE.MeshPhysicalMaterial({
      map: texRod.map,
      bumpMap: texRod.bumpMap,
      bumpScale: 0.024,
      roughnessMap: texRod.roughnessMap,
      roughness: 0.32,
      metalness: 0.04,
      clearcoat: 0.36,
      clearcoatRoughness: 0.24,
      envMap: this.envMap,
      envMapIntensity: 0.72
    });

    this.materials.matGloveCanvas = new THREE.MeshStandardMaterial({
      map: texGloveCanvas.map,
      bumpMap: texGloveCanvas.bumpMap,
      bumpScale: 0.026,
      roughnessMap: texGloveCanvas.roughnessMap,
      roughness: 0.88,
      metalness: 0.01
    });

    this.materials.matGloveSuede = new THREE.MeshStandardMaterial({
      map: texGloveSuede.map,
      bumpMap: texGloveSuede.bumpMap,
      bumpScale: 0.022,
      roughnessMap: texGloveSuede.roughnessMap,
      roughness: 0.72,
      metalness: 0.01
    });

    this.materials.matHammeredBrass = new THREE.MeshStandardMaterial({
      map: texBrass.map,
      bumpMap: texBrass.bumpMap,
      bumpScale: 0.026,
      roughnessMap: texBrass.roughnessMap,
      roughness: 0.22,
      metalness: 0.90,
      envMap: this.envMap,
      envMapIntensity: 1.55
    });

    // 4. 3種異形手編みかご＆内部ライナー系
    this.materials.matRattanNatural = new THREE.MeshStandardMaterial({
      map: texRattanNat.map,
      bumpMap: texRattanNat.bumpMap,
      bumpScale: 0.040,
      roughnessMap: texRattanNat.roughnessMap,
      roughness: 0.74,
      metalness: 0.02
    });

    this.materials.matBasketRed = new THREE.MeshStandardMaterial({
      map: texBasketRed.map,
      bumpMap: texBasketRed.bumpMap,
      bumpScale: 0.052,
      roughnessMap: texBasketRed.roughnessMap,
      roughness: 0.56,
      metalness: 0.03,
      side: THREE.DoubleSide
    });

    this.materials.matBasketBlue = new THREE.MeshStandardMaterial({
      map: texBasketBlue.map,
      bumpMap: texBasketBlue.bumpMap,
      bumpScale: 0.054,
      roughnessMap: texBasketBlue.roughnessMap,
      roughness: 0.76,
      metalness: 0.02,
      side: THREE.DoubleSide
    });

    this.materials.matBasketGreen = new THREE.MeshStandardMaterial({
      map: texBasketGreen.map,
      bumpMap: texBasketGreen.bumpMap,
      bumpScale: 0.052,
      roughnessMap: texBasketGreen.roughnessMap,
      roughness: 0.52,
      metalness: 0.03,
      side: THREE.DoubleSide
    });

    this.materials.matGreenLinenLiner = new THREE.MeshStandardMaterial({
      map: texDarkLinen.map,
      bumpMap: texDarkLinen.bumpMap,
      bumpScale: 0.024,
      roughnessMap: texDarkLinen.roughnessMap,
      roughness: 0.94,
      metalness: 0.0,
      side: THREE.DoubleSide
    });

    this.materials.matBasketInnerShadow = new THREE.MeshStandardMaterial({
      map: texDarkLinen.map,
      bumpMap: texDarkLinen.bumpMap,
      bumpScale: 0.015,
      roughnessMap: texDarkLinen.roughnessMap,
      color: 0x382418,
      roughness: 0.97,
      metalness: 0.0,
      side: THREE.DoubleSide
    });

    // 5. 鏡面本漆ろくろ木球＆琥珀共鳴珠
    this.materials.matBallRed = new THREE.MeshPhysicalMaterial({
      map: texBallRed.map,
      bumpMap: texBallRed.bumpMap,
      bumpScale: 0.005,
      roughnessMap: texBallRed.roughnessMap,
      roughness: 0.09,
      metalness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.045,
      reflectivity: 0.95,
      envMap: this.envMap,
      envMapIntensity: 1.45
    });

    this.materials.matBallBlue = new THREE.MeshPhysicalMaterial({
      map: texBallBlue.map,
      bumpMap: texBallBlue.bumpMap,
      bumpScale: 0.005,
      roughnessMap: texBallBlue.roughnessMap,
      roughness: 0.09,
      metalness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.045,
      reflectivity: 0.95,
      envMap: this.envMap,
      envMapIntensity: 1.45
    });

    this.materials.matBallGreen = new THREE.MeshPhysicalMaterial({
      map: texBallGreen.map,
      bumpMap: texBallGreen.bumpMap,
      bumpScale: 0.005,
      roughnessMap: texBallGreen.roughnessMap,
      roughness: 0.09,
      metalness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.045,
      reflectivity: 0.95,
      envMap: this.envMap,
      envMapIntensity: 1.45
    });

    this.materials.matAmberBead = new THREE.MeshPhysicalMaterial({
      map: texAmberBead.map,
      bumpMap: texAmberBead.bumpMap,
      bumpScale: 0.005,
      roughnessMap: texAmberBead.roughnessMap,
      roughness: 0.05,
      metalness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      reflectivity: 1.0,
      envMap: this.envMap,
      envMapIntensity: 1.55,
      emissive: 0x4a2200,
      emissiveIntensity: 0.22
    });

    // 6. 前景工房小物（無塗装ろくろ白木・素焼き鉢）
    this.materials.matRawTurnedWood = new THREE.MeshStandardMaterial({
      map: texRawWood.map,
      bumpMap: texRawWood.bumpMap,
      bumpScale: 0.018,
      roughnessMap: texRawWood.roughnessMap,
      roughness: 0.68,
      metalness: 0.01
    });

    this.materials.matTerracotta = new THREE.MeshStandardMaterial({
      map: texTerracotta.map,
      bumpMap: texTerracotta.bumpMap,
      bumpScale: 0.026,
      roughnessMap: texTerracotta.roughnessMap,
      roughness: 0.85,
      metalness: 0.01
    });

    // 7. 真の乗算接地影（下の木目やフェルト繊維を塗り潰さずそのまま暗く沈ませる）
    this.materials.matContactAO = this.getContactAOMaterial(0.85);

    // 8. 非言語弾道光滴・共鳴波・誘導リップル
    this.materials.matAimDewPearl = new THREE.MeshPhysicalMaterial({
      map: texAmberBead.map,
      roughnessMap: texAmberBead.roughnessMap,
      roughness: 0.12,
      metalness: 0.05,
      clearcoat: 0.9,
      emissive: 0x8f5600,
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.80
    });

    this.ballGeo = new THREE.SphereGeometry(this.sim.ballRadius, 36, 28);
    this.queueBallGeo = new THREE.SphereGeometry(0.245, 30, 22);
    this.hopperBallGeo = new THREE.SphereGeometry(0.142, 24, 18);
    this.beadGeo = new THREE.SphereGeometry(0.155, 28, 22);
    this.aoPlaneGeo = new THREE.PlaneGeometry(1, 1);
    this.aoPlaneGeo.rotateX(-Math.PI / 2);

    this.basketGeoCache = {};
  };

  // 第4引数 intensity (0.0..1.0) を実際に反映する真の乗算ブレンドAOマテリアル取得
  KorokoroApp.prototype.getContactAOMaterial = function (intensity, uniqueInstance) {
    var THREE = window.THREE;
    var clamped = clamp(intensity === undefined ? 0.80 : intensity, 0.0, 1.0);
    var key = Math.round(clamped * 20);
    if (!uniqueInstance && this.aoMatCache[key]) {
      return this.aoMatCache[key];
    }
    var mat = new THREE.MeshBasicMaterial({
      map: this.aoTexture,
      transparent: true,
      opacity: clamped,
      premultipliedAlpha: true,
      depthWrite: false,
      toneMapped: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor
    });
    if (!uniqueInstance) {
      this.aoMatCache[key] = mat;
    }
    return mat;
  };

  KorokoroApp.prototype.createAOMesh = function (scaleX, scaleZ, yPos, intensity, dynamicOpacity) {
    var mat = this.getContactAOMaterial(intensity === undefined ? 0.78 : intensity, !!dynamicOpacity);
    var mesh = new window.THREE.Mesh(this.aoPlaneGeo, mat);
    mesh.scale.set(scaleX, 1, scaleZ);
    mesh.position.y = yPos;
    mesh.renderOrder = 1;
    return mesh;
  };

  KorokoroApp.prototype.getBallMaterial = function (colorId) {
    if (colorId === 'red') return this.materials.matBallRed;
    if (colorId === 'blue') return this.materials.matBallBlue;
    return this.materials.matBallGreen;
  };

  KorokoroApp.prototype.getBasketMaterial = function (colorId) {
    if (colorId === 'red') return this.materials.matBasketRed;
    if (colorId === 'blue') return this.materials.matBasketBlue;
    return this.materials.matBasketGreen;
  };

  /**
   * 台とテラスに有機的な木漏れ日（ゴボ影）を落とす左上空キャノピー（中央転走レーンは日向として開放）
   */
  KorokoroApp.prototype.buildDappledSunlightGobo = function () {
    var THREE = window.THREE;
    this.goboGroup = new THREE.Group();
    this.scene.add(this.goboGroup);

    // 葉叢シルエット用クラスタージオメトリ
    var goboGeo = new THREE.IcosahedronGeometry(0.62, 1);
    goboGeo.scale(1.35, 0.24, 1.05);

    // 主光源 (-11.5, 8.6, 4.4) からの平行光線を逆算し、左外枠・左石壁・左テラス・右奥縁のみに木漏れ日を落とす
    // （中央レーン |x| < 2.8 は完全に日向として開け、玉の視認性を100%確保）
    var shadowTargets = [
      { px: -5.4, pz: -3.6, gy: 5.4, s: 1.15 },
      { px: -4.6, pz: -2.5, gy: 5.6, s: 0.95 },
      { px: -5.6, pz: -1.1, gy: 5.2, s: 1.25 },
      { px: -4.3, pz: 0.4,  gy: 5.5, s: 0.88 },
      { px: -5.5, pz: 1.8,  gy: 5.3, s: 1.20 },
      { px: -4.5, pz: 3.1,  gy: 5.7, s: 1.05 },
      { px: -5.7, pz: 4.1,  gy: 5.1, s: 1.30 },
      { px: -6.8, pz: -2.2, gy: 5.4, s: 1.45 },
      { px: -7.1, pz: 0.6,  gy: 5.2, s: 1.50 },
      { px: -6.6, pz: 2.9,  gy: 5.0, s: 1.40 },
      { px: -3.5, pz: -4.3, gy: 5.8, s: 0.92 },
      { px: -2.4, pz: -4.6, gy: 5.9, s: 0.85 },
      { px: -6.2, pz: -4.8, gy: 5.5, s: 1.35 },
      { px: 4.9,  pz: -4.5, gy: 6.0, s: 1.10 }
    ];

    for (var i = 0; i < shadowTargets.length; i++) {
      var st = shadowTargets[i];
      var t = st.gy / 8.6;
      var gx = st.px - 11.5 * t;
      var gz = st.pz + 4.4 * t;
      var leaf = new THREE.Mesh(goboGeo, this.materials.matFoliageShade);
      leaf.position.set(gx, st.gy, gz);
      leaf.rotation.set(0.3 * Math.sin(i * 1.7), i * 1.1, 0.25 * Math.cos(i * 1.3));
      leaf.scale.setScalar(st.s);
      leaf.castShadow = true;
      leaf.receiveShadow = false;
      this.goboGroup.add(leaf);
    }
  };

  /**
   * 第2層（中景：石畳テラス64枚・木柵・低木草花22株・太鼓木橋）＆
   * 第3層（背景：川底が透ける小川・水中丸石45個・岸岩110個・葦シダ56株・多層樹木24本・二重遠景丘陵）
   */
  KorokoroApp.prototype.buildSkyAndEnvironment = function () {
    var THREE = window.THREE;
    var groundY = -2.45;
    this.groundY = groundY;

    function streamCenterZ(x) {
      return -11.5 + Math.sin(x * 0.16) * 1.6;
    }

    function evalTerrainY(gx, gz) {
      var r = Math.hypot(gx, gz);
      var scZ = streamCenterZ(gx);
      var dStream = Math.abs(gz - scZ);
      var trench = dStream < 2.55 ? -Math.cos((dStream / 2.55) * Math.PI * 0.5) * 0.88 : 0.0;

      // 遠景の二重丘陵（左稜線 z≈-27 と右奥稜線 z≈-36 が重なり合い、中央鞍部から空の地平グラデーションが覗く設計）
      var hill = 0.0;
      if (gz < -14.5) {
        var ridge1 = Math.exp(-Math.pow((gz + 27.5) / 4.8, 2)) * (1.75 + 0.95 * Math.sin(gx * 0.15 - 1.1));
        var ridge2 = Math.exp(-Math.pow((gz + 37.5) / 6.5, 2)) * (3.35 + 1.25 * Math.cos(gx * 0.12 + 0.8));
        var centralValley = 1.0 - 0.58 * Math.exp(-Math.pow((gx + 0.8) / 7.2, 2));
        hill = (ridge1 + ridge2) * centralValley;
      } else if (r > 9.2) {
        hill = smoothstep((r - 9.2) / 14.0) * (0.55 + 0.35 * Math.sin(gx * 0.15) * Math.cos(gz * 0.14));
      }
      return groundY + hill + trench;
    }
    this.evalTerrainY = evalTerrainY;

    // 1. グラデーション空ドーム
    var skyGeo = new THREE.SphereGeometry(108, 32, 24);
    var skyPos = skyGeo.attributes.position;
    var skyColors = [];
    for (var i = 0; i < skyPos.count; i++) {
      var ny = clamp(skyPos.getY(i) / 108, -1, 1);
      if (ny >= 0) {
        var t = Math.pow(ny, 0.54);
        skyColors.push(
          lerp(0.76, 0.11, t),
          lerp(0.84, 0.33, t),
          lerp(0.87, 0.66, t)
        );
      } else {
        skyColors.push(0.32, 0.44, 0.34);
      }
    }
    skyGeo.setAttribute('color', new THREE.Float32BufferAttribute(skyColors, 3));
    this.scene.add(new THREE.Mesh(skyGeo, this.materials.matSkyGradient));

    // 2. 起伏のある庭園地面（川床の湿潤暗色砂利 RGB [24,30,24] と遠景空気遠近を頂点カラーで精密塗り分け）
    var groundGeo = new THREE.PlaneGeometry(118, 96, 92, 84);
    groundGeo.rotateX(-Math.PI / 2);
    // 奥側 (-Z) を広くカバーするため z を -12m シフト (z ∈ [-60, +36])
    groundGeo.translate(0, 0, -12.0);
    var gPos = groundGeo.attributes.position;
    var gCols = new Float32Array(gPos.count * 3);

    for (var g = 0; g < gPos.count; g++) {
      var gx = gPos.getX(g);
      var gz = gPos.getZ(g);
      var gy = evalTerrainY(gx, gz);
      gPos.setY(g, gy);

      var dStr = Math.abs(gz - streamCenterZ(gx));
      var bedFactor = dStr < 2.45 ? (1.0 - smoothstep(dStr / 2.45)) : 0.0;
      var bankDamp = (dStr >= 2.1 && dStr < 3.5) ? (1.0 - Math.abs(dStr - 2.65) / 0.85) * 0.35 : 0.0;
      var farMist = gz < -21.0 ? smoothstep((-gz - 21.0) / 16.0) * 0.58 : 0.0;

      // 通常草地 (1,1,1) -> 川床は暗い湿潤石畳・砂利色 (RGB [24,30,24] 相当の乗算減光)
      var cr = lerp(1.0, 0.22, bedFactor) * (1.0 - bankDamp);
      var cg = lerp(1.0, 0.26, bedFactor) * (1.0 - bankDamp * 0.85);
      var cb = lerp(1.0, 0.23, bedFactor) * (1.0 - bankDamp * 0.75);

      // 遠景丘陵はわずかに青緑の空気感を帯びる
      cr = lerp(cr, 0.72, farMist);
      cg = lerp(cg, 0.86, farMist);
      cb = lerp(cb, 0.90, farMist);

      gCols[g * 3] = cr;
      gCols[g * 3 + 1] = cg;
      gCols[g * 3 + 2] = cb;
    }
    groundGeo.setAttribute('color', new THREE.BufferAttribute(gCols, 3));
    groundGeo.computeVertexNormals();
    var groundMesh = new THREE.Mesh(groundGeo, this.materials.matMeadowGround);
    groundMesh.receiveShadow = true;
    this.scene.add(groundMesh);

    // 3. 川底が透ける清流水面（z = -11.5 + sin(x*0.16)*1.6, 幅 4.8m）
    var waterGeo = new THREE.PlaneGeometry(86, 4.8, 64, 8);
    waterGeo.rotateX(-Math.PI / 2);
    var wPos = waterGeo.attributes.position;
    for (var w = 0; w < wPos.count; w++) {
      var wx = wPos.getX(w);
      var wz = wPos.getZ(w);
      wPos.setZ(w, wz + streamCenterZ(wx));
      wPos.setY(w, groundY - 0.19);
    }
    waterGeo.computeVertexNormals();
    this.waterMesh = new THREE.Mesh(waterGeo, this.materials.matGardenWater);
    this.scene.add(this.waterMesh);

    // 4. 中景：円形テラス基壇（半径 8.2m、苔目地暗色ベース＋64枚の面取り敷石スラブ InstancedMesh）
    var plinthBaseGeo = new THREE.CylinderGeometry(8.18, 8.48, 0.34, 56);
    var plinthBaseMesh = new THREE.Mesh(plinthBaseGeo, this.materials.matMortarDark);
    plinthBaseMesh.position.set(0, groundY + 0.12, 0);
    plinthBaseMesh.receiveShadow = true;
    this.scene.add(plinthBaseMesh);

    var slabShape = createRoundedRectShape(THREE, 1.32, 1.08, 0.18);
    var slabGeo = new THREE.ExtrudeGeometry(slabShape, {
      depth: 0.07,
      bevelEnabled: true,
      bevelThickness: 0.022,
      bevelSize: 0.022,
      bevelSegments: 2,
      curveSegments: 8
    });
    slabGeo.rotateX(Math.PI / 2);
    assignBoxProjectedUVs(slabGeo, 'x', 0.65, 0.65);

    var matTerraceSlabs = this.materials.matSandstonePlain.clone();
    var slabCount = 64; // 内輪12 + 中輪22 + 外輪30 = 64枚
    var slabInst = new THREE.InstancedMesh(slabGeo, matTerraceSlabs, slabCount);
    slabInst.receiveShadow = true;
    slabInst.castShadow = true;

    var dummy = new THREE.Object3D();
    var tmpColor = new THREE.Color();
    var rings = [
      { n: 12, rad: 3.15, sx: 1.12, sz: 1.32 },
      { n: 22, rad: 5.25, sx: 1.10, sz: 1.48 },
      { n: 30, rad: 7.22, sx: 1.12, sz: 1.42 }
    ];
    var sIdx = 0;
    for (var ri = 0; ri < rings.length; ri++) {
      var rg = rings[ri];
      for (var k = 0; k < rg.n; k++) {
        var ang = (k / rg.n) * Math.PI * 2.0 + ri * 0.19;
        var jitR = rg.rad + (seededRand(sIdx, 11) - 0.5) * 0.14;
        var jitY = groundY + 0.345 + (seededRand(sIdx, 23) - 0.5) * 0.022;
        dummy.position.set(Math.cos(ang) * jitR, jitY, Math.sin(ang) * jitR);
        dummy.rotation.set(0, -ang + Math.PI * 0.5 + (seededRand(sIdx, 37) - 0.5) * 0.05, 0);
        dummy.scale.set(rg.sx, 1.0, rg.sz);
        dummy.updateMatrix();
        slabInst.setMatrixAt(sIdx, dummy.matrix);

        var shade = 0.84 + seededRand(sIdx, 53) * 0.28;
        var mossTint = seededRand(sIdx, 71) > 0.68 ? 0.08 : 0.0;
        tmpColor.setRGB(shade * (1.0 - mossTint), shade, shade * (0.96 - mossTint * 0.5));
        slabInst.setColorAt(sIdx, tmpColor);
        sIdx++;
      }
    }
    slabInst.instanceMatrix.needsUpdate = true;
    if (slabInst.instanceColor) slabInst.instanceColor.needsUpdate = true;
    this.scene.add(slabInst);

    // 中央から太鼓木橋へ向かう飛び石の小径（7枚）
    for (var st = 0; st < 7; st++) {
      var stT = st / 6;
      var stX = lerp(0.0, -0.78, stT) + Math.sin(st * 1.9) * 0.18;
      var stZ = lerp(-6.6, -9.05, stT);
      var stepStone = new THREE.Mesh(slabGeo, this.materials.matSandstonePlain);
      stepStone.position.set(stX, evalTerrainY(stX, stZ) + 0.06, stZ);
      stepStone.rotation.y = (seededRand(st, 91) - 0.5) * 0.4;
      stepStone.scale.set(0.74, 0.9, 0.56);
      stepStone.receiveShadow = true;
      stepStone.castShadow = true;
      this.scene.add(stepStone);
    }

    // 5. 中景：テラス奥縁の木柵（丸太支柱10本＋横貫2段）＆ 低木・草花ブッシュ22株
    this.buildTerraceFenceAndShrubs(groundY, evalTerrainY);

    // 6. 中景：小川に架かる太鼓木橋（全長 5.2m・幅 1.6m、z ≈ -11.55, x = -0.8）
    this.buildArchedWoodenBridge(groundY, streamCenterZ(-0.8));

    // 7. 背景：水中の透ける丸石45個・両岸の苔岩110個・水辺の葦シダ草束56株
    this.buildStreamStonesAndReeds(groundY, streamCenterZ, evalTerrainY);

    // 8. 背景：カメラ前方 -Z 可視扇形に100%集中配置した多層樹木24本（広葉樹18本＋層状針葉樹6本）
    this.buildGardenForestTrees(groundY, streamCenterZ, evalTerrainY);
  };

  KorokoroApp.prototype.buildTerraceFenceAndShrubs = function (groundY, evalTerrainY) {
    var THREE = window.THREE;
    var fenceGroup = new THREE.Group();
    this.scene.add(fenceGroup);

    // 丸太支柱ジオメトリ（面取りドーム頭付きのLathe回転体）
    var postPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.115, 0.0),
      new THREE.Vector2(0.105, 0.88),
      new THREE.Vector2(0.115, 0.93),
      new THREE.Vector2(0.085, 1.02),
      new THREE.Vector2(0.001, 1.05)
    ];
    var postGeo = new THREE.LatheGeometry(postPts, 16);

    var railShape = createRoundedRectShape(THREE, 1.72, 0.09, 0.03);
    var railGeo = new THREE.ExtrudeGeometry(railShape, {
      depth: 0.07,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2
    });
    assignBoxProjectedUVs(railGeo, 'x', 0.6, 1.0);

    // 左右各5本の丸太支柱（中央 x ∈ [-1.9, +1.9] を小川への小径として開放）
    var sides = [-1, 1];
    for (var s = 0; s < sides.length; s++) {
      var dir = sides[s];
      var postPositions = [];
      for (var p = 0; p < 5; p++) {
        var px = dir * (2.05 + p * 1.56);
        var pz = -6.95 + Math.pow(Math.abs(px) / 8.5, 1.8) * 1.35;
        var py = Math.max(groundY + 0.25, evalTerrainY(px, pz));
        postPositions.push({ x: px, y: py, z: pz });

        var post = new THREE.Mesh(postGeo, this.materials.matTreeBark);
        post.position.set(px, py, pz);
        post.rotation.y = p * 0.8;
        post.castShadow = true;
        post.receiveShadow = true;
        fenceGroup.add(post);
      }

      // 支柱間を繋ぐ上下2段の横貫（木柵レール）
      for (var r = 0; r < 4; r++) {
        var a = postPositions[r];
        var b = postPositions[r + 1];
        var mx = (a.x + b.x) * 0.5;
        var mz = (a.z + b.z) * 0.5;
        var my = (a.y + b.y) * 0.5;
        var yaw = Math.atan2(b.x - a.x, b.z - a.z) - Math.PI * 0.5;

        for (var tier = 0; tier < 2; tier++) {
          var rail = new THREE.Mesh(railGeo, this.materials.matFrameWood);
          rail.position.set(mx, my + (tier === 0 ? 0.36 : 0.74), mz - 0.035);
          rail.rotation.y = -yaw;
          rail.castShadow = true;
          rail.receiveShadow = true;
          fenceGroup.add(rail);
        }
      }
    }

    // 大小22株の非対称3〜4房低木・草花ブッシュ（素の球を排した凹凸有機房＋小花アクセント）
    var lobeGeo = new THREE.IcosahedronGeometry(0.46, 2);
    var lPos = lobeGeo.attributes.position;
    for (var lv = 0; lv < lPos.count; lv++) {
      var vx = lPos.getX(lv);
      var vy = lPos.getY(lv);
      var vz = lPos.getZ(lv);
      var bump = 1.0 + 0.14 * Math.sin(vx * 7.2 + vy * 5.1) * Math.cos(vz * 6.8);
      lPos.setXYZ(lv, vx * bump, vy * bump * 0.78, vz * bump);
    }
    lobeGeo.computeVertexNormals();

    var flowerGeo = new THREE.SphereGeometry(0.065, 8, 6);
    flowerGeo.scale(1.0, 0.55, 1.0);

    for (var bIdx = 0; bIdx < 22; bIdx++) {
      var isLeft = (bIdx % 2 === 0);
      var idxHalf = Math.floor(bIdx / 2);
      var bx = (isLeft ? -1 : 1) * (1.85 + idxHalf * 0.72 + (seededRand(bIdx, 101) - 0.5) * 0.35);
      var bz = -6.55 - (idxHalf % 3) * 0.65 + Math.pow(Math.abs(bx) / 8.8, 1.7) * 1.25;
      var by = Math.max(groundY + 0.24, evalTerrainY(bx, bz));
      var bushScale = 0.78 + seededRand(bIdx, 113) * 0.52;

      var bush = new THREE.Group();
      bush.position.set(bx, by, bz);

      var lobeCount = 3 + (bIdx % 2);
      for (var lb = 0; lb < lobeCount; lb++) {
        var matL = lb === 0 ? this.materials.matFoliageShade : (lb === lobeCount - 1 ? this.materials.matFoliageSun : this.materials.matFoliageMid);
        var lm = new THREE.Mesh(lobeGeo, matL);
        var la = (lb / lobeCount) * Math.PI * 2 + bIdx;
        var lr = lb === lobeCount - 1 ? 0.08 : 0.24 * bushScale;
        lm.position.set(Math.cos(la) * lr, (0.24 + lb * 0.11) * bushScale, Math.sin(la) * lr);
        var ls = bushScale * (lb === lobeCount - 1 ? 0.92 : 0.85);
        lm.scale.set(ls, ls * 0.85, ls);
        lm.rotation.set(lb * 0.4, bIdx * 0.9, 0);
        lm.castShadow = true;
        lm.receiveShadow = true;
        bush.add(lm);
      }

      // 3株に2株は小さな草花を咲かせる
      if (bIdx % 3 !== 2) {
        for (var fl = 0; fl < 3; fl++) {
          var fm = new THREE.Mesh(flowerGeo, this.materials.matFlowerBlossom);
          var fa = fl * 2.1 + bIdx;
          fm.position.set(Math.cos(fa) * 0.26 * bushScale, (0.48 + (fl % 2) * 0.08) * bushScale, Math.sin(fa) * 0.24 * bushScale);
          bush.add(fm);
        }
      }
      fenceGroup.add(bush);
    }
  };

  KorokoroApp.prototype.buildArchedWoodenBridge = function (groundY, centerZ) {
    var THREE = window.THREE;
    var bridgeGroup = new THREE.Group();
    bridgeGroup.position.set(-0.8, groundY, centerZ);
    this.scene.add(bridgeGroup);

    var spanLen = 5.2;
    var halfSpan = spanLen * 0.5;
    var bridgeW = 1.62;
    var archRise = 0.86;

    function archY(zLocal) {
      var n = clamp(zLocal / halfSpan, -1, 1);
      return 0.16 + (1.0 - n * n) * archRise;
    }

    // 1. アーチ主桁2本（左右 x = ±0.64 に沿う角断面曲木 TubeGeometry）
    var girderSides = [-0.64, 0.64];
    for (var gs = 0; gs < girderSides.length; gs++) {
      var gx = girderSides[gs];
      var gPts = [];
      for (var gi = 0; gi <= 16; gi++) {
        var gz = -halfSpan + (gi / 16) * spanLen;
        gPts.push(new THREE.Vector3(gx, archY(gz) - 0.08, gz));
      }
      var gCurve = new THREE.CatmullRomCurve3(gPts);
      var girderGeo = new THREE.TubeGeometry(gCurve, 24, 0.085, 8, false);
      var girder = new THREE.Mesh(girderGeo, this.materials.matFrameWood);
      girder.castShadow = true;
      girder.receiveShadow = true;
      bridgeGroup.add(girder);
    }

    // 2. アーチ曲線に沿う14枚の面取り橋板
    var plankShape = createRoundedRectShape(THREE, bridgeW, 0.32, 0.04);
    var plankGeo = new THREE.ExtrudeGeometry(plankShape, {
      depth: 0.055,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2
    });
    plankGeo.rotateX(Math.PI / 2);
    assignBoxProjectedUVs(plankGeo, 'x', 0.55, 0.8);

    for (var p = 0; p < 14; p++) {
      var t = (p + 0.5) / 14;
      var pz = -halfSpan + t * spanLen;
      var py = archY(pz) + 0.04;
      var slope = (-2.0 * pz / (halfSpan * halfSpan)) * archRise;
      var pitch = Math.atan(slope);

      var plank = new THREE.Mesh(plankGeo, this.materials.matFrameWood);
      plank.position.set(0, py, pz);
      plank.rotation.x = -pitch;
      plank.castShadow = true;
      plank.receiveShadow = true;
      bridgeGroup.add(plank);
    }

    // 3. 親柱4本＋中間束柱4本（擬宝珠＝真鍮玉ねぎ頭飾り付き）＋欄干手すり2本
    var newelGeo = new THREE.CylinderGeometry(0.068, 0.076, 0.76, 14);
    var giboshiPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.082, 0.01),
      new THREE.Vector2(0.068, 0.05),
      new THREE.Vector2(0.092, 0.11),
      new THREE.Vector2(0.045, 0.19),
      new THREE.Vector2(0.001, 0.24)
    ];
    var giboshiGeo = new THREE.LatheGeometry(giboshiPts, 16);

    var postZs = [-halfSpan + 0.24, -halfSpan * 0.34, halfSpan * 0.34, halfSpan - 0.24];
    for (var hs = 0; hs < 2; hs++) {
      var hx = hs === 0 ? -0.74 : 0.74;
      for (var pzIdx = 0; pzIdx < postZs.length; pzIdx++) {
        var zPos = postZs[pzIdx];
        var isMainNewel = (pzIdx === 0 || pzIdx === postZs.length - 1);
        var pH = isMainNewel ? 0.76 : 0.64;
        var baseY = archY(zPos);

        var post = new THREE.Mesh(newelGeo, this.materials.matFrameWood);
        post.scale.set(isMainNewel ? 1.0 : 0.78, pH / 0.76, isMainNewel ? 1.0 : 0.78);
        post.position.set(hx, baseY + pH * 0.5, zPos);
        post.castShadow = true;
        bridgeGroup.add(post);

        if (isMainNewel) {
          var cap = new THREE.Mesh(giboshiGeo, this.materials.matHammeredBrass);
          cap.position.set(hx, baseY + pH, zPos);
          cap.castShadow = true;
          bridgeGroup.add(cap);
        }
      }

      // アーチ欄干手すり＋中貫
      for (var railLv = 0; railLv < 2; railLv++) {
        var hOffset = railLv === 0 ? 0.62 : 0.34;
        var rRadius = railLv === 0 ? 0.044 : 0.028;
        var rPts = [];
        for (var ri = 0; ri <= 16; ri++) {
          var rz = (-halfSpan + 0.18) + (ri / 16) * (spanLen - 0.36);
          rPts.push(new THREE.Vector3(hx, archY(rz) + hOffset, rz));
        }
        var rCurve = new THREE.CatmullRomCurve3(rPts);
        var handrail = new THREE.Mesh(
          new THREE.TubeGeometry(rCurve, 24, rRadius, 10, false),
          this.materials.matFrameWood
        );
        handrail.castShadow = true;
        bridgeGroup.add(handrail);
      }
    }

    // 橋詰の切石礎石4基
    var abutGeo = new THREE.CylinderGeometry(0.42, 0.52, 0.36, 8);
    var abutCoords = [[-0.65, -halfSpan], [0.65, -halfSpan], [-0.65, halfSpan], [0.65, halfSpan]];
    for (var ab = 0; ab < abutCoords.length; ab++) {
      var am = new THREE.Mesh(abutGeo, this.materials.matSandstonePlain);
      am.position.set(abutCoords[ab][0], 0.06, abutCoords[ab][1]);
      am.receiveShadow = true;
      am.castShadow = true;
      bridgeGroup.add(am);
    }
  };

  KorokoroApp.prototype.buildStreamStonesAndReeds = function (groundY, streamCenterZ, evalTerrainY) {
    var THREE = window.THREE;
    var dummy = new THREE.Object3D();
    var tmpColor = new THREE.Color();

    // 素の球体ではない凹凸自然石ジオメトリ
    var rockGeo = new THREE.IcosahedronGeometry(0.40, 2);
    var rPos = rockGeo.attributes.position;
    for (var rv = 0; rv < rPos.count; rv++) {
      var rx = rPos.getX(rv);
      var ry = rPos.getY(rv);
      var rz = rPos.getZ(rv);
      var n = 1.0 + 0.18 * Math.sin(rx * 8.5 + 0.7) * Math.cos(ry * 7.2 - 0.4) + 0.10 * Math.sin(rz * 11.0);
      rPos.setXYZ(rv, rx * n, ry * n * 0.68, rz * n);
    }
    rockGeo.computeVertexNormals();

    // 1. 水面越しに透けて見える水中の川底丸石（45個）
    var matSubmerged = this.materials.matSandstonePlain.clone();
    var subCount = 45;
    var subInst = new THREE.InstancedMesh(rockGeo, matSubmerged, subCount);
    for (var i = 0; i < subCount; i++) {
      var sx = -20.0 + (i / (subCount - 1)) * 40.0 + (seededRand(i, 201) - 0.5) * 0.8;
      var lateral = (seededRand(i, 211) - 0.5) * 3.1;
      var sz = streamCenterZ(sx) + lateral;
      var sy = evalTerrainY(sx, sz) + 0.04;
      dummy.position.set(sx, sy, sz);
      dummy.rotation.set(0, seededRand(i, 223) * Math.PI * 2, 0);
      dummy.scale.set(0.65 + seededRand(i, 227) * 0.55, 0.42, 0.55 + seededRand(i, 233) * 0.50);
      dummy.updateMatrix();
      subInst.setMatrixAt(i, dummy.matrix);

      // 水中の濡れた青緑〜暗褐色の丸石トーン
      var sh = 0.34 + seededRand(i, 239) * 0.26;
      tmpColor.setRGB(sh * 0.82, sh * 0.96, sh * 0.88);
      subInst.setColorAt(i, tmpColor);
    }
    subInst.instanceMatrix.needsUpdate = true;
    if (subInst.instanceColor) subInst.instanceColor.needsUpdate = true;
    this.scene.add(subInst);

    // 2. 両岸の大小不揃いの苔岩・川石（110個）
    var matBankRock = this.materials.matSandstonePlain.clone();
    var bankCount = 110;
    var bankInst = new THREE.InstancedMesh(rockGeo, matBankRock, bankCount);
    bankInst.castShadow = true;
    bankInst.receiveShadow = true;

    for (var b = 0; b < bankCount; b++) {
      var bx = -24.0 + (b / (bankCount - 1)) * 48.0 + (seededRand(b, 307) - 0.5) * 0.7;
      var side = (b % 2 === 0) ? -1 : 1;
      var bankOff = side * (2.15 + seededRand(b, 311) * 0.95);
      // 木橋の橋詰正面アプローチだけは邪魔しない
      if (Math.abs(bx + 0.8) < 0.95) bx += 1.65;
      var bz = streamCenterZ(bx) + bankOff;
      var by = evalTerrainY(bx, bz) + 0.08;
      var scX = 0.58 + seededRand(b, 317) * 1.15;
      var scY = 0.45 + seededRand(b, 331) * 0.65;
      var scZ = 0.55 + seededRand(b, 337) * 1.05;

      dummy.position.set(bx, by, bz);
      dummy.rotation.set((seededRand(b, 347) - 0.5) * 0.3, seededRand(b, 353) * Math.PI * 2, 0);
      dummy.scale.set(scX, scY, scZ);
      dummy.updateMatrix();
      bankInst.setMatrixAt(b, dummy.matrix);

      var bTone = 0.68 + seededRand(b, 359) * 0.38;
      var moss = seededRand(b, 367) > 0.45 ? 0.22 : 0.0;
      tmpColor.setRGB(bTone * (1.0 - moss * 0.8), bTone * (1.0 + moss * 0.25), bTone * (0.94 - moss * 0.7));
      bankInst.setColorAt(b, tmpColor);
    }
    bankInst.instanceMatrix.needsUpdate = true;
    if (bankInst.instanceColor) bankInst.instanceColor.needsUpdate = true;
    this.scene.add(bankInst);

    // 3. 水辺の葦・シダ草束（細長い湾曲ブレード5枚組の結合ジオメトリ × 56株 InstancedMesh）
    var bladeGeos = [];
    for (var bl = 0; bl < 5; bl++) {
      var bAng = (bl / 5) * Math.PI * 2.0 + 0.3;
      var lean = 0.26 + (bl % 3) * 0.14;
      var hBlade = 0.68 + (bl % 2) * 0.22;
      var segs = 6;
      var bPositions = [];
      var bUvs = [];
      var bIndices = [];
      for (var s = 0; s <= segs; s++) {
        var st = s / segs;
        var w = (1.0 - st * 0.88) * 0.055;
        var rOut = lean * st * st;
        var yOut = hBlade * st * (1.0 - 0.14 * st * st);
        var cx = Math.cos(bAng) * rOut;
        var cz = Math.sin(bAng) * rOut;
        var px = -Math.sin(bAng) * w;
        var pz = Math.cos(bAng) * w;

        bPositions.push(cx - px, yOut, cz - pz);
        bPositions.push(cx + px, yOut, cz + pz);
        bUvs.push(0, st, 1, st);
        if (s < segs) {
          var row0 = s * 2;
          bIndices.push(row0, row0 + 1, row0 + 2, row0 + 1, row0 + 3, row0 + 2);
        }
      }
      var bg = new THREE.BufferGeometry();
      bg.setAttribute('position', new THREE.Float32BufferAttribute(bPositions, 3));
      bg.setAttribute('uv', new THREE.Float32BufferAttribute(bUvs, 2));
      bg.setIndex(bIndices);
      bg.computeVertexNormals();
      bladeGeos.push(bg);
    }
    var tuftGeo = mergeBufferGeometries(THREE, bladeGeos);
    var matReeds = this.materials.matFoliageMid.clone();
    matReeds.side = THREE.DoubleSide;

    var reedCount = 56;
    var reedInst = new THREE.InstancedMesh(tuftGeo, matReeds, reedCount);
    reedInst.castShadow = true;
    for (var rc = 0; rc < reedCount; rc++) {
      var rxPos = -21.0 + (rc / (reedCount - 1)) * 42.0 + (seededRand(rc, 401) - 0.5) * 0.6;
      if (Math.abs(rxPos + 0.8) < 1.15) rxPos -= 1.85;
      var rSide = (rc % 2 === 0) ? -1 : 1;
      var rzPos = streamCenterZ(rxPos) + rSide * (2.05 + seededRand(rc, 409) * 0.85);
      var ryPos = evalTerrainY(rxPos, rzPos);
      var rScale = 0.75 + seededRand(rc, 419) * 0.65;

      dummy.position.set(rxPos, ryPos, rzPos);
      dummy.rotation.set(0, seededRand(rc, 431) * Math.PI * 2, 0);
      dummy.scale.set(rScale, rScale, rScale);
      dummy.updateMatrix();
      reedInst.setMatrixAt(rc, dummy.matrix);

      var gTint = 0.78 + seededRand(rc, 439) * 0.42;
      tmpColor.setRGB(gTint * 0.92, gTint * 1.05, gTint * 0.82);
      reedInst.setColorAt(rc, tmpColor);
    }
    reedInst.instanceMatrix.needsUpdate = true;
    if (reedInst.instanceColor) reedInst.instanceColor.needsUpdate = true;
    this.scene.add(reedInst);
  };

  /**
   * カメラ前方 -Z 扇形領域に全24本を集中配置（広葉樹18本：根張り曲がり幹＋枝分かれ＋3階層非対称葉叢、針葉樹6本：4段笠状枝葉）
   */
  KorokoroApp.prototype.buildGardenForestTrees = function (groundY, streamCenterZ, evalTerrainY) {
    var THREE = window.THREE;

    // 広葉樹の非対称葉叢クラウドジオメトリ（「球＋棒」を排除した凹凸房）
    var foliageClusterGeo = new THREE.IcosahedronGeometry(0.95, 3);
    var fPos = foliageClusterGeo.attributes.position;
    for (var fi = 0; fi < fPos.count; fi++) {
      var fx = fPos.getX(fi);
      var fy = fPos.getY(fi);
      var fz = fPos.getZ(fi);
      var lobeMod = 1.0
        + 0.16 * Math.sin(fx * 3.8 + 0.5) * Math.cos(fz * 3.6 - 0.3)
        + 0.10 * Math.cos(fy * 5.2 + fx * 2.4);
      fPos.setXYZ(fi, fx * lobeMod, fy * lobeMod * 0.72, fz * lobeMod);
    }
    foliageClusterGeo.computeVertexNormals();

    // 針葉樹（杉・檜風）の波打つ笠状スカート枝葉ジオメトリ（9房の垂れ枝）
    function createConiferTierGeometry(radius, height) {
      var radial = 36;
      var rings = 5;
      var pos = [];
      var uvs = [];
      var idx = [];
      for (var r = 0; r <= rings; r++) {
        var v = r / rings;
        for (var c = 0; c <= radial; c++) {
          var u = c / radial;
          var th = u * Math.PI * 2.0;
          var scallop = 1.0 + 0.14 * Math.sin(th * 9.0) * v;
          var rad = Math.max(0.01, radius * Math.pow(v, 0.86) * scallop);
          var droop = -0.14 * Math.cos(th * 9.0) * v * v;
          var y = height * (1.0 - v) + droop;
          pos.push(Math.cos(th) * rad, y, Math.sin(th) * rad);
          uvs.push(u * 2.0, v);
        }
      }
      for (var ri = 0; ri < rings; ri++) {
        for (var ci = 0; ci < radial; ci++) {
          var a = ri * (radial + 1) + ci;
          var b = (ri + 1) * (radial + 1) + ci;
          var d = ri * (radial + 1) + (ci + 1);
          var e = (ri + 1) * (radial + 1) + (ci + 1);
          idx.push(a, d, b, d, e, b);
        }
      }
      var g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    }

    var coniferTierGeo = createConiferTierGeometry(1.18, 1.25);

    // 広葉樹の「根張り主幹＋二股・三股太枝」結合ジオメトリを1つ構築しInstancedMeshで高速描画
    function createForkedBroadleafTrunkGeometry() {
      var parts = [];
      // 根張り（4方向のバットレス根）＋緩やかにS字に曲がるテーパー主幹
      var trunkSegs = 12;
      var trunkRad = 14;
      var tPos = [];
      var tUv = [];
      var tIdx = [];
      for (var i = 0; i <= trunkSegs; i++) {
        var h = i / trunkSegs;
        var cx = Math.sin(h * Math.PI * 1.1) * 0.16;
        var cz = Math.cos(h * Math.PI * 0.8) * 0.08 - 0.08;
        var baseR = lerp(0.34, 0.14, Math.pow(h, 0.65));
        for (var j = 0; j <= trunkRad; j++) {
          var u = j / trunkRad;
          var th = u * Math.PI * 2.0;
          var rootFlare = (1.0 - smoothstep(h / 0.28)) * 0.16 * Math.max(0, Math.cos(th * 4.0));
          var r = baseR + rootFlare;
          tPos.push(cx + Math.cos(th) * r, h * 2.15, cz + Math.sin(th) * r);
          tUv.push(u, h * 2.0);
        }
      }
      for (var ri = 0; ri < trunkSegs; ri++) {
        for (var rj = 0; rj < trunkRad; rj++) {
          var a = ri * (trunkRad + 1) + rj;
          var b = (ri + 1) * (trunkRad + 1) + rj;
          var d = ri * (trunkRad + 1) + (rj + 1);
          var e = (ri + 1) * (trunkRad + 1) + (rj + 1);
          tIdx.push(a, d, b, d, e, b);
        }
      }
      var mainTrunk = new THREE.BufferGeometry();
      mainTrunk.setAttribute('position', new THREE.Float32BufferAttribute(tPos, 3));
      mainTrunk.setAttribute('uv', new THREE.Float32BufferAttribute(tUv, 2));
      mainTrunk.setIndex(tIdx);
      mainTrunk.computeVertexNormals();
      parts.push(mainTrunk);

      // 三股に広がる太枝3本
      var branchSpecs = [
        { y0: 1.55, x1: -0.92, y1: 2.55, z1: 0.38, r: 0.095 },
        { y0: 1.68, x1: 0.88,  y1: 2.68, z1: 0.28, r: 0.090 },
        { y0: 1.62, x1: 0.08,  y1: 2.62, z1: -0.86, r: 0.088 }
      ];
      for (var bi = 0; bi < branchSpecs.length; bi++) {
        var bs = branchSpecs[bi];
        var curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0.08, bs.y0, -0.04),
          new THREE.Vector3(bs.x1 * 0.52, lerp(bs.y0, bs.y1, 0.58), bs.z1 * 0.52),
          new THREE.Vector3(bs.x1, bs.y1, bs.z1)
        ]);
        parts.push(new THREE.TubeGeometry(curve, 8, bs.r, 8, false));
      }
      return mergeBufferGeometries(THREE, parts);
    }

    var forkedTrunkGeo = createForkedBroadleafTrunkGeometry();
    var coniferTrunkGeo = new THREE.CylinderGeometry(0.07, 0.28, 3.8, 12);
    coniferTrunkGeo.translate(0, 1.9, 0);

    // カメラ前方 -Z の可視扇形領域に全24本を厳選配置（カメラ後方 +Z 配置ゼロ、中央木橋の小径抜けを確保）
    var treeSpecs = [
      // 小川手前〜テラス左右の中景フレーミング樹（z = -8.4 .. -10.2）
      { x: -8.8,  z: -8.4,  s: 1.05, type: 'broad' },
      { x: 8.9,   z: -8.5,  s: 1.02, type: 'broad' },
      { x: -11.4, z: -9.6,  s: 1.18, type: 'conifer' },
      { x: 11.6,  z: -9.8,  s: 1.14, type: 'broad' },
      // 小川対岸の第一樹林帯（z = -14.2 .. -16.8、木橋の抜け x ≈ -0.8 は開ける）
      { x: -4.4,  z: -14.8, s: 1.12, type: 'broad' },
      { x: 3.1,   z: -14.6, s: 1.08, type: 'broad' },
      { x: -7.8,  z: -15.4, s: 1.24, type: 'broad' },
      { x: 6.8,   z: -15.2, s: 1.20, type: 'conifer' },
      { x: -11.8, z: -15.8, s: 1.28, type: 'broad' },
      { x: 10.6,  z: -16.0, s: 1.25, type: 'broad' },
      { x: -15.2, z: -16.4, s: 1.32, type: 'conifer' },
      { x: 14.8,  z: -16.5, s: 1.30, type: 'broad' },
      // 奥の重なる第二樹林帯（z = -18.2 .. -24.8）
      { x: -2.6,  z: -18.6, s: 1.22, type: 'broad' },
      { x: 1.8,   z: -19.2, s: 1.18, type: 'conifer' },
      { x: -6.2,  z: -19.8, s: 1.34, type: 'broad' },
      { x: 5.6,   z: -20.2, s: 1.30, type: 'broad' },
      { x: -10.2, z: -20.8, s: 1.38, type: 'conifer' },
      { x: 9.8,   z: -21.0, s: 1.35, type: 'broad' },
      { x: -14.6, z: -21.6, s: 1.42, type: 'broad' },
      { x: 14.2,  z: -21.8, s: 1.40, type: 'conifer' },
      { x: -18.4, z: -22.5, s: 1.45, type: 'broad' },
      { x: 18.2,  z: -22.8, s: 1.44, type: 'broad' },
      { x: -4.8,  z: -24.4, s: 1.46, type: 'broad' },
      { x: 4.4,   z: -24.8, s: 1.44, type: 'broad' }
    ];

    var broadTrees = [];
    var coniferTrees = [];
    for (var ti = 0; ti < treeSpecs.length; ti++) {
      if (treeSpecs[ti].type === 'conifer') {
        coniferTrees.push(treeSpecs[ti]);
      } else {
        broadTrees.push(treeSpecs[ti]);
      }
    }

    // 広葉樹18本：主幹InstancedMesh ＋ 1本あたり7個の非対称葉叢（日向2・中間3・日陰下層2）
    var broadTrunkInst = new THREE.InstancedMesh(forkedTrunkGeo, this.materials.matTreeBark, broadTrees.length);
    broadTrunkInst.castShadow = true;
    broadTrunkInst.receiveShadow = true;

    var sunMatrices = [];
    var midMatrices = [];
    var shadeMatrices = [];
    var dummy = new THREE.Object3D();

    // 1本の木を構成する7個の非対称葉叢ローカル配置（下層懐2・中間層3・日向上層冠2）
    var clusterOffsets = [
      { x: -0.92, y: 2.38, z: 0.36,  sx: 0.96, sy: 0.66, sz: 0.92, tier: 'shade' },
      { x: 0.88,  y: 2.44, z: -0.32, sx: 0.94, sy: 0.64, sz: 0.90, tier: 'shade' },
      { x: -0.78, y: 2.86, z: 0.42,  sx: 1.05, sy: 0.74, sz: 0.98, tier: 'mid' },
      { x: 0.82,  y: 2.92, z: 0.28,  sx: 1.02, sy: 0.72, sz: 0.96, tier: 'mid' },
      { x: 0.06,  y: 2.84, z: -0.78, sx: 1.00, sy: 0.72, sz: 0.95, tier: 'mid' },
      { x: -0.28, y: 3.38, z: 0.14,  sx: 1.12, sy: 0.78, sz: 1.06, tier: 'sun' },
      { x: 0.34,  y: 3.26, z: -0.18, sx: 0.94, sy: 0.72, sz: 0.92, tier: 'sun' }
    ];

    for (var bt = 0; bt < broadTrees.length; bt++) {
      var tr = broadTrees[bt];
      var ty = evalTerrainY(tr.x, tr.z) - 0.06;
      var yaw = seededRand(bt, 503) * Math.PI * 2.0;
      var cosY = Math.cos(yaw);
      var sinY = Math.sin(yaw);

      dummy.position.set(tr.x, ty, tr.z);
      dummy.rotation.set(0, yaw, (seededRand(bt, 509) - 0.5) * 0.06);
      dummy.scale.set(tr.s, tr.s, tr.s);
      dummy.updateMatrix();
      broadTrunkInst.setMatrixAt(bt, dummy.matrix);

      for (var cl = 0; cl < clusterOffsets.length; cl++) {
        var co = clusterOffsets[cl];
        var rx = (co.x * cosY - co.z * sinY) * tr.s;
        var rz = (co.x * sinY + co.z * cosY) * tr.s;
        dummy.position.set(tr.x + rx, ty + co.y * tr.s, tr.z + rz);
        dummy.rotation.set((seededRand(bt * 7 + cl, 521) - 0.5) * 0.25, yaw + cl * 0.9, 0);
        dummy.scale.set(co.sx * tr.s, co.sy * tr.s, co.sz * tr.s);
        dummy.updateMatrix();
        var mCopy = dummy.matrix.clone();
        if (co.tier === 'sun') sunMatrices.push(mCopy);
        else if (co.tier === 'mid') midMatrices.push(mCopy);
        else shadeMatrices.push(mCopy);
      }
    }
    broadTrunkInst.instanceMatrix.needsUpdate = true;
    this.scene.add(broadTrunkInst);

    function addCanopyInstBatch(scene, geo, mat, matrices) {
      var inst = new THREE.InstancedMesh(geo, mat, matrices.length);
      inst.castShadow = true;
      inst.receiveShadow = true;
      for (var m = 0; m < matrices.length; m++) {
        inst.setMatrixAt(m, matrices[m]);
      }
      inst.instanceMatrix.needsUpdate = true;
      scene.add(inst);
    }

    addCanopyInstBatch(this.scene, foliageClusterGeo, this.materials.matFoliageSun, sunMatrices);
    addCanopyInstBatch(this.scene, foliageClusterGeo, this.materials.matFoliageMid, midMatrices);
    addCanopyInstBatch(this.scene, foliageClusterGeo, this.materials.matFoliageShade, shadeMatrices);

    // 針葉樹6本（主幹＋4段の笠状枝葉レイヤー）
    for (var ct = 0; ct < coniferTrees.length; ct++) {
      var cf = coniferTrees[ct];
      var cy = evalTerrainY(cf.x, cf.z) - 0.06;
      var cg = new THREE.Group();
      cg.position.set(cf.x, cy, cf.z);
      cg.scale.setScalar(cf.s);

      var cTrunk = new THREE.Mesh(coniferTrunkGeo, this.materials.matTreeBark);
      cTrunk.castShadow = true;
      cTrunk.receiveShadow = true;
      cg.add(cTrunk);

      var tierSpecs = [
        { y: 1.25, s: 1.18, mat: this.materials.matFoliageShade },
        { y: 1.98, s: 0.96, mat: this.materials.matFoliageMid },
        { y: 2.66, s: 0.74, mat: this.materials.matFoliageMid },
        { y: 3.28, s: 0.52, mat: this.materials.matFoliageSun }
      ];
      for (var ts = 0; ts < tierSpecs.length; ts++) {
        var tsp = tierSpecs[ts];
        var tm = new THREE.Mesh(coniferTierGeo, tsp.mat);
        tm.position.y = tsp.y;
        tm.scale.set(tsp.s, tsp.s * 0.95, tsp.s);
        tm.rotation.y = ts * 0.65 + ct;
        tm.castShadow = true;
        tm.receiveShadow = true;
        cg.add(tm);
      }
      this.scene.add(cg);
    }
  };

  /**
   * 第1層（前景：屋外木工工房の左右脇スツール、削りかけ無塗装ろくろ木球＆カンナ屑カール、素焼き鉢植え草花）
   */
  KorokoroApp.prototype.buildForegroundWorkshopProps = function () {
    var THREE = window.THREE;
    var that = this;
    var stoolBaseY = -2.18;

    function createWoodenStool() {
      var g = new THREE.Group();
      // 厚みのある丸座面
      var seatPts = [
        new THREE.Vector2(0.001, 0.0),
        new THREE.Vector2(0.52, 0.0),
        new THREE.Vector2(0.56, 0.04),
        new THREE.Vector2(0.56, 0.11),
        new THREE.Vector2(0.51, 0.15),
        new THREE.Vector2(0.001, 0.15)
      ];
      var seat = new THREE.Mesh(new THREE.LatheGeometry(seatPts, 24), that.materials.matFrameWood);
      seat.position.y = 2.12;
      seat.castShadow = true;
      seat.receiveShadow = true;
      g.add(seat);

      // ハの字に開く4本脚＋貫
      var sLegGeo = new THREE.CylinderGeometry(0.048, 0.036, 2.18, 12);
      for (var l = 0; l < 4; l++) {
        var la = (l / 4) * Math.PI * 2.0 + Math.PI * 0.25;
        var leg = new THREE.Mesh(sLegGeo, that.materials.matFrameWood);
        leg.position.set(Math.cos(la) * 0.34, 1.06, Math.sin(la) * 0.34);
        leg.rotation.z = -Math.cos(la) * 0.08;
        leg.rotation.x = Math.sin(la) * 0.08;
        leg.castShadow = true;
        g.add(leg);
      }
      var ringBrace = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.026, 10, 24), that.materials.matFrameWood);
      ringBrace.rotation.x = Math.PI * 0.5;
      ringBrace.position.y = 0.86;
      g.add(ringBrace);
      return g;
    }

    // 1. 左前景スツール（16:9・iPad 1194x834 双方で手前左隅にしっかり映り台外枠 x=-5.87 とも干渉しない位置）
    var leftStool = createWoodenStool();
    leftStool.position.set(-6.38, stoolBaseY + 0.18, -0.35);
    this.scene.add(leftStool);

    var rawBalls = [
      { x: -0.14, z: 0.06, r: 0.165 },
      { x: 0.18,  z: 0.12, r: 0.150 },
      { x: 0.04,  z: -0.17, r: 0.140 }
    ];
    for (var rb = 0; rb < rawBalls.length; rb++) {
      var bSpec = rawBalls[rb];
      var rawMesh = new THREE.Mesh(new THREE.SphereGeometry(bSpec.r, 16, 12), this.materials.matRawTurnedWood);
      rawMesh.position.set(bSpec.x, 2.27 + bSpec.r * 0.88, bSpec.z);
      rawMesh.castShadow = true;
      rawMesh.receiveShadow = true;
      leftStool.add(rawMesh);
    }

    // 座面上に乗る螺旋状のカンナ屑カールリボン4本（ローカルy=0原点で扁平スケール後に座面高さ y=2.28 へ配置）
    for (var sc = 0; sc < 4; sc++) {
      var curlPts = [];
      var ca0 = sc * 1.6 + 0.5;
      var cx0 = Math.cos(ca0) * 0.25;
      var cz0 = Math.sin(ca0) * 0.25;
      for (var ci = 0; ci <= 14; ci++) {
        var ct = ci / 14;
        var ang = ct * Math.PI * 3.6 + sc;
        var cr = 0.085 * (1.0 - ct * 0.52);
        curlPts.push(new THREE.Vector3(
          cx0 + Math.cos(ang) * cr + ct * 0.06,
          ct * 0.11,
          cz0 + Math.sin(ang) * cr
        ));
      }
      var curlGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(curlPts), 18, 0.016, 6, false);
      curlGeo.scale(1.0, 0.42, 1.0);
      var curlMesh = new THREE.Mesh(curlGeo, this.materials.matRawTurnedWood);
      curlMesh.position.y = 2.28;
      curlMesh.castShadow = true;
      leftStool.add(curlMesh);
    }

    // 2. 右前景スツール：素焼き鉢植えの草花（葉8枚＋小花5輪）
    var rightStool = createWoodenStool();
    rightStool.position.set(6.40, stoolBaseY + 0.18, -0.25);
    this.scene.add(rightStool);

    var potPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.17, 0.0),
      new THREE.Vector2(0.24, 0.28),
      new THREE.Vector2(0.265, 0.29),
      new THREE.Vector2(0.265, 0.34),
      new THREE.Vector2(0.225, 0.34),
      new THREE.Vector2(0.20, 0.26),
      new THREE.Vector2(0.001, 0.26)
    ];
    var potMesh = new THREE.Mesh(new THREE.LatheGeometry(potPts, 22), this.materials.matTerracotta);
    potMesh.position.y = 2.27;
    potMesh.castShadow = true;
    potMesh.receiveShadow = true;
    rightStool.add(potMesh);

    var soilDisk = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.20, 0.04, 18), this.materials.matMortarDark);
    soilDisk.position.y = 2.53;
    rightStool.add(soilDisk);

    var plantGroup = new THREE.Group();
    plantGroup.position.y = 2.54;
    rightStool.add(plantGroup);

    for (var lf = 0; lf < 8; lf++) {
      var lAng = (lf / 8) * Math.PI * 2.0 + 0.2;
      var leafCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.0, 0),
        new THREE.Vector3(Math.cos(lAng) * 0.17, 0.15 + (lf % 2) * 0.05, Math.sin(lAng) * 0.17),
        new THREE.Vector3(Math.cos(lAng) * 0.35, 0.04 + (lf % 2) * 0.04, Math.sin(lAng) * 0.35)
      ]);
      var pLeafGeo = new THREE.TubeGeometry(leafCurve, 10, 0.044, 6, false);
      pLeafGeo.scale(1.0, 0.45, 1.0);
      var pLeaf = new THREE.Mesh(pLeafGeo, lf % 2 === 0 ? this.materials.matFoliageSun : this.materials.matFoliageMid);
      pLeaf.castShadow = true;
      plantGroup.add(pLeaf);
    }

    var potBlossomGeo = new THREE.SphereGeometry(0.052, 10, 8);
    for (var fl = 0; fl < 5; fl++) {
      var fa = (fl / 5) * Math.PI * 2.0;
      var fr = fl === 4 ? 0.02 : 0.14;
      var blm = new THREE.Mesh(potBlossomGeo, this.materials.matFlowerBlossom);
      blm.position.set(Math.cos(fa) * fr, 0.21 + (fl === 4 ? 0.06 : 0.0), Math.sin(fa) * fr);
      blm.castShadow = true;
      plantGroup.add(blm);
    }
  };

  /**
   * 仕分け台の4ゾーン表面分割（7枚寄せ木フィールド＋留め継ぎ4本外枠＋真鍮隅金具＋
   * フェルト転走レーン＋サドルレザー打撃パッド）＋ 38個の切石ブロック反発壁 ＋ 角型指物収穫木箱
   */
  KorokoroApp.prototype.buildTableAndWalls = function () {
    var THREE = window.THREE;
    this.tableGroup = new THREE.Group();
    this.scene.add(this.tableGroup);

    // 1. 内側寄せ木フィールド天板（x ∈ [-5.15, +5.15], z ∈ [-4.15, +4.05], 正規化 [0..1] UVで y = 0.0 に配置）
    var fieldGeo = new THREE.PlaneGeometry(10.30, 8.20, 1, 1);
    fieldGeo.rotateX(-Math.PI / 2);
    var fieldMesh = new THREE.Mesh(fieldGeo, this.materials.matPlankedWalnutField);
    fieldMesh.position.set(0.0, 0.0, -0.05);
    fieldMesh.receiveShadow = true;
    this.tableGroup.add(fieldMesh);

    // 天板裏を支える幕板サブベース（下からの光漏れ防止・重厚感）
    var apronShape = createRoundedRectShape(THREE, 10.60, 8.50, 0.18);
    var apronGeo = new THREE.ExtrudeGeometry(apronShape, { depth: 0.34, bevelEnabled: false });
    apronGeo.rotateX(Math.PI / 2);
    assignBoxProjectedUVs(apronGeo, 'x', 0.3, 0.3);
    var apronMesh = new THREE.Mesh(apronGeo, this.materials.matFrameWood);
    apronMesh.position.set(0.0, -0.015, -0.05);
    apronMesh.castShadow = true;
    apronMesh.receiveShadow = true;
    this.tableGroup.add(apronMesh);

    // 2. 外周を額縁のように引き締める4本の無垢框（かまち）レール（各辺の長手方向に正しく柾目を通す）
    function makeFrameRail(lenX, lenZ, thick, longAxis) {
      var rs = createRoundedRectShape(THREE, lenX, lenZ, 0.05);
      var rg = new THREE.ExtrudeGeometry(rs, {
        depth: thick,
        bevelEnabled: true,
        bevelThickness: 0.036,
        bevelSize: 0.036,
        bevelSegments: 3
      });
      rg.rotateX(Math.PI / 2);
      assignBoxProjectedUVs(rg, longAxis, 0.28, 0.55);
      return rg;
    }

    var fbRailGeo = makeFrameRail(11.66, 0.68, 0.32, 'x');
    var backFrame = new THREE.Mesh(fbRailGeo, this.materials.matFrameWood);
    backFrame.position.set(0.0, -0.025, -4.51);
    backFrame.castShadow = true;
    backFrame.receiveShadow = true;
    this.tableGroup.add(backFrame);

    var frontFrame = new THREE.Mesh(fbRailGeo, this.materials.matFrameWood);
    frontFrame.position.set(0.0, -0.025, 4.41);
    frontFrame.castShadow = true;
    frontFrame.receiveShadow = true;
    this.tableGroup.add(frontFrame);

    var lrRailGeo = makeFrameRail(0.68, 8.20, 0.32, 'z');
    var leftFrame = new THREE.Mesh(lrRailGeo, this.materials.matFrameWood);
    leftFrame.position.set(-5.51, -0.025, -0.05);
    leftFrame.castShadow = true;
    leftFrame.receiveShadow = true;
    this.tableGroup.add(leftFrame);

    var rightFrame = new THREE.Mesh(lrRailGeo, this.materials.matFrameWood);
    rightFrame.position.set(5.51, -0.025, -0.05);
    rightFrame.castShadow = true;
    rightFrame.receiveShadow = true;
    this.tableGroup.add(rightFrame);

    // 四隅の槌目真鍮L字コーナー金具＋鋲3個
    var lBracketShape = new THREE.Shape();
    lBracketShape.moveTo(0, 0);
    lBracketShape.lineTo(0.56, 0);
    lBracketShape.lineTo(0.56, 0.13);
    lBracketShape.lineTo(0.13, 0.13);
    lBracketShape.lineTo(0.13, 0.56);
    lBracketShape.lineTo(0, 0.56);
    lBracketShape.closePath();
    var lBracketGeo = new THREE.ExtrudeGeometry(lBracketShape, {
      depth: 0.37,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2
    });
    lBracketGeo.rotateX(Math.PI / 2);
    assignBoxProjectedUVs(lBracketGeo, 'x', 1.2, 1.2);
    var rivetGeo = new THREE.SphereGeometry(0.032, 12, 10);

    var frameCorners = [
      { x: -5.88, z: -4.88, rotY: 0 },
      { x: 5.88,  z: -4.88, rotY: -Math.PI * 0.5 },
      { x: 5.88,  z: 4.78,  rotY: Math.PI },
      { x: -5.88, z: 4.78,  rotY: Math.PI * 0.5 }
    ];
    for (var fc = 0; fc < frameCorners.length; fc++) {
      var cSpec = frameCorners[fc];
      var cg = new THREE.Group();
      cg.position.set(cSpec.x, 0.022, cSpec.z);
      cg.rotation.y = cSpec.rotY;

      var brk = new THREE.Mesh(lBracketGeo, this.materials.matHammeredBrass);
      brk.castShadow = true;
      cg.add(brk);

      var rivetOffsets = [[0.07, 0.07], [0.42, 0.065], [0.065, 0.42]];
      for (var rv = 0; rv < rivetOffsets.length; rv++) {
        var rMesh = new THREE.Mesh(rivetGeo, this.materials.matHammeredBrass);
        rMesh.position.set(rivetOffsets[rv][0], 0.012, rivetOffsets[rv][1]);
        rMesh.scale.y = 0.55;
        cg.add(rMesh);
      }
      this.tableGroup.add(cg);
    }

    // 3. ろくろ回転体4本脚＋テラス乗算接地AO影
    var legPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.24, 0.02),
      new THREE.Vector2(0.18, 0.22),
      new THREE.Vector2(0.26, 0.55),
      new THREE.Vector2(0.19, 1.35),
      new THREE.Vector2(0.29, 1.78),
      new THREE.Vector2(0.32, 2.02)
    ];
    var legGeo = new THREE.LatheGeometry(legPts, 24);
    var legCoords = [
      [-4.65, -3.65],
      [4.65, -3.65],
      [-4.65, 3.55],
      [4.65, 3.55]
    ];
    for (var l = 0; l < legCoords.length; l++) {
      var leg = new THREE.Mesh(legGeo, this.materials.matFrameWood);
      leg.position.set(legCoords[l][0], -2.14, legCoords[l][1]);
      leg.castShadow = true;
      leg.receiveShadow = true;
      this.tableGroup.add(leg);

      var legAO = this.createAOMesh(1.45, 1.45, -2.10, 0.86);
      legAO.position.x = legCoords[l][0];
      legAO.position.z = legCoords[l][1];
      this.tableGroup.add(legAO);
    }
    var underTableAO = this.createAOMesh(12.4, 10.4, -2.102, 0.64);
    this.tableGroup.add(underTableAO);

    // 4. 上面機能インレイA：玉の通り道（深苔オリーブの織りウールフェルト／羅紗インレイ＋木製モールディング縁枠）
    var zRunTop = -1.68;
    var zRunBot = 2.18;
    var topHalfW = 0.68; // 幅 1.36m
    var botHalfW = 1.32; // 幅 2.64m

    var feltShape = createRoundedTrapezoidShape(THREE, topHalfW, botHalfW, zRunTop, zRunBot, 0.16);
    var feltGeo = new THREE.ExtrudeGeometry(feltShape, { depth: 0.006, bevelEnabled: false, curveSegments: 10 });
    feltGeo.rotateX(Math.PI / 2);
    // 台形幅に沿う正規化 [0..1] UVを明示割り当て（麻糸ステッチ破線が全辺に沿って平行に入り、中央転走跡が中心を通る）
    var fPos = feltGeo.attributes.position;
    var fUvs = new Float32Array(fPos.count * 2);
    for (var fi = 0; fi < fPos.count; fi++) {
      var fx = fPos.getX(fi);
      var fz = fPos.getZ(fi);
      var fv = clamp((fz - zRunTop) / (zRunBot - zRunTop), 0.0, 1.0);
      var hwAtZ = lerp(topHalfW, botHalfW, fv);
      var fu = clamp(0.5 + fx / (2.0 * hwAtZ), 0.0, 1.0);
      fUvs[fi * 2] = fu;
      fUvs[fi * 2 + 1] = 1.0 - fv;
    }
    feltGeo.setAttribute('uv', new THREE.BufferAttribute(fUvs, 2));
    var feltMesh = new THREE.Mesh(feltGeo, this.materials.matWoolFeltRunway);
    feltMesh.position.y = 0.007;
    feltMesh.receiveShadow = true;
    this.tableGroup.add(feltMesh);

    // フェルト外周を縁取る濃色木製モールディング枠（幅 0.04m, 高さ 0.009m）
    var moldOuter = createRoundedTrapezoidShape(THREE, topHalfW + 0.042, botHalfW + 0.042, zRunTop - 0.042, zRunBot + 0.042, 0.19);
    var moldHole = createRoundedTrapezoidShape(THREE, topHalfW - 0.002, botHalfW - 0.002, zRunTop + 0.002, zRunBot - 0.002, 0.16);
    moldOuter.holes.push(moldHole);
    var moldGeo = new THREE.ExtrudeGeometry(moldOuter, {
      depth: 0.008,
      bevelEnabled: true,
      bevelThickness: 0.002,
      bevelSize: 0.002,
      bevelSegments: 1,
      curveSegments: 10
    });
    moldGeo.rotateX(Math.PI / 2);
    assignBoxProjectedUVs(moldGeo, 'z', 0.45, 0.45);
    var moldMesh = new THREE.Mesh(moldGeo, this.materials.matFrameWood);
    moldMesh.position.y = 0.009;
    moldMesh.receiveShadow = true;
    this.tableGroup.add(moldMesh);

    // 5. 上面機能インレイB：打撃可動域・扇形角丸サドルレザーパッド（z ∈ [+1.38, +2.72], x ∈ [-1.72, +1.72]）＋真鍮小鋲4点
    var padShape = new THREE.Shape();
    padShape.moveTo(-1.46, 1.44);
    padShape.quadraticCurveTo(0.0, 1.30, 1.46, 1.44);
    padShape.quadraticCurveTo(1.72, 1.48, 1.72, 1.74);
    padShape.lineTo(1.66, 2.46);
    padShape.quadraticCurveTo(1.64, 2.70, 1.38, 2.72);
    padShape.quadraticCurveTo(0.0, 2.80, -1.38, 2.72);
    padShape.quadraticCurveTo(-1.64, 2.70, -1.66, 2.46);
    padShape.lineTo(-1.72, 1.74);
    padShape.quadraticCurveTo(-1.72, 1.48, -1.46, 1.44);

    var padGeo = new THREE.ExtrudeGeometry(padShape, {
      depth: 0.008,
      bevelEnabled: true,
      bevelThickness: 0.0025,
      bevelSize: 0.003,
      bevelSegments: 2,
      curveSegments: 14
    });
    padGeo.rotateX(Math.PI / 2);
    var pPos = padGeo.attributes.position;
    var pUvs = new Float32Array(pPos.count * 2);
    for (var pi = 0; pi < pPos.count; pi++) {
      var ux = clamp((pPos.getX(pi) + 1.74) / 3.48, 0.0, 1.0);
      var vz = clamp((pPos.getZ(pi) - 1.32) / 1.48, 0.0, 1.0);
      pUvs[pi * 2] = ux;
      pUvs[pi * 2 + 1] = 1.0 - vz;
    }
    padGeo.setAttribute('uv', new THREE.BufferAttribute(pUvs, 2));
    var padMesh = new THREE.Mesh(padGeo, this.materials.matSaddleLeather);
    padMesh.position.y = 0.0105;
    padMesh.receiveShadow = true;
    this.tableGroup.add(padMesh);

    var tackGeo = new THREE.SphereGeometry(0.026, 12, 10);
    var tackCoords = [[-1.50, 1.58], [1.50, 1.58], [-1.46, 2.56], [1.46, 2.56]];
    for (var tk = 0; tk < tackCoords.length; tk++) {
      var tack = new THREE.Mesh(tackGeo, this.materials.matHammeredBrass);
      tack.position.set(tackCoords[tk][0], 0.014, tackCoords[tk][1]);
      tack.scale.y = 0.52;
      this.tableGroup.add(tack);
    }

    // 6. 個別切石ブロック積みの反発壁（全38ブロック：奥11・手前11・左8・右8、物理内面座標を厳密保持）
    this.buildSegmentedSandstoneWalls();

    // 7. 右奥の角型指物（さしもの）仕切り付き収穫木箱（茶かご誤認を完全解消）
    this.buildRectangularHarvestCrate();
  };

  KorokoroApp.prototype.buildSegmentedSandstoneWalls = function () {
    var THREE = window.THREE;
    var blockGeos = [];
    var blockIdx = 0;

    function addCutStoneBlock(w, d, hBase, cx, cz) {
      var hVar = (seededRand(blockIdx, 601) - 0.5) * 0.028; // ±0.014m
      var yawVar = (seededRand(blockIdx, 613) - 0.5) * 0.024; // ±0.012 rad
      var tone = 0.88 + seededRand(blockIdx, 619) * 0.24; // 明度係数 0.88〜1.12
      var warmShift = (seededRand(blockIdx, 631) - 0.5) * 0.05;
      blockIdx++;

      var h = hBase + hVar;
      var bevel = 0.026;
      var shape = createRoundedRectShape(THREE, w - bevel * 1.8, d - bevel * 1.8, 0.045);
      var geo = new THREE.ExtrudeGeometry(shape, {
        depth: h - bevel,
        bevelEnabled: true,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 2,
        curveSegments: 6
      });
      geo.rotateX(-Math.PI / 2);
      // ワールド寸法に応じた均一UVスケーリング（上面と側面でテクスチャが伸びない）
      assignBoxProjectedUVs(geo, 'x', 0.95, 0.95);
      geo.rotateY(yawVar);
      geo.translate(cx, bevel * 0.85, cz);
      setGeometryUniformVertexColor(THREE, geo, tone + warmShift, tone, tone - warmShift * 0.6);
      blockGeos.push(geo);
    }

    // 奥壁11個（内面 z = -4.15, 奥行 0.46 -> 中心 z = -4.38, 各幅 0.92, 隙間 0.018 -> 全幅 10.30m）
    var backPitch = 0.92 + 0.018;
    var backStartX = -5.0 * backPitch;
    for (var bx = 0; bx < 11; bx++) {
      addCutStoneBlock(0.92, 0.46, 0.46, backStartX + bx * backPitch, -4.38);
    }

    // 手前壁11個（内面 z = +4.05, 奥行 0.42 -> 中心 z = +4.26, 視界を妨げない基準高さ 0.35m）
    for (var fx = 0; fx < 11; fx++) {
      addCutStoneBlock(0.92, 0.42, 0.35, backStartX + fx * backPitch, 4.26);
    }

    // 左右壁各8個（内面 x = ±5.15, 幅 0.46 -> 中心 x = ±5.38, 各奥行 1.01, 隙間 0.018 -> 全長 8.206m）
    var sidePitch = 1.01 + 0.018;
    var sideStartZ = -0.05 - 3.5 * sidePitch;
    for (var sz = 0; sz < 8; sz++) {
      var cz = sideStartZ + sz * sidePitch;
      addCutStoneBlock(0.46, 1.01, 0.44, -5.38, cz);
      addCutStoneBlock(0.46, 1.01, 0.44, 5.38, cz);
    }

    var mergedWallsGeo = mergeBufferGeometries(THREE, blockGeos);
    var wallsMesh = new THREE.Mesh(mergedWallsGeo, this.materials.matSandstoneWall);
    wallsMesh.castShadow = true;
    wallsMesh.receiveShadow = true;
    this.tableGroup.add(wallsMesh);

    // ブロック間の目地底を締める濃灰褐色モルタル芯材（0x2a231c）
    var mortarSpecs = [
      { w: 10.32, d: 0.34, h: 0.38, x: 0.0,   z: -4.38 },
      { w: 10.32, d: 0.30, h: 0.28, x: 0.0,   z: 4.26 },
      { w: 0.34,  d: 8.24, h: 0.36, x: -5.38, z: -0.05 },
      { w: 0.34,  d: 8.24, h: 0.36, x: 5.38,  z: -0.05 }
    ];
    for (var ms = 0; ms < mortarSpecs.length; ms++) {
      var sp = mortarSpecs[ms];
      var mg = new THREE.BoxGeometry(sp.w, sp.h, sp.d);
      var mm = new THREE.Mesh(mg, this.materials.matMortarDark);
      mm.position.set(sp.x, sp.h * 0.5, sp.z);
      mm.receiveShadow = true;
      this.tableGroup.add(mm);
    }

    // 四隅を留める隅石ピラー4基＋槌目真鍮キャップ（壁四隅の接合を美しく納める）
    var quoinShape = createRoundedRectShape(THREE, 0.46, 0.46, 0.08);
    var quoinGeo = new THREE.ExtrudeGeometry(quoinShape, {
      depth: 0.46,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.025,
      bevelSegments: 2
    });
    quoinGeo.rotateX(-Math.PI / 2);
    assignBoxProjectedUVs(quoinGeo, 'x', 0.95, 0.95);
    var capStudGeo = new THREE.SphereGeometry(0.11, 16, 12);

    var wallCorners = [
      { x: -5.38, z: -4.38, sy: 1.0 },
      { x: 5.38,  z: -4.38, sy: 1.0 },
      { x: -5.38, z: 4.26,  sy: 0.80 },
      { x: 5.38,  z: 4.26,  sy: 0.80 }
    ];
    for (var wc = 0; wc < wallCorners.length; wc++) {
      var wcp = wallCorners[wc];
      var qm = new THREE.Mesh(quoinGeo, this.materials.matSandstonePlain);
      qm.position.set(wcp.x, 0.01, wcp.z);
      qm.scale.y = wcp.sy;
      qm.castShadow = true;
      qm.receiveShadow = true;
      this.tableGroup.add(qm);

      var brassCap = new THREE.Mesh(capStudGeo, this.materials.matHammeredBrass);
      brassCap.position.set(wcp.x, 0.50 * wcp.sy, wcp.z);
      brassCap.scale.y = 0.48;
      brassCap.castShadow = true;
      this.tableGroup.add(brassCap);
    }

    // 四辺の壁内側際の濃い乗算接地AO影
    var aoBack = this.createAOMesh(10.8, 0.95, 0.003, 0.82);
    aoBack.position.set(0, 0.003, -4.18);
    this.tableGroup.add(aoBack);

    var aoFront = this.createAOMesh(10.8, 0.90, 0.003, 0.78);
    aoFront.position.set(0, 0.003, 4.08);
    this.tableGroup.add(aoFront);

    var aoLeft = this.createAOMesh(0.95, 8.8, 0.003, 0.82);
    aoLeft.position.set(-5.18, 0.003, -0.05);
    this.tableGroup.add(aoLeft);

    var aoRight = this.createAOMesh(0.95, 8.8, 0.003, 0.80);
    aoRight.position.set(5.18, 0.003, -0.05);
    this.tableGroup.add(aoRight);
  };

  /**
   * 右奥 (4.30, 0.0, -3.32) の角型指物（さしもの）仕切り付き収穫木箱
   * 外寸: 幅 1.24m × 奥行 0.92m × 高さ 0.30m, 板厚 0.06m, 中央仕切り桟＋左右真鍮取っ手環
   */
  KorokoroApp.prototype.buildRectangularHarvestCrate = function () {
    var THREE = window.THREE;
    this.harvestCrateGroup = new THREE.Group();
    this.harvestCrateGroup.position.set(4.30, 0.0, -3.32);

    var W = 1.24;
    var D = 0.92;
    var H = 0.30;
    var T = 0.06;

    function makeBoard(bw, bd, bh, longAxis) {
      var bs = createRoundedRectShape(THREE, bw, bd, 0.015);
      var bg = new THREE.ExtrudeGeometry(bs, {
        depth: bh,
        bevelEnabled: true,
        bevelThickness: 0.008,
        bevelSize: 0.008,
        bevelSegments: 2
      });
      bg.rotateX(-Math.PI / 2);
      assignBoxProjectedUVs(bg, longAxis, 0.85, 0.85);
      return bg;
    }

    // 底板（暗色内張り付きの落ち着きある箱底）
    var floorMesh = new THREE.Mesh(makeBoard(W - 0.04, D - 0.04, 0.045, 'x'), this.materials.matBasketInnerShadow);
    floorMesh.position.y = 0.005;
    floorMesh.receiveShadow = true;
    this.harvestCrateGroup.add(floorMesh);

    // 前後側板2枚
    var fbGeo = makeBoard(W, T, H, 'x');
    var backWall = new THREE.Mesh(fbGeo, this.materials.matFrameWood);
    backWall.position.set(0, 0.008, -(D - T) * 0.5);
    backWall.castShadow = true;
    backWall.receiveShadow = true;
    this.harvestCrateGroup.add(backWall);

    var frontWall = new THREE.Mesh(fbGeo, this.materials.matFrameWood);
    frontWall.position.set(0, 0.008, (D - T) * 0.5);
    frontWall.castShadow = true;
    frontWall.receiveShadow = true;
    this.harvestCrateGroup.add(frontWall);

    // 左右側板2枚
    var lrGeo = makeBoard(T, D - T * 1.8, H, 'z');
    var leftWall = new THREE.Mesh(lrGeo, this.materials.matFrameWood);
    leftWall.position.set(-(W - T) * 0.5, 0.008, 0);
    leftWall.castShadow = true;
    leftWall.receiveShadow = true;
    this.harvestCrateGroup.add(leftWall);

    var rightWall = new THREE.Mesh(lrGeo, this.materials.matFrameWood);
    rightWall.position.set((W - T) * 0.5, 0.008, 0);
    rightWall.castShadow = true;
    rightWall.receiveShadow = true;
    this.harvestCrateGroup.add(rightWall);

    // 中央仕切り桟
    var divider = new THREE.Mesh(makeBoard(0.046, D - T * 1.9, 0.22, 'z'), this.materials.matFrameWood);
    divider.position.set(0, 0.02, 0);
    divider.castShadow = true;
    divider.receiveShadow = true;
    this.harvestCrateGroup.add(divider);

    // 四隅の真鍮ちぎり留め飾り＋左右側面の真鍮取っ手環
    var handleRingGeo = new THREE.TorusGeometry(0.088, 0.018, 12, 24);
    var mountPlateGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.018, 14);
    mountPlateGeo.rotateZ(Math.PI * 0.5);

    for (var s = -1; s <= 1; s += 2) {
      var plate = new THREE.Mesh(mountPlateGeo, this.materials.matHammeredBrass);
      plate.position.set(s * (W * 0.5 + 0.012), 0.18, 0);
      this.harvestCrateGroup.add(plate);

      var ring = new THREE.Mesh(handleRingGeo, this.materials.matHammeredBrass);
      ring.position.set(s * (W * 0.5 + 0.028), 0.14, 0);
      ring.rotation.y = Math.PI * 0.5;
      ring.rotation.x = s * 0.22;
      ring.castShadow = true;
      this.harvestCrateGroup.add(ring);
    }

    var crateAO = this.createAOMesh(1.68, 1.36, 0.004, 0.85);
    this.harvestCrateGroup.add(crateAO);
    this.tableGroup.add(this.harvestCrateGroup);
  };

  /**
   * 開始画面（0秒）から色とりどりの玉の山と待機列が見える立体供給機構：
   * 肉厚無垢U字供給樋 ＋ S字傾斜2本平行真鍮レール（待機玉5球） ＋ 八角スリット木製ホッパー籠（予備玉9球）
   */
  KorokoroApp.prototype.buildHopperAndSupplyRails = function () {
    var THREE = window.THREE;

    // 1. 中央供給樋（x = 0.0, z = -1.82 .. -1.06, 肉厚0.065mの無垢材U字断面 ExtrudeGeometry）
    this.chuteGroup = new THREE.Group();
    this.chuteGroup.position.set(0.0, 0.02, -1.44);

    var rOut = 0.33;
    var rIn = 0.265; // 肉厚 0.065m
    var uShape = new THREE.Shape();
    var arcSegs = 22;
    // 下半分のU字断面（角度 π .. 2π）
    for (var i = 0; i <= arcSegs; i++) {
      var a = Math.PI + (i / arcSegs) * Math.PI;
      var px = Math.cos(a) * rOut;
      var py = Math.sin(a) * rOut;
      if (i === 0) uShape.moveTo(px, py);
      else uShape.lineTo(px, py);
    }
    uShape.lineTo(rOut, 0.06);
    uShape.quadraticCurveTo(rOut, 0.09, (rOut + rIn) * 0.5, 0.09);
    uShape.quadraticCurveTo(rIn, 0.09, rIn, 0.06);
    for (var j = arcSegs; j >= 0; j--) {
      var b = Math.PI + (j / arcSegs) * Math.PI;
      uShape.lineTo(Math.cos(b) * rIn, Math.sin(b) * rIn);
    }
    uShape.lineTo(-rIn, 0.06);
    uShape.quadraticCurveTo(-rIn, 0.09, -(rOut + rIn) * 0.5, 0.09);
    uShape.quadraticCurveTo(-rOut, 0.09, -rOut, 0.06);
    uShape.closePath();

    var chuteLen = 0.76;
    var troughGeo = new THREE.ExtrudeGeometry(uShape, {
      depth: chuteLen,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2
    });
    troughGeo.translate(0, 0, -chuteLen * 0.5);
    assignBoxProjectedUVs(troughGeo, 'z', 0.85, 0.85);

    var troughMesh = new THREE.Mesh(troughGeo, this.materials.matFrameWood);
    troughMesh.position.set(0, 0.36, 0);
    troughMesh.castShadow = true;
    troughMesh.receiveShadow = true;
    this.chuteGroup.add(troughMesh);

    // 石と木の受け台（クレードル）
    var cradleGeo = new THREE.BoxGeometry(0.56, 0.14, 0.64);
    var cradleStone = new THREE.Mesh(cradleGeo, this.materials.matSandstonePlain);
    cradleStone.position.set(0, 0.05, -0.02);
    cradleStone.castShadow = true;
    cradleStone.receiveShadow = true;
    this.chuteGroup.add(cradleStone);

    // 真鍮アーチ口金2基
    var archGeo = new THREE.TorusGeometry(0.345, 0.036, 14, 28, Math.PI);
    var archFront = new THREE.Mesh(archGeo, this.materials.matHammeredBrass);
    archFront.position.set(0, 0.34, 0.34);
    archFront.castShadow = true;
    this.chuteGroup.add(archFront);

    var archBack = new THREE.Mesh(archGeo, this.materials.matHammeredBrass);
    archBack.position.set(0, 0.37, -0.34);
    archBack.castShadow = true;
    this.chuteGroup.add(archBack);

    var chuteAO = this.createAOMesh(1.05, 1.24, 0.004, 0.82);
    this.chuteGroup.add(chuteAO);
    this.tableGroup.add(this.chuteGroup);

    // 2. S字傾斜待機ガイドレール（2本平行の真鍮丸棒レール：ホッパー下端から中央供給樋入口へ滑らかに接続）
    // 5球（半径0.245m）が互いに重ならず接して並ぶ弧長（約2.38m）を確保しつつ全かご・ボウル・祝祭皿と干渉ゼロの曲線
    this.supplyRailCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(1.24, 0.90, -2.18),
      new THREE.Vector3(1.42, 0.78, -2.56),
      new THREE.Vector3(0.86, 0.65, -2.54),
      new THREE.Vector3(0.24, 0.50, -2.22),
      new THREE.Vector3(0.00, 0.37, -1.76)
    ]);

    var railSampleN = 36;
    var leftPts = [];
    var rightPts = [];
    var halfGauge = 0.15; // レール間隔 0.30m
    for (var rs = 0; rs <= railSampleN; rs++) {
      var rt = rs / railSampleN;
      var cPt = this.supplyRailCurve.getPoint(rt);
      var tan = this.supplyRailCurve.getTangent(rt);
      var hLen = Math.hypot(tan.x, tan.z) || 1.0;
      var nx = -tan.z / hLen;
      var nz = tan.x / hLen;
      leftPts.push(new THREE.Vector3(cPt.x - nx * halfGauge, cPt.y, cPt.z - nz * halfGauge));
      rightPts.push(new THREE.Vector3(cPt.x + nx * halfGauge, cPt.y, cPt.z + nz * halfGauge));
    }

    var leftRailGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(leftPts), 36, 0.015, 10, false);
    var rightRailGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rightPts), 36, 0.015, 10, false);
    var leftRailMesh = new THREE.Mesh(leftRailGeo, this.materials.matHammeredBrass);
    var rightRailMesh = new THREE.Mesh(rightRailGeo, this.materials.matHammeredBrass);
    leftRailMesh.castShadow = true;
    rightRailMesh.castShadow = true;
    this.tableGroup.add(leftRailMesh);
    this.tableGroup.add(rightRailMesh);

    // レールを支える3本のろくろ木製支柱＋真鍮横ヨーク受け金具
    var pillarTs = [0.22, 0.54, 0.80];
    var yokeGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.34, 10);
    yokeGeo.rotateZ(Math.PI * 0.5);

    for (var pi = 0; pi < pillarTs.length; pi++) {
      var ptT = pillarTs[pi];
      var pPos = this.supplyRailCurve.getPoint(ptT);
      var pTan = this.supplyRailCurve.getTangent(ptT);
      var pYaw = Math.atan2(pTan.x, pTan.z);
      var pH = pPos.y - 0.02;

      var pilPts = [
        new THREE.Vector2(0.001, 0.0),
        new THREE.Vector2(0.085, 0.0),
        new THREE.Vector2(0.062, 0.08),
        new THREE.Vector2(0.048, pH * 0.55),
        new THREE.Vector2(0.064, pH * 0.88),
        new THREE.Vector2(0.052, pH),
        new THREE.Vector2(0.001, pH)
      ];
      var pillar = new THREE.Mesh(new THREE.LatheGeometry(pilPts, 16), this.materials.matFrameWood);
      pillar.position.set(pPos.x, 0.0, pPos.z);
      pillar.castShadow = true;
      pillar.receiveShadow = true;
      this.tableGroup.add(pillar);

      var yoke = new THREE.Mesh(yokeGeo, this.materials.matHammeredBrass);
      yoke.position.set(pPos.x, pPos.y - 0.015, pPos.z);
      yoke.rotation.y = pYaw;
      yoke.castShadow = true;
      this.tableGroup.add(yoke);

      var pAO = this.createAOMesh(0.42, 0.42, 0.003, 0.78);
      pAO.position.set(pPos.x, 0.003, pPos.z);
      this.tableGroup.add(pAO);
    }

    // 3. 木製スリットホッパー（玉溜め塔：x = +1.16, y = 0.94..1.46, z = -2.24）
    this.hopperGroup = new THREE.Group();
    this.hopperGroup.position.set(1.16, 0.0, -2.24);
    this.tableGroup.add(this.hopperGroup);

    // 4本の木製脚柱＋下段貫枠
    var hLegGeo = new THREE.CylinderGeometry(0.042, 0.052, 0.96, 12);
    for (var hl = 0; hl < 4; hl++) {
      var la = (hl / 4) * Math.PI * 2.0 + Math.PI * 0.25;
      var legM = new THREE.Mesh(hLegGeo, this.materials.matFrameWood);
      legM.position.set(Math.cos(la) * 0.23, 0.48, Math.sin(la) * 0.23);
      legM.rotation.z = Math.cos(la) * 0.06;
      legM.rotation.x = -Math.sin(la) * 0.06;
      legM.castShadow = true;
      legM.receiveShadow = true;
      this.hopperGroup.add(legM);
    }
    var hopperAO = this.createAOMesh(0.96, 0.96, 0.003, 0.85);
    this.hopperGroup.add(hopperAO);

    // ホッパー底面ロート受け皿（y = 0.90..0.96, 底径 0.48m）
    var funnelPts = [
      new THREE.Vector2(0.001, 0.88),
      new THREE.Vector2(0.18, 0.88),
      new THREE.Vector2(0.25, 0.95),
      new THREE.Vector2(0.22, 0.96),
      new THREE.Vector2(0.001, 0.92)
    ];
    var funnelMesh = new THREE.Mesh(new THREE.LatheGeometry(funnelPts, 16), this.materials.matFrameWood);
    funnelMesh.castShadow = true;
    funnelMesh.receiveShadow = true;
    this.hopperGroup.add(funnelMesh);

    // 12本の縦木桟（スリット隙間から内部の艶漆玉の山がくっきり透けて見える構造）
    var slatShape = createRoundedRectShape(THREE, 0.044, 0.028, 0.008);
    var slatGeo = new THREE.ExtrudeGeometry(slatShape, { depth: 0.54, bevelEnabled: false });
    slatGeo.rotateX(-Math.PI / 2);
    assignBoxProjectedUVs(slatGeo, 'y', 1.2, 1.2);

    var rBot = 0.245; // 底径 ~0.49m
    var rTop = 0.345; // 口径 ~0.69m
    var tiltAng = Math.atan2(rTop - rBot, 0.52);

    for (var sl = 0; sl < 12; sl++) {
      var sa = (sl / 12) * Math.PI * 2.0;
      var slatWrap = new THREE.Group();
      slatWrap.rotation.y = -sa;
      var slat = new THREE.Mesh(slatGeo, this.materials.matFrameWood);
      slat.position.set(rBot, 0.94, 0);
      slat.rotation.z = -tiltAng;
      slat.castShadow = true;
      slat.receiveShadow = true;
      slatWrap.add(slat);
      this.hopperGroup.add(slatWrap);
    }

    // 上下の槌目真鍮タガ（フープバンド2本）
    var lowerHoop = new THREE.Mesh(new THREE.TorusGeometry(rBot + 0.016, 0.018, 10, 28), this.materials.matHammeredBrass);
    lowerHoop.rotation.x = Math.PI * 0.5;
    lowerHoop.position.y = 0.97;
    lowerHoop.castShadow = true;
    this.hopperGroup.add(lowerHoop);

    var upperHoop = new THREE.Mesh(new THREE.TorusGeometry(rTop + 0.014, 0.020, 10, 32), this.materials.matHammeredBrass);
    upperHoop.rotation.x = Math.PI * 0.5;
    upperHoop.position.y = 1.45;
    upperHoop.castShadow = true;
    this.hopperGroup.add(upperHoop);

    // 4. 待機レール上の待機玉メッシュ（最大5球、半径0.245m）の初期化
    this.queueBallMeshes = [];
    for (var q = 0; q < 5; q++) {
      var qm = new THREE.Mesh(this.queueBallGeo, this.materials.matBallRed);
      qm.castShadow = true;
      qm.receiveShadow = true;
      this.tableGroup.add(qm);
      this.queueBallMeshes.push(qm);
    }

    // 5. スリットホッパー内部にピラミッド状に積まれた予備玉の山（9球：下段3・中段4・上段冠2）
    var hopperSlots = [
      // 下段3球 (y = 1.04)
      { x: 0.115,  y: 1.04, z: 0.02 },
      { x: -0.075, y: 1.04, z: 0.105 },
      { x: -0.065, y: 1.04, z: -0.105 },
      // 中段4球 (y = 1.24)
      { x: 0.155,  y: 1.23, z: 0.115 },
      { x: -0.145, y: 1.23, z: 0.125 },
      { x: -0.135, y: 1.23, z: -0.135 },
      { x: 0.145,  y: 1.23, z: -0.125 },
      // 上部開口から顔を出す冠2球 (y = 1.42)
      { x: -0.085, y: 1.41, z: 0.035 },
      { x: 0.095,  y: 1.42, z: -0.035 }
    ];
    this.hopperBallMeshes = [];
    for (var hb = 0; hb < hopperSlots.length; hb++) {
      var hs = hopperSlots[hb];
      var hm = new THREE.Mesh(this.hopperBallGeo, this.materials.matBallRed);
      hm.position.set(hs.x, hs.y, hs.z);
      hm.castShadow = true;
      hm.receiveShadow = true;
      this.hopperGroup.add(hm);
      this.hopperBallMeshes.push(hm);
    }
  };

  /**
   * 残り未仕分け必要数（＋次段階リザーブ）に応じた待機レール5球＆ホッパー9球の表示・色・転がりアニメ同期
   */
  KorokoroApp.prototype.syncSupplyQueueVisuals = function (dt) {
    if (!this.supplyRailCurve || this.queueBallMeshes.length === 0) return;

    if (this.queueSlideOffset > 0) {
      this.queueSlideOffset = Math.max(0.0, this.queueSlideOffset - dt / 0.35);
    }

    var totalCap = 0;
    var totalStored = 0;
    for (var i = 0; i < this.sim.baskets.length; i++) {
      totalCap += this.sim.baskets[i].capacity;
      totalStored += this.sim.baskets[i].storedBalls.length;
    }
    var playableOnTable = 0;
    for (var a = 0; a < this.sim.activeBalls.length; a++) {
      if (this.sim.activeBalls[a].canBeStruck) playableOnTable++;
    }

    var stageRemaining = Math.max(0, totalCap - totalStored - playableOnTable);
    // 第1・第2段階では次段階の予備玉リザーブを加算し、開始0秒時点でレール5球＋ホッパー9球＝14球が満杯で見え、
    // 1球スポーンするごとに1球ずつ減少、最終第3段階では最後の一球で0まで空になる設計
    var stageReserve = this.sim.stage === 1 ? 7 : (this.sim.stage === 2 ? 3 : 0);
    var totalSupplyVisible = clamp(stageRemaining + stageReserve, 0, 14);

    var railVisibleCount = Math.min(5, totalSupplyVisible);
    var hopperVisibleCount = Math.max(0, totalSupplyVisible - 5);

    var stage1Palette = ['red', 'blue'];
    var multiPalette = ['red', 'blue', 'green'];
    var railPalette = this.sim.stage === 1 ? stage1Palette : multiPalette;
    // スポーン回数に連動して色列が1つずつ前へ進む
    var colorShift = this.sim.nextBallId;

    // S字レール上の5球（t = 0.88 が樋入口直前の先頭球、t = 0.08 がホッパー出口側の5球目）
    // レール間隔0.30m (半幅0.15m) 上に乗る球(半径0.245m)の中心高さオフセット = sqrt(0.245^2 - 0.15^2) = 0.194m
    var rideHeight = 0.198;
    var slotStepT = 0.20;

    for (var q = 0; q < 5; q++) {
      var qMesh = this.queueBallMeshes[q];
      if (q >= railVisibleCount) {
        qMesh.visible = false;
        continue;
      }
      qMesh.visible = true;
      var colId = railPalette[(colorShift + q) % railPalette.length];
      qMesh.material = this.getBallMaterial(colId);

      // queueSlideOffset (1.0 -> 0.0) で1スロット奥から手前へ滑らかに転がり降りる
      var effSlot = q + this.queueSlideOffset;
      var curveT = clamp(0.89 - effSlot * slotStepT, 0.03, 0.96);
      var pt = this.supplyRailCurve.getPoint(curveT);
      qMesh.position.set(pt.x, pt.y + rideHeight, pt.z);
      qMesh.rotation.x = -curveT * 9.5;
      qMesh.rotation.z = curveT * 4.2;
    }

    // ホッパー内の予備玉9球（赤・青・緑の艶漆玉の山、第1段階では赤・青中心＋奥に次段階の緑が覗く）
    var hopperPalette = this.sim.stage === 1 ? ['red', 'blue', 'red', 'blue', 'green', 'red', 'blue', 'green', 'red'] : multiPalette;
    for (var h = 0; h < this.hopperBallMeshes.length; h++) {
      var hMesh = this.hopperBallMeshes[h];
      if (h >= hopperVisibleCount) {
        hMesh.visible = false;
        continue;
      }
      hMesh.visible = true;
      var hCol = hopperPalette[(colorShift + h) % hopperPalette.length];
      hMesh.material = this.getBallMaterial(hCol);
    }
  };

  /**
   * 蓄積種別B：中央奥の槌目真鍮「共鳴ボウル」と脇の「祝祭結晶皿」＋カスケード光輪
   */
  KorokoroApp.prototype.buildResonanceBowlAndRails = function () {
    var THREE = window.THREE;
    var bx = this.sim.resonanceBowl.x;
    var bz = this.sim.resonanceBowl.z;

    this.bowlGroup = new THREE.Group();
    this.bowlGroup.position.set(bx, 0, bz);

    var baseGeo = new THREE.CylinderGeometry(0.58, 0.66, 0.18, 32);
    var baseMesh = new THREE.Mesh(baseGeo, this.materials.matSandstonePlain);
    baseMesh.position.y = 0.09;
    baseMesh.castShadow = true;
    baseMesh.receiveShadow = true;
    this.bowlGroup.add(baseMesh);

    var bowlPts = [
      new THREE.Vector2(0.001, 0.18),
      new THREE.Vector2(0.32, 0.18),
      new THREE.Vector2(0.24, 0.28),
      new THREE.Vector2(0.56, 0.52),
      new THREE.Vector2(0.62, 0.72),
      new THREE.Vector2(0.55, 0.74),
      new THREE.Vector2(0.47, 0.50),
      new THREE.Vector2(0.28, 0.34),
      new THREE.Vector2(0.001, 0.33)
    ];
    var bowlGeo = new THREE.LatheGeometry(bowlPts, 36);
    this.brassBowlMesh = new THREE.Mesh(bowlGeo, this.materials.matHammeredBrass);
    this.brassBowlMesh.castShadow = true;
    this.brassBowlMesh.receiveShadow = true;
    this.bowlGroup.add(this.brassBowlMesh);

    var bowlAO = this.createAOMesh(1.75, 1.75, 0.004, 0.88);
    this.bowlGroup.add(bowlAO);
    this.tableGroup.add(this.bowlGroup);

    this.crystalDishGroup = new THREE.Group();
    this.crystalDishGroup.position.set(bx + 1.38, 0, bz - 0.12);
    var dishPts = [
      new THREE.Vector2(0.001, 0.02),
      new THREE.Vector2(0.44, 0.02),
      new THREE.Vector2(0.58, 0.24),
      new THREE.Vector2(0.52, 0.26),
      new THREE.Vector2(0.38, 0.09),
      new THREE.Vector2(0.001, 0.08)
    ];
    var dishMesh = new THREE.Mesh(new THREE.LatheGeometry(dishPts, 32), this.materials.matHammeredBrass);
    dishMesh.castShadow = true;
    dishMesh.receiveShadow = true;
    this.crystalDishGroup.add(dishMesh);
    this.crystalDishGroup.add(this.createAOMesh(1.42, 1.42, 0.004, 0.82));
    this.tableGroup.add(this.crystalDishGroup);

    var ringGeo = new THREE.RingGeometry(0.55, 0.76, 48);
    ringGeo.rotateX(-Math.PI / 2);
    this.materials.matCascadeWave = this.materials.matAimDewPearl.clone();
    this.cascadeWaveMesh = new THREE.Mesh(ringGeo, this.materials.matCascadeWave);
    this.cascadeWaveMesh.position.set(bx, 0.04, bz);
    this.cascadeWaveMesh.visible = false;
    this.tableGroup.add(this.cascadeWaveMesh);
  };

  /**
   * 13物理ノードをCatmullRomCurve3で補間する長手48リング×円周24分割の滑らかなしなり棒＋
   * 籐巻き飾り帯4箇所＋関節屈曲の立体縫製作業手袋（帆布＋スエード当て革＋リブカフス＋真鍮ボタン）
   */
  KorokoroApp.prototype.buildFlexibleRodAndHands = function () {
    var THREE = window.THREE;
    var rings = 48;
    var radialSegs = 24;
    this.rodRings = rings;
    this.rodRadialSegs = radialSegs;

    this.rodCurvePts = [];
    for (var n = 0; n < this.sim.rod.nodes.length; n++) {
      this.rodCurvePts.push(new THREE.Vector3(0, 0.30, 2.22));
    }
    this.rodSpline = new THREE.CatmullRomCurve3(this.rodCurvePts, false, 'centripetal', 0.5);
    this._tmpSplinePt = new THREE.Vector3();
    this._tmpSplinePrev = new THREE.Vector3();
    this._tmpSplineNext = new THREE.Vector3();

    var vertCount = rings * (radialSegs + 1);
    var positions = new Float32Array(vertCount * 3);
    var normals = new Float32Array(vertCount * 3);
    var uvs = new Float32Array(vertCount * 2);
    var indices = [];

    for (var i = 0; i < rings; i++) {
      var u = i / (rings - 1);
      for (var j = 0; j <= radialSegs; j++) {
        var v = j / radialSegs;
        var idx2 = (i * (radialSegs + 1) + j) * 2;
        uvs[idx2] = u;
        uvs[idx2 + 1] = v;
      }
    }

    for (var ri = 0; ri < rings - 1; ri++) {
      for (var rj = 0; rj < radialSegs; rj++) {
        var a = ri * (radialSegs + 1) + rj;
        var b = (ri + 1) * (radialSegs + 1) + rj;
        var c = (ri + 1) * (radialSegs + 1) + (rj + 1);
        var d = ri * (radialSegs + 1) + (rj + 1);
        indices.push(a, b, d, b, c, d);
      }
    }

    this.rodGeo = new THREE.BufferGeometry();
    this.rodGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.rodGeo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    this.rodGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.rodGeo.setIndex(indices);

    this.rodMesh = new THREE.Mesh(this.rodGeo, this.materials.matBambooRubberRod);
    this.rodMesh.castShadow = true;
    this.rodMesh.receiveShadow = true;
    this.scene.add(this.rodMesh);

    // 棒の中央ゴムグリップ両端 (u = 0.33, 0.67) と手元寄り (u = 0.16, 0.84) の立体籐巻き・革巻き飾り帯4箇所
    var rWrap = this.sim.rod.rodRadius * 1.18;
    var wrapPts = [
      new THREE.Vector2(rWrap * 0.90, -0.032),
      new THREE.Vector2(rWrap * 1.04, -0.022),
      new THREE.Vector2(rWrap * 0.98, -0.008),
      new THREE.Vector2(rWrap * 1.05, 0.0),
      new THREE.Vector2(rWrap * 0.98, 0.008),
      new THREE.Vector2(rWrap * 1.04, 0.022),
      new THREE.Vector2(rWrap * 0.90, 0.032)
    ];
    var wrapGeo = new THREE.LatheGeometry(wrapPts, 20);
    wrapGeo.rotateZ(Math.PI * 0.5);

    this.rodWrapSpecs = [
      { u: 0.16, mat: this.materials.matRattanNatural },
      { u: 0.33, mat: this.materials.matSaddleLeather },
      { u: 0.67, mat: this.materials.matSaddleLeather },
      { u: 0.84, mat: this.materials.matRattanNatural }
    ];
    this.rodWrapMeshes = [];
    for (var w = 0; w < this.rodWrapSpecs.length; w++) {
      var wm = new THREE.Mesh(wrapGeo, this.rodWrapSpecs[w].mat);
      wm.castShadow = true;
      this.scene.add(wm);
      this.rodWrapMeshes.push(wm);
    }

    // 両端を握る工芸職人の立体縫製手袋（左右ペア）
    this.leftHandGroup = this.createSculptedHandGroup(-1);
    this.rightHandGroup = this.createSculptedHandGroup(1);
    this.scene.add(this.leftHandGroup);
    this.scene.add(this.rightHandGroup);

    this.leftHandAO = this.createAOMesh(1.05, 1.05, 0.012, 0.76);
    this.rightHandAO = this.createAOMesh(1.05, 1.05, 0.012, 0.76);
    this.scene.add(this.leftHandAO);
    this.scene.add(this.rightHandAO);

    var inviteGeo = new THREE.RingGeometry(0.24, 0.34, 36);
    inviteGeo.rotateX(-Math.PI / 2);
    this.materials.matInviteRing = this.materials.matAimDewPearl.clone();
    this.inviteRingMesh = new THREE.Mesh(inviteGeo, this.materials.matInviteRing);
    this.inviteRingMesh.position.set(0, 0.016, 2.22);
    this.scene.add(this.inviteRingMesh);

    this.updateFlexibleRodGeometry();
  };

  /**
   * 素の球＋浮いたカプセル感を排した工芸職人の立体縫製作業手袋（左右ペア）
   * - 段付き旋盤真鍮口金フェルール（24分割 LatheGeometry）
   * - 帆布バックシェル（matGloveCanvas）＋濃茶スエード手のひら当て革パッチ（matGloveSuede）
   * - 第1・第2関節で屈曲して真鍮口金を実際に握り込む4本指＋対向する2節親指
   * - 折り返しリブ編みの厚手布カフス（縦畝造形）＋サドルレザーベルト＋真鍮留めボタン
   */
  KorokoroApp.prototype.createSculptedHandGroup = function (sideSign) {
    var THREE = window.THREE;
    var g = new THREE.Group();

    // 1. 段付き旋盤プロファイルの槌目真鍮口金フェルール（棒軸 X 方向）
    var ferPts = [
      new THREE.Vector2(0.001, -0.17),
      new THREE.Vector2(0.118, -0.17),
      new THREE.Vector2(0.128, -0.14),
      new THREE.Vector2(0.112, -0.10),
      new THREE.Vector2(0.110, 0.09),
      new THREE.Vector2(0.126, 0.12),
      new THREE.Vector2(0.104, 0.16),
      new THREE.Vector2(0.092, 0.18)
    ];
    var ferruleGeo = new THREE.LatheGeometry(ferPts, 24);
    ferruleGeo.rotateZ(sideSign < 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
    var ferrule = new THREE.Mesh(ferruleGeo, this.materials.matHammeredBrass);
    ferrule.castShadow = true;
    ferrule.receiveShadow = true;
    g.add(ferrule);

    // 2. 手の甲〜手首へ滑らかに繋がる厚手帆布シェル＋手のひら側の濃茶スエード当て革パッチ
    var backShellShape = createRoundedRectShape(THREE, 0.30, 0.25, 0.09);
    var backShellGeo = new THREE.ExtrudeGeometry(backShellShape, {
      depth: 0.105,
      bevelEnabled: true,
      bevelThickness: 0.042,
      bevelSize: 0.038,
      bevelSegments: 4,
      curveSegments: 10
    });
    backShellGeo.rotateX(Math.PI * 0.5);
    assignBoxProjectedUVs(backShellGeo, 'z', 2.2, 2.2);

    var backShell = new THREE.Mesh(backShellGeo, this.materials.matGloveCanvas);
    backShell.position.set(sideSign * 0.02, 0.068, 0.145);
    backShell.rotation.x = -0.20;
    backShell.rotation.z = -sideSign * 0.08;
    backShell.castShadow = true;
    backShell.receiveShadow = true;
    g.add(backShell);

    // 手のひら側スエード当て革（口金を下〜手前から支える）
    var palmShape = createRoundedRectShape(THREE, 0.27, 0.22, 0.08);
    var palmGeo = new THREE.ExtrudeGeometry(palmShape, {
      depth: 0.068,
      bevelEnabled: true,
      bevelThickness: 0.028,
      bevelSize: 0.026,
      bevelSegments: 3
    });
    palmGeo.rotateX(Math.PI * 0.5);
    assignBoxProjectedUVs(palmGeo, 'z', 2.5, 2.5);

    var suedePalm = new THREE.Mesh(palmGeo, this.materials.matGloveSuede);
    suedePalm.position.set(sideSign * 0.02, -0.055, 0.085);
    suedePalm.rotation.x = 0.18;
    suedePalm.castShadow = true;
    suedePalm.receiveShadow = true;
    g.add(suedePalm);

    // 3. 第1・第2関節で屈曲して真鍮口金の上〜正面〜下側へ巻き付く4本指
    var fingerSpecs = [
      { xOff: -0.105, r0: 0.038, r1: 0.032, r2: 0.026, l1: 0.115, l2: 0.095 }, // 人差し指 / 小指
      { xOff: -0.036, r0: 0.041, r1: 0.034, r2: 0.028, l1: 0.128, l2: 0.105 },
      { xOff: 0.034,  r0: 0.040, r1: 0.033, r2: 0.027, l1: 0.124, l2: 0.100 },
      { xOff: 0.102,  r0: 0.035, r1: 0.029, r2: 0.024, l1: 0.102, l2: 0.084 }
    ];

    for (var fi = 0; fi < 4; fi++) {
      // 内側（棒中央寄り）を人差し指、外側を小指に揃える
      var specIdx = sideSign < 0 ? (3 - fi) : fi;
      var fs = fingerSpecs[specIdx];
      var fx = -0.105 + fi * 0.070 + sideSign * 0.015;

      var knucklePivot = new THREE.Group();
      knucklePivot.position.set(fx, 0.092, 0.028);
      // 基節：手甲から前方(-Z)・やや斜め上→前へ伸びて口金上側を覆う
      knucklePivot.rotation.x = -Math.PI * 0.44;

      var proxGeo = createTaperedPhalanxGeometry(THREE, fs.r0, fs.r1, fs.l1, 16);
      var proxMesh = new THREE.Mesh(proxGeo, this.materials.matGloveCanvas);
      proxMesh.castShadow = true;
      knucklePivot.add(proxMesh);

      // 第2関節（PIP〜DIP）：下・手前へ約78°屈曲して口金前面〜下面に密着
      var pipPivot = new THREE.Group();
      pipPivot.position.set(0, fs.l1 * 0.94, 0);
      pipPivot.rotation.x = -Math.PI * 0.48;

      var distGeo = createTaperedPhalanxGeometry(THREE, fs.r1, fs.r2, fs.l2, 16);
      var distMesh = new THREE.Mesh(distGeo, this.materials.matGloveCanvas);
      distMesh.castShadow = true;
      pipPivot.add(distMesh);

      // 指腹のスエード当て革チップ
      var padTip = new THREE.Mesh(new THREE.SphereGeometry(fs.r2 * 0.88, 10, 8), this.materials.matGloveSuede);
      padTip.position.set(0, fs.l2 * 0.65, -fs.r2 * 0.35);
      padTip.scale.set(0.95, 1.35, 0.55);
      pipPivot.add(padTip);

      knucklePivot.add(pipPivot);
      g.add(knucklePivot);
    }

    // 4. 対向する2節の親指（親指球の膨らみから口金の下〜手前側へ回り込んで支える）
    var thumbBase = new THREE.Group();
    thumbBase.position.set(-sideSign * 0.115, -0.015, 0.135);
    thumbBase.rotation.set(-0.55, sideSign * 0.52, sideSign * 0.48);

    var thumbProx = new THREE.Mesh(createTaperedPhalanxGeometry(THREE, 0.052, 0.042, 0.115, 16), this.materials.matGloveCanvas);
    thumbProx.castShadow = true;
    thumbBase.add(thumbProx);

    var thumbIp = new THREE.Group();
    thumbIp.position.set(0, 0.105, 0);
    thumbIp.rotation.z = -sideSign * 0.58;
    thumbIp.rotation.x = -0.32;
    var thumbDist = new THREE.Mesh(createTaperedPhalanxGeometry(THREE, 0.041, 0.033, 0.095, 16), this.materials.matGloveSuede);
    thumbDist.castShadow = true;
    thumbIp.add(thumbDist);
    thumbBase.add(thumbIp);
    g.add(thumbBase);

    // 5. 折り返しリブ編みの厚手布カフス（長手方向に18本の立体畝を持つ回転体）＋革ベルト＋真鍮留めボタン
    var cuffSegTheta = 36;
    var cuffSegH = 10;
    var cPos = [];
    var cUv = [];
    var cIdx = [];
    for (var ch = 0; ch <= cuffSegH; ch++) {
      var ht = ch / cuffSegH;
      // 手首の絞り -> 折り返しリブの厚み膨らみ -> 袖口端の丸まり
      var baseR = lerp(0.145, 0.195, smoothstep(ht / 0.65)) - (ht > 0.85 ? (ht - 0.85) * 0.18 : 0.0);
      for (var ct = 0; ct <= cuffSegTheta; ct++) {
        var u = ct / cuffSegTheta;
        var th = u * Math.PI * 2.0;
        var rib = 1.0 + 0.045 * Math.sin(th * 18.0) * Math.sin(ht * Math.PI);
        var r = baseR * rib;
        cPos.push(Math.cos(th) * r * 1.08, ht * 0.24, Math.sin(th) * r * 0.90);
        cUv.push(u * 2.0, ht);
      }
    }
    for (var cri = 0; cri < cuffSegH; cri++) {
      for (var cti = 0; cti < cuffSegTheta; cti++) {
        var a = cri * (cuffSegTheta + 1) + cti;
        var b = (cri + 1) * (cuffSegTheta + 1) + cti;
        var d = cri * (cuffSegTheta + 1) + (cti + 1);
        var e = (cri + 1) * (cuffSegTheta + 1) + (cti + 1);
        cIdx.push(a, d, b, d, e, b);
      }
    }
    // 袖口奥の塞ぎキャップ
    var cuffGeo = new THREE.BufferGeometry();
    cuffGeo.setAttribute('position', new THREE.Float32BufferAttribute(cPos, 3));
    cuffGeo.setAttribute('uv', new THREE.Float32BufferAttribute(cUv, 2));
    cuffGeo.setIndex(cIdx);
    cuffGeo.computeVertexNormals();

    var cuffGroup = new THREE.Group();
    cuffGroup.position.set(sideSign * 0.035, 0.015, 0.245);
    cuffGroup.rotation.x = Math.PI * 0.48;
    cuffGroup.rotation.z = -sideSign * 0.10;

    var cuffMesh = new THREE.Mesh(cuffGeo, this.materials.matGloveCanvas);
    cuffMesh.castShadow = true;
    cuffMesh.receiveShadow = true;
    cuffGroup.add(cuffMesh);

    var cuffCap = new THREE.Mesh(new THREE.SphereGeometry(0.165, 16, 10), this.materials.matGloveSuede);
    cuffCap.position.y = 0.22;
    cuffCap.scale.set(1.05, 0.25, 0.88);
    cuffGroup.add(cuffCap);

    // 手首のサドルレザー締めベルト＋槌目真鍮スナップ留めボタン
    var strap = new THREE.Mesh(new THREE.TorusGeometry(0.162, 0.024, 10, 28), this.materials.matSaddleLeather);
    strap.rotation.x = Math.PI * 0.5;
    strap.scale.set(1.08, 0.92, 1.0);
    strap.position.y = 0.045;
    strap.castShadow = true;
    cuffGroup.add(strap);

    var snapBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.034, 0.022, 16), this.materials.matHammeredBrass);
    snapBtn.rotation.x = Math.PI * 0.5;
    snapBtn.position.set(sideSign * 0.04, 0.048, -0.158);
    snapBtn.castShadow = true;
    cuffGroup.add(snapBtn);

    g.add(cuffGroup);
    return g;
  };

  /**
   * 毎フレーム 13物理ノードから CatmullRomCurve3 補間で48リング連続曲面しなり棒＆飾り帯＆両手姿勢を更新
   */
  KorokoroApp.prototype.updateFlexibleRodGeometry = function () {
    var nodes = this.sim.rod.nodes;
    for (var n = 0; n < nodes.length; n++) {
      this.rodCurvePts[n].set(nodes[n].x, nodes[n].y, nodes[n].z);
    }

    var rings = this.rodRings;
    var radialSegs = this.rodRadialSegs;
    var posArr = this.rodGeo.attributes.position.array;
    var normArr = this.rodGeo.attributes.normal.array;
    var pt = this._tmpSplinePt;
    var prevPt = this._tmpSplinePrev;
    var nextPt = this._tmpSplineNext;
    var eps = 1.0 / (rings - 1);

    for (var i = 0; i < rings; i++) {
      var u = i / (rings - 1);
      this.rodSpline.getPoint(u, pt);
      this.rodSpline.getPoint(Math.max(0.0, u - eps), prevPt);
      this.rodSpline.getPoint(Math.min(1.0, u + eps), nextPt);

      var tx = nextPt.x - prevPt.x;
      var tz = nextPt.z - prevPt.z;
      var tLen = Math.hypot(tx, tz) || 1.0;
      tx /= tLen;
      tz /= tLen;

      var nx = -tz;
      var nz = tx;

      var midProfile = 1.0 + 0.16 * Math.sin(u * Math.PI);
      var r = this.sim.rod.rodRadius * midProfile;

      for (var j = 0; j <= radialSegs; j++) {
        var phi = (j / radialSegs) * Math.PI * 2.0;
        var cosP = Math.cos(phi);
        var sinP = Math.sin(phi);

        var vnx = cosP * nx;
        var vny = sinP;
        var vnz = cosP * nz;

        var baseIdx = (i * (radialSegs + 1) + j) * 3;
        posArr[baseIdx] = pt.x + r * vnx;
        posArr[baseIdx + 1] = pt.y + r * vny;
        posArr[baseIdx + 2] = pt.z + r * vnz;

        normArr[baseIdx] = vnx;
        normArr[baseIdx + 1] = vny;
        normArr[baseIdx + 2] = vnz;
      }
    }

    this.rodGeo.attributes.position.needsUpdate = true;
    this.rodGeo.attributes.normal.needsUpdate = true;

    // 籐巻き・革巻き飾り帯4箇所を棒の接線方向に追従配置
    for (var w = 0; w < this.rodWrapSpecs.length; w++) {
      var wu = this.rodWrapSpecs[w].u;
      this.rodSpline.getPoint(wu, pt);
      this.rodSpline.getPoint(Math.max(0, wu - 0.02), prevPt);
      this.rodSpline.getPoint(Math.min(1, wu + 0.02), nextPt);
      var wAng = Math.atan2(nextPt.z - prevPt.z, nextPt.x - prevPt.x);
      var wScale = 1.0 + 0.16 * Math.sin(wu * Math.PI);
      var wm = this.rodWrapMeshes[w];
      wm.position.set(pt.x, pt.y, pt.z);
      wm.rotation.y = -wAng;
      wm.scale.set(1.0, wScale, wScale);
    }

    // 両端の縫製作業手袋をスプライン両端の接線角度に合わせて配置
    this.rodSpline.getPoint(0.0, pt);
    this.rodSpline.getPoint(0.05, nextPt);
    var leftAngle = Math.atan2(nextPt.z - pt.z, nextPt.x - pt.x);
    this.leftHandGroup.position.set(pt.x, pt.y, pt.z);
    this.leftHandGroup.rotation.y = -leftAngle;
    this.leftHandAO.position.set(pt.x, 0.012, pt.z + 0.12);

    this.rodSpline.getPoint(1.0, pt);
    this.rodSpline.getPoint(0.95, prevPt);
    var rightAngle = Math.atan2(pt.z - prevPt.z, pt.x - prevPt.x);
    this.rightHandGroup.position.set(pt.x, pt.y, pt.z);
    this.rightHandGroup.rotation.y = -rightAngle;
    this.rightHandAO.position.set(pt.x, 0.012, pt.z + 0.12);
  };

  KorokoroApp.prototype.buildAimDewPearls = function () {
    var THREE = window.THREE;
    this.aimPearls = [];
    var pearlGeo = new THREE.SphereGeometry(0.068, 16, 12);
    for (var i = 0; i < 4; i++) {
      var m = new THREE.Mesh(pearlGeo, this.materials.matAimDewPearl);
      m.visible = false;
      this.scene.add(m);
      this.aimPearls.push(m);
    }
  };

  /**
   * 色だけに頼らない3種異形の手編みかご造形（シルエット・縁の編み込み・取っ手・外周リブ・内部暗部ライナー・い草受け座）
   */
  KorokoroApp.prototype.createDistinctBasketAssembly = function (colorId) {
    var THREE = window.THREE;
    var holder = new THREE.Group();

    // 1. 足元の旋盤加工木製リング枠（外半径1.16m・内半径1.02m・高さ0.024m）＋渦巻きい草マット（半径1.02m）＋真鍮位置決めピン3点
    if (!this.basketGeoCache.coasterRingGeo) {
      var ringPts = [
        new THREE.Vector2(1.00, 0.001),
        new THREE.Vector2(1.16, 0.001),
        new THREE.Vector2(1.16, 0.020),
        new THREE.Vector2(1.13, 0.026),
        new THREE.Vector2(1.03, 0.026),
        new THREE.Vector2(1.01, 0.015)
      ];
      this.basketGeoCache.coasterRingGeo = new THREE.LatheGeometry(ringPts, 48);
      this.basketGeoCache.rushDiskGeo = new THREE.CylinderGeometry(1.02, 1.02, 0.014, 44);
      // CylinderGeometry上面のUVを [0..1] 極座標中心 (0.5, 0.5) に合致させて渦巻きい草模様を正確に描画
      this.basketGeoCache.pinGeo = new THREE.SphereGeometry(0.030, 12, 10);
    }

    var coasterRing = new THREE.Mesh(this.basketGeoCache.coasterRingGeo, this.materials.matFrameWood);
    coasterRing.receiveShadow = true;
    coasterRing.castShadow = true;
    holder.add(coasterRing);

    var rushMatDisk = new THREE.Mesh(this.basketGeoCache.rushDiskGeo, this.materials.matCoiledRushPad);
    rushMatDisk.position.y = 0.008;
    rushMatDisk.receiveShadow = true;
    holder.add(rushMatDisk);

    for (var kp = 0; kp < 3; kp++) {
      var pa = (kp / 3) * Math.PI * 2.0 + Math.PI * 0.5;
      var pin = new THREE.Mesh(this.basketGeoCache.pinGeo, this.materials.matHammeredBrass);
      pin.position.set(Math.cos(pa) * 1.09, 0.026, Math.sin(pa) * 1.09);
      pin.scale.y = 0.55;
      holder.add(pin);
    }

    var bodyMesh, bellMesh;
    var bellBaseY = 0.72;

    if (colorId === 'red') {
      // 【赤かご：茜染め丸胴・耳取っ手付き網代竹籠】
      // 底半径0.60m -> 胴中央(y=0.44m)で最大半径1.02mにぷっくり膨らみ -> 口縁(y=0.85m)で0.91mにすぼまる丸胴壺型
      function redProfile(theta, h) {
        var bulge = Math.sin(Math.pow(h, 0.82) * Math.PI);
        var baseR = lerp(0.60, 0.91, Math.pow(h, 0.72)) + bulge * 0.21;
        var wobble = (Math.sin(3.0 * theta + 0.6) * 0.014 + Math.cos(5.0 * theta - 0.3) * 0.005) * Math.sin(h * Math.PI);
        return {
          r: baseR + wobble,
          y: 0.03 + h * 0.82,
          thickness: 0.068
        };
      }

      if (!this.basketGeoCache.redBody) {
        this.basketGeoCache.redBody = createParametricWovenBasketGeometry(THREE, redProfile);
      }
      bodyMesh = new THREE.Mesh(this.basketGeoCache.redBody, this.materials.matBasketRed);
      bodyMesh.castShadow = true;
      bodyMesh.receiveShadow = true;
      holder.add(bodyMesh);

      // 外周面に沿う18本の立体縦竹ヒゴリブ
      var ribGeos = [];
      for (var rb = 0; rb < 18; rb++) {
        var rTh = (rb / 18) * Math.PI * 2.0;
        var rPts = [];
        for (var rs = 0; rs <= 10; rs++) {
          var rh = 0.03 + (rs / 10) * 0.93;
          var sp = redProfile(rTh, rh);
          rPts.push(new THREE.Vector3(Math.cos(rTh) * (sp.r + 0.008), sp.y, Math.sin(rTh) * (sp.r + 0.008)));
        }
        ribGeos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rPts), 12, 0.015, 6, false));
      }
      var mergedRedRibs = new THREE.Mesh(mergeBufferGeometries(THREE, ribGeos), this.materials.matBasketRed);
      mergedRedRibs.castShadow = true;
      holder.add(mergedRedRibs);

      // 口縁の太い天然籐二重巻き縁＋12箇所の藤かがり結び目
      for (var rl = 0; rl < 2; rl++) {
        var rimPts = [];
        var rOff = rl === 0 ? 0.008 : -0.024;
        var yOff = rl === 0 ? 0.845 : 0.875;
        for (var rj = 0; rj < 48; rj++) {
          var th = (rj / 48) * Math.PI * 2.0;
          var spTop = redProfile(th, 0.99);
          rimPts.push(new THREE.Vector3(Math.cos(th) * (spTop.r + rOff), yOff, Math.sin(th) * (spTop.r + rOff)));
        }
        var rimTube = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rimPts, true), 56, rl === 0 ? 0.040 : 0.032, 10, true),
          this.materials.matRattanNatural
        );
        rimTube.castShadow = true;
        holder.add(rimTube);
      }

      var knotGeo = new THREE.TorusGeometry(0.052, 0.017, 8, 14);
      for (var kn = 0; kn < 12; kn++) {
        var ka = (kn / 12) * Math.PI * 2.0;
        var kSp = redProfile(ka, 0.99);
        var knot = new THREE.Mesh(knotGeo, this.materials.matRattanNatural);
        knot.position.set(Math.cos(ka) * (kSp.r - 0.005), 0.858, Math.sin(ka) * (kSp.r - 0.005));
        knot.rotation.y = -ka + Math.PI * 0.5;
        knot.castShadow = true;
        holder.add(knot);
      }

      // 左右側面 (x = ±0.98m, y = 0.56m) の縄編み輪取っ手（耳：ループ径0.22m, Tube半径0.033m）
      for (var hs = -1; hs <= 1; hs += 2) {
        var earPts = [
          new THREE.Vector3(hs * 0.95, 0.45, -0.09),
          new THREE.Vector3(hs * 1.13, 0.49, -0.08),
          new THREE.Vector3(hs * 1.18, 0.58, 0.0),
          new THREE.Vector3(hs * 1.13, 0.66, 0.08),
          new THREE.Vector3(hs * 0.94, 0.68, 0.09)
        ];
        var earMesh = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(earPts), 20, 0.033, 10, false),
          this.materials.matRattanNatural
        );
        earMesh.castShadow = true;
        holder.add(earMesh);

        // 耳取っ手付け根のかがり留め環2個
        for (var eb = 0; eb < 2; eb++) {
          var cuff = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.015, 8, 12), this.materials.matRattanNatural);
          cuff.position.set(hs * 0.99, eb === 0 ? 0.46 : 0.67, eb === 0 ? -0.085 : 0.085);
          cuff.rotation.y = Math.PI * 0.5;
          holder.add(cuff);
        }
      }

      bellBaseY = 0.72;
      var redBellGeo = new THREE.TorusGeometry(0.985, 0.026, 12, 48);
      redBellGeo.rotateX(Math.PI * 0.5);
      bellMesh = new THREE.Mesh(redBellGeo, this.materials.matHammeredBrass);
      bellMesh.position.y = bellBaseY;
      bellMesh.castShadow = true;
      holder.add(bellMesh);

    } else if (colorId === 'blue') {
      // 【青かご：藍染め朝顔フレア・8周期波縁の横柳編み籠】
      // 締まった底半径0.54mから口縁(半径1.00m, y = 0.85 + 0.026*sin(8θ))へ大きく開く朝顔型
      function blueProfile(theta, h) {
        // 下部で堆積玉が余裕で収まるよう立ち上がりつつ、口縁へ優雅な朝顔フレアを描く
        var flareR = 0.54 + 0.22 * smoothstep(h / 0.35) + 0.24 * Math.pow(h, 1.35);
        var waveY = 0.85 + 0.026 * Math.sin(8.0 * theta);
        var yPos = 0.03 + h * lerp(0.82, waveY - 0.03, h * h);
        return {
          r: flareR,
          y: yPos,
          thickness: 0.066
        };
      }

      if (!this.basketGeoCache.blueBody) {
        this.basketGeoCache.blueBody = createParametricWovenBasketGeometry(THREE, blueProfile);
      }
      bodyMesh = new THREE.Mesh(this.basketGeoCache.blueBody, this.materials.matBasketBlue);
      bodyMesh.castShadow = true;
      bodyMesh.receiveShadow = true;
      holder.add(bodyMesh);

      // 外周の14本の太い縦芯柳（半径0.021m）
      var stakeGeos = [];
      for (var st = 0; st < 14; st++) {
        var sTh = (st / 14) * Math.PI * 2.0;
        var sPts = [];
        for (var ss = 0; ss <= 10; ss++) {
          var sh = 0.02 + (ss / 10) * 0.96;
          var bsp = blueProfile(sTh, sh);
          sPts.push(new THREE.Vector3(Math.cos(sTh) * (bsp.r + 0.010), bsp.y, Math.sin(sTh) * (bsp.r + 0.010)));
        }
        stakeGeos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(sPts), 12, 0.021, 7, false));
      }
      var mergedStakes = new THREE.Mesh(mergeBufferGeometries(THREE, stakeGeos), this.materials.matBasketBlue);
      mergedStakes.castShadow = true;
      holder.add(mergedStakes);

      // 胴中段 (y = 0.42m) の天然麻縄二重締め帯＋低い横握りループ2箇所
      var midSp = blueProfile(0, 0.47);
      for (var wb = 0; wb < 2; wb++) {
        var band = new THREE.Mesh(
          new THREE.TorusGeometry(midSp.r + 0.016, 0.025, 10, 44),
          this.materials.matRattanNatural
        );
        band.rotation.x = Math.PI * 0.5;
        band.position.y = 0.40 + wb * 0.044;
        band.castShadow = true;
        holder.add(band);
      }

      for (var gl = -1; gl <= 1; gl += 2) {
        var gripPts = [
          new THREE.Vector3(gl * (midSp.r + 0.01), 0.43, -0.17),
          new THREE.Vector3(gl * (midSp.r + 0.11), 0.45, -0.10),
          new THREE.Vector3(gl * (midSp.r + 0.13), 0.46, 0.0),
          new THREE.Vector3(gl * (midSp.r + 0.11), 0.45, 0.10),
          new THREE.Vector3(gl * (midSp.r + 0.01), 0.43, 0.17)
        ];
        var gripMesh = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(gripPts), 16, 0.027, 8, false),
          this.materials.matRattanNatural
        );
        gripMesh.castShadow = true;
        holder.add(gripMesh);
      }

      // 波打つ口縁に沿う立体三つ編みリム（64分割閉曲線 TubeGeometry）
      var waveRimPts = [];
      for (var wr = 0; wr < 64; wr++) {
        var wTh = (wr / 64) * Math.PI * 2.0;
        var wsp = blueProfile(wTh, 1.0);
        var braidMod = 0.008 * Math.sin(wTh * 24.0);
        waveRimPts.push(new THREE.Vector3(
          Math.cos(wTh) * (wsp.r - 0.018 + braidMod),
          wsp.y + 0.016,
          Math.sin(wTh) * (wsp.r - 0.018 + braidMod)
        ));
      }
      var waveRim = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(waveRimPts, true), 72, 0.048, 12, true),
        this.materials.matRattanNatural
      );
      waveRim.castShadow = true;
      holder.add(waveRim);

      bellBaseY = 0.68;
      var blueBellSp = blueProfile(0, 0.78);
      var blueBellGeo = new THREE.TorusGeometry(blueBellSp.r + 0.022, 0.026, 12, 48);
      blueBellGeo.rotateX(Math.PI * 0.5);
      bellMesh = new THREE.Mesh(blueBellGeo, this.materials.matHammeredBrass);
      bellMesh.position.y = bellBaseY;
      bellMesh.castShadow = true;
      holder.add(bellMesh);

    } else {
      // 【緑かご：翠染め角丸四角底〜円口の六つ目透かし竹籠＋深緑麻内張り】
      // 四隅 (θ = ±π/4, ±3π/4) が張り出す角丸正方形底から円口へ滑らかに遷移
      function greenProfile(theta, h) {
        var rProf = lerp(0.63, 0.95, Math.pow(h, 0.78));
        var sqFactor = 1.0 - Math.pow(1.0 - h, 1.15) * 0.095 * Math.cos(4.0 * theta);
        return {
          r: rProf * sqFactor,
          y: 0.03 + h * 0.85,
          thickness: 0.056
        };
      }

      if (!this.basketGeoCache.greenBody) {
        this.basketGeoCache.greenBody = createParametricWovenBasketGeometry(THREE, greenProfile);
      }
      bodyMesh = new THREE.Mesh(this.basketGeoCache.greenBody, this.materials.matBasketGreen);
      bodyMesh.castShadow = true;
      bodyMesh.receiveShadow = true;
      holder.add(bodyMesh);

      // 六つ目編みの内側に重ねる濃い深緑の麻布内張りメッシュ（径 × 0.935 で立体奥行きを演出）
      var linerPts = [
        new THREE.Vector2(0.001, 0.075),
        new THREE.Vector2(0.54, 0.075),
        new THREE.Vector2(0.71, 0.36),
        new THREE.Vector2(0.87, 0.81),
        new THREE.Vector2(0.85, 0.81),
        new THREE.Vector2(0.69, 0.36),
        new THREE.Vector2(0.52, 0.09),
        new THREE.Vector2(0.001, 0.09)
      ];
      var linerMesh = new THREE.Mesh(new THREE.LatheGeometry(linerPts, 36), this.materials.matGreenLinenLiner);
      linerMesh.receiveShadow = true;
      holder.add(linerMesh);

      // 四隅 (θ = ±π/4, ±3π/4) の太い竹縦補強桟（半径0.024m）＋口縁を挟む二重竹輪＋真鍮・黒檀留め具4個
      var cornerAngles = [Math.PI * 0.25, Math.PI * 0.75, -Math.PI * 0.75, -Math.PI * 0.25];
      var lugShape = createRoundedRectShape(THREE, 0.13, 0.12, 0.025);
      var lugGeo = new THREE.ExtrudeGeometry(lugShape, {
        depth: 0.09,
        bevelEnabled: true,
        bevelThickness: 0.012,
        bevelSize: 0.012,
        bevelSegments: 2
      });
      lugGeo.translate(0, 0, -0.045);

      for (var ca = 0; ca < cornerAngles.length; ca++) {
        var cAng = cornerAngles[ca];
        var cPts = [];
        for (var cs = 0; cs <= 10; cs++) {
          var ch = cs / 10;
          var gsp = greenProfile(cAng, ch);
          cPts.push(new THREE.Vector3(Math.cos(cAng) * (gsp.r + 0.016), gsp.y, Math.sin(cAng) * (gsp.r + 0.016)));
        }
        var postTube = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cPts), 14, 0.024, 8, false),
          this.materials.matRattanNatural
        );
        postTube.castShadow = true;
        holder.add(postTube);

        // 口縁を固定する真鍮・黒檀コンビ留め具（ラグ）
        var topSp = greenProfile(cAng, 1.0);
        var lugGroup = new THREE.Group();
        lugGroup.position.set(Math.cos(cAng) * (topSp.r - 0.01), 0.875, Math.sin(cAng) * (topSp.r - 0.01));
        lugGroup.rotation.y = -cAng + Math.PI * 0.5;

        var ebonyBlock = new THREE.Mesh(lugGeo, this.materials.matFrameWood);
        ebonyBlock.scale.set(0.85, 0.78, 1.0);
        ebonyBlock.castShadow = true;
        lugGroup.add(ebonyBlock);

        var brassClamp = new THREE.Mesh(lugGeo, this.materials.matHammeredBrass);
        brassClamp.scale.set(0.52, 0.86, 1.12);
        brassClamp.castShadow = true;
        lugGroup.add(brassClamp);

        holder.add(lugGroup);
      }

      // 口縁を内外から挟み込む二重竹輪
      var outerRim = new THREE.Mesh(new THREE.TorusGeometry(0.962, 0.028, 10, 48), this.materials.matRattanNatural);
      outerRim.rotation.x = Math.PI * 0.5;
      outerRim.position.y = 0.875;
      outerRim.castShadow = true;
      holder.add(outerRim);

      var innerRim = new THREE.Mesh(new THREE.TorusGeometry(0.888, 0.026, 10, 48), this.materials.matRattanNatural);
      innerRim.rotation.x = Math.PI * 0.5;
      innerRim.position.y = 0.875;
      innerRim.castShadow = true;
      holder.add(innerRim);

      bellBaseY = 0.73;
      var greenBellGeo = new THREE.TorusGeometry(0.945, 0.026, 12, 48);
      greenBellGeo.rotateX(Math.PI * 0.5);
      bellMesh = new THREE.Mesh(greenBellGeo, this.materials.matHammeredBrass);
      bellMesh.position.y = bellBaseY;
      bellMesh.castShadow = true;
      holder.add(bellMesh);
    }

    // 2. 全かご共通の内部暗部シャドウライナー（かご底を濃く引き締め、入った鏡面漆玉を鮮やかに浮かび上がらせる）
    var shadowLinerPts = [
      new THREE.Vector2(0.001, 0.092),
      new THREE.Vector2(0.49, 0.092),
      new THREE.Vector2(0.62, 0.28),
      new THREE.Vector2(0.70, 0.46)
    ];
    var shadowLiner = new THREE.Mesh(
      new THREE.LatheGeometry(shadowLinerPts, 32),
      this.materials.matBasketInnerShadow
    );
    shadowLiner.receiveShadow = true;
    holder.add(shadowLiner);

    // 内底乗算AOディスク
    var innerBottomAO = this.createAOMesh(1.08, 1.08, 0.096, 0.92);
    holder.add(innerBottomAO);

    // 外底の濃い乗算接地AO影
    var outerAO = this.createAOMesh(2.55, 2.55, 0.004, 0.88);
    holder.add(outerAO);

    return {
      holder: holder,
      bodyMesh: bodyMesh,
      bellMesh: bellMesh,
      bellBaseY: bellBaseY
    };
  };

  /**
   * 段階に応じた3種異形かご＆真鍮象嵌共鳴レール＆供給樋傾斜の生成・同期
   */
  KorokoroApp.prototype.syncStageBaskets = function () {
    var THREE = window.THREE;
    var oldKeys = Object.keys(this.basketVisuals);
    for (var i = 0; i < oldKeys.length; i++) {
      this.scene.remove(this.basketVisuals[oldKeys[i]].group);
    }
    this.basketVisuals = {};
    if (this.railsGroup) {
      this.scene.remove(this.railsGroup);
    }
    this.railsGroup = new THREE.Group();
    this.scene.add(this.railsGroup);

    for (var b = 0; b < this.sim.baskets.length; b++) {
      var bk = this.sim.baskets[b];
      var grp = new THREE.Group();
      grp.position.set(bk.x, 0, bk.z);

      var built = this.createDistinctBasketAssembly(bk.colorId);
      grp.add(built.holder);

      var storedGroup = new THREE.Group();
      grp.add(storedGroup);

      // かごから中央真鍮ボウルへ伸びるテーブル上の真鍮象嵌（インレイ）共鳴導波レール
      var dxRail = this.sim.resonanceBowl.x - bk.x;
      var dzRail = this.sim.resonanceBowl.z - bk.z;
      var distTotal = Math.hypot(dxRail, dzRail);
      var railLen = distTotal - 1.82;
      if (railLen > 0.2) {
        var railShape = createRoundedRectShape(THREE, 0.068, railLen, 0.028);
        var railGeo = new THREE.ExtrudeGeometry(railShape, { depth: 0.012, bevelEnabled: false });
        railGeo.rotateX(Math.PI / 2);
        assignBoxProjectedUVs(railGeo, 'z', 1.2, 1.2);
        var railMesh = new THREE.Mesh(railGeo, this.materials.matHammeredBrass);
        var dirX = dxRail / distTotal;
        var dirZ = dzRail / distTotal;
        railMesh.position.set(
          bk.x + dirX * (1.16 + railLen * 0.5),
          0.015,
          bk.z + dirZ * (1.16 + railLen * 0.5)
        );
        railMesh.rotation.y = Math.atan2(dirX, dirZ);
        this.railsGroup.add(railMesh);
      }

      this.scene.add(grp);
      this.basketVisuals[bk.id] = {
        group: grp,
        bodyMesh: built.bodyMesh,
        bellMesh: built.bellMesh,
        bellBaseY: built.bellBaseY,
        storedGroup: storedGroup,
        renderedStoredCount: 0,
        appearScale: this.elapsedTime === 0 ? 1.0 : 0.08
      };
    }

    if (this.chuteGroup) {
      this.chuteGroup.rotation.x = this.sim.stage >= 3 ? 0.14 : 0.04;
    }
    this.syncSupplyQueueVisuals(0);
  };

  KorokoroApp.prototype.screenToTablePoint = function (clientX, clientY) {
    var rect = this.renderer.domElement.getBoundingClientRect();
    var ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    var ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera({ x: ndcX, y: ndcY }, this.camera);
    var target = new window.THREE.Vector3();
    var hit = this.raycaster.ray.intersectPlane(this.tablePlane, target);
    return hit || new window.THREE.Vector3(0, 0.30, 2.22);
  };

  KorokoroApp.prototype.bindEvents = function () {
    var that = this;
    var dom = this.renderer.domElement;

    if (this.soundButton) {
      this.soundButton.addEventListener('click', function (e) {
        e.stopPropagation();
        var muted = that.sound.toggleMute();
        that.soundButton.classList.toggle('is-muted', muted);
      });
    }

    dom.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      that.sound.unlock();
      if (that.pointerState.active) return;

      var worldPt = that.screenToTablePoint(e.clientX, e.clientY);
      var rect = dom.getBoundingClientRect();
      var relY = (e.clientY - rect.top) / Math.max(1, rect.height);

      var nearBallId = null;
      var bestBallDist = 0.82;
      for (var i = 0; i < that.sim.activeBalls.length; i++) {
        var b = that.sim.activeBalls[i];
        if (!b.canBeStruck) continue;
        var d = Math.hypot(worldPt.x - b.x, worldPt.z - b.z);
        if (d < bestBallDist) {
          bestBallDist = d;
          nearBallId = b.id;
        }
      }

      that.pointerState.active = true;
      that.pointerState.pointerId = e.pointerId;
      that.pointerState.downTime = performance.now();
      that.pointerState.startClientX = e.clientX;
      that.pointerState.startClientY = e.clientY;
      that.pointerState.lastClientX = e.clientX;
      that.pointerState.lastClientY = e.clientY;
      that.pointerState.totalMovePx = 0;
      that.pointerState.candidateBallId = nearBallId;
      that.pointerState.hasInteractedOnce = true;

      if (relY < 0.30 && worldPt.z < -1.2 && nearBallId === null) {
        that.pointerState.mode = 'CAMERA_ORBIT';
      } else {
        that.pointerState.mode = 'ROD_DRAG';
        that.pointerState.grabWorldX = clamp(worldPt.x, -1.6, 1.6);
        that.pointerState.grabWorldZ = clamp(worldPt.z, 1.1, 2.7);
      }

      if (dom.setPointerCapture) {
        try { dom.setPointerCapture(e.pointerId); } catch (err) {}
      }
    }, { passive: false });

    dom.addEventListener('pointermove', function (e) {
      if (!that.pointerState.active || e.pointerId !== that.pointerState.pointerId) return;
      e.preventDefault();

      var moveDx = e.clientX - that.pointerState.lastClientX;
      var moveDy = e.clientY - that.pointerState.lastClientY;
      that.pointerState.lastClientX = e.clientX;
      that.pointerState.lastClientY = e.clientY;
      that.pointerState.totalMovePx += Math.hypot(moveDx, moveDy);

      if (that.pointerState.mode === 'CAMERA_ORBIT') {
        that.userOrbitAzimuth = clamp(that.userOrbitAzimuth - moveDx * 0.0045, -0.62, 0.62);
        that.userOrbitElevation = clamp(that.userOrbitElevation + moveDy * 0.016, 5.1, 9.6);
        return;
      }

      var pt = that.screenToTablePoint(e.clientX, e.clientY);
      var dx = pt.x - that.pointerState.grabWorldX;
      var dz = pt.z - that.pointerState.grabWorldZ;
      var dragMag = Math.hypot(dx, dz);

      if (dragMag > 0.04) {
        var pullDist, aimAngle;
        if (dz >= -0.06) {
          pullDist = clamp(Math.hypot(dx * 0.72, Math.max(0.02, dz)) * 0.56, 0.0, 0.96);
          aimAngle = clamp(Math.atan2(-dx, Math.max(0.24, dz)), -0.94, 0.94);
        } else {
          pullDist = clamp(Math.hypot(dx * 0.72, -dz) * 0.50, 0.0, 0.96);
          aimAngle = clamp(Math.atan2(dx, Math.max(0.24, -dz)), -0.94, 0.94);
        }
        var lateral = clamp(that.pointerState.grabWorldX / 1.5, -0.5, 0.5);
        var shiftX = clamp(that.pointerState.grabWorldX * 0.28, -0.65, 0.65);
        that.sim.rod.setDragInput(pullDist, aimAngle, lateral, shiftX);
      }
    }, { passive: false });

    function finishPointer(e) {
      if (!that.pointerState.active || (e && e.pointerId !== undefined && e.pointerId !== that.pointerState.pointerId)) {
        return;
      }
      var elapsed = performance.now() - that.pointerState.downTime;
      var wasShortTap = that.pointerState.totalMovePx < 14 && elapsed < 320;

      if (that.pointerState.mode === 'ROD_DRAG') {
        if (wasShortTap) {
          that.sim.rod.release();
          var nudged = that.sim.nudgeBallToStrikeZone(that.pointerState.candidateBallId || undefined);
          if (nudged) {
            that.sound.playBallStrike(1.6);
          }
        } else if (that.sim.rod.isDragging) {
          var energy = that.sim.rod.getNormalizedBendEnergy();
          that.sim.rod.release();
          if (energy > 0.04) {
            that.sound.playRodSnap(energy);
          }
        }
      }

      that.pointerState.active = false;
      that.pointerState.pointerId = null;
      that.pointerState.mode = 'NONE';
    }

    dom.addEventListener('pointerup', finishPointer);
    dom.addEventListener('pointercancel', finishPointer);

    window.addEventListener('resize', function () {
      that.onResize();
    });
  };

  KorokoroApp.prototype.onResize = function () {
    this.width = Math.max(320, this.container.clientWidth || window.innerWidth);
    this.height = Math.max(240, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(this.width, this.height);
  };

  KorokoroApp.prototype.processSimEvents = function () {
    var events = this.sim.consumeEvents();
    for (var i = 0; i < events.length; i++) {
      var ev = events[i];
      var p = ev.payload;
      if (ev.type === 'stage_setup') {
        this.syncStageBaskets();
        this.syncHarvestedBalls();
      } else if (ev.type === 'ball_spawned') {
        // 待機レール上の玉列が0.35秒かけて1球分前へ転がり降りる視覚アニメーション
        this.queueSlideOffset = 1.0;
      } else if (ev.type === 'rod_struck_ball') {
        this.sound.playBallStrike(p.launchSpeed);
        this.spawnImpactSparks(p.contactX, 0.30, p.contactZ, 4);
      } else if (ev.type === 'ball_wall_bounce') {
        this.sound.playWallBounce(p.isFrontWall);
        this.spawnImpactSparks(p.x, 0.28, p.z, 5);
      } else if (ev.type === 'ball_captured') {
        this.sound.playBasketCapture(p.chainStreak);
      } else if (ev.type === 'amber_bead_accumulated') {
        this.sound.playAmberBeadClink(p.bowlCount);
        this.spawnTravelingAmberArc(p.sourceBasketX, p.sourceBasketZ);
      } else if (ev.type === 'resonance_cascade_triggered') {
        this.sound.playResonanceCascade();
      } else if (ev.type === 'wrong_basket_repelled') {
        this.sound.playWrongBasketRepel();
      } else if (ev.type === 'stage_completed') {
        this.sound.playStageClear();
      }
    }
  };

  KorokoroApp.prototype.spawnImpactSparks = function (x, y, z, count) {
    var THREE = window.THREE;
    var geo = new THREE.SphereGeometry(0.048, 10, 8);
    for (var i = 0; i < count; i++) {
      var m = new THREE.Mesh(geo, this.materials.matAimDewPearl);
      m.position.set(x, y, z);
      var ang = (i / count) * Math.PI * 2 + Math.random() * 0.6;
      var spd = 1.1 + Math.random() * 1.4;
      this.scene.add(m);
      this.pulseParticles.push({
        mesh: m,
        vx: Math.cos(ang) * spd,
        vy: 1.4 + Math.random() * 1.2,
        vz: Math.sin(ang) * spd,
        life: 0.38
      });
    }
  };

  KorokoroApp.prototype.spawnTravelingAmberArc = function (srcX, srcZ) {
    var m = new window.THREE.Mesh(this.beadGeo, this.materials.matAmberBead);
    m.position.set(srcX, 0.85, srcZ);
    m.castShadow = true;
    this.scene.add(m);
    this.travelingBeadArcs.push({
      mesh: m,
      sx: srcX,
      sz: srcZ,
      tx: this.sim.resonanceBowl.x,
      tz: this.sim.resonanceBowl.z,
      progress: 0.0
    });
  };

  // 角型仕切り付き収穫木箱（左区画・右区画）へのクリア済みボール整列堆積
  KorokoroApp.prototype.syncHarvestedBalls = function () {
    while (this.harvestBallMeshes.length < this.sim.harvestedBalls.length && this.harvestBallMeshes.length < 28) {
      var idx = this.harvestBallMeshes.length;
      var rec = this.sim.harvestedBalls[idx];
      var m = new window.THREE.Mesh(this.ballGeo, this.getBallMaterial(rec.colorId));
      m.scale.set(0.56, 0.56, 0.56);

      var compartment = (idx % 2 === 0) ? -1 : 1;
      var compIdx = Math.floor(idx / 2);
      var layer = Math.floor(compIdx / 4);
      var cell = compIdx % 4;
      var col = cell % 2;
      var row = Math.floor(cell / 2);

      var localX = compartment * (0.28 + (col - 0.5) * 0.24) + (layer % 2) * 0.03;
      var localZ = (row - 0.5) * 0.34 + (layer % 2) * 0.04;
      var localY = 0.19 + layer * 0.24;

      m.position.set(
        this.harvestCrateGroup.position.x + localX,
        localY,
        this.harvestCrateGroup.position.z + localZ
      );
      m.castShadow = true;
      m.receiveShadow = true;
      this.scene.add(m);
      this.harvestBallMeshes.push(m);
    }
  };

  KorokoroApp.prototype.updateVisuals = function (dt) {
    var THREE = window.THREE;
    this.elapsedTime += dt;

    // 水面UV流動スクロール
    if (this.waterTexSet) {
      this.waterTexSet.map.offset.x = (this.elapsedTime * 0.038) % 1;
      this.waterTexSet.bumpMap.offset.x = (this.elapsedTime * 0.048) % 1;
      this.waterTexSet.bumpMap.offset.y = Math.sin(this.elapsedTime * 0.35) * 0.025;
    }

    // 木漏れ日ゴボ枝葉のそよ風揺らぎ
    if (this.goboGroup) {
      this.goboGroup.position.x = Math.sin(this.elapsedTime * 0.85) * 0.09;
      this.goboGroup.position.z = Math.cos(this.elapsedTime * 0.65) * 0.06;
    }

    // 初回操作前のやさしい誘導波紋リング
    if (!this.pointerState.hasInteractedOnce && !this.sim.rod.isDragging) {
      var pulse = 0.5 + 0.5 * Math.sin(this.elapsedTime * 3.2);
      this.inviteRingMesh.visible = true;
      var s = 0.85 + pulse * 0.65;
      this.inviteRingMesh.scale.set(s, s, 1);
    } else {
      this.inviteRingMesh.visible = false;
    }

    // 1. 48リングスプラインしなり棒＆作業手袋の同期
    this.updateFlexibleRodGeometry();
    if (this.sim.rodResonanceBoostTimer > 0) {
      var boostPulse = 0.25 + 0.20 * Math.sin(this.elapsedTime * 8.0);
      this.materials.matBambooRubberRod.emissive.setHex(0x6e4200);
      this.materials.matBambooRubberRod.emissiveIntensity = boostPulse;
    } else {
      this.materials.matBambooRubberRod.emissive.setHex(0x000000);
      this.materials.matBambooRubberRod.emissiveIntensity = 0.0;
    }

    // 2. 待機レール＆木製ホッパー内の玉列同期
    this.syncSupplyQueueVisuals(dt);

    // 3. ドラッグ中の球体光滴プレビュー（矢印記号なし）
    if (this.sim.rod.isDragging && this.sim.rod.pullDistance > 0.05) {
      var apex = this.sim.rod.nodes[6];
      var fx = Math.sin(this.sim.rod.aimAngle);
      var fz = -Math.cos(this.sim.rod.aimAngle);
      var reach = 0.75 + this.sim.rod.pullDistance * 2.8;
      for (var p = 0; p < this.aimPearls.length; p++) {
        var frac = (p + 1) / (this.aimPearls.length + 0.4);
        var pearl = this.aimPearls[p];
        pearl.visible = true;
        pearl.position.set(
          apex.x + fx * reach * frac,
          0.26 + Math.sin(frac * Math.PI) * (0.18 + this.sim.rod.pullDistance * 0.35),
          apex.z + fz * reach * frac
        );
        var pScale = 1.12 - frac * 0.42;
        pearl.scale.set(pScale, pScale, pScale);
      }
    } else {
      for (var hp = 0; hp < this.aimPearls.length; hp++) {
        this.aimPearls[hp].visible = false;
      }
    }

    // 4. アクティブ漆玉＆高さ連動の乗算接地AO影
    var seenIds = {};
    for (var b = 0; b < this.sim.activeBalls.length; b++) {
      var ball = this.sim.activeBalls[b];
      seenIds[ball.id] = true;
      var entry = this.activeBallMeshes[ball.id];
      if (!entry) {
        var mesh = new THREE.Mesh(this.ballGeo, this.getBallMaterial(ball.colorId));
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        var ao = this.createAOMesh(0.84, 0.84, 0.012, 0.90, true);
        this.scene.add(mesh);
        this.scene.add(ao);
        entry = { mesh: mesh, ao: ao };
        this.activeBallMeshes[ball.id] = entry;
      }
      entry.mesh.position.set(ball.x, ball.y, ball.z);
      entry.mesh.rotation.x += ball.spinX * dt;
      entry.mesh.rotation.z += ball.spinZ * dt;

      var hAbove = Math.max(0, ball.y - ball.radius);
      var aoScale = clamp(0.86 - hAbove * 0.24, 0.30, 0.86);
      var aoIntensity = clamp(0.90 - hAbove * 0.55, 0.22, 0.90);
      entry.ao.position.set(ball.x, 0.012, ball.z);
      entry.ao.scale.set(aoScale, 1, aoScale);
      entry.ao.material.opacity = aoIntensity;
    }

    var activeKeys = Object.keys(this.activeBallMeshes);
    for (var ak = 0; ak < activeKeys.length; ak++) {
      var kId = activeKeys[ak];
      if (!seenIds[kId]) {
        this.scene.remove(this.activeBallMeshes[kId].mesh);
        this.scene.remove(this.activeBallMeshes[kId].ao);
        entry = this.activeBallMeshes[kId];
        if (entry && entry.ao && entry.ao.material) entry.ao.material.dispose();
        delete this.activeBallMeshes[kId];
      }
    }

    // 5. 蓄積種別A：3種異形かごの弾みアニメと内部堆積ボール同期
    for (var bi = 0; bi < this.sim.baskets.length; bi++) {
      var bk = this.sim.baskets[bi];
      var vis = this.basketVisuals[bk.id];
      if (!vis) continue;

      vis.appearScale = lerp(vis.appearScale, 1.0, Math.min(1, dt * 10));
      var bounce = Math.sin(bk.bounceAnim * Math.PI) * 0.14;
      var shake = Math.sin(bk.rejectShakeAnim * Math.PI * 5) * bk.rejectShakeAnim * 0.14;

      vis.group.position.x = bk.x + shake;
      vis.group.position.z = bk.z;
      vis.group.scale.set(
        vis.appearScale * (1.0 + bounce * 0.55),
        vis.appearScale * (1.0 - bounce * 0.35),
        vis.appearScale * (1.0 + bounce * 0.55)
      );

      if (bk.bellResonance > 0) {
        vis.bellMesh.position.y = vis.bellBaseY + Math.sin(this.elapsedTime * 38) * bk.bellResonance * 0.025;
      } else {
        vis.bellMesh.position.y = vis.bellBaseY;
      }

      while (vis.renderedStoredCount < bk.storedBalls.length) {
        var sRec = bk.storedBalls[vis.renderedStoredCount];
        var sMesh = new THREE.Mesh(this.ballGeo, this.getBallMaterial(sRec.colorId));
        sMesh.position.set(sRec.x - bk.x, sRec.y, sRec.z - bk.z);
        sMesh.rotation.set(vis.renderedStoredCount * 0.8, vis.renderedStoredCount * 1.3, 0);
        sMesh.castShadow = true;
        sMesh.receiveShadow = true;
        vis.storedGroup.add(sMesh);
        vis.renderedStoredCount += 1;
      }
    }

    // 6. 蓄積種別B：真鍮共鳴ボウル内の琥珀珠＆祝祭結晶皿の琥珀珠ストック同期
    for (var ta = this.travelingBeadArcs.length - 1; ta >= 0; ta--) {
      var arc = this.travelingBeadArcs[ta];
      arc.progress += dt * 3.2;
      if (arc.progress >= 1.0) {
        this.scene.remove(arc.mesh);
        this.travelingBeadArcs.splice(ta, 1);
      } else {
        var ap = arc.progress;
        arc.mesh.position.set(
          lerp(arc.sx, arc.tx, ap),
          0.75 + Math.sin(ap * Math.PI) * 1.15,
          lerp(arc.sz, arc.tz, ap)
        );
      }
    }

    var bowlCount = this.sim.resonanceBowl.storedBeads.length;
    while (this.bowlBeadMeshes.length > bowlCount) {
      var remM = this.bowlBeadMeshes.pop();
      this.scene.remove(remM);
    }
    while (this.bowlBeadMeshes.length < bowlCount) {
      var bd = this.sim.resonanceBowl.storedBeads[this.bowlBeadMeshes.length];
      var bm = new THREE.Mesh(this.beadGeo, this.materials.matAmberBead);
      bm.position.set(bd.x, bd.y, bd.z);
      bm.castShadow = true;
      this.scene.add(bm);
      this.bowlBeadMeshes.push(bm);
    }

    var crysCount = this.sim.resonanceBowl.crystallizedBeads.length;
    while (this.crystalBeadMeshes.length < crysCount && this.crystalBeadMeshes.length < 30) {
      var ci = this.crystalBeadMeshes.length;
      var cm = new THREE.Mesh(this.beadGeo, this.materials.matAmberBead);
      var cLayer = Math.floor(ci / 6);
      var cSlot = ci % 6;
      var cAng = (cSlot / 6) * Math.PI * 2 + cLayer * 0.6;
      var cRad = cSlot === 5 ? 0.0 : 0.23;
      cm.position.set(
        this.crystalDishGroup.position.x + Math.cos(cAng) * cRad,
        0.18 + cLayer * 0.19,
        this.crystalDishGroup.position.z + Math.sin(cAng) * cRad
      );
      cm.castShadow = true;
      this.scene.add(cm);
      this.crystalBeadMeshes.push(cm);
    }

    if (this.sim.resonanceBowl.cascadeActiveTimer > 0) {
      this.cascadeWaveMesh.visible = true;
      var wavePhase = 1.0 - (this.sim.resonanceBowl.cascadeActiveTimer / 2.6);
      var wScale = 1.0 + wavePhase * 7.5;
      this.cascadeWaveMesh.scale.set(wScale, wScale, 1);
      this.cascadeWaveMesh.material.opacity = Math.max(0, (1.0 - wavePhase) * 0.78);
    } else {
      this.cascadeWaveMesh.visible = false;
    }

    for (var pi = this.pulseParticles.length - 1; pi >= 0; pi--) {
      var pt = this.pulseParticles[pi];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.scene.remove(pt.mesh);
        this.pulseParticles.splice(pi, 1);
      } else {
        pt.vy -= 9.8 * dt;
        pt.mesh.position.x += pt.vx * dt;
        pt.mesh.position.y = Math.max(0.05, pt.mesh.position.y + pt.vy * dt);
        pt.mesh.position.z += pt.vz * dt;
        var ps = pt.life / 0.38;
        pt.mesh.scale.set(ps, ps, ps);
      }
    }

    // 7. 動的透視投影カメラの更新（基準 (0, 7.05, 8.85), 注視点 (0, 0.14, -0.62), fov 44.5° から入力連動追従）
    var pull = this.sim.rod.isDragging ? this.sim.rod.pullDistance : 0.0;
    var aim = this.sim.rod.aimAngle;

    var activeFocusX = 0.0;
    var activeFocusZ = 0.0;
    if (this.sim.activeBalls.length > 0) {
      activeFocusX = this.sim.activeBalls[0].x * 0.15;
      activeFocusZ = this.sim.activeBalls[0].z * 0.10;
    }

    var orbitRadius = this.baseOrbitRadius + pull * 1.15;
    var targetCamX = Math.sin(this.userOrbitAzimuth) * orbitRadius - Math.sin(aim) * pull * 1.55 + activeFocusX;
    var targetCamY = this.userOrbitElevation - pull * 1.28;
    var targetCamZ = Math.cos(this.userOrbitAzimuth) * orbitRadius + activeFocusZ * 0.35;

    var targetLookX = Math.sin(aim) * pull * 0.85 + activeFocusX;
    var targetLookY = 0.14;
    var targetLookZ = -0.62 - pull * 0.45 + activeFocusZ;

    var camSmooth = Math.min(1.0, dt * 7.5);
    this.camPosCurrent.x = lerp(this.camPosCurrent.x, targetCamX, camSmooth);
    this.camPosCurrent.y = lerp(this.camPosCurrent.y, targetCamY, camSmooth);
    this.camPosCurrent.z = lerp(this.camPosCurrent.z, targetCamZ, camSmooth);

    this.camLookCurrent.x = lerp(this.camLookCurrent.x, targetLookX, camSmooth);
    this.camLookCurrent.y = lerp(this.camLookCurrent.y, targetLookY, camSmooth);
    this.camLookCurrent.z = lerp(this.camLookCurrent.z, targetLookZ, camSmooth);

    var targetFov = 44.5 - pull * 3.0;
    if (Math.abs(targetFov - this.camFovCurrent) > 0.02) {
      this.camFovCurrent = lerp(this.camFovCurrent, targetFov, camSmooth);
      this.camera.fov = this.camFovCurrent;
      this.camera.updateProjectionMatrix();
    }

    this.camera.position.set(this.camPosCurrent.x, this.camPosCurrent.y, this.camPosCurrent.z);
    this.camera.lookAt(this.camLookCurrent.x, this.camLookCurrent.y, this.camLookCurrent.z);
  };

  KorokoroApp.prototype.animate = function (now) {
    this.rafId = requestAnimationFrame(this.animate);
    var dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;

    this.sim.update(dt);
    this.processSimEvents();
    this.updateVisuals(dt);
    this.renderer.render(this.scene, this.camera);
  };

  /**
   * ブラウザコンソール・自動検証用アサーション関数（インタラクティブ完了条件4 ＆ 3D仕様・性能検証）
   */
  KorokoroApp.prototype.exposeVerificationHarness = function () {
    var that = this;
    window.__verifyInteractiveStates = function () {
      var simCheck = window.TabletopSim.runDeterministicVerification();

      var baseCamPos = that.camera.position.clone();
      var baseFov = that.camera.fov;
      that.sim.rod.setDragInput(0.65, -0.55, 0, 0);
      that.updateVisuals(0.12);
      var shiftedCamPos = that.camera.position.clone();
      var shiftedFov = that.camera.fov;
      that.sim.rod.release();
      that.updateVisuals(0.12);

      var cameraMovedDist = baseCamPos.distanceTo(shiftedCamPos);
      var visibleText = (document.body.innerText || '').trim();

      var visibleQueueCount = 0;
      for (var q = 0; q < that.queueBallMeshes.length; q++) {
        if (that.queueBallMeshes[q].visible) visibleQueueCount++;
      }
      var visibleHopperCount = 0;
      for (var h = 0; h < that.hopperBallMeshes.length; h++) {
        if (that.hopperBallMeshes[h].visible) visibleHopperCount++;
      }

      var assertions = {
        allThreePlusDistinctOutcomes:
          simCheck.case1Weak.outcomeStateId === 'STATE_SHORT_STALL' &&
          simCheck.case2Match.outcomeStateId === 'STATE_MATCH_CAPTURED' &&
          simCheck.case3Overshoot.outcomeStateId === 'STATE_OVERSHOOT_WALL_REBOUND' &&
          simCheck.case4WrongDir.outcomeStateId === 'STATE_WRONG_COLOR_REPELLED',
        twoStageChainCascadeVerified:
          simCheck.cascadePropagation.crystallizedBeads === 3 &&
          simCheck.cascadePropagation.blueBasketAutoCapturedByCascade === 1 &&
          simCheck.cascadePropagation.rodBoostActive === true,
        isTruePerspectiveCameraMoving:
          that.camera.isPerspectiveCamera === true &&
          cameraMovedDist > 0.15 &&
          Math.abs(shiftedFov - baseFov) > 0.1,
        zeroTextOrNumbersInDOM: visibleText === '',
        initialSupplyPreviewReady: (visibleQueueCount + visibleHopperCount) >= 14 || that.sim.stage > 1,
        textureBuildTimeMs: Number(that.textureBuildTimeMs.toFixed(1)),
        supplyPreviewVisibleBalls: visibleQueueCount + visibleHopperCount,
        materialCountRegistered: Object.keys(that.materials).length
      };

      if (!assertions.allThreePlusDistinctOutcomes) {
        throw new Error('Outcome state branching assertion failed: ' + JSON.stringify(simCheck));
      }
      if (!assertions.twoStageChainCascadeVerified) {
        throw new Error('2-stage state propagation cascade assertion failed');
      }
      if (!assertions.isTruePerspectiveCameraMoving) {
        throw new Error('Perspective camera dynamic response assertion failed');
      }
      if (!assertions.zeroTextOrNumbersInDOM) {
        throw new Error('Wordless constraint violated, found text: ' + visibleText);
      }

      return {
        passed: true,
        assertions: assertions,
        deterministicCases: simCheck
      };
    };
  };

  return KorokoroApp;
});
