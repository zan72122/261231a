/**
 * main.js
 * 『ばれなきゃ せこいもんがち』 True 3D WebGL (Three.js r128) メイン実装 (v3 3D表現全面改修版)
 * - 文字・数字・記号・看板を一切使わない完全ノンバーバル3Dヨーロッパ石畳広場
 * - 定規で引いたように水平が安定した直交千鳥ピンコロ石畳広場 ＋ 花崗岩フラットバンド区画 ＋ 中央ロゼッタ石枠 ＋ 玄武岩外周車道
 * - 3樹種シルエットの街路樹7本（二次小枝・空の抜け・4系統植栽InstancedMesh）＋ 4種個別デザイン生垣プランター
 * - 登場人物8名の非円形楕円ロフト衣装・2関節（肩・肘・手首）姿勢・身長差（1.12m〜1.78m）・大型固有持ち物 ＋ 店内パン職人
 * - 拡張シャドウ範囲・MultiplyBlendingフォグ汚染ゼロ・ピロティ／オーニング／路地奥の締まった暗部と暖色灯火の対比
 * - 彫り込み立体窓＆バルコニー／花箱／ルーバー鎧戸・2列目街並み5棟・連続波形遠景丘陵リング＆糸杉シルエット
 * - 独立モジュール GazePropagation と3段階進行・2種戦利品永続蓄積・操作体系・検証API完全維持
 */
(function (root) {
  'use strict';

  var Gaze = root.GazePropagation;
  var Sound = root.PlazaSound;
  var Textures = root.PlazaTextures;
  var Models = root.PlazaModels;

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * clamp(t, 0, 1);
  }

  var seededRand = Models.seededRand;
  var applyWorldBoxUV = Models.applyWorldBoxUV;
  var createFlatTiledGroundGeometry = Models.createFlatTiledGroundGeometry;
  var createBeveledSlabGeometry = Models.createBeveledSlabGeometry;
  var createCapsuleLatheGeometry = Models.createCapsuleLatheGeometry;
  var createTaperedTubeGeometry = Models.createTaperedTubeGeometry;

  // =========================================================================
  // 1. 全マテリアル一元登録レジストリ（InstancedMesh専用マテリアル完全分離・異素材流用ゼロ）
  // =========================================================================

  function buildMaterialRegistry(tex) {
    var registry = {};
    var manifest = [];

    function regStd(id, jpName, texPackName, params) {
      var mat = new THREE.MeshStandardMaterial(params);
      mat.name = id;
      registry[id] = mat;
      manifest.push({
        id: id,
        jpName: jpName,
        sourceGenerator: texPackName,
        hasMap: !!params.map,
        hasNormal: !!params.normalMap,
        hasRoughness: !!params.roughnessMap
      });
      return mat;
    }

    function regBasic(id, jpName, texPackName, params) {
      var mat = new THREE.MeshBasicMaterial(params);
      mat.name = id;
      registry[id] = mat;
      manifest.push({
        id: id,
        jpName: jpName,
        sourceGenerator: texPackName,
        hasMap: !!params.map,
        hasNormal: false,
        hasRoughness: false
      });
      return mat;
    }

    // --- 地面・車道・石帯区画・外壁・屋根（通常Mesh用） ---
    regStd('plazaCobble', '広場水平直交ピンコロ石畳 (1.80m×1.80m, 16×18段)', 'cobbleGround (1024x1024)', {
      color: 0xeceae5,
      map: tex.cobbleGround.map,
      normalMap: tex.cobbleGround.normalMap,
      normalScale: new THREE.Vector2(0.48, 0.48),
      roughnessMap: tex.cobbleGround.roughnessMap,
      roughness: 1.0,
      metalness: 0.02,
      envMapIntensity: 0.55
    });
    regStd('streetBasaltCobble', '一段低い外周車道・側面道路の暗青灰玄武岩ピンコロ石畳', 'streetBasaltCobble (512x512)', {
      color: 0xe6eaef,
      map: tex.streetBasaltCobble.map,
      normalMap: tex.streetBasaltCobble.normalMap,
      normalScale: new THREE.Vector2(0.52, 0.52),
      roughnessMap: tex.streetBasaltCobble.roughnessMap,
      roughness: 1.0,
      metalness: 0.03,
      envMapIntensity: 0.50
    });
    regStd('flagstoneSidewalk', '向かい側外周歩道・2階テラス大判切石床', 'flagstoneWalk (512x512)', {
      color: 0xe4e0d8,
      map: tex.flagstoneWalk.map,
      normalMap: tex.flagstoneWalk.normalMap,
      normalScale: new THREE.Vector2(0.72, 0.72),
      roughnessMap: tex.flagstoneWalk.roughnessMap,
      roughness: 1.0,
      metalness: 0.03,
      envMapIntensity: 0.82
    });
    regStd('plazaGraniteBand', '広場平面パース固定用の花崗岩フラットバンド石帯', 'flagstoneWalk (512x512)', {
      color: 0xded9ce,
      map: tex.flagstoneWalk.map,
      normalMap: tex.flagstoneWalk.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: tex.flagstoneWalk.roughnessMap,
      roughness: 1.0,
      metalness: 0.03,
      envMapIntensity: 0.78
    });
    regStd('terraceGranite', '古典石柱・プランター・隅石・ボラード・階段縁石花崗岩', 'graniteStone (256x256)', {
      color: 0xdcd5c8,
      map: tex.graniteStone.map,
      normalMap: tex.graniteStone.normalMap,
      normalScale: new THREE.Vector2(0.78, 0.78),
      roughnessMap: tex.graniteStone.roughnessMap,
      roughness: 1.0,
      metalness: 0.03,
      envMapIntensity: 0.88
    });
    regStd('ceramicUmbrellaStand', '広場陶製傘立て艶釉薬本体（ろくろ筋・貫入クラック）', 'ceramicGlaze (256x256)', {
      color: 0x2d5870,
      map: tex.ceramicGlaze.map,
      normalMap: tex.ceramicGlaze.normalMap,
      normalScale: new THREE.Vector2(0.38, 0.38),
      roughnessMap: tex.ceramicGlaze.roughnessMap,
      roughness: 1.0,
      metalness: 0.08,
      envMapIntensity: 1.75
    });
    regStd('bakeryBrickWall', 'パン屋・エレベーター塔背面・第4プランター焼きレンガ壁', 'brickWall (512x512)', {
      color: 0xf2e7e2,
      map: tex.brickWall.map,
      normalMap: tex.brickWall.normalMap,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughnessMap: tex.brickWall.roughnessMap,
      roughness: 1.0,
      metalness: 0.02,
      envMapIntensity: 0.65
    });
    regStd('townLimestoneWall', '背景街並み・鐘楼塔・2階カフェ壁ライムストーン切石', 'townLimestone (512x512)', {
      color: 0xdfd5c3,
      map: tex.townLimestone.map,
      normalMap: tex.townLimestone.normalMap,
      normalScale: new THREE.Vector2(0.92, 0.92),
      roughnessMap: tex.townLimestone.roughnessMap,
      roughness: 1.0,
      metalness: 0.02,
      envMapIntensity: 0.68
    });
    regStd('townOchreStucco', '背景日向棟の暖オーカー黄土漆喰壁', 'townStuccoOchre (256x256)', {
      color: 0xe8c39e,
      map: tex.townStuccoOchre.map,
      normalMap: tex.townStuccoOchre.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: tex.townStuccoOchre.roughnessMap,
      roughness: 1.0,
      metalness: 0.02,
      envMapIntensity: 0.62
    });
    regStd('townHoneyStucco', '背景中間棟のハニーベージュ漆喰壁', 'townStuccoOchre (256x256)', {
      color: 0xd4bea0,
      map: tex.townStuccoOchre.map,
      normalMap: tex.townStuccoOchre.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: tex.townStuccoOchre.roughnessMap,
      roughness: 1.0,
      metalness: 0.02,
      envMapIntensity: 0.58
    });
    regStd('townRoseBrick', '背景街並みテラコッタローズ壁', 'brickWall (512x512)', {
      color: 0xcf9685,
      map: tex.brickWall.map,
      normalMap: tex.brickWall.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: tex.brickWall.roughnessMap,
      roughness: 1.0,
      metalness: 0.02,
      envMapIntensity: 0.60
    });
    regStd('townSageStone', '背景路地奥・日陰棟のセージスレート石造壁', 'townLimestone (512x512)', {
      color: 0x7d8b90,
      map: tex.townLimestone.map,
      normalMap: tex.townLimestone.normalMap,
      normalScale: new THREE.Vector2(0.88, 0.88),
      roughnessMap: tex.townLimestone.roughnessMap,
      roughness: 1.0,
      metalness: 0.02,
      envMapIntensity: 0.52
    });
    regStd('townTerracottaRoof', 'パン屋・背景街並み波形テラコッタ瓦屋根', 'townRoofTile (512x512)', {
      color: 0xb8593a,
      map: tex.townRoofTile.map,
      normalMap: tex.townRoofTile.normalMap,
      normalScale: new THREE.Vector2(1.20, 1.20),
      roughnessMap: tex.townRoofTile.roughnessMap,
      roughness: 1.0,
      metalness: 0.04,
      envMapIntensity: 0.95
    });
    regStd('townSlateRoof', '背景マンサード・鐘楼尖塔スレート屋根', 'townRoofTile (512x512)', {
      color: 0x43505e,
      map: tex.townRoofTile.map,
      normalMap: tex.townRoofTile.normalMap,
      normalScale: new THREE.Vector2(1.08, 1.08),
      roughnessMap: tex.townRoofTile.roughnessMap,
      roughness: 0.95,
      metalness: 0.08,
      envMapIntensity: 1.05
    });

    // --- 木材・専用樹皮・立体籐編み・腐葉土・遠景植生 ---
    regStd('walnutWood', 'ベンチ木板・荷車・陳列棚・テラス丸卓・パン窯ピール天然木', 'woodGrain (512x512)', {
      color: 0xf4ece2,
      map: tex.woodGrain.map,
      normalMap: tex.woodGrain.normalMap,
      normalScale: new THREE.Vector2(0.90, 0.90),
      roughnessMap: tex.woodGrain.roughnessMap,
      roughness: 1.0,
      metalness: 0.04,
      envMapIntensity: 1.05
    });
    regStd('darkTimberFrame', '店舗窓桟・曲木ステッキ・傘J字ハンドル濃色木目', 'woodGrain (512x512)', {
      color: 0x614029,
      map: tex.woodGrain.map,
      normalMap: tex.woodGrain.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: tex.woodGrain.roughnessMap,
      roughness: 1.05,
      metalness: 0.03,
      envMapIntensity: 0.75
    });
    regStd('treeBarkMat', '街路樹7本・オリーブ低木の幹枝専用樹皮（斑剥離＆縦裂け目）', 'treeBark (512x512)', {
      color: 0xeae5dc,
      map: tex.treeBark.map,
      normalMap: tex.treeBark.normalMap,
      normalScale: new THREE.Vector2(1.18, 1.18),
      roughnessMap: tex.treeBark.roughnessMap,
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 0.35
    });
    regStd('rattanBasketMat', 'マルシェかご・陳列パンかご・自転車前かご立体籐編み材', 'rattanWeave (256x256)', {
      color: 0xc99655,
      map: tex.rattanWeave.map,
      normalMap: tex.rattanWeave.normalMap,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: tex.rattanWeave.roughnessMap,
      roughness: 1.0,
      metalness: 0.02,
      envMapIntensity: 0.65,
      side: THREE.DoubleSide
    });
    regStd('planterSoilDark', 'プランター4基・ツリーサークル・花鉢の黒褐色団粒腐葉土', 'richSoil (256x256)', {
      color: 0xd8cfc8,
      map: tex.richSoil.map,
      normalMap: tex.richSoil.normalMap,
      normalScale: new THREE.Vector2(1.12, 1.12),
      roughnessMap: tex.richSoil.roughnessMap,
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 0.20
    });
    regStd('distantHillFoliage', '最遠景連続波形リッジ専用・霧に馴染むスレートオリーブ植生', 'distantFoliage (256x256)', {
      color: 0x2b3b3a,
      map: tex.distantFoliage.map,
      normalMap: tex.distantFoliage.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: tex.distantFoliage.roughnessMap,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.25
    });

    // --- 撥水布 (envMapIntensity: 1.15) vs 起毛冬ウール (envMapIntensity: 0.45) vs 艶革・長靴 (envMapIntensity: 1.55) ---
    regStd('bakeryStripedAwning', 'パン屋曲面オーニング＆波型垂れ幕太縞キャンバス', 'stripedAwning (256x256)', {
      map: tex.stripedAwning.map,
      normalMap: tex.stripedAwning.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: tex.stripedAwning.roughnessMap,
      roughness: 1.0,
      metalness: 0.02,
      envMapIntensity: 0.65,
      side: THREE.DoubleSide
    });
    regStd('protagonistCoralCloth', '主人公の珊瑚朱色撥水レインケープ・ベレー帽・自分色傘布', 'fabricWeave (256x256)', {
      color: 0xd63b2f,
      map: tex.fabricWeave.map,
      normalMap: tex.fabricWeave.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: tex.fabricWeave.roughnessMap,
      roughness: 1.0,
      metalness: 0.03,
      envMapIntensity: 1.15,
      side: THREE.DoubleSide
    });
    regStd('shabbyGreyUmbrellaCloth', '主人公初期の貧相な非対称折れ傘布', 'fabricWeave (256x256)', {
      color: 0x6f767d,
      map: tex.fabricWeave.map,
      normalMap: tex.fabricWeave.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: tex.fabricWeave.roughnessMap,
      roughness: 1.55,
      metalness: 0.01,
      envMapIntensity: 0.45,
      side: THREE.DoubleSide
    });
    regStd('umbrellaNavyCanopy', '傘立て常駐・濃紺撥水置き傘布', 'fabricWeave (256x256)', {
      color: 0x27466e,
      map: tex.fabricWeave.map,
      normalMap: tex.fabricWeave.normalMap,
      normalScale: new THREE.Vector2(0.70, 0.70),
      roughnessMap: tex.fabricWeave.roughnessMap,
      roughness: 1.0,
      metalness: 0.03,
      envMapIntensity: 1.15,
      side: THREE.DoubleSide
    });
    regStd('umbrellaOliveCanopy', '傘立て常駐・深緑撥水置き傘布', 'fabricWeave (256x256)', {
      color: 0x3a6345,
      map: tex.fabricWeave.map,
      normalMap: tex.fabricWeave.normalMap,
      normalScale: new THREE.Vector2(0.70, 0.70),
      roughnessMap: tex.fabricWeave.roughnessMap,
      roughness: 1.0,
      metalness: 0.03,
      envMapIntensity: 1.15,
      side: THREE.DoubleSide
    });
    regStd('umbrellaMustardCanopy', '傘立て常駐・辛子色撥水置き傘＆荷車麻袋布', 'fabricWeave (256x256)', {
      color: 0xc48a28,
      map: tex.fabricWeave.map,
      normalMap: tex.fabricWeave.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: tex.fabricWeave.roughnessMap,
      roughness: 1.0,
      metalness: 0.02,
      envMapIntensity: 1.15,
      side: THREE.DoubleSide
    });
    regStd('adultSlateCloth', '広場散歩客・スレート青フード付き撥水パーカ布', 'fabricWeave (256x256)', {
      color: 0x345b7d,
      map: tex.fabricWeave.map,
      normalMap: tex.fabricWeave.normalMap,
      normalScale: new THREE.Vector2(0.78, 0.78),
      roughnessMap: tex.fabricWeave.roughnessMap,
      roughness: 1.0,
      metalness: 0.03,
      envMapIntensity: 1.15,
      side: THREE.DoubleSide
    });

    // 大人たちの起毛マット冬ウール群 (roughness 0.84〜0.94, envMapIntensity: 0.45)
    regStd('adultNavyWool', '行列先頭紳士・濃紺ロングトレンチ＆バックパック厚手ウール', 'woolHerringbone (256x256)', {
      color: 0x233f63,
      map: tex.woolHerringbone.map,
      normalMap: tex.woolHerringbone.normalMap,
      normalScale: new THREE.Vector2(0.92, 0.92),
      roughnessMap: tex.woolHerringbone.roughnessMap,
      roughness: 1.0,
      metalness: 0.01,
      envMapIntensity: 0.45,
      side: THREE.DoubleSide
    });
    regStd('adultOliveWool', '行列2番目マダム・深緑オリーブAラインケープコート起毛ウール', 'woolHerringbone (256x256)', {
      color: 0x375e42,
      map: tex.woolHerringbone.map,
      normalMap: tex.woolHerringbone.normalMap,
      normalScale: new THREE.Vector2(0.92, 0.92),
      roughnessMap: tex.woolHerringbone.roughnessMap,
      roughness: 1.0,
      metalness: 0.01,
      envMapIntensity: 0.45,
      side: THREE.DoubleSide
    });
    regStd('adultMustardWool', '行列3番目青年・辛子色ショート丈ブルゾン起毛ウール', 'woolHerringbone (256x256)', {
      color: 0xc98d26,
      map: tex.woolHerringbone.map,
      normalMap: tex.woolHerringbone.normalMap,
      normalScale: new THREE.Vector2(0.92, 0.92),
      roughnessMap: tex.woolHerringbone.roughnessMap,
      roughness: 1.0,
      metalness: 0.01,
      envMapIntensity: 0.45,
      side: THREE.DoubleSide
    });
    regStd('adultPlumWool', '行列4番目年配女性・葡萄プラム色ミディコート起毛ウール', 'woolHerringbone (256x256)', {
      color: 0x6d3b5e,
      map: tex.woolHerringbone.map,
      normalMap: tex.woolHerringbone.normalMap,
      normalScale: new THREE.Vector2(0.92, 0.92),
      roughnessMap: tex.woolHerringbone.roughnessMap,
      roughness: 1.0,
      metalness: 0.01,
      envMapIntensity: 0.45,
      side: THREE.DoubleSide
    });
    regStd('adultClaretWool', '傘の持ち主・深エンジダブルブレストコート起毛ウール', 'woolHerringbone (256x256)', {
      color: 0x5e283d,
      map: tex.woolHerringbone.map,
      normalMap: tex.woolHerringbone.normalMap,
      normalScale: new THREE.Vector2(0.92, 0.92),
      roughnessMap: tex.woolHerringbone.roughnessMap,
      roughness: 1.0,
      metalness: 0.01,
      envMapIntensity: 0.45,
      side: THREE.DoubleSide
    });
    regStd('adultTealWool', 'エレベーター乗客・青緑ティールステンカラーコート起毛ウール', 'woolHerringbone (256x256)', {
      color: 0x226369,
      map: tex.woolHerringbone.map,
      normalMap: tex.woolHerringbone.normalMap,
      normalScale: new THREE.Vector2(0.92, 0.92),
      roughnessMap: tex.woolHerringbone.roughnessMap,
      roughness: 1.0,
      metalness: 0.01,
      envMapIntensity: 0.45,
      side: THREE.DoubleSide
    });
    regStd('charKnitCream', '生成りニットマフラー・クリームショール・パン職人エプロン布', 'woolHerringbone (256x256)', {
      color: 0xefe3ce,
      map: tex.woolHerringbone.map,
      normalMap: tex.woolHerringbone.normalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: tex.woolHerringbone.roughnessMap,
      roughness: 1.02,
      metalness: 0.01,
      envMapIntensity: 0.45,
      side: THREE.DoubleSide
    });
    regStd('warmPlaidScarf', '傘の持ち主の暖色チェック風ウールマフラー', 'woolHerringbone (256x256)', {
      color: 0xc26638,
      map: tex.woolHerringbone.map,
      normalMap: tex.woolHerringbone.normalMap,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughnessMap: tex.woolHerringbone.roughnessMap,
      roughness: 1.0,
      metalness: 0.01,
      envMapIntensity: 0.45
    });
    regStd('charTweedCap', '乗客ツイードハンチング帽ウール', 'woolHerringbone (256x256)', {
      color: 0x6e5b46,
      map: tex.woolHerringbone.map,
      normalMap: tex.woolHerringbone.normalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: tex.woolHerringbone.roughnessMap,
      roughness: 1.0,
      metalness: 0.01,
      envMapIntensity: 0.45
    });
    regStd('charTrousersWool', '濃灰・チャコール細身スラックスウール', 'woolHerringbone (256x256)', {
      color: 0x2e343e,
      map: tex.woolHerringbone.map,
      normalMap: tex.woolHerringbone.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: tex.woolHerringbone.roughnessMap,
      roughness: 1.0,
      metalness: 0.01,
      envMapIntensity: 0.45
    });
    regStd('pleatedSkirtWool', '年配女性の濃灰プリーツロングスカートウール', 'woolHerringbone (256x256)', {
      color: 0x464b56,
      map: tex.woolHerringbone.map,
      normalMap: tex.woolHerringbone.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: tex.woolHerringbone.roughnessMap,
      roughness: 1.0,
      metalness: 0.01,
      envMapIntensity: 0.45,
      side: THREE.DoubleSide
    });
    regStd('sandChinoMat', '青年の明るいサンドベージュ・チノパン布', 'woolHerringbone (256x256)', {
      color: 0xc8b594,
      map: tex.woolHerringbone.map,
      normalMap: tex.woolHerringbone.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: tex.woolHerringbone.roughnessMap,
      roughness: 0.98,
      metalness: 0.01,
      envMapIntensity: 0.50
    });
    regStd('lightGreySlacks', '散歩客のライトグレー細身パンツ布', 'woolHerringbone (256x256)', {
      color: 0x8c959e,
      map: tex.woolHerringbone.map,
      normalMap: tex.woolHerringbone.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: tex.woolHerringbone.roughnessMap,
      roughness: 0.98,
      metalness: 0.01,
      envMapIntensity: 0.50
    });
    regStd('roseBeigeBagMat', '年配女性のローズベージュ布ハンドバッグ', 'fabricWeave (256x256)', {
      color: 0xd6a798,
      map: tex.fabricWeave.map,
      normalMap: tex.fabricWeave.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: tex.fabricWeave.roughnessMap,
      roughness: 1.15,
      metalness: 0.02,
      envMapIntensity: 0.75
    });

    // 艶革・ゴム長靴・紙・小物マテリアル (roughness 0.20〜0.28, envMapIntensity: 1.55)
    regStd('charLeatherShoe', '焦茶艶革靴・ショートブーツ', 'leatherGrain (256x256)', {
      color: 0x362016,
      map: tex.leatherGrain.map,
      normalMap: tex.leatherGrain.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: tex.leatherGrain.roughnessMap,
      roughness: 1.0,
      metalness: 0.06,
      envMapIntensity: 1.55
    });
    regStd('blackLeatherShoe', '先頭紳士の黒艶革ドレスシューズ', 'leatherGrain (256x256)', {
      color: 0x17191e,
      map: tex.leatherGrain.map,
      normalMap: tex.leatherGrain.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: tex.leatherGrain.roughnessMap,
      roughness: 0.95,
      metalness: 0.08,
      envMapIntensity: 1.55
    });
    regStd('camelLeatherMat', '乗客の大型キャメルタン艶革ブリーフケース＆革ストラップ', 'leatherGrain (256x256)', {
      color: 0xb86d2e,
      map: tex.leatherGrain.map,
      normalMap: tex.leatherGrain.normalMap,
      normalScale: new THREE.Vector2(0.68, 0.68),
      roughnessMap: tex.leatherGrain.roughnessMap,
      roughness: 1.0,
      metalness: 0.06,
      envMapIntensity: 1.55
    });
    regStd('yellowRubberBoot', '主人公のマスタード黄色艶ゴム長靴 (#dca226)', 'leatherGrain (256x256)', {
      color: 0xdca226,
      map: tex.leatherGrain.map,
      normalMap: tex.leatherGrain.normalMap,
      normalScale: new THREE.Vector2(0.28, 0.28),
      roughnessMap: tex.leatherGrain.roughnessMap,
      roughness: 0.88,
      metalness: 0.04,
      envMapIntensity: 1.55
    });
    regStd('whiteRubberSole', '散歩客スニーカーの白ラバーソール', 'graniteStone (256x256)', {
      color: 0xf0ede6,
      map: tex.graniteStone.map,
      roughnessMap: tex.graniteStone.roughnessMap,
      roughness: 0.85,
      metalness: 0.02,
      envMapIntensity: 0.65
    });
    regStd('cleanPaperWhite', '朝刊ロール紙・見開きガイド本・カフェカップ・職人コック帽', 'fabricWeave (256x256)', {
      color: 0xf4f0e6,
      map: tex.fabricWeave.map,
      roughness: 0.88,
      metalness: 0.01,
      envMapIntensity: 0.55
    });
    regStd('kraftPaperMat', '大型クラフト紙買い物袋・パン包み紙・カップスリーブ', 'townStuccoOchre (256x256)', {
      color: 0xc99e67,
      map: tex.townStuccoOchre.map,
      normalMap: tex.townStuccoOchre.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.90,
      metalness: 0.01,
      envMapIntensity: 0.48
    });
    regStd('glossyAppleRed', 'マルシェかごの艶赤リンゴ', 'ceramicGlaze (256x256)', {
      color: 0xc92820,
      map: tex.ceramicGlaze.map,
      roughnessMap: tex.ceramicGlaze.roughnessMap,
      roughness: 1.0,
      metalness: 0.03,
      envMapIntensity: 1.55
    });
    regStd('freshLeafGreen', 'マルシェかごの葉野菜・花ワゴン鉢葉叢', 'foliageLeaf (512x512)', {
      color: 0x458c38,
      map: tex.foliageLeaf.map,
      normalMap: tex.foliageLeaf.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: tex.foliageLeaf.roughnessMap,
      roughness: 1.0,
      metalness: 0.02,
      envMapIntensity: 0.85,
      side: THREE.DoubleSide
    });
    regStd('wineBottleGlass', '買い物袋から覗く濃緑ワインボトルガラス', 'ceramicGlaze (256x256)', {
      color: 0x163b22,
      map: tex.ceramicGlaze.map,
      roughnessMap: tex.ceramicGlaze.roughnessMap,
      roughness: 0.75,
      metalness: 0.08,
      envMapIntensity: 1.85
    });

    // --- 金属・白磁・透明ガラス ---
    regStd('elevatorBrushedSteel', 'エレベーター開閉扉ヘアラインステンレス鋼', 'brushedMetal (256x256)', {
      color: 0xc4ced8,
      map: tex.brushedMetal.map,
      normalMap: tex.brushedMetal.normalMap,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughnessMap: tex.brushedMetal.roughnessMap,
      roughness: 1.0,
      metalness: 0.86,
      envMapIntensity: 1.5
    });
    regStd('wroughtIronDark', 'エレベーター塔鉄骨・滑車・街灯・鋳鉄花ボウル・ベンチ脚', 'brushedMetal (256x256)', {
      color: 0x252d36,
      map: tex.brushedMetal.map,
      normalMap: tex.brushedMetal.normalMap,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughnessMap: tex.brushedMetal.roughnessMap,
      roughness: 1.35,
      metalness: 0.78,
      envMapIntensity: 1.2
    });
    regStd('warmBrassMetal', '真鍮縁・懐中時計・腕時計・鞄金具・テラス傘ラック真鍮', 'brushedMetal (256x256)', {
      color: 0xe0b155,
      map: tex.brushedMetal.map,
      normalMap: tex.brushedMetal.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: tex.brushedMetal.roughnessMap,
      roughness: 0.90,
      metalness: 0.88,
      envMapIntensity: 1.65
    });
    regStd('elevatorCloseButtonCap', 'エレベーター内・物理丸閉ボタン本体', 'brushedMetal (256x256)', {
      color: 0xe8533c,
      emissive: 0x52150c,
      map: tex.brushedMetal.map,
      normalMap: tex.brushedMetal.normalMap,
      normalScale: new THREE.Vector2(0.4, 0.4),
      roughnessMap: tex.brushedMetal.roughnessMap,
      roughness: 0.85,
      metalness: 0.35,
      envMapIntensity: 1.35
    });
    regStd('porcelainPlatterMat', 'テラス丸テーブル上の白磁大皿（艶釉薬反射）', 'ceramicGlaze (256x256)', {
      color: 0xf8f6f0,
      map: tex.ceramicGlaze.map,
      normalMap: tex.ceramicGlaze.normalMap,
      normalScale: new THREE.Vector2(0.22, 0.22),
      roughnessMap: tex.ceramicGlaze.roughnessMap,
      roughness: 1.0,
      metalness: 0.04,
      envMapIntensity: 1.75
    });
    regStd('showcaseGlass', 'パン屋ショーケース・エレベーター側面・街灯火袋透明ガラス（反射筋入り）', 'clearGlass (256x256)', {
      color: 0xeef7fc,
      map: tex.clearGlass.map,
      normalMap: tex.clearGlass.normalMap,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughnessMap: tex.clearGlass.roughnessMap,
      roughness: 1.0,
      metalness: 0.14,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      envMapIntensity: 2.15
    });

    // --- 水たまり・波紋・焼き立てパン・発光灯具 ---
    regStd('rainWaterPuddle', '広場＆外周道路の有機輪郭水たまり鏡面反射水面', 'waterPuddleNormal (256x256)', {
      color: 0x151e28,
      map: tex.waterPuddle.map,
      normalMap: tex.waterPuddleNormal,
      normalScale: new THREE.Vector2(0.26, 0.26),
      roughnessMap: tex.waterPuddle.roughnessMap,
      roughness: 0.03,
      metalness: 0.10,
      envMapIntensity: 2.25,
      transparent: true,
      opacity: 0.74,
      depthWrite: false
    });
    regBasic('puddleWetHalo', '水たまり周囲の濡れ石畳にじみ縁（乗算合成・フォグ汚染防止）', 'wetHaloAO (256x256)', {
      map: tex.wetHaloAO,
      blending: THREE.MultiplyBlending,
      transparent: true,
      depthWrite: false,
      fog: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1
    });
    regBasic('puddleRippleRing', '小雨落下時の水たまり波紋リング', 'softGlow (256x256)', {
      color: 0xdcebf8,
      map: tex.softGlow,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    regStd('bakedBreadCrust', 'カウンター・手持ち・テラス蓄積の焼き立てクープパン', 'breadCrust (256x256)', {
      map: tex.breadCrust.map,
      normalMap: tex.breadCrust.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: tex.breadCrust.roughnessMap,
      roughness: 1.0,
      metalness: 0.02,
      envMapIntensity: 1.15
    });
    regStd('bakeryOvenGlow', 'パン屋アルコーブ奥の暖炉オーブン炎色発光面', 'breadCrust (256x256)', {
      color: 0xffc06e,
      emissive: 0xf07818,
      emissiveIntensity: 1.38,
      map: tex.breadCrust.map,
      roughnessMap: tex.breadCrust.roughnessMap,
      roughness: 0.65,
      metalness: 0.04
    });
    regStd('lanternBulbGlow', '古典街灯火袋・テラスブラケット灯・店内ペンダント暖色灯', 'ceramicGlaze (256x256)', {
      color: 0xffebbf,
      emissive: 0xffbe5c,
      emissiveIntensity: 1.42,
      map: tex.ceramicGlaze.map,
      roughness: 0.22,
      metalness: 0.05
    });

    // --- キャラクター肌（ceramicDoll専用）＆ 髪5色（hairStrand毛束フロー専用）＆ 目・鳩・湯気 ---
    regStd('charSkinWarm', '登場人物の標準肌（顔・鼻・耳・首・手）', 'ceramicDoll (256x256)', {
      color: 0xf2c5a4,
      map: tex.ceramicDoll.map,
      normalMap: tex.ceramicDoll.normalMap,
      normalScale: new THREE.Vector2(0.28, 0.28),
      roughnessMap: tex.ceramicDoll.roughnessMap,
      roughness: 1.0,
      metalness: 0.01,
      envMapIntensity: 0.55
    });
    regStd('charSkinRosy', '登場人物の暖色肌バリエーション', 'ceramicDoll (256x256)', {
      color: 0xebb794,
      map: tex.ceramicDoll.map,
      normalMap: tex.ceramicDoll.normalMap,
      normalScale: new THREE.Vector2(0.28, 0.28),
      roughnessMap: tex.ceramicDoll.roughnessMap,
      roughness: 1.0,
      metalness: 0.01,
      envMapIntensity: 0.55
    });
    regStd('charHairChestnut', '栗毛シニヨン・前髪・可動眉（毛束フロー艶）', 'hairStrand (256x256)', {
      color: 0x4a2d20,
      map: tex.hairStrand.map,
      normalMap: tex.hairStrand.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: tex.hairStrand.roughnessMap,
      roughness: 1.0,
      metalness: 0.03,
      envMapIntensity: 0.95
    });
    regStd('charHairDark', '青年巻き毛・乗客短髪・黒褐色髪（毛束フロー艶）', 'hairStrand (256x256)', {
      color: 0x241e1b,
      map: tex.hairStrand.map,
      normalMap: tex.hairStrand.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: tex.hairStrand.roughnessMap,
      roughness: 1.0,
      metalness: 0.04,
      envMapIntensity: 0.95
    });
    regStd('charHairSilver', '年配女性ふんわりボブ・先頭紳士銀髪（毛束フロー艶）', 'hairStrand (256x256)', {
      color: 0xc8ccd4,
      map: tex.hairStrand.map,
      normalMap: tex.hairStrand.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: tex.hairStrand.roughnessMap,
      roughness: 1.0,
      metalness: 0.04,
      envMapIntensity: 0.95
    });
    regStd('charHairAuburn', '傘の持ち主の赤茶七三短髪・口髭（毛束フロー艶）', 'hairStrand (256x256)', {
      color: 0x753825,
      map: tex.hairStrand.map,
      normalMap: tex.hairStrand.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: tex.hairStrand.roughnessMap,
      roughness: 1.0,
      metalness: 0.03,
      envMapIntensity: 0.95
    });
    regStd('charHairBlonde', '散歩客の砂金色ブロンド無造作ヘア（毛束フロー艶）', 'hairStrand (256x256)', {
      color: 0xc7a76d,
      map: tex.hairStrand.map,
      normalMap: tex.hairStrand.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: tex.hairStrand.roughnessMap,
      roughness: 1.0,
      metalness: 0.03,
      envMapIntensity: 0.95
    });
    regStd('charEyeSclera', '登場人物の立体白目', 'ceramicGlaze (256x256)', {
      color: 0xfaf7f2,
      map: tex.ceramicGlaze.map,
      roughness: 0.25,
      metalness: 0.02
    });
    regStd('charEyePupil', '登場人物の視線追従黒目', 'ceramicGlaze (256x256)', {
      color: 0x171b22,
      map: tex.ceramicGlaze.map,
      roughness: 0.16,
      metalness: 0.08
    });
    regStd('outrageRedCheek', '発覚・怒り連鎖時の膨らむ赤頬', 'ceramicDoll (256x256)', {
      color: 0xe83a30,
      emissive: 0x5c110d,
      map: tex.ceramicDoll.map,
      roughness: 0.50,
      metalness: 0.02
    });
    regStd('pigeonFeather', '広場の鳩2羽の灰青羽毛', 'hairStrand (256x256)', {
      color: 0x8f9ba8,
      map: tex.hairStrand.map,
      normalMap: tex.hairStrand.normalMap,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughnessMap: tex.hairStrand.roughnessMap,
      roughness: 1.08,
      metalness: 0.02
    });
    regStd('pigeonNeckIridescent', '鳩の首元構造色アクセント', 'hairStrand (256x256)', {
      color: 0x456963,
      map: tex.hairStrand.map,
      roughness: 0.48,
      metalness: 0.18
    });
    regBasic('steamPuffMat', '焼き立てパン＆カフェカップの複ローブソフト透過湯気', 'steamWisp (128x128)', {
      color: 0xfbf8f2,
      map: tex.steamWisp,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    regBasic('flowerPetalCoral', '花ワゴン鉢植えの珊瑚赤花弁クラスター', 'foliageLeaf (512x512)', {
      color: 0xe34538,
      map: tex.foliageLeaf.map
    });
    regBasic('flowerPetalGold', '花ワゴン鉢植えの辛子黄金花弁クラスター', 'foliageLeaf (512x512)', {
      color: 0xe6a82e,
      map: tex.foliageLeaf.map
    });
    regBasic('flowerPetalViolet', '花ワゴン鉢植えのラベンダー紫花弁クラスター', 'foliageLeaf (512x512)', {
      color: 0x845cb8,
      map: tex.foliageLeaf.map
    });

    // --- 空ドーム・乗算Contact AO 3種（全MultiplyBlendingに fog: false, toneMapped: false 明示）・視線コーン ---
    regBasic('skyDomeGrad', '雨上がり雲間薄日の多層空ドーム', 'skyGradient (1024x512)', {
      map: tex.skyGradient,
      side: THREE.BackSide,
      fog: false
    });
    regBasic('contactShadowAO', '円形接地乗算Contact AO（足元・靴裏・ステッキ石突・柱・街灯）', 'contactAO (256x256)', {
      map: tex.contactAO,
      blending: THREE.MultiplyBlending,
      transparent: true,
      depthWrite: false,
      fog: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2
    });
    regBasic('contactRectShadowAO', '角丸矩形接地乗算Contact AO（建物・塔・プランター・ベンチ）', 'contactRectAO (256x256)', {
      map: tex.contactRectAO,
      blending: THREE.MultiplyBlending,
      transparent: true,
      depthWrite: false,
      fog: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2
    });
    regBasic('deepArchitecturalAO', 'ピロティ下・オーニング下・石アーチ路地奥・壁入隅の大判深陰乗算AO', 'deepArchAO (256x256)', {
      map: tex.deepArchAO,
      blending: THREE.MultiplyBlending,
      transparent: true,
      depthWrite: false,
      fog: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -3
    });
    regBasic('gazeConeCalm', '大人の通常視線コーン（淡い陽だまり色）', 'gazeCone (256x256)', {
      color: 0xffe8a3,
      map: tex.gazeCone,
      transparent: true,
      opacity: 0.40,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    regBasic('gazeConeAlert', '大人の不審・注意伝播視線コーン（警戒琥珀色）', 'gazeCone (256x256)', {
      color: 0xff8c2b,
      map: tex.gazeCone,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    regBasic('gazeConeOutrage', '大人の発覚・怒り連鎖視線コーン（発覚朱赤色）', 'gazeCone (256x256)', {
      color: 0xf03226,
      map: tex.gazeCone,
      transparent: true,
      opacity: 0.76,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    regBasic('stageTargetGlow', '現在段階の狙い目スポット＆移動波紋の床面光輪', 'softGlow (256x256)', {
      color: 0xffd24d,
      map: tex.softGlow,
      transparent: true,
      opacity: 0.85,
      depthWrite: false
    });
    regBasic('coverSafeGlow', '物陰潜伏スポットの足元光輪', 'softGlow (256x256)', {
      color: 0x6ee094,
      map: tex.softGlow,
      transparent: true,
      opacity: 0.42,
      depthWrite: false
    });

    // --- InstancedMesh 専用独立マテリアル群（r128 シェーダ衝突防止のため通常Meshと一切非共有） ---
    regStd('instWalkFlagstone', '広場歩道プロムナード切石スラブ76枚 (InstancedMesh専用)', 'flagstoneWalk (512x512)', {
      color: 0xece8e0,
      map: tex.flagstoneWalk.map,
      normalMap: tex.flagstoneWalk.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: tex.flagstoneWalk.roughnessMap,
      roughness: 1.0,
      metalness: 0.03,
      envMapIntensity: 0.88
    });
    regStd('instMedallionGranite', '広場中央二重円形ロゼッタ切石枠48個 (InstancedMesh専用)', 'graniteStone (256x256)', {
      color: 0xe6e0d4,
      map: tex.graniteStone.map,
      normalMap: tex.graniteStone.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: tex.graniteStone.roughnessMap,
      roughness: 1.0,
      metalness: 0.03,
      envMapIntensity: 0.85
    });
    regStd('instCurbGranite', '広場＆外周歩道縁石列 (InstancedMesh専用)', 'graniteStone (256x256)', {
      color: 0xd8d2c6,
      map: tex.graniteStone.map,
      normalMap: tex.graniteStone.normalMap,
      normalScale: new THREE.Vector2(0.80, 0.80),
      roughnessMap: tex.graniteStone.roughnessMap,
      roughness: 1.0,
      metalness: 0.03,
      envMapIntensity: 0.82
    });
    regStd('instBalusterGranite', '2階カフェテラス欄干スピンドル列 (InstancedMesh専用)', 'graniteStone (256x256)', {
      color: 0xe0dad0,
      map: tex.graniteStone.map,
      normalMap: tex.graniteStone.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: tex.graniteStone.roughnessMap,
      roughness: 1.0,
      metalness: 0.03
    });

    // 植栽4系統の独立InstancedMeshマテリアル
    regStd('instTreeLeafCluster', '系統A: 街路樹3樹種の扁平層状リーフクラスター520個 (InstancedMesh専用)', 'foliageLeaf (512x512)', {
      color: 0xffffff,
      map: tex.foliageLeaf.map,
      normalMap: tex.foliageLeaf.normalMap,
      normalScale: new THREE.Vector2(1.08, 1.08),
      roughnessMap: tex.foliageLeaf.roughnessMap,
      roughness: 1.0,
      metalness: 0.02,
      envMapIntensity: 0.95
    });
    regStd('instHedgeFineLeaf', '系統B: 生垣・トピアリー・オリーブ細密小葉クラスタ240個 (InstancedMesh専用)', 'foliageLeaf (512x512)', {
      color: 0xffffff,
      map: tex.foliageLeaf.map,
      normalMap: tex.foliageLeaf.normalMap,
      normalScale: new THREE.Vector2(1.12, 1.12),
      roughnessMap: tex.foliageLeaf.roughnessMap,
      roughness: 1.0,
      metalness: 0.02,
      envMapIntensity: 0.88
    });
    regStd('instTrailingIvy', '系統C: プランター＆前景花ボウルから垂れるアイビーつる葉束56個 (InstancedMesh専用)', 'foliageLeaf (512x512)', {
      color: 0xffffff,
      map: tex.foliageLeaf.map,
      normalMap: tex.foliageLeaf.normalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: tex.foliageLeaf.roughnessMap,
      roughness: 1.0,
      metalness: 0.02,
      envMapIntensity: 0.92
    });
    regStd('instLavenderSpike', '系統D-1: プランター＆花ワゴンの紫ラベンダー花穂36本 (InstancedMesh専用)', 'foliageLeaf (512x512)', {
      color: 0xffffff,
      map: tex.foliageLeaf.map,
      normalMap: tex.foliageLeaf.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: tex.foliageLeaf.roughnessMap,
      roughness: 1.05,
      metalness: 0.01,
      envMapIntensity: 0.65
    });
    regStd('instBlossomCluster', '系統D-2: ゼラニウム赤花房・白小花・珊瑚ベリー実房68個 (InstancedMesh専用)', 'foliageLeaf (512x512)', {
      color: 0xffffff,
      map: tex.foliageLeaf.map,
      normalMap: tex.foliageLeaf.normalMap,
      normalScale: new THREE.Vector2(0.70, 0.70),
      roughnessMap: tex.foliageLeaf.roughnessMap,
      roughness: 0.95,
      metalness: 0.01,
      envMapIntensity: 0.72
    });

    regStd('instShowcaseBaguette', 'パン屋陳列棚のクープ入りバゲット24本 (InstancedMesh専用)', 'breadCrust (256x256)', {
      map: tex.breadCrust.map,
      normalMap: tex.breadCrust.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: tex.breadCrust.roughnessMap,
      roughness: 1.0,
      metalness: 0.02
    });
    regStd('instShowcaseCroissant', 'パン屋陳列棚の三日月クロワッサン12個 (InstancedMesh専用)', 'breadCrust (256x256)', {
      color: 0xf7e8d0,
      map: tex.breadCrust.map,
      normalMap: tex.breadCrust.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: tex.breadCrust.roughnessMap,
      roughness: 0.95,
      metalness: 0.02
    });
    regStd('instShowcaseBoule', 'パン屋陳列棚の丸ブール8個 (InstancedMesh専用)', 'breadCrust (256x256)', {
      color: 0xf2dfc2,
      map: tex.breadCrust.map,
      normalMap: tex.breadCrust.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: tex.breadCrust.roughnessMap,
      roughness: 1.05,
      metalness: 0.02
    });
    regStd('instRaindropStreak', '第2〜3段階の小雨立体雨粒110個 (InstancedMesh専用)', 'clearGlass (256x256)', {
      color: 0xd4eafc,
      map: tex.clearGlass.map,
      roughnessMap: tex.clearGlass.roughnessMap,
      roughness: 0.2,
      metalness: 0.1,
      transparent: true,
      opacity: 0.46,
      depthWrite: false
    });
    regStd('instTownStoneTrim', '背景街並みの彫り込み石窓枠4辺・突出窓台・1階アーチ枠 (InstancedMesh専用)', 'townLimestone (512x512)', {
      color: 0xe6dfd0,
      map: tex.townLimestone.map,
      normalMap: tex.townLimestone.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: tex.townLimestone.roughnessMap,
      roughness: 1.0,
      metalness: 0.03
    });
    regStd('instTownShutterWood', '背景街並みのルーバー羽根付き立体木製鎧戸・木扉 (InstancedMesh専用)', 'woodGrain (512x512)', {
      color: 0xffffff,
      map: tex.woodGrain.map,
      normalMap: tex.woodGrain.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: tex.woodGrain.roughnessMap,
      roughness: 1.0,
      metalness: 0.03
    });
    regStd('instTownWindowDark', '背景街並みの立体枠奥に引っ込んだ暗色反射窓ガラス (InstancedMesh専用)', 'clearGlass (256x256)', {
      color: 0x16202c,
      map: tex.clearGlass.map,
      normalMap: tex.clearGlass.normalMap,
      normalScale: new THREE.Vector2(0.25, 0.25),
      roughnessMap: tex.clearGlass.roughnessMap,
      roughness: 0.08,
      metalness: 0.20,
      envMapIntensity: 1.85
    });
    regStd('instTownWindowLit', '背景街並みの立体枠奥に引っ込んだ室内暖色琥珀明かり窓 (InstancedMesh専用)', 'clearGlass (256x256)', {
      color: 0xffcf82,
      emissive: 0xffa638,
      emissiveIntensity: 0.96,
      map: tex.clearGlass.map,
      roughnessMap: tex.clearGlass.roughnessMap,
      roughness: 0.22,
      metalness: 0.05
    });
    regStd('instTownIronWork', '背景2・3階窓の鋳鉄小バルコニー手すり格子 (InstancedMesh専用)', 'brushedMetal (256x256)', {
      color: 0x222930,
      map: tex.brushedMetal.map,
      roughness: 0.65,
      metalness: 0.80,
      envMapIntensity: 1.05
    });
    regStd('instTownFlowerBox', '背景2・3階窓下のテラコッタ花箱 (InstancedMesh専用)', 'townRoofTile (512x512)', {
      color: 0xb55739,
      map: tex.townRoofTile.map,
      roughness: 0.88,
      metalness: 0.03
    });
    regStd('instDistantCypress', '最遠景尾根筋の糸杉・雑木林シルエット44本 (InstancedMesh専用)', 'distantFoliage (256x256)', {
      color: 0xffffff,
      map: tex.distantFoliage.map,
      roughness: 0.97,
      metalness: 0.0,
      envMapIntensity: 0.22
    });

    return { mats: registry, manifest: manifest };
  }

  function createGazeSectorGeometry(halfAngle, range) {
    var segs = 20;
    var geo = new THREE.BufferGeometry();
    var positions = [];
    var uvs = [];
    var indices = [];

    positions.push(0, 0.028, 0);
    uvs.push(0.5, 0);

    for (var i = 0; i <= segs; i++) {
      var t = i / segs;
      var ang = -halfAngle + t * halfAngle * 2;
      positions.push(Math.sin(ang) * range, 0.028, Math.cos(ang) * range);
      uvs.push(t, 1.0);
    }

    for (var j = 1; j <= segs; j++) {
      indices.push(0, j, j + 1);
    }

    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  // プロシージャルIBL環境マップ構築 (PMREMGenerator + r128必須 setRenderTarget(null) 復元)
  function setupProceduralIBL(renderer, scene, skyTexture) {
    if (typeof THREE.PMREMGenerator !== 'function') return;
    var pmremGenerator = null;
    try {
      pmremGenerator = new THREE.PMREMGenerator(renderer);
      if (pmremGenerator.compileEquirectangularShader) {
        pmremGenerator.compileEquirectangularShader();
      }

      var envScene = new THREE.Scene();

      var envSkyMat = new THREE.MeshBasicMaterial({ map: skyTexture, side: THREE.BackSide });
      var envSky = new THREE.Mesh(new THREE.SphereGeometry(60, 24, 16), envSkyMat);
      envScene.add(envSky);

      var groundHemiMat = new THREE.MeshBasicMaterial({ color: 0x1a1f26, side: THREE.BackSide });
      var groundHemi = new THREE.Mesh(
        new THREE.SphereGeometry(58, 20, 10, 0, Math.PI * 2, Math.PI * 0.52, Math.PI * 0.48),
        groundHemiMat
      );
      envScene.add(groundHemi);

      var sunPanelMat = new THREE.MeshBasicMaterial({ color: 0xfff0d4, side: THREE.DoubleSide });
      var sunPanel = new THREE.Mesh(new THREE.PlaneGeometry(16, 12), sunPanelMat);
      sunPanel.position.set(16, 21, 13);
      sunPanel.lookAt(0, 0, 0);
      envScene.add(sunPanel);

      var bounceBakeryMat = new THREE.MeshBasicMaterial({ color: 0xff9233 });
      var bounceBakery = new THREE.Mesh(new THREE.SphereGeometry(3.2, 12, 10), bounceBakeryMat);
      bounceBakery.position.set(-7.5, 3.0, -5.5);
      envScene.add(bounceBakery);

      var bounceLampMat = new THREE.MeshBasicMaterial({ color: 0xffb85c });
      var bounceLampL = new THREE.Mesh(new THREE.SphereGeometry(1.6, 10, 8), bounceLampMat);
      bounceLampL.position.set(-9.0, 3.6, -3.8);
      envScene.add(bounceLampL);
      var bounceLampR = new THREE.Mesh(new THREE.SphereGeometry(1.6, 10, 8), bounceLampMat);
      bounceLampR.position.set(8.6, 3.6, 1.6);
      envScene.add(bounceLampR);

      var envRT = pmremGenerator.fromScene(envScene, 0.04);
      scene.environment = envRT.texture;

      renderer.setRenderTarget(null);
      pmremGenerator.dispose();

      envSky.geometry.dispose();
      envSkyMat.dispose();
      groundHemi.geometry.dispose();
      groundHemiMat.dispose();
      sunPanel.geometry.dispose();
      sunPanelMat.dispose();
      bounceBakery.geometry.dispose();
      bounceBakeryMat.dispose();
      bounceLampL.geometry.dispose();
      bounceLampR.geometry.dispose();
      bounceLampMat.dispose();
    } catch (e) {
      if (renderer && renderer.setRenderTarget) renderer.setRenderTarget(null);
      if (pmremGenerator && pmremGenerator.dispose) pmremGenerator.dispose();
    }
  }

  // =========================================================================
  // 2. ゲームワールド＆多層空間構築
  // =========================================================================

  function initPlazaGame() {
    var canvas = document.getElementById('plaza-canvas');
    if (!canvas || typeof THREE === 'undefined') return;

    var renderer = new THREE.WebGLRenderer({
      canvas: canvas,
      antialias: true,
      powerPreference: 'high-performance'
    });
    renderer.setPixelRatio(Math.min(root.devicePixelRatio || 1, 2));
    renderer.setSize(root.innerWidth, root.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.03;
    if ('outputColorSpace' in renderer && THREE.SRGBColorSpace) {
      renderer.outputColorSpace = THREE.SRGBColorSpace;
    } else if ('outputEncoding' in renderer && THREE.sRGBEncoding) {
      renderer.outputEncoding = THREE.sRGBEncoding;
    }

    var scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x354556, 0.0080);

    var camera = new THREE.PerspectiveCamera(43, root.innerWidth / Math.max(1, root.innerHeight), 0.25, 240);
    camera.position.set(-2.5, 11.2, 14.5);

    var maxAniso = Math.min(
      16,
      (renderer.capabilities && typeof renderer.capabilities.getMaxAnisotropy === 'function'
        ? renderer.capabilities.getMaxAnisotropy()
        : 8) || 8
    );
    var texPacks = Textures.buildAll(maxAniso);
    var matPack = buildMaterialRegistry(texPacks);
    var MAT = matPack.mats;
    var gShared = Models.ensureSharedGeometries();
    var dummy = new THREE.Object3D();
    var tempColor = new THREE.Color();
    var tempVec3 = new THREE.Vector3();

    setupProceduralIBL(renderer, scene, texPacks.skyGradient);

    var skyDome = new THREE.Mesh(new THREE.SphereGeometry(145, 36, 24), MAT.skyDomeGrad);
    scene.add(skyDome);

    // --- ライティング（シャドウ範囲拡張・締まった暗部 8〜14% と暖色光源の寒暖対比） ---
    var hemiLight = new THREE.HemisphereLight(0x8fb2d8, 0x141210, 0.27);
    scene.add(hemiLight);

    var sunLight = new THREE.DirectionalLight(0xffe0b2, 1.68);
    sunLight.position.set(16, 21, 13);
    sunLight.target.position.set(-1.0, 0, -3.5);
    scene.add(sunLight.target);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 74;
    sunLight.shadow.camera.left = -23;
    sunLight.shadow.camera.right = 23;
    sunLight.shadow.camera.top = 22;
    sunLight.shadow.camera.bottom = -20;
    sunLight.shadow.bias = -0.00035;
    if ('normalBias' in sunLight.shadow) {
      sunLight.shadow.normalBias = 0.024;
    }
    sunLight.shadow.camera.updateProjectionMatrix();
    scene.add(sunLight);

    // パン屋暖炉・かご内・街灯の暖色ポイントライト
    var bakeryWarmLight = new THREE.PointLight(0xff9233, 2.15, 11.5, 2);
    bakeryWarmLight.position.set(-5.5, 1.9, -4.1);
    scene.add(bakeryWarmLight);

    var elevatorInteriorLight = new THREE.PointLight(0xffdda6, 1.18, 6.5, 2);
    elevatorInteriorLight.position.set(6.2, 2.2, -2.6);
    scene.add(elevatorInteriorLight);

    var streetLampLightL = new THREE.PointLight(0xffb85c, 1.05, 10.5, 2);
    streetLampLightL.position.set(-9.0, 3.4, -3.8);
    scene.add(streetLampLightL);

    var streetLampLightR = new THREE.PointLight(0xffb85c, 1.05, 10.5, 2);
    streetLampLightR.position.set(8.6, 3.4, 1.6);
    scene.add(streetLampLightR);

    function addRectAO(parent, x, y, z, sx, sz, rotY, isDeep) {
      var m = new THREE.Mesh(gShared.aoRect, isDeep ? MAT.deepArchitecturalAO : MAT.contactRectShadowAO);
      m.position.set(x, y, z);
      m.scale.set(sx, 1, sz);
      if (rotY) m.rotation.y = rotY;
      parent.add(m);
      return m;
    }

    function addDiscAO(parent, x, y, z, sx, sz) {
      var m = new THREE.Mesh(gShared.aoDisc, MAT.contactShadowAO);
      m.position.set(x, y, z);
      m.scale.set(sx, 1, sz !== undefined ? sz : sx);
      parent.add(m);
      return m;
    }

    // -----------------------------------------------------------------------
    // 2.1 【筆頭改修】均等グリッド水平地面 ＋ 花崗岩フラットバンド石帯区画 ＋ 中央ロゼッタ石枠 ＋ 玄武岩外周車道
    // -----------------------------------------------------------------------
    // ① 広場床上面 (30.0m × 15.8m, 32×18均等分割, y = 0.0, z = 0.4中心, 1.80mタイル直交UV)
    var groundGeo = createFlatTiledGroundGeometry(30.0, 15.8, 32, 18, 0.0, 0.4, 1.80);
    var groundMesh = new THREE.Mesh(groundGeo, MAT.plazaCobble);
    groundMesh.position.set(0, 0.0, 0.4);
    groundMesh.receiveShadow = true;
    scene.add(groundMesh);

    // 広場段差の垂直側面を閉じる立ち上がり縁石壁（別メッシュ分離により上面UVジャンプゼロ）
    var plazaRiserNorth = new THREE.Mesh(applyWorldBoxUV(new THREE.BoxGeometry(30.0, 0.18, 0.24), 1.6), MAT.terraceGranite);
    plazaRiserNorth.position.set(0, -0.09, -7.50);
    plazaRiserNorth.receiveShadow = true;
    scene.add(plazaRiserNorth);

    for (var rsSide = -1; rsSide <= 1; rsSide += 2) {
      var plazaRiserSide = new THREE.Mesh(applyWorldBoxUV(new THREE.BoxGeometry(0.24, 0.18, 15.8), 1.6), MAT.terraceGranite);
      plazaRiserSide.position.set(rsSide * 14.88, -0.09, 0.4);
      plazaRiserSide.receiveShadow = true;
      scene.add(plazaRiserSide);
    }

    // レイキャスト専用の不可視水平地面プレーン（前景親柱・街灯・ボラードは一切含めない）
    var groundHitPlane = new THREE.Mesh(new THREE.PlaneGeometry(34, 30), MAT.contactShadowAO);
    groundHitPlane.rotation.x = -Math.PI * 0.5;
    groundHitPlane.visible = false;
    scene.add(groundHitPlane);

    // ② 広場の平面パースを視覚固定する花崗岩フラットバンド（幅 0.30m、y = 0.004m 面一埋め込み）
    // 南北方向3本 (x = -7.8, -1.8, +4.2, z = -7.5 〜 +7.8)
    var nsBandXs = [-7.8, -1.8, 4.2];
    for (var nbi = 0; nbi < nsBandXs.length; nbi++) {
      var nsBandGeo = createFlatTiledGroundGeometry(0.30, 15.3, 2, 24, nsBandXs[nbi], 0.15, 1.80);
      var nsBand = new THREE.Mesh(nsBandGeo, MAT.plazaGraniteBand);
      nsBand.position.set(nsBandXs[nbi], 0.004, 0.15);
      nsBand.receiveShadow = true;
      scene.add(nsBand);
    }
    // 東西方向2本 (z = -3.1, +2.6, x = -12.9 〜 +12.9)
    var ewBandZs = [-3.1, 2.6];
    for (var ebi = 0; ebi < ewBandZs.length; ebi++) {
      var ewBandGeo = createFlatTiledGroundGeometry(25.8, 0.30, 36, 2, 0.0, ewBandZs[ebi], 1.80);
      var ewBand = new THREE.Mesh(ewBandGeo, MAT.plazaGraniteBand);
      ewBand.position.set(0.0, 0.0045, ewBandZs[ebi]);
      ewBand.receiveShadow = true;
      scene.add(ewBand);
    }

    // ③ 広場中央寄りの二重円形花崗岩ロゼッタ石枠 (x = -0.4, z = -0.4, y = 0.005m, 外径 3.30m / 内径 1.50m, 周24分割切石 + 十字リブ)
    var medCenterX = -0.4;
    var medCenterZ = -0.4;
    var medSegs = 24;
    var wedgeStep = (Math.PI * 2) / medSegs;
    var outerWedgeGeo = Models.createMedallionWedgeGeometry(1.39, 1.65, wedgeStep * 0.94, 0.008, 1.6);
    var innerWedgeGeo = Models.createMedallionWedgeGeometry(0.53, 0.75, wedgeStep * 0.93, 0.008, 1.6);
    var medOuterInst = new THREE.InstancedMesh(outerWedgeGeo, MAT.instMedallionGranite, medSegs);
    var medInnerInst = new THREE.InstancedMesh(innerWedgeGeo, MAT.instMedallionGranite, medSegs);
    medOuterInst.receiveShadow = true;
    medInnerInst.receiveShadow = true;

    for (var mi = 0; mi < medSegs; mi++) {
      var mAng = (mi + 0.5) * wedgeStep;
      dummy.position.set(medCenterX, 0.003, medCenterZ);
      dummy.rotation.set(0, mAng, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      medOuterInst.setMatrixAt(mi, dummy.matrix);
      medInnerInst.setMatrixAt(mi, dummy.matrix);

      var mShade = 0.92 + ((mi & 1) ? 0.06 : -0.02) + seededRand(700 + mi) * 0.05;
      tempColor.setRGB(mShade, mShade * 0.99, mShade * 0.96);
      medOuterInst.setColorAt(mi, tempColor);
      medInnerInst.setColorAt(mi, tempColor);
    }
    medOuterInst.instanceMatrix.needsUpdate = true;
    medInnerInst.instanceMatrix.needsUpdate = true;
    if (medOuterInst.instanceColor) medOuterInst.instanceColor.needsUpdate = true;
    if (medInnerInst.instanceColor) medInnerInst.instanceColor.needsUpdate = true;
    scene.add(medOuterInst);
    scene.add(medInnerInst);

    // ロゼッタ中心円盤石と十字リブ4本
    var medCoreDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.30, 0.009, 24), MAT.plazaGraniteBand);
    medCoreDisc.position.set(medCenterX, 0.003, medCenterZ);
    medCoreDisc.receiveShadow = true;
    scene.add(medCoreDisc);

    for (var mri = 0; mri < 4; mri++) {
      var mrAng = mri * Math.PI * 0.5;
      var ribGeo = createFlatTiledGroundGeometry(0.22, 0.66, 2, 4, 0, 0, 1.6);
      var ribMesh = new THREE.Mesh(ribGeo, MAT.plazaGraniteBand);
      ribMesh.position.set(medCenterX + Math.sin(mrAng) * 1.07, 0.0055, medCenterZ + Math.cos(mrAng) * 1.07);
      ribMesh.rotation.y = mrAng;
      ribMesh.receiveShadow = true;
      scene.add(ribMesh);
    }

    // ④ 曲線歩道プロムナード切石スラブ76枚 (y = 0.014m)
    var walkSlabGeo = createBeveledSlabGeometry(0.64, 0.46, 0.026, 0.04, 0.010, 1.8);
    walkSlabGeo.rotateX(-Math.PI * 0.5);
    applyWorldBoxUV(walkSlabGeo, 1.8);

    var walkSlabInst = new THREE.InstancedMesh(walkSlabGeo, MAT.instWalkFlagstone, 76);
    walkSlabInst.receiveShadow = true;

    var mainPromenadeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-7.15, 0, 5.15),
      new THREE.Vector3(-4.85, 0, 2.55),
      new THREE.Vector3(-4.95, 0, -2.15),
      new THREE.Vector3(0.40, 0, -1.85),
      new THREE.Vector3(5.95, 0, -2.20)
    ]);
    var northBranchCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.45, 0, -2.35),
      new THREE.Vector3(0.55, 0, -4.85),
      new THREE.Vector3(0.65, 0, -7.15)
    ]);

    var wsIdx = 0;
    function placeDoubleRowWalk(curve, pairs, seedBase) {
      for (var i = 0; i < pairs; i++) {
        var u = (i + 0.5) / pairs;
        var pt = curve.getPointAt(u);
        var tan = curve.getTangentAt(u);
        var yaw = Math.atan2(tan.x, tan.z);
        var nx = -tan.z;
        var nz = tan.x;
        for (var side = -1; side <= 1; side += 2) {
          if (wsIdx >= 76) return;
          var lat = side * 0.255;
          var jitterYaw = (seededRand(seedBase + wsIdx * 13) - 0.5) * 0.032;
          dummy.position.set(pt.x + nx * lat, 0.014, pt.z + nz * lat);
          dummy.rotation.set(0, yaw + Math.PI * 0.5 + jitterYaw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          walkSlabInst.setMatrixAt(wsIdx, dummy.matrix);

          var shade = 0.91 + seededRand(seedBase + wsIdx * 29 + 7) * 0.16;
          var warmShift = (seededRand(seedBase + wsIdx * 41) - 0.5) * 0.025;
          tempColor.setRGB(shade + warmShift, shade, shade - warmShift);
          walkSlabInst.setColorAt(wsIdx, tempColor);
          wsIdx++;
        }
      }
    }
    placeDoubleRowWalk(mainPromenadeCurve, 26, 100);
    placeDoubleRowWalk(northBranchCurve, 12, 500);
    walkSlabInst.count = wsIdx;
    walkSlabInst.instanceMatrix.needsUpdate = true;
    if (walkSlabInst.instanceColor) walkSlabInst.instanceColor.needsUpdate = true;
    scene.add(walkSlabInst);

    // ⑤ 石造り排水溝ライン（z = -7.52）と鋳鉄グレーチング格子 4箇所
    var gutterChannelGeo = createFlatTiledGroundGeometry(25.2, 0.44, 24, 2, 0.0, -7.52, 1.8);
    var gutterChannel = new THREE.Mesh(gutterChannelGeo, MAT.terraceGranite);
    gutterChannel.position.set(0, 0.003, -7.52);
    gutterChannel.receiveShadow = true;
    scene.add(gutterChannel);
    addRectAO(scene, 0, 0.004, -7.52, 25.0, 0.52, 0, false);

    var grateXs = [-8.4, -2.6, 2.8, 8.2];
    var grateSlotBarGeo = createBeveledSlabGeometry(0.032, 0.30, 0.024, 0.005, 0.004, 0.5);
    grateSlotBarGeo.rotateX(-Math.PI * 0.5);
    var grateFrameLongGeo = createBeveledSlabGeometry(0.52, 0.035, 0.028, 0.006, 0.004, 0.5);
    grateFrameLongGeo.rotateX(-Math.PI * 0.5);

    for (var gi = 0; gi < grateXs.length; gi++) {
      var gGrp = new THREE.Group();
      gGrp.position.set(grateXs[gi], 0.008, -7.52);
      var pit = new THREE.Mesh(new THREE.PlaneGeometry(0.48, 0.30), MAT.planterSoilDark);
      pit.rotation.x = -Math.PI * 0.5;
      pit.position.y = -0.003;
      gGrp.add(pit);

      for (var fs = -1; fs <= 1; fs += 2) {
        var fBar = new THREE.Mesh(grateFrameLongGeo, MAT.wroughtIronDark);
        fBar.position.z = fs * 0.155;
        gGrp.add(fBar);
      }
      for (var bi = -4; bi <= 4; bi++) {
        var sBar = new THREE.Mesh(grateSlotBarGeo, MAT.wroughtIronDark);
        sBar.position.x = bi * 0.056;
        gGrp.add(sBar);
      }
      scene.add(gGrp);
    }

    // ⑥ 一段低い外周玄武岩車道 (52.0m × 7.2m, 48×8均等分割, y = -0.14, z = -10.9中心, 1.50mタイル, MAT.streetBasaltCobble)
    var outerStreetGeo = createFlatTiledGroundGeometry(52.0, 7.2, 48, 8, 0.0, -10.9, 1.50);
    var outerStreetMesh = new THREE.Mesh(outerStreetGeo, MAT.streetBasaltCobble);
    outerStreetMesh.position.set(0, -0.14, -10.9);
    outerStreetMesh.receiveShadow = true;
    scene.add(outerStreetMesh);

    addRectAO(scene, 0, -0.132, -7.85, 29.0, 0.85, 0, false);
    addRectAO(scene, 0, -0.132, -13.95, 46.0, 0.90, 0, false);

    // ⑦ 向かい側の石積み歩道 (56.0m × 14.0m, 48×12均等分割, y = +0.04, z = -21.0中心, 1.80mタイル) ＋ 段差立ち上がり壁
    var farSidewalkGeo = createFlatTiledGroundGeometry(56.0, 14.0, 48, 12, 0.0, -21.0, 1.80);
    var farSidewalkMesh = new THREE.Mesh(farSidewalkGeo, MAT.flagstoneSidewalk);
    farSidewalkMesh.position.set(0, 0.04, -21.0);
    farSidewalkMesh.receiveShadow = true;
    scene.add(farSidewalkMesh);

    var farCurbRiser = new THREE.Mesh(applyWorldBoxUV(new THREE.BoxGeometry(56.0, 0.20, 0.24), 1.6), MAT.terraceGranite);
    farCurbRiser.position.set(0, -0.06, -14.0);
    farCurbRiser.receiveShadow = true;
    scene.add(farCurbRiser);

    // ⑧ 左右側面道路 (各 18.0m × 36.0m, 16×32均等分割, y = -0.14, 1.50mタイル, MAT.streetBasaltCobble)
    for (var sideS = -1; sideS <= 1; sideS += 2) {
      var flankX = sideS * 23.8;
      var flankSlabGeo = createFlatTiledGroundGeometry(18.0, 36.0, 16, 32, flankX, -2.0, 1.50);
      var flankSlab = new THREE.Mesh(flankSlabGeo, MAT.streetBasaltCobble);
      flankSlab.position.set(flankX, -0.14, -2.0);
      flankSlab.receiveShadow = true;
      scene.add(flankSlab);
    }

    // 遠景谷底ベース面（切石ブロック流用を廃止しマット植生マテリアルへ統一）
    var outerValleyGround = new THREE.Mesh(new THREE.CircleGeometry(135, 48), MAT.distantHillFoliage);
    outerValleyGround.rotation.x = -Math.PI * 0.5;
    outerValleyGround.position.y = -0.38;
    scene.add(outerValleyGround);

    // 広場外周＆向かい歩道縁石の面取り石列 (InstancedMesh: 計142個)
    var curbStoneGeo = createBeveledSlabGeometry(0.68, 0.22, 0.32, 0.05, 0.025, 1.6);
    var curbInst = new THREE.InstancedMesh(curbStoneGeo, MAT.instCurbGranite, 150);
    curbInst.castShadow = true;
    curbInst.receiveShadow = true;
    var cIdx = 0;

    function pushCurb(cx, cy, cz, ry, seed) {
      if (cIdx >= 150) return;
      dummy.position.set(cx, cy, cz);
      dummy.rotation.set(0, ry + (seededRand(seed) - 0.5) * 0.024, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      curbInst.setMatrixAt(cIdx, dummy.matrix);
      var sh = 0.92 + seededRand(seed + 19) * 0.14;
      tempColor.setRGB(sh, sh * 0.99, sh * 0.97);
      curbInst.setColorAt(cIdx, tempColor);
      cIdx++;
    }

    for (var ci = 0; ci < 38; ci++) pushCurb(-12.95 + ci * 0.70, 0.01, -7.66, 0, 200 + ci);
    for (var cj = 0; cj < 24; cj++) {
      pushCurb(-13.2, 0.01, -7.2 + cj * 0.66, Math.PI * 0.5, 300 + cj);
      pushCurb(13.2, 0.01, -7.2 + cj * 0.66, Math.PI * 0.5, 400 + cj);
    }
    for (var ck = 0; ck < 56; ck++) pushCurb(-19.25 + ck * 0.70, -0.02, -14.0, 0, 500 + ck);
    curbInst.count = cIdx;
    curbInst.instanceMatrix.needsUpdate = true;
    if (curbInst.instanceColor) curbInst.instanceColor.needsUpdate = true;
    scene.add(curbInst);

    // -----------------------------------------------------------------------
    // 2.2 【建築的大面積陰影】ピロティ下・パン屋オーニング下・路地奥・壁入隅の締まった暗部（明度8〜14%）
    // -----------------------------------------------------------------------
    // 2階カフェテラス直下の1階ピロティ空間 (x = 0.8〜5.0, z = -4.3〜-0.9)
    addRectAO(scene, 2.95, 0.008, -2.62, 5.1, 4.2, 0, true);
    // ピロティ背面の石造陰影壁（2階カフェ1階部分を閉じることでピロティ下に本物の建築暗部を創出）
    var pilotiBackWall = new THREE.Mesh(createBeveledSlabGeometry(4.35, 4.45, 0.42, 0.05, 0.02, 1.8), MAT.townSageStone);
    pilotiBackWall.position.set(2.90, 2.22, -4.34);
    pilotiBackWall.castShadow = true;
    pilotiBackWall.receiveShadow = true;
    scene.add(pilotiBackWall);
    addRectAO(scene, 2.90, 0.009, -4.05, 4.7, 1.25, 0, true);

    // パン屋曲面オーニング直下 (x = -7.9〜-3.1, z = -3.6〜-2.1)
    addRectAO(scene, -5.50, 0.008, -2.85, 5.4, 2.05, 0, true);

    // パン屋左脇の石アーチ路地奥 (x = -9.6, z = -6.1 以奥)
    addRectAO(scene, -9.60, 0.008, -6.95, 3.6, 3.2, 0, true);

    // -----------------------------------------------------------------------
    // 2.3 有機輪郭48頂点の水たまり5箇所（鏡面反射は水たまりのみが担う）＋ 濡れ縁 ＋ 波紋リング
    // -----------------------------------------------------------------------
    var puddleSpecs = [
      { x: -2.0, y: 0.0, z: 2.3, r: 1.14, sx: 1.16, sz: 0.86, rot: 0.28, seed: 11 },
      { x: 2.8, y: 0.0, z: 0.9, r: 1.28, sx: 1.22, sz: 0.84, rot: -0.36, seed: 23 },
      { x: 5.5, y: 0.0, z: 1.1, r: 0.96, sx: 1.14, sz: 0.88, rot: 0.19, seed: 37 },
      { x: -4.2, y: -0.14, z: -10.3, r: 1.40, sx: 1.32, sz: 0.78, rot: 0.12, seed: 53 },
      { x: 4.9, y: -0.14, z: -11.1, r: 1.26, sx: 1.26, sz: 0.82, rot: -0.22, seed: 71 }
    ];

    for (var pi = 0; pi < puddleSpecs.length; pi++) {
      var ps = puddleSpecs[pi];
      var haloGeo = Models.createOrganicPuddleGeometry(ps.r, ps.seed, null);
      var haloMesh = new THREE.Mesh(haloGeo, MAT.puddleWetHalo);
      haloMesh.position.set(ps.x, ps.y + 0.011, ps.z);
      haloMesh.scale.set(ps.sx * 1.24, 1, ps.sz * 1.24);
      haloMesh.rotation.y = ps.rot;
      scene.add(haloMesh);

      var waterGeo = Models.createOrganicPuddleGeometry(ps.r, ps.seed, 1.8);
      var waterMesh = new THREE.Mesh(waterGeo, MAT.rainWaterPuddle);
      waterMesh.position.set(ps.x, ps.y + 0.015, ps.z);
      waterMesh.scale.set(ps.sx, 1, ps.sz);
      waterMesh.rotation.y = ps.rot;
      scene.add(waterMesh);
    }

    var rippleRingGeo = new THREE.RingGeometry(0.08, 0.105, 24);
    rippleRingGeo.rotateX(-Math.PI * 0.5);
    var puddleRipples = [];
    for (var pri = 0; pri < 9; pri++) {
      var pTarget = puddleSpecs[pri % puddleSpecs.length];
      var rMat = MAT.puddleRippleRing.clone();
      var rMesh = new THREE.Mesh(rippleRingGeo, rMat);
      var offA = pri * 2.1;
      var offR = (pri % 3) * 0.22;
      rMesh.position.set(
        pTarget.x + Math.cos(offA) * offR * pTarget.r,
        pTarget.y + 0.018,
        pTarget.z + Math.sin(offA) * offR * pTarget.r * 0.7
      );
      rMesh.visible = false;
      scene.add(rMesh);
      puddleRipples.push({
        mesh: rMesh,
        mat: rMat,
        phase: (pri / 9) * 1.35,
        period: 1.15 + (pri % 3) * 0.22
      });
    }

    // -----------------------------------------------------------------------
    // 2.4 第1段階エリア：パン屋建築 ＋ 店内カウンター奥のパン職人（環境キャラクター）＋ ソフト湯気
    // -----------------------------------------------------------------------
    var bakeryGroup = new THREE.Group();
    bakeryGroup.position.set(-5.5, 0, -5.0);
    scene.add(bakeryGroup);

    addRectAO(bakeryGroup, 0, 0.010, -0.10, 5.9, 3.9, 0, true);

    var pierLeft = new THREE.Mesh(createBeveledSlabGeometry(0.78, 2.50, 3.25, 0.06, 0.03, 1.6), MAT.bakeryBrickWall);
    pierLeft.position.set(-2.21, 1.25, -0.18);
    pierLeft.castShadow = true;
    pierLeft.receiveShadow = true;
    bakeryGroup.add(pierLeft);

    var pierRight = new THREE.Mesh(createBeveledSlabGeometry(0.78, 2.50, 3.25, 0.06, 0.03, 1.6), MAT.bakeryBrickWall);
    pierRight.position.set(2.21, 1.25, -0.18);
    pierRight.castShadow = true;
    pierRight.receiveShadow = true;
    bakeryGroup.add(pierRight);

    // パン職人がカウンター奥(worldZ = -4.25 => localZ = +0.75)に立てる深い店舗アルコーブ奥壁 (前面が localZ = +0.02)
    var alcoveRearCore = new THREE.Mesh(createBeveledSlabGeometry(3.72, 2.50, 1.60, 0.05, 0.02, 1.6), MAT.bakeryBrickWall);
    alcoveRearCore.position.set(0, 1.25, -0.78);
    alcoveRearCore.castShadow = true;
    alcoveRearCore.receiveShadow = true;
    bakeryGroup.add(alcoveRearCore);

    var alcoveFloor = new THREE.Mesh(createFlatTiledGroundGeometry(3.68, 1.48, 4, 2, -5.5, -4.2, 1.8), MAT.flagstoneSidewalk);
    alcoveFloor.position.set(0, 0.02, 0.76);
    bakeryGroup.add(alcoveFloor);

    var alcoveCeiling = new THREE.Mesh(createBeveledSlabGeometry(3.68, 0.08, 1.46, 0.02, 0.01, 1.4), MAT.darkTimberFrame);
    alcoveCeiling.position.set(0, 2.43, 0.76);
    bakeryGroup.add(alcoveCeiling);

    var pendantShade = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.14, 16), MAT.warmBrassMetal);
    pendantShade.position.set(0.25, 2.22, 0.85);
    bakeryGroup.add(pendantShade);
    var pendantBulb = new THREE.Mesh(new THREE.SphereGeometry(0.065, 12, 10), MAT.lanternBulbGlow);
    pendantBulb.position.set(0.25, 2.13, 0.85);
    bakeryGroup.add(pendantBulb);

    // 店内奥の煉瓦アーチ暖炉オーブン
    var ovenArchRing = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.15, 12, 24, Math.PI), MAT.bakeryBrickWall);
    ovenArchRing.position.set(0.35, 1.26, 0.06);
    bakeryGroup.add(ovenArchRing);

    var ovenGlowHearth = new THREE.Mesh(new THREE.CircleGeometry(0.76, 24, 0, Math.PI), MAT.bakeryOvenGlow);
    ovenGlowHearth.position.set(0.35, 1.26, 0.08);
    bakeryGroup.add(ovenGlowHearth);

    var ovenSill = new THREE.Mesh(createBeveledSlabGeometry(1.95, 0.14, 0.24, 0.03, 0.015, 1.2), MAT.terraceGranite);
    ovenSill.position.set(0.35, 1.20, 0.12);
    bakeryGroup.add(ovenSill);

    // 【店内パン職人】worldX = -5.75, y = 0, worldZ = -4.25（adults配列外・視線判定完全非干渉）
    var bakeryChefRig = Models.buildBakeryChef(MAT);
    bakeryChefRig.root.position.set(-5.75, 0.02, -4.25);
    scene.add(bakeryChefRig.root);

    // 2階レンガファサード壁 ＆ 隅石 ＆ コーニス ＆ 棟瓦付き寄棟屋根
    var upperFacade = new THREE.Mesh(createBeveledSlabGeometry(5.20, 2.10, 3.26, 0.08, 0.04, 1.6), MAT.bakeryBrickWall);
    upperFacade.position.set(0, 3.50, -0.18);
    upperFacade.castShadow = true;
    upperFacade.receiveShadow = true;
    bakeryGroup.add(upperFacade);

    for (var qi = 0; qi < 6; qi++) {
      var qLong = (qi & 1) === 0;
      var qW = qLong ? 0.38 : 0.24;
      var qGeo = createBeveledSlabGeometry(qW, 0.58, 0.32, 0.03, 0.015, 1.4);
      for (var qs = -1; qs <= 1; qs += 2) {
        var quoin = new THREE.Mesh(qGeo, MAT.terraceGranite);
        quoin.position.set(qs * (2.60 - qW * 0.45), 0.42 + qi * 0.68, 1.34);
        quoin.castShadow = true;
        bakeryGroup.add(quoin);
      }
    }

    var midCornice = new THREE.Mesh(createBeveledSlabGeometry(5.42, 0.16, 3.44, 0.04, 0.02, 1.6), MAT.terraceGranite);
    midCornice.position.set(0, 2.50, -0.16);
    midCornice.castShadow = true;
    bakeryGroup.add(midCornice);

    var eaveCornice = new THREE.Mesh(createBeveledSlabGeometry(5.56, 0.24, 3.58, 0.05, 0.03, 1.6), MAT.terraceGranite);
    eaveCornice.position.set(0, 4.58, -0.16);
    eaveCornice.castShadow = true;
    bakeryGroup.add(eaveCornice);

    var bakeryTiledRoof = new THREE.Mesh(
      Models.createPitchedRoofGeometry(5.72, 1.48, 3.72, 0.36, 0.88, 1.5),
      MAT.townTerracottaRoof
    );
    bakeryTiledRoof.position.set(0, 4.68, -0.16);
    bakeryTiledRoof.castShadow = true;
    bakeryTiledRoof.receiveShadow = true;
    bakeryGroup.add(bakeryTiledRoof);
    Models.addRoofTrimAndBargeboards(bakeryGroup, 5.72, 1.48, 3.72, 0.36, 0.88, 4.68, MAT.townTerracottaRoof, MAT.terraceGranite);

    var bakeryChimney = new THREE.Mesh(createBeveledSlabGeometry(0.56, 1.35, 0.56, 0.04, 0.02, 1.4), MAT.bakeryBrickWall);
    bakeryChimney.position.set(-1.65, 5.85, -0.55);
    bakeryChimney.castShadow = true;
    bakeryGroup.add(bakeryChimney);
    var chimneyCap = new THREE.Mesh(createBeveledSlabGeometry(0.68, 0.10, 0.68, 0.03, 0.015, 1.2), MAT.terraceGranite);
    chimneyCap.position.set(-1.65, 6.54, -0.55);
    bakeryGroup.add(chimneyCap);
    var chimneyPot = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.30, 12), MAT.townTerracottaRoof);
    chimneyPot.position.set(-1.65, 6.72, -0.55);
    bakeryGroup.add(chimneyPot);

    // パン屋2階の彫り込みアーチ窓2箇所（立体4辺石枠の奥にガラス面を凹ませ、ルーバー鎧戸を配置）
    var bakeryLouverGeo = Models.createLouveredShutterGeometry();
    for (var bwi = -1; bwi <= 1; bwi += 2) {
      var winGrp = new THREE.Group();
      winGrp.position.set(bwi * 1.18, 3.50, 1.46);

      // 4辺立体石枠（上まぐさ・突出窓台・左右縦枠）
      var jambGeo = createBeveledSlabGeometry(0.13, 1.16, 0.16, 0.02, 0.01, 1.2);
      for (var js = -1; js <= 1; js += 2) {
        var jamb = new THREE.Mesh(jambGeo, MAT.terraceGranite);
        jamb.position.set(js * 0.40, 0, 0.06);
        winGrp.add(jamb);
      }
      var sillM = new THREE.Mesh(createBeveledSlabGeometry(1.04, 0.10, 0.22, 0.02, 0.01, 1.2), MAT.terraceGranite);
      sillM.position.set(0, -0.58, 0.09);
      winGrp.add(sillM);
      var wArch = new THREE.Mesh(new THREE.TorusGeometry(0.40, 0.08, 10, 20, Math.PI), MAT.terraceGranite);
      wArch.position.set(0, 0.56, 0.06);
      winGrp.add(wArch);

      // 奥側に引っ込んだガラス面
      var wGlass = new THREE.Mesh(
        new THREE.PlaneGeometry(0.68, 1.06),
        bwi < 0 ? MAT.lanternBulbGlow : MAT.wroughtIronDark
      );
      wGlass.position.set(0, 0.02, 0.01);
      winGrp.add(wGlass);

      var muntinV = new THREE.Mesh(createBeveledSlabGeometry(0.035, 1.08, 0.03, 0.005, 0.003, 0.5), MAT.darkTimberFrame);
      muntinV.position.set(0, 0.02, 0.03);
      winGrp.add(muntinV);
      var muntinH = new THREE.Mesh(createBeveledSlabGeometry(0.68, 0.035, 0.03, 0.005, 0.003, 0.5), MAT.darkTimberFrame);
      muntinH.position.set(0, 0.10, 0.03);
      winGrp.add(muntinH);

      for (var shS = -1; shS <= 1; shS += 2) {
        var shutter = new THREE.Mesh(bakeryLouverGeo, MAT.adultOliveWool);
        shutter.scale.set(0.34, 1.14, 0.045);
        shutter.position.set(shS * 0.64, 0.02, 0.10);
        shutter.rotation.y = shS * -0.20;
        shutter.castShadow = true;
        winGrp.add(shutter);
      }

      var fBox = new THREE.Mesh(createBeveledSlabGeometry(0.96, 0.17, 0.22, 0.02, 0.01, 0.8), MAT.townTerracottaRoof);
      fBox.position.set(0, -0.68, 0.13);
      fBox.castShadow = true;
      winGrp.add(fBox);

      bakeryGroup.add(winGrp);
    }

    // フロントカウンター（足元石台座付きで浮き感ゼロ）＆ パン職人が覗く中央サービス開口付き陳列棚
    var bakeryCounterPlinth = new THREE.Mesh(createBeveledSlabGeometry(3.84, 0.14, 0.64, 0.03, 0.015, 1.4), MAT.terraceGranite);
    bakeryCounterPlinth.position.set(0, 0.07, 1.28);
    bakeryCounterPlinth.castShadow = true;
    bakeryCounterPlinth.receiveShadow = true;
    bakeryGroup.add(bakeryCounterPlinth);

    var bakeryCounter = new THREE.Mesh(createBeveledSlabGeometry(3.76, 0.94, 0.58, 0.05, 0.025, 1.4), MAT.walnutWood);
    bakeryCounter.position.set(0, 0.56, 1.28);
    bakeryCounter.castShadow = true;
    bakeryCounter.receiveShadow = true;
    bakeryGroup.add(bakeryCounter);

    // 下段は通し棚、中・上段は左右陳列棚に分けて中央左のパン職人(-5.75, -4.25)と暖炉がガラス越しに明瞭に見える構成
    var bottomShelf = new THREE.Mesh(createBeveledSlabGeometry(3.52, 0.05, 0.32, 0.02, 0.008, 1.2), MAT.walnutWood);
    bottomShelf.position.set(0, 1.06, 1.24);
    bottomShelf.rotation.x = 0.10;
    bottomShelf.receiveShadow = true;
    bakeryGroup.add(bottomShelf);

    for (var shTier = 1; shTier < 3; shTier++) {
      var shelfL = new THREE.Mesh(createBeveledSlabGeometry(0.92, 0.045, 0.28, 0.018, 0.008, 1.2), MAT.walnutWood);
      shelfL.position.set(-1.30, 1.06 + shTier * 0.31, 1.22 - shTier * 0.13);
      shelfL.rotation.x = 0.10;
      bakeryGroup.add(shelfL);

      var shelfR = new THREE.Mesh(createBeveledSlabGeometry(1.42, 0.045, 0.28, 0.018, 0.008, 1.2), MAT.walnutWood);
      shelfR.position.set(1.05, 1.06 + shTier * 0.31, 1.22 - shTier * 0.13);
      shelfR.rotation.x = 0.10;
      bakeryGroup.add(shelfR);
    }

    var bagInst = new THREE.InstancedMesh(gShared.baguette, MAT.instShowcaseBaguette, 24);
    bagInst.castShadow = true;
    for (var bi2 = 0; bi2 < 24; bi2++) {
      var bTier = bi2 < 12 ? 0 : 2;
      var bSlot = bi2 % 12;
      var bagLocalX = bTier === 0
        ? (-1.52 + bSlot * 0.275)
        : (bSlot < 4 ? (-1.62 + bSlot * 0.22) : (0.46 + (bSlot - 4) * 0.17));
      dummy.position.set(-5.5 + bagLocalX, 1.13 + bTier * 0.31, -5.0 + 1.22 - bTier * 0.13);
      dummy.rotation.set(0.18, 1.22 + (bSlot % 3) * 0.12, 0.06);
      var bSc = 0.78 + (bSlot % 2) * 0.10;
      dummy.scale.set(bSc, bSc, bSc);
      dummy.updateMatrix();
      bagInst.setMatrixAt(bi2, dummy.matrix);
    }
    bagInst.instanceMatrix.needsUpdate = true;
    scene.add(bagInst);

    var croInst = new THREE.InstancedMesh(gShared.croissant, MAT.instShowcaseCroissant, 12);
    croInst.castShadow = true;
    for (var cri2 = 0; cri2 < 12; cri2++) {
      var croLocalX = cri2 < 4 ? (-1.62 + cri2 * 0.22) : (0.46 + (cri2 - 4) * 0.17);
      dummy.position.set(-5.5 + croLocalX, 1.43, -5.0 + 1.09);
      dummy.rotation.set(0.15, (cri2 % 4) * 0.35 - 0.4, 0);
      dummy.scale.setScalar(0.86);
      dummy.updateMatrix();
      croInst.setMatrixAt(cri2, dummy.matrix);
    }
    croInst.instanceMatrix.needsUpdate = true;
    scene.add(croInst);

    for (var bki = -1; bki <= 1; bki += 2) {
      var trayBasket = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.25, 0.09, 18), MAT.rattanBasketMat);
      trayBasket.position.set(bki * 1.12, 1.07, 1.36);
      bakeryGroup.add(trayBasket);
    }
    var bouleInst = new THREE.InstancedMesh(gShared.boule, MAT.instShowcaseBoule, 8);
    bouleInst.castShadow = true;
    for (var bli2 = 0; bli2 < 8; bli2++) {
      var bSide = bli2 < 4 ? -1.12 : 1.12;
      var bAng = (bli2 % 4) * (Math.PI * 0.5) + 0.35;
      dummy.position.set(-5.5 + bSide + Math.cos(bAng) * 0.12, 1.10, -5.0 + 1.36 + Math.sin(bAng) * 0.10);
      dummy.rotation.set(0, bAng, 0);
      dummy.scale.setScalar(0.92);
      dummy.updateMatrix();
      bouleInst.setMatrixAt(bli2, dummy.matrix);
    }
    bouleInst.instanceMatrix.needsUpdate = true;
    scene.add(bouleInst);

    // ショーケース透明ガラス（斜めハイライト筋＆枠際曇り入り）
    var glassCase = new THREE.Mesh(new THREE.PlaneGeometry(3.62, 1.36), MAT.showcaseGlass);
    glassCase.position.set(0, 1.72, 1.48);
    bakeryGroup.add(glassCase);

    var frameTop = new THREE.Mesh(createBeveledSlabGeometry(3.72, 0.07, 0.08, 0.015, 0.008, 1.2), MAT.darkTimberFrame);
    frameTop.position.set(0, 2.40, 1.48);
    bakeryGroup.add(frameTop);
    var frameBot = new THREE.Mesh(createBeveledSlabGeometry(3.72, 0.06, 0.08, 0.015, 0.008, 1.2), MAT.darkTimberFrame);
    frameBot.position.set(0, 1.04, 1.48);
    bakeryGroup.add(frameBot);
    var mullionXs = [-1.81, -0.60, 0.60, 1.81];
    for (var mxi = 0; mxi < mullionXs.length; mxi++) {
      var mul = new THREE.Mesh(createBeveledSlabGeometry(0.055, 1.38, 0.07, 0.01, 0.005, 1.0), MAT.darkTimberFrame);
      mul.position.set(mullionXs[mxi], 1.72, 1.48);
      bakeryGroup.add(mul);
    }

    var pickupBoard = new THREE.Mesh(createBeveledSlabGeometry(0.78, 0.05, 0.48, 0.06, 0.015, 0.8), MAT.darkTimberFrame);
    pickupBoard.position.set(0.20, 1.05, 1.62);
    bakeryGroup.add(pickupBoard);
    var pickupBrassRim = new THREE.Mesh(createBeveledSlabGeometry(0.82, 0.032, 0.52, 0.065, 0.01, 0.8), MAT.warmBrassMetal);
    pickupBrassRim.position.set(0.20, 1.062, 1.62);
    bakeryGroup.add(pickupBrassRim);

    var counterTargetBread = Models.buildBreadLootProp(MAT, false);
    counterTargetBread.position.set(-5.30, 1.10, -3.38);
    scene.add(counterTargetBread);

    var awningCanopy = new THREE.Mesh(Models.createCurvedAwningCanopyGeometry(4.76, 1.28, 0.28), MAT.bakeryStripedAwning);
    awningCanopy.position.set(0, 2.72, 1.46);
    awningCanopy.castShadow = true;
    awningCanopy.receiveShadow = true;
    bakeryGroup.add(awningCanopy);

    var awningValance = new THREE.Mesh(Models.createScallopedValanceGeometry(4.76, 0.20, 9), MAT.bakeryStripedAwning);
    awningValance.position.set(0, 2.44, 2.73);
    awningValance.castShadow = true;
    bakeryGroup.add(awningValance);

    for (var brS = -1; brS <= 1; brS += 2) {
      var brCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(brS * 2.28, 1.92, 1.48),
        new THREE.Vector3(brS * 2.28, 2.24, 2.10),
        new THREE.Vector3(brS * 2.28, 2.43, 2.68)
      ]);
      var armBracket = new THREE.Mesh(new THREE.TubeGeometry(brCurve, 14, 0.022, 8, false), MAT.wroughtIronDark);
      armBracket.castShadow = true;
      bakeryGroup.add(armBracket);

      var curlBracket = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.016, 8, 16), MAT.wroughtIronDark);
      curlBracket.rotation.y = Math.PI * 0.5;
      curlBracket.position.set(brS * 2.28, 1.90, 1.72);
      bakeryGroup.add(curlBracket);
    }

    // 【素の白球湯気を完全廃止】ソフト複ローブ透過湯気パフ（上昇 prog に応じ水平拡大・縦伸び・opacity = sin(prog*PI)*0.32）
    var steamPuffs = [];
    for (var si = 0; si < 5; si++) {
      var wisp = Models.createSteamWispUnit(MAT.steamPuffMat);
      wisp.group.position.set(-5.3 + (si - 2) * 0.18, 1.25 + si * 0.22, -3.35);
      scene.add(wisp.group);
      steamPuffs.push({
        group: wisp.group,
        mat: wisp.mat,
        phase: si * 0.36,
        baseX: -5.3 + (si - 2) * 0.16,
        baseZ: -3.35
      });
    }

    // 広場の鳩2羽 ＆ パン屑
    var pigeonGroup = new THREE.Group();
    pigeonGroup.position.set(-7.8, 0, -2.1);
    scene.add(pigeonGroup);
    addDiscAO(pigeonGroup, 0, 0.011, 0, 0.34, 0.34);
    var pigeonLead = Models.buildDetailedPigeon(MAT, 1.0);
    pigeonGroup.add(pigeonLead);

    var pigeonMateGroup = new THREE.Group();
    pigeonMateGroup.position.set(-8.16, 0, -1.86);
    pigeonMateGroup.rotation.y = 0.75;
    scene.add(pigeonMateGroup);
    addDiscAO(pigeonMateGroup, 0, 0.011, 0, 0.32, 0.32);
    var pigeonMate = Models.buildDetailedPigeon(MAT, 0.94);
    pigeonMateGroup.add(pigeonMate);

    var crumbOffsets = [[-7.92, -1.95], [-7.98, -2.04], [-7.86, -1.88]];
    for (var cmi = 0; cmi < crumbOffsets.length; cmi++) {
      var crumb = new THREE.Mesh(createCapsuleLatheGeometry(0.014, 0.011, 0.012, 8, 2), MAT.bakedBreadCrust);
      crumb.position.set(crumbOffsets[cmi][0], 0.014, crumbOffsets[cmi][1]);
      scene.add(crumb);
    }

    // -----------------------------------------------------------------------
    // 2.5 第2段階エリア：釉薬陶製傘立てと8本骨ゴア置き傘
    // -----------------------------------------------------------------------
    var umbrellaStandGroup = new THREE.Group();
    umbrellaStandGroup.position.set(0.4, 0, -2.4);
    scene.add(umbrellaStandGroup);
    addDiscAO(umbrellaStandGroup, 0, 0.012, 0, 1.12, 1.12);

    var standBody = new THREE.Mesh(Models.createCeramicStandGeometry(), MAT.ceramicUmbrellaStand);
    standBody.castShadow = true;
    standBody.receiveShadow = true;
    umbrellaStandGroup.add(standBody);

    var standBrassRim = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.024, 14, 28), MAT.warmBrassMetal);
    standBrassRim.rotation.x = Math.PI * 0.5;
    standBrassRim.position.y = 0.83;
    umbrellaStandGroup.add(standBrassRim);

    var standLowerBand = new THREE.Mesh(new THREE.TorusGeometry(0.365, 0.016, 10, 26), MAT.warmBrassMetal);
    standLowerBand.rotation.x = Math.PI * 0.5;
    standLowerBand.position.y = 0.24;
    umbrellaStandGroup.add(standLowerBand);

    var residentStandMats = [MAT.umbrellaNavyCanopy, MAT.umbrellaOliveCanopy, MAT.umbrellaMustardCanopy];
    for (var ui = 0; ui < residentStandMats.length; ui++) {
      var uProp = Models.buildUmbrellaProp(MAT, residentStandMats[ui], false, false);
      var uAng = (ui / 3) * Math.PI * 1.4 - 0.9;
      uProp.position.set(Math.cos(uAng) * 0.11, 0.14, Math.sin(uAng) * 0.11);
      uProp.rotation.set(Math.sin(uAng) * 0.16, uAng, -Math.cos(uAng) * 0.16);
      umbrellaStandGroup.add(uProp);
    }

    var standTargetCrimsonUmbrella = Models.buildUmbrellaProp(MAT, MAT.protagonistCoralCloth, false, false);
    standTargetCrimsonUmbrella.position.set(0.08, 0.18, 0.09);
    standTargetCrimsonUmbrella.rotation.set(0.18, 0.5, -0.14);
    umbrellaStandGroup.add(standTargetCrimsonUmbrella);

    var standLeftBehindShabbyUmbrella = Models.buildUmbrellaProp(MAT, MAT.shabbyGreyUmbrellaCloth, false, true);
    standLeftBehindShabbyUmbrella.position.set(0.08, 0.12, 0.09);
    standLeftBehindShabbyUmbrella.rotation.set(0.28, 0.4, -0.24);
    standLeftBehindShabbyUmbrella.visible = false;
    umbrellaStandGroup.add(standLeftBehindShabbyUmbrella);

    // -----------------------------------------------------------------------
    // 2.6 第3段階＆蓄積エリア：エレベーター塔 ＋ 2階カフェテラス（白磁大皿＋真鍮傘ラック）
    // -----------------------------------------------------------------------
    var towerGroup = new THREE.Group();
    towerGroup.position.set(6.2, 0, -2.6);
    scene.add(towerGroup);
    addRectAO(towerGroup, 0, 0.011, 0, 3.3, 2.7, 0, true);

    var shaftBackWall = new THREE.Mesh(createBeveledSlabGeometry(2.5, 7.6, 0.36, 0.08, 0.03, 1.6), MAT.bakeryBrickWall);
    shaftBackWall.position.set(0, 3.8, -1.12);
    shaftBackWall.castShadow = true;
    shaftBackWall.receiveShadow = true;
    towerGroup.add(shaftBackWall);

    var pillarOffsets = [[-1.12, -0.95], [1.12, -0.95], [-1.12, 0.95], [1.12, 0.95]];
    for (var fi = 0; fi < pillarOffsets.length; fi++) {
      var ironPost = new THREE.Mesh(createBeveledSlabGeometry(0.16, 7.6, 0.16, 0.03, 0.015, 1.2), MAT.wroughtIronDark);
      ironPost.position.set(pillarOffsets[fi][0], 3.8, pillarOffsets[fi][1]);
      ironPost.castShadow = true;
      towerGroup.add(ironPost);
    }

    var braceBayYs = [1.3, 3.5, 5.8];
    var braceRodGeo = new THREE.CylinderGeometry(0.018, 0.018, 2.55, 8);
    for (var byi = 0; byi < braceBayYs.length; byi++) {
      for (var bSide2 = -1; bSide2 <= 1; bSide2 += 2) {
        if (bSide2 === -1 && byi === 2) continue;
        for (var diagS = -1; diagS <= 1; diagS += 2) {
          var xRod = new THREE.Mesh(braceRodGeo, MAT.wroughtIronDark);
          xRod.position.set(bSide2 * 1.12, braceBayYs[byi], 0);
          xRod.rotation.x = diagS * 0.68;
          towerGroup.add(xRod);
        }
        var hBeam = new THREE.Mesh(createBeveledSlabGeometry(0.10, 0.10, 1.92, 0.015, 0.008, 1.0), MAT.wroughtIronDark);
        hBeam.position.set(bSide2 * 1.12, braceBayYs[byi] + 1.1, 0);
        towerGroup.add(hBeam);
      }
    }

    var frontHeaderBeam = new THREE.Mesh(createBeveledSlabGeometry(2.38, 0.18, 0.16, 0.03, 0.015, 1.2), MAT.wroughtIronDark);
    frontHeaderBeam.position.set(0, 2.58, 0.95);
    towerGroup.add(frontHeaderBeam);
    var frontIronArch = new THREE.Mesh(new THREE.TorusGeometry(1.06, 0.035, 10, 24, Math.PI), MAT.wroughtIronDark);
    frontIronArch.position.set(0, 1.52, 0.95);
    towerGroup.add(frontIronArch);

    var shaftSideGlassL = new THREE.Mesh(new THREE.PlaneGeometry(1.76, 7.15), MAT.showcaseGlass);
    shaftSideGlassL.rotation.y = -Math.PI * 0.5;
    shaftSideGlassL.position.set(-1.08, 3.7, 0);
    towerGroup.add(shaftSideGlassL);

    var shaftSideGlassR = new THREE.Mesh(new THREE.PlaneGeometry(1.76, 7.15), MAT.showcaseGlass);
    shaftSideGlassR.rotation.y = Math.PI * 0.5;
    shaftSideGlassR.position.set(1.08, 3.7, 0);
    towerGroup.add(shaftSideGlassR);

    var shaftCrown = new THREE.Mesh(createBeveledSlabGeometry(2.75, 0.36, 2.35, 0.08, 0.04, 1.4), MAT.wroughtIronDark);
    shaftCrown.position.set(0, 7.62, 0);
    shaftCrown.castShadow = true;
    towerGroup.add(shaftCrown);

    var pulleyBracketL = new THREE.Mesh(createBeveledSlabGeometry(0.10, 0.62, 0.34, 0.02, 0.01, 0.8), MAT.wroughtIronDark);
    pulleyBracketL.position.set(-0.22, 8.05, 0);
    towerGroup.add(pulleyBracketL);
    var pulleyBracketR = new THREE.Mesh(createBeveledSlabGeometry(0.10, 0.62, 0.34, 0.02, 0.01, 0.8), MAT.wroughtIronDark);
    pulleyBracketR.position.set(0.22, 8.05, 0);
    towerGroup.add(pulleyBracketR);

    var elevatorPulleyWheel = new THREE.Group();
    elevatorPulleyWheel.position.set(0, 8.12, 0);
    towerGroup.add(elevatorPulleyWheel);

    var pulleyRim = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.036, 12, 26), MAT.wroughtIronDark);
    pulleyRim.rotation.y = Math.PI * 0.5;
    pulleyRim.castShadow = true;
    elevatorPulleyWheel.add(pulleyRim);

    var pulleyHub = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.16, 14), MAT.warmBrassMetal);
    pulleyHub.rotation.z = Math.PI * 0.5;
    elevatorPulleyWheel.add(pulleyHub);

    for (var psi = 0; psi < 6; psi++) {
      var pSpoke = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.72, 8), MAT.wroughtIronDark);
      pSpoke.rotation.x = (psi / 6) * Math.PI;
      elevatorPulleyWheel.add(pSpoke);
    }

    var hoistCableGeo = new THREE.CylinderGeometry(0.012, 0.012, 1.0, 8);
    var hoistCableL = new THREE.Mesh(hoistCableGeo, MAT.wroughtIronDark);
    var hoistCableR = new THREE.Mesh(hoistCableGeo, MAT.wroughtIronDark);
    towerGroup.add(hoistCableL);
    towerGroup.add(hoistCableR);

    var elevatorCab = new THREE.Group();
    elevatorCab.position.set(0, 0.08, 0);
    towerGroup.add(elevatorCab);

    var cabFloor = new THREE.Mesh(createBeveledSlabGeometry(2.12, 0.14, 1.82, 0.05, 0.02, 1.2), MAT.walnutWood);
    cabFloor.receiveShadow = true;
    elevatorCab.add(cabFloor);

    var cabWainscotBack = new THREE.Mesh(createBeveledSlabGeometry(2.04, 1.05, 0.06, 0.02, 0.01, 1.2), MAT.walnutWood);
    cabWainscotBack.position.set(0, 0.58, -0.84);
    elevatorCab.add(cabWainscotBack);
    for (var cwS = -1; cwS <= 1; cwS += 2) {
      var cabWainscotSide = new THREE.Mesh(createBeveledSlabGeometry(0.06, 1.05, 1.66, 0.02, 0.01, 1.2), MAT.walnutWood);
      cabWainscotSide.position.set(cwS * 1.00, 0.58, 0);
      elevatorCab.add(cabWainscotSide);
    }

    var cabRoof = new THREE.Mesh(createBeveledSlabGeometry(2.14, 0.14, 1.84, 0.05, 0.02, 1.2), MAT.wroughtIronDark);
    cabRoof.position.y = 2.42;
    cabRoof.castShadow = true;
    elevatorCab.add(cabRoof);

    var cabBrassDome = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), MAT.warmBrassMetal);
    cabBrassDome.rotation.x = Math.PI;
    cabBrassDome.position.set(0, 2.35, 0);
    elevatorCab.add(cabBrassDome);
    var cabDomeBulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 8), MAT.lanternBulbGlow);
    cabDomeBulb.position.set(0, 2.30, 0);
    elevatorCab.add(cabDomeBulb);

    var doorLeftMesh = new THREE.Mesh(createBeveledSlabGeometry(0.98, 2.26, 0.09, 0.03, 0.015, 1.2), MAT.elevatorBrushedSteel);
    doorLeftMesh.position.set(-0.92, 1.2, 0.88);
    doorLeftMesh.castShadow = true;
    doorLeftMesh.receiveShadow = true;
    elevatorCab.add(doorLeftMesh);

    var doorRightMesh = new THREE.Mesh(createBeveledSlabGeometry(0.98, 2.26, 0.09, 0.03, 0.015, 1.2), MAT.elevatorBrushedSteel);
    doorRightMesh.position.set(0.92, 1.2, 0.88);
    doorRightMesh.castShadow = true;
    doorRightMesh.receiveShadow = true;
    elevatorCab.add(doorRightMesh);

    var buttonPanelGroup = new THREE.Group();
    buttonPanelGroup.position.set(0.92, 1.15, 0.52);
    elevatorCab.add(buttonPanelGroup);

    var buttonBezel = new THREE.Mesh(createBeveledSlabGeometry(0.24, 0.34, 0.08, 0.05, 0.02, 0.5), MAT.warmBrassMetal);
    buttonBezel.rotation.y = -Math.PI * 0.38;
    buttonPanelGroup.add(buttonBezel);

    var closeButtonCapMesh = new THREE.Mesh(createCapsuleLatheGeometry(0.075, 0.068, 0.06, 22, 5), MAT.elevatorCloseButtonCap);
    closeButtonCapMesh.rotation.z = Math.PI * 0.5;
    closeButtonCapMesh.rotation.y = -Math.PI * 0.38 + Math.PI * 0.5;
    closeButtonCapMesh.position.set(-0.04, 0, 0.02);
    buttonPanelGroup.add(closeButtonCapMesh);

    // 2階カフェテラス (y = 4.55)
    var terraceGroup = new THREE.Group();
    terraceGroup.position.set(3.5, 4.55, -2.6);
    scene.add(terraceGroup);

    var terraceDeck = new THREE.Mesh(createBeveledSlabGeometry(4.4, 0.32, 3.6, 0.14, 0.05, 1.8), MAT.flagstoneSidewalk);
    terraceDeck.position.set(-0.6, -0.16, 0);
    terraceDeck.castShadow = true;
    terraceDeck.receiveShadow = true;
    terraceGroup.add(terraceDeck);

    var terraceColCoords = [[1.05, -1.05], [1.05, -4.15], [4.65, -4.15]];
    for (var tpi = 0; tpi < terraceColCoords.length; tpi++) {
      var tcx = terraceColCoords[tpi][0];
      var tcz = terraceColCoords[tpi][1];
      var supCol = new THREE.Mesh(Models.createClassicalColumnGeometry(4.39, 0.27), MAT.terraceGranite);
      supCol.position.set(tcx, 0, tcz);
      supCol.castShadow = true;
      supCol.receiveShadow = true;
      scene.add(supCol);
      addDiscAO(scene, tcx, 0.012, tcz, 1.25, 1.25);
    }

    var cafeBackWall = new THREE.Mesh(createBeveledSlabGeometry(4.40, 2.60, 0.32, 0.06, 0.03, 1.8), MAT.townLimestoneWall);
    cafeBackWall.position.set(-0.60, 1.30, -1.74);
    cafeBackWall.castShadow = true;
    cafeBackWall.receiveShadow = true;
    terraceGroup.add(cafeBackWall);

    var cafeBackCap = new THREE.Mesh(createBeveledSlabGeometry(4.56, 0.16, 0.44, 0.04, 0.02, 1.6), MAT.terraceGranite);
    cafeBackCap.position.set(-0.60, 2.64, -1.74);
    cafeBackCap.castShadow = true;
    terraceGroup.add(cafeBackCap);

    var cafeDoorSurround = new THREE.Mesh(createBeveledSlabGeometry(1.18, 1.68, 0.10, 0.04, 0.015, 1.4), MAT.terraceGranite);
    cafeDoorSurround.position.set(-0.35, 0.84, -1.54);
    terraceGroup.add(cafeDoorSurround);
    var cafeDoorArch = new THREE.Mesh(new THREE.TorusGeometry(0.51, 0.09, 10, 22, Math.PI), MAT.terraceGranite);
    cafeDoorArch.position.set(-0.35, 1.66, -1.52);
    terraceGroup.add(cafeDoorArch);

    var cafeDoorWood = new THREE.Mesh(createBeveledSlabGeometry(0.92, 1.64, 0.06, 0.02, 0.01, 1.0), MAT.darkTimberFrame);
    cafeDoorWood.position.set(-0.35, 0.82, -1.49);
    terraceGroup.add(cafeDoorWood);
    var cafeDoorWarmGlass = new THREE.Mesh(createBeveledSlabGeometry(0.66, 0.90, 0.02, 0.01, 0.005, 0.8), MAT.lanternBulbGlow);
    cafeDoorWarmGlass.position.set(-0.35, 1.10, -1.455);
    terraceGroup.add(cafeDoorWarmGlass);

    var bracketArm = new THREE.Mesh(createBeveledSlabGeometry(0.06, 0.06, 0.28, 0.01, 0.005, 0.4), MAT.wroughtIronDark);
    bracketArm.position.set(0.62, 1.76, -1.46);
    terraceGroup.add(bracketArm);
    var bracketLantern = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.08, 0.22, 6), MAT.lanternBulbGlow);
    bracketLantern.position.set(0.62, 1.68, -1.34);
    terraceGroup.add(bracketLantern);
    var bracketCap = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.11, 6), MAT.wroughtIronDark);
    bracketCap.position.set(0.62, 1.83, -1.34);
    terraceGroup.add(bracketCap);

    var balusterGeo = createCapsuleLatheGeometry(0.052, 0.042, 0.56, 16, 4);
    var balusterInst = new THREE.InstancedMesh(balusterGeo, MAT.instBalusterGranite, 26);
    balusterInst.castShadow = true;
    var bCount = 0;
    for (var bx = 0; bx < 14 && bCount < 26; bx++) {
      dummy.position.set(1.05 + bx * 0.295, 4.91, -0.92);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      balusterInst.setMatrixAt(bCount++, dummy.matrix);
    }
    for (var bz = 0; bz < 11 && bCount < 26; bz++) {
      dummy.position.set(0.82, 4.91, -4.05 + bz * 0.29);
      dummy.updateMatrix();
      balusterInst.setMatrixAt(bCount++, dummy.matrix);
    }
    balusterInst.count = bCount;
    balusterInst.instanceMatrix.needsUpdate = true;
    scene.add(balusterInst);

    var terracePlinthFront = new THREE.Mesh(createBeveledSlabGeometry(4.26, 0.09, 0.18, 0.02, 0.01, 1.4), MAT.terraceGranite);
    terracePlinthFront.position.set(-0.52, 0.045, 1.68);
    terraceGroup.add(terracePlinthFront);
    var terraceRailFront = new THREE.Mesh(createBeveledSlabGeometry(4.28, 0.10, 0.20, 0.03, 0.015, 1.4), MAT.terraceGranite);
    terraceRailFront.position.set(-0.52, 0.71, 1.68);
    terraceRailFront.castShadow = true;
    terraceGroup.add(terraceRailFront);

    var terracePlinthSide = new THREE.Mesh(createBeveledSlabGeometry(0.18, 0.09, 3.36, 0.02, 0.01, 1.4), MAT.terraceGranite);
    terracePlinthSide.position.set(-2.68, 0.045, 0.04);
    terraceGroup.add(terracePlinthSide);
    var terraceRailSide = new THREE.Mesh(createBeveledSlabGeometry(0.20, 0.10, 3.38, 0.03, 0.015, 1.4), MAT.terraceGranite);
    terraceRailSide.position.set(-2.68, 0.71, 0.04);
    terraceRailSide.castShadow = true;
    terraceGroup.add(terraceRailSide);

    var newelCoords = [[-2.68, 1.68], [1.56, 1.68], [-2.68, -1.56]];
    for (var nwi = 0; nwi < newelCoords.length; nwi++) {
      var newel = new THREE.Mesh(createBeveledSlabGeometry(0.24, 0.80, 0.24, 0.03, 0.015, 1.0), MAT.terraceGranite);
      newel.position.set(newelCoords[nwi][0], 0.40, newelCoords[nwi][1]);
      newel.castShadow = true;
      terraceGroup.add(newel);
    }

    var terraceTableGroup = new THREE.Group();
    terraceTableGroup.position.set(-0.85, 0, 0.22);
    terraceGroup.add(terraceTableGroup);
    addDiscAO(terraceTableGroup, 0, 0.008, 0, 1.10, 1.10);

    var tTablePedestal = new THREE.Mesh(Models.createClassicalColumnGeometry(0.72, 0.13), MAT.wroughtIronDark);
    tTablePedestal.castShadow = true;
    terraceTableGroup.add(tTablePedestal);

    var tTableTop = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.64, 0.065, 32), MAT.walnutWood);
    tTableTop.position.y = 0.74;
    tTableTop.castShadow = true;
    tTableTop.receiveShadow = true;
    terraceTableGroup.add(tTableTop);

    var tTableBrassRim = new THREE.Mesh(new THREE.TorusGeometry(0.655, 0.014, 10, 32), MAT.warmBrassMetal);
    tTableBrassRim.rotation.x = Math.PI * 0.5;
    tTableBrassRim.position.y = 0.745;
    terraceTableGroup.add(tTableBrassRim);

    var platterPts = [
      new THREE.Vector2(0.001, 0),
      new THREE.Vector2(0.28, 0),
      new THREE.Vector2(0.38, 0.038),
      new THREE.Vector2(0.35, 0.044),
      new THREE.Vector2(0.26, 0.012),
      new THREE.Vector2(0.001, 0.012)
    ];
    var porcelainPlatter = new THREE.Mesh(new THREE.LatheGeometry(platterPts, 28), MAT.porcelainPlatterMat);
    porcelainPlatter.position.y = 0.773;
    porcelainPlatter.receiveShadow = true;
    terraceTableGroup.add(porcelainPlatter);

    var bistroChair = new THREE.Group();
    bistroChair.position.set(-1.68, 0, 0.36);
    bistroChair.rotation.y = 1.35;
    terraceGroup.add(bistroChair);
    addDiscAO(bistroChair, 0, 0.008, 0, 0.55, 0.55);

    var chairSeat = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.21, 0.032, 20), MAT.walnutWood);
    chairSeat.position.y = 0.45;
    chairSeat.castShadow = true;
    bistroChair.add(chairSeat);
    for (var cli = 0; cli < 4; cli++) {
      var ca = (cli / 4) * Math.PI * 2 + Math.PI * 0.25;
      var cLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.011, 0.45, 8), MAT.wroughtIronDark);
      cLeg.position.set(Math.cos(ca) * 0.16, 0.225, Math.sin(ca) * 0.16);
      cLeg.rotation.set(Math.sin(ca) * 0.08, 0, -Math.cos(ca) * 0.08);
      bistroChair.add(cLeg);
    }
    var chairBackLoop = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.015, 8, 20, Math.PI * 1.1), MAT.wroughtIronDark);
    chairBackLoop.position.set(0, 0.66, -0.18);
    chairBackLoop.rotation.x = -0.12;
    bistroChair.add(chairBackLoop);

    // テラス鉢植えオリーブ（専用樹皮 treeBarkMat + richSoil 使用）
    var olivePotGroup = new THREE.Group();
    olivePotGroup.position.set(-2.22, 0, -1.08);
    terraceGroup.add(olivePotGroup);
    addDiscAO(olivePotGroup, 0, 0.008, 0, 0.62, 0.62);
    var olivePot = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.17, 0.36, 18), MAT.townTerracottaRoof);
    olivePot.position.y = 0.18;
    olivePot.castShadow = true;
    olivePotGroup.add(olivePot);
    var oliveSoil = new THREE.Mesh(new THREE.CircleGeometry(0.22, 16), MAT.planterSoilDark);
    oliveSoil.rotation.x = -Math.PI * 0.5;
    oliveSoil.position.y = 0.362;
    olivePotGroup.add(oliveSoil);
    var oliveStem = new THREE.Mesh(createCapsuleLatheGeometry(0.032, 0.020, 0.52, 10, 3), MAT.treeBarkMat);
    oliveStem.position.y = 0.60;
    olivePotGroup.add(oliveStem);

    var terraceRackGroup = new THREE.Group();
    terraceRackGroup.position.set(-1.55, 0, -0.95);
    terraceGroup.add(terraceRackGroup);
    addDiscAO(terraceRackGroup, 0, 0.008, 0, 0.78, 0.78);

    var rackBaseRing = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.39, 0.08, 26), MAT.warmBrassMetal);
    rackBaseRing.position.y = 0.04;
    rackBaseRing.castShadow = true;
    terraceRackGroup.add(rackBaseRing);

    var rackUpperRing = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.024, 12, 26), MAT.warmBrassMetal);
    rackUpperRing.rotation.x = Math.PI * 0.5;
    rackUpperRing.position.y = 0.66;
    terraceRackGroup.add(rackUpperRing);

    for (var rpi = 0; rpi < 3; rpi++) {
      var rAng = (rpi / 3) * Math.PI * 2;
      var rPost = new THREE.Mesh(createCapsuleLatheGeometry(0.018, 0.018, 0.62, 10, 3), MAT.warmBrassMetal);
      rPost.position.set(Math.cos(rAng) * 0.32, 0.35, Math.sin(rAng) * 0.32);
      terraceRackGroup.add(rPost);
    }

    var bankedBreadGroup = new THREE.Group();
    bankedBreadGroup.position.set(0, 0.79, 0);
    terraceTableGroup.add(bankedBreadGroup);

    var bankedUmbrellaGroup = new THREE.Group();
    bankedUmbrellaGroup.position.set(0, 0.08, 0);
    terraceRackGroup.add(bankedUmbrellaGroup);

    // -----------------------------------------------------------------------
    // 2.7 物陰7箇所（論理座標・遮蔽半径完全維持 ＋ 生垣プランター4基の完全個別器・植栽デザイン）
    // -----------------------------------------------------------------------
    var coverSpots = [
      { id: 'cover_hedge_queue_back', kind: 'hedge', x: -3.5, z: 3.3, radius: 1.38, blockRadius: 0.92 },
      { id: 'cover_bakery_cart', kind: 'cart', x: -3.1, z: 0.9, radius: 1.42, blockRadius: 0.96 },
      { id: 'cover_arcade_pillar', kind: 'pillar', x: -3.2, z: -1.5, radius: 1.34, blockRadius: 0.76 },
      { id: 'cover_outer_hedge', kind: 'hedge', x: -8.3, z: 1.3, radius: 1.38, blockRadius: 0.92 },
      { id: 'cover_center_bench', kind: 'bench', x: -1.3, z: -0.3, radius: 1.42, blockRadius: 0.88 },
      { id: 'cover_plaza_hedge', kind: 'hedge', x: 1.0, z: 1.9, radius: 1.42, blockRadius: 0.95 },
      { id: 'cover_elevator_hedge', kind: 'hedge', x: 3.9, z: -0.7, radius: 1.40, blockRadius: 0.92 }
    ];

    var occluders = [
      { type: 'box', minX: -8.1, maxX: -2.9, minZ: -6.8, maxZ: -3.5 },
      { type: 'box', minX: 5.0, maxX: 7.4, minZ: -3.9, maxZ: -3.3 }
    ];

    // 4系統植栽インスタンス収集リスト
    var broadLeafItems = [];   // 系統A (上限520)
    var hedgeLeafItems = [];   // 系統B (上限240)
    var trailingIvyItems = []; // 系統C (上限56)
    var lavenderItems = [];    // 系統D-1 (上限42)
    var blossomItems = [];     // 系統D-2 (上限68)

    var coverRingMeshes = [];

    for (var csi = 0; csi < coverSpots.length; csi++) {
      var cs = coverSpots[csi];
      occluders.push({ type: 'circle', id: cs.id, x: cs.x, z: cs.z, blockRadius: cs.blockRadius });

      var safeRing = new THREE.Mesh(gShared.aoDisc, MAT.coverSafeGlow);
      safeRing.position.set(cs.x, 0.018, cs.z);
      safeRing.scale.set(cs.radius * 1.95, 1, cs.radius * 1.95);
      scene.add(safeRing);
      coverRingMeshes.push({ spot: cs, mesh: safeRing });

      if (cs.id === 'cover_hedge_queue_back') {
        // プランター1 (-3.5, 3.3): ライムストーン長角プランター ＋ 角丸台形ツゲ生垣 ＋ 赤ゼラニウム12房 ＋ 垂れアイビー14束
        addRectAO(scene, cs.x, 0.010, cs.z, 1.96, 1.64, 0, true);
        var pGrp1 = new THREE.Group();
        pGrp1.position.set(cs.x, 0, cs.z);
        var pl1 = new THREE.Mesh(createBeveledSlabGeometry(1.58, 0.10, 1.24, 0.05, 0.02, 1.4), MAT.terraceGranite);
        pl1.position.y = 0.05; pl1.castShadow = true; pl1.receiveShadow = true; pGrp1.add(pl1);
        var cb1 = new THREE.Mesh(createBeveledSlabGeometry(1.44, 0.26, 1.10, 0.04, 0.015, 1.4), MAT.townLimestoneWall);
        cb1.position.y = 0.23; cb1.castShadow = true; cb1.receiveShadow = true; pGrp1.add(cb1);
        var cp1 = new THREE.Mesh(createBeveledSlabGeometry(1.60, 0.08, 1.26, 0.05, 0.02, 1.4), MAT.terraceGranite);
        cp1.position.y = 0.40; cp1.castShadow = true; cp1.receiveShadow = true; pGrp1.add(cp1);
        var sb1 = new THREE.Mesh(createBeveledSlabGeometry(1.38, 0.04, 1.04, 0.03, 0.01, 1.0), MAT.planterSoilDark);
        sb1.position.y = 0.415; pGrp1.add(sb1);
        scene.add(pGrp1);

        // 角丸台形に刈り込んだツゲ生垣 (系統B: 58個)
        for (var h1 = 0; h1 < 58; h1++) {
          var lyr1 = Math.floor(h1 / 19.5); // 0, 1, 2
          var taper1 = 1.0 - lyr1 * 0.15;
          var u1 = ((h1 % 7) / 6 - 0.5) * 1.18 * taper1 + (seededRand(1100 + h1) - 0.5) * 0.12;
          var w1 = ((Math.floor((h1 % 20) / 7) - 1) * 0.34) * taper1 + (seededRand(1200 + h1) - 0.5) * 0.11;
          var y1 = 0.52 + lyr1 * 0.16 + seededRand(1300 + h1) * 0.06;
          var sc1 = 0.78 + seededRand(1400 + h1) * 0.28;
          var sh1 = clamp((y1 - 0.48) * 1.7 + (u1 + w1) * 0.18 + 0.12, 0.06, 0.98);
          hedgeLeafItems.push({ x: cs.x + u1, y: y1, z: cs.z + w1, sx: sc1 * 1.08, sy: sc1 * 0.86, sz: sc1, kind: 'boxwood', sun: sh1, seed: 1500 + h1 });
        }
        // 上縁の赤いゼラニウム花房 12房
        for (var g1 = 0; g1 < 12; g1++) {
          var ga1 = (g1 / 12) * Math.PI * 2 + 0.2;
          blossomItems.push({
            x: cs.x + Math.cos(ga1) * (0.46 + (g1 % 2) * 0.12),
            y: 0.92 + (g1 % 3) * 0.03,
            z: cs.z + Math.sin(ga1) * (0.30 + (g1 % 2) * 0.08),
            sc: 1.0 + (g1 % 3) * 0.16,
            col: 0xd9332a,
            seed: 1600 + g1
          });
        }
        // 角から垂れるアイビー 14束
        for (var iv1 = 0; iv1 < 14; iv1++) {
          var ia1 = (iv1 / 14) * Math.PI * 2 + 0.35;
          var ex1 = clamp(Math.cos(ia1) * 0.92, -0.76, 0.76);
          var ez1 = clamp(Math.sin(ia1) * 0.76, -0.59, 0.59);
          var yaw1 = Math.atan2(ez1, ex1) - Math.PI * 0.5;
          trailingIvyItems.push({ x: cs.x + ex1, y: 0.42, z: cs.z + ez1, yaw: -yaw1 + Math.PI * 0.5, sc: 0.82 + (iv1 % 3) * 0.16, seed: 1700 + iv1 });
        }
      } else if (cs.id === 'cover_outer_hedge') {
        // プランター2 (-8.3, 1.3): 隅切り八角形花崗岩プランター ＋ 高さの異なる2株の丸刈りトピアリー (1.08m / 0.88m) ＋ 足元クリーム白小花16房
        addDiscAO(scene, cs.x, 0.010, cs.z, 2.05, 2.05);
        var pGrp2 = new THREE.Group();
        pGrp2.position.set(cs.x, 0, cs.z);
        var octPlinth = new THREE.Mesh(Models.createOctagonalPlanterBasinGeometry(0.86, 0.11, 0.02), MAT.terraceGranite);
        octPlinth.position.y = 0.0; octPlinth.castShadow = true; octPlinth.receiveShadow = true; pGrp2.add(octPlinth);
        var octCore = new THREE.Mesh(Models.createOctagonalPlanterBasinGeometry(0.79, 0.25, 0.015), MAT.townSageStone);
        octCore.position.y = 0.11; octCore.castShadow = true; octCore.receiveShadow = true; pGrp2.add(octCore);
        var octCoping = new THREE.Mesh(Models.createOctagonalPlanterBasinGeometry(0.88, 0.08, 0.02), MAT.terraceGranite);
        octCoping.position.y = 0.36; octCoping.castShadow = true; octCoping.receiveShadow = true; pGrp2.add(octCoping);
        var octSoil = new THREE.Mesh(new THREE.CircleGeometry(0.73, 8), MAT.planterSoilDark);
        octSoil.rotation.x = -Math.PI * 0.5; octSoil.rotation.z = Math.PI / 8; octSoil.position.y = 0.445; pGrp2.add(octSoil);

        // 2株の丸刈りトピアリー幹
        var topiarySpecs = [
          { dx: -0.24, dz: -0.06, topH: 1.08, r: 0.33 },
          { dx:  0.27, dz:  0.10, topH: 0.88, r: 0.27 }
        ];
        for (var ts2 = 0; ts2 < topiarySpecs.length; ts2++) {
          var tsp = topiarySpecs[ts2];
          var stem2 = new THREE.Mesh(createCapsuleLatheGeometry(0.036, 0.028, tsp.topH - 0.52, 10, 3), MAT.treeBarkMat);
          stem2.position.set(tsp.dx, 0.44 + (tsp.topH - 0.52) * 0.5, tsp.dz);
          stem2.castShadow = true;
          pGrp2.add(stem2);

          var centerY2 = tsp.topH - tsp.r * 0.72;
          for (var tb2 = 0; tb2 < 28; tb2++) {
            var phi2 = Math.acos(1 - 2 * ((tb2 + 0.5) / 28));
            var th2 = tb2 * 2.39996;
            var rr2 = tsp.r * (0.78 + seededRand(2100 + ts2 * 40 + tb2) * 0.22);
            var lx2 = cs.x + tsp.dx + Math.sin(phi2) * Math.cos(th2) * rr2;
            var ly2 = centerY2 + Math.cos(phi2) * rr2 * 0.94;
            var lz2 = cs.z + tsp.dz + Math.sin(phi2) * Math.sin(th2) * rr2;
            var sun2 = clamp((Math.cos(phi2) + 0.7) * 0.58 + (Math.cos(th2) + Math.sin(th2)) * 0.16, 0.06, 0.98);
            hedgeLeafItems.push({ x: lx2, y: ly2, z: lz2, sx: 0.78, sy: 0.76, sz: 0.78, kind: 'topiary', sun: sun2, seed: 2200 + ts2 * 40 + tb2 });
          }
        }
        scene.add(pGrp2);

        // 足元のクリーム白小花群 16房
        for (var fl2 = 0; fl2 < 16; fl2++) {
          var fa2 = (fl2 / 16) * Math.PI * 2;
          var fr2 = 0.46 + (fl2 % 3) * 0.09;
          blossomItems.push({
            x: cs.x + Math.cos(fa2) * fr2,
            y: 0.47 + (fl2 % 2) * 0.02,
            z: cs.z + Math.sin(fa2) * fr2,
            sc: 0.92 + (fl2 % 3) * 0.15,
            col: 0xf4eedc,
            seed: 2300 + fl2
          });
        }
      } else if (cs.id === 'cover_plaza_hedge') {
        // プランター3 (1.0, 1.9): 彫刻モールディング付き石造プランター ＋ 銀緑オリーブ低木2株（細い幹枝覗き）＋ 紫ラベンダー花穂24本
        addRectAO(scene, cs.x, 0.010, cs.z, 2.02, 1.68, 0, true);
        var pGrp3 = new THREE.Group();
        pGrp3.position.set(cs.x, 0, cs.z);
        var pl3 = new THREE.Mesh(createBeveledSlabGeometry(1.62, 0.11, 1.28, 0.06, 0.025, 1.4), MAT.terraceGranite);
        pl3.position.y = 0.055; pl3.castShadow = true; pGrp3.add(pl3);
        var cb3 = new THREE.Mesh(createBeveledSlabGeometry(1.42, 0.27, 1.08, 0.04, 0.015, 1.4), MAT.terraceGranite);
        cb3.position.y = 0.245; cb3.castShadow = true; pGrp3.add(cb3);
        // 側面彫刻フルートモールディング装飾パネル
        for (var mpS = -1; mpS <= 1; mpS += 2) {
          for (var mpI = -2; mpI <= 2; mpI++) {
            var flute = new THREE.Mesh(createCapsuleLatheGeometry(0.022, 0.022, 0.18, 8, 2), MAT.townLimestoneWall);
            flute.position.set(mpI * 0.24, 0.245, mpS * 0.545);
            pGrp3.add(flute);
          }
        }
        var cp3 = new THREE.Mesh(createBeveledSlabGeometry(1.66, 0.09, 1.32, 0.06, 0.025, 1.4), MAT.terraceGranite);
        cp3.position.y = 0.42; cp3.castShadow = true; pGrp3.add(cp3);
        var sb3 = new THREE.Mesh(createBeveledSlabGeometry(1.38, 0.04, 1.04, 0.03, 0.01, 1.0), MAT.planterSoilDark);
        sb3.position.y = 0.445; pGrp3.add(sb3);

        // 銀緑オリーブ低木2株（細い樹皮幹枝が葉の間から覗く）
        for (var olS = -1; olS <= 1; olS += 2) {
          var oxBase = olS * 0.30;
          var ozBase = olS * -0.05;
          for (var ob = 0; ob < 3; ob++) {
            var oba = (ob / 3) * Math.PI * 2 + olS * 0.6;
            var obCurve = new THREE.CatmullRomCurve3([
              new THREE.Vector3(oxBase, 0.44, ozBase),
              new THREE.Vector3(oxBase + Math.cos(oba) * 0.10, 0.68, ozBase + Math.sin(oba) * 0.08),
              new THREE.Vector3(oxBase + Math.cos(oba) * 0.22, 0.92 + (ob % 2) * 0.10, ozBase + Math.sin(oba) * 0.18)
            ]);
            var obTwig = new THREE.Mesh(createTaperedTubeGeometry(obCurve, 8, 6, 0.032, 0.014, 0), MAT.treeBarkMat);
            obTwig.castShadow = true;
            pGrp3.add(obTwig);

            for (var oc = 0; oc < 8; oc++) {
              var oca = oc * 2.1 + ob;
              var ocr = 0.08 + seededRand(3100 + olS * 30 + ob * 10 + oc) * 0.16;
              var ocy = 0.84 + (ob % 2) * 0.10 + (oc % 3) * 0.08;
              var ocx = cs.x + oxBase + Math.cos(oba) * 0.18 + Math.cos(oca) * ocr;
              var ocz = cs.z + ozBase + Math.sin(oba) * 0.15 + Math.sin(oca) * ocr;
              var osun = clamp((ocy - 0.78) * 2.1 + 0.18, 0.10, 0.98);
              hedgeLeafItems.push({ x: ocx, y: ocy, z: ocz, sx: 0.76, sy: 0.60, sz: 0.76, kind: 'olive', sun: osun, seed: 3200 + olS * 30 + ob * 10 + oc });
            }
          }
        }
        scene.add(pGrp3);

        // 縁に並ぶ紫ラベンダー花穂 24本
        for (var lv3 = 0; lv3 < 24; lv3++) {
          var lva = (lv3 / 24) * Math.PI * 2;
          var lvx = cs.x + Math.cos(lva) * (0.54 + (lv3 % 2) * 0.08);
          var lvz = cs.z + Math.sin(lva) * (0.38 + (lv3 % 2) * 0.07);
          lavenderItems.push({
            x: lvx,
            y: 0.45,
            z: lvz,
            tiltX: Math.sin(lva) * 0.18,
            tiltZ: -Math.cos(lva) * 0.18,
            sc: 0.95 + (lv3 % 3) * 0.16,
            col: (lv3 & 1) ? 0x7b56a6 : 0x916bbf,
            seed: 3400 + lv3
          });
        }
      } else if (cs.id === 'cover_elevator_hedge') {
        // プランター4 (3.9, -0.7): 焼きレンガ胴部＆花崗岩笠石プランター ＋ 濃緑ボックスウッド生垣 ＋ 珊瑚赤ベリー18房 ＆ 垂れアイビー14束
        addRectAO(scene, cs.x, 0.010, cs.z, 1.94, 1.62, 0, true);
        var pGrp4 = new THREE.Group();
        pGrp4.position.set(cs.x, 0, cs.z);
        var pl4 = new THREE.Mesh(createBeveledSlabGeometry(1.54, 0.09, 1.22, 0.04, 0.018, 1.4), MAT.terraceGranite);
        pl4.position.y = 0.045; pl4.castShadow = true; pGrp4.add(pl4);
        var cb4 = new THREE.Mesh(createBeveledSlabGeometry(1.42, 0.28, 1.10, 0.03, 0.012, 1.4), MAT.bakeryBrickWall);
        cb4.position.y = 0.23; cb4.castShadow = true; cb4.receiveShadow = true; pGrp4.add(cb4);
        var cp4 = new THREE.Mesh(createBeveledSlabGeometry(1.58, 0.08, 1.26, 0.05, 0.02, 1.4), MAT.terraceGranite);
        cp4.position.y = 0.41; cp4.castShadow = true; pGrp4.add(cp4);
        var sb4 = new THREE.Mesh(createBeveledSlabGeometry(1.36, 0.04, 1.04, 0.03, 0.01, 1.0), MAT.planterSoilDark);
        sb4.position.y = 0.425; pGrp4.add(sb4);
        scene.add(pGrp4);

        for (var h4 = 0; h4 < 56; h4++) {
          var lyr4 = h4 % 3;
          var u4 = ((Math.floor(h4 / 3) % 7) / 6 - 0.5) * 1.14 + (seededRand(4100 + h4) - 0.5) * 0.14;
          var w4 = (Math.floor(h4 / 21) - 0.8) * 0.34 + (seededRand(4200 + h4) - 0.5) * 0.14;
          var y4 = 0.52 + lyr4 * 0.145 + seededRand(4300 + h4) * 0.06;
          var sc4 = 0.78 + seededRand(4400 + h4) * 0.28;
          var sh4 = clamp((y4 - 0.48) * 1.65 + 0.10, 0.05, 0.94);
          hedgeLeafItems.push({ x: cs.x + u4, y: y4, z: cs.z + w4, sx: sc4 * 1.05, sy: sc4 * 0.88, sz: sc4, kind: 'deep_boxwood', sun: sh4, seed: 4500 + h4 });
        }
        for (var br4 = 0; br4 < 18; br4++) {
          var bra = (br4 / 18) * Math.PI * 2 + 0.4;
          blossomItems.push({
            x: cs.x + Math.cos(bra) * (0.34 + (br4 % 3) * 0.13),
            y: 0.86 + (br4 % 3) * 0.04,
            z: cs.z + Math.sin(bra) * (0.24 + (br4 % 2) * 0.12),
            sc: 0.84 + (br4 % 2) * 0.16,
            col: 0xe34538,
            seed: 4600 + br4
          });
        }
        for (var iv4 = 0; iv4 < 14; iv4++) {
          var ia4 = (iv4 / 14) * Math.PI * 2 + 0.15;
          var ex4 = clamp(Math.cos(ia4) * 0.90, -0.75, 0.75);
          var ez4 = clamp(Math.sin(ia4) * 0.74, -0.58, 0.58);
          var yaw4 = Math.atan2(ez4, ex4) - Math.PI * 0.5;
          trailingIvyItems.push({ x: cs.x + ex4, y: 0.43, z: cs.z + ez4, yaw: -yaw4 + Math.PI * 0.5, sc: 0.84 + (iv4 % 3) * 0.15, seed: 4700 + iv4 });
        }
      } else if (cs.kind === 'cart') {
        var cartGroup = new THREE.Group();
        cartGroup.position.set(cs.x, 0, cs.z);
        cartGroup.rotation.y = -0.16;

        addRectAO(cartGroup, 0, 0.011, 0, 1.90, 1.40, 0, false);
        addDiscAO(cartGroup, -0.12, 0.012, -0.54, 0.52, 0.24);
        addDiscAO(cartGroup, -0.12, 0.012, 0.54, 0.52, 0.24);
        addDiscAO(cartGroup, 0.54, 0.012, -0.36, 0.24, 0.24);
        addDiscAO(cartGroup, 0.54, 0.012, 0.36, 0.24, 0.24);

        var cartBed = new THREE.Mesh(createBeveledSlabGeometry(1.44, 0.10, 0.94, 0.04, 0.02, 1.2), MAT.walnutWood);
        cartBed.position.y = 0.54;
        cartBed.castShadow = true;
        cartBed.receiveShadow = true;
        cartGroup.add(cartBed);

        for (var cSide = -1; cSide <= 1; cSide += 2) {
          var sideBoard = new THREE.Mesh(createBeveledSlabGeometry(1.42, 0.26, 0.05, 0.02, 0.01, 1.2), MAT.walnutWood);
          sideBoard.position.set(0, 0.72, cSide * 0.44);
          sideBoard.castShadow = true;
          cartGroup.add(sideBoard);

          var handleBar = new THREE.Mesh(createCapsuleLatheGeometry(0.026, 0.022, 0.62, 10, 3), MAT.darkTimberFrame);
          handleBar.rotation.z = Math.PI * 0.45;
          handleBar.position.set(-0.94, 0.60, cSide * 0.36);
          handleBar.castShadow = true;
          cartGroup.add(handleBar);

          var frontSupportLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.020, 0.52, 10), MAT.wroughtIronDark);
          frontSupportLeg.position.set(0.54, 0.26, cSide * 0.36);
          frontSupportLeg.castShadow = true;
          cartGroup.add(frontSupportLeg);
          var footPad = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.052, 0.02, 10), MAT.wroughtIronDark);
          footPad.position.set(0.54, 0.01, cSide * 0.36);
          cartGroup.add(footPad);
        }
        var frontBoard = new THREE.Mesh(createBeveledSlabGeometry(0.05, 0.26, 0.88, 0.02, 0.01, 1.0), MAT.walnutWood);
        frontBoard.position.set(0.68, 0.72, 0);
        cartGroup.add(frontBoard);

        var axle = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 1.16, 10), MAT.wroughtIronDark);
        axle.rotation.x = Math.PI * 0.5;
        axle.position.set(-0.12, 0.345, 0);
        cartGroup.add(axle);

        for (var wi = -1; wi <= 1; wi += 2) {
          var wGrp = new THREE.Group();
          wGrp.position.set(-0.12, 0.345, wi * 0.54);
          var ironTire = new THREE.Mesh(new THREE.TorusGeometry(0.325, 0.022, 10, 26), MAT.wroughtIronDark);
          ironTire.castShadow = true;
          wGrp.add(ironTire);
          var woodRim = new THREE.Mesh(new THREE.TorusGeometry(0.30, 0.024, 10, 24), MAT.darkTimberFrame);
          wGrp.add(woodRim);
          var hub = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.11, 14), MAT.darkTimberFrame);
          hub.rotation.x = Math.PI * 0.5;
          wGrp.add(hub);
          for (var spk = 0; spk < 4; spk++) {
            var spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.60, 8), MAT.darkTimberFrame);
            spoke.rotation.z = (spk / 4) * Math.PI;
            spoke.castShadow = true;
            wGrp.add(spoke);
          }
          cartGroup.add(wGrp);
        }

        var sack1 = Models.buildFlourSackProp(MAT, MAT.kraftPaperMat, MAT.camelBriefcaseLeather, 1.02);
        sack1.position.set(-0.28, 0.59, -0.10);
        sack1.rotation.set(0.12, 0.25, 0.18);
        cartGroup.add(sack1);

        var sack2 = Models.buildFlourSackProp(MAT, MAT.charKnitCream, MAT.camelBriefcaseLeather, 0.94);
        sack2.position.set(-0.02, 0.59, 0.16);
        sack2.rotation.set(-0.14, -0.35, -0.16);
        cartGroup.add(sack2);

        var crate = new THREE.Mesh(createBeveledSlabGeometry(0.46, 0.24, 0.42, 0.02, 0.01, 0.8), MAT.darkTimberFrame);
        crate.position.set(0.38, 0.72, -0.06);
        crate.rotation.y = 0.15;
        crate.castShadow = true;
        cartGroup.add(crate);
        var crateBread = Models.buildBreadLootProp(MAT, false);
        crateBread.position.set(0.38, 0.86, -0.06);
        cartGroup.add(crateBread);

        scene.add(cartGroup);
      } else if (cs.kind === 'pillar') {
        addDiscAO(scene, cs.x, 0.012, cs.z, 1.42, 1.42);
        var colMesh = new THREE.Mesh(Models.createClassicalColumnGeometry(2.95, 0.34), MAT.terraceGranite);
        colMesh.position.set(cs.x, 0, cs.z);
        colMesh.castShadow = true;
        colMesh.receiveShadow = true;
        scene.add(colMesh);
      } else if (cs.kind === 'bench') {
        var benchGroup = new THREE.Group();
        benchGroup.position.set(cs.x, 0, cs.z);
        benchGroup.rotation.y = 0.35;
        addRectAO(benchGroup, 0, 0.011, 0, 1.90, 0.92, 0, false);

        var slatGeo = createBeveledSlabGeometry(1.56, 0.036, 0.105, 0.012, 0.006, 1.2);
        for (var si2 = 0; si2 < 4; si2++) {
          var seatSlat = new THREE.Mesh(slatGeo, MAT.walnutWood);
          seatSlat.position.set(0, 0.45, -0.18 + si2 * 0.13);
          seatSlat.castShadow = true;
          seatSlat.receiveShadow = true;
          benchGroup.add(seatSlat);

          var backSlat = new THREE.Mesh(slatGeo, MAT.walnutWood);
          backSlat.rotation.x = Math.PI * 0.5 - 0.18;
          backSlat.position.set(0, 0.60 + si2 * 0.125, -0.24 - si2 * 0.022);
          backSlat.castShadow = true;
          benchGroup.add(backSlat);
        }

        for (var bli = -1; bli <= 1; bli += 2) {
          var fxPos = bli * 0.66;
          addDiscAO(benchGroup, fxPos, 0.012, 0.18, 0.24, 0.24);
          addDiscAO(benchGroup, fxPos, 0.012, -0.22, 0.24, 0.24);

          var legCurveF = new THREE.CatmullRomCurve3([
            new THREE.Vector3(fxPos, 0.0, 0.20),
            new THREE.Vector3(fxPos, 0.24, 0.15),
            new THREE.Vector3(fxPos, 0.44, 0.18),
            new THREE.Vector3(fxPos, 0.64, 0.16),
            new THREE.Vector3(fxPos, 0.66, -0.22)
          ]);
          var ironFrameF = new THREE.Mesh(new THREE.TubeGeometry(legCurveF, 18, 0.024, 8, false), MAT.wroughtIronDark);
          ironFrameF.castShadow = true;
          benchGroup.add(ironFrameF);

          var legCurveB = new THREE.CatmullRomCurve3([
            new THREE.Vector3(fxPos, 0.0, -0.22),
            new THREE.Vector3(fxPos, 0.44, -0.20),
            new THREE.Vector3(fxPos, 1.02, -0.32)
          ]);
          var ironFrameB = new THREE.Mesh(new THREE.TubeGeometry(legCurveB, 14, 0.024, 8, false), MAT.wroughtIronDark);
          ironFrameB.castShadow = true;
          benchGroup.add(ironFrameB);

          var scrollRing = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.016, 8, 16), MAT.wroughtIronDark);
          scrollRing.rotation.y = Math.PI * 0.5;
          scrollRing.position.set(fxPos, 0.30, -0.02);
          benchGroup.add(scrollRing);
        }
        scene.add(benchGroup);
      }
    }

    // -----------------------------------------------------------------------
    // 2.8 【街路樹7本（3樹種シルエット分離）＋ 二次小枝（7〜9本/木）＋ 空の抜け ＆ 明度比 1:4.5以上】
    //   - ti = 0, 3, 6 : プラタナス（広傘層状樹冠、樹高 4.8〜5.2m、枝張り径 3.5〜3.9m）
    //   - ti = 1, 4    : 西洋菩提樹（縦長卵形〜円錐樹冠、樹高 5.3〜5.7m、枝張り径 2.5〜2.8m）
    //   - ti = 2, 5    : 秋色マロニエ（非対称丸樹冠・琥珀ブロンズ黄葉40%混在、樹高 4.4〜4.8m、枝張り径 3.1〜3.4m）
    // -----------------------------------------------------------------------
    var treeSpecs = [
      { x: -10.2, y: 0.0,  z: -5.2,  leanX:  0.22, leanZ:  0.15, forkH: 2.05, species: 0, inPlaza: true,  targetH: 5.05, spreadD: 3.75 },
      { x:   9.8, y: 0.0,  z: -5.6,  leanX: -0.15, leanZ:  0.14, forkH: 2.15, species: 1, inPlaza: true,  targetH: 5.55, spreadD: 2.65 },
      { x: -10.5, y: 0.0,  z:  5.5,  leanX:  0.24, leanZ: -0.16, forkH: 1.85, species: 2, inPlaza: true,  targetH: 4.65, spreadD: 3.30 },
      { x:   9.6, y: 0.0,  z:  5.2,  leanX: -0.18, leanZ: -0.20, forkH: 2.08, species: 0, inPlaza: true,  targetH: 4.90, spreadD: 3.60 },
      { x:  -9.5, y: 0.04, z: -14.4, leanX:  0.12, leanZ:  0.16, forkH: 2.22, species: 1, inPlaza: false, targetH: 5.65, spreadD: 2.75 },
      { x:  -1.1, y: 0.04, z: -14.4, leanX: -0.16, leanZ:  0.15, forkH: 1.88, species: 2, inPlaza: false, targetH: 4.55, spreadD: 3.20 },
      { x:   8.8, y: 0.04, z: -14.4, leanX: -0.22, leanZ:  0.12, forkH: 2.12, species: 0, inPlaza: false, targetH: 5.15, spreadD: 3.85 }
    ];

    for (var ti = 0; ti < treeSpecs.length; ti++) {
      var ts = treeSpecs[ti];
      var tGrp = new THREE.Group();
      tGrp.position.set(ts.x, ts.y, ts.z);
      scene.add(tGrp);
      addDiscAO(tGrp, 0, 0.011, 0, 2.05, 2.05);

      if (ts.inPlaza) {
        var soilCircle = new THREE.Mesh(new THREE.CircleGeometry(0.65, 24), MAT.planterSoilDark);
        soilCircle.rotation.x = -Math.PI * 0.5;
        soilCircle.position.y = 0.012;
        tGrp.add(soilCircle);

        var outerGrille = new THREE.Mesh(new THREE.RingGeometry(0.56, 0.68, 24), MAT.wroughtIronDark);
        outerGrille.rotation.x = -Math.PI * 0.5;
        outerGrille.position.y = 0.015;
        tGrp.add(outerGrille);

        var innerGrille = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.40, 20), MAT.wroughtIronDark);
        innerGrille.rotation.x = -Math.PI * 0.5;
        innerGrille.position.y = 0.015;
        tGrp.add(innerGrille);

        for (var gri = 0; gri < 10; gri++) {
          var ga = (gri / 10) * Math.PI * 2;
          var gSpoke = new THREE.Mesh(createBeveledSlabGeometry(0.036, 0.34, 0.014, 0.005, 0.003, 0.4), MAT.wroughtIronDark);
          gSpoke.rotation.x = -Math.PI * 0.5;
          gSpoke.rotation.z = ga;
          gSpoke.position.set(Math.cos(ga) * 0.50, 0.016, Math.sin(ga) * 0.50);
          tGrp.add(gSpoke);
        }
      }

      // 主幹 (16×12分割、根張りフレア付き、専用樹皮 MAT.treeBarkMat)
      var trunkCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(ts.leanX * 0.45, ts.forkH * 0.42, ts.leanZ * 0.45),
        new THREE.Vector3(ts.leanX * 0.85, ts.forkH * 0.80, ts.leanZ * 0.85),
        new THREE.Vector3(ts.leanX, ts.forkH, ts.leanZ)
      ]);
      var trunkR0 = ts.species === 1 ? 0.21 : 0.25;
      var trunkR1 = ts.species === 1 ? 0.14 : 0.17;
      var trunkMesh = new THREE.Mesh(createTaperedTubeGeometry(trunkCurve, 16, 12, trunkR0, trunkR1, 0.09), MAT.treeBarkMat);
      trunkMesh.castShadow = true;
      trunkMesh.receiveShadow = true;
      tGrp.add(trunkMesh);

      var numBranches = ts.species === 0 ? 5 : 4;
      var halfSpread = ts.spreadD * 0.5;
      var crownRise = ts.targetH - ts.forkH;
      var twigAnchors = [];

      // 西洋菩提樹 (species === 1) はすっと伸びる中央主軸枝も追加して縦長円錐樹冠を形成
      if (ts.species === 1) {
        var leaderCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(ts.leanX, ts.forkH - 0.10, ts.leanZ),
          new THREE.Vector3(ts.leanX * 1.08, ts.forkH + crownRise * 0.45, ts.leanZ * 1.05),
          new THREE.Vector3(ts.leanX * 1.12, ts.forkH + crownRise * 0.86, ts.leanZ * 1.08)
        ]);
        var leaderMesh = new THREE.Mesh(createTaperedTubeGeometry(leaderCurve, 10, 8, 0.11, 0.036, 0), MAT.treeBarkMat);
        leaderMesh.castShadow = true;
        tGrp.add(leaderMesh);
        twigAnchors.push({ x: ts.leanX * 1.12, y: ts.forkH + crownRise * 0.88, z: ts.leanZ * 1.08, tier: 2, radRatio: 0.22 });
      }

      for (var bri = 0; bri < numBranches; bri++) {
        var bAng2 = (bri / numBranches) * Math.PI * 2 + ti * 0.72 + (ts.species === 2 ? (bri % 2) * 0.28 : 0);
        var bSpread =
          ts.species === 0 ? halfSpread * (0.64 + (bri % 2) * 0.14) :
          ts.species === 1 ? halfSpread * (0.50 + (bri % 2) * 0.12) :
          halfSpread * (0.56 + seededRand(ti * 30 + bri) * 0.22);
        var bRise =
          ts.species === 0 ? crownRise * (0.42 + (bri % 3) * 0.15) :
          ts.species === 1 ? crownRise * (0.46 + (bri % 2) * 0.22) :
          crownRise * (0.44 + (bri % 2) * 0.18);

        var midX = ts.leanX + Math.cos(bAng2) * bSpread * 0.52;
        var midY = ts.forkH + bRise * 0.55;
        var midZ = ts.leanZ + Math.sin(bAng2) * bSpread * 0.52;
        var tipX = ts.leanX + Math.cos(bAng2) * bSpread;
        var tipY = ts.forkH + bRise;
        var tipZ = ts.leanZ + Math.sin(bAng2) * bSpread;

        var bCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(ts.leanX, ts.forkH - 0.10, ts.leanZ),
          new THREE.Vector3(midX, midY, midZ),
          new THREE.Vector3(tipX, tipY, tipZ)
        ]);
        var branchMesh = new THREE.Mesh(createTaperedTubeGeometry(bCurve, 10, 8, 0.105, 0.046, 0), MAT.treeBarkMat);
        branchMesh.castShadow = true;
        tGrp.add(branchMesh);
        twigAnchors.push({ x: tipX, y: tipY, z: tipZ, tier: 1, radRatio: 0.72 });

        // 葉層の間から覗く二次小枝（各主枝から2本ずつ分岐 => 1本あたり 8〜10本の二次小枝、6×6分割、半径 0.045m -> 0.016m）
        var subCount = (ts.species === 0 && bri === 4) ? 1 : 2;
        for (var twi = 0; twi < subCount; twi++) {
          var startU = twi === 0 ? 0.52 : 0.82;
          var spPt = bCurve.getPointAt(startU);
          var twAng = bAng2 + (twi === 0 ? 0.56 : -0.52);
          var twLen = halfSpread * (twi === 0 ? 0.36 : 0.32);
          var twRise = crownRise * (ts.species === 1 ? 0.28 : 0.19) * (twi === 0 ? 0.85 : 1.15);
          var twEnd = new THREE.Vector3(
            spPt.x + Math.cos(twAng) * twLen,
            spPt.y + twRise,
            spPt.z + Math.sin(twAng) * twLen
          );
          var twMid = new THREE.Vector3(
            (spPt.x + twEnd.x) * 0.5,
            (spPt.y + twEnd.y) * 0.5 + 0.07,
            (spPt.z + twEnd.z) * 0.5
          );
          var twCurve = new THREE.CatmullRomCurve3([spPt, twMid, twEnd]);
          var twigMesh = new THREE.Mesh(createTaperedTubeGeometry(twCurve, 6, 6, 0.045, 0.016, 0), MAT.treeBarkMat);
          twigMesh.castShadow = true;
          tGrp.add(twigMesh);

          twigAnchors.push({ x: twEnd.x, y: twEnd.y, z: twEnd.z, tier: twi + 1, radRatio: twi === 0 ? 0.82 : 0.96 });
        }
      }

      // 系統A（扁平層状リーフクラスター）を「内側濃陰ベース → 中間棚層 → 外縁跳ね出し若葉」の3階層で配置（スケール厳守 0.42〜1.08、総計520個以内）
      var clustersPerTree = 72; // 7本 × 72個 = 504個 (+ テラスオリーブ 10個 = 514個 <= 520)
      for (var cj2 = 0; cj2 < clustersPerTree; cj2++) {
        var anc = twigAnchors[cj2 % twigAnchors.length];
        var stratum = cj2 < 20 ? 0 : (cj2 < 52 ? 1 : 2); // 0: 内側濃陰, 1: 中間棚, 2: 外縁小若葉
        var angC = cj2 * 2.39996 + ti * 1.1;
        var jitR = (0.10 + seededRand(5000 + ti * 100 + cj2) * 0.36) * (stratum === 2 ? 1.15 : 0.82);

        var lxC = ts.x + anc.x + Math.cos(angC) * jitR;
        var lzC = ts.z + anc.z + Math.sin(angC) * jitR;
        var lyC;
        if (ts.species === 0) {
          // プラタナス：水平2〜3段の明確な棚状レイヤーと間の空の抜け
          var shelfIdx = cj2 % 3;
          var shelfBaseY = ts.y + ts.forkH + 0.55 + shelfIdx * ((ts.targetH - ts.forkH - 0.65) * 0.46);
          lyC = lerp(ts.y + anc.y, shelfBaseY, 0.62) + (seededRand(5100 + ti * 100 + cj2) - 0.5) * 0.20;
        } else if (ts.species === 1) {
          // 西洋菩提樹：上へ向かってすぼまる縦長卵形〜円錐シルエット
          var hFrac = (cj2 / clustersPerTree);
          var coneR = halfSpread * (1.0 - Math.pow(hFrac, 1.35) * 0.72) * (0.45 + 0.55 * seededRand(5200 + ti * 100 + cj2));
          lxC = ts.x + ts.leanX + Math.cos(angC) * coneR;
          lzC = ts.z + ts.leanZ + Math.sin(angC) * coneR;
          lyC = ts.y + ts.forkH + 0.30 + hFrac * (ts.targetH - ts.forkH - 0.28);
        } else {
          // 秋色マロニエ：非対称丸樹冠
          var lobeAsym = 1.0 + 0.20 * Math.sin(angC * 2 + ti);
          lxC = ts.x + anc.x * lobeAsym + Math.cos(angC) * jitR * 0.95;
          lzC = ts.z + anc.z * lobeAsym + Math.sin(angC) * jitR * 0.95;
          lyC = ts.y + anc.y + (stratum - 0.8) * 0.24 + (seededRand(5300 + ti * 100 + cj2) - 0.5) * 0.22;
        }

        // スケール 0.42 〜 1.08 厳守（巨大丸塊ゼロ）
        var baseSc =
          stratum === 0 ? (0.82 + seededRand(5400 + ti * 100 + cj2) * 0.25) :
          stratum === 1 ? (0.64 + seededRand(5400 + ti * 100 + cj2) * 0.32) :
          (0.42 + seededRand(5400 + ti * 100 + cj2) * 0.24);
        baseSc = clamp(baseSc, 0.42, 1.08);

        var crownSpan = Math.max(1.2, ts.targetH - ts.forkH);
        var relH = clamp((lyC - (ts.y + ts.forkH + 0.15)) / crownSpan, 0, 1);
        var sunBias = clamp(((lxC - ts.x) * 0.55 + (lzC - ts.z) * 0.35) / Math.max(1.0, halfSpread), -0.45, 0.55);
        var sunFactor = clamp(relH * 0.68 + sunBias * 0.38 + (stratum === 0 ? -0.22 : stratum === 2 ? 0.16 : 0.02), 0.0, 1.0);

        var isAutumnGold = ts.species === 2 && seededRand(5600 + ti * 100 + cj2) < 0.42;
        broadLeafItems.push({
          x: lxC,
          y: lyC,
          z: lzC,
          sx: baseSc,
          sy: baseSc * (ts.species === 1 ? 1.05 : 0.86),
          sz: baseSc,
          species: ts.species,
          autumnGold: isAutumnGold,
          sun: sunFactor,
          seed: 5700 + ti * 100 + cj2
        });
      }
    }

    // テラス鉢植えオリーブ葉房 (系統A 小スケール 10個)
    var oliveWorldPos = { x: 3.5 - 2.22, y: 4.55 + 0.94, z: -2.6 - 1.08 };
    for (var oli = 0; oli < 10; oli++) {
      var oa = (oli / 10) * Math.PI * 2;
      var orad = oli < 2 ? 0.05 : 0.17 + (oli % 2) * 0.06;
      broadLeafItems.push({
        x: oliveWorldPos.x + Math.cos(oa) * orad,
        y: oliveWorldPos.y + (oli % 3) * 0.08,
        z: oliveWorldPos.z + Math.sin(oa) * orad,
        sx: 0.45,
        sy: 0.44,
        sz: 0.45,
        species: 3, // 銀オリーブ色調
        autumnGold: false,
        sun: 0.35 + (oli % 3) * 0.28,
        seed: 6900 + oli
      });
    }

    // -----------------------------------------------------------------------
    // 2.9 【前景フレーミング要素】（操作レイキャスト非干渉）
    //     カメラ手前の広場南縁左右 (x = -12.6〜-9.2 および x = +8.8〜+12.2, z = +7.4〜+8.6)
    //     彫刻笠石付きの低い石積みコーナー親柱 (高さ 0.95m) ＋ 鋳鉄装飾プランターボウル（赤ゼラニウム＆垂れアイビー）
    // -----------------------------------------------------------------------
    var fgCornerConfigs = [
      { pierX: -11.4, pierZ: 7.95, wallDirX: 1,  urnOnPier: true },
      { pierX:  -9.5, pierZ: 7.95, wallDirX: -1, urnOnPier: false },
      { pierX:  11.2, pierZ: 7.95, wallDirX: -1, urnOnPier: true },
      { pierX:   9.3, pierZ: 7.95, wallDirX: 1,  urnOnPier: false }
    ];
    var castUrnGeo = Models.createCastIronUrnGeometry();

    for (var fgi = 0; fgi < fgCornerConfigs.length; fgi++) {
      var fgc = fgCornerConfigs[fgi];
      var pierGrp = new THREE.Group();
      pierGrp.position.set(fgc.pierX, 0, fgc.pierZ);
      scene.add(pierGrp);
      addRectAO(scene, fgc.pierX, 0.010, fgc.pierZ, 1.35, 1.35, 0, false);

      var pBase = new THREE.Mesh(createBeveledSlabGeometry(0.78, 0.16, 0.78, 0.04, 0.02, 1.2), MAT.terraceGranite);
      pBase.position.y = 0.08; pBase.castShadow = true; pBase.receiveShadow = true; pierGrp.add(pBase);

      var pShaft = new THREE.Mesh(createBeveledSlabGeometry(0.64, 0.65, 0.64, 0.03, 0.015, 1.2), MAT.townLimestoneWall);
      pShaft.position.y = 0.485; pShaft.castShadow = true; pShaft.receiveShadow = true; pierGrp.add(pShaft);

      var pCap = new THREE.Mesh(createBeveledSlabGeometry(0.84, 0.14, 0.84, 0.05, 0.025, 1.2), MAT.terraceGranite);
      pCap.position.y = 0.88; pCap.castShadow = true; pCap.receiveShadow = true; pierGrp.add(pCap); // 頂面高さ 0.95m

      if (fgc.urnOnPier) {
        // 親柱同士を繋ぐ低い石積み欄干壁 (高さ 0.56m)
        var lowWall = new THREE.Mesh(createBeveledSlabGeometry(1.32, 0.52, 0.42, 0.03, 0.015, 1.4), MAT.townLimestoneWall);
        lowWall.position.set(fgc.wallDirX * 0.95, 0.26, 0);
        lowWall.castShadow = true;
        lowWall.receiveShadow = true;
        pierGrp.add(lowWall);
        var lowCap = new THREE.Mesh(createBeveledSlabGeometry(1.38, 0.08, 0.50, 0.03, 0.015, 1.4), MAT.terraceGranite);
        lowCap.position.set(fgc.wallDirX * 0.95, 0.55, 0);
        lowCap.castShadow = true;
        pierGrp.add(lowCap);

        // 親柱上の鋳鉄装飾プランターボウル + 腐葉土 + 赤ゼラニウム花房 & 垂れアイビー
        var urnMesh = new THREE.Mesh(castUrnGeo, MAT.wroughtIronDark);
        urnMesh.position.y = 0.95;
        urnMesh.castShadow = true;
        pierGrp.add(urnMesh);

        var urnSoil = new THREE.Mesh(new THREE.CircleGeometry(0.35, 18), MAT.planterSoilDark);
        urnSoil.rotation.x = -Math.PI * 0.5;
        urnSoil.position.y = 1.45;
        pierGrp.add(urnSoil);

        for (var ul = 0; ul < 10; ul++) {
          var ula = (ul / 10) * Math.PI * 2;
          hedgeLeafItems.push({
            x: fgc.pierX + Math.cos(ula) * 0.20,
            y: 1.50 + (ul % 2) * 0.06,
            z: fgc.pierZ + Math.sin(ula) * 0.20,
            sx: 0.72, sy: 0.62, sz: 0.72,
            kind: 'boxwood', sun: 0.55 + (ul % 3) * 0.18, seed: 7100 + fgi * 20 + ul
          });
        }
        for (var uf = 0; uf < 8; uf++) {
          var ufa = (uf / 8) * Math.PI * 2 + 0.3;
          blossomItems.push({
            x: fgc.pierX + Math.cos(ufa) * (uf < 2 ? 0.06 : 0.22),
            y: 1.58 + (uf < 2 ? 0.06 : 0.01),
            z: fgc.pierZ + Math.sin(ufa) * (uf < 2 ? 0.06 : 0.22),
            sc: 1.08,
            col: 0xe0352b,
            seed: 7200 + fgi * 20 + uf
          });
        }
        for (var uiv = 0; uiv < 6; uiv++) {
          var uia = (uiv / 6) * Math.PI * 2 + 0.4;
          trailingIvyItems.push({
            x: fgc.pierX + Math.cos(uia) * 0.39,
            y: 1.48,
            z: fgc.pierZ + Math.sin(uia) * 0.39,
            yaw: -uia + Math.PI * 0.5,
            sc: 0.92,
            seed: 7300 + fgi * 20 + uiv
          });
        }
      }
    }

    // 街灯6基 ＋ 石ボラード列
    var streetLampCoords = [
      [-9.2, 0.0, -4.0],
      [8.8, 0.0, 1.8],
      [-10.2, 0.0, 6.8],
      [8.6, 0.0, 6.6],
      [-5.2, 0.04, -14.25],
      [5.4, 0.04, -14.25]
    ];
    for (var sli = 0; sli < streetLampCoords.length; sli++) {
      var slc = streetLampCoords[sli];
      var lampProp = Models.buildCastIronStreetLamp(MAT);
      lampProp.position.set(slc[0], slc[1], slc[2]);
      lampProp.rotation.y = sli % 2 === 0 ? 0.35 : -0.35;
      scene.add(lampProp);
      addDiscAO(scene, slc[0], slc[1] + 0.012, slc[2], 0.98, 0.98);
    }

    var bollardPts = [
      new THREE.Vector2(0.001, 0),
      new THREE.Vector2(0.16, 0),
      new THREE.Vector2(0.15, 0.12),
      new THREE.Vector2(0.115, 0.18),
      new THREE.Vector2(0.105, 0.56),
      new THREE.Vector2(0.125, 0.62),
      new THREE.Vector2(0.095, 0.70),
      new THREE.Vector2(0.001, 0.72)
    ];
    var bollardGeo = new THREE.LatheGeometry(bollardPts, 18);
    bollardGeo.computeVertexNormals();

    var bollardSets = [
      [[-12.1, 7.0], [-10.7, 7.0], [-9.3, 7.0]],
      [[8.0, 7.0], [9.4, 7.0], [10.8, 7.0]]
    ];
    for (var bsi = 0; bsi < bollardSets.length; bsi++) {
      var bRow = bollardSets[bsi];
      for (var bbi = 0; bbi < bRow.length; bbi++) {
        var bxPos = bRow[bbi][0];
        var bzPos = bRow[bbi][1];
        var bol = new THREE.Mesh(bollardGeo, MAT.terraceGranite);
        bol.position.set(bxPos, 0, bzPos);
        bol.castShadow = true;
        bol.receiveShadow = true;
        scene.add(bol);
        addDiscAO(scene, bxPos, 0.012, bzPos, 0.64, 0.64);

        if (bbi < bRow.length - 1) {
          var nxB = bRow[bbi + 1][0];
          var nzB = bRow[bbi + 1][1];
          var chainCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(bxPos, 0.56, bzPos),
            new THREE.Vector3((bxPos + nxB) * 0.5, 0.34, (bzPos + nzB) * 0.5),
            new THREE.Vector3(nxB, 0.56, nzB)
          ]);
          var chainMesh = new THREE.Mesh(new THREE.TubeGeometry(chainCurve, 14, 0.018, 8, false), MAT.wroughtIronDark);
          chainMesh.castShadow = true;
          scene.add(chainMesh);
        }
      }
    }

    // パン屋左脇の石アーチ路地塀（奥側に深い暗闇袖壁を追加して締まった路地奥の陰を強調）＋ クラシック自転車
    var alleyArchGroup = new THREE.Group();
    alleyArchGroup.position.set(-9.6, 0, -6.1);
    scene.add(alleyArchGroup);
    addRectAO(alleyArchGroup, 0, 0.011, 0, 3.4, 1.15, 0, true);

    for (var apS = -1; apS <= 1; apS += 2) {
      var aPier = new THREE.Mesh(createBeveledSlabGeometry(0.75, 2.8, 0.54, 0.05, 0.02, 1.4), MAT.townLimestoneWall);
      aPier.position.set(apS * 1.02, 1.4, 0);
      aPier.castShadow = true;
      aPier.receiveShadow = true;
      alleyArchGroup.add(aPier);

      var alleyDeepFlank = new THREE.Mesh(createBeveledSlabGeometry(0.32, 3.2, 2.4, 0.03, 0.01, 1.4), MAT.townSageStone);
      alleyDeepFlank.position.set(apS * 1.24, 1.6, -1.25);
      alleyDeepFlank.castShadow = true;
      alleyDeepFlank.receiveShadow = true;
      alleyArchGroup.add(alleyDeepFlank);
    }
    var aHeader = new THREE.Mesh(createBeveledSlabGeometry(2.86, 0.65, 0.56, 0.05, 0.02, 1.4), MAT.townLimestoneWall);
    aHeader.position.set(0, 3.05, 0);
    aHeader.castShadow = true;
    alleyArchGroup.add(aHeader);
    var aVault = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.16, 10, 20, Math.PI), MAT.terraceGranite);
    aVault.position.set(0, 2.15, 0.22);
    alleyArchGroup.add(aVault);
    var aCap = new THREE.Mesh(createBeveledSlabGeometry(3.02, 0.14, 0.66, 0.04, 0.02, 1.4), MAT.terraceGranite);
    aCap.position.set(0, 3.42, 0);
    alleyArchGroup.add(aCap);

    var bikeGroup = new THREE.Group();
    bikeGroup.position.set(-8.65, 0, -5.68);
    bikeGroup.rotation.set(-0.10, 0.18, 0);
    scene.add(bikeGroup);
    addDiscAO(bikeGroup, -0.44, 0.012, 0, 0.42, 0.18);
    addDiscAO(bikeGroup, 0.44, 0.012, 0, 0.42, 0.18);

    for (var bwi2 = -1; bwi2 <= 1; bwi2 += 2) {
      var bw = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.020, 10, 22), MAT.wroughtIronDark);
      bw.position.set(bwi2 * 0.44, 0.33, 0);
      bw.castShadow = true;
      bikeGroup.add(bw);
    }
    var bikeFrameCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.44, 0.33, 0),
      new THREE.Vector3(-0.10, 0.66, 0),
      new THREE.Vector3(0.34, 0.68, 0),
      new THREE.Vector3(0.02, 0.32, 0),
      new THREE.Vector3(-0.44, 0.33, 0)
    ]);
    bikeGroup.add(new THREE.Mesh(new THREE.TubeGeometry(bikeFrameCurve, 18, 0.016, 8, false), MAT.adultTealWool));
    var forkBar = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.56, 8), MAT.adultTealWool);
    forkBar.position.set(0.38, 0.56, 0);
    forkBar.rotation.z = 0.22;
    bikeGroup.add(forkBar);
    var handlebar = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.40, 8), MAT.elevatorBrushedSteel);
    handlebar.rotation.x = Math.PI * 0.5;
    handlebar.position.set(0.31, 0.84, 0);
    bikeGroup.add(handlebar);
    var bikeSaddle = new THREE.Mesh(createBeveledSlabGeometry(0.18, 0.05, 0.12, 0.02, 0.01, 0.3), MAT.charLeatherShoe);
    bikeSaddle.position.set(-0.14, 0.76, 0);
    bikeGroup.add(bikeSaddle);
    var bikeBasket = new THREE.Mesh(createBeveledSlabGeometry(0.22, 0.18, 0.26, 0.03, 0.01, 0.4), MAT.rattanBasketMat);
    bikeBasket.position.set(0.46, 0.72, 0);
    bikeGroup.add(bikeBasket);
    var bikeBag = new THREE.Mesh(gShared.baguette, MAT.bakedBreadCrust);
    bikeBag.scale.setScalar(0.75);
    bikeBag.position.set(0.46, 0.84, 0.03);
    bikeBag.rotation.set(0.3, 0.2, 1.15);
    bikeGroup.add(bikeBag);

    // 【素の十二面体を完全廃止】エレベーター塔右奥の立体鉢花ワゴン（テラコッタ鉢＋黒土＋葉叢5枚＋小花弁クラスター6〜8輪）
    var flowerCart = new THREE.Group();
    flowerCart.position.set(9.4, 0, -3.4);
    flowerCart.rotation.y = -0.45;
    scene.add(flowerCart);
    addRectAO(flowerCart, 0, 0.011, 0, 1.45, 1.05, 0, false);

    var fcTop = new THREE.Mesh(createBeveledSlabGeometry(1.18, 0.07, 0.74, 0.03, 0.01, 1.0), MAT.walnutWood);
    fcTop.position.y = 0.68;
    fcTop.castShadow = true;
    flowerCart.add(fcTop);

    var fcStepShelf = new THREE.Mesh(createBeveledSlabGeometry(1.10, 0.06, 0.30, 0.02, 0.008, 1.0), MAT.walnutWood);
    fcStepShelf.position.set(0, 0.82, -0.16);
    fcStepShelf.castShadow = true;
    flowerCart.add(fcStepShelf);

    for (var fcl = -1; fcl <= 1; fcl += 2) {
      var fcWheel = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.02, 8, 18), MAT.wroughtIronDark);
      fcWheel.position.set(-0.24, 0.26, fcl * 0.38);
      fcWheel.castShadow = true;
      flowerCart.add(fcWheel);
      for (var fcSp = 0; fcSp < 3; fcSp++) {
        var fcSpk = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.010, 0.46, 6), MAT.wroughtIronDark);
        fcSpk.position.set(-0.24, 0.26, fcl * 0.38);
        fcSpk.rotation.z = (fcSp / 3) * Math.PI;
        flowerCart.add(fcSpk);
      }
      var fcLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.66, 8), MAT.wroughtIronDark);
      fcLeg.position.set(0.40, 0.33, fcl * 0.30);
      flowerCart.add(fcLeg);
    }

    var potSpecs = [
      { lx: -0.36, ly: 0.715, lz:  0.14, mat: MAT.flowerPetalCoral,  isLav: false },
      { lx:  0.00, ly: 0.715, lz:  0.16, mat: MAT.flowerPetalGold,   isLav: false },
      { lx:  0.36, ly: 0.715, lz:  0.13, mat: MAT.flowerPetalViolet, isLav: true  },
      { lx: -0.22, ly: 0.850, lz: -0.16, mat: MAT.flowerPetalGold,   isLav: false },
      { lx:  0.22, ly: 0.850, lz: -0.16, mat: MAT.flowerPetalCoral,  isLav: false }
    ];
    var potLeafGeo = new THREE.SphereGeometry(0.055, 8, 6);
    potLeafGeo.scale(1.35, 0.28, 0.72);
    var floretGeo = Models.createBlossomUmbelGeometry();
    var lavPotGeo = Models.createLavenderSpikeGeometry();

    for (var fpi = 0; fpi < potSpecs.length; fpi++) {
      var psp = potSpecs[fpi];
      var potSub = new THREE.Group();
      potSub.position.set(psp.lx, psp.ly, psp.lz);

      var fPot = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.082, 0.15, 14), MAT.townTerracottaRoof);
      fPot.position.y = 0.075;
      fPot.castShadow = true;
      potSub.add(fPot);
      var fPotRim = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.012, 8, 16), MAT.townTerracottaRoof);
      fPotRim.rotation.x = Math.PI * 0.5;
      fPotRim.position.y = 0.148;
      potSub.add(fPotRim);

      var fSoil = new THREE.Mesh(new THREE.CircleGeometry(0.106, 12), MAT.planterSoilDark);
      fSoil.rotation.x = -Math.PI * 0.5;
      fSoil.position.y = 0.149;
      potSub.add(fSoil);

      // 緑の葉叢 6枚
      for (var lfI = 0; lfI < 6; lfI++) {
        var lfa = (lfI / 6) * Math.PI * 2 + fpi * 0.4;
        var pLeaf = new THREE.Mesh(potLeafGeo, MAT.freshLeafGreen);
        pLeaf.position.set(Math.cos(lfa) * 0.082, 0.165, Math.sin(lfa) * 0.082);
        pLeaf.rotation.set(0, -lfa, -0.32);
        potSub.add(pLeaf);
      }

      // 小花弁クラスター 7輪（またはラベンダー花穂 7本）
      for (var blI = 0; blI < 7; blI++) {
        var bla = (blI / 6) * Math.PI * 2;
        var blR = blI === 6 ? 0.0 : 0.064;
        if (psp.isLav) {
          var lSpk = new THREE.Mesh(lavPotGeo, psp.mat);
          lSpk.position.set(Math.cos(bla) * blR, 0.15, Math.sin(bla) * blR);
          if (blI < 6) lSpk.rotation.set(Math.sin(bla) * 0.22, 0, -Math.cos(bla) * 0.22);
          potSub.add(lSpk);
        } else {
          var flC = new THREE.Mesh(floretGeo, psp.mat);
          flC.scale.setScalar(0.58);
          flC.position.set(Math.cos(bla) * blR, 0.18 + (blI === 6 ? 0.035 : (blI % 2) * 0.015), Math.sin(bla) * blR);
          potSub.add(flC);
        }
      }
      flowerCart.add(potSub);
    }

    // -----------------------------------------------------------------------
    // 2.10 植栽4系統 InstancedMesh の実体化（全インスタンス setColorAt 100%網羅）
    // -----------------------------------------------------------------------
    // 系統A: 広葉樹の扁平層状リーフクラスター (明度比 1:4.5以上の陰影グラデーション)
    var broadLeafGeo = Models.createBroadleafClusterGeometry(1.4);
    var treeLeafInst = new THREE.InstancedMesh(broadLeafGeo, MAT.instTreeLeafCluster, Math.max(1, broadLeafItems.length));
    treeLeafInst.castShadow = true;
    treeLeafInst.receiveShadow = true;

    var palPlatanusDark = new THREE.Color(0x0e2115);
    var palPlatanusMid = new THREE.Color(0x2a6130);
    var palPlatanusSun = new THREE.Color(0x82b340);

    var palLindenDark = new THREE.Color(0x0c1e14);
    var palLindenMid = new THREE.Color(0x244d2a);
    var palLindenSun = new THREE.Color(0x5e8f42);

    var palChestnutDark = new THREE.Color(0x132414);
    var palChestnutMid = new THREE.Color(0x496126);
    var palChestnutSun = new THREE.Color(0x7ca13a);

    var palAutumnDark = new THREE.Color(0x3b260e);
    var palAutumnMid = new THREE.Color(0x9e6e28);
    var palAutumnSun = new THREE.Color(0xc9983a);

    var palOliveDark = new THREE.Color(0x233322);
    var palOliveSun = new THREE.Color(0x8fa880);

    for (var bli3 = 0; bli3 < broadLeafItems.length; bli3++) {
      var itemA = broadLeafItems[bli3];
      dummy.position.set(itemA.x, itemA.y, itemA.z);
      dummy.rotation.set(
        (seededRand(itemA.seed) - 0.5) * 0.36,
        seededRand(itemA.seed + 7) * Math.PI * 2,
        (seededRand(itemA.seed + 13) - 0.5) * 0.36
      );
      dummy.scale.set(itemA.sx, itemA.sy, itemA.sz);
      dummy.updateMatrix();
      treeLeafInst.setMatrixAt(bli3, dummy.matrix);

      var sf = itemA.sun;
      if (itemA.species === 3) {
        tempColor.copy(palOliveDark).lerp(palOliveSun, sf);
      } else if (itemA.autumnGold) {
        if (sf < 0.48) tempColor.copy(palAutumnDark).lerp(palAutumnMid, sf / 0.48);
        else tempColor.copy(palAutumnMid).lerp(palAutumnSun, (sf - 0.48) / 0.52);
      } else if (itemA.species === 1) {
        if (sf < 0.50) tempColor.copy(palLindenDark).lerp(palLindenMid, sf * 2.0);
        else tempColor.copy(palLindenMid).lerp(palLindenSun, (sf - 0.50) * 2.0);
      } else if (itemA.species === 2) {
        if (sf < 0.50) tempColor.copy(palChestnutDark).lerp(palChestnutMid, sf * 2.0);
        else tempColor.copy(palChestnutMid).lerp(palChestnutSun, (sf - 0.50) * 2.0);
      } else {
        if (sf < 0.48) tempColor.copy(palPlatanusDark).lerp(palPlatanusMid, sf / 0.48);
        else tempColor.copy(palPlatanusMid).lerp(palPlatanusSun, (sf - 0.48) / 0.52);
      }
      treeLeafInst.setColorAt(bli3, tempColor);
    }
    treeLeafInst.count = broadLeafItems.length;
    treeLeafInst.instanceMatrix.needsUpdate = true;
    if (treeLeafInst.instanceColor) treeLeafInst.instanceColor.needsUpdate = true;
    scene.add(treeLeafInst);

    // 系統B: 生垣・トピアリー・オリーブ細密小葉クラスタ
    var hedgeFineGeo = Models.createHedgeFineLeafGeometry();
    var hedgeLeafInst = new THREE.InstancedMesh(hedgeFineGeo, MAT.instHedgeFineLeaf, Math.max(1, hedgeLeafItems.length));
    hedgeLeafInst.castShadow = true;
    hedgeLeafInst.receiveShadow = true;

    for (var hli2 = 0; hli2 < hedgeLeafItems.length; hli2++) {
      var itemB = hedgeLeafItems[hli2];
      dummy.position.set(itemB.x, itemB.y, itemB.z);
      dummy.rotation.set(
        (seededRand(itemB.seed) - 0.5) * 0.45,
        seededRand(itemB.seed + 5) * Math.PI * 2,
        (seededRand(itemB.seed + 11) - 0.5) * 0.45
      );
      dummy.scale.set(itemB.sx, itemB.sy, itemB.sz);
      dummy.updateMatrix();
      hedgeLeafInst.setMatrixAt(hli2, dummy.matrix);

      if (itemB.kind === 'olive') {
        tempColor.setHex(0x283b28).lerp(palOliveSun, itemB.sun);
      } else if (itemB.kind === 'topiary') {
        tempColor.setHex(0x112a18).lerp(palPlatanusSun, itemB.sun * 0.88);
      } else if (itemB.kind === 'deep_boxwood') {
        tempColor.setHex(0x0d2114).lerp(palLindenSun, itemB.sun * 0.86);
      } else {
        tempColor.setHex(0x122b19).lerp(palPlatanusSun, itemB.sun * 0.92);
      }
      hedgeLeafInst.setColorAt(hli2, tempColor);
    }
    hedgeLeafInst.count = hedgeLeafItems.length;
    hedgeLeafInst.instanceMatrix.needsUpdate = true;
    if (hedgeLeafInst.instanceColor) hedgeLeafInst.instanceColor.needsUpdate = true;
    scene.add(hedgeLeafInst);

    // 系統C: プランター＆前景花ボウルから垂れ下がるアイビーつる葉束
    var ivyBundleGeo = Models.createTrailingIvyBundleGeometry();
    var trailingIvyInst = new THREE.InstancedMesh(ivyBundleGeo, MAT.instTrailingIvy, Math.max(1, trailingIvyItems.length));
    trailingIvyInst.castShadow = true;
    for (var ivi = 0; ivi < trailingIvyItems.length; ivi++) {
      var itemC = trailingIvyItems[ivi];
      dummy.position.set(itemC.x, itemC.y, itemC.z);
      dummy.rotation.set(0, itemC.yaw, 0);
      dummy.scale.set(itemC.sc, itemC.sc, itemC.sc);
      dummy.updateMatrix();
      trailingIvyInst.setMatrixAt(ivi, dummy.matrix);
      var ivySh = 0.72 + seededRand(itemC.seed) * 0.36;
      tempColor.setRGB(0.18 * ivySh, 0.44 * ivySh, 0.22 * ivySh);
      trailingIvyInst.setColorAt(ivi, tempColor);
    }
    trailingIvyInst.count = trailingIvyItems.length;
    trailingIvyInst.instanceMatrix.needsUpdate = true;
    if (trailingIvyInst.instanceColor) trailingIvyInst.instanceColor.needsUpdate = true;
    scene.add(trailingIvyInst);

    // 系統D-1: ラベンダー花穂
    var lavSpikeGeo = Models.createLavenderSpikeGeometry();
    var lavenderInst = new THREE.InstancedMesh(lavSpikeGeo, MAT.instLavenderSpike, Math.max(1, lavenderItems.length));
    for (var lvi = 0; lvi < lavenderItems.length; lvi++) {
      var itemD1 = lavenderItems[lvi];
      dummy.position.set(itemD1.x, itemD1.y, itemD1.z);
      dummy.rotation.set(itemD1.tiltX, seededRand(itemD1.seed) * Math.PI * 2, itemD1.tiltZ);
      dummy.scale.setScalar(itemD1.sc);
      dummy.updateMatrix();
      lavenderInst.setMatrixAt(lvi, dummy.matrix);
      tempColor.setHex(itemD1.col);
      lavenderInst.setColorAt(lvi, tempColor);
    }
    lavenderInst.count = lavenderItems.length;
    lavenderInst.instanceMatrix.needsUpdate = true;
    if (lavenderInst.instanceColor) lavenderInst.instanceColor.needsUpdate = true;
    scene.add(lavenderInst);

    // 系統D-2: ゼラニウム赤花房・白小花・珊瑚赤ベリー実房
    var blossomUmbelGeo = Models.createBlossomUmbelGeometry();
    var blossomInst = new THREE.InstancedMesh(blossomUmbelGeo, MAT.instBlossomCluster, Math.max(1, blossomItems.length));
    for (var bsi2 = 0; bsi2 < blossomItems.length; bsi2++) {
      var itemD2 = blossomItems[bsi2];
      dummy.position.set(itemD2.x, itemD2.y, itemD2.z);
      dummy.rotation.set(0, seededRand(itemD2.seed) * Math.PI * 2, 0);
      dummy.scale.setScalar(itemD2.sc);
      dummy.updateMatrix();
      blossomInst.setMatrixAt(bsi2, dummy.matrix);
      tempColor.setHex(itemD2.col);
      blossomInst.setColorAt(bsi2, tempColor);
    }
    blossomInst.count = blossomItems.length;
    blossomInst.instanceMatrix.needsUpdate = true;
    if (blossomInst.instanceColor) blossomInst.instanceColor.needsUpdate = true;
    scene.add(blossomInst);

    // -----------------------------------------------------------------------
    // 2.11 【背景タウンハウス14棟（彫り込み4辺窓枠・バルコニー／花箱・ルーバー鎧戸・棟瓦＆破風板）】
    //      ＋ 【建物間路地奥を埋める2列目建築群5棟＆石アーチ連絡壁2箇所】
    //      ＋ 【最遠景：連続波形リッジ地形リング＆尾根糸杉シルエット44本】
    // -----------------------------------------------------------------------
    // 一様な白壁を排し、日向棟・中間棟・路地奥日陰棟で段階化した5系統外壁
    var townFacadeMats = [
      MAT.townLimestoneWall, // 0: ライムストーン (#dfd5c3)
      MAT.townOchreStucco,   // 1: 日向暖オーカー (#e8c39e)
      MAT.townRoseBrick,     // 2: テラコッタローズ (#cf9685)
      MAT.townSageStone,     // 3: 日陰セージ石 (#7d8b90)
      MAT.townHoneyStucco    // 4: 中間ハニーベージュ (#d4bea0)
    ];

    var townSpecs = [
      { x: -20.8, z: -17.2, w: 4.8, h: 6.4,  d: 4.6, floors: 3, cols: 3, matIdx: 1, roof: 'gable_tile',    rotY: 0, shutter: 0 },
      { x: -16.0, z: -16.1, w: 5.0, h: 7.2,  d: 4.8, floors: 3, cols: 3, matIdx: 0, roof: 'mansard_slate', rotY: 0, shutter: 1 },
      { x: -11.2, z: -17.6, w: 4.4, h: 5.6,  d: 4.5, floors: 2, cols: 2, matIdx: 2, roof: 'stepped_gable', rotY: 0, shutter: 2 },
      { x: -6.4,  z: -16.4, w: 5.2, h: 6.6,  d: 4.8, floors: 3, cols: 3, matIdx: 3, roof: 'hip_tile',      rotY: 0, shutter: 0 },
      { x: -1.4,  z: -17.8, w: 4.6, h: 5.5,  d: 4.6, floors: 2, cols: 3, matIdx: 4, roof: 'gable_tile',    rotY: 0, shutter: 2 },
      { x:  3.5,  z: -16.3, w: 5.0, h: 7.1,  d: 5.0, floors: 3, cols: 3, matIdx: 1, roof: 'mansard_slate', rotY: 0, shutter: 0 },
      { x:  8.5,  z: -17.5, w: 4.6, h: 5.8,  d: 4.6, floors: 2, cols: 3, matIdx: 2, roof: 'gable_tile',    rotY: 0, shutter: 1 },
      { x: 13.4,  z: -16.0, w: 5.2, h: 6.8,  d: 4.8, floors: 3, cols: 3, matIdx: 0, roof: 'stepped_gable', rotY: 0, shutter: 0 },
      { x: 18.5,  z: -17.1, w: 4.8, h: 6.4,  d: 4.6, floors: 3, cols: 3, matIdx: 3, roof: 'mansard_slate', rotY: 0, shutter: 2 },
      { x: 23.3,  z: -15.9, w: 4.6, h: 5.4,  d: 4.4, floors: 2, cols: 3, matIdx: 4, roof: 'hip_tile',      rotY: 0, shutter: 1 },
      // 左側面通り2棟 (+X向き)
      { x: -17.0, z: -10.2, w: 4.8, h: 6.8,  d: 4.5, floors: 3, cols: 3, matIdx: 2, roof: 'gable_tile',    rotY: Math.PI * 0.5, shutter: 0 },
      { x: -17.8, z: -4.6,  w: 5.4, h: 7.6,  d: 4.6, floors: 3, cols: 3, matIdx: 4, roof: 'mansard_slate', rotY: Math.PI * 0.5, shutter: 1 },
      // 右側面通り2棟 (-X向き)
      { x: 16.8,  z: -9.8,  w: 4.8, h: 6.8,  d: 4.5, floors: 3, cols: 3, matIdx: 1, roof: 'gable_tile',    rotY: -Math.PI * 0.5, shutter: 2 },
      { x: 17.6,  z: -4.2,  w: 5.2, h: 7.8,  d: 4.8, floors: 3, cols: 3, matIdx: 3, roof: 'mansard_slate', rotY: -Math.PI * 0.5, shutter: 0 }
    ];

    var winDarkTransforms = [];
    var winLitTransforms = [];
    var stoneTrimTransforms = [];
    var shutterTransforms = [];
    var ironBalconyTransforms = [];
    var flowerBoxTransforms = [];

    var shutterPalette = [
      new THREE.Color(0x274d35),
      new THREE.Color(0x243b5a),
      new THREE.Color(0x5e2730)
    ];
    var doorWoodColor = new THREE.Color(0x4c301e);

    function localToWorldMatrix(bx, by, bz, rotY, lx, ly, lz, rx, ry, rz, sx, sy, sz) {
      var cosR = Math.cos(rotY);
      var sinR = Math.sin(rotY);
      var wx = bx + lx * cosR + lz * sinR;
      var wz = bz - lx * sinR + lz * cosR;
      dummy.position.set(wx, by + ly, wz);
      dummy.rotation.set(rx, rotY + ry, rz);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      return dummy.matrix.clone();
    }

    var baseYTown = 0.04;
    for (var tbi = 0; tbi < townSpecs.length; tbi++) {
      var tb = townSpecs[tbi];
      var bGrp = new THREE.Group();
      bGrp.position.set(tb.x, baseYTown, tb.z);
      bGrp.rotation.y = tb.rotY;
      scene.add(bGrp);

      // 壁と地面の入隅を締める濃い乗算AO
      addRectAO(bGrp, 0, 0.010, 0, tb.w + 1.15, tb.d + 1.15, 0, true);

      var plinthH = 1.98;
      var basePlinth = new THREE.Mesh(
        createBeveledSlabGeometry(tb.w + 0.10, plinthH, tb.d + 0.10, 0.06, 0.03, 1.8),
        MAT.terraceGranite
      );
      basePlinth.position.y = plinthH * 0.5;
      basePlinth.castShadow = true;
      basePlinth.receiveShadow = true;
      bGrp.add(basePlinth);

      var upperH = tb.h - plinthH;
      var bodyWall = new THREE.Mesh(
        createBeveledSlabGeometry(tb.w, upperH, tb.d, 0.06, 0.03, 2.0),
        townFacadeMats[tb.matIdx]
      );
      bodyWall.position.y = plinthH + upperH * 0.5;
      bodyWall.castShadow = true;
      bodyWall.receiveShadow = true;
      bGrp.add(bodyWall);

      var storyH = upperH / Math.max(1, tb.floors - 1);
      for (var fl = 0; fl < tb.floors; fl++) {
        var cy = fl === 0 ? plinthH : plinthH + fl * storyH;
        var isEave = fl === tb.floors - 1;
        var proj = isEave ? 0.36 : 0.32;
        var ch = isEave ? 0.24 : 0.13;
        var cornice = new THREE.Mesh(
          createBeveledSlabGeometry(tb.w + proj, ch, tb.d + proj, 0.03, 0.015, 1.6),
          MAT.terraceGranite
        );
        cornice.position.y = cy;
        cornice.castShadow = true;
        bGrp.add(cornice);
      }

      // 1階彫り込み枠付き店舗開口 ＆ 木扉
      var wallFaceZ = tb.d * 0.5 + 0.05;
      var gfCols = Math.min(2, tb.cols);
      for (var gfc = 0; gfc < gfCols; gfc++) {
        var gx = (gfc - (gfCols - 1) * 0.5) * (tb.w / (gfCols + 0.3));
        // 左右縦柱枠 + 上まぐさ
        stoneTrimTransforms.push(localToWorldMatrix(tb.x, baseYTown, tb.z, tb.rotY, gx - 0.54, 1.02, wallFaceZ + 0.08, 0, 0, 0, 0.14, 1.96, 0.18));
        stoneTrimTransforms.push(localToWorldMatrix(tb.x, baseYTown, tb.z, tb.rotY, gx + 0.54, 1.02, wallFaceZ + 0.08, 0, 0, 0, 0.14, 1.96, 0.18));
        stoneTrimTransforms.push(localToWorldMatrix(tb.x, baseYTown, tb.z, tb.rotY, gx, 1.98, wallFaceZ + 0.09, 0, 0, 0, 1.26, 0.18, 0.20));

        if (gfc === 0) {
          shutterTransforms.push({
            mat: localToWorldMatrix(tb.x, baseYTown, tb.z, tb.rotY, gx, 0.98, wallFaceZ + 0.02, 0, 0, 0, 0.92, 1.84, 0.07),
            col: doorWoodColor
          });
        } else {
          var gfLit = (tbi % 2 === 0);
          var mShop = localToWorldMatrix(tb.x, baseYTown, tb.z, tb.rotY, gx, 1.06, wallFaceZ + 0.015, 0, 0, 0, 0.94, 1.62, 1);
          if (gfLit) winLitTransforms.push(mShop);
          else winDarkTransforms.push(mShop);
        }
      }

      // 上層階の彫り込み4辺石枠窓 ＋ 約35%に鋳鉄小バルコニーまたはテラコッタ花箱 ＋ ルーバー横羽根鎧戸
      var upperStories = Math.max(1, tb.floors - 1);
      var shCol = shutterPalette[tb.shutter % 3];
      var fz = tb.d * 0.5;

      for (var st = 0; st < upperStories; st++) {
        var wy = plinthH + (st + 0.52) * storyH;
        for (var wc = 0; wc < tb.cols; wc++) {
          var wx = (wc - (tb.cols - 1) * 0.5) * (tb.w / (tb.cols + 0.35));
          var wHash = seededRand(tbi * 71 + st * 19 + wc * 7 + 3);
          var isLit = wHash < 0.32;

          // ガラス面は壁際 (fz + 0.012) に引っ込め、外側の4辺石枠 (fz + 0.10〜0.14) の奥に収める
          var glassMatM = localToWorldMatrix(tb.x, baseYTown, tb.z, tb.rotY, wx, wy, fz + 0.012, 0, 0, 0, 0.70, 1.12, 1);
          if (isLit) winLitTransforms.push(glassMatM);
          else winDarkTransforms.push(glassMatM);

          // 立体4辺石フレーム：上まぐさ(Lintel)・突出窓台(Sill)・左縦枠・右縦枠 + 内側十字桟
          stoneTrimTransforms.push(localToWorldMatrix(tb.x, baseYTown, tb.z, tb.rotY, wx, wy + 0.60, fz + 0.095, 0, 0, 0, 0.96, 0.12, 0.19));
          stoneTrimTransforms.push(localToWorldMatrix(tb.x, baseYTown, tb.z, tb.rotY, wx, wy - 0.60, fz + 0.105, 0, 0, 0, 1.00, 0.10, 0.22));
          stoneTrimTransforms.push(localToWorldMatrix(tb.x, baseYTown, tb.z, tb.rotY, wx - 0.40, wy, fz + 0.075, 0, 0, 0, 0.11, 1.14, 0.15));
          stoneTrimTransforms.push(localToWorldMatrix(tb.x, baseYTown, tb.z, tb.rotY, wx + 0.40, wy, fz + 0.075, 0, 0, 0, 0.11, 1.14, 0.15));
          stoneTrimTransforms.push(localToWorldMatrix(tb.x, baseYTown, tb.z, tb.rotY, wx, wy, fz + 0.032, 0, 0, 0, 0.04, 1.10, 0.04));
          stoneTrimTransforms.push(localToWorldMatrix(tb.x, baseYTown, tb.z, tb.rotY, wx, wy + 0.08, fz + 0.032, 0, 0, 0, 0.68, 0.04, 0.04));

          // 左右のルーバー横羽根付き木製鎧戸
          for (var lr = -1; lr <= 1; lr += 2) {
            shutterTransforms.push({
              mat: localToWorldMatrix(tb.x, baseYTown, tb.z, tb.rotY, wx + lr * 0.59, wy, fz + 0.105, 0, lr * -0.18, 0, 0.29, 1.14, 0.048),
              col: shCol
            });
          }

          // 2・3階窓の約38%に鋳鉄ジュリエットバルコニー手すり、または窓下テラコッタ花箱を追加
          var accRoll = seededRand(tbi * 113 + st * 37 + wc * 17 + 9);
          if (accRoll < 0.21) {
            // 鋳鉄小バルコニー（上下横バー2本＋左右手すり＋縦子柱5本）
            ironBalconyTransforms.push(localToWorldMatrix(tb.x, baseYTown, tb.z, tb.rotY, wx, wy - 0.18, fz + 0.21, 0, 0, 0, 0.96, 0.035, 0.035));
            ironBalconyTransforms.push(localToWorldMatrix(tb.x, baseYTown, tb.z, tb.rotY, wx, wy - 0.53, fz + 0.21, 0, 0, 0, 0.96, 0.035, 0.035));
            for (var biBar = -2; biBar <= 2; biBar++) {
              ironBalconyTransforms.push(localToWorldMatrix(tb.x, baseYTown, tb.z, tb.rotY, wx + biBar * 0.20, wy - 0.355, fz + 0.21, 0, 0, 0, 0.026, 0.36, 0.026));
            }
          } else if (accRoll < 0.39) {
            // 窓下のテラコッタ花箱
            flowerBoxTransforms.push(localToWorldMatrix(tb.x, baseYTown, tb.z, tb.rotY, wx, wy - 0.67, fz + 0.18, 0, 0, 0, 0.84, 0.16, 0.18));
          }
        }

        // 露出側面壁の彫り込み4辺枠付き窓
        var sideSign = (tbi % 2 === 0) ? 1 : -1;
        var sxFace = sideSign * (tb.w * 0.5);
        for (var swi = 0; swi < 2; swi++) {
          var szOff = (swi - 0.5) * (tb.d * 0.46);
          var sideLit = seededRand(tbi * 97 + st * 29 + swi * 13) < 0.30;
          var sMatM = localToWorldMatrix(tb.x, baseYTown, tb.z, tb.rotY, sxFace + sideSign * 0.012, wy, szOff, 0, sideSign * Math.PI * 0.5, 0, 0.66, 1.06, 1);
          if (sideLit) winLitTransforms.push(sMatM);
          else winDarkTransforms.push(sMatM);
          stoneTrimTransforms.push(localToWorldMatrix(tb.x, baseYTown, tb.z, tb.rotY, sxFace + sideSign * 0.08, wy - 0.56, szOff, 0, sideSign * Math.PI * 0.5, 0, 0.86, 0.09, 0.16));
          stoneTrimTransforms.push(localToWorldMatrix(tb.x, baseYTown, tb.z, tb.rotY, sxFace + sideSign * 0.07, wy + 0.56, szOff, 0, sideSign * Math.PI * 0.5, 0, 0.84, 0.10, 0.14));
        }
      }

      // 屋根 ＋ 棟瓦（リッジキャップ）＆ 破風板（バージボード）で素ポリゴン稜線を完全解消
      if (tb.roof === 'mansard_slate') {
        var mansard = new THREE.Mesh(
          Models.createPitchedRoofGeometry(tb.w + 0.26, 1.85, tb.d + 0.26, 0.28, 0.28, 1.6),
          MAT.townSlateRoof
        );
        mansard.position.y = tb.h + 0.08;
        mansard.castShadow = true;
        bGrp.add(mansard);
        Models.addRoofTrimAndBargeboards(bGrp, tb.w + 0.26, 1.85, tb.d + 0.26, 0.28, 0.28, tb.h + 0.08, MAT.townSlateRoof, MAT.terraceGranite);

        for (var dmi = -1; dmi <= 1; dmi += 2) {
          var dxPos = dmi * (tb.w * 0.24);
          var dormerBox = new THREE.Mesh(createBeveledSlabGeometry(0.76, 0.86, 0.72, 0.03, 0.015, 1.2), MAT.townLimestoneWall);
          dormerBox.position.set(dxPos, tb.h + 0.72, tb.d * 0.38);
          bGrp.add(dormerBox);
          var dormerRoof = new THREE.Mesh(Models.createPitchedRoofGeometry(0.90, 0.44, 0.84, 0.92, 0.05, 1.0), MAT.townSlateRoof);
          dormerRoof.position.set(dxPos, tb.h + 1.15, tb.d * 0.38);
          bGrp.add(dormerRoof);

          var dWinM = localToWorldMatrix(tb.x, baseYTown, tb.z, tb.rotY, dxPos, tb.h + 0.70, tb.d * 0.38 + 0.37, 0, 0, 0, 0.46, 0.56, 1);
          if ((tbi + dmi) % 3 === 0) winLitTransforms.push(dWinM);
          else winDarkTransforms.push(dWinM);
        }
      } else if (tb.roof === 'stepped_gable') {
        var backGableRoof = new THREE.Mesh(
          Models.createPitchedRoofGeometry(tb.w + 0.16, 1.95, tb.d + 0.16, 0.94, 0.02, 1.5),
          MAT.townTerracottaRoof
        );
        backGableRoof.position.y = tb.h + 0.08;
        backGableRoof.castShadow = true;
        bGrp.add(backGableRoof);
        Models.addRoofTrimAndBargeboards(bGrp, tb.w + 0.16, 1.95, tb.d + 0.16, 0.94, 0.02, tb.h + 0.08, MAT.townTerracottaRoof, MAT.terraceGranite);

        for (var stp = 0; stp < 4; stp++) {
          var sw = tb.w * (0.86 - stp * 0.20);
          var stepSlab = new THREE.Mesh(
            createBeveledSlabGeometry(sw, 0.52, 0.34, 0.03, 0.015, 1.4),
            townFacadeMats[tb.matIdx]
          );
          stepSlab.position.set(0, tb.h + 0.32 + stp * 0.48, tb.d * 0.5 - 0.12);
          stepSlab.castShadow = true;
          bGrp.add(stepSlab);

          var stepCap = new THREE.Mesh(createBeveledSlabGeometry(sw + 0.14, 0.09, 0.44, 0.02, 0.01, 1.2), MAT.terraceGranite);
          stepCap.position.set(0, tb.h + 0.58 + stp * 0.48, tb.d * 0.5 - 0.12);
          bGrp.add(stepCap);
        }
      } else if (tb.roof === 'hip_tile') {
        var hipRoof = new THREE.Mesh(
          Models.createPitchedRoofGeometry(tb.w + 0.32, 1.65, tb.d + 0.32, 0.42, 0.85, 1.5),
          MAT.townTerracottaRoof
        );
        hipRoof.position.y = tb.h + 0.08;
        hipRoof.castShadow = true;
        bGrp.add(hipRoof);
        Models.addRoofTrimAndBargeboards(bGrp, tb.w + 0.32, 1.65, tb.d + 0.32, 0.42, 0.85, tb.h + 0.08, MAT.townTerracottaRoof, MAT.terraceGranite);
      } else {
        var gableRoof = new THREE.Mesh(
          Models.createPitchedRoofGeometry(tb.w + 0.30, 1.68, tb.d + 0.30, 0.04, 0.92, 1.5),
          MAT.townTerracottaRoof
        );
        gableRoof.position.y = tb.h + 0.08;
        gableRoof.castShadow = true;
        bGrp.add(gableRoof);
        Models.addRoofTrimAndBargeboards(bGrp, tb.w + 0.30, 1.68, tb.d + 0.30, 0.04, 0.92, tb.h + 0.08, MAT.townTerracottaRoof, MAT.terraceGranite);
      }

      if (tbi % 3 !== 2) {
        var chX = (tbi % 2 === 0 ? -1 : 1) * (tb.w * 0.30);
        var tChim = new THREE.Mesh(createBeveledSlabGeometry(0.52, 1.45, 0.52, 0.03, 0.015, 1.2), MAT.bakeryBrickWall);
        tChim.position.set(chX, tb.h + 1.55, -0.35);
        tChim.castShadow = true;
        bGrp.add(tChim);
        var tPot = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.13, 0.28, 10), MAT.townTerracottaRoof);
        tPot.position.set(chX, tb.h + 2.40, -0.35);
        bGrp.add(tPot);
      }
    }

    // --- 【2列目（セカンドロウ）建築群5棟 ＆ 石造アーチ連絡壁2箇所】 ---
    // 1列目10棟の隙間から地面裏や遠景が直接抜けない重層的なヨーロッパ旧市街を構成
    var secondRowSpecs = [
      { x: -18.4, z: -24.2, w: 6.4, h: 6.8, d: 4.8, matIdx: 3, slate: false },
      { x:  -9.0, z: -24.8, w: 6.8, h: 7.6, d: 5.0, matIdx: 4, slate: true  },
      { x:   0.8, z: -25.4, w: 6.6, h: 7.2, d: 4.8, matIdx: 3, slate: false },
      { x:  10.8, z: -24.6, w: 6.6, h: 7.5, d: 5.0, matIdx: 2, slate: true  },
      { x:  20.6, z: -24.0, w: 6.2, h: 6.6, d: 4.6, matIdx: 3, slate: false }
    ];
    for (var sri = 0; sri < secondRowSpecs.length; sri++) {
      var sr = secondRowSpecs[sri];
      var srGrp = new THREE.Group();
      srGrp.position.set(sr.x, baseYTown, sr.z);
      scene.add(srGrp);

      var srBody = new THREE.Mesh(createBeveledSlabGeometry(sr.w, sr.h, sr.d, 0.06, 0.03, 2.0), townFacadeMats[sr.matIdx]);
      srBody.position.y = sr.h * 0.5;
      srBody.castShadow = true;
      srBody.receiveShadow = true;
      srGrp.add(srBody);

      var srCornice = new THREE.Mesh(createBeveledSlabGeometry(sr.w + 0.32, 0.24, sr.d + 0.32, 0.04, 0.02, 1.6), MAT.terraceGranite);
      srCornice.position.y = sr.h;
      srGrp.add(srCornice);

      var srRoofMat = sr.slate ? MAT.townSlateRoof : MAT.townTerracottaRoof;
      var srRoof = new THREE.Mesh(Models.createPitchedRoofGeometry(sr.w + 0.34, 2.05, sr.d + 0.34, 0.12, 0.88, 1.6), srRoofMat);
      srRoof.position.y = sr.h + 0.10;
      srGrp.add(srRoof);
      Models.addRoofTrimAndBargeboards(srGrp, sr.w + 0.34, 2.05, sr.d + 0.34, 0.12, 0.88, sr.h + 0.10, srRoofMat, MAT.terraceGranite);

      // 2列目建物の高層彫り込み窓
      for (var srFl = 0; srFl < 2; srFl++) {
        var srWy = sr.h - 3.4 + srFl * 1.85;
        for (var srWc = -1; srWc <= 1; srWc++) {
          var srWx = srWc * 1.65;
          var srFz = sr.d * 0.5;
          var srWinM = localToWorldMatrix(sr.x, baseYTown, sr.z, 0, srWx, srWy, srFz + 0.015, 0, 0, 0, 0.72, 1.12, 1);
          if (((sri + srFl + srWc + 3) % 3) === 0) winLitTransforms.push(srWinM);
          else winDarkTransforms.push(srWinM);
          stoneTrimTransforms.push(localToWorldMatrix(sr.x, baseYTown, sr.z, 0, srWx, srWy + 0.60, srFz + 0.09, 0, 0, 0, 0.94, 0.11, 0.16));
          stoneTrimTransforms.push(localToWorldMatrix(sr.x, baseYTown, sr.z, 0, srWx, srWy - 0.60, srFz + 0.09, 0, 0, 0, 0.96, 0.10, 0.18));
        }
      }
    }

    // 1列目建物同士を路地上で繋ぐ石造アーチ連絡壁 2箇所 (x = -8.85, x = +6.05)
    var alleyBridgeXs = [-8.85, 6.05];
    for (var abi = 0; abi < alleyBridgeXs.length; abi++) {
      var abX = alleyBridgeXs[abi];
      var abGrp = new THREE.Group();
      abGrp.position.set(abX, baseYTown, -17.0);
      scene.add(abGrp);

      var abWall = new THREE.Mesh(createBeveledSlabGeometry(2.4, 3.2, 0.52, 0.04, 0.02, 1.6), MAT.townSageStone);
      abWall.position.y = 4.6;
      abWall.castShadow = true;
      abGrp.add(abWall);

      var abArch = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.18, 10, 20, Math.PI), MAT.terraceGranite);
      abArch.position.set(0, 2.95, 0.20);
      abGrp.add(abArch);

      var abCap = new THREE.Mesh(createBeveledSlabGeometry(2.55, 0.16, 0.64, 0.03, 0.015, 1.4), MAT.terraceGranite);
      abCap.position.y = 6.24;
      abGrp.add(abCap);

      addRectAO(scene, abX, baseYTown + 0.008, -17.2, 2.6, 3.8, 0, true);
    }

    // 収集した街並み窓・立体枠・ルーバー鎧戸・バルコニー・花箱の一括 InstancedMesh 構築
    var unitPlaneGeo = new THREE.PlaneGeometry(1, 1);
    var unitBoxGeo = applyWorldBoxUV(new THREE.BoxGeometry(1, 1, 1), 1.0);
    var louverShutterGeo = Models.createLouveredShutterGeometry();

    var townWinDarkInst = new THREE.InstancedMesh(unitPlaneGeo, MAT.instTownWindowDark, Math.max(1, winDarkTransforms.length));
    for (var wdi = 0; wdi < winDarkTransforms.length; wdi++) townWinDarkInst.setMatrixAt(wdi, winDarkTransforms[wdi]);
    townWinDarkInst.count = winDarkTransforms.length;
    townWinDarkInst.instanceMatrix.needsUpdate = true;
    scene.add(townWinDarkInst);

    var townWinLitInst = new THREE.InstancedMesh(unitPlaneGeo, MAT.instTownWindowLit, Math.max(1, winLitTransforms.length));
    for (var wli = 0; wli < winLitTransforms.length; wli++) townWinLitInst.setMatrixAt(wli, winLitTransforms[wli]);
    townWinLitInst.count = winLitTransforms.length;
    townWinLitInst.instanceMatrix.needsUpdate = true;
    scene.add(townWinLitInst);

    var townTrimInst = new THREE.InstancedMesh(unitBoxGeo, MAT.instTownStoneTrim, Math.max(1, stoneTrimTransforms.length));
    townTrimInst.castShadow = true;
    townTrimInst.receiveShadow = true;
    for (var sti = 0; sti < stoneTrimTransforms.length; sti++) townTrimInst.setMatrixAt(sti, stoneTrimTransforms[sti]);
    townTrimInst.count = stoneTrimTransforms.length;
    townTrimInst.instanceMatrix.needsUpdate = true;
    scene.add(townTrimInst);

    var townShutterInst = new THREE.InstancedMesh(louverShutterGeo, MAT.instTownShutterWood, Math.max(1, shutterTransforms.length));
    townShutterInst.castShadow = true;
    for (var shi = 0; shi < shutterTransforms.length; shi++) {
      townShutterInst.setMatrixAt(shi, shutterTransforms[shi].mat);
      townShutterInst.setColorAt(shi, shutterTransforms[shi].col);
    }
    townShutterInst.count = shutterTransforms.length;
    townShutterInst.instanceMatrix.needsUpdate = true;
    if (townShutterInst.instanceColor) townShutterInst.instanceColor.needsUpdate = true;
    scene.add(townShutterInst);

    var townIronInst = new THREE.InstancedMesh(unitBoxGeo, MAT.instTownIronWork, Math.max(1, ironBalconyTransforms.length));
    for (var ibi = 0; ibi < ironBalconyTransforms.length; ibi++) townIronInst.setMatrixAt(ibi, ironBalconyTransforms[ibi]);
    townIronInst.count = ironBalconyTransforms.length;
    townIronInst.instanceMatrix.needsUpdate = true;
    scene.add(townIronInst);

    var townFlowerBoxInst = new THREE.InstancedMesh(unitBoxGeo, MAT.instTownFlowerBox, Math.max(1, flowerBoxTransforms.length));
    for (var fbi = 0; fbi < flowerBoxTransforms.length; fbi++) townFlowerBoxInst.setMatrixAt(fbi, flowerBoxTransforms[fbi]);
    townFlowerBoxInst.count = flowerBoxTransforms.length;
    townFlowerBoxInst.instanceMatrix.needsUpdate = true;
    scene.add(townFlowerBoxInst);

    // 遠景ランドマーク：石造りの鐘楼スパイア塔（文字・数字ゼロ）
    var bellTowerGroup = new THREE.Group();
    bellTowerGroup.position.set(4.5, 0, -34.0);
    scene.add(bellTowerGroup);

    var btShaft = new THREE.Mesh(createBeveledSlabGeometry(3.5, 9.6, 3.5, 0.08, 0.04, 2.0), MAT.townLimestoneWall);
    btShaft.position.y = 4.8;
    bellTowerGroup.add(btShaft);

    for (var btx = -1; btx <= 1; btx += 2) {
      for (var btz = -1; btz <= 1; btz += 2) {
        var buttress = new THREE.Mesh(createBeveledSlabGeometry(0.45, 12.2, 0.45, 0.04, 0.02, 1.6), MAT.terraceGranite);
        buttress.position.set(btx * 1.68, 6.1, btz * 1.68);
        bellTowerGroup.add(buttress);
      }
    }
    var btMidBand = new THREE.Mesh(createBeveledSlabGeometry(4.0, 0.24, 4.0, 0.04, 0.02, 1.6), MAT.terraceGranite);
    btMidBand.position.y = 9.6;
    bellTowerGroup.add(btMidBand);

    for (var bpS = -1; bpS <= 1; bpS += 2) {
      for (var bpZ = -1; bpZ <= 1; bpZ += 2) {
        var bPillar = new THREE.Mesh(createBeveledSlabGeometry(0.68, 2.8, 0.68, 0.04, 0.02, 1.4), MAT.townLimestoneWall);
        bPillar.position.set(bpS * 1.32, 11.0, bpZ * 1.32);
        bellTowerGroup.add(bPillar);
      }
    }
    var belfryArch = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.16, 10, 20, Math.PI), MAT.terraceGranite);
    belfryArch.position.set(0, 11.45, 1.56);
    bellTowerGroup.add(belfryArch);

    var bronzeBell = new THREE.Mesh(new THREE.ConeGeometry(0.52, 0.78, 16), MAT.warmBrassMetal);
    bronzeBell.position.set(0, 11.2, 0);
    bellTowerGroup.add(bronzeBell);

    var stoneRoseRing = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.10, 10, 24), MAT.terraceGranite);
    stoneRoseRing.position.set(0, 7.6, 1.78);
    bellTowerGroup.add(stoneRoseRing);

    var btTopCornice = new THREE.Mesh(createBeveledSlabGeometry(4.15, 0.28, 4.15, 0.05, 0.02, 1.6), MAT.terraceGranite);
    btTopCornice.position.y = 12.45;
    bellTowerGroup.add(btTopCornice);

    var btSpire = new THREE.Mesh(new THREE.ConeGeometry(2.15, 4.25, 8), MAT.townSlateRoof);
    btSpire.position.y = 14.70;
    bellTowerGroup.add(btSpire);
    var btFinial = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), MAT.warmBrassMetal);
    btFinial.position.y = 16.85;
    bellTowerGroup.add(btFinial);

    // --- 【最遠景丘陵の全面刷新】石壁テクスチャ張り楕円半球を完全廃止し、連続波形リッジ地形リング＋糸杉シルエット44本へ ---
    var ridgeData = Models.createDistantRidgeRingGeometry();
    var distantRidgeMesh = new THREE.Mesh(ridgeData.geometry, MAT.distantHillFoliage);
    scene.add(distantRidgeMesh);

    var cypressGeo = Models.createDistantCypressGeometry();
    var cypressCount = Math.min(44, ridgeData.crestPoints.length);
    var distantCypressInst = new THREE.InstancedMesh(cypressGeo, MAT.instDistantCypress, Math.max(1, cypressCount));
    for (var cyi = 0; cyi < cypressCount; cyi++) {
      var cpIdx = Math.floor((cyi / cypressCount) * ridgeData.crestPoints.length);
      var cpt = ridgeData.crestPoints[cpIdx];
      var isBroadWood = (cyi % 3 === 1);
      var cySc = 0.85 + seededRand(8100 + cyi) * 0.55;
      dummy.position.set(
        cpt.x + (seededRand(8200 + cyi) - 0.5) * 2.2,
        cpt.y - 0.35,
        cpt.z + (seededRand(8300 + cyi) - 0.5) * 1.8
      );
      dummy.rotation.set(0, seededRand(8400 + cyi) * Math.PI * 2, 0);
      dummy.scale.set(isBroadWood ? cySc * 1.85 : cySc * 0.92, isBroadWood ? cySc * 0.72 : cySc * 1.18, isBroadWood ? cySc * 1.85 : cySc * 0.92);
      dummy.updateMatrix();
      distantCypressInst.setMatrixAt(cyi, dummy.matrix);

      var cyTone = 0.78 + seededRand(8500 + cyi) * 0.32;
      tempColor.setRGB(0.14 * cyTone, 0.21 * cyTone, 0.20 * cyTone);
      distantCypressInst.setColorAt(cyi, tempColor);
    }
    distantCypressInst.count = cypressCount;
    distantCypressInst.instanceMatrix.needsUpdate = true;
    if (distantCypressInst.instanceColor) distantCypressInst.instanceColor.needsUpdate = true;
    scene.add(distantCypressInst);

    // -----------------------------------------------------------------------
    // 2.12 小雨メッシュ (InstancedMesh: 110個) ＋ 誘導・リップル光輪
    // -----------------------------------------------------------------------
    var rainGeo = createCapsuleLatheGeometry(0.011, 0.007, 0.28, 8, 3);
    var rainInst = new THREE.InstancedMesh(rainGeo, MAT.instRaindropStreak, 110);
    var rainDrops = [];
    for (var ri = 0; ri < 110; ri++) {
      rainDrops.push({
        x: -11 + ((ri * 37) % 220) * 0.1,
        y: ((ri * 53) % 100) * 0.1,
        z: -6 + ((ri * 29) % 140) * 0.1,
        speed: 7.5 + (ri % 5) * 0.9
      });
    }
    rainInst.visible = false;
    scene.add(rainInst);

    var targetGlowMesh = new THREE.Mesh(gShared.aoDisc, MAT.stageTargetGlow);
    targetGlowMesh.position.set(-5.3, 0.024, -2.65);
    targetGlowMesh.scale.set(2.1, 1, 2.1);
    scene.add(targetGlowMesh);

    var moveRippleMesh = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.28, 28), MAT.stageTargetGlow);
    moveRippleMesh.rotation.x = -Math.PI * 0.5;
    moveRippleMesh.position.y = 0.026;
    moveRippleMesh.visible = false;
    scene.add(moveRippleMesh);

    // -----------------------------------------------------------------------
    // 2.13 【登場人物8名】身長差（主人公 1.12m 〜 先頭紳士 1.78m）・楕円断面衣装・2関節腕・大型固有持ち物
    // -----------------------------------------------------------------------
    var playerRig = Models.buildCharacterRig(MAT, MAT.protagonistCoralCloth, {
      targetHeight: 1.12,
      isChild: true,
      headScale: 1.10,
      widthX: 1.02,
      depthZ: 0.98,
      garmentStyle: 'flare_cape',
      collarType: 'scarf',
      scarfMat: MAT.charKnitCream,
      buttonStyle: 'toggles',
      headwear: 'coral_beret',
      hairMat: MAT.charHairChestnut,
      shoeStyle: 'yellow_rainboot',
      eyeScale: 1.14
    });
    scene.add(playerRig.root);

    // 主人公の左前腕に抱える焼き立てパン包み ＆ 右手首に差す8本骨傘
    var playerCarriedBread = Models.buildBreadLootProp(MAT, true);
    playerCarriedBread.position.set(0.05, -0.04, 0.08);
    playerCarriedBread.rotation.set(0.35, 0.2, -0.3);
    playerCarriedBread.visible = false;
    playerRig.elbowLPivot.add(playerCarriedBread);

    var playerShabbyUmbrella = Models.buildUmbrellaProp(MAT, MAT.shabbyGreyUmbrellaCloth, true, true);
    playerShabbyUmbrella.position.set(0.02, -0.04, 0.05);
    playerShabbyUmbrella.rotation.x = 0.85;
    playerShabbyUmbrella.visible = false;
    playerRig.wristR.add(playerShabbyUmbrella);

    var playerCrimsonUmbrella = Models.buildUmbrellaProp(MAT, MAT.protagonistCoralCloth, true, false);
    playerCrimsonUmbrella.position.set(0.02, -0.04, 0.05);
    playerCrimsonUmbrella.rotation.x = 0.85;
    playerCrimsonUmbrella.visible = false;
    playerRig.wristR.add(playerCrimsonUmbrella);

    var adultConfigs = [
      // 1. 行列先頭紳士：身長 1.78m（超長身・痩せ型 X 0.86 × Z 0.78）、濃紺ロングトレンチ、左脇の白い朝刊ロール紙＋右手の真鍮懐中時計
      {
        id: 'queue_1_front',
        role: 'queue_front',
        x: -5.45,
        z: -1.75,
        visOffsetX: -0.04,
        visOffsetZ: 0.03,
        swayPhase: 0.3,
        coat: MAT.adultNavyWool,
        profile: {
          targetHeight: 1.78,
          widthX: 0.86,
          depthZ: 0.78,
          garmentStyle: 'long_trench',
          hasBelt: true,
          collarType: 'lapel',
          headwear: 'fedora',
          hairMat: MAT.charHairSilver,
          glasses: 'brass',
          trouserMat: MAT.charTrousersWool,
          shoeStyle: 'black_oxford',
          propType: 'newspaper_and_watch',
          idlePose: 'gentleman_watch'
        },
        baseRange: 3.8,
        baseHalfFov: 0.50,
        baseAngle: -Math.PI * 0.48,
        distractAngle: Math.PI * 0.92,
        cyclePeriod: 5.0,
        lookRatio: 0.48
      },
      // 2. 行列2番目マダム：身長 1.54m（大柄ふくよか X 1.30 × Z 1.24）、深緑Aラインケープ、食材入り大型マルシェかご＋右肘張り腰当て
      {
        id: 'queue_2_mid',
        role: 'queue',
        x: -5.85,
        z: -0.05,
        visOffsetX: 0.06,
        visOffsetZ: -0.04,
        swayPhase: 1.9,
        coat: MAT.adultOliveWool,
        profile: {
          targetHeight: 1.54,
          widthX: 1.30,
          depthZ: 1.24,
          garmentStyle: 'aline_plump',
          collarType: 'shawl',
          scarfMat: MAT.charKnitCream,
          headwear: 'chignon',
          hairMat: MAT.charHairChestnut,
          skinMat: MAT.charSkinRosy,
          shoeStyle: 'heeled_boot',
          propType: 'marche_basket_full',
          idlePose: 'madam_akimbo_basket'
        },
        baseRange: 3.2,
        baseHalfFov: 0.45,
        baseAngle: -Math.PI * 0.62,
        distractAngle: -0.15,
        cyclePeriod: 4.8,
        lookRatio: 0.42,
        phaseOffset: 1.4
      },
      // 3. 行列3番目青年：身長 1.71m（逆三角形・広肩長脚 X 1.22 × Z 0.86）、辛子色ブルゾン＋サンドベージュチノパン、濃紺バックパック＋見開きガイド本
      {
        id: 'queue_3_mid',
        role: 'queue',
        x: -6.15,
        z: 1.55,
        visOffsetX: -0.06,
        visOffsetZ: 0.05,
        swayPhase: 3.4,
        coat: MAT.adultMustardWool,
        profile: {
          targetHeight: 1.71,
          widthX: 1.22,
          depthZ: 0.86,
          garmentStyle: 'short_jacket',
          collarType: 'lapel',
          headwear: 'curly_cluster',
          hairMat: MAT.charHairDark,
          thickBrows: true,
          trouserMat: MAT.sandChinoMat,
          shoeStyle: 'work_boot',
          propType: 'backpack_and_book',
          idlePose: 'youth_reading_book'
        },
        baseRange: 3.3,
        baseHalfFov: 0.45,
        baseAngle: -Math.PI * 0.58,
        distractAngle: 2.65,
        cyclePeriod: 5.2,
        lookRatio: 0.44,
        phaseOffset: 2.7
      },
      // 4. 行列4番目年配女性：身長 1.38m（小柄・円背 前傾 0.19rad）、葡萄色ミディコート＋プリーツロングスカート、右手の曲木ステッキ＋左手のハンドバッグ
      {
        id: 'queue_4_back',
        role: 'queue',
        x: -6.48,
        z: 3.15,
        visOffsetX: 0.05,
        visOffsetZ: -0.03,
        swayPhase: 4.8,
        coat: MAT.adultPlumWool,
        profile: {
          targetHeight: 1.38,
          widthX: 0.98,
          depthZ: 0.96,
          garmentStyle: 'cape_midi',
          collarType: 'shawl',
          scarfMat: MAT.charKnitCream,
          headwear: 'silver_bob',
          hairMat: MAT.charHairSilver,
          trouserMat: MAT.pleatedSkirtWool,
          propType: 'cane_and_handbag',
          idlePose: 'elder_cane_lean'
        },
        baseRange: 3.2,
        baseHalfFov: 0.44,
        baseAngle: -Math.PI * 0.55,
        distractAngle: -Math.PI * 0.88,
        cyclePeriod: 4.6,
        lookRatio: 0.45,
        phaseOffset: 0.8
      },
      // 5. 傘の持ち主：身長 1.68m（胸腹が厚い恰幅紳士 X 1.12 × Z 1.24）、深エンジダブルブレスト、大型クラフト紙買い物袋＋空を仰ぎ額にかざす右手
      {
        id: 'umbrella_owner',
        role: 'umbrella_watcher',
        x: 2.25,
        z: -1.55,
        visOffsetX: 0,
        visOffsetZ: 0,
        swayPhase: 2.2,
        coat: MAT.adultClaretWool,
        profile: {
          targetHeight: 1.68,
          widthX: 1.12,
          depthZ: 1.24,
          garmentStyle: 'classic_coat',
          collarType: 'scarf',
          scarfMat: MAT.warmPlaidScarf,
          buttonStyle: 'double_brass',
          headwear: 'parted_mustache',
          hairMat: MAT.charHairAuburn,
          propType: 'kraft_grocery_bag',
          idlePose: 'sky_watcher_visor'
        },
        baseRange: 5.1,
        baseHalfFov: 0.50,
        baseAngle: Math.PI * 1.12,
        distractAngle: 0.35,
        cyclePeriod: 5.0,
        lookRatio: 0.45,
        phaseOffset: 1.1
      },
      // 6. 広場散歩客：身長 1.64m（軽快スポーティ X 1.04 × Z 0.84）、スレート青パーカ＋ライトグレー細身パンツ＋白ソールスニーカー、サコッシュ＋湯気付き白カフェカップ
      {
        id: 'plaza_stroller',
        role: 'stroller',
        x: -0.6,
        z: 2.8,
        visOffsetX: 0,
        visOffsetZ: 0,
        swayPhase: 0.9,
        coat: MAT.adultSlateCloth,
        profile: {
          targetHeight: 1.64,
          widthX: 1.04,
          depthZ: 0.84,
          garmentStyle: 'parka_mid',
          collarType: 'hood',
          headwear: 'tousled_blonde',
          hairMat: MAT.charHairBlonde,
          skinMat: MAT.charSkinRosy,
          trouserMat: MAT.lightGreySlacks,
          shoeStyle: 'sneaker_whitesole',
          propType: 'sacoche_and_coffee',
          idlePose: 'stroller_coffee'
        },
        baseRange: 4.8,
        baseHalfFov: 0.48,
        baseAngle: 0,
        patrolA: { x: -1.4, z: 3.2 },
        patrolB: { x: 2.5, z: 2.4 }
      },
      // 7. エレベーター乗客：身長 1.75m（長身シャープ X 1.06 × Z 0.82）、青緑ティールステンカラー＋ハンチング帽、大型キャメル革ブリーフケース＋腕時計覗き込み
      {
        id: 'elevator_passenger',
        role: 'passenger',
        x: 3.6,
        z: 4.2,
        visOffsetX: 0,
        visOffsetZ: 0,
        swayPhase: 1.5,
        coat: MAT.adultTealWool,
        profile: {
          targetHeight: 1.75,
          widthX: 1.06,
          depthZ: 0.82,
          garmentStyle: 'long_trench',
          hasBelt: true,
          collarType: 'lapel',
          headwear: 'flat_cap',
          hairMat: MAT.charHairDark,
          glasses: 'dark',
          propType: 'camel_briefcase_and_watch',
          idlePose: 'commuter_wristwatch'
        },
        baseRange: 6.4,
        baseHalfFov: 0.46,
        baseAngle: -0.8
      }
    ];

    var adults = [];
    var strollerCupSteam = null;

    for (var ai = 0; ai < adultConfigs.length; ai++) {
      var ac = adultConfigs[ai];
      var rig = Models.buildCharacterRig(MAT, ac.coat, ac.profile);
      rig.root.position.set(ac.x + (ac.visOffsetX || 0), 0, ac.z + (ac.visOffsetZ || 0));
      scene.add(rig.root);

      if (rig.cafeCupWorldAnchor) {
        var cupWisp = Models.createSteamWispUnit(MAT.steamPuffMat);
        scene.add(cupWisp.group);
        strollerCupSteam = {
          anchor: rig.cafeCupWorldAnchor,
          group: cupWisp.group,
          mat: cupWisp.mat
        };
      }

      var coneGeo = createGazeSectorGeometry(ac.baseHalfFov, ac.baseRange);
      var coneMesh = new THREE.Mesh(coneGeo, MAT.gazeConeCalm);
      coneMesh.position.set(0, 0, 0);
      rig.root.add(coneMesh);

      adults.push({
        id: ac.id,
        role: ac.role,
        cfg: ac,
        rig: rig,
        coneMesh: coneMesh,
        x: ac.x,
        z: ac.z,
        isDistractedNow: false,
        gazeAngle: ac.baseAngle,
        scheduledGazeAngle: ac.baseAngle,
        baseRange: ac.baseRange,
        baseHalfFov: ac.baseHalfFov,
        sensitivity: 1.0,
        suspicion: 0,
        alertState: 'CALM',
        propagatedFromId: null,
        focusPoint: null,
        propagationTimer: 0,
        walkPhase: ai * 0.9,
        strollT: 0.25,
        strollDir: 1,
        lookingAtElevatorGap: false
      });
    }

    // =========================================================================
    // 3. ゲーム状態モデル（単一真実源・3段階進行・2種戦利品蓄積・完全維持）
    // =========================================================================
    var QUEUE_TAIL_POS = { x: -7.15, z: 4.95 };
    var STAGE_TARGETS = {
      1: { x: -5.30, z: -2.65, radius: 1.25 },
      2: { x: 0.40, z: -2.15, radius: 1.30 },
      3: { x: 6.20, z: -2.55, radius: 1.25 }
    };

    var gameState = {
      round: 1,
      stage: 1,
      arrivalStateId: 'STATE_QUEUE_TAIL_READY',
      nextExecutableOps: ['DRAG_MOVE_OR_HIDE', 'TAP_COVER_OR_TARGET'],
      bankedBreadCount: 0,
      bankedUmbrellaCount: 0,
      timeElapsed: 0,
      penaltyTimer: 0,
      celebrationTimer: 0,
      sharedFailTimer: 0,
      rippleTimer: 0,
      player: {
        x: QUEUE_TAIL_POS.x,
        y: 0,
        z: QUEUE_TAIL_POS.z,
        facingYaw: -Math.PI * 0.5,
        targetX: QUEUE_TAIL_POS.x,
        targetZ: QUEUE_TAIL_POS.z,
        isMoving: false,
        pendingStageAction: false,
        isHidden: false,
        activeCoverId: null,
        isSafeTailZone: true,
        inElevator: false,
        carriedBread: false,
        hasMatchingUmbrella: false,
        actionMode: 'IDLE',
        actionPulseTimer: 0,
        buttonMashTimer: 0,
        crouchBlend: 0,
        walkCycle: 0
      },
      elevator: {
        doorCloseProgress: 0,
        cabHeight: 0.08,
        buttonDepress: 0,
        tapCountThisAttempt: 0,
        passengerActive: false,
        passengerDist: 6.8
      },
      cameraCtrl: {
        userYaw: 0,
        userPitch: 0,
        lookAt: new THREE.Vector3(-3.8, 1.55, 0.8),
        pos: new THREE.Vector3(-5.2, 7.5, 14.8)
      }
    };

    function getElevatorPassenger() {
      for (var i = 0; i < adults.length; i++) {
        if (adults[i].id === 'elevator_passenger') return adults[i];
      }
      return adults[adults.length - 1];
    }

    function updatePlayerCoverStatus() {
      var p = gameState.player;
      if (p.inElevator) {
        p.isHidden = false;
        p.activeCoverId = null;
        p.isSafeTailZone = false;
        return;
      }

      var foundCover = null;
      for (var i = 0; i < coverSpots.length; i++) {
        var cs = coverSpots[i];
        var d = Math.hypot(p.x - cs.x, p.z - cs.z);
        if (d <= cs.radius * 0.86) {
          foundCover = cs;
          break;
        }
      }

      var wasHidden = p.isHidden;
      p.isHidden = !!foundCover;
      p.activeCoverId = foundCover ? foundCover.id : null;
      p.isSafeTailZone = Math.hypot(p.x - QUEUE_TAIL_POS.x, p.z - QUEUE_TAIL_POS.z) <= 1.25 && gameState.stage === 1;

      if (p.isHidden && !wasHidden) {
        gameState.arrivalStateId = 'STATE_COVER_CONCEALED';
        gameState.nextExecutableOps = ['DRAG_EMERGE_FROM_COVER', 'WAIT_FOR_GAZE_OPENING'];
        Sound.crouchHide();
      }
    }

    function clampWalkablePosition(x, z) {
      var cx = clamp(x, -10.8, 8.2);
      var cz = clamp(z, -4.2, 6.6);
      if (cx < -2.7 && cz < -2.92) {
        cz = -2.92;
      }
      if (gameState.stage < 3 && cx > 4.95 && cz < -1.55) {
        cx = 4.95;
      }
      return { x: cx, z: cz };
    }

    function addBankedTrophiesToTerrace() {
      gameState.bankedBreadCount += 1;
      gameState.bankedUmbrellaCount += 1;

      var idxB = gameState.bankedBreadCount - 1;
      var breadTrophy = Models.buildBreadLootProp(MAT, false);
      var ringR = Math.min(0.28, 0.11 * ((idxB % 5) ? 1 : 0) + (idxB % 5) * 0.032);
      var ringAng = idxB * 2.25;
      var stackLayer = Math.floor(idxB / 5);
      breadTrophy.position.set(
        Math.cos(ringAng) * ringR,
        0.02 + stackLayer * 0.105,
        Math.sin(ringAng) * ringR
      );
      breadTrophy.rotation.y = ringAng + 0.6;
      bankedBreadGroup.add(breadTrophy);

      var idxU = gameState.bankedUmbrellaCount - 1;
      var umbTrophy = Models.buildUmbrellaProp(MAT, MAT.protagonistCoralCloth, false, false);
      var uAng = idxU * 1.95;
      var uRad = Math.min(0.21, 0.07 + (idxU % 6) * 0.024);
      umbTrophy.position.set(Math.cos(uAng) * uRad, 0.06, Math.sin(uAng) * uRad);
      umbTrophy.rotation.set(Math.sin(uAng) * 0.15, uAng, -Math.cos(uAng) * 0.15);
      bankedUmbrellaGroup.add(umbTrophy);
    }

    function triggerCaughtResetToQueueTail() {
      var p = gameState.player;
      gameState.arrivalStateId = 'STATE_CAUGHT_RETURNED_TO_TAIL';
      gameState.nextExecutableOps = ['WAIT_PENALTY_RETURN_THEN_STAGE1_STEALTH'];
      gameState.penaltyTimer = 1.65;

      p.carriedBread = false;
      p.hasMatchingUmbrella = false;
      p.inElevator = false;
      p.isMoving = false;
      p.pendingStageAction = false;
      p.buttonMashTimer = 0;
      p.actionMode = 'CAUGHT_SHRUNK';

      playerCarriedBread.visible = false;
      playerCrimsonUmbrella.visible = false;
      playerShabbyUmbrella.visible = false;

      counterTargetBread.visible = true;
      standTargetCrimsonUmbrella.visible = true;
      standLeftBehindShabbyUmbrella.visible = false;

      gameState.elevator.doorCloseProgress = 0;
      gameState.elevator.cabHeight = 0.08;
      gameState.elevator.passengerActive = false;
      gameState.elevator.tapCountThisAttempt = 0;

      Sound.caughtComical();
    }

    function finishPenaltyReturnToTail() {
      var p = gameState.player;
      gameState.stage = 1;
      p.x = QUEUE_TAIL_POS.x;
      p.y = 0;
      p.z = QUEUE_TAIL_POS.z;
      p.targetX = QUEUE_TAIL_POS.x;
      p.targetZ = QUEUE_TAIL_POS.z;
      p.facingYaw = -Math.PI * 0.5;
      p.actionMode = 'IDLE';
      p.isHidden = false;
      p.activeCoverId = null;
      p.isSafeTailZone = true;
      rainInst.visible = false;

      for (var i = 0; i < adults.length; i++) {
        adults[i].suspicion = 0;
        adults[i].alertState = 'CALM';
        adults[i].propagatedFromId = null;
        adults[i].focusPoint = null;
        adults[i].propagationTimer = 0;
      }
      var pass = getElevatorPassenger();
      pass.x = 3.6;
      pass.z = 4.2;

      gameState.arrivalStateId = 'STATE_QUEUE_TAIL_READY';
      gameState.nextExecutableOps = ['DRAG_MOVE_OR_HIDE', 'TAP_COVER_OR_TARGET'];
    }

    function triggerSharedRideFailure() {
      var p = gameState.player;
      gameState.sharedFailTimer = 1.15;

      p.inElevator = false;
      p.x = 5.25;
      p.z = -0.35;
      p.targetX = 5.25;
      p.targetZ = -0.35;
      p.isMoving = false;
      p.buttonMashTimer = 0;
      p.actionMode = 'EXPOSED_STAND';
      updatePlayerCoverStatus();

      gameState.arrivalStateId = 'STATE_SHARED_RIDE_FAILED';
      gameState.nextExecutableOps = ['REENTER_ELEVATOR_AND_MASH_CLOSE'];

      gameState.elevator.doorCloseProgress = 0;
      gameState.elevator.tapCountThisAttempt = 0;
      gameState.elevator.passengerActive = false;

      var pass = getElevatorPassenger();
      pass.x = 3.6;
      pass.z = 4.2;
      pass.suspicion = 0;
      pass.alertState = 'CALM';

      Sound.sharedFail();
    }

    function startNextRoundFromQueueTail() {
      var p = gameState.player;
      gameState.round += 1;
      gameState.stage = 1;
      gameState.celebrationTimer = 0;

      p.x = QUEUE_TAIL_POS.x;
      p.y = 0;
      p.z = QUEUE_TAIL_POS.z;
      p.targetX = QUEUE_TAIL_POS.x;
      p.targetZ = QUEUE_TAIL_POS.z;
      p.facingYaw = -Math.PI * 0.5;
      p.inElevator = false;
      p.carriedBread = false;
      p.hasMatchingUmbrella = false;
      p.isMoving = false;
      p.pendingStageAction = false;
      p.buttonMashTimer = 0;
      p.actionMode = 'IDLE';
      p.isHidden = false;
      p.activeCoverId = null;
      p.isSafeTailZone = true;

      playerCarriedBread.visible = false;
      playerCrimsonUmbrella.visible = false;
      playerShabbyUmbrella.visible = false;

      counterTargetBread.visible = true;
      standTargetCrimsonUmbrella.visible = true;
      standLeftBehindShabbyUmbrella.visible = false;
      rainInst.visible = false;

      gameState.elevator.doorCloseProgress = 0;
      gameState.elevator.cabHeight = 0.08;
      gameState.elevator.passengerActive = false;
      gameState.elevator.tapCountThisAttempt = 0;

      for (var i = 0; i < adults.length; i++) {
        adults[i].suspicion = 0;
        adults[i].alertState = 'CALM';
        adults[i].focusPoint = null;
        adults[i].propagationTimer = 0;
      }
      var pass = getElevatorPassenger();
      pass.x = 3.6;
      pass.z = 4.2;

      gameState.arrivalStateId = 'STATE_QUEUE_TAIL_READY';
      gameState.nextExecutableOps = ['DRAG_MOVE_OR_HIDE', 'TAP_COVER_OR_TARGET'];
    }

    // =========================================================================
    // 4. 入力変数を直接評価するインタラクティブ状態遷移関数（不変維持）
    // =========================================================================
    function evaluateStageActionInput(inputVars) {
      if (gameState.penaltyTimer > 0) {
        return gameState.arrivalStateId;
      }
      if (gameState.celebrationTimer > 0) {
        if (gameState.celebrationTimer <= 2.6) {
          startNextRoundFromQueueTail();
        }
        return gameState.arrivalStateId;
      }

      var p = gameState.player;
      var envState = {
        playerInElevator: p.inElevator,
        doorCloseProgress: gameState.elevator.doorCloseProgress,
        roundAlertScale: 1.0 + Math.min(0.35, (gameState.round - 1) * 0.07),
        propagationRadius: 6.6
      };

      if (gameState.stage === 1) {
        var t1 = STAGE_TARGETS[1];
        var distToSlot = Math.hypot(inputVars.worldX - t1.x, inputVars.worldZ - t1.z);
        if (distToSlot <= t1.radius + 0.55) {
          p.x = t1.x;
          p.z = t1.z;
          p.isHidden = false;
          p.isSafeTailZone = false;
          p.actionMode = 'CUTTING_QUEUE';

          var exp1 = Gaze.computeInstantExposure(p, adults, occluders, envState);
          if (exp1.maxIntensity >= 0.85) {
            for (var i = 0; i < adults.length; i++) {
              if (adults[i].id === exp1.primaryWitnessId) {
                adults[i].suspicion = 1.02;
                adults[i].alertState = 'CAUGHT';
                adults[i].focusPoint = { x: p.x, z: p.z };
              }
            }
            Gaze.propagateAttention(adults, occluders, 0.16, 6.6);
            triggerCaughtResetToQueueTail();
            return gameState.arrivalStateId;
          }

          p.carriedBread = true;
          p.actionPulseTimer = 0.45;
          p.actionMode = 'EXPOSED_STAND';
          counterTargetBread.visible = false;
          playerCarriedBread.visible = true;
          playerShabbyUmbrella.visible = true;
          rainInst.visible = true;

          gameState.stage = 2;
          gameState.arrivalStateId = 'STATE_STAGE1_BREAD_ACQUIRED';
          gameState.nextExecutableOps = ['DRAG_TO_PLAZA_COVER', 'TAP_UMBRELLA_STAND_SWAP'];
          Sound.snagBread();
          return gameState.arrivalStateId;
        }
      }

      if (gameState.stage === 2) {
        var t2 = STAGE_TARGETS[2];
        var distToStand = Math.hypot(inputVars.worldX - t2.x, inputVars.worldZ - t2.z);
        if (distToStand <= t2.radius + 0.55) {
          p.x = t2.x;
          p.z = t2.z + 0.42;
          p.isHidden = false;
          p.actionMode = 'SWAPPING_UMBRELLA';

          var exp2 = Gaze.computeInstantExposure(p, adults, occluders, envState);
          if (exp2.maxIntensity >= 0.85) {
            for (var j = 0; j < adults.length; j++) {
              if (adults[j].id === exp2.primaryWitnessId) {
                adults[j].suspicion = 1.02;
                adults[j].alertState = 'CAUGHT';
                adults[j].focusPoint = { x: p.x, z: p.z };
              }
            }
            Gaze.propagateAttention(adults, occluders, 0.16, 6.6);
            triggerCaughtResetToQueueTail();
            return gameState.arrivalStateId;
          }

          p.hasMatchingUmbrella = true;
          p.actionPulseTimer = 0.45;
          p.actionMode = 'EXPOSED_STAND';
          playerShabbyUmbrella.visible = false;
          playerCrimsonUmbrella.visible = true;
          standTargetCrimsonUmbrella.visible = false;
          standLeftBehindShabbyUmbrella.visible = true;

          gameState.stage = 3;
          gameState.elevator.doorCloseProgress = 0.0;
          gameState.elevator.passengerActive = true;
          var pass = getElevatorPassenger();
          pass.x = 3.5;
          pass.z = 4.25;
          pass.suspicion = 0;
          pass.alertState = 'CALM';

          gameState.arrivalStateId = 'STATE_STAGE2_UMBRELLA_SWAPPED';
          gameState.nextExecutableOps = ['ENTER_ELEVATOR_CAB', 'MASH_CLOSE_BUTTON_WHEN_UNWATCHED'];
          Sound.swapUmbrella();
          return gameState.arrivalStateId;
        }
      }

      if (gameState.stage === 3) {
        var t3 = STAGE_TARGETS[3];
        if (!p.inElevator) {
          var distToCab = Math.hypot(inputVars.worldX - t3.x, inputVars.worldZ - t3.z);
          if (distToCab <= t3.radius + 0.65) {
            p.x = 6.35;
            p.z = -2.45;
            p.facingYaw = Math.PI * 0.5;
            p.inElevator = true;
            p.isMoving = false;
            p.isHidden = false;
            p.actionMode = 'INNOCENT_IDLE';
            gameState.elevator.passengerActive = true;
            gameState.arrivalStateId = 'STATE_ELEVATOR_BOARDED';
            gameState.nextExecutableOps = ['TAP_MASH_CLOSE_BUTTON', 'PAUSE_TAPS_WHEN_WATCHED'];
            return gameState.arrivalStateId;
          }
        } else if (inputVars.tapIncrement > 0) {
          var ev = gameState.elevator;
          ev.tapCountThisAttempt += 1;
          ev.buttonDepress = 1.0;
          p.buttonMashTimer = 0.40;
          p.actionMode = 'MASHING_BUTTON';
          ev.doorCloseProgress = clamp(ev.doorCloseProgress + inputVars.tapIncrement, 0, 1.0);
          Sound.buttonTap(ev.doorCloseProgress);

          envState.playerInElevator = true;
          envState.doorCloseProgress = ev.doorCloseProgress;
          var exp3 = Gaze.computeInstantExposure(p, adults, occluders, envState);
          if (exp3.maxIntensity > 0) {
            for (var k = 0; k < adults.length; k++) {
              if (adults[k].id === exp3.primaryWitnessId) {
                adults[k].suspicion = clamp(adults[k].suspicion + 0.34 * exp3.maxIntensity * 0.45, 0, 1.05);
                adults[k].focusPoint = { x: p.x, z: p.z };
                if (adults[k].suspicion >= Gaze.CAUGHT_THRESHOLD) {
                  adults[k].alertState = 'CAUGHT';
                } else if (adults[k].suspicion >= Gaze.NOTICE_THRESHOLD) {
                  adults[k].alertState = 'NOTICE';
                }
              }
            }
            Gaze.propagateAttention(adults, occluders, 0.14, 6.6);
          }

          var maxS = 0;
          for (var m = 0; m < adults.length; m++) {
            if (adults[m].suspicion > maxS) maxS = adults[m].suspicion;
          }
          if (maxS >= Gaze.CAUGHT_THRESHOLD) {
            triggerCaughtResetToQueueTail();
            return gameState.arrivalStateId;
          }

          if (ev.doorCloseProgress >= 1.0 && ev.passengerDist > 0.65 && maxS < Gaze.CAUGHT_THRESHOLD) {
            ev.doorCloseProgress = 1.0;
            p.actionMode = 'TERRACE_VICTORY';
            p.buttonMashTimer = 0;
            addBankedTrophiesToTerrace();
            gameState.celebrationTimer = 4.2;
            gameState.arrivalStateId = 'STATE_TERRACE_TROPHY_BANKED';
            gameState.nextExecutableOps = ['TAP_OR_DRAG_START_NEXT_ROUND'];
            Sound.terraceTriumph();
            return gameState.arrivalStateId;
          }
        }
      }

      return gameState.arrivalStateId;
    }

    // =========================================================================
    // 5. ポインタ入力（タップ＆ドラッグ操作体系完全維持・前景非干渉）
    // =========================================================================
    var raycaster = new THREE.Raycaster();
    var pointerNDC = new THREE.Vector2();
    var pointerState = {
      active: false,
      pointerId: null,
      mode: 'NONE',
      startX: 0,
      startY: 0,
      lastX: 0,
      lastY: 0,
      movedDist: 0,
      downWorld: null
    };

    function screenToGroundWorld(clientX, clientY) {
      var rect = canvas.getBoundingClientRect();
      pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNDC, camera);

      if (gameState.stage === 3 && gameState.player.inElevator) {
        var cabHits = raycaster.intersectObjects([closeButtonCapMesh, buttonBezel, doorLeftMesh, doorRightMesh, cabFloor], true);
        if (cabHits.length > 0) {
          return { hitKind: 'ELEVATOR_BUTTON', x: 6.35, z: -2.45 };
        }
      }

      var hits = raycaster.intersectObject(groundHitPlane, false);
      if (hits.length > 0) {
        var pt = hits[0].point;
        if (Math.abs(pt.x) <= 13.5 && pt.z >= -6.5 && pt.z <= 8.5) {
          return { hitKind: 'GROUND', x: pt.x, z: pt.z };
        }
      }
      return { hitKind: 'SKY_OR_OUTER', x: 0, z: 0 };
    }

    function assignMoveTarget(wx, wz, checkStageTarget) {
      var p = gameState.player;
      if (gameState.penaltyTimer > 0) return;
      if (gameState.celebrationTimer > 0) {
        if (gameState.celebrationTimer <= 2.6) {
          startNextRoundFromQueueTail();
        }
        return;
      }

      var stTarget = STAGE_TARGETS[gameState.stage];
      if (checkStageTarget && stTarget) {
        var dTarget = Math.hypot(wx - stTarget.x, wz - stTarget.z);
        if (dTarget <= stTarget.radius + 0.55) {
          var playerToTarget = Math.hypot(p.x - stTarget.x, p.z - stTarget.z);
          if (playerToTarget <= 2.75) {
            evaluateStageActionInput({
              stage: gameState.stage,
              worldX: stTarget.x,
              worldZ: stTarget.z,
              tapIncrement: 0.165
            });
            return;
          } else {
            var clampedT = clampWalkablePosition(stTarget.x, stTarget.z + (gameState.stage === 2 ? 0.42 : 0));
            p.targetX = clampedT.x;
            p.targetZ = clampedT.z;
            p.isMoving = true;
            p.pendingStageAction = true;
            moveRippleMesh.position.set(clampedT.x, 0.026, clampedT.z);
            moveRippleMesh.visible = true;
            gameState.rippleTimer = 0.45;
            return;
          }
        }
      }

      for (var i = 0; i < coverSpots.length; i++) {
        var cs = coverSpots[i];
        if (Math.hypot(wx - cs.x, wz - cs.z) <= cs.radius * 0.95) {
          wx = lerp(wx, cs.x, 0.65);
          wz = lerp(wz, cs.z, 0.65);
          break;
        }
      }

      var clamped = clampWalkablePosition(wx, wz);
      p.targetX = clamped.x;
      p.targetZ = clamped.z;
      p.isMoving = true;
      p.pendingStageAction = false;
      if (p.inElevator && Math.hypot(clamped.x - 6.2, clamped.z + 2.5) > 1.6) {
        p.inElevator = false;
      }

      moveRippleMesh.position.set(clamped.x, 0.026, clamped.z);
      moveRippleMesh.visible = true;
      gameState.rippleTimer = 0.45;
    }

    canvas.addEventListener('pointerdown', function (ev) {
      ev.preventDefault();
      Sound.unlock();

      if (gameState.celebrationTimer > 0) {
        if (gameState.celebrationTimer <= 2.6) {
          startNextRoundFromQueueTail();
        }
        return;
      }
      if (gameState.penaltyTimer > 0) return;

      pointerState.active = true;
      pointerState.pointerId = ev.pointerId;
      pointerState.startX = pointerState.lastX = ev.clientX;
      pointerState.startY = pointerState.lastY = ev.clientY;
      pointerState.movedDist = 0;

      try {
        canvas.setPointerCapture(ev.pointerId);
      } catch (e) {}

      var hit = screenToGroundWorld(ev.clientX, ev.clientY);
      pointerState.downWorld = hit;

      if (gameState.stage === 3 && gameState.player.inElevator) {
        if (hit.hitKind === 'ELEVATOR_BUTTON' || (hit.hitKind === 'GROUND' && Math.hypot(hit.x - 6.2, hit.z + 2.4) < 2.5)) {
          pointerState.mode = 'ELEVATOR_TAP';
          evaluateStageActionInput({
            stage: 3,
            worldX: 6.35,
            worldZ: -2.45,
            tapIncrement: 0.165
          });
          return;
        }
      }

      var rect = canvas.getBoundingClientRect();
      var relY = (ev.clientY - rect.top) / Math.max(1, rect.height);
      if (hit.hitKind === 'SKY_OR_OUTER' || relY < 0.18) {
        pointerState.mode = 'CAMERA_ORBIT';
      } else {
        pointerState.mode = 'WORLD_MOVE';
        assignMoveTarget(hit.x, hit.z, false);
      }
    });

    canvas.addEventListener('pointermove', function (ev) {
      if (!pointerState.active || ev.pointerId !== pointerState.pointerId) return;
      ev.preventDefault();

      var dx = ev.clientX - pointerState.lastX;
      var dy = ev.clientY - pointerState.lastY;
      pointerState.lastX = ev.clientX;
      pointerState.lastY = ev.clientY;
      pointerState.movedDist += Math.hypot(dx, dy);

      if (pointerState.mode === 'CAMERA_ORBIT') {
        gameState.cameraCtrl.userYaw = clamp(gameState.cameraCtrl.userYaw - dx * 0.0055, -0.82, 0.82);
        gameState.cameraCtrl.userPitch = clamp(gameState.cameraCtrl.userPitch + dy * 0.0042, -0.22, 0.30);
      } else if (pointerState.mode === 'WORLD_MOVE' && pointerState.movedDist > 6) {
        var hit = screenToGroundWorld(ev.clientX, ev.clientY);
        if (hit.hitKind === 'GROUND') {
          assignMoveTarget(hit.x, hit.z, false);
        }
      } else if (pointerState.mode === 'ELEVATOR_TAP' && pointerState.movedDist > 26) {
        gameState.cameraCtrl.userYaw = clamp(gameState.cameraCtrl.userYaw - dx * 0.0045, -0.65, 0.65);
      }
    });

    function handlePointerEnd(ev) {
      if (!pointerState.active || ev.pointerId !== pointerState.pointerId) return;
      pointerState.active = false;
      try {
        canvas.releasePointerCapture(ev.pointerId);
      } catch (e) {}

      if (pointerState.movedDist < 14 && pointerState.mode === 'WORLD_MOVE' && pointerState.downWorld && pointerState.downWorld.hitKind === 'GROUND') {
        assignMoveTarget(pointerState.downWorld.x, pointerState.downWorld.z, true);
      }
      pointerState.mode = 'NONE';
    }

    canvas.addEventListener('pointerup', handlePointerEnd);
    canvas.addEventListener('pointercancel', handlePointerEnd);

    // =========================================================================
    // 6. フレーム更新ループ（視線伝播・2関節個別ポーズ・店内パン職人・湯気・水紋・カメラ）
    // =========================================================================
    var stepSoundAccum = 0;

    function updateAdultsSchedule(dt, t) {
      for (var i = 0; i < adults.length; i++) {
        var a = adults[i];
        var cfg = a.cfg;

        if (a.role === 'queue_front' || a.role === 'queue' || a.role === 'umbrella_watcher') {
          var cyc = ((t + (cfg.phaseOffset || 0)) % cfg.cyclePeriod) / cfg.cyclePeriod;
          var distracted = cyc > (1.0 - cfg.lookRatio);
          a.isDistractedNow = distracted;
          a.scheduledGazeAngle = distracted ? cfg.distractAngle : cfg.baseAngle;

          if (a.role === 'queue_front') {
            pigeonLead.position.y = distracted ? Math.abs(Math.sin(t * 9.5)) * 0.13 : 0;
            pigeonLead.rotation.y = Math.sin(t * 2.2) * 0.75;
            pigeonMate.rotation.x = Math.max(0, Math.sin(t * 7.8 + 0.8)) * 0.36;
            pigeonMate.rotation.y = Math.cos(t * 1.7) * 0.35;
          }
        } else if (a.role === 'stroller') {
          if (a.alertState === 'CALM' && gameState.penaltyTimer <= 0) {
            a.strollT += a.strollDir * dt * 0.22;
            if (a.strollT >= 1) {
              a.strollT = 1;
              a.strollDir = -1;
            } else if (a.strollT <= 0) {
              a.strollT = 0;
              a.strollDir = 1;
            }
            var nx = lerp(cfg.patrolA.x, cfg.patrolB.x, a.strollT);
            var nz = lerp(cfg.patrolA.z, cfg.patrolB.z, a.strollT);
            a.scheduledGazeAngle = Math.atan2(nz - a.z, nx - a.x);
            a.x = nx;
            a.z = nz;
            a.walkPhase += dt * 6.5;
          }
        } else if (a.role === 'passenger') {
          var ev = gameState.elevator;
          if (gameState.stage === 3 && ev.passengerActive && gameState.celebrationTimer <= 0 && gameState.penaltyTimer <= 0) {
            var doorCenter = { x: 6.2, z: -1.45 };
            var dx = doorCenter.x - a.x;
            var dz = doorCenter.z - a.z;
            var dist = Math.hypot(dx, dz);
            ev.passengerDist = dist;

            var hurry = 0.72 + ev.doorCloseProgress * 0.42;
            if (dist > 0.58) {
              a.x += (dx / dist) * hurry * dt;
              a.z += (dz / dist) * hurry * dt;
              a.walkPhase += dt * 8.0;
            }

            var pCycle = (t % 2.8) / 2.8;
            var toCabAngle = Math.atan2(-2.45 - a.z, 6.35 - a.x);
            if (pCycle < 0.56) {
              a.lookingAtElevatorGap = false;
              a.scheduledGazeAngle = toCabAngle + 1.12;
            } else {
              a.lookingAtElevatorGap = true;
              a.scheduledGazeAngle = toCabAngle;
            }

            if (dist <= 0.64 && ev.doorCloseProgress < 1.0 && gameState.player.inElevator && a.suspicion < Gaze.CAUGHT_THRESHOLD) {
              triggerSharedRideFailure();
            }
          } else {
            a.lookingAtElevatorGap = false;
            a.scheduledGazeAngle = -0.9;
            ev.passengerDist = Math.hypot(6.2 - a.x, -1.45 - a.z);
          }
        }
      }
    }

    function updatePlayerAndWorld(dt) {
      gameState.timeElapsed += dt;
      var t = gameState.timeElapsed;
      var p = gameState.player;
      var ev = gameState.elevator;

      if (gameState.rippleTimer > 0) {
        gameState.rippleTimer = Math.max(0, gameState.rippleTimer - dt);
        var rs = 1 + (0.45 - gameState.rippleTimer) * 2.4;
        moveRippleMesh.scale.setScalar(rs);
        if (gameState.rippleTimer <= 0) moveRippleMesh.visible = false;
      }

      if (gameState.sharedFailTimer > 0) {
        gameState.sharedFailTimer = Math.max(0, gameState.sharedFailTimer - dt);
      }

      if (gameState.penaltyTimer > 0) {
        gameState.penaltyTimer -= dt;
        p.x = lerp(p.x, QUEUE_TAIL_POS.x, dt * 3.2);
        p.z = lerp(p.z, QUEUE_TAIL_POS.z, dt * 3.2);
        p.y = 0;
        if (gameState.penaltyTimer <= 0) {
          finishPenaltyReturnToTail();
        }
      } else if (gameState.celebrationTimer > 0) {
        gameState.celebrationTimer -= dt;
        ev.cabHeight = lerp(ev.cabHeight, 4.55, dt * 3.0);
        p.y = ev.cabHeight;
        if (ev.cabHeight > 4.15) {
          p.x = lerp(p.x, 3.35, dt * 2.8);
          p.z = lerp(p.z, -2.35, dt * 2.8);
          p.facingYaw = lerp(p.facingYaw, 0.35, dt * 4.0);
        }
        if (gameState.celebrationTimer <= 0) {
          startNextRoundFromQueueTail();
        }
      } else {
        if (p.actionPulseTimer > 0) {
          p.actionPulseTimer = Math.max(0, p.actionPulseTimer - dt);
        }

        if (p.inElevator) {
          if (p.buttonMashTimer > 0) {
            p.buttonMashTimer = Math.max(0, p.buttonMashTimer - dt);
            p.actionMode = 'MASHING_BUTTON';
          } else {
            p.actionMode = 'INNOCENT_IDLE';
          }
          if (ev.doorCloseProgress > 0 && ev.doorCloseProgress < 1.0) {
            ev.doorCloseProgress = Math.max(0, ev.doorCloseProgress - dt * 0.115);
          }
        } else if (p.isMoving) {
          var mdx = p.targetX - p.x;
          var mdz = p.targetZ - p.z;
          var mdist = Math.hypot(mdx, mdz);
          var speed = 4.35;
          if (mdist <= 0.10) {
            p.x = p.targetX;
            p.z = p.targetZ;
            p.isMoving = false;
            updatePlayerCoverStatus();

            if (p.pendingStageAction) {
              p.pendingStageAction = false;
              var st = STAGE_TARGETS[gameState.stage];
              if (st) {
                evaluateStageActionInput({
                  stage: gameState.stage,
                  worldX: st.x,
                  worldZ: st.z,
                  tapIncrement: 0.165
                });
              }
            }
          } else {
            var stepLen = Math.min(mdist, speed * dt);
            p.x += (mdx / mdist) * stepLen;
            p.z += (mdz / mdist) * stepLen;
            p.facingYaw = Gaze.lerpAngle(p.facingYaw, Math.atan2(mdz, mdx), dt * 12);
            p.walkCycle += dt * 11.5;
            updatePlayerCoverStatus();

            stepSoundAccum += stepLen;
            if (stepSoundAccum > 1.05) {
              stepSoundAccum = 0;
              Sound.step();
            }

            var curTarget = STAGE_TARGETS[gameState.stage];
            if (curTarget && Math.hypot(p.x - curTarget.x, p.z - curTarget.z) <= 0.72) {
              p.isMoving = false;
              evaluateStageActionInput({
                stage: gameState.stage,
                worldX: curTarget.x,
                worldZ: curTarget.z,
                tapIncrement: 0.165
              });
            }
          }
          if (!p.inElevator && p.actionPulseTimer <= 0) {
            p.actionMode = p.isHidden ? 'IDLE' : (p.isMoving ? 'SNEAKING_MOVE' : (p.isSafeTailZone ? 'IDLE' : 'EXPOSED_STAND'));
          }
        } else {
          updatePlayerCoverStatus();
          if (p.actionPulseTimer <= 0) {
            p.actionMode = p.isHidden || p.isSafeTailZone ? 'IDLE' : 'EXPOSED_STAND';
          }
        }

        updateAdultsSchedule(dt, t);

        var gazeRes = Gaze.stepGazeSystem(
          adults,
          p,
          occluders,
          {
            playerInElevator: p.inElevator,
            doorCloseProgress: ev.doorCloseProgress,
            roundAlertScale: 1.0 + Math.min(0.35, (gameState.round - 1) * 0.07),
            propagationRadius: 6.6
          },
          dt
        );

        for (var ni = 0; ni < adults.length; ni++) {
          if (adults[ni].justAlerted) {
            Sound.noticePing();
            break;
          }
        }

        if (gazeRes.isCaught && gameState.penaltyTimer <= 0) {
          triggerCaughtResetToQueueTail();
        }
      }

      // ---------------------------------------------------------------------
      // 主人公の2関節しのび足姿勢・前傾 0.12 rad 更新
      // ---------------------------------------------------------------------
      p.crouchBlend = lerp(p.crouchBlend, p.isHidden ? 1.0 : 0.0, dt * 11);
      playerRig.root.position.set(p.x, p.y, p.z);
      playerRig.root.rotation.y = Math.PI * 0.5 - p.facingYaw;

      var smugScale = Math.min(0.14, gameState.bankedBreadCount * 0.025);
      var pSwing = 0;
      if (p.actionMode === 'CAUGHT_SHRUNK') {
        playerRig.bodyPivot.position.y = -0.14;
        playerRig.bodyPivot.rotation.set(0.15, 0, 0);
        playerRig.bodyPivot.scale.set(0.94, 0.86, 0.94);
        playerRig.headPivot.rotation.set(0.35, 0, 0);
        playerRig.armLPivot.rotation.set(-0.25, 0, 0.18);
        playerRig.elbowLPivot.rotation.set(-1.15, 0, 0);
        playerRig.armRPivot.rotation.set(-0.25, 0, -0.18);
        playerRig.elbowRPivot.rotation.set(-1.15, 0, 0);
      } else if (p.actionMode === 'TERRACE_VICTORY') {
        var hop = Math.abs(Math.sin(t * 8.5)) * 0.18;
        playerRig.bodyPivot.position.y = hop;
        playerRig.bodyPivot.rotation.set(-0.04, 0, 0);
        playerRig.bodyPivot.scale.set(1.03, 1.04, 1.03);
        playerRig.headPivot.rotation.set(-0.15, 0, 0);
        playerRig.armLPivot.rotation.set(-2.2 + Math.sin(t * 10) * 0.25, 0, 0.20);
        playerRig.elbowLPivot.rotation.set(-0.45, 0, 0);
        playerRig.armRPivot.rotation.set(-2.2 - Math.sin(t * 10) * 0.25, 0, -0.20);
        playerRig.elbowRPivot.rotation.set(-0.45, 0, 0);
      } else if (p.actionMode === 'MASHING_BUTTON') {
        playerRig.bodyPivot.position.y = 0;
        playerRig.bodyPivot.rotation.set(0.10, 0, 0);
        playerRig.bodyPivot.scale.set(1, 1, 1);
        playerRig.armRPivot.rotation.set(-0.95 + Math.sin(t * 36) * 0.35, 0, -0.15);
        playerRig.elbowRPivot.rotation.set(-0.95 - Math.sin(t * 36) * 0.35, 0, 0);
        playerRig.armLPivot.rotation.set(-0.25, 0, 0.18);
        playerRig.elbowLPivot.rotation.set(-1.05, 0, 0);
        playerRig.headPivot.rotation.set(0, -0.25, 0);
      } else if (p.inElevator && p.actionMode === 'INNOCENT_IDLE') {
        playerRig.bodyPivot.position.y = Math.sin(t * 3.2) * 0.02;
        playerRig.bodyPivot.rotation.set(0.02, 0, 0);
        playerRig.bodyPivot.scale.set(1, 1 + smugScale * 0.4, 1);
        playerRig.armLPivot.rotation.set(0.28, 0, 0.20);
        playerRig.elbowLPivot.rotation.set(-0.85, 0, -0.35);
        playerRig.armRPivot.rotation.set(-0.45, 0, -0.14);
        playerRig.elbowRPivot.rotation.set(-1.10, 0, 0);
        playerRig.headPivot.rotation.set(-0.18, Math.sin(t * 2.4) * 0.22, 0);
      } else {
        pSwing = p.isMoving ? Math.sin(p.walkCycle) * 0.56 : 0;
        var sneakLean = 0.12 + (p.isMoving ? 0.05 : 0);
        var bob = p.isMoving ? Math.abs(Math.cos(p.walkCycle)) * 0.05 : Math.sin(t * 2.6) * (0.014 + smugScale * 0.10);
        playerRig.bodyPivot.position.y = -p.crouchBlend * 0.20 + bob;
        playerRig.bodyPivot.rotation.x = sneakLean + p.crouchBlend * 0.14;
        playerRig.bodyPivot.scale.set(1 + p.crouchBlend * 0.05, 1 - p.crouchBlend * 0.18, 1 + p.crouchBlend * 0.05);
        playerRig.legL.rotation.x = pSwing;
        playerRig.legR.rotation.x = -pSwing;

        if (p.carriedBread) {
          playerRig.armLPivot.rotation.set(-0.42, 0, 0.22);
          playerRig.elbowLPivot.rotation.set(-1.32, 0.28, 0);
        } else {
          playerRig.armLPivot.rotation.set(-pSwing * 0.55 - 0.18, 0, 0.18);
          playerRig.elbowLPivot.rotation.set(-0.88, 0, 0);
        }

        if (gameState.stage >= 2) {
          playerRig.armRPivot.rotation.set(-0.52, 0, -0.14);
          playerRig.elbowRPivot.rotation.set(-1.12, -0.15, 0);
        } else {
          playerRig.armRPivot.rotation.set(pSwing * 0.55 - 0.18, 0, -0.18);
          playerRig.elbowRPivot.rotation.set(-0.88, 0, 0);
        }
        playerRig.headPivot.rotation.set(-0.08 + p.crouchBlend * -0.16 - smugScale, 0, 0);
      }
      playerRig.aoShoeL.position.z = 0.03 - pSwing * 0.13;
      playerRig.aoShoeR.position.z = 0.03 + pSwing * 0.13;

      // エレベーター・滑車・ワイヤー更新
      elevatorCab.position.y = ev.cabHeight;
      elevatorInteriorLight.position.y = ev.cabHeight + 2.15;
      elevatorPulleyWheel.rotation.x = -ev.cabHeight * 2.55;

      var cabRoofTopY = ev.cabHeight + 2.48;
      var cableLen = Math.max(0.25, 8.12 - cabRoofTopY);
      var cableMidY = (8.12 + cabRoofTopY) * 0.5;
      hoistCableL.position.set(0, cableMidY, -0.36);
      hoistCableL.scale.set(1, cableLen, 1);
      hoistCableR.position.set(0, cableMidY, 0.36);
      hoistCableR.scale.set(1, cableLen, 1);

      var openOffset = lerp(0.94, 0.485, ev.doorCloseProgress);
      doorLeftMesh.position.x = -openOffset;
      doorRightMesh.position.x = openOffset;

      ev.buttonDepress = Math.max(0, ev.buttonDepress - dt * 5.5);
      closeButtonCapMesh.position.x = -0.04 + ev.buttonDepress * 0.032;

      // ---------------------------------------------------------------------
      // 大人7名の2関節（肘曲げ 30°〜105°）固有姿勢・体重移動・視線コーン更新
      // ---------------------------------------------------------------------
      for (var ai = 0; ai < adults.length; ai++) {
        var ad = adults[ai];
        var arig = ad.rig;
        var vox = ad.cfg.visOffsetX || 0;
        var voz = ad.cfg.visOffsetZ || 0;
        arig.root.position.set(ad.x + vox, 0, ad.z + voz);
        arig.root.rotation.y = Math.PI * 0.5 - ad.gazeAngle;

        var isOutraged = ad.alertState === 'CAUGHT' || ad.alertState === 'OUTRAGED';
        var isAlert = ad.alertState === 'NOTICE' || ad.alertState === 'PROPAGATED';
        var phase = ad.cfg.swayPhase || 0;

        if (isOutraged) {
          ad.coneMesh.material = MAT.gazeConeOutrage;
          ad.coneMesh.scale.set(1.18, 1, 1.15);
        } else if (isAlert || ad.lookingAtElevatorGap) {
          ad.coneMesh.material = MAT.gazeConeAlert;
          ad.coneMesh.scale.set(ad.alertState === 'PROPAGATED' ? 1.22 : 1.08, 1, 1.12);
        } else {
          ad.coneMesh.material = MAT.gazeConeCalm;
          ad.coneMesh.scale.set(1, 1, 1);
        }

        if (isOutraged) {
          arig.cheekL.visible = true;
          arig.cheekR.visible = true;
          var puff = 0.88 + Math.sin(t * 18 + ai) * 0.22;
          arig.cheekL.scale.setScalar(puff);
          arig.cheekR.scale.setScalar(puff);
          arig.bodyPivot.position.y = Math.abs(Math.sin(t * 11 + ai)) * 0.20;
          arig.bodyPivot.rotation.set(0, 0, 0);
          arig.armLPivot.rotation.set(-2.2 + Math.sin(t * 16 + ai) * 0.45, 0, 0.28);
          arig.elbowLPivot.rotation.set(-0.55, 0, 0);
          arig.armRPivot.rotation.set(-2.2 - Math.sin(t * 16 + ai) * 0.45, 0, -0.28);
          arig.elbowRPivot.rotation.set(-0.55, 0, 0);
          arig.headPivot.rotation.set(0, 0, 0);
          arig.browL.rotation.z = Math.PI * 0.5 - 0.38;
          arig.browR.rotation.z = Math.PI * 0.5 + 0.38;
        } else {
          arig.cheekL.visible = false;
          arig.cheekR.visible = false;
          var walkMoving =
            (ad.role === 'stroller' && ad.alertState === 'CALM') ||
            (ad.role === 'passenger' && gameState.stage === 3 && ev.passengerActive && ev.passengerDist > 0.6);
          var aswing = walkMoving ? Math.sin(ad.walkPhase) * 0.48 : 0;

          if (arig.idlePose === 'gentleman_watch' && !walkMoving) {
            // 先頭紳士：片脚重心（右足を0.08m前出し）
            arig.legL.rotation.x = 0.08;
            arig.legR.rotation.x = -0.18;
            arig.aoShoeL.position.z = 0.00;
            arig.aoShoeR.position.z = 0.08;
          } else {
            arig.legL.rotation.x = aswing;
            arig.legR.rotation.x = -aswing;
            arig.aoShoeL.position.z = 0.03 - aswing * 0.13;
            arig.aoShoeR.position.z = 0.03 + aswing * 0.13;
          }

          var swayZ = walkMoving ? 0 : Math.sin(t * 1.4 + phase) * 0.022;
          var breathY = walkMoving ? Math.abs(Math.cos(ad.walkPhase)) * 0.04 : Math.sin(t * 2.1 + phase) * 0.008;
          arig.bodyPivot.position.y = isAlert ? 0.05 : breathY;
          arig.bodyPivot.rotation.z = isAlert ? 0 : swayZ;

          if (isAlert) {
            arig.bodyPivot.rotation.x = 0.08;
            arig.armLPivot.rotation.set(-0.55, 0, 0.22);
            arig.elbowLPivot.rotation.set(-1.15, 0, 0);
            arig.armRPivot.rotation.set(-0.55, 0, -0.22);
            arig.elbowRPivot.rotation.set(-1.15, 0, 0);
            arig.headPivot.rotation.set(-0.05, 0, 0);
          } else if (arig.idlePose === 'gentleman_watch') {
            // 1. 先頭紳士：少し猫背S字、左肘曲げで朝刊ロールを脇に挟み、右肘95°曲げで懐中時計／顎元へ
            arig.bodyPivot.rotation.x = 0.07;
            arig.armLPivot.rotation.set(-0.14, 0, 0.16);
            arig.elbowLPivot.rotation.set(-1.28, -0.18, 0);
            arig.armRPivot.rotation.set(-0.34, 0, -0.18);
            arig.elbowRPivot.rotation.set(-1.66 + Math.sin(t * 1.5) * 0.05, -0.26, 0);
            arig.headPivot.rotation.set(ad.isDistractedNow ? 0.18 : 0.12, 0, ad.isDistractedNow ? 0.10 : -0.04);
          } else if (arig.idlePose === 'madam_akimbo_basket') {
            // 2. 2番目マダム：左肘90°前曲げで大型マルシェかご、右肘を外へ張って右手を腰に当てる堂々立ち
            arig.bodyPivot.rotation.x = -0.04;
            arig.armLPivot.rotation.set(-0.22, 0, 0.18);
            arig.elbowLPivot.rotation.set(-1.54 + Math.sin(t * 1.6 + phase) * 0.04, 0.12, 0);
            arig.armRPivot.rotation.set(0.10, 0, -0.72);
            arig.elbowRPivot.rotation.set(-0.45, 0, 1.38);
            arig.headPivot.rotation.set(-0.04 + Math.sin(t * 1.3 + phase) * 0.03, 0, 0.04);
          } else if (arig.idlePose === 'youth_reading_book') {
            // 3. 3番目青年：両肘を前に85°曲げて胸元で見開きガイド本を持ち、首を傾けて読み耽る
            arig.bodyPivot.rotation.x = 0.05;
            arig.armLPivot.rotation.set(-0.38, 0.16, 0.16);
            arig.elbowLPivot.rotation.set(-1.48, 0.34, 0);
            arig.armRPivot.rotation.set(-0.38, -0.16, -0.16);
            arig.elbowRPivot.rotation.set(-1.48, -0.34, 0);
            arig.headPivot.rotation.set(ad.isDistractedNow ? 0.24 : 0.12, 0, -0.08 - swayZ * 0.6);
          } else if (arig.idlePose === 'elder_cane_lean') {
            // 4. 4番目年配女性：上体前傾 0.19 rad、右腕を前下へ伸ばしてステッキに体重を預け、左肘曲げで鞄を提げる非対称姿勢
            arig.bodyPivot.rotation.x = 0.19;
            arig.armRPivot.rotation.set(-0.46, 0, -0.15);
            arig.elbowRPivot.rotation.set(-0.32, 0, 0.08);
            arig.armLPivot.rotation.set(-0.18, 0, 0.16);
            arig.elbowLPivot.rotation.set(-1.42, 0.15, 0);
            arig.headPivot.rotation.set(-0.11 + Math.sin(t * 1.4 + phase) * 0.025, 0, 0);
          } else if (arig.idlePose === 'sky_watcher_visor') {
            // 5. 傘の持ち主：反り気味 -0.07 rad、左手大袋、よそ見時は右肘を高く上げて額の上に掌をかざし顔 -0.22 rad 上向き
            arig.bodyPivot.rotation.x = -0.07;
            arig.armLPivot.rotation.set(-0.10, 0, 0.16);
            arig.elbowLPivot.rotation.set(-0.48, 0, 0);
            if (ad.isDistractedNow) {
              arig.armRPivot.rotation.set(-1.72, -0.22, -0.45);
              arig.elbowRPivot.rotation.set(-1.45, -0.42, 0.45);
              arig.headPivot.rotation.set(-0.22, 0.06, 0);
            } else {
              arig.armRPivot.rotation.set(0.08, 0, -0.32);
              arig.elbowRPivot.rotation.set(-1.05, 0, 0.55);
              arig.headPivot.rotation.set(0.02, 0, 0);
            }
          } else if (arig.idlePose === 'stroller_coffee') {
            // 6. 広場散歩客：右肘を90°曲げて白カフェカップを胸前に持ち、左腕は肘を軽く曲げて軽快に振る
            arig.bodyPivot.rotation.x = 0.05;
            arig.armRPivot.rotation.set(-0.26, -0.14, -0.16);
            arig.elbowRPivot.rotation.set(-1.55 + Math.sin(ad.walkPhase) * 0.04, -0.24, 0);
            arig.armLPivot.rotation.set(-aswing * 0.62 - 0.08, 0, 0.14);
            arig.elbowLPivot.rotation.set(-0.58 - Math.max(0, aswing) * 0.28, 0, 0);
            arig.headPivot.rotation.set(0.02, Math.sin(t * 1.1) * 0.08, 0);
          } else if (arig.idlePose === 'commuter_wristwatch') {
            // 7. エレベーター乗客：前傾急ぎ足、左手に大型キャメルブリーフケース、非注視フェーズは右肘を胸前に曲げて腕時計を覗き込む
            arig.bodyPivot.rotation.x = walkMoving ? 0.12 : 0.05;
            arig.armLPivot.rotation.set(-aswing * 0.20 - 0.06, 0, 0.14);
            arig.elbowLPivot.rotation.set(-0.34, 0, 0);
            if (!ad.lookingAtElevatorGap) {
              arig.armRPivot.rotation.set(-0.72, -0.25, -0.28);
              arig.elbowRPivot.rotation.set(-1.58, -0.68, 0.25);
              arig.headPivot.rotation.set(0.24, -0.14, 0);
            } else {
              arig.armRPivot.rotation.set(aswing * 0.65 - 0.12, 0, -0.14);
              arig.elbowRPivot.rotation.set(-0.72, 0, 0);
              arig.headPivot.rotation.set(-0.04, 0, 0);
            }
          }

          arig.browL.rotation.z = Math.PI * 0.5 - (isAlert ? 0.24 : 0);
          arig.browR.rotation.z = Math.PI * 0.5 + (isAlert ? 0.24 : 0);
        }
      }

      // 店内パン職人の環境アニメーション（オーブンと陳列棚を穏やかに見守る揺れ）
      bakeryChefRig.root.rotation.y = Math.sin(t * 0.85) * 0.34;
      bakeryChefRig.bodyPivot.position.y = Math.abs(Math.sin(t * 1.7)) * 0.015;
      bakeryChefRig.bodyPivot.rotation.z = Math.sin(t * 1.1) * 0.04;
      bakeryChefRig.armLPivot.rotation.set(-0.35, 0, 0.22);
      bakeryChefRig.elbowLPivot.rotation.set(-1.18, 0.20, 0);
      bakeryChefRig.armRPivot.rotation.set(-0.48 + Math.sin(t * 1.3) * 0.08, 0, -0.18);
      bakeryChefRig.elbowRPivot.rotation.set(-1.12, -0.15, 0);
      bakeryChefRig.headPivot.rotation.set(0.06, Math.sin(t * 0.9 + 0.5) * 0.22, 0);

      // ソフト透過湯気アニメーション（prog 0->1 で水平拡大・縦伸び・opacity = sin(prog * PI) * 0.32）
      for (var si3 = 0; si3 < steamPuffs.length; si3++) {
        var sp = steamPuffs[si3];
        var prog = ((t * 0.48 + sp.phase) % 1.0);
        sp.group.position.set(
          sp.baseX + Math.sin(t * 1.9 + si3 * 1.3) * (0.06 + prog * 0.09),
          1.22 + prog * 1.18,
          sp.baseZ + Math.cos(t * 1.5 + si3) * 0.04
        );
        var hSc = 0.48 + prog * 0.88;
        var vSc = 0.55 + prog * 1.05;
        sp.group.scale.set(hSc, vSc, hSc);
        sp.mat.opacity = Math.sin(prog * Math.PI) * 0.32;
      }

      // 散歩客の白カフェカップに追従するソフト湯気パフ
      if (strollerCupSteam) {
        strollerCupSteam.anchor.updateMatrixWorld();
        tempVec3.setFromMatrixPosition(strollerCupSteam.anchor.matrixWorld);
        var cProg = (t * 0.72) % 1.0;
        strollerCupSteam.group.position.set(
          tempVec3.x + Math.sin(t * 2.6) * 0.025,
          tempVec3.y + 0.03 + cProg * 0.26,
          tempVec3.z + Math.cos(t * 2.2) * 0.025
        );
        var cH = 0.22 + cProg * 0.32;
        var cV = 0.26 + cProg * 0.40;
        strollerCupSteam.group.scale.set(cH, cV, cH);
        strollerCupSteam.mat.opacity = Math.sin(cProg * Math.PI) * 0.30;
      }

      // 小雨の立体雨粒 ＆ 水たまり波紋リング
      if (rainInst.visible) {
        for (var ri2 = 0; ri2 < rainDrops.length; ri2++) {
          var rd = rainDrops[ri2];
          rd.y -= rd.speed * dt;
          if (rd.y < 0.05) rd.y = 9.2;
          dummy.position.set(rd.x, rd.y, rd.z);
          dummy.rotation.set(0, 0, -0.08);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          rainInst.setMatrixAt(ri2, dummy.matrix);
        }
        rainInst.instanceMatrix.needsUpdate = true;

        for (var pri2 = 0; pri2 < puddleRipples.length; pri2++) {
          var pr = puddleRipples[pri2];
          pr.mesh.visible = true;
          var rProg = ((t + pr.phase) % pr.period) / pr.period;
          var rSc = lerp(0.20, 1.45, rProg);
          pr.mesh.scale.set(rSc * 5.2, 1, rSc * 5.2);
          pr.mat.opacity = (1.0 - rProg) * (rProg < 0.14 ? rProg / 0.14 : 1.0) * 0.55;
        }
      } else {
        for (var pri3 = 0; pri3 < puddleRipples.length; pri3++) {
          puddleRipples[pri3].mesh.visible = false;
        }
      }

      if (texPacks.waterPuddleNormal) {
        texPacks.waterPuddleNormal.offset.x = (t * 0.018) % 1;
        texPacks.waterPuddleNormal.offset.y = (t * 0.012) % 1;
      }

      var stNow = STAGE_TARGETS[gameState.stage];
      if (stNow && gameState.celebrationTimer <= 0 && gameState.penaltyTimer <= 0) {
        targetGlowMesh.visible = !(gameState.stage === 3 && p.inElevator);
        targetGlowMesh.position.set(stNow.x, 0.024, stNow.z);
        var pulse = 1.95 + Math.sin(t * 4.5) * 0.24;
        targetGlowMesh.scale.set(pulse, 1, pulse);
      } else {
        targetGlowMesh.visible = false;
      }

      for (var cri = 0; cri < coverRingMeshes.length; cri++) {
        var cr = coverRingMeshes[cri];
        var isHere = p.activeCoverId === cr.spot.id;
        var cRingSc = cr.spot.radius * (isHere ? 2.20 : 1.82);
        cr.mesh.scale.set(cRingSc, 1, cRingSc);
      }

      // 透視投影カメラ更新
      var cam = gameState.cameraCtrl;
      var desiredLook = new THREE.Vector3();
      var baseDist = 13.8;
      var basePitch = 0.66;
      var baseYaw = 0.08;

      if (gameState.celebrationTimer > 0) {
        desiredLook.set(3.2, 5.1, -2.45);
        baseDist = 7.4;
        basePitch = 0.42;
        baseYaw = -0.36;
      } else if (gameState.stage === 3 && p.inElevator) {
        desiredLook.set(5.65, 1.32, -0.95);
        baseDist = 6.9;
        basePitch = 0.34;
        baseYaw = -0.46;
      } else if (gameState.stage === 1) {
        desiredLook.set(lerp(p.x, -1.6, 0.52), 1.55, lerp(p.z, -1.9, 0.48));
        baseDist = 15.2;
        basePitch = 0.40;
        baseYaw = -0.10;
      } else if (gameState.stage === 2) {
        desiredLook.set(lerp(p.x, 0.8, 0.50), 1.45, lerp(p.z, -1.9, 0.48));
        baseDist = 13.6;
        basePitch = 0.39;
        baseYaw = -0.04;
      } else {
        desiredLook.set(lerp(p.x, 4.8, 0.52), 1.65, lerp(p.z, -2.0, 0.50));
        baseDist = 12.6;
        basePitch = 0.37;
        baseYaw = -0.22;
      }

      var totalYaw = baseYaw + cam.userYaw;
      var totalPitch = clamp(basePitch + cam.userPitch, 0.20, 1.08);
      var horizDist = Math.cos(totalPitch) * baseDist;
      var desiredPos = new THREE.Vector3(
        desiredLook.x + Math.sin(totalYaw) * horizDist,
        desiredLook.y + Math.sin(totalPitch) * baseDist,
        desiredLook.z + Math.cos(totalYaw) * horizDist
      );

      cam.lookAt.lerp(desiredLook, clamp(dt * 4.6, 0, 1));
      cam.pos.lerp(desiredPos, clamp(dt * 4.2, 0, 1));
      camera.position.copy(cam.pos);
      camera.lookAt(cam.lookAt);
    }

    root.addEventListener('resize', function () {
      camera.aspect = root.innerWidth / Math.max(1, root.innerHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(root.innerWidth, root.innerHeight);
    });

    root.__debugPlazaScene = {
      scene: scene,
      camera: camera,
      renderer: renderer,
      gameState: gameState,
      adults: adults,
      playerRig: playerRig,
      bakeryChefRig: bakeryChefRig,
      evaluateStageActionInput: evaluateStageActionInput,
      updatePlayerAndWorld: updatePlayerAndWorld,
      manifest: matPack.manifest
    };

    // =========================================================================
    // 7. インタラクティブ実装完了条件の検証用アサーション関数（完全維持）
    // =========================================================================
    root.__verifyInteractiveStates = function () {
      function setupStage3Baseline() {
        startNextRoundFromQueueTail();
        gameState.round = 1;
        gameState.stage = 3;
        gameState.player.carriedBread = true;
        gameState.player.hasMatchingUmbrella = true;
        playerCarriedBread.visible = true;
        playerCrimsonUmbrella.visible = true;
        counterTargetBread.visible = false;
        standTargetCrimsonUmbrella.visible = false;
        standLeftBehindShabbyUmbrella.visible = true;

        gameState.player.inElevator = true;
        gameState.player.x = 6.35;
        gameState.player.z = -2.45;
        gameState.player.actionMode = 'INNOCENT_IDLE';
        gameState.elevator.doorCloseProgress = 0.08;
        gameState.elevator.passengerActive = true;
        gameState.elevator.passengerDist = 2.4;

        for (var i = 0; i < adults.length; i++) {
          adults[i].suspicion = 0;
          adults[i].alertState = 'CALM';
          adults[i].propagatedFromId = null;
        }
      }

      // ケース1: 無操作（tapCount = 0）のまま乗客が入口閾値へ到達 → 相乗り不成立（自動補正なしの失敗状態1）
      setupStage3Baseline();
      var pass1 = getElevatorPassenger();
      pass1.x = 6.2;
      pass1.z = -0.88;
      gameState.timeElapsed = 0.4;
      updateAdultsSchedule(0.05, 0.4);
      var case1Result = {
        inputValue: { tapCount: 0, tapIncrement: 0, passengerWatched: false },
        conditionExpr: 'doorCloseProgress < 1.0 && passengerDist <= 0.64 && maxSuspicion < 1.0',
        arrivalStateId: gameState.arrivalStateId,
        inElevator: gameState.player.inElevator,
        bankedBreads: gameState.bankedBreadCount,
        bankedUmbrellas: gameState.bankedUmbrellaCount,
        nextOps: gameState.nextExecutableOps.slice()
      };

      // ケース2: 乗客のよそ見タイミング中に丸ボタンを7回タップ（tapCount = 7, tapIncrement = 0.165）→ 扉閉鎖・テラス戦利品2種蓄積（目標成立状態）
      setupStage3Baseline();
      var pass2 = getElevatorPassenger();
      pass2.x = 4.6;
      pass2.z = 1.6;
      pass2.gazeAngle = 0.85;
      for (var t2 = 0; t2 < 7; t2++) {
        evaluateStageActionInput({ stage: 3, worldX: 6.35, worldZ: -2.45, tapIncrement: 0.165 });
      }
      var case2Result = {
        inputValue: { tapCount: 7, tapIncrement: 0.165, passengerWatched: false },
        conditionExpr: 'doorCloseProgress >= 1.0 && passengerDist > 0.65 && maxSuspicion < 1.0',
        arrivalStateId: gameState.arrivalStateId,
        doorCloseProgress: gameState.elevator.doorCloseProgress,
        bankedBreads: gameState.bankedBreadCount,
        bankedUmbrellas: gameState.bankedUmbrellaCount,
        terraceBreadMeshes: bankedBreadGroup.children.length,
        terraceUmbrellaMeshes: bankedUmbrellaGroup.children.length,
        nextOps: gameState.nextExecutableOps.slice()
      };

      // ケース3: 乗客および近隣大人が扉の隙間を直視中に強引に連打（passengerWatched = true, tapCount = 8）
      // → 要素A(連打露見) → 要素B(乗客CAUGHT) → 要素C(近隣大人OUTRAGED連鎖＋戦利品没収・最後尾送還)（自動補正なしの失敗状態2）
      gameState.celebrationTimer = 0;
      startNextRoundFromQueueTail();
      gameState.stage = 3;
      gameState.player.carriedBread = true;
      gameState.player.hasMatchingUmbrella = true;
      playerCarriedBread.visible = true;
      playerCrimsonUmbrella.visible = true;
      gameState.player.inElevator = true;
      gameState.player.x = 6.35;
      gameState.player.z = -2.45;
      gameState.elevator.doorCloseProgress = 0.10;
      gameState.elevator.passengerActive = true;
      gameState.elevator.passengerDist = 2.1;

      var pass3 = getElevatorPassenger();
      pass3.x = 5.4;
      pass3.z = -0.8;
      pass3.gazeAngle = Math.atan2(-2.45 - pass3.z, 6.35 - pass3.x);
      var owner3 = null;
      for (var oi = 0; oi < adults.length; oi++) {
        if (adults[oi].id === 'umbrella_owner') owner3 = adults[oi];
      }
      if (owner3) {
        owner3.x = 2.3;
        owner3.z = -1.5;
        owner3.suspicion = 0;
        owner3.alertState = 'CALM';
      }

      for (var t3 = 0; t3 < 8; t3++) {
        if (gameState.arrivalStateId === 'STATE_CAUGHT_RETURNED_TO_TAIL') break;
        evaluateStageActionInput({ stage: 3, worldX: 6.35, worldZ: -2.45, tapIncrement: 0.08 });
      }
      var case3Result = {
        inputValue: { tapCount: 8, tapIncrement: 0.08, passengerWatched: true },
        conditionExpr: 'maxAdultSuspicion >= 1.0 (GazePropagation witness -> neighbor OUTRAGED chain)',
        arrivalStateId: gameState.arrivalStateId,
        carriedBreadAfterCatch: gameState.player.carriedBread,
        propagatedNeighborState: owner3 ? owner3.alertState : null,
        persistentBankedBreadsFromPrevRound: gameState.bankedBreadCount,
        nextOps: gameState.nextExecutableOps.slice()
      };

      // クリーンな初期プレイ状態へ完全復元
      while (bankedBreadGroup.children.length > 0) {
        bankedBreadGroup.remove(bankedBreadGroup.children[0]);
      }
      while (bankedUmbrellaGroup.children.length > 0) {
        bankedUmbrellaGroup.remove(bankedUmbrellaGroup.children[0]);
      }
      gameState.bankedBreadCount = 0;
      gameState.bankedUmbrellaCount = 0;
      gameState.round = 1;
      gameState.penaltyTimer = 0;
      gameState.celebrationTimer = 0;
      gameState.sharedFailTimer = 0;
      finishPenaltyReturnToTail();

      var distinctStates = [case1Result.arrivalStateId, case2Result.arrivalStateId, case3Result.arrivalStateId];
      var allDistinct =
        distinctStates[0] === 'STATE_SHARED_RIDE_FAILED' &&
        distinctStates[1] === 'STATE_TERRACE_TROPHY_BANKED' &&
        distinctStates[2] === 'STATE_CAUGHT_RETURNED_TO_TAIL';

      var chainVerified = case3Result.propagatedNeighborState === 'OUTRAGED';
      var accumulationVerified =
        case2Result.terraceBreadMeshes === 1 &&
        case2Result.terraceUmbrellaMeshes === 1 &&
        case3Result.carriedBreadAfterCatch === false &&
        case3Result.persistentBankedBreadsFromPrevRound === 1;

      if (!allDistinct || !chainVerified || !accumulationVerified) {
        throw new Error(
          'Interactive state verification failed: ' +
            JSON.stringify({ distinctStates: distinctStates, chainVerified: chainVerified, accumulationVerified: accumulationVerified })
        );
      }

      return {
        ok: true,
        materialCount: matPack.manifest.length,
        materials: matPack.manifest,
        cases: [case1Result, case2Result, case3Result],
        chainVerified: chainVerified,
        accumulationVerified: accumulationVerified
      };
    };

    var prevTime = performance.now();
    function animate(now) {
      root.requestAnimationFrame(animate);
      var dt = Math.min(0.05, Math.max(0.001, (now - prevTime) * 0.001));
      prevTime = now;
      updatePlayerAndWorld(dt);
      renderer.render(scene, camera);
    }

    updatePlayerAndWorld(0.016);
    renderer.render(scene, camera);
    root.requestAnimationFrame(animate);
  }

  if (document.readyState === 'loading') {
    root.addEventListener('DOMContentLoaded', initPlazaGame);
  } else {
    initPlazaGame();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);

/*
================================================================================
【連鎖と蓄積の仕組みの明示】
1. 連鎖（2系統の多段階状態伝播）：
   - 視線と注意伝播の連鎖（独立モジュール js/gazePropagation.js）：
     [要素A: 主人公の物陰外での移動・割り込み・傘持ち替え・閉ボタン連打]
     → [要素B: 視線方向ベクトルと視野角コーン内に捉えた大人iの気づき値 suspicion が上昇し NOTICE / CAUGHT 状態へ発火]
     → [要素C: 伝播半径 6.6m 以内の近隣大人jへ propagateAttention() により注意・怒りが伝播し、大人jが PROPAGATED / OUTRAGED へ遷移して不審地点へ振り向き視野を拡大、CAUGHT 到達で赤頬膨張＆主人公を行列最後尾へ強制送還]。
   - 3段階環境連鎖：
     [第1段階: 先頭客が鳩2羽によそ見した隙に割り込みパン奪取] → カウンター上のパン実物が減り主人公の左腕に抱えられ、広場に小雨(InstancedMesh)が降り始め、水たまり5箇所に雨粒波紋が広がる
     → [第2段階: 傘立てで自分の服と同色(珊瑚朱色)の立派な8本骨傘に持ち替え、自分の貧相な折れ傘を残す] → エレベーター扉が開放され、雨を避ける通勤乗客がエレベーターへ向かって歩き出す
     → [第3段階: エレベーター内で丸ボタンをタップ連打して扉を閉める] → 扉開度に応じて乗客の接近速度が変化し、乗客の視線が隙間を向いた瞬間に手を止めればすまし顔で回避、よそ見（腕時計確認）の隙に閉め切れば塔頂部滑車が回転しながら単身で2階カフェテラス(y = 4.55)へ上昇。
2. 蓄積（2種類の物理的戦利品蓄積と周回保持）：
   - 第3段階までバレずに完遂して2階テラスへ到達するたび、(1)テラス自席の丸テーブル白磁大皿上に「焼き立てクープパン（バゲット＆クロワッサン）」メッシュ、(2)真鍮スタンドに「珊瑚朱色の立派な8本骨傘」メッシュの2種類が実物として1つずつ積み上がっていく。
   - 途中で見つかった場合はその周回の未確定手持ち品のみ元の場所へ戻されて行列最後尾からやり直しとなり、「バレずに済ませたセコい成功（テラスに持ち帰ったパンの山と傘の束）」だけが永続的に溜まり続ける。

================================================================================
【インタラクティブ実装の完了条件：3件の具体的入力値・発火条件式・到達状態ID・構造変化の対応表】
（window.__verifyInteractiveStates() により実行時アサーション検証可能）

1. 具体的入力値1（最小値／無操作）：
   - 入力値：{ stage: 3, tapCount: 0, tapIncrement: 0, passengerWatched: false }（エレベーター搭乗後に丸ボタンを連打せず無操作）
   - 発火条件式：doorCloseProgress < 1.0 && passengerDist <= 0.64 && maxSuspicion < 1.0
   - 到達状態ID：'STATE_SHARED_RIDE_FAILED'（目標不成立状態①：自動補正なしの相乗り失敗）
   - 発生する構造変化：扉が閉まりきらず乗客が相乗りし、単独上昇が中止され主人公は1階広場エレベーター手前(5.25, -0.35)へ押し出される。テラス戦利品メッシュは増加せず、次に実行可能な操作は「エレベーターへの再搭乗と閉ボタン連打（REENTER_ELEVATOR_AND_MASH_CLOSE）」に切り替わる。

2. 具体的入力値2（適正タイミング連打）：
   - 入力値：{ stage: 3, tapCount: 7, tapIncrement: 0.165, passengerWatched: false }（乗客が腕時計確認へ視線を逸らしている間に丸ボタンを7回タップ）
   - 発火条件式：doorCloseProgress >= 1.0 && passengerDist > 0.65 && maxSuspicion < 1.0
   - 到達状態ID：'STATE_TERRACE_TROPHY_BANKED'（目標成立状態：先乗り完遂＆2種戦利品蓄積）
   - 発生する構造変化：左右の金属扉メッシュが完全閉鎖し、塔頂部滑車ホイールが回転連動しながらかごメッシュが2階カフェテラス(y = 4.55)へ物理上昇。テラス丸テーブルの白磁大皿にパン3Dメッシュ、真鍮スタンドに自分色傘3Dメッシュが新規追加・永続保持され、主人公が勝利ポーズへ遷移し、次に実行可能な操作は「次周回への開始タップ／ドラッグ（TAP_OR_DRAG_START_NEXT_ROUND）」に切り替わる。

3. 具体的入力値3（視線直撃中の強引連打）：
   - 入力値：{ stage: 3, tapCount: 8, tapIncrement: 0.08, passengerWatched: true }（乗客が扉の隙間から内部を直視している最中に強引にボタンを連打）
   - 発火条件式：maxAdultSuspicion >= 1.0（GazePropagation により目撃乗客が CAUGHT 発火 → 伝播半径 6.6m 内の近隣大人へ OUTRAGED 状態が連鎖）
   - 到達状態ID：'STATE_CAUGHT_RETURNED_TO_TAIL'（目標不成立状態②：自動補正なしの卑怯発覚・最後尾強制送還）
   - 発生する構造変化：乗客および伝播範囲内の近隣大人の赤頬球メッシュが膨張して腕振り怒り状態(OUTRAGED)に遷移。手持ちの未確定パン・傘メッシュが主人公から外れてパン屋カウンターと広場傘立てに復元され、進行段階が stage = 1・座標がパン屋行列最後尾(-7.15, 4.95)へ強制リセットされ、ペナルティ帰還完了までターゲット実行操作がロックされる。
================================================================================
*/
