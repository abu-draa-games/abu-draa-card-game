"use strict";
/* لعبة ورق عزبة أبو دراع الفرعونية — سيرفر أونلاين (غرف بالكود)
   عزبة أبو دراع لإنتاج الألعاب
   نفس قواعد وكروت النسخة الأصلية: 37 كارت فرعوني أصلي، تضحيات،
   اندماج، طقوس، آلهة أسطورية، سحر وفخاخ، مجموعات جاهزة. */
const http = require("http");
const fs = require("fs");
const path = require("path");
const { WebSocketServer } = require("ws");

const PORT = process.env.PORT || 3000;
const INDEX = path.join(__dirname, "public", "index.html");

/* ===== الكروت السبعة والثلاثون (نفس الأصلية بالظبط) ===== */
function _mon(name,level,atk,def,rarity,effect,extra){
  return Object.assign({name,kind:"monster",level,atk,def,rarity,
    rarityClass:rarity.indexOf("أسطوري")>=0?"legendary":rarity.indexOf("نادر")>=0?"rare":"common",
    effect},extra||{});
}
function _spell(name,rarity,effect,continuous){
  return {name,kind:continuous?"boost":"spell",level:0,atk:null,def:0,rarity,
    rarityClass:rarity.indexOf("نادر")>=0?"rare":"common",effect};
}
function _trap(name,rarity,effect){
  return {name,kind:"trap",level:0,atk:null,def:0,rarity,
    rarityClass:rarity.indexOf("نادر")>=0?"rare":"common",effect};
}
const TYPES = {
  chick:_mon("فرخ صقر المعبد",1,400,600,"عادي","draw1"),
  frog:_mon("ضفدع النيل الصغير",1,500,500,"عادي","burn200"),
  scarab:_mon("جعران الشمس المقدس",2,800,1200,"عادي","draw1"),
  cat:_mon("قطة باستت الحارسة",2,900,900,"عادي","heal300"),
  cobra:_mon("كوبرا النيل الملكية",3,1300,900,"عادي","burn300"),
  jackal:_mon("ابن آوى مقابر الملوك",3,1400,1000,"عادي",null),
  ibis:_mon("طائر تحوت الحكيم",3,1200,1400,"عادي","draw1"),
  scorpion:_mon("عقرب الصحراء السوداء",3,1500,700,"عادي","burn400"),
  priest:_mon("كاهن معبد الشمس",3,1100,1600,"عادي","heal500"),
  falcon:_mon("صقر الشمس الذهبي",4,1700,1200,"عادي",null),
  warrior:_mon("محارب الرمال الأزلي",4,1800,1300,"عادي",null),
  archer:_mon("رامي سهام الفجر",4,1650,1100,"عادي","burn300"),
  mummy:_mon("مومياء الملك المنسي",4,1600,1800,"عادي","mummy"),
  guard:_mon("حارسة عرش الملكة",4,1750,1750,"عادي","guardBoost"),
  sphinx:_mon("أبو الهول الحارس",5,2000,2400,"نادر ★",null),
  croc:_mon("تمساح النيل الجبار",5,2100,1600,"نادر ★","crocBite"),
  hippo:_mon("فرس النيل الغاضب",5,1900,2100,"عادي",null),
  lion:_mon("أسد سخمت المحارب",6,2400,1800,"نادر ★",null),
  golem:_mon("عملاق الحجر الجيري",6,2200,2800,"نادر ★",null),
  phoenix:_mon("عنقاء النيل الملتهبة",7,2600,2000,"نادر ★","phoenix"),
  dragon:_mon("تنين الرمال الذهبي",7,2800,2200,"نادر ★",null),
  serpent:_mon("ثعبان الظلام الأزلي",8,3000,2500,"نادر ★","destroyAll"),
  fusionSphinx:_mon("أبو الهول التنيني المندمج",8,3100,2700,"اندماج نادر ★","burn500",{special:"fusion"}),
  ritualKing:_mon("ملك المقبرة الأزلي",8,2900,2900,"طقوس نادر ★","revive",{special:"ritual"}),
  raizar:_mon("رعزار، إله الشمس الأزلي",8,3500,3000,"أسطوري ★★★","godSun",{god:true}),
  anubikar:_mon("أنوبيكار، إله المقابر",8,3200,2800,"أسطوري ★★★","revive",{god:true}),
  sekhmator:_mon("سخماتور، إلهة الحرب",8,3300,2400,"أسطوري ★★★","burn800",{god:true}),
  sunBlessing:_spell("بركة الشمس الذهبية","عادي","heal1000"),
  eyeTruth:_spell("عين الحقيقة الفرعونية","عادي","draw2"),
  nileFlood:_spell("فيضان النيل العظيم","نادر ★","destroyOpp"),
  ankhLife:_spell("مفتاح الحياة الأبدية","نادر ★","revive"),
  goldenSword:_spell("سيف الفرعون الذهبي","عادي","boost700",true),
  scarabShield:_spell("درع الجعران المقدس","عادي","boost500heal",true),
  pyramidPower:_spell("هرم القوة الأزلية","نادر ★","boostAll300",true),
  mirrorTrap:_trap("مرآة المقبرة الملعونة","نادر ★","mirror"),
  sandTrap:_trap("فخ الرمال المتحركة","عادي","sand"),
  curseTrap:_trap("لعنة الفرعون الأخير","نادر ★","curse")
};
const CHARS = {
  ramses:"رمسيس رايزن", thutmose:"تحتمس ريو", khufu:"خوفو زان",
  imhotep:"أمنحتب سين", hatshepsut:"حتشبسوت يونا", cleopatra:"كليوباترا لينا"
};
const MAIN = ["ramses","thutmose","khufu","imhotep"];
const DECKS = {
  sun:{name:"مجموعة إله الشمس 𓋹",
    counts:{scarab:2,chick:1,cobra:2,jackal:2,falcon:3,warrior:3,archer:2,priest:2,cat:2,ibis:2,hippo:1,mummy:1,guard:1,scorpion:1,sphinx:1,croc:1,lion:1,dragon:1,golem:1,sunBlessing:2,eyeTruth:1,goldenSword:1,scarabShield:1,pyramidPower:1,mirrorTrap:1,sandTrap:1,raizar:1,fusionSphinx:1}},
  tomb:{name:"مجموعة مقابر الملوك",
    counts:{jackal:3,mummy:3,scorpion:2,cobra:2,priest:2,cat:1,frog:1,ibis:1,warrior:2,falcon:2,scarab:2,archer:1,guard:1,sphinx:1,golem:1,hippo:1,croc:1,lion:1,serpent:1,ankhLife:2,curseTrap:1,mirrorTrap:1,sandTrap:1,nileFlood:1,eyeTruth:1,sunBlessing:1,scarabShield:1,anubikar:1,ritualKing:1}},
  war:{name:"مجموعة سخمت الحربية",
    counts:{warrior:3,lion:2,archer:3,guard:2,falcon:2,cobra:2,scorpion:2,jackal:1,ibis:2,mummy:1,priest:1,cat:1,scarab:1,chick:1,croc:1,hippo:1,sphinx:1,dragon:1,phoenix:1,goldenSword:2,scarabShield:1,pyramidPower:1,nileFlood:1,mirrorTrap:1,curseTrap:1,eyeTruth:1,sunBlessing:1,sekhmator:1,fusionSphinx:1}},
  nile:{name:"مجموعة نيل الخلود",
    counts:{croc:2,hippo:2,cobra:3,cat:2,frog:1,ibis:3,falcon:2,priest:2,scarab:2,warrior:2,jackal:1,mummy:1,archer:1,guard:1,sphinx:1,phoenix:1,dragon:1,nileFlood:2,ankhLife:1,eyeTruth:2,sunBlessing:2,scarabShield:1,sandTrap:1,curseTrap:1,anubikar:1,ritualKing:1}}
};

const sleep = ms => new Promise(r=>setTimeout(r,ms));
const rand = a => a[Math.floor(Math.random()*a.length)];
function shuffle(a){for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
const effAtk = c => { const t=TYPES[c.type]; return t.atk===null?null:t.atk+(c.boost||0); };
const battleVal = c => { const t=TYPES[c.type]; return t.atk===null?t.def:effAtk(c); };
const fieldCards = p => p.field.filter(Boolean);
const freeSlot = p => { const s=[1,0,2].find(i=>!p.field[i]); return s===undefined?-1:s; };
const tributeCount = t => (t.kind!=="monster"||t.special)?0:(t.level>=7?2:t.level>=5?1:0);

/* مجموعات 40 ورقة؛ الآلهة والاندماج والطقوس والمستوى 7-8 مدفونة
   عشان ما تظهرش في أول السحبات — النادر نادر فعلاً */
function buildDeck(deckKey){
  const counts = DECKS[deckKey] ? DECKS[deckKey].counts : DECKS.sun.counts;
  const d=[];
  Object.keys(counts).forEach(t=>{ for(let i=0;i<counts[t];i++) d.push(t); });
  shuffle(d);
  const isBig = t => { const tp=TYPES[t]; return tp && (tp.god||tp.special||tp.level>=7); };
  for(let i=0;i<Math.min(9,d.length);i++){
    if(isBig(d[i])){
      let swapAt=-1;
      for(let k=d.length-1;k>=9;k--) if(!isBig(d[k])){ swapAt=k; break; }
      if(swapAt>=0){ const tmp=d[i]; d[i]=d[swapAt]; d[swapAt]=tmp; }
    }
  }
  return d;
}
function openingHand(deck){
  const hand=[];
  const lowPrefs=["scarab","cat","falcon","warrior","priest","ibis","cobra","jackal","archer","mummy","guard","scorpion"];
  const spellPrefs=["sunBlessing","eyeTruth","goldenSword","scarabShield","ankhLife","sandTrap"];
  let picked=0;
  for(const t of lowPrefs){ if(picked>=3) break;
    const at=deck.indexOf(t);
    if(at>=0){ deck.splice(at,1); hand.push(mkCard(t)); picked++; } }
  for(const t of spellPrefs){
    const at=deck.indexOf(t);
    if(at>=0){ deck.splice(at,1); hand.push(mkCard(t)); break; } }
  while(hand.length<4&&deck.length) hand.push(mkCard(deck.shift()));
  return shuffle(hand);
}

const rooms = new Map();
let uidSeq = 1;
const mkCard = type => ({uid:uidSeq++,type,attacked:false,boost:0,comboDone:false});

function roomCode(){
  const chars="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let c; do{ c=Array.from({length:4},()=>chars[Math.floor(Math.random()*chars.length)]).join(""); }while(rooms.has(c));
  return c;
}
function send(ws,obj){ if(ws&&ws.readyState===1) ws.send(JSON.stringify(obj)); }

function publicState(room, forSeat){
  const g=room.game;
  return {
    type:"state", code:room.code, started:room.started, host:room.hostSeat,
    count:room.count, you:forSeat,
    lobby: room.seats.map(s=>({name:s.name,char:s.char,deck:s.deck||"sun",ai:s.ai,connected:s.connected})),
    game: g ? {
      turn:g.turn, round:g.round, summoned:g.summoned, busy:!!g.busy, gameOver:g.gameOver,
      winner:g.winner, msg:g.msg, prison:g.prison,
      players:g.players.map((p,i)=>({
        seat:i, name:p.name, char:p.char, deck:p.deckKey, ai:p.ai, lp:p.lp, alive:p.alive,
        handCount:p.hand.length,
        hand: i===forSeat ? p.hand : null,
        field:p.field, splashed:!!p.splashed
      }))
    } : null
  };
}
function broadcast(room){
  room.seats.forEach((s,i)=>{ if(s.ws) send(s.ws, publicState(room,i)); });
}
function say(room,t){ if(room.game) room.game.msg=t; broadcast(room); }

/* ---------- prompts (اختيارات التأثيرات والتضحيات) ---------- */
let promptSeq=1;
function ask(room, seat, prompt){
  const s=room.seats[seat];
  if(!s || s.ai || !s.ws) return Promise.resolve(null);
  const id=promptSeq++;
  return new Promise(res=>{
    s.pendingPrompt={id,res};
    send(s.ws,{type:"prompt",id,prompt});
    setTimeout(()=>{ if(s.pendingPrompt&&s.pendingPrompt.id===id){s.pendingPrompt=null;res(null);} },60000);
  });
}

/* ---------- قواعد اللعبة (نفس الأصلية) ---------- */
function aliveOpponents(g,p){ return g.players.filter(q=>q.alive&&q.seat!==p.seat); }

async function eliminate(room,p){
  if(!p.alive) return;
  const g=room.game;
  p.alive=false; p.lp=0;
  say(room, p.name+" نقاط حياته خلصت وخرج من المبارزة! كروته راحت مقبرة الفراعنة.");
  await sleep(500);
  p.field.forEach((c,s)=>{ if(c){ g.prison.push({uid:c.uid,type:c.type,owner:p.seat}); p.field[s]=null; } });
  p.hand.forEach(c=>g.prison.push({uid:c.uid,type:c.type,owner:p.seat}));
  p.hand=[]; broadcast(room);
  checkEnd(room);
}
function checkEnd(room){
  const g=room.game;
  const alive=g.players.filter(p=>p.alive);
  if(alive.length<=1 && !g.gameOver){
    g.gameOver=true; g.winner=alive.length?alive[0].seat:null;
    say(room, alive.length? alive[0].name+" كسب المبارزة! آخر مبارز واقف في المعبد!" : "المبارزة خلصت تعادل!");
  }
}
async function damage(room,p,amount){
  if(!p.alive||amount<=0) return;
  p.lp-=amount; broadcast(room); await sleep(450);
  if(p.lp<=0) await eliminate(room,p);
}
async function heal(room,p,amount){
  if(!p.alive||amount<=0) return; p.lp+=amount; broadcast(room); await sleep(450);
}
async function destroyMany(room,owner,slots){
  const g=room.game, entries=[];
  slots.forEach(s=>{ const c=owner.field[s]; if(c){ owner.field[s]=null;
    const e={uid:c.uid,type:c.type,owner:owner.seat}; g.prison.push(e); entries.push(e); } });
  if(entries.length){ broadcast(room); await sleep(500); }
  return entries;
}
async function giveBoost(room,owner,card,amount,why){
  if(!card||TYPES[card.type].atk===null) return;
  card.boost=(card.boost||0)+amount;
  say(room, why+" «"+TYPES[card.type].name+"» بتاع "+owner.name+" بقى ATK "+effAtk(card)+"!");
  await sleep(600);
}
function drawCard(room,p){
  const g=room.game;
  if(!p.deck.length){
    const mine=g.prison.filter(e=>e.owner===p.seat);
    if(!mine.length) return null;
    g.prison=g.prison.filter(e=>e.owner!==p.seat);
    const recycled=mine.map(e=>e.type);
    const rares=recycled.filter(t=>TYPES[t]&&TYPES[t].rarityClass!=="common").length;
    for(let k=0;k<rares*4;k++) recycled.push("scarab");
    p.deck=shuffle(recycled);
    say(room,p.name+" خلّص ورقه، فخلط كروته اللي في المقبرة ورجعها تاني!");
  }
  const card=mkCard(p.deck.shift());
  p.hand.push(card);
  broadcast(room);
  return card;
}

/* ---------- الاستدعاء والتضحيات ---------- */
function canSummonInfo(p,card){
  const t=TYPES[card.type];
  if(t.kind==="spell") return {ok:true,why:""};
  const fieldMonsters=p.field.filter(c=>c&&TYPES[c.type].kind==="monster");
  if(t.special==="fusion"){
    const mats=p.hand.filter(c=>c.uid!==card.uid&&TYPES[c.type].kind==="monster");
    if(mats.length<2) return {ok:false,why:"الاندماج يحتاج وحشين آخرين في إيدك ترسلهم للمقبرة."};
    if(freeSlot(p)<0) return {ok:false,why:"ميدانك مليان (3 كروت)، فضّي مكان الأول."};
    return {ok:true,why:""};
  }
  if(t.special==="ritual"){
    const pool=p.hand.filter(c=>c.uid!==card.uid&&TYPES[c.type].kind==="monster").concat(fieldMonsters);
    const total=pool.reduce((a,c)=>a+TYPES[c.type].level,0);
    if(total<8) return {ok:false,why:"الطقوس تحتاج وحوشاً مجموع مستوياتها 8+ (عندك "+total+")."};
    return {ok:true,why:""};
  }
  const need=tributeCount(t);
  if(need>0){
    if(fieldMonsters.length<need)
      return {ok:false,why:"وحش مستوى "+t.level+" يحتاج تضحية بـ"+need+" وحش من ميدانك (عندك "+fieldMonsters.length+")."};
    return {ok:true,why:""};
  }
  if(freeSlot(p)<0) return {ok:false,why:"ميدانك مليان (3 كروت)، فضّي مكان الأول."};
  return {ok:true,why:""};
}
async function resolveTributes(room,p,card){
  const g=room.game, t=TYPES[card.type];
  if(t.special==="fusion"){
    for(let n=0;n<2;n++){
      const mats=p.hand.filter(c=>TYPES[c.type].kind==="monster");
      if(!mats.length) return false;
      let pick;
      if(p.ai) pick=mats.slice().sort((a,b)=>battleVal(a)-battleVal(b))[0];
      else {
        const v=await ask(room,p.seat,{kind:"handPick",
          title:"الاندماج: اختر وحشاً من إيدك يذهب للمقبرة ("+(n+1)+"/2)",
          options:mats.map(c=>({uid:c.uid,type:c.type,zone:"hand"}))});
        pick=mats.find(c=>c.uid===v)||mats[0];
      }
      p.hand.splice(p.hand.indexOf(pick),1);
      g.prison.push({uid:pick.uid,type:pick.type,owner:p.seat});
      say(room,"«"+TYPES[pick.type].name+"» ذهب للمقبرة من أجل الاندماج!");
      await sleep(450);
    }
    return true;
  }
  if(t.special==="ritual"){
    let total=0;
    while(total<8){
      const handMats=p.hand.filter(c=>TYPES[c.type].kind==="monster");
      const fieldMats=p.field.map((c,s)=>({c,s})).filter(x=>x.c&&TYPES[x.c.type].kind==="monster");
      const pool=handMats.map(c=>({card:c,slot:-1})).concat(fieldMats.map(x=>({card:x.c,slot:x.s})));
      if(!pool.length) return false;
      let pick;
      if(p.ai) pick=pool.slice().sort((a,b)=>TYPES[a.card.type].level-TYPES[b.card.type].level)[0];
      else {
        const v=await ask(room,p.seat,{kind:"handPick",
          title:"الطقوس: اختر تضحية (المجموع "+total+"/8)",
          options:pool.map(x=>({uid:x.card.uid,type:x.card.type,zone:x.slot>=0?"field":"hand"}))});
        pick=pool.find(x=>x.card.uid===v)||pool[0];
      }
      total+=TYPES[pick.card.type].level;
      say(room,"ضحّى "+p.name+" بـ«"+TYPES[pick.card.type].name+"» (★"+TYPES[pick.card.type].level+")… المجموع "+total+"/8");
      if(pick.slot>=0) await destroyMany(room,p,[pick.slot]);
      else {
        p.hand.splice(p.hand.indexOf(pick.card),1);
        g.prison.push({uid:pick.card.uid,type:pick.card.type,owner:p.seat});
        broadcast(room); await sleep(450);
      }
    }
    return true;
  }
  const need=tributeCount(t);
  for(let n=0;n<need;n++){
    const mats=p.field.map((c,s)=>({c,s})).filter(x=>x.c&&TYPES[x.c.type].kind==="monster");
    if(!mats.length) return false;
    let pick;
    if(p.ai) pick=mats.slice().sort((a,b)=>battleVal(a.c)-battleVal(b.c))[0];
    else {
      const v=await ask(room,p.seat,{kind:"ownCard",
        title:"اختر وحشاً من ميدانك تضحي به ("+(n+1)+"/"+need+")",
        options:mats.map(x=>x.c.uid)});
      pick=mats.find(x=>x.c.uid===v)||mats[0];
    }
    say(room,p.name+" ضحّى بـ«"+TYPES[pick.c.type].name+"»!");
    await destroyMany(room,p,[pick.s]);
  }
  return true;
}

/* ---------- التأثيرات ---------- */
async function pickOpponent(room,p,title,verb,filter){
  const g=room.game;
  let opps=aliveOpponents(g,p);
  if(filter) opps=opps.filter(filter);
  if(!opps.length) return null;
  if(p.ai) return opps.slice().sort((a,b)=>b.lp-a.lp)[0];
  if(opps.length===1) return opps[0];
  const v=await ask(room,p.seat,{kind:"player",title,verb,options:opps.map(o=>o.seat)});
  return (g.players[v]&&g.players[v].alive&&opps.includes(g.players[v]))?g.players[v]:opps[0];
}
async function burnOpponent(room,p,amount,label){
  const target=await pickOpponent(room,p,label+" يصيب مين؟","يصيبه بـ"+amount+" ضرر");
  if(!target||!target.alive) return;
  say(room,label+" أصاب "+target.name+" بـ"+amount+" ضرر!");
  await sleep(450);
  await damage(room,target,amount);
}
async function reviveFromPrison(room,p,label){
  const g=room.game;
  const choices=g.prison.filter(e=>TYPES[e.type]&&TYPES[e.type].kind==="monster");
  if(!choices.length||freeSlot(p)<0){
    say(room,label+"… لكن المقبرة لا تحمل وحشاً يمكن إحياؤه الآن.");
    await sleep(600); return [];
  }
  let pickUid;
  if(p.ai) pickUid=choices.slice().sort((a,b)=>TYPES[b.type].atk-TYPES[a.type].atk)[0].uid;
  else pickUid=await ask(room,p.seat,{kind:"prison",title:label+" — أحيِ وحشاً من مقبرة الفراعنة",options:choices.map(e=>e.uid)});
  if(pickUid===null||pickUid===undefined) return [];
  const k=g.prison.findIndex(e=>e.uid===pickUid);
  if(k<0) return [];
  const picked=g.prison.splice(k,1)[0];
  say(room,p.name+" أحيا «"+TYPES[picked.type].name+"» من مقبرة الفراعنة!");
  broadcast(room); await sleep(450);
  return await summonToField(room,p,mkCard(picked.type));
}
async function triggerEffect(room,p,card){
  const g=room.game;
  if(g.chain>12||g.gameOver) return [];
  const t=TYPES[card.type], eff=t.effect;
  if(!eff||eff==="mummy"||eff==="phoenix"||t.kind==="trap") return [];
  g.chain++;
  if(eff==="draw1"||eff==="draw2"){
    const n=eff==="draw2"?2:1;
    say(room,"«"+t.name+"» منح "+p.name+" "+(n===2?"ورقتين":"ورقة")+" إضافية!");
    await sleep(450);
    for(let i=0;i<n;i++) drawCard(room,p);
    return [];
  }
  if(eff==="heal300"||eff==="heal500"||eff==="heal1000"){
    const amt=eff==="heal300"?300:eff==="heal500"?500:1000;
    say(room,"«"+t.name+"» شفى "+p.name+" بـ"+amt+" نقطة حياة!");
    await sleep(450);
    await heal(room,p,amt);
    return [];
  }
  if(eff==="burn200"||eff==="burn300"||eff==="burn400"||eff==="burn500"||eff==="burn800"){
    await burnOpponent(room,p,Number(eff.slice(4)),"«"+t.name+"»");
    return [];
  }
  if(eff==="guardBoost"||eff==="boost700"||eff==="boost500heal"){
    const amt=eff==="guardBoost"?300:eff==="boost700"?700:500;
    const own=p.field.filter(c=>c&&c.uid!==card.uid&&TYPES[c.type].kind==="monster");
    const pool=eff==="guardBoost"?own:p.field.filter(c=>c&&TYPES[c.type].kind==="monster");
    if(pool.length){
      let target;
      if(p.ai) target=pool.slice().sort((a,b)=>battleVal(b)-battleVal(a))[0];
      else if(pool.length===1) target=pool[0];
      else {
        const v=await ask(room,p.seat,{kind:"ownCard",title:"«"+t.name+"» يقوّي مين؟ (+"+amt+" ATK)",options:pool.map(c=>c.uid)});
        target=pool.find(c=>c.uid===v)||pool[0];
      }
      await giveBoost(room,p,target,amt,"«"+t.name+"» قوّى بـ"+amt+":");
    } else {
      say(room,"«"+t.name+"» لم يجد وحشاً يقوّيه في ميدان "+p.name+".");
      await sleep(600);
    }
    if(eff==="boost500heal") await heal(room,p,300);
    return [];
  }
  if(eff==="boostAll300"){
    const own=p.field.filter(c=>c&&TYPES[c.type].kind==="monster");
    if(!own.length){ say(room,"هرم القوة لم يجد وحوشاً يقوّيها بعد."); await sleep(600); return []; }
    own.forEach(c=>{ c.boost=(c.boost||0)+300; });
    say(room,"هرم القوة الأزلية قوّى كل وحوش "+p.name+" بـ300 ATK!");
    await sleep(700);
    return [];
  }
  if(eff==="crocBite"){
    const targets=[];
    aliveOpponents(g,p).forEach(o=>o.field.forEach((c,s)=>{
      if(c&&TYPES[c.type].kind==="monster") targets.push({o,s,c});
    }));
    if(!targets.length){ say(room,"تمساح النيل لم يجد فريسة في ميدان الخصوم."); await sleep(600); return []; }
    targets.sort((a,b)=>battleVal(a.c)-battleVal(b.c));
    const victim=targets[0];
    say(room,"تمساح النيل افترس «"+TYPES[victim.c.type].name+"» بتاع "+victim.o.name+"!");
    await sleep(450);
    return await destroyMany(room,victim.o,[victim.s]);
  }
  if(eff==="destroyOpp"){
    const targets=[];
    aliveOpponents(g,p).forEach(o=>o.field.forEach((c,s)=>{
      if(c&&TYPES[c.type].kind==="monster") targets.push({o,s,c});
    }));
    if(!targets.length){ say(room,"فيضان النيل مرّ ولم يجد وحشاً يغرقه."); await sleep(600); return []; }
    let pick;
    if(p.ai) pick=targets.slice().sort((a,b)=>battleVal(b.c)-battleVal(a.c))[0];
    else {
      const v=await ask(room,p.seat,{kind:"tableCard",title:"فيضان النيل يدمر وحش مين؟",options:targets.map(x=>x.c.uid)});
      pick=targets.find(x=>x.c.uid===v)||targets[0];
    }
    say(room,"فيضان النيل أغرق «"+TYPES[pick.c.type].name+"» بتاع "+pick.o.name+"!");
    await sleep(450);
    return await destroyMany(room,pick.o,[pick.s]);
  }
  if(eff==="destroyAll"||eff==="godSun"){
    const target=await pickOpponent(room,p,"«"+t.name+"» يدمر وحوش مين؟","يدمر كل وحوشه",
      o=>o.field.some(c=>c&&TYPES[c.type].kind==="monster"))
      || await pickOpponent(room,p,"«"+t.name+"» يستهدف مين؟","يستهدفه");
    if(!target||!target.alive) return [];
    if(t.god){ say(room,"«"+t.name+"» نزل إلى ساحة المبارزة!"); await sleep(900); }
    const slots=target.field.map((c,s)=>c&&TYPES[c.type].kind==="monster"?s:-1).filter(s=>s>=0);
    let entries=[];
    if(slots.length){
      say(room,"«"+t.name+"» دمّر كل وحوش "+target.name+"!");
      entries=await destroyMany(room,target,slots);
    } else {
      say(room,target.name+" لا وحوش في ميدانه… لكن الغضب قادم!");
      await sleep(550);
    }
    if(eff==="godSun") await damage(room,target,1000);
    return entries;
  }
  if(eff==="revive"){
    if(t.god){ say(room,"«"+t.name+"» نزل إلى ساحة المبارزة!"); await sleep(900); }
    return await reviveFromPrison(room,p,"«"+t.name+"»");
  }
  if(t.god){ say(room,"«"+t.name+"» نزل إلى ساحة المبارزة!"); await sleep(900); }
  return [];
}

/* ---------- الفخاخ ---------- */
async function fireTrap(room,owner,slot,label){
  const trap=owner.field[slot];
  if(!trap) return;
  say(room,label+" انطلق فخ «"+TYPES[trap.type].name+"» بتاع "+owner.name+"!");
  await sleep(700);
  await destroyMany(room,owner,[slot]);
}
async function checkAttackTraps(room,attackerP,card,targetP,targetSlot){
  for(let s=0;s<3;s++){
    const c=targetP.field[s];
    if(!c||TYPES[c.type].kind!=="trap") continue;
    if(c.type==="mirrorTrap"&&!TYPES[card.type].god){
      await fireTrap(room,targetP,s,"انعكس الهجوم!");
      const aSlot=attackerP.field.indexOf(card);
      let entries=[];
      if(aSlot>=0) entries=await destroyMany(room,attackerP,[aSlot]);
      await processDestroyTriggers(room,entries);
      return true;
    }
    if(c.type==="curseTrap"&&targetSlot===null){
      await fireTrap(room,targetP,s,"لعنة الفرعون!");
      await damage(room,attackerP,800);
      return true;
    }
  }
  return false;
}
async function checkSummonTrap(room,p,card){
  const g=room.game;
  if(TYPES[card.type].kind!=="monster"||TYPES[card.type].god) return [];
  for(const o of aliveOpponents(g,p)){
    for(let s=0;s<3;s++){
      const c=o.field[s];
      if(c&&c.type==="sandTrap"){
        await fireTrap(room,o,s,"الرمال تحركت!");
        const slot=p.field.indexOf(card);
        if(slot>=0) return await destroyMany(room,p,[slot]);
        return [];
      }
    }
  }
  return [];
}

/* ---------- الاستدعاء والهجوم ---------- */
async function summonToField(room,p,card){
  const g=room.game, t=TYPES[card.type];
  if(t.kind==="spell"){
    say(room,p.name+" لعب ورقة السحر «"+t.name+"»!");
    await sleep(550);
    const entries=await triggerEffect(room,p,card);
    g.prison.push({uid:card.uid,type:card.type,owner:p.seat});
    broadcast(room);
    return entries;
  }
  const slot=freeSlot(p);
  if(slot<0) return [];
  p.field[slot]=card; card.attacked=false;
  say(room,p.name+(t.kind==="trap"?" نصب فخاً في منطقة السحر!":
    t.kind==="boost"?" فعّل «"+t.name+"» في منطقة السحر!":
    " استدعى «"+t.name+"» في منطقة الوحوش!"));
  await sleep(650);
  let entries=await triggerEffect(room,p,card);
  const trapEntries=await checkSummonTrap(room,p,card);
  entries=entries.concat(trapEntries);
  return entries;
}
async function summonFromHand(room,p,idx){
  const card=p.hand.splice(idx,1)[0];
  if(!card) return false;
  broadcast(room);
  const ok=await resolveTributes(room,p,card);
  if(!ok){ p.hand.push(card); broadcast(room); return false; }
  const entries=await summonToField(room,p,card);
  await processDestroyTriggers(room,entries);
  return true;
}
async function processDestroyTriggers(room,entries){
  const g=room.game;
  const queue=(entries||[]).filter(e=>e.type==="mummy"||e.type==="phoenix");
  while(queue.length&&!g.gameOver){
    const entry=queue.shift();
    const owner=g.players[entry.owner];
    if(!owner.alive) continue;
    if(entry.type==="phoenix"){
      const k=g.prison.findIndex(e=>e.uid===entry.uid);
      if(k<0) continue;
      g.prison.splice(k,1);
      owner.hand.push(mkCard("phoenix"));
      say(room,"عنقاء النيل عادت من رمادها إلى إيد "+owner.name+"!");
      await sleep(700);
      continue;
    }
    if(!g.prison.some(e=>e.uid===entry.uid)) continue;
    say(room,"مومياء الملك المنسي تفتح باب المقبرة…");
    await sleep(650);
    const more=await reviveFromPrison(room,owner,"المومياء");
    more.filter(e=>e.type==="mummy"||e.type==="phoenix").forEach(e=>queue.push(e));
  }
}
async function doAttack(room,attackerP,slot,targetP,targetSlot){
  const g=room.game;
  const card=attackerP.field[slot];
  if(!card||!targetP.alive) return;
  card.attacked=true;
  say(room,"«"+TYPES[card.type].name+"» بتاع "+attackerP.name+" بيهاجم "+targetP.name+"!");
  await sleep(550);
  if(await checkAttackTraps(room,attackerP,card,targetP,targetSlot)){ broadcast(room); return; }
  if(!attackerP.field[slot]){ broadcast(room); return; }
  const aType=TYPES[card.type];
  if(aType.atk===null){ broadcast(room); return; }
  if(targetSlot===null||targetSlot===undefined){
    say(room,"«"+aType.name+"» ضرب "+targetP.name+" على طول في نقاط حياته!");
    await sleep(350);
    await damage(room,targetP,effAtk(card));
    broadcast(room);
    return;
  }
  const tCard=targetP.field[targetSlot];
  if(!tCard){ broadcast(room); return; }
  const bType=TYPES[tCard.type];
  const aVal=effAtk(card), bVal=battleVal(tCard);
  let entries=[];
  if(aVal>bVal){
    say(room,"«"+aType.name+"» كسب «"+bType.name+"» وبعته مقبرة الفراعنة!");
    entries=await destroyMany(room,targetP,[targetSlot]);
    await damage(room,targetP,aVal-bVal);
  } else if(aVal<bVal){
    say(room,"«"+bType.name+"» أقوى! «"+aType.name+"» راح مقبرة الفراعنة.");
    entries=await destroyMany(room,attackerP,[slot]);
    await damage(room,attackerP,bVal-aVal);
  } else if(TYPES[card.type].god||TYPES[tCard.type].god){
    say(room,"قوة إلهية لا تُكسر… التعادل لا يدمر الآلهة الأسطورية!");
    await sleep(750);
  } else {
    say(room,"القوة متعادلة! الكارتين راحوا مقبرة الفراعنة سوا.");
    const e1=await destroyMany(room,targetP,[targetSlot]);
    const e2=await destroyMany(room,attackerP,[slot]);
    entries=e1.concat(e2);
  }
  broadcast(room);
  await processDestroyTriggers(room,entries);
}

/* ---------- AI ---------- */
function aiChooseSummon(room,p){
  const g=room.game;
  if(!p.hand.length) return null;
  const opps=aliveOpponents(g,p);
  const oppMonsters=opps.some(o=>o.field.some(c=>c&&TYPES[c.type].kind==="monster"));
  const oppFieldCount=Math.max.apply(null,opps.map(o=>fieldCards(o).length).concat([0]));
  let best=null,bestScore=-1;
  p.hand.forEach((c,i)=>{
    const t=TYPES[c.type];
    if(!canSummonInfo(p,c).ok) return;
    let score=0;
    if(t.god) score=10000+(oppFieldCount>=2||g.round>=4?2000:-3000);
    else if(t.special) score=6000+t.atk/10;
    else if(t.kind==="monster") score=1000+t.atk+(t.effect?250:0)-tributeCount(t)*700;
    else if(t.kind==="trap") score=1500;
    else if(t.kind==="boost") score=p.field.some(x=>x&&TYPES[x.type].kind==="monster")?2200:300;
    else if(t.effect==="destroyOpp") score=oppMonsters?5200:-1;
    else if(t.effect==="revive") score=g.prison.some(e=>TYPES[e.type].kind==="monster")&&freeSlot(p)>=0?4800:-1;
    else if(t.effect==="heal1000") score=p.lp<=5000?2600:900;
    else if(t.effect==="draw2") score=2400;
    else score=1200;
    if(score>bestScore){ bestScore=score; best=i; }
  });
  return bestScore<0?null:best;
}
async function aiTurn(room,p){
  const g=room.game;
  if(!p.alive||g.gameOver) return;
  await sleep(650);
  const idx=aiChooseSummon(room,p);
  if(idx!==null&&idx!==undefined){
    g.summoned=true; broadcast(room);
    await summonFromHand(room,p,idx);
  }
  await sleep(380);
  if(p.turns>1){
    for(let slot=0;slot<3;slot++){
      if(!p.alive||g.gameOver) break;
      const card=p.field[slot];
      if(!card||card.attacked||TYPES[card.type].atk===null) continue;
      const myAtk=effAtk(card), opps=aliveOpponents(g,p), beatable=[];
      opps.forEach(o=>o.field.forEach((c,s)=>{
        if(c&&battleVal(c)<myAtk)
          beatable.push({o,s,c,score:battleVal(c)+(c.type==="mummy"?-260:0)+(TYPES[c.type].atk===null?-180:0)});
      }));
      beatable.sort((a,b)=>b.score-a.score);
      const open=opps.filter(o=>fieldCards(o).length===0).sort((a,b)=>a.lp-b.lp);
      if(beatable.length&&(Math.random()<.88||!open.length))
        await doAttack(room,p,slot,beatable[0].o,beatable[0].s);
      else if(open.length)
        await doAttack(room,p,slot,open[0],null);
      else continue;
      await sleep(350);
    }
  }
  broadcast(room);
}

/* ---------- إدارة الأدوار ---------- */
async function beginTurn(room){
  const g=room.game;
  if(g.gameOver) return;
  let p=g.players[g.turn], guard=0;
  while(!p.alive&&guard++<20){ g.turn=(g.turn+1)%g.players.length; if(g.turn===0)g.round++; p=g.players[g.turn]; }
  p.turns=(p.turns||0)+1;
  g.summoned=false; g.chain=0; g.busy=false;
  p.field.forEach(c=>{ if(c)c.attacked=false; });
  say(room,"دور "+p.name+"!");
  if(p.turns>1) drawCard(room,p);
  if(p.ai){
    g.busy=true; broadcast(room);
    await aiTurn(room,p);
    g.busy=false;
    if(!g.gameOver) await advanceTurn(room);
  } else {
    broadcast(room);
  }
}
async function advanceTurn(room){
  const g=room.game;
  g.turn=(g.turn+1)%g.players.length;
  if(g.turn===0) g.round++;
  await beginTurn(room);
}
function startMatch(room){
  const seats=room.seats.slice();
  const usedChars=new Set(seats.map(s=>s.char));
  const fillPool=MAIN.concat(["hatshepsut","cleopatra"]).filter(c=>!usedChars.has(c));
  while(seats.length<room.count){
    const ch=fillPool.shift()||"hatshepsut";
    seats.push({name:CHARS[ch],char:ch,deck:rand(Object.keys(DECKS)),ai:true,connected:true,ws:null});
  }
  room.seats=seats;
  room.started=true;
  room.game={
    turn:0, round:1, summoned:false, busy:true, chain:0,
    gameOver:false, winner:null, prison:[], msg:"الورق بيتوزع في معبد المبارزة…",
    players:seats.map((s,i)=>{
      const deckKey=DECKS[s.deck]?s.deck:"sun";
      const deck=buildDeck(deckKey);
      const hand=openingHand(deck);
      return {seat:i,name:s.name,char:s.char,deckKey,ai:s.ai,lp:8000,alive:true,
        deck,hand,field:[null,null,null],splashed:false,turns:0};
    })
  };
  broadcast(room);
  setTimeout(()=>{ beginTurn(room).catch(e=>console.error(e)); },900);
}

/* ---------- HTTP + WS ---------- */
const server=http.createServer((req,res)=>{
  if(req.url==="/healthz"){ res.writeHead(200,{"Content-Type":"text/plain"}); res.end("ok"); return; }
  fs.readFile(INDEX,(err,data)=>{
    if(err){ res.writeHead(500); res.end("error"); return; }
    res.writeHead(200,{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"});
    res.end(data);
  });
});
const wss=new WebSocketServer({server});

wss.on("connection",ws=>{
  ws.room=null; ws.seat=null;
  ws.on("message",async raw=>{
    let m; try{ m=JSON.parse(raw); }catch(e){ return; }
    try{ await handle(ws,m); }catch(e){ console.error(e); send(ws,{type:"error",msg:"حصلت مشكلة، جرب تاني"}); }
  });
  ws.on("close",()=>{
    const room=ws.room;
    if(!room||ws.seat===null) return;
    const s=room.seats[ws.seat];
    if(!s) return;
    s.connected=false; s.ws=null;
    if(s.pendingPrompt){ const r=s.pendingPrompt.res; s.pendingPrompt=null; r(null); }
    if(room.started&&room.game&&!room.game.gameOver){
      s.ai=true;
      if(room.game.players[ws.seat]) room.game.players[ws.seat].ai=true;
      say(room,s.name+" خرج، والكمبيوتر هيكمل مكانه.");
      const g=room.game;
      if(g.turn===ws.seat&&!g.busy){
        g.busy=true;
        aiTurn(room,g.players[ws.seat]).then(()=>{ g.busy=false; if(!g.gameOver) return advanceTurn(room); }).catch(e=>console.error(e));
      }
    } else if(!room.started){
      room.seats.splice(ws.seat,1);
      room.seats.forEach((q,i)=>{ if(q.ws) q.ws.seat=i; });
      if(room.seats.length===0) rooms.delete(room.code);
      else { room.hostSeat=0; broadcast(room); }
    }
  });
});

async function handle(ws,m){
  if(m.type==="create"||m.type==="join"){
    const name=String(m.name||"").trim().slice(0,24);
    const char=MAIN.includes(m.char)?m.char:"ramses";
    const deck=DECKS[m.deck]?m.deck:"sun";
    if(!name){ send(ws,{type:"error",msg:"اكتب اسمك الأول"}); return; }
    let room;
    if(m.type==="create"){
      const count=[2,3,4,6].includes(m.count)?m.count:4;
      room={code:roomCode(),count,hostSeat:0,started:false,game:null,seats:[]};
      rooms.set(room.code,room);
    } else {
      room=rooms.get(String(m.code||"").trim().toUpperCase());
      if(!room){ send(ws,{type:"error",msg:"الكود ده مش موجود، اتأكد منه"}); return; }
      if(room.started){ send(ws,{type:"error",msg:"المبارزة بدأت خلاص في الغرفة دي"}); return; }
      if(room.seats.length>=room.count){ send(ws,{type:"error",msg:"الغرفة مليانة"}); return; }
    }
    if(room.seats.some(s=>s.name===name)){ send(ws,{type:"error",msg:"الاسم ده مستخدم في الغرفة، اختار اسم تاني"}); return; }
    if(room.seats.some(s=>s.char===char)){ send(ws,{type:"error",msg:"الشخصية دي متاخدة، اختار شخصية تانية"}); return; }
    const seat=room.seats.length;
    room.seats.push({name,char,deck,ai:false,connected:true,ws,pendingPrompt:null});
    ws.room=room; ws.seat=seat;
    send(ws,{type:"joined",code:room.code,seat,host:seat===room.hostSeat});
    broadcast(room);
    return;
  }
  const room=ws.room;
  if(!room||ws.seat===null) return;
  const seat=ws.seat;

  if(m.type==="promptAnswer"){
    const s=room.seats[seat];
    if(s&&s.pendingPrompt&&s.pendingPrompt.id===m.id){
      const r=s.pendingPrompt.res; s.pendingPrompt=null; r(m.value);
    }
    return;
  }
  if(m.type==="start"){
    if(seat!==room.hostSeat||room.started) return;
    startMatch(room);
    return;
  }
  if(m.type==="rematch"){
    if(seat!==room.hostSeat) return;
    room.started=false; room.game=null;
    room.seats=room.seats.filter(s=>!s.ai||s.ws);
    room.seats.forEach((s,i)=>{ if(s.ws) s.ws.seat=i; });
    room.hostSeat=0;
    broadcast(room);
    return;
  }
  const g=room.game;
  if(!g||g.gameOver||g.busy) return;
  const p=g.players[seat];
  if(!p||!p.alive||g.turn!==seat) return;

  if(m.type==="summon"){
    if(g.summoned) return;
    const idx=m.idx;
    if(idx<0||idx>=p.hand.length) return;
    const info=canSummonInfo(p,p.hand[idx]);
    if(!info.ok){ send(ws,{type:"error",msg:info.why}); return; }
    g.summoned=true; g.busy=true; broadcast(room);
    const ok=await summonFromHand(room,p,idx);
    if(!ok) g.summoned=false;
    g.busy=false; broadcast(room);
    return;
  }
  if(m.type==="attack"){
    if(p.turns<=1){ send(ws,{type:"error",msg:"الهجوم يبدأ من الدور الجاي"}); return; }
    const card=p.field[m.slot];
    const target=g.players[m.targetSeat];
    if(!card||card.attacked||TYPES[card.type].atk===null) return;
    if(!target||!target.alive||target.seat===seat) return;
    const tSlot=(m.targetSlot===null||m.targetSlot===undefined)?null:m.targetSlot;
    if(tSlot===null&&fieldCards(target).length>0){ send(ws,{type:"error",msg:"لازم تخلص على كروته اللي في الميدان الأول"}); return; }
    if(tSlot!==null&&!target.field[tSlot]) return;
    g.busy=true; broadcast(room);
    await doAttack(room,p,m.slot,target,tSlot);
    g.busy=false; broadcast(room);
    return;
  }
  if(m.type==="endTurn"){
    g.busy=true; broadcast(room);
    await advanceTurn(room);
    return;
  }
}

server.listen(PORT,()=>console.log("card-game listening on "+PORT));
