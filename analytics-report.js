const $=id=>document.getElementById(id), API='https://sickpick-api-production.up.railway.app';
const names={home:'Landing page',portal:'Worker / employer portal','work-board':'Work Bulletin Board',community:'Community Forum',pricing:'Pricing','business-ads':'Business ads','worker-profile':'Create seeker profile','worker-registration':'Worker registration','employer-registration':'Employer registration','apply-external':'Apply on business website','other-link':'Other link',direct:'Direct / untagged',qr:'QR code',search:'Search engine',referral:'Referral',campaign:'Campaign',none:'Other'};
const countries=new Intl.DisplayNames(['en'],{type:'region'});
function cell(tag,t){const e=document.createElement(tag);e.textContent=t;return e}
function table(id,columns,rows,map){const p=$(id);p.replaceChildren();if(!rows.length){p.append(cell('p','No data yet'));return}const t=document.createElement('table'),head=document.createElement('thead'),tr=document.createElement('tr');columns.forEach(c=>tr.append(cell('th',c)));head.append(tr);t.append(head);const body=document.createElement('tbody');for(const r of rows){const line=document.createElement('tr');map(r).forEach(c=>line.append(cell('td',c)));body.append(line)}t.append(body);p.append(t)}
function show(d){
 const list=[['Page visits','pageviews'],['Unique visitors','unique_visitors'],['URL / link clicks','link_clicks'],['Registration clicks','registration_clicks'],['Registration submissions','registration_submissions'],['Successful registrations','registration_successes']];
 $('metrics').replaceChildren();for(const [name,k] of list){const o=document.createElement('div');o.className='metric';o.append(cell('span',name),cell('strong',Number(d.totals[k]||0).toLocaleString()));$('metrics').append(o)}
 table('countries',['Country','Visits','Unique'],d.countries,r=>[r.country==='ZZ'?'Unknown':countries.of(r.country)||r.country,r.visits,r.unique_visitors]);
 table('pages',['Page','Visits'],d.pages,r=>[names[r.page]||r.page,r.visits]);
 table('links',['Destination','Clicks'],d.links,r=>[names[r.target]||r.target,r.clicks]);
 table('sources',['Source','Visits','Unique'],d.sources,r=>[names[r.source]||r.source,r.visits,r.unique_visitors]);
 table('daily',['Date','Visits','Unique'],d.daily,r=>[r.day,r.visits,r.unique_visitors]);
 $('report').hidden=false;$('status').textContent='Updated '+new Date(d.as_of).toLocaleString();
}
let generation=0;
$('reportForm').onsubmit=async e=>{
 e.preventDefault();const gen=++generation,key=$('key').value.trim();$('load').disabled=true;$('status').textContent='Loading…';
 try{const r=await fetch(API+'/api/analytics/report?days='+encodeURIComponent($('days').value),{headers:{Authorization:'Bearer '+key},cache:'no-store',credentials:'omit'});if(gen!==generation)return;if(r.status===401){$('report').hidden=true;$('status').textContent='Invalid or unavailable analytics key.';return}if(!r.ok)throw Error();const d=await r.json();if(gen===generation)show(d)}catch{if(gen===generation){$('report').hidden=true;$('status').textContent='Unable to load analytics. Try again.'}}finally{if(gen===generation)$('load').disabled=false}
};
$('lock').onclick=()=>{generation++;$('key').value='';$('report').hidden=true;$('status').textContent='Locked';$('load').disabled=false;for(const id of ['metrics','countries','pages','links','sources','daily'])$(id).replaceChildren()};