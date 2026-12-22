(()=>{
  const API='https://sickpick-api-production.up.railway.app/api/analytics/event';
  const page=location.pathname.endsWith('/portal.html')?'portal':location.pathname.endsWith('/work-board.html')?'work-board':'home';
  const privacyKey='sp-analytics-choice-v1', visitorKey='sp-analytics-visitor-v1', sourceKey='sp-analytics-source-v1';
  const read=(key,session=false)=>{try{return (session?sessionStorage:localStorage).getItem(key)}catch{return null}};
  const write=(key,val,session=false)=>{try{(session?sessionStorage:localStorage).setItem(key,val);return true}catch{return false}};
  const remove=(key,session=false)=>{try{(session?sessionStorage:localStorage).removeItem(key)}catch{}};
  const blocked=navigator.globalPrivacyControl===true||navigator.doNotTrack==='1'||window.doNotTrack==='1';
  let choice=blocked?'no':read(privacyKey), visitor=null, source=null, pageSent=false;
  const uuid=()=>globalThis.crypto?.randomUUID?.();
  function getSource(){
    const q=new URLSearchParams(location.search),s=(q.get('utm_source')||q.get('source')||'').toLowerCase();
    if(['qr','qrcode','qr-code'].includes(s))return 'qr';
    if(s||q.has('utm_campaign')||q.has('utm_medium'))return 'campaign';
    if(document.referrer){try{const host=new URL(document.referrer).hostname;if(host===location.hostname||host==='sickpick.org'||host==='www.sickpick.org')return read(sourceKey,true)||'direct';if(/(^|\.)(google\.[a-z.]+|bing\.com|duckduckgo\.com|yahoo\.com|yandex\.[a-z.]+)$/.test(host))return 'search';return 'referral'}catch{}}
    return read(sourceKey,true)||'direct';
  }
  function enable(){
    if(blocked||choice!=='yes')return false;
    visitor=read(visitorKey)||uuid();if(!visitor||!write(visitorKey,visitor))return false;
    source=getSource();write(sourceKey,source,true);return true;
  }
  function send(event,target='none'){
    if(blocked||choice!=='yes'||!visitor)return;
    const id=uuid();if(!id)return;
    const payload=JSON.stringify({id,visitor,event,page,target,source:source||'direct',consent:true});
    try{if(navigator.sendBeacon?.(API,new Blob([payload],{type:'text/plain'})))return}catch{}
    fetch(API,{method:'POST',headers:{'Content-Type':'text/plain'},body:payload,keepalive:true,credentials:'omit'}).catch(()=>{});
  }
  function view(){if(!pageSent&&enable()){pageSent=true;send('pageview')}}
  const style=document.createElement('style');style.textContent='.sp-analytics-panel{position:fixed;bottom:12px;left:12px;right:12px;max-width:620px;margin:auto;z-index:1100;background:#fffdf8;color:#242424;border:1px solid #d3cbb6;border-radius:14px;box-shadow:0 6px 24px #0003;padding:16px;font:14px/1.5 system-ui,sans-serif;box-sizing:border-box}.sp-analytics-panel[hidden]{display:none!important}.sp-analytics-panel p{margin:0 0 10px}.sp-analytics-panel button,.sp-analytics-settings{color:#202020;font:600 14px system-ui;cursor:pointer;border:1px solid #c8b77f;border-radius:8px;background:#fff;padding:9px 12px;margin:3px}.sp-analytics-panel .sp-allow{background:#ffd54f}.sp-analytics-settings{display:block;margin:14px auto 6px;font-size:12px;background:transparent;border:0;text-decoration:underline}.sp-analytics-panel button:focus-visible,.sp-analytics-settings:focus-visible{outline:2px solid #111;outline-offset:3px}';
  document.head.append(style);
  const box=document.createElement('aside');box.className='sp-analytics-panel';box.setAttribute('role','region');box.hidden=!!choice;
  const copy=document.createElement('p'),allow=document.createElement('button'),decline=document.createElement('button'),prefs=document.createElement('button');
  allow.type=decline.type=prefs.type='button';allow.className='sp-allow';prefs.className='sp-analytics-settings';
  box.append(copy,allow,decline);document.body.append(box,prefs);
  const translations={
    en:['Allow optional website analytics? SickPick counts visits, clicks and approximate countries to improve the site. No names or emails are collected.','Allow analytics','No thanks','Analytics preferences'],
    es:['¿Permitir estadísticas opcionales del sitio? SickPick cuenta visitas, clics y países aproximados para mejorar el sitio. No se recopilan nombres ni correos.','Permitir estadísticas','No, gracias','Preferencias de estadísticas'],
    fr:['Autoriser les statistiques facultatives ? SickPick compte les visites, les clics et les pays approximatifs pour améliorer le site. Aucun nom ni e-mail n’est collecté.','Autoriser','Non merci','Préférences de statistiques'],
    de:['Optionale Website-Statistik erlauben? SickPick zählt Besuche, Klicks und ungefähre Länder, um die Website zu verbessern. Namen und E-Mail-Adressen werden nicht erfasst.','Statistik erlauben','Nein danke','Statistik-Einstellungen'],
    nl:['Optionele webstatistieken toestaan? SickPick telt bezoeken, klikken en geschatte landen om de website te verbeteren. Er worden geen namen of e-mails verzameld.','Statistieken toestaan','Nee bedankt','Statistiekvoorkeuren']
  };
  function labels(){const l=window.spLanguage?.()||document.documentElement.lang||'en';const arr=translations[l]||translations.en.map(t=>window.spT?.(t)||t);[copy,allow,decline,prefs].forEach((el,i)=>el.textContent=arr[i]);box.setAttribute('aria-label',arr[3])}
  labels();window.addEventListener('sickpick-language',labels);
  function choose(val){
    choice=val;write(privacyKey,val);
    if(val==='no'){visitor=null;source=null;remove(visitorKey);remove(sourceKey,true);pageSent=false}
    else view();
    box.hidden=true;
  }
  allow.onclick=()=>choose('yes');decline.onclick=()=>choose('no');prefs.onclick=()=>{box.hidden=!box.hidden;if(!box.hidden)allow.focus()};
  if(blocked){box.hidden=true;prefs.hidden=true;remove(visitorKey);remove(sourceKey,true);return}
  window.addEventListener('pageshow',e=>{if(e.persisted){pageSent=false;view()}});view();
  function targetFor(a){
    const explicit=a.dataset.analyticsTarget;if(explicit)return explicit;
    try{const u=new URL(a.href,location.href);if(!['https:','http:'].includes(u.protocol))return 'other-link';
      if(u.hostname!==location.hostname&&u.hostname!=='www.sickpick.org'&&u.hostname!=='sickpick.org')return page==='work-board'?'apply-external':'other-link';
      if(u.hash==='#community')return 'community';if(u.hash==='#pricing')return 'pricing';if(u.hash==='#business-ad'||u.hash==='#business-ads')return 'business-ads';
      if(u.pathname.endsWith('portal.html'))return 'portal';if(u.pathname.endsWith('work-board.html'))return 'work-board';if(u.pathname==='/'||u.pathname.endsWith('index.html'))return 'home';
    }catch{}return 'other-link';
  }
  document.addEventListener('click',e=>{
    const a=e.target.closest?.('a[href]');if(a){const target=targetFor(a);send('link_click',target);if(['worker-profile','worker-registration','employer-registration'].includes(target))send('registration_click',target)}
    const register=e.target.closest?.('#register button');if(register){const role=document.querySelector('#register [name=role]')?.value;send('registration_click',role==='employer'?'employer-registration':'worker-registration')}
  },true);
  document.addEventListener('submit',e=>{if(e.target.id==='register'){const role=e.target.elements.role?.value;send('registration_submit',role==='employer'?'employer-registration':'worker-registration')}},true);
  window.addEventListener('sickpick-registration-success',e=>send('registration_success',e.detail==='employer'?'employer-registration':'worker-registration'));
})();