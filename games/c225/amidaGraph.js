/**
 * amidaGraph.js
 * あみだくじの縦線・横線を明示的なグラフ G = (V, E) として保持し、
 * 横線を描き足すたびに主人公および全トゲ玉の経路と到達先をグラフ探索で再計算する独立モジュール。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.AmidaGraph = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MIN_Z_CLEARANCE = 0.55;

  /**
   * 横線を新規追加できるか検証する
   * 同じ縦線の端点どうしが極端に近接してグラフ頂点が潰れるのを防ぎ、有効範囲内か判定する
   */
  function canPlaceRung(numCols, boardLength, existingRungs, colA, colB, z, minAllowedZ) {
    if (typeof colA !== 'number' || typeof colB !== 'number' || typeof z !== 'number') {
      return { ok: false, reason: 'invalid_params' };
    }
    if (colA < 0 || colA >= numCols || colB < 0 || colB >= numCols || colA === colB) {
      return { ok: false, reason: 'invalid_columns' };
    }
    var floorZ = Math.max(1.05, typeof minAllowedZ === 'number' ? minAllowedZ : 1.05);
    var ceilZ = boardLength - 1.1;
    if (z < floorZ || z > ceilZ) {
      return { ok: false, reason: 'out_of_z_bounds' };
    }
    for (var i = 0; i < existingRungs.length; i++) {
      var r = existingRungs[i];
      var sharesEndpoint =
        r.colA === colA || r.colB === colA || r.colA === colB || r.colB === colB;
      if (sharesEndpoint && Math.abs(r.z - z) < MIN_Z_CLEARANCE) {
        return { ok: false, reason: 'junction_overlap' };
      }
      var minExisting = Math.min(r.colA, r.colB);
      var maxExisting = Math.max(r.colA, r.colB);
      var minNew = Math.min(colA, colB);
      var maxNew = Math.max(colA, colB);
      var spanEqual = Math.abs(colB - colA) === Math.abs(r.colB - r.colA);
      if (spanEqual && minExisting === minNew && maxExisting === maxNew && Math.abs(r.z - z) < 0.75) {
        return { ok: false, reason: 'duplicate_bridge' };
      }
    }
    return { ok: true, reason: 'valid' };
  }

  /**
   * 縦線と横線から明示的なグラフ G = (V, E) を構築する
   * - 各縦線 col (0 .. numCols-1) に開始頂点 start_col (z=0) と終端頂点 goal_col (z=boardLength) を持つ
   * - 各横線 rung (id, colA, colB, z) は両端の縦線上にのみ分岐頂点 junc_<id>_A, junc_<id>_B を生成し、
   *   その2頂点間を無向（双方向）の横線エッジ type='horizontal' で結ぶ
   *   （|colB - colA| >= 2 の長橋は途中の縦線に頂点を作らず立体交差するため、中間縦線とは接続しない）
   * - 各縦線上の頂点を z 昇順にソートし、隣接頂点間を有向の縦線エッジ type='vertical' で結ぶ
   */
  function buildAmidaGraph(numCols, boardLength, rungs) {
    var nodes = {};
    var adj = {};
    var columnNodes = [];
    var rungMap = {};

    function addNode(node) {
      nodes[node.id] = node;
      adj[node.id] = [];
      columnNodes[node.col].push(node);
      return node;
    }

    for (var c = 0; c < numCols; c++) {
      columnNodes.push([]);
      addNode({
        id: 'start_' + c,
        col: c,
        z: 0,
        kind: 'start',
        rungId: null
      });
      addNode({
        id: 'goal_' + c,
        col: c,
        z: boardLength,
        kind: 'goal',
        rungId: null
      });
    }

    var sortedRungs = rungs.slice().sort(function (a, b) {
      if (a.z !== b.z) return a.z - b.z;
      return String(a.id).localeCompare(String(b.id));
    });

    for (var i = 0; i < sortedRungs.length; i++) {
      var r = sortedRungs[i];
      rungMap[r.id] = r;
      var span = Math.abs(r.colB - r.colA);
      var archHeight = span >= 2 ? 0.68 + (span - 1) * 0.24 : 0.0;

      var nodeA = addNode({
        id: 'junc_' + r.id + '_' + r.colA,
        col: r.colA,
        z: r.z,
        kind: 'junction',
        rungId: r.id,
        isPlayerDrawn: !!r.isPlayerDrawn,
        span: span,
        archHeight: archHeight
      });
      var nodeB = addNode({
        id: 'junc_' + r.id + '_' + r.colB,
        col: r.colB,
        z: r.z,
        kind: 'junction',
        rungId: r.id,
        isPlayerDrawn: !!r.isPlayerDrawn,
        span: span,
        archHeight: archHeight
      });

      adj[nodeA.id].push({
        to: nodeB.id,
        type: 'horizontal',
        rungId: r.id,
        fromCol: r.colA,
        toCol: r.colB,
        z: r.z,
        span: span,
        archHeight: archHeight,
        isPlayerDrawn: !!r.isPlayerDrawn
      });
      adj[nodeB.id].push({
        to: nodeA.id,
        type: 'horizontal',
        rungId: r.id,
        fromCol: r.colB,
        toCol: r.colA,
        z: r.z,
        span: span,
        archHeight: archHeight,
        isPlayerDrawn: !!r.isPlayerDrawn
      });
    }

    for (var col = 0; col < numCols; col++) {
      columnNodes[col].sort(function (a, b) {
        if (a.z !== b.z) return a.z - b.z;
        var rank = { start: 0, junction: 1, goal: 2 };
        return rank[a.kind] - rank[b.kind];
      });
      var list = columnNodes[col];
      for (var k = 0; k < list.length - 1; k++) {
        var u = list[k];
        var v = list[k + 1];
        adj[u.id].push({
          to: v.id,
          type: 'vertical',
          col: col,
          fromZ: u.z,
          toZ: v.z,
          length: Math.max(0, v.z - u.z)
        });
      }
    }

    return {
      numCols: numCols,
      boardLength: boardLength,
      nodes: nodes,
      adj: adj,
      columnNodes: columnNodes,
      rungMap: rungMap
    };
  }

  function findNextVerticalTargetNode(graph, col, currentZ, lastCrossedRungId) {
    var list = graph.columnNodes[col];
    if (!list || list.length === 0) return null;
    for (var i = 0; i < list.length; i++) {
      var node = list[i];
      if (node.kind === 'start') continue;
      if (node.rungId && node.rungId === lastCrossedRungId) continue;
      if (node.z >= currentZ - 1e-6) {
        return node;
      }
    }
    return list[list.length - 1];
  }

  function traceEntityRoute(graph, entityState) {
    var visitedGuard = {};
    var segments = [];
    var visitedNodes = [];
    var usedPlayerBridges = [];
    var maxSpanUsed = entityState.maxSpanUsedSoFar || 0;

    var curNodeId = null;
    var lastMoveType = 'vertical';

    if (entityState.mode === 'crossing' && entityState.activeBridge) {
      var br = entityState.activeBridge;
      var targetJuncId = 'junc_' + br.rungId + '_' + br.toCol;
      segments.push({
        type: 'horizontal',
        rungId: br.rungId,
        fromCol: br.fromCol,
        toCol: br.toCol,
        z: br.z,
        span: br.span,
        archHeight: br.archHeight,
        isPlayerDrawn: !!br.isPlayerDrawn,
        progressStart: entityState.bridgeProgress || 0
      });
      if (br.isPlayerDrawn) {
        usedPlayerBridges.push(br.rungId);
      }
      if (br.span > maxSpanUsed) {
        maxSpanUsed = br.span;
      }
      if (graph.nodes[targetJuncId]) {
        curNodeId = targetJuncId;
        lastMoveType = 'horizontal';
      } else {
        var fallback = findNextVerticalTargetNode(graph, br.toCol, br.z + 1e-4, br.rungId);
        curNodeId = fallback ? fallback.id : 'goal_' + br.toCol;
        lastMoveType = 'vertical';
      }
    } else {
      var col = entityState.col;
      var z = Math.max(0, Math.min(graph.boardLength, entityState.z));
      var firstTarget = findNextVerticalTargetNode(
        graph,
        col,
        z,
        entityState.lastCrossedRungId || null
      );
      if (!firstTarget) {
        return {
          entityId: entityState.id,
          destinationCol: col,
          goalNodeId: 'goal_' + col,
          visitedNodes: ['goal_' + col],
          segments: [],
          usedPlayerBridges: usedPlayerBridges,
          maxSpanUsed: maxSpanUsed
        };
      }
      if (firstTarget.z > z + 1e-6) {
        segments.push({
          type: 'vertical',
          col: col,
          fromZ: z,
          toZ: firstTarget.z
        });
      }
      curNodeId = firstTarget.id;
      lastMoveType = 'vertical';
    }

    var safetySteps = 0;
    var maxSteps = Object.keys(graph.nodes).length * 3 + 16;

    while (curNodeId && safetySteps < maxSteps) {
      safetySteps++;
      visitedNodes.push(curNodeId);
      var node = graph.nodes[curNodeId];
      if (!node || node.kind === 'goal') {
        return {
          entityId: entityState.id,
          destinationCol: node ? node.col : entityState.col,
          goalNodeId: curNodeId,
          visitedNodes: visitedNodes,
          segments: segments,
          usedPlayerBridges: usedPlayerBridges,
          maxSpanUsed: maxSpanUsed
        };
      }

      var stateKey = curNodeId + ':' + lastMoveType;
      if (visitedGuard[stateKey]) {
        break;
      }
      visitedGuard[stateKey] = true;

      var edges = graph.adj[curNodeId] || [];
      var chosenEdge = null;

      if (lastMoveType === 'vertical') {
        for (var i = 0; i < edges.length; i++) {
          if (edges[i].type === 'horizontal') {
            chosenEdge = edges[i];
            break;
          }
        }
        if (!chosenEdge) {
          for (var j = 0; j < edges.length; j++) {
            if (edges[j].type === 'vertical') {
              chosenEdge = edges[j];
              break;
            }
          }
        }
      } else {
        for (var m = 0; m < edges.length; m++) {
          if (edges[m].type === 'vertical') {
            chosenEdge = edges[m];
            break;
          }
        }
      }

      if (!chosenEdge) break;

      if (chosenEdge.type === 'horizontal') {
        segments.push({
          type: 'horizontal',
          rungId: chosenEdge.rungId,
          fromCol: chosenEdge.fromCol,
          toCol: chosenEdge.toCol,
          z: chosenEdge.z,
          span: chosenEdge.span,
          archHeight: chosenEdge.archHeight,
          isPlayerDrawn: chosenEdge.isPlayerDrawn,
          progressStart: 0
        });
        if (chosenEdge.isPlayerDrawn) {
          usedPlayerBridges.push(chosenEdge.rungId);
        }
        if (chosenEdge.span > maxSpanUsed) {
          maxSpanUsed = chosenEdge.span;
        }
        curNodeId = chosenEdge.to;
        lastMoveType = 'horizontal';
      } else {
        if (chosenEdge.toZ > chosenEdge.fromZ + 1e-6) {
          segments.push({
            type: 'vertical',
            col: chosenEdge.col,
            fromZ: chosenEdge.fromZ,
            toZ: chosenEdge.toZ
          });
        }
        curNodeId = chosenEdge.to;
        lastMoveType = 'vertical';
      }
    }

    var endNode = graph.nodes[curNodeId];
    var finalCol = endNode ? endNode.col : entityState.col;
    return {
      entityId: entityState.id,
      destinationCol: finalCol,
      goalNodeId: 'goal_' + finalCol,
      visitedNodes: visitedNodes,
      segments: segments,
      usedPlayerBridges: usedPlayerBridges,
      maxSpanUsed: maxSpanUsed
    };
  }

  function recalculateAllDestinations(numCols, boardLength, rungs, entities) {
    var graph = buildAmidaGraph(numCols, boardLength, rungs);
    var routesById = {};
    var targetedByHero = null;
    var targetedBySpikes = {};

    for (var i = 0; i < entities.length; i++) {
      var ent = entities[i];
      if (ent.finished || ent.inactive) continue;
      var route = traceEntityRoute(graph, ent);
      routesById[ent.id] = route;
      if (ent.role === 'hero') {
        targetedByHero = route.destinationCol;
      } else if (ent.role === 'spike') {
        targetedBySpikes[route.destinationCol] =
          (targetedBySpikes[route.destinationCol] || 0) + 1;
      }
    }

    return {
      graph: graph,
      routesById: routesById,
      targetedByHero: targetedByHero,
      targetedBySpikes: targetedBySpikes
    };
  }

  function simulateDeterministicOutcome(stageConfig, playerInputs) {
    var numCols = stageConfig.numCols;
    var boardLength = stageConfig.boardLength;
    var railSpacing = stageConfig.railSpacing;
    var rungs = stageConfig.initialRungs.map(function (r, idx) {
      return {
        id: r.id || 'base_' + idx,
        colA: r.colA,
        colB: r.colB,
        z: r.z,
        isPlayerDrawn: false
      };
    });

    for (var p = 0; p < playerInputs.length; p++) {
      var inp = playerInputs[p];
      var check = canPlaceRung(numCols, boardLength, rungs, inp.colA, inp.colB, inp.z, 1.0);
      if (check.ok) {
        rungs.push({
          id: 'user_' + p,
          colA: inp.colA,
          colB: inp.colB,
          z: inp.z,
          isPlayerDrawn: true
        });
      }
    }

    var calc = recalculateAllDestinations(numCols, boardLength, rungs, []);
    var graph = calc.graph;

    function colToX(c) {
      return (c - (numCols - 1) * 0.5) * railSpacing;
    }

    var goals = stageConfig.goals.map(function (g) {
      return {
        col: g.col,
        category: g.category,
        tier: g.tier || 'none',
        kind: g.kind,
        status: 'ACTIVE'
      };
    });

    var hero = {
      id: 'hero',
      role: 'hero',
      col: stageConfig.heroStart.col,
      z: stageConfig.heroStart.z,
      x: colToX(stageConfig.heroStart.col),
      y: 0,
      speed: stageConfig.heroStart.speed,
      radius: 0.42,
      mode: 'vertical',
      activeBridge: null,
      bridgeProgress: 0,
      lastCrossedRungId: null,
      maxSpanUsed: 0,
      divertedByPlayer: false,
      finished: false
    };

    var spikes = (stageConfig.spikes || []).map(function (s, idx) {
      return {
        id: 'spike_' + idx,
        role: 'spike',
        col: s.col,
        z: s.z,
        x: colToX(s.col),
        y: 0,
        speed: s.speed,
        radius: 0.44,
        mode: 'vertical',
        activeBridge: null,
        bridgeProgress: 0,
        lastCrossedRungId: null,
        divertedByPlayer: false,
        bounceCooldown: 0,
        finished: false
      };
    });

    var chainEvents = [];

    function stepWalker(ent, dt) {
      if (ent.finished) return;
      if (ent.bounceCooldown > 0) ent.bounceCooldown = Math.max(0, ent.bounceCooldown - dt);

      if (ent.mode === 'vertical') {
        var nextNode = findNextVerticalTargetNode(graph, ent.col, ent.z, ent.lastCrossedRungId);
        var nextZ = ent.z + ent.speed * dt;
        if (nextNode && nextZ >= nextNode.z) {
          ent.z = nextNode.z;
          ent.x = colToX(ent.col);
          ent.y = 0;
          if (nextNode.kind === 'goal') {
            ent.finished = true;
            return;
          }
          var edges = graph.adj[nextNode.id] || [];
          var hEdge = null;
          for (var i = 0; i < edges.length; i++) {
            if (edges[i].type === 'horizontal') {
              hEdge = edges[i];
              break;
            }
          }
          if (hEdge) {
            ent.mode = 'crossing';
            ent.activeBridge = hEdge;
            ent.bridgeProgress = 0;
            if (hEdge.isPlayerDrawn) {
              ent.divertedByPlayer = true;
            }
            if (ent.role === 'hero' && hEdge.span > ent.maxSpanUsed) {
              ent.maxSpanUsed = hEdge.span;
            }
          }
        } else {
          ent.z = nextZ;
          ent.x = colToX(ent.col);
          ent.y = 0;
        }
      } else if (ent.mode === 'crossing' && ent.activeBridge) {
        var br = ent.activeBridge;
        var worldDist = Math.max(0.5, Math.abs(br.toCol - br.fromCol) * railSpacing);
        var crossSpeed = (ent.speed * 1.12) / worldDist;
        ent.bridgeProgress += crossSpeed * dt;
        if (ent.bridgeProgress >= 1.0) {
          ent.col = br.toCol;
          ent.z = br.z;
          ent.x = colToX(ent.col);
          ent.y = 0;
          ent.lastCrossedRungId = br.rungId;
          ent.mode = 'vertical';
          ent.activeBridge = null;
          ent.bridgeProgress = 0;
        } else {
          var t = ent.bridgeProgress;
          var xA = colToX(br.fromCol);
          var xB = colToX(br.toCol);
          ent.x = xA + (xB - xA) * t;
          ent.z = br.z;
          ent.y = br.span >= 2 ? Math.sin(Math.PI * t) * br.archHeight : 0.04;
        }
      }
    }

    var dt = 1 / 60;
    for (var step = 0; step < 2400; step++) {
      stepWalker(hero, dt);
      for (var s = 0; s < spikes.length; s++) {
        var sp = spikes[s];
        var wasFinished = sp.finished;
        stepWalker(sp, dt);
        if (!wasFinished && sp.finished) {
          var gGoal = goals[sp.col];
          if (gGoal && gGoal.category === 'junk' && gGoal.status === 'ACTIVE') {
            gGoal.status = 'JUNK_CLEARED_SAFE';
            chainEvents.push({
              type: 'SPIKE_CLEARED_JUNK',
              spikeId: sp.id,
              col: sp.col,
              divertedByPlayer: sp.divertedByPlayer
            });
          }
        }
      }

      for (var a = 0; a < spikes.length; a++) {
        for (var b = a + 1; b < spikes.length; b++) {
          var sa = spikes[a];
          var sb = spikes[b];
          if (sa.finished || sb.finished) continue;
          if (sa.bounceCooldown > 0 || sb.bounceCooldown > 0) continue;
          var dxS = sa.x - sb.x;
          var dyS = sa.y - sb.y;
          var dzS = sa.z - sb.z;
          var distSqS = dxS * dxS + dyS * dyS + dzS * dzS;
          var hitRS = sa.radius + sb.radius;
          if (distSqS < hitRS * hitRS && Math.abs(dyS) < 0.48) {
            var tmpSpd = sa.speed;
            sa.speed = Math.max(0.75, sb.speed * 0.95);
            sb.speed = Math.max(0.75, tmpSpd * 1.05);
            sa.bounceCooldown = 0.6;
            sb.bounceCooldown = 0.6;
            chainEvents.push({
              type: 'SPIKE_BOUNCE_SWAP',
              a: sa.id,
              b: sb.id
            });
          }
        }
      }

      for (var k = 0; k < spikes.length; k++) {
        var spk = spikes[k];
        if (spk.finished) continue;
        var dx = hero.x - spk.x;
        var dy = hero.y - spk.y;
        var dz = hero.z - spk.z;
        var horizDistSq = dx * dx + dz * dz;
        var hitR = hero.radius + spk.radius - 0.06;
        if (horizDistSq < hitR * hitR && Math.abs(dy) < 0.52) {
          return {
            stateId: 'STATE_SPIKE_BONK_OUT',
            heroCol: hero.col,
            heroZ: hero.z,
            maxSpanUsed: hero.maxSpanUsed,
            chainEvents: chainEvents
          };
        }
      }

      if (hero.finished) {
        var landed = goals[hero.col];
        if (landed.category === 'junk' && landed.status !== 'JUNK_CLEARED_SAFE') {
          return {
            stateId: 'STATE_JUNK_STALL',
            heroCol: hero.col,
            goalKind: landed.kind,
            maxSpanUsed: hero.maxSpanUsed,
            chainEvents: chainEvents
          };
        }
        if (landed.tier === 'grand' && hero.maxSpanUsed >= 2) {
          return {
            stateId: 'STATE_ARCH_CROWN_JACKPOT',
            heroCol: hero.col,
            goalKind: landed.kind,
            maxSpanUsed: hero.maxSpanUsed,
            chainEvents: chainEvents
          };
        }
        return {
          stateId: 'STATE_PRIZE_SHORT_CLEAR',
          heroCol: hero.col,
          goalKind: landed.kind,
          maxSpanUsed: hero.maxSpanUsed,
          chainEvents: chainEvents
        };
      }
    }

    return {
      stateId: 'STATE_JUNK_STALL',
      heroCol: hero.col,
      maxSpanUsed: hero.maxSpanUsed,
      chainEvents: chainEvents
    };
  }

  return {
    MIN_Z_CLEARANCE: MIN_Z_CLEARANCE,
    canPlaceRung: canPlaceRung,
    buildAmidaGraph: buildAmidaGraph,
    findNextVerticalTargetNode: findNextVerticalTargetNode,
    traceEntityRoute: traceEntityRoute,
    recalculateAllDestinations: recalculateAllDestinations,
    simulateDeterministicOutcome: simulateDeterministicOutcome
  };
});
