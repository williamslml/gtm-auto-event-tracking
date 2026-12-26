// Argoz: script genérico. Percibe y envía en bruto; la IA (backend) interpreta. Aplica recetas aprobadas.
(function(){
var S=document.currentScript||document.querySelector('script[src*="argoz.js"]');if(!S||!S.src)return;
var O=new URL(S.src).origin,SITE=S.getAttribute('data-site')||'demo',
DBG=(function(){try{var m=location.search.match(/argoz_debug(=(\w*))?/);if(m){if(m[2]==='0')sessionStorage.removeItem('az_dbg');else sessionStorage.setItem('az_dbg','1')}return sessionStorage.getItem('az_dbg')==='1'}catch(e){return /argoz_debug/.test(location.search)}})(),   /* el debug se mantiene en la sesión; ?argoz_debug=0 lo apaga */
ok=S.getAttribute('data-consent')!=='wait',
R={recipes:{},saturated:[],config:{}},SAT={},pend={},fires={},cover={},unres={},steps=[],seen={},net=[],inv=null,sent=0,dirty=0,LAST=null;
var INST=window.__argoz=window.__argoz||{};if(INST[SITE])return;INST[SITE]=1;   // instalado dos veces (GTM y HTML): solo trabaja el primero
var log=function(){DBG&&console.log.apply(console,['[argoz]'].concat([].slice.call(arguments)))};
// Panel de depuración: vive en argoz-debug.js y solo se carga con ?argoz_debug=1 (no pesa para los visitantes).
// Mientras carga, los eventos esperan en cola. PN = el panel (sus clics y textos no cuentan como del sitio).
var PN=null,PAPI=null,PQ=[];
function panel(label,obj,bad,note){if(!DBG)return;if(PAPI)PAPI.add(label,obj,bad,note);else if(PQ.length<50)PQ.push([label,obj,bad,note])}
if(DBG){try{var ds=document.createElement('script');ds.src=O+'/argoz-debug.js';ds.async=true;ds.onload=function(){if(!window.__argozDebug)return;PAPI=window.__argozDebug(function(h){PN=h});PQ.forEach(function(x){PAPI.add.apply(null,x)});PQ=[]};(document.head||document.documentElement).appendChild(ds)}catch(e){}}
window.dataLayer=window.dataLayer||[];
// Eventos que el sitio ya envía al dataLayer (GTM, plugins): solo el nombre, para avisar de duplicados en el dashboard.
var SITEEV={},SITESIG={},ARGLAST={},SITENEW=[],OWNSET=typeof WeakSet!=='undefined'?new WeakSet():null,DLI=0,DLX=null,CST=null,REG=0;   // DLX: último elemento revisado (GTM recorta el dataLayer y mueve los índices). CST: último consentimiento visto. REG: solo hay valores por defecto con reglas por región, y no se sabe cuál es la del visitante
function dlName(x){try{if(!x||typeof x!=='object')return null;if(x[0]==='event'&&typeof x[1]==='string')return x[1];var e=x.event;return typeof e==='string'&&!/^gtm\./.test(e)?e:null}catch(e){return null}}
// Estructura de un evento = nombres de sus parámetros (nunca valores), sin el envoltorio (ecommerce / event_data).
function dlKeys(x){try{var o=x[0]==='event'?(x[2]||{}):x,src=o.ecommerce&&typeof o.ecommerce==='object'?o.ecommerce:o.event_data&&typeof o.event_data==='object'?o.event_data:o,k=[];for(var p in src)if(p!=='event'&&p!=='event_name'&&p!=='source'&&p.indexOf('gtm.')!==0)k.push(p);return k.sort()}catch(e){return[]}}
function argKeys(d){return Object.keys(d||{}).filter(function(k){return k!=='source'}).sort()}
function dlScan(){try{var dl=window.dataLayer;if(DLI&&dl[DLI-1]!==DLX)DLI=dl.lastIndexOf(DLX)+1;while(DLI<dl.length){var x=DLX=dl[DLI++];if(x&&x[0]==='consent'&&x[2]&&x[2].analytics_storage){CST=x[2].analytics_storage==='granted';if(x[1]==='update')REG=0;else if(x[2].region)REG=1}if(OWNSET&&x&&typeof x==='object'&&OWNSET.has(x))continue;var n=dlName(x);if(!n||n.length>60)continue;var ks=dlKeys(x),sig=n+'|'+ks.join(',');
 SITESIG[n]={t:Date.now(),k:ks};if(!SITEEV[sig]){SITEEV[sig]=1;SITENEW.push({n:n,k:ks});dirty=1}
 if(REQ.hasOwnProperty(n)&&ADQ.length<50)ADQ.push({n:n,x:x});
 if(DBG){try{var cp={};if(x[0]==='event'){cp.event=x[1];if(x[2]&&typeof x[2]==='object')for(var kk in x[2])cp[kk]=x[2][kk]}else for(var kk2 in x)if(kk2.indexOf('gtm.')!==0)cp[kk2]=x[kk2];
  var al=ARGLAST[n],late=al&&Date.now()-al.t<5000&&al.k.join()===ks.join();panel('sitio',JSON.parse(JSON.stringify(cp)),0,late?'Argoz también lo envió hace un momento: llegó duplicado. Descártalo en el dashboard.':'')}catch(er){}}}}catch(e){}}
// Protección: si el sitio acaba de enviar el mismo evento con la misma estructura, Argoz no envía el suyo (opción dedupe_site, activa por defecto).
// since (solo "adopt"): desde cuándo cuenta lo que envió el sitio.
function siteDup(names,data,since){if((R.config||{}).dedupe_site===false)return false;dlScan();for(var i=0;i<names.length;i++){var sg=SITESIG[names[i]];if(sg&&(adopt()?sg.t>=since:Date.now()-sg.t<3000&&sg.k.join()===argKeys(data).join()))return true}return false}
// Política "adopt": manda el evento del sitio, aunque lleve otros parámetros. Argoz espera un momento antes de enviar el suyo, por si el
// del sitio llega después, y guarda lo que el sitio publica en la memoria del embudo para completar los pasos siguientes.
var ADQ=[],DEF=[];
function adopt(){return(R.config||{}).duplicate_policy==='adopt'&&!!OWNSET}
function adopted(){dlScan();if(!ok||!RDY)return;var l=ADQ;ADQ=[];if(adopt())l.forEach(function(a){try{var al=ARGLAST[a.n];if(al&&Date.now()-al.t<5000)return;
 var x=a.x[0]==='event'?a.x[2]||{}:a.x,src=isO(x.ecommerce)?x.ecommerce:isO(x.event_data)?x.event_data:x,d={};
 for(var k in src){if(k==='event'||SENSN.test(k)||k.indexOf('gtm.')===0)continue;var v=tidy(k,deep(src[k],k,0));if(k==='items'&&Array.isArray(v))v=v.filter(isO).map(function(i){for(var j in i)i[j]=tidy(j,i[j]);return i});if(v!=null)d[k]=v}
 if(d.transaction_id!=null&&consent())dupTx(a.n,d);remember(a.n,d)}catch(e){}})}   // su compra queda anotada: Argoz no la repite
setInterval(adopted,2000);window.addEventListener('pagehide',function(){if(HOLD)release();DEF.slice().forEach(function(f){f()});adopted()});
// Consentimiento: Consent Mode de Google y CMPs comunes. Sin consentimiento de analítica no se guarda memoria del embudo ni se
// envían muestras de valores (los pushes al dataLayer siguen: GTM aplica el consentimiento a sus etiquetas).
// data-consent="strict" (o la opción del dashboard): si no se reconoce el estado, se asume que NO hay consentimiento.
// cmp: true/false si el sitio dice su estado; null si no se reconoce ninguno.
function cmp(){dlScan();var st=REG?null:CST;   // con reglas por región no se sabe cuál es la del visitante hasta que responde
 if(st===null&&typeof window.OnetrustActiveGroups==='string')st=/,C0002,/.test(','+window.OnetrustActiveGroups+',');
 if(st===null&&window.Cookiebot&&window.Cookiebot.consent)st=!!window.Cookiebot.consent.statistics;
 if(st===null&&window.CookieConsent&&window.CookieConsent.consent)st=!!window.CookieConsent.consent.statistics;return st}
function consent(){try{var st=cmp();if(st!==null)return st;return !(REG||S.getAttribute('data-consent')==='strict'||(R.config&&R.config.consent==='strict'))}catch(e){return true}}
function start(){if(!ok){ok=true;onRoute()}}   // la página ya cargada también cuenta
window.addEventListener('argoz:consent',start);
// data-consent="wait": empieza cuando el gestor de consentimiento del sitio acepta la analítica, o con argoz:consent.
if(!ok)var CW=setInterval(function(){try{if(!ok&&cmp()===true)start()}catch(e){}if(ok)clearInterval(CW)},300);
var sid='x',cnt=0;try{sid=sessionStorage.getItem('az_s');if(!sid){sid=Math.random().toString(36).slice(2);sessionStorage.setItem('az_s',sid)}cnt=+sessionStorage.getItem('az_n')||0}catch(e){}
// Datos personales: correo; nombre tras un saludo; dirección; RUT/documento; teléfono (≥9 dígitos, que no sea fecha ni número con
// puntos de miles como 1.299.990).
var PII=[[/[\w.+-]+@[\w-]+\.[\w.]+/g,'[email]'],
 [/((?:[Hh]ola|[Gg]racias|[Bb]ienvenid[oa]s?|[Hh]i|[Hh]ello|[Tt]hanks|[Tt]hank you|[Ww]elcome)[,!¡]?\s+)([A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+){0,2})/g,'$1[nombre]'],   // "Gracias, Juan Pérez"
 [/\b(calle|av\.?|avda\.?|avenida|pasaje|pje\.?|camino|street|st\.|avenue|ave\.?|road|rd\.)\s+[^\d,\n]{2,40}?\s*#?\s*\d{1,5}\b/gi,'[dirección]'],
 [/\b\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]\b/g,'[id]'],   // RUT / documentos con dígito verificador
[/\+?\d[\d\s().-]{7,}\d/g,function(m){var t=m.trim();return m.replace(/\D/g,'').length<9||/^\d{1,2}[-\/.]\d{1,2}[-\/.]\d{2,4}$/.test(t)||/^\d{1,3}(\.\d{3})+$/.test(t)?m:'[phone]'}]];
function scrub(v){if(typeof v!=='string')return v;PII.forEach(function(p){v=v.replace(p[0],p[1])});return v.slice(0,100)}
// scrub forma parte de la huella (textos), así que no se cambia. Lo que sale del navegador pasa además por aquí: correos en una URL o
// cortados al final, y documentos con su etiqueta ("DNI: 45678912").
var PII2=PII.concat([[/[\w.+-]+%40[\w.%-]+/gi,'[email]'],[/[\w.+-]+@[\w.-]*$/,'[email]'],
 [/\b(dni|rut|c[eé]dula|nif|nie|ruc|cpf|cnpj|curp|cuit|cuil|pasaporte|passport)(\s*(?:n[°ºo.]*)?\s*[:#]?\s*)[A-Z]{0,4}\d[\w.-]{4,}/gi,'$1$2[id]'],
 [/\b(run|documento)(\s*(?:n[°ºo.]+\s*:?|[:#])\s*)[A-Z]{0,4}\d[\w.-]{4,}/gi,'$1$2[id]']]);   // palabras comunes: solo con separador
function mask(v){if(typeof v!=='string')return v;PII2.forEach(function(p){v=v.replace(p[0],p[1])});return v}
// Identificadores (GA4): un número largo es un id, no un teléfono, salvo que la página lo muestre como teléfono o venga escrito como tal
// (con +, espacios o paréntesis). Si lo leído lleva un dato personal, no hay id.
var IDK=/^(transaction_id|item_id|item_list_id|promotion_id|location_id)$/;
var TC=null;   // textos de teléfono de la página: se reutilizan un momento (una lista lee muchos ids seguidos)
function isTel(v){var ds=v.replace(/[-\/]/g,'').match(/\d{9,15}/g);if(!ds)return false;
 if(!TC||Date.now()-TC.at>500)TC={at:Date.now(),t:document.body.innerText,l:[].map.call(document.querySelectorAll('a[href^="tel:"],a[href*="wa.me/"]'),function(a){return a.getAttribute('href').replace(/\D/g,'')}).filter(function(h){return h.length>=8})};
 return ds.some(function(d){return TC.l.some(function(h){return h.slice(-d.length)===d||d.slice(-h.length)===h})||
  new RegExp('(?:\\+\\d{0,3}[\\s().-]*|(?:^|[^a-zà-ÿ])(?:tel[eé]fono|tel|phone|fono|celular|m[oó]vil|whatsapp)[\\s:.#°º+-]*)'+d.split('').join('[\\s().-]*')+'(?!\\d)','i').test(TC.t+'\n'+v)})}
// Un id es una sola pieza, con o sin rótulo delante ("Pedido 123"): con letras, o solo cifras en uno o dos grupos (2024-000123).
// Tres grupos cortos (987-654-321) se escriben así en los teléfonos.
function cleanId(v){var t=String(v).trim(),k=(t.match(/^(?:[^\d@+()]*[\s:#.])?([\w#\/-]+)$/)||[])[1]||(/\s/.test(t)?'':t),n=k.replace(/\D/g,'').length;
 if(!/[+()@]/.test(t)&&k&&(/[A-Za-z]/.test(k)||n>15||/^[\d#\/-]+$/.test(k)&&k.split(/[-\/]/).filter(Boolean).length<3)){
  for(var i=0,m=t;i<PII2.length;i++)if(PII2[i]!==PII[PII.length-1])m=m.replace(PII2[i][0],PII2[i][1]);return m!==t||isTel(t)?null:typeof v==='string'?t.slice(0,100):v}
 return mask(t)===t?t.slice(0,100):null}
// Valor que va a un parámetro (k = su nombre). Los numéricos se convierten después (tidy): ahí un precio largo no es un teléfono.
function clean(k,v){if(typeof v==='function')return null;if(IDK.test(k))return cleanId(v);if(typeof v==='string')return NUMK.test(k)?v:mask(v).slice(0,100);
 return typeof v==='number'&&v%1===0&&!NUMK.test(k)&&mask(String(v))!==String(v)?mask(String(v)):v}
// Objetos y listas leídos del sitio (variable global, almacenamiento, JSON-LD): se limpian por dentro y sin claves sensibles.
function deep(v,k,d){if(v==null)return v;if(typeof v!=='object')return typeof v==='string'&&NUMK.test(k)?(k!=='value'&&/^[\d.,\s]+$/.test(v)?v:mask(v).slice(0,100)):clean(k,v);if(d>5||v.nodeType||v===window)return null;
 if(Array.isArray(v))return v.slice(0,200).map(function(x){return deep(x,k,d+1)});var o={},n=0;for(var i in v){if(n++>60)break;if(!SENSN.test(i)&&typeof v[i]!=='function')o[mask(i)]=deep(v[i],i,d+1)}return o}
function hash(s){for(var h=5381,i=0;i<s.length;i++)h=(h*33^s.charCodeAt(i))>>>0;return h.toString(36)}
// Texto visible; si es un icono (menos de 3 letras) vale más su aria-label/title, y en imágenes su alt.
function txt(e){var t=String(e.innerText||e.value||'').replace(/\s+/g,' ').trim(),l=e.getAttribute&&(e.getAttribute('aria-label')||e.getAttribute('title'));if((!t||t.replace(/[^\wÀ-ÿ]/g,'').length<3)&&l)t=l;
 if(!t&&e.tagName==='IMG')t=e.alt||'';if(!t&&e.querySelector){var im=e.querySelector('img[alt]');if(im)t=im.alt}return String(t).replace(/\s+/g,' ').trim().slice(0,60)}
function q(x){try{return document.querySelector(x)}catch(e){}}
function ign(){var l=(R.config&&R.config.ignore)||[],p=route(location.pathname);return l.some(function(x){return new RegExp('^'+x.split('*').map(function(s){return s.replace(/[^\w\/:-]/g,'\\$&')}).join('.*')+'$').test(p)})}
function route(p){p=p.replace(/\/(\d[\w-]*|[0-9a-f]{8}-[0-9a-f-]{27})/gi,'/:id').replace(/^\/(es|en|pt|fr|de|it|nl|ca|eu|gl)(-[a-z]{2})?(?=\/|$)/i,'/:lang');var T=(R&&R.config&&R.config.templates)||[];for(var i=0;i<T.length;i++){var t=T[i],r=p.slice(t.length);if(p.indexOf(t)===0&&r&&r.indexOf('/')<0&&r!==':item')return t+':item'}return p}
// ---- ojos: red (método, ruta y estado; nunca contenido) ----
// rec: cada petición vista (método, ruta, estado; nunca contenido). Llega por el interceptor de fetch/XHR o, si la app guardó su propio
// fetch o usa otra vía, por PerformanceObserver (método '?'). Se deduplica por URL para no contarla dos veces.
var RSEEN={};
// Ruta de una petición sin sus identificadores (/api/orders/123 → /api/orders/:id): así se reconoce la próxima vez y el id no se envía.
function npath(p){return p.charAt(0)!=='/'?mask(p):mask(p.split('/').map(function(x){return/^\d/.test(x)||/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(x)||x.length>=8&&(x.match(/\d/g)||[]).length>=3?':id':x}).join('/'))}
function rec(m,u,s,perf){try{var a=new URL(u,location.href);if(a.origin===O&&/^\/(collect|recipes|report)/.test(a.pathname))return;
 if(perf){if(RSEEN[a.href]&&Date.now()-RSEEN[a.href]<5000)return}else RSEEN[a.href]=Date.now();
 var p=a.host===location.host?npath(a.pathname):mask(a.host);net.push({m:String(m).toUpperCase(),p:p,s:s,t:Date.now()});if(net.length>30)net.shift();check(String(m).toUpperCase(),p,s)}catch(e){}}
try{new PerformanceObserver(function(l){l.getEntries().forEach(function(e){if(/^(fetch|xmlhttprequest|beacon|other)$/.test(e.initiatorType)&&e.responseStatus)setTimeout(function(){rec('?',e.name,e.responseStatus,1)},60)})}).observe({type:'resource',buffered:false})}catch(e){}
// ---- confirmación de conversiones (cualquier stack) ----
// Una acción-conversión no se envía al hacer clic: espera a que la petición que la confirma responda 2xx. Si además hay texto de éxito
// (ok), exige que ese texto APAREZCA en pantalla después (muchos backends —WordPress, CF7, GraphQL— responden 200 aunque fallen).
var WAIT=[];
function hits(re){try{return(document.body.innerText.match(new RegExp(re,'gi'))||[]).length}catch(e){return 0}}
// Textos que aparecen o cambian mientras hay conversiones esperando: confirma aunque el aviso nuevo reemplace a uno igual.
var FRESH=[],TXTW=0;try{new MutationObserver(function(ms){if(!WAIT.length&&!TXTW)return;var now=Date.now();ms.forEach(function(m){var x=m.type==='characterData'?m.target.parentElement:m.target;
 if(x&&x.nodeType===1&&x!==PN&&!(PN&&PN.contains(x))){var t=(x.innerText||'').slice(0,300);if(t)FRESH.push({t:t,at:now})}});if(FRESH.length>80)FRESH=FRESH.slice(-80)})
 .observe(document.documentElement,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['style','class','hidden']})}catch(e){}
// El texto de éxito se compara también sin puntuación ("Gracias, revisa…" = "gracias revisa…").
function bare(t){return String(t).replace(/[^\w\sÀ-ÿ]/g,' ').replace(/\s+/g,' ').trim()}
function freshHit(re,since){try{var x=new RegExp(re,'i');return FRESH.some(function(f){return f.at>=since&&(x.test(f.t)||x.test(bare(f.t)))})}catch(e){return false}}
// Una respuesta confirma una acción por receta. Si hay varias esperas iguales (doble clic, reenvío impaciente) y salió bien, cuenta una;
// en el carrito cada clic suma, así que las demás esperan su propia respuesta. Si falla, solo se descarta la más antigua.
function check(m,p,s){var now=Date.now(),used={},hit=[],good=s>=200&&s<300;
 WAIT=WAIT.filter(function(w){if(now-w.t>20000){log('no emitido: sin respuesta',w.obj);return false}
  if(npath(w.c.p)!==p||(m!=='?'&&w.c.m&&w.c.m!==m))return true;if(used[w.fp])return!good||/^(add_to|remove_from)_cart$/.test(w.ev);
  used[w.fp]=1;hit.push(w);return false});
 hit.forEach(function(w){
 if(!(s>=200&&s<300)){log('no emitido: la petición falló',s);panel('push',{no_emitido:w.obj.event_name||w.obj.event,estado:s},1,'la petición falló');return}
 if(!w.c.ok)return emit(w.fp,w.re?w.re():w.obj,w.ev,w.data,w.since);
 TXTW++;var n=0,iv=setInterval(function(){if(freshHit(w.c.ok,w.t)||hits(w.c.ok)>w.base){clearInterval(iv);TXTW--;emit(w.fp,w.re?w.re():w.obj,w.ev,w.data,w.since)}else if(++n>25){clearInterval(iv);TXTW--;log('no emitido: respuesta 2xx pero sin mensaje de éxito');panel('push',{no_emitido:w.obj.event_name||w.obj.event,motivo:'sin mensaje de éxito'},1,'sin confirmación visible')}},150)})}
// ---- memoria del embudo (solo en el navegador del visitante, sessionStorage; nunca se envía a Argoz) ----
// Guarda los últimos valores de cada parámetro de ecommerce y el carrito acumulado con los add_to_cart.
// Si a un paso posterior (begin_checkout, view_cart, purchase…) le falta un dato obligatorio en su página, se completa desde aquí.
// El embudo real no es lineal (comprar directo, volver atrás, quitar productos, otra pestaña): nada depende del orden.
// Se guarda lo último de cada evento con su hora y el carrito; al completar se usa lo MÁS RECIENTE y lo de la página siempre manda.
// localStorage (compartido entre pestañas del sitio), caduca a las 24 h y se vacía al comprar. Nunca sale del navegador.
var LATER=/^(view_cart|begin_checkout|add_shipping_info|add_payment_info|purchase)$/,MKEY='az_mem_'+SITE;
function mem(){try{var M=JSON.parse(localStorage.getItem(MKEY));if(M&&Date.now()-M.t<864e5)return M}catch(e){}return{t:Date.now(),cart:[],ev:{},cur:null}}
function msave(M){try{M.t=Date.now();localStorage.setItem(MKEY,JSON.stringify(M))}catch(e){}}
function sum(items){var s=0;for(var i=0;i<items.length;i++){if(typeof items[i].price!=='number')return null;s+=items[i].price*(items[i].quantity||1)}return s}
function remember(ev,data){if(!ev||!data||!consent())return;try{var M=mem(),d={},k;for(k in data)if(k!=='source'&&k!=='transaction_id')d[k]=data[k];
 M.ev[ev]={d:d,t:Date.now()};if(typeof data.currency==='string')M.cur=data.currency;
 var key=function(i){return i.item_id||i.item_name};
 if(ev==='add_to_cart'&&data.items)data.items.forEach(function(i){var f=M.cart.filter(function(c){return key(c)===key(i)})[0];if(f)f.quantity=(f.quantity||1)+(i.quantity||1);else M.cart.push(JSON.parse(JSON.stringify(i)))});
 if(ev==='remove_from_cart'&&data.items)data.items.forEach(function(i){M.cart=M.cart.filter(function(c){if(key(c)!==key(i))return true;c.quantity=i.quantity?(c.quantity||1)-i.quantity:0;return c.quantity>0})});   // sin cantidad: se quitó la línea entera
 if(/^(view_cart|begin_checkout|add_shipping_info|add_payment_info)$/.test(ev)&&data.items&&data.items.length)M.cart=JSON.parse(JSON.stringify(data.items));   // la lista que muestra la página manda
 if(ev==='purchase'){M.cart=[];M.ev={}}
 msave(M)}catch(e){}}
// Lo más reciente de otro paso posterior (carrito/checkout) que tenga ese dato. Nunca un view_item/add_to_cart (son de un solo producto).
// Valor más reciente de un parámetro en CUALQUIER evento anterior (p. ej. la fecha de select_date para la reserva); opcionalmente de un evento concreto.
function recentAny(M,f,only){var best=null;for(var k in M.ev)if((!only||k===only)&&M.ev[k].d[f]!=null&&(!best||M.ev[k].t>best.t))best=M.ev[k];return best?best.d[f]:undefined}
function recent(M,ev,f){var best=null;for(var k in M.ev)if(k!==ev&&LATER.test(k)&&M.ev[k].d[f]!=null&&(!best||M.ev[k].t>best.t))best=M.ev[k];return best&&best.d[f]}
function mfill(ev,data){if(!LATER.test(ev)||!REQ[ev])return[];var M=mem(),used=[];
 REQ[ev].forEach(function(f){if(data[f]!=null&&!(Array.isArray(data[f])&&!data[f].length))return;if(f==='transaction_id')return;   // un id de pedido nunca se reutiliza
  if(f==='items'){var it=M.cart.length?M.cart:recent(M,ev,'items');if(it&&it.length){data.items=it;used.push(f)}}
  else if(f==='value'){var v=data.items&&data.items.length?sum(data.items):null;if(v==null)v=M.cart.length?sum(M.cart):null;if(v==null)v=recent(M,ev,'value');if(v!=null){data.value=v;used.push(f)}}
  else if(f==='currency'){if(M.cur){data.currency=M.cur;used.push(f)}}
  else{var x=recent(M,ev,f);if(x!=null){data[f]=x;used.push(f)}}});
 if(used.length)log('completado con pasos anteriores:',used);return used}
var VALS={},PRES=[];
// Presencia: para la salud de los eventos (punto 3). Busca en la página los elementos de los eventos activos que se esperan en esta
// ruta y avisa cuáles están y cuáles no. Los que aparecen solo tras una acción (menús, modales) se tratan en el servidor.
function errPage(){var h=q('h1');return /\b404\b|error\s*50\d|\b50\d\s*(error|internal|server)|no encontrad|not found|p[aá]gina de error|en mantenimiento|maintenance|service unavailable/i.test(document.title+' '+(h?h.textContent:''))}
function presence(){try{var path=mask(route(location.pathname)),key='az_pres_'+path;if(errPage()||sessionStorage.getItem(key))return;var want={},n=0;
 Object.keys(R.recipes||{}).forEach(function(fp){var r=R.recipes[fp];if(r.path===path&&r.act&&!r.preview){want[fp]=1;n++}});if(!n)return;sessionStorage.setItem(key,'1');
 var run=function(){var seen={},all=document.querySelectorAll('body *'),done=[];for(var i=0;i<all.length&&i<5000;i++){var el=clickable(all[i]);if(!el||done.indexOf(el)>-1)continue;done.push(el);try{var f=fpOf(el);if(want[f])seen[f]=1}catch(e){}}
  for(var j=0;j<document.forms.length;j++)try{var g=fpOf(document.forms[j]);if(want[g])seen[g]=1}catch(e){}
  PRES.push({path:path,seen:Object.keys(seen),miss:Object.keys(want).filter(function(f){return !seen[f]})});dirty=1};
 (window.requestIdleCallback||function(f){setTimeout(f,1500)})(function(){setTimeout(run,1200)})}catch(e){}}
function sample(fp,data){if(!consent())return;try{var v=VALS[fp]||(VALS[fp]={}),add=function(k,x){if(x==null||typeof x==='object')return;x=scrub(String(x)).slice(0,60);if(!x)return;var a=v[k]||(v[k]=[]);if(a.indexOf(x)<0&&a.length<20)a.push(x)};
 Object.keys(data||{}).forEach(function(k){if(k==='transaction_id'||k==='coupon')return;var x=data[k];if(k==='items'&&x&&x.length)x.slice(0,10).forEach(function(it){['item_name','item_category','item_brand','item_variant'].forEach(function(f){if(it&&it[f]!=null)add('items.'+f,it[f])})});else add(k,x)})}catch(e){}}
// Compras duplicadas: cada transaction_id (o, si no hay, total + productos + día) se envía una sola vez en este navegador.
function dupTx(ev,data){if(!/^(purchase|refund)$/.test(ev))return false;try{var k=ev+'|'+(data.transaction_id!=null?'t:'+data.transaction_id:'h:'+hash(JSON.stringify([data.value,(data.items||[]).map(function(i){return i.item_name||i.item_id}),new Date().toISOString().slice(0,10)]))),L=JSON.parse(localStorage.getItem('az_tx_'+SITE)||'[]');
 if(L.indexOf(k)>=0)return true;L.push(k);localStorage.setItem('az_tx_'+SITE,JSON.stringify(L.slice(-50)))}catch(e){}return false}
function emit(fp,obj,ev,data,since){put({fp:fp,obj:obj,ev:ev,data:data,since:since})}
// Un evento va al dataLayer de esta página o, en un iframe propio conectado, al de la página que lo contiene. Se cuenta donde se envía.
function put(m){if(HOLD)return HOLD.push(m);if(!adopt())return land(m);
 var f=function(){var i=DEF.indexOf(f);if(i<0)return;DEF.splice(i,1);land(m)};DEF.push(f);setTimeout(f,1500)}
function land(m){var cfg=R.config||{},obj=m.obj,ev=m.ev,data=m.data,fp=m.fp;if(siteDup([ev,obj.event_name].filter(Boolean),data,m.since)){cover[fp]=(cover[fp]||0)+1;dirty=1;panel('push',{no_emitido:ev,motivo:'el sitio ya lo envió'},1);return log('el sitio ya lo envió, no se duplica',ev)}
 if(BR){say(window.parent,BR,{t:'push',fp:fp,obj:obj,ev:ev,data:data,since:m.since});return remember(ev,data)}
 if(dupTx(ev,data)){panel('push',{no_emitido:ev,motivo:'ya se había enviado'},1);return log('duplicada, no se envía',ev)}if(OWNSET)OWNSET.add(obj);remember(ev,data);sample(fp,data);fires[fp]=(fires[fp]||0)+1;dirty=1;log('push',obj);panel('push',obj);dataLayer.push(obj);ARGLAST[ev]={t:Date.now(),k:argKeys(data)};if(obj.event_name)ARGLAST[obj.event_name]=ARGLAST[ev];
 if(cfg.clear_after&&cfg.clear_after.length){var c={};cfg.clear_after.forEach(function(x){c[x]=null});if(OWNSET)OWNSET.add(c);dataLayer.push(c)}}
var NAVT='navigate';try{NAVT=performance.getEntriesByType('navigation')[0].type||'navigate'}catch(e){}   // navigate | reload | back_forward
var _f=window.fetch;if(_f)window.fetch=function(i,o){var m=(o&&o.method)||(i&&i.method)||'GET',u=(i&&i.url)||i;return _f.apply(this,arguments).then(function(r){rec(m,u,r.status);return r},function(e){rec(m,u,0);throw e})};
var _o=XMLHttpRequest.prototype.open,_s=XMLHttpRequest.prototype.send;
XMLHttpRequest.prototype.open=function(m,u){this._a=[m,u];return _o.apply(this,arguments)};
XMLHttpRequest.prototype.send=function(){var x=this;x.addEventListener('loadend',function(){x._a&&rec(x._a[0],x._a[1],x.status)},{once:true});return _s.apply(this,arguments)};
// ---- ojos: estructura y aspecto ----
function sel(e){var p=[];for(var i=0;e&&e.nodeType===1&&i<4&&e!==document.body;i++,e=e.parentElement){var eid=e.getAttribute('id');if(eid){p.unshift('#'+CSS.escape(eid));break}var n=1,s=e;while((s=s.previousElementSibling))if(s.tagName===e.tagName)n++;p.unshift(e.tagName.toLowerCase()+':nth-of-type('+n+')')}return p.join('>')}
// Selector corto y estable (etiqueta + id o hasta 2 clases sin pinta de hash) para buscar cerca del elemento clicado.
function simple(n){var s=n.tagName.toLowerCase(),nid=n.getAttribute('id');if(nid)return s+'#'+CSS.escape(nid);var c=[].filter.call(n.classList,function(x){return!/\d{3}|^css-|^sc-|^jsx-|__[a-z0-9]{4,}$/i.test(x)}).slice(0,2);return s+(c.length?'.'+c.map(function(x){return CSS.escape(x)}).join('.'):'')}
// ---- bloque repetido (agnóstico al stack: no usa clases, atributos ni etiquetas semánticas) ----
// Sube desde el elemento hasta el contenedor que tiene "gemelos" (hermanos con la misma etiqueta y forma parecida)
// y al menos 2 textos: la tarjeta de un plan, un producto, una fila... sea Elementor, React o HTML a mano.
function kids(x){return[].map.call(x.children,function(c){return c.tagName})}
function twin(a,b){if(a.tagName!==b.tagName)return false;var x=kids(a),y=kids(b);if(!x.length&&!y.length)return true;var m=0,u=y.slice();x.forEach(function(t){var i=u.indexOf(t);if(i>=0){m++;u.splice(i,1)}});return m/Math.max(x.length,y.length,1)>=.5}
function itemOf(e){for(var a=e,i=0;a&&up(a)&&a!==document.body&&i<12;a=up(a),i++){var p=(a.parentNode&&a.parentNode.children)?a.parentNode:up(a),n=0;
 for(var j=0;j<p.children.length;j++)if(p.children[j]!==a&&twin(a,p.children[j]))n++;
 if(n&&texts(a,e).length>=2)return{el:a,twins:n}}
 // Sin bloques gemelos (p. ej. la ficha de un producto): el contenedor más cercano con al menos 3 textos y alguno con números.
 for(a=e,i=0;a&&a.parentElement&&a!==document.body&&i<8;a=a.parentElement,i++){var tx=texts(a,e,30);if(tx.length>=3&&tx.some(function(x){return/\d/.test(x.t)&&!x.self}))return{el:a,twins:0}}
 return null}
// Textos visibles del bloque, en orden, con su aspecto. Solo el texto propio de cada nodo (granular: "$39.990" y "/ mes" por separado).
function texts(box,e,max){var o=[];max=max||20;(function walk(n){for(var c=n.firstChild;c&&o.length<max;c=c.nextSibling){if(c.nodeType===3){var t=c.nodeValue.replace(/\s+/g,' ').trim();
 if(t&&n.getClientRects().length){var s=getComputedStyle(n);o.push({t:t.slice(0,80),fs:Math.round(parseFloat(s.fontSize)),fw:parseInt(s.fontWeight)||400,self:!!(e&&e.contains(n)),del:!!(n.closest&&n.closest('del,s,strike'))||/line-through/.test(s.textDecorationLine||s.textDecoration||'')})}}
 else if(c.nodeType===1&&c!==PN&&!/^(SCRIPT|STYLE|SVG|NOSCRIPT|TEMPLATE)$/.test(c.tagName))walk(c)}})(box);return o}
// "Ojos" de página: los textos más destacados que se ven (en orden de lectura) y los NOMBRES de los parámetros de la URL (nunca valores).
// Incluye los 8 textos más destacados y hasta 8 con números (totales, nº de pedido, fechas), en orden de lectura.
function pageView(){try{var all=texts(document.body,null,200),top=all.slice().sort(function(a,b){return b.fs-a.fs||b.fw-a.fw}).slice(0,8),nums=all.filter(function(x){return/\d/.test(x.t)&&top.indexOf(x)<0}).slice(0,8);
 return all.filter(function(x){return top.indexOf(x)>=0||nums.indexOf(x)>=0}).map(function(x){return{t:scrub(x.t),fs:x.fs}})}catch(e){return[]}}
// Filas repetidas de la página (líneas de carrito o de pedido) sin selectores: el grupo más grande de hermanos gemelos
// donde cada uno tiene al menos 2 textos y alguno con números.
// Todos los grupos candidatos: hermanos gemelos con ≥2 textos (alguno con números) y PARECIDOS entre sí
// (cantidad de textos similar): así un contenedor y la caja del total no pasan por "filas".
function rowGroups(){var out=[];[].forEach.call(document.body.querySelectorAll('*'),function(p){var k=p.children;if(k.length<2||k.length>60||p===PN||(PN&&PN.contains(p)))return;
 var used=[];for(var i=0;i<k.length;i++){if(used[i])continue;var g=[k[i]];for(var j=i+1;j<k.length;j++)if(!used[j]&&twin(k[i],k[j])){g.push(k[j]);used[j]=1}
  if(g.length<2)continue;var n=g.map(function(r){return texts(r,null,20)});
  if(!n.every(function(t){return t.length>=2&&t.some(function(x){return/\d/.test(x.t)})}))continue;
  var lens=n.map(function(t){return t.length});if(Math.min.apply(0,lens)/Math.max.apply(0,lens)<.6)continue;
  out.push({rows:g,n:Math.max.apply(0,lens)})}});
 return out.sort(function(a,b){return b.rows.length-a.rows.length||b.n-a.n})}
// Con patrón (match): el grupo cuyas filas TODAS lo cumplen (la IA lo elige viendo los candidatos). Sin patrón: el más grande.
function findRows(re){var gs=rowGroups();if(re){var x;try{x=new RegExp(re,'i')}catch(e){x=null}if(x){for(var i=0;i<gs.length;i++)if(gs[i].rows.every(function(r){return x.test(texts(r,null,20).map(function(t){return t.t}).join(' '))}))return gs[i].rows;return[]}}return gs.length?gs[0].rows:[]}
function rowsCtx(){try{var gs=rowGroups().slice(0,3);if(!gs.length)return null;return{count:gs[0].rows.length,sample:gs[0].rows.slice(0,2).map(function(x){return texts(x,null,12).map(function(y){return{t:scrub(y.t),fs:y.fs,fw:y.fw}})}),
 groups:gs.map(function(g){return{count:g.rows.length,sample:texts(g.rows[0],null,10).map(function(y){return scrub(y.t)})}})}}catch(e){return null}}
// Parámetros de la URL (query y #hash): nombre + FORMA del valor ("4 dígitos", "12 alfanum."), nunca el valor.
// Así la IA sabe que ?order=… o #pedido-… traen un id y puede leerlo en el momento del evento.
function vshape(v){v=String(v||'');if(!v)return'vacío';if(/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(v))return'uuid';if(/^\d+$/.test(v))return v.length+' dígitos';if(/^[\w-]+$/.test(v))return v.length+' alfanum.';return'texto'}
function qnames(){try{var o=[],seenk={};function add(k,v){if(TRK.test(k)||seenk[k])return;seenk[k]=1;o.push({name:k,shape:SENSN.test(k)?'(sensible)':vshape(v)})}
 new URLSearchParams(location.search).forEach(function(v,k){add(k,v)});
 var h=location.hash.replace(/^#/,'');if(h){if(h.indexOf('=')>0)new URLSearchParams(h).forEach(function(v,k){add('#'+k,v)});else add('#',h)}
 return o.slice(0,12)}catch(e){return[]}}
function itemCtx(e){try{var it=itemOf(e);if(!it)return null;return{twins:it.twins,texts:texts(it.el,e).map(function(x){return{t:scrub(x.t),fs:x.fs,fw:x.fw,num:/\d/.test(x.t),self:x.self}})}}catch(err){return null}}
// pick: elige un texto de una caja según su aspecto. Caja = la fila en curso (rows), el bloque del clic (item) o toda la página (page).
var ROW=null;
function pick(s,box){if(!box){if(ROW)box=ROW;else{var it=EL&&itemOf(EL);if(!it)return;box=it.el}}
 var all=texts(box,EL,box===document.body?200:30).filter(function(x){return (s.self||!x.self)&&!(x.del&&(s.pick==='number'||s.pick==='match'))}),r;   /* precio tachado (anterior) no cuenta */
 if(s.pick==='prominent'){r=all.slice().sort(function(a,b){return b.fs-a.fs||b.fw-a.fw})[s.n||0]}   // n=1: el segundo más destacado
 else if(s.pick==='number'){r=all.filter(function(x){return/\d/.test(x.t)})[s.n||0]}
 else if(s.pick==='match'){var re;try{re=new RegExp(s.pattern,'i')}catch(err){return}for(var i=0;i<all.length;i++){var m=all[i].t.match(re);if(m)return m[1]!=null?m[1]:all[i].t}
  // Etiqueta y valor suelen ir en nodos distintos ("Total: " + "$87.960", "$" + "24.990"): se prueba también sobre el texto seguido.
  var j=all.map(function(x){return x.t}).join(' ').match(re);return j?(j[1]!=null?j[1]:j[0]):undefined}
 else if(s.pick==='index'){r=all[s.n||0]}
 return r&&r.t}
function neighbors(e){var c=e,o=[];for(var i=0;i<3&&c.parentElement;i++)c=c.parentElement;[].slice.call(c.querySelectorAll('*')).forEach(function(n){if(o.length<12&&n!==e&&!n.children.length&&n.offsetParent){var t=n.textContent.trim();if(t&&t.length<40)o.push({sel:sel(n),near:simple(n),text:scrub(t)})}});return o}
function heading(e){var h=e.closest('section,article,main,form,div'),x=h&&h.querySelector('h1,h2,h3');return x?scrub(x.textContent.trim()).slice(0,60):''}
function visual(e){var r=e.getBoundingClientRect(),s=getComputedStyle(e);return{w:Math.round(r.width),h:Math.round(r.height),y:Math.round(r.top+scrollY),bg:s.backgroundColor,fs:s.fontSize}}
function describe(e){var tag=e.tagName.toLowerCase(),c={tag:tag,role:e.getAttribute('role')||'',type:e.type||'',text:scrub(txt(e)),path:route(location.pathname),title:scrub(document.title).slice(0,60),heading:heading(e),vis:visual(e),neighbors:neighbors(e),
  data:[].filter.call(e.attributes,function(a){return/^data-/.test(a.name)}).map(function(a){return a.name}).slice(0,8),   // solo nombres de atributos data-*, nunca valores
  item:itemCtx(e)};   // también formularios: en muchas tiendas cada tarjeta tiene su propio formulario de "agregar"
 if(tag==='a')c.href=/^https?:$/.test(e.protocol)?(e.host===location.host?route(e.pathname):e.host):e.protocol;
 if(tag==='form'){c.formId=e.getAttribute('id')||e.getAttribute('name')||'';   /* atributos, no propiedades: en Shopify un <input name=id> "tapa" form.id */ c.text='';c.fields=[].map.call(e.elements,function(f){return f.name&&f.type!=='hidden'?f.name+':'+(f.type||f.tagName.toLowerCase()):''}).filter(Boolean).join(',')}
 return c}
// Moneda declarada por la página (JSON-LD priceCurrency o meta de producto). Es un código, no un dato personal.
function ldCur(){var c=null;function f(x){if(c||!x||typeof x!=='object')return;if(Array.isArray(x))return x.forEach(f);if(typeof x.priceCurrency==='string')c=x.priceCurrency;for(var k in x)if(typeof x[k]==='object')f(x[k])}
 [].forEach.call(document.querySelectorAll('script[type="application/ld+json"]'),function(s){try{f(JSON.parse(s.textContent))}catch(e){}});
 if(!c){var m=q('meta[property="product:price:currency"],meta[property="og:price:currency"]');c=m&&m.content}return c&&/^[A-Za-z]{3}$/.test(c)?c.toUpperCase():null}
// Qué guarda el sitio en almacenamiento: SOLO nombres de claves y la forma del JSON (claves y tipos), nunca valores.
var SENSN=/token|session|auth|pass|secret|jwt|card|cvv|email|phone|user|login|csrf|key$/i;
function shape(v,d){   // solo tipos: ningún valor sale de aquí
 if(Array.isArray(v))return d>2?'array':[v.length?shape(v[0],d+1):'empty'];if(v&&typeof v==='object'){if(d>2)return'object';var o={},n=0;for(var k in v){if(n++>12)break;o[mask(k)]=SENSN.test(k)?'(sensible)':shape(v[k],d+1)}return o}return typeof v}
function stores(){var o={local:{},session:{},cookies:[]};try{[['local',localStorage],['session',sessionStorage]].forEach(function(p){for(var i=0;i<p[1].length&&i<30;i++){var k=p[1].key(i);if(/^(az_|argoz)/.test(k)||SENSN.test(k)||mask(k)!==k)continue;var v=p[1].getItem(k),j;try{j=JSON.parse(v)}catch(e){j=null}o[p[0]][k]=j!==null&&typeof j==='object'?shape(j,0):(isNaN(+v)?'string':'number')}})}catch(e){}
 try{document.cookie.split('; ').forEach(function(x){var k=x.split('=')[0];if(k&&!SENSN.test(k)&&mask(k)===k&&!/^(_ga|_gid|_fbp|_gcl|__cf|cf_)/.test(k)&&o.cookies.length<20)o.cookies.push(k)})}catch(e){}return o}
function ldTypes(){var j=[];function add(x){if(!x||typeof x!=='object')return;if(Array.isArray(x))return x.forEach(add);if(x['@graph'])add(x['@graph']);[].concat(x['@type']||[]).forEach(function(t){t=String(t);j.indexOf(t)<0&&j.push(t)})}
 [].forEach.call(document.querySelectorAll('script[type="application/ld+json"]'),function(s){try{add(JSON.parse(s.textContent))}catch(e){}});return j.slice(0,10)}
function inventory(){var m=[];[].forEach.call(document.querySelectorAll('meta[property],meta[name]'),function(x){m.push(x.getAttribute('property')||x.getAttribute('name'))});return{jsonld:ldTypes(),meta:m.slice(0,30)}}
// ---- ojos: qué cambió tras la acción (diff crudo) ----
// Cualquier stack muestra mensajes distinto: nodos nuevos, texto cambiado en un nodo existente (CF7) o un nodo oculto que pasa a verse.
// Se recoge el texto visible de todos esos casos, sin duplicados. Ventana de 2,5 s para backends lentos.
// La ventana de una acción termina cuando empieza la siguiente: así un clic rápido no se queda con el resultado de otro.
var ACTS=[];function cut(t0){for(var i=0;i<ACTS.length;i++)if(ACTS[i]>t0)return ACTS[i];return Infinity}
var EXT=[];   // solo la forma de los mensajes (claves y tipos) y el nombre del evento, nunca los demás valores
function word(d){return typeof d==='string'&&d.length<40&&/^[A-Za-z_:.-]+$/.test(d)}   // nombres de evento sí; tokens, ids y textos no
var EVK=/^(type|event|event_?name|action|method|status)$/i;
function mshape(d,dep,key){if(d==null)return'null';if(Array.isArray(d))return dep>2?'lista':[mshape(d[0],dep+1)];if(typeof d!=='object')return EVK.test(key||'')&&word(d)?d:typeof d;var o={},n=0;for(var k in d){if(n++>12)break;o[mask(k)]=SENSN.test(k)?'(sensible)':dep>2?typeof d[k]:mshape(d[k],dep+1,k)}return o}
// Orígenes permitidos (allowed_frame_origins): solo de ellos se leen valores de mensajes y se aceptan eventos.
var MSG=[],BR=null,HOLD=null,HI=0,KIDS=[],FRAMED=window.parent!==window;   // BR: origen de la página que nos contiene. KIDS: iframes conectados. HOLD: eventos que esperan a conectar
function allowed(o){return((R.config||{}).allowed_frame_origins||[]).indexOf(o)>=0}
function say(w,o,m){m.__argoz=SITE;try{w.postMessage(m,o)}catch(e){}}
// Iframe propio con este mismo script: comparte la sesión de la página que lo contiene y le entrega sus eventos. Los dos lados comprueban
// el origen del otro, así que ambos deben estar en la lista. Si nadie contesta en 10 s (o el iframe se
// cierra antes), los eventos se quedan en el iframe; sigue llamando por si la página acepta el consentimiento más tarde.
function hello(){if(HI||!FRAMED||!((R.config||{}).allowed_frame_origins||[]).length)return;HI=1;HOLD=[];var n=0;
 (function go(){if(BR)return;if(++n===20)release();say(window.parent,'*',{t:'hi'});setTimeout(go,n<20?500:5000)})()}
function release(){var h=HOLD||[];HOLD=null;h.forEach(put)}
function bridge(e){var d=e.data;if(!isO(d)||typeof d.__argoz!=='string')return false;if(d.__argoz!==SITE||!allowed(e.origin))return true;
 if(FRAMED&&e.source===window.parent){if(d.t==='sid'&&!BR&&HI&&typeof d.sid==='string'){BR=e.origin;sid=d.sid.slice(0,40);cnt=Math.max(cnt,Math.floor(+d.n)||0);release()}else if(BR&&d.t==='who')say(window.parent,BR,{t:'hi'});else if(BR&&(d.t==='n'||d.t==='sid'))cnt=Math.max(cnt,Math.floor(+d.n)||0);return true}
 // Si el iframe ya se cerró al llegar su mensaje, source viene vacío: vale solo para eventos de un iframe que estaba conectado.
 if(!ok||(e.source?e.source.parent!==window:d.t!=='push'||!KIDS.some(function(k){return k.o===e.origin})))return true;
 if(d.t==='hi'){unkid(e.source);KIDS.push({w:e.source,o:e.origin});say(e.source,e.origin,{t:'sid',sid:sid,n:cnt})}else if(d.t==='n')cnt=Math.max(cnt,Math.floor(+d.n)||0);
 else if(d.t==='push'&&isO(d.obj)&&typeof d.obj.event==='string'&&typeof d.ev==='string'&&/^[a-z0-9]{1,16}$/.test(d.fp))land({fp:d.fp,obj:d.obj,ev:d.ev,data:isO(d.data)?d.data:{},since:isFinite(d.since)&&d.since!==null?+d.since:Date.now()-3000});   // el iframe ya esperó
 return true}
function unkid(w){var n=KIDS.length;KIDS=KIDS.filter(function(k){return k.w!==w});return KIDS.length<n}
// Un iframe conectado que carga otra página puede haber cambiado de dominio: se olvida y, si sigue siendo Argoz, contesta y vuelve a conectar.
document.addEventListener('load',function(e){try{var w=e.target&&e.target.contentWindow;if(w&&unkid(w))say(w,'*',{t:'who'})}catch(x){}},true);
// Mensajes recientes, en memoria. Hasta conocer los orígenes permitidos se guardan todos, con un máximo por origen para que uno no borre a otro.
function keep(o,d){if(RDY){if(!allowed(o))return;MSG=MSG.filter(function(x){return allowed(x.o)})}var s=MSG.filter(function(x){return x.o===o});if(s.length>=20)MSG.splice(MSG.indexOf(s[0]),1);MSG.push({o:o,d:d});if(MSG.length>200)MSG.shift()}
window.addEventListener('message',function(e){try{if(e.source===window||bridge(e))return;var h='';try{h=new URL(e.origin).host}catch(x){}var d=e.data,sh=null;if(typeof d==='string'){try{d=JSON.parse(d)}catch(x){sh=word(d)&&/[a-z][A-Z]|[_:.-]/.test(d)?d:'texto'}}if(d&&typeof d==='object')keep(e.origin,d);EXT.push({k:'mensaje',h:h,s:sh||mshape(d,0),t:Date.now()});if(EXT.length>30)EXT.shift()}catch(x){}});
(function(){var wo=window.open;if(!wo)return;window.open=function(u){try{var h=new URL(u,location.href).host;if(h&&h!==location.host)EXT.push({k:'ventana',h:h,t:Date.now(),fp:LASTFP})}catch(e){}return wo.apply(this,arguments)}})();
var LASTFP=null;   // huella de la última acción (para asociarle lo que pasa al volver de una ventana emergente)
window.addEventListener('focus',function(){var p=EXT.filter(function(x){return x.k==='ventana'&&!x.back&&Date.now()-x.t<600000}).pop();if(!p)return;p.back=1;EXT.push({k:'vuelve de ventana',h:p.h,t:Date.now()});
 if(p.fp)outcome(function(o){o.ext=(o.ext||[]).concat([{k:'vuelve de ventana',h:p.h}]);track(p.fp,null,o,1)})});
function outcome(done){var u=location.pathname,t0=Date.now(),added=[],got={};
 function take(x){if(!x||x.nodeType!==1||added.length>=6||x===PN||(PN&&PN.contains(x))||Date.now()>=cut(t0))return;var t=scrub((x.innerText||'').replace(/\s+/g,' ').trim()).slice(0,80);if(t&&!got[t]){got[t]=1;added.push({role:x.getAttribute('role')||x.tagName.toLowerCase(),text:t})}}
 var mo=new MutationObserver(function(ms){ms.forEach(function(m){if(m.type==='childList')[].forEach.call(m.addedNodes,function(x){take(x.nodeType===3?m.target:x)});else if(m.type==='characterData')take(m.target.parentElement);else if(m.target.getClientRects().length&&(m.target.innerText||'').length<200)take(m.target)})});   // solo nodos pequeños: un cambio de clase en <body> no es un mensaje
 mo.observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['style','class','hidden','aria-hidden']});
 setTimeout(function(){mo.disconnect();var ex=EXT.filter(function(x){return x.t>=t0&&x.t<cut(t0)}).map(function(x){return{k:x.k,h:x.h,s:x.s}});done({url:location.pathname!==u?route(location.pathname):null,added:added,net:net.filter(function(n){return n.t>=t0&&n.t<cut(t0)}).map(function(n){return{m:n.m,p:n.p,s:n.s}}),ext:ex.length?ex:undefined})},2500)}
// ---- recetas ----
// Número desde texto en cualquier formato: "89,90 €"→89.9 · "$99.990"→99990 · "1.299.990"→1299990 · "1,299.50"→1299.5 · "1.299,50"→1299.5
// Si el texto trae varios ("3 x $10.000", "2 por 1: $9.990") no se juntan: vale el que va pegado a una moneda; si no, el primero con
// separadores; si no, el primero. "2x1" no es un número.
var CURS=null,ISO={};try{CURS=new RegExp('\\p{Sc}','u');Intl.supportedValuesOf('currency').forEach(function(c){ISO[c]=1})}catch(e){CURS=CURS||/[$€£¥]/}
function cur(t){return!!t&&(CURS.test(t)||/^[A-Z]\/\.?$/.test(t)||ISO[t]===1)}
function num(v){if(typeof v==='number')return v;var t=String(v).replace(/[\u00a0\u202f\u2009]/g,' '),re=/\d{1,3}([.,'’ ])\d{3}(?:\1\d{3})*(?:[.,]\d+)?(?!\d)|\d+(?:[.,]\d+)*|[.,]\d+/g,T=[],m;if(/^\s*\d+\s*[x×]\s*\d+\s*$/i.test(t))return NaN;
 while((m=re.exec(t))){var b=t.slice(0,m.index),a=t.slice(m.index+m[0].length),pre=(b.match(/([A-Z]\/\.?|[A-Z]{3}|[^\s\w-])\s*[-−]?\s*$/)||[])[1],post=(a.match(/^\s*([A-Z]{3}(?![A-Za-z])|[^\s\w])(?!\s*\d)/)||[])[1],
  P=T[T.length-1],gap=P&&t.slice(P.e,m.index),mid=gap&&(gap.match(/^\s*([A-Z]{3}|[^\s\w])\s*$/)||[])[1];pre=cur(pre);
  // Moneda entre dos números ("45 € 2 uds"): es del primero, salvo que ya tenga la suya, vaya pegada al segundo ("20 $100") o sea "cantidad $ precio".
  if(pre&&cur(mid)&&!P.pre&&!(/^\s.*\S$/.test(gap)||/^\s.*\s$/.test(gap)&&!/\D/.test(P.s)&&/\D/.test(m[0]))){P.c=true;pre=false}
  T.push({s:m[0],e:m.index+m[0].length,pre:pre,c:pre||cur(post),neg:/(^|[^\wÀ-ÿ.,)])[-−](?:[^\s\w-]|[A-Z]\/\.?|[A-Z]{3})?\s*$/.test(b)&&!/[-−]\s+$/.test(b)||/^\s*[-−]\s*(?:[^\s\w]|[A-Z]\/\.?|[A-Z]{3})?\s*$/.test(b)})}
 if(!T.length)return NaN;var p=T.filter(function(x){return x.c})[0]||T.filter(function(x){return/\D/.test(x.s)})[0]||T[0],s=p.s.replace(/['’ ]/g,''),d=s.lastIndexOf('.'),c=s.lastIndexOf(',');
 if(/^0?[.,]\d+$/.test(s))s=s.replace(',','.');                                         // 0.125: nunca son miles
 else if(d>=0&&c>=0)s=d>c?s.replace(/,/g,''):s.replace(/\./g,'').replace(',','.');      // ambos: el último es el decimal
 else if(c>=0)s=/,\d{3}$/.test(s)||(s.match(/,/g)||[]).length>1?s.replace(/,/g,''):s.replace(',','.');   // solo comas
 else if(d>=0&&(/\.\d{3}$/.test(s)||(s.match(/\./g)||[]).length>1))s=s.replace(/\./g,'');                // solo puntos de miles
 return(p.neg?-1:1)*parseFloat(s)}
function walk(o,p){for(var k=0,ps=p.split('.');o!=null&&k<ps.length;k++)o=Array.isArray(o)?o[0][ps[k]]:o[ps[k]];return o}
// EL = elemento clicado durante el disparo. near:true busca el selector subiendo desde EL (su tarjeta, fila o bloque)
// en vez de en toda la página, así cada botón de una lista lee sus propios datos.
var EL=null,SIGT=null,ROWFROM=0;   // ROWFROM: en scroll infinito, primera fila de la tanda nueva   // SIGT: valor de una señal sin elemento (p. ej. "75%" de un scroll)
function nearQ(x){if(!EL)return q(x);for(var a=EL;a&&a.nodeType===1;a=a.parentElement){try{var n=a.matches(x)?a:a.querySelector(x);if(n)return n}catch(e){return null}}return null}
// Atributo de un elemento. En campos, "value" es el valor ACTUAL (lo que eligió el visitante: cantidad, talla, opción),
// no el inicial del HTML; y solo de campos sin texto libre (nunca un correo o un nombre escrito).
function attrOf(n,a){if(a==='value'&&/^(INPUT|SELECT|TEXTAREA)$/.test(n.tagName)){if(n.tagName==='SELECT'||/^(number|range|hidden|radio|checkbox)$/.test(n.type))return n.value;return null}
 return n.getAttribute(a)||n[a]}
// sub_section: zona del clic por estructura (agnóstico): landmarks y roles, o pistas en id/clases (nav, menu, header, footer…);
// si no hay ninguna, el título del bloque. Valores fijos para que no haya variaciones.
var ZONES=[['modal','dialog,[role=dialog],[aria-modal=true]',/(modal|dialog|popup|drawer|lightbox|notification)/],['menu','nav,[role=navigation],[role=menu],[role=menubar]',/(^|[-_ ])(nav|navbar|menu)([-_ ]|$)/],
 ['cabecera','header,[role=banner]',/(^|[-_ ])(header|topbar|masthead)([-_ ]|$)/],['pie','footer,[role=contentinfo]',/(^|[-_ ])(footer|site-footer)([-_ ]|$)/],['lateral','aside,[role=complementary]',/(^|[-_ ])(sidebar|aside)([-_ ]|$)/],['formulario','form',null]];
function zoneOf(e){if(!e||e.nodeType!==1)return'contenido';try{for(var i=0;i<ZONES.length;i++)if(e.closest(ZONES[i][1]))return ZONES[i][0];
 for(var a=e,j=0;a&&a!==document.body&&j<10;a=a.parentElement,j++){var k=((a.id||'')+' '+(typeof a.className==='string'?a.className:'')).toLowerCase();for(var z=0;z<ZONES.length;z++)if(ZONES[z][2]&&ZONES[z][2].test(k))return ZONES[z][0]}
 var h=heading(e);return h?h.toLowerCase().slice(0,40):'contenido'}catch(err){return'contenido'}}
function val(s){try{switch(s.source){
 case'item':return pick(s);
 case'section':var sf=hash('route|'+route(location.pathname)),sm=(R.config&&R.config.sections)||{};return sm[sf]||(route(location.pathname)==='/'?'home':'otra');   // tipo de página (catálogo)
 case'zone':return zoneOf(EL);
 case'page':return pick(s,document.body);
 case'memory':var MM=mem();if(s.param==='cart_items')return MM.cart.length?MM.cart:undefined;return recentAny(MM,s.param,s.event);   // valor más reciente de un paso anterior (cualquier evento)
 case'rows':var E0=EL;EL=null;try{return findRows(s.match).slice(ROWFROM).map(function(row){ROW=row;var it={};try{for(var k in s.of){var x=tidy(k,resolve(s.of[k],k));if(x!=null)it[k]=x}}finally{ROW=null}return it}).filter(function(it){return Object.keys(it).length})}finally{EL=E0}   /* en un listado, EL es el contenedor: sus filas no son "el elemento clicado" */;
 case'element':if(!EL)return SIGT||undefined;if(s.attr)return attrOf(EL,s.attr);if(EL.tagName==='SELECT')return(EL.options[EL.selectedIndex]||{}).text;if(EL.tagName==='INPUT'&&/^(radio|checkbox)$/.test(EL.type))return flabel(EL);if(EL.tagName==='INPUT'&&EL.type==='range')return EL.value;return txt(EL);   // en filtros: la opción elegida, nunca texto escrito
 case'const':return s.value;
 case'dom':var Q=s.near?nearQ:q,n=Q(s.selector);if(!n)(s.fallbacks||[]).some(function(f){return(n=Q(f))});return n&&(s.attr?attrOf(n,s.attr):n.textContent.trim());
 case'meta':var m=q('meta[property="'+s.name+'"],meta[name="'+s.name+'"]');return m&&m.content;
 case'global':return walk(window,s.path);
 case'url_param':var up=new URLSearchParams(location.search).get(s.name);if(up==null&&location.hash.indexOf('=')>0)up=new URLSearchParams(location.hash.slice(1)).get(s.name.replace(/^#/,''));return up;
 case'path':var sg=location.pathname.split('/').filter(Boolean);if(s.pattern){var pm;try{pm=location.pathname.match(new RegExp(s.pattern,'i'))}catch(e){}return pm?(pm[1]!=null?pm[1]:pm[0]):undefined}return sg[s.index<0?sg.length+s.index:(s.index||0)];   // segmento de la ruta: /checkout/order-received/5025/
 case'url':var um;try{um=(location.pathname+location.search+location.hash).match(new RegExp(s.pattern,'i'))}catch(e){}return um?(um[1]!=null?um[1]:um[0]):undefined;
 case'storage':var v=(s.store==='session'?sessionStorage:localStorage).getItem(s.key);return s.path?walk(JSON.parse(v),s.path):v;
 case'cookie':var c=document.cookie.split('; ').filter(function(x){return x.indexOf(s.name+'=')===0})[0];return c&&decodeURIComponent(c.slice(s.name.length+1));
 case'message':if(!s.path||SENSN.test(s.path))return;for(var mi=MSG.length-1;mi>=0;mi--)if(allowed(MSG[mi].o)&&(!s.origin||s.origin===MSG[mi].o)){var mv=walk(MSG[mi].d,s.path);if(mv!=null)return mv}return;
 case'jsonld':var sc=document.querySelectorAll('script[type="application/ld+json"]');for(var i=0;i<sc.length;i++){var r=walk(JSON.parse(sc[i].textContent),s.path);if(r!=null)return r}return;
 case'array':return s.of.map(function(sub){var it={};for(var k in sub){var x=tidy(k,resolve(sub[k],k));if(x!=null)it[k]=x}return it});
}}catch(e){}}
// Cadena de respaldos: si la fuente principal no da valor, se prueban las de "or" en orden (página → URL → ruta → almacenamiento…).
function resolve(s,k){var v=resolve1(s,k);if(v==null&&s&&s.or)for(var i=0;i<s.or.length&&v==null;i++)v=resolve(s.or[i],k);return v}
// Tipos y cordura por nombre de parámetro: los numéricos salen como número; un nombre sin letras ni dígitos ("$", "×") se descarta.
var NUMK=/^(value|price|quantity|discount|tax|shipping|index|percent|depth|.*_(value|price|amount|count|qty|percent))$/,NAMEK=/^(item_name|item_id|item_brand|item_category\d?|item_variant|.*_(name|title|id))$/;
function tidy(k,v){if(v==null)return v;if(NUMK.test(k)&&typeof v==='string'){var n=num(v);return isFinite(n)?n:null}
 if(NAMEK.test(k)&&typeof v==='string'&&!/[A-Za-zÀ-ÿ0-9]/.test(v))return null;return v}
function resolve1(s,k){var v=val(s);if(v==null||v==='')return null;if(s.source==='array'||s.source==='rows'||(s.source==='memory'&&typeof v==='number'))return v;if(typeof v==='object')return deep(v,k,0);if(s.extract==='number'||s.type==='number'){v=num(v);return isFinite(v)?v:null}return clean(k,v)}
// Obligatorios GA4 por evento de ecommerce (igual que src/catalog.js).
var REQ={purchase:['transaction_id','currency','value','items'],refund:['transaction_id','currency','value','items'],add_to_cart:['currency','value','items'],remove_from_cart:['currency','value','items'],add_to_wishlist:['currency','value','items'],remove_from_wishlist:['currency','value','items'],view_item:['currency','value','items'],view_cart:['currency','value','items'],begin_checkout:['currency','value','items'],add_shipping_info:['currency','value','items'],add_payment_info:['currency','value','items'],view_item_list:['items'],select_item:['items']};
function fill(t,m){if(typeof t==='string')return t in m?m[t]:t;var o={};for(var k in t)o[k]=fill(t[k],m);return o}
// via: en páginas, si se llegó tras una acción (o desde otro sitio) y no por recarga/visita directa.
// later: en páginas, qué hacer si falta un obligatorio (el contenido puede pintarse después) en vez de darlo ya por no resuelto.
// ctx: contexto actual del elemento o la página, para el aviso de una receta que ya no lee un dato obligatorio.
function fire(fp,r,el,via,later,ctx){if(!ok)return;adopted();var since=Date.now()-3000;if(ctx&&ctx.tag==='route')since=Math.min(since,PGT);   // evento de página: cuenta todo lo enviado desde que empezó
 EL=el||null;var data={},k=0,cfg=R.config||{};
 for(var name in r.params){var v=tidy(name,resolve(r.params[name],name));if(v==null||(Array.isArray(v)&&!v.length))continue;if(name.length<=40&&k++<25)data[name]=v}
 var K=REQ[r.event]?'ecommerce':r.kind;   // un evento del esquema de ecommerce siempre sale con el envoltorio de ecommerce
 // Eventos de producto (GA4): value = suma de precio × cantidad de los items. En carrito/checkout/compra manda el total de la página
 // (puede incluir envío, impuestos o descuentos), así que ahí no se toca.
 if(/^(add_to_cart|remove_from_cart|view_item|select_item|add_to_wishlist|remove_from_wishlist)$/.test(r.event)&&data.items&&data.items.length){var sv=sum(data.items.map(function(i){return{price:i.price,quantity:i.quantity||1}}));if(sv!=null)data.value=sv}
 if(data.items&&data.items.length)data.items=data.items.filter(function(i){return i&&(i.item_id!=null||i.item_name!=null)});   // GA4: cada item con item_id o item_name
 if(LATER.test(r.event)&&DEF.length)DEF.slice().forEach(function(f){f()});   // el paso anterior, aún en espera, completa este
 if(REQ[r.event]){var mfilled=mfill(r.event,data),miss=REQ[r.event].filter(function(f){return data[f]==null});if(miss.length){if(later)return later();if(!r.preview){unres[fp]=(unres[fp]||0)+1;dirty=1;if(consent()||!LATER.test(r.event))report(fp,miss,ctx)}panel(r.preview?'simulación':'push',{no_emitido:r.out||r.event,faltan:miss},1);return log('no emitido, faltan:',miss)}}
 else if(cfg.source)data.source=cfg.source;
 var en=r.out||r.event;if(en.length>40){if(!r.preview){unres[fp]=(unres[fp]||0)+1;dirty=1}panel('push',{no_emitido:en,motivo:'nombre de más de 40 caracteres (límite de GA4)'},1);return}
 var cut100=function(o){for(var x in o){if(typeof o[x]==='string'&&o[x].length>100){o[x]=o[x].slice(0,100);log('recortado a 100 caracteres (GA4):',x)}}};cut100(data);if(data.items){data.items=data.items.slice(0,200);data.items.forEach(cut100)}
 var tpl=(cfg.template||{})[K]||(cfg.template||{}).custom||{event:'{{event}}'},m={'{{event}}':r.out||r.event,'{{params}}':data,'{{ecommerce}}':data},obj=fill(tpl,m);
 var cf=r.confirm,note=cf?(cf.from?'Solo cuenta tras una acción.':'Se enviará cuando el sitio confirme.'):'';
 if(mfilled&&mfilled.length)note=(note?note+' · ':'')+'Completado con pasos anteriores: '+mfilled.join(', ');
 if(r.preview){log('simulación (propuesto, sin enviar)',obj,note);return panel('simulación',obj,0,note)}   // solo debug: no toca el dataLayer
 if(cf&&cf.from&&!via){log('no emitido: recarga o visita directa',obj);return panel('push',{no_emitido:obj.event_name||obj.event,motivo:'recarga o visita directa'},1)}
 if(cf&&cf.p){WAIT.push({since:since,fp:fp,obj:obj,ev:r.event,data:data,re:function(){var e0=EL,add=0;EL=el||null;try{for(var nm in r.params)if(data[nm]==null){var v2=tidy(nm,resolve(r.params[nm],nm));if(v2!=null&&!(Array.isArray(v2)&&!v2.length)){data[nm]=v2;add=1}}}catch(e){}EL=e0;if(add)log('leídos al confirmar:',data);return add?fill(tpl,{'{{event}}':r.out||r.event,'{{params}}':data,'{{ecommerce}}':data}):obj},c:cf,t:Date.now(),base:cf.ok?hits(cf.ok):0});log('esperando confirmación',cf);return panel('espera',obj,0,note)}
 emit(fp,obj,r.event,data,since)}
// ---- seguimiento y envío por lotes (un paquete por sesión) ----
// more=1: solo añade el resultado a una acción ya registrada (no cuenta un paso nuevo)
function track(fp,c,o,more){if(!more){cnt++;try{sessionStorage.setItem('az_n',cnt)}catch(e){}if(BR)say(window.parent,BR,{t:'n',n:cnt});KIDS.forEach(function(k){say(k.w,k.o,{t:'n',n:cnt})});steps.push({fp:fp,n:cnt});if(steps.length>100)steps.shift()}dirty=1;
 if(SAT[fp])return;var k=fp+(o?hash(JSON.stringify(o)):'');if(seen[k])return;seen[k]=1;pend[fp]={fp:fp,ctx:c||(pend[fp]&&pend[fp].ctx),outcome:o||(pend[fp]&&pend[fp].outcome)}}
var INTERNAL=(function(){try{var m=location.search.match(/argoz_internal=(\d)/);if(m){if(m[1]==='1')localStorage.setItem('az_int','1');else localStorage.removeItem('az_int')}return localStorage.getItem('az_int')==='1'}catch(e){return false}})(),
 BOT=/bot|crawl|spider|slurp|headless|lighthouse|pagespeed|prerender/i.test(navigator.userAgent||'');
// Paquetes por enviar. El navegador admite 64 KB en vuelo al salir de la página: se divide, y lo que no salió (sin cupo, sin red, error
// del servidor) espera en esta pestaña y se envía en el siguiente intento o en la página siguiente.
var QK='az_q_'+SITE,Q=[],FLY=null,MAXP=60000,RAW=/^(site|sid|fp|sel|near|formId)$/;   // RAW: identificadores y selectores, no se enmascaran
function qload(){try{var x=JSON.parse(sessionStorage.getItem(QK)||'[]');Q=Array.isArray(x)?x:[]}catch(e){}}qload();
// El paquete en vuelo (FLY) también se guarda: si la página se cierra a medias se repite, que es mejor que perderlo.
function qsave(){Q=Q.slice(-10);try{var x=FLY?[FLY].concat(Q):Q;if(x.length)sessionStorage.setItem(QK,JSON.stringify(x));else sessionStorage.removeItem(QK)}catch(e){}}
function pack(p){return JSON.stringify(p,function(k,v){return RAW.test(k)?v:mask(v)})}
function drain(bye){while(Q.length){var sentB=false;try{sentB=!!navigator.sendBeacon&&navigator.sendBeacon(O+'/collect',new Blob([Q[0]],{type:'text/plain'}))}catch(e){}if(!sentB)break;Q.shift()}
 if(Q.length&&!FLY){var b=FLY=Q.shift(),back=function(){FLY=null;Q.unshift(b);qsave()};
  try{_f.call(window,O+'/collect',{method:'POST',keepalive:!!bye||document.visibilityState==='hidden',headers:{'content-type':'text/plain'},body:b}).then(function(r){if(r.status>=500||r.status===429)return back();FLY=null;qsave();if(Q.length)drain()},back)}catch(e){back()}}
 qsave()}
function flush(bye){if(!ok||!dirty&&!Q.length)return;if(INTERNAL||BOT){dirty=0;pend={};fires={};cover={};unres={};steps=[];VALS={};PRES=[];SITENEW=[];return}
 if(dirty){var items=Object.keys(pend).map(function(k){return pend[k]}),p={site:SITE,sid:sid,items:[],fires:fires,unresolved:unres,steps:steps};if(!sent&&inv)p.inv=inv;if(Object.keys(VALS).length)p.vals=VALS;if(SITENEW.length)p.dl=SITENEW;if(PRES.length)p.pres=PRES;if(Object.keys(cover).length)p.covered=cover;
  var size=new Blob([pack(p)]).size;items.forEach(function(it){var n=new Blob([pack(it)]).size+1;if(p.items.length&&size+n>MAXP){Q.push(pack(p));p={site:SITE,sid:sid,items:[],fires:{},unresolved:{},steps:[]};size=200}p.items.push(it);size+=n});Q.push(pack(p));
  pend={};fires={};cover={};unres={};steps=[];VALS={};PRES=[];SITENEW=[];dirty=0;sent=1;log('enviado',items.length,'huellas')}
 drain(bye===true)}
// Receta que ya no lee un dato obligatorio: se avisa una vez por sesión con el contexto actual, para que la IA proponga otra.
function report(fp,miss,c){try{if(INTERNAL||BOT)return;var L=[];try{L=JSON.parse(sessionStorage.getItem('az_rep')||'[]')}catch(e){}if(!Array.isArray(L))L=[];if(REPD[fp]||L.indexOf(fp)>=0)return;REPD[fp]=1;L.push(fp);try{sessionStorage.setItem('az_rep',JSON.stringify(L))}catch(e){}
 var p={site:SITE,sid:sid,fp:fp,missing:miss};if(c){c.rows=rowsCtx();c.view=pageView();c.currency=ldCur();c.stores=stores();p.ctx=c}
 var b=pack(p);if(new Blob([b]).size>MAXP){delete p.ctx;b=pack(p)}var sentB=false;try{sentB=!!navigator.sendBeacon&&navigator.sendBeacon(O+'/report',new Blob([b],{type:'text/plain'}))}catch(e){}
 if(!sentB)_f.call(window,O+'/report',{method:'POST',keepalive:true,headers:{'content-type':'text/plain'},body:b}).catch(function(){})}catch(e){log('error al avisar',e&&e.message)}}
var REPD={};
window.argozFlush=flush;
if(DBG)window.argozFp=function(el){return fpFor(el,describe(el))};
if(DBG)window.argozResolve=function(sp,el){EL=el||null;try{return resolve(sp)}finally{EL=null}};   // depuración: probar una receta   // depuración: ver la huella de un elemento
document.addEventListener('visibilitychange',function(){document.visibilityState==='hidden'&&flush()});window.addEventListener('pagehide',function(){giveUp();flush(true)});
window.addEventListener('pageshow',function(e){if(e.persisted){FLY=null;qload()}});   // al volver atrás, lo que otra página ya envió no se repite
if(Q.length)setTimeout(flush,0);
if(DBG)setInterval(flush,4000);
// Huella: los dígitos del texto no cuentan ("Carrito (2)" = "Carrito (3)", "Añadir – $24.990" = "Añadir – $19.990").
// Botones de valor repetidos sin enlace (días, horas, tallas, pestañas, compartir): todo el grupo es UNA huella y
// el botón concreto se lee con {source:'element'}. Los enlaces no se agrupan (su destino ya los distingue).
function group(el,c){try{if(c.href||c.tag==='form'||!el.parentElement)return null;var p=el.parentElement,sib=[].filter.call(p.children,function(x){return x!==el&&twin(x,el)});
 if(sib.length<2)return null;return{key:'grp|'+c.tag+'|'+c.role+'|'+c.type+'|'+sel(p),count:sib.length+1,options:sib.slice(0,6).map(function(x){return scrub(txt(x))})}}catch(e){return null}}
// Huella de un clic. 1) botones gemelos en el mismo contenedor → una huella para el grupo; 2) elemento dentro de un bloque que se
// repite (tarjetas de un listado) → huella por estructura (posición dentro de la tarjeta + lista), sin texto ni enlace, para que
// todo el listado sea un solo evento; 3) si no, rasgos del elemento (texto con números normalizados, destino, campos).
function cmpKey(el,c){if(c.tag==='form')return null;var it=itemOf(el);if(!it||it.twins<1||!it.el.parentElement)return null;var path=[];
 for(var a=el,i=0;a&&a!==it.el&&i<8;a=up(a),i++){var t=a.tagName,n=1;for(var b=a.previousElementSibling;b;b=b.previousElementSibling)if(b.tagName===t)n++;path.unshift(t.toLowerCase()+n)}   /* posición entre hermanos del mismo tipo: distingue el enlace del producto del botón de carrito */return{key:'cmp|'+c.tag+'|'+(c.role||'')+'|'+(c.type||'')+'|'+path.join('>')+'|'+sel(it.el.parentElement),count:it.twins+1}}
function fpFor(el,c){var g=group(el,c),k=g?null:cmpKey(el,c);return{g:g,cmp:k,fp:g?hash(g.key):k?hash(k.key):hash([c.tag,c.role,c.type,(c.text||'').replace(/\d+/g,'#'),c.href,c.fields].join('|'))}}
function fpOf(el){return fpFor(el,describe(el)).fp}   // usada por "Ver en el sitio" y por la comprobación de presencia
function handle(el){if(!ok||ign())return;var c=describe(el),F=fpFor(el,c),g=F.g,fp=F.fp;if(g)c.group={count:g.count,options:g.options};if(F.cmp)c.cmp={count:F.cmp.count};
 ACTS.push(Date.now());if(ACTS.length>50)ACTS.shift();
 if(!SAT[fp]&&!seen[fp]){c.rows=rowsCtx();c.view=pageView();c.currency=ldCur();c.stores=stores()}   // contexto caro solo la primera vez en la sesión
 var RW=itemOf(el),rb=RW&&RW.twins?rowNums(RW.el):null,nb=RW&&RW.twins?RW.twins+1:0;LASTFP=fp;
 if(R.recipes[fp])fire(fp,R.recipes[fp],el,null,null,c);
 LAST={x:c.text||c.href||c.formId||c.fields||c.tag,t:Date.now()};
 try{sessionStorage.setItem('az_prev',JSON.stringify({fp:fp,t:LAST.t,x:LAST.x}))}catch(e){}
 track(fp,c,null);   // se registra ya: si la acción navega, la página se descarga antes de ver el resultado
 outcome(function(o){try{sessionStorage.removeItem('az_prev')}catch(e){}
  if(rb){var gone=!RW.el.isConnected,ra=gone?null:rowNums(RW.el),na=gone||!RW.el.parentElement?nb-1:RW.el.parentElement.children.length;if(gone||ra.join()!==rb.join())o.row={removed:gone,before:rb,after:ra,rows_before:nb,rows_after:na}}
  track(fp,null,o,1)})}
// Números visibles de una fila (cantidades, precios) y valores de sus campos numéricos: para ver si la acción cambió la fila.
function rowNums(el){var o=texts(el,null,20).filter(function(x){return/\d/.test(x.t)}).map(function(x){return scrub(x.t).slice(0,20)});[].forEach.call(el.querySelectorAll('input[type=number],select'),function(i){if(/^\d+$/.test(i.value))o.push('campo:'+i.value)});return o.slice(0,8)}
// Clics: controles conocidos y, si no hay ninguno, cualquier cosa que se comporte como clicable (cursor de mano, onclick,
// tabindex): imágenes de galería, tarjetas, pestañas hechas con div… Funciona con cualquier stack.
var CTL='a,button,summary,[role=button],[role=tab],[role=link],[role=menuitem],[role=option],[role=switch],input[type=submit],input[type=button]';
function up(n){return n.parentElement||(n.getRootNode&&n.getRootNode()!==document&&n.getRootNode().host)||null}   // padre, cruzando Shadow DOM
function clickable(t){var el=t.closest&&t.closest(CTL);if(el)return el;for(var b=t,j=0;b&&j<8;b=up(b),j++)if(b.nodeType===1&&b.matches&&b.matches(CTL))return b;
 for(var a=t,i=0;a&&a.nodeType===1&&a!==document.body&&i<4;a=up(a),i++){try{if(a.hasAttribute('onclick')||a.tabIndex>=0&&a.tagName!=='INPUT'||/^(pointer|zoom-in|zoom-out)$/.test(getComputedStyle(a).cursor))return a}catch(e){}}return null}
// Un fallo de Argoz nunca llega a la consola ni a la página.
function safe(f){return function(e){try{f(e)}catch(x){log('error',x&&x.message)}}}
var submitted=safe(function(e){handle(e.target)});
document.addEventListener('click',safe(function(e){dlScan();setTimeout(dlScan,0);var t=(e.composedPath&&e.composedPath()[0])||e.target;if(PN&&(PN.contains(t)||(e.composedPath&&e.composedPath().indexOf(PN)>=0)))return;
 var rt=t.getRootNode&&t.getRootNode();if(rt&&rt.host&&!rt.__az){rt.__az=1;rt.addEventListener('submit',submitted,{capture:true,passive:true})}   // "submit" no sale de un Shadow DOM: se escucha dentro
 var el=clickable(t);if(el&&!(el.type==='submit'&&el.form))handle(el)}),{capture:true,passive:true});
document.addEventListener('submit',submitted,{capture:true,passive:true});

// ---- señales sin clic (scroll, video, iframes, filtros, vistas de listas) ----
// Cada una es una "huella" más: la IA decide si vale algo y cómo llamarla. text distingue la variante (75%, complete, host…).
function pkind(){var t=ldTypes().filter(function(x){return!/^(WebSite|WebPage|Organization|Corporation|LocalBusiness|BreadcrumbList|SiteNavigationElement|SearchAction|ImageObject|Person)$/.test(x)})[0],og=q('meta[property="og:type"]');return t||(og&&og.content!=='website'&&og.content)||'page'}
function sig(tag,el,text,key,extra){if(!ok||ign())return;try{var fp=hash(tag+'|'+key);
 if(R.recipes[fp]){SIGT=String(text||'');try{fire(fp,R.recipes[fp],el,true)}finally{SIGT=null}}
 if(SAT[fp]||seen[fp])return track(fp,null,null);
 var c={tag:tag,role:'',type:'',text:scrub(String(text||'')).slice(0,60),path:route(location.pathname),title:scrub(document.title).slice(0,60),heading:el?heading(el):'',types:ldTypes(),view:pageView(),currency:ldCur()};
 for(var k in extra)c[k]=extra[k];if(el&&el.nodeType===1){c.item=itemCtx(el);c.data=[].filter.call(el.attributes,function(a){return/^data-/.test(a.name)}).map(function(a){return a.name}).slice(0,8)}
 track(fp,c,null)}catch(e){log("error en señal",tag,e&&e.message)}}
// Filtros y opciones: desplegables, casillas y opciones (nunca campos de texto). Solo la etiqueta del campo y la opción elegida.
function flabel(el){var l=el.id&&q('label[for="'+CSS.escape(el.id)+'"]')||el.closest('label');return txt(l||el.closest('fieldset')||el)||el.getAttribute('aria-label')||el.name||''}
document.addEventListener('change',safe(function(e){var el=e.target;if(!el||!/^(SELECT|INPUT)$/.test(el.tagName))return;if(el.tagName==='INPUT'&&!/^(radio|checkbox|range)$/.test(el.type))return;
 var lab=el.tagName==='SELECT'?(el.getAttribute('aria-label')||el.name||flabel(el)):(el.type==='radio'?(el.name||flabel(el)):flabel(el));
 sig('change',el,lab,el.tagName+'|'+el.type+'|'+(el.name||lab),{choice:scrub(el.tagName==='SELECT'?(el.options[el.selectedIndex]||{}).text||'':flabel(el)).slice(0,60)})}),{capture:true,passive:true});
// Scroll por umbrales, por tipo de página (artículo, producto, página…), no por URL.
var SC={};function scrolled(){var h=Math.max(document.documentElement.scrollHeight,document.body.scrollHeight)-innerHeight;if(h<200)return;var d=(scrollY/h)*100;log('scroll',Math.round(d)+'%',ok,ign());
 [25,50,75,90].forEach(function(t){if(d>=t&&!SC[t]){SC[t]=1;sig('scroll',null,t+'%',t+'|'+pkind(),{depth:t})}})}
var st=0;addEventListener('scroll',function(){if(st)return;st=setTimeout(function(){st=0;scrolled()},300)},{passive:true});
// Video HTML5 (los eventos de medios no burbujean, pero se capturan en document).
function vlabel(v){var s=v.currentSrc||v.src||'';return v.getAttribute('title')||v.getAttribute('aria-label')||heading(v)||s.split('/').pop().split('?')[0]}
document.addEventListener('play',function(e){var v=e.target;if(!v||v.tagName!=='VIDEO'&&v.tagName!=='AUDIO')return;if(!v.__az){v.__az={};sig('video',v,'start','start',{media:vlabel(v),duration:Math.round(v.duration||0)})}},true);
document.addEventListener('timeupdate',function(e){var v=e.target;if(!v||!v.__az||!v.duration)return;var p=v.currentTime/v.duration*100;[25,50,75].forEach(function(t){if(p>=t&&!v.__az[t]){v.__az[t]=1;sig('video',v,'progress '+t+'%','progress|'+t,{media:vlabel(v),percent:t})}})},true);
document.addEventListener('ended',function(e){var v=e.target;if(!v||!v.__az)return;sig('video',v,'complete','complete',{media:vlabel(v)})},true);
// Iframes (YouTube, Vimeo, mapas, pasarelas): su interior es invisible, pero se nota cuando el usuario entra a interactuar.
addEventListener('blur',function(){setTimeout(function(){var f=document.activeElement;if(!f||f.tagName!=='IFRAME')return;var host='';try{host=new URL(f.src,location.href).host}catch(e){}
 if(f.__az)return;f.__az=1;sig('frame',f,f.title||host,host===location.host?'own|'+f.title:host,{host:host===location.host?'(mismo dominio)':host})},0)});
// Vista de listas: cuando un listado repetido (productos, propiedades, artículos) entra en pantalla.
var LIO=null,LMO=null;   // observadores del listado de la página actual
function watchLists(pg,n){try{if(pg!==PG||!('IntersectionObserver' in window))return;var r=findRows();if(r.length<3){if(n<3)setTimeout(function(){watchLists(pg,n+1)},1000);return}var box=r[0].parentElement;
 var io=LIO=new IntersectionObserver(function(es){es.forEach(function(x){if(x.isIntersecting){io.disconnect();sig('list',box,r.length+' elementos','list|'+pkind(),{count:r.length,rows:rowsCtx()});more(box,r.length)}})},{threshold:.3});io.observe(box)}catch(e){}}
// Cuando la lista crece (scroll infinito, "cargar más"): se envía solo la tanda nueva.
function more(box,n0){try{var sent=n0,mo=LMO=new MutationObserver(function(){var r=findRows(),n=r.length;if(n>=sent+3&&r[0]&&r[0].parentElement===box){var from=sent;sent=n;ROWFROM=from;try{sig('list',box,n+' elementos','list|'+pkind(),{count:n})}finally{ROWFROM=0}}});mo.observe(box,{childList:true})}catch(e){}}
// rutas (SPA y carga inicial). Contexto en bruto para que la IA decida si la página tiene valor (producto, confirmación, etc.)
// Página actual: ruta, parámetros propios (no los de campaña) y #/ruta. Si no cambia, no es otra vista (replaceState del framework, anclas).
var PG=null,PGT=0,RDY=0,OPEN=null,TRK=/^(argoz_|utm_|gclid|fbclid|gbraid|wbraid|msclkid|_gl)/;
function pkey(){var o=[];new URLSearchParams(location.search).forEach(function(v,k){if(!TRK.test(k))o.push(k+'='+v)});return location.pathname+'?'+o.join('&')+(/^#(\/|!)/.test(location.hash)?location.hash:'')}
// PGT: cuándo empezó la página actual (0 en la carga inicial). Se anota en cada cambio de ruta, aunque Argoz aún no haya empezado.
var PK=pkey();
// OPEN: evento de página al que aún le falta un dato. Si se abandona la página, queda como no resuelto.
function giveUp(){if(OPEN){unres[OPEN]=(unres[OPEN]||0)+1;OPEN=null;dirty=1}}
function firePage(fp,r,via,pg,c){var n=0;(function go(){OPEN=null;fire(fp,r,null,via,n<3?function(){if(!r.preview)OPEN=fp;setTimeout(function(){if(pg===PG)go()},[500,1500,3000][n++])}:null,c)})()}
function onRoute(){dlScan();var k=pkey();if(k!==PK){PK=k;PGT=Date.now()}setTimeout(function(){if(!ok||!RDY||ign())return;var pg=pkey();if(pg===PG)return;giveUp();PG=pg;if(LIO)LIO.disconnect();if(LMO)LMO.disconnect();var h=q('h1'),og=q('meta[property="og:type"]'),
 c={tag:'route',role:'',type:'',text:'',path:route(location.pathname),title:scrub(document.title).slice(0,60),heading:h?scrub(h.textContent.trim()).slice(0,60):'',
  types:ldTypes(),og:og&&og.content||'',from:LAST&&Date.now()-LAST.t<1800000?LAST.x:'',query:qnames(),view:pageView(),rows:rowsCtx(),currency:ldCur(),stores:stores()},fp=hash('route|'+c.path),
  via=!!c.from||(FIRST&&NAVT==='navigate'&&!!document.referrer);   // carga inicial: vale venir de otro sitio (p. ej. pasarela); recarga/atrás/directa: no
 LAST=null;FIRST=0;SC={};
 if(R.recipes[fp])firePage(fp,R.recipes[fp],via,pg,c);track(fp,c,null);setTimeout(function(){watchLists(pg,0)},800);presence()},300)}
var FIRST=1,STEPP=null,STEPH=null,STEPN=0;
function stepWatch(){try{if(!ok||ign())return;var p=location.pathname,h=q('h1')||q('main h2'),t=h?scrub(h.textContent.replace(/\s+/g,' ').trim().slice(0,60)):'';
 if(p!==STEPP||!STEPH){STEPP=p;STEPH=t;STEPN=0;return}if(!t||t===STEPH||STEPN>=20)return;STEPH=t;STEPN++;
 var c={tag:'route',role:'',type:'',text:'',path:route(p),step:t,title:scrub(document.title).slice(0,60),heading:t,types:ldTypes(),og:'',from:LAST&&Date.now()-LAST.t<1800000?LAST.x:'',query:qnames(),view:pageView(),rows:rowsCtx(),currency:ldCur(),stores:stores()},
  fp=hash('route|'+c.path+'|paso|'+t.replace(/\d+/g,'#'));if(R.recipes[fp])fire(fp,R.recipes[fp],null,true);track(fp,c,null)}catch(e){}}
setInterval(stepWatch,1000);
['pushState','replaceState'].forEach(function(m){var o=history[m];history[m]=function(){var r=o.apply(this,arguments);onRoute();return r}});
window.addEventListener('popstate',onRoute);window.addEventListener('hashchange',onRoute);
// continuación entre páginas
try{var pv=JSON.parse(sessionStorage.getItem('az_prev')||'null');sessionStorage.removeItem('az_prev');if(pv&&Date.now()-pv.t<1800000){LAST={x:pv.x||'',t:pv.t};var hh=q('h1,h2');track(pv.fp,null,{landed:{path:route(location.pathname),title:scrub(document.title).slice(0,60),h:hh?scrub(hh.textContent.trim()).slice(0,60):'',query:qnames()}},1)}}catch(e){}
// Solo se acepta una respuesta con la forma esperada; si no, siguen las recetas que ya había.
function isO(x){return!!x&&typeof x==='object'&&!Array.isArray(x)}
function apply(r){if(!isO(r)||!isO(r.recipes))return false;for(var k in r.recipes)if(!isO(r.recipes[k])||!isO(r.recipes[k].params))delete r.recipes[k];
 r.saturated=Array.isArray(r.saturated)?r.saturated:[];r.config=isO(r.config)?r.config:{};['ignore','templates','clear_after','allowed_frame_origins'].forEach(function(k){if(!Array.isArray(r.config[k]))delete r.config[k]});
 R=r;SAT={};r.saturated.forEach(function(f){SAT[f]=1});log('recetas',Object.keys(r.recipes).length);return true}
try{if(apply(JSON.parse(localStorage.getItem('argoz_r_'+SITE)||'null'))){RDY=1;hello()}}catch(e){}
inv=inventory();
fetch(O+'/recipes?site='+encodeURIComponent(SITE)+(DBG?'&preview=1':'')).then(function(r){if(!r.ok)throw 0;return r.json()}).then(function(r){if(apply(r)&&!DBG)try{localStorage.setItem('argoz_r_'+SITE,JSON.stringify(r))}catch(e){}}).catch(function(){}).then(function(){RDY=1;hello();onRoute()});
// "Ver en el sitio" (dashboard): ?argoz_find=<huella> resalta en la página el elemento con esa huella (solo lectura).
// argoz_path: ruta esperada → si el sitio redirigió (login, paso previo) se avisa. argoz_sec: tipo de página → aviso específico.
// argoz_cap: permiso firmado por el dashboard (1 h) → botón "Capturar esta ubicación" (captura desde el navegador de quien revisa).
(function(){var Q=new URLSearchParams(location.search),want=Q.get('argoz_find');if(!want||!/^[0-9a-z]+$/.test(want))return;
 var path=Q.get('argoz_path'),sec=Q.get('argoz_sec'),cap=Q.get('argoz_cap'),tries=0,boxes=[];
 function norm(p){return (p||'').replace(/\/+$/,'')||'/'}
 function box(el,first){var r=el.getBoundingClientRect(),b=document.createElement('div');
  b.style.cssText='position:absolute;z-index:2147483646;pointer-events:none;border:3px solid #ff3d00;border-radius:6px;left:'+(r.left+scrollX-5)+'px;top:'+(r.top+scrollY-5)+'px;width:'+(r.width+10)+'px;height:'+(r.height+10)+'px';
  if(first){var t=document.createElement('div');t.textContent='Argoz';t.style.cssText='position:absolute;top:-24px;left:-3px;background:#ff3d00;color:#fff;font:600 11px/1 system-ui,sans-serif;padding:5px 7px;border-radius:4px';b.appendChild(t)}
  document.body.appendChild(b);boxes.push(b)}
 function bar(msg,btn){var n=document.createElement('div');n.style.cssText='position:fixed;z-index:2147483647;left:50%;bottom:24px;transform:translateX(-50%);background:#171717;color:#fff;font:13px/1.4 system-ui,sans-serif;padding:10px 14px;border-radius:8px;max-width:92vw;display:flex;gap:12px;align-items:center';
  var t=document.createElement('span');t.textContent=msg;n.appendChild(t);if(btn){var b=document.createElement('button');b.textContent=btn[0];b.style.cssText='background:#fff;color:#171717;border:0;border-radius:6px;padding:6px 10px;font:600 12px system-ui,sans-serif;cursor:pointer';b.onclick=function(){btn[1](n)};n.appendChild(b)}
  document.body.appendChild(n);if(!btn)setTimeout(function(){n.remove()},9000);return n}
 function why(){if(path&&norm(route(location.pathname))!==norm(path)&&norm(location.pathname)!==norm(path))return 'Argoz: el sitio te llevó a otra página. Puede que necesite iniciar sesión o un paso previo.';
  return {confirmacion:'Argoz: esta página solo existe tras completar la acción (por ejemplo, un pago).',carrito:'Argoz: esta página necesita productos en el carrito.',checkout:'Argoz: esta página necesita productos en el carrito o pasos previos.',cuenta:'Argoz: esta página necesita iniciar sesión.'}[sec]
   ||'Argoz: este elemento no está visible ahora. Puede aparecer tras una acción, por ejemplo al abrir un menú.'}
 // Captura desde este navegador (solo si el dashboard dio permiso). El navegador pide permiso para compartir la pestaña.
 function capture(el,ui){if(!navigator.mediaDevices||!navigator.mediaDevices.getDisplayMedia){ui.firstChild.textContent='Argoz: este navegador no permite capturar.';return}
  ui.style.visibility='hidden';navigator.mediaDevices.getDisplayMedia({video:{displaySurface:'browser'},preferCurrentTab:true,selfBrowserSurface:'include',audio:false}).then(function(st){
   var v=document.createElement('video');v.srcObject=st;v.muted=true;return v.play().then(function(){return new Promise(function(r){setTimeout(r,350)})}).then(function(){
    var r=el.getBoundingClientRect(),k=v.videoWidth/innerWidth,m=48,x=Math.max(0,r.left-m),y=Math.max(0,r.top-m),w=Math.min(innerWidth-x,r.width+2*m),h=Math.min(innerHeight-y,r.height+2*m);
    var c=document.createElement('canvas'),z=Math.min(1,900/(w*k));c.width=w*k*z;c.height=h*k*z;c.getContext('2d').drawImage(v,x*k,y*k,w*k,h*k,0,0,c.width,c.height);
    st.getTracks().forEach(function(t){t.stop()});ui.style.visibility='';var img=c.toDataURL('image/jpeg',.8);
    if(!confirm('Argoz guardará una imagen recortada alrededor del elemento marcado. Revisa que no muestre datos personales. ¿Guardar?')){ui.firstChild.textContent='Captura cancelada.';return}
    return fetch(O+'/capture',{method:'POST',headers:{'content-type':'text/plain'},body:JSON.stringify({site:SITE,fp:want,t:cap,img:img})}).then(function(x){ui.firstChild.textContent=x.ok?'Argoz: captura guardada.':'Argoz: no se pudo guardar (permiso vencido: vuelve a abrir desde el dashboard).';ui.lastChild.remove()})})
  }).catch(function(){ui.style.visibility='';ui.firstChild.textContent='Argoz: captura cancelada.'})}
 function run(){var hits=[],seen=[],all=document.querySelectorAll('body *');
  for(var i=0;i<all.length&&i<6000;i++){var el=clickable(all[i]);if(!el||seen.indexOf(el)>-1)continue;seen.push(el);try{if(fpOf(el)===want)hits.push(el)}catch(e){}}
  for(var j=0;j<document.forms.length;j++)try{if(fpOf(document.forms[j])===want)hits.push(document.forms[j])}catch(e){}
  if(hits.length){hits[0].scrollIntoView({block:'center'});setTimeout(function(){hits.forEach(function(h,k){box(h,!k)});if(cap)bar('Argoz: elemento marcado.',['Capturar esta ubicación',function(n){capture(hits[0],n)}])},250);return}
  if(++tries<4)setTimeout(run,1200);else bar(why())}
 setTimeout(run,700)})();
})();
