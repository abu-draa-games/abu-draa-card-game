"use strict";
/* اختبار لاعبين حقيقيين على WebSocket + لعب تلقائي عدة أدوار */
const { spawn } = require("child_process");
const http = require("http");
const WebSocket = require("ws");
const PORT = 3457;
let pass = 0, fail = 0;
function ok(cond, label){ if(cond){ pass++; console.log("✓", label); } else { fail++; console.log("✗", label); } }
const sleep = ms => new Promise(r=>setTimeout(r,ms));

function client(){
  const ws = new WebSocket("ws://127.0.0.1:"+PORT);
  const c = { ws, state:null, errors:[], joined:null,
    send(o){ ws.send(JSON.stringify(o)); } };
  ws.on("message", raw=>{
    const m = JSON.parse(raw);
    if(m.type==="state") c.state = m;
    else if(m.type==="joined") c.joined = m;
    else if(m.type==="error") c.errors.push(m.msg);
    else if(m.type==="prompt"){
      const p = m.prompt;
      let value = null;
      if(p.kind==="player") value = p.options[0];
      else if(p.kind==="prison") value = p.options[0];
      else if(p.kind==="handPick") value = p.options[0].uid;
      else value = p.options[0];
      c.send({type:"promptAnswer", id:m.id, value});
    }
  });
  return new Promise(res=>ws.on("open", ()=>res(c)));
}
async function waitFor(fn, label, timeout=20000){
  const t0 = Date.now();
  while(Date.now()-t0 < timeout){ if(fn()) return true; await sleep(120); }
  console.log("timeout:", label); return false;
}
function get(path){
  return new Promise((res,rej)=>{
    http.get("http://127.0.0.1:"+PORT+path, r=>{
      let d=""; r.on("data",c=>d+=c); r.on("end",()=>res({status:r.statusCode, body:d}));
    }).on("error", rej);
  });
}

(async()=>{
  const srv = spawn("node", ["server.js"], {cwd:__dirname, env:{...process.env, PORT:String(PORT)}});
  srv.stderr.on("data", d=>process.stderr.write("[server] "+d));
  try{
    await sleep(700);
    const hz = await get("/healthz");
    ok(hz.status===200 && hz.body==="ok", "healthz");
    const page = await get("/");
    ok(page.status===200 && page.body.includes("لعبة ورق عزبة أبو دراع الفرعونية"), "الصفحة الفرعونية بتتقدم");
    ok(page.body.includes("رعزار") && page.body.includes("إنشاء غرفة"), "الكروت الجديدة واللوبي في الصفحة");
    ok(!page.body.includes("الناغى") && !page.body.includes("كفته") && !page.body.includes("bm العزبه"), "الأسماء والورق القديم اتشالوا");

    const a = await client(), b = await client(), c = await client();
    a.send({type:"create", name:"أحمد", char:"ramses", deck:"sun", count:2});
    await waitFor(()=>a.joined, "create");
    ok(!!a.joined && a.joined.code.length===4, "إنشاء غرفة بكود");
    const code = a.joined.code;

    b.send({type:"join", name:"أحمد", char:"thutmose", deck:"tomb", code});
    await waitFor(()=>b.errors.length>0, "dup name");
    ok(b.errors.some(e=>e.includes("مستخدم")), "رفض الاسم المكرر");
    b.send({type:"join", name:"سارة", char:"ramses", deck:"tomb", code});
    await waitFor(()=>b.errors.length>1, "dup char");
    ok(b.errors.some(e=>e.includes("متاخدة")), "رفض الشخصية المكررة");
    b.send({type:"join", name:"سارة", char:"thutmose", deck:"tomb", code});
    await waitFor(()=>b.joined, "join");
    ok(!!b.joined && b.joined.seat===1, "دخول بالكود");
    c.send({type:"join", name:"عمر", char:"khufu", deck:"war", code});
    await waitFor(()=>c.errors.length>0, "full");
    ok(c.errors.some(e=>e.includes("مليانة")), "رفض دخول غرفة مليانة (2)");

    b.send({type:"start"});
    await sleep(400);
    ok(!a.state.started, "غير صاحب الغرفة ما يقدرش يبدأ");
    a.send({type:"start"});
    await waitFor(()=>a.state && a.state.started && a.state.game, "start");
    await waitFor(()=>b.state && b.state.game, "start b");
    const g = a.state.game;
    ok(g.players.length===2, "لاعبان في المبارزة");
    ok(g.players.every(p=>p.lp===8000), "8000 نقطة حياة");
    ok(g.players[0].hand.length===4 && g.players[1].hand===null && g.players[1].handCount===4, "إيد الخصم مخفية");
    ok(b.state.game.players[0].hand===null && b.state.game.players[1].hand.length===4, "إخفاء متبادل للإيد");
    await waitFor(()=>!a.state.game.busy && a.state.game.turn===0, "turn0");

    /* لعب تلقائي: كل لاعب يستدعي اللي يقدر ويهاجم وينهي دوره */
    const clients=[a,b];
    let summons=0, attacks=0, sawPrison=false, sawDamage=false;
    for(let step=0; step<60; step++){
      const st = a.state.game;
      if(st.gameOver) break;
      if(st.prison.length) sawPrison = true;
      if(st.players.some(p=>p.lp!==8000)) sawDamage = true;
      if(st.busy){ await sleep(250); continue; }
      const turn = st.turn, me = clients[turn], my = me.state.game.players[turn];
      if(!my.hand){ await sleep(200); continue; }
      if(!st.summoned){
        let done=false;
        for(let idx=0; idx<my.hand.length && !done; idx++){
          const before = me.state.game.summoned;
          me.send({type:"summon", idx});
          await sleep(900);
          if(me.state.game.summoned && !before){ done=true; summons++; }
          if(me.state.game.gameOver) break;
        }
      }
      const st2 = me.state.game;
      if(st2.gameOver) break;
      if(st2.turn===turn && !st2.busy){
        const mine = st2.players[turn], oppSeat = 1-turn, opp = st2.players[oppSeat];
        for(let slot=0; slot<3; slot++){
          const card = mine.field[slot];
          if(!card || card.attacked) continue;
          const tSlot = opp.field.findIndex(x=>x);
          me.send({type:"attack", slot, targetSeat:oppSeat, targetSlot:tSlot>=0?tSlot:null});
          attacks++;
          await sleep(1100);
          if(me.state.game.gameOver) break;
        }
      }
      if(me.state.game.turn===turn && !me.state.game.busy && !me.state.game.gameOver){
        me.send({type:"endTurn"});
        await sleep(700);
      }
    }
    const end = a.state.game;
    ok(summons>=2, "استدعاءات نجحت ("+summons+")");
    ok(end.round>=3, "الأدوار اتقدمت (جولة "+end.round+")");
    ok(sawPrison || end.prison.length>0, "كروت راحت مقبرة الفراعنة");
    ok(sawDamage || end.players.some(p=>p.lp!==8000), "نقاط حياة اتغيرت بالهجوم/التأثيرات");
    console.log("final:", JSON.stringify({round:end.round, lp:end.players.map(p=>p.lp),
      prison:end.prison.length, gameOver:end.gameOver, summons, attacks}));
    a.ws.close(); b.ws.close(); c.ws.close();
  } finally {
    srv.kill();
  }
  console.log("\n"+pass+" passed, "+fail+" failed");
  process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
