/* 单词卡 · 主题 (wc-theme)
   预设 / 应用 CSS 变量 / 切换 / 背景纹路。拆分自原 cards.js。 */
(function(){
  "use strict";
  var WC=window.WC, S=WC.s, ST=WC.storage, K=WC.K;
  var loadJSON=ST.loadJSON, saveJSON=ST.saveJSON;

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
  WC.PRESETS=PRESETS; WC.DEFAULT_THEME=DEFAULT_THEME;

  function applyTheme(){
    var theme=S.theme;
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
  function applyGrid(){ document.body.setAttribute('data-grid', S.gridStyle||'none'); }
  function markActivePreset(name){
    var bs=document.querySelectorAll('#settings [data-preset]');
    for(var i=0;i<bs.length;i++){ bs[i].classList.toggle('active', bs[i].dataset.preset===name); }
  }
  function guessPreset(){
    for(var k in PRESETS){ var p=PRESETS[k];
      if(p.bg===S.theme.bg && p.panel===S.theme.panel && p.accent===S.theme.accent) return k; }
    return '';
  }
  function loadTheme(){ var t=loadJSON(K.THEME); S.theme=Object.assign({},DEFAULT_THEME,t); applyTheme(); markActivePreset(guessPreset()); }
  function setTheme(patch){ S.theme=Object.assign({},S.theme,patch); applyTheme(); saveJSON(K.THEME,S.theme,true); }   // 只写本地；上云由保存键决定

  WC.applyTheme=applyTheme; WC.applyGrid=applyGrid; WC.markActivePreset=markActivePreset;
  WC.loadTheme=loadTheme; WC.setTheme=setTheme; WC.guessPreset=guessPreset;
})();
