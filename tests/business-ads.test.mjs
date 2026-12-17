import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateBusinessAd,registerBusinessAds} from '../backend/business-ads.js';
const valid={company:'Example Business',job_type:'Barista',employment:'part-time',experience:'No experience necessary',city:'Fresno',range:25,unit:'mi',url:'https://example.com/jobs',lat:36.7381,lon:-119.7834};
test('posting template accepts both employment types and 0–25 mi/km',()=>{
  assert.deepEqual(validateBusinessAd(valid),{...valid,lat:36.74,lon:-119.78});
  assert.ok(validateBusinessAd({...valid,employment:'full-time',range:0,unit:'km',lat:null,lon:null}));
  for(const value of [-1,26,5.5,'25'])assert.equal(validateBusinessAd({...valid,range:value}),null);
});
test('invalid geography and unsafe link schemes rejected',()=>{
  for(const changes of [{url:'javascript:alert(1)'},{url:'http://example.com/'},{url:'https://a:b@example.com'},{url:'https://127.0.0.1'},{lat:91},{lon:null},{job_type:'  '},{employment:'other'}])assert.equal(validateBusinessAd({...valid,...changes}),null);
});
test('public routes omit coordinates; employer mutations require authentication and role',async()=>{
 const routes=new Map(),calls=[];
 const app=Object.fromEntries(['get','post','delete'].map(m=>[m,(p,...handlers)=>routes.set(m+' '+p,handlers)]));
 const auth=()=>{}, employerOnly=()=>{}, limit=()=>{};
 const db={query:async(sql,params)=>{calls.push({sql,params});return {rows:[]}}};
 await registerBusinessAds(app,db,auth,employerOnly,['US','CA','DE'],limit);
 assert.deepEqual(routes.get('post /api/business-ads').slice(0,3),[auth,employerOnly,limit]);
 assert.deepEqual(routes.get('delete /api/business-ads/:id').slice(0,2),[auth,employerOnly]);
 const get=routes.get('get /api/business-ads').at(-1);
 const res={json:rows=>rows,sendStatus:status=>status};
 await get({query:{country:'DE',city:'Berlin'}},res);
 assert.deepEqual(calls.at(-1).params,['DE','Berlin']);
 assert.doesNotMatch(calls.at(-1).sql,/SELECT [^;]*latitude/);
 await get({query:{country:'CA',lat:'49.101',lon:'-123.01',range:'25',unit:'km'}},res);
 assert.deepEqual(calls.at(-1).params,['CA','',49.1,-123.01,25]);
 assert.match(calls.at(-1).sql,/distance_km<=search_range/);
 assert.equal(await get({query:{country:'US',lat:'0',lon:'0',range:'26',unit:'mi'}},res),400);
 assert.equal(await get({query:{country:'ZZ'}},res),400);
});
