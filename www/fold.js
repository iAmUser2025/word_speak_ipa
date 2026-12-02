/* fold.js — 顶栏「折纸消失」动画
 * 把 #topbar + #toolbar 当成一整张连续的纸，先手绘高仿快照到 canvas，再像折纸一样自下往上折掉；
 * 折完保留最后一帧（含折出来的角）淡出，同时让下方单词平滑上移。
 * 用法：window.FoldBars.setConfig({foldMs,slideMs,folds}); FoldBars.collapse(); FoldBars.expand();
 */
(function(){
"use strict";

var cfg={ foldMs:560, slideMs:460, folds:3 };
var animating=false;

/* 当前运行尺寸 */
var W=0,H=0,dpr=1,f=300,cx=0,cy=0;
var paperColors={ back:'#e8dcc0', outline:'#7c9184' };

/* 离屏：tex=纸张纹理(高仿快照)  sheet=tex+已折白盖 */
var tex=document.createElement('canvas'), texCtx=tex.getContext('2d');
var sheet=document.createElement('canvas'), sheetCtx=sheet.getContext('2d');

/* 覆盖层：折纸动画直接画在这上面（fixed，避免被顶栏容器裁切） */
var over=document.createElement('canvas');
over.style.cssText='position:fixed;left:0;top:0;display:none;pointer-events:none;z-index:70;';
var overCtx=over.getContext('2d');
document.addEventListener('DOMContentLoaded',function(){ if(!over.parentNode) document.body.appendChild(over); });
if(document.body) document.body.appendChild(over);

var platePolys=[];

/* ================= 基础工具 ================= */
function P(x,y,u,v){ return {x:x,y:y,u:u,v:v}; }
function rand(a,b){ return a+Math.random()*(b-a); }
function lerpVert(a,b,t){ return P(a.x+(b.x-a.x)*t, a.y+(b.y-a.y)*t, a.u+(b.u-a.u)*t, a.v+(b.v-a.v)*t); }
function bbox(poly){
  var x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  poly.forEach(function(p){ if(p.x<x0)x0=p.x; if(p.y<y0)y0=p.y; if(p.x>x1)x1=p.x; if(p.y>y1)y1=p.y; });
  return {x0:x0,y0:y0,x1:x1,y1:y1,w:x1-x0,h:y1-y0};
}
function initialPaper(){ return [ P(0,0,0,0), P(W,0,1,0), P(W,H,1,1), P(0,H,0,1) ]; }
function clipPoly(poly,sfn){
  var out=[], EPS=1e-7;
  for(var i=0;i<poly.length;i++){
    var A=poly[i], B=poly[(i+1)%poly.length];
    var fa=sfn(A), fb=sfn(B);
    if(fa>=-EPS) out.push(A);
    if((fa>EPS&&fb<-EPS)||(fa<-EPS&&fb>EPS)) out.push(lerpVert(A,B, fa/(fa-fb)));
  }
  return out;
}
function polyArea(poly){
  var a=0;
  for(var i=0;i<poly.length;i++){ var A=poly[i],B=poly[(i+1)%poly.length]; a+=A.x*B.y-B.x*A.y; }
  return Math.abs(a)/2;
}
function creaseSegment(poly,sfn){
  var pts=[];
  for(var i=0;i<poly.length;i++){
    var A=poly[i], B=poly[(i+1)%poly.length], fa=sfn(A), fb=sfn(B);
    if((fa>1e-7&&fb<-1e-7)||(fa<-1e-7&&fb>1e-7)) pts.push(lerpVert(A,B, fa/(fa-fb)));
  }
  return pts;
}
function bottomEdge(poly){
  var best=null;
  for(var i=0;i<poly.length;i++){
    var A=poly[i],B=poly[(i+1)%poly.length], ay=(A.y+B.y)/2;
    if(!best||ay>best.ay) best={A:A,B:B,ay:ay};
  }
  return best;
}
function minY(poly){ var m=Infinity; for(var i=0;i<poly.length;i++){ if(poly[i].y<m) m=poly[i].y; } return m; }

/* 折痕选择：折1 过左下角折下方大块；折2 在折1折痕线上右半取点折大块；折3+ 小楔形交叉折 */
function chooseFold(poly, posFrac, foldIndex, prevLine, prevX){
  var total=polyArea(poly);
  var bi=foldIndex||0;
  var sgn=(bi%2===0)? 1 : -1;
  var baseAng=rand(20,50)*Math.PI/180;   // 角度固定随机 20~50°，不再自定义

  if(bi===0){
    var corner={x:0.5,y:H,u:0,v:1};
    var ang0=rand(7,11)*Math.PI/180;
    var tanv0=Math.tan(ang0);
    var dx0=1, dy0=-tanv0, dl0=Math.hypot(dx0,dy0), ux0=dx0/dl0, uy0=dy0/dl0;
    var nx0=-uy0, ny0=ux0; if(ny0>0){ nx0=-nx0; ny0=-ny0; }
    var sfn0=function(p){ return (p.x-corner.x)*nx0+(p.y-corner.y)*ny0; };
    var keep0=clipPoly(poly,sfn0), flap0=clipPoly(poly,function(p){ return -sfn0(p); });
    var seg0=creaseSegment(poly,sfn0);
    if(keep0.length>=3&&flap0.length>=3&&seg0.length>=2){
      if(seg0[0].x>seg0[1].x){ var t0=seg0[0]; seg0[0]=seg0[1]; seg0[1]=t0; }
      return { keep:keep0, flap:flap0, line:seg0, slopeSign:1, pivot:corner, big:true };
    }
  }

  if(bi===1 && prevLine && prevLine.length>=2){
    var A=prevLine[0], B=prevLine[1];
    var xmn=Math.min(A.x,B.x), xmx=Math.max(A.x,B.x);
    var m1=(xmx-xmn)*0.05+1;
    var lo1=Math.max(W*0.5, xmn)+m1, hi1=xmx-m1;
    if(hi1>lo1){
      var x2=rand(lo1,hi1);
      var tt=(Math.abs(B.x-A.x)<1e-6)?0.5:(x2-A.x)/(B.x-A.x);
      tt=Math.max(0,Math.min(1,tt));
      var pivot2=lerpVert(A,B,tt);
      var tanv2=Math.tan(baseAng)*rand(0.94,1.10);
      var dx2=1, dy2=+tanv2, dl2=Math.hypot(dx2,dy2), ux2=dx2/dl2, uy2=dy2/dl2;
      var nx2=-uy2, ny2=ux2; if(ny2>0){ nx2=-nx2; ny2=-ny2; }
      var sfn2b=function(p){ return (p.x-pivot2.x)*nx2+(p.y-pivot2.y)*ny2; };
      var keep2=clipPoly(poly,sfn2b), flap2=clipPoly(poly,function(p){ return -sfn2b(p); });
      var seg2=creaseSegment(poly,sfn2b);
      if(keep2.length>=3&&flap2.length>=3&&seg2.length>=2){
        var fa2=polyArea(flap2);
        if(fa2>=total*0.15){
          if(seg2[0].x>seg2[1].x){ var t2b=seg2[0]; seg2[0]=seg2[1]; seg2[1]=t2b; }
          return { keep:keep2, flap:flap2, line:seg2, slopeSign:-1, pivot:pivot2, big:true };
        }
      }
    }
  }

  for(var attempt=0;attempt<40;attempt++){
    var pivot;
    if(prevLine && prevLine.length>=2){
      var Ax=prevLine[0].x, Ay=prevLine[0].y, Bx=prevLine[1].x, By=prevLine[1].y;
      var xmin=Math.min(Ax,Bx), xmax=Math.max(Ax,Bx);
      var span=xmax-xmin;
      var margin=span*0.06+1;
      var dirRight=(bi%2===1);
      var lo,hi;
      if(dirRight){ lo=Math.max(xmin, (prevX==null?xmin:prevX)+margin); hi=xmax-margin; }
      else        { lo=xmin+margin; hi=Math.min(xmax, (prevX==null?xmax:prevX)-margin); }
      if(lo>=hi){ if(dirRight){ lo=Math.max(xmin, prevX==null?xmin:prevX); hi=xmax; } else { lo=xmin; hi=Math.min(xmax, prevX==null?xmax:prevX); } }
      if(lo>=hi){ lo=xmin; hi=xmax; }
      var tx=rand(lo,hi);
      var t=(Math.abs(Bx-Ax)<1e-6)? 0.5 : (tx-Ax)/(Bx-Ax);
      t=Math.max(0,Math.min(1,t));
      pivot=lerpVert(prevLine[0],prevLine[1],t);
    } else {
      var be=bottomEdge(poly);
      var tp0=(posFrac==null)? rand(0.30,0.70) : posFrac;
      pivot={ x:be.A.x+(be.B.x-be.A.x)*tp0, y:be.A.y+(be.B.y-be.A.y)*tp0, u:0, v:0 };
    }
    var tanv=Math.tan(baseAng)*rand(0.94,1.10);
    var dx=1, dy=sgn*(-tanv);
    var dl=Math.hypot(dx,dy)||1, ux=dx/dl, uy=dy/dl;
    var nx=-uy, ny=ux; if(ny>0){ nx=-nx; ny=-ny; }
    var sfn=function(p){ return (p.x-pivot.x)*nx+(p.y-pivot.y)*ny; };
    var h1=clipPoly(poly,sfn), h2=clipPoly(poly,function(p){ return -sfn(p); });
    if(h1.length<3||h2.length<3) continue;
    var a1=polyArea(h1), a2=polyArea(h2);
    var keep, flap, fa;
    if(a1<=a2){ flap=h1; keep=h2; fa=a1; } else { flap=h2; keep=h1; fa=a2; }
    if(fa<total*0.04||fa>total*0.55) continue;
    var seg=creaseSegment(poly,sfn);
    if(seg.length>=2){
      if(seg[0].x>seg[1].x){ var t2=seg[0]; seg[0]=seg[1]; seg[1]=t2; }
      return { keep:keep, flap:flap, line:seg, slopeSign:sgn, pivot:pivot };
    }
  }
  var be2=bottomEdge(poly), bx=bbox(poly);
  var yy=(be2.A.y+be2.B.y)/2;
  var sfn3=function(p){ return -(p.y-yy); };
  return { keep:clipPoly(poly,sfn3), flap:clipPoly(poly,function(p){return -sfn3(p);}),
           line:[P(bx.x0,yy,0,0),P(bx.x1,yy,1,0)], slopeSign:sgn,
           pivot:{x:(bx.x0+bx.x1)/2,y:yy,u:0,v:0} };
}

function foldPoint(x,y,line,theta){
  var ax=line[0].x, ay=line[0].y;
  var ux=line[1].x-ax, uy=line[1].y-ay;
  var ul=Math.sqrt(ux*ux+uy*uy)||1; ux/=ul; uy/=ul;
  var rx=x-ax, ry=y-ay;
  var par=rx*ux+ry*uy;
  var px=par*ux, py=par*uy;
  var perpx=rx-px, perpy=ry-py;
  var cz=ux*perpy-uy*perpx;
  var ct=Math.cos(theta), st=Math.sin(theta);
  return { x:ax+px+perpx*ct, y:ay+py+perpy*ct, z:cz*st };
}
function project(pt){
  var zmax=f*0.72;
  var z=pt.z; if(z>zmax) z=zmax; else if(z<-zmax) z=-zmax;
  var s=f/(f-z);
  return { px:cx+(pt.x-cx)*s, py:cy+(pt.y-cy)*s };
}

function drawTri(ctx,tx,a,b,c,shade){
  var uw=tx.width, vh=tx.height;
  var u0=a.u*uw, w0=a.v*vh, u1=b.u*uw, w1=b.v*vh, u2=c.u*uw, w2=c.v*vh;
  var det=u0*(w1-w2)-w0*(u1-u2)+(u1*w2-w1*u2);
  if(Math.abs(det)<1e-6) return;
  function solve(v0,v1,v2){
    var A=(v0*(w1-w2)-w0*(v1-v2)+(v1*w2-w1*v2))/det;
    var B=(u0*(v1-v2)-v0*(u1-u2)+(u1*v2-v1*u2))/det;
    var C=(u0*(w1*v2-v1*w2)-w0*(u1*v2-v1*u2)+v0*(u1*w2-w1*u2))/det;
    return [A,B,C];
  }
  var X=solve(a.px,b.px,c.px), Y=solve(a.py,b.py,c.py);
  ctx.save();
  ctx.beginPath(); ctx.moveTo(a.px,a.py); ctx.lineTo(b.px,b.py); ctx.lineTo(c.px,c.py); ctx.closePath();
  ctx.clip();
  ctx.transform(X[0],Y[0],X[1],Y[1],X[2],Y[2]);
  ctx.drawImage(tx,0,0);
  ctx.restore();
  if(shade>0){
    ctx.save();
    ctx.beginPath(); ctx.moveTo(a.px,a.py); ctx.lineTo(b.px,b.py); ctx.lineTo(c.px,c.py); ctx.closePath();
    ctx.fillStyle='rgba(0,0,0,'+shade+')'; ctx.fill();
    ctx.restore();
  }
}
function fillTri(ctx,a,b,c,color){
  ctx.beginPath(); ctx.moveTo(a.px,a.py); ctx.lineTo(b.px,b.py); ctx.lineTo(c.px,c.py); ctx.closePath();
  ctx.fillStyle=color; ctx.fill();
}
function parseColor(c){
  if(!c) return [200,200,200];
  c=String(c).trim();
  if(c.charAt(0)==='#'){
    var h=c.slice(1);
    if(h.length===3) h=h[0]+h[0]+h[1]+h[1]+h[2]+h[2];
    var n=parseInt(h,16); if(isNaN(n)) return [200,200,200];
    return [(n>>16)&255,(n>>8)&255,n&255];
  }
  var m=c.match(/rgba?\(([^)]+)\)/);
  if(m){ var p=m[1].split(',').map(function(x){return parseFloat(x);}); return [p[0]||0,p[1]||0,p[2]||0]; }
  return [200,200,200];
}
function shadeHex(hex,amt){
  var a=parseColor(hex);
  function fn(v){ v=Math.round(v+255*amt); return Math.max(0,Math.min(255,v)); }
  return 'rgb('+fn(a[0])+','+fn(a[1])+','+fn(a[2])+')';
}
function mixHex(a,b,t){
  var A=parseColor(a),B=parseColor(b); function m(i){ return Math.round(A[i]+(B[i]-A[i])*t); }
  return 'rgb('+m(0)+','+m(1)+','+m(2)+')';
}

function mirrorAcross(p,line){
  var ax=line[0].x,ay=line[0].y,bx=line[1].x,by=line[1].y;
  var dx=bx-ax,dy=by-ay,L2=dx*dx+dy*dy||1;
  var t=((p.x-ax)*dx+(p.y-ay)*dy)/L2;
  var fx=ax+t*dx, fy=ay+t*dy;
  return {x:2*fx-p.x, y:2*fy-p.y};
}
function rebuildSheet(){
  if(!sheet.width) return;
  sheetCtx.setTransform(1,0,0,1,0,0);
  sheetCtx.clearRect(0,0,sheet.width,sheet.height);
  sheetCtx.drawImage(tex,0,0);
  if(!platePolys.length) return;
  var k=sheet.width/W;
  sheetCtx.save(); sheetCtx.beginPath();
  platePolys.forEach(function(poly){
    if(poly.length<3) return;
    sheetCtx.moveTo(poly[0].x*k, poly[0].y*k);
    for(var i=1;i<poly.length;i++) sheetCtx.lineTo(poly[i].x*k, poly[i].y*k);
    sheetCtx.closePath();
  });
  sheetCtx.fillStyle=shadeHex(paperColors.back,-0.03);
  sheetCtx.fill('nonzero');
  sheetCtx.restore();
}
function addFoldPlate(fd){
  platePolys.push(fd.flap.map(function(p){ return mirrorAcross(p,fd.line); }));
  rebuildSheet();
}
function vert2d(p){ return {px:p.x,py:p.y,u:p.u,v:p.v}; }
function drawKeep(ctx,poly,strokeA){
  if(!poly||poly.length<3) return;
  var v0=vert2d(poly[0]);
  for(var i=1;i<poly.length-1;i++){ drawTri(ctx,sheet,v0,vert2d(poly[i]),vert2d(poly[i+1]),0); }
  ctx.save();
  ctx.beginPath(); ctx.moveTo(poly[0].x,poly[0].y);
  for(var j=1;j<poly.length;j++) ctx.lineTo(poly[j].x,poly[j].y);
  ctx.closePath();
  ctx.strokeStyle=paperColors.outline; ctx.lineWidth=1; ctx.lineJoin='round';
  ctx.globalAlpha=(strokeA==null?0.85:strokeA); ctx.stroke();
  ctx.restore();
}
function drawFlap(ctx,flap,line,theta,strokeA){
  if(!flap||flap.length<3) return;
  var front = theta < Math.PI/2;
  var vv=flap.map(function(p){ var p3=foldPoint(p.x,p.y,line,theta), pr=project(p3); return {px:pr.px,py:pr.py,u:p.u,v:p.v}; });
  var frontShade=0.004+0.22*(theta/(Math.PI/2));
  var backBase=shadeHex(paperColors.back,-0.03);
  var v0=vv[0];
  for(var i=1;i<vv.length-1;i++){
    if(front) drawTri(ctx,sheet,v0,vv[i],vv[i+1],frontShade);
    else fillTri(ctx,v0,vv[i],vv[i+1],backBase);
  }
  ctx.save();
  ctx.beginPath(); ctx.moveTo(vv[0].px,vv[0].py);
  for(var j=1;j<vv.length;j++) ctx.lineTo(vv[j].px,vv[j].py);
  ctx.closePath();
  ctx.strokeStyle=paperColors.outline; ctx.lineWidth=1; ctx.lineJoin='round';
  ctx.globalAlpha=(strokeA==null?0.85:strokeA); ctx.stroke();
  ctx.restore();
}
function renderFoldState(ctx,keepQuad,fold,theta,outlineA){
  var oa=(outlineA==null?0.85:outlineA);
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.clearRect(0,0,W,H);
  drawKeep(ctx,keepQuad,oa);
  if(fold) drawFlap(ctx,fold.flap,fold.line,theta,oa);
}
function animateFold(fold,done,isFirst){
  var start=null, dur=cfg.foldMs;
  function frame(ts){
    if(start===null) start=ts;
    var raw=Math.min(1,(ts-start)/dur);
    var p=raw<0.5?2*raw*raw:1-Math.pow(-2*raw+2,2)/2;
    var theta=p*Math.PI;
    // 第一折时描边从无到有渐显（theta 0→π 前段拉满），避免切到纸面瞬间"啪"地冒出轮廓
    var oa=isFirst ? 0.85*Math.min(1, theta/(Math.PI*0.55)) : 0.85;
    renderFoldState(overCtx, fold.keep, fold, theta, oa);
    if(raw<1){ requestAnimationFrame(frame); } else { done&&done(); }
  }
  requestAnimationFrame(frame);
}

/* ================= 主题取色 ================= */
function cssVar(name,fallback){
  var v='';
  try{ v=getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }catch(e){}
  if(!v) { try{ v=getComputedStyle(document.getElementById('toolbar')).getPropertyValue(name).trim(); }catch(e){} }
  return v||fallback;
}
function computePaperColors(toolbarBg){
  var accent=cssVar('--accent','#5f7d6b');
  var bg=cssVar('--bg','#e8ebe6');
  paperColors.back = mixHex(toolbarBg||bg, accent, 0.22);
  paperColors.outline = shadeHex(accent,-0.10);
}

/* ================= 手绘高仿：把两条栏画到 ctx（CSS 像素坐标，原点=顶栏左上） ================= */
function roundRect(ctx,x,y,w,h,r){
  r=Math.min(r||0, w/2, h/2);
  ctx.beginPath();
  ctx.moveTo(x+r,y);
  ctx.arcTo(x+w,y,x+w,y+h,r);
  ctx.arcTo(x+w,y+h,x,y+h,r);
  ctx.arcTo(x,y+h,x,y,r);
  ctx.arcTo(x,y,x+w,y,r);
  ctx.closePath();
}
function paintBars(ctx, Wp, Hp, origin){
  var topbar=document.getElementById('topbar');
  var toolbar=document.getElementById('toolbar');
  function cs(el){ return getComputedStyle(el); }
  function rel(el){ var r=el.getBoundingClientRect(); return {x:r.left-origin.left,y:r.top-origin.top,w:r.width,h:r.height}; }
  function isTransparent(c){ return !c || c==='rgba(0, 0, 0, 0)' || c==='transparent'; }
  function fillBox(el){
    var c=cs(el); var r=rel(el);
    var bg=c.backgroundColor;
    var rad=parseFloat(c.borderTopLeftRadius)||0;
    if(!isTransparent(bg)){ roundRect(ctx,r.x,r.y,r.w,r.h,rad); ctx.fillStyle=bg; ctx.fill(); }
    var bw=parseFloat(c.borderTopWidth)||0;
    if(bw>0){ roundRect(ctx,r.x,r.y,r.w,r.h,rad); ctx.strokeStyle=c.borderTopColor; ctx.lineWidth=bw; ctx.stroke(); }
  }
  function font(c){ return (c.fontStyle&&c.fontStyle!=='normal'?c.fontStyle+' ':'')+c.fontWeight+' '+c.fontSize+' '+c.fontFamily; }
  function drawText(el,text,mode,colorOverride,alpha){
    var c=cs(el); var r=rel(el);
    ctx.save();
    ctx.font=font(c); ctx.textBaseline='middle';
    ctx.fillStyle=colorOverride||c.color;
    if(alpha!=null) ctx.globalAlpha=alpha;
    var padL=parseFloat(c.paddingLeft)||0, padR=parseFloat(c.paddingRight)||0;
    if(mode==='center'){ ctx.textAlign='center'; ctx.fillText(text, r.x+r.w/2, r.y+r.h/2, r.w-padL-padR); }
    else if(mode==='right'){ ctx.textAlign='right'; ctx.fillText(text, r.x+r.w-padR, r.y+r.h/2); }
    else {
      ctx.textAlign='left';
      // 裁剪到元素宽度，模拟 ellipsis 溢出
      ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
      ctx.fillText(text, r.x+padL, r.y+r.h/2);
    }
    ctx.restore();
  }
  function drawEye(el){
    var c=cs(el), r=rel(el), col=c.color;
    var cx0=r.x+r.w/2, cy0=r.y+r.h/2, ew=Math.min(r.w*0.34,9);
    ctx.save(); ctx.strokeStyle=col; ctx.lineWidth=1.6;
    ctx.beginPath(); ctx.moveTo(cx0-ew,cy0);
    ctx.quadraticCurveTo(cx0,cy0-ew*0.9,cx0+ew,cy0);
    ctx.quadraticCurveTo(cx0,cy0+ew*0.9,cx0-ew,cy0);
    ctx.stroke();
    ctx.fillStyle=col; ctx.beginPath(); ctx.arc(cx0,cy0,ew*0.34,0,Math.PI*2); ctx.fill();
    ctx.restore();
  }
  function drawBarsIcon(el){
    var c=cs(el), r=rel(el), col=cssVar('--accent','#5f7d6b');
    var bw=3, gap=3, baseY=r.y+r.h/2+6;
    var xs=[r.x+r.w/2-6, r.x+r.w/2, r.x+r.w/2+6];
    var hs=[7,11,8];
    ctx.save(); ctx.fillStyle=col;
    for(var i=0;i<3;i++){ ctx.fillRect(xs[i]-bw/2, baseY-hs[i], bw, hs[i]); }
    ctx.restore();
  }
  function drawCaret(r,col){
    ctx.save(); ctx.fillStyle=col;
    var x=r.x+r.w-11, y=r.y+r.h/2;
    ctx.beginPath(); ctx.moveTo(x-3,y-2); ctx.lineTo(x+3,y-2); ctx.lineTo(x,y+2); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  /* --- 两条栏背景 --- */
  [topbar,toolbar].forEach(function(bar){
    var c=cs(bar), r=rel(bar);
    ctx.fillStyle=c.backgroundColor; ctx.fillRect(r.x,r.y,r.w,r.h);
    var bw=parseFloat(c.borderBottomWidth)||0;
    if(bw>0){ ctx.fillStyle=c.borderBottomColor; ctx.fillRect(r.x, r.y+r.h-bw, r.w, bw); }
  });

  /* --- topbar 内容 --- */
  var brand=topbar.querySelector('.brand');
  if(brand){ var bc=cs(brand); drawText(brand, brand.textContent, 'left', cssVar('--accent','#5f7d6b')); }
  var hint=topbar.querySelector('.hint');
  if(hint){ drawText(hint, hint.textContent, 'left', null, 0.68); }
  var bSync=document.getElementById('btnSyncLog');
  if(bSync){ fillBox(bSync); drawBarsIcon(bSync); }
  var bSet=document.getElementById('btnSettings');
  if(bSet){ fillBox(bSet); drawText(bSet, bSet.textContent||'设置', 'center'); }

  /* --- toolbar 内容 --- */
  var search=document.getElementById('search');
  if(search){
    fillBox(search);
    var sc=cs(search);
    ctx.save(); ctx.font=font(sc); ctx.textBaseline='middle'; ctx.textAlign='left';
    ctx.fillStyle=sc.color; ctx.globalAlpha=0.55;
    var sr=rel(search), sp=parseFloat(sc.paddingLeft)||8;
    ctx.beginPath(); ctx.rect(sr.x,sr.y,sr.w,sr.h); ctx.clip();
    ctx.fillText(search.getAttribute('placeholder')||'', sr.x+sp, sr.y+sr.h/2);
    ctx.restore();
  }
  var bHide=document.getElementById('btnHide');
  if(bHide){ fillBox(bHide); drawEye(bHide); }
  var bChain=document.getElementById('btnChain');
  if(bChain){ fillBox(bChain); drawText(bChain, bChain.textContent||'连读', 'center'); }

  function drawSelectWithLabel(selId, labelText){
    var sel=document.getElementById(selId);
    if(!sel) return;
    var lab=sel.closest('label');
    if(lab){
      var lc=cs(lab), lr=rel(lab), pr=rel(sel);
      ctx.save(); ctx.font=font(lc); ctx.textBaseline='middle'; ctx.textAlign='left';
      ctx.fillStyle=lc.color;
      ctx.fillText(labelText||(lab.textContent||'').trim(), lr.x, lr.y+lr.h/2);
      ctx.restore();
    }
    fillBox(sel);
    var text=(sel.selectedOptions&&sel.selectedOptions[0])?sel.selectedOptions[0].text:(sel.value||'');
    drawText(sel, text, 'left');
    var c=cs(sel); drawCaret(rel(sel), c.color);
  }
  drawSelectWithLabel('rate','语速');
  drawSelectWithLabel('zhrate','中文');
  drawSelectWithLabel('pageSize','每页');

  var prev=document.getElementById('prev'); if(prev){ fillBox(prev); drawText(prev, prev.textContent||'◀','center'); }
  var pageInfo=document.getElementById('pageInfo'); if(pageInfo){ drawText(pageInfo, pageInfo.textContent||'', 'center', null, 0.72); }
  var next=document.getElementById('next'); if(next){ fillBox(next); drawText(next, next.textContent||'▶','center'); }
  var stats=document.getElementById('stats'); if(stats){ drawText(stats, stats.textContent||'', 'right', null, 0.72); }
}

/* ================= 真实截屏（html2canvas）+ 两处补丁 ================= */
/* 品牌 background-clip:text 会被 html2canvas 拍成整条渐变色块；<select> 原生下拉箭头也不会画。
 * 截屏主体用真像素（字、图标、阴影、间距都一致，切换不跳），这两处补丁在离屏 tex 上补齐。 */
function patchBrand(topbar,left,top){
  var brand=topbar.querySelector('.brand');
  if(!brand) return;
  var br=brand.getBoundingClientRect();
  if(!br.width||!br.height) return;
  var c; try{ c=getComputedStyle(brand); }catch(e){ return; }
  var barBg; try{ barBg=getComputedStyle(topbar).backgroundColor; }catch(e){ barBg='#ffffff'; }
  if(!barBg||barBg==='rgba(0, 0, 0, 0)'||barBg==='transparent') barBg='#ffffff';
  texCtx.save();
  texCtx.setTransform(dpr,0,0,dpr,0,0);
  // 盖掉被拍成整块渐变的绿条
  texCtx.fillStyle=barBg;
  texCtx.fillRect(br.left-left, br.top-top, br.width, br.height);
  // 用主题主色重画品牌文字
  texCtx.font=(c.fontStyle&&c.fontStyle!=='normal'?c.fontStyle+' ':'')+c.fontWeight+' '+c.fontSize+' '+c.fontFamily;
  texCtx.textBaseline='middle'; texCtx.textAlign='left';
  texCtx.fillStyle=cssVar('--accent','#5f7d6b');
  texCtx.fillText(brand.textContent, br.left-left, (br.top-top)+br.height/2);
  texCtx.restore();
}
function patchSelectCarets(left,top){
  ['rate','zhrate','pageSize'].forEach(function(id){
    var sel=document.getElementById(id);
    if(!sel) return;
    var r=sel.getBoundingClientRect();
    if(!r.width||!r.height) return;
    var col='#2b322c';
    try{ col=getComputedStyle(sel).color||col; }catch(e){}
    var x=r.right-left-10, y=(r.top-top)+r.height/2;
    texCtx.save();
    texCtx.setTransform(dpr,0,0,dpr,0,0);
    texCtx.fillStyle=col;
    texCtx.beginPath();
    texCtx.moveTo(x-3.5,y-2); texCtx.lineTo(x+3.5,y-2); texCtx.lineTo(x,y+3.2); texCtx.closePath();
    texCtx.fill();
    texCtx.restore();
  });
}
function captureRealBars(left,top,W,H,done){
  if(!window.html2canvas){ done(false); return; }
  var topbar=document.getElementById('topbar');
  var toolbar=document.getElementById('toolbar');
  if(!topbar||!toolbar){ done(false); return; }
  var settled=false, timer=null;
  function finishOnce(ok){ if(settled) return; settled=true; if(timer){ clearTimeout(timer); timer=null; } done(ok); }
  // 看门狗：万一个别机型 html2canvas 卡住不返回，超时退回手绘，绝不卡死 UI
  timer=setTimeout(function(){ finishOnce(false); }, 1500);
  var opts={ backgroundColor:null, scale:dpr, logging:false, useCORS:true, removeContainer:true };
  var p1,p2;
  try{ p1=window.html2canvas(topbar,opts); p2=window.html2canvas(toolbar,opts); }
  catch(e){ finishOnce(false); return; }
  Promise.all([p1,p2]).then(function(res){
    if(settled) return;
    try{
      var c1=res[0], c2=res[1];
      if(!c1||!c2||!c1.width||!c2.width){ finishOnce(false); return; }
      var rtl=toolbar.getBoundingClientRect();
      texCtx.setTransform(1,0,0,1,0,0);
      texCtx.clearRect(0,0,tex.width,tex.height);
      texCtx.drawImage(c1, 0, 0);
      texCtx.drawImage(c2, 0, Math.round((rtl.top-top)*dpr));
      patchBrand(topbar,left,top);
      patchSelectCarets(left,top);
      finishOnce(true);
    }catch(e){ finishOnce(false); }
  }).catch(function(){ finishOnce(false); });
}

/* ================= 收起 / 展开 ================= */
function setCanvasSize(cv,wCSS,hCSS){ cv.width=Math.max(1,Math.round(wCSS*dpr)); cv.height=Math.max(1,Math.round(hCSS*dpr)); }
function safeTopGap(){
  var v=cssVar('--safe-top-gap','60px');
  var n=parseInt(v,10); return isNaN(n)?60:n;
}
function fabBtn(){ return document.getElementById('fabCollapse'); }
function setFabTitle(collapsed){
  var b=fabBtn(); if(!b) return;
  b.setAttribute('title', collapsed?'展开顶部栏':'收起顶部栏');
  b.setAttribute('aria-label', collapsed?'展开顶部栏':'收起顶部栏');
}

function collapse(){
  if(animating) return;
  var body=document.body;
  if(body.classList.contains('collapsed')) return;
  var topbar=document.getElementById('topbar');
  var toolbar=document.getElementById('toolbar');
  var grid=document.getElementById('grid');
  if(!topbar||!toolbar) { body.classList.add('collapsed'); setFabTitle(true); return; }

  if(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches){
    body.classList.add('collapsed'); setFabTitle(true); return;
  }

  var rb=topbar.getBoundingClientRect(), rt=toolbar.getBoundingClientRect();
  var left=Math.min(rb.left,rt.left), right=Math.max(rb.right,rt.right);
  var top=rb.top, bottom=rt.bottom;
  W=Math.max(1,Math.round(right-left)); H=Math.max(1,Math.round(bottom-top));
  if(W<4||H<10){ body.classList.add('collapsed'); setFabTitle(true); return; }

  animating=true;
  dpr=Math.max(1,Math.min(2,window.devicePixelRatio||1));
  f=Math.max(W,H)*1.9; cx=W/2; cy=H/2;

  // 主题纸色
  var tbBg=getComputedStyle(toolbar).backgroundColor;
  computePaperColors(tbBg);

  // 离屏纹理（先留空，随后由截屏 / 手绘填入）
  setCanvasSize(tex, W, H);
  texCtx.setTransform(1,0,0,1,0,0);
  texCtx.clearRect(0,0,tex.width,tex.height);

  // 折纸质心
  var paper=initialPaper();
  var folds=Math.max(1, cfg.folds|0);
  var i=0, lastLine=null, lastX=null, lastFold=null;

  function nextFold(){
    if(i>=folds){ finish(); return; }
    var idx=i; i++;
    var fd=chooseFold(paper, null, idx, lastLine, lastX);
    animateFold(fd, function(){
      paper=fd.keep; lastLine=fd.line; lastX=fd.pivot?fd.pivot.x:lastX;
      addFoldPlate(fd); lastFold=fd; nextFold();
    }, idx===0);
  }

  function finish(){
    // 保留完整最后一帧（含折出来的角）
    renderFoldState(overCtx, paper, lastFold, Math.PI, 0.85);

    // 同步动画：两条栏高度 → 0，grid 顶部补 safe-top-gap，让单词平滑上移且落到折叠态位置
    var ms=cfg.slideMs;
    var hb=topbar.getBoundingClientRect().height, ht=toolbar.getBoundingClientRect().height;
    var gap=safeTopGap();
    topbar.style.overflow='hidden'; toolbar.style.overflow='hidden';
    topbar.style.height=hb+'px'; toolbar.style.height=ht+'px';
    if(grid){ grid.style.transition='padding-top '+ms+'ms cubic-bezier(.42,0,.2,1)'; grid.style.paddingTop='0px'; }
    topbar.style.transition='height '+ms+'ms cubic-bezier(.42,0,.2,1)';
    toolbar.style.transition='height '+ms+'ms cubic-bezier(.42,0,.2,1)';
    void topbar.offsetHeight; // reflow

    requestAnimationFrame(function(){
      topbar.style.height='0px'; toolbar.style.height='0px';
      if(grid) grid.style.paddingTop=gap+'px';
      // 覆盖层上滑淡出
      over.style.transition='opacity '+ms+'ms ease, transform '+ms+'ms cubic-bezier(.42,0,.2,1)';
      over.style.opacity='0';
      over.style.transform='translateY(-'+Math.round(H*0.45)+'px)';
    });

    setTimeout(function(){
      // 切到折叠态（此时视觉位置一致，不跳）
      body.classList.add('collapsed');
      if(grid){ grid.style.transition=''; grid.style.paddingTop=''; }
      topbar.style.cssText=''; toolbar.style.cssText='';
      over.style.display='none'; over.style.transition=''; over.style.opacity=''; over.style.transform='';
      animating=false; setFabTitle(true);
    }, ms+40);
  }

  function beginFold(){
    sheet.width=tex.width; sheet.height=tex.height;
    platePolys=[]; rebuildSheet();

    // 覆盖层就位
    over.style.display='block';
    over.style.left=left+'px'; over.style.top=top+'px';
    over.style.width=W+'px'; over.style.height=H+'px';
    over.style.opacity='1'; over.style.transform='translateY(0)'; over.style.transition='none';
    setCanvasSize(over, W, H);

    // 真栏让位（保持占位，仅不可见）
    topbar.style.visibility='hidden';
    toolbar.style.visibility='hidden';

    nextFold();
  }

  // 先用真像素把两条栏截成图（字、图标、阴影、间距全一致 → 切换不跳），
  // 截屏不可用/失败时退回手绘高仿。
  captureRealBars(left, top, W, H, function(ok){
    if(!ok){
      texCtx.setTransform(dpr,0,0,dpr,0,0);
      texCtx.clearRect(0,0,W,H);
      try{ paintBars(texCtx, W, H, {left:left, top:top}); }
      catch(e){ texCtx.setTransform(1,0,0,1,0,0); texCtx.fillStyle=tbBg; texCtx.fillRect(0,0,tex.width,tex.height); }
    }
    beginFold();
  });
}

function expand(){
  if(animating) return;
  var body=document.body;
  if(!body.classList.contains('collapsed')) return;
  var topbar=document.getElementById('topbar');
  var toolbar=document.getElementById('toolbar');
  var grid=document.getElementById('grid');

  if(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches){
    body.classList.remove('collapsed'); setFabTitle(false); return;
  }

  animating=true;
  var ms=cfg.slideMs;
  var gap=safeTopGap();

  // 先恢复可见与自然高度，量一下
  topbar.style.cssText=''; toolbar.style.cssText='';
  body.classList.remove('collapsed');
  topbar.style.visibility='visible'; toolbar.style.visibility='visible';
  var hb=topbar.getBoundingClientRect().height, ht=toolbar.getBoundingClientRect().height;

  // 从 0 撑开
  topbar.style.overflow='hidden'; toolbar.style.overflow='hidden';
  topbar.style.height='0px'; toolbar.style.height='0px';
  if(grid){ grid.style.transition='padding-top '+ms+'ms cubic-bezier(.42,0,.2,1)'; grid.style.paddingTop=gap+'px'; }
  topbar.style.transition='height '+ms+'ms cubic-bezier(.42,0,.2,1)';
  toolbar.style.transition='height '+ms+'ms cubic-bezier(.42,0,.2,1)';
  void topbar.offsetHeight;

  requestAnimationFrame(function(){
    topbar.style.height=hb+'px'; toolbar.style.height=ht+'px';
    if(grid) grid.style.paddingTop='0px';
  });

  setTimeout(function(){
    topbar.style.cssText=''; toolbar.style.cssText='';
    if(grid){ grid.style.transition=''; grid.style.paddingTop=''; }
    animating=false; setFabTitle(false);
  }, ms+40);
}

window.FoldBars={
  setConfig:function(c){
    if(!c) return;
    if(c.foldMs!=null) cfg.foldMs=Math.max(120,+c.foldMs||560);
    if(c.slideMs!=null) cfg.slideMs=Math.max(120,+c.slideMs||460);
    if(c.folds!=null) cfg.folds=Math.max(1,Math.min(5,+c.folds||3));
  },
  getConfig:function(){ return {foldMs:cfg.foldMs, slideMs:cfg.slideMs, folds:cfg.folds}; },
  collapse:collapse,
  expand:expand,
  isAnimating:function(){ return animating; }
};

})();
