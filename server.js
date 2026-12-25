"use strict";
/* لعبة ورق عزبة أبو دراع — سيرفر أونلاين (غرف بالكود)
   عزبة أبو دراع لإنتاج الألعاب */
const http = require("http");
const fs = require("fs");
const path = require("path");
const { WebSocketServer } = require("ws");

const PORT = process.env.PORT || 3000;
const INDEX = path.join(__dirname, "public", "index.html");

const TYPES = {
  restaurant:{name:"مطعم عدس فول وطعميه",atk:1200,def:800},
  kofta:{name:"كفته ام مياده",atk:1500,def:1000},
  bm:{name:"bm العزبه",atk:Infinity,def:Infinity},
  cafe:{name:"كافيه بيلا",atk:null,def:800,kind:"boost"},
  qahwaji:{name:"احمد القهوجى",atk:800,def:800},
  prison3:{name:"سجن تالت المحله الكبرى",atk:null,def:0,kind:"spell"},
  workshop:{name:"ورشه عم سعيد",atk:null,def:1000,kind:"boost"}
};
const CHARS = {
  nagi:"رمسيس الناغى", kosh:"تحتمس الكوش", mostafa:"خوفو مصطفى",
  tarek:"أمنحتب طارق", hatshepsut:"حتشبسوت", cleopatra:"كليوباترا"
};
const MAIN = ["nagi","kosh","mostafa","tarek"];
const sleep = ms => new Promise(r=>setTimeout(r,ms));
const rand = a => a[Math.floor(Math.random()*a.length)];
function shuffle(a){for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
const effAtk = c => { const t=TYPES[c.type]; return t.atk===null?null:(t.atk===Infinity?Infinity:t.atk+(c.boost||0)); };
const battleVal = c => { const t=TYPES[c.type]; return t.atk===null?t.def:effAtk(c); };
const fieldCards = p => p.field.filter(Boolean);
const freeSlot = p => p.field.indexOf(null);

/* نفس توزيع الندرة الأصلي: النادر نادر فعلاً، وbm نسخة واحدة مدفونة */
function buildDeck(){
  const d=[];
  for(let i=0;i<18;i++)d.push("kofta");
  for(let i=0;i<6;i++)d.push("qahwaji");
  for(let i=0;i<4;i++)d.push("workshop");
  for(let i=0;i<3;i++)d.push("cafe");
  for(let i=0;i<2;i++)d.push("prison3");
  for(let i=0;i<2;i++)d.push("restaurant");
  d.push("bm");
  shuffle(d);
  const at=d.indexOf("bm");
  if(at<7){ const s=7+Math.floor(Math.random()*(d.length-7)); d[at]=d[s]; d[s]="bm"; }
  return d;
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
    lobby: room.seats.map(s=>({name:s.name,char:s.char,ai:s.ai,connected:s.connected})),
    game: g ? {
      turn:g.turn, round:g.round, summoned:g.summoned, busy:!!g.busy, gameOver:g.gameOver,
      winner:g.winner, msg:g.msg, prison:g.prison,
      players:g.players.map((p,i)=>({
        seat:i, name:p.name, char:p.char, ai:p.ai, lp:p.lp, alive:p.alive,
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

/* ---------- prompts (اختيارات التأثيرات) ---------- */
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
  say(room, p.name+" نقاط حياته خلصت وخرج من اللعبة! كروته راحت سجن أول المحلة.");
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
    say(room, alive.length? alive[0].name+" كسب! آخر واحد واقف في المعبد!" : "اللعبة خلصت تعادل!");
  }
}
async function damage(room,p,amount){
  if(!p.alive||amount<=0) return;
  p.lp-=amount; broadcast(room); await sleep(450);
  if(p.lp<=0) await eliminate(room,p);
}
async function heal(room,p,amount){
  if(!p.alive) return; p.lp+=amount; broadcast(room); await sleep(450);
}
async function destroyMany(room,owner,slots){
  const g=room.game, entries=[];
  slots.forEach(s=>{ const c=owner.field[s]; if(c){ owner.field[s]=null;
    const e={uid:c.uid,type:c.type,owner:owner.seat}; g.prison.push(e); entries.push(e); } });
  if(entries.length){ broadcast(room); await sleep(500); }
  return entries;
}
async function giveBoost(room,owner,card,amount,why){
  if(!card||TYPES[card.type].atk===null||TYPES[card.type].atk===Infinity) return;
  card.boost=(card.boost||0)+amount;
  say(room, why+" «"+TYPES[card.type].name+"» بتاع "+owner.name+" بقى ATK "+effAtk(card)+"!");
  await sleep(600);
}
async function checkCafeCombo(room,p){
  const cafe=p.field.find(c=>c&&c.type==="cafe");
  const qah=p.field.find(c=>c&&c.type==="qahwaji"&&!c.comboDone);
  if(!cafe||!qah) return;
  qah.comboDone=true;
  say(room,"كافيه بيلا واحمد القهوجى اجتمعوا على نفس الجهة… القهوجى شرب قهوته!");
  await sleep(600);
  await giveBoost(room,p,qah,2000,"اجتماع الكافيه بالقهوجى اداله 2000 قوة:");
}

async function triggerEffect(room,p,card){
  const g=room.game;
  if(g.chain>10||g.gameOver) return [];
  const opps=aliveOpponents(g,p);
  if(!opps.length) return [];
  const human=!p.ai;

  if(card.type==="restaurant"){
    g.chain++;
    let target;
    if(human){
      const v=await ask(room,p.seat,{kind:"player",title:"ترمي فول في وش مين؟",verb:"دلّق الفول في وشه",options:opps.map(o=>o.seat)});
      target=g.players[v]&&g.players[v].alive?g.players[v]:opps[0];
    } else target=opps.slice().sort((a,b)=>b.lp-a.lp)[0];
    target.splashed=true;
    say(room,p.name+" دلّق الفول في وش "+target.name+"!");
    await sleep(700); target.splashed=false;
    await damage(room,target,500);
    return [];
  }
  if(card.type==="bm"){
    g.chain++;
    let target;
    if(human){
      const v=await ask(room,p.seat,{kind:"player",title:"bm العزبة يمسح كروت مين؟",verb:"يدمر كل كروته وينقصه 1000",options:opps.map(o=>o.seat)});
      target=g.players[v]&&g.players[v].alive?g.players[v]:opps[0];
    } else target=opps.slice().sort((a,b)=>(fieldCards(b).length-fieldCards(a).length)||(a.lp-b.lp))[0];
    say(room,"bm العزبة دخل الساحة! رينو سانديرو ستيب واي 2013!");
    await sleep(800);
    const slots=target.field.map((c,s)=>c?s:-1).filter(s=>s>=0);
    let entries=[];
    if(slots.length){ say(room,"bm العزبة دمر كل كروت "+target.name+" وبعتهم سجن أول المحلة!"); entries=await destroyMany(room,target,slots); }
    await damage(room,target,1000);
    return entries;
  }
  if(card.type==="cafe"){
    g.chain++;
    const tarek=g.players.find(q=>q.char==="tarek"&&q.alive);
    if(tarek){ say(room,"كافيه بيلا فتح أبوابه… وأمنحتب طارق شرب قهوته وخد 500 نقطة حياة!"); await sleep(500); await heal(room,tarek,500); }
    else { say(room,"كافيه بيلا فتح، بس أمنحتب طارق مش قاعد في المعبد ده…"); await sleep(600); }
    await checkCafeCombo(room,p);
    return [];
  }
  if(card.type==="qahwaji"){
    g.chain++;
    await checkCafeCombo(room,p);
    const own=p.field.filter(c=>c&&TYPES[c.type].atk!==null&&TYPES[c.type].atk!==Infinity);
    if(!own.length) return [];
    let target;
    if(human){
      const v=await ask(room,p.seat,{kind:"ownCard",title:"احمد القهوجى يدعم مين؟ (+200 قوة)",options:own.map(c=>c.uid)});
      target=own.find(c=>c.uid===v)||own[0];
      if(p.char==="nagi"){
        const others=own.filter(c=>c.uid!==target.uid);
        if(others.length){
          say(room,"القهوجى بص لرمسيس الناغى وقال: لا أقدم لك ما تريد بل أقدم ما أريد! 😂");
          await sleep(800); target=rand(others);
        }
      }
    } else target=p.char==="nagi"?rand(own):own.slice().sort((a,b)=>battleVal(b)-battleVal(a))[0];
    await giveBoost(room,p,target,200,"احمد القهوجى قدّم اللي هو عايزه ودعم بـ200 قوة:");
    return [];
  }
  if(card.type==="workshop"){
    g.chain++;
    const targets=[];
    g.players.forEach(q=>{ if(q.alive) q.field.forEach(c=>{ if(c&&TYPES[c.type].atk!==null&&TYPES[c.type].atk!==Infinity) targets.push({owner:q,card:c}); }); });
    if(!targets.length){ say(room,"ورشه عم سعيد فتحت، بس مفيش كارت في الساحة يتصلّح دلوقتي…"); await sleep(600); return []; }
    let pick;
    if(human){
      const v=await ask(room,p.seat,{kind:"tableCard",title:"ورشه عم سعيد تدعم مين؟ (+500 قوة)",options:targets.map(t=>t.card.uid)});
      pick=targets.find(t=>t.card.uid===v)||targets[0];
    } else {
      const own=targets.filter(t=>t.owner.seat===p.seat);
      pick=(own.length?own:targets).slice().sort((a,b)=>battleVal(b.card)-battleVal(a.card))[0];
    }
    say(room,"عم سعيد صلّح الفيزبا وشدّ على الكارت بمفتاحه…"); await sleep(450);
    await giveBoost(room,pick.owner,pick.card,500,"ورشه عم سعيد دعمت بـ500 قوة:");
    return [];
  }
  if(card.type==="prison3"){
    g.chain++;
    const cands=opps.filter(q=>q.hand.length>0);
    if(!cands.length){ say(room,"سجن تالت المحله الكبرى فتح أبوابه، بس إيد الخصوم فاضية!"); await sleep(600); return []; }
    let victim, victimCard;
    if(human){
      let v=cands[0].seat;
      if(cands.length>1) v=await ask(room,p.seat,{kind:"player",title:"تبعت كارت من إيد مين للسجن؟",verb:"تختار كارت من إيده",options:cands.map(o=>o.seat)});
      victim=g.players[v]&&g.players[v].hand.length?g.players[v]:cands[0];
      const cv=await ask(room,p.seat,{kind:"handCard",title:"اختار كارت من إيد "+victim.name+" يروح السجن",victim:victim.seat,options:victim.hand.map(c=>({uid:c.uid,type:c.type}))});
      victimCard=victim.hand.find(c=>c.uid===cv)||victim.hand[0];
    } else { victim=rand(cands); victimCard=rand(victim.hand); }
    const at=victim.hand.indexOf(victimCard);
    if(at<0) return [];
    victim.hand.splice(at,1);
    g.prison.push({uid:victimCard.uid,type:victimCard.type,owner:victim.seat});
    say(room,"«"+TYPES[victimCard.type].name+"» بتاع "+victim.name+" اتقبض عليه وراح سجن تالت المحله الكبرى!");
    await sleep(600);
    return [];
  }
  return [];
}

async function summonToField(room,p,card){
  const g=room.game;
  if(card.type==="prison3"){
    say(room,p.name+" لعب «سجن تالت المحله الكبرى»!");
    await sleep(500);
    await triggerEffect(room,p,card);
    g.prison.push({uid:card.uid,type:card.type,owner:p.seat});
    broadcast(room);
    return [];
  }
  const slot=freeSlot(p);
  if(slot<0) return [];
  p.field[slot]=card; card.attacked=false;
  say(room,p.name+" استدعى «"+TYPES[card.type].name+"» في الساحة!");
  await sleep(550);
  return await triggerEffect(room,p,card);
}
async function processKofta(room,entries){
  const g=room.game;
  const queue=(entries||[]).filter(e=>e.type==="kofta");
  while(queue.length&&!g.gameOver){
    const entry=queue.shift();
    const owner=g.players[entry.owner];
    if(!owner.alive) continue;
    if(!g.prison.some(e=>e.uid===entry.uid)) continue;
    const choices=g.prison.filter(e=>e.uid!==entry.uid);
    if(!choices.length||freeSlot(owner)<0) continue;
    say(room,"كفته ام مياده راحت سجن أول المحلة… بس الكفتة بتطلّع واحد من السجن!");
    await sleep(600);
    let pickUid=null;
    if(owner.ai){
      const rank={bm:6,prison3:5,cafe:4,restaurant:3,workshop:2,kofta:2,qahwaji:1};
      pickUid=choices.slice().sort((a,b)=>(rank[b.type]||0)-(rank[a.type]||0))[0].uid;
    } else {
      pickUid=await ask(room,owner.seat,{kind:"prison",title:"الكفتة بتطلّع واحد من السجن!",options:choices.map(e=>e.uid)});
    }
    if(pickUid===null||pickUid===undefined) continue;
    const k=g.prison.findIndex(e=>e.uid===pickUid);
    if(k<0) continue;
    const picked=g.prison.splice(k,1)[0];
    say(room,owner.name+" طلّع «"+TYPES[picked.type].name+"» من سجن أول المحلة!");
    await sleep(450);
    const more=await summonToField(room,owner,mkCard(picked.type));
    more.filter(e=>e.type==="kofta").forEach(e=>queue.push(e));
  }
}
async function doAttack(room,attackerP,slot,targetP,targetSlot){
  const g=room.game;
  const card=attackerP.field[slot];
  if(!card||!targetP.alive) return;
  card.attacked=true;
  say(room,"«"+TYPES[card.type].name+"» بتاع "+attackerP.name+" بيهاجم "+targetP.name+"!");
  await sleep(550);
  if(targetSlot===null||targetSlot===undefined){
    const dmg=card.type==="bm"?2000:effAtk(card);
    await damage(room,targetP,dmg);
    return;
  }
  const tCard=targetP.field[targetSlot];
  if(!tCard) return;
  const aVal=effAtk(card), bVal=battleVal(tCard);
  let entries=[];
  if(aVal>bVal){
    say(room,"«"+TYPES[card.type].name+"» كسب «"+TYPES[tCard.type].name+"» وبعته سجن أول المحلة!");
    entries=await destroyMany(room,targetP,[targetSlot]);
    await damage(room,targetP,card.type==="bm"?1000:(aVal-bVal));
  } else if(aVal<bVal){
    say(room,"«"+TYPES[tCard.type].name+"» أقوى! «"+TYPES[card.type].name+"» راح سجن أول المحلة.");
    entries=await destroyMany(room,attackerP,[slot]);
    await damage(room,attackerP,tCard.type==="bm"?1000:(bVal-aVal));
  } else if(card.type==="bm"&&tCard.type==="bm"){
    say(room,"العربيتين خبطوا في بعض… ومحصلش حاجة! bm ما بيتمسش."); await sleep(600);
  } else {
    say(room,"القوة متعادلة! الكارتين راحوا سجن أول المحلة سوا.");
    entries=(await destroyMany(room,targetP,[targetSlot])).concat(await destroyMany(room,attackerP,[slot]));
  }
  broadcast(room);
  await processKofta(room,entries);
}

function drawCard(room,p){
  const g=room.game;
  if(!p.deck.length){
    const mine=g.prison.filter(e=>e.owner===p.seat);
    if(!mine.length) return null;
    g.prison=g.prison.filter(e=>e.owner!==p.seat);
    const recycled=mine.map(e=>e.type);
    const rares=recycled.filter(t=>t!=="kofta"&&t!=="qahwaji").length;
    for(let k=0;k<rares*4;k++) recycled.push("kofta");
    p.deck=shuffle(recycled);
    say(room,p.name+" خلّص ورقه، فخلط كروته اللي في السجن ورجعها تاني!");
  }
  const card=mkCard(p.deck.shift());
  p.hand.push(card);
  return card;
}

/* ---------- AI ---------- */
function aiChooseSummon(room,p){
  const g=room.game;
  if(!p.hand.length) return null;
  const idxOf=t=>p.hand.findIndex(c=>c.type===t);
  const slotFree=freeSlot(p)>=0;
  const opps=aliveOpponents(g,p);
  const bestOpp=Math.max.apply(null,opps.map(o=>fieldCards(o).length).concat([0]));
  const bm=idxOf("bm");
  if(slotFree&&bm>=0&&(bestOpp>=2||opps.some(o=>o.lp<=1000)||p.hand.length===1||g.round>=5)) return bm;
  const pr=idxOf("prison3");
  if(pr>=0&&opps.some(o=>o.hand.length>=2)) return pr;
  const cafe=idxOf("cafe");
  if(slotFree&&cafe>=0&&p.field.some(c=>c&&c.type==="qahwaji")) return cafe;
  const k=idxOf("kofta"); if(slotFree&&k>=0) return k;
  const ws=idxOf("workshop");
  if(slotFree&&ws>=0&&p.field.some(c=>c&&TYPES[c.type].atk!==null&&TYPES[c.type].atk!==Infinity)) return ws;
  const r=idxOf("restaurant"); if(slotFree&&r>=0) return r;
  const q=idxOf("qahwaji"); if(slotFree&&q>=0) return q;
  if(pr>=0&&opps.some(o=>o.hand.length>0)) return pr;
  if(slotFree&&bm>=0) return bm;
  if(slotFree&&cafe>=0) return cafe;
  if(slotFree&&ws>=0) return ws;
  return null;
}
async function aiTurn(room,p){
  const g=room.game;
  if(!p.alive||g.gameOver) return;
  await sleep(700);
  const idx=aiChooseSummon(room,p);
  if(idx!==null&&idx!==undefined){
    const card=p.hand.splice(idx,1)[0];
    g.summoned=true; broadcast(room);
    const entries=await summonToField(room,p,card);
    await processKofta(room,entries);
  }
  await sleep(400);
  if(p.turns>1){
    for(let slot=0;slot<3;slot++){
      if(!p.alive||g.gameOver) break;
      const card=p.field[slot];
      if(!card||card.attacked||TYPES[card.type].atk===null) continue;
      const myAtk=effAtk(card), opps=aliveOpponents(g,p), beatable=[];
      opps.forEach(o=>o.field.forEach((c,s)=>{ if(c&&battleVal(c)<myAtk) beatable.push({o,s,score:battleVal(c)+(c.type==="kofta"?-260:0)}); }));
      beatable.sort((a,b)=>b.score-a.score);
      const open=opps.filter(o=>fieldCards(o).length===0).sort((a,b)=>a.lp-b.lp);
      if(beatable.length&&(Math.random()<.88||!open.length)) await doAttack(room,p,slot,beatable[0].o,beatable[0].s);
      else if(open.length) await doAttack(room,p,slot,open[0],null);
      await sleep(350);
    }
  }
}

/* ---------- إدارة الأدوار ---------- */
async function beginTurn(room){
  const g=room.game;
  if(g.gameOver) return;
  let p=g.players[g.turn];
  while(!p.alive){ g.turn=(g.turn+1)%g.players.length; if(g.turn===0)g.round++; p=g.players[g.turn]; }
  p.turns=(p.turns||0)+1;
  g.summoned=false; g.chain=0; g.busy=false;
  p.field.forEach(c=>{ if(c)c.attacked=false; });
  say(room,"دور "+p.name+"!");
  if(p.turns>1){ drawCard(room,p); broadcast(room); }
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
  /* كمّل الكراسي الفاضية بالكمبيوتر */
  const usedChars=new Set(seats.map(s=>s.char));
  const fillPool=MAIN.concat(["hatshepsut","cleopatra"]).filter(c=>!usedChars.has(c));
  while(seats.length<room.count){
    const ch=fillPool.shift()||"hatshepsut";
    seats.push({name:CHARS[ch],char:ch,ai:true,connected:true,ws:null});
  }
  room.seats=seats;
  room.started=true;
  room.game={
    turn:0, round:1, summoned:false, busy:true, chain:0,
    gameOver:false, winner:null, prison:[], msg:"الورق بيتوزع في الساحة…",
    players:seats.map((s,i)=>{
      const deck=buildDeck(), hand=[];
      ["kofta","kofta","kofta","qahwaji"].forEach(t=>{
        const at=deck.indexOf(t); if(at>=0)deck.splice(at,1);
        hand.push(mkCard(t));
      });
      shuffle(hand);
      return {seat:i,name:s.name,char:s.char,ai:s.ai,lp:4000,alive:true,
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
    if(room.started&&room.game&&!room.game.gameOver){
      /* اللي يخرج، الكمبيوتر يكمل مكانه عشان اللعبة ما تقفش */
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
      if(room.seats.length===0) rooms.delete(room.code);
      else { room.hostSeat=0; broadcast(room); }
    }
  });
});

async function handle(ws,m){
  if(m.type==="create"||m.type==="join"){
    const name=String(m.name||"").trim().slice(0,24);
    const char=MAIN.includes(m.char)?m.char:"nagi";
    if(!name){ send(ws,{type:"error",msg:"اكتب اسمك الأول"}); return; }
    let room;
    if(m.type==="create"){
      const count=[2,3,4,6].includes(m.count)?m.count:4;
      room={code:roomCode(),count,hostSeat:0,started:false,game:null,seats:[]};
      rooms.set(room.code,room);
    } else {
      room=rooms.get(String(m.code||"").trim().toUpperCase());
      if(!room){ send(ws,{type:"error",msg:"الكود ده مش موجود، اتأكد منه"}); return; }
      if(room.started){ send(ws,{type:"error",msg:"اللعبة بدأت خلاص في الغرفة دي"}); return; }
      if(room.seats.length>=room.count){ send(ws,{type:"error",msg:"الغرفة مليانة"}); return; }
    }
    if(room.seats.some(s=>s.name===name)){ send(ws,{type:"error",msg:"الاسم ده مستخدم في الغرفة، اختار اسم تاني"}); return; }
    if(room.seats.some(s=>s.char===char)){ send(ws,{type:"error",msg:"الشخصية دي متاخدة، اختار شخصية تانية"}); return; }
    const seat=room.seats.length;
    room.seats.push({name,char,ai:false,connected:true,ws,pendingPrompt:null});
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
    const card=p.hand[idx];
    if(card.type!=="prison3"&&freeSlot(p)<0){ send(ws,{type:"error",msg:"الساحة مليانة قدامك (3 كروت)"}); return; }
    p.hand.splice(idx,1);
    g.summoned=true; g.busy=true; broadcast(room);
    const entries=await summonToField(room,p,card);
    await processKofta(room,entries);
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
    if(tSlot===null&&fieldCards(target).length>0){ send(ws,{type:"error",msg:"لازم تخلص على كروته اللي في الساحة الأول"}); return; }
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
