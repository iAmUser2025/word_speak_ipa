/* 单词卡 · 云端同步 (wc-sync)
   Supabase 拉/推/节流/合并/计数 / 启动同步 / 同步记录面板。拆分自原 cards.js。
   localStorage 当离线缓存；改动后节流把整包状态推到云端；启动按时间戳双向合并。 */
(function(){
  "use strict";
  var WC=window.WC, S=WC.s, D=WC.dom, ST=WC.storage, K=WC.K;
  var tipText=WC.tipText;
  var loadJSON=ST.loadJSON, decTs=ST.decTs;

  var SUPABASE_URL='https://vkrcaaitjumoadkicnki.supabase.co';
  var SUPABASE_KEY='sb_publishable_WzENHF-OgElP3rg8Q5XKvQ_xC-28WeW';

  function sbHeaders(){ return { 'apikey':SUPABASE_KEY, 'Authorization':'Bearer '+SUPABASE_KEY, 'Content-Type':'application/json' }; }
  function collectState(){
    var o={ _mtime:S.MTIME };
    for(var i=0;i<K.STATE_KEYS.length;i++){ var k=K.STATE_KEYS[i];
      try{ o[k]=JSON.parse(localStorage.getItem(k)||'null'); }catch(e){ o[k]=null; }
    }
    return o;
  }
  // 拉云端：返回 Promise<state|null>（null=无数据/失败）
  function cloudPull(){
    if(!window.fetch) return Promise.resolve(null);
    return fetch(SUPABASE_URL+'/rest/v1/card_state?id=eq.main&select=data',{ headers:sbHeaders(), cache:'no-store' })
      .then(function(r){ return r.ok ? r.json() : null; })
      .then(function(rows){ if(rows && rows[0] && rows[0].data) return rows[0].data; return null; })
      .catch(function(){ return null; });
  }

  // 上传节流：debounce 1s；连续狂改最多攒 5s 强制冲刷一次
  function cloudPush(){
    if(!window.fetch) return;
    if(S.syncState==='syncing') return;          // 拉取未完成，禁止上传
    S.dirty=true; try{ localStorage.setItem(K.DIRTY,'1'); }catch(e){}
    clearTimeout(S.pushTimer);
    S.pushTimer=setTimeout(function(){ doPush(false); }, 1000);
    if(!S.pushMaxTimer){ S.pushMaxTimer=setTimeout(function(){ S.pushMaxTimer=null; doPush(false); }, 5000); }
  }
  function doPush(keepalive){
    if(!window.fetch) return;
    if(S.syncState==='syncing') return;
    clearTimeout(S.pushTimer); S.pushTimer=null;
    if(S.pushMaxTimer){ clearTimeout(S.pushMaxTimer); S.pushMaxTimer=null; }
    if(S.pushing) return;
    S.pushing=true;
    try{
      var body=JSON.stringify([{ id:'main', data:collectState(), updated_at:new Date().toISOString() }]);
      var h=sbHeaders(); h['Prefer']='resolution=merge-duplicates,return=minimal';
      var opts={ method:'POST', headers:h, body:body, cache:'no-store' };
      if(keepalive) opts.keepalive=true;
      fetch(SUPABASE_URL+'/rest/v1/card_state',opts).then(function(r){
        S.pushing=false;
        if(r && r.ok){ S.dirty=false; try{ localStorage.removeItem(K.DIRTY); }catch(e){} countPush(); }
      }).catch(function(){ S.pushing=false; });
    }catch(e){ S.pushing=false; }
  }
  // 切后台/关页面：立即冲刷（keepalive 让请求在页面销毁后仍尽量发出）
  function flushPush(){
    if(S.syncState==='syncing') return;
    if(!S.dirty && !S.pushTimer) return;
    doPush(true);
  }
  function saveLastPull(){ try{ localStorage.setItem(K.LASTPULL,String(S.lastPullAt)); }catch(e){} }

  // ---- 同步计数（本地自记，不依赖 Supabase 1 天日志） ----
  function todayStr(){ var d=new Date(); return d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2); }
  function loadCount(){ try{ var c=JSON.parse(localStorage.getItem(K.COUNT)||'{}'); if(!c||c.date!==todayStr()) c={date:todayStr(),pull:0,push:0}; if(c.pull==null)c.pull=0; if(c.push==null)c.push=0; return c; }catch(e){ return {date:todayStr(),pull:0,push:0}; } }
  function saveCount(c){ try{ localStorage.setItem(K.COUNT,JSON.stringify(c)); }catch(e){} }
  function countPull(){ var c=loadCount(); c.pull++; saveCount(c); }
  function countPush(){ var c=loadCount(); c.push++; saveCount(c); }

  // ---- 合并（本地 vs 云端）：known/visited 逐词取较新；HL 并集；theme/ui 取整侧较新 ----
  function mergeMarks(a,b){
    var out={}, k;
    for(k in a){ if(Object.prototype.hasOwnProperty.call(a,k)) out[k]=a[k]; }
    for(k in b){ if(!Object.prototype.hasOwnProperty.call(b,k)) continue;
      if(!(k in out)){ out[k]=b[k]; continue; }
      if(Math.abs(decTs(b[k])) > Math.abs(decTs(out[k]))) out[k]=b[k];
    }
    return out;
  }
  function mergeHL(a,b){
    var out={}, k;
    for(k in a){ if(Object.prototype.hasOwnProperty.call(a,k)) out[k]=(a[k]||[]).slice(); }
    for(k in b){ if(!Object.prototype.hasOwnProperty.call(b,k)) continue;
      if(!out[k]){ out[k]=(b[k]||[]).slice(); continue; }
      (b[k]||[]).forEach(function(r){
        var dup=out[k].some(function(x){ return x.f===r.f && x.s===r.s && x.e===r.e; });
        if(!dup) out[k].push(r);
      });
    }
    return out;
  }
  function mergeCloud(cloud){
    var ck=cloud[K.KNOWN]||{}, cv=cloud[K.VISITED]||{}, ch=cloud[K.HL]||{};
    S.known=mergeMarks(S.known, ck);       try{ localStorage.setItem(K.KNOWN, JSON.stringify(S.known)); }catch(e){}
    S.visited=mergeMarks(S.visited, cv);   try{ localStorage.setItem(K.VISITED, JSON.stringify(S.visited)); }catch(e){}
    S.HL=mergeHL(S.HL, ch);                try{ localStorage.setItem(K.HL, JSON.stringify(S.HL)); }catch(e){}
    // theme/ui 整对象：谁的整体改动更新就用谁的
    if((+cloud._mtime||0) > S.MTIME){
      if(cloud[K.THEME]!=null){ try{ localStorage.setItem(K.THEME, JSON.stringify(cloud[K.THEME])); }catch(e){} }
      if(cloud[K.UI]!=null){ try{ localStorage.setItem(K.UI, JSON.stringify(cloud[K.UI])); }catch(e){} }
      S.MTIME=+cloud._mtime||S.MTIME; try{ localStorage.setItem(K.MTIME,String(S.MTIME)); }catch(e){}
    }
  }
  function hasLocalData(){
    var k;
    for(k in S.known){ if(Math.abs(decTs(S.known[k]))>0) return true; }
    for(k in S.visited){ if(Math.abs(decTs(S.visited[k]))>0) return true; }
    for(k in S.HL){ if(S.HL[k] && S.HL[k].length) return true; }
    return false;
  }

  // ---------- 同步记录面板 ----------
  function fmtTime(ms){ if(!ms) return '—'; try{ return new Date(ms).toLocaleString(); }catch(e){ return '—'; } }
  function refreshSyncLog(){
    var byId=function(id){ return document.getElementById(id); };
    var c=loadCount();
    if(byId('logPull')) byId('logPull').textContent=c.pull+' 次';
    if(byId('logPush')) byId('logPush').textContent=c.push+' 次';
    if(byId('logLast')){ var lp=+(localStorage.getItem(K.LASTPULL)||0)||0; byId('logLast').textContent= lp?fmtTime(lp):'尚未同步'; }
    if(byId('logMtime')) byId('logMtime').textContent= S.MTIME?fmtTime(S.MTIME):'—';
    if(byId('logKnown')) byId('logKnown').textContent= ST.knownCount()+' / '+S.ALL.length;
    if(byId('logDirty')) byId('logDirty').textContent= S.dirty?'有改动待上传':'已同步';
  }
  var syncLog=document.getElementById('syncLog');
  function openSyncLog(){ refreshSyncLog(); if(syncLog) syncLog.classList.add('open'); }
  function closeSyncLog(){ if(syncLog) syncLog.classList.remove('open'); }
  var btnSyncLog=document.getElementById('btnSyncLog');
  if(btnSyncLog) btnSyncLog.addEventListener('click', openSyncLog);
  var csl1=document.getElementById('closeSyncLog'); if(csl1) csl1.addEventListener('click', closeSyncLog);
  var csl2=document.getElementById('closeSyncLog2'); if(csl2) csl2.addEventListener('click', closeSyncLog);
  if(syncLog) syncLog.addEventListener('click', function(e){ if(e.target===syncLog) closeSyncLog(); });

  // 切后台/关页面：立即把未推送的改动冲刷出去
  document.addEventListener('visibilitychange', function(){ if(document.visibilityState==='hidden') flushPush(); });
  window.addEventListener('pagehide', function(){ flushPush(); });

  // ---------- 启动同步：本地秒开；按「冷启动 + 10 分钟内不重复拉」决定是否拉云端并双向合并 ----------
  function startSync(){
    ST.loadMtime();
    S.lastPullAt=+(localStorage.getItem(K.LASTPULL)||0)||0;
    var needPull=(Date.now()-S.lastPullAt) > 10*60*1000;   // 冷启动或距上次同步>10分钟才拉
    if(!needPull){
      S.syncState='ready';
      if(S.dirty) doPush(false);          // 上次没传完的，补传
      tipText('使用本地进度');
      refreshSyncLog();
      return;
    }
    S.syncState='syncing';                // 拉取期间禁止任何上传
    tipText('正在同步云端…');
    cloudPull().then(function(cloud){
      countPull();
      if(!cloud){
        // 云端空：首次使用，把本机现有进度推上去（拉取已完成，才允许上传）
        S.syncState='ready';
        S.lastPullAt=Date.now(); saveLastPull();
        if(hasLocalData()) doPush(false);
        refreshSyncLog();
        return;
      }
      mergeCloud(cloud);
      S.known=loadJSON(K.KNOWN); S.visited=loadJSON(K.VISITED); S.HL=loadJSON(K.HL);
      if(WC.loadUI) WC.loadUI(); if(WC.loadTheme) WC.loadTheme(); if(WC.applyGrid) WC.applyGrid();
      if(S.ALL.length && WC.render) WC.render();
      S.syncState='ready';
      S.lastPullAt=Date.now(); saveLastPull();
      if(S.MTIME > (+cloud._mtime||0)) doPush(false);   // 合并后本地更新 → 回推
      tipText('已从云端同步进度');
      refreshSyncLog();
    }).catch(function(){ S.syncState='ready'; refreshSyncLog(); });
  }

  // 暴露
  WC.cloudPush=cloudPush; WC.cloudPull=cloudPull; WC.doPush=doPush; WC.flushPush=flushPush;
  WC.loadCount=loadCount; WC.startSync=startSync; WC.refreshSyncLog=refreshSyncLog;
  WC.openSyncLog=openSyncLog; WC.closeSyncLog=closeSyncLog; WC.hasLocalData=hasLocalData; WC.mergeCloud=mergeCloud;
})();
