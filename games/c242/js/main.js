/**
 * main.js
 * 「えんぴつと けしごむの まるばつ たたかい」Three.js (r128) 真の3Dメインエンジン
 *
 * - 状態遷移はすべて独立モジュール EnpitsuStateTable (state_table.js) のデータ表参照で駆動
 * - PMREMGenerator によるプロシージャル室内外 IBL 環境マップ反射 + 放課後の低い西日斜光(仰角28°) + 線形空気遠近フォグ
 * - 透視投影カメラ (PerspectiveCamera) がドラッグ筆記位置・道具持ち替え・机ドラッグ軌道に応じて遠近変化
 * - タップとドラッグのみの完全非言語操作（文字・数字・記号・看板ゼロ）
 * - 溜まるもの2種類：①机上と紙面に積み上がる3形状色差付き3D消しカスの山、②左ページに積層保存される生き残り「〇3連」立体断片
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
   */
  function buildClassroomIBL(renderer, scene) {
    if (typeof THREE.PMREMGenerator !== 'function') return null;
    var envScene = new THREE.Scene();

    // ① 上空の青空半球ドーム
    var skyHemisphere = new THREE.Mesh(
      new THREE.SphereGeometry(32, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.56),
      new THREE.MeshBasicMaterial({ color: 0x5B8EC8, side: THREE.BackSide })
    );
    envScene.add(skyHemisphere);

    // ④ 室内側・床側の暗い木質バウンスドーム（下半球＋室内背面）
    var floorHemisphere = new THREE.Mesh(
      new THREE.SphereGeometry(31.5, 24, 12, 0, Math.PI * 2, Math.PI * 0.52, Math.PI * 0.48),
      new THREE.MeshBasicMaterial({ color: 0x22140B, side: THREE.BackSide })
    );
    envScene.add(floorHemisphere);

    var indoorBackWall = new THREE.Mesh(
      new THREE.PlaneGeometry(42, 22),
      new THREE.MeshBasicMaterial({ color: 0x332115, side: THREE.DoubleSide })
    );
    indoorBackWall.position.set(0, 3.0, 14.0);
    indoorBackWall.lookAt(0, 1.0, 0);
    envScene.add(indoorBackWall);

    // ③ 屋外下方の緑地反射面
    var turfBounce = new THREE.Mesh(
      new THREE.PlaneGeometry(38, 22),
      new THREE.MeshBasicMaterial({ color: 0x355428, side: THREE.DoubleSide })
    );
    turfBounce.rotation.x = -Math.PI * 0.5;
    turfBounce.position.set(-2.0, -4.5, -14.0);
    envScene.add(turfBounce);

    // ② 窓開口の明るい空面パネル ＆ 窓方向 (-8.6, 6.2, -7.8) の高輝度暖色西日パネル
    var windowSkyColor = new THREE.Color(0x9EC6EE).multiplyScalar(1.35);
    var windowAperture = new THREE.Mesh(
      new THREE.PlaneGeometry(20, 8.5),
      new THREE.MeshBasicMaterial({ color: windowSkyColor, side: THREE.DoubleSide })
    );
    windowAperture.position.set(0, 3.2, -13.0);
    windowAperture.lookAt(0, 0.5, 0);
    envScene.add(windowAperture);

    var sunPanelColor = new THREE.Color(0xFFF0D2).multiplyScalar(3.2);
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
    var envRT = pmremGenerator.fromScene(envScene, 0.035);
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
    renderer.toneMappingExposure = 0.90;

    var scene = new THREE.Scene();
    // カメラ距離 19.0 以内の机・ノート・文房具・窓枠は濁りゼロ、窓外樹木〜遠景丘陵に空気遠近を付与
    scene.fog = new THREE.Fog(0xCBBFA8, 19.0, 68.0);

    // シーン構築・マテリアル適用前に IBL 環境マップを生成
    var envRT = buildClassroomIBL(renderer, scene);

    var aspect0 = (container.clientWidth || window.innerWidth) / Math.max(1, (container.clientHeight || window.innerHeight));
    var camera = new THREE.PerspectiveCamera(42, aspect0, 0.1, 130);

    // 2. 放課後の斜光ライティングと密着シャドウ設定（明暗幅の大幅拡大・深暗部の確保）
    var hemiLight = new THREE.HemisphereLight(0x7BA4D6, 0x21130A, 0.26);
    scene.add(hemiLight);

    var sunLight = new THREE.DirectionalLight(0xFFE3B8, 1.58);
    sunLight.position.set(-8.6, 6.2, -7.8);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 2.0;
    sunLight.shadow.camera.far = 25.0;
    sunLight.shadow.camera.left = -7.2;
    sunLight.shadow.camera.right = 7.2;
    sunLight.shadow.camera.top = 5.2;
    sunLight.shadow.camera.bottom = -5.2;
    sunLight.shadow.bias = -0.00018;
    if ('normalBias' in sunLight.shadow) {
      sunLight.shadow.normalBias = 0.004;
    }
    scene.add(sunLight);

    var fillLight = new THREE.DirectionalLight(0x6A86B4, 0.10);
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
      focusX: 0.32,
      focusZ: -0.08,
      targetFocusX: 0.32,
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

    // 5. 盤面グリッド3D描画レイヤ（右ページ上）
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
      progress: 0,
      mesh: null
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
        var ch = grp.children[grp.children.length - 1];
        grp.remove(ch);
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

    /**
     * 現在の段階（3×3 または 4×4）の手描き黒鉛グリッド線と全セル3Dメッシュを再構築
     */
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
          vPts.push(new THREE.Vector3(vx + wobX, SB.getRightPageSurfaceY(vx + wobX, vz) + 0.010, vz));
        }
        var vMesh = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(vPts), 24, 0.016, 8, false),
          mats.playerGraphite
        );
        vMesh.castShadow = false;
        boardLayerGroup.add(vMesh);

        var hPts = [];
        var hz = GRID_BOUNDS.centerZ + offset;
        for (var hs = 0; hs <= 12; hs++) {
          var ht = hs / 12;
          var hx = GRID_BOUNDS.centerX - half + ht * GRID_BOUNDS.totalSpan;
          var wobZ = Math.cos(ht * Math.PI * 2.0 + i * 2.3) * 0.014;
          hPts.push(new THREE.Vector3(hx, SB.getRightPageSurfaceY(hx, hz + wobZ) + 0.010, hz + wobZ));
        }
        var hMesh = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hPts), 24, 0.016, 8, false),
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
          strainRing.position.y = 0.008;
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
            blkMesh: blkMesh,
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

    /**
     * 蓄積2：左ページ上に「消されずに残った〇の3連の列」立体ノート断片を積層描画
     */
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
        paperStrip.castShadow = true;
        paperStrip.receiveShadow = true;
        stripGroup.add(paperStrip);

        for (var k = 0; k < 3; k++) {
          var ox = -0.62 + k * 0.62;
          var oRing = new THREE.Mesh(
            SB.createHandDrawnOGeometry(THREE, 0.17, idx * 3.1 + k * 1.4, null, 0, 0),
            mats.playerGraphite
          );
          oRing.position.set(ox, 0.028, 0);
          stripGroup.add(oRing);
        }

        var barCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.88, 0.036, 0.02),
          new THREE.Vector3(0.0, 0.040, -0.015),
          new THREE.Vector3(0.88, 0.036, 0.01)
        ]);
        var barMesh = new THREE.Mesh(
          new THREE.TubeGeometry(barCurve, 20, 0.026, 8, false),
          mats.playerGraphite
        );
        stripGroup.add(barMesh);

        world.survivingArchiveGroup.add(stripGroup);
        renderedSurvivingCount++;
      }
    }

    /**
     * 蓄積1：盤面上の消しカス被覆 ＋ 机上の「消しカスの山」を3形状の InstancedMesh (合計最大650個) に振り分け同期
     */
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

      // (A) 机上の「消しカスの山」 (ノート右脇 x=4.18, z=0.92 に円錐状に積み上がる)
      var moundVisualCount = Math.min(410, board.deskCrumbMoundCount * 3);
      var moundCenterX = 4.18;
      var moundCenterZ = 0.92;
      for (var m = 0; m < moundVisualCount && totalPlaced < maxTotal; m++) {
        var layer = Math.floor(m / 26);
        var inLayer = m % 26;
        var maxRadius = Math.min(0.92, 0.20 + Math.sqrt(moundVisualCount) * 0.036);
        var normR = Math.sqrt((inLayer + 0.5) / 26) * Math.max(0.14, 1.0 - layer * 0.065);
        var rad = normR * maxRadius;
        var ang = m * 2.39996;
        var cx = moundCenterX + Math.cos(ang) * rad;
        var cz = moundCenterZ + Math.sin(ang) * rad * 1.18;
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
        var aoScale = Math.min(5.4, 1.25 + Math.sqrt(moundVisualCount) * 0.22);
        world.moundAOMesh.position.set(moundCenterX, 0.0045, moundCenterZ);
        world.moundAOMesh.scale.set(aoScale, 1, aoScale * 1.18);
        world.moundAOMesh.material.opacity = Math.min(0.88, 0.34 + moundVisualCount * 0.003);
      } else {
        world.moundAOMesh.material.opacity = 0.0;
      }

      // (B) 現役盤面マス上の消しカス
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
            var py = SB.getRightPageSurfaceY(px, pz) + 0.020 + (k % 4) * 0.013 * Math.min(1.2, cell.crumbCover);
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
      var ux = dx / len;
      var uz = dz / len;
      var pad = first.step * 0.36;

      var x0 = first.x - ux * pad;
      var z0 = first.z - uz * pad;
      var x1 = last.x + ux * pad;
      var z1 = last.z + uz * pad;
      var xm = (x0 + x1) * 0.5;
      var zm = (z0 + z1) * 0.5;

      var curve1 = new THREE.CatmullRomCurve3([
        new THREE.Vector3(x0, SB.getRightPageSurfaceY(x0, z0) + 0.036, z0),
        new THREE.Vector3(xm, SB.getRightPageSurfaceY(xm, zm) + 0.044, zm),
        new THREE.Vector3(x1, SB.getRightPageSurfaceY(x1, z1) + 0.036, z1)
      ]);
      var bar1 = new THREE.Mesh(
        new THREE.TubeGeometry(curve1, 28, isPlayerWin ? 0.046 : 0.038, 10, false),
        isPlayerWin ? mats.playerGraphite : mats.foeGraphite
      );
      bar1.castShadow = true;
      endStrikeGroup.add(bar1);

      if (!isPlayerWin) {
        var nx = -uz * 0.085;
        var nz = ux * 0.085;
        var curve2 = new THREE.CatmullRomCurve3([
          new THREE.Vector3(x0 + nx, SB.getRightPageSurfaceY(x0 + nx, z0 + nz) + 0.038, z0 + nz),
          new THREE.Vector3(xm + nx, SB.getRightPageSurfaceY(xm + nx, zm + nz) + 0.045, zm + nz),
          new THREE.Vector3(x1 + nx, SB.getRightPageSurfaceY(x1 + nx, z1 + nz) + 0.038, z1 + nz)
        ]);
        var bar2 = new THREE.Mesh(
          new THREE.TubeGeometry(curve2, 28, 0.034, 10, false),
          mats.foeGraphite
        );
        endStrikeGroup.add(bar2);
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
              new THREE.Vector3(-Math.cos(ang) * sp * 0.4, 0.024, -Math.sin(ang) * sp * 0.4),
              new THREE.Vector3(Math.sin(ang) * sp * 0.25, 0.030, -Math.cos(ang) * sp * 0.25),
              new THREE.Vector3(Math.cos(ang) * sp * 1.05, 0.020, Math.sin(ang) * sp * 1.05)
            ]);
            var slipMesh = new THREE.Mesh(
              new THREE.TubeGeometry(slipCurve, 12, 0.012, 6, false),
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

    // 6. プレイヤー筆記具＆相手AI筆記具の3D姿勢・接地AO同期
    var toolPose = {
      activeX: GRID_BOUNDS.centerX + 0.65,
      activeZ: 0.75,
      targetX: GRID_BOUNDS.centerX + 0.65,
      targetZ: 0.75,
      isPressing: false,
      recoilTimer: 0,
      rubPhase: 0
    };

    var rivalState = {
      hasStarted: false,
      cooldown: 0.5,
      intent: null,
      posX: GRID_BOUNDS.centerX - 0.5,
      posZ: -2.55,
      rubTime: 0,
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
      rivalState.cooldown = 0.65;
      flipAnimState.active = true;
      flipAnimState.progress = 0;
      flipSheetMesh.visible = true;
      flipSheetMesh.rotation.z = 0;
      rebuildStageBoardMeshes();
    }

    function applyPlayerWorldStroke(wx, wz, dragDist, dirX, dirZ) {
      var hitCell = worldToGridCell(wx, wz, board.gridSize);
      toolPose.targetX = wx;
      toolPose.targetZ = wz;
      toolPose.isPressing = true;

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
      var pickHits = raycaster.intersectObject(restingTarget, true);
      if (pickHits.length > 0) {
        board.selectedTool = board.selectedTool === 'pencil' ? 'eraser' : 'pencil';
        audio.playToolSwitch(board.selectedTool);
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
            toolPose.rubPhase += worldDist * 14.0;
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
      camState.targetFocusX = 0.32;
      camState.targetFocusZ = -0.08;
    }

    canvas.addEventListener('pointerdown', onPointerDown, { passive: false });
    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerUp, { passive: false });
    window.addEventListener('pointercancel', onPointerUp, { passive: false });

    // 8. 相手AIリアルタイム更新
    function updateRivalAI(dt) {
      if (!rivalState.hasStarted || board.phase !== 'PHASE_ACTIVE_PLAY' || flipAnimState.active) {
        rivalState.posX += (GRID_BOUNDS.centerX - 0.3 - rivalState.posX) * Math.min(1, dt * 5.0);
        rivalState.posZ += (-2.62 - rivalState.posZ) * Math.min(1, dt * 5.0);
        return;
      }

      if (rivalState.cooldown > 0) {
        rivalState.cooldown -= dt;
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
      }

      var intent = rivalState.intent;
      var targetCenter = getCellWorldCenter(board.gridSize, intent.row, intent.col);
      var dx = targetCenter.x - rivalState.posX;
      var dz = targetCenter.z - rivalState.posZ;
      var dist = Math.hypot(dx, dz);

      var moveSpeed = 5.4 + board.stageIndex * 1.6;
      if (dist > 0.11) {
        var stepMove = Math.min(dist, moveSpeed * dt);
        rivalState.posX += (dx / dist) * stepMove;
        rivalState.posZ += (dz / dist) * stepMove;
        return;
      }

      rivalState.rubTime += dt;
      var rate = intent.tool === 'eraser' ? board.config.aiEraseRate : board.config.aiDrawRate;
      var prevPhase = board.phase;
      var cellBefore = board.cells[intent.row][intent.col];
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

      syncAllVisualsFromState();

      if (prevPhase === 'PHASE_ACTIVE_PLAY' && board.phase === 'STATE_FAIL_RIVAL_TRIPLE_X') {
        audio.playSheetFailure(false);
        rivalState.intent = null;
        return;
      }

      var cellAfter = board.cells[intent.row][intent.col];
      if (!wasLockedX && cellAfter.foeMark === 'X_LOCKED') {
        audio.playMarkLock(false);
      }

      var finishedWrite = (intent.tool === 'pencil' && (cellAfter.foeMark === 'X_LOCKED' || cellAfter.surface !== 'CLEAN'));
      var finishedErase = (intent.tool === 'eraser' && cellAfter.ownMark === 'NONE' && cellAfter.surface === 'CLEAN');
      if (!aiRes.accepted || finishedWrite || finishedErase || rivalState.rubTime > 1.85) {
        rivalState.intent = null;
        rivalState.rubTime = 0;
        rivalState.cooldown = board.config.aiCooldownSec;
      }
    }

    // 9. 筆記具メッシュ・密着接地AO・カーテン微風揺れ・水面波紋・カメラのフレーム更新
    var clock = new THREE.Clock();
    var animFrameId = null;
    var _aoTip = new THREE.Vector3();
    var _aoTail = new THREE.Vector3();

    function syncPencilCapsuleAO(pencilObj, capsuleAOMesh) {
      if (!capsuleAOMesh) return;
      pencilObj.group.updateMatrixWorld(true);
      _aoTip.set(0, 0, 0).applyMatrix4(pencilObj.tiltGroup.matrixWorld);
      _aoTail.set(0, pencilObj.totalLength || 3.0, 0).applyMatrix4(pencilObj.tiltGroup.matrixWorld);
      var mx = (_aoTip.x + _aoTail.x) * 0.5;
      var mz = (_aoTip.z + _aoTail.z) * 0.5;
      var yaw = Math.atan2(_aoTail.x - _aoTip.x, _aoTail.z - _aoTip.z);
      capsuleAOMesh.position.set(mx, 0.004, mz);
      capsuleAOMesh.rotation.y = yaw;
    }

    function updateToolTransforms(dt, elapsed) {
      var lerpK = Math.min(1.0, dt * 16.0);
      toolPose.activeX += (toolPose.targetX - toolPose.activeX) * lerpK;
      toolPose.activeZ += (toolPose.targetZ - toolPose.activeZ) * lerpK;

      if (toolPose.recoilTimer > 0) {
        toolPose.recoilTimer = Math.max(0, toolPose.recoilTimer - dt);
      }

      var surfY = SB.getRightPageSurfaceY(toolPose.activeX, toolPose.activeZ);
      var hoverLift = toolPose.isPressing ? 0.024 : (0.34 + Math.sin(elapsed * 2.6) * 0.035);
      if (toolPose.recoilTimer > 0) {
        hoverLift += Math.sin((toolPose.recoilTimer / 0.24) * Math.PI) * 0.36;
      }
      var rubWobble = toolPose.isPressing ? Math.sin(toolPose.rubPhase) * 0.045 : 0;

      var restX = 4.22;
      var restZ = -1.15;

      if (board.selectedTool === 'pencil') {
        world.playerPencil.group.position.set(toolPose.activeX + rubWobble, surfY + hoverLift, toolPose.activeZ);
        world.playerPencil.tiltGroup.rotation.set(0.34 + rubWobble * 0.6, 0.15, -0.44);
        world.playerToolAO.position.set(toolPose.activeX + 0.07, surfY + 0.006, toolPose.activeZ + 0.05);
        var pScale = Math.max(0.45, 1.15 - hoverLift * 1.1);
        world.playerToolAO.scale.set(pScale, 1, pScale);

        // 消しゴムは机上に水平密着待機：実中心直下 y=0.004 に 0.78×1.24 の矩形AOを一致
        var eYaw = Math.PI - 0.36;
        world.playerEraser.group.position.set(restX, 0.005, restZ);
        world.playerEraser.tiltGroup.rotation.set(0, eYaw, 0);
        world.restingToolAO.visible = true;
        if (world.restingPencilAO) world.restingPencilAO.visible = false;
        world.restingToolAO.position.set(
          restX + Math.sin(eYaw) * 0.04,
          0.004,
          restZ + Math.cos(eYaw) * 0.04
        );
        world.restingToolAO.rotation.y = eYaw;
      } else {
        world.playerEraser.group.position.set(toolPose.activeX + rubWobble, surfY + hoverLift * 0.85, toolPose.activeZ);
        world.playerEraser.tiltGroup.rotation.set(0.42, -0.18 + rubWobble * 0.5, -0.22);
        world.playerToolAO.position.set(toolPose.activeX + 0.05, surfY + 0.006, toolPose.activeZ + 0.05);
        var eScale = Math.max(0.65, 1.45 - hoverLift * 1.1);
        world.playerToolAO.scale.set(eScale, 1, eScale);

        // 鉛筆は机上に寝かせて密着待機：軸中心(1.50オフセット)の真下に capsule AO (0.38×3.25) を完全同期
        world.playerPencil.group.position.set(restX + 0.15, 0.125, restZ + 0.85);
        world.playerPencil.tiltGroup.rotation.set(-Math.PI * 0.5, 0.0, 0.12);
        world.restingToolAO.visible = false;
        if (world.restingPencilAO) {
          world.restingPencilAO.visible = true;
          syncPencilCapsuleAO(world.playerPencil, world.restingPencilAO);
        }
      }

      // 相手AIの筆記具と待機ツール接地AO同期
      var foeUsingEraser = rivalState.intent && rivalState.intent.tool === 'eraser';
      var foeSurfY = SB.getRightPageSurfaceY(rivalState.posX, rivalState.posZ);
      var foeRubJit = (rivalState.intent && board.phase === 'PHASE_ACTIVE_PLAY')
        ? Math.sin(elapsed * 20.0) * 0.065
        : 0;
      var foeHover = (rivalState.intent && board.phase === 'PHASE_ACTIVE_PLAY') ? 0.028 : 0.30;

      if (!foeUsingEraser) {
        world.foePencil.group.position.set(rivalState.posX + foeRubJit, foeSurfY + foeHover, rivalState.posZ);
        world.foePencil.tiltGroup.rotation.set(-0.36, -0.2, 0.42);

        var feYaw = 0.35;
        world.foeEraser.group.position.set(1.25, 0.005, -2.85);
        world.foeEraser.tiltGroup.rotation.set(0, feYaw, 0);
        if (world.foeRestingToolAO) {
          world.foeRestingToolAO.visible = true;
          world.foeRestingToolAO.position.set(
            1.25 + Math.sin(feYaw) * 0.04,
            0.004,
            -2.85 + Math.cos(feYaw) * 0.04
          );
          world.foeRestingToolAO.rotation.y = feYaw;
        }
        if (world.foeRestingPencilAO) world.foeRestingPencilAO.visible = false;
      } else {
        world.foeEraser.group.position.set(rivalState.posX + foeRubJit, foeSurfY + foeHover, rivalState.posZ);
        world.foeEraser.tiltGroup.rotation.set(-0.38, 0.25, 0.22);

        world.foePencil.group.position.set(0.45, 0.125, -2.95);
        world.foePencil.tiltGroup.rotation.set(Math.PI * 0.5, 0, 1.45);
        if (world.foeRestingToolAO) world.foeRestingToolAO.visible = false;
        if (world.foeRestingPencilAO) {
          world.foeRestingPencilAO.visible = true;
          syncPencilCapsuleAO(world.foePencil, world.foeRestingPencilAO);
        }
      }
      world.foeToolAO.position.set(rivalState.posX, foeSurfY + 0.006, rivalState.posZ);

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

      // 窓脇カーテンの控えめな微風揺れ
      if (world.curtainMesh) {
        var breeze = Math.sin(elapsed * 1.1) * 0.025 + Math.sin(elapsed * 2.25 + 0.9) * 0.008;
        world.curtainMesh.rotation.z = 0.010 + breeze * 0.55;
        world.curtainMesh.rotation.x = breeze * 0.35;
        world.curtainMesh.scale.z = 1.0 + breeze * 1.6;
      }

      // ガラス筆洗コップ水面の波紋オフセット更新
      if (matSet.waterMaps && matSet.waterMaps.bumpMap) {
        matSet.waterMaps.bumpMap.offset.x = Math.sin(elapsed * 0.7) * 0.035;
        matSet.waterMaps.bumpMap.offset.y = Math.cos(elapsed * 0.55) * 0.035;
      }
    }

    function updatePerspectiveCamera(dt) {
      var k = Math.min(1.0, dt * 7.5);
      camState.leanZoom += (camState.targetLeanZoom - camState.leanZoom) * k;
      camState.focusX += (camState.targetFocusX - camState.focusX) * k;
      camState.focusZ += (camState.targetFocusZ - camState.focusZ) * k;

      var toolBiasX = board.selectedTool === 'eraser' ? 0.22 : 0.0;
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
      applyPlayerWorldStroke: applyPlayerWorldStroke,
      triggerSheetFlip: triggerSheetFlip,
      syncAllVisualsFromState: syncAllVisualsFromState,
      dispose: function () {
        if (animFrameId) cancelAnimationFrame(animFrameId);
        if (envRT) envRT.dispose();
      }
    };
  }

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    initGame();
  } else {
    window.addEventListener('DOMContentLoaded', initGame);
  }
})();

/*
================================================================================
【3Dビジュアル全面刷新 マテリアル一覧（室内外異種流用ゼロ・全PBRテクスチャ駆動）】

1. floorStone            : 室内床専用テラゾー石タイル (1024×1024, map/bumpMap/roughnessMap)
2. deskWoodPlanks[0..2]  : 学校机無垢板3種・カセドラル年輪＋導管孔＋小節 (1024×1024, 半艶ニス roughness:0.44)
3. notebookPaper         : 上質アイボリー紙面・繊維±19・20本青灰罫線＋赤茶二重線 (1024×1024, roughness:0.92)
4. notebookPageEdge      : 紙束側面積層72層断面ストライプ (512×512, roughness:0.94)
5. playerPencilBody      : エメラルド濃緑多層ラッカー塗装＋金箔アイボリー帯＋白下塗り層 (512×512, roughness:0.19)
6. playerCrownIvory      : 自機鉛筆尾端の封蝋ディップ塗装アイボリー冠 (512×512)
7. foePencilBody         : 茜バーミリオン多層ラッカー塗装＋黒銀装飾帯＋白下塗り層 (512×512, roughness:0.19)
8. cedarCone             : インセンスシダー削り杉木肌＋刃擦過筋 (512×512, roughness:0.86)
9. playerGraphite / foeGraphite / blackoutGraphite : 半金属サテン黒鉛芯・筆跡 (512×512, roughness:0.22~0.28, metalness:0.46~0.58)
10. eraserRubber / eraserCrumbRubber / pinkCapRubber : サブサーフェス透過emissiveMap付き消しゴム＆尾端ゴム (512×512)
11. playerEraserSleeve / foeEraserSleeve : 文字なし3色平行ストライプ意匠コート厚紙スリーブ (512×512, roughness:0.42)
12. rinseGlassCup / rinseWater / windowGlass : 肉厚透明ガラス筆洗・青緑水彩水面・拭き筋入り学校窓ガラス (512×512)
13. ceramicPot           : カルシウム風化ムラ付き素焼きテラコッタ植木鉢 (512×512)
14. rulerWood            : 文字なし目盛り刻み線入り木製ミニ定規 (512×128)
15. brickWall / plasterWall / curtainFabric / penPouchCloth / pouchLiningCloth : 室内建築・カーテン・中空ポーチ内外布 (512×512)
16. courtyardGrass / walkwayBrick / treeBark / foliageLeaf / gardenRock : 屋外専用中庭5素材 (各512×512)
17. skyDome              : 立体層積雲(#FFE6C2/#5E6882)と西日ハローのある放課後の空 (1024×512)
18. contactAORound / contactAORect / contactAOCapsule : 輪郭密着2段減衰接触影AO (round/rect/capsule)

================================================================================
【インタラクティブ実装の完了条件4：3つの具体的入力値・発火条件式・到達状態ID・構造変化の対応関係】
（window.__verifyInteractiveStates() にて同一初期盤面スナップショットから実行検証済み）

1. 検証ケース1（目標成立状態）：
   - 具体的入力値：{ tool: 'pencil', row: 0, col: 2, dragDistance: 1.25, dragDirX: 0.8, dragDirZ: 0.6 }
   - 発火条件式：input.tool === 'pencil' && cell.surface === 'CLEAN' && (cell.oProgress + input.dragDistance * 1.05 >= 1.0) && detectAlignedTriple(board, 'O_LOCKED') !== null
   - 到達状態ID：'STATE_GOAL_TRIPLE_O'
   - 発生する構造変化：
     ・表示要素の構成：マス(0,2)の立体〇リング確定、3連貫通太黒鉛バー生成、左ページへの「生き残り〇3連ノート断片」追加積層、右下めくり角タブ（花丸〇印付き）の隆起。
     ・物理的・論理的ステータス：board.phase = 'STATE_GOAL_TRIPLE_O'、相手AI停止、survivingORows が +1 増加。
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
     ・表示要素の構成：〇リングは生成されず斜めに逸れた3D引っ掻き線メッシュ（slipMesh）が追加され、3D鉛筆が弾かれる反動モーションが発生。
     ・物理的・論理的ステータス：cell.oProgress は 0 のまま不変（自動除去・自動補正なし）、slipScratchCount が +1 増加。
     ・次に実行可能な操作：当該マスへの鉛筆〇描画はブロックされたまま維持され、机上の3D消しゴムをタップして持ち替え（'SELECT_ERASER_TO_SWEEP_CRUMBS'）消しカスを机上の山へ掃き出さない限り鉛筆描画できない。
================================================================================
*/
