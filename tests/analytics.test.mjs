import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {validEvent,authorized,registerAnalytics} from '../backend/analytics.js';
const raw={id:randomUUID(),visitor:randomUUID(),page:'home',target:'none',event:'pageview',source:'qr',consent:true};
test('only allowlisted event data is accepted; raw ID and extraneous values not stored',()=>{
 const v=validEvent({...raw,email:'never-store@test.invalid',url:'https://example.com/?secret=123'});
 assert.equal(v.visitor,createHash('sha256').update(raw.visitor).digest('hex'));
 assert.equal(v.email,undefined);assert.equal(v.url,undefined);
 assert.equal(validEvent({...raw,id:[raw.id]}),null);
 for(const bad of [{page:'/private'},{event:'arbitrary'},{source:'https://example.com'},{target:'https://example.com'}])assert.equal(validEvent({...raw,...bad}),null);
});
test('admin reports require strong matching key',()=>{const key='a'.repeat(64);assert.equal(authorized('Bearer '+key,key),true);assert.equal(authorized('Bearer '+key,'b'.repeat(64)),false);assert.equal(authorized('Bearer short','short'),false);assert.equal(authorized(undefined,key),false)});
test('ingestion rejects invalid origin, DNT, no consent, and duplicate IDs safely',async()=>{
 const routes={},queries=[];const app={post:(path,...f)=>routes[path]=f.at(-1),get:(path,...f)=>routes[path]=f.at(-1)};
 await registerAnalytics(app,{query:async(sql,args)=>{queries.push({sql,args});return {rows:[]}}},{textParser(){},ingestLimit(){},reportLimit(){}});
 const res={code:0,set(){},sendStatus(n){this.code=n;return this}};
 const handler=routes['/api/analytics/event'];const req=(body,headers)=>({body,ip:'invalid',get:k=>headers[k]});
 await handler(req(raw,{origin:'https://example.com'}),res);assert.equal(res.code,403);
 await handler(req(raw,{origin:'https://www.sickpick.org',dnt:'1'}),res);assert.equal(res.code,204);
 await handler(req({...raw,consent:false},{origin:'https://www.sickpick.org'}),res);assert.equal(res.code,400);
 await handler(req(JSON.stringify(raw),{origin:'https://www.sickpick.org'}),res);assert.equal(res.code,204);
 const ins=queries.find(q=>q.sql.includes('INSERT INTO site_analytics'));assert.ok(ins.sql.includes('ON CONFLICT DO NOTHING'));assert.equal(ins.args[6],'ZZ');assert.notEqual(ins.args[1],raw.visitor);
});
