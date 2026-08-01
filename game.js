// 滚雪球 —— 越滚越大
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const canvas = $('c'), ctx = canvas.getContext('2d');
  const scoreEl=$('score'), sizeEl=$('size'), bestEl=$('best'), tipEl=$('tip');
  const startOverlay=$('start'), overOverlay=$('over');
  const finalScoreEl=$('finalScore'), stSizeEl=$('stSize'), stBestEl=$('stBest');

  let W=0, H=0, DPR=1;
  function resize(){
    DPR=Math.min(window.devicePixelRatio||1,2);
    W=Math.min(window.innerWidth,520); H=window.innerHeight;
    canvas.style.width=W+'px'; canvas.style.height=H+'px';
    canvas.width=Math.floor(W*DPR); canvas.height=Math.floor(H*DPR);
    ctx.setTransform(DPR,0,0,DPR,0,0);
  }
  window.addEventListener('resize',resize); resize();

  const rand=(a,b)=>a+Math.random()*(b-a);
  const R_START=18;
  const R_MIN=12;
  const R_MAX=()=>Math.min(W*0.18, 82);     // 硬上限：撑不满屏
  const playerY=()=>H*0.68;
  const STEER_ACC=0.9, MAX_STEER=6.5;
  // 障碍绝对尺寸档（不随球缩放）
  const SIZE={ small:[10,15], mid:[20,30], big:[38,52] };

  const ball={x:0,r:R_START,vx:0,squash:0,rot:0};
  let state='ready', score=0, dist=0, speed=0, eventScore=0;
  let best=+(localStorage.getItem('snow_best')||0);
  let items=[], particles=[], floats=[];
  let shake=0, frame=0, steer=0;
  let laneCenter=0;          // 当前保证通道的横向中心（球一定能沿此通行）
  let phaseLen=0, inDense=false;  // 难度节奏：安全段/密集段交替

  // 三层视差星野（远层暗慢、近层亮快），偶尔彩色星
  const STAR_TINT=['255,255,255','255,255,255','255,255,255','190,215,255','255,225,190','255,200,210'];
  const stars=[];
  for(let i=0;i<150;i++){
    const layer=i<70?0:(i<120?1:2);           // 0远 1中 2近
    const z=[0.12,0.28,0.5][layer];
    const r=[rand(.4,1),rand(.7,1.5),rand(1.2,2.3)][layer];
    const a=[rand(.2,.5),rand(.4,.75),rand(.6,1)][layer];
    stars.push({x:rand(0,W),y:rand(0,H),r,a,z,tw:rand(.02,.06),ph:rand(0,6.28),
      tint:STAR_TINT[(Math.random()*STAR_TINT.length)|0]});
  }
  // 星云团（大块柔光，深空底色）
  const nebulae=[];
  const NEB_COL=['120,60,200','40,90,200','200,60,120','30,120,140'];
  for(let i=0;i<5;i++) nebulae.push({x:rand(0,W),y:rand(-H,H*2),
    r:rand(H*0.28,H*0.5),col:NEB_COL[(Math.random()*NEB_COL.length)|0],
    a:rand(.06,.14),z:rand(.05,.12)});

  bestEl.textContent=best;

  // 宇宙主题配色
  const COLORS={
    food:{a:'#bff0ff',b:'#3fd0ff'},    // 能量星：青蓝发光
    rock:{a:'#d8c0a0',b:'#8a6a48'},    // 小行星：岩石棕
    deadly:{a:'#ff8a5a',b:'#7a1020'},  // 致命星球：炽红巨星
  };
  // 玩家星球（自己）随机一个星球色系，每局不同
  const BALL_SKINS=[
    {a:'#bfe0ff',b:'#4a7fd0',ring:'rgba(180,210,255,.5)'}, // 蓝星
    {a:'#ffe0b0',b:'#c07020',ring:'rgba(255,210,150,.5)'}, // 土星黄
    {a:'#d0ffe0',b:'#30a060',ring:'rgba(180,255,210,.5)'}, // 绿星
    {a:'#e8d0ff',b:'#8040c0',ring:'rgba(220,190,255,.5)'}, // 紫星
  ];
  let ballSkin=BALL_SKINS[0];

  // ---- 生成 ----
  // 死局杜绝：每行先划一条"保证通道"（按球最大可能直径算，任何体积都挤得过），
  // 障碍只能放通道之外、绝不侵入；通道中心每行只小幅漂移，球来得及横移。
  function spawnRow(y){
    const halfLane = (R_MAX()*2*1.05 + 10)/2;   // 通道刚够球过，逼精确走位
    const drift = R_MAX()*2.2;                   // 通道左右摆动更大，逼快速反应
    laneCenter += rand(-drift, drift);
    laneCenter = Math.max(halfLane+6, Math.min(W-halfLane-6, laneCenter));
    const laneL = laneCenter - halfLane, laneR = laneCenter + halfLane;

    const placed=[];
    const slots=[[12,laneL],[laneR,W-12]];
    for(const [lo,hi] of slots){
      const room = hi-lo;
      if(room < 22) continue;
      // 决定这个空档放什么：安全段偏食物/小障碍，密集段偏中/大障碍
      const roll = Math.random();
      let band, type='rock';
      if(inDense){
        if(roll<0.50) band='big';           // 密集段一半是致命大星球
        else if(roll<0.82) band='mid';
        else band='small';
      } else {
        if(roll<0.22) band='big';
        else if(roll<0.48) band='mid';
        else if(roll<0.72) band='small';
        else { type='food'; }
      }
      let r;
      if(type==='food'){ r=rand(9,13); }
      else {
        const [a,b]=SIZE[band];
        r=rand(a,b);
        // 空档容不下这么大就降级，实在不行放食物，绝不侵入通道
        const maxFit=room/2-4;
        if(r>maxFit){ r=Math.min(maxFit, rand(SIZE.small[0],SIZE.small[1])); }
        if(r<8){ type='food'; r=rand(9,12); }
      }
      if(hi-r < lo+r) continue;
      const x=rand(lo+r, hi-r);
      placed.push({x,r,type,big:type==='rock'&&r>=SIZE.mid[1]});
    }
    // 通道内的东西：食物 或 可碾小障碍（逼你操作），但绝不放致命大星球，保证能过
    const inLaneRoll=Math.random();
    if(inLaneRoll<0.35){
      // 小障碍：能碾但要反应，碾了掉体积
      placed.push({x:rand(laneL+12,laneR-12), r:rand(SIZE.small[0],SIZE.small[1]), type:'rock',big:false});
    } else if(inLaneRoll<0.75){
      placed.push({x:rand(laneL+10,laneR-10), r:rand(9,12), type:'food',big:false});
    }
    for(const p of placed) items.push({x:p.x, y:y+rand(-14,14), r:p.r, type:p.type, big:p.big, dead:false});
  }
  function topMostY(){ let m=1e9; for(const it of items) if(it.y<m) m=it.y; return m===1e9?playerY():m; }
  function fill(){
    let t=topMostY();
    while(t> -H*0.4){
      // 推进难度节奏：每段若干行后在安全/密集间切换
      if(phaseLen<=0){
        inDense=!inDense;
        phaseLen = inDense ? Math.round(rand(4,7)) : Math.round(rand(3,5));
      }
      phaseLen--;
      const ny=t-rand(85,150); spawnRow(ny); t=ny;
    }
  }

  function reset(){
    ball.x=W/2; ball.r=R_START; ball.vx=0; ball.squash=0; ball.rot=0;
    state='ready'; score=0; dist=0; speed=4.2; eventScore=0;
    items=[]; particles=[]; floats=[]; shake=0; steer=0;
    laneCenter=W/2; phaseLen=0; inDense=false;   // 开局安全段
    nearFlash=0; nearMarked.clear();
    ballSkin=BALL_SKINS[(Math.random()*BALL_SKINS.length)|0];
    scoreEl.textContent='0'; sizeEl.textContent='MASS '+R_START;
    tipEl.style.display=''; tipEl.classList.add('blink');
    // 开局前几行强制无障碍，给玩家反应时间
    let y=-40, warm=3;
    while(y>-H*1.6){
      if(warm-->0){ items.push({x:rand(W*0.3,W*0.7),y,r:rand(9,12),type:'food',big:false,dead:false}); }
      else spawnRow(y);
      y-=rand(85,150);
    }
  }
  // ---- 输入：按住左半屏往左，右半屏往右；键盘 ←→ ----
  const dirOf=cx=>cx<window.innerWidth/2?-1:1;
  function press(cx){
    if(state==='ready'){ state='play'; tipEl.style.display='none'; }
    if(state==='play') steer=dirOf(cx);
  }
  canvas.addEventListener('mousedown',e=>press(e.clientX));
  window.addEventListener('mouseup',()=>steer=0);
  canvas.addEventListener('touchstart',e=>{e.preventDefault();press(e.touches[0].clientX);},{passive:false});
  window.addEventListener('touchmove',e=>{e.preventDefault();if(state==='play')steer=dirOf(e.touches[0].clientX);},{passive:false});
  window.addEventListener('touchend',e=>{e.preventDefault();steer=0;},{passive:false});
  window.addEventListener('keydown',e=>{
    if(e.key==='ArrowLeft'){if(state==='ready'){state='play';tipEl.style.display='none';}steer=-1;}
    if(e.key==='ArrowRight'){if(state==='ready'){state='play';tipEl.style.display='none';}steer=1;}
  });
  window.addEventListener('keyup',e=>{
    if(e.key==='ArrowLeft'&&steer===-1)steer=0;
    if(e.key==='ArrowRight'&&steer===1)steer=0;
  });

  // ---- 特效 ----
  function burst(x,y,color,n,spread){
    spread=spread||3.5;
    for(let i=0;i<n;i++) particles.push({x,y,vx:rand(-spread,spread),vy:rand(-spread,spread),life:1,color,r:rand(2,5)});
  }
  function floatText(x,y,txt,color){ floats.push({x,y,txt,color,life:1}); }
  // 分数跳动脉冲
  function bumpScore(){
    scoreEl.classList.remove('bump');
    void scoreEl.offsetWidth;          // 强制重排以重启动画
    scoreEl.classList.add('bump');
  }

  // ---- 音效（Web Audio 合成，无需音频文件）----
  let actx=null;
  function AC(){ if(!actx){ try{ actx=new (window.AudioContext||window.webkitAudioContext)(); }catch(e){} } return actx; }
  function beep(freq, dur, type, vol){
    const ac=AC(); if(!ac) return;
    if(ac.state==='suspended') ac.resume();
    const o=ac.createOscillator(), g=ac.createGain();
    o.type=type||'sine'; o.frequency.value=freq;
    g.gain.setValueAtTime(0, ac.currentTime);
    g.gain.linearRampToValueAtTime(vol||0.15, ac.currentTime+0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime+dur);
    o.connect(g); g.connect(ac.destination);
    o.start(); o.stop(ac.currentTime+dur+0.02);
  }
  const sfx={
    eat(){ beep(660+Math.min(ball.r*4,600),0.10,'sine',0.12); },   // 吃：音调随体积升高
    crush(){ beep(180,0.14,'square',0.14); beep(90,0.16,'sawtooth',0.08); },
    near(){ beep(1200,0.09,'triangle',0.16); },                    // 险胜
    die(){ beep(140,0.5,'sawtooth',0.2); beep(70,0.6,'square',0.14); },
  };

  // ---- 险胜检测状态 ----
  let nearFlash=0;               // >0 时球体闪光
  const nearMarked=new Set();    // 已触发过险胜的障碍，避免重复响

  function die(){
    if(state==='dead') return;
    state='dead'; shake=18; sfx.die();
    burst(ball.x,playerY(),'#ff6b6b',26,6);
    if(score>best){ best=score; localStorage.setItem('snow_best',best); }
    bestEl.textContent=best;
    finalScoreEl.textContent=score;
    stSizeEl.textContent=Math.round(ball.r);
    stBestEl.textContent=best;
    setTimeout(()=>overOverlay.classList.remove('hidden'),550);
  }

  // ---- 更新 ----
  function update(){
    frame++;
    if(state==='play'){
      speed=5.4+Math.min(dist/1100,5.5)+ball.r*0.02;
      dist+=speed;
      score=Math.floor(dist/8)+eventScore;
      const agility=Math.max(0.42,1-(ball.r-R_MIN)/240);
      ball.vx+=steer*STEER_ACC*agility;
      ball.vx*=0.86;
      const mv=MAX_STEER*agility;
      ball.vx=Math.max(-mv,Math.min(mv,ball.vx));
      ball.x+=ball.vx;
      ball.rot+=ball.vx*0.03+0.02;
      const bnd=ball.r;
      if(ball.x>W-bnd){ball.x=W-bnd;ball.vx*=-0.3;}
      if(ball.x<bnd){ball.x=bnd;ball.vx*=-0.3;}
      for(const it of items) it.y+=speed;
      fill();
      // 碰撞
      const bx=ball.x,by=playerY();
      for(const it of items){
        if(it.dead) continue;
        const dx=bx-it.x,dy=by-it.y,rr=ball.r+it.r;
        // 险胜：致命障碍(球撞上会死)擦身而过——距离很近但没撞、且已滚过球心
        if(it.type==='rock' && it.r>=ball.r-2 && !nearMarked.has(it)){
          const gap=Math.sqrt(dx*dx+dy*dy)-rr;
          if(gap>0 && gap<ball.r*0.55 && it.y>by){
            nearMarked.add(it); nearFlash=1; sfx.near();
            floatText(bx, by-ball.r-16, '好险!', '#7fffd4');
          }
        }
        if(dx*dx+dy*dy<=rr*rr){
          if(it.type==='food'){
            it.dead=true;
            ball.r=Math.min(ball.r+2.2, R_MAX()); ball.squash=0.3;
            eventScore+=5; bumpScore();
            burst(it.x,it.y,'#2fbf7f',6,3); sfx.eat();
          } else {
            // 能否碾：球必须比障碍大（绝对尺寸）
            if(ball.r > it.r+2){
              it.dead=true;
              // 碾障碍付出体积代价：越大的障碍消耗越多
              const cost = it.r*0.22;
              ball.r=Math.max(R_MIN, ball.r-cost); ball.squash=0.45;
              shake=Math.max(shake, it.r>=SIZE.mid[0]?9:5);
              eventScore+=Math.round(it.r*1.5); bumpScore();
              burst(it.x,it.y,'#cfd6e6',12,4.5); sfx.crush();
              floatText(it.x,it.y,'+'+Math.round(it.r*1.5),'#ffd166');
            } else { die(); return; }
          }
        }
      }
      items=items.filter(it=>!it.dead && it.y<H+90);
      sizeEl.textContent='MASS '+Math.round(ball.r);
      scoreEl.textContent=score;
    }
    ball.squash+=(0-ball.squash)*0.15;
    particles.forEach(p=>{p.x+=p.vx;p.y+=p.vy;p.vy+=0.15;p.life-=0.03;});
    particles=particles.filter(p=>p.life>0);
    floats.forEach(f=>{f.y-=1.2;f.life-=0.02;});
    floats=floats.filter(f=>f.life>0);
    shake = shake>0.4 ? shake*0.86 : 0;
    if(nearFlash>0) nearFlash-=0.06;
  }
  // ---- 绘制 ----
  function roundBall(x,y,r,ca,cb){
    // 光照来自左上：亮面偏移 + 暗部收边，制造球体立体感
    const g=ctx.createRadialGradient(x-r*0.4,y-r*0.4,r*0.05,x,y,r*1.05);
    g.addColorStop(0,ca); g.addColorStop(0.7,cb); g.addColorStop(1,'#000');
    ctx.fillStyle=g;
    ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2); ctx.fill();
    // 右下暗侧（晨昏线）
    const sh=ctx.createRadialGradient(x+r*0.5,y+r*0.5,r*0.1,x+r*0.3,y+r*0.3,r*1.3);
    sh.addColorStop(0,'rgba(0,0,0,.35)'); sh.addColorStop(1,'rgba(0,0,0,0)');
    ctx.fillStyle=sh;
    ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2); ctx.fill();
  }

  function draw(){
    ctx.save();
    if(shake>0.5) ctx.translate(rand(-shake,shake),rand(-shake,shake));

    // 深空底
    const g=ctx.createLinearGradient(0,0,0,H);
    g.addColorStop(0,'#070512'); g.addColorStop(0.5,'#0c0a22'); g.addColorStop(1,'#03020a');
    ctx.fillStyle=g; ctx.fillRect(-20,-20,W+40,H+40);

    // 星云团（视差滚动的大块柔光）
    for(const n of nebulae){
      const py=((n.y+dist*n.z)%(H*3)+H*3)%(H*3)-H;
      const gr=ctx.createRadialGradient(n.x,py,0,n.x,py,n.r);
      gr.addColorStop(0,'rgba('+n.col+','+n.a+')');
      gr.addColorStop(1,'rgba('+n.col+',0)');
      ctx.fillStyle=gr; ctx.beginPath(); ctx.arc(n.x,py,n.r,0,Math.PI*2); ctx.fill();
    }

    // 三层视差星野
    for(const st of stars){
      const py=((st.y+dist*st.z)%H+H)%H;
      const tw=0.55+0.45*Math.sin(frame*st.tw+st.ph);
      ctx.globalAlpha=st.a*tw;
      ctx.fillStyle='rgb('+st.tint+')';
      ctx.beginPath(); ctx.arc(st.x,py,st.r,0,Math.PI*2); ctx.fill();
      // 近层亮星带十字光芒
      if(st.z>0.4 && st.r>1.8){
        ctx.globalAlpha=st.a*tw*0.5;
        ctx.fillRect(st.x-st.r*3,py-0.5,st.r*6,1);
        ctx.fillRect(st.x-0.5,py-st.r*3,1,st.r*6);
      }
    }
    ctx.globalAlpha=1;

    // 物体（星球）
    for(const it of items){
      if(it.y<-70||it.y>H+70) continue;
      const deadly = it.type==='rock' && it.r>=ball.r-2;
      if(it.type==='food'){
        // 能量星：脉冲外发光 + 亮核
        const pf=0.7+0.3*Math.sin(frame*0.1+it.x*0.1);
        const glow=ctx.createRadialGradient(it.x,it.y,it.r*0.3,it.x,it.y,it.r*2.4);
        glow.addColorStop(0,'rgba(90,220,255,'+(0.55*pf).toFixed(2)+')');
        glow.addColorStop(1,'rgba(63,208,255,0)');
        ctx.fillStyle=glow; ctx.beginPath(); ctx.arc(it.x,it.y,it.r*2.4,0,Math.PI*2); ctx.fill();
        const core=ctx.createRadialGradient(it.x-it.r*0.2,it.y-it.r*0.2,it.r*0.1,it.x,it.y,it.r);
        core.addColorStop(0,'#ffffff'); core.addColorStop(0.5,COLORS.food.a); core.addColorStop(1,COLORS.food.b);
        ctx.fillStyle=core; ctx.beginPath(); ctx.arc(it.x,it.y,it.r,0,Math.PI*2); ctx.fill();
      } else if(deadly){
        // 致命恒星：日冕 + 炽热核心 + 波动耀斑
        const pulse=0.6+0.4*Math.sin(frame*0.12+it.x);
        const glow=ctx.createRadialGradient(it.x,it.y,it.r*0.4,it.x,it.y,it.r*2.2);
        glow.addColorStop(0,'rgba(255,140,40,'+(0.5*pulse).toFixed(2)+')');
        glow.addColorStop(0.5,'rgba(255,70,20,'+(0.3*pulse).toFixed(2)+')');
        glow.addColorStop(1,'rgba(255,50,10,0)');
        ctx.fillStyle=glow; ctx.beginPath(); ctx.arc(it.x,it.y,it.r*2.2,0,Math.PI*2); ctx.fill();
        // 恒星本体：白热核心→橙红边
        const core=ctx.createRadialGradient(it.x,it.y,it.r*0.1,it.x,it.y,it.r);
        core.addColorStop(0,'#fff3d0'); core.addColorStop(0.4,'#ff9a3c');
        core.addColorStop(0.8,'#e8401a'); core.addColorStop(1,'#7a1008');
        ctx.fillStyle=core; ctx.beginPath(); ctx.arc(it.x,it.y,it.r,0,Math.PI*2); ctx.fill();
        // 表面耀斑斑点
        ctx.fillStyle='rgba(120,10,0,.35)';
        ctx.beginPath(); ctx.arc(it.x-it.r*0.3,it.y+it.r*0.2,it.r*0.18,0,Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(it.x+it.r*0.35,it.y-it.r*0.15,it.r*0.12,0,Math.PI*2); ctx.fill();
      } else {
        // 小行星：岩石球 + 陨坑
        roundBall(it.x,it.y,it.r,COLORS.rock.a,COLORS.rock.b);
        ctx.fillStyle='rgba(0,0,0,.22)';
        ctx.beginPath(); ctx.arc(it.x+it.r*0.25,it.y+it.r*0.15,it.r*0.24,0,Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(it.x-it.r*0.3,it.y-it.r*0.25,it.r*0.14,0,Math.PI*2); ctx.fill();
        ctx.fillStyle='rgba(255,240,220,.15)';
        ctx.beginPath(); ctx.arc(it.x-it.r*0.35,it.y-it.r*0.35,it.r*0.2,0,Math.PI*2); ctx.fill();
      }
    }

    // 险胜闪光光环
    if(nearFlash>0){
      ctx.save();
      ctx.globalAlpha=nearFlash*0.8;
      ctx.strokeStyle='#7fffd4'; ctx.lineWidth=4;
      ctx.beginPath(); ctx.arc(ball.x,playerY(),ball.r+6+ (1-nearFlash)*14,0,Math.PI*2); ctx.stroke();
      ctx.restore();
    }

    // 玩家星球
    // 自身柔光
    const paura=ctx.createRadialGradient(ball.x,playerY(),ball.r*0.6,ball.x,playerY(),ball.r*1.6);
    paura.addColorStop(0,ballSkin.ring.replace(/[\d.]+\)$/,'.35)'));
    paura.addColorStop(1,'rgba(0,0,0,0)');
    ctx.fillStyle=paura; ctx.beginPath(); ctx.arc(ball.x,playerY(),ball.r*1.6,0,Math.PI*2); ctx.fill();

    ctx.save();
    ctx.translate(ball.x,playerY());
    const sq=ball.squash;
    ctx.scale(1+sq*0.4,1-sq*0.4);
    // 行星环（不随自转，斜置）
    ctx.save();
    ctx.rotate(-0.5);
    ctx.strokeStyle=ballSkin.ring; ctx.lineWidth=Math.max(2,ball.r*0.14);
    ctx.beginPath(); ctx.ellipse(0,0,ball.r*1.5,ball.r*0.5,0,0,Math.PI*2); ctx.stroke();
    ctx.restore();
    // 星球本体（随自转）
    ctx.save();
    ctx.rotate(ball.rot);
    const sa=nearFlash>0?'#eafff8':ballSkin.a, sb=nearFlash>0?'#aef5df':ballSkin.b;
    roundBall(0,0,ball.r,sa,sb);
    // 云带条纹（裁进圆内，横向流动）
    ctx.save();
    ctx.beginPath(); ctx.arc(0,0,ball.r,0,Math.PI*2); ctx.clip();
    ctx.fillStyle='rgba(255,255,255,.10)';
    for(let k=-2;k<=2;k++){
      const yy=k*ball.r*0.42 + Math.sin(frame*0.02+k)*ball.r*0.05;
      ctx.beginPath(); ctx.ellipse(0,yy,ball.r*1.2,ball.r*0.16,0,0,Math.PI*2); ctx.fill();
    }
    ctx.fillStyle='rgba(0,0,0,.10)';
    for(let k=-2;k<=1;k++){
      const yy=k*ball.r*0.42+ball.r*0.21;
      ctx.beginPath(); ctx.ellipse(0,yy,ball.r*1.2,ball.r*0.10,0,0,Math.PI*2); ctx.fill();
    }
    ctx.restore();
    // 高光斑
    ctx.fillStyle='rgba(255,255,255,.35)';
    ctx.beginPath(); ctx.arc(-ball.r*0.35,-ball.r*0.38,ball.r*0.22,0,Math.PI*2); ctx.fill();
    ctx.restore();
    // 大气辉光边（在本体外描一圈亮边）
    ctx.strokeStyle=ballSkin.ring; ctx.lineWidth=Math.max(1.5,ball.r*0.08);
    ctx.globalAlpha=0.6;
    ctx.beginPath(); ctx.arc(0,0,ball.r+ctx.lineWidth*0.4,0,Math.PI*2); ctx.stroke();
    ctx.globalAlpha=1;
    ctx.restore();

    // 粒子
    particles.forEach(p=>{
      ctx.globalAlpha=Math.max(p.life,0); ctx.fillStyle=p.color;
      ctx.beginPath(); ctx.arc(p.x,p.y,p.r,0,Math.PI*2); ctx.fill();
    });
    ctx.globalAlpha=1;
    // 浮字
    floats.forEach(f=>{
      ctx.globalAlpha=Math.max(f.life,0); ctx.fillStyle=f.color;
      ctx.font='bold 18px sans-serif'; ctx.textAlign='center';
      ctx.fillText(f.txt,f.x,f.y);
    });
    ctx.globalAlpha=1;
    ctx.restore();
  }

  function loop(){ update(); draw(); requestAnimationFrame(loop); }

  // ---- 按钮 ----
  $('startBtn').addEventListener('click',()=>{ startOverlay.classList.add('hidden'); reset(); });
  $('retryBtn').addEventListener('click',()=>{ overOverlay.classList.add('hidden'); reset(); });
  $('shareBtn').addEventListener('click',()=>{
    const txt=`我在「滚星球」滚出了 ${score} 分，星球质量 ${Math.round(ball.r)}！你能滚多远？`;
    if(navigator.clipboard) navigator.clipboard.writeText(txt).then(()=>{
      const b=$('shareBtn'); b.textContent='✅ 已复制'; setTimeout(()=>b.textContent='📋 复制成绩去分享',1500);
    });
  });

  reset();
  loop();
})();
