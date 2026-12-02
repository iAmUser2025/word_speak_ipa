/* 单词卡 · 点读 · 离线 PWA 版
   与电脑版区别：
   - 不依赖本机 Python/Piper，全部走系统语音（speechSynthesis）
   - 不接 service 的 /state 同步（进度存本地 localStorage）
   - 不显示图片（无 img 资源）
   其余交互（翻卡/朗读/已读/高亮/缩放/设置/主题）与电脑版一致。
*/
(function(){
  "use strict";

  // ---------- DOM ----------
  var grid=document.getElementById('grid');
  var search=document.getElementById('search');
  var btnHide=document.getElementById('btnHide');
  var btnChain=document.getElementById('btnChain');
  var rate=document.getElementById('rate');
  var zhrate=document.getElementById('zhrate');
  var gridStyleSel=document.getElementById('gridStyle');
  var pageSizeSel=document.getElementById('pageSize');
  var pageInfo=document.getElementById('pageInfo');
  var statsEl=document.getElementById('stats');
  var tip=document.getElementById('tip');
  var magnify=document.getElementById('magnify');
  var selfloat=document.getElementById('selfloat');
  var selfloatBtn=document.getElementById('selfloatBtn');
  var enRepSel=document.getElementById('enRep');
  var zhRepSel=document.getElementById('zhRep');
  var gapMsEl=document.getElementById('gapMs');
  var gapVal=document.getElementById('gapVal');
  var voiceEnSel=document.getElementById('voiceEn');
  var voiceZhSel=document.getElementById('voiceZh');
  var topGapInput=document.getElementById('topGap');
  var bottomGapInput=document.getElementById('bottomGap');
  var exRetapInput=document.getElementById('exRetap');

  // ---------- 状态 ----------
  var ZH_SPEAK = true;         // 离线版：英文、中文都走系统语音
  var ALL=[];                  // 全部词条
  var VOCMAP={};               // 小写词 -> 词条（放大窗查音标/释义）
  var EX={};                   // 例句索引: {word:[{en,zh}...]}
  var known={};                // 已熟悉（过）: {word:1}
  var visited={};              // 已读底色: {word:1}
  var HL={};                   // 高光: { "word#idx": [ {f:'en'|'zh', s:0, e:5} ] }
  var page=1, size=48;
  var hideKnown=false;
  var chainOn=false, chainToken=0, chainTimer=null, chainEl=null;
  // 防「快速重复点同一例句 → 反复从头读、只抽第一个音」：正在读的句子在冷静期内重复点不打断，继续读；
  // 距开始超过 exRetapMs 才视为「想重读」，从头重来。默认 3000ms，可在设置里自定。
  var exRetapMs=3000;
  var exReadingEl=null, exReadStartAt=0;
  var suppressClickUntil=0;    // 刚选中文本/刚长按放大，抑制随后的 click 朗读
  var enRep=3, zhRep=1, gapMs=0;   // 点单词：英文次数/中文次数；英→中停顿(ms)
  var voiceEnURI='', voiceZhURI=''; // 选定的语音（voiceURI，空=自动）
  var gridStyle='none';         // 背景纹路
  var topGap=60;                // 顶栏距屏幕顶端距离(px)，避开灵动岛/状态栏
  var bottomGap=34;             // 折叠态底部留空(px)，避开 home 横条

  var KNOWN_KEY='vocab_known_v1';
  var VISITED_KEY='vocab_visited_v1';
  var HL_KEY='vocab_hl_v1';
  var THEME_KEY='vocab_theme_v1';
  var UI_KEY='vocab_ui_v1';

  function tipText(msg,err){ tip.textContent=msg; tip.classList.toggle('err',!!err); }
  function esc(s){ return String(s).replace(/[&<>"']/g,function(c){
    return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function debounce(fn,ms){ var t; return function(){ clearTimeout(t); t=setTimeout(fn,ms); }; }

  // ---------- 本地存储 + 云端同步（Supabase） ----------
  // localStorage 当离线缓存；改动后节流把整包状态推到云端；启动按时间戳双向合并。
  var SUPABASE_URL='https://vkrcaaitjumoadkicnki.supabase.co';
  var SUPABASE_KEY='sb_publishable_WzENHF-OgElP3rg8Q5XKvQ_xC-28WeW';
  var STATE_KEYS=[KNOWN_KEY, VISITED_KEY, HL_KEY, THEME_KEY, UI_KEY];
  var MTIME_KEY='vocab_mtime_v1';       // 最后一次「真实改动」时间(ms)，用于本地/云端比新旧
  var LASTPULL_KEY='vocab_lastPull_v1'; // 上次成功拉取时间(ms)
  var DIRTY_KEY='vocab_dirty_v1';       // 有未推送改动
  var COUNT_KEY='vocab_sync_count_v1';  // 今日拉/推计数

  var MTIME=0;              // 内存中的最后改动时间
  var dirty=false;          // 是否有未推送的改动
  var syncState='idle';     // 'syncing' 拉取期间禁止上传；'ready' 允许
  var pushing=false;
  var lastPullAt=0;
  var pushTimer=null, pushMaxTimer=null;

  // ---- 时间戳编解码：存储用「秒 + base36」压缩体积；兼容旧的毫秒数字 ----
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

  function loadJSON(k){ try{ return JSON.parse(localStorage.getItem(k)||'{}')||{}; }catch(e){ return {}; } }
  function loadMtime(){ MTIME=+(localStorage.getItem(MTIME_KEY)||0)||0; dirty=(localStorage.getItem(DIRTY_KEY)==='1'); }
  function bumpMtime(){ MTIME=Date.now(); try{ localStorage.setItem(MTIME_KEY,String(MTIME)); }catch(e){} dirty=true; try{ localStorage.setItem(DIRTY_KEY,'1'); }catch(e){} }
  function saveJSON(k,v,noTouch){
    try{ localStorage.setItem(k, JSON.stringify(v)); }catch(e){}
    if(noTouch) return;          // 仅持久化(如翻页)，不算真实改动、不上传
    bumpMtime(); cloudPush();
  }

  function sbHeaders(){ return { 'apikey':SUPABASE_KEY, 'Authorization':'Bearer '+SUPABASE_KEY, 'Content-Type':'application/json' }; }
  function collectState(){
    var o={ _mtime:MTIME };
    for(var i=0;i<STATE_KEYS.length;i++){ var k=STATE_KEYS[i];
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
    if(syncState==='syncing') return;          // 拉取未完成，禁止上传
    dirty=true; try{ localStorage.setItem(DIRTY_KEY,'1'); }catch(e){}
    clearTimeout(pushTimer);
    pushTimer=setTimeout(function(){ doPush(false); }, 1000);
    if(!pushMaxTimer){ pushMaxTimer=setTimeout(function(){ pushMaxTimer=null; doPush(false); }, 5000); }
  }
  function doPush(keepalive){
    if(!window.fetch) return;
    if(syncState==='syncing') return;
    clearTimeout(pushTimer); pushTimer=null;
    if(pushMaxTimer){ clearTimeout(pushMaxTimer); pushMaxTimer=null; }
    if(pushing) return;
    pushing=true;
    try{
      var body=JSON.stringify([{ id:'main', data:collectState(), updated_at:new Date().toISOString() }]);
      var h=sbHeaders(); h['Prefer']='resolution=merge-duplicates,return=minimal';
      var opts={ method:'POST', headers:h, body:body, cache:'no-store' };
      if(keepalive) opts.keepalive=true;
      fetch(SUPABASE_URL+'/rest/v1/card_state',opts).then(function(r){
        pushing=false;
        if(r && r.ok){ dirty=false; try{ localStorage.removeItem(DIRTY_KEY); }catch(e){} countPush(); }
      }).catch(function(){ pushing=false; });
    }catch(e){ pushing=false; }
  }
  // 切后台/关页面：立即冲刷（keepalive 让请求在页面销毁后仍尽量发出）
  function flushPush(){
    if(syncState==='syncing') return;
    if(!dirty && !pushTimer) return;
    doPush(true);
  }
  function saveLastPull(){ try{ localStorage.setItem(LASTPULL_KEY,String(lastPullAt)); }catch(e){} }

  // ---- 同步计数（本地自记，不依赖 Supabase 1 天日志） ----
  function todayStr(){ var d=new Date(); return d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2); }
  function loadCount(){ try{ var c=JSON.parse(localStorage.getItem(COUNT_KEY)||'{}'); if(!c||c.date!==todayStr()) c={date:todayStr(),pull:0,push:0}; if(c.pull==null)c.pull=0; if(c.push==null)c.push=0; return c; }catch(e){ return {date:todayStr(),pull:0,push:0}; } }
  function saveCount(c){ try{ localStorage.setItem(COUNT_KEY,JSON.stringify(c)); }catch(e){} }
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
    var ck=cloud[KNOWN_KEY]||{}, cv=cloud[VISITED_KEY]||{}, ch=cloud[HL_KEY]||{};
    known=mergeMarks(known, ck);       try{ localStorage.setItem(KNOWN_KEY, JSON.stringify(known)); }catch(e){}
    visited=mergeMarks(visited, cv);   try{ localStorage.setItem(VISITED_KEY, JSON.stringify(visited)); }catch(e){}
    HL=mergeHL(HL, ch);                try{ localStorage.setItem(HL_KEY, JSON.stringify(HL)); }catch(e){}
    // theme/ui 整对象：谁的整体改动更新就用谁的
    if((+cloud._mtime||0) > MTIME){
      if(cloud[THEME_KEY]!=null){ try{ localStorage.setItem(THEME_KEY, JSON.stringify(cloud[THEME_KEY])); }catch(e){} }
      if(cloud[UI_KEY]!=null){ try{ localStorage.setItem(UI_KEY, JSON.stringify(cloud[UI_KEY])); }catch(e){} }
      MTIME=+cloud._mtime||MTIME; try{ localStorage.setItem(MTIME_KEY,String(MTIME)); }catch(e){}
    }
  }
  function hasLocalData(){
    var k;
    for(k in known){ if(Math.abs(decTs(known[k]))>0) return true; }
    for(k in visited){ if(Math.abs(decTs(visited[k]))>0) return true; }
    for(k in HL){ if(HL[k] && HL[k].length) return true; }
    return false;
  }

  function knownCount(){ var n=0; for(var k in known){ if(decTs(known[k])>0) n++; } return n; }
  // 标记值：>0 已标记(值=时间戳)，<0 已取消(负时间戳)；兼容旧毫秒数字与 base36 秒
  function isMarked(obj,k){ return decTs(obj[k]) > 0; }

  // ---------- 下拉选项（语速/停顿，替代滑块，手机好点选） ----------
  function fillRateSelects(){
    var en=''; for(var v=8; v<=15; v++){ var s=(v/10).toFixed(1); en+='<option value="'+s+'">'+s+'×</option>'; }
    rate.innerHTML=en; rate.value='1.0';
    var zh=''; for(var w=10; w<=25; w++){ var t=(w/10).toFixed(1); zh+='<option value="'+t+'">'+t+'×</option>'; }
    zhrate.innerHTML=zh; zhrate.value='1.4';
  }
  function fillGapSelect(){
    var h=''; for(var ms=0; ms<=1500; ms+=50){ h+='<option value="'+ms+'">'+ms+' ms</option>'; }
    gapMsEl.innerHTML=h; gapMsEl.value='0';
  }
  function pickSelect(sel, val){ if(!sel) return; for(var i=0;i<sel.options.length;i++){ if(sel.options[i].value===val){ sel.value=val; return; } } }

  // ---------- 界面记忆：语速/每页/页码/朗读设置 ----------
  function saveUI(touch){
    saveJSON(UI_KEY,{ rate:enRate(), zhrate:zhRate(), size:+pageSizeSel.value,
      page:page, enRep:enRep, zhRep:zhRep, gapMs:gapMs, voiceEn:voiceEnURI, voiceZh:voiceZhURI,
      gridStyle:gridStyle, topGap:topGap, bottomGap:bottomGap, exRetap:exRetapMs }, !touch);
  }
  function loadUI(){
    var u=loadJSON(UI_KEY);
    if(u.rate!=null) pickSelect(rate, String(u.rate));
    if(u.zhrate!=null) pickSelect(zhrate, String(u.zhrate));
    if(u.size){ var o=pageSizeSel.querySelector('option[value="'+u.size+'"]'); if(o) pageSizeSel.value=u.size; }
    if(u.page>=1) page=u.page;
    if(u.enRep>=1 && u.enRep<=5) enRep=u.enRep;
    if(u.zhRep>=1 && u.zhRep<=3) zhRep=u.zhRep;
    if(u.gapMs>=0 && u.gapMs<=1500){ gapMs=u.gapMs; pickSelect(gapMsEl, String(gapMs)); }
    if(u.voiceEn) voiceEnURI=u.voiceEn;
    if(u.voiceZh) voiceZhURI=u.voiceZh;
    if(u.gridStyle) gridStyle=u.gridStyle;
    if(u.topGap!=null && u.topGap>=0 && u.topGap<=200) topGap=+u.topGap;
    if(u.bottomGap!=null && u.bottomGap>=0 && u.bottomGap<=200) bottomGap=+u.bottomGap;
    if(u.exRetap!=null && u.exRetap>=500 && u.exRetap<=10000) exRetapMs=+u.exRetap;
    enRepSel.value=enRep; zhRepSel.value=zhRep;
    if(gridStyleSel) gridStyleSel.value=gridStyle;
    if(topGapInput) topGapInput.value=topGap;
    if(bottomGapInput) bottomGapInput.value=bottomGap;
    if(exRetapInput) exRetapInput.value=exRetapMs;
    applyTopGap(); applyBottomGap();
  }
  function applyTopGap(){ try{ document.documentElement.style.setProperty('--safe-top-gap', (topGap|0)+'px'); }catch(e){} }
  function applyBottomGap(){ try{ document.documentElement.style.setProperty('--bottom-gap', (bottomGap|0)+'px'); }catch(e){} }

  // ---------- 主题 ----------
  var DEFAULT_THEME={bg:'#e8ebe6',topbar:'#ffffff',toolbar:'#f6f8f4',panel:'#ffffff',
    text:'#2b322c',muted:'#74807a',accent:'#5f7d6b',border:'#dde2da',word:'#2f4237',
    exbg:'#f7faf6',exborder:'#d8e0d6',exen:'#2f3f36',
    bartext:'#2b322c',gridline:'rgba(43,50,44,.06)',dark:false};
  var PRESETS={
    default: DEFAULT_THEME,
    warm:{bg:'#efe7da',topbar:'#fbf3e6',toolbar:'#f4ead9',panel:'#fffaf0',text:'#3a3228',
          muted:'#8a7d6a',accent:'#b07d4a',border:'#e2d5c1',word:'#4a3d2e',
          exbg:'#f7efe0',exborder:'#e2d5c1',exen:'#5a4a36',
          bartext:'#3a3228',gridline:'rgba(120,90,50,.10)',dark:false},
    dark:{bg:'#171b19',topbar:'#202623',toolbar:'#242b27',panel:'#2a322d',text:'#e7ece6',
          muted:'#9aa79e',accent:'#8fbfa3',border:'#3a443d',word:'#eaf1ea',
          exbg:'#333c36',exborder:'#46524a',exen:'#dbe6dd',
          bartext:'#e7ece6',gridline:'rgba(255,255,255,.06)',dark:true},
    contrast:{bg:'#ffffff',topbar:'#000000',toolbar:'#111111',panel:'#ffffff',text:'#000000',
          muted:'#555555',accent:'#0a63c9',border:'#000000',word:'#000000',
          exbg:'#ffffff',exborder:'#000000',exen:'#000000',
          bartext:'#ffffff',gridline:'rgba(0,0,0,.10)',dark:false},
    /* 仲春：淡粉 + 淡绿 */
    spring:{bg:'#eef4ec',topbar:'#fdf6f8',toolbar:'#f2f8f0',panel:'#ffffff',text:'#3a3a36',
          muted:'#8a9088',accent:'#c98ba3',border:'#e6ded9',word:'#4a5a4e',
          exbg:'#fbf6f8',exborder:'#ecdee4',exen:'#3a4a3e',
          bartext:'#3a3a36',gridline:'rgba(150,120,130,.10)',dark:false},
    /* 深蓝亚麻：深蓝卡片白字 + 亚麻暖白（手帐） */
    denim:{bg:'#d9cebb',topbar:'#20293f',toolbar:'#2a3550',panel:'#22304d',text:'#f3ede0',
          muted:'#c6bca9',accent:'#9db4d6',border:'#3a4a68',word:'#ffffff',
          exbg:'#2c3c5c',exborder:'#46597c',exen:'#eaf0f7',
          bartext:'#f3ede0',gridline:'rgba(255,255,255,.07)',dark:true},
    /* 吉田：日式莫兰迪，深蓝顶栏 + 米背景 + 灰粉 */
    yoshida:{bg:'#e8d5c4',topbar:'#123e68',toolbar:'#1b4a76',panel:'#fbf4ea',text:'#2c3a48',
          muted:'#6b696e',accent:'#a86b74',border:'#d8c3ae',word:'#123e68',
          exbg:'#f3e7d8',exborder:'#dcc9b4',exen:'#2c3a48',
          bartext:'#f3ede2',gridline:'rgba(18,62,104,.08)',dark:false},
    /* 莫兰迪三色：淡粉 / 极淡粉 / 灰绿 */
    morandi:{bg:'#f3e6e8',topbar:'#e7cdd2',toolbar:'#efdfe1',panel:'#fbf5f5',text:'#4a4448',
          muted:'#928589',accent:'#7fa596',border:'#e5d4d6',word:'#5a5460',
          exbg:'#f7ecee',exborder:'#e6d6d8',exen:'#4a4448',
          bartext:'#4a4448',gridline:'rgba(150,130,135,.10)',dark:false},
    /* 水库浅滩：淡蓝→蓝→淡蓝绿渐变 */
    reservoir:{bg:'linear-gradient(180deg,#d3e7ee 0%,#a9cad8 46%,#a9cbbf 100%)',
          topbar:'#bcd9e3',toolbar:'#c6dde5',panel:'#f3fafb',text:'#2a3d42',
          muted:'#5f7a80',accent:'#3f7d93',border:'#cfe0e4',word:'#235a6d',
          exbg:'#eaf5f6',exborder:'#d3e6e9',exen:'#2a3d42',
          bartext:'#24424c',gridline:'rgba(40,90,110,.10)',dark:false}
  };
  var theme={};
  function applyTheme(){
    var r=document.documentElement.style;
    r.setProperty('--bg',theme.bg);        r.setProperty('--topbar',theme.topbar);
    r.setProperty('--toolbar',theme.toolbar); r.setProperty('--panel',theme.panel);
    r.setProperty('--text',theme.text);    r.setProperty('--muted',theme.muted);
    r.setProperty('--accent',theme.accent); r.setProperty('--border',theme.border);
    r.setProperty('--word',theme.word);    r.setProperty('--ex-bg',theme.exbg);
    r.setProperty('--ex-border',theme.exborder); r.setProperty('--ex-en',theme.exen);
    r.setProperty('--bar-text', theme.bartext||theme.text);
    r.setProperty('--grid-line', theme.gridline||'rgba(43,50,44,.06)');
    // 按主题深浅设 color-scheme，修复深色下 select 箭头/滚动条看不清
    try{ document.documentElement.style.colorScheme = theme.dark ? 'dark' : 'light'; }catch(e){}
    var map={bg:'c-bg',topbar:'c-topbar',toolbar:'c-toolbar',panel:'c-panel',text:'c-text',accent:'c-accent'};
    for(var k in map){ var el=document.getElementById(map[k]); if(el && /^#[0-9a-fA-F]{3,8}$/.test(theme[k]||'')) el.value=theme[k]; }
    var mt=document.querySelector('meta[name="theme-color"]'); if(mt && /^#/.test(theme.topbar||'')) mt.setAttribute('content',theme.topbar);
  }
  function applyGrid(){ document.body.setAttribute('data-grid', gridStyle||'none'); }
  function markActivePreset(name){
    var bs=document.querySelectorAll('#settings [data-preset]');
    for(var i=0;i<bs.length;i++){ bs[i].classList.toggle('active', bs[i].dataset.preset===name); }
  }
  function guessPreset(){
    for(var k in PRESETS){ var p=PRESETS[k];
      if(p.bg===theme.bg && p.panel===theme.panel && p.accent===theme.accent) return k; }
    return '';
  }
  function loadTheme(){ var t=loadJSON(THEME_KEY); theme=Object.assign({},DEFAULT_THEME,t); applyTheme(); markActivePreset(guessPreset()); }
  function setTheme(patch){ theme=Object.assign({},theme,patch); applyTheme(); saveJSON(THEME_KEY,theme); }

  // ---------- 音频（全系统语音） ----------
  function enRate(){ var v=parseFloat(rate.value); return (v>=0.5&&v<=2)?v:1; }
  function zhRate(){ var v=parseFloat(zhrate.value); return (v>=0.5&&v<=3)?v:1.4; }

  // 词性缩写 → 中文读法
  var POS_MAP={abbr:'缩写',adj:'形容词',adv:'副词',prep:'介词',conj:'连词',pron:'代词',aux:'助动词',art:'冠词',int:'感叹词',num:'数词',vt:'动词',vi:'动词',ad:'副词',n:'名词',a:'形容词',v:'动词'};
  function cleanDef(def){
    if(!def) return '';
    var segs=String(def).split(/[;；]/).map(function(seg){
      var s=seg;
      s=s.replace(/[（(][^）)]*[）)]/g,'');       // 去括号补充
      s=s.replace(/\[[^\]]*\]/g,'');              // 去方括号语法注记 [pl.] 等
      s=s.replace(/\b(abbr|adj|adv|prep|conj|pron|aux|art|int|num|vt|vi|ad|n|a|v)\s*\./gi, function(m,p){
        return '\u0001'+(POS_MAP[p.toLowerCase()]||'');   // 词性前放占位符（停顿点）
      });
      s=s.replace(/[~^*<>\[\]{}"“”&…—·]/g,'');     // 去符号
      s=s.split(/[,，、\/]/).map(function(p){ return p.replace(/\s+/g,''); }).filter(Boolean).join('');
      s=s.replace(/\u0001/g,'，');                 // 词性边界恢复逗号（停顿）
      s=s.replace(/^[，\s]+|[，\s]+$/g,'');
      return s;
    }).filter(Boolean);
    return segs.join('；');                        // 分号段之间 → 停顿
  }

  function nativePlugin(){ try{ return (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.NativeTTS) || null; }catch(e){ return null; } }
  function speechCancel(){
    try{ var NP=nativePlugin(); if(NP){ try{ NP.stop(); }catch(e2){} } }catch(e){}
    try{ if(window.speechSynthesis) speechSynthesis.cancel(); }catch(e){}
    lastCancelAt=Date.now();
  }

  // 系统语音：lang = 'en' | 'zh'
  // iOS 坑：①getVoices() 首次为空（异步加载）②首次 speak 必须在用户手势里解锁
  //         ③加到主屏的独立 PWA 里音频会话默认没激活 → 首次点按时要同步唤醒（WebAudio + audio 元素）
  var SYS_VOICES=[], sysUnlocked=false;
  var CUR_UTTER=null;          // 持有引用，防 iOS 提前回收导致无声
  var lastCancelAt=0;          // 记录 cancel 时间，避免 cancel 后立刻 speak 被吞
  var AUDIO_CTX=null, AUDIO_EL=null, audioUnlocked=false;
  function refreshVoices(){
    try{ SYS_VOICES=(window.speechSynthesis && speechSynthesis.getVoices())||[]; }catch(e){ SYS_VOICES=[]; }
    try{ fillVoiceSelects(); }catch(e){}
  }
  // 把可用语音填进设置里的下拉（英文/中文各一组），供用户自选
  function fillVoiceSelects(){
    if(nativePlugin()) return;   // 原生语音模式：由 loadNativeVoices 填充
    function fill(sel, prefix, cur){
      if(!sel) return;
      var seen={}, html='<option value="">自动（推荐）</option>';
      for(var i=0;i<SYS_VOICES.length;i++){
        var v=SYS_VOICES[i]; var lang=(v.lang||'').toLowerCase();
        if(lang.indexOf(prefix)!==0) continue;
        var uri=v.voiceURI||(v.name+'|'+v.lang);
        if(seen[uri]) continue; seen[uri]=1;
        html+='<option value="'+esc(uri)+'">'+esc('['+v.lang+'] '+(v.name||''))+'</option>';
      }
      var keep=sel.value;
      sel.innerHTML=html;
      var want=cur||keep, has=false;
      for(var j=0;j<sel.options.length;j++){ if(sel.options[j].value===want){ has=true; break; } }
      sel.value = has ? want : '';
    }
    fill(voiceEnSel,'en',voiceEnURI);
    fill(voiceZhSel,'zh',voiceZhURI);
  }
  if(window.speechSynthesis){
    refreshVoices();
    try{ speechSynthesis.onvoiceschanged=refreshVoices; }catch(e){}
  }
  // 原生语音模式：从原生桥取全量系统语音，填充下拉（含 enhanced/premium）
  var NATIVE_VOICES=null;
  function fillSelectsFromList(vs, prefix, sel, cur){
    if(!sel) return;
    var html='<option value="">自动（最佳系统语音）</option>';
    for(var i=0;i<vs.length;i++){ var v=vs[i]; var lg=(v.lang||'').toLowerCase(); if(lg.indexOf(prefix)!==0) continue;
      var tag='['+v.lang+'] '+(v.name||'');
      if(v.quality && v.quality!=='default') tag+=' · '+v.quality;
      html+='<option value="'+esc(v.id)+'">'+esc(tag)+'</option>';
    }
    var keep=sel.value; sel.innerHTML=html;
    var want=cur||keep, has=false;
    for(var j=0;j<sel.options.length;j++){ if(sel.options[j].value===want){ has=true; break; } }
    sel.value=has?want:'';
  }
  function loadNativeVoices(){
    var NP=nativePlugin(); if(!NP||!NP.getVoices) return;
    try{ NP.getVoices().then(function(res){
      var vs=(res&&res.voices)||[]; NATIVE_VOICES=vs;
      fillSelectsFromList(vs,'en',voiceEnSel,voiceEnURI);
      fillSelectsFromList(vs,'zh',voiceZhSel,voiceZhURI);
    }).catch(function(){}); }catch(e){}
  }
  // 同步唤醒音频会话（必须在用户手势里、同步执行；standalone PWA 尤其需要）
  function unlockAudioSession(){
    if(audioUnlocked) return;
    try{ if(navigator.audioSession) navigator.audioSession.type='playback'; }catch(e){}
    try{
      var AC=window.AudioContext||window.webkitAudioContext;
      if(AC && !AUDIO_CTX){ AUDIO_CTX=new AC(); }
      if(AUDIO_CTX && AUDIO_CTX.state==='suspended'){ AUDIO_CTX.resume(); }
      if(AUDIO_CTX){
        var buf=AUDIO_CTX.createBuffer(1,1,22050);
        var src=AUDIO_CTX.createBufferSource(); src.buffer=buf;
        src.connect(AUDIO_CTX.destination); src.start(0);
      }
    }catch(e){}
    try{
      if(!AUDIO_EL){
        AUDIO_EL=document.createElement('audio');
        AUDIO_EL.setAttribute('playsinline','');
        AUDIO_EL.setAttribute('webkit-playsinline','');
        AUDIO_EL.preload='auto';
        AUDIO_EL.src='silent.wav';
      }
      AUDIO_EL.muted=false; AUDIO_EL.volume=0.01;
      var p=AUDIO_EL.play(); if(p&&p.catch) p.catch(function(){});
    }catch(e){}
    audioUnlocked=true;
  }
  function unlockSpeech(){
    unlockAudioSession();
    if(sysUnlocked || !window.speechSynthesis) return;
    try{
      var u=new SpeechSynthesisUtterance(' ');
      u.volume=0;
      speechSynthesis.speak(u);
      sysUnlocked=true;
    }catch(e){}
  }

  function speakSys(text, onEnd, lang){
    var NP=nativePlugin();
    if(NP){
      var wrate=(lang==='zh')? zhRate() : enRate();
      var vid=(lang==='zh')? voiceZhURI : voiceEnURI;
      var opts={ text:text, lang:(lang==='zh'?'zh':'en'), rate:wrate };
      if(vid) opts.voiceId=vid;
      try{
        var pr=NP.speak(opts);
        if(pr && pr.then){ pr.then(function(){ onEnd&&onEnd(); }).catch(function(){ onEnd&&onEnd(); }); }
        else { onEnd&&onEnd(); }
      }catch(e){ onEnd&&onEnd(); }
      return;
    }
    if(!window.speechSynthesis){ if(onEnd) onEnd(); return; }
    if(!SYS_VOICES.length) refreshVoices();
    var doSpeak=function(){
      var u=new SpeechSynthesisUtterance(text);
      var pre=(lang==='zh')?'zh':'en';
      var cand=SYS_VOICES.filter(function(v){ return (v.lang||'').toLowerCase().indexOf(pre)===0; });
      var want=(lang==='zh')?voiceZhURI:voiceEnURI;
      var pick=null;
      if(want){ pick=cand.filter(function(v){ return (v.voiceURI||(v.name+'|'+v.lang))===want; })[0]||null; }
      if(!pick){ // 自动：英文优先 en-US，中文优先 zh-CN；再退本地语音
        var pref=(lang==='zh')?'zh-cn':'en-us';
        var byPref=cand.filter(function(v){ return (v.lang||'').toLowerCase()===pref; });
        var loc=cand.filter(function(v){ return v.localService; });
        pick=byPref[0]||loc[0]||cand[0]||null;
      }
      u.lang = pick ? pick.lang : ((lang==='zh')?'zh-CN':'en-US');
      if(pick) u.voice=pick;
      u.rate = (lang==='zh')? zhRate() : enRate();
      var ended=false;
      u.onend=function(){ CUR_UTTER=null; if(ended) return; ended=true; onEnd&&onEnd(); };
      u.onerror=function(){ CUR_UTTER=null; if(ended) return; ended=true; onEnd&&onEnd(); };
      CUR_UTTER=u;                                   // 保持引用，防 iOS 提前回收
      try{ speechSynthesis.speak(u); }catch(e){ CUR_UTTER=null; if(!ended){ ended=true; onEnd&&onEnd(); } }
      try{ if(speechSynthesis.paused) speechSynthesis.resume(); }catch(e){}
    };
    // iOS：cancel 后立刻 speak 会被吞，最近 120ms 内 cancel 过就稍等再播
    var wait=120-(Date.now()-lastCancelAt);
    if(wait>0){ setTimeout(doSpeak, wait); } else { doSpeak(); }
  }

  function speakEn(text, onEnd){ speakSys(text, onEnd, 'en'); }
  function speakZh(text, onEnd){ speakSys(text, onEnd, 'zh'); }

  // ---------- 语音诊断（排障用：显示可用语音数量、speak 事件是否触发） ----------
  function runVoiceDiag(){
    var box=document.getElementById('diagBox');
    if(!box){
      box=document.createElement('div'); box.id='diagBox';
      box.style.cssText='position:fixed;left:8px;right:8px;top:8px;bottom:8px;z-index:99999;background:#111;color:#0f0;font:12px/1.5 ui-monospace,Menlo,monospace;padding:12px;overflow:auto;border-radius:10px;white-space:pre-wrap;';
      document.body.appendChild(box);
    }
    box.textContent='';
    var push=function(s){ box.textContent += s+'\n'; box.scrollTop=box.scrollHeight; };
    var close=document.createElement('button');
    close.textContent='关闭'; close.style.cssText='position:fixed;right:16px;top:16px;z-index:100000;padding:6px 12px;';
    close.onclick=function(){ box.remove(); close.remove(); };
    document.body.appendChild(close);

    push('=== 语音诊断 ===');
    var ss=window.speechSynthesis;
    push('speechSynthesis 存在: '+!!ss);
    if(!ss) return;
    var vs=[]; try{ vs=ss.getVoices()||[]; }catch(e){}
    push('可用语音数量: '+vs.length);
    vs.slice(0,20).forEach(function(v){ push('  · ['+v.lang+'] '+(v.name||'')+'  local='+v.localService); });
    if(!vs.length) push('  ⚠ 语音列表为空（通常需先点一下页面触发加载，或多点几次刷新）');
    push('状态: speaking='+ss.speaking+' pending='+ss.pending+' paused='+ss.paused);
    try{ if(ss.paused){ ss.resume(); push('已尝试 resume()'); } }catch(e){ push('resume 异常: '+e); }

    push('--- 测试1：不指定 voice 直接说中文 ---');
    ss.cancel();
    setTimeout(function(){
      var u=new SpeechSynthesisUtterance('测试一二三');
      u.lang='zh-CN'; u.volume=1; u.rate=1;
      var started=false;
      u.onstart=function(){ started=true; push('  ✅ onstart 触发（引擎开始发声）'); };
      u.onend=function(){ push('  ✅ onend 触发'); };
      u.onerror=function(e){ push('  ❌ onerror: '+(e&&e.error)); };
      push('  调用 speak()…');
      try{ ss.speak(u); }catch(e){ push('  ❌ speak 抛错: '+e); }
      setTimeout(function(){ if(!started) push('  ❌ 2秒内 onstart 未触发（引擎没启动 / 被系统静音）'); },2000);
    },300);
  }

  // 依次播放一个步骤序列 [{text,lang,delay?}...]；delay=播这句前先停多少毫秒
  function playSeq(steps, i, token, done){
    if(token!==chainToken) return;
    if(i>=steps.length){ done&&done(); return; }
    var s=steps[i];
    var next=function(){ playSeq(steps, i+1, token, done); };
    var speak=function(){
      if(token!==chainToken) return;
      if(s.lang==='zh') speakZh(s.text, next); else speakEn(s.text, next);
    };
    if(s.delay>0){ chainTimer=setTimeout(speak, s.delay); }
    else speak();
  }

  function stopChain(){
    chainToken++;
    if(chainTimer){ clearTimeout(chainTimer); chainTimer=null; }
    if(chainEl){ chainEl.classList.remove('speaking'); chainEl=null; }
    exReadingEl=null;
    speechCancel();
  }

  // 连读：循环播 steps
  function startChain(steps, el){
    stopChain();
    var token=chainToken;
    chainEl=el;
    if(el) el.classList.add('speaking');
    (function loop(){
      if(token!==chainToken) return;
      playSeq(steps,0,token,function(){
        if(token!==chainToken) return;
        chainTimer=setTimeout(loop,500);
      });
    })();
  }

  function flashEl(el){
    if(!el) return;
    el.classList.add('speaking');
    var dur = el.classList.contains('ex') ? Math.max(1400,(el.dataset.en||'').length*80)
                                          : Math.max(900, enRep*520+zhRep*700);
    clearTimeout(el._ft);
    el._ft=setTimeout(function(){ if(el!==chainEl) el.classList.remove('speaking'); }, dur);
  }

  // 例句：英文 → （可调停顿）→ 中文
  function exampleSteps(exEl){
    var en=exEl.dataset.en||'';
    var zhEl=exEl.querySelector('.zh');
    var zh=zhEl?zhEl.textContent:'';
    var steps=[];
    if(en) steps.push({text:en,lang:'en'});
    if(zh && ZH_SPEAK) steps.push({text:zh,lang:'zh',delay:gapMs});
    return steps;
  }

  function readExample(exEl){
    var steps=exampleSteps(exEl);
    if(!steps.length) return;
    if(chainOn){
      var same=(chainEl===exEl);
      if(same){ stopChain(); return; }
      startChain(steps, exEl); tipText('连读中：'+steps[0].text);
    } else {
      var now=Date.now();
      // 同一例句还在读、且距开始不到冷静期 → 「我已在读」，不打断，接着读（消除快速连点造成的抽动）
      if(exReadingEl===exEl && (now-exReadStartAt)<exRetapMs){
        flashEl(exEl);
        tipText('正在朗读…（再点会重读，需间隔 '+(exRetapMs/1000)+' 秒）');
        return;
      }
      flashEl(exEl);
      stopChain();
      var token=++chainToken;
      exReadingEl=exEl; exReadStartAt=now;
      playSeq(steps,0,token,function(){ if(exReadingEl===exEl && token===chainToken) exReadingEl=null; });
    }
  }

  // 点单词：英文读 enRep 遍（间隔 320ms）→ 中文释义读 zhRep 遍
  function readWord(w,card){
    if(!w) return;
    var zh='';
    var defEl=card?card.querySelector('.def'):null;
    if(defEl) zh=cleanDef(defEl.textContent);
    var steps=[], i;
    for(i=0;i<enRep;i++) steps.push({text:w,lang:'en',delay:i===0?0:320});
    if(zh && ZH_SPEAK) for(i=0;i<zhRep;i++) steps.push({text:zh,lang:'zh',delay:i===0?gapMs:320});
    if(chainOn){
      if(chainEl===card){ stopChain(); return; }
      startChain(steps, card);
      tipText('连读中：'+w);
    } else {
      flashEl(card);
      stopChain();
      var token=++chainToken;
      playSeq(steps,0,token,null);
    }
  }

  // ---------- 例句英文分词（逐词 span，供悬停放大） ----------
  var WORD_RE=/[A-Za-z]+(?:['’\-][A-Za-z]+)*/g;
  function enHTML(en){
    var out='', last=0, m;
    WORD_RE.lastIndex=0;
    while((m=WORD_RE.exec(en))){
      out+=esc(en.slice(last,m.index));
      out+='<span class="wd" data-w="'+esc(m[0])+'">'+esc(m[0])+'</span>';
      last=m.index+m[0].length;
    }
    out+=esc(en.slice(last));
    return out;
  }

  // ---------- 卡片 ----------
  function cardEl(it){
    var c=document.createElement('div');
    c.className='card'+(isMarked(known,it.w)?' known':'')+(isMarked(visited,it.w)?' visited':'');
    c.dataset.w=it.w;
    var html='<button class="pass" title="标记已熟悉 / 再点取消">过</button>'
      +'<div class="w">'+esc(it.w)+'</div>'
      +'<div class="ipa">'+(it.ipa?'['+esc(it.ipa)+']':'')+'</div>'
      +'<div class="def">'+esc(it.def)+'</div>';
    var ex=EX[it.w]||EX[it.w.toLowerCase()];
    if(ex&&ex.length){
      ex.forEach(function(e,i){
        html+='<div class="ex" data-id="'+esc(it.w+'#'+i)+'" data-en="'+esc(e.en)+'">'
            +'<div class="en">'+enHTML(e.en)+'</div>'
            +(e.zh?'<div class="zh">'+esc(e.zh)+'</div>':'')
            +'</div>';
      });
    }
    c.innerHTML=html;
    return c;
  }

  function filtered(){
    var q=search.value.trim().toLowerCase();
    var list=ALL;
    if(q) list=list.filter(function(x){ return x.w.toLowerCase().indexOf(q)>=0 || x.def.toLowerCase().indexOf(q)>=0; });
    return list;
  }
  function visibleCount(){
    var list=filtered();
    if(!hideKnown) return list.length;
    return list.filter(function(x){ return !isMarked(known,x.w); }).length;
  }

  // 竖向瀑布流
  function layoutCards(cards, emptyMsg){
    grid.replaceChildren();
    hideMagnify();
    if(!cards.length){
      var e=document.createElement('div');
      e.style.cssText='flex:1 1 100%;text-align:center;color:var(--muted);font-size:14px;padding:40px 0;';
      e.textContent=emptyMsg||'没有匹配的单词';
      grid.appendChild(e);
      rebuildHighlights();
      return;
    }
    var cs=getComputedStyle(grid);
    var padX=(parseFloat(cs.paddingLeft)||0)+(parseFloat(cs.paddingRight)||0);
    var gap=14, minW=206;
    var inner=Math.max(minW, grid.clientWidth-padX);
    var n=Math.max(1, Math.floor((inner+gap)/(minW+gap)));
    var cols=[], hs=[];
    for(var i=0;i<n;i++){ var c=document.createElement('div'); c.className='mcol'; grid.appendChild(c); cols.push(c); hs.push(0); }
    cards.forEach(function(it){
      var mi=0;
      for(var j=1;j<n;j++){ if(hs[j]<hs[mi]) mi=j; }
      cols[mi].appendChild(cardEl(it));
      hs[mi]=cols[mi].offsetHeight;
    });
    rebuildHighlights();
  }

  function render(keepScroll){
    stopChain();
    size=+pageSizeSel.value;
    var list=filtered();
    var totalPages=Math.max(1, Math.ceil(list.length/size));
    if(page>totalPages) page=totalPages;
    if(page<1) page=1;
    var start=(page-1)*size;
    var slice=list.slice(start,start+size);
    var vis=slice;
    if(hideKnown) vis=slice.filter(function(x){ return !isMarked(known,x.w); });
    var emptyMsg = list.length ? '本页的单词都已标「过」并隐藏' : '';
    layoutCards(vis, emptyMsg);
    pageInfo.textContent=page+' / '+totalPages;
    statsEl.textContent='已过 '+knownCount()+' · 共 '+ALL.length+' · 当前 '+visibleCount();
    if(!keepScroll) grid.scrollTop=0;
    saveUI();
  }

  function toggleKnown(w){
    var willKnown = !isMarked(known,w);
    known[w] = markVal(willKnown);
    saveJSON(KNOWN_KEY,known);
    if(hideKnown){
      // 隐藏模式下不整页重排（replaceChildren 会把 scrollTop 清零导致跳回顶部）：只把这一张淡出移除
      var all=grid.querySelectorAll('.card');
      for(var j=0;j<all.length;j++){
        if(all[j].dataset.w!==w) continue;
        (function(el){
          el.style.transition='opacity .18s, transform .18s';
          el.style.opacity='0'; el.style.transform='scale(.96)';
          setTimeout(function(){ if(el&&el.parentNode) el.parentNode.removeChild(el); },180);
        })(all[j]);
      }
      statsEl.textContent='已过 '+knownCount()+' · 共 '+ALL.length+' · 当前 '+visibleCount();
      return;
    }
    var cards=grid.querySelectorAll('.card');
    for(var i=0;i<cards.length;i++){
      if(cards[i].dataset.w===w){ cards[i].classList.toggle('known', isMarked(known,w)); }
    }
    statsEl.textContent='已过 '+knownCount()+' · 共 '+ALL.length+' · 当前 '+visibleCount();
  }

  function toggleVisited(w, card){
    visited[w] = markVal(!isMarked(visited,w));
    saveJSON(VISITED_KEY,visited);
    if(card) card.classList.toggle('visited', isMarked(visited,w));
  }

  // ---------- 长按放大（仅例句里的单词） ----------
  var magHideT=null;
  var holdT=null, holdEl=null;

  function openMagnify(word, rect){
    if(!word) return;
    var v=VOCMAP[word.toLowerCase()];
    var html='<div class="mw">'+esc(word)+'</div>';
    if(v){
      if(v.ipa) html+='<div class="mi">['+esc(v.ipa)+']</div>';
      if(v.def) html+='<div class="md">'+esc(v.def)+'</div>';
    } else {
      html+='<div class="mtip">（词表外·仅放大）</div>';
    }
    magnify.innerHTML=html;
    magnify.classList.add('show');
    var mw=magnify.offsetWidth, mh=magnify.offsetHeight;
    var lx=rect.right+6, ty=rect.bottom+6;
    if(lx+mw>window.innerWidth-8) lx=window.innerWidth-mw-8;
    if(lx<8) lx=8;
    if(ty+mh>window.innerHeight-8) ty=rect.top-mh-6;
    if(ty<8) ty=8;
    magnify.style.left=lx+'px'; magnify.style.top=ty+'px';
    clearTimeout(magHideT);
    magHideT=setTimeout(hideMagnify, 6000);
  }
  function hideMagnify(){ clearTimeout(magHideT); magnify.classList.remove('show'); }

  function cancelHold(){
    if(holdT){ clearTimeout(holdT); holdT=null; }
    if(holdOpened){ suppressClickUntil=Date.now()+700; holdOpened=false; }
    holdEl=null;
  }
  var holdOpened=false;
  grid.addEventListener('pointerdown', function(e){
    if(e.button!==0) return;
    var t=e.target.closest('.wd'); if(!t) return;
    holdEl=t; holdOpened=false;
    holdT=setTimeout(function(){
      holdT=null; holdOpened=true;
      openMagnify(t.dataset.w, t.getBoundingClientRect());
      suppressClickUntil=Date.now()+700;
    }, 600);
  });
  document.addEventListener('pointerup', cancelHold);
  document.addEventListener('pointercancel', cancelHold);
  grid.addEventListener('pointermove', function(e){
    if(!holdT) return;
    var t=e.target.closest?e.target.closest('.wd'):null;
    if(t!==holdEl) cancelHold();
  });

  // ---------- 选中文本高光 ----------
  function highlightSupported(){ return !!(window.CSS && CSS.highlights && typeof Highlight!=='undefined'); }

  function rangeFromOffsets(root, start, end){
    var walker=document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null, false);
    var node, pos=0, sn=null, so=0, en=null, eo=0;
    while((node=walker.nextNode())){
      var len=node.nodeValue.length;
      if(sn===null && pos+len>=start){ sn=node; so=Math.max(0,start-pos); }
      if(sn!==null && pos+len>=end){ en=node; eo=Math.min(len, end-pos); break; }
      pos+=len;
    }
    if(!sn||!en) return null;
    try{ var r=document.createRange(); r.setStart(sn,so); r.setEnd(en,eo); return r; }catch(e){ return null; }
  }

  function rebuildHighlights(){
    if(!highlightSupported()) return;
    try{
      var h=new Highlight();
      grid.querySelectorAll('.ex').forEach(function(ex){
        var arr=HL[ex.dataset.id]; if(!arr||!arr.length) return;
        arr.forEach(function(r){
          var el=ex.querySelector('.'+r.f); if(!el) return;
          var rg=rangeFromOffsets(el,r.s,r.e); if(rg) h.add(rg);
        });
      });
      CSS.highlights.set('userhl', h);
    }catch(e){}
  }

  function fieldOffsets(field, range){
    var a=document.createRange(); a.selectNodeContents(field); a.setEnd(range.startContainer, range.startOffset);
    var b=document.createRange(); b.selectNodeContents(field); b.setEnd(range.endContainer, range.endOffset);
    return {s:a.toString().length, e:b.toString().length};
  }

  function fieldOf(node){
    var el=(node&&node.nodeType===1)?node:(node?node.parentNode:null);
    if(!el||!el.closest) return null;
    var f=el.closest('.en,.zh');
    if(!f) return null;
    var ex=f.closest('.ex');
    if(!ex) return null;
    return {field:f, ex:ex};
  }

  var pendingSel=null, pendingMode='add';
  function showSelfloat(rect){
    var id=pendingSel.ex.dataset.id;
    var arr=HL[id]||[];
    var inter=arr.filter(function(r){ return r.f===pendingSel.f && !(r.e<=pendingSel.s || r.s>=pendingSel.e); });
    pendingMode = inter.length ? 'remove' : 'add';
    selfloatBtn.textContent = (pendingMode==='remove') ? '取消高光' : '画高光';
    selfloat.classList.add('show');
    var w=selfloat.offsetWidth||90, h=selfloat.offsetHeight||30;
    var lx=rect.left+rect.width/2 - w/2, ty=rect.bottom+6;
    if(lx<8) lx=8;
    if(lx+w>window.innerWidth-8) lx=window.innerWidth-w-8;
    if(ty+h>window.innerHeight-8) ty=rect.top-h-6;
    selfloat.style.left=lx+'px'; selfloat.style.top=ty+'px';
  }
  function hideSelfloat(){ selfloat.classList.remove('show'); }

  document.addEventListener('mouseup', function(e){
    if(e.target && e.target.closest && e.target.closest('#selfloat')) return;
    setTimeout(function(){
      var sel=window.getSelection();
      if(!sel||sel.isCollapsed||sel.rangeCount===0){ hideSelfloat(); return; }
      var range=sel.getRangeAt(0);
      var fo=fieldOf(range.commonAncestorContainer)||fieldOf(range.startContainer);
      if(!fo){ hideSelfloat(); return; }
      if(!fo.field.contains(range.startContainer) || !fo.field.contains(range.endContainer)){ hideSelfloat(); return; }
      var offs=fieldOffsets(fo.field, range);
      if(offs.e<=offs.s){ hideSelfloat(); return; }
      pendingSel={ex:fo.ex, f:fo.field.classList.contains('en')?'en':'zh', s:offs.s, e:offs.e};
      showSelfloat(range.getBoundingClientRect());
      suppressClickUntil=Date.now()+600;
    }, 0);
  });

  selfloatBtn.addEventListener('mousedown', function(e){ e.preventDefault(); e.stopPropagation(); });
  selfloatBtn.addEventListener('click', function(e){
    e.preventDefault(); e.stopPropagation();
    if(!pendingSel) return;
    var id=pendingSel.ex.dataset.id, f=pendingSel.f, s=pendingSel.s, en=pendingSel.e;
    if(pendingMode==='add'){
      HL[id]=HL[id]||[];
      HL[id].push({f:f,s:s,e:en});
    } else {
      if(HL[id]) HL[id]=HL[id].filter(function(r){ return !(r.f===f && !(r.e<=s || r.s>=en)); });
      if(HL[id] && !HL[id].length) delete HL[id];
    }
    saveJSON(HL_KEY,HL);
    rebuildHighlights();
    hideSelfloat();
    try{ window.getSelection().removeAllRanges(); }catch(e2){}
    pendingSel=null;
    tipText(pendingMode==='add'?'已画高光':'已取消高光');
  });

  // ---------- 事件 ----------
  grid.addEventListener('click', function(e){
    if(Date.now()<suppressClickUntil) return;
    var card=e.target.closest('.card'); if(!card) return;
    if(e.target.closest('.pass')){ toggleKnown(card.dataset.w); return; }
    var exEl=e.target.closest('.ex');
    if(exEl){ readExample(exEl); return; }
    readWord(card.dataset.w, card);
    toggleVisited(card.dataset.w, card);
  });

  document.addEventListener('mousedown', function(e){
    if(!e.target.closest('#selfloat')) hideSelfloat();
    if(!e.target.closest('#magnify')) hideMagnify();
  });
  document.addEventListener('keydown', function(e){
    if(e.key==='Escape'){ hideMagnify(); hideSelfloat(); }
  });

  var st;
  search.addEventListener('input', function(){ clearTimeout(st); st=setTimeout(function(){ page=1; render(); },150); });
  btnHide.addEventListener('click', function(){ hideKnown=!hideKnown; btnHide.classList.toggle('on',hideKnown); render(true); });
  btnChain.addEventListener('click', function(){
    chainOn=!chainOn; btnChain.classList.toggle('on', chainOn);
    if(!chainOn){ stopChain(); tipText('连读已关'); }
    else { tipText('连读已开：点单词或例句会循环朗读（例句先英后中），再点同一个或关开关即停'); }
  });
  pageSizeSel.addEventListener('change', function(){ page=1; render(); });
  document.getElementById('prev').addEventListener('click', function(){ if(page>1){ page--; render(); } });
  document.getElementById('next').addEventListener('click', function(){ page++; render(); });
  rate.addEventListener('change', function(){ saveUI(true); });
  zhrate.addEventListener('change', function(){ saveUI(true); });
  enRepSel.addEventListener('change', function(){ enRep=+enRepSel.value; saveUI(true); });
  zhRepSel.addEventListener('change', function(){ zhRep=+zhRepSel.value; saveUI(true); });
  gapMsEl.addEventListener('change', function(){ gapMs=+gapMsEl.value; saveUI(true); });
  if(gridStyleSel) gridStyleSel.addEventListener('change', function(){ gridStyle=gridStyleSel.value; applyGrid(); saveUI(true); });
  if(topGapInput) topGapInput.addEventListener('input', function(){ var v=parseInt(topGapInput.value,10); if(isNaN(v)) return; if(v<0)v=0; if(v>200)v=200; topGap=v; applyTopGap(); saveUI(true); });
  if(bottomGapInput) bottomGapInput.addEventListener('input', function(){ var v=parseInt(bottomGapInput.value,10); if(isNaN(v)) return; if(v<0)v=0; if(v>200)v=200; bottomGap=v; applyBottomGap(); saveUI(true); });
  if(exRetapInput) exRetapInput.addEventListener('input', function(){ var v=parseInt(exRetapInput.value,10); if(isNaN(v)) return; if(v<500)v=500; if(v>10000)v=10000; exRetapMs=v; saveUI(true); });
  var btnTestSpeak=document.getElementById('btnTestSpeak');
  if(btnTestSpeak) btnTestSpeak.addEventListener('click', function(){
    unlockSpeech();
    try{ if(window.speechSynthesis && speechSynthesis.paused) speechSynthesis.resume(); }catch(e){}
    speakEn('hello, this is a test');
  });
  var btnVoiceDiag=document.getElementById('btnVoiceDiag');
  if(btnVoiceDiag) btnVoiceDiag.addEventListener('click', function(){ unlockSpeech(); runVoiceDiag(); });
  if(voiceEnSel) voiceEnSel.addEventListener('change', function(){ voiceEnURI=voiceEnSel.value||''; saveUI(true); unlockSpeech(); speakEn('hello'); });
  if(voiceZhSel) voiceZhSel.addEventListener('change', function(){ voiceZhURI=voiceZhSel.value||''; saveUI(true); unlockSpeech(); speakZh('你好'); });

  var rzT;
  window.addEventListener('resize', function(){ clearTimeout(rzT); rzT=setTimeout(function(){ var s=grid.scrollTop; render(); grid.scrollTop=s; }, 180); });
  grid.addEventListener('scroll', debounce(function(){ hideMagnify(); }, 160));
  window.addEventListener('scroll', function(){ hideMagnify(); }, true);

  // ---------- 设置面板 ----------
  var dlg=document.getElementById('settings');
  function openSettings(){ dlg.classList.add('open'); }
  function closeSettings(){ dlg.classList.remove('open'); }
  document.getElementById('btnSettings').addEventListener('click', openSettings);
  document.getElementById('closeSettings').addEventListener('click', closeSettings);
  document.getElementById('closeSettings2').addEventListener('click', closeSettings);
  dlg.addEventListener('click', function(e){ if(e.target===dlg) closeSettings(); });
  dlg.querySelectorAll('[data-preset]').forEach(function(b){
    b.addEventListener('click', function(){ setTheme(PRESETS[b.dataset.preset]); markActivePreset(b.dataset.preset); });
  });
  var themeInputs={bg:'c-bg',topbar:'c-topbar',toolbar:'c-toolbar',panel:'c-panel',text:'c-text',accent:'c-accent'};
  Object.keys(themeInputs).forEach(function(key){
    var el=document.getElementById(themeInputs[key]);
    if(el) el.addEventListener('input', function(){ var p={}; p[key]=el.value; setTheme(p); markActivePreset(''); });
  });
  document.getElementById('resetTheme').addEventListener('click', function(){ setTheme(DEFAULT_THEME); markActivePreset('default'); });

  // ---------- 同步记录面板（柱状图小按钮打开） ----------
  function fmtTime(ms){ if(!ms) return '—'; try{ return new Date(ms).toLocaleString(); }catch(e){ return '—'; } }
  function refreshSyncLog(){
    var byId=function(id){ return document.getElementById(id); };
    var c=loadCount();
    if(byId('logPull')) byId('logPull').textContent=c.pull+' 次';
    if(byId('logPush')) byId('logPush').textContent=c.push+' 次';
    if(byId('logLast')){ var lp=+(localStorage.getItem(LASTPULL_KEY)||0)||0; byId('logLast').textContent= lp?fmtTime(lp):'尚未同步'; }
    if(byId('logMtime')) byId('logMtime').textContent= MTIME?fmtTime(MTIME):'—';
    if(byId('logKnown')) byId('logKnown').textContent= knownCount()+' / '+ALL.length;
    if(byId('logDirty')) byId('logDirty').textContent= dirty?'有改动待上传':'已同步';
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

  // 右下角悬浮：折叠/展开顶部栏（设置入口在展开后的顶栏里）
  var fabCollapse=document.getElementById('fabCollapse');
  if(fabCollapse) fabCollapse.addEventListener('click', function(){
    var on=document.body.classList.toggle('collapsed');
    fabCollapse.setAttribute('title', on?'展开顶部栏':'收起顶部栏');
    fabCollapse.setAttribute('aria-label', on?'展开顶部栏':'收起顶部栏');
    saveUI();
  });

  // 首次触摸/点击时解锁系统语音（iOS 必需）
  ['pointerdown','touchstart','click'].forEach(function(ev){
    document.addEventListener(ev, unlockSpeech, {once:true, capture:true});
  });
  // 让 iOS 上 button:active（按下才变色）稳定生效
  document.addEventListener('touchstart', function(){}, {passive:true});

  // ---------- 初始化 ----------
  function initApp(){
    fillRateSelects();
    fillGapSelect();
    loadUI();
    loadNativeVoices();
    applyGrid();
    loadTheme();
    // 调试/分享：URL 可指定主题与纹路，如 ?theme=denim&grid=wide
    try{
      var qp=new URLSearchParams(location.search);
      var th=qp.get('theme'); if(th && PRESETS[th]){ setTheme(PRESETS[th]); markActivePreset(th); }
      var gd=qp.get('grid'); if(gd){ gridStyle=gd; applyGrid(); }
      if(qp.get('collapse')==='1') document.body.classList.add('collapsed');
      if(qp.get('settings')==='1') openSettings();
      if(qp.get('synclog')==='1') openSyncLog();
    }catch(e){}
    known=loadJSON(KNOWN_KEY);
    visited=loadJSON(VISITED_KEY);
    HL=loadJSON(HL_KEY);
    fetch('examples.json',{cache:'no-cache'})
      .then(function(r){ return r.ok?r.json():{}; })
      .catch(function(){ return {}; })
      .then(function(ex){
        EX=ex||{};
        return fetch('vocab.json',{cache:'no-cache'});
      })
      .then(function(r){ if(!r.ok) throw new Error('HTTP '+r.status); return r.json(); })
      .then(function(arr){
        ALL=arr||[];
        VOCMAP={};
        ALL.forEach(function(it){ if(it&&it.w) VOCMAP[it.w.toLowerCase()]=it; });
        tipText('就绪：'+ALL.length+' 个单词，点卡片读单词、点例句框读整句');
        render();
      })
      .catch(function(err){ tipText('读不到词表 ('+err.message+')', true); });
  }

  // ---------- 启动同步：本地秒开；按「冷启动 + 10 分钟内不重复拉」决定是否拉云端并双向合并 ----------
  function startSync(){
    loadMtime();
    lastPullAt=+(localStorage.getItem(LASTPULL_KEY)||0)||0;
    var needPull=(Date.now()-lastPullAt) > 10*60*1000;   // 冷启动或距上次同步>10分钟才拉
    if(!needPull){
      syncState='ready';
      if(dirty) doPush(false);          // 上次没传完的，补传
      tipText('使用本地进度');
      refreshSyncLog();
      return;
    }
    syncState='syncing';                // 拉取期间禁止任何上传
    tipText('正在同步云端…');
    cloudPull().then(function(cloud){
      countPull();
      if(!cloud){
        // 云端空：首次使用，把本机现有进度推上去（拉取已完成，才允许上传）
        syncState='ready';
        lastPullAt=Date.now(); saveLastPull();
        if(hasLocalData()) doPush(false);
        refreshSyncLog();
        return;
      }
      mergeCloud(cloud);
      known=loadJSON(KNOWN_KEY); visited=loadJSON(VISITED_KEY); HL=loadJSON(HL_KEY);
      loadUI(); loadTheme(); applyGrid();
      if(ALL.length) render();
      syncState='ready';
      lastPullAt=Date.now(); saveLastPull();
      if(MTIME > (+cloud._mtime||0)) doPush(false);   // 合并后本地更新 → 回推
      tipText('已从云端同步进度');
      refreshSyncLog();
    }).catch(function(){ syncState='ready'; refreshSyncLog(); });
  }

  initApp();
  startSync();
})();
