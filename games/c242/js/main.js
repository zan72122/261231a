/**
 * main.js
 * 「えんぴつと けしごむの まるばつ たたかい」Three.js 真の3Dメインエンジン
 *
 * - 状態遷移はすべて独立モジュール EnpitsuStateTable (state_table.js) のデータ表参照で駆動
 * - 透視投影カメラ (PerspectiveCamera) がドラッグ筆記位置・道具持ち替え・机ドラッグ軌道に応じて実際に遠近変化
 * - タップとドラッグのみの完全非言語操作（文字・数字・記号・看板ゼロ）
 * - 溜まるもの2種類以上：①机上と紙面に積み上がる3D消しカスの山、②左ページに積層保存される生き残り「〇3連」立体断片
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
      fsmVerification: fsmVerification,
      liveGameReady: !!gameApp,
      activeStageId: gameApp ? gameApp.board.config.stageId : null,
      activePhase: gameApp ? gameApp.board.phase : null,
      accumulatedDeskCrumbs: gameApp ? gameApp.board.deskCrumbMoundCount : 0,
      accumulatedSurvivingORows: gameApp ? gameApp.board.survivingORows.length : 0
    };
  };

  var gameApp = null;

  function initGame() {
    var container = document.getElementById('app');
    var canvas = document.getElementById('scene');
    if (!container || !canvas) return;

    var audio = AU.createAudioEngine();

    // 1. Three.js レンダラ・シーン・フォグ・透視投影カメラ初期化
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
    renderer.toneMappingExposure = 0.98;

    var scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0xBD9975, 0.023);

    var aspect0 = (container.clientWidth || window.innerWidth) / Math.max(1, (container.clientHeight || window.innerHeight));
    var camera = new THREE.PerspectiveCamera(42, aspect0, 0.1, 130);

    // 2. 光源設計（放課後の教室の斜光 ＋ 空/床バウンス光 ＋ 補助光、白飛ばしなし）
    var hemiLight = new THREE.HemisphereLight(0x8BB6E8, 0x5B381E, 0.54);
    scene.add(hemiLight);

    var sunLight = new THREE.DirectionalLight(0xFFEBD2, 1.32);
    sunLight.position.set(-5.8, 9.4, -5.6);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 1.5;
    sunLight.shadow.camera.far = 26.0;
    sunLight.shadow.camera.left = -6.8;
    sunLight.shadow.camera.right = 6.8;
    sunLight.shadow.camera.top = 5.8;
    sunLight.shadow.camera.bottom = -5.8;
    sunLight.shadow.bias = -0.0005;
    if ('normalBias' in sunLight.shadow) {
      sunLight.shadow.normalBias = 0.018;
    }
    scene.add(sunLight);

    var fillLight = new THREE.DirectionalLight(0x89A8D6, 0.28);
    fillLight.position.set(6.2, 4.6, 5.4);
    scene.add(fillLight);

    // 3. プロシージャルPBRマテリアル生成 ＆ 3D世界構築
    var matSet = TX.createAllMaterialSets(THREE);
    var mats = matSet.materials;
    var world = SB.buildClassroomWorld(THREE, scene, matSet);

    // 4. 動的透視投影カメラ制御パラメータ（操作によって遠近が実際に変化）
    var camState = {
      orbitAzimuth: 0.05,      // 水平回転角 (机ドラッグで変化)
      orbitElevation: 0.68,    // 仰角 (窓外のグラデーション空・遠景フォグと机上を同時に収める立体パース角)
      baseDist: 7.85,
      leanZoom: 0.0,           // 筆記・消去こすり中の寄り（遠近強調）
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

    // ページめくり演出用の3D回転シート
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
      // 3の倍数（三角形単位）に揃える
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

      // 手描き黒鉛の縦横グリッド線（湾曲ページに沿う TubeGeometry）
      for (var i = 1; i < gs; i++) {
        var offset = -half + i * step;
        // 縦線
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

        // 横線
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

      // 各マスの〇・×・黒塗り・破綻・空振り傷メッシュを事前生成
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

          // 摩耗警告の紙凹みリング
          var strainRing = new THREE.Mesh(
            new THREE.RingGeometry(center.step * 0.12, center.step * 0.36, 20),
            mats.contactAORound
          );
          strainRing.rotation.x = -Math.PI * 0.5;
          strainRing.position.y = 0.008;
          strainRing.visible = false;
          cellGroup.add(strainRing);

          // 紙破綻クレーター (STATE_FAIL_OVERLOAD_TEAR)
          var tornGroup = SB.createTornPaperRuptureGroup(THREE, mats, center.step * 0.34);
          tornGroup.visible = false;
          cellGroup.add(tornGroup);

          // 消しカス被覆時の空振り引っ掻き線グループ (STATE_FAIL_CRUMB_SLIP_MISS)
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

        // 断片の接地接触影AO
        SB.addContactAO(THREE, stripGroup, mats.contactAORect, 2.25, 0.66, -0.006, 0.68);

        // 面取りされたクリーム紙の保存ストリップ
        var paperStrip = new THREE.Mesh(
          SB.createBeveledSlabGeometry(THREE, 2.08, 0.54, 0.032, 0.06, 0.009, 4, 0.8, 0.3),
          mats.notebookPaper
        );
        paperStrip.castShadow = true;
        paperStrip.receiveShadow = true;
        stripGroup.add(paperStrip);

        // 生き残った3つの大きな手描き「〇」
        for (var k = 0; k < 3; k++) {
          var ox = -0.62 + k * 0.62;
          var oRing = new THREE.Mesh(
            SB.createHandDrawnOGeometry(THREE, 0.17, idx * 3.1 + k * 1.4, null, 0, 0),
            mats.playerGraphite
          );
          oRing.position.set(ox, 0.028, 0);
          stripGroup.add(oRing);
        }

        // 3つの〇を貫く勝利の太黒鉛ライン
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
     * 蓄積1：盤面上の消しカス被覆 ＋ 机上の「消しカスの山」を InstancedMesh (最大650個) に同期
     */
    var crumbDummy = new THREE.Object3D();
    function syncCrumbInstancedMesh() {
      var inst = world.crumbInst;
      var max = world.maxCrumbs;
      var ptr = 0;

      // (A) 机上の「消しカスの山」 (ノート右脇 x≈4.15, z≈0.95 に円錐状に高く積み上がる)
      var moundVisualCount = Math.min(410, board.deskCrumbMoundCount * 3);
      var moundCenterX = 4.18;
      var moundCenterZ = 0.92;
      for (var m = 0; m < moundVisualCount && ptr < max; m++) {
        // 黄金角スパイラル＋層積みで自然な3Dの山を形成
        var layer = Math.floor(m / 26);
        var inLayer = m % 26;
        var maxRadius = Math.min(0.92, 0.20 + Math.sqrt(moundVisualCount) * 0.036);
        var normR = Math.sqrt((inLayer + 0.5) / 26) * Math.max(0.14, 1.0 - layer * 0.065);
        var rad = normR * maxRadius;
        var ang = m * 2.39996;
        var cx = moundCenterX + Math.cos(ang) * rad;
        var cz = moundCenterZ + Math.sin(ang) * rad * 1.18;
        var peakFactor = Math.max(0, 1.0 - normR);
        var cy = 0.015 + layer * 0.028 + peakFactor * Math.min(0.46, moundVisualCount * 0.0014);

        crumbDummy.position.set(cx, cy, cz);
        crumbDummy.rotation.set((m * 1.7) % 3.14, ang, (m * 0.9) % 3.14);
        var sc = 0.85 + (m % 5) * 0.16;
        crumbDummy.scale.set(sc, sc, sc);
        crumbDummy.updateMatrix();
        inst.setMatrixAt(ptr++, crumbDummy.matrix);
      }

      // 消しカスの山の接地AO影サイズも山の成長に合わせて拡大
      if (moundVisualCount > 0) {
        var aoScale = Math.min(5.4, 1.2 + Math.sqrt(moundVisualCount) * 0.22);
        world.moundAOMesh.scale.set(aoScale, 1, aoScale * 1.18);
        world.moundAOMesh.material.opacity = Math.min(0.84, 0.28 + moundVisualCount * 0.003);
      }

      // (B) 現役盤面マス上の消しカス（マス目を覆い隠す）
      var gs = board.gridSize;
      for (var r = 0; r < gs; r++) {
        for (var c = 0; c < gs; c++) {
          var cell = board.cells[r][c];
          if (cell.crumbCover <= 0.01) continue;
          var cv = cellVisuals[r][c];
          var cellCrumbs = Math.min(20, Math.ceil(cell.crumbCover * 15));
          for (var k = 0; k < cellCrumbs && ptr < max; k++) {
            var cAng = k * 2.399 + r * 3.1 + c * 1.7;
            var cRad = Math.sqrt((k + 0.4) / Math.max(1, cellCrumbs)) * cv.center.step * 0.36;
            var px = cv.center.x + Math.cos(cAng) * cRad;
            var pz = cv.center.z + Math.sin(cAng) * cRad;
            var py = SB.getRightPageSurfaceY(px, pz) + 0.022 + (k % 4) * 0.014 * Math.min(1.2, cell.crumbCover);
            crumbDummy.position.set(px, py, pz);
            crumbDummy.rotation.set(k * 0.7, cAng * 1.3, k * 0.4);
            var cSc = 0.92 + (k % 3) * 0.22;
            crumbDummy.scale.set(cSc, cSc * 1.15, cSc);
            crumbDummy.updateMatrix();
            inst.setMatrixAt(ptr++, crumbDummy.matrix);
          }
        }
      }

      inst.count = ptr;
      inst.instanceMatrix.needsUpdate = true;
    }

    /**
     * 勝利3連ラインまたは相手3連打ち消しラインの生成
     */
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
        // 相手3連成立時は平行二重打ち消し線を追加して視覚的に明確に区別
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

    /**
     * FSMの盤面・各セル状態を3Dメッシュ構成へ完全同期
     */
    function syncAllVisualsFromState() {
      var gs = board.gridSize;
      for (var r = 0; r < gs; r++) {
        for (var c = 0; c < gs; c++) {
          var cell = board.cells[r][c];
          var vis = cellVisuals[r][c];

          // 1. 自分の〇
          if (cell.ownMark === 'O_LOCKED' || cell.ownMark === 'O_DRAFT') {
            var oRatio = cell.ownMark === 'O_LOCKED' ? 1.0 : Math.max(0.08, cell.oProgress);
            setTubeProgress(vis.oMesh, oRatio);
            var oFade = Math.max(0.22, 1.0 - cell.eraseProgress * 0.78 - cell.blackoutProgress * 0.5);
            vis.oMesh.scale.set(1, oFade, 1);
          } else {
            vis.oMesh.visible = false;
          }

          // 2. 相手の×（2画ストローク）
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

          // 3. 鉛筆黒塗り壁 (BLACKOUT または塗り潰し途中)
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

          // 4. 過剰こすり摩耗警告と紙面破綻クレーター (STATE_FAIL_OVERLOAD_TEAR)
          vis.strainRing.visible = (cell.surface === 'BLACKOUT' && cell.paperWear > 0.30);
          vis.tornGroup.visible = (cell.surface === 'TORN');

          // 5. 消しカス被覆時の空振り滑り傷メッシュ追加 (STATE_FAIL_CRUMB_SLIP_MISS)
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

      // 終了フェーズの3D演出（勝敗・破綻で異なるメッシュ構成とめくり角タブ）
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

    // 6. プレイヤー筆記具＆相手AI筆記具の3D姿勢アニメーション状態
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
      mode: 'NONE', // 'NOTEBOOK_STROKE' | 'ORBIT_CAMERA' | 'TOOL_OR_TAB'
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

      // 筆記座標に応じて透視投影カメラが実際に寄り＆視差移動（遠近変化）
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

      // 1. めくり角タブ判定（段階突破または破綻時）
      if (world.pageTabGroup.visible) {
        var tabHits = raycaster.intersectObjects([world.tabHitMesh, world.pageCurlMesh], true);
        if (tabHits.length > 0) {
          pointerSession.mode = 'TOOL_OR_TAB';
          triggerSheetFlip();
          return;
        }
      }

      // 2. 机の上に置かれている筆記具（鉛筆／消しゴム）タップでの持ち替え判定
      var restingTarget = board.selectedTool === 'pencil' ? world.eraserPickHit : world.pencilPickHit;
      var pickHits = raycaster.intersectObject(restingTarget, true);
      if (pickHits.length > 0) {
        board.selectedTool = board.selectedTool === 'pencil' ? 'eraser' : 'pencil';
        audio.playToolSwitch(board.selectedTool);
        pointerSession.mode = 'TOOL_OR_TAB';
        return;
      }

      // 3. 右ページ盤面上のドラッグ筆記／消去判定
      var pageHits = raycaster.intersectObject(world.rightPageMesh, false);
      if (pageHits.length > 0 && board.phase === 'PHASE_ACTIVE_PLAY') {
        var pt = pageHits[0].point;
        pointerSession.mode = 'NOTEBOOK_STROKE';
        pointerSession.lastWorldX = pt.x;
        pointerSession.lastWorldZ = pt.z;
        pointerSession.tappedCell = worldToGridCell(pt.x, pt.z, board.gridSize);
        // タップ着地時の初期接地ストローク
        applyPlayerWorldStroke(pt.x, pt.z, 0.14, 0, 0);
        return;
      }

      // 4. 机・背景領域のドラッグは3D透視カメラの視点回転（遠近確認）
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
            // こすりストローク距離をそのままFSM入力変数へ渡す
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

    // 8. 相手AIリアルタイム更新（順番制なし・制限時間なし）
    function updateRivalAI(dt) {
      if (!rivalState.hasStarted || board.phase !== 'PHASE_ACTIVE_PLAY' || flipAnimState.active) {
        // 待機中はノート上端外に控える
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

      // 標的マス上でこすり動作を実行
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

      // 目的達成またはプレイヤーに妨害されたら次の手を再選択
      var finishedWrite = (intent.tool === 'pencil' && (cellAfter.foeMark === 'X_LOCKED' || cellAfter.surface !== 'CLEAN'));
      var finishedErase = (intent.tool === 'eraser' && cellAfter.ownMark === 'NONE' && cellAfter.surface === 'CLEAN');
      if (!aiRes.accepted || finishedWrite || finishedErase || rivalState.rubTime > 1.85) {
        rivalState.intent = null;
        rivalState.rubTime = 0;
        rivalState.cooldown = board.config.aiCooldownSec;
      }
    }

    // 9. 筆記具メッシュ・接触影AO・水面波紋・カメラのフレーム更新
    var clock = new THREE.Clock();
    var animFrameId = null;

    function updateToolTransforms(dt, elapsed) {
      var lerpK = Math.min(1.0, dt * 16.0);
      toolPose.activeX += (toolPose.targetX - toolPose.activeX) * lerpK;
      toolPose.activeZ += (toolPose.targetZ - toolPose.activeZ) * lerpK;

      if (toolPose.recoilTimer > 0) {
        toolPose.recoilTimer = Math.max(0, toolPose.recoilTimer - dt);
      }

      var surfY = SB.getRightPageSurfaceY(toolPose.activeX, toolPose.activeZ);
      var hoverLift = toolPose.isPressing ? 0.025 : (0.34 + Math.sin(elapsed * 2.6) * 0.035);
      if (toolPose.recoilTimer > 0) {
        hoverLift += Math.sin((toolPose.recoilTimer / 0.24) * Math.PI) * 0.36;
      }
      var rubWobble = toolPose.isPressing ? Math.sin(toolPose.rubPhase) * 0.045 : 0;

      // 机の右側に置かれる待機中ツールの位置（常に画面内かつタップしやすい位置）
      var restX = 4.22;
      var restZ = -1.15;

      if (board.selectedTool === 'pencil') {
        world.playerPencil.group.position.set(toolPose.activeX + rubWobble, surfY + hoverLift, toolPose.activeZ);
        world.playerPencil.tiltGroup.rotation.set(0.34 + rubWobble * 0.6, 0.15, -0.44);
        world.playerToolAO.position.set(toolPose.activeX + 0.08, surfY + 0.007, toolPose.activeZ + 0.06);
        var pScale = Math.max(0.45, 1.15 - hoverLift * 1.1);
        world.playerToolAO.scale.set(pScale, 1, pScale);

        // 消しゴムは机上に水平接地
        world.playerEraser.group.position.set(restX, 0.008, restZ);
        world.playerEraser.tiltGroup.rotation.set(0, -0.24, 0);
        world.restingToolAO.position.set(restX, 0.005, restZ + 0.08);
        world.restingToolAO.rotation.y = -0.24;
      } else {
        world.playerEraser.group.position.set(toolPose.activeX + rubWobble, surfY + hoverLift * 0.85, toolPose.activeZ);
        world.playerEraser.tiltGroup.rotation.set(0.42, -0.18 + rubWobble * 0.5, -0.22);
        world.playerToolAO.position.set(toolPose.activeX + 0.05, surfY + 0.007, toolPose.activeZ + 0.05);
        var eScale = Math.max(0.65, 1.45 - hoverLift * 1.1);
        world.playerToolAO.scale.set(eScale, 1, eScale);

        // 鉛筆は机上に寝かせて接地
        world.playerPencil.group.position.set(restX + 0.15, 0.145, restZ + 0.85);
        world.playerPencil.tiltGroup.rotation.set(Math.PI * 0.5, 0.0, 0.12);
        world.restingToolAO.position.set(restX + 0.05, 0.005, restZ - 0.35);
        world.restingToolAO.rotation.y = 0.12;
      }

      // 相手AIの筆記具（鉛筆／消しゴムを現在の行動に合わせて持ち替え）
      var foeUsingEraser = rivalState.intent && rivalState.intent.tool === 'eraser';
      var foeSurfY = SB.getRightPageSurfaceY(rivalState.posX, rivalState.posZ);
      var foeRubJit = (rivalState.intent && board.phase === 'PHASE_ACTIVE_PLAY')
        ? Math.sin(elapsed * 20.0) * 0.065
        : 0;
      var foeHover = (rivalState.intent && board.phase === 'PHASE_ACTIVE_PLAY') ? 0.03 : 0.30;

      if (!foeUsingEraser) {
        world.foePencil.group.position.set(rivalState.posX + foeRubJit, foeSurfY + foeHover, rivalState.posZ);
        world.foePencil.tiltGroup.rotation.set(-0.36, -0.2, 0.42);
        world.foeEraser.group.position.set(1.25, 0.008, -2.85);
        world.foeEraser.tiltGroup.rotation.set(0, 0.35, 0);
      } else {
        world.foeEraser.group.position.set(rivalState.posX + foeRubJit, foeSurfY + foeHover, rivalState.posZ);
        world.foeEraser.tiltGroup.rotation.set(-0.38, 0.25, 0.22);
        world.foePencil.group.position.set(0.45, 0.145, -2.95);
        world.foePencil.tiltGroup.rotation.set(Math.PI * 0.5, 0, 1.45);
      }
      world.foeToolAO.position.set(rivalState.posX, foeSurfY + 0.007, rivalState.posZ);

      // めくり角タブの呼吸アニメーション（文字なしで「ここをめくれる」と視覚誘導）
      if (world.pageTabGroup.visible) {
        var flutter = 1.0 + Math.sin(elapsed * 4.5) * 0.10;
        world.pageTabGroup.scale.set(1.0, flutter, 1.0);
      }

      // ページめくりシートの3D回転アニメーション
      if (flipAnimState.active) {
        flipAnimState.progress += dt * 2.6;
        if (flipAnimState.progress >= 1.0) {
          flipAnimState.active = false;
          flipSheetMesh.visible = false;
        } else {
          flipSheetMesh.rotation.z = flipAnimState.progress * Math.PI * 0.96;
        }
      }

      // 筆洗カップ水面のプロシージャル波紋オフセット更新
      if (matSet.waterMaps && matSet.waterMaps.bumpMap) {
        matSet.waterMaps.bumpMap.offset.x = Math.sin(elapsed * 0.7) * 0.04;
        matSet.waterMaps.bumpMap.offset.y = Math.cos(elapsed * 0.55) * 0.04;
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
      applyPlayerWorldStroke: applyPlayerWorldStroke,
      triggerSheetFlip: triggerSheetFlip,
      dispose: function () {
        if (animFrameId) cancelAnimationFrame(animFrameId);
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
【3D品質仕様 完了条件5：全マテリアルの素材名と使用マップ対応表】
（シーン内の全23マテリアルを網羅・単色ベタ塗り主要マテリアルなし）

| No | マテリアルキー       | 素材名・用途                                     | 解像度      | 使用マップ                                    |
|----|----------------------|--------------------------------------------------|-------------|-----------------------------------------------|
|  1 | floorStone           | 石・テラゾータイル（教室の床・筆洗陶器・中庭丸石）| 1024×1024   | map, bumpMap, roughnessMap                    |
|  2 | deskWood             | ウォールナット木目（机天板・旋盤脚・窓台・樹幹） | 1024×1024   | map, bumpMap, roughnessMap                    |
|  3 | cedarCone            | 杉削り木肌（鉛筆先端円錐木部・予備色鉛筆軸）     | 512×512     | map, bumpMap, roughnessMap                    |
|  4 | playerPencilBody     | 深緑塗装木軸（自分の六角鉛筆本体）               | 512×512     | map, bumpMap, roughnessMap                    |
|  5 | foePencilBody        | 茜色塗装木軸（相手の六角鉛筆本体）               | 512×512     | map, bumpMap, roughnessMap                    |
|  6 | notebookPaper        | 綿パルプ紙繊維・罫線（ノート左右頁・保存〇列断片）| 1024×1024   | map, bumpMap, roughnessMap                    |
|  7 | brickWall            | レンガ・モルタル壁（教室の窓下腰壁）             | 512×512     | map, bumpMap, roughnessMap                    |
|  8 | courtyardGrass       | 草・土・樹葉（中庭の地面および樹冠群）           | 512×512     | map, bumpMap, roughnessMap                    |
|  9 | notebookCoverCloth   | 深青緑織り布クロス（スパイラルノート表紙）       | 512×512     | map, bumpMap, roughnessMap                    |
| 10 | penPouchCloth        | 藍染め織り布（机上の布製ペンケース）             | 512×512     | map, bumpMap, roughnessMap                    |
| 11 | playerEraserSleeve   | 青織り紙布クロス（自分の消しゴムスリーブ）       | 512×512     | map, bumpMap, roughnessMap                    |
| 12 | foeEraserSleeve      | 臙脂織り紙布クロス（相手の消しゴムスリーブ）     | 512×512     | map, bumpMap, roughnessMap                    |
| 13 | spiralSilverMetal    | 銀ヘアライン金属（ノート綴じ螺旋リング・窓縦桟） | 512×512     | map, bumpMap, roughnessMap, metalnessMap      |
| 14 | ferruleBrassMetal    | 真鍮ヘアライン金属（鉛筆尾端の波打ち口金金具）   | 512×512     | map, bumpMap, roughnessMap, metalnessMap      |
| 15 | rinseWater           | 筆洗器の水面（波紋・鏡面反射アニメーション水面） | 512×512     | map, bumpMap, roughnessMap                    |
| 16 | eraserRubber         | 多孔質加硫ゴム（消しゴム本体・鉛筆尾端ゴム）     | 512×512     | map, bumpMap, roughnessMap                    |
| 17 | eraserCrumbRubber    | 黒鉛混じり多孔質ゴム（盤面被覆＆消しカスの山）   | 512×512     | map, bumpMap, roughnessMap                    |
| 18 | playerGraphite       | 結晶黒鉛（自分の鉛筆芯・手描き〇・グリッド罫線） | 512×512     | map, bumpMap, roughnessMap, metalnessMap      |
| 19 | foeGraphite          | 赤黒鉛（相手の鉛筆芯・手描き×・敗北二重線）     | 512×512     | map, bumpMap, roughnessMap, metalnessMap      |
| 20 | blackoutGraphite     | 高密度擦り込み黒鉛（鉛筆塗り潰し壁・破綻芯跡）   | 512×512     | map, bumpMap, roughnessMap, metalnessMap      |
| 21 | skyDome              | 放課後〜夕暮れの空グラデーション（天球ドーム）   | 512×512     | map                                           |
| 22 | contactAORound       | 円形ソフト減衰アンビエントオクルージョン接触影   | 512×512     | map (alpha falloff)                           |
| 23 | contactAORect        | 矩形ソフト減衰アンビエントオクルージョン接触影   | 512×512     | map (alpha falloff)                           |
（※透明レイキャスト判定用の不可視ヒットボリューム MeshBasicMaterial(opacity:0) のみ描画非表示）

================================================================================
【連鎖と蓄積の仕組み（明示）】
1. 蓄積（2種類）：
   - 蓄積A「消しカスの山」：消しゴムで×や黒塗りを消すたびに物理3D消しカスが排出され、掃き出し操作やシート更新を経てノート右脇の机上に立体的な山（InstancedMesh 最大650個）として永続的に高く積み上がる。
   - 蓄積B「消されずに残った〇の3連の列」：段階突破のたびに、3つ並んだ立体手描き〇と一筆貫通線が刻まれたクリーム紙断片がノート左ページ上に永続的に積層保存される。
2. 連鎖（2段階以上の状態伝播ルール 2系統）：
   - 連鎖系統1（消去→隣マス被覆発火→鉛筆空振り／山積み）：
     要素A（対象マスの消しゴム消去）が消しカスを排出 → 要素B（隣接マスの被覆変数 crumbCover）が閾値 0.55 以上に達して surface='CRUMB_COVERED' へ条件発火 → 要素C（そのマスへの鉛筆入力）が STATE_FAIL_CRUMB_SLIP_MISS（空振り引っ掻き傷＋弾かれ反動）へ遷移し、消しゴム掃き出しを実行すると要素C2（机上の消しカスの山）の高さが増加する。
   - 連鎖系統2（〇定着→3連ライン検出発火→保存ストリップ積層＆次段階シート展開）：
     要素A（個別マスの oProgress >= 1.0 による O_LOCKED 遷移） → 要素B（盤面3連ライン検出器 detectAlignedTriple）が発火して相手AI停止＆貫通太線メッシュを生成 → 要素C（左ページの保存〇列アーカイブ積層＋右下めくり角タブ隆起→次段階盤面 3×3 → 4×4高速 → 4×4消しカス過密 への展開）を駆動する。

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
