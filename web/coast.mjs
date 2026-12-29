// The demo is drawn from the two scene.json strings produced by planTurn.
// This painter only ever sees the built-in example, never a user's program.
const VIEW_W = 600, VIEW_H = 310, SEA = 210
function stream(seed) {
  let x = seed
  return () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296 }
}
function surface() {
  const canvas = document.createElement('canvas')
  canvas.width = VIEW_W
  canvas.height = VIEW_H
  return canvas
}

function paintCoast(scene) {
  const canvas = surface()
  const c = canvas.getContext('2d', { willReadFrequently: true })
  const W = VIEW_W, H = VIEW_H, { sin, cos, exp, floor, round, abs, max, min, PI } = Math
  function box(x,y,w,h,ink) {
    c.fillStyle = ink
    c.fillRect(round(x),round(y),round(w),round(h))
  }
  function poly(points, ink) {
    c.beginPath()
    c.moveTo(points[0], points[1])
    for (let i = 2; i < points.length; i += 2) c.lineTo(points[i], points[i+1])
    c.closePath()
    c.fillStyle = ink
    c.fill()
  }
  function vertical(y,h,stops) {
    const grad = c.createLinearGradient(0,y,0,y+h)
    for (const [at, ink] of stops) grad.addColorStop(at, ink)
    box(0,y,W,h,grad)
  }
  function bloom(x,y,r,ink) {
    const grad = c.createRadialGradient(x,y,0,x,y,r)
    grad.addColorStop(0,ink)
    grad.addColorStop(1,'transparent')
    box(x-r,y-r,r*2,r*2,grad)
  }

  vertical(0, SEA, [[0,'#090f2e'],[.26,'#142257'],[.55,'#313777'],[.77,'#825698'],[.91,'#ec8d9c'],[1,'#ffc6a2']])
  c.globalCompositeOperation = 'lighter'
  bloom(238,192,178,'#c951252d')
  bloom(464,82,145,'#2162af40')
  if (scene.sky.aurora) {
    // Light curtains. Curvature and striation vary independently with height.
    const air = c.getImageData(0, 0, W, SEA)
    const buf = air.data
    const noise = stream(7191)
    const waves = []
    for (let u = -100; u < W+100; u++) {
      const a = (u-85)/W
      const base = 67 + 34*sin(7.4*a + .3) + 27*sin(12.8*a - .6) +
        5*sin(27*a) + 12*sin(3.8*a) - 10*cos(16*a)
      const w = .74 + .12*sin(u/2.65) + .06*sin(u*.84) + .09*sin(u/10.5) + noise()*.12
      waves.push([base,w])
    }
    for (let y=0; y<SEA; y++) {
      for (let x=0; x<W; x++) {
        const index = (y*W + x)*4
        const u = floor(x + (y-70)*(.28 + .24*sin(x*.008)) + 6*sin(.028*y))
        const [base,w] = waves[u+100] || [70,1]
        const h = base-y
        const glow = exp(-abs(h)/52)
        const edge = exp(-abs(h)/5.5)
        const curtain = h < 0 ? .48 * exp(h/7) : exp(-h/35)*(.75+.25*sin(h*.08+1))
        const k = w*(.77 + .23*sin(u/32))*(.6+.4*sin(.013*u-.8))
        const green = (curtain*1.06 + .36*glow + .29*edge)*k
        const teal = exp(-abs(h-31)/29)*w*(.5+.5*sin(.025*u+1.4))
        const base2 = 114+26*cos(.012*u+1)+13*sin(.024*u+.23)-.00045*(u-292)**2
        const purple = exp(-abs(base2-y)/18)*(.75+.25*sin(u/42))*w
        const haze = .45*exp(-abs(base2-y)/45)*w
        buf[index] += 32*green + 48*purple + 39*haze + 21*teal
        buf[index+1] += 171*green + 30*purple + 47*teal + 20*glow
        buf[index+2] += 93*green + 81*purple + 41*haze + 57*teal + 19*glow
      }
    }
    c.putImageData(air,0,0)
  }

  const star = stream(846)
  for (let i = 0; i < scene.sky.stars; i++) {
    const x = star()*W, y = 5+star()*176, v = star()
    c.globalAlpha = .23+v*.72
    box(x,y,1,1,'#fff6dd')
    if (v > .965) {
      c.globalAlpha = .73
      box(x-1,y,3,1,'#b8d2fc')
      box(x,y-1,1,3,'#c9f0f3')
      bloom(x,y,7,'#bfdcff5e')
    }
  }
  c.globalAlpha = 1
  bloom(372,68,56,'#ccdaee24')
  bloom(372,68,21,'#ffe8ce30')
  c.globalCompositeOperation = 'source-over'
  // Crescent, sampled as a difference of two discs for a crisp pixel edge.
  for (let x=-16;x<=16;x++) for (let y=-16;y<=16;y++) {
    if (x*x+y*y < 205 && (x-6)**2+(y+5)**2 >= 177)
      box(372+x,68+y,1,1,'#fffee1')
  }
  // Broken clouds low on the horizon.
  const mist = stream(881)
  for (let i=0; i<26; i++) {
    const x=mist()*W, y=123+mist()*67, width=22+mist()*113
    for (let j=0;j<5;j++) {
      box(x+mist()*23,y+j,width*(.45+mist()*.65),1,j<3?'#ffc5c21b':'#765caa25')
    }
  }
  function ridge(points,seed,fill,shine,shadow,fuzz) {
    const rand = stream(seed)
    let next=1
    for (let x=0;x<W;x++) {
      if(x>points[next][0])next++
      const [x1,y1] = points[next-1], [x2,y2] = points[next]
      const slope=(y2-y1)/(x2-x1)
      const dith = sin(x*.19)+1.7*sin(x*.064)+.55*sin(x*.61)+rand()*.6
      const y=round(y1+slope*(x-x1)+dith*fuzz)
      box(x,y,1,SEA-y,fill)
      if (slope < -.23) {
        const len = (1 + max(0,SEA-28-y)*(.20 + .18*sin(x*.65) + .14*sin(x*.23) + rand()*.16))
        box(x,y,1,len,shine)
        if (rand()<.45) box(x,y+len+rand()*9,1,rand()*6,shine)
      } else if(slope>.2) {
        const len=max(0,SEA-15-y)*(.36+.27*cos(x*.35)+.14*rand())
        box(x,y,1,len,shadow)
      }
    }
  }
  ridge([[0,144],[61,176],[102,150],[138,183],[162,178],[191,154],[199,159],[224,132],
    [240,153],[248,148],[267,172],[301,186],[338,172],[354,179],[391,133],[404,141],
    [423,124],[456,161],[482,172],[548,130],[600,151]],4,'#645088','#d69bae','#624a84',1.35)
  ridge([[0,158],[54,128],[78,150],[87,144],[124,166],[161,178],[190,184],[232,177],
    [257,194],[279,196],[335,185],[379,180],[401,154],[447,177],[478,145],
    [517,126],[531,138],[568,107],[600,127]],34,'#433e72','#9377a4','#353561',1.45)
  ridge([[0,130],[66,169],[117,177],[168,199],[215,202],[282,209],[324,204],[360,194],
    [425,188],[481,164],[525,169],[600,117]],54,'#2b315e','#615789','#242956',.9)
  const distant = stream(3798)
  for (let x=0;x<W;x++) {
    const y=206 - 33*max(0,1-x/171)-39*max(0,(x-379)/221)+2*sin(x/27)
    const top=y-(.25+distant()**2)*max(1,(208-y)*.38)
    box(x,top,1,SEA-top,'#202949')
    if(distant()>.93) box(x,y+2,1,1,'#ffd69a')
  }

  // Mirror the actual sky in the water with a perspective-dependent ripple.
  const sky=c.getImageData(0,0,W,SEA).data
  const water=c.createImageData(W,H-SEA)
  const rand=stream(298)
  for(let y=0;y<H-SEA;y++){
    let fine=0,offset=0
    for(let x=0;x<W;x++) {
      const t=y/(H-SEA), id=(y*W+x)*4
      if(rand()<.4-.28*t) { fine=rand();offset=rand()-.5 }
      const sx=round(max(0,min(W-1,x+offset*(9+31*t)+4*sin(y*1.2+x/42))))
      const sy=round(max(0,min(SEA-1,SEA-11-y*1.65+offset*(13+31*t))))
      const source=(sy*W+sx)*4, light=(1-t*.6)*(.34+fine*.6+.12*sin(.7*y+.03*x))
      const ripple=6*sin(x*.044+sin(y*1.52)*.8)+5*sin(y*.42)
      water.data[id]=13+sky[source]*light*.8+ripple*.33
      water.data[id+1]=20+sky[source+1]*light*.92+ripple
      water.data[id+2]=48+sky[source+2]*light*.96+ripple
      water.data[id+3]=255
    }
  }
  c.putImageData(water,0,SEA)
  for(let i=0;i<460;i++) {
    const x=rand()*W,y=SEA+rand()*100
    box(x,y,1+rand()*14,1,rand()>.5?'#87c6df27':'#1019454d')
  }
  for(let i=0;i<78;i++){
    const y=rand()*86, x=372+(rand()-.5)*(8+y*.8)
    box(x,SEA+y,rand()*12,1,'#ffe3bd59')
  }
  function pine(x,y,h,color,rng) {
    box(x,y-h,1,h,color)
    for(let j=1;j<h-2;j++){
      const w=j*(.12+.11*rng())*(.78-.22*sin(PI*j/(h/5)))
      box(x-w,y-h+j,w*2+1,1,color)
      if (rng()>.7) box(x+w,y-h+j+1,1,1,color)
    }
  }
  function islet(points,seed) {
    const r=stream(seed)
    poly(points,'#111936')
    const x0=points[0],xN=points.at(-2)
    for(let i=0;i<points.length-4;i+=2){
      const x=points[i],y=points[i+1],x2=points[i+2],y2=points[i+3]
      for(let j=x;j<x2;j++){
        const z=y+(j-x)*(y2-y)/(x2-x)
        const h=1+r()*3
        box(j,z-h+2,1,h+2,'#192344')
        if(r()>.38)box(j,z-h+1,1,1,'#565077')
      }
    }
    for(let i=0;i<34;i++) box(x0+r()*(xN-x0),points[1]+r()*6,r()*19,1,'#10193796')
  }
  islet([0,233,0,175,40,189,69,195,83,205,122,211,143,216,172,220,212,225,221,230],317)
  const trees=stream(883)
  for(let x=0; x<160; x+=2+trees()*6) {
    const y=round(186+x*.28)
    pine(x,y,max(4,(166-x)*(.04+trees()*.14)),'#121b3a',trees)
  }
  if(scene.sea.sailboat){
    const x=217,y=252
    box(x-1,y-31,1,36,'#211d38')
    box(x,y-30,1,29,'#e2c5a5')
    poly([x-3,y-28,x-3,y-3,x-19,y-5],'#ffc092')
    poly([x+2,y-23,x+15,y-4,x+2,y-4],'#ffe6ba')
    poly([x-20,y-2,x+20,y-2,x+14,y+3,x-15,y+3],'#101632')
    box(x-15,y-2,30,1,'#db7359')
    box(x-1,y-32,6,2,'#ff7f5d')
    for(let i=0;i<20;i++)box(x-14+rand()*20,y+4+rand()*20,2+rand()*10,1,rand()>.4?'#faaf734c':'#1319339c')
  }
  islet([353,269,366,260,382,257,391,247,413,242,421,224,430,222,440,203,451,197,
    470,196,480,199,513,197,539,189,552,180,576,174,600,154,600,269],933)
  poly([385,262,421,235,419,254,449,216,458,211,438,253,493,215,508,228,492,269,385,269],'#1e2447')
  poly([433,224,446,207,465,198,490,219,509,203,541,193,500,246,465,255,472,224,454,216],'#28294e')
  for(let i=0;i<96;i++){
    const x=398+rand()*192,y=215+rand()*51
    if(x<(450-(y-208)*1.2))continue
    box(x,y,1+rand()*12,1,rand()<.5?'#655c764a':'#0b163980')
  }
  for(let x=510;x<600;x+=3+trees()*8)pine(x,213-(x-510)*.45,20+trees()*(x-476)*.53,'#0e1937',trees)
  if(scene.shore.lighthouse) {
    const x=468
    c.globalCompositeOperation='lighter'
    const ray=c.createLinearGradient(190,0,470,0)
    ray.addColorStop(0,'#ffe88a00');ray.addColorStop(.65,'#ffd77418');ray.addColorStop(1,'#fff1a477')
    poly([x,109,157,64,164,147,x,113],ray)
    c.globalCompositeOperation='source-over'
    // Tower tapered in strips with a lit and a shaded face.
    for(let y=116;y<201;y++) {
      const r=round(8+(y-116)*.081)
      const stripe=y>=128&&y<141||y>=164&&y<178
      box(x-r,y,2*r,1,stripe?'#9c3d4c':'#777699')
      box(x-r,y,1.26*r,1,stripe?'#e45545':'#ffd4ac')
      box(x-r,y,3,1,stripe?'#fc8052':'#fff2d6')
      box(x+r-2,y,2,1,stripe?'#5c324c':'#444369')
    }
    for(const y of [128,151,170]) {
      box(x-4,y,4,7,'#353052')
      box(x-3,y+1,2,5,'#ffc36d')
    }
    box(x-5,189,7,11,'#372945')
    box(x-13,116,26,4,'#18203c');box(x-10,119,20,3,'#302c4b')
    box(x-8,103,16,13,'#271d3f');box(x-6,105,12,10,'#ffd76b')
    box(x-3,104,5,11,'#fff8bc');box(x-11,102,22,2,'#2c213f')
    poly([x-12,102,x,92,x+12,102],'#ee6248')
    poly([x+1,94,x+6,102,x+12,102],'#923650')
    box(x-1,87,2,7,'#151b32');box(x-1,87,2,2,'#ffc16a')
    box(x-13,111,26,1,'#463452')
    for(let i=-12;i<13;i+=4)box(x+i,111,1,5,'#211f3a')
    c.globalCompositeOperation='lighter'
    bloom(x,110,37,'#ff96345e');bloom(x,110,14,'#ffe48d9e')
    c.globalCompositeOperation='source-over'
    // Keeper's house.
    box(485,184,32,17,'#a76c68');box(485,185,14,16,'#ffdaac')
    poly([480,185,492,173,511,173,522,185],'#bc414b')
    poly([480,185,492,173,502,185],'#f9744b')
    box(504,169,4,8,'#3a2844')
    for(const a of [488,501,510]) {box(a,190,5,6,'#41273a');box(a+1,191,3,4,'#ffcd55')}
    bloom(495,195,23,'#ffc04033')
    for(let j=0;j<16;j++)box(443+rand()*52,270+rand()*35,rand()*11,1,'#ffa65255')
  }
  for(let i=0;i<27;i++){
    const x=522+trees()*81
    pine(x,266-(x-520)*.23,19+trees()*(x-512)*.87,'#0c142e',trees)
  }
  poly([409,310,462,300,471,288,525,276,540,255,600,236,600,310],'#0b112b')
  poly([0,236,46,246,54,260,98,271,106,287,183,310,0,310],'#0b132c')
  for (const [x,y,h] of [[2,270,136],[23,270,118],[49,281,84],[67,287,78],[89,298,52],[122,303,31],
    [581,288,128],[598,276,161],[553,289,92],[530,295,64],[502,308,38]]) pine(x,y,h,'#080f24',trees)
  return canvas
}
