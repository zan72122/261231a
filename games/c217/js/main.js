/**
 * UmatobiMain - タップ＆ドラッグ入力統合・アニメーションループ・効果音＆視覚リング同期モジュール
 *
 * 絶対条件準拠：
 * - 操作はタップ（押下・保持・解放）とドラッグのみ
 * - 文字・数字・記号・看板を一切使わず、絵柄の呼吸・波動リング・3D空間内の馬行列と風リボンで状態を伝達
 */
(function () {
  'use strict';

  var RING_CIRCUMFERENCE = 2 * Math.PI * 54; // r=54 -> 339.292

  function initApp() {
    var viewport = document.getElementById('viewport3d');
    var padFoot = document.getElementById('pad-foot');
    var padHand = document.getElementById('pad-hand');
    var footRing = document.getElementById('foot-ring-fill');
    var handRing = document.getElementById('hand-ring-fill');
    var footIllust = document.getElementById('foot-illust');
    var handIllust = document.getElementById('hand-illust');
    var btnSound = document.getElementById('btn-sound');
    var btnReset = document.getElementById('btn-reset');

    if (!viewport || !window.THREE || !window.UmatobiMechanism || !window.UmatobiWorld3D) {
      return;
    }

    var sim = new window.UmatobiMechanism.MechanismSimulator();
    var audio = new window.UmatobiAudio.SoundEngine();
    var world = new window.UmatobiWorld3D.World3D(viewport, window.UmatobiMechanism);

    // 検証用インターフェース公開
    window.__verifyInteractiveStates = window.UmatobiMechanism.verifyInteractiveBranches;
    window.__umatobiApp = {
      sim: sim,
      world: world,
      audio: audio
    };

    // アクティブポインタ追跡辞書（マルチタッチ＆片手ドラッグスライド両対応）
    var pointers = {};
    var rafId = null;
    var lastTimestamp = performance.now();

    function hitElement(el, clientX, clientY) {
      if (!el) return false;
      var rect = el.getBoundingClientRect();
      var cx = rect.left + rect.width * 0.5;
      var cy = rect.top + rect.height * 0.5;
      var rad = rect.width * 0.58;
      var dx = clientX - cx;
      var dy = clientY - cy;
      return (dx * dx + dy * dy) <= (rad * rad);
    }

    function normCoords(clientX, clientY) {
      var w = Math.max(1, window.innerWidth);
      var h = Math.max(1, window.innerHeight);
      return { x: clientX / w, y: clientY / h };
    }

    function handlePointerDown(e) {
      if (e.target && (e.target.closest('#btn-sound') || e.target.closest('#btn-reset'))) {
        return;
      }
      e.preventDefault();
      audio.unlock();

      var nc = normCoords(e.clientX, e.clientY);
      var onFootPad = hitElement(padFoot, e.clientX, e.clientY);
      var onHandPad = hitElement(padHand, e.clientX, e.clientY);

      var role = 'CAMERA_OR_STEER';
      if (onFootPad || (!onHandPad && nc.y > 0.56 && nc.x < 0.48)) {
        role = 'FOOT';
        sim.onFootPress(nc.x, nc.y);
      } else if (onHandPad || (!onFootPad && nc.y > 0.56 && nc.x >= 0.52)) {
        role = 'HAND';
        sim.onHandPress(nc.x, nc.y);
      } else if (sim.runner.phase === 'FAIL_SKID_STOP' || sim.runner.phase === 'FAIL_PERCH_STOP') {
        // コミカル失敗中は画面どこをタップしても気持ちよく起き上がる
        sim.recoverFromComicalFail();
      } else if (sim.runner.phase === 'CELEBRATE_100') {
        sim.reset();
      }

      pointers[e.pointerId] = {
        role: role,
        lastX: e.clientX,
        lastY: e.clientY,
        startX: e.clientX,
        startY: e.clientY
      };
    }

    function handlePointerMove(e) {
      var p = pointers[e.pointerId];
      if (!p) return;
      e.preventDefault();

      var w = Math.max(1, window.innerWidth);
      var h = Math.max(1, window.innerHeight);
      var dxNorm = (e.clientX - p.lastX) / w;
      var dyNorm = (e.clientY - p.lastY) / h;
      p.lastX = e.clientX;
      p.lastY = e.clientY;

      if (p.role === 'FOOT') {
        // 足ボタンを押しながら左右ドラッグ → 走行コースを横ステアリング
        sim.onSteerDrag(dxNorm * 1.35);

        // 片手ドラッグ連携：足パッドから手パッド上へ指をスライドさせた場合、自動で「足離し（跳躍）→手押し（手つき待機）」へ繋ぐ
        if (hitElement(padHand, e.clientX, e.clientY)) {
          sim.onFootRelease();
          var nc = normCoords(e.clientX, e.clientY);
          sim.onHandPress(nc.x, nc.y);
          p.role = 'HAND';
        }
      } else if (p.role === 'HAND') {
        sim.onSteerDrag(dxNorm * 1.1);
      } else {
        // 上部3D空間のドラッグ：3D透視カメラの見回し回転＋緩やかな横レーン誘導
        world.addCameraOrbit(-dxNorm * 2.8, dyNorm * 1.6);
        sim.onSteerDrag(dxNorm * 0.85);
      }
    }

    function handlePointerUpOrCancel(e) {
      var p = pointers[e.pointerId];
      if (!p) return;
      delete pointers[e.pointerId];

      if (p.role === 'FOOT') {
        sim.onFootRelease();
      } else if (p.role === 'HAND') {
        sim.onHandRelease();
      }
    }

    window.addEventListener('pointerdown', handlePointerDown, { passive: false });
    window.addEventListener('pointermove', handlePointerMove, { passive: false });
    window.addEventListener('pointerup', handlePointerUpOrCancel, { passive: false });
    window.addEventListener('pointercancel', handlePointerUpOrCancel, { passive: false });

    btnSound.addEventListener('click', function (e) {
      e.stopPropagation();
      var isMuted = audio.toggleMute();
      btnSound.classList.toggle('is-muted', isMuted);
    });

    btnReset.addEventListener('click', function (e) {
      e.stopPropagation();
      audio.unlock();
      sim.reset();
      audio.playRecoverPop();
    });

    window.addEventListener('resize', function () {
      world.resize();
    });

    function processSimEvents() {
      var evs = sim.consumeEvents();
      var M = window.UmatobiMechanism.MechanismSimulator;
      for (var i = 0; i < evs.length; i++) {
        var ev = evs[i];
        if (ev.type === 'TAKEOFF') {
          audio.playTakeoff(ev.data.charge || 0.5);
        } else if (ev.type === 'HAND_PLANT') {
          audio.playHandPlant();
          var hp = M.trackToWorld(sim.runner.s, sim.runner.l, sim.runner.y);
          world.spawnPetalBurst(hp.x, hp.y, hp.z, 8);
        } else if (ev.type === 'HAND_PUSHOFF') {
          audio.playPushoff(ev.data.vaultStyle === 'HIGH_ACRO_SPIN');
        } else if (ev.type === 'HORSE_CLEARED') {
          var isRescue = (ev.data.arrivalState === window.UmatobiMechanism.ARRIVAL_STATES.RESCUE_BOUNCE_CLEAR);
          audio.playHorseClear(ev.data.chainCount || 1, isRescue);
          var cp = M.trackToWorld(sim.runner.s, sim.runner.l, sim.runner.y + 0.3);
          world.spawnPetalBurst(cp.x, cp.y, cp.z, isRescue ? 10 : Math.min(28, 12 + ev.data.chainCount * 2));
        } else if (ev.type === 'MAT_BOUNCE_RESCUE') {
          audio.playMatBounce();
        } else if (ev.type === 'COMICAL_FAIL') {
          audio.playComicalFail();
        } else if (ev.type === 'RECOVER_READY') {
          audio.playRecoverPop();
        } else if (ev.type === 'ALL_100_CLEARED') {
          audio.playGrand100Fanfare();
          var fp = M.trackToWorld(sim.runner.s, sim.runner.l, 1.5);
          world.spawnPetalBurst(fp.x, fp.y, fp.z, 64);
        }
      }

      if (sim.runner.phase === 'RUNNING_CHARGE') {
        audio.playFootstep(sim.runner.vs);
      }
    }

    function updatePadVisuals() {
      var r = sim.runner;
      var horse = sim.getActiveHorse();

      padFoot.classList.toggle('is-pressed', sim.input.footDown);
      padHand.classList.toggle('is-pressed', sim.input.handDown);

      // 待機中は「足」パッドが優しく呼吸して押し始めを誘う
      var inviteFoot = (r.phase === 'READY_IDLE');
      var inviteRecover = (r.phase === 'FAIL_SKID_STOP' || r.phase === 'FAIL_PERCH_STOP' || r.phase === 'CELEBRATE_100');
      padFoot.classList.toggle('cue-pulse', inviteFoot);
      padFoot.classList.toggle('recover-ready', inviteRecover);
      padHand.classList.toggle('recover-ready', inviteRecover);

      // 空中で馬の背に手が届くタイミングでは「手」パッドが黄金色に輝く（文字なしの直感アフォーダンス）
      var handWindow = false;
      if (horse && (r.phase === 'AIR_APPROACH' || r.phase === 'HAND_PLANTED')) {
        var ds = r.s - horse.s;
        var dy = r.y - horse.effectiveBackHeight;
        handWindow = (ds >= -1.35 && ds <= 0.85 && dy >= -0.45);
      }
      padHand.classList.toggle('hand-ready', handWindow);

      // 足パッドのタメ充填リング（緑→琥珀→朱色）
      var footCharge = (r.phase === 'RUNNING_CHARGE') ? r.crouchDepth : 0;
      var footOffset = RING_CIRCUMFERENCE * (1 - Math.min(1, footCharge));
      footRing.style.strokeDashoffset = footOffset.toFixed(2);
      if (footCharge < 0.45) {
        footRing.style.stroke = '#2f855a';
      } else if (footCharge < 0.82) {
        footRing.style.stroke = '#dd6b20';
      } else {
        footRing.style.stroke = '#c53030';
      }

      // 手パッドの支点バネ充填リング（過保持0.58sに近づくと赤く警告変化）
      var handRatio = (r.phase === 'HAND_PLANTED') ? Math.min(1, sim.input.handHoldDuration / 0.58) : 0;
      var handOffset = RING_CIRCUMFERENCE * (1 - handRatio);
      handRing.style.strokeDashoffset = handOffset.toFixed(2);
      handRing.style.stroke = (handRatio > 0.76) ? '#c53030' : '#d69e2e';

      // 横ステアリングに応じたイラストの自然な傾きフィードバック
      var steerTilt = (sim.input.steerTargetL - r.l) * 14;
      footIllust.style.transform = 'translateX(' + (sim.input.steerTargetL * 5).toFixed(1) + 'px) rotate(' + steerTilt.toFixed(1) + 'deg)';
      handIllust.style.transform = sim.input.handDown ? 'scale(0.92) translateY(3px)' : 'scale(1)';
    }

    function frameLoop(now) {
      var dt = Math.min(0.05, Math.max(0.001, (now - lastTimestamp) / 1000));
      lastTimestamp = now;

      sim.step(dt);
      processSimEvents();
      updatePadVisuals();
      world.syncAndRender(sim, dt);

      rafId = window.requestAnimationFrame(frameLoop);
    }

    if (rafId) window.cancelAnimationFrame(rafId);
    world.resize();
    rafId = window.requestAnimationFrame(frameLoop);
  }

  window.addEventListener('load', initApp);
})();
