/* 单词卡 · 设置与界面记忆 (wc-settings)
   下拉填充 / UI 存档(loadUI/saveUI) / 折叠配置 / 设置面板 / 各控件事件绑定。拆分自原 cards.js。 */
(function(){
  "use strict";
  var WC=window.WC, S=WC.s, D=WC.dom, ST=WC.storage, K=WC.K;
  var tipText=WC.tipText;
  var saveJSON=ST.saveJSON, loadJSON=ST.loadJSON;

  // ---------- 下拉选项（语速/停顿，替代滑块，手机好点选） ----------
  function fillRateSelects(){
    var en=''; for(var v=8; v<=15; v++){ var s=(v/10).toFixed(1); en+='<option value="'+s+'">'+s+'×</option>'; }
    D.rate.innerHTML=en; D.rate.value='1.0';
    var zh=''; for(var w=10; w<=25; w++){ var t=(w/10).toFixed(1); zh+='<option value="'+t+'">'+t+'×</option>'; }
    D.zhrate.innerHTML=zh; D.zhrate.value='1.4';
  }
  function fillGapSelect(){
    var h=''; for(var ms=0; ms<=1500; ms+=50){ h+='<option value="'+ms+'">'+ms+' ms</option>'; }
    D.gapMsEl.innerHTML=h; D.gapMsEl.value='0';
  }
  function pickSelect(sel, val){ if(!sel) return; for(var i=0;i<sel.options.length;i++){ if(sel.options[i].value===val){ sel.value=val; return; } } }

  // ---------- 未保存提示（toast） ----------
  var pendingSave=false, pendToastAt=0;
  function showUIToast(msg){
    var t=document.getElementById('uiToast'); if(!t) return;
    t.textContent=msg; t.classList.add('show');
    clearTimeout(showUIToast._t);
    showUIToast._t=setTimeout(function(){ t.classList.remove('show'); }, 2600);
  }
  function markPending(msg){
    pendingSave=true;
    var btn=document.getElementById('saveCloud'); if(btn) btn.classList.add('pending');
    var now=Date.now();
    if(now-pendToastAt>500){ pendToastAt=now; showUIToast(msg||'有改动未上传 · 点右上角保存键上传云端'); }
  }

  // ---------- 界面记忆：语速/每页/页码/朗读设置 ----------
  // 注意：saveUI 现在永远只写本地（不上传）；是否上云由右上角保存键/「完成」决定。
  // touch=true 表示用户真实改动 → 弹「去保存」提示；touch 空(如翻页 render) → 静默只存本地。
  function saveUI(touch){
    saveJSON(K.UI,{ rate:WC.enRate(), zhrate:WC.zhRate(), size:+D.pageSizeSel.value,
      page:S.page, enRep:S.enRep, zhRep:S.zhRep, gapMs:S.gapMs, voiceEn:S.voiceEnURI, voiceZh:S.voiceZhURI,
      gridStyle:S.gridStyle, topGap:S.topGap, bottomGap:S.bottomGap, exRetap:S.exRetapMs,
      foldMs:S.foldMs, slideMs:S.slideMs, folds:S.foldFolds, srowGap:S.srowGap, openMs:S.openMs, accMs:S.accMs }, true);
    if(touch) markPending();
  }
  function loadUI(){
    var u=loadJSON(K.UI);
    if(u.rate!=null) pickSelect(D.rate, String(u.rate));
    if(u.zhrate!=null) pickSelect(D.zhrate, String(u.zhrate));
    if(u.size){ var o=D.pageSizeSel.querySelector('option[value="'+u.size+'"]'); if(o) D.pageSizeSel.value=u.size; }
    if(u.page>=1) S.page=u.page;
    if(u.enRep>=1 && u.enRep<=5) S.enRep=u.enRep;
    if(u.zhRep>=1 && u.zhRep<=3) S.zhRep=u.zhRep;
    if(u.gapMs>=0 && u.gapMs<=1500){ S.gapMs=u.gapMs; pickSelect(D.gapMsEl, String(S.gapMs)); }
    if(u.voiceEn) S.voiceEnURI=u.voiceEn;
    if(u.voiceZh) S.voiceZhURI=u.voiceZh;
    if(u.gridStyle) S.gridStyle=u.gridStyle;
    if(u.topGap!=null && u.topGap>=0 && u.topGap<=200) S.topGap=+u.topGap;
    if(u.bottomGap!=null && u.bottomGap>=0 && u.bottomGap<=200) S.bottomGap=+u.bottomGap;
    if(u.exRetap!=null && u.exRetap>=500 && u.exRetap<=10000) S.exRetapMs=+u.exRetap;
    if(u.foldMs!=null && u.foldMs>=120 && u.foldMs<=1400) S.foldMs=+u.foldMs;
    if(u.slideMs!=null && u.slideMs>=120 && u.slideMs<=1400) S.slideMs=+u.slideMs;
    if(u.folds!=null && u.folds>=1 && u.folds<=5) S.foldFolds=+u.folds;
    if(u.srowGap!=null && u.srowGap>=4 && u.srowGap<=30) S.srowGap=+u.srowGap;
    if(u.openMs!=null && u.openMs>=100 && u.openMs<=1500) S.openMs=+u.openMs;
    if(u.accMs!=null && u.accMs>=100 && u.accMs<=1000) S.accMs=+u.accMs;
    D.enRepSel.value=S.enRep; D.zhRepSel.value=S.zhRep;
    if(D.gridStyleSel) D.gridStyleSel.value=S.gridStyle;
    if(D.topGapInput) D.topGapInput.value=S.topGap;
    if(D.bottomGapInput) D.bottomGapInput.value=S.bottomGap;
    if(D.exRetapInput) D.exRetapInput.value=S.exRetapMs;
    if(D.foldSpeedInput){ D.foldSpeedInput.value=S.foldMs; syncFoldVals(); }
    if(D.slideSpeedInput){ D.slideSpeedInput.value=S.slideMs; }
    if(D.foldCountInput){ D.foldCountInput.value=S.foldFolds; }
    syncFoldVals();
    if(D.srowGapInput) D.srowGapInput.value=S.srowGap;
    if(D.openMsInput) D.openMsInput.value=S.openMs;
    if(D.accMsInput) D.accMsInput.value=S.accMs;
    applyTopGap(); applyBottomGap(); applyFoldConfig(); applySrowGap(); applyOpenMs(); applyAccMs();
  }
  function applyFoldConfig(){ try{ if(window.FoldBars) window.FoldBars.setConfig({foldMs:S.foldMs, slideMs:S.slideMs, folds:S.foldFolds}); }catch(e){} }
  function syncFoldVals(){
    if(D.foldSpeedInput) D.foldSpeedInput.value=S.foldMs;
    if(D.slideSpeedInput) D.slideSpeedInput.value=S.slideMs;
    if(D.foldCountInput) D.foldCountInput.value=S.foldFolds;
  }
  function applySrowGap(){ try{ document.documentElement.style.setProperty('--srow-gap', (S.srowGap|0)+'px'); }catch(e){} }
  function applyOpenMs(){ try{ document.documentElement.style.setProperty('--open-ms', (S.openMs|0)+'ms'); }catch(e){} }
  function applyAccMs(){ try{ document.documentElement.style.setProperty('--acc-ms', (S.accMs|0)+'ms'); }catch(e){} }
  function applyTopGap(){ try{ document.documentElement.style.setProperty('--safe-top-gap', (S.topGap|0)+'px'); }catch(e){} }
  function applyBottomGap(){ try{ document.documentElement.style.setProperty('--bottom-gap', (S.bottomGap|0)+'px'); }catch(e){} }

  // ---------- 控件事件 ----------
  var st;
  D.search.addEventListener('input', function(){ clearTimeout(st); st=setTimeout(function(){ S.page=1; if(WC.render) WC.render(); },150); });
  D.btnHide.addEventListener('click', function(){ S.hideKnown=!S.hideKnown; D.btnHide.classList.toggle('on',S.hideKnown); if(WC.render) WC.render(true); });
  D.btnChain.addEventListener('click', function(){
    S.chainOn=!S.chainOn; D.btnChain.classList.toggle('on', S.chainOn);
    if(!S.chainOn){ if(WC.stopChain) WC.stopChain(); tipText('连读已关'); }
    else { tipText('连读已开：点单词或例句会循环朗读（例句先英后中），再点同一个或关开关即停'); }
  });
  D.pageSizeSel.addEventListener('change', function(){ S.page=1; if(WC.render) WC.render(); });
  document.getElementById('prev').addEventListener('click', function(){ if(S.page>1){ S.page--; if(WC.render) WC.render(); } });
  document.getElementById('next').addEventListener('click', function(){ S.page++; if(WC.render) WC.render(); });
  D.rate.addEventListener('change', function(){ saveUI(true); });
  D.zhrate.addEventListener('change', function(){ saveUI(true); });
  D.enRepSel.addEventListener('change', function(){ S.enRep=+D.enRepSel.value; saveUI(true); });
  D.zhRepSel.addEventListener('change', function(){ S.zhRep=+D.zhRepSel.value; saveUI(true); });
  D.gapMsEl.addEventListener('change', function(){ S.gapMs=+D.gapMsEl.value; saveUI(true); });
  if(D.gridStyleSel) D.gridStyleSel.addEventListener('change', function(){ S.gridStyle=D.gridStyleSel.value; if(WC.applyGrid) WC.applyGrid(); saveUI(true); });
  if(D.topGapInput) D.topGapInput.addEventListener('input', function(){ var v=parseInt(D.topGapInput.value,10); if(isNaN(v)) return; if(v<0)v=0; if(v>200)v=200; S.topGap=v; applyTopGap(); saveUI(true); });
  if(D.bottomGapInput) D.bottomGapInput.addEventListener('input', function(){ var v=parseInt(D.bottomGapInput.value,10); if(isNaN(v)) return; if(v<0)v=0; if(v>200)v=200; S.bottomGap=v; applyBottomGap(); saveUI(true); });
  if(D.exRetapInput) D.exRetapInput.addEventListener('input', function(){ var v=parseInt(D.exRetapInput.value,10); if(isNaN(v)) return; if(v<500)v=500; if(v>10000)v=10000; S.exRetapMs=v; saveUI(true); });
  // 数值填空：input 时合法范围内即时生效（不打断输入），change(失焦)时规范化并保存
  function bindNum(input, setter, min, max, after){
    if(!input) return;
    input.addEventListener('input', function(){
      var v=parseInt(input.value,10);
      if(isNaN(v) || v<min || v>max) return;
      setter(v); if(after) after();
    });
    input.addEventListener('change', function(){
      var v=parseInt(input.value,10);
      if(isNaN(v)) v=min;
      if(v<min) v=min; if(v>max) v=max;
      input.value=v; setter(v); if(after) after(); saveUI(true);
    });
  }
  bindNum(D.foldSpeedInput, function(v){ S.foldMs=v; }, 180, 1400, function(){ applyFoldConfig(); });
  bindNum(D.slideSpeedInput, function(v){ S.slideMs=v; }, 140, 1400, function(){ applyFoldConfig(); });
  bindNum(D.foldCountInput, function(v){ S.foldFolds=v; }, 1, 5, function(){ applyFoldConfig(); });
  bindNum(D.srowGapInput, function(v){ S.srowGap=v; }, 4, 30, function(){ applySrowGap(); });
  bindNum(D.openMsInput, function(v){ S.openMs=v; }, 100, 1500, function(){ applyOpenMs(); });
  bindNum(D.accMsInput, function(v){ S.accMs=v; }, 100, 1000, function(){ applyAccMs(); });
  var btnTestSpeak=document.getElementById('btnTestSpeak');
  if(btnTestSpeak) btnTestSpeak.addEventListener('click', function(){
    if(WC.unlockSpeech) WC.unlockSpeech();
    try{ if(window.speechSynthesis && speechSynthesis.paused) speechSynthesis.resume(); }catch(e){}
    if(WC.speakEn) WC.speakEn('hello, this is a test');
  });
  var btnVoiceDiag=document.getElementById('btnVoiceDiag');
  if(btnVoiceDiag) btnVoiceDiag.addEventListener('click', function(){ if(WC.unlockSpeech) WC.unlockSpeech(); if(WC.runVoiceDiag) WC.runVoiceDiag(); });
  if(D.voiceEnSel) D.voiceEnSel.addEventListener('change', function(){ S.voiceEnURI=D.voiceEnSel.value||''; saveUI(true); if(WC.unlockSpeech) WC.unlockSpeech(); if(WC.speakEn) WC.speakEn('hello'); });
  if(D.voiceZhSel) D.voiceZhSel.addEventListener('change', function(){ S.voiceZhURI=D.voiceZhSel.value||''; saveUI(true); if(WC.unlockSpeech) WC.unlockSpeech(); if(WC.speakZh) WC.speakZh('你好'); });

  // ---------- 设置面板 ----------
  var dlg=document.getElementById('settings');
  function openSettings(){ dlg.classList.add('open'); }
  function closeSettings(){ dlg.classList.remove('open'); }
  // 保存所有设置(UI+主题已就地写本地) → 抬高 mtime 并立即推送云端；closeAfter=true 时顺便关闭面板
  function saveToCloud(closeAfter){
    saveUI();                                   // 确保最新值已落本地（不触发上传）
    try{                                        // 把当前外观/UI 提升为「已保存快照」，供上行使用
      var u=localStorage.getItem(K.UI); if(u!=null) localStorage.setItem(K.UI_SAVED,u);
      var th=localStorage.getItem(K.THEME); if(th!=null) localStorage.setItem(K.THEME_SAVED,th);
    }catch(e){}
    try{ if(ST.bumpMtime) ST.bumpMtime(); }catch(e){}
    if(WC.doPush) WC.doPush(false); else if(WC.cloudPush) WC.cloudPush();
    pendingSave=false;
    var sb=document.getElementById('saveCloud'); if(sb) sb.classList.remove('pending');
    tipText('已保存并上传云端');
    showUIToast('已保存并上传云端');
    if(closeAfter) closeSettings();
  }
  document.getElementById('btnSettings').addEventListener('click', openSettings);
  document.getElementById('closeSettings').addEventListener('click', closeSettings);
  var btnSaveCloud=document.getElementById('saveCloud');
  if(btnSaveCloud) btnSaveCloud.addEventListener('click', function(){ saveToCloud(false); });   // 方块保存键：保存上传、不关闭
  document.getElementById('closeSettings2').addEventListener('click', function(){ saveToCloud(true); });  // 完成：保存上传并关闭
  // 可折叠分组：点标题平滑展开/收起（量真实高度做动画）
  dlg.querySelectorAll('.sgroup').forEach(function(g){
    var body=g.querySelector('.sgroup-body');
    var head=g.querySelector('.sgroup-head');
    if(!body || !head) return;
    function toggle(){
      var opening = !g.classList.contains('open');
      if(opening){
        g.classList.add('open');
        body.style.height = body.scrollHeight + 'px';
        var onEnd=function(e){
          if(e.propertyName!=='height') return;
          body.removeEventListener('transitionend', onEnd);
          if(g.classList.contains('open')) body.style.height='auto';   // 展开完成后放开高度，随内容自适应
        };
        body.addEventListener('transitionend', onEnd);
      } else {
        body.style.height = body.scrollHeight + 'px';   // 先固定当前高度
        void body.offsetHeight;                          // 强制回流，确保过渡生效
        g.classList.remove('open');
        body.style.height = '0px';
      }
    }
    head.addEventListener('click', toggle);
    head.addEventListener('keydown', function(e){ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); toggle(); } });
  });
  dlg.addEventListener('click', function(e){ if(e.target===dlg) closeSettings(); });
  dlg.querySelectorAll('[data-preset]').forEach(function(b){
    b.addEventListener('click', function(){ if(WC.setTheme) WC.setTheme(WC.PRESETS[b.dataset.preset]); if(WC.markActivePreset) WC.markActivePreset(b.dataset.preset); markPending('外观已修改 · 点右上角保存键上传云端'); });
  });
  var themeInputs={bg:'c-bg',topbar:'c-topbar',toolbar:'c-toolbar',panel:'c-panel',text:'c-text',accent:'c-accent'};
  Object.keys(themeInputs).forEach(function(key){
    var el=document.getElementById(themeInputs[key]);
    if(el) el.addEventListener('input', function(){ var p={}; p[key]=el.value; if(WC.setTheme) WC.setTheme(p); if(WC.markActivePreset) WC.markActivePreset(''); markPending('外观已修改 · 点右上角保存键上传云端'); });
  });
  document.getElementById('resetTheme').addEventListener('click', function(){ if(WC.setTheme) WC.setTheme(WC.DEFAULT_THEME); if(WC.markActivePreset) WC.markActivePreset('default'); markPending('外观已恢复默认 · 点右上角保存键上传云端'); });

  // 暴露
  WC.fillRateSelects=fillRateSelects; WC.fillGapSelect=fillGapSelect; WC.pickSelect=pickSelect;
  WC.saveUI=saveUI; WC.loadUI=loadUI; WC.applyFoldConfig=applyFoldConfig; WC.syncFoldVals=syncFoldVals;
  WC.applyTopGap=applyTopGap; WC.applyBottomGap=applyBottomGap;
  WC.applySrowGap=applySrowGap;
  WC.applyOpenMs=applyOpenMs;
  WC.applyAccMs=applyAccMs;
  WC.openSettings=openSettings; WC.closeSettings=closeSettings;
  WC.saveToCloud=saveToCloud; WC.markPending=markPending; WC.showUIToast=showUIToast;
})();
