const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const helper=import('data:text/javascript;base64,'+fs.readFileSync(path.join(__dirname,'..','utils','loyaltyReward.js')).toString('base64'));
const catalog=[{id:'a',name:'Banho de gel',active:true,redeem_points:300},{id:'b',name:'Alongamento',active:true,redeem_points:450},{id:'c',name:'Inativo',active:false,redeem_points:10},{id:'d',name:'Inválido',active:true,redeem_points:0}];
test('reward uses actual active catalog, not lifetime tier or hardcoded goal',async()=>{
  const {chooseReward}=await helper;
  assert.deepEqual(chooseReward(catalog,240),{id:'a',name:'Banho de gel',cost:300,availableCount:0,remaining:60,progress:80});
  assert.equal(chooseReward(catalog,300).availableCount,1);
  assert.equal(chooseReward(catalog,460).availableCount,2);
  assert.equal(chooseReward(catalog,460).progress,100);
  assert.equal(chooseReward(catalog,460).remaining,0);
  assert.equal(chooseReward(catalog,0).remaining,300);
  assert.equal(chooseReward(catalog.slice(2),300),null);
  assert.equal(chooseReward([],1000),null);
});
test('catalog changes recalculate reward and invalid balances fail closed',async()=>{
  const {chooseReward}=await helper;
  const changed=catalog.map(s=>s.id==='a'?{...s,redeem_points:500}:s);
  assert.equal(chooseReward(changed,300).id,'b');
  assert.equal(chooseReward(changed,300).remaining,150);
  assert.equal(chooseReward(catalog,NaN),null);
  assert.equal(chooseReward(catalog,-10).progress,0);
});
