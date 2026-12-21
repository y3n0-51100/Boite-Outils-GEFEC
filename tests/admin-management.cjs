// Mock Edge Function, no database or network.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { stripTypeScriptTypes } = require('node:module');
const src = fs.readFileSync('supabase/functions/admin-create-user/index.ts','utf8').replace(/^import .*;$/m, '');
function setup(opts={}) {
  const calls = []; let handler;
  const target = {user_id:'target', username:'magasin', role: opts.targetRole || 'store'};
  const meta = opts.meta === false ? null : {file_path:'store/valorisation.pdf',updated_at:'2026-12-01'};
  const file = opts.file === false ? null : {name:'valorisation.pdf',updated_at:'2026-12-01'};
  const admin = {
    from(table) {
      let isDelete=false; const q={
        select(){return q}, eq(){return q}, is(){return q},
        delete(){isDelete=true;calls.push('delete:'+table);return q},
        single(){return Promise.resolve({data:{role:opts.role||'admin'}})},
        maybeSingle(){return Promise.resolve({data:table==='stores'?{id:'store'}:table==='profiles'?target:meta})},
        then(resolve){resolve({data:isDelete?[{store_id:'store'}]:[] ,error:opts.metaError&&table==='valorisations'?{message:'db failure'}:null})}
      };return q;
    },
    storage:{from(){return {list:async()=>({data:file?[file]:[]}),remove:async(paths)=>{calls.push('remove:'+paths.join(','));return {error:opts.storageError?{message:'storage failure'}:null}}}}},
    auth:{admin:{deleteUser:async()=>{calls.push('auth-delete');return {error:opts.authError?{message:'auth failure'}:null}}}}
  };
  const caller={auth:{getUser:async()=>({data:{user:opts.unauth?null:{id:'caller'}}})}};
  const context={Deno:{env:{get:k=>k},serve:f=>handler=f},createClient:(_,key)=>key==='SUPABASE_ANON_KEY'?caller:admin,Response,console};
  vm.runInNewContext(stripTypeScriptTypes(src),context);
  return {calls,run:async body=>handler(new Request('https://example.test',{method:'POST',body:JSON.stringify(body)}))};
}
const valo={action:'delete_valuation',store_id:'store',expected_updated_at:'2026-12-01',expected_file_updated_at:'2026-12-01'};
const acct={action:'delete_account_v2',user_id:'target',confirmation:'magasin'};
(async()=>{
  let t=setup({role:'director'});assert.equal((await t.run(valo)).status,403);assert.deepEqual(t.calls,[]);
  t=setup({unauth:true});assert.equal((await t.run(valo)).status,401);
  t=setup();assert.equal((await t.run({...valo,store_id:'../other'})).status,400);assert.deepEqual(t.calls,[]);
  t=setup();assert.equal((await t.run({...valo,expected_updated_at:'old'})).status,409);assert.deepEqual(t.calls,[]);
  t=setup();assert.equal((await t.run(valo)).status,200);assert.deepEqual(t.calls,['remove:store/valorisation.pdf','delete:valorisations']);
  t=setup({file:false});assert.equal((await t.run({...valo,expected_file_updated_at:null})).status,200);assert.deepEqual(t.calls,['delete:valorisations']);
  t=setup({storageError:true});assert.equal((await t.run(valo)).status,400);assert.deepEqual(t.calls,['remove:store/valorisation.pdf']);
  t=setup({metaError:true});assert.equal((await t.run(valo)).status,409);
  t=setup({targetRole:'admin'});assert.equal((await t.run(acct)).status,403);assert.deepEqual(t.calls,[]);
  t=setup();assert.equal((await t.run({...acct,user_id:'caller'})).status,403);
  t=setup();assert.equal((await t.run({...acct,confirmation:'wrong'})).status,400);
  t=setup({authError:true});assert.equal((await t.run(acct)).status,409);assert.deepEqual(t.calls,['auth-delete']);
  t=setup();assert.equal((await t.run(acct)).status,200);assert.deepEqual(t.calls,['auth-delete','delete:profiles']);
  console.log('13 scénarios admin OK');
})().catch(err=>{console.error(err);process.exitCode=1});
