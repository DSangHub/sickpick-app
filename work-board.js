const $=id=>document.getElementById(id), API='https://sickpick-api-production.up.railway.app';
const countries='US CA AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE'.split(' ');
const form=$('search'),country=$('country'),unit=form.elements.unit;
for(const c of countries){const o=document.createElement('option');o.value=c;country.append(o)}
function localizeCountries(){const names=new Intl.DisplayNames([spLanguage()],{type:'region'});for(const o of country.options)o.textContent=names.of(o.value)}
localizeCountries();const region=(()=>{try{return new Intl.Locale(navigator.language).region}catch{return null}})();
country.value=countries.includes(region)?region:'US';unit.value=country.value==='US'?'mi':'km';
country.addEventListener('change',()=>{unit.value=country.value==='US'?'mi':'km'});
window.addEventListener('sickpick-language',localizeCountries);
const status=s=>{spText($('boardStatus'),s);if(!s)$('boardStatus').textContent=''};
const text=(tag,value,cls)=>{const el=document.createElement(tag);el.textContent=value;if(cls)el.className=cls;return el};
function labelValue(parent,label,value){
  const line=document.createElement('p'),l=document.createElement('strong');line.append(l,document.createTextNode(': '+value));parent.append(line);spText(l,label);
}
function render(rows){
  const board=$('ads');board.replaceChildren();
  if(!rows.length){const p=document.createElement('p');board.append(p);spText(p,'No results found');return}
  for(const a of rows){
    const card=document.createElement('article');card.className='ad-card';board.append(card);
    const badge=text('span','','badge');card.append(badge);spText(badge,a.employment==='full-time'?'Full time':'Part time');
    card.append(text('h2',a.job_type),text('p',a.company,'business'),text('p',a.city+' · '+new Intl.DisplayNames([spLanguage()],{type:'region'}).of(a.country),'muted'));
    labelValue(card,'Experience desired',a.experience);labelValue(card,'Recruiting range',a.search_range+' '+a.unit);
    if(typeof a.distance_km==='number')labelValue(card,'Distance',new Intl.NumberFormat(spLanguage(),{maximumFractionDigits:1}).format(a.distance_km/(resultUnit==='mi'?1.609344:1))+' '+resultUnit);
    const url=new URL(a.url);if(url.protocol==='https:'){
      const link=document.createElement('a');link.href=url.href;link.target='_blank';link.rel='noopener noreferrer';link.className='btn';card.append(text('p',url.hostname,'hint'),link);spText(link,'Apply on business website');
    }
  }
}
let sequence=0, lastRows=[], resultUnit=unit.value;
async function load(near=false){
  if(!form.reportValidity())return;
  const id=++sequence;status('');const d=Object.fromEntries(new FormData(form));
  if(near){
    if(!navigator.geolocation){status('GPS unavailable');return}
    try{const p=await new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,{timeout:15000}));d.lat=Math.round(p.coords.latitude*100)/100;d.lon=Math.round(p.coords.longitude*100)/100}
    catch{if(id===sequence)status('Location permission denied or unavailable');return}
  }
  try{const r=await fetch(API+'/api/business-ads?'+new URLSearchParams(d));if(!r.ok)throw Error();const rows=await r.json();if(id===sequence){lastRows=rows;resultUnit=d.unit;render(rows);status('')}}
  catch{if(id===sequence){lastRows=[];$('ads').replaceChildren();status('Job ads could not be loaded.')}}
}
form.onsubmit=e=>{e.preventDefault();load()};$('nearby').onclick=()=>load(true);
window.addEventListener('sickpick-language',()=>{if(lastRows.length)render(lastRows)});
load();
