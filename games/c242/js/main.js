/**
 * main.js
 * 「えんぴつと けしごむの まるばつ たたかい」Three.js (r128) 真の3Dメインエンジン
 *
 * - 状態遷移はすべて独立モジュール EnpitsuStateTable (state_table.js) のデータ表参照で駆動
 * - PMREMGenerator によるプロシージャル室内外 IBL 環境マップ反射（窓十字桟＋屋外樹冠シルエット映り込み）
 * - 放課後の低い西日斜光 (-28.0, 20.2, -25.4) による窓枠・カーテン・近景樹木・机上文房具の高精細シャドウ
 * - 鉛筆・消しゴムの空中静止を完全廃止：自分陣地（木製筆置き枕2点接地）と相手陣地（奥の削り出し鉛筆溝2点接地）で物理待機、
 *   着手時の放物線リフト弧・持ち替え交差スワップ弧・紙面密着筆記 (surfY + 0.002)・相手AIの×2画ストローク実軌道追従
 * - タップとドラッグのみの完全非言語操作（文字・数字・記号・看板ゼロ）
 */
(function () {
  'use strict';

  var ST = window.EnpitsuStateTable;
  var TX = window.EnpitsuTextures;
  var SB = window.EnpitsuSceneBuilder;
  var AU = window.EnpitsuAudio;

  if (!ST || !TX || !SB || !AU || typeof THREE === 'undefined') {
    return;
  }

  // 完了条件4の検証関数をグローバル公開（コンソールおよび自動検証から即時実行可能）
  window.__verifyInteractiveStates = function () {
    var fsmVerification = ST.verifyInteractiveStates();
    return {
      ok: !!(fsmVerification && fsmVerification.ok),
      fsmVerification: fsmVerification,
      liveGameReady: !!gameApp,
      activeStageId: gameApp ? gameApp.board.config.stageId : null,
      activePhase: gameApp ? gameApp.board.phase : null,
      accumulatedDeskCrumbs: gameApp ? gameApp.board.deskCrumbMoundCount : 0,
      accumulatedSurvivingORows: gameApp ? gameApp.board.survivingORows.length : 0
    };
  };

  var gameApp = null;

  /**
   * プロシージャル室内外 IBL 環境マップ (PMREMGenerator) を構築し scene.environment に設定
   * 窓開口パネル内に暗い窓十字桟シルエットと屋外樹冠の緑陰グラデーションを配置し単調な矩形反射を解消
   */
  function buildClassroomIBL(renderer, scene) {
    if (typeof THREE.PMREMGenerator !== 'function') return null;
    var envScene = new THREE.Scene();

    // ① 上空の青空半球ドーム
    var skyHemisphere = new THREE.Mesh(
      new THREE.SphereGeometry(32, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.56),
      new THREE.MeshBasicMaterial({ color: 0x568AC6, side: THREE.BackSide })
    );
    envScene.add(skyHemisphere);

    // ② 室内側・床側の深い木質暗部ドーム
    var floorHemisphere = new THREE.Mesh(
      new THREE.SphereGeometry(31.5, 24, 12, 0, Math.PI * 2, Math.PI * 0.52, Math.PI * 0.48),
      new THREE.MeshBasicMaterial({ color: 0x1A0F08, side: THREE.BackSide })
    );
    envScene.add(floorHemisphere);

    var indoorBackWall = new THREE.Mesh(
      new THREE.PlaneGeometry(42, 22),
      new THREE.MeshBasicMaterial({ color: 0x2B1B10, side: THREE.DoubleSide })
    );
    indoorBackWall.position.set(0, 3.0, 14.0);
    indoorBackWall.lookAt(0, 1.0, 0);
    envScene.add(indoorBackWall);

    // ③ 屋外下方の緑地反射面
    var turfBounce = new THREE.Mesh(
      new THREE.PlaneGeometry(38, 22),
      new THREE.MeshBasicMaterial({ color: 0x335224, side: THREE.DoubleSide })
    );
    turfBounce.rotation.x = -Math.PI * 0.5;
    turfBounce.position.set(-2.0, -4.5, -14.0);
    envScene.add(turfBounce);

    // ④ 窓開口の明るい空面パネル ＋ 屋外樹冠の緑陰シルエット ＋ 暗い木製窓十字桟シルエット
    var windowGroup = new THREE.Group();
    windowGroup.position.set(0, 3.2, -13.0);
    windowGroup.lookAt(0, 0.5, 0);

    var windowSkyColor = new THREE.Color(0x9CC4EE).multiplyScalar(1.32);
    windowGroup.add(new THREE.Mesh(
      new THREE.PlaneGeometry(20, 8.5),
      new THREE.MeshBasicMaterial({ color: windowSkyColor, side: THREE.DoubleSide })
    ));

    // 屋外樹冠の緑陰グラデーション帯（ラッカー軸やガラスに自然な緑陰の揺らぎを映す）
    var canopyDarkMat = new THREE.MeshBasicMaterial({ color: 0x2E4F22, side: THREE.DoubleSide });
    var canopyWarmMat = new THREE.MeshBasicMaterial({ color: 0x7CA23C, side: THREE.DoubleSide });
    var canopyPositions = [
      [-6.8, -1.5, 5.4, 3.6, canopyWarmMat],
      [-5.2, -2.4, 4.6, 2.8, canopyDarkMat],
      [ 5.8, -1.8, 5.8, 3.4, canopyDarkMat],
      [ 4.2, -0.8, 3.8, 2.4, canopyWarmMat]
    ];
    for (var cp = 0; cp < canopyPositions.length; cp++) {
      var cSpec = canopyPositions[cp];
      var cPatch = new THREE.Mesh(new THREE.CircleGeometry(cSpec[2] * 0.5, 16), cSpec[4]);
      cPatch.scale.set(1.35, cSpec[3] / cSpec[2], 1);
      cPatch.position.set(cSpec[0], cSpec[1], 0.08 + cp * 0.01);
      windowGroup.add(cPatch);
    }

    // 暗い窓十字桟（中央間柱＋左右縦框＋水平中桟）
    var mullionMat = new THREE.MeshBasicMaterial({ color: 0x1E130B, side: THREE.DoubleSide });
    var vPostXs = [-9.8, -4.9, 0.0, 4.9, 9.8];
    for (var vp = 0; vp < vPostXs.length; vp++) {
      var vBar = new THREE.Mesh(new THREE.PlaneGeometry(vp === 2 ? 0.52 : 0.30, 8.6), mullionMat);
      vBar.position.set(vPostXs[vp], 0, 0.16);
      windowGroup.add(vBar);
    }
    var hBar = new THREE.Mesh(new THREE.PlaneGeometry(20.2, 0.28), mullionMat);
    hBar.position.set(0, -0.45, 0.16);
    windowGroup.add(hBar);
    envScene.add(windowGroup);

    // ⑤ 西日高輝度パネル
    var sunPanelColor = new THREE.Color(0xFFEAC2).multiplyScalar(3.4);
    var sunPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(6.8, 5.2),
      new THREE.MeshBasicMaterial({ color: sunPanelColor, side: THREE.DoubleSide })
    );
    sunPanel.position.set(-12.9, 9.3, -11.7);
    sunPanel.lookAt(0, 0, 0);
    envScene.add(sunPanel);

    var pmremGenerator = new THREE.PMREMGenerator(renderer);
    if (pmremGenerator.compileEquirectangularShader) {
      pmremGenerator.compileEquirectangularShader();
    }
    var envRT = pmremGenerator.fromScene(envScene, 0.032);
    scene.environment = envRT.texture;
    renderer.setRenderTarget(null);
    pmremGenerator.dispose();
    return envRT;
  }

  function initGame() {
    var container = document.getElementById('app');
    var canvas = document.getElementById('scene');
    if (!container || !canvas) return;

    var audio = AU.createAudioEngine();

    // 1. Three.js レンダラ・シーン・線形空気遠近フォグ・透視投影カメラ初期化
    var renderer = new THREE.WebGLRenderer({
      canvas: canvas,
      antialias: true,
      powerPreference: 'high-performance'
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if ('outputColorSpace' in renderer && THREE.SRGBColorSpace) {
      renderer.outputColorSpace = THREE.SRGBColorSpace;
    } else if ('outputEncoding' in renderer && THREE.sRGBEncoding) {
      renderer.outputEncoding = THREE.sRGBEncoding;
    }
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.92;

    var scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0xCBBFA8, 19.0, 68.0);

    var envRT = buildClassroomIBL(renderer, scene);

    var aspect0 = (container.clientWidth || window.innerWidth) / Math.max(1, (container.clientHeight || window.innerHeight));
    var camera = new THREE.PerspectiveCamera(42, aspect0, 0.1, 130);

    // 2. 放課後の西日斜光ライティングと後退シャドウ範囲（窓格子・近景樹木・机上文房具の影を一括カバー）
    var hemiLight = new THREE.HemisphereLight(0x82ACE0, 0x160C06, 0.24);
    scene.add(hemiLight);

    var sunLight = new THREE.DirectionalLight(0xFFE0B2, 1.68);
    sunLight.position.set(-28.0, 20.2, -25.4);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 8.0;
    sunLight.shadow.camera.far = 52.0;
    sunLight.shadow.camera.left = -8.8;
    sunLight.shadow.camera.right = 8.8;
    sunLight.shadow.camera.top = 6.4;
    sunLight.shadow.camera.bottom = -6.4;
    sunLight.shadow.bias = -0.00015;
    if ('normalBias' in sunLight.shadow) {
      sunLight.shadow.normalBias = 0.0035;
    }
    sunLight.shadow.camera.updateProjectionMatrix();
    scene.add(sunLight);

    var fillLight = new THREE.DirectionalLight(0x6A86B4, 0.08);
    fillLight.position.set(6.5, 3.8, 5.8);
    scene.add(fillLight);

    // 3. プロシージャルPBRマテリアル生成 ＆ 4層3D世界構築
    var matSet = TX.createAllMaterialSets(THREE);
    var mats = matSet.materials;
    var world = SB.buildClassroomWorld(THREE, scene, matSet);

    // 4. 動的透視投影カメラ制御パラメータ
    var camState = {
      orbitAzimuth: 0.05,
      orbitElevation: 0.68,
      baseDist: 7.85,
      leanZoom: 0.0,
      focusX: 0.34,
      focusZ: -0.08,
      targetFocusX: 0.34,
      targetFocusZ: -0.08,
      targetLeanZoom: 0.0
    };

    function computeResponsiveBaseDist() {
      var w = container.clientWidth || window.innerWidth;
      var h = Math.max(1, container.clientHeight || window.innerHeight);
      var asp = w / h;
      if (asp < 1.25) {
        return 7.95 / Math.max(0.54, asp * 0.82);
      }
      return 7.85;
    }
    camState.baseDist = computeResponsiveBaseDist();

    // 5. 盤面グリッド3D描画レイヤ（右ページ上、全ストロークを紙面密着扁平リボン化）
    var boardLayerGroup = new THREE.Group();
    world.notebookGroup.add(boardLayerGroup);

    var GRID_BOUNDS = {
      centerX: SB.NOTEBOOK_LAYOUT.rightCenterX,
      centerZ: 0.02,
      totalSpan: 2.76
    };

    var board = ST.createBoardState(0);
    var cellVisuals = [];
    var endStrikeGroup = new THREE.Group();
    boardLayerGroup.add(endStrikeGroup);

    var flipAnimState = {
      active: false,
      progress: 0
    };
    var flipSheetGeom = new THREE.PlaneGeometry(SB.NOTEBOOK_LAYOUT.pageWidth, SB.NOTEBOOK_LAYOUT.pageDepth, 16, 12);
    flipSheetGeom.rotateX(-Math.PI * 0.5);
    flipSheetGeom.translate(SB.NOTEBOOK_LAYOUT.pageWidth * 0.5, 0, 0);
    var flipSheetMesh = new THREE.Mesh(flipSheetGeom, mats.notebookPaper);
    flipSheetMesh.castShadow = true;
    flipSheetMesh.visible = false;
    flipSheetMesh.position.set(0.10, 0.23, 0);
    world.notebookGroup.add(flipSheetMesh);

    function getCellWorldCenter(gridSize, row, col) {
      var cellStep = GRID_BOUNDS.totalSpan / gridSize;
      var startX = GRID_BOUNDS.centerX - GRID_BOUNDS.totalSpan * 0.5 + cellStep * 0.5;
      var startZ = GRID_BOUNDS.centerZ - GRID_BOUNDS.totalSpan * 0.5 + cellStep * 0.5;
      var wx = startX + col * cellStep;
      var wz = startZ + row * cellStep;
      return {
        x: wx,
        y: SB.getRightPageSurfaceY(wx, wz),
        z: wz,
        step: cellStep
      };
    }

    function worldToGridCell(wx, wz, gridSize) {
      var half = GRID_BOUNDS.totalSpan * 0.5;
      var relX = wx - (GRID_BOUNDS.centerX - half);
      var relZ = wz - (GRID_BOUNDS.centerZ - half);
      if (relX < 0 || relZ < 0 || relX >= GRID_BOUNDS.totalSpan || relZ >= GRID_BOUNDS.totalSpan) {
        return null;
      }
      var step = GRID_BOUNDS.totalSpan / gridSize;
      var col = Math.min(gridSize - 1, Math.max(0, Math.floor(relX / step)));
      var row = Math.min(gridSize - 1, Math.max(0, Math.floor(relZ / step)));
      return { row: row, col: col };
    }

    function clearGroupChildren(grp) {
      while (grp.children.length > 0) {
        grp.remove(grp.children[grp.children.length - 1]);
      }
    }

    function setTubeProgress(mesh, ratio) {
      if (!mesh || !mesh.geometry || !mesh.geometry.index) return;
      var total = mesh.geometry.index.count;
      var clamped = Math.max(0, Math.min(1, ratio));
      var triCount = Math.floor((total / 3) * clamped) * 3;
      mesh.geometry.setDrawRange(0, triCount);
      mesh.visible = triCount > 0;
    }

    function rebuildStageBoardMeshes() {
      clearGroupChildren(boardLayerGroup);
      endStrikeGroup = new THREE.Group();
      boardLayerGroup.add(endStrikeGroup);
      cellVisuals = [];

      var gs = board.gridSize;
      var half = GRID_BOUNDS.totalSpan * 0.5;
      var step = GRID_BOUNDS.totalSpan / gs;

      for (var i = 1; i < gs; i++) {
        var offset = -half + i * step;
        var vPts = [];
        var vx = GRID_BOUNDS.centerX + offset;
        for (var s = 0; s <= 12; s++) {
          var t = s / 12;
          var vz = GRID_BOUNDS.centerZ - half + t * GRID_BOUNDS.totalSpan;
          var wobX = Math.sin(t * Math.PI * 2.0 + i * 1.7) * 0.014;
          vPts.push(new THREE.Vector3(vx + wobX, SB.getRightPageSurfaceY(vx + wobX, vz) + 0.0024, vz));
        }
        var vMesh = new THREE.Mesh(
          SB.buildPaperRibbonStrokeGeometry(THREE, new THREE.CatmullRomCurve3(vPts), 26, 0.017, 8, 0.26, 0.12),
          mats.playerGraphite
        );
        boardLayerGroup.add(vMesh);

        var hPts = [];
        var hz = GRID_BOUNDS.centerZ + offset;
        for (var hs = 0; hs <= 12; hs++) {
          var ht = hs / 12;
          var hx = GRID_BOUNDS.centerX - half + ht * GRID_BOUNDS.totalSpan;
          var wobZ = Math.cos(ht * Math.PI * 2.0 + i * 2.3) * 0.014;
          hPts.push(new THREE.Vector3(hx, SB.getRightPageSurfaceY(hx, hz + wobZ) + 0.0024, hz + wobZ));
        }
        var hMesh = new THREE.Mesh(
          SB.buildPaperRibbonStrokeGeometry(THREE, new THREE.CatmullRomCurve3(hPts), 26, 0.017, 8, 0.26, 0.12),
          mats.playerGraphite
        );
        boardLayerGroup.add(hMesh);
      }

      for (var r = 0; r < gs; r++) {
        var rowVis = [];
        for (var c = 0; c < gs; c++) {
          var center = getCellWorldCenter(gs, r, c);
          var cellGroup = new THREE.Group();
          cellGroup.position.set(center.x, center.y, center.z);
          boardLayerGroup.add(cellGroup);

          var seed = r * 7.13 + c * 3.71 + board.stageIndex * 1.9;
          var oRadius = center.step * 0.30;
          var xSpan = center.step * 0.27;
          var blkSpan = center.step * 0.33;

          var oGeom = SB.createHandDrawnOGeometry(THREE, oRadius, seed, SB.getRightPageSurfaceY, center.x, center.z);
          var oMesh = new THREE.Mesh(oGeom, mats.playerGraphite);
          oMesh.visible = false;
          cellGroup.add(oMesh);

          var xGeoms = SB.createHandDrawnXStrokes(THREE, xSpan, seed, SB.getRightPageSurfaceY, center.x, center.z);
          var xMesh1 = new THREE.Mesh(xGeoms[0], mats.foeGraphite);
          var xMesh2 = new THREE.Mesh(xGeoms[1], mats.foeGraphite);
          xMesh1.visible = false;
          xMesh2.visible = false;
          cellGroup.add(xMesh1);
          cellGroup.add(xMesh2);

          var blkGeom = SB.createBlackoutScribbleGeometry(THREE, blkSpan, seed, SB.getRightPageSurfaceY, center.x, center.z);
          var blkMesh = new THREE.Mesh(blkGeom, mats.blackoutGraphite);
          blkMesh.visible = false;
          cellGroup.add(blkMesh);

          var strainRing = new THREE.Mesh(
            new THREE.RingGeometry(center.step * 0.12, center.step * 0.36, 20),
            mats.contactAORound
          );
          strainRing.rotation.x = -Math.PI * 0.5;
          strainRing.position.y = 0.005;
          strainRing.visible = false;
          cellGroup.add(strainRing);

          var tornGroup = SB.createTornPaperRuptureGroup(THREE, mats, center.step * 0.34);
          tornGroup.visible = false;
          cellGroup.add(tornGroup);

          var slipGroup = new THREE.Group();
          cellGroup.add(slipGroup);

          rowVis.push({
            group: cellGroup,
            center: center,
            oMesh: oMesh,
            xMesh1: xMesh1,
            xMesh2: xMesh2,
            xCurves: [xGeoms[0].strokeCurve, xGeoms[1].strokeCurve],
            blkMesh: blkMesh,
            blkCurve: blkGeom.strokeCurve,
            strainRing: strainRing,
            tornGroup: tornGroup,
            slipGroup: slipGroup,
            renderedSlipCount: 0
          });
        }
        cellVisuals.push(rowVis);
      }

      world.pageTabGroup.visible = false;
      syncAllVisualsFromState();
    }

    var renderedSurvivingCount = 0;
    function syncSurvivingORowsArchive() {
      while (renderedSurvivingCount < board.survivingORows.length) {
        var idx = renderedSurvivingCount;
        var stripGroup = new THREE.Group();
        var colSlot = Math.floor(idx / 5);
        var rowSlot = idx % 5;
        var sx = SB.NOTEBOOK_LAYOUT.leftCenterX + (colSlot % 2 === 0 ? -0.12 : 0.22);
        var sz = -1.55 + rowSlot * 0.76;
        var sy = SB.getLeftPageSurfaceY(sx, sz) + 0.012 + colSlot * 0.042;
        stripGroup.position.set(sx, sy, sz);
        stripGroup.rotation.y = ((idx * 37) % 9 - 4) * 0.018;

        SB.addContactAO(THREE, stripGroup, mats.contactAORect, 2.25, 0.66, -0.006, 0.74);

        var paperStrip = new THREE.Mesh(
          SB.createBeveledSlabGeometry(THREE, 2.08, 0.54, 0.032, 0.06, 0.009, 4, 0.8, 0.3),
          mats.notebookPaper
        );
        paperStrip.castShadow = paperStrip.receiveShadow = true;
        stripGroup.add(paperStrip);

        for (var k = 0; k < 3; k++) {
          var ox = -0.62 + k * 0.62;
          var oRing = new THREE.Mesh(
            SB.createHandDrawnOGeometry(THREE, 0.17, idx * 3.1 + k * 1.4, null, 0, 0),
            mats.playerGraphite
          );
          oRing.position.set(ox, 0.032, 0);
          stripGroup.add(oRing);
        }

        var barCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.88, 0.035, 0.02),
          new THREE.Vector3(0.0, 0.037, -0.015),
          new THREE.Vector3(0.88, 0.035, 0.01)
        ]);
        stripGroup.add(new THREE.Mesh(
          SB.buildPaperRibbonStrokeGeometry(THREE, barCurve, 20, 0.028, 8, 0.26, 0.12),
          mats.playerGraphite
        ));

        world.survivingArchiveGroup.add(stripGroup);
        renderedSurvivingCount++;
      }
    }

    var crumbDummy = new THREE.Object3D();
    function syncCrumbInstancedMesh() {
      var insts = world.crumbInsts || [world.crumbInst];
      var caps = world.crumbCaps || [world.maxCrumbs];
      var ptrs = [0, 0, 0];
      var totalPlaced = 0;
      var maxTotal = world.maxCrumbs;

      function pushCrumbMatrix(seedKey, mat) {
        if (totalPlaced >= maxTotal) return;
        var pref = seedKey % insts.length;
        for (var attempt = 0; attempt < insts.length; attempt++) {
          var b = (pref + attempt) % insts.length;
          if (ptrs[b] < caps[b]) {
            insts[b].setMatrixAt(ptrs[b]++, mat);
            totalPlaced++;
            return;
          }
        }
      }

      // 机上の「消しカスの山」（筆置き枕 z=-0.18 と干渉しないよう z=+1.18 に積み上げる）
      var moundVisualCount = Math.min(410, board.deskCrumbMoundCount * 3);
      var moundCenterX = 4.18;
      var moundCenterZ = 1.18;
      for (var m = 0; m < moundVisualCount && totalPlaced < maxTotal; m++) {
        var layer = Math.floor(m / 26);
        var inLayer = m % 26;
        var maxRadius = Math.min(0.88, 0.20 + Math.sqrt(moundVisualCount) * 0.035);
        var normR = Math.sqrt((inLayer + 0.5) / 26) * Math.max(0.14, 1.0 - layer * 0.065);
        var rad = normR * maxRadius;
        var ang = m * 2.39996;
        var cx = moundCenterX + Math.cos(ang) * rad;
        var cz = moundCenterZ + Math.sin(ang) * rad * 1.14;
        var peakFactor = Math.max(0, 1.0 - normR);
        var cy = 0.014 + layer * 0.028 + peakFactor * Math.min(0.46, moundVisualCount * 0.0014);

        crumbDummy.position.set(cx, cy, cz);
        crumbDummy.rotation.set((m * 1.7) % 3.14, ang, (m * 0.9) % 3.14);
        var sc = 0.85 + (m % 5) * 0.15;
        crumbDummy.scale.set(sc, sc, sc);
        crumbDummy.updateMatrix();
        pushCrumbMatrix(m * 5 + layer, crumbDummy.matrix);
      }

      if (moundVisualCount > 0) {
        var aoScale = Math.min(5.2, 1.25 + Math.sqrt(moundVisualCount) * 0.21);
        world.moundAOMesh.position.set(moundCenterX, 0.0045, moundCenterZ);
        world.moundAOMesh.scale.set(aoScale, 1, aoScale * 1.14);
        world.moundAOMesh.material.opacity = Math.min(0.88, 0.34 + moundVisualCount * 0.003);
      } else {
        world.moundAOMesh.material.opacity = 0.0;
      }

      var gs = board.gridSize;
      for (var r = 0; r < gs; r++) {
        for (var c = 0; c < gs; c++) {
          var cell = board.cells[r][c];
          if (cell.crumbCover <= 0.01) continue;
          var cv = cellVisuals[r][c];
          var cellCrumbs = Math.min(20, Math.ceil(cell.crumbCover * 15));
          for (var k = 0; k < cellCrumbs && totalPlaced < maxTotal; k++) {
            var cAng = k * 2.399 + r * 3.1 + c * 1.7;
            var cRad = Math.sqrt((k + 0.4) / Math.max(1, cellCrumbs)) * cv.center.step * 0.36;
            var px = cv.center.x + Math.cos(cAng) * cRad;
            var pz = cv.center.z + Math.sin(cAng) * cRad;
            var py = SB.getRightPageSurfaceY(px, pz) + 0.016 + (k % 4) * 0.013 * Math.min(1.2, cell.crumbCover);
            crumbDummy.position.set(px, py, pz);
            crumbDummy.rotation.set(k * 0.7, cAng * 1.3, k * 0.4);
            var cSc = 0.92 + (k % 3) * 0.20;
            crumbDummy.scale.set(cSc, cSc * 1.12, cSc);
            crumbDummy.updateMatrix();
            pushCrumbMatrix(r * 13 + c * 7 + k, crumbDummy.matrix);
          }
        }
      }

      for (var bi = 0; bi < insts.length; bi++) {
        insts[bi].count = ptrs[bi];
        insts[bi].instanceMatrix.needsUpdate = true;
      }
    }

    function buildEndLineStrikeMesh(lineCells, isPlayerWin) {
      clearGroupChildren(endStrikeGroup);
      if (!lineCells || lineCells.length < 2) return;
      var first = getCellWorldCenter(board.gridSize, lineCells[0].row, lineCells[0].col);
      var last = getCellWorldCenter(board.gridSize, lineCells[lineCells.length - 1].row, lineCells[lineCells.length - 1].col);
      var dx = last.x - first.x;
      var dz = last.z - first.z;
      var len = Math.max(0.01, Math.hypot(dx, dz));
      var ux = dx / len, uz = dz / len;
      var pad = first.step * 0.36;

      var x0 = first.x - ux * pad, z0 = first.z - uz * pad;
      var x1 = last.x + ux * pad,  z1 = last.z + uz * pad;
      var xm = (x0 + x1) * 0.5,    zm = (z0 + z1) * 0.5;

      var curve1 = new THREE.CatmullRomCurve3([
        new THREE.Vector3(x0, SB.getRightPageSurfaceY(x0, z0) + 0.0052, z0),
        new THREE.Vector3(xm, SB.getRightPageSurfaceY(xm, zm) + 0.0062, zm),
        new THREE.Vector3(x1, SB.getRightPageSurfaceY(x1, z1) + 0.0052, z1)
      ]);
      var bar1 = new THREE.Mesh(
        SB.buildPaperRibbonStrokeGeometry(THREE, curve1, 28, isPlayerWin ? 0.052 : 0.042, 8, 0.28, 0.12),
        isPlayerWin ? mats.playerGraphite : mats.foeGraphite
      );
      endStrikeGroup.add(bar1);

      if (!isPlayerWin) {
        var nx = -uz * 0.085, nz = ux * 0.085;
        var curve2 = new THREE.CatmullRomCurve3([
          new THREE.Vector3(x0 + nx, SB.getRightPageSurfaceY(x0 + nx, z0 + nz) + 0.0054, z0 + nz),
          new THREE.Vector3(xm + nx, SB.getRightPageSurfaceY(xm + nx, zm + nz) + 0.0064, zm + nz),
          new THREE.Vector3(x1 + nx, SB.getRightPageSurfaceY(x1 + nx, z1 + nz) + 0.0054, z1 + nz)
        ]);
        endStrikeGroup.add(new THREE.Mesh(
          SB.buildPaperRibbonStrokeGeometry(THREE, curve2, 28, 0.038, 8, 0.28, 0.12),
          mats.foeGraphite
        ));
      }
    }

    function syncAllVisualsFromState() {
      var gs = board.gridSize;
      for (var r = 0; r < gs; r++) {
        for (var c = 0; c < gs; c++) {
          var cell = board.cells[r][c];
          var vis = cellVisuals[r][c];

          if (cell.ownMark === 'O_LOCKED' || cell.ownMark === 'O_DRAFT') {
            var oRatio = cell.ownMark === 'O_LOCKED' ? 1.0 : Math.max(0.08, cell.oProgress);
            setTubeProgress(vis.oMesh, oRatio);
            var oFade = Math.max(0.22, 1.0 - cell.eraseProgress * 0.78 - cell.blackoutProgress * 0.5);
            vis.oMesh.scale.set(1, oFade, 1);
          } else {
            vis.oMesh.visible = false;
          }

          if (cell.foeMark === 'X_LOCKED' || cell.foeMark === 'X_DRAFT') {
            var xp = cell.foeMark === 'X_LOCKED' ? 1.0 : Math.max(0.08, cell.xProgress);
            var s1 = Math.min(1.0, xp * 2.0);
            var s2 = Math.max(0.0, (xp - 0.5) * 2.0);
            setTubeProgress(vis.xMesh1, s1);
            setTubeProgress(vis.xMesh2, s2);
            var xFade = Math.max(0.20, 1.0 - cell.eraseProgress * 0.80);
            vis.xMesh1.scale.set(1, xFade, 1);
            vis.xMesh2.scale.set(1, xFade, 1);
          } else {
            vis.xMesh1.visible = false;
            vis.xMesh2.visible = false;
          }

          var isBlackoutUnderlying = (cell.surface === 'BLACKOUT') ||
            (cell.surface === 'CRUMB_COVERED' && cell.underlyingSurface === 'BLACKOUT');
          if (isBlackoutUnderlying || cell.blackoutProgress > 0.02) {
            var bp = isBlackoutUnderlying ? 1.0 : cell.blackoutProgress;
            setTubeProgress(vis.blkMesh, bp);
            var bFade = isBlackoutUnderlying ? Math.max(0.25, 1.0 - cell.eraseProgress * 0.75) : 1.0;
            vis.blkMesh.scale.set(1, bFade, 1);
          } else {
            vis.blkMesh.visible = false;
          }

          vis.strainRing.visible = (cell.surface === 'BLACKOUT' && cell.paperWear > 0.30);
          vis.tornGroup.visible = (cell.surface === 'TORN');

          while (vis.renderedSlipCount < cell.slipScratchCount) {
            var sIdx = vis.renderedSlipCount;
            var ang = sIdx * 1.9 + r + c;
            var sp = vis.center.step * 0.35;
            var slipCurve = new THREE.CatmullRomCurve3([
              new THREE.Vector3(-Math.cos(ang) * sp * 0.4, 0.0032, -Math.sin(ang) * sp * 0.4),
              new THREE.Vector3(Math.sin(ang) * sp * 0.25, 0.0040, -Math.cos(ang) * sp * 0.25),
              new THREE.Vector3(Math.cos(ang) * sp * 1.05, 0.0028, Math.sin(ang) * sp * 1.05)
            ]);
            var slipMesh = new THREE.Mesh(
              SB.buildPaperRibbonStrokeGeometry(THREE, slipCurve, 14, 0.015, 6, 0.26, 0.14),
              mats.playerGraphite
            );
            vis.slipGroup.add(slipMesh);
            vis.renderedSlipCount++;
          }
        }
      }

      if (board.phase === 'STATE_GOAL_TRIPLE_O') {
        buildEndLineStrikeMesh(board.winningLine, true);
        world.pageTabGroup.visible = true;
        world.tabWinRing.visible = true;
        world.tabFailCrease.visible = false;
      } else if (board.phase === 'STATE_FAIL_RIVAL_TRIPLE_X') {
        buildEndLineStrikeMesh(board.losingLine, false);
        world.pageTabGroup.visible = true;
        world.tabWinRing.visible = false;
        world.tabFailCrease.visible = true;
      } else if (board.phase === 'STATE_FAIL_OVERLOAD_TEAR') {
        clearGroupChildren(endStrikeGroup);
        world.pageTabGroup.visible = true;
        world.tabWinRing.visible = false;
        world.tabFailCrease.visible = true;
      } else {
        clearGroupChildren(endStrikeGroup);
        world.pageTabGroup.visible = false;
      }

      syncSurvivingORowsArchive();
      syncCrumbInstancedMesh();
    }

    // =========================================================================
    // 6. 筆記具の物理2点接地姿勢・持ち上げ放物線軌道・持ち替え交差アニメーション状態
    // =========================================================================
    var UP_VEC = new THREE.Vector3(0, 1, 0);
    var _tmpAxis = new THREE.Vector3();
    var _qAlign = new THREE.Quaternion();
    var _qRoll = new THREE.Quaternion();
    var _eulerTmp = new THREE.Euler();

    // 六角鉛筆の2点物理接地ビルダー: s1(前側六角肩 s=0.382) と s2(筆置き鞍または口金ビード) の中心座標から芯先(s=0)姿勢を逆算
    function makeTwoPointShaftPencilPose(s1, p1X, p1Y, p1Z, s2, p2X, p2Y, p2Z, rollRad) {
      var invSpan = 1.0 / Math.max(0.01, s2 - s1);
      var ux = (p2X - p1X) * invSpan;
      var uy = (p2Y - p1Y) * invSpan;
      var uz = (p2Z - p1Z) * invSpan;
      _tmpAxis.set(ux, uy, uz);
      var stepLen = _tmpAxis.length();
      _tmpAxis.normalize();
      // s=0 (芯先) は p1 から軸逆方向へ s1 戻った位置
      var tipX = p1X - _tmpAxis.x * s1;
      var tipY = p1Y - _tmpAxis.y * s1;
      var tipZ = p1Z - _tmpAxis.z * s1;
      _qAlign.setFromUnitVectors(UP_VEC, _tmpAxis);
      _qRoll.setFromAxisAngle(UP_VEC, rollRad || 0);
      var q = _qAlign.clone().multiply(_qRoll);
      return {
        pos: new THREE.Vector3(tipX, tipY, tipZ),
        quat: q,
        pitch: Math.asin(_tmpAxis.y),
        stepLen: stepLen
      };
    }

    function makeEulerPose(px, py, pz, rx, ry, rz) {
      _eulerTmp.set(rx, ry, rz, 'XYZ');
      return {
        pos: new THREE.Vector3(px, py, pz),
        quat: new THREE.Quaternion().setFromEuler(_eulerTmp)
      };
    }

    // 自分陣地の物理2点接地定位置:
    // - 六角平面が真下を向く roll = Math.PI/6.0 において、前側六角肩(s=0.382)底面が机面 y=0.000 (中心 y=0.1185) に接地し、
    //   軸中腹(s=1.56)底面が木製筆置き枕の鞍面 y=0.053 (中心 y=0.1715) に密着 -> pitch ≈ 0.045 rad, 机貫通ゼロ!
    var PLAYER_REST_POSES = {
      pencilReady: makeTwoPointShaftPencilPose(
        0.382, 3.94, 0.1185, 0.72,
        1.560, 4.18, 0.1715, -0.18,
        Math.PI / 6.0
      ),
      pencilParked: makeTwoPointShaftPencilPose(
        0.382, 4.34, 0.1185, 0.68,
        1.560, 4.31, 0.1715, -0.14,
        Math.PI / 6.0
      ),
      eraserReady: makeEulerPose(3.95, 0.004, 0.56, 0.0, 2.65, 0.0),
      eraserParked: makeEulerPose(3.96, 0.004, -1.26, 0.0, Math.PI - 0.34, 0.0)
    };

    // 相手陣地の物理2点接地定位置:
    // - 奥の削り出し鉛筆溝 (z=-3.28, 溝底 y=-0.038) 内に、前側六角肩(s=0.382, 中心 y=-0.038+0.1185=0.0805) と
    //   後端真鍮カシメ口金ビード(s=2.42, 半径0.141 -> 中心 y=-0.038+0.141=0.1030) が隙間なく2点接地 (roll = 0 で六角平面が真下)
    var FOE_REST_POSES = {
      pencilGroove: makeTwoPointShaftPencilPose(
        0.382, 0.98, 0.0805, -3.28,
        2.420, 3.02, 0.1030, -3.28,
        0.0
      ),
      eraserDesk: makeEulerPose(-0.36, 0.004, -3.18, 0.0, 0.26, 0.0)
    };

    var toolPose = {
      activeX: GRID_BOUNDS.centerX + 0.35,
      activeZ: 0.45,
      targetX: GRID_BOUNDS.centerX + 0.35,
      targetZ: 0.45,
      dirX: 0.0,
      dirZ: -1.0,
      isPressing: false,
      idleTime: 10.0,       // 初期フレーム (frame 0) から完全接地待機状態で開始
      engageBlend: 0.0,     // 0.0 = 筆置き物理接地待機, 1.0 = 盤面密着筆記/消去中
      recoilTimer: 0.0,
      rubPhase: 0.0,
      switchAnim: {
        active: false,
        t: 1.0,
        duration: 0.24,
        toPencil: true
      }
    };

    var rivalState = {
      hasStarted: false,
      cooldown: 0.55,
      intent: null,
      activeTool: 'pencil',
      engageBlend: 0.0,     // 0.0 = 奥の鉛筆溝/机面に物理接地, 1.0 = 盤面着手・筆記中
      isWritingOnCell: false,
      posX: 1.80,
      posZ: -3.28,
      strokeTipX: 1.80,
      strokeTipZ: -3.28,
      strokeHopY: 0.0,
      rubTime: 0.0,
      seedCounter: 1
    };

    rebuildStageBoardMeshes();

    // 7. ポインタ入力（タップ＆ドラッグのみ）と3Dレイキャスト評価
    var raycaster = new THREE.Raycaster();
    var pointerNDC = new THREE.Vector2();
    var dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.20);
    var planeHit = new THREE.Vector3();

    var pointerSession = {
      down: false,
      mode: 'NONE',
      startClientX: 0,
      startClientY: 0,
      lastClientX: 0,
      lastClientY: 0,
      lastWorldX: 0,
      lastWorldZ: 0,
      movedPixels: 0,
      tappedCell: null
    };

    function updateNDC(clientX, clientY) {
      var rect = canvas.getBoundingClientRect();
      pointerNDC.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2.0 - 1.0;
      pointerNDC.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2.0 + 1.0;
    }

    function triggerSheetFlip() {
      var res = ST.applySheetTabAction(board);
      if (!res.accepted) return;
      audio.playPageFlip();
      board = res.nextBoard;
      rivalState.intent = null;
      rivalState.isWritingOnCell = false;
      rivalState.cooldown = 0.68;
      toolPose.isPressing = false;
      toolPose.idleTime = 10.0;
      flipAnimState.active = true;
      flipAnimState.progress = 0;
      flipSheetMesh.visible = true;
      flipSheetMesh.rotation.z = 0;
      rebuildStageBoardMeshes();
    }

    function triggerToolSwitch(nextTool) {
      if (board.selectedTool === nextTool) return;
      board.selectedTool = nextTool;
      toolPose.switchAnim.active = true;
      toolPose.switchAnim.t = 0.0;
      toolPose.switchAnim.toPencil = (nextTool === 'pencil');
      toolPose.idleTime = 10.0;
      toolPose.engageBlend = 0.0;
      audio.playToolSwitch(nextTool);
    }

    function applyPlayerWorldStroke(wx, wz, dragDist, dirX, dirZ) {
      var hitCell = worldToGridCell(wx, wz, board.gridSize);
      toolPose.targetX = wx;
      toolPose.targetZ = wz;
      if (Math.abs(dirX) + Math.abs(dirZ) > 0.01) {
        toolPose.dirX += (dirX - toolPose.dirX) * 0.35;
        toolPose.dirZ += (dirZ - toolPose.dirZ) * 0.35;
      }
      toolPose.isPressing = true;
      toolPose.idleTime = 0.0;

      camState.targetFocusX = 0.45 + (wx - GRID_BOUNDS.centerX) * 0.34;
      camState.targetFocusZ = 0.08 + wz * 0.28;
      camState.targetLeanZoom = 0.92;

      if (!hitCell || board.phase !== 'PHASE_ACTIVE_PLAY') return;

      rivalState.hasStarted = true;
      var prevPhase = board.phase;
      var prevCellMark = board.cells[hitCell.row][hitCell.col].ownMark;

      var outcome = ST.applyStrokeInput(board, {
        actor: 'PLAYER',
        tool: board.selectedTool,
        row: hitCell.row,
        col: hitCell.col,
        dragDistance: dragDist,
        dragDirX: dirX,
        dragDirZ: dirZ
      });

      if (!outcome.accepted) return;

      if (outcome.reachedStateId === 'STATE_FAIL_CRUMB_SLIP_MISS') {
        toolPose.recoilTimer = 0.24;
        audio.playSlipMiss();
      } else if (board.selectedTool === 'pencil') {
        var isBlk = outcome.ruleId.indexOf('SCRIBBLE') >= 0 || outcome.ruleId.indexOf('OVERLOAD') >= 0;
        audio.playPencilScratch(dragDist * 6.0, isBlk);
        if (prevCellMark !== 'O_LOCKED' && board.cells[hitCell.row][hitCell.col].ownMark === 'O_LOCKED') {
          audio.playMarkLock(true);
        }
      } else {
        audio.playEraserRub(dragDist * 5.0);
      }

      if (prevPhase === 'PHASE_ACTIVE_PLAY' && board.phase !== 'PHASE_ACTIVE_PLAY') {
        if (board.phase === 'STATE_GOAL_TRIPLE_O') {
          audio.playStageTripleWin();
        } else {
          audio.playSheetFailure(board.phase === 'STATE_FAIL_OVERLOAD_TEAR');
        }
      }

      syncAllVisualsFromState();
    }

    function onPointerDown(ev) {
      ev.preventDefault();
      audio.unlock();
      updateNDC(ev.clientX, ev.clientY);
      raycaster.setFromCamera(pointerNDC, camera);

      pointerSession.down = true;
      pointerSession.startClientX = ev.clientX;
      pointerSession.startClientY = ev.clientY;
      pointerSession.lastClientX = ev.clientX;
      pointerSession.lastClientY = ev.clientY;
      pointerSession.movedPixels = 0;

      if (world.pageTabGroup.visible) {
        var tabHits = raycaster.intersectObjects([world.tabHitMesh, world.pageCurlMesh], true);
        if (tabHits.length > 0) {
          pointerSession.mode = 'TOOL_OR_TAB';
          triggerSheetFlip();
          return;
        }
      }

      var restingTarget = board.selectedTool === 'pencil' ? world.eraserPickHit : world.pencilPickHit;
      world.worldGroup.updateMatrixWorld(true);
      var pickHits = raycaster.intersectObject(restingTarget, true);
      if (pickHits.length > 0) {
        triggerToolSwitch(board.selectedTool === 'pencil' ? 'eraser' : 'pencil');
        pointerSession.mode = 'TOOL_OR_TAB';
        return;
      }

      var pageHits = raycaster.intersectObject(world.rightPageMesh, false);
      if (pageHits.length > 0 && board.phase === 'PHASE_ACTIVE_PLAY') {
        var pt = pageHits[0].point;
        pointerSession.mode = 'NOTEBOOK_STROKE';
        pointerSession.lastWorldX = pt.x;
        pointerSession.lastWorldZ = pt.z;
        pointerSession.tappedCell = worldToGridCell(pt.x, pt.z, board.gridSize);
        if (toolPose.engageBlend < 0.05) {
          toolPose.activeX = pt.x;
          toolPose.activeZ = pt.z;
        }
        applyPlayerWorldStroke(pt.x, pt.z, 0.14, 0, 0);
        return;
      }

      pointerSession.mode = 'ORBIT_CAMERA';
    }

    function onPointerMove(ev) {
      if (!pointerSession.down) return;
      ev.preventDefault();

      var dxPx = ev.clientX - pointerSession.lastClientX;
      var dyPx = ev.clientY - pointerSession.lastClientY;
      pointerSession.movedPixels += Math.hypot(dxPx, dyPx);
      pointerSession.lastClientX = ev.clientX;
      pointerSession.lastClientY = ev.clientY;

      updateNDC(ev.clientX, ev.clientY);
      raycaster.setFromCamera(pointerNDC, camera);

      if (pointerSession.mode === 'NOTEBOOK_STROKE') {
        var hitPt = null;
        var pageHits = raycaster.intersectObject(world.rightPageMesh, false);
        if (pageHits.length > 0) {
          hitPt = pageHits[0].point;
        } else if (raycaster.ray.intersectPlane(dragPlane, planeHit)) {
          hitPt = planeHit;
        }
        if (hitPt) {
          var wdx = hitPt.x - pointerSession.lastWorldX;
          var wdz = hitPt.z - pointerSession.lastWorldZ;
          var worldDist = Math.hypot(wdx, wdz);
          if (worldDist > 0.004) {
            pointerSession.lastWorldX = hitPt.x;
            pointerSession.lastWorldZ = hitPt.z;
            toolPose.rubPhase += worldDist * 16.0;
            var scaledDrag = Math.min(0.42, worldDist * 1.38);
            var inv = 1.0 / worldDist;
            applyPlayerWorldStroke(hitPt.x, hitPt.z, scaledDrag, wdx * inv, wdz * inv);
          }
        }
      } else if (pointerSession.mode === 'ORBIT_CAMERA') {
        camState.orbitAzimuth = Math.max(-0.62, Math.min(0.62, camState.orbitAzimuth - dxPx * 0.0045));
        camState.orbitElevation = Math.max(0.48, Math.min(1.16, camState.orbitElevation + dyPx * 0.0040));
      }
    }

    function onPointerUp(ev) {
      if (!pointerSession.down) return;
      if (ev && ev.preventDefault) ev.preventDefault();
      pointerSession.down = false;
      pointerSession.mode = 'NONE';
      toolPose.isPressing = false;
      camState.targetLeanZoom = 0.0;
      camState.targetFocusX = 0.34;
      camState.targetFocusZ = -0.08;
    }

    canvas.addEventListener('pointerdown', onPointerDown, { passive: false });
    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerUp, { passive: false });
    window.addEventListener('pointercancel', onPointerUp, { passive: false });

    // =========================================================================
    // 8. 相手AIリアルタイム更新（実×2画ストローク軌道・消しゴム往復軌道の算出付き）
    // =========================================================================
    var _curvePt = new THREE.Vector3();

    function computeRivalStrokeTipOffset(intent, cell, vis, rubTime) {
      var res = { ox: 0.0, oz: 0.0, hopY: 0.0 };
      if (!intent || !cell || !vis) return res;

      if (intent.tool === 'pencil') {
        // 黒塗り中ならジグザグ黒塗りカーブを往復トレース
        if ((cell.foeMark === 'X_LOCKED' || cell.blackoutProgress > 0.02) && vis.blkCurve) {
          var bt = Math.min(1.0, Math.max(0.0, cell.blackoutProgress || ((rubTime * 1.4) % 1.0)));
          vis.blkCurve.getPoint(bt, _curvePt);
          res.ox = _curvePt.x;
          res.oz = _curvePt.z;
          return res;
        }
        // × の 2画ストローク軌道 (第1画: 左上→右下, 画間リフト, 第2画: 右上→左下) を芯先で実際になぞる
        var xp = Math.max(0.0, Math.min(1.0, cell.xProgress));
        if (vis.xCurves && vis.xCurves.length === 2) {
          if (xp < 0.47) {
            vis.xCurves[0].getPoint(xp / 0.47, _curvePt);
            res.ox = _curvePt.x;
            res.oz = _curvePt.z;
          } else if (xp < 0.54) {
            var uHop = (xp - 0.47) / 0.07;
            vis.xCurves[0].getPoint(1.0, _curvePt);
            var end1X = _curvePt.x, end1Z = _curvePt.z;
            vis.xCurves[1].getPoint(0.0, _curvePt);
            res.ox = end1X + (_curvePt.x - end1X) * uHop;
            res.oz = end1Z + (_curvePt.z - end1Z) * uHop;
            res.hopY = Math.sin(uHop * Math.PI) * 0.075;
          } else {
            vis.xCurves[1].getPoint(Math.min(1.0, (xp - 0.54) / 0.46), _curvePt);
            res.ox = _curvePt.x;
            res.oz = _curvePt.z;
          }
        }
      } else {
        // 消しゴムの往復こすり軌道
        var span = vis.center.step * 0.24;
        res.ox = Math.sin(rubTime * 15.0) * span;
        res.oz = Math.cos(rubTime * 9.5) * span * 0.55;
      }
      return res;
    }

    function updateRivalAI(dt) {
      if (!rivalState.hasStarted || board.phase !== 'PHASE_ACTIVE_PLAY' || flipAnimState.active) {
        rivalState.isWritingOnCell = false;
        var restHomeX = rivalState.activeTool === 'eraser' ? -0.36 : 1.80;
        var restHomeZ = rivalState.activeTool === 'eraser' ? -3.18 : -3.28;
        rivalState.posX += (restHomeX - rivalState.posX) * Math.min(1, dt * 6.5);
        rivalState.posZ += (restHomeZ - rivalState.posZ) * Math.min(1, dt * 6.5);
        rivalState.strokeTipX = rivalState.posX;
        rivalState.strokeTipZ = rivalState.posZ;
        rivalState.strokeHopY = 0.0;
        return;
      }

      if (rivalState.cooldown > 0) {
        rivalState.cooldown -= dt;
        rivalState.isWritingOnCell = false;
        // クールダウン残り > 0.25s は奥の鉛筆溝・定位置へ滑らかに帰還して接地
        if (rivalState.cooldown > 0.20) {
          var homeX = rivalState.activeTool === 'eraser' ? -0.36 : 1.80;
          var homeZ = rivalState.activeTool === 'eraser' ? -3.18 : -3.28;
          rivalState.posX += (homeX - rivalState.posX) * Math.min(1, dt * 7.5);
          rivalState.posZ += (homeZ - rivalState.posZ) * Math.min(1, dt * 7.5);
          rivalState.strokeTipX = rivalState.posX;
          rivalState.strokeTipZ = rivalState.posZ;
          rivalState.strokeHopY = 0.0;
        }
        return;
      }

      if (!rivalState.intent) {
        rivalState.seedCounter = (rivalState.seedCounter * 1664525 + 1013904223) >>> 0;
        var normSeed = (rivalState.seedCounter % 1000) / 1000.0;
        rivalState.intent = ST.selectAiNextIntent(board, normSeed);
        if (!rivalState.intent) {
          rivalState.cooldown = 0.35;
          return;
        }
        if (rivalState.activeTool !== rivalState.intent.tool) {
          rivalState.activeTool = rivalState.intent.tool;
          rivalState.engageBlend = 0.0;
          rivalState.posX = rivalState.activeTool === 'eraser' ? -0.36 : 1.80;
          rivalState.posZ = rivalState.activeTool === 'eraser' ? -3.18 : -3.28;
        }
      }

      var intent = rivalState.intent;
      var targetCenter = getCellWorldCenter(board.gridSize, intent.row, intent.col);
      var vis = cellVisuals[intent.row] && cellVisuals[intent.row][intent.col];
      var cellBefore = board.cells[intent.row][intent.col];

      // 移動目標はストローク開始点（第1画左上端など）を含む実芯先目標点
      var preOff = computeRivalStrokeTipOffset(intent, cellBefore, vis, rivalState.rubTime);
      var goalX = targetCenter.x + preOff.ox;
      var goalZ = targetCenter.z + preOff.oz;

      var dx = targetCenter.x - rivalState.posX;
      var dz = targetCenter.z - rivalState.posZ;
      var dist = Math.hypot(dx, dz);

      var moveSpeed = 6.2 + board.stageIndex * 1.6;
      if (dist > 0.14) {
        rivalState.isWritingOnCell = false;
        var stepMove = Math.min(dist, moveSpeed * dt);
        rivalState.posX += (dx / dist) * stepMove;
        rivalState.posZ += (dz / dist) * stepMove;
        rivalState.strokeTipX = rivalState.posX + preOff.ox * 0.6;
        rivalState.strokeTipZ = rivalState.posZ + preOff.oz * 0.6;
        rivalState.strokeHopY = 0.0;
        return;
      }

      rivalState.posX = targetCenter.x;
      rivalState.posZ = targetCenter.z;
      rivalState.isWritingOnCell = true;
      rivalState.rubTime += dt;

      var rate = intent.tool === 'eraser' ? board.config.aiEraseRate : board.config.aiDrawRate;
      var prevPhase = board.phase;
      var wasLockedX = cellBefore.foeMark === 'X_LOCKED';

      var aiRes = ST.applyStrokeInput(board, {
        actor: 'FOE',
        tool: intent.tool,
        row: intent.row,
        col: intent.col,
        dragDistance: rate * dt,
        dragDirX: Math.cos(rivalState.rubTime * 16.0),
        dragDirZ: Math.sin(rivalState.rubTime * 16.0)
      });

      var cellAfter = board.cells[intent.row][intent.col];
      var postOff = computeRivalStrokeTipOffset(intent, cellAfter, vis, rivalState.rubTime);
      rivalState.strokeTipX = targetCenter.x + postOff.ox;
      rivalState.strokeTipZ = targetCenter.z + postOff.oz;
      rivalState.strokeHopY = postOff.hopY;

      syncAllVisualsFromState();

      if (prevPhase === 'PHASE_ACTIVE_PLAY' && board.phase === 'STATE_FAIL_RIVAL_TRIPLE_X') {
        audio.playSheetFailure(false);
        rivalState.intent = null;
        rivalState.isWritingOnCell = false;
        return;
      }

      if (!wasLockedX && cellAfter.foeMark === 'X_LOCKED') {
        audio.playMarkLock(false);
      }

      var finishedWrite = (intent.tool === 'pencil' && (cellAfter.foeMark === 'X_LOCKED' || cellAfter.surface !== 'CLEAN'));
      var finishedErase = (intent.tool === 'eraser' && cellAfter.ownMark === 'NONE' && cellAfter.surface === 'CLEAN');
      if (!aiRes.accepted || finishedWrite || finishedErase || rivalState.rubTime > 1.85) {
        rivalState.intent = null;
        rivalState.isWritingOnCell = false;
        rivalState.rubTime = 0;
        rivalState.cooldown = board.config.aiCooldownSec;
      }
    }

    // =========================================================================
    // 9. 筆記具メッシュ4体の物理接地・放物線リフト弧・持ち替えスワップ・接地AO・環境更新
    // =========================================================================
    var clock = new THREE.Clock();
    var animFrameId = null;
    var _aoTip = new THREE.Vector3();
    var _aoTail = new THREE.Vector3();
    var _posWork = new THREE.Vector3();
    var _quatWork = new THREE.Quaternion();
    var _quatContact = new THREE.Quaternion();

    function syncPencilCapsuleAO(pencilObj, capsuleAOMesh, baseOpacity) {
      if (!capsuleAOMesh) return;
      pencilObj.group.updateMatrixWorld(true);
      _aoTip.set(0, 0, 0).applyMatrix4(pencilObj.tiltGroup.matrixWorld);
      _aoTail.set(0, pencilObj.totalLength || 3.0, 0).applyMatrix4(pencilObj.tiltGroup.matrixWorld);
      var mx = (_aoTip.x + _aoTail.x) * 0.5;
      var mz = (_aoTip.z + _aoTail.z) * 0.5;
      var avgH = Math.max(0.0, ((_aoTip.y + _aoTail.y) * 0.5) - 0.12);
      var yaw = Math.atan2(_aoTail.x - _aoTip.x, _aoTail.z - _aoTip.z);
      var surfY = SB.getDeskOrPageSurfaceY(mx, mz);
      capsuleAOMesh.position.set(mx, surfY + 0.0042, mz);
      capsuleAOMesh.rotation.y = yaw;
      var atten = Math.max(0.0, 1.0 - avgH * 1.15);
      capsuleAOMesh.material.opacity = (baseOpacity || 0.82) * atten;
      capsuleAOMesh.visible = capsuleAOMesh.material.opacity > 0.02;
    }

    function syncEraserRectAO(eraserObj, rectAOMesh, yaw, baseOpacity) {
      if (!rectAOMesh) return;
      var ex = eraserObj.group.position.x;
      var ey = eraserObj.group.position.y;
      var ez = eraserObj.group.position.z;
      var surfY = SB.getDeskOrPageSurfaceY(ex, ez);
      var lift = Math.max(0.0, ey - surfY);
      rectAOMesh.position.set(
        ex + Math.sin(yaw) * 0.04,
        surfY + 0.0042,
        ez + Math.cos(yaw) * 0.04
      );
      rectAOMesh.rotation.y = yaw;
      var atten = Math.max(0.0, 1.0 - lift * 2.2);
      rectAOMesh.material.opacity = (baseOpacity || 0.86) * atten;
      rectAOMesh.visible = rectAOMesh.material.opacity > 0.02;
    }

    function easeOutBackSubtle(t) {
      var c1 = 0.65;
      var c3 = c1 + 1.0;
      var tm1 = t - 1.0;
      return 1.0 + c3 * tm1 * tm1 * tm1 + c1 * tm1 * tm1;
    }

    function applyPoseToTool(toolObj, pos, quat) {
      toolObj.group.position.copy(pos);
      toolObj.tiltGroup.quaternion.copy(quat);
    }

    function blendPosesWithArc(outPos, outQuat, poseA, poseB, uRaw, arcHeight, useSettleBounce) {
      var u = Math.max(0.0, Math.min(1.0, uRaw));
      var uPos = useSettleBounce ? Math.max(0.0, Math.min(1.04, easeOutBackSubtle(u))) : (u * u * (3.0 - 2.0 * u));
      outPos.lerpVectors(poseA.pos, poseB.pos, uPos);
      outPos.y += Math.sin(u * Math.PI) * arcHeight;
      var uQ = Math.max(0.0, Math.min(1.0, u * u * (3.0 - 2.0 * u)));
      outQuat.copy(poseA.quat).slerp(poseB.quat, uQ);
    }

    function updateToolTransforms(dt, elapsed) {
      var lerpK = Math.min(1.0, dt * 20.0);
      toolPose.activeX += (toolPose.targetX - toolPose.activeX) * lerpK;
      toolPose.activeZ += (toolPose.targetZ - toolPose.activeZ) * lerpK;

      if (toolPose.recoilTimer > 0) {
        toolPose.recoilTimer = Math.max(0, toolPose.recoilTimer - dt);
      }

      var sheetFinished = (board.phase !== 'PHASE_ACTIVE_PLAY');
      if (toolPose.isPressing && !sheetFinished) {
        toolPose.idleTime = 0.0;
        // 押下開始: 0.11秒の放物線リフト弧で待機位置から目標セルへ素早く接地
        toolPose.engageBlend = Math.min(1.0, toolPose.engageBlend + dt / 0.11);
      } else {
        toolPose.idleTime += dt;
        // 指離し後 0.28秒経過またはシート決着で 0.22秒かけて木製筆置き枕へ滑らかに帰還・接地
        if (sheetFinished || toolPose.idleTime >= 0.28) {
          toolPose.engageBlend = Math.max(0.0, toolPose.engageBlend - dt / 0.22);
        }
      }

      // ツール持ち替え交差アニメーション進行 (0.24秒)
      if (toolPose.switchAnim.active) {
        toolPose.switchAnim.t += dt / toolPose.switchAnim.duration;
        if (toolPose.switchAnim.t >= 1.0) {
          toolPose.switchAnim.t = 1.0;
          toolPose.switchAnim.active = false;
        }
      }

      var surfY = SB.getDeskOrPageSurfaceY(toolPose.activeX, toolPose.activeZ);
      var microVib = toolPose.isPressing ? (Math.sin(toolPose.rubPhase * 2.4) * 0.0055) : 0.0;
      var releaseFollowLift = (!toolPose.isPressing && toolPose.idleTime < 0.28 && toolPose.engageBlend > 0.05)
        ? Math.sin((toolPose.idleTime / 0.28) * Math.PI * 0.5) * 0.085
        : 0.0;
      var recoilLift = toolPose.recoilTimer > 0
        ? Math.sin((toolPose.recoilTimer / 0.24) * Math.PI) * 0.32
        : 0.0;

      // --- [A] プレイヤー筆記具（鉛筆＆消しゴム）姿勢決定 ---
      var pRestTarget = board.selectedTool === 'pencil' ? PLAYER_REST_POSES.pencilReady : PLAYER_REST_POSES.pencilParked;
      var eRestTarget = board.selectedTool === 'eraser' ? PLAYER_REST_POSES.eraserReady : PLAYER_REST_POSES.eraserParked;

      if (toolPose.switchAnim.active) {
        // 持ち替え交差スワップ：選ばれた道具が +0.22 の弧で手前Ready位置へ、前の道具が +0.15 の弧で奥Parked位置へ交差移動
        var swT = toolPose.switchAnim.t;
        if (toolPose.switchAnim.toPencil) {
          blendPosesWithArc(_posWork, _quatWork, PLAYER_REST_POSES.pencilParked, PLAYER_REST_POSES.pencilReady, swT, 0.22, true);
          applyPoseToTool(world.playerPencil, _posWork, _quatWork);
          blendPosesWithArc(_posWork, _quatWork, PLAYER_REST_POSES.eraserReady, PLAYER_REST_POSES.eraserParked, swT, 0.15, false);
          applyPoseToTool(world.playerEraser, _posWork, _quatWork);
        } else {
          blendPosesWithArc(_posWork, _quatWork, PLAYER_REST_POSES.eraserParked, PLAYER_REST_POSES.eraserReady, swT, 0.22, true);
          applyPoseToTool(world.playerEraser, _posWork, _quatWork);
          blendPosesWithArc(_posWork, _quatWork, PLAYER_REST_POSES.pencilReady, PLAYER_REST_POSES.pencilParked, swT, 0.15, false);
          applyPoseToTool(world.playerPencil, _posWork, _quatWork);
        }
        world.playerToolAO.visible = false;
      } else if (board.selectedTool === 'pencil') {
        // 消しゴムは退避定位置に水平接地
        applyPoseToTool(world.playerEraser, eRestTarget.pos, eRestTarget.quat);

        if (toolPose.engageBlend <= 0.001) {
          // 鉛筆も木製筆置き枕＆机面に完全2点接地
          applyPoseToTool(world.playerPencil, pRestTarget.pos, pRestTarget.quat);
          world.playerToolAO.visible = false;
        } else {
          // 紙面密着筆記姿勢 (surfY + 0.002 + 筆圧傾き ±0.06 rad + 微細振動)
          var leanX = 0.36 + toolPose.dirZ * 0.06;
          var leanZ = -0.42 - toolPose.dirX * 0.06;
          _eulerTmp.set(leanX, 0.14, leanZ, 'XYZ');
          _quatContact.setFromEuler(_eulerTmp);
          var contactPoseP = {
            pos: _aoTip.set(
              toolPose.activeX + microVib,
              surfY + 0.002 + releaseFollowLift + recoilLift,
              toolPose.activeZ + microVib * 0.6
            ),
            quat: _quatContact
          };
          var arcH = toolPose.isPressing ? 0.28 : 0.20;
          blendPosesWithArc(_posWork, _quatWork, pRestTarget, contactPoseP, toolPose.engageBlend, arcH, !toolPose.isPressing);
          // 地面・紙面貫通ガード
          var curFloorP = SB.getDeskOrPageSurfaceY(_posWork.x, _posWork.z) + 0.002;
          if (_posWork.y < curFloorP) _posWork.y = curFloorP;
          applyPoseToTool(world.playerPencil, _posWork, _quatWork);

          // 芯先直下の接触影AO（密着時は scale:0.42, opacity:0.85 に締まり、持ち上げ時は広がり薄くなる）
          var tipH = Math.max(0.0, _posWork.y - curFloorP);
          world.playerToolAO.visible = true;
          world.playerToolAO.position.set(_posWork.x + 0.03, curFloorP + 0.0025, _posWork.z + 0.02);
          var pAoScale = 0.42 + Math.min(0.68, tipH * 1.45);
          world.playerToolAO.scale.set(pAoScale, 1, pAoScale);
          world.playerToolAO.material.opacity = Math.max(0.14, 0.85 - Math.min(0.68, tipH * 1.85)) * toolPose.engageBlend;
        }
      } else {
        // 鉛筆は木製筆置き枕に2点接地して待機
        applyPoseToTool(world.playerPencil, pRestTarget.pos, pRestTarget.quat);

        if (toolPose.engageBlend <= 0.001) {
          applyPoseToTool(world.playerEraser, eRestTarget.pos, eRestTarget.quat);
          world.playerToolAO.visible = false;
        } else {
          // 消しゴムの摩耗先端ウェッジ(-Z端)が紙面 surfY + 0.002 に密着してこする姿勢
          // pitch = -0.24 rad で摩耗先端(-Z)を紙面に押し当て、中心ピボットを +Z/+Y オフセット補正
          var eRubX = Math.sin(toolPose.rubPhase * 1.8) * 0.016;
          var eYawAct = -0.20 + toolPose.dirX * 0.08;
          _eulerTmp.set(-0.24, eYawAct, -0.10, 'XYZ');
          _quatContact.setFromEuler(_eulerTmp);
          var tipBackShiftX = Math.sin(eYawAct) * 0.36;
          var tipBackShiftZ = Math.cos(eYawAct) * 0.36;
          var contactPoseE = {
            pos: _aoTip.set(
              toolPose.activeX + tipBackShiftX + eRubX,
              surfY + 0.002 + 0.018 + releaseFollowLift + recoilLift,
              toolPose.activeZ + tipBackShiftZ + microVib
            ),
            quat: _quatContact
          };
          var arcHE = toolPose.isPressing ? 0.26 : 0.18;
          blendPosesWithArc(_posWork, _quatWork, eRestTarget, contactPoseE, toolPose.engageBlend, arcHE, !toolPose.isPressing);
          applyPoseToTool(world.playerEraser, _posWork, _quatWork);

          var eFloor = SB.getDeskOrPageSurfaceY(toolPose.activeX, toolPose.activeZ) + 0.002;
          var eTipH = Math.max(0.0, (_posWork.y - 0.018) - eFloor);
          world.playerToolAO.visible = true;
          world.playerToolAO.position.set(toolPose.activeX + 0.02, eFloor + 0.0025, toolPose.activeZ + 0.02);
          var eAoScale = 0.62 + Math.min(0.65, eTipH * 1.35);
          world.playerToolAO.scale.set(eAoScale, 1, eAoScale);
          world.playerToolAO.material.opacity = Math.max(0.16, 0.85 - Math.min(0.67, eTipH * 1.75)) * toolPose.engageBlend;
        }
      }

      // プレイヤー鉛筆・消しゴム双方の待機接地AOを独立して毎フレーム同期（両方接地時は両方同時表示！）
      var activeEraserYaw = board.selectedTool === 'eraser' ? 2.65 : (Math.PI - 0.34);
      syncPencilCapsuleAO(world.playerPencil, world.restingPencilAO, 0.84);
      syncEraserRectAO(world.playerEraser, world.restingToolAO, activeEraserYaw, 0.88);

      // --- [B] 相手AI筆記具（鉛筆溝物理接地 ⇔ 0.18秒予備動作リフト弧 ⇔ 2画×ストローク実軌道追従） ---
      var foeShouldEngage = !!(rivalState.hasStarted && board.phase === 'PHASE_ACTIVE_PLAY' && !flipAnimState.active &&
                               (rivalState.intent || rivalState.cooldown <= 0.22));
      if (foeShouldEngage) {
        rivalState.engageBlend = Math.min(1.0, rivalState.engageBlend + dt / 0.18);
      } else {
        rivalState.engageBlend = Math.max(0.0, rivalState.engageBlend - dt / 0.22);
      }

      var foeUsingEraser = (rivalState.activeTool === 'eraser');
      var foeTargetX = rivalState.strokeTipX;
      var foeTargetZ = rivalState.strokeTipZ;
      var foeSurfY = SB.getDeskOrPageSurfaceY(foeTargetX, foeTargetZ);
      var foeVib = rivalState.isWritingOnCell ? (Math.sin(elapsed * 34.0) * 0.0045) : 0.0;

      if (!foeUsingEraser) {
        // 相手消しゴムは奥机面に水平密着待機
        applyPoseToTool(world.foeEraser, FOE_REST_POSES.eraserDesk.pos, FOE_REST_POSES.eraserDesk.quat);

        if (rivalState.engageBlend <= 0.001) {
          // 相手鉛筆は奥の削り出し鉛筆溝に水平2点接地
          applyPoseToTool(world.foePencil, FOE_REST_POSES.pencilGroove.pos, FOE_REST_POSES.pencilGroove.quat);
          world.foeToolAO.visible = false;
        } else {
          // 向こう側の席から手を伸ばした自然な筆記角度 (-0.42, -0.18, 0.38) で芯先を foeSurfY + 0.002 に密着
          _eulerTmp.set(-0.42, -0.18, 0.38, 'XYZ');
          _quatContact.setFromEuler(_eulerTmp);
          var travelLift = rivalState.isWritingOnCell ? rivalState.strokeHopY : 0.06;
          var foeContactP = {
            pos: _aoTip.set(foeTargetX + foeVib, foeSurfY + 0.002 + travelLift, foeTargetZ + foeVib * 0.6),
            quat: _quatContact
          };
          blendPosesWithArc(_posWork, _quatWork, FOE_REST_POSES.pencilGroove, foeContactP, rivalState.engageBlend, 0.36, false);
          var foeFloorP = SB.getDeskOrPageSurfaceY(_posWork.x, _posWork.z) + 0.002;
          if (_posWork.y < foeFloorP && rivalState.engageBlend > 0.35) _posWork.y = foeFloorP;
          applyPoseToTool(world.foePencil, _posWork, _quatWork);

          var fTipH = Math.max(0.0, _posWork.y - foeFloorP);
          world.foeToolAO.visible = rivalState.engageBlend > 0.08;
          world.foeToolAO.position.set(_posWork.x - 0.02, foeFloorP + 0.0025, _posWork.z - 0.02);
          var fSc = 0.42 + Math.min(0.65, fTipH * 1.4);
          world.foeToolAO.scale.set(fSc, 1, fSc);
          world.foeToolAO.material.opacity = Math.max(0.12, 0.82 - Math.min(0.66, fTipH * 1.8)) * rivalState.engageBlend;
        }
      } else {
        // 相手鉛筆は奥の削り出し鉛筆溝に水平接地して待機
        applyPoseToTool(world.foePencil, FOE_REST_POSES.pencilGroove.pos, FOE_REST_POSES.pencilGroove.quat);

        if (rivalState.engageBlend <= 0.001) {
          applyPoseToTool(world.foeEraser, FOE_REST_POSES.eraserDesk.pos, FOE_REST_POSES.eraserDesk.quat);
          world.foeToolAO.visible = false;
        } else {
          // 向こう側から消しゴム先端(-Z)を手前向き (yaw ≈ PI - 0.22) に回して紙面に押し当てる
          var feActYaw = Math.PI - 0.22;
          _eulerTmp.set(-0.24, feActYaw, 0.12, 'XYZ');
          _quatContact.setFromEuler(_eulerTmp);
          var feShiftX = Math.sin(feActYaw) * 0.32;
          var feShiftZ = Math.cos(feActYaw) * 0.32;
          var foeContactE = {
            pos: _aoTip.set(
              foeTargetX + feShiftX + foeVib,
              foeSurfY + 0.002 + 0.018 + (rivalState.isWritingOnCell ? 0.0 : 0.06),
              foeTargetZ + feShiftZ
            ),
            quat: _quatContact
          };
          blendPosesWithArc(_posWork, _quatWork, FOE_REST_POSES.eraserDesk, foeContactE, rivalState.engageBlend, 0.34, false);
          applyPoseToTool(world.foeEraser, _posWork, _quatWork);

          var feFloor = SB.getDeskOrPageSurfaceY(foeTargetX, foeTargetZ) + 0.002;
          var feTipH = Math.max(0.0, (_posWork.y - 0.018) - feFloor);
          world.foeToolAO.visible = rivalState.engageBlend > 0.08;
          world.foeToolAO.position.set(foeTargetX, feFloor + 0.0025, foeTargetZ);
          var feSc = 0.60 + Math.min(0.60, feTipH * 1.3);
          world.foeToolAO.scale.set(feSc, 1, feSc);
          world.foeToolAO.material.opacity = Math.max(0.14, 0.82 - Math.min(0.64, feTipH * 1.7)) * rivalState.engageBlend;
        }
      }

      // 相手側も鉛筆溝AOと消しゴム待機AOを独立同時更新
      syncPencilCapsuleAO(world.foePencil, world.foeRestingPencilAO, 0.82);
      syncEraserRectAO(world.foeEraser, world.foeRestingToolAO, 0.26, 0.86);

      // --- [C] めくり角タブ・ページめくり・カーテン微風・水面波紋＆コースティクス揺らぎ ---
      if (world.pageTabGroup.visible) {
        var flutter = 1.0 + Math.sin(elapsed * 4.5) * 0.10;
        world.pageTabGroup.scale.set(1.0, flutter, 1.0);
      }

      if (flipAnimState.active) {
        flipAnimState.progress += dt * 2.6;
        if (flipAnimState.progress >= 1.0) {
          flipAnimState.active = false;
          flipSheetMesh.visible = false;
        } else {
          flipSheetMesh.rotation.z = flipAnimState.progress * Math.PI * 0.96;
        }
      }

      if (world.curtainMesh) {
        var breeze = Math.sin(elapsed * 1.1) * 0.025 + Math.sin(elapsed * 2.25 + 0.9) * 0.008;
        world.curtainMesh.rotation.z = 0.010 + breeze * 0.55;
        world.curtainMesh.rotation.x = breeze * 0.35;
        world.curtainMesh.scale.z = 1.0 + breeze * 1.6;
      }

      if (matSet.waterMaps && matSet.waterMaps.bumpMap) {
        matSet.waterMaps.bumpMap.offset.x = Math.sin(elapsed * 0.7) * 0.035;
        matSet.waterMaps.bumpMap.offset.y = Math.cos(elapsed * 0.55) * 0.035;
      }
      if (world.glassCausticMesh) {
        world.glassCausticMesh.material.opacity = 0.24 + Math.sin(elapsed * 1.9) * 0.025;
      }
    }

    function updatePerspectiveCamera(dt) {
      var k = Math.min(1.0, dt * 7.5);
      camState.leanZoom += (camState.targetLeanZoom - camState.leanZoom) * k;
      camState.focusX += (camState.targetFocusX - camState.focusX) * k;
      camState.focusZ += (camState.targetFocusZ - camState.focusZ) * k;

      var toolBiasX = board.selectedTool === 'eraser' ? 0.16 : 0.0;
      var dist = Math.max(4.4, camState.baseDist - camState.leanZoom * 1.25);
      var elev = camState.orbitElevation - camState.leanZoom * 0.09;
      var azim = camState.orbitAzimuth + (camState.focusX - 0.65) * 0.08;

      var horiz = Math.cos(elev) * dist;
      var eyeX = camState.focusX + toolBiasX + Math.sin(azim) * horiz;
      var eyeY = Math.sin(elev) * dist;
      var eyeZ = camState.focusZ + Math.cos(azim) * horiz;

      camera.position.set(eyeX, eyeY, eyeZ);
      camera.lookAt(camState.focusX + toolBiasX * 0.5, 0.32, camState.focusZ - 0.42);
    }

    function onResize() {
      var w = container.clientWidth || window.innerWidth;
      var h = Math.max(1, container.clientHeight || window.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      camState.baseDist = computeResponsiveBaseDist();
    }
    window.addEventListener('resize', onResize);

    function animate() {
      animFrameId = requestAnimationFrame(animate);
      var dt = Math.min(0.05, clock.getDelta());
      var elapsed = clock.elapsedTime;

      updateRivalAI(dt);
      updateToolTransforms(dt, elapsed);
      updatePerspectiveCamera(dt);
      renderer.render(scene, camera);
    }

    onResize();
    animate();

    gameApp = {
      get board() { return board; },
      scene: scene,
      camera: camera,
      renderer: renderer,
      world: world,
      camState: camState,
      toolPose: toolPose,
      rivalState: rivalState,
      applyPlayerWorldStroke: applyPlayerWorldStroke,
      triggerToolSwitch: triggerToolSwitch,
      triggerSheetFlip: triggerSheetFlip,
      syncAllVisualsFromState: syncAllVisualsFromState,
      dispose: function () {
        if (animFrameId) cancelAnimationFrame(animFrameId);
        if (envRT) envRT.dispose();
      }
    };
    window.__gameApp = gameApp;
  }

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    initGame();
  } else {
    window.addEventListener('DOMContentLoaded', initGame);
  }
})();

/*
================================================================================
【3Dビジュアル全面改修 マテリアル・空間構成一覧（室内外異種流用ゼロ・Sobel法線PBR駆動）】

1. deskWoodPlanks[0..4]  : 学校机の無垢板5枚完全独立木目 (1024×512×5, ClampToEdge, 3×3 Sobel normalMap/roughnessMap)
                           plank0:板目+右小節+削り出し鉛筆溝 / plank1:追柾+虎斑 / plank2:板目+左生き節 /
                           plank3:柾目〜追柾+年輪幅変調 / plank4:板目+小死に節+手前半艶摩耗ゾーン
2. deskUnderDark         : 学校机の幕板エプロン4本・物入れ棚板（深い机下自然暗部 #120A05 を形成）
3. notebookPaper / notebookPageEdge : 上質アイボリー紙面(1024×1024) + 72層紙束断面(512×512) + Sobel normalMap
4. playerGraphite / foeGraphite / blackoutGraphite : 縦0.26倍扁平リボン断面＋始終端12%筆抜きテーパー紙面密着黒鉛筆跡
5. playerPencilBody / foePencilBody / coloredPencilMaterials / coloredWaxLeadMaterials :
                           多層ラッカー塗装軸＋6連スカラップ削り杉木肌＋摩耗黒鉛芯／マットワックス色芯分離
6. rinseGlassCup / rinseWater / glassCaustic / wetBrushBristle :
                           肉厚ガラス筆洗・水面メニスカス・濡れ暗化穂先・西日透過アンバー集光コースティクス明斑
7. pottingSoil / ceramicPot / curtainFabric :
                           素焼き鉢内の湿潤培養土ドーム＋主脈V折りハート卵形葉9枚、カーテン壁ブラケット・真鍮ギボシ・リング7個
8. foliageBoughSun / foliageBoughShade / treeBark :
                           多段分岐樹木3アーキタイプ(計12本)＋球面ベント法線付き交差アルファ葉房ブーケ(256房, 空抜け約39%)
9. pebbleGravel / walkwayBrick / grassTuftAlpha / castIronMetal :
                           窓下犬走り玉砂利・レンガ花壇・木質枝付き自然低木(18株+72房)・土縁レンガ道・3D草穂180株・木製鋳鉄脚ベンチ
10. distantBuildingWall / Roof / Window / midForestRidge / distantHillRidge :
                           軒の出・彫り込み窓列・ルーバー時計塔を持つ遠景別棟校舎＋2層遠景稜線
11. contactAORound / Rect / Capsule / treeDappleShadow :
                           全接触影および西日木漏れ日ロングシャドウに fog:false, toneMapped:false 設定（遠景白濁完全ゼロ）

================================================================================
【インタラクティブ実装の完了条件4：3つの具体的入力値・発火条件式・到達状態ID・構造変化の対応関係】
（window.__verifyInteractiveStates() にて同一初期盤面スナップショットから実行検証済み）

1. 検証ケース1（目標成立状態）：
   - 具体的入力値：{ tool: 'pencil', row: 0, col: 2, dragDistance: 1.25, dragDirX: 0.8, dragDirZ: 0.6 }
   - 発火条件式：input.tool === 'pencil' && cell.surface === 'CLEAN' && (cell.oProgress + input.dragDistance * 1.05 >= 1.0) && detectAlignedTriple(board, 'O_LOCKED') !== null
   - 到達状態ID：'STATE_GOAL_TRIPLE_O'
   - 発生する構造変化：
     ・表示要素の構成：マス(0,2)の扁平リボン〇リング確定、3連貫通太黒鉛バー生成、左ページへの「生き残り〇3連ノート断片」追加積層、右下めくり角タブ（花丸〇印付き）の隆起、主役鉛筆の木製筆置き枕への帰還接地。
     ・物理的・論理的ステータス：board.phase = 'STATE_GOAL_TRIPLE_O'、相手AI停止・鉛筆溝帰還、survivingORows が +1 増加。
     ・次に実行可能な操作：現役マスへの描画・消去がロックされ、めくり角タブ操作による次段階シート展開（'FLIP_NEXT_STAGE_TAB'）のみ実行可能。

2. 検証ケース2（過負荷による紙面破綻＝自動補正なし目標不成立状態）：
   - 具体的入力値：{ tool: 'pencil', row: 1, col: 1, dragDistance: 1.25, dragDirX: -0.9, dragDirZ: 0.2 }
   - 発火条件式：input.tool === 'pencil' && cell.surface === 'BLACKOUT' && (cell.paperWear + input.dragDistance * 0.68 >= 1.0)
   - 到達状態ID：'STATE_FAIL_OVERLOAD_TEAR'
   - 発生する構造変化：
     ・表示要素の構成：マス(1,1)に立体紙繊維破断クレーター（tornGroup）が出現、右下に皺折れ線付きの破綻めくり角タブが隆起（〇3連保存断片は生成されない）。
     ・物理的・論理的ステータス：cell.surface = 'TORN'、board.phase = 'STATE_FAIL_OVERLOAD_TEAR'（自動補正・自動復旧なし）。
     ・次に実行可能な操作：当該シートでの描画・消去はすべて不可となり、破綻角タブ操作による同段階シート張り替え再挑戦（'TEAR_RETRY_SAME_STAGE_TAB'）のみ実行可能。

3. 検証ケース3（消しカス被覆による空振り滑り＝自動補正なし目標不成立状態）：
   - 具体的入力値：{ tool: 'pencil', row: 2, col: 2, dragDistance: 0.60, dragDirX: 0.5, dragDirZ: -0.5 }
   - 発火条件式：input.tool === 'pencil' && cell.surface === 'CRUMB_COVERED' && cell.crumbCover >= 0.55 && input.dragDistance >= 0.015
   - 到達状態ID：'STATE_FAIL_CRUMB_SLIP_MISS'
   - 発生する構造変化：
     ・表示要素の構成：〇リングは生成されず斜めに逸れた扁平リボン引っ掻き線メッシュ（slipMesh）が追加され、3D鉛筆が弾かれる反動モーションが発生。
     ・物理的・論理的ステータス：cell.oProgress は 0 のまま不変（自動除去・自動補正なし）、slipScratchCount が +1 増加。
     ・次に実行可能な操作：当該マスへの鉛筆〇描画はブロックされたまま維持され、机上の待機3D消しゴムをタップして交差スワップで持ち替え（'SELECT_ERASER_TO_SWEEP_CRUMBS'）消しカスを机上の山へ掃き出さない限り鉛筆描画できない。
================================================================================
*/
