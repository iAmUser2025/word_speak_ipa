/* 单词卡 · 渲染 (wc-render)
   卡片 / 瀑布流布局 / 筛选 / 翻页 / 标记切换 / 窗口与滚动事件。拆分自原 cards.js。 */
(function(){
  "use strict";
  var WC=window.WC, S=WC.s, D=WC.dom, ST=WC.storage, K=WC.K;
  var esc=WC.esc, debounce=WC.debounce;
  var saveJSON=ST.saveJSON, isMarked=ST.isMarked, knownCount=ST.knownCount, markVal=ST.markVal;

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
    c.className='card'+(isMarked(S.known,it.w)?' known':'')+(isMarked(S.visited,it.w)?' visited':'');
    c.dataset.w=it.w;
    var html='<button class="pass" title="标记已熟悉 / 再点取消">过</button>'
      +'<div class="w">'+esc(it.w)+'</div>'
      +'<div class="ipa">'+(it.ipa?'['+esc(it.ipa)+']':'')+'</div>'
      +'<div class="def">'+esc(it.def)+'</div>';
    var ex=S.EX[it.w]||S.EX[it.w.toLowerCase()];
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
    var q=D.search.value.trim().toLowerCase();
    var list=S.ALL;
    if(q) list=list.filter(function(x){ return x.w.toLowerCase().indexOf(q)>=0 || x.def.toLowerCase().indexOf(q)>=0; });
    return list;
  }
  function visibleCount(){
    var list=filtered();
    if(!S.hideKnown) return list.length;
    return list.filter(function(x){ return !isMarked(S.known,x.w); }).length;
  }

  // 竖向瀑布流
  function layoutCards(cards, emptyMsg){
    D.grid.replaceChildren();
    if(WC.hideMagnify) WC.hideMagnify();
    if(!cards.length){
      var e=document.createElement('div');
      e.style.cssText='flex:1 1 100%;text-align:center;color:var(--muted);font-size:14px;padding:40px 0;';
      e.textContent=emptyMsg||'没有匹配的单词';
      D.grid.appendChild(e);
      if(WC.rebuildHighlights) WC.rebuildHighlights();
      return;
    }
    var cs=getComputedStyle(D.grid);
    var padX=(parseFloat(cs.paddingLeft)||0)+(parseFloat(cs.paddingRight)||0);
    var gap=14, minW=206;
    var inner=Math.max(minW, D.grid.clientWidth-padX);
    var n=Math.max(1, Math.floor((inner+gap)/(minW+gap)));
    var cols=[], hs=[];
    for(var i=0;i<n;i++){ var c=document.createElement('div'); c.className='mcol'; D.grid.appendChild(c); cols.push(c); hs.push(0); }
    cards.forEach(function(it){
      var mi=0;
      for(var j=1;j<n;j++){ if(hs[j]<hs[mi]) mi=j; }
      cols[mi].appendChild(cardEl(it));
      hs[mi]=cols[mi].offsetHeight;
    });
    if(WC.rebuildHighlights) WC.rebuildHighlights();
  }

  function render(keepScroll){
    if(WC.stopChain) WC.stopChain();
    S.size=+D.pageSizeSel.value;
    var list=filtered();
    var totalPages=Math.max(1, Math.ceil(list.length/S.size));
    if(S.page>totalPages) S.page=totalPages;
    if(S.page<1) S.page=1;
    var start=(S.page-1)*S.size;
    var slice=list.slice(start,start+S.size);
    var vis=slice;
    if(S.hideKnown) vis=slice.filter(function(x){ return !isMarked(S.known,x.w); });
    var emptyMsg = list.length ? '本页的单词都已标「过」并隐藏' : '';
    layoutCards(vis, emptyMsg);
    D.pageInfo.textContent=S.page+' / '+totalPages;
    D.statsEl.textContent='已过 '+knownCount()+' · 共 '+S.ALL.length+' · 当前 '+visibleCount();
    if(!keepScroll) D.grid.scrollTop=0;
    if(WC.saveUI) WC.saveUI();
  }

  function toggleKnown(w){
    var willKnown = !isMarked(S.known,w);
    S.known[w] = markVal(willKnown);
    saveJSON(K.KNOWN,S.known);
    if(S.hideKnown){
      // 隐藏模式下不整页重排：只把这一张淡出移除（避免 scrollTop 清零跳顶）
      var all=D.grid.querySelectorAll('.card');
      for(var j=0;j<all.length;j++){
        if(all[j].dataset.w!==w) continue;
        (function(el){
          el.style.transition='opacity .18s, transform .18s';
          el.style.opacity='0'; el.style.transform='scale(.96)';
          setTimeout(function(){ if(el&&el.parentNode) el.parentNode.removeChild(el); },180);
        })(all[j]);
      }
      D.statsEl.textContent='已过 '+knownCount()+' · 共 '+S.ALL.length+' · 当前 '+visibleCount();
      return;
    }
    var cards=D.grid.querySelectorAll('.card');
    for(var i=0;i<cards.length;i++){
      if(cards[i].dataset.w===w){ cards[i].classList.toggle('known', isMarked(S.known,w)); }
    }
    D.statsEl.textContent='已过 '+knownCount()+' · 共 '+S.ALL.length+' · 当前 '+visibleCount();
  }

  function toggleVisited(w, card){
    S.visited[w] = markVal(!isMarked(S.visited,w));
    saveJSON(K.VISITED,S.visited);
    if(card) card.classList.toggle('visited', isMarked(S.visited,w));
  }

  // 窗口 / 滚动
  var rzT;
  window.addEventListener('resize', function(){ clearTimeout(rzT); rzT=setTimeout(function(){ var s=D.grid.scrollTop; render(); D.grid.scrollTop=s; }, 180); });
  D.grid.addEventListener('scroll', debounce(function(){ if(WC.hideMagnify) WC.hideMagnify(); }, 160));
  window.addEventListener('scroll', function(){ if(WC.hideMagnify) WC.hideMagnify(); }, true);

  // 暴露
  WC.enHTML=enHTML; WC.cardEl=cardEl; WC.filtered=filtered; WC.visibleCount=visibleCount;
  WC.layoutCards=layoutCards; WC.render=render; WC.toggleKnown=toggleKnown; WC.toggleVisited=toggleVisited;
})();
