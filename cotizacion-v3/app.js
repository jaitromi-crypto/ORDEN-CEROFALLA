const $=s=>document.querySelector(s),fields=['fecha','vigencia','estado','condiciones','cliente','rut','telefono','email','marca','modelo','ano','patente','vin','km','notas'],STORE='CF_COT_PREVIEW_V1',COUNT='CF_COT_PREVIEW_COUNT';let current=null;
const SB_URL='https://hypzysgjpsgmzkztytsq.supabase.co',SB_KEY='sb_publishable_8Ql_sMjbEAuYwbyoBQzZIA_LS7fJOq7';
let session=null,cloudRows={},syncTimer=null;
// El acceso no depende de que haya espacio en localStorage.
function cfReadSession(key){
  let best=null;
  for(const name of ['localStorage','sessionStorage']){
    try{
      const value=JSON.parse(globalThis[name].getItem(key)||'null');
      if(value?.access_token&&value?.refresh_token&&(!best||Number(value.expires_at)>=Number(best.expires_at)))best=value;
    }catch(e){console.warn('No se pudo leer la sesión',name,e.name)}
  }
  return best;
}
function cfStoreSession(key,value){
  const token={access_token:value.access_token,refresh_token:value.refresh_token,expires_at:value.expires_at};
  for(const name of ['localStorage','sessionStorage']){
    try{globalThis[name].setItem(key,JSON.stringify(token));if(name==='localStorage'){try{globalThis.sessionStorage.removeItem(key)}catch(e){}}return true}
    catch(e){console.warn('Sesión sin persistencia en',name,e.name)}
  }
  // Se conserva la sesión autenticada en memoria mientras esta página esté abierta.
  return false;
}
function cfClearSession(key){
  for(const name of ['localStorage','sessionStorage']){
    try{globalThis[name].removeItem(key)}catch(e){console.warn('No se pudo limpiar la sesión',name,e.name)}
  }
}
function cfChooseSession(memory,key){
  const stored=cfReadSession(key);
  return memory&&(!stored||Number(memory.expires_at)>=Number(stored.expires_at))?memory:stored;
}

const authHeaders=()=>({apikey:SB_KEY,Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'});
async function api(path,opts={}){const r=await fetch(SB_URL+'/rest/v1/'+path,{...opts,headers:{...authHeaders(),...(opts.headers||{})}});if(!r.ok)throw Error('Supabase '+r.status+': '+await r.text());const t=await r.text();return t?JSON.parse(t):null}
async function refreshSession(){const old=cfChooseSession(session,'CF_COT_SESSION');if(!old)return false;try{if(old.expires_at>Date.now()/1000+60){session=old;return true}const r=await fetch(SB_URL+'/auth/v1/token?grant_type=refresh_token',{method:'POST',headers:{apikey:SB_KEY,'Content-Type':'application/json'},body:JSON.stringify({refresh_token:old.refresh_token})});if(!r.ok)throw Error('Sesión vencida');const v=await r.json();session={...v,expires_at:Math.floor(Date.now()/1000)+v.expires_in};cfStoreSession('CF_COT_SESSION',session);return true}catch(e){cfClearSession('CF_COT_SESSION');session=null;return false}}
async function cloudSave(o){if(!await refreshSession())throw Error('Inicia sesión');return api('cotizaciones?on_conflict=numero',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify({numero:o.numero,datos:o,actualizado_en:new Date().toISOString()})})}
async function cloudList(){if(!await refreshSession())throw Error('Inicia sesión');return api('cotizaciones?select=numero,datos&order=created_at.asc&limit=1000')}
async function synchronize(){if(!session)return;const rows=await cloudList();cloudRows=Object.fromEntries(rows.map(r=>[r.numero,r.datos]));const local=all();for(const [num,o] of Object.entries(local)){if(!cloudRows[num]){await cloudSave(o);cloudRows[num]=o}}const merged={...local,...cloudRows};cacheQuotes(merged);const max=Math.max(0,...Object.keys(merged).map(x=>Number(x.match(/^COT-(\d+)$/)?.[1]||0)));writeCount(Math.max(max,readCount()));}
function queueCloud(){if(!session)return;clearTimeout(syncTimer);const snapshot=structuredClone(current);syncTimer=setTimeout(async()=>{try{await cloudSave(snapshot);cloudRows[snapshot.numero]=snapshot;$('#syncStatus').textContent='☁ Sincronizada'}catch(e){$('#syncStatus').textContent='⚠ Pendiente de sincronizar';console.error(e)}},1100)}
async function login(){const email=$('#authEmail').value.trim(),password=$('#authPassword').value;const r=await fetch(SB_URL+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:SB_KEY,'Content-Type':'application/json'},body:JSON.stringify({email,password})});if(!r.ok)throw Error('Correo o contraseña incorrectos');const v=await r.json();session={...v,expires_at:Math.floor(Date.now()/1000)+v.expires_in};cfStoreSession('CF_COT_SESSION',session);await synchronize();$('#authPanel').style.display='none';$('#syncStatus').textContent='☁ Conectada';}
function setupAuth(){const panel=document.createElement('div');panel.id='authPanel';panel.style.cssText='position:fixed;inset:0;background:#111e;z-index:9999;display:grid;place-items:center;padding:20px';panel.innerHTML='<form id="authForm" style="background:white;color:#111;padding:24px;border-radius:12px;max-width:380px;width:100%;display:grid;gap:12px"><h2>CERO FALLA · Acceso</h2><input id="authEmail" type="email" autocomplete="username" placeholder="Correo electrónico" required style="padding:12px"><input id="authPassword" type="password" autocomplete="current-password" placeholder="Contraseña" required style="padding:12px"><button type="submit">Ingresar</button><small id="authError"></small></form>';document.body.append(panel);const status=document.createElement('small');status.id='syncStatus';status.textContent='☁ Sin conectar';document.querySelector('header').append(status);$('#authForm').onsubmit=async e=>{e.preventDefault();try{$('#authError').textContent='Conectando…';await login();const last=Object.values(all()).at(-1);load(last||fresh())}catch(err){$('#authError').textContent=err.message}};refreshSession().then(async ok=>{if(ok){try{await synchronize();panel.style.display='none';status.textContent='☁ Conectada';const last=Object.values(all()).at(-1);load(last||fresh())}catch(e){status.textContent='⚠ Error de conexión';$('#authError').textContent=e.message}}});}
const money=n=>'$'+Math.round(Number(n)||0).toLocaleString('es-CL');
const iso=d=>{let z=new Date(d);return z.toISOString().slice(0,10)};
let volatileQuotes={};
function all(){let local={};try{local=JSON.parse(localStorage.getItem(STORE)||'{}')}catch(e){console.warn('Caché local no disponible',e.name)}return {...local,...volatileQuotes}}
function cacheQuotes(a){volatileQuotes=a;try{localStorage.setItem(STORE,JSON.stringify(a));return true}catch(e){console.warn('Caché de cotizaciones llena; se conserva en memoria',e.name);return false}}
function readCount(){try{return Number(localStorage.getItem(COUNT)||0)}catch{return 0}}
function writeCount(n){try{localStorage.setItem(COUNT,String(n))}catch(e){console.warn('Contador local no persistido',e.name)}}
function persist(){const a=all();a[current.numero]=current;const kept=cacheQuotes(a);if(!kept&&$('#syncStatus'))$('#syncStatus').textContent='⚠ Sin espacio local · pendiente de nube';queueCloud();return kept}
function fresh(){const n=Math.max(readCount(),0,...Object.keys(all()).map(x=>Number(x.match(/^COT-(\d+)$/)?.[1]||0)))+1;writeCount(n);const d=new Date();return {numero:'COT-'+String(n).padStart(6,'0'),fecha:iso(d),vigencia:iso(d.getTime()+15*86400000),estado:'Borrador',items:[],condiciones:'',cliente:'',rut:'',telefono:'',email:'',marca:'',modelo:'',ano:'',patente:'',vin:'',km:'',notas:''}}
function load(o){current=structuredClone(o);$('#numero').value=current.numero;$('#numeroBadge').textContent=current.numero;fields.forEach(k=>$('#'+k).value=current[k]||'');render()}
function collect(){fields.forEach(k=>current[k]=$('#'+k).value)}
function save(){if(!current)return false;collect();const kept=persist();$('#numeroBadge').textContent=current.numero;return kept}
function repuestosNetos(){return current.items.filter(i=>i.tipo==='Repuesto').reduce((s,i)=>s+(Number(i.cant)||0)*(Number(i.unit)||0),0)}
function itemNeto(i){return i.tipo==='Margen de Repuestos'?Math.round(repuestosNetos()*(Number(i.unit)||0)/100):(Number(i.cant)||0)*(Number(i.unit)||0)}
function totals(){const neto=current.items.reduce((s,i)=>s+itemNeto(i),0);$('#neto').textContent=money(neto);$('#iva').textContent=money(Math.round(neto*.19));$('#total').textContent=money(neto+Math.round(neto*.19));return neto}
function renderMargins(){document.querySelectorAll('#items tr').forEach((tr,i)=>{const b=tr.querySelector('strong');if(b)b.textContent=money(itemNeto(current.items[i]))});totals()}
function render(){const body=$('#items');body.innerHTML='';current.items.forEach((it,i)=>{const tr=document.createElement('tr');const cells=[];for(let j=0;j<7;j++){const td=document.createElement('td');tr.append(td);cells.push(td)}const tipo=document.createElement('select');['Repuesto','Mano de obra','Insumo','Margen de Repuestos'].forEach(v=>tipo.add(new Option(v,v)));tipo.value=it.tipo;cells[0].append(tipo);const cat=document.createElement('select');['Original','OEM','Alternativo'].forEach(v=>cat.add(new Option(v,v)));cat.value=it.categoria||'Original';cat.disabled=it.tipo!=='Repuesto';cells[1].append(cat);const inp=(cell,val,mode)=>{const x=document.createElement('input');x.value=val;if(mode)x.inputMode=mode;cell.append(x);return x};const desc=inp(cells[2],it.desc||'');const cant=inp(cells[3],it.cant,'decimal');const unit=inp(cells[4],it.unit,'numeric');const net=document.createElement('strong');cells[5].append(net);const del=document.createElement('button');del.textContent='✕';cells[6].append(del);const refresh=()=>{net.textContent=money(itemNeto(it));totals()};tipo.onchange=()=>{it.tipo=tipo.value;if(it.tipo==='Margen de Repuestos'){it.cant=1;it.unit=0;it.desc='Margen sobre total neto de repuestos'}render();save()};cat.onchange=()=>{it.categoria=cat.value;save()};desc.oninput=()=>{it.desc=desc.value;save()};cant.oninput=()=>{it.cant=cant.value;renderMargins();save()};unit.oninput=()=>{it.unit=unit.value;renderMargins();save()};del.onclick=()=>{current.items.splice(i,1);render();save()};if(it.tipo==='Margen de Repuestos'){cat.disabled=true;cant.value='1';cant.disabled=true;unit.placeholder='%';unit.title='Porcentaje sobre el neto de repuestos';desc.placeholder='Margen de Repuestos'}body.append(tr);refresh()});totals()}
$('#agregar').onclick=()=>{current.items.push({tipo:'Repuesto',categoria:'Original',desc:'',cant:1,unit:0});render();save()};
fields.forEach(k=>$('#'+k).addEventListener('input',save));
$('#guardar').onclick=async()=>{const kept=save();try{await cloudSave(current);cloudRows[current.numero]=structuredClone(current);$('#syncStatus').textContent='☁ Sincronizada';alert('Cotización guardada en Supabase.')}catch(e){alert((kept?'Guardada localmente, pero NO sincronizada: ':'No se guardó en este dispositivo ni en la nube. Mantén la página abierta: ')+e.message)}};
$('#nuevo').onclick=()=>{if(!confirm('¿Crear nueva cotización?'))return;save();load(fresh());save()};
$('#historial').onclick=async()=>{save();try{await synchronize()}catch(e){alert('Sin conexión a Supabase. Mostrando historial local: '+e.message)}$('#histList').innerHTML='';Object.values(all()).reverse().forEach(o=>{const el=document.createElement('div');el.className='histRow';el.textContent=o.numero+' · '+(o.cliente||'Sin cliente')+' · '+(o.patente||'Sin patente')+' · '+o.estado;el.onclick=()=>{load(o);$('#histDlg').close()};$('#histList').append(el)});$('#histDlg').showModal()};
$('#cerrar').onclick=()=>$('#histDlg').close();
function pdf(){save();const {jsPDF}=window.jspdf,doc=new jsPDF(),W=210;let y=48;const tx=(v,x,yy,size=9,bold=false,align='left')=>{doc.setFont('helvetica',bold?'bold':'normal');doc.setFontSize(size);doc.setTextColor(25);doc.text(String(v||'-'),x,yy,{align})};const header=()=>{doc.setFillColor(12,13,16);doc.rect(0,0,W,30,'F');doc.setFillColor(205,24,34);doc.rect(0,30,W,2,'F');doc.setTextColor(255);doc.setFont('helvetica','bold');doc.setFontSize(21);doc.text('CERO FALLA',14,14);doc.setFontSize(8);doc.text('ESPECIALISTA AUTOMOTRIZ',14,21);doc.text(current.numero,196,14,{align:'right'});doc.setTextColor(25);tx('COTIZACIÓN',14,41,16,true)};const page=()=>{doc.addPage();header();y=49};const ensure=h=>{if(y+h>271)page()};const section=t=>{ensure(15);doc.setFillColor(24,26,30);doc.roundedRect(14,y,182,9,1,1,'F');doc.setFillColor(205,24,34);doc.rect(14,y,3,9,'F');doc.setTextColor(255);doc.setFont('helvetica','bold');doc.setFontSize(10);doc.text(t,20,y+6);y+=15};const wrap=(s,x,max)=>{doc.setFont('helvetica','normal');doc.setFontSize(9);return doc.splitTextToSize(String(s||'-'),max)};header();tx('Fecha: '+current.fecha,14,y);tx('Válida hasta: '+current.vigencia,196,y,9,false,'right');y+=9;
section('CLIENTE Y VEHÍCULO');const boxY=y-2;doc.setFillColor(246,247,249);doc.roundedRect(14,boxY,88,47,2,2,'F');doc.roundedRect(108,boxY,88,47,2,2,'F');doc.setFillColor(205,24,34);doc.rect(14,boxY,2,47,'F');doc.rect(108,boxY,2,47,'F');doc.setFont('helvetica','bold');doc.setFontSize(10);doc.setTextColor(25);doc.text('CLIENTE',19,boxY+7);doc.text('VEHÍCULO',113,boxY+7);y=boxY+14;const pairs=[['Cliente',current.cliente,'Vehículo',[current.marca,current.modelo,current.ano].join(' ')],['RUT',current.rut,'Patente',current.patente],['Teléfono',current.telefono,'Kilometraje',current.km],['Correo',current.email,'VIN',current.vin]];for(const row of pairs){const a=wrap(row[0]+': '+(row[1]||'-'),19,78).slice(0,2),b=wrap(row[2]+': '+(row[3]||'-'),113,78).slice(0,2);doc.setFontSize(8);doc.setTextColor(25);doc.text(a,19,y);doc.text(b,113,y);y+=Math.max(a.length,b.length)*4.2+2}y=Math.max(y,boxY+52);section('DETALLE DE COTIZACIÓN');const tableHeader=()=>{doc.setFillColor(24,26,30);doc.rect(14,y-4,182,10,'F');doc.setTextColor(255);doc.setFont('helvetica','bold');doc.setFontSize(8);doc.text('TIPO / CATEGORÍA',16,y+2);doc.text('DESCRIPCIÓN',64,y+2);doc.text('CANT.',148,y+2,{align:'right'});doc.text('UNIT.',173,y+2,{align:'right'});doc.text('NETO',194,y+2,{align:'right'});y+=12};tableHeader();let neto=0;for(const it of current.items){const subtotal=itemNeto(it);neto+=subtotal;const label=it.tipo+(it.tipo==='Repuesto'?' · '+(it.categoria||'Original'):it.tipo==='Margen de Repuestos'?' · '+(Number(it.unit)||0)+'%':'');const lines1=wrap(label,16,45),lines2=wrap(it.desc,64,64);const h=Math.max(lines1.length,lines2.length)*4.3+5;ensure(h+3);if(y===49)tableHeader();doc.setFontSize(8);doc.setTextColor(25);doc.text(lines1,16,y);doc.text(lines2,64,y);tx(it.cant,148,y,8,false,'right');tx(it.tipo==='Margen de Repuestos'?(Number(it.unit)||0)+'%':money(it.unit),173,y,8,false,'right');tx(money(subtotal),194,y,8,false,'right');y+=h;doc.setDrawColor(225);doc.line(14,y-3,196,y-3)}ensure(37);y+=7;tx('NETO',150,y,10,true,'right');tx(money(neto),196,y,10,true,'right');y+=8;tx('IVA 19%',150,y,10,true,'right');tx(money(Math.round(neto*.19)),196,y,10,true,'right');y+=9;doc.setDrawColor(205,24,34);doc.line(125,y-5,196,y-5);tx('TOTAL',150,y,13,true,'right');tx(money(neto+Math.round(neto*.19)),196,y,13,true,'right');y+=13;
for(const [title,value] of [['CONDICIONES',current.condiciones],['OBSERVACIONES',current.notas]]){if(!value)continue;section(title);const lines=wrap(value,15,180);for(let i=0;i<lines.length;i+=12){const part=lines.slice(i,i+12);ensure(part.length*4.5+3);doc.text(part,15,y);y+=part.length*4.5+4}}
const count=doc.internal.getNumberOfPages();for(let p=1;p<=count;p++){doc.setPage(p);doc.setDrawColor(210);doc.line(14,281,196,281);tx('CERO FALLA  |  +56 9 6925 1525',14,287,8);tx(p+' / '+count,196,287,8,false,'right')}return doc}
$('#pdf').onclick=()=>{try{pdf().save(current.numero+'.pdf')}catch(e){alert('Error al generar PDF: '+e.message)}};
$('#enviar').onclick=async()=>{try{const doc=pdf(),file=new File([doc.output('blob')],current.numero+'.pdf',{type:'application/pdf'});if(navigator.canShare?.({files:[file]})&&navigator.share){await navigator.share({files:[file],title:'Cotización CERO FALLA '+current.numero,text:'Adjunto cotización CERO FALLA.'})}else{doc.save(current.numero+'.pdf');alert('El navegador no admite compartir el PDF directamente. Se descargó el documento.')}}catch(e){if(e.name!=='AbortError')alert('No fue posible compartir: '+e.message)}};
// Se carga el formulario tras autenticar y sincronizar; no se crea un registro vacío antes de conocer el historial.

const PUENTE_COT_OT='CF_COT_TO_OT_OFICIAL_V1';
$('#crearOT').onclick=()=>{
 save();
 if(current.estado!=='Aprobada'){alert('Para crear la OT primero cambia el estado de la cotización a Aprobada.');return}
 if(!current.cliente.trim()||!current.patente.trim()){alert('Completa al menos el nombre del cliente y la patente antes de convertir.');return}
 const items=current.items.map(i=>({...i})),netoRepuestos=repuestosNetos();
 const mapped=items.map(i=>{
  if(i.tipo==='Margen de Repuestos')return {tipo:'Repuesto',desc:'Margen de repuestos ('+(Number(i.unit)||0)+'%) sobre '+money(netoRepuestos),cant:1,unit:itemNeto(i)};
  return {tipo:i.tipo,desc:(i.tipo==='Repuesto'?'['+(i.categoria||'Original')+'] ':'')+(i.desc||''),cant:Number(i.cant)||0,unit:Number(i.unit)||0};
 });
 const payload={origen:current.numero,cliente:current.cliente,rut:current.rut,telefono:current.telefono,email:current.email,marca:current.marca,modelo:current.modelo,ano:current.ano,patente:current.patente,vin:current.vin,km:current.km,items:mapped,solicitados:'Trabajos según cotización aprobada '+current.numero+'\\n'+items.filter(i=>i.tipo==='Mano de obra').map(i=>'- '+i.desc).join('\\n'),obs:'Cotización de origen: '+current.numero+' | Total aprobado: '+$('#total').textContent};
 if(!confirm('¿Crear una OT OFICIAL desde '+current.numero+'? Se creará una nueva OT oficial y se conservará la cotización original.'))return;
 try{localStorage.setItem(PUENTE_COT_OT,JSON.stringify(payload))}catch(e){alert('No hay espacio para transferir a OT. La cotización se conserva abierta; no se creó una OT.');return;}
 window.location.href='../?origenCot='+encodeURIComponent(current.numero);
};

setupAuth();
