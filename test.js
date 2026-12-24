"use strict";
/* اختبار: لاعبين حقيقيين في غرفة واحدة + رفض التكرار + استدعاء وتأثير + إنهاء دور */
const { spawn } = require("child_process");
const WebSocket = require("ws");
const PORT = 3217;
const sleep = ms => new Promise(r=>setTimeout(r,ms));
let failures = 0;
function check(name, cond){ console.log((cond?"✓ ":"✗ ")+name); if(!cond) failures++; }

function client(){
  const ws = new WebSocket("ws://127.0.0.1:"+PORT);
  const c = { ws, msgs:[], waiters:[],
    send:o=>ws.send(JSON.stringify(o)),
    waitFor:(pred,timeout=15000)=>new Promise((res,rej)=>{
      const found=c.msgs.find(pred); if(found) return res(found);
      const w={pred,res}; c.waiters.push(w);
      setTimeout(()=>rej(new Error("timeout waiting")),timeout);
    }) };
  ws.on("message",raw=>{
    const m=JSON.parse(raw); c.msgs.push(m);
    c.waiters=c.waiters.filter(w=>{ if(w.pred(m)){ w.res(m); return false; } return true; });
    if(m.type==="prompt"){
      const p=m.prompt;
      let value=null;
      if(p.kind==="player") value=p.options[0];
      else if(p.kind==="handCard") value=p.options[0].uid;
      else if(p.options&&p.options.length) value=p.options[0];
      c.send({type:"promptAnswer",id:m.id,value});
    }
  });
  return new Promise(res=>ws.on("open",()=>res(c)));
}

(async()=>{
  const srv = spawn("node",["server.js"],{cwd:__dirname,env:{...process.env,PORT:String(PORT)}});
  srv.stdout.on("data",d=>process.stdout.write("[server] "+d));
  srv.stderr.on("data",d=>process.stderr.write("[server-err] "+d));
  try{
    await sleep(900);
    const health = await (await fetch("http://127.0.0.1:"+PORT+"/healthz")).text();
    check("healthz ok", health==="ok");
    const page = await (await fetch("http://127.0.0.1:"+PORT+"/")).text();
    check("الصفحة فيها اللعبة", page.includes("لعبة ورق عزبة أبو دراع")&&page.includes("كافيه بيلا"));

    const a = await client();
    a.send({type:"create",name:"محمد",char:"nagi",count:2});
    const joined = await a.waitFor(m=>m.type==="joined");
    check("إنشاء غرفة بكود", !!joined.code && joined.host===true);
    const code = joined.code;

    const dup = await client();
    dup.send({type:"join",name:"محمد",char:"kosh",code});
    const dupErr = await dup.waitFor(m=>m.type==="error");
    check("رفض الاسم المكرر", /مستخدم/.test(dupErr.msg));
    const dupChar = await client();
    dupChar.send({type:"join",name:"واحد تاني",char:"nagi",code});
    const dupCharErr = await dupChar.waitFor(m=>m.type==="error");
    check("رفض الشخصية المكررة", /متاخدة/.test(dupCharErr.msg));

    const b = await client();
    b.send({type:"join",name:"أحمد",char:"tarek",code});
    const joinedB = await b.waitFor(m=>m.type==="joined");
    check("لاعب تاني دخل بالكود", joinedB.seat===1);
    const lobby = await a.waitFor(m=>m.type==="state"&&m.lobby.length===2);
    check("اللوبي شايف اللاعبين", lobby.lobby[0].name==="محمد"&&lobby.lobby[1].name==="أحمد");

    a.send({type:"start"});
    const st = await a.waitFor(m=>m.type==="state"&&m.started&&m.game&&m.game.players[0].hand&&!m.game.busy);
    check("اللعبة بدأت وكل واحد 4000", st.game.players.every(p=>p.lp===4000));
    check("إيدي 4 ورقات", st.game.players[0].hand.length===4);
    const stB = await b.waitFor(m=>m.type==="state"&&m.started&&m.game&&m.game.players[1].hand);
    check("إيد الخصم مخفية عني", st.game.players[1].hand===null && st.game.players[1].handCount===4);
    check("الدور على صاحب الغرفة", st.game.turn===0);

    /* استدعي القهوجى: تأثيره بيطلب اختيار دعم (+200) */
    const qIdx = st.game.players[0].hand.findIndex(c=>c.type==="qahwaji");
    check("القهوجى في الإيد الابتدائية", qIdx>=0);
    a.send({type:"summon",idx:qIdx});
    const afterSummon = await a.waitFor(m=>m.type==="state"&&m.game&&m.game.players[0].field.some(c=>c&&c.type==="qahwaji"&&(c.boost||0)>=200));
    check("القهوجى اتستدعى ودعم بـ200", !!afterSummon);
    const seenByB = await b.waitFor(m=>m.type==="state"&&m.game&&m.game.players[0].field.some(c=>c&&c.type==="qahwaji"));
    check("الخصم شايف الاستدعاء", !!seenByB);

    /* استدعاء تاني في نفس الدور ممنوع */
    const before = a.msgs.filter(m=>m.type==="state").length;
    a.send({type:"summon",idx:0});
    await sleep(600);
    const lastState = a.msgs.filter(m=>m.type==="state").pop();
    check("كارت واحد بس في الدور", lastState.game.players[0].field.filter(Boolean).length===1);

    a.send({type:"endTurn"});
    const bTurn = await b.waitFor(m=>m.type==="state"&&m.game&&m.game.turn===1&&!m.game.busy&&m.game.players[1].hand);
    check("الدور راح للاعب التاني", !!bTurn);

    /* اللاعب التاني يستدعي كفتة وينهي، وبعدين محمد يهاجم في دوره التاني */
    const kIdx = bTurn.game.players[1].hand.findIndex(c=>c.type==="kofta");
    b.send({type:"summon",idx:kIdx});
    await b.waitFor(m=>m.type==="state"&&m.game&&!m.game.busy&&m.game.players[1].field.some(c=>c&&c.type==="kofta"));
    check("أحمد استدعى كفتة", true);
    b.send({type:"endTurn"});
    const aTurn2 = await a.waitFor(m=>m.type==="state"&&m.game&&m.game.turn===0&&!m.game.busy&&m.game.round>=2&&m.game.players[0].hand.length>=4);
    check("دور محمد التاني وسحب ورقة", !!aTurn2);

    /* القهوجى (800+200=1000) يهاجم الكفتة (1500): يخسر ويروح السجن ومحمد ينقص 500 */
    const qSlot = aTurn2.game.players[0].field.findIndex(c=>c&&c.type==="qahwaji");
    const kSlot = aTurn2.game.players[1].field.findIndex(c=>c&&c.type==="kofta");
    a.send({type:"attack",slot:qSlot,targetSeat:1,targetSlot:kSlot});
    const afterAtk = await a.waitFor(m=>m.type==="state"&&m.game&&m.game.prison.length>=1&&m.game.players[0].lp===3500);
    check("الهجوم اتحسب والخسران راح السجن وLP نقص", !!afterAtk);
    const seenAtkB = await b.waitFor(m=>m.type==="state"&&m.game&&m.game.players[0].lp===3500);
    check("نتيجة الهجوم وصلت للخصم", !!seenAtkB);

    console.log(failures?("\n"+failures+" اختبار فشل"):"\nكل الاختبارات نجحت ✓");
    process.exitCode = failures?1:0;
  }catch(e){
    console.error("فشل الاختبار:",e.message); process.exitCode=1;
  }finally{
    srv.kill();
  }
})();
