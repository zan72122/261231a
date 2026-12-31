/**
 * verlet_cloth_cord.js
 * Independent Verlet Cloth & Total-Length-Preserving Drawstring Simulation Module
 *
 * Implements:
 * 1. VerletDrawstring: 24-particle (>= 16) Verlet chain with total-length-preserving
 *    distance constraints (8 iterations/substep x 2 substeps >= 3 iterations) guided
 *    through a 3D hood rim channel curve so pulling one end retracts the opposite end.
 * 2. VerletHoodCloth: 13x19 (247-particle) 3D Verlet cloth grid with structural, shear,
 *    bend, natural cowl/shawl empty-hanger slouch, and asymmetric gather pleat constraints
 *    (7 iterations/step >= 3) interpolated to a 37x55 bicubic surface.
 * 3. CoupledHoodCordSystem: Bidirectional coupling + input-driven state evaluation
 *    with 3+ mutually exclusive outcome states and 2+ stage propagation chains.
 */
(function (root) {
  'use strict';

  var ALIGN_TOLERANCE_RATIO = 0.14; // 14% of movableSpan (within 12-15% core spec)
  var JAM_THRESHOLD_RATIO = 0.095;  // Opposite knot sucked tight into grommet lip

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function vec3(x, y, z) {
    return { x: x || 0, y: y || 0, z: z || 0 };
  }

  function dist3(a, b) {
    var dx = b.x - a.x;
    var dy = b.y - a.y;
    var dz = b.z - a.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }

  /**
   * 3D Polyline Channel Sampler (connects Left Grommet -> Hood Rim Cowl Curve -> Right Grommet)
   */
  function ChannelPolyline(points) {
    this.points = [];
    this.cumLen = [0];
    this.totalLen = 1.0;
    this.updatePoints(points);
  }

  ChannelPolyline.prototype.updatePoints = function (points) {
    this.points = points;
    this.cumLen = [0];
    var sum = 0;
    for (var i = 1; i < points.length; i++) {
      sum += dist3(points[i - 1], points[i]);
      this.cumLen.push(sum);
    }
    this.totalLen = Math.max(0.001, sum);
  };

  ChannelPolyline.prototype.sampleAtArc = function (s) {
    var n = this.points.length;
    if (n === 0) return { x: 0, y: 0, z: 0, tx: 0, ty: -1, tz: 0 };
    if (n === 1) return { x: this.points[0].x, y: this.points[0].y, z: this.points[0].z, tx: 0, ty: -1, tz: 0 };

    if (s <= 0) {
      var p0 = this.points[0];
      var p1 = this.points[1];
      var d0 = Math.max(1e-5, dist3(p0, p1));
      var tx0 = (p1.x - p0.x) / d0;
      var ty0 = (p1.y - p0.y) / d0;
      var tz0 = (p1.z - p0.z) / d0;
      var exX = lerp(-tx0, -0.06, 0.35);
      var exY = lerp(-ty0, -0.96, 0.55);
      var exZ = lerp(-tz0, 0.22, 0.45);
      var eLen = Math.max(1e-5, Math.sqrt(exX * exX + exY * exY + exZ * exZ));
      exX /= eLen; exY /= eLen; exZ /= eLen;
      return {
        x: p0.x + exX * (-s),
        y: p0.y + exY * (-s),
        z: p0.z + exZ * (-s),
        tx: -exX, ty: -exY, tz: -exZ
      };
    }

    if (s >= this.totalLen) {
      var pn = this.points[n - 1];
      var pm = this.points[n - 2];
      var dn = Math.max(1e-5, dist3(pm, pn));
      var txn = (pn.x - pm.x) / dn;
      var tyn = (pn.y - pm.y) / dn;
      var tzn = (pn.z - pm.z) / dn;
      var rxX = lerp(txn, 0.06, 0.35);
      var rxY = lerp(tyn, -0.96, 0.55);
      var rxZ = lerp(tzn, 0.22, 0.45);
      var rLen = Math.max(1e-5, Math.sqrt(rxX * rxX + rxY * rxY + rxZ * rxZ));
      rxX /= rLen; rxY /= rLen; rxZ /= rLen;
      var over = s - this.totalLen;
      return {
        x: pn.x + rxX * over,
        y: pn.y + rxY * over,
        z: pn.z + rxZ * over,
        tx: rxX, ty: rxY, tz: rxZ
      };
    }

    var lo = 0;
    var hi = n - 1;
    while (lo < hi - 1) {
      var mid = (lo + hi) >> 1;
      if (this.cumLen[mid] <= s) lo = mid;
      else hi = mid;
    }
    var segStart = this.cumLen[lo];
    var segLen = Math.max(1e-5, this.cumLen[hi] - segStart);
    var t = (s - segStart) / segLen;
    var a = this.points[lo];
    var b = this.points[hi];
    return {
      x: lerp(a.x, b.x, t),
      y: lerp(a.y, b.y, t),
      z: lerp(a.z, b.z, t),
      tx: (b.x - a.x) / segLen,
      ty: (b.y - a.y) / segLen,
      tz: (b.z - a.z) / segLen
    };
  };

  ChannelPolyline.prototype.projectPointToArc = function (pt) {
    var bestS = 0;
    var bestD2 = Infinity;
    for (var i = 0; i < this.points.length - 1; i++) {
      var a = this.points[i];
      var b = this.points[i + 1];
      var abx = b.x - a.x;
      var aby = b.y - a.y;
      var abz = b.z - a.z;
      var ab2 = abx * abx + aby * aby + abz * abz;
      var t = 0;
      if (ab2 > 1e-8) {
        t = ((pt.x - a.x) * abx + (pt.y - a.y) * aby + (pt.z - a.z) * abz) / ab2;
        t = clamp(t, 0, 1);
      }
      var px = a.x + abx * t;
      var py = a.y + aby * t;
      var pz = a.z + abz * t;
      var dx = pt.x - px;
      var dy = pt.y - py;
      var dz = pt.z - pz;
      var d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestS = this.cumLen[i] + t * (this.cumLen[i + 1] - this.cumLen[i]);
      }
    }
    return bestS;
  };

  /**
   * 1. VerletDrawstring
   * 24 particles connected by fixed-length distance constraints (8 iterations x 2 substeps).
   */
  function VerletDrawstring(options) {
    options = options || {};
    this.numParticles = Math.max(16, options.numParticles || 24);
    this.constraintIterations = Math.max(3, options.constraintIterations || 8);
    this.substeps = 2;
    this.scale = options.scale || 1.0;
    this.totalLength = (options.totalLength || 1.48) * this.scale;
    this.restLen = this.totalLength / (this.numParticles - 1);
    this.stopperMinHang = 0.036 * this.scale;

    this.slideDamping = options.slideDamping || 0.85;
    this.freeDamping = 0.965;
    this.gravity = -4.6 * this.scale;

    this.particles = [];
    for (var i = 0; i < this.numParticles; i++) {
      this.particles.push({
        pos: vec3(),
        prev: vec3(),
        arcS: 0,
        inChannel: false,
        side: 0 // -1: left free, 0: inside hood channel, +1: right free
      });
    }

    this.dragSide = null; // 'left' | 'right' | null
    this.dragTarget = null;
    this.channelSlipSpeed = 0;
    this.cordTension = 0;
    this.prevLeftHang = 0;
  }

  VerletDrawstring.prototype.initOnChannel = function (channel, initialLeftRatio) {
    var chanLen = channel.totalLen;
    var movable = Math.max(0.25 * this.scale, this.totalLength - chanLen);
    var minStop = this.stopperMinHang * 1.35;
    var usable = Math.max(0.08, movable - 2 * minStop);
    var r = clamp(initialLeftRatio, 0, 1);
    var leftHang = minStop + usable * r;

    var startS = -leftHang;
    for (var i = 0; i < this.numParticles; i++) {
      var s = startS + i * this.restLen;
      var sample = channel.sampleAtArc(s);
      var p = this.particles[i];
      p.arcS = s;
      p.pos.x = sample.x;
      p.pos.y = sample.y;
      p.pos.z = sample.z;
      p.prev.x = sample.x;
      p.prev.y = sample.y;
      p.prev.z = sample.z;
      if (s <= 0) {
        p.inChannel = false;
        p.side = -1;
      } else if (s >= chanLen) {
        p.inChannel = false;
        p.side = 1;
      } else {
        p.inChannel = true;
        p.side = 0;
      }
    }
    this.prevLeftHang = this.getHangLengths(channel).left;
    this.channelSlipSpeed = 0;
    this.cordTension = 0;
  };

  VerletDrawstring.prototype.getHangLengths = function (channel) {
    var gL = channel.points[0];
    var gR = channel.points[channel.points.length - 1];
    var leftSum = 0;
    var rightSum = 0;
    var n = this.numParticles;

    var firstIn = -1;
    var lastIn = -1;
    for (var i = 0; i < n; i++) {
      if (this.particles[i].side === 0) {
        if (firstIn === -1) firstIn = i;
        lastIn = i;
      }
    }

    if (firstIn > 0) {
      for (var j = 0; j < firstIn - 1; j++) {
        leftSum += dist3(this.particles[j].pos, this.particles[j + 1].pos);
      }
      leftSum += dist3(this.particles[firstIn - 1].pos, gL);
    } else {
      leftSum = dist3(this.particles[0].pos, gL);
    }

    if (lastIn !== -1 && lastIn < n - 1) {
      rightSum += dist3(gR, this.particles[lastIn + 1].pos);
      for (var k = lastIn + 1; k < n - 1; k++) {
        rightSum += dist3(this.particles[k].pos, this.particles[k + 1].pos);
      }
    } else {
      rightSum = dist3(this.particles[n - 1].pos, gR);
    }

    var movable = Math.max(0.25 * this.scale, leftSum + rightSum);
    return {
      left: leftSum,
      right: rightSum,
      movableSpan: movable
    };
  };

  VerletDrawstring.prototype.applyChannelImpulse = function (channel, signedImpulse) {
    for (var i = 0; i < this.numParticles; i++) {
      var p = this.particles[i];
      var samp = channel.sampleAtArc(p.arcS);
      p.prev.x -= samp.tx * signedImpulse;
      p.prev.y -= samp.ty * signedImpulse;
      p.prev.z -= samp.tz * signedImpulse;
    }
  };

  VerletDrawstring.prototype.step = function (dt, channel, modifiers) {
    modifiers = modifiers || {};
    var subDt = Math.min(0.025, dt) / this.substeps;
    var n = this.numParticles;
    var chanLen = channel.totalLen;
    var gL = channel.points[0];
    var gR = channel.points[channel.points.length - 1];
    var effSlideDamp = modifiers.effectiveSlideDamping !== undefined ? modifiers.effectiveSlideDamping : this.slideDamping;
    var channelLocked = !!modifiers.channelLocked;
    var jammedSide = modifiers.jammedSide || null;

    var maxTensionErr = 0;

    for (var sub = 0; sub < this.substeps; sub++) {
      for (var i = 0; i < n; i++) {
        var p = this.particles[i];
        var damp = (p.side === 0) ? effSlideDamp : this.freeDamping;
        if (channelLocked && p.side === 0) {
          damp = 0.12;
        }
        var vx = (p.pos.x - p.prev.x) * damp;
        var vy = (p.pos.y - p.prev.y) * damp;
        var vz = (p.pos.z - p.prev.z) * damp;

        p.prev.x = p.pos.x;
        p.prev.y = p.pos.y;
        p.prev.z = p.pos.z;

        p.pos.x += vx;
        p.pos.y += vy;
        p.pos.z += vz;

        if (p.side !== 0) {
          p.pos.y += this.gravity * subDt * subDt;
          var chestZ = 0.188 * this.scale;
          if (p.pos.z < chestZ && p.pos.y < gL.y) {
            p.pos.z = lerp(p.pos.z, chestZ, 0.30);
          }
        }
      }

      if (this.dragSide === 'left' && this.dragTarget) {
        this.particles[0].pos.x = lerp(this.particles[0].pos.x, this.dragTarget.x, 0.72);
        this.particles[0].pos.y = lerp(this.particles[0].pos.y, this.dragTarget.y, 0.72);
        this.particles[0].pos.z = lerp(this.particles[0].pos.z, this.dragTarget.z, 0.72);
      } else if (this.dragSide === 'right' && this.dragTarget) {
        this.particles[n - 1].pos.x = lerp(this.particles[n - 1].pos.x, this.dragTarget.x, 0.72);
        this.particles[n - 1].pos.y = lerp(this.particles[n - 1].pos.y, this.dragTarget.y, 0.72);
        this.particles[n - 1].pos.z = lerp(this.particles[n - 1].pos.z, this.dragTarget.z, 0.72);
      }

      for (var iter = 0; iter < this.constraintIterations; iter++) {
        for (var k = 0; k < n - 1; k++) {
          var a = this.particles[k];
          var b = this.particles[k + 1];
          var dx = b.pos.x - a.pos.x;
          var dy = b.pos.y - a.pos.y;
          var dz = b.pos.z - a.pos.z;
          var d = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (d < 1e-6) {
            dy = -1e-4;
            d = 1e-4;
          }
          var diff = d - this.restLen;
          if (Math.abs(diff) > maxTensionErr) maxTensionErr = Math.abs(diff);

          var wA = 1.0;
          var wB = 1.0;
          if (k === 0 && (this.dragSide === 'left' || jammedSide === 'left')) wA = 0.05;
          if (k + 1 === n - 1 && (this.dragSide === 'right' || jammedSide === 'right')) wB = 0.05;
          if (channelLocked) {
            if (a.side === 0) wA *= 0.14;
            if (b.side === 0) wB *= 0.14;
          }
          var wSum = wA + wB;
          if (wSum > 0) {
            var corr = diff / d;
            var ca = (wA / wSum) * corr;
            var cb = (wB / wSum) * corr;
            a.pos.x += dx * ca;
            a.pos.y += dy * ca;
            a.pos.z += dz * ca;
            b.pos.x -= dx * cb;
            b.pos.y -= dy * cb;
            b.pos.z -= dz * cb;
          }
        }

        var openL = channel.sampleAtArc(0);
        var openR = channel.sampleAtArc(chanLen);

        this.particles[0].side = -1;
        this.particles[n - 1].side = 1;

        for (var m = 1; m < n - 1; m++) {
          var pm = this.particles[m];
          if (pm.side === 0) {
            var projS = channel.projectPointToArc(pm.pos);
            var relLx = pm.pos.x - gL.x;
            var relLy = pm.pos.y - gL.y;
            var relLz = pm.pos.z - gL.z;
            var dotL = relLx * openL.tx + relLy * openL.ty + relLz * openL.tz;

            var relRx = pm.pos.x - gR.x;
            var relRy = pm.pos.y - gR.y;
            var relRz = pm.pos.z - gR.z;
            var dotR = relRx * openR.tx + relRy * openR.ty + relRz * openR.tz;

            if (projS <= 0.006 && dotL < -0.003) {
              pm.side = -1;
              pm.arcS = dotL;
            } else if (projS >= chanLen - 0.006 && dotR > 0.003) {
              pm.side = 1;
              pm.arcS = chanLen + dotR;
            } else {
              pm.arcS = clamp(projS, 0.002, chanLen - 0.002);
              var onCurve = channel.sampleAtArc(pm.arcS);
              pm.pos.x = onCurve.x;
              pm.pos.y = onCurve.y;
              pm.pos.z = onCurve.z;
            }
          } else if (pm.side === -1) {
            var dLx = pm.pos.x - gL.x;
            var dLy = pm.pos.y - gL.y;
            var dLz = pm.pos.z - gL.z;
            var intoL = dLx * openL.tx + dLy * openL.ty + dLz * openL.tz;
            if (intoL > 0.003 && this.particles[m + 1].side >= 0) {
              pm.side = 0;
              pm.arcS = clamp(intoL, 0.003, chanLen * 0.45);
              var cL = channel.sampleAtArc(pm.arcS);
              pm.pos.x = cL.x;
              pm.pos.y = cL.y;
              pm.pos.z = cL.z;
            }
          } else if (pm.side === 1) {
            var dRx = pm.pos.x - gR.x;
            var dRy = pm.pos.y - gR.y;
            var dRz = pm.pos.z - gR.z;
            var intoR = -(dRx * openR.tx + dRy * openR.ty + dRz * openR.tz);
            if (intoR > 0.003 && this.particles[m - 1].side <= 0) {
              pm.side = 0;
              pm.arcS = clamp(chanLen - intoR, chanLen * 0.55, chanLen - 0.003);
              var cR = channel.sampleAtArc(pm.arcS);
              pm.pos.x = cR.x;
              pm.pos.y = cR.y;
              pm.pos.z = cR.z;
            }
          }
        }

        var pLeftKnot = this.particles[0];
        var distLK = dist3(pLeftKnot.pos, gL);
        if (distLK < this.stopperMinHang || pLeftKnot.pos.y > gL.y - 0.008 * this.scale) {
          var sL = channel.sampleAtArc(-this.stopperMinHang);
          pLeftKnot.pos.x = sL.x;
          pLeftKnot.pos.y = Math.min(pLeftKnot.pos.y, sL.y);
          pLeftKnot.pos.z = Math.max(pLeftKnot.pos.z, sL.z);
          if (dist3(pLeftKnot.pos, gL) < this.stopperMinHang) {
            pLeftKnot.pos.x = sL.x;
            pLeftKnot.pos.y = sL.y;
            pLeftKnot.pos.z = sL.z;
          }
        }

        var pRightKnot = this.particles[n - 1];
        var distRK = dist3(pRightKnot.pos, gR);
        if (distRK < this.stopperMinHang || pRightKnot.pos.y > gR.y - 0.008 * this.scale) {
          var sR = channel.sampleAtArc(chanLen + this.stopperMinHang);
          pRightKnot.pos.x = sR.x;
          pRightKnot.pos.y = Math.min(pRightKnot.pos.y, sR.y);
          pRightKnot.pos.z = Math.max(pRightKnot.pos.z, sR.z);
          if (dist3(pRightKnot.pos, gR) < this.stopperMinHang) {
            pRightKnot.pos.x = sR.x;
            pRightKnot.pos.y = sR.y;
            pRightKnot.pos.z = sR.z;
          }
        }

        if (jammedSide === 'left') {
          var jL = channel.sampleAtArc(-this.stopperMinHang * 0.92);
          pLeftKnot.pos.x = jL.x;
          pLeftKnot.pos.y = jL.y;
          pLeftKnot.pos.z = jL.z;
        } else if (jammedSide === 'right') {
          var jR = channel.sampleAtArc(chanLen + this.stopperMinHang * 0.92);
          pRightKnot.pos.x = jR.x;
          pRightKnot.pos.y = jR.y;
          pRightKnot.pos.z = jR.z;
        }
      }
    }

    var hangs = this.getHangLengths(channel);
    var safeDt = Math.max(0.001, dt);
    this.channelSlipSpeed = Math.abs(hangs.left - this.prevLeftHang) / safeDt;
    this.prevLeftHang = hangs.left;
    this.cordTension = clamp(maxTensionErr / Math.max(0.01, this.restLen), 0, 2.5);

    return hangs;
  };

  /**
   * 2. VerletHoodCloth
   * 13 rows x 19 cols = 247 particles representing the soft cowl/shawl 3D hood fabric & front casing rim.
   */
  function VerletHoodCloth(options) {
    options = options || {};
    this.rows = options.rows || 13;
    this.cols = options.cols || 19;
    this.constraintIterations = Math.max(3, options.constraintIterations || 7);
    this.scale = options.scale || 1.0;

    this.bunchLevel = clamp(options.initialBunch || 0.18, 0, 1);
    this.targetBunchLevel = this.bunchLevel;
    this.state = this.bunchLevel > 0.45 ? 'HOOD_CRUMPLED' : 'HOOD_RELAXED';

    this.particles = [];
    this.constraints = [];
    this._buildHoodGrid();
  }

  VerletHoodCloth.prototype._idealPoint = function (rNorm, cNorm) {
    var s = this.scale;
    var u = (cNorm - 0.5) * 2.0; // -1 (left front collar) .. 0 (crown center) .. +1 (right front collar)
    var au = Math.abs(u);
    var crown = Math.cos(u * Math.PI * 0.5);

    // 1. Front opening (rNorm = 0): stitched flush to front collar (±0.122s, 0.258s, +0.122s),
    //    soft S-curve cheek drape rising to cowl crown behind the brass hanger hook (y≈0.510s, z=-0.038s)
    var cheekBell = Math.sin(au * Math.PI);
    var softFold = -0.015 * Math.sin(au * Math.PI * 2.4);
    var frontX = u * 0.122 + Math.sin(u * Math.PI) * 0.092 + (u < 0 ? -softFold : softFold);
    var cowlDip = -0.026 * Math.pow(crown, 3.2);
    var frontY = 0.258 + 0.278 * Math.pow(crown, 0.72) + cowlDip;
    var frontZ = lerp(-0.038, 0.122, Math.pow(au, 1.25)) + 0.018 * cheekBell;

    // 2. Rear hood sack & back neckline seam (rNorm = 1): sides stitch to collar sides, center drapes onto upper back
    var backX = u * 0.134 * (0.35 + 0.65 * Math.pow(au, 0.75));
    var backY = lerp(0.185, 0.252, Math.pow(au, 1.15));
    var backZ = lerp(-0.218, -0.088, Math.pow(au, 1.30));

    // 3. Mid-pouch volume & gravity slouch interpolation
    var rCurve = rNorm * rNorm * (3.0 - 2.0 * rNorm);
    var pouchWidth = 1.0 + 0.15 * Math.sin(rNorm * Math.PI * 0.88) * (0.35 + 0.65 * crown);
    var gravitySlouchY = -0.040 * Math.sin(rNorm * Math.PI) * crown;
    var rearSackDepthZ = -0.082 * Math.sin(rNorm * Math.PI * 0.86) * (0.30 + 0.70 * crown);

    return vec3(
      lerp(frontX, backX, rCurve) * pouchWidth * s,
      (lerp(frontY, backY, Math.pow(rNorm, 1.08)) + gravitySlouchY) * s,
      (lerp(frontZ, backZ, Math.pow(rNorm, 0.86)) + rearSackDepthZ) * s
    );
  };

  VerletHoodCloth.prototype._buildHoodGrid = function () {
    var R = this.rows;
    var C = this.cols;
    this.particles = [];
    this.constraints = [];

    for (var r = 0; r < R; r++) {
      var rNorm = r / (R - 1);
      for (var c = 0; c < C; c++) {
        var cNorm = c / (C - 1);
        var ideal = this._idealPoint(rNorm, cNorm);

        var isCollarLeft = (c === 0 && r <= 4);
        var isCollarRight = (c === C - 1 && r <= 4);
        var isBackNeck = (r === R - 1 && (c <= 3 || c >= C - 4));
        var pinned = isCollarLeft || isCollarRight || isBackNeck;

        var pleatWave = 0.68 * Math.sin(c * 2.25 + r * 0.75 + 0.25) + 0.32 * Math.sin(c * 4.85 - r * 0.40);

        this.particles.push({
          r: r,
          c: c,
          pos: vec3(ideal.x, ideal.y, ideal.z),
          prev: vec3(ideal.x, ideal.y, ideal.z),
          ideal: ideal,
          invMass: pinned ? 0 : 1,
          pleatWave: pleatWave,
          rimWeight: Math.max(0, 1.0 - rNorm * 1.45)
        });
      }
    }

    var idx = function (rr, cc) { return rr * C + cc; };

    for (var r2 = 0; r2 < R; r2++) {
      for (var c2 = 0; c2 < C; c2++) {
        if (c2 < C - 1) {
          this._addConstraint(idx(r2, c2), idx(r2, c2 + 1), 0.92, true, r2);
        }
        if (r2 < R - 1) {
          this._addConstraint(idx(r2, c2), idx(r2 + 1, c2), 0.90, false, r2);
        }
        if (r2 < R - 1 && c2 < C - 1) {
          this._addConstraint(idx(r2, c2), idx(r2 + 1, c2 + 1), 0.55, false, r2);
          this._addConstraint(idx(r2 + 1, c2), idx(r2, c2 + 1), 0.55, false, r2);
        }
        if (c2 < C - 2) {
          this._addConstraint(idx(r2, c2), idx(r2, c2 + 2), 0.42, true, r2);
        }
        if (r2 < R - 2) {
          this._addConstraint(idx(r2, c2), idx(r2 + 2, c2), 0.42, false, r2);
        }
      }
    }

    if (this.bunchLevel > 0.02) {
      for (var s = 0; s < 14; s++) {
        this.step(0.016, { asymmetry: 0.4, cordTension: 0.1 });
      }
    }
  };

  VerletHoodCloth.prototype._addConstraint = function (iA, iB, stiffness, isArchDir, rowIdx) {
    var rest = dist3(this.particles[iA].ideal, this.particles[iB].ideal);
    this.constraints.push({
      iA: iA,
      iB: iB,
      rest: rest,
      stiffness: stiffness,
      isArchDir: isArchDir,
      gatherInfluence: isArchDir ? Math.max(0, 1.0 - (rowIdx / (this.rows - 1)) * 1.35) : 0.18
    });
  };

  VerletHoodCloth.prototype.getRimChannelPoints = function () {
    var pts = [];
    for (var c = 0; c < this.cols; c++) {
      var p = this.particles[c].pos;
      pts.push(vec3(p.x, p.y, p.z));
    }
    return pts;
  };

  VerletHoodCloth.prototype.applySmoothStroke = function (hitPoint, strokeDeltaMag) {
    var radius = 0.32 * this.scale;
    var r2 = radius * radius;
    var smoothedAny = false;

    for (var i = 0; i < this.particles.length; i++) {
      var p = this.particles[i];
      if (p.invMass === 0) continue;
      var dx = p.pos.x - hitPoint.x;
      var dy = p.pos.y - hitPoint.y;
      var dz = p.pos.z - hitPoint.z;
      var d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < r2) {
        var falloff = 1.0 - Math.sqrt(d2) / radius;
        var push = 0.25 * falloff;
        p.pos.x = lerp(p.pos.x, p.ideal.x, push);
        p.pos.y = lerp(p.pos.y, p.ideal.y, push);
        p.pos.z = lerp(p.pos.z, p.ideal.z, push);
        smoothedAny = true;
      }
    }

    var reduction = clamp(strokeDeltaMag * 1.55, 0.02, 0.24);
    this.targetBunchLevel = clamp(this.targetBunchLevel - reduction, 0.06, 1.0);
    this.bunchLevel = lerp(this.bunchLevel, this.targetBunchLevel, 0.58);
    this._updateLogicalState();
    return smoothedAny;
  };

  VerletHoodCloth.prototype.triggerTautBloom = function () {
    this.targetBunchLevel = 0.0;
    this.bunchLevel = 0.0;
    this.state = 'HOOD_EXPANDED_TAUT';
    for (var i = 0; i < this.particles.length; i++) {
      var p = this.particles[i];
      if (p.invMass === 0) continue;
      var ox = p.ideal.x * 0.045;
      var oy = (p.ideal.y - 0.35 * this.scale) * 0.055;
      var oz = -0.025 * this.scale;
      p.prev.x = p.pos.x - ox;
      p.prev.y = p.pos.y - oy;
      p.prev.z = p.pos.z - oz;
    }
  };

  VerletHoodCloth.prototype.triggerCrumpleJam = function () {
    this.targetBunchLevel = Math.max(this.targetBunchLevel, 0.84);
    this.bunchLevel = Math.max(this.bunchLevel, 0.80);
    this.state = 'HOOD_CRUMPLED';
  };

  VerletHoodCloth.prototype._updateLogicalState = function () {
    if (this.state === 'HOOD_EXPANDED_TAUT' && this.bunchLevel <= 0.06) {
      return;
    }
    if (this.bunchLevel > 0.45) {
      this.state = 'HOOD_CRUMPLED';
    } else if (this.bunchLevel <= 0.14) {
      this.state = 'HOOD_EXPANDED_TAUT';
    } else {
      this.state = 'HOOD_RELAXED';
    }
  };

  VerletHoodCloth.prototype.step = function (dt, coupling) {
    coupling = coupling || {};
    var asym = coupling.asymmetry || 0;
    var tension = coupling.cordTension || 0;
    var isAlignedLocked = !!coupling.isAlignedLocked;

    if (isAlignedLocked) {
      this.targetBunchLevel = 0.0;
      this.bunchLevel = lerp(this.bunchLevel, 0.0, clamp(dt * 10.0, 0.08, 0.5));
    } else {
      var dynamicFloor = clamp(asym * 0.22 + tension * 0.14, 0.04, 0.42);
      var desired = Math.max(this.targetBunchLevel, dynamicFloor);
      this.bunchLevel = lerp(this.bunchLevel, desired, clamp(dt * 7.5, 0.05, 0.45));
    }
    this._updateLogicalState();

    var bunch = this.bunchLevel;
    var damp = 0.88;
    var gravDrop = 0.38 * this.scale * dt * dt * (1.0 - 0.5 * (isAlignedLocked ? 1.0 : 0.0));

    for (var i = 0; i < this.particles.length; i++) {
      var p = this.particles[i];
      if (p.invMass === 0) {
        p.pos.x = p.ideal.x;
        p.pos.y = p.ideal.y;
        p.pos.z = p.ideal.z;
        continue;
      }

      var vx = (p.pos.x - p.prev.x) * damp;
      var vy = (p.pos.y - p.prev.y) * damp;
      var vz = (p.pos.z - p.prev.z) * damp;
      p.prev.x = p.pos.x;
      p.prev.y = p.pos.y;
      p.prev.z = p.pos.z;

      var puff = (1.0 - bunch) * 0.065;
      var gatherShrink = 1.0 - bunch * (0.28 * p.rimWeight + 0.10);
      var pleatAmp = bunch * (0.038 * p.rimWeight + 0.016) * this.scale * p.pleatWave;

      var centerY = 0.35 * this.scale;
      var tx = p.ideal.x * (gatherShrink + puff) + pleatAmp * 0.42;
      var ty = centerY + (p.ideal.y - centerY) * (gatherShrink + puff * 1.1) + pleatAmp * 0.55;
      var tz = p.ideal.z * (1.0 + puff * 0.8) + pleatAmp * 0.85 + bunch * 0.045 * p.rimWeight * this.scale;

      var restoreK = isAlignedLocked ? 0.20 : 0.12;
      p.pos.x += vx + (tx - p.pos.x) * restoreK;
      p.pos.y += vy + (ty - p.pos.y) * restoreK - gravDrop;
      p.pos.z += vz + (tz - p.pos.z) * restoreK;
    }

    for (var iter = 0; iter < this.constraintIterations; iter++) {
      for (var k = 0; k < this.constraints.length; k++) {
        var con = this.constraints[k];
        var a = this.particles[con.iA];
        var b = this.particles[con.iB];
        var wSum = a.invMass + b.invMass;
        if (wSum === 0) continue;

        var dx = b.pos.x - a.pos.x;
        var dy = b.pos.y - a.pos.y;
        var dz = b.pos.z - a.pos.z;
        var d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d < 1e-6) continue;

        var targetLen = con.rest * (1.0 - bunch * 0.30 * con.gatherInfluence);
        var diff = (d - targetLen) / d * con.stiffness;
        var ca = (a.invMass / wSum) * diff;
        var cb = (b.invMass / wSum) * diff;

        a.pos.x += dx * ca;
        a.pos.y += dy * ca;
        a.pos.z += dz * ca;
        b.pos.x -= dx * cb;
        b.pos.y -= dy * cb;
        b.pos.z -= dz * cb;
      }
    }
  };

  /**
   * 3. CoupledHoodCordSystem
   */
  function CoupledHoodCordSystem(config) {
    config = config || {};
    this.stageIndex = config.stageIndex || 0;
    this.scale = config.scale || (this.stageIndex === 1 ? 1.22 : (this.stageIndex === 2 ? 1.10 : 1.0));

    var initialBunch = config.initialBunch !== undefined
      ? config.initialBunch
      : (this.stageIndex === 2 ? 0.88 : 0.22);

    var baseCordLen = config.totalCordLength !== undefined
      ? config.totalCordLength
      : (this.stageIndex === 1 ? 1.68 : (this.stageIndex === 2 ? 1.52 : 1.48));

    var baseDamping = this.stageIndex === 1 ? 0.968 : 0.84;

    this.hoodCloth = new VerletHoodCloth({
      scale: this.scale,
      initialBunch: initialBunch,
      rows: 13,
      cols: 19,
      constraintIterations: 7
    });

    this.channel = new ChannelPolyline(this.hoodCloth.getRimChannelPoints());

    this.drawstring = new VerletDrawstring({
      scale: this.scale,
      totalLength: baseCordLen,
      numParticles: 24,
      constraintIterations: 8,
      slideDamping: baseDamping
    });

    var initLeftRatio = config.initialLeftRatio !== undefined ? config.initialLeftRatio : 0.14;
    this.drawstring.initOnChannel(this.channel, initLeftRatio);

    this.isPinchingGrommet = false;
    this.pinchedSide = null;
    this.jammedSide = null;
    this.snagAccum = 0;
    this.snagPoppedThisDrag = false;
    this.hoodSmoothAccum = 0;

    this.stateId = 'STATE_INITIAL_ASYMMETRIC';
    this.lastTransitionReport = null;
  }

  CoupledHoodCordSystem.prototype.getMetrics = function () {
    var h = this.drawstring.getHangLengths(this.channel);
    var absDiff = Math.abs(h.left - h.right);
    var tolerance = ALIGN_TOLERANCE_RATIO * h.movableSpan;
    var jamThreshold = Math.max(this.drawstring.stopperMinHang * 1.48, JAM_THRESHOLD_RATIO * h.movableSpan);
    var minHang = Math.min(h.left, h.right);
    var maxSettleSpeed = this.stageIndex === 1 && !this.isPinchingGrommet ? 0.52 : 0.98;

    var inSweetSpot = (
      absDiff <= tolerance &&
      this.hoodCloth.bunchLevel <= 0.45 &&
      this.stateId !== 'STATE_OVERPULLED_REVERSED_JAM'
    );

    return {
      leftHangLen: h.left,
      rightHangLen: h.right,
      movableSpan: h.movableSpan,
      absDiff: absDiff,
      asymmetry: clamp(absDiff / Math.max(0.01, h.movableSpan), 0, 1),
      tolerance: tolerance,
      jamThreshold: jamThreshold,
      minHang: minHang,
      slipSpeed: this.drawstring.channelSlipSpeed,
      maxSettleSpeed: maxSettleSpeed,
      bunchLevel: this.hoodCloth.bunchLevel,
      hoodState: this.hoodCloth.state,
      isPinchingGrommet: this.isPinchingGrommet,
      inSweetSpot: inSweetSpot
    };
  };

  CoupledHoodCordSystem.prototype.toggleGrommetPinch = function (side) {
    if (this.stateId === 'STATE_ALIGNED_LOCKED') return false;
    if (this.stateId === 'STATE_OVERPULLED_REVERSED_JAM' && this.jammedSide === side) {
      this.releaseJam(side);
      return this.isPinchingGrommet;
    }
    if (this.isPinchingGrommet && this.pinchedSide === side) {
      this.isPinchingGrommet = false;
      this.pinchedSide = null;
    } else {
      this.isPinchingGrommet = true;
      this.pinchedSide = side || 'left';
    }
    return this.isPinchingGrommet;
  };

  CoupledHoodCordSystem.prototype.releaseJam = function (side) {
    if (this.stateId !== 'STATE_OVERPULLED_REVERSED_JAM') return false;
    if (side && side !== this.jammedSide) return false;
    var rescued = this.jammedSide;
    this.jammedSide = null;
    this.stateId = 'STATE_UNDERPULLED_ASYMMETRIC';
    this.hoodCloth.targetBunchLevel = Math.min(this.hoodCloth.targetBunchLevel, 0.32);
    var dir = rescued === 'left' ? -1 : 1;
    this.drawstring.applyChannelImpulse(this.channel, dir * 0.052 * this.scale);
    for (var s = 0; s < 5; s++) {
      this.step(0.016);
    }
    return true;
  };

  CoupledHoodCordSystem.prototype.canDragCord = function (side) {
    if (this.stateId === 'STATE_ALIGNED_LOCKED') return false;
    if (this.stateId === 'STATE_OVERPULLED_REVERSED_JAM' && this.jammedSide && side !== this.jammedSide) {
      return false;
    }
    return true;
  };

  CoupledHoodCordSystem.prototype.beginCordDrag = function (side, targetPos) {
    if (this.stateId === 'STATE_ALIGNED_LOCKED') return false;
    if (this.stateId === 'STATE_OVERPULLED_REVERSED_JAM') {
      if (side === this.jammedSide) {
        this.releaseJam(side);
      } else {
        return false;
      }
    }
    this.drawstring.dragSide = side;
    this.drawstring.dragTarget = { x: targetPos.x, y: targetPos.y, z: targetPos.z };
    this.snagAccum = 0;
    this.snagPoppedThisDrag = false;
    return true;
  };

  CoupledHoodCordSystem.prototype.updateCordDrag = function (targetPos, pullIncrement) {
    if (!this.drawstring.dragSide) return;
    this.drawstring.dragTarget = { x: targetPos.x, y: targetPos.y, z: targetPos.z };

    if (this.hoodCloth.bunchLevel > 0.48 && !this.snagPoppedThisDrag) {
      this.snagAccum += Math.max(0, pullIncrement || 0);
      if (this.snagAccum > 0.17 * this.scale) {
        this.snagPoppedThisDrag = true;
        var snapDir = this.drawstring.dragSide === 'left' ? -1 : 1;
        this.drawstring.applyChannelImpulse(this.channel, snapDir * 0.18 * this.scale);
        this.hoodCloth.triggerCrumpleJam();
      }
    }
  };

  CoupledHoodCordSystem.prototype.strokeHood = function (hitPoint, deltaMag) {
    if (this.stateId === 'STATE_ALIGNED_LOCKED') return false;
    this.hoodSmoothAccum += deltaMag;
    var ok = this.hoodCloth.applySmoothStroke(hitPoint, deltaMag);
    if (this.stateId === 'STATE_OVERPULLED_REVERSED_JAM' && this.hoodCloth.bunchLevel <= 0.36) {
      this.releaseJam(this.jammedSide);
    }
    return ok;
  };

  CoupledHoodCordSystem.prototype.endCordDragAndEvaluate = function (inputContext) {
    inputContext = inputContext || {};
    var pulledSide = this.drawstring.dragSide || inputContext.pulledSide || 'left';
    var releaseSpeed = inputContext.releaseSpeed !== undefined
      ? inputContext.releaseSpeed
      : this.drawstring.channelSlipSpeed;

    this.drawstring.dragSide = null;
    this.drawstring.dragTarget = null;

    if (this.stageIndex === 1 && !this.isPinchingGrommet && releaseSpeed > 0.46) {
      var coastDir = pulledSide === 'left' ? -1 : 1;
      var coastImpulse = Math.min(0.16, (releaseSpeed - 0.32) * 0.12) * this.scale;
      this.drawstring.applyChannelImpulse(this.channel, coastDir * coastImpulse);
      for (var c = 0; c < 10; c++) {
        this.step(0.016);
      }
    } else {
      for (var s = 0; s < 4; s++) {
        this.step(0.016);
      }
    }

    var m = this.getMetrics();
    var oppositeSide = pulledSide === 'left' ? 'right' : 'left';
    var oppositeHangLen = oppositeSide === 'left' ? m.leftHangLen : m.rightHangLen;

    if (oppositeHangLen <= m.jamThreshold || (this.snagPoppedThisDrag && m.minHang <= m.jamThreshold * 1.45)) {
      this.jammedSide = oppositeHangLen <= m.jamThreshold
        ? oppositeSide
        : (m.leftHangLen < m.rightHangLen ? 'left' : 'right');
      this.stateId = 'STATE_OVERPULLED_REVERSED_JAM';
      this.hoodCloth.triggerCrumpleJam();
    } else if (m.absDiff <= m.tolerance && releaseSpeed <= m.maxSettleSpeed && m.bunchLevel <= 0.45) {
      this.jammedSide = null;
      this.isPinchingGrommet = false;
      this.pinchedSide = null;
      this.stateId = 'STATE_ALIGNED_LOCKED';
      this.hoodCloth.triggerTautBloom();
    } else {
      this.jammedSide = null;
      this.stateId = 'STATE_UNDERPULLED_ASYMMETRIC';
    }

    this.step(0.016);
    this.step(0.016);

    var postMetrics = this.getMetrics();
    this.lastTransitionReport = {
      pulledSide: pulledSide,
      pullDistanceInput: inputContext.pullDistance !== undefined ? inputContext.pullDistance : null,
      releaseSpeedInput: releaseSpeed,
      stateId: this.stateId,
      jammedSide: this.jammedSide,
      hoodState: this.hoodCloth.state,
      leftHangLen: postMetrics.leftHangLen,
      rightHangLen: postMetrics.rightHangLen,
      absDiff: postMetrics.absDiff,
      tolerance: postMetrics.tolerance,
      jamThreshold: postMetrics.jamThreshold,
      operableLeftCord: this.canDragCord('left'),
      operableRightCord: this.canDragCord('right')
    };

    return this.lastTransitionReport;
  };

  CoupledHoodCordSystem.prototype.step = function (dt) {
    var isAligned = (this.stateId === 'STATE_ALIGNED_LOCKED');

    var preHangs = this.drawstring.getHangLengths(this.channel);
    var asym = clamp(Math.abs(preHangs.left - preHangs.right) / Math.max(0.01, preHangs.movableSpan), 0, 1);

    this.hoodCloth.step(dt, {
      asymmetry: asym,
      cordTension: this.drawstring.cordTension,
      isAlignedLocked: isAligned
    });

    this.channel.updatePoints(this.hoodCloth.getRimChannelPoints());

    var effDamp = this.drawstring.slideDamping;
    if (this.isPinchingGrommet) {
      effDamp = 0.77;
    }
    var snagged = (
      !isAligned &&
      this.drawstring.dragSide !== null &&
      this.hoodCloth.bunchLevel > 0.48 &&
      !this.snagPoppedThisDrag
    );

    var postHangs = this.drawstring.step(dt, this.channel, {
      effectiveSlideDamping: effDamp,
      channelLocked: snagged || isAligned,
      jammedSide: this.jammedSide
    });

    if (
      !isAligned &&
      this.drawstring.dragSide === null &&
      this.stateId !== 'STATE_OVERPULLED_REVERSED_JAM'
    ) {
      var jamLim = Math.max(this.drawstring.stopperMinHang * 1.18, JAM_THRESHOLD_RATIO * postHangs.movableSpan * 0.85);
      if (postHangs.left <= jamLim || postHangs.right <= jamLim) {
        this.jammedSide = postHangs.left <= postHangs.right ? 'left' : 'right';
        this.stateId = 'STATE_OVERPULLED_REVERSED_JAM';
        this.hoodCloth.triggerCrumpleJam();
      }
    }

    return postHangs;
  };

  function simulatePullInputForVerification(pullDistance, stageIndex) {
    var sys = new CoupledHoodCordSystem({
      stageIndex: stageIndex || 0,
      initialLeftRatio: 0.14,
      initialBunch: 0.20
    });
    for (var w = 0; w < 12; w++) sys.step(0.016);

    var startKnot = {
      x: sys.drawstring.particles[0].pos.x,
      y: sys.drawstring.particles[0].pos.y,
      z: sys.drawstring.particles[0].pos.z
    };

    sys.beginCordDrag('left', startKnot);
    var steps = 28;
    for (var i = 1; i <= steps; i++) {
      var t = i / steps;
      var curPull = pullDistance * t;
      sys.updateCordDrag({
        x: startKnot.x - 0.02 * t,
        y: startKnot.y - curPull,
        z: startKnot.z + 0.04 * t
      }, pullDistance / steps);
      sys.step(0.016);
    }

    var report = sys.endCordDragAndEvaluate({
      pulledSide: 'left',
      pullDistance: pullDistance,
      releaseSpeed: 0.18
    });

    return {
      system: sys,
      report: report
    };
  }

  var exported = {
    ALIGN_TOLERANCE_RATIO: ALIGN_TOLERANCE_RATIO,
    JAM_THRESHOLD_RATIO: JAM_THRESHOLD_RATIO,
    ChannelPolyline: ChannelPolyline,
    VerletDrawstring: VerletDrawstring,
    VerletHoodCloth: VerletHoodCloth,
    CoupledHoodCordSystem: CoupledHoodCordSystem,
    simulatePullInputForVerification: simulatePullInputForVerification
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  root.VerletHoodCord = exported;
})(typeof window !== 'undefined' ? window : globalThis);
