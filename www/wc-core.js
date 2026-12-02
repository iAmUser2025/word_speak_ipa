/* 单词卡 · 核心层 (wc-core)
   - window.WC 命名空间 + 共享状态 / DOM 引用 / 工具 / 本地存储
   拆分自原 cards.js（纯搬移，逻辑不变）。加载顺序：本文件最先。 */
(function(){
  "use strict";
  var WC = window.WC = window.WC || {};

  // ---------- DOM 引用 ----------
  var D = WC.dom = {
    grid: document.getElementById('grid'),
    search: document.getElementById('search'),
    btnHide: document.getElementById('btnHide'),
    btnChain: document.getElementById('btnChain'),
    rate: document.getElementById('rate'),
    zhrate: document.getElementById('zhrate'),
    gridStyleSel: document.getElementById('gridStyle'),
    pageSizeSel: document.getElementById('pageSize'),
    pageInfo: document.getElementById('pageInfo'),
    statsEl: document.getElementById('stats'),
    tip: document.getElementById('tip'),
    magnify: document.getElementById('magnify'),
    selfloat: document.getElementById('selfloat'),
    selfloatBtn: document.getElementById('selfloatBtn'),
    enRepSel: document.getElementById('enRep'),
    zhRepSel: document.getElementById('zhRep'),
    gapMsEl: document.getElementById('gapMs'),
    gapVal: document.getElementById('gapVal'),
    voiceEnSel: document.getElementById('voiceEn'),
    voiceZhSel: document.getElementById('voiceZh'),
    topGapInput: document.getElementById('topGap'),
    bottomGapInput: document.getElementById('bottomGap'),
    exRetapInput: document.getElementById('exRetap'),
    foldSpeedInput: document.getElementById('foldSpeedSet'),
    slideSpeedInput: document.getElementById('slideSpeedSet'),
    foldCountInput: document.getElementById('foldCountSet'),
    srowGapInput: document.getElementById('srowGap'),
    openMsInput: document.getElementById('openMs'),
    accMsInput: document.getElementById('accMs')
  };

  // ---------- 共享状态 ----------
  var S = WC.s = {
    ZH_SPEAK: true,              // 离线版：英文、中文都走系统语音
    ALL: [],                     // 全部词条
    VOCMAP: {},                  // 小写词 -> 词条
    EX: {},                       // 例句索引
    known: {},                   // 已熟悉（过）
    visited: {},                 // 已读底色
    HL: {},                       // 高光
    page: 1, size: 48,
    hideKnown: false,
    chainOn: false, chainToken: 0, chainTimer: null, chainEl: null,
    exRetapMs: 3000,             // 同一例句重读冷静期(ms)
    exReadingEl: null, exReadStartAt: 0,
    suppressClickUntil: 0,       // 抑制随后的 click 朗读
    enRep: 3, zhRep: 1, gapMs: 0,
    voiceEnURI: '', voiceZhURI: '',
    gridStyle: 'none',
    topGap: 60, bottomGap: 34,
    foldMs: 560, slideMs: 460, foldFolds: 3,
    srowGap: 11,                 // 设置面板行间距(px)
    openMs: 500,                 // 设置面板弹出动画时长(ms)
    accMs: 280,                  // 设置内下拉分组展开/收起动画时长(ms)
    // ---- 云端同步状态 ----
    MTIME: 0, dirty: false, syncState: 'idle', pushing: false, lastPullAt: 0,
    pushTimer: null, pushMaxTimer: null,
    // ---- 语音引擎状态 ----
    SYS_VOICES: [], sysUnlocked: false, CUR_UTTER: null, lastCancelAt: 0,
    AUDIO_CTX: null, AUDIO_EL: null, audioUnlocked: false, NATIVE_VOICES: null,
    // ---- 主题（当前生效对象） ----
    theme: {}
  };

  // ---------- 存储键 ----------
  var K = WC.K = {
    KNOWN:'vocab_known_v1', VISITED:'vocab_visited_v1', HL:'vocab_hl_v1',
    THEME:'vocab_theme_v1', UI:'vocab_ui_v1',
    THEME_SAVED:'vocab_theme_saved_v1', UI_SAVED:'vocab_ui_saved_v1',
    MTIME:'vocab_mtime_v1', LASTPULL:'vocab_lastPull_v1',
    DIRTY:'vocab_dirty_v1', COUNT:'vocab_sync_count_v1'
  };
  K.STATE_KEYS = [K.KNOWN, K.VISITED, K.HL, K.THEME, K.UI];

  // ---------- 工具 ----------
  var U = WC.util = {};
  U.tipText = function(msg,err){ D.tip.textContent=msg; D.tip.classList.toggle('err',!!err); };
  U.esc = function(s){ return String(s).replace(/[&<>"']/g,function(c){
    return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); };
  U.debounce = function(fn,ms){ var t; return function(){ clearTimeout(t); t=setTimeout(fn,ms); }; };

  // ---------- 时间戳编解码（秒 + base36 压缩；兼容旧的毫秒数字） ----------
  function encTs(ms){ return Math.floor(ms/1000).toString(36); }   // 1733155500123 -> "snvjcc"
  function decTs(v){
    if(v==null) return 0;
    if(typeof v==='number') return v;                 // 旧数据：13 位毫秒
    var s=String(v), neg=false;
    if(s.charAt(0)==='-'){ neg=true; s=s.slice(1); }
    var n=parseInt(s,36);
    if(isNaN(n)) return 0;
    n*=1000;
    return neg ? -n : n;
  }
  function markVal(on){ return (on? '':'-')+encTs(Date.now()); }

  // ---------- 本地存储 ----------
  function loadJSON(k){ try{ return JSON.parse(localStorage.getItem(k)||'{}')||{}; }catch(e){ return {}; } }
  function loadMtime(){ S.MTIME=+(localStorage.getItem(K.MTIME)||0)||0; S.dirty=(localStorage.getItem(K.DIRTY)==='1'); }
  function bumpMtime(){ S.MTIME=Date.now(); try{ localStorage.setItem(K.MTIME,String(S.MTIME)); }catch(e){} S.dirty=true; try{ localStorage.setItem(K.DIRTY,'1'); }catch(e){} }
  function saveJSON(k,v,noTouch){
    try{ localStorage.setItem(k, JSON.stringify(v)); }catch(e){}
    if(noTouch) return;          // 仅持久化(如翻页)，不算真实改动、不上传
    bumpMtime();
    if(WC.cloudPush) WC.cloudPush();
  }
  function isMarked(obj,k){ return decTs(obj[k]) > 0; }
  function knownCount(){ var n=0; for(var k in S.known){ if(decTs(S.known[k])>0) n++; } return n; }

  var ST = WC.storage = {
    encTs:encTs, decTs:decTs, markVal:markVal, loadJSON:loadJSON,
    loadMtime:loadMtime, bumpMtime:bumpMtime, saveJSON:saveJSON,
    isMarked:isMarked, knownCount:knownCount
  };

  // ---------- 便捷别名（挂在 WC 上，供其他模块/就地引用） ----------
  WC.esc=U.esc; WC.tipText=U.tipText; WC.debounce=U.debounce;
  WC.loadJSON=loadJSON; WC.markVal=markVal; WC.encTs=encTs; WC.decTs=decTs;
  WC.isMarked=isMarked; WC.knownCount=knownCount; WC.saveJSON=saveJSON;
})();
