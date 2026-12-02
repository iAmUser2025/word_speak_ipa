/* 单词卡 · 语音 (wc-voice)
   系统语音 + 原生桥 + 诊断 + 连读 + 点词/点例句朗读。拆分自原 cards.js。 */
(function(){
  "use strict";
  var WC=window.WC, S=WC.s, D=WC.dom;
  var esc=WC.esc, tipText=WC.tipText;

  // ---------- 语速 ----------
  function enRate(){ var v=parseFloat(D.rate.value); return (v>=0.5&&v<=2)?v:1; }
  function zhRate(){ var v=parseFloat(D.zhrate.value); return (v>=0.5&&v<=3)?v:1.4; }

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
    S.lastCancelAt=Date.now();
  }

  // 系统语音：lang = 'en' | 'zh'
  // iOS 坑：①getVoices() 首次为空（异步加载）②首次 speak 必须在用户手势里解锁
  //         ③加到主屏的独立 PWA 里音频会话默认没激活 → 首次点按时要同步唤醒（WebAudio + audio 元素）
  function refreshVoices(){
    try{ S.SYS_VOICES=(window.speechSynthesis && speechSynthesis.getVoices())||[]; }catch(e){ S.SYS_VOICES=[]; }
    try{ fillVoiceSelects(); }catch(e){}
  }
  // 把可用语音填进设置里的下拉（英文/中文各一组），供用户自选
  function fillVoiceSelects(){
    if(nativePlugin()) return;   // 原生语音模式：由 loadNativeVoices 填充
    function fill(sel, prefix, cur){
      if(!sel) return;
      var seen={}, html='<option value="">自动（推荐）</option>';
      for(var i=0;i<S.SYS_VOICES.length;i++){
        var v=S.SYS_VOICES[i]; var lang=(v.lang||'').toLowerCase();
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
    fill(D.voiceEnSel,'en',S.voiceEnURI);
    fill(D.voiceZhSel,'zh',S.voiceZhURI);
  }
  if(window.speechSynthesis){
    refreshVoices();
    try{ speechSynthesis.onvoiceschanged=refreshVoices; }catch(e){}
  }
  // 原生语音模式：从原生桥取全量系统语音，填充下拉（含 enhanced/premium）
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
      var vs=(res&&res.voices)||[]; S.NATIVE_VOICES=vs;
      fillSelectsFromList(vs,'en',D.voiceEnSel,S.voiceEnURI);
      fillSelectsFromList(vs,'zh',D.voiceZhSel,S.voiceZhURI);
    }).catch(function(){}); }catch(e){}
  }
  // 同步唤醒音频会话（必须在用户手势里、同步执行；standalone PWA 尤其需要）
  function unlockAudioSession(){
    if(S.audioUnlocked) return;
    try{ if(navigator.audioSession) navigator.audioSession.type='playback'; }catch(e){}
    try{
      var AC=window.AudioContext||window.webkitAudioContext;
      if(AC && !S.AUDIO_CTX){ S.AUDIO_CTX=new AC(); }
      if(S.AUDIO_CTX && S.AUDIO_CTX.state==='suspended'){ S.AUDIO_CTX.resume(); }
      if(S.AUDIO_CTX){
        var buf=S.AUDIO_CTX.createBuffer(1,1,22050);
        var src=S.AUDIO_CTX.createBufferSource(); src.buffer=buf;
        src.connect(S.AUDIO_CTX.destination); src.start(0);
      }
    }catch(e){}
    try{
      if(!S.AUDIO_EL){
        S.AUDIO_EL=document.createElement('audio');
        S.AUDIO_EL.setAttribute('playsinline','');
        S.AUDIO_EL.setAttribute('webkit-playsinline','');
        S.AUDIO_EL.preload='auto';
        S.AUDIO_EL.src='silent.wav';
      }
      S.AUDIO_EL.muted=false; S.AUDIO_EL.volume=0.01;
      var p=S.AUDIO_EL.play(); if(p&&p.catch) p.catch(function(){});
    }catch(e){}
    S.audioUnlocked=true;
  }
  function unlockSpeech(){
    unlockAudioSession();
    if(S.sysUnlocked || !window.speechSynthesis) return;
    try{
      var u=new SpeechSynthesisUtterance(' ');
      u.volume=0;
      speechSynthesis.speak(u);
      S.sysUnlocked=true;
    }catch(e){}
  }

  function speakSys(text, onEnd, lang){
    var NP=nativePlugin();
    if(NP){
      var wrate=(lang==='zh')? zhRate() : enRate();
      var vid=(lang==='zh')? S.voiceZhURI : S.voiceEnURI;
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
    if(!S.SYS_VOICES.length) refreshVoices();
    var doSpeak=function(){
      var u=new SpeechSynthesisUtterance(text);
      var pre=(lang==='zh')?'zh':'en';
      var cand=S.SYS_VOICES.filter(function(v){ return (v.lang||'').toLowerCase().indexOf(pre)===0; });
      var want=(lang==='zh')?S.voiceZhURI:S.voiceEnURI;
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
      u.onend=function(){ S.CUR_UTTER=null; if(ended) return; ended=true; onEnd&&onEnd(); };
      u.onerror=function(){ S.CUR_UTTER=null; if(ended) return; ended=true; onEnd&&onEnd(); };
      S.CUR_UTTER=u;                                   // 保持引用，防 iOS 提前回收
      try{ speechSynthesis.speak(u); }catch(e){ S.CUR_UTTER=null; if(!ended){ ended=true; onEnd&&onEnd(); } }
      try{ if(speechSynthesis.paused) speechSynthesis.resume(); }catch(e){}
    };
    // iOS：cancel 后立刻 speak 会被吞，最近 120ms 内 cancel 过就稍等再播
    var wait=120-(Date.now()-S.lastCancelAt);
    if(wait>0){ setTimeout(doSpeak, wait); } else { doSpeak(); }
  }

  function speakEn(text, onEnd){ speakSys(text, onEnd, 'en'); }
  function speakZh(text, onEnd){ speakSys(text, onEnd, 'zh'); }

  // ---------- 语音诊断（排障用） ----------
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
    if(token!==S.chainToken) return;
    if(i>=steps.length){ done&&done(); return; }
    var s=steps[i];
    var next=function(){ playSeq(steps, i+1, token, done); };
    var speak=function(){
      if(token!==S.chainToken) return;
      if(s.lang==='zh') speakZh(s.text, next); else speakEn(s.text, next);
    };
    if(s.delay>0){ S.chainTimer=setTimeout(speak, s.delay); }
    else speak();
  }

  function stopChain(){
    S.chainToken++;
    if(S.chainTimer){ clearTimeout(S.chainTimer); S.chainTimer=null; }
    if(S.chainEl){ S.chainEl.classList.remove('speaking'); S.chainEl=null; }
    S.exReadingEl=null;
    speechCancel();
  }

  // 连读：循环播 steps
  function startChain(steps, el){
    stopChain();
    var token=S.chainToken;
    S.chainEl=el;
    if(el) el.classList.add('speaking');
    (function loop(){
      if(token!==S.chainToken) return;
      playSeq(steps,0,token,function(){
        if(token!==S.chainToken) return;
        S.chainTimer=setTimeout(loop,500);
      });
    })();
  }

  function flashEl(el){
    if(!el) return;
    el.classList.add('speaking');
    var dur = el.classList.contains('ex') ? Math.max(1400,(el.dataset.en||'').length*80)
                                          : Math.max(900, S.enRep*520+S.zhRep*700);
    clearTimeout(el._ft);
    el._ft=setTimeout(function(){ if(el!==S.chainEl) el.classList.remove('speaking'); }, dur);
  }

  // 例句：英文 → （可调停顿）→ 中文
  function exampleSteps(exEl){
    var en=exEl.dataset.en||'';
    var zhEl=exEl.querySelector('.zh');
    var zh=zhEl?zhEl.textContent:'';
    var steps=[];
    if(en) steps.push({text:en,lang:'en'});
    if(zh && S.ZH_SPEAK) steps.push({text:zh,lang:'zh',delay:S.gapMs});
    return steps;
  }

  function readExample(exEl){
    var steps=exampleSteps(exEl);
    if(!steps.length) return;
    if(S.chainOn){
      var same=(S.chainEl===exEl);
      if(same){ stopChain(); return; }
      startChain(steps, exEl); tipText('连读中：'+steps[0].text);
    } else {
      var now=Date.now();
      // 同一例句还在读、且距开始不到冷静期 → 「我已在读」，不打断，接着读
      if(S.exReadingEl===exEl && (now-S.exReadStartAt)<S.exRetapMs){
        flashEl(exEl);
        tipText('正在朗读…（再点会重读，需间隔 '+(S.exRetapMs/1000)+' 秒）');
        return;
      }
      flashEl(exEl);
      stopChain();
      var token=++S.chainToken;
      S.exReadingEl=exEl; S.exReadStartAt=now;
      playSeq(steps,0,token,function(){ if(S.exReadingEl===exEl && token===S.chainToken) S.exReadingEl=null; });
    }
  }

  // 点单词：英文读 enRep 遍（间隔 320ms）→ 中文释义读 zhRep 遍
  function readWord(w,card){
    if(!w) return;
    var zh='';
    var defEl=card?card.querySelector('.def'):null;
    if(defEl) zh=cleanDef(defEl.textContent);
    var steps=[], i;
    for(i=0;i<S.enRep;i++) steps.push({text:w,lang:'en',delay:i===0?0:320});
    if(zh && S.ZH_SPEAK) for(i=0;i<S.zhRep;i++) steps.push({text:zh,lang:'zh',delay:i===0?S.gapMs:320});
    if(S.chainOn){
      if(S.chainEl===card){ stopChain(); return; }
      startChain(steps, card);
      tipText('连读中：'+w);
    } else {
      flashEl(card);
      stopChain();
      var token=++S.chainToken;
      playSeq(steps,0,token,null);
    }
  }

  // 暴露
  WC.enRate=enRate; WC.zhRate=zhRate; WC.cleanDef=cleanDef;
  WC.refreshVoices=refreshVoices; WC.fillVoiceSelects=fillVoiceSelects; WC.loadNativeVoices=loadNativeVoices;
  WC.unlockSpeech=unlockSpeech; WC.unlockAudioSession=unlockAudioSession;
  WC.speakEn=speakEn; WC.speakZh=speakZh; WC.speakSys=speakSys;
  WC.runVoiceDiag=runVoiceDiag; WC.stopChain=stopChain; WC.startChain=startChain;
  WC.flashEl=flashEl; WC.readWord=readWord; WC.readExample=readExample;
})();
