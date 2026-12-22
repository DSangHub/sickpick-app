import {createHash,timingSafeEqual} from 'node:crypto';
import {isIP} from 'node:net';
const PAGES=new Set(['home','portal','work-board']);
const TARGETS=new Set(['home','portal','work-board','community','pricing','business-ads','worker-profile','worker-registration','employer-registration','registration','apply-external','other-link','none']);
const EVENTS=new Set(['pageview','link_click','registration_click','registration_submit','registration_success']);
const SOURCES=new Set(['direct','qr','search','referral','campaign']);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const digest=s=>createHash('sha256').update(s).digest();
export function validEvent(body){
  if(!body||typeof body!=='object'||typeof body.id!=='string'||typeof body.visitor!=='string'||!uuid.test(body.id)||!uuid.test(body.visitor)||!PAGES.has(body.page)||!TARGETS.has(body.target)||!EVENTS.has(body.event)||!SOURCES.has(body.source))return null;
  return {id:body.id.toLowerCase(),visitor:digest(body.visitor.toLowerCase()).toString('hex'),page:body.page,target:body.target,event:body.event,source:body.source};
}
export function authorized(value,secret){
  return typeof secret==='string'&&secret.length>=32&&typeof value==='string'&&value.length<=256&&timingSafeEqual(digest(value),digest('Bearer '+secret));
}
let geoPromise;
async function countryFor(req){
  // Railway's edge supplies X-Real-IP. The address is used only transiently for country lookup.
  const ip=String(req.get('x-real-ip')||req.ip||'').trim().replace(/^::ffff:/,'');
  if(!isIP(ip))return 'ZZ';
  try{
    geoPromise??=import('geoip-lite').then(m=>m.default||m).catch(()=>null);
    const geo=await geoPromise;
    const country=geo?.lookup(ip)?.country;
    return /^[A-Z]{2}$/.test(country||'')?country:'ZZ';
  }catch{return 'ZZ'}
}
export async function registerAnalytics(app,db,{textParser,ingestLimit,reportLimit}){
  await db.query(`CREATE TABLE IF NOT EXISTS site_analytics (
    event_id uuid PRIMARY KEY, visitor_hash char(64) NOT NULL,
    event text NOT NULL, page text NOT NULL, target text NOT NULL,
    source text NOT NULL, country char(2) NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
  ); CREATE INDEX IF NOT EXISTS site_analytics_created_idx ON site_analytics(created_at);`);
  let cleaned=0;
  async function prune(){
    if(Date.now()-cleaned<86400000)return;
    cleaned=Date.now();
    try{await db.query("DELETE FROM site_analytics WHERE created_at<now()-interval '90 days'")}catch{cleaned=0}
  }
  app.post('/api/analytics/event',ingestLimit,textParser,async(req,res)=>{
    if(!['https://www.sickpick.org','https://sickpick.org'].includes(req.get('origin')))return res.sendStatus(403);
    if(req.get('dnt')==='1'||req.get('sec-gpc')==='1'||/bot|crawler|spider|headless|preview|facebookexternalhit/i.test(req.get('user-agent')||''))return res.sendStatus(204);
    let body=req.body;try{if(typeof body==='string')body=JSON.parse(body)}catch{return res.sendStatus(400)}
    const v=validEvent(body);if(!v||body.consent!==true)return res.sendStatus(400);
    const country=await countryFor(req);
    await db.query('INSERT INTO site_analytics(event_id,visitor_hash,event,page,target,source,country) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING',[v.id,v.visitor,v.event,v.page,v.target,v.source,country]);
    res.sendStatus(204);void prune();
  });
  app.get('/api/analytics/report',reportLimit,async(req,res)=>{
    res.set('Cache-Control','no-store');
    if(!authorized(req.get('authorization'),process.env.ANALYTICS_ADMIN_TOKEN))return res.sendStatus(401);
    const days=Number(req.query.days||7);if(![1,7,30,90].includes(days))return res.sendStatus(400);
    await prune();
    const where=" WHERE created_at>=now()-($1::int * interval '1 day')";
    const params=[days];const count="COUNT(*)::int";
    const [totals,pages,links,countries,sources,daily]=await Promise.all([
      db.query(`SELECT (COUNT(*) FILTER(WHERE event='pageview'))::int AS pageviews,(COUNT(DISTINCT visitor_hash) FILTER(WHERE event='pageview'))::int AS unique_visitors,(COUNT(*) FILTER(WHERE event='link_click'))::int AS link_clicks,(COUNT(*) FILTER(WHERE event='registration_click'))::int AS registration_clicks,(COUNT(*) FILTER(WHERE event='registration_submit'))::int AS registration_submissions,(COUNT(*) FILTER(WHERE event='registration_success'))::int AS registration_successes FROM site_analytics`+where,params),
      db.query("SELECT page,"+count+" AS visits FROM site_analytics"+where+" AND event='pageview' GROUP BY page ORDER BY visits DESC",params),
      db.query("SELECT target,"+count+" AS clicks FROM site_analytics"+where+" AND event='link_click' GROUP BY target ORDER BY clicks DESC",params),
      db.query("SELECT country,"+count+" AS visits,COUNT(DISTINCT visitor_hash)::int AS unique_visitors FROM site_analytics"+where+" AND event='pageview' GROUP BY country ORDER BY visits DESC LIMIT 100",params),
      db.query("SELECT source,"+count+" AS visits,COUNT(DISTINCT visitor_hash)::int AS unique_visitors FROM site_analytics"+where+" AND event='pageview' GROUP BY source ORDER BY visits DESC",params),
      db.query("SELECT to_char(created_at AT TIME ZONE 'America/Los_Angeles','YYYY-MM-DD') AS day,"+count+" AS visits,COUNT(DISTINCT visitor_hash)::int AS unique_visitors FROM site_analytics"+where+" AND event='pageview' GROUP BY day ORDER BY day DESC",params)
    ]);
    res.json({days,as_of:new Date().toISOString(),totals:totals.rows[0],pages:pages.rows,links:links.rows,countries:countries.rows,sources:sources.rows,daily:daily.rows});
  });
}
