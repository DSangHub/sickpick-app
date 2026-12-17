import test from 'node:test';
import assert from 'node:assert/strict';
import {fillCatalog,pickTranslations,decodeBatch,catalogComplete} from '../backend/translation-catalog.js';

test('old cached strings are reused and only new strings are translated',async()=>{
  const strings=['Old','New','More'];const draft=pickTranslations(strings,{'Old':'Ancien','removed':'unused','New':''});
  let requested=[];const result=await fillCatalog({strings,draft,translate:async items=>{
    requested.push(...items.map(i=>i.text));return {translations:Object.fromEntries(items.map(i=>[i.id,'FR '+i.text]))};
  }});
  assert.deepEqual(requested,['New','More']);assert.deepEqual(result,{Old:'Ancien',New:'FR New',More:'FR More'});assert.ok(catalogComplete(strings,result));
});
test('indexed responses can be reordered and missing keys are retried individually',async()=>{
  let calls=0;const draft={};const result=await fillCatalog({strings:['A','B','C'],draft,translate:async items=>{
    calls++;
    if(calls===1){assert.equal(items.length,3);return {translations:{t2:'Trois',t0:'Un',t1:''}}}
    assert.deepEqual(items,[{id:'t1',text:'B'}]);return {translations:{t1:'Deux'}};
  }});
  assert.deepEqual(result,{A:'Un',B:'Deux',C:'Trois'});assert.equal(calls,2);
});
test('malformed old arrays cannot shift labels',()=>{
  const items=[{id:'t0',text:'A'},{id:'t1',text:'B'}];
  assert.deepEqual(decodeBatch(items,{translations:['wrong length']}),{});
  assert.deepEqual(decodeBatch(items,{translations:['Un','Deux']}),{t0:'Un',t1:'Deux'});
  assert.deepEqual(decodeBatch(items,{translations:{t0:42,t1:'Deux',extra:'ignored'}}),{t1:'Deux'});
});
test('transient upstream error retries and succeeds',async()=>{
  let n=0;
  const result=await fillCatalog({strings:['A'],draft:{},translate:async()=>{if(++n===1)throw Error('upstream timeout');return {translations:{t0:'Hola'}}}});
  assert.deepEqual(result,{A:'Hola'});assert.equal(n,2);
});
test('an incomplete catalog is not treated as a successful result',async()=>{
  const draft={};
  await assert.rejects(fillCatalog({strings:['A','B'],draft,attempts:2,translate:async()=>({translations:{t0:'Uno'}})}),/incomplete/);
  assert.equal(draft.A,'Uno');assert.ok(!catalogComplete(['A','B'],draft));
});
test('large catalogs are bounded and batches run with limited concurrency',async()=>{
  const strings=Array.from({length:146},(_,i)=>'Key '+i);let active=0,max=0,calls=0;
  const result=await fillCatalog({strings,draft:{},batchSize:24,concurrency:2,translate:async items=>{
    assert.ok(items.length<=24);active++;max=Math.max(max,active);calls++;
    await new Promise(r=>setTimeout(r,1));active--;
    return {translations:Object.fromEntries(items.map(i=>[i.id,'TR '+i.text]))};
  }});
  assert.equal(Object.keys(result).length,146);assert.equal(calls,7);assert.ok(max<=2);
});
