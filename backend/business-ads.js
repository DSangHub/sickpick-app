const validGeo=(lat,lon)=>typeof lat==='number'&&typeof lon==='number'&&Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180;
const rounded=n=>Math.round(n*100)/100;
const clean=(x,max)=>typeof x==='string'&&x.trim()&&x.trim().length<=max?x.trim():null;

export function validateBusinessAd(input){
  const {company,job_type,employment,experience,city,range,unit,url,lat,lon}=input||{};
  const fields={company:clean(company,120),job_type:clean(job_type,120),experience:clean(experience,250),city:clean(city,120)};
  if(Object.values(fields).some(v=>!v)||!['full-time','part-time'].includes(employment)||!['mi','km'].includes(unit)||!Number.isInteger(range)||range<0||range>25||typeof url!=='string'||url.length>1000)return null;
  let link;try{link=new URL(url.trim());}catch{return null}
  if(link.protocol!=='https:'||link.username||link.password||!link.hostname.includes('.')||/^(?:\d+\.|localhost\.)/.test(link.hostname)||link.hostname.endsWith('.local'))return null;
  const hasGeo=lat!=null||lon!=null;
  if(hasGeo&&!validGeo(lat,lon))return null;
  return {...fields,employment,range,unit,url:link.href,lat:hasGeo?rounded(lat):null,lon:hasGeo?rounded(lon):null};
}

export async function registerBusinessAds(app,db,auth,employerOnly,countries,postLimit){
  await db.query(`CREATE TABLE IF NOT EXISTS business_ads (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    employer_id bigint NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    company text NOT NULL, job_type text NOT NULL, employment text NOT NULL CHECK(employment IN ('full-time','part-time')),
    experience text NOT NULL, city text NOT NULL, country text NOT NULL,
    search_range integer NOT NULL CHECK(search_range BETWEEN 0 AND 25),
    unit text NOT NULL CHECK(unit IN ('mi','km')), url text NOT NULL,
    latitude double precision, longitude double precision,
    active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL DEFAULT (now()+interval '30 days')
  ); CREATE INDEX IF NOT EXISTS business_ads_country_idx ON business_ads(country,created_at DESC) WHERE active;`);
  const fields='id, company, job_type, employment, experience, city, country, search_range, unit, url, created_at, expires_at, active';
  app.post('/api/business-ads',auth,employerOnly,postLimit,async(req,res)=>{
    const a=validateBusinessAd(req.body);
    if(!a)return res.status(400).json({error:'Invalid job advertisement'});
    const client=await db.connect();try{
      await client.query('BEGIN');
      const owner=await client.query('SELECT country FROM accounts WHERE id=$1 FOR UPDATE',[req.account.id]);
      if(!owner.rows.length){await client.query('ROLLBACK');return res.sendStatus(401);}
      const count=await client.query('SELECT count(*)::int AS n FROM business_ads WHERE employer_id=$1 AND active AND expires_at>now()',[req.account.id]);
      if(count.rows[0].n>=10){await client.query('ROLLBACK');return res.status(409).json({error:'Maximum 10 active job advertisements'});}
      const r=await client.query('INSERT INTO business_ads(employer_id,company,job_type,employment,experience,city,country,search_range,unit,url,latitude,longitude) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING '+fields,[req.account.id,a.company,a.job_type,a.employment,a.experience,a.city,owner.rows[0].country,a.range,a.unit,a.url,a.lat,a.lon]);
      await client.query('COMMIT');res.status(201).json(r.rows[0]);
    }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
  });
  app.get('/api/business-ads/mine',auth,employerOnly,async(req,res)=>{
    const r=await db.query('SELECT '+fields+', (latitude IS NOT NULL AND longitude IS NOT NULL) AS has_location FROM business_ads WHERE employer_id=$1 ORDER BY created_at DESC LIMIT 50',[req.account.id]);res.json(r.rows);
  });
  app.delete('/api/business-ads/:id',auth,employerOnly,async(req,res)=>{
    if(!/^\d{1,18}$/.test(req.params.id))return res.sendStatus(400);
    const r=await db.query('UPDATE business_ads SET active=false WHERE id=$1 AND employer_id=$2',[req.params.id,req.account.id]);
    res.sendStatus(r.rowCount?204:404);
  });
  app.get('/api/business-ads',async(req,res)=>{
    const country=String(req.query.country||'US').toUpperCase(),city=String(req.query.city||'').trim().slice(0,120);
    if(!countries.includes(country))return res.sendStatus(400);
    const hasGeo=req.query.lat!=null||req.query.lon!=null;
    const where="active AND expires_at>now() AND country=$1 AND ($2='' OR strpos(lower(city),lower($2))>0)";
    if(!hasGeo){
      const r=await db.query('SELECT '+fields+' FROM business_ads WHERE '+where+' ORDER BY created_at DESC LIMIT 100',[country,city]);return res.json(r.rows);
    }
    const lat=Number(req.query.lat),lon=Number(req.query.lon),range=Number(req.query.range),unit=req.query.unit;
    if(typeof req.query.lat!=='string'||!req.query.lat.trim()||typeof req.query.lon!=='string'||!req.query.lon.trim()||!validGeo(lat,lon)||typeof req.query.range!=='string'||!req.query.range.trim()||!Number.isInteger(range)||range<0||range>25||!['mi','km'].includes(unit))return res.sendStatus(400);
    // Use approximate coordinates for matching; coordinates are never in public responses.
    const distance='6371*2*asin(sqrt(least(1,greatest(0,power(sin(radians(latitude-$3::float8)/2),2)+cos(radians($3::float8))*cos(radians(latitude))*power(sin(radians(longitude-$4::float8)/2),2)))))';
    const sql='SELECT '+fields+',round(distance_km::numeric,1)::float8 AS distance_km FROM (SELECT '+fields+', '+distance+' AS distance_km FROM business_ads WHERE '+where+' AND latitude IS NOT NULL AND longitude IS NOT NULL) d WHERE distance_km<=$5 AND distance_km<=search_range*CASE WHEN unit=\'mi\' THEN 1.609344 ELSE 1 END ORDER BY distance_km,created_at DESC LIMIT 100';
    const r=await db.query(sql,[country,city,rounded(lat),rounded(lon),range*(unit==='mi'?1.609344:1)]);res.json(r.rows);
  });
}
