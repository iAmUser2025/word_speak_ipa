/* 单词卡 · 交互 (wc-interact)
   长按放大 / 选中文本高光(selfloat) / 卡片点击 / 全局关闭。拆分自原 cards.js。 */
(function(){
  "use strict";
  var WC=window.WC, S=WC.s, D=WC.dom, ST=WC.storage, K=WC.K;
  var esc=WC.esc, tipText=WC.tipText;
  var saveJSON=ST.saveJSON, isMarked=ST.isMarked;

  // ---------- 长按放大（仅例句里的单词） ----------
  var magHideT=null;
  var holdT=null, holdEl=null;

  function openMagnify(word, rect){
    if(!word) return;
    var v=S.VOCMAP[word.toLowerCase()];
    var html='<div class="mw">'+esc(word)+'</div>';
    if(v){
      if(v.ipa) html+='<div class="mi">['+esc(v.ipa)+']</div>';
      if(v.def) html+='<div class="md">'+esc(v.def)+'</div>';
    } else {
      html+='<div class="mtip">（词表外·仅放大）</div>';
    }
    D.magnify.innerHTML=html;
    D.magnify.classList.add('show');
    var mw=D.magnify.offsetWidth, mh=D.magnify.offsetHeight;
    var lx=rect.right+6, ty=rect.bottom+6;
    if(lx+mw>window.innerWidth-8) lx=window.innerWidth-mw-8;
    if(lx<8) lx=8;
    if(ty+mh>window.innerHeight-8) ty=rect.top-mh-6;
    if(ty<8) ty=8;
    D.magnify.style.left=lx+'px'; D.magnify.style.top=ty+'px';
    clearTimeout(magHideT);
    magHideT=setTimeout(hideMagnify, 6000);
  }
  function hideMagnify(){ clearTimeout(magHideT); D.magnify.classList.remove('show'); }

  var holdOpened=false;
  function cancelHold(){
    if(holdT){ clearTimeout(holdT); holdT=null; }
    if(holdOpened){ S.suppressClickUntil=Date.now()+700; holdOpened=false; }
    holdEl=null;
  }
  D.grid.addEventListener('pointerdown', function(e){
    if(e.button!==0) return;
    var t=e.target.closest('.wd'); if(!t) return;
    holdEl=t; holdOpened=false;
    holdT=setTimeout(function(){
      holdT=null; holdOpened=true;
      openMagnify(t.dataset.w, t.getBoundingClientRect());
      S.suppressClickUntil=Date.now()+700;
    }, 600);
  });
  document.addEventListener('pointerup', cancelHold);
  document.addEventListener('pointercancel', cancelHold);
  D.grid.addEventListener('pointermove', function(e){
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
      D.grid.querySelectorAll('.ex').forEach(function(ex){
        var arr=S.HL[ex.dataset.id]; if(!arr||!arr.length) return;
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
    var arr=S.HL[id]||[];
    var inter=arr.filter(function(r){ return r.f===pendingSel.f && !(r.e<=pendingSel.s || r.s>=pendingSel.e); });
    pendingMode = inter.length ? 'remove' : 'add';
    D.selfloatBtn.textContent = (pendingMode==='remove') ? '取消高光' : '画高光';
    D.selfloat.classList.add('show');
    var w=D.selfloat.offsetWidth||90, h=D.selfloat.offsetHeight||30;
    var lx=rect.left+rect.width/2 - w/2, ty=rect.bottom+6;
    if(lx<8) lx=8;
    if(lx+w>window.innerWidth-8) lx=window.innerWidth-w-8;
    if(ty+h>window.innerHeight-8) ty=rect.top-h-6;
    D.selfloat.style.left=lx+'px'; D.selfloat.style.top=ty+'px';
  }
  function hideSelfloat(){ D.selfloat.classList.remove('show'); }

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
      S.suppressClickUntil=Date.now()+600;
    }, 0);
  });

  D.selfloatBtn.addEventListener('mousedown', function(e){ e.preventDefault(); e.stopPropagation(); });
  D.selfloatBtn.addEventListener('click', function(e){
    e.preventDefault(); e.stopPropagation();
    if(!pendingSel) return;
    var id=pendingSel.ex.dataset.id, f=pendingSel.f, s=pendingSel.s, en=pendingSel.e;
    if(pendingMode==='add'){
      S.HL[id]=S.HL[id]||[];
      S.HL[id].push({f:f,s:s,e:en});
    } else {
      if(S.HL[id]) S.HL[id]=S.HL[id].filter(function(r){ return !(r.f===f && !(r.e<=s || r.s>=en)); });
      if(S.HL[id] && !S.HL[id].length) delete S.HL[id];
    }
    saveJSON(K.HL,S.HL);
    rebuildHighlights();
    hideSelfloat();
    try{ window.getSelection().removeAllRanges(); }catch(e2){}
    pendingSel=null;
    tipText(pendingMode==='add'?'已画高光':'已取消高光');
  });

  // ---------- 卡片点击 & 全局关闭 ----------
  D.grid.addEventListener('click', function(e){
    if(Date.now()<S.suppressClickUntil) return;
    var card=e.target.closest('.card'); if(!card) return;
    if(e.target.closest('.pass')){ if(WC.toggleKnown) WC.toggleKnown(card.dataset.w); return; }
    var exEl=e.target.closest('.ex');
    if(exEl){ if(WC.readExample) WC.readExample(exEl); return; }
    if(WC.readWord) WC.readWord(card.dataset.w, card);
    if(WC.toggleVisited) WC.toggleVisited(card.dataset.w, card);
  });

  document.addEventListener('mousedown', function(e){
    if(!e.target.closest('#selfloat')) hideSelfloat();
    if(!e.target.closest('#magnify')) hideMagnify();
  });
  document.addEventListener('keydown', function(e){
    if(e.key==='Escape'){ hideMagnify(); hideSelfloat(); }
  });

  // 暴露
  WC.openMagnify=openMagnify; WC.hideMagnify=hideMagnify; WC.rebuildHighlights=rebuildHighlights;
})();
