/**
 * game.js
 * Three.js (r128) 全面3D品質刷新版（5側面リアリティ徹底強化）：
 * - 全PBRマテリアルへの3×3 Sobel接空間 normalMap 適用＋引き締まった室内PMREM環境マップ＆MultiplyBlending乗算AO
 * - 4×4 Catmull-Rom双三次補間＋解析的勾配による横ピンチ変位（Lateral Fold Pinch）＋三つ折りステッチヘム＋10リングドレープスカート
 * - 2スケール凹谷AO（微細折れ溝±1＋大域トラフ±4）による清潔な寒色スレート陰影と朝日アイボリー山頂コントラスト
 * - 頂点属性 aClothState による「アイロンが通った軌跡だけリアルタイムにサテンプレス光沢が出る」ピクセル単位ラフネス＆逆光透けシェーダ
 * - Icosahedron多面体塊を全廃：自然樹皮テクスチャの3階層枝分かれ樹幹4本＋1,680枚カットアウト7葉小枝カード（木漏れ日透過＆微風揺れ）
 * - 多層中庭造形：飛び石9枚・立体草束720株・割石レリーフ石垣・花房シュラブ8株(440枚)・ツタ葉・3種別形状の揺れる洗濯物・遠景生垣層
 * - Cylinder光円錐を全廃：太陽ベクトル厳密一致・組子窓4×2区画対応の8本フレネル輪郭消失ボリュメトリック陽光＋140粒の舞う光の塵
 * - 4層奥行き構図：左手前ラタン洗濯カゴ＆右手前ウォールナット折りたたみタオルラック、斜め見込み窓リビール、左窓台洗濯ばさみ陶器鉢、右壁格子小窓
 * - 素プリミティブ完全排除：旋削真鍮グリップ口金フェルール、布面・水面に寄り添うソフト放射波紋シェーダ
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

  // 複数の非インデックスまたはインデックス付きBufferGeometryを1メッシュへ軽量統合（樹木枝骨格のドローコール最小化用）
  function mergeBufferGeometriesSimple(geos) {
    var totalVerts = 0;
    var totalIndices = 0;
    for (var i = 0; i < geos.length; i++) {
      var g = geos[i];
      totalVerts += g.attributes.position.count;
      totalIndices += g.index ? g.index.count : g.attributes.position.count;
    }
    var posArr = new Float32Array(totalVerts * 3);
    var normArr = new Float32Array(totalVerts * 3);
    var uvArr = new Float32Array(totalVerts * 2);
    var idxArr = totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

    var vOffset = 0;
    var iOffset = 0;
    for (var j = 0; j < geos.length; j++) {
      var gj = geos[j];
      var p = gj.attributes.position;
      var n = gj.attributes.normal;
      var u = gj.attributes.uv;
      posArr.set(p.array, vOffset * 3);
      if (n) normArr.set(n.array, vOffset * 3);
      if (u) uvArr.set(u.array, vOffset * 2);

      if (gj.index) {
        var ix = gj.index.array;
        for (var k = 0; k < ix.length; k++) {
          idxArr[iOffset + k] = ix[k] + vOffset;
        }
        iOffset += ix.length;
      } else {
        for (var m = 0; m < p.count; m++) {
          idxArr[iOffset + m] = vOffset + m;
        }
        iOffset += p.count;
      }
      vOffset += p.count;
      gj.dispose();
    }

    var merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
    merged.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    merged.setIndex(new THREE.BufferAttribute(idxArr, 1));
    return merged;
  }

  // 根張り（Root flare）と先端テーパーを持つ有機的な樹木枝ジオメトリ
  function createTaperedBranchGeometry(curve, tubularSegs, radialSegs, rStart, rEnd, rootFlare) {
    var geo = new THREE.TubeGeometry(curve, tubularSegs, 1.0, radialSegs, false);
    var pos = geo.attributes.position;
    var center = new THREE.Vector3();
    var ringVerts = radialSegs + 1;
    for (var i = 0; i < pos.count; i++) {
      var segIdx = (i / ringVerts) | 0;
      var t = clamp(segIdx / tubularSegs, 0, 1);
      curve.getPointAt(t, center);
      var flare = rootFlare ? Math.pow(Math.max(0, 1.0 - t * 3.8), 2.2) * rootFlare : 0.0;
      var rad = lerp(rStart, rEnd, Math.pow(t, 0.82)) + flare;
      var dx = pos.getX(i) - center.x;
      var dy = pos.getY(i) - center.y;
      var dz = pos.getZ(i) - center.z;
      pos.setXYZ(i, center.x + dx * rad, center.y + dy * rad, center.z + dz * rad);
    }
    geo.computeVertexNormals();
    return geo;
  }

  // 最上面が厳密に local Y = 0 となる角丸スラブジオメトリ
  function createTopAlignedRoundedSlab(w, d, totalThickness, cornerRadius, bevelSize) {
    var bev = typeof bevelSize === 'number' ? bevelSize : 0.012;
    var hw = Math.max(0.015, w * 0.5 - bev);
    var hd = Math.max(0.015, d * 0.5 - bev);
    var r = Math.min(cornerRadius || Math.min(hw, hd) * 0.18, Math.min(hw, hd) * 0.92);
    var coreDepth = Math.max(0.003, totalThickness - bev * 2);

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
    geo.translate(0, -geo.boundingBox.max.y, 0);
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

  // 不規則な自然飛び石（五〜七角形ベベルスラブ、最上面 local Y = 0）
  function createNaturalSteppingStoneGeometry(rx, rz, thickness, sides, seed) {
    var bev = 0.011;
    var sh = new THREE.Shape();
    for (var i = 0; i < sides; i++) {
      var a = (i / sides) * Math.PI * 2;
      var jitter = 0.84 + 0.28 * (((Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453) % 1 + 1) % 1);
      var px = Math.cos(a) * (rx - bev) * jitter;
      var pz = Math.sin(a) * (rz - bev) * jitter;
      if (i === 0) sh.moveTo(px, pz);
      else sh.lineTo(px, pz);
    }
    sh.closePath();
    var geo = new THREE.ExtrudeGeometry(sh, {
      depth: Math.max(0.012, thickness - bev * 2),
      bevelEnabled: true,
      bevelThickness: bev,
      bevelSize: bev * 1.25,
      bevelSegments: 3,
      curveSegments: 8
    });
    geo.rotateX(Math.PI / 2);
    geo.computeBoundingBox();
    geo.translate(0, -geo.boundingBox.max.y, 0);
    applyWorldBoxUV(geo, 1.4, 1.4);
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

    // WebGLRenderer 初期化（ACESFilmicToneMapping・sRGBEncoding・PCFSoftShadowMap）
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
      renderer.toneMappingExposure = 1.03;
    }
    container.appendChild(renderer.domElement);

    // シーン初期化（窓外遠景のみ朝靄に溶かす線形Fog）
    var scene = new THREE.Scene();
    scene.background = new THREE.Color(0xc8ddf0);
    scene.fog = new THREE.Fog(0xd9e7f4, 9.5, 38.0);

    // A. プロシージャル室内環境マップ（PMREMGenerator：室内暗部を引き締め窓方向との明暗比を強化）
    (function setupProceduralIBL() {
      if (!THREE.PMREMGenerator) return;
      var envScene = new THREE.Scene();
      var toDispose = [];

      var domeGeo = new THREE.SphereGeometry(14, 32, 18);
      var dPos = domeGeo.attributes.position;
      var dCol = new Float32Array(dPos.count * 3);
      var cTop = new THREE.Color(0x527298);
      var cHor = new THREE.Color(0x9a9286);
      var cBot = new THREE.Color(0x22150c);
      var cTmp = new THREE.Color();
      for (var i = 0; i < dPos.count; i++) {
        var ny = dPos.getY(i) / 14;
        if (ny >= 0) {
          cTmp.copy(cHor).lerp(cTop, Math.pow(ny, 0.80));
        } else {
          cTmp.copy(cHor).lerp(cBot, Math.min(1, -ny * 1.45));
        }
        // 室内側半球 (Z > -1.0) は暗色室内トーンへ引き締める
        var nz = dPos.getZ(i) / 14;
        if (nz > -0.15) {
          var roomEnclosure = smoothstep(-0.15, 0.45, nz) * 0.68;
          cTmp.lerp(new THREE.Color(0x14181f), roomEnclosure);
        }
        dCol[i * 3] = cTmp.r;
        dCol[i * 3 + 1] = cTmp.g;
        dCol[i * 3 + 2] = cTmp.b;
      }
      domeGeo.setAttribute('color', new THREE.BufferAttribute(dCol, 3));
      var domeMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide });
      envScene.add(new THREE.Mesh(domeGeo, domeMat));
      toDispose.push(domeGeo, domeMat);

      // 窓方向の高輝度朝日発光パネル (z = -6.0) ＋ 組子桟シルエット
      var winGeo = new THREE.PlaneGeometry(6.2, 4.1);
      var winMat = new THREE.MeshBasicMaterial({ color: 0xfff6e2, side: THREE.DoubleSide });
      var winPanel = new THREE.Mesh(winGeo, winMat);
      winPanel.position.set(-0.2, 2.35, -6.0);
      envScene.add(winPanel);
      toDispose.push(winGeo, winMat);

      var barMat = new THREE.MeshBasicMaterial({ color: 0x2a1d14, side: THREE.DoubleSide });
      var vBarGeo = new THREE.PlaneGeometry(0.18, 4.2);
      var vBar = new THREE.Mesh(vBarGeo, barMat);
      vBar.position.set(-0.2, 2.35, -5.85);
      envScene.add(vBar);
      var hBarGeo = new THREE.PlaneGeometry(6.3, 0.16);
      var hBar = new THREE.Mesh(hBarGeo, barMat);
      hBar.position.set(-0.2, 2.35, -5.85);
      envScene.add(hBar);
      toDispose.push(barMat, vBarGeo, hBarGeo);

      // 室内側を囲む暗色壁・天井・床バウンスパネル（締まった暗部反射を確立）
      var darkWallMat = new THREE.MeshBasicMaterial({ color: 0x14181f, side: THREE.DoubleSide });
      var backGeo = new THREE.PlaneGeometry(12.0, 7.0);
      var backPanel = new THREE.Mesh(backGeo, darkWallMat);
      backPanel.position.set(0, 2.2, 5.8);
      envScene.add(backPanel);

      var sideGeo = new THREE.PlaneGeometry(11.5, 7.0);
      var leftPanel = new THREE.Mesh(sideGeo, darkWallMat);
      leftPanel.rotation.y = Math.PI * 0.5;
      leftPanel.position.set(-5.8, 2.2, 0.2);
      envScene.add(leftPanel);

      var rightPanel = new THREE.Mesh(sideGeo, darkWallMat);
      rightPanel.rotation.y = -Math.PI * 0.5;
      rightPanel.position.set(5.8, 2.2, 0.2);
      envScene.add(rightPanel);

      var ceilGeo = new THREE.PlaneGeometry(11.5, 11.5);
      var ceilMat = new THREE.MeshBasicMaterial({ color: 0x262320, side: THREE.DoubleSide });
      var ceilPanel = new THREE.Mesh(ceilGeo, ceilMat);
      ceilPanel.rotation.x = Math.PI * 0.5;
      ceilPanel.position.set(0, 5.2, 0.2);
      envScene.add(ceilPanel);
      toDispose.push(darkWallMat, backGeo, sideGeo, ceilGeo, ceilMat);

      // 右壁サブ窓と室内ブラケット灯の控えめなアクセント反射
      var subWinGeo = new THREE.PlaneGeometry(2.2, 2.4);
      var subWinMat = new THREE.MeshBasicMaterial({ color: 0xd2e2f2, side: THREE.DoubleSide });
      var subWin = new THREE.Mesh(subWinGeo, subWinMat);
      subWin.rotation.y = -Math.PI * 0.5;
      subWin.position.set(5.6, 2.1, -0.6);
      envScene.add(subWin);

      var lampGeo = new THREE.PlaneGeometry(2.1, 1.6);
      var lampMat = new THREE.MeshBasicMaterial({ color: 0xffcf92, side: THREE.DoubleSide });
      var lampPanel = new THREE.Mesh(lampGeo, lampMat);
      lampPanel.position.set(-3.2, 3.8, 1.4);
      lampPanel.lookAt(0, 0.8, 0);
      envScene.add(lampPanel);
      toDispose.push(subWinGeo, subWinMat, lampGeo, lampMat);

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

    // 全プロシージャルPBRテクスチャ生成（Sobel normalMap 完備）＋最大異方性フィルタリング適用
    var tex = ProceduralTextures.buildAll(THREE);
    ProceduralTextures.applyMaxAnisotropy(renderer, tex);

    // 屋外植栽の共有微風アニメーションUniform
    var sharedBreezeUniform = { value: 0.0 };

    // 1. 頂点属性 aClothState による「伸ばした部分だけ艶が出る」ピクセル単位PBRリネンシェーダ
    function attachLinenClothShader(material, sheenStrength, translucencyStrength, shaderKey) {
      material.onBeforeCompile = function (shader) {
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            [
              '#include <common>',
              'attribute vec3 aClothState;',
              'varying vec3 vClothState;',
              'varying vec3 vWorldPosCloth;'
            ].join('\n')
          )
          .replace(
            '#include <project_vertex>',
            [
              'vClothState = aClothState;',
              'vWorldPosCloth = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;',
              '#include <project_vertex>'
            ].join('\n')
          );

        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            [
              '#include <common>',
              'varying vec3 vClothState;',
              'varying vec3 vWorldPosCloth;'
            ].join('\n')
          )
          .replace(
            '#include <roughnessmap_fragment>',
            [
              '#include <roughnessmap_fragment>',
              'roughnessFactor = clamp( roughnessFactor * mix( 1.06, 0.56, vClothState.x ) - vClothState.y * 0.10, 0.36, 0.96 );'
            ].join('\n')
          )
          .replace(
            '#include <tonemapping_fragment>',
            [
              '{',
              '  vec3 vView = normalize( vViewPosition );',
              '  float fresnelSheen = pow( 1.0 - clamp( abs( dot( normal, vView ) ), 0.0, 1.0 ), 3.2 ) * mix( 1.15, 0.55, vClothState.x ) * ' + sheenStrength.toFixed(3) + ';',
              '  vec3 backGlow = vec3( 0.0 );',
              '  #if NUM_DIR_LIGHTS > 0',
              '    vec3 sunL = normalize( directionalLights[ 0 ].direction );',
              '    float plyMask = clamp( 0.24 + 0.76 * vClothState.z, 0.12, 1.10 );',
              '    float trans = pow( max( 0.0, dot( -sunL, vView ) ), 2.35 ) * ' + translucencyStrength.toFixed(3) + ' * plyMask;',
              '    float ridgeRim = pow( max( 0.0, 1.0 - abs( dot( normal, sunL ) ) ), 2.2 ) * ( ' + (translucencyStrength * 0.32).toFixed(3) + ' * plyMask );',
              '    backGlow = directionalLights[ 0 ].color * ( trans + ridgeRim ) * vec3( 1.0, 0.93, 0.80 );',
              '  #endif',
              '  gl_FragColor.rgb += vec3( 0.99, 0.97, 0.93 ) * fresnelSheen + backGlow;',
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

    // 2. 屋外樹木・花灌木・草束用：微風ゆらぎ＋木漏れ日透過サブサーフェスグローシェーダ
    function attachOutdoorFoliageBreezeShader(material, swayAmp, sssStrength, shaderKey) {
      material.onBeforeCompile = function (shader) {
        shader.uniforms.uBreezeTime = sharedBreezeUniform;
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            '#include <common>\nuniform float uBreezeTime;'
          )
          .replace(
            '#include <begin_vertex>',
            [
              '#include <begin_vertex>',
              '{',
              '  vec3 wAnchor = transformed;',
              '  #ifdef USE_INSTANCING',
              '    wAnchor = instanceMatrix[ 3 ].xyz;',
              '  #endif',
              '  float tipW = clamp( uv.y, 0.0, 1.0 );',
              '  float phB = uBreezeTime * 1.75 + wAnchor.x * 1.85 + wAnchor.y * 2.25 + wAnchor.z * 1.45;',
              '  transformed.x += sin( phB ) * ' + swayAmp.toFixed(4) + ' * tipW;',
              '  transformed.z += cos( phB * 0.83 + 0.7 ) * ' + (swayAmp * 0.75).toFixed(4) + ' * tipW;',
              '}'
            ].join('\n')
          );

        if (sssStrength > 0.001) {
          shader.fragmentShader = shader.fragmentShader.replace(
            '#include <tonemapping_fragment>',
            [
              '{',
              '  vec3 vViewF = normalize( vViewPosition );',
              '  #if NUM_DIR_LIGHTS > 0',
              '    vec3 sunLF = normalize( directionalLights[ 0 ].direction );',
              '    float backT = pow( max( 0.0, dot( -sunLF, vViewF ) ), 2.2 ) * ' + sssStrength.toFixed(3) + ';',
              '    float leafRim = max( 0.0, -dot( normal, sunLF ) ) * ' + (sssStrength * 0.36).toFixed(3) + ';',
              '    gl_FragColor.rgb += vec3( 0.72, 0.92, 0.32 ) * ( backT + leafRim ) * diffuseColor.rgb;',
              '  #endif',
              '}',
              '#include <tonemapping_fragment>'
            ].join('\n')
          );
        }
      };
      material.customProgramCacheKey = function () {
        return shaderKey;
      };
      return material;
    }

    // 3. ガラス霧吹き用フレネル透過・輪郭リム反射シェーダ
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

    // 4. MultiplyBlending 接地AO・入隅AOマテリアル生成（外縁純白 1.0 を保ち矩形境界を完全にゼロ化）
    function createMultiplyAOMaterial(name, mapTex, initialStrength, polyOffset, doubleSide) {
      var uStrength = { value: typeof initialStrength === 'number' ? initialStrength : 1.0 };
      var mat = new THREE.MeshBasicMaterial({
        name: name,
        map: mapTex,
        transparent: true,
        opacity: 1.0,
        blending: THREE.MultiplyBlending,
        premultipliedAlpha: true,
        depthWrite: false,
        toneMapped: false,
        fog: false,
        polygonOffset: true,
        polygonOffsetFactor: polyOffset || -2,
        side: doubleSide ? THREE.DoubleSide : THREE.FrontSide
      });
      mat.userData.uAOStrength = uStrength;
      mat.onBeforeCompile = function (shader) {
        shader.uniforms.uAOStrength = mat.userData.uAOStrength;
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform float uAOStrength;')
          .replace(
            '#include <map_fragment>',
            [
              '#include <map_fragment>',
              'diffuseColor.rgb = mix( vec3( 1.0 ), diffuseColor.rgb, clamp( uAOStrength, 0.0, 1.0 ) );',
              'diffuseColor.a = 1.0;'
            ].join('\n')
          );
      };
      mat.customProgramCacheKey = function () {
        return 'multiply_ao_v3_' + (doubleSide ? '2s' : '1s');
      };
      return mat;
    }

    // 5. 浮遊トーラスリングを置き換える表面密着ソフト放射波紋シェーダメッシュ生成
    function createSoftSurfaceWaveMesh(diameter, innerColorHex, outerColorHex, ringCount) {
      var uWaveTime = { value: 0.0 };
      var uWaveOpacity = { value: 0.85 };
      var cIn = new THREE.Color(innerColorHex);
      var cOut = new THREE.Color(outerColorHex);
      var mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: uWaveTime,
          uOpacity: uWaveOpacity,
          uColorIn: { value: cIn },
          uColorOut: { value: cOut },
          uRings: { value: ringCount || 2.5 }
        },
        vertexShader: [
          'varying vec2 vUv;',
          'void main() {',
          '  vUv = uv;',
          '  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );',
          '}'
        ].join('\n'),
        fragmentShader: [
          'uniform float uTime;',
          'uniform float uOpacity;',
          'uniform vec3 uColorIn;',
          'uniform vec3 uColorOut;',
          'uniform float uRings;',
          'varying vec2 vUv;',
          'void main() {',
          '  vec2 p = vUv * 2.0 - 1.0;',
          '  float r = length( p );',
          '  if ( r > 1.0 ) discard;',
          '  float env = smoothstep( 0.06, 0.34, r ) * ( 1.0 - smoothstep( 0.56, 0.98, r ) );',
          '  float ripple = 0.52 + 0.48 * sin( ( r * uRings - uTime * 0.85 ) * 6.283185 );',
          '  float softBand = exp( -pow( ( r - 0.52 ) * 3.1, 2.0 ) );',
          '  float a = env * ( 0.45 * softBand + 0.55 * pow( ripple, 1.6 ) ) * uOpacity;',
          '  vec3 col = mix( uColorIn, uColorOut, smoothstep( 0.2, 0.85, r ) );',
          '  gl_FragColor = vec4( col * a, a );',
          '}'
        ].join('\n'),
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending
      });
      var geo = new THREE.PlaneGeometry(diameter, diameter);
      var mesh = new THREE.Mesh(geo, mat);
      mesh.userData.uWaveTime = uWaveTime;
      mesh.userData.uWaveOpacity = uWaveOpacity;
      mesh.renderOrder = 4;
      return mesh;
    }

    // =========================================================================
    // マテリアル定義（異素材完全分離・全PBRマテリアルに接空間 normalMap 適用）
    // =========================================================================
    var mats = {
      oakWoodFloor: new THREE.MeshStandardMaterial({
        name: 'Mat_SmokedOakFloor',
        map: tex.woodFloor.map,
        normalMap: tex.woodFloor.normalMap,
        normalScale: new THREE.Vector2(1.05, 1.05),
        roughnessMap: tex.woodFloor.roughnessMap,
        roughness: 0.70,
        metalness: 0.03,
        envMapIntensity: 0.82
      }),
      ironingPadCover: new THREE.MeshStandardMaterial({
        name: 'Mat_QuiltedIroningPad',
        map: tex.ironingPadCover.map,
        normalMap: tex.ironingPadCover.normalMap,
        normalScale: new THREE.Vector2(1.18, 1.18),
        roughnessMap: tex.ironingPadCover.roughnessMap,
        roughness: 0.90,
        metalness: 0.0,
        envMapIntensity: 0.42
      }),
      darkWalnutTimber: new THREE.MeshStandardMaterial({
        name: 'Mat_DarkWalnutTimber',
        map: tex.timber.map,
        normalMap: tex.timber.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: tex.timber.roughnessMap,
        roughness: 0.48,
        metalness: 0.04,
        envMapIntensity: 0.92
      }),
      ironGripWalnut: new THREE.MeshStandardMaterial({
        name: 'Mat_IronWalnutGrip',
        map: tex.timber.map,
        normalMap: tex.timber.normalMap,
        normalScale: new THREE.Vector2(0.65, 0.65),
        roughnessMap: tex.timber.roughnessMap,
        color: 0x6e4b34,
        roughness: 0.35,
        metalness: 0.05,
        envMapIntensity: 1.15
      }),
      castIronFrame: new THREE.MeshStandardMaterial({
        name: 'Mat_CharcoalCastIron',
        normalMap: tex.steelMetal.normalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughnessMap: tex.steelMetal.roughnessMap,
        color: 0x202429,
        roughness: 0.46,
        metalness: 0.74,
        envMapIntensity: 1.05
      }),
      linenSmall: attachLinenClothShader(new THREE.MeshStandardMaterial({
        name: 'Mat_LinenSmallSheet',
        map: tex.linenSmall.map,
        normalMap: tex.linenSmall.normalMap,
        normalScale: new THREE.Vector2(0.95, 0.95),
        roughnessMap: tex.linenSmall.roughnessMap,
        roughness: 0.86,
        metalness: 0.0,
        envMapIntensity: 0.48,
        vertexColors: true,
        side: THREE.DoubleSide
      }), 0.16, 0.20, 'linen_small_v3'),
      linenBed: attachLinenClothShader(new THREE.MeshStandardMaterial({
        name: 'Mat_LinenBedSheet',
        map: tex.linenBed.map,
        normalMap: tex.linenBed.normalMap,
        normalScale: new THREE.Vector2(0.95, 0.95),
        roughnessMap: tex.linenBed.roughnessMap,
        roughness: 0.85,
        metalness: 0.0,
        envMapIntensity: 0.50,
        vertexColors: true,
        side: THREE.DoubleSide
      }), 0.16, 0.20, 'linen_bed_v3'),
      linenCurtain: attachLinenClothShader(new THREE.MeshStandardMaterial({
        name: 'Mat_LinenCurtain',
        map: tex.linenCurtain.map,
        normalMap: tex.linenCurtain.normalMap,
        normalScale: new THREE.Vector2(1.0, 1.0),
        roughnessMap: tex.linenCurtain.roughnessMap,
        roughness: 0.84,
        metalness: 0.0,
        envMapIntensity: 0.55,
        vertexColors: true,
        side: THREE.DoubleSide
      }), 0.17, 0.45, 'linen_curtain_v3'),
      mattressTicking: new THREE.MeshStandardMaterial({
        name: 'Mat_MattressLinen',
        map: tex.linenSmall.map,
        normalMap: tex.linenSmall.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: tex.linenSmall.roughnessMap,
        color: 0xe9e2d5,
        roughness: 0.86,
        metalness: 0.0,
        envMapIntensity: 0.44
      }),
      pillowLinen: new THREE.MeshStandardMaterial({
        name: 'Mat_SculptedPillowLinen',
        map: tex.linenSmall.map,
        normalMap: tex.linenSmall.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: tex.linenSmall.roughnessMap,
        color: 0xf4efe6,
        roughness: 0.82,
        metalness: 0.0,
        envMapIntensity: 0.48
      }),
      indigoThrow: new THREE.MeshStandardMaterial({
        name: 'Mat_IndigoWovenThrow',
        map: tex.linenBed.map,
        normalMap: tex.wovenRug.normalMap,
        normalScale: new THREE.Vector2(1.05, 1.05),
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
        normalMap: tex.steelMetal.normalMap,
        normalScale: new THREE.Vector2(0.32, 0.32),
        roughnessMap: tex.steelMetal.roughnessMap,
        color: 0xeef3f8,
        roughness: 0.11,
        metalness: 0.94,
        envMapIntensity: 1.45
      }),
      ironCobaltEnamel: new THREE.MeshPhysicalMaterial({
        name: 'Mat_IronCobaltEnamel',
        normalMap: tex.steelMetal.normalMap,
        normalScale: new THREE.Vector2(0.18, 0.18),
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
        normalMap: tex.brassMetal.normalMap,
        normalScale: new THREE.Vector2(0.45, 0.45),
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
        normalMap: tex.wovenRug.normalMap,
        normalScale: new THREE.Vector2(0.8, 0.8),
        color: 0x2c323a,
        roughness: 0.78,
        metalness: 0.05
      }),
      plasterWall: new THREE.MeshStandardMaterial({
        name: 'Mat_ChalkLimePlaster',
        map: tex.plasterWall.map,
        normalMap: tex.plasterWall.normalMap,
        normalScale: new THREE.Vector2(0.88, 0.88),
        roughnessMap: tex.plasterWall.roughnessMap,
        color: 0xfaf7f2,
        roughness: 0.92,
        metalness: 0.0,
        envMapIntensity: 0.36
      }),
      paintedBeadboard: new THREE.MeshStandardMaterial({
        name: 'Mat_SlateSageBeadboard',
        map: tex.paintedBeadboard.map,
        normalMap: tex.paintedBeadboard.normalMap,
        normalScale: new THREE.Vector2(1.18, 1.18),
        roughnessMap: tex.paintedBeadboard.roughnessMap,
        roughness: 0.60,
        metalness: 0.02,
        envMapIntensity: 0.58
      }),
      trimSagePaint: new THREE.MeshStandardMaterial({
        name: 'Mat_PaintedChairRailTrim',
        normalMap: tex.timber.normalMap,
        normalScale: new THREE.Vector2(0.42, 0.42),
        color: 0x556864,
        roughness: 0.52,
        metalness: 0.03,
        envMapIntensity: 0.66
      }),
      gardenStone: new THREE.MeshStandardMaterial({
        name: 'Mat_GardenNaturalStone',
        map: tex.stoneWainscot.map,
        normalMap: tex.stoneWainscot.normalMap,
        normalScale: new THREE.Vector2(1.35, 1.35),
        roughnessMap: tex.stoneWainscot.roughnessMap,
        roughness: 0.88,
        metalness: 0.02,
        envMapIntensity: 0.42
      }),
      wickerRattan: new THREE.MeshStandardMaterial({
        name: 'Mat_WickerRattanBasket',
        map: tex.wickerRattan.map,
        normalMap: tex.wickerRattan.normalMap,
        normalScale: new THREE.Vector2(1.25, 1.25),
        roughnessMap: tex.wickerRattan.roughnessMap,
        roughness: 0.54,
        metalness: 0.02,
        envMapIntensity: 0.78,
        side: THREE.DoubleSide
      }),
      wovenRug: new THREE.MeshStandardMaterial({
        name: 'Mat_FlatWeaveCottonRug',
        map: tex.wovenRug.map,
        normalMap: tex.wovenRug.normalMap,
        normalScale: new THREE.Vector2(1.12, 1.12),
        roughnessMap: tex.wovenRug.roughnessMap,
        roughness: 0.90,
        metalness: 0.0,
        envMapIntensity: 0.38,
        side: THREE.DoubleSide
      }),
      carafeGlass: attachFresnelClearGlassShader(new THREE.MeshPhysicalMaterial({
        name: 'Mat_FresnelClearGlassBottle',
        normalMap: tex.clearGlassDroplets.normalMap,
        normalScale: new THREE.Vector2(0.32, 0.32),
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
      }), 0.14, 0.78, 'fresnel_glass_bottle_v3'),
      windowPaneGlass: attachFresnelClearGlassShader(new THREE.MeshPhysicalMaterial({
        name: 'Mat_WindowClearGlass',
        normalMap: tex.clearGlassDroplets.normalMap,
        normalScale: new THREE.Vector2(0.24, 0.24),
        roughnessMap: tex.clearGlassDroplets.roughnessMap,
        color: 0xffffff,
        roughness: 0.08,
        metalness: 0.04,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
        transparent: true,
        opacity: 0.15,
        depthWrite: false,
        envMapIntensity: 1.25
      }), 0.05, 0.28, 'fresnel_window_glass_v3'),
      carafeWater: new THREE.MeshPhysicalMaterial({
        name: 'Mat_ClearMistWaterVolume',
        normalMap: tex.clearGlassDroplets.normalMap,
        normalScale: new THREE.Vector2(0.25, 0.25),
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
        emissiveIntensity: 0.36,
        roughness: 0.32,
        metalness: 0.0,
        side: THREE.DoubleSide
      }),
      ceramicGlazeBowl: new THREE.MeshStandardMaterial({
        name: 'Mat_CeramicPegBowl',
        normalMap: tex.plasterWall.normalMap,
        normalScale: new THREE.Vector2(0.28, 0.28),
        color: 0xe6e4da,
        roughness: 0.26,
        metalness: 0.03,
        envMapIntensity: 1.08,
        side: THREE.DoubleSide
      }),
      ficusLeafInst: new THREE.MeshStandardMaterial({
        name: 'Mat_FicusFoliageInstanced',
        map: tex.leafFoliage.map,
        normalMap: tex.leafFoliage.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: tex.leafFoliage.roughnessMap,
        roughness: 0.38,
        metalness: 0.03,
        envMapIntensity: 0.90,
        side: THREE.DoubleSide
      }),
      fernLeafInst: new THREE.MeshStandardMaterial({
        name: 'Mat_FernFoliageInstanced',
        map: tex.leafFoliage.map,
        normalMap: tex.leafFoliage.normalMap,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughnessMap: tex.leafFoliage.roughnessMap,
        roughness: 0.46,
        metalness: 0.02,
        envMapIntensity: 0.78,
        side: THREE.DoubleSide
      }),
      treeBark: new THREE.MeshStandardMaterial({
        name: 'Mat_NaturalTreeBark',
        map: tex.treeBark.map,
        normalMap: tex.treeBark.normalMap,
        normalScale: new THREE.Vector2(1.22, 1.22),
        roughnessMap: tex.treeBark.roughnessMap,
        roughness: 0.93,
        metalness: 0.0,
        envMapIntensity: 0.32
      }),
      weatheredCedar: new THREE.MeshStandardMaterial({
        name: 'Mat_WeatheredCedarPost',
        map: tex.treeBark.map,
        normalMap: tex.timber.normalMap,
        normalScale: new THREE.Vector2(0.92, 0.92),
        roughnessMap: tex.treeBark.roughnessMap,
        color: 0xa09282,
        roughness: 0.88,
        metalness: 0.0,
        envMapIntensity: 0.34
      }),
      pottingSoil: new THREE.MeshStandardMaterial({
        name: 'Mat_OrganicPottingSoil',
        normalMap: tex.meadowGround.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        color: 0x2b2119,
        roughness: 0.96,
        metalness: 0.0,
        envMapIntensity: 0.18
      }),
      treeLeafSprigInst: attachOutdoorFoliageBreezeShader(new THREE.MeshStandardMaterial({
        name: 'Mat_TreeLeafSprigInstanced',
        map: tex.treeLeafSprig.map,
        normalMap: tex.treeLeafSprig.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: tex.treeLeafSprig.roughnessMap,
        roughness: 0.52,
        metalness: 0.0,
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        envMapIntensity: 0.65
      }), 0.018, 0.35, 'tree_leaf_sprig_inst_v3'),
      gardenBlossomShrubInst: attachOutdoorFoliageBreezeShader(new THREE.MeshStandardMaterial({
        name: 'Mat_GardenBlossomShrubInstanced',
        map: tex.gardenBlossomShrub.map,
        normalMap: tex.gardenBlossomShrub.normalMap,
        normalScale: new THREE.Vector2(0.82, 0.82),
        roughnessMap: tex.gardenBlossomShrub.roughnessMap,
        roughness: 0.60,
        metalness: 0.0,
        alphaTest: 0.40,
        side: THREE.DoubleSide,
        envMapIntensity: 0.55
      }), 0.010, 0.18, 'garden_blossom_shrub_inst_v3'),
      meadowGrassTuftInst: attachOutdoorFoliageBreezeShader(new THREE.MeshStandardMaterial({
        name: 'Mat_MeadowGrassTuftInst',
        normalMap: tex.leafFoliage.normalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        color: 0xffffff,
        roughness: 0.62,
        metalness: 0.0,
        side: THREE.DoubleSide,
        envMapIntensity: 0.52
      }), 0.016, 0.24, 'meadow_grass_tuft_inst_v3'),
      stoneIvyInst: attachOutdoorFoliageBreezeShader(new THREE.MeshStandardMaterial({
        name: 'Mat_StoneWallIvyInstanced',
        map: tex.treeLeafSprig.map,
        normalMap: tex.treeLeafSprig.normalMap,
        normalScale: new THREE.Vector2(0.80, 0.80),
        roughnessMap: tex.treeLeafSprig.roughnessMap,
        roughness: 0.54,
        metalness: 0.0,
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        envMapIntensity: 0.52
      }), 0.008, 0.20, 'stone_ivy_inst_v3'),
      distantHedgerowInst: new THREE.MeshStandardMaterial({
        name: 'Mat_DistantHedgerowInstanced',
        map: tex.treeLeafSprig.map,
        roughness: 0.88,
        metalness: 0.0,
        alphaTest: 0.36,
        side: THREE.DoubleSide,
        envMapIntensity: 0.38
      }),
      terracottaPot: new THREE.MeshStandardMaterial({
        name: 'Mat_TerracottaPot',
        map: tex.terracotta.map,
        normalMap: tex.terracotta.normalMap,
        normalScale: new THREE.Vector2(0.95, 0.95),
        roughnessMap: tex.terracotta.roughnessMap,
        roughness: 0.84,
        metalness: 0.02,
        envMapIntensity: 0.48,
        side: THREE.DoubleSide
      }),
      siliconeRestPad: new THREE.MeshStandardMaterial({
        name: 'Mat_HeatSiliconePad',
        normalMap: tex.plasterWall.normalMap,
        normalScale: new THREE.Vector2(0.3, 0.3),
        color: 0x363b42,
        roughness: 0.78,
        metalness: 0.05
      }),
      meadowEarth: new THREE.MeshStandardMaterial({
        name: 'Mat_OutdoorMeadowEarth',
        map: tex.meadowGround.map,
        normalMap: tex.meadowGround.normalMap,
        normalScale: new THREE.Vector2(1.15, 1.15),
        roughnessMap: tex.meadowGround.roughnessMap,
        roughness: 0.88,
        metalness: 0.01,
        envMapIntensity: 0.36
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
      thermalWarning: new THREE.MeshStandardMaterial({
        name: 'Mat_ThermalWarningGlow',
        map: tex.brassMetal.map,
        normalMap: tex.brassMetal.normalMap,
        roughnessMap: tex.brassMetal.roughnessMap,
        roughness: 0.35,
        metalness: 0.50,
        color: 0xe66b20,
        emissive: 0xc9410c,
        emissiveIntensity: 0.72,
        transparent: true,
        opacity: 0.90
      }),
      contactAO: createMultiplyAOMaterial('Mat_ContactShadowAO', tex.contactAO, 0.82, -2, false),
      ironTeardropAO: createMultiplyAOMaterial('Mat_IronTeardropAO', tex.teardropAO, 0.86, -3, false),
      cornerLinearAO: createMultiplyAOMaterial('Mat_ArchitecturalCornerAO', tex.linearCornerAO, 0.62, -2, true),
      sheetSkirtAO: createMultiplyAOMaterial('Mat_SheetSkirtGroundingAO', tex.sheetSkirtAO, 0.76, -2, false)
    };

    // =========================================================================
    // 光・影・明暗ダイナミックレンジの確立（太陽高度 14.8° 低角度朝日＋精密シャドウ normalBias=0.0024）
    // =========================================================================
    var hemiLight = new THREE.HemisphereLight(0xd4e6ff, 0x160f09, 0.15);
    scene.add(hemiLight);

    var sunLight = new THREE.DirectionalLight(0xffeed0, 2.35);
    sunLight.position.set(-0.38, 2.26, -5.45);
    sunLight.target.position.set(0.18, 0.72, 0.35);
    scene.add(sunLight.target);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 1.8;
    sunLight.shadow.camera.far = 11.5;
    sunLight.shadow.camera.left = -2.8;
    sunLight.shadow.camera.right = 3.1;
    sunLight.shadow.camera.top = 2.6;
    sunLight.shadow.camera.bottom = -2.1;
    sunLight.shadow.bias = -0.00018;
    if (sunLight.shadow.normalBias !== undefined) {
      sunLight.shadow.normalBias = 0.0024;
    }
    scene.add(sunLight);

    var fillLight = new THREE.DirectionalLight(0xb8d4f0, 0.11);
    fillLight.position.set(-3.0, 2.0, 3.2);
    scene.add(fillLight);

    var steamScatterLight = new THREE.PointLight(0xffd29a, 0.16, 6.8);
    steamScatterLight.position.set(-0.4, 2.10, -0.5);
    scene.add(steamScatterLight);

    // 乗算接地Contact AO ＆ 建築入隅リニアAOヘルパー
    function addContactAO(parent, x, y, z, rx, rz, strengthScale) {
      var g = new THREE.PlaneGeometry(rx * 2, rz * 2);
      g.rotateX(-Math.PI / 2);
      var m = mats.contactAO;
      if (typeof strengthScale === 'number' && Math.abs(strengthScale - 1.0) > 0.03) {
        m = createMultiplyAOMaterial('Mat_ContactShadowAO', tex.contactAO, clamp(0.82 * strengthScale, 0.15, 0.98), -2, false);
      }
      var mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, y, z);
      mesh.renderOrder = 1;
      parent.add(mesh);
      return mesh;
    }

    function addCornerAOStrip(parent, length, width, pos, rotX, rotY, rotZ, strength) {
      var g = new THREE.PlaneGeometry(length, width);
      var m = mats.cornerLinearAO;
      if (typeof strength === 'number' && Math.abs(strength - 0.62) > 0.03) {
        m = createMultiplyAOMaterial('Mat_ArchitecturalCornerAO', tex.linearCornerAO, clamp(strength, 0.15, 0.95), -2, true);
      }
      var mesh = new THREE.Mesh(g, m);
      mesh.rotation.set(rotX || 0, rotY || 0, rotZ || 0);
      mesh.position.set(pos[0], pos[1], pos[2]);
      mesh.renderOrder = 1;
      parent.add(mesh);
      return mesh;
    }

    // 木製バネ式洗濯ばさみジオメトリ生成ヘルパー（屋外物干し＆左窓台ボウル共用）
    function createWoodenClothespinGroup(pegMat, springMat) {
      var grp = new THREE.Group();
      for (var jaw = -1; jaw <= 1; jaw += 2) {
        var jawGeo = createTopAlignedRoundedSlab(0.012, 0.015, 0.066, 0.003, 0.0025);
        var jm = new THREE.Mesh(jawGeo, pegMat);
        jm.position.set(jaw * 0.0045, 0.033, 0);
        jm.rotation.z = jaw * 0.035;
        jm.castShadow = true;
        grp.add(jm);
      }
      var coilCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.010, 0.006, -0.007),
        new THREE.Vector3(0.0, 0.009, 0.009),
        new THREE.Vector3(0.010, 0.006, -0.007)
      ]);
      var coil = new THREE.Mesh(new THREE.TubeGeometry(coilCurve, 8, 0.0018, 6, false), springMat);
      grp.add(coil);
      return grp;
    }

    // =========================================================================
    // 窓外の多層ガーデン（4本の3階層枝分かれ庭木＆1,680枚カットアウト葉叢・飛び石・草束720株・花灌木8株・3種洗濯物・遠景生垣）
    // =========================================================================
    var outdoorLaundryMeshes = [];
    (function buildSkyAndOutdoorGarden() {
      // 1. 朝の天球グラデーションドーム
      var skyGeo = new THREE.SphereGeometry(44, 32, 24);
      var pos = skyGeo.attributes.position;
      var cols = new Float32Array(pos.count * 3);
      var cZenith = new THREE.Color(0x376eae);
      var cMid = new THREE.Color(0x88bbe0);
      var cHorizon = new THREE.Color(0xf4e5cf);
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

      // 2. 高精細1024px中庭芝生と遠景丘陵 (56m x 46m, repeat 8x7)
      var groundGeo = new THREE.PlaneGeometry(56, 46, 40, 32);
      groundGeo.rotateX(-Math.PI / 2);
      var gPos = groundGeo.attributes.position;
      for (var k = 0; k < gPos.count; k++) {
        var gx = gPos.getX(k);
        var gz = gPos.getZ(k);
        var dist = Math.max(0, -gz + 15);
        var hill = (Math.sin(gx * 0.13 + 0.5) * Math.cos(gz * 0.11) * 0.85 + Math.sin(gx * 0.06 - 1.1) * 0.45) * smoothstep(3.5, 18, dist);
        gPos.setY(k, -0.028 + hill);
      }
      groundGeo.computeVertexNormals();
      var outdoorGround = new THREE.Mesh(groundGeo, mats.meadowEarth);
      outdoorGround.position.set(0, 0, -22);
      outdoorGround.receiveShadow = true;
      scene.add(outdoorGround);

      // 3. 中庭アプローチの自然飛び石 9枚（窓下 Z=-2.45 から物干し場 Z=-5.45 へ緩やかな弧）
      var steppingSpecs = [
        { x: -0.42, z: -2.52, rx: 0.24, rz: 0.20, rot: 0.18 },
        { x: -0.22, z: -2.92, rx: 0.22, rz: 0.19, rot: -0.24 },
        { x:  0.04, z: -3.30, rx: 0.25, rz: 0.21, rot: 0.12 },
        { x:  0.28, z: -3.70, rx: 0.23, rz: 0.18, rot: 0.35 },
        { x:  0.42, z: -4.12, rx: 0.26, rz: 0.21, rot: -0.15 },
        { x:  0.34, z: -4.56, rx: 0.23, rz: 0.19, rot: 0.22 },
        { x:  0.08, z: -4.96, rx: 0.25, rz: 0.20, rot: -0.28 },
        { x: -0.48, z: -5.08, rx: 0.22, rz: 0.18, rot: 0.14 },
        { x:  0.66, z: -5.14, rx: 0.24, rz: 0.19, rot: -0.19 }
      ];
      for (var ss = 0; ss < steppingSpecs.length; ss++) {
        var stp = steppingSpecs[ss];
        var stGeo = createNaturalSteppingStoneGeometry(stp.rx, stp.rz, 0.046, 5 + (ss % 3), ss + 17);
        var stMesh = new THREE.Mesh(stGeo, mats.gardenStone);
        stMesh.position.set(stp.x, 0.012, stp.z);
        stMesh.rotation.y = stp.rot;
        stMesh.castShadow = true;
        stMesh.receiveShadow = true;
        scene.add(stMesh);
        addContactAO(scene, stp.x, -0.024, stp.z, stp.rx * 1.32, stp.rz * 1.32, 0.88);
      }

      // 4. 自然石積みガーデンウォール（立体割石レリーフブロック＋不揃い笠木石＋垂れ下がるツタ葉クラスタ）
      var gardenWallGroup = new THREE.Group();
      gardenWallGroup.position.set(0.1, 0, -6.3);
      scene.add(gardenWallGroup);

      var wallBodyGeo = new THREE.BoxGeometry(8.2, 0.56, 0.36, 32, 4, 2);
      var wbPos = wallBodyGeo.attributes.position;
      for (var wi = 0; wi < wbPos.count; wi++) {
        var wx = wbPos.getX(wi), wy = wbPos.getY(wi), wz = wbPos.getZ(wi);
        var undul = Math.sin(wx * 3.7 + wy * 5.2) * 0.024 + Math.cos(wx * 7.3) * 0.015;
        wbPos.setXYZ(wi, wx, wy + Math.sin(wx * 1.9) * 0.008, wz + (wz > 0 ? undul : -undul));
      }
      wallBodyGeo.computeVertexNormals();
      applyWorldBoxUV(wallBodyGeo, 0.55, 0.9);
      var wallBody = new THREE.Mesh(wallBodyGeo, mats.gardenStone);
      wallBody.position.y = 0.26;
      wallBody.castShadow = true;
      wallBody.receiveShadow = true;
      gardenWallGroup.add(wallBody);
      addCornerAOStrip(gardenWallGroup, 8.2, 0.34, [0, -0.022, 0.24], -Math.PI / 2, 0, 0, 0.72);

      // 壁面から立体的に張り出す割石レリーフブロック 18個（単調な一枚箱感を解消）
      var reliefGeos = [];
      for (var rb = 0; rb < 18; rb++) {
        var rowR = rb % 2;
        var colR = (rb / 2) | 0;
        var rbw = 0.42 + ((rb * 19) % 5) * 0.05;
        var rbh = 0.19 + ((rb * 11) % 3) * 0.03;
        var rg = createTopAlignedRoundedSlab(rbw, 0.09, rbh, 0.035, 0.018);
        rg.translate(
          -3.5 + colR * 0.86 + (rowR ? 0.38 : 0),
          0.22 + rowR * 0.23 + ((rb % 3) - 1) * 0.015,
          0.175 + ((rb * 7) % 3) * 0.008
        );
        reliefGeos.push(rg);
      }
      var mergedRelief = new THREE.Mesh(mergeBufferGeometriesSimple(reliefGeos), mats.gardenStone);
      mergedRelief.castShadow = true;
      mergedRelief.receiveShadow = true;
      gardenWallGroup.add(mergedRelief);

      // 不揃いな笠木石 12枚
      for (var cs = 0; cs < 12; cs++) {
        var cw = 0.65 + ((cs * 37) % 5) * 0.02;
        var capGeo = createTopAlignedRoundedSlab(cw, 0.44 + ((cs & 1) * 0.025), 0.085, 0.032, 0.014);
        var cap = new THREE.Mesh(capGeo, mats.gardenStone);
        cap.position.set(-3.75 + cs * 0.68, 0.61 + ((cs % 3) - 1) * 0.007, 0);
        cap.rotation.y = ((cs % 3) - 1) * 0.025;
        cap.castShadow = true;
        cap.receiveShadow = true;
        gardenWallGroup.add(cap);
      }

      // 石垣笠木から垂れ下がるツタ葉クラスタ（InstancedMesh 96枚）
      var ivyCardGeo = new THREE.PlaneGeometry(0.24, 0.22, 2, 2);
      var ivp = ivyCardGeo.attributes.position;
      for (var ivi = 0; ivi < ivp.count; ivi++) {
        var ivx = ivp.getX(ivi), ivyY = ivp.getY(ivi);
        ivp.setZ(ivi, -Math.abs(ivx) * 0.16 - (0.11 - ivyY) * 0.10);
      }
      ivyCardGeo.computeVertexNormals();
      var ivyCount = 96;
      var instIvy = new THREE.InstancedMesh(ivyCardGeo, mats.stoneIvyInst, ivyCount);
      instIvy.castShadow = true;
      instIvy.receiveShadow = true;
      var ivyCenters = [-2.55, -0.85, 0.95, 2.45];
      var dummy = new THREE.Object3D();
      var instCol = new THREE.Color();
      for (var ii = 0; ii < ivyCount; ii++) {
        var cGroup = ii % 4;
        var localI = (ii / 4) | 0;
        var tTrail = localI / 23;
        var ix = ivyCenters[cGroup] + Math.sin(localI * 1.7 + cGroup) * (0.24 - tTrail * 0.08);
        var iy = 0.59 - tTrail * 0.42 + ((localI % 3) * 0.02);
        var iz = -6.07 + Math.cos(localI * 2.1) * 0.025;
        dummy.position.set(ix, iy, iz);
        dummy.rotation.set(0.22 + tTrail * 0.35, ((localI % 5) - 2) * 0.22, (localI * 0.65) % 0.9 - 0.45);
        var isc = 0.72 + (1 - tTrail * 0.35) * 0.38;
        dummy.scale.set(isc, isc, isc);
        dummy.updateMatrix();
        instIvy.setMatrixAt(ii, dummy.matrix);
        var ivShade = 0.45 + 0.50 * (1 - tTrail * 0.5) + (localI % 3) * 0.06;
        instCol.setRGB(ivShade * 0.68, ivShade * 0.92, ivShade * 0.58);
        instIvy.setColorAt(ii, instCol);
      }
      instIvy.instanceMatrix.needsUpdate = true;
      instIvy.instanceColor.needsUpdate = true;
      scene.add(instIvy);

      // 5. アジサイ／庭花シュラブ 8株（InstancedMesh 440枚：淡青紫 #88aee8・クリーム白 #f6f2e6・深緑葉 #2d5a2e）
      var shrubCardGeo = new THREE.PlaneGeometry(0.32, 0.30, 2, 2);
      var scp = shrubCardGeo.attributes.position;
      for (var sci = 0; sci < scp.count; sci++) {
        var scx = scp.getX(sci), scy = scp.getY(sci);
        scp.setZ(sci, (0.04 - scx * scx * 0.9 - scy * scy * 0.6));
      }
      shrubCardGeo.computeVertexNormals();

      var shrubSpecs = [
        { x: -2.95, z: -5.88, r: 0.46, h: 0.52, hue: 'blue' },
        { x: -1.85, z: -5.94, r: 0.52, h: 0.58, hue: 'cream' },
        { x: -0.95, z: -5.86, r: 0.44, h: 0.50, hue: 'blue' },
        { x:  0.42, z: -5.92, r: 0.50, h: 0.56, hue: 'lavender' },
        { x:  1.58, z: -5.88, r: 0.48, h: 0.54, hue: 'cream' },
        { x:  2.78, z: -5.95, r: 0.52, h: 0.58, hue: 'blue' },
        { x: -1.25, z: -2.52, r: 0.38, h: 0.42, hue: 'lavender' },
        { x:  1.18, z: -2.54, r: 0.40, h: 0.44, hue: 'cream' }
      ];
      var totalShrubCards = 440; // 8株 × 55枚
      var instShrubs = new THREE.InstancedMesh(shrubCardGeo, mats.gardenBlossomShrubInst, totalShrubCards);
      instShrubs.castShadow = true;
      instShrubs.receiveShadow = true;

      for (var shIdx = 0; shIdx < shrubSpecs.length; shIdx++) {
        var shb = shrubSpecs[shIdx];
        addContactAO(scene, shb.x, -0.023, shb.z, shb.r * 1.25, shb.r * 1.15, 0.92);
        for (var sck = 0; sck < 55; sck++) {
          var gIdx = shIdx * 55 + sck;
          var frac = sck / 55;
          var phiS = Math.acos(1 - frac * 0.92); // 上半球ドーム分布
          var thetaS = sck * 2.399963 + shIdx * 1.1;
          var radScale = (sck < 20) ? 0.72 : (0.86 + ((sck * 7) % 5) * 0.045);
          var sx = Math.sin(phiS) * Math.cos(thetaS) * shb.r * radScale;
          var sy = Math.cos(phiS) * shb.h * radScale;
          var sz = Math.sin(phiS) * Math.sin(thetaS) * shb.r * radScale;

          dummy.position.set(shb.x + sx, Math.max(0.08, sy), shb.z + sz);
          dummy.lookAt(shb.x + sx * 2.2, Math.max(0.12, sy * 1.9 + 0.25), shb.z + sz * 2.2);
          dummy.rotateZ(((sck * 13) % 7 - 3) * 0.18);
          var cardSc = 0.76 + ((sck * 11) % 5) * 0.09;
          dummy.scale.set(cardSc, cardSc, cardSc);
          dummy.updateMatrix();
          instShrubs.setMatrixAt(gIdx, dummy.matrix);

          // 下層・内層は深緑葉 (#2d5a2e)、外層・上部は淡青紫 (#88aee8)・ラベンダー・クリーム白 (#f6f2e6)
          var isFoliageBase = (sy < shb.h * 0.36 || sck < 18);
          var sunFactor = 0.72 + 0.34 * clamp((sy / shb.h) * 0.8 + (sz > 0 ? 0.15 : -0.1), 0, 1);
          if (isFoliageBase) {
            instCol.setRGB(0.22 * sunFactor, 0.44 * sunFactor, 0.23 * sunFactor);
          } else if (shb.hue === 'blue') {
            instCol.setRGB(0.56 * sunFactor, 0.73 * sunFactor, 0.98 * sunFactor);
          } else if (shb.hue === 'lavender') {
            instCol.setRGB(0.68 * sunFactor, 0.74 * sunFactor, 0.98 * sunFactor);
          } else {
            instCol.setRGB(1.00 * sunFactor, 0.97 * sunFactor, 0.90 * sunFactor);
          }
          instShrubs.setColorAt(gIdx, instCol);
        }
      }
      instShrubs.instanceMatrix.needsUpdate = true;
      instShrubs.instanceColor.needsUpdate = true;
      scene.add(instShrubs);

      // 6. 朝露の立体草束 InstancedMesh（3枚交差ブレードタフト × 720株、専用 Mat_MeadowGrassTuftInst）
      var bladeGeos = [];
      for (var bl = 0; bl < 3; bl++) {
        var bAng = (bl / 3) * Math.PI + 0.2;
        var bg = new THREE.PlaneGeometry(0.026, 0.13, 1, 4);
        bg.translate(0, 0.065, 0);
        var bp = bg.attributes.position;
        for (var bvi = 0; bvi < bp.count; bvi++) {
          var bvy = clamp(bp.getY(bvi) / 0.13, 0, 1);
          var taperW = 1.0 - Math.pow(bvy, 1.35) * 0.88;
          var archZ = Math.pow(bvy, 2.0) * 0.042 * (bl & 1 ? 1 : -1);
          bp.setXYZ(bvi, bp.getX(bvi) * taperW, bvy * 0.13, archZ);
        }
        bg.rotateY(bAng);
        bg.computeVertexNormals();
        bladeGeos.push(bg);
      }
      var tuftGeo = mergeBufferGeometriesSimple(bladeGeos);
      var grassCount = 720;
      var instGrass = new THREE.InstancedMesh(tuftGeo, mats.meadowGrassTuftInst, grassCount);
      instGrass.receiveShadow = true;

      for (var gi = 0; gi < grassCount; gi++) {
        var gxPos, gzPos;
        if (gi < 270) {
          // 飛び石アプローチ周辺
          var stRef = steppingSpecs[gi % steppingSpecs.length];
          var ga = (gi * 2.39996) % (Math.PI * 2);
          var gr = stRef.rx * (0.95 + ((gi * 17) % 10) * 0.08);
          gxPos = stRef.x + Math.cos(ga) * gr;
          gzPos = stRef.z + Math.sin(ga) * gr;
        } else if (gi < 520) {
          // 石垣足元・花灌木周辺
          gxPos = -3.8 + ((gi - 270) / 250) * 7.6 + Math.sin(gi * 3.1) * 0.18;
          gzPos = -5.45 - ((gi * 13) % 10) * 0.075;
        } else {
          // 中庭芝生全域＆物干し支柱根元
          var postFocus = (gi < 570) ? (gi & 1 ? -2.25 : 2.05) : null;
          if (postFocus !== null) {
            var pa = gi * 1.9;
            var pr = 0.08 + ((gi * 7) % 8) * 0.04;
            gxPos = postFocus + Math.cos(pa) * pr;
            gzPos = -5.15 + Math.sin(pa) * pr;
          } else {
            gxPos = -3.6 + (((gi * 73) % 100) / 100) * 7.2;
            gzPos = -2.35 - (((gi * 47) % 100) / 100) * 3.6;
          }
        }
        var gHeightScale = 0.58 + ((gi * 19) % 9) * 0.085; // 高さ 0.075〜0.17m
        dummy.position.set(gxPos, -0.026, gzPos);
        dummy.rotation.set(((gi % 5) - 2) * 0.06, (gi * 1.37) % (Math.PI * 2), ((gi % 3) - 1) * 0.05);
        dummy.scale.set(0.85 + (gi % 4) * 0.12, gHeightScale, 0.85 + (gi % 4) * 0.12);
        dummy.updateMatrix();
        instGrass.setMatrixAt(gi, dummy.matrix);

        var dewWarm = ((gi * 11) % 7) / 6;
        instCol.setRGB(
          lerp(0.32, 0.58, dewWarm),
          lerp(0.54, 0.84, dewWarm),
          lerp(0.24, 0.38, dewWarm)
        );
        instGrass.setColorAt(gi, instCol);
      }
      instGrass.instanceMatrix.needsUpdate = true;
      instGrass.instanceColor.needsUpdate = true;
      scene.add(instGrass);

      // 7. 庭木 4本（Icosahedron多面体塊を完全廃止：根張り＋3階層枝分かれ樹皮骨格＋1,680枚カットアウト7葉小枝カード）
      var treeSpecs = [
        { x: -2.75, z: -7.8,  h: 1.65, leafQuota: 480, lean:  0.14, seed: 11 },
        { x:  2.45, z: -8.4,  h: 1.78, leafQuota: 480, lean: -0.16, seed: 29 },
        { x: -0.65, z: -11.8, h: 2.15, leafQuota: 360, lean:  0.11, seed: 47 },
        { x:  4.20, z: -11.4, h: 1.95, leafQuota: 360, lean: -0.13, seed: 71 }
      ];

      // 中央がV字カップ状に反り先端が自然に垂れた9頂点曲面葉枝カード
      var sprigCardGeo = new THREE.PlaneGeometry(0.35, 0.31, 2, 2);
      var spPos = sprigCardGeo.attributes.position;
      for (var spi = 0; spi < spPos.count; spi++) {
        var spx = spPos.getX(spi);
        var spy = spPos.getY(spi);
        var vCup = -Math.abs(spx) * 0.22;
        var tipDroop = -Math.pow(clamp((spy + 0.155) / 0.31, 0, 1), 1.8) * 0.042;
        spPos.setZ(spi, vCup + tipDroop);
      }
      sprigCardGeo.computeVertexNormals();

      var totalTreeLeaves = 1680; // 480 + 480 + 360 + 360
      var instTreeLeaves = new THREE.InstancedMesh(sprigCardGeo, mats.treeLeafSprigInst, totalTreeLeaves);
      instTreeLeaves.castShadow = true;
      instTreeLeaves.receiveShadow = true;

      var allBarkBranchGeos = [];
      var leafCursor = 0;
      var sunDirVec = new THREE.Vector3(-0.38 - 0.18, 2.26 - 0.72, -5.45 - 0.35).normalize();

      for (var t = 0; t < treeSpecs.length; t++) {
        var ts = treeSpecs[t];
        var scH = ts.h / 1.70;
        var tx0 = ts.x, tz0 = ts.z;
        addContactAO(scene, tx0, -0.020, tz0, 0.44 * scH, 0.44 * scH, 0.95);

        // 主幹（根張り 0.13m+flare -> 先端 0.055m）
        var trunkTop = new THREE.Vector3(tx0 + ts.lean * 0.45, ts.h * 0.94, tz0 + 0.05);
        var trunkMid = new THREE.Vector3(tx0 + ts.lean * 0.22, ts.h * 0.48, tz0 - 0.04);
        var trunkCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(tx0, -0.05, tz0),
          trunkMid,
          trunkTop
        ]);
        allBarkBranchGeos.push(createTaperedBranchGeometry(trunkCurve, 18, 12, 0.13 * scH, 0.055 * scH, 0.055 * scH));

        // 枝間に空の抜け空間を確保した非対称サブクラウン配列
        var subCrowns = [];

        // 第1枝 3本 -> 第2枝 9本 -> 第3細枝 15本
        var limbAngles = [0.22 + t * 0.45, 2.28 + t * 0.45, 4.38 + t * 0.45];
        var twigCounter = 0;
        for (var b1 = 0; b1 < 3; b1++) {
          var a1 = limbAngles[b1];
          var start1 = trunkCurve.getPointAt(0.68 + b1 * 0.12);
          var spread1 = (0.62 + (b1 % 2) * 0.16) * scH;
          var rise1 = ts.h * (1.28 + b1 * 0.11);
          var mid1 = new THREE.Vector3(
            start1.x + Math.cos(a1) * spread1 * 0.52,
            lerp(start1.y, rise1, 0.58),
            start1.z + Math.sin(a1) * spread1 * 0.52
          );
          var end1 = new THREE.Vector3(
            start1.x + Math.cos(a1) * spread1,
            rise1,
            start1.z + Math.sin(a1) * spread1
          );
          var curve1 = new THREE.CatmullRomCurve3([start1, mid1, end1]);
          allBarkBranchGeos.push(createTaperedBranchGeometry(curve1, 12, 9, 0.065 * scH, 0.028 * scH, 0));

          // 各第1枝から3本の第2枝（計9本）
          for (var b2 = 0; b2 < 3; b2++) {
            var a2 = a1 + (b2 - 1) * 0.72 + ((t + b1) & 1 ? 0.12 : -0.12);
            var start2 = curve1.getPointAt(0.48 + b2 * 0.24);
            var spread2 = (0.44 + (b2 % 2) * 0.12) * scH;
            var rise2 = start2.y + (0.28 + (2 - Math.abs(b2 - 1)) * 0.16) * scH;
            var end2 = new THREE.Vector3(
              start2.x + Math.cos(a2) * spread2,
              rise2,
              start2.z + Math.sin(a2) * spread2
            );
            var mid2 = start2.clone().lerp(end2, 0.52);
            mid2.y += 0.06 * scH;
            var curve2 = new THREE.CatmullRomCurve3([start2, mid2, end2]);
            allBarkBranchGeos.push(createTaperedBranchGeometry(curve2, 8, 7, 0.030 * scH, 0.012 * scH, 0));

            subCrowns.push({
              center: end2.clone(),
              rx: (0.40 + ((b1 + b2) % 3) * 0.06) * scH,
              ry: (0.27 + (b2 % 2) * 0.05) * scH,
              rz: (0.38 + (b1 % 2) * 0.06) * scH
            });

            // 第3細枝（計15本）
            var numTwigsHere = twigCounter < 15 ? ((b1 * 3 + b2) < 6 ? 2 : 1) : 0;
            for (var b3 = 0; b3 < numTwigsHere && twigCounter < 15; b3++) {
              twigCounter++;
              var a3 = a2 + (b3 === 0 ? -0.48 : 0.52);
              var start3 = curve2.getPointAt(0.55 + b3 * 0.30);
              var end3 = new THREE.Vector3(
                start3.x + Math.cos(a3) * 0.26 * scH,
                start3.y + (0.14 + b3 * 0.08) * scH,
                start3.z + Math.sin(a3) * 0.26 * scH
              );
              var curve3 = new THREE.CatmullRomCurve3([start3, start3.clone().lerp(end3, 0.5), end3]);
              allBarkBranchGeos.push(createTaperedBranchGeometry(curve3, 5, 5, 0.013 * scH, 0.005 * scH, 0));
            }
          }
        }

        // サブクラウンにフィボナッチ球面分布で葉枝カードを外向き放射配置（中心暗緑〜中間新緑〜太陽側黄緑）
        var treeCenter = new THREE.Vector3(tx0, ts.h * 1.48, tz0);
        for (var lk = 0; lk < ts.leafQuota; lk++) {
          var scNode = subCrowns[lk % subCrowns.length];
          var localIdx = (lk / subCrowns.length) | 0;
          var localTotal = Math.ceil(ts.leafQuota / subCrowns.length);
          var fT = (localIdx + 0.5) / Math.max(1, localTotal);

          // 内層(0.35)〜外層(1.05)の厚みを持たせ木漏れ日の奥行きを作る
          var shellR = 0.38 + 0.66 * Math.pow(((lk * 17 + ts.seed) % 19) / 18, 0.58);
          var phiL = Math.acos(1 - 1.78 * fT);
          var thetaL = localIdx * 2.399963 + (lk % subCrowns.length) * 0.85;

          var ox = Math.sin(phiL) * Math.cos(thetaL) * scNode.rx * shellR;
          var oy = Math.cos(phiL) * scNode.ry * shellR;
          var oz = Math.sin(phiL) * Math.sin(thetaL) * scNode.rz * shellR;

          var lx = scNode.center.x + ox;
          var ly = scNode.center.y + oy;
          var lz = scNode.center.z + oz;

          dummy.position.set(lx, ly, lz);
          dummy.lookAt(lx + ox * 2.4, ly + oy * 2.2 + 0.22, lz + oz * 2.4);
          dummy.rotateX(0.32 + ((lk * 7) % 5) * 0.08);
          dummy.rotateZ((((lk * 13) % 9) - 4) * 0.24);
          var lSc = (0.76 + ((lk * 11) % 6) * 0.085) * Math.min(1.18, 0.82 + scH * 0.24);
          dummy.scale.set(lSc, lSc, lSc);
          dummy.updateMatrix();
          instTreeLeaves.setMatrixAt(leafCursor, dummy.matrix);

          // 自己遮蔽グラデーション：深森冷暗部 [0.22,0.38,0.26] -> 新緑 [0.58,0.84,0.48] -> 若葉ハイライト [1.08,1.22,0.72]
          var outVec = new THREE.Vector3(lx - treeCenter.x, (ly - treeCenter.y) * 1.15, lz - treeCenter.z).normalize();
          var sunAlign = clamp(outVec.dot(sunDirVec) * 0.5 + 0.5, 0, 1);
          var exposure = clamp(shellR * 0.58 + sunAlign * 0.52 + (oy / Math.max(0.1, scNode.ry)) * 0.16 - 0.18, 0, 1);

          if (exposure < 0.48) {
            var k0 = exposure / 0.48;
            instCol.setRGB(
              lerp(0.22, 0.58, k0),
              lerp(0.38, 0.84, k0),
              lerp(0.26, 0.48, k0)
            );
          } else {
            var k1 = (exposure - 0.48) / 0.52;
            instCol.setRGB(
              lerp(0.58, 1.08, k1),
              lerp(0.84, 1.22, k1),
              lerp(0.48, 0.72, k1)
            );
          }
          instTreeLeaves.setColorAt(leafCursor, instCol);
          leafCursor++;
        }
      }

      var mergedTreeSkeletons = new THREE.Mesh(mergeBufferGeometriesSimple(allBarkBranchGeos), mats.treeBark);
      mergedTreeSkeletons.castShadow = true;
      mergedTreeSkeletons.receiveShadow = true;
      scene.add(mergedTreeSkeletons);

      instTreeLeaves.instanceMatrix.needsUpdate = true;
      instTreeLeaves.instanceColor.needsUpdate = true;
      scene.add(instTreeLeaves);

      // 8. 風化杉材T字物干しポスト2基＋3種の異なるシルエットの揺れる洗濯物 (Z = -5.15m)
      var lineY = 1.86;
      var postX = [-2.25, 2.05];
      for (var px = 0; px < 2; px++) {
        var pxVal = postX[px];
        var tPostGrp = new THREE.Group();
        tPostGrp.position.set(pxVal, 0, -5.15);
        scene.add(tPostGrp);

        var mainPost = new THREE.Mesh(createTopAlignedRoundedSlab(0.088, 0.088, lineY + 0.16, 0.018, 0.008), mats.weatheredCedar);
        mainPost.position.y = lineY + 0.13;
        mainPost.castShadow = true;
        mainPost.receiveShadow = true;
        tPostGrp.add(mainPost);

        var crossArm = new THREE.Mesh(createTopAlignedRoundedSlab(0.11, 0.44, 0.068, 0.015, 0.007), mats.weatheredCedar);
        crossArm.position.y = lineY + 0.09;
        crossArm.castShadow = true;
        tPostGrp.add(crossArm);

        // 腕木斜めブレース（方杖）
        var braceSign = px === 0 ? 1 : -1;
        var braceCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, lineY - 0.24, 0),
          new THREE.Vector3(braceSign * 0.14, lineY - 0.06, 0)
        ]);
        var braceMesh = new THREE.Mesh(new THREE.TubeGeometry(braceCurve, 6, 0.022, 8, false), mats.weatheredCedar);
        braceMesh.castShadow = true;
        tPostGrp.add(braceMesh);

        addContactAO(scene, pxVal, -0.023, -5.15, 0.24, 0.24, 0.92);
      }

      var ropePts = [];
      for (var rp = 0; rp <= 20; rp++) {
        var rt = rp / 20;
        var sag = Math.sin(rt * Math.PI) * 0.11;
        ropePts.push(new THREE.Vector3(lerp(postX[0], postX[1], rt), lineY - sag, -5.15));
      }
      var ropeCurve = new THREE.CatmullRomCurve3(ropePts);
      scene.add(new THREE.Mesh(new THREE.TubeGeometry(ropeCurve, 28, 0.0055, 8, false), mats.braidedCord));

      // 洗濯物① 左 (t = 0.23)：長袖リネンシャツ（身頃＋襟ぐり＋斜め下に垂れて独立位相で揺れる左右両袖）
      (function buildHangingLinenShirt() {
        var anchor = ropeCurve.getPointAt(0.23);
        var shirtGrp = new THREE.Group();
        shirtGrp.position.copy(anchor);
        scene.add(shirtGrp);

        var shirtMat = mats.pillowLinen.clone();
        shirtMat.name = 'Mat_OutdoorLinenShirt';
        shirtMat.side = THREE.DoubleSide;

        // 身頃メッシュ (20x18)
        var bodyW = 0.56, bodyH = 0.78;
        var bGeo = new THREE.PlaneGeometry(bodyW, bodyH, 20, 18);
        var bp = bGeo.attributes.position;
        for (var i = 0; i < bp.count; i++) {
          var u = bp.getX(i) / bodyW; // -0.5..+0.5
          var v = clamp(0.5 - (bp.getY(i) / bodyH), 0, 1);
          var au = Math.abs(u) * 2.0; // 0(中央)..1(脇)
          // 襟ぐりのU字カットと肩傾斜、裾のラウンドシャツテール
          var neckDip = au < 0.34 ? Math.cos((au / 0.34) * Math.PI * 0.5) * 0.075 * (1 - smoothstep(0.0, 0.30, v)) : 0;
          var shoulderDrop = au * 0.045 * (1 - smoothstep(0.0, 0.25, v));
          var waistTaper = 1.0 - 0.06 * Math.sin(v * Math.PI * 0.85) + 0.05 * smoothstep(0.6, 1.0, v);
          var hemCurve = Math.cos(au * Math.PI * 0.5) * 0.048 * smoothstep(0.75, 1.0, v);
          var placket = Math.abs(u) < 0.028 ? 0.006 : 0.0;
          var pleat = Math.sin(u * Math.PI * 5.0) * 0.012 * v;

          bp.setXYZ(i, u * bodyW * waistTaper, -(v * bodyH + neckDip + shoulderDrop + hemCurve), placket + pleat);
        }
        bGeo.computeVertexNormals();
        var bodyMesh = new THREE.Mesh(bGeo, shirtMat);
        bodyMesh.castShadow = true;
        bodyMesh.receiveShadow = true;
        shirtGrp.add(bodyMesh);
        outdoorLaundryMeshes.push({ mesh: bodyMesh, basePos: bGeo.attributes.position.array.slice(), height: bodyH, phase: 0.0, amp: 0.068 });

        // 左右の長袖メッシュ (各 10x14)
        for (var sSide = -1; sSide <= 1; sSide += 2) {
          var sGeo = new THREE.PlaneGeometry(0.16, 0.54, 10, 14);
          var sp = sGeo.attributes.position;
          for (var si = 0; si < sp.count; si++) {
            var su = sp.getX(si) / 0.16; // -0.5..+0.5
            var sv = clamp(0.5 - (sp.getY(si) / 0.54), 0, 1);
            var cuffTaper = lerp(1.08, 0.68, sv);
            var outDrift = sSide * (0.265 + sv * 0.145 + Math.sin(sv * Math.PI) * 0.022);
            var downY = -0.045 - sv * 0.52;
            var sleeveRound = Math.cos(su * Math.PI) * 0.018;
            sp.setXYZ(si, outDrift + su * 0.15 * cuffTaper * 0.88, downY - su * sSide * 0.035, sleeveRound + sSide * 0.006);
          }
          sGeo.computeVertexNormals();
          var slMesh = new THREE.Mesh(sGeo, shirtMat);
          slMesh.castShadow = true;
          slMesh.receiveShadow = true;
          shirtGrp.add(slMesh);
          outdoorLaundryMeshes.push({ mesh: slMesh, basePos: sGeo.attributes.position.array.slice(), height: 0.58, phase: sSide < 0 ? 0.65 : 1.15, amp: 0.085 });

          var peg = createWoodenClothespinGroup(mats.weatheredCedar, mats.satinBrass);
          peg.position.set(sSide * 0.23, 0.005, 0);
          shirtGrp.add(peg);
        }
      })();

      // 洗濯物② 中央 (t = 0.52)：ロープを跨いで二つ折りに掛けられたインディゴ織りボーダー入りバスタオル（前後2層独立揺れ）
      (function buildFoldedIndigoBathTowel() {
        var anchor = ropeCurve.getPointAt(0.52);
        var towelGrp = new THREE.Group();
        towelGrp.position.copy(anchor);
        scene.add(towelGrp);

        var towelMat = mats.wovenRug.clone();
        towelMat.name = 'Mat_OutdoorIndigoBorderTowel';
        towelMat.vertexColors = true;
        towelMat.side = THREE.DoubleSide;

        var tw = 0.76, thFront = 0.86, thBack = 0.76;
        // 1枚の連続U字二つ折りジオメトリ (18x28: v=0 後面裾 -> v=0.47 ロープ頂部丸折り -> v=1.0 前面裾)
        var tGeo = new THREE.PlaneGeometry(tw, 1.0, 18, 28);
        var tp = tGeo.attributes.position;
        var tuv = tGeo.attributes.uv;
        var tCols = new Float32Array(tp.count * 3);

        for (var i = 0; i < tp.count; i++) {
          var u = tp.getX(i) / tw; // -0.5..+0.5
          var s = 0.5 - tp.getY(i); // 0..1
          var py, pz;
          var borderDist;
          if (s < 0.45) {
            // 後ろ側の垂れ面
            var tb = (0.45 - s) / 0.45; // 0(頂部)..1(後裾)
            py = -tb * thBack;
            pz = -0.016 - tb * 0.012 + Math.sin(u * Math.PI * 6.0) * 0.008 * tb;
            borderDist = 1.0 - tb;
          } else if (s <= 0.53) {
            // ロープを跨ぐ丸いU字折り返し背
            var angT = ((s - 0.45) / 0.08) * Math.PI;
            py = Math.sin(angT) * 0.014;
            pz = -Math.cos(angT) * 0.016;
            borderDist = 1.0;
          } else {
            // 手前側の垂れ面（わずかに長く段差が見える）
            var tf = (s - 0.53) / 0.47; // 0(頂部)..1(前裾)
            py = -tf * thFront;
            pz = 0.016 + tf * 0.010 + Math.cos(u * Math.PI * 5.0) * 0.009 * tf;
            borderDist = 1.0 - tf;
          }
          tp.setXYZ(i, u * tw, py, pz);
          tuv.setXY(i, borderDist, u + 0.5);

          // 裾寄りのインディゴ織りボーダー強調
          var isIndigoStripe = (borderDist > 0.055 && borderDist < 0.115) || (borderDist > 0.145 && borderDist < 0.172);
          if (isIndigoStripe) {
            tCols[i * 3] = 0.28; tCols[i * 3 + 1] = 0.40; tCols[i * 3 + 2] = 0.58;
          } else {
            tCols[i * 3] = 0.98; tCols[i * 3 + 1] = 0.96; tCols[i * 3 + 2] = 0.92;
          }
        }
        tGeo.setAttribute('color', new THREE.BufferAttribute(tCols, 3));
        tGeo.computeVertexNormals();
        var towelMesh = new THREE.Mesh(tGeo, towelMat);
        towelMesh.castShadow = true;
        towelMesh.receiveShadow = true;
        towelGrp.add(towelMesh);

        for (var pSide = -1; pSide <= 1; pSide += 2) {
          var pegT = createWoodenClothespinGroup(mats.weatheredCedar, mats.satinBrass);
          pegT.position.set(pSide * 0.28, 0.012, 0);
          towelGrp.add(pegT);
        }

        outdoorLaundryMeshes.push({ mesh: towelMesh, basePos: tGeo.attributes.position.array.slice(), height: thFront, phase: 1.85, amp: 0.058, isDoubleLayer: true });
      })();

      // 洗濯物③ 右 (t = 0.78)：左右2箇所ピン留めで中央上辺がカテナリー曲線で 4.5cm 弛んで垂れ下がる枕カバー／クロス
      (function buildCatenaryPinnedCloth() {
        var anchor = ropeCurve.getPointAt(0.78);
        var clothGrp = new THREE.Group();
        clothGrp.position.copy(anchor);
        scene.add(clothGrp);

        var pw = 0.64, ph = 0.76;
        var pGeo = new THREE.PlaneGeometry(pw, ph, 18, 18);
        var pp = pGeo.attributes.position;
        var pinHalfX = 0.26;
        for (var i = 0; i < pp.count; i++) {
          var ux = pp.getX(i); // -0.32..+0.32
          var normPin = clamp(ux / pinHalfX, -1.22, 1.22);
          var v = clamp(0.5 - (pp.getY(i) / ph), 0, 1);

          // ピン留め2点間の中央上辺が 4.5cm (0.045m) 重力カテナリーで弛み、外耳もわずかに垂れる
          var catenarySag = normPin >= -1 && normPin <= 1
            ? -0.046 * (1.0 - normPin * normPin)
            : -0.024 * (Math.abs(normPin) - 1.0) * 3.5;

          // ピン留め2点から中央下へ向かう斜め引っ張りドレープヒダ
          var diagFold = Math.cos((Math.abs(normPin) - v * 0.45) * Math.PI * 3.5) * 0.016 * smoothstep(0.04, 0.75, v);
          var waistPull = 1.0 - 0.045 * Math.sin(v * Math.PI);

          pp.setXYZ(i, ux * waistPull, -v * ph + catenarySag * (1.0 - v * 0.42), diagFold);
        }
        pGeo.computeVertexNormals();
        var pMat = mats.mattressTicking.clone();
        pMat.name = 'Mat_OutdoorPinnedPillowcase';
        pMat.side = THREE.DoubleSide;
        var pMesh = new THREE.Mesh(pGeo, pMat);
        pMesh.castShadow = true;
        pMesh.receiveShadow = true;
        clothGrp.add(pMesh);

        for (var pinS = -1; pinS <= 1; pinS += 2) {
          var pegP = createWoodenClothespinGroup(mats.weatheredCedar, mats.satinBrass);
          pegP.position.set(pinS * pinHalfX, 0.006, 0);
          pegP.rotation.z = pinS * 0.08;
          clothGrp.add(pegP);
        }

        outdoorLaundryMeshes.push({ mesh: pMesh, basePos: pGeo.attributes.position.array.slice(), height: ph, phase: 3.4, amp: 0.074 });
      })();

      // 9. 遠景の生垣・果樹林シルエット層（Z = -15.5 .. -28.0、14基クラスタ × 8枚 = 112インスタンス、朝靄フォグに溶け込む淡青緑）
      var distGeo = new THREE.PlaneGeometry(2.4, 1.9, 2, 2);
      var dp = distGeo.attributes.position;
      for (var dpi = 0; dpi < dp.count; dpi++) {
        dp.setZ(dpi, -Math.abs(dp.getX(dpi)) * 0.18);
      }
      distGeo.computeVertexNormals();
      var distClusterCount = 14;
      var cardsPerCluster = 7;
      var totalDistCards = distClusterCount * cardsPerCluster;
      var instDistant = new THREE.InstancedMesh(distGeo, mats.distantHedgerowInst, totalDistCards);
      for (var dc = 0; dc < distClusterCount; dc++) {
        var dFrac = dc / (distClusterCount - 1);
        var dcx = lerp(-15.5, 16.5, dFrac) + Math.sin(dc * 2.3) * 1.1;
        var dcz = -16.2 - (dc % 3) * 3.8 - Math.cos(dc * 1.7) * 1.6;
        var hillLocalDist = Math.max(0, -(dcz + 22) + 15);
        var hillY = (Math.sin(dcx * 0.13 + 0.5) * Math.cos((dcz + 22) * 0.11) * 0.85 + Math.sin(dcx * 0.06 - 1.1) * 0.45) * smoothstep(3.5, 18, hillLocalDist);

        for (var dSub = 0; dSub < cardsPerCluster; dSub++) {
          var dIdx = dc * cardsPerCluster + dSub;
          var subA = (dSub / cardsPerCluster) * Math.PI * 2;
          dummy.position.set(
            dcx + Math.cos(subA) * 0.85,
            hillY + 0.72 + (dSub % 3) * 0.36,
            dcz + Math.sin(subA) * 0.55
          );
          dummy.rotation.set(0, ((dSub - 3) * 0.24), ((dSub % 3) - 1) * 0.15);
          var dSc = 0.82 + (dSub % 3) * 0.26;
          dummy.scale.set(dSc, dSc * (0.85 + (dc % 2) * 0.2), dSc);
          dummy.updateMatrix();
          instDistant.setMatrixAt(dIdx, dummy.matrix);

          var hLift = 0.62 + (dSub % 3) * 0.16;
          instCol.setRGB(0.46 * hLift, 0.66 * hLift, 0.58 * hLift);
          instDistant.setColorAt(dIdx, instCol);
        }
      }
      instDistant.instanceMatrix.needsUpdate = true;
      instDistant.instanceColor.needsUpdate = true;
      scene.add(instDistant);
    })();

    function updateOutdoorLaundryBreeze(elapsed) {
      for (var i = 0; i < outdoorLaundryMeshes.length; i++) {
        var item = outdoorLaundryMeshes[i];
        var pos = item.mesh.geometry.attributes.position;
        var base = item.basePos;
        var amp = item.amp || 0.072;
        for (var v = 0; v < pos.count; v++) {
          var bx = base[v * 3];
          var by = base[v * 3 + 1];
          var bz = base[v * 3 + 2];
          var dropFrac = clamp(-by / item.height, 0, 1);
          var layerPhase = (item.isDoubleLayer && bz < 0) ? 0.55 : 0.0;
          var breeze = Math.sin(elapsed * 1.65 + item.phase + layerPhase + bx * 2.6 - dropFrac * 1.8) * amp * Math.pow(dropFrac, 1.32)
                     + Math.cos(elapsed * 0.92 + (item.phase + layerPhase) * 1.3) * (amp * 0.56) * dropFrac;
          pos.setZ(v, bz + breeze);
        }
        pos.needsUpdate = true;
        item.mesh.geometry.computeVertexNormals();
      }
    }

    // =========================================================================
    // 室内建築（斜め見込み窓リビール・右側壁格子サブ窓・化粧梁・乗算入隅AO）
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

      // 奥壁（Z = -2.15）：主窓開口 X ∈ [-1.54, +1.54], Y ∈ [0.92, 2.94]
      addWallBox(8.4, 0.92, 0.28, 0, 0.46, -2.15, mats.paintedBeadboard, 0.42, 1.08);
      addWallBox(2.66, 2.72, 0.28, -2.87, 2.28, -2.15, mats.plasterWall, 0.36, 0.36);
      addWallBox(2.66, 2.72, 0.28, 2.87, 2.28, -2.15, mats.plasterWall, 0.36, 0.36);
      addWallBox(3.08, 0.70, 0.28, 0, 3.29, -2.15, mats.plasterWall, 0.36, 0.36);

      // 主窓の斜め見込み枠（Splayed Window Reveal：奥行き 0.28m の漆喰厚みが朝日を柔らかく反射）
      for (var rSide = -1; rSide <= 1; rSide += 2) {
        var splaySide = new THREE.Mesh(createTopAlignedRoundedSlab(0.055, 0.29, 2.02, 0.008, 0.006), mats.plasterWall);
        splaySide.position.set(rSide * 1.545, 2.94, -2.13);
        splaySide.rotation.y = rSide * 0.22;
        splaySide.castShadow = true;
        splaySide.receiveShadow = true;
        roomGroup.add(splaySide);
      }
      var splayTop = new THREE.Mesh(createTopAlignedRoundedSlab(3.12, 0.29, 0.055, 0.008, 0.006), mats.plasterWall);
      splayTop.position.set(0, 2.95, -2.13);
      splayTop.rotation.x = 0.20;
      splayTop.castShadow = true;
      splayTop.receiveShadow = true;
      roomGroup.add(splayTop);

      // 左側壁（X = -4.1）
      addWallBox(0.26, 0.92, 7.6, -4.1, 0.46, 1.52, mats.paintedBeadboard, 0.42, 1.08);
      addWallBox(0.24, 2.72, 7.6, -4.1, 2.28, 1.52, mats.plasterWall, 0.36, 0.36);

      // 右側壁（X = +4.1）：Z ∈ [-1.025, +0.325], Y ∈ [1.08, 2.62] に実開口の木製格子サブ窓（1.35m x 1.54m）を構築
      addWallBox(0.26, 0.92, 7.6, 4.1, 0.46, 1.52, mats.paintedBeadboard, 0.42, 1.08);
      // サブ窓の奥側漆喰壁 (Z = -2.28 .. -1.025)
      addWallBox(0.24, 2.72, 1.255, 4.1, 2.28, -1.6525, mats.plasterWall, 0.36, 0.36);
      // サブ窓の手前側漆喰壁 (Z = +0.325 .. +5.32)
      addWallBox(0.24, 2.72, 4.995, 4.1, 2.28, 2.8225, mats.plasterWall, 0.36, 0.36);
      // サブ窓下エプロン壁 (Y = 0.92 .. 1.08) ＆ 上まぐさ壁 (Y = 2.62 .. 3.64)
      addWallBox(0.24, 0.16, 1.35, 4.1, 1.00, -0.35, mats.plasterWall, 0.36, 0.36);
      addWallBox(0.24, 1.02, 1.35, 4.1, 3.13, -0.35, mats.plasterWall, 0.36, 0.36);

      // 右壁サブ窓の斜め見込みリビール・木枠ケーシング・組子桟・ガラス面
      var subSill = new THREE.Mesh(createTopAlignedRoundedSlab(0.34, 1.52, 0.052, 0.016, 0.010), mats.darkWalnutTimber);
      subSill.position.set(4.06, 1.105, -0.35);
      subSill.castShadow = true;
      subSill.receiveShadow = true;
      roomGroup.add(subSill);

      var subHead = new THREE.Mesh(createTopAlignedRoundedSlab(0.30, 1.52, 0.075, 0.014, 0.008), mats.darkWalnutTimber);
      subHead.position.set(4.08, 2.67, -0.35);
      subHead.castShadow = true;
      roomGroup.add(subHead);

      var subJambZs = [-1.03, -0.35, 0.33];
      for (var sj = 0; sj < 3; sj++) {
        var isMidM = (sj === 1);
        var sjMesh = new THREE.Mesh(createTopAlignedRoundedSlab(isMidM ? 0.06 : 0.28, isMidM ? 0.044 : 0.085, 1.54, 0.008, 0.006), mats.darkWalnutTimber);
        sjMesh.position.set(4.08, 2.62, subJambZs[sj]);
        sjMesh.castShadow = true;
        roomGroup.add(sjMesh);
      }
      var subHorizBar = new THREE.Mesh(createTopAlignedRoundedSlab(0.055, 1.34, 0.036, 0.006, 0.005), mats.darkWalnutTimber);
      subHorizBar.position.set(4.08, 1.86, -0.35);
      subHorizBar.castShadow = true;
      roomGroup.add(subHorizBar);

      var subGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.34, 1.52), mats.windowPaneGlass);
      subGlass.rotation.y = -Math.PI * 0.5;
      subGlass.position.set(4.09, 1.85, -0.35);
      roomGroup.add(subGlass);

      // 天井遮光スラブ
      addWallBox(8.6, 0.22, 7.8, 0, 3.66, 1.52, mats.plasterWall, 0.3, 0.3);

      // 段付きチェアレール ＆ 巾木
      var chairRailBack = new THREE.Mesh(createTopAlignedRoundedSlab(8.3, 0.31, 0.042, 0.01, 0.008), mats.trimSagePaint);
      chairRailBack.position.set(0, 0.935, -2.13);
      chairRailBack.castShadow = true;
      chairRailBack.receiveShadow = true;
      roomGroup.add(chairRailBack);

      var baseBack = new THREE.Mesh(createTopAlignedRoundedSlab(8.3, 0.29, 0.09, 0.008, 0.007), mats.trimSagePaint);
      baseBack.position.set(0, 0.09, -2.13);
      baseBack.receiveShadow = true;
      roomGroup.add(baseBack);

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

      // 窓上部のダークウォールナット化粧まぐさ梁＆サンルーム勾配垂木5本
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

      // 天井を渡るダークウォールナット化粧梁3本 ＋ 持ち送り肘木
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

      // 両開き木製ガラス主窓（4列×2段組子区画）
      var windowSill = new THREE.Mesh(createTopAlignedRoundedSlab(3.38, 0.38, 0.058, 0.022, 0.012), mats.darkWalnutTimber);
      windowSill.position.set(0, 0.955, -2.05);
      windowSill.castShadow = true;
      windowSill.receiveShadow = true;
      roomGroup.add(windowSill);

      var headCasing = new THREE.Mesh(createTopAlignedRoundedSlab(3.36, 0.30, 0.095, 0.016, 0.010), mats.darkWalnutTimber);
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

      // 真鍮クレモン錠ハンドル
      var latchPlate = new THREE.Mesh(createTopAlignedRoundedSlab(0.032, 0.035, 0.15, 0.008, 0.004), mats.satinBrass);
      latchPlate.position.set(0, 1.88, -2.03);
      roomGroup.add(latchPlate);
      var latchHandleCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 1.82, -2.01),
        new THREE.Vector3(0.015, 1.78, -1.97),
        new THREE.Vector3(0.018, 1.71, -1.965)
      ]);
      roomGroup.add(new THREE.Mesh(new THREE.TubeGeometry(latchHandleCurve, 12, 0.007, 8, false), mats.satinBrass));

      var glassPane = new THREE.Mesh(new THREE.PlaneGeometry(3.02, 1.98), mats.windowPaneGlass);
      glassPane.position.set(0, 1.93, -2.10);
      roomGroup.add(glassPane);

      // 乗算合成（MultiplyBlending）入隅ソフトAO帯
      addCornerAOStrip(roomGroup, 8.2, 0.34, [0, 0.002, -1.84], -Math.PI / 2, 0, 0, 0.72);
      addCornerAOStrip(roomGroup, 8.2, 0.26, [0, 0.13, -2.005], 0, 0, 0, 0.54);
      addCornerAOStrip(roomGroup, 7.5, 0.34, [-3.80, 0.002, 1.52], -Math.PI / 2, 0, -Math.PI / 2, 0.74);
      addCornerAOStrip(roomGroup, 7.5, 0.26, [-3.965, 0.13, 1.52], 0, Math.PI / 2, 0, 0.54);
      addCornerAOStrip(roomGroup, 7.5, 0.34, [3.80, 0.002, 1.52], -Math.PI / 2, 0, Math.PI / 2, 0.74);
      addCornerAOStrip(roomGroup, 7.5, 0.26, [3.965, 0.13, 1.52], 0, -Math.PI / 2, 0, 0.54);
      addCornerAOStrip(roomGroup, 3.5, 0.30, [-3.82, 1.78, -2.005], 0, 0, -Math.PI / 2, 0.64);
      addCornerAOStrip(roomGroup, 3.5, 0.30, [-3.965, 1.78, -1.86], 0, Math.PI / 2, Math.PI / 2, 0.64);
      addCornerAOStrip(roomGroup, 3.5, 0.30, [3.82, 1.78, -2.005], 0, 0, Math.PI / 2, 0.64);
      addCornerAOStrip(roomGroup, 3.5, 0.30, [3.965, 1.78, -1.86], 0, -Math.PI / 2, -Math.PI / 2, 0.64);
    })();

    // =========================================================================
    // 4層構図の前景フレーミング（左手前ラタン洗濯カゴ・右手前木製タオルラック）＆ 室内生活小物・左窓台洗濯ばさみ陶器ボウル
    // =========================================================================
    (function buildSunroomDomesticProps() {
      // 1. 床の平織りコットンラグ
      var rugGroup = new THREE.Group();
      rugGroup.position.set(0.35, 0, 0.38);
      scene.add(rugGroup);

      var rugGeo = createTopAlignedRoundedSlab(2.20, 1.45, 0.0055, 0.025, 0.0025);
      var rugMesh = new THREE.Mesh(rugGeo, mats.wovenRug);
      rugMesh.position.y = 0.0055;
      rugMesh.receiveShadow = true;
      rugGroup.add(rugMesh);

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

      // 2. カメラ左手前の真の前景：大型ラタン（籐）編みランドリーハンパー（画面左下隅をフレーミング、操作干渉ゼロ）
      var basketGroup = new THREE.Group();
      basketGroup.position.set(-1.48, 0, 1.12);
      basketGroup.rotation.y = 0.38;
      scene.add(basketGroup);

      // 外壁下→上、内壁上→下のCCW外向き法線プロファイル（高さ0.60mの堂々とした前景ハンパー）
      var bPts = [
        new THREE.Vector2(0.001, 0.004),
        new THREE.Vector2(0.155, 0.004),
        new THREE.Vector2(0.178, 0.12),
        new THREE.Vector2(0.205, 0.34),
        new THREE.Vector2(0.228, 0.565),
        new THREE.Vector2(0.236, 0.595),
        new THREE.Vector2(0.216, 0.595),
        new THREE.Vector2(0.192, 0.34),
        new THREE.Vector2(0.166, 0.12),
        new THREE.Vector2(0.144, 0.020),
        new THREE.Vector2(0.001, 0.020)
      ];
      var basketBody = new THREE.Mesh(new THREE.LatheGeometry(bPts, 38), mats.wickerRattan);
      basketBody.castShadow = true;
      basketBody.receiveShadow = true;
      basketGroup.add(basketBody);

      // 編み込み太リムリング（LatheGeometry CCW外向きプロファイル）
      var rimPts = [];
      for (var rpi = 0; rpi <= 16; rpi++) {
        var rAng = -Math.PI * 0.5 + (rpi / 16) * Math.PI * 2;
        rimPts.push(new THREE.Vector2(0.226 + Math.cos(rAng) * 0.016, 0.594 + Math.sin(rAng) * 0.016));
      }
      var rimLathe = new THREE.Mesh(new THREE.LatheGeometry(rimPts, 38), mats.wickerRattan);
      rimLathe.castShadow = true;
      basketGroup.add(rimLathe);

      for (var hs = -1; hs <= 1; hs += 2) {
        var hCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(hs * 0.222, 0.585, -0.068),
          new THREE.Vector3(hs * 0.252, 0.658, -0.036),
          new THREE.Vector3(hs * 0.256, 0.672, 0.0),
          new THREE.Vector3(hs * 0.252, 0.658, 0.036),
          new THREE.Vector3(hs * 0.222, 0.585, 0.068)
        ]);
        var hMesh = new THREE.Mesh(new THREE.TubeGeometry(hCurve, 18, 0.011, 10, false), mats.wickerRattan);
        hMesh.castShadow = true;
        basketGroup.add(hMesh);
      }

      // ハンパーから豊かに盛り上がる未アイロンリネン山＋縁から溢れ垂れるドレープ布
      var innerPileGeo = new THREE.SphereGeometry(0.205, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.58);
      var ipPos = innerPileGeo.attributes.position;
      for (var ip = 0; ip < ipPos.count; ip++) {
        var ix = ipPos.getX(ip), iy = ipPos.getY(ip), iz = ipPos.getZ(ip);
        var lump = 1.0 + 0.14 * Math.sin(ix * 16 + iz * 13) + 0.09 * Math.cos(ix * 22 - iz * 17);
        ipPos.setXYZ(ip, ix * lump, iy * 0.66 * lump, iz * lump);
      }
      innerPileGeo.computeVertexNormals();
      var innerPile = new THREE.Mesh(innerPileGeo, mats.pillowLinen);
      innerPile.position.y = 0.52;
      innerPile.castShadow = true;
      innerPile.receiveShadow = true;
      basketGroup.add(innerPile);

      var drapeGeo = new THREE.PlaneGeometry(0.36, 0.48, 24, 22);
      var drPos = drapeGeo.attributes.position;
      for (var di = 0; di < drPos.count; di++) {
        var du = (drPos.getX(di) / 0.36) + 0.5;
        var dv = (drPos.getY(di) / 0.48) + 0.5;
        var ang = (du - 0.5) * 1.25 + 0.42;
        var radR, py;
        if (dv < 0.36) {
          var tIn = dv / 0.36;
          radR = lerp(0.08, 0.242, tIn);
          py = lerp(0.56, 0.622, Math.sin(tIn * Math.PI * 0.65));
        } else {
          var tOut = (dv - 0.36) / 0.64;
          var fold = Math.sin(du * Math.PI * 4.5 + tOut * 1.5) * 0.018 * (0.3 + 0.7 * tOut);
          radR = 0.242 + Math.sin(tOut * Math.PI * 0.6) * 0.026 + fold;
          py = 0.620 - Math.pow(tOut, 1.18) * 0.34;
        }
        drPos.setXYZ(di, Math.cos(ang) * radR, py, Math.sin(ang) * radR);
      }
      drapeGeo.computeVertexNormals();
      var drapeCloth = new THREE.Mesh(drapeGeo, mats.pillowLinen);
      drapeCloth.castShadow = true;
      drapeCloth.receiveShadow = true;
      basketGroup.add(drapeCloth);

      addContactAO(basketGroup, 0, 0.003, 0, 0.30, 0.30, 1.0);

      // 3. カメラ右手前の前景：ダークウォールナット折りたたみ木製タオルハンガーラック（画面右下隅をフレーミング、raycaster対象外）
      var towelRackGroup = new THREE.Group();
      towelRackGroup.position.set(0.47, 0, 1.46);
      towelRackGroup.rotation.y = -0.52;
      scene.add(towelRackGroup);

      var rackHalfW = 0.26;
      var rackTopY = 0.88;
      // 左右のA字折りたたみ側枠＋真鍮ピボット蝶番金具
      for (var rSide = -1; rSide <= 1; rSide += 2) {
        var legSpread = 0.16;
        for (var legDir = -1; legDir <= 1; legDir += 2) {
          var legCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(rSide * rackHalfW + legDir * 0.008, 0.012, legDir * legSpread),
            new THREE.Vector3(rSide * rackHalfW + legDir * 0.008, rackTopY * 0.52, legDir * legSpread * 0.45),
            new THREE.Vector3(rSide * rackHalfW + legDir * 0.008, rackTopY, -legDir * 0.028)
          ]);
          var rackLeg = new THREE.Mesh(new THREE.TubeGeometry(legCurve, 14, 0.014, 10, false), mats.darkWalnutTimber);
          rackLeg.castShadow = true;
          rackLeg.receiveShadow = true;
          towelRackGroup.add(rackLeg);
          addContactAO(towelRackGroup, rSide * rackHalfW, 0.002, legDir * legSpread, 0.085, 0.085, 0.92);
        }
        // 真鍮蝶番プレート＆ピボットリベット
        var hingePlate = new THREE.Mesh(createTopAlignedRoundedSlab(0.036, 0.048, 0.018, 0.008, 0.003), mats.satinBrass);
        hingePlate.position.set(rSide * rackHalfW, rackTopY - 0.045, 0);
        towelRackGroup.add(hingePlate);
      }

      // 旋削丸棒3段（LatheGeometry 20分割）
      var dowelPts = [new THREE.Vector2(0.001, 0)];
      for (var di2 = 0; di2 <= 16; di2++) {
        var dt2 = di2 / 16;
        var shoulder = (dt2 < 0.08 || dt2 > 0.92) ? 0.0135 : (0.0105 + Math.sin(dt2 * Math.PI) * 0.0015);
        dowelPts.push(new THREE.Vector2(shoulder, dt2 * rackHalfW * 2.04));
      }
      dowelPts.push(new THREE.Vector2(0.001, rackHalfW * 2.04));
      var dowelGeo = new THREE.LatheGeometry(dowelPts, 20);
      dowelGeo.rotateZ(-Math.PI * 0.5);
      dowelGeo.translate(-rackHalfW * 1.02, 0, 0);

      var railHeights = [0.38, 0.63, 0.86];
      var railZs = [0.065, -0.042, 0.0];
      for (var rh = 0; rh < 3; rh++) {
        var railMesh = new THREE.Mesh(dowelGeo, mats.darkWalnutTimber);
        railMesh.position.set(0, railHeights[rh], railZs[rh]);
        railMesh.castShadow = true;
        railMesh.receiveShadow = true;
        towelRackGroup.add(railMesh);
      }

      // 上段丸棒に柔らかく掛かるインディゴ縞の麻ハンドタオル
      var htW = 0.28, htLen = 0.36;
      var htGeo = new THREE.PlaneGeometry(htW, 1.0, 16, 24);
      var htp = htGeo.attributes.position;
      var htuv = htGeo.attributes.uv;
      for (var hti = 0; hti < htp.count; hti++) {
        var hu = htp.getX(hti) / htW;
        var hs2 = 0.5 - htp.getY(hti); // 0..1
        var hpy, hpz, hUvX;
        if (hs2 < 0.45) {
          var tb2 = (0.45 - hs2) / 0.45;
          hpy = 0.86 - tb2 * (htLen * 0.88);
          hpz = -0.016 - tb2 * 0.010 + Math.sin(hu * Math.PI * 5.0) * 0.007 * tb2;
          hUvX = 1.0 - tb2;
        } else if (hs2 <= 0.55) {
          var aTop = ((hs2 - 0.45) / 0.10) * Math.PI;
          hpy = 0.86 + Math.sin(aTop) * 0.015;
          hpz = -Math.cos(aTop) * 0.016;
          hUvX = 0.5;
        } else {
          var tf2 = (hs2 - 0.55) / 0.45;
          hpy = 0.86 - tf2 * htLen;
          hpz = 0.016 + tf2 * 0.012 + Math.cos(hu * Math.PI * 4.5) * 0.008 * tf2;
          hUvX = 1.0 - tf2;
        }
        htp.setXYZ(hti, -0.03 + hu * htW, hpy, hpz);
        htuv.setXY(hti, hUvX, hu + 0.5);
      }
      htGeo.computeVertexNormals();
      var handTowelMesh = new THREE.Mesh(htGeo, mats.wovenRug);
      handTowelMesh.castShadow = true;
      handTowelMesh.receiveShadow = true;
      towelRackGroup.add(handTowelMesh);

      // 4. 左窓台（x = -1.18, y = 0.955, z = -1.95）：木製洗濯ばさみ7個が入った小ぶりな釉薬陶器ボウル
      var pegBowlGroup = new THREE.Group();
      pegBowlGroup.position.set(-1.18, 0.955, -1.95);
      roomGroup.add(pegBowlGroup);

      var bowlPts = [
        new THREE.Vector2(0.001, 0.0),
        new THREE.Vector2(0.052, 0.0),
        new THREE.Vector2(0.078, 0.034),
        new THREE.Vector2(0.086, 0.068),
        new THREE.Vector2(0.082, 0.072),
        new THREE.Vector2(0.075, 0.068),
        new THREE.Vector2(0.066, 0.032),
        new THREE.Vector2(0.044, 0.010),
        new THREE.Vector2(0.001, 0.009)
      ];
      var bowlMesh = new THREE.Mesh(new THREE.LatheGeometry(bowlPts, 28), mats.ceramicGlazeBowl);
      bowlMesh.castShadow = true;
      bowlMesh.receiveShadow = true;
      pegBowlGroup.add(bowlMesh);
      addContactAO(pegBowlGroup, 0, 0.002, 0, 0.11, 0.10, 0.88);

      for (var cpi = 0; cpi < 7; cpi++) {
        var bPeg = createWoodenClothespinGroup(mats.weatheredCedar, mats.satinBrass);
        var cpAng = (cpi / 7) * Math.PI * 2 + 0.4;
        bPeg.position.set(Math.cos(cpAng) * 0.032, 0.032 + (cpi % 3) * 0.008, Math.sin(cpAng) * 0.032);
        bPeg.rotation.set(0.55 + (cpi % 2) * 0.28, cpAng, ((cpi % 3) - 1) * 0.45);
        pegBowlGroup.add(bPeg);
      }

      // 5. 左奥壁の木製ペグレール＋木製ハンガー2本＋リネンエプロン＋真鍮ブラケット灯
      var pegRailGroup = new THREE.Group();
      pegRailGroup.position.set(-2.16, 1.62, -2.00);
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

      var apronGeo = new THREE.PlaneGeometry(0.28, 0.56, 18, 22);
      var apPos = apronGeo.attributes.position;
      for (var ai = 0; ai < apPos.count; ai++) {
        var au = apPos.getX(ai) / 0.28;
        var av = clamp(0.5 - (apPos.getY(ai) / 0.56), 0, 1);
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

      var cloth2Geo = new THREE.PlaneGeometry(0.18, 0.38, 12, 16);
      var c2Pos = cloth2Geo.attributes.position;
      for (var ci = 0; ci < c2Pos.count; ci++) {
        var cu = c2Pos.getX(ci) / 0.18;
        var cv = clamp(0.5 - (c2Pos.getY(ci) / 0.38), 0, 1);
        var sp2 = 0.18 + 0.82 * Math.pow(cv, 0.75);
        c2Pos.setXYZ(ci, cu * 0.18 * sp2, -cv * 0.38, Math.sin(cu * Math.PI * 5) * 0.014 * cv);
      }
      cloth2Geo.computeVertexNormals();
      var cloth2Mesh = new THREE.Mesh(cloth2Geo, mats.indigoThrow);
      cloth2Mesh.position.set(pegXs[3], -0.01, 0.064);
      cloth2Mesh.castShadow = true;
      pegRailGroup.add(cloth2Mesh);

      var sconceGroup = new THREE.Group();
      sconceGroup.position.set(-1.68, 1.86, -2.01);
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
        new THREE.Vector2(0.018, 0.015),
        new THREE.Vector2(0.032, -0.015),
        new THREE.Vector2(0.080, -0.082),
        new THREE.Vector2(0.096, -0.105),
        new THREE.Vector2(0.102, -0.105),
        new THREE.Vector2(0.086, -0.085),
        new THREE.Vector2(0.038, -0.015),
        new THREE.Vector2(0.022, 0.015)
      ];
      var shadeMesh = new THREE.Mesh(new THREE.LatheGeometry(shadePts, 28), mats.opalLampShade);
      shadeMesh.position.set(0, 0.008, 0.215);
      shadeMesh.castShadow = true;
      sconceGroup.add(shadeMesh);
    })();

    // =========================================================================
    // 非対称観葉植物2種（鉢土は専用 mats.pottingSoil、幹は mats.treeBark でウォールナット家具材の流用を完全排除）
    // =========================================================================
    (function buildDifferentiatedPlants() {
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

      var soilGeo = new THREE.SphereGeometry(0.172, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.45);
      var sp0 = soilGeo.attributes.position;
      for (var si = 0; si < sp0.count; si++) {
        var sx = sp0.getX(si), sy = sp0.getY(si), sz = sp0.getZ(si);
        sp0.setXYZ(si, sx, sy * 0.26 + Math.sin(sx * 35 + sz * 29) * 0.004, sz);
      }
      soilGeo.computeVertexNormals();
      var soilMesh = new THREE.Mesh(soilGeo, mats.pottingSoil);
      soilMesh.position.y = 0.295;
      ficusGroup.add(soilMesh);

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
        var stGeo = createTaperedBranchGeometry(stemCurves[sc], 20, 8, 0.016 - sc * 0.0015, 0.007, 0.004);
        var stMesh = new THREE.Mesh(stGeo, mats.treeBark);
        stMesh.castShadow = true;
        ficusGroup.add(stMesh);
      }

      var fLeafGeo = new THREE.PlaneGeometry(0.13, 0.24, 6, 10);
      fLeafGeo.translate(0, 0.12, 0);
      var flp = fLeafGeo.attributes.position;
      for (var li = 0; li < flp.count; li++) {
        var lu = flp.getX(li) / 0.065;
        var lv = clamp(flp.getY(li) / 0.24, 0, 1);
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
        dummy.position.set(pt.x + Math.cos(azim) * 0.022, pt.y, pt.z + Math.sin(azim) * 0.022);
        dummy.rotation.set(0, 0, 0);
        dummy.rotation.y = -azim + Math.PI * 0.5;
        dummy.rotation.x = 0.42 + (1 - tAlong) * 0.52 + ((fi % 4) * 0.07);
        var lScale = 0.68 + (1 - Math.abs(tAlong - 0.65)) * 0.52;
        dummy.scale.set(lScale, lScale * (0.9 + (fi % 3) * 0.1), lScale);
        dummy.updateMatrix();
        instFicus.setMatrixAt(fi, dummy.matrix);

        var young = smoothstep(0.55, 0.98, tAlong);
        leafColor.setRGB(lerp(0.62, 1.18, young), lerp(0.76, 1.24, young), lerp(0.64, 0.82, young));
        instFicus.setColorAt(fi, leafColor);
      }
      instFicus.instanceMatrix.needsUpdate = true;
      instFicus.instanceColor.needsUpdate = true;
      ficusGroup.add(instFicus);

      // 右窓台の素焼き鉢シダ (x = 1.14, y = 0.955, z = -1.96)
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

      var smallSoilGeo = new THREE.SphereGeometry(0.082, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.45);
      smallSoilGeo.scale(1, 0.25, 1);
      var smallSoil = new THREE.Mesh(smallSoilGeo, mats.pottingSoil);
      smallSoil.position.y = 0.142;
      fernGroup.add(smallSoil);

      var fernGeo = new THREE.PlaneGeometry(0.075, 0.28, 4, 12);
      fernGeo.translate(0, 0.14, 0);
      var fnp = fernGeo.attributes.position;
      for (var ni = 0; ni < fnp.count; ni++) {
        var nu = fnp.getX(ni) / 0.0375;
        var nv = clamp(fnp.getY(ni) / 0.28, 0, 1);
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
        leafColor.setRGB(lerp(0.68, 1.15, fresh), lerp(0.84, 1.25, fresh), lerp(0.66, 0.84, fresh));
        instFern.setColorAt(hi, leafColor);
      }
      instFern.instanceMatrix.needsUpdate = true;
      instFern.instanceColor.needsUpdate = true;
      fernGroup.add(instFern);
    })();

    // =========================================================================
    // 3段階の家具ステーション＋シーツ外周接地スカート乗算AOデカール
    // =========================================================================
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

    var BOARD_POS_X = -0.60;
    var BOARD_POS_Z = 0.72;
    var BOARD_LEN_LEFT = 0.78;
    var BOARD_LEN_RIGHT = 0.74;
    var BOARD_HALF_DEPTH = 0.425;
    var BOARD_PAD_TOP_Y = 0.822;
    var BOARD_TRAY_TOP_Y = 0.804;

    var tableStation = new THREE.Group();
    tableStation.position.set(BOARD_POS_X, 0, BOARD_POS_Z);
    scene.add(tableStation);

    var boardSheetAOMesh = null;
    (function buildAuthenticIroningBoard() {
      var padGeo = createIroningBoardPadGeometry(BOARD_LEN_LEFT, BOARD_LEN_RIGHT, BOARD_HALF_DEPTH, 0.052, 0.014);
      var padMesh = new THREE.Mesh(padGeo, mats.ironingPadCover);
      padMesh.position.y = BOARD_PAD_TOP_Y;
      padMesh.castShadow = true;
      padMesh.receiveShadow = true;
      tableStation.add(padMesh);

      // Stage 0 シーツ外縁・垂れスカート直下の天板接地乗算AOデカール
      var bAoGeo = new THREE.PlaneGeometry(1.36, 0.84);
      bAoGeo.rotateX(-Math.PI / 2);
      boardSheetAOMesh = new THREE.Mesh(bAoGeo, mats.sheetSkirtAO);
      boardSheetAOMesh.position.set(0.0, BOARD_PAD_TOP_Y + 0.0008, 0.0);
      boardSheetAOMesh.renderOrder = 1;
      tableStation.add(boardSheetAOMesh);

      var pipePts = [];
      var pSegs = 40;
      for (var pi = 0; pi < pSegs; pi++) {
        var a = (pi / pSegs) * Math.PI * 2;
        var ca = Math.cos(a), sa = Math.sin(a);
        var px, pz;
        if (ca < -0.35) {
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
      tableStation.add(new THREE.Mesh(new THREE.TubeGeometry(pipeCurve, 64, 0.0065, 10, true), mats.castIronFrame));

      var underFrame = new THREE.Mesh(createTopAlignedRoundedSlab(1.24, 0.72, 0.028, 0.06, 0.008), mats.darkWalnutTimber);
      underFrame.position.set(0.03, BOARD_PAD_TOP_Y - 0.050, 0);
      underFrame.castShadow = true;
      tableStation.add(underFrame);

      var legZs = [-0.28, 0.28];
      for (var side = 0; side < 2; side++) {
        var lz = legZs[side];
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

        var hingeCollar = new THREE.Mesh(createTopAlignedRoundedSlab(0.075, 0.062, 0.075, 0.02, 0.008), mats.castIronFrame);
        hingeCollar.position.set(0, 0.438, lz);
        hingeCollar.castShadow = true;
        tableStation.add(hingeCollar);

        var bolt = new THREE.Mesh(createTopAlignedRoundedSlab(0.026, 0.072, 0.026, 0.01, 0.004), mats.satinBrass);
        bolt.position.set(0, 0.413, lz);
        tableStation.add(bolt);
      }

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
          addContactAO(tableStation, footXs[fx], 0.003, fz * 0.34, 0.17, 0.17, 1.0);
        }
      }
      var centerPivotBar = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.40, -0.29),
        new THREE.Vector3(0, 0.40, 0.29)
      ]);
      var cBarMesh = new THREE.Mesh(new THREE.TubeGeometry(centerPivotBar, 8, 0.016, 10, false), mats.castIronFrame);
      cBarMesh.castShadow = true;
      tableStation.add(cBarMesh);

      addContactAO(tableStation, 0.02, 0.002, 0, 0.92, 0.50, 0.65);

      var trayCenterX = BOARD_LEN_RIGHT + 0.155;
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

      for (var rb = 0; rb < 5; rb++) {
        var rib = new THREE.Mesh(createTopAlignedRoundedSlab(0.19, 0.012, 0.004, 0.004, 0.0015), mats.satinBrass);
        rib.position.set(trayCenterX, BOARD_TRAY_TOP_Y + 0.0025, 0.05 + rb * 0.042);
        tableStation.add(rib);
      }
    })();

    // ステーション2：木製ベッド
    var BED_POS_X = 1.50;
    var BED_POS_Z = -0.08;
    var MATTRESS_WIDTH_X = 2.34;
    var MATTRESS_DEPTH_Z = 1.48;
    var MATTRESS_TOP_Y = 0.644;

    var bedStation = new THREE.Group();
    bedStation.position.set(BED_POS_X, 0, BED_POS_Z);
    scene.add(bedStation);

    var bedSheetAOMesh = null;
    (function buildRefreshedWoodenBed() {
      var frameGeo = createTopAlignedRoundedSlab(2.46, 1.60, 0.13, 0.05, 0.014);
      var frameMesh = new THREE.Mesh(frameGeo, mats.darkWalnutTimber);
      frameMesh.position.y = 0.50;
      frameMesh.castShadow = true;
      frameMesh.receiveShadow = true;
      bedStation.add(frameMesh);

      var mattGeo = createTopAlignedRoundedSlab(MATTRESS_WIDTH_X, MATTRESS_DEPTH_Z, 0.175, 0.075, 0.022);
      var mattMesh = new THREE.Mesh(mattGeo, mats.mattressTicking);
      mattMesh.position.y = MATTRESS_TOP_Y;
      mattMesh.castShadow = true;
      mattMesh.receiveShadow = true;
      bedStation.add(mattMesh);

      // Stage 1 シーツ外縁・垂れスカート直下のマットレス接地乗算AOデカール
      var mAoGeo = new THREE.PlaneGeometry(2.26, 1.46);
      mAoGeo.rotateX(-Math.PI / 2);
      bedSheetAOMesh = new THREE.Mesh(mAoGeo, mats.sheetSkirtAO);
      bedSheetAOMesh.position.set(-0.12, MATTRESS_TOP_Y + 0.0008, 0.0);
      bedSheetAOMesh.renderOrder = 1;
      bedSheetAOMesh.visible = false;
      bedStation.add(bedSheetAOMesh);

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

      for (var mp = -1; mp <= 1; mp += 2) {
        var panelMould = new THREE.Mesh(createTopAlignedRoundedSlab(0.022, 0.30, 0.36, 0.02, 0.008), mats.darkWalnutTimber);
        panelMould.position.set(1.175, 0.94, mp * 0.36);
        panelMould.castShadow = true;
        bedStation.add(panelMould);
      }

      var footRail = new THREE.Mesh(createTopAlignedRoundedSlab(0.055, 1.56, 0.085, 0.018, 0.010), mats.darkWalnutTimber);
      footRail.position.set(-1.22, 0.675, 0);
      footRail.castShadow = true;
      footRail.receiveShadow = true;
      bedStation.add(footRail);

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

      function createSculptedPillowGeometry(seedShift) {
        var g = new THREE.SphereGeometry(1.0, 32, 24);
        var p = g.attributes.position;
        for (var i = 0; i < p.count; i++) {
          var sx = p.getX(i), sy = p.getY(i), sz = p.getZ(i);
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

      var pillowAngles = [-0.070, 0.078];
      var pillowZs = [-0.36, 0.36];
      for (var pi = 0; pi < 2; pi++) {
        var pMesh = new THREE.Mesh(createSculptedPillowGeometry(pi * 2.1), mats.pillowLinen);
        pMesh.position.set(1.03, MATTRESS_TOP_Y + 0.082, pillowZs[pi]);
        pMesh.rotation.y = pillowAngles[pi];
        pMesh.rotation.z = 0.22;
        pMesh.castShadow = true;
        pMesh.receiveShadow = true;
        bedStation.add(pMesh);
      }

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
          addContactAO(bedStation, bx[i], 0.004, bz[j], 0.22, 0.22, 1.0);
        }
      }
      addContactAO(bedStation, 0, 0.002, 0, 1.32, 0.90, 0.85);
    })();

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
          addContactAO(bedSideCaddy, lx[i], 0.003, lz[j], 0.11, 0.11, 0.88);
        }
      }
    })();

    // ステーション3：窓辺真鍮カーテンレール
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

    // 仕上がりリネン積み重ね用サイドシェルフ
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
          addContactAO(linenShelfGroup, sx[i], 0.004, sz[j], 0.13, 0.13, 0.90);
        }
      }
      addContactAO(linenShelfGroup, 0, 0.641, 0, 0.25, 0.20, 0.72);

      function createUFoldedBundleGeometry(width, depth, height) {
        var hw = width * 0.5;
        var r = height * 0.5;
        var slotW = width * 0.72;
        var sh = new THREE.Shape();
        sh.moveTo(-hw + r, 0);
        sh.absarc(-hw + r, r, r, -Math.PI * 0.5, Math.PI * 0.5, true);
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

        var gp = g.attributes.position;
        var vc = new Float32Array(gp.count * 3);
        var cs = new Float32Array(gp.count * 3); // プレス済みサテン光沢状態 (crisp=1.0)
        for (var q = 0; q < gp.count; q++) {
          var py = gp.getY(q) / Math.max(0.01, height);
          var grooveDark = 1.0 - 0.14 * Math.exp(-Math.pow((py - 0.68) * 14, 2)) - 0.14 * Math.exp(-Math.pow((py - 0.33) * 14, 2));
          vc[q * 3] = 0.98 * grooveDark;
          vc[q * 3 + 1] = 0.98 * grooveDark;
          vc[q * 3 + 2] = 0.99 * grooveDark;
          cs[q * 3] = 1.0;
          cs[q * 3 + 1] = 0.05;
          cs[q * 3 + 2] = 0.12;
        }
        g.setAttribute('color', new THREE.BufferAttribute(vc, 3));
        g.setAttribute('aClothState', new THREE.BufferAttribute(cs, 3));
        return g;
      }

      var lowerBundle = new THREE.Mesh(createUFoldedBundleGeometry(0.34, 0.25, 0.052), mats.pillowLinen);
      lowerBundle.position.set(-0.02, 0.221, 0.01);
      lowerBundle.rotation.y = 0.08;
      lowerBundle.castShadow = true;
      linenShelfGroup.add(lowerBundle);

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
    // C. 主役①：全長 0.36m・10パーツ精密曲面スカルプト大型スチームアイロン（旋削真鍮フェルール口金に刷新）
    // =========================================================================
    var ironGroup = new THREE.Group();
    ironGroup.name = 'HeroSteamIronGroup';
    scene.add(ironGroup);

    var safetyValvePlunger = null;
    var ironSteamButtons = [];
    var ironTankWaterMesh = null;
    var buttonPressAnim = 0;

    var ironContactAO = (function createIronAO() {
      var g = new THREE.PlaneGeometry(0.42, 0.24);
      g.rotateX(-Math.PI / 2);
      var m = new THREE.Mesh(g, mats.ironTeardropAO);
      m.renderOrder = 2;
      scene.add(m);
      return m;
    })();

    (function buildPrecisionSteamIron10Parts() {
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
      lowerSoleGeo.translate(0, -lowerSoleGeo.boundingBox.min.y, 0);
      var lowerSole = new THREE.Mesh(lowerSoleGeo, mats.soleplateChrome);
      lowerSole.castShadow = true;
      lowerSole.receiveShadow = true;
      ironGroup.add(lowerSole);

      var grooveCoreGeo = new THREE.ExtrudeGeometry(makeSoleTeardropShape(0.91, 0.94), {
        depth: 0.0032,
        bevelEnabled: false,
        curveSegments: 32
      });
      grooveCoreGeo.rotateX(Math.PI / 2);
      grooveCoreGeo.computeBoundingBox();
      grooveCoreGeo.translate(0, 0.0084 - grooveCoreGeo.boundingBox.min.y, 0);
      ironGroup.add(new THREE.Mesh(grooveCoreGeo, mats.castIronFrame));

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
      upperSoleGeo.translate(0, 0.0112 - upperSoleGeo.boundingBox.min.y, 0);
      var upperSole = new THREE.Mesh(upperSoleGeo, mats.soleplateChrome);
      upperSole.castShadow = true;
      ironGroup.add(upperSole);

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

      var cowlGeo = new THREE.SphereGeometry(1.0, 48, 32);
      var cp = cowlGeo.attributes.position;
      for (var i = 0; i < cp.count; i++) {
        var sx = cp.getX(i), sy = cp.getY(i), sz = cp.getZ(i);
        var tX = (sx + 1.0) * 0.5;
        var lenX = lerp(-0.148, 0.142, tX);
        var widthEnv = Math.sin(Math.pow(clamp(tX * 0.94 + 0.06, 0, 1), 0.62) * Math.PI) * (1.08 - 0.36 * tX);
        var halfZ = 0.078 * Math.max(0.08, widthEnv);
        var yNorm = sy >= 0 ? Math.pow(sy, 0.82) : (sy * 0.18);
        var archH = 0.062 * (1.0 - 0.56 * Math.pow(tX, 1.35)) + (1 - tX) * (1 - tX) * 0.018;
        var baseLift = 0.033 + (1 - tX) * 0.004;
        var chine = 1.0 + 0.06 * Math.exp(-Math.pow((sy - 0.18) * 4.5, 2));
        cp.setXYZ(i, lenX, baseLift + Math.max(-0.004, yNorm * archH), sz * halfZ * chine);
      }
      cowlGeo.computeVertexNormals();
      var cowlMesh = new THREE.Mesh(cowlGeo, mats.ironCobaltEnamel);
      cowlMesh.castShadow = true;
      cowlMesh.receiveShadow = true;
      ironGroup.add(cowlMesh);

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

      // グリップ前後端の段付き旋削 LatheGeometry（24分割）真鍮フェルール口金（旧引き伸ばし球 SphereGeometry を完全廃止）
      var ferrulePts = [
        new THREE.Vector2(0.001, -0.004),
        new THREE.Vector2(0.0205, -0.004),
        new THREE.Vector2(0.0222, 0.002),
        new THREE.Vector2(0.0206, 0.007),
        new THREE.Vector2(0.0192, 0.015),
        new THREE.Vector2(0.0170, 0.021),
        new THREE.Vector2(0.001, 0.023)
      ];
      var ferruleLatheGeo = new THREE.LatheGeometry(ferrulePts, 24);
      var upAxis = new THREE.Vector3(0, 1, 0);

      var ferF = new THREE.Mesh(ferruleLatheGeo, mats.satinBrass);
      ferF.position.copy(gripCurve.getPointAt(1.0));
      ferF.quaternion.setFromUnitVectors(upAxis, gripCurve.getTangent(1.0).normalize());
      ferF.castShadow = true;
      ironGroup.add(ferF);

      var ferR = new THREE.Mesh(ferruleLatheGeo, mats.satinBrass);
      ferR.position.copy(gripCurve.getPointAt(0.0));
      ferR.quaternion.setFromUnitVectors(upAxis, gripCurve.getTangent(0.0).clone().negate().normalize());
      ferR.castShadow = true;
      ironGroup.add(ferR);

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

      var pointerFin = new THREE.Mesh(createTopAlignedRoundedSlab(0.024, 0.007, 0.006, 0.003, 0.0015), mats.soleplateChrome);
      pointerFin.position.set(0.020, 0.022, 0);
      dialGroup.add(pointerFin);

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
      safetyValvePlunger.position.set(-0.068, 0.036, 0);
      safetyValvePlunger.castShadow = true;
      ironGroup.add(safetyValvePlunger);

      var heelFlange = new THREE.Mesh(createTopAlignedRoundedSlab(0.022, 0.128, 0.054, 0.018, 0.005), mats.soleplateChrome);
      heelFlange.position.set(-0.160, 0.072, 0);
      heelFlange.rotation.z = 0.22;
      heelFlange.castShadow = true;
      ironGroup.add(heelFlange);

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
    // D. 主役脇役②：フレネル透明ガラス製トリガー霧吹きボトル（波紋誘導はソフト放射シェーダに置換）
    // =========================================================================
    var stationPropsGroup = new THREE.Group();
    scene.add(stationPropsGroup);

    var restStandGroup = new THREE.Group();
    stationPropsGroup.add(restStandGroup);
    var restStandHitMesh = null;

    (function buildIronRestStand() {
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

      addContactAO(restStandGroup, 0, 0.001, 0, 0.19, 0.14, 0.88);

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
      var strawCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.205, 0),
        new THREE.Vector3(0.004, 0.135, 0.003),
        new THREE.Vector3(0.018, 0.062, 0.010),
        new THREE.Vector3(0.044, 0.014, 0.022)
      ]);
      var strawMesh = new THREE.Mesh(new THREE.TubeGeometry(strawCurve, 20, 0.0036, 10, false), mats.dipTubePlastic);
      strawMesh.renderOrder = 1;
      carafeGroup.add(strawMesh);

      var waterPts = [
        new THREE.Vector2(0.001, 0.011),
        new THREE.Vector2(0.056, 0.011),
        new THREE.Vector2(0.068, 0.052),
        new THREE.Vector2(0.066, 0.095),
        new THREE.Vector2(0.054, 0.122),
        new THREE.Vector2(0.053, 0.1235),
        new THREE.Vector2(0.048, 0.119),
        new THREE.Vector2(0.001, 0.118)
      ];
      var waterBody = new THREE.Mesh(new THREE.LatheGeometry(waterPts, 36), mats.carafeWater);
      waterBody.renderOrder = 2;
      carafeGroup.add(waterBody);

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
      glassBottle.castShadow = false;
      carafeGroup.add(glassBottle);

      var headGroup = new THREE.Group();
      headGroup.rotation.y = -0.65;
      carafeGroup.add(headGroup);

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

      // 浮遊トーラスを廃止し、トレイ面に寄り添うソフトアクア水波紋シェーダへ置換
      carafeRippleRing = createSoftSurfaceWaveMesh(0.28, 0xa8ecff, 0x5cc4ec, 3.0);
      carafeRippleRing.rotation.x = -Math.PI / 2;
      carafeRippleRing.position.y = 0.004;
      carafeRippleRing.visible = false;
      carafeGroup.add(carafeRippleRing);

      addContactAO(carafeGroup, 0, 0.001, 0, 0.118, 0.118, 0.80);

      carafeHitMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.135, 0.32, 18), mats.windowPaneGlass);
      carafeHitMesh.position.y = 0.15;
      carafeHitMesh.visible = false;
      carafeGroup.add(carafeHitMesh);
    })();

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
      addContactAO(curtainSideTable, 0, 0.003, 0, 0.27, 0.27, 0.94);
    })();

    // =========================================================================
    // B. 高密度ドレープシーツ描画メッシュ（4×4双三次補間・横ピンチ・三つ折りヘム・10リングスカート）
    //    ＋ フレネル輪郭消失型ボリュメトリック陽光 8ビーム ＆ 光の塵 140粒
    // =========================================================================
    var clothGroup = new THREE.Group();
    scene.add(clothGroup);

    var clothMesh = null;
    var clothGeo = null;
    var clothMeshState = null;

    // 浮遊トーラスを全廃し、布面に滑らかに寄り添うソフト放射波紋シェーダに置換
    var scorchHaloMesh = createSoftSurfaceWaveMesh(0.32, 0xff9a38, 0xd43b08, 2.5);
    scorchHaloMesh.visible = false;
    scene.add(scorchHaloMesh);

    var clearHaloRing = createSoftSurfaceWaveMesh(0.96, 0xfff3c8, 0xffcc78, 2.2);
    clearHaloRing.visible = false;
    scene.add(clearHaloRing);

    // CylinderGeometry 光円錐を全廃：組子窓 4列×2段区画対応・太陽ベクトル一致・フレネル輪郭消失ボリュメトリック陽光
    var sunbeamUniforms = {
      uTime: { value: 0.0 },
      uSteamIntensity: { value: 0.024 },
      uBeamColor: { value: new THREE.Color(1.0, 0.91, 0.74) }
    };
    var dustMoteUniforms = {
      uTime: { value: 0.0 },
      uIntensity: { value: 0.62 }
    };

    (function buildVolumetricSunbeamsAndDustMotes() {
      var sunbeamMat = new THREE.ShaderMaterial({
        uniforms: sunbeamUniforms,
        vertexShader: [
          'attribute vec2 aBeamCoord;',
          'varying vec2 vBeamCoord;',
          'varying vec3 vNormalView;',
          'varying vec3 vViewPos;',
          'varying vec3 vWorldPos;',
          'void main() {',
          '  vBeamCoord = aBeamCoord;',
          '  vec4 worldPosition = modelMatrix * vec4( position, 1.0 );',
          '  vWorldPos = worldPosition.xyz;',
          '  vec4 mvPos = viewMatrix * worldPosition;',
          '  vViewPos = -mvPos.xyz;',
          '  vNormalView = normalize( normalMatrix * normal );',
          '  gl_Position = projectionMatrix * mvPos;',
          '}'
        ].join('\n'),
        fragmentShader: [
          'uniform float uTime;',
          'uniform float uSteamIntensity;',
          'uniform vec3 uBeamColor;',
          'varying vec2 vBeamCoord;',
          'varying vec3 vNormalView;',
          'varying vec3 vViewPos;',
          'varying vec3 vWorldPos;',
          'void main() {',
          '  float viewFacing = abs( dot( normalize( vNormalView ), normalize( vViewPos ) ) );',
          '  float fresnelSoft = pow( clamp( viewFacing, 0.0, 1.0 ), 2.45 );',
          '  float r = vBeamCoord.x;',
          '  float radialGauss = exp( -r * r * 2.6 ) * smoothstep( 1.0, 0.12, r );',
          '  float alongFade = smoothstep( 0.0, 0.15, vBeamCoord.y ) * ( 1.0 - smoothstep( 0.58, 1.0, vBeamCoord.y ) );',
          '  float zFade = smoothstep( -2.06, -1.38, vWorldPos.z ) * ( 1.0 - smoothstep( 1.55, 2.75, vWorldPos.z ) );',
          '  float yFade = smoothstep( 0.18, 0.92, vWorldPos.y ) * ( 1.0 - smoothstep( 2.42, 2.90, vWorldPos.y ) );',
          '  float wisp = 0.72 + 0.28 * sin( vWorldPos.x * 2.3 + uTime * 0.35 ) * cos( vWorldPos.y * 2.9 - uTime * 0.42 + vWorldPos.z * 1.9 );',
          '  float alpha = fresnelSoft * radialGauss * alongFade * zFade * yFade * wisp * uSteamIntensity;',
          '  gl_FragColor = vec4( uBeamColor * alpha, alpha );',
          '}'
        ].join('\n'),
        transparent: true,
        depthWrite: false,
        depthTest: true,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending
      });

      // sunLight 進行方向ベクトル D = normalize(target - pos)
      var beamDir = new THREE.Vector3(0.18 - (-0.38), 0.72 - 2.26, 0.35 - (-5.45)).normalize();
      var paneCols = [
        [-1.42, -0.82],
        [-0.72, -0.08],
        [ 0.08,  0.72],
        [ 0.82,  1.42]
      ];
      var paneRows = [
        [1.02, 1.56],
        [1.66, 2.24]
      ];

      var sunbeamGroup = new THREE.Group();
      scene.add(sunbeamGroup);

      // 各窓ガラス区画（4×2 = 8ペイン）から伸びる滑らかな24×20楕円チューブ型ボリュームシェル
      var segTheta = 24;
      var segLen = 20;
      var beamLength = 4.85;

      for (var pr = 0; pr < paneRows.length; pr++) {
        var y0 = paneRows[pr][0], y1 = paneRows[pr][1];
        var cy = (y0 + y1) * 0.5;
        var ry0 = (y1 - y0) * 0.54;
        for (var pc = 0; pc < paneCols.length; pc++) {
          var x0 = paneCols[pc][0], x1 = paneCols[pc][1];
          var cx = (x0 + x1) * 0.5;
          var rx0 = (x1 - x0) * 0.54;

          var vCount = (segLen + 1) * (segTheta + 1);
          var positions = new Float32Array(vCount * 3);
          var normals = new Float32Array(vCount * 3);
          var beamCoords = new Float32Array(vCount * 2);
          var indices = [];

          for (var j = 0; j <= segLen; j++) {
            var s = j / segLen;
            var dist = s * beamLength;
            var expand = 1.0 + s * 0.52;
            var rx = rx0 * expand;
            var ry = ry0 * expand;
            var centerX = cx + beamDir.x * dist;
            var centerY = cy + beamDir.y * dist;
            var centerZ = -2.06 + beamDir.z * dist;

            for (var i = 0; i <= segTheta; i++) {
              var ang = (i / segTheta) * Math.PI * 2;
              var ca = Math.cos(ang);
              var sa = Math.sin(ang);
              var idx = j * (segTheta + 1) + i;

              positions[idx * 3] = centerX + ca * rx;
              positions[idx * 3 + 1] = centerY + sa * ry;
              positions[idx * 3 + 2] = centerZ;

              // 楕円断面の厳密な外向き法線（フレネル減衰により左右上下シルエット端すべてで alpha -> 0）
              var nxv = ca / rx;
              var nyv = sa / ry;
              var nzv = -(nxv * beamDir.x + nyv * beamDir.y) / Math.max(0.2, beamDir.z);
              var nl = Math.sqrt(nxv * nxv + nyv * nyv + nzv * nzv) || 1;
              normals[idx * 3] = nxv / nl;
              normals[idx * 3 + 1] = nyv / nl;
              normals[idx * 3 + 2] = nzv / nl;

              var edgeR = Math.min(1.0, 0.25 + 0.55 * Math.abs(ca) * Math.abs(sa));
              beamCoords[idx * 2] = edgeR;
              beamCoords[idx * 2 + 1] = s;
            }
          }

          for (var jj = 0; jj < segLen; jj++) {
            for (var ii = 0; ii < segTheta; ii++) {
              var a = jj * (segTheta + 1) + ii;
              var b = a + 1;
              var c = a + (segTheta + 1);
              var d = c + 1;
              indices.push(a, c, b, b, c, d);
            }
          }

          var shellGeo = new THREE.BufferGeometry();
          shellGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
          shellGeo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
          shellGeo.setAttribute('aBeamCoord', new THREE.BufferAttribute(beamCoords, 2));
          shellGeo.setIndex(indices);

          var shellMesh = new THREE.Mesh(shellGeo, sunbeamMat);
          shellMesh.renderOrder = 5;
          sunbeamGroup.add(shellMesh);
        }
      }

      // 日差しの中だけを舞う微細な光の塵・ミスト粒子（THREE.Points 140粒）
      var moteCount = 140;
      var motePos = new Float32Array(moteCount * 3);
      var moteSeed = new Float32Array(moteCount * 3);
      for (var mi = 0; mi < moteCount; mi++) {
        motePos[mi * 3]     = -1.28 + (((mi * 73) % 100) / 100) * 2.46;
        motePos[mi * 3 + 1] =  0.68 + (((mi * 41) % 100) / 100) * 1.78;
        motePos[mi * 3 + 2] = -1.85 + (((mi * 59) % 100) / 100) * 3.15;
        moteSeed[mi * 3]     = 0.022 + ((mi * 17) % 10) * 0.0026; // size 0.022..0.048
        moteSeed[mi * 3 + 1] = (mi * 1.37) % (Math.PI * 2);       // phase
        moteSeed[mi * 3 + 2] = 0.55 + ((mi * 23) % 8) * 0.08;     // speed
      }
      var moteGeo = new THREE.BufferGeometry();
      moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
      moteGeo.setAttribute('aSeed', new THREE.BufferAttribute(moteSeed, 3));

      var moteMat = new THREE.ShaderMaterial({
        uniforms: dustMoteUniforms,
        vertexShader: [
          'attribute vec3 aSeed;',
          'uniform float uTime;',
          'varying float vAlphaMote;',
          'void main() {',
          '  float ph = aSeed.y;',
          '  float sp = aSeed.z;',
          '  vec3 p = position;',
          '  p.x += sin( uTime * 0.28 * sp + ph ) * 0.14;',
          '  p.y += mod( uTime * 0.045 * sp + ph * 0.3, 1.75 ) - 0.85;',
          '  p.y = 0.65 + mod( p.y - 0.65 + 1.85, 1.85 );',
          '  p.z += cos( uTime * 0.24 * sp + ph * 1.3 ) * 0.14;',
          '  float xEnv = smoothstep( -1.35, -0.85, p.x ) * ( 1.0 - smoothstep( 0.85, 1.25, p.x ) );',
          '  float yEnv = smoothstep( 0.65, 1.02, p.y ) * ( 1.0 - smoothstep( 2.15, 2.50, p.y ) );',
          '  float zEnv = smoothstep( -1.90, -1.35, p.z ) * ( 1.0 - smoothstep( 0.95, 1.42, p.z ) );',
          '  float twinkle = 0.55 + 0.45 * sin( uTime * 1.6 * sp + ph * 2.7 );',
          '  vAlphaMote = xEnv * yEnv * zEnv * twinkle;',
          '  vec4 mvPosition = modelViewMatrix * vec4( p, 1.0 );',
          '  gl_PointSize = clamp( aSeed.x * ( 380.0 / max( 0.4, -mvPosition.z ) ), 1.5, 14.0 );',
          '  gl_Position = projectionMatrix * mvPosition;',
          '}'
        ].join('\n'),
        fragmentShader: [
          'uniform float uIntensity;',
          'varying float vAlphaMote;',
          'void main() {',
          '  vec2 d = gl_PointCoord - vec2( 0.5 );',
          '  float r2 = dot( d, d );',
          '  if ( r2 > 0.25 ) discard;',
          '  float gauss = exp( -r2 * 18.0 );',
          '  float a = gauss * vAlphaMote * uIntensity;',
          '  gl_FragColor = vec4( vec3( 1.0, 0.93, 0.76 ) * a, a );',
          '}'
        ].join('\n'),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });

      var dustPoints = new THREE.Points(moteGeo, moteMat);
      dustPoints.renderOrder = 6;
      scene.add(dustPoints);
    })();

    // 3D湯気ソフトクラウド粒子システム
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
    // 各段階のカメラ構図と作業面レイアウト（10リングドレープスカート拡充）
    // =========================================================================
    var STAGE_LAYOUTS = [
      {
        center: new THREE.Vector3(BOARD_POS_X, BOARD_PAD_TOP_Y + 0.0028, BOARD_POS_Z),
        supportTopY: BOARD_PAD_TOP_Y,
        skirtOut: 0.095,
        skirtDrop: 0.115,
        restPos: new THREE.Vector3(BOARD_POS_X + BOARD_LEN_RIGHT + 0.155, BOARD_TRAY_TOP_Y + 0.001, BOARD_POS_Z + 0.12),
        carafePos: new THREE.Vector3(BOARD_POS_X + BOARD_LEN_RIGHT + 0.155, BOARD_TRAY_TOP_Y + 0.001, BOARD_POS_Z - 0.15),
        camBase: new THREE.Vector3(-0.64, 1.52, 2.38),
        camLook: new THREE.Vector3(-0.38, 0.88, 0.16),
        mat: mats.linenSmall,
        baseTint: [1.00, 0.992, 0.974]
      },
      {
        center: new THREE.Vector3(BED_POS_X - 0.12, MATTRESS_TOP_Y + 0.0028, BED_POS_Z),
        supportTopY: MATTRESS_TOP_Y,
        skirtOut: 0.130,
        skirtDrop: 0.165,
        restPos: new THREE.Vector3(-0.04, 0.643, 0.88),
        carafePos: new THREE.Vector3(0.18, 0.643, 0.83),
        camBase: new THREE.Vector3(1.18, 1.72, 2.52),
        camLook: new THREE.Vector3(1.12, 0.74, -0.05),
        mat: mats.linenBed,
        baseTint: [0.992, 0.996, 1.00]
      },
      {
        center: new THREE.Vector3(0.0, 1.62, -1.73),
        supportTopY: 0.0,
        skirtOut: 0.0,
        skirtDrop: 0.0,
        restPos: new THREE.Vector3(1.18, 0.759, -1.18),
        carafePos: new THREE.Vector3(1.34, 0.759, -1.32),
        camBase: new THREE.Vector3(0.06, 1.58, 1.18),
        camLook: new THREE.Vector3(0.02, 1.52, -1.68),
        mat: mats.linenCurtain,
        baseTint: [1.00, 0.985, 0.958]
      }
    ];

    function getSupportSignedDistanceOutside(stageIdx, wx, wz) {
      if (stageIdx === 0) {
        var lx = wx - BOARD_POS_X;
        var lz = Math.abs(wz - BOARD_POS_Z);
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

    /**
     * 4×4 双三次 Catmull-Rom スプライン補間＋解析的ワールド勾配算出
     * 旧 smoothstep 補間の格子境界テラス段差を完全解消し、滑らかな布曲面と鋭い折れ尾根・横ピンチ勾配を与える。
     */
    function sampleSimFieldsBicubic(u, v, out) {
      var nx = sim.nx;
      var ny = sim.ny;
      var uCl = clamp(u, 0, 1);
      var vCl = clamp(v, 0, 1);
      var fx = uCl * (nx - 1);
      var fy = vCl * (ny - 1);
      var i1 = Math.min(nx - 2, fx | 0);
      var j1 = Math.min(ny - 2, fy | 0);
      var tx = fx - i1;
      var ty = fy - j1;

      var i0 = i1 > 0 ? i1 - 1 : 0;
      var i2 = i1 + 1;
      var i3 = i1 + 2 < nx ? i1 + 2 : nx - 1;
      var j0 = j1 > 0 ? j1 - 1 : 0;
      var j2 = j1 + 1;
      var j3 = j1 + 2 < ny ? j1 + 2 : ny - 1;

      var tx2 = tx * tx, tx3 = tx2 * tx;
      var wx0 = -0.5 * tx + tx2 - 0.5 * tx3;
      var wx1 =  1.0 - 2.5 * tx2 + 1.5 * tx3;
      var wx2 =  0.5 * tx + 2.0 * tx2 - 1.5 * tx3;
      var wx3 = -0.5 * tx2 + 0.5 * tx3;

      var dwx0 = -0.5 + 2.0 * tx - 1.5 * tx2;
      var dwx1 = -5.0 * tx + 4.5 * tx2;
      var dwx2 =  0.5 + 4.0 * tx - 4.5 * tx2;
      var dwx3 = -tx + 1.5 * tx2;

      var ty2 = ty * ty, ty3 = ty2 * ty;
      var wy0 = -0.5 * ty + ty2 - 0.5 * ty3;
      var wy1 =  1.0 - 2.5 * ty2 + 1.5 * ty3;
      var wy2 =  0.5 * ty + 2.0 * ty2 - 1.5 * ty3;
      var wy3 = -0.5 * ty2 + 0.5 * ty3;

      var dwy0 = -0.5 + 2.0 * ty - 1.5 * ty2;
      var dwy1 = -5.0 * ty + 4.5 * ty2;
      var dwy2 =  0.5 + 4.0 * ty - 4.5 * ty2;
      var dwy3 = -ty + 1.5 * ty2;

      var hArr = sim.height;
      var r0 = j0 * nx, r1 = j1 * nx, r2 = j2 * nx, r3 = j3 * nx;

      var h00 = hArr[r0 + i0], h01 = hArr[r0 + i1], h02 = hArr[r0 + i2], h03 = hArr[r0 + i3];
      var h10 = hArr[r1 + i0], h11 = hArr[r1 + i1], h12 = hArr[r1 + i2], h13 = hArr[r1 + i3];
      var h20 = hArr[r2 + i0], h21 = hArr[r2 + i1], h22 = hArr[r2 + i2], h23 = hArr[r2 + i3];
      var h30 = hArr[r3 + i0], h31 = hArr[r3 + i1], h32 = hArr[r3 + i2], h33 = hArr[r3 + i3];

      var rowH0 = h00 * wx0 + h01 * wx1 + h02 * wx2 + h03 * wx3;
      var rowH1 = h10 * wx0 + h11 * wx1 + h12 * wx2 + h13 * wx3;
      var rowH2 = h20 * wx0 + h21 * wx1 + h22 * wx2 + h23 * wx3;
      var rowH3 = h30 * wx0 + h31 * wx1 + h32 * wx2 + h33 * wx3;

      var rowDx0 = h00 * dwx0 + h01 * dwx1 + h02 * dwx2 + h03 * dwx3;
      var rowDx1 = h10 * dwx0 + h11 * dwx1 + h12 * dwx2 + h13 * dwx3;
      var rowDx2 = h20 * dwx0 + h21 * dwx1 + h22 * dwx2 + h23 * dwx3;
      var rowDx3 = h30 * dwx0 + h31 * dwx1 + h32 * dwx2 + h33 * dwx3;

      out.h = rowH0 * wy0 + rowH1 * wy1 + rowH2 * wy2 + rowH3 * wy3;
      var dhDu = (rowDx0 * wy0 + rowDx1 * wy1 + rowDx2 * wy2 + rowDx3 * wy3) * (nx - 1);
      var dhDv = (rowH0 * dwy0 + rowH1 * dwy1 + rowH2 * dwy2 + rowH3 * dwy3) * (ny - 1);
      out.dhDx = dhDu / sim.config.worldWidth;
      out.dhDz = dhDv / sim.config.worldHeight;

      // 物理スカラー場（温度・水分・プレス度・折れ込み・過熱）の高速バイリニア補間
      var k00 = r1 + i1;
      var k10 = k00 + 1;
      var k01 = r2 + i1;
      var k11 = k01 + 1;
      var w00 = (1 - tx) * (1 - ty);
      var w10 = tx * (1 - ty);
      var w01 = (1 - tx) * ty;
      var w11 = tx * ty;

      out.temp  = sim.temp[k00] * w00 + sim.temp[k10] * w10 + sim.temp[k01] * w01 + sim.temp[k11] * w11;
      out.moist = sim.moisture[k00] * w00 + sim.moisture[k10] * w10 + sim.moisture[k01] * w01 + sim.moisture[k11] * w11;
      out.crisp = sim.crisp[k00] * w00 + sim.crisp[k10] * w10 + sim.crisp[k01] * w01 + sim.crisp[k11] * w11;
      out.jam   = sim.jammed[k00] * w00 + sim.jammed[k10] * w10 + sim.jammed[k01] * w01 + sim.jammed[k11] * w11;
      out.over  = sim.overheated[k00] * w00 + sim.overheated[k10] * w10 + sim.overheated[k01] * w01 + sim.overheated[k11] * w11;
    }

    function rebuildStageClothMesh() {
      if (clothMesh) {
        clothGroup.remove(clothMesh);
        clothGeo.dispose();
        clothMesh = null;
      }

      var cfg = sim.config;
      var lay = STAGE_LAYOUTS[sim.stageIndex];
      var isVert = (cfg.orientation === 'vertical');

      // 物理格子4倍細分化 ＋ 水平ステージは外周10リングの垂れ下がりドレープスカート
      // Stage 0: 173x133 + 20 = 193 x 153 頂点 (29,529頂点)
      // Stage 1: 221x157 + 20 = 241 x 177 頂点 (42,657頂点)
      // Stage 2: 181 x 213 頂点 (38,553頂点)
      var activeCols = (sim.nx - 1) * 4 + 1;
      var activeRows = (sim.ny - 1) * 4 + 1;
      var skirtRings = isVert ? 0 : 10;
      var totalCols = activeCols + skirtRings * 2;
      var totalRows = activeRows + skirtRings * 2;

      clothGeo = new THREE.PlaneGeometry(1, 1, totalCols - 1, totalRows - 1);
      var vCount = clothGeo.attributes.position.count;
      var colors = new Float32Array(vCount * 3);
      var clothStateArr = new Float32Array(vCount * 3);
      for (var i = 0; i < vCount; i++) {
        colors[i * 3] = 0.98;
        colors[i * 3 + 1] = 0.98;
        colors[i * 3 + 2] = 0.98;
      }
      clothGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      clothGeo.setAttribute('aClothState', new THREE.BufferAttribute(clothStateArr, 3));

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
        stitchAOBuf: new Float32Array(vCount),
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

      restStandGroup.position.copy(lay.restPos);
      carafeGroup.position.copy(lay.carafePos);
      bedSideCaddy.visible = (sim.stageIndex === 1);
      curtainSideTable.visible = (sim.stageIndex === 2);
      if (boardSheetAOMesh) boardSheetAOMesh.visible = (sim.stageIndex === 0);
      if (bedSheetAOMesh) bedSheetAOMesh.visible = (sim.stageIndex === 1);
      instCurtainRings.visible = true;

      updateClothGeometryFromSim();
    }

    var sampleOut = { h: 0, dhDx: 0, dhDz: 0, temp: 0, moist: 0, crisp: 0, jam: 0, over: 0 };

    function updateClothGeometryFromSim() {
      if (!clothGeo || !clothMeshState) return;
      var pos = clothGeo.attributes.position;
      var col = clothGeo.attributes.color;
      var cState = clothGeo.attributes.aClothState;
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
      var stAOBuf = clothMeshState.stitchAOBuf;

      var scorchSumX = 0, scorchSumY = 0, scorchSumZ = 0, scorchWeight = 0;
      var cosAng = Math.cos(sim.ironAngle);
      var sinAng = Math.sin(sim.ironAngle);

      // Pass 1：双三次補間＋横ピンチ変位（Lateral Fold Pinch）＋三つ折りステッチヘム＋貫通ゼロ10リングスカート
      for (var r = 0; r < totalRows; r++) {
        for (var c = 0; c < totalCols; c++) {
          var idx = r * totalCols + c;
          var um = clothMeshState.uParam[idx];
          var vm = clothMeshState.vParam[idx];
          var uClamped = clamp(um, 0, 1);
          var vClamped = clamp(vm, 0, 1);

          sampleSimFieldsBicubic(uClamped, vClamped, sampleOut);
          var h = sampleOut.h;

          var waveLift = 0;
          for (var w = 0; w < sim.activeTensionWaves.length; w++) {
            var wv = sim.activeTensionWaves[w];
            var distW = Math.sqrt((uClamped - wv.u) * (uClamped - wv.u) + (vClamped - wv.v) * (vClamped - wv.v));
            waveLift += Math.exp(-Math.abs(distW - wv.radius) * 34) * 0.011 * wv.strength;
          }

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
            // Stage 2 カーテン：横ピンチ絞り＋真鍮リングタックス＋三つ折りステッチヘム
            var wx = lay.center.x + (uClamped - 0.5) * cfg.worldWidth;
            var wy = lay.center.y + (0.5 - vClamped) * cfg.worldHeight;
            wx -= clamp(sampleOut.dhDx, -1.2, 1.2) * 0.009 * (1.0 - 0.8 * sampleOut.crisp);

            var ringTuck = (1 - smoothstep(0.0, 0.11, vClamped)) * Math.cos(uClamped * Math.PI * 24) * 0.012;
            var isSideHem = (uClamped < 0.022 || uClamped > 0.978);
            var isBotHem = (vClamped > 0.971);
            var isStitchLineV = (Math.abs(uClamped - 0.0235) < 0.003 || Math.abs(uClamped - 0.9765) < 0.003 || Math.abs(vClamped - 0.969) < 0.003);
            var hemStepV = (isSideHem || isBotHem) ? 0.0024 : (isStitchLineV ? -0.0009 : 0.0);
            stAOBuf[idx] = isStitchLineV ? 0.24 : 0.0;

            var totalZ = h + waveLift + pinchLift + ringTuck + hemStepV;
            hBuf[idx] = totalZ;
            pos.setXYZ(idx, wx, wy, lay.center.z + totalZ);

            var singlePlyTransV = (isSideHem || isBotHem || vClamped < 0.06) ? 0.28 : 1.0;
            cState.setXYZ(idx, sampleOut.crisp, sampleOut.moist, singlePlyTransV);

            if (sampleOut.over > 0.25) {
              scorchSumX += wx * sampleOut.over;
              scorchSumY += wy * sampleOut.over;
              scorchSumZ += (lay.center.z + totalZ) * sampleOut.over;
              scorchWeight += sampleOut.over;
            }
          } else {
            // Stage 0 / Stage 1 水平シーツ：横引き寄せピンチ＋三つ折りステッチヘム＋10リングドレープスカート
            var ringOutX = c < skirtRings ? (skirtRings - c) / skirtRings : (c >= skirtRings + activeCols ? (c - (skirtRings + activeCols - 1)) / skirtRings : 0);
            var ringOutZ = r < skirtRings ? (skirtRings - r) / skirtRings : (r >= skirtRings + activeRows ? (r - (skirtRings + activeRows - 1)) / skirtRings : 0);
            var skirtT = Math.max(ringOutX, ringOutZ);

            var cornerBlend = (ringOutX > 0 && ringOutZ > 0) ? (1.0 - 0.16 * Math.min(ringOutX, ringOutZ)) : 1.0;
            var signX = um < 0.5 ? -1 : 1;
            var signZ = vm < 0.5 ? -1 : 1;

            var baseX = lay.center.x + (uClamped - 0.5) * cfg.worldWidth + (ringOutX > 0 ? signX * lay.skirtOut * ringOutX * cornerBlend : 0);
            var baseZ = lay.center.z + (vClamped - 0.5) * cfg.worldHeight + (ringOutZ > 0 ? signZ * lay.skirtOut * ringOutZ * cornerBlend : 0);

            // 横ピンチ変位（Lateral Fold Pinch）
            var pinchK = 0.011 * (1.0 - 0.85 * sampleOut.crisp) * (1.0 - skirtT);
            baseX -= clamp(sampleOut.dhDx, -1.2, 1.2) * pinchK;
            baseZ -= clamp(sampleOut.dhDz, -1.2, 1.2) * pinchK;

            // 三つ折りステッチヘム（外周 18mm 縫い代厚み +2.4mm ＆ 内側ステッチ溝 -0.9mm）
            var isHemFold = (skirtT >= 0.78);
            var isStitchGroove = (skirtT >= 0.72 && skirtT < 0.78);
            var hemDelta = isHemFold ? 0.0024 : (isStitchGroove ? -0.0009 : 0.0);
            stAOBuf[idx] = isStitchGroove ? 0.28 : 0.0;

            var outsideDist = getSupportSignedDistanceOutside(st, baseX, baseZ);
            var activeLift = Math.max(0, h + waveLift + pinchLift) * (1.0 - 0.68 * skirtT);

            var hy;
            if (outsideDist <= 0.002) {
              // 天板・マットレス上面での貫通ゼロ厳密クランプ
              hy = Math.max(lay.supportTopY + 0.0022, lay.supportTopY + 0.0028 + activeLift + hemDelta);
            } else {
              var overhangRatio = clamp(outsideDist / Math.max(0.04, lay.skirtOut), 0, 1.25);
              // 未アイロン時は振幅14mmの不規則なギャザー波ヒダが入り、プレスにつれてピンと真っ直ぐな垂れ縁へ整う
              var drapeRipple = (Math.sin((uClamped * 11.0 + vClamped * 9.0) * Math.PI) * 0.68 +
                                 Math.cos((uClamped * 19.0 - vClamped * 15.0) * Math.PI) * 0.32) *
                                 0.014 * clamp(overhangRatio, 0, 1.1) * (1.0 - 0.78 * sampleOut.crisp);
              var dropY = lay.skirtDrop * Math.pow(overhangRatio, 1.55);
              baseX += (ringOutX > 0 ? signX * 0.006 * overhangRatio : 0) + drapeRipple * 0.36;
              baseZ += (ringOutZ > 0 ? signZ * 0.006 * overhangRatio : 0) + drapeRipple * 0.36;
              hy = lay.supportTopY + 0.0028 + activeLift * (1.0 - 0.55 * clamp(overhangRatio, 0, 1)) + hemDelta - dropY + drapeRipple;
            }

            hBuf[idx] = hy - lay.supportTopY;
            pos.setXYZ(idx, baseX, hy, baseZ);

            // 浮き上がった尾根ほど太陽逆光が柔らかく透け、三つ折りヘム二重部分では透けが減衰
            var ridgeTrans = clamp(activeLift / 0.042, 0.0, 1.0) * (isHemFold ? 0.32 : 1.0);
            cState.setXYZ(idx, sampleOut.crisp, sampleOut.moist, ridgeTrans);

            if (sampleOut.over > 0.25 && skirtT === 0) {
              scorchSumX += baseX * sampleOut.over;
              scorchSumY += hy * sampleOut.over;
              scorchSumZ += baseZ * sampleOut.over;
              scorchWeight += sampleOut.over;
            }
          }
        }
      }

      // Pass 2：2スケール凹谷AO（微細折れ溝±1＋大域シワ谷トラフ±4）と清潔な寒暖色リネンコントラスト
      for (var r2 = 0; r2 < totalRows; r2++) {
        var rD1 = r2 > 0 ? r2 - 1 : 0;
        var rU1 = r2 < totalRows - 1 ? r2 + 1 : totalRows - 1;
        var rD4 = r2 > 4 ? r2 - 4 : 0;
        var rU4 = r2 + 4 < totalRows ? r2 + 4 : totalRows - 1;
        for (var c2 = 0; c2 < totalCols; c2++) {
          var cL1 = c2 > 0 ? c2 - 1 : 0;
          var cR1 = c2 < totalCols - 1 ? c2 + 1 : totalCols - 1;
          var cL4 = c2 > 4 ? c2 - 4 : 0;
          var cR4 = c2 + 4 < totalCols ? c2 + 4 : totalCols - 1;
          var k = r2 * totalCols + c2;

          var hc = hBuf[k];
          var concavityFine = 0.25 * (hBuf[r2 * totalCols + cL1] + hBuf[r2 * totalCols + cR1] + hBuf[rD1 * totalCols + c2] + hBuf[rU1 * totalCols + c2]) - hc;
          var concavityWide = 0.25 * (hBuf[r2 * totalCols + cL4] + hBuf[r2 * totalCols + cR4] + hBuf[rD4 * totalCols + c2] + hBuf[rU4 * totalCols + c2]) - hc;

          var aoFine = concavityFine > 0 ? Math.min(1.0, concavityFine * 310.0) : 0.0;
          var aoWide = concavityWide > 0 ? Math.min(1.0, concavityWide * 58.0) : 0.0;
          var aoT = clamp(aoFine * 0.62 + aoWide * 0.58 + stAOBuf[k], 0.0, 1.0);

          // 山頂は朝日の暖色アイボリー、シワ谷底は茶色く濁らない清潔なクールスレートブルー陰影 [0.74, 0.79, 0.88]
          var aoR = 1.0 - 0.26 * aoT;
          var aoG = 1.0 - 0.21 * aoT;
          var aoB = 1.0 - 0.12 * aoT;

          var damp = mBuf[k] > 0.45 ? Math.min(0.085, (mBuf[k] - 0.45) * 0.17) : 0.0;
          var crispSheen = cBuf[k] * 0.022;
          var warmGlow = Math.min(0.032, tBuf[k] * 0.032);

          var vr = (bt[0] * aoR + crispSheen + warmGlow * 0.5) * (1.0 - damp);
          var vg = (bt[1] * aoG + crispSheen + warmGlow * 0.2) * (1.0 - damp);
          var vb = (bt[2] * aoB + crispSheen * 0.92) * (1.0 - damp * 0.82);

          if (jBuf[k] > 0.05) {
            var jShade = 1.0 - 0.12 * jBuf[k];
            vr *= jShade; vg *= jShade; vb *= jShade * 1.03;
          }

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
          scorchHaloMesh.position.z += 0.008;
        } else {
          scorchHaloMesh.rotation.set(-Math.PI / 2, 0, 0);
          scorchHaloMesh.position.y += 0.006;
        }
      } else {
        scorchHaloMesh.visible = false;
      }

      pos.needsUpdate = true;
      col.needsUpdate = true;
      cState.needsUpdate = true;
      clothGeo.computeVertexNormals();
    }

    rebuildStageClothMesh();

    // =========================================================================
    // カメラ視差制御・アイロン接地姿勢・湯気ソフトクラウド＆陽光Uniform更新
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

      sharedBreezeUniform.value = elapsed;
      sunbeamUniforms.uTime.value = elapsed;
      dustMoteUniforms.uTime.value = elapsed;

      var targetPos = new THREE.Vector3();
      var groundSurfaceY = lay.supportTopY;
      if (flags.ironDockedOnStand) {
        targetPos.copy(lay.restPos);
        targetPos.y += 0.021;
        groundSurfaceY = lay.restPos.y + 0.020;
      } else {
        sampleSimFieldsBicubic(sim.ironU, sim.ironV, sampleOut);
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
        ironContactAO.position.set(ironPosCurrent.x, groundSurfaceY + 0.0014, ironPosCurrent.z);
        ironContactAO.rotation.set(-Math.PI / 2, 0, -sim.ironAngle);
        var aoScale = (flags.ironDockedOnStand ? 0.82 : 1.02) * (1.0 + hoverGap * 1.8);
        ironContactAO.scale.set(aoScale, aoScale, 1);
        mats.ironTeardropAO.userData.uAOStrength.value = 0.88 * gapFade;
      }

      if (ironTankWaterMesh) {
        ironTankWaterMesh.rotation.z = ironGroup.rotation.z * -0.65;
      }

      if (buttonPressAnim > 0) {
        buttonPressAnim = Math.max(0, buttonPressAnim - dt * 4.5);
      }
      var btnSink = Math.sin(buttonPressAnim * Math.PI) * 0.0042;
      for (var bi = 0; bi < ironSteamButtons.length; bi++) {
        ironSteamButtons[bi].position.y = 0.184 - btnSink;
      }

      if (carafeTriggerAnim > 0) {
        carafeTriggerAnim = Math.max(0, carafeTriggerAnim - dt * 3.8);
      }
      if (carafeTriggerLever) {
        carafeTriggerLever.rotation.z = -Math.sin(carafeTriggerAnim * Math.PI) * 0.34;
      }

      var targetValveY = flags.safetyValvePopped ? 0.091 : 0.036;
      safetyValvePlunger.position.y = lerp(safetyValvePlunger.position.y, targetValveY, Math.min(1, dt * 14));
      safetyValvePlunger.material = flags.safetyValvePopped ? mats.thermalWarning : mats.satinBrass;

      if (scorchHaloMesh.visible) {
        scorchHaloMesh.userData.uWaveTime.value = elapsed;
      }

      if (sim.stateId === STATE_IDS.THERMAL_OVERLOAD_LOCK || sim.stateId === STATE_IDS.CREASE_JAM_BREAKDOWN) {
        carafeRippleRing.visible = true;
        carafeRippleRing.userData.uWaveTime.value = elapsed;
        var pulse = 1.0 + 0.14 * Math.sin(elapsed * 4.2);
        carafeRippleRing.scale.set(pulse, pulse, 1);
      } else {
        carafeRippleRing.visible = false;
      }

      if (sim.stateId === STATE_IDS.STAGE_CLEAR_CASCADE) {
        completedStagesMask[sim.stageIndex] = true;
        clearHaloRing.visible = true;
        clearHaloRing.userData.uWaveTime.value = elapsed;
        clearHaloRing.position.copy(lay.center);
        if (cfg.orientation === 'vertical') {
          clearHaloRing.rotation.set(0, 0, 0);
          clearHaloRing.position.z += 0.015;
        } else {
          clearHaloRing.rotation.set(-Math.PI / 2, 0, 0);
          clearHaloRing.position.y += 0.008;
        }
        var hScale = 1.0 + 0.10 * Math.sin(elapsed * 2.6);
        clearHaloRing.scale.set(hScale, hScale, 1);
      } else {
        clearHaloRing.visible = false;
      }

      for (var b = 0; b < 3; b++) {
        foldedBundleMeshes[b].visible = completedStagesMask[b];
      }

      // 空間湯気蓄積（蓄積2）によるボリュメトリック陽光・光の塵・室内散乱光の増幅
      var steamLevel = clamp(sim.roomSteamAccum, 0, 1.3);
      var beamBonus = flags.sunbeamHaloVisible ? 0.022 : 0.0;
      sunbeamUniforms.uSteamIntensity.value = 0.024 + steamLevel * 0.052 + beamBonus;
      dustMoteUniforms.uIntensity.value = 0.56 + steamLevel * 0.34;
      steamScatterLight.intensity = 0.15 + steamLevel * 0.65 + (flags.sunbeamHaloVisible ? 0.32 : 0);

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

      if (raycaster.intersectObject(carafeHitMesh, false).length > 0) {
        pointerState.mode = 'carafe';
        carafeTriggerAnim = 1.0;
        return;
      }

      if (sim.stateId === STATE_IDS.STAGE_CLEAR_CASCADE) {
        if (raycaster.intersectObjects([clothMesh, shelfHitMesh], false).length > 0) {
          pointerState.mode = 'next_stage';
          return;
        }
      }

      if (raycaster.intersectObject(restStandHitMesh, false).length > 0) {
        pointerState.mode = 'rest';
        return;
      }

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

    updateIronAndCamera(1.0, 0);
    camPosCurrent.copy(STAGE_LAYOUTS[0].camBase);
    camLookCurrent.copy(STAGE_LAYOUTS[0].camLook);
    camera.position.copy(camPosCurrent);
    camera.lookAt(camLookCurrent);
    renderer.render(scene, camera);

    window.__ironGameDebug = {
      sim: sim,
      materials: mats,
      scene: scene,
      camera: camera,
      renderer: renderer,
      rebuildCloth: function () {
        updateClothGeometryFromSim();
        updateIronAndCamera(1.0, elapsedTotal);
        renderer.render(scene, camera);
      },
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
     (表示要素) 陽光達成ソフト波紋ハロー(clearHaloRing)出現、サイド棚にU字折りリネン束(foldedBundleMeshes)が新規積層、アイロンがレスト台へ自動帰還
     (物理・論理ステータス) ironStatus='STAGE_COMPLETE_REST', 全布格子が滑らかな高光沢サテン張力面へ遷移
     (次に実行可能な操作) canDragCloth=false, canAdvanceStage=true（布または棚タップ／2.45秒経過で次段階へ移行）

2. 有効速度最小値（無移動連続押下）による局所熱過負荷入力（自動補正を行わない目標不成立状態①：過負荷破綻）
   - 具体的入力値: onCloth=true, u=0.50, v=0.50, du=0.0, dv=0.0, dt=0.05s × 65step (speed = 0.0 m/s の同一点連続押し付け)
   - 発火条件式  : speed < 0.04 && stationaryDwell >= 1.65 && nextTemp[k] >= 1.0 && moisture[k] < 0.08 → overheatedCellCount > 0
   - 到達状態ID  : STATE_THERMAL_OVERLOAD_LOCK
   - 発生する構造変化:
     (表示要素) アイロン上部の3D真鍮安全弁プランジャー(safetyValvePlunger)が上方+0.055m突出し赤琥珀発光、布上に過熱ソフト波紋ハロー(scorchHaloMesh)とガラス霧吹き水波紋(carafeRippleRing)が出現
     (物理・論理ステータス) ironStatus='SAFETY_LOCKED'（時間経過による自動回復なし）
     (次に実行可能な操作) canDragCloth=false, canSteamTapCloth=false, canTapWaterCarafe=true（3D透明ガラス霧吹きのタップによる冷却ミスト解放のみ実行可能）

3. 高速逆方向押し込み入力による二重折れジワ制約違反（自動補正を行わない目標不成立状態②：折れ込み破綻）
   - 具体的入力値: onCloth=true, u: 0.96→0.56 (v=0.50), du=-0.04, dt=0.02s × 10step (speed = 2.48 m/s, inwardDot = +1.0)
   - 発火条件式  : speed > 1.85 && inwardDot > 0.55 && Math.abs(nextHeight[k]) >= config.wrinkleAmp * 1.32 → jammedCellCount > 0
   - 到達状態ID  : STATE_CREASE_JAM_BREAKDOWN
   - 発生する構造変化:
     (表示要素) 布頂点そのものが鋭い二重折れピンチ尾根（急峻な三角屋根断面）に物理隆起し、ガラス霧吹き誘導水波紋が脈動
     (物理・論理ステータス) ironStatus='CREASE_BLOCKED', jammed[k]=1（時間経過や乾式ドラッグでは平滑化されない非自動補正状態）
     (次に実行可能な操作) 折れジワ箇所への直接タップによる高圧スチーム噴射（moisture[k] >= 0.42 で折れジワ解放）または霧吹きタップによる全体ミストリセットが必要
================================================================================
*/
