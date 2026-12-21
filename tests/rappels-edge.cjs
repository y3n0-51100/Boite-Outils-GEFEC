const assert = require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {stripTypeScriptTypes}=require('node:module');
const src=fs.readFileSync('supabase/functions/campagne-mail/index.ts','utf8').replace(/^import .*;$/gm,'');
const today=new Intl.DateTimeFormat('fr-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function setup({role='admin',consent=true,duplicate=false,active=true}={}){
 let handler;const sent=[],journal=[];
 const db={from(t){const q={select(){return q},eq(){return q},single:async()=>({data:{role,store_id:'test'}}),maybeSingle:async()=>({data:t==='campagne_envois'?(duplicate?{id:1}:null):{rappel_fin:consent,emails:['test@example.invalid'],actif:false,notif_publication:false}}),limit:async()=>({data:active?[{user_id:'u'}]:[]}),upsert:async(row)=>{journal.push(row);return {error:null}}};return q}};
 const caller={auth:{getUser:async()=>({data:{user:{id:'robot'}}})}};
 vm.runInNewContext(stripTypeScriptTypes(src),{Deno:{serve:f=>handler=f,env:{get:k=>k}},createClient:(_,k)=>k==='SUPABASE_ANON_KEY'?caller:db,Response,Intl,Date,smtp:async obj=>sent.push(obj),console});
 return {sent,journal,run:body=>handler(new Request('https://example.invalid',{method:'POST',body:JSON.stringify(body)}))};
}
const body={action:'envoi',type:'fin_offres',plan:'',store_id:'test',ref:today,items:[{store_id:'test',plan:'pem',ean:'1234567890123',date_to:today,libelle:'Aspirateur <test>',prix:99}]};
(async()=>{
 let t=setup({role:'store'});assert.equal((await t.run(body)).status,403);assert.equal(t.sent.length,0);
 t=setup({consent:false});assert.equal((await (await t.run(body)).json()).skipped,true);assert.equal(t.sent.length,0);
 t=setup({duplicate:true});assert.equal((await (await t.run(body)).json()).deja,true);assert.equal(t.sent.length,0);
 t=setup({active:false});assert.equal((await (await t.run(body)).json()).skipped,true);
 t=setup();assert.equal((await t.run({...body,ref:'2000-01-01'})).status,400);
 t=setup();assert.equal((await (await t.run({...body,items:[{...body.items[0],store_id:'other'}]})).json()).skipped,true);
 t=setup();assert.equal((await t.run(body)).status,200);assert.equal(t.sent.length,1);assert.match(t.sent[0].html,/Aspirateur &lt;test&gt;/);assert.equal(t.journal[0].ref,today);assert.equal(t.journal[0].type,'fin_offres');console.log('7 scénarios serveur rappel OK');
})().catch(e=>{console.error(e);process.exitCode=1});
