/* 单词卡 · 点读 · 离线 PWA 版 —— 入口 (cards.js)
   依赖（按序加载）：wc-core → wc-theme → wc-voice → wc-render → wc-interact → wc-settings → wc-sync。
   本文件只负责：初始化、生命周期、启动同步、把各模块串起来。
   与电脑版区别：全部走系统语音；进度存本地 + Supabase 云同步；不显示图片。 */
(function(){
  "use strict";
  var WC=window.WC, S=WC.s, K=WC.K;

  // ---------- 右下角悬浮：折叠/展开顶部栏（走折纸动画；没加载引擎时退回瞬切） ----------
  var fabCollapse=document.getElementById('fabCollapse');
  if(fabCollapse) fabCollapse.addEventListener('click', function(){
    if(window.FoldBars){
      if(document.body.classList.contains('collapsed')) window.FoldBars.expand();
      else window.FoldBars.collapse();
      return;
    }
    var on=document.body.classList.toggle('collapsed');
    fabCollapse.setAttribute('title', on?'展开顶部栏':'收起顶部栏');
    fabCollapse.setAttribute('aria-label', on?'展开顶部栏':'收起顶部栏');
    if(WC.saveUI) WC.saveUI();
  });

  // ---------- 首次触摸/点击时解锁系统语音（iOS 必需） ----------
  ['pointerdown','touchstart','click'].forEach(function(ev){
    document.addEventListener(ev, WC.unlockSpeech, {once:true, capture:true});
  });
  // 让 iOS 上 button:active（按下才变色）稳定生效
  document.addEventListener('touchstart', function(){}, {passive:true});

  // ---------- 初始化 ----------
  function initApp(){
    WC.fillRateSelects();
    WC.fillGapSelect();
    WC.loadUI();
    WC.loadNativeVoices();
    WC.applyGrid();
    WC.loadTheme();
    // 调试/分享：URL 可指定主题与纹路，如 ?theme=denim&grid=wide
    try{
      var qp=new URLSearchParams(location.search);
      var th=qp.get('theme'); if(th && WC.PRESETS[th]){ WC.setTheme(WC.PRESETS[th]); WC.markActivePreset(th); }
      var gd=qp.get('grid'); if(gd){ S.gridStyle=gd; WC.applyGrid(); }
      if(qp.get('collapse')==='1') document.body.classList.add('collapsed');
      if(qp.get('settings')==='1') WC.openSettings();
      if(qp.get('synclog')==='1') WC.openSyncLog();
    }catch(e){}
    S.known=WC.loadJSON(K.KNOWN);
    S.visited=WC.loadJSON(K.VISITED);
    S.HL=WC.loadJSON(K.HL);
    fetch('examples.json',{cache:'no-cache'})
      .then(function(r){ return r.ok?r.json():{}; })
      .catch(function(){ return {}; })
      .then(function(ex){
        S.EX=ex||{};
        return fetch('vocab.json',{cache:'no-cache'});
      })
      .then(function(r){ if(!r.ok) throw new Error('HTTP '+r.status); return r.json(); })
      .then(function(arr){
        S.ALL=arr||[];
        S.VOCMAP={};
        S.ALL.forEach(function(it){ if(it&&it.w) S.VOCMAP[it.w.toLowerCase()]=it; });
        WC.tipText('就绪：'+S.ALL.length+' 个单词，点卡片读单词、点例句框读整句');
        WC.render();
      })
      .catch(function(err){ WC.tipText('读不到词表 ('+err.message+')', true); });
  }

  initApp();
  WC.startSync();
})();
